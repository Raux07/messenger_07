// Private messages: stored in data/messages.json, kept in memory for speed.
const fs = require('fs')
const path = require('path')

const DATA_DIR = process.env.RM_DATA_DIR || path.join(__dirname, 'data')
const FILE = path.join(DATA_DIR, 'messages.json')

let messages = []            // every message, oldest first
let reads = Object.create(null) // "me|peer" -> id of the last message me has read
let nextId = 1

const byId = new Map()       // message id -> message
const pairs = new Map()      // "mira|raul" -> messages of that conversation
const userPairs = new Map()  // "mira" -> set of conversation keys

const lc = (s) => s.toLowerCase()
const pairKey = (a, b) => [lc(a), lc(b)].sort().join('|')

const indexMessage = (m) => {
  byId.set(m.id, m)
  const key = pairKey(m.from, m.to)
  if (!pairs.has(key)) pairs.set(key, [])
  pairs.get(key).push(m)
  for (const user of [lc(m.from), lc(m.to)]) {
    if (!userPairs.has(user)) userPairs.set(user, new Set())
    userPairs.get(user).add(key)
  }
}

// ---------- Load / save ----------
const load = () => {
  try {
    const saved = JSON.parse(fs.readFileSync(FILE, 'utf8'))
    messages = Array.isArray(saved.messages) ? saved.messages : []
    reads = Object.assign(Object.create(null), saved.reads || {})
    nextId = saved.nextId || messages.reduce((max, m) => Math.max(max, m.id), 0) + 1
  } catch (e) {
    messages = []
    nextId = 1
  }
  messages.forEach(indexMessage)
}

const writeNow = () => {
  fs.mkdirSync(DATA_DIR, { recursive: true })
  const content = JSON.stringify({ nextId, messages, reads })
  const tmp = FILE + '.tmp'
  try {
    fs.writeFileSync(tmp, content)
    fs.renameSync(tmp, FILE)
  } catch (e) {
    // Some folders (for example synced by OneDrive) refuse the swap: write directly.
    fs.writeFileSync(FILE, content)
    try { fs.unlinkSync(tmp) } catch (err) {}
  }
}

let timer = null
const saveSoon = () => {
  if (timer) return
  timer = setTimeout(() => {
    timer = null
    try { writeNow() } catch (e) { console.error('Could not save messages -', e.message) }
  }, 300)
}

process.on('exit', () => {
  if (timer) {
    try { writeNow() } catch (e) {}
  }
})

load()

// ---------- API ----------
// Take back the newest message (used when something fails right after adding it).
const remove = (id) => {
  const last = messages[messages.length - 1]
  if (!last || last.id !== id) return
  messages.pop()
  byId.delete(id)
  pairs.get(pairKey(last.from, last.to)).pop()
  nextId = id
}

const get = (id) => byId.get(Number(id)) || null

// Add a message. `extra` carries more fields (for example `voice`).
// Returns the message, or null if it could not be saved.
const add = (from, to, text, extra = {}) => {
  const m = { id: nextId, from, to, text, ts: Date.now(), ...extra }
  nextId += 1
  messages.push(m)
  indexMessage(m)
  try {
    writeNow()
  } catch (e) {
    // Do not keep a message that was not saved.
    remove(m.id)
    console.error('Could not save messages to', FILE, '-', e.message)
    return null
  }
  return m
}

const history = (a, b, limit = 200) => (pairs.get(pairKey(a, b)) || []).slice(-limit)

const unreadCount = (user, peer) => {
  const list = pairs.get(pairKey(user, peer)) || []
  const lastRead = reads[`${lc(user)}|${lc(peer)}`] || 0
  return list.filter((m) => lc(m.to) === lc(user) && m.id > lastRead).length
}

const markRead = (user, peer) => {
  const list = pairs.get(pairKey(user, peer)) || []
  if (!list.length) return
  reads[`${lc(user)}|${lc(peer)}`] = list[list.length - 1].id
  saveSoon()
}

// All conversations of a user, newest first.
const conversations = (user) => {
  const result = []
  for (const key of userPairs.get(lc(user)) || []) {
    const list = pairs.get(key)
    const last = list[list.length - 1]
    const peer = lc(last.from) === lc(user) ? last.to : last.from
    result.push({ peer, last, unread: unreadCount(user, peer) })
  }
  return result.sort((x, y) => y.last.id - x.last.id)
}

const info = () => ({ file: FILE, count: messages.length })

module.exports = { add, get, remove, history, conversations, markRead, unreadCount, info }

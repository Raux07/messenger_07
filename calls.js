// Call history: finished calls are saved in data/calls.json.
const fs = require('fs')
const path = require('path')

const DATA_DIR = process.env.RM_DATA_DIR || path.join(__dirname, 'data')
const FILE = path.join(DATA_DIR, 'calls.json')

let calls = []   // newest last
let nextId = 1
const live = new Map() // calls still ringing or in progress (not saved yet)

const load = () => {
  try {
    const saved = JSON.parse(fs.readFileSync(FILE, 'utf8'))
    calls = Array.isArray(saved.calls) ? saved.calls : []
    nextId = saved.nextId || calls.reduce((max, c) => Math.max(max, c.id), 0) + 1
  } catch (e) {
    calls = []
  }
}

const save = () => {
  fs.mkdirSync(DATA_DIR, { recursive: true })
  const content = JSON.stringify({ nextId, calls })
  const tmp = FILE + '.tmp'
  try {
    fs.writeFileSync(tmp, content)
    fs.renameSync(tmp, FILE)
  } catch (e) {
    // Some folders (for example synced by OneDrive) refuse the swap: write directly.
    try {
      fs.writeFileSync(FILE, content)
      try { fs.unlinkSync(tmp) } catch (err) {}
    } catch (err) {
      console.error('Could not save calls to', FILE, '-', err.message)
    }
  }
}

load()

// A call starts ringing.
const add = ({ from, to, video }) => {
  const rec = { id: nextId, from, to, video: Boolean(video), ts: Date.now(), answeredAt: null, endedAt: null, status: 'ringing' }
  nextId += 1
  live.set(rec.id, rec)
  return rec
}

const answer = (id) => {
  const rec = live.get(id)
  if (rec) rec.answeredAt = Date.now()
}

// The call is over. status: completed | missed | declined | cancelled
const finish = (id, status) => {
  const rec = live.get(id)
  if (!rec) return
  live.delete(id)
  rec.status = status
  rec.endedAt = Date.now()
  calls.push(rec)
  save()
}

// Finished calls of one person, newest first, from that person's point of view.
const list = (user, limit = 50) =>
  calls
    .filter((c) => c.from === user || c.to === user)
    .slice(-limit)
    .reverse()
    .map((c) => ({
      id: c.id,
      peer: c.from === user ? c.to : c.from,
      direction: c.from === user ? 'out' : 'in',
      video: c.video,
      status: c.status,
      ts: c.ts,
      duration: c.answeredAt ? Math.max(0, Math.round((c.endedAt - c.answeredAt) / 1000)) : 0
    }))

const info = () => ({ file: FILE, count: calls.length })

module.exports = { add, answer, finish, list, info }

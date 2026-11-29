// Accounts, password hashing, session tokens and login rate limit.
// Pure Node (no Express), so it can be tested on its own.
const fs = require('fs')
const path = require('path')
const crypto = require('crypto')
const { promisify } = require('util')

const scrypt = promisify(crypto.scrypt)

const DATA_DIR = process.env.RM_DATA_DIR || path.join(__dirname, 'data')
const USERS_FILE = path.join(DATA_DIR, 'users.json')
const SECRET_FILE = path.join(DATA_DIR, '.secret')

const NICK_RE = /^[A-Za-z0-9_]{3,20}$/
const PASSWORD_MIN = 6
const PASSWORD_MAX = 128
const KEY_LEN = 64
const DUMMY_SALT = crypto.randomBytes(16)

// ---------- Accounts (saved to data/users.json) ----------
const loadUsers = () => {
  try {
    const saved = JSON.parse(fs.readFileSync(USERS_FILE, 'utf8')).users || {}
    return Object.assign(Object.create(null), saved)
  } catch (e) {
    return Object.create(null)
  }
}

let users = loadUsers()

const saveUsers = () => {
  fs.mkdirSync(DATA_DIR, { recursive: true })
  const content = JSON.stringify({ users }, null, 2)
  const tmp = USERS_FILE + '.tmp'
  try {
    // Safe way: write a temp file, then swap it in.
    fs.writeFileSync(tmp, content)
    fs.renameSync(tmp, USERS_FILE)
  } catch (e) {
    // Some folders (for example synced by OneDrive) refuse the swap: write directly.
    fs.writeFileSync(USERS_FILE, content)
    try { fs.unlinkSync(tmp) } catch (err) {}
  }
}

const validate = (nick, password) => {
  if (typeof nick !== 'string' || !NICK_RE.test(nick)) {
    return 'Nickname must be 3–20 characters: letters, digits or _.'
  }
  if (typeof password !== 'string' || password.length < PASSWORD_MIN || password.length > PASSWORD_MAX) {
    return `Password must be ${PASSWORD_MIN}–${PASSWORD_MAX} characters.`
  }
  return null
}

// Create an account. Returns { name } or { error, status }.
const register = async (nick, password) => {
  const error = validate(nick, password)
  if (error) return { error, status: 400 }

  const key = nick.toLowerCase()
  if (users[key]) return { error: 'This nickname is already taken.', status: 409 }

  const salt = crypto.randomBytes(16)
  const hash = await scrypt(password, salt, KEY_LEN)

  // Check again: someone may have taken the nickname while we were hashing.
  if (users[key]) return { error: 'This nickname is already taken.', status: 409 }

  users[key] = { name: nick, salt: salt.toString('hex'), hash: hash.toString('hex') }
  try {
    saveUsers()
  } catch (e) {
    // Do not keep an account that was not saved: it would vanish on restart.
    delete users[key]
    console.error('Could not save accounts to', USERS_FILE, '-', e.message)
    return { error: 'Could not save the account on the server. See the terminal for details.', status: 500 }
  }
  console.log(`-- account created: ${nick}`)
  return { name: nick }
}

// Check a nickname and password. Returns the account name or null.
const verify = async (nick, password) => {
  if (typeof nick !== 'string' || typeof password !== 'string') return null
  if (password.length > PASSWORD_MAX) return null

  const account = users[nick.toLowerCase()]
  // Always hash, so a missing nickname takes as long as a wrong password.
  const salt = account ? Buffer.from(account.salt, 'hex') : DUMMY_SALT
  const hash = await scrypt(password, salt, KEY_LEN)
  if (!account) return null

  const ok = crypto.timingSafeEqual(hash, Buffer.from(account.hash, 'hex'))
  return ok ? account.name : null
}

// The nickname exactly as it was registered (Mira for "mira"), or null.
const canonical = (nick) => {
  if (typeof nick !== 'string') return null
  const account = users[nick.toLowerCase()]
  return account ? account.name : null
}

// Find registered nicknames containing the text (best matches first, max 10).
const search = (query, exclude) => {
  if (typeof query !== 'string') return []
  const needle = query.trim().toLowerCase()
  if (!needle || needle.length > 20) return []
  const skip = typeof exclude === 'string' ? exclude.toLowerCase() : ''

  return Object.values(users)
    .map((u) => u.name)
    .filter((name) => name.toLowerCase() !== skip && name.toLowerCase().includes(needle))
    .sort((a, b) => {
      const as = a.toLowerCase().startsWith(needle)
      const bs = b.toLowerCase().startsWith(needle)
      if (as !== bs) return as ? -1 : 1
      return a.localeCompare(b)
    })
    .slice(0, 10)
}

const hasAccount = (nick) => typeof nick === 'string' && Boolean(users[nick.toLowerCase()])
const info = () => ({ file: USERS_FILE, count: Object.keys(users).length })

// ---------- Session tokens (signed, no server memory, survive restarts) ----------
const loadSecret = () => {
  if (process.env.SESSION_SECRET) return process.env.SESSION_SECRET
  try {
    return fs.readFileSync(SECRET_FILE, 'utf8')
  } catch (e) {
    const secret = crypto.randomBytes(32).toString('hex')
    fs.mkdirSync(DATA_DIR, { recursive: true })
    fs.writeFileSync(SECRET_FILE, secret)
    return secret
  }
}

const SECRET = loadSecret()
const TOKEN_TTL_MS = 12 * 60 * 60 * 1000

const sign = (payload) =>
  crypto.createHmac('sha256', SECRET).update(payload).digest('base64url')

const makeToken = (name, ttl = TOKEN_TTL_MS) => {
  const payload = Buffer.from(JSON.stringify({ n: name, e: Date.now() + ttl })).toString('base64url')
  return `${payload}.${sign(payload)}`
}

// Returns the nickname from a valid token, or null.
const readToken = (token) => {
  if (typeof token !== 'string') return null
  const [payload, signature] = token.split('.')
  if (!payload || !signature) return null

  const a = Buffer.from(signature)
  const b = Buffer.from(sign(payload))
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null

  try {
    const { n, e } = JSON.parse(Buffer.from(payload, 'base64url').toString())
    if (typeof n !== 'string' || Date.now() >= e) return null
    return users[n.toLowerCase()] ? users[n.toLowerCase()].name : null
  } catch (err) {
    return null
  }
}

// ---------- Login rate limit: 5 wrong passwords -> 60 s pause ----------
const MAX_FAILS = 5
const LOCK_MS = 60 * 1000
const attempts = new Map()

const lockedFor = (key) => {
  const a = attempts.get(key)
  return a && a.until > Date.now() ? Math.ceil((a.until - Date.now()) / 1000) : 0
}

const recordFail = (key) => {
  const a = attempts.get(key) || { count: 0, until: 0 }
  a.count += 1
  if (a.count >= MAX_FAILS) {
    a.count = 0
    a.until = Date.now() + LOCK_MS
  }
  attempts.set(key, a)
}

const clearFails = (key) => attempts.delete(key)

module.exports = { register, verify, hasAccount, canonical, search, info, makeToken, readToken, lockedFor, recordFail, clearFails, validate }

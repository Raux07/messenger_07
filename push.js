// Web Push: notifications that reach a person even when the site is closed.
// The server sends an encrypted message to the browser's push service
// (Google, Mozilla, Apple or Microsoft); the browser wakes up and shows it.
// Uses only Node's built-in crypto: VAPID (RFC 8292) and aes128gcm encryption (RFC 8291).
const fs = require('fs')
const path = require('path')
const crypto = require('crypto')
const https = require('https')

const DATA_DIR = process.env.RM_DATA_DIR || path.join(__dirname, 'data')
const VAPID_FILE = path.join(DATA_DIR, 'vapid.json')
const SUBS_FILE = path.join(DATA_DIR, 'push.json')
const MAX_SUBS_PER_USER = 5
const SUBJECT = process.env.VAPID_SUBJECT || 'mailto:admin@example.com'

const b64u = (buf) => Buffer.from(buf).toString('base64url')
const fromB64u = (s) => Buffer.from(String(s), 'base64url')

// ---------- Our own VAPID key (made once, kept in data/vapid.json) ----------
const loadVapid = () => {
  try {
    const v = JSON.parse(fs.readFileSync(VAPID_FILE, 'utf8'))
    if (v.publicKey && v.privateKey) return v
  } catch (e) {}
  const ecdh = crypto.createECDH('prime256v1')
  ecdh.generateKeys()
  const v = { publicKey: b64u(ecdh.getPublicKey()), privateKey: b64u(ecdh.getPrivateKey()) }
  fs.mkdirSync(DATA_DIR, { recursive: true })
  fs.writeFileSync(VAPID_FILE, JSON.stringify(v))
  return v
}

const vapid = loadVapid()
const vapidPublic = fromB64u(vapid.publicKey)
const vapidKey = crypto.createPrivateKey({
  key: { kty: 'EC', crv: 'P-256', d: vapid.privateKey, x: b64u(vapidPublic.subarray(1, 33)), y: b64u(vapidPublic.subarray(33, 65)) },
  format: 'jwk'
})

// Proves to the push service that the message comes from this server.
const signJwt = (audience) => {
  const head = b64u(JSON.stringify({ typ: 'JWT', alg: 'ES256' }))
  const body = b64u(JSON.stringify({ aud: audience, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: SUBJECT }))
  const sig = crypto.sign('sha256', Buffer.from(`${head}.${body}`), { key: vapidKey, dsaEncoding: 'ieee-p1363' })
  return `${head}.${body}.${b64u(sig)}`
}

// ---------- Encryption (RFC 8291, one record) ----------
// `opts.asPrivate` and `opts.salt` exist only so the test can use the RFC's fixed example.
const encrypt = (plaintext, uaPublicB64, authB64, opts = {}) => {
  const uaPublic = fromB64u(uaPublicB64)
  const authSecret = fromB64u(authB64)

  const ecdh = crypto.createECDH('prime256v1')
  if (opts.asPrivate) ecdh.setPrivateKey(fromB64u(opts.asPrivate))
  else ecdh.generateKeys()
  const asPublic = ecdh.getPublicKey()
  const secret = ecdh.computeSecret(uaPublic)
  const salt = opts.salt ? fromB64u(opts.salt) : crypto.randomBytes(16)

  const keyInfo = Buffer.concat([Buffer.from('WebPush: info\0'), uaPublic, asPublic])
  const ikm = Buffer.from(crypto.hkdfSync('sha256', secret, authSecret, keyInfo, 32))
  const cek = Buffer.from(crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16))
  const nonce = Buffer.from(crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12))

  const cipher = crypto.createCipheriv('aes-128-gcm', cek, nonce)
  const record = Buffer.concat([cipher.update(Buffer.concat([Buffer.from(plaintext), Buffer.from([2])])), cipher.final(), cipher.getAuthTag()])

  const header = Buffer.alloc(21)
  salt.copy(header, 0)
  header.writeUInt32BE(4096, 16)
  header.writeUInt8(asPublic.length, 20)
  return Buffer.concat([header, asPublic, record])
}

// ---------- Where messages may be sent ----------
// Only the real push services (otherwise a user could make the server call any address).
const ALLOWED_HOSTS = [
  /^fcm\.googleapis\.com$/,
  /(^|\.)push\.services\.mozilla\.com$/,
  /(^|\.)push\.apple\.com$/,
  /(^|\.)notify\.windows\.com$/
]

const endpointOk = (endpoint) => {
  try {
    const u = new URL(endpoint)
    return typeof endpoint === 'string' && endpoint.length <= 1000 && u.protocol === 'https:' && !u.port &&
      !u.username && ALLOWED_HOSTS.some((r) => r.test(u.hostname))
  } catch (e) {
    return false
  }
}

// ---------- Saved devices (data/push.json) ----------
let subs = Object.create(null) // id -> { user, endpoint, p256dh, auth, preview, created }

try {
  Object.assign(subs, JSON.parse(fs.readFileSync(SUBS_FILE, 'utf8')).subs || {})
} catch (e) {}

const saveSubs = () => {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true })
    const content = JSON.stringify({ subs })
    const tmp = SUBS_FILE + '.tmp'
    try {
      fs.writeFileSync(tmp, content)
      fs.renameSync(tmp, SUBS_FILE)
    } catch (e) {
      fs.writeFileSync(SUBS_FILE, content)
      try { fs.unlinkSync(tmp) } catch (err) {}
    }
  } catch (e) {
    console.error('Could not save push devices -', e.message)
  }
}

const idOf = (endpoint) => crypto.createHash('sha256').update(endpoint).digest('hex').slice(0, 32)

const publicKey = () => vapid.publicKey

// A device of `user` asks for notifications. `preview`: show the message text in them.
const subscribe = (user, subscription, preview) => {
  const s = subscription || {}
  const keys = s.keys || {}
  if (!endpointOk(s.endpoint)) return { error: 'This browser push service is not supported.' }
  const p256dh = fromB64u(keys.p256dh || '')
  const auth = fromB64u(keys.auth || '')
  if (p256dh.length !== 65 || p256dh[0] !== 4 || auth.length !== 16) return { error: 'The notification keys are not valid.' }

  const id = idOf(s.endpoint)
  subs[id] = { user, endpoint: s.endpoint, p256dh: keys.p256dh, auth: keys.auth, preview: Boolean(preview), created: Date.now() }

  // Keep only the newest devices of this person.
  const mine = Object.entries(subs).filter(([, v]) => v.user === user).sort((a, b) => a[1].created - b[1].created)
  while (mine.length > MAX_SUBS_PER_USER) delete subs[mine.shift()[0]]

  saveSubs()
  return { ok: true }
}

const unsubscribe = (user, endpoint) => {
  const id = idOf(String(endpoint))
  if (subs[id] && subs[id].user === user) {
    delete subs[id]
    saveSubs()
  }
  return { ok: true }
}

const countFor = (user) => Object.values(subs).filter((v) => v.user === user).length

// ---------- Sending ----------
const httpsTransport = (url, headers, body) =>
  new Promise((resolve, reject) => {
    const u = new URL(url)
    const req = https.request(
      { hostname: u.hostname, path: u.pathname + u.search, method: 'POST', headers: { ...headers, 'Content-Length': body.length }, timeout: 10000 },
      (res) => { res.resume(); res.on('end', () => resolve(res.statusCode)) }
    )
    req.on('timeout', () => req.destroy(new Error('timeout')))
    req.on('error', reject)
    req.end(body)
  })

const send = (sub, payload, transport = httpsTransport) => {
  const body = encrypt(JSON.stringify(payload), sub.p256dh, sub.auth)
  const headers = {
    Authorization: `vapid t=${signJwt(new URL(sub.endpoint).origin)}, k=${vapid.publicKey}`,
    'Content-Encoding': 'aes128gcm',
    'Content-Type': 'application/octet-stream',
    TTL: '86400',
    Urgency: 'high'
  }
  return transport(sub.endpoint, headers, body)
}

// Tell every device of `user` about a new message from `from`.
// kind: 'text' or 'voice'. The text is included only for devices that asked for previews.
const notify = async (user, { from, kind, text }, transport = httpsTransport) => {
  const list = Object.entries(subs).filter(([, v]) => v.user === user)
  const results = []
  for (const [id, sub] of list) {
    const what = kind === 'voice' ? 'Voice message' : String(text || '').slice(0, 120)
    const payload = {
      title: `New message from ${from}`,
      body: sub.preview ? what : 'Open Rachel Motion Messenger to read it.',
      tag: `chat:${from}`,
      from,
      url: `/chat.html?chat=${encodeURIComponent(from)}`
    }
    try {
      const status = await send(sub, payload, transport)
      if (status === 404 || status === 410) {
        delete subs[id] // the device unsubscribed or was removed
        saveSubs()
      } else if (status >= 300) {
        console.warn(`Push service answered ${status} for a device of ${user}`)
      }
      results.push(status)
    } catch (e) {
      console.warn(`Could not send a notification to a device of ${user} - ${e.message}`)
      results.push(0)
    }
  }
  return results
}

module.exports = { publicKey, subscribe, unsubscribe, notify, countFor, encrypt, signJwt, endpointOk }

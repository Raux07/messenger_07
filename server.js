// Rachel Motion Messenger — server.
const express = require('express')
const app = express()
const cors = require('cors')
const { createServer } = require('http')
const path = require('path')
const { Server } = require('socket.io')
const auth = require('./auth')
const messages = require('./messages')
const calls = require('./calls')
const push = require('./push')
const attachChat = require('./chat')

app.use(cors())
app.use(express.json({ limit: '4kb' }))
app.use(express.static(path.join(__dirname, 'client')))

const port = process.env.PORT || 3500
const server = createServer(app)
const io = new Server(server)

// ---------- Sign up / sign in ----------
const credentials = (req) => {
  const { username, password } = req.body || {}
  return { username, password }
}

app.post('/api/register', async (req, res) => {
  const { username, password } = credentials(req)
  const result = await auth.register(username, password)
  if (result.error) return res.status(result.status).json({ error: result.error })
  res.json({ token: auth.makeToken(result.name), username: result.name })
})

app.post('/api/login', async (req, res) => {
  const { username, password } = credentials(req)
  const key = `${req.ip}|${String(username).toLowerCase()}`

  const wait = auth.lockedFor(key)
  if (wait) {
    return res.status(429).json({ error: `Too many attempts. Try again in ${wait} seconds.` })
  }

  const name = await auth.verify(username, password)
  if (!name) {
    console.log(`-- sign in refused for "${username}": ${auth.hasAccount(username) ? 'wrong password' : 'no such account'}`)
    auth.recordFail(key)
    return res.status(401).json({ error: 'Wrong nickname or password.' })
  }

  auth.clearFails(key)
  res.json({ token: auth.makeToken(name), username: name })
})

// ---------- Private messages ----------
const chat = attachChat(io, { auth, messages, calls, push })

const bearer = (req) => {
  const header = req.get('authorization') || ''
  return header.startsWith('Bearer ') ? header.slice(7) : ''
}

// Upload a voice message: raw audio in the body, details in the address.
app.post('/api/voice', express.raw({ type: () => true, limit: '2mb' }), (req, res) => {
  const name = auth.readToken(bearer(req))
  if (!name) return res.status(401).json({ error: 'Please sign in again.' })

  const result = chat.sendVoice(name, {
    to: req.query.to,
    duration: req.query.duration,
    peaks: req.query.peaks,
    contentType: req.get('content-type'),
    buffer: req.body
  })
  if (result.error) return res.status(result.status).json({ error: result.error })
  res.json({ ok: true, message: result.message })
})

// Listen to a voice message (only the two people in the conversation).
app.get('/api/voice/:id', (req, res) => {
  const name = auth.readToken(bearer(req))
  if (!name) return res.status(401).json({ error: 'Please sign in again.' })

  const found = chat.readVoice(name, req.params.id)
  if (!found) return res.status(404).json({ error: 'Voice message not found.' })

  res.set({ 'Content-Type': found.mime, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, max-age=3600' })
  res.send(found.data)
})

// ---------- Notifications when the site is closed ----------
app.get('/api/push/key', (req, res) => res.json({ key: push.publicKey() }))

app.post('/api/push/subscribe', (req, res) => {
  const name = auth.readToken(bearer(req))
  if (!name) return res.status(401).json({ error: 'Please sign in again.' })
  const { subscription, preview } = req.body || {}
  const result = push.subscribe(name, subscription, preview)
  if (result.error) return res.status(400).json({ error: result.error })
  res.json({ ok: true })
})

app.post('/api/push/unsubscribe', (req, res) => {
  const name = auth.readToken(bearer(req))
  if (!name) return res.status(401).json({ error: 'Please sign in again.' })
  res.json(push.unsubscribe(name, (req.body || {}).endpoint))
})

// Friendly JSON errors (too large, broken JSON, ...)
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err)
  const status = err.status || 500
  res.status(status).json({ error: status === 413 ? 'The voice message is too large.' : 'Something went wrong.' })
})

server.listen(port, () => {
  console.log(`Your server running at http://localhost:${port}`)
  console.log(`Accounts file: ${auth.info().file} (${auth.info().count} accounts)`)
  console.log(`Messages file: ${messages.info().file} (${messages.info().count} messages)`)
  console.log(`Calls file: ${calls.info().file} (${calls.info().count} calls)`)
})

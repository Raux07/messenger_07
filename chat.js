// Chat events for private messages. Works with a Socket.IO server (or a test double).
const voice = require('./voice')

const MAX_TEXT = 2000
const RING_MS = Number(process.env.RM_RING_MS) || 30000

module.exports = function attachChat(io, { auth, messages, calls = require('./calls'), push = null }) {
  const online = new Map() // nickname -> set of socket ids (one per open tab)
  const visible = new Map() // socket id -> is that tab in front of the person right now?

  // Notify a person about a new message when no tab of theirs is in front of them
  // (site closed, or only open in the background). The browser then shows a notification.
  const hasVisibleTab = (name) => [...(online.get(name) || [])].some((id) => visible.get(id))
  const notifyAway = (to, from, kind, text) => {
    if (!push || hasVisibleTab(to)) return
    try {
      Promise.resolve(push.notify(to, { from, kind, text })).catch(() => {})
    } catch (e) {
      console.warn('Could not send a notification -', e.message) // never break messaging because of a notification
    }
  }

  // Simple limiter: at most `max` actions per 10 seconds for one user.
  const limiter = (max) => {
    const log = new Map()
    return (user) => {
      const now = Date.now()
      const recent = (log.get(user) || []).filter((t) => now - t < 10000)
      recent.push(now)
      log.set(user, recent)
      return recent.length > max
    }
  }
  const sendingTooFast = limiter(20)
  const searchingTooFast = limiter(40)
  const typingTooFast = limiter(30)
  const callingTooFast = limiter(10)

  // Only signed-in users may connect.
  io.use((socket, next) => {
    const name = auth.readToken(socket.handshake.auth && socket.handshake.auth.token)
    if (!name) return next(new Error('unauthorized'))
    socket.data.username = name
    next()
  })

  const room = (name) => `user:${name}`

  // ----- Calls (the server only relays the connection setup, audio/video go peer to peer) -----
  const active = new Map() // call id -> call
  const inCall = new Map() // nickname -> call id

  const endCall = (call, reason) => {
    if (!active.has(call.id)) return
    active.delete(call.id)
    inCall.delete(call.from)
    inCall.delete(call.to)
    clearTimeout(call.timer)
    const status = call.answeredAt ? 'completed'
      : reason === 'declined' ? 'declined'
      : reason === 'cancelled' ? 'cancelled'
      : 'missed'
    calls.finish(call.id, status)
    io.to(room(call.from)).to(room(call.to)).emit('call:ended', { id: call.id, reason })
    io.to(room(call.from)).to(room(call.to)).emit('calls:changed', {})
  }

  io.on('connection', (socket) => {
    const me = socket.data.username

    console.log(`-- ${me} connected`)
    socket.join(room(me))

    const wasOnline = online.has(me)
    if (!wasOnline) online.set(me, new Set())
    online.get(me).add(socket.id)
    visible.set(socket.id, true)
    if (!wasOnline) io.emit('presence', { user: me, online: true })
    // The newcomer gets the full list of who is online right now.
    socket.emit('presence:all', { users: Array.from(online.keys()) })

    // Every handler accepts (payload, callback) or just (callback).
    const handle = (event, fn) => {
      socket.on(event, (payload, cb) => {
        if (typeof payload === 'function') {
          cb = payload
          payload = {}
        }
        const reply = (data) => { if (typeof cb === 'function') cb(data) }
        try {
          fn(payload || {}, reply)
        } catch (e) {
          console.error(`Error in ${event}:`, e.message)
          reply({ ok: false, error: 'Something went wrong on the server.' })
        }
      })
    }

    handle('chats:list', (p, reply) => {
      const chats = messages.conversations(me).map((c) => ({ ...c, online: online.has(c.peer) }))
      reply({ ok: true, me, chats })
    })

    handle('chat:history', (p, reply) => {
      const peer = auth.canonical(p.peer)
      if (!peer) return reply({ ok: false, error: 'This user does not exist.' })
      const list = messages.history(me, peer)
      messages.markRead(me, peer)
      io.to(room(me)).emit('chat:unread', { peer, unread: 0 })
      reply({ ok: true, peer, online: online.has(peer), messages: list })
    })

    handle('chat:read', (p, reply) => {
      const peer = auth.canonical(p.peer)
      if (!peer) return reply({ ok: false })
      messages.markRead(me, peer)
      io.to(room(me)).emit('chat:unread', { peer, unread: 0 })
      reply({ ok: true })
    })

    handle('chat:send', (p, reply) => {
      const to = auth.canonical(p.to)
      const text = typeof p.text === 'string' ? p.text.trim() : ''
      if (!to) return reply({ ok: false, error: 'This user does not exist.' })
      if (to === me) return reply({ ok: false, error: 'You cannot message yourself.' })
      if (!text) return reply({ ok: false, error: 'The message is empty.' })
      if (text.length > MAX_TEXT) {
        return reply({ ok: false, error: `The message is too long (max ${MAX_TEXT} characters).` })
      }
      if (sendingTooFast(me)) return reply({ ok: false, error: 'You are sending messages too fast.' })

      const message = messages.add(me, to, text)
      if (!message) return reply({ ok: false, error: 'Could not save the message. See the server terminal.' })

      // Only the two people in this conversation get the message (all their open tabs).
      io.to(room(me)).to(room(to)).emit('chat:message', message)
      notifyAway(to, me, 'text', message.text)
      reply({ ok: true, message })
    })

    // The page tells the server whether it is in front of the person (visible) or hidden.
    handle('app:visibility', (p) => visible.set(socket.id, Boolean(p.visible)))

    handle('chat:typing', (p) => {
      const to = auth.canonical(p.to)
      if (!to || to === me || typingTooFast(me)) return
      io.to(room(to)).emit('chat:typing', { from: me, kind: p.kind === 'voice' ? 'voice' : 'text' })
    })

    handle('calls:list', (p, reply) => reply({ ok: true, calls: calls.list(me) }))

    handle('call:invite', (p, reply) => {
      const to = auth.canonical(p.to)
      if (!to) return reply({ ok: false, error: 'This user does not exist.' })
      if (to === me) return reply({ ok: false, error: 'You cannot call yourself.' })
      if (inCall.has(me)) return reply({ ok: false, error: 'You are already in a call.' })
      if (!online.has(to)) return reply({ ok: false, error: `${to} is offline.` })
      if (inCall.has(to)) return reply({ ok: false, error: `${to} is on another call.` })
      if (callingTooFast(me)) return reply({ ok: false, error: 'Too many calls. Wait a moment.' })

      const rec = calls.add({ from: me, to, video: p.video })
      const call = { id: rec.id, from: me, to, video: rec.video, callerSocket: socket.id, calleeSocket: null, answeredAt: null, timer: null }
      call.timer = setTimeout(() => endCall(call, 'missed'), RING_MS)
      active.set(call.id, call)
      inCall.set(me, call.id)
      inCall.set(to, call.id)

      io.to(room(to)).emit('call:incoming', { id: call.id, from: me, video: call.video })
      reply({ ok: true, id: call.id })
    })

    handle('call:answer', (p, reply) => {
      const call = active.get(Number(p.id))
      if (!call || call.to !== me || call.answeredAt) return reply({ ok: false, error: 'This call is no longer available.' })
      if (!p.accept) {
        endCall(call, 'declined')
        return reply({ ok: true })
      }
      call.answeredAt = Date.now()
      call.calleeSocket = socket.id
      calls.answer(call.id)
      clearTimeout(call.timer)
      io.to(call.callerSocket).emit('call:accepted', { id: call.id })
      io.to(room(me)).emit('call:answered', { id: call.id, by: socket.id }) // other tabs stop ringing
      reply({ ok: true })
    })

    // Connection setup messages go only to the other side of an answered call.
    handle('call:signal', (p, reply) => {
      const call = active.get(Number(p.id))
      if (!call || !call.answeredAt) return reply({ ok: false })
      const target = socket.id === call.callerSocket ? call.calleeSocket
        : socket.id === call.calleeSocket ? call.callerSocket
        : null
      if (!target || !p.data || typeof p.data !== 'object' || JSON.stringify(p.data).length > 20000) return reply({ ok: false })
      io.to(target).emit('call:signal', { id: call.id, data: p.data })
      reply({ ok: true })
    })

    handle('call:hangup', (p, reply) => {
      const call = active.get(Number(p.id))
      if (!call || (call.from !== me && call.to !== me)) return reply({ ok: false })
      endCall(call, call.answeredAt ? 'ended' : call.from === me ? 'cancelled' : 'declined')
      reply({ ok: true })
    })

    handle('users:search', (p, reply) => {
      if (searchingTooFast(me)) return reply({ ok: false, error: 'Too many searches. Wait a moment.' })
      const users = auth.search(p.q, me).map((name) => ({ name, online: online.has(name) }))
      reply({ ok: true, users })
    })

    socket.on('disconnect', () => {
      console.log(`-- ${me} disconnected`)
      visible.delete(socket.id)
      active.forEach((call) => {
        if (call.callerSocket === socket.id || call.calleeSocket === socket.id) endCall(call, 'dropped')
      })
      const ids = online.get(me)
      if (!ids) return
      ids.delete(socket.id)
      if (ids.size === 0) {
        online.delete(me)
        io.emit('presence', { user: me, online: false })
      }
    })
  })

  // ----- Voice messages (uploaded over HTTP, delivered like any message) -----
  const sendVoice = (me, p) => {
    const to = auth.canonical(p.to)
    if (!to) return { status: 404, error: 'This user does not exist.' }
    if (to === me) return { status: 400, error: 'You cannot message yourself.' }

    const info = voice.inspect(p)
    if (info.error) return info
    if (sendingTooFast(me)) return { status: 429, error: 'You are sending messages too fast.' }

    const message = messages.add(me, to, '', {
      voice: { duration: info.duration, mime: info.mime, peaks: info.peaks }
    })
    if (!message) return { status: 500, error: 'Could not save the message. See the server terminal.' }

    try {
      voice.write(message.id, info.mime, p.buffer)
    } catch (e) {
      messages.remove(message.id)
      console.error('Could not save the voice file -', e.message)
      return { status: 500, error: 'Could not save the voice message. See the server terminal.' }
    }

    io.to(room(me)).to(room(to)).emit('chat:message', message)
    notifyAway(to, me, 'voice')
    return { message }
  }

  // Only the two people in the conversation may listen.
  const readVoice = (name, id) => {
    const m = messages.get(id)
    if (!m || !m.voice) return null
    if (m.from !== name && m.to !== name) return null
    try {
      return { mime: m.voice.mime, data: voice.read(m.id, m.voice.mime) }
    } catch (e) {
      return null
    }
  }

  return { sendVoice, readVoice }
}

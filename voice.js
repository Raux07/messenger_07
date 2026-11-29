// Voice messages: checks the uploaded audio and stores it in data/voice/.
const fs = require('fs')
const path = require('path')

const DATA_DIR = process.env.RM_DATA_DIR || path.join(__dirname, 'data')
const VOICE_DIR = path.join(DATA_DIR, 'voice')

const MAX_BYTES = 2 * 1024 * 1024
const MAX_SECONDS = 120
const MIN_SECONDS = 0.5
const MAX_PEAKS = 64

const starts = (buf, text, offset = 0) => buf.length >= offset + text.length && buf.toString('latin1', offset, offset + text.length) === text

// Allowed formats. The first bytes of the file must really look like that format.
const TYPES = {
  'audio/webm': { ext: 'webm', check: (b) => b.length > 4 && b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3 },
  'audio/ogg': { ext: 'ogg', check: (b) => starts(b, 'OggS') },
  'audio/mp4': { ext: 'm4a', check: (b) => starts(b, 'ftyp', 4) }
}
const ALIASES = { 'video/webm': 'audio/webm', 'video/mp4': 'audio/mp4', 'audio/x-m4a': 'audio/mp4' }

const parsePeaks = (raw) => {
  const list = Array.isArray(raw) ? raw : typeof raw === 'string' ? raw.split(',') : []
  return list
    .slice(0, MAX_PEAKS)
    .map((v) => Math.round(Number(v)))
    .filter((v) => Number.isFinite(v))
    .map((v) => Math.min(100, Math.max(0, v)))
}

// Returns { mime, ext, duration, peaks } or { status, error }.
const inspect = ({ contentType, buffer, duration, peaks }) => {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    return { status: 400, error: 'The voice message is empty.' }
  }
  if (buffer.length > MAX_BYTES) {
    return { status: 413, error: 'The voice message is too large.' }
  }

  let mime = String(contentType || '').split(';')[0].trim().toLowerCase()
  mime = ALIASES[mime] || mime
  const type = TYPES[mime]
  if (!type || !type.check(buffer)) {
    return { status: 415, error: 'This audio format is not supported.' }
  }

  const seconds = Number(duration)
  if (!Number.isFinite(seconds) || seconds < MIN_SECONDS || seconds > MAX_SECONDS + 5) {
    return { status: 400, error: `A voice message can be up to ${MAX_SECONDS} seconds long.` }
  }

  return { mime, ext: type.ext, duration: Math.round(seconds * 10) / 10, peaks: parsePeaks(peaks) }
}

// Files are named by the message id, which the server creates (never by the user).
const fileFor = (id, mime) => path.join(VOICE_DIR, `${id}.${TYPES[mime].ext}`)

const write = (id, mime, buffer) => {
  fs.mkdirSync(VOICE_DIR, { recursive: true })
  fs.writeFileSync(fileFor(id, mime), buffer)
}

const read = (id, mime) => fs.readFileSync(fileFor(id, mime))

module.exports = { inspect, write, read, MAX_BYTES, MAX_SECONDS }

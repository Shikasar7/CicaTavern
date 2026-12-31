// @ts-check
// A WebSocket client over Node's own http and https: 设置 → 网络代理 holds for it as for any other request (agentFor), and
// there is no need for the global WebSocket, which takes no proxy of ours and is not in every Node the app runs on.
import crypto from 'node:crypto'
import http from 'node:http'
import https from 'node:https'
import { msg } from '../i18n.mjs'
import { readText } from '../provider-protocols/common.mjs'
import { abortError, agentFor } from '../providers.mjs'

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11'
const [MORE, TEXT, BINARY, CLOSE, PING, PONG] = [0, 1, 2, 8, 9, 10]
// The most one message may come to: far past any event of a reply, and a peer gone wrong does not fill the memory.
export const MESSAGE_MOST = 16 * 1024 * 1024
// How long a closed connection gets to send its last words.
const LINGER_MS = 1000

/** One whole frame as a client must send it: masked. */
function maskedFrame(opcode, data) {
  const extra = data.length < 126 ? 0 : data.length < 65536 ? 2 : 8
  const frame = Buffer.allocUnsafe(6 + extra + data.length)
  frame[0] = 0x80 | opcode
  frame[1] = 0x80 | (extra === 0 ? data.length : extra === 2 ? 126 : 127)
  if (extra === 2) frame.writeUInt16BE(data.length, 2)
  if (extra === 8) frame.writeBigUInt64BE(BigInt(data.length), 2)
  const mask = crypto.randomBytes(4)
  const at = 6 + extra
  mask.copy(frame, at - 4)
  for (let i = 0; i < data.length; i++) frame[at + i] = data[i] ^ mask[i & 3]
  return frame
}

/** Takes bytes as they come and calls `onFrame(opcode, fin, data)` at each whole frame; throws at one no server may send. */
function frameReader(onFrame) {
  let held = Buffer.alloc(0)
  return chunk => {
    held = held.length ? Buffer.concat([held, chunk]) : chunk
    while (held.length >= 2) {
      const fin = (held[0] & 0x80) !== 0
      const opcode = held[0] & 0x0f
      const short = held[1] & 0x7f
      const at = short === 127 ? 10 : short === 126 ? 4 : 2
      // Extension bits (none was agreed on), a masked frame, or a control frame too long or in pieces.
      if (held[0] & 0x70 || held[1] & 0x80 || (opcode >= CLOSE && (!fin || short > 125))) throw new Error('bad frame')
      if (held.length < at) return
      const size = short === 127 ? Number(held.readBigUInt64BE(2)) : short === 126 ? held.readUInt16BE(2) : short
      if (size > MESSAGE_MOST) throw new Error('message too large')
      if (held.length < at + size) return
      const data = held.subarray(at, at + size)
      held = held.subarray(at + size)
      onFrame(opcode, fin, data)
    }
  }
}

const cutOff = why => Object.assign(new Error(why), { code: 'ECONNRESET' })

/** The connection once it is open: { send(text, onSent), ping(), close() }. */
function connection(socket, head, { onMessage, onPong, onClose }) {
  let parts = null
  let size = 0
  let over = false
  let told = false
  const gone = error => {
    if (told) return
    told = true
    onClose(error)
  }
  const write = (opcode, data, onSent) => {
    if (!over) socket.write(maskedFrame(opcode, data), onSent)
  }
  const close = (code = 1000) => {
    if (over) return
    const data = Buffer.alloc(2)
    data.writeUInt16BE(code)
    write(CLOSE, data)
    over = true
    socket.destroySoon()
    // A peer that reads nothing would hold the last frame, and the process, for good.
    setTimeout(() => socket.destroy(), LINGER_MS).unref()
  }
  const read = frameReader((opcode, fin, data) => {
    if (over) return
    if (opcode === PING) return write(PONG, data)
    if (opcode === PONG) return onPong()
    if (opcode === CLOSE) {
      const code = data.length >= 2 ? data.readUInt16BE(0) : 1005
      gone(cutOff(`WebSocket closed: ${code} ${data.subarray(2).toString('utf8')}`.trim()))
      return close()
    }
    // A message in pieces has its kind in the first one; frames of control may come between them.
    if (opcode === MORE ? !parts : parts || (opcode !== TEXT && opcode !== BINARY)) throw new Error('bad frame')
    parts ??= []
    parts.push(data)
    size += data.length
    if (size > MESSAGE_MOST) throw new Error('message too large')
    if (!fin) return
    // Put together before it is read as text: a character may be cut between two pieces.
    const text = Buffer.concat(parts).toString('utf8')
    parts = null
    size = 0
    onMessage(text)
  })
  const take = chunk => {
    try {
      read(chunk)
    } catch (error) {
      gone(cutOff(`WebSocket: ${error.message}`))
      close(1002)
    }
  }
  socket.setTimeout(0)
  socket.setNoDelay(true)
  socket.on('data', take)
  socket.on('error', gone)
  socket.on('close', () => {
    over = true
    gone(cutOff('WebSocket closed'))
  })
  if (head.length) take(head)
  return { send: (text, onSent) => write(TEXT, Buffer.from(text, 'utf8'), onSent), ping: () => write(PING, Buffer.alloc(0)), close: () => close() }
}

/**
 * Opens a WebSocket (ws: or wss:).
 * @param timeout - how long opening it may take, in milliseconds.
 * @param onMessage, onPong - onMessage(text) at each message, onPong() at each answer to a ping.
 * @param onClose - onClose(error), once, when it is over, whoever ended it.
 * @returns the connection. A server that answers with something else rejects with { providerStatus, body }.
 */
export function openSocket(address, { headers = {}, proxy = null, signal, timeout, onMessage, onPong = () => {}, onClose }) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(abortError(signal))
    const url = new URL(address.replace(/^ws/, 'http'))
    const key = crypto.randomBytes(16).toString('base64')
    const req = (url.protocol === 'https:' ? https : http).request(url, {
      agent: agentFor(url, proxy),
      headers: { ...headers, connection: 'Upgrade', upgrade: 'websocket', 'sec-websocket-version': '13', 'sec-websocket-key': key },
    })
    const stop = () => req.destroy(abortError(signal))
    const timer = setTimeout(() => req.destroy(Object.assign(new Error(msg`请求超时`), { code: 'ETIMEDOUT' })), timeout)
    signal?.addEventListener('abort', stop, { once: true })
    const settle = (settled, value) => {
      clearTimeout(timer)
      signal?.removeEventListener('abort', stop)
      settled(value)
    }
    req.on('error', error => settle(reject, error))
    req.on('response', res => {
      readText(res).then(body => settle(reject, Object.assign(new Error(`${res.statusCode}`), { providerStatus: res.statusCode, body })), error => settle(reject, error))
    })
    req.on('upgrade', (res, socket, head) => {
      if (res.headers['sec-websocket-accept'] !== crypto.createHash('sha1').update(key + GUID).digest('base64')) {
        socket.on('error', () => {})
        socket.destroy()
        return settle(reject, cutOff('WebSocket: bad handshake'))
      }
      settle(resolve, connection(socket, head, { onMessage, onPong, onClose }))
    })
    req.end()
  })
}

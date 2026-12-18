// 多端同步 (plans/36): how two devices talk. A port of its own (only /sync/v1/…, no pages, no cookie), found on the
// local network by a UDP broadcast, opened with a pairing code once: an X25519 exchange, then the code proved digit by
// digit (digitSeal), giving a key only the two have. Every request after that is sealed with it (AES-256-GCM), carries
// a fresh id and the time, and is refused a second time or ten minutes late.
import { createCipheriv, createDecipheriv, createHmac, createPublicKey, diffieHellman, generateKeyPairSync, hkdfSync, randomBytes, timingSafeEqual } from 'node:crypto'
import { createServer, Agent, request } from 'node:http'
import { createSocket } from 'node:dgram'
import { networkInterfaces } from 'node:os'
import { msg } from '../i18n.mjs'

export const PROTO = 2
export const DISCOVERY_PORT = 47391
const ASK = Buffer.from(`CICATAVERN-SYNC?${PROTO}`)
const SKEW = 10 * 60 * 1000
export const MAX_BODY = 6 * 1024 * 1024
export const CHUNK = 4 * 1024 * 1024
// How often a call still being worked on says so: well inside the time the asking side waits without a word.
const BEAT_MS = 15 * 1000

// ─── Keys ───────────────────────────────────────────────────────────

export function newKeyPair() {
  const { privateKey, publicKey } = generateKeyPairSync('x25519')
  return { privateKey, pub: publicKey.export({ type: 'spki', format: 'der' }).toString('base64') }
}

/** The pairing secret from this side's private key and the other side's public one, tied to this pairing. */
export function pairSecret(privateKey, otherPub, pairId) {
  const publicKey = createPublicKey({ key: Buffer.from(String(otherPub), 'base64'), format: 'der', type: 'spki' })
  const shared = diffieHellman({ privateKey, publicKey })
  return Buffer.from(hkdfSync('sha256', shared, Buffer.from(String(pairId)), 'cicatavern-sync-pair', 32))
}

/**
 * One digit of the code, sealed: each side first sends its digit under a nonce of its own, and opens it (sends the
 * nonce) once it has the other's. One proof over the whole code went to whoever answered the phone, and a million codes
 * are tried in a second: a computer posing as the real one had the code before it ran out. This way a stranger has to
 * commit to a digit before seeing it, and is found out at the first wrong one; the code is void then.
 * `transcript` has both public keys in it, so what one side of a stranger in the middle sends is no use on the other.
 */
export function digitSeal(nonce, role, index, digit, transcript) {
  return createHmac('sha256', Buffer.from(String(nonce), 'hex')).update(`cicatavern-sync-digit|${role}|${index}|${digit}|${transcript}`).digest('hex')
}
export const newNonce = () => randomBytes(32).toString('hex')
export const isNonce = value => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value)

/** After the digits: that both came to the same secret. role 'client' or 'hub', over everything both sides sent. */
export function pairProof(secret, role, transcript) {
  return createHmac('sha256', secret).update(`${role}|${transcript}`).digest('hex')
}
export const sameProof = (a, b) => {
  const left = Buffer.from(String(a ?? ''), 'hex')
  const right = Buffer.from(String(b ?? ''), 'hex')
  return left.length === 32 && left.length === right.length && timingSafeEqual(left, right)
}
/** The key the two keep: from the pairing secret, never the secret itself. */
export const pairKey = secret => Buffer.from(hkdfSync('sha256', secret, Buffer.alloc(0), 'cicatavern-sync-key', 32)).toString('base64')

/** header (JSON) and payload (bytes) sealed: iv | ciphertext | tag. `aad` ties it to who and what. */
export function seal(key, aad, header, payload = Buffer.alloc(0)) {
  const head = Buffer.from(JSON.stringify(header), 'utf8')
  const size = Buffer.alloc(4)
  size.writeUInt32BE(head.length)
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  cipher.setAAD(Buffer.from(aad, 'utf8'))
  const body = Buffer.concat([cipher.update(Buffer.concat([size, head, payload])), cipher.final()])
  return Buffer.concat([iv, body, cipher.getAuthTag()])
}

/** → { header, payload }; throws when the key or `aad` is not the one it was sealed with. */
export function unseal(key, aad, sealed) {
  if (sealed.length < 32) throw new Error('short')
  const decipher = createDecipheriv('aes-256-gcm', key, sealed.subarray(0, 12))
  decipher.setAAD(Buffer.from(aad, 'utf8'))
  decipher.setAuthTag(sealed.subarray(sealed.length - 16))
  const plain = Buffer.concat([decipher.update(sealed.subarray(12, sealed.length - 16)), decipher.final()])
  const size = plain.readUInt32BE(0)
  return { header: JSON.parse(plain.subarray(4, 4 + size).toString('utf8')), payload: plain.subarray(4 + size) }
}

// ─── Addresses ──────────────────────────────────────────────────────

/** Addresses a device on the same network (or Tailscale) has: anything else is refused at the door. */
export function isPrivateAddress(address) {
  const ip = String(address ?? '').replace(/^::ffff:/i, '').toLowerCase()
  const v4 = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(ip)
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])]
    return a === 10 || a === 127 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254) || (a === 100 && b >= 64 && b <= 127)
  }
  return ip === '::1' || /^f[cd][0-9a-f]{2}:/.test(ip) || /^fe[89ab][0-9a-f]:/.test(ip)
}

/** Where a broadcast reaches: every IPv4 network this device is on, and the plain one. */
export function broadcastTargets() {
  const out = new Set(['255.255.255.255'])
  let interfaces = {}
  try {
    interfaces = networkInterfaces()
  } catch {}
  for (const list of Object.values(interfaces)) {
    for (const info of list ?? []) {
      if (info.internal || !(info.family === 'IPv4' || info.family === 4) || !info.netmask) continue
      const ip = info.address.split('.').map(Number)
      const mask = info.netmask.split('.').map(Number)
      out.add(ip.map((part, i) => (part | (~mask[i] & 255)) & 255).join('.'))
    }
  }
  return [...out]
}

// ─── The listening side ─────────────────────────────────────────────

const readBody = (req, limit) => new Promise((resolve, reject) => {
  let chunks = []
  let size = 0
  req.on('data', chunk => {
    size += chunk.length
    if (size > limit) {
      // Read on and dropped: cut off in the middle, the other side would see a broken connection and not the answer.
      chunks = []
      reject(Object.assign(new Error('too big'), { status: 413 }))
      if (size > 8 * limit) req.destroy()
      return
    }
    chunks.push(chunk)
  })
  req.on('end', () => resolve(Buffer.concat(chunks)))
  req.on('error', reject)
})

/**
 * The sync port. `hooks`:
 *   hello() → the plain answer to who is there;
 *   pair: { start, seal, open, finish }(body, address) → plain JSON (throw { status } to refuse);
 *   keyOf(deviceId) → the pair key (base64) or null;
 *   call(deviceId, op, args, payload, address) → { result, payload? }.
 */
export function createSyncServer(hooks, { beat = BEAT_MS, clock = Date.now } = {}) {
  const seen = new Map()
  const fresh = id => {
    const now = Date.now()
    for (const [one, at] of seen) if (now - at > 2 * SKEW) seen.delete(one)
    if (seen.has(id)) return false
    seen.set(id, now)
    return true
  }
  const plain = (res, status, value) => {
    res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' })
    res.end(JSON.stringify(value))
  }
  const server = createServer(async (req, res) => {
    const address = req.socket.remoteAddress
    if (!isPrivateAddress(address)) return req.socket.destroy()
    try {
      const url = new URL(req.url, 'http://sync')
      if (req.method === 'GET' && url.pathname === '/sync/v1/hello') return plain(res, 200, await hooks.hello())
      const step = /^\/sync\/v1\/pair\/(start|seal|open|finish)$/.exec(url.pathname)?.[1]
      if (req.method === 'POST' && step) {
        const body = JSON.parse((await readBody(req, 16 * 1024)).toString('utf8') || '{}')
        return plain(res, 200, await hooks.pair[step](body && typeof body === 'object' ? body : {}, address))
      }
      if (req.method === 'POST' && url.pathname === '/sync/v1/call') {
        const device = String(req.headers['x-sync-device'] ?? '')
        const op = String(req.headers['x-sync-op'] ?? '')
        const key = /^[\w-]{1,64}$/.test(device) ? await hooks.keyOf(device) : null
        if (!key) return plain(res, 401, { error: 'unpaired' })
        const sealed = await readBody(req, MAX_BODY + 64 * 1024)
        const secret = Buffer.from(key, 'base64')
        let opened
        try {
          opened = unseal(secret, `${device}|${op}`, sealed)
        } catch {
          return plain(res, 401, { error: 'unpaired' })
        }
        const { header, payload } = opened
        if (header.op !== op || typeof header.id !== 'string' || Math.abs(clock() - Number(header.ts)) > SKEW || !fresh(header.id)) return plain(res, 409, { error: 'stale' })
        let answer
        // The first look at a big library reads every picture: minutes with nothing to send. Said to be going on (102),
        // so the asking side waits for it and still notices at once when the other device is gone.
        const beating = setInterval(() => {
          if (!res.headersSent && !res.destroyed) res.writeProcessing()
        }, beat)
        try {
          const done = await hooks.call(device, op, header.args ?? {}, payload, address)
          answer = { header: { ok: true, result: done?.result ?? null }, payload: done?.payload }
        } catch (error) {
          answer = { header: { ok: false, error: error.message, status: error.status ?? 500, code: error.code } }
        } finally {
          clearInterval(beating)
        }
        const out = seal(secret, `${device}|${op}|${header.id}`, answer.header, answer.payload)
        res.writeHead(200, { 'content-type': 'application/octet-stream', 'cache-control': 'no-store' })
        return res.end(out)
      }
      plain(res, 404, { error: 'not found' })
    } catch (error) {
      if (!res.headersSent) plain(res, error.status ?? 500, { error: error.message })
      else res.end()
    }
  })
  server.requestTimeout = 10 * 60 * 1000
  // One that comes while it listens (no more sockets to be had) must not take the app down.
  server.on('error', () => {})
  return server
}

/** Answers broadcasts asking who is there, with `info()`. → { close } (a port in use: no answers, not an error). */
export function startResponder(info, { port = DISCOVERY_PORT } = {}) {
  const socket = createSocket({ type: 'udp4', reuseAddr: true })
  const close = () => { try { socket.close() } catch {} }
  // A second one after it is closed too.
  socket.on('error', close)
  socket.on('message', async (message, from) => {
    if (!message.equals(ASK) || !isPrivateAddress(from.address)) return
    try {
      socket.send(Buffer.from(JSON.stringify({ app: 'cicatavern-sync', ...(await info()) })), from.port, from.address)
    } catch {}
  })
  try {
    socket.bind(port)
  } catch {}
  socket.unref()
  return { close }
}

/** Who answers on the local network within `wait` ms: [{ deviceId, name, host, port, proto, pairing }]. */
export function discover({ port = DISCOVERY_PORT, wait = 1500, targets = broadcastTargets() } = {}) {
  return new Promise(resolve => {
    const found = new Map()
    const socket = createSocket({ type: 'udp4' })
    let repeat, deadline
    const done = () => {
      clearTimeout(repeat)
      clearTimeout(deadline)
      try {
        socket.close()
      } catch {}
      resolve([...found.values()])
    }
    socket.on('error', done)
    socket.on('message', (message, from) => {
      try {
        const info = JSON.parse(message.toString('utf8'))
        if (info.app !== 'cicatavern-sync' || typeof info.deviceId !== 'string' || !Number.isInteger(info.port)) return
        found.set(info.deviceId, { deviceId: info.deviceId, name: String(info.name ?? ''), host: from.address, port: info.port, proto: info.proto, pairing: Boolean(info.pairing) })
      } catch {}
    })
    socket.bind(0, () => {
      try {
        socket.setBroadcast(true)
      } catch {}
      for (const target of targets) socket.send(ASK, port, target, () => {})
      // Asked twice: one packet of a broadcast is easily lost.
      repeat = setTimeout(() => {
        for (const target of targets) {
          try {
            socket.send(ASK, port, target, () => {})
          } catch {}
        }
      }, 300)
      deadline = setTimeout(done, wait)
    })
  })
}

// ─── The asking side ────────────────────────────────────────────────

// Its own agent: a proxy set for the providers must never carry these.
const agent = new Agent({ keepAlive: true, maxSockets: 4 })
const hostPart = host => (String(host).includes(':') && !String(host).startsWith('[') ? `[${host}]` : String(host))

/** A request to a device's sync port → { status, body (Buffer) }. */
export function send({ host, port }, pathname, { method = 'GET', body = null, headers = {}, timeout = 30000 } = {}) {
  return new Promise((resolve, reject) => {
    const req = request({ host: String(host).replace(/^\[|\]$/g, ''), port, path: pathname, method, agent, headers: { ...headers, ...(body ? { 'content-length': body.length } : {}) }, timeout }, res => {
      const chunks = []
      res.on('data', chunk => chunks.push(chunk))
      res.on('end', () => resolve({ status: res.statusCode, body: Buffer.concat(chunks) }))
      res.on('error', reject)
    })
    req.on('timeout', () => req.destroy(Object.assign(new Error('timeout'), { code: 'ETIMEDOUT' })))
    req.on('error', reject)
    if (body) req.write(body)
    req.end()
  })
}
export const addressOf = ({ host, port }) => `${hostPart(host)}:${port}`

/** Who is at an address (no key needed): { deviceId, name, proto, time, pairing } or throws. */
export async function hello(address, { timeout = 6000 } = {}) {
  const res = await send(address, '/sync/v1/hello', { timeout })
  if (res.status !== 200) throw Object.assign(new Error(`hello ${res.status}`), { status: res.status })
  return JSON.parse(res.body.toString('utf8'))
}

export async function postJson(address, pathname, value, { timeout = 15000 } = {}) {
  const res = await send(address, pathname, { method: 'POST', body: Buffer.from(JSON.stringify(value)), headers: { 'content-type': 'application/json' }, timeout })
  let answer
  try {
    answer = JSON.parse(res.body.toString('utf8'))
  } catch (error) {
    if (res.status !== 200) error.status = res.status
    throw error
  }
  if (res.status !== 200) throw Object.assign(new Error(answer?.error ?? `status ${res.status}`), { status: res.status, code: answer?.code })
  return answer
}

/**
 * A sealed call to a paired device. `offset`: its clock minus ours (from hello). → { result, payload }; a refusal
 * throws with `status` and `code` ('unpaired' when the other side no longer knows this device).
 */
export async function call({ address, me, peer, key, offset = 0 }, op, args = {}, payload, { timeout = 60000 } = {}) {
  const id = randomBytes(12).toString('hex')
  const secret = Buffer.from(key, 'base64')
  const body = seal(secret, `${me}|${op}`, { op, id, ts: Date.now() + offset, args }, payload)
  if (body.length > MAX_BODY) throw Object.assign(new Error(msg`这一项的文件太多，一次发不过去`), { status: 413, code: 'too-big' })
  const res = await send(address, '/sync/v1/call', { method: 'POST', body, headers: { 'content-type': 'application/octet-stream', 'x-sync-device': me, 'x-sync-op': op }, timeout })
  if (res.status !== 200) {
    let error = {}
    try {
      error = JSON.parse(res.body.toString('utf8'))
    } catch {}
    throw Object.assign(new Error(error.error ?? `status ${res.status}`), { status: res.status, code: error.error === 'unpaired' ? 'unpaired' : error.error })
  }
  const { header, payload: back } = unseal(secret, `${me}|${op}|${id}`, res.body)
  if (!header.ok) throw Object.assign(new Error(header.error), { status: header.status, code: header.code, remote: true })
  return { result: header.result, payload: back }
}

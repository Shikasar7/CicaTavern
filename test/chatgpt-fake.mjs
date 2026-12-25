// A made-up OpenAI for the ChatGPT 会员 tests: its sign-in, its model list and its Responses API over WebSocket, on this
// computer. `fake.mode` changes what it does next; `fake.seen` is what it was sent. Run as a script it stays up (port
// as the argument) and signs everyone in without asking: for trying the pages by hand.
import crypto from 'node:crypto'
import http from 'node:http'

const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url')
const PLAN_SCOPE = 'openid profile email offline_access resource.invoke chatgpt.tokens.use.direct'

/** One text frame (or another opcode), whole or in `parts` fragments, as a server sends it: not masked. */
export function frame(data, { opcode = 1, fin = true } = {}) {
  const body = Buffer.from(data)
  const head = body.length < 126 ? Buffer.from([0, body.length]) : body.length < 65536 ? Buffer.from([0, 126, 0, 0]) : Buffer.alloc(10)
  if (body.length >= 65536) { head[1] = 127; head.writeBigUInt64BE(BigInt(body.length), 2) } else if (body.length >= 126) head.writeUInt16BE(body.length, 2)
  head[0] = (fin ? 0x80 : 0) | opcode
  return Buffer.concat([head, body])
}

/** Calls `onFrame({ opcode, fin, data, masked })` for each whole frame in what comes. */
function frames(onFrame) {
  let held = Buffer.alloc(0)
  return chunk => {
    held = Buffer.concat([held, chunk])
    for (;;) {
      if (held.length < 2) return
      const masked = (held[1] & 0x80) !== 0
      let size = held[1] & 0x7f, at = 2
      if (size === 126) { if (held.length < 4) return; size = held.readUInt16BE(2); at = 4 } else if (size === 127) { if (held.length < 10) return; size = Number(held.readBigUInt64BE(2)); at = 10 }
      const mask = masked ? held.subarray(at, at + 4) : null
      if (masked) at += 4
      if (held.length < at + size) return
      const data = Buffer.from(held.subarray(at, at + size))
      if (mask) for (let i = 0; i < data.length; i++) data[i] ^= mask[i & 3]
      const one = { opcode: held[0] & 0x0f, fin: (held[0] & 0x80) !== 0, data, masked }
      held = held.subarray(at + size)
      onFrame(one)
    }
  }
}

/**
 * @returns { origin, endpoints, mode, seen, sockets, reply(fn), drop(code), close() }
 *   endpoints: what createChatgptLogin and createChatgptPlan take in place of OpenAI's.
 *   mode, one of: '' | sign-in: 'deny' 'no_client' 'nonce' 'signature' 'issuer' 'audience' 'expired' 'account' 'no_plan' |
 *     tokens: 'refresh_down' 'refresh_dead' 'revoke_down' | models: 'models_401' 'models_down' |
 *     socket: 'refuse_401' 'refuse_403' 'refuse_503' 'limit' 'not_eligible' 'unsupported_effort' 'failed' 'die_before' 'die_midway' 'silent' 'incomplete' 'split'
 *       'error' (what `fake.error` says: [status, code, message, param]) 'no_pong' (pings are not answered) 'quote' (refused, quoting the token)
 *       'die_thinking' (gone after the thinking) 'stall' (nothing more after the third piece)
 *   next: modes for the next requests over a socket, one each, before `mode` holds again.
 *   reply(fn): what a request is answered with, fn(body) → text (default: a line that says how many messages came).
 */
export async function startFakeChatgpt({ port = 0, words = 20 } = {}) {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 })
  const codes = new Map()
  const fake = { mode: '', next: [], error: [], seen: { authorize: [], token: [], revoke: [], models: 0, upgrades: [], requests: [], pings: 0, pongs: 0, unmasked: 0 }, sockets: new Set(), valid: null }
  let [count, answer] = [0, body => `收到 ${body.input.length} 条。雨落在瓦上，阿澄把铜钥匙推了过来。`]
  const json = (res, status, value) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(value))
  const grant = () => {
    fake.valid = { access: `access-token-${++count}-${crypto.randomBytes(8).toString('hex')}`, refresh: `refresh-token-${count}-${crypto.randomBytes(8).toString('hex')}` }
    return { access_token: fake.valid.access, refresh_token: fake.valid.refresh, token_type: 'Bearer', expires_in: 3600 }
  }
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1')
    let body = ''
    for await (const chunk of req) body += chunk
    const fields = new URLSearchParams(body)
    if (url.pathname === '/jwks') return json(res, 200, { keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256', use: 'sig' }] })
    if (url.pathname === '/authorize') {
      const q = url.searchParams
      fake.seen.authorize.push(Object.fromEntries(q))
      const back = new URL(q.get('redirect_uri'))
      if (fake.mode === 'deny') back.search = new URLSearchParams({ error: 'access_denied', state: q.get('state') })
      else {
        const code = crypto.randomBytes(12).toString('hex')
        codes.set(code, q)
        const issued = q.get('client_id') === 'dynamic_agent_client' ? { client_id: 'oaiapp_test1' } : {}
        back.search = new URLSearchParams({ code, state: q.get('state'), scope: PLAN_SCOPE, ...(fake.mode === 'no_client' ? {} : issued) })
      }
      return res.writeHead(302, { location: back.href }).end()
    }
    if (url.pathname === '/token') {
      fake.seen.token.push(Object.fromEntries(fields))
      if (fields.get('grant_type') === 'refresh_token') {
        await new Promise(resolve => setTimeout(resolve, 30))
        if (fake.mode === 'refresh_down') return json(res, 503, { detail: 'busy' })
        if (fake.mode === 'refresh_dead' || fields.get('refresh_token') !== fake.valid?.refresh) return json(res, 400, { error: 'invalid_grant', error_description: 'gone' })
        return json(res, 200, grant())
      }
      const asked = codes.get(fields.get('code'))
      codes.delete(fields.get('code'))
      const proof = crypto.createHash('sha256').update(fields.get('code_verifier') ?? '').digest('base64url')
      if (!asked || proof !== asked.get('code_challenge') || fields.get('redirect_uri') !== asked.get('redirect_uri')) return json(res, 400, { error: 'invalid_grant' })
      const now = Math.floor(Date.now() / 1000), is = name => fake.mode === name
      const head = `${encode({ alg: 'RS256', kid: 'k1' })}.${encode({
        iss: is('issuer') ? 'https://evil.test' : fake.origin, aud: is('audience') ? 'other' : fields.get('client_id'), sub: is('account') ? 'user-2' : 'user-1',
        email: is('account') ? 'other@example.test' : 'player@example.test', iat: now, exp: is('expired') ? now - 9999 : now + 600, nonce: is('nonce') ? 'x' : asked.get('nonce'),
      })}`
      let sign = crypto.sign('RSA-SHA256', Buffer.from(head), privateKey).toString('base64url')
      if (is('signature')) sign = `${sign[0] === 'A' ? 'B' : 'A'}${sign.slice(1)}`
      return json(res, 200, { ...grant(), id_token: `${head}.${sign}`, scope: is('no_plan') ? 'openid profile email offline_access' : PLAN_SCOPE })
    }
    if (url.pathname === '/revoke') { fake.seen.revoke.push(Object.fromEntries(fields)); return json(res, fake.mode === 'revoke_down' ? 503 : 200, {}) }
    if (url.pathname === '/v1/models') {
      fake.seen.models++
      if (fake.mode === 'models_down') return json(res, 503, { detail: 'busy' })
      if (fake.mode === 'models_401' || req.headers.authorization !== `Bearer ${fake.valid?.access}`) return json(res, 401, { detail: 'bad token' })
      return json(res, 200, { models: [
        { slug: 'gpt-6.3-astra', display_name: 'GPT-6.3-Astra', visibility: 'list', context_window: 272000 }, { slug: 'gpt-6.2-sol', display_name: 'GPT-6.2-Sol', visibility: 'list', context_window: 500000 },
        { slug: 'internal-x', display_name: 'X', visibility: 'hide', context_window: 1000 },
      ] })
    }
    json(res, 404, { detail: 'no such page' })
  })
  server.on('upgrade', (req, socket) => {
    fake.seen.upgrades.push({ url: req.url, headers: req.headers })
    socket.on('error', () => {})
    const refuse = (status, value) => socket.end(`HTTP/1.1 ${status} No\r\ncontent-type: application/json\r\nconnection: close\r\n\r\n${JSON.stringify(value)}`)
    if (fake.mode === 'refuse_403') return refuse(403, { detail: 'region not supported' })
    if (fake.mode === 'refuse_503') return refuse(503, { detail: 'direct routing unavailable' })
    if (fake.mode === 'quote') return refuse(403, { detail: `not allowed: ${req.headers.authorization}` })
    if (fake.mode === 'refuse_401' || req.headers.authorization !== `Bearer ${fake.valid?.access}`) return refuse(401, { detail: 'bad token' })
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nupgrade: websocket\r\nconnection: Upgrade\r\nsec-websocket-accept: ${crypto.createHash('sha1').update(`${req.headers['sec-websocket-key']}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64')}\r\n\r\n`)
    fake.sockets.add(socket)
    socket.on('close', () => fake.sockets.delete(socket))
    // What this connection has been sent, to say what its cache would hold (one key to a connection, as OpenAI's route has it).
    const known = new Set()
    const send = event => { if (!socket.destroyed) socket.write(frame(JSON.stringify(event))) }
    let parts = []
    socket.on('data', frames(async ({ opcode, fin, data, masked }) => {
      if (!masked) fake.seen.unmasked++
      if (opcode === 8) return socket.end(frame(data, { opcode: 8 }))
      if (opcode === 9) {
        fake.seen.pings++
        return void (fake.mode === 'no_pong' || socket.write(frame(data, { opcode: 10 })))
      }
      if (opcode === 10) return void fake.seen.pongs++
      parts.push(data)
      if (!fin) return
      const body = JSON.parse(Buffer.concat(parts).toString('utf8'))
      parts = []
      fake.seen.requests.push(body)
      const mode = fake.next.shift() ?? fake.mode
      const error = (status, code, message, param) => send({ type: 'error', status, error: { type: 'invalid_request_error', code, message, ...(param ? { param } : {}) } })
      if (mode === 'silent') return
      if (mode === 'error') return error(...fake.error)
      if (mode === 'die_before') return socket.destroy()
      if (mode === 'limit') return error(429, 'subscription_sharing_usage_limit_exceeded', 'Usage limit reached')
      if (mode === 'not_eligible') return error(403, 'subscription_sharing_user_not_eligible', 'Not eligible')
      if (mode === 'unsupported_effort' && body.reasoning) return error(400, 'subscription_sharing_unsupported_capability', 'Unsupported parameter: reasoning.effort', 'reasoning.effort')
      const id = `resp_${++count}`
      const text = answer(body)
      send({ type: 'response.created', response: { id, model: body.model } })
      const sizes = body.input.map(item => JSON.stringify(item))
      const total = Math.max(1, Math.ceil(sizes.join('').length / 2))
      let cached = 0, prefix = ''
      for (const one of sizes) { prefix += one; if (known.has(prefix)) cached = Math.ceil(prefix.length / 2); known.add(prefix) }
      if (body.reasoning?.summary) {
        send({ type: 'response.reasoning_summary_part.added' })
        send({ type: 'response.reasoning_summary_text.delta', delta: '先想好雨声。' })
      }
      if (mode === 'die_thinking') return void setTimeout(() => socket.destroy(), 20)
      const pieces = [...text].reduce((out, char, i) => { if (i % 4) out[out.length - 1] += char; else out.push(char); return out }, [])
      for (const [i, delta] of pieces.entries()) {
        if (mode === 'die_midway' && i === 2) return socket.destroy()
        if (mode === 'stall' && i === 3) return
        if (mode === 'split') {
          // One event in two fragments, cut in the middle of a character, with a ping between them.
          const whole = Buffer.from(JSON.stringify({ type: 'response.output_text.delta', delta })), at = whole.length - 5
          socket.write(frame(whole.subarray(0, at), { fin: false }))
          socket.write(frame('hi', { opcode: 9 }))
          socket.write(frame(whole.subarray(at), { opcode: 0 }))
        } else send({ type: 'response.output_text.delta', delta })
        if (words) await new Promise(resolve => setTimeout(resolve, words))
        if (socket.destroyed) return
      }
      if (mode === 'failed') return send({ type: 'response.failed', response: { id, status: 'failed', error: { code: 'server_error', message: 'The model failed' } } })
      const usage = { input_tokens: total, input_tokens_details: { cached_tokens: cached }, output_tokens: text.length, output_tokens_details: { reasoning_tokens: body.reasoning?.summary ? 6 : 0 }, total_tokens: total + text.length }
      if (mode === 'incomplete') return send({ type: 'response.incomplete', response: { id, model: body.model, status: 'incomplete', incomplete_details: { reason: 'max_output_tokens' }, usage } })
      send({ type: 'response.completed', response: { id, model: body.model, status: 'completed', usage } })
    }))
  })
  await new Promise(resolve => server.listen(port, '127.0.0.1', resolve))
  fake.origin = `http://127.0.0.1:${server.address().port}`
  return Object.assign(fake, {
    endpoints: {
      issuer: fake.origin, authorize: `${fake.origin}/authorize`, token: `${fake.origin}/token`, revoke: `${fake.origin}/revoke`, jwks: `${fake.origin}/jwks`,
      models: `${fake.origin}/v1/models`, socket: `${fake.origin.replace('http', 'ws')}/v1/responses`,
    },
    reply(fn) { answer = fn },
    /** Every connection ended by the server, with a close frame. */
    drop(code = 1001) { for (const socket of fake.sockets) { const data = Buffer.alloc(2); data.writeUInt16BE(code); socket.end(frame(data, { opcode: 8 })) } },
    close() { for (const socket of fake.sockets) socket.destroy(); server.closeAllConnections?.(); return new Promise(resolve => server.close(resolve)) },
  })
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].replaceAll('\\', '/').split('/').at(-1))) {
  const fake = await startFakeChatgpt({ port: Number(process.argv[2]) || 8797, words: 40 })
  console.log(fake.origin)
}

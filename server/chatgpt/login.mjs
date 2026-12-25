// ChatGPT 会员: OpenAI's own "Sign in with ChatGPT" for apps that run on the user's computer. The browser asks the user,
// OpenAI sends it back to an address on 127.0.0.1 that is open only while waiting, and the code it brings is traded for
// tokens. There is no client secret and no client ID in the source: each install is registered by its first sign-in.
//
// The tokens are in one file of their own (chatgpt-login.json), never in providers.json, which goes into backups and
// 多端同步. Nothing said by this file (errors, view()) holds a token, the code, the state or the sign-in address: what
// OpenAI or the network answered is cut down to its error code.
import crypto from 'node:crypto'
import { readFileSync } from 'node:fs'
import { mkdir, open, rm } from 'node:fs/promises'
import http from 'node:http'
import path from 'node:path'
import { httpError, lockFile, renameOver } from '../store.mjs'
import { msg } from '../i18n.mjs'

export const OPENAI = {
  issuer: 'https://auth.openai.com',
  authorize: 'https://auth.openai.com/api/accounts/authorize',
  token: 'https://auth.openai.com/api/accounts/oauth/token',
  revoke: 'https://auth.openai.com/api/accounts/oauth/revoke',
  jwks: 'https://auth.openai.com/.well-known/jwks.json',
  models: 'https://api.openai.com/v1/models',
  socket: 'wss://api.openai.com/v1/responses',
}
const RESOURCE = 'https://api.openai.com/v1'
// The permission to use the account's plan: a user can sign in and leave it out.
const PLAN = 'chatgpt.tokens.use.direct'
const SCOPE = `openid profile email offline_access resource.invoke ${PLAN}`
// The client ID for an install that has none yet; the callback brings the one it gets.
const UNREGISTERED = 'dynamic_agent_client'
// OpenAI lets the port change from one sign-in to the next, not the path.
const CALLBACK = '/auth/callback'
const MARGIN_MS = 5 * 60_000
const ASK_MS = 30_000
const REVOKE_MS = 15_000
// What OpenAI says of a refresh token that will never work again. Anything else (offline, 5xx) keeps the sign-in.
const DEAD = new Set(['invalid_grant', 'invalid_refresh_token', 'token_expired', 'refresh_token_expired', 'refresh_token_invalidated', 'refresh_token_reused'])
// The registration kept here cannot be used for this sign-in: the next one registers anew, as another account.
const REGISTER_ANEW = new Set(['other_account', 'client_changed', 'invalid_client', 'unauthorized_client'])

const random = () => crypto.randomBytes(32).toString('base64url')
const text = value => (typeof value === 'string' ? value : '')
const trouble = (status, code, message) => Object.assign(httpError(status, message), { code })
const badAnswer = code => trouble(502, code, msg`OpenAI 没有答应这次请求（${code}），过一会儿再试。`)
/** An error's code when it is a plain word, never a text that could quote what was sent. */
const wordOf = (...codes) => codes.find(code => /^[a-z][a-z_]{1,60}$/i.test(text(code)))

/** 'out' | 'ready' | 'no-plan' | 'expired', from what is saved. */
const stateOf = data => (data.access_token ? (data.scopes?.includes(PLAN) ? 'ready' : 'no-plan') : data.expired ? 'expired' : 'out')

function read(file) {
  try {
    const data = JSON.parse(readFileSync(file, 'utf8'))
    return data && typeof data === 'object' && !Array.isArray(data) ? data : {}
  } catch {
    return {}
  }
}

/** store.mjs writeJson, but for the user's eyes only from the first byte, and with one temp name: a crash leaves no pile of tokens. */
function write(file, data) {
  const json = JSON.stringify(data, null, 1)
  return lockFile(file, async () => {
    const temp = `${file}.tmp`
    await mkdir(path.dirname(file), { recursive: true })
    try {
      const handle = await open(temp, 'w', 0o600)
      try {
        await handle.writeFile(json, 'utf8')
        await handle.sync()
      } finally {
        await handle.close()
      }
      await renameOver(temp, file)
    } catch (error) {
      await rm(temp, { force: true }).catch(() => {})
      throw error
    }
  })
}

/** The ID token's claims, once its signature, issuer, audience, time and nonce are right. */
function claimsOf(token, { keys, issuer, clientId, nonce, now }) {
  const wrong = code => trouble(502, code, msg`OpenAI 发来的登录信息核对不上（${code}），没有登录。请再试一次；还是这样的话，看看这台电脑的时间准不准。`)
  const [head, body, sign] = text(token).split('.')
  let claims
  try {
    const header = JSON.parse(Buffer.from(head, 'base64url'))
    if (header.alg !== 'RS256') throw wrong('bad_alg')
    const jwk = keys.find(key => key.kid === header.kid && key.kty === 'RSA')
    if (!jwk || !crypto.verify('RSA-SHA256', Buffer.from(`${head}.${body}`), crypto.createPublicKey({ key: jwk, format: 'jwk' }), Buffer.from(sign, 'base64url'))) throw wrong('bad_signature')
    claims = JSON.parse(Buffer.from(body, 'base64url'))
  } catch (error) {
    // The parser's own message quotes the token.
    throw error.status ? error : wrong('bad_id_token')
  }
  if (claims.iss !== issuer) throw wrong('bad_issuer')
  if (![claims.aud].flat().includes(clientId)) throw wrong('bad_audience')
  if (!(claims.exp * 1000 > now - 60_000)) throw wrong('expired_id_token')
  if (claims.nonce !== nonce) throw wrong('bad_nonce')
  if (!text(claims.sub)) throw wrong('bad_id_token')
  return claims
}

/** The page the browser ends on: fixed words, nothing of what it was called with. */
function page(res, status, words) {
  res.writeHead(status, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer', connection: 'close' })
  res.end(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>CicaTavern</title><p style="font:18px sans-serif;margin:3em">${words}</p>`)
}

/** `promise`, or the signal's reason once it is aborted; the work itself goes on for whoever else waits for it. */
function unlessAborted(promise, signal) {
  if (!signal) return promise
  return new Promise((resolve, reject) => {
    const stop = () => reject(signal.reason)
    signal.addEventListener('abort', stop, { once: true })
    promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', stop))
  })
}

/**
 * @param file - where the sign-in is kept (absolute path).
 * @param fetchText - async (url, { method, headers, body, signal }) → { status, text }, through the app's proxy.
 */
export function createChatgptLogin({ file, endpoints = OPENAI, fetchText, now = Date.now, waitMs = 10 * 60_000 }) {
  let data = read(file)
  let waiting = null // the sign-in under way: { server, timer, abort, taken }
  let failure = null // why the last one came to nothing: { code, message }
  let anew = false // the next sign-in registers as another account
  let refreshing = null
  const listeners = new Set()

  function changed() {
    for (const listener of listeners) {
      try {
        listener()
      } catch (error) {
        console.warn('[CicaTavern] ChatGPT sign-in listener failed:', error.name)
      }
    }
  }

  async function save(next) {
    const before = data
    data = next
    try {
      await write(file, next)
    } catch (error) {
      if (data === next) data = before
      throw error
    }
  }

  /** JSON from OpenAI: a form sent, or without `fields` a page read. */
  async function ask(url, fields, signal) {
    const limit = AbortSignal.timeout(ASK_MS)
    let got
    try {
      got = await fetchText(url, {
        ...(fields ? { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(fields).toString() } : { method: 'GET', headers: {} }),
        signal: signal ? AbortSignal.any([signal, limit]) : limit,
      })
    } catch (error) {
      const code = limit.aborted ? 'timeout' : wordOf(error?.cause?.code, error?.code) ?? 'network'
      throw trouble(502, 'offline', msg`连不上 OpenAI（${code}）。检查网络，以及「设置 → 连接 → 网络代理」里的代理是否在运行。`)
    }
    let json = null
    try {
      json = JSON.parse(got.text)
    } catch {
      // not JSON
    }
    const good = got.status >= 200 && got.status < 300
    if (good && json && typeof json === 'object') return json
    const code = wordOf(json?.error, json?.error?.code) ?? (good ? 'bad_reply' : `http_${got.status}`)
    throw badAnswer(code)
  }

  const tokensOf = got => {
    if (!text(got.access_token)) throw badAnswer('bad_reply')
    return {
      access_token: got.access_token,
      ...(text(got.refresh_token) ? { refresh_token: got.refresh_token } : {}),
      ...(text(got.id_token) ? { id_token: got.id_token } : {}),
      ...(text(got.scope) ? { scopes: got.scope.split(' ') } : {}),
      expires_at: now() + (Number(got.expires_in) > 0 ? Number(got.expires_in) : 3600) * 1000,
    }
  }

  /** Whether OpenAI took the refresh token back. */
  const revoke = ({ refresh_token: token, client_id: clientId }) =>
    Promise.resolve(fetchText(endpoints.revoke, {
      method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ token, token_type_hint: 'refresh_token', client_id: clientId }).toString(), signal: AbortSignal.timeout(REVOKE_MS),
    })).then(({ status }) => status >= 200 && status < 300, () => false)

  function hangUp(server) {
    if (server.listening) server.close()
    // A browser holds spare connections open, which close() alone would wait for.
    server.closeAllConnections()
  }

  function stop(one) {
    clearTimeout(one.timer)
    one.abort.abort()
    hangUp(one.server)
    if (waiting === one) waiting = null
  }

  /**
   * No answer came to a sign-in with the client ID kept here: OpenAI may not know it any more, and then shows a page of its
   * own and never sends the browser back. The next one registers anew, unless what we have still works.
   */
  function unanswered(one) {
    if (one.known && !one.taken && stateOf(data) !== 'ready') anew = true
  }

  function fail(one, code, message) {
    failure = { code, message }
    stop(one)
  }

  async function begin() {
    if (waiting) stop(waiting)
    failure = null
    const one = { server: http.createServer(), timer: null, abort: new AbortController(), taken: false, known: false }
    waiting = one
    try {
      await new Promise((resolve, reject) => one.server.on('error', reject).listen(0, '127.0.0.1', resolve))
      // This install's own number, the same for every sign-in from now on.
      if (!text(data.ext_agent_host_id)) await save({ ...data, ext_agent_host_id: `urn:uuid:${crypto.randomUUID()}` })
    } catch (error) {
      stop(one)
      throw httpError(500, msg`登录没能开始（${wordOf(error.code) ?? 'failed'}），请再试一次。`)
    }
    if (waiting !== one) {
      stop(one)
      throw trouble(409, 'stopped', msg`这次登录已经停下了。`)
    }
    const asked = {
      clientId: anew ? '' : text(data.client_id), subject: anew ? '' : text(data.subject),
      state: random(), nonce: random(), verifier: random(), redirect: `http://127.0.0.1:${one.server.address().port}${CALLBACK}`,
    }
    one.known = Boolean(asked.clientId)
    one.timer = setTimeout(() => {
      unanswered(one)
      fail(one, 'timeout', msg`等了太久没有登录，已经停下了。要登录就再点一次。`)
    }, waitMs)
    one.server.on('request', (req, res) => {
      const [at, query] = req.url.split('?')
      const back = new URLSearchParams(query)
      if (req.method !== 'GET' || at !== CALLBACK) return page(res, 404, msg`没有这个页面`)
      // Any page can call this address: one that does not know the state neither finishes the sign-in nor stops it.
      if (one.taken || back.get('state') !== asked.state) return page(res, 400, msg`这次登录对不上，请回到 CicaTavern 重新登录。`)
      one.taken = true
      // The listener goes once the browser has its page.
      res.once('close', () => finish(one, asked, back))
      page(res, 200, back.get('error') ? msg`没有登录。可以关掉这个页面，回到 CicaTavern。` : msg`已经收到。可以关掉这个页面，回到 CicaTavern。`)
    })
    const query = new URLSearchParams({
      client_id: asked.clientId || UNREGISTERED, ext_agent_host_id: data.ext_agent_host_id, response_type: 'code', redirect_uri: asked.redirect, scope: SCOPE, resource: RESOURCE,
      state: asked.state, nonce: asked.nonce, code_challenge_method: 'S256', code_challenge: crypto.createHash('sha256').update(asked.verifier).digest('base64url'),
      ...(!asked.clientId ? { agent_name_hint: 'CicaTavern' } : text(data.id_token) ? { id_token_hint: data.id_token } : {}),
    })
    return { url: `${endpoints.authorize}?${query}` }
  }

  /** The callback has come: what was signed in before stays until all of it is checked. */
  async function finish(one, asked, back) {
    if (waiting !== one) return
    clearTimeout(one.timer)
    hangUp(one.server)
    try {
      await signIn(one, asked, back)
    } catch (error) {
      if (waiting !== one) return
      if (REGISTER_ANEW.has(error.code)) anew = true
      if (error.status) fail(one, error.code, error.message)
      else fail(one, 'not_saved', msg`登录成功了，但没能存到这台电脑上（${wordOf(error.code) ?? 'failed'}），请再登录一次。`)
      return
    }
    anew = false
    if (waiting === one) stop(one)
    changed()
  }

  async function signIn(one, asked, back) {
    const refused = code => trouble(502, code, msg`ChatGPT 没有完成登录（${code}），请再登录一次。`)
    const still = () => {
      if (waiting !== one) throw refused('stopped')
    }
    const denied = back.get('error')
    if (denied === 'access_denied') throw trouble(403, 'access_denied', msg`你没有同意，所以没有登录。`)
    if (denied) throw refused(wordOf(denied) ?? 'failed')
    if (back.get('iss') && back.get('iss') !== endpoints.issuer) throw refused('bad_issuer')
    const issued = text(back.get('client_id'))
    if (asked.clientId && issued && issued !== asked.clientId) throw refused('client_changed')
    const clientId = asked.clientId || issued
    if (!clientId || clientId === UNREGISTERED) throw refused('no_client_id')
    const got = await ask(endpoints.token, { grant_type: 'authorization_code', client_id: clientId, code: text(back.get('code')), code_verifier: asked.verifier, redirect_uri: asked.redirect, resource: RESOURCE }, one.abort.signal)
    const { keys } = await ask(endpoints.jwks, null, one.abort.signal)
    still()
    const claims = claimsOf(got.id_token, { keys, issuer: endpoints.issuer, clientId, nonce: asked.nonce, now: now() })
    if (asked.subject && asked.subject !== claims.sub) throw trouble(409, 'other_account', msg`这次登录的是另一个 ChatGPT 账号，还没有换过去。要换成它，请再登录一次。`)
    const next = { ext_agent_host_id: data.ext_agent_host_id, client_id: clientId, subject: claims.sub, email: text(claims.email), scopes: [], ...tokensOf(got) }
    if (stateOf(next) === 'no-plan' && stateOf(data) === 'ready') throw trouble(403, 'no_plan', msg`这次登录没有允许使用会员额度，原来的登录没有动。`)
    // Another account's sign-in, or another registration's: taken back as well as OpenAI lets us, then replaced.
    if (data.refresh_token && (data.client_id !== clientId || data.subject !== claims.sub)) {
      await revoke(data)
      still()
    }
    await save(next)
  }

  /** One refresh at a time: the refresh token changes with each, and using an old one ends the sign-in. */
  function refresh() {
    refreshing ??= (async () => {
      // Another CicaTavern on this data folder (--port) may have refreshed since: its token is the one that works.
      const disk = read(file)
      if (disk.refresh_token && disk.client_id === data.client_id && disk.subject === data.subject && disk.expires_at > data.expires_at) data = disk
      const { refresh_token: token, client_id: clientId } = data
      let next
      try {
        if (!token) throw trouble(401, 'invalid_grant', '')
        next = tokensOf(await ask(endpoints.token, { grant_type: 'refresh_token', client_id: clientId, refresh_token: token, resource: RESOURCE }))
      } catch (error) {
        if (!DEAD.has(error.code)) throw error
        next = { access_token: undefined, refresh_token: undefined, expires_at: 0, expired: true }
      }
      // Signed out, or in again, meanwhile: this is no longer the sign-in it was for.
      if (data.refresh_token !== token) return
      const before = stateOf(data)
      data = { ...data, ...next }
      // Not saved is no reason to stop the request: the new token works until the app closes.
      await write(file, data).catch(error => console.warn('[CicaTavern] ChatGPT sign-in not saved:', error.code))
      if (stateOf(data) !== before) changed()
    })().finally(() => {
      refreshing = null
    })
    return refreshing
  }

  function usable() {
    const state = stateOf(data)
    if (state === 'ready') return data.access_token
    if (state === 'expired') throw trouble(401, 'expired', msg`ChatGPT 的登录失效了：到「模型供应商」的「ChatGPT 会员」里重新登录。`)
    if (state === 'no-plan') throw trouble(401, 'no_plan', msg`ChatGPT 登录了，但没有允许使用会员额度：到「模型供应商」的「ChatGPT 会员」里重新登录，并同意使用会员额度。`)
    throw trouble(401, 'signed_out', msg`还没登录 ChatGPT：到「模型供应商」的「ChatGPT 会员」里登录。`)
  }

  return {
    view() {
      const state = waiting ? 'waiting' : stateOf(data)
      return { state, email: data.access_token || data.expired ? text(data.email) : '', ...(failure ? { error: { ...failure } } : {}) }
    },
    /** Whether the plan can be used now, a new sign-in under way or not. */
    ready: () => stateOf(data) === 'ready',
    begin,
    cancel() {
      if (!waiting) return
      unanswered(waiting)
      stop(waiting)
    },
    async bearer({ force = false, signal } = {}) {
      signal?.throwIfAborted()
      usable()
      if (force || !(data.expires_at - now() > MARGIN_MS)) {
        try {
          await unlessAborted(refresh(), signal)
        } catch (error) {
          // No new one for now: the one we have will do while it lasts, unless OpenAI has just refused it.
          if (force || signal?.aborted || !(data.expires_at > now())) throw error
        }
      }
      return usable()
    },
    async signOut() {
      if (waiting) stop(waiting)
      failure = null
      // The token to take back is the one a refresh under way brings.
      await refreshing?.catch(() => {})
      const revoked = !data.refresh_token || (await revoke(data))
      const { ext_agent_host_id, client_id, subject } = data
      await save({ ext_agent_host_id, client_id, subject })
      changed()
      return { revoked }
    },
    onChange(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    close() {
      if (waiting) stop(waiting)
    },
  }
}

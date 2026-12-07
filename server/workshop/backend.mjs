// 工坊 M3: the backend (plans/19 第十二节; its own repository, API.md there). Logging in, the author key's public half,
// 投稿, their state, 撤回, 申诉 and the player's notices go through it; browsing and installing never do.
// Its addresses are a list (主域名, 国内入口, 备用): tried in order from the one that answered last. The list comes
// from the official source's signed header (`backend`), else the one built in. All through the app's 网络代理.
// The login token is kept in workshop/session.json: like a provider key, it never leaves this device and is never
// printed or logged.
import http from 'node:http'
import https from 'node:https'
import path from 'node:path'
import { rm } from 'node:fs/promises'
import { keptAgent, staleReuse } from './agents.mjs'
import { httpError, readJsonFile, writeJson } from '../store.mjs'
import { msg } from '../i18n.mjs'

/**
 * The backend's addresses when no source has said otherwise: the official one (plans/19-工坊开发与维护 线上的东西). The
 * official listing names it too (scripts/workshop-review.mjs publish), so a later move needs only a new listing.
 */
export const BACKEND = Object.freeze(['https://api.cicatavern.com/v1'])
export const CHUNK = 4 * 1024 * 1024
const TIMEOUT_MS = 30_000
const LOOPBACK = new Set(['127.0.0.1', 'localhost', '[::1]'])

/** An address the app may use: https, or http on this machine (tests, a local backend). */
export function usableBackend(url) {
  try {
    const parsed = new URL(url)
    return parsed.protocol === 'https:' || (parsed.protocol === 'http:' && LOOPBACK.has(parsed.hostname))
  } catch {
    return false
  }
}

/** A backend answer that is not 2xx: its code (API.md), its words, the status. */
function backendError(status, body) {
  const code = typeof body?.error === 'string' ? body.error : `http-${status}`
  let words = typeof body?.message === 'string' && body.message ? body.message : msg`工坊后端回复 ${status}`
  // The words of a refused comment say which (屏蔽词), and until when a mute lasts.
  if (code === 'blocked' && typeof body?.word === 'string') words = msg`评论里有不允许的词「${body.word.slice(0, 40)}」，改一下再发`
  if (code === 'muted' && typeof body?.until === 'string') words = msg`你被禁言到 ${new Date(body.until).toLocaleString()}，之前不能发评论`
  // Discord / GitHub 登录的确认码 (第三方登录要在应用里填网页上的码), and the 7 days after an account was deleted.
  if (code === 'code') words = msg`确认码不对：照登录网页上显示的 6 位码再填一次`
  // 作者短名: the rule in full (the backend says only that it is wrong), and taken is taken.
  if (code === 'handle') words = msg`作者短名不能用：要 2 到 32 个字符，只能用小写字母、数字和连字符（-），不能以连字符开头，也不能是 admin、official、cicatavern 这类保留名`
  // No nickname and no handle (the page asks for a nickname first; this is the backend saying the same).
  if (code === 'nameless') words = msg`先起个昵称再评论：在「我的发布」里填昵称，或者发评论时按提示起一个`
  if (code === 'handle-taken') words = msg`这个作者短名已经有人用了（或是注销过的账号用过的），换一个`
  if (code === 'cooldown') words = msg`这个账号刚注销，${Math.max(1, Math.ceil((Number(body?.retryAfter) || 0) / 86400))} 天后才能重新注册`
  return Object.assign(httpError(status >= 500 ? 502 : status, words), { code, retryAfter: body?.retryAfter, backend: true })
}

// The backend's connections are kept open between calls (agents.mjs): one handshake for a page's several calls.
function send(url, { method, headers, body, proxy }, retried = false) {
  return new Promise((resolve, reject) => {
    const target = new URL(url)
    const lib = target.protocol === 'https:' ? https : http
    let answered = false
    const req = lib.request(target, { method, headers, agent: keptAgent(target, proxy, 'backend'), timeout: TIMEOUT_MS }, res => {
      answered = true
      const chunks = []
      res.on('data', chunk => chunks.push(chunk))
      res.on('end', () => resolve({ status: res.statusCode, bytes: Buffer.concat(chunks), type: res.headers['content-type'] ?? '' }))
      res.on('error', reject)
    })
    req.on('timeout', () => req.destroy(new Error(msg`网络超时`)))
    req.on('error', error => {
      // A kept connection the server had just closed: once more on a new one (never a POST: it might have gone through).
      if (!answered && !retried && staleReuse(req, error, method)) resolve(send(url, { method, headers, body, proxy }, true))
      else reject(error)
    })
    if (body) req.write(body)
    req.end()
  })
}

/**
 * @param addresses - async () → the backend's addresses now (the official source's header, else BACKEND). Every call
 *   asks it, so all of them (logging in, its polling, comments, likes, 投稿, uploads, counts) go to the same place.
 * @param version - the app's, said in the User-Agent (the backend lists devices by it).
 */
export function createBackend({ root, addresses = () => BACKEND, proxy = () => null, version = '0.0.0', platform = process.platform }) {
  const sessionFile = path.join(root, 'workshop', 'session.json')
  let last = null // the address that answered last
  const userAgent = `CicaTavern/${version} (${platform})`

  const session = async () => readJsonFile(sessionFile, null)
  const token = async () => (await session())?.token ?? null

  /** One call, each address in turn from the last good one; a network failure moves on, an answer does not. */
  // `binary`: the answer's bytes and type (an avatar), not JSON.
  async function call(method, route, { body, raw = null, auth = true, type = 'application/json', binary = false } = {}) {
    const list = (await addresses()).filter(usableBackend)
    if (!list.length) throw httpError(503, msg`工坊后端还没有开放`)
    const order = last && list.includes(last) ? [last, ...list.filter(url => url !== last)] : list
    const headers = { 'user-agent': userAgent, accept: 'application/json' }
    const bearer = auth ? await token() : null
    if (bearer) headers.authorization = `Bearer ${bearer}`
    const payload = raw ?? (body === undefined ? null : Buffer.from(JSON.stringify(body)))
    if (payload) {
      headers['content-type'] = raw ? 'application/octet-stream' : type
      headers['content-length'] = String(payload.length)
    }
    const failures = []
    for (const base of order) {
      let res
      try {
        res = await send(`${base.replace(/\/+$/, '')}${route}`, { method, headers, body: payload, proxy: proxy() })
      } catch (error) {
        failures.push(`${new URL(base).host}：${String(error?.code ?? error?.message ?? error).slice(0, 80)}`)
        continue
      }
      last = base
      if (binary && res.status >= 200 && res.status < 300) return { bytes: res.bytes, type: res.type }
      let json = null
      try {
        json = res.bytes.length ? JSON.parse(res.bytes.toString('utf8')) : {}
      } catch {
        json = null
      }
      if (res.status === 401 && bearer) await rm(sessionFile, { force: true }).catch(() => {})
      if (res.status < 200 || res.status >= 300) throw backendError(res.status, json)
      if (json === null) throw httpError(502, msg`工坊后端的回复读不懂`)
      return json
    }
    throw Object.assign(httpError(502, msg`连不上工坊后端：${failures.join('；')}`), { code: 'network' })
  }

  /** A login's answer kept: { token, identity }. */
  async function keep(answer) {
    if (!answer?.token) return answer
    await writeJson(sessionFile, { token: answer.token, identity: answer.identity, at: new Date().toISOString() })
    return { identity: answer.identity, created: answer.created === true }
  }

  return {
    async status() {
      const kept = await session()
      return { loggedIn: Boolean(kept?.token), identity: kept?.identity ?? null, addresses: (await addresses()).filter(usableBackend) }
    },
    loginEmail: email => call('POST', '/login/email', { body: { email }, auth: false }),
    resend: (ticket, via) => call('POST', '/login/email/resend', { body: { ticket, via }, auth: false }),
    async verify(ticket, code) {
      return keep(await call('POST', '/login/email/verify', { body: { ticket, code }, auth: false }))
    },
    oauthStart: provider => call('POST', '/login/oauth/start', { body: { provider } }),
    /**
     * → { waiting }, { confirm } (the sign-in page shows a code to type here), or the login kept. With `code`, the code
     * typed: the backend finishes the login only when it is the one its page showed (a link sent to someone else logs
     * no one in).
     */
    async oauthPoll(state, code) {
      const answer = await call('POST', '/login/oauth/poll', { body: code === undefined ? { state } : { state, code }, auth: false })
      return answer.waiting || answer.confirm ? answer : keep(answer)
    },
    async me() {
      const answer = await call('GET', '/me')
      const kept = await session()
      if (kept) await writeJson(sessionFile, { ...kept, identity: answer.identity })
      return answer
    },
    async setMe(change) {
      const answer = await call('PUT', '/me', { body: change })
      const kept = await session()
      if (kept) await writeJson(sessionFile, { ...kept, identity: answer.identity })
      return answer
    },
    // 头像 (plans/19 第十三节 4): the image's bytes as the page made them (256×256 webp or png, at most 200 KB); back to the
    // default; someone's reported; one fetched by its sha256 (no login: the server keeps it, the page never connects out).
    async setAvatar(bytes) {
      const answer = await call('PUT', '/me/avatar', { raw: bytes })
      const kept = await session()
      if (kept) await writeJson(sessionFile, { ...kept, identity: answer.identity })
      return answer
    },
    async dropAvatar() {
      const answer = await call('DELETE', '/me/avatar')
      const kept = await session()
      if (kept) await writeJson(sessionFile, { ...kept, identity: answer.identity })
      return answer
    },
    reportAvatar: (handle, reason) => call('POST', '/avatars/report', { body: { handle, ...(reason ? { reason } : {}) } }),
    avatar: sha => call('GET', `/avatars/${encodeURIComponent(sha)}`, { auth: false, binary: true }),
    // 管理: one reported, to look at; restore or keep it reset; reset someone's.
    moderationAvatar: sha => call('GET', `/moderation/avatars/${encodeURIComponent(sha)}`, { binary: true }),
    moderateAvatar: (id, action, reason) => call('POST', `/moderation/avatars/${encodeURIComponent(id)}`, { body: { action, reason } }),
    resetAvatar: (uid, reason) => call('POST', '/moderation/avatar', { body: { uid, reason } }),
    async logout() {
      await call('POST', '/logout').catch(() => null)
      await rm(sessionFile, { force: true })
      return { ok: true }
    },
    sessions: () => call('GET', '/sessions'),
    async logoutAll() {
      await call('DELETE', '/sessions')
      await rm(sessionFile, { force: true })
      return { ok: true }
    },
    registerKey: publicKey => call('POST', '/keys', { body: { publicKey } }),
    /** A file to the backend in 4 MB pieces → its upload id once it is whole and its hash holds. */
    async upload(name, bytes, sha256) {
      const started = await call('POST', '/uploads', { body: { name, size: bytes.length, sha256 } })
      const size = started.chunkSize || CHUNK
      for (let n = 0; n * size < bytes.length || (n === 0 && bytes.length === 0); n++) {
        await call('PUT', `/uploads/${encodeURIComponent(started.upload)}/${n}`, { raw: bytes.subarray(n * size, (n + 1) * size) })
        if (!bytes.length) break
      }
      const done = await call('POST', `/uploads/${encodeURIComponent(started.upload)}/done`)
      return done.upload ?? started.upload
    },
    submit: (form, signature, uploads, contact) => call('POST', '/submissions', { body: { form, signature, uploads, ...(contact ? { contact } : {}) } }),
    submissions: () => call('GET', '/submissions'),
    cancel: id => call('DELETE', `/submissions/${encodeURIComponent(id)}`),
    withdraw: (statement, signature) => call('POST', '/withdrawals', { body: { statement, signature } }),
    appeal: body => call('POST', '/appeals', { body }),
    notices: () => call('GET', '/notices'),
    readNotices: ids => call('POST', '/notices/read', { body: ids === 'all' ? { all: true } : { ids } }),
    // 装的次数和喜欢 (plans/19 第十二节 6). The count carries no login and nothing of the player's: the ids only.
    installs: items => call('POST', '/installs', { body: { items }, auth: false }),
    stats: kind => call('GET', `/stats?source=${kind === 'adult' ? 'adult' : 'normal'}`, { auth: false }),
    likes: () => call('GET', '/likes'),
    like: id => call('PUT', `/likes/${encodeURIComponent(id)}`),
    unlike: id => call('DELETE', `/likes/${encodeURIComponent(id)}`),
    /** Where the 成人源 is (its key is the app's own): asked only after the player confirmed being an adult. */
    adultSource: async () => (await call('GET', '/adult-source', { auth: false })).addresses ?? null,
    // 评论和社区 (plans/19 第十三节). Reading needs no login; the login is sent when there is one (mine, my 有用).
    comments: (itemId, adult, sort = '') => {
      const query = new URLSearchParams({ ...(adult ? { adult: '1' } : {}), ...(sort === 'new' ? { sort: 'new' } : {}) }).toString()
      return call('GET', `/items/${encodeURIComponent(itemId)}/comments${query ? `?${query}` : ''}`)
    },
    // 最近回复 (plans/19 第十节): when each item's last visible comment was, for the ids the player sees (sent: no others).
    lastComments: ids => call('POST', '/last-comments', { body: { ids }, auth: false }),
    // 创作者等级、成就、称号、Discord (plans/19 第十三节 5): my own, and the switches I set.
    creator: () => call('GET', '/me/creator'),
    setCreator: body => call('PUT', '/me/creator', { body }),
    comment: (itemId, text, replyTo) => call('POST', `/items/${encodeURIComponent(itemId)}/comments`, { body: { text, ...(replyTo ? { replyTo } : {}) } }),
    editComment: (id, text) => call('PUT', `/comments/${encodeURIComponent(id)}`, { body: { text } }),
    deleteComment: id => call('DELETE', `/comments/${encodeURIComponent(id)}`),
    useful: (id, on) => call(on ? 'PUT' : 'DELETE', `/comments/${encodeURIComponent(id)}/useful`),
    report: (id, reason) => call('POST', `/comments/${encodeURIComponent(id)}/report`, { body: { reason } }),
    // 条目举报: a reason (ITEM_REPORT_REASONS) and an optional note; the same item again only updates it.
    reportItem: (itemId, reason, note) => call('POST', `/items/${encodeURIComponent(itemId)}/report`, { body: { reason, ...(note ? { note } : {}) } }),
    pin: (id, pinned) => call('POST', `/comments/${encodeURIComponent(id)}/pin`, { body: { pinned } }),
    hide: (id, hidden) => call('POST', `/comments/${encodeURIComponent(id)}/hide`, { body: { hidden } }),
    moderationQueue: () => call('GET', '/moderation/queue'),
    moderate: (id, action, reason) => call('POST', `/moderation/comments/${encodeURIComponent(id)}`, { body: { action, reason } }),
    mute: (uid, days, reason) => call('POST', '/moderation/mute', { body: { uid, days, reason } }),
    author: handle => call('GET', `/authors/${encodeURIComponent(handle)}`),
    follows: () => call('GET', '/follows'),
    follow: (handle, on) => call(on ? 'PUT' : 'DELETE', `/follows/${encodeURIComponent(handle)}`),
    poll: id => call('GET', `/polls/${encodeURIComponent(id)}`),
    vote: (id, choice) => call('PUT', `/polls/${encodeURIComponent(id)}`, { body: { choice } }),
    errorReport: (text, context) => call('POST', '/error-reports', { body: { text, context } }),
    async deleteMe(withdrawItems) {
      const answer = await call('DELETE', '/me', { body: { withdrawItems: withdrawItems === true } })
      await rm(sessionFile, { force: true })
      return answer
    },
  }
}

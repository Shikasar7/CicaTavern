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
/** How often one piece of an upload is sent before the upload is given up: over a minute of a lost connection. */
const PIECE_TRIES = 8
/**
 * How many pieces go up at once. One after another, an upload never had more than one connection's speed: 11 minutes for
 * a 文件包 on 2026-12-23, ~0.25 MB/s, where four together made ~0.9 MB/s on the same line.
 */
const LANES = 4
const TIMEOUT_MS = 30_000
/** Silence on a piece's connection before it counts as lost: four share the line, and a proxy may hold what was sent. */
const PIECE_TIMEOUT_MS = 60_000
/** A piece is written this much at a time, so how far it is can be said. */
const SLICE = 256 * 1024
/**
 * How long the backend may take to put a finished upload together and check it (POST …/done: read back, SHA-256, R2):
 * 30 s, and 30 s more for each 100 MB, 10 minutes at most (the first 480 MiB on the live backend, 2026-12-08: 86 s, where
 * the 30 s every call waits cut it off). Nothing comes back meanwhile, so the connection waits this long too.
 */
export const doneTimeout = size => Math.min(10 * 60_000, 30_000 + Math.ceil(Math.max(0, size) / (100 * 1024 * 1024)) * 30_000)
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

/**
 * What the backend says (its own Chinese, never English) in the app's words, saying what to do next: by its exact
 * message, since one code stands for several refusals (`key`: no key, not the current one; `code`: the e-mail code and
 * the third-party login's; `handle`, `nameless`…). Only what a player can meet in the app; the owner's and the
 * moderators' own refusals stay as the backend says them. A function: the words are in the language asked now.
 */
const backendWords = () => {
  const retired = msg`这台设备的作者钥匙已经被换下了（在别的设备上换过钥匙，或在那边用新钥匙发布过）：到「我的发布 → 作者钥匙」导入现在在用的那把，或者「换一把钥匙」`
  const signedIn = msg`工坊的登录已经失效：在「我的发布」里重新登录`
  const handleRule = msg`作者短名不能用：要 2 到 32 个字符，只能用小写字母、数字和连字符（-），不能以连字符开头，也不能是 admin、official、cicatavern 这类保留名`
  const oauth = msg`第三方登录没完成：回到工坊重新点 GitHub 或 Discord 登录`
  const provider = msg`这个登录方式暂时用不了：先用邮箱验证码登录`
  const appeal = msg`这份投稿现在不能申诉（状态变了）：刷新「我的发布」看看`
  return {
    // 作者钥匙.
    '请使用当前作者钥匙': retired,
    '不能重新启用已换下的钥匙': retired,
    'Ed25519 签名验证失败': retired,
    '没有在用的作者钥匙': msg`工坊账号还没有登记作者钥匙：先发布一次作品（会登记这台设备的钥匙），或者到「我的发布 → 作者钥匙」导入`,
    '这把钥匙已经登记': msg`这把作者钥匙登记在别的工坊账号上：导入的是别的账号的钥匙，或者换了账号登录。用这个账号自己的钥匙，或者「换一把钥匙」`,
    '作者公钥必须为 Ed25519 SPKI DER': msg`这台设备的作者钥匙读不了：重新导入，或者「换一把钥匙」`,
    // 登录.
    '验证码错误': msg`验证码不对：照最新那封邮件里的 6 位数字再填一次`,
    '验证码已失效': msg`验证码过期了：重新发一封，用新的验证码`,
    '登录请求已失效': msg`这次登录等得太久失效了：重新登录一次`,
    '确认码不对': msg`确认码不对：照登录网页上显示的 6 位码再填一次`,
    '请使用非一次性邮箱': msg`不能用临时邮箱登录：换一个常用的邮箱`,
    '邮箱格式不正确': msg`邮箱写得不对：检查一下再发`,
    '验证码暂时无法发送': msg`验证码邮件暂时发不出去：过一会儿再试，或者用 GitHub、Discord 登录`,
    '第三方登录未完成，请重新发起': oauth,
    '第三方登录回调无效': oauth,
    '不支持该登录平台': provider,
    '该登录平台尚未配置': provider,
    '这个第三方账号已绑定其他身份': msg`这个 GitHub 或 Discord 账号已经连着另一个工坊账号：用那个账号登录，或者换一个第三方账号`,
    '请用发起绑定的设备完成操作': msg`要在开始绑定的那台设备上完成绑定`,
    '登录凭据无效': signedIn,
    '请先登录': signedIn,
    // 账号和作者短名.
    '请先设置作者短名': msg`先在「我的发布」里设定作者短名，再发布或撤回`,
    '作者短名格式不正确或为保留名': handleRule,
    '作者短名无效': handleRule,
    '作者短名已被占用': msg`这个作者短名已经有人用了（或是注销过的账号用过的），换一个`,
    '作者短名已经设置，不能再改': msg`作者短名设了就不能再改`,
    '登录方式有变动，请重试注销': msg`登录方式刚有变动：再点一次「注销账号」`,
    '该身份已被封禁': msg`这个工坊账号被封禁了，不能用这项功能`,
    '该身份不可投稿': msg`这个工坊账号被禁止投稿`,
    '该身份不可使用喜欢功能': msg`这个工坊账号不能再点喜欢`,
    // 投稿、撤回、申诉.
    '只能撤回待审核的投稿': msg`这份投稿已经审核过了，「撤回投稿」撤不了：已上架的用「从工坊撤回」`,
    '该条目已有待审核投稿': msg`这个作品已经有一份投稿在等审核：等它审完，或者先「撤回投稿」再交新的`,
    '待审核队列已满，请稍后再试': msg`等审核的投稿太多了：过几天再交，或者先「只导出文件」`,
    '条目编号必须使用自己的作者短名前缀': msg`条目编号要以你的作者短名开头（短名.条目名）`,
    // A backend before 500 MB was opened says this of a 文件包 over 100 MB: 只导出文件 takes it.
    '文件超过 100 MB': msg`文件超过 100 MB，交不上去：用「只导出文件」做成投稿文件交给站长`,
    '文件超过 500 MB': msg`文件超过 500 MB，官方工坊收不了：把图片、音乐压小一点再发`,
    '最多同时进行 10 个未完成上传': msg`正在上传的文件太多了：等一会儿再提交`,
    '上传文件已失效': msg`上传的文件过期了：再提交一次`,
    '上传正在校验': msg`服务器还在核对文件：过一会儿再提交一次`,
    '找不到该投稿': msg`找不到这份投稿：刷新「我的发布」再试`,
    '这个对象已申诉': msg`这份投稿已经申诉过了，每份只能申诉一次`,
    '找不到可申诉的记录': appeal,
    '申诉对象状态已改变': appeal,
    // 评论、举报、关注、头像.
    '先起个昵称再评论': msg`先起个昵称再评论：在「我的发布」里填昵称，或者发评论时按提示起一个`,
    '先起个昵称再举报': msg`先起个昵称再举报：在「我的发布」里填昵称`,
    '24 小时内已发过相同的评论': msg`同样的评论 24 小时内已经发过了`,
    '评论内容疑似刷屏': msg`这条评论像是刷屏，没发出去：改一下内容再发`,
    '只能回复同一条目下未删除的一级评论': msg`这条评论已经删掉了或不能回复`,
    '只能删除自己的评论': msg`只能删自己的评论`,
    '只能编辑自己的评论': msg`只能改自己的评论`,
    '不能给自己的评论点有用': msg`不能给自己的评论点「有用」`,
    '不能举报自己的条目': msg`不能举报自己的作品`,
    '不能举报自己的头像': msg`不能举报自己的头像`,
    '不能关注自己': msg`不能关注自己`,
    '头像不能是动图': msg`头像不能是动图：换一张静态的 PNG 或 WebP`,
    '头像不能超过 512×512': msg`头像不能超过 512×512：缩小一点再换`,
    '头像必须是 PNG 或 WebP': msg`头像要用 PNG 或 WebP`,
    '这张头像已被管理员撤下，请换一张': msg`这张头像被管理员撤下了：换一张`,
    '只能选择已解锁的称号': msg`这个称号还没解锁`,
    '请先绑定 Discord 账号': msg`先在「我的发布 → 等级与成就」里关联 Discord`,
    'Discord 同步尚未开放': msg`Discord 身份组同步还没开放`,
    '成人源未开放': msg`成人源还没开放`,
    '深渊区暂未开放': msg`深渊区暂未开放`,
    '操作太频繁，请稍后再试': msg`操作太频繁了：等一会儿再试`,
    // 共同更新 (proposals). Who may hand one in: the detail page says why not from proposal-rules (web/workshop.js).
    '这个条目还没有上架，不能提交更新': msg`这个作品还没在官方工坊上架，不能提交更新`,
    '这是你自己的条目：直接发布新版本即可': msg`这是你自己的作品：直接发布新版本就行`,
    '作者关掉了这个条目的更新提交': msg`作者关掉了这个作品的更新提交`,
    '该身份不可提交': msg`这个工坊账号被禁止提交`,
    '这个版本的贡献者还没有登记，等作者发布下一版后再提交': msg`作者还没为现在这一版登记贡献者：等作者发布下一版之后才能提交`,
    '只有条目「贡献者」里写了你的工坊短名，才能提交更新': msg`只有作者在「贡献者」里写了你的工坊短名，你才能提交更新`,
    '同一个条目最多同时有 2 份等作者处理的提交': msg`你已经有 2 份提交在等作者处理：等作者处理，或者撤回一份再交`,
    '新版本号无效，或者和现在的版本一样': msg`新版本号不对，或者和现在的版本一样`,
    '这个版本号已经用过': msg`这个版本号已经用过了：换一个更大的`,
    '请写「改了什么」（600 字以内）': msg`写一下「改了什么」（600 字以内）`,
    '成人区条目要先看完并勾选成人投稿说明': msg`成人区的作品要先看完并勾选成人投稿说明`,
    '条目或提交的情况刚刚变了，请重试': msg`作品或提交的情况刚刚变了：刷新一下再试`,
    '找不到该更新提交': msg`找不到这份更新提交：刷新「我的发布」再试`,
    '这份提交已经结束': msg`这份提交已经处理过了（采纳、婉拒、过时或撤回）：刷新看看`,
    '理由不能超过 300 字': msg`理由最多 300 字`,
    '只能设置自己的条目': msg`只能设置自己的作品`,
    '投稿单里的更新提交编号无效': msg`采纳的更新提交和这个作品对不上：回「我的发布」重新点「采纳并发布」`,
    '投稿单里的更新提交不是这个条目的': msg`采纳的更新提交和这个作品对不上：回「我的发布」重新点「采纳并发布」`,
    '这份更新提交已经结束，不能再采纳': msg`这份更新提交已经结束（撤回或过时了），不能再采纳：照常发布就是作者自己的新版本`,
  }
}

/**
 * A day's 投稿 used up (POST /submissions: 5 a UTC day, 2 on an account's first): how many, how long until more go
 * (retryAfter, seconds), and that 只导出文件 still goes. The backend says `daily-limit` from 2026-12-08; before, the
 * same as any other limit (`rate`, 操作太频繁).
 */
function dailyLimitWords(body) {
  const limit = Number(body?.limit) > 0 ? Number(body.limit) : 5
  const seconds = Math.max(1, Number(body?.retryAfter) || 0)
  return seconds < 3600
    ? msg`每个账号每天最多投 ${limit} 份：${Math.ceil(seconds / 60)} 分钟后可以再投，或者先「只导出文件」交给站长`
    : msg`每个账号每天最多投 ${limit} 份：${Math.ceil(seconds / 3600)} 小时后可以再投，或者先「只导出文件」交给站长`
}

/** A backend answer that is not 2xx: its code (API.md), its words (the app's own where it has them), the status. */
function backendError(status, body, { method, route } = {}) {
  const code = typeof body?.error === 'string' ? body.error : `http-${status}`
  const said = typeof body?.message === 'string' && body.message ? body.message : ''
  let words = (said && backendWords()[said]) || said || msg`工坊后端回复 ${status}`
  // The words of a refused comment say which (屏蔽词), and until when a mute lasts.
  if (code === 'blocked' && typeof body?.word === 'string') words = msg`评论里有不允许的词「${body.word.slice(0, 40)}」，改一下再发`
  if (code === 'muted' && typeof body?.until === 'string') words = msg`你被禁言到 ${new Date(body.until).toLocaleString()}，之前不能发评论`
  // 昵称 once in 30 days, and the 7 days after an account was deleted: how long to wait.
  if (code === 'name-cooldown') words = msg`昵称 30 天只能改一次：${Math.max(1, Math.ceil((Number(body?.retryAfter) || 0) / 86400))} 天后可以再改`
  // 共同更新: the version up now (the update was made on an older), a version not above it, a day's updates used up.
  if (code === 'stale' && typeof body?.version === 'string') words = msg`作者已经发布了 ${body.version.slice(0, 40)}：先更新到新版，在新版上重新改`
  const lower = /^版本号要比现在的 (.{1,64}) 大$/.exec(said)
  if (lower) words = msg`版本号要比现在的 ${lower[1]} 大`
  if (code === 'daily-limit' && said.startsWith('每个账号每天最多提交')) words = msg`每个账号每天最多提交 ${Number(body?.limit) || 10} 份更新：明天再交`
  if (code === 'cooldown') words = msg`这个账号刚注销，${Math.max(1, Math.ceil((Number(body?.retryAfter) || 0) / 86400))} 天后才能重新注册`
  if ((code === 'daily-limit' && route !== '/proposals') || (code === 'rate' && method === 'POST' && route === '/submissions')) words = dailyLimitWords(body)
  return Object.assign(httpError(status >= 500 ? 502 : status, words), { code, retryAfter: body?.retryAfter, backend: true })
}

function writeSlices(req, body, onSent) {
  let at = 0
  const next = () => {
    if (at >= body.length) return req.end()
    const end = Math.min(at + SLICE, body.length)
    req.write(body.subarray(at, end), error => {
      if (error || req.destroyed) return
      at = end
      onSent(at)
      next()
    })
  }
  next()
}

// The backend's connections are kept open between calls (agents.mjs): one handshake for a page's several calls.
// `onSent(bytes)`: how much of the body has left so far (an upload's piece), its connections being a pool of their own.
function send(url, { method, headers, body, proxy, timeout = TIMEOUT_MS, onSent = null }, retried = false) {
  return new Promise((resolve, reject) => {
    const target = new URL(url)
    const lib = target.protocol === 'https:' ? https : http
    let answered = false
    const req = lib.request(target, { method, headers, agent: keptAgent(target, proxy, onSent ? 'upload' : 'backend'), timeout }, res => {
      answered = true
      const chunks = []
      res.on('data', chunk => chunks.push(chunk))
      res.on('end', () => resolve({ status: res.statusCode, bytes: Buffer.concat(chunks), type: res.headers['content-type'] ?? '' }))
      res.on('error', reject)
    })
    req.on('timeout', () => req.destroy(Object.assign(new Error(msg`网络超时`), { timedOut: true })))
    req.on('error', error => {
      // A kept connection the server had just closed: once more on a new one (never a POST: it might have gone through).
      if (!answered && !retried && staleReuse(req, error, method)) resolve(send(url, { method, headers, body, proxy, timeout, onSent }, true))
      else reject(error)
    })
    if (body && onSent) return writeSlices(req, body, onSent)
    if (body) req.write(body)
    req.end()
  })
}

/**
 * @param addresses - async () → the backend's addresses now (the official source's header, else BACKEND). Every call
 *   asks it, so all of them (logging in, its polling, comments, likes, 投稿, uploads, counts) go to the same place.
 * @param version - the app's, said in the User-Agent (the backend lists devices by it).
 */
export function createBackend({ root, addresses = () => BACKEND, proxy = () => null, version = '0.0.0', platform = process.platform, timing = {} }) {
  // How long a finished upload's check may take (doneTimeout), and the pause before asking again (tests make them short).
  const waitDone = timing.done ?? doneTimeout
  const pause = timing.pause ?? 3000
  const waitPiece = timing.piece ?? PIECE_TIMEOUT_MS
  const sessionFile = path.join(root, 'workshop', 'session.json')
  let last = null // the address that answered last
  const userAgent = `CicaTavern/${version} (${platform})`

  const session = async () => readJsonFile(sessionFile, null)
  const token = async () => (await session())?.token ?? null

  /** One call, each address in turn from the last good one; a network failure moves on, an answer does not. */
  // `binary`: the answer's bytes and type (an avatar), not JSON. `as`: with this token, not the one kept here.
  async function call(method, route, { body, raw = null, auth = true, as = null, type = 'application/json', binary = false, timeout = TIMEOUT_MS, onSent = null } = {}) {
    const list = (await addresses()).filter(usableBackend)
    if (!list.length) throw httpError(503, msg`工坊后端还没有开放`)
    const order = last && list.includes(last) ? [last, ...list.filter(url => url !== last)] : list
    const headers = { 'user-agent': userAgent, accept: 'application/json' }
    const bearer = as ?? (auth ? await token() : null)
    if (bearer) headers.authorization = `Bearer ${bearer}`
    const payload = raw ?? (body === undefined ? null : Buffer.from(JSON.stringify(body)))
    if (payload) {
      headers['content-type'] = raw ? 'application/octet-stream' : type
      headers['content-length'] = String(payload.length)
    }
    const failures = []
    let timedOut = false
    for (const base of order) {
      let res
      try {
        res = await send(`${base.replace(/\/+$/, '')}${route}`, { method, headers, body: payload, proxy: proxy(), timeout, onSent })
      } catch (error) {
        timedOut ||= error?.timedOut === true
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
      if (res.status === 401 && bearer && !as) await rm(sessionFile, { force: true }).catch(() => {})
      if (res.status < 200 || res.status >= 300) throw backendError(res.status, json, { method, route })
      if (json === null) throw httpError(502, msg`工坊后端的回复读不懂`)
      return json
    }
    throw Object.assign(httpError(502, msg`连不上工坊后端：${failures.join('；')}`), { code: 'network', timedOut })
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
    /** `link`: not a login, but that account joined to the one logged in here (关联 Discord). */
    oauthStart: (provider, link = false) => call('POST', '/login/oauth/start', { body: { provider, ...(link ? { link: true } : {}) } }),
    /**
     * → { waiting }, { confirm } (the sign-in page shows a code to type here), or the login kept. With `code`, the code
     * typed: the backend finishes the login only when it is the one its page showed (a link sent to someone else logs
     * no one in).
     * With `link` the backend wants the login that began it, and answers with one more for the same account: given back
     * at once (it would stay among the devices), the one here goes on.
     */
    async oauthPoll(state, code, link = false) {
      const answer = await call('POST', '/login/oauth/poll', { body: code === undefined ? { state } : { state, code }, auth: link })
      if (answer.waiting || answer.confirm) return answer
      if (!link) return keep(answer)
      if (answer.token) await call('POST', '/logout', { as: answer.token }).catch(() => null)
      return { linked: true }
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
    /**
     * A file to the backend in 4 MB pieces → its upload id once it is whole and its hash holds. A piece whose connection
     * broke is sent again (the backend puts it over the first): a big 文件包 is sixty of them over many minutes, and one
     * break in a proxy is no reason to start over. LANES of them go at once; one timing out (not merely cut off) means
     * the line is too slow for so many, and there is one fewer from then on. `onProgress({ sent, retrying })`: the bytes
     * gone up so far, and how many pieces wait to be sent again. `onStage('checking')`:
     * the pieces are all there and the backend is putting them together (a big 文件包 takes it a minute or more).
     * That wait is the file's own (doneTimeout); a connection lost or timed out meanwhile is no failure: …/done is asked
     * again, which answers at once when it is done and 409 while it still checks; asked so until the time is up.
     */
    async upload(name, bytes, sha256, { onStage = () => {}, onProgress = () => {} } = {}) {
      const started = await call('POST', '/uploads', { body: { name, size: bytes.length, sha256 } })
      const size = started.chunkSize || CHUNK
      const left = Array.from({ length: Math.max(1, Math.ceil(bytes.length / size)) }, (_, n) => ({ n, tries: 0, sent: 0 }))
      let lanes = LANES
      let active = 0
      let narrowed = 0
      let sent = 0
      let retrying = 0
      let failed = false
      const gone = (piece, now) => {
        sent += now - piece.sent
        piece.sent = now
        if (!failed) onProgress({ sent, retrying })
      }
      const lane = async () => {
        active++
        try {
          // One lane too many ends here; another one is always left to take what it gave back.
          while (!failed && left.length && active <= lanes) {
            const piece = left.shift()
            const raw = bytes.subarray(piece.n * size, (piece.n + 1) * size)
            const at = Date.now()
            try {
              await call('PUT', `/uploads/${encodeURIComponent(started.upload)}/${piece.n}`, { raw, timeout: waitPiece, onSent: now => gone(piece, now) })
              gone(piece, raw.length)
            } catch (error) {
              if (failed) return
              if (++piece.tries >= PIECE_TRIES || !(error.code === 'network' || error.status === 502)) {
                failed = true
                throw error
              }
              // Those that timed out together count once.
              if (error.timedOut && lanes > 1 && at >= narrowed) {
                lanes--
                narrowed = Date.now()
              }
              retrying++
              gone(piece, 0)
              await new Promise(resolve => setTimeout(resolve, pause * Math.min(piece.tries, 5)))
              retrying--
              left.unshift(piece)
            }
          }
        } finally {
          active--
        }
      }
      await Promise.all(Array.from({ length: Math.min(LANES, left.length) }, lane))
      onStage('checking')
      const route = `/uploads/${encodeURIComponent(started.upload)}/done`
      const until = Date.now() + waitDone(bytes.length)
      for (;;) {
        try {
          const done = await call('POST', route, { timeout: Math.max(1000, until - Date.now()) })
          return done.upload ?? started.upload
        } catch (error) {
          // Still checking (another ask of ours is), or the connection gone: wait and ask again. Anything else is said.
          const again = (error.status === 409 && error.code === 'upload-state') || error.code === 'network'
          if (!again || Date.now() + pause >= until) throw error
          await new Promise(resolve => setTimeout(resolve, pause))
        }
      }
    },
    submit: (form, signature, uploads, contact) => call('POST', '/submissions', { body: { form, signature, uploads, ...(contact ? { contact } : {}) } }),
    submissions: () => call('GET', '/submissions'),
    cancel: id => call('DELETE', `/submissions/${encodeURIComponent(id)}`),
    withdraw: (statement, signature) => call('POST', '/withdrawals', { body: { statement, signature } }),
    // 共同更新 (plans/19 第五节): may I hand in an update to an item; hand one in; the lists; a file of one; 婉拒、撤回; an
    // author's 接受更新提交 switch.
    proposalRules: itemId => call('GET', `/items/${encodeURIComponent(itemId)}/proposal-rules`),
    propose: body => call('POST', '/proposals', { body }),
    proposals: () => call('GET', '/proposals'),
    proposalFile: (id, name) => call('GET', `/proposals/${encodeURIComponent(id)}/files/${encodeURIComponent(name)}`, { binary: true }),
    declineProposal: (id, reason) => call('POST', `/proposals/${encodeURIComponent(id)}/decline`, { body: reason ? { reason } : {} }),
    withdrawProposal: id => call('DELETE', `/proposals/${encodeURIComponent(id)}`),
    proposalsOpen: (itemId, open) => call('PUT', `/items/${encodeURIComponent(itemId)}/proposals`, { body: { open } }),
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

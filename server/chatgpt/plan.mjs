// ChatGPT 会员 as a model provider: replies from OpenAI's Responses API, paid for by the plan of whoever signed in
// (login.mjs). It is one of the providers the app adds itself (addApi, the store's localProviders), so it is never in
// providers.json, nor in a backup or 多端同步.
//
// Requests go over WebSocket, never HTTP: over HTTP the server gives each request a cache key of its own and nothing is
// ever read from the cache, while on one connection the key stays and nearly all of the history is (measured
// 2026-12-24). So connections are kept open between turns, and each request goes on the one that has been sent the
// most of its beginning. The whole history is sent every time all the same: editing and branching need nothing special.
import { AsyncResource } from 'node:async_hooks'
import crypto from 'node:crypto'
import { readFileSync } from 'node:fs'
import { setTimeout as wait } from 'node:timers/promises'
import { estimateTokens, limitFromError } from '../context.mjs'
import { msg } from '../i18n.mjs'
import { dataUrl, errorMessage, parseJson, pictureParts } from '../provider-protocols/common.mjs'
import { openaiUsage, thoughtTokens } from '../provider-protocols/openai-usage.mjs'
import { CONTEXT_FULL, abortError, reasoningFields, thinkingOff, timeoutOf, withCode } from '../providers.mjs'
import { moderationIn } from '../reply-end.mjs'
import { httpError, writeJson } from '../store.mjs'
import { openSocket } from './socket.mjs'

export const CHATGPT_PLAN = 'chatgpt-plan'
const USAGE_PAGE = 'https://chatgpt.com/settings/usage'
// Requests at once, a connection each; more wait for one to finish.
const MOST = 6
const SWITCHES = ['background', 'others', 'scripts', 'noticed']
const MODELS_MS = 30_000

// In milliseconds. idle: how long an unused connection is kept; ping: how often it is asked whether it is still there, and
// pong: how long it may take to say so; connect: to open one; waits: before asking a busy server again.
export const TIMES = { idle: 35 * 60_000, ping: 25_000, pong: 10_000, connect: 30_000, waits: [2000, 5000] }

// A connection may be used for so long only (an hour), and then says so to the next request instead of answering it.
const WORN_OUT = /websocket_connection_limit|connection (?:duration )?limit|session_expired|maximum duration/i

const isObject = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value)

/** The request as Responses input. The system prompt is its first message: `instructions` is put last by the newer models, and never cached. */
const inputOf = ({ system, messages }) => [
  ...(String(system ?? '').trim() ? [{ role: 'developer', content: system }] : []),
  ...messages.map(message => ({
    role: message.role === 'system' ? 'developer' : message.role,
    content: message.pictures ? pictureParts(message, picture => ({ type: 'input_image', image_url: dataUrl(picture) }), text => ({ type: 'input_text', text })) : message.content,
  })),
]

/** The thinking asked for, as for any Responses provider; null for the model's own way. */
function reasoningOf(provider, modelId, request) {
  const off = thinkingOff({ ...provider, api: 'openai-responses' }, modelId).reasoning
  if (off) return off
  const { reasoning = null } = request.reasoning ? reasoningFields('openai-responses', modelId, request.reasoning) : {}
  return request.onReasoning ? { ...reasoning, summary: 'auto' } : reasoning
}

/** A mark for each beginning of a request, the shortest first: equal marks, equal beginnings. */
function marksOf(modelId, input) {
  let mark = modelId
  return input.map(item => (mark = crypto.createHash('sha256').update(mark).update(JSON.stringify(item)).digest('base64')))
}

const lost = (error = Object.assign(new Error('WebSocket closed'), { code: 'ECONNRESET' })) => Object.assign(error, { lost: true })

/** What went wrong, in the page's words. `status` keeps the engine from putting its own (about keys and addresses) in their place. */
function worded(error, timeout) {
  if (error.status || error.name === 'AbortError') return error
  const text = String(error.message ?? '')
  const { reason = '', param, providerStatus: status, begun } = error
  const quote = text.slice(0, 240)
  // The model's content check is told by the engine, the same for every provider (generateApi).
  if (moderationIn(`${reason} ${text}`)) return Object.assign(error, { message: `${reason} ${text}`.trim() })
  const minutes = Math.max(1, Math.round(timeout / 60_000))
  const contextFull = status === 413 || CONTEXT_FULL.test(`${reason} ${text}`)
  // `as`: the status one of these comes with, for when the event gave none.
  const [words, as] =
    reason === 'subscription_sharing_usage_limit_exceeded' ? [msg`ChatGPT 的用量到上限了，可能是会员额度，也可能是你给 CicaTavern 设的用量上限。到 ${USAGE_PAGE} 查看和管理，或者先换个模型。`, 429]
    : reason === 'subscription_sharing_user_not_eligible' ? [msg`这个 ChatGPT 账号或工作区不能在其他应用里使用会员额度。换一个账号登录，或者换个模型。`, 403]
    : reason === 'subscription_sharing_unsupported_capability' ? [msg`这个请求里有 ChatGPT 会员额度不支持的内容。（${[param, quote].filter(Boolean).join('：')}）`, 400]
    : contextFull ? [msg`这段对话太长，超出了模型一次能读的上下文。点顶栏「压缩上下文」把前面的剧情压成存档，再接着写。（${quote}）`, 400]
    : status === 401 ? [msg`OpenAI 没有接受这次登录：到「模型供应商」的「ChatGPT 会员」里重新登录。（${quote}）`]
    : status === 403 ? [msg`OpenAI 拒绝了请求，可能是你所在的地区不能用。（${quote}）`]
    : status === 429 ? [msg`ChatGPT 现在请求太频繁，被限流了（429）。稍后再试，或者先换个模型。（${quote}）`]
    : status >= 500 ? [msg`ChatGPT 那边现在太忙或者出错了（${status}，是对方返回的，不是你的网络问题）。过几分钟再试，或者先换个模型。（${quote}）`]
    : error.gaveUp && begun ? [msg`ChatGPT 写到中途，连着 ${minutes} 分钟没有发来任何内容，应用断开了连接。可以再试一次。`]
    : error.gaveUp ? [msg`连上 ChatGPT 了，但等了 ${minutes} 分钟一直没开始回答。稍后再试，或者调低「努力程度」。`]
    : error.lost && begun ? [withCode(msg`ChatGPT 的回复写到中途，连接断开了。再试一次；总是这样就换个代理节点。`, error)]
    : error.lost ? [withCode(msg`连不上 ChatGPT：检查网络，以及「设置 → 连接 → 网络代理」里的代理是否在运行。（${quote}）`, error)]
    : begun ? [msg`ChatGPT 写到中途报错了：${quote}`]
    : [msg`ChatGPT 报错了：${quote}`]
  const providerStatus = status ?? as
  return Object.assign(httpError(502, words), { detail: error.body || text }, reason ? { code: reason } : {}, providerStatus ? { providerStatus } : {}, contextFull ? { contextFull: true } : {}, error.gaveUp ? { gaveUp: error.gaveUp } : {})
}

function readState(file) {
  let saved = null
  try {
    saved = parseJson(readFileSync(file, 'utf8'))
  } catch {
    // none yet
  }
  if (!isObject(saved)) saved = {}
  return {
    models: Array.isArray(saved.models) ? saved.models.filter(model => typeof model?.id === 'string' && model.id) : [],
    at: saved.at ?? null,
    ...Object.fromEntries(SWITCHES.map(name => [name, saved[name] === true])),
  }
}

/**
 * @param file - the model list and the switches (chatgpt-plan.json); nothing secret.
 * @param login - createChatgptLogin(); endpoints: OPENAI there.
 * @param fetchText - as login.mjs takes it; proxy: () → the app's proxy, or null.
 * @param origin - who is asking (origin.mjs currentOrigin).
 * @param learnContext - store.learnModelContext: { 'chatgpt-plan/model': tokens }.
 * @param onChange - called when the models or the switches are others.
 */
export function createChatgptPlan({ file, login, endpoints, fetchText, proxy: proxyNow = () => null, origin = () => ({ kind: 'user', remote: false }), learnContext = async () => {}, onChange = () => {}, times: changed = {} }) {
  const times = { ...TIMES, ...changed }
  let state = readState(file)
  let closed = false

  async function save(patch) {
    const before = state
    state = { ...state, ...patch }
    try {
      await writeJson(file, state)
    } catch (error) {
      state = before
      throw error
    }
    onChange()
  }

  // ─── What OpenAI is told and says ─────────────────────────────────────────
  // The last tokens handed out: taken out of whatever comes back, should an answer quote one.
  let tokens = []
  async function bearer(options) {
    const token = await login.bearer(options)
    tokens = [token, ...tokens.filter(one => one !== token)].slice(0, 8)
    return token
  }

  const hideTokens = text => tokens.reduce((rest, token) => rest.replaceAll(token, '…'), String(text ?? ''))

  /** OpenAI's refusal, from a page's body or an event: { message, body, reason (its code), param, providerStatus }. */
  function refusal(status, answer) {
    const body = hideTokens(answer).slice(0, 20_000)
    const json = parseJson(body)
    const said = isObject(json?.error) ? json.error : json
    return Object.assign(new Error(errorMessage(body) || `HTTP ${status ?? ''}`.trim()), { body, reason: String(said?.code ?? ''), param: String(said?.param ?? ''), ...(Number(status) > 0 ? { providerStatus: Number(status) } : {}) })
  }

  // ─── Connections ──────────────────────────────────────────────────────────
  // Each: { socket, proxy, busy, sent (marksOf what it was sent), heard (when it last gave a sign), turn (what is being answered on it) }.
  const connections = new Set()
  // Goes up when all are closed: one still being opened then is not to be used either.
  let epoch = 0

  function drop(one, error = lost()) {
    if (one.gone) return
    one.gone = true
    connections.delete(one)
    clearInterval(one.timer)
    clearTimeout(one.pong)
    one.socket?.close()
    one.turn?.fail(error)
  }

  function closeAll() {
    epoch++
    for (const one of [...connections]) drop(one)
  }

  function heardFrom(one) {
    one.heard = Date.now()
    clearTimeout(one.pong)
    one.pong = null
  }

  /** Asks whether it is still there. A dead one is found out in seconds so, not at the 超时. */
  function asks(one) {
    one.socket.ping()
    one.pong ??= setTimeout(() => drop(one), times.pong).unref()
  }

  /** Done with for now: kept open, and asked now and then whether it still is. */
  function rest(one) {
    one.busy = false
    one.heard = Date.now()
    const since = Date.now()
    one.timer = setInterval(() => {
      if (Date.now() - since >= times.idle) return drop(one)
      asks(one)
    }, times.ping).unref()
  }

  /**
   * The unused connection that was sent the most of this beginning; null when a new one is to be opened. One that was sent
   * none of it is left for the story it holds (a helper asked meanwhile would cost the next turn its cache), until there
   * are as many as may be: then the one with the least in it. One of another proxy goes: a changed 网络代理 holds at once.
   */
  function unused(marks, proxy) {
    let best = null
    let most = 0
    let spare = null
    for (const one of [...connections]) {
      if (one.busy) continue
      // No pings for this long: the computer slept, and the connection most likely did not live through it.
      if (one.proxy !== proxy || Date.now() - one.heard > 2 * (times.ping + times.pong)) {
        drop(one)
        continue
      }
      const known = marks.findIndex(mark => !one.sent.has(mark))
      const shared = known < 0 ? marks.length : known
      if (shared > most) [best, most] = [one, shared]
      if (!spare || one.sent.size < spare.sent.size) spare = one
    }
    if (!best && connections.size >= MOST) best = spare
    if (best) {
      best.busy = true
      clearInterval(best.timer)
      asks(best)
    }
    return best
  }

  /** `once`: for this request only, not kept. */
  async function open({ signal, proxy, force, once }) {
    const begun = epoch
    const token = await bearer({ force, signal })
    const one = { socket: null, proxy, once, busy: true, sent: new Set(), heard: Date.now(), turn: null, timer: null, pong: null, gone: false }
    try {
      one.socket = await openSocket(endpoints.socket, {
        headers: { authorization: `Bearer ${token}`, 'user-agent': 'agent-tavern/0.2.0' }, proxy, signal, timeout: times.connect,
        onMessage(text) {
          heardFrom(one)
          const event = parseJson(text)
          if (one.turn) one.turn.take(event, text)
          // An error no request asked for is about the connection itself.
          else if (event?.type === 'error') drop(one)
        },
        onPong: () => heardFrom(one),
        onClose: error => drop(one, lost(error)),
      })
    } catch (error) {
      throw error.providerStatus ? refusal(error.providerStatus, error.body) : lost(error)
    }
    if (one.gone || epoch !== begun) {
      one.socket.close()
      throw lost()
    }
    connections.add(one)
    return one
  }

  // ─── Requests ─────────────────────────────────────────────────────────────
  let running = 0
  const queue = []

  function takeTurn(signal) {
    if (running < MOST) return void running++
    return new Promise((resolve, reject) => {
      const next = () => {
        signal?.removeEventListener('abort', stop)
        resolve()
      }
      const stop = () => {
        queue.splice(queue.indexOf(next), 1)
        reject(abortError(signal))
      }
      queue.push(next)
      signal?.addEventListener('abort', stop, { once: true })
    })
  }

  function giveTurn() {
    if (queue.length) queue.shift()()
    else running--
  }

  /** One request on a connection. A failure has `begun` (words of the reply came) and `thought` (thinking was shown). */
  function run(one, body, request, { marks, timeout }) {
    const { signal } = request
    // The server cannot be told how much to write at most: a small helper's reply is stopped here.
    const most = request.boundedOutput && request.maxTokens > 0 ? request.maxTokens : Infinity
    let text = ''
    let reasoning = ''
    let reasoned = false
    let model = null
    return new Promise((resolve, reject) => {
      const quiet = setTimeout(() => fail(Object.assign(new Error(msg`请求超时`), { code: 'ETIMEDOUT', gaveUp: timeout }), false), timeout)
      const heard = () => quiet.refresh()
      /** `whole`: the server is done with the request too. If not, the connection goes: there is no word to stop just one. */
      const end = whole => {
        clearTimeout(quiet)
        signal?.removeEventListener('abort', stop)
        one.turn = null
        if (whole && !one.once) rest(one)
        else drop(one)
      }
      const fail = (error, whole) => {
        end(whole)
        reject(Object.assign(error, { begun: Boolean(text), thought: Boolean(reasoning) }))
      }
      const done = (whole, { usage = null, stopReason }) => {
        end(whole)
        resolve({ text, usage: openaiUsage(usage), model, stopReason, ended: true, reasoned: reasoned || thoughtTokens(usage), reasoning, search: null })
      }
      // `reached`: it was connected, for a caller whose time ran out (providerError).
      const stop = () => fail(Object.assign(abortError(signal), { reached: true }), false)
      const take = (event, raw) => {
        if (!event) return
        request.onData?.()
        const { type, response } = event
        model = response?.model ?? model
        if (type === 'response.output_text.delta' && typeof event.delta === 'string') {
          text += event.delta
          request.onDelta?.(event.delta)
          // A token is a character at the least: no counting before there are that many.
          if (one.turn && text.length > most && estimateTokens(text) > most) done(false, { stopReason: 'max_output_tokens' })
        } else if (type === 'response.completed' || type === 'response.incomplete') {
          done(true, { usage: response?.usage, stopReason: response?.incomplete_details?.reason ?? response?.status ?? 'completed' })
        } else if (type === 'response.failed' || type === 'error') {
          const error = type === 'error' ? refusal(event.status ?? event.status_code, raw) : refusal(null, JSON.stringify({ error: response?.error ?? { message: msg`生成失败` } }))
          const worn = WORN_OUT.test(`${error.reason} ${error.message}`)
          // Refused whoever is behind it (401), or where it comes from (403): not to be used again.
          fail(worn ? lost(error) : error, !worn && ![401, 403].includes(error.providerStatus))
        } else if (/^response\.reasoning/.test(type ?? '') || event.item?.type === 'reasoning') {
          reasoned = true
          // A summary part after another one starts a paragraph of its own.
          const more = type === 'response.reasoning_summary_part.added' && reasoning ? '\n\n' : /^response\.reasoning(_summary)?_text\.delta$/.test(type) && typeof event.delta === 'string' ? event.delta : ''
          reasoning += more
          if (more) request.onReasoning?.(more)
        }
      }
      one.turn = {
        fail: error => fail(error, false),
        // Words come in the context (language, origin.mjs) of whoever opened the connection: handed on in this request's own.
        take: AsyncResource.bind((event, raw) => {
          heard()
          // What the caller does with the words may fail, and must fail its request, not the app.
          try {
            take(event, raw)
          } catch (error) {
            if (one.turn) fail(error, false)
          }
        }),
      }
      signal?.addEventListener('abort', stop, { once: true })
      for (const mark of marks) one.sent.add(mark)
      one.socket.send(JSON.stringify(body), heard)
    })
  }

  // Thinking a model refused, and what it is asked for instead (null: nothing), by model and what was asked.
  const refused = new Map()
  const reasoningKey = (modelId, reasoning) => `${modelId} ${JSON.stringify(reasoning)}`

  /** Whether the thinking asked for was what was refused: asked for less from now on. */
  function lessThinking(modelId, reasoning, error) {
    const said = `${error.param} ${error.message}`
    if (!reasoning || (error.providerStatus ?? 400) !== 400 || !/reasoning/i.test(said)) return false
    const { summary, ...rest } = reasoning
    refused.set(reasoningKey(modelId, reasoning), summary && Object.keys(rest).length && /summary/i.test(said) ? rest : null)
    return true
  }

  /** The switch that keeps whoever asks from using the plan, or null. */
  function keptBy() {
    const { kind, remote } = origin()
    if (remote && !state.others) return 'others'
    return (kind === 'background' || kind === 'scripts') && !state[kind] ? kind : null
  }

  function admit() {
    const kept = keptBy()
    const no = words => Object.assign(httpError(403, words), { code: 'chatgpt_not_allowed' })
    if (kept === 'others') throw no(msg`ChatGPT 会员额度现在只能在运行 CicaTavern 的电脑上用。要在这台设备上用，先在那台电脑上打开「模型供应商」的「ChatGPT 会员」，勾上「从我的其他设备打开时也能用」；或者换个模型。`)
    if (kept === 'background') throw no(msg`自动做的小活现在不用 ChatGPT 会员额度。要用的话，在「模型供应商」的「ChatGPT 会员」里勾上「自动做的小活也用会员额度」；或者给辅助模型换个模型。`)
    if (kept === 'scripts') throw no(msg`卡片、脚本和插件自己调用模型时，现在不能用 ChatGPT 会员额度。要用的话，在「模型供应商」的「ChatGPT 会员」里勾上「卡片、脚本和插件也能用」；或者换个模型。`)
  }

  /** One reply, as providers.mjs complete() gives it. `singleAttempt`: sent once, on a connection of its own, one kept from before being able to fail it. */
  async function complete(provider, modelId, request, { proxy = proxyNow(), singleAttempt = false } = {}) {
    admit()
    const { signal } = request
    const timeout = timeoutOf(provider)
    const input = inputOf(request)
    const marks = marksOf(modelId, input)
    let reasoning = reasoningOf(provider, modelId, request)
    // What has been tried again already, each for its own reason; `fresh`: on no connection that was there before.
    let [fresh, force, renewed, broke, busy] = [singleAttempt, false, false, singleAttempt, singleAttempt ? times.waits.length : 0]
    if (signal?.aborted) throw abortError(signal)
    await takeTurn(signal)
    try {
      for (;;) {
        if (signal?.aborted) throw abortError(signal)
        if (closed) throw httpError(503, msg`CicaTavern 正在关闭`)
        while (reasoning && refused.has(reasoningKey(modelId, reasoning))) reasoning = refused.get(reasoningKey(modelId, reasoning))
        try {
          const one = (!fresh && unused(marks, proxy || null)) || (await open({ signal, proxy: proxy || null, force, once: singleAttempt }))
          return await run(one, { type: 'response.create', model: modelId, store: false, input, ...(reasoning ? { reasoning } : {}) }, request, { marks, timeout })
        } catch (error) {
          if (signal?.aborted) throw error.name === 'AbortError' ? error : abortError(signal)
          force = false
          if (error.begun || error.status || closed) throw error
          if (error.providerStatus === 401 && !renewed) renewed = fresh = force = true
          else if (error.lost && !broke) broke = fresh = true
          else if (error.providerStatus >= 500 && busy < times.waits.length) {
            const pause = times.waits[busy++]
            request.onRetry?.({ attempt: busy, of: times.waits.length, wait: pause })
            await wait(pause, null, { signal }).catch(() => {})
          } else if (!lessThinking(modelId, reasoning, error)) throw error
          // The thinking shown so far goes with the request it was for.
          if (error.thought) request.onRestart?.()
        }
      }
    } catch (error) {
      const told = worded(error, timeout)
      const limit = told.contextFull ? limitFromError(error.message) : 0
      if (limit) await learnContext({ [`${CHATGPT_PLAN}/${modelId}`]: limit }).catch(() => {})
      throw told
    } finally {
      giveTurn()
    }
  }

  // ─── The provider ─────────────────────────────────────────────────────────
  async function refreshModels() {
    const ask = async force => {
      const authorization = `Bearer ${await bearer({ force })}`
      return fetchText(endpoints.models, { method: 'GET', headers: { accept: 'application/json', authorization }, signal: AbortSignal.timeout(MODELS_MS) }).catch(error => {
        throw worded(lost(new Error(error.name === 'TimeoutError' ? msg`请求超时` : hideTokens(error.message))), MODELS_MS)
      })
    }
    let got = await ask(false)
    if (got.status === 401) got = await ask(true)
    if (got.status < 200 || got.status >= 300) throw worded(refusal(got.status, got.text), MODELS_MS)
    const json = parseJson(got.text)
    const idOf = item => item?.slug ?? item?.id
    const list = [json?.models ?? json?.data].flat().filter(item => typeof idOf(item) === 'string' && idOf(item) && (item.visibility ?? 'list') === 'list')
    if (!list.length) throw httpError(502, msg`OpenAI 没有列出这个账号能用的模型，过一会儿再试。`)
    await save({ models: list.map(item => ({ id: idOf(item), ...(item.display_name && item.display_name !== idOf(item) ? { label: String(item.display_name) } : {}) })), at: new Date().toISOString() })
    const contexts = Object.fromEntries(list.filter(item => item.context_window > 0).map(item => [`${CHATGPT_PLAN}/${idOf(item)}`, Math.floor(item.context_window)]))
    // Only a help to 自动压缩: the list is good without it.
    if (Object.keys(contexts).length) await learnContext(contexts).catch(() => {})
    return state.models
  }

  // Whose plan the connections use: they go with a sign-out and with another account, not when the same one signs in again.
  const accountOf = ({ state: is, email }) => (is === 'out' || is === 'no-plan' ? '' : email ?? '')
  let account = accountOf(login.view())
  const stopWatching = login.onChange(() => {
    const now = accountOf(login.view())
    if (now && now === account) return
    account = now
    closeAll()
  })

  const settings = () => Object.fromEntries(SWITCHES.map(name => [name, state[name]]))

  return {
    api: CHATGPT_PLAN,
    complete,
    providers() {
      if (!state.models.length || !login.ready()) return []
      return [{ id: CHATGPT_PLAN, name: msg`ChatGPT 会员`, api: CHATGPT_PLAN, baseURL: '', apiKey: '', apiKeyEnv: '', proxy: 'global', headers: {}, models: state.models, maxTokens: 0, timeout: 0, temperature: null, extraBody: null, thinking: '', cacheTtl: '5m' }]
    },
    /** Whether whoever asks now (origin.mjs) may use the plan. */
    admits: () => !keptBy(),
    settings,
    async change(patch) {
      const own = Object.fromEntries(SWITCHES.filter(name => typeof patch?.[name] === 'boolean').map(name => [name, patch[name]]))
      if (Object.keys(own).length) await save(own)
      return settings()
    },
    refreshModels,
    close() {
      closed = true
      stopWatching()
      closeAll()
    },
  }
}

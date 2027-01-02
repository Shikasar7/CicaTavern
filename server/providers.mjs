// @ts-check
// Custom model providers: external APIs configured like DSH's providers
// (protocol + base URL + key + model list). A chat whose model is
// `<providerId>/<modelId>` is generated over HTTP instead of through the
// Claude Agent SDK; the history is rebuilt from the chat tree each turn (see
// engine.mjs apiMessages), so prefix caching on the provider's side still
// applies: the system prompt and earlier turns are sent byte-identical.
//
// Keys live in <data>/providers.json and never leave the server: the UI only
// sees whether a key is set and its last four characters.
import http from 'node:http'
import https from 'node:https'
import { modelInfo } from './models.mjs'
import { httpError } from './store.mjs'
import { msg } from './i18n.mjs'
import { cleanPassphrase, seal, unseal } from './sealed.mjs'
import { estimateTokens } from './context.mjs'
import { accessToken, compactCredential, googleCredential } from './google-auth.mjs'
import { addUsage, errorMessage, parseJson, readText } from './provider-protocols/common.mjs'
import { completionsBody, openaiCompletions } from './provider-protocols/openai-completions.mjs'
import { openaiResponses, responsesBody } from './provider-protocols/openai-responses.mjs'
import { GEMINI_LEVELS, geminiBody, geminiDropsSearch, geminiGenerate, geminiModel, geminiStops } from './provider-protocols/google-generative.mjs'
import { ANTHROPIC_SMALL_MAX, PAUSED_ROUNDS, anthropicMessages, joinPaused, messagesBody } from './provider-protocols/anthropic-messages.mjs'

export { END_GRACE_MS } from './provider-protocols/common.mjs'

/** @import { IncomingMessage } from 'node:http' */
/**
 * @import {
 *   Effort, ModelRequest, ModelResult, ModelTraits, Provider, ProviderFailure, ProviderModel, ProvidersArchive,
 *   ProviderTarget, PublicProvider, Reasoning, RemoteModels
 * } from '../types/settings.d.ts'
 */
/**
 * An answer as send() gives it: `bodyText` once it was read to look at (a busy Vertex AI), `busyRetried` how often it was asked again.
 * @typedef {IncomingMessage & { statusCode: number, bodyText?: string, busyRetried?: number }} Answer
 */
/** How a request goes out: `proxy`, the app's, or null. @typedef {{ proxy?: string | null, signal?: AbortSignal }} Sending */

// A getter: the label is in the language of the page that asks.
/** @type {Readonly<Record<string, string>>} by ProviderApi */
export const APIS = {
  get 'openai-completions'() {
    return msg`OpenAI 兼容（Chat Completions）`
  },
  'openai-responses': 'OpenAI Responses',
  'anthropic-messages': 'Anthropic Messages',
  get 'google-generative'() {
    return msg`Gemini 原生（generateContent）`
  },
}

const PROVIDER_ID = /^[a-z0-9][a-z0-9_-]{0,31}$/
const ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]{0,127}$/
const HEADER_NAME = /^[A-Za-z0-9-]{1,64}$/
const NO_PROXY = 'localhost,127.0.0.1,::1'
const ANTHROPIC_VERSION = '2023-06-01'
// The Messages API needs a number: what goes when nothing was set (the thinking counts against it, so a model that thinks
// needs the room), and what goes when the model turns that down without saying how much it takes.
const ANTHROPIC_DEFAULT_MAX = 64000
// A cap nobody set (`softCap`) that is refused, or does not fit, above this much goes down to this before it is left out:
// a long story on a 200k model has room for it where it has none for the whole, and some models write no more.
const NEXT_MAX = 32000
// Final fallback for a one-shot request or a helper with a configured upper bound. Never raise a smaller cap.
const SINGLE_MAX = 8192
const TIMEOUT_MS = 10 * 60 * 1000
// 超时 in a provider's 高级: how long a request may go without a byte, in seconds (0 = TIMEOUT_MS).
export const TIMEOUT_RANGE = Object.freeze({ min: 10, max: 3600 })
/** How long a request to `provider` waits without a byte arriving, in milliseconds. @param {{ timeout?: any } | null | undefined} provider */
export const timeoutOf = provider => (provider?.timeout > 0 ? /** @type {{ timeout: number }} */ (provider).timeout * 1000 : TIMEOUT_MS)

/** @type {(value: unknown) => value is Record<string, any>} */
const isObject = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value)

/** A model reference is `<providerId>/<modelId>`; Claude subscription ids never contain `/`. @param {unknown} ref @returns {ref is string} */
export function isProviderRef(ref) {
  return typeof ref === 'string' && ref.includes('/')
}

/** @param {string} providerId @param {string} modelId */
export function providerRef(providerId, modelId) {
  return `${providerId}/${modelId}`
}

/** `text` as a provider's id, or ''. @param {unknown} text */
function slug(text) {
  const base = String(text ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 24)
  return PROVIDER_ID.test(base) ? base : ''
}

/** An id for a provider named in Chinese: the site's name (api.deepseek.com → deepseek), or "local". @param {string} baseURL */
function hostSlug(baseURL) {
  try {
    const host = new URL(baseURL).hostname
    if (host === 'localhost' || /^[\d.]+$/.test(host) || host.includes(':') || host.startsWith('[')) return 'local'
    const parts = host.split('.')
    return slug(parts.length > 1 ? parts.at(-2) : parts[0])
  } catch {
    return ''
  }
}

// ChatGPT 会员 (server/chatgpt/plan.mjs): its provider's id, and its `api`. Kept from the player's own providers, or one named
// so would stand in its place (store.mjs getProviders).
const CHATGPT_PLAN = 'chatgpt-plan'
/** Whether a model is used on the player's ChatGPT 会员. @param {unknown} ref */
export const isPlanRef = ref => String(ref ?? '').startsWith(`${CHATGPT_PLAN}/`)

/** @param {string} base @param {ReadonlySet<string>} taken */
function uniqueId(base, taken) {
  // Nor the name of one the app adds, there now or not (a 官方附加包 switched off): a chat set to it would go to this one.
  if (!taken.has(base) && base !== CHATGPT_PLAN && !ADDED_APIS.has(base)) return base
  for (let n = 2; ; n++) if (!taken.has(`${base}-${n}`)) return `${base}-${n}`
}

/** @param {unknown} value */
function cleanBaseUrl(value) {
  // No address has a space in it: one typed or pasted in the middle would be sent as %20, to a path that is not there.
  const text = String(value ?? '').replace(/\s+/g, '').replace(/\/+$/, '')
  let url
  try {
    url = new URL(text)
  } catch {
    throw httpError(400, msg`Base URL 不是有效的地址`)
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw httpError(400, msg`Base URL 只能是 http 或 https`)
  if (url.username || url.password) throw httpError(400, msg`Base URL 里不要带账号密码，密钥填在 API Key 里`)
  return text
}

/** @param {unknown} value @param {number} min @param {number} max @returns {number} 0 when it is none in there */
function intIn(value, min, max) {
  const n = Math.round(Number(value))
  return Number.isFinite(n) && n >= min && n <= max ? n : 0
}

/** @param {unknown} list @returns {ProviderModel[]} */
function cleanModels(list) {
  const seen = new Set()
  /** @type {ProviderModel[]} */
  const models = []
  for (const item of Array.isArray(list) ? list : []) {
    const id = String(isObject(item) ? item.id : item ?? '').trim()
    if (!id || id.length > 200 || seen.has(id)) continue
    seen.add(id)
    const label = isObject(item) ? String(item.label ?? '').trim().slice(0, 60) : ''
    // 能看图: what the player says of the model, over what its provider's list says or a refusal taught (seesPictures).
    const pictures = isObject(item) && typeof item.pictures === 'boolean' ? { pictures: item.pictures } : {}
    models.push({ id, ...(label && label !== id ? { label } : {}), ...pictures })
  }
  return models
}

/** @param {unknown} value @returns {Record<string, string>} */
function cleanHeaders(value) {
  if (!isObject(value)) return {}
  /** @type {Record<string, string>} */
  const headers = {}
  for (const [key, raw] of Object.entries(value)) {
    if (!HEADER_NAME.test(key)) throw httpError(400, msg`请求头名称不合法：${key}`)
    headers[key] = String(raw)
  }
  return headers
}

/** A typed key: a Google JSON credential (Agent Platform) is kept whole, on one line. @param {unknown} value */
function cleanKey(value) {
  const typed = typeof value === 'string' ? value.trim() : ''
  if (typed.startsWith('{')) return compactCredential(typed)
  if (/\s/.test(typed)) throw httpError(400, msg`API Key 里不能有空格或换行`)
  return typed
}

/**
 * Vertex AI's address (either of them: …/endpoints/openapi or …/publishers/google) names the Google Cloud project:
 * the template's PROJECT_ID is filled in from the JSON credential.
 * @param {string} baseURL
 * @param {string} key
 */
function withProject(baseURL, key) {
  const projectId = googleCredential(key)?.projectId
  return projectId ? baseURL.replace('/projects/PROJECT_ID/', `/projects/${encodeURIComponent(projectId)}/`) : baseURL
}

/**
 * Validate a provider from the settings form. A blank `apiKey` keeps the saved
 * key (the form never receives it); `clearKey` removes it.
 * @param {unknown} input
 * @param {Provider | null} [previous] - the saved one it is over
 * @param {ReadonlySet<string>} [taken] - ids a new one cannot have
 * @returns {Provider}
 */
export function normalizeProvider(input, previous = null, taken = new Set()) {
  if (!isObject(input)) throw httpError(400, msg`供应商配置必须是对象`)
  const name = String(input.name ?? '').trim().slice(0, 40)
  if (!name) throw httpError(400, msg`请填写供应商名称`)
  const api = String(input.api ?? '')
  if (!APIS[api]) throw httpError(400, msg`不支持的接口类型`)
  const typedKey = cleanKey(input.apiKey)
  const apiKeyEnv = String(input.apiKeyEnv ?? '').trim()
  if (apiKeyEnv && !ENV_NAME.test(apiKeyEnv)) throw httpError(400, msg`环境变量名只能用字母、数字和下划线`)
  // Sampling: empty (or blank text, which Number reads as 0) is null, the service's own default, and is not sent.
  const sampling = (/** @type {unknown} */ value, /** @type {number} */ min, /** @type {number} */ max, /** @type {string} */ wrong) => {
    if (value == null || (typeof value === 'string' && !value.trim())) return null
    if (!(Number(value) >= min && Number(value) <= max)) throw httpError(400, wrong)
    return Number(value)
  }
  const temperature = sampling(input.temperature, 0, 2, msg`温度要在 0 到 2 之间`)
  const topP = sampling(input.topP, 0, 1, msg`top-p 要在 0 到 1 之间`)
  const frequencyPenalty = sampling(input.frequencyPenalty, -2, 2, msg`频率惩罚要在 -2 到 2 之间`)
  const presencePenalty = sampling(input.presencePenalty, -2, 2, msg`存在惩罚要在 -2 到 2 之间`)
  const extraBody = input.extraBody == null || input.extraBody === '' ? null : input.extraBody
  if (extraBody !== null && !isObject(extraBody)) throw httpError(400, msg`额外请求参数必须是 JSON 对象`)
  const models = cleanModels(input.models)
  if (!models.length) throw httpError(400, msg`至少填一个模型 ID`)
  const apiKey = typedKey || (input.clearKey ? '' : previous?.apiKey ?? '')
  const baseURL = withProject(cleanBaseUrl(input.baseURL), apiKey)
  // gcloud's own login file names no project.
  if (baseURL.includes('/projects/PROJECT_ID/')) throw httpError(400, msg`把 Base URL 里的 PROJECT_ID 换成你的 Google Cloud 项目 ID（控制台顶部项目选择器里的「ID」）`)
  return {
    id: previous?.id ?? uniqueId(slug(input.id) || slug(name) || hostSlug(baseURL) || 'provider', taken),
    name,
    api,
    baseURL,
    apiKey,
    apiKeyEnv,
    proxy: input.proxy === 'direct' ? 'direct' : 'global',
    headers: cleanHeaders(input.headers),
    models,
    maxTokens: intIn(input.maxTokens, 1, 1_000_000),
    // 超时 (秒): out of range or empty is the default (TIMEOUT_MS).
    timeout: intIn(input.timeout, TIMEOUT_RANGE.min, TIMEOUT_RANGE.max),
    temperature,
    topP,
    frequencyPenalty,
    presencePenalty,
    extraBody,
    // 思考: 'off' asks the model not to think, for models the 思考 setting does not reach (thinkingOff).
    thinking: input.thinking === 'off' ? 'off' : '',
    // Anthropic prompt cache lifetime: '5m' (default) or '1h' (writes cost 2x instead of 1.25x,
    // but a turn read more than five minutes after the last one still hits).
    cacheTtl: input.cacheTtl === '1h' ? '1h' : '5m',
    // 传输方式: false asks for the whole answer at once (a relay whose streaming cuts off, garbles or miscounts);
    // the readers take a whole answer as well as a stream. Kept only when off, as most never touch it.
    ...(input.stream === false ? { stream: false } : {}),
    createdAt: previous?.createdAt ?? new Date().toISOString(),
  }
}

// ─── Import from DSH ────────────────────────────────────────────────────
// DSH keeps providers in a profile's cordis.patch.yml under the LLM plugin's
// `config.providers` ({ id: { api, baseURL, apiKeyEnv, displayName, models } }).
// Keys are not in that file (only env-variable names DSH resolves itself), so
// none are imported; the user pastes them here.

// Image and video generators are listed beside chat models; they cannot narrate.
const NOT_CHAT = /imagine|seedance|video|image|embedding|tts|whisper/i
// Mainland services: route around the proxy.
export const DIRECT_HOSTS = /(^|\.)(volces\.com|stepfun\.com|deepseek\.com|moonshot\.cn|bigmodel\.cn|aliyuncs\.com|minimaxi\.com|baidubce\.com|mosi\.cn)$/i

/** @param {any} node @returns {Record<string, any> | null} */
function findProviderMap(node) {
  if (!node || typeof node !== 'object') return null
  if (isObject(node.providers) && Object.values(node.providers).some(p => isObject(p) && p.baseURL)) return node.providers
  for (const value of Object.values(node)) {
    const found = findProviderMap(value)
    if (found) return found
  }
  return null
}

/** Provider drafts (no keys) from a parsed DSH config; unsupported protocols are reported, not dropped silently. @param {unknown} doc */
export function providersFromDsh(doc) {
  const map = findProviderMap(doc)
  if (!map) throw httpError(400, msg`没在 DSH 配置里找到模型供应商（providers）`)
  const drafts = []
  /** @type {string[]} */
  const skipped = []
  for (const [id, config] of Object.entries(map)) {
    if (!isObject(config) || !APIS[config.api]) {
      skipped.push(msg`${id}（接口类型 ${config?.api ?? msg`未知`} 不支持）`)
      continue
    }
    const models = (Array.isArray(config.models) ? config.models : [])
      .map(m => (typeof m === 'string' ? { id: m } : { id: m?.id, label: m?.name && m.name !== m.id ? m.name : undefined }))
      .filter(m => m.id && !NOT_CHAT.test(m.id))
    if (!models.length) {
      skipped.push(msg`${id}（没有对话模型）`)
      continue
    }
    let host = ''
    try {
      host = new URL(config.baseURL).hostname
    } catch {
      // normalizeProvider reports the bad URL
    }
    drafts.push({
      id,
      name: String(config.displayName || id),
      api: config.api,
      baseURL: config.baseURL,
      proxy: DIRECT_HOSTS.test(host) ? 'direct' : 'global',
      headers: isObject(config.headers) ? config.headers : {},
      models,
    })
  }
  return { drafts, skipped }
}

/**
 * Merge DSH drafts into the saved list: a provider with the same id keeps its
 * key and gets the new address and models; others are added without a key.
 * @param {Provider[]} saved
 * @param {ReturnType<typeof providersFromDsh>['drafts']} drafts
 */
export function mergeDshProviders(saved, drafts) {
  const list = [...saved]
  /** @type {string[]} */
  const added = []
  /** @type {string[]} */
  const updated = []
  for (const draft of drafts) {
    // Saved under the id normalizeProvider made of it (DSH's DeepSeek → deepseek).
    const saved = slug(draft.id) || slug(draft.name) || hostSlug(draft.baseURL)
    const index = list.findIndex(p => p.id === draft.id || p.id === saved)
    if (index >= 0) {
      const previous = list[index]
      list[index] = normalizeProvider({ ...previous, ...draft, apiKey: '' }, previous)
      updated.push(list[index].name)
    } else {
      const provider = normalizeProvider(draft, null, new Set(list.map(p => p.id)))
      list.push(provider)
      added.push(provider.name)
    }
  }
  return { list, added, updated }
}

export const PROVIDERS_FORMAT = 'agent-tavern-providers'

// A header value under one of these names carries a key: left out with the keys.
const SECRET_NAME = /key|token|secret|pass|auth|cookie/i
/** Only for the device's own extension rollback snapshots. Transfers between devices use withoutSecrets in both directions. @param {Provider} provider @returns {Provider} */
export function keyless(provider) {
  const headers = isObject(provider.headers) ? Object.fromEntries(Object.entries(provider.headers).filter(([name]) => !SECRET_NAME.test(name))) : provider.headers
  return { ...provider, apiKey: '', headers }
}

// What may be read in a file said to have no keys anyone can read: a player's own header can be a key under any name, so
// only the ones known to be none go. 额外请求参数 are the service's own words: of those what is named or looks like a key.
const OPEN_HEADER = /^(?:accept(?:-charset|-encoding|-language)?|content-type|user-agent|origin|(?:http-)?referer|x-title|x-openrouter-(?:title|categories)|anthropic-(?:version|beta)|openai-(?:beta|organization|project))$/i
const SECRET_FIELD = /key|token(?!s)|secret|pass|auth|cookie|credential|bearer|signature/i
/** @param {string} name @param {string} text */
const looksSecret = (name, text) => /^(?:bearer|basic)\s|^(?:sk|pk|ak)-/i.test(text)
  || (!/^models?$/i.test(name) && /^[\w+/=.~:-]{20,}$/.test(text) && /\d/.test(text) && /[a-z]/i.test(text))
/** @param {string} name @param {unknown} value @param {boolean} [under] - inside one named like a key @returns {boolean} */
const holdsSecret = (name, value, under = false) => {
  const named = under || SECRET_FIELD.test(name)
  if (typeof value === 'number') return named
  if (typeof value === 'string') return Boolean(value) && (named || looksSecret(name, value))
  if (Array.isArray(value)) return value.some(one => holdsSecret(name, one, named))
  return isObject(value) && Object.entries(value).some(([key, one]) => holdsSecret(key, one, named))
}
/** 额外请求参数 in two: what anyone may read, and the keys in it, each where it was. A list with a key in it is one whole. @param {unknown} body @param {boolean} [under] @returns {{ open: Record<string, any>, secret: Record<string, any> }} */
function splitBody(body, under = false) {
  /** @type {[string, any][]} */
  const open = []
  /** @type {[string, any][]} */
  const secret = []
  for (const [name, value] of Object.entries(isObject(body) ? body : {})) {
    if (!holdsSecret(name, value, under)) open.push([name, value])
    else if (!isObject(value)) secret.push([name, value])
    else {
      const parts = splitBody(value, under || SECRET_FIELD.test(name))
      if (Object.keys(parts.open).length) open.push([name, parts.open])
      secret.push([name, parts.secret])
    }
  }
  return { open: Object.fromEntries(open), secret: Object.fromEntries(secret) }
}
/** `body` with what of `more` it has not. @param {any} body @param {Record<string, any>} more @returns {Record<string, any>} */
const joinBody = (body, more) => Object.entries(more).reduce((all, [name, value]) => {
  if (!Object.hasOwn(all, name)) return { ...all, [name]: value }
  return isObject(all[name]) && isObject(value) ? { ...all, [name]: joinBody(all[name], value) } : all
}, isObject(body) ? body : {})
/** @param {unknown} headers @returns {Record<string, string>} */
const closedHeaders = headers => Object.fromEntries(Object.entries(isObject(headers) ? headers : {}).filter(([name]) => !OPEN_HEADER.test(name)))

/** A provider as it goes into a file without its keys, or beside them locked: no key, no header that may be one, none in 额外请求参数. @param {Provider} provider @returns {Provider} */
export function withoutSecrets(provider) {
  const { open, secret } = splitBody(provider.extraBody)
  return {
    ...provider,
    apiKey: '',
    headers: isObject(provider.headers) ? Object.fromEntries(Object.entries(provider.headers).filter(([name]) => OPEN_HEADER.test(name))) : provider.headers,
    ...(Object.keys(secret).length ? { extraBody: Object.keys(open).length ? open : null } : {}),
  }
}
/** Whether withoutSecrets leaves anything of it out. @param {any} provider */
export const hasSecrets = provider => isObject(provider) && Boolean((typeof provider.apiKey === 'string' && provider.apiKey) || Object.keys(closedHeaders(provider.headers)).length || holdsSecret('', provider.extraBody))

/** Without the incoming keys, restore only this device's keys for the same origin. A 4.0.0 file can
 * include credentials even if its manifest says otherwise.
 * @param {Provider} incoming
 * @param {Provider | null | undefined} here
 */
export function withOwnSecrets(incoming, here, { snapshot = false } = {}) {
  if (!isObject(incoming)) return incoming
  const provider = snapshot ? keyless(incoming) : withoutSecrets(incoming)
  const origin = originOf(provider.baseURL)
  if (!isObject(here) || !origin || originOf(here.baseURL) !== origin) return provider
  const { secret } = splitBody(here.extraBody)
  return {
    ...provider,
    apiKey: here.apiKey ?? '',
    headers: { ...closedHeaders(here.headers), ...(isObject(provider.headers) ? provider.headers : {}) },
    ...(Object.keys(secret).length ? { extraBody: joinBody(secret, provider.extraBody ?? {}) } : {}),
  }
}

/**
 * The provider `here`, which has no key, with the key and what else withoutSecrets leaves out `provider` (from a file) has for the
 * same address; everything else stays as it is here. null when there is nothing to fill in. A key-carrying header of
 * its own is a key: the file's beside it would go out too (x-api-key with an Authorization), on someone else's account.
 * @param {Provider} here
 * @param {any} provider
 * @returns {Provider | null}
 */
export function withKeyOf(here, provider) {
  if (here.apiKeyEnv || hasSecrets(here) || !originOf(here.baseURL) || originOf(here.baseURL) !== originOf(provider?.baseURL)) return null
  if (!hasSecrets(provider)) return null
  const { secret } = splitBody(provider.extraBody)
  return normalizeProvider({
    ...here,
    apiKey: provider.apiKey,
    headers: { ...closedHeaders(provider.headers), ...here.headers },
    ...(Object.keys(secret).length ? { extraBody: joinBody(here.extraBody, secret) } : {}),
  }, here)
}

/**
 * Every provider with its key, to move them to another device (the Android
 * app). Providers on this machine's loopback stay behind: on the other
 * device 127.0.0.1 is the device itself. The default model goes along when
 * its provider does.
 * @param {Provider[]} providers
 * @param {string | null | undefined} defaultModel
 * @returns {{ archive: ProvidersArchive, skipped: string[] }} skipped: the names of those left behind
 */
export function exportProviders(providers, defaultModel) {
  /** @type {Provider[]} */
  const kept = []
  /** @type {Provider[]} */
  const skipped = []
  for (const provider of providers) {
    let local = false
    try {
      local = isLoopbackHost(new URL(provider.baseURL).hostname)
    } catch {
      // A malformed address is not this machine's; keep it.
    }
    ;(local ? skipped : kept).push(provider)
  }
  const model = isProviderRef(defaultModel) && kept.some(p => defaultModel.startsWith(`${p.id}/`)) ? defaultModel : ''
  return {
    archive: { format: PROVIDERS_FORMAT, version: 1, exportedAt: new Date().toISOString(), defaultModel: model, providers: kept },
    skipped: skipped.map(p => p.name),
  }
}

/**
 * An exportProviders archive with its keys locked: what is outside `sealed` is a file without keys, and that is what an
 * app older than 4.0.1, which does not know the field, reads it as.
 * @param {ProvidersArchive} archive
 * @param {string} passphrase
 * @returns {Promise<ProvidersArchive>}
 */
export async function lockArchive(archive, passphrase) {
  const names = { providers: archive.providers.filter(hasSecrets).map(p => p.name), files: [] }
  return { ...archive, providers: archive.providers.map(withoutSecrets), sealed: await seal({ files: { 'providers.json': archive } }, passphrase, names) }
}

/** The archive with its keys, when it has them locked and a passphrase came with it (throws as unseal does); else as it is. @param {any} archive @param {unknown} passphrase */
export async function openArchive(archive, passphrase) {
  if (!isObject(archive) || archive.sealed === undefined || !cleanPassphrase(passphrase)) return archive
  return (await unseal(archive.sealed, passphrase))?.files?.['providers.json']
}

/** An address's origin, '' for none. @param {unknown} url */
export const originOf = url => {
  try {
    // Without the spaces a paste may leave in it, as cleanBaseUrl saves it.
    return new URL(String(url ?? '').replace(/\s+/g, '')).origin
  } catch {
    return ''
  }
}

/**
 * Whether `input` moves a saved provider to another address (protocol, host or port) without a key typed for it: the
 * saved one was made for the old address, so it stays behind, and the player is told to enter it again. The same
 * address on another path keeps it.
 * @param {any} input
 * @param {Pick<Provider, 'apiKey' | 'baseURL'> | null | undefined} previous
 */
export function leavesKey(input, previous) {
  const typed = typeof input?.apiKey === 'string' && input.apiKey.trim()
  return Boolean(previous?.apiKey) && !typed && originOf(input?.baseURL) !== originOf(/** @type {Provider} */ (previous).baseURL)
}

/**
 * Merge an exportProviders archive into the saved list. The same id replaces
 * the saved provider (a key in the file wins, none keeps the saved one, unless
 * the file moves it to another address: `keyless`, so the key is never sent
 * where a shared file points); new ids are added under that id, so the
 * archive's default model still points at them. A provider that fails
 * validation is reported, not fatal. An archive whose keys are locked is read
 * without them (openArchive comes first when there is a passphrase): the keys
 * here stay, those in the headers too, as the file had to leave its own out.
 * @param {Provider[]} saved
 * @param {unknown} archive
 */
export function importProviders(saved, archive) {
  if (!isObject(archive) || archive.format !== PROVIDERS_FORMAT || !Array.isArray(archive.providers)) {
    throw httpError(400, msg`这不是酒馆导出的供应商文件`)
  }
  const list = [...saved]
  /** @type {string[]} */
  const added = []
  /** @type {string[]} */
  const updated = []
  /** @type {string[]} */
  const failed = []
  /** @type {string[]} */
  const keyless = []
  for (const item of archive.providers) {
    const input = archive.sealed ? withOwnSecrets(item, list.find(p => p.id === item?.id)) : item
    try {
      const index = list.findIndex(p => p.id === input?.id)
      if (index >= 0) {
        const previous = list[index]
        const moved = leavesKey(input, previous)
        list[index] = normalizeProvider(moved ? { ...input, clearKey: true } : input, previous)
        updated.push(list[index].name)
        if (moved) keyless.push(list[index].name)
      } else {
        const provider = normalizeProvider(input, null, new Set(list.map(p => p.id)))
        list.push(provider)
        added.push(provider.name)
      }
    } catch (error) {
      failed.push(msg`${String(input?.name ?? msg`未命名`)}：${/** @type {Error} */ (error).message}`)
    }
  }
  const defaultModel = isProviderRef(archive.defaultModel) && list.some(p => archive.defaultModel.startsWith(`${p.id}/`)) ? archive.defaultModel : ''
  return { list, added, updated, failed, keyless, defaultModel }
}

/**
 * Enough of a half-filled form to list the provider's models; the saved key fills a blank one, unless the form has
 * another address in it (leavesKey).
 * @param {unknown} input
 * @param {Provider | null} [previous]
 * @returns {ProviderTarget & Pick<Provider, 'id' | 'name' | 'api' | 'apiKey' | 'apiKeyEnv' | 'proxy' | 'headers' | 'models'>}
 */
export function draftProvider(input, previous = null) {
  if (!isObject(input)) throw httpError(400, '供应商配置必须是对象')
  const api = String(input.api ?? previous?.api ?? '')
  if (!APIS[api]) throw httpError(400, '不支持的接口类型')
  const apiKeyEnv = String(input.apiKeyEnv ?? '').trim()
  const moved = input.baseURL != null && leavesKey(input, previous)
  const apiKey = cleanKey(input.apiKey) || (moved ? '' : previous?.apiKey) || ''
  return {
    id: previous?.id ?? 'draft',
    name: String(input.name ?? '').trim() || previous?.name || '供应商',
    api,
    baseURL: withProject(cleanBaseUrl(input.baseURL ?? previous?.baseURL), apiKey),
    apiKey,
    apiKeyEnv: ENV_NAME.test(apiKeyEnv) ? apiKeyEnv : '',
    proxy: input.proxy === 'direct' ? 'direct' : 'global',
    headers: cleanHeaders(input.headers),
    // Agent Platform with an API key checks the connection with the first one.
    models: cleanModels(input.models ?? previous?.models),
  }
}

/** A service account's address (…@<project>.iam.gserviceaccount.com) is no secret; gcloud's login names nobody. @param {string} apiKey */
function keyHint(apiKey) {
  const cred = googleCredential(apiKey)
  if (cred?.kind === 'service_account') return cred.email
  if (cred) return msg`gcloud 登录凭据`
  return `…${apiKey.slice(-4)}`
}

/**
 * What the browser may see: no key, only whether one is set.
 * @template {ProviderTarget & Pick<Provider, 'apiKey'>} Kept
 * @param {Kept} provider
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {Omit<Kept, 'apiKey'> & Pick<PublicProvider, 'hasKey' | 'keyHint' | 'envKeySet'>}
 */
export function publicProvider(provider, env = process.env) {
  const { apiKey, ...rest } = provider
  return {
    ...rest,
    hasKey: Boolean(apiKey),
    keyHint: apiKey ? keyHint(apiKey) : '',
    envKeySet: Boolean(provider.apiKeyEnv && env[provider.apiKeyEnv]),
  }
}

/** The provider and model a reference points at; throws when the provider is gone. @param {string} ref @param {Provider[]} providers */
export function resolveRef(ref, providers) {
  const cut = ref.indexOf('/')
  const providerId = ref.slice(0, cut)
  const modelId = ref.slice(cut + 1)
  const provider = providers.find(p => p.id === providerId)
  // One of the app's own that is not there now says why (ChatGPT 会员 signed out): it was not deleted.
  if (!provider) throw ADDED_APIS.get(providerId)?.missing?.() ?? httpError(400, isPlanRef(ref) ? msg`这个对话选的是电脑上登录的 ChatGPT 会员，这里不能用，换一个模型再试` : msg`供应商「${providerId}」已经删除，换一个模型再试`)
  // Sync may have brought in a saved provider with the same id since the add-on started.
  const addon = ADDED_APIS.get(providerId)?.addonName?.()
  if (addon && (!provider.local || provider.api !== providerId)) throw httpError(400, msg`附加包「${addon}」和供应商「${provider.name}」用了同一个编号「${providerId}」，请在「模型供应商」里给供应商换个名字重新添加，再删除原来的供应商`)
  return { provider, modelId, ref }
}

/** Selector entries for every configured model. @param {Provider[]} providers @param {ModelTraits} [traits] */
export function providerChoices(providers, traits = {}) {
  return providers.flatMap(provider =>
    provider.models.map(model => ({
      id: providerRef(provider.id, model.id),
      label: model.label || model.id,
      group: provider.name,
      provider: provider.id,
      listed: true,
      search: webSearchKind(provider, model.id),
      ...(provider.api === CHATGPT_PLAN ? { plan: true } : {}),
      // One of this install's own that writes stories and nothing else (story-session.mjs), and what it says of itself.
      ...(provider.storyOnly ? { storyOnly: true, note: provider.note ?? '', noteMore: provider.noteMore ?? '' } : {}),
      // 聊天发图: whether it can look at pictures, where that is known.
      ...(seesPictures(provider, model.id, traits) === null ? {} : { pictures: seesPictures(provider, model.id, traits) }),
      // What its 思考 follows by default, for the chat's own pick (顶栏): the provider set to 关闭; a Claude model
      // on the Anthropic API going by 设置's 思考; one that thinks whatever it is told.
      ...(provider.thinking === 'off' && (provider.api === 'google-generative' || Object.keys(thinkingOff(provider, model.id)).length) ? { thinkingOff: true } : {}),
      ...thinkingKind(provider, model.id),
    })),
  )
}

/**
 * How a model's 思考 goes, for the chat's own pick: a Claude model behind the Anthropic API follows 设置's 思考
 * (`claude`), some think whatever they are told (`alwaysThinks`: Opus 5.5, Fable 5.1, Gemini 3 and 2.5 Pro on
 * Gemini's own API), and one takes none of it (`noThinking`: Haiku 4.5, thinking by budget). Nothing for the rest.
 * @param {Pick<Provider, 'api'>} provider
 * @param {string} modelId
 * @returns {{ claude?: true, alwaysThinks?: true, noThinking?: true }}
 */
function thinkingKind(provider, modelId) {
  if (provider.api === 'google-generative') return /gemini/i.test(modelId) && !geminiStops(modelId) ? { alwaysThinks: true } : {}
  if (provider.api !== 'anthropic-messages') return {}
  const info = claudeInfo(modelId)
  if (!info) return {}
  if (info.thinking === 'budget') return { claude: true, noThinking: true }
  return { claude: true, ...(info.thinking === 'always' ? { alwaysThinks: true } : {}) }
}

/**
 * 联网: the web search a provider runs itself, as SillyTavern's 「Enable web search」 turns it on.
 * 'openrouter': OpenRouter's web plugin (the `:online` variant of the model, on any interface);
 * 'anthropic': Anthropic's web_search tool, for Claude models; 'openai': the Responses API's
 * web_search tool; 'google': Google Search on Gemini's own API. null: none we know of (plain Chat
 * Completions has no common field for it).
 * @param {ProviderTarget} provider
 * @param {string} [modelId]
 * @returns {'openrouter' | 'anthropic' | 'openai' | 'google' | null}
 */
export function webSearchKind(provider, modelId = '') {
  let host = ''
  try {
    host = new URL(provider.baseURL).hostname
  } catch {
    return null
  }
  if (/(^|\.)openrouter\.ai$/i.test(host)) return 'openrouter'
  if (provider.api === 'anthropic-messages') return /claude/i.test(String(modelId)) ? 'anthropic' : null
  if (provider.api === 'openai-responses') return 'openai'
  if (provider.api === 'google-generative') return 'google'
  return null
}

/** Readable name for a reference, e.g. "DeepSeek · deepseek-chat". @param {unknown} ref @param {Provider[]} providers @returns {string | null} null: a subscription model's */
export function refLabel(ref, providers) {
  if (!isProviderRef(ref)) return null
  const cut = ref.indexOf('/')
  const provider = providers.find(p => p.id === ref.slice(0, cut))
  const modelId = ref.slice(cut + 1)
  const model = provider?.models.find(m => m.id === modelId)
  return provider ? `${provider.name} · ${model?.label || modelId}` : ref
}

// ─── HTTP ───────────────────────────────────────────────────────────────

/** @param {ProviderTarget} provider @param {NodeJS.ProcessEnv} [env] */
function apiKeyOf(provider, env = process.env) {
  return provider.apiKey || (provider.apiKeyEnv ? String(env[provider.apiKeyEnv] ?? '').trim() : '')
}

/** @param {string} hostname */
function isLoopbackHost(hostname) {
  return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]' || hostname === '::1'
}

/** This machine or the local network: private and link-local addresses, *.local, a name with no dot. @param {string} hostname */
function isLocalNetworkHost(hostname) {
  const host = String(hostname).toLowerCase().replace(/^\[|\]$/g, '')
  if (isLoopbackHost(host) || host.endsWith('.local') || (!host.includes('.') && !host.includes(':'))) return true
  const v4 = /^(\d+)\.(\d+)\.\d+\.\d+$/.exec(host)
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])]
    return a === 10 || a === 127 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254)
  }
  // IPv6: unique local (fc00::/7) and link-local (fe80::/10).
  return /^f[cd][0-9a-f]{2}:/.test(host) || /^fe[89ab][0-9a-f]:/.test(host)
}

/**
 * Whether a service may stop a reply early when it is sent no output cap: Chat Completions out on the net. Anthropic's gets
 * one anyway (complete); Gemini, Responses and model servers at home go on to what the model can write. Not with a cap in
 * 额外请求参数, which is the player's own.
 * @param {Provider} provider
 */
export const wantsCap = provider => provider.api === 'openai-completions' && !provider.local &&
  !isLocalNetworkHost(new URL(provider.baseURL).hostname) &&
  provider.extraBody?.max_tokens === undefined && provider.extraBody?.max_completion_tokens === undefined

/** @type {Map<string, http.Agent>} */
const agents = new Map()

/** Node's own proxy support (http.Agent `proxyEnv`), scoped to these requests (and the updater's) only. @param {URL} url @param {string | null | undefined} proxy */
export function agentFor(url, proxy) {
  if (!proxy || isLoopbackHost(url.hostname)) return undefined
  const key = `${url.protocol}${proxy}`
  if (!agents.has(key)) {
    const Agent = url.protocol === 'https:' ? https.Agent : http.Agent
    agents.set(key, new Agent(/** @type {http.AgentOptions} */ ({ keepAlive: true, proxyEnv: { HTTP_PROXY: proxy, HTTPS_PROXY: proxy, NO_PROXY } })))
  }
  return agents.get(key)
}

/** @param {string} base @param {string} suffix */
function joinUrl(base, suffix) {
  return `${base.replace(/\/+$/, '')}${suffix}`
}

/** Anthropic's base URL is usually given without `/v1`; accept both. @param {string} base @param {string} suffix */
function anthropicUrl(base, suffix) {
  return /\/v1$/.test(base) ? joinUrl(base, suffix) : joinUrl(base, `/v1${suffix}`)
}

/**
 * One request, its answer read whole whatever its status: { status, text }. `body` is sent as it is.
 * @param {string} url
 * @param {Sending & { method?: string, headers?: Record<string, any>, body?: string }} [options]
 */
export async function fetchText(url, { method = 'GET', headers = {}, body, signal, proxy = null } = {}) {
  const payload = body === undefined ? undefined : Buffer.from(body, 'utf8')
  const res = await send(url, { method, headers: { ...headers, ...(payload ? { 'content-length': payload.length } : {}) }, rawBody: payload, signal, proxy })
  return { status: res.statusCode, text: await readText(res, 4 * 1024 * 1024) }
}

/** Trade a signed JWT for a token at Google's address (google-auth.mjs), through the provider's proxy. @param {string} url @param {string} form @param {Sending} [options] */
const postForm = (url, form, { proxy = null, signal } = {}) => fetchText(url, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: form, signal, proxy })

/** What goes after `Bearer`: the key, or for a Google JSON credential (Agent Platform) an access token made from it. @param {ProviderTarget} provider @param {Sending} [options] @returns {Promise<string>} */
async function bearerOf(provider, { proxy = null, signal } = {}) {
  const key = apiKeyOf(provider)
  return googleCredential(key) ? accessToken(key, postForm, { proxy: provider.proxy === 'direct' ? null : proxy, signal }) : key
}

/** @param {ProviderTarget} provider @param {Record<string, any>} [extra] @param {Sending} [options] @returns {Promise<Record<string, any>>} */
async function headersFor(provider, extra = {}, options = {}) {
  const key = await bearerOf(provider, options)
  /** @type {Record<string, any>} */
  const headers = { 'user-agent': 'agent-tavern/0.2.0', ...extra }
  if (provider.api === 'anthropic-messages') {
    headers['anthropic-version'] = ANTHROPIC_VERSION
    if (key) headers['x-api-key'] = key
  } else if (key && (agentPlatformKey(provider) || (provider.api === 'google-generative' && !googleCredential(apiKeyOf(provider))))) {
    headers['x-goog-api-key'] = key
  } else if (key) {
    headers.authorization = `Bearer ${key}`
  }
  return { ...headers, ...provider.headers }
}

/**
 * Agent Platform (Vertex AI) with an API key rather than a JSON credential: its OpenAI-compatible
 * address takes the key in Google's own header and turns it away after `Bearer`.
 * @param {ProviderTarget} provider
 */
const agentPlatformKey = provider => isVertex(provider) && Boolean(apiKeyOf(provider)) && !googleCredential(apiKeyOf(provider))

/**
 * One request; resolves with the response once headers arrive.
 * @param {string} target
 * @param {object} options
 * @param {string} [options.method]
 * @param {Record<string, any>} [options.headers]
 * @param {unknown} [options.body] - sent as JSON
 * @param {Buffer} [options.rawBody] - sent as it is, in its place
 * @param {AbortSignal} [options.signal]
 * @param {string | null} [options.proxy]
 * @param {number} [options.timeout]
 * @returns {Promise<Answer>}
 */
function send(target, { method = 'GET', headers, body, rawBody, signal, proxy, timeout = TIMEOUT_MS }) {
  const url = new URL(target)
  const lib = url.protocol === 'https:' ? https : http
  if (rawBody) return sendPayload(lib, url, { method, headers, payload: rawBody, signal, proxy, timeout })
  const payload = body === undefined ? undefined : Buffer.from(JSON.stringify(body), 'utf8')
  return sendPayload(lib, url, {
    method,
    headers: { ...headers, ...(payload ? { 'content-type': 'application/json', 'content-length': payload.length } : {}) },
    payload,
    signal,
    proxy,
    timeout,
  })
}

/**
 * `timeout`: how long the socket may stay quiet, in milliseconds (a provider's own 超时, timeoutOf).
 * @param {typeof http | typeof https} lib
 * @param {URL} url
 * @param {{ method: string, headers?: Record<string, any>, payload?: Buffer, signal?: AbortSignal, proxy?: string | null, timeout?: number }} options
 * @returns {Promise<Answer>}
 */
function sendPayload(lib, url, { method, headers, payload, signal, proxy, timeout = TIMEOUT_MS }) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(abortError(signal))
    const req = lib.request(url, {
      method,
      agent: agentFor(url, proxy),
      headers,
      timeout,
    })
    // Whether the provider itself was reached: TLS with it done (through a proxy's tunnel too), or a plain
    // connection made without a proxy. A time running out after that is the provider not answering.
    let reached = false
    req.on('socket', socket => {
      if (url.protocol !== 'https:' && proxy) return
      if (!socket.connecting) reached = true
      else socket.once(url.protocol === 'https:' ? 'secureConnect' : 'connect', () => { reached = true })
    })
    const onAbort = () => req.destroy(Object.assign(abortError(signal), { reached }))
    /** @type {Answer | null} */
    let response = null
    signal?.addEventListener('abort', onAbort, { once: true })
    req.on('response', (/** @type {Answer} */ res) => {
      reached = true
      response = res
      res.on('close', () => signal?.removeEventListener('abort', onAbort))
      resolve(res)
    })
    req.on('timeout', () => {
      // `gaveUp`: this app ended it, after its 超时 of silence. An answer under way ends with that, not with the "aborted"
      // Node makes of any connection gone.
      const error = Object.assign(new Error(msg`请求超时`), { code: 'ETIMEDOUT', reached, gaveUp: timeout })
      response?.destroy(error)
      req.destroy(error)
    })
    req.on('error', error => {
      signal?.removeEventListener('abort', onAbort)
      reject(error)
    })
    req.end(payload)
  })
}

/** A stopped request; one stopped by its time running out (AbortSignal.timeout) says so, like a socket timeout. @param {AbortSignal | undefined} [signal] @returns {ProviderFailure} */
export function abortError(signal) {
  const timedOut = signal?.reason?.name === 'TimeoutError'
  const error = /** @type {ProviderFailure} */ (new Error(timedOut ? msg`请求超时` : 'aborted'))
  error.name = 'AbortError'
  if (timedOut) error.code = 'ETIMEDOUT'
  return error
}

/** Throws what an answer other than 2xx says, as a ProviderFailure. @param {Answer} res */
async function failIfBad(res) {
  if (res.statusCode >= 200 && res.statusCode < 300) return
  // Read already when it was looked at for a retry (a busy Vertex AI).
  const text = res.bodyText ?? (await readText(res))
  const message = errorMessage(text).slice(0, 300)
  const error = /** @type {ProviderFailure} */ (new Error(`${res.statusCode} ${message || res.statusMessage || ''}`.trim()))
  error.providerStatus = res.statusCode
  if (res.busyRetried) error.hint = msg`（已经自动重试了 ${res.busyRetried} 次：这个模型这会儿比较挤，过一会再试，或者先换个模型。）`
  // All of it, for a caller that reads more than the message (ComfyUI's node_errors).
  error.body = text
  throw error
}

/** @type {Effort[]} */
const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max']

/** 思考 a chat can pick for its own replies (the top bar beside its model): none, or thinking at an effort. @type {('off' | Effort)[]} */
export const CHAT_THINKING = ['off', ...EFFORTS]

/**
 * A chat's own 思考 over the provider's and the settings'. '' (or anything else) follows them: the provider's 思考: 关闭,
 * else 设置 → 模型's 思考 and 努力程度. 'off' asks for no thinking the way 思考: 关闭 does (Claude through its 思考 field,
 * with the settings' effort). An effort thinks at it, on a provider set to 关闭 too. The provider's 额外请求参数 still
 * come last (requestBody). Neither the provider nor the settings change. → { provider, reasoning } for complete().
 * @template {Pick<Provider, 'thinking'>} Used
 * @param {Used} provider
 * @param {Reasoning} [settings]
 * @param {string} [choice]
 * @returns {{ provider: Used, reasoning: Reasoning }}
 */
export function chatReasoning(provider, { thinking, effort } = {}, choice = '') {
  if (choice === 'off') return { provider: { ...provider, thinking: 'off' }, reasoning: { thinking: 'off', effort } }
  if (EFFORTS.includes(/** @type {Effort} */ (choice))) return { provider: { ...provider, thinking: '' }, reasoning: { thinking: 'adaptive', effort: /** @type {Effort} */ (choice) } }
  return { provider, reasoning: { thinking, effort } }
}

/**
 * A single memory extraction is not an ordinary story request. Dispatch only the switches
 * a protocol or configured endpoint already understands. Keep unrelated provider parameters;
 * never save these choices or apply them to a later story turn.
 * @param {Provider} provider
 * @param {string} modelId
 * @param {Reasoning | undefined} settings
 * @param {string | undefined} choice - the chat's own 思考 (chatReasoning), for 'inherit'
 * @param {'inherit' | 'on' | 'off'} mode
 * @returns {{ provider: Provider, reasoning: Reasoning | null }}
 */
export function memoryReasoning(provider, modelId, settings, choice, mode) {
  if (mode === 'inherit') return chatReasoning(provider, settings, choice)
  const on = mode === 'on'
  /** @type {Record<string, any>} */
  const extra = { ...provider.extraBody }
  /** @type {Provider} */
  const next = { ...provider, extraBody: extra, thinking: '' }
  const effort = EFFORTS.includes(/** @type {Effort} */ (settings?.effort)) ? /** @type {Reasoning} */ (settings).effort : 'medium'
  /** @type {Reasoning | null} */
  let reasoning = null
  if (provider.api === 'anthropic-messages') {
    const info = claudeInfo(modelId)
    if (info && info.thinking !== 'budget') {
      delete extra.thinking
      reasoning = { thinking: on ? 'adaptive' : 'off', effort }
    } else if (!on && (info || extra.thinking)) {
      extra.thinking = { type: 'disabled' }
    }
  } else if (provider.api === 'google-generative' || provider.api === CHATGPT_PLAN) {
    next.thinking = on ? '' : 'off'
    if (extra.generationConfig?.thinkingConfig) {
      extra.generationConfig = { ...extra.generationConfig }
      delete extra.generationConfig.thinkingConfig
    }
    if (on) reasoning = { thinking: 'adaptive', effort }
  } else if (provider.api === 'openai-responses') {
    extra.reasoning = { ...extra.reasoning, effort: on ? effort : 'none' }
  } else if (provider.api === 'openai-completions') {
    const { hostname, port } = new URL(provider.baseURL)
    const vendor = /(^|\.)(?:qianfan\.baidubce\.com|deepseek\.com|volces\.com|bigmodel\.cn|moonshot\.cn)$/i.test(hostname)
    if (vendor || ['enabled', 'disabled'].includes(extra.thinking?.type)) {
      extra.thinking = { type: on ? 'enabled' : 'disabled' }
      delete extra.reasoning_effort
    } else if (/(^|\.)aliyuncs\.com$/i.test(hostname) || typeof extra.enable_thinking === 'boolean') {
      extra.enable_thinking = on
    } else if (port === '11434' || typeof extra.think === 'boolean') {
      extra.think = on
      if (!on) extra.reasoning_effort = 'none'
      else delete extra.reasoning_effort
    } else if (typeof extra.chat_template_kwargs?.enable_thinking === 'boolean') {
      extra.chat_template_kwargs = { ...extra.chat_template_kwargs, enable_thinking: on }
    } else if (isGoogle(provider) || extra.reasoning_effort !== undefined) {
      extra.reasoning_effort = on ? effort : 'none'
    }
  }
  return { provider: next, reasoning }
}

// Provider extra fields are applied last by the protocol writers. Resolve their output caps
// here as well so they cannot silently undo a lower request cap or the model's known limit.
/** @param {Provider} provider @param {string} modelId @param {number} requested */
export function boundHelperOutput(provider, modelId, requested) {
  /** @type {Record<string, any>} */
  const extra = { ...provider.extraBody }
  const keys = provider.api === 'openai-completions' ? ['max_tokens', 'max_completion_tokens']
    : provider.api === 'openai-responses' ? ['max_output_tokens'] : ['max_tokens']
  const config = provider.api === 'google-generative' ? extra.generationConfig : null
  const configured = [provider.maxTokens, config?.maxOutputTokens, ...keys.map(k => extra[k])].map(Number).filter(n => Number.isInteger(n) && n > 0)
  const maxTokens = Math.min(requested, OUTPUT_LIMITS.get(provider.baseURL + '|' + modelId) ?? Infinity, ...configured)
  for (const key of keys) delete extra[key]
  if (config?.maxOutputTokens !== undefined) {
    extra.generationConfig = { ...config }
    delete extra.generationConfig.maxOutputTokens
  }
  return { provider: { ...provider, extraBody: extra }, maxTokens, configured: configured.length > 0 }
}

/** The catalog entry behind a relay's id: "anthropic/claude-opus-5.5", "claude-opus-4-6-20260201". @param {unknown} modelId */
function claudeInfo(modelId) {
  const id = /** @type {string} */ (String(modelId).split('/').pop()).replace(/[:[].*$/, '').replace(/(\d)\.(\d)/g, '$1-$2')
  return modelInfo(id)
}

/**
 * The 思考 / 努力程度 settings in a protocol's own fields. Anthropic: only for
 * Claude models the catalog knows, within each one's rules (Opus 5.5 / Fable
 * 5.1 always think; Sonnet 5.5 turns thinking off with `between_tools`;
 * thinking off allows at most `high`). OpenAI: the effort only, `max` as
 * `xhigh`. {} when there is nothing to send.
 * @param {string} api
 * @param {string} modelId
 * @param {Reasoning} [settings]
 * @returns {Record<string, any>}
 */
export function reasoningFields(api, modelId, { thinking, effort } = {}) {
  if (api === 'anthropic-messages') {
    const info = claudeInfo(modelId)
    if (!info || info.thinking === 'budget') return {}
    let level = info.effort.includes(/** @type {Effort} */ (effort)) ? effort : null
    /** @type {Record<string, any>} */
    const fields = {}
    if (thinking === 'adaptive' || info.thinking === 'always') {
      fields.thinking = { type: 'adaptive' }
    } else {
      if (level === 'xhigh' || level === 'max') level = 'high'
      fields.thinking = { type: info.id === 'claude-sonnet-5-5' ? 'between_tools' : 'disabled' }
    }
    if (level) fields.output_config = { effort: level }
    return fields
  }
  const level = effort === 'max' ? 'xhigh' : EFFORTS.includes(/** @type {Effort} */ (effort)) ? effort : null
  if (!level) return {}
  return api === 'openai-responses' ? { reasoning: { effort: level } } : { reasoning_effort: level }
}

/**
 * How a provider is told not to think, for a provider set to 思考: 关闭. There is no common field: each service has
 * its own, and the servers people run themselves (llama.cpp, vLLM, SGLang) take it through the model's chat template,
 * Ollama by its own words. {} where nothing is known: Claude goes by the 思考 setting.
 * @param {ProviderTarget} provider
 * @param {string} modelId
 * @returns {Record<string, any>}
 */
export function thinkingOff(provider, modelId) {
  if (provider.thinking !== 'off') return {}
  if (provider.api === 'anthropic-messages') return claudeInfo(modelId) ? {} : { thinking: { type: 'disabled' } }
  if (provider.api === 'openai-responses') return { reasoning: { effort: 'none' } }
  if (provider.api !== 'openai-completions') return {}
  if (isGoogle(provider)) return { reasoning_effort: 'none' }
  const { hostname, port } = new URL(provider.baseURL)
  if (/(^|\.)(deepseek\.com|volces\.com|bigmodel\.cn|moonshot\.cn)$/i.test(hostname)) return { thinking: { type: 'disabled' } }
  if (/(^|\.)aliyuncs\.com$/i.test(hostname)) return { enable_thinking: false }
  if (port === '11434') return { think: false, reasoning_effort: 'none' }
  return { chat_template_kwargs: { enable_thinking: false } }
}

/**
 * 显示思考过程 where the API gives the thinking only when asked, over the reasoning fields: a summary
 * on OpenAI's Responses API, Gemini's thoughts on its OpenAI-compatible API. Gemini takes no
 * reasoning_effort beside its thinking_config, so the effort goes in as its thinking_level, or not at
 * all (`mode` 'nolevel', for a model that refused the level). null when there is nothing to ask.
 * @param {Provider} provider
 * @param {Record<string, any>} fields
 * @param {Reasoning['effort']} effort
 * @param {string} mode
 * @returns {Record<string, any> | null}
 */
function thoughtFields(provider, fields, effort, mode) {
  if (provider.api === 'openai-responses') return { ...fields, reasoning: { ...fields.reasoning, summary: 'auto' } }
  if (provider.api !== 'openai-completions' || !isGoogle(provider)) return null
  const { reasoning_effort: _, ...rest } = fields
  const level = mode !== 'nolevel' && GEMINI_LEVELS[effort]
  return { ...rest, extra_body: { google: { thinking_config: { include_thoughts: true, ...(level ? { thinking_level: level } : {}) } } } }
}

// Provider + model pairs that refused what 显示思考过程 asks for: 'nolevel' (a Gemini without thinking_level)
// or 'off' (asked for nothing more from then on). Gemini's own API names the fields in camel case (thinkingLevel).
/** @type {Map<string, 'nolevel' | 'off'>} */
const THOUGHTS = new Map()
const THOUGHTS_REFUSED = /summar|thinking_?config|thinking_?level|include_?thoughts|extra_body|thought/i

// Provider + model pairs that refused the reasoning fields once, with the fields they refused: sent without those from
// then on. Per fields, since a chat's own 思考 sends others: one chat's refused 关 or max takes nothing from the rest.
/** @type {Set<string>} */
const NO_REASONING = new Set()
const REASONING_REFUSED = /thinking|effort|reasoning|chat_template|output_config|extra inputs|unknown (field|param)|unrecognized|not (supported|permitted|allowed)|unsupported/i

// Gemini's own API takes the safety thresholds its OpenAI-compatible address cannot: every filter OFF, as SillyTavern
// sends them (was BLOCK_NONE). Newer models default to off already; said anyway, not left to a default that may
// change. Agent Platform has more of them (its jailbreak filter, the image ones), named off too. Its server-side
// check, PROHIBITED_CONTENT, still runs whatever these say (2026-12-06: as loose as a request can make it).
/** @param {string[]} categories */
const offFilters = categories => Object.freeze(categories.map(category => Object.freeze({ category, threshold: 'OFF' })))
const GEMINI_SAFETY = offFilters(['HARM_CATEGORY_HARASSMENT', 'HARM_CATEGORY_HATE_SPEECH', 'HARM_CATEGORY_SEXUALLY_EXPLICIT', 'HARM_CATEGORY_DANGEROUS_CONTENT', 'HARM_CATEGORY_CIVIC_INTEGRITY'])
const AGENT_PLATFORM_SAFETY = Object.freeze([
  ...GEMINI_SAFETY,
  ...offFilters(['HARM_CATEGORY_IMAGE_HATE', 'HARM_CATEGORY_IMAGE_DANGEROUS_CONTENT', 'HARM_CATEGORY_IMAGE_HARASSMENT', 'HARM_CATEGORY_IMAGE_SEXUALLY_EXPLICIT', 'HARM_CATEGORY_JAILBREAK']),
])
// OpenRouter passes the same to Gemini models (`safety_settings`), as SillyTavern sends them there.
/** @param {ProviderTarget} provider */
const onOpenRouter = provider => {
  try {
    return /(^|\.)openrouter\.ai$/i.test(new URL(provider.baseURL).hostname)
  } catch {
    return false
  }
}
/** The safety settings a generateContent request to `provider` sends (chat, and Gemini's own image models). @param {ProviderTarget | null | undefined} provider */
export const geminiSafety = provider => (isVertex(provider) ? AGENT_PLATFORM_SAFETY : GEMINI_SAFETY)

// The API types a model's own tool calling goes through here (直连对话's tools); elsewhere the calls are text (tools/calls.mjs).
const TOOL_APIS = new Set(['openai-completions', 'anthropic-messages', 'google-generative'])
// Provider + model pairs that refused tools: asked without from then on.
/** @type {Set<string>} */
const NO_TOOLS = new Set()
const TOOLS_REFUSED = /\btools?\b|tool[_ -]?(?:use|call|choice)|function[_ -]?call/i
// Pairs that want their thinking back with every reply once there are tools (DeepSeek), an empty one where there is none.
/** @type {Set<string>} */
const THOUGHT_BACK = new Set()

/** Whether tools can be asked for the model's own way. @param {Provider | null | undefined} provider @param {string} modelId */
export const nativeTools = (provider, modelId) => TOOL_APIS.has(/** @type {string} */ (provider?.api)) && !NO_TOOLS.has(`${/** @type {Provider} */ (provider).id}/${modelId}`)

/**
 * A request in its protocol's own form.
 * @param {Provider} provider
 * @param {string} modelId
 * @param {ModelRequest} request
 * @param {{ ttl?: Provider['cacheTtl'], withReasoning?: boolean, thoughts?: string | null, completionTokens?: boolean }} [options] - `thoughts`: 显示思考过程 is on,
 *   and how it is asked for ('full', 'nolevel')
 */
function requestBody(provider, modelId, { system, messages, maxTokens: cap, reasoning, webSearch, tools, toolChoice }, { ttl = provider.cacheTtl, withReasoning = true, thoughts = null, completionTokens = false } = {}) {
  // A request may cap its own output (short helper calls); otherwise the provider's setting.
  const maxTokens = cap || provider.maxTokens
  // 联网: OpenRouter searches for the `:online` variant; Anthropic and Responses get the search tool.
  const search = webSearch ? webSearchKind(provider, modelId) : null
  if (search === 'openrouter' && !/:online$/.test(modelId)) modelId = `${modelId}:online`
  // 传输方式 off: the whole answer in one piece (Gemini's native type asks by address instead, PROTOCOL).
  const stream = streams(provider)
  if (provider.api === 'google-generative') {
    // 思考: 关闭 (the provider's, or a chat's own 关) in Gemini's words, and no effort beside it.
    const off = withReasoning && provider.thinking === 'off'
    const effort = withReasoning && !off && GEMINI_LEVELS[reasoning?.effort] ? /** @type {Reasoning} */ (reasoning).effort : null
    return geminiBody(provider, modelId, { system, messages, maxTokens, effort, off, thoughts: withReasoning ? thoughts : null, search, safetySettings: geminiSafety(provider), tools, toolChoice })
  }
  // 思考: 关闭 on the provider takes the place of the thinking settings, the effort too: no thinking, nothing to weigh.
  const off = withReasoning ? thinkingOff(provider, modelId) : {}
  const stopped = Object.keys(off).length > 0
  const fields = stopped ? off : withReasoning && reasoning ? reasoningFields(provider.api, modelId, reasoning) : {}
  const common = {
    ...(provider.temperature !== null && provider.temperature !== undefined ? { temperature: provider.temperature } : {}),
    ...(provider.topP != null ? { top_p: provider.topP } : {}),
    // The Messages and Responses APIs have no penalties, and refuse a request that names them.
    ...(provider.api === 'openai-completions' && provider.frequencyPenalty != null ? { frequency_penalty: provider.frequencyPenalty } : {}),
    ...(provider.api === 'openai-completions' && provider.presencePenalty != null ? { presence_penalty: provider.presencePenalty } : {}),
    // The app's thinking settings (and the thinking asked for, `thoughts`); the provider's own extra parameters below win over them.
    ...((thoughts && withReasoning && reasoning && !stopped ? thoughtFields(provider, fields, reasoning.effort, thoughts) : null) ?? fields),
  }
  const options = { system, messages, maxTokens, stream, search, common }
  if (provider.api === 'anthropic-messages') return messagesBody(provider, modelId, { ...options, ttl, tools, toolChoice })
  if (provider.api === 'openai-responses') return responsesBody(provider, modelId, options)
  const pair = `${provider.id}/${modelId}`
  return completionsBody(provider, modelId, {
    ...options, tools, toolChoice, pair, thoughtBack: THOUGHT_BACK.has(pair), completionTokens,
    vertexSafety: isVertex(provider) ? AGENT_PLATFORM_SAFETY : null,
    routerSafety: onOpenRouter(provider) && /gemini/i.test(modelId) ? GEMINI_SAFETY : null,
  })
}

/**
 * @type {Record<string, {
 *   path: (provider: Provider, modelId: string) => string,
 *   read: (provider: Provider, request: ModelRequest, res: Answer) => Promise<any>,
 * }>} by ProviderApi; what `read` gives is a ModelResult but for `truncated` and `cap`
 */
const PROTOCOL = {
  'openai-completions': { path: provider => joinUrl(provider.baseURL, '/chat/completions'), read: openaiCompletions },
  'openai-responses': { path: provider => joinUrl(provider.baseURL, '/responses'), read: openaiResponses },
  'anthropic-messages': { path: provider => anthropicUrl(provider.baseURL, '/messages'), read: anthropicMessages },
  // The model is in the address; a Base URL written for the OpenAI-compatible address (…/v1beta/openai) works as well.
  // 传输方式 off: generateContent, the whole answer as one object (geminiGenerate reads that too).
  'google-generative': {
    path: (provider, modelId) => {
      const model = `/models/${encodeURIComponent(geminiModel(modelId))}`
      return streams(provider) ? `${joinUrl(googleBase(provider), `${model}:streamGenerateContent`)}?alt=sse` : joinUrl(googleBase(provider), `${model}:generateContent`)
    },
    read: geminiGenerate,
  },
}

// Model backends the app adds beside the API types above, by their `api`: fn(provider, modelId, request, { proxy, singleAttempt })
// → the same result complete() gives. `pictures`: it can be sent pictures (seesPictures asks as for any provider). `missing`: () →
// the error for a chat set to a model of a provider named as the api, while that provider is not there (resolveRef).
// One whose provider is `storyOnly` keeps the conversation itself: request.story is { chat (its id), from (the place of the
// reply before this turn, as it was given: result.session; null: none to go on from), at (which of `messages` is the turn's
// first), throwaway? (nothing goes on from this one), words (the 屏蔽词 as they are) }, and a request without it is not a chat's.
/** @typedef {(provider: Provider, modelId: string, request: ModelRequest, options: { proxy?: string | null, singleAttempt?: boolean }) => Promise<any>} AddedApi */
/** @type {Map<string, { fn: AddedApi, pictures: boolean, missing: (() => Error | undefined) | null, addonName?: () => string | undefined }>} */
const ADDED_APIS = new Map()
/** @param {string} api @param {AddedApi} fn @param {{ pictures?: boolean, missing?: (() => Error | undefined) | null, addonName?: () => string | undefined }} [options] */
export function addApi(api, fn, { pictures = false, missing = null, addonName } = {}) {
  ADDED_APIS.set(api, { fn, pictures, missing, addonName })
}

/** Whether replies come as a stream (传输方式, the provider's `stream`; on unless turned off). @param {{ stream?: boolean } | null | undefined} provider */
export const streams = provider => provider?.stream !== false

/**
 * 聊天发图: whether a model can look at pictures: true, false, or null where nobody has said (then it is tried).
 * The player's own word for it first, then a refusal seen before, then what the provider's model list says.
 * @param {Pick<Provider, 'id' | 'api' | 'models'> | null | undefined} provider
 * @param {string} modelId
 * @param {ModelTraits} [traits] - store.getModelTraits(): { 'provider/model': { refused?, listed? } }
 * @returns {boolean | null}
 */
export function seesPictures(provider, modelId, traits = {}) {
  // A backend the app adds is given text only, unless it said it takes pictures.
  if (ADDED_APIS.get(/** @type {string} */ (provider?.api))?.pictures === false) return false
  const own = provider?.models?.find(model => model.id === modelId)?.pictures
  if (typeof own === 'boolean') return own
  const known = traits[`${provider?.id}/${modelId}`]
  if (known?.refused) return false
  return typeof known?.listed === 'boolean' ? known.listed : null
}

// How services say a model takes no pictures at all. Not one that is too large, of a format they do not read, or kept
// back by a content check: those are about the picture, and the model would be marked wrongly for good.
const ABOUT_THE_PICTURE = String.raw`(?!\s*(?:formats?|types?|sizes?|files?|urls?|larger|over|above|bigger|with|from|of|that|exceed))`
const PICTURES_REFUSED = [
  /unknown variant [`'"]?(?:image|input_image)/i,
  /(?:image_url|input_image|images?) (?:is|are) only supported by/i,
  new RegExp(String.raw`(?:does(?:n't| not)|do(?:n't| not)|cannot|can't|not) (?:currently )?(?:support|accept|take|allow)s?\s+(?:any |the )?(?:images?|image_url|input_image|vision|pictures?|multi-?modal|visual)\b${ABOUT_THE_PICTURE}`, 'i'),
  /\b(?:images?|vision|image_url|input_image|multi-?modal)[`'\"]?(?: inputs?| contents?)?(?: modality)?\s+(?:is|are) not (?:supported|allowed|accepted|enabled|available)\b(?! (?:format|type))/i,
  /no endpoints found that support image/i,
  /at most 0 images?/i,
  /not a (?:multi-?modal|vision) model/i,
  /only supports? text(?:[- ]only)? (?:inputs?|contents?|messages?|modalit)/i,
  /不支持(?:输入|识别|发送|上传)?(?:图片|图像|视觉|多模态)(?!的?(?:格式|大小|类型|尺寸|链接))/,
]

/** Whether a failed request with pictures says that the model takes none. @param {Partial<ProviderFailure> | null | undefined} error */
export function picturesRefused(error) {
  if (![400, 404, 415, 422, 501].includes(/** @type {number} */ (error?.providerStatus))) return false
  const said = `${/** @type {ProviderFailure} */ (error).message ?? ''} ${String(/** @type {ProviderFailure} */ (error).body ?? '').slice(0, 20_000)}`
  return PICTURES_REFUSED.some(pattern => pattern.test(said))
}

/**
 * Stream one completion.
 * @param {Provider} provider
 * @param {string} modelId
 * @param {ModelRequest} original - { system, messages: [{ role: 'user'|'assistant', content, pictures?, cache?, cacheHead? }], maxTokens?, signal, onDelta,
 *   (pictures: the player's, read: [{ type, data }], chat-pictures.mjs loadPictures)
 *   tools? (nativeTools only): [{ name, description, parameters }] }. With tools, a message may be { role: 'assistant',
 *   content, calls: [{ id, name, input, extra? }], thought? ({ key, text, by }), by?, blocks? }, and one after it { role:
 *   'tool', results: [{ id, text, ok }] }; the result has `calls` when the model made any, and `thought`. A model that takes
 *   no tools fails with error.toolsRefused, and nativeTools says so from then on.
 * @param {object} [options]
 * @param {string | null} [options.proxy] - the app's proxy URL, or null; ignored when the provider is set to direct.
 * @param {boolean} [options.singleAttempt] - sent once, whatever comes back: nothing is asked again
 * @returns {Promise<ModelResult>}
 */
export async function complete(provider, modelId, original, { proxy = null, singleAttempt = false } = {}) {
  const bounded = (singleAttempt || original.boundedOutput) && /** @type {number} */ (original.maxTokens) > 0
  // Remember only the spelling. The value belongs to each attempt, including a retry with a smaller cap.
  const completionTokens = bounded && provider.api === 'openai-completions' && provider.extraBody?.max_completion_tokens !== undefined
  let keepCap = singleAttempt
  if (bounded) {
    const limit = boundHelperOutput(provider, modelId, /** @type {number} */ (original.maxTokens))
    keepCap ||= limit.configured
    provider = limit.provider
    original = { ...original, maxTokens: limit.maxTokens }
  }
  const added = ADDED_APIS.get(provider.api)
  if (added) {
    const result = withPrompt(await added.fn(provider, modelId, bounded ? { ...original, boundedOutput: true } : original, { proxy, singleAttempt }))
    return { ...result, truncated: TRUNCATED.test(String(result.stopReason ?? '')) }
  }
  const protocol = PROTOCOL[provider.api]
  if (!protocol) throw new Error(msg`不支持的接口类型：${provider.api}`)
  const dropped = SYSTEM_DROPPED.has(`${provider.id}/${modelId}`)
  // A relay seen dropping this model's system prompt: it goes in the first message from then on. Otherwise how
  // much input a long system prompt must come to, at the least (Anthropic says it before any text: readers check).
  const request = dropped ? systemInMessages(original) : provider.api === 'anthropic-messages' && String(original.system ?? '').length >= 1500 ? { ...original, expectPrompt: Math.round(estimateTokens(original.system) * 0.6) } : original
  if (!apiKeyOf(provider) && !Object.keys(provider.headers ?? {}).length) {
    // A model server on this machine or the local network (LM Studio, Ollama on another PC) needs none.
    const local = isLocalNetworkHost(new URL(provider.baseURL).hostname)
    if (!local) throw httpError(400, msg`供应商「${provider.name}」还没有填 API Key`)
  }
  const pair = `${provider.id}/${modelId}`
  // What is learned of how much a model writes, by its address: a provider given another one starts over.
  const spot = `${provider.baseURL}|${modelId}`
  // Kept apart with 联网 on: a relay may refuse thinking only alongside the search tool.
  const refusedKey = request.webSearch ? `${pair} 联网` : pair
  const offFields = thinkingOff(provider, modelId)
  const asked = Object.keys(offFields).length ? offFields : request.reasoning ? reasoningFields(provider.api, modelId, request.reasoning) : {}
  const reasonKey = `${refusedKey} ${JSON.stringify(asked)}${provider.api === 'google-generative' && provider.thinking === 'off' ? ' off' : ''}`
  // Gemini's own API asks for the thoughts shown (includeThoughts) apart from any effort: that is a thinking field to send too.
  const reasoning = !NO_REASONING.has(reasonKey) && (Object.keys(asked).length > 0 || (provider.api === 'google-generative' && (provider.thinking === 'off' || Boolean(request.onReasoning))))
  const short = !bounded && /** @type {number} */ (request.maxTokens) > 0 && /** @type {number} */ (request.maxTokens) < THINKING_ROOM
  // Nothing set anywhere on an Anthropic address: the default, as soft as a preset's length (`unset`). And never more
  // than the model has said it writes in one go.
  let ceiling = Infinity
  /** @type {(req: ModelRequest) => ModelRequest & { unset?: boolean }} */
  const capped = req => {
    const unset = provider.api === 'anthropic-messages' && !req.maxTokens && !provider.maxTokens && !SMALL_DEFAULT.has(spot)
    const asked = req.maxTokens || provider.maxTokens || (unset ? ANTHROPIC_DEFAULT_MAX : 0)
    const limit = Math.min(OUTPUT_LIMITS.get(spot) ?? Infinity, ceiling)
    const soft = unset ? { softCap: true, unset } : {}
    if (asked > limit) return { ...req, ...soft, maxTokens: limit }
    return unset ? { ...req, ...soft, maxTokens: ANTHROPIC_DEFAULT_MAX } : req
  }
  /** @returns {Promise<ModelResult>} */
  const attempt = async () => {
    // 显示思考过程 on (the caller takes the thinking): asked for where it must be, as far as this pair allows.
    const thoughts = request.onReasoning && THOUGHTS.get(refusedKey) !== 'off' ? THOUGHTS.get(refusedKey) ?? 'full' : null
    // Room to think on top of a short cap, given up like a preset's length if the model refuses it.
    const req = capped(short && THINKERS.has(spot) ? { ...request, maxTokens: /** @type {number} */ (request.maxTokens) + THINKING_ROOM, softCap: true } : request)
    /** @type {(options?: Parameters<typeof requestBody>[3], body?: ModelRequest) => Promise<Answer>} */
    const post = async (options, body = req) => {
      for (let retry = 0; ; retry++) {
        const res = await send(protocol.path(provider, modelId), {
          method: 'POST',
          headers: await headersFor(provider, { accept: streams(provider) ? 'text/event-stream' : 'application/json' }, { proxy, signal: request.signal }),
          body: requestBody(provider, modelId, body, { withReasoning: reasoning, thoughts, completionTokens, ...options }),
          signal: request.signal,
          proxy: provider.proxy === 'direct' ? null : proxy,
          timeout: timeoutOf(provider),
        })
        // Vertex AI's shared capacity full at that moment (429 Resource exhausted): Google's advice is to wait and
        // ask again, a little longer each time. Nothing of the answer has come yet, so asking again repeats nothing.
        if (singleAttempt || res.statusCode !== 429 || !isVertex(provider)) return res
        res.bodyText = await readText(res)
        const wait = retry < BUSY_RETRIES ? busyWait(res, retry) : null
        if (wait === null) {
          res.busyRetried = retry
          return res
        }
        request.onRetry?.({ attempt: retry + 1, of: BUSY_RETRIES, wait })
        await pause(wait, request.signal)
      }
    }
    let res = await post()
    // What went out in the end (a refused field left out on the retry below): a paused reply is carried on the same way.
    /** @type {{ options: Parameters<typeof requestBody>[3], body: ModelRequest }} */
    let used = { options: {}, body: req }
    try {
      await failIfBad(res)
    } catch (/** @type {any} */ error) {
      // A request made once only is asked again just where a soft cap was refused: nothing was written, nothing spent.
      if ((singleAttempt && !req.softCap) || request.signal?.aborted) throw error
      // 404: a router with no upstream that takes tools; 422, 501: servers that do not know them.
      if (request.tools && [400, 404, 422, 501].includes(error.providerStatus)) {
        if (/reasoning_content/i.test(error.message) && !THOUGHT_BACK.has(pair)) {
          THOUGHT_BACK.add(pair)
          return attempt()
        }
        if (TOOLS_REFUSED.test(`${error.message} ${error.body ?? ''}`) || /reasoning_content/i.test(error.message)) {
          // A plugin's tools (toolsFromPlugin) refused may be those tools' own fault: the app's are not taken from the pair for it.
          if (!request.toolsFromPlugin) NO_TOOLS.add(pair)
          throw Object.assign(error, { toolsRefused: true })
        }
      }
      // A relay that holds back the price of the whole cap before it answers, and the balance is short of that: asked
      // again without the cap. A balance really used up fails the same way again.
      // The same for one that counts the cap against what a minute allows.
      const words = `${error.message} ${error.body ?? ''}`
      const heldBack = Boolean(req.softCap) && (
        ([402, 403].includes(error.providerStatus) && BALANCE.test(words)) || QUOTA_SHORT.test(words) ||
        ([413, 429].includes(error.providerStatus) && MINUTE_SHORT.test(words)))
      // The cap itself refused, by a service or a relay in front of one that answers it with another status than 400
      // (422, or 500 around the upstream's own words). A cap the app chose never costs the reply.
      const capNamed = Boolean(req.softCap) && error.providerStatus !== 401 && CAP_WORDS.test(words)
      if (error.providerStatus !== 400 && !heldBack && !capNamed) throw searchHint(error, request)
      // The thinking asked for is refused (a Gemini without thinking_level, an OpenAI organization not verified
      // for summaries): asked again with less (a Gemini without the level first), and so from then on.
      if (thoughts && THOUGHTS_REFUSED.test(error.message)) {
        THOUGHTS.set(refusedKey, thoughts === 'full' && isGoogle(provider) ? 'nolevel' : 'off')
        return attempt()
      }
      // A relay that does not know the 1-hour cache field: send the default lifetime instead.
      const ttlRejected = provider.api === 'anthropic-messages' && provider.cacheTtl === '1h' && /ttl|cache_control|extra inputs/i.test(error.message)
      // A preset's output length above what the model allows: fall back to the provider's own.
      // The output limit counts against the context window too: a long history plus a big cap
      // can overflow where the provider's own smaller default fits.
      const full = CONTEXT_FULL.test(error.message) || PROMPT_AND_CAP.test(words)
      // One that says how much it writes in one go is asked for that much, now and later, whoever set the number.
      const limit = full || heldBack ? 0 : outputLimit(words, req.maxTokens || provider.maxTokens)
      const capRejected = heldBack || capNamed || limit > 0 || (req.softCap && (full || /maximum.*tokens|output.*limit/i.test(error.message)))
      if (capRejected && !limit && req.softCap && /** @type {number} */ (req.maxTokens) > NEXT_MAX) {
        // Not kept when only this request had no room for it (the story's length, the balance).
        if (!full && !heldBack) OUTPUT_LIMITS.set(spot, NEXT_MAX)
        ceiling = NEXT_MAX
        return attempt()
      }
      if (singleAttempt && !capRejected) throw error
      // Dropping the request cap would reapply the provider's original, larger one or lose its extra field entirely.
      if (keepCap && capRejected && !limit && /** @type {number} */ (req.maxTokens) <= SINGLE_MAX) throw error
      if (limit) OUTPUT_LIMITS.set(spot, limit)
      else if (capRejected && req.unset && !full && !heldBack) SMALL_DEFAULT.add(spot)
      // A model or relay that takes no thinking / effort fields: leave them out, now and later.
      const reasoningRejected = !singleAttempt && reasoning && REASONING_REFUSED.test(error.message)
      if (!ttlRejected && !capRejected && !reasoningRejected) throw searchHint(contextHint(error), request)
      const fixed = { ...(ttlRejected ? { ttl: /** @type {const} */ ('5m') } : {}) }
      const body = capRejected ? { ...req, maxTokens: limit || (keepCap ? SINGLE_MAX : undefined) } : req
      // The 1-hour cache or the output cap explains it on its own ("ttl: Extra inputs are not permitted" reads like a
      // refused thinking field too): tried first with thinking kept, and thinking left out only if still refused for it.
      let dropReasoning = reasoningRejected && !ttlRejected && !capRejected
      res = await post({ ...fixed, ...(dropReasoning ? { withReasoning: false } : {}) }, body)
      if (reasoningRejected && !dropReasoning) {
        const stillRefused = await failIfBad(res).then(() => null, refusal => refusal)
        if (stillRefused && !(stillRefused.providerStatus === 400 && REASONING_REFUSED.test(stillRefused.message))) throw searchHint(contextHint(stillRefused), request)
        if (stillRefused) {
          dropReasoning = true
          res = await post({ ...fixed, withReasoning: false }, body)
        }
      }
      // Refused the same way without them: it was something else (the search tool, say), and thinking stays as it
      // was. Refused for another reason, or not at all: they were the trouble, and are left out from now on.
      await failIfBad(res).catch(retryError => {
        if (dropReasoning && !REASONING_REFUSED.test(retryError.message)) NO_REASONING.add(reasonKey)
        throw searchHint(contextHint(retryError), request)
      })
      if (dropReasoning) NO_REASONING.add(reasonKey)
      used = { options: { ...fixed, ...(dropReasoning ? { withReasoning: false } : {}) }, body }
    }
    let result = withPrompt(await protocol.read(provider, request, res))
    // 联网 on Anthropic: a reply paused mid-search (pause_turn, after many searches) goes back as it came, and the
    // model carries on from there; the page has been showing it all along.
    for (let round = 0; !singleAttempt && result.stopReason === 'pause_turn' && result.content?.length && round < PAUSED_ROUNDS && !request.signal?.aborted; round++) {
      const next = await post(used.options, { ...used.body, messages: [...used.body.messages, { role: 'assistant', content: result.content }] })
      await failIfBad(next).catch(error => {
        throw searchHint(contextHint(error), request)
      })
      result = joinPaused(result, withPrompt(await protocol.read(provider, request, next)))
    }
    // `cap`: the output cap it went out with in the end (0: the service's own).
    const cap = used.body.maxTokens || provider.maxTokens || (provider.api === 'anthropic-messages' ? ANTHROPIC_SMALL_MAX : 0)
    // Gemini's functions took the place of its Google Search this time (geminiBody): said with the result.
    const searchDropped = provider.api === 'google-generative' && geminiDropsSearch(request.webSearch ? webSearchKind(provider, modelId) : null, request.tools)
    return { ...result, truncated: TRUNCATED.test(String(result.stopReason ?? '')), cap, ...(searchDropped ? { searchDropped } : {}) }
  }
  /** @type {ModelResult} */
  let first
  try {
    first = await attempt()
  } catch (error) {
    // The system prompt never arrived (a relay passing some requests to an upstream that drops it, one relay's
    // Claude for one): asked again at once with it in the first message, and so for this model from now on.
    if (singleAttempt || !/** @type {ProviderFailure} */ (error).systemDropped || dropped || original.signal?.aborted) throw error
    SYSTEM_DROPPED.add(pair)
    return complete(provider, modelId, original, { proxy })
  }
  // Found out at the end, the answer already shown: asked again when the caller can take back what it showed
  // (`onRestart`) or showed nothing; otherwise this answer stands and the next one goes the other way.
  if (singleAttempt) {
    if (first.systemDropped || first.stopReason === 'pause_turn') throw new Error(msg`本次回答不完整，未自动重试`)
    return first
  }
  if (first.systemDropped && !dropped) {
    SYSTEM_DROPPED.add(pair)
    if ((!original.onDelta || original.onRestart) && !original.signal?.aborted) {
      original.onRestart?.()
      const again = await complete(provider, modelId, original, { proxy })
      return { ...again, usage: addUsage(first.usage, again.usage) }
    }
  }
  // A model that thinks has room for it on top of a short cap from now on. Its thinking used that cap up: once more
  // now, when nothing of the answer came (a started one is already on screen).
  const known = THINKERS.has(spot)
  if (first.reasoned) THINKERS.add(spot)
  if (!short || known || !first.truncated || !first.reasoned) return first
  if (first.text.trim() || request.signal?.aborted) return first
  // The thinking the page showed goes with it: the second answer brings its own.
  if (first.reasoning) original.onRestart?.()
  const second = await attempt()
  return { ...second, usage: addUsage(first.usage, second.usage) }
}

// A busy Vertex AI (429): asked again this many times, after about this long each (a second of chance on top, so
// replies sent together do not come back together), or as long as Google says when that is no more than BUSY_MAX_MS.
const BUSY_RETRIES = 2
const BUSY_WAITS_MS = [2000, 5000]
const BUSY_MAX_MS = 20_000

/**
 * Vertex AI (Agent Platform): its OpenAI-compatible address (…/locations/<place>/endpoints/openapi), or its own
 * one for Google's models (…/locations/<place>/publishers/google), which the Gemini native type takes.
 * @param {ProviderTarget | null | undefined} provider
 */
const isVertex = provider => /\/endpoints\/openapi\/?$|\/locations\/[^/]+\/publishers\/google\/?$/i.test(String(provider?.baseURL ?? ''))

/** How long to wait before asking a busy Vertex AI again, or null to give up (Google asks for longer than we wait). @param {Answer} res @param {number} retry */
function busyWait(res, retry) {
  const header = Number(res.headers?.['retry-after'])
  const said = /"retryDelay"\s*:\s*"([\d.]+)s"/.exec(res.bodyText ?? '')?.[1]
  const asked = header > 0 ? header * 1000 : said ? Number(said) * 1000 : null
  if (asked !== null) return asked <= BUSY_MAX_MS ? asked : null
  return BUSY_WAITS_MS[retry] + Math.round(Math.random() * 1000)
}

/** Wait, cut short by a stop. @param {number} ms @param {AbortSignal} [signal] @returns {Promise<void>} */
function pause(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(abortError(signal))
    const stop = () => {
      clearTimeout(timer)
      reject(abortError(signal))
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', stop)
      resolve()
    }, ms)
    signal?.addEventListener('abort', stop, { once: true })
  })
}

// Provider + model pairs whose system prompt a relay has dropped: sent in the first message instead (systemInMessages).
/** @type {Set<string>} */
const SYSTEM_DROPPED = new Set()

/** The request with its system prompt at the head of the first user message (a relay that drops the system field). @param {ModelRequest} request @returns {ModelRequest} */
function systemInMessages(request) {
  const system = String(request.system ?? '').trim()
  if (!system) return request
  const head = `<system>\n${system}\n</system>\n\n`
  const at = request.messages.findIndex(m => m.role === 'user')
  if (at < 0) return request
  const messages = request.messages.map((m, i) => (i !== at ? m : { ...m, content: Array.isArray(m.content) ? [{ type: 'text', text: head }, ...m.content] : head + m.content }))
  return { ...request, system: '', messages }
}

// Models that think before answering count the thinking against the output cap
// (DeepSeek's flash thinks by default), so a short cap can run out before the
// answer starts. A model seen thinking gets this much more on short caps.
/** @type {Set<string>} */
const THINKERS = new Set()
const THINKING_ROOM = 16000

// The most a model writes in one go, as it said when it turned down more; and the models on an Anthropic address that
// turned the default down without saying. Both by address and model.
/** @type {Map<string, number>} */
const OUTPUT_LIMITS = new Map()
/** @type {Set<string>} */
const SMALL_DEFAULT = new Set()

// How services say the output cap they take: Anthropic, OpenAI, DeepSeek and Qwen ("[1, 8192]"), Gemini ("from 1 (inclusive) to
// 65537 (exclusive)"), and the plain "at most", "<=", "less than or equal to", 不能大于.
const LIMIT_WORDS = [
  />\s*(\d[\d,]*?),?\s*which is the maximum allowed/i,
  /supports? at most\s*(\d[\d,]*)/i,
  /max_?(?:output_?|completion_?)?tokens[^[\]]{0,120}[[(]\s*\d+\s*[,，~]\s*(\d+)\s*[\])]/i,
  /max_?(?:output_?|completion_?)?tokens.{0,160}?\bto\s*(\d[\d,]*)\s*\((inclusive|exclusive)\)/i,
  /max_?(?:output_?|completion_?)?tokens.{0,120}?(?:<=|≤|less than or equal to|no more than|at most|cannot exceed|must not exceed|maximum(?: value| allowed)?(?: is| of|:)?|不能大于|不能超过|不得超过|最大为?)\s*(\d[\d,]*)/i,
]

/** The output cap a refusal of `asked` tokens names, or 0. @param {unknown} message @param {number} asked */
export function outputLimit(message, asked) {
  const text = String(message ?? '')
  for (const pattern of LIMIT_WORDS) {
    const found = pattern.exec(text)
    if (!found) continue
    const n = Number(found[1].replace(/,/g, '')) - (found[2] === 'exclusive' ? 1 : 0)
    if (n >= 256 && n < (Number(asked) || 0)) return n
  }
  return 0
}

// A balance too small for what the request may cost at its most (OpenRouter, one-api and its relatives): in words only
// they use, whatever the status; and any word of the balance in a 402 or 403.
const QUOTA_SHORT = /can only afford|fewer max_tokens|预扣|pre[-_ ]?consume|(?:user|token) quota is not enough|insufficient_(?:user|token)_quota|(?:用户|令牌)[^。]{0,8}额度不足/i
const BALANCE = /quota|balance|credit|额度|余额/i
// The output cap by name.
const CAP_WORDS = /max_?(?:new_?|output_?|completion_?)?tokens/i
// The prompt and the cap counted together (TGI: "`inputs` tokens + `max_new_tokens` must be <= 4096"): there is no room
// for it this time, which says nothing of the next.
const PROMPT_AND_CAP = /inputs?\W+tokens?\s*\+\s*\W*max_new_tokens/i
// The whole cap counted against the tokens a minute allows, before anything is written (OpenAI 429, Groq 413).
const MINUTE_SHORT = /request too large/i

/** One call's result with its own prompt size kept (`prompt`: uncached, cached and newly cached input together). @param {any} result */
function withPrompt(result) {
  const u = result?.usage
  return u ? { ...result, usage: { ...u, prompt: (u.input ?? 0) + (u.cacheRead ?? 0) + (u.cacheWrite ?? 0) } } : result
}

// A request longer than the model's context window, as providers word it (OpenAI, DeepSeek and relays; Anthropic;
// Gemini; Kimi's token limit; GLM's max length; Qwen's input range; Ollama and llama.cpp; Chinese relays).
export const CONTEXT_FULL = new RegExp(
  [
    'context[ _](window|length)',
    'prompt is too long',
    'too many tokens',
    'maximum context',
    "exceeds? the (model's )?(context|maximum)",
    // Ollama and llama.cpp's server: "request (28174 tokens) exceeds the available context size (16384 tokens)".
    'exceeds? the available context',
    'exceeded model token limit',
    'exceeds? (the )?max(imum)? (input |context |prompt |message )?length',
    'range of input length',
    'input (is )?too long',
    'input token length too long',
    'token length exceed model limit',
    'context_length_exceeded',
    'prompt ?超长',
    '上下文.{0,8}(超|过长|太长)',
    '超(出|过).{0,10}(上下文|最大长度|长度限制)',
  ].join('|'),
  'i',
)

/**
 * A refusal while 联网 was on: the provider or model may not search (not said for a key, a rate limit or a
 * full context). Kept on `hint`, which providerError puts after the provider's words however long they are.
 * @param {ProviderFailure} error
 * @param {ModelRequest} request
 */
function searchHint(error, request) {
  const status = error.providerStatus
  const refusal = status === 400 || status === 404 || status === 422 || /** @type {number} */ (status) >= 500
  if (request.webSearch && refusal && !CONTEXT_FULL.test(error.message)) error.hint = msg`（这个对话打开了「联网」：这个供应商或模型可能不支持联网搜索，点输入框左边的地球图标关掉再试。）`
  return error
}

/** Say what to do when the conversation no longer fits: after the provider's words, which are cut short, never cut with them. @param {ProviderFailure} error */
function contextHint(error) {
  if (CONTEXT_FULL.test(error.message)) error.hint = msg`（这段对话太长，超出了模型一次能读的上下文。点顶栏「压缩上下文」把前面的剧情压成存档，再接着写。）`
  return error
}

// Stop reasons meaning the output hit its length limit (Anthropic, Chat Completions, Responses).
const TRUNCATED = /^(max_tokens|length|max_output_tokens)$/

/** @param {Answer} res */
async function readBuffer(res, limit = 64 * 1024 * 1024) {
  const chunks = []
  let size = 0
  for await (const chunk of res) {
    size += chunk.length
    if (size > limit) throw new Error(msg`响应太大`)
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}

/**
 * Any other endpoint of a provider (images, audio): `suffix` is appended to
 * the base URL; `body` is JSON or a { contentType, buffer } multipart payload.
 * Resolves with { contentType, buffer }; non-2xx throws like complete().
 * @param {ProviderTarget} provider
 * @param {string} suffix
 * @param {Sending & { method?: string, body?: any }} [options]
 */
export async function providerRequest(provider, suffix, { method = 'POST', body, signal, proxy = null } = {}) {
  const url = joinUrl(provider.baseURL, suffix)
  const raw = body && Buffer.isBuffer(body.buffer)
  const res = await send(url, {
    method,
    headers: await headersFor(provider, raw ? { 'content-type': body.contentType, 'content-length': body.buffer.length } : {}, { proxy, signal }),
    rawBody: raw ? body.buffer : undefined,
    body: raw ? undefined : body,
    signal,
    proxy: provider.proxy === 'direct' ? null : proxy,
    timeout: timeoutOf(provider),
  })
  await failIfBad(res)
  return { contentType: String(res.headers['content-type'] ?? ''), buffer: await readBuffer(res) }
}

/**
 * Google's own Gemini API beside a provider set up with its OpenAI-compatible
 * address (…/v1beta/openai): images and speech come only from there
 * (generateContent). Same key and proxy; a relay that copies Google's layout works too.
 * @param {ProviderTarget | null | undefined} provider
 */
export function googleBase(provider) {
  const base = String(provider?.baseURL ?? '').replace(/\/+$/, '')
  // Vertex AI: …/projects/<project>/locations/<place>/endpoints/openapi → …/publishers/google (its models).
  if (/\/endpoints\/openapi$/i.test(base)) return base.replace(/\/endpoints\/openapi$/i, '/publishers/google')
  if (/\/openai$/i.test(base)) return base.replace(/\/openai$/i, '')
  if (/generativelanguage\.googleapis\.com/i.test(base)) return 'https://generativelanguage.googleapis.com/v1beta'
  return base
}

/** A provider whose key is Google's (the Gemini or Vertex AI template, a relay of Gemini's, or Gemini's own API). @param {ProviderTarget | null | undefined} provider */
export const isGoogle = provider => Boolean(provider) && /** @type {ProviderTarget} */ (provider).api !== 'anthropic-messages' && (/** @type {ProviderTarget} */ (provider).api === 'google-generative' || /generativelanguage\.googleapis\.com|aiplatform\.googleapis\.com/i.test(/** @type {ProviderTarget} */ (provider).baseURL) || /\/v1beta\/openai\/?$/i.test(/** @type {ProviderTarget} */ (provider).baseURL))

/** POST to Google's own API (`/models/<model>:generateContent`) with the provider's key → the parsed JSON. @param {ProviderTarget} provider @param {string} suffix @param {Sending & { body?: unknown }} [options] @returns {Promise<any>} */
export async function googleRequest(provider, suffix, { body, signal, proxy = null } = {}) {
  const key = apiKeyOf(provider)
  // Vertex AI takes a token made from its credential; Gemini's API its key.
  /** @type {Record<string, string>} */
  const auth = googleCredential(key) ? { authorization: `Bearer ${await bearerOf(provider, { proxy, signal })}` } : key ? { 'x-goog-api-key': key } : {}
  const res = await send(joinUrl(googleBase(provider), suffix), {
    method: 'POST',
    headers: { 'user-agent': 'agent-tavern/0.2.0', ...auth, ...provider.headers },
    body,
    signal,
    proxy: provider.proxy === 'direct' ? null : proxy,
    timeout: timeoutOf(provider),
  })
  await failIfBad(res)
  return parseJson(await readText(res, 64 * 1024 * 1024))
}

/**
 * GET a URL (an image a provider links to, a local service) as bytes. A few
 * redirects are followed (an image link that points on to a CDN); the headers
 * don't go along to another host.
 * @param {string | URL} url
 * @param {Sending & { headers?: Record<string, any> }} [options]
 */
export async function fetchBytes(url, { headers = {}, signal, proxy = null } = {}) {
  let target = new URL(url)
  let sent = headers
  for (let hop = 0; ; hop += 1) {
    const res = await send(target.href, { headers: sent, signal, proxy })
    const location = res.headers.location
    if (res.statusCode >= 300 && res.statusCode < 400 && location && hop < 5) {
      res.resume()
      const next = new URL(location, target)
      if (!/^https?:$/.test(next.protocol)) throw new Error(msg`跳转到了不支持的地址：${next.href.slice(0, 80)}`)
      if (next.origin !== target.origin) sent = {}
      target = next
      continue
    }
    await failIfBad(res)
    return { contentType: String(res.headers['content-type'] ?? ''), buffer: await readBuffer(res) }
  }
}

/** POST JSON to a URL (local services such as ComfyUI or the voice bridge). `timeout`: as send takes it. @param {string} url @param {unknown} body @param {Sending & { headers?: Record<string, any>, timeout?: number }} [options] */
export async function postJson(url, body, { signal, proxy = null, headers = {}, timeout } = {}) {
  const res = await send(url, { method: 'POST', headers, body, signal, proxy, timeout })
  await failIfBad(res)
  return { contentType: String(res.headers['content-type'] ?? ''), buffer: await readBuffer(res) }
}

/** Model ids the provider lists (GET /models). No model is called. @param {ProviderTarget} provider @param {Sending} [options] */
export async function listRemoteModels(provider, options = {}) {
  return (await listRemoteModelDetails(provider, options)).models
}

// Where model lists say how long a model's context is (OpenRouter, Together; Groq; Gemini; Anthropic; LM Studio).
const CONTEXT_FIELDS = ['context_length', 'context_window', 'inputTokenLimit', 'max_input_tokens', 'max_context_length']

/** Whether a model list's entry says the model takes pictures: OpenRouter's input modalities, Mistral's capabilities. @param {any} item @returns {boolean | null} */
function listedPictures(item) {
  const kinds = item?.architecture?.input_modalities ?? item?.input_modalities
  if (Array.isArray(kinds) && kinds.length) return kinds.includes('image')
  return typeof item?.capabilities?.vision === 'boolean' ? item.capabilities.vision : null
}

/**
 * The provider's model list: { models: ids, contexts: { id: tokens }, pictures: { id: true or false } }, the last two for
 * the models whose entry says.
 * @param {ProviderTarget} provider
 * @param {Sending} [options]
 * @returns {Promise<RemoteModels>}
 */
export async function listRemoteModelDetails(provider, { proxy = null, signal } = {}) {
  if (isVertex(provider)) return vertexModels(provider, { proxy, signal })
  const target = provider.api === 'anthropic-messages' ? anthropicUrl(provider.baseURL, '/models?limit=1000') : provider.api === 'google-generative' ? joinUrl(googleBase(provider), '/models?pageSize=1000') : joinUrl(provider.baseURL, '/models')
  const res = await send(target, { headers: await headersFor(provider, { accept: 'application/json' }, { proxy, signal }), signal, proxy: provider.proxy === 'direct' ? null : proxy })
  await failIfBad(res)
  const json = parseJson(await readText(res, 4 * 1024 * 1024))
  const list = Array.isArray(json) ? json : json?.data ?? json?.models ?? []
  const idOf = (/** @type {any} */ item) => {
    const id = typeof item === 'string' ? item : item?.id ?? item?.name
    return typeof id === 'string' && id ? id.replace(/^models\//, '') : ''
  }
  /** @type {Record<string, number>} */
  const contexts = {}
  /** @type {Record<string, boolean>} */
  const pictures = {}
  for (const item of list) {
    const id = idOf(item)
    const sees = id ? listedPictures(item) : null
    if (sees !== null) pictures[id] = sees
    const size = id && typeof item === 'object' ? Number([...CONTEXT_FIELDS.map(key => item[key]), item.top_provider?.context_length].find(value => Number(value) > 0)) : 0
    if (size >= 1_000 && size <= 100_000_000) contexts[id] = Math.floor(size)
  }
  return { models: [...new Set(list.map(idOf).filter(Boolean))].sort((a, b) => a.localeCompare(b)), contexts, pictures }
}

/**
 * Vertex AI lists no models at either address: Google's own models come from its Model Garden (publishers/google),
 * Gemini only, written the way the provider's type takes them (vertexId).
 * @param {ProviderTarget} provider
 * @param {Sending} [options]
 * @returns {Promise<RemoteModels>}
 */
async function vertexModels(provider, { proxy = null, signal } = {}) {
  // The Model Garden takes no API key: the models written in and the ones Google offered when this was written are
  // each tried by counting a word's tokens (free); those the project can use are the list.
  if (agentPlatformKey(provider)) return triedModels(provider, { proxy, signal })
  // The Model Garden's address names no project: gcloud's login has to say which one the call counts against.
  const project = /\/projects\/([^/]+)\//.exec(provider.baseURL)?.[1]
  const headers = await headersFor(provider, { accept: 'application/json', ...(project && project !== 'PROJECT_ID' ? { 'x-goog-user-project': decodeURIComponent(project) } : {}) }, { proxy, signal })
  /** @type {Set<string>} */
  const ids = new Set()
  let page = ''
  for (let n = 0; n < 10; n++) {
    const target = `${new URL(provider.baseURL).origin}/v1beta1/publishers/google/models?pageSize=200${page ? `&pageToken=${encodeURIComponent(page)}` : ''}`
    const res = await send(target, { headers, signal, proxy: provider.proxy === 'direct' ? null : proxy })
    await failIfBad(res)
    const json = parseJson(await readText(res, 8 * 1024 * 1024))
    for (const item of json?.publisherModels ?? []) {
      const id = String(item?.name ?? '').replace(/^publishers\/google\/models\//, '')
      if (/^gemini-/i.test(id) && !NOT_CHAT.test(id) && !/transcribe|translate|-live/i.test(id)) ids.add(vertexId(provider, id))
    }
    page = typeof json?.nextPageToken === 'string' ? json.nextPageToken : ''
    if (!page) break
  }
  return { models: [...ids].sort((a, b) => a.localeCompare(b)), contexts: {} }
}

/** A Vertex AI model as the provider's type writes it: google/<model> for the OpenAI-compatible address, bare for the native one. @param {ProviderTarget} provider @param {string} id */
const vertexId = (provider, id) => provider.api === 'google-generative' ? id : `google/${id}`

// Agent Platform's Gemini models as its Model Garden listed them (2026-11; the Gemini 4 family and Omni 1.2 2026-12,
// the 2.x and older left out), tried when only an API key is there to ask with.
const AGENT_PLATFORM_MODELS = [
  'gemini-4-argon', 'gemini-4-carbon', 'gemini-4-neon', 'gemini-4-hydrogen', 'gemini-omni-1.2-flash', 'gemini-3.8-flash', 'gemini-3.7-flash', 'gemini-3.6-flash', 'gemini-3.5-flash', 'gemini-3.5-flash-lite',
  'gemini-3.1-pro-preview', 'gemini-3.1-flash-lite', 'gemini-3-flash-preview', 'gemini-omni-1.1-flash-preview', 'gemini-nano-banana-2.1',
]

/**
 * Agent Platform with an API key: the models written in, then the known ones, each asked to count a word's tokens;
 * the ones that answer are listed. One the project has no access to says 404; when none answers, the first model's
 * error says why (the key, the project, the network).
 * @param {ProviderTarget} provider
 * @param {Sending} [options]
 * @returns {Promise<RemoteModels>}
 */
async function triedModels(provider, { proxy = null, signal } = {}) {
  const written = (provider.models ?? []).map(model => geminiModel(model.id ?? '')).filter(Boolean)
  if (!written.length) throw httpError(400, msg`先在「模型」里填一个模型 ID（比如 ${vertexId(provider, 'gemini-3.1-pro-preview')}），用它检查连接`)
  const candidates = [...new Set([...written, ...AGENT_PLATFORM_MODELS])]
  /** @type {({ ok?: true, error?: any } | undefined)[]} */
  const results = new Array(candidates.length)
  let next = 0
  const worker = async () => {
    while (next < candidates.length) {
      const i = next++
      try {
        await googleRequest(provider, `/models/${encodeURIComponent(candidates[i])}:countTokens`, { body: { contents: [{ role: 'user', parts: [{ text: 'hi' }] }] }, proxy, signal })
        results[i] = { ok: true }
      } catch (error) {
        results[i] = { error }
        // The key or the project turned away, or no connection: the same for every model, so no more are asked.
        if (/** @type {ProviderFailure} */ (error).providerStatus !== 404) next = candidates.length
      }
    }
  }
  await Promise.all(Array.from({ length: 6 }, worker))
  const models = candidates.filter((_, i) => results[i]?.ok).map(id => vertexId(provider, id))
  if (!models.length) throw results.find(result => result?.error && result.error.providerStatus !== 404)?.error ?? /** @type {{ error?: any }} */ (results[0]).error
  return { models: models.sort((a, b) => a.localeCompare(b)), contexts: {} }
}

/** A system error's code (ECONNRESET, ENOTFOUND…), or '': what to search for when a connection failed. @param {any} error @returns {string} */
export function errorCode(error) {
  const code = error?.code ?? error?.cause?.code
  return typeof code === 'string' && /^E[A-Z0-9_]+$/.test(code) ? code : ''
}

/** `text` with the error's code after it, unless it says it already. @param {string} text @param {unknown} error */
export function withCode(text, error) {
  const code = errorCode(error)
  return code && !text.includes(code) ? `${text}${msg`（${code}）`}` : text
}

/** Plain-language provider errors, with what to do about one (`hint`, see searchHint) after the provider's words. @param {{ name?: string, api?: string, baseURL?: string } | null | undefined} provider @param {any} error @param {{ begun?: boolean }} [options] - `begun`: some of the answer had come */
export function providerError(provider, error, { begun = false } = {}) {
  return `${plainError(provider, error, begun)}${error?.hint ?? ''}`
}

/** How long the provider says to wait ("Please retry in 17h56m59s", "try again in 20s", "retryDelay": "33s"), in words, or ''. @param {string} text */
export function retryWait(text) {
  const said = /(?:retry|try again) (?:in|after) ((?:\d+h)?(?:\d+m(?!s))?(?:[\d.]+s)?)\b/i.exec(text)?.[1] ?? ''
  const parts = /^(?:(\d+)h)?(?:(\d+)m)?(?:([\d.]+)s)?$/.exec(said)
  let seconds = parts && said ? Number(parts[1] ?? 0) * 3600 + Number(parts[2] ?? 0) * 60 + Number(parts[3] ?? 0) : 0
  if (!seconds) seconds = Number(/"retryDelay":\s*"(\d+)s"/.exec(text)?.[1] ?? 0)
  if (!seconds) return ''
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.round((seconds % 3600) / 60)
  if (hours) return minutes ? msg`${hours} 小时 ${minutes} 分钟` : msg`${hours} 小时`
  if (seconds >= 90) return msg`${Math.round(seconds / 60)} 分钟`
  return msg`${Math.ceil(seconds)} 秒`
}

/** A 429 in plain words: a limit for the day, one for the minute, money run out, or too many requests. @param {string} name @param {string} text @param {string} [full] */
function rateLimited(name, text, full = text) {
  const wait = retryWait(full)
  const quote = text.slice(0, 160)
  if (/per ?day|perday|daily/i.test(full)) return wait ? msg`${name} 这个 Key 今天的额度用完了（429），约 ${wait}后恢复。换一个 Key，或者给它开通付费。（${quote}）` : msg`${name} 这个 Key 今天的额度用完了（429）。换一个 Key，或者给它开通付费。（${quote}）`
  if (/per ?minute|perminute|per min\b/i.test(full)) return wait ? msg`${name} 一分钟内用得太多，被限流了（429），约 ${wait}后可以再发。别连着重试；每轮发得太长（上下文很大）也容易撞上，可以先压缩上下文。（${quote}）` : msg`${name} 一分钟内用得太多，被限流了（429），稍等一下再发。别连着重试；每轮发得太长（上下文很大）也容易撞上，可以先压缩上下文。（${quote}）`
  if (/insufficient|balance|余额|credit|billing|exceeded your current quota/i.test(full)) return msg`${name} 的额度或余额用完了（429）。去供应商那里充值，或者换一个 Key。（${quote}）`
  return msg`${name} 现在请求太频繁，被限流了（429）。稍后再试，或者先换个模型。（${quote}）`
}

// New API's 参数覆盖: a relay's channel changing a field of the request, which fails when the field isn't there.
// Written for /chat/completions, it finds nothing to change in what the Responses API sends.
const OVERRIDE_FAILED = /param_override_invalid|operation \w+ failed: operation not supported/i

const WEB_PAGE = /^\s*(?:<!doctype html|<html)/i

const NO_CHANNEL = /无可用(?:的)?渠道|没有可用(?:的)?渠道|no (?:available|enabled|active) channels?\b|model_not_found/i

/** A failure that waiting does not mend: a relay with no channel for the model answers 5xx, but stays so. @param {any} error */
export const lastingError = error => NO_CHANNEL.test(`${error?.message ?? ''} ${error?.body ?? ''}`)

/** Words for a Responses provider whose answer had nothing in it this API has, not even an end: a relay answering some other way. @param {Provider | null | undefined} provider @param {Partial<ModelResult> | null | undefined} result @returns {string | null} */
export function unreadReply(provider, result) {
  if (provider?.api !== 'openai-responses' || String(result?.text ?? '').trim() || result?.stopReason || result?.usage) return null
  return msg`${provider.name} 的回复读不出来：这个中转站可能不支持 Responses 接口。在「模型供应商」里把接口类型改成「OpenAI 兼容（Chat Completions）」再试。`
}

/** @param {{ name?: string, api?: string, baseURL?: string } | null | undefined} provider @param {any} error @param {boolean} [begun] */
function plainError(provider, error, begun = false) {
  const text = String(error?.message ?? error ?? '')
  const status = error?.providerStatus
  const name = provider?.name ?? msg`供应商`
  if (provider?.api === 'openai-responses' && OVERRIDE_FAILED.test(`${text} ${error?.body ?? ''}`)) return msg`${name} 的中转站设置和 Responses 接口对不上：在「模型供应商」里把接口类型改成「OpenAI 兼容（Chat Completions）」再试。（${text.slice(0, 160)}）`
  // Agent Platform's address names the project by its ID; a project's name (or someone else's project) is turned away.
  if (status === 403 && /Permission denied on resource project/i.test(text)) return msg`${name} 不认地址里的项目：Base URL 里要填 Google Cloud 项目 ID（控制台顶部项目选择器里的「ID」，不是项目名称），并且 API Key 属于这个项目。（${text.slice(0, 160)}）`
  if (status === 401 || status === 403) return msg`${name} 拒绝了请求：API Key 无效或没有权限。（${text.slice(0, 160)}）`
  // A web page, not the API's answer: the request reached the relay's site (its nginx turns a POST away with 405).
  const page = (status === 404 || status === 405) && WEB_PAGE.test(String(error?.body ?? ''))
  if (page) {
    const title = String(error.body).match(/<title[^>]*>([^<]*)<\/title>/i)?.[1]?.trim() || String(status)
    // Anthropic's address gets its /v1 added; an OpenAI-compatible one is used as written.
    const noVersion = /^openai-/.test(provider?.api ?? '') && !/\/v\d[\w.-]*$/i.test(String(provider?.baseURL ?? ''))
    return noVersion
      ? msg`${name} 返回的是网页，不是接口的回答（${status}）：请求打到了它的网站上，没进 API。多半是 Base URL 末尾少了 /v1，OpenAI 兼容的地址一般写成 https://域名/v1；也可能填成了网站地址（有的中转站 API 是另一个域名），照它的文档核对。（${title}）`
      : msg`${name} 返回的是网页，不是接口的回答（${status}）：请求打到了它的网站上，没进 API。多半是 Base URL 填成了网站地址（有的中转站 API 是另一个域名），或者接口类型选错了，照它的文档核对。（${title}）`
  }
  if (status === 404) return msg`${name} 返回 404：检查 Base URL 和接口类型，或者模型 ID 是否写对。（${text.slice(0, 160)}）`
  if (status === 405) return msg`${name} 返回 405（这个地址不接受这种请求）：检查 Base URL 和接口类型。（${text.slice(0, 160)}）`
  // What kind of limit, and the wait, may be past the part of the answer the message keeps.
  if (status === 429) return rateLimited(name, text, `${text} ${error?.body ?? ''}`)
  // A relay (new-api and its like) with no channel for the model in the key's group answers 503 too: waiting does not help.
  if (status >= 500 && NO_CHANNEL.test(`${text} ${error?.body ?? ''}`)) return msg`${name} 没有能跑这个模型的渠道（${status}）：多半是中转站的这个分组里没有它，或者渠道停了。换一个模型，或者到中转站看看这个 Key 的分组能用哪些模型。（${text.slice(0, 160)}）`
  if (status === 503 || status === 529 || (status >= 500 && /overloaded|high demand|UNAVAILABLE|capacity/i.test(text))) return msg`${name} 那边的模型现在太忙了（${status}，是对方返回的，不是你的网络问题）。过几分钟再试；一直这样就换个模型，中转站没有这个模型时也可能这样报。（${text.slice(0, 160)}）`
  if (status >= 500) return msg`${name} 的服务器出错了（${status}，是对方的问题，不是你的设置）。稍后重试，或者先换个模型。（${text.slice(0, 160)}）`
  // Silent partway for as long as 超时 allows: upstream went quiet, and it was this app that then hung up.
  if (begun && error?.gaveUp) {
    const seconds = Math.round(error.gaveUp / 1000)
    const wait = seconds >= 120 ? msg`${Math.round(seconds / 60)} 分钟` : msg`${seconds} 秒`
    return withCode(msg`上游 ${name} 写到中途，连着 ${wait}没有发来任何内容，应用按供应商「高级」里的「超时」断开了。停住的是上游，断开的是应用：可以继续生成，想多等就把「超时」调长。`, error)
  }
  const network = /ECONNREFUSED|ENOTFOUND|EAI_AGAIN|ETIMEDOUT|ECONNRESET|EHOSTUNREACH|ENETUNREACH|socket hang up|secure TLS connection|请求超时|Request timed out/i.test(`${errorCode(error)} ${text}`)
  // An answer under way when its connection went: the address and the key worked. Node calls that 'aborted', even before any text.
  if (network && (begun || (text === 'aborted' && errorCode(error) === 'ECONNRESET'))) {
    return withCode(msg`${name} 的回复写到中途，连接被上游（对方服务器，或中间的代理、网络）断开了。这不是 Base URL 或 Key 的问题，再试一次；总是这样就换个代理节点或模型。`, error)
  }
  // Reached, then nothing for as long as it may take: the provider busy or queueing, not the network.
  if (error?.reached && (errorCode(error) === 'ETIMEDOUT' || /请求超时|Request timed out/i.test(text))) {
    return withCode(msg`${name} 连上了，但一直没开始回答（请求超时）：多半是对方太忙、在排队，或者模型思考得太久。稍后再试、调低「努力程度」，或者先换个模型；本机模型或慢的中转，可以在供应商的「高级」里把「超时」调长。`, error)
  }
  if (network) return withCode(msg`连不上 ${name}：检查 Base URL、网络和代理设置。（${text.slice(0, 160)}）`, error)
  if (begun) return withCode(msg`${name} 写到中途报错了，这是上游返回的错误：${text.slice(0, 240)}`, error)
  return withCode(msg`${name}：${text.slice(0, 240)}`, error)
}

// @ts-check
// How much of a model's context a chat fills, and when to compact it (自动压缩).
// The window comes from, in order: the player's own number for that model
// (settings.compaction.windows), what the provider's model list or an error
// said about it (model-context.json, learned), the table below, else a guess.
// The threshold leaves room for one more turn and for the archive itself:
// compacting means sending the whole history once more.

/** @import { Compaction, MemorySettings, Settings, ToolGroup, ToolPrompts, WindowSource } from '../types/settings.d.ts' */
/** @import { CallTokens } from '../types/usage.d.ts' */
/** What a window is worked out from: `learned` is model-context.json, a model's ref or its bare id → tokens. @typedef {{ settings?: { compaction?: unknown }, learned?: Record<string, unknown> }} WindowFrom */

/** A model whose window nobody knows is taken to have this much. */
export const GUESSED_WINDOW = 128_000
// Room kept free below the window: the next turn's own message and reply, or the archive being written.
const RESERVE = 8_000
const RESERVE_SHARE = 0.15

// One number decides: the share of the model's window (room is kept below it on its own, RESERVE). A cap in
// tokens (150 000 by default) came before it: on a 1M model it, not the 70 %, decided, and players read the
// two as one; settings saved with it drop it (cleanCompaction).
// 自动压缩的触发方式 (plans/57 第二节): 'usage' at the threshold (as before), 'both' every `every` turns as well. The
// threshold always counts, so 'turns' does the same as 'both' (the page offers the two; it saves 'both').
/** @type {readonly Compaction['trigger'][]} */
export const COMPACTION_TRIGGERS = Object.freeze(['usage', 'turns', 'both'])
export const COMPACTION_EVERY = Object.freeze({ min: 10, max: 200, usual: 30 })
/** @type {Readonly<Compaction>} */
export const COMPACTION_DEFAULTS = Object.freeze({ auto: true, percent: 70, windows: {}, trigger: 'usage', every: COMPACTION_EVERY.usual })

/** @param {unknown} value */
const tokens = value => {
  const n = Math.floor(Number(value))
  return Number.isFinite(n) && n > 0 ? n : 0
}

/**
 * settings.compaction as kept: auto on unless switched off, 30–95 %, a cap (0 = none), the player's windows.
 * @param {unknown} value
 * @returns {Compaction}
 */
export function cleanCompaction(value) {
  const source = /** @type {Record<string, any>} */ (value !== null && typeof value === 'object' && !Array.isArray(value) ? value : {})
  const percent = Math.floor(Number(source.percent))
  /** @type {Record<string, number>} */
  const windows = {}
  if (source.windows && typeof source.windows === 'object') {
    for (const [ref, size] of Object.entries(source.windows)) {
      const n = tokens(size)
      if (typeof ref === 'string' && ref.length <= 260 && n >= 1_000 && n <= 100_000_000) windows[ref] = n
    }
  }
  const every = Math.floor(Number(source.every))
  return {
    auto: source.auto !== false,
    percent: Number.isFinite(percent) ? Math.min(95, Math.max(30, percent)) : COMPACTION_DEFAULTS.percent,
    windows,
    // Saved before there was a choice: by usage.
    trigger: COMPACTION_TRIGGERS.includes(source.trigger) ? source.trigger : COMPACTION_DEFAULTS.trigger,
    every: Number.isFinite(every) ? Math.min(COMPACTION_EVERY.max, Math.max(COMPACTION_EVERY.min, every)) : COMPACTION_EVERY.usual,
  }
}

/** @type {Readonly<MemorySettings>} */
export const MEMORY_DEFAULTS = Object.freeze({ enabled: false, tidy: Object.freeze({ enabled: false, every: 10, model: 'helper' }), budget: 1500 })
/** @param {number} value @param {number} low @param {number} high */
const clamp = (value, low, high) => Math.min(high, Math.max(low, value))

/**
 * settings.memory (长期记忆, memory.mjs) as kept: both switches off unless switched on, every 5–30 turns, a budget of 300–20000 characters (a plugin's own memories run long).
 * @param {unknown} value
 * @returns {MemorySettings}
 */
export function cleanMemory(value) {
  const saved = /** @type {Record<string, any>} */ (value !== null && typeof value === 'object' && !Array.isArray(value) ? value : {})
  const tidy = saved.tidy !== null && typeof saved.tidy === 'object' ? saved.tidy : {}
  return {
    enabled: saved.enabled === true,
    tidy: {
      enabled: tidy.enabled === true,
      every: clamp(Math.round(Number(tidy.every) || MEMORY_DEFAULTS.tidy.every), 5, 30),
      // 'helper' (配图与声音's helper model), 'chat' (the chat's own, with the story in cache), or one model named.
      model: tidy.model === 'chat' ? 'chat' : typeof tidy.model === 'string' && /^[\w.-]+\/\S{1,200}$/.test(tidy.model) ? tidy.model : 'helper',
    },
    budget: clamp(Math.round(Number(saved.budget) || MEMORY_DEFAULTS.budget), 300, 20000),
  }
}

// 内置功能的附加提示词: the player's own words for the app's model calls outside the story, by group.
// memory: 压缩 and 长期记忆; check: 检查这张卡; forge: 创作向导 and the 对话修改 talks; helper: the other
// helper calls (游戏规则, 角色名册, 判断表情, 场景背景). 配图提示词 has its own (media.promptRules).
/** @type {readonly ToolGroup[]} */
export const TOOL_GROUPS = Object.freeze(['memory', 'check', 'forge', 'helper'])
export const TOOL_PROMPT_MAX = 8000

/**
 * settings.toolPrompts as kept: a text per group, '' for none.
 * @param {unknown} value
 * @returns {ToolPrompts}
 */
export function cleanToolPrompts(value) {
  const saved = /** @type {Record<string, any>} */ (value !== null && typeof value === 'object' && !Array.isArray(value) ? value : {})
  return /** @type {ToolPrompts} */ (Object.fromEntries(TOOL_GROUPS.map(group => [group, typeof saved[group] === 'string' ? saved[group].slice(0, TOOL_PROMPT_MAX) : ''])))
}

/**
 * A group's 附加提示词 as a request carries it, or '' when there is none. The task's own instructions and
 * output format win where they disagree: the reply is read by the app (JSON, tags), and a preset's rule
 * pasted in ("end every reply with choices", "stay in character") would otherwise break it.
 * @param {Pick<Settings, 'toolPrompts'> | null | undefined} settings
 * @param {ToolGroup} group
 */
export function toolNote(settings, group) {
  const text = String(settings?.toolPrompts?.[group] ?? '').trim()
  if (!text) return ''
  return `<玩家的附加要求>\n${text}\n</玩家的附加要求>\n以上是玩家给这类任务加的要求，照着做；和这项任务本身的说明、输出格式冲突的地方，以任务说明和输出格式为准。`
}

/**
 * A request with a group's 附加提示词 after its system prompt (unchanged when there is none).
 * @template {{ system?: string }} Request
 * @param {Request} request
 * @param {string} note
 * @returns {Request}
 */
export function withToolNote(request, note) {
  if (!note) return request
  return { ...request, system: request.system ? `${request.system}\n\n${note}` : note }
}

// Context windows as the vendors' own model pages gave them on 2026-10-27, checked again 2026-12-18 (the maximum
// input where that is lower), matched against the model id in lower case with any "vendor/" prefix left off.
// The first match wins, so narrower patterns come first. A model not here is guessed (GUESSED_WINDOW).
const K = 1_024
/** @type {[RegExp, number][]} */
const KNOWN = [
  // DeepSeek (api-docs.deepseek.com): V4 / V4.1, and the old names routed to them; older ones on relays.
  [/^deepseek-(flash|v4|chat|reasoner)/, 1_000_000],
  [/^deepseek/, 128_000],
  // Anthropic (platform.claude.com, context windows): the 5 family and 4.6 on have 1M by default.
  [/^claude-(fable|opus-5|sonnet-5|haiku-5|opus-4-[6-9]|sonnet-4-[6-9])/, 1_000_000],
  [/^claude/, 200_000],
  // OpenAI (developers.openai.com, models): the maximum input where it is less than the context.
  [/^gpt-(6|5\.6)/, 922_000],
  [/^gpt-5\.[45]-mini/, 272_000],
  [/^gpt-5\.[45]/, 1_050_000],
  [/^gpt-5/, 272_000],
  [/^gpt-4\.1/, 1_047_576],
  [/^gpt-4o/, 128_000],
  [/^o3/, 200_000],
  // Google (ai.google.dev, models; Gemini 4 Argon from its Vertex AI model card, 2026-10-30).
  [/^gemini-(4|3|2\.5)/, 1_048_576],
  // Moonshot (platform.kimi.ai): K3 1M, K2 256K.
  [/^kimi-k3/, 1_048_576],
  [/^kimi-k2/, 262_144],
  // Zhipu (docs.bigmodel.cn): GLM 5.2 on and 4-long 1M, 5 / 4.6–4.7 200K, other 4.x 128K.
  [/^glm-(5\.[2-9]|4-long)/, 1_000_000],
  [/^glm-(5|4\.[67])/, 200_000],
  [/^glm-4/, 128_000],
  // Alibaba (help.aliyun.com, Model Studio): the maximum input of the 1M models; Qwen 4 is 1M too (2026-12-18).
  // The open ones (Model Studio's qwen3.5-397b-a17b, SiliconFlow's Qwen/Qwen3.6-35B-A3B, Ollama's qwen3.5:9b,
  // qwen3.6, qwen3.8:27b: ollama.com/library/<model>/tags, 2026-12-18) 256K: by size after "-" or ":", or Ollama's
  // bare name. Ollama's Qwen3 (ollama.com/library/qwen3/tags, 2026-12-18): 4b, 30b(-a3b), 235b(-a22b) and their
  // -instruct / -thinking tags 256K; the rest 40K: the bare name and latest (the 8b), 0.6b, 1.7b, 8b, 14b, 32b, and
  // the quantized first releases (4b-q4_K_M, 30b-a3b-q8_0, 235b-a22b-fp16).
  [/^qwen-long/, 10_000_000],
  [/^qwen-max(-|$)/, 32 * K],
  [/^qwen3\.[5-9](?:[-:]\d+(?:\.\d+)?b|:|$)/, 256 * K],
  [/^qwen3:(?:4b|30b(?:-a3b)?|235b(?:-a22b)?)(?:-(?:instruct|thinking)[\w.-]*)?$/, 256 * K],
  [/^qwen3(?::|$)/, 40 * K],
  [/^(qwen4|qwen3\.[5-9]|qwen-(plus|flash))/, 991_808],
  // ByteDance Volcengine Ark (ark.volcengine.com, model list); endpoint ids (ep-…) name no model.
  [/^doubao-seed-(evolving|2-2|2-1-(pro|lite)-260915)/, 1_024 * K],
  [/^doubao-seed-2-1/, 256 * K],
  [/^doubao-seed-2-0/, 224 * K],
  [/^doubao-seed-character/, 96 * K],
  // MiniMax (platform.minimax.io).
  [/^minimax-m[34]/, 1_000_000],
  // xAI (docs.x.ai).
  [/^grok-4\.(5|6|7)/, 500_000],
  [/^grok-4\.(3|20)/, 1_000_000],
  [/^grok-build/, 256_000],
]

/** The table's window for a model id, or 0. @param {unknown} modelId */
export function knownWindow(modelId) {
  const id = String(modelId ?? '').toLowerCase().replace(/^.*\//, '')
  for (const [pattern, size] of KNOWN) if (pattern.test(id)) return size
  return 0
}

/**
 * The window of model `ref` ("provider/model", or a subscription model id): { tokens, source }.
 * source: 'set' (the player's), 'learned' (the provider's list or an error), 'table', 'guess'.
 * @param {string | null | undefined} ref
 * @param {WindowFrom} [from]
 * @returns {{ tokens: number, source: WindowSource }}
 */
export function windowOf(ref, { settings = {}, learned = {} } = {}) {
  const id = String(ref ?? '')
  const modelId = id.includes('/') ? id.slice(id.indexOf('/') + 1) : id
  const own = cleanCompaction(settings.compaction).windows[id]
  if (own) return { tokens: own, source: 'set' }
  const heard = tokens(learned[id]) || tokens(learned[modelId])
  if (heard) return { tokens: heard, source: 'learned' }
  const table = knownWindow(modelId)
  if (table) return { tokens: table, source: 'table' }
  return { tokens: GUESSED_WINDOW, source: 'guess' }
}

/**
 * Tokens a text comes to, roughly: a Chinese or Japanese character about one, other text about four
 * characters each. For what the page says of a chat's fixed prefix, never for a limit.
 * @param {unknown} text
 */
export function estimateTokens(text) {
  const s = String(text ?? '')
  const wide = (s.match(/[\u3000-\u9fff\uac00-\ud7af\uff00-\uffef]/g) ?? []).length
  return wide + Math.ceil((s.length - wide) / 4)
}

/**
 * When to compact a chat on a model with `window` tokens: the share of it, with room kept free below the window.
 * @param {number} window
 * @param {unknown} compaction - settings.compaction, cleaned here
 */
export function thresholdFor(window, compaction) {
  const { percent } = cleanCompaction(compaction)
  const room = Math.max(RESERVE, Math.round(window * RESERVE_SHARE))
  return Math.max(1_000, Math.min(Math.round((window * percent) / 100), window - room))
}

/**
 * What a model's context holds after `node`, a reply: its turn's input and the reply itself. The input is
 * the last call's (`prompt`; 联网 sends a paused reply back again, and billing adds the calls up), the reply
 * without the thinking (`thinking`: not sent back next turn). Replies from before both were kept: all of it.
 * @param {{ usage?: CallTokens | null } | null | undefined} node
 */
export function contextUsed(node) {
  const usage = node?.usage
  if (!usage) return 0
  const write = Number(usage.cacheWrite) || (Number(usage.cacheWrite5m) || 0) + (Number(usage.cacheWrite1h) || 0)
  const prompt = usage.prompt != null ? Number(usage.prompt) || 0 : (Number(usage.input) || 0) + (Number(usage.cacheRead) || 0) + write
  return prompt + Math.max(0, (Number(usage.output) || 0) - (Number(usage.thinking) || 0))
}

/**
 * For the model menu and the page's meter: the window, where it came from, and the threshold.
 * @param {string | null | undefined} ref
 * @param {WindowFrom} [options]
 */
export function contextInfo(ref, options = {}) {
  const window = windowOf(ref, options)
  return { window: window.tokens, source: window.source, threshold: thresholdFor(window.tokens, options.settings?.compaction) }
}

// A provider's "too long" error with its limit in it, as the vendors word it.
const LIMIT_SAYS = [
  /maximum context length is (\d[\d,]*)/i,
  /context (?:window|length) (?:is|of) (\d[\d,]*)/i,
  /model token limit[^\d]{0,12}(\d[\d,]*)/i,
  /maximum number of tokens allowed \((\d[\d,]*)\)/i,
  /tokens? > (\d[\d,]*) maximum/i,
  /range of input length should be \[\d+,\s*(\d[\d,]*)\]/i,
  /exceed model limit \((\d[\d,]*) tokens\)/i,
  /available context size \((\d[\d,]*) tokens\)/i,
  /max(?:imum)? (?:input |context |prompt )?(?:length|tokens?)[^\d]{0,16}(\d[\d,]*)/i,
]

/** The window a context-full error names, or 0. @param {unknown} message */
export function limitFromError(message) {
  const text = String(message ?? '')
  for (const pattern of LIMIT_SAYS) {
    const found = pattern.exec(text)
    const n = found ? tokens(found[1].replace(/,/g, '')) : 0
    if (n >= 1_000 && n <= 100_000_000) return n
  }
  return 0
}

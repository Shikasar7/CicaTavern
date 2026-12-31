// A story turn's request through the scripts on the player's page (a card's, a preset's, a global one) that listen for
// SillyTavern's own events around it: CHAT_COMPLETION_PROMPT_READY, GENERATE_AFTER_DATA, CHAT_COMPLETION_SETTINGS_READY.
// The request goes to the page that sent the turn, in SillyTavern's shape; its scripts change it in place, as they do
// there; what comes back is held to the same rules as a plugin's beforeRequest (transport-turn.mjs) and goes out this
// once. The page asks the player before a script may (web/app.js askRequestScripts). No answer in time, a page gone, an
// answer of another shape: the request goes as it was.
import { turnHooks } from './transport-turn.mjs'
import { msg } from './i18n.mjs'

/** How long the page has for all of its scripts (web/app.js gives each its own, shorter). */
export const PAGE_MS = 12_000
/** How long a plugin on the page has for the story archive of an automatic compaction (plans/91): it asks a model, most often. */
export const COMPACT_MS = 180_000
const isRecord = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value)

// SillyTavern's names for the kinds of service (chat_completion_source), as scripts tell them apart.
const SOURCES = { 'openai-completions': 'custom', 'openai-responses': 'openai', 'anthropic-messages': 'claude', 'google-generative': 'makersuite' }
export const sourceOf = api => SOURCES[api] ?? 'custom'

/** A hook's input as SillyTavern's generate_data: the system prompt is the first message, as it is there. */
export function toTavern({ system, messages, options }, { api, modelId, type }) {
  return {
    messages: [...(system ? [{ role: 'system', content: system }] : []), ...messages],
    model: modelId,
    stream: options.stream === true,
    max_tokens: options.maxTokens ?? undefined,
    chat_completion_source: sourceOf(api),
    custom_prompt_post_processing: '',
    type,
  }
}

const textOf = content => (Array.isArray(content) ? content.filter(part => part?.type === 'text').map(part => part.text).join('\n') : content)

/** What the page's scripts made of it, as a hook answers; null when it is not that shape. */
export function fromTavern(answer) {
  if (!isRecord(answer) || !Array.isArray(answer.messages) || !answer.messages.every(isRecord)) return null
  const first = answer.messages[0]
  const led = first?.role === 'system'
  const system = led ? textOf(first.content) : ''
  if (typeof system !== 'string') return null
  const out = { system, messages: led ? answer.messages.slice(1) : answer.messages }
  if (typeof answer.stream === 'boolean') out.options = { stream: answer.stream }
  if (answer.tools !== undefined && answer.tools !== null) {
    if (!Array.isArray(answer.tools)) return null
    // `{ type: 'function', function: { name, … } }`, as OpenAI has them; what is neither fails the check after.
    if (answer.tools.length) out.tools = answer.tools.map(tool => (isRecord(tool?.function) ? tool.function : tool))
  }
  const choice = answer.tool_choice
  if (choice !== undefined && choice !== null) out.toolChoice = isRecord(choice) && isRecord(choice.function) ? { name: choice.function.name } : choice
  return out
}

/**
 * @param request - as it is about to go to generateApi (after the plugins' hooks)
 * @param options.ask - (request, { canUseTools }) → Promise of the page's { request, by: [names], notes: [{ name, text }] }, or null
 * @param options.base - as turnHooks takes it
 * @param options.type - SillyTavern's word for the turn: 'normal', 'regenerate', 'continue'
 * @param options.canUseTools - whether tools a script adds can go to this model this turn
 * @param options.onNote - (name, text): the error log
 * @returns {Promise<null | { request, options, pluginTools: boolean, record: { by, system, history } }>} null: as it was
 */
export async function throughPage(request, { ask, base, how = {}, type = 'normal', canUseTools = false, onNote = () => {} }) {
  let input = null
  let given = null
  let refused = false
  // turnHooks' own reading and checking of a request, with the page in the place of the plugins: once to see what a
  // hook sees, once more with what the page answered.
  const chain = {
    names: [],
    has: name => name === 'beforeRequest',
    chain(name, start, inputOf, check) {
      if (!given) {
        input = inputOf(start, { name: '' })
        return { value: start, by: [] }
      }
      const next = check(given, start, { name: '' })
      refused = next === null
      return { value: next ?? start, by: [] }
    },
  }
  const turn = turnHooks(chain, { ...base, nativeTools: canUseTools, hasExternalTools: false, memoryLineage: null, wholeTools: true }, { onNote: (_name, text) => onNote('', text) })
  turn.before(request, how)
  const sent = toTavern(input, { api: base.providerApi, modelId: base.modelId, type })
  const answer = await ask(sent, { canUseTools }).catch(() => null)
  if (!answer) return null
  for (const note of Array.isArray(answer.notes) ? answer.notes.slice(0, 10) : []) onNote(String(note?.name ?? '').slice(0, 100), String(note?.text ?? '').slice(0, 500))
  if (!answer.request) return null
  const by = (Array.isArray(answer.by) ? answer.by : []).map(name => String(name).slice(0, 100)).slice(0, 20)
  const names = by.join('、') // i18n-ignore: the scripts' names
  given = fromTavern(answer.request)
  if (!given) {
    onNote(names, msg`改过的请求格式不对，这一次照原样发`)
    return null
  }
  // What such a script moves out of the messages into a tool would be lost with the tool: all of it, or none.
  if (given.tools?.length && !canUseTools) {
    onNote(names, msg`这一次不能带工具，脚本把内容放进了工具里，所以照原样发`)
    return null
  }
  const out = turn.before(request, how)
  if (refused) {
    onNote(names, msg`改过的请求格式不对或太长，这一次照原样发`)
    return null
  }
  const { system, history } = turn.record
  const streamed = out.options.stream !== undefined && out.options.stream !== base.stream
  if (!system && !history && !out.pluginTools && !streamed) return null
  return { request: out.request, options: streamed ? { stream: out.options.stream } : {}, pluginTools: Boolean(out.pluginTools), record: { by, system, history } }
}

/**
 * The page's side of one turn's stream: `ask` sends the request on it and waits for the page's answer (`answer`, from its
 * own POST), PAGE_MS at most; `close` when the stream goes. A stream that asks for something else than a request changed
 * says how long its page has (`waitMs`) and what the answer is when that runs out (`late`).
 */
export function createPageAsks({ newId, waitMs: usual = PAGE_MS }) {
  const waiting = new Map() // id → { chatId, settle }
  return {
    forStream({
      chatId, tell, onClose, waitMs = usual,
      late = () => ({ notes: [{ name: '', text: msg`页面上的脚本 ${Math.round(waitMs / 1000)} 秒没有改完请求，这一次照原样发` }] }),
    }) {
      let gone = false
      const own = new Set()
      onClose(() => {
        gone = true
        for (const id of own) waiting.get(id)?.settle(null)
      })
      return (request, { canUseTools } = {}) => new Promise(resolve => {
        if (gone) return resolve(null)
        const id = newId()
        const settle = value => {
          clearTimeout(timer)
          waiting.delete(id)
          own.delete(id)
          resolve(value)
        }
        const timer = setTimeout(() => settle(late()), waitMs)
        waiting.set(id, { chatId, settle })
        own.add(id)
        tell({ id, request, canUseTools })
      })
    },
    /** → whether it was waited for. */
    answer(chatId, id, value) {
      const one = waiting.get(id)
      if (!one || one.chatId !== chatId) return false
      one.settle(isRecord(value) ? value : null)
      return true
    },
  }
}

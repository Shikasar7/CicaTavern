// @ts-check
import { msg } from '../i18n.mjs'
import { estimateTokens } from '../context.mjs'
import { ENOUGH, addUsage, afterSearch, parseJson, pictureParts, readText, searchLog, sse, streamEnd } from './common.mjs'

export const ANTHROPIC_SMALL_MAX = 8192
// At most this many searches in one reply (Anthropic's max_uses).
const SEARCHES_PER_REPLY = 5
// Models that are not Claude, as relays name them behind the Anthropic API.
const OTHER_MODELS = /deepseek|kimi|moonshot|qwen|qwq|glm|zhipu|gemini|gemma|gpt|o[134]-|grok|minimax|doubao|seed|step|mimo|hunyuan|ernie|baichuan|yi-|llama|mistral|mixtral|command/i

/** The content of an assistant message with calls, for the Messages API: as the model wrote it this turn, thinking and all, or made anew. */
function anthropicCalls(message) {
  if (message.blocks) return message.blocks.filter(block => block?.type !== 'text' || block.text)
  return [...(message.content ? [{ type: 'text', text: message.content }] : []), ...message.calls.map(({ id, name, input }) => ({ type: 'tool_use', id, name, input }))]
}

/** A request's tool choice ('auto' | 'none' | 'required' | { name }) as the Messages API's tool_choice. */
/** A refusal as Anthropic tells it beside its stop_reason (`stop_details.type`), or null. */
const refusedBy = part => (part?.stop_details?.type === 'refusal' ? 'refusal' : null)
const toolChoiceOf = choice => (choice === 'auto' ? { type: 'auto' } : choice === 'none' ? { type: 'none' } : choice === 'required' ? { type: 'any' } : choice?.name ? { type: 'tool', name: choice.name } : undefined)

export function messagesBody(provider, modelId, { system, messages, maxTokens, ttl, stream, tools, toolChoice, search, common }) {
  // One breakpoint on the system prompt and one on the newest message: each
  // request reads the previous request's cached prefix and extends it. A message
  // marked `cache` (the newest one later turns will not rewrite) gets a third. So does
  // the `cacheHead` first characters of a message, what the next requests will start with word for word.
  // The newest message of the conversation itself: a paused reply sent back after it (its blocks) has none, nor do
  // the preset's after-history entries sent after it for this turn only (`tail`, engine.mjs turnMessages): the next
  // turn has them no more, so it reads the cache up to the turn's message.
  const last = messages.findLastIndex(m => !Array.isArray(m.content) && !m.tail && m.role !== 'tool' && !m.calls)
  const cache = ttl === '1h' ? { type: 'ephemeral', ttl: '1h' } : { type: 'ephemeral' }
  // Only Claude takes the breakpoints. Relays that put other models (DeepSeek, Kimi…) behind this
  // API cache by themselves, and some drop the system prompt when a message comes as marked blocks.
  const marked = !OTHER_MODELS.test(modelId)
  const blocks = (m, mark) => {
    const end = { type: 'text', text: m.content.slice(m.cacheHead ?? 0), ...(mark ? { cache_control: cache } : {}) }
    return m.cacheHead ? [{ type: 'text', text: m.content.slice(0, m.cacheHead), cache_control: cache }, end] : [end]
  }
  // Its pictures ahead of its words; the marks stay on the words, so the pictures are in what they cache.
  const pictures = m => (m.pictures ? pictureParts({ ...m, content: '' }, ({ type, data }) => ({ type: 'image', source: { type: 'base64', media_type: type, data } }), text => ({ type: 'text', text })) : [])
  return {
    model: modelId,
    max_tokens: maxTokens || ANTHROPIC_SMALL_MAX,
    // An empty text block is refused, so a request without a system prompt has no system field.
    ...(String(system ?? '').trim() ? { system: marked ? [{ type: 'text', text: system, cache_control: cache }] : system } : {}),
    messages: messages.map((m, i) => {
      const mark = i === last || m.cache
      if (m.calls) return { role: 'assistant', content: anthropicCalls(m) }
      if (m.role === 'tool') return { role: 'user', content: m.results.map(({ id, text, ok }, at) => ({ type: 'tool_result', tool_use_id: id, content: text, ...(ok === false ? { is_error: true } : {}), ...(marked && m.cache && at === m.results.length - 1 ? { cache_control: cache } : {}) })) }
      return marked && !Array.isArray(m.content) && (mark || m.cacheHead) ? { role: m.role, content: [...pictures(m), ...blocks(m, mark)] } : { role: m.role, content: m.pictures ? [...pictures(m), { type: 'text', text: m.content }] : m.content }
    }),
    stream,
    ...(search === 'anthropic' || tools ? { tools: [...(tools ?? []).map(({ name, description, parameters }) => ({ name, description, input_schema: parameters })), ...(search === 'anthropic' ? [{ type: 'web_search_20250305', name: 'web_search', max_uses: SEARCHES_PER_REPLY }] : [])] } : {}),
    ...(tools && toolChoiceOf(toolChoice) ? { tool_choice: toolChoiceOf(toolChoice) } : {}),
    ...common,
    ...(provider.extraBody ?? {}),
  }
}

/**
 * Anthropic counts thinking in output_tokens: its share, by the thinking text's length against the
 * answer's (a summarized or hidden thinking reads short, so this errs on keeping tokens as context).
 */
function withThinking(usage, thought, said) {
  if (!usage || !thought) return usage
  return { ...usage, thinking: Math.round((usage.output ?? 0) * (thought / (thought + Math.max(1, said)))) }
}

/**
 * An answer whose input is far less than its system prompt alone: the prompt never got there. Thrown before any
 * text shows; `late` (the stream over) says so instead.
 */
function checkSystemArrived(request, usage, { late = false } = {}) {
  if (!request.expectPrompt || !usage) return false
  const prompt = (usage.input ?? 0) + (usage.cacheRead ?? 0) + (usage.cacheWrite ?? 0)
  const lost = prompt > 0 && prompt < request.expectPrompt
  if (lost && !late) throw Object.assign(new Error('system prompt dropped'), { systemDropped: true })
  return lost
}

/** A web_search_tool_result block's pages (an error result has none). */
function searchResults(search, block) {
  for (const result of Array.isArray(block?.content) ? block.content : []) if (result?.type === 'web_search_result') search.found(result.url, result.title)
}

export async function anthropicMessages(provider, request, res) {
  let text = ''
  const usage = { input: 0, cacheRead: 0, cacheWrite: 0, output: 0 }
  let seenUsage = false
  let model = null
  let stopReason = null
  let reasoned = false
  const search = searchLog()
  let cut = 0
  let searches = 0
  const takeUsage = u => {
    if (!u) return
    seenUsage = true
    if (u.input_tokens != null) usage.input = u.input_tokens
    if (u.cache_read_input_tokens != null) usage.cacheRead = u.cache_read_input_tokens
    if (u.cache_creation_input_tokens != null) usage.cacheWrite = u.cache_creation_input_tokens
    if (u.output_tokens != null) usage.output = u.output_tokens
    if (u.server_tool_use?.web_search_requests != null) searches = u.server_tool_use.web_search_requests
  }
  const counted = () => {
    for (let n = search.log.count; n < searches; n++) search.searched()
    return search.result()
  }
  if (!/event-stream/.test(res.headers['content-type'] ?? '')) {
    const json = parseJson(await readText(res, 8 * 1024 * 1024)) ?? {}
    for (const block of json.content ?? []) {
      if (block.type === 'text') {
        text += block.text
        for (const cite of block.citations ?? []) search.cited(cite?.url, cite?.title)
      } else if (block.type === 'server_tool_use' && block.name === 'web_search') {
        search.searched()
        search.asked(block.input?.query)
      } else if (block.type === 'web_search_tool_result') {
        searchResults(search, block)
        cut = text.length
      }
    }
    const raw = text
    text = afterSearch(text, cut)
    takeUsage(json.usage)
    checkSystemArrived(request, usage)
    if (text) request.onDelta?.(text)
    reasoned = (json.content ?? []).some(b => /thinking/.test(b.type ?? ''))
    const reasoning = thinkingText(json.content)
    if (reasoning) request.onReasoning?.(reasoning)
    return { text, raw, cut, content: Array.isArray(json.content) ? json.content : [], ...toolUses(request, json.content), usage: seenUsage ? withThinking(usage, reasoning.length, raw.length) : null, model: json.model ?? null, stopReason: refusedBy(json) ?? json.stop_reason ?? null, reasoned, reasoning, search: counted() }
  }
  const toolInput = new Map() // block index → the search's input JSON as it streams
  // The reply's content blocks rebuilt from the stream (a paused one is sent back as it came: pause_turn).
  const blocks = []
  const inputs = new Map() // block index → a tool block's input JSON as it streams
  const into = (index, change) => {
    if (blocks[index]) change(blocks[index])
  }
  let ended = false
  const end = streamEnd(res)
  for await (const { data } of sse(res, request.onData, end)) {
    const json = parseJson(data)
    if (!json) continue
    if (json.type === 'message_stop') {
      ended = true
      end.said()
    }
    if (json.type === 'content_block_start' && json.content_block) {
      blocks[json.index] = structuredClone(json.content_block)
      if (/tool_use$/.test(json.content_block.type ?? '')) inputs.set(json.index, '')
    } else if (json.type === 'content_block_delta') {
      const d = json.delta ?? {}
      if (d.type === 'text_delta') into(json.index, b => { b.text = (b.text ?? '') + d.text })
      else if (d.type === 'thinking_delta') {
        // A later thinking block (after a search) starts a paragraph of its own on the page.
        const fresh = !blocks[json.index]?.thinking && thinkingText(blocks.slice(0, json.index))
        if (typeof d.thinking === 'string' && d.thinking) request.onReasoning?.(fresh ? `\n\n${d.thinking}` : d.thinking)
        into(json.index, b => { b.thinking = (b.thinking ?? '') + d.thinking })
      }
      else if (d.type === 'signature_delta') into(json.index, b => { b.signature = d.signature })
      else if (d.type === 'citations_delta' && d.citation) into(json.index, b => { b.citations = [...(b.citations ?? []), d.citation] })
      else if (d.type === 'input_json_delta' && inputs.has(json.index)) inputs.set(json.index, inputs.get(json.index) + (d.partial_json ?? ''))
    } else if (json.type === 'content_block_stop' && inputs.has(json.index)) {
      const typed = inputs.get(json.index)
      if (typed) into(json.index, b => { b.input = parseJson(typed) ?? b.input ?? {} })
      // Ended in the middle (the output limit): not whole.
      if (!typed || parseJson(typed)) inputs.delete(json.index)
    }
    if (json.type === 'message_start') {
      model = json.message?.model ?? null
      takeUsage(json.message?.usage)
      checkSystemArrived(request, usage)
    } else if (json.type === 'content_block_delta' && json.delta?.type === 'text_delta') {
      text += json.delta.text
      request.onDelta?.(json.delta.text)
    } else if (json.type === 'content_block_delta' && json.delta?.type === 'citations_delta') {
      search.cited(json.delta.citation?.url, json.delta.citation?.title)
    } else if (json.type === 'content_block_delta' && json.delta?.type === 'input_json_delta' && toolInput.has(json.index)) {
      toolInput.set(json.index, toolInput.get(json.index) + (json.delta.partial_json ?? ''))
    } else if (json.type === 'content_block_start' && json.content_block?.type === 'server_tool_use') {
      if (json.content_block.name === 'web_search') {
        search.searched()
        toolInput.set(json.index, '')
      }
    } else if (json.type === 'content_block_start' && json.content_block?.type === 'web_search_tool_result') {
      searchResults(search, json.content_block)
      cut = text.length
    } else if (json.type === 'content_block_stop' && toolInput.has(json.index)) {
      search.asked(parseJson(toolInput.get(json.index))?.query)
      toolInput.delete(json.index)
    } else if (json.type === 'content_block_start' && /thinking/.test(json.content_block?.type ?? '')) {
      reasoned = true
    } else if (json.type === 'message_delta') {
      takeUsage(json.usage)
      stopReason = refusedBy(json.delta) ?? refusedBy(json) ?? json.delta?.stop_reason ?? stopReason
    } else if (json.type === 'error') {
      throw new Error(json.error?.message ?? msg`生成失败`)
    }
    if (usage.input + usage.cacheRead + usage.cacheWrite > 0 && request.enough?.()) {
      stopReason = ENOUGH
      // The tokens written are told at the end, which is not waited for.
      usage.output = Math.max(usage.output, estimateTokens(text))
      break
    }
  }
  const reasoning = thinkingText(blocks)
  // A relay that counts nothing until the end (message_start all zeros) shows the lost system prompt only now, the text out.
  const systemDropped = Boolean(request.expectPrompt) && checkSystemArrived(request, usage, { late: true })
  return { text: afterSearch(text, cut), raw: text, cut, content: blocks.filter(Boolean), ...toolUses(request, blocks, inputs), usage: seenUsage ? withThinking(usage, reasoning.length, text.length) : null, model, stopReason, ended: ended || Boolean(stopReason), reasoned, reasoning, search: counted(), ...(systemDropped ? { systemDropped } : {}) }
}

/** The tool calls in Anthropic content; `open`: the blocks (by index) whose input never came whole. */
function toolUses(request, content, open = new Map()) {
  if (!request.tools) return {}
  const list = []
  for (const [index, block] of (Array.isArray(content) ? content : []).entries()) {
    if (block?.type !== 'tool_use') continue
    const whole = !open.has(index) && block.input && typeof block.input === 'object' && !Array.isArray(block.input)
    list.push({ id: String(block.id ?? ''), name: String(block.name ?? ''), input: whole ? block.input : {}, ...(whole ? {} : { bad: true }) })
  }
  return list.length ? { calls: list } : {}
}

/** The thinking blocks' text in Anthropic content, a paragraph each (a redacted one has none). */
function thinkingText(content) {
  return (Array.isArray(content) ? content : []).map(b => String(b?.thinking ?? '')).filter(Boolean).join('\n\n')
}

/** A reply that paused (pause_turn) and the rest the model wrote when given it back: one reply. */
export function joinPaused(first, rest) {
  const raw = first.raw + rest.raw
  const cut = rest.cut > 0 ? first.raw.length + rest.cut : first.cut
  const sources = [...(first.search?.sources ?? []), ...(rest.search?.sources ?? [])].filter((s, i, all) => all.findIndex(o => o.url === s.url) === i)
  const search = first.search || rest.search
    ? { count: (first.search?.count ?? 0) + (rest.search?.count ?? 0), queries: [...(first.search?.queries ?? []), ...(rest.search?.queries ?? [])].slice(0, 20), sources: sources.slice(0, 12) }
    : null
  return {
    ...rest,
    text: afterSearch(raw, cut),
    raw,
    cut,
    content: [...first.content, ...rest.content],
    usage: addUsage(first.usage, rest.usage),
    model: rest.model ?? first.model,
    reasoned: first.reasoned || rest.reasoned,
    reasoning: [first.reasoning, rest.reasoning].filter(Boolean).join('\n\n'),
    search,
  }
}

// How many times a reply paused mid-search is given back to carry on before it is kept as it is.
export const PAUSED_ROUNDS = 3

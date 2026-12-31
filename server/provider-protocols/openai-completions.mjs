// @ts-check
import { dataUrl, ENOUGH, errorMessage, parseJson, pictureParts, readText, searchLog, sse, streamEnd } from './common.mjs'
import { openaiUsage, thoughtTokens } from './openai-usage.mjs'

/** An assistant message for Chat Completions, with its calls and the thinking this pair gave with it. */
function openaiAssistant(message, pair, tools, thoughtBack) {
  const thought = message.thought?.by === pair ? message.thought : null
  return {
    role: 'assistant',
    content: message.content || (message.calls?.length ? null : message.content),
    ...(tools && thought ? { [thought.key]: thought.text } : tools && thoughtBack ? { reasoning_content: '' } : {}),
    ...(message.calls?.length ? { tool_calls: message.calls.map(({ id, name, input, extra }) => ({ ...(message.thought?.by === pair || message.by === pair ? extra : {}), id, type: 'function', function: { name, arguments: JSON.stringify(input) } })) } : {}),
  }
}
const contentOf = message => (message.pictures
  ? pictureParts(message, picture => ({ type: 'image_url', image_url: { url: dataUrl(picture) } }), text => ({ type: 'text', text }))
  : message.content)
const openaiMessages = (messages, pair, tools, thoughtBack) => messages.flatMap(m => (m.role === 'tool'
  ? m.results.map(({ id, text }) => ({ role: 'tool', tool_call_id: id, content: text }))
  : [m.role === 'assistant' && (tools || m.calls) ? openaiAssistant(m, pair, tools, thoughtBack) : { role: m.role, content: contentOf(m) }]))

/** A request's tool choice ('auto' | 'none' | 'required' | { name }) as Chat Completions' tool_choice. */
const toolChoiceOf = choice => (typeof choice === 'string' ? choice : choice?.name ? { type: 'function', function: { name: choice.name } } : undefined)

export function completionsBody(provider, modelId, { system, messages, tools, toolChoice, maxTokens, completionTokens = false, stream, common, pair, thoughtBack, vertexSafety, routerSafety }) {
  return {
    // Vertex AI's OpenAI-compatible address wants google/<model>: a provider switched back from the native type keeps bare IDs.
    model: vertexSafety && !modelId.includes('/') ? `google/${modelId}` : modelId,
    messages: [...(String(system ?? '').trim() ? [{ role: 'system', content: system }] : []), ...openaiMessages(messages, pair, tools, thoughtBack)],
    ...(tools ? { tools: tools.map(({ name, description, parameters }) => ({ type: 'function', function: { name, description, parameters } })) } : {}),
    ...(tools && toolChoiceOf(toolChoice) ? { tool_choice: toolChoiceOf(toolChoice) } : {}),
    stream,
    // Only beside a stream: some services refuse stream_options in a request that asks for none.
    ...(stream ? { stream_options: { include_usage: true } } : {}),
    ...(maxTokens ? { [completionTokens ? 'max_completion_tokens' : 'max_tokens']: maxTokens } : {}),
    ...common,
    ...(routerSafety ? { safety_settings: routerSafety } : {}),
    ...(provider.extraBody ?? {}),
    // Agent Platform's OpenAI-compatible address takes its safety settings in extra_body.google (beside what the
    // provider's own 额外参数 put there, which win).
    ...(vertexSafety ? { extra_body: { ...provider.extraBody?.extra_body, google: { safety_settings: vertexSafety, ...provider.extraBody?.extra_body?.google } } } : {}),
  }
}

/**
 * The thinking in an OpenAI-style message or delta: reasoning_content (GLM, DeepSeek, Kimi…), reasoning
 * (OpenRouter), or Gemini's thoughts (include_thoughts), which come as content marked as one.
 */
function thoughtText(part) {
  const said = isThought(part) ? part.content : part?.reasoning_content ?? part?.reasoning
  return typeof said === 'string' ? said : ''
}

const isThought = part => part?.extra_content?.google?.thought === true

// OpenRouter's web plugin answers with url_citation annotations (on the message, or on a delta).
function urlCitations(search, annotations) {
  for (const note of Array.isArray(annotations) ? annotations : []) {
    const cite = note?.url_citation ?? note
    if (note?.type === 'url_citation' || cite?.url) search.cited(cite.url, cite.title)
  }
}

/**
 * A model's own tool calls (request.tools) as they come, in pieces or whole: { id, name, input, extra?, bad? } each. `extra`:
 * what a service sends with one and wants back with it (Gemini's thought signature); `bad`: its arguments are not whole.
 */
function callLog() {
  const list = []
  return {
    take(pieces) {
      for (const piece of Array.isArray(pieces) ? pieces : []) {
        if (!piece || typeof piece !== 'object') continue
        // By its index; some services leave that out: a new id is then a new call.
        let at = Number.isInteger(piece.index) ? list.findIndex(item => item.index === piece.index) : list.findIndex(item => piece.id && item.id === piece.id)
        if (at < 0 && !Number.isInteger(piece.index) && !piece.id && list.length) at = list.length - 1
        if (at < 0) at = list.push({ index: piece.index, id: '', name: '', args: '', extra: {} }) - 1
        const item = list[at]
        const { index: _, id, type: __, function: fn, ...extra } = piece
        if (id) item.id = String(id)
        if (fn?.name && !item.name) item.name = String(fn.name)
        if (typeof fn?.arguments === 'string') item.args += fn.arguments
        else if (fn?.arguments && typeof fn.arguments === 'object') item.args = JSON.stringify(fn.arguments)
        Object.assign(item.extra, extra)
      }
    },
    result() {
      return list.filter(item => item.name).map(({ id, name, args, extra }) => {
        const input = args.trim() ? parseJson(args) : {}
        const whole = input && typeof input === 'object' && !Array.isArray(input)
        return { id, name, input: whole ? input : {}, ...(Object.keys(extra).length ? { extra } : {}), ...(whole ? {} : { bad: true }) }
      })
    },
  }
}

export async function openaiCompletions(provider, request, res) {
  const calls = callLog()
  // The field its thinking came in: the one it wants it back in (DeepSeek).
  let thoughtKey = null
  let ended = false
  let text = ''
  let usage = null
  let model = null
  let stopReason = null
  let reasoned = false
  let reasoning = ''
  const search = searchLog()
  if (!/event-stream/.test(res.headers['content-type'] ?? '')) {
    const json = parseJson(await readText(res, 8 * 1024 * 1024)) ?? {}
    const message = json.choices?.[0]?.message
    text = message?.content ?? ''
    reasoning = thoughtText(message)
    thoughtKey = thoughtField(message)
    calls.take(message?.tool_calls)
    if (reasoning) request.onReasoning?.(reasoning)
    if (text) request.onDelta?.(text)
    reasoned = Boolean(reasoning) || thoughtTokens(json.usage)
    urlCitations(search, message?.annotations)
    return { text, usage: openaiUsage(json.usage), model: json.model ?? null, stopReason: json.choices?.[0]?.finish_reason ?? null, reasoned, reasoning, search: search.result(), ...ownCalls(request, calls, thoughtKey, reasoning) }
  }
  const end = streamEnd(res)
  for await (const { data } of sse(res, request.onData, end)) {
    if (data === '[DONE]') {
      ended = true
      break
    }
    const json = parseJson(data)
    if (!json) continue
    if (json.error) throw new Error(errorMessage(JSON.stringify(json)))
    model ??= json.model ?? null
    if (json.usage) usage = openaiUsage(json.usage)
    if (thoughtTokens(json.usage)) reasoned = true
    const choice = json.choices?.[0]
    calls.take(choice?.delta?.tool_calls)
    const thought = thoughtText(choice?.delta)
    if (thought) {
      thoughtKey ??= thoughtField(choice.delta)
      reasoned = true
      reasoning += thought
      request.onReasoning?.(thought)
    }
    urlCitations(search, choice?.delta?.annotations)
    const delta = isThought(choice?.delta) ? null : choice?.delta?.content
    if (typeof delta === 'string' && delta) {
      text += delta
      request.onDelta?.(delta)
    }
    if (choice?.finish_reason) {
      stopReason = choice.finish_reason
      end.said()
    }
    if (usage && request.enough?.()) {
      stopReason = ENOUGH
      break
    }
  }
  return { text, usage, model, stopReason, ended: ended || Boolean(stopReason), reasoned, reasoning, search: search.result(), ...ownCalls(request, calls, thoughtKey, reasoning) }
}

const thoughtField = part => (isThought(part) ? null : typeof part?.reasoning_content === 'string' && part.reasoning_content ? 'reasoning_content' : typeof part?.reasoning === 'string' && part.reasoning ? 'reasoning' : null)

/** What a request with tools gets besides the text: the calls, and the thinking to be sent back with them. */
function ownCalls(request, calls, key, reasoning) {
  if (!request.tools) return {}
  const list = calls.result()
  return { ...(list.length ? { calls: list } : {}), ...(key && reasoning ? { thought: { key, text: reasoning } } : {}) }
}

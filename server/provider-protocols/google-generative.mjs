// @ts-check
import { ENOUGH, errorMessage, parseJson, pictureParts, readText, searchLog, sse, streamEnd } from './common.mjs'

// Gemini's thinking_level for each 努力程度 (Gemini 3; it has nothing above high).
export const GEMINI_LEVELS = { low: 'low', medium: 'medium', high: 'high', xhigh: 'high', max: 'high' }
// Gemini 2.x thinks to a token budget, where Gemini 3 takes a level.
const GEMINI_BUDGETS = { low: 1024, medium: 8192, high: 24576, xhigh: 24576, max: 24576 }

/**
 * 思考: 关闭 on Gemini's own API, as far as each model goes: none for Gemini 2.x Flash, the least the others take
 * (2.5 Pro thinks at least 128 tokens; Gemini 3 has no off, Flash goes down to minimal). geminiStops tells which stop.
 */
function geminiLeast(modelId) {
  if (/gemini-2\./i.test(modelId)) return { thinkingBudget: /flash/i.test(modelId) ? 0 : 128 }
  return { thinkingLevel: /flash/i.test(modelId) ? 'minimal' : 'low' }
}
export const geminiStops = modelId => /gemini-2\.[^/]*flash/i.test(modelId)

/**
 * The model as Gemini's own API names it in the address, without the `models/` its list puts before it, or the
 * `google/` (or `publishers/google/models/`) Vertex AI's OpenAI-compatible address and its Model Garden write.
 */
export const geminiModel = modelId => String(modelId).replace(/^(?:models\/|publishers\/google\/models\/|google\/)/, '')

// Gemini 3 and later refuse a function call in the history without its thought signature (a 400). One the API never
// made (another model's) goes with the value Google's docs give for that, as a last resort: "You can set
// `thought_signature` to `skip_thought_signature_validator`" (Vertex AI docs, thought signatures). Gemini 2.x asks for none.
export const SKIP_SIGNATURE = 'skip_thought_signature_validator'
const signsCalls = modelId => !/gemini-[12](?:\.|-)/i.test(geminiModel(modelId))

/**
 * The tool choice a request asks for (request.toolChoice: 'auto' | 'none' | 'required' | { name }) as Gemini's
 * toolConfig.functionCallingConfig: AUTO, NONE, or ANY (with allowedFunctionNames for one by name). null: its default.
 */
export function geminiToolConfig(choice, tools) {
  if (!choice || !tools?.length) return null
  if (choice === 'auto') return { functionCallingConfig: { mode: 'AUTO' } }
  if (choice === 'none') return { functionCallingConfig: { mode: 'NONE' } }
  if (choice === 'required') return { functionCallingConfig: { mode: 'ANY' } }
  const name = choice && typeof choice === 'object' ? String(choice.name ?? '') : ''
  return name && tools.some(tool => tool.name === name) ? { functionCallingConfig: { mode: 'ANY', allowedFunctionNames: [name] } } : null
}

/** A tool's result as Gemini takes it back: `response` is an object ({ output }, or { error } for a failed one). */
const responseOf = ({ text, ok }) => (ok === false ? { error: String(text ?? '') } : { output: String(text ?? '') })
const plainText = part => part && part.text !== undefined && !part.thought && !part.functionCall && !part.functionResponse

/**
 * The turns as Gemini's contents: one side's turns in a row joined (it wants them taking turns), an assistant message
 * with calls as the model's functionCall parts (each with the thought signature it came with), tool results as the
 * user's functionResponse parts, named by the call they answer, in the calls' order.
 */
function geminiContents(messages, modelId) {
  const contents = []
  const names = new Map()
  const add = (role, parts) => {
    const last = contents.at(-1)
    if (last?.role !== role) return void contents.push({ role, parts })
    for (const part of parts) {
      const end = last.parts.at(-1)
      if (plainText(part) && plainText(end)) end.text += `\n\n${part.text}`
      else last.parts.push(part)
    }
  }
  for (const m of messages) {
    if (m.role === 'tool') {
      add('user', (m.results ?? []).map(result => {
        const call = names.get(result.id)
        return { functionResponse: { ...(call?.own ? { id: String(result.id) } : {}), name: call?.name ?? 'tool', response: responseOf(result) } }
      }))
      continue
    }
    const role = m.role === 'assistant' ? 'model' : 'user'
    if (role === 'model' && m.calls?.length) {
      // Only the first of calls made together carries the signature.
      const signed = m.calls.some(call => call.extra?.thoughtSignature)
      const calls = m.calls.map((call, i) => {
        const own = call.extra?.geminiId === true
        names.set(call.id, { name: call.name, own })
        const signature = call.extra?.thoughtSignature ?? (!signed && i === 0 && signsCalls(modelId) ? SKIP_SIGNATURE : null)
        return { functionCall: { ...(own ? { id: String(call.id) } : {}), name: call.name, args: call.input && typeof call.input === 'object' ? call.input : {} }, ...(signature ? { thoughtSignature: signature } : {}) }
      })
      add('model', [...(typeof m.content === 'string' && m.content ? [{ text: m.content }] : []), ...calls])
      continue
    }
    add(role, m.pictures
      ? pictureParts(m, ({ type, data }) => ({ inlineData: { mimeType: type, data } }), text => ({ text }))
      : [{ text: typeof m.content === 'string' ? m.content : JSON.stringify(m.content) }])
  }
  return contents
}

/**
 * A request to Gemini's own API: the system prompt as systemInstruction, the turns as contents (geminiContents), the
 * thinking in its own words (`thoughts`: the thinking asked to be shown; 'nolevel', a model that refused the level), its
 * filters at their loosest. `tools` ([{ name, description, parameters }], JSON Schema) go as functionDeclarations with
 * parametersJsonSchema (Google's API reference: "Parameters in JSON Schema format"), `toolChoice` as toolConfig. Google
 * Search goes only without them: function declarations beside a built-in tool are a preview of Gemini 3 and later that
 * wants another calling mode, so the functions win (geminiDropsSearch says so).
 */
export function geminiBody(provider, modelId, { system, messages, maxTokens, effort, off = false, thoughts, search, safetySettings, tools, toolChoice }) {
  const contents = geminiContents(messages, modelId)
  const functions = tools?.length ? tools : null
  const toolConfig = geminiToolConfig(toolChoice, functions)
  const level = off ? geminiLeast(modelId) : effort && thoughts !== 'nolevel' ? (/gemini-2\./i.test(modelId) ? { thinkingBudget: GEMINI_BUDGETS[effort] } : { thinkingLevel: GEMINI_LEVELS[effort] }) : {}
  // A generationConfig in the provider's 额外参数 wins field by field (its thinkingConfig too), not as a whole.
  const extra = provider.extraBody ?? {}
  const extraConfig = extra.generationConfig && typeof extra.generationConfig === 'object' ? extra.generationConfig : {}
  const thinkingConfig = { ...(thoughts ? { includeThoughts: true } : {}), ...level, ...extraConfig.thinkingConfig }
  const generationConfig = {
    ...(maxTokens ? { maxOutputTokens: maxTokens } : {}),
    ...(provider.temperature !== null && provider.temperature !== undefined ? { temperature: provider.temperature } : {}),
    ...(provider.topP != null ? { topP: provider.topP } : {}),
    ...(provider.frequencyPenalty != null ? { frequencyPenalty: provider.frequencyPenalty } : {}),
    ...(provider.presencePenalty != null ? { presencePenalty: provider.presencePenalty } : {}),
    ...extraConfig,
    ...(Object.keys(thinkingConfig).length ? { thinkingConfig } : {}),
  }
  return {
    ...(String(system ?? '').trim() ? { systemInstruction: { parts: [{ text: system }] } } : {}),
    contents,
    ...(Object.keys(generationConfig).length ? { generationConfig } : {}),
    safetySettings,
    ...(functions
      ? { tools: [{ functionDeclarations: functions.map(({ name, description, parameters }) => ({ name, description: String(description ?? ''), parametersJsonSchema: parameters ?? { type: 'object', properties: {} } })) }] }
      : search === 'google' ? { tools: [{ google_search: {} }] } : {}),
    ...(toolConfig ? { toolConfig } : {}),
    ...extra,
    ...(Object.keys(generationConfig).length ? { generationConfig } : {}),
  }
}

/** Whether a request's Google Search is left out for its functions (geminiBody). */
export const geminiDropsSearch = (search, tools) => search === 'google' && Boolean(tools?.length)

/**
 * A functionCall part as the app keeps a call: the API's id where it gives one (Gemini 3 may; else one made up here,
 * not sent back), its args as the input, and the thought signature beside it on the part, kept to go back with it.
 */
function geminiCall(part, index) {
  const call = part.functionCall
  const own = typeof call.id === 'string' && call.id ? call.id : ''
  const args = call.args && typeof call.args === 'object' && !Array.isArray(call.args) ? call.args : null
  const extra = { ...(typeof part.thoughtSignature === 'string' && part.thoughtSignature ? { thoughtSignature: part.thoughtSignature } : {}), ...(own ? { geminiId: true } : {}) }
  return { id: own || `gemini_${Date.now().toString(36)}_${index}`, name: String(call.name ?? ''), input: args ?? {}, ...(Object.keys(extra).length ? { extra } : {}), ...(args || call.args === undefined ? {} : { bad: true }) }
}

/** Gemini's usageMetadata: its thinking (thoughtsTokenCount) is counted apart from the answer, so added in as output. */
function geminiUsage(meta) {
  if (!meta) return null
  const cached = meta.cachedContentTokenCount ?? 0
  const thinking = meta.thoughtsTokenCount ?? 0
  return { input: Math.max(0, (meta.promptTokenCount ?? 0) - cached), cacheRead: cached, cacheWrite: 0, output: (meta.candidatesTokenCount ?? 0) + thinking, ...(thinking > 0 ? { thinking } : {}) }
}

/**
 * Gemini's own API (streamGenerateContent?alt=sse): parts of the answer, the thoughts asked for (marked
 * `thought`), Google Search's queries and pages, and why it stopped. A prompt it refused says so in
 * promptFeedback.blockReason; MAX_TOKENS is called max_tokens here, as a cut-off answer is elsewhere.
 */
export async function geminiGenerate(provider, request, res) {
  let ended = true
  let text = ''
  let usage = null
  let model = null
  let stopReason = null
  let reasoned = false
  let reasoning = ''
  const search = searchLog()
  // The model's function calls (request.tools only), each whole in a part of its own.
  const calls = []
  const take = json => {
    if (json?.error) throw new Error(errorMessage(JSON.stringify(json)))
    model ??= json?.modelVersion ?? null
    if (json?.usageMetadata) usage = geminiUsage(json.usageMetadata)
    if (json?.promptFeedback?.blockReason) stopReason = json.promptFeedback.blockReason
    const candidate = json?.candidates?.[0]
    for (const part of candidate?.content?.parts ?? []) {
      if (part?.functionCall && request.tools) {
        calls.push(geminiCall(part, calls.length))
        continue
      }
      if (typeof part?.text !== 'string' || !part.text) continue
      if (part.thought) {
        reasoned = true
        reasoning += part.text
        request.onReasoning?.(part.text)
      } else {
        text += part.text
        request.onDelta?.(part.text)
      }
    }
    const grounding = candidate?.groundingMetadata
    for (const query of grounding?.webSearchQueries ?? []) search.asked(query)
    for (const chunk of grounding?.groundingChunks ?? []) search.found(chunk?.web?.uri, chunk?.web?.title)
    if (candidate?.finishReason) stopReason = candidate.finishReason === 'MAX_TOKENS' ? 'max_tokens' : candidate.finishReason
    if (usage?.thinking) reasoned = true
  }
  if (/event-stream/.test(res.headers['content-type'] ?? '')) {
    const end = streamEnd(res)
    for await (const { data } of sse(res, request.onData, end)) {
      take(parseJson(data))
      if (stopReason) end.said()
      if (usage && request.enough?.()) {
        stopReason = ENOUGH
        break
      }
    }
    ended = Boolean(stopReason)
  } else {
    // Without alt=sse (a relay that drops it) the whole answer comes as an array of the same pieces.
    const json = parseJson(await readText(res, 8 * 1024 * 1024))
    for (const piece of Array.isArray(json) ? json : [json ?? {}]) take(piece)
  }
  return { text, usage, model, stopReason, ended, reasoned, reasoning, search: search.result(), ...(calls.filter(call => call.name).length ? { calls: calls.filter(call => call.name) } : {}) }
}

// @ts-check
import { msg } from '../i18n.mjs'
import { afterSearch, dataUrl, parseJson, pictureParts, readText, searchLog, sse, streamEnd } from './common.mjs'
import { openaiUsage, thoughtTokens } from './openai-usage.mjs'

const contentOf = message => (message.pictures
  ? pictureParts(message, picture => ({ type: 'input_image', image_url: dataUrl(picture) }), text => ({ type: 'input_text', text }))
  : message.content)

/**
 * Whether the system prompt goes as a developer message at the head of `input` instead of in `instructions`. From
 * GPT-6.2 on, OpenAI puts `instructions` after `input`, where no cache reaches: the whole prompt at full price every
 * turn (guides/prompt-caching). Only at OpenAI's own address: another service may not take the role, and some relays
 * write their own prompt in where `instructions` is missing. Older models cache `instructions` as it is.
 */
export function systemInInput(provider, modelId) {
  if (!/^https?:\/\/(?:[a-z]+\.)?api\.openai\.com(?:[:/]|$)/i.test(provider.baseURL ?? '')) return false
  const [, major, minor = 0] = /(?:^|:)gpt-(\d+)(?:\.(\d+))?/i.exec(modelId) ?? []
  return Number(major) > 6 || (Number(major) === 6 && Number(minor) >= 2)
}

export function responsesBody(provider, modelId, { system, messages, maxTokens, stream, search, common }) {
  const said = Boolean(String(system ?? '').trim())
  const first = said && systemInInput(provider, modelId)
  return {
    model: modelId,
    ...(said && !first ? { instructions: system } : {}),
    input: [...(first ? [{ role: 'developer', content: system }] : []), ...messages.map(m => ({ role: m.role, content: contentOf(m) }))],
    stream,
    store: false,
    ...(search === 'openai' ? { tools: [{ type: 'web_search' }] } : {}),
    ...(maxTokens ? { max_output_tokens: maxTokens } : {}),
    ...common,
    ...(provider.extraBody ?? {}),
  }
}

/** The searches in a Responses output: web_search_call items (what was asked) and the pages the text cites. */
function responsesSearch(search, output) {
  for (const item of Array.isArray(output) ? output : []) {
    if (item?.type === 'web_search_call') {
      search.asked(item.action?.query)
      for (const source of item.action?.sources ?? []) search.found(source?.url, source?.title)
    }
    for (const part of item?.content ?? []) for (const note of part?.annotations ?? []) if (note?.type === 'url_citation') search.cited(note.url, note.title)
  }
}

export async function openaiResponses(provider, request, res) {
  let text = ''
  let usage = null
  let model = null
  let stopReason = null
  let reasoned = false
  let reasoning = ''
  const search = searchLog()
  let cut = 0
  if (!/event-stream/.test(res.headers['content-type'] ?? '')) {
    const json = parseJson(await readText(res, 8 * 1024 * 1024)) ?? {}
    // The reasoning items' summaries (or their full text, where a model gives it).
    reasoning = (json.output ?? [])
      .filter(item => item?.type === 'reasoning')
      .flatMap(item => [...(item.summary ?? []), ...(item.content ?? [])].map(part => String(part?.text ?? '')))
      .filter(Boolean)
      .join('\n\n')
    if (reasoning) request.onReasoning?.(reasoning)
    for (const item of json.output ?? []) {
      if (item.type === 'web_search_call') {
        search.searched()
        cut = text.length
      }
      for (const part of item.content ?? []) if (part.type === 'output_text') text += part.text
    }
    responsesSearch(search, json.output)
    text = afterSearch(text, cut)
    if (text) request.onDelta?.(text)
    reasoned = (json.output ?? []).some(item => item.type === 'reasoning') || thoughtTokens(json.usage)
    return { text, usage: openaiUsage(json.usage), model: json.model ?? null, stopReason: json.status ?? null, reasoned, reasoning, search: search.result() }
  }
  const end = streamEnd(res)
  for await (const { data } of sse(res, request.onData, end)) {
    const json = parseJson(data)
    if (!json) continue
    if (json.type === 'response.output_text.delta' && typeof json.delta === 'string') {
      text += json.delta
      request.onDelta?.(json.delta)
    } else if (json.type === 'response.output_item.added' && json.item?.type === 'web_search_call') {
      search.searched()
      cut = text.length
    } else if (json.type === 'response.output_text.annotation.added' && json.annotation?.type === 'url_citation') {
      search.cited(json.annotation.url, json.annotation.title)
    } else if (json.type === 'response.completed' || json.type === 'response.incomplete') {
      usage = openaiUsage(json.response?.usage)
      model = json.response?.model ?? model
      stopReason = json.response?.incomplete_details?.reason ?? json.response?.status ?? null
      if (thoughtTokens(json.response?.usage)) reasoned = true
      responsesSearch(search, json.response?.output)
      end.said()
    } else if (json.type === 'response.failed' || json.type === 'error') {
      throw new Error(json.response?.error?.message ?? json.message ?? json.error?.message ?? msg`生成失败`)
    } else if (json.type === 'response.created') {
      model = json.response?.model ?? model
    } else if (/^response\.reasoning/.test(json.type ?? '') || json.item?.type === 'reasoning') {
      reasoned = true
      // A summary part after another one starts a paragraph of its own.
      if (json.type === 'response.reasoning_summary_part.added' && reasoning) {
        reasoning += '\n\n'
        request.onReasoning?.('\n\n')
      } else if (/^response\.reasoning(_summary)?_text\.delta$/.test(json.type) && typeof json.delta === 'string') {
        reasoning += json.delta
        request.onReasoning?.(json.delta)
      }
    }
  }
  return { text: afterSearch(text, cut), usage, model, stopReason, ended: Boolean(stopReason), reasoned, reasoning, search: search.result() }
}

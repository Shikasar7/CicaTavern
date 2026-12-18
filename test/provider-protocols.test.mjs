// Black-box contracts for the four built-in wire protocols. Loopback only;
// no provider settings, model access or real credentials required.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { complete, providerError } from '../server/providers.mjs'

const delta = (index, value) => ({ type: 'content_block_delta', index, delta: value })
const start = (index, type, more = {}) => ({ type: 'content_block_start', index, content_block: { type, ...more } })
const usage = { input: 8, cacheRead: 2, cacheWrite: 0, output: 6, thinking: 2, prompt: 10 }
const calls = [{ id: 'c', name: 'find', input: { x: 1 } }]
const cases = {
  'openai-completions': {
    path: '/chat/completions', stop: 'tool_calls', tools: true, usage,
    parts: [
      { choices: [{ delta: { reasoning_content: 'q' } }] },
      { choices: [{ delta: { content: 'a', tool_calls: [{ index: 0, id: 'c', function: { name: 'find', arguments: '{"x":' } }] } }] },
      { choices: [{ delta: { content: 'b', tool_calls: [{ index: 0, function: { arguments: '1}' } }] }, finish_reason: 'tool_calls' }] },
      { choices: [], usage: { prompt_tokens: 10, prompt_tokens_details: { cached_tokens: 2 }, completion_tokens: 6, completion_tokens_details: { reasoning_tokens: 2 } } },
      '[DONE]',
    ],
    error: { error: { message: 'fixture error' } },
  },
  'openai-responses': {
    path: '/responses', stop: 'max_output_tokens', usage,
    parts: [
      { type: 'response.reasoning_summary_text.delta', delta: 'q' },
      { type: 'response.output_text.delta', delta: 'a' },
      { type: 'response.output_text.delta', delta: 'b' },
      { type: 'response.incomplete', response: { incomplete_details: { reason: 'max_output_tokens' }, usage: { input_tokens: 10, input_tokens_details: { cached_tokens: 2 }, output_tokens: 6, output_tokens_details: { reasoning_tokens: 2 } } } },
    ],
    error: { type: 'response.failed', response: { error: { message: 'fixture error' } } },
  },
  'google-generative': {
    path: '/models/fixture:streamGenerateContent?alt=sse', stop: 'max_tokens', usage,
    parts: [
      { candidates: [{ content: { parts: [{ thought: true, text: 'q' }, { text: 'a' }] } }] },
      { candidates: [{ content: { parts: [{ text: 'b' }] }, finishReason: 'MAX_TOKENS' }], usageMetadata: { promptTokenCount: 10, cachedContentTokenCount: 2, candidatesTokenCount: 4, thoughtsTokenCount: 2 } },
    ],
    error: { error: { message: 'fixture error' } },
  },
  'anthropic-messages': {
    path: '/v1/messages', stop: 'tool_use', tools: true, usage: { ...usage, cacheWrite: 3, prompt: 13 },
    parts: [
      { type: 'message_start', message: { usage: { input_tokens: 8, cache_read_input_tokens: 2, cache_creation_input_tokens: 3 } } },
      start(0, 'thinking'), delta(0, { type: 'thinking_delta', thinking: 'q' }),
      start(1, 'text'), delta(1, { type: 'text_delta', text: 'a' }), delta(1, { type: 'text_delta', text: 'b' }),
      start(2, 'tool_use', { id: 'c', name: 'find' }),
      delta(2, { type: 'input_json_delta', partial_json: '{"x":' }), delta(2, { type: 'input_json_delta', partial_json: '1}' }),
      { type: 'content_block_stop', index: 2 },
      { type: 'message_delta', delta: { stop_reason: 'tool_use' }, usage: { output_tokens: 6 } },
      { type: 'message_stop' },
    ],
    error: { type: 'error', error: { message: 'fixture error' } },
  },
}

async function fixture(t, api, frames, status = 200) {
  const requests = []
  const server = createServer((req, res) => {
    req.resume()
    requests.push(req.url)
    if (status !== 200) {
      res.writeHead(status, { 'content-type': 'application/json' })
      return res.end(JSON.stringify({ error: { message: 'fixture error' } }))
    }
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    for (const frame of frames) res.write('data: ' + (typeof frame === 'string' ? frame : JSON.stringify(frame)) + '\r\n\r\n')
    res.end()
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => { server.closeAllConnections(); server.close() })
  const provider = { api, id: api, name: 'fixture', baseURL: 'http://127.0.0.1:' + server.address().port, proxy: 'direct' }
  const events = []
  const run = () => complete(provider, 'fixture', {
    system: 'test', messages: [{ role: 'user', content: 'test' }], maxTokens: 42,
    tools: cases[api].tools ? [{ name: 'find', description: 'test', parameters: { type: 'object' } }] : undefined,
    onDelta: s => events.push('text:' + s), onReasoning: s => events.push('thought:' + s),
  })
  return { run, provider, events, requests }
}

for (const [api, spec] of Object.entries(cases)) {
  test(api + ': text, thinking, tools, accounting and end signal', async t => {
    const { run, requests, events } = await fixture(t, api, spec.parts)
    const result = await run()
    assert.deepEqual(events, ['thought:q', 'text:a', 'text:b'])
    assert.equal(result.text, 'ab')
    assert.equal(result.reasoning, 'q')
    assert.equal(result.reasoned, true)
    assert.equal(result.stopReason, spec.stop)
    assert.equal(result.truncated, spec.stop.startsWith('max_'))
    assert.equal(result.ended, true)
    assert.deepEqual(result.calls, spec.tools ? calls : undefined)
    assert.deepEqual(result.usage, spec.usage)
    assert.deepEqual(requests, [spec.path])
  })
  test(api + ': no replay on a mid-stream error or silent EOF', async t => {
    const partial = spec.parts.slice(0, api === 'anthropic-messages' ? 5 : api === 'google-generative' ? 1 : 2)
    const failed = await fixture(t, api, [...partial, spec.error])
    await assert.rejects(failed.run(), /fixture error/)
    const interrupted = await fixture(t, api, partial)
    const result = await interrupted.run()
    assert.equal(result.ended, false)
    assert.equal(result.text, 'a')
    for (const item of [failed, interrupted]) {
      assert.deepEqual(item.events, ['thought:q', 'text:a'])
      assert.deepEqual(item.requests, [spec.path])
    }
  })
  test(api + ': HTTP errors retain status and provider-facing diagnosis', async t => {
    const { run, provider, requests } = await fixture(t, api, [], 401)
    await assert.rejects(run(), error => {
      assert.equal(error.providerStatus, 401)
      assert.match(providerError(provider, error), /API Key/)
      assert.match(error.message, /fixture error/)
      return true
    })
    assert.deepEqual(requests, [spec.path])
  })
}

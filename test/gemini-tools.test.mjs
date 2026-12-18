// Gemini's own API with tools (plans/53 第 1 节; provider-protocols/google-generative.mjs): what goes out, and the
// calls read back, whole and as a stream. Checked against Google's docs (the API reference's FunctionDeclaration,
// FunctionCallingConfig, Part.thoughtSignature; Vertex AI's thought signatures page).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Readable } from 'node:stream'
import { geminiBody, geminiGenerate, geminiToolConfig, SKIP_SIGNATURE } from '../server/provider-protocols/google-generative.mjs'

const tools = [{ name: 'look', description: '看', parameters: { type: 'object', properties: { at: { type: 'string' } }, required: ['at'], additionalProperties: false } }, { name: 'go', description: '走', parameters: { type: 'object', properties: {} } }]
const body = (options, modelId = 'gemini-3-pro') => geminiBody({}, modelId, { system: '系统', messages: [{ role: 'user', content: '你好' }], safetySettings: [], ...options })

test('tools as functionDeclarations with their JSON Schema; no tools, none', () => {
  const sent = body({ tools })
  assert.deepEqual(sent.tools, [{ functionDeclarations: [
    { name: 'look', description: '看', parametersJsonSchema: tools[0].parameters },
    { name: 'go', description: '走', parametersJsonSchema: { type: 'object', properties: {} } },
  ] }])
  assert.equal(sent.toolConfig, undefined)
  assert.equal(body({}).tools, undefined)
  assert.deepEqual(body({}).systemInstruction, { parts: [{ text: '系统' }] })
})

test('toolChoice as functionCallingConfig', () => {
  assert.deepEqual(body({ tools, toolChoice: 'auto' }).toolConfig, { functionCallingConfig: { mode: 'AUTO' } })
  assert.deepEqual(body({ tools, toolChoice: 'none' }).toolConfig, { functionCallingConfig: { mode: 'NONE' } })
  assert.deepEqual(body({ tools, toolChoice: 'required' }).toolConfig, { functionCallingConfig: { mode: 'ANY' } })
  assert.deepEqual(body({ tools, toolChoice: { name: 'go' } }).toolConfig, { functionCallingConfig: { mode: 'ANY', allowedFunctionNames: ['go'] } })
  assert.equal(geminiToolConfig({ name: 'nope' }, tools), null, 'a tool it was not given')
  assert.equal(geminiToolConfig('auto', null), null, 'no tools, no choice')
})

test('with Google Search: the functions win, the search is left out; alone, the search goes', () => {
  assert.deepEqual(body({ tools, search: 'google' }).tools.map(tool => Object.keys(tool)[0]), ['functionDeclarations'])
  assert.deepEqual(body({ search: 'google' }).tools, [{ google_search: {} }])
})

test('the safety settings and thinking stay as they were beside tools', () => {
  const sent = geminiBody({}, 'gemini-3-pro', { system: '', messages: [{ role: 'user', content: 'x' }], safetySettings: [{ category: 'c', threshold: 'OFF' }], effort: 'high', thoughts: 'full', tools })
  assert.deepEqual(sent.safetySettings, [{ category: 'c', threshold: 'OFF' }])
  assert.deepEqual(sent.generationConfig.thinkingConfig, { includeThoughts: true, thinkingLevel: 'high' })
})

test('the history: calls as the model\'s functionCall parts with their signatures, results as the user\'s functionResponse', () => {
  const messages = [
    { role: 'user', content: '看看' },
    { role: 'assistant', content: '我看。', calls: [{ id: 'a1', name: 'look', input: { at: '门' }, extra: { thoughtSignature: 'U0lH' } }, { id: 'a2', name: 'go', input: {} }] },
    { role: 'tool', results: [{ id: 'a1', text: '一扇门', ok: true }, { id: 'a2', text: '走不了', ok: false }] },
    { role: 'user', content: '然后呢' },
  ]
  const { contents } = body({ messages, tools })
  assert.deepEqual(contents, [
    { role: 'user', parts: [{ text: '看看' }] },
    { role: 'model', parts: [{ text: '我看。' }, { functionCall: { name: 'look', args: { at: '门' } }, thoughtSignature: 'U0lH' }, { functionCall: { name: 'go', args: {} } }] },
    { role: 'user', parts: [{ functionResponse: { name: 'look', response: { output: '一扇门' } } }, { functionResponse: { name: 'go', response: { error: '走不了' } } }, { text: '然后呢' }] },
  ])
})

test('a call with no signature (another model\'s): Gemini 3 gets the documented skip value on the first, Gemini 2 none', () => {
  const messages = [{ role: 'user', content: 'x' }, { role: 'assistant', content: '', calls: [{ id: 'a', name: 'go', input: {} }, { id: 'b', name: 'go', input: {} }] }, { role: 'tool', results: [{ id: 'a', text: '1' }, { id: 'b', text: '2' }] }]
  const parts = modelId => body({ messages, tools }, modelId).contents[1].parts.map(part => part.thoughtSignature ?? null)
  assert.deepEqual(parts('gemini-3-pro'), [SKIP_SIGNATURE, null])
  assert.equal(SKIP_SIGNATURE, 'skip_thought_signature_validator')
  assert.deepEqual(parts('gemini-2.5-flash'), [null, null])
  assert.deepEqual(parts('models/gemini-2.0-flash'), [null, null])
})

/** A response as geminiGenerate reads one: whole JSON, or a stream of `data:` lines. */
function reply(frames, stream) {
  const text = stream ? frames.map(frame => `data: ${JSON.stringify(frame)}\n\n`).join('') : JSON.stringify(frames)
  return Object.assign(Readable.from([Buffer.from(text)]), { headers: { 'content-type': stream ? 'text/event-stream' : 'application/json' } })
}

test('read whole: text and calls together; the id and signature kept to go back', async () => {
  const shown = []
  const result = await geminiGenerate({}, { tools, onDelta: delta => shown.push(delta) }, reply({ candidates: [{ content: { parts: [{ text: '好，' }, { functionCall: { id: 'x9', name: 'look', args: { at: '窗' } }, thoughtSignature: 'c2ln' }, { functionCall: { name: 'go' } }] }, finishReason: 'STOP' }] }, false))
  assert.equal(result.text, '好，')
  assert.deepEqual(shown, ['好，'])
  assert.equal(result.stopReason, 'STOP')
  assert.deepEqual(result.calls[0], { id: 'x9', name: 'look', input: { at: '窗' }, extra: { thoughtSignature: 'c2ln', geminiId: true } })
  assert.equal(result.calls[1].name, 'go')
  assert.deepEqual(result.calls[1].input, {})
  assert.match(result.calls[1].id, /^gemini_/)
  assert.equal(result.calls[1].extra, undefined)
  // Made up here: not sent back as Gemini's.
  const sent = body({ messages: [{ role: 'user', content: 'x' }, { role: 'assistant', content: '', calls: result.calls }, { role: 'tool', results: result.calls.map(call => ({ id: call.id, text: 'ok' })) }], tools })
  assert.deepEqual(sent.contents[1].parts.map(part => part.functionCall.id ?? null), ['x9', null])
  assert.deepEqual(sent.contents[2].parts.map(part => part.functionResponse.id ?? null), ['x9', null])
})

test('read as a stream: a call in a later chunk than the text; args not an object is not whole', async () => {
  const result = await geminiGenerate({}, { tools }, reply([
    { candidates: [{ content: { parts: [{ text: '我' }] } }] },
    { candidates: [{ content: { parts: [{ text: '去。' }, { functionCall: { name: 'go', args: {} }, thoughtSignature: 'YQ==' }] } }] },
    { candidates: [{ content: { parts: [{ functionCall: { name: 'look', args: 'oops' } }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 3, candidatesTokenCount: 2 } },
  ], true))
  assert.equal(result.text, '我去。')
  assert.deepEqual(result.calls.map(call => [call.name, call.bad ?? false]), [['go', false], ['look', true]])
  assert.equal(result.calls[0].extra.thoughtSignature, 'YQ==')
  assert.equal(result.ended, true)
})

test('without tools asked, a stray functionCall is no call', async () => {
  const result = await geminiGenerate({}, {}, reply({ candidates: [{ content: { parts: [{ text: '嗯' }, { functionCall: { name: 'go', args: {} } }] }, finishReason: 'STOP' }] }, false))
  assert.equal(result.calls, undefined)
  assert.equal(result.text, '嗯')
})

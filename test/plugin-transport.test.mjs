// 插件请求钩子 (plans/53 第 2、3 节): the ability `transport` (scan, permission, kept per device), the server's sandbox
// (CicaTavern.transport.register), beforeRequest / afterResponse along a story turn, 流式替换, a plugin's own tools,
// and 断流补救 (onInterrupted).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtemp, rm, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { createStore } from '../server/store.mjs'
import { normalizeCard } from '../server/cards.mjs'
import { memoryReasoning, nativeTools, normalizeProvider } from '../server/providers.mjs'
import { registersTransport, scriptKind } from '../server/helper-scripts.mjs'
import { ABILITIES, ASKED, scanCard, scanPieces } from '../server/workshop/scan.mjs'
import { createPlugins, scanPlugin, cleanPluginFile } from '../server/plugins.mjs'
import { HIDDEN_RESULT, MAX_TRANSPORT_RESCUES, checkMessages, failureOf, turnHooks } from '../server/transport-turn.mjs'
import { geminiBody } from '../server/provider-protocols/google-generative.mjs'
import { KEPT_BOXES, createTransport } from '../server/transport.mjs'

// ─── The scan ───────────────────────────────────────────────────────────────

const HOOK = 'CicaTavern.transport.register({ beforeRequest(ctx) { return { system: ctx.system } } })'
const pluginWith = (...codes) => cleanPluginFile({ format: 'cicatavern-plugin', version: 1, name: '钩子', scripts: codes.map((content, i) => ({ name: `s${i}`, content })) })

test('scan: a plugin calling CicaTavern.transport.register has `transport`, by the whole name only', () => {
  assert.ok(ABILITIES.includes('transport'))
  assert.ok(ASKED.includes('transport'), 'asked on use, its grant reset when an update brings it')
  assert.deepEqual(scanPlugin(pluginWith(HOOK)).uses, ['transport'])
  assert.equal(scanPlugin(pluginWith(HOOK)).server, 1, 'it runs on the server')
  assert.ok(scanPlugin(pluginWith('CicaTavern?.transport?.register?.({ afterResponse: c => c.text })')).uses.includes('transport'), 'optional chaining')
  assert.ok(scanPlugin(pluginWith("CicaTavern['transport']['register']({})")).uses.includes('transport'), 'names in brackets')
  for (const code of [
    '// CicaTavern.transport.register({}) 以后再做',
    '/* CicaTavern.transport.register({ beforeRequest() {} }) */ console.log(1)',
    'const transport = { register() {} }; transport.register({})',
    "toastr.info('CicaTavern.transport.register(...) 只在服务器上')",
    'const text = `CicaTavern.transport.register({})`',
    'window.transport = 1; CicaTavern.transportRegister({})',
  ]) assert.ok(!scanPlugin(pluginWith(code)).uses.includes('transport'), code)
  assert.equal(registersTransport(HOOK), true)
  assert.equal(scriptKind('x', HOOK), 'transport')
  // Read as code is read: a regular expression with a quote or a slash in it, a division, a template's ${…}, ?.[…].
  for (const code of [
    'const re = /"/; CicaTavern.transport.register({})',
    "const re = /[/']x/g; CicaTavern.transport.register({})",
    'const half = total / 2; CicaTavern.transport.register({}) // a/b',
    'if (ok) return /\\//.test(s); CicaTavern.transport.register({})',
    "CicaTavern?.['transport']?.['register']?.({})",
    'const s = `${CicaTavern.transport.register({})}`',
    "const s = '\\''; CicaTavern.transport.register({})",
  ]) assert.equal(registersTransport(code), true, code)
  for (const code of [
    'const re = /CicaTavern.transport.register\\(/',
    "const s = `${'CicaTavern.transport.register()'}`",
    'const s = `a ${b} CicaTavern.transport.register()`',
    'x = a / b / c; const t = "CicaTavern.transport.register()"',
  ]) assert.equal(registersTransport(code), false, code)
})

test('scan: a card\'s or a preset\'s same code is not one (only plugins)', () => {
  const card = { spec: 'chara_card_v2', data: { name: '卡', first_mes: 'hi', extensions: { tavern_helper: { scripts: [{ type: 'script', enabled: true, name: 'a', id: 'a', content: HOOK }] } } } }
  assert.ok(!scanCard(card).uses.includes('transport'))
  assert.equal(scanCard(card).server, 0, 'a card\'s request hooks run nowhere')
  assert.ok(!scanPieces([{ where: 'script', name: 'a', code: HOOK }]).uses.includes('transport'), 'a preset (or anything but a plugin)')
  assert.ok(scanPieces([{ where: 'script', name: 'a', code: HOOK }], { plugin: true }).uses.includes('transport'))
  assert.ok(!scanPieces([{ where: 'page', name: 'panel', code: `<script>${HOOK}</script>` }], { plugin: true }).uses.includes('transport'), 'a page is not where it runs')
})

// ─── Unit: what a hook may give back ───────────────────────────────────────

test('messages a hook gives back: roles, contents and calls checked, no more than twice as long plus 200,000', () => {
  const original = [{ role: 'user', content: '你好' }]
  assert.deepEqual(checkMessages([{ role: 'user', content: '改了', cache: true }], original), [{ role: 'user', content: '改了' }])
  assert.equal(checkMessages([{ role: 'boss', content: 'x' }], original), null)
  assert.equal(checkMessages([{ role: 'user', content: 3 }], original), null)
  assert.equal(checkMessages([], original), null)
  assert.equal(checkMessages('x', original), null)
  assert.equal(checkMessages([{ role: 'user', content: 'x'.repeat(200_100) }], original), null)
  assert.ok(checkMessages([{ role: 'user', content: [{ type: 'text', text: 'a' }] }], original))
  assert.ok(checkMessages([{ role: 'assistant', content: '', calls: [{ id: 'a', name: 'f', input: {} }] }, { role: 'tool', results: [{ id: 'a', text: 'ok' }] }], original))
  assert.ok(checkMessages([{ role: 'assistant', calls: [{ id: 'a', name: 'f' }] }, { role: 'tool', results: [{ id: 'a', text: 'ok' }] }], original), 'calls without words')
  assert.equal(checkMessages([{ role: 'user' }], original), null, 'a message with no content')
  assert.equal(checkMessages([{ role: 'tool', results: [{ id: 'z', text: 'ok' }] }], original), null, 'results of no call before them')
  assert.equal(checkMessages([{ role: 'user', content: [{ type: 'file', file_id: 'x' }] }], original), null, 'a part of a kind it made up')
  const image = { type: 'image_url', image_url: { url: 'data:image/png;base64,AA' } }
  assert.ok(checkMessages([{ role: 'user', content: [image, { type: 'text', text: '看' }] }], [{ role: 'user', content: [image] }]), 'one the app gave it')
})

test('an error as a hook sees it: its kind and the app\'s words, never the provider\'s', () => {
  const said = failureOf({ message: 'connect 127.0.0.1:1234 x-api-key: demo1234', status: 502, providerStatus: 503 })
  assert.deepEqual(said, { errorType: 'server', errorMessage: '供应商那边出错了（503）' })
  assert.equal(failureOf({ message: 'x', status: 502 }).errorType, 'network')
  assert.equal(failureOf({ message: 'x', status: 502, gaveUp: true }).errorType, 'timeout')
  assert.equal(failureOf({ message: 'x', status: 502, empty: true }).errorType, 'empty')
  assert.deepEqual(failureOf(null), { errorType: null, errorMessage: '' })
})

/** A stand-in for transport.forTurn's answer, its hooks plain functions here. */
function fakeHooks(list) {
  const having = name => list.filter(one => one[name])
  return {
    names: list.map(one => one.name),
    has: name => having(name).length > 0,
    chain(name, start, inputOf, check) {
      let current = start
      const by = []
      for (const one of having(name)) {
        const next = check(one[name](inputOf(current)), current, { name: one.name })
        if (next === null) continue
        if (next !== current) by.push(one.name)
        current = next
      }
      return { value: current, by }
    },
    first(name, input, check) {
      for (const one of having(name)) {
        const value = check(one[name](input), { name: one.name })
        if (value) return { value, plugin: one.name }
      }
      return null
    },
  }
}
const BASE = { chatId: 'c', providerApi: 'openai-completions', modelId: 'm', stream: true, hasExternalTools: false, nativeTools: true, thinkingOff: false, effort: null }

test('beforeRequest along the chain: each gets what the one before made; tools merge, the last toolChoice wins, rules join', () => {
  const seen = []
  const hooks = turnHooks(fakeHooks([
    { name: 'A', beforeRequest: ctx => (seen.push(ctx.system), { system: `${ctx.system}+A`, tools: [{ name: 'f', parameters: { type: 'object' } }], toolChoice: 'auto', streamReplaceRules: [['a', 'b']] }) },
    { name: 'B', beforeRequest: ctx => (seen.push(ctx.system), { system: `${ctx.system}+B`, tools: [{ name: 'g' }], toolChoice: { name: 'g' }, streamReplaceRules: [['c', 'd']], preserveTags: ['UpdateVariable'], options: { stream: false, effort: 'nope' } }) },
  ]), BASE)
  const { request, replace, options, pluginTools } = hooks.before({ system: 'S', messages: [{ role: 'user', content: 'u', cache: true }] })
  assert.deepEqual(seen, ['S', 'S+A'])
  assert.equal(request.system, 'S+A+B')
  assert.deepEqual(request.tools.map(tool => tool.name), ['f', 'g'])
  assert.deepEqual(request.toolChoice, { name: 'g' })
  assert.deepEqual(replace.rules, [['a', 'b'], ['c', 'd']])
  assert.deepEqual(replace.tags, ['updatevariable'])
  assert.deepEqual(options, { stream: false }, 'only the options it may set, with values taken')
  assert.equal(pluginTools, true)
  assert.deepEqual(request.messages, [{ role: 'user', content: 'u', cache: true }], 'messages not changed go as they were, cache mark and all')
  assert.ok(hooks.record.system && !hooks.record.history)
})

test('messages a hook changed: those it left alone go as they were (signatures, ids, cache marks); a tool\'s results are hidden from it', () => {
  const call = { id: 'call-abc', name: 'read_file', input: { path: 'a.txt' }, extra: { thoughtSignature: 'SIG-REAL', geminiId: true } }
  const messages = [
    { role: 'user', content: '读一下', cache: true },
    { role: 'assistant', content: '', by: 'p/g', calls: [call], thought: { by: 'p/g', text: '想' } },
    { role: 'tool', results: [{ id: 'call-abc', text: '文件里的字', ok: true }], cache: true },
    { role: 'user', content: '接着说', tail: true },
  ]
  let seen = null
  const hooks = turnHooks(fakeHooks([{ name: 'A', beforeRequest: ctx => ((seen = ctx.messages), { messages: [{ ...ctx.messages[0], content: '读一下（改过）' }, ...ctx.messages.slice(1)] }) }]), BASE)
  const { request } = hooks.before({ system: 'S', messages })
  assert.deepEqual(seen[2].results, [{ id: 'call-abc', text: HIDDEN_RESULT }], 'what the file held is not shown')
  assert.deepEqual(seen[1].calls, [{ id: 'call-abc', name: 'read_file', input: { path: 'a.txt' } }], 'no signature shown')
  assert.deepEqual(request.messages[0], { role: 'user', content: '读一下（改过）' })
  for (const i of [1, 2, 3]) assert.equal(request.messages[i], messages[i], 'left alone: the app\'s own, whole')
  // As Gemini gets it: the real signature and the API's ids, on the call and on its answer.
  const parts = geminiBody({}, 'gemini-3-pro', { system: '', messages: request.messages, safetySettings: [] }).contents.flatMap(content => content.parts)
  const asked = parts.find(part => part.functionCall)
  assert.equal(asked.thoughtSignature, 'SIG-REAL')
  assert.equal(asked.functionCall.id, 'call-abc')
  assert.equal(parts.find(part => part.functionResponse).functionResponse.id, 'call-abc')
  assert.match(JSON.stringify(parts), /文件里的字/)

  // A message it changed keeps a call it left as it was (with its signature); one it changed has none, and a result it
  // did not see goes as it was.
  const changed = turnHooks(fakeHooks([{ name: 'B', beforeRequest: ctx => ({ messages: ctx.messages.map((m, i) => (i === 1 ? { ...m, content: '我看看。' } : m)) }) }]), BASE).before({ system: 'S', messages }).request.messages
  assert.equal(changed[1].content, '我看看。')
  assert.equal(changed[1].calls[0], call)
  assert.equal(changed[1].thought, undefined, 'its thinking was for the words it had')
  const remade = turnHooks(fakeHooks([{ name: 'C', beforeRequest: ctx => ({ messages: ctx.messages.map((m, i) => (i === 1 ? { ...m, calls: [{ ...m.calls[0], input: { path: 'b.txt' } }] } : i === 2 ? { role: 'tool', results: [{ id: 'call-abc', text: HIDDEN_RESULT, ok: false }] } : m)) }) }]), BASE).before({ system: 'S', messages }).request.messages
  assert.deepEqual(remade[1].calls[0], { id: 'call-abc', name: 'read_file', input: { path: 'b.txt' } }, 'no signature made up')
  assert.equal(remade[2].results[0].text, '文件里的字')
})

test('beforeRequest: an answer in a shape not taken is passed over; with the app\'s own tools, a plugin\'s are left out', () => {
  const notes = []
  const hooks = turnHooks(fakeHooks([
    { name: 'Bad', beforeRequest: () => ({ messages: [{ role: 'x' }] }) },
    { name: 'Tools', beforeRequest: () => ({ tools: [{ name: 'f' }], system: 'T' }) },
  ]), { ...BASE, hasExternalTools: true }, { onNote: (plugin, text) => notes.push([plugin, text]) })
  const { request, pluginTools } = hooks.before({ system: 'S', messages: [{ role: 'user', content: 'u' }] })
  assert.equal(request.system, 'T')
  assert.equal(request.tools, undefined)
  assert.ok(!pluginTools)
  assert.match(notes.map(note => note[1]).join(), /应用自带的工具/)
})

test('afterResponse along the chain; onInterrupted: the first decision, at most twice, a rescueContext of 16 KB at most', () => {
  const hooks = turnHooks(fakeHooks([
    { name: 'A', afterResponse: ctx => `${ctx.text}!`, onInterrupted: () => ({ action: 'none' }) },
    { name: 'B', afterResponse: () => null, onInterrupted: ctx => ({ action: 'retry', rescueContext: { n: ctx.meta.attempt } }) },
  ]), BASE)
  assert.equal(hooks.after({ text: '好' }), '好!')
  const first = hooks.interrupted({ kind: 'dropped' })
  assert.deepEqual([first.action, first.plugin, first.round, hooks.attempt], ['retry', 'B', 1, 1])
  assert.ok(hooks.interrupted({ kind: 'error' }))
  assert.equal(hooks.interrupted({ kind: 'error' }), null, `${MAX_TRANSPORT_RESCUES} at most`)
  const big = turnHooks(fakeHooks([{ name: 'C', onInterrupted: () => ({ action: 'continue', rescueContext: 'x'.repeat(17_000) }) }]), BASE)
  assert.equal(big.interrupted({ kind: 'halfway' }), null)
  // In bytes: 6,000 characters of Chinese are 18,000 of them.
  const wide = turnHooks(fakeHooks([{ name: 'D', onInterrupted: () => ({ action: 'continue', rescueContext: '雨'.repeat(6000) }) }]), BASE)
  assert.equal(wide.interrupted({ kind: 'halfway' }), null)
})

// ─── A story turn, with plugins ────────────────────────────────────────────

const sse = (content, finish = null) => `data: ${JSON.stringify({ model: 'm1', choices: [{ delta: content === null ? {} : { content }, finish_reason: finish }] })}\n\n`

/**
 * A provider answering the n-th request with answer(request, n): { pieces: [text], finish ('stop', 'length', 'content_filter',
 * or null: the stream just ends), done (send [DONE]; default with a finish), status (an error), calls (tool calls), hang }.
 */
async function provider(t, answer) {
  const asked = []
  const server = createServer(async (req, res) => {
    let body = ''
    for await (const part of req) body += part
    asked.push(JSON.parse(body))
    const said = answer(asked.at(-1), asked.length)
    if (said.status) {
      res.writeHead(said.status, { 'content-type': 'application/json' })
      return res.end(JSON.stringify({ error: { message: said.message ?? 'upstream error' } }))
    }
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    for (const piece of said.pieces ?? []) res.write(sse(piece))
    if (said.calls) res.write(`data: ${JSON.stringify({ choices: [{ delta: { tool_calls: said.calls.map((call, index) => ({ index, id: `c${index}`, type: 'function', function: { name: call.name, arguments: JSON.stringify(call.args ?? {}) } })) }, finish_reason: null }] })}\n\n`)
    if (said.usage) res.write(`data: ${JSON.stringify({ choices: [], usage: said.usage })}\n\n`)
    if (said.hang) return
    if (said.finish) res.write(sse(null, said.finish))
    if (said.done ?? Boolean(said.finish)) res.write('data: [DONE]\n\n')
    res.end()
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => {
    server.closeAllConnections?.()
    server.close()
  })
  return { url: `http://127.0.0.1:${server.address().port}/v1`, asked }
}

const KEY = 'sk-test-abcdefghijklmnop1234'

async function app(t, answer, { settings = {}, card: cardData = {} } = {}) {
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'tavern-transport-'))
  t.after(() => rm(dataRoot, { recursive: true, force: true, maxRetries: 5 }))
  const store = createStore(dataRoot)
  await store.init()
  const fake = await provider(t, answer)
  const made = normalizeProvider({ name: 'Fake', api: 'openai-completions', baseURL: fake.url, apiKey: KEY, models: [{ id: 'm1' }] })
  await store.saveProviders([made])
  await store.saveSettings({ model: `${made.id}/m1`, subscription: 'off', autoFillUpdate: false, autoFillChoices: false, autoContinue: true, ...settings })
  const card = normalizeCard({ spec: 'chara_card_v2', data: { name: '小雨', first_mes: '雨下了一整夜。', ...cardData } })
  await store.saveCard(card)
  const server = await createApp({ dataRoot, proxy: 'off', edition: 'release' })
  const listening = await server.listen({ port: 0 })
  t.after(() => {
    server.network.stop()
    listening.closeAllConnections?.()
    listening.close()
  })
  const base = `http://127.0.0.1:${listening.address().port}`
  const headers = { 'content-type': 'application/json', 'x-agent-tavern': '1' }
  const call = async (where, method = 'GET', body) => {
    const res = await fetch(`${base}${where}`, { method, headers, body: body ? JSON.stringify(body) : undefined })
    const json = await res.json()
    if (!res.ok) throw Object.assign(new Error(json.error), { status: res.status })
    return json
  }
  const chat = await call('/api/chats', 'POST', { cardId: card.id })
  const events = text => text.split('\n\n').filter(line => line.startsWith('data: ')).map(line => JSON.parse(line.slice(6)))
  const stream = async (kind, body, id = chat.id) => events(await (await fetch(`${base}/api/chats/${id}/${kind}`, { method: 'POST', headers, body: JSON.stringify(body) })).text())
  const turn = async (input, id = chat.id) => {
    const view = await call(`/api/chats/${id}`)
    const list = await stream('turn', { parentId: view.replyTip ?? view.path.at(-1).id, input }, id)
    const done = list.find(event => event.type === 'done')
    return { events: list, done, error: list.find(event => event.type === 'error'), node: done?.chat.path.at(-1), shown: list.filter(event => event.type === 'delta' || event.type === 'restart').reduce((text, event) => (event.type === 'restart' ? '' : text + event.text), '') }
  }
  /** A plugin put in, on, and (unless `allow` false) allowed on this device. */
  const install = async (name, code, { allow = true, on = true, more = [] } = {}) => {
    const file = { format: 'cicatavern-plugin', version: 1, name, scripts: [{ name: 'hooks', content: code }, ...more.map((content, i) => ({ name: `more${i}`, content }))] }
    const record = await call('/api/plugins/import', 'POST', { filename: `${name}.json`, data: Buffer.from(JSON.stringify(file)).toString('base64') })
    if (on) await call(`/api/plugins/${record.id}`, 'PUT', { on: true })
    if (allow) await call(`/api/plugins/${record.id}/transport`, 'PUT', { decision: 'allow' })
    return record
  }
  return { store, server, call, chat, stream, turn, install, asked: fake.asked, dataRoot }
}

const systemOf = request => request.messages.find(message => message.role === 'system')?.content ?? ''
const plain = (...pieces) => ({ pieces, finish: 'stop' })

test('only an authorized memory plugin controls output and thinking for explicit raw text; one request, no fallback', async t => {
  const { install, turn, chat, store, stream, call, asked } = await app(t, request => {
    const last = request.messages.at(-1).content
    if (last === '空') return { finish: 'stop' }
    if (last === '思考') return { finish: 'length', usage: { completion_tokens_details: { reasoning_tokens: 200 } } }
    if (last === '截断') return { pieces: ['截'], finish: 'length' }
    if (last === '拒绝') return { status: 400, message: 'unsupported thinking field' }
    return plain('雨伞。')
  })
  const journal = await install('手记', 'CicaTavern.transport.register({ beforeRequest: () => null }); if (false) { CicaTavern.memory.turns(); generateRaw({}) }')
  const [saved] = await store.getProviders()
  const configured = { ...saved, extraBody: { thinking: { type: 'enabled' }, temperature: 0.45 } }
  await store.saveProviders([configured])
  const read = async () => (await call('/api/plugins/' + journal.id + '/read', 'POST', { chat: chat.id, what: 'lineage' })).value
  assert.equal((await read()).memoryOptionsV1, true)
  const run = async (params = {}, content = '整理', plugin = journal.id, raw = true) => (await stream('frame-generate', {
    raw, plugin, config: { ordered_prompts: [{ role:'user', content }], ...params },
  })).at(-1)
  const big = { memoryMaxTokens: 65536 }
  assert.equal((await run(big)).status, 403)
  await call('/api/global-scripts/permissions', 'PUT', { plugin: journal.id, kind: 'generate', decision: 'allow' })
  assert.equal((await run(big, '错', null)).status, 403)
  assert.equal((await run(big, '错', journal.id, false)).status, 400)
  for (const memoryMaxTokens of [0, -1, 65537, 1.2, '200', null]) assert.equal((await run({memoryMaxTokens})).status, 400)
  assert.equal((await run({ memoryThinking:'unknown' })).status, 400)
  assert.equal((await run({ ...big, max_chat_history: 1 })).status, 400)
  assert.equal(asked.length, 0)
  assert.equal((await run(big)).text, '雨伞。')
  assert.equal(asked.at(-1).max_tokens, 65536)
  assert.deepEqual(asked.at(-1).thinking, { type:'disabled' })
  assert.equal(asked.at(-1).temperature, 0.45)
  await run({ memoryThinking:'on', memoryMaxTokens:1 })
  assert.equal(asked.at(-1).max_tokens, 1)
  assert.deepEqual(asked.at(-1).thinking, { type:'enabled' })
  await run({ memoryThinking:'inherit' })
  assert.equal(asked.at(-1).max_tokens, 32000)
  assert.deepEqual(asked.at(-1).thinking, { type:'enabled' })
  for (const raw of [true,false]) {
    await run({ maxTokens: 90000 },'普通',null,raw)
    assert.equal(asked.at(-1).max_tokens,32000)
    assert.deepEqual(asked.at(-1).thinking, { type:'enabled' })
    // The player's own limit on the provider holds for it, more or less.
    for (const maxTokens of [50000, 3000]) {
      await store.saveProviders([{ ...configured, maxTokens }])
      await run({},'普通',null,raw)
      assert.equal(asked.at(-1).max_tokens,maxTokens)
    }
    await store.saveProviders([configured])
  }
  // No limit of its own: the player's larger one is used here too.
  await store.saveProviders([{ ...configured, maxTokens: 50000 }])
  await run({ memoryThinking:'off' })
  assert.equal(asked.at(-1).max_tokens, 50000)
  await store.saveProviders([configured])
  for (const [content, pattern] of [['空', /空回复/],['思考',/思考耗尽/],['截断',/截断/],['拒绝',/调用失败/]]) {
    const before = asked.length
    const result = await run(big, content)
    assert.equal(result.status,502)
    assert.match(result.message,pattern)
    assert.equal(asked.length, before+1)
    // With the default limit too: only a refusal of that limit is asked again.
    assert.equal((await run({ memoryThinking:'off' }, content)).status, 502)
    assert.equal(asked.length, before+2)
  }
  await store.saveProviders([{ ...configured, maxTokens: 1200, extraBody: { ...configured.extraBody, max_tokens:1600 } }])
  await run(big)
  assert.equal(asked.at(-1).max_tokens, 1200)
  await run({ memoryMaxTokens: 1000 })
  assert.equal(asked.at(-1).max_tokens, 1000)
  await run({},'普通',null)
  assert.equal(asked.at(-1).max_tokens, 1200)
  await store.saveSettings({ memory:{enabled:false,tidy:{model:saved.id+'/m1'}} })
  const {memoryModelRef} = await read()
  await run({memoryModel:true,memoryModelRef,memoryMaxTokens:1024,memoryThinking:'off'})
  assert.equal(asked.at(-1).max_tokens, 1024)
  assert.deepEqual(asked.at(-1).thinking, {type:'disabled'})
  await turn('主剧情')
  assert.equal(asked.at(-1).max_tokens,1600,'normal provider parameters still apply to the story')
  assert.deepEqual(asked.at(-1).thinking, {type:'enabled'})
  await store.saveSettings({memory:{enabled:true}})
  assert.equal((await run(big)).status,409)
})

test('memory thinking: local protocol detection only, no invented fields for an unknown API', () => {
  const qianfan = { api:'openai-completions', baseURL:'https://qianfan.baidubce.com/v2', extraBody:{temperature:0.2} }
  const decide = (provider, mode='off') => memoryReasoning(provider,'model',{},null,mode)
  assert.deepEqual(decide(qianfan).provider.extraBody, {temperature:0.2,thinking:{type:'disabled'}})
  assert.deepEqual(decide(qianfan,'on').provider.extraBody.thinking, {type:'enabled'})
  assert.deepEqual(qianfan.extraBody,{temperature:0.2})
  const unknown = { ...qianfan, baseURL:'http://localhost:29000/v1' }
  assert.deepEqual(decide(unknown).provider.extraBody,unknown.extraBody)
  assert.equal(decide(unknown).reasoning,null)
  assert.equal(decide({ ...unknown,api:'openai-responses' }).provider.extraBody.reasoning.effort,'none')
  assert.equal(decide({ ...unknown,api:'google-generative' }).provider.thinking,'off')
})

test('explicit memory model: selected by player, never inherited by a story, raw call or another plugin, no other model tried', async t => {
  const { install, turn, chat, store, stream, call, asked } = await app(t, () => plain('剧情回复。'))
  const recorder = await provider(t, request => request.model === 'notes'
    ? plain('只写记忆。')
    : { status: 400, message: 'max_tokens unsupported, service-private-detail' })
  const second = normalizeProvider({
    name: '内部供应商名称', api: 'openai-completions', baseURL: recorder.url,
    models: [{ id: 'notes', label: '记录员' }, { id: 'offline', label: '记录员' }],
  })
  const first = await store.getProviders()
  await store.saveProviders([...first, second])
  const select = (model, enabled = false) => store.saveSettings({ memory: { enabled, tidy: { model } } })
  const script = 'CicaTavern.transport.register({ beforeRequest: () => null }); if (false) { CicaTavern.memory.turns(); generateRaw({}) }'
  const journal = await install('手记', script)
  const other = await install('普通', 'CicaTavern.transport.register({ beforeRequest: () => null }); if(false) generateRaw({})')
  const lineage = async () => (await call('/api/plugins/' + journal.id + '/read', 'POST', { chat: chat.id, what: 'lineage' })).value
  const permit = (plugin, decision) => call('/api/global-scripts/permissions', 'PUT', { plugin, kind: 'generate', decision })
  await select('helper')
  assert.equal((await lineage()).memoryModelLabel, '', 'no helper selected: no implicit fallback to chat')
  await select(second.id + '/notes')
  const ref = await lineage()
  assert.equal(ref.memoryModelLabel, '记录员')
  assert.ok(ref.memoryModelRef)
  assert.doesNotMatch(JSON.stringify(ref), /内部供应商名称|127\.0\.0\.1/)
  await turn('只在剧情里')
  const ordered_prompts = [{ role: 'system', content: '整理' }, { role: 'user', content: '伞柄' }]
  const run = async (config = {}, plugin = journal.id, raw = true) => (await stream('frame-generate', {
    raw, plugin, config: { memoryModel: true, memoryModelRef: ref.memoryModelRef, ordered_prompts, ...config },
  })).at(-1)
  assert.equal((await run()).status, 403)
  await permit(other.id, 'allow')
  await permit(journal.id, 'allow')
  assert.equal((await run({}, other.id)).status, 403)
  assert.equal((await run({}, null)).status, 403)
  assert.equal((await run({}, journal.id, false)).status, 400)
  assert.equal((await run({ ordered_prompts: ['chat_history'] })).status, 400)
  assert.equal((await run({ memoryModelRef: 'wrong' })).status, 409)
  assert.equal(recorder.asked.length, 0)
  assert.equal((await run({ model: 'overridden', provider: 'overridden' })).text, '只写记忆。')
  assert.deepEqual(recorder.asked.map(row => row.model), ['notes'])
  assert.doesNotMatch(JSON.stringify(recorder.asked), /只在剧情里|雨下了一整夜/)
  assert.match(JSON.stringify(recorder.asked), /伞柄/)
  const normal = (await stream('frame-generate', { raw: true, config: { ordered_prompts } })).at(-1)
  assert.equal(normal.text, '剧情回复。')
  await select(second.id + '/notes', true)
  assert.equal((await run()).status, 409)
  await select(second.id + '/offline')
  const missing = await lineage()
  assert.equal(missing.memoryModelLabel, ref.memoryModelLabel)
  assert.notEqual(missing.memoryModelRef, ref.memoryModelRef)
  assert.equal((await run()).status, 409)
  const blocked = await run({ memoryModelRef: missing.memoryModelRef })
  assert.equal(blocked.status, 502)
  assert.doesNotMatch(blocked.message, /service-private-detail|内部供应商名称/)
  // The limit refused: the same model once more with a smaller one, whoever set it. A small one is sent once.
  assert.deepEqual(recorder.asked.slice(1).map(row => [row.model, row.max_tokens]), [['offline', 32000], ['offline', 8192]])
  assert.equal((await run({ memoryModelRef: missing.memoryModelRef, memoryMaxTokens: 65536 })).status, 502)
  assert.deepEqual(recorder.asked.slice(3).map(row => row.max_tokens), [65536, 32000, 8192])
  assert.equal((await run({ memoryModelRef: missing.memoryModelRef, memoryMaxTokens: 4000 })).status, 502)
  await select(second.id + '/missing')
  assert.equal((await lineage()).memoryModelLabel, '')
  assert.equal((await run()).status, 400)
  await select(second.id + '/notes')
  await store.saveProviders(first)
  assert.equal((await lineage()).memoryModelLabel, '')
  assert.equal((await run()).status, 400)
  assert.deepEqual(recorder.asked.map(row => row.model), ['notes', ...Array(6).fill('offline')])
  assert.deepEqual(asked.map(row => row.model), ['m1', 'm1'])
})

test('per-plugin request receipts: only an insertion still present in this user input counts; retries replace and never share', async t => {
  const { install, turn, stream, call, chat, asked } = await app(t, () => plain('晴天。'))
  const writer = await install('手记', `
    CicaTavern.transport.register({ beforeRequest(ctx) {
      if (false) CicaTavern.memory.lineage()
      const { messages, memoryLineage: { userIndex } } = ctx
      const line = messages[userIndex]
      if (line.content.includes('等雨')) { for (;;) {} }
      if (line.content.includes('冬日')) return { memoryCount: 0 }
      line.content = '【伞上有两只白鹭】' + line.content
      return { messages, memoryCount: 2 }
    } })
  `)
  const other = await install('观察', `CicaTavern.transport.register({priority:200, beforeRequest(ctx){
    if (false) CicaTavern.memory.lineage()
    if (ctx.messages.at(-1).content.includes('取消')) {
      ctx.messages.at(-1).content=ctx.messages.at(-1).content.replace('【伞上有两只白鹭】','')
      return { messages:ctx.messages }
    }
  }})`)
  const receipt = async item => (await call('/api/plugins/' + item.id + '/read','POST',{chat:chat.id,what:'lineage'})).value.receipt
  await turn('我的伞')
  assert.match(JSON.stringify(asked.at(-1)), /两只白鹭/)
  assert.deepEqual(await receipt(writer), { status: 'included', count: 2, n: 1 })
  assert.equal(await receipt(other), null)
  const field = await turn('冬日')
  assert.deepEqual(await receipt(writer), { status: 'none', count: 0, n: 2 })
  await turn('取消')
  assert.deepEqual(await receipt(writer), { status: 'failed', count: 0, n: 3 })
  await turn('等雨')
  assert.deepEqual(await receipt(writer), { status: 'timeout', count: 0, n: 4 })
  await stream('regenerate', { userNodeId: field.done.chat.path.at(-2).id })
  assert.deepEqual(await receipt(writer), { status: 'none', count: 0, n: 2 })
  assert.equal(await receipt(other), null)
})


test('the memory hook sees the actual parent prefix, not the old answer on regeneration, and only with system', async t => {
  const { install, turn, stream, call, chat, asked } = await app(t, () => plain('她记得那把伞。'))
  await install('普通', 'CicaTavern.transport.register({ beforeRequest(ctx) { return { system: ctx.memoryLineage ? "leak" : "ok" } } })')
  const journal = await install('记忆', `
    CicaTavern.transport.register({
      beforeRequest(ctx) {
        if (false) CicaTavern.memory.lineage()
        const { path, native, userIndex } = ctx.memoryLineage
        return { system: ctx.system + ':' + JSON.stringify({ path, native, who: ctx.messages[userIndex]?.role }) }
      }
    })
  `)
  const see = i => JSON.parse(systemOf(asked[i]).split('ok:')[1])
  const first = await turn('借你一把伞。')
  assert.ok(first.done)
  const read = async () => (await call(`/api/plugins/${journal.id}/read`, 'POST', { chat: chat.id, what: 'lineage' })).value
  const prefix = await read()
  assert.equal(prefix.api, true)
  assert.equal(prefix.grant, 'allow')
  assert.deepEqual(see(0), { path: [], native: false, who: 'user' })
  const second = await turn('还记得吗？')
  assert.ok(second.done)
  const old = await read()
  const again = await stream('regenerate', { userNodeId: second.done.chat.path.at(-2).id })
  assert.ok(again.some(event => event.type === 'done'))
  assert.deepEqual(see(1), { path: prefix.path, native: false, who: 'user' })
  assert.deepEqual(see(2), see(1))
  assert.notEqual((await read()).path[1], old.path[1])
})


test('beforeRequest changes what goes out this once, afterResponse what is kept; the request is asked of the plugin each time, and a regenerate runs them again', async t => {
  const { turn, install, asked, stream, chat, call } = await app(t, () => plain('雨停了，', '她笑了。'))
  await install('加一句', `
    let n = 0
    CicaTavern.transport.register({
      beforeRequest(ctx) {
        n += 1
        const last = ctx.messages.at(-1)
        return { system: ctx.system + '\\n【钩子' + n + '】' + (ctx.getStorage('口吻') ?? '无'), messages: [...ctx.messages.slice(0, -1), { ...last, content: last.content + '（请写短一点）' }] }
      },
      afterResponse(ctx) { return ctx.text.replace('她笑了。', '她笑了。<!--改过-->') },
    })`)
  const first = await turn('走吧')
  assert.equal(first.node?.text, '雨停了，她笑了。<!--改过-->', JSON.stringify(first.error))
  assert.match(systemOf(asked[0]), /【钩子1】无/)
  assert.match(asked[0].messages.at(-1).content, /（请写短一点）$/)
  // The turn's prompt as kept has none of it.
  const view = await call(`/api/chats/${chat.id}`)
  const userNode = view.path.at(-2)
  assert.doesNotMatch(JSON.stringify(userNode), /请写短一点|钩子/)
  // 重新生成: the same kept prompt, through the hook again (its second call).
  const again = await stream('regenerate', { userNodeId: userNode.id })
  assert.ok(again.find(event => event.type === 'done'))
  assert.match(systemOf(asked[1]), /【钩子2】/)
  assert.match(asked[1].messages.at(-1).content, /（请写短一点）$/)
  // Its details say so.
  assert.deepEqual(first.node.transport?.changed, ['加一句'])
})

test('the ctx has no key, address, header or proxy', async t => {
  const { turn, install, asked } = await app(t, () => plain('好。'))
  await install('看看', 'CicaTavern.transport.register({ beforeRequest(ctx) { return { system: "CTX:" + JSON.stringify(ctx) } } })')
  await turn('走吧')
  const seen = systemOf(asked[0])
  assert.match(seen, /^CTX:/)
  assert.doesNotMatch(seen, /sk-test|127\.0\.0\.1|apiKey|baseURL|headers|proxy|Authorization/i)
  assert.match(seen, /"providerApi":"openai-completions"/)
})

test('not on, not allowed, refused, or allowed and taken back: its hooks are not called', async t => {
  const { turn, install, asked, call } = await app(t, () => plain('好。'))
  const code = 'CicaTavern.transport.register({ beforeRequest(ctx) { return { system: ctx.system + "【钩子】" } } })'
  const off = await install('关着的', code, { on: false })
  const unasked = await install('没问过的', code, { allow: false })
  const allowed = await install('允许的', code)
  await turn('一')
  assert.equal(systemOf(asked[0]).split('【钩子】').length - 1, 1, 'only the one on and allowed')
  // The page asks for the one not answered here.
  const { ask } = await call('/api/plugins/transport')
  assert.deepEqual(ask.map(one => one.name), ['没问过的'])
  await call(`/api/plugins/${allowed.id}/transport`, 'PUT', { decision: 'deny' })
  await turn('二')
  assert.doesNotMatch(systemOf(asked[1]), /【钩子】/)
  await call(`/api/plugins/${allowed.id}/transport`, 'PUT', { decision: 'allow' })
  await call(`/api/plugins/${allowed.id}`, 'PUT', { on: false })
  await turn('三')
  assert.doesNotMatch(systemOf(asked[2]), /【钩子】/)
  await call(`/api/plugins/${allowed.id}`, 'PUT', { on: true })
  await call(`/api/plugins/${allowed.id}`, 'DELETE')
  await turn('四')
  assert.doesNotMatch(systemOf(asked[3]), /【钩子】/)
  assert.ok(off && unasked)
})

test('the answer is this server\'s: not in what 多端同步 carries; an update keeps it, whatever it can do more; uninstalled, forgotten', async t => {
  const { install, call, store, dataRoot } = await app(t, () => plain('好。'))
  const code = 'CicaTavern.transport.register({ beforeRequest() {} })'
  const one = await install('同步看看', code)
  const portable = await createPlugins(store).portable()
  assert.equal(portable.plugins.length, 1)
  assert.doesNotMatch(JSON.stringify(portable), /transport-grants|"transport":"allow"|transportGrant/)
  const kept = JSON.parse(await readFile(path.join(dataRoot, 'transport-grants.json'), 'utf8'))
  assert.equal(kept[one.id].decision, 'allow')
  // A new version from a file that can do more (it calls the model now): the answer stands.
  const file = { format: 'cicatavern-plugin', version: 1, name: '同步看看', scripts: [{ name: 'hooks', content: `${code}; generate({})` }] }
  const more = () => call('/api/plugins/import', 'POST', { filename: 'x.json', data: Buffer.from(JSON.stringify(file)).toString('base64'), replace: one.id })
  const replaced = await more()
  const grant = async () => (await call('/api/plugins/transport')).grants[one.id]
  assert.equal(await grant(), 'allow')
  // 撤销 that replacement: the old version back, and what was said to it here.
  await call(`/api/plugins/${one.id}/undo`, 'POST', { backup: replaced.backup })
  assert.equal(await grant(), 'allow')
  // Refused since (to the new version): still refused once the old one is back.
  const again = await more()
  await call(`/api/plugins/${one.id}/transport`, 'PUT', { decision: 'deny' })
  await call(`/api/plugins/${one.id}/undo`, 'POST', { backup: again.backup })
  assert.equal(await grant(), 'deny')
  // Uninstalled and put in again: asked.
  await call(`/api/plugins/${one.id}`, 'DELETE')
  assert.deepEqual((await call('/api/plugins/transport')).grants, {})
})

test('多端同步 taking a plugin away or bringing it back: asked again; the same as it was, or able to do more: still allowed', async t => {
  const { install, call, store } = await app(t, () => plain('好。'))
  const one = await install('同步来的', 'CicaTavern.transport.register({ beforeRequest() {} })')
  const grant = async () => (await call('/api/plugins/transport')).grants[one.id]
  const allow = () => call(`/api/plugins/${one.id}/transport`, 'PUT', { decision: 'allow' })
  const plugins = createPlugins(store)
  const same = await plugins.portable()
  await plugins.takePortable(same)
  assert.equal(await grant(), 'allow', 'nothing changed')
  // Able to do more on the other device (it calls the model now).
  await plugins.takePortable({ ...same, plugins: same.plugins.map(plugin => ({ ...plugin, uses: [...plugin.uses, 'model'] })) })
  assert.equal(await grant(), 'allow')
  // Taken away, then brought back.
  await plugins.takePortable(same)
  await allow()
  await plugins.takePortable({ ...same, plugins: [], scripts: [] })
  await plugins.takePortable(same)
  assert.equal(await grant(), undefined)
  // Put in again elsewhere (another time it was put in): not the one that was answered.
  await allow()
  await plugins.takePortable({ ...same, plugins: same.plugins.map(plugin => ({ ...plugin, installedAt: '2030-01-01T00:00:00.000Z' })) })
  assert.equal(await grant(), undefined)
})

test('a script\'s own variables are one chat\'s: another chat starts afresh', async t => {
  const { turn, install, asked, call, chat } = await app(t, () => plain('好。'))
  await install('记住', 'let seen = []\nCicaTavern.transport.register({ beforeRequest(ctx) { seen.push(ctx.meta.chatId); return { system: ctx.system + "[" + seen.length + "]" } } })')
  await turn('一')
  await turn('二')
  const other = await call('/api/chats', 'POST', { cardId: chat.cardId })
  await turn('三', other.id)
  assert.deepEqual(asked.map(request => systemOf(request).match(/\[(\d+)\]$/)?.[1]), ['1', '2', '1'])
})

// A turn's sandboxes are held from its request till its reply is through afterResponse: what happens meanwhile (another
// chat's turn, the plugin switched off or changed) never disposes them under it ("Lifetime not alive").
const marking = tag => `CicaTavern.transport.register({ beforeRequest(ctx) { return { system: ctx.system + "[${tag}]" } }, afterResponse(ctx) { return ctx.text + "<${tag}>" } })`
const ASKING = { system: 'S', messages: [{ role: 'user', content: '走' }] }

async function ownTransport(t, store) {
  const problems = []
  const transport = createTransport(store, { onProblem: (plugin, text) => problems.push(`${plugin}：${text}`) })
  t.after(() => transport.close())
  const turnOf = async chatId => turnHooks(await transport.forTurn({ chatId }), { ...BASE, chatId })
  return { transport, problems, turnOf }
}

test('a turn waiting for its reply keeps its sandbox while another chat\'s turn runs; each chat its own, no more than KEPT_BOXES kept', async t => {
  const { store, install } = await app(t, () => plain('好。'))
  await install('改正文', marking('一'))
  const { transport, problems, turnOf } = await ownTransport(t, store)
  const a = await turnOf('chatA')
  assert.equal(a.before(ASKING).request.system, 'S[一]')
  // While chatA's turn waits for the model, another chat's turn (another tab, another device) comes and goes.
  const b = await turnOf('chatB')
  assert.equal(b.before(ASKING).request.system, 'S[一]')
  assert.equal(b.after({ text: '乙' }), '乙<一>')
  b.release()
  // chatA's reply comes back: its afterResponse runs in its own sandbox, as it was.
  assert.equal(a.after({ text: '甲' }), '甲<一>')
  assert.deepEqual(problems, [])
  a.release()
  a.release()
  assert.deepEqual(transport.sandboxes(), { kept: 2, alive: 2 }, 'one a chat; released twice is once')
  // More chats than are kept: the least lately used go, but not one a turn still holds.
  const held = await turnOf('chatA')
  for (let i = 0; i < KEPT_BOXES + 4; i++) (await turnOf(`chat${i}`)).release()
  assert.deepEqual(transport.sandboxes(), { kept: KEPT_BOXES, alive: KEPT_BOXES })
  assert.equal(held.after({ text: '丙' }), '丙<一>')
  held.release()
  assert.deepEqual(transport.sandboxes(), { kept: KEPT_BOXES, alive: KEPT_BOXES })
  assert.deepEqual(problems, [])
})

test('a turn waiting for its reply keeps its sandbox while the plugin is switched off or changed; let go of, the old one is disposed', async t => {
  const { store, install, call } = await app(t, () => plain('好。'))
  const one = await install('改正文', marking('旧'))
  const { transport, problems, turnOf } = await ownTransport(t, store)
  const on = async () => {
    await call(`/api/plugins/${one.id}`, 'PUT', { on: true })
    await call(`/api/plugins/${one.id}/transport`, 'PUT', { decision: 'allow' })
  }
  // Switched off while chatA's turn waits: the next turn runs none of it, chatA's ends on what it began with.
  const a = await turnOf('chatA')
  assert.equal(a.before(ASKING).request.system, 'S[旧]')
  await call(`/api/plugins/${one.id}`, 'PUT', { on: false })
  assert.equal(await transport.forTurn({ chatId: 'chatB' }), null)
  assert.deepEqual(transport.sandboxes(), { kept: 0, alive: 1 }, 'chatA\'s turn still holds its own')
  assert.equal(a.after({ text: '甲' }), '甲<旧>')
  a.release()
  assert.deepEqual(transport.sandboxes(), { kept: 0, alive: 0 })
  // On again, and a new version put in while chatA's turn waits.
  await on()
  const old = await turnOf('chatA')
  assert.equal(old.before(ASKING).request.system, 'S[旧]')
  const file = { format: 'cicatavern-plugin', version: 1, name: '改正文', scripts: [{ name: 'hooks', content: marking('新') }] }
  await call('/api/plugins/import', 'POST', { filename: 'x.json', data: Buffer.from(JSON.stringify(file)).toString('base64'), replace: one.id })
  await on()
  // chatA's next turn (from another device) on the new code; the one waiting ends on the old.
  const next = await turnOf('chatA')
  assert.equal(next.before(ASKING).request.system, 'S[新]')
  assert.equal(old.after({ text: '甲' }), '甲<旧>')
  assert.deepEqual(transport.sandboxes(), { kept: 1, alive: 2 })
  old.release()
  assert.deepEqual(transport.sandboxes(), { kept: 1, alive: 1 }, 'the old code\'s sandbox disposed once let go of')
  assert.equal(next.after({ text: '乙' }), '乙<新>')
  next.release()
  assert.deepEqual(transport.sandboxes(), { kept: 1, alive: 1 })
  assert.deepEqual(problems, [])
})

test('priority orders them; one that throws, runs past its time or answers wrongly is passed over and the next goes on', async t => {
  const { turn, install, asked, server } = await app(t, () => plain('好。'))
  const notes = []
  const record = server.diagnostics.record.bind(server.diagnostics)
  server.diagnostics.record = entry => (notes.push(entry), record(entry))
  await install('后', 'CicaTavern.transport.register({ priority: 200, beforeRequest(ctx) { return { system: ctx.system + "[后]" } } })')
  await install('先', 'CicaTavern.transport.register({ priority: 1, beforeRequest(ctx) { return { system: ctx.system + "[先]" } } })')
  await install('出错', 'CicaTavern.transport.register({ priority: 50, beforeRequest() { throw new Error("坏了") } })')
  await install('死循环', 'CicaTavern.transport.register({ priority: 60, beforeRequest() { for (;;) {} } })')
  await install('格式不对', 'CicaTavern.transport.register({ priority: 70, beforeRequest() { return 42 } })')
  const started = Date.now()
  const { node } = await turn('走')
  assert.equal(node?.text, '好。')
  assert.match(systemOf(asked[0]), /\[先\]\[后\]$/)
  assert.ok(Date.now() - started < 10_000)
  const said = notes.map(entry => `${entry.what} ${entry.message}`).join('\n')
  assert.match(said, /出错.*坏了/)
  assert.match(said, /死循环.*被打断/)
  assert.match(said, /格式不对.*格式不对/)
})

test('all of a turn\'s hooks together get 3 seconds', async t => {
  const { turn, install, asked } = await app(t, () => plain('好。'))
  for (const name of ['一', '二', '三']) await install(name, 'CicaTavern.transport.register({ beforeRequest(ctx) { const end = Date.now() + 1400; while (Date.now() < end) {} return { system: ctx.system + "[x]" } } })')
  const started = Date.now()
  await turn('走')
  assert.ok(Date.now() - started < 8000)
  assert.equal(systemOf(asked[0]).split('[x]').length - 1, 2, 'the third had no time left')
})

test('loading the scripts is the turn\'s time too: no 5 seconds each on top of it', async t => {
  const { turn, install, asked } = await app(t, () => plain('好。'))
  for (const name of ['一', '二', '三']) await install(name, 'const end = Date.now() + 1800; while (Date.now() < end) {}\nCicaTavern.transport.register({ beforeRequest(ctx) { return { system: ctx.system + "[x]" } } })')
  const started = Date.now()
  const done = await turn('走')
  assert.ok(done.node, JSON.stringify(done.error))
  assert.ok(Date.now() - started < 4500, `${Date.now() - started} ms`)
  assert.ok(systemOf(asked[0]).split('[x]').length - 1 <= 2, 'the third was not loaded in time')
})

test('流式替换 that makes the reply too long: dropped for it, the model\'s words shown and kept', async t => {
  const { turn, install, store, chat } = await app(t, () => plain('a'.repeat(1000), 'a'.repeat(1000)))
  await install('膨胀', 'CicaTavern.transport.register({ beforeRequest() { return { streamReplaceRules: [["a", "b".repeat(1024)]] } } })')
  const { node, shown, error } = await turn('走')
  assert.ok(node, JSON.stringify(error))
  const kept = (await store.getChat(chat.id)).nodes[node.id]
  assert.equal(kept.text, 'a'.repeat(2000))
  assert.equal(shown, kept.text)
})

test('流式替换: what was shown is what is kept, across pieces, longest first, the update block left alone', async t => {
  const { turn, install, store, chat } = await app(t, () => plain('他说：', '哈', '哈哈。<Update', 'Variable>哈哈</UpdateVariable>哈哈哈'))
  await install('替换', 'CicaTavern.transport.register({ beforeRequest() { return { streamReplaceRules: [["哈", "嘿"], ["哈哈哈", "呵呵"]], preserveTags: ["UpdateVariable"] } } })')
  const { node, shown, error } = await turn('笑')
  assert.ok(node, JSON.stringify(error))
  const kept = (await store.getChat(chat.id)).nodes[node.id]
  assert.equal(kept.text, '他说：呵呵。<UpdateVariable>哈哈</UpdateVariable>呵呵')
  assert.equal(shown, kept.text, 'the stream shown, put together, is the reply kept')
  assert.equal(node.transport.replace, 2)
})

// A plugin's own tool: the model picks the weather; the words are the plugin's own, by what it picked.
const WEATHER = `CicaTavern.transport.register({
  beforeRequest() { return { tools: [{ name: 'pick_weather', description: '选天气', parameters: { type: 'object', properties: { weather: { type: 'string', enum: ['rain', 'sun'] } }, required: ['weather'] } }], toolChoice: 'required' } },
  afterResponse(ctx) {
    const said = { rain: '雨还在下。', sun: '雨停了。' }
    return ctx.calls[0] ? ctx.text + (said[ctx.calls[0].input.weather] ?? '') : null
  },
})`

test('流式替换 with words the provider drops at the end (Anthropic: those before a search): the page is told the reply as kept', async t => {
  const { turn, install, store } = await app(t, () => plain('x'))
  const claude = createServer(async (req, res) => {
    for await (const _ of req);
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    const send = data => res.write(`event: ${data.type}\ndata: ${JSON.stringify(data)}\n\n`)
    send({ type: 'message_start', message: { model: 'c1', usage: { input_tokens: 10, output_tokens: 1 } } })
    send({ type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } })
    send({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: '我查一下。' } })
    send({ type: 'content_block_stop', index: 0 })
    send({ type: 'content_block_start', index: 1, content_block: { type: 'web_search_tool_result', tool_use_id: 's1', content: [] } })
    send({ type: 'content_block_stop', index: 1 })
    send({ type: 'content_block_start', index: 2, content_block: { type: 'text', text: '' } })
    send({ type: 'content_block_delta', index: 2, delta: { type: 'text_delta', text: '今天下雨。' } })
    send({ type: 'content_block_stop', index: 2 })
    send({ type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 9 } })
    send({ type: 'message_stop' })
    res.end()
  })
  await new Promise(resolve => claude.listen(0, '127.0.0.1', resolve))
  t.after(() => claude.close())
  const made = normalizeProvider({ name: 'Claude', api: 'anthropic-messages', baseURL: `http://127.0.0.1:${claude.address().port}`, apiKey: KEY, models: [{ id: 'c1' }] })
  await store.saveProviders([...(await store.getProviders()), made])
  await store.saveSettings({ ...(await store.getSettings()), model: `${made.id}/c1` })
  await install('替换', 'CicaTavern.transport.register({ beforeRequest() { return { streamReplaceRules: [["雨", "雪"]] } } })')
  const { node, shown, error } = await turn('外面')
  assert.equal(node?.text, '今天下雪。', JSON.stringify(error))
  assert.equal(shown, node.text)
})

test('a plugin\'s own tools: only calls back and the plugin makes the reply → kept; it makes none → the error says so', async t => {
  const { turn, install, asked } = await app(t, () => ({ calls: [{ name: 'pick_weather', args: { weather: 'sun' } }], finish: 'tool_calls' }))
  await install('工具', WEATHER)
  const { node, error } = await turn('说')
  assert.equal(node?.text, '雨停了。', JSON.stringify(error))
  assert.equal(asked[0].tools[0].function.name, 'pick_weather')
  assert.equal(asked[0].tool_choice, 'required')
})

test('a plugin\'s own tools called in a part written on (自动续写): afterResponse has the calls', async t => {
  const { turn, install, asked } = await app(t, (_, n) => (n === 1 ? { pieces: ['天色暗下来，'], finish: 'length' } : { calls: [{ name: 'pick_weather', args: { weather: 'rain' } }], finish: 'tool_calls' }))
  await install('工具', WEATHER)
  const { node, error } = await turn('说')
  assert.equal(asked.length, 2)
  assert.equal(node?.text, '天色暗下来，雨还在下。', JSON.stringify(error))
})

test('a plugin\'s tools refused: the turn goes again without them, and the app\'s own tools are not taken from the model for it', async t => {
  const { turn, install, asked, store } = await app(t, request => (request.tools ? { status: 400, message: 'Invalid schema for function pick_weather: tools[0] is not valid' } : plain('好。')))
  await install('工具', WEATHER)
  const { node, error } = await turn('说')
  assert.equal(node?.text, '好。', JSON.stringify(error))
  assert.equal(asked.length, 2)
  const [provider] = await store.getProviders()
  assert.equal(nativeTools(provider, 'm1'), true)
})

test('a plugin\'s own tools, and none of it made into a reply: 模型只返回了工具调用', async t => {
  const { turn, install } = await app(t, () => ({ calls: [{ name: 'say', args: {} }], finish: 'tool_calls' }))
  await install('工具', `CicaTavern.transport.register({ beforeRequest() { return { tools: [{ name: 'say' }] } }, afterResponse() { return null } })`)
  const { error, done } = await turn('说')
  assert.equal(done, undefined)
  assert.match(error?.message ?? '', /模型只返回了工具调用，插件没有给出正文/)
})

// ─── 断流补救 ───────────────────────────────────────────────────────────────

const RESCUER = action => `CicaTavern.transport.register({ onInterrupted(ctx) { return { action: ${JSON.stringify(action)}, nudge: '接着写：' + ctx.kind, rescueContext: { kind: ctx.kind, attempt: ctx.meta.attempt } } }, beforeRequest(ctx) { return { system: ctx.system + '[attempt ' + ctx.meta.attempt + (ctx.meta.isContinue ? ' continue' : '') + ' ' + JSON.stringify(ctx.meta.rescueContext) + ']' } } })`

for (const [kind, first] of [
  ['dropped', { pieces: ['她推开门，'], finish: null, done: false }],
  ['halfway', { pieces: ['她推开门，'], finish: 'stop' }],
  ['empty', { pieces: [], finish: 'stop' }],
  ['error', { status: 503 }],
]) {
  test(`onInterrupted on ${kind}: continue writes on from it, retry asks again`, async t => {
    for (const action of ['continue', 'retry']) {
      const { turn, install, asked } = await app(t, (_, n) => (n === 1 ? first : plain('雨下得更大了。')))
      await install('补救', RESCUER(action))
      const { node, events, error } = await turn('走')
      assert.ok(node, `${kind}/${action}: ${JSON.stringify(error)}`)
      assert.equal(asked.length, 2)
      const rescue = events.find(event => event.type === 'rescuing')
      assert.deepEqual([rescue?.plugin, rescue?.round], ['补救', 1])
      assert.match(systemOf(asked[1]), new RegExp(`\\[attempt 1${action === 'continue' && first.pieces?.length ? ' continue' : ''} \\{"kind":"${kind}","attempt":0\\}\\]`))
      if (action === 'continue' && first.pieces?.length) {
        assert.equal(node.text, '她推开门，雨下得更大了。')
        assert.equal(asked[1].messages.at(-1).content, `接着写：${kind}`)
        assert.equal(asked[1].messages.at(-2).content, '她推开门，')
      } else assert.equal(node.text, '雨下得更大了。')
      assert.deepEqual(node.transport.rescues.map(one => [one.kind, one.action]), [[kind, action]])
    }
  })
}

test('a rescue that runs into the output limit is written on by itself (自动续写), and the reply still says it was rescued', async t => {
  const { turn, install, asked } = await app(t, (_, n) => [{ pieces: ['她推开门，'], finish: 'stop' }, { pieces: ['雨下得'], finish: 'length' }, plain('更大了。')][n - 1])
  await install('补救', RESCUER('continue'))
  const { node, events, error } = await turn('走')
  assert.ok(node, JSON.stringify(error))
  assert.equal(asked.length, 3)
  assert.ok(events.some(event => event.type === 'continuing'), '自动续写')
  assert.equal(node.text, '她推开门，雨下得更大了。')
  assert.deepEqual([node.rescued, node.more], [1, 1])
})

test('onInterrupted is not called for what the model\'s content check kept back, a refused key, or a reply at the output limit (自动续写 has those)', async t => {
  const { turn, install, asked } = await app(t, (_, n) => [{ pieces: ['她推开门，'], finish: 'content_filter' }, { status: 401 }, { pieces: ['她推开门，'], finish: 'length' }, plain('门开了。')][n - 1])
  await install('补救', RESCUER('retry'))
  const filtered = await turn('一')
  assert.ok(!filtered.events.some(event => event.type === 'rescuing'))
  assert.equal(asked.length, 1)
  const refused = await turn('二')
  assert.ok(refused.error)
  assert.equal(asked.length, 2)
  const cut = await turn('三')
  assert.ok(cut.events.some(event => event.type === 'continuing'), '自动续写')
  assert.ok(!cut.events.some(event => event.type === 'rescuing'))
  assert.equal(cut.node?.text, '她推开门，门开了。')
})

test('the content check however it comes (an empty refusal, an error that names it) is never rescued', async t => {
  const { turn, install, asked } = await app(t, (_, n) => [{ pieces: [], finish: 'refusal' }, { status: 500, message: 'Response was blocked due to SAFETY' }, { pieces: ['她推开门，'], hang: false, finish: 'SAFETY' }][n - 1])
  await install('补救', RESCUER('retry'))
  const refused = await turn('一')
  assert.match(refused.error?.error ?? refused.error?.message ?? '', /拒绝/)
  assert.equal(asked.length, 1)
  const blocked = await turn('二')
  assert.match(blocked.error?.error ?? blocked.error?.message ?? '', /安全过滤/)
  assert.equal(asked.length, 2, 'not asked again')
  const cut = await turn('三')
  assert.ok(!cut.events.some(event => event.type === 'rescuing'))
  assert.equal(asked.length, 3)
})

test('an empty reply at the output limit (the thinking used it up) is not rescued', async t => {
  const { turn, install, asked } = await app(t, () => ({ pieces: [], finish: 'length' }))
  await install('补救', RESCUER('retry'))
  const { error, events } = await turn('走')
  assert.ok(error)
  assert.ok(!events.some(event => event.type === 'rescuing'))
  assert.equal(asked.length, 1)
})

test('a rescue after a provider error: the plugin hears its kind and status, not its words (an address, a header\'s key)', async t => {
  const { turn, install, asked } = await app(t, (_, n) => (n === 1 ? { status: 503, message: 'upstream 127.0.0.1:1234 said x-api-key: demo1234 is busy' } : plain('门开了。')))
  await install('补救', `CicaTavern.transport.register({
    onInterrupted(ctx) { return { action: 'retry', rescueContext: { type: ctx.errorType, said: ctx.errorMessage, status: ctx.providerStatus } } },
    beforeRequest(ctx) { return { system: ctx.system + '[' + JSON.stringify(ctx.meta.rescueContext) + ']' } },
  })`)
  const done = await turn('一')
  assert.equal(done.node?.text, '门开了。', JSON.stringify(done.error))
  const told = systemOf(asked[1])
  assert.match(told, /"type":"server"/)
  assert.match(told, /"status":503/)
  assert.doesNotMatch(told, /127\.0\.0\.1|demo1234|x-api-key/)
})

test('a reply cut off where its update block was due is offered for a rescue, as it is marked when kept', async t => {
  const { turn, install, asked } = await app(t, (_, n) => (n === 1 ? plain('她推开门') : plain('，走了进来。\n<UpdateVariable>\n<JSONPatch>[]</JSONPatch>\n</UpdateVariable>')), { card: { post_history_instructions: '每轮结尾写 <UpdateVariable> 变量更新块' } })
  await install('补救', RESCUER('continue'))
  const done = await turn('一')
  assert.ok(done.events.some(event => event.type === 'rescuing'), JSON.stringify(done.error))
  assert.equal(asked.length, 2)
  assert.match(done.node.text, /^她推开门，走了进来。/)
})

test('what a rescued turn cost: the empty reply before it, and the cut one before a rescue that failed', async t => {
  const tokens = (prompt, completion) => ({ prompt_tokens: prompt, completion_tokens: completion })
  const empty = await app(t, (_, n) => (n === 1 ? { pieces: [], finish: 'stop', usage: tokens(100, 7) } : { pieces: ['门开了。'], finish: 'stop', usage: tokens(100, 5) }))
  await empty.install('补救', RESCUER('retry'))
  const one = await empty.turn('一')
  assert.equal(one.node?.usage?.output, 12, JSON.stringify(one.node?.usage ?? one.error))
  const cut = await app(t, (_, n) => (n === 1 ? { pieces: ['她推开门，'], finish: 'stop', usage: tokens(100, 7) } : { status: 503 }))
  await cut.install('补救一次', `CicaTavern.transport.register({ onInterrupted(ctx) { return ctx.meta.attempt ? null : { action: 'continue' } } })`)
  const two = await cut.turn('二')
  assert.equal(cut.asked.length, 2)
  assert.equal(two.node?.usage?.output, 7, JSON.stringify(two.node?.usage ?? two.error))
})

test('继续生成: afterResponse has the whole reply, the one it went on from in front, written in one part or more', async t => {
  const { turn, install, stream, store } = await app(t, (_, n) => [{ pieces: ['她推开门，'], finish: 'length' }, plain('走了进来。'), { pieces: ['她回头'], finish: 'length' }, { pieces: ['，'], finish: 'length' }, plain('笑了。')][n - 1], { settings: { autoContinue: false } })
  await install('包起来', `CicaTavern.transport.register({ afterResponse(ctx) { return ctx.meta.isContinue ? '[' + ctx.text + ']' : null } })`)
  const first = await turn('一')
  assert.equal(first.node.text, '她推开门，')
  const once = (await stream('continue', { nodeId: first.node.id })).find(event => event.type === 'done')
  assert.equal(once?.chat.path.at(-1).text, '[她推开门，走了进来。]')
  const second = await turn('二')
  await store.saveSettings({ ...(await store.getSettings()), autoContinue: true })
  const view = (await stream('continue', { nodeId: second.node.id })).find(event => event.type === 'done')
  assert.equal(view?.chat.path.at(-1).text, '[她回头，笑了。]')
})

test('two rescues a turn at most', async t => {
  const { turn, install, asked } = await app(t, () => ({ status: 500 }))
  await install('补救', RESCUER('retry'))
  const { error, events } = await turn('走')
  assert.ok(error)
  assert.equal(events.filter(event => event.type === 'rescuing').length, MAX_TRANSPORT_RESCUES)
  assert.equal(asked.length, 1 + MAX_TRANSPORT_RESCUES)
})

test('the player\'s stop: no rescue', async t => {
  const { install, asked, call, chat, stream } = await app(t, () => ({ pieces: ['她推开'], hang: true }))
  await install('补救', RESCUER('retry'))
  const going = stream('turn', { parentId: (await call(`/api/chats/${chat.id}`)).path.at(-1).id, input: '走' })
  for (let i = 0; i < 100 && !asked.length; i++) await new Promise(resolve => setTimeout(resolve, 20))
  await new Promise(resolve => setTimeout(resolve, 100))
  await call(`/api/chats/${chat.id}/stop`, 'POST', {})
  const events = await going
  assert.ok(!events.some(event => event.type === 'rescuing'))
  assert.equal(asked.length, 1)
})

test('the preview runs no hook and names the plugins that will', async t => {
  const { install, call, chat, turn } = await app(t, () => plain('好。'))
  await install('预览', 'CicaTavern.transport.register({ beforeRequest(ctx) { return { system: ctx.system + "【钩子】" } } })')
  await turn('一')
  const preview = await call(`/api/chats/${chat.id}/prompt`)
  assert.deepEqual(preview.transportPlugins, ['预览'])
  assert.doesNotMatch(preview.systemPrompt, /【钩子】/)
})

test('a gate introduced across chunks by transport stops the saved story', async t => {
  const { call, chat, install, turn, asked } = await app(t, () => plain('抬头。\nGO', 'AL\n越界。'))
  await call('/api/cards/' + chat.cardId + '/game', 'PUT', {level:'light'})
  await install('标记', 'CicaTavern.transport.register({ beforeRequest() { return { streamReplaceRules: [["GOAL","【检定|灵巧|DC12】"]] } } })')
  const { node, events, error } = await turn('看')
  assert.ok(node, JSON.stringify(error))
  assert.equal(node.raw,'抬头。\n【检定|灵巧|DC12】')
  assert.equal(asked.length,1)
  assert.equal(events.at(-1).type,'done')
})

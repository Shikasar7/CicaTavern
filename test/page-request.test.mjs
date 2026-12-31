// SillyTavern's events around a turn's request, for the scripts on the page (server/page-request.mjs, web/request-scripts.js,
// web/compat.js answerRequest): what they are given, what of their changes goes out, the player asked first, and a turn
// that goes on as it was whenever they fail. The last test runs the app in a real browser.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { createPageAsks, fromTavern, throughPage } from '../server/page-request.mjs'
import { browserPath, openPage } from './browser-page.mjs'
import { STANDS_FOR } from '../web/shared/th-api.js'

const base = { chatId: 'c', providerApi: 'openai-completions', modelId: 'm1', stream: true, thinkingOff: false, effort: null }
const request = () => ({ system: '系统', messages: [{ role: 'user', content: '你好', cache: true }, { role: 'assistant', content: '嗯' }, { role: 'user', content: '走吧' }], maxTokens: 900 })
const through = (ask, options = {}) => {
  const notes = []
  return throughPage(request(), { ask: async (...args) => ask(...args), base, canUseTools: true, onNote: (name, text) => notes.push(`${name}|${text}`), ...options }).then(done => ({ done, notes }))
}
const TOOL = { type: 'function', function: { name: 'ref', description: '设'.repeat(5000), parameters: { type: 'object', properties: {} } } }

test('the scripts are given SillyTavern’s shape; what they left alone goes with the app’s own marks', async () => {
  let given
  const { done } = await through(asked => {
    given = structuredClone(asked)
    asked.messages[0].content += '加一句'
    asked.messages.at(-1).content = '走吧。'
    return { request: asked, by: ['甲'] }
  })
  assert.deepEqual(given.messages.map(m => [m.role, m.content]), [['system', '系统'], ['user', '你好'], ['assistant', '嗯'], ['user', '走吧']])
  assert.deepEqual([given.model, given.stream, given.max_tokens, given.chat_completion_source, given.type], ['m1', true, 900, 'custom', 'normal'])
  assert.equal(done.request.system, '系统加一句')
  assert.deepEqual(done.request.messages, [{ role: 'user', content: '你好', cache: true }, { role: 'assistant', content: '嗯' }, { role: 'user', content: '走吧。' }])
  assert.deepEqual(done.record, { by: ['甲'], system: true, history: true })
})

test('a tool’s long description goes whole; where no tool can go, the request goes as it was, nothing lost', async () => {
  const moved = asked => ({ request: { ...asked, messages: asked.messages.slice(-1), tools: [TOOL], tool_choice: 'none' }, by: ['甲'] })
  const { done } = await through(moved)
  assert.equal(done.pluginTools, true)
  assert.equal(done.request.tools[0].description.length, 5000)
  assert.equal(done.request.toolChoice, 'none')
  assert.equal(done.request.system, '')
  const without = await through(moved, { canUseTools: false })
  assert.equal(without.done, null)
  assert.match(without.notes[0], /^甲\|.*不能带工具/)
})

test('an answer of another shape, none, or one that changed nothing: the request as it was', async () => {
  for (const answer of [null, {}, { request: null, notes: [{ name: '甲', text: '出错' }] }, { request: { messages: '不是' } }, { request: { messages: [{ role: 'boss', content: 'x' }] } }, { request: { messages: [{ role: 'user', content: '长'.repeat(900_000) }] } }]) assert.equal((await through(() => answer)).done, null, JSON.stringify(answer)?.slice(0, 80))
  assert.equal((await through(asked => ({ request: asked, by: ['甲'] }))).done, null)
  assert.equal((await through(() => { throw new Error('x') })).done, null)
  assert.deepEqual(fromTavern({ messages: [{ role: 'user', content: 'a' }], tool_choice: { type: 'function', function: { name: 'f' } } }), { system: '', messages: [{ role: 'user', content: 'a' }], toolChoice: { name: 'f' } })
})

test('the page asked: its answer once, by the right chat; no answer in time or the page gone, and the turn goes on', async () => {
  let id = 0
  const asks = createPageAsks({ newId: () => `q${++id}`, waitMs: 40 })
  const sent = []
  let leave
  const ask = asks.forStream({ chatId: 'c1', tell: event => sent.push(event), onClose: gone => { leave = gone } })
  const first = ask({ messages: [] }, { canUseTools: true })
  assert.deepEqual(sent[0], { id: 'q1', request: { messages: [] }, canUseTools: true })
  assert.equal(asks.answer('other', 'q1', { by: [] }), false, 'another chat’s page does not answer for it')
  assert.equal(asks.answer('c1', 'q1', { by: ['甲'] }), true)
  assert.deepEqual(await first, { by: ['甲'] })
  assert.equal(asks.answer('c1', 'q1', {}), false)
  assert.match((await ask({}, {})).notes[0].text, /秒没有改完/)
  const last = ask({}, {})
  leave()
  assert.equal(await last, null)
  assert.equal(await ask({}, {}), null)
})

test('停止 while the page is waited for ends the turn at once, and nothing goes to the model', { timeout: 60000 }, async t => {
  let asked = 0
  const model = createServer((req, res) => {
    asked++
    res.end('{}')
  })
  await new Promise(resolve => model.listen(0, '127.0.0.1', resolve))
  const root = await mkdtemp(path.join(tmpdir(), 'tavern-page-stop-'))
  const app = createApp({ dataRoot: root, proxy: 'off', edition: 'release' })
  const server = await app.listen({ port: 0 })
  t.after(async () => {
    app.network.stop()
    for (const one of [server, model]) {
      one.closeAllConnections?.()
      one.close()
    }
    await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  })
  const send = (pathname, method, body) => fetch(`http://127.0.0.1:${server.address().port}${pathname}`, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: JSON.stringify(body) })
  const call = async (...args) => (await send(...args)).json()
  const added = await call('/api/providers', 'POST', { name: 'Fake', api: 'openai-completions', baseURL: `http://127.0.0.1:${model.address().port}/v1`, apiKey: 'sk-test', models: ['m1'] })
  await call('/api/settings', 'PUT', { model: `${added.id}/m1` })
  const card = await call('/api/cards/import', 'POST', { filename: '青.json', data: Buffer.from(JSON.stringify({ spec: 'chara_card_v2', data: { name: '青', first_mes: '你来了。' } })).toString('base64') })
  const chat = await call('/api/chats', 'POST', { cardId: card.id })
  const reply = await send(`/api/chats/${chat.id}/turn`, 'POST', { parentId: chat.path[0].id, input: '走吧', pageScripts: true })
  let text = ''
  const started = Date.now()
  for await (const chunk of reply.body) {
    text += Buffer.from(chunk).toString('utf8')
    if (text.includes('page_request') && !text.includes('"error"')) await call(`/api/chats/${chat.id}/stop`, 'POST', {})
  }
  assert.match(text, /"type":"page_request"/)
  assert.ok(Date.now() - started < 6000, `${Date.now() - started} ms`)
  assert.equal(asked, 0)
})

const skip = browserPath() ? false : 'no Chrome or Edge here'
const SCRIPT = `
const st = SillyTavern.getContext()
window.seen = { settings: 0 }
st.registerFunctionTool({ name: 'ref', description: 'd', parameters: {}, shouldRegister: () => false, action: async () => '' })
eventOn(tavern_events.CHAT_COMPLETION_PROMPT_READY, () => { throw new Error('这个监听坏了') })
eventOn(tavern_events.GENERATE_AFTER_DATA, data => { data.prompt.splice(1, 0, { role: 'system', content: '插进来的一条' }) })
eventMakeLast(tavern_events.CHAT_COMPLETION_SETTINGS_READY, async data => {
  data.messages[0].content = '【改过】' + data.messages[0].content
  data.temperature = 2
  if (st.canPerformToolCalls(data.type)) {
    data.tools = [st.ToolManager.tools.find(tool => tool.toFunctionOpenAI().function.name === 'ref').toFunctionOpenAI()]
    data.tool_choice = 'none'
  }
  replaceVariables({ versions: [getTavernVersion(), getTavernHelperVersion()], chats: (await getChatHistoryBrief()).length, loaded: st.chatCompletionSettings.preset_settings_openai }, { type: 'script', script_id: getScriptId() })
})`

test('in the app: a preset’s script changes the request once the player allows it, and not when they do not (drawn in a browser)', { skip, timeout: 120000 }, async t => {
  const seen = []
  const model = createServer(async (req, res) => {
    let text = ''
    for await (const chunk of req) text += chunk
    seen.push(JSON.parse(text))
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    res.end(`data: ${JSON.stringify({ choices: [{ delta: { content: '好。' }, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`)
  })
  await new Promise(resolve => model.listen(0, '127.0.0.1', resolve))
  const root = await mkdtemp(path.join(tmpdir(), 'tavern-page-request-'))
  const app = createApp({ dataRoot: root, proxy: 'off', edition: 'release' })
  const server = await app.listen({ port: 0 })
  let page = null
  t.after(async () => {
    await page?.close()
    app.network.stop()
    for (const one of [server, model]) {
      one.closeAllConnections?.()
      one.close()
    }
    await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  })
  const root_ = `http://127.0.0.1:${server.address().port}`
  const call = async (pathname, method = 'GET', body) => (await fetch(`${root_}${pathname}`, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: body ? JSON.stringify(body) : undefined })).json()
  const file = (name, json) => ({ filename: name, data: Buffer.from(JSON.stringify(json)).toString('base64') })
  const added = await call('/api/providers', 'POST', { name: 'Fake', api: 'openai-completions', baseURL: `http://127.0.0.1:${model.address().port}/v1`, apiKey: 'sk-test', models: ['m1'] })
  await call('/api/settings', 'PUT', { model: `${added.id}/m1`, privacyNotice: 99, autoFillChoices: false })
  const card = await call('/api/cards/import', 'POST', file('青.json', { spec: 'chara_card_v2', data: { name: '青', first_mes: '你来了。' } }))
  const preset = await call('/api/presets/import', 'POST', file('改请求.json', {
    prompts: [{ identifier: 'main', name: '主', role: 'system', content: '你是青。' }], prompt_order: [{ character_id: 100001, order: [{ identifier: 'main', enabled: true }] }],
    extensions: { tavern_helper: { scripts: [{ type: 'script', enabled: true, name: '改', id: 'gai', content: SCRIPT }] } },
  }))
  const chat = await call('/api/chats', 'POST', { cardId: card.id })
  await call(`/api/chats/${chat.id}/preset`, 'POST', { presetId: preset.id })
  page = await openPage(`${root_}/?mute`)
  await page.until("document.querySelector('.script-frame[data-loaded]')", 40000)
  await page.evaluate('new Promise(resolve => setTimeout(resolve, 800))')
  const say = text => page.evaluate(`(() => { const box = document.querySelector('#composer textarea'); box.value = ${JSON.stringify(text)}; box.dispatchEvent(new Event('input', { bubbles: true })); document.querySelector('#composer').requestSubmit() })()`)
  await say('走吧')
  await page.until("document.querySelector('.request-ask[open]')", 20000)
  assert.equal(seen.length, 0, 'nothing goes before the player has answered')
  assert.match(await page.evaluate("document.querySelector('.request-ask').textContent"), /预设「改请求」/)
  await page.evaluate("document.querySelector('.request-ask .primary').click()")
  await page.until("document.querySelectorAll('.msg.assistant').length === 2 && !document.querySelector('.msg.streaming')", 40000)
  assert.match(seen[0].messages[0].content, /^【改过】[\s\S]*你是青。/)
  assert.ok(JSON.stringify(seen[0].messages).includes('插进来的一条'), 'the listener before it failed; the rest went on')
  assert.equal(seen[0].tools[0].function.name, 'ref')
  assert.notEqual(seen[0].temperature, 2, 'a setting that is the provider’s stays')
  assert.equal((await call(`/api/presets/${preset.id}/script-permissions`)).request, 'allow', 'kept')
  const log = JSON.stringify(await app.diagnostics.list())
  assert.match(log, /这个监听坏了/)
  assert.match(log, /temperature/)
  const kept = await page.evaluate("Object.keys(localStorage).map(key => localStorage.getItem(key)).find(text => text.includes('1.13.5')) ?? ''")
  assert.ok(kept.includes(STANDS_FOR.helper))
  assert.match(kept, /改请求/)
  // Not allowed: the next one goes as the app made it, unasked.
  await call(`/api/presets/${preset.id}/script-permissions`, 'PUT', { kind: 'request', decision: 'deny' })
  await page.evaluate('location.reload()')
  await page.evaluate('new Promise(resolve => setTimeout(resolve, 1500))').catch(() => {})
  await page.until("document.querySelector('.script-frame[data-loaded]')", 40000)
  await page.evaluate('new Promise(resolve => setTimeout(resolve, 800))')
  await say('再走')
  await page.until("document.querySelectorAll('.msg.assistant').length === 3 && !document.querySelector('.msg.streaming')", 40000)
  assert.ok(!JSON.stringify(seen.at(-1)).includes('改过') && !seen.at(-1).tools)
})

// 声明式的脚本宏 (plans/58 第 1.5 节): registerMacroLike({ name, text }) / ({ name, replace: '变量路径' }). A server script's
// go over each turn as its function ones do; a page script's are kept on the chat by the server and go over each turn
// with no page open, until the script is off (then they are not put in, and the next registration drops them).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { applyDeclared, declaredMacro } from '../server/macros.mjs'
import { helperSummary } from '../server/helper-scripts.mjs'
import { frame } from './frame-vm.mjs'

const { createApp } = await import('../server/http.mjs')

const script = (name, content) => ({ type: 'script', enabled: true, name, id: name, content, info: '', button: { enabled: true, buttons: [] } })
const cardJson = (name, scripts) => ({
  spec: 'chara_card_v2',
  data: { name, first_mes: '蝉鸣。\n<initvar>\n心情: 平\n</initvar>', extensions: { tavern_helper: { scripts } } },
})

async function setup(t) {
  const sent = []
  const model = createServer(async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    sent.push(body)
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ choices: [{ message: { content: '她点头。' }, finish_reason: 'stop' }], usage: { prompt_tokens: 10, completion_tokens: 5 } }))
  })
  await new Promise(resolve => model.listen(0, '127.0.0.1', resolve))
  const root = await mkdtemp(path.join(tmpdir(), 'tavern-declared-'))
  const app = createApp({ dataRoot: root, proxy: 'off', edition: 'release' })
  const server = await app.listen({ port: 0 })
  t.after(async () => {
    model.closeAllConnections()
    model.close()
    app.network?.stop()
    server.closeAllConnections?.()
    server.close()
    await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  })
  const base = `http://127.0.0.1:${server.address().port}`
  const send = (p, body, method = 'POST') => fetch(base + p, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: body === undefined ? undefined : JSON.stringify(body) })
  const get = async p => (await fetch(base + p)).json()
  const provider = await (await send('/api/providers', { name: '本机', api: 'openai-completions', baseURL: `http://127.0.0.1:${model.address().port}/v1`, apiKey: 'sk-test', models: ['writer'] })).json()
  await send('/api/settings', { model: `${provider.id}/writer`, autoFillChoices: false }, 'PUT')
  const importCard = async (name, scripts) => (await send('/api/cards/import', { filename: 'c.json', data: Buffer.from(JSON.stringify(cardJson(name, scripts))).toString('base64') })).json()
  const turn = async (chat, input) => {
    const latest = await get(`/api/chats/${chat.id}`)
    assert.match(await (await send(`/api/chats/${chat.id}/turn`, { parentId: latest.path.at(-1).id, input })).text(), /"type":"done"/)
    return JSON.parse(sent.at(-1)).messages.at(-1).content
  }
  return { send, get, importCard, turn }
}

test('a declared macro: its name, its text or the variable at its path, any case', () => {
  assert.deepEqual(declaredMacro({ name: ' 天气 ', text: '下雨' }), { name: '天气', text: '下雨' })
  assert.deepEqual(declaredMacro({ name: '心情', replace: 'stat_data.心情' }), { name: '心情', path: 'stat_data.心情' })
  for (const bad of [null, {}, { name: '', text: 'x' }, { name: 'a:b', text: 'x' }, { name: '{x}', text: 'x' }, { name: 'x' }, { name: 'x'.repeat(41), text: 'x' }]) assert.equal(declaredMacro(bad), null, JSON.stringify(bad))
  const read = p => ({ 'stat_data.心情': '好' })[p]
  assert.equal(applyDeclared('{{天气}}，{{ 心情 }}，{{Weather}}，{{别的}}', [{ name: '天气', text: '下雨' }, { name: '心情', path: 'stat_data.心情' }, { name: 'weather', text: 'rain' }], read), '下雨，好，rain，{{别的}}')
  assert.equal(applyDeclared('{{a.b}} {{aXb}}', [{ name: 'a.b', text: '1' }]), '1 {{aXb}}', 'the name is taken as written')
})

test("a server script's declared macros go over each turn's message, the variable's as it is then", async t => {
  const { send, importCard, turn } = await setup(t)
  const CODE = `registerMacroLike({ name: '天气', text: '下雨' })
registerMacroLike({ name: '心情', replace: 'stat_data.心情' })
const gone = registerMacroLike({ name: '走了', text: '不该在' })
gone.unregister()
eventOn(Mvu.events.VARIABLE_UPDATE_ENDED, () => {})`
  const card = await importCard('声明', [script('宏', CODE)])
  assert.equal(helperSummary([script('宏', CODE)])[0].kind, 'hooks')
  const chat = await (await send('/api/chats', { cardId: card.id })).json()
  const message = await turn(chat, '外面{{天气}}，我{{心情}}，{{走了}}')
  assert.match(message, /外面下雨，我平，\{\{走了\}\}/)
})

test("a page script's declared macro is kept on the chat and put in with no page open, till the script is off", async t => {
  const { send, get, importCard, turn } = await setup(t)
  const PAGE = `$(() => { $('body').append('<div>面板</div>') })`
  const card = await importCard('页面', [script('面板', PAGE)])
  // A page script that registers a function macro: 检查这张卡 says it expands only while the page is open.
  assert.ok(helperSummary([script('面板', `${PAGE}\nregisterMacroLike(/<x>/g, () => 'y')`)])[0].uses.includes('fnMacro'))
  const chat = await (await send('/api/chats', { cardId: card.id })).json()
  const before = (await get(`/api/chats/${chat.id}`)).updatedAt
  const register = body => send(`/api/chats/${chat.id}/script-macros`, { owner: card.id, script: '面板', ...body })
  let res = await register({ name: '天色', text: '黄昏' })
  assert.equal(res.status, 200)
  assert.equal((await res.json()).macros, 1)
  await register({ name: '心情', replace: 'stat_data.心情' })
  // The same again changes nothing; the chat keeps its time (the page does not take it for a change of the story).
  assert.equal((await (await register({ name: '天色', text: '黄昏' })).json()).macros, 2)
  assert.equal((await get(`/api/chats/${chat.id}`)).updatedAt, before)
  // Only a script running on the page now, by the owner its frame has.
  assert.equal((await send(`/api/chats/${chat.id}/script-macros`, { owner: card.id, script: '别的', name: 'x', text: 'y' })).status, 400)
  assert.equal((await send(`/api/chats/${chat.id}/script-macros`, { owner: 'preset:x', script: '面板', name: 'x', text: 'y' })).status, 400)
  assert.equal((await register({ name: 'a:b', text: 'y' })).status, 400)
  assert.match(await turn(chat, '{{天色}}了，我{{心情}}'), /黄昏了，我平/)
  // Unregistered: gone.
  assert.equal((await (await register({ name: '心情', remove: true })).json()).macros, 1)
  assert.match(await turn(chat, '{{天色}}，{{心情}}'), /黄昏，\{\{心情\}\}/)
  // The card's scripts off: not put in, and dropped with that turn.
  await send(`/api/cards/${card.id}/scripts`, { on: false }, 'PUT')
  assert.match(await turn(chat, '{{天色}}'), /\{\{天色\}\}/)
  assert.equal((await register({ name: 'x', text: 'y' })).status, 400)
  await send(`/api/cards/${card.id}/scripts`, { on: true }, 'PUT')
  assert.equal((await (await register({ name: 'x', text: 'y' })).json()).macros, 1, 'on again, only what it registers anew')
  assert.match(await turn(chat, '{{天色}}{{x}}'), /\{\{天色\}\}y/)
})

test("a frame's declared macro: {{name}} in its own substitudeMacros, and asked of the page to keep; the function form only here", async () => {
  const f = frame()
  const asked = await f.run(`globalThis.out = []
registerMacroLike({ name: '天色', text: '黄昏' })
registerMacroLike(/<x>/g, () => 'y')
registerMacroLike({ name: 'a:b', text: 'no' })
out.push(substitudeMacros('{{天色}}<x>'))
unregisterMacroLike('天色')
out.push(substitudeMacros('{{天色}}'))
unregisterMacroLike('不在')`)
  assert.deepEqual([...f.context.out], ['黄昏y', '{{天色}}'])
  assert.deepEqual(asked.filter(one => one.op === 'macroLike').map(one => ({ ...one.args })), [{ name: '天色', text: '黄昏', script: '' }, { name: '天色', remove: true, script: '' }, { name: '不在', remove: true, script: '' }], 'one kept from before the page opened is the server\'s to drop')
})

test('a plugin with 给模型加指示 off: neither its server script\'s macros nor its page script\'s are put in; on again both are', async t => {
  const { send, get, importCard, turn } = await setup(t)
  const card = await importCard('茶馆', [])
  const file = { format: 'cicatavern-plugin', version: 1, name: '宏插件', about: '', pages: {}, scripts: [
    script('服务端', "registerMacroLike({ name: '服务端宏', text: '服务端的字' })\neventOn(Mvu.events.VARIABLE_UPDATE_ENDED, () => {})"),
    script('页面', "registerMacroLike({ name: '页面宏', text: '页面的字' })\n$(() => { $('body').append('<div>面板</div>') })"),
  ] }
  const { id, uses } = await (await send('/api/plugins/import', { filename: 'x.json', data: Buffer.from(JSON.stringify(file)).toString('base64') })).json()
  assert.ok(uses.includes('inject'))
  await send(`/api/plugins/${id}`, { on: true }, 'PUT')
  const chat = await (await send('/api/chats', { cardId: card.id })).json()
  assert.equal((await send(`/api/chats/${chat.id}/script-macros`, { owner: `plugin:${id}`, script: '宏插件/页面', name: '页面宏', text: '页面的字' })).status, 200)
  const ask = async () => /看 (\S+) (\S+)/.exec(await turn(chat, '看 {{页面宏}} {{服务端宏}} 。')).slice(1)
  assert.deepEqual(await ask(), ['页面的字', '服务端的字'])
  await send(`/api/plugins/${id}/abilities`, { code: 'inject', on: false }, 'PUT')
  assert.deepEqual((await get('/api/plugins'))[0].off, ['inject'])
  assert.deepEqual(await ask(), ['{{页面宏}}', '{{服务端宏}}'])
  await send(`/api/plugins/${id}/abilities`, { code: 'inject', on: true }, 'PUT')
  assert.deepEqual(await ask(), ['页面的字', '服务端的字'])
})

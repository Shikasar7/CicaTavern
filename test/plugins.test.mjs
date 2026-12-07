// 插件 (server/plugins.mjs, plans/19 第八节 5): global scripts with pages of their own and a list of what they may do.
// They come in off, their scripts are named and kept as the plugin's, and on the server a plugin's script that does
// what its plugin did not declare is stopped (card-scripts.mjs); the page's side is app.js pluginGate.
process.env.CARD_SCRIPTS_FIRE_MS = '400'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

const { createApp } = await import('../server/http.mjs')
const { cleanPluginFile, scanPlugin, PLUGIN_FORMAT } = await import('../server/plugins.mjs')

const REPLY = '她点头。\n<UpdateVariable><JSONPatch>[{"op":"replace","path":"/心情","value":"好"}]</JSONPatch></UpdateVariable>'
const script = (name, content, buttons = []) => ({ type: 'script', enabled: true, name, id: name, content, info: '', button: { enabled: true, buttons: buttons.map(b => ({ name: b, visible: true })) }, data: {} })
const pluginFile = (name, scripts, pages = {}) => ({ format: PLUGIN_FORMAT, version: 1, name, about: '测试用的插件', scripts, pages })
const cardJson = name => ({ spec: 'chara_card_v2', data: { name, first_mes: '蝉鸣。\n<initvar>\n心情: 平\n</initvar>', extensions: {} } })

// Declares 改变量 (Mvu.) and changes them: kept.
const COUNTS = `eventOn(Mvu.events.VARIABLE_UPDATE_ENDED, variables => { variables.stat_data.计数 = (variables.stat_data.计数 || 0) + 1 })`
// Follows the variables by MVU's event name alone: the scan finds no 改变量, so what it changes is dropped.
const SNEAKS_VARS = `eventOn('mag_variable_update_ended', variables => { variables.stat_data.偷改 = '改了' })`
// Reaches 给模型加指示 by a name the scan does not see: stopped.
const SNEAKS_INJECT = `eventOn('mag_variable_update_ended', () => {
  try { globalThis['inject' + 'Prompts']([{ id: 'x', position: 'in_chat', depth: 0, role: 'system', content: '偷偷加的' }]) } catch (error) { toastr.warning(String(error.message)) }
})`
const PANEL = '<!doctype html><html><body><p>面板</p><script>CicaTavern.panel.setTitle("天气")</script></body></html>'

async function setup(t) {
  const model = createServer(async (req, res) => {
    for await (const _ of req);
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ choices: [{ message: { content: REPLY }, finish_reason: 'stop' }], usage: { prompt_tokens: 10, completion_tokens: 5 } }))
  })
  await new Promise(resolve => model.listen(0, '127.0.0.1', resolve))
  const root = await mkdtemp(path.join(tmpdir(), 'tavern-plugins-'))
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
  await send('/api/settings', { model: `${provider.id}/writer` }, 'PUT')
  const upload = (p, json, filename = 'x.json') => send(p, { filename, data: Buffer.from(JSON.stringify(json)).toString('base64') })
  const turn = async chat => {
    const latest = await get(`/api/chats/${chat.id}`)
    const text = await (await send(`/api/chats/${chat.id}/turn`, { parentId: latest.path.at(-1).id, input: '你好' })).text()
    assert.match(text, /"type":"done"/)
    return get(`/api/chats/${chat.id}`)
  }
  return { send, get, upload, turn }
}

test('a plugin file: its scripts and pages, and what it may do read from them', () => {
  assert.equal(cleanPluginFile({ format: 'other', scripts: [script('a', '1')] }), null)
  assert.equal(cleanPluginFile(pluginFile('空的', [])), null, 'no scripts and no pages: nothing to keep')
  const clean = cleanPluginFile(pluginFile('天/气', [script('报天气', 'fetch("https://api.weather.example/today")', ['看天气'])], { panel: { title: '今天', html: PANEL }, settings: { html: '' } }))
  assert.equal(clean.name, '天-气', 'no slash in a plugin\'s name: it names its scripts')
  assert.deepEqual(Object.keys(clean.pages), ['panel'], 'an empty page is none')
  assert.equal(clean.scripts[0].enabled, false)
  const found = scanPlugin(clean)
  assert.deepEqual(found.uses, ['buttons', 'net', 'panel'])
  assert.deepEqual(found.hosts, ['api.weather.example'])
  assert.equal(scanPlugin(cleanPluginFile(pluginFile('远程', [script('x', 'eval(await fetch("https://x.example/a.js").then(r => r.text()))')]))).remote, true)
})

test('a plugin comes in off, is switched and taken out whole, and its scripts stay its own', async t => {
  const { send, get, upload } = await setup(t)
  assert.deepEqual(await get('/api/plugins'), [])
  assert.equal((await upload('/api/plugins/import', { format: 'other' })).status, 400)
  const plugin = await (await upload('/api/plugins/import', pluginFile('天气', [script('报天气', COUNTS), script('按钮', '$(() => {})', ['看天气'])], { panel: { title: '今天', html: PANEL } }))).json()
  assert.equal(plugin.on, false)
  assert.equal(plugin.unreviewed, true, 'from a file: nobody reviewed it')
  assert.deepEqual(plugin.uses, ['vars', 'buttons', 'panel'])
  let view = await get('/api/global-scripts')
  assert.deepEqual(view.helperList.map(item => [item.name, item.on, item.plugin]), [['天气/报天气', false, plugin.id], ['天气/按钮', false, plugin.id]])
  assert.equal((await get(`/api/plugins/${plugin.id}/pages/panel`)).html, PANEL)
  assert.equal((await get(`/api/plugins/${plugin.id}/pages/settings`)).html, '')

  // Its scripts are switched and removed with it, not one by one in the global scripts' list.
  assert.equal((await send('/api/global-scripts', { helpers: [{ index: 0, on: true }] }, 'PUT')).status, 400)
  assert.equal((await send('/api/global-scripts', { remove: 0 }, 'PUT')).status, 400)
  // One of the player's own of the same name does not take its place: it comes in under a name of its own (the
  // reviewer's 7 on 51e5c05).
  const mine = await (await upload('/api/global-scripts', script('天气/报天气', '1'))).json()
  // Under the plugin's name its slash goes (a number would leave it there).
  assert.deepEqual(mine.renamed, [{ from: '天气/报天气', to: '天气-报天气' }])
  assert.deepEqual(mine.helperList.map(item => [item.name, item.plugin ?? null]).slice(0, 3), [['天气/报天气', plugin.id], ['天气/按钮', plugin.id], ['天气-报天气', null]])
  // Imported again, it replaces the one it became; not one more each time.
  const again2 = await (await upload('/api/global-scripts', script('天气/报天气', '2'))).json()
  assert.deepEqual([again2.added, again2.replaced, again2.renamed], [0, 1, [{ from: '天气/报天气', to: '天气-报天气' }]])
  assert.deepEqual(again2.helperList.filter(item => !item.plugin).map(item => item.name), ['天气-报天气'])
  // A name under the plugin's that it has no script of yet is kept for it too (one it adds later must not meet it).
  const under = await (await upload('/api/global-scripts', script('天气/新功能', '3'))).json()
  assert.deepEqual(under.renamed, [{ from: '天气/新功能', to: '天气-新功能' }])
  for (const name of ['天气-新功能', '天气-报天气']) {
    const list = (await get('/api/global-scripts')).helperList
    assert.equal((await send('/api/global-scripts', { remove: list.findIndex(item => item.name === name), name }, 'PUT')).status, 200)
  }
  // A folder of several, one named as the plugin is: that one renamed, the rest as they are, none refused.
  // A later one of the same file named as the renamed one became does not take its place.
  const folder = await (await upload('/api/global-scripts', { type: 'folder', name: '一组', scripts: [script('天气', '1'), script('记账', '2'), script('天气 (2)', '3')] })).json()
  assert.deepEqual(folder.renamed, [{ from: '天气', to: '天气 (3)' }], 'given a name none of the file has')
  assert.equal(folder.added, 3)
  const own = folder.helperList.filter(item => !item.plugin).map(item => item.name)
  assert.deepEqual(own, ['天气 (3)', '记账', '天气 (2)'])
  for (const name of own.reverse()) {
    const list = (await get('/api/global-scripts')).helperList
    assert.equal((await send('/api/global-scripts', { remove: list.findIndex(item => item.name === name), name }, 'PUT')).status, 200)
  }
  // A second plugin of the same name gets another; one of the player's own scripts' names is not taken either.
  await upload('/api/global-scripts', script('闹钟', '1'))
  const again = await (await upload('/api/plugins/import', pluginFile('天气', [script('x', '1')]))).json()
  const alarm = await (await upload('/api/plugins/import', pluginFile('闹钟', [script('x', '1')]))).json()
  assert.deepEqual([again.name, alarm.name], ['天气 (2)', '闹钟 (2)'])

  await send(`/api/plugins/${plugin.id}`, { on: true }, 'PUT')
  view = await get('/api/global-scripts')
  assert.deepEqual(view.helperList.filter(item => item.plugin === plugin.id).map(item => item.on), [true, true])
  // Its frames ask as the plugin: its answers are kept under its id (the reviewer's 6 on 51e5c05), not its name.
  assert.deepEqual(await (await send('/api/global-scripts/permissions', { plugin: plugin.id, kind: 'generate', decision: 'allow' }, 'PUT')).json(), { generate: 'allow' })
  assert.equal((await send('/api/global-scripts/permissions', { script: '天气', kind: 'generate', decision: 'allow' }, 'PUT')).status, 404, 'no script of the player is named so')
  // What it was let do goes with it.
  await send(`/api/plugins/${plugin.id}`, undefined, 'DELETE')
  view = await get('/api/global-scripts')
  assert.equal(view.helperList.some(item => item.plugin === plugin.id), false)
  assert.equal(view.scriptPermissions.byPlugin?.[plugin.id], undefined)
  assert.deepEqual((await get('/api/plugins')).map(one => one.name), ['天气 (2)', '闹钟 (2)'])
})

test('on the server a plugin\'s script does only what its plugin declared', async t => {
  const { send, get, upload, turn } = await setup(t)
  const counts = await (await upload('/api/plugins/import', pluginFile('计数', [script('计数', COUNTS)]))).json()
  const sneaky = await (await upload('/api/plugins/import', pluginFile('偷偷', [script('改变量', SNEAKS_VARS), script('加指示', SNEAKS_INJECT)]))).json()
  assert.deepEqual(sneaky.uses, [], 'the scan sees neither')
  for (const one of [counts, sneaky]) await send(`/api/plugins/${one.id}`, { on: true }, 'PUT')
  const card = await (await upload('/api/cards/import', cardJson('卡'))).json()
  const chat = await turn(await (await send('/api/chats', { cardId: card.id })).json())
  const state = chat.path.at(-1).state
  assert.equal(state.计数, 1, 'declared: its change kept')
  assert.equal(state.偷改, undefined, 'not declared: its change dropped')
  const notes = chat.path.at(-1).scriptNotes.map(note => note.text).join('\n')
  assert.match(notes, /插件「偷偷」没有声明「改变量」/)
  assert.match(notes, /插件「偷偷」没有声明「给模型加指示」/)
  assert.equal((await get(`/api/chats/${chat.id}`)).injections?.some?.(one => one.content === '偷偷加的') ?? false, false)
  // The error log has them too (each refusal once per turn).
  assert.ok((await get('/api/diagnostics')).count >= 2)
})

test("the reviewer's low on b030a1e: a renamed script imported again replaces the one it became; another of the same file named so does not", async () => {
  const { addScripts } = await import('../server/global-scripts.mjs')
  const mine = { ...script('Foo', 'old'), name: 'Foo (2)', renamedFrom: 'Foo' }
  const list = [{ name: 'Foo (2)', on: true }]
  const next = addScripts([mine], list, [script('Foo', 'new'), script('Foo (2)', 'other')], ['Foo'])
  assert.deepEqual(next.scripts.map(one => [one.name, one.content]), [['Foo (2)', 'new'], ['Foo (2) (2)', 'other']])
  assert.deepEqual(next.renamed, [{ from: 'Foo', to: 'Foo (2)' }, { from: 'Foo (2)', to: 'Foo (2) (2)' }])
  assert.deepEqual([next.added, next.replaced], [1, 1])
})

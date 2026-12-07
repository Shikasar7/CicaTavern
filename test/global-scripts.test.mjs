// 全局脚本 (server/global-scripts.mjs): Tavern Helper scripts the player imports on their own, a script or a folder
// exported from Tavern Helper. They come in switched off, run in every chat once on (before the preset's and the
// card's, server/card-scripts.mjs), keep storage and permissions of their own, and a new version replaces the old.
process.env.CARD_SCRIPTS_FIRE_MS = '400'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

const { createApp } = await import('../server/http.mjs')
const { addScripts, scriptsOfFile } = await import('../server/global-scripts.mjs')

const REPLY = '她点头。\n<UpdateVariable><JSONPatch>[{"op":"replace","path":"/心情","value":"好"}]</JSONPatch></UpdateVariable>'
// Each leaves its mark in 顺序 at a chat's start and after each reply: the order they ran in.
const marks = who => `
eventOn(Mvu.events.VARIABLE_INITIALIZED, variables => { variables.stat_data.开局 = (variables.stat_data.开局 || '') + '${who}' })
eventOn(Mvu.events.VARIABLE_UPDATE_STARTED, variables => { variables.stat_data.顺序 = '' })
eventOn(Mvu.events.VARIABLE_UPDATE_ENDED, variables => {
  variables.stat_data.顺序 = (variables.stat_data.顺序 || '') + '${who}'
  localStorage.setItem('n', String(Number(localStorage.getItem('n') || 0) + 1))
  variables.stat_data['${who}计数'] = Number(localStorage.getItem('n'))
})
eventOn('同名按钮', () => {
  const data = Mvu.getMvuData({ type: 'message', message_id: 'latest' })
  data.stat_data.按下 = (data.stat_data.按下 || '') + '${who}'
  Mvu.replaceMvuData(data, { type: 'message', message_id: 'latest' })
})`
const ASKS_MODEL = `
eventOn(Mvu.events.VARIABLE_UPDATE_ENDED, async variables => {
  try {
    variables.stat_data.总结 = await generate({ user_input: '一句话总结' })
  } catch (error) {
    variables.stat_data.总结错误 = error.message
  }
})`
const PANEL = `$(() => { replaceScriptButtons([{ name: '设置', visible: true }]); eventOn(getButtonEvent('设置'), () => {}) })`

const script = (name, content, buttons = []) => ({ type: 'script', enabled: true, name, id: name, content, info: '', button: { enabled: true, buttons: buttons.map(b => ({ name: b, visible: true })) }, data: {} })
const cardJson = (name, scripts) => ({
  spec: 'chara_card_v2',
  data: { name, first_mes: '蝉鸣。\n<initvar>\n心情: 平\n</initvar>', extensions: scripts.length ? { tavern_helper: { scripts } } : {} },
})
const presetJson = (name, scripts) => ({
  name,
  prompts: [{ identifier: 'main', name: '主提示', role: 'system', content: '你是叙述者。' }, { identifier: 'chatHistory', name: 'Chat History', marker: true }],
  prompt_order: [{ character_id: 100001, order: [{ identifier: 'main', enabled: true }, { identifier: 'chatHistory', enabled: true }] }],
  extensions: scripts.length ? { tavern_helper: { scripts, variables: {} } } : {},
})

async function setup(t) {
  const model = createServer(async (req, res) => {
    for await (const _ of req);
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ choices: [{ message: { content: REPLY }, finish_reason: 'stop' }], usage: { prompt_tokens: 10, completion_tokens: 5 } }))
  })
  await new Promise(resolve => model.listen(0, '127.0.0.1', resolve))
  const root = await mkdtemp(path.join(tmpdir(), 'tavern-global-scripts-'))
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

test('a Tavern Helper script file: one script, a folder, or one from before `button`; a card or a preset is none', () => {
  const one = scriptsOfFile(script('面板', PANEL, ['设置']))
  assert.deepEqual(one.map(s => [s.name, s.enabled, s.button.buttons.map(b => b.name)]), [['面板', false, ['设置']]], 'switched off, as Tavern Helper imports it')
  const folder = scriptsOfFile({ type: 'folder', name: '一组', enabled: true, scripts: [script('甲', '1'), script('乙', '2')] })
  assert.deepEqual(folder.map(s => s.name), ['甲', '乙'])
  const old = scriptsOfFile({ name: '旧版', id: 'x', content: 'eventOn(a)', info: '', buttons: [{ name: '按我', visible: true }, { name: '藏着', visible: false }] })
  assert.deepEqual(old[0].button, { enabled: true, buttons: [{ name: '按我', visible: true }, { name: '藏着', visible: false }] })
  assert.deepEqual(scriptsOfFile(cardJson('卡', [script('x', '1')])), [])
  assert.deepEqual(scriptsOfFile(presetJson('预设', [script('x', '1')])), [])
  assert.deepEqual(scriptsOfFile('nope'), [])

  // A new version of one is put where the old one stood, switched off (its code not seen yet); a new one goes last, off.
  const first = addScripts([], [], folder)
  const list = first.list.map((item, i) => ({ ...item, on: i === 0 }))
  const next = addScripts(first.scripts, list, [{ ...folder[0], content: '新' }, { ...folder[1], name: '丙' }])
  assert.deepEqual([next.added, next.replaced], [1, 1])
  assert.deepEqual(next.scripts.map(s => [s.name, s.content]), [['甲', '新'], ['乙', '2'], ['丙', '2']])
  assert.deepEqual(next.list.map(item => item.on), [false, false, false])
  assert.throws(() => addScripts([], [], Array.from({ length: 41 }, (_, i) => ({ ...folder[0], name: `s${i}` }))), error => error.limit === 'count')
})

test('global scripts run in every chat once switched on, before the preset\'s and the card\'s, each with its own storage', async t => {
  const { send, get, upload, turn } = await setup(t)
  assert.deepEqual(await get('/api/global-scripts'), { helperList: [], helperReadAt: '', scriptPermissions: {}, plugins: [], gonePlugins: [] })
  // Not a script file: refused, saying where such scripts go.
  assert.equal((await upload('/api/global-scripts', presetJson('预设', [script('x', '1')]))).status, 400)

  let view = await (await upload('/api/global-scripts', { type: 'folder', name: '一组', scripts: [script('全局钩子', marks('G')), script('全局面板', PANEL, ['设置'])] })).json()
  assert.deepEqual([view.added, view.replaced], [2, 0])
  assert.deepEqual(view.helperList.map(item => [item.name, item.kind, item.on]), [['全局钩子', 'hooks', false], ['全局面板', 'custom', false]])
  // The text is there to read before switching it on.
  assert.match((await get('/api/global-scripts/0')).content, /VARIABLE_INITIALIZED/)
  assert.equal((await send('/api/global-scripts/9', undefined, 'GET')).status, 404)

  const preset = await (await upload('/api/presets/import', presetJson('带脚本的预设', [script('预设钩子', marks('P'))]))).json()
  const card = await (await upload('/api/cards/import', cardJson('卡', [script('卡钩子', marks('C'))]))).json()
  await send('/api/settings', { presetId: preset.id }, 'PUT')
  let chat = await (await send('/api/chats', { cardId: card.id })).json()
  assert.equal(chat.path[0].state.开局, 'PC', 'off: not run')
  assert.deepEqual(await get('/api/global-scripts/script-buttons'), { page: [], server: [] })

  view = await (await send('/api/global-scripts', { helpers: [{ index: 0, on: true }, { index: 1, on: true }] }, 'PUT')).json()
  assert.deepEqual(view.helperList.map(item => item.on), [true, true])
  assert.deepEqual((await get('/api/global-scripts/script-buttons')).page.map(s => [s.name, s.buttons]), [['全局面板', ['设置']]])
  chat = await (await send('/api/chats', { cardId: card.id })).json()
  assert.equal(chat.path[0].state.开局, 'GPC', 'the global ones, the preset\'s, then the card\'s')
  chat = await turn(chat)
  assert.equal(chat.path.at(-1).state.顺序, 'GPC')
  assert.deepEqual([chat.path.at(-1).state.G计数, chat.path.at(-1).state.P计数, chat.path.at(-1).state.C计数], [1, 1, 1], 'each its own storage')
  // A chat on another preset, of a card without scripts: the global ones still.
  const plain = await (await upload('/api/cards/import', cardJson('素卡', []))).json()
  await send('/api/settings', { presetId: '' }, 'PUT')
  const other = await turn(await (await send('/api/chats', { cardId: plain.id })).json())
  assert.equal(other.path.at(-1).state.顺序, 'G')
  // A button of the same name: a press reaches only its own.
  const pressed = async owner => (await (await send(`/api/chats/${chat.id}/script-event`, { type: '同名按钮', args: [], owner })).json()).chat.path.at(-1).state.按下
  assert.equal(await pressed('global'), 'G')
  assert.equal(await pressed('card'), 'GC')

  // A new version, imported again: in its place, off until it is switched on again (by name: the row it was).
  view = await (await upload('/api/global-scripts', script('全局钩子', marks('H')))).json()
  assert.deepEqual([view.added, view.replaced], [0, 1])
  assert.deepEqual(view.helperList.map(item => [item.name, item.on]), [['全局钩子', false], ['全局面板', true]])
  assert.equal((await send('/api/global-scripts', { helpers: [{ index: 0, name: '全局面板', on: true }] }, 'PUT')).status, 409, 'a row that is another script now')
  view = await (await send('/api/global-scripts', { helpers: [{ index: 0, name: '全局钩子', on: true }] }, 'PUT')).json()
  assert.deepEqual(view.helperList.map(item => [item.name, item.on]), [['全局钩子', true], ['全局面板', true]])
  chat = await turn(chat)
  assert.equal(chat.path.at(-1).state.顺序, 'HPC')
  // Taken out: gone from every chat.
  view = await (await send('/api/global-scripts', { remove: 0 }, 'PUT')).json()
  assert.deepEqual(view.helperList.map(item => [item.name, item.on]), [['全局面板', true]])
  chat = await turn(chat)
  assert.equal(chat.path.at(-1).state.顺序, 'PC')
})

test('global scripts call the model by their own permission', async t => {
  const { send, get, upload, turn } = await setup(t)
  await upload('/api/global-scripts', script('总结', ASKS_MODEL))
  await send('/api/global-scripts', { helpers: [{ index: 0, on: true }] }, 'PUT')
  const card = await (await upload('/api/cards/import', cardJson('卡', []))).json()
  // The card's permission does not cover them.
  await send(`/api/cards/${card.id}/script-permissions`, { model: true }, 'PUT')
  let chat = await turn(await (await send('/api/chats', { cardId: card.id })).json())
  assert.match(chat.path.at(-1).state.总结错误, /全局脚本「总结」没有被允许/)
  assert.match(chat.path.at(-1).scriptNotes.map(note => note.text).join(), /全局脚本「总结」.*「权限」/)
  // Allowed by its own name: only that script.
  assert.equal((await send('/api/global-scripts/permissions', { script: '别的', kind: 'generate', decision: 'allow' }, 'PUT')).status, 404, 'no script of that name')
  assert.deepEqual(await (await send('/api/global-scripts/permissions', { script: '总结', kind: 'generate', decision: 'allow' }, 'PUT')).json(), { generate: 'allow' })
  assert.equal((await get('/api/global-scripts')).scriptPermissions.byScript.总结.generate, 'allow')
  chat = await turn(chat)
  assert.match(chat.path.at(-1).state.总结, /她点头/)
  // Another script imported later is not allowed by it; a new version of this one is asked again.
  await upload('/api/global-scripts', script('总结二', ASKS_MODEL))
  assert.equal((await get('/api/global-scripts')).scriptPermissions.byScript.总结二, undefined)
  await upload('/api/global-scripts', script('总结', ASKS_MODEL))
  assert.equal((await get('/api/global-scripts')).scriptPermissions.byScript.总结, undefined)
})

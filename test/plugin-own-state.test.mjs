// 插件 (plans/19 第八节 5) are their own, not the open card's (the reviewer's findings on the release-p0 merge): their
// windows run by the plugin's own state even in the chat of a card whose scripts are off or held by the workshop; what
// their scripts keep (a script's variables in the page, its storage on a chat) is under the plugin's id, so a script of
// the player's with the same name after the plugin is gone starts with nothing of it.
process.env.CARD_SCRIPTS_FIRE_MS = '400'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { browserPath, openPage } from './browser-page.mjs'

const { createApp } = await import('../server/http.mjs')
const { PLUGIN_FORMAT } = await import('../server/plugins.mjs')

const REPLY = '她点头。\n<UpdateVariable><JSONPatch>[{"op":"replace","path":"/心情","value":"好"}]</JSONPatch></UpdateVariable>'
const scriptOf = (name, content) => ({ type: 'script', enabled: true, name, id: name, content, info: '', button: { enabled: true, buttons: [] }, data: {} })
const pluginFile = (name, content) => ({ filename: 'p.json', data: Buffer.from(JSON.stringify({ format: PLUGIN_FORMAT, version: 1, name, about: '', scripts: [scriptOf('s', content)], pages: {} })).toString('base64') })
const cardFile = (name, scripts = []) => ({ filename: 'c.json', data: Buffer.from(JSON.stringify({ spec: 'chara_card_v2', data: { name, first_mes: '蝉鸣。\n<initvar>\n心情: 平\n</initvar>', extensions: scripts.length ? { tavern_helper: { scripts } } : {} } })).toString('base64') })

async function setup(t, { model = false } = {}) {
  let modelServer = null
  const root = await mkdtemp(path.join(tmpdir(), 'tavern-plugin-own-'))
  const app = createApp({ dataRoot: root, proxy: 'off', edition: 'release' })
  const server = await app.listen({ port: 0 })
  t.after(async () => {
    modelServer?.closeAllConnections()
    modelServer?.close()
    app.network?.stop()
    server.closeAllConnections?.()
    server.close()
    await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  })
  const base = `http://127.0.0.1:${server.address().port}`
  const send = (p, body, method = 'POST') => fetch(base + p, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: body === undefined ? undefined : JSON.stringify(body) })
  const call = async (p, body, method) => (await send(p, body, method)).json()
  await app.store.saveSettings({ privacyNotice: 1 })
  if (model) {
    modelServer = createServer(async (req, res) => {
      for await (const _ of req);
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ choices: [{ message: { content: REPLY }, finish_reason: 'stop' }], usage: { prompt_tokens: 10, completion_tokens: 5 } }))
    })
    await new Promise(resolve => modelServer.listen(0, '127.0.0.1', resolve))
    const provider = await call('/api/providers', { name: '本机', api: 'openai-completions', baseURL: `http://127.0.0.1:${modelServer.address().port}/v1`, apiKey: 'sk-test', models: ['writer'] })
    await send('/api/settings', { model: `${provider.id}/writer` }, 'PUT')
  }
  const turn = async chat => {
    const latest = await call(`/api/chats/${chat.id}`, undefined, 'GET')
    const text = await (await send(`/api/chats/${chat.id}/turn`, { parentId: latest.path.at(-1).id, input: '你好' })).text()
    assert.match(text, /"type":"done"/)
    return call(`/api/chats/${chat.id}`, undefined, 'GET')
  }
  return { app, base, send, call, turn }
}

test('the reviewer\'s 2 on the release-p0 merge: a plugin\'s script keeps its storage on a chat under the plugin\'s id; what it kept under its name moves there; gone with the plugin, a script of the player\'s with that name finds nothing', async t => {
  const { app, call, turn } = await setup(t, { model: true })
  const card = await call('/api/cards/import', cardFile('卡戊'))
  const chat = await call('/api/chats', { cardId: card.id })
  const plugin = await call('/api/plugins/import', pluginFile('计分板', "eventOn(Mvu.events.VARIABLE_UPDATE_ENDED, () => { localStorage.setItem('k', 'plugin') })"))
  await call(`/api/plugins/${plugin.id}`, { on: true }, 'PUT')
  await turn(chat)
  // Under a NUL no script's name has (the reviewer's L2 on e0a4c7f: a script of the player's named 「plugin/…」).
  const key = `\u0000global/\u0000plugin/${plugin.id}/计分板/s`
  let kept = (await app.store.getChat(chat.id)).scriptStorage ?? {}
  assert.equal(kept[key]?.local?.k, 'plugin', JSON.stringify(Object.keys(kept)))
  assert.equal(kept['\u0000global/计分板/s'], undefined, 'not under its name')
  // Kept under its name before this change: taken the first time it runs, and moved.
  const before = await app.store.getChat(chat.id)
  before.scriptStorage = { '\u0000global/计分板/s': { local: { old: '1' }, vars: {} } }
  await app.store.saveChat(before)
  await turn(chat)
  kept = (await app.store.getChat(chat.id)).scriptStorage
  assert.deepEqual(kept[key].local, { old: '1', k: 'plugin' })
  assert.equal(kept['\u0000global/计分板/s'], undefined, 'moved, not kept twice')
  // Uninstalled; then a script of the player's named as the plugin's was.
  await call(`/api/plugins/${plugin.id}`, undefined, 'DELETE')
  await call('/api/global-scripts', { filename: 's.json', data: Buffer.from(JSON.stringify(scriptOf('计分板/s', "eventOn(Mvu.events.VARIABLE_UPDATE_ENDED, variables => { variables.stat_data.继承 = String(localStorage.getItem('k')) + '|' + String(localStorage.getItem('old')) })"))).toString('base64') })
  const meta = await app.store.getGlobalScripts()
  await app.store.saveGlobalScripts({ ...meta, helperList: meta.helperList.map(item => ({ ...item, on: true })) })
  const after = await turn(chat)
  assert.equal(after.path.at(-1).state.继承, 'null|null', 'nothing of the plugin\'s')
  kept = (await app.store.getChat(chat.id)).scriptStorage ?? {}
  assert.ok(!Object.keys(kept).some(one => one.includes(`plugin/${plugin.id}/`)), 'what the plugin kept on the chat is gone with it')
})

test('the reviewer\'s 1 on the release-p0 merge: in the chat of a card held by the workshop, a plugin that is on runs; the card\'s own scripts do not (in a browser)', { skip: !browserPath() && 'no Chrome or Edge here' }, async t => {
  const { app, base, call } = await setup(t)
  const card = await call('/api/cards/import', cardFile('卡己', [scriptOf('卡的', "localStorage.setItem('ran', 'card')")]))
  // Held: put in by the workshop, its install not finished (http.mjs importCard, useHeld: workshopPending).
  const stored = await app.store.getCard(card.id)
  await app.store.saveCard({ ...stored, workshopScripts: { uses: [], hosts: [], sha256: '', code: false }, workshopPending: true })
  await call('/api/chats', { cardId: card.id })
  const listed = (await call('/api/cards', undefined, 'GET')).find(one => one.id === card.id)
  assert.ok(listed.workshopHeld, 'the card is held')
  const plugin = await call('/api/plugins/import', pluginFile('报时', "localStorage.setItem('ran', 'plugin')"))
  await call(`/api/plugins/${plugin.id}`, { on: true }, 'PUT')
  const page = await openPage(`${base}/?mute`)
  t.after(() => page.close())
  const owner = async key => (await call(`/api/frame-storage/owner?owner=${encodeURIComponent(key)}`, undefined, 'GET')).data
  let its = {}
  for (let i = 0; i < 60 && !its.ran; i++) {
    await new Promise(resolve => setTimeout(resolve, 500))
    its = await owner(`plugin:${plugin.id}`)
  }
  assert.deepEqual(its, { ran: 'plugin' }, 'the plugin ran')
  assert.deepEqual(await owner(card.id), {}, 'the held card\'s script did not')

  // The reviewer's 2, in the page: a plugin's script's variables kept under its name before move under its id when its
  // window is made; uninstalled, both ways go.
  const VARS = 'agent-tavern:th-vars'
  await page.evaluate(`localStorage.setItem(${JSON.stringify(VARS)}, JSON.stringify({ script: { '报时/s': { other: 1 }, 'global/报时/s': { n: 1 } } })); setTimeout(() => location.reload(), 0); true`)
  const newKey = `plugin/${plugin.id}/报时/s`
  // Read again (through the reload) till the plugin's window has moved them, then checked as read.
  const scripts = await page.until(`(scripts => scripts[${JSON.stringify(newKey)}] ? scripts : null)(JSON.parse(localStorage.getItem(${JSON.stringify(VARS)}) || '{}').script || {})`)
  assert.deepEqual(scripts[newKey], { n: 1 })
  assert.equal(scripts['global/报时/s'], undefined, 'moved')
  const left = await page.evaluate(`import('/compat.js').then(m => { m.forgetScriptVariables(${JSON.stringify([`plugin/${plugin.id}/`, 'global/报时/'])}); return JSON.parse(localStorage.getItem(${JSON.stringify(VARS)})).script })`)
  assert.deepEqual(left, { '报时/s': { other: 1 } }, 'only the plugin\'s go')
  // L3-c on e1f3ca7: a script of the player's under the plugin's name (one from before) is kept, as on the server.
  const kept = await page.evaluate(`(async () => {
    localStorage.setItem(${JSON.stringify(VARS)}, JSON.stringify({ script: { 'global/报时/旧': { a: 1 }, 'global/报时/留': { b: 2 } } }))
    const m = await import('/compat.js')
    m.forgetScriptVariables(['global/报时/'], ['global/报时/留'])
    return JSON.parse(localStorage.getItem(${JSON.stringify(VARS)})).script
  })()`)
  assert.deepEqual(kept, { 'global/报时/留': { b: 2 } })
})

test('the reviewer\'s L2 and L3 on e0a4c7f: a script of the player\'s named 「plugin/…」 keeps its storage; a plugin uninstalled is remembered and what it kept under its name is swept at once (L3-a on e1f3ca7), but a script of the player\'s that was there keeps its own and one added later inherits nothing', async t => {
  const { app, call, turn } = await setup(t, { model: true })
  const card = await call('/api/cards/import', cardFile('卡庚'))
  const chat = await call('/api/chats', { cardId: card.id })
  const addScript = async (name, content) => {
    await call('/api/global-scripts', { filename: 's.json', data: Buffer.from(JSON.stringify(scriptOf(name, content))).toString('base64') })
    const meta = await app.store.getGlobalScripts()
    await app.store.saveGlobalScripts({ ...meta, helperList: meta.helperList.map(item => ({ ...item, on: true })) })
  }
  // A player's script whose name looks like a plugin's keys: counts across turns, its storage never taken for a plugin's.
  await addScript('plugin/记数', "eventOn(Mvu.events.VARIABLE_UPDATE_ENDED, variables => { const n = Number(localStorage.getItem('n') || 0) + 1; localStorage.setItem('n', String(n)); variables.stat_data.记数 = n })")
  await turn(chat)
  const second = await turn(chat)
  assert.equal(second.path.at(-1).state.记数, 2)
  // A plugin, and a script of the player's under its name from before the import kept such names apart (put in as such
  // a list could have it).
  const plugin = await call('/api/plugins/import', pluginFile('旧插件', "eventOn(Mvu.events.VARIABLE_UPDATE_ENDED, () => {})"))
  const { addScripts, scriptsOfFile } = await import('../server/global-scripts.mjs')
  const meta = await app.store.getGlobalScripts()
  const next = addScripts(await app.store.getGlobalScriptTexts(), meta.helperList, scriptsOfFile(scriptOf('旧插件/留着', 'eventOn(Mvu.events.VARIABLE_UPDATE_ENDED, () => {})')), [])
  await app.store.saveGlobalScriptTexts(next.scripts)
  await app.store.saveGlobalScripts({ ...meta, helperList: next.list.map(item => (item.plugin ? item : { ...item, on: true })) })
  // What the plugin's scripts kept under its name from before, and what the player's script has.
  const before = await app.store.getChat(chat.id)
  const placeWas = before.updatedAt
  before.scriptStorage = { ...before.scriptStorage, '\u0000global/旧插件/s': { local: { old: '1' }, vars: {} }, '\u0000global/旧插件/留着': { local: { mine: '1' }, vars: {} } }
  await app.store.saveChat(before, { keepTime: true })
  // Uninstalled the way the workshop does it (local.mjs → plugins.remove): remembered with the player's script under it,
  // and swept from every chat at once, no turn needed (the reviewer's L3-a on e1f3ca7), the chat keeping its place.
  const removed = await call(`/api/plugins/${plugin.id}`, undefined, 'DELETE')
  assert.deepEqual(removed.keepScripts, ['旧插件/留着'], 'the page keeps the same')
  const view = await call('/api/global-scripts', undefined, 'GET')
  assert.deepEqual(view.gonePlugins, [{ id: plugin.id, name: '旧插件', keep: ['旧插件/留着'] }])
  let swept = null
  for (let i = 0; i < 50; i++) {
    swept = (await app.store.getChat(chat.id)).scriptStorage
    if (swept['\u0000global/旧插件/s'] === undefined) break
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  assert.equal(swept['\u0000global/旧插件/s'], undefined, 'the plugin\'s, kept under its name, is gone')
  assert.deepEqual(swept['\u0000global/旧插件/留着'].local, { mine: '1' }, 'the player\'s script that was there keeps its own')
  assert.equal((await app.store.getChat(chat.id)).updatedAt, placeWas, 'the sweep does not move the chat in the lists')
  // A chat the sweep did not reach (put back as if): a script of the player's added now under the plugin's old name
  // does not inherit it: purged before the script is in.
  const missed = await app.store.getChat(chat.id)
  missed.scriptStorage['\u0000global/旧插件/s'] = { local: { old: 'again' }, vars: {} }
  await app.store.saveChat(missed, { keepTime: true })
  await addScript('旧插件/s', "eventOn(Mvu.events.VARIABLE_UPDATE_ENDED, variables => { variables.stat_data.继承 = String(localStorage.getItem('old')) })")
  const after = await turn(chat)
  assert.equal(after.path.at(-1).state.继承, 'null', 'nothing of the plugin\'s')
  const kept = (await app.store.getChat(chat.id)).scriptStorage
  assert.deepEqual(kept['\u0000global/旧插件/留着'].local, { mine: '1' })
  assert.equal(kept['\u0000global/plugin/记数'].local.n, '3')
})

test('plugin storage checks the switch, cleans deleted chats and removes the snapshot on uninstall', async t => {
  const { call, send } = await setup(t)
  const card = await call('/api/cards/import', cardFile('存储'))
  const chat = (await call('/api/chats', { cardId: card.id })).id
  const plugin = await call('/api/plugins/import', pluginFile('记忆', 'void 0'))
  const root = `/api/plugins/${plugin.id}`
  const write = () => send(root + '/storage', { chat, op: 'write', entries: [['k', 'v']] })
  assert.equal((await write()).status, 403)
  await call(root, { on: true }, 'PUT')
  assert.equal((await write()).status, 200)
  assert.equal((await send(root + '/storage', { chat, op: 'grant', expanded: true })).status, 400)
  await call(root, { on: false }, 'PUT')
  assert.equal((await write()).status, 403)
  assert.deepEqual((await call(root + '/storage-manage', { op: 'export' })).rows, [[chat, 'k', 'v']])
  await call(`/api/chats/${chat}`, undefined, 'DELETE')
  assert.equal((await call(root + '/storage-manage', { op: 'usage' })).batch, 0)
  await call(root, { on: true }, 'PUT')
  assert.equal((await write()).status, 404)
  await call(root, undefined, 'DELETE')
  assert.equal((await write()).status, 410)
})

// The review of b33e044 (2026-12-14): a plugin tells the refusals apart by `code`, which stays the same in every
// language; the words beside it are for the player. Other routes' answers have no `code`.
test('each refusal of plugin storage says which it is in `code`; a damaged batch file is cleared from 数据与容量', async t => {
  const { app, base, call, send } = await setup(t)
  const card = await call('/api/cards/import', cardFile('代码'))
  const chat = (await call('/api/chats', { cardId: card.id })).id
  const plugin = await call('/api/plugins/import', pluginFile('记忆', 'void 0'))
  const root = `/api/plugins/${plugin.id}`
  const ask = async (body, where = root + '/storage') => {
    const res = await send(where, body)
    return [res.status, (await res.json()).code]
  }
  const write = (entries, more = {}) => ask({ chat, op: 'write', entries, ...more })
  assert.deepEqual(await write([['k', 'v']]), [403, 'unavailable'])
  await call(root, { on: true }, 'PUT')
  assert.deepEqual(await write([['k', 'v']]), [200, undefined])
  assert.deepEqual(await write([['k', 'w']], { revision: 'stale' }), [409, 'conflict'])
  assert.deepEqual(await write([['k', 1]]), [400, 'invalid'])
  assert.deepEqual(await ask({ chat: 'a/b', op: 'read' }), [400, 'invalid'])
  assert.deepEqual(await ask({ chat: 'nochat', op: 'read' }), [404, 'chat-gone'])
  assert.deepEqual(await ask({ chat, op: 'read' }, '/api/plugins/nosuch/storage'), [404, 'unavailable'])
  assert.deepEqual(await ask({ op: 'forgetChat' }, root + '/storage-manage'), [400, 'invalid'])
  for (let i = 0; i < 79; i++) assert.deepEqual(await write([[`big${i}`, 'x'.repeat(63_000)]]), [200, undefined])
  assert.deepEqual(await write([['big79', 'x'.repeat(63_000)]]), [409, 'quota'])
  // The words in the page's language, the code the same.
  const english = await fetch(base + root + '/storage', { method: 'POST', headers: { 'content-type': 'application/json', 'x-agent-tavern': '1', 'accept-language': 'en-US,en' }, body: JSON.stringify({ chat: 'nochat', op: 'read' }) })
  assert.deepEqual(await english.json(), { error: 'Chat not found', code: 'chat-gone' })
  // Another route's refusal is as it was.
  assert.deepEqual(Object.keys(await call('/api/chats/nochat', undefined, 'GET')), ['error'])

  const { frameStorageName } = await import('../server/frame-storage.mjs')
  const { readdir, writeFile } = await import('node:fs/promises')
  const dir = path.join(app.store.dirs.root, 'frame-storage')
  await writeFile(path.join(dir, 'batch-' + frameStorageName(`plugin:${plugin.id}`)), 'not json')
  assert.deepEqual(await write([['k', 'v']]), [503, 'damaged'])
  const exported = await send(root + '/storage-manage', { op: 'export' })
  const told = await exported.json()
  assert.deepEqual([exported.status, told.code], [503, 'damaged'])
  assert.match(told.error, /清空分批数据/)
  // localStorage beside it goes on.
  assert.equal((await call('/api/frame-storage/change', { owner: `plugin:${plugin.id}`, changes: [{ key: 'a', value: '1' }] })).refused, undefined)
  assert.equal((await call(root + '/storage-manage', { op: 'clear' })).batch, 0)
  assert.deepEqual(await write([['k', 'v']]), [200, undefined])
  assert.equal((await readdir(dir)).filter(name => name.includes('.damaged-')).length, 1)
  // Uninstalled: the copy kept aside goes too.
  await call(root, undefined, 'DELETE')
  assert.deepEqual((await readdir(dir)).filter(name => name.startsWith('batch-')), [])
})

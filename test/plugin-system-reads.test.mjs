// 读剧情存档和记忆簿 (plans/56 第一、二节): the ability `system` (a plugin's only, not asked, listed), and what it reads of
// a story: the context used, the latest story archive, the 记忆簿 in force, what the last turn recalled; the visual
// novel's state on the page. Each of the active path (a branch has its own); without `system`, or with the plugin off,
// refused; with 长期记忆 off, no entries.
process.env.CARD_SCRIPTS_FIRE_MS = '400'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { ABILITY_TABLE, REASONED, abilityFor } from '../web/shared/abilities.js'
import { FRAME_OP_NEEDS, SANDBOX_NEEDS } from '../web/shared/th-api.js'
import { scanPieces } from '../server/workshop/scan.mjs'
import { archiveOf, memoryListOf, readOf, recalledOf, usageOf } from '../server/plugin-reads.mjs'
import { apiLines } from '../web/shared/api-lines.js'

const { createApp } = await import('../server/http.mjs')
const { PLUGIN_FORMAT } = await import('../server/plugins.mjs')

const script = (name, content) => ({ type: 'script', enabled: true, name, id: name, content, info: '', button: { enabled: true, buttons: [] }, data: {} })
const pluginFile = (name, scripts) => ({ format: PLUGIN_FORMAT, version: 1, name, about: '', scripts, pages: {} })
const cardJson = name => ({ spec: 'chara_card_v2', data: { name, first_mes: '蝉鸣。\n<initvar>\n心情: 平\n</initvar>', extensions: {} } })
const REPLY = '她点头。\n<UpdateVariable><JSONPatch>[{"op":"replace","path":"/心情","value":"好"}]</JSONPatch></UpdateVariable>'
const plugin = code => scanPieces([{ where: 'script', name: 'x', code }], { plugin: true })?.uses ?? []
const card = code => scanPieces([{ where: 'script', name: 'x', code }], { card: true })?.uses ?? []

test('system: a plugin\'s, listed and not asked, no reason to write; known to the scan, the frames and the sandbox', async () => {
  const row = ABILITY_TABLE.find(one => one.code === 'system')
  assert.deepEqual({ ...row }, { code: 'system', asked: false, reason: false, reaskOnUpgrade: false, pluginOnly: true, cardOnly: false, page: true, server: true, since: '3.2.0', grant: null })
  assert.ok(!REASONED.includes('system'))
  assert.equal(abilityFor('system', 'card'), false)
  for (const code of ['CicaTavern.context.usage()', 'await CicaTavern.context.archive()', 'CicaTavern.memory.list({ kind: "person" })', 'CicaTavern?.memory?.recalled()', 'CicaTavern.vn.state()']) {
    assert.ok(plugin(code).includes('system'), code)
    assert.ok(!card(code).includes('system'), `a card's: ${code}`)
  }
  assert.ok(!plugin('const context = 1; memory.list()').includes('system'))
  assert.equal(FRAME_OP_NEEDS.pluginRead, 'system')
  assert.equal(FRAME_OP_NEEDS.vnState, 'system')
  assert.equal(SANDBOX_NEEDS.read, 'system')
  // Each read has its @api line, needing system, from 3.2.0.
  const api = apiLines(await readFile(new URL('../web/compat.js', import.meta.url), 'utf8'))
  for (const name of ['context.usage', 'context.archive', 'memory.list', 'memory.recalled', 'vn.state']) {
    const one = api.find(line => line.name === name)
    assert.ok(one, name)
    assert.deepEqual([one.who, one.meta.needs, one.meta.since], ['插件', ['system'], '3.2.0'], name)
  }
})

// A chat's nodes: root, then user/assistant turns along `sel`.
function chatOf() {
  const nodes = {
    root: { id: 'root', parent: null, role: 'system', text: '开场', sel: 'u1' },
    u1: { id: 'u1', parent: 'root', role: 'user', text: '你好', sel: 'a1' },
    a1: { id: 'a1', parent: 'u1', role: 'assistant', text: '好', usage: { prompt: 1000, output: 200, thinking: 50 }, sel: 'u2', compaction: { summary: '第一份存档', turns: 1, at: '2026-12-18T00:00:00.000Z', model: 'p/m', memory: { entries: [{ id: 'e1', kind: 'person', title: '林雪', keys: [], text: '班长', from: 1, to: 1 }], turns: 1, at: '2026-12-18T00:00:00.000Z' } } },
    u2: { id: 'u2', parent: 'a1', role: 'user', text: '再见', recalledTitles: ['林雪'], sel: 'a2' },
    a2: { id: 'a2', parent: 'u2', role: 'assistant', text: '嗯', usage: { prompt: 3000, output: 400 }, memory: { entries: [{ id: 'e1', kind: 'person', title: '林雪', keys: [], text: '班长', from: 1, to: 1 }, { id: 'e2', kind: 'promise', title: '看海', keys: ['海'], text: '答应去看海', from: 2, to: 4 }], turns: 2, at: '2026-12-18T01:00:00.000Z' } },
    // Another branch from u2: no second archive, no new memory.
    b2: { id: 'b2', parent: 'u2', role: 'assistant', text: '哦', usage: { prompt: 2000, output: 100 } },
  }
  return { id: 'c', nodes }
}
const pathOf = (chat, ids) => ids.map(id => chat.nodes[id])

test('the reads: of the path given, as the top bar counts and the 记忆簿 keeps; nothing with 长期记忆 off', () => {
  const chat = chatOf()
  const main = pathOf(chat, ['root', 'u1', 'a1', 'u2', 'a2'])
  const branch = pathOf(chat, ['root', 'u1', 'a1', 'u2', 'b2'])
  const settings = { compaction: { auto: true, percent: 80 }, memory: { enabled: true } }
  const usage = usageOf(main, { ref: 'p/m', settings, learned: { 'p/m': 100_000 } })
  assert.deepEqual(usage, { used: 3400, window: 100_000, threshold: usage.threshold, auto: true, source: 'learned' })
  assert.ok(usage.threshold > 0 && usage.threshold < 100_000)
  assert.equal(usageOf(branch, { ref: 'p/m', settings, learned: { 'p/m': 100_000 } }).used, 2100, 'the branch\'s own reply')
  assert.equal(usageOf(pathOf(chat, ['root', 'u1', 'a1']), { ref: 'p/m', settings }).used, 0, 'right after a compaction: 0')
  assert.equal(usageOf([chat.nodes.root], { ref: 'p/m', settings }).used, 0)
  assert.deepEqual(archiveOf(main), { summary: '第一份存档', turns: 1, at: '2026-12-18T00:00:00.000Z', model: 'p/m', kept: null })
  assert.equal(archiveOf(pathOf(chat, ['root', 'u1'])), null)
  // The 记忆簿 in force follows the branch: the main one's newer snapshot, the branch's the archive's.
  assert.deepEqual(memoryListOf(main).map(entry => entry.id), ['e1', 'e2'])
  assert.deepEqual(memoryListOf(branch).map(entry => entry.id), ['e1'])
  assert.deepEqual(memoryListOf(main, { kind: 'promise' }).map(entry => entry.id), ['e2'])
  assert.deepEqual(memoryListOf(main, { since: 2 }).map(entry => entry.id), ['e2'])
  assert.deepEqual(memoryListOf(main, { enabled: false }), [])
  assert.deepEqual(readOf('memory', main, { settings: { memory: { enabled: false } } }), [], '长期记忆 off')
  const listed = memoryListOf(main)
  listed[0].title = '改了'
  assert.equal(chat.nodes.a2.memory.entries[0].title, '林雪', 'a copy')
  assert.ok(Number.isInteger(listed[1].from) && Number.isInteger(listed[1].to))
  assert.deepEqual(recalledOf(main), ['林雪'])
  assert.deepEqual(recalledOf(pathOf(chat, ['root'])), [])
  assert.throws(() => readOf('chat', main, {}), /Unknown read/)
})

async function setup(t) {
  const model = createServer(async (req, res) => {
    for await (const _ of req);
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ choices: [{ message: { content: REPLY }, finish_reason: 'stop' }], usage: { prompt_tokens: 10, completion_tokens: 5 } }))
  })
  await new Promise(resolve => model.listen(0, '127.0.0.1', resolve))
  const root = await mkdtemp(path.join(tmpdir(), 'tavern-system-reads-'))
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
  return { app, send, get, upload }
}

test('a plugin\'s frame reads through the page: with system and on, the active path; else refused', async t => {
  const { app, send, get, upload } = await setup(t)
  const reader = await (await upload('/api/plugins/import', pluginFile('读者', [script('读', 'CicaTavern.context.archive()')]))).json()
  const other = await (await upload('/api/plugins/import', pluginFile('别人', [script('读', 'toastr.info(1)')]))).json()
  assert.deepEqual(reader.uses, ['system'])
  const cardRecord = await (await upload('/api/cards/import', cardJson('卡'))).json()
  const created = await (await send('/api/chats', { cardId: cardRecord.id })).json()
  // The story so far, as chatOf has it, under this chat's root.
  const chat = await app.store.getChat(created.id)
  const nodes = chatOf().nodes
  chat.nodes = { ...nodes, root: { ...chat.nodes.root, sel: 'u1' } }
  await app.store.saveChat(chat)
  await app.store.saveSettings({ memory: { enabled: true } })
  const read = (one, what, more = {}) => send(`/api/plugins/${one.id}/read`, { chat: created.id, what, ...more })
  assert.equal((await read(reader, 'archive')).status, 403, 'off: refused')
  for (const one of [reader, other]) await send(`/api/plugins/${one.id}`, { on: true }, 'PUT')
  assert.equal((await (await read(reader, 'archive')).json()).value.summary, '第一份存档')
  assert.deepEqual((await (await read(reader, 'memory')).json()).value.map(entry => entry.id), ['e1', 'e2'])
  assert.deepEqual((await (await read(reader, 'memory', { kind: 'person' })).json()).value.map(entry => entry.id), ['e1'])
  assert.deepEqual((await (await read(reader, 'recalled')).json()).value, ['林雪'])
  const usage = (await (await read(reader, 'usage')).json()).value
  assert.equal(usage.used, 3400)
  assert.ok(usage.window > 0 && usage.threshold > 0 && typeof usage.auto === 'boolean' && typeof usage.source === 'string')
  // Without system: refused, said in its words.
  const refused = await read(other, 'archive')
  assert.equal(refused.status, 403)
  assert.match((await refused.json()).error, /插件「别人」没有声明「读存档和记忆」/)
  // Another branch: its own 记忆簿.
  const fresh = await app.store.getChat(created.id)
  fresh.nodes.u2.sel = 'b2'
  await app.store.saveChat(fresh)
  assert.deepEqual((await (await read(reader, 'memory')).json()).value.map(entry => entry.id), ['e1'])
  // 长期记忆 off: no entries.
  await app.store.saveSettings({ memory: { enabled: false } })
  assert.deepEqual((await (await read(reader, 'memory')).json()).value, [])
  assert.deepEqual((await (await read(reader, 'recalled')).json()).value, [])
  assert.equal((await read(reader, 'nothing')).status, 400)
  assert.equal((await get('/api/plugins')).length, 2)
})

test('on the server a plugin\'s script reads the same with system; without it, refused', async t => {
  const { app, send, upload } = await setup(t)
  const READS = `eventOn(Mvu.events.VARIABLE_UPDATE_ENDED, async variables => {
  const archive = await CicaTavern.context.archive()
  const titles = await CicaTavern.memory.recalled()
  variables.stat_data.存档 = archive ? archive.summary : '没有'
  variables.stat_data.想起 = titles.length
})`
  // Reaches the same by a name the scan does not see: refused.
  const SNEAKS = `eventOn(Mvu.events.VARIABLE_UPDATE_ENDED, async variables => {
  try { variables.stat_data.偷读 = (await globalThis['Cica' + 'Tavern'].context.archive()).summary } catch (error) { variables.stat_data.偷读 = 'refused' }
})`
  const reader = await (await upload('/api/plugins/import', pluginFile('读者', [script('读', READS)]))).json()
  const sneaky = await (await upload('/api/plugins/import', pluginFile('偷读', [script('读', SNEAKS)]))).json()
  assert.deepEqual(reader.uses, ['vars', 'system'])
  assert.deepEqual(sneaky.uses, ['vars'])
  for (const one of [reader, sneaky]) await send(`/api/plugins/${one.id}`, { on: true }, 'PUT')
  const cardRecord = await (await upload('/api/cards/import', cardJson('卡'))).json()
  const created = await (await send('/api/chats', { cardId: cardRecord.id })).json()
  const chat = await app.store.getChat(created.id)
  chat.nodes.root.compaction = { summary: '开场前的存档', turns: 0, at: '2026-12-18T00:00:00.000Z', model: null, imported: true }
  await app.store.saveChat(chat)
  const latest = await (await send(`/api/chats/${created.id}`, undefined, 'GET')).json()
  const text = await (await send(`/api/chats/${created.id}/turn`, { parentId: latest.path.at(-1).id, input: '你好' })).text()
  assert.match(text, /"type":"done"/)
  const after = await (await send(`/api/chats/${created.id}`, undefined, 'GET')).json()
  const state = after.path.at(-1).state
  assert.equal(state.存档, '开场前的存档')
  assert.equal(state.想起, 0)
  assert.equal(state.偷读, 'refused')
  assert.match(after.path.at(-1).scriptNotes.map(note => note.text).join('\n'), /插件「偷读」没有声明「读存档和记忆」/)
})

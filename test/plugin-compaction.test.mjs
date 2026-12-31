// 插件写剧情存档 (plans/91): what the server hands a plugin to write an archive from, and an archive a plugin wrote going
// into the chat (engine.compactInput, compactChat's `writer`). The page's half is in plugin-compaction-page.test.mjs.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { activePath, memoryView, saveMemory } from '../server/chats.mjs'
import { helperSummary } from '../server/helper-scripts.mjs'
import { memoryOf } from '../server/memory.mjs'
import { normalizeProvider } from '../server/providers.mjs'
import { PLUGIN_FORMAT, pluginNeedsApp, scanPlugin } from '../server/plugins.mjs'
import { checkItemFile } from '../server/workshop/checks.mjs'
import { scanPieces } from '../server/workshop/scan.mjs'
import { runsOnPage } from '../web/shared/th-api.js'

const textOf = content => (typeof content === 'string' ? content : content.map(part => part.text ?? '').join(''))
const lastText = request => textOf(request.messages.at(-1).content)
const ARCHIVE = '你在旧邮局遇见了林雪，她把祖母的怀表交给你保管。'.repeat(10)
const ENTRIES = '<记忆条目>\n[人物] 林雪 | 雪儿\n邮局职员，话少，信任你。\n</记忆条目>'
const PROVIDES = 'CicaTavern.compaction.provide(task => null)'
const NOTES = `${PROVIDES}; CicaTavern.memory.add({})`

/** The app with a story of `turns` turns, and a model that writes what `answer(request)` says (else a plain reply). */
async function setup(t, { memory = { enabled: true }, answer = () => null, turns = 3, code = NOTES } = {}) {
  const root = await mkdtemp(path.join(tmpdir(), 'tavern-plugin-compact-'))
  const asked = []
  const model = createServer(async (req, res) => {
    let body = ''
    for await (const part of req) body += part
    const request = JSON.parse(body)
    asked.push(request)
    const text = (await answer(request)) ?? `第${asked.length}次回复。`
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    res.end(`data: ${JSON.stringify({ choices: [{ delta: { content: text }, finish_reason: 'stop' }], usage: { prompt_tokens: 100, completion_tokens: 20 } })}\n\ndata: [DONE]\n\n`)
  })
  await new Promise(resolve => model.listen(0, '127.0.0.1', resolve))
  const app = createApp({ dataRoot: root, proxy: 'off', edition: 'release' })
  const server = await app.listen({ port: 0 })
  t.after(async () => {
    model.closeAllConnections()
    model.close()
    app.network?.stop()
    server.closeAllConnections?.()
    await new Promise(done => server.close(done))
    await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  })
  const { store, engine } = app
  const provider = normalizeProvider({ name: 'Fake', api: 'openai-completions', baseURL: `http://127.0.0.1:${model.address().port}/v1`, apiKey: 'sk-test', models: [{ id: 'm1' }] })
  await store.saveProviders([provider])
  await store.saveSettings({ ...await store.getSettings(), privacyNotice: 1, model: `${provider.id}/m1`, subscription: 'off', memory, autoContinue: false })
  const call = async (where, method = 'GET', body) => {
    const res = await fetch(`http://127.0.0.1:${server.address().port}${where}`, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: body && JSON.stringify(body) })
    return { status: res.status, body: await res.json() }
  }
  const ok = async (...args) => {
    const { status, body } = await call(...args)
    assert.equal(status, 200, `${args[0]}: ${body.error}`)
    return body
  }
  const upload = (where, json) => ok(where, 'POST', { filename: 'x.json', data: Buffer.from(JSON.stringify(json)).toString('base64') })
  const install = async (name, content) => {
    const { id } = await upload('/api/plugins/import', { format: PLUGIN_FORMAT, version: 1, name, scripts: [{ name: 's', content }] })
    await ok(`/api/plugins/${id}`, 'PUT', { on: true })
    return id
  }
  const card = await upload('/api/cards/import', { spec: 'chara_card_v2', data: { name: '林雪', first_mes: '雪下了一整夜。', extensions: {} } })
  const { id: chatId } = await ok('/api/chats', 'POST', { cardId: card.id })
  const read = () => store.getChat(chatId)
  const tip = async () => activePath(await read()).at(-1)
  const turn = async input => (await engine.runTurn(chatId, { parentId: (await tip()).id, input }, () => {})).nodeId
  for (const input of ['收下怀表', '出门散步', '回家睡觉'].slice(0, turns)) await turn(input)
  const id = await install('剧情手记', code)
  const input = (more = {}, plugin = id) => ok(`/api/chats/${chatId}/compact-input`, 'POST', { plugin, ...more })
  /** The archive handed in: as the plugin's page does, with the `base` it was given (or asked for now). */
  const give = async (more, plugin = id) => call(`/api/chats/${chatId}/compact`, 'POST', { plugin, base: (await input(more.again ? { again: true } : {}, plugin)).base, summary: ARCHIVE, ...more })
  const change = async work => {
    const chat = await read()
    work(chat, activePath(chat))
    await store.saveChat(chat)
  }
  return { store, engine, call, ok, install, chatId, id, asked, read, tip, turn, input, give, change }
}
const settled = async want => {
  for (let i = 0; i < 100; i++) {
    if (await want()) return
    await new Promise(done => setTimeout(done, 20))
  }
}

test('scan: a plugin calling CicaTavern.compaction has `compact`, a card\'s same call has not; it needs this app', () => {
  const file = content => ({ format: PLUGIN_FORMAT, version: 1, name: 'x', scripts: [{ name: 's', content }], pages: {} })
  for (const code of [PROVIDES, 'CicaTavern?.compaction?.run()', "CicaTavern['compaction'].run()", 'const { compaction, model } = CicaTavern']) assert.ok(scanPlugin(file(code)).uses.includes('compact'), code)
  assert.ok(!scanPlugin(file('CicaTavern.context.onCompaction(f)')).uses.includes('compact'))
  assert.ok(!scanPieces([{ where: 'script', name: 's', code: PROVIDES }], { card: true }).uses.includes('compact'))
  assert.equal(pluginNeedsApp(file(PROVIDES)).app, '4.0.1')
})

test('a script that listens for `compacted` and writes archives runs on the page too; beside request hooks it runs on the server alone, and the check says so', async () => {
  const listens = `eventOn('compacted', () => {}); ${PROVIDES}`
  const [item] = helperSummary([{ name: 's', content: listens }])
  assert.deepEqual([item.kind, item.uses, runsOnPage(item)], ['hooks', ['events', 'compaction'], true])
  assert.equal(runsOnPage(helperSummary([{ name: 's', content: "eventOn('compacted', () => 'CicaTavern.compaction')" }])[0]), false)
  const found = async (...scripts) => (await checkItemFile({ type: 'plugin', name: 'x.json', data: Buffer.from(JSON.stringify({ format: PLUGIN_FORMAT, version: 1, name: '存档', scripts: scripts.map((content, i) => ({ name: `s${i}`, content })) })) })).findings.filter(one => one.code === 'plugin-compaction-mixed').length
  assert.deepEqual([await found(`${PROVIDES}; CicaTavern.transport.register({})`), await found(PROVIDES, 'CicaTavern.transport.register({})'), await found(listens)], [1, 0, 0])
})

test('an archive a plugin wrote goes in as its own: no model, no usage noted, the next turn goes on from it, and it can be taken back', async t => {
  const { asked, chatId, id, give, tip, turn, ok, call } = await setup(t, { memory: { enabled: false } })
  const before = asked.length
  const usageBefore = (await ok('/api/usage')).turns.length
  // As its model wrote it, tags and all: the app takes them off.
  const { status, body } = await give({ summary: `好的。\n<剧情存档>\n${ARCHIVE}\n</剧情存档>` })
  assert.equal(status, 200, body.error)
  assert.equal(asked.length, before, 'no model was asked')
  assert.equal((await ok('/api/usage')).turns.length, usageBefore)
  const { compaction } = await tip()
  assert.deepEqual([compaction.summary, compaction.turns, compaction.by, compaction.model, compaction.usage], [ARCHIVE, 3, { id, name: '剧情手记' }, null, null])
  assert.equal(body.path.at(-1).compaction.by, '剧情手记')
  const reader = await ok('/api/plugins/import', 'POST', { filename: 'x.json', data: Buffer.from(JSON.stringify({ format: PLUGIN_FORMAT, version: 1, name: '读者', scripts: [{ name: 's', content: 'CicaTavern.context.archive()' }] })).toString('base64') })
  await ok(`/api/plugins/${reader.id}`, 'PUT', { on: true })
  assert.equal((await ok(`/api/plugins/${reader.id}/read`, 'POST', { chat: chatId, what: 'archive' })).value.by, '剧情手记')
  // Taken back, and in again.
  const back = await ok(`/api/chats/${chatId}/compaction?nodeId=${(await tip()).id}`, 'DELETE')
  assert.equal(back.path.at(-1).compaction, undefined)
  assert.equal((await give({})).status, 200)
  await turn('天亮了')
  const sent = asked.at(-1)
  assert.match(lastText(sent), /<剧情存档>\n你在旧邮局遇见了林雪/)
  assert.ok(!sent.messages.slice(0, -1).some(one => textOf(one.content).includes('收下怀表')), 'the turns before it are not sent')
  assert.equal((await call(`/api/chats/${chatId}/compact`, 'POST', {})).body.code, 'too-few')
})

test('the story changed after it was read: refused, nothing written; only the memories changed: written, both sides kept', async t => {
  const { chatId, id, input, call, tip, turn, change, read } = await setup(t)
  const give = base => call(`/api/chats/${chatId}/compact`, 'POST', { plugin: id, base, summary: ARCHIVE, memory: [{ kind: 'person', title: '林雪', text: '邮局职员。', keys: ['雪儿'] }] })
  const { base } = await input()
  await change((_chat, nodes) => { nodes.at(-1).text += '她又说了一句。' })
  const edited = JSON.stringify(await read())
  const first = await give(base)
  assert.deepEqual([first.status, first.body.code], [409, 'changed'])
  assert.match(first.body.error, /剧情变了，这次没有写入/)
  const second = (await input()).base
  assert.equal(JSON.stringify(await read()), edited, 'nothing written')
  await turn('再走一段')
  assert.equal((await give(second)).body.code, 'changed')
  assert.equal((await tip()).compaction, undefined)
  // The memories alone: the player's, noted while the plugin wrote.
  const third = (await input()).base
  await change(chat => {
    const { nodeId, baseRevision } = memoryView(chat)
    saveMemory(chat, { nodeId, baseRevision, ops: [{ type: 'add', entry: { kind: 'thing', title: '怀表', text: '停在三点。', keys: [] } }] })
  })
  assert.equal((await give(third)).status, 200)
  assert.deepEqual(memoryOf(activePath(await read())).entries.map(one => one.title), ['怀表', '林雪'])
})

test('memories: what the plugin gives, what its words hold, or asked of the app\'s model; without `memoryWrite` only the last', async t => {
  const answer = request => (lastText(request).includes('【暂停扮演：整理记忆】') ? ENTRIES.replace('邮局职员，话少，信任你。', '应用记的。') : null)
  const { asked, chatId, input, give, read, tip, change, install, ok } = await setup(t, { answer })
  const book = async () => memoryOf(activePath(await read()))
  const undo = async () => ok(`/api/chats/${chatId}/compaction?nodeId=${(await tip()).id}`, 'DELETE')
  await change(chat => {
    for (const [title, pin] of [['玩家改过', false], ['固定的', true]]) {
      const { nodeId, baseRevision } = memoryView(chat)
      saveMemory(chat, { nodeId, baseRevision, ops: [{ type: 'add', entry: { kind: 'event', title, text: '原来的。', keys: [], pinned: pin } }] })
    }
  })
  const before = asked.length
  // 1. Given: used as they are; the player's stay, a text too long is left out, only four fields count.
  assert.equal((await give({ memory: { entries: [
    { kind: 'person', title: '林雪', text: '话少。', keys: ['雪儿'], pinned: true, edited: true, id: 'mine', from: 1 }, { kind: 'event', title: '玩家改过', text: '插件的。' }, { kind: 'event', title: '固定的', text: '插件的。' },
    { kind: 'event', title: '太长', text: '长'.repeat(601) }, { kind: 'thing', title: '题'.repeat(50), text: '标题截短。' }, null, 'x',
  ], removed: ['玩家改过', '没有的'] } })).status, 200)
  let now = await book()
  assert.deepEqual(now.entries.map(one => [one.title, one.text]), [['玩家改过', '原来的。'], ['固定的', '原来的。'], ['林雪', '话少。'], ['题'.repeat(40), '标题截短。']])
  assert.deepEqual([now.entries[2].source, now.entries[2].edited, now.entries[2].pinned, now.entries[2].id === 'mine', now.turns], ['compaction', undefined, undefined, false, 3])
  const view = memoryView(await read())
  assert.deepEqual([view.history[0].actor, view.history[0].plugin, view.history[0].available], ['compaction', '剧情手记', true])
  assert.equal(asked.length, before)
  // Its own next time brings the entry up to date: it is not the plugin's to keep others from.
  await undo()
  assert.equal((await give({ memory: { entries: [] } })).status, 200)
  now = await book()
  assert.deepEqual([now.turns, asked.length], [3, before], 'none to note is an answer too')
  // 2. Among its words.
  await undo()
  assert.equal((await give({ summary: `${ARCHIVE}\n${ENTRIES}` })).status, 200)
  assert.ok(!(await tip()).compaction.summary.includes('记忆条目'))
  assert.deepEqual([(await book()).entries.at(-1).text, asked.length], ['邮局职员，话少，信任你。', before])
  // 3. Neither: asked of the model that would have written the archive.
  await undo()
  assert.equal((await give({})).status, 200)
  assert.deepEqual([(await book()).entries.at(-1).text, asked.length], ['应用记的。', before + 1])
  assert.equal(memoryView(await read()).history[0].plugin, undefined, 'not the plugin\'s words')
  // 4. Without the ability, whatever it gave is not read.
  await undo()
  const plain = await install('只写存档', PROVIDES)
  assert.equal((await input({}, plain)).memory, null)
  assert.ok(!(await input({}, plain)).instruction.includes('<记忆条目>'))
  assert.equal((await give({ summary: `${ARCHIVE}\n${ENTRIES}`, memory: [{ kind: 'event', title: '夹带', text: 'x' }] }, plain)).status, 200)
  assert.deepEqual([(await book()).entries.at(-1).text, asked.length], ['应用记的。', before + 2])
})

test('too short or too long is refused and the old archive stays; written again, the material is of what came before it', async t => {
  const { chatId, input, give, tip, turn, asked, ok, engine } = await setup(t, { memory: { enabled: false } })
  assert.equal((await give({})).status, 200)
  await turn('四')
  await turn('五')
  const old = JSON.stringify(await tip())
  const short = await give({ summary: '抱歉，我不能写这个。' })
  assert.deepEqual([short.status, short.body.code], [422, 'too-short'])
  const long = await give({ summary: '长'.repeat(60_001) })
  assert.deepEqual([long.status, long.body.code], [422, 'too-long'])
  assert.deepEqual([(await give({ summary: 7 })).status, (await give({ summary: undefined })).status], [422, 422])
  assert.equal(JSON.stringify(await tip()), old)
  // The second archive: the new turns, and the one before.
  const second = await input()
  assert.deepEqual([second.turns.map(one => [one.turn, one.user]), second.archive, second.opening], [[[4, '四'], [5, '五']], { summary: ARCHIVE, turns: 3 }, ''])
  assert.equal((await give({ summary: `第二份。${ARCHIVE}` })).status, 200)
  // 重写: the one just written is not among it, and stays till the new one is in.
  const again = await input({ again: true })
  assert.deepEqual([again.turns.map(one => one.turn), again.archive.summary], [[4, 5], ARCHIVE])
  assert.equal((await give({ again: true, summary: '太短' })).status, 422)
  assert.match((await tip()).compaction.summary, /^第二份/)
  // A plugin's model reads it the same way while it writes again (critic 3.1), and as the chat is otherwise.
  const said = async more => {
    await engine.hostGenerate(chatId, { prompt: '写存档', ...more }, new AbortController().signal, () => {})
    return asked.at(-1).messages.map(one => textOf(one.content)).join('\n')
  }
  const plain = await said({})
  assert.ok(plain.includes('第二份') && !plain.includes('<玩家输入>\n四'), 'the archive stands for the story')
  const rewriting = await said({ again: true })
  assert.ok(!rewriting.includes('第二份') && rewriting.includes('四') && rewriting.includes('五') && rewriting.includes(ARCHIVE))
  assert.match((await tip()).compaction.summary, /^第二份/)
  assert.equal((await give({ again: true, summary: `第三份。${ARCHIVE}` })).status, 200)
  assert.match((await tip()).compaction.summary, /^第三份/)
  assert.equal((await ok(`/api/chats/${chatId}`)).path.at(-1).compaction.by, '剧情手记')
})

test('the material: no hidden or deleted turns, no thinking; the opening, the app\'s own words; a story too short is refused by code', async t => {
  const { input, call, chatId, id, change, turn, read, asked, engine } = await setup(t, { turns: 1 })
  const few = await call(`/api/chats/${chatId}/compact-input`, 'POST', { plugin: id })
  assert.deepEqual([few.status, few.body.code], [400, 'too-few'])
  await turn('藏起来')
  await turn('删掉一半')
  await turn('最后')
  await change((_chat, nodes) => {
    nodes[2].text = '<think>先想想</think>她点头。'
    nodes[2].display = '她点头。'
    nodes[4].hidden = nodes[3].hidden = true
    nodes[6].deleted = true
  })
  const task = await input()
  assert.deepEqual(task.turns.map(one => [one.turn, one.user, one.reply]), [[1, '收下怀表', '她点头。'], [3, '删掉一半', ''], [4, '最后', task.turns[2].reply]])
  assert.deepEqual([task.opening, task.archive, task.direct, task.names.char], ['雪下了一整夜。', null, false, '林雪'])
  assert.deepEqual(task.memory, { entries: [] })
  // Word for word what the app would ask by.
  await engine.compactChat(chatId).catch(() => {})
  assert.equal(asked.map(lastText).find(text => text.includes('【暂停扮演：剧情存档】')), task.instruction)
  assert.equal((await read()).nodes.root.compaction, undefined)
})

test('turns folded behind it: written, the book left alone; 只保留最近两轮\'s last turns are given again, no archive has them', async t => {
  const { give, input, tip, change, read, engine, chatId, turn } = await setup(t)
  let folded
  await change((_chat, nodes) => {
    folded = nodes.at(-2).id
    nodes.at(-3).sel = null
    nodes.at(-3).cut = true
  })
  assert.ok((await read()).nodes[folded])
  assert.equal((await input()).memory, null)
  assert.equal((await give({ memory: [{ kind: 'event', title: '不记', text: 'x' }] })).status, 200)
  const { compaction } = await tip()
  assert.deepEqual([compaction.memorySkipped, compaction.memory, compaction.by.name], [true, undefined, '剧情手记'])
  await turn('另一条路')
  await turn('接着走')
  await turn('到了')
  await engine.compactChat(chatId, { keepRecent: true })
  await turn('又一轮')
  await turn('再一轮')
  const task = await input()
  assert.deepEqual(task.turns.map(one => one.user), ['接着走', '到了', '又一轮', '再一轮'])
})

test('a story brought in by an archive exported a turn after it was made: that turn, in no archive, is given too', async t => {
  const { input, call, ok, chatId, id, tip, turn, engine, store, give } = await setup(t)
  assert.equal((await give({})).status, 200)
  await turn('存档以后的一轮')
  const last = await tip()
  const archive = await ok(`/api/chats/${chatId}/archive?nodeId=${last.id}`)
  const { cardId } = await store.getChat(chatId)
  const { id: carried } = await ok('/api/chats/import', 'POST', { cardId, archive })
  for (const said of ['续一', '续二']) await engine.runTurn(carried, { parentId: activePath(await store.getChat(carried)).at(-1).id, input: said }, () => {})
  const task = await ok(`/api/chats/${carried}/compact-input`, 'POST', { plugin: id })
  assert.deepEqual(task.turns.map(one => [one.turn, one.user]), [[3, '回家睡觉'], [4, '存档以后的一轮'], [5, '续一'], [6, '续二']])
  assert.deepEqual([task.turns[1].reply, task.archive, task.opening], [last.text, { summary: ARCHIVE, turns: 4 }, ''])
  const done = await call(`/api/chats/${carried}/compact`, 'POST', { plugin: id, base: task.base, summary: ARCHIVE })
  assert.deepEqual([done.status, done.body.path?.at(-1).compaction.turns], [200, 6])
  // The one it was made from has it among its own.
  await turn('又一轮')
  assert.deepEqual((await input()).turns.map(one => one.turn), [4, 5])
})

test('an ability not declared, or turned off, is refused by code on both routes; a turn being written is `busy`, before anything is asked of a model', async t => {
  let open
  const gate = new Promise(done => { open = done })
  const { call, ok, install, chatId, id, input, tip, turn } = await setup(t, { answer: request => (lastText(request).includes('慢') ? gate.then(() => '写完了。') : null) })
  const other = await install('没声明', 'CicaTavern.context.archive()')
  const { base } = await input()
  const both = async plugin => Promise.all([call(`/api/chats/${chatId}/compact-input`, 'POST', { plugin }), call(`/api/chats/${chatId}/compact`, 'POST', { plugin, base, summary: ARCHIVE })])
  assert.deepEqual((await both(other)).map(one => [one.status, one.body.code]), [[403, 'undeclared'], [403, 'undeclared']])
  await ok(`/api/plugins/${id}/abilities`, 'PUT', { code: 'compact', on: false })
  assert.deepEqual((await both(id)).map(one => [one.status, one.body.code]), [[403, 'not-allowed'], [403, 'not-allowed']])
  await ok(`/api/plugins/${id}/abilities`, 'PUT', { code: 'compact', on: true })
  assert.deepEqual((await both('gone')).map(one => one.body.code), ['unavailable', 'unavailable'])
  assert.equal((await tip()).compaction, undefined)
  const writing = turn('慢')
  await settled(async () => (await call(`/api/chats/${chatId}/compact`, 'POST', { plugin: id, base, summary: ARCHIVE })).body.code === 'busy')
  assert.equal((await call(`/api/chats/${chatId}/compact`, 'POST', { plugin: id, base, summary: ARCHIVE })).body.code, 'busy')
  // Nor is the story handed out for one that could not go in: the plugin's model would be paid for nothing. At a reply
  // it names (the compaction a turn itself waits for), it is.
  const early = await call(`/api/chats/${chatId}/compact-input`, 'POST', { plugin: id })
  assert.deepEqual([early.status, early.body.code], [409, 'busy'])
  assert.equal((await call(`/api/chats/${chatId}/compact-input`, 'POST', { plugin: id, nodeId: (await tip()).id })).status, 200)
  open()
  await writing
})

const APP_ARCHIVE = `<剧情存档>\n${'应用写的存档：雪下了一整夜，你们约好一起去看海。'.repeat(12)}\n</剧情存档>`
/** A turn whose context is past the threshold; `ask` is the page's plugin, as http.mjs turnCompactor has it. */
async function pastThreshold(t, more = {}) {
  const answer = request => (lastText(request).includes('【暂停扮演：剧情存档】') ? APP_ARCHIVE : lastText(request).includes('【暂停扮演：整理记忆】') ? ENTRIES : null)
  const app = await setup(t, { answer, memory: { enabled: false }, ...more })
  const settings = await app.store.getSettings()
  await app.store.saveSettings({ ...settings, compaction: { auto: true, percent: 30, windows: { [settings.model]: 1000 } } })
  await app.change((_chat, nodes) => { nodes.at(-1).usage = { ...nodes.at(-1).usage, input: 5000, prompt: 5000, output: 20 } })
  app.asked.length = 0
  const auto = async (ask, { memory = false } = {}) => {
    const events = []
    const at = await app.tip()
    const run = app.engine.runTurn(app.chatId, { parentId: at.id, input: '天亮了' }, event => events.push(event), { compactor: ask && { id: app.id, name: '剧情手记', memory, ask } })
    const turn = await run.catch(error => ({ error }))
    const archives = () => app.asked.filter(one => lastText(one).includes('【暂停扮演：剧情存档】')).length
    return { ...turn, at: at.id, events: events.filter(one => one.type.startsWith('compact')), archives: archives(), written: (await app.read()).nodes[at.id].compaction }
  }
  return { ...app, auto }
}

test('自动压缩: the plugin\'s archive goes in before the turn, which goes on from it; no model writes another', async t => {
  const { auto, asked, id, tip } = await pastThreshold(t)
  let askedAt = ''
  const { nodeId, events, archives, written, at } = await auto(async nodeId => { askedAt = nodeId; return { summary: `<剧情存档>\n${ARCHIVE}\n</剧情存档>`, memory: { entries: [] } } })
  assert.deepEqual([(await tip()).id, written.summary, written.by, written.model, written.usage], [nodeId, ARCHIVE, { id, name: '剧情手记' }, null, null])
  assert.deepEqual(events.map(({ type, by, turns, chars }) => [type, by, turns, chars]), [['compacting', undefined, undefined, undefined], ['compacted', '剧情手记', 3, ARCHIVE.length]])
  assert.deepEqual([archives, asked.length], [0, 1])
  assert.match(lastText(asked[0]), /<剧情存档>\n你在旧邮局遇见了林雪/)
  assert.equal(askedAt, at)
})

test('自动压缩: nothing usable from the plugin, and the app writes it, once; the turn goes out once', async t => {
  const { auto, asked, change, turn } = await pastThreshold(t)
  const cases = [
    [null, null], [{}, null], [{ summary: 7 }, null], [{ error: '名册坏了' }, '名册坏了'], [{ summary: '抱歉，我不能写这个。' }, '插件写的剧情存档太短：只有 10 字，至少要 200 字'], [{ summary: '长'.repeat(60_001) }, /太长/],
  ]
  for (const [given, why] of cases) {
    const { nodeId, events, archives, written } = await auto(async () => given)
    const said = JSON.stringify(given)?.slice(0, 60)
    assert.ok(nodeId, said)
    assert.equal(written.by, undefined, said)
    assert.match(written.summary, /^应用写的存档/)
    assert.deepEqual([archives, asked.length], [1, 2], said)
    assert.deepEqual(events.map(one => one.type), ['compacting', ...(why ? ['compact_plugin_failed'] : []), 'compacted'], said)
    assert.ok(!('by' in events.at(-1)))
    if (why) assert.match(events[1].message, new RegExp(why.source ?? why))
    // Two more turns, and over the threshold again.
    await turn('接着')
    await change((_chat, nodes) => { nodes.at(-1).usage = { ...nodes.at(-1).usage, input: 5000, prompt: 5000, output: 20 } })
    asked.length = 0
  }
})

test('自动压缩: the memories changed while the plugin wrote: its archive goes in, and so does the app\'s after it failed', async t => {
  const { auto, change, read, turn, asked } = await pastThreshold(t, { memory: { enabled: true } })
  const note = title => change(chat => {
    const { nodeId, baseRevision } = memoryView(chat)
    saveMemory(chat, { nodeId, baseRevision, ops: [{ type: 'add', entry: { kind: 'thing', title, text: '停在三点。', keys: [] } }] })
  })
  const titles = async () => memoryOf(activePath(await read())).entries.map(one => one.title)
  const first = await auto(async () => { await note('怀表'); return { summary: ARCHIVE, memory: { entries: [{ kind: 'person', title: '林雪', text: '话少。', keys: [] }] } } }, { memory: true })
  assert.equal(first.written.by.name, '剧情手记')
  assert.deepEqual(await titles(), ['怀表', '林雪'])
  await turn('接着')
  await change((_chat, nodes) => { nodes.at(-1).usage = { ...nodes.at(-1).usage, input: 5000, prompt: 5000, output: 20 } })
  asked.length = 0
  const second = await auto(async () => { await note('雨伞'); return { error: 'x' } }, { memory: true })
  assert.deepEqual([second.events.map(one => one.type), second.written?.by], [['compacting', 'compact_plugin_failed', 'compacted'], undefined])
  assert.ok((await titles()).includes('雨伞'))
})

test('自动压缩: the story changed while the plugin wrote: no archive of it goes in, none is asked of a model, and the turn goes on', async t => {
  const { auto, change, asked } = await pastThreshold(t)
  const { nodeId, events, archives, written } = await auto(async () => {
    await change((_chat, nodes) => { nodes.at(-1).text += '她又说了一句。' })
    return { summary: ARCHIVE }
  })
  assert.ok(nodeId)
  assert.deepEqual([written, archives, asked.length], [undefined, 0, 1])
  assert.deepEqual(events.map(one => one.type), ['compacting', 'compact_failed'])
  assert.match(events[1].message, /剧情变了，这次没有写入/)
})

test('自动压缩: a turn sent from an earlier reply, where no archive could go in, asks neither the plugin nor a model for one', async t => {
  const { engine, chatId, id, asked, read, change } = await pastThreshold(t)
  const parentId = activePath(await read()).at(-3).id
  await change(chat => { chat.nodes[parentId].usage = { ...chat.nodes[parentId].usage, input: 5000, prompt: 5000, output: 20 } })
  let given = 0
  for (const compactor of [null, { id, name: '剧情手记', memory: false, ask: async () => { given++; return { summary: ARCHIVE } } }]) {
    asked.length = 0
    const events = []
    // The first of the two has the story go on from there: the reply after it is no latest one either.
    const { nodeId } = await engine.runTurn(chatId, { parentId, input: '换一句说' }, event => events.push(event), { compactor })
    assert.ok(nodeId)
    assert.deepEqual([given, asked.length, events.filter(one => one.type.startsWith('compact'))], [0, 1, []])
  }
  assert.equal((await read()).nodes[parentId].compaction, undefined)
})

test('自动压缩: 停止 while the plugin is waited for ends the turn at once: nothing sent, nothing written, a late answer nowhere to go', async t => {
  const { auto, asked, engine, chatId, read } = await pastThreshold(t)
  const before = JSON.stringify(await read())
  let late
  const { error, events } = await auto(() => { setTimeout(() => engine.stop(chatId), 30); return new Promise(done => { late = done }) })
  assert.equal(error.status, 499)
  late({ summary: ARCHIVE })
  await new Promise(done => setTimeout(done, 100))
  assert.deepEqual([asked.length, events.map(one => one.type)], [0, ['compacting']])
  assert.equal(JSON.stringify(await read()), before)
})

test('谁来写剧情存档: kept on this device, told to the page, gone when taken back; a plugin that is not here is refused', async t => {
  const { ok, call, id, store } = await setup(t, { turns: 0 })
  const now = async () => (await ok('/api/global-scripts')).compactor
  assert.equal(await now(), undefined)
  assert.ok(!('compactor' in await store.getGlobalScripts()))
  for (const one of [id, '']) {
    await ok('/api/compactor', 'PUT', { id: one })
    assert.equal(await now(), one)
  }
  // The rest of the file as it was, and a change of a plugin keeps it.
  await ok('/api/compactor', 'PUT', { id })
  await ok(`/api/plugins/${id}`, 'PUT', { on: false })
  assert.equal((await store.getGlobalScripts()).compactor, id)
  assert.equal((await call('/api/compactor', 'PUT', { id: 'gone' })).status, 404)
  await ok('/api/compactor', 'PUT', { id: null })
  assert.ok(!('compactor' in await store.getGlobalScripts()))
  assert.equal((await store.getGlobalScripts()).plugins.length, 1)
})

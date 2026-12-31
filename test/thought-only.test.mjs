// 只有思考的回复 (plans/91): a reply that came back with thinking and no text is kept as the turn, and the text put in
// afterwards settles it once, as another version of it. And the thinking received, kept whatever the page shows.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { activePath, awaitsBody, chatView } from '../server/chats.mjs'
import { mergeChat, partHashes, partsOf } from '../server/sync/parts.mjs'
import { normalizeProvider } from '../server/providers.mjs'
import { createLedger } from '../server/usage.mjs'
import { splitThinking } from '../web/shared/basic.js'

const chunk = (delta, finish = null) => `data: ${JSON.stringify({ model: 'm1', choices: [{ delta, finish_reason: finish }] })}\n\n`
const script = (name, content) => ({ type: 'script', enabled: true, name, id: name, content, info: '', button: { enabled: true, buttons: [] } })
const update = ops => `<UpdateVariable><JSONPatch>${JSON.stringify(ops)}</JSONPatch></UpdateVariable>`

/** A provider answering each request with the next of `answers`: { text, think, finish, reset }. Out of them, a plain reply. */
async function provider(t, answers) {
  const asked = []
  const server = createServer(async (req, res) => {
    let body = ''
    for await (const part of req) body += part
    asked.push(JSON.parse(body))
    const { text = '', think = '', finish = 'stop', reset = false } = answers.shift() ?? { text: '平常的一轮。' }
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    if (think) res.write(chunk({ reasoning_content: think }))
    if (text) res.write(chunk({ content: text }))
    if (reset) return setTimeout(() => res.socket.destroy(), 40)
    res.write(chunk({}, finish))
    res.write(`data: ${JSON.stringify({ choices: [], usage: { prompt_tokens: 100, completion_tokens: 50 } })}\n\n`)
    res.end('data: [DONE]\n\n')
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => {
    server.closeAllConnections?.()
    server.close()
  })
  return { url: `http://127.0.0.1:${server.address().port}/v1`, asked }
}

async function app(t, answers, { settings = {}, data = {}, maxTokens } = {}) {
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'tavern-thought-'))
  const { url, asked } = await provider(t, answers)
  const server = createApp({ dataRoot, proxy: 'off', edition: 'release' })
  const listening = await server.listen({ port: 0 })
  t.after(async () => {
    server.network.stop()
    listening.closeAllConnections?.()
    listening.close()
    await rm(dataRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  })
  const made = normalizeProvider({ name: 'Fake', api: 'openai-completions', baseURL: url, apiKey: 'sk-test-1234567890abcd', models: [{ id: 'm1' }], ...(maxTokens ? { maxTokens } : {}) })
  await server.store.saveProviders([made])
  await server.store.saveSettings({ model: `${made.id}/m1`, subscription: 'off', autoFillUpdate: false, autoFillChoices: false, ...settings })
  const headers = { 'content-type': 'application/json', 'x-agent-tavern': '1' }
  const base = `http://127.0.0.1:${listening.address().port}`
  const call = async (where, method = 'GET', body) => {
    const res = await fetch(`${base}${where}`, { method, headers, body: body ? JSON.stringify(body) : undefined })
    return { status: res.status, ...(await res.json()) }
  }
  const card = await call('/api/cards/import', 'POST', { filename: 'c.json', data: Buffer.from(JSON.stringify({ spec: 'chara_card_v2', data: { name: '小雨', first_mes: '你好', ...data } })).toString('base64') })
  const { id: chatId } = await call('/api/chats', 'POST', { cardId: card.id })
  const saved = () => server.store.getChat(chatId)
  /** One turn on the open branch; the events, and what it ended with. */
  const turn = async (body = {}, endpoint = 'turn') => {
    const parentId = activePath(await saved()).at(-1).id
    const res = await fetch(`${base}/api/chats/${chatId}/${endpoint}`, { method: 'POST', headers, body: JSON.stringify(endpoint === 'turn' ? { parentId, input: '走吧', ...body } : body), signal: AbortSignal.timeout(30000) })
    const events = (await res.text()).split('\n\n').filter(line => line.startsWith('data: ')).map(line => JSON.parse(line.slice(6)))
    return { events, done: events.find(event => event.type === 'done'), error: events.find(event => event.type === 'error') }
  }
  const put = (nodeId, text) => call(`/api/chats/${chatId}/messages/${nodeId}`, 'PUT', { text })
  const spent = async () => (await readFile(path.join(dataRoot, 'usage.jsonl'), 'utf8').catch(() => '')).split('\n').filter(Boolean).length
  return { server, call, turn, put, saved, spent, asked, card, chatId, dataRoot, store: server.store }
}

test('splitThinking: what comes after the last closing tag is the reply', () => {
  assert.deepEqual(splitThinking('先想一想。</think>\n门开了……'), { thinking: '先想一想。', body: '门开了……' })
  assert.deepEqual(splitThinking('<thinking>想</thinking>再想</思考> 门开了'), { thinking: '想</thinking>再想', body: '门开了' })
  assert.equal(splitThinking('先想一想。</think>  \n'), null)
  assert.equal(splitThinking('门开了。'), null)
  assert.equal(splitThinking(undefined), null)
})

test('the reply after the closing tag in the thinking is the reply: an ordinary turn, the two apart, with 显示思考 on or off', async t => {
  const { turn, call } = await app(t, [{ think: '先想一想。</think>门开了。' }, { think: '再想。</think>雨停了。' }])
  for (const [text, reasoning, shown] of [['门开了。', '先想一想。', false], ['雨停了。', '再想。', true]]) {
    await call('/api/settings', 'PUT', { showReasoning: shown })
    const { done, error } = await turn()
    assert.equal(error, undefined, error?.message)
    assert.equal(done.cut, undefined)
    const reply = done.chat.path.at(-1)
    assert.deepEqual([reply.raw, reply.reasoning, reply.fromThought, reply.truncated, reply.thoughtOnly], [text, reasoning, true, undefined, undefined])
  }
})

test('thinking and no text, ended as it should or at the limit: the turn is kept and marked, what it cost counted once', async t => {
  const { turn, spent, chatId, call } = await app(t, [{ think: '她会开门的。' }, { think: '想了很久', finish: 'length' }], { maxTokens: 20000 })
  const { done, error } = await turn()
  assert.equal(error, undefined, error?.message)
  assert.match(done.cut.message, /没有返回正文（stop）/)
  assert.equal(done.chat.path.length, 3)
  const reply = done.chat.path.at(-1)
  assert.deepEqual([reply.raw, reply.reasoning, reply.thoughtOnly, reply.truncated], ['', '她会开门的。', 'end', 'broken'], 'kept with 显示思考 off too')
  assert.equal(reply.usage.output, 50)
  assert.equal(await spent(), 1)
  assert.match((await call('/api/diagnostics/report', 'POST', {})).text, /模型只写了思考，没写正文，这一轮留下了/, 'the operations log says what happened, not that some of the text was kept')
  // Not answered, played on: a line of its own, nothing in the way.
  const next = await turn({ input: '再敲' })
  assert.match(next.done.cut.message, /光是思考就用完了输出上限（20000 token）/)
  const capped = next.done.chat.path.at(-1)
  assert.deepEqual([capped.thoughtOnly, capped.cap], ['cap', { tokens: 20000, from: 'provider' }])
  assert.equal(await spent(), 2)
  assert.equal((await call(`/api/chats/${chatId}`)).running, false)
})

test('left without its text, the next turn sends a stand-in for it, one side after the other', async t => {
  const { turn, asked } = await app(t, [{ think: '她会开门的。' }])
  await turn()
  await turn({ input: '再敲' })
  const sent = asked.at(-1).messages.filter(message => message.role !== 'system')
  assert.deepEqual(sent.map(message => message.role), ['user', 'assistant', 'user'])
  assert.equal(sent[1].content, '……')
  assert.doesNotMatch(JSON.stringify(sent), /她会开门的/)
})

const RULES = `
eventOn(Mvu.events.VARIABLE_UPDATE_ENDED, variables => { variables.stat_data.结算 = (variables.stat_data.结算 || 0) + 1 })
for (const name of ['MESSAGE_RECEIVED', 'MESSAGE_EDITED', 'MESSAGE_SWIPED']) eventOn(tavern_events[name], id => {
  const vars = getVariables({ type: 'chat' })
  vars.听到 = [...(vars.听到 || []), name + ':' + id + ':' + getChatMessages(id)[0].message.slice(0, 4)]
  replaceVariables(vars, { type: 'chat' })
})`

test('its text put in: the turn is settled once, from the reply before it; the memory changed on it, its picture and clothes stay', async t => {
  const body = `她推开门。<% incGlobalVar('推门', 1) %><% setLocalVar('门', '开') %>\n${update([{ op: 'delta', path: '/银两', value: -10 }])}`
  const { turn, put, call, saved, spent, asked, chatId, store, dataRoot } = await app(t, [{ text: `雨打芭蕉。${update([{ op: 'delta', path: '/银两', value: -5 }])}` }, { think: '她会开门的。' }], {
    settings: { globalVars: { visits: 4 }, memory: { enabled: true } },
    data: {
      first_mes: '你好\n<initvar>\n银两: 300\n结算: 0\n</initvar>',
      character_book: { name: '书', entries: [{ keys: [], constant: true, enabled: true, comment: '数', content: '{{addglobalvar::visits::1}}{{addvar::来过::1}}' }] },
      extensions: { tavern_helper: { scripts: [script('规则', RULES)] } },
    },
  })
  const first = (await turn()).done.chat
  assert.deepEqual([first.state.银两, first.state.结算], [295, 1])
  await call(`/api/chats/${chatId}/frame-vars`, 'PUT', { set: { 留着: 1 } })
  const empty = (await turn({ input: '敲门' })).done
  const before = await saved()
  const node = activePath(before).at(-1)
  assert.equal(awaitsBody(node), true)
  assert.deepEqual([node.state.银两, node.state.结算], [295, 1], 'nothing settled yet')
  assert.deepEqual(before.frameVars.听到, ['MESSAGE_RECEIVED:2:雨打芭蕉'], 'the scripts have not heard of it')
  assert.equal(before.frameVars.来过, 2)
  assert.equal((await store.getSettings()).globalVars.visits, 6)
  assert.equal(await spent(), 2)

  // The player notes something, changes her clothes, puts a picture there.
  const memory = await call(`/api/chats/${chatId}/memory`)
  const noted = await call(`/api/chats/${chatId}/memory`, 'PUT', { nodeId: memory.nodeId, baseRevision: memory.baseRevision, ops: [{ type: 'add', entry: { kind: 'thing', title: '灯笼', text: '门口挂着红灯笼。', keys: ['灯笼'] } }] })
  assert.equal(noted.status, 200, JSON.stringify(noted))
  const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII='
  const pictured = await call(`/api/chats/${chatId}/nodes/${node.id}/image/put`, 'POST', { image: `data:image/png;base64,${PNG}` })
  assert.equal(pictured.status, 200, JSON.stringify(pictured))
  await store.withChat(chatId, async () => {
    const chat = await saved()
    Object.assign(chat.nodes[node.id], { wear: { a: { name: '红裙' } }, artStyle: { whole: 'ink' } })
    await store.saveChat(chat)
  })

  const requests = asked.length
  const view = await put(node.id, body)
  assert.equal(view.status, 200, JSON.stringify(view))
  assert.equal(asked.length, requests, 'no model is asked')
  const chat = await saved()
  const reply = activePath(chat).at(-1)
  assert.deepEqual(view.edit, { settled: true, nodeId: reply.id })
  assert.notEqual(reply.id, node.id)
  assert.equal(reply.parent, node.parent)
  const shown = view.path.at(-1)
  assert.deepEqual([shown.siblingCount, shown.siblingIndex, shown.truncated, shown.thoughtOnly, shown.reasoning, shown.served], [2, 1, undefined, undefined, '她会开门的。', 'm1'])
  assert.equal(shown.text, '她推开门。')
  // Once each, from the reply before.
  assert.deepEqual([reply.state.银两, reply.state.结算], [285, 2])
  assert.deepEqual(chat.frameVars.听到, ['MESSAGE_RECEIVED:2:雨打芭蕉', 'MESSAGE_RECEIVED:4:她推开门'], 'heard of once, and no MESSAGE_EDITED on top')
  assert.deepEqual([chat.frameVars.来过, chat.frameVars.门, chat.frameVars.留着], [2, '开', 1])
  const { globalVars } = await store.getSettings()
  assert.deepEqual([globalVars.visits, globalVars.推门], [6, 1])
  assert.equal(await spent(), 2, 'what it cost is not counted again')
  assert.equal(reply.usage.output, 50)
  // What was put on it.
  const book = await call(`/api/chats/${chatId}/memory`)
  assert.deepEqual(book.entries.map(entry => entry.title), ['灯笼'])
  assert.equal(book.history[0].available, true, 'and it can still be undone')
  assert.deepEqual([reply.wear, reply.artStyle], [{ a: { name: '红裙' } }, { whole: 'ink' }])
  assert.equal(reply.media.images.length, 1)
  assert.equal(chat.nodes[node.id].media, undefined, 'one message has the picture: taking it off there would delete its file here')
  assert.ok(await call(`/api/chats/${chatId}`))
  // The one without its text is a swipe away, as it was.
  assert.equal(awaitsBody(chat.nodes[node.id]), true)
  assert.ok(empty.chat.path.at(-1).id === node.id)

  // The ledger made anew from the chats counts it once as well.
  await rm(path.join(dataRoot, 'usage.jsonl'))
  await createLedger(store).summary()
  assert.equal(await spent(), 2)

  // Another edit of it is an edit: words only.
  const edited = await put(reply.id, body.replace('她推开门', '她拉开门'))
  assert.equal(edited.edit.settled, undefined)
  assert.equal(edited.path.at(-1).id, reply.id)
  assert.equal((await saved()).nodes[reply.id].state.银两, 285)
  assert.equal((await saved()).frameVars.听到.at(-1), 'MESSAGE_EDITED:4:她拉开门')
})

const roster = [{ name: '苏绾' }, { name: '江离' }]
const VENUE = { level: 'on', archetype: 'estate', cast: roster, recruits: [{ name: '阿福', star: 2 }], recruit: { token: '江湖帖', start: 10 }, bindings: { money: '主角.银两' } }
const GAME = { level: 'full', start: { things: [{ name: '盘缠袋', count: 2 }] }, companions: { 苏绾: { attributes: {}, skills: {} } } }

test('游戏规则 and 模拟经营: what the turn settled comes out once, and a stop in the text stops it; the same as a reply written anew', async t => {
  const body = `她伸手。${'<UpdateVariable>_.add("主角.银两", -7);</UpdateVariable>'}\n【检定|灵巧|DC12】\n越界。`
  const { turn, put, call, saved, card, chatId, store } = await app(t, [{ text: '开门。' }, { think: '开门做生意。' }, { text: body }], { data: { first_mes: '你好\n<initvar>\n主角:\n  银两: 300\n</initvar>' } })
  const kept = await store.getCard(card.id)
  await store.saveCard({ ...kept, media: { ...kept.media, roster } })
  for (const [which, book] of [['game', GAME], ['sim', VENUE]]) {
    const res = await call(`/api/cards/${card.id}/${which}`, 'PUT', book)
    assert.equal(res.status, 200, JSON.stringify(res))
  }
  const start = (await turn()).done
  assert.equal(start.chat.path.at(-1).raw, '开门。')
  const day = await turn({ input: '开张', sim: { ops: [{ op: 'from_bag', name: '盘缠袋', count: 1 }, { op: 'open_day' }] } })
  assert.equal(day.error, undefined, day.error?.message)
  const node = activePath(await saved()).at(-1)
  assert.equal(awaitsBody(node), true, day.done.cut?.message)
  const user = (await saved()).nodes[node.parent]
  assert.ok(user.simOps, 'the day was played on the player\'s message')

  const view = await put(node.id, body)
  assert.equal(view.edit?.settled, true, JSON.stringify(view).slice(0, 300))
  const filled = activePath(await saved()).at(-1)
  assert.equal(filled.text, '她伸手。<UpdateVariable>_.add("主角.银两", -7);</UpdateVariable>\n【检定|灵巧|DC12】', 'nothing past the stop')
  assert.equal(filled.gate?.kind, 'check')
  const bag = one => one.game.things.find(thing => thing.name === '盘缠袋')?.count
  assert.equal(bag(filled), 1, 'taken out of the bag once')
  assert.equal(filled.state.主角.银两, node.state.主角.银两 - 7)

  // The same text written by the model anew: the same turn.
  const anew = await turn({ userNodeId: node.parent }, 'regenerate')
  assert.equal(anew.error, undefined, anew.error?.message)
  const written = activePath(await saved()).at(-1)
  assert.notEqual(written.id, filled.id)
  for (const key of ['text', 'display', 'state', 'game', 'sim', 'gate', 'stateChanges', 'templateWrites']) assert.deepEqual(filled[key], written[key], key)
})

test('compacted into it before its text is put in: the archive goes on with the version; what the model has not been told still goes out', async t => {
  const { turn, put, saved, store, chatId } = await app(t, [{ text: '开门。' }, { think: '她会开门的。' }])
  await turn()
  await turn()
  await store.withChat(chatId, async () => {
    const chat = await saved()
    activePath(chat).at(-1).compaction = { summary: '前情。', turns: 2, chars: 3, at: '2026-12-26T00:00:00.000Z' }
    chat.stateDirty = true
    await store.saveChat(chat)
  })
  const view = await put(activePath(await saved()).at(-1).id, '她推开门。')
  assert.equal(view.edit?.settled, true, JSON.stringify(view).slice(0, 200))
  const chat = await saved()
  assert.equal(activePath(chat).at(-1).compaction.summary, '前情。')
  assert.equal(chat.stateDirty, true)
})

test('chat.addVersion on it goes the same way: its variables are worked out, one version more', async t => {
  const { turn, call, saved, chatId } = await app(t, [{ think: '她会开门的。' }], { data: { first_mes: '你好\n<initvar>\n银两: 300\n</initvar>' } })
  await turn()
  const node = activePath(await saved()).at(-1)
  const ask = args => call(`/api/chats/${chatId}/frame-api`, 'POST', { what: 'addVersion', args })
  assert.equal((await ask({ text: 'x', nodeId: 'other' })).code, 'changed')
  assert.equal((await ask({ text: '  ' })).code, 'invalid')
  const { value } = await ask({ text: `她推开门。${update([{ op: 'delta', path: '/银两', value: -10 }])}`, nodeId: node.id })
  const reply = activePath(await saved()).at(-1)
  assert.deepEqual(value, { nodeId: reply.id, versions: 2 })
  assert.equal(reply.state.银两, 290)
  // On a reply with its text, as ever: the variables of the one before.
  const more = await ask({ text: `她拉开门。${update([{ op: 'delta', path: '/银两', value: -10 }])}` })
  assert.equal(more.value.versions, 3)
  assert.equal(activePath(await saved()).at(-1).state.银两, 290)
})

test('chat.addVersion on it with nodeId null, which has always meant none given: settled all the same', async t => {
  const { turn, call, saved, chatId } = await app(t, [{ think: '她会开门的。' }], { data: { first_mes: '你好\n<initvar>\n银两: 300\n</initvar>' } })
  await turn()
  await call(`/api/chats/${chatId}/frame-api`, 'POST', { what: 'addVersion', args: { text: update([{ op: 'delta', path: '/银两', value: -10 }]), nodeId: null } })
  assert.equal(activePath(await saved()).at(-1).state.银两, 290)
})

test('继续生成 on it is written anew: no empty reply in the request', async t => {
  const { turn, saved, asked } = await app(t, [{ think: '她会开门的。' }, { text: '门开了。' }])
  await turn()
  const node = activePath(await saved()).at(-1)
  const { done, error } = await turn({ nodeId: node.id }, 'continue')
  assert.equal(error, undefined, error?.message)
  assert.equal(done.chat.path.at(-1).raw, '门开了。')
  assert.equal(done.chat.path.at(-1).siblingCount, 2)
  assert.deepEqual(asked.at(-1).messages, asked[0].messages, 'the turn as it was sent')
})

test('one further back: its words only, and the mark goes', async t => {
  const { turn, put, saved } = await app(t, [{ think: '她会开门的。' }])
  await turn()
  const node = activePath(await saved()).at(-1)
  await turn({ input: '再敲' })
  const view = await put(node.id, '她推开门。')
  assert.equal(view.edit.settled, undefined)
  const floor = view.path.find(item => item.id === node.id)
  assert.deepEqual([floor.raw, floor.truncated, floor.thoughtOnly], ['她推开门。', undefined, undefined])
  assert.equal(view.path.length, 5)
})

test('still an error: the content check, a reply with no thinking in it, 试玩', async t => {
  const { turn, server, chatId, saved } = await app(t, [{ think: '想', finish: 'content_filter' }, {}, { think: '想' }])
  assert.match((await turn()).error.message, /安全过滤/)
  assert.match((await turn()).error.message, /没有返回正文/)
  await assert.rejects(server.engine.runTurn(chatId, { parentId: 'root', input: '走吧' }, () => {}), /没有返回正文/)
  assert.equal(Object.keys((await saved()).nodes).length, 1, 'nothing kept')
})

test('written on from a reply and only thinking comes: the turn fails, the reply stays as it was', async t => {
  const { turn, saved } = await app(t, [{ text: '她推开', reset: true }, { think: '想' }], { settings: { autoContinue: false } })
  await turn()
  const node = activePath(await saved()).at(-1)
  const { error, done } = await turn({ nodeId: node.id }, 'continue')
  assert.ok(!done && error, 'an error')
  assert.equal(activePath(await saved()).at(-1).id, node.id)
})

const PLUGIN = code => ({ format: 'cicatavern-plugin', version: 1, name: '取正文', scripts: [{ name: 's', content: code }] })
async function install(call, code) {
  const { id } = await call('/api/plugins/import', 'POST', { filename: 'p.json', data: Buffer.from(JSON.stringify(PLUGIN(code))).toString('base64') })
  await call(`/api/plugins/${id}`, 'PUT', { on: true })
  const res = await call(`/api/plugins/${id}/transport`, 'PUT', { decision: 'allow' })
  assert.equal(res.status, 200, JSON.stringify(res))
}

test('a plugin\'s afterResponse has the thinking and may give the text: an ordinary reply', async t => {
  const { turn, call } = await app(t, [{ think: '想。正文：门开了。' }, { think: '想。' }])
  await install(call, `CicaTavern.transport.register({ afterResponse(ctx) { return ctx.text === '' && ctx.stopReason === 'stop' && ctx.reasoning.includes('正文：') ? ctx.reasoning.split('正文：')[1] : null } })`)
  const { done, error } = await turn()
  assert.equal(error, undefined, error?.message)
  assert.equal(done.cut, undefined)
  const reply = done.chat.path.at(-1)
  assert.deepEqual([reply.raw, reply.truncated, reply.thoughtOnly], ['门开了。', undefined, undefined])
  assert.equal(reply.usage.output, 50)
  const none = (await turn()).done
  assert.ok(none.cut)
  assert.equal(none.chat.path.at(-1).thoughtOnly, 'end')
})

test('a rescue that comes back with only thinking does not take away what was written before it', async t => {
  const { turn, call } = await app(t, [{ text: '她推开门，走了进来，', reset: true }, { think: '想' }], { settings: { autoContinue: false } })
  await install(call, `CicaTavern.transport.register({ onInterrupted() { return { action: 'continue' } } })`)
  const { done, events } = await turn()
  assert.ok(events.some(event => event.type === 'rescuing'))
  assert.match(done.chat.path.at(-1).raw, /^她推开门，走了进来/)
  assert.equal(done.chat.path.at(-1).thoughtOnly, undefined)
})

test('deleted: once a turn has gone on, its thinking is gone from the file with its words', async t => {
  const { turn, call, saved, chatId } = await app(t, [{ text: '门开了。', think: '藏起来的想法' }, { think: '只有想法' }])
  await turn()
  await turn()
  for (const node of activePath(await saved()).filter(item => item.role === 'assistant' && item.id !== 'root')) await call(`/api/chats/${chatId}/delete-message`, 'POST', { nodeId: node.id })
  assert.match(JSON.stringify(await saved()), /藏起来的想法/, 'it can still be brought back')
  await turn()
  assert.doesNotMatch(JSON.stringify(await saved()), /藏起来的想法|只有想法/)
})

test('two devices each put a text in: two versions beside each other, neither lost', async t => {
  const { turn, put, saved, store } = await app(t, [{ think: '她会开门的。' }])
  await turn()
  const base = await saved()
  const node = activePath(base).at(-1)
  await put(node.id, '她推开门。')
  const mine = await saved()
  await store.saveChat(structuredClone(base))
  await put(node.id, '她拉开门。')
  const theirs = await saved()
  const { doc } = mergeChat({ base: partHashes(partsOf(base, 'chat', {}), 'chat'), mine: { doc: mine, files: {} }, theirs: { doc: theirs, files: {} }, primary: 'mine' })
  const texts = Object.values(doc.nodes).filter(item => item.parent === node.parent).map(item => item.text).sort()
  assert.deepEqual(texts, ['', '她拉开门。', '她推开门。'].sort())
  assert.equal(chatView(doc).path.at(-1).raw, '她推开门。')
})

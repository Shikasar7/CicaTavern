// A constant entry that goes with each turn's message (a @深度 one, one with {{time}}, one with variables) is in the
// prefix of an older chat. Its prefix built again (用新规则重建, another preset, 应用到当前对话), it leaves the prefix; the
// newest turn's message, kept from before, does not have it. Regenerated, that turn sent it nowhere (a player's report,
// 2026-12-28). Now it is put into the message as it goes (engine.mjs standingFor, prompt.mjs withStanding), and nothing
// else of the message is touched; without a rebuild the message goes to the letter, as it always did.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { instance } from './sync-helpers.mjs'
import { withStanding } from '../server/prompt.mjs'

const entry = (id, comment, content, more = {}) => ({ id, uid: id, keys: [], comment, content, constant: true, enabled: true, insertion_order: id, position: 'before_char', extensions: {}, ...more })
const at = depth => ({ extensions: { position: 4, depth } })
const ENTRIES = [
  entry(1, '普通', 'PLAIN 山河。'),
  entry(2, '规则', 'RULE 每轮写更新。', at(0)),
  entry(3, '设定', 'DEEP 灯塔。', at(4)),
  entry(4, '钟', 'CLOCK 现在{{time}}。'),
  entry(5, '钟塔', 'TOWER 今天{{date}}。', at(4)),
  entry(6, '数值', 'COUNT 金币{{getvar::stat_data.coins}}。'),
  entry(7, '计数', '<% setvar("seen", (getvar("seen") ?? 0) + 1) %>SEEN <%= getvar("seen") %>。'),
  entry(8, '茶馆', 'TEA 茶馆的规矩。', { constant: false, keys: ['茶'] }),
]
const MOVED = ['RULE', 'DEEP', 'CLOCK', 'TOWER']
const EACH = ['PLAIN', ...MOVED, 'COUNT', 'SEEN', 'TEA']

async function setup(t, { entries = ENTRIES } = {}) {
  const asked = []
  const state = { fail: false }
  const model = createServer(async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    asked.push(JSON.parse(body))
    res.writeHead(state.fail ? 400 : 200, { 'content-type': 'application/json' })
    res.end(JSON.stringify(state.fail ? { error: { message: 'no' } } : { choices: [{ message: { content: '她点头。' }, finish_reason: 'stop' }], usage: { prompt_tokens: 10, completion_tokens: 5 } }))
  })
  await new Promise(resolve => model.listen(0, '127.0.0.1', resolve))
  t.after(() => { model.closeAllConnections(); model.close() })
  const a = await instance(t)
  const { ok, app } = a
  const provider = await ok('/api/providers', { method: 'POST', body: { name: '本机', api: 'openai-completions', baseURL: `http://127.0.0.1:${model.address().port}/v1`, apiKey: 'sk-test', models: ['writer'] } })
  await ok('/api/settings', { method: 'PUT', body: { privacyNotice: 1, model: `${provider.id}/writer` } })
  const card = await ok('/api/cards/import', { method: 'POST', body: { filename: 'c.json', data: Buffer.from(JSON.stringify({ spec: 'chara_card_v2', data: { name: '小雨', first_mes: '雨夜。', extensions: {}, character_book: { name: '书', entries } } })).toString('base64') } })
  const chat = await ok('/api/chats', { method: 'POST', body: { cardId: card.id } })
  const saved = () => app.store.getChat(chat.id)
  const user = async () => { const now = await saved(); return (await ok(`/api/chats/${chat.id}`)).path.map(node => now.nodes[node.id]).findLast(node => node.role === 'user') }
  /** One request → what went out as text, and how often each marked entry is in it. */
  const go = async (kind, body) => {
    asked.length = 0
    const text = await (await fetch(`${a.base}/api/chats/${chat.id}/${kind}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: JSON.stringify(body) })).text()
    const messages = (asked[0]?.messages ?? []).map(m => (typeof m.content === 'string' ? m.content : JSON.stringify(m.content)))
    const whole = messages.join('\n')
    return { done: text.includes('"type":"done"'), messages, whole, count: Object.fromEntries(EACH.map(mark => [mark, whole.split(`${mark} `).length - 1])) }
  }
  const turn = async input => go('turn', { parentId: (await ok(`/api/chats/${chat.id}`)).path.at(-1).id, input })
  const regenerate = async () => go('regenerate', { userNodeId: (await user()).id })
  // As a chat from before both rules has it: those entries in its prefix, the clock as written, none with the turn.
  const older = () => app.store.withChat(chat.id, async () => {
    const old = await saved()
    delete old.macroPolicy
    delete old.loreAtDepth
    old.systemPrompt += '\n\nRULE 每轮写更新。\n\nDEEP 灯塔。\n\nCLOCK 现在{{time}}。\n\nTOWER 今天{{date}}。'
    await app.store.saveChat(old)
  })
  return { ...a, state, asked, card, chat, saved, user, turn, regenerate, go, older }
}
const once = Object.fromEntries(EACH.map(mark => [mark, 1]))

test('rebuilt on the new rules, then regenerated: every constant entry goes once, the rest of the message to the letter', async t => {
  const { ok, chat, saved, user, turn, regenerate, older } = await setup(t)
  await older()
  assert.deepEqual((await turn('来一壶茶')).count, once, 'before the rebuild')
  const before = structuredClone(await user())
  await ok(`/api/chats/${chat.id}/macro-policy`, { method: 'POST' })
  const system = (await saved()).systemPrompt
  for (const mark of MOVED) assert.ok(!system.includes(mark), `${mark} is no longer in the prefix`)
  const again = await regenerate()
  assert.deepEqual(again.count, once)
  const after = await user()
  assert.match(after.prompt, /CLOCK 现在\d\d:\d\d。/, 'worked out, not as written')
  // What was added taken out again, it is the message as it was (the whole <动态设定> says it is the whole one).
  const plain = text => text.replace(/<世界书 深度="4">[\s\S]*?<\/世界书>\n*/, '').replace(/\n*<世界书·紧挨回复>[\s\S]*?<\/世界书·紧挨回复>/, '').replace(/<动态设定>[\s\S]*?<\/动态设定>/, '')
  assert.equal(plain(after.prompt), plain(before.prompt))
  assert.ok(after.prompt.indexOf('RULE') > after.prompt.indexOf('</玩家输入>'), '@深度 0 after the input')
  assert.deepEqual([after.text, after.injected, after.templateWrites, after.createdAt], [before.text, before.injected, before.templateWrites, before.createdAt])
  // Its counter is what it was: the templates' writes are not made twice.
  assert.match(after.prompt, /SEEN 1。/)
  // A second regenerate sends the same to the letter; the next turn has each once in its own message or its place.
  const third = await regenerate()
  assert.deepEqual(third.messages, again.messages)
  assert.equal((await user()).prompt, after.prompt)
  const next = await turn('再坐一会')
  assert.deepEqual([next.count.PLAIN, next.count.RULE, next.count.DEEP, next.count.TOWER], [1, 1, 1, 1])
  assert.ok(next.count.CLOCK >= 1)
})

test('not rebuilt, or rebuilt to the same prefix: a regenerate is what the turn sent, to the letter', async t => {
  const { ok, chat, saved, user, turn, regenerate } = await setup(t)
  const first = await turn('来一壶茶')
  assert.deepEqual(first.count, once)
  const kept = structuredClone(await user())
  assert.deepEqual((await regenerate()).messages, first.messages)
  assert.deepEqual({ ...(await user()), sel: 0 }, { ...kept, sel: 0 })
  const epoch = (await saved()).prefixEpoch
  await ok(`/api/chats/${chat.id}/preset`, { method: 'POST', body: {} })
  assert.equal((await saved()).prefixEpoch, epoch, 'the same prefix is the same')
  assert.deepEqual((await regenerate()).messages, first.messages)
  // Another prefix that leaves nothing out of the message: as it was too.
  await ok('/api/settings', { method: 'PUT', body: { language: 'English' } })
  await ok(`/api/chats/${chat.id}/preset`, { method: 'POST', body: {} })
  assert.notEqual((await saved()).prefixEpoch, epoch)
  assert.deepEqual((await regenerate()).messages.slice(1), first.messages.slice(1))
  assert.equal((await user()).prompt, kept.prompt)
})

test('an ordinary rebuild (another preset, 应用到当前对话) and 继续生成: the same', async t => {
  const { ok, chat, turn, go, older } = await setup(t)
  await older()
  await turn('来一壶茶')
  await ok(`/api/chats/${chat.id}/preset`, { method: 'POST', body: {} })
  const reply = (await ok(`/api/chats/${chat.id}`)).path.at(-1).id
  const more = await go('continue', { nodeId: reply })
  assert.ok(more.done)
  assert.equal(more.count.RULE, 1)
  assert.equal(more.count.DEEP, 1)
  assert.match(more.messages.at(-2), /她点头/, 'the reply so far still follows the turn')
})

test('a preset whose 用户 entries come before the lore: what it holds goes ahead of the history, not in the system prompt; the same', async t => {
  const { ok, app, chat, saved, turn, regenerate } = await setup(t)
  const prompts = [['main', '主提示', 'system', '写小说。'], ['ask', '开头', 'user', '开始吧。'], ['worldInfoBefore', '世界书前', 'system'], ['charDescription', '描述', 'system'], ['chatHistory', '历史', 'system']]
  const preset = await ok('/api/presets/import', { method: 'POST', body: { filename: 'p.json', data: Buffer.from(JSON.stringify({ prompts: prompts.map(([identifier, name, role, content]) => ({ identifier, name, role, ...(content ? { content } : { marker: true }) })), prompt_order: [{ character_id: 100001, order: prompts.map(([identifier]) => ({ identifier, enabled: true })) }] })).toString('base64') } })
  await ok(`/api/chats/${chat.id}/preset`, { method: 'POST', body: { presetId: preset.id } })
  // On the old macro rules: the clock stands in the lead as written; its system prompt will read the same rebuilt.
  await app.store.withChat(chat.id, async () => { const old = await saved(); delete old.macroPolicy; await app.store.saveChat(old) })
  await ok(`/api/chats/${chat.id}/preset`, { method: 'POST', body: {} })
  const old = await saved()
  assert.match(JSON.stringify(old.presetLead), /PLAIN[\s\S]*CLOCK/)
  // 查看提示词 shows them, in the order they go: what is in neither other text there was taken for lost.
  const shown = await ok(`/api/chats/${chat.id}/prompt`)
  assert.deepEqual(shown.lead, old.presetLead)
  assert.doesNotMatch(shown.systemPrompt + shown.lastTurnPrompt, /PLAIN/)
  const sent = await turn('你好')
  assert.equal(sent.count.CLOCK, 1)
  // (One side's messages next to each other go as one: the turn's own follows in it.)
  assert.ok(sent.messages[1].startsWith(`${shown.lead[0].content}\n\n`))
  await ok(`/api/chats/${chat.id}/macro-policy`, { method: 'POST' })
  const now = await saved()
  assert.equal(now.systemPrompt, old.systemPrompt)
  assert.doesNotMatch(JSON.stringify(now.presetLead), /CLOCK/)
  assert.deepEqual((({ PLAIN, CLOCK, RULE, DEEP }) => [PLAIN, CLOCK, RULE, DEEP])((await regenerate()).count), [1, 1, 1, 1])
})

test('a regenerate that fails leaves the message as it was; the next one still makes it good', async t => {
  const { ok, chat, user, turn, regenerate, older, state } = await setup(t)
  await older()
  await turn('来一壶茶')
  const before = structuredClone(await user())
  await ok(`/api/chats/${chat.id}/macro-policy`, { method: 'POST' })
  state.fail = true
  assert.equal((await regenerate()).done, false)
  assert.deepEqual(await user(), before)
  state.fail = false
  assert.deepEqual((await regenerate()).count, once)
})

test('what a card\'s script set as the turn began is there for the entries put in; what a template of the turn wrote is not counted twice', async t => {
  const { ok, chat, app, user, turn, regenerate, older } = await setup(t)
  await older()
  await turn('来一壶茶')
  // As a turn a card's script began by setting the coins has it: its writes first, then the templates'.
  const { id, templateWrites } = await user()
  await app.store.withChat(chat.id, async () => {
    const now = await app.store.getChat(chat.id)
    Object.assign(now.nodes[id], { templateWrites: [{ op: 'replace', path: '/coins', value: 9 }, ...templateWrites], startWritten: 1 })
    await app.store.saveChat(now)
  })
  await ok(`/api/chats/${chat.id}/macro-policy`, { method: 'POST' })
  await regenerate()
  const { prompt } = await user()
  assert.match(prompt, /COUNT 金币9。/)
  assert.match(prompt, /SEEN 1。/)
})

test('查看提示词 names what goes with the next message and is not shown yet; nothing once it went', async t => {
  const { ok, chat, turn, regenerate, older } = await setup(t)
  const shown = async () => (await ok(`/api/chats/${chat.id}/prompt`)).toCome ?? []
  assert.equal((await ok(`/api/chats/${chat.id}/prompt`)).lead, undefined, 'none with the built-in preset')
  assert.deepEqual((await shown()).sort(), ['数值', '规则', '计数', '设定', '钟', '钟塔'].sort(), 'a chat not begun')
  await older()
  await turn('来一壶茶')
  assert.deepEqual(await shown(), [])
  await ok(`/api/chats/${chat.id}/macro-policy`, { method: 'POST' })
  assert.deepEqual((await shown()).sort(), ['规则', '设定', '钟', '钟塔'].sort())
  await regenerate()
  assert.deepEqual(await shown(), [])
})

test('withStanding: only what is missing, each where the turn\'s message has it', () => {
  const none = { items: [], text: '' }
  const kept = '<世界书 深度="4">\n【甲】\n旧的甲\n</世界书>\n\n<预设指令 深度="4">\n预设\n</预设指令>\n\n<世界书 深度="1">\n【丙】\n丙文\n</世界书>\n\n<当前状态>\n{}\n</当前状态>\n\n<玩家输入>\n你好\n</玩家输入>\n\n<本轮提醒>提醒</本轮提醒>'
  // One edited since goes as the turn had it: not a second time beside itself.
  assert.equal(withStanding(kept, { deep: [{ depth: 4, title: '甲', text: '新的甲' }], dynamic: none }).prompt, kept)
  const { prompt, missing } = withStanding(kept, { deep: [{ depth: 4, title: '甲', text: '旧的甲' }, { depth: 4, title: '乙', text: '乙文' }, { depth: 2, title: '', text: '无名' }, { depth: 0, title: '丁', text: '$& 丁文' }], dynamic: { items: [{ title: '钟', text: '九点' }], text: '【钟】\n九点' } })
  assert.deepEqual(missing, ['乙', '无名', '丁', '钟'])
  assert.equal(prompt, '<世界书 深度="4">\n【甲】\n旧的甲\n\n【乙】\n乙文\n</世界书>\n\n<预设指令 深度="4">\n预设\n</预设指令>\n\n<世界书 深度="2">\n无名\n</世界书>\n\n<世界书 深度="1">\n【丙】\n丙文\n</世界书>\n\n<动态设定>\n【钟】\n九点\n</动态设定>\n\n<当前状态>\n{}\n</当前状态>\n\n<玩家输入>\n你好\n</玩家输入>\n\n<世界书·紧挨回复>\n【丁】\n$& 丁文\n</世界书·紧挨回复>\n\n<本轮提醒>提醒</本轮提醒>')
  // Two of one name, one of them there: the other is missing.
  assert.deepEqual(withStanding(kept, { deep: [{ depth: 4, title: '甲', text: '旧的甲' }, { depth: 4, title: '甲', text: '另一个甲' }], dynamic: none }).missing, ['甲'])
  // A message with no blocks at all (an imported chat's): ahead of it, and what is 紧挨着回复 after it.
  assert.equal(withStanding('你好', { deep: [{ depth: 3, title: '甲', text: '一' }, { depth: 0, title: '乙', text: '二' }], dynamic: none }).prompt, '<世界书 深度="3">\n【甲】\n一\n</世界书>\n\n你好\n\n<世界书·紧挨回复>\n【乙】\n二\n</世界书·紧挨回复>')
})

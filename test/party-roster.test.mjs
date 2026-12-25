// 队伍和店里的人对齐 (web/shared/sim/house.js partyBar, partySync; web/shared/game/sheet.js applyOps `bar`): on a card
// with a venue, the 游戏菜单 brings into the party only whom the venue has: of the house, not let go, not on the road,
// not held. The page and the turn on the server go by the one judgement; whoever the keeper lets go leaves the party.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { normalizeCard } from '../server/cards.mjs'
import { activePath, createChat } from '../server/chats.mjs'
import { createEngine } from '../server/engine.mjs'
import { createRulebooks } from '../server/game.mjs'
import { normalizeProvider } from '../server/providers.mjs'
import { createSimbooks, simPartyBar } from '../server/sim.mjs'
import { createStore } from '../server/store.mjs'
import { applyOps, cleanRulebook, fieldedOf, startSheet } from '../web/shared/game/sheet.js'
import { cleanSimBook } from '../web/shared/sim/archetypes.js'
import { applySimOps, simStateOf } from '../web/shared/sim/engine.js'
import { barsField, partyBar, partySync } from '../web/shared/sim/house.js'
import { takeOn } from '../web/shared/sim/staff.js'

const SLOTS = [{ id: 'hall', name: '大堂', kind: 'service', baseIncome: 100 }, { id: 'kitchen', name: '后厨', kind: 'craft' }]
const SIM = {
  level: 'on', archetype: 'estate', slots: SLOTS, cast: [{ name: '苏绾' }, { name: '江离' }],
  recruits: [{ name: '阿福', star: 2 }, { name: '秦三娘', star: 3 }], recruit: { token: '江湖帖', start: 10 },
  factions: [{ id: 'biaoju', name: '四海镖局', members: ['秦三娘', '镖头'] }],
}
const GAME = { level: 'full', companions: { 苏绾: { keys: ['绾绾'], attributes: {}, skills: {} }, 江离: { attributes: {}, skills: {} }, 阿福: { attributes: {}, skills: {} }, 秦三娘: { attributes: {}, skills: {} }, 镖头: { attributes: {}, skills: {} } } }
const BOOK = cleanSimBook(SIM)
const RULES = cleanRulebook(GAME)
const board = (book = BOOK) => simStateOf(book, null, null, { seedBase: 'roster' })
const join = name => ({ op: 'party', act: 'join', name })
const names = sheet => (sheet.party ?? []).map(member => member.name)

test('one judgement of who may be in the party: of the house, or the reason why not', () => {
  const sim = board()
  assert.equal(partyBar(sim, BOOK, '苏绾'), '')
  assert.equal(partyBar(sim, BOOK, '阿福'), 'stranger', 'in the pool, not taken on')
  assert.equal(partyBar(sim, BOOK, '镖头'), 'stranger', 'one of a side’s people is a guest')
  assert.equal(partyBar(sim, BOOK, '没这个人'), 'stranger')
  // 活物 come along to a fight (bouts.js escorts) and are in no party.
  assert.equal(partyBar(sim, { ...BOOK, beasts: [{ id: 'fox', name: '灵狐' }] }, '灵狐'), 'beast')
  takeOn(sim, BOOK, '阿福', 'draw', { seedBase: 'roster' })
  assert.equal(partyBar(sim, BOOK, '阿福'), '')
  assert.equal(partyBar({ ...sim, left: { 江离: { day: 1, record: null } } }, BOOK, '江离'), 'left')
  assert.equal(partyBar({ ...sim, shadow: { runs: [{ who: '苏绾', day: 3 }], held: [{ who: '阿福', day: 2 }] } }, BOOK, '苏绾'), 'run')
  assert.equal(partyBar({ ...sim, shadow: { runs: [], held: [{ who: '阿福', day: 2 }] } }, BOOK, '阿福'), 'held')
  // No board, no bar; and a stranger already in the party may still fight (tamed, or there from the start).
  assert.equal(partyBar(null, BOOK, '阿福'), '')
  assert.deepEqual(['stranger', 'left', 'run', 'held', ''].map(barsField), [false, true, true, true, false])
})

test('a venue that takes nobody on keeps its companions apart: they join as they always did, but one let go does not', () => {
  const plain = cleanSimBook({ ...SIM, recruits: undefined, recruit: undefined })
  const sim = board(plain)
  assert.equal(partyBar(sim, plain, '阿福'), '')
  assert.equal(partyBar(sim, plain, '苏绾'), '')
  assert.equal(partyBar({ ...sim, left: { 苏绾: { day: 1 } } }, plain, '苏绾'), 'left')
})

test('the 游戏菜单’s 入队 goes through only for the house’s own; what is stopped says whom and why', () => {
  const sim = board()
  const bar = name => partyBar(sim, BOOK, name)
  const tried = applyOps(startSheet(RULES), RULES, [join('阿福'), join('绾绾'), join('镖头'), join('江离')], { bar })
  assert.deepEqual(names(tried.sheet), ['苏绾', '江离'])
  assert.deepEqual(tried.ops, [join('绾绾'), join('江离')])
  assert.deepEqual(tried.barred, [{ op: join('阿福'), name: '阿福', why: 'stranger' }, { op: join('镖头'), name: '镖头', why: 'stranger' }])
  assert.equal(tried.dropped.length, 2)
  // Without a venue nothing is asked.
  assert.deepEqual(names(applyOps(startSheet(RULES), RULES, [join('阿福')]).sheet), ['阿福'])
  assert.deepEqual(applyOps(startSheet(RULES), RULES, [join('阿福')]).barred, [])
})

test('someone on the road or held stays in the party but out of the fight; a stranger already in it fights on', () => {
  const sim = board()
  const sheet = applyOps(startSheet(RULES), RULES, [join('苏绾'), join('镖头'), { op: 'party', act: 'bench', name: '苏绾' }, { op: 'party', act: 'bench', name: '镖头' }]).sheet
  const away = { ...sim, shadow: { runs: [{ who: '苏绾', day: 3 }], held: [] } }
  const bar = name => partyBar(away, BOOK, name)
  const field = name => ({ op: 'party', act: 'field', name })
  const tried = applyOps(sheet, RULES, [field('苏绾'), field('镖头')], { bar })
  assert.deepEqual(fieldedOf(tried.sheet).map(member => member.name), ['镖头'])
  assert.deepEqual(tried.barred, [{ op: field('苏绾'), name: '苏绾', why: 'run' }])
  // Leaving, standing by and the rest are nobody’s to stop.
  assert.deepEqual(names(applyOps(tried.sheet, RULES, [{ op: 'party', act: 'leave', name: '镖头' }], { bar }).sheet), ['苏绾'])
})

test('whoever the keeper lets go leaves the party with the same turn; whoever goes on the road stands by', () => {
  const sim = board()
  takeOn(sim, BOOK, '阿福', 'draw', { seedBase: 'roster' })
  const gone = applySimOps(sim, BOOK, [{ op: 'dismiss', who: '阿福' }], { seedBase: 'roster' })
  assert.deepEqual(gone.done, [{ op: 'dismiss', who: '阿福' }])
  assert.deepEqual(gone.gameOps, [{ op: 'party', act: 'leave', name: '阿福', via: 'sim' }])
  // Done to the sheet with the rest of the turn’s: gone from the party, and not back by the menu.
  const sheet = applyOps(startSheet(RULES), RULES, [join('阿福'), join('苏绾')]).sheet
  const after = applyOps(sheet, RULES, gone.gameOps).sheet
  assert.deepEqual(names(after), ['苏绾'])
  assert.deepEqual(applyOps(after, RULES, [join('阿福')], { bar: name => partyBar(gone.sim, BOOK, name) }).barred.map(one => one.why), ['stranger'])
  // One of the card’s own partners let go is 'left' until called back.
  const partner = applySimOps(board(), BOOK, [{ op: 'dismiss', who: '江离' }], { seedBase: 'roster' })
  assert.equal(partyBar(partner.sim, BOOK, '江离'), partner.done.length ? 'left' : '')
  assert.deepEqual(partySync({ ...sim, shadow: { runs: [{ who: '苏绾', day: 3 }], held: [{ who: '阿福', day: 2 }] } }, BOOK, ['苏绾', '江离', '阿福']), [{ op: 'party', act: 'bench', name: '苏绾', via: 'sim' }, { op: 'party', act: 'bench', name: '阿福', via: 'sim' }])
  // A board only looked at moves nobody.
  assert.deepEqual(applySimOps(sim, BOOK, [], { seedBase: 'roster' }).gameOps, [])
})

// ─── through the engine ───────────────────────────────────────────────────

async function setup(t, replies = []) {
  const root = await mkdtemp(path.join(tmpdir(), 'tavern-roster-'))
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 3 }))
  const store = createStore(root)
  await store.init()
  const server = createServer(async (req, res) => {
    for await (const _ of req);
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: replies.shift() ?? '平常的一轮。' }, finish_reason: 'stop' }] })}\n\n`)
    res.end('data: [DONE]\n\n')
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  const provider = normalizeProvider({ name: 'Fake', api: 'openai-completions', baseURL: `http://127.0.0.1:${server.address().port}/v1`, apiKey: 'sk-test', models: [{ id: 'm1' }] })
  await store.saveProviders([provider])
  await store.saveSettings({ model: `${provider.id}/m1`, subscription: 'off' })
  const card = normalizeCard({ spec: 'chara_card_v2', data: { name: '临川楼记', description: '苏绾是楼里的琴师。', first_mes: '雨打芭蕉。' } })
  card.media = { ...card.media, roster: [{ name: '苏绾' }, { name: '江离' }] }
  await store.saveCard(card)
  const simbooks = createSimbooks(store)
  const rulebooks = createRulebooks(store)
  await simbooks.change(card.id, SIM)
  await rulebooks.change(card.id, GAME)
  const engine = createEngine(store, { proxy: null }, null, { simbooks, rulebooks })
  const chat = await createChat(store, card.id)
  const turn = async extra => {
    const tip = activePath(await store.getChat(chat.id)).at(-1)
    const { nodeId } = await engine.runTurn(chat.id, { parentId: tip.id, input: '看看店里', ...extra }, () => {})
    const kept = await store.getChat(chat.id)
    return { reply: kept.nodes[nodeId], sent: kept.nodes[kept.nodes[nodeId].parent] }
  }
  return { store, simbooks, rulebooks, card, chat, turn, engine }
}

test('the server stops it too: a turn that asks for a stranger in the party is taken without them, and letting someone go takes them out', async t => {
  const { store, simbooks, rulebooks, card, chat, turn } = await setup(t)
  const first = await turn({ game: { ops: [join('阿福'), join('苏绾'), join('镖头')] } })
  assert.deepEqual(first.sent.gameOps, [join('苏绾')])
  assert.deepEqual(names(first.reply.game.sheet ?? first.reply.game), ['苏绾'])
  // The same judgement the page makes, of the same board.
  const kept = await store.getChat(chat.id)
  const parent = activePath(kept).at(-1)
  const bar = simPartyBar(kept, parent, { simBook: await simbooks.read(card.id), card: await store.getCard(card.id), path: activePath(kept), gameBook: await rulebooks.read(card.id) })
  assert.deepEqual(['苏绾', '江离', '阿福', '镖头'].map(bar), ['', '', 'stranger', 'stranger'])
  // Let go on the board: out of the party with that very turn, and no way back in by the menu.
  const gone = await turn({ sim: { ops: [{ op: 'dismiss', who: '苏绾' }] } })
  assert.deepEqual(gone.sent.gameOps, [{ op: 'party', act: 'leave', name: '苏绾', via: 'sim' }])
  assert.deepEqual(names(gone.reply.game.sheet ?? gone.reply.game), [])
  const back = await turn({ game: { ops: [join('苏绾'), join('江离')] } })
  assert.deepEqual(back.sent.gameOps, [join('江离')])
})

// ─── 故事里的入队 ──────────────────────────────────────────────────────────

test('the story’s own 【同伴|加入】 brings in only whom the venue has; the card’s table of the party the same', async () => {
  const { settleReply, joinedByTable, joinsTurnedAway } = await import('../web/shared/game/sheet.js')
  const { replyMarks } = await import('../web/shared/game/marks.js')
  const sim = board()
  const bar = name => partyBar(sim, BOOK, name)
  const marks = replyMarks('谢过。【同伴|加入|阿福】【同伴|加入|绾绾】【同伴|加入|镖头】')
  const settled = settleReply(startSheet(RULES), marks, { book: RULES, bar })
  assert.deepEqual(names(settled), ['苏绾'])
  assert.deepEqual(joinsTurnedAway(settled, RULES, marks, bar), [{ name: '阿福', why: 'stranger' }, { name: '镖头', why: 'stranger' }])
  // Without a venue the story brings in whom it likes, and nobody is turned away.
  assert.deepEqual(names(settleReply(startSheet(RULES), marks, { book: RULES })), ['阿福', '苏绾', '镖头'])
  assert.deepEqual(joinsTurnedAway(settled, RULES, marks, null), [])
  // 离开 and the rest are the story’s to say as ever.
  assert.deepEqual(names(settleReply(settled, replyMarks('【同伴|离开|苏绾】'), { book: RULES, bar })), [])
  const tabled = cleanRulebook({ ...GAME, bindings: { party: '队伍' } })
  const rows = joinedByTable(startSheet(tabled), tabled, { 队伍: [] }, { 队伍: ['阿福', '江离'] }, [], 's', bar)
  assert.deepEqual(names(rows), ['江离'])
})

test('through the engine: a reply that takes a guest into the party is not followed, the model is told why, and told beforehand whom it may take', async t => {
  const { store, chat, turn } = await setup(t, ['阿福点点头，跟了上来。【同伴|加入|阿福】【同伴|加入|江离】', '又是一轮。', '再一轮。'])
  const first = await turn({})
  assert.deepEqual(names(first.reply.game.sheet ?? first.reply.game), ['江离'])
  // Beforehand: the rules say whom the story may take in.
  assert.match(first.sent.prompt, /只有临川雅阁的伙计才能入队/)
  // Afterwards, once: who was turned away and why.
  const second = await turn({})
  assert.match(second.sent.prompt, /上一条回复写了 【同伴\|加入\|阿福】，但阿福不是临川雅阁的伙计，没有入队/)
  assert.doesNotMatch(second.sent.prompt, /江离不是/)
  const third = await turn({})
  assert.doesNotMatch(third.sent.prompt, /上一条回复写了/)
  assert.ok((await store.getChat(chat.id)).id)
})

test('a transfer is applied once across save failure, retry and regeneration', async t => {
  const { store, simbooks, rulebooks, card, chat, turn, engine } = await setup(t)
  await rulebooks.change(card.id, { start: { things: [{ name: '米', count: 2 }] } })
  await simbooks.change(card.id, { ...SIM, catalog: [{ id: 'rice', name: '米', kind: 'crop', bag: true }] })
  const before = await store.getChat(chat.id)
  const move = { sim: { ops: [{ op: 'from_bag', name: '米', count: 1 }] } }
  await engine.previewTurn(chat.id, { parentId: 'root', input: '看看店里' })
  const save = t.mock.method(store, 'saveChat', async () => { throw Error('disk unavailable') })
  await assert.rejects(turn(move))
  save.mock.restore()
  assert.deepEqual(await store.getChat(chat.id), before)
  assert.equal(engine.isRunning(chat.id), false)
  const { reply, sent } = await turn(move)
  assert.deepEqual(sent.simSeen.things, { 米: 2 })
  assert.deepEqual(sent.gameOps, [{ op: 'lose', name: '米', count: 1, via: 'sim' }])
  assert.equal(reply.game.things.find(item => item.name === '米').count, 1)
  const again = await turn({ userNodeId: sent.id })
  assert.equal(again.sent.id, sent.id)
  assert.deepEqual(again.reply.sim, reply.sim)
  assert.deepEqual(again.reply.game, reply.game)
  const back = await turn({ sim: { ops: [{ op: 'to_bag', itemId: 'rice', count: 1 }] } })
  assert.deepEqual(back.sent.gameOps, [{ op: 'gain', name: '米', count: 1, via: 'sim' }])
  assert.equal(back.reply.game.things.find(item => item.name === '米').count, 2)
})

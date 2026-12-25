// 动手 (web/shared/sim/bouts.js): notices on the wall, a 切磋 with someone of the house, an event's option fought in
// person. The fight is fought first; the turn then settles the board by how it went, the same each time it is written.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import { syncBuiltinESMExports } from 'node:module'
import { createServer } from 'node:http'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { activePath, createChat } from '../server/chats.mjs'
import { normalizeCard } from '../server/cards.mjs'
import { createEngine } from '../server/engine.mjs'
import { createRulebooks } from '../server/game.mjs'
import { normalizeProvider } from '../server/providers.mjs'
import { createSimbooks, simInn } from '../server/sim.mjs'
import { createStore } from '../server/store.mjs'
import { encounterSetup, fightResult, playedOut, sparDayOf } from '../web/shared/game/encounter.js'
import { foeSheets } from '../web/shared/game/battle.js'
import { cleanRulebook, sheetOf } from '../web/shared/game/sheet.js'
import { bountyNow, boutGate, boutSpot, postBounty, sparBars } from '../web/shared/sim/bouts.js'
import { cleanSimBook } from '../web/shared/sim/archetypes.js'
import { applySimOps, resolveSimBook, simStateOf } from '../web/shared/sim/engine.js'

const RAW = {
  level: 'on', archetype: 'tavern',
  cast: [{ name: '江离', role: '青梅' }, { name: '阿福', role: '跑堂' }],
  recruits: [{ name: '老赵', star: 1, role: '烧火', lean: 'craft' }],
  factions: [{ name: '铁掌帮', members: ['铁三'], rep: -100, feud: '门口站了一排人。', foe: '帮众' }],
  events: [
    { id: 'row', title: '两桌人站了起来', kind: 'crisis', when: { day: 2 }, text: '刀都拔了一半。', options: [
      { label: '摆酒', win: [{ id: 'fame', size: 'small' }] },
      { label: '我来', risk: 'gamble', fight: [{ name: '醉汉', count: 2, tier: 'minion', power: '远弱' }], win: [{ id: 'fame', size: 'large' }], lose: [{ id: 'damage', size: 'small' }], told: '两个都坐下了。', toldLose: '你先坐下了。' },
    ] },
  ],
  bounties: [
    { id: 'carts', title: '古道上的车', from: '村里', text: '有人拦路。', fight: [{ name: '醉汉', tier: 'minion', power: '远弱' }], dc: 'easy', win: [{ id: 'money', size: 'large' }, { id: 'fame', size: 'medium' }], told: '路通了。', toldLose: '路还堵着。' },
    { id: 'nobody', title: '没有对手的', text: '……', win: [{ id: 'fame', size: 'small' }] },
  ],
}
const FOE = { attributes: { body: 8, grace: 8, mind: 8, charm: 8 }, moves: ['推'], looks: 'a man' }
const GAME = cleanRulebook({ level: 'full', attributes: { body: 16, grace: 14 }, foes: { 醉汉: FOE, 帮众: FOE, 江离: FOE } })
const bookOf = (game = GAME) => resolveSimBook(RAW, null, {}, { gameBook: game })
const boardOf = (book, more = {}) => Object.assign(simStateOf(book, null, {}, { seedBase: 'b' }), more)

test('a book: notices need a foe and a reward; a fight where the rules are off, or of a foe they do not know, is a roll', () => {
  const clean = cleanSimBook(RAW)
  assert.deepEqual(clean.bounties.map(one => one.id), ['carts'])
  assert.deepEqual(cleanSimBook(clean).bounties, clean.bounties, 'cleaned again it is the same')
  const option = book => book.events.find(event => event.id === 'row').options[1]
  assert.deepEqual(option(clean).check, { stat: 'arms', dc: 'normal', by: 'player' })
  assert.equal(option(bookOf()).fight.length, 1)
  for (const game of [null, { level: 'light', foes: GAME.foes }, { level: 'full', foes: {} }]) {
    const book = bookOf(game)
    assert.equal('fight' in option(book), false)
    assert.ok(option(book).check)
    assert.equal(boutGate(boardOf(book, { pending: { id: 'row', day: 1 } }), book, { kind: 'event', eventId: 'row', option: 1 }), null)
  }
  // 寻仇: one more way out, for a side that says whom it sends.
  assert.equal(bookOf().events.find(event => event.builtin === 'feud').options[3].fight[0].name, '帮众')
  assert.equal(resolveSimBook({ ...RAW, factions: [{ ...RAW.factions[0], foe: '' }] }, null, {}, { gameBook: GAME }).events.find(event => event.builtin === 'feud').options.length, 3)
})

test('the wall: one notice at a time, from the third day, down after its days and up again only later', () => {
  const book = bookOf()
  const sim = boardOf(book)
  const days = []
  for (sim.day = 1; sim.day <= 40; sim.day++) {
    postBounty(sim, book, 'b')
    if (bountyNow(sim, book)) days.push(sim.day)
  }
  assert.ok(days[0] >= 3)
  assert.ok(days.length >= 4 && days.length < 38, String(days))
  const again = boardOf(book)
  for (again.day = 1; again.day <= 40; again.day++) postBounty(again, book, 'b')
  assert.deepEqual(again.bounty, sim.bounty, 'the same story has the same wall')
  const off = bookOf(null)
  const quiet = boardOf(off, { day: 9, bounty: { id: 'carts', until: 12 } })
  assert.equal(bountyNow(quiet, off), null, 'no fights, no notices')
})

test('someone sent after a notice: a roll, noted beforehand and told once; the notice comes down', () => {
  const book = bookOf()
  const sim = boardOf(book, { day: 4, bounty: { id: 'carts', until: 6 } })
  const ops = [{ op: 'hunt', who: '江离' }]
  const shown = applySimOps(sim, book, ops, { seedBase: 'b', reveal: false })
  assert.equal(shown.events.length, 0)
  assert.equal(bountyNow(shown.sim, book).sent, '江离')
  assert.equal(applySimOps(shown.sim, book, ops, { seedBase: 'b', reveal: false }).dropped.length, 1)
  const { sim: after, events } = applySimOps(sim, book, ops, { seedBase: 'b' })
  assert.equal(events[0].builtin, 'hunt')
  assert.equal(events[0].check.by, 'staff')
  assert.equal(events[0].from, '村里')
  assert.equal(after.ap, sim.ap - 1)
  assert.equal(bountyNow(after, book), null)
})

test('a 切磋: once a day each, with whoever is there and up to it', () => {
  const book = bookOf()
  const sim = boardOf(book)
  assert.equal(sparBars(sim, book, '江离'), '')
  assert.equal(sparBars(sim, book, '阿福'), 'foe', 'not one the rules know how to fight')
  assert.equal(sparBars(sim, book, '帮众'), 'away')
  assert.equal(sparBars({ ...sim, ap: 0 }, book, '江离'), 'ap')
  const op = { op: 'bout', kind: 'spar', who: '江离' }
  // The rules give 江离 no level here: one of the first season, a little above (plans/65 foeLevelOf: 2 + 2).
  assert.deepEqual(boutGate(sim, book, op), { kind: 'battle', foes: [{ name: '江离', count: 1, tier: 'elite', power: '稍强', peer: 4 }], opening: { first: true, life: 0.85 }, spar: true, alone: true })
  const { sim: after, events } = applySimOps(sim, book, [op], { seedBase: 'b', battle: { over: 'lost', spar: 'first', foes: '江离', rounds: 4 } })
  assert.equal(events[0].ok, false)
  assert.ok(after.cast.江离.bond > sim.cast.江离.bond, 'losing to a friend is no loss')
  assert.equal(sparBars(after, book, '江离'), 'done')
  assert.equal(applySimOps(after, book, [op], { seedBase: 'b' }).dropped.length, 1)
  // The first win over them is worth more to them (tune.js fight.sparFirstWin), once.
  const win = (from, day) => applySimOps({ ...from, day }, book, [op], { seedBase: 'b', battle: { over: 'won', spar: 'first', foes: '江离', rounds: 4 } }).sim
  const first = win(sim, sim.day), again = win(first, sim.day + 1)
  assert.deepEqual(first.sparWon, ['江离'])
  assert.ok(first.cast.江离.bond - sim.cast.江离.bond > after.cast.江离.bond - sim.cast.江离.bond, 'the first win more than a loss')
  assert.ok(again.cast.江离.bond - first.cast.江离.bond < first.cast.江离.bond - sim.cast.江离.bond, 'the second, no more than a bout')
})

test('an option fought in person goes by the fight; left to the story, by a roll; and the fight is of that option alone', () => {
  const book = bookOf()
  const sim = boardOf(book, { day: 2, pending: { id: 'row', day: 2 } })
  const op = { op: 'bout', kind: 'event', eventId: 'row', option: 1 }
  assert.equal(boutGate(sim, book, { ...op, option: 0 }), null)
  // At a level of their own (plans/65): the first season's, four below for 远弱, never under 1.
  assert.deepEqual(boutGate(sim, book, op).foes, [{ name: '醉汉', count: 2, tier: 'minion', power: '远弱', peer: 1 }])
  const by = over => applySimOps(sim, book, [op], { seedBase: 'b', battle: { over, foes: '醉汉 ×2', rounds: 3 } }).events[0]
  assert.deepEqual([by('won').ok, by('won').told, by('won').fought, by('won').check], [true, '两个都坐下了。', { over: 'won', foes: '醉汉 ×2', rounds: 3 }, undefined])
  assert.deepEqual([by('lost').ok, by('lost').told, by('fled').ok], [false, '你先坐下了。', false])
  assert.equal(by('story').check.by, 'player')
  assert.equal(applySimOps(sim, book, [{ ...op, option: 0 }], { seedBase: 'b', battle: { over: 'won' } }).dropped.length, 1)
})

const textOf = content => (typeof content === 'string' ? content : content.map(part => part.text ?? '').join(''))

async function startRow(t, rules = GAME) {
  const root = await mkdtemp(path.join(tmpdir(), 'tavern-sim-bouts-'))
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 3 }))
  const store = createStore(root)
  await store.init()
  const requests = []
  const server = createServer(async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    requests.push(JSON.parse(body))
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: '天又晴了。' }, finish_reason: 'stop' }] })}\n\n`)
    res.end('data: [DONE]\n\n')
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  const provider = normalizeProvider({ name: 'Fake', api: 'openai-completions', baseURL: `http://127.0.0.1:${server.address().port}/v1`, apiKey: 'sk-test', models: [{ id: 'm1' }] })
  await store.saveProviders([provider])
  await store.saveSettings({ model: `${provider.id}/m1`, subscription: 'off' })
  const card = normalizeCard({ spec: 'chara_card_v2', data: { name: '客栈', description: '古道上的客栈。', first_mes: '雪停了。' } })
  await store.saveCard(card)
  const simbooks = createSimbooks(store)
  const rulebooks = createRulebooks(store)
  await simbooks.change(card.id, RAW)
  await rulebooks.change(card.id, rules)
  const engine = createEngine(store, { proxy: null }, null, { simbooks, rulebooks })
  const chat = await createChat(store, card.id)
  const run = async options => {
    const { nodeId } = await engine.runTurn(chat.id, options, () => {})
    return (await store.getChat(chat.id)).nodes[nodeId]
  }
  const start = activePath(await store.getChat(chat.id)).at(-1)
  const day = await run({ parentId: start.id, input: '', sim: { ops: [{ op: 'open_day' }] } })
  assert.equal(day.sim.pending?.id, 'row')

  /** As the page does it: the board's own fight, set up from the same story and played. */
  const fight = async (tip, op, wanted, tame = '') => {
    const game = await rulebooks.read(card.id)
    const book = resolveSimBook(await simbooks.read(card.id), await store.getCard(card.id), tip.state, { gameBook: game })
    const gate = boutGate(simStateOf(book, tip.sim, tip.state, { seedBase: chat.id }), book, op)
    const path = activePath(await store.getChat(chat.id))
    const sheet = sheetOf(game, tip.game, tip.state)
    const inn = tame ? simInn(chat, tip, { simBook: book, card, path, gameBook: game, sheet }) : null
    const setup = encounterSetup(sheet, game, gate, chat.id, `${tip.id}:${boutSpot(op)}`, { inn, day: gate.spar ? sparDayOf(path) : null })
    for (let attempt = 0; attempt < 40; attempt++) {
      const played = playedOut({ ...setup, ...(attempt ? { seed: `${setup.seed}:${attempt}` } : {}) })
      if (wanted && played.over !== wanted) continue
      if (!tame) return { ...played, attempt }
      const report = { ...played, attempt, tame, house: true }
      if (fightResult(setup, report).battle.tame?.ok) return report
    }
    throw new Error('never so')
  }
  const row = { op: 'bout', kind: 'event', eventId: 'row', option: 1 }
  return { store, chat, requests, run, fight, day, row }
}

test('fought on the board: a real seat leads to one hire, including after regeneration', async t => {
  // The fight and the taming roll use both the chat and the parent IDs.
  let serial = 0
  const ids = t.mock.method(crypto, 'randomUUID', () => (++serial).toString(16).padStart(16, '0') + '0000000000000000')
  syncBuiltinESMExports()
  t.after(() => { ids.mock.restore(); syncBuiltinESMExports() })
  const { store, chat, day, row, fight, run } = await startRow(t, { ...GAME, tame: true })
  const battle = await fight(day, row, 'won', '醉汉')
  const reply = await run({ parentId: day.id, game: { settle: true, battle }, sim: { ops: [row] } })
  const sent = (await store.getChat(chat.id)).nodes[reply.parent]
  assert.equal(sent.battle.tame.housed, '醉汉')
  assert.ok(reply.sim.staff['醉汉'])
  assert.equal(Object.keys(reply.sim.staff).length, Object.keys(day.sim.staff).length + 1)
  const again = await run({ userNodeId: sent.id })
  assert.deepEqual(again.sim, reply.sim)
  assert.deepEqual(again.game, reply.game)
})

test('through the engine: fought on the board, told in one turn, the same however often it is written; a stale one is refused', async t => {
  const { store, chat, requests, run, fight, day, row } = await startRow(t)
  const report = await fight(day, row, 'won')
  const told = await run({ parentId: day.id, game: { settle: true, battle: report }, sim: { ops: [row] } })
  assert.equal(told.sim.pending, null)
  assert.deepEqual([told.sim.eventResult.ok, told.sim.eventResult.fought.over], [true, 'won'])
  assert.equal(told.sim.day, day.sim.day, 'no day goes by')
  const sent = textOf(requests.at(-1).messages.at(-1).content)
  assert.match(sent, /事件「两桌人站了起来」：掌柜选了「我来」，掌柜亲自动的手，对手是醉汉 ×2，打赢了；结果：/)
  assert.match(sent, /两个都坐下了。/)
  assert.deepEqual((await run({ userNodeId: told.parent })).sim, told.sim)
  const tip = activePath(await store.getChat(chat.id)).at(-1)
  await assert.rejects(run({ parentId: tip.id, game: { settle: true, battle: report }, sim: { ops: [row] } }), /盘面上这件事已经变了/)

  const bout = { op: 'bout', kind: 'spar', who: '江离' }
  const before = tip.game?.life
  const sparred = await run({ parentId: tip.id, game: { settle: true, battle: await fight(tip, bout) }, sim: { ops: [bout] } })
  assert.equal(sparred.sim.eventResult.builtin, 'spar')
  assert.equal(sparred.game.life, before, 'nothing of a bout between friends stays')
  assert.match(textOf(requests.at(-1).messages.at(-1).content), /掌柜和江离切磋了一场，点到为止/)
})

test('a 切磋 is with them as they are: by their own level, the player going first only against one stronger', () => {
  const game = cleanRulebook({ level: 'full', attributes: { body: 16, grace: 14 }, foes: GAME.foes, companions: { 江离: { level: 6, attributes: { body: 14 }, skills: {} } } })
  const book = bookOf(game)
  assert.equal(book.helperLevels.江离, 6)
  const gate = boutGate(boardOf(book), book, { op: 'bout', kind: 'spar', who: '江离' })
  assert.equal(gate.foes[0].peer, 6)
  const shown = level => {
    const setup = encounterSetup({ ...sheetOf(game, null, {}), level }, game, gate, 'c', 'n', { day: 1 })
    return { level: foeSheets(setup)[0].level, first: Boolean(setup.opening) }
  }
  assert.deepEqual(shown(3), { level: 6, first: true }, 'stronger than the player: shown at their level, and they give the first blow')
  assert.deepEqual(shown(9), { level: 6, first: false }, 'weaker: shown at their level, no blow given')
})

test('closing keeps the event and the hunt under their own ids', () => {
  const book = bookOf()
  const sim = boardOf(book, { day: 4, bounty: { id: 'carts', until: 6 }, pending: { id: 'row' } })
  const ops = [{ op: 'choose', eventId: 'row', option: 0 }, { op: 'hunt', who: '江离' }, { op: 'open_day' }]
  const got = applySimOps(sim, book, ops, { seedBase: 'b' })
  assert.deepEqual(got.events.map(one => one.id), ['row', 'hunt-carts'])
  assert.deepEqual(got.sim.lastReport.events, got.events)
})

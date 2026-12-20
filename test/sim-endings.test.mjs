// 结局 (docs/2026-12-15_模拟经营重设计 第 6.3、6.4 节, web/shared/sim/endings.js, server/sim-endings.mjs): a game of so
// many days, its 考核 by season, the debt and the wages, which ending it comes to and when, the two who have said it, going
// on after, and the 图鉴 kept beside the card. A card that writes no endings has none of it.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { normalizeCard } from '../server/cards.mjs'
import { activePath, createChat } from '../server/chats.mjs'
import { createEngine } from '../server/engine.mjs'
import { createRulebooks } from '../server/game.mjs'
import { normalizeProvider } from '../server/providers.mjs'
import { noteSimEndings, readSimEndings } from '../server/sim-endings.mjs'
import { createSimbooks, simTurn, simPrompt } from '../server/sim.mjs'
import { createStore } from '../server/store.mjs'
import { cleanSimBook } from '../web/shared/sim/archetypes.js'
import { atEnding, cleanEndings, endingFits, judgeEnding, payWages, seasonGoalOf, wagesOf } from '../web/shared/sim/endings.js'
import { applySimOps, currentGoalOf, eventMoneyBase, resolveSimBook, simStateOf, simulateEconomy } from '../web/shared/sim/engine.js'
import { availableHearts, drawSimEvent } from '../web/shared/sim/events.js'
import { takeOn } from '../web/shared/sim/staff.js'

const RAW = {
  level: 'on', archetype: 'estate', words: { venue: '客栈', money: '两' }, moneyScale: 0.1, startFunds: 300,
  goals: { everyDays: 7, label: '利钱', seasons: [400, 800, 1600, 3000] },
  length: 56,
  debt: { name: '赎回客栈', to: '当铺', total: 5000, due: 49 },
  cast: [{ name: '苏绾', initialBond: 10 }],
  recruits: [{ name: '小满', star: 1 }, { name: '钱老', star: 3 }],
  factions: [{ id: 'a', name: '镖局', members: ['秦三娘'] }, { id: 'b', name: '官府', members: ['裴昭'] }],
  events: ['夜雨留客。'],
  endings: [
    { id: 'great', name: '天下第一', priority: 20, when: { debt: 'paid', fame: 3, sides: { tier: '友善', count: 2 } }, text: '人人都知道这家店。', epilogue: '写最热闹的一晚。' },
    { id: 'kept', name: '店还是你的', priority: 5, when: { debt: 'paid' }, text: '当票烧了。' },
    { id: 'lost', name: '客栈易主', kind: 'bad', when: { debt: 'owed', minDay: 49 }, text: '招牌摘了下来。' },
    { id: 'shut', name: '封门', kind: 'bad', when: { missed: 3 } },
    { id: 'secret', name: '两界', kind: 'hidden', when: { flags: ['门'] } },
    { id: 'pair', name: '半枚铜钱', kind: 'bond', who: '苏绾', when: { bond: { 苏绾: 80 } }, text: '对上了。' },
  ],
}
const BOOK = resolveSimBook(RAW)
const at = (day, more = {}) => ({ ...simStateOf(BOOK, null, null, { seedBase: 'n' }), day, ...more })
const close = (sim, book = BOOK) => applySimOps(sim, book, [{ op: 'open_day' }], { seedBase: 'n' }).sim

test('endings as a card writes them: kinds, what each asks for, a bad one judged early; what could never be, or would end it at once, left out', () => {
  assert.deepEqual(cleanSimBook(cleanSimBook(RAW)), cleanSimBook(RAW), 'cleaned twice is cleaned once')
  assert.deepEqual(BOOK.endings.map(ending => [ending.id, ending.kind, Boolean(ending.early)]), [['great', 'venue', false], ['kept', 'venue', false], ['lost', 'bad', true], ['shut', 'bad', true], ['secret', 'hidden', false], ['pair', 'bond', false]])
  assert.deepEqual(cleanEndings([{ name: '没人', kind: 'bond' }, { name: '一开门就完', kind: 'bad' }, { id: 'x', name: '甲' }, { id: 'x', name: '乙' }, { name: '' }]).map(ending => ending.name), ['甲'])
  // A card with none: no length, no debt, its 考核 as they were.
  const plain = cleanSimBook({ ...RAW, endings: [] })
  assert.equal('length' in plain || 'debt' in plain || 'seasons' in plain.goals, false)
  assert.equal(currentGoalOf(plain, 15).target, Math.round(plain.goals.baseTarget * plain.goals.growth ** 2))
  assert.equal(close({ ...simStateOf(plain, null, null), day: 56 }, plain).ending, undefined)
  assert.equal(currentGoalOf(plain, 15).paid, undefined)
})

test('考核 by season: a small one each week, a big one at the season’s end, and past the last day as the last season’s', () => {
  const goals = [1, 7, 8, 14, 15, 28, 29, 56, 57, 70].map(day => { const goal = seasonGoalOf(BOOK, day); return [goal.dueDay, goal.target, goal.big] })
  assert.deepEqual(goals, [[7, 180, false], [7, 180, false], [14, 400, true], [14, 400, true], [21, 360, false], [28, 800, true], [35, 720, false], [56, 3000, true], [63, 1350, false], [70, 3000, true]])
  assert.deepEqual([1, 8, 14, 15, 56].map(day => seasonGoalOf(BOOK, day).stage), [1, 2, 2, 3, 8])
  assert.equal(eventMoneyBase(BOOK, 10), eventMoneyBase(BOOK, 3), 'what an event is worth does not jump on the big one’s days')
  // Met, so much of it is paid; three missed running are three, and one met starts the count again.
  const rich = close(at(14, { funds: 5000, guests: [] }))
  assert.equal(rich.lastReport.goalResult.fee, 320)
  assert.equal(rich.goalMissed, 0)
  const poor = close(at(7, { funds: 0, goalMissed: 1 }))
  assert.equal(poor.goalMissed, 2)
  // Stretches that do not fit the season go with its last.
  const tens = cleanSimBook({ ...RAW, goals: { ...RAW.goals, everyDays: 10 } })
  assert.deepEqual([5, 12, 14, 15].map(day => seasonGoalOf(tens, day).dueDay), [14, 14, 14, 28])
})

test('the debt: paid down a tenth at a time or all at once, never more than there is; wages: paid by star, and what it costs to go without', () => {
  const sim = at(5, { funds: 1200 })
  assert.equal(sim.debt, 5000)
  const paid = applySimOps(sim, BOOK, [{ op: 'repay', count: 2 }, { op: 'repay', count: 1 }], { seedBase: 'n' })
  assert.deepEqual([paid.sim.debt, paid.sim.funds, paid.dropped.length], [4000, 200, 1])
  assert.match(paid.notes[0], /还了当铺 100 两，还欠 400 两/)
  const cleared = applySimOps({ ...paid.sim, funds: 9000 }, BOOK, [{ op: 'repay', count: 10 }], { seedBase: 'n' }).sim
  assert.deepEqual([cleared.debt, cleared.funds], [0, 5000])
  // A partner of the card's draws none.
  assert.equal(wagesOf(sim, BOOK, 1000), 0)
  takeOn(sim, BOOK, '小满', 'draw')
  takeOn(sim, BOOK, '钱老', 'draw')
  assert.equal(wagesOf(sim, BOOK, 1000), 23)
  assert.deepEqual(payWages({ ...sim, funds: 100 }, BOOK, 1000), { wages: 23, paid: 23 })
  const broke = { ...structuredClone(sim), funds: 10, bonds: {} }
  broke.cast.钱老.bond = 30
  assert.deepEqual(payWages(broke, BOOK, 1000), { wages: 23, paid: 10 })
  assert.equal(broke.cast.钱老.bond, 28)
  payWages(broke, BOOK, 1000)
  assert.equal(payWages(broke, BOOK, 1000).left, '小满', 'on the third day running the one least held goes')
  assert.deepEqual(Object.keys(broke.staff).sort(), ['苏绾', '钱老'].sort())
  assert.equal(payWages({ ...broke, funds: 100 }, BOOK, 1000).left, undefined)
})

test('which ending: on the last day the first of those that fit, the plain one for none; a bad one the day it comes about', () => {
  const day = (n, more) => judgeEnding(at(n, more), BOOK)
  assert.equal(day(55, { debt: 0 }), null)
  assert.equal(day(56, { debt: 0 }).id, 'kept')
  assert.equal(day(56, { debt: 0, fameLevel: 4, rep: { a: 25, b: 30 } }).id, 'great')
  assert.equal(day(56, { debt: 0, fameLevel: 4, rep: { a: 25, b: 10 } }).id, 'kept')
  assert.equal(day(56, { debt: 0, flags: ['门'] }).id, 'secret')
  assert.equal(day(48, {}), null)
  assert.equal(day(49, {}).id, 'lost')
  assert.equal(day(20, { goalMissed: 3 }).id, 'shut')
  const bare = cleanSimBook({ ...RAW, debt: null, endings: [RAW.endings[4]] })
  assert.equal(judgeEnding({ ...at(56), debt: undefined }, bare).id, 'plain')
  assert.equal(day(56, { debt: 0, endless: true }), null)
  // Its other conditions.
  const ask = (when, more) => endingFits(at(10, more), BOOK, cleanEndings([{ name: 'x', when }])[0].when)
  assert.equal(ask({ money: 50 }, { funds: 500 }), true, 'in the card’s own money')
  assert.equal(ask({ money: 50.1 }, { funds: 500 }), false)
  assert.equal(ask({ noneBelow: '敌视' }, { rep: { a: -40, b: 0 } }), false)
  assert.equal(ask({ noneBelow: '敌视' }, { rep: { a: -20, b: 0 } }), true)
  assert.equal(ask({ staff: ['小满'] }), false)
  assert.equal(ask({ rep: { 没有这家: '>=友善' } }), false)
  // Called for by an event: at closing, whatever the day.
  const called = cleanSimBook({ ...RAW, events: [{ id: 'fire', title: '起火', options: [{ label: '由它烧', win: [{ id: 'ending', ending: 'kept' }] }, { label: '救火', win: [] }] }] })
  const burning = applySimOps({ ...at(6), pending: { id: 'fire', day: 6 } }, called, [{ op: 'choose', eventId: 'fire', option: 0 }, { op: 'open_day' }], { seedBase: 'n' }).sim
  assert.equal(burning.ending.id, 'kept')
  assert.equal(burning.askedEnding, undefined)
})

test('at an ending the board is still until the player goes on; after that there are no more', () => {
  const over = close(at(56, { debt: 0, funds: 9000 }))
  assert.equal(over.ending.id, 'kept')
  assert.equal(over.lastReport.ending, 'kept')
  assert.equal(over.pending, null)
  assert.ok(atEnding(over))
  assert.equal(applySimOps(over, BOOK, [{ op: 'open_day' }, { op: 'talk_cast', who: '苏绾' }]).dropped.length, 2)
  const on = applySimOps(over, BOOK, [{ op: 'continue' }, { op: 'talk_cast', who: '苏绾' }], { seedBase: 'n' })
  assert.equal(on.dropped.length, 0)
  assert.equal(atEnding(on.sim), false)
  assert.equal(close({ ...on.sim, day: 80, goalMissed: 5 }).lastReport.ending, undefined)
  assert.equal(applySimOps(at(3), BOOK, [{ op: 'continue' }]).dropped.length, 1)
})

test('表明心意: once what their ending asks for is there, the two may say it; said, it goes with the house’s ending, but not with the house lost', () => {
  const fond = { cast: { 苏绾: { bond: 85, energy: 3, inspired: false } } }
  const ready = at(30, { ...fond, flags: [] })
  assert.notEqual(drawSimEvent(at(30), BOOK, { seedBase: 'n' }).event?.builtin, 'heart')
  assert.notEqual(drawSimEvent(ready, BOOK, { seedBase: 'n' }).event?.builtin, 'heart')
  const [event] = availableHearts(ready, BOOK)
  const said = applySimOps(ready, BOOK, [{ op: 'confess', eventId: event.id }], { seedBase: 'n' })
  assert.equal(said.sim.heart, 'pair')
  assert.deepEqual(said.events[0].effects, [{ id: 'heart', who: '苏绾' }])
  assert.notEqual(drawSimEvent({ ...said.sim, day: 50 }, BOOK, { seedBase: 'n' }).event?.builtin, 'heart')
  assert.deepEqual(judgeEnding({ ...said.sim, day: 56, debt: 0 }, BOOK).bond, { id: 'pair', name: '半枚铜钱', who: '苏绾' })
  assert.equal(judgeEnding({ ...said.sim, day: 49 }, BOOK).bond, undefined)
  assert.equal(judgeEnding({ ...said.sim, day: 56, debt: 0, cast: { 苏绾: { bond: 40 } } }, BOOK).bond, undefined, 'it must still hold')
  // A card cannot have an event of its own say it for them.
  assert.equal(cleanSimBook({ ...RAW, events: [{ title: 'x', options: [{ label: 'a', win: [{ id: 'heart', ending: 'pair' }] }, { label: 'b' }] }] }).events[0].options[0].win.length, 0)
})

test('the 考核 set by a run of the whole game: each season no less than the last, a card’s own left alone, and quick', () => {
  const { seasons, ...goals } = RAW.goals
  const began = performance.now()
  const set = simulateEconomy({ ...RAW, goals }, { days: 30, calibrate: true }).book.goals.seasons
  assert.ok(performance.now() - began < 5000)
  assert.equal(set.length, 4)
  assert.ok(set.every((value, i) => value > 100 && (!i || value >= set[i - 1])), set.join())
  assert.deepEqual(simulateEconomy(RAW, { days: 30, calibrate: true }).book.goals.seasons, seasons)
})

test('the 图鉴 keeps the first time of each, two at once too', async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'tavern-sim-seen-'))
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 3 }))
  const store = createStore(root)
  await store.init()
  const card = normalizeCard({ spec: 'chara_card_v2', data: { name: '客栈', first_mes: '。' } })
  await store.saveCard(card)
  assert.deepEqual(await readSimEndings(store, card.id), {})
  const [one, two] = await Promise.all([noteSimEndings(store, card.id, [{ id: 'kept', name: '甲', kind: 'venue' }]), noteSimEndings(store, card.id, [{ id: 'kept', name: '乙', kind: 'venue' }, { id: 'pair', name: '丙', kind: 'bond' }])])
  assert.deepEqual([one, two], [['kept'], ['pair']])
  assert.equal((await readSimEndings(store, card.id)).kept.name, '甲')
  assert.deepEqual(await readSimEndings(store, '../x'), {})
})

// ─── through the engine ───────────────────────────────────────────────────

const textOf = content => (typeof content === 'string' ? content : content.map(part => part.text ?? '').join(''))

test('through the engine: the last day’s closing asks the model for the last chapter, once; the 图鉴 has it; the story can go on', async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'tavern-sim-endings-'))
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 3 }))
  const store = createStore(root)
  await store.init()
  const requests = []
  const server = createServer(async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    requests.push(JSON.parse(body))
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: '灯灭了。' }, finish_reason: 'stop' }] })}\n\n`)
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
  await simbooks.change(card.id, RAW)
  const engine = createEngine(store, { proxy: null }, null, { simbooks, rulebooks: createRulebooks(store) })
  const chat = await createChat(store, card.id)
  const run = async options => {
    const { nodeId } = await engine.runTurn(chat.id, options, () => {})
    return (await store.getChat(chat.id)).nodes[nodeId]
  }
  const tip = async () => activePath(await store.getChat(chat.id)).at(-1)
  const first = await run({ parentId: (await tip()).id, input: '你好' })
  // The story taken to its last day.
  await store.withChat(chat.id, async () => {
    const now = await store.getChat(chat.id)
    Object.assign(now.nodes[first.id].sim, { day: 56, debt: 0, funds: 4000, heart: 'pair', cast: { 苏绾: { bond: 90, energy: 3, inspired: false } } })
    await store.saveChat(now)
  })
  const last = await run({ parentId: first.id, input: '', sim: { ops: [{ op: 'open_day' }] } })
  assert.deepEqual([last.sim.ending.id, last.sim.ending.bond.id, last.sim.ending.first], ['kept', 'pair', true])
  const told = textOf(requests.at(-1).messages.at(-1).content)
  assert.match(told, /<经营结局>\n这一局到了结局：「店还是你的」/)
  assert.match(told, /同时是和苏绾的结局：「半枚铜钱」。对上了。/)
  assert.match(told, /赎回客栈的钱还清了/)
  assert.doesNotMatch(told, /今日焦点事件/)
  const seen = JSON.parse(await readFile(path.join(store.dirs.cards, card.id, 'sim-endings.json'), 'utf8'))
  assert.deepEqual(Object.keys(seen).sort(), ['kept', 'pair'])
  // Written again, it is the same ending, no longer the first time.
  const again = await run({ userNodeId: last.parent })
  assert.equal(again.sim.ending.id, 'kept')
  assert.equal(again.sim.ending.first, undefined)
  const on = await run({ parentId: again.id, input: '', sim: { ops: [{ op: 'continue' }] } })
  assert.equal(on.sim.endless, true)
  assert.match(textOf(requests.at(-1).messages.at(-1).content), /上一局已经有了结局，掌柜决定接着把店开下去/)
  const after = await run({ parentId: on.id, input: '', sim: { ops: [{ op: 'open_day' }] } })
  assert.equal(after.sim.day, 58)
  assert.doesNotMatch(textOf(requests.at(-1).messages.at(-1).content), /<经营结局>/)
})

test('多人情缘：选人、撤回、锁定与结局用同一位，未达成或不在场的人不能替换', () => {
  const names = ['苏绾', '江离', '裴昭', '秦三娘', '白缨', '沈惊鸿']
  const book = resolveSimBook({ ...RAW, cast: names.map(name => ({ name })), endings: [
    ...RAW.endings,
    ...names.slice(1).map((who, i) => ({ id: 'pair' + i, name: who, kind: 'bond', who, when: { bond: { [who]: 80 }, minDay: 24, flags: ['心事'] } })),
  ] })
  const base = { ...simStateOf(book, null, null), day: 30, flags: ['心事'], cast: Object.fromEntries(names.map(name => [name, { bond: 100, energy: 3 }])) }
  // A confession already pending in a save from before the manual entry.
  const [event] = availableHearts(base, book)
  assert.equal(event.who, '苏绾')
  base.pending = { id: event.id, day: base.day }
  const pick = { op: 'choose', eventId: 'heart-pair4', option: 0 }
  const parent = { id: 'r1', role: 'assistant', state: {}, sim: base }
  const turn = ops => simTurn({ id: 'chat' }, parent, '', { ops }, { simBook: book, path: [parent] })
  assert.match(simPrompt(turn([])), /向谁表明心意/)
  assert.equal(turn([pick]).after.heart, 'pair4')
  const preview = applySimOps(base, book, [pick], { reveal: false }).sim
  assert.equal(preview.pending.id, pick.eventId)
  assert.equal(preview.heart, 'pair4')
  assert.equal(base.heart, undefined)
  assert.equal(base.pending.id, event.id)
  assert.equal(applySimOps(base, book, [{ ...pick, option: 1 }]).sim.heart, undefined)
  const said = applySimOps(base, book, [pick, { ...pick, eventId: event.id }])
  assert.equal(said.events[0].about, '沈惊鸿')
  assert.equal(said.sim.heart, 'pair4')
  assert.equal(said.dropped.length, 1)
  assert.equal(judgeEnding({ ...said.sim, day: 56, debt: 0 }, book).bond.who, '沈惊鸿')
  for (const change of [{ day: 23 }, { flags: [] }, { heart: 'pair' }, { cast: { 苏绾: base.cast.苏绾 } }, { eventLog: { [pick.eventId]: { last: 29, count: 1 } } }, { pending: { id: 'unrelated' } }]) {
    assert.equal(applySimOps({ ...base, ...change }, book, [pick]).dropped.length, 1, JSON.stringify(change))
  }
})

test('主动表白不占当日事件，普通打烊不弹窗，最后一日可选未到店的人或独自收尾', () => {
  const book = resolveSimBook({ ...RAW, events: [{ id: 'story', title: '灯火', when: { day: 30 }, options: [{label:'甲'}, {label:'乙'}] }], endings: [
    ...RAW.endings, { id: 'second', name: '同去', kind: 'bond', who: '秦三娘', when: { flags: ['心事'], bond: { 秦三娘: 80 } } },
  ] })
  const sim = { ...at(30), guests: [], debt: 0, cast: { 苏绾: { bond: 100, energy: 3 } }, bonds: { 秦三娘: 100 }, flags: ['心事'], pending: {id:'story', day:30} }
  const pick = { op: 'confess', eventId: 'heart-pair' }
  const final = { op: 'open_day', heartId: 'heart-second' }
  const run = (base, ops, reveal = true) => applySimOps(base, book, ops, {reveal})
  assert.deepEqual(availableHearts(sim, book).map(event => event.who), ['苏绾'])
  assert.equal(run(sim, [final], false).finalists, undefined)
  assert.equal(run(sim, [final]).sim.heart, undefined)
  const preview = run(sim, [pick], false)
  assert.equal(preview.sim.heart, 'pair')
  assert.equal(sim.heart, undefined)
  assert.equal(preview.sim.pending.id, 'story')
  const said = run(sim, [pick, pick, {op:'choose',eventId:'story',option:0}])
  assert.equal(said.dropped.length, 1)
  assert.deepEqual(said.events.map(e=>e.id), ['heart-pair','story'])
  const last = { ...sim, day:56, pending:null }
  const end = [{op:'open_day'}]
  assert.deepEqual(run(last,end,false).finalists.map(e=>e.who), ['苏绾','秦三娘'])
  assert.equal(run(last,end).sim.ending.bond, undefined)
  assert.equal(run(last,[final]).sim.ending.bond.who,'秦三娘')
  assert.equal(run({...last, flags:[]},[final]).sim.ending.bond,undefined)
  assert.equal(run({...last,heart:'pair'},[final]).sim.ending.bond.who,'苏绾')
  assert.equal(run({...last,heart:'pair'},end,false).finalists,undefined)
  assert.equal(run({...last,debt:5000},end,false).finalists,undefined)
  assert.equal(run({...last,endless:true},end,false).finalists,undefined)
})

test('最后一天未揭晓的事件使好感达标，打烊前仍能邀请并按选择结缘', () => {
  const book = resolveSimBook({ ...RAW, events: [{
    id: 'thanks', title: '灯下', options: [
      { label: '道谢', win: [{ id: 'bond', who: '苏绾', size: 'medium' }] },
      { label: '冷落', win: [{ id: 'bond', who: '苏绾', size: 'medium', minus: true }] },
    ],
  }] })
  const base = at(56, { debt: 0, guests: [], cast: { 苏绾: { bond: 75, energy: 3 } }, pending: { id: 'thanks', day: 56 } })
  const parent = { id: 'r1', role: 'assistant', state: {}, sim: base }
  const ops = [{ op: 'choose', eventId: 'thanks', option: 0 }, { op: 'open_day' }]
  const turn = () => simTurn({ id: 'chat' }, parent, '', { ops }, { simBook: book, path: [parent] }).after
  const preview = () => applySimOps(base, book, ops, { seedBase: 'chat', reveal: false })
  assert.equal(turn().cast.苏绾.bond, 80)
  assert.equal(turn().ending.bond, undefined)
  const local = preview()
  assert.equal(local.sim.cast.苏绾.bond, 75)
  assert.deepEqual(local.events, [])
  assert.deepEqual(local.finalists?.map(e => e.who), ['苏绾'])
  ops[1].heartId = local.finalists[0].id
  assert.equal(preview().finalists[0].id, ops[1].heartId)
  assert.equal(turn().ending.bond.who, '苏绾')
  base.cast.苏绾.bond = 80
  ops[0].option = 1
  assert.equal(turn().cast.苏绾.bond, 75)
  assert.equal(preview().finalists, undefined)
  assert.equal(turn().ending.bond, undefined)
})

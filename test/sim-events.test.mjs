// 事件抉择 (docs/2026-12-15_模拟经营重设计 第 4 节, web/shared/sim/events.js): an event is drawn when the day closes and
// waits on the board; the player chooses; the rules pay, roll and settle; the model is told it up to the choice, then
// what came of it. The page's preview never rolls. The same chat and day come to the same.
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
import { createSimbooks, simPrompt, simTurn } from '../server/sim.mjs'
import { applyWrites } from '../server/state.mjs'
import { createStore } from '../server/store.mjs'
import { cleanSimBook } from '../web/shared/sim/archetypes.js'
import { applySimOps, eventMoneyBase, simStateOf, simStateWrites } from '../web/shared/sim/engine.js'
import { RISK_BUDGET, chanceFor, cleanSimEvents, drawSimEvent, pendingEventOf, sendable } from '../web/shared/sim/events.js'

const DRUNK = {
  id: 'drunk',
  title: '醉客拔剑',
  text: '一个喝多了的剑客把剑拍在桌上，说谁也别想走。',
  when: { day: 2 },
  options: [
    { label: '好言相劝，端碗醒酒汤', win: [{ id: 'fame', size: 'small' }] },
    { label: '派人请他出去', risk: 'risky', check: { stat: 'arms', by: 'staff', dc: 'normal' }, win: [{ id: 'fame', size: 'medium' }], lose: [{ id: 'rest', size: 'small' }] },
    {
      label: '亲自出手',
      risk: 'gamble',
      cost: { money: 'small' },
      check: { stat: 'arms', by: 'player', dc: 'hard' },
      win: [{ id: 'money', size: 'large' }, { id: 'flag', name: '镇住醉客' }, { id: 'next', event: 'thanks', days: 2 }],
      lose: [{ id: 'damage', size: 'medium', slot: 'pavilion-1' }],
    },
  ],
  ignore: [{ id: 'fame', size: 'small', minus: true }],
}
const THANKS = { id: 'thanks', title: '登门道谢', when: { flags: ['镇住醉客'] }, options: [{ label: '收下', win: [{ id: 'item', name: '谢礼', size: 'small' }] }, { label: '推辞', win: [{ id: 'fame', size: 'small' }] }] }
const RAW = { level: 'on', archetype: 'estate', cast: [{ name: '苏绾', stats: { arms: 16 } }], keeper: { arms: 12 }, events: ['夜雨留客。', DRUNK, THANKS] }
const BOOK = cleanSimBook(RAW)
const CARD = { id: 'card-e', name: '临川楼记', media: { roster: [{ name: '苏绾' }] } }

/** A board on day 2 with the drunk swordsman waiting (day 1 closed). */
function onDayTwo(seedBase = 'chat-e', book = BOOK) {
  const start = simStateOf(book, null, null, { seedBase })
  return applySimOps(start, book, [{ op: 'open_day' }], { seedBase }).sim
}

test('a book’s events: lines are 氛围事件, objects events with options, each held to what its risk may promise', () => {
  assert.deepEqual(BOOK.moods, ['夜雨留客。'])
  assert.deepEqual(BOOK.events.map(event => event.id), ['drunk', 'thanks'])
  // A book with neither keeps its archetype's 氛围事件; with events of its own, only its own.
  assert.ok(cleanSimBook({ level: 'on' }).moods.length > 0)
  assert.equal(cleanSimBook({ level: 'on' }).events.length, 0)
  assert.deepEqual(cleanSimBook({ level: 'on', events: [DRUNK] }).moods, [])
  // Cleaned twice is cleaned once: a saved book reads back as it was.
  assert.deepEqual(cleanSimBook(BOOK), BOOK)
  // Too much good for its risk is cut down; a failure that costs too little is made to.
  const { events } = cleanSimEvents([{
    id: 'greedy', title: '贪',
    options: [
      { label: '稳', win: [{ id: 'money', size: 'large' }, { id: 'fame', size: 'large' }] },
      { label: '赌', risk: 'gamble', check: { stat: 'wits' }, win: [{ id: 'money', size: 'large' }], lose: [] },
    ],
  }])
  const [safe, gamble] = events[0].options
  const points = list => list.reduce((sum, effect) => sum + ({ small: 1, medium: 2, large: 3 }[effect.size] ?? 0), 0)
  assert.ok(points(safe.win) <= RISK_BUDGET.safe.good)
  assert.ok(points(gamble.lose.filter(effect => effect.minus)) >= RISK_BUDGET.gamble.bad)
  // What cannot be played goes: one choice only, no title, a chain to an event that is not there.
  const { events: kept } = cleanSimEvents([
    { title: '只有一条路', options: [{ label: '走' }] },
    { options: [{ label: '甲' }, { label: '乙' }] },
    { id: 'lost', title: '断链', options: [{ label: '甲', win: [{ id: 'next', event: 'nowhere' }] }, { label: '乙' }] },
  ])
  assert.deepEqual(kept.map(event => event.id), ['lost'])
  assert.deepEqual(kept[0].options[0].win, [])
})

test('drawing: a day written for, a chain set for later, cooldowns, and the same draw for the same chat and day', () => {
  const day2 = onDayTwo()
  assert.equal(day2.day, 2)
  assert.deepEqual(day2.pending, { id: 'drunk', day: 2 })
  assert.equal(day2.lastReport.drawn, 'drunk')
  assert.deepEqual(onDayTwo().pending, day2.pending, 'the same again')
  // Written for day 2 and once: it does not come again.
  const later = { ...day2, day: 9, pending: null, eventLog: { drunk: { count: 1, last: 2 } } }
  assert.notEqual(drawSimEvent(later, BOOK, { seedBase: 'chat-e' }).event?.id, 'drunk')
  // A chain is due on its day whatever else could come; its flag lets the next event in.
  const chained = { ...later, scheduled: [{ id: 'thanks', day: 9 }], flags: ['镇住醉客'] }
  const drawn = drawSimEvent(chained, BOOK, { seedBase: 'chat-e' })
  assert.equal(drawn.event.id, 'thanks')
  assert.deepEqual(drawn.scheduled, [])
  // An event about someone not at the venue does not come; every 2 days, nothing on the days between.
  const about = cleanSimBook({ ...RAW, events: [{ ...THANKS, id: 'visit', who: '谁也不是', when: {} }] })
  for (let day = 2; day < 30; day++) assert.equal(drawSimEvent({ ...later, day }, about, { seedBase: `c${day}` }).event, null)
  const often = cleanSimBook({ ...RAW, eventEvery: 2, events: [{ ...THANKS, when: { cooldown: 0 } }] })
  let even = 0
  let odd = 0
  for (let day = 2; day < 60; day++) {
    const got = drawSimEvent({ ...later, day, flags: ['镇住醉客'], eventLog: {} }, often, { seedBase: 'x' }).event
    if (got && day % 2 === 0) even++
    if (got && day % 2 === 1) odd++
  }
  assert.equal(even, 0)
  assert.ok(odd > 5, `about 60% of the odd days (${odd})`)
})

test('the page notes a choice and its cost but rolls nothing; the turn rolls it, the same way every time', () => {
  const day2 = onDayTwo()
  const option = BOOK.events[0].options[2]
  const cost = Math.round(eventMoneyBase(BOOK, 2) * 0.05)
  const op = { op: 'choose', eventId: 'drunk', option: 2 }
  const noted = applySimOps(day2, BOOK, [op], { seedBase: 'chat-e', reveal: false })
  assert.equal(noted.dropped.length, 0)
  assert.deepEqual(noted.sim.pending.chosen, { option: 2 })
  assert.equal(noted.sim.funds, day2.funds - cost, 'the cost is paid in the preview')
  assert.deepEqual(noted.events, [])
  assert.equal(noted.sim.eventResult, null, 'nothing of the roll on the page')
  const played = applySimOps(day2, BOOK, [op], { seedBase: 'chat-e' })
  const [result] = played.events
  assert.equal(result.label, option.label)
  assert.equal(result.check.value, 12, 'the keeper’s own 武艺')
  assert.equal(result.check.dc, 17)
  assert.equal(played.sim.pending, null)
  assert.deepEqual(applySimOps(day2, BOOK, [op], { seedBase: 'chat-e' }).events, played.events, 'rolled again: the same')
  // Two choices on one event, or one on an event that is not waiting: the second is dropped.
  assert.equal(applySimOps(day2, BOOK, [op, op], { seedBase: 'chat-e' }).dropped.length, 1)
  assert.equal(applySimOps(day2, BOOK, [{ ...op, eventId: 'thanks' }], { seedBase: 'chat-e' }).dropped.length, 1)
  // Not enough money for what it costs: dropped.
  assert.equal(applySimOps({ ...day2, funds: cost - 1 }, BOOK, [op], { seedBase: 'chat-e' }).dropped.length, 1)
})

test('what comes of it: a win and a failure by the roll, the one sent tired or resting, the room broken, the chain set', () => {
  const op = { op: 'choose', eventId: 'drunk', option: 2 }
  let won = null
  let lost = null
  for (let i = 0; i < 80 && !(won && lost); i++) {
    const seedBase = `chat-${i}`
    const played = applySimOps(onDayTwo(seedBase), BOOK, [op], { seedBase })
    if (played.events[0].ok) won ??= played
    else lost ??= played
  }
  assert.ok(won && lost, 'some chats win, some lose')
  assert.ok(won.sim.flags.includes('镇住醉客'))
  assert.deepEqual(won.sim.scheduled.map(({ id, day }) => ({ id, day })), [{ id: 'thanks', day: 4 }])
  assert.ok(won.events[0].effects.some(effect => effect.id === 'money' && effect.amount > 0))
  const pavilion = lost.sim.slots.find(slot => slot.id === 'pavilion-1')
  assert.equal(pavilion.damaged, 2)
  // A broken room takes no new work and nothing in; it is mended as the days go.
  assert.equal(applySimOps(lost.sim, BOOK, [{ op: 'stock_service', slotId: 'pavilion-1', itemId: 'x' }]).dropped.length, 1)
  const nextDay = applySimOps(lost.sim, BOOK, [{ op: 'open_day' }], { seedBase: 'chat-x' }).sim
  assert.equal(nextDay.slots.find(slot => slot.id === 'pavilion-1').damaged, 1)
  // The chain comes on its day, and the flag lets it in.
  const onFour = applySimOps(applySimOps(won.sim, BOOK, [{ op: 'open_day' }], { seedBase: 'w' }).sim, BOOK, [{ op: 'open_day' }], { seedBase: 'w' }).sim
  assert.equal(onFour.day, 4)
  assert.equal(onFour.pending?.id, 'thanks')

  // Sent: a point of energy; failing this one, a day's rest, off the post and not to be posted again till then.
  const send = { op: 'choose', eventId: 'drunk', option: 1, who: '苏绾' }
  let tired = null
  for (let i = 0; i < 80 && !tired; i++) {
    const seedBase = `send-${i}`
    const board = onDayTwo(seedBase)
    board.slots.find(slot => slot.id === 'pavilion-1').staff = '苏绾'
    const played = applySimOps(board, BOOK, [send], { seedBase })
    assert.equal(played.events[0].check.value, 16, 'her own 武艺')
    if (!played.events[0].ok) tired = played
  }
  assert.ok(tired)
  assert.equal(tired.sim.cast.苏绾.rest, 1)
  assert.equal(tired.sim.cast.苏绾.energy, 0)
  assert.equal(tired.sim.slots.find(slot => slot.id === 'pavilion-1').staff, '')
  assert.equal(applySimOps(tired.sim, BOOK, [{ op: 'assign', slotId: 'pavilion-1', who: '苏绾' }]).dropped.length, 1)
  assert.deepEqual(sendable(tired.sim, BOOK, BOOK.events[0].options[1]), [])
  const rested = applySimOps(tired.sim, BOOK, [{ op: 'open_day' }], { seedBase: 'r' }).sim
  assert.equal(rested.cast.苏绾.rest, undefined)
  assert.ok(rested.cast.苏绾.energy > 0)
  // Sending needs someone who can go: nobody named, or nobody there, is dropped.
  assert.equal(applySimOps(onDayTwo(), BOOK, [{ ...send, who: '' }]).dropped.length, 1)
  assert.equal(chanceFor(onDayTwo(), BOOK, BOOK.events[0].options[1], '苏绾') > chanceFor(onDayTwo(), BOOK, BOOK.events[0].options[1], '没这个人'), true)
})

test('left unanswered, it comes to what it comes to at closing; a bond it moves is written to the card’s variable', () => {
  const day2 = onDayTwo()
  const closed = applySimOps(day2, BOOK, [{ op: 'open_day' }], { seedBase: 'chat-e' })
  const [ignored] = closed.events
  assert.equal(ignored.ignored, true)
  assert.equal(ignored.effects[0].amount, -2)
  assert.equal(closed.sim.lastReport.event.id, 'drunk')
  assert.notEqual(closed.sim.pending?.id, 'drunk')
  // A bond an event moves goes where every other bond goes: the card's variable.
  const bonded = cleanSimBook({ ...RAW, bindings: { bonds: { 苏绾: '角色.苏绾.好感' } }, events: [{ ...DRUNK, options: [{ label: '谢她', win: [{ id: 'bond', who: '苏绾', size: 'medium' }] }, DRUNK.options[0]] }] })
  const state = { 角色: { 苏绾: { 好感: 30 } } }
  const before = applySimOps(simStateOf(bonded, null, state), bonded, [{ op: 'open_day' }], { seedBase: 'b' }).sim
  const after = applySimOps(before, bonded, [{ op: 'choose', eventId: 'drunk', option: 0 }], { seedBase: 'b' }).sim
  assert.equal(after.cast.苏绾.bond, before.cast.苏绾.bond + 5)
  assert.equal(applyWrites(state, simStateWrites(bonded, state, after, before)).角色.苏绾.好感, after.cast.苏绾.bond)
})

test('the model is told the event up to the choice, then the choice, the roll and what came of it', () => {
  const chat = { id: 'chat-e' }
  const start = { id: 'root', role: 'assistant', state: {} }
  const closing = simTurn(chat, start, '', { ops: [{ op: 'open_day' }] }, { simBook: RAW, card: CARD, path: [start] })
  const told = simPrompt(closing, [])
  assert.match(told, /不替掌柜选，不写结果/, 'the rule, once in a while')
  assert.match(told, /接下来的事（等掌柜拿主意）：「醉客拔剑」：一个喝多了的剑客/)
  assert.match(told, /1\. 好言相劝，端碗醒酒汤；2\. 派人请他出去；3\. 亲自出手/)
  assert.doesNotMatch(told, /今日焦点事件/, 'no 氛围事件 on top of it')
  // Talk with no board: still waiting, and the model is told so.
  const reply = { id: 'r1', role: 'assistant', state: {}, sim: closing.after }
  const talking = simPrompt(simTurn(chat, reply, '你好', null, { simBook: RAW, card: CARD, path: [start, reply] }), [])
  assert.match(talking, /还有一件事等掌柜拿主意：「醉客拔剑」/)
  // Chosen: what was chosen, by whom, the roll and what came of it, in the card's words.
  const chosen = simTurn(chat, reply, '', { ops: [{ op: 'choose', eventId: 'drunk', option: 1, who: '苏绾' }] }, { simBook: RAW, card: CARD, path: [start, reply] })
  const result = simPrompt(chosen, [])
  assert.match(result, /事件「醉客拔剑」：掌柜选了「派人请他出去」，派了苏绾（武艺 16）；检定 \d+\+3 = \d+，难度 13，(成功|险胜|大成功|失败)；结果：/)
  assert.doesNotMatch(result, /接下来的事（等掌柜拿主意）：「/)
  assert.match(chosen.input, /对「醉客拔剑」派人请他出去/, 'a turn of the board alone says what was done')
})

// ─── through the engine ───────────────────────────────────────────────────

const textOf = content => (typeof content === 'string' ? content : content.map(part => part.text ?? '').join(''))

test('through the engine: drawn at closing, chosen on the next turn, written once however often it is written again', async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'tavern-sim-events-'))
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 3 }))
  const store = createStore(root)
  await store.init()
  const requests = []
  const server = createServer(async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    requests.push(JSON.parse(body))
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: '灯下有人拍桌。' }, finish_reason: 'stop' }] })}\n\n`)
    res.end('data: [DONE]\n\n')
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  const provider = normalizeProvider({ name: 'Fake', api: 'openai-completions', baseURL: `http://127.0.0.1:${server.address().port}/v1`, apiKey: 'sk-test', models: [{ id: 'm1' }] })
  await store.saveProviders([provider])
  await store.saveSettings({ model: `${provider.id}/m1`, subscription: 'off' })
  const card = normalizeCard({ spec: 'chara_card_v2', data: { name: '临川楼记', description: '苏绾是楼里的琴师。', first_mes: '雨打芭蕉。' } })
  card.media = { ...card.media, roster: [{ name: '苏绾' }] }
  await store.saveCard(card)
  const simbooks = createSimbooks(store)
  await simbooks.change(card.id, RAW)
  const engine = createEngine(store, { proxy: null }, null, { simbooks, rulebooks: createRulebooks(store) })
  const chat = await createChat(store, card.id)
  const turn = async (input, extra = {}) => {
    const tip = activePath(await store.getChat(chat.id)).at(-1)
    const { nodeId } = await engine.runTurn(chat.id, { parentId: tip.id, input, ...extra }, () => {})
    return (await store.getChat(chat.id)).nodes[nodeId]
  }

  const closed = await turn('', { sim: { ops: [{ op: 'open_day' }] } })
  assert.equal(closed.sim.pending.id, 'drunk')
  assert.match(textOf(requests.at(-1).messages.at(-1).content), /接下来的事（等掌柜拿主意）：「醉客拔剑」/)

  const chosen = await turn('', { sim: { ops: [{ op: 'choose', eventId: 'drunk', option: 0 }] } })
  assert.equal(chosen.sim.pending, null)
  assert.equal(chosen.sim.eventResult.label, '好言相劝，端碗醒酒汤')
  assert.equal(chosen.sim.fame, closed.sim.fame + 2)
  assert.match(textOf(requests.at(-1).messages.at(-1).content), /事件「醉客拔剑」：掌柜选了「好言相劝，端碗醒酒汤」；结果：名望 \+2/)
  assert.ok(pendingEventOf(closed.sim, cleanSimBook(RAW)))

  // Written again: the same choice comes to the same, once.
  const { nodeId } = await engine.runTurn(chat.id, { userNodeId: chosen.parent }, () => {})
  const again = (await store.getChat(chat.id)).nodes[nodeId]
  assert.deepEqual(again.sim, chosen.sim)
})

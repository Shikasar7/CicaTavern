// 阵营的好处、为难、赔礼和寻仇 (docs/2026-12-15_模拟经营重设计 第 14 节).
import assert from 'node:assert/strict'
import test from 'node:test'
import { cleanSimBook } from '../web/shared/sim/archetypes.js'
import { amendsCost, applySimOps, costFor, estimateDailyRevenue, pupilsAt, resolveSimBook, startSimState } from '../web/shared/sim/engine.js'
import { drawSimEvent } from '../web/shared/sim/events.js'
import { endingFits } from '../web/shared/sim/endings.js'
import { AMENDS, canAmend, feudId, givesNow, givesSum, tokensFrom } from '../web/shared/sim/sides.js'

const RAW = {
  level: 'on', archetype: 'diner', baseAp: 3, startFunds: 5000,
  slots: [{ id: 'hall', name: '大堂', kind: 'service', baseIncome: 100 }, { id: 'side', name: '偏厅', kind: 'service', baseIncome: 100 }, { id: 'yard', name: '后院', kind: 'train' }],
  catalog: [{ id: 'noodle', name: '面', kind: 'product', cost: 100, price: 140, days: 1, tags: ['热食'] }],
  cast: [{ name: '阿白' }],
  events: [{ id: 'calm', title: '闲坐', kind: 'daily', text: '没事。', options: [{ label: '好', win: [] }, { label: '也好', win: [] }] }],
  factions: [
    { id: 'a', name: '甲帮', members: ['甲一'], friend: 'takings:hall', sworn: 'train', hostile: 'costs', feud: '甲帮的人站在门口。', allies: ['乙帮'] },
    { id: 'b', name: '乙帮', members: ['乙一'], friend: 'takings:nowhere', sworn: 'token', hostile: 'gibberish' },
  ],
}
const book = resolveSimBook(RAW)
const with_ = rep => ({ ...startSimState(book), rep })

test('a side\'s lines are kept when they mean something, and a place only when there is one', () => {
  const [a, b] = cleanSimBook(RAW).factions
  assert.deepEqual([a.friend, a.sworn, a.hostile], ['takings:hall', 'train', 'costs'])
  assert.equal(b.friend, 'takings')
  assert.equal(b.hostile, undefined)
})

test('what a side does follows where it stands, and a sworn one still does what a friend does', () => {
  assert.deepEqual(givesNow(with_({ a: 0 }), book), [])
  assert.deepEqual(givesNow(with_({ a: 25 }), book).map(give => give.id), ['takings'])
  assert.deepEqual(givesNow(with_({ a: 60 }), book).map(give => give.id), ['takings', 'train'])
  assert.deepEqual(givesNow(with_({ a: -40 }), book).map(give => give.id), ['costs'])
  // One place's is only that place's.
  const sim = with_({ a: 25 })
  assert.equal(givesSum(sim, book, 'takings', 'hall'), 0.15)
  assert.equal(givesSum(sim, book, 'takings', 'side'), 0)
})

test('it shows in the takings, the costs, the lessons and the 招贤帖', () => {
  assert.ok(estimateDailyRevenue(with_({ a: 25 }), book).earned > estimateDailyRevenue(with_({ a: 0 }), book).earned)
  const item = book.catalog[0]
  assert.equal(costFor(with_({ a: -40 }), book, item), Math.round(costFor(with_({ a: 0 }), book, item) * 1.2))
  const yard = { level: 1 }
  assert.equal(pupilsAt(yard, with_({ a: 60 }), book), pupilsAt(yard) + 1)
  assert.deepEqual(tokensFrom(with_({ b: 60 }), book, 14), ['b'])
  assert.deepEqual(tokensFrom(with_({ b: 60 }), book, 13), [])
})

test('赔礼: only to one that is hostile and not at the bottom, once in seven days, and nobody else hears of it', () => {
  const sim = with_({ a: -30, b: 0 })
  assert.equal(canAmend(with_({ a: 5 }), book, 'a'), false)
  assert.equal(canAmend(with_({ a: -95 }), book, 'a'), false)
  const went = applySimOps(sim, book, [{ op: 'amends', who: 'a' }, { op: 'amends', who: 'a' }])
  assert.equal(went.done.length, 1)
  assert.equal(went.sim.rep.a, -30 + AMENDS.rep)
  assert.equal(went.sim.rep.b, 0)
  assert.equal(went.sim.funds, sim.funds - amendsCost(book, sim.day))
  assert.equal(canAmend({ ...went.sim, day: sim.day + 7 }, book, 'a'), true)
})

test('寻仇: comes only from a side at the bottom whose card says how', () => {
  const event = book.events.find(one => one.id === feudId('a'))
  assert.equal(event.builtin, 'feud')
  assert.equal(book.events.some(one => one.id === feudId('b')), false)
  const drawn = rep => new Set(Array.from({ length: 60 }, (_, day) => drawSimEvent({ ...with_(rep), day: day + 1 }, book, { seedBase: 'feud' }).event?.id))
  assert.equal(drawn({ a: 0 }).has(event.id), false)
  assert.equal(drawn({ a: -95 }).has(event.id), true)
})

test('an ending may ask for so many sides at the very bottom', () => {
  assert.equal(endingFits(with_({ a: -95, b: -50 }), book, { hated: 2 }), false)
  assert.equal(endingFits(with_({ a: -95, b: -95 }), book, { hated: 2 }), true)
})

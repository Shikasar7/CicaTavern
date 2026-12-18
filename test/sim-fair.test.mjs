// What a review of 2026-12-16 found: nothing on the board may be rolled again for free, a turn plays the same when only
// what went through is played again, and a board with something missing or spoilt still opens.
import assert from 'node:assert/strict'
import test from 'node:test'
import { cleanSimBook } from '../web/shared/sim/archetypes.js'
import { MOST_OPS, applySimOps, cleanSimOps, estimateDailyRevenue, resolveSimBook, simStateOf, startSimState } from '../web/shared/sim/engine.js'
import { handsAt } from '../web/shared/sim/crew.js'
import { drawSimEvent } from '../web/shared/sim/events.js'
import { shelfOf } from '../web/shared/sim/gear.js'
import { feudId } from '../web/shared/sim/sides.js'

const RAW = {
  level: 'on', archetype: 'diner', baseAp: 5, startFunds: 5000,
  slots: [{ id: 'hall', name: '大堂', kind: 'service', baseIncome: 100 }, { id: 'stove', name: '灶间', kind: 'craft' }, { id: 'yard', name: '后院', kind: 'grow' }],
  catalog: [{ id: 'rice', name: '米', kind: 'crop', cost: 10, price: 30, days: 1 }, { id: 'meal', name: '饭', kind: 'product', from: 'rice', cost: 60, price: 90, days: 1 }],
  cast: [{ name: '阿白', stats: { host: 10 } }, { name: '阿江', stats: { host: 9 } }],
  gear: [
    { id: 'spoon', name: '木勺', slot: 'tool', grade: 1, stat: ['craft'] }, { id: 'fan', name: '绸扇', slot: 'tool', grade: 4, stat: ['host'] },
  ],
}
const book = resolveSimBook(RAW)

test('an operation that comes to nothing leaves the store as it was', () => {
  const sim = { ...startSimState(book), funds: 5, stock: [{ itemId: 'rice', name: '米', star: 1, count: 1, price: 30, tags: [] }, { itemId: 'rice', name: '米', star: 3, count: 1, price: 30, tags: [] }] }
  const tried = applySimOps(sim, book, [{ op: 'craft', slotId: 'stove', itemId: 'meal' }])
  assert.equal(tried.dropped.length, 1)
  assert.deepEqual(tried.sim.stock, sim.stock)
})

test('what else was done first does not roll a harvest again', () => {
  const sim = startSimState(book)
  sim.gear = { own: ['spoon', 'fan'], worn: {} }
  Object.assign(sim.slots.find(slot => slot.id === 'yard'), { status: 'ready', itemId: 'rice', itemName: '米' })
  const stars = Array.from({ length: 12 }, (_, times) => applySimOps(sim, book, [
    ...Array.from({ length: times }, () => [{ op: 'wear', slot: 'tool', gear: 'fan' }, { op: 'wear', slot: 'tool' }]).flat(), { op: 'harvest', slotId: 'yard' },
  ]).sim.stock.find(item => item.itemId === 'rice').star)
  assert.equal(new Set(stars).size, 1)
})

test('a trade is for the piece that was shown, or it is off', () => {
  const cards = cleanSimOps([{ op: 'trade', offer: 'pg', gear: 'fan' }])
  assert.equal(cards[0].gear, 'fan')
})

test('one thing brings one piece of 装备 at most', () => {
  const effects = cleanSimBook({ ...RAW, events: [{ id: 'gift', title: '礼', text: '礼', options: [{ label: '收', win: Array.from({ length: 4 }, () => ({ id: 'gear', gear: 'fan' })) }, { label: '不收', win: [] }] }] }).events[0].options[0].win
  assert.equal(effects.filter(effect => effect.id === 'gear').length, 1)
})

test('the closing of the day is never what a long list loses', () => {
  const ops = cleanSimOps([...Array.from({ length: MOST_OPS + 30 }, () => ({ op: 'raise', stat: 'host', count: 1 })), { op: 'open_day' }])
  assert.equal(ops.length, MOST_OPS)
  assert.equal(ops[ops.length - 1].op, 'open_day')
})

test('who leads at a place is who is best at it now, whatever order they came in', () => {
  const sim = startSimState(book)
  sim.gear = { own: ['fan'], worn: { 阿江: { tool: 'fan' } } }
  const hall = sim.slots.find(slot => slot.id === 'hall')
  Object.assign(hall, { level: 3, staff: '阿白', aides: ['阿江'] })
  assert.equal(handsAt(sim, book, hall, 'host')[0], '阿江')
  const other = structuredClone(sim)
  Object.assign(other.slots.find(slot => slot.id === 'hall'), { staff: '阿江', aides: ['阿白'] })
  assert.equal(estimateDailyRevenue(sim, book).earned, estimateDailyRevenue(other, book).earned)
})

test('a spoilt board still opens, with numbers in it', () => {
  for (const broken of [
    sim => { sim.slots[0].aides = false },
    sim => { Object.assign(sim.slots[0], { level: 5, staff: '阿白', aides: ['阿江', '阿江', '阿江', 7, null] }) },
    sim => { sim.keeper = { exp: 0, level: 3, points: 1, stats: 'x', arts: {} } },
    sim => { sim.gear = { own: ['spoon'], worn: {}, shelf: { round: 0 } } },
    sim => { Object.assign(sim, { pairs: { a: 'x' }, mastery: 3, grade: 'top', signature: 5, amends: [] }) },
  ]) {
    const sim = startSimState(book)
    broken(sim)
    const read = simStateOf(book, sim)
    const day = applySimOps(read, book, [{ op: 'open_day' }])
    assert.ok(Number.isFinite(day.sim.funds) && Number.isFinite(day.sim.lastReport.earned))
    assert.ok(Array.isArray(shelfOf(read, book, 300)))
  }
})

test('a side with a long id can still be settled with', () => {
  const id = 'abcdefghijklmnopqrstuvwx'
  assert.equal(cleanSimOps([{ op: 'choose', eventId: feudId(id), option: 0 }])[0].eventId, feudId(id))
})

test('what is written for a day comes on it, and a chain that was due waits for the next', () => {
  const two = [{ label: '好', win: [] }, { label: '不好', win: [] }]
  const dated = resolveSimBook({ ...RAW, events: [{ id: 'fair', title: '庙会', text: '庙会', when: { day: 5 }, options: two }, { id: 'later', title: '后续', text: '后续', when: { chained: true }, options: two }] })
  const sim = { ...startSimState(dated), day: 5, scheduled: [{ id: 'later', day: 5 }] }
  const first = drawSimEvent(sim, dated, { seedBase: 'x' })
  assert.equal(first.event.id, 'fair')
  const next = drawSimEvent({ ...sim, day: 6, scheduled: first.scheduled, eventLog: { fair: { count: 1, last: 5 } } }, dated, { seedBase: 'x' })
  assert.equal(next.event.id, 'later')
})

test('closing after 200 accepted actions does not replace the last draw', () => {
  const ops = Array.from({ length: MOST_OPS - 1 }, () => ({ op: 'raise', stat: 'host', count: 1 }))
  assert.deepEqual(cleanSimOps([...ops, { op: 'draw' }, { op: 'open_day' }]).slice(-2).map(one => one.op), ['draw', 'open_day'])
})

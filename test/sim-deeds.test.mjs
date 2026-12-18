// 地契 (web/shared/sim/deeds.js), the 税银 that is only a nuisance, and what a card's upgrades cost: the debt in pieces, each of
// which makes the house do more.
import test from 'node:test'
import assert from 'node:assert/strict'
import { cleanSimBook } from '../web/shared/sim/archetypes.js'
import { applySimOps, simStateOf, startSimState, upgradeCost } from '../web/shared/sim/engine.js'
import { deedsNow, letOff, slotShown } from '../web/shared/sim/deeds.js'
import { plotsAt } from '../web/shared/sim/yield.js'
import { kindsOpen, seatsAt } from '../web/shared/sim/patrons.js'
import { judgeEnding } from '../web/shared/sim/endings.js'

const RAW = {
  level: 'on', archetype: 'estate', startFunds: 5000, goals: { everyDays: 7, seasons: [1000, 2000, 3000, 4000], label: '税银', mild: true, event: 'knock' }, features: { counter: false, orders: false },
  endings: [{ id: 'kept', name: '店还在', when: { debt: 'paid' } }, { id: 'lost', name: '易主', kind: 'bad', when: { debt: 'owed', minDay: 49 } }, { id: 'shut', name: '封条', kind: 'bad', when: { missed: 1 } }],
  debt: { name: '赎店', to: '当铺', total: 99, due: 49 },
  production: {}, patrons: { base: 10, kinds: [{ id: 'diner', name: '食客', wants: ['菜'] }, { id: 'lodger', name: '住客', wants: ['菜'] }] },
  deeds: [
    { id: 'back', name: '后院', cost: 2000, first: true, opens: { plots: { garden: 4 }, areas: ['bamboo'], nonsense: 3 } },
    { id: 'up', name: '二楼', cost: 3000, after: ['back'], opens: { seats: { hall: 10 }, kinds: ['lodger'] } },
    { id: 'cellar', name: '酒窖', cost: 4000, after: ['back', 'nowhere'], opens: { aging: true, slots: ['ice'] } },
    { id: 'main', name: '主楼', cost: 5000, last: true, opens: { volume: 2 } },
  ],
  upgrades: [250, 750, 2000, 5000],
  slots: [{ id: 'hall', name: '大堂', kind: 'service' }, { id: 'garden', name: '菜畦', kind: 'grow' }, { id: 'ice', name: '冰窖', kind: 'store', unlocked: false, unlockCost: 500 }],
  catalog: [{ id: 'greens', name: '青菜', kind: 'crop', tier: 'cheap', days: 1, tags: ['菜'] }],
  cast: [{ name: '甲', initialBond: 0 }],
  events: [{ id: 'knock', title: '衙门的人', kind: 'crisis', text: '来了', when: { chained: true }, options: [{ label: '认罚', win: [] }, { label: '讲理', win: [] }] }],
}
const BOOK = cleanSimBook(RAW)
const S = { seedBase: 'd' }
const fresh = (change = {}) => Object.assign(startSimState(BOOK, null, S), change)
const buy = (sim, ...ids) => applySimOps(sim, BOOK, ids.map(id => ({ op: 'redeem', id })), S)

test('what a card writes is cleaned, once or twice the same; the debt is what the 地契 cost', () => {
  assert.deepEqual(cleanSimBook(BOOK), BOOK)
  assert.deepEqual([BOOK.debt.total, BOOK.debt.name, fresh().debt, fresh().deeds], [14000, '赎店', 14000, []])
  assert.deepEqual(BOOK.deeds[2].after, ['back'])
  assert.deepEqual(BOOK.deeds[0].opens, { plots: { garden: 4 }, areas: ['bamboo'] })
  // A place that comes with one is said so on both sides.
  assert.equal(BOOK.slots.find(slot => slot.id === 'ice').deed, 'cellar')
  const other = cleanSimBook({ ...RAW, deeds: RAW.deeds.map(deed => ({ ...deed, opens: {} })), slots: RAW.slots.map(slot => (slot.id === 'ice' ? { ...slot, deed: 'cellar' } : slot)) })
  assert.deepEqual(other.deeds[2].opens, { slots: ['ice'] })
})

test('in their order, for the whole price; the first first, the last last', () => {
  const sim = fresh({ funds: 99999 })
  assert.deepEqual(deedsNow(sim, BOOK).map(one => one.able), [true, false, false, false])
  assert.equal(buy(sim, 'up').dropped.length, 1)
  assert.equal(buy(fresh({ funds: 1999 }), 'back').dropped.length, 1)
  const some = buy(sim, 'back', 'cellar', 'main')
  assert.deepEqual([some.sim.deeds, some.sim.debt, some.sim.funds, some.dropped.length], [['back', 'cellar'], 8000, 93999, 1])
  assert.match(some.notes[0], /赎回了「后院」的地契，菜畦多了 4 格，还有 3 张没赎/)
  const all = buy(some.sim, 'up', 'main').sim
  assert.deepEqual([all.debt, all.fame], [0, sim.fame + 10])
  assert.equal(judgeEnding({ ...all, day: 56 }, BOOK).id, 'kept')
  // Not a tenth at a time as well.
  assert.equal(applySimOps(sim, BOOK, [{ op: 'repay', count: 1 }], S).dropped.length, 1)
})

test('each makes the house do more: plots, seats, a kind of guest, a place to be had', () => {
  const sim = fresh({ funds: 99999 }), done = buy(sim, 'back', 'up', 'cellar').sim
  const slot = (board, id) => board.slots.find(one => one.id === id), def = id => BOOK.slots.find(one => one.id === id)
  assert.deepEqual([sim, done].map(board => plotsAt(slot(board, 'garden'), def('garden'), board, BOOK)), [4, 8])
  assert.ok(seatsAt(done, BOOK, slot(done, 'hall'), def('hall')) > seatsAt(sim, BOOK, slot(sim, 'hall'), def('hall')))
  assert.deepEqual([sim, done].map(board => kindsOpen(board, BOOK).length), [1, 2])
  assert.deepEqual([sim, done].map(board => slotShown(board, BOOK, 'ice')), [false, true])
  const open = board => applySimOps(board, BOOK, [{ op: 'unlock_slot', slotId: 'ice' }], S).done.length
  assert.deepEqual([open(sim), open(done)], [0, 1])
})

test('something let off goes off the next one bought', () => {
  const sim = fresh({ funds: 99999 })
  assert.equal(letOff(sim, BOOK, 2500), 2500)
  assert.deepEqual([sim.debt, deedsNow(sim, BOOK)[0].cost], [11500, 0])
  const one = buy(sim, 'back').sim
  assert.deepEqual([one.funds, one.debt, one.relief], [99999, 11500, 500])
  const two = buy(one, 'up').sim
  assert.deepEqual([two.funds, two.debt, two.relief], [99999 - 2500, 9000, undefined])
})

test('a board from before there were any: what was paid buys them back in order, the rest goes in the till', () => {
  const old = fresh({ debt: 14000 - 5600 })
  delete old.deeds
  const sim = simStateOf(BOOK, old, null, S)
  assert.deepEqual([sim.deeds, sim.debt, sim.funds], [['back', 'up'], 9000, 5000 + 600])
  const none = fresh()
  delete none.deeds
  assert.deepEqual([simStateOf(BOOK, none, null, S).deeds, simStateOf(BOOK, none, null, S).funds], [[], 5000])
  const paid = fresh({ debt: 0 })
  delete paid.deeds
  assert.equal(simStateOf(BOOK, paid, null, S).deeds.length, 4)
  // Broken: what is no 地契 goes, and the debt is what it must be.
  assert.deepEqual([simStateOf(BOOK, fresh({ deeds: ['back', 'x'], debt: 3 }), null, S)].map(one => [one.deeds, one.debt])[0], [['back'], 12000])
})

test('a 税银 paid brings people in for a week; one not paid costs some 口碑 and someone at the door, and no ending', () => {
  const close = change => applySimOps(fresh({ day: 7, funds: 5000, ...change }), BOOK, [{ op: 'open_day' }], S).sim
  const paid = close({})
  assert.deepEqual([paid.lastReport.goalResult.passed, paid.permit], [true, 14])
  const poor = close({ funds: 0, fame: 50 })
  const { goalResult } = poor.lastReport
  assert.deepEqual([goalResult.passed, goalResult.mild, goalResult.fame, poor.goalMissed, poor.goalWarnings], [false, true, 6, 0, 1])
  assert.equal(poor.pending?.id, 'knock')
  assert.equal(poor.ending, undefined)
  // Without it, as ever: it counts.
  const hard = cleanSimBook({ ...RAW, goals: { ...RAW.goals, mild: undefined } })
  assert.equal(applySimOps(fresh({ day: 7, funds: 0 }), hard, [{ op: 'open_day' }], S).sim.goalMissed, 1)
})

test('what a level costs is the card’s to say', () => {
  assert.deepEqual([1, 2, 3, 4].map(level => upgradeCost(BOOK, { level }, 50)), [250, 750, 2000, 5000])
  assert.equal(cleanSimBook({ ...RAW, upgrades: [500, 400, 3000, 9000] }).upgrades, undefined)
})

test('deed change reaches bound money once even on a story-only turn', async () => {
  const { simTurn, settledSim } = await import('../server/sim.mjs')
  const { applyWrites } = await import('../server/state.mjs')
  const book = cleanSimBook({ ...RAW, bindings: { money: 'cash' } })
  const parent = { id: 'root', role: 'assistant', state: { cash: 5000 }, sim: fresh({ debt: 8400 }) }
  delete parent.sim.deeds
  const chat = { id: 'd' }
  const turn = simTurn(chat, parent, '走走', null, { simBook: book, path: [parent] })
  const state = applyWrites(parent.state, turn.writes)
  assert.deepEqual([turn.before.funds, state.cash, turn.before.debt], [5600, 5600, 9000])
  const { sim } = settledSim(book, [parent], { simOps: turn.ops, simWrites: turn.writes }, '', state, { chatId: chat.id })
  assert.deepEqual([sim.funds, sim.deeds], [5600, ['back', 'up']])
  const next = { ...parent, state, sim }
  assert.deepEqual(simTurn(chat, next, '', null, { simBook: book, path: [next] }).writes, [])
})

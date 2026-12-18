// 掌柜的账本 (web/shared/sim/ledger.js): an aim every seven days, the 名录; 破纪录 and 连庄 (engine.js, patrons.js).
import test from 'node:test'
import assert from 'node:assert/strict'
import { cleanSimBook } from '../web/shared/sim/archetypes.js'
import { applySimOps, startSimState, simStateOf } from '../web/shared/sim/engine.js'
import { albumHelp, albumOf, offersNow, pledgeNow } from '../web/shared/sim/ledger.js'
import { footfallOf, freshDays, fullHouse, onStreak } from '../web/shared/sim/patrons.js'
import { nextSteps } from '../web/shared/sim/next.js'

const RAW = {
  level: 'on', archetype: 'estate', startFunds: 9000, goals: { enabled: false }, features: { counter: false, orders: false },
  production: { start: [{ item: 'greens', count: 30 }] }, patrons: { base: 10, kinds: [{ id: 'diner', name: '食客', wants: ['菜'] }], streak: { from: 2, more: 0.2, share: 0.8 }, record: 1 },
  slots: [{ id: 'hall', name: '大堂', kind: 'service', seats: { base: 20 } }, { id: 'garden', name: '菜畦', kind: 'grow' }],
  catalog: [{ id: 'greens', name: '青菜', kind: 'crop', tier: 'cheap', days: 1, tags: ['菜'] }, { id: 'wine', name: '酒', kind: 'crop', tier: 'cheap', days: 1, tags: ['酒'] }],
  relics: [{ id: 'a', name: '旧招牌' }, { id: 'won', name: '赢来的匾', gift: true, effects: [{ id: 'mult_all', size: 'small' }] }],
  recruits: [{ name: '老赵', star: 1, role: '烧火', lean: 'craft' }],
  factions: [{ name: '甲帮', members: ['客一', '客二', '客三', '客四', '客五', '客六'] }],
  cast: [{ name: '甲', initialBond: 0 }],
  pledges: [
    { id: 'sell', name: '卖菜', ask: { id: 'sold', tag: '菜', need: 5 }, gives: [{ id: 'relic', relic: 'won' }, { id: 'money', size: 'large', minus: true }] },
    { id: 'many', name: '招呼', ask: { id: 'served', need: 9999 }, gives: [{ id: 'fame', size: 'small' }] },
    { id: 'grow', name: '手艺', ask: { id: 'fine', need: 1 }, gives: [{ id: 'token', size: 'small' }] },
    { id: 'star', name: '名声', ask: { id: 'fame', need: 1 }, gives: [{ id: 'fame', size: 'small' }] },
    { id: 'bad', name: '没有奖的', ask: { id: 'sold', need: 1 }, gives: [] }, { id: 'odd', name: '不认得的', ask: { id: 'nothing' }, gives: [{ id: 'fame' }] },
  ],
}
const BOOK = cleanSimBook(RAW)
const S = { seedBase: 'l' }
const fresh = (change = {}) => Object.assign(startSimState(BOOK, null, S), change)
const play = (sim, ops) => applySimOps(sim, BOOK, ops, S)
const day = sim => play(sim, [{ op: 'open_day' }]).sim

test('what a card writes is cleaned, once or twice the same: an aim that asks or gives nothing is none', () => {
  assert.deepEqual(cleanSimBook(BOOK), BOOK)
  assert.deepEqual(BOOK.pledges.map(one => one.id), ['sell', 'many', 'grow', 'star'])
  assert.deepEqual(BOOK.pledges[0].gives, [{ id: 'relic', relic: 'won' }], 'nothing is taken for it')
  assert.deepEqual(BOOK.patrons.streak, { from: 2, more: 0.2, share: 0.8 })
})

test('three every seven days, the same each time; one to take on, what is done already not among them', () => {
  const sim = fresh()
  assert.deepEqual(offersNow(sim, BOOK).map(one => one.id).sort(), ['grow', 'many', 'sell'])
  const { sim: taken } = play(sim, [{ op: 'pledge', id: 'sell' }])
  assert.deepEqual([offersNow(taken, BOOK), play(taken, [{ op: 'pledge', id: 'many' }]).dropped.length, play(sim, [{ op: 'pledge', id: 'star' }]).dropped.length], [[], 1, 1])
  assert.deepEqual([pledgeNow(taken, BOOK).have, pledgeNow(taken, BOOK).left], [0, 7])
  assert.equal(nextSteps(taken, BOOK)[0].kind, 'pledge')
})

test('counted from the day it is taken on, paid at the closing it is met; not met, it is gone with its week', () => {
  const later = day(fresh())
  assert.ok(later.tally['sold:菜'] > 0)
  const taken = play(later, [{ op: 'pledge', id: 'sell' }]).sim
  assert.equal(pledgeNow(taken, BOOK).have, 0)
  const { sim } = play(taken, [{ op: 'open_day' }])
  assert.deepEqual([sim.lastReport.pledged.id, sim.lastReport.pledged.effects], ['sell', [{ id: 'relic', name: '赢来的匾' }]])
  assert.ok(sim.unlockedRelics.includes('won'))
  assert.equal(pledgeNow(sim, BOOK).done, true)
  assert.equal(day(sim).lastReport.pledged, undefined, 'once')
  let missed = play(fresh(), [{ op: 'pledge', id: 'many' }]).sim
  for (let n = 0; n < 7; n++) missed = day(missed)
  assert.deepEqual([pledgeNow(missed, BOOK), offersNow(missed, BOOK).length], [null, 3])
  assert.equal(play(fresh({ funds: 99999 }), [{ op: 'buy_relic', relicId: 'won' }]).dropped.length, 1, 'never for money')
})

test('only what can be done is offered, and nothing that is done already', () => {
  const plain = cleanSimBook({ ...RAW, patrons: undefined, production: undefined })
  assert.deepEqual(offersNow(startSimState(plain, null, S), plain).map(one => one.id), [], 'no guests, nothing made by the batch: none of the four')
  const book = cleanSimBook({ ...RAW, pledges: [{ id: 'up', name: '修一处', ask: { id: 'places', level: 2, need: 1 }, gives: [{ id: 'fame', size: 'small' }] }] })
  const sim = startSimState(book, null, S)
  assert.deepEqual(offersNow(sim, book).map(one => one.id), ['up'])
  sim.slots[0].level = 2
  assert.equal(applySimOps(sim, book, [{ op: 'pledge', id: 'up' }], S).dropped.length, 1)
})

test('名录: a page fills with what is done, and at its marks the house has a little for good', () => {
  const sim = fresh({ mastery: { greens: 3, wine: 1 }, met: { 客一: 1, 客二: 2, 客三: 1, 客四: 1 } })
  const page = (board, id) => albumOf(board, BOOK).find(one => one.id === id)
  assert.deepEqual([page(sim, 'goods').names, page(sim, 'goods').marks.map(mark => mark.done)], [['青菜', '酒'], [true]], 'a short list has its mark at its end')
  assert.equal(albumHelp(sim, BOOK, 'patrons'), 1)
  assert.equal(footfallOf(sim, BOOK, 'l').why.find(one => one.id === 'album').n, 1)
  assert.equal(page(sim, 'guests').marks[0].done, false)
  assert.equal(freshDays(sim, BOOK), freshDays(fresh(), BOOK))
  assert.deepEqual(albumOf(sim, { ...BOOK, pledges: undefined }), [])
})

test('连庄: days running on which enough of them ate bring more, one that does not starts it over', () => {
  assert.equal(fullHouse(BOOK, { came: 10, served: 8 }), true)
  assert.equal(fullHouse(BOOK, { came: 10, served: 7 }), false)
  assert.equal(fullHouse(BOOK, { came: 0, served: 0 }), false)
  const two = day(day(fresh()))
  assert.deepEqual([two.streak, onStreak(two, BOOK), two.lastReport.streak], [2, true, 2])
  const why = footfallOf(two, BOOK, 'l').why.find(one => one.id === 'streak')
  assert.equal(why.n, 1.2)
  assert.equal(day({ ...two, stock: [], slots: two.slots.map(slot => ({ ...slot, menu: [] })) }).streak, 0)
})

test('破纪录: from the fifth day on it brings a 招贤帖, not every day', () => {
  const rich = change => { const sim = fresh({ records: { earned: 1, patrons: 1, piece: 1 }, ...change }); return day(sim).lastReport.tokens?.some(one => one.why === 'record') ?? false }
  assert.deepEqual([rich({ day: 3 }), rich({ day: 8 }), rich({ day: 8, told: 6 })], [false, true, false])
})

test('a board from before there was one has its three as well; of a card with none, nothing of it', () => {
  const old = fresh()
  for (const key of ['offers', 'tally', 'pledge']) delete old[key]
  assert.equal(offersNow(simStateOf(BOOK, old, null, S), BOOK).length, 3)
  const { pledges: _, ...plain } = RAW
  assert.equal('offers' in simStateOf(cleanSimBook(plain), fresh(), null, S), false)
})

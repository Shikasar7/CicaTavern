// 识客 (web/shared/sim/tastes.js): what guests like is found out; once a season one comes in without a name.
import test from 'node:test'
import assert from 'node:assert/strict'
import { cleanSimBook } from '../web/shared/sim/archetypes.js'
import { applySimOps, startSimState, simStateOf } from '../web/shared/sim/engine.js'
import { goesDown, knowsTaste, unknownOf, vipNow } from '../web/shared/sim/tastes.js'

const RAW = {
  level: 'on', archetype: 'estate', startFunds: 9000, baseAp: 5, goals: { enabled: false }, features: { counter: false, orders: false },
  production: { start: [{ item: 'noodles', count: 8 }, { item: 'wine', count: 8 }, { item: 'salve', count: 8 }] }, patrons: { base: 10, kinds: [{ id: 'diner', name: '食客', wants: ['菜'] }] },
  slots: [{ id: 'hall', name: '大堂', kind: 'service' }, { id: 'garden', name: '菜畦', kind: 'grow' }, { id: 'desk', name: '暗格', kind: 'intel' }],
  catalog: [{ id: 'noodles', name: '面', kind: 'crop', tags: ['菜'] }, { id: 'wine', name: '酒', kind: 'crop', tags: ['酒'] }, { id: 'salve', name: '药', kind: 'crop', tags: ['药'] }],
  factions: [{ name: '甲帮', members: ['客一', '客二'], likes: ['药'], rep: 30 }], cast: [{ name: '甲', initialBond: 0, stats: { wits: 20 } }],
  tastes: { 客一: { likes: ['菜'], shuns: ['酒', '菜'] }, 空的: {} },
  vips: [{ id: 'old', name: '老人', looks: ['腿不好', '看了看酒坛'], want: { tag: '酒' }, gives: [{ id: 'fame', size: 'small' }], bulk: '酒', told: '他喝了。\n走了。', toldLose: '他没喝。' }, { id: 'none', name: '不知道要什么', looks: ['…'] }],
}
const BOOK = cleanSimBook(RAW)
const S = { seedBase: 's' }
const there = ['客一', '客二'].map(name => ({ name, faction: BOOK.factions[0].id }))
const fresh = (change = {}) => Object.assign(startSimState(BOOK, null, S), { guests: there.map(one => ({ ...one })) }, change)
const play = (sim, ops) => applySimOps(sim, BOOK, ops, S)

test('what a card writes is cleaned, once or twice the same; nobody both likes and shuns one thing', () => {
  assert.deepEqual(cleanSimBook(BOOK), BOOK)
  assert.deepEqual(BOOK.tastes, { 客一: { likes: ['菜'], shuns: ['酒'] } })
  assert.deepEqual(BOOK.vips.map(one => one.id), ['old'])
  assert.deepEqual(['菜', '酒', '药'].map(tag => goesDown(BOOK, '客一', [tag])), ['liked', 'shunned', ''])
  assert.equal(goesDown(BOOK, '客二', ['药']), 'liked', 'one not written of likes what their side does')
})

test('not known until it is found out: the first talk always brings something, so does what they are served', () => {
  const sim = fresh()
  assert.deepEqual(unknownOf(sim, BOOK, '客一'), ['likes', 'shuns'])
  const { sim: talked, notes } = play(sim, [{ op: 'chat', who: '客一' }])
  assert.deepEqual(talked.known, { 客一: ['likes'] })
  assert.match(notes[0], /爱吃菜/)
  const { sim: served, notes: said } = play(sim, [{ op: 'serve', who: '客一', itemId: 'wine' }])
  assert.deepEqual(served.known, { 客一: ['shuns'] })
  assert.match(said[0], /忌口/)
  const fine = play(sim, [{ op: 'serve', who: '客一', itemId: 'noodles' }]).sim
  assert.ok(served.bonds.客一 < (fine.bonds.客一 ?? 0))
  assert.ok(served.funds - sim.funds < fine.funds - sim.funds)
  assert.equal(served.rep[BOOK.factions[0].id], sim.rep[BOOK.factions[0].id])
  assert.equal(knowsTaste(sim, { ...BOOK, tastes: undefined }, '客一', 'likes'), true, 'a card that keeps nothing back')
})

test('good ears behind the counter know one thing of whoever comes in', () => {
  const next = ops => play(fresh(), [...ops, { op: 'open_day' }]).sim
  assert.deepEqual(Object.keys(next([]).known ?? {}), [])
  const heard = next([{ op: 'assign', slotId: 'desk', who: '甲' }])
  assert.ok(heard.guests.length)
  for (const guest of heard.guests) assert.ok(heard.known[guest.name].length >= 1)
})

test('once a season one without a name: what they want pays, with half the store bought up; anything else costs nothing', () => {
  const days = Array.from({ length: 28 }, (_, i) => i + 1).filter(day => vipNow(fresh({ day }), BOOK, 's'))
  assert.equal(days.length, 2)
  assert.ok(days[0] >= 5 && days[0] <= 10 && days[1] >= 19)
  const sim = fresh({ day: days[0] })
  const { sim: right, notes } = play(sim, [{ op: 'treat', itemId: 'wine' }, { op: 'treat', itemId: 'wine' }])
  assert.equal(right.stock.find(pile => pile.itemId === 'wine').count, 4, 'one drunk, half of the rest bought')
  assert.deepEqual([right.vipCame.ok, right.vipCame.effects.map(one => one.id), right.funds > sim.funds], [true, ['fame', 'money'], true])
  assert.match(notes[0], /正中 TA 的心思.*他喝了。\n走了。/s)
  const wrong = play(sim, [{ op: 'treat', itemId: 'noodles' }]).sim
  assert.deepEqual([wrong.vipCame.ok, wrong.funds, vipNow(wrong, BOOK, 's')], [false, sim.funds, null])
  assert.equal(vipNow({ ...right, day: days[1] }, BOOK, 's'), null, 'nobody comes twice')
})

test('a board from before knows nothing yet', () => {
  const old = simStateOf(BOOK, { ...fresh(), known: 'x', vips: [], vipCame: 3 }, null, S)
  assert.deepEqual([old.known, old.vips, old.vipCame], [{}, undefined, undefined])
})

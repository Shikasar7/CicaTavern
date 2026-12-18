// 四季的席面 (web/shared/sim/feasts.js): a table laid piece by piece for a day of the season.
import test from 'node:test'
import assert from 'node:assert/strict'
import { cleanSimBook } from '../web/shared/sim/archetypes.js'
import { applySimOps, startSimState, simStateOf } from '../web/shared/sim/engine.js'
import { dishChoices, feastNow, laidOn } from '../web/shared/sim/feasts.js'
import { footfallOf } from '../web/shared/sim/patrons.js'
import { agendaOf } from '../web/shared/sim/calendar.js'
import { dueToday } from '../web/shared/sim/next.js'

const RAW = {
  level: 'on', archetype: 'estate', startFunds: 9000, goals: { enabled: false }, features: { counter: false, orders: false },
  production: { start: [{ item: 'noodles', count: 20 }, { item: 'wine', count: 12 }] }, patrons: { base: 10, kinds: [{ id: 'diner', name: '食客', wants: ['菜'] }] },
  slots: [{ id: 'hall', name: '大堂', kind: 'service' }, { id: 'garden', name: '菜畦', kind: 'grow' }],
  catalog: [{ id: 'noodles', name: '阳春面', kind: 'crop', tier: 'cheap', days: 1, tags: ['菜'] }, { id: 'wine', name: '酒', kind: 'crop', tier: 'normal', days: 1, tags: ['酒'] }],
  materials: [{ id: 'iron', name: '粗铁' }], relics: [{ id: 'a', name: '旧招牌' }, { id: 'ring', name: '柳圈', gift: true }], cast: [{ name: '甲', initialBond: 0 }],
  feasts: [
    { id: 'spring', name: '春社宴', day: 12, menu: [{ item: '阳春面', count: 3 }, { tag: '酒', count: 2 }, { tag: '菜', count: 1, star: 3 }, { tag: '没有的', count: 1 }, { any: true, count: 1 }], gives: [{ id: 'relic', relic: 'ring' }], some: [{ id: 'fame', size: 'medium' }] },
    { id: 'summer', name: '纳凉宴', day: 26, menu: [{ any: true, count: 1 }, { any: true, count: 1 }], gives: [{ id: 'fame', size: 'small' }] },
    { id: 'short', name: '只有一样的', day: 30, menu: [{ any: true, count: 1 }] },
  ],
}
const BOOK = cleanSimBook(RAW)
const S = { seedBase: 'e' }
const fresh = (change = {}) => Object.assign(startSimState(BOOK, null, S), change)
const play = (sim, ops) => applySimOps(sim, BOOK, ops, S)
const lay = (dish, itemId, id = 'spring') => ({ op: 'lay', id, dish, itemId })
const star = sim => { sim.stock.push({ itemId: 'noodles', name: '阳春面', star: 3, price: 30, tags: ['菜'], traitMult: 1, count: 1 }); return sim }

test('what a card writes is cleaned, once or twice the same; a dish of nothing the house has is left out', () => {
  assert.deepEqual(cleanSimBook(BOOK), BOOK)
  assert.deepEqual(BOOK.feasts.map(one => [one.id, one.menu.length]), [['spring', 4], ['summer', 2]])
})

test('made known with its season, one at a time, and on the calendar', () => {
  assert.equal(feastNow(fresh(), BOOK).feast.id, 'spring')
  assert.equal(feastNow(fresh({ day: 13 }), BOOK), null, 'the next is not known yet')
  assert.equal(feastNow(fresh({ day: 15 }), BOOK).left, 12)
  assert.ok(agendaOf(fresh(), BOOK, S).some(item => item.kind === 'feast' && item.day === 12))
  assert.equal(dueToday(fresh({ day: 4 }), BOOK)?.what === 'feast', false)
})

test('a dish is put by out of the store for good, and only what will do for it', () => {
  const sim = star(fresh())
  sim.stock.push({ itemId: 'iron', name: '粗铁', star: 1, price: 5, tags: ['杂货'], traitMult: 1, count: 9 })
  const { feast } = feastNow(sim, BOOK)
  assert.deepEqual(dishChoices(sim, BOOK, feast.menu[3]).map(one => one.name), ['阳春面', '酒'], 'never a 材料')
  const { sim: put, dropped } = play(sim, [lay(0, 'noodles'), lay(0, 'noodles'), lay(1, 'noodles'), lay(2, 'noodles')])
  assert.deepEqual(dropped.map(op => op.dish), [0, 1])
  assert.deepEqual(laidOn(put, feast).map(one => one.laid?.star ?? 0), [1, 0, 3, 0])
  assert.equal(put.stock.filter(pile => pile.itemId === 'noodles').reduce((sum, pile) => sum + pile.count, 0), 17)
  assert.deepEqual(simStateOf(BOOK, put, null, S).feasts, put.feasts)
})

test('its day: all of it, one short, or nothing come of it; and the house is fuller with the table laid', () => {
  const day = (...dishes) => play(star(fresh({ day: 12 })), dishes)
  const all = [lay(0, 'noodles'), lay(1, 'wine'), lay(2, 'noodles'), lay(3, 'wine')]
  const laid = day(...all).sim
  assert.equal(footfallOf(laid, BOOK, 'e').why.find(one => one.id === 'feast').n, 1.3)
  const feast = ops => play(star(fresh({ day: 12 })), [...ops, { op: 'open_day' }]).sim
  const full = feast(all)
  assert.deepEqual([full.lastReport.feast.came, full.lastReport.feast.effects, full.unlockedRelics.includes('ring')], ['all', [{ id: 'relic', name: '柳圈' }], true])
  const most = feast(all.slice(0, 3))
  assert.deepEqual([most.lastReport.feast.came, most.lastReport.feast.effects[0].id], ['most', 'fame'])
  const none = feast(all.slice(0, 1))
  assert.deepEqual([none.lastReport.feast.came, none.lastReport.feast.effects], ['none', []])
  assert.equal(feastNow(full, BOOK), null)
  assert.equal(dueToday(day(all[0]).sim, BOOK).what, 'feast')
})

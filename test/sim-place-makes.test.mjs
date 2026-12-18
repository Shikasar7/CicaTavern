// What each 培育 place grows is the card's to say (`makes`): 酒窖 its wine, 菜畦 the rest (user 2026-12-17: 为什么菜地能
// 酿酒，酒窖能种菜). A card that says nothing keeps every crop at every such place.
import test from 'node:test'
import assert from 'node:assert/strict'
import { cleanSimBook } from '../web/shared/sim/archetypes.js'
import { applySimOps, startSimState } from '../web/shared/sim/engine.js'
import { makeable } from '../web/shared/sim/yield.js'

const RAW = {
  level: 'on', archetype: 'estate', startFunds: 800, moneyScale: 0.02, words: { venue: '客栈', money: '两', openBtn: '打烊' }, length: 28,
  production: { perPlot: 2 },
  slots: [
    { id: 'hall', name: '大堂', kind: 'service' },
    { id: 'garden', name: '菜畦', kind: 'grow', makes: ['菜', '粮'] },
    { id: 'cellar', name: '酒窖', kind: 'grow', makes: ['酒', '', '酒'] },
    { id: 'field', name: '荒地', kind: 'grow' },
    { id: 'kitchen', name: '后厨', kind: 'craft' },
  ],
  catalog: [
    { id: 'greens', name: '青菜', kind: 'crop', tier: 'cheap', days: 1, tags: ['菜'] },
    { id: 'grain', name: '高粱', kind: 'crop', tier: 'normal', days: 2, tags: ['粮'] },
    { id: 'must', name: '新酿', kind: 'crop', tier: 'fine', days: 4, tags: ['酒'] },
    { id: 'noodles', name: '阳春面', kind: 'product', tier: 'cheap', days: 1, from: 'greens', tags: ['菜'] },
  ],
  cast: [{ name: '甲' }],
}
const BOOK = cleanSimBook(RAW)
const def = id => BOOK.slots.find(slot => slot.id === id)
const names = id => makeable(null, BOOK, def(id)).map(item => item.name)

test('a place grows only what its card says it does', () => {
  assert.deepEqual(def('cellar').makes, ['酒'], 'kept clean: each said once, nothing empty')
  assert.equal(def('hall').makes, undefined)
  assert.deepEqual(names('garden'), ['青菜', '高粱'])
  assert.deepEqual(names('cellar'), ['新酿'])
  assert.deepEqual(names('field'), ['青菜', '高粱', '新酿'], 'none said: every crop')

  const sim = startSimState(RAW)
  const wrong = applySimOps(sim, RAW, [{ op: 'order', slotId: 'garden', itemId: 'must' }, { op: 'order', slotId: 'cellar', itemId: 'greens' }])
  assert.equal(wrong.done.length, 0, 'wine in the garden and greens in the cellar are not taken')
  const right = applySimOps(sim, RAW, [{ op: 'order', slotId: 'cellar', itemId: 'must' }])
  assert.equal(right.sim.slots.find(slot => slot.id === 'cellar').order.itemId, 'must')
})

test('a 单子 put on before the card said what a place makes is taken off, and the place asks for a new one', () => {
  const sim = startSimState(RAW)
  const garden = sim.slots.find(slot => slot.id === 'garden')
  garden.order = { itemId: 'must' }
  garden.status = 'idle'
  const after = applySimOps(sim, RAW, [{ op: 'assign', slotId: 'garden', who: '甲' }]).sim.slots.find(slot => slot.id === 'garden')
  assert.equal(after.order, undefined)
  assert.equal(after.stalled, undefined)
})

// The same for a 加工 place (user 2026-12-18: 药房怎么能做饭): the 后厨 cooks, the 药房 makes medicine.
test('a 加工 place makes only its own things', () => {
  const raw = {
    ...RAW,
    slots: [
      { id: 'hall', name: '大堂', kind: 'service' },
      { id: 'garden', name: '菜畦', kind: 'grow' },
      { id: 'kitchen', name: '后厨', kind: 'craft', makes: ['菜', '酒'] },
      { id: 'pharmacy', name: '药房', kind: 'craft', makes: ['药'] },
    ],
    catalog: [
      ...RAW.catalog,
      { id: 'herbs', name: '草药', kind: 'crop', tier: 'cheap', days: 2, tags: ['药'] },
      { id: 'salve', name: '金创药', kind: 'product', tier: 'cheap', days: 1, from: 'herbs', tags: ['药'] },
      { id: 'soup', name: '当归老汤', kind: 'product', tier: 'fine', days: 3, from: 'herbs', tags: ['药', '菜'] },
    ],
  }
  const book = cleanSimBook(raw)
  const at = id => makeable(null, book, book.slots.find(slot => slot.id === id)).map(item => item.name)
  assert.deepEqual(at('kitchen'), ['阳春面', '当归老汤'])
  assert.deepEqual(at('pharmacy'), ['金创药', '当归老汤'], 'a thing with both tags goes at both')
  const sim = startSimState(raw)
  for (const slot of sim.slots) slot.unlocked = true
  assert.equal(applySimOps(sim, raw, [{ op: 'order', slotId: 'pharmacy', itemId: 'noodles' }]).done.length, 0, 'no noodles at the 药房')
  assert.equal(applySimOps(sim, raw, [{ op: 'order', slotId: 'kitchen', itemId: 'salve' }]).done.length, 0, 'no 金创药 at the 后厨')
})

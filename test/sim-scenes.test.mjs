// 场景 (web/shared/sim/places.js): a venue on more than one picture, one opened by a 地契 — which place hangs where, what a
// shut one waits for, and that none of it changes what a day comes to.
import test from 'node:test'
import assert from 'node:assert/strict'
import { cleanSimBook } from '../web/shared/sim/archetypes.js'
import { applySimOps, startSimState } from '../web/shared/sim/engine.js'
import { artOf, crowded, placesAt, sceneAt, scenesNow, scenesOn, spotsAt } from '../web/shared/sim/places.js'
import { sceneOf, spotsOf } from '../web/shared/sim/look.js'

const RAW = {
  level: 'on', archetype: 'estate', startFunds: 9000,
  endings: [{ id: 'kept', name: '店还在', when: { debt: 'paid' } }, { id: 'lost', name: '易主', kind: 'bad', when: { debt: 'owed', minDay: 49 } }],
  debt: { name: '赎店', to: '当铺', total: 99, due: 49 },
  production: {}, patrons: { base: 10, kinds: [{ id: 'diner', name: '食客', wants: ['菜'] }] },
  deeds: [
    { id: 'back', name: '后院', cost: 2000, first: true, opens: { plots: { garden: 4 }, slots: ['forge'] } },
    { id: 'front', name: '临街铺面', cost: 3000, after: ['back'], opens: { guests: 3 } },
  ],
  slots: [
    { id: 'hall', name: '大堂', kind: 'service', at: [40, 40], tall: [50, 30] },
    { id: 'garden', name: '菜畦', kind: 'grow', scene: 'yard', at: [30, 55], tall: [30, 50], before: { at: [34, 59], tall: [40, 65] } },
    { id: 'forge', name: '铁匠炉', kind: 'craft', unlocked: false, unlockCost: 500, scene: 'yard', at: [10, 40] },
  ],
  catalog: [{ id: 'greens', name: '青菜', kind: 'crop', tier: 'cheap', days: 1, tags: ['菜'] }],
  cast: [{ name: '甲', initialBond: 0 }],
}
const SCENES = [
  { id: 'hall', name: '前堂', deed: 'back' },
  { id: 'yard', name: '后院', deed: 'back', line: '门开了' },
  { id: 'street', name: '临街', deed: 'front', doors: [{ what: 'wall', name: '悬赏墙', at: [60, 70], tall: [200, 'x'] }, { what: 'nowhere', name: '哪儿' }, { what: 'road' }] },
]
const BOOK = cleanSimBook({ ...RAW, scenes: SCENES })
const PLAIN = cleanSimBook(RAW)
const S = { seedBase: 'p' }
const start = book => startSimState(book, null, S)
const buy = (sim, ...ids) => applySimOps(sim, BOOK, ids.map(id => ({ op: 'redeem', id })), S).sim

test('what a card writes is cleaned, once or twice the same; a card without them has nothing of it', () => {
  assert.deepEqual(cleanSimBook(BOOK), BOOK)
  assert.deepEqual(BOOK.scenes, [
    { id: 'hall', name: '前堂' },
    { id: 'yard', name: '后院', deed: 'back', line: '门开了' },
    { id: 'street', name: '临街', deed: 'front', doors: [{ what: 'wall', name: '悬赏墙', at: [60, 70] }] },
  ])
  assert.deepEqual([scenesOn(PLAIN), 'scenes' in PLAIN, PLAIN.slots.some(slot => slot.scene || slot.before)], [false, false, false])
  // One alone is none; a place said to be on a picture there is not stays on the first.
  assert.equal(scenesOn(cleanSimBook({ ...RAW, scenes: SCENES.slice(0, 1) })), false)
  const odd = cleanSimBook({ ...RAW, scenes: SCENES.slice(0, 2), slots: RAW.slots.map(slot => ({ ...slot, scene: 'attic' })) })
  assert.equal(odd.slots.some(slot => slot.scene), false)
  // One that waits for a 地契 there is not would never open: it is open.
  const loose = cleanSimBook({ ...RAW, scenes: [SCENES[0], { ...SCENES[1], deed: 'nowhere' }] })
  assert.deepEqual(scenesNow(start(loose), loose).map(one => one.open), [true, true])
})

test('a place hangs on the first picture until its own opens, and goes over with the 地契', () => {
  const sim = start(BOOK)
  assert.deepEqual(scenesNow(sim, BOOK).map(one => [one.scene.id, one.open, one.cost, one.before]), [['hall', true, 0, []], ['yard', false, 2000, []], ['street', false, 3000, ['后院']]])
  assert.deepEqual([sceneAt(sim, BOOK, 'garden'), placesAt(sim, BOOK, 'hall')], ['hall', ['hall', 'garden']])
  assert.deepEqual([spotsAt(sim, BOOK, 'hall').garden, spotsAt(sim, BOOK, 'hall', true).garden], [[34, 59], [40, 65]])
  assert.deepEqual(Object.keys(spotsAt(sim, BOOK, 'hall', false, { settled: true })), ['hall'])

  const after = buy(sim, 'back')
  assert.deepEqual([sceneAt(after, BOOK, 'garden'), placesAt(after, BOOK, 'hall'), placesAt(after, BOOK, 'yard')], ['yard', ['hall'], ['garden', 'forge']])
  assert.deepEqual([spotsAt(after, BOOK, 'yard').garden, spotsAt(after, BOOK, 'yard', true).garden, spotsAt(after, BOOK, 'hall').garden], [[30, 55], [30, 50], undefined])
  assert.deepEqual(scenesNow(buy(after, 'front'), BOOK).map(one => one.open), [true, true, true])
})

test('the first picture is the whole venue’s while others’ places are put up on it, and its own once they have gone', () => {
  const book = cleanSimBook({ ...RAW, scenes: SCENES, slots: RAW.slots.map(slot => (slot.id === 'hall' ? { ...slot, before: { at: [44, 47] } } : slot)) })
  assert.deepEqual(cleanSimBook(book), book)
  const sim = start(book), after = applySimOps(sim, book, [{ op: 'redeem', id: 'back' }], S).sim, [hall, yard] = book.scenes
  assert.deepEqual([crowded(sim, book), artOf(sim, book, hall), artOf(sim, book, yard)], [true, '', '后院'])
  assert.deepEqual([crowded(after, book), artOf(after, book, hall)], [false, '前堂'])
  assert.deepEqual([spotsAt(sim, book, 'hall').hall, spotsAt(sim, book, 'hall', true).hall, spotsAt(after, book, 'hall').hall], [[44, 47], [50, 30], [40, 40]])
})

test('with one picture everything hangs where it did; with several a day comes to the same', () => {
  assert.deepEqual(spotsAt(start(PLAIN), PLAIN, '', true), spotsOf(PLAIN, true))
  const day = book => applySimOps(start(book), book, [{ op: 'assign', slotId: 'garden', who: '甲' }, { op: 'order', slotId: 'garden', itemId: 'greens' }, { op: 'redeem', id: 'back' }, { op: 'open_day' }], S).sim
  assert.deepEqual(day(BOOK), day(PLAIN))
})

test('a picture is drawn for by its name, and the venue’s stands in for one that is not', () => {
  const having = (...names) => name => (names.includes(name) ? `/${name}` : '')
  assert.equal(sceneOf(BOOK, 'autumn', 'night', having('店景·秋夜', '店景·后院·秋夜', '店景·后院'), false, '后院').src, '/店景·后院·秋夜')
  assert.deepEqual(sceneOf(BOOK, 'autumn', 'night', having('店景·秋夜', '店景·后院'), false, '后院'), { src: '/店景·后院', season: false, dim: true, tall: false })
  assert.equal(sceneOf(BOOK, 'autumn', 'night', having('店景·秋夜·竖', '店景·后院·竖', '店景·后院'), true, '后院').src, '/店景·后院·竖')
  assert.equal(sceneOf(BOOK, 'autumn', 'night', having('店景·秋夜'), false, '临街').src, '/店景·秋夜')
})

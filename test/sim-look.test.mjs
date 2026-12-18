// 店景: where each sign hangs and which picture goes with the season and the time of day (shared/sim/look.js).
import test from 'node:test'
import assert from 'node:assert/strict'
import { access } from 'node:fs/promises'
import { cleanSimBook, SIM_ARCHETYPES } from '../web/shared/sim/archetypes.js'
import { SPLIT, cleanLayout, cleanSpot, faceNames, sceneNames, sceneOf, spotsOf } from '../web/shared/sim/look.js'

test('a place is kept as two numbers inside the picture, anything else is dropped', () => {
  assert.deepEqual(cleanSpot([17.54, 33]), [17.5, 33])
  assert.deepEqual(cleanSpot([-5, 400]), [3, 94])
  for (const bad of [null, 'x', [1], [1, 'a'], { x: 1 }]) assert.equal(cleanSpot(bad), null)
  const book = cleanSimBook({ level: 'on', archetype: 'estate', slots: [{ id: 'hall', name: '大堂', kind: 'service', unlocked: true, at: [40, 50] }, { id: 'well', name: '井', kind: 'grow', unlocked: true, at: 'here' }] })
  assert.deepEqual(book.slots.map(slot => slot.at), [[40, 50], undefined])
})

test('every 底子 has a spot of its own for each of its places, and a picture by day and by night', async () => {
  for (const archetype of SIM_ARCHETYPES) {
    const book = cleanSimBook({ level: 'on', archetype })
    const spots = Object.values(spotsOf(book))
    assert.equal(spots.length, book.slots.length)
    assert.equal(new Set(spots.map(String)).size, spots.length, archetype)
    for (const time of ['day', 'night']) await access(new URL(`../web${sceneOf(book, 'spring', time, () => '').src}`, import.meta.url))
  }
})

test('a place the card puts somewhere keeps the others off it', () => {
  const book = cleanSimBook({ level: 'on', archetype: 'estate' })
  const taken = spotsOf(book)[book.slots[0].id]
  book.slots[1].at = [taken[0] + 2, taken[1] + 2]
  const spots = spotsOf(book)
  assert.deepEqual(spots[book.slots[1].id], book.slots[1].at)
  assert.notDeepEqual(spots[book.slots[0].id], taken)
})

test("a card's closest picture is taken: season and time, then season, then time, then the only one", () => {
  const having = (...names) => name => (names.includes(name) ? `/${name}` : '')
  assert.deepEqual(sceneOf({}, 'winter', 'night', having('店景·冬夜', '店景')), { src: '/店景·冬夜', season: true, dim: false, tall: false })
  assert.deepEqual(sceneOf({}, 'winter', 'night', having('店景·冬', '店景·夜')), { src: '/店景·冬', season: true, dim: true, tall: false })
  assert.deepEqual(sceneOf({}, 'winter', 'night', having('店景·夜', '店景')), { src: '/店景·夜', season: false, dim: false, tall: false })
  assert.deepEqual(sceneOf({}, 'winter', 'night', having('店景')), { src: '/店景', season: false, dim: true, tall: false })
  assert.deepEqual(sceneOf({}, 'winter', 'day', having('venue·winter day')), { src: '/venue·winter day', season: true, dim: false, tall: false })
  assert.equal(sceneOf({ archetype: 'farm' }, 'winter', 'night', () => '').src, '/sim-art/farm-night.webp')
  assert.equal(sceneNames('spring', 'day').length, 8)
  assert.deepEqual(faceNames('白缨'), ['头像·白缨', 'face·白缨'])
})

test('an upright screen has upright pictures: the card\'s own (·竖), else its wide one, else the app\'s, the signs where `tall` says', async () => {
  const having = (...names) => name => (names.includes(name) ? `/${name}` : '')
  assert.deepEqual(sceneOf({}, 'spring', 'day', having('店景·春日', '店景·春·竖'), true), { src: '/店景·春·竖', season: true, dim: false, tall: true })
  assert.equal(sceneOf({}, 'spring', 'day', having('店景·春日'), true).tall, false)
  assert.deepEqual(sceneOf({ archetype: 'pawn' }, 'spring', 'night', () => '', true), { src: '/sim-art/pawn-tall-night.webp', season: false, dim: false, tall: true })
  const book = cleanSimBook({ level: 'on', archetype: 'estate', slots: [{ id: 'hall', name: '大堂', kind: 'service', unlocked: true, at: [40, 50], tall: [52, 36] }, { id: 'well', name: '井', kind: 'grow', unlocked: true, at: [10, 20] }] })
  assert.deepEqual(spotsOf(book, true).hall, [52, 36])
  assert.notDeepEqual(spotsOf(book, true).well, [10, 20])
})

test('上下 or 并列 as kept on the device: what it does not know is 上下, and neither side is squeezed out', () => {
  assert.deepEqual(cleanLayout(null), { way: 'stack', split: SPLIT.usual })
  assert.deepEqual(cleanLayout({ way: 'above', split: 'x' }), { way: 'stack', split: SPLIT.usual })
  assert.deepEqual(cleanLayout({ way: 'beside', split: 44.6 }), { way: 'beside', split: 45 })
  assert.deepEqual([cleanLayout({ split: 3 }).split, cleanLayout({ split: 99 }).split], [SPLIT.least, SPLIT.most])
})

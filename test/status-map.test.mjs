// The map editor's working-out (web/shared/status-map.js) and which pin a name means (web/shared/status.js): no page.
import assert from 'node:assert/strict'
import test from 'node:test'
import { MAP_PLACES, cleanMap, cleanStatusSpec, isAt, laidOut, placeFor, spotFor } from '../web/shared/status.js'
import { NO_PICTURE, arranged, asLines, crowded, freeSpot, mapScene, mapSceneLost, pasted, renamed, untangled } from '../web/shared/status-map.js'
import { normalizeCard } from '../server/cards.mjs'
import { readStatus, statusLines } from '../server/forge/status.mjs'

const place = (name, x, y, more = {}) => ({ name, x, y, ...more })
const spots = (...names) => names.map(name => ({ name, facts: [] }))
const spotsOf = places => places.map(({ name, x, y }) => [name, x, y])
const PORT = ['北岸防区：苇塘渔港', '北岸防区：潮声集市', '北岸防区：青草药铺', '北岸防区：铁砧工场', '暮钟伯爵领：白鹭盐田', '暮钟伯爵领：钟楼广场', '卡斯特拉王国：王都', '卡斯特拉王国：枫叶驿站', '旧矿道', '灯塔', '鱼市', '旧城门', '水晶溶洞', '观星台']

test('a name means the pin called so; only with none, the first that holds it or is held by it', () => {
  const places = [place('北岸码头', 10, 10), place('北岸', 50, 50), place('深谷遗迹第二层·水晶溶洞', 80, 80)]
  assert.equal(placeFor(places, '北岸').name, '北岸')
  assert.equal(placeFor(places, '水晶溶洞').name, '深谷遗迹第二层·水晶溶洞')
  assert.equal(placeFor(places.slice(0, 1), '北岸').name, '北岸码头', 'as before where none is called so')
  assert.equal(placeFor(places, ''), undefined)
  // 北岸 is known: its own pin lights, not 北岸码头 beside it.
  const known = spots('北岸', '水晶溶洞')
  assert.deepEqual(places.map(one => spotFor(places, known, one)?.name), [undefined, '北岸', '水晶溶洞'])
  assert.equal(spotFor(places.slice(0, 1), known, places[0]).name, '北岸', 'as before where none is called so')
  // Who is where, and the player: the same.
  assert.deepEqual(places.map(one => isAt(places, '北岸', one)), [false, true, false])
  assert.deepEqual(places.map(one => isAt(places, '水晶溶洞', one)), [false, false, true])
  assert.equal(isAt(places, '', places[0]), false)
  assert.ok(isAt(places, '码头边的货栈', undefined, '码头边的货栈'), 'off the map')
})

test('a place renamed answers to the names it had, till another is called so', () => {
  const places = renamed([place('旧渔港', 78, 24, { zone: '北岸' }), place('灯塔', 5, 5)], 0, ' 苇塘渔港 ')
  assert.deepEqual(places[0], { name: '苇塘渔港', zone: '北岸', x: 78, y: 24, aliases: ['旧渔港'] })
  assert.equal(placeFor(places, '旧渔港').name, '苇塘渔港')
  assert.equal(spotFor(places, spots('旧渔港'), places[0]).name, '旧渔港')
  const both = [...places, place('旧渔港', 40, 40)]
  assert.equal(placeFor(both, '旧渔港'), both[2])
  assert.equal(spotFor(both, spots('旧渔港'), both[0]), undefined)
  // Back to what it was called: no name of its own among the old ones.
  assert.deepEqual(renamed(places, 0, '旧渔港')[0].aliases, ['苇塘渔港'])
  // One never saved keeps no trace of 新地点; a name taken, none, or too long is refused.
  assert.equal(renamed([place('新地点', 1, 1)], 0, '鱼市', { known: false })[0].aliases, undefined)
  for (const name of ['灯塔', '  ', '长'.repeat(41)]) assert.equal(renamed(places, 0, name), null)
})

test('what is kept of a map: locks, old names and the picture picked; a change of any of them reads as one', () => {
  const raw = { places: [{ name: '灯塔', x: 5, y: 5, locked: true, aliases: ['灯塔', '老灯塔', '老灯塔', 3, ''] }, { name: '鱼市', locked: 'yes', aliases: '街市' }], here: '世界.所在', scene: 'abc_12-3' }
  const map = cleanMap(raw)
  assert.deepEqual(map, { places: [{ name: '灯塔', x: 5, y: 5, locked: true, aliases: ['老灯塔'] }, { name: '鱼市' }], here: '世界.所在', scene: 'abc_12-3' })
  assert.deepEqual(cleanMap(map), map)
  assert.equal(cleanMap({ ...raw, scene: '../x' }).scene, undefined)
  const spec = cleanStatusSpec({ map, fields: [{ path: '地图', show: 'map' }] })
  const lines = statusLines(spec)
  const other = change => statusLines({ ...spec, map: { ...map, ...change } })
  const first = change => other({ places: [{ ...map.places[0], ...change }, map.places[1]] })
  for (const changed of [first({ zone: '港口' }), first({ short: '塔' }), first({ locked: undefined }), first({ aliases: undefined }), first({ x: 6 }), other({ scene: 'none' }), other({ here: undefined })]) assert.notEqual(changed, lines)
})

test('a model changing the bar and saying nothing of the map leaves it as it was put', () => {
  const card = normalizeCard({ spec: 'chara_card_v2', data: { name: '雾港', first_mes: '嗨' } })
  card.statusBar = cleanStatusSpec({ title: '雾港', map: { places: [place('灯塔', 5, 5, { locked: true })], scene: 'abc' }, fields: [{ path: '地图', show: 'map' }, { path: '心情', show: 'text' }] })
  const [kept] = readStatus('<status_bar>{"title":"新雾港","fields":[{"path":"地图","show":"map"}]}</status_bar>', card)
  assert.deepEqual(kept.spec.map, card.statusBar.map)
  const [gone] = readStatus('<status_bar>{"fields":[{"path":"心情","show":"text"}]}</status_bar>', card)
  assert.equal(gone.spec.map, undefined)
})

test('the picture: the one picked, else the one called 地图, or none when asked for none', () => {
  const scenes = [{ id: 'a', name: '灯塔', file: 'a.png' }, { id: 'b', name: ' 世界地图 ', file: 'b.png' }, { id: 'c', name: '地图', file: '' }]
  assert.equal(mapScene(scenes, null).id, 'b')
  assert.equal(mapScene(scenes, { scene: 'a' }).id, 'a')
  assert.equal(mapScene(scenes, { scene: NO_PICTURE }), null)
  assert.equal(mapScene(scenes, { scene: 'gone' }).id, 'b')
  assert.equal(mapScene(null, { scene: 'a' }), null)
  assert.deepEqual([undefined, 'a', 'c', 'gone', NO_PICTURE].map(scene => mapSceneLost(scenes, { scene })), [false, false, true, true, false])
})

test('pins that run into each other are found, and moved aside with the rest left where they are', () => {
  const places = [place('白鹭盐田', 50, 50), place('青草药铺', 52, 51), place('灯塔', 10, 10), place('鱼市', 90, 80)]
  assert.deepEqual(crowded(places), [[0, 1]])
  const result = untangled(places)
  assert.deepEqual([result.moved, result.left], [1, 0])
  assert.deepEqual(spotsOf(result.places).filter((_, i) => i !== 1), spotsOf(places).filter((_, i) => i !== 1))
  assert.ok(Math.abs(result.places[1].x - 52) < 20 && Math.abs(result.places[1].y - 51) < 20, 'near where it was')
  assert.deepEqual(spotsOf(places)[1], ['青草药铺', 52, 51], 'what was given is not changed')
  // Locked ones stay: the other moves; both locked, neither does.
  const locked = untangled([places[0], { ...places[1], locked: true }])
  assert.deepEqual([locked.places[1].x, locked.left], [52, 0])
  assert.deepEqual(untangled([{ ...places[0], locked: true }, { ...places[1], locked: true }]), { places: [{ ...places[0], locked: true }, { ...places[1], locked: true }], moved: 0, left: 1 })
  // Forty of them on one spot: an end to it, and no two alike.
  const heap = untangled(Array.from({ length: MAP_PLACES }, (_, i) => place(`地点${i}`, 50, 50)))
  assert.equal(heap.left, 0)
})

test('a list pasted into an empty map stands by zones, no two in each other’s way, up to the most there can be', () => {
  for (const ratio of [16 / 9, 1, 2.2]) {
    const made = pasted([], PORT.join('\n'), { ratio })
    assert.deepEqual([made.added.length, made.places.length], [14, 14])
    assert.equal(made.places[4].zone, '暮钟伯爵领')
    assert.deepEqual(crowded(made.places, ratio), [])
    for (const one of made.places) assert.ok(one.x >= 0 && one.x <= 100 && one.y >= 0 && one.y <= 100)
  }
  const full = arranged(Array.from({ length: MAP_PLACES }, (_, i) => ({ name: `第${i}号地点`, zone: `片区${i % 5}` })))
  assert.deepEqual(crowded(full), [])
  // Around locked ones, which stay.
  const around = arranged([place('王都', 50, 50, { locked: true, zone: '甲' }), place('驿站', 50, 50, { zone: '甲' }), place('矿道', 50, 50)])
  assert.deepEqual([around[0].x, around[0].y], [50, 50])
  assert.deepEqual(crowded(around), [])
})

test('moving one place leaves every other where it is (it made them jump, before)', () => {
  const places = laidOut(PORT.map(line => ({ name: line.split('：').at(-1) })))
  const after = laidOut(places.map((one, i) => (i ? one : { ...one, x: one.x + 1 })))
  assert.deepEqual(spotsOf(after).slice(1), spotsOf(places).slice(1))
})

test('lines pasted over a map: what is there keeps its spot, and nothing is left out unsaid', () => {
  const places = [place('灯塔', 5, 5, { zone: '港口', locked: true }), place('鱼市', 60, 60)]
  const text = ['灯塔', '  ', '集市：鱼市', '旧城门', '旧城门', `${'长'.repeat(41)}`, `${'区'.repeat(17)}：矿道`, '港口：'].join('\n')
  const result = pasted(places, text)
  assert.deepEqual([result.added, result.changed, result.kept, result.repeated, result.over, result.gone], [['旧城门'], ['鱼市'], ['灯塔'], ['旧城门'], [], []])
  assert.equal(result.long.length, 2)
  assert.deepEqual(result.places.slice(0, 2), [places[0], { ...places[1], zone: '集市' }])
  assert.deepEqual(crowded(result.places), [])
  // Forty-five of them: forty go in, the five left are named.
  const many = pasted([], Array.from({ length: 45 }, (_, i) => `甲：地点${i}`).join('\n'))
  assert.deepEqual([many.places.length, many.over], [40, ['甲：地点40', '甲：地点41', '甲：地点42', '甲：地点43', '甲：地点44']])
  // As the whole list: what it leaves out is taken off, and said.
  const whole = pasted(places, '鱼市', { only: true })
  assert.deepEqual([whole.gone, whole.places], [['灯塔'], [places[1]]])
  // Out as lines and in again: nothing changes.
  assert.equal(asLines(places), '港口：灯塔\n鱼市')
  assert.deepEqual(pasted(places, asLines(places), { only: true }).places, places)
})

test('a free spot is near the others of its zone, its name within the map', () => {
  const others = [place('王都', 20, 20, { zone: '甲' }), place('驿站', 90, 90, { zone: '乙' })]
  const spot = freeSpot(others, { name: '王都外城', zone: '甲' })
  assert.ok(Math.hypot(spot.x - 20, spot.y - 20) < 25)
  const long = freeSpot([], { name: '很长很长很长的地名在这里' }, { near: { x: 0, y: 0 } })
  assert.ok(long.x > 7, 'not cut off by the edge')
})

test('panoramic map: add, untangle and arrange even without space for a row', () => {
  const pins = [{ name: '甲', x: 50, y: 50, locked: true }, { name: '乙', x: 50, y: 50 }]
  for (const ratio of [2000 / 100, 100]) {
    const added = freeSpot(pins, { name: '丙' }, { ratio })
    const result = untangled(pins, ratio)
    assert.deepEqual(result.places[0], pins[0])
    assert.equal(result.left, 0)
    for (const pin of [added, ...result.places, ...arranged(pins.map(({ name }) => ({ name })), ratio)]) {
      assert.ok(pin.x >= 0 && pin.x <= 100 && pin.y >= 0 && pin.y <= 100)
    }
  }
})

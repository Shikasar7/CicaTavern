// 场地升级 (web/shared/sim/crew.js, engine.js): five levels, the two ways from the third, and more than one at a place.
import test from 'node:test'
import assert from 'node:assert/strict'
import { cleanSimBook } from '../web/shared/sim/archetypes.js'
import { crewAt, postScore, seatsOf } from '../web/shared/sim/crew.js'
import { applySimOps, daysAt, estimateDailyRevenue, pupilsAt, simStateOf, upgradeCost } from '../web/shared/sim/engine.js'

const BOOK = cleanSimBook({
  level: 'on', archetype: 'estate', startFunds: 5000,
  cast: [['甲', 16], ['乙', 12], ['丙', 8], ['丁', 4]].map(([name, n]) => ({ name, specialty: '茶', stats: { craft: n, host: n, arms: n, wits: n } })),
  slots: [{ id: 'hall', name: '大堂', kind: 'service', unlocked: true }, { id: 'well', name: '菜地', kind: 'grow', unlocked: true }, { id: 'gate', name: '门口', kind: 'guard', unlocked: true }, { id: 'yard', name: '院子', kind: 'train', unlocked: true }],
  catalog: [{ id: 'leaf', name: '茶叶', kind: 'crop', tier: 'cheap', days: 3, tags: ['茶'] }],
})
const board = levels => {
  const sim = { ...simStateOf(BOOK, null, null, { seedBase: 'p' }), ap: 9, funds: 90000 }
  for (const slot of sim.slots) slot.level = levels?.[slot.id] ?? 1
  return sim
}
const run = (sim, ops) => applySimOps(sim, BOOK, ops, { seedBase: 'p' })
const put = (slotId, who, more = {}) => ({ op: 'assign', slotId, who, ...more })
const at = (sim, id) => sim.slots.find(slot => slot.id === id)

test('one at a place, two from level 3, three at 5; the best leads, and where it is full the last gives way', () => {
  assert.deepEqual([1, 2, 3, 4, 5].map(level => seatsOf({ level })), [1, 1, 2, 2, 3])
  assert.deepEqual(crewAt(at(run(board(), [put('hall', '丙'), put('hall', '甲')]).sim, 'hall')), ['甲'])
  const two = run(board({ hall: 3 }), [put('hall', '丙'), put('hall', '甲')]).sim
  assert.deepEqual(crewAt(at(two, 'hall')), ['甲', '丙'])
  assert.deepEqual(crewAt(at(run(two, [put('hall', '乙')]).sim, 'hall')), ['甲', '乙'])
  const moved = run(two, [put('gate', '甲')]).sim
  assert.deepEqual([crewAt(at(moved, 'hall')), crewAt(at(moved, 'gate'))], [['丙'], ['甲']], 'in one place at a time')
  const off = run(two, [put('hall', '甲', { off: true }), put('hall', '乙', { off: true })])
  assert.deepEqual([crewAt(at(off.sim, 'hall')), off.dropped.length], [['丙'], 1])
  assert.deepEqual(crewAt(at(run(two, [put('hall', '')]).sim, 'hall')), [])
})

test('the second and third count for less, and all of them tire and learn', () => {
  const earned = (level, who) => estimateDailyRevenue(run(board({ hall: level }), who.map(name => put('hall', name))).sim, BOOK).steps[0].value
  const [one, two, three] = [['甲'], ['甲', '乙'], ['甲', '乙', '丙']].map(who => earned(5, who))
  assert.ok(one < two && two < three && two - one < one - earned(5, []))
  const watch = who => postScore(run(board({ gate: 5 }), who.map(name => put('gate', name))).sim, BOOK, 'guard')
  assert.ok(watch(['甲', '乙']) > watch(['甲']))
  const after = run(run(board({ hall: 3 }), [put('hall', '甲'), put('hall', '乙')]).sim, [{ op: 'open_day' }]).sim
  assert.deepEqual(['甲', '乙', '丙'].map(name => [after.cast[name].energy, after.staff[name].exp > 0]), [[2, true], [2, true], [3, false]])
})

test('levels cost more as they go, to five; one way of two at the third, for good', () => {
  const costs = [1, 2, 3, 4].map(level => upgradeCost(BOOK, { level }, 1))
  assert.deepEqual(costs.slice(0, 2), [160, 320])
  assert.ok(costs.every((cost, i) => !i || cost > costs[i - 1]))
  const full = run(board(), Array.from({ length: 6 }, () => ({ op: 'upgrade_slot', slotId: 'hall' })))
  assert.deepEqual([at(full.sim, 'hall').level, full.dropped.length], [5, 2])
  assert.equal(run(board({ hall: 2 }), [{ op: 'path', slotId: 'hall', path: 'busy' }]).dropped.length, 1)
  const took = run(board({ hall: 3 }), [{ op: 'path', slotId: 'hall', path: 'wide' }, { op: 'path', slotId: 'hall', path: 'busy' }, { op: 'path', slotId: 'hall', path: 'fine' }])
  assert.deepEqual([at(took.sim, 'hall').path, took.dropped.length], ['busy', 2], 'another kind\'s way is none, and a second is too late')
})

test('what the ways do: more sold or dearer, sooner, more of it, more taught', () => {
  const shown = path => {
    const sim = run(board({ hall: 3 }), [put('hall', '甲')]).sim
    Object.assign(at(sim, 'hall'), { showcase: { itemId: 'leaf', name: '茶叶', star: 1, price: 100, count: 9, tags: ['茶'] }, ...(path ? { path } : {}) })
    return run(sim, [{ op: 'open_day' }]).sim.lastReport.soldItems[0]
  }
  assert.deepEqual([shown('').count, shown('busy').count, shown('fine').count], [2, 4, 1])
  assert.equal(shown('fine').sale, 140)
  assert.deepEqual([daysAt({ level: 1 }, { days: 3 }), daysAt({ level: 4 }, { days: 3 }), daysAt({ level: 4, path: 'quick' }, { days: 3 }), daysAt({ level: 5, path: 'quick' }, { days: 1 })], [3, 2, 1, 1])
  const crop = (level, path) => {
    const sim = board({ well: level })
    Object.assign(at(sim, 'well'), { status: 'ready', itemId: 'leaf', itemName: '茶叶', ...(path ? { path } : {}) })
    return run(sim, [{ op: 'harvest', slotId: 'well' }]).sim.stock.reduce((sum, item) => sum + item.count, 0)
  }
  assert.deepEqual([crop(1), crop(5), crop(5, 'wide')], [2, 3, 4])
  assert.deepEqual([pupilsAt({ level: 1 }), pupilsAt({ level: 5 }), pupilsAt({ level: 5, path: 'drill' })], [1, 3, 4])
})

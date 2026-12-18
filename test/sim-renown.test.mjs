// 默契、招牌菜、品级 (docs/2026-12-15_模拟经营重设计 第 19.4、19.5、19.7 节) and what keeps the takings from running away.
import assert from 'node:assert/strict'
import test from 'node:test'
import { cleanSimBook } from '../web/shared/sim/archetypes.js'
import { applySimOps, crowding, startSimState } from '../web/shared/sim/engine.js'
import { RAPPORT_AT, artsOpen, keeperLearns, keeperNeeds, keeperOf, statOf, daysTogether, rapportAt, rapportOf, workTogether } from '../web/shared/sim/crew.js'
import { MASTER_AT, climbGrade, gradeName, masterWorth, nextGrade, noteMade, rankOpen, relicRoom } from '../web/shared/sim/renown.js'
import { collectSimBonuses } from '../web/shared/sim/effects.js'

const RAW = {
  level: 'on', archetype: 'diner', baseAp: 3, startFunds: 5000,
  slots: [{ id: 'hall', name: '大堂', kind: 'service', baseIncome: 100 }, { id: 'kitchen', name: '后厨', kind: 'craft' }, { id: 'stage', name: '台子', kind: 'service', baseIncome: 60 }],
  catalog: [{ id: 'noodle', name: '面', kind: 'product', cost: 10, price: 40, days: 1, tags: ['热食'] }],
  cast: [{ name: '阿白' }, { name: '阿江' }, { name: '阿钱' }],
  factions: [{ id: 'a', name: '甲帮', members: ['甲一'] }, { id: 'b', name: '乙帮', members: ['乙一'] }],
  pairs: [{ who: ['阿江', '阿白'], level: 1, note: '老搭子' }, { who: ['阿白', '阿钱'], level: -1 }, { who: ['阿白'] }, { who: ['阿白', '阿白'] }],
}
const book = cleanSimBook(RAW)
const together = (sim, ...names) => {
  const hall = sim.slots.find(slot => slot.id === 'hall')
  Object.assign(hall, { level: 5, staff: names[0], aides: names.slice(1) })
  return hall
}

test('默契: a card\'s pairs start further on or at odds, and only two different people are a pair', () => {
  assert.equal(book.pairs.length, 2)
  const sim = startSimState(book)
  assert.equal(rapportOf(sim, book, '阿白', '阿江'), 1)
  assert.equal(rapportOf(sim, book, '阿钱', '阿白'), -1)
  assert.equal(rapportOf(sim, book, '阿钱', '阿江'), 0)
})

test('默契: days side by side bring it on, and a bad week ends in knowing each other', () => {
  const sim = startSimState(book)
  const hall = together(sim, '阿钱', '阿白')
  assert.equal(rapportAt(sim, book, hall).gain, -0.1)
  let ups = []
  for (let day = 0; day < 7; day++) ups = workTogether(sim, book)
  assert.deepEqual(ups.map(up => [up.level, up.mended]), [[1, true]])
  assert.equal(daysTogether(sim, book, '阿白', '阿钱'), RAPPORT_AT[0])
  for (let day = 0; day < 14; day++) ups = workTogether(sim, book)
  assert.equal(ups[0].level, 2)
  assert.equal(rapportAt(sim, book, hall).gain, 0.15)
  sim.cast['阿白'].rest = 2
  assert.deepEqual(workTogether(sim, book), [])
  assert.equal(daysTogether(sim, book, '阿白', '阿钱'), 21)
})

test('招牌: what is made often sells dearer, and only what is made to perfection may hang', () => {
  const sim = startSimState(book)
  assert.equal(masterWorth(sim, 'noodle'), 1)
  assert.equal(noteMade(sim, 'noodle', MASTER_AT[0] - 1), 0)
  assert.equal(noteMade(sim, 'noodle', 1), 1)
  assert.equal(masterWorth(sim, 'noodle'), 1.1)
  assert.equal(applySimOps(sim, book, [{ op: 'signature', itemId: 'noodle' }]).dropped.length, 1)
  noteMade(sim, 'noodle', MASTER_AT[2])
  const hung = applySimOps(sim, book, [{ op: 'signature', itemId: 'noodle' }])
  assert.equal(hung.sim.signature, 'noodle')
  assert.equal(applySimOps(hung.sim, book, [{ op: 'signature', itemId: 'noodle' }]).dropped.length, 1)
})

test('招牌: a harvest is counted', () => {
  const sim = startSimState(book)
  Object.assign(sim.slots.find(slot => slot.id === 'kitchen'), { status: 'ready', itemId: 'noodle', itemName: '面' })
  assert.deepEqual(applySimOps(sim, book, [{ op: 'harvest', slotId: 'kitchen' }]).sim.mastery, { noodle: 1 })
})

test('品级: one step a day, when all it asks is there; what it gives comes with it', () => {
  const sim = startSimState(book)
  assert.equal(climbGrade(sim, book), 0)
  sim.fameLevel = 5
  for (const slot of sim.slots) slot.level = 3
  assert.equal(climbGrade(sim, book), 1)
  assert.equal(relicRoom(sim), relicRoom(null) + 1)
  // The third step asks for a side on good terms.
  assert.deepEqual(nextGrade(sim, book).needs.filter(item => !item.done).map(item => item.id), ['friends'])
  assert.equal(climbGrade(sim, book), 0)
  sim.rep = { a: 40 }
  assert.equal(climbGrade(sim, book), 2)
  assert.equal(collectSimBonuses(sim, book).maxAp, 4)
  assert.equal(gradeName(book, 2), '一方老号')
})

test('品级: a card without sides is not asked for them, and may name the five', () => {
  const plain = cleanSimBook({ ...RAW, factions: [], grades: ['一', '二', '三', '四', '五'] })
  const sim = startSimState(plain)
  assert.deepEqual(nextGrade({ ...sim, grade: 1 }, plain).needs.map(item => item.id), ['fame', 'places'])
  assert.equal(gradeName(plain, 4), '五')
  assert.equal(cleanSimBook({ ...RAW, grades: ['一', '二'] }).grades, undefined)
})

test('乘区: past a full house each further crowd-puller counts for less', () => {
  const crowd = crowding()
  const told = Array.from({ length: 8 }, () => crowd(1.35))
  assert.deepEqual(told.slice(0, 3), [1.35, 1.35, 1.35])
  assert.ok(told[4] < 1.35 && told[7] < told[4])
  assert.equal(crowding()(0.8), 0.8)
})

test('掌柜: learns from the day, places points and picks one 本事 at every fifth level', () => {
  const sim = startSimState(book)
  assert.deepEqual(keeperOf(sim), { exp: 0, level: 1, points: 0, stats: {}, arts: [] })
  assert.equal(keeperLearns(sim, keeperNeeds(1)), 2)
  const raised = applySimOps(sim, book, [{ op: 'raise', stat: 'host', count: 3 }])
  assert.equal(statOf(raised.sim, book, '', 'host'), 11)
  assert.equal(raised.sim.keeper.points, 0)
  assert.equal(applySimOps(raised.sim, book, [{ op: 'raise', stat: 'host', count: 1 }, { op: 'art', art: 'talk' }]).dropped.length, 2)
  let learnt = { ...sim }
  for (let level = 2; level < 5; level++) keeperLearns(learnt, keeperNeeds(level))
  assert.equal(artsOpen(learnt), 1)
  const before = collectSimBonuses(learnt, book).maxAp
  learnt = applySimOps(learnt, book, [{ op: 'art', art: 'early' }, { op: 'art', art: 'talk' }]).sim
  assert.deepEqual(learnt.keeper.arts, ['early'])
  assert.equal(collectSimBonuses(learnt, book).maxAp, before + 1)
})

test('品级 as chapters: a card says what each asks and gives; the rules’ own steps are left out of it', () => {
  const own = cleanSimBook({ ...RAW, grades: [{ name: '小店' }, { name: '有名', asks: [{ id: 'patrons', need: 15 }, { id: 'dragon', need: 1 }], gives: [{ id: 'relic', value: 2 }, { id: 'rank', value: 2 }] }, { name: '老号', asks: [{ id: 'star', need: 4 }], gives: [{ id: 'ap', value: 1 }, { id: 'guest', value: 1 }] }, { name: '以后', volume: 2 }] })
  assert.deepEqual(cleanSimBook(own).grades, own.grades)
  const sim = startSimState(own)
  assert.deepEqual(nextGrade(sim, own).needs, [{ id: 'patrons', need: 15, have: 0, done: false }])
  // What the rules ask is not asked, what they give is not given.
  sim.fameLevel = 10
  for (const slot of sim.slots) slot.level = 5
  assert.equal(climbGrade(sim, own), 0)
  sim.records = { patrons: 15 }
  assert.deepEqual([rankOpen(sim, own), climbGrade(sim, own), rankOpen(sim, own)], [1, 1, 2])
  assert.equal(relicRoom(sim, own), relicRoom(null) + 2)
  assert.equal(collectSimBonuses(sim, own).maxAp, 3)
  Object.values(sim.staff)[0].star = 4
  assert.equal(climbGrade(sim, own), 2)
  assert.equal(collectSimBonuses(sim, own).maxAp, 4)
  assert.equal(nextGrade(sim, own), null)
  assert.deepEqual([gradeName(own, 2), gradeName(own, 3)], ['老号', '以后'])
  assert.equal(rankOpen(sim, book), 99)
})

test('招牌菜: a house that makes by the batch makes many before it makes them well', () => {
  const many = { production: {} }, sim = {}
  assert.deepEqual([30, 60, 110].map(n => noteMade(sim, 'noodle', n, many)), [1, 2, 3])
  assert.equal(masterWorth({ mastery: { noodle: 40 } }, 'noodle', many), 1.06)
})

// 升星 and 交情 (web/shared/sim/rise.js, crew.js bondLift): raising anyone to the top, what it takes and gives, the star a
// 心结 is worth, and what 好感 adds to what they can do.
import test from 'node:test'
import assert from 'node:assert/strict'
import { cleanSimBook } from '../web/shared/sim/archetypes.js'
import { marketOf } from '../web/shared/sim/calendar.js'
import { PEAK_STAR, bondLift, statOf, talkWorth } from '../web/shared/sim/crew.js'
import { applySimOps, resolveSimBook, simStateOf } from '../web/shared/sim/engine.js'
import { collectSimBonuses } from '../web/shared/sim/effects.js'
import { wagesOf } from '../web/shared/sim/endings.js'
import { gainGear } from '../web/shared/sim/gear.js'
import { TOP_STAR, dustFor, raise, riseOf } from '../web/shared/sim/rise.js'
import { levelCapOf, takeOn } from '../web/shared/sim/staff.js'

const BOOK = resolveSimBook({
  level: 'on', archetype: 'estate', words: { dust: '星砂' }, cast: [{ name: '苏绾', initialBond: 60, stats: { craft: 10, host: 14, arms: 8, wits: 9 } }], recruits: [{ name: '阿福', star: 1, lean: 'arms' }],
  gear: [{ id: 'bell', name: '铃铛', slot: 'keep', who: '苏绾', stat: 'host', power: 'crowd' }, { id: 'cup', name: '旧碗', slot: 'keep', who: '阿福', stat: 'arms', power: 'watch' }],
  calendar: [{ id: 'sale', name: '公拍', kind: 'auction', day: 5 }],
})
const board = (more = {}) => ({ ...simStateOf(BOOK, null, null, { seedBase: 'r' }), ...more })
const go = (sim, op) => applySimOps(sim, BOOK, [op], { seedBase: 'r' })
const sum = record => Object.values(record.stats).reduce((all, n) => all + n, 0)

test('a starter can be raised to the top star and through every 突破, paying more the higher they are', () => {
  let sim = board({ dust: 10 })
  sim.staff.苏绾.level = 7
  const was = structuredClone(sim.staff.苏绾)
  assert.deepEqual(riseOf(sim, BOOK, '苏绾'), { to: 'star', cost: 2, have: 10, closeAt: 50, close: true, able: true })
  sim = go(sim, { op: 'ascend', who: '苏绾' }).sim
  assert.equal(sim.dust, 8)
  assert.equal(sim.staff.苏绾.star, 3)
  assert.equal(sum(sim.staff.苏绾) - sum(was), 6)
  assert.equal(sim.staff.苏绾.stats.host, 17, 'most of it where they lean')
  assert.equal(sim.staff.苏绾.points, 6, 'the points a three-star would have had for the levels before')
  assert.equal(levelCapOf(sim.staff.苏绾) - levelCapOf(was), 2)
  for (let i = 0; i < 6; i++) sim = go(sim, { op: 'ascend', who: '苏绾' }).sim
  assert.deepEqual([sim.staff.苏绾.star, sim.staff.苏绾.rank, sim.dust], [TOP_STAR, 5, 0])
  assert.equal(riseOf(sim, BOOK, '苏绾').to, 'peak', 'only the fifth star is left')
  assert.equal(raise(sim, BOOK, '苏绾'), null, 'and that is not had for nothing')
})

test('a fifth star asks for everything at once, and is worth it', () => {
  const sim = board({ core: 1 })
  Object.assign(sim.staff.苏绾, { star: TOP_STAR, rank: 5 })
  const able = () => riseOf(sim, BOOK, '苏绾').able
  assert.deepEqual(riseOf(sim, BOOK, '苏绾').needs.map(need => [need.id, need.done]), [['rank', true], ['bond', false], ['knot', false], ['core', true]])
  assert.equal(go(sim, { op: 'ascend', who: '苏绾' }).dropped.length, 1)
  sim.cast.苏绾.bond = 100
  assert.equal(able(), false, 'nor without the 信物')
  gainGear(sim, BOOK, 'bell')
  assert.equal(able(), true)
  const was = structuredClone(sim.staff.苏绾)
  const done = go(sim, { op: 'ascend', who: '苏绾' }).sim
  const now = done.staff.苏绾
  assert.deepEqual([now.star, now.rank, done.core], [PEAK_STAR, 5, 0])
  assert.equal(sum(now) - sum(was), 30)
  assert.equal(levelCapOf(now) - levelCapOf(was), 4)
  assert.equal(riseOf(done, BOOK, '苏绾'), null)
  now.stats.host = 49
  assert.equal(statOf(done, BOOK, '苏绾', 'host') > 50, true, 'past what anyone else can come to')
  done.slots.find(slot => slot.id === BOOK.slots.find(def => def.kind === 'service').id).staff = '苏绾'
  assert.equal(collectSimBonuses(done, BOOK).sources.filter(src => src.via === 'peak').length, 1)
  const closed = applySimOps(done, BOOK, [{ op: 'open_day' }], { seedBase: 'r' }).sim
  assert.equal(closed.cast.苏绾.energy, done.cast.苏绾.energy, 'and work does not tire them')
  assert.ok(wagesOf({ ...done, staff: { 阿福: { ...now } } }, BOOK) > 0)
})

test('a talk is worth less the more of them there are in a day', () => {
  const sim = board()
  sim.cast.苏绾.bond = 10
  const talk = { op: 'talk_cast', who: '苏绾' }
  const after = applySimOps(sim, BOOK, [talk, talk, talk], { seedBase: 'r' }).sim
  assert.equal(after.cast.苏绾.bond, 15)
  assert.equal(talkWorth({ ...after, day: after.day + 1 }, '苏绾'), 3)
})

test('not without the 星辉, nor for someone who hardly knows the keeper', () => {
  assert.equal(go(board({ dust: 1 }), { op: 'ascend', who: '苏绾' }).dropped.length, 1)
  const cold = board({ dust: 9 })
  cold.cast.苏绾.bond = 49
  assert.equal(go(cold, { op: 'ascend', who: '苏绾' }).dropped.length, 1)
  assert.equal(go(board({ dust: 9 }), { op: 'ascend', who: '没这人' }).dropped.length, 1)
  assert.equal(dustFor({ star: 1, rank: 0 }), 1)
})

test('a 信物 raises its owner once, whenever they come to the house', () => {
  const sim = board()
  gainGear(sim, BOOK, 'bell')
  gainGear(sim, BOOK, 'cup')
  const read = simStateOf(BOOK, sim, null, { seedBase: 'r' })
  assert.equal(read.staff.苏绾.star, 3)
  assert.equal(simStateOf(BOOK, read, null, { seedBase: 'r' }).staff.苏绾.star, 3, 'once')
  takeOn(read, BOOK, '阿福', 'draw', { seedBase: 'r' })
  assert.equal(simStateOf(BOOK, read, null, { seedBase: 'r' }).staff.阿福.star, 2)
})

test('好感 is worth something to what they can do, stage by stage, and goes with it', () => {
  const sim = board()
  const at = bond => { sim.cast.苏绾.bond = bond; return ['host', 'arms'].map(id => bondLift(sim, BOOK, '苏绾', id)) }
  assert.deepEqual([0, 20, 50, 85, 100].map(at), [[0, 0], [1, 0], [2, 1], [4, 1], [6, 2]])
  assert.equal(statOf(sim, BOOK, '苏绾', 'host'), 20)
  assert.equal(bondLift(sim, BOOK, '', 'host'), 0)
  assert.equal(bondLift(sim, BOOK, '过路人', 'host'), 0)
})

test('an auction has one, and a card names it', () => {
  assert.equal(BOOK.words.dust, '星砂')
  assert.equal(cleanSimBook(BOOK).words.dust, '星砂')
  const lot = marketOf(board({ day: 5 }), BOOK, 300, 'r').offers.find(offer => offer.what === 'dust')
  assert.equal(lot.count, 1)
  const won = applySimOps(board({ day: 5, funds: 90000 }), BOOK, [{ op: 'trade', offer: lot.id, stance: 'generous' }], { seedBase: 'r' })
  assert.equal(won.sim.dust ?? 0, won.sim.traded['sale:5'][lot.id].won ? 1 : 0)
})

test('the second half of the year has a 星核 at its auctions, the first none', () => {
  const book = resolveSimBook({ ...BOOK, length: 56, calendar: [{ id: 'early', name: '春拍', kind: 'auction', day: 5 }, { id: 'late', name: '冬拍', kind: 'auction', day: 45 }] })
  const lots = day => marketOf({ ...board(), day }, book, 300, 'r').offers.map(offer => offer.what)
  assert.equal(lots(5).includes('core'), false)
  assert.equal(lots(45).includes('core'), true)
})

test('rise previews and grants only the configured growth difference', async () => {
  const { riseGives } = await import('../web/shared/sim/rise.js')
  for (const per of [1, 4]) {
    const book = cleanSimBook({ ...BOOK, tune: { staff: { capPerStar: 5, pointsByStar: [1, 1, per, 4, 4] } } })
    const sim = board(), record = sim.staff.苏绾
    Object.assign(record, { star: 2, level: 5, points: 0 })
    const gives = riseGives(book, '苏绾', record)
    raise(sim, book, '苏绾')
    assert.deepEqual([gives.levels, gives.points, record.points], [5, 4 * (per - 1), 4 * (per - 1)])
  }
})

// 装备 (web/shared/sim/gear.js): what a grade comes to, what is worn and by whom, what each 饰物 does where the rules reckon
// it, the shop's shelf, and the things events, the merchant and an auction bring.
import test from 'node:test'
import assert from 'node:assert/strict'
import { cleanSimBook } from '../web/shared/sim/archetypes.js'
import { bidOf, marketOf } from '../web/shared/sim/calendar.js'
import { charmLevel, statOf } from '../web/shared/sim/crew.js'
import { applySimOps, estimateDailyRevenue, eventMoneyBase, simStateOf } from '../web/shared/sim/engine.js'
import { chanceFor, playEffects } from '../web/shared/sim/events.js'
import { moveBond } from '../web/shared/sim/factions.js'
import { CHARM_IDS, bearerOf, cleanGear, gearPrice, gradeFor, shelfOf } from '../web/shared/sim/gear.js'
import { gainExp, letGo, takeOn } from '../web/shared/sim/staff.js'

const GEAR = [
  { id: 'apron', name: '围裙', slot: 'tool', grade: 1, stat: 'host', start: true },
  { id: 'hoe', name: '药锄', slot: 'tool', grade: 2, stat: ['craft', 'wits'] },
  { id: 'sword', name: '寒剑', slot: 'tool', grade: 4, stat: ['arms', 'wits'] },
  ...CHARM_IDS.map((effect, i) => ({ id: effect, name: `饰${i}`, slot: 'charm', grade: i % 2 ? 2 : 4, effect, stat: 'host' })),
]
const RAW = {
  level: 'on', archetype: 'estate', startFunds: 9000, gear: GEAR, cast: [{ name: '苏绾', stats: { craft: 10, host: 10, arms: 10, wits: 10 } }], recruits: [{ name: '阿福', star: 1 }, { name: '阿贵', star: 1 }],
  slots: [{ id: 'hall', name: '大堂', kind: 'service', unlocked: true }, { id: 'well', name: '菜地', kind: 'grow', unlocked: true }],
  calendar: [{ id: 'sale', name: '公拍', kind: 'auction', day: 30 }, { id: 'fair', name: '商人', kind: 'peddler', day: 9 }],
  events: [{ id: 'gift', title: '送剑', options: [{ label: '收', win: [{ id: 'gear', gear: 'sword' }] }, { label: '不收', win: [] }] }],
}
const BOOK = cleanSimBook(RAW)
const board = (own = [], more = {}) => {
  const sim = { ...simStateOf(BOOK, null, null, { seedBase: 'g' }), ap: 5, ...more }
  sim.gear = { own: [...new Set(['apron', ...own])], worn: {} }
  return sim
}
const run = (sim, ops) => applySimOps(sim, BOOK, ops, { seedBase: 'g' })

test('what a card writes: the points by grade, split between two, an effect and its level; cleaned twice is cleaned once', () => {
  assert.deepEqual(cleanGear(BOOK.gear), BOOK.gear)
  assert.deepEqual(BOOK.gear.slice(0, 3).map(item => item.stats), [{ host: 2 }, { craft: 2, wits: 1 }, { arms: 4, wits: 3 }])
  const [odd] = cleanGear([{ name: '怪', slot: 'ring', grade: 99, stat: 'luck' }, { name: '' }])
  assert.deepEqual([odd.slot, odd.grade, odd.stats], ['tool', 4, { host: 7 }])
  assert.equal(cleanSimBook({ level: 'on' }).gear, undefined)
  assert.equal(simStateOf(cleanSimBook({ level: 'on' }), null, null, {}).gear, undefined)
  assert.deepEqual(simStateOf(BOOK, null, null, { seedBase: 'g' }).gear, { own: ['apron'], worn: {} })
})

test('worn by one at a time, the keeper too; a stat with it stops at 50; whoever leaves leaves it behind', () => {
  const on = run(board(['sword']), [{ op: 'wear', who: '苏绾', gear: 'sword' }])
  assert.deepEqual([statOf(on.sim, BOOK, '苏绾', 'arms'), statOf(on.sim, BOOK, '苏绾', 'wits'), statOf(on.sim, BOOK, '苏绾', 'host')], [14, 13, 10])
  const moved = run(on.sim, [{ op: 'wear', who: '', gear: 'sword' }])
  assert.equal(bearerOf(moved.sim, 'sword'), '')
  assert.equal(statOf(moved.sim, BOOK, '苏绾', 'arms'), 10)
  assert.equal(statOf(moved.sim, BOOK, '', 'arms'), 14)
  const off = run(moved.sim, [{ op: 'wear', who: '', slot: 'tool', gear: '' }, { op: 'wear', who: '没这人', gear: 'sword' }, { op: 'wear', who: '苏绾', gear: 'hoe' }])
  assert.deepEqual([bearerOf(off.sim, 'sword'), off.dropped.length], [null, 2], 'one not there, one the venue has not got')
  const strong = board(['sword'])
  strong.staff.苏绾.stats.arms = 48
  assert.equal(statOf(run(strong, [{ op: 'wear', who: '苏绾', gear: 'sword' }]).sim, BOOK, '苏绾', 'arms'), 50)
  const sim = board(['hoe'])
  takeOn(sim, BOOK, '阿福', 'draw', { seedBase: 'g' })
  const gone = run(run(sim, [{ op: 'wear', who: '阿福', gear: 'hoe' }]).sim, [{ op: 'dismiss', who: '阿福' }]).sim
  assert.deepEqual([gone.gear.own.includes('hoe'), bearerOf(gone, 'hoe')], [true, null])
  assert.equal(typeof letGo, 'function')
})

test('each 饰物 does its part', () => {
  const wearing = (id, more = {}) => run(board([id], more), [{ op: 'wear', who: '苏绾', gear: id }]).sim
  const plain = board()
  const post = sim => run(sim, [{ op: 'assign', slotId: 'hall', who: '苏绾' }]).sim
  // 会招呼
  assert.ok(estimateDailyRevenue(post(wearing('greet')), BOOK).steps[0].value > estimateDailyRevenue(post(plain), BOOK).steps[0].value)
  // 省力 at level 3: every other day
  const tired = sim => run(post(sim), [{ op: 'open_day' }]).sim.cast.苏绾.energy
  assert.deepEqual([tired({ ...wearing('ease'), day: 2 }), tired({ ...plain, day: 2 })], [3, 2])
  // 走运
  const option = { check: { stat: 'host', by: 'staff', dc: 'normal' } }
  assert.ok(chanceFor(wearing('luck'), BOOK, option, '苏绾') > chanceFor(plain, BOOK, option, '苏绾'))
  // 护身
  const rest = sim => playEffects(sim, BOOK, [{ id: 'rest', size: 'large', who: '苏绾' }])[0].days
  assert.ok(rest(wearing('ward')) < rest(board()))
  // 长进, 讨喜
  const learns = wearing('learn'), was = board()
  gainExp(learns, BOOK, '苏绾', 10)
  gainExp(was, BOOK, '苏绾', 10)
  assert.ok(learns.staff.苏绾.exp > was.staff.苏绾.exp)
  assert.ok(moveBond(wearing('dear'), BOOK, '苏绾', 10) > moveBond(board(), BOOK, '苏绾', 10))
  assert.equal(moveBond(wearing('dear'), BOOK, '苏绾', -5), -5, 'a loss is a loss')
  for (const id of CHARM_IDS) assert.ok(charmLevel(wearing(id), BOOK, '苏绾', id) >= 2, id)
})

test('the shelf: the same for three days, what was bought stays marked, never the best, sold back for less', () => {
  const sim = board([], { day: 10, funds: 9000 })
  const base = eventMoneyBase(BOOK, 10)
  const shelf = shelfOf(sim, BOOK, base, 'g')
  assert.ok(shelf.length && shelf.every(({ item }) => item.grade <= gradeFor(sim)))
  assert.deepEqual(shelfOf({ ...sim, day: 12 }, BOOK, base, 'g').map(({ item }) => item.id), shelf.map(({ item }) => item.id))
  const { item, price } = shelf[0]
  assert.equal(price, gearPrice(item, base))
  const bought = run(sim, [{ op: 'buy_gear', gear: item.id }, { op: 'buy_gear', gear: item.id }])
  assert.deepEqual([bought.dropped.length, bought.sim.funds], [1, 9000 - price])
  assert.deepEqual(shelfOf(bought.sim, BOOK, base, 'g').map(one => [one.item.id, one.sold]), shelf.map(one => [one.item.id, one.item.id === item.id]))
  const back = run(bought.sim, [{ op: 'sell_gear', gear: item.id }]).sim
  assert.ok(back.funds > bought.sim.funds && back.funds < 9000)
  assert.ok(!back.gear.own.includes(item.id))
})

test('an event brings the thing itself, or a little money where it is already had; a market has one of its own', () => {
  const sim = board()
  assert.deepEqual(playEffects(sim, BOOK, [{ id: 'gear', gear: 'sword' }]), [{ id: 'gear', gear: 'sword', name: '寒剑' }])
  assert.ok(sim.gear.own.includes('sword'))
  assert.equal(playEffects(sim, BOOK, [{ id: 'gear', gear: 'sword' }])[0].id, 'money')
  const there = board([], { day: 30 }), market = marketOf(there, BOOK, eventMoneyBase(BOOK, 30), 'g'), lot = market.offers.find(offer => offer.what === 'gear')
  assert.ok(BOOK.gear.find(item => item.id === lot.gear).grade >= 3)
  const after = run(there, [{ op: 'trade', offer: lot.id, stance: 'generous' }]).sim
  const won = bidOf(lot, 'generous') >= lot.limit
  assert.equal(after.gear.own.includes(lot.gear), won)
  assert.equal(marketOf(after, BOOK, eventMoneyBase(BOOK, 30), 'g').offers.find(offer => offer.id === lot.id).gear, lot.gear, 'still the same lot')
  const fair = board([], { day: 9 }), ware = marketOf(fair, BOOK, eventMoneyBase(BOOK, 9), 'g').offers.find(offer => offer.what === 'gear')
  assert.ok(run(fair, [{ op: 'trade', offer: ware.id }]).sim.gear.own.includes(ware.gear))
})

// ─── 信物 and 心结 ─────────────────────────────────────────────────────────

const KEEP = cleanSimBook({
  level: 'on', archetype: 'estate', startFunds: 5000, cast: [{ name: '苏绾', initialBond: 60, stats: { craft: 10, host: 10, arms: 10, wits: 10 } }, { name: '白缨' }],
  factions: [{ name: '镖局', members: ['秦三娘', '赵四', '钱五', '孙六'], rivals: ['官府'] }, { name: '官府', members: ['裴昭'] }],
  slots: [{ id: 'hall', name: '大堂', kind: 'service', unlocked: true }, { id: 'well', name: '菜地', kind: 'grow', unlocked: true }],
  gear: [{ id: 'bell', name: '铃铛', slot: 'keep', who: '苏绾', stat: ['host', 'wits'], power: 'shield' }, { id: 'nail', name: '镖钉', slot: 'keep', who: '秦三娘', stat: 'arms', power: 'safe' }, { id: 'odd', name: '谁的', slot: 'keep', power: 'safe' }, { id: 'pan', name: '锅', slot: 'tool', grade: 1, stat: 'craft' }],
  events: [
    { id: 'knot', title: '有人来接', who: '苏绾', when: { bond: { 苏绾: 55 }, notFlags: ['苏绾的信物'], forced: true, once: false, cooldown: 10 }, options: [{ label: '留', win: [{ id: 'next', event: 'knot-2', days: 1, hint: '还等着回话' }] }, { label: '躲', win: [{ id: 'bond', size: 'medium', minus: true }] }] },
    { id: 'knot-2', title: '开口', who: '苏绾', when: { chained: true }, options: [{ label: '说', win: [{ id: 'gear', gear: 'bell' }, { id: 'flag', name: '苏绾的信物' }] }, { label: '不说', win: [] }] },
    { id: 'trouble', title: '有人闹事', kind: 'crisis', weight: 5, when: { cooldown: 0 }, options: [{ label: '忍', win: [] }, { label: '打', win: [] }] },
  ],
})
const kept = (more = {}) => ({ ...simStateOf(KEEP, null, null, { seedBase: 'k' }), ap: 5, ...more })
const step = (sim, ops) => applySimOps(sim, KEEP, ops, { seedBase: 'k' })

test('a 信物 is its owner\'s alone: five points, on them by itself, not to be sold, swapped or bought; kept for one who is not here yet', () => {
  assert.deepEqual(KEEP.gear.map(item => [item.id, item.slot]), [['bell', 'keep'], ['nail', 'keep'], ['odd', 'tool'], ['pan', 'tool']], 'with no owner or power it is only a thing')
  const sim = kept()
  playEffects(sim, KEEP, [{ id: 'gear', gear: 'bell' }, { id: 'gear', gear: 'nail' }])
  assert.deepEqual(sim.gear.worn, { 苏绾: { keep: 'bell' } })
  assert.deepEqual([statOf(sim, KEEP, '苏绾', 'host'), statOf(sim, KEEP, '苏绾', 'wits')], [15, 14], 'three and two of the thing itself, and the star undoing the 心结 is worth')
  assert.equal(step(sim, [{ op: 'wear', who: '白缨', gear: 'bell' }, { op: 'sell_gear', gear: 'bell' }]).dropped.length, 2)
  for (let day = 1; day < 60; day += 3) assert.ok(shelfOf({ ...kept(), day }, KEEP, 300, 'k').every(({ item }) => item.slot !== 'keep'))
  takeOn(sim, KEEP, '秦三娘', 'join', { seedBase: 'k' })
  assert.equal(simStateOf(KEEP, sim, null, { seedBase: 'k' }).gear.worn.秦三娘.keep, 'nail')
})

test('a 心结 comes again until it is undone, its second day only through its first; then never', () => {
  let sim = kept({ day: 1 })
  const days = { knot: [], 'knot-2': [] }
  for (let i = 0; i < 30; i++) {
    sim.cast.苏绾.bond = 60
    sim = step(sim, [{ op: 'open_day' }]).sim
    if (days[sim.pending?.id]) days[sim.pending.id].push(sim.day)
    if (sim.pending?.id === 'knot') sim = step(sim, [{ op: 'choose', eventId: 'knot', option: days.knot.length < 2 ? 1 : 0 }]).sim
    else if (sim.pending?.id === 'knot-2') sim = step(sim, [{ op: 'choose', eventId: 'knot-2', option: 0 }]).sim
  }
  assert.equal(days.knot.length, 2)
  assert.ok(days.knot[1] - days.knot[0] >= 10)
  assert.deepEqual(days['knot-2'], [days.knot[1] + 1])
  assert.ok(sim.gear.own.includes('bell'))
})

test('its power works only with its owner at a post: trouble is turned away once in seven days', () => {
  const run7 = posted => {
    let sim = kept({ day: 1 })
    sim.cast.苏绾.bond = 20
    playEffects(sim, KEEP, [{ id: 'gear', gear: 'bell' }])
    const out = []
    for (let i = 0; i < 40; i++) {
      if (posted) {
        sim.cast.苏绾.energy = 3
        sim = step(sim, [{ op: 'assign', slotId: 'hall', who: '苏绾' }]).sim
      }
      sim = step(sim, [{ op: 'open_day' }]).sim
      if (sim.lastReport.turned) out.push(sim.day)
    }
    return out
  }
  const on = run7(true)
  assert.ok(on.length >= 2, String(on))
  assert.ok(on.every((day, i) => !i || day - on[i - 1] >= 7))
  assert.deepEqual(run7(false), [])
})

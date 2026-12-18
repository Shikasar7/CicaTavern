// 材料 (web/shared/sim/stuff.js), 铁匠炉 (forge.js) and the wall of notices by rank (bouts.js): what a fight brings home, what it
// is made into, and whom the house is trusted to go after.
import test from 'node:test'
import assert from 'node:assert/strict'
import { cleanRulebook } from '../web/shared/game/sheet.js'
import { cleanSimBook } from '../web/shared/sim/archetypes.js'
import { applySimOps, estimateDailyRevenue, resolveSimBook, settleSimReply, simStateOf } from '../web/shared/sim/engine.js'
import { bountyNow, boutGate, mendWall, postBounty, probeCost, wallNow, wallRank, wallRoom } from '../web/shared/sim/bouts.js'
import { asMade, fineChance, forgeOf, printsNow, temperNow } from '../web/shared/sim/forge.js'
import { gradeFor, shelfOf } from '../web/shared/sim/gear.js'
import { statOf } from '../web/shared/sim/crew.js'
import { freshDays, sellable } from '../web/shared/sim/patrons.js'
import { nextGrade } from '../web/shared/sim/renown.js'
import { nextSteps } from '../web/shared/sim/next.js'
import { putAway } from '../web/shared/sim/stuff.js'

const foe = (name, tier = 'minion') => [{ name, tier, power: '远弱' }]
const RAW = {
  level: 'on', archetype: 'estate', startFunds: 5000, features: { counter: false, orders: false },
  goals: { everyDays: 7, seasons: [1000, 2000, 3000, 4000], label: '税银', mild: true },
  endings: [{ id: 'kept', name: '店还在', when: { debt: 'paid' } }], debt: { name: '赎店', to: '当铺', total: 99, due: 49 },
  production: { start: [{ item: 'greens', count: 8 }] }, patrons: { base: 10, kinds: [{ id: 'diner', name: '食客', wants: ['菜'] }] },
  deeds: [{ id: 'back', name: '后院', cost: 2000, first: true, opens: { slots: ['smithy'] } }, { id: 'front', name: '铺面', cost: 3000, opens: { wall: 3 } }],
  slots: [{ id: 'hall', name: '大堂', kind: 'service' }, { id: 'garden', name: '菜畦', kind: 'grow' }, { id: 'smithy', name: '铁匠炉', kind: 'forge', unlocked: false, unlockCost: 500 }, { id: 'ice', name: '冰窖', kind: 'store', stuff: { item: '寒玉', from: 2, count: 1 } }],
  catalog: [{ id: 'greens', name: '青菜', kind: 'crop', tier: 'cheap', days: 1, tags: ['菜'] }, { id: 'iron', name: '粗铁', kind: 'material', rank: 1 }],
  materials: [{ id: 'jade', name: '寒玉', rank: 3, note: '冰手' }, { name: '青菜' }],
  gear: [{ id: 'blade', name: '刀', slot: 'tool', grade: 2, stat: 'arms' }, { id: 'pin', name: '寒玉簪', slot: 'charm', grade: 3, effect: 'fresh', gift: true }, { id: 'fine', name: '好刀', slot: 'tool', grade: 3, stat: ['arms', 'wits'] }],
  blueprints: [
    { id: 'p-blade', gear: 'blade', needs: [{ item: '粗铁', count: 2 }], cost: 100, days: 2, start: true },
    { id: 'p-pin', gear: 'pin', needs: [{ item: '寒玉', count: 1 }, { item: '没有的', count: 3 }], cost: 200, days: 1 },
    { id: 'p-none', gear: 'nothing', needs: [], cost: 1, days: 1 },
  ],
  temper: [{ needs: [{ item: '粗铁', count: 1 }], cost: 50 }, { needs: [{ item: '寒玉', count: 1 }], cost: 100 }],
  cast: [{ name: '甲', initialBond: 0, stats: { craft: 20, host: 10, arms: 12, wits: 15 } }, { name: '乙', initialBond: 0 }],
  grades: [
    { name: '一' }, { name: '二', asks: [{ id: 'boss', rank: 1 }], gives: [{ id: 'wall', value: 2 }] }, { name: '三', asks: [{ id: 'boss', rank: 2 }], gives: [{ id: 'wall', value: 3 }] },
  ],
  bounties: [
    { id: 'easy', title: '丁', text: '……', fight: foe('醉汉'), dc: 'easy', rank: 1, win: [{ id: 'item', name: '粗铁', count: 3 }, { id: 'money', size: 'small' }] },
    { id: 'mid', title: '丙', text: '……', fight: foe('醉汉'), rank: 2, win: [{ id: 'blueprint', blueprint: 'p-pin' }, { id: 'fame', size: 'small' }] },
    { id: 'more', title: '丁二', text: '……', fight: foe('醉汉'), rank: 1, win: [{ id: 'money', size: 'small' }] },
    { id: 'one', title: '一封信', text: '……', fight: foe('醉汉'), rank: 2, chain: 'letters', step: 1, win: [{ id: 'money', size: 'small' }] },
    { id: 'two', title: '两封信', text: '……', fight: foe('醉汉'), rank: 2, chain: 'letters', step: 2, win: [{ id: 'money', size: 'small' }] },
    { id: 'chief', title: '大当家', text: '……', fight: foe('醉汉', 'boss'), rank: 1, boss: true, weak: '怕痒', win: [{ id: 'dust', size: 'small' }] },
  ],
}
const GAME = cleanRulebook({ level: 'full', foes: { 醉汉: { attributes: { body: 8, grace: 8, mind: 8, charm: 8 }, moves: ['推'], looks: 'a man' } } })
const BOOK = resolveSimBook(RAW, null, {}, { gameBook: GAME })
const S = { seedBase: 'f' }
const fresh = (change = {}) => Object.assign(simStateOf(BOOK, null, {}, S), change)
const play = (sim, ops, more = {}) => applySimOps(sim, BOOK, ops, { ...S, ...more })
const smith = (change = {}) => play(fresh({ funds: 9000 }), [{ op: 'redeem', id: 'back' }, { op: 'unlock_slot', slotId: 'smithy' }]).sim && Object.assign(play(fresh({ funds: 9000 }), [{ op: 'redeem', id: 'back' }, { op: 'unlock_slot', slotId: 'smithy' }]).sim, change)
const count = (sim, name) => sim.stock.filter(pile => pile.name === name).reduce((sum, pile) => sum + pile.count, 0)

test('材料: written by themselves or among the goods, never a good; cleaned twice the same', () => {
  const clean = cleanSimBook(RAW)
  assert.deepEqual(clean.materials.map(item => item.name), ['寒玉', '粗铁'])
  assert.deepEqual(clean.catalog.map(item => item.name), ['青菜'])
  assert.deepEqual(clean.blueprints.map(one => [one.id, one.needs.length]), [['p-blade', 1], ['p-pin', 1]])
  assert.deepEqual(clean.slots.find(slot => slot.id === 'ice').stuff, { item: 'jade', from: 2, count: 1 })
  assert.deepEqual(cleanSimBook(clean), clean)
})

test('材料 in the store are nothing a guest buys, nobody is served or given, and never go off', () => {
  const sim = fresh()
  putAway(sim, BOOK, '粗铁', 5)
  assert.deepEqual(sellable(sim).map(one => one.name), ['青菜'])
  const before = estimateDailyRevenue(sim, BOOK, S).earned
  for (const op of [{ op: 'sell_stock', itemId: 'iron' }, { op: 'gift', who: '甲', itemId: 'iron' }, { op: 'menu', slotId: 'hall', items: ['iron', 'greens'] }]) play(sim, [op])
  let after = sim
  for (let n = 0; n < 5; n++) after = play(after, [{ op: 'open_day' }]).sim
  assert.equal(count(after, '粗铁'), 5)
  assert.ok(before > 0)
  assert.equal(play(sim, [{ op: 'sell_stock', itemId: 'iron' }]).dropped.length, 1)
})

test('加料: two of a spice see to a batch in the pot in place of the keeper, once', () => {
  const raw = { ...RAW, materials: [{ id: 'honey', name: '野蜂蜜', spice: true }, { id: 'jade', name: '寒玉' }], slots: [...RAW.slots.slice(0, 2), { id: 'pot', name: '灶', kind: 'craft' }], catalog: [...RAW.catalog, { id: 'soup', name: '汤', kind: 'product', tier: 'cheap', days: 1, from: 'greens', tags: ['菜'] }] }
  const book = resolveSimBook(raw, null, {}, { gameBook: GAME }), run = (sim, ops) => applySimOps(sim, book, ops, S)
  const sim = simStateOf(book, null, {}, S)
  putAway(sim, book, '野蜂蜜', 3)
  putAway(sim, book, '寒玉', 3)
  const cooking = run(sim, [{ op: 'craft', slotId: 'pot', itemId: 'soup' }]).sim
  assert.equal(run(cooking, [{ op: 'tend', slotId: 'pot', itemId: 'jade' }]).dropped.length, 1)
  const done = run({ ...cooking, ap: 0 }, [{ op: 'tend', slotId: 'pot', itemId: 'honey' }, { op: 'tend', slotId: 'pot', itemId: 'honey' }])
  assert.deepEqual([done.dropped.length, done.sim.slots[2].tended, count(done.sim, '野蜂蜜')], [1, true, 1])
})

test('the forge: a 图纸, the stuff and the money; so many nights; taken out with the rest', () => {
  const sim = smith()
  assert.deepEqual(printsNow(sim, BOOK).map(one => [one.print.id, one.stalled]), [['p-blade', 'stuff']], 'only what the house knows')
  assert.equal(play(sim, [{ op: 'forge', blueprint: 'p-blade' }]).dropped.length, 1)
  putAway(sim, BOOK, '粗铁', 3)
  const posted = play(sim, [{ op: 'assign', slotId: 'smithy', who: '甲' }, { op: 'forge', slotId: 'smithy', blueprint: 'p-blade' }]).sim
  assert.deepEqual([posted.funds, posted.ap, count(posted, '粗铁')], [sim.funds - 100, sim.ap, 1], 'with someone at the fire it costs no time')
  const alone = play(sim, [{ op: 'forge', slotId: 'smithy', blueprint: 'p-blade' }]).sim
  assert.equal(alone.ap, sim.ap - 1)
  let day = play(posted, [{ op: 'open_day' }]).sim
  assert.equal(play(day, [{ op: 'harvest_all' }]).sim.gear.own.includes('blade'), false)
  day = play(day, [{ op: 'open_day' }]).sim
  assert.ok(day.lastReport.matured.some(one => one.itemName === '刀'))
  const { sim: done, harvests } = play(day, [{ op: 'harvest', slotId: 'smithy' }])
  assert.equal(harvests[0].gear, 'blade')
  assert.ok(done.gear.own.includes('blade'))
  assert.equal(forgeOf(done, BOOK).work, undefined)
  assert.equal(play(done, [{ op: 'forge', slotId: 'smithy', blueprint: 'p-blade' }]).dropped.length, 1, 'there is one of each')
  assert.ok(fineChance(posted, BOOK, forgeOf(posted, BOOK)) > fineChance(sim, BOOK, forgeOf(sim, BOOK)))
})

test('a piece on the fire is not for sale; come by meanwhile, what it cost comes back and the forge is free', () => {
  const sim = smith({ day: 9 })
  putAway(sim, BOOK, '粗铁', 2)
  let day = play(sim, [{ op: 'forge', slotId: 'smithy', blueprint: 'p-blade' }]).sim
  for (let at = day.day; at < day.day + 20; at++) assert.ok(shelfOf({ ...day, day: at }, BOOK, 1000, 'f').filter(one => one.item.id === 'blade').every(one => one.sold))
  day = play(play(day, [{ op: 'open_day' }]).sim, [{ op: 'open_day' }]).sim
  day.gear = { ...day.gear, own: ['blade'] }
  const { sim: done, dropped, harvests } = play(day, [{ op: 'harvest', slotId: 'smithy' }])
  assert.deepEqual([dropped.length, done.funds - day.funds, harvests[0].paid, forgeOf(done, BOOK).work], [0, 100, 100, undefined])
})

test('a house that makes nothing by the batch takes its piece out all the same', () => {
  const { production: _, patrons: __, ...raw } = RAW
  const book = resolveSimBook(raw, null, {}, { gameBook: GAME }), run = (sim, ops) => applySimOps(sim, book, ops, S)
  let sim = run(Object.assign(simStateOf(book, null, {}, S), { funds: 9000 }), [{ op: 'redeem', id: 'back' }, { op: 'unlock_slot', slotId: 'smithy' }]).sim
  putAway(sim, book, '粗铁', 2)
  sim = run(sim, [{ op: 'forge', slotId: 'smithy', blueprint: 'p-blade' }]).sim
  for (let n = 0; n < 2; n++) sim = run(sim, [{ op: 'open_day' }]).sim
  assert.ok(run(sim, [{ op: 'harvest', slotId: 'smithy' }]).sim.gear.own.includes('blade'))
})

test('a card whose fights are off for a while does not forget who was beaten', () => {
  const off = resolveSimBook(RAW, null, {}, {})
  const board = simStateOf(off, fresh({ bosses: [1], wall: { up: [], gone: 1, chains: { letters: 1 } } }), {}, S)
  assert.deepEqual([board.bosses, board.wall.chains], [[1], { letters: 1 }])
  const { bounties: _, ...none } = RAW
  assert.equal('bosses' in simStateOf(resolveSimBook(none), fresh({ bosses: [1] }), {}, S), false)
})

test('a material by its name from a reply is the material', () => {
  const after = settleSimReply(fresh(), BOOK, '【奇物|粗铁】')
  assert.deepEqual(after.stock.filter(pile => pile.name === '粗铁').map(pile => [pile.itemId, pile.star]), [['iron', 1]])
})

test('强化: a point of what it is for, no higher than the forge, kept while the thing is', () => {
  const sim = smith()
  sim.gear = { own: ['blade', 'pin', 'fine'], worn: { 甲: { tool: 'fine' } } }
  putAway(sim, BOOK, '粗铁', 5)
  putAway(sim, BOOK, '寒玉', 2)
  assert.equal(temperNow(sim, BOOK, 'pin'), null, 'a 饰物 is not for the fire')
  const was = [statOf(sim, BOOK, '甲', 'arms'), statOf(sim, BOOK, '甲', 'wits')]
  const once = play(sim, [{ op: 'temper', gear: 'fine' }]).sim
  assert.deepEqual([statOf(once, BOOK, '甲', 'arms'), statOf(once, BOOK, '甲', 'wits')], [was[0] + 1, was[1]])
  assert.equal(once.funds, sim.funds - 150, 'dearer for a better piece')
  assert.equal(asMade(once, BOOK.gear.find(item => item.id === 'fine')).name, '好刀 +1')
  assert.equal(temperNow(once, BOOK, 'fine').stalled, 'level')
  const raised = play(once, [{ op: 'upgrade_slot', slotId: 'smithy' }, { op: 'temper', gear: 'fine' }]).sim
  assert.equal(raised.gear.plus.fine, 2)
  assert.equal(simStateOf(BOOK, raised, {}, S).gear.plus.fine, 2, 'a board read again keeps it')
  const sold = play(raised, [{ op: 'wear', who: '甲', slot: 'tool' }, { op: 'sell_gear', gear: 'fine' }]).sim
  assert.equal(sold.gear.plus, undefined)
  assert.equal(gradeFor({ day: 40, fameLevel: 9 }), 3)
  assert.equal(gradeFor({ day: 40, fameLevel: 9 }, BOOK), 2, 'the third grade is made, not bought')
})

test('cold things: a level of the 冰窖 takes 寒玉; a 饰物 at work keeps the dishes longer', () => {
  const sim = fresh({ funds: 99999 })
  const two = play(sim, [{ op: 'upgrade_slot', slotId: 'ice' }]).sim
  assert.equal(two.slots.find(slot => slot.id === 'ice').level, 2)
  assert.equal(play(two, [{ op: 'upgrade_slot', slotId: 'ice' }]).dropped.length, 1)
  putAway(two, BOOK, '寒玉', 1)
  const three = play(two, [{ op: 'upgrade_slot', slotId: 'ice' }]).sim
  assert.deepEqual([three.slots.find(slot => slot.id === 'ice').level, count(three, '寒玉')], [3, 0])
  const days = freshDays(three, BOOK)
  three.gear = { own: ['pin'], worn: { 甲: { charm: 'pin' } } }
  assert.equal(freshDays(three, BOOK), days, 'not while its wearer is idle')
  assert.equal(freshDays(play(three, [{ op: 'assign', slotId: 'hall', who: '甲' }]).sim, BOOK), days + 2)
})

test('the wall: what rank by the 品级, how many by the 地契; a 头目 beside them; a string one after another', () => {
  const sim = fresh()
  assert.deepEqual([wallRank(sim, BOOK), wallRoom(sim, BOOK)], [1, 1])
  const seen = new Set()
  for (sim.day = 1; sim.day <= 40; sim.day++) { postBounty(sim, BOOK, 'w'); wallNow(sim, BOOK).forEach(up => seen.add(up.bounty.id)) }
  assert.deepEqual([...seen].sort(), ['chief', 'easy', 'more'])
  const up = fresh({ grade: 1, deeds: ['back', 'front'], day: 10 })
  assert.deepEqual([wallRank(up, BOOK), wallRoom(up, BOOK)], [2, 3])
  const most = [], ids = new Set()
  for (; up.day <= 40; up.day++) { postBounty(up, BOOK, 'w'); most.push(wallNow(up, BOOK).filter(one => !one.bounty.boss).length); wallNow(up, BOOK).forEach(one => ids.add(one.bounty.id)) }
  assert.equal(Math.max(...most), 3)
  assert.ok(ids.has('one') && !ids.has('two'), 'the second letter waits for the first')
})

test('a notice by its id: sent after, gone after, and what it brings', () => {
  const wall = { up: [{ id: 'easy', until: 9 }, { id: 'mid', until: 9 }, { id: 'one', until: 9 }, { id: 'chief', until: 9999 }], gone: 1 }
  const sim = fresh({ day: 5, grade: 1, wall })
  const shown = play(sim, [{ op: 'hunt', id: 'mid', who: '甲' }], { reveal: false }).sim
  assert.deepEqual([bountyNow(shown, BOOK, 'mid').sent, bountyNow(shown, BOOK, 'easy').sent], ['甲', undefined])
  assert.equal(play(sim, [{ op: 'hunt', id: 'chief', who: '甲' }]).dropped.length, 1, 'nobody is sent after a 头目')
  assert.equal(boutGate(sim, BOOK, { kind: 'hunt', id: 'chief' }).foes[0].tier, 'boss')
  const won = (id, from = sim) => play(from, [{ op: 'bout', kind: 'hunt', id }], { battle: { over: 'won', foes: '醉汉' } })
  const { sim: easy } = won('easy')
  assert.equal(count(easy, '粗铁'), 3)
  assert.equal(easy.stock.find(pile => pile.name === '粗铁').star, 1)
  assert.deepEqual(wallNow(easy, BOOK).map(up => up.bounty.id), ['mid', 'one', 'chief'])
  const { sim: print, events } = won('mid')
  assert.deepEqual(print.blueprints, ['p-pin'])
  assert.deepEqual(events[0].effects[0], { id: 'blueprint', name: '寒玉簪' })
  const again = won('mid', { ...print, wall: { ...wall } })
  assert.equal(again.events[0].effects[0].id, 'money', 'known already, it is paid for')
  assert.equal(won('one').sim.wall.chains.letters, 1)
})

test('a 头目: stays till beaten, is let be two days after winning, asked about once, and counts for the 品级', () => {
  const sim = fresh({ day: 5, wall: { up: [{ id: 'chief', until: 9999 }], gone: 1 } })
  assert.equal(nextGrade(sim, BOOK).needs[0].done, false)
  const cost = probeCost(sim, BOOK, 1000)
  assert.ok(cost > 0)
  const asked = play(sim, [{ op: 'probe', id: 'chief' }])
  assert.match(asked.notes[0], /怕痒/)
  assert.equal(play(asked.sim, [{ op: 'probe', id: 'chief' }]).dropped.length, 1)
  const fight = (from, over) => play(from, [{ op: 'bout', kind: 'hunt', id: 'chief' }], { battle: { over, foes: '醉汉' } })
  const lost = fight(sim, 'lost').sim
  assert.equal(wallNow(lost, BOOK)[0].rest, 2)
  assert.equal(fight(lost, 'won').dropped.length, 1)
  const { sim: won, events } = fight({ ...lost, day: 7, ap: 3 }, 'won')
  assert.deepEqual([won.bosses, events[0].boss, wallNow(won, BOOK).length], [[1], 1, 0])
  assert.equal(nextGrade(won, BOOK).needs[0].done, true)
  // Where the card's fights are off, nobody is asked to win one.
  assert.deepEqual(nextGrade(sim, resolveSimBook(RAW, null, {}, {})).needs, [])
})

test('a board from before there were several: its one notice is the first on the wall', () => {
  const sim = fresh({ day: 5, bounty: { id: 'easy', until: 8 } })
  delete sim.wall
  mendWall(sim, BOOK)
  assert.deepEqual([sim.bounty, sim.wall.up], [undefined, [{ id: 'easy', until: 8 }]])
})

test('下一步: the last week of the 地契 goes before all else, and says how many and how much', () => {
  const steps = day => nextSteps(fresh({ day, funds: 500 }), BOOK)
  assert.notEqual(steps(42)[0].kind, 'due')
  assert.deepEqual(steps(43)[0], { kind: 'due', what: 'deeds', count: 2, need: 5000, have: 500, left: 7 })
  assert.ok(steps(49).length <= 3)
})

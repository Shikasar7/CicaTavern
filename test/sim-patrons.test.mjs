// 按客人卖 (web/shared/sim/patrons.js): who comes on a day and what they ask for, one after another across the counter; the
// 菜单; what keeps and what does not.
import test from 'node:test'
import assert from 'node:assert/strict'
import { cleanSimBook } from '../web/shared/sim/archetypes.js'
import { applySimOps, buildDailyOrders, estimateDailyRevenue, estimateOnceReady, simStateOf, startSimState } from '../web/shared/sim/engine.js'
import { LOT_SHARE, agingOf, almsFit, almsRoom, autoLot, fillMenus, footfallOf, freshDays, fullHouse, kindsOpen, lotAtClosing, lotRoom, lotWorth, menuAt, mixForDay, patronsOn, seatsAt, servePatrons, sharesOf, spareOf, tagDearer } from '../web/shared/sim/patrons.js'
import { addStockItem, countOf } from '../web/shared/sim/stock.js'

const RAW = {
  level: 'on', archetype: 'estate', startFunds: 1000, goals: { enabled: false }, features: { counter: false, orders: true },
  production: { perPlot: 2, goodHarvest: 0 },
  patrons: {
    base: 10, tea: 5, big: 0, perFame: 3, perGrade: 4,
    kinds: [{ id: 'diner', name: '食客', wants: ['菜'] }, { id: 'drinker', name: '酒客', wants: ['酒'], also: { tag: '菜', chance: 1 } }, { id: 'wanderer', name: '江湖客', wants: ['药'] }],
    mixes: [{ id: 'plain', name: '寻常日子', share: { diner: 5, drinker: 3, wanderer: 2 } }],
    fresh: { days: 2, stale: 0.5 }, aging: { every: 7, gain: 0.1, most: 0.3 },
  },
  slots: [
    { id: 'hall', name: '大堂', kind: 'service', menu: { base: 3 }, seats: { base: 40, perLevel: 4 } }, { id: 'rooms', name: '客房', kind: 'service', menu: { base: 2 }, seats: { base: 10, perLevel: 0 } },
    { id: 'ice', name: '冰窖', kind: 'store', unlocked: false, unlockCost: 100 },
  ],
  catalog: [
    { id: 'greens', name: '青菜', kind: 'crop', tier: 'cheap', days: 1, tags: ['菜'] }, { id: 'noodles', name: '阳春面', kind: 'product', tier: 'cheap', days: 1, from: 'greens', tags: ['菜'] },
    { id: 'wine', name: '女儿红', kind: 'crop', tier: 'fine', days: 4, tags: ['酒'], keeps: 'ages' }, { id: 'salve', name: '金创药', kind: 'crop', tier: 'cheap', days: 1, tags: ['药'] },
  ],
  relics: [{ id: 'sign', name: '匾', starter: true, effects: [{ id: 'mood_care', size: 'small' }] }],
  cast: [{ name: '甲', initialBond: 0, specialty: '茶', stats: { host: 12 } }],
}
const BOOK = cleanSimBook(RAW)
const S = { seedBase: 'p' }
const run = (sim, ops, book = BOOK) => applySimOps(sim, book, ops, S)
const at = (sim, id) => sim.slots.find(slot => slot.id === id)
const have = (sim, id, pred = () => true) => countOf(sim.stock, pile => pile.itemId === id && pred(pile))
const put = (sim, id, count, more = {}) => { const item = BOOK.catalog.find(one => one.id === id); addStockItem(sim.stock, { itemId: id, name: item.name, star: 1, price: item.price, tags: item.tags, ...more }, count); return sim }
/** A board with so much in the store, all of it on the 菜单. */
function board(stock = {}, change = {}) {
  const sim = startSimState(BOOK, null, S)
  Object.assign(sim, change)
  sim.stock = []
  for (const [id, n] of Object.entries(stock)) put(sim, id, n)
  for (const slot of sim.slots) delete slot.menu
  fillMenus(sim, BOOK)
  return sim
}
const close = (sim, book = BOOK) => run(sim, [{ op: 'open_day' }], book).sim

test('what a card writes is cleaned, once or twice the same; with no guest that wants anything there is none of it', () => {
  assert.equal(patronsOn(BOOK), true)
  assert.deepEqual(cleanSimBook(BOOK), BOOK)
  assert.equal(patronsOn(cleanSimBook({ ...RAW, patrons: { base: 10, kinds: [{ name: '闲人' }] } })), false)
  assert.deepEqual(BOOK.catalog.map(item => item.keeps), ['fresh', 'fresh', 'ages', 'keeps'])
})

test('who comes: more with 口碑, 品级 and the days after a 税银 paid, no more than there is room for, nobody where the law has shut the door', () => {
  const guess = { guess: true }
  const come = change => footfallOf(board({}, change), BOOK, 'p', guess)
  assert.equal(come({}).demand, 10)
  assert.equal(come({ fameLevel: 4 }).demand, 19)
  assert.equal(come({ grade: 2 }).demand, 18)
  assert.equal(come({ permit: 3 }).demand, 15)
  assert.equal(come({ permit: 0 }).demand, 10)
  const full = come({ fameLevel: 10, grade: 4 })
  assert.deepEqual([full.demand, full.came], [53, Math.min(53, full.capacity)])
  // Half the seats with nobody there to see to them.
  const sim = board()
  const hall = at(BOOK, 'hall')
  assert.equal(seatsAt(sim, BOOK, at(sim, 'hall'), hall), 20)
  assert.ok(seatsAt(run(sim, [{ op: 'assign', slotId: 'hall', who: '甲' }]).sim, BOOK, { ...at(sim, 'hall'), staff: '甲' }, hall) > 40)
  const shut = board({ noodles: 9 }, { shadow: { shut: 9 } })
  assert.equal(footfallOf(shut, BOOK, 'p').came, 0)
  const closed = close(shut)
  assert.deepEqual([closed.lastReport.earned, have(closed, 'noodles')], [0, 9])
})

test('the 行情 of a day is the same however often it is asked for, and says who comes most', () => {
  const book = cleanSimBook({ ...RAW, patrons: { ...RAW.patrons, mixes: [{ id: 'a', name: '赶集', share: { diner: 9, drinker: 1 } }, { id: 'b', name: '夜雨', share: { drinker: 8, diner: 2 }, more: 0.5 }] } })
  const days = Array.from({ length: 30 }, (_, i) => mixForDay(book, i + 1, 'p').id)
  assert.deepEqual(days, Array.from({ length: 30 }, (_, i) => mixForDay(book, i + 1, 'p').id))
  assert.deepEqual([...new Set(days)].sort(), ['a', 'b'])
  assert.equal(sharesOf({}, book, book.patrons.mixes[1])[0].kind.id, 'drinker')
})

test('each buys of their own kind, the dearest first; with nothing of it they leave a cup of tea', () => {
  const sim = board({ noodles: 30, wine: 2 })
  const { lastReport: report } = close(sim)
  const bought = kind => report.ticks.filter(tick => tick.kind === kind && !tick.missed && !tick.also).map(tick => tick.item)
  assert.deepEqual([...new Set(bought('diner'))], ['阳春面'])
  assert.deepEqual(bought('drinker'), ['女儿红', '女儿红'])
  assert.deepEqual(bought('wanderer'), [])
  // Who had a drink had something with it.
  assert.equal(report.ticks.filter(tick => tick.also).length, 2)
  assert.equal(report.patrons.came, report.patrons.served + report.patrons.missed)
  assert.equal(report.patrons.missed, report.ticks.filter(tick => tick.missed).length)
  assert.deepEqual(report.soldOut.map(item => item.name), ['女儿红'])
  assert.ok(report.lost > 0)
})

test('the books balance: what each paid and a cup of tea a head is the day’s takings, and the store is short of just that', () => {
  const sim = board({ noodles: 12, wine: 3, salve: 4 }, { fameLevel: 6 })
  const funds = sim.funds
  const after = close(sim)
  const { ticks, earned, patrons, soldItems, steps } = after.lastReport
  const sum = list => list.reduce((all, n) => all + n, 0)
  assert.equal(earned, sum(ticks.map(tick => (tick.sale ?? 0) + (tick.tip ?? 0))) + patrons.came * 5)
  assert.equal(after.funds, funds + earned)
  assert.equal(steps.at(-1).running, earned)
  assert.equal(sum(soldItems.map(item => item.count)), 12 + 3 + 4 - sum(after.stock.map(pile => pile.count)))
  assert.deepEqual(close(sim).lastReport.ticks, ticks)
})

test('beforehand it is told about what it comes to, and nothing is sold by looking', () => {
  const sim = board({ noodles: 12, wine: 3, salve: 4 })
  const kept = structuredClone(sim)
  const guess = estimateDailyRevenue(sim, BOOK, S)
  assert.deepEqual(sim, kept)
  assert.ok(guess.patrons.came > 0 && guess.earned > 0)
  const { earned } = close(sim).lastReport
  assert.ok(Math.abs(guess.earned - earned) < earned * 0.5, `${guess.earned} / ${earned}`)
})

test('a 大主顾 takes a table’s worth at once', () => {
  const book = { ...BOOK, patrons: { ...BOOK.patrons, big: 1 } }
  const { ticks } = close(board({ noodles: 30, wine: 9 }, { day: 5 }), book).lastReport
  const big = ticks.filter(tick => tick.big)
  assert.equal(big.length, 1)
  assert.deepEqual([big[0].item, big[0].count >= 3], ['女儿红', true])
  assert.equal(close(board({ noodles: 30, wine: 9 }), book).lastReport.ticks.some(tick => tick.big), false)
})

test('the 菜单: so many places, set whole; what has run out gives way to another of its kind; only what is on it sells', () => {
  const sim = board({ noodles: 5, greens: 5, wine: 5 })
  assert.equal(menuAt(at(sim, 'hall'), at(BOOK, 'hall')), 3)
  const set = run(sim, [{ op: 'menu', slotId: 'hall', items: ['wine'] }, { op: 'menu', slotId: 'rooms', items: [] }]).sim
  assert.deepEqual([at(set, 'hall').menu, at(set, 'rooms').menu], [['wine'], []])
  assert.deepEqual(close(set).lastReport.soldItems.map(item => item.name), ['女儿红'])
  assert.equal(run(sim, [{ op: 'menu', slotId: 'hall', items: ['dragon'] }]).dropped.length, 1)
  set.stock = set.stock.filter(pile => pile.itemId !== 'wine')
  const same = run(set, [{ op: 'menu_same' }]).sim
  assert.deepEqual(new Set([...at(same, 'hall').menu, ...at(same, 'rooms').menu]), new Set(['noodles', 'greens']))
  // 上架 from a page of before puts it on the 菜单.
  assert.deepEqual(at(run(set, [{ op: 'stock_service', slotId: 'rooms', itemId: 'greens' }]).sim, 'rooms').menu, ['greens'])
})

test('a dish goes off after two nights and sells for half, never gone; a 冰窖 keeps it longer', () => {
  let sim = board({ noodles: 400 })
  sim.slots.forEach(slot => { if (slot.id !== 'ice') slot.menu = [] })
  sim = close(sim)
  assert.deepEqual([have(sim, 'noodles'), have(sim, 'noodles', pile => pile.stale), sim.lastReport.spoiled], [400, 0, []])
  sim = close(sim)
  assert.equal(have(sim, 'noodles', pile => pile.stale), 400)
  assert.deepEqual(sim.lastReport.spoiled, [{ name: '阳春面', count: 400 }])
  sim = close(sim)
  assert.equal(have(sim, 'noodles'), 400)
  const [fresh, stale] = [{}, { stale: true }].map(change => { const one = put(board(), 'noodles', 9, change); fillMenus(one, BOOK); return servePatrons(one, BOOK, { seedBase: 'p' }).ticks.find(tick => tick.sale).sale })
  assert.ok(Math.abs(stale - fresh / 2) <= 1)
  // Not good enough for someone in person.
  const kept = put(board(), 'noodles', 1, { stale: true })
  kept.guests = [{ name: '客', faction: '' }]
  assert.equal(run(kept, [{ op: 'gift', who: '甲', itemId: 'noodles' }, { op: 'serve', who: '客', itemId: 'noodles' }]).dropped.length, 2)
  assert.equal(freshDays(board(), BOOK), 2)
  const cold = run(board(), [{ op: 'unlock_slot', slotId: 'ice' }]).sim
  assert.equal(freshDays(cold, BOOK), 3)
  at(cold, 'ice').level = 3
  assert.equal(freshDays(cold, BOOK), 5)
})

test('wine is a tenth dearer for every seven days kept, as far as three', () => {
  const pile = age => ({ itemId: 'wine', age })
  assert.deepEqual([0, 6, 7, 14, 21, 99].map(age => Math.round(agingOf({}, BOOK, pile(age)) * 100)), [0, 0, 10, 20, 30, 30])
  // With 地契, only once the one that has the cellar is bought.
  const deeds = { ...BOOK, deeds: [{ id: 'cellar', opens: { aging: true } }] }
  assert.deepEqual([[], ['cellar']].map(own => agingOf({ deeds: own }, deeds, pile(7))), [0, 0.1])
  let sim = board({ wine: 400 })
  sim.slots.forEach(slot => { slot.menu = [] })
  for (let n = 0; n < 23; n++) sim = close(sim)
  assert.deepEqual(sim.stock.map(one => one.age), [21])
})

test('an order asks for a lot and takes no less, none of it gone off', () => {
  const orders = Array.from({ length: 12 }, (_, day) => buildDailyOrders(BOOK, day + 1, 'p')).flat()
  assert.ok(orders.every(order => order.count >= 2))
  const sim = put(board(), 'noodles', 5)
  put(sim, 'noodles', 9, { stale: true })
  sim.orders = [{ id: 'o', patron: '商会', itemId: 'noodles', itemName: '阳春面', count: 6, daysLeft: 2, reward: 400, done: false }]
  assert.equal(run(sim, [{ op: 'fulfill_order', orderId: 'o' }]).dropped.length, 1)
  put(sim, 'noodles', 3, { star: 2 })
  const paid = run(sim, [{ op: 'fulfill_order', orderId: 'o' }]).sim
  assert.deepEqual([have(paid, 'noodles', pile => !pile.stale), paid.funds - sim.funds], [2, Math.round(400 * (5 + 1.3) / 6)])
})

test('one sold off to the pedlar fetches less than half, as many at once as there are', () => {
  const sim = put(board(), 'noodles', 10)
  const out = run(sim, [{ op: 'sell_stock', itemId: 'noodles', count: 10 }]).sim
  assert.deepEqual([have(out, 'noodles'), out.funds - sim.funds], [0, Math.round(45 * 10 * 0.4)])
  assert.equal(run(sim, [{ op: 'sell_stock', itemId: 'noodles', count: 11 }]).dropped.length, 1)
})

test('a kind of guest that comes with a 地契 does not come before it; the best day there has been is kept', () => {
  const deeds = { ...BOOK, deeds: [{ id: 'up', opens: { kinds: ['wanderer'] } }] }
  assert.deepEqual([[], ['up']].map(own => kindsOpen({ deeds: own }, deeds).length), [2, 3])
  const first = close(board({ noodles: 3 }))
  assert.equal(first.lastReport.records, undefined)
  assert.equal(first.records.earned, first.lastReport.earned)
  const second = close(Object.assign(put(first, 'noodles', 30), { fameLevel: 8, fame: 150 }))
  assert.ok(second.lastReport.records.includes('earned') && second.records.earned > first.records.earned)
})

test('a board from before: what was on show goes back in the store, and a 菜单 is made of what there is', () => {
  const old = startSimState(cleanSimBook({ ...RAW, patrons: undefined }), null, S)
  at(old, 'hall').showcase = { itemId: 'wine', name: '女儿红', star: 2, price: 75, tags: ['酒'], traitMult: 1, count: 3 }
  const sim = simStateOf(BOOK, old, null, S)
  assert.deepEqual([have(sim, 'wine'), at(sim, 'hall').showcase, at(sim, 'hall').menu], [3, null, ['wine']])
  assert.equal(sim.funds, old.funds)
})

test('约进 is what the day comes to once what is ready is in and the menus are put right', () => {
  const BOOK = cleanSimBook({ ...RAW, slots: [...RAW.slots, { id: 'garden', name: '菜畦', kind: 'grow' }] })
  const start = startSimState(BOOK, null, S)
  start.stock = []
  const sim = applySimOps(start, BOOK, [{ op: 'assign', slotId: 'garden', who: '甲' }, { op: 'order', slotId: 'garden', itemId: 'greens' }, { op: 'open_day' }], S).sim
  assert.equal(at(sim, 'garden').status, 'ready')
  const kept = structuredClone(sim)
  const told = estimateOnceReady(sim, BOOK, S)
  assert.deepEqual(sim, kept)
  assert.equal(told.first[0], 'harvest_all')
  assert.ok(told.earned > told.now)
  assert.equal(told.now, estimateDailyRevenue(sim, BOOK, S).earned)
  const done = applySimOps(sim, BOOK, [{ op: 'harvest_all' }, { op: 'menu_same' }], S).sim
  const after = estimateOnceReady(done, BOOK, S)
  assert.equal(after.earned, told.earned)
  assert.equal(after.first, undefined)
})

// ─── 客人跟着货走 (`patrons.follow`) ─────────────────────────────────────────

const FOLLOW = cleanSimBook({ ...RAW, patrons: { ...RAW.patrons, follow: true } })
const followed = (stock, change = {}) => {
  const sim = board(stock, change)
  sim.lastReport = { day: sim.day - 1, patrons: { came: 20 } }
  return sim
}

test('with follow, a kind the house has nothing for comes hardly at all, the others take its place; without, as the day has them', () => {
  assert.equal(FOLLOW.patrons.follow, true)
  assert.deepEqual(cleanSimBook(FOLLOW), FOLLOW)
  const mix = mixForDay(FOLLOW, 1, 'p'), parts = book => Object.fromEntries(sharesOf(followed({ noodles: 30, salve: 30 }), book, mix).map(one => [one.kind.id, Math.round(one.part * 100)]))
  assert.deepEqual(parts(BOOK), { diner: 50, drinker: 30, wanderer: 20 })
  const now = parts(FOLLOW)
  assert.ok(now.drinker <= 3 && now.diner > 60 && now.wanderer > 20, JSON.stringify(now))
  assert.deepEqual(Object.fromEntries(sharesOf(followed({ noodles: 30, salve: 30 }), FOLLOW, mix, { plain: true }).map(one => [one.kind.id, Math.round(one.part * 100)])), { diner: 50, drinker: 30, wanderer: 20 })
})

test('with follow, no more come than there is to put before them; those who went are counted apart, by kind, and are not 没吃上', () => {
  const sim = followed({ noodles: 6, wine: 1 })
  const flow = footfallOf(sim, FOLLOW, 'p', { guess: true })
  assert.deepEqual([flow.ready, flow.came, flow.left, flow.came + flow.left], [7, 7, flow.demand - 7, Math.min(flow.demand, flow.capacity)])
  const { patrons } = servePatrons(structuredClone(sim), FOLLOW, { seedBase: 'p', guess: true })
  assert.deepEqual([patrons.came, patrons.left, patrons.ready, patrons.turned], [7, flow.left, 7, undefined])
  assert.equal(Object.values(patrons.byKind).reduce((sum, one) => sum + (one.left ?? 0), 0), patrons.left)
  assert.ok(patrons.byKind.drinker.left > 0, JSON.stringify(patrons.byKind))
  // Plenty: nobody goes.
  const full = footfallOf(followed({ noodles: 60, wine: 60, salve: 60 }), FOLLOW, 'p', { guess: true })
  assert.deepEqual([full.left, full.came], [0, Math.min(full.demand, full.capacity)])
  // Without it, as ever.
  assert.equal(footfallOf(sim, BOOK, 'p', { guess: true }).left, undefined)
})

test('连庄 counts those who went for want of goods among those who did not eat', () => {
  const streak = { ...BOOK, patrons: { ...BOOK.patrons, streak: { from: 3, more: 0.1, share: 0.7 } } }
  assert.equal(fullHouse(streak, { came: 10, served: 8 }), true)
  assert.equal(fullHouse(streak, { came: 10, served: 8, left: 5 }), false)
})

// ─── 走货、舍饭 (`patrons.lots`, `patrons.alms`) ─────────────────────────────

const OVER = cleanSimBook({
  ...RAW,
  deeds: [{ id: 'front', name: '临街', cost: 100, first: true, opens: {} }],
  catalog: [...RAW.catalog, { id: 'feast', name: '素席', kind: 'product', tier: 'rare', days: 1, from: 'greens', tags: ['菜'] }],
  patrons: { ...RAW.patrons, lots: { share: 0.5, dear: 0.8, most: 4, more: { front: 6 } }, alms: { most: 3, more: { front: 2 }, each: 2, tags: ['菜'] } },
})
const over = (stock, change = {}) => {
  const sim = startSimState(OVER, null, S)
  Object.assign(sim, change)
  sim.stock = []
  for (const [id, count] of Object.entries(stock)) { const item = OVER.catalog.find(one => one.id === id); addStockItem(sim.stock, { itemId: id, name: item.name, star: 1, price: item.price, tags: item.tags }, count) }
  return sim
}

test('without lots a card sells to the pedlar as ever: any number, at four parts in ten', () => {
  assert.equal(BOOK.patrons.lots, undefined)
  const sim = board({ noodles: 30 }), price = BOOK.catalog.find(one => one.id === 'noodles').price
  const sold = run(sim, [{ op: 'sell_stock', itemId: 'noodles', count: 30 }])
  assert.equal(sold.sim.funds - sim.funds, Math.round(30 * price * LOT_SHARE))
  assert.equal(sold.sim.moved, undefined)
  assert.equal(lotRoom(sim, BOOK), Infinity)
  assert.equal(run(sim, [{ op: 'alms', itemId: 'noodles', count: 2 }]).dropped.length, 1)
  assert.equal(run(sim, [{ op: 'keep_over' }]).dropped.length, 1)
})

test('走货: so many a day at the card\'s share, the dearest kind for more; a 地契 makes it more; past it nothing goes', () => {
  assert.deepEqual(OVER.patrons.lots, { share: 0.5, dear: 0.8, most: 4, more: { front: 6 } })
  const sim = over({ noodles: 10, feast: 3 }), price = id => OVER.catalog.find(one => one.id === id).price
  assert.equal(lotRoom(sim, OVER), 4)
  const first = run(sim, [{ op: 'sell_stock', itemId: 'noodles', count: 10 }], OVER)
  assert.equal(have(first.sim, 'noodles'), 6)
  assert.equal(first.sim.funds - sim.funds, Math.round(4 * price('noodles') * 0.5))
  assert.match(first.notes[0], /阳春面×4/)
  assert.equal(lotRoom(first.sim, OVER), 0)
  assert.equal(run(first.sim, [{ op: 'sell_stock', itemId: 'noodles' }], OVER).dropped.length, 1)
  // The dearest kind goes for more of what it is worth.
  assert.equal(lotWorth(sim, OVER, [{ ...sim.stock.find(pile => pile.itemId === 'feast'), count: 1 }]), Math.round(price('feast') * 0.8))
  // With the 地契 bought back, ten a day; a new day, and he takes again.
  assert.equal(lotRoom({ ...first.sim, deeds: ['front'] }, OVER), 6)
  assert.equal(lotRoom({ ...first.sim, day: first.sim.day + 1 }, OVER), 4)
})

test('舍饭: food given away for the name of the house, a point for every so many, so many a day; not what has gone off, nor what the card does not name', () => {
  const sim = over({ noodles: 10, salve: 5 })
  assert.equal(almsRoom(sim, OVER), 3)
  assert.equal(almsFit(OVER, sim.stock.find(pile => pile.itemId === 'salve')), false)
  assert.equal(run(sim, [{ op: 'alms', itemId: 'salve' }], OVER).dropped.length, 1)
  const one = run(sim, [{ op: 'alms', itemId: 'noodles' }], OVER)
  assert.equal(one.sim.fame, sim.fame)
  assert.equal(one.sim.funds, sim.funds)
  const more = run(one.sim, [{ op: 'alms', itemId: 'noodles', count: 9 }], OVER)
  assert.equal(have(more.sim, 'noodles'), 7)
  assert.equal(more.sim.fame, sim.fame + 1)
  assert.equal(almsRoom(more.sim, OVER), 0)
  assert.equal(run(more.sim, [{ op: 'alms', itemId: 'noodles' }], OVER).dropped.length, 1)
  const stale = over({})
  addStockItem(stale.stock, { itemId: 'noodles', name: '阳春面', star: 1, price: 30, tags: ['菜'], stale: true }, 4)
  assert.equal(run(stale, [{ op: 'alms', itemId: 'noodles' }], OVER).dropped.length, 1)
})

test('at closing what goes off tonight is sent to the pedlar, as far as he takes any, unless the keeper said to keep it', () => {
  const start = () => { const sim = over({}, { slots: startSimState(OVER, null, S).slots.map(slot => ({ ...slot, menu: [] })) }); addStockItem(sim.stock, { itemId: 'noodles', name: '阳春面', star: 1, price: 30, tags: ['菜'], age: 1 }, 6); addStockItem(sim.stock, { itemId: 'greens', name: '青菜', star: 1, price: 20, tags: ['菜'] }, 5); return sim }
  const sim = start()
  assert.equal(autoLot(sim, OVER), true)
  const closed = run(sim, [{ op: 'open_day' }], OVER).sim
  assert.deepEqual(closed.lastReport.lot, { count: 4, cash: Math.round(4 * 30 * 0.5), items: [{ name: '阳春面', count: 4 }] })
  // The two he did not take have gone off; what was fresh is a day older.
  assert.deepEqual(closed.lastReport.spoiled, [{ name: '阳春面', count: 2 }])
  assert.equal(have(closed, 'greens', pile => pile.age === 1), 5)
  // Kept: nothing goes, all six go off.
  const kept = run(start(), [{ op: 'keep_over' }, { op: 'open_day' }], OVER).sim
  assert.equal(kept.keepOver, true)
  assert.equal(kept.lastReport.lot, undefined)
  assert.deepEqual(kept.lastReport.spoiled, [{ name: '阳春面', count: 6 }])
  assert.equal(autoLot(run(kept, [{ op: 'keep_over', off: true }], OVER).sim, OVER), true)
  assert.equal(lotAtClosing(board({ noodles: 5 }), BOOK), null)
})

test('what is over: the cheapest of a kind there is more of than a day\'s guests ask for, not what gets dearer for keeping', () => {
  assert.equal(spareOf(over({ noodles: 6 }), OVER, 'p'), null)
  const much = spareOf(over({ noodles: 60, feast: 5, wine: 80 }), OVER, 'p')
  assert.equal(much.itemId, 'noodles')
  assert.ok(much.count >= 3 && much.count < 60)
  assert.equal(spareOf(over({ wine: 80 }), OVER, 'p'), null)
})

test('a card can say how far what makes things dearer adds up', () => {
  const book = cleanSimBook({ ...RAW, patrons: { ...RAW.patrons, most: { dear: 0.1, tips: 0.05 } } })
  assert.deepEqual(book.patrons.most, { dear: 0.1, tips: 0.05 })
  assert.equal(BOOK.patrons.most, undefined)
  const bonuses = { sources: [{ effect: { id: 'mult_tag', size: 'large', tag: '菜' } }, { effect: { id: 'mult_tag', size: 'large', tag: '菜' } }, { effect: { id: 'mult_tag', size: 'large', tag: '菜' } }] }
  assert.equal(tagDearer(bonuses, ['菜']), 1.5)
  assert.equal(tagDearer(bonuses, ['菜'], 0.1), 1.1)
})

test('舍饭 with the name of the house as high as it goes brings guests the day after instead', () => {
  const sim = over({ noodles: 10 }, { fame: 180, fameLevel: 10 })
  const given = run(sim, [{ op: 'alms', itemId: 'noodles', count: 3 }], OVER)
  assert.equal(given.sim.fame, 180)
  assert.deepEqual(given.sim.callers, { day: sim.day + 1, n: 1 })
  assert.match(given.notes[0], /明天会多来 1 位客人/)
  const why = day => footfallOf({ ...given.sim, day }, OVER, 'p', { guess: true }).why.find(one => one.id === 'alms')?.n ?? 0
  assert.deepEqual([why(sim.day), why(sim.day + 1), why(sim.day + 2)], [0, 1, 0])
})

test('the bag cannot freshen yesterday’s food', () => {
  const book = { ...BOOK, catalog: BOOK.catalog.map(item => ({ ...item, bag: true, keeps: 'fresh' })) }
  for (const change of [{ stale: true }, { age: 1 }, {}]) {
    const sim = put(board(), 'noodles', 1, change)
    const got = applySimOps(sim, book, [{ op: 'to_bag', itemId: 'noodles' }], { game: { things: {} } })
    assert.equal(got.done.length, change.stale || change.age ? 0 : 1)
  }
})

test('the pedlar takes and pays for the freshness selected', () => {
  const sim = put(board({ noodles: 4 }), 'noodles', 4, { stale: true, age: 3 })
  for (const stale of [false, true]) {
    const sale = run(sim, [{ op: 'sell_stock', itemId: 'noodles', count: 4, stale }], OVER).sim
    assert.equal(have(sale, 'noodles', pile => Boolean(pile.stale) === stale), 0)
    assert.equal(sale.funds - sim.funds, run(put(board(), 'noodles', 4, { stale }), [{ op: 'sell_stock', itemId: 'noodles', count: 4 }], OVER).sim.funds - sim.funds)
  }
})

test('consecutive alms keep both days of callers', () => {
  const give = sim => run(sim, [{ op: 'alms', itemId: 'noodles', count: 3 }], OVER).sim
  const first = give(over({ noodles: 10 }, { fame: 180, fameLevel: 10 }))
  const second = give({ ...first, day: first.day + 1 })
  for (const day of [first.day + 1, first.day + 2]) assert.equal(footfallOf({ ...second, day }, OVER, 'p').why.find(one => one.id === 'alms')?.n, 1)
})

test('follow has no minimum table or tea when sold out', () => {
  for (const n of [0, 1, 3]) {
    const { patrons, earned } = servePatrons(followed(n ? { noodles: n } : {}), FOLLOW, { seedBase: 'p', guess: true })
    assert.equal(patrons.came, n)
    if (!n) assert.deepEqual([patrons.missed, earned], [0, 0])
  }
})

test('whole lots and large alms are not clipped at 99', () => {
  for (const op of ['sell_stock', 'alms']) {
    const book = op === 'sell_stock' ? BOOK : { ...OVER, patrons: { ...OVER.patrons, alms: { ...OVER.patrons.alms, most: 99, more: { back: 60 } } } }
    const sale = run(board({ noodles: 150 }, { deeds: ['back'] }), [{ op, itemId: 'noodles', count: 150 }], book)
    assert.equal(have(sale.sim, 'noodles'), 0)
  }
})

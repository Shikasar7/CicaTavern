// 成批生产 (web/shared/sim/yield.js): a card that writes `production` grows and makes by the batch, and whoever is posted
// goes on with the 单子 by themselves; a card that does not plays as it did.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { SIM_ARCHETYPES, cleanSimBook, withDynamicCast } from '../web/shared/sim/archetypes.js'
import { applySimOps, simStateOf, startSimState } from '../web/shared/sim/engine.js'
import { batchAt, batchOn, plotsAt, rollUnitStar, skillAt, unitOdds } from '../web/shared/sim/yield.js'
import { addStockItem, countOf, takeMany, takeStockItem } from '../web/shared/sim/stock.js'
import { playGame, trialBook } from '../web/shared/sim/trial.js'

const RAW = {
  level: 'on', archetype: 'estate', startFunds: 1000, goals: { enabled: false }, features: { counter: false, orders: false },
  production: { perPlot: 2, goodHarvest: 0, peak: 0.05 },
  slots: [{ id: 'hall', name: '大堂', kind: 'service' }, { id: 'garden', name: '菜畦', kind: 'grow' }, { id: 'kitchen', name: '后厨', kind: 'craft', batch: { base: 3, perLevel: 1 } }],
  catalog: [
    { id: 'greens', name: '青菜', kind: 'crop', tier: 'cheap', days: 1, regrow: 3, tags: ['菜'] }, { id: 'grain', name: '高粱', kind: 'crop', tier: 'normal', days: 2, tags: ['酒'] },
    { id: 'noodles', name: '阳春面', kind: 'product', tier: 'cheap', days: 1, from: 'greens', tags: ['菜'] }, { id: 'secret', name: '秘方汤', kind: 'product', tier: 'fine', days: 1, from: 'greens', tags: ['菜'], lockedByRecipe: true },
  ],
  relics: [{ id: 'sign', name: '匾', starter: true, effects: [{ id: 'mood_care', size: 'small' }] }],
  cast: [{ name: '甲', initialBond: 0, stats: { craft: 12 } }, { name: '乙', initialBond: 0, stats: { craft: 10 } }],
}
const BOOK = cleanSimBook(RAW)
const S = { seedBase: 'y' }
const fresh = (book = BOOK) => startSimState(book, null, S)
const run = (sim, ops, book = BOOK, seed = S) => applySimOps(sim, book, ops, seed)
const at = (sim, id) => sim.slots.find(slot => slot.id === id)
const have = (sim, id) => countOf(sim.stock, pile => pile.itemId === id)
const put = (sim, id, count, star = 1) => { const item = BOOK.catalog.find(one => one.id === id); addStockItem(sim.stock, { itemId: id, name: item.name, star, price: item.price, tags: item.tags }, count); return sim }

test('what a card writes is cleaned, once or twice the same; without it none of it is on the book', () => {
  assert.equal(batchOn(BOOK), true)
  assert.deepEqual(cleanSimBook(BOOK), BOOK)
  assert.deepEqual([at(BOOK, 'garden').plots, at(BOOK, 'kitchen').batch], [{ base: 4, perLevel: 2 }, { base: 3, perLevel: 1 }])
  const plain = cleanSimBook({ ...RAW, production: undefined })
  assert.equal(batchOn(plain), false)
  assert.equal(plain.slots.some(slot => slot.plots || slot.batch), false)
  // Made is worth three times what it is made of.
  assert.deepEqual(BOOK.catalog.slice(0, 3).map(item => [item.cost, item.price]), [[6, 15], [14, 30], [5, 45]])
  assert.equal(plain.catalog[0].price, 36)
})

test('plots and the pot grow with the place, and with a 地契', () => {
  const def = at(BOOK, 'garden')
  assert.deepEqual([1, 2, 3, 4, 5].map(level => plotsAt({ id: 'garden', level }, def, {}, BOOK)), [4, 6, 8, 10, 14])
  assert.equal(plotsAt({ id: 'garden', level: 3, path: 'wide' }, def, {}, BOOK), 10)
  assert.deepEqual([1, 5].map(level => batchAt({ id: 'kitchen', level }, at(BOOK, 'kitchen'), {}, BOOK)), [3, 9])
  const deeds = { ...BOOK, deeds: [{ id: 'back', opens: { plots: { garden: 4 } } }] }
  assert.deepEqual([[], ['back']].map(own => plotsAt({ id: 'garden', level: 1 }, def, { deeds: own }, deeds)), [4, 8])
})

test('a 单子 with someone posted begins at once for no time of the keeper; with nobody it waits, and by hand it takes one', () => {
  const staffed = run(fresh(), [{ op: 'assign', slotId: 'garden', who: '甲' }, { op: 'order', slotId: 'garden', itemId: 'greens' }]).sim
  assert.deepEqual([at(staffed, 'garden').status, at(staffed, 'garden').count, staffed.ap, staffed.funds], ['working', 4, 3, 1000 - 4 * 6])
  const alone = run(fresh(), [{ op: 'order', slotId: 'garden', itemId: 'greens' }]).sim
  assert.deepEqual([at(alone, 'garden').status, at(alone, 'garden').stalled, alone.ap], ['idle', 'hands', 3])
  // Someone sent there goes on with it.
  assert.equal(at(run(alone, [{ op: 'assign', slotId: 'garden', who: '乙' }]).sim, 'garden').status, 'working')
  const byHand = run(alone, [{ op: 'plant', slotId: 'garden', itemId: 'grain' }]).sim
  assert.deepEqual([at(byHand, 'garden').status, at(byHand, 'garden').order.itemId, byHand.ap], ['working', 'grain', 2])
  const tired = { ...alone, ap: 0 }
  const out = run(tired, [{ op: 'plant', slotId: 'garden', itemId: 'greens' }])
  assert.equal(out.dropped.length, 1)
  assert.deepEqual(out.sim, tired)
  // What the house does not know, or not at that place, cannot be put down.
  assert.equal(run(fresh(), [{ op: 'order', slotId: 'kitchen', itemId: 'secret' }, { op: 'order', slotId: 'garden', itemId: 'noodles' }]).dropped.length, 2)
})

test('money for three plots sows three; none at all, and it says so', () => {
  const poor = run({ ...fresh(), funds: 20 }, [{ op: 'assign', slotId: 'garden', who: '甲' }, { op: 'order', slotId: 'garden', itemId: 'greens' }]).sim
  assert.deepEqual([at(poor, 'garden').count, poor.funds], [3, 2])
  const broke = run({ ...fresh(), funds: 3 }, [{ op: 'assign', slotId: 'garden', who: '甲' }, { op: 'order', slotId: 'garden', itemId: 'greens' }]).sim
  assert.deepEqual([at(broke, 'garden').status, at(broke, 'garden').stalled, broke.funds], ['idle', 'funds', 3])
})

test('换单后收完当前这茬草药就改种青菜，单收和全收都不续种旧单', () => {
  const book = cleanSimBook({ ...RAW, catalog: [...RAW.catalog, { id: 'herbs', name: '草药', kind: 'crop', tier: 'cheap', days: 2, regrow: 3 }] })
  const slotId = 'garden'
  const next = { op: 'order', slotId, itemId: 'greens' }
  const day = { op: 'open_day' }
  const start = run(fresh(book), [{ op: 'assign', slotId, who: '甲' }, { op: 'order', slotId, itemId: 'herbs' }, day], book).sim
  for (const op of ['harvest', 'harvest_all']) {
    const ordered = run(start, [next], book).sim
    assert.equal(at(ordered, slotId).itemId, 'herbs')
    assert.equal(at(ordered, slotId).order.itemId, 'greens')
    const ready = run(ordered, [day], book).sim
    const got = run(ready, [{ op, slotId }], book)
    assert.equal(got.harvests[0].itemId, 'herbs')
    assert.equal(at(got.sim, slotId).itemId, 'greens')
    assert.equal(ready.funds - got.sim.funds, 24)
  }
})

test('three crops of one sowing, two pieces a plot, then sown again by themselves', () => {
  let sim = run(fresh(), [{ op: 'assign', slotId: 'garden', who: '甲' }, { op: 'order', slotId: 'garden', itemId: 'greens' }]).sim
  const spent = []
  for (let n = 0; n < 4; n++) {
    sim = run(sim, [{ op: 'open_day' }]).sim
    sim.cast.甲.energy = 3
    if (!at(sim, 'garden').staff) sim = run(sim, [{ op: 'assign', slotId: 'garden', who: '甲' }]).sim
    const before = sim.funds
    const got = run(sim, [{ op: 'harvest_all' }])
    assert.equal(got.harvests[0].count, 8)
    assert.equal(got.harvests[0].stars.reduce((sum, n) => sum + n, 0), 8)
    assert.match(got.notes.join(), /收了【青菜×8】/)
    sim = got.sim
    spent.push(before - sim.funds)
    assert.equal(at(sim, 'garden').status, 'working')
  }
  // Only the third has the plots sown anew.
  assert.deepEqual(spent, [0, 0, 24, 0])
})

test('the same day and place gives the same make however often it is asked; double is the whole batch', () => {
  const ready = run(run(fresh(), [{ op: 'assign', slotId: 'garden', who: '甲' }, { op: 'order', slotId: 'garden', itemId: 'greens' }]).sim, [{ op: 'open_day' }]).sim
  const take = book => run(ready, [{ op: 'harvest', slotId: 'garden' }], book).harvests[0]
  assert.deepEqual(take(BOOK), take(BOOK))
  const lucky = take({ ...BOOK, production: { ...BOOK.production, goodHarvest: 1 } })
  assert.deepEqual([lucky.good, lucky.count], [true, 16])
})

test('a pot only takes what there is, and goes on when there is more; nothing gone off goes in', () => {
  const posted = run(fresh(), [{ op: 'assign', slotId: 'kitchen', who: '甲' }, { op: 'assign', slotId: 'garden', who: '乙' }, { op: 'order', slotId: 'kitchen', itemId: 'noodles' }]).sim
  assert.equal(at(posted, 'kitchen').stalled, 'stock')
  const two = run(put(structuredClone(posted), 'greens', 2), [{ op: 'order', slotId: 'kitchen', itemId: 'noodles' }]).sim
  assert.deepEqual([at(two, 'kitchen').count, have(two, 'greens')], [2, 0])
  const old = structuredClone(posted)
  old.stock.push({ itemId: 'greens', name: '青菜', star: 1, price: 15, tags: ['菜'], traitMult: 1, stale: true, count: 5 })
  assert.equal(at(run(old, [{ op: 'order', slotId: 'kitchen', itemId: 'noodles' }]).sim, 'kitchen').status, 'idle')
  // The garden's crop goes straight into the pot that waited for it.
  let sim = run(posted, [{ op: 'order', slotId: 'garden', itemId: 'greens' }, { op: 'open_day' }]).sim
  sim = run(sim, [{ op: 'harvest_all' }]).sim
  assert.deepEqual([at(sim, 'kitchen').status, at(sim, 'kitchen').count, have(sim, 'greens')], ['working', 3, 5])
})

test('seen to in person: an hour, once a batch, each piece a step better and the best no better', () => {
  let sim = run(fresh(), [{ op: 'assign', slotId: 'garden', who: '甲' }, { op: 'order', slotId: 'garden', itemId: 'greens' }]).sim
  const plain = run(run(sim, [{ op: 'open_day' }]).sim, [{ op: 'harvest_all' }]).harvests[0]
  const twice = run(sim, [{ op: 'tend', slotId: 'garden' }, { op: 'tend', slotId: 'garden' }])
  assert.deepEqual([twice.done.length, twice.dropped.length, twice.sim.ap], [1, 1, 2])
  const seen = run(run(twice.sim, [{ op: 'open_day' }]).sim, [{ op: 'harvest_all' }]).harvests[0]
  assert.deepEqual(seen.stars, [0, plain.stars[0], plain.stars[1], plain.stars[2] + plain.stars[3]])
  assert.equal(run(fresh(), [{ op: 'tend', slotId: 'garden' }]).dropped.length, 1)
})

test('the odds: nearly none of the best from nobody in a bare place, twice what the card asks from the best', () => {
  const near = (got, want) => got.forEach((n, i) => assert.ok(Math.abs(n - want[i]) < 1e-9, `${got} / ${want}`))
  near(unitOdds(0, 1), [0.6, 0.3, 0.09, 0.01])
  near(unitOdds(9, 5), [0.15, 0.4, 0.35, 0.1])
  assert.ok(skillAt(0.3, 3) > skillAt(0.3, 1))
  assert.deepEqual([0, 0.09, 0.2, 0.9].map(roll => rollUnitStar(() => roll, 0)), [4, 3, 2, 1])
})

test('the store: piles of one age together, the freshest taken first, a lot out of as many piles as it takes', () => {
  const stock = []
  const wine = more => ({ itemId: 'wine', name: '酒', star: 1, price: 10, tags: [], ...more })
  addStockItem(stock, wine({ age: 3 }), 2)
  addStockItem(stock, wine(), 2)
  addStockItem(stock, wine(), 1)
  assert.deepEqual(stock.map(pile => [pile.age ?? 0, pile.count]), [[3, 2], [0, 3]])
  assert.equal(takeStockItem(stock, () => true).age, undefined)
  assert.equal(takeMany(stock, () => true, 9), null)
  assert.deepEqual(takeMany(stock, () => true, 3).map(pile => [pile.age ?? 0, pile.count]), [[3, 2], [0, 1]])
  assert.deepEqual(stock.map(pile => pile.count), [1])
})

test('a board from before there were batches: what was in the ground comes up as one plot, and the place goes on with it', () => {
  const old = startSimState(cleanSimBook({ ...RAW, production: undefined }), null, S)
  Object.assign(at(old, 'garden'), { status: 'ready', itemId: 'greens', itemName: '青菜', staff: '甲' })
  const sim = simStateOf(BOOK, old, null, S)
  assert.deepEqual([at(sim, 'garden').count, at(sim, 'garden').order], [1, { itemId: 'greens' }])
  const got = run(sim, [{ op: 'harvest_all' }])
  assert.equal(got.harvests[0].count, 2)
  assert.equal(at(got.sim, 'garden').count, 4)
  // And back: a card that gives the batches up again leaves nothing of them on the board.
  assert.equal(JSON.stringify(simStateOf(cleanSimBook({ ...RAW, production: undefined }), got.sim, null, S)).includes('"order"'), false)
})

// Money, 口碑 and takings on non-batch cards. Rebased after orders and haggling began updating fame level before closing.
// Again since 好感 comes slower and an option that costs may come to more (user 2026-12-17: 好感度升满一般需要 20 天以上；
// 付出和回报不成正比): their money follows who is fond of the house and what its events give.
const BEFORE = {
  estate: ['d88738da7bb6', '1de7a8b3ad4f', '6864fe8f3834'], farm: ['04c0f8a62bb1', 'd5a25a18f9a5', '9b8e6a13ad48'],
  pawn: ['d7ba6eaedaf8', '5cf693d57424', '99146ccf7dff'], bistro: ['b5413facf8d2', '8b3d68bacd26', '5708c0a14575'],
}
test('a card that writes none of it plays, day by day, as it did', () => {
  for (const archetype of SIM_ARCHETYPES) {
    const book = trialBook(withDynamicCast(cleanSimBook({ level: 'on', archetype }), ['苏绾', '陆沉']))
    const games = [0, 4, 8].map(n => {
      const days = []
      playGame(book, n, ['careful', 'usual', 'careless'][n / 4], 'none', sim => days.push(`${sim.funds}:${sim.fame}:${sim.lastReport.earned}`))
      return createHash('sha1').update(JSON.stringify(days)).digest('hex').slice(0, 12)
    })
    assert.deepEqual(games, BEFORE[archetype], archetype)
  }
})

test('flat batch speed is quoted and charged only once', async () => {
  const { batchPlan } = await import('../web/shared/sim/yield.js')
  const book = cleanSimBook({ ...RAW, catalog: RAW.catalog.map(item => ({ ...item, days: 5 })), relics: [{ ...RAW.relics[0], effects: [{ id: 'grow_speed', size: 'medium' }] }] })
  const start = fresh(book)
  const plan = batchPlan(start, book, at(start, 'garden'), { byKeeper: true, item: book.catalog[0] })
  const sim = run(start, [{ op: 'assign', slotId: 'garden', who: '甲' }, { op: 'order', slotId: 'garden', itemId: 'greens' }], book).sim
  sim.weather = { id: 'sunny' }
  const next = run(sim, [{ op: 'open_day' }], book).sim
  assert.deepEqual([plan.days, at(sim, 'garden').daysLeft, at(next, 'garden').daysLeft], [4, 4, 3])
})

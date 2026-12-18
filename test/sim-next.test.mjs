// 下一步 (web/shared/sim/next.js): what is nearest, so there is always something to go for.
import test from 'node:test'
import assert from 'node:assert/strict'
import { cleanSimBook } from '../web/shared/sim/archetypes.js'
import { applySimOps, startSimState } from '../web/shared/sim/engine.js'
import { buysNow, dueToday, levelGives, netOf, nextSteps, shortest, spareWays } from '../web/shared/sim/next.js'

const RAW = {
  level: 'on', archetype: 'estate', startFunds: 100, goals: { everyDays: 7, seasons: [1000, 2000, 3000, 4000] }, features: { counter: false, orders: false },
  endings: [{ id: 'kept', name: '店还在', when: { debt: 'paid' } }], debt: { name: '赎店', total: 99, due: 49 },
  production: {}, patrons: { base: 10, kinds: [{ id: 'diner', name: '食客', wants: ['菜'] }] },
  deeds: [{ id: 'back', name: '后院', cost: 2000, first: true, opens: { plots: { garden: 4 } } }, { id: 'up', name: '二楼', cost: 3000, opens: { seats: { hall: 10 } } }],
  upgrades: [250, 750, 2000, 5000],
  grades: [{ name: '小店' }, { name: '有名', asks: [{ id: 'patrons', need: 15 }, { id: 'deeds', need: 1 }], gives: [{ id: 'relic', value: 1 }, { id: 'rank', value: 2 }] }, { name: '老号', asks: [{ id: 'recipes', need: 1 }], gives: [{ id: 'ap', value: 1 }] }, { name: '以后', volume: 2 }],
  slots: [{ id: 'hall', name: '大堂', kind: 'service' }, { id: 'garden', name: '菜畦', kind: 'grow' }, { id: 'stage', name: '台子', kind: 'service', unlocked: false, unlockCost: 400 }],
  catalog: [{ id: 'greens', name: '青菜', kind: 'crop', tier: 'cheap', days: 1, tags: ['菜'] }, { id: 'feast', name: '大菜', kind: 'product', from: 'greens', tier: 'fine', days: 1, tags: ['菜'], lockedByRecipe: true, rank: 2 }],
  relics: [{ id: 'sign', name: '匾', starter: true, effects: [{ id: 'mood_care', size: 'small' }] }],
  cast: [{ name: '甲', initialBond: 0 }],
}
const BOOK = cleanSimBook(RAW)
const S = { seedBase: 'n' }
const fresh = (change = {}) => Object.assign(startSimState(BOOK, null, S), { stock: [] }, change)

test('three things at most: the chapter’s nearest, the next thing money buys, what is due today', () => {
  const steps = nextSteps(fresh({ records: { patrons: 12 } }), BOOK)
  assert.deepEqual(steps.map(step => step.kind), ['grade', 'buy', 'today'])
  assert.deepEqual([steps[0].id, steps[0].have, steps[0].need, steps[0].done, steps[0].of], ['patrons', 12, 15, 0, 2])
  assert.deepEqual(steps[0].gives, [{ id: 'relic', value: 1 }, { id: 'rank', value: 2 }])
  assert.deepEqual([steps[1].what, steps[1].cost, steps[1].short, steps[1].days], ['upgrade', 250, 150, 1])
  assert.deepEqual([steps[2].what, steps[2].id], ['stalled', 'garden'])
})

test('what there is the money for comes first, a 地契 before all; how far off goes by what the house makes of a day', () => {
  assert.equal(netOf(fresh()), 150)
  const sim = fresh({ recent: [100, 200, 300] })
  assert.equal(netOf(sim), 200)
  assert.deepEqual(buysNow(sim, BOOK).map(one => [one.what, one.days]).at(-1), ['deed', 10])
  assert.deepEqual(buysNow({ ...sim, funds: 500 }, BOOK)[0].what, 'slot')
  const rich = { ...sim, funds: 2500 }
  assert.deepEqual([buysNow(rich, BOOK)[0].what, buysNow(rich, BOOK)[0].op], ['deed', { op: 'redeem', id: 'back' }])
  // Got, the next takes its place.
  const then = applySimOps(rich, BOOK, [buysNow(rich, BOOK)[0].op], S).sim
  assert.notEqual(buysNow(then, BOOK)[0].id, 'back')
  assert.ok(buysNow(then, BOOK).some(one => one.id === 'up'))
})

test('a 方子 only from the 品级 its 档 comes with; a step of a later 卷 is not one to go for yet', () => {
  const ids = grade => buysNow(fresh({ grade }), BOOK).filter(one => one.what === 'recipe').length
  assert.deepEqual([ids(0), ids(1)], [0, 1])
  const learnt = applySimOps(fresh({ grade: 1, funds: 1800 }), BOOK, [{ op: 'buy_recipe', itemId: 'feast' }], S)
  assert.deepEqual([learnt.sim.unlockedRecipes, learnt.sim.funds], [['feast'], 0])
  assert.equal(applySimOps(fresh({ funds: 1800 }), BOOK, [{ op: 'buy_recipe', itemId: 'feast' }], S).dropped.length, 1)
  assert.equal(nextSteps(fresh({ grade: 2 }), BOOK).some(step => step.kind === 'grade'), false)
})

test('what another level gives, as the button says it', () => {
  const gives = (id, level) => levelGives(fresh(), BOOK, { id, level }).map(one => `${one.id}${one.n}`)
  assert.deepEqual(gives('garden', 1), ['plots2'])
  assert.deepEqual(gives('garden', 2), ['plots2', 'hands1', 'path1'])
  assert.deepEqual(gives('garden', 4), ['plots4', 'hands1'])
  assert.deepEqual(gives('hall', 1), ['seats4'])
  assert.deepEqual(gives('hall', 5), [])
})

test('a place with nobody to put there says so, and whom to get with the 招贤帖 in hand', () => {
  const book = cleanSimBook({ ...RAW, recruits: [{ name: '老赵', star: 1, role: '烧火', lean: 'craft' }] })
  const sim = startSimState(book, null, { seedBase: 'n' })
  const garden = sim.slots.find(slot => book.slots.find(def => def.id === slot.id).kind === 'grow')
  garden.order = { itemId: book.catalog.find(item => item.kind === 'crop').id }
  for (const slot of sim.slots) if (slot !== garden) slot.unlocked = book.slots.find(def => def.id === slot.id).kind === 'service'
  const hall = sim.slots.find(slot => slot.unlocked && slot !== garden)
  hall.staff = book.cast[0].name
  hall.aides = book.cast.slice(1).map(one => one.name)
  sim.orders = []
  assert.deepEqual(dueToday({ ...sim, tokens: 3 }, book), { what: 'recruit', count: 3 })
  assert.equal(dueToday({ ...sim, tokens: 0 }, book).what, 'stalled')
})

test('what will not wait: the 税银 before an order, an order before an idle place', () => {
  const sim = fresh({ orders: [{ id: 'o', itemId: 'greens', itemName: '青菜', count: 3, daysLeft: 1, reward: 9 }] })
  assert.deepEqual([dueToday(sim, BOOK).what, dueToday(sim, BOOK).have], ['order', 0])
  assert.equal(dueToday({ ...sim, day: 7 }, BOOK).what, 'goal')
  assert.equal(dueToday({ ...sim, day: 47 }, BOOK).what, 'debt')
  const busy = applySimOps(fresh(), BOOK, [{ op: 'assign', slotId: 'garden', who: '甲' }, { op: 'order', slotId: 'garden', itemId: 'greens' }], S).sim
  assert.equal(dueToday(busy, BOOK), null)
  busy.stock.push({ itemId: 'greens', name: '青菜', star: 1, price: 15, tags: ['菜'], count: 4, age: 1 })
  assert.deepEqual(dueToday(busy, BOOK), { what: 'off', count: 4 })
})

test('the kind most short yesterday is said, gone for want of goods or not served; a few, or a small share, is not', () => {
  const book = cleanSimBook({ ...RAW, patrons: { base: 10, kinds: [{ id: 'diner', name: '食客', wants: ['菜'] }, { id: 'drinker', name: '酒客', wants: ['酒'] }] } })
  const sim = startSimState(book, null, { seedBase: 'n' })
  sim.orders = []
  const said = byKind => shortest({ ...sim, lastReport: { day: sim.day - 1, patrons: { came: 30, left: 6, byKind } } }, book)
  assert.deepEqual(said({ diner: { came: 20, served: 19 }, drinker: { came: 10, served: 8, left: 6 } }), { what: 'short', kind: '酒客', wants: ['酒'], count: 8, left: 6 })
  assert.equal(said({ diner: { came: 20, served: 18 }, drinker: { came: 10, served: 10 } }), null)
  assert.equal(shortest({ ...sim, lastReport: { day: sim.day - 1, patrons: { came: 100, byKind: { diner: { came: 100, served: 92 } } } } }, book), null)
})

test('多出来的货: with 走货 or 舍饭 on a card, what is over is said with the ways out that are open; without, only what goes off', () => {
  const raw = { ...RAW, catalog: [...RAW.catalog, { id: 'cake', name: '干粮', kind: 'product', from: 'greens', tier: 'cheap', days: 1, tags: ['干粮'], keeps: 'keeps' }] }
  const book = cleanSimBook({ ...raw, patrons: { ...raw.patrons, lots: { share: 0.5, most: 5 }, alms: { most: 2, each: 2, tags: ['菜'] } } })
  const sim = Object.assign(startSimState(book, null, S), { orders: [] })
  for (const slot of sim.slots) if (slot.id === 'garden') Object.assign(slot, { status: 'working', order: { itemId: 'greens' }, staff: '甲' })
  sim.stock = [{ itemId: 'greens', name: '青菜', star: 1, price: 20, tags: ['菜'], count: 80 }]
  const said = spareWays(sim, book)
  assert.equal(said.what, 'spare')
  assert.equal(said.name, '青菜')
  assert.deepEqual(said.ways, ['lot', 'alms', 'keep'])
  assert.equal(said.into, '干粮')
  assert.equal(dueToday(sim, book).what, 'spare')
  // The pedlar and the door both done with for the day: what it can be made into is still a way.
  assert.deepEqual(spareWays({ ...sim, moved: { day: sim.day, lot: 5, alms: 2 } }, book).ways, ['keep'])
  assert.equal(spareWays({ ...sim, stock: [{ ...sim.stock[0], count: 4 }] }, book), null)
  // A card without them says nothing of it.
  const plain = cleanSimBook(raw), old = Object.assign(startSimState(plain, null, S), { orders: [], stock: sim.stock.map(pile => ({ ...pile })) })
  for (const slot of old.slots) if (slot.id === 'garden') Object.assign(slot, { status: 'working', order: { itemId: 'greens' }, staff: '甲' })
  assert.notEqual(dueToday(old, plain)?.what, 'spare')
})

// 外出 (web/shared/sim/trek.js): a day out with a few of the house: walked by a list of choices, the same on the page and the server.
import test from 'node:test'
import assert from 'node:assert/strict'
import { cleanRulebook } from '../web/shared/game/sheet.js'
import { cleanSimBook } from '../web/shared/sim/archetypes.js'
import { applySimOps, resolveSimBook, simStateOf } from '../web/shared/sim/engine.js'
import { areasNow, foodAt, tameChance, trekBars, walkRoad } from '../web/shared/sim/trek.js'
import { wallNow } from '../web/shared/sim/bouts.js'
import { canWork, crewAt } from '../web/shared/sim/crew.js'
import { putAway } from '../web/shared/sim/stuff.js'
import { simTurn } from '../server/sim.mjs'

const RAW = {
  level: 'on', archetype: 'estate', startFunds: 9000, baseAp: 5, features: { counter: false, orders: false },
  goals: { everyDays: 7, seasons: [1000, 2000, 3000, 4000], label: '税银', mild: true },
  endings: [{ id: 'kept', name: '店还在', when: { debt: 'paid' } }], debt: { name: '赎店', to: '当铺', total: 99, due: 49 },
  deeds: [{ id: 'back', name: '后院', cost: 2000, first: true, opens: { areas: ['wood'] } }],
  production: { start: [{ item: 'cake', count: 9 }, { item: 'greens', count: 9 }, { item: 'salve', count: 3 }] }, patrons: { base: 10, kinds: [{ id: 'diner', name: '食客', wants: ['菜'] }] },
  slots: [{ id: 'hall', name: '大堂', kind: 'service' }, { id: 'garden', name: '菜畦', kind: 'grow' }, { id: 'pen', name: '兽栏', kind: 'pen', unlocked: false, unlockCost: 500 }],
  catalog: [{ id: 'greens', name: '青菜', kind: 'crop', tier: 'cheap', days: 1, tags: ['菜'] }, { id: 'cake', name: '干粮', kind: 'crop', tier: 'normal', days: 1, tags: ['干粮'] }, { id: 'salve', name: '金创药', kind: 'crop', tier: 'cheap', days: 1, tags: ['药'] }],
  materials: [{ id: 'vine', name: '山藤' }, { id: 'honey', name: '野蜂蜜' }, { id: 'iron', name: '粗铁' }],
  cast: [{ name: '甲', initialBond: 0, stats: { craft: 10, host: 10, arms: 30, wits: 30 } }, { name: '乙', initialBond: 0, stats: { craft: 10, host: 10, arms: 1, wits: 1 } }],
  beasts: [{ id: 'bear', name: '竹熊', likes: ['菜'], loves: ['山藤'], forms: [{ job: { id: 'guard', value: 1 } }] }, { id: 'ass', name: '倔驴', likes: ['菜'], forms: [{ job: { id: 'carry', value: 2 } }] }],
  provisions: { food: ['干粮', '菜'], salve: '金创药' },
  areas: [
    { id: 'wood', name: '后山', rank: 1, stops: 4, finds: [{ item: '山藤', w: 1 }, { item: '野蜂蜜', w: 1 }, { item: '没有的', w: 9 }], spoils: [{ item: '粗铁' }], prize: [{ item: '野蜂蜜', count: 4 }], foes: ['山贼'], beasts: ['bear', 'nobody'], tales: ['一件旧事。', '又一件。'], sights: ['风停了'] },
    { id: 'far', name: '远处', rank: 3, grade: 2, stops: 99, finds: [{ item: '山藤' }] },
    { id: 'none', name: '什么也没有', finds: [] },
  ],
  grades: [{ name: '一' }, { name: '二', asks: [{ id: 'patrons', need: 999 }], gives: [{ id: 'wall', value: 2 }] }],
  bounties: [
    { id: 'plain', title: '丁', text: '…', fight: [{ name: '山贼' }], rank: 1, win: [{ id: 'fame', size: 'small' }] },
    { id: 'master', title: '后山的主人', text: '…', fight: [{ name: '山贼', tier: 'boss' }], rank: 1, boss: true, area: 'wood', win: [{ id: 'dust', size: 'small' }] },
  ],
}
const GAME = cleanRulebook({ level: 'full', foes: { 山贼: { attributes: { body: 8, grace: 8, mind: 8, charm: 8 }, moves: ['推'], looks: 'a man' } } })
const BOOK = resolveSimBook(RAW, null, {}, { gameBook: GAME })
const S = { seedBase: 't' }
const fresh = (change = {}) => Object.assign(simStateOf(BOOK, null, {}, S), { deeds: ['back'], debt: 0 }, change)
const play = (sim, ops, more = {}) => applySimOps(sim, BOOK, ops, { ...S, ...more })
const count = (sim, name) => sim.stock.filter(pile => pile.name === name).reduce((sum, pile) => sum + pile.count, 0)
const go = (more = {}) => ({ op: 'trek', area: 'wood', crew: ['甲'], food: 4, salves: 1, picks: [0, 0, 0], ...more })
/** The first day, from one on, on which the road goes as asked. */
const dayWhen = (fits, change = {}, op = go()) => { for (let day = 1; day < 400; day++) { const sim = fresh({ day, ...change }); if (fits(walkRoad(sim, BOOK, op, 't'))) return sim } throw new Error('never') }

test('what a card writes is cleaned, once or twice the same', () => {
  const clean = cleanSimBook(RAW)
  assert.deepEqual(cleanSimBook(clean), clean)
  assert.deepEqual(clean.areas.map(area => [area.id, area.stops, area.finds.length, area.beasts]), [['wood', 4, 2, ['bear']], ['far', 6, 1, []]])
  assert.equal('areas' in cleanSimBook({ ...RAW, provisions: undefined }), false, 'with nothing to eat nobody goes')
})

test('where there is to go: by the 地契 and the 品级; once a day, with the hours and the food for it', () => {
  assert.deepEqual(areasNow(fresh({ deeds: [] }), BOOK).map(one => one.why), ['deed', 'grade'])
  const sim = fresh()
  assert.equal(trekBars(sim, BOOK), '')
  assert.equal(trekBars({ ...sim, ap: 1 }, BOOK), 'ap')
  assert.equal(trekBars({ ...sim, stock: [] }, BOOK), 'food')
  assert.equal(trekBars({ ...sim, deeds: [] }, BOOK), 'none')
  for (const op of [go({ area: 'far' }), go({ crew: [] }), go({ crew: ['甲', '甲'] }), go({ food: 0 }), go({ food: 12, picks: [] }), go({ crew: ['没这人'] })]) assert.equal(play(sim, [op]).dropped.length, 1, JSON.stringify(op))
  const once = play(sim, [go(), go()])
  assert.deepEqual([once.dropped.length, once.sim.ap], [1, sim.ap - 2])
})

test('the same choices on the same day come to the same, whoever reckons it; another choice to something else', () => {
  const sim = fresh({ day: 5 })
  assert.deepEqual(play(sim, [go()], { reveal: false }).sim, play(sim, [go()]).sim)
  const roads = [0, 1].map(pick => walkRoad(sim, BOOK, go({ picks: [pick] }), 't').steps[0].way)
  assert.notEqual(roads[0], roads[1])
  const { next } = walkRoad(sim, BOOK, go({ picks: [0] }), 't')
  assert.deepEqual([next.at, next.ways.length, next.sight], [1, 2, '风停了'])
})

test('what is brought home and what it took: the food for the road first, a bite at each stop; who went is not at a post', () => {
  const sim = play(dayWhen(road => road.end === 'lair' && road.steps.slice(0, 3).every(step => step.way === 'gather')), [{ op: 'assign', slotId: 'hall', who: '甲' }]).sim
  const { sim: home, notes } = play(sim, [go()])
  assert.equal(count(home, '干粮'), 6, 'three eaten of four taken')
  assert.ok(count(home, '山藤') + count(home, '野蜂蜜') >= 3)
  assert.deepEqual([canWork(home, BOOK, '甲'), crewAt(home.slots[0]).length, home.cast.甲.bond, home.cast.甲.energy], [false, 0, sim.cast.甲.bond + 2, 2])
  assert.match(notes[0], /带着甲去了后山，走了 4 处；带回/)
  const next = play(home, [{ op: 'open_day' }]).sim
  assert.deepEqual([canWork(next, BOOK, '甲'), crewAt(next.slots[0])], [true, ['甲']], 'back at their post the next day')
})

test('with nothing left to eat it is time to turn back', () => {
  const road = walkRoad(fresh(), BOOK, go({ food: 1 }), 't')
  assert.equal(road.end, 'home')
  assert.ok(road.steps.length <= 1)
  const ass = fresh({ beasts: [{ id: 'ass', level: 1, exp: 0, close: 0, form: 0, fed: 1, pet: 0 }] })
  assert.equal(walkRoad(ass, BOOK, go({ food: 1, picks: [] }), 't').food, 3, 'one who carries brings two more')
})

test('a fight on the way lost: a salve makes up for it, or whoever it was is worn out', () => {
  const lost = road => road.steps.some(step => step.way === 'fight' && !step.ok)
  const op = go({ crew: ['乙'] })
  const sim = dayWhen(lost, {}, op)
  const salved = play(sim, [op]).sim
  assert.ok(count(salved, '金创药') < 3)
  const bare = play(sim, [{ ...op, salves: 0 }]).sim
  assert.ok(bare.cast.乙.energy < 2)
})

test('whoever holds the far end goes up on the wall once found, and beaten leaves something good there', () => {
  const sim = dayWhen(road => road.end === 'lair')
  assert.deepEqual(wallNow(sim, BOOK).map(up => up.bounty.id), [])
  const home = play(sim, [go()]).sim
  assert.deepEqual(wallNow(home, BOOK).map(up => up.bounty.id), ['master'])
  const won = play(home, [{ op: 'bout', kind: 'hunt', id: 'master' }], { battle: { over: 'won', foes: '山贼' } }).sim
  assert.deepEqual([won.trek.won, won.bosses, wallNow(won, BOOK).length], [['wood'], undefined, 0], 'not one of the wall\'s own')
  const again = walkRoad(won, BOOK, go(), 't')
  assert.deepEqual(again.steps.at(-1), { way: 'prize', got: [{ item: 'honey', count: 4 }] })
})

test('where nobody can be beaten, or the fights are off, the far end is free', () => {
  for (const book of [resolveSimBook({ ...RAW, bounties: [] }, null, {}, { gameBook: GAME }), resolveSimBook(RAW, null, {}, {})]) {
    const sim = Object.assign(simStateOf(book, null, {}, S), { deeds: ['back'], debt: 0 })
    assert.equal(walkRoad(sim, book, go(), 't').end, 'prize')
    assert.doesNotMatch(applySimOps(sim, book, [go()], S).notes[0], /告示/)
  }
})

test('a walk for its own sake: one person, once the place is safe', () => {
  const stroll = { op: 'trek', area: 'wood', crew: ['甲'], stroll: true }
  assert.equal(play(fresh(), [stroll]).dropped.length, 1)
  const sim = fresh({ trek: { won: ['wood'] } })
  assert.equal(play(sim, [{ ...stroll, crew: ['甲', '乙'] }]).dropped.length, 1)
  const { sim: home, notes } = play(sim, [stroll])
  assert.deepEqual([home.ap, foodAt(home, BOOK), home.cast.甲.bond - sim.cast.甲.bond, home.cast.甲.energy], [sim.ap - 1, foodAt(sim, BOOK) - 1, 5, 3])
  assert.match(notes[0], /两个人的一段/)
})

test('an old story is heard once; a beast met may come home for what it loves', () => {
  const heard = dayWhen(road => road.steps.some(step => step.tale !== undefined))
  const { sim: home, notes } = play(heard, [go()])
  assert.match(notes[0], /听来一件旧事/)
  assert.ok(home.trek.tales.wood.length)
  const ready = change => play(fresh({ ...change }), [{ op: 'unlock_slot', slotId: 'pen' }]).sim
  let sim = null
  for (let day = 1; day < 400 && !sim; day++) { const one = ready({ day }); if (walkRoad(one, BOOK, go(), 't').steps.some(step => step.beast)) sim = one }
  putAway(sim, BOOK, '山藤', 2)
  const met = play(sim, [go()]).sim
  assert.equal(met.out.met, 'bear')
  assert.ok(tameChance(met, BOOK, met.stock.find(pile => pile.name === '山藤')) > tameChance(met, BOOK, met.stock.find(pile => pile.name === '青菜')))
  assert.equal(play(met, [{ op: 'tame', itemId: 'salve' }]).dropped.length, 1)
  const held = play(met, [{ op: 'tame', itemId: 'vine' }])
  assert.equal(held.sim.out.met, undefined, 'once only')
  assert.equal(held.sim.beasts?.length === 1, /哄回了店里/.test(held.notes[0]))
  assert.equal(play(play(met, [{ op: 'open_day' }]).sim, [{ op: 'tame', itemId: 'vine' }]).dropped.length, 1, 'gone by the next day')
})

test('what is asked of the model is not put in the player\'s mouth', () => {
  const told = simTurn({ id: 't' }, { role: 'assistant', state: {} }, '', { ops: [{ op: 'trek', area: 'wood', crew: ['甲'], stroll: true }] }, { simBook: RAW, gameBook: GAME, path: [{ role: 'assistant', sim: fresh({ trek: { won: ['wood'] } }) }] })
  assert.match(told.input, /走了走/)
  assert.doesNotMatch(told.input, /请写/)
})

test('the door allows a one-point stroll but not a full expedition', async () => {
  const { trekDoor } = await import('../web/shared/sim/trek.js')
  const sim = fresh({ ap: 1, trek: { won: ['wood'] } })
  assert.equal(trekDoor(sim, BOOK), '')
  assert.equal(trekBars(sim, BOOK), 'ap')
  assert.equal(trekDoor(fresh({ ap: 1 }), BOOK), 'ap')
})

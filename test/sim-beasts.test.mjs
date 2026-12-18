// 活物 (web/shared/sim/beasts.js): what lives with the house: fed, petted, grown into its next form, and what it does for it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { cleanSimBook } from '../web/shared/sim/archetypes.js'
import { applySimOps, resolveSimBook, simStateOf } from '../web/shared/sim/engine.js'
import { beastCap, beastHelp, beastsOf, gainBeast, mealsFor, nextForm, penRoom, postsFor } from '../web/shared/sim/beasts.js'
import { escorts } from '../web/shared/sim/bouts.js'
import { footfallOf, freshDays } from '../web/shared/sim/patrons.js'
import { postScore } from '../web/shared/sim/crew.js'
import { plotsAt } from '../web/shared/sim/yield.js'
import { nextSteps } from '../web/shared/sim/next.js'
import { putAway } from '../web/shared/sim/stuff.js'

const RAW = {
  level: 'on', archetype: 'estate', startFunds: 9000, features: { counter: false, orders: false }, goals: { enabled: false },
  production: { start: [{ item: 'greens', count: 8 }, { item: 'wine', count: 2 }] }, patrons: { base: 10, kinds: [{ id: 'diner', name: '食客', wants: ['菜'] }] },
  slots: [{ id: 'hall', name: '大堂', kind: 'service' }, { id: 'garden', name: '菜畦', kind: 'grow' }, { id: 'pen', name: '兽栏', kind: 'pen', unlocked: false, unlockCost: 500 }],
  catalog: [{ id: 'greens', name: '青菜', kind: 'crop', tier: 'cheap', days: 1, tags: ['菜'] }, { id: 'wine', name: '酒', kind: 'crop', tier: 'cheap', days: 1, tags: ['酒'] }],
  materials: [{ id: 'honey', name: '蜜' }, { id: 'dew', name: '星露草' }],
  cast: [{ name: '白缨', initialBond: 0 }],
  beasts: [
    { id: 'fox', name: '灵狐', with: '白缨', likes: ['菜'], loves: ['蜜', '没有的'], forms: [
      { name: '小灵狐', job: { id: 'fresh', value: 1 } },
      { name: '三尾灵狐', at: { level: 3, close: 20 }, job: { id: 'fresh', value: 2 }, also: { id: 'patrons', value: 2 }, note: '多了两条尾巴' },
      { name: '雪尾灵狐', at: { level: 16, close: 80 }, needs: [{ item: '星露草', count: 2 }], job: { id: 'fresh', value: 3 } },
    ] },
    { id: 'bear', name: '竹熊', likes: ['菜'], forms: [{ job: { id: 'guard', value: 1 } }] },
    { id: 'ass', name: '倔驴', likes: ['酒'], forms: [{ job: { id: 'harvest', value: 1 } }] },
    { name: '没有形态的' },
  ],
  events: [
    { id: 'comes', title: '铃铛', who: '白缨', when: { bond: { 白缨: 15 }, forced: true }, options: [{ label: '留下', win: [{ id: 'beast', beast: 'fox' }] }, { label: '喂它', take: [{ item: '蜜', count: 2 }], win: [{ id: 'beast', beast: '竹熊' }] }] },
  ],
}
const GAME = { level: 'full', foes: {}, companions: { 灵狐: {} } }
const BOOK = resolveSimBook(RAW, null, {}, { gameBook: GAME })
const S = { seedBase: 'b' }
const fresh = (change = {}) => Object.assign(simStateOf(BOOK, null, {}, S), change)
const play = (sim, ops, more = {}) => applySimOps(sim, BOOK, ops, { ...S, ...more })
const withFox = (change = {}) => { const sim = fresh(change); gainBeast(sim, BOOK, 'fox'); sim.beasts[0].fed = 0; return sim }

test('what a card writes is cleaned, once or twice the same', () => {
  const clean = cleanSimBook(RAW)
  assert.deepEqual(cleanSimBook(clean), clean)
  assert.deepEqual(clean.beasts.map(one => one.name), ['灵狐', '竹熊', '倔驴'])
  assert.deepEqual(clean.beasts[0].loves, ['honey'])
  assert.deepEqual(clean.beasts[0].forms[2].needs, [{ item: 'dew', count: 2 }])
  assert.equal(clean.beasts[1].forms[0].name, '竹熊')
})

test('it comes by an event once she is close enough; an option may ask for something out of the store', () => {
  const before = play(fresh(), [{ op: 'open_day' }]).sim
  assert.equal(before.pending, null)
  before.cast.白缨.bond = 15
  const there = play(before, [{ op: 'open_day' }]).sim
  assert.equal(there.pending.id, 'comes')
  const { sim, events } = play(there, [{ op: 'choose', eventId: 'comes', option: 0 }])
  assert.deepEqual([beastsOf(sim).map(one => one.id), events[0].effects[0]], [['fox'], { id: 'beast', name: '灵狐' }])
  assert.equal(play(there, [{ op: 'choose', eventId: 'comes', option: 1 }]).dropped.length, 1, 'there is no honey')
  // What a choice takes is not eaten by the day's guests first.
  const book = resolveSimBook({ ...RAW, events: [{ ...RAW.events[0], options: [{ label: '留下', win: [] }, { label: '请客', take: [{ item: '青菜', count: 7 }], win: [{ id: 'beast', beast: 'fox' }] }] }] }, null, {}, { gameBook: GAME })
  const shared = applySimOps({ ...there, stock: [{ itemId: 'greens', name: '青菜', star: 1, price: 20, tags: ['菜'], traitMult: 1, count: 8 }] }, book, [{ op: 'choose', eventId: 'comes', option: 1 }, { op: 'open_day' }], S)
  assert.deepEqual([shared.dropped.length, shared.sim.beasts.length], [0, 1])
  putAway(there, BOOK, '蜜', 2)
  const full = play(there, [{ op: 'choose', eventId: 'comes', option: 1 }])
  assert.equal(full.sim.stock.some(pile => pile.itemId === 'honey'), false)
  assert.deepEqual(full.events[0].effects[0], { id: 'beast', name: '竹熊', full: true }, 'no pen, no bear')
})

test('room: one who lives with someone needs none, the others a 栏 each', () => {
  const sim = fresh()
  assert.equal(gainBeast(sim, BOOK, 'bear'), null)
  const open = play(sim, [{ op: 'unlock_slot', slotId: 'pen' }]).sim
  assert.equal(penRoom(open, BOOK), 1)
  assert.ok(gainBeast(open, BOOK, 'bear') && gainBeast(open, BOOK, 'fox'))
  assert.equal(gainBeast(open, BOOK, 'ass'), null)
  assert.ok(gainBeast(play(open, [{ op: 'upgrade_slot', slotId: 'pen' }]).sim, BOOK, 'ass'))
  assert.equal(gainBeast(open, BOOK, 'fox'), null, 'there is one of each')
})

test('fed once a day, what it loves best; petted once a day for an hour', () => {
  const sim = withFox()
  putAway(sim, BOOK, '蜜', 1)
  assert.deepEqual(mealsFor(sim, BOOK, 'fox').map(meal => meal.taste), ['loves', 'likes'], 'never what it does not eat')
  const honey = play(sim, [{ op: 'feed', beast: 'fox', itemId: 'honey' }]).sim, greens = play(sim, [{ op: 'feed', beast: 'fox', itemId: 'greens' }]).sim
  assert.ok(honey.beasts[0].level * 100 + honey.beasts[0].exp > greens.beasts[0].level * 100 + greens.beasts[0].exp)
  assert.ok(honey.beasts[0].close > greens.beasts[0].close)
  assert.equal(play(sim, [{ op: 'feed', beast: 'fox', itemId: 'wine' }]).dropped.length, 1)
  assert.equal(play(greens, [{ op: 'feed', beast: 'fox', itemId: 'greens' }]).dropped.length, 1)
  const petted = play(sim, [{ op: 'pet', beast: 'fox' }, { op: 'pet', beast: 'fox' }])
  assert.deepEqual([petted.dropped.length, petted.sim.ap, petted.sim.beasts[0].close], [1, sim.ap - 1, 13])
})

test('it grows: no further than its form lets it, then into the next, with what that takes', () => {
  const sim = withFox()
  Object.assign(sim.beasts[0], { level: 3, close: 20 })
  assert.equal(nextForm(sim, BOOK, 'fox').ready, true)
  assert.equal(nextSteps(sim, BOOK).find(step => step.kind === 'raise')?.what, 'evolve')
  const { sim: grown, notes } = play(sim, [{ op: 'evolve', beast: 'fox' }])
  assert.equal(grown.beasts[0].form, 1)
  assert.match(notes[0], /从「小灵狐」长成了「三尾灵狐」.*多了两条尾巴.*请写一小段/)
  assert.equal(beastCap(BOOK, grown.beasts[0]), 18)
  Object.assign(grown.beasts[0], { level: 16, close: 80 })
  assert.equal(play(grown, [{ op: 'evolve', beast: 'fox' }]).dropped.length, 1)
  putAway(grown, BOOK, '星露草', 2)
  assert.equal(play(grown, [{ op: 'evolve', beast: 'fox' }]).sim.beasts[0].form, 2)
})

test('what it does for the house: only while it is fed, and what is done at a place only there', () => {
  const sim = withFox({ day: 2 }), bare = fresh({ day: 2 })
  assert.equal(freshDays(sim, BOOK), freshDays(bare, BOOK) + 1)
  assert.equal(freshDays({ ...sim, day: 5 }, BOOK), freshDays(bare, BOOK), 'hungry, it mopes')
  sim.beasts[0].form = 1
  assert.equal(footfallOf(sim, BOOK, 'b').why.find(one => one.id === 'beasts').n, 2)
  const more = fresh({ beasts: [{ id: 'bear', level: 1, exp: 0, close: 0, form: 0, fed: 1, pet: 0 }, { id: 'ass', level: 1, exp: 0, close: 0, form: 0, fed: 1, pet: 0 }] })
  assert.equal(postScore(more, BOOK, 'guard'), 5)
  const garden = BOOK.slots.find(slot => slot.id === 'garden'), plots = sim => plotsAt(sim.slots.find(slot => slot.id === 'garden'), garden, sim, BOOK)
  assert.deepEqual(postsFor(more, BOOK, 'ass').map(slot => slot.id), ['garden'])
  assert.equal(play(more, [{ op: 'post_beast', beast: 'bear', slotId: 'garden' }]).dropped.length, 1)
  const posted = play(more, [{ op: 'post_beast', beast: 'ass', slotId: 'garden' }]).sim
  assert.deepEqual([plots(posted) - plots(more), beastHelp(posted, BOOK, 'harvest', 'hall')], [1, 0])
  assert.equal(play(posted, [{ op: 'post_beast', beast: 'ass' }]).dropped.length, 1, 'one move a day')
})

test('along to a fight: those the card knows how to fight, the better the more they have grown', () => {
  const sim = withFox({ day: 2 })
  assert.deepEqual(escorts(sim, BOOK).map(one => [one.name, one.more]), [['灵狐', 0]])
  Object.assign(sim.beasts[0], { level: 9, form: 1 })
  assert.equal(escorts(sim, BOOK)[0].more, 6)
})

test('a board from before there were any, or of a card that has none', () => {
  const sim = simStateOf(BOOK, { ...fresh(), beasts: [{ id: 'fox', level: 'x', post: 'nowhere' }, { id: 'gone' }, null] }, {}, S)
  assert.deepEqual(sim.beasts, [{ id: 'fox', level: 1, exp: 0, close: 0, form: 0, fed: 0, pet: 0 }])
  const { beasts: _, ...plain } = RAW
  assert.equal('beasts' in simStateOf(resolveSimBook(plain), { ...fresh(), beasts: [{ id: 'fox' }] }, {}, S), false)
})

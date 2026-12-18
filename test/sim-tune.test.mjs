// 数值表 (plans/63, web/shared/sim/tune.js): the numbers of the 经营 rules a card may set for itself. What it does not
// write stays as it was (whole games played the same: test/trial*.test.mjs and the comparison in plans/63); what it
// writes is kept within the table's span and reaches the rules on the page and the server alike.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cleanSimBook } from '../web/shared/sim/archetypes.js'
import { dishWarmth, guestWarmth, recipePrice } from '../web/shared/sim/engine.js'
import { giftWorth } from '../web/shared/sim/dossier.js'
import { talkWorth } from '../web/shared/sim/crew.js'
import { qualityOf } from '../web/shared/sim/effects.js'
import { wagesOf } from '../web/shared/sim/endings.js'
import { TUNE, cleanTune, tuned, tunedAt } from '../web/shared/sim/tune.js'

const bookWith = (tune, more = {}) => cleanSimBook({ level: 'on', archetype: 'bistro', tune, ...more })

test('数值表: groups and dotted names alike, kept within the span, unknown names told, only the changed ones kept', () => {
  const { set, unknown, clipped } = cleanTune({ favour: { liked: 2, serve: { rare: 99 } }, 'wages.patience': 4.6, nope: 1, favour2: { x: 1 }, 'favour.chat': 'many', 'favour.onDuty': 1 })
  assert.deepEqual(set, { 'favour.liked': 2, 'favour.serve.rare': 50, 'wages.patience': 5 })
  assert.deepEqual(unknown.sort(), ['favour.chat', 'favour2.x', 'nope'])
  assert.deepEqual(clipped.sort(), ['favour.serve.rare', 'wages.patience'])
  // A list: each number within the span, a short one keeps the rest, a long one is cut.
  assert.deepEqual(cleanTune({ favour: { talk: [9] } }).set, { 'favour.talk': [9, 1, 1] })
  assert.deepEqual(cleanTune({ price: { byStar: [1, 2, 3, 4, 5, 6] } }).set, { 'price.byStar': [1, 2, 3, 4] })
  assert.deepEqual(cleanTune({ favour: { talk: 3 } }).unknown, ['favour.talk'], 'a list wants a list')
  // Nothing written, nothing kept: the book has no tune and reads the table.
  assert.equal(bookWith(undefined).tune, undefined)
  assert.equal(bookWith({ favour: { liked: 1.5 } }).tune, undefined, 'what the table already says is not kept')
  for (const name of Object.keys(TUNE)) assert.deepEqual(tuned(null, name), TUNE[name][0])
  assert.equal(tunedAt(null, 'favour.talk', 9), 1, 'past the end of a list: its last')
})

test('数值表: 好感 from serving, chatting, talking, gifts and birthdays follows the card', () => {
  const plain = bookWith(undefined, { catalog: [{ id: 'tea', name: '茶', tier: 'rare' }] })
  const own = bookWith({ favour: { serve: { rare: 10 }, byStar: [1, 1, 4, 6], liked: 3, chat: 7, talk: [5, 2, 0], birthday: 4 } }, { catalog: [{ id: 'tea', name: '茶', tier: 'rare' }] })
  const sim = { day: 3, cast: {}, talked: { day: 3, who: { 阿梨: 1 } } }
  assert.equal(dishWarmth(plain, { itemId: 'tea', star: 1 }), 5)
  assert.equal(dishWarmth(plain, { itemId: 'tea', star: 4 }), 7, 'a 四星 two more')
  assert.equal(dishWarmth(own, { itemId: 'tea', star: 1 }), 10)
  assert.equal(dishWarmth(own, { itemId: 'tea', star: 4 }), 15, 'what a star more gives is the card’s too')
  assert.equal(guestWarmth(sim, plain, 'serve', true, { itemId: 'tea', star: 1 }), Math.round(5 * 1.5))
  assert.equal(guestWarmth(sim, own, 'serve', true, { itemId: 'tea', star: 1 }), 30)
  assert.equal(guestWarmth(sim, plain, 'chat'), 4)
  assert.equal(guestWarmth(sim, own, 'chat'), 7)
  assert.equal(talkWorth(sim, '阿梨', plain), 1, 'the second talk of the day')
  assert.equal(talkWorth(sim, '阿梨', own), 2)
  assert.equal(talkWorth(sim, '白缨', own), 5, 'the first')
  assert.equal(qualityOf(3, own).gift, 4)
  const book = { ...own, birthdays: { 阿梨: 3 }, cast: [{ name: '阿梨', likes: ['茶'] }] }
  const { base, liked, birthday } = giftWorth({ ...sim, cast: { 阿梨: { bond: 10 } } }, book, '阿梨', { star: 3, tags: [] })
  assert.deepEqual([base, liked, birthday], [4, false, true])
})

test('数值表: prices by star, a good’s own price and cost, 方子, serving pay and wages follow the card', () => {
  const own = bookWith({ price: { byStar: [1, 2, 3, 5], recipes: [10, 20, 30, 40.4] }, wages: { byStar: [0.1, 0.1, 0.1, 0.1], perLevel: 0 } }, {
    catalog: [{ id: 'noodle', name: '面', tier: 'normal', price: 120, cost: 1 }, { id: 'wine', name: '酒', tier: 'normal', price: 1e9 }, { id: 'bun', name: '包子', tier: 'normal' }],
  })
  const plain = bookWith(undefined, { catalog: [{ id: 'bun', name: '包子', tier: 'normal' }] })
  assert.equal(qualityOf(4, own).mult, 5)
  assert.equal(qualityOf(4, plain).mult, 2)
  const [noodle, wine, bun] = own.catalog
  assert.equal(noodle.price, 120)
  assert.equal(noodle.cost, Math.round(bun.cost * 0.2), 'a cost below the span is brought up to it')
  assert.equal(wine.price, bun.price * 5, 'a price above the span is brought down to it')
  assert.equal(bun.price, plain.catalog[0].price, 'one with none of its own is as its tier makes it')
  assert.equal(recipePrice({ tier: 'rare' }, own), 40)
  assert.equal(recipePrice({ tier: 'rare' }, plain), 3500)
  const staffed = { ...own, recipes: undefined, recruits: [{ name: '阿梨' }] }
  assert.equal(wagesOf({ staff: { 阿梨: { star: 2, level: 5 } } }, staffed, 200), 20)
  assert.equal(wagesOf({ staff: { 阿梨: { star: 2, level: 5 } } }, { ...plain, recruits: [{ name: '阿梨' }] }, 200), Math.round(200 * 0.01 * (1 + 0.02 * 4)))
})

test('数值表: the workshop check tells names it does not know and numbers brought within the span', async () => {
  const { checkItemFile } = await import('../server/workshop/checks.mjs')
  const card = { spec: 'chara_card_v2', spec_version: '2.0', data: { name: '小店', description: '开店', first_mes: '你推开门。', extensions: { cicatavern: { sim: { level: 'on', archetype: 'bistro', tune: { favour: { liked: 99, likd: 2 } } } } } } }
  const report = await checkItemFile({ type: 'card', name: 'card.json', data: Buffer.from(JSON.stringify(card)) })
  const said = report.findings.filter(one => one.where === 'sim.tune').map(one => one.message)
  assert.equal(said.length, 2)
  assert.match(said.join('\n'), /favour\.likd/)
  assert.match(said.join('\n'), /favour\.liked/)
})

test('数值表: draws, growth, the keeper, 口碑 and the house’s animals follow the card', async () => {
  const { starRates, levelCapOf, expToNext, tokensLeft, bornStats } = await import('../web/shared/sim/staff.js')
  const { keeperNeeds } = await import('../web/shared/sim/crew.js')
  const { fameLevelOf, fameMultOf } = await import('../web/shared/sim/engine.js')
  const { beastNeeds, beastWell } = await import('../web/shared/sim/beasts.js')
  const own = bookWith({
    recruit: { odds: [2, 1, 1, 0], sureAt: 5, pityFrom: 0, pityStep: 10, startPoints: [8, 8, 8, 8], tokensAWeek: 3 },
    staff: { capBase: 1, capPerStar: 0, capPerRank: 0, expBase: 5, expPerLevel: 0 },
    keeper: { expBase: 7, expPerLevel: 1 }, fame: { perLevel: 5, topLevel: 3, boost: 0.5, boostMost: 0.6 },
    beasts: { expBase: 1, expPerLevel: 1, hungryDays: 0 },
  })
  // Odds as written, made a hundred whatever they add up to; the four-star comes as the card says.
  assert.deepEqual(starRates(0, own).map(rate => Math.round(rate)), [45, 23, 23, 10])
  assert.equal(starRates(4, own)[3], 100)
  assert.deepEqual(starRates(0, bookWith(undefined)), [55, 30, 12, 3])
  assert.equal(Object.values(bornStats('阿梨', 1, 'host', 'x', own)).reduce((a, b) => a + b, 0) <= 8 + 4 * 3, true)
  assert.equal(levelCapOf({ star: 4, rank: 3 }, own), 1)
  assert.equal(levelCapOf({ star: 4, rank: 3 }, null), 8 + 8 + 6)
  assert.equal(expToNext(9, own), 5)
  assert.equal(tokensLeft({ day: 1 }, own), 3)
  assert.equal(keeperNeeds(3, own), 10)
  assert.equal(fameLevelOf(14, own), 3)
  assert.equal(fameLevelOf(14, null), 1)
  assert.equal(fameMultOf(3, own), 1.6)
  assert.equal(beastNeeds(4, own), 5)
  assert.equal(beastWell({ day: 5 }, { fed: 4 }, own), false)
  assert.equal(beastWell({ day: 5 }, { fed: 4 }, null), true)
})

test('数值表: seasons, rounds of 盼头, the crew of a fight, how often events come and how many a card may have', async () => {
  const { seasonOfDay, seasonIndexOf } = await import('../web/shared/sim/effects.js')
  const { roundDays } = await import('../web/shared/sim/ledger.js')
  const { crewMost } = await import('../web/shared/sim/bouts.js')
  const own = bookWith({ season: { days: 7 }, pledges: { roundDays: 3 }, fight: { crewMost: 9 }, caps: { recruits: 3, beasts: 1, events: 2 } }, {
    recruits: [1, 2, 3, 4, 5].map(n => ({ name: `人${n}`, star: 1 })),
    beasts: [{ id: 'a', name: '狸花', forms: [{ name: '狸花' }] }, { id: 'b', name: '黄狗', forms: [{ name: '黄狗' }] }],
    events: [1, 2, 3].map(n => ({ id: `e${n}`, title: `事${n}`, text: '有人来了', options: [{ label: '好', effects: [] }, { label: '不', effects: [] }] })),
  })
  assert.equal(seasonOfDay(8, own), 'summer')
  assert.equal(seasonOfDay(8, null), 'spring')
  assert.equal(seasonIndexOf(29, own), 4)
  assert.equal(roundDays(own), 3)
  assert.equal(crewMost(own), 3, 'no more than a party has room for')
  assert.equal(own.recruits.length, 3)
  assert.equal(own.beasts.length, 1)
  assert.ok(own.events.length <= 2)
  assert.equal(bookWith(undefined, { recruits: Array.from({ length: 70 }, (_, n) => ({ name: `人${n}`, star: 1 })) }).recruits.length, 40, 'as before: forty of one star')
})

test('数值表: a mod lays its numbers over the card’s, and says so where the card has no 经营', async () => {
  const { applyMod, cleanMod, modSummary } = await import('../server/workshop/mods.mjs')
  const mod = cleanMod({ format: 'cicatavern-mod', version: 1, for: 'someone.card', sim: { tune: { favour: { liked: 3, chat: 4 }, nope: 1 } } })
  assert.deepEqual(mod.simTune, { 'favour.liked': 3, 'favour.chat': 4 }, 'a number as the table has it is kept too: it puts back what the card changed')
  assert.deepEqual(modSummary(mod).simTune, ['favour.liked', 'favour.chat'])
  const card = { data: { extensions: { cicatavern: { sim: { level: 'on', tune: { favour: { chat: 9, talk: [5, 1, 1] } } } } } } }
  const { raw, notes } = applyMod(card, mod, 'm')
  assert.deepEqual(raw.data.extensions.cicatavern.sim.tune, { 'favour.chat': 4, 'favour.talk': [5, 1, 1], 'favour.liked': 3 })
  assert.deepEqual(notes, [])
  assert.equal(card.data.extensions.cicatavern.sim.tune.favour.chat, 9, 'the card itself untouched')
  assert.equal(applyMod({ data: {} }, mod, 'm').notes[0].kind, 'sim')
  assert.equal(cleanMod({ format: 'cicatavern-mod', version: 1, for: 'someone.card' }).simTune, undefined)
})

test('敌人强度定死 (plans/65): by the notice’s rank, a 头目 above it, else by the season; the word moves it; the old way where the card asks', async () => {
  const { foeLevelOf } = await import('../web/shared/sim/bouts.js')
  const plain = bookWith(undefined)
  assert.equal(foeLevelOf({ day: 1 }, plain, { name: '贼' }, { rank: 2 }), 7)
  assert.equal(foeLevelOf({ day: 1 }, plain, { name: '贼' }, { rank: 2, boss: true }), 9)
  assert.equal(foeLevelOf({ day: 1 }, plain, { name: '贼', power: '强' }, { rank: 1 }), 7)
  assert.equal(foeLevelOf({ day: 1 }, plain, { name: '贼' }), 2, 'no rank: the season')
  assert.equal(foeLevelOf({ day: 30 }, plain, { name: '贼' }), 8)
  assert.equal(foeLevelOf({ day: 200 }, plain, { name: '贼' }), 11, 'past the last season, the last')
  assert.equal(foeLevelOf({ day: 1 }, plain, { name: '贼', power: '远弱' }), 1, 'never under 1')
  const own = bookWith({ fight: { rankLevels: [1, 2], seasonLevels: [9], powerSteps: [0, 0, 0, 0, 0, 1] } })
  assert.equal(foeLevelOf({ day: 1 }, own, { name: '贼', power: '远强' }, { rank: 2 }), 3)
  assert.equal(foeLevelOf({ day: 1 }, own, { name: '贼' }), 9)
})

test('敌人强度定死 (plans/65): a foe at a level of its own is finely as strong, and the player who grows wins more; the old way does not', async () => {
  const { peerStrength } = await import('../web/shared/game/encounter.js')
  assert.deepEqual(peerStrength('normal', 1, 1), { gap: 0, fine: 0 })
  assert.deepEqual(peerStrength('normal', 3, 1), { gap: 1, fine: 1 })
  const mid = peerStrength('normal', 5, 1)
  assert.ok(mid.fine > 1 && mid.fine < 2 && mid.gap === 2, 'between two steps')
  assert.deepEqual(peerStrength('normal', 99, 1), { gap: 3, fine: 3 })
  assert.deepEqual(peerStrength('normal', 1, 40), { gap: -2, fine: -2 })
  // A level more of the player, a little less of the foe: never more.
  let was = Infinity
  for (let level = 1; level <= 14; level++) {
    const { fine } = peerStrength('elite', 10, level)
    assert.ok(fine <= was)
    was = fine
  }
})


test('fame levels follow the table on start, reload and event rewards', async () => {
  const { simStateOf, startSimState } = await import('../web/shared/sim/engine.js')
  const { playEffects } = await import('../web/shared/sim/events.js')
  const book = bookWith({ fame: { perLevel: 5, topLevel: 3 } })
  const sim = startSimState(book)
  assert.equal(sim.fameLevel, 3)
  assert.equal(simStateOf(book, { ...sim, fameLevel: 1 }).fameLevel, 3)
  playEffects(sim, book, [{ id: 'fame', size: 'small' }], {})
  assert.equal(sim.fameLevel, 3)
})

test('orders and fair deals raise the level before closing', async () => {
  const { applySimOps, startSimState } = await import('../web/shared/sim/engine.js')
  const book = bookWith(undefined)
  const sim = startSimState(book)
  sim.fame = 19
  sim.visitors = [{ id: 'v', who: '客', itemId: 'x', itemName: '茶', askPrice: 5, baseValue: 10, tags: [] }]
  sim.stock = [{ itemId: 'x', count: 1, name: '茶', star: 1, price: 10, tags: [] }]
  sim.orders = [{ id: 'o', itemId: 'x', reward: 10 }]
  for (const op of [{ op: 'haggle', visitorId: 'v', stance: 'fair' }, { op: 'fulfill_order', orderId: 'o' }]) {
    assert.equal(applySimOps(sim, book, [op]).sim.fameLevel, 2)
  }
})

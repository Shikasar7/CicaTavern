// 阵营与来客 (docs/2026-12-15_模拟经营重设计 第 6.1、6.2 节, web/shared/sim/factions.js): the sides of a card's world,
// where the venue stands with each (声望, in the card's own tiers), who of them comes in on a day, serving and sitting
// with them, how far a person's bond can go while their side is against the venue, and all of it kept in the card's
// variables where the card keeps it.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { simPrompt, simTurn } from '../server/sim.mjs'
import { applyWrites } from '../server/state.mjs'
import { cleanSimBook } from '../web/shared/sim/archetypes.js'
import { addStockItem, applySimOps, guessSimBindings, resolveSimBook, simStateOf, simStateWrites } from '../web/shared/sim/engine.js'
import { drawSimEvent } from '../web/shared/sim/events.js'
import { bondCapOf, changeRep, cleanFactionTiers, cleanFactions, drawGuests, moveBond, repFits, repOf, repTierOf } from '../web/shared/sim/factions.js'

const SIDES = [
  { id: 'biaoju', name: '四海镖局', members: ['秦三娘'], likes: ['佳酿'], allies: ['天剑山庄'], rivals: ['镇天司'] },
  { name: '天剑山庄', members: ['沈惊鸿'], allies: ['四海镖局'] },
  { id: 'zts', name: '镇天司', members: ['裴昭'], rivals: ['四海镖局'], rep: -40 },
]
const RAW = { level: 'on', archetype: 'estate', cast: [{ name: '苏绾' }], factions: SIDES }
const BOOK = cleanSimBook(RAW)
const HONGCHEN_TIERS = [{ name: '死仇', at: -100 }, { name: '敌视', at: -60 }, { name: '外人', at: -20 }, { name: '友善', at: 20 }, { name: '莫逆', at: 60 }]

/** A board on day 1 with a dish in the stock (佳酿, which 四海镖局 likes, and 雅集, which it does not). */
function board(book = BOOK, seedBase = 'chat-f', vars = null) {
  const sim = simStateOf(book, null, vars, { seedBase })
  addStockItem(sim.stock, { itemId: 'wine', name: '桂花酿', star: 1, price: 80, tags: ['佳酿'] }, 2)
  addStockItem(sim.stock, { itemId: 'tea', name: '雅集茶点', star: 1, price: 80, tags: ['雅集'] }, 2)
  return sim
}
/** The same board with these people in that day. */
const withGuests = (sim, names) => ({ ...sim, guests: names.map(name => ({ name, faction: BOOK.factions.find(side => side.members.includes(name)).id })) })

test('sides as a card writes them: ids, allies and rivals by name or id, a tier ladder of its own, 声望 kept by id', () => {
  assert.deepEqual(BOOK.factions.map(side => side.id), ['biaoju', '天剑山庄', 'zts'])
  assert.deepEqual(BOOK.factions[0].allies, ['天剑山庄'])
  assert.deepEqual(BOOK.factions[0].rivals, ['zts'])
  assert.equal(BOOK.factions[2].rep, -40)
  // One's own side, one that is not there, one that is both: gone.
  const [odd] = cleanFactions([{ id: 'a', name: '甲', rivals: ['a', '没有', 'b'], allies: ['b'] }, { id: 'b', name: '乙' }])
  assert.deepEqual(odd.rivals, ['b'])
  assert.deepEqual(odd.allies, [])
  assert.deepEqual(cleanFactionTiers(HONGCHEN_TIERS), HONGCHEN_TIERS)
  assert.equal(cleanFactionTiers([{ name: '甲', at: 5 }, { name: '乙', at: 30 }, { name: '丙', at: 60 }])[0].at, -100, 'the first is from −100')
  assert.equal(cleanFactionTiers(HONGCHEN_TIERS.slice(0, 2)), null)
  assert.equal(cleanFactionTiers([HONGCHEN_TIERS[1], HONGCHEN_TIERS[0], HONGCHEN_TIERS[2]]), null)
  const bound = cleanSimBook({ ...RAW, bindings: { rep: { 四海镖局: '势力.四海镖局', zts: '势力.镇天司', 没这家: '势力.没' } } })
  assert.deepEqual(bound.bindings.rep, { biaoju: '势力.四海镖局', zts: '势力.镇天司' })
  assert.deepEqual(cleanSimBook(bound), bound, 'cleaned twice is cleaned once')
})

test('声望 moves with a side; its allies half as far with it, its rivals half as far the other way, one step out', () => {
  const sim = board()
  const moved = changeRep(sim, BOOK, '四海镖局', 12)
  assert.deepEqual(moved, [{ id: 'biaoju', delta: 12 }, { id: '天剑山庄', delta: 6 }, { id: 'zts', delta: -6 }])
  assert.equal(repOf(sim, BOOK, 'zts'), -46)
  // Kept within −100 and 100.
  changeRep(sim, BOOK, 'zts', -90)
  assert.equal(repOf(sim, BOOK, 'zts'), -100)
  // Tiers by the card's names, or a number.
  const tiered = cleanSimBook({ ...RAW, factionTiers: HONGCHEN_TIERS })
  assert.equal(repTierOf(-40, tiered).name, '敌视')
  assert.equal(repTierOf(-40, BOOK).name, '敌视')
  assert.equal(repTierOf(-20, BOOK).name, '冷淡')
  assert.equal(repFits({ rep: { zts: -40 } }, tiered, 'zts', '<=敌视'), true)
  assert.equal(repFits({ rep: { zts: -40 } }, tiered, '镇天司', '>=外人'), false)
  assert.equal(repFits({ rep: { zts: -40 } }, tiered, 'zts', -50), true)
})

test('a side against the venue holds its people’s bond below the third tier; one the story put higher is left there', () => {
  const tiered = cleanSimBook({ ...RAW, factionTiers: HONGCHEN_TIERS, bondTiers: [{ name: '陌路', at: 0 }, { name: '相识', at: 15 }, { name: '知己', at: 35 }, { name: '倾心', at: 55 }, { name: '相许', at: 75 }] })
  const sim = board(tiered)
  sim.rep.zts = -61
  assert.equal(bondCapOf(sim, tiered, '裴昭'), 34, 'below 知己 while 镇天司 is 死仇')
  sim.bonds.裴昭 = 30
  assert.equal(moveBond(sim, tiered, '裴昭', 10), 4)
  assert.equal(sim.bonds.裴昭, 34)
  sim.bonds.裴昭 = 50
  assert.equal(moveBond(sim, tiered, '裴昭', 5), 0, 'already past it: left where it is')
  assert.equal(moveBond(sim, tiered, '裴昭', -5), -5, 'and it can still fall')
  sim.rep.zts = -20
  assert.equal(bondCapOf(sim, tiered, '裴昭'), 100, '外人 holds nothing back')
  const free = cleanSimBook({ ...RAW, factions: [{ ...SIDES[2], holdsBond: false }] })
  assert.equal(bondCapOf({ rep: { zts: -100 } }, free, '裴昭'), 100)
  assert.equal(bondCapOf(sim, tiered, '苏绾'), 100, 'one of no side')
})

test('guests: from the sides at the neutral tier or above, none of the venue’s own, likelier the better it stands', () => {
  const sim = board()
  assert.ok(sim.guests.length >= 1 && sim.guests.length <= 2, 'day 1 has its guests')
  assert.deepEqual(drawGuests(sim, BOOK, { seedBase: 'chat-f' }), sim.guests, 'the same chat and day, the same')
  const crowd = cleanSimBook({ ...RAW, factions: [
    { ...SIDES[0], members: ['秦三娘', '镖师甲', '镖师乙', '镖师丙'] },
    { ...SIDES[1], members: ['沈惊鸿', '剑客甲', '剑客乙', '剑客丙'] },
    SIDES[2],
  ] })
  const counts = { biaoju: 0, 天剑山庄: 0, zts: 0 }
  for (let day = 1; day <= 400; day++) {
    for (const guest of drawGuests({ ...sim, day, rep: { biaoju: 60, 天剑山庄: 0, zts: -40 } }, crowd, { seedBase: 'g' })) counts[guest.faction]++
  }
  assert.equal(counts.zts, 0, '镇天司 is below neutral: none of its people come')
  assert.ok(counts.biaoju > counts.天剑山庄 * 1.5, `the side the venue stands better with comes more (${JSON.stringify(counts)})`)
  // Someone who works at the venue is not a guest, even if their side names them.
  const working = cleanSimBook({ ...RAW, cast: [{ name: '秦三娘' }] })
  for (let day = 1; day < 50; day++) assert.ok(!drawGuests({ ...sim, day }, working, { seedBase: 'w' }).some(guest => guest.name === '秦三娘'))
  // Tomorrow's guests come with the closing.
  const next = applySimOps(sim, BOOK, [{ op: 'open_day' }], { seedBase: 'chat-f' }).sim
  assert.deepEqual(next.guests, drawGuests(next, BOOK, { seedBase: 'chat-f' }))
})

test('serving a guest a dish pays (more for one their side likes) and warms them and their side; sitting with one costs time', () => {
  const sim = withGuests(board(), ['秦三娘', '沈惊鸿'])
  const liked = applySimOps(sim, BOOK, [{ op: 'serve', who: '秦三娘', itemId: 'wine' }], { seedBase: 'chat-f' })
  const plain = applySimOps(sim, BOOK, [{ op: 'serve', who: '秦三娘', itemId: 'tea' }], { seedBase: 'chat-f' })
  assert.equal(liked.sim.funds - sim.funds, 112)
  assert.equal(plain.sim.funds - sim.funds, 88)
  assert.equal(liked.sim.bonds.秦三娘, 5)
  assert.equal(repOf(liked.sim, BOOK, 'biaoju'), 3)
  assert.equal(repOf(liked.sim, BOOK, '天剑山庄'), 1, 'an ally a little')
  assert.match(liked.notes[0], /给秦三娘上了【桂花酿】（正合口味）/)
  // Once a day each; only someone who is in; only what is in the stock.
  assert.equal(applySimOps(sim, BOOK, [{ op: 'serve', who: '秦三娘', itemId: 'wine' }, { op: 'serve', who: '秦三娘', itemId: 'tea' }]).dropped.length, 1)
  assert.equal(applySimOps(sim, BOOK, [{ op: 'serve', who: '裴昭', itemId: 'wine' }]).dropped.length, 1)
  assert.equal(applySimOps(sim, BOOK, [{ op: 'serve', who: '沈惊鸿', itemId: 'nothing' }]).dropped.length, 1)
  const sat = applySimOps(sim, BOOK, [{ op: 'chat', who: '沈惊鸿' }, { op: 'chat', who: '沈惊鸿' }])
  assert.equal(sat.dropped.length, 1)
  assert.equal(sat.sim.ap, sim.ap - 1)
  assert.equal(sat.sim.bonds.沈惊鸿, 4)
})

test('events: one about a guest only on a day they are in, one on 声望 only when it is there; 声望 an event moves carries to allies and rivals', () => {
  const visit = {
    id: 'visit', title: '秦三娘来喝酒', who: '秦三娘', kind: 'guest', when: { cooldown: 0 },
    options: [{ label: '陪她喝', win: [{ id: 'rep', faction: '四海镖局', size: 'medium' }, { id: 'bond', size: 'small' }] }, { label: '不陪', win: [] }],
  }
  const search = { id: 'search', title: '镇天司搜店', kind: 'crisis', when: { rep: { 镇天司: '<=敌视' }, cooldown: 0 }, options: [{ label: '让搜', win: [] }, { label: '不让', win: [] }] }
  const book = cleanSimBook({ ...RAW, events: [visit, search] })
  const sim = board(book)
  // 镇天司 at 冷淡: the search waits for it to sink to 敌视.
  const dayWith = names => ({ ...withGuests(sim, names), day: 5, pending: null, rep: { ...sim.rep, zts: -20 } })
  let came = 0
  for (let i = 0; i < 40; i++) if (drawSimEvent(dayWith(['秦三娘']), book, { seedBase: `v${i}` }).event?.id === 'visit') came++
  assert.ok(came > 10, `with her in, it comes (${came}/40)`)
  for (let i = 0; i < 40; i++) assert.notEqual(drawSimEvent(dayWith(['沈惊鸿']), book, { seedBase: `v${i}` }).event?.id, 'visit')
  for (let i = 0; i < 40; i++) assert.notEqual(drawSimEvent({ ...dayWith([]), rep: { ...sim.rep, zts: -20 } }, book, { seedBase: `s${i}` }).event?.id, 'search', '镇天司 at 冷淡 is not 敌视')
  let searched = 0
  for (let i = 0; i < 40; i++) if (drawSimEvent({ ...dayWith([]), rep: { ...sim.rep, zts: -70 } }, book, { seedBase: `s${i}` }).event?.id === 'search') searched++
  assert.ok(searched > 10)
  // Chosen: the side, its ally, its rival; her bond; and the model told all of it.
  const waiting = { ...dayWith(['秦三娘']), pending: { id: 'visit', day: 5 } }
  const played = applySimOps(waiting, book, [{ op: 'choose', eventId: 'visit', option: 0 }], { seedBase: 'c' })
  const [result] = played.events
  // A safe choice may promise 2 points: the medium 声望 with the small bond is cut to small (events.js RISK_BUDGET).
  assert.deepEqual(result.effects[0], { id: 'rep', size: 'small', faction: 'biaoju', name: '四海镖局', amount: 5, also: [{ name: '天剑山庄', amount: 2 }, { name: '镇天司', amount: -2 }] })
  assert.equal(result.effects[1].who, '秦三娘')
  assert.equal(played.sim.bonds.秦三娘, 2)
})

test('the card’s variables: 声望 and a guest’s bond read from where it keeps them, written back when the turn moved them', () => {
  const state = { 势力: { 四海镖局: 10, 镇天司: -70, 天剑山庄: 0 }, 人物: { 秦三娘: { 情: 20 }, 裴昭: { 情: 5 } }, 主角: { 银两: 100 } }
  const guessed = guessSimBindings(state, ['秦三娘', '裴昭'], ['四海镖局', '镇天司', '天剑山庄'])
  assert.deepEqual(guessed.rep, { 四海镖局: '势力.四海镖局', 镇天司: '势力.镇天司', 天剑山庄: '势力.天剑山庄' })
  assert.deepEqual(guessed.bonds, { 秦三娘: '人物.秦三娘.情', 裴昭: '人物.裴昭.情' })
  const book = resolveSimBook(RAW, { name: '客栈', media: { roster: [{ name: '苏绾' }, { name: '秦三娘' }, { name: '裴昭' }] } }, state)
  assert.deepEqual(book.cast.map(member => member.name), ['苏绾'], 'the sides’ people are guests, not partners')
  assert.deepEqual(book.bindings.rep, { biaoju: '势力.四海镖局', zts: '势力.镇天司', 天剑山庄: '势力.天剑山庄' })
  const before = withGuests(simStateOf(book, null, state, { seedBase: 'v' }), ['秦三娘'])
  addStockItem(before.stock, { itemId: 'wine', name: '桂花酿', star: 1, price: 80, tags: ['佳酿'] }, 1)
  assert.equal(repOf(before, book, 'zts'), -70)
  assert.equal(before.bonds.秦三娘, 20)
  const after = applySimOps(before, book, [{ op: 'serve', who: '秦三娘', itemId: 'wine' }], { seedBase: 'v' }).sim
  const written = applyWrites(state, simStateWrites(book, state, after, before))
  assert.equal(written.势力.四海镖局, 13)
  assert.equal(written.势力.天剑山庄, 1)
  assert.equal(written.势力.镇天司, -71)
  assert.equal(written.人物.秦三娘.情, 25)
  assert.equal(written.人物.裴昭.情, 5, 'what the turn did not move is not written')
  // A book that names its partners gets none from the card's people.
  const named = resolveSimBook({ ...RAW, factions: [] }, { name: '客栈', media: { roster: [{ name: '苏绾' }, { name: '路人甲' }] } }, null)
  assert.deepEqual(named.cast.map(member => member.name), ['苏绾'])
})

test('the model is told who is in, and how the sides came to stand with the venue this turn', () => {
  const chat = { id: 'chat-f' }
  const state = { 势力: { 四海镖局: 10 } }
  const start = { id: 'root', role: 'assistant', state, sim: withGuests(board(), ['秦三娘']) }
  addStockItem(start.sim.stock, { itemId: 'wine', name: '桂花酿', star: 1, price: 80, tags: ['佳酿'] }, 1)
  const card = { name: '客栈', media: { roster: [{ name: '苏绾' }] } }
  const talking = simPrompt(simTurn(chat, start, '你好', null, { simBook: RAW, card, path: [start] }), [])
  assert.match(talking, /今天店里的客人：秦三娘（四海镖局·中立）/)
  const served = simPrompt(simTurn(chat, start, '', { ops: [{ op: 'serve', who: '秦三娘', itemId: 'wine' }] }, { simBook: RAW, card, path: [start] }), [])
  assert.match(served, /玩家今日运营：给秦三娘上了【桂花酿】（正合口味）/)
  assert.match(served, /各方对店里的态度变了：四海镖局 \+3（中立）、天剑山庄 \+1（中立）、镇天司 -1（敌视）/)
  const closing = simPrompt(simTurn(chat, start, '', { ops: [{ op: 'open_day' }] }, { simBook: RAW, card, path: [start] }), [])
  assert.match(closing, /第二天上门的客人：/)
})

// A bowl of noodles is not a fine wine (user 2026-12-18: 来客上不同星级和价值的吃的，好感度增加一样).
test('what serving a guest warms them by goes with how dear the dish is and its stars', () => {
  const book = cleanSimBook({ ...RAW, catalog: [
    { id: 'noodles', name: '阳春面', kind: 'product', tier: 'cheap', tags: ['菜'] },
    { id: 'wine', name: '新酿', kind: 'crop', tier: 'fine', tags: ['佳酿'] },
  ] })
  const served = (itemId, star) => {
    const sim = withGuests(simStateOf(book, null, null, { seedBase: 'chat-f' }), ['秦三娘', '沈惊鸿'])
    addStockItem(sim.stock, { itemId, name: itemId, star, price: 30, tags: itemId === 'wine' ? ['佳酿'] : ['菜'] }, 1)
    return applySimOps(sim, book, [{ op: 'serve', who: '沈惊鸿', itemId, star }], { seedBase: 'chat-f' }).sim.bonds.沈惊鸿
  }
  assert.equal(served('noodles', 1), 2)
  assert.equal(served('noodles', 2), 2)
  assert.equal(served('noodles', 3), 3, 'a 三星 one a point more')
  assert.equal(served('wine', 1), 4)
  assert.equal(served('wine', 4), 6, 'a 四星 one two more')
})

test('a large on-duty bond gain stops at the hostile side cap', () => {
  const book = cleanSimBook({ ...RAW, factions: [{ ...SIDES[2], members: ['苏绾'] }], tune: { favour: { onDuty: 6 } } })
  const sim = board(book)
  const cap = bondCapOf(sim, book, '苏绾')
  assert.equal(cap, 49)
  sim.cast.苏绾.bond = cap - 1
  const got = applySimOps(sim, book, [{ op: 'assign', slotId: 'pavilion-1', who: '苏绾' }, { op: 'open_day' }])
  assert.equal(got.sim.cast.苏绾.bond, cap)
})

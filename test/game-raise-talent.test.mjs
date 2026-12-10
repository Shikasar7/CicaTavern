// 养成: the 资质 of one that can still rise: a 资质道具 used on it, and the least of it a high rank has.
import test from 'node:test'
import assert from 'node:assert/strict'
import { TALENT, applyOps, cleanOps, cleanRulebook, effectOf, opWrites, partyChanged, refinable, refinersOf, sheetOf, startSheet, usableNow } from '../web/shared/game/sheet.js'
import { encounterSetup, fightResult, playedOut } from '../web/shared/game/encounter.js'
import { TALENTS, betterTalent, bornAttributes, leastTalent, nextTalent, speciesOf, talentOf, talentRaised } from '../web/shared/game/raise.js'

const RANKS = ['幼生期', '成长期', '统领级', '君王级', '神话级']
const book = (more = {}) => cleanRulebook({
  level: 'full', tame: true, ranks: RANKS,
  growth: { level: 'standard', raise: true },
  companions: { 小豹: { attributes: { body: 11, grace: 15, mind: 11, charm: 11 }, skills: { 突袭: 'strike' } } },
  start: { party: ['小豹'], rank: '幼生期', things: [{ name: '灵果', count: 3 }, { name: '回春丹', count: 1 }] },
  items: { 灵果: { type: 'talent', size: 'large' } },
  foes: {
    鬣狗: { moves: ['撕咬'], rank: '成长期', attributes: { body: 16, grace: 13, mind: 15, charm: 11 } },
    巨蟒: { moves: ['毒牙'], rank: '统领级', attributes: { body: 19, grace: 14, mind: 19, charm: 13 } },
    天龙: { moves: ['吐息'], rank: '神话级' },
  },
  forms: { 鬣狗: [{ name: '鬣狗', stage: '成长期', effects: [] }, { name: '鬣王', stage: '君王级', effects: [], attributes: { body: 22, grace: 18, mind: 20, charm: 14 }, at: { level: 6 } }] },
  ...more,
})
const total = who => Object.values(who.attributes).reduce((sum, value) => sum + value, 0)
const one = (sheet, name) => [...(sheet.party ?? []), ...(sheet.box ?? [])].find(member => member.name === name)
const set = (sheet, name, change) => ({ ...sheet, party: sheet.party.map(member => (member.name === name ? { ...member, ...change } : member)) })
const index = id => TALENTS.findIndex(item => item.id === id)
/** A sheet with one 鬣狗 of a plain 资质 in it. */
const withDog = (rules, talent = 'plain') => { const sheet = partyChanged(startSheet(rules), rules, 'join', '鬣狗'); return set(sheet, '鬣狗', { talent, attributes: bornAttributes(rules, '鬣狗', 0, { talent }) }) }

test('资质道具: kept in the rules with nothing else to it, never guessed from a name, of no use in a fight', () => {
  const rules = book()
  assert.deepEqual(rules.items.灵果, { type: TALENT })
  assert.equal(effectOf(rules, '资质灵果'), null)
  assert.equal(usableNow(effectOf(rules, '灵果')), false, 'not the plain 使用: it needs somebody to be used on')
  const setup = encounterSetup(startSheet(rules), rules, { foes: [{ name: '鬣狗', count: 1, tier: 'minion' }] }, 'c', 'n')
  assert.deepEqual(setup.player.things.map(thing => thing.name), ['回春丹'])
  assert.deepEqual(cleanOps([{ op: 'use', name: '灵果', who: ' 鬣狗 ', label: 'x' }, { op: 'use', name: '回春丹', who: 3 }]), [{ op: 'use', name: '灵果', who: '鬣狗' }, { op: 'use', name: '回春丹' }])
})

test('资质道具: one step up, with the attributes a birth would have given, until the best; then it is not spent', () => {
  const rules = book()
  let sheet = withDog(rules)
  const use = { op: 'use', name: '灵果', who: '鬣狗' }
  const first = applyOps(sheet, rules, [use])
  assert.match(first.lines[0], /给鬣狗用了灵果，已扣除，鬣狗的资质从普通提升到良好/)
  assert.deepEqual(first.spent, ['灵果'])
  assert.equal(one(first.sheet, '鬣狗').talent, 'good')
  assert.deepEqual(one(first.sheet, '鬣狗').attributes, bornAttributes(rules, '鬣狗', 0, { talent: 'good' }))
  const all = applyOps(sheet, rules, [use, use, use])
  assert.equal(one(all.sheet, '鬣狗').talent, 'rare')
  assert.deepEqual(one(all.sheet, '鬣狗').attributes, bornAttributes(rules, '鬣狗', 0, { talent: 'rare' }))
  assert.equal(refinersOf(all.sheet, rules).length, 0)
  sheet = withDog(rules, 'peerless')
  const none = applyOps(sheet, rules, [use])
  assert.equal(none.dropped.length, 1)
  assert.deepEqual(refinersOf(none.sheet, rules), [{ name: '灵果', count: 3 }])
  assert.ok(!refinable(sheet, rules).some(member => member.name === '鬣狗'))
})

test('资质道具: on nobody, on one who is not there, or without one to use, nothing is done; one boarded out may have it, and level, 羁绊 and what was grown stay', () => {
  const rules = book()
  const sheet = set(withDog(rules), '鬣狗', { level: 9, bond: 8, experience: 12 })
  for (const op of [{ op: 'use', name: '灵果' }, { op: 'use', name: '灵果', who: '路人' }, { op: 'use', name: '没有的', who: '鬣狗' }]) assert.equal(applyOps(sheet, rules, [op]).dropped.length, 1)
  const away = applyOps(sheet, rules, [{ op: 'party', act: 'store', name: '鬣狗' }, { op: 'use', name: '灵果', who: '鬣狗' }])
  assert.equal(away.dropped.length, 0)
  const dog = away.sheet.box.find(member => member.name === '鬣狗')
  assert.deepEqual([dog.talent, dog.level, dog.bond, dog.experience], ['good', 9, 8, 12])
  // Where creatures are not raised there is no 资质 to bring up.
  const plain = book({ growth: { level: 'standard' } })
  assert.equal(applyOps(startSheet(plain), plain, [{ op: 'use', name: '灵果', who: '小豹' }]).dropped.length, 1)
  assert.deepEqual(refinersOf(startSheet(plain), plain), [])
})

test('资质道具: a bag kept in the card’s variables loses it there too', () => {
  const rules = book({ bindings: { things: '背包' } })
  const state = { 背包: { 灵果: 1, 回春丹: 2 } }
  const before = sheetOf(rules, withDog(rules), state)
  const { sheet: after, ops } = applyOps(before, rules, [{ op: 'use', name: '灵果', who: '鬣狗' }])
  assert.deepEqual(opWrites(rules, state, before, after, ops), [{ op: 'replace', path: '背包', value: { 回春丹: 2 } }])
})

test('what a step is worth goes past an attribute that is full', () => {
  const rules = book()
  const full = { name: '鬣狗', talent: 'plain', attributes: { body: 40, grace: 20, mind: 40, charm: 12 } }
  const now = talentRaised(full, 'peerless', rules)
  assert.equal(total(now), total(full) + talentOf('peerless').points)
  assert.ok(Object.values(now.attributes).every(value => value <= 40))
  assert.equal(talentRaised(now, 'good', rules), now, 'never down')
  assert.equal(nextTalent('peerless'), null)
  assert.equal(nextTalent(undefined), null)
})

test('保底: the higher the rank, the better the least 资质', () => {
  const rules = book()
  assert.deepEqual([0, 4, 8, 12, 16].map(power => leastTalent(rules, power)), ['plain', 'plain', 'good', 'fine', 'rare'])
  assert.equal(leastTalent(rules, 11), 'good', 'a rank’s later steps are that rank')
  assert.equal(leastTalent(rules, null), 'plain')
  assert.equal(leastTalent(book({ ranks: [] }), 16), 'plain')
  assert.deepEqual([0, 4].map(power => leastTalent({ ranks: ['铜', '银'] }, power)), ['plain', 'good'])
  assert.equal(betterTalent('peerless', 'fine'), 'peerless')
})

test('保底: one caught or joined at a high rank has it, the roll still counting above it; what the story is told is what joins', () => {
  const rules = book()
  const seen = new Set()
  for (let i = 0; i < 60; i++) {
    const sheet = { ...startSheet(rules), level: 20, attributes: { body: 20, grace: 20, mind: 20, charm: 40 }, things: [{ name: '契石', count: 1 }] }
    const own = { ...rules, items: { 契石: { type: 'tame', size: 'large' } } }
    const setup = encounterSetup(sheet, own, { foes: [{ name: '巨蟒', count: 1, tier: 'minion', rank: '君王级' }] }, 'c', `n${i}`)
    const played = playedOut(setup)
    if (played.over !== 'won') continue
    const { op, battle } = fightResult(setup, { ...played, tame: '巨蟒', lure: '契石' })
    const joined = one(applyOps(sheet, own, [op]).sheet, '巨蟒')
    assert.equal(battle.tame.talent, joined.talent)
    assert.ok(index(joined.talent) >= index('fine'), joined.talent)
    seen.add(joined.talent)
  }
  assert.ok(seen.size > 1, [...seen].join())
  for (let i = 0; i < 20; i++) assert.ok(index(one(partyChanged({ ...startSheet(rules), experience: i }, rules, 'join', '天龙'), '天龙').talent) >= index('rare'))
})

test('保底: one brought up to a high rank comes to it as well, with its attributes', () => {
  const rules = book()
  const before = set(withDog(rules), '鬣狗', { level: 6 })
  const { sheet, dropped } = applyOps(before, rules, [{ op: 'form', who: '鬣狗' }])
  assert.equal(dropped.length, 0)
  const now = one(sheet, '鬣狗')
  assert.equal(now.talent, 'fine')
  const kind = at => Object.values(speciesOf(rules, '鬣狗', at)).reduce((sum, value) => sum + value, 0)
  assert.equal(total(now) - total(one(before, '鬣狗')), kind(1) - kind(0) + talentOf('fine').points)
  const better = applyOps(set(withDog(rules, 'peerless'), '鬣狗', { level: 6 }), rules, [{ op: 'form', who: '鬣狗' }]).sheet
  assert.equal(one(better, '鬣狗').talent, 'peerless')
})

// 自由技能 (plans/26): 倍率, a skill's own numbers, and the kinds and adds a card's author picks by hand. A card that
// sets none of it fights as it always did.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { SKILLS, autoAction, autoCommands, battleSetup, canPay, cleanAdds, cleanTune, fieldFoes, foesOf, needsFriend, playerOf, refusal, roundRefusal, simulate, skillCost, skillPreview, skillsOf, startBattle, step, tuneDefaults, tuneFieldsOf } from '../web/shared/game/battle.js'
import { cleanRulebook } from '../web/shared/game/sheet.js'
import { encounterSetup } from '../web/shared/game/encounter.js'

const sheet = (more = {}) => ({ level: 1, life: 100, maxLife: 100, energy: 30, maxEnergy: 30, attributes: { body: 10, grace: 10, mind: 10, charm: 10 }, skills: ['甲'], things: [], conditions: [], ...more })
const friend = (name, skills) => ({ name, level: 1, life: 100, maxLife: 100, energy: 30, maxEnergy: 30, attributes: { body: 10, grace: 10, mind: 10 }, skills })
const setupOf = (kind, { adds = null, tune = null, foes = [{ name: '敌', count: 1, tier: 'boss' }], allies = [], kinds = {}, seed = 's', more = {} } = {}) =>
  battleSetup(sheet(more), { foes: fieldFoes(foes, { members: 1 + allies.length }), seed, kinds: { 甲: kind, ...kinds }, adds: adds ? { 甲: adds } : {}, tunes: tune ? { 甲: tune } : {}, allies })
const fight = (kind, options) => startBattle(setupOf(kind, options))
const use = (state, more = {}) => step(state, { kind: 'skill', name: '甲', ...(SKILLS[skillsOf(state)[0].kind].target === 'one' ? { target: 'foe-0' } : {}), ...more })
const of = (events, type) => events.filter(event => event.type === type)
const hit = events => of(events, 'hit').reduce((sum, event) => sum + event.amount, 0)

test('a skill\'s own numbers are kept within what they can be, and only those its kind has', () => {
  assert.deepEqual(tuneFieldsOf('strike'), ['power'])
  assert.deepEqual(tuneFieldsOf('phase'), ['rounds', 'count', 'chance'])
  assert.deepEqual(tuneFieldsOf('ward'), ['amount', 'rounds'])
  assert.deepEqual(tuneFieldsOf('counter'), ['power', 'rounds'])
  assert.deepEqual(tuneDefaults('boost'), { amount: 0.3, rounds: 3 })
  assert.deepEqual(cleanTune({ power: 2.5, amount: 3, rounds: 2, cost: 12.4 }, 'strike'), { power: 2.5, cost: 12 }, 'what a strike has not is dropped')
  assert.deepEqual(cleanTune({ power: 99, cost: -5 }, 'strike'), { power: 20, cost: 0 })
  assert.deepEqual(cleanTune({ count: 3.6, chance: 2, rounds: 0 }, 'phase'), { count: 4, chance: 1, rounds: 1 })
  assert.equal(cleanTune({ power: 'x', cost: null, pay: 'gold' }, 'strike'), null)
  assert.equal(cleanTune({ power: 2 }, 'nothing'), null)
  assert.deepEqual(cleanTune({ pay: 'life' }, 'heal'), { pay: 'life' })
  // 倍率: two to four, each with its own cost or none; only for what has an amount to multiply.
  assert.deepEqual(cleanTune({ levels: [{ x: 1, cost: 10 }, { x: 2, cost: 25 }, { x: 3 }, { x: 4 }, { x: 5 }] }, 'strike').levels, [{ x: 1, cost: 10 }, { x: 2, cost: 25 }, { x: 3 }, { x: 4 }])
  assert.equal(cleanTune({ levels: [{ x: 2 }] }, 'strike'), null, 'one 倍率 is none')
  assert.equal(cleanTune({ levels: [{ x: 1 }, { x: 2 }] }, 'taunt'), null)
  assert.ok(cleanTune({ levels: [{ x: 1 }, { x: 2 }] }, 'heal').levels)
})

test('an add with its number set is the author\'s: not counted against the budget, and room for a third', () => {
  assert.deepEqual(cleanAdds([{ id: 'poison', size: 'large', value: 0.5, rounds: 5 }], 'strike'), [{ id: 'poison', size: 'large', value: 0.5, rounds: 5 }])
  assert.deepEqual(cleanAdds([{ id: 'stun', value: 7 }], 'strike'), [{ id: 'stun', size: 'medium', value: 1 }], 'a chance is at most sure')
  assert.deepEqual(cleanAdds([{ id: 'multi', value: 3.4 }], 'strike'), [{ id: 'multi', size: 'medium', value: 3 }])
  // Two large ones of a size are more than the budget; with their numbers set they are the author's.
  assert.equal(cleanAdds([{ id: 'slow', size: 'large' }, { id: 'expose', size: 'large' }], 'strike').length, 1)
  assert.equal(cleanAdds([{ id: 'slow', size: 'large', value: 0.28 }, { id: 'expose', size: 'large', value: 0.18 }], 'strike').length, 2)
  // Of a size two at most; a third needs its number.
  assert.equal(cleanAdds([{ id: 'slow', size: 'small' }, { id: 'leech', size: 'small' }, { id: 'surge', size: 'small' }], 'strike').length, 2)
  assert.equal(cleanAdds([{ id: 'slow', size: 'small' }, { id: 'leech', size: 'small' }, { id: 'surge', value: 0.1 }], 'strike').length, 3)
  assert.equal(cleanAdds([{ id: 'slow', value: 0.1 }, { id: 'leech', value: 0.1 }, { id: 'surge', value: 0.1 }, { id: 'crit', value: 0.1 }], 'strike').length, 3, 'three at most')
  // What only strikes carry, and 先手 on anything.
  assert.deepEqual(cleanAdds([{ id: 'interrupt' }, { id: 'first' }], 'heal'), [{ id: 'first' }])
  assert.deepEqual(cleanAdds([{ id: 'seal', size: 'small' }], 'windup'), [{ id: 'seal', size: 'small' }])
})

test('a card that sets none of it fights as it always did', () => {
  const plain = setupOf('strike', { foes: [{ name: '敌', count: 1, tier: 'elite' }] })
  assert.deepEqual(setupOf('strike', { foes: [{ name: '敌', count: 1, tier: 'elite' }], tune: {} }), plain)
  assert.deepEqual(battleSetup(sheet(), { foes: fieldFoes([{ name: '敌', count: 1, tier: 'elite' }]), seed: 's', kinds: { 甲: 'strike' }, tunes: { 乙: { power: 5 } } }), plain, 'numbers for another skill are not there')
  assert.deepEqual(plain.player.skills, [{ name: '甲', kind: 'strike' }])
  // The same fight, played by 自动 to its end, the same either way.
  const a = simulate(plain, 30)
  const b = simulate(setupOf('strike', { foes: [{ name: '敌', count: 1, tier: 'elite' }], tune: { levels: [] } }), 30)
  assert.deepEqual(a, b)
  // A book with none keeps no field for it.
  assert.equal(Object.hasOwn(cleanRulebook({ skills: { 甲: 'strike' } }), 'skillTune'), false)
})

test('倍率: each level its own cost, and so many times the blow', () => {
  const tune = { levels: [{ x: 1, cost: 6 }, { x: 2, cost: 14 }, { x: 3 }] }
  const state = fight('strike', { tune })
  const [skill] = skillsOf(state)
  assert.equal(skillCost(state, skill, playerOf(state), 0), 6)
  assert.equal(skillCost(state, skill, playerOf(state), 1), 14)
  assert.equal(skillCost(state, skill, playerOf(state), 2), 18, 'none said is the first level’s cost so many times over, as the rules window says')
  assert.equal(refusal(state, { kind: 'skill', name: '甲', target: 'foe-0', level: 5 }), 'level')
  assert.equal(refusal(state, { kind: 'skill', name: '甲', target: 'foe-0', level: 1.5 }), 'level')
  const one = use(state)
  const two = use(state, { level: 1 })
  assert.equal(playerOf(one.state).energy, 24)
  assert.equal(playerOf(two.state).energy, 16)
  assert.ok(Math.abs(hit(two.events) - hit(one.events) * 2) <= 1, `${hit(one.events)} ×2 → ${hit(two.events)}`)
  assert.deepEqual(of(two.events, 'skill')[0], { type: 'skill', name: '甲', energy: 16, level: 1, x: 2 })
  // What the page offers says the same.
  const preview = skillPreview(state, skill, { level: 1, target: 'foe-0' })
  assert.equal(preview.cost, 14)
  assert.ok(hit(two.events) >= preview.low && hit(two.events) <= (of(two.events, 'hit')[0].crit ? preview.crit : preview.high), JSON.stringify(preview))
  // Not enough for the dearest.
  const poor = startBattle(setupOf('strike', { tune: { levels: [{ x: 1, cost: 6 }, { x: 3, cost: 40 }] } }))
  assert.equal(refusal(poor, { kind: 'skill', name: '甲', target: 'foe-0', level: 1 }), 'energy')
  assert.ok(!canPay(poor, skillsOf(poor)[0], playerOf(poor), 1) && canPay(poor, skillsOf(poor)[0], playerOf(poor), 0))
})

test('自定义数值: what its author set stands, its adds take nothing from it; 以血代蓝 is paid in life', () => {
  const plain = use(fight('strike'))
  const set = use(fight('strike', { tune: { power: 3.6 }, adds: [{ id: 'expose', size: 'large' }] }))
  assert.ok(Math.abs(hit(set.events) - hit(plain.events) * 2) <= 1, `${hit(plain.events)} → ${hit(set.events)}`)
  const blood = use(fight('strike', { tune: { cost: 15, pay: 'life' } }))
  assert.equal(playerOf(blood.state).energy, 30)
  assert.ok(playerOf(blood.state).life <= 85)
  assert.deepEqual(of(blood.events, 'skill')[0], { type: 'skill', name: '甲', energy: 30, paid: 15, life: 85 })
  const low = fight('strike', { tune: { cost: 15, pay: 'life' }, more: { life: 15 } })
  assert.equal(refusal(low, { kind: 'skill', name: '甲', target: 'foe-0' }), 'life', 'never the last of one\'s life')
  // A ward of the author's size and length.
  const ward = use(fight('ward', { tune: { amount: 0.5, rounds: 1 } }))
  assert.equal(playerOf(ward.state).ward, 0, 'one round, over at its end')
  assert.ok(of(ward.events, 'status').some(event => event.status === 'ward' && event.amount === 50))
})

/** A fight against one foe whose every blow lands now (no 蓄力), the player alone. */
const facing = (kind, options = {}) => fight(kind, { foes: [{ name: '敌', count: 1, tier: 'normal' }], ...options })

test('虚化: so many blows pass through; at less than a sure chance some do not (闪避)', () => {
  let state = facing('phase')
  const first = use(state)
  assert.deepEqual(of(first.events, 'phased').length, 1)
  assert.equal(of(first.events, 'struck').length, 0)
  assert.equal(playerOf(first.state).life, 100)
  assert.equal(playerOf(first.state).phase, 1)
  state = step(first.state, { kind: 'guard' }).state
  assert.equal(playerOf(state).life, 100, 'the second passes through too')
  assert.equal(playerOf(state).phase, 0)
  state = step(state, { kind: 'guard' }).state
  assert.ok(playerOf(state).life < 100, 'then they land again')
  // Over by its rounds, whatever is left.
  const short = step(use(facing('phase', { tune: { count: 5, rounds: 1 } })).state, { kind: 'guard' })
  assert.ok(of(short.events, 'struck').length === 1)
  // A slim chance mostly fails.
  let dodged = 0
  for (let i = 0; i < 40; i++) dodged += of(use(facing('phase', { tune: { chance: 0.05 }, seed: `p${i}` })).events, 'phased').length
  assert.ok(dodged < 10, `${dodged} of 40`)
  // Given to one of the party.
  const party = fight('phase', { allies: [friend('阿青', ['乙'])], kinds: { 乙: 'strike' } })
  assert.ok(needsFriend(party, { kind: 'skill', name: '甲' }))
})

test('格挡: taken off the blow first, and gone when its holder acts again', () => {
  const first = use(facing('block', { tune: { amount: 2 } }))
  assert.equal(playerOf(first.state).life, 100, 'all of it held')
  assert.ok(of(first.events, 'blocked').length === 1)
  assert.ok(playerOf(first.state).block > 0)
  const next = step(first.state, { kind: 'guard' })
  assert.equal(of(next.events, 'blocked').length, 0, 'what was left went when they acted')
  assert.equal(next.state.units[0].block, 0)
})

test('反击 and 荆棘: striking them costs the foe', () => {
  const thorns = use(facing('thorns', { tune: { amount: 1 } }))
  const sting = of(thorns.events, 'thorns')[0]
  assert.equal(sting.amount, 10)
  assert.equal(foesOf(thorns.state)[0].life, sting.life)
  const counter = use(facing('counter'))
  assert.equal(of(counter.events, 'counter').length, 1)
  assert.equal(of(counter.events, 'hit').length, 1)
  assert.ok(foesOf(counter.state)[0].life < foesOf(counter.state)[0].maxLife)
  // Over after its rounds.
  let state = counter.state
  for (let i = 0; i < 3; i++) state = step(state, { kind: 'guard' }).state
  assert.equal(playerOf(state).counter, 0)
})

test('力量 adds up, for the rest of the fight', () => {
  const once = use(facing('might'))
  assert.equal(playerOf(once.state).might, 0.25)
  const twice = use(once.state)
  assert.equal(playerOf(twice.state).might, 0.5)
  const plain = step(facing('might'), { kind: 'attack', target: 'foe-0' })
  const strong = step(twice.state, { kind: 'attack', target: 'foe-0' })
  assert.ok(of(strong.events, 'hit')[0].amount > of(plain.events, 'hit')[0].amount)
})

test('蓄力: made ready, then nothing but letting it go; lost if stunned', () => {
  const ready = use(fight('windup'))
  assert.equal(of(ready.events, 'hit').length, 0)
  assert.ok(playerOf(ready.state).windup)
  assert.equal(refusal(ready.state, { kind: 'attack', target: 'foe-0' }), 'windup')
  assert.equal(roundRefusal(ready.state, { kind: 'guard' }), 'windup')
  assert.deepEqual(autoAction(ready.state), { kind: 'release' })
  assert.equal(refusal(fight('strike'), { kind: 'release' }), 'unknown')
  const out = step(ready.state, { kind: 'release' })
  assert.equal(of(out.events, 'release').length, 1)
  assert.ok(hit(out.events) >= 25, `a big blow: ${hit(out.events)}`)
  assert.equal(playerOf(out.state).windup, undefined)
  // Stunned in between: gone.
  const stunned = { ...ready.state, units: ready.state.units.map(unit => (unit.id === 'player' ? { ...unit, stun: 1 } : unit)) }
  const lost = step(stunned, { kind: 'release' })
  assert.equal(of(lost.events, 'unwound').length, 1)
  assert.equal(playerOf(lost.state).windup, undefined)
})

test('打断、封印、多段、暴击、处决', () => {
  // A foe making ready is stopped.
  const charging = fight('strike', { adds: [{ id: 'interrupt' }] })
  charging.units[1].charging = true
  const stopped = use(charging)
  assert.ok(of(stopped.events, 'status').some(event => event.status === 'interrupt'))
  assert.equal(of(stopped.events, 'struck')[0].charged, false)
  // Sealed: no 蓄力, and its blows leave nothing.
  const sealed = use(fight('strike', { adds: [{ id: 'seal', value: 9 }], foes: [{ name: '敌', count: 1, tier: 'boss', adds: [{ id: 'poison', size: 'large' }] }] }))
  let state = sealed.state
  for (let i = 0; i < 6 && !state.over; i++) {
    const next = step(state, { kind: 'guard' })
    assert.equal(of(next.events, 'charge').length, 0)
    assert.equal(of(next.events, 'afflict').length, 0)
    state = next.state
  }
  // So many blows, each crit with a sure 暴击.
  const many = use(fight('strike', { adds: [{ id: 'multi', value: 4 }, { id: 'crit', value: 1 }] }))
  assert.equal(of(many.events, 'hit').length, 4)
  assert.ok(of(many.events, 'hit').every(event => event.crit))
  // A foe brought low is ended; a 首领 never.
  const low = fight('strike', { adds: [{ id: 'execute', value: 1, below: 0.9 }], foes: [{ name: '敌', count: 1, tier: 'elite' }], tune: { power: 2 } })
  assert.equal(of(use(low).events, 'execute').length, 1)
  assert.equal(foesOf(use(low).state)[0].life, 0)
  const boss = fight('strike', { adds: [{ id: 'execute', value: 1, below: 0.9 }], tune: { power: 2 } })
  assert.equal(of(use(boss).events, 'execute').length, 0)
})

test('先手: first in the next round of a party\'s', () => {
  const state = fight('strike', { adds: [{ id: 'first' }], allies: [friend('阿青', ['乙'])], kinds: { 乙: 'strike' }, foes: [{ name: '敌', count: 1, tier: 'boss' }] })
  // A 首领 is quick; the player is not.
  const once = step(state, [{ who: 'player', kind: 'skill', name: '甲', target: 'foe-0' }, { who: 'ally-0', kind: 'guard' }])
  assert.equal(playerOf(once.state).quick, 1)
  const next = step(once.state, [{ who: 'player', kind: 'attack', target: 'foe-0' }, { who: 'ally-0', kind: 'guard' }])
  assert.equal(next.events.find(event => event.type === 'turn')?.who, 'player')
})

test('自动 plays fights with all of it through, and uses 倍率 against a 首领', () => {
  for (const [kind, extra] of [['phase', {}], ['block', {}], ['counter', {}], ['thorns', {}], ['might', {}], ['windup', {}], ['strike', { adds: [{ id: 'multi', value: 3 }, { id: 'interrupt' }] }], ['strike', { tune: { levels: [{ x: 1 }, { x: 2 }, { x: 3 }] } }], ['heal', { tune: { pay: 'life' } }]]) {
    const result = simulate(setupOf(kind, { ...extra, kinds: { 乙: 'strike' }, more: { skills: ['甲', '乙'] } }), 20)
    assert.ok(result.chance >= 0 && result.rounds > 1, `${kind}: ${JSON.stringify(result)}`)
  }
  const state = fight('strike', { tune: { levels: [{ x: 1 }, { x: 2 }, { x: 3 }] } })
  assert.equal(autoAction(state).level, 2, 'the most that can be paid for, against a 首领')
  const party = fight('strike', { tune: { levels: [{ x: 1 }, { x: 2 }] }, allies: [friend('阿青', ['乙'])], kinds: { 乙: 'windup' } })
  assert.equal(autoCommands(party).length, 2)
})

test('a book keeps the numbers its skills have, and a fight it sets up uses them', () => {
  const book = cleanRulebook({ level: 'full', start: { skills: ['甲', '乙'] }, skills: { 甲: 'strike', 乙: 'phase' }, skillTune: { 甲: { power: 2.2, levels: [{ x: 1, cost: 5 }, { x: 2, cost: 12 }] }, 乙: { count: 3, power: 9 }, 丙: { nonsense: 1 } } })
  assert.deepEqual(book.skillTune, { 甲: { power: 2.2, levels: [{ x: 1, cost: 5 }, { x: 2, cost: 12 }] }, 乙: { count: 3 } })
  const setup = encounterSetup({ ...sheet(), skills: ['甲', '乙'] }, book, { foes: [{ name: '狼', count: 1, tier: 'normal' }] }, 'c', 'n')
  assert.deepEqual(setup.player.skills.map(skill => skill.tune), [book.skillTune.甲, book.skillTune.乙])
})

test('倍率: the tier a blow was played at survives the server\'s cleaning, so the fight settles as it was played', async () => {
  const B = await import('../web/shared/game/battle.js')
  const E = await import('../web/shared/game/encounter.js')
  const sheet = { level: 1, life: 100, maxLife: 100, energy: 30, maxEnergy: 30, attributes: { body: 10, grace: 10, mind: 10, charm: 10 }, skills: ['甲'], things: [], conditions: [] }
  const setup = B.battleSetup(sheet, { foes: B.fieldFoes([{ name: '敌', count: 1, tier: 'normal' }]), seed: 's', kinds: { 甲: 'strike' }, tunes: { 甲: { levels: [{ x: 1, cost: 5 }, { x: 3, cost: 25 }] } } })
  let state = B.startBattle(setup)
  const actions = []
  while (!state.over) {
    const action = state.round === 1 ? { kind: 'skill', name: '甲', target: 'foe-0', level: 1 } : { kind: 'attack', target: 'foe-0' }
    actions.push(action)
    state = B.step(state, action).state
  }
  const cleaned = E.cleanFight({ over: state.over, attempt: 0, actions })
  assert.equal(cleaned.actions[0].level, 1)
  assert.equal(E.cleanFight({ over: 'won', actions: [{ kind: 'skill', name: '甲', level: 9 }, { kind: 'skill', name: '甲', level: -1 }] }).actions.some(action => 'level' in action), false, 'a tier out of range is dropped')
  const result = E.fightResult(setup, cleaned)
  assert.equal(result.battle.over, state.over)
  assert.equal(B.playerOf(B.replay(setup, cleaned.actions)).energy, B.playerOf(state).energy)
})

test('倍率 paid in blood: 自动 does not pay a higher tier that leaves too little life', async () => {
  const B = await import('../web/shared/game/battle.js')
  const sheet = { level: 1, life: 60, maxLife: 100, energy: 30, maxEnergy: 30, attributes: { body: 10, grace: 10, mind: 10, charm: 10 }, skills: ['血'], things: [], conditions: [] }
  const setup = B.battleSetup(sheet, { foes: B.fieldFoes([{ name: '首领', count: 1, tier: 'boss' }]), seed: 's', kinds: { 血: 'strike' }, tunes: { 血: { pay: 'life', levels: [{ x: 1, cost: 10 }, { x: 3, cost: 55 }] } } })
  const action = B.autoAction(B.startBattle(setup))
  assert.ok(!(action.kind === 'skill' && action.level === 1), JSON.stringify(action))
})

// 特性 and 绝技 of a card's companions (shared/game/growth.js cleanTrait, sheet.js auraFor), 全队护盾, and who of the venue
// comes along to a fight (shared/sim/bouts.js): as strong as they were brought up, and what it costs them; 歇一夜.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { CUES, SKILLS, aliveFoes, alliesOf, autoAction, cleanCue, playerOf, startBattle, step } from '../web/shared/game/battle.js'
import { cleanFight, encounterSetup, fightResult, playedOut } from '../web/shared/game/encounter.js'
import { applyOps, cleanRulebook, helperOf, sheetOf, startSheet } from '../web/shared/game/sheet.js'
import { applySimOps, resolveSimBook, simStateOf } from '../web/shared/sim/engine.js'
import { boutSpot, crewMore, crewOfBout, escorts } from '../web/shared/sim/bouts.js'

const FOE = { attributes: { body: 8, grace: 8, mind: 8, charm: 8 }, moves: ['推'] }
const GAME = cleanRulebook({
  level: 'full', growth: { level: 'rich' }, foes: { 醉汉: FOE }, bindings: { life: '主角.生命' },
  companions: {
    大夫: { attributes: { body: 10, grace: 10, mind: 16, charm: 12 }, level: 3, trait: { name: '妙手', note: '包得好', effects: [{ id: 'regen', size: 'medium' }], party: true }, special: '回春', skills: { 回春: 'mend', 银针: 'stun' } },
    护院: { attributes: { body: 16, grace: 11, mind: 9, charm: 9 }, trait: { name: '皮厚', effects: [{ id: 'guard', size: 'large' }] }, special: '没有的招', skills: { 佛光: 'shelter' } },
    杂役: { attributes: {}, trait: { name: '空的', effects: [{ id: 'fly' }] }, skills: {} },
  },
})
const gate = { kind: 'battle', foes: [{ name: '醉汉', count: 2, tier: 'normal' }] }
const sheet = startSheet(GAME)
const crew = (...names) => names.map(name => ({ name, more: 0 }))

test('特性 as kept: known effects only, a 绝技 must be one of theirs, and cleaned again it is the same', () => {
  assert.deepEqual(GAME.companions.大夫.trait, { name: '妙手', note: '包得好', effects: [{ id: 'regen', size: 'medium' }], party: true })
  assert.equal(GAME.companions.大夫.special, '回春')
  assert.equal('special' in GAME.companions.护院, false)
  assert.equal('trait' in GAME.companions.杂役, false)
  assert.deepEqual(cleanRulebook(GAME).companions, GAME.companions)
})

test('a 特性 for the whole party reaches everyone there, once; one of their own stays theirs', () => {
  const alone = encounterSetup(sheet, GAME, gate, 'c', 'n')
  assert.equal(alone.player.bonus?.regen, undefined)
  const setup = encounterSetup(sheet, GAME, gate, 'c', 'n', { crew: crew('大夫', '护院') })
  assert.deepEqual(setup.crew, ['大夫', '护院'])
  const [doctor, guard] = setup.allies
  assert.deepEqual([setup.player.bonus.regen, doctor.bonus.regen, guard.bonus.regen], [0.05, 0.05, 0.05])
  assert.deepEqual([setup.player.bonus.guard, guard.bonus.guard], [undefined, 0.08])
  const bout = encounterSetup(sheet, GAME, { ...gate, spar: true, alone: true }, 'c', 'n', { crew: crew('大夫') })
  assert.equal(bout.allies, undefined, 'a bout between two is between two')
})

test('时机: what comes of itself, when it does, and told', () => {
  assert.equal(cleanCue({ on: 'start', do: 'interrupt' }), null, 'nothing is being made ready as a fight begins')
  assert.deepEqual(cleanCue({ on: 'kill', do: 'dodge', size: 'huge' }), { on: 'kill', do: 'dodge', size: 'small' })
  const withCue = cue => encounterSetup(sheet, cleanRulebook({ ...GAME, companions: { ...GAME.companions, 护院: { ...GAME.companions.护院, trait: { name: '试', effects: [], cue } } } }), gate, 'c', 'n', { crew: crew('护院') })
  const run = (cue, rounds = 1) => { let state = startBattle(withCue(cue)), all = []; for (let i = 0; i < rounds && !state.over; i++) { const next = step(state, [{ who: 'player', kind: 'attack', target: aliveFoes(state)[0].id }, { who: 'ally-0', kind: 'attack', target: aliveFoes(state)[0].id }]); state = next.state; all = [...all, ...next.events] } return { state, cues: all.filter(event => event.type === 'cue'), all } }
  for (const [on, does] of Object.entries(CUES)) for (const one of does) assert.doesNotThrow(() => run({ on, do: one, size: 'large' }, 12), `${on} ${one}`)
  const open = run({ on: 'start', do: 'expose', size: 'medium' }, 2)
  assert.deepEqual([open.cues.length, open.cues[0].name, open.all.filter(event => event.status === 'expose').length], [1, '试', 2])
  assert.equal(run({ on: 'round', do: 'might' }, 3).state.units.find(unit => unit.id === 'ally-0').might, 0.09)
  assert.ok(run({ on: 'friend', do: 'strike' }, 6).all.some((event, i, all) => event.type === 'cue' && all[i + 1].type === 'hit' && all[i + 1].by === 'ally-0'))
  assert.ok(run({ on: 'struck', do: 'poison' }, 6).cues.length > 0)
})

test('自动 keeps the 气力 of one who can mend everyone, and uses it once two of them are hurt', () => {
  const state = startBattle(encounterSetup(sheet, GAME, gate, 'c', 'n', { crew: crew('大夫') }))
  const doctor = state.units.find(unit => unit.id === 'ally-0')
  assert.equal(autoAction(state, 'ally-0').name, '银针', 'there is enough for both')
  doctor.energy = Math.ceil(doctor.maxEnergy * 0.5)
  assert.equal(autoAction(state, 'ally-0').kind, 'attack', 'no needle once it would cost the other')
  for (const unit of state.units.filter(one => one.side === 'player')) unit.life = Math.round(unit.maxLife * 0.6)
  assert.equal(autoAction(state, 'ally-0').name, '回春')
  doctor.energy = 0
  assert.equal(autoAction(state, 'ally-0').kind, 'attack')
})

test('全队护盾 covers everyone who stands', () => {
  assert.equal(SKILLS.shelter.target, 'party')
  let state = startBattle(encounterSetup(sheet, GAME, gate, 'c', 'n', { crew: crew('护院') }))
  const { state: after, events } = step(state, [{ who: 'player', kind: 'guard' }, { who: 'ally-0', kind: 'skill', name: '佛光' }])
  assert.equal(events.filter(event => event.type === 'status' && event.status === 'ward').length, 2)
  assert.ok(alliesOf(after).length === 1 && playerOf(after))
})

test('who comes along is in no party after it, and the fight says who went and who fell', () => {
  const setup = encounterSetup(sheet, GAME, gate, 'c', 'n', { crew: crew('大夫') })
  const { battle, op } = fightResult(setup, cleanFight(playedOut(setup)))
  assert.deepEqual(battle.crew.map(one => one.name), ['大夫'])
  assert.equal((applyOps(sheet, GAME, [op]).sheet.party ?? []).length, 0)
  const [low, high] = [helperOf(GAME, '大夫'), helperOf(GAME, '大夫', 4)]
  assert.equal(high.level - low.level, 4)
  assert.ok(high.attributes.mind > low.attributes.mind)
  assert.equal(helperOf(GAME, '生人'), null)
})

test('歇一夜: what the card keeps itself comes back as the venue closes, never past the most', () => {
  const tired = { ...sheetOf(GAME, sheet, { 主角: { 生命: 20 } }), maxLife: 100 }
  assert.equal(tired.life, 20)
  assert.equal(applyOps(tired, GAME, [{ op: 'rest', life: 0.35, energy: 0.6 }]).sheet.life, 55)
  assert.equal(applyOps({ ...tired, life: 90 }, GAME, [{ op: 'rest', life: 0.35, energy: 0.6 }]).sheet.life, 100)
  assert.equal(applyOps(sheet, cleanRulebook({ ...GAME, bindings: {} }), [{ op: 'rest', life: 0.35, energy: 0.6 }]).ops.length, 0, 'a card with a night of the rules’ own is left to it')
})

const RAW = {
  level: 'on', archetype: 'tavern', cast: [{ name: '大夫', role: '坐堂' }, { name: '护院', role: '守门' }, { name: '账房', role: '算账' }],
  events: [{ id: 'row', title: '闹事', when: { day: 1 }, options: [{ label: '摆酒', win: [{ id: 'fame', size: 'small' }] }, { label: '我来', risk: 'gamble', fight: [{ name: '醉汉' }], win: [{ id: 'fame', size: 'large' }], lose: [{ id: 'damage', size: 'small' }] }] }],
}

test('the house: who is up to it may come, at a cost; one who fell rests; the night says who looked after it', () => {
  const book = resolveSimBook(RAW, null, {}, { gameBook: GAME })
  const sim = Object.assign(simStateOf(book, null, {}, { seedBase: 'b' }), { pending: { id: 'row', day: 1 } })
  assert.deepEqual(escorts(sim, book).map(one => one.name), ['大夫', '护院'], 'the clerk is nobody the rules know how to fight with')
  assert.equal(crewMore({ staff: { 大夫: { level: 7, star: 3, rank: 2 } } }, book, '大夫') >= 3, true)
  const op = { op: 'bout', kind: 'event', eventId: 'row', option: 1, crew: ['大夫', '护院'] }
  assert.notEqual(boutSpot(op), boutSpot({ ...op, crew: [] }), 'another company is another fight')
  assert.equal(crewOfBout(sim, book, { ...op, crew: ['账房'] }), null)
  const { sim: after, events } = applySimOps(sim, book, [op], { seedBase: 'b', battle: { over: 'won', foes: '醉汉', rounds: 3, crew: [{ name: '大夫' }, { name: '护院', fell: true }] } })
  assert.deepEqual(events[0].fought.crew, ['大夫', '护院'])
  assert.equal(after.cast.大夫.energy, sim.cast.大夫.energy - 1)
  assert.ok(after.cast.大夫.bond > sim.cast.大夫.bond)
  assert.ok(after.cast.护院.rest >= 1)
  const night = applySimOps(sim, book, [{ op: 'open_day' }], { seedBase: 'b' })
  assert.equal(night.sim.lastReport.night.by, '大夫')
  assert.deepEqual(night.gameOps.map(one => one.op), ['rest'])
  const plain = applySimOps(sim, resolveSimBook(RAW, null, {}, { gameBook: cleanRulebook({ ...GAME, bindings: {} }) }), [{ op: 'open_day' }], { seedBase: 'b' })
  assert.deepEqual(plain.gameOps, [])
})

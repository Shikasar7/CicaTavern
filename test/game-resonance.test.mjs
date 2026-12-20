import { test } from 'node:test'
import assert from 'node:assert/strict'
import { autoCommands, foesOf, replay, roundRefusal, startBattle, step } from '../web/shared/game/battle.js'
import { applyOps, cleanOps, cleanRulebook, keptSheet, memberOf, opWrites, sheetOf } from '../web/shared/game/sheet.js'
import { cleanFight, encounterSetup, fightResult } from '../web/shared/game/encounter.js'
import { albumOf, canResonate, resonanceFor, resonanceOn } from '../web/shared/game/resonance.js'

const basic = { kind: 'attack', target: 'foe-0' }
const guard = { kind: 'guard' }
const animal = { kind: 'resonance', who: 'ally-0' }
const charge = { ...animal, target: 'foe-0' }
const combo = [basic, animal]
const stats = { body: 0, mind: 0, grace: 20 }
const fighter = { life: 100, maxLife: 100, energy: 50, maxEnergy: 50, modifiers: stats, skills: [] }
const foe = { name: '靶', tier: 'boss' }
const setup = (...pairs) => ({
  seed: 'joint', difficulty: 'normal', foes: [foe],
  player: { ...fighter, skills: [{ name: '双击', kind: 'flurry' }, { name: '横扫', kind: 'sweep' }], things: [] },
  allies: pairs.map((effect, i) => ({ ...fighter, name: effect + i })),
  resonance: { version: 1, pairs: Object.fromEntries(pairs.map((effect, i) => ['ally-' + i, {
    effect, name: effect, partner: '主角', power: effect === 'dive' ? 1.25 : 0.75, exposed: 1.75, heal: 0.12, absorb: 0.2,
  }])) },
})
const hits = events => events.filter(e => e.type === 'hit' && e.by === 'ally-0')

test('armour takes the first direct blow after ward, only once, no counter when lethal', () => {
  const s = startBattle(setup('armour'))
  s.units[0].taunt = 3
  s.units[0].ward = 1
  Object.assign(foesOf(s)[0], { pace: 3, damage: 0.6, seal: 1 })
  const { events } = step(s, combo)
  const absorbed = events.filter(e => e.type === 'absorb')
  assert.equal(absorbed.length, 1)
  assert.equal(absorbed[0].amount, 20)
  assert.ok(events.findIndex(e => e.type === 'warded') < events.indexOf(absorbed[0]))
  assert.equal(hits(events).length, 1)
  s.units[0].ward = 500
  assert.equal(step(s, combo).events.some(e => e.type === 'absorb'), false)
  s.units[0].ward = 0
  s.units[0].life = 1
  assert.equal(hits(step(s, combo).events).length, 0)
})

test('chase follows a whole single-target attack, using only prior exposure', () => {
  const s = startBattle(setup('chase'))
  const action = [{ ...basic, kind: 'skill', name: '双击' }, animal]
  assert.equal(roundRefusal(s, [guard, animal]), 'target')
  assert.equal(roundRefusal(s, [{ kind: 'skill', name: '横扫' }, animal]), 'target')
  const normal = hits(step(s, action).events)
  assert.equal(normal.length, 1)
  Object.assign(foesOf(s)[0], { open: 2, openBy: 0.2 })
  const enhanced = step(s, action)
  assert.equal(hits(enhanced.events).length, 1)
  assert.ok(hits(enhanced.events)[0].amount > normal[0].amount * 2)
  assert.ok(roundRefusal(enhanced.state, combo))
  delete foesOf(s)[0].open
  s.skills = [{ ...s.skills[0], adds: [{ id: 'expose', size: 'medium' }] }]
  assert.doesNotMatch(step(s, action).state.resonanceReport, /抓住破绽/)
  foesOf(s)[0].life = 1
  assert.equal(hits(step(s, action).events).length, 0)
})

test('echo heals living members once at round end, never reviving or overhealing', () => {
  const s = startBattle(setup('echo', 'chase'))
  s.units[0].life = 50
  s.units[1].life = 96
  s.units[2].life = 0
  foesOf(s)[0].pace = 0
  const { state } = step(s, [{ ...basic, kind: 'skill', name: '双击' }, animal])
  assert.deepEqual(state.units.slice(0, 3).map(u => u.life), [62, 100, 0])
  assert.equal(step(s, [guard, animal]).state.units[0].life, 50)
  s.units[0].stun = 1
  assert.equal(step(s, combo).state.units[0].life, 50)
})

test('dive uses the eagle’s speed, only interrupts a charge still pending, never retargets', () => {
  const s = startBattle({ ...setup('dive'), foes: [foe, { ...foe, name: '乙' }] })
  const target = foesOf(s)[0]
  target.charging = true
  const interrupt = step(s, [guard, charge])
  assert.equal(hits(interrupt.events).length, 1)
  assert.match(interrupt.state.resonanceReport, /打断了蓄力/)
  s.units[1].modifiers = { ...stats, grace: -30 }
  target.seal = 1
  assert.doesNotMatch(step(s, [guard, charge]).state.resonanceReport, /打断了蓄力/)
  target.life = 1
  assert.equal(hits(step(s, [basic, charge]).events).length, 0)
})

test('once per team, never automatic, deterministic after serialization, older fights stay independent', () => {
  const su = setup('armour', 'echo')
  const s = startBattle(su)
  assert.equal(roundRefusal(s, [...combo, { ...animal, who: 'ally-1' }]), 'resonance')
  assert.ok(!autoCommands(s).some(c => c.kind === 'resonance'))
  const commands = [...combo, { ...basic, who: 'ally-1' }]
  const first = step(s, commands)
  assert.deepEqual(first.state, replay(JSON.parse(JSON.stringify(su)), [commands]))
  assert.equal(s.resonanceReport, undefined)
  assert.ok(roundRefusal(first.state, [basic, { ...guard, who: 'ally-0' }, { ...animal, who: 'ally-1' }]))
  assert.ok(roundRefusal({ ...s, pin: { depth: 1 } }, commands))
  assert.ok(roundRefusal({ ...s, hold: { wait: 'round' } }, commands))
  delete su.resonance
  assert.ok(roundRefusal(startBattle(su), commands))
})

test('rider needs the exact contract, eligibility, practice and presence. Album persists on release, learning does not', () => {
  const book = cleanRulebook({
    resonanceEnabled: true,
    level: 'full', growth: { level: 'rich', raise: true }, companions: { 鹰: { skills: { 啄: 'strike' } } },
    forms: { 鹰: [{ name: '鹰' }, { name: '苍鹰', at: { level: 2 } }] },
    resonances: { 鹰: { effect: 'dive', name: '俯冲', partner: '骑士', path: '契约.骑士', lesson: [{ prompt: '试飞', choices: ['催促', '等候'], answer: 1 }] } },
  })
  const pet = { ...memberOf(book, '鹰', 9), form: '苍鹰', bond: 8 }
  const old = { 契约: { 骑士: { 现状: '在营地' } } }
  const base = { ...sheetOf(book, null, {}), party: [pet] }
  const here = sheetOf(book, base, old)
  const learn = { op: 'resonance', name: '鹰', answers: [1] }
  const yes = { op: 'partner', name: '鹰' }
  const train = sheet => applyOps(sheet, book, cleanOps([yes, learn]))
  const fight = sheet => encounterSetup(sheet, book, { foes: [{ ...foe, count: 1 }] }, 'chat', 'turn')
  assert.equal(train(sheetOf(book, base, { 契约: { 路人: { 现状: '骑士' } } })).ops.length, 0)
  assert.equal(train({ ...here, party: [{ ...pet, bond: 2 }] }).ops.length, 1)
  assert.equal(train({ ...here, party: [{ ...pet, form: '鹰' }] }).ops.length, 1)
  assert.equal(applyOps(here, book, [yes, { ...learn, answers: [0] }]).ops.length, 1)
  const done = train(here)
  assert.equal(done.ops.length, 2)
  assert.deepEqual(opWrites(book, old, here, done.sheet, done.ops), [{ op: 'add', path: '/契约/骑士/同行', value: '是' }])
  assert.deepEqual(done.sheet.resonanceAlbum, ['俯冲'])
  const saved = keptSheet(done.sheet)
  const from = 同行 => sheetOf(book, saved, { 契约: { 骑士: { 同行 } } })
  assert.equal('resonance' in fight(from('否')), false)
  const start = fight(from('是'))
  assert.equal(start.allies.length, 1)
  assert.equal(start.resonance.pairs['ally-0'].effect, 'dive')
  const actions = [[basic, charge]]
  let s = replay(start, actions)
  while (!s.over) {
    const commands = autoCommands(s)
    actions.push(commands)
    s = step(s, commands).state
  }
  assert.equal(fightResult(start, cleanFight({ over: s.over, actions })).battle.resonance, s.resonanceReport)
  const gone = applyOps(from('是'), book, [{ op: 'party', name: '鹰', act: 'leave' }]).sheet
  assert.deepEqual(gone.resonanceAlbum, ['俯冲'])
  assert.equal('resonance' in fight({ ...gone, party: [pet] }), false)
})

test('resonance is per card, opt-in and never added to ordinary combat or an ineligible party', () => {
  const card = {
    level: 'full', growth: { level: 'rich', raise: true }, companions: { 狼: {} },
    forms: { 狼: [{ name: '狼' }, { name: '白狼', at: { level: 2 } }] },
    resonances: { 狼: { effect: 'echo', name: '长歌', lesson: [{ prompt: '听', choices: ['甲', '乙'], answer: 0 }] } },
  }
  const original = cleanRulebook(card)
  assert.ok(canResonate(original))
  assert.equal(resonanceOn(original), false)
  const on = cleanRulebook({ ...original, resonanceEnabled: true })
  const pet = { ...memberOf(on, '狼', 9), form: '白狼', bond: 8 }
  const base = { ...sheetOf(on, null, {}), party: [pet] }
  const learn = { op: 'resonance', name: '狼', answers: [0] }
  const trained = keptSheet(applyOps(base, on, [learn]).sheet)
  const fight = (book, sheet) => encounterSetup(sheet, book, { foes: [{ ...foe, count: 1 }] }, 'chat', 'turn')
  assert.equal(fight(on, trained).resonance.pairs['ally-0'].effect, 'echo')
  const off = cleanRulebook({ ...on, resonanceEnabled: false })
  const noPet = cleanRulebook({ ...on, companions: {} })
  assert.equal(canResonate(noPet), false)
  for (const book of [original, off, noPet, cleanRulebook({ ...on, growth: { level: 'rich' } }),
    cleanRulebook({ ...on, resonanceEnabled: 'true' }), cleanRulebook({ ...on, resonances: {} })]) {
    assert.equal(resonanceFor(book, '狼'), undefined)
    assert.equal(applyOps(base, book, [learn]).ops.length, 0)
    assert.deepEqual(albumOf(trained, book), [])
    const setup = fight(book, trained)
    assert.equal('resonance' in setup, false)
    assert.ok(roundRefusal(startBattle(setup), combo))
  }
  const restored = cleanRulebook({ ...off, resonanceEnabled: true })
  const saved = sheetOf(restored, keptSheet(sheetOf(off, trained, {})), {})
  assert.equal(albumOf(saved, restored)[0].name, '长歌')
  assert.equal(fight(restored, saved).resonance.pairs['ally-0'].effect, 'echo')
  assert.equal('resonance' in fight(on, { ...trained, party: [] }), false)
  assert.equal(resonanceOn(original), false)
})

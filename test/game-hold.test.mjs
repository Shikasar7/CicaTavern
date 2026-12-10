// 擒技、缠斗、QTE 和持续处境 (plans/29): the state machine, the difficulty, and what a fight leaves on the sheet.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { aliveFoes, autoCommands, cleanHolds, cleanSkillHold, fieldFoes, holdWords, qteOf, refusal, replay, simulate, skillPreview, startBattle, step } from '../web/shared/game/battle.js'
import { cleanFight, fightResult } from '../web/shared/game/encounter.js'
import { applyOps, cleanRulebook, doomReached, marksWrites, opWrites, settleReply, sheetOf, startSheet } from '../web/shared/game/sheet.js'
import { DOOM, branded, plightAdded, plightByFoe, plightEased, plightRead } from '../web/shared/game/plight.js'
import { replyMarks } from '../web/shared/game/marks.js'
import { settledSheet } from '../server/game.mjs'
import { readFileSync } from 'node:fs'

const HOLD = { name: '销魂引', kind: 'charm', stages: ['一', '二', '三'] }
const setupFor = ({ tier = 'elite', gap = 0, holds = [HOLD], mod = 0, skills = [{ name: '强击', kind: 'strike' }], seed = 'hold', plight = null, brands = null, plain = false, bonus = null } = {}) => ({
  seed,
  difficulty: 'normal',
  foes: fieldFoes([{ name: '合欢宗弟子', count: 1, tier, gap, holds, from: '合欢宗弟子' }]),
  ...(plain ? { plain: true } : {}),
  player: { life: 100, maxLife: 100, energy: 30, maxEnergy: 30, modifiers: { body: mod, grace: mod, mind: mod }, charm: mod, skills, things: [], ...(plight ? { plight } : {}), ...(brands ? { brands } : {}), ...(bonus ? { bonus } : {}) },
})

/** Attack until a foe's hold lands, or the fight is over. → { state, actions } */
function untilHeld(setup) {
  let state = startBattle(setup)
  const actions = []
  for (let i = 0; i < 60 && !state.hold && !state.over; i++) {
    actions.push({ kind: 'attack', target: 'foe-0' })
    state = step(state, actions.at(-1)).state
  }
  return { state, actions }
}

/** A seed on which the foe's hold lands before the fight is over. */
function heldSetup(options = {}) {
  for (let i = 0; i < 200; i++) {
    const setup = setupFor({ ...options, seed: `hold:${i}` })
    const found = untilHeld(setup)
    if (found.state.hold) return { setup, ...found }
  }
  throw new Error('no seed')
}

test('擒技 as kept: a kind, its QTE by default, as many as a tier has room for', () => {
  assert.deepEqual(cleanHolds([{ name: '销魂引', kind: 'charm' }], 'elite'), [{ name: '销魂引', kind: 'charm', qte: 'heart' }])
  assert.deepEqual(cleanHolds([{ kind: 'seal' }], 'boss'), [{ name: '封穴', kind: 'seal', qte: 'points' }], 'no name: the kind\'s')
  assert.deepEqual(cleanHolds([{ name: 'a', kind: '??', qte: 'focus' }], 'boss')[0], { name: 'a', kind: 'pin', qte: 'focus' })
  assert.equal(cleanHolds([HOLD, { name: 'b' }], 'elite').length, 1)
  assert.equal(cleanHolds([HOLD, { name: 'b' }], 'boss').length, 2)
  assert.equal(cleanHolds([HOLD], 'minion').length, 0)
  assert.deepEqual(cleanSkillHold({ kind: 'drain' }), { kind: 'drain', qte: 'focus' })
  assert.equal(holdWords('charm', true).after, '心神不宁')
  assert.equal(holdWords('charm').brand, '媚印')
})

test('a 擒技 that lands takes no life of its own: the fight waits on a QTE, and nothing else is allowed', () => {
  const { state } = heldSetup()
  assert.equal(state.hold.depth, 1)
  assert.equal(state.hold.to, 'player')
  assert.equal(refusal(state, { kind: 'attack', target: 'foe-0' }), 'hold')
  assert.equal(refusal(state, { kind: 'qte', ok: true }), null)
  const qte = qteOf(state)
  assert.equal(qte.type, 'heart')
  assert.equal(qte.side, 'held')
  assert.equal(qte.depth, 1)
  assert.deepEqual(autoCommands(state), { kind: 'qte', auto: true })
  // Without a 缠斗 there is no QTE to play.
  assert.equal(refusal(startBattle(setupFor()), { kind: 'qte', ok: true }), 'unknown')
})

test('a QTE won breaks free; a perfect one strikes back and leaves the foe open. No round goes by for it', () => {
  const { state } = heldSetup()
  const free = step(state, { kind: 'qte', ok: true })
  assert.equal(free.state.hold, null)
  assert.equal(free.state.round, state.round)
  assert.ok(free.events.some(event => event.type === 'free'))
  assert.equal(free.state.holds[0].end, 'escape')
  const back = step(state, { kind: 'qte', ok: true, perfect: true })
  const foe = back.state.units.find(unit => unit.id === 'foe-0')
  assert.ok(foe.life < state.units.find(unit => unit.id === 'foe-0').life)
  assert.ok(foe.open > 0)
})

test('each QTE lost goes a 层 deeper and costs more; the third lost is 沦陷, the fight lost', () => {
  const { state } = heldSetup()
  const two = step(state, { kind: 'qte', ok: false }).state
  assert.equal(two.hold.depth, 2)
  assert.ok(qteOf(two).level > qteOf(state).level, 'deeper is harder')
  const three = step(two, { kind: 'qte', ok: false }).state
  assert.equal(three.hold.depth, 3)
  assert.ok(three.units[0].life < two.units[0].life)
  assert.ok(three.units[0].life > 0, 'never the last of it')
  const fall = step(three, { kind: 'qte', ok: false })
  assert.equal(fall.state.over, 'lost')
  assert.equal(fall.state.fell.name, '销魂引')
  assert.ok(fall.events.some(event => event.type === 'fall'))
  assert.equal(fall.state.holds[0].end, 'fall')
})

test('what was played replays the same, and the server keeps the QTE outcomes', () => {
  const { setup, actions, state } = heldSetup()
  const played = [...actions, { kind: 'qte', ok: false }, { kind: 'qte', ok: false, give: true }, { kind: 'qte', auto: true }]
  let now = state
  for (const action of played.slice(actions.length)) if (!now.over) now = step(now, action).state
  const cleaned = cleanFight({ over: now.over ?? 'lost', attempt: 0, actions: played.map(action => ({ ...action, junk: 1 })) })
  assert.deepEqual(cleaned.actions.slice(-3), [{ kind: 'qte' }, { kind: 'qte', give: true }, { kind: 'qte', auto: true }])
  assert.deepEqual(replay(setup, played.slice(0, played.length)), now)
})

test('giving in is a QTE lost, and counted', () => {
  const { state } = heldSetup()
  const gave = step(state, { kind: 'qte', ok: true, give: true })
  assert.equal(gave.state.hold.depth, 2, 'ok does not count when one gives in')
  assert.equal(gave.state.gave, 1)
})

test('difficulty: harder for a foe above the player and a stronger tier, easier for the attribute and 定力, harder for a 处境 it left', () => {
  const level = options => qteOf(heldSetup(options).state).level
  const plain = level({})
  assert.ok(level({ gap: 1 }) > plain)
  assert.ok(level({ tier: 'boss' }) > plain)
  assert.ok(level({ mod: 3 }) < plain)
  assert.ok(level({ bonus: { steady: 0.1 } }) < plain)
  assert.ok(level({ plight: { 合欢宗弟子: 2 } }) > plain)
  assert.equal(qteOf(heldSetup({ mod: 20 }).state).level, 0.05, 'never nothing')
  const qte = qteOf(heldSetup().state)
  assert.equal(qte.chance, Math.round((1 - qte.level) * 100))
})

test('a 处境 the foe left and its 印记 make its 擒技 land more often', () => {
  // The share of tries that land, over many fights: a QTE won each time, to try again.
  const lands = options => {
    let hit = 0
    let tried = 0
    for (let i = 0; i < 200; i++) {
      let state = startBattle(setupFor({ ...options, seed: `odds:${i}` }))
      for (let n = 0; n < 40 && !state.over; n++) {
        const { state: next, events } = step(state, state.hold ? { kind: 'qte', ok: true } : { kind: 'guard' })
        hit += events.filter(event => event.type === 'hold' && event.depth === 1).length
        tried += events.filter(event => event.type === 'hold' && event.depth === 1).length + events.filter(event => event.type === 'holdMiss').length
        state = next
      }
    }
    return hit / tried
  }
  assert.ok(lands({ plight: { 合欢宗弟子: 3 }, brands: { charm: 3 } }) > lands({}))
})

test('自动 plays the QTE on the fight\'s dice: the same fight, the same outcome', () => {
  const { state } = heldSetup()
  const once = step(state, { kind: 'qte', auto: true })
  assert.deepEqual(step(state, { kind: 'qte', auto: true }), once)
  const setup = setupFor()
  const odds = simulate(setup, 120)
  assert.ok(odds.chance > 40 && odds.chance < 100, JSON.stringify(odds))
})

test('the player\'s 擒技: a QTE won goes deeper, the third won 降服s the foe; one lost and it breaks free', () => {
  const skills = [{ name: '擒拿手', kind: 'hold', hold: { kind: 'pin', qte: 'struggle' } }]
  let found = null
  for (let i = 0; i < 100 && !found; i++) {
    const setup = setupFor({ tier: 'normal', holds: [], skills, seed: `mine:${i}` })
    const first = step(startBattle(setup), { kind: 'skill', name: '擒拿手', target: 'foe-0' }).state
    if (first.hold) found = first
  }
  assert.equal(found.hold.to, 'foe-0')
  assert.equal(qteOf(found).side, 'holding')
  const broke = step(found, { kind: 'qte', ok: false }).state
  assert.equal(broke.hold, null)
  assert.equal(broke.holds[0].end, 'broke')
  let held = found
  for (let i = 0; i < 3; i++) held = step(held, { kind: 'qte', ok: true }).state
  assert.equal(held.over, 'won')
  assert.equal(held.holds[0].end, 'subdue')
  assert.ok(held.units[1].subdued)
  assert.ok(skillPreview(startBattle(setupFor({ tier: 'normal', holds: [], skills })), skills[0], { target: 'foe-0' }).hold > 0)
})

test('a fight lost to 沦陷: the story hears of it, the sheet keeps a 处境 and a 印记', () => {
  const { setup, actions } = heldSetup()
  const fight = { over: 'lost', attempt: 0, actions: [...actions, { kind: 'qte', ok: false }, { kind: 'qte', ok: false, give: true }, { kind: 'qte', ok: false }] }
  const { battle, op } = fightResult(setup, fight)
  assert.equal(battle.holds[0].end, 'fall')
  assert.equal(battle.holds[0].say, '三')
  assert.equal(battle.fell.after, '媚毒')
  assert.equal(battle.brand, '媚印')
  assert.equal(battle.gave, 1)
  assert.deepEqual(op.fell, { by: '合欢宗弟子', kind: 'charm', name: '媚毒', stat: 'mind' })
  assert.deepEqual(op.brand, { name: '媚印', kind: 'charm', by: '合欢宗弟子' })
  const book = cleanRulebook({ level: 'full', foes: { 合欢宗弟子: { looks: '', moves: [], holds: [HOLD] } } })
  const sheet = startSheet(book)
  const after = applyOps(sheet, book, [op]).sheet
  const plight = after.conditions.find(item => item.name === '媚毒')
  assert.deepEqual([plight.stacks, plight.stat, plight.by, plight.size], [1, 'mind', '合欢宗弟子', 'light'])
  assert.ok(!after.conditions.some(item => item.name === '重伤'), 'the 处境 in place of 重伤')
  assert.deepEqual(after.brands, [{ name: '媚印', kind: 'charm', layers: 1, falls: 1, by: ['合欢宗弟子'] }])
  // Again: one 层 deeper, lasting longer.
  const again = applyOps(after, book, [op]).sheet
  assert.equal(again.conditions.find(item => item.name === '媚毒').stacks, 2)
  assert.equal(again.conditions.find(item => item.name === '媚毒').days, 10)
  assert.deepEqual(plightByFoe(again), { 合欢宗弟子: 2 })
})

test('plain: the words without adult content', () => {
  const { setup, actions } = heldSetup({ plain: true })
  const { battle, op } = fightResult(setup, { over: 'lost', attempt: 0, actions: [...actions, ...Array(3).fill({ kind: 'qte', ok: false })] })
  assert.equal(battle.plain, true)
  assert.equal(op.fell.name, '心神不宁')
  assert.equal(op.brand.name, '心魔印')
})

test('处境: days wear it off, beating its foe takes a 层 off, a card\'s variable can change it', () => {
  const one = plightAdded([], { name: '媚毒', stat: 'mind', by: '合欢宗弟子', kind: 'charm' })
  const two = plightAdded(one, { name: '媚毒', stat: 'mind', by: '合欢宗弟子', kind: 'charm' })
  assert.equal(two[0].stacks, 2)
  assert.equal(plightEased(two, ['合欢宗弟子'])[0].stacks, 1)
  assert.deepEqual(plightEased(one, ['合欢宗弟子']), [])
  assert.deepEqual(plightEased(one, ['别人']), one)
  let sheet = { ...startSheet(cleanRulebook({ level: 'full' })), conditions: one }
  for (let day = 0; day < 3; day++) sheet = settleReply(sheet, [], { newDay: true })
  assert.deepEqual(sheet.conditions, [], 'three days for one 层')
  assert.deepEqual(plightRead(two, { 媚毒: 3, 封穴: 1 }).map(item => [item.name, item.stacks]), [['媚毒', 3], ['封穴', 1]])
  assert.deepEqual(plightRead(two, { 媚毒: 0 }), [])
  assert.deepEqual(plightRead([{ name: '重伤', stat: '', size: 'medium', days: 3 }], {}), [{ name: '重伤', stat: '', size: 'medium', days: 3 }], 'what is no 处境 is not the variable\'s')
})

test('处境 and 印记 bound to the card\'s variables: written when they change, read back', () => {
  const book = cleanRulebook({ level: 'full', bindings: { plight: '主角.处境', brands: '主角.印记', falls: '主角.沉沦' }, foes: { 合欢宗弟子: { holds: [HOLD] } } })
  const before = startSheet(book)
  const after = { ...before, conditions: plightAdded([], { name: '媚毒', stat: 'mind', by: '合欢宗弟子' }), brands: [{ name: '媚印', kind: 'charm', layers: 2, falls: 1, by: [] }] }
  assert.deepEqual(opWrites(book, {}, before, after, []), [{ op: 'replace', path: '主角.处境', value: { 媚毒: 1 } }, { op: 'replace', path: '主角.印记', value: { 媚印: 2 } }, { op: 'replace', path: '主角.沉沦', value: { 媚印: 1 } }])
  assert.deepEqual(opWrites(book, {}, after, after, []), [])
  const read = sheetOf(book, after, { 主角: { 处境: { 媚毒: 2 }, 印记: { 媚印: 1 }, 沉沦: { 媚印: 2 } } })
  assert.equal(read.conditions[0].stacks, 2)
  assert.deepEqual([read.brands[0].layers, read.brands[0].falls], [1, 2])
})

test('坏结局 only for one who gave in, again and again: losing alone never comes to it', () => {
  let brands = []
  for (let i = 0; i < 20; i++) brands = branded(brands, { name: '媚印', kind: 'charm', layers: 1 }).brands
  assert.equal(brands[0].layers, 20)
  assert.equal(brands[0].doom, undefined)
  let doom = null
  for (let i = 0; i < DOOM.falls && !doom; i++) ({ brands, doom } = branded(brands, { name: '媚印', falls: 1 }))
  assert.equal(doom?.name, '媚印')
  assert.equal(brands[0].doom, true)
  // Said to the model once, as the fight that brought it settles.
  const book = cleanRulebook({ level: 'full' })
  const sheet = { ...startSheet(book), brands: [{ name: '媚印', kind: 'charm', layers: DOOM.layers - 1, falls: DOOM.falls - 1, by: [] }] }
  const done = applyOps(sheet, book, [{ op: 'battle', over: 'lost', life: 1, energy: 0, used: {}, experience: 0, brand: { name: '媚印', kind: 'charm', by: 'x' }, gave: 1 }])
  assert.match(done.lines.join(''), /坏结局「媚印」的条件满足了/)
})

test('【印记|沉沦|名字】 and 【印记|淡去|名字】: only on a 印记 the player has', () => {
  assert.deepEqual(replyMarks('她靠了过去。【印记|沉沦|媚印】'), [{ kind: 'brand', act: 'fall', name: '媚印' }])
  assert.deepEqual(replyMarks('【印记|淡去|媚印】'), [{ kind: 'brand', act: 'ease', name: '媚印' }])
  const book = cleanRulebook({ level: 'full' })
  const sheet = { ...startSheet(book), brands: [{ name: '媚印', kind: 'charm', layers: 2, falls: 0, by: [] }] }
  const fallen = settleReply(sheet, [{ kind: 'brand', act: 'fall', name: '媚印' }, { kind: 'brand', act: 'fall', name: '别的' }])
  assert.deepEqual(fallen.brands.map(item => [item.name, item.layers, item.falls]), [['媚印', 2, 1]])
  assert.equal(settleReply(sheet, [{ kind: 'brand', act: 'ease', name: '媚印' }]).brands[0].layers, 1)
})

test('the rule book keeps a foe\'s 擒技, the player\'s, and adult content said to be off', () => {
  const book = cleanRulebook({ level: 'full', adult: false, skills: { 擒拿手: 'hold' }, skillHolds: { 擒拿手: { kind: 'seal' }, 别的: { kind: 'charm' } }, foes: { 狐卫: { holds: [{ name: '狐媚', kind: 'charm' }, { name: '缠尾', kind: 'bind' }, { name: '第三个' }] } } })
  assert.equal(book.adult, false)
  assert.deepEqual(book.skillHolds, { 擒拿手: { kind: 'seal', qte: 'points' } })
  assert.equal(book.foes.狐卫.holds.length, 2)
  assert.equal(cleanRulebook({ level: 'full' }).adult, undefined)
})

test('a 首领 with two 擒技 uses either', () => {
  const holds = [HOLD, { name: '采补', kind: 'drain' }]
  const used = new Set()
  for (let i = 0; i < 60 && used.size < 2; i++) {
    const found = untilHeld(setupFor({ tier: 'boss', holds, seed: `two:${i}` }))
    if (found.state.hold) used.add(found.state.hold.name)
  }
  assert.deepEqual([...used].sort(), ['采补', '销魂引'])
  const drained = heldSetup({ tier: 'boss', holds: [{ name: '采补', kind: 'drain' }] })
  assert.equal(qteOf(drained.state).type, 'focus')
})

test('处境 and 印记 bound to variables: what a reply settles (worn off, a story\'s 沉沦) stands, and is written back', () => {
  const book = cleanRulebook({ level: 'full', bindings: { plight: '主角.处境', brands: '主角.印记', falls: '主角.沉沦' } })
  const plight = { ...plightAdded([], { name: '媚毒', stat: 'mind', by: '狐妖', kind: 'charm' })[0], days: 1, turns: 1 }
  const game = { ...startSheet(book), conditions: [plight], brands: [{ name: '媚印', kind: 'charm', layers: DOOM.layers, falls: DOOM.falls - 1, by: ['狐妖'] }] }
  const state = { 主角: { 处境: { 媚毒: 1 }, 印记: { 媚印: DOOM.layers }, 沉沦: { 媚印: DOOM.falls - 1 } } }
  const parent = { id: 'a1', role: 'assistant', text: '开场', state, game }
  const user = { id: 'u1', role: 'user', parent: 'a1', gameOps: [] }
  const text = '她迎了上去。【印记|沉沦|媚印】'
  // The reply's update left the variables as they were: the 处境 wore off, the 沉沦 counts.
  const settled = settledSheet(book, [parent], user, text, state)
  assert.deepEqual(settled.conditions, [], 'worn off, not back as a fresh one')
  assert.deepEqual([settled.brands[0].falls, settled.brands[0].doom], [DOOM.falls, true])
  assert.deepEqual(marksWrites(book, state, settled), [{ op: 'replace', path: '主角.处境', value: {} }, { op: 'replace', path: '主角.沉沦', value: { 媚印: DOOM.falls } }])
  const written = { 主角: { 处境: {}, 印记: { 媚印: DOOM.layers }, 沉沦: { 媚印: DOOM.falls } } }
  assert.deepEqual(marksWrites(book, written, settled), [])
  // The 坏结局 it came to is told in the turn after, as a fight's is in its own; not again after that.
  const reply = { id: 'a2', role: 'assistant', parent: 'u1', text, state: written, game: settled }
  assert.match(doomReached(book, [parent, user, reply]), /坏结局「媚印」的条件满足了/)
  assert.equal(doomReached(book, [parent, user, reply, { id: 'u2', role: 'user', gameOps: [] }, { ...reply, id: 'a3' }]), '')
  // What the reply's own update did to them is the card's: a 解药 there ends the 处境.
  const cured = settledSheet(book, [parent], user, '他服下了解药。', { 主角: { ...state.主角, 处境: {}, 印记: { 媚印: 2 } } })
  assert.deepEqual(cured.conditions, [])
  assert.equal(cured.brands[0].layers, 2)
})

test('a foe of the bestiary keeps its kind on the field: what was left by another of its kind counts', () => {
  const setup = setupFor({ plight: { 合欢宗弟子: 2 } })
  setup.foes = fieldFoes([{ name: '合欢宗女弟子', count: 1, tier: 'elite', holds: [HOLD], from: '合欢宗弟子' }])
  assert.equal(setup.foes[0].from, '合欢宗弟子')
  const state = startBattle(setup)
  assert.equal(state.units.find(unit => unit.id === 'foe-0').kindName, '合欢宗弟子')
})

test('a 缠斗 is over when the other side is down: a foe 毒发 in the round it held does not drain itself back', () => {
  const setup = { ...setupFor({ holds: [{ name: '吸功', kind: 'drain' }] }), practice: true }
  setup.foes = fieldFoes([{ name: '采花贼', count: 1, tier: 'normal', holds: [{ name: '吸功', kind: 'drain' }], from: '采花贼' }, { name: '喽啰', count: 1, tier: 'minion' }])
  const state = startBattle(setup)
  Object.assign(state.units.find(unit => unit.id === 'foe-0'), { poison: 2, poisonBy: 100, life: 3 })
  const after = step(state, { kind: 'guard' }).state
  assert.equal(after.units.find(unit => unit.id === 'foe-0').life, 0)
  assert.equal(after.hold, null)
  assert.equal(after.holds[0].end, 'down')
  assert.deepEqual(aliveFoes(after).map(foe => foe.id), ['foe-1'])
  // The player's own: a 层's blow that takes the foe down ends it there.
  const skills = [{ name: '擒拿手', kind: 'hold', hold: { kind: 'pin', qte: 'struggle' } }]
  let found = null
  for (let i = 0; i < 100 && !found; i++) {
    const first = step(startBattle(setupFor({ tier: 'normal', holds: [], skills, seed: `mine:${i}` })), { kind: 'skill', name: '擒拿手', target: 'foe-0' }).state
    if (first.hold) found = first
  }
  found.units.find(unit => unit.id === 'foe-0').life = 1
  const downed = step(found, { kind: 'qte', ok: true }).state
  assert.equal(downed.hold, null)
  assert.equal(downed.holds[0].end, 'down')
  assert.equal(downed.over, 'won')
})

test('a foe rests 2 whole rounds after a 擒技 before it tries again', () => {
  let least = Infinity
  for (let k = 0; k < 60; k++) {
    let state = startBattle({ ...setupFor({ tier: 'boss', seed: `rest:${k}`, holds: [{ name: 'x', kind: 'pin' }] }), player: { ...setupFor().player, life: 5000, maxLife: 5000 } })
    let last = null
    for (let i = 0; i < 120 && !state.over; i++) {
      const round = state.round
      const { state: next, events } = step(state, state.hold ? { kind: 'qte', ok: true } : { kind: 'guard' })
      state = next
      if (events.some(event => (event.type === 'hold' && event.depth === 1) || event.type === 'holdMiss')) {
        if (last !== null) least = Math.min(least, round - last)
        last = round
      }
    }
  }
  assert.equal(least, 3, 'tried at round r, rested r+1 and r+2')
})

test('不屈 from a later form leaves them standing, never on more life than they had', () => {
  let seen = 0
  for (let k = 0; k < 80 && seen < 3; k++) {
    const setup = setupFor({ holds: [], seed: `stand:${k}`, bonus: { stand: 0.35 } })
    setup.player.life = 5
    const { events } = step(startBattle(setup), { kind: 'attack', target: 'foe-0' })
    const at = events.findIndex(event => event.type === 'stand')
    if (at < 0) continue
    seen++
    const struck = events.slice(0, at).reverse().find(event => event.type === 'struck')
    assert.ok(struck.life >= 1 && struck.life <= 5, JSON.stringify(struck))
  }
  assert.ok(seen > 0)
})

test('自动 turned off while a 缠斗 waits for it: the QTE is the player\'s', () => {
  const source = readFileSync(new URL('../web/game-battle.js', import.meta.url), 'utf8')
  const setAuto = source.slice(source.indexOf('function setAuto('), source.indexOf('function drawFoes('))
  // A 压制's QTE too (plans/38): whatever QTE waits is the player's.
  assert.match(setAuto, /!on && !busy && !state\.over && qteOf\(state\)\) runHold\(\)/)
})

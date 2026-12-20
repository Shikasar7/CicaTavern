import test from 'node:test'
import assert from 'node:assert/strict'
import { cleanRulebook, sheetOf, applyOps, MAX_SKILLS, formWrites } from '../web/shared/game/sheet.js'
import { encounterSetup, fightResult } from '../web/shared/game/encounter.js'
import { startBattle, autoCommands, step, tameTry } from '../web/shared/game/battle.js'

const base = {
  level: 'full', tame: true, growth: { level: 'standard', raise: true },
  bindings: { party: '队伍' },
  items: { 徽章: { type: 'tame', size: 'large' } }, start: { things: [{ name: '徽章', count: 1 }] },
  foes: { 守将: { tameBoss: true, syncParty: false, moves: ['拔刀'] }, 岩狼: { tameBoss: 'true', moves: ['撕咬'] } },
}
const book = cleanRulebook(base)
const sheet = sheetOf(book, null, {})
function encounter(name, extra = {}, own = sheet, rules = book) {
  return encounterSetup(own, rules, { foes: [{ name, count: 1, tier: 'boss' }], ...extra }, 'test', 'round')
}

test('Only explicitly enabled bosses in a real battle may be tamed', () => {
  const setup = encounter('守将')
  assert.equal(setup.foes[0].tier, 'boss')
  assert.equal(tameTry(setup, setup.foes[0]).dc, 17)
  for (const blocked of [
    encounter('岩狼'), encounter('守将', { spar: true }),
    encounter('守将', {}, sheet, { ...book, tame: false }),
    encounter('守将', {}, { ...sheet, box: [{ name: '守将' }] }),
    encounter('守将', {}, { ...sheet, party: Array(8).fill({ name: '狼', bench: true }), box: Array(40).fill({ name: '熊' }) }),
  ]) assert.equal(tameTry(blocked, blocked.foes[0], { lure: '徽章' }), null)
})

test('An eligible boss uses the normal replay, item and party settlement', () => {
  const setup = encounter('守将', { opening: { first: true, life: 0.01 } })
  let state = startBattle(setup)
  const actions = []
  while (!state.over && actions.length < 50) {
    const cmd = autoCommands(state)
    actions.push(cmd)
    state = step(state, cmd).state
  }
  assert.equal(state.over, 'won')
  const { op, battle } = fightResult(setup, { actions, over: 'won', tame: '守将', lure: '徽章' })
  assert.ok(battle.tame.ok)
  assert.equal(op.tamed, '守将')
  const next = applyOps(sheet, book, [op]).sheet
  assert.deepEqual(next.party[0].skills, ['拔刀'])
  assert.equal(next.things.length, 0)
  const vars = { 队伍: { 原成员: { 状态: '出战' } } }
  assert.deepEqual(formWrites(book, vars, sheet, next), [])
  assert.equal(formWrites(book, vars, sheet, { ...next, party: [{ ...next.party[0], name: '岩狼' }] }).length, 1)
})

test('The last of 384 skills retains its attack, effects, type, force and picture on reload', () => {
  assert.equal(MAX_SKILLS, 384)
  const all = entry => Object.fromEntries(Array.from({ length: MAX_SKILLS }, (_, i) => ['招'+i,entry]))
  const raw = { level: 'full', types: { 水: ['火'], 火: ['水'] }, skills: all('strike'), skillTypes: all('水'), skillAs: all('真劲'), skillTune: all({ cost: 3 }), skillAdds: all([{ id: 'expose', size: 'small' }]), skillPictures: all('cast.webp') }
  const restored = cleanRulebook(JSON.parse(JSON.stringify(cleanRulebook(raw))))
  for (const key of ['skills','skillTypes','skillAs','skillTune','skillAdds','skillPictures']) {
    assert.equal(Object.keys(restored[key]).length, MAX_SKILLS)
    assert.deepEqual(restored[key].招383, raw[key].招383)
  }
  const owner = sheetOf(restored, null, {})
  const setup = encounter('岩狼', {}, { ...owner, skills: ['招383'] }, restored)
  assert.equal(setup.player.skills[0].kind, 'strike')
  assert.equal(setup.player.skills[0].type, '水')
})

// 群像 (plans/30): a story with more than one hero. Each keeps a sheet of their own; the player plays one at a time and
// switches; met up, one travels in the party with their own sheet; the card's variables move with a switch.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { applyOps, cleanOps, cleanRulebook, keptSheet, opWrites, settleReply, sheetOf } from '../web/shared/game/sheet.js'
import { heroesTold, rosterOf, selfRoot, storyKeys, swapWrites, withWrites } from '../web/shared/game/heroes.js'
import { encounterSetup, fightResult, playedOut } from '../web/shared/game/encounter.js'
import { replyMarks, withoutGameMarks } from '../web/shared/game/marks.js'
import { fitsField } from '../web/shared/game/bindings.js'
import { frameSheet } from '../web/shared/game/sheet-view.js'
import { gamePrompt, heroMarkWrites } from '../server/game.mjs'

const RAW = {
  level: 'full',
  start: { skills: ['破风剑'], things: [{ name: '金创药', count: 2 }] },
  items: { 金创药: { type: 'heal', size: 'small' } },
  skills: { 破风剑: 'strike' },
  bindings: { life: '主角.生命', energy: '主角.内力', money: '主角.银两', things: '主角.背包', quests: '任务', heroes: '群像.成员', hero: '群像.当前' },
  heroFields: { 所在: '世界.当前地点' },
}
const BOOK = cleanRulebook(RAW)
const STATE = {
  世界: { 当前地点: '烟雨城' },
  主角: { 生命: 90, 内力: 30, 银两: 10, 背包: { 旧剑: { 数量: 1 }, 金创药: { 数量: 2 } } },
  任务: { 寻剑: { 状态: '进行中' } },
  群像: {
    名单: ['林青', '苏晚', '顾长安'],
    当前: '林青',
    汇合: [],
    成员: {
      苏晚: { 生命: 70, 内力: 20, 银两: 5, 背包: { 玉笛: { 数量: 1 } }, 所在: '云渡集' },
      顾长安: { 生命: 100, 内力: 30, 银两: 0, 背包: {}, 所在: '镇天司' },
    },
  },
}
const SINGLE = { ...STATE, 群像: { 名单: [], 当前: '', 汇合: [], 成员: {} } }

test('群像: a card without the two bindings, or with nobody played, is as it was', () => {
  const plain = cleanRulebook({ ...RAW, bindings: { ...RAW.bindings, heroes: undefined, hero: undefined }, heroFields: undefined })
  const before = sheetOf(plain, null, STATE)
  const single = sheetOf(BOOK, null, SINGLE)
  assert.equal(single.hero, undefined)
  assert.equal(single.heroes, undefined)
  assert.deepEqual(keptSheet(single), keptSheet(before))
  const ops = [{ op: 'use', name: '金创药' }]
  assert.deepEqual(opWrites(BOOK, SINGLE, single, applyOps(single, BOOK, ops).sheet, ops), opWrites(plain, STATE, before, applyOps(before, plain, ops).sheet, ops))
  // And a switch to anyone is nothing.
  assert.equal(applyOps(single, BOOK, [{ op: 'hero', name: '苏晚' }]).dropped.length, 1)
  assert.equal(BOOK.heroFields.所在, '世界.当前地点')
  assert.equal(cleanRulebook({}).heroFields, undefined)
})

test('群像: the bindings say whose subtree the one played has, and what is the story\'s', () => {
  assert.equal(selfRoot(BOOK), '主角')
  assert.ok(storyKeys(BOOK).includes('quests'), '任务 is outside 主角: everybody\'s')
  assert.ok(!storyKeys(BOOK).includes('things'))
  assert.equal(fitsField('hero', 'words'), true)
  assert.equal(fitsField('hero', 'number'), false)
  assert.equal(fitsField('heroes', 'list'), true)
})

test('群像: each of those the card names has a sheet, a name of the player\'s own too, with their own row read', () => {
  const sheet = sheetOf(BOOK, null, STATE)
  assert.equal(sheet.hero, '林青')
  assert.deepEqual(rosterOf(sheet), ['林青', '苏晚', '顾长安'])
  assert.equal(sheet.life, 90)
  assert.equal(sheet.heroes.苏晚.life, 70)
  assert.equal(sheet.heroes.苏晚.money, 5)
  assert.deepEqual(sheet.heroes.苏晚.things.map(thing => thing.name), ['玉笛'])
  assert.deepEqual(sheet.heroes.苏晚.skills, ['破风剑'], 'the card\'s opening for one it knows nothing of')
  assert.equal(sheet.heroes.苏晚.quests, undefined, 'quests are the story\'s')
  // One the card no longer names (and not in the party) is gone; a new one comes.
  const renamed = { ...STATE, 群像: { ...STATE.群像, 成员: { 苏晚: STATE.群像.成员.苏晚, 白缨: { 生命: 60 } } } }
  const now = sheetOf(BOOK, keptSheet(sheet), renamed)
  assert.deepEqual(Object.keys(now.heroes), ['苏晚', '白缨'])
  assert.equal(now.heroes.白缨.life, 60)
})

test('群像: a switch brings the other\'s sheet and puts the one played aside; the variables move with it', () => {
  const sheet = sheetOf(BOOK, null, STATE)
  const done = applyOps(sheet, BOOK, cleanOps([{ op: 'hero', name: '苏晚' }]))
  const after = done.sheet
  assert.equal(after.hero, '苏晚')
  assert.equal(after.life, 70)
  assert.deepEqual(after.things.map(thing => thing.name), ['玉笛'])
  assert.deepEqual(after.quests, sheet.quests, 'the quests stay')
  assert.equal(after.heroes.林青.life, 90)
  assert.deepEqual(Object.keys(after.heroes).sort(), ['林青', '顾长安'].sort())
  assert.match(done.lines[0], /视角切换到了苏晚.*玩家扮演苏晚.*林青留在原处/)
  const writes = opWrites(BOOK, STATE, sheet, after, done.ops)
  assert.deepEqual(writes.slice(0, 4), swapWrites(BOOK, STATE, '苏晚'))
  const moved = withWrites(STATE, writes)
  assert.equal(moved.群像.当前, '苏晚')
  assert.deepEqual(moved.主角, { 生命: 70, 内力: 20, 银两: 5, 背包: { 玉笛: { 数量: 1 } } }, 'her row, without what lives elsewhere')
  assert.equal(moved.世界.当前地点, '云渡集')
  assert.deepEqual(Object.keys(moved.群像.成员).sort(), ['林青', '顾长安'].sort())
  assert.deepEqual(moved.群像.成员.林青, { ...STATE.主角, 所在: '烟雨城' })
  // Read again from the moved variables, the sheet is the same, and back again is where it began.
  const read = sheetOf(BOOK, keptSheet(after), moved)
  assert.equal(read.hero, '苏晚')
  assert.equal(read.life, 70)
  assert.equal(read.heroes.林青.life, 90)
  const back = applyOps(read, BOOK, [{ op: 'hero', name: '林青' }])
  const home = withWrites(moved, opWrites(BOOK, moved, read, back.sheet, back.ops))
  assert.deepEqual(home, STATE)
  assert.deepEqual(keptSheet(sheetOf(BOOK, keptSheet(back.sheet), home)), keptSheet(sheet))
  // Nobody of theirs, or the one played: nothing.
  assert.equal(applyOps(sheet, BOOK, [{ op: 'hero', name: '路人' }]).dropped.length, 1)
  assert.equal(applyOps(sheet, BOOK, [{ op: 'hero', name: '林青' }]).dropped.length, 1)
})

test('群像: what the one played did before the switch goes into their own row', () => {
  const sheet = sheetOf(BOOK, null, STATE)
  const done = applyOps(sheet, BOOK, [{ op: 'use', name: '金创药' }, { op: 'hero', name: '苏晚' }, { op: 'gain', name: '琴谱', count: 1 }])
  const moved = withWrites(STATE, opWrites(BOOK, STATE, sheet, done.sheet, done.ops))
  assert.equal(moved.群像.成员.林青.背包.金创药.数量, 1, 'his pill, from his bag')
  assert.equal(moved.群像.成员.林青.生命, 100, 'and his life')
  assert.equal(moved.主角.背包.琴谱, 1, 'hers after it, in hers')
  assert.equal(moved.主角.背包.金创药, undefined)
  // What the reply then writes over numbers stays theirs: the numbers are written where each one is.
  assert.ok(opWrites(BOOK, STATE, sheet, done.sheet, done.ops).some(write => write.path === '/群像/成员/林青/生命' && write.value === 100))
})

test('群像: met up, one joins with their own sheet, fights beside the one played and grows; parted, they keep it', () => {
  const book = cleanRulebook({ ...RAW, skills: { 破风剑: 'strike', 玉笛音杀: 'strike' } })
  const first = sheetOf(book, null, STATE)
  // Her own: a skill and a level that are hers.
  const sheet = { ...first, heroes: { ...first.heroes, 苏晚: { ...first.heroes.苏晚, level: 3, skills: ['玉笛音杀'], party: [{ name: '小白', level: 1, experience: 0, points: 0, attributes: { body: 10, grace: 10, mind: 10, charm: 10 }, life: 100, maxLife: 100, energy: 30, maxEnergy: 30, skills: ['强击'], bench: false, hurt: false }] } } }
  const joined = applyOps(sheet, book, [{ op: 'party', act: 'join', name: '苏晚' }])
  assert.match(joined.lines[0], /苏晚和玩家汇合，加入了队伍/)
  const member = joined.sheet.party.find(one => one.name === '苏晚')
  assert.equal(member.hero, true)
  assert.equal(member.level, 3)
  assert.deepEqual(member.skills, ['玉笛音杀'])
  assert.equal(member.life, 70)
  assert.deepEqual(member.self.things.map(thing => thing.name), ['玉笛'])
  assert.ok(joined.sheet.party.some(one => one.name === '小白'), 'whom she had with her came too')
  assert.equal(joined.sheet.heroes.苏晚, undefined)
  assert.deepEqual(rosterOf(joined.sheet), ['林青', '苏晚', '顾长安'])
  // The variables do not move: her row is still hers, read for her.
  assert.deepEqual(opWrites(book, STATE, sheet, joined.sheet, joined.ops), [])
  const read = sheetOf(book, keptSheet(joined.sheet), STATE)
  assert.equal(read.party.find(one => one.name === '苏晚').hero, true)
  assert.equal(read.heroes.苏晚, undefined)
  // A fight: she is one of those beside the player, with her own skills.
  const setup = encounterSetup(read, book, { foes: [{ name: '山贼', count: 1, tier: 'minion' }] }, 'c', 'n')
  const ally = setup.allies.find(one => one.name === '苏晚')
  assert.ok(ally)
  assert.deepEqual(ally.skills.map(skill => skill.name), ['玉笛音杀'])
  assert.ok(['won', 'lost', 'fled'].includes(fightResult(setup, playedOut(setup)).battle.over))
  // Settled: her experience, and the life she was left with written in her own row.
  const fought = applyOps(read, book, [{ op: 'battle', over: 'won', life: 90, energy: 30, used: {}, experience: 40, party: [{ name: '苏晚', life: 40, skills: [] }, { name: '小白', life: 100, skills: [] }] }])
  const after = fought.sheet.party.find(one => one.name === '苏晚')
  assert.equal(after.experience, 40)
  assert.equal(after.life, 40)
  const writes = opWrites(book, STATE, read, fought.sheet, fought.ops)
  assert.ok(writes.some(write => write.path === '/群像/成员/苏晚/生命' && write.value === 40))
  // Parted: back among the others, with what she came to.
  const left = applyOps(fought.sheet, book, [{ op: 'party', act: 'leave', name: '苏晚' }])
  assert.match(left.lines[0], /苏晚离开了队伍，走自己那条线去了/)
  assert.equal(left.sheet.heroes.苏晚.experience, 40)
  assert.deepEqual(left.sheet.heroes.苏晚.things.map(thing => thing.name), ['玉笛'])
  assert.ok(left.sheet.party.some(one => one.name === '小白'), '小白 stays with the group')
  // The one played joins nobody; one of the heroes is not boarded out.
  assert.equal(applyOps(sheet, book, [{ op: 'party', act: 'join', name: '林青' }]).dropped.length, 1)
  assert.equal(applyOps(joined.sheet, book, [{ op: 'party', act: 'store', name: '苏晚' }]).dropped.length, 1)
})

test('群像: switched to one in the party, the party stays together and the one played takes her place in it', () => {
  const sheet = sheetOf(BOOK, null, STATE)
  const joined = applyOps(sheet, BOOK, [{ op: 'party', act: 'join', name: '苏晚' }]).sheet
  const done = applyOps(joined, BOOK, [{ op: 'hero', name: '苏晚' }])
  assert.equal(done.sheet.hero, '苏晚')
  assert.equal(done.sheet.life, 70)
  const he = done.sheet.party.find(one => one.name === '林青')
  assert.equal(he.hero, true)
  assert.equal(he.life, 90)
  assert.deepEqual(he.self.things.map(thing => thing.name), ['旧剑', '金创药'])
  assert.equal(done.sheet.party.some(one => one.name === '苏晚'), false)
  assert.deepEqual(Object.keys(done.sheet.heroes), ['顾长安'])
  assert.match(done.lines[0], /林青还在队伍里同行/)
})

test('群像: the story may turn to another of them, and the variables move after its reply', () => {
  const marks = replyMarks('夜色里，顾长安推开了镇天司的门。\n【视角|切换|顾长安】')
  assert.deepEqual(marks, [{ kind: 'view', name: '顾长安' }])
  assert.deepEqual(replyMarks('【视角|苏晚】'), [{ kind: 'view', name: '苏晚' }])
  assert.equal(withoutGameMarks('他走了。\n【视角|切换|顾长安】').trim(), '他走了。')
  const sheet = sheetOf(BOOK, null, STATE)
  assert.equal(settleReply(sheet, marks, { book: BOOK }).hero, '顾长安')
  const path = [{ id: 'r', role: 'assistant', state: STATE }]
  const writes = heroMarkWrites(BOOK, path, { gameOps: [] }, '……【视角|切换|顾长安】', STATE)
  assert.deepEqual(writes, swapWrites(BOOK, STATE, '顾长安'))
  assert.equal(withWrites(STATE, writes).世界.当前地点, '镇天司')
  assert.deepEqual(heroMarkWrites(BOOK, path, { gameOps: [] }, '……【视角|切换|路人】', STATE), [])
  assert.deepEqual(heroMarkWrites(cleanRulebook({ level: 'full' }), path, { gameOps: [] }, '【视角|切换|顾长安】', STATE), [])
})

test('群像: variables switched by something else are followed, not moved again', () => {
  const sheet = keptSheet(sheetOf(BOOK, null, STATE))
  const swapped = withWrites(STATE, swapWrites(BOOK, STATE, '苏晚'))
  const read = sheetOf(BOOK, sheet, swapped)
  assert.equal(read.hero, '苏晚')
  assert.equal(read.life, 70)
  assert.equal(read.heroes.林青.life, 90)
  assert.deepEqual(read.heroes.林青.things.map(thing => thing.name), ['旧剑', '金创药'])
})

test('群像: the model is told who is played and where the others are, and the rule for it once', () => {
  const sheet = sheetOf(BOOK, null, STATE)
  const heroes = heroesTold(sheet, BOOK, STATE)
  assert.deepEqual(heroes, { now: '林青', others: [{ name: '苏晚', together: false, where: ['云渡集'] }, { name: '顾长安', together: false, where: ['镇天司'] }] })
  const { text } = gamePrompt({ sheet, pausing: true, fights: true, heroes, bound: Object.keys(BOOK.bindings) }, [])
  assert.match(text, /这是群像故事/)
  assert.match(text, /【视角\|切换\|名号】/)
  assert.match(text, /视角：玩家现在扮演林青；其他主角：苏晚（不在一处：云渡集）、顾长安（不在一处：镇天司）/)
  const joined = applyOps(sheet, BOOK, [{ op: 'party', act: 'join', name: '苏晚' }]).sheet
  assert.match(gamePrompt({ sheet: joined, pausing: true, fights: true, heroes: heroesTold(joined, BOOK, STATE) }, []).text, /苏晚（同行）/)
  // The rules sent, not again; a story of one is told nothing of it.
  const turns = [{ role: 'user', prompt: text }]
  assert.doesNotMatch(gamePrompt({ sheet, pausing: true, fights: true, heroes, bound: Object.keys(BOOK.bindings) }, turns).text, /这是群像故事/)
  assert.doesNotMatch(gamePrompt({ sheet: sheetOf(BOOK, null, SINGLE), pausing: true, fights: true, heroes: null }, []).text, /群像|视角/)
})

test('群像: a card\'s page reads who is played and the others', () => {
  const sheet = sheetOf(BOOK, null, STATE)
  const view = frameSheet(sheet, BOOK)
  assert.equal(view.hero, '林青')
  assert.deepEqual(view.heroes.map(one => [one.name, one.together, one.life]), [['苏晚', false, 70], ['顾长安', false, 100]])
  assert.equal(frameSheet(sheetOf(BOOK, null, SINGLE), BOOK).hero, undefined)
})

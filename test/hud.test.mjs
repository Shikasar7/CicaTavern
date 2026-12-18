// 游戏式 HUD (web/shared/hud.js): which variables it keeps, how they read, and what a reply changed.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { changeNotes, hasIcon, hudFit, hudPages, hudPicks, hudRows, hudView, iconFor, letterFor, pageOwner } from '../web/shared/hud.js'
import { autoStatusSpec } from '../web/shared/status.js'

const state = {
  林青禾: { 好感度: 62, 心情: '平静', 信任: 40 },
  你: { 体力: 80, 金钱: 120, 背包: ['伞', '铜钥匙'], 受伤: false },
}
const spec = autoStatusSpec(state)

test('kept by default: the first few numbers the layout has, as it lays them out', () => {
  assert.deepEqual(hudPicks(spec), [
    { path: '林青禾.好感度', look: 'meter' },
    { path: '林青禾.信任', look: 'number' },
    { path: '你.体力', look: 'meter' },
    { path: '你.金钱', look: 'number' },
  ])
  // The player's own choice, in their order and looks; a look it does not know reads as the layout's.
  assert.deepEqual(hudPicks(spec, { paths: ['你.金钱', '林青禾.心情'], looks: { '你.金钱': 'icon', '林青禾.心情': 'odd' } }), [
    { path: '你.金钱', look: 'icon' },
    { path: '林青禾.心情', look: 'text' },
  ])
  assert.deepEqual(hudPicks(spec, { paths: [] }), [], 'nothing kept is a choice too')
  assert.deepEqual(hudPicks(null), [])
})

test('rows: a bar its share of the range, a number, an icon, words; owners named when there are several', () => {
  const rows = hudRows(spec, [
    { path: '林青禾.好感度', look: 'meter' },
    { path: '你.金钱', look: 'icon' },
    { path: '林青禾.心情', look: 'text' },
    { path: '你.不存在', look: 'number' },
  ], state)
  assert.deepEqual(rows, [
    { path: '林青禾.好感度', label: '林青禾·好感度', look: 'meter', value: 62, percent: 62 },
    { path: '你.金钱', label: '你·金钱', look: 'icon', value: 120, icon: '💰' },
    { path: '林青禾.心情', label: '林青禾·心情', look: 'text', text: '平静' },
  ])
  // One owner: just the names.
  assert.equal(hudRows(spec, [{ path: '你.体力', look: 'number' }], state)[0].label, '体力')
  // The game rules' own numbers are the player's: named as they are, and not one more owner (no 「$game·等级」, no 「主角·生命」 beside them).
  const rules = { fields: [{ path: '$game.level', label: '等级', show: 'number' }, { path: '主角.生命', label: '生命', show: 'meter', min: 0, max: 100 }] }
  const both = hudRows(rules, [{ path: '$game.level', look: 'number' }, { path: '主角.生命', look: 'meter' }], { $game: { level: 1 }, 主角: { 生命: 85 } })
  assert.deepEqual(both.map(row => row.label), ['等级', '生命'])
  // A number that is not one reads as words.
  assert.deepEqual(hudRows(spec, [{ path: '你.体力', look: 'meter' }], { 你: { 体力: '满' } })[0], { path: '你.体力', label: '体力', look: 'text', text: '满' })
})

test('what a reply changed: numbers that moved, things gained and lost, switches; words say nothing', () => {
  const after = structuredClone(state)
  after.林青禾.好感度 = 67
  after.林青禾.心情 = '开心'
  after.你.金钱 = 95
  after.你.背包 = ['铜钥匙', '旧信']
  after.你.受伤 = true
  assert.deepEqual(changeNotes(spec, state, after), [
    { kind: 'up', label: '林青禾·好感度', delta: 5 },
    { kind: 'down', label: '你·金钱', delta: -25 },
    { kind: 'gain', label: '你·背包', item: '旧信', count: 1 },
    { kind: 'lose', label: '你·背包', item: '伞', count: 1 },
    { kind: 'on', label: '你·受伤' },
  ])
  // A bag of counts.
  const bagSpec = { fields: [{ path: '物品', show: 'tags' }] }
  assert.deepEqual(changeNotes(bagSpec, { 物品: { 药草: 1 } }, { 物品: { 药草: 3, 火把: 1 } }), [
    { kind: 'gain', label: '物品', item: '药草', count: 2 },
    { kind: 'gain', label: '物品', item: '火把', count: 1 },
  ])
  assert.deepEqual(changeNotes(spec, null, after), [], 'no state before: nothing to compare')
  assert.equal(changeNotes(spec, state, after, { max: 2 }).length, 2)
})

test('icons from the name', () => {
  assert.equal(iconFor('林青禾·好感度'), '❤️')
  assert.equal(iconFor('金钱'), '💰')
  assert.equal(iconFor('HP'), '🩸')
  assert.equal(iconFor('天气'), '◆')
})

test('a list that was not there before: nothing gained yet (the story is only starting)', () => {
  const after = { 你: { 背包: ['伞'] } }
  assert.deepEqual(changeNotes(autoStatusSpec(after), {}, after), [])
})

test('a switch reads as yes or no', () => {
  assert.deepEqual(hudRows(spec, [{ path: '你.受伤', look: 'text' }], state), [{ path: '你.受伤', label: '受伤', look: 'text', on: false }])
})

test('words too long for their line come with the whole of them; short ones as they were', () => {
  const long = '警觉，又有一点压不住的好奇，像在等一个迟到了三年的答案'
  const [row] = hudRows(spec, [{ path: '林青禾.心情', look: 'text' }], { 林青禾: { 心情: long } })
  assert.equal(row.full, long)
  assert.equal(row.text.length, 24)
  assert.equal('full' in hudRows(spec, [{ path: '林青禾.心情', look: 'text' }], state)[0], false)
})

test('pages: so many to each, a new one where the player asked; one with no value now takes no line', () => {
  const rows = 'abcdefgh'.split('').map(path => ({ path }))
  const paths = pages => pages.map(page => page.map(row => row.path).join(''))
  assert.deepEqual(paths(hudPages(rows, { each: 3 })), ['abc', 'def', 'gh'])
  assert.deepEqual(paths(hudPages(rows, { each: 3, breaks: ['b', 'h'] })), ['a', 'bcd', 'efg', 'h'])
  assert.deepEqual(paths(hudPages(rows, { each: 3, breaks: ['a'] })), ['abc', 'def', 'gh'], 'the first begins a page already')
  // c is not shown now: the page it would begin begins at d.
  assert.deepEqual(paths(hudPages(rows, { each: 5, breaks: ['c'], on: row => row.path !== 'c' })), ['ab', 'defgh'])
  assert.deepEqual(hudPages([]), [])
})

test("how it is drawn on this device: nothing kept is as it always was, odd values come into range", () => {
  const plain = { layout: 'column', lines: null, across: 1, size: 100, ground: 100, side: 'left', shut: false }
  for (const saved of [{}, undefined, { hudLayout: 'ring', hudLines: 'x', hudSide: 'top', hudSize: '' }]) assert.deepEqual(hudView(saved), plain)
  assert.deepEqual(hudView({}, true), plain, 'on a phone too: 自动')
  assert.deepEqual(hudView({ hudLayout: 'row', hudLines: 99, hudSize: 10, hudGround: 0, hudSide: 'right', hudShut: true }), { layout: 'row', lines: 8, across: 3, size: 70, ground: 0, side: 'right', shut: true })
  assert.equal(hudView({ hudLayout: 'mini', hudLines: 3 }, true).across, 3)
  // What an older version kept has no pages: its choice reads as it did.
  assert.deepEqual(hudPicks(spec, { page: 2 }), hudPicks(spec), 'a page remembered is no choice of variables')
})

test('自动: all on one page while they stand within their share of the picture, else as many as do with the dots', () => {
  const at = (lines, room) => hudFit({ lines, room, line: 20, gap: 4, pad: 16, foot: 18 })
  assert.equal(at(5, 132), Infinity, '5 × 20 + 4 × 4 + 16 is just the room')
  assert.equal(at(6, 132), 4, 'six are not: four and the dots')
  assert.equal(at(20, 30), 2, 'never one at a time')
  assert.equal(hudFit({ lines: 9, room: 0, line: 0 }), Infinity, 'nothing to measure yet')
})

test("a page of one's own variables says whose once; 迷你 gives a name with no picture its first letter", () => {
  const row = (path, label) => ({ path, label })
  assert.equal(pageOwner([row('主角.体力', '主角·体力'), row('主角.内力', '主角·内力')]), '主角')
  assert.equal(pageOwner([row('主角.体力', '主角·体力'), row('江离.好感', '江离·好感')]), '')
  assert.equal(pageOwner([row('体力', '体力')]), '')
  assert.equal(pageOwner([row('$game.level', '等级'), row('$game.life', '生命')]), '', "the rules' own are nobody's")
  assert.deepEqual([letterFor('江离·戒心'), letterFor('wanted level'), letterFor('')], ['戒', 'W', '?'])
  assert.deepEqual([hasIcon('好感'), hasIcon('江离·戒心')], [true, false])
})

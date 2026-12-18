// 悬案 (web/shared/sim/mystery.js): clues found by choices, two put side by side, what the model is told and what it keeps.
import test from 'node:test'
import assert from 'node:assert/strict'
import { cleanSimBook } from '../web/shared/sim/archetypes.js'
import { applySimOps, resolveSimBook, simStateOf } from '../web/shared/sim/engine.js'
import { mysteryOf, mysteryState } from '../web/shared/sim/mystery.js'
import { simPrompt, simTurn } from '../server/sim.mjs'

const RAW = {
  level: 'on', archetype: 'estate', cast: [{ name: '江离' }], gear: [{ id: 'tiles', name: '骨牌', slot: 'charm', effect: 'luck' }],
  starts: [{ var: '主角.出身', is: '赌徒', flags: ['牌局'], fame: 10, dust: 1, gear: 'tiles' }],
  mysteries: [{
    id: 'tile', name: '少的那一张', ask: '她为什么要输给你？', flag: '牌局', truth: '她是故意输的。', end: { flag: '牌局了了', text: '牌凑齐了。' },
    clues: [{ flag: '三十一张', name: '三十一张', text: '这副牌少一张。', hint: '数一数' }, { flag: '双天', name: '一对天牌', text: '你赢的那把，手里是一对天牌。' }, { flag: '烟味', name: '烟油味', text: '有一张牌带着烟油味。' }],
    links: [{ of: ['三十一张', '双天'], flag: '她出千', name: '她出了千', text: '少一张天牌，就凑不出一对。' }, { of: ['她出千', '烟味'], flag: '为了输', name: '为了输', text: '那张假牌是她自己刻的。' }, { of: ['她出千', '没有的'], flag: 'x', name: 'x', text: 'x' }],
  }],
  events: [{ id: 'count', title: '数牌', when: { day: 1, flags: ['牌局'] }, text: '字'.repeat(400), hush: true, options: [
    { label: '数一遍', win: [{ id: 'flag', name: '三十一张' }], told: '数来数去，三十一张。' },
    { label: '直接问她', when: { flags: ['她出千'] }, win: [] },
  ] }],
}
const BOOK = resolveSimBook(RAW)
const VARS = { 主角: { 出身: '赌徒' } }
const begin = (more = {}) => ({ ...simStateOf(BOOK, null, VARS, { seedBase: 'm' }), ...more })

test('an opening opens its mystery and brings what it brings; another story has none', () => {
  const sim = begin()
  assert.deepEqual([sim.flags, sim.dust, sim.fameLevel, sim.gear.own.includes('tiles')], [['牌局'], 1, 2, true])
  assert.equal(mysteryOf(sim, BOOK).id, 'tile')
  assert.equal(mysteryOf(simStateOf(BOOK, null, null, { seedBase: 'm' }), BOOK), null)
  assert.equal(BOOK.mysteries[0].links.length, 2, 'a link of what is no clue is left out')
  assert.deepEqual(cleanSimBook(BOOK).mysteries, BOOK.mysteries)
})

test('a choice finds a clue and says how it went; an option may ask for what is not worked out yet', () => {
  const event = BOOK.events.find(one => one.id === 'count')
  assert.equal(event.text.length, 300)
  const sim = begin({ pending: { id: 'count', day: 1 } })
  assert.equal(applySimOps(sim, BOOK, [{ op: 'choose', eventId: 'count', option: 1 }], { seedBase: 'm' }).dropped.length, 1)
  const turn = applySimOps(sim, BOOK, [{ op: 'choose', eventId: 'count', option: 0 }], { seedBase: 'm' })
  assert.equal(turn.events[0].told, '数来数去，三十一张。')
  assert.deepEqual(turn.events[0].effects, [{ id: 'clue', name: '三十一张', text: '这副牌少一张。' }])
  assert.equal(mysteryState(turn.sim, BOOK.mysteries[0]).clues.filter(clue => clue.got).length, 1)
})

test('two clues that belong together come to something, which may go with a third; any other two do not', () => {
  const link = (sim, a, b) => applySimOps(sim, BOOK, [{ op: 'link', a, b }], { seedBase: 'm' })
  const sim = begin({ flags: ['牌局', '三十一张', '双天', '烟味'] })
  assert.equal(mysteryState(sim, BOOK.mysteries[0]).left, 1)
  assert.equal(link(sim, '三十一张', '烟味').dropped.length, 1)
  assert.equal(link(begin(), '三十一张', '双天').dropped.length, 1, 'not with clues not had')
  const one = link(sim, '双天', '三十一张')
  assert.match(one.notes[0], /少一张天牌，就凑不出一对/)
  assert.equal(link(one.sim, '双天', '三十一张').dropped.length, 1, 'once')
  assert.ok(link(one.sim, '烟味', '她出千').sim.flags.includes('为了输'))
})

test('the model has the truth and is told to keep it; the rest of the book has no such lines', () => {
  const chat = { id: 'chat-m' }
  const said = vars => simPrompt(simTurn(chat, { id: 'p', state: vars }, '', { ops: [{ op: 'open_day' }] }, { simBook: RAW, path: [] }))
  assert.match(said(VARS), /少的那一张[\s\S]*她是故意输的。[\s\S]*不要说破/)
  assert.doesNotMatch(said({}), /少的那一张|故意输/)
})

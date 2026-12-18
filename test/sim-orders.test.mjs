// 本轮已安排 (web/shared/sim/engine.js tidySimOps, postNotes): orders that came to nothing neither stay in the queue nor
// reach the model, which hears where everyone stands when all is done. And 掌柜的样子 (crew.js keepers): picked by an
// order, kept with the board, told to the model.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { simPrompt, simTurn } from '../server/sim.mjs'
import { cleanSimBook } from '../web/shared/sim/archetypes.js'
import { cleanKeepers, crewAt, keeperLook } from '../web/shared/sim/crew.js'
import { applySimOps, resolveSimBook, simStateOf, tidySimOps } from '../web/shared/sim/engine.js'

const RAW = {
  level: 'on', archetype: 'estate', words: { venue: '客栈', money: '两' }, startFunds: 900,
  cast: [{ name: '江离' }, { name: '白缨' }, { name: '老周' }],
  keepers: [{ id: 'f', name: '女掌柜', who: '掌柜·女', say: '二十五六岁的女子，发间插着一支笔' }, { id: 'm', name: '男掌柜', who: '掌柜·男' }],
}
const BOOK = resolveSimBook(RAW)
const posts = BOOK.slots.filter(slot => slot.unlocked !== false && slot.kind !== 'craft').map(slot => slot.id)
const [A, B] = [BOOK.slots.find(slot => slot.kind === 'grow').id, BOOK.slots.find(slot => slot.kind === 'service').id]
const nameOf = id => BOOK.slots.find(slot => slot.id === id).name
const start = (staff = {}) => {
  const sim = simStateOf(BOOK, null, null, { seedBase: 'n' })
  for (const slot of sim.slots) { slot.unlocked = true; slot.staff = staff[slot.id] ?? ''; delete slot.aides }
  return sim
}
const to = (who, slotId, off = false) => ({ op: 'assign', slotId, who, ...(off ? { off: true } : {}) })
const run = (sim, ops) => applySimOps(sim, BOOK, ops, { seedBase: 'n' })
const tidy = (sim, ops) => tidySimOps(sim, BOOK, ops, { seedBase: 'n', reveal: false })
const at = (sim, who) => sim.slots.find(slot => crewAt(slot).includes(who))?.id ?? ''

test('someone sent about the house and back to where they were: no order is left, and the model hears of none', () => {
  assert.ok(posts.length >= 2)
  const sim = start({ [A]: '江离' })
  const ops = [to('江离', A), to('江离', B), to('江离', B, true), to('江离', B), to('江离', A)]
  assert.deepEqual(tidy(sim, ops), [])
  const done = run(sim, ops)
  assert.equal(at(done.sim, '江离'), A)
  assert.deepEqual(done.notes, [], 'an older queue, sent as it was, says nothing either')
})

test('only where they end up is told: moved, newly posted, taken off', () => {
  const sim = start({ [A]: '江离' })
  assert.deepEqual(run(sim, [to('江离', B), to('白缨', A)]).notes, [`把【江离】从${nameOf(A)}调到${nameOf(B)}`, `安排【白缨】驻守${nameOf(A)}`])
  assert.deepEqual(run(sim, [to('江离', B), to('江离', B, true)]).notes, [`让【江离】从${nameOf(A)}歇了下来`])
  assert.deepEqual(tidy(sim, [to('江离', B), to('白缨', A), to('江离', B, true)]).at(-1), to('江离', B, true))
  // Someone put out of their place by another is told of too.
  assert.ok(run(sim, [to('老周', A)]).notes.some(note => note.includes('老周')))
  // Said before the day is closed, where the closing's own words come after.
  const closed = run(sim, [to('江离', B), { op: 'open_day' }])
  assert.equal(closed.openedDay, true)
  assert.ok(closed.notes.some(note => note.includes('【江离】')))
})

test('an order that mattered on the way stays', () => {
  const sim = start()
  const ops = [to('江离', A), { op: 'talk_cast', who: '白缨' }, to('白缨', B), to('江离', B), to('江离', A)]
  const left = tidy(sim, ops)
  assert.ok(left.some(op => op.op === 'talk_cast'), 'nothing but standing orders is ever taken out')
  const [was, now] = [run(sim, ops).sim, run(sim, left).sim]
  for (const who of ['江离', '白缨']) assert.equal(at(now, who), at(was, who))
  assert.ok(left.length < ops.length)
})

test('掌柜的样子: cleaned, picked, changed, kept; one the card no longer has is let go', () => {
  assert.deepEqual(cleanKeepers([{ name: ' 甲 ' }, { id: 'keeper-1', name: '乙' }, { name: '' }, null, 'x']), [{ id: 'keeper-1', name: '甲', who: '甲' }])
  assert.deepEqual(cleanSimBook(cleanSimBook(RAW)).keepers, cleanSimBook(RAW).keepers)
  assert.equal('keepers' in cleanSimBook({ ...RAW, keepers: [] }), false)
  const sim = start()
  assert.equal(keeperLook(sim, BOOK), null)
  const picked = run(sim, [{ op: 'look', id: 'f' }])
  assert.equal(keeperLook(picked.sim, BOOK).who, '掌柜·女')
  assert.match(picked.notes[0], /二十五六岁的女子/)
  assert.deepEqual(run(picked.sim, [{ op: 'look', id: 'f' }]).notes, [], 'the same again is no news')
  assert.equal(run(sim, [{ op: 'look', id: 'nobody' }]).dropped.length, 1)
  assert.deepEqual(tidy(sim, [{ op: 'look', id: 'f' }, { op: 'look', id: 'm' }]), [{ op: 'look', id: 'm' }])
  const without = resolveSimBook({ ...RAW, keepers: [] })
  assert.equal(simStateOf(without, picked.sim, null, { seedBase: 'n' }).look, undefined)
})

test('the model is told how the keeper looks, with the rules', () => {
  const chat = { id: 'c1' }
  const turn = simTurn(chat, { id: 'root', state: {} }, '你好', { ops: [{ op: 'look', id: 'f' }] }, { simBook: RAW, path: [] })
  assert.match(simPrompt(turn), /掌柜就是玩家，样子是：二十五六岁的女子，发间插着一支笔/)
  const none = simTurn(chat, { id: 'root', state: {} }, '你好', { ops: [] }, { simBook: RAW, path: [] })
  assert.doesNotMatch(simPrompt(none), /掌柜就是玩家/)
})

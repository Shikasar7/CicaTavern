// 开场 (archetypes.js cleanStarts): the first day's guests are whoever the opening has at the tables.
import test from 'node:test'
import assert from 'node:assert/strict'
import { cleanSimBook } from '../web/shared/sim/archetypes.js'
import { resolveSimBook, simStateOf } from '../web/shared/sim/engine.js'

const BOOK = resolveSimBook({
  level: 'on', archetype: 'estate', cast: [{ name: '江离' }],
  factions: [{ name: '漕帮', members: ['霍长风'] }, { name: '镇天司', members: ['裴昭', '江离'] }, { name: '百花谷', members: ['温若素', '商陆'] }],
  starts: [
    { var: '主角.出身', is: '赢下这间店的人', guests: ['霍长风'] },
    { var: '主角.出身', is: '掉下来的人', guests: ['裴昭', '江离', '没这人'] },
    { var: '主角.出身', is: '', guests: ['裴昭'] },
  ],
})
const first = vars => simStateOf(BOOK, null, vars, { seedBase: 's' }).guests.map(guest => guest.name)

test('the first day has whoever the opening says, and only those who can be guests', () => {
  assert.deepEqual(first({ 主角: { 出身: '赢下这间店的人' } }), ['霍长风'])
  assert.deepEqual(first({ 主角: { 出身: '掉下来的人' } }), ['裴昭'], 'one of the house is no guest, nor someone nobody knows')
})

test('with another opening, or none told, they are drawn as ever', () => {
  const drawn = first(null)
  assert.ok(drawn.length)
  assert.deepEqual(first({ 主角: { 出身: '别的' } }), drawn)
  assert.equal(BOOK.starts.length, 2, 'one that names nothing to look for is left out')
  assert.deepEqual(cleanSimBook(BOOK).starts, BOOK.starts)
})

test('a day already played keeps its guests', () => {
  const vars = { 主角: { 出身: '赢下这间店的人' } }
  const sim = simStateOf(BOOK, null, vars, { seedBase: 's' })
  assert.deepEqual(simStateOf(BOOK, { ...sim, day: 4, guests: [] }, vars, { seedBase: 's' }).guests, [])
})

// 游戏规则窗口: two rows changed one after the other, the second before the first is saved, each made from the
// settings as the window had them. Each is made again over what was kept before it (web/game-rules.js save), so
// both stay: two names typed in 叫法, two attributes, two skills' kinds.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { rebased } from '../web/shared/vars.js'

test('two edits made from the same settings both stay, whichever is saved first', () => {
  const base = { body: '根骨', skill: '武学' }
  const first = { ...base, money: '银两' }
  const second = { ...base, money2: '灵石' }
  // The first is kept; the second, made without it, is made again over what was kept.
  assert.deepEqual(rebased(base, second, first), { body: '根骨', skill: '武学', money: '银两', money2: '灵石' })
  // A row emptied takes its key away there too, and nothing else.
  const emptied = { ...base }
  delete emptied.skill
  assert.deepEqual(rebased(base, emptied, first), { body: '根骨', money: '银两' })
  // A number changed again: the newer one.
  assert.deepEqual(rebased({ body: 10, grace: 10 }, { body: 10, grace: 13 }, { body: 12, grace: 10 }), { body: 12, grace: 13 })
})

test('deeper: one companion\'s two fields changed one after the other', () => {
  const base = { 苏晚晴: { keys: [], attributes: { grace: 12 }, skills: {} }, 霜华: { keys: ['剑灵'] } }
  const level = { ...base, 苏晚晴: { ...base.苏晚晴, level: 3 } }
  const skills = { ...base, 苏晚晴: { ...base.苏晚晴, skills: { 柳絮剑: 'flurry' } } }
  assert.deepEqual(rebased(base, skills, level), { 苏晚晴: { keys: [], attributes: { grace: 12 }, skills: { 柳絮剑: 'flurry' }, level: 3 }, 霜华: { keys: ['剑灵'] } })
  // A companion taken away while another is changed.
  const gone = { 苏晚晴: base.苏晚晴 }
  assert.deepEqual(rebased(base, gone, level), { 苏晚晴: level.苏晚晴 })
})

test('what is not a plain object is the new one as made; nothing else is touched', () => {
  assert.deepEqual(rebased(['炼气'], ['炼气', '筑基'], ['后天']), ['炼气', '筑基'])
  assert.equal(rebased('normal', 'hard', 'easy'), 'hard')
  assert.deepEqual(rebased(undefined, { a: 1 }, undefined), { a: 1 }, 'a field that was not there is the one sent')
  // Two edits to a field that was not there (skillAdds, skillTune…), the second before the first is saved: both stay.
  assert.deepEqual(rebased(undefined, { 剑气: [{ id: 'poison' }] }, { 掌风: [{ id: 'stun' }] }), { 掌风: [{ id: 'stun' }], 剑气: [{ id: 'poison' }] })
  assert.deepEqual(rebased(null, { a: 1 }, { b: 2 }), { b: 2, a: 1 })
  const latest = { a: 1 }
  rebased({ a: 1 }, { a: 1, b: 2 }, latest)
  assert.deepEqual(latest, { a: 1 }, 'the kept settings are not changed in place')
  assert.equal(Object.hasOwn(rebased({}, JSON.parse('{"__proto__": {"x": 1}}'), {}), '__proto__'), false)
})

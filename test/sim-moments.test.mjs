// 动态 CG of 模拟经营: the groups the app shows itself, and whose bond has come to its last stage.
import test from 'node:test'
import assert from 'node:assert/strict'
import { cgList, heldGroup, momentGroup } from '../web/shared/vn.js'
import { fullBonds } from '../web/shared/sim/factions.js'

const group = (name, more = {}) => ({ name, pictures: [{ file: 'a.mp4' }], ...more })

test('「经营结局·」 and 「经营满好感·」 are never offered to the model; a card\'s own 「结局·」 still is', () => {
  const groups = [group('经营结局·一把火'), group('经营满好感·白缨'), group('结局·雨停了'), group('雪夜')]
  assert.deepEqual(groups.map(heldGroup), [true, true, false, false])
  assert.deepEqual(cgList(groups), ['结局·雨停了', '雪夜'])
})

test('a moment finds its group by kind and name, the first name given first, an empty group never', () => {
  const groups = [group('经营结局·白缨'), group('经营满好感·白缨'), group('经营满好感·江离·男'), group('经营满好感·江离'), { name: '经营满好感·墨鸢', pictures: [] }, group('venue ending · The Inn Stands')]
  assert.equal(momentGroup(groups, 'bond', ['白缨']), groups[1])
  assert.equal(momentGroup(groups, 'ending', ['白缨']), groups[0])
  assert.equal(momentGroup(groups, 'bond', ['江离·男', '江离']), groups[2])
  assert.equal(momentGroup(groups, 'bond', ['江离·女', '江离']), groups[3])
  assert.equal(momentGroup(groups, 'bond', ['墨鸢']), null)
  assert.equal(momentGroup(groups, 'ending', ['The Inn Stands']), groups[5])
})

test('满好感 is the last stage of the card\'s own, for those at work and those who only come by', () => {
  const sim = { cast: { 白缨: { bond: 76 }, 江离: { bond: 60 } }, bonds: { 裴昭: 80, 墨鸢: 3 } }
  assert.deepEqual(fullBonds(sim, { bondTiers: [{ name: '陌路', at: 0 }, { name: '相识', at: 15 }, { name: '知己', at: 35 }, { name: '倾心', at: 55 }, { name: '相许', at: 75 }] }), ['白缨', '裴昭'])
  assert.deepEqual(fullBonds(sim, {}), [])
  assert.deepEqual(fullBonds(null, {}), [])
})

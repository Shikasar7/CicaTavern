// Story annotations are optional and do not own the memory text or its branch.
import test from 'node:test'
import assert from 'node:assert/strict'
import { STORY_HINT, cleanStory, hasUnparsedAudience, mergeModelStory, parseStoryLine, storyLabel, storyVisible } from '../server/memory-story.mjs'

test('old books have no story fields and no extra prompt text', () => {
  for (const raw of [null, undefined, false, 0, '一个普通句子', [], {}, { people: [], when: ' ', state: 'unknown', basis: 'toString', muted: false }]) {
    assert.equal(cleanStory(raw), undefined)
    assert.equal(storyVisible(raw), true)
    assert.equal(storyLabel(raw), '')
  }
  assert.equal(mergeModelStory(undefined, {}), undefined)
})

test('the annotations are a bounded copy, not references back to the same snapshot', () => {
  const raw = { when: ' 第三夜 ', people: ['阿澈', ' 阿澈 ', '青禾'], knownBy: [' 青禾 ', '青禾'], state: 'open', basis: 'rumor', muted: true, misc: 'other' }
  const saved = cleanStory(raw)
  assert.deepEqual(saved, { when: '第三夜', people: ['阿澈', '青禾'], knownBy: ['青禾'], state: 'open', basis: 'rumor', muted: true })
  raw.people.splice(0)
  raw.knownBy.push('阿澈')
  assert.deepEqual(saved.people, ['阿澈', '青禾'])
  assert.deepEqual(saved.knownBy, ['青禾'])
  assert.deepEqual(cleanStory(saved), saved)
  const full = { when: '夜'.repeat(40), people: Array.from({ length: 12 }, (_, i) => String(i).padStart(32, '名')) }
  assert.deepEqual(cleanStory(full), full)
  assert.equal(cleanStory({ when: full.when + '晚', people: [...full.people, '乙'] }), undefined)
  assert.equal(cleanStory({ when: '冬夜\n第二日', people: ['青禾\u2028阿澈'] }), undefined)
})

test('control characters and line separators never broaden a restricted audience', () => {
  for (const char of ['\x00', '\x1f', '\x7f', '\x85', '\x9f', '\u2028', '\u2029']) {
    const name = '青' + char + '禾'
    assert.deepEqual(cleanStory({ when: name, people: [name], knownBy: [name] }), { knownBy: [] })
    assert.equal(parseStoryLine('@剧情 知情=' + name), undefined)
  }
  assert.deepEqual(parseStoryLine('@剧情 知情=青 禾、𠀀'), { knownBy: ['青 禾', '𠀀'] })
})

test('the model example and a partial story are read without changing the header or prose format', () => {
  const sample = STORY_HINT.split('\n')[1]
  assert.deepEqual(parseStoryLine(sample), { when: '第三夜', people: ['青禾', '沈砚'], knownBy: ['沈砚'], basis: 'rumor', state: 'open' })
  assert.deepEqual(parseStoryLine(' @剧情  时间 = 04:20; 涉及＝青禾, 沈砚，青禾；状态=已履行； '), { when: '04:20', people: ['青禾', '沈砚'], state: 'done' })
  assert.deepEqual(parseStoryLine('@剧情 依据=事实；状态=取消'), { basis: 'fact', state: 'cancelled' })
  assert.deepEqual(parseStoryLine('@剧情 依据=推测；状态=过往'), { basis: 'guess', state: 'past' })
})

test('a copied final stop is fine but a malformed 知情 field still protects the text', () => {
  for (const line of ['@剧情 知情=沈砚；依据=传闻。', '@剧情 知情 = 沈砚; 依据＝传闻；。', '@剧情 知情=沈砚；依据=传闻']) {
    assert.deepEqual(parseStoryLine(line), { knownBy: ['沈砚'], basis: 'rumor' })
    assert.equal(hasUnparsedAudience(line), false)
  }
  for (const line of [
    '@剧情 知情=', '@剧情 知情=甲；知情=乙', '@剧情 知情=甲；依据=传闻。。', '@剧情 时间=夜 知情=甲',
    '　@剧情 时间=第三夜； 知情 ＝沈砚；状态=不明', '@剧情 知情=沈砚；备注=其他。', '@剧情 知情=甲；' + '夜'.repeat(1300),
  ]) {
    assert.equal(parseStoryLine(line), undefined)
    assert.equal(hasUnparsedAudience(line), true)
  }
  for (const line of [undefined, {}, '知情=甲', '她说 @剧情 知情=沈砚', '@剧情 甲知情=否', '@剧情 知情的是沈砚', '@剧情 旁白\n知情=甲', '@剧情 依据=传闻；状态=未知']) {
    assert.equal(hasUnparsedAudience(line), false)
  }
})

test('non-protocol lines remain text, including partially understood or duplicate fields', () => {
  for (const line of [
    null, 0, {}, '人物出场。', '@剧情', '@剧情时间=夜里', '听说 @剧情 依据=推测', '时间=白天', '@剧情 时间=午夜。她走了。',
    '@剧情 时间=午夜\n她走了', '@剧情 时间=午夜\u2029她走了', '@剧情 状态=未知', '@剧情 依据=传闻；时间=',
    '@剧情 知情=甲；知情=乙', '@剧情 依据=传闻;备注=待验', '@剧情 涉及=甲、、乙', '@剧情 涉及=甲=乙',
    '@剧情 静音=是', '@剧情 muted=true', '@剧情 __proto__=x', '@剧情 时间=' + '夜'.repeat(1300),
  ]) assert.equal(parseStoryLine(line), undefined)
})

test('invalid knownBy data means nobody rather than everybody, even after a save and reload', () => {
  const twelve = Array.from({ length: 12 }, (_, i) => '人' + i)
  for (const bad of [null, undefined, '甲', {}, [], [''], ['甲', ' '], ['甲', 1], ['甲', '乙\r丙'], ['甲，乙'], ['甲'.repeat(33)], [...twelve, '甲']]) {
    const raw = { knownBy: bad, when: '第三夜' }
    assert.equal(storyVisible(raw, ['甲']), false)
    const saved = cleanStory(raw)
    assert.deepEqual(saved.knownBy, [])
    assert.equal(storyVisible(JSON.parse(JSON.stringify(saved)), ['甲']), false)
    assert.equal(storyLabel(raw, ['甲']), '')
  }
  assert.equal(storyVisible({ knownBy: twelve }, twelve), true)
  assert.equal(storyVisible({ knownBy: twelve }, [...twelve, '不在场的人']), false)
  // A deliberate player replacement without the key is different from an empty list.
  assert.equal(storyVisible(cleanStory({ when: '第三夜' })), true)
})

test('model updates can only narrow access, even with no intersection or fields left out', () => {
  const original = { when: '第三夜', knownBy: ['青禾', '沈砚'], basis: 'guess', state: 'open' }
  const proposal = { knownBy: ['阿澈', '沈砚'], state: 'done', muted: true }
  const merged = mergeModelStory(original, proposal)
  assert.deepEqual(merged, { when: '第三夜', knownBy: ['沈砚'], basis: 'guess', state: 'done' })
  assert.deepEqual(original.knownBy, ['青禾', '沈砚'])
  assert.deepEqual(proposal.knownBy, ['阿澈', '沈砚'])
  assert.deepEqual(mergeModelStory(merged, { state: 'past' }), { ...merged, state: 'past' })
  const none = mergeModelStory(merged, { knownBy: ['阿澈'] })
  assert.deepEqual(none.knownBy, [])
  assert.deepEqual(mergeModelStory(none, original).knownBy, [])
  assert.deepEqual(mergeModelStory(original, { knownBy: null }).knownBy, [])
  assert.equal(mergeModelStory(undefined, { muted: true }), undefined)
  assert.equal(mergeModelStory({ muted: true }, { muted: false }).muted, true)
  assert.deepEqual(mergeModelStory(undefined, { knownBy: ['沈砚'] }), { knownBy: ['沈砚'] })
})

test('visibility requires every named speaker, not a bystander, a substring or an inferred name', () => {
  const secret = { when: '灯塔之夜', people: ['阿澈'], knownBy: ['青禾', '沈砚'], basis: 'fact' }
  for (const viewers of [undefined, null, [], '沈砚', ['沈'], ['沈砚的朋友'], ['阿澈'], ['青禾', '阿澈'], ['青禾', null], ['青禾', ''], Array(1)]) {
    assert.equal(storyVisible(secret, viewers), false)
    assert.equal(storyLabel(secret, viewers), '')
  }
  assert.equal(storyVisible(secret, ['沈砚']), true)
  assert.equal(storyVisible(secret, ['沈砚', '青禾']), true)
  assert.equal(storyLabel(secret, ['沈砚']), '〔灯塔之夜 · 事实〕')
  assert.equal(storyVisible({ ...secret, muted: true }, ['沈砚']), false)
  assert.equal(storyLabel({ ...secret, muted: true }, ['沈砚']), '')
  assert.equal(storyVisible({ knownBy: ['Anna'] }, ['anna']), false)
})

test('rendered labels distinguish hearsay, speculation and superseded facts; no name lists', () => {
  assert.equal(storyLabel({ people: ['青禾'] }), '')
  assert.equal(storyLabel({ basis: 'rumor', state: 'open' }), '〔传闻 · 待办〕')
  assert.equal(storyLabel({ basis: 'guess', state: 'past' }), '〔推测 · 过往，非现状〕')
  assert.equal(storyLabel({ state: 'done' }), '〔已履行〕')
  assert.equal(storyLabel({ state: 'cancelled' }), '〔取消〕')
})

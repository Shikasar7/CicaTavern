import assert from 'node:assert/strict'
import test from 'node:test'
import { promptParts, splitBlocks } from '../server/prompt-parts.mjs'

test('a turn message splits into its tagged blocks, the rest kept apart', () => {
  const text = '<开场>\n以下是故事的开场：\n<div>\n<p>hi</p>\n</div>\n</开场>\n\n<世界书>\n【酒馆】旧木头\n</世界书>\n\n<玩家输入>\n推门\n</玩家输入>\n\n<本轮提醒>守规则</本轮提醒>'
  assert.deepEqual(splitBlocks(text).map(block => block.tag), ['开场', '世界书', '玩家输入', '本轮提醒'])
  // The HTML inside the opening stays in it; nothing is lost or counted twice.
  assert.equal(splitBlocks(text).map(block => block.text).join('').length, text.replace(/\n\n/g, '').length)
  const loose = splitBlocks('前面的话\n<世界书>\n条目\n</世界书>\n后面的话')
  assert.deepEqual(loose.map(block => block.tag), ['世界书', null])
  assert.equal(loose[1].text, '前面的话\n\n后面的话')
})

test('a tag that is never closed is plain text, and is not looked for again (no quadratic scan)', () => {
  assert.deepEqual(splitBlocks('<玩家输入>\n没有结尾').map(block => block.tag), [null])
  const many = '<a>\nx\n'.repeat(50_000)
  const started = performance.now()
  assert.deepEqual(splitBlocks(many).map(block => block.tag), [null])
  assert.ok(performance.now() - started < 1000)
})

test('the parts of a request: prefix, lead, each block over all turns, replies; biggest first', () => {
  const big = 'x'.repeat(40_000)
  const info = promptParts({
    system: '系统'.repeat(100),
    lead: ['预设前置', ''],
    messages: [
      { role: 'user', content: `<开场>\n${big}\n</开场>\n\n<世界书>\n条目一\n</世界书>\n\n<玩家输入>\n你好\n</玩家输入>` },
      { role: 'assistant', content: '回复一' },
      { role: 'user', content: '<世界书>\n条目二\n</世界书>\n\n<世界书>\n条目三\n</世界书>\n\n<玩家输入>\n再见\n</玩家输入>' },
      { role: 'assistant', content: '回复二' },
    ],
  })
  assert.equal(info.parts[0].key, 'block:开场')
  assert.equal(info.parts[0].tag, '开场')
  const part = key => info.parts.find(item => item.key === key)
  assert.equal(part('system').chars, 200)
  assert.equal(part('lead').count, 1)
  // Two blocks in one message count as one turn that has it.
  assert.equal(part('block:世界书').count, 2)
  assert.equal(part('replies').count, 2)
  assert.equal(part('replies').chars, 6)
  assert.equal(info.turns, 2)
  assert.equal(info.tokens, info.parts.reduce((sum, item) => sum + item.tokens, 0))
  for (let i = 1; i < info.parts.length; i++) assert.ok(info.parts[i - 1].tokens >= info.parts[i].tokens)
})

test('nothing sent yet: the prefix alone', () => {
  const info = promptParts({ system: '前缀' })
  assert.deepEqual(info.parts.map(part => part.key), ['system'])
  assert.equal(info.turns, 0)
})

test('聊天发图: the pictures that go are a part of their own, counted by their size', () => {
  const info = promptParts({ messages: [{ role: 'user', content: '<玩家输入>\n看\n</玩家输入>', pictures: [{ w: 1500, h: 1000 }, { w: 750, h: 750 }] }] })
  assert.deepEqual(info.parts[0], { key: 'pictures', tag: null, chars: 0, tokens: 2750, count: 2 })
})

// 提前合成 (web/voice-ahead.js): one clip at a time after the line being read has its own, each asked for once, taken
// over finished or under way, and given up with nothing left behind.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createVoiceAhead, speechSeconds } from '../web/voice-ahead.js'

const settle = () => new Promise(resolve => setImmediate(resolve))
const item = text => ({ key: text, chunk: { text } })

function setup(t) {
  const asked = []
  const revoked = []
  t.mock.method(URL, 'revokeObjectURL', url => revoked.push(url))
  const state = { busy: 0 }
  const ahead = createVoiceAhead({
    busy: () => state.busy,
    request: ({ text }, signal) => new Promise((resolve, reject) => {
      const ask = { text, signal, done: () => resolve({ url: `blob:${text}`, track: null }), fail: () => reject(new Error('坏了')) }
      signal.addEventListener('abort', () => reject(new DOMException('', 'AbortError')))
      asked.push(ask)
    }),
  })
  return { ahead, state, asked, revoked, texts: () => asked.map(ask => ask.text) }
}

test('how long a text takes to say: its words, not its marks or its tone', () => {
  assert.equal(speechSeconds('[低声] 嗯……'), 0.2)
  assert.equal(speechSeconds('桥都要拆了，走吧。'), 1.4)
  assert.equal(speechSeconds('Come with me now, 12.'), 1)
})

test('waits for the line being read, then one at a time, nearest first', async t => {
  const { ahead, state, asked, texts } = setup(t)
  state.busy = 1
  ahead.want([item('甲'), item('乙')])
  assert.deepEqual(texts(), [])
  state.busy = 0
  ahead.next()
  ahead.next()
  assert.deepEqual(texts(), ['甲'])
  asked[0].done()
  await settle()
  assert.deepEqual(texts(), ['甲', '乙'])
  asked[1].done()
  await settle()
  ahead.want([item('甲'), item('乙')])
  assert.deepEqual(texts(), ['甲', '乙'], 'nothing asked for twice')
})

test('taken over under way: the same request, ended by the reader', async t => {
  const { ahead, asked, revoked, texts } = setup(t)
  ahead.want([item('甲'), item('乙')])
  const reader = new AbortController()
  const clip = ahead.take('甲', { text: '甲' }, reader.signal)
  ahead.want([item('乙')])
  assert.equal(asked[0].signal.aborted, false, 'not given up with the others: it is being read')
  asked[0].done()
  assert.equal((await clip).url, 'blob:甲')
  assert.equal(texts().filter(text => text === '甲').length, 1)
  assert.deepEqual(revoked, [], 'its URL is the reader’s')
  assert.equal(ahead.take('丙', { text: '丙' }, reader.signal), null)
  const second = ahead.take('乙', { text: '乙' }, reader.signal)
  reader.abort()
  assert.equal(asked[1].signal.aborted, true)
  await assert.rejects(second, { name: 'AbortError' })
  assert.equal(texts().length, 2, 'stopped by the reader: not asked for again')
})

test('given up: under way it is aborted, finished its URL is let go of', async t => {
  const { ahead, asked, revoked } = setup(t)
  ahead.want([item('甲'), item('乙')])
  asked[0].done()
  await settle()
  ahead.want([])
  await settle()
  assert.deepEqual(revoked, ['blob:甲'])
  assert.equal(asked[1].signal.aborted, true)
  assert.equal(asked.length, 2)
})

test('a failure is left at that, and tried once more when the line is read', async t => {
  const { ahead, asked, texts } = setup(t)
  ahead.want([item('甲'), item('乙')])
  asked[0].fail()
  await settle()
  assert.deepEqual(texts(), ['甲', '乙'], 'on to the next, not the same again')
  // Failed before its line came, and failing while its line waits for it.
  const reader = new AbortController()
  const first = ahead.take('甲', { text: '甲' }, reader.signal)
  const second = ahead.take('乙', { text: '乙' }, reader.signal)
  asked[1].fail()
  await settle()
  assert.deepEqual(texts(), ['甲', '乙', '甲', '乙'])
  asked[2].done()
  asked[3].fail()
  assert.equal((await first).url, 'blob:甲')
  await assert.rejects(second, /坏了/)
})

test('同时合成: as many at once as asked for, the line being read counted', async t => {
  const { ahead, state, asked, texts } = setup(t)
  state.busy = 1
  ahead.want([item('甲'), item('乙'), item('丙'), item('丁')], 3)
  assert.deepEqual(texts(), ['甲', '乙'])
  state.busy = 0
  ahead.next()
  assert.deepEqual(texts(), ['甲', '乙', '丙'])
  asked[1].done()
  await settle()
  assert.deepEqual(texts(), ['甲', '乙', '丙', '丁'])
  ahead.want([])
  assert.ok([0, 2, 3].every(i => asked[i].signal.aborted))
})

import test from 'node:test'
import assert from 'node:assert/strict'
import { transcriptWindow } from '../web/history-window.js'

function story(n, id = 'one') {
  const path = [{ id: 'root', role: 'assistant' }]
  for (let i = 1; i <= n; i++) path.push({ id: 'u' + i, role: 'user' }, { id: 'a' + i, role: 'assistant' })
  return { id, path }
}

test('bounds follow user IDs through insertions, new replies and a branch change', () => {
  const window = transcriptWindow()
  const chat = story(5000)
  const visible = () => {
    const { omitted } = window.range(chat)
    return chat.path.filter((_, i) => !omitted(i)).map(n => n.id)
  }
  const old = visible()
  assert.equal(old.length, 80)
  assert.equal(window.reveal(chat, 'a234'), true)
  const opened = visible()
  assert.equal(opened.length, 120)
  assert.equal(opened[0], 'u232')
  assert.deepEqual(opened.slice(-80), old)
  assert.ok(opened.includes('a234'))
  assert.equal(window.reveal(chat, 'absent'), false)
  assert.equal(window.reveal(chat, 'u234'), false)
  chat.path.splice(1, 0, { id:'u-new', role:'user' }, { id:'a-new', role:'assistant' })
  chat.path.push({ id:'u5001', role:'user' }, { id:'a5001', role:'assistant' })
  assert.deepEqual(visible(), [...opened, 'u5001', 'a5001'])
  chat.path.splice(chat.path.findIndex(n => n.id === 'u4961'))
  assert.equal(visible().length, 80)
  assert.equal(visible().at(-1), 'a4960')
  assert.equal(window.range(story(20, 'other')).first, 0)
  assert.equal(visible().length, 80)
})

test('both edges meet without losing a round and explicit selection can restore the latest 40', () => {
  const window = transcriptWindow()
  const chat = story(130)
  assert.ok(window.reveal(chat, 'a1'))
  assert.equal(window.range(chat).middle, 70)
  window.expand(chat, 'next')
  window.expand(chat, 'previous')
  assert.equal(window.range(chat).middle, 30)
  window.expand(chat, 'previous')
  assert.equal(window.range(chat).middle, 0)
  const { omitted } = window.range(chat)
  assert.ok(chat.path.every((_, i) => !omitted(i)))
  assert.ok(window.latest(chat))
  assert.equal(window.range(chat).first, 90)
  assert.equal(window.latest(chat), false)
  window.expand(chat, 'earlier')
  assert.equal(window.range(chat).first, 70)
  window.expand(chat, 'all')
  assert.equal(window.range(chat).first, 0)
})

test('rounds with several replies, no greeting, or a pending echo keep absolute floor numbers', () => {
  const window = transcriptWindow()
  const chat = story(300)
  chat.path.shift()
  chat.path.splice(2, 0, { id:'extra', role:'assistant' })
  chat.path.push({ id:'pending-user', role:'user' })
  assert.equal(window.range(chat).starts.length, 300)
  assert.equal(window.range(chat).first, 260)
  assert.equal(window.reveal(chat, 'extra'), true)
  const { omitted, middle } = window.range(chat)
  assert.equal(middle, 240)
  assert.ok(!omitted(2) && omitted(41) && !omitted(521))
  window.reset()
  assert.equal(window.range(chat).middle, 0)
})

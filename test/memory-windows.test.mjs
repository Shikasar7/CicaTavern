// Exercise drafts in separate browser profiles using the regular settings and memory UI.
import assert from 'node:assert/strict'
import test from 'node:test'
import { browserPath, openPage } from './browser-page.mjs'
import { instance, card, chat, nodes } from './sync-helpers.mjs'
import { snapshotOf } from '../server/memory.mjs'

const item = title => ({ id: title, kind: 'event', title, text: title, keys: [], edited: true })
async function book(t, count) {
  const side = await instance(t)
  await side.app.store.saveSettings({ privacyNotice: 1, memory: { enabled: true } })
  await side.put('cards/c/card.json', card('c', 'Window'))
  const tree = nodes('start', 'reply')
  tree.n1.display = 'reply'
  tree.n1.memory = snapshotOf(Array.from({ length: count }, (_, i) => item('e' + i)), { turns: 1, by: 'edit' })
  await side.put('chats/h.json', chat('h', 'c', tree))
  const open = async () => {
    const page = await openPage('http://127.0.0.1:' + side.app.bound().port + '/?mute', { width: 390, height: 844 })
    t.after(() => page.close())
    await page.resize(390, 844)
    await page.click('#card-list li[data-id=c]')
    await page.until("document.querySelector('#chat-title').textContent === 'chat h'")
    await page.click('#memory-book')
    await page.until(`document.querySelectorAll('#memory-list .memory-entry').length === ${count}`)
    return page
  }
  return { open, read: async () => (await side.ok('/api/chats/h/memory')).entries }
}

const area = "document.querySelector('#memory-list .editing textarea')"
const status = "document.querySelector('#memory-status').textContent"
const submit = page => page.click('#memory-list .editing .primary')
async function add(page, title) {
  await page.click('#memory-add')
  await page.evaluate(`document.querySelector('#memory-list .editing input').value = '${title}'; ${area}.value = '${title}'`)
  await submit(page)
}
const saved = page => page.until('!' + area, 6000)

test('independent drafts save across two windows; a real conflict keeps the text in the second window', { skip: !browserPath() }, async t => {
  const { open, read } = await book(t, 1)
  const left = await open()
  const right = await open()
  await add(left, 'first-note')
  await saved(left)
  await add(right, 'second-note')
  await saved(right)
  assert.deepEqual((await read()).map(e => e.title), ['e0', 'first-note', 'second-note'])
  for (const page of [left, right]) {
    await page.clickWhen("[...document.querySelectorAll('#memory-list .memory-entry button')].find(b => b.textContent === '修改' && b.closest('article').querySelector('strong').textContent === 'e0')")
  }
  // left's book predates the second addition but its target e0 is unchanged.
  await left.evaluate(area + ".value = 'left edit'")
  await submit(left)
  await saved(left)
  await right.evaluate(area + ".value = 'right draft'")
  await submit(right)
  await right.until(status + ".includes('复制草稿')", 6000)
  assert.equal(await right.evaluate(area + '.value'), 'right draft')
  assert.deepEqual((await read()).map(e => e.text), ['left edit', 'first-note', 'second-note'])
})

test('the 301st manual note stays in the mobile editor with an explicit message', { skip: !browserPath() }, async t => {
  const { open, read } = await book(t, 300)
  const page = await open()
  await add(page, 'draft-301')
  await page.until(status + ".includes('已满')", 6000)
  assert.equal(await page.evaluate(area + '.value'), 'draft-301')
  assert.ok(await page.evaluate("document.querySelector('#memory-meta').textContent.includes('300 / 300')"))
  assert.equal((await read()).length, 300)
})

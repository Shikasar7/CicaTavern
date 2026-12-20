import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { normalizeCard } from '../server/cards.mjs'
import { openPage, browserPath } from './browser-page.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { memoryView, saveMemory, dropCompaction } from '../server/chats.mjs'
import { applyMemoryOps, historyOf } from '../server/memory-write.mjs'
import { memoryOf, recallKey, recallEntries } from '../server/memory.mjs'
import { mergeChat, partsOf, partHashes } from '../server/sync/parts.mjs'

const entry = (id, text = 'before') => ({ id, title: id, text, kind: 'person', keys: [] })
const chat = () => ({ id: 'x', nodes: { root: { id: 'root', role: 'assistant', text: 'hello', memory: { entries: [entry('a')], turns: 0 } } } })
const change = (c, op, view = memoryView(c)) => saveMemory(c, { ...view, ops: [op] })
const automatic = (snapshot, entries, actor = 'tidy') => applyMemoryOps(snapshot, [{ entries }], { actor })

test('an inherited book is copied on the tip; stale and folded writes do not mutate it', () => {
  const c = chat()
  const old = memoryView(c)
  c.nodes.next = { id: 'next', role: 'assistant', parent: 'root', text: 'reply' }
  c.nodes.root.sel = 'next'
  const edit = { type: 'edit', id: 'a', entry: entry('a', 'corrected') }
  assert.throws(() => change(c, edit, old), /变动/)
  const view = memoryView(c)
  change(c, edit, view)
  assert.throws(() => change(c, edit, view), /变动/)
  assert.equal(c.nodes.root.memory.entries[0].text, 'before')
  const corrected = c.nodes.next.memory
  const recalled = new Set(['a'])
  const recall = () => recallEntries(corrected, { compactedTurns: 1, recalled, scanText: 'a' })
  const key = recallKey(corrected.entries[0])
  assert.notEqual(key, 'a')
  recalled.add(key)
  assert.deepEqual(recall(), [])
  c.nodes.root.cut = true
  assert.throws(() => change(c, edit), /恢复/)
})

test('full books preserve every old item; duplicate names never select an arbitrary person', () => {
  const c = chat()
  const snapshot = c.nodes.root.memory
  snapshot.entries = Array.from({ length: 300 }, (_, i) => ({ ...entry(String(i)), pinned: i < 150, edited: i >= 150 }))
  assert.throws(() => change(c, { type: 'add', entry: entry('another') }), /已满/)
  const result = automatic(snapshot, [entry('another'), entry('new')])
  assert.equal(result.snapshot.skipped, 2)
  assert.deepEqual(result.snapshot.entries, snapshot.entries)
  const names = { entries: [entry('a'), { ...entry('b'), title: 'a' }] }
  assert.deepEqual(automatic(names, [entry('a', 'changed')]).snapshot.entries, names.entries)
})

test('block persists through tidy and compaction, undo restores, undoing add does not block', () => {
  const c = chat()
  change(c, { type: 'delete', id: 'a' })
  const deleted = c.nodes.root.memory
  for (const actor of ['tidy', 'compaction']) assert.deepEqual(automatic(deleted, [entry('a')], actor).snapshot.entries, [])
  change(c, { type: 'undo', opId: deleted.lastOp })
  assert.equal(memoryView(c).entries[0].rev, 2)
  change(c, { type: 'add', entry: { ...entry('b'), keys: ['x'.repeat(120)] } })
  assert.equal(memoryView(c).shortened, true)
  change(c, { type: 'undo', opId: c.nodes.root.memory.lastOp })
  assert.deepEqual(memoryView(c).blocked, [])
  assert.equal(historyOf([c.nodes.root, ...Array(70).fill({})]).length, 4)
  const once = automatic(null, [entry('a')])
  assert.equal(automatic(once.snapshot, [entry('a')]).log, null)
})

test('logical version wins even at equal times; undo compaction keeps later manual book', () => {
  const c = chat()
  const root = c.nodes.root
  root.memory.ver = 1
  root.compaction = { summary: 'text', turns: 1, memoryBase: 1, memory: { entries: [entry('b')], ver: 2 } }
  assert.equal(memoryOf([root]).ver, 2)
  change(c, { type: 'add', entry: entry('c') })
  assert.equal(dropCompaction(c, 'root'), true)
  assert.deepEqual(memoryView(c).entries.map(e => e.title), ['b', 'c'])
})

test('offline additions on the same reply merge with history; delete versus edit keeps the edit', () => {
  const base = partHashes(partsOf(chat(), 'chat'), 'chat')
  const mine = chat(), theirs = chat()
  change(mine, { type: 'add', entry: entry('b') })
  change(theirs, { type: 'add', entry: entry('c') })
  change(mine, { type: 'delete', id: 'a' })
  change(theirs, { type: 'edit', id: 'a', entry: entry('a', 'corrected') })
  const merged = mergeChat({ base, mine: { doc: mine, files: {} }, theirs: { doc: theirs, files: {} }, primary: 'mine' }).doc
  assert.deepEqual(memoryView(merged).entries.map(e => e.title).sort(), ['a', 'b', 'c'])
  assert.equal(memoryView(merged).history.length, 4)
})

test('mobile book: manual entry, filter and stale draft', { skip: !browserPath() }, async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'book-ui-'))
  const app = createApp({ dataRoot: root, proxy: 'off', edition: 'release' })
  const server = await app.listen({ port: 0 })
  const base = 'http://127.0.0.1:' + server.address().port
  t.after(async () => {
    app.network.stop()
    server.closeAllConnections?.()
    server.close()
    await rm(root, { recursive: true, force: true })
  })
  await app.store.saveSettings({ privacyNotice: 1 })
  const card = normalizeCard({ spec: 'chara_card_v2', data: { name: '测试手记', first_mes: '起点' } })
  await app.store.saveCard(card)
  const headers = { 'content-type': 'application/json', 'x-agent-tavern': '1' }
  const chat = await (await fetch(base + '/api/chats', { method: 'POST', headers, body: JSON.stringify({ cardId: card.id }) })).json()
  const page = await openPage(base + '/?mute', { width: 390, height: 844 })
  try {
    await page.clickWhen(`[...document.querySelectorAll('#card-list li')].find(li => li.textContent.includes('测试手记'))`)
    await page.until(`document.querySelector('#transcript').textContent.includes('起点')`)
    await page.evaluate("document.querySelector('#memory-book').click()")
    await page.until("document.querySelector('#memory-dialog').open")
    // A column label once applied the intended input width as a 10em height.
    // Every field must fit a phone, and editing must leave the save action in reach.
    await page.evaluate(`document.querySelector('#memory-add').click()
      document.querySelector('.memory-story summary').click()`)
    await page.until("document.querySelector('.memory-story[open] input').offsetHeight > 0")
    // The opening transition scales the dialog, including the save button's hit box.
    await page.until("getComputedStyle(document.querySelector('#memory-dialog')).transform === 'none'")
    const layout = await page.evaluate(`(() => {
      const list = document.querySelector('#memory-list')
      const fields = [...list.querySelectorAll('.memory-story input:not([type=checkbox]), .memory-story select')]
      const save = list.querySelector('.editing .primary').getBoundingClientRect()
      const area = list.getBoundingClientRect()
      return {
        heights: fields.map(field => field.offsetHeight),
        flagHeight: list.querySelector('.memory-story-flags label').offsetHeight,
        saveHeight: save.height, overflow: list.scrollWidth - list.clientWidth,
        top: save.top - area.top, bottom: area.bottom - save.bottom,
      }
    })()`)
    const measured = JSON.stringify(layout)
    assert.equal(layout.heights.length, 5, measured)
    assert.ok(layout.heights.every(height => height >= 44 && height < 64), measured)
    assert.ok(layout.flagHeight >= 44 && layout.saveHeight >= 44, measured)
    assert.ok(layout.overflow <= 1 && layout.top >= 0 && layout.bottom >= -1, measured)
    await page.evaluate("document.querySelector('.editing .row.end .ghost').click()")
    const draft = `document.querySelector('#memory-add').click()
      document.querySelector('.memory-entry input').value = '林雪'
      document.querySelector('.memory-entry textarea').value = '手写草稿'
      document.querySelector('.memory-entry .primary').click()`
    await page.evaluate(draft)
    await page.until("document.querySelector('.memory-text')?.textContent === '手写草稿'")
    await page.evaluate(`const search = document.querySelector('#memory-filters input'); search.value = '无结果'; search.dispatchEvent(new Event('input'))`)
    assert.equal(await page.evaluate("document.querySelectorAll('.memory-entry').length"), 0)
    const saved = await app.store.getChat(chat.id)
    change(saved, { type: 'add', entry: entry('other') })
    for (let i = 0; i < 12; i++) change(saved, { type: 'add', entry: entry('item' + i) })
    await app.store.saveChat(saved)
    await page.evaluate(draft)
    await page.until("document.querySelector('#memory-status').textContent.includes('复制草稿')")
    await page.evaluate("document.querySelector('#memory-settings').click()")
    await page.until("document.querySelector('#settings-dialog').open")
    await page.evaluate("document.querySelector('#settings-dialog').close()")
    // The toggle in another page reaches the mounted book through presence,
    // without replacing the editor or triggering a server memory write.
    for (const enabled of [true, false]) {
      const response = await fetch(base + '/api/settings', { method: 'PUT', headers, body: JSON.stringify({ memory: { enabled } }) })
      assert.equal(response.status, 200)
      await page.until(`document.querySelector('#memory-on').checked === ${enabled}`)
      assert.equal(await page.evaluate("document.querySelector('.memory-entry textarea').value"), '手写草稿')
    }
    assert.equal(await page.evaluate("document.querySelector('#memory-dialog').open"), true)
    assert.equal(await page.evaluate("document.querySelector('.memory-entry textarea').value"), '手写草稿')
    // Start the next read in the same task. The old close event is delivered
    // asynchronously and must not invalidate this GET.
    await page.evaluate("document.querySelector('#memory-dialog').close(); document.querySelector('#memory-book').click()")
    await page.until("document.querySelectorAll('.memory-entry').length > 10")
    assert.ok(await page.evaluate(`[...document.querySelectorAll('#memory-form > .row.end button')].every(b => b.getBoundingClientRect().bottom <= innerHeight)`))
  } finally { await page.close() }
})

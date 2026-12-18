// 隐藏楼层: which rounds a range of floors touches (web/shared/hide-floors.js), the 只留最近 N 层 remembered with the chat
// and as the last anywhere (POST /api/chats/:id/hide `keep`), and the window, the folded bar and /input in a real
// browser (skipped where there is no Chrome or Edge).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { writeCardPng } from '../server/cards.mjs'
import { cleanHideKeep, floorsIn, floorsOf, hiddenRuns, keepRange, keepToOffer, roundCount, roundsOf, spanRange } from '../web/shared/hide-floors.js'
import { browserPath, openPage } from './browser-page.mjs'

// The chat as the page has it: the opening, then a player's line and a reply a round.
const chatOf = (rounds, { hidden = [], compactedAt = -1 } = {}) => {
  const path = [{ id: 'root', role: 'assistant' }]
  for (let n = 1; n <= rounds; n++) {
    const off = hidden.includes(n)
    path.push({ id: `u${n}`, role: 'user', ...(off ? { hidden: true } : {}) })
    path.push({ id: `a${n}`, role: 'assistant', ...(off ? { hidden: true } : {}) })
  }
  if (compactedAt > 0) path[compactedAt] = { ...path[compactedAt], compaction: { turns: 3 } }
  return path
}

test('floors written as SillyTavern writes them, a range at most a hundred thousand long', () => {
  assert.deepEqual(floorsOf('3'), [3])
  assert.deepEqual(floorsOf('2-4, 7'), [2, 3, 4, 7])
  assert.deepEqual(floorsOf('5 - 6'), [5, 6])
  assert.equal(floorsOf('0-99999999').length, 100001)
  assert.deepEqual(floorsOf(''), [])
})

test('a floor on either side of a round touches the whole round, once; the opening and hidden ones are left', () => {
  const path = chatOf(5, { hidden: [2] })
  // Floors 1–4: rounds 1 and 2 (u1 a1 u2 a2); round 2 is hidden already.
  assert.deepEqual(roundsOf(path, floorsIn([0, 4]), true), { replies: ['a1'], floors: [1, 2], already: 1, skipped: 0 })
  // A span starting on a reply and ending on a player's line still takes those two rounds whole.
  assert.deepEqual(roundsOf(path, floorsIn([6, 7]), true), { replies: ['a3', 'a4'], floors: [5, 8], already: 0, skipped: 0 })
  assert.deepEqual(roundsOf(path, floorsIn([0, 10]), false), { replies: ['a2'], floors: [3, 4], already: 4, skipped: 0 })
  // Past the end: nothing.
  assert.deepEqual(roundsOf(path, [40, 41], true), { replies: [], floors: null, already: 0, skipped: 0 })
})

test('rounds before the last compaction are counted, not changed', () => {
  const path = chatOf(5, { compactedAt: 6 })
  const { replies, skipped } = roundsOf(path, floorsIn([1, 10]), true)
  assert.deepEqual(replies, ['a4', 'a5'])
  assert.equal(skipped, 2)
})

test('只留最近 N 层 and a span, inside the chat', () => {
  const path = chatOf(10) // floors 0–20
  assert.deepEqual(keepRange(path, 10), [1, 10])
  assert.deepEqual(keepRange(path, 0), [1, 20])
  assert.deepEqual(keepRange(path, 19), [1, 1])
  assert.equal(keepRange(path, 20), null)
  assert.equal(keepRange(path, 25), null)
  assert.deepEqual(spanRange(path, 15, 3), [3, 15])
  assert.deepEqual(spanRange(path, 3, 999), [3, 20])
  assert.equal(roundCount(path), 10)
})

test('runs of two hidden rounds or more are folded; one alone is not', () => {
  const path = chatOf(8, { hidden: [1, 2, 3, 5, 7, 8] })
  assert.deepEqual(hiddenRuns(path).map(({ from, to, rounds }) => [from, to, rounds]), [[1, 6, 3], [13, 16, 2]])
  assert.deepEqual(hiddenRuns(path)[0].ids, ['u1', 'a1', 'u2', 'a2', 'u3', 'a3'])
  assert.deepEqual(hiddenRuns(chatOf(3)), [])
})

test('the number kept: whole numbers from 0; the window opens on the chat\'s, else the last anywhere, else 10', () => {
  assert.equal(cleanHideKeep(12), 12)
  assert.equal(cleanHideKeep('7'), 7)
  assert.equal(cleanHideKeep(0), 0)
  for (const bad of [-1, 1.5, 'x', '', null, undefined, 1e9]) assert.equal(cleanHideKeep(bad), null, String(bad))
  assert.equal(keepToOffer(6, 30), 6)
  assert.equal(keepToOffer(null, 30), 30)
  assert.equal(keepToOffer(0, 30), 0)
  assert.equal(keepToOffer(null, null), 10)
})

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64')
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

/** The app on a port of its own with a chat of `rounds` rounds brought in from SillyTavern. */
async function appWithChat(t, rounds) {
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'tavern-hide-floors-'))
  const app = createApp({ dataRoot, proxy: 'off', edition: 'release' })
  const listening = await app.listen({ port: 0 })
  t.after(async () => {
    app.network.stop()
    listening.closeAllConnections?.()
    listening.close()
    await rm(dataRoot, { recursive: true, force: true, maxRetries: 5 })
  })
  const root = `http://127.0.0.1:${listening.address().port}`
  const call = async (pathname, { method = 'GET', body } = {}) => {
    const res = await fetch(`${root}${pathname}`, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: body ? JSON.stringify(body) : undefined })
    return res.json()
  }
  await app.store.saveSettings({ privacyNotice: 1 })
  const card = await call('/api/cards/import', { method: 'POST', body: { filename: 'x.png', data: writeCardPng(PNG, { spec: 'chara_card_v2', spec_version: '2.0', data: { name: '沈念念', description: 'x', first_mes: '雪下了一整夜。', extensions: {} } }).toString('base64') } })
  const row = (mes, user) => ({ name: user ? '小舟' : '沈念念', is_user: user, is_system: false, send_date: 'August 4, 2026 4:35am', mes, extra: {} })
  const rows = [{ user_name: '小舟', character_name: '沈念念', create_date: '2026-08-04@04h35m41s', chat_metadata: {} }, row('雪下了一整夜。', false)]
  for (let n = 1; n <= rounds; n++) rows.push(row(`第${n}句话。`, true), row(`第${n}条回复。`, false))
  const chat = await call('/api/chats/import-sillytavern', { method: 'POST', body: { cardId: card.id, filename: '雪夜.jsonl', text: rows.map(one => JSON.stringify(one)).join('\n') } })
  return { app, root, call, chat }
}

test('keep: remembered with the chat and as the last anywhere; without one nothing is', async t => {
  const { app, call, chat } = await appWithChat(t, 6)
  assert.equal(chat.hideKeep, null)
  const replies = chat.path.filter(node => node.role === 'assistant').slice(1, 3).map(node => node.id)
  let view = await call(`/api/chats/${chat.id}/hide`, { method: 'POST', body: { nodeIds: replies, hidden: true, keep: 8 } })
  assert.equal(view.hideKeep, 8)
  assert.equal(view.path.filter(node => node.hidden).length, 4)
  assert.equal((await app.store.getSettings()).hideKeep, 8)
  // Only remembering (nothing left to hide): still kept.
  view = await call(`/api/chats/${chat.id}/hide`, { method: 'POST', body: { nodeIds: [], hidden: true, keep: 3 } })
  assert.equal(view.hideKeep, 3)
  assert.equal(view.path.filter(node => node.hidden).length, 4)
  // /hide typed (no keep), and a keep that is no number: the kept one stays.
  view = await call(`/api/chats/${chat.id}/hide`, { method: 'POST', body: { nodeIds: replies, hidden: false } })
  view = await call(`/api/chats/${chat.id}/hide`, { method: 'POST', body: { nodeIds: [], hidden: true, keep: -2 } })
  assert.equal(view.hideKeep, 3)
  assert.equal(view.path.filter(node => node.hidden).length, 0)
  assert.equal((await app.store.getSettings()).hideKeep, 3)
  assert.equal((await call(`/api/chats/${chat.id}`)).hideKeep, 3)
})

const typeCommand = text => `(() => {
  const box = document.getElementById('input')
  box.value = ${JSON.stringify(text)}
  box.dispatchEvent(new Event('input', { bubbles: true }))
  document.getElementById('send').click()
})()`
const key = (selector, keyName, extra = {}) => `document.querySelector(${JSON.stringify(selector)}).dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(keyName)}, bubbles: true, ...${JSON.stringify(extra)} }))`

test('the window: opens on 10, moves with the keys, hides with Enter, opens next time on the number used; hidden rounds fold behind a bar (in a browser)', { skip: !browserPath() && 'no Chrome or Edge here', timeout: 180000 }, async t => {
  const { root, call, chat } = await appWithChat(t, 15) // floors 0–30
  // The defaults' 「隐藏旧楼层」 now, and as it was before the window (kept in a player's settings).
  await call('/api/settings', { method: 'PUT', body: { quickReplies: { show: true, items: [
    { label: '隐藏旧楼层', fill: false, text: '/hideold' },
    { label: '旧的隐藏', fill: false, text: '/input default=10 只留最近几层不隐藏？（开场白不算，更早的都不再发给模型） | /hideold {{pipe}}' },
  ] } } })
  const page = await openPage(`${root}/?mute`)
  t.after(() => page.close())
  await page.clickWhen(`[...document.querySelectorAll('li')].find(li => li.textContent.includes('雪夜'))`)
  await page.until(`!document.querySelector('#send').disabled && document.querySelectorAll('#transcript .msg').length >= 31`)

  // `/hideold` typed alone: the window, on 10 (never used before), the latest floor said.
  await page.evaluate(typeCommand('/hideold'))
  const opened = await page.once(`document.querySelector('dialog.hide-floors[open] .hf-number')`, `({ value: document.querySelector('dialog.hide-floors .hf-number').value, latest: document.querySelector('.hf-latest').textContent, preview: document.querySelector('.hf-preview').textContent })`)
  assert.equal(opened.value, '10')
  assert.match(opened.latest, /#30/)
  assert.match(opened.latest, /15 轮/)
  assert.match(opened.preview, /隐藏 10 轮：#1–#20/)
  assert.match(opened.preview, /留下 #21–#30/)
  // ↑ twice and Shift+↓ once: 2 more, 10 fewer.
  await page.evaluate(key('dialog.hide-floors .hf-number', 'ArrowUp'))
  await page.evaluate(key('dialog.hide-floors .hf-number', 'ArrowUp'))
  await page.evaluate(key('dialog.hide-floors .hf-number', 'ArrowDown', { shiftKey: true }))
  const moved = await page.evaluate(`({ value: document.querySelector('dialog.hide-floors .hf-number').value, will: document.querySelectorAll('.hf-strip > i.will').length, button: document.querySelector('dialog.hide-floors .row.end .btn.primary')?.textContent })`)
  assert.equal(moved.value, '2')
  assert.equal(moved.will, 28, 'floors 1–28 striped')
  assert.equal(moved.button, '隐藏 14 轮')
  assert.match(await page.evaluate(`document.querySelector('.hf-preview').textContent`), /留下 #29–#30/)
  // The + button.
  await page.evaluate(`document.querySelector('dialog.hide-floors .hf-step[aria-label="加一"]').click()`)
  assert.equal(await page.evaluate(`document.querySelector('dialog.hide-floors .hf-number').value`), '3')
  // Floor 27 is round 14's player line: the round goes whole, so what stays starts at 29, not 28.
  assert.match(await page.evaluate(`document.querySelector('.hf-preview').textContent`), /#1–#28（第 1–14 轮），留下 #29–#30/)
  // Enter: hidden, the window gone, the number remembered.
  await page.evaluate(key('dialog.hide-floors .hf-number', 'Enter'))
  await page.until(`!document.querySelector('dialog.hide-floors')`)
  await page.until(`document.querySelector('#transcript .hidden-fold')`)
  const view = await call(`/api/chats/${chat.id}`)
  assert.equal(view.hideKeep, 3)
  // Floors 1–27 are rounds 1–13 (floor 27 is round 14's player line: the round goes whole, to floor 28).
  assert.equal(view.path.filter(node => node.hidden).length, 28)
  const fold = await page.evaluate(`({ text: document.querySelector('.hidden-fold-text').textContent, away: document.querySelectorAll('#transcript .msg.fold-away').length, shown: [...document.querySelectorAll('#transcript .msg')].filter(m => m.offsetParent).length })`)
  assert.equal(fold.text, '已隐藏 #1–#28 · 14 轮，不发给模型')
  assert.equal(fold.away, 28)
  assert.equal(fold.shown, 3)
  // 展开: the rounds show (faded), the bar says 收起.
  await page.evaluate(`[...document.querySelectorAll('.hidden-fold button')].find(b => b.textContent === '展开').click()`)
  await page.until(`document.querySelector('.hidden-fold.open') && !document.querySelector('#transcript .msg.fold-away')`)

  // The 快捷回复 「隐藏旧楼层」 (the defaults): the window again, on 3.
  await page.clickWhen(`[...document.querySelectorAll('#qr-bar .qr-btn')].find(b => b.textContent === '隐藏旧楼层')`)
  const again = await page.once(`document.querySelector('dialog.hide-floors[open] .hf-number')`, `({ value: document.querySelector('dialog.hide-floors .hf-number').value, remembered: document.querySelector('.hf-remembered').textContent, preview: document.querySelector('.hf-preview').textContent })`)
  assert.equal(again.value, '3')
  assert.equal(again.remembered, '这个对话上次用的：3')
  assert.match(again.preview, /已经都隐藏了/)
  // The old 「隐藏旧楼层」 (asked with /input): the window too, not the question.
  await page.evaluate(`document.querySelector('dialog.hide-floors .row.end .btn.ghost').click()`)
  await page.until(`!document.querySelector('dialog.hide-floors')`)
  await page.clickWhen(`[...document.querySelectorAll('#qr-bar .qr-btn')].find(b => b.textContent === '旧的隐藏')`)
  assert.equal(await page.once(`document.querySelector('dialog.hide-floors[open] .hf-number')`, `document.querySelector('dialog.hide-floors .hf-number').value`), '3')
  assert.equal(await page.evaluate(`Boolean(document.querySelector('dialog.slash-dialog'))`), false)
  // Keeping more (10): rounds 11–14 are hidden in what stays. Left so unless asked; asked, they come back.
  await page.evaluate(`(() => { const box = document.querySelector('dialog.hide-floors .hf-number'); box.value = '10'; box.dispatchEvent(new Event('input')) })()`)
  const more = await page.evaluate(`({ also: document.querySelector('.hf-also').hidden, label: document.querySelector('.hf-also').textContent, button: document.querySelector('dialog.hide-floors .row.end .btn:last-child').textContent })`)
  assert.deepEqual(more, { also: false, label: '留下的层里隐藏着的 4 轮也放回去，重新发给模型', button: '好' })
  await page.evaluate(`document.querySelector('.hf-also input').click()`)
  const asked = await page.evaluate(`({ preview: document.querySelector('.hf-preview').textContent, back: document.querySelectorAll('.hf-strip > i.back').length, button: document.querySelector('dialog.hide-floors .row.end .btn.primary')?.textContent })`)
  assert.match(asked.preview, /放回 4 轮：#21–#28（第 11–14 轮）/)
  assert.equal(asked.back, 8)
  assert.equal(asked.button, '取消隐藏 4 轮')
  await page.evaluate(`document.querySelector('dialog.hide-floors .row.end .btn.primary').click()`)
  await page.until(`!document.querySelector('dialog.hide-floors')`)
  await page.until(`document.querySelector('.hidden-fold-text')?.textContent === '已隐藏 #1–#20 · 10 轮，不发给模型'`)
  const after = await call(`/api/chats/${chat.id}`)
  assert.equal(after.path.filter(node => node.hidden).length, 20)
  assert.equal(after.hideKeep, 10)
  // 全部取消隐藏 in the window.
  await page.clickWhen(`[...document.querySelectorAll('#qr-bar .qr-btn')].find(b => b.textContent === '隐藏旧楼层')`)
  await page.until(`document.querySelector('dialog.hide-floors[open]')`)
  await page.evaluate(`document.querySelector('dialog.hide-floors .hf-modes [data-mode="show"]').click()`)
  assert.match(await page.evaluate(`document.querySelector('.hf-preview').textContent`), /取消隐藏 10 轮/)
  await page.evaluate(`document.querySelector('dialog.hide-floors .row.end .btn.primary').click()`)
  await page.until(`!document.querySelector('dialog.hide-floors') && !document.querySelector('#transcript .hidden-fold')`)
  assert.equal((await call(`/api/chats/${chat.id}`)).path.filter(node => node.hidden).length, 0)
})

test('/input: Enter answers, a number moves with the arrows, the player\'s answer comes back next time with the latest floor said (in a browser)', { skip: !browserPath() && 'no Chrome or Edge here', timeout: 180000 }, async t => {
  const { root, call, chat } = await appWithChat(t, 6) // floors 0–12
  const page = await openPage(`${root}/?mute`)
  t.after(() => page.close())
  await page.clickWhen(`[...document.querySelectorAll('li')].find(li => li.textContent.includes('雪夜'))`)
  await page.until(`!document.querySelector('#send').disabled && document.querySelectorAll('#transcript .msg').length >= 13`)
  const ask = '/input 隐藏到第几层？ | /hide 1-{{pipe}}'
  await page.evaluate(typeCommand(ask))
  const first = await page.once(`document.querySelector('dialog.slash-dialog[open] input')`, `({ value: document.querySelector('dialog.slash-dialog input').value, note: document.querySelector('.slash-dialog-note')?.textContent, stepper: Boolean(document.querySelector('.slash-dialog-stepper')) })`)
  assert.deepEqual(first, { value: '', note: '最新一层是 #12', stepper: false })
  await page.evaluate(`(() => { const box = document.querySelector('dialog.slash-dialog input'); box.value = '4' })()`)
  await page.evaluate(key('dialog.slash-dialog input', 'Enter'))
  await page.until(`!document.querySelector('dialog.slash-dialog')`)
  await page.until(`document.querySelectorAll('#transcript .msg.hidden-round').length === 4`)
  assert.equal((await call(`/api/chats/${chat.id}`)).path.filter(node => node.hidden).length, 4)

  // The same question again: on 4, a number now (− + and the arrows).
  await page.evaluate(typeCommand(ask))
  const second = await page.once(`document.querySelector('dialog.slash-dialog[open] input')`, `({ value: document.querySelector('dialog.slash-dialog input').value, note: document.querySelector('.slash-dialog-note')?.textContent, stepper: Boolean(document.querySelector('.slash-dialog-stepper')) })`)
  assert.deepEqual(second, { value: '4', note: '最新一层是 #12 · 已填上次的回答', stepper: true })
  await page.evaluate(key('dialog.slash-dialog input', 'ArrowUp', { shiftKey: true }))
  await page.evaluate(key('dialog.slash-dialog input', 'ArrowDown'))
  assert.equal(await page.evaluate(`document.querySelector('dialog.slash-dialog input').value`), '13')
  // Esc-like: 取消 leaves the chat as it was, and the answer kept is still 4.
  await page.evaluate(`[...document.querySelectorAll('dialog.slash-dialog button')].find(b => b.textContent === '取消').click()`)
  await sleep(300)
  assert.equal((await call(`/api/chats/${chat.id}`)).path.filter(node => node.hidden).length, 4)
  await page.evaluate(typeCommand(ask))
  assert.equal(await page.once(`document.querySelector('dialog.slash-dialog[open] input')`, `document.querySelector('dialog.slash-dialog input').value`), '4')
})

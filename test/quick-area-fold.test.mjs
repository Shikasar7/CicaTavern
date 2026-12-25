// The buttons over the input box fold away (the player's ask, 2026-12-08: 「下方一排QR希望可以隐藏/展开，最后有丝滑的动效」):
// 快捷回复 and the script buttons behind one handle at their right end, a small pill 「快捷按钮 · N」 while folded, kept
// on this device across a reload, the chat read to its bottom kept there, and no easing for who asked for less motion.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { writeCardPng } from '../server/cards.mjs'
import { browserPath, openPage } from './browser-page.mjs'

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64')

test('快捷按钮 fold and open with a handle, kept across a reload, the chat kept at its bottom (in a browser, a phone)', { skip: !browserPath() && 'no Chrome or Edge here' }, async t => {
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'tavern-quick-fold-'))
  const app = createApp({ dataRoot, proxy: 'off', edition: 'release' })
  const listening = await app.listen({ port: 0 })
  t.after(async () => {
    app.network.stop()
    listening.closeAllConnections?.()
    listening.close()
    await rm(dataRoot, { recursive: true, force: true, maxRetries: 5 })
  })
  const root = `http://127.0.0.1:${listening.address().port}`
  const call = async (pathname, { method = 'GET', body } = {}) => (await fetch(`${root}${pathname}`, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: body ? JSON.stringify(body) : undefined })).json()
  await app.store.saveSettings({ privacyNotice: 1, quickReplies: { show: true, items: [{ id: 'a', label: '继续', text: '继续', fill: false }, { id: 'b', label: '写总结', text: '总结一下', fill: true }, { id: 'c', label: '换个说法', text: '换个说法', fill: true }] } })
  // A greeting long enough for the chat to scroll.
  const long = Array.from({ length: 60 }, (_, i) => `第 ${i + 1} 段：雨还在下，巷子尽头的灯一盏盏亮起来。`).join('\n\n')
  const card = await call('/api/cards/import', { method: 'POST', body: { filename: 'x.png', data: writeCardPng(PNG, { spec: 'chara_card_v2', spec_version: '2.0', data: { name: '雨巷', description: 'x', first_mes: long, extensions: {} } }).toString('base64') } })
  await call('/api/chats', { method: 'POST', body: { cardId: card.id, greetingIndex: 0 } })

  const page = await openPage(`${root}/?mute`, { width: 390, height: 844 })
  t.after(() => page.close())
  await page.until("document.querySelectorAll('#quick-area:not([hidden]) .qr-btn:not(.qr-edit-open)').length === 3 && document.querySelector('#transcript .msg')")
  const toggle = '#quick-area .quick-area-toggle'
  const open = await page.evaluate(`(() => { const b = document.querySelector('${toggle}'); return { expanded: b.getAttribute('aria-expanded'), label: b.getAttribute('aria-label'), text: b.textContent.trim(), easing: getComputedStyle(document.querySelector('.quick-area-body')).transitionDuration } })()`)
  assert.deepEqual({ ...open, easing: undefined }, { expanded: 'true', label: '收起快捷按钮', text: '', easing: undefined }, 'open by default: a slim handle')
  assert.match(open.easing, /0\.24s/, 'the fold is eased')
  // The chevron: ∨ while open (they fold down), ∧ when folded (they come up); the path drawn is ∧.
  const CHEVRON = "getComputedStyle(document.querySelector('.quick-area-chevron svg')).transform"
  assert.notEqual(await page.evaluate(CHEVRON), 'none', 'open: turned to point down')

  // Read to the bottom, folded: the pill, the buttons gone, still at the bottom once it has settled.
  const BOTTOM = "(b => b.scrollHeight - b.scrollTop - b.clientHeight <= 8)(document.getElementById('transcript'))"
  await page.until(`(() => { const b = document.getElementById('transcript'); b.scrollTop = b.scrollHeight; return b.scrollHeight > b.clientHeight + 200 && ${BOTTOM} })()`)
  await page.click(toggle)
  const folded = await page.until(`(() => { const area = document.getElementById('quick-area'); const body = document.querySelector('.quick-area-body'); if (!area.classList.contains('folded') || body.getBoundingClientRect().height > 0.5 || getComputedStyle(document.querySelector('.quick-area-inner')).visibility !== 'hidden') return null; const b = document.querySelector('${toggle}').getBoundingClientRect(); const a = area.getBoundingClientRect(); return JSON.stringify({ expanded: document.querySelector('${toggle}').getAttribute('aria-expanded'), label: document.querySelector('${toggle}').getAttribute('aria-label'), text: document.querySelector('${toggle}').textContent.trim(), height: Math.round(b.height), right: Math.round(a.right - b.right), visible: getComputedStyle(document.querySelector('.quick-area-inner')).visibility }) })()`)
  assert.deepEqual(JSON.parse(folded), { expanded: 'false', label: '展开快捷按钮', text: '快捷按钮 · 3', height: 28, right: 0, visible: 'hidden' })
  await new Promise(resolve => setTimeout(resolve, 500))
  assert.ok(await page.evaluate(BOTTOM), 'the chat stays at its bottom as the area folds')
  assert.equal(await page.evaluate(CHEVRON), 'none', 'folded: points up')

  // Kept on this device: folded again after a reload.
  // The old document is already folded and ready. Never let it satisfy the
  // post-reload check; read the new document's label in the same evaluation.
  await page.evaluate('document.documentElement.dataset.beforeReload = "yes"; setTimeout(() => location.reload(), 0)')
  const label = await page.once(
    "!document.documentElement.dataset.beforeReload && document.readyState === 'complete' && document.documentElement.dataset.edition && document.querySelector('#quick-area:not([hidden]).folded .quick-area-toggle') && document.querySelector('#transcript .msg')",
    `document.querySelector('${toggle}').textContent.trim()`,
  )
  assert.equal(label, '快捷按钮 · 3')

  // Opened again from the bottom: the buttons back, the chat at its bottom.
  await page.until(`(() => { const b = document.getElementById('transcript'); b.scrollTop = b.scrollHeight; return ${BOTTOM} })()`)
  await page.click(toggle)
  await page.until("!document.getElementById('quick-area').classList.contains('folded') && document.querySelector('.qr-btn').getBoundingClientRect().height >= 27")
  await new Promise(resolve => setTimeout(resolve, 500))
  assert.ok(await page.evaluate(BOTTOM), 'the chat stays at its bottom as the area opens')
  assert.equal(await page.evaluate(`document.querySelector('${toggle}').getAttribute('aria-expanded')`), 'true')
  if (process.env.SCREENSHOTS) await writeFile(path.join(process.env.SCREENSHOTS, 'quick-area-open.png'), await page.screenshot())
  // What the app says at the bottom of a phone's page keeps off the input and 发送 (here: a turn that cannot be sent).
  await page.evaluate("window.fetch = () => Promise.reject(new Error('断开了')); document.querySelector('.qr-btn').click()")
  await page.until("!document.getElementById('toast').hidden")
  await new Promise(resolve => setTimeout(resolve, 400))
  const above = async () => {
    const [said, input] = await page.evaluate("['toast', 'composer'].map(id => { const r = document.getElementById(id).getBoundingClientRect(); return [Math.round(r.top), Math.round(r.bottom)] })")
    assert.ok(said[1] <= input[0] && said[1] > input[0] - 20, `the message ends at ${said[1]}, the input begins at ${input[0]}`)
  }
  await above()
  // The input grows and the page gets shorter (the keyboard) while it shows.
  await page.evaluate("(() => { const i = document.getElementById('input'); i.value = '写着\\n写着\\n写着\\n写着'; i.dispatchEvent(new Event('input', { bubbles: true })) })()")
  await page.resize(390, 700)
  await new Promise(resolve => setTimeout(resolve, 400))
  assert.equal(await page.evaluate("document.getElementById('toast').hidden"), false)
  await above()
  await page.evaluate("(() => { const i = document.getElementById('input'); i.value = ''; i.dispatchEvent(new Event('input', { bubbles: true })) })()")
  await page.resize(390, 844)
  await page.click(toggle)
  await page.until("document.querySelector('.quick-area-body').getBoundingClientRect().height < 0.5")
  if (process.env.SCREENSHOTS) await writeFile(path.join(process.env.SCREENSHOTS, 'quick-area-folded.png'), await page.screenshot())

  // Less motion asked for: no easing.
  await page.media([{ name: 'prefers-reduced-motion', value: 'reduce' }])
  assert.equal(await page.evaluate("getComputedStyle(document.querySelector('.quick-area-body')).transitionDuration.split(',').every(one => parseFloat(one) < 0.01)"), true)
})

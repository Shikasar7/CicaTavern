// 用量与缓存's filters on the page: a pick narrows what is drawn, 用途 is remembered, 清除筛选 takes them all off, and
// the row fits a phone.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { browserPath, openPage } from './browser-page.mjs'

const skip = browserPath() ? false : 'no Chrome or Edge on this machine'
const now = Date.now()
const turn = (i, more) => ({ type: 'turn', at: now - i * 1000, chatId: 'c1', chatTitle: '茶馆 · 雨天', cardId: 'k1', model: 'p/writer', input: 3000 + i * 40, cacheRead: 40000 - i * 500, cacheWrite: 0, output: 300, cost: null, firstTokenMs: 900, totalMs: 4000, forked: false, ...more })

test('the usage window is narrowed by 用途, model, card and chat', { skip, timeout: 90000 }, async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'cica-usage-'))
  const app = createApp({ dataRoot: root, proxy: 'off', edition: 'release' })
  const server = await app.listen({ port: 0 })
  let page
  t.after(async () => {
    await page?.close()
    app.network?.stop()
    server.closeAllConnections?.()
    await new Promise(done => server.close(done))
    await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  })
  await app.store.saveSettings({ privacyNotice: 1 })
  const lines = []
  for (let i = 24; i > 0; i--) lines.push(i % 2 ? turn(i, { kind: 'plugin', input: 1500, cacheRead: 0, firstTokenMs: null, model: 'p/small' }) : turn(i, i > 18 ? { chatId: 'c2', chatTitle: '一段名字特别特别长、手机上肯定放不下的对话标题', cardId: 'k2' } : {}))
  await writeFile(path.join(root, 'usage.jsonl'), lines.map(one => `${JSON.stringify(one)}\n`).join(''))

  page = await openPage(`http://127.0.0.1:${server.address().port}/?mute`)
  await page.media([{ name: 'prefers-reduced-motion', value: 'reduce' }])
  // As a person picks: the value set, and the change told.
  const pick = (key, value) => page.evaluate(`{ const one = document.querySelector('[data-filter=${key}]'); one.value = ${JSON.stringify(value)}; one.dispatchEvent(new Event('change', { bubbles: true })) }`)
  const bars = n => page.until(`document.querySelectorAll('#usage-body .chart-card svg')[0]?.querySelectorAll('.hit').length === ${n}`)
  const options = key => page.evaluate(`[...document.querySelector('[data-filter=${key}]').options].map(one => one.textContent)`)
  // Pressed until it answers: the button is in the page before the app's scripts have run.
  const open = () => page.until("!window.before && document.querySelector('#open-usage') && (document.querySelector('#usage-dialog').open || (document.querySelector('#open-usage').click(), document.querySelector('#usage-dialog').open))")
  await open()
  await bars(24)
  assert.deepEqual(await options('kind'), ['全部调用', '正文（12 次）', '插件和卡片界面（12 次）'])
  assert.equal(await page.evaluate("getComputedStyle(document.querySelector('[data-filter-clear]')).display"), 'none')

  await pick('kind', '=story')
  await bars(12)
  assert.deepEqual(await options('model'), ['全部模型', 'p/writer（12 次）'])
  assert.match(await page.evaluate("document.querySelector('#usage-body .tile-sub').textContent"), /^\d+ 次/)
  assert.notEqual(await page.evaluate("getComputedStyle(document.querySelector('[data-filter-clear]')).display"), 'none')
  await pick('chat', '=c2')
  await bars(3)
  // Another card: the chat picked before is not one of its.
  await pick('card', '=k1')
  await bars(9)
  assert.equal(await page.evaluate("document.querySelector('[data-filter=chat]').value"), 'all')

  // 用途 stays over a new start of the page; the rest does not.
  await page.evaluate('window.before = true')
  await page.cdp('Page.reload', {})
  await open()
  await bars(12)
  assert.deepEqual(await page.evaluate("[...document.querySelectorAll('[data-filter]')].map(one => one.value)"), ['=story', 'all', 'all', 'all'])

  // A phone: the four in two rows, nothing past the window's edge, big enough for a finger.
  await page.cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true })
  await page.until('innerWidth === 390')
  const boxes = await page.evaluate("[...document.querySelectorAll('[data-filter]')].map(one => one.getBoundingClientRect()).map(box => [Math.round(box.top), box.right <= innerWidth, box.height >= 44])")
  assert.equal(new Set(boxes.map(box => box[0])).size, 2)
  assert.ok(boxes.every(box => box[1] && box[2]), JSON.stringify(boxes))
  assert.equal(await page.evaluate("(box => box.scrollWidth <= box.clientWidth)(document.querySelector('#usage-dialog'))"), true)

  // A tablet with 查看每轮数据表 open: its columns scroll in their card, not the window sideways.
  await page.cdp('Emulation.setDeviceMetricsOverride', { width: 768, height: 1000, deviceScaleFactor: 1, mobile: true })
  await page.until('innerWidth === 768')
  await page.click('[data-filter-clear]')
  await bars(24)
  await page.evaluate("document.querySelector('.turn-table').open = true")
  assert.equal(await page.evaluate("(box => box.scrollWidth <= box.clientWidth)(document.querySelector('#usage-dialog'))"), true)
  assert.equal(await page.evaluate("localStorage.getItem('cicatavern.usageKind')"), null)
})

// The record of which workshop plugins wrote into chats, read again when the page comes back (第十一次复核 Z4): when it
// cannot be read (a phone just woken, its network not back), every page of every chat was held and drawn again, though no
// plugin was ever installed (the release check on 7dbcef5). Now only when someone could have written: none installed and
// none on record, the record stays as it was and nothing is held.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { writeCardPng } from '../server/cards.mjs'
import { browserPath, openPage } from './browser-page.mjs'

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64')
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

test('no plugin installed: the record unreadable when the page comes back holds no page (in a browser)', { skip: !browserPath() && 'no Chrome or Edge here' }, async t => {
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'tavern-writers-'))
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
  await app.store.saveSettings({ privacyNotice: 1 })
  const page0 = '<html><body><div class="pg">状态栏</div><script>parent.postMessage({ran:1},"*")</script></body></html>'
  const card = await call('/api/cards/import', { method: 'POST', body: { filename: 'x.png', data: writeCardPng(PNG, { spec: 'chara_card_v2', spec_version: '2.0', data: { name: '卡', description: 'x', first_mes: page0, extensions: {} } }).toString('base64') } })
  const chat = await call('/api/chats', { method: 'POST', body: { cardId: card.id, greetingIndex: 0 } })
  await call(`/api/chats/${chat.id}`, { method: 'PUT', body: { title: '写入者对话' } })

  const page = await openPage(`${root}/?mute`)
  t.after(() => page.close())
  // The chat opened, and read once its page has loaded (it said its height) or is drawn with its scripts off.
  await page.clickWhen(`[...document.querySelectorAll('li')].find(li => li.textContent.includes('写入者对话'))`)
  const FRAMES = `[...document.querySelectorAll('#transcript iframe.card-frame')].map(frame => ({ off: 'scriptsOff' in frame.dataset }))`
  const before = await page.once("document.querySelector('#transcript iframe.card-frame[data-loaded], #transcript iframe.card-frame[data-scripts-off]')", FRAMES)
  assert.ok(before.length >= 1 && before.every(one => !one.off), JSON.stringify(before))

  // The settings cannot be read (the network not back), and the page comes back to the front.
  await page.evaluate(`(() => {
    const real = window.fetch
    window.fetch = (url, ...rest) => String(url).includes('/api/settings') ? (window.__settingsAsked = true, Promise.reject(new TypeError('Failed to fetch'))) : real(url, ...rest)
    document.dispatchEvent(new Event('visibilitychange'))
  })()`)
  // Once the page has asked (and failed), a while for it to draw anything again; then nothing held.
  await page.until('window.__settingsAsked')
  await sleep(2000)
  const after = await page.evaluate(FRAMES)
  assert.ok(after.length >= 1 && after.every(one => !one.off), `pages held though nobody could have written: ${JSON.stringify(after)}`)
  assert.equal(await page.evaluate(`document.body.textContent.includes('没能读到哪些插件写过内容')`), false)
})

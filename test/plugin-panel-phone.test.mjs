// The plugins' panels where the right column is a drawer (web/plugins.js showEntry, web/app.js openPanelsDrawer): a button
// in the top bar and one in the visual novel's menu open the same panels, their frames not loaded again; a plugin the
// player just clicked in may bring its own out.
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { PLUGIN_FORMAT } from '../server/plugins.mjs'
import { browserPath, openPage } from './browser-page.mjs'

test('on a phone the panels have a way in of their own', { skip: browserPath() ? false : 'no Chrome or Edge on this machine', timeout: 90000 }, async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'cica-panel-phone-'))
  const app = createApp({ dataRoot: root, proxy: 'off', edition: 'release' })
  const server = await app.listen({ port: 0 })
  const base = `http://127.0.0.1:${server.address().port}`
  let page
  t.after(async () => {
    await page?.close()
    app.network?.stop()
    server.closeAllConnections?.()
    await new Promise(done => server.close(done))
    await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  })
  await app.store.saveSettings({ privacyNotice: 1 })
  const send = async (url, body, method = 'POST') => {
    const answer = await fetch(base + url, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: JSON.stringify(body) })
    const json = await answer.json()
    assert.ok(answer.ok, `${url}: ${json.error}`)
    return json
  }
  const upload = (url, json) => send(url, { filename: 'x.json', data: Buffer.from(JSON.stringify(json)).toString('base64') })
  const card = await upload('/api/cards/import', { spec: 'chara_card_v2', data: { name: '手机卡', first_mes: '你好，掌柜的。', extensions: {} } })
  await send('/api/chats', { cardId: card.id })
  const html = name => `<p>${name}</p><button id="close" onclick="CicaTavern.panel.close()">关</button><button id="retitle" onclick="CicaTavern.panel.setTitle('新消息')">改</button>
    <script>parent.postMessage({ panelBorn: '${name}' }, '*'); CicaTavern.events.on('panel.change', event => parent.postMessage({ panelTold: [event.open, event.by] }, '*'))
    addEventListener('message', event => { if (event.data?.openIt) CicaTavern.panel.open() })</` + 'script>'
  const make = async name => {
    const plugin = await upload('/api/plugins/import', { format: PLUGIN_FORMAT, version: 1, name, about: '', scripts: [], pages: { panel: { title: name, html: html(name) } } })
    await send(`/api/plugins/${plugin.id}`, { on: true }, 'PUT')
  }
  await make('随身通讯器')

  page = await openPage('about:blank')
  const size = (width, height) => page.cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: true })
  await size(375, 760)
  await page.cdp('Page.addScriptToEvaluateOnNewDocument', { source: "window.born = []; window.told = []; addEventListener('message', e => { if (e.data?.panelBorn) born.push(e.data.panelBorn); if (e.data?.panelTold) told.push(e.data.panelTold) })" })
  await page.cdp('Page.navigate', { url: base + '/?mute' })
  // Still for a while: a drawer may take a moment to start.
  const settled = () => page.evaluate(`(async () => {
    const at = () => { const { left, top, width, height } = document.querySelector('#right').getBoundingClientRect(); return [left, top, width, height].join() }
    for (let last = at(), still = 0; still < 5;) {
      await new Promise(done => setTimeout(done, 100))
      const next = at()
      still = next === last ? still + 1 : 0
      last = next
    }
  })()`)
  const shot = async name => {
    if (!process.env.SCREENSHOTS) return
    await mkdir(process.env.SCREENSHOTS, { recursive: true })
    await writeFile(path.join(process.env.SCREENSHOTS, `${name}.png`), Buffer.from((await page.cdp('Page.captureScreenshot')).data, 'base64'))
  }
  const state = async () => JSON.parse(await page.evaluate(`(() => {
    const pane = document.querySelector('#right'), box = pane.getBoundingClientRect(), button = document.querySelector('#plugin-panels-open')
    const seen = node => Boolean(node) && node.getClientRects().length > 0 && getComputedStyle(node).visibility === 'visible'
    return JSON.stringify({ out: seen(pane), box: [box.left, box.top, box.right, box.bottom].map(Math.round), status: seen(document.querySelector('#state-view')), panels: [...document.querySelectorAll('.plugin-panel-body')].map(seen), entry: seen(button) && button.textContent, expanded: button.getAttribute('aria-expanded') })
  })()`))
  await page.clickWhen("document.querySelector('#toggle-left')")
  await page.clickWhen("[...document.querySelectorAll('#card-list li')].find(li => li.textContent.includes('手机卡'))")
  await page.until('born.length === 1')
  await settled()

  // One plugin: its panel's title on the button; a sheet at the foot of the page with the panel alone in it.
  assert.deepEqual(await state().then(({ out, entry, expanded }) => [out, entry, expanded]), [false, '随身通讯器', 'false'])
  const inWindow = await page.evaluate("(() => { const box = document.querySelector('#plugin-panels-open').getBoundingClientRect(); return box.left >= 0 && box.right <= innerWidth })()")
  assert.ok(inWindow, 'in view without scrolling the row')
  await page.click('#plugin-panels-open')
  await settled()
  let now = await state()
  assert.deepEqual([now.out, now.status, now.panels, now.expanded], [true, false, [true], 'true'])
  assert.deepEqual([now.box[0], now.box[2], now.box[3]], [0, 375, 760])
  assert.ok(now.box[1] > 100, 'a sheet, not the whole page')
  await shot('phone')
  await page.click('#fold-right')
  await settled()
  assert.equal((await state()).out, false)

  // Folded before: opened by the player it is unfolded, and its frame hears so.
  await page.evaluate("document.querySelector('.plugin-panel .panel-tools .btn').click()")
  await page.until('told.length === 1')
  await page.click('#plugin-panels-open')
  await page.until('told.length === 2')
  assert.deepEqual(JSON.parse(await page.evaluate('JSON.stringify(told)')), [[false, 'player'], [true, 'player']])
  await settled()
  const box = async () => JSON.parse(await page.evaluate("JSON.stringify((({ left, top }) => [left, top])(document.querySelector('.plugin-panel-body iframe').getBoundingClientRect()))"))
  const tap = async (x, y) => { for (const type of ['mousePressed', 'mouseReleased']) await page.cdp('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 }) }
  // Its two buttons: under the paragraph (0–50 px), side by side.
  let [left, top] = await box()
  const row = 60
  await tap(left + 50, top + row)
  await page.until("document.querySelector('#plugin-panels-open').textContent === '新消息'", 5000)
  await tap(left + 15, top + row)
  await page.until('told.length === 3', 5000)
  await settled()
  assert.equal((await state()).out, false, 'the last one open closed by the plugin: the sheet goes')

  // panel.open() from a plugin the player just clicked in brings it out; of its own accord it only unfolds.
  const askOpen = () => page.evaluate("document.querySelector('.plugin-panel-body iframe').contentWindow.postMessage({ openIt: 1 }, '*')")
  await askOpen()
  await page.until('told.length === 4', 5000)
  await settled()
  assert.equal((await state()).out, true)
  await page.evaluate("document.querySelector('#scrim').click(); document.querySelector('.plugin-panel .panel-tools .btn').click(); document.activeElement.blur()")
  await page.until('told.length === 5', 5000)
  await askOpen()
  await page.until('told.length === 6', 5000)
  await settled()
  assert.equal((await state()).out, false)

  // The right column's own button still opens all of it, from the side.
  await page.click('#toggle-right')
  await settled()
  now = await state()
  assert.deepEqual([now.out, now.status, now.box[1], now.expanded], [true, true, 0, 'false'])
  // Clicked in there, a plugin that asks for its panel does not turn the column into the sheet.
  ;[left, top] = await box()
  await tap(left + 150, top + 20)
  await askOpen()
  await settled()
  now = await state()
  assert.deepEqual([now.out, now.status, now.box[1]], [true, true, 0])
  await page.evaluate("document.querySelector('#scrim').click()")

  // The visual novel on a phone on its side has no top bar: the button in its menu.
  assert.equal(await page.evaluate('born.length'), 1, 'never loaded again')
  await make('记事')
  await page.cdp('Page.navigate', { url: base + '/?mute&again' })
  await page.until("document.querySelector('#toggle-left')")
  await page.clickWhen("document.querySelector('#toggle-left')")
  await page.clickWhen("[...document.querySelectorAll('#card-list li')].find(li => li.textContent.includes('手机卡'))")
  // The chat chosen puts the drawers away as it opens: only then the button, or its sheet goes with them.
  await page.until("born.length === 2 && !document.querySelector('.app').classList.contains('show-left')", 15000)
  assert.equal((await state()).entry, '插件 2')
  await page.evaluate("document.documentElement.dataset.style = 'glass'")
  await page.click('#plugin-panels-open')
  await settled()
  now = await state()
  assert.deepEqual([now.panels, now.box[3]], [[true, true], 752], 'the glass look: a sheet at the foot too')
  await shot('phone-glass')
  await page.click('#fold-right')
  await page.evaluate('delete document.documentElement.dataset.style')
  await size(760, 360)
  await page.evaluate("import('/vn.js').then(() => document.querySelector('#vn-toggle').click())")
  await page.until("document.querySelector('.stage.vn-on')")
  // What it asks on the way in: none of it.
  await page.until("(() => { const ask = document.querySelector('dialog[open]'); if (ask) { ask.close(); return false } return [...document.querySelectorAll('.vn-btn')].some(b => b.textContent.startsWith('游戏')) })()", 10000)
  await page.evaluate("[...document.querySelectorAll('.vn-btn')].find(b => b.textContent.startsWith('游戏')).click()")
  await page.until("[...document.querySelectorAll('.vn-btn')].some(b => b.textContent === '插件' && b.getClientRects().length)", 5000)
  await page.evaluate("[...document.querySelectorAll('.vn-btn')].find(b => b.textContent === '插件').click()")
  await settled()
  now = await state()
  assert.deepEqual([now.out, now.status, now.panels, now.box[1], now.box[3]], [true, false, [true, true], 0, 360])
  await shot('phone-vn-side')

  // Where the right column has its own place: no button.
  await page.evaluate("document.querySelector('#scrim').click()")
  await size(1280, 760)
  await settled()
  assert.equal((await state()).entry, false, 'beside the story the column is there to see')
})

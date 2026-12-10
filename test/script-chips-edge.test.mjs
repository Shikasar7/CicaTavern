// The script windows put away lie behind a slim tab at the edge of the screen (the player's ask, 2026-12-10: 「能否让它
// 可以折叠到屏幕边缘，再点一下才展开」): shown a moment as the window goes, then only the tab; a tap slides their names
// out, a tap elsewhere puts them back, a name opens its window; dragged along the edge or to the other one, kept on this
// device. The real app on a phone's screen, with fingers.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { writeCardPng } from '../server/cards.mjs'
import { browserPath, openPage } from './browser-page.mjs'

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64')
const PANEL = "const box = document.createElement('div'); box.style.cssText = 'padding: 12px; background: #eee; color: #222'; box.textContent = '外置状态栏：体力 80'; document.body.append(box)"

test('a script window put away: a slim tab at the edge, its name out with a tap, dragged to the other edge (in a browser, a phone)', { skip: !browserPath() && 'no Chrome or Edge here', timeout: 180000 }, async t => {
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'tavern-chips-edge-'))
  const app = createApp({ dataRoot, proxy: 'off', edition: 'release' })
  const listening = await app.listen({ port: 0 })
  t.after(async () => {
    app.network.stop()
    listening.closeAllConnections?.()
    listening.close()
    await rm(dataRoot, { recursive: true, force: true, maxRetries: 5 })
  })
  const root = `http://127.0.0.1:${listening.address().port}`
  const call = async (pathname, body) => (await fetch(`${root}${pathname}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: JSON.stringify(body) })).json()
  await app.store.saveSettings({ privacyNotice: 1 })
  const long = Array.from({ length: 40 }, (_, i) => `第 ${i + 1} 段：雨还在下，巷子尽头的灯一盏盏亮起来，檐下的人收了伞，往里让了让。`).join('\n\n')
  const card = await call('/api/cards/import', { filename: 'x.png', data: writeCardPng(PNG, { spec: 'chara_card_v2', spec_version: '2.0', data: { name: '雨巷尽头的旧书店与猫', description: 'x', first_mes: long, extensions: { tavern_helper: { scripts: [
    { type: 'script', enabled: true, name: '外置状态栏', id: 'a', content: PANEL, button: { enabled: true, buttons: [] } },
    { type: 'script', enabled: true, name: '地图', id: 'b', content: 'window.map = 1', button: { enabled: true, buttons: [] } },
  ] } } } }).toString('base64') })
  await call('/api/chats', { cardId: card.id, greetingIndex: 0 })

  const page = await openPage(`${root}/?mute`, { width: 390, height: 844 })
  t.after(() => page.close())
  await page.cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true })
  await page.cdp('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 })
  const shoot = async name => process.env.SCREENSHOTS && writeFile(path.join(process.env.SCREENSHOTS, `${name}.png`), await page.screenshot())
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
  const touch = (type, x, y) => page.cdp('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] })
  const tap = async (x, y) => { await touch('touchStart', x, y); await touch('touchEnd') }
  const middle = async selector => JSON.parse(await page.until(`(() => { const b = document.querySelector('${selector}')?.getBoundingClientRect(); return b?.width ? JSON.stringify({ x: b.x + b.width / 2, y: b.y + b.height / 2, left: b.left, right: b.right, top: b.top, bottom: b.bottom, width: b.width }) : null })()`))
  const tapOn = async selector => { const at = await middle(selector); await tap(at.x, at.y) }
  const TAB = '.script-chips:not([hidden]) .script-chips-tab'
  const CHIP = '.script-chips .script-chip'
  const isOut = "getComputedStyle(document.querySelector('.script-chips-list')).visibility === 'visible' && getComputedStyle(document.querySelector('.script-chips-list')).opacity === '1'"
  const isIn = "document.querySelector('.script-chips:not([hidden]):not(.out)') && getComputedStyle(document.querySelector('.script-chips-list')).visibility === 'hidden' && document.querySelector('.script-chips-list').inert"

  // The panel the script drew by itself, put away: its name a moment, then only the tab, flush with the edge.
  await page.until("document.querySelector('.script-layer.open.docked')")
  await page.clickWhen("[...document.querySelectorAll('.script-window-tools button')].find(b => b.textContent === '收起')")
  await page.until("document.querySelector('.script-chips.out:not([hidden])')")
  await page.until(isIn)
  await shoot('chips-in')
  const tab = await middle(TAB)
  assert.equal(Math.round(tab.right), 390, 'at the edge of the screen')
  assert.ok(tab.width <= 20, `slim: ${tab.width}`)
  const composer = await middle('#composer')
  assert.ok(tab.bottom <= composer.top, 'above the input box')
  assert.equal(await page.evaluate(`document.querySelector('${TAB}').getAttribute('aria-expanded')`), 'false')
  assert.match(await page.evaluate(`document.querySelector('${TAB}').getAttribute('aria-label')`), /雨巷尽头的旧书店与猫/)

  // A tap: the name, all of it on the screen. A tap in the story: back in.
  await tapOn(TAB)
  await page.until(isOut)
  await wait(300)
  await shoot('chips-out')
  const chip = await middle(CHIP)
  assert.ok(chip.left >= 0 && chip.right <= tab.left, 'beside the tab, inside the screen')
  assert.equal(await page.evaluate(`document.querySelector('${TAB}').getAttribute('aria-expanded')`), 'true')
  await tap(120, 300)
  await page.until(isIn)

  // The tab again puts them back too; then the name opens the window and the tab goes.
  await tapOn(TAB)
  await page.until(isOut)
  await tapOn(TAB)
  await page.until(isIn)
  await tapOn(TAB)
  await page.until(isOut)
  await wait(300)
  await tapOn(CHIP)
  await page.until("document.querySelector('.script-layer.open.docked') && document.querySelector('.script-chips').hidden")
  await page.clickWhen("[...document.querySelectorAll('.script-window-tools button')].find(b => b.textContent === '收起')")
  await page.until(isIn)

  // Dragged up and over to the left edge: there, not opened by the drag, its names opening inward; kept after a reload.
  const drag = async (from, to) => {
    await touch('touchStart', from.x, from.y)
    for (let i = 1; i <= 8; i++) await touch('touchMove', from.x + (to.x - from.x) * i / 8, from.y + (to.y - from.y) * i / 8)
    await touch('touchEnd')
  }
  await drag(tab, { x: 40, y: 220 })
  const moved = await middle(TAB)
  assert.equal(Math.round(moved.left), 0, 'at the left edge')
  assert.ok(Math.abs(moved.y - 220) < 4, `where it was let go: ${moved.y}`)
  assert.ok(await page.until(isIn), 'a drag is not a tap')
  assert.equal(JSON.parse(await page.evaluate("localStorage.getItem('agentTavernScriptChips')")).side, 'left')
  await page.evaluate('setTimeout(() => location.reload(), 0)')
  await wait(500)
  await page.until(isIn)
  const after = await middle(TAB)
  assert.deepEqual([Math.round(after.left), Math.round(after.top)], [0, Math.round(moved.top)])
  await tapOn(TAB)
  await page.until(isOut)
  await wait(300)
  await shoot('chips-left')
  const inward = await middle(CHIP)
  assert.ok(inward.left >= after.right && inward.right <= 390)

  // Dragged back to where it started: it follows the input box again.
  await tap(200, 500)
  await page.until(isIn)
  await drag(after, { x: 380, y: tab.y })
  assert.equal(await page.evaluate("localStorage.getItem('agentTavernScriptChips')"), null)
  assert.equal(Math.round((await middle(TAB)).right), 390)

  // A place kept from before the tab (the chips' own x and y): the nearer edge, at that height.
  await page.evaluate("localStorage.setItem('agentTavernScriptChips', JSON.stringify({ x: 8, y: 300 })); setTimeout(() => location.reload(), 0)")
  await wait(500)
  await page.until(isIn)
  const older = await middle(TAB)
  assert.deepEqual([Math.round(older.left), Math.round(older.top)], [0, 300])
})

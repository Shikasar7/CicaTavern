// A docked script window and the side panes where they are drawers (a phone, a narrow window): a drawer pulled out lies
// over the docked window, so what is in it can be pressed (a plugin's panel had its buttons under the plugin's own
// docked window, 2026-12-22), and the window is over the page again once the drawer is in. The big window opened from
// the drawer, and the docked one beside panes that are columns, stay on top. The real app and a plugin with a script
// and a panel, clicked with the mouse.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { browserPath, openPage } from './browser-page.mjs'

const encoded = value => Buffer.from(JSON.stringify(value)).toString('base64')
const PLUGIN = {
  format: 'cicatavern-plugin',
  version: 1,
  name: '工作台',
  scripts: [{ type: 'script', enabled: true, name: '工作台', id: 'bench', content: "const box = document.createElement('div'); box.style.cssText = 'padding: 12px; background: #eee; color: #222'; box.textContent = '工作台的界面'; document.body.append(box)", button: { enabled: true, buttons: [] } }],
  pages: { panel: { title: '工作台面板', html: '<style>body { margin: 0 } button { display: block; width: 100%; height: 60px }</style><button onclick="CicaTavern.scriptWindow.open({ size: \'big\' })">打开工作台</button>' } },
}

test('a docked script window: under a drawer pulled out, over the page again after (in a browser)', { skip: !browserPath() && 'no Chrome or Edge here', timeout: 180000 }, async t => {
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'tavern-window-drawers-'))
  const app = createApp({ dataRoot, proxy: 'off', edition: 'release' })
  const listening = await app.listen({ port: 0 })
  let page
  t.after(async () => {
    await page?.close()
    app.network.stop()
    listening.closeAllConnections?.()
    listening.close()
    await rm(dataRoot, { recursive: true, force: true, maxRetries: 5 })
  })
  const root = `http://127.0.0.1:${listening.address().port}`
  const call = async (pathname, body, method = 'POST') => {
    const response = await fetch(`${root}/api/${pathname}`, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: JSON.stringify(body) })
    const json = await response.json()
    assert.ok(response.ok, `${pathname}: ${json.error}`)
    return json
  }
  await app.store.saveSettings({ privacyNotice: 1 })
  const plugin = await call('plugins/import', { filename: 'bench.json', data: encoded(PLUGIN) })
  if (!plugin.on) await call(`plugins/${plugin.id}`, { on: true }, 'PUT')
  const card = await call('cards/import', { filename: 'tea.json', data: encoded({ name: '茶馆', description: 'x', first_mes: '雨还在下。' }) })
  await call('chats', { cardId: card.id, greetingIndex: 0 })

  page = await openPage(`${root}/?mute`, { width: 1300, height: 844 })
  const shoot = async name => process.env.SCREENSHOTS && writeFile(path.join(process.env.SCREENSHOTS, `${name}.png`), await page.screenshot())
  const press = async (x, y) => {
    for (const type of ['mousePressed', 'mouseReleased']) await page.cdp('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 })
  }
  // Once nothing slides any more: which of the points spread over `selector`'s box have something else on top.
  const covered = selector => page.once(`document.querySelector('${selector}') && !document.getAnimations().some(one => one instanceof CSSTransition)`, `(() => {
    const node = document.querySelector('${selector}')
    const box = node.getBoundingClientRect()
    const under = []
    for (let i = 1; i < 12; i++) for (let j = 1; j < 24; j++) {
      const x = box.left + box.width * i / 12, y = box.top + box.height * j / 24
      const top = document.elementFromPoint(x, y)
      if (top && !node.contains(top)) under.push(Math.round(x) + ',' + Math.round(y) + ' ' + (top.className || top.id || top.tagName))
    }
    return under
  })()`)
  const DOCKED = '.script-layer.open.docked .script-window'
  const drawn = side => page.until(`document.querySelector('.app').classList.contains('show-${side}')`)
  const drawnIn = () => page.until("!document.querySelector('.app').matches('.show-left, .show-right')")

  // Both panes columns: the docked window over the page.
  await page.until(`document.querySelector('${DOCKED}')`)
  await page.until("document.querySelector('#plugin-panels iframe')")
  assert.deepEqual(await covered(DOCKED), [], 'beside the columns')

  // Each width's drawers: the right pane's in a narrow window, both on a phone.
  for (const [width, height, sides] of [[1000, 844, ['right']], [390, 844, ['left', 'right']]]) {
    await page.resize(width, height)
    await page.until(`innerWidth === ${width} && ${JSON.stringify(sides)}.every(side => getComputedStyle(document.getElementById(side)).position === 'fixed')`)
    assert.deepEqual(await covered(DOCKED), [], `${width}: no drawer out`)
    for (const side of sides) {
      await page.click(`#toggle-${side}`)
      await drawn(side)
      assert.deepEqual(await covered(`#${side}`), [], `${width}: the ${side} drawer has nothing over it`)
      await shoot(`drawer-${width}-${side}`)
      // A press beside it closes it, on the docked window too, which is on top again.
      await press(side === 'left' ? width - 20 : 20, 600)
      await drawnIn()
      assert.deepEqual(await covered(DOCKED), [], `${width}: the ${side} drawer in again`)
    }
  }

  // The plugin's button in the drawer, where the docked window lies: pressed, the window comes up big, over the drawer.
  await page.click('#toggle-right')
  await drawn('right')
  await page.evaluate("document.querySelector('#plugin-panels iframe').scrollIntoView({ block: 'end' })")
  assert.deepEqual(await covered('#right'), [])
  const at = JSON.parse(await page.evaluate("(() => { const b = document.querySelector('#plugin-panels iframe').getBoundingClientRect(); return JSON.stringify({ x: b.x + b.width / 2, y: b.y + 30 }) })()"))
  await press(at.x, at.y)
  await page.until("document.querySelector('.script-layer.open:not(.docked):not(.full)')")
  assert.deepEqual(await covered('.script-layer'), [], 'the big window over everything')
  await shoot('drawer-big')
})

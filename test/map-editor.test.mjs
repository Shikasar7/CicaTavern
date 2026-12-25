// 编辑地图 (web/map-editor.js) in a browser, opened the way a player does: 修改角色卡 → 状态栏 → 调整样式 → 编辑地图.
// SCREENSHOTS=<folder> keeps what the window looked like.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { crc32, deflateSync } from 'node:zlib'
import { createApp } from '../server/http.mjs'
import { normalizeCard } from '../server/cards.mjs'
import { createChat } from '../server/chats.mjs'
import { browserPath, openPage } from './browser-page.mjs'

const browser = { skip: !browserPath() && 'no Chrome or Edge here' }

/** A PNG of one color over another, as a data URL. */
function png(width, height, [top, bottom]) {
  const rows = Buffer.concat(Array.from({ length: height }, (_, y) => Buffer.concat([Buffer.from([0]), Buffer.alloc(width * 3, Buffer.from(y < height / 2 ? top : bottom))])))
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data])
    const [size, sum] = [Buffer.alloc(4), Buffer.alloc(4)]
    size.writeUInt32BE(data.length)
    sum.writeUInt32BE(crc32(body))
    return Buffer.concat([size, body, sum])
  }
  const head = Buffer.alloc(13)
  head.writeUInt32BE(width, 0)
  head.writeUInt32BE(height, 4)
  head.set([8, 2], 8)
  return `data:image/png;base64,${Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', head), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]).toString('base64')}`
}

const PLACES = [
  { name: '苇塘渔港', zone: '北岸防区' }, { name: '潮声集市', zone: '北岸防区' }, { name: '青草药铺', zone: '北岸防区' },
  { name: '白鹭盐田', zone: '暮钟伯爵领', x: 50, y: 80 }, { name: '钟楼广场', zone: '暮钟伯爵领', x: 51, y: 81 },
]
const BOOK = { entries: [{ id: 0, comment: '[InitVar]初始变量', content: '世界:\n  当前地点: 苇塘渔港\n  地图:\n    苇塘渔港: { 通行: 可前往 }\n    旧灯塔: { 通行: 可前往 }\n心情: 平静', keys: [], constant: true, enabled: false }] }

/** The app with a card that has a map, its editor open. */
async function opened(t, { places = PLACES, width = 1280, height = 860, intercept = null } = {}) {
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'tavern-map-editor-'))
  const app = createApp({ dataRoot, proxy: 'off', edition: 'release' })
  const server = await app.listen({ port: 0 })
  let page
  t.after(async () => {
    await page?.close()
    app.network.stop()
    server.closeAllConnections()
    server.close()
    await rm(dataRoot, { recursive: true, force: true, maxRetries: 5 })
  })
  await app.store.saveSettings({ privacyNotice: 1 })
  const card = normalizeCard({ spec: 'chara_card_v2', data: { name: '雾港', first_mes: '雾起了。', character_book: BOOK } })
  card.statusBar = { title: '雾港', fields: [{ path: '世界.当前地点', label: '所在', show: 'text' }, { path: '世界.地图', label: '地图', show: 'map' }, { path: '心情', label: '心情', show: 'text' }], map: { places, here: '世界.当前地点' } }
  await app.store.saveCard(card)
  await createChat(app.store, card.id)
  const base = `http://127.0.0.1:${server.address().port}`
  const call = async (method, url, body) => (await fetch(`${base}${url}`, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, ...(body ? { body: JSON.stringify(body) } : {}) })).json()
  const addScene = async (name, colors) => (await call('POST', `/api/cards/${card.id}/scenes`, { name, ...(colors ? { image: png(1200, 600, colors) } : {}) })).scene
  if (intercept) {
    const [serve] = server.listeners('request')
    server.off('request', serve)
    server.on('request', (req, res) => intercept(req, res, () => serve.call(server, req, res)))
  }
  page = await openPage(`${base}/?mute`, { width, height })
  await page.resize(width, height)
  await page.until("document.querySelector('#input:enabled') && document.querySelector('#card-list .active')")
  const enter = async () => {
    // The list may be drawn again as the start goes on, its menu closed with it: opened again then.
    await page.until(`(() => {
      const item = [...document.querySelectorAll('.pop-menu button')].find(b => b.textContent.includes('修改角色卡'))
      const one = item ?? document.querySelector('#card-list li[data-id="${card.id}"] .item-more')
      one?.click()
      return Boolean(item)
    })()`)
    await page.clickWhen("[...document.querySelectorAll('#card-edit-dialog .ce-statusbar button')].find(b => b.textContent === '调整样式')")
    await page.until("document.querySelector('.cc-map-picture') && !document.querySelector('.cc-map-picture').textContent.includes('正在读取')")
  }
  const open = async () => {
    await page.click('.cc-map-open')
    await page.until("document.querySelector('.map-editor[open] .me-stage')")
  }
  const pins = () => page.evaluate("Object.fromEntries([...document.querySelectorAll('.me-stage .status-pin')].map(p => [p.querySelector('.status-pin-name').textContent, [parseFloat(p.style.left), parseFloat(p.style.top)]]))")
  const at = name => page.evaluate(`(() => { const r = [...document.querySelectorAll('.me-stage .status-pin')].find(p => p.textContent === '${name}').querySelector('i').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2] })()`)
  const mouse = (type, [x, y], more = {}) => page.cdp('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1, ...more })
  const drag = async (name, dx, dy, { drop = true } = {}) => {
    const from = await at(name)
    await mouse('mousePressed', from)
    for (const part of [0.3, 0.7, 1]) await mouse('mouseMoved', [from[0] + dx * part, from[1] + dy * part])
    if (drop) await mouse('mouseReleased', [from[0] + dx, from[1] + dy])
  }
  const key = async (name, code, modifiers = 0) => {
    for (const type of ['rawKeyDown', 'keyUp']) await page.cdp('Input.dispatchKeyEvent', { type, key: name, code: name.length === 1 ? `Key${name.toUpperCase()}` : name, windowsVirtualKeyCode: code, modifiers })
  }
  const fill = (selector, value) => page.evaluate(`(() => { const box = document.querySelector('${selector}'); box.value = ${JSON.stringify(value)}; box.dispatchEvent(new Event('input', { bubbles: true })); box.dispatchEvent(new Event('change', { bubbles: true })) })()`)
  const text = selector => page.evaluate(`document.querySelector('${selector}')?.textContent ?? ''`)
  const save = async () => {
    await page.clickWhen("[...document.querySelectorAll('#card-edit-dialog .ce-statusbar .cc-actions button')].find(b => b.textContent === '保存')")
    await page.until("[...document.querySelectorAll('#card-edit-dialog .ce-statusbar button')].some(b => b.textContent === '调整样式')")
  }
  const look = async name => {
    if (!process.env.SCREENSHOTS) return
    await mkdir(process.env.SCREENSHOTS, { recursive: true })
    await new Promise(resolve => setTimeout(resolve, 400))
    await writeFile(path.join(process.env.SCREENSHOTS, `${name}.png`), await page.screenshot())
  }
  return { page, app, card, call, addScene, enter, open, pins, at, mouse, drag, key, fill, text, save, look, saved: async () => (await app.store.getCard(card.id)).statusBar.map }
}

const close = (a, b, by = 0.6) => Math.abs(a - b) <= by

test('a pin dragged, moved by keys and taken back; the others stay; 应用 then 保存 puts it in the card (in a browser)', browser, async t => {
  const { page, enter, open, pins, drag, key, text, save, saved, look } = await opened(t)
  await enter()
  await look('1-in-the-settings')
  await open()
  await look('2-window')
  const before = await pins()
  assert.deepEqual(before.白鹭盐田, [50, 80])
  const box = await page.evaluate("(() => { const r = document.querySelector('.me-stage').getBoundingClientRect(); return [r.width, r.height] })()")
  await drag('苇塘渔港', box[0] * 0.2, box[1] * 0.1)
  const after = await pins()
  assert.ok(close(after.苇塘渔港[0], before.苇塘渔港[0] + 20) && close(after.苇塘渔港[1], before.苇塘渔港[1] + 10), JSON.stringify([before.苇塘渔港, after.苇塘渔港]))
  const others = list => Object.entries(list).filter(([name]) => name !== '苇塘渔港')
  assert.deepEqual(others(after), others(before), 'no other pin moved')
  // It is the one picked now, in the list and beside it; the arrow keys move it, as one step.
  assert.equal(await page.evaluate("document.querySelector('.me-name').value"), '苇塘渔港')
  assert.equal(await text('.me-item[aria-pressed="true"] .me-item-name'), '苇塘渔港')
  await key('ArrowRight', 39)
  await key('ArrowRight', 39)
  await key('ArrowDown', 40, 8)
  const moved = await pins()
  assert.ok(close(moved.苇塘渔港[0], after.苇塘渔港[0] + 2, 0.01) && close(moved.苇塘渔港[1], after.苇塘渔港[1] + 0.1, 0.01))
  await key('z', 90, 2)
  assert.deepEqual(await pins(), after)
  await key('z', 90, 2)
  assert.deepEqual(await pins(), before)
  await key('y', 89, 2)
  assert.deepEqual(await pins(), after)
  // Esc while dragging puts it back, and the window stays.
  await drag('潮声集市', 60, 60, { drop: false })
  await key('Escape', 27)
  assert.deepEqual(await pins(), after)
  assert.ok(await page.evaluate("Boolean(document.querySelector('.map-editor[open]'))"))
  await page.click('.me-apply')
  await page.until("!document.querySelector('.map-editor')")
  assert.deepEqual((await saved()).places, PLACES, 'nothing in the card before 保存')
  await save()
  const map = await saved()
  assert.deepEqual([map.places[0].x, map.places[0].y], after.苇塘渔港)
  assert.equal(map.here, '世界.当前地点')
  assert.deepEqual(map.places.map(place => place.name), PLACES.map(place => place.name))
})

test('pins on one another are said and moved apart; a locked one stays; renamed, a place keeps its spot and its old name (in a browser)', browser, async t => {
  const { page, enter, open, pins, drag, fill, text, save, saved, look } = await opened(t)
  await enter()
  assert.match(await text('.cc-map-head'), /5 处地点，1 处重叠/)
  await open()
  assert.equal(await text('.me-next'), '1 处重叠')
  // The one underneath is picked from the list, and locked.
  await page.clickWhen("[...document.querySelectorAll('.me-item')].find(b => b.textContent.includes('白鹭盐田'))")
  await page.click('.me-locked')
  const before = await pins()
  await drag('白鹭盐田', 80, 40)
  assert.deepEqual(await pins(), before, 'locked: not dragged')
  await page.click('.me-untangle')
  const after = await pins()
  assert.deepEqual(after.白鹭盐田, [50, 80])
  assert.notDeepEqual(after.钟楼广场, [51, 81])
  assert.equal(await text('.me-next'), '')
  await look('3-apart')
  // A name taken is refused; a new one keeps the spot, and the old name with it.
  await page.clickWhen("[...document.querySelectorAll('.me-item')].find(b => b.textContent.includes('钟楼广场'))")
  await fill('.me-name', '潮声集市')
  assert.match(await text('.me-said'), /已经有一个叫「潮声集市」的地点了/)
  await fill('.me-name', '晨钟广场')
  await fill('.me-zone', '中央区')
  assert.deepEqual((await pins()).晨钟广场, after.钟楼广场)
  assert.match(await text('.me-aliases'), /钟楼广场/)
  await page.click('.me-apply')
  await save()
  const map = await saved()
  assert.deepEqual(map.places[4], { name: '晨钟广场', zone: '中央区', x: after.钟楼广场[0], y: after.钟楼广场[1], aliases: ['钟楼广场'] })
  assert.equal(map.places[3].locked, true)
})

test('an empty map: pasted lines show at once, those past the most stay in the box; 取消 asks and leaves the card alone (in a browser)', browser, async t => {
  const { page, enter, open, pins, fill, text, saved, look } = await opened(t, { places: [] })
  await enter()
  await open()
  // What the variables already name is offered.
  await page.click('.me-known')
  assert.deepEqual(Object.keys(await pins()), ['苇塘渔港', '旧灯塔'])
  await page.click('.me-undo')
  assert.deepEqual(await pins(), {})
  await page.click('.me-paste')
  await fill('.me-pane textarea', Array.from({ length: 45 }, (_, i) => `片区${i % 4}：地点${i}`).join('\n'))
  assert.match(await text('.me-about'), /新增 40 处.*超过 40 处放不下.*地点40.*地点44/)
  await look('4-paste')
  await page.click('.me-go')
  assert.equal(Object.keys(await pins()).length, 40)
  assert.equal(await page.evaluate("document.querySelector('.me-pane textarea').value.split('\\n').length"), 5)
  assert.equal(await text('.me-next'), '', 'no two on one another')
  assert.equal(await text('.me-count'), '地点 40 / 40')
  await look('5-forty')
  await page.click('.me-leave')
  await page.clickWhen("[...document.querySelectorAll('.ask-yes button')].find(b => b.textContent === '继续编辑')")
  assert.equal(Object.keys(await pins()).length, 40)
  await page.click('.me-leave')
  await page.clickWhen("[...document.querySelectorAll('.ask-yes button')].find(b => b.textContent === '放弃')")
  await page.until("!document.querySelector('.map-editor')")
  assert.deepEqual((await saved()).places, [])
})

test('the picture: 地图 by its name, another picked, one uploaded only at 应用; the pins stay; the player’s view (in a browser)', browser, async t => {
  let refuse = false
  const { page, card, call, addScene, enter, open, pins, text, save, saved, look } = await opened(t, {
    intercept: (req, res, next) => (refuse && req.method === 'POST' && /\/scenes$/.test(req.url) ? res.writeHead(500, { 'content-type': 'application/json' }).end('{"error":"磁盘满了"}') : next()),
  })
  const src = () => page.evaluate("document.querySelector('.me-stage img')?.getAttribute('src') ?? ''")
  await enter()
  assert.match(await text('.cc-map-picture'), /底图：没有/)
  // Drawn elsewhere meanwhile: read again here, what is being changed kept.
  const map = await addScene('地图', [[60, 90, 70], [40, 60, 110]])
  const north = await addScene('北岸全景', [[150, 170, 190], [70, 110, 90]])
  await addScene('还没画的', null)
  await page.clickWhen("[...document.querySelectorAll('.cc-map button')].find(b => b.textContent === '重新读取')")
  await page.until("document.querySelector('.cc-map-picture').textContent.includes('已使用「地图」')")
  await open()
  const before = await pins()
  assert.ok((await src()).endsWith(map.file))
  await page.click('.me-picture-open')
  await look('6-pictures')
  assert.match(await text('.me-pane'), /还没有图、选不了的场景：还没画的/)
  await page.click(`.me-picture[data-scene="${north.id}"]`)
  assert.ok((await src()).endsWith(north.file))
  assert.deepEqual(await pins(), before)
  // One of the player's own: in the window only, until 应用; refused then, nothing is lost.
  await page.evaluate(`(async () => {
    const canvas = Object.assign(document.createElement('canvas'), { width: 800, height: 500 })
    canvas.getContext('2d').fillRect(0, 0, 800, 500)
    const blob = await new Promise(done => canvas.toBlob(done))
    const data = new DataTransfer()
    data.items.add(new File([blob], 'map.png', { type: 'image/png' }))
    const box = document.querySelector('.me-pane input[type="file"]')
    box.files = data.files
    box.dispatchEvent(new Event('change'))
  })()`)
  await page.until("document.querySelector('.me-stage img')?.src.startsWith('data:')")
  const scenes = async () => (await call('GET', `/api/cards/${card.id}/scenes`)).scenes.map(scene => scene.name)
  assert.deepEqual(await scenes(), ['地图', '北岸全景', '还没画的'])
  refuse = true
  await page.click('.me-apply')
  await page.until("document.querySelector('.me-said').textContent.includes('底图没有存上')")
  assert.deepEqual(await pins(), before)
  refuse = false
  // As the player sees it: what is not known yet is a question mark, its name nowhere.
  await page.click('[data-view="start"]')
  const start = await page.evaluate("document.querySelector('.me-player').innerHTML")
  assert.ok(start.includes('苇塘渔港') && start.includes('旧灯塔') && !start.includes('白鹭盐田') && !start.includes('暮钟伯爵领'), 'names of places not known stay hidden')
  await look('7-player')
  await page.click('[data-view="all"]')
  assert.match(await text('.me-player'), /白鹭盐田/)
  await page.click('[data-view="edit"]')
  await page.click('.me-apply')
  await page.until("!document.querySelector('.map-editor')")
  assert.deepEqual(await scenes(), ['地图', '北岸全景', '还没画的', '地图底图'])
  await page.until("document.querySelector('.cc-map-picture').textContent.includes('已使用「地图底图」')")
  await save()
  const own = (await call('GET', `/api/cards/${card.id}/scenes`)).scenes.at(-1)
  assert.equal((await saved()).scene, own.id)
  // The chat draws the same one.
  await page.evaluate("document.querySelector('#card-edit-dialog').close()")
  await page.until(`[...document.querySelectorAll('.status-bar .status-map-img')].some(one => !one.closest('dialog') && one.getAttribute('src').endsWith(${JSON.stringify(own.file)}))`)
})

test('a button pressed straight from a field being typed in does its work, the typing taken in first (in a browser)', browser, async t => {
  const { page, enter, open, text, mouse, look } = await opened(t)
  await enter()
  await open()
  const middle = found => page.evaluate(`(() => { const r = ${found}.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2] })()`)
  const press = async found => {
    const point = await middle(found)
    await mouse('mousePressed', point)
    await mouse('mouseReleased', point)
  }
  await press("[...document.querySelectorAll('.me-item')].find(b => b.textContent.includes('苇塘渔港'))")
  await press("document.querySelector('.me-short')")
  await page.cdp('Input.insertText', { text: '渔港' })
  // Into the list, which is drawn again for the change.
  await press("[...document.querySelectorAll('.me-item')].find(b => b.textContent.includes('青草药铺'))")
  await page.until("document.querySelector('.me-name').value === '青草药铺'")
  assert.ok(await page.evaluate("[...document.querySelectorAll('.me-stage .status-pin-name')].some(one => one.textContent === '渔港')"))
  await press("document.querySelector('.me-zone')")
  await page.cdp('Input.insertText', { text: '二' })
  await press("document.querySelector('.me-untangle')")
  await page.until("!document.querySelector('.me-next')")
  assert.match(await text('.me-items'), /北岸防区二/)
  // The press before this one is only seen to now (a busy machine): nothing is drawn anew under the finger for it.
  assert.deepEqual(JSON.parse(await page.evaluate(`(async () => {
    const button = document.querySelector('.me-arrange'), short = document.querySelector('.me-short')
    const mouse = type => button.dispatchEvent(new MouseEvent(type, { bubbles: true }))
    const soon = () => new Promise(resolve => setTimeout(resolve, 60))
    mouse('mouseup')
    mouse('mousedown')
    short.value = '药铺'
    short.dispatchEvent(new Event('change'))
    await soon()
    const during = button.isConnected
    mouse('mouseup')
    await soon()
    return JSON.stringify([during, button.isConnected, document.querySelector('.me-short').value])
  })()`)), [true, false, '药铺'])
  // The zones there are, to pick from.
  await press("document.querySelector('.me-props .combo-arrow')")
  await page.until("document.querySelector('.me-props .combo-option')")
  await look('9-zones')
  await press("[...document.querySelectorAll('.me-props .combo-option')].find(one => one.textContent === '暮钟伯爵领')")
  await page.until("document.querySelector('.me-zone').value === '暮钟伯爵领' && !document.querySelector('.me-items').textContent.includes('北岸防区二')")
})

test('on a phone: a finger drags a pin, a second finger puts it back; all of it is in reach (in a browser, 360 wide)', browser, async t => {
  const { page, enter, open, pins, at, look } = await opened(t, { width: 360, height: 800 })
  await page.cdp('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 })
  // The list of cards is off to the side here.
  await page.evaluate("document.querySelector('#card-list .active .item-more') && true")
  await enter()
  await open()
  // The window slides up on a phone: measured once it stands.
  await page.until("document.querySelector('dialog.map-editor[open]').getAnimations({ subtree: true }).every(one => one.playState !== 'running')")
  await look('8-phone')
  const before = await pins()
  const touch = (type, points) => page.cdp('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) })
  const [x, y] = await at('潮声集市')
  await touch('touchStart', [[x, y]])
  await touch('touchMove', [[x + 20, y + 10]])
  await touch('touchMove', [[x + 40, y + 20]])
  await touch('touchEnd', [])
  const after = await pins()
  assert.ok(after.潮声集市[0] > before.潮声集市[0] + 8 && after.潮声集市[1] > before.潮声集市[1] + 5, JSON.stringify([before.潮声集市, after.潮声集市]))
  // Nothing runs off the side.
  assert.ok(await page.evaluate("document.querySelector('.me-body').scrollWidth <= document.querySelector('.me-body').clientWidth + 1"))
  assert.ok(await page.evaluate("(() => { const r = document.querySelector('.me-apply').getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.top >= 0 })()"))
  const [x2, y2] = await at('潮声集市')
  const [x3, y3] = await at('苇塘渔港')
  await touch('touchStart', [[x2, y2]])
  await touch('touchMove', [[x2 - 30, y2]])
  await touch('touchStart', [[x2 - 30, y2], [x3, y3]])
  await touch('touchEnd', [])
  assert.deepEqual(await pins(), after)
})

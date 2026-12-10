// Looking at a CG closely (web/zoom-view.js): two fingers or the wheel make it bigger, a finger or the mouse drags it about,
// a swipe at its whole size turns to the next, a double tap goes in and out, 铺满 / 看全貌 in one button; a tap never
// closes it (it shows and hides the buttons), ‹ › at the sides and 关闭 apart, every button a thumb's size on a phone.
// In the visual novel's CG (openCg) and in the card's CG played full screen in a chat (game-look.js playCg).
import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { clampOffset, fillScale, maxScale, swipeOf, zoomAbout } from '../web/zoom-view.js'
import { browserPath, openPage } from './browser-page.mjs'
import { seedCgChat } from './fixtures/cg-chat.mjs'

test('铺满: as big as covers the frame, or twice for a picture of the frame\'s shape; at most 4×, or twice 铺满', () => {
  // A wide picture on a phone: fitted to the width, 铺满 fills the height.
  const phone = { fw: 390, fh: 700, w: 390, h: 156 }
  assert.equal(Math.round(fillScale(phone) * 100) / 100, 4.49)
  assert.equal(Math.round(maxScale(phone) * 100) / 100, 8.97)
  // About the frame's shape: no cover worth the name, so a closer look.
  assert.equal(fillScale({ fw: 1200, fh: 800, w: 1170, h: 800 }), 2)
  assert.equal(maxScale({ fw: 1200, fh: 800, w: 1170, h: 800 }), 4)
  assert.equal(fillScale({ fw: 100, fh: 100, w: 0, h: 0 }), 2, 'not loaded yet')
})

test('dragged, it never leaves a gap at an edge; along a side it does not fill, it stays in the middle', () => {
  const box = { fw: 400, fh: 800, w: 400, h: 200 }
  assert.deepEqual(clampOffset(box, 2, 900, 50), { x: 200, y: 0 }, 'twice as wide: 200 each way; 400 tall in 800: centred')
  assert.deepEqual(clampOffset(box, 2, -900, 0), { x: -200, y: 0 })
  assert.deepEqual(clampOffset(box, 6, 10, -1000), { x: 10, y: -200 })
  assert.deepEqual(clampOffset(box, 1, 30, 30), { x: 0, y: 0 })
})

test('made bigger about a point: what was under the point stays under it', () => {
  const frame = { fw: 400, fh: 800 }
  const point = { x: 300, y: 100 }
  const from = { s: 1.5, x: 20, y: -10 }
  const to = zoomAbout(frame, from, 3, point)
  // The picture's own point under the finger, before and after.
  const under = view => ({ x: (point.x - frame.fw / 2 - view.x) / view.s, y: (point.y - frame.fh / 2 - view.y) / view.s })
  assert.deepEqual(under(to), under(from))
  assert.equal(to.s, 3)
})

test('a swipe: far enough or fast enough across, and more across than down', () => {
  assert.equal(swipeOf(-120, 10, 400, 390), 1, 'leftwards: the next')
  assert.equal(swipeOf(120, -10, 400, 390), -1)
  assert.equal(swipeOf(-40, 0, 40, 390), 1, 'short but quick')
  assert.equal(swipeOf(-40, 0, 400, 390), 0, 'short and slow: springs back')
  assert.equal(swipeOf(-100, 160, 300, 390), 0, 'mostly down')
  assert.equal(swipeOf(-20, 0, 10, 390), 0, 'under the least')
})

/** The app with the chat of test/fixtures/cg-chat.mjs, served. */
async function appWithPictures(t) {
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'tavern-cg-zoom-'))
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
    const text = await res.text()
    if (!res.ok) throw new Error(`${pathname}: ${res.status} ${text}`)
    return text ? JSON.parse(text) : null
  }
  await app.store.saveSettings({ privacyNotice: 1 })
  await seedCgChat(call)
  return root
}

const shot = async (page, name) => {
  if (process.env.SCREENSHOTS) await writeFile(path.join(process.env.SCREENSHOTS, name), await page.screenshot())
}
const wait = ms => new Promise(resolve => setTimeout(resolve, ms))

/** The chat open, the visual novel on (its offers of the preset and the rules seen before), this turn's newest CG open. */
async function openVnCg(page) {
  await page.evaluate(`localStorage.setItem('cicatavern.vnPresetOffer', JSON.stringify('never')); localStorage.setItem('cicatavern.vnRulesOffer', JSON.stringify({ never: true }))`)
  await page.clickWhen(`[...document.querySelectorAll('li')].find(li => li.textContent.includes('雪夜'))`)
  await page.click('#vn-toggle:not([hidden])')
  await page.until(`document.querySelector('.stage.vn-on')`)
  await page.click('.vn-cg-thumb:not([hidden])')
  await page.until(`(() => { const img = document.querySelector('.vn-cg:not([hidden]) .vn-cg-frame img'); return img && img.complete && img.naturalWidth > 0 })()`)
}

const state = `(() => {
  const cg = document.querySelector('.vn-cg')
  return {
    open: !cg.hidden,
    bare: cg.classList.contains('bare'),
    count: cg.querySelector('.vn-cg-count')?.textContent ?? '',
    transform: cg.querySelector('.zoom-layer')?.style.transform ?? '',
    fit: cg.querySelector('.vn-cg-fit')?.textContent ?? '',
  }
})()`
const scaleOf = transform => Number(/scale\(([\d.]+)\)/.exec(transform)?.[1] ?? 1)
const shiftOf = transform => (/translate\(([-\d.]+)px, ([-\d.]+)px\)/.exec(transform) ?? [0, 0, 0]).slice(1).map(Number)

/** Fingers, as a touch screen sends them. `paths`: for each finger, its points from down to up. */
async function fingers(page, paths, { stepMs = 16 } = {}) {
  const at = i => paths.map((points, id) => ({ x: points[Math.min(i, points.length - 1)].x, y: points[Math.min(i, points.length - 1)].y, id }))
  const steps = Math.max(...paths.map(points => points.length))
  await page.cdp('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(0) })
  for (let i = 1; i < steps; i++) {
    await page.cdp('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(i) })
    if (stepMs) await wait(stepMs)
  }
  await page.cdp('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
}
const line = (from, to, n = 8) => Array.from({ length: n + 1 }, (_, i) => ({ x: from.x + ((to.x - from.x) * i) / n, y: from.y + ((to.y - from.y) * i) / n }))
const tap = (page, point) => fingers(page, [[point]])
const middleOf = page => page.evaluate(`(() => { const r = document.querySelector('.vn-cg-frame, .cg-player .zoom-frame').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 } })()`)

test('on a phone: pinched bigger, dragged, double-tapped whole, swiped to the next; a tap hides the buttons and never closes (in a browser)', { skip: !browserPath() && 'no Chrome or Edge here', timeout: 180000 }, async t => {
  const root = await appWithPictures(t)
  const page = await openPage(`${root}/?mute`, { width: 390, height: 844 })
  t.after(() => page.close())
  await page.cdp('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 })
  await page.evaluate('location.reload()')
  await page.until(`document.readyState === 'complete' && Boolean(document.documentElement.dataset.edition)`)
  await openVnCg(page)

  // The button is told of the picture by its load event, which may come just after it counts as complete.
  let now = await page.until(`(() => { const now = ${state}; return now.fit !== '放大' && now })()`)
  assert.equal(now.count, '第 3 轮 · 5 / 5')
  assert.equal(now.transform, '', 'whole at first')
  assert.equal(now.fit, '铺满', 'a picture wider than the phone: 铺满 fills its height')
  // A thumb's size, ‹ › at the sides and 关闭 well apart from them.
  const buttons = await page.evaluate(`[...document.querySelectorAll('.vn-cg .vn-btn')].map(b => { const r = b.getBoundingClientRect(); return { text: b.textContent, w: r.width, h: r.height, x: r.left + r.width / 2, y: r.top + r.height / 2 } })`)
  for (const b of buttons) assert.ok(b.w >= 44 && b.h >= 44, `${b.text}: ${b.w}×${b.h}`)
  const close = buttons.find(b => b.text === '✕ 关闭')
  const next = buttons.find(b => b.text === '›')
  assert.ok(close && next && Math.hypot(close.x - next.x, close.y - next.y) > 150, '关闭 far from ›')
  await shot(page, 'phone-1-whole.png')

  // Two fingers apart: bigger, about where they are; still open.
  const mid = await middleOf(page)
  await fingers(page, [line({ x: mid.x - 30, y: mid.y }, { x: mid.x - 150, y: mid.y }), line({ x: mid.x + 30, y: mid.y }, { x: mid.x + 150, y: mid.y })])
  now = await page.until(`(() => { const now = ${state}; return now.fit === '看全貌' && now })()`)
  assert.ok(now.open, 'a pinch never closes it')
  assert.ok(scaleOf(now.transform) > 3, now.transform)
  assert.equal(now.fit, '看全貌')
  assert.equal(now.count, '第 3 轮 · 5 / 5', 'nor turns to another')
  await shot(page, 'phone-2-pinched.png')

  // One finger: dragged about (not turned to the next).
  const before = shiftOf(now.transform)
  await fingers(page, [line({ x: mid.x, y: mid.y }, { x: mid.x + 90, y: mid.y + 30 })])
  now = await page.until(`(() => { const now = ${state}; return now.transform !== ${JSON.stringify(now.transform)} && now })()`)
  const after = shiftOf(now.transform)
  assert.ok(Math.abs(after[0] - before[0]) > 40, `dragged: ${before} → ${after}`)
  assert.ok(now.open)
  assert.equal(now.count, '第 3 轮 · 5 / 5')

  // A double tap: whole again.
  await tap(page, mid)
  await wait(60)
  await tap(page, mid)
  await page.until(`document.querySelector('.vn-cg .zoom-layer').style.transform === ''`)
  assert.equal((await page.evaluate(state)).fit, '铺满')

  // 铺满: a picture wider than the phone as tall as the picture's frame, its middle in the middle.
  await page.click('.vn-cg .vn-cg-fit')
  now = await page.evaluate(state)
  const cover = await page.evaluate(`(() => { const f = document.querySelector('.vn-cg-frame'), img = f.querySelector('img'); return f.clientHeight / (img.naturalHeight * Math.min(f.clientWidth / img.naturalWidth, f.clientHeight / img.naturalHeight)) })()`)
  assert.ok(cover > 1.5, String(cover))
  assert.ok(Math.abs(scaleOf(now.transform) - cover) < 0.01, `${now.transform} for ${cover}`)
  assert.deepEqual(shiftOf(now.transform), [0, 0])
  assert.equal(now.fit, '看全貌')
  await shot(page, 'phone-3-filled.png')
  await page.click('.vn-cg .vn-cg-fit')
  await page.until(`document.querySelector('.vn-cg .zoom-layer').style.transform === ''`)

  // Whole, a swipe left is the next (round to the first), right the one before.
  await fingers(page, [line({ x: mid.x + 120, y: mid.y }, { x: mid.x - 120, y: mid.y + 10 })])
  await page.until(`document.querySelector('.vn-cg-count').textContent === '开场 · 1 / 5' || document.querySelector('.vn-cg-count').textContent.endsWith(' 1 / 5')`)
  await fingers(page, [line({ x: mid.x - 120, y: mid.y }, { x: mid.x + 120, y: mid.y })])
  await page.until(`document.querySelector('.vn-cg-count').textContent === '第 3 轮 · 5 / 5'`)

  // A tap: the buttons go, and come back; the picture stays open — on it or on the dark beside it.
  await tap(page, mid)
  await page.until(`document.querySelector('.vn-cg').classList.contains('bare')`)
  assert.ok((await page.evaluate(state)).open)
  await shot(page, 'phone-4-bare.png')
  const beside = await page.evaluate(`(() => { const r = document.querySelector('.vn-cg-frame').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height - 30 } })()`)
  await tap(page, beside)
  await page.until(`!document.querySelector('.vn-cg').classList.contains('bare')`)
  await wait(400)
  assert.ok((await page.evaluate(state)).open, 'a tap beside the picture does not close it on a phone')

  // 关闭 closes.
  await tap(page, close)
  await page.until(`document.querySelector('.vn-cg').hidden`)

  // The card's CG in the chat (playCg): a pinch looks closer and does not go on; a tap is the next picture.
  await page.click('#vn-toggle')
  await page.until(`!document.querySelector('.stage.vn-on')`)
  await page.clickWhen(`document.querySelector('.story-cg button')`)
  await page.until(`(() => { const img = document.querySelector('dialog.cg-player[open] .zoom-layer img'); return img && img.complete && img.naturalWidth > 0 })()`)
  const playCount = () => page.evaluate(`document.querySelector('dialog.cg-player .cg-count').textContent`)
  assert.equal(await playCount(), '雨夜 · 1 / 2')
  const pmid = await middleOf(page)
  await fingers(page, [line({ x: pmid.x - 20, y: pmid.y }, { x: pmid.x - 110, y: pmid.y }), line({ x: pmid.x + 20, y: pmid.y }, { x: pmid.x + 110, y: pmid.y })])
  await wait(400)
  assert.equal(await playCount(), '雨夜 · 1 / 2', 'a pinch is not a tap')
  assert.ok(scaleOf(await page.evaluate(`document.querySelector('dialog.cg-player .zoom-layer').style.transform`)) > 2)
  assert.equal(await page.evaluate(`document.querySelector('dialog.cg-player .cg-fit').textContent`), '看全貌')
  await shot(page, 'phone-5-card-cg-pinched.png')
  await tap(page, pmid)
  await page.until(`document.querySelector('dialog.cg-player .cg-count')?.textContent === '雨夜 · 2 / 2'`)
  assert.equal(await page.evaluate(`document.querySelector('dialog.cg-player .zoom-layer').style.transform`), '', 'the next one whole')
})

test('on a computer: the wheel makes it bigger, a drag moves it, + − 0 and ← →, a double click; a click beside the picture closes it (in a browser)', { skip: !browserPath() && 'no Chrome or Edge here', timeout: 180000 }, async t => {
  const root = await appWithPictures(t)
  const page = await openPage(`${root}/?mute`, { width: 1280, height: 860 })
  t.after(() => page.close())
  await openVnCg(page)
  const mid = await middleOf(page)
  const mouse = (type, point, extra = {}) => page.cdp('Input.dispatchMouseEvent', { type, x: point.x, y: point.y, button: 'left', ...extra })
  const key = name => page.evaluate(`document.dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(name)}, bubbles: true }))`)

  // The wheel, towards: bigger, about the pointer.
  const point = { x: mid.x + 200, y: mid.y - 100 }
  await mouse('mouseMoved', point, { button: 'none' })
  for (let i = 0; i < 4; i++) await mouse('mouseWheel', point, { deltaX: 0, deltaY: -120, button: 'none' })
  let now = await page.until(`(() => { const now = ${state}; return now.transform.includes('scale(2.') && now })()`)
  assert.ok(scaleOf(now.transform) > 1.5, now.transform)
  assert.ok(now.open)
  assert.equal(await page.evaluate(`getComputedStyle(document.querySelector('.vn-cg-frame')).cursor`), 'grab')
  await shot(page, 'desk-1-wheel.png')

  // Dragged with the mouse: moved, still open (a drag is no click beside the picture).
  const before = shiftOf(now.transform)
  await mouse('mousePressed', mid, { clickCount: 1 })
  for (let i = 1; i <= 6; i++) await mouse('mouseMoved', { x: mid.x - i * 25, y: mid.y - i * 10 }, { buttons: 1 })
  await mouse('mouseReleased', { x: mid.x - 150, y: mid.y - 60 }, { clickCount: 1 })
  await wait(400)
  now = await page.evaluate(state)
  assert.ok(now.open)
  assert.notDeepEqual(shiftOf(now.transform), before)

  // 0 whole; + bigger; ← → through them.
  await key('0')
  assert.equal((await page.evaluate(state)).transform, '')
  await key('+')
  assert.ok(scaleOf((await page.evaluate(state)).transform) > 1.2)
  await key('ArrowRight')
  now = await page.evaluate(state)
  assert.match(now.count, / 1 \/ 5$/)
  assert.equal(now.transform, '', 'another picture opens whole')
  await key('ArrowLeft')
  assert.equal((await page.evaluate(state)).count, '第 3 轮 · 5 / 5')

  // A double click: in; again: whole. Where motion is reduced, it does not glide.
  await page.media([{ name: 'prefers-reduced-motion', value: 'reduce' }])
  await mouse('mousePressed', mid, { clickCount: 1 })
  await mouse('mouseReleased', mid, { clickCount: 1 })
  await mouse('mousePressed', mid, { clickCount: 2 })
  await mouse('mouseReleased', mid, { clickCount: 2 })
  await page.until(`document.querySelector('.vn-cg .zoom-layer').style.transform !== ''`)
  assert.equal(await page.evaluate(`document.querySelector('.vn-cg .zoom-layer').classList.contains('glide')`), false)
  await page.media([])
  await key('0')

  // A click on the picture: the buttons hide and come back; a click on the dark beside it closes it.
  await mouse('mousePressed', mid, { clickCount: 1 })
  await mouse('mouseReleased', mid, { clickCount: 1 })
  await page.until(`document.querySelector('.vn-cg').classList.contains('bare')`)
  await wait(350)
  await mouse('mousePressed', mid, { clickCount: 1 })
  await mouse('mouseReleased', mid, { clickCount: 1 })
  await page.until(`!document.querySelector('.vn-cg').classList.contains('bare')`)
  await wait(350)
  await shot(page, 'desk-2-whole.png')
  // Beside the picture: left or right of a picture narrower than the screen's shape, else above or below.
  const beside = await page.evaluate(`(() => {
    const frame = document.querySelector('.vn-cg-frame').getBoundingClientRect()
    const img = document.querySelector('.vn-cg-frame img')
    const k = Math.min(frame.width / img.naturalWidth, frame.height / img.naturalHeight)
    const w = img.naturalWidth * k, h = img.naturalHeight * k
    return w < frame.width - 40 ? { x: frame.left + (frame.width - w) / 4, y: frame.top + frame.height * 0.75 } : { x: frame.left + frame.width / 3, y: frame.bottom - (frame.height - h) / 4 }
  })()`)
  await mouse('mousePressed', beside, { clickCount: 1 })
  await mouse('mouseReleased', beside, { clickCount: 1 })
  await page.until(`document.querySelector('.vn-cg').hidden`)
})

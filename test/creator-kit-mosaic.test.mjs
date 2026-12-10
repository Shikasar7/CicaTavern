// The creator kit's mosaic page (creator-kit/mosaic/mosaic.html): opened from disk as an author would, in a real
// browser. What it covers is what the Workshop's rules ask for (opaque blocks of one colour each, 1/80 of the long side
// and at least 8 px, every box widened by 8% and put on the image's grid: the numbers of the review tool's mosaic.py),
// nothing outside is touched, the boxes are kept as a JSON and read back, and the page reaches nothing on the network.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { pathToFileURL } from 'node:url'
import { zipData, zipEntries } from '../web/shared/zip.js'
import { browserPath, openPage } from './browser-page.mjs'

const PAGE = new URL('../creator-kit/mosaic/mosaic.html', import.meta.url)
const W = 1000
const H = 640
// The known image: every pixel's colour from where it is.
const at = (x, y) => [(x * 7 + y * 13) % 256, (x * 3) % 256, (y * 5 + x) % 256]

// The rule, written again here from mosaic.py (not taken from the page): Python's round (a half to even), int() cuts.
const roundHalfEven = v => (v - Math.floor(v) === 0.5 ? (Math.floor(v) % 2 === 0 ? Math.floor(v) : Math.floor(v) + 1) : Math.round(v))
const block = (w, h) => Math.max(8, roundHalfEven(Math.max(w, h) / 80))
function coveredArea(box, w, h) {
  const size = block(w, h)
  const x1 = Math.max(0, Math.trunc(box.x - box.w * 0.08))
  const y1 = Math.max(0, Math.trunc(box.y - box.h * 0.08))
  const x2 = Math.min(w, Math.trunc(box.x + box.w + box.w * 0.08 + 0.5))
  const y2 = Math.min(h, Math.trunc(box.y + box.h + box.h * 0.08 + 0.5))
  const cells = []
  for (let y = Math.floor(y1 / size) * size; y < y2; y += size) {
    for (let x = Math.floor(x1 / size) * size; x < x2; x += size) cells.push({ x, y, x2: Math.min(x + size, w), y2: Math.min(y + size, h) })
  }
  return { size, x1, y1, x2, y2, cells }
}

test('the mosaic page: a box drawn by hand covers by the rule, nothing else changes, boxes go to JSON and back, no network (in a browser)', { skip: !browserPath() && 'no Chrome or Edge here', timeout: 120000 }, async t => {
  const page = await openPage(pathToFileURL(new URL(PAGE).pathname.replace(/^\/([A-Za-z]:)/, '$1')).href, { network: true })
  t.after(() => page.close())
  await page.until('Boolean(window.mosaicTool)', 20000)
  assert.equal(await page.evaluate('mosaicTool.blockOf(1000, 640)'), 12, '1000 / 80 = 12.5: rounded to even, as Python does')

  // Two images: the known one, and one that will get no box (it goes out as it came).
  const plainBytes = await page.evaluate(`(async () => {
    const make = async (w, h, colour) => { const c = new OffscreenCanvas(w, h); const g = c.getContext('2d'); const d = g.createImageData(w, h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const [r, gg, b] = colour(x, y); const i = (y * w + x) * 4; d.data[i] = r; d.data[i + 1] = gg; d.data[i + 2] = b; d.data[i + 3] = 255 } g.putImageData(d, 0, 0); return c.convertToBlob({ type: 'image/png' }) }
    const known = new File([await make(${W}, ${H}, ${at.toString()})], 'known.png', { type: 'image/png' })
    const plain = new File([await make(40, 30, (x, y) => [x * 5, y * 7, 99])], '没框的.png', { type: 'image/png' })
    window.__plain = plain
    await mosaicTool.addFiles([known, plain])
    return [...new Uint8Array(await plain.arrayBuffer())]
  })()`)

  // A box drawn with the pointer, on the canvas as shown (scaled to fit).
  const drawn = await page.evaluate(`(async () => {
    const canvas = document.getElementById('canvas')
    const rect = canvas.getBoundingClientRect()
    const k = rect.width / ${W}
    const point = (type, x, y) => canvas.dispatchEvent(new PointerEvent(type, { clientX: rect.left + x * k, clientY: rect.top + y * k, button: 0, bubbles: true, pointerId: 1 }))
    point('pointerdown', 300, 200)
    point('pointermove', 360, 260)
    point('pointermove', 421, 331)
    point('pointerup', 421, 331)
    await new Promise(resolve => setTimeout(resolve, 50))
    return { boxes: mosaicTool.images[0].boxes, listed: document.querySelector('#list li .boxes').textContent }
  })()`)
  assert.equal(drawn.boxes.length, 1)
  const box = drawn.boxes[0]
  for (const [key, want] of Object.entries({ x: 300, y: 200, w: 121, h: 131 })) assert.ok(Math.abs(box[key] - want) <= 2, `${key}: ${box[key]} ≈ ${want}`)
  assert.equal(drawn.listed, '1 个框', 'the list says how many boxes')

  // Exported: a zip; the known image decoded as the browser reads it.
  const out = await page.evaluate(`(async () => {
    window.confirm = () => true
    const blob = await mosaicTool.zipBlob()
    const bytes = new Uint8Array(await blob.arrayBuffer())
    let text = ''
    for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
    return btoa(text)
  })()`)
  const zipBytes = Buffer.from(out, 'base64')
  const entries = zipEntries(zipBytes, { strict: true })
  assert.deepEqual(entries.map(entry => entry.name), ['known.png', '没框的.png'], 'every image, by its own name (UTF-8)')
  const known = Buffer.from(await zipData(zipBytes, entries[0]))
  const plain = Buffer.from(await zipData(zipBytes, entries[1]))
  assert.equal(createHash('sha256').update(plain).digest('hex'), createHash('sha256').update(Buffer.from(plainBytes)).digest('hex'), 'an image with no box goes out byte for byte as it came')
  assert.deepEqual([...known.subarray(1, 4)].map(c => String.fromCharCode(c)).join(''), 'PNG', 'a PNG stays a PNG')
  const rgba = Buffer.from(await page.evaluate(`(async () => {
    const bytes = Uint8Array.from(atob(${JSON.stringify(known.toString('base64'))}), c => c.charCodeAt(0))
    const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' })
    const c = new OffscreenCanvas(bitmap.width, bitmap.height)
    const g = c.getContext('2d')
    g.drawImage(bitmap, 0, 0)
    const data = g.getImageData(0, 0, bitmap.width, bitmap.height).data
    let text = ''
    for (let i = 0; i < data.length; i += 0x8000) text += String.fromCharCode(...data.subarray(i, i + 0x8000))
    return JSON.stringify({ w: bitmap.width, h: bitmap.height, data: btoa(text) })
  })()`).then(text => JSON.parse(text)).then(({ w, h, data }) => {
    assert.deepEqual([w, h], [W, H], 'the same size')
    return data
  }), 'base64')
  const pixel = (x, y) => [...rgba.subarray((y * W + x) * 4, (y * W + x) * 4 + 4)]

  const area = coveredArea(box, W, H)
  assert.equal(area.size, 12)
  const inside = new Uint8Array(W * H)
  for (const cell of area.cells) {
    // One colour, fully opaque: the average of what the block covered (cut to a whole number, as mosaic.py does).
    const sum = [0, 0, 0]
    let n = 0
    for (let y = cell.y; y < cell.y2; y++) {
      for (let x = cell.x; x < cell.x2; x++) {
        at(x, y).forEach((v, i) => (sum[i] += v))
        n++
        inside[y * W + x] = 1
      }
    }
    const want = [...sum.map(v => Math.floor(v / n)), 255]
    for (let y = cell.y; y < cell.y2; y++) for (let x = cell.x; x < cell.x2; x++) assert.deepEqual(pixel(x, y), want, `block at ${cell.x},${cell.y}: pixel ${x},${y}`)
  }
  // The blocks reach past the box by 8% and to the grid: the box's own edges are inside, and the area starts on the grid.
  assert.ok(area.cells[0].x % 12 === 0 && area.cells[0].y % 12 === 0 && area.cells[0].x <= area.x1 && area.cells[0].y <= area.y1)
  assert.ok(area.x1 < box.x && area.y1 < box.y && area.x2 > box.x + box.w && area.y2 > box.y + box.h, 'widened on every side')
  let outside = 0
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (inside[y * W + x]) continue
      const [r, g, b, a] = pixel(x, y)
      const [R, G, B] = at(x, y)
      if (r !== R || g !== G || b !== B || a !== 255) assert.fail(`outside the blocks, ${x},${y} changed: ${[r, g, b, a]} ≠ ${[R, G, B, 255]}`)
      outside++
    }
  }
  assert.ok(outside > W * H * 0.9)

  // A cut-out (transparent around it): a block over anything at all is fully opaque, its colour weighted by how opaque
  // each pixel was; a block over nothing (all transparent) stays as it was, nothing there to hide.
  const cutout = await page.evaluate(`(() => {
    const w = 16, h = 8, data = new Uint8ClampedArray(w * h * 4)
    for (let y = 0; y < h; y++) for (let x = 8; x < 16; x++) { const i = (y * w + x) * 4; data.set(x < 12 ? [200, 100, 0, 255] : [0, 0, 250, 64], i) }
    mosaicTool.mosaic(data, w, h, [{ x: 0, y: 0, w: 16, h: 8 }])
    return { left: [...data.slice(0, 4)], right: [...data.slice(8 * 4, 8 * 4 + 4)] }
  })()`)
  assert.deepEqual(cutout.left, [0, 0, 0, 0], 'nothing there: left as it was')
  assert.equal(cutout.right[3], 255, 'partly transparent: covered opaque')
  assert.deepEqual(cutout.right.slice(0, 3), [Math.floor((200 * 255 * 32) / (255 * 32 + 64 * 32)), Math.floor((100 * 255 * 32) / (255 * 32 + 64 * 32)), Math.floor((250 * 64 * 32) / (255 * 32 + 64 * 32))])

  // The boxes as a JSON: saved, changed, read back; one for an image not added yet waits for it.
  const json = JSON.parse(await page.evaluate('mosaicTool.boxesJson()'))
  assert.equal(json.format, 'cicatavern-mosaic-boxes')
  assert.deepEqual(json.images['known.png'].boxes, [box])
  const back = await page.evaluate(`(async () => {
    const saved = mosaicTool.boxesJson()
    mosaicTool.readBoxesJson(JSON.stringify({ images: { 'known.png': { boxes: [{ x: 1, y: 2, w: 30, h: 40 }], reviewed: true }, '后来的.png': { boxes: [{ x: 5, y: 6, w: 7, h: 8 }] } } }))
    const changed = { boxes: mosaicTool.images[0].boxes.map(b => ({ ...b })), reviewed: mosaicTool.images[0].reviewed }
    const read = mosaicTool.readBoxesJson(saved)
    const c = new OffscreenCanvas(20, 20)
    c.getContext('2d').fillRect(0, 0, 20, 20)
    await mosaicTool.addFiles([new File([await c.convertToBlob({ type: 'image/png' })], '后来的.png', { type: 'image/png' })])
    return { changed, read, again: mosaicTool.images[0].boxes, later: mosaicTool.images[2].boxes, keptInJson: JSON.parse(mosaicTool.boxesJson()).images['后来的.png'].boxes }
  })()`)
  assert.deepEqual(back.changed, { boxes: [{ x: 1, y: 2, w: 30, h: 40 }], reviewed: true })
  assert.deepEqual(back.again, [box], 'read back as saved')
  assert.deepEqual(back.later, [{ x: 5, y: 6, w: 7, h: 8 }], 'boxes for an image added later are put on it')
  assert.deepEqual(back.keptInJson, [{ x: 5, y: 6, w: 7, h: 8 }])

  // Images not marked checked: asked before export, not stopped.
  const asked = await page.evaluate(`(async () => {
    let asked = ''
    window.confirm = text => { asked = text; return false }
    document.getElementById('export-zip').click()
    await new Promise(resolve => setTimeout(resolve, 100))
    return asked
  })()`)
  assert.match(asked, /还有 3 张没标「看过了」/, "three images, none marked checked")

  // Nothing went out: only the page itself and the images it made.
  assert.ok(page.requests.length >= 1)
  const away = page.requests.filter(request => !/^(file|blob|data|about):/.test(request.url))
  assert.deepEqual(away, [], 'no request leaves this computer')
  // And the file asks for nothing of its own: no address in a src, href or url().
  const html = await readFile(PAGE, 'utf8')
  assert.doesNotMatch(html, /(?:src|href)\s*=\s*["'](?!#|blob:|data:)[^"']+["']|url\(\s*["']?(?!data:)[a-z]+:/i)
  assert.match(html, /connect-src 'none'/)
})

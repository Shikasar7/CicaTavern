// What NovelAI draws by (server/nai-reference.mjs): V5 (2026-11-24) and V4.5 each take it on canvases of their own.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { V5_CANVASES, naiReference, referenceCanvas } from '../server/nai-reference.mjs'
import { pngHead, pngRows, writePng } from '../server/png-pixels.mjs'

const picture = (width, height, colour, opaque = true) => {
  const rgba = new Uint8Array(width * height * 4)
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) rgba.set(colour(x, y), (y * width + x) * 4)
  return writePng(rgba, width, height, { opaque, level: 1 })
}

async function read(base64) {
  const head = pngHead(Buffer.from(base64, 'base64'))
  const next = await pngRows(head)
  const rows = Array.from({ length: head.height }, () => {
    const row = new Uint8Array(head.width * 4)
    next(row)
    return row
  })
  return { size: [head.width, head.height], alpha: head.color === 6, at: (x, y) => [...rows[y].subarray(x * 4, x * 4 + 4)] }
}
const near = (got, want, by = 3) => assert.ok(got.every((v, i) => Math.abs(v - want[i]) <= by), `${got} is not near ${want}`)

test('the canvases: V5 has 97 within a megapixel, V4.5 three', () => {
  assert.equal(V5_CANVASES.length, 97)
  assert.ok(V5_CANVASES.every(([w, h]) => w % 64 === 0 && h % 64 === 0 && w * h <= 1024 * 1024))
  for (const size of [[832, 1216], [1344, 768], [704, 1408], [704, 1472], [576, 1664], [256, 4096], [320, 3264], [1024, 1024]]) assert.ok(V5_CANVASES.some(one => one.join() === size.join()), size.join('x'))
  assert.deepEqual([referenceCanvas(1024, 1536, true), referenceCanvas(1472, 1472, true), referenceCanvas(100, 3000, true)], [[832, 1216], [1024, 1024], [256, 4096]])
  assert.deepEqual([referenceCanvas(832, 1216, false), referenceCanvas(1216, 832, false), referenceCanvas(900, 1000, false)], [[1024, 1536], [1536, 1024], [1472, 1472]])
})

test('V5: a 人设图 fills the canvas, cut evenly; one that fits goes as it is; what is see-through stays so', async () => {
  // Bands at the top and bottom, a red left half and a blue right one.
  const ref = await picture(1024, 1536, (x, y) => (y < 8 || y >= 1528 ? [0, 255, 0, 255] : x < 512 ? [200, 40, 40, 255] : [40, 40, 200, 255]))
  const out = await read(await naiReference(ref, true))
  assert.deepEqual([out.size, out.alpha], [[832, 1216], false])
  near(out.at(0, 0), [200, 40, 40, 255])
  near(out.at(831, 1215), [40, 40, 200, 255])
  near(out.at(400, 600), [200, 40, 40, 255])
  near(out.at(431, 600), [40, 40, 200, 255])

  const fits = await picture(832, 1216, () => [9, 9, 9, 255])
  assert.equal(await naiReference(fits, true), fits.toString('base64'))

  const cut = await read(await naiReference(await picture(500, 500, (x, y) => (x > 150 && x < 350 && y > 150 && y < 350 ? [200, 50, 60, 255] : [0, 0, 0, 0]), false), true))
  assert.deepEqual([cut.size, cut.alpha, cut.at(5, 5)[3]], [[1024, 1024], true, 0])
  near(cut.at(512, 512), [200, 50, 60, 255])
  near(cut.at(316, 512).slice(0, 3), [200, 50, 60], 6) // no dark rim from what is see-through beside it
})

test("NovelAI's own pictures: the settings hidden in the alpha's last bit do not go along", async () => {
  const drawn = await picture(832, 1216, (x, y) => [40, 50, 60, x === 0 && y % 2 ? 254 : 255], false)
  const out = await read(await naiReference(drawn, true))
  assert.deepEqual([out.size, out.alpha, out.at(0, 1)], [[832, 1216], false, [40, 50, 60, 255]])
})

test('V4.5: a 立绘 whole on one of its canvases, what is left over in its own edges, on white', async () => {
  const drawn = await picture(832, 1216, (x, y) => (y < 4 ? [10, 200, 10, 255] : y >= 1212 ? [10, 10, 200, 255] : [90, 90, 90, 255]))
  const out = await read(await naiReference(drawn, false))
  assert.deepEqual([out.size, out.alpha], [[1024, 1536], false])
  near(out.at(500, 0), [10, 200, 10, 255])
  near(out.at(500, 1535), [10, 10, 200, 255])
  near(out.at(500, 760), [90, 90, 90, 255])
  const clear = await read(await naiReference(await picture(300, 300, () => [0, 0, 0, 0], false), false))
  assert.deepEqual([clear.size, clear.alpha], [[1472, 1472], false])
  near(clear.at(700, 700), [255, 255, 255, 255])
})

test('one not read here (a JPEG, a broken file) goes as it is, for NovelAI to say so', async () => {
  for (const bytes of [Buffer.from('ffd8ffe000104a464946', 'hex'), Buffer.from('89504e470d0a1a0a0000000d49484452000003000000030008', 'hex'), Buffer.from('nothing')]) {
    assert.equal(await naiReference(bytes, true), bytes.toString('base64'))
  }
})

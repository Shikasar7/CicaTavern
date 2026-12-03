// 立绘微动 made in the app (plans/33; web/shared/live-make.js): the depth and sway from a cut-out's outline, the head
// and shoulders sent for the eye edit (found past fox ears, a crown, a hat, a raised sword: 红尘剑心录's 立绘, shrunk,
// in test/fixtures/live-make/), lining an edit up, and pasting back only two eyes (a bad edit refused).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { inflateSync } from 'node:zlib'
import { eyeBand } from '../web/shared/sprite-live.js'
import { EYE_PROMPTS, alignEdit, alphaOf, cropOnWhite, depthFromOutline, distanceInside, eyesFrom, headBox, largestPart, liveOp, pasteEyes, resize, swayFromOutline } from '../web/shared/live-make.js'

/** An 8-bit RGBA or RGB PNG (what the fixtures are) → { rgba, width, height }. */
function readPng(file) {
  const bytes = readFileSync(new URL(`./fixtures/live-make/${file}`, import.meta.url))
  let at = 8
  let width = 0
  let height = 0
  let type = 0
  const data = []
  while (at < bytes.length) {
    const length = bytes.readUInt32BE(at)
    const kind = bytes.toString('latin1', at + 4, at + 8)
    const body = bytes.subarray(at + 8, at + 8 + length)
    if (kind === 'IHDR') {
      width = body.readUInt32BE(0)
      height = body.readUInt32BE(4)
      assert.equal(body[8], 8, 'eight bits a channel')
      type = body[9]
      assert.equal(body[12], 0, 'not interlaced')
    }
    if (kind === 'IDAT') data.push(body)
    at += 12 + length
  }
  const channels = type === 6 ? 4 : type === 2 ? 3 : assert.fail(`colour type ${type}`)
  const raw = inflateSync(Buffer.concat(data))
  const stride = width * channels
  const out = new Uint8Array(height * stride)
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)]
    for (let x = 0; x < stride; x++) {
      const v = raw[y * (stride + 1) + 1 + x]
      const a = x >= channels ? out[y * stride + x - channels] : 0
      const b = y ? out[(y - 1) * stride + x] : 0
      const c = x >= channels && y ? out[(y - 1) * stride + x - channels] : 0
      const p = a + b - c
      const pa = Math.abs(p - a)
      const pb = Math.abs(p - b)
      const pc = Math.abs(p - c)
      const predicted = [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][filter]
      out[y * stride + x] = (v + predicted) & 255
    }
  }
  const rgba = new Uint8ClampedArray(width * height * 4)
  for (let i = 0; i < width * height; i++) {
    for (let k = 0; k < 3; k++) rgba[i * 4 + k] = out[i * channels + k]
    rgba[i * 4 + 3] = channels === 4 ? out[i * channels + 3] : 255
  }
  return { rgba, width, height }
}

/** A made-up figure: a round head on a body, with what the test asks for. RGBA, transparent around it. */
function figure({ width = 160, height = 200, sash = false } = {}) {
  const rgba = new Uint8ClampedArray(width * height * 4)
  const paint = (x, y, [r, g, b]) => {
    if (x < 0 || y < 0 || x >= width || y >= height) return
    const i = (y * width + x) * 4
    rgba.set([r, g, b, 255], i)
  }
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const head = Math.hypot(x - 60, y - 40) < 18
      const body = y > 55 && Math.abs(x - 60) < 30 - Math.max(0, 70 - y) * 0.8
      // A sash from the hip, hanging out and away.
      const tail = sash && y > 70 && y < 190 && Math.abs(x - (86 + (y - 70) * 0.4)) < 4
      if (head) paint(x, y, [240, 200, 180])
      else if (body || tail) paint(x, y, [60, 60, 120])
    }
  }
  return rgba
}

test('the depth swells from the outline: white near the middle, the edges and the background dark', () => {
  const rgba = figure()
  const alpha = alphaOf(rgba, 160, 200)
  const depth = depthFromOutline(alpha, 160, 200)
  assert.equal(depth.length, 160 * 200)
  const at = (x, y) => depth[y * 160 + x]
  assert.ok(at(60, 140) > 180, `the body's middle is near (${at(60, 140)})`)
  assert.ok(at(60, 140) > at(34, 140) + 60, 'the edge is further than the middle')
  // The head nearer than a part of the body as thick as it.
  assert.ok(at(60, 40) > at(46, 140), 'the head is lifted a little')
})

test('what sways is what reaches out from the trunk: a sash, its tip most; the head and the trunk never', () => {
  const rgba = figure({ sash: true })
  const sway = swayFromOutline(alphaOf(rgba, 160, 200), 160, 200)
  const at = (x, y) => sway[y * 160 + x]
  assert.ok(at(60, 120) < 20, `the trunk stays (${at(60, 120)})`)
  assert.ok(at(60, 40) < 10, `the face stays (${at(60, 40)})`)
  assert.ok(at(130, 180) > 80, `the sash's end sways (${at(130, 180)})`)
  assert.ok(at(130, 180) > at(102, 110), 'more toward its end')
})

test('distances inside a shape and its biggest piece', () => {
  const set = new Uint8Array(9 * 9)
  for (let y = 1; y < 8; y++) for (let x = 1; x < 8; x++) set[y * 9 + x] = 1
  const d = distanceInside(set, 9, 9)
  assert.equal(d[4 * 9 + 4], 4)
  assert.equal(d[1 * 9 + 1], 1)
  assert.equal(d[0], 0)
  const two = new Uint8Array(10)
  two.set([1, 1, 0, 1, 1, 1, 1, 0, 0, 1])
  assert.deepEqual([...largestPart(two, 10, 1)], [0, 0, 0, 1, 1, 1, 1, 0, 0, 0])
})

// Where each one's eyes are, in the fixture's pixels (208 × 320), read off the picture by eye.
const EYES = {
  'fox-ears.png': [[78, 66], [98, 66]],
  'crown.png': [[105, 65], [122, 65]],
  'hat.png': [[93, 57], [115, 57]],
  'sword.png': [[130, 74], [146, 74]],
}

for (const [file, eyes] of Object.entries(EYES)) {
  test(`the head and shoulders hold both eyes in the face's part of the box: ${file}`, () => {
    const { rgba, width, height } = readPng(file)
    const box = headBox(rgba, width, height)
    for (const [x, y] of eyes) {
      const fx = (x - box.x) / box.side
      const fy = (y - box.y) / box.side
      // pasteEyes looks for eyes in x 0.15–0.85, y 0.12–0.7 of the box.
      assert.ok(fx > 0.17 && fx < 0.83 && fy > 0.14 && fy < 0.68, `${file}: the eye at ${x},${y} sits at ${fx.toFixed(2)},${fy.toFixed(2)} of ${JSON.stringify(box)}`)
    }
    // Head and shoulders, not a tight head: a good part of the figure's width.
    assert.ok(box.side >= height * 0.3, `${file}: a box of ${box.side}`)
  })
}

/** A face on white: skin, two dark eyes (open) or two thin lines (shut), a mouth. RGBA side × side. */
function face(side, { shut = false, dx = 0, dy = 0, scale = 1, oneEye = false, scribble = false } = {}) {
  const rgba = new Uint8ClampedArray(side * side * 4).fill(255)
  const c = side / 2
  for (let y = 0; y < side; y++) {
    for (let x = 0; x < side; x++) {
      const u = (x - c - dx) / scale + c
      const v = (y - c - dy) / scale + c
      const i = (y * side + x) * 4
      let colour = null
      if (Math.hypot(u - c, v - side * 0.42) < side * 0.28) colour = [240, 205, 185]
      // Hair over the top: dark, with strands (something to line up on).
      if (v < side * 0.24 && Math.abs(u - c) < side * 0.34 && Math.sin(u * 0.7) > -0.6) colour = [40, 30, 40]
      for (const [ex, which] of [[c - side * 0.11, 0], [c + side * 0.11, 1]]) {
        if (oneEye && which === 1) continue
        const ey = side * 0.4
        const inEye = shut ? Math.abs(v - ey - side * 0.012) < side * 0.006 && Math.abs(u - ex) < side * 0.05 : ((u - ex) / (side * 0.05)) ** 2 + ((v - ey) / (side * 0.03)) ** 2 < 1
        if (inEye) colour = shut ? [90, 50, 50] : [40, 60, 140]
      }
      if (Math.abs(v - side * 0.56) < side * 0.006 && Math.abs(u - c) < side * 0.05) colour = [170, 70, 70]
      if (scribble && v > side * 0.2 && v < side * 0.7 && Math.sin(u * 0.3 + v * 0.2) > 0.3) colour = [20, 160, 40]
      if (colour) rgba.set([...colour, 255], i)
    }
  }
  return rgba
}

test('an edit scaled and moved a little is lined up again', () => {
  const side = 200
  const base = face(side)
  const moved = face(side, { dx: 5, dy: -4, scale: 1.03 })
  const { scale, dx, dy } = alignEdit(base, moved, side)
  assert.ok(Math.abs(scale - 1 / 1.03) < 0.012, `scale ${scale}`)
  assert.ok(Math.abs(dx + 5) <= 1.5 && Math.abs(dy - 4) <= 1.5, `moved back by ${dx},${dy}`)
})

test('only the two eyes are pasted back; the rest is the original to the pixel', () => {
  const side = 200
  const base = face(side)
  // The edit also changes the mouth and the hair's colour a little, as models do: none of that comes back.
  const edited = face(side, { shut: true, dx: 2, dy: 1 })
  const lined = alignEdit(base, edited, side).image
  const out = pasteEyes(base, lined, null, side)
  assert.equal(out.ok, true, out.why)
  assert.equal(out.eyes.length, 2)
  const [left, right] = [...out.eyes].sort((a, b) => a.x0 - b.x0)
  assert.ok(left.x1 < side / 2 && right.x0 > side / 2, 'one each side')
  // Far from the eyes, untouched.
  for (const [x, y] of [[100, 150], [20, 20], [100, 112]]) {
    const i = (y * side + x) * 4
    assert.deepEqual([...out.image.slice(i, i + 3)], [...base.slice(i, i + 3)], `${x},${y} is the original`)
  }
  // At an eye, the shut one.
  const i = (Math.round(side * 0.412) * side + Math.round(side * 0.39)) * 4
  assert.notDeepEqual([...out.image.slice(i, i + 3)], [...base.slice(i, i + 3)])
})

test('a bad edit is refused: nothing changed, one eye, a picture drawn anew', () => {
  const side = 200
  const base = face(side)
  assert.equal(pasteEyes(base, base, null, side).why, 'unchanged')
  const one = pasteEyes(base, alignEdit(base, face(side, { shut: true, oneEye: true }), side).image, null, side)
  assert.equal(one.ok, false)
  const drawnAnew = pasteEyes(base, alignEdit(base, face(side, { shut: true, scribble: true }), side).image, null, side)
  assert.equal(drawnAnew.ok, false)
  assert.equal(drawnAnew.why, 'too-much')
})

test('a whole blink frame: the edit of the crop, any size, pasted into the 立绘', () => {
  const side = 200
  const width = 300
  const height = 400
  const rgba = new Uint8ClampedArray(width * height * 4)
  const head = face(side)
  // The face set into a bigger picture, the rest transparent.
  for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) rgba.set(head.slice((y * side + x) * 4, (y * side + x) * 4 + 4), ((y + 40) * width + x + 50) * 4)
  const box = { x: 50, y: 40, side }
  const sent = cropOnWhite(rgba, width, height, box, 256)
  assert.equal(sent.length, 256 * 256 * 4)
  // The model answers bigger than it was sent.
  const answer = resize(face(side, { shut: true }), side, side, 400, 400)
  const frame = eyesFrom(rgba, width, height, box, answer, 400, 400)
  assert.equal(frame.ok, true, frame.why)
  assert.equal(frame.image.length, rgba.length)
  assert.ok(frame.eyes.every(eye => eye.x0 >= 50 && eye.x1 <= 250 && eye.y0 >= 40 && eye.y1 <= 240))
  // Alpha is the original's.
  for (let i = 3; i < rgba.length; i += 4097) assert.equal(frame.image[i], rgba[i])
  // The stage finds the eyes in it the way it reads them (web/sprite-live.js eyeBand, on a smaller copy): two eyes,
  // nothing else, so it blinks. (A frame flattened on white differed all round the outline and never blinked.)
  const small = [resize(rgba, width, height, 150, 200), resize(frame.image, width, height, 150, 200)]
  const band = eyeBand(small[0], small[1], 150, 200, 0)
  assert.ok(band, 'the stage finds the eyes')
  assert.equal(band.eyes.length, 2)
  // The worker's way in gives the same.
  assert.equal(liveOp('eyes', { rgba, width, height, box, edited: answer, ew: 400, eh: 400 }).ok, true)
  assert.throws(() => liveOp('nothing', {}), /no such op/)
})

test('the prompts ask for the eyes alone', () => {
  assert.match(EYE_PROMPTS.closed, /close the character's eyes/)
  assert.match(EYE_PROMPTS.half, /HALF-CLOSED/)
  for (const prompt of Object.values(EYE_PROMPTS)) assert.match(prompt, /Change NOTHING else/)
})

// ─── web/live-maker.js makeLive: what is sent to be saved ────────────

/**
 * The page's makeLive in Node: its '/x.js' imports read from web/, and just enough of a browser (canvases that hand
 * pixels through, createImageBitmap, fetch) for a 300 × 400 立绘 holding face(200) at (50, 40). `answers` says how
 * each eye edit comes back; → { run(options), puts (the bodies of PUT …/live), asked (the eye edits asked for) }.
 */
async function pageMaker(answers) {
  const { register } = await import('node:module')
  const web = new URL('../web/', import.meta.url).href
  register(`data:text/javascript,${encodeURIComponent(`export async function resolve(specifier, context, next) {
    return next(specifier.startsWith('/') && !specifier.startsWith('//') ? ${JSON.stringify(web)} + specifier.slice(1) : specifier, context)
  }`)}`)
  globalThis.document ??= { documentElement: { dataset: { uiLang: 'zh' } } }
  globalThis.document.createElement = () => {
    const canvas = { width: 0, height: 0, pixels: null }
    canvas.getContext = () => ({
      drawImage: source => { canvas.pixels = source.pixels },
      getImageData: (x, y, w, h) => ({ data: canvas.pixels ?? new Uint8ClampedArray(w * h * 4), width: w, height: h }),
      putImageData: image => { canvas.pixels = image.data },
    })
    canvas.toDataURL = (type = 'image/png') => `data:${type};base64,AAAA`
    return canvas
  }
  globalThis.ImageData = class { constructor(data, width, height) { Object.assign(this, { data, width, height }) } }
  globalThis.createImageBitmap = async blob => ({ ...blob.picture, close() {} })
  const width = 300
  const height = 400
  const side = 200
  const rgba = new Uint8ClampedArray(width * height * 4)
  const head = face(side)
  for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) rgba.set(head.slice((y * side + x) * 4, (y * side + x) * 4 + 4), ((y + 40) * width + x + 50) * 4)
  const pictures = {
    '/api/sprites/c1/sp-a.png': { pixels: rgba, width, height },
    // Shut eyes, bigger than the crop sent (as a model answers): pasted back as two eyes.
    'data:edit': { pixels: resize(face(side, { shut: true }), side, side, 400, 400), width: 400, height: 400 },
  }
  const puts = []
  const asked = []
  const reply = (status, data) => ({ ok: status < 400, status, json: async () => data, blob: async () => ({}) })
  const realFetch = globalThis.fetch
  globalThis.fetch = async (url, { method = 'GET', body } = {}) => {
    if (pictures[url]) return { ok: true, status: 200, blob: async () => ({ picture: pictures[url] }) }
    if (url.endsWith('/live/eyes')) {
      const { state } = JSON.parse(body)
      asked.push(state)
      const answer = answers[state]
      return answer === 'ok' ? reply(200, { image: 'data:edit' }) : reply(504, { error: answer })
    }
    if (url.endsWith('/live') && method === 'PUT') {
      puts.push(JSON.parse(body))
      return reply(200, { saved: true })
    }
    return reply(404, { error: 'not here' })
  }
  const { makeLive } = await import('../web/live-maker.js')
  const target = { cardId: 'c1', entryId: 'e1', kind: 'sprite', key: '', file: 'sp-a.png' }
  return { puts, asked, run: options => makeLive(target, { outline: false, box: { x: 50, y: 40, side }, ...options }), restore: () => { globalThis.fetch = realFetch } }
}

test('makeLive: a failed eye edit keeps the frame made before (left out, not cleared); 不眨眼 clears; the source file goes along', async t => {
  // The shut eyes time out: nothing about the eyes is sent, so the server keeps both; the half-shut is not asked for.
  let page = await pageMaker({ closed: '改眼睛超过 180 秒没有回来' })
  t.after(() => page.restore())
  let out = await page.run({ eyes: true })
  assert.deepEqual(page.asked, ['closed'])
  assert.equal(out.failed.closed, '改眼睛超过 180 秒没有回来')
  assert.deepEqual(out.made, [])
  const [first] = page.puts
  assert.equal(first.file, 'sp-a.png', 'the picture they were made from')
  assert.ok(!('blink' in first) && !('half' in first), 'a failed edit never clears what worked before')

  // The shut eyes made, the half-shut refused: the new shut eyes sent, the half-shut left as it was.
  page.restore()
  page = await pageMaker({ closed: 'ok', half: '请求失败（500）' })
  out = await page.run({ eyes: true })
  assert.deepEqual(page.asked, ['closed', 'half'])
  assert.deepEqual(out.made, ['blink'])
  assert.equal(out.failed.half, '请求失败（500）')
  assert.match(page.puts[0].blink, /^data:image\/webp/)
  assert.ok(!('half' in page.puts[0]))

  // 不眨眼: the eyes made before are cleared on purpose, nothing is asked of the 画图方式.
  out = await page.run({ eyes: false, still: true })
  assert.equal(page.puts[1].blink, null)
  assert.equal(page.puts[1].half, null)
  assert.deepEqual(page.asked, ['closed', 'half'])
})

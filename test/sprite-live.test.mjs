// 立绘微动 (plans/31; web/shared/sprite-live.js, server/scenes.mjs setLive, server/card-pack.mjs): the extra pictures
// a 立绘 may carry, which of them a 表情 borrows, how the device and the player's choices pick the way pictures move,
// the clocks (breath, blink, lean), reading the body's rows and the eyes' band; on the server, setting and clearing
// them, a new picture taking them away, and a pack carrying them to another card.
import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import zlib from 'node:zlib'
import { BLINK, BLINK_TOTAL, LIVE_PARTS, SHOULDER_LAG, blinkClosure, cleanLiveParts, liveStrengths, blinkWeights, bodyByEyes, bodyRows, breathCurve, cleanLive, createTracks, easePull, eyeBand, liveFiles, liveMode, liveOf, lookPull, nextBlink, nextBreath, nextGlance, pictureMode, sameShape, springTo } from '../web/shared/sprite-live.js'
import { PACK_MANIFEST } from '../server/card-pack.mjs'
import { writeCardPng } from '../server/cards.mjs'
import { createApp } from '../server/http.mjs'
import { zipData, zipEntries } from '../web/shared/zip.js'

/** A seeded random: the same numbers every run. */
function seeded(seed = 7) {
  let s = seed >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 2 ** 32
  }
}

// ─── The mouse ───────────────────────────────────────────────────────

test('the mouse holds a look while it moves, not from before the picture nor from outside its box', () => {
  assert.equal(lookPull({ at: 1000, born: 500, now: 1100 }), 1)
  assert.equal(lookPull({ at: 1000, born: 1200, now: 1300 }), 0, 'the click that brought the picture up does not turn it')
  assert.equal(lookPull({ at: 1000, born: 500, now: 1100, inside: false }), 0)
  assert.equal(lookPull({ at: 0, born: 0, now: 1100 }), 0, 'no mouse yet')
  assert.equal(lookPull({ at: 1000, born: 500, now: 1000 + 3750 }), 0.5, 'fading after it stops')
  assert.equal(lookPull({ at: 1000, born: 500, now: 9000 }), 0)
})

test('the pull is taken up and let go gently, the same at any frame rate', () => {
  const run = (value, wanted, seconds, fps) => {
    for (let i = 0; i < seconds * fps; i++) value = easePull(value, wanted, 1 / fps)
    return value
  }
  assert.ok(easePull(0, 1, 1 / 60) < 0.05, 'no jump in the first frame')
  assert.ok(run(0, 1, 2, 60) > 0.97)
  assert.ok(run(1, 0, 3, 60) < 0.03)
  assert.ok(Math.abs(run(0, 1, 0.5, 30) - run(0, 1, 0.5, 60)) < 1e-9)
})

// ─── The format ──────────────────────────────────────────────────────

test('cleanLive keeps known kinds with file names the app writes', () => {
  assert.deepEqual(cleanLive({ depth: 'lv-depth-a1b2c3.png', blink: 'lv-blink-a1b2c3.webp', half: 'lv-half-a1b2c3.webp', mask: 'm.jpg' }), { depth: 'lv-depth-a1b2c3.png', blink: 'lv-blink-a1b2c3.webp', half: 'lv-half-a1b2c3.webp', mask: 'm.jpg' })
  assert.deepEqual(cleanLive({ depth: 'd.png', mouth: 'x.png', blink: '../../evil.png', mask: 'm.gif' }), { depth: 'd.png' })
  assert.equal(cleanLive({ depth: '', blink: 7 }), null)
  assert.equal(cleanLive(null), null)
  assert.equal(cleanLive(['d.png']), null)
  assert.equal(cleanLive('d.png'), null)
  assert.deepEqual(liveFiles({ file: 'a.png', live: { depth: 'd.png', mask: 'bad name.png' } }), ['d.png'])
  assert.deepEqual(liveFiles({ file: 'a.png' }), [])
})

test('a 表情 borrows the 立绘\'s depth and mask but never its closed eyes; an outfit borrows nothing', () => {
  const base = { file: 'a.png', live: { depth: 'd.png', mask: 'm.png', blink: 'b.png', half: 'h.png' } }
  assert.deepEqual(liveOf('face', { file: 'smile.png' }, base), { depth: 'd.png', mask: 'm.png' })
  assert.deepEqual(liveOf('face', { file: 'smile.png', live: { blink: 'sb.png', depth: 'sd.png' } }, base), { blink: 'sb.png', depth: 'sd.png', mask: 'm.png' })
  assert.equal(liveOf('outfit', { file: 'coat.png' }, base), null)
  assert.deepEqual(liveOf('outfit', { file: 'coat.png', live: { depth: 'cd.png' } }, base), { depth: 'cd.png' })
  assert.deepEqual(liveOf('sprite', base), { depth: 'd.png', mask: 'm.png', blink: 'b.png', half: 'h.png' })
  assert.equal(liveOf('sprite', { file: 'a.png' }), null)
  assert.equal(liveOf('face', { file: 'smile.png' }, null), null)
})

test('an outfit\'s own 表情 borrows depth and sway from that outfit\'s picture; a 动作 borrows nothing', () => {
  const coat = { file: 'coat.png', live: { depth: 'cd.png', mask: 'cm.png', blink: 'cb.png' } }
  assert.deepEqual(liveOf('dressed', { file: 'coat-smile.png' }, coat), { depth: 'cd.png', mask: 'cm.png' })
  assert.deepEqual(liveOf('dressed', { file: 'coat-smile.png', live: { depth: 'own.png' } }, coat), { depth: 'own.png', mask: 'cm.png' })
  // One in an outfit is a 动作 too when pictureOf gives it no base.
  assert.equal(liveOf('dressed', { file: 'coat-arms.png' }, null), null)
  assert.equal(liveOf('pose', { file: 'arms.png' }, coat), null)
  assert.deepEqual(liveOf('pose', { file: 'arms.png', live: { depth: 'ad.png', blink: 'ab.png' } }, coat), { depth: 'ad.png', blink: 'ab.png' })
})

test('extra pictures are used only in the 立绘\'s own shape', () => {
  assert.ok(sameShape(416, 640, 832, 1280))
  assert.ok(sameShape(512, 790, 832, 1280))
  assert.ok(!sameShape(512, 512, 832, 1280))
  assert.ok(!sameShape(0, 640, 832, 1280))
})

// ─── Switching ───────────────────────────────────────────────────────

test('liveMode: the switch and reduced motion stop it; no WebGL, saving data, a low battery, little memory or slowness leave the breath', () => {
  const able = { webgl: true }
  assert.equal(liveMode(able), 'gl')
  assert.equal(liveMode({ ...able, setting: true }), 'gl')
  assert.equal(liveMode({ ...able, setting: false }), 'off')
  assert.equal(liveMode({ ...able, reduced: true }), 'off')
  assert.equal(liveMode({ webgl: false }), 'css')
  assert.equal(liveMode({ ...able, slow: true }), 'css')
  assert.equal(liveMode({ ...able, saveData: true }), 'css')
  assert.equal(liveMode({ ...able, battery: { level: 0.15, charging: false } }), 'css')
  assert.equal(liveMode({ ...able, battery: { level: 0.15, charging: true } }), 'gl')
  assert.equal(liveMode({ ...able, battery: { level: 0.8, charging: false } }), 'gl')
  assert.equal(liveMode({ ...able, memory: 2 }), 'css')
  assert.equal(liveMode({ ...able, memory: 8 }), 'gl')
  assert.equal(liveMode({ webgl: false, reduced: true }), 'off')
})

test('pictureMode: the shader only for a picture with extra pictures, the rest breathe in CSS', () => {
  assert.equal(pictureMode('gl', { depth: '/api/sprites/c1/lv-depth-a1b2c3.png' }), 'gl')
  assert.equal(pictureMode('gl', null), 'css')
  assert.equal(pictureMode('gl', {}), 'css')
  assert.equal(pictureMode('gl', { depth: '', other: 'x.png' }), 'css')
  assert.equal(pictureMode('css', { depth: 'd.png' }), 'css')
  assert.equal(pictureMode('off', { depth: 'd.png' }), 'off')
  assert.equal(pictureMode('off', null), 'off')
})

// ─── Clocks ──────────────────────────────────────────────────────────

test('a blink is drawn pictures in turn: half shut, shut, half shut a little longer, open; short fades between', () => {
  assert.equal(blinkClosure(-5), 0)
  assert.equal(blinkClosure(0), 0)
  assert.equal(blinkClosure(BLINK_TOTAL), 0)
  assert.equal(blinkClosure(BLINK_TOTAL + 100), 0)
  // Plateaus: each picture holds long enough to be seen at 30 frames a second.
  const at = value => { let n = 0; for (let ms = 0; ms < BLINK_TOTAL; ms++) if (blinkClosure(ms) === value) n++; return n }
  assert.ok(at(0.5) >= 33 * 2, `half shut ${at(0.5)} ms`)
  assert.ok(at(1) >= 50, `shut ${at(1)} ms`)
  assert.ok(BLINK.again > BLINK.half, 'eyes open slower than they close')
  assert.ok(BLINK_TOTAL >= 150 && BLINK_TOTAL <= 260, `a blink is about a fifth of a second (${BLINK_TOTAL})`)
  // Up, then down, never skipping straight from open to shut.
  let before = 0
  let peak = false
  for (let ms = 0; ms < BLINK_TOTAL; ms += 2) {
    const value = blinkClosure(ms)
    assert.ok(Math.abs(value - before) <= 0.5 / BLINK.fade * 2 + 1e-9, `no jump at ${ms}`)
    if (!peak) assert.ok(value >= before - 1e-9)
    else assert.ok(value <= before + 1e-9)
    if (value === 1) peak = true
    before = value
  }
})

test('blinkWeights: the half-shut picture in the half steps, the shut one at the bottom; without it, open → shut → open', () => {
  assert.deepEqual(blinkWeights(0, true), { half: 0, shut: 0 })
  assert.deepEqual(blinkWeights(0.5, true), { half: 1, shut: 0 })
  assert.deepEqual(blinkWeights(1, true), { half: 0, shut: 1 })
  assert.deepEqual(blinkWeights(0.75, true), { half: 0.5, shut: 0.5 })
  assert.deepEqual(blinkWeights(0.5, false), { half: 0, shut: 0 })
  assert.deepEqual(blinkWeights(1, false), { half: 0, shut: 1 })
  assert.deepEqual(blinkWeights(0.75, false), { half: 0, shut: 0.5 })
  assert.deepEqual(blinkWeights(3, true), { half: 0, shut: 1 })
})

test('blinks come at uneven waits of 2.5–9 s, now and then two at once', () => {
  const random = seeded(3)
  const waits = []
  let doubles = 0
  for (let i = 0; i < 2000; i++) {
    const next = nextBlink(random)
    waits.push(next.wait)
    if (next.double) doubles++
  }
  assert.ok(waits.every(wait => wait >= 2500 && wait <= 9000))
  assert.ok(new Set(waits).size > 500, 'never a metronome')
  const mean = waits.reduce((a, b) => a + b, 0) / waits.length
  assert.ok(mean > 3800 && mean < 5600, `mean ${mean}`)
  assert.ok(doubles > 80 && doubles < 260, `doubles ${doubles}`)
})

test('a breath: zero at both ends, smooth, in shorter than out, each a little different', () => {
  assert.equal(breathCurve(0), 0)
  assert.equal(breathCurve(1), 0)
  let peak = 0
  let at = 0
  for (let x = 0; x <= 1; x += 0.001) {
    const value = breathCurve(x)
    if (value > peak) {
      peak = value
      at = x
    }
  }
  assert.ok(Math.abs(peak - 1) < 1e-3)
  assert.ok(at > 0.35 && at < 0.5, 'in over less than half the breath')
  // A rest at the end, before the next one (inhale, exhale, pause).
  for (let x = 0.87; x < 1; x += 0.01) assert.equal(breathCurve(x), 0)
  assert.ok(breathCurve(0.8) > 0)
  for (let x = 0; x < 1; x += 0.002) assert.ok(Math.abs(breathCurve(x + 0.002) - breathCurve(x)) < 0.02, `no jump at ${x}`)
  const random = seeded(11)
  const breaths = Array.from({ length: 200 }, () => nextBreath(random))
  assert.ok(breaths.every(b => b.length >= 4000 && b.length <= 5500 && b.depth >= 0.85 && b.depth <= 1.1))
})

test('a person\'s clocks run on without jumps, blink now and then, and lean slowly', () => {
  const tracks = createTracks(seeded(5), 0)
  let last = tracks.at(0)
  let blinks = 0
  let closed = false
  let maxLean = 0
  for (let now = 16; now < 60000; now += 16) {
    const state = tracks.at(now)
    assert.ok(Math.abs(state.breath - last.breath) < 0.03, `breath jumps at ${now}`)
    assert.ok(Math.abs(state.lean - last.lean) < 0.02, `lean jumps at ${now}`)
    if (state.blink === 1 && !closed) blinks++
    closed = state.blink === 1
    maxLean = Math.max(maxLean, Math.abs(state.lean))
    last = state
  }
  // A minute: about a dozen blinks (a few double), never a stare and never a flutter.
  assert.ok(blinks >= 7 && blinks <= 20, `blinks ${blinks}`)
  assert.ok(maxLean <= 1 && maxLean > 0.5)
})

test('the player parts: each strength kept to 10–200%, turned off as 0 but remembered, bad values the defaults', () => {
  assert.deepEqual(cleanLiveParts(null), { ...LIVE_PARTS, off: [] })
  assert.deepEqual(cleanLiveParts('x'), { ...LIVE_PARTS, off: [] })
  const parts = cleanLiveParts({ breath: 1.5, head: 9, sway: -1, depth: 'deep', lean: 0.333, look: false, blink: 'no', off: ['head', 'nose', 'lean'], extra: 1 })
  assert.deepEqual(parts, { breath: 1.5, head: 2, sway: 0.1, depth: 1, lean: 0.33, look: false, blink: true, off: ['head', 'lean'] })
  const strengths = liveStrengths(parts)
  assert.deepEqual(strengths, { look: false, blink: true, breath: 1.5, head: 0, sway: 0.1, depth: 1, lean: 0 })
  // Turned on again: the strength it had.
  assert.equal(liveStrengths({ ...parts, off: [] }).head, 2)
  // Nothing saved: everything as made.
  assert.deepEqual(liveStrengths(undefined), { look: true, blink: true, breath: 1, head: 1, sway: 1, depth: 1, lean: 1 })
})

test('glances: the head turns now and then to somewhere new, gently, and is never quite still', () => {
  const random = seeded(9)
  const glances = Array.from({ length: 500 }, () => nextGlance(random))
  assert.ok(glances.every(g => Math.abs(g.x) <= 1 && Math.abs(g.y) <= 0.7 && Math.abs(g.tilt) <= 1))
  assert.ok(glances.every(g => g.hold >= 1800 && g.hold <= 9000 && g.move >= 380 && g.move <= 700))
  const middle = glances.filter(g => Math.abs(g.x) < 0.6).length
  assert.ok(middle > 350, `mostly near the middle (${middle})`)
  const tracks = createTracks(seeded(4), 0)
  let last = tracks.at(0).head
  let moved = 0
  let still = 0
  for (let now = 16; now < 60000; now += 16) {
    const { head } = tracks.at(now)
    const step = Math.abs(head.x - last.x) + Math.abs(head.y - last.y) + Math.abs(head.tilt - last.tilt)
    assert.ok(step < 0.12, `the head jumps at ${now} (${step})`)
    if (step > 0.01) moved++
    if (step === 0) still++
    last = head
  }
  assert.ok(moved > 30, `turns now and then (${moved} frames turning)`)
  assert.equal(still, 0, 'never quite still')
})

test('the shoulders rise a moment after the chest', () => {
  const tracks = createTracks(seeded(2), 0)
  let chestPeak = { at: 0, value: 0 }
  let shoulderPeak = { at: 0, value: 0 }
  // The first full breath after 6 s.
  for (let now = 6000; now < 12000; now += 4) {
    const state = tracks.at(now)
    if (state.breath > chestPeak.value) chestPeak = { at: now, value: state.breath }
    if (state.shoulders > shoulderPeak.value) shoulderPeak = { at: now, value: state.shoulders }
  }
  assert.ok(Math.abs(shoulderPeak.at - chestPeak.at - SHOULDER_LAG) <= 8, `${shoulderPeak.at - chestPeak.at} ms later`)
})

test('a spring with less damping swings past and comes back: hair after the head', () => {
  let hair = { x: 0, y: 0, vx: 0, vy: 0 }
  let most = 0
  for (let i = 0; i < 240; i++) {
    hair = springTo(hair, { x: 1, y: 0 }, 1 / 60, 2.8, 0.35)
    most = Math.max(most, hair.x)
  }
  assert.ok(most > 1.1 && most < 1.6, `past by ${most - 1}`)
  assert.ok(Math.abs(hair.x - 1) < 0.05, 'and settles')
})

test('the pointer spring eases to where it points and settles', () => {
  let state = { x: 0, y: 0, vx: 0, vy: 0 }
  const seen = []
  for (let i = 0; i < 120; i++) {
    state = springTo(state, { x: 1, y: -0.5 }, 1 / 60)
    seen.push(state.x)
  }
  assert.ok(seen[2] < 0.2, 'no jump')
  assert.ok(Math.abs(state.x - 1) < 0.02 && Math.abs(state.y + 0.5) < 0.02)
  assert.ok(seen.every(x => x <= 1.02), 'no overshoot to speak of')
  // A long pause between frames moves it no further than a short step would.
  const after = springTo({ x: 0, y: 0, vx: 0, vy: 0 }, { x: 1, y: 0 }, 5)
  assert.ok(after.x < 0.2)
})

// ─── Reading a picture ───────────────────────────────────────────────

/** An alpha mask of a figure: a round head, a neck, shoulders out to `shoulderWidth`, tapering below. */
function figure(width, height, { top = 20, head = 40, shoulderAt = 120, shoulderWidth = 150 } = {}) {
  const alpha = new Uint8Array(width * height)
  const middle = width / 2
  for (let y = 0; y < height; y++) {
    let half = 0
    if (y >= top && y < top + head * 2) half = Math.sqrt(Math.max(0, head ** 2 - (y - top - head) ** 2)) * 0.8
    else if (y >= top + head * 2 && y < shoulderAt) half = 14
    else if (y >= shoulderAt) half = Math.max(30, shoulderWidth / 2 - (y - shoulderAt) * 0.1)
    for (let x = Math.round(middle - half); x < Math.round(middle + half); x++) if (x >= 0 && x < width) alpha[y * width + x] = 255
  }
  return alpha
}

test('bodyRows finds the head, the shoulders where it widens, a waist below, and the middle', () => {
  const width = 240
  const height = 480
  const rows = bodyRows(figure(width, height), width, height)
  assert.ok(Math.abs(rows.top - 20 / height) < 0.01)
  assert.ok(Math.abs(rows.shoulder - 120 / height) < 0.02, `shoulder ${rows.shoulder * height}`)
  assert.ok(rows.waist > rows.shoulder + 0.1 && rows.waist < 0.75)
  assert.ok(Math.abs(rows.axis - 0.5) < 0.02)
  // The head: its middle across, between the top and the shoulders down, reaching about half of that.
  assert.ok(Math.abs(rows.headX - 0.5) < 0.02)
  assert.ok(rows.headY > rows.top && rows.headY < rows.shoulder)
  assert.ok(Math.abs(rows.headR - (rows.shoulder - rows.top) / 2) < 0.005)
  // A head to the left of the body: its middle, not the body's.
  const leaning = new Uint8Array(width * height)
  const shape = figure(width, height)
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) leaning[y * width + x] = y < 100 ? shape[y * width + Math.min(width - 1, x + 30)] : shape[y * width + x]
  assert.ok(bodyRows(leaning, width, height).headX < 0.42)
  // Nothing there: a guess, never a throw.
  assert.deepEqual(bodyRows(new Uint8Array(100), 10, 10), { top: 0, shoulder: 0.25, waist: 0.55, axis: 0.5, headX: 0.5, headY: 0.12, headR: 0.1 })
  // A figure that never clearly widens: the shoulders still land somewhere sensible.
  const column = new Uint8Array(width * height)
  for (let y = 10; y < height; y++) for (let x = 100; x < 140; x++) column[y * width + x] = 255
  const guess = bodyRows(column, width, height)
  assert.ok(guess.shoulder > guess.top && guess.shoulder < 0.45)
})

test('bodyRows: loose hair about the head is not the shoulders when a neck comes below it', () => {
  const width = 240
  const height = 360
  const alpha = new Uint8Array(width * height)
  // Thin on top, hair out to 134 wide at the cheeks, a neck of 90, then shoulders that fill the picture.
  const wide = y => (y < 70 ? 70 + y * 0.9 : y < 100 ? 133 - (y - 70) * 1.4 : y < 112 ? 90 : Math.min(220, 90 + (y - 112) * 3))
  for (let y = 4; y < height; y++) for (let x = Math.round(120 - wide(y) / 2); x < Math.round(120 + wide(y) / 2); x++) alpha[y * width + x] = 255
  const rows = bodyRows(alpha, width, height)
  assert.ok(rows.shoulder * height > 112 && rows.shoulder * height < 140, `shoulder ${rows.shoulder * height}`)
})

test('bodyByEyes: the chest that breathes is below the chin, however wide the hair and sleeves', () => {
  const guess = { top: 0, shoulder: 0.1, waist: 0.29, axis: 0.5, headX: 0.5, headY: 0.05, headR: 0.05 }
  const eye = (x, y) => ({ x0: x - 0.04, x1: x + 0.04, y0: y - 0.01, y1: y + 0.01 })
  // A half-length picture 0.65 as wide as high, the eyes 0.1 of the height apart at 0.25.
  const eyes = { x0: 0.38, x1: 0.62, y0: 0.24, y1: 0.26, eyes: [eye(0.423, 0.25), eye(0.577, 0.25)] }
  const body = bodyByEyes(guess, eyes, 0.65)
  const chin = 0.25 + 0.1 * 1.2
  assert.ok(body.shoulder > chin && body.shoulder < 0.5, `shoulder ${body.shoulder}`)
  assert.ok(body.waist > body.shoulder + 0.2 && body.waist <= 0.94)
  assert.ok(Math.abs(body.headY - 0.24) < 0.01 && body.headY + body.headR > chin - 0.02, 'the head reaches the chin')
  assert.equal(body.axis, guess.axis)
  // One eye: the face as long below it as above. None: what the outline said.
  const one = bodyByEyes(guess, { ...eyes, eyes: [eye(0.5, 0.25)] }, 0.65)
  assert.ok(one.shoulder > 0.45 && one.shoulder < 0.65)
  assert.equal(bodyByEyes(guess, null, 0.65), guess)
})

/** Two RGBA pictures: a skin-coloured figure, the second with dark eyes changed in `changes` boxes. */
function eyes(width, height, changes, { alphaTop = 0 } = {}) {
  const base = new Uint8ClampedArray(width * height * 4)
  for (let i = 0; i < width * height; i++) {
    base.set([230, 200, 180, Math.floor(i / width) >= alphaTop ? 255 : 0], i * 4)
  }
  const blink = new Uint8ClampedArray(base)
  for (const [x0, y0, x1, y1] of changes) {
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) blink.set([60, 40, 40], (y * width + x) * 4)
  }
  return { base, blink }
}

test('eyeBand: where the closed eyes differ, as a padded wide band; noise, a tall change or none are not eyes', () => {
  const width = 200
  const height = 400
  const { base, blink } = eyes(width, height, [[60, 80, 90, 88], [110, 80, 140, 88]])
  const band = eyeBand(base, blink, width, height, 0)
  assert.ok(band)
  assert.ok(band.x0 < 60 / width && band.x1 > 140 / width)
  assert.ok(band.y0 < 80 / height && band.y1 > 88 / height)
  assert.ok(band.y1 - band.y0 < 0.06)
  // Each eye its own box, so each lid comes down over its own eye.
  assert.equal(band.eyes.length, 2)
  assert.ok(band.eyes[0].x1 < 100 / width && band.eyes[1].x0 > 100 / width)
  // A tilted head: one eye higher than the other, each box where its eye is.
  const tilted = eyes(width, height, [[60, 70, 90, 78], [110, 84, 140, 92]])
  const both = eyeBand(tilted.base, tilted.blink, width, height, 0).eyes
  assert.equal(both.length, 2)
  assert.ok(both[0].y1 < both[1].y1 && both[0].y0 < 72 / height && both[1].y0 > 76 / height)
  // One eye (a face in profile): one box.
  const one = eyes(width, height, [[60, 80, 90, 88]])
  assert.equal(eyeBand(one.base, one.blink, width, height, 0).eyes.length, 1)
  // The same pictures: nothing to blink with.
  assert.equal(eyeBand(base, base, width, height, 0), null)
  // A change far down the body (a hand) is out of the search.
  const low = eyes(width, height, [[60, 300, 140, 310]])
  assert.equal(eyeBand(low.base, low.blink, width, height, 0), null)
  // Half the head changed: something else, not eyes.
  const big = eyes(width, height, [[20, 20, 180, 150]])
  assert.equal(eyeBand(big.base, big.blink, width, height, 0), null)
  // A few stray pixels: noise.
  const stray = eyes(width, height, [[10, 10, 12, 12], [150, 100, 151, 101]])
  assert.equal(eyeBand(stray.base, stray.blink, width, height, 0), null)
  // Changes where the picture is see-through do not count.
  const clear = eyes(width, height, [[60, 80, 90, 88], [110, 80, 140, 88]], { alphaTop: 100 })
  assert.equal(eyeBand(clear.base, clear.blink, width, height, 0), null)
})

// ─── The server ──────────────────────────────────────────────────────

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64')
const url = buffer => `data:image/png;base64,${buffer.toString('base64')}`
const CARD = { spec: 'chara_card_v2', spec_version: '2.0', data: { name: '红尘', description: '江湖', first_mes: '雨落。', extensions: {} } }

async function setup(t) {
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'sprite-live-'))
  const app = createApp({ dataRoot, proxy: 'off', edition: 'release' })
  const server = await app.listen({ port: 0 })
  t.after(async () => {
    app.network.stop()
    server.closeAllConnections?.()
    server.close()
    await rm(dataRoot, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  })
  const base = `http://127.0.0.1:${server.address().port}`
  const call = async (pathname, { method = 'GET', body } = {}) => {
    const res = await fetch(`${base}${pathname}`, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: body ? JSON.stringify(body) : undefined })
    return { status: res.status, body: await res.json() }
  }
  const raw = async pathname => {
    const res = await fetch(`${base}${pathname}`)
    return { status: res.status, data: Buffer.from(await res.arrayBuffer()) }
  }
  const png = writeCardPng(PNG, CARD)
  const card = (await call('/api/cards/import', { method: 'POST', body: { filename: '红尘.png', data: png.toString('base64') } })).body
  const media = (await call(`/api/cards/${card.id}/media`, { method: 'PUT', body: { roster: [{ name: '云微', kind: 'girl', looks: 'black hair', wardrobe: [{ name: '官服', tags: 'official robe' }] }] } })).body
  const [girl] = media.roster
  const spritesDir = path.join(dataRoot, 'cards', card.id, 'sprites')
  return { call, raw, app, id: card.id, girl, spritesDir, base }
}

test('a 立绘\'s extra pictures: set, read back, served, one cleared, all gone with a new picture', async t => {
  const { call, raw, id, girl, spritesDir } = await setup(t)
  // Nothing to add them to yet.
  assert.equal((await call(`/api/cards/${id}/sprites/${girl.id}/live`, { method: 'PUT', body: { depth: url(PNG) } })).status, 404)
  assert.equal((await call(`/api/cards/${id}/sprites/${girl.id}`, { method: 'PUT', body: { image: url(PNG) } })).status, 200)

  let view = (await call(`/api/cards/${id}/sprites/${girl.id}/live`, { method: 'PUT', body: { depth: url(PNG), blink: url(PNG), half: url(PNG), mask: url(PNG) } })).body
  const live = view.sprites[girl.id].live
  assert.deepEqual(Object.keys(live).sort(), ['blink', 'depth', 'half', 'mask'])
  for (const file of Object.values(live)) {
    assert.match(file, /^lv-(depth|blink|half|mask)-[0-9a-f]{6}\.png$/)
    const served = await raw(`/api/sprites/${id}/${file}`)
    assert.equal(served.status, 200)
    assert.ok(served.data.equals(PNG))
  }
  assert.deepEqual((await call(`/api/cards/${id}/sprites`)).body.sprites[girl.id].live, live)

  // One cleared, one replaced, one kept.
  view = (await call(`/api/cards/${id}/sprites/${girl.id}/live`, { method: 'PUT', body: { blink: null, mask: url(PNG) } })).body
  assert.equal(view.sprites[girl.id].live.blink, undefined)
  assert.equal(view.sprites[girl.id].live.depth, live.depth)
  assert.notEqual(view.sprites[girl.id].live.mask, live.mask)
  let files = await readdir(spritesDir)
  assert.ok(!files.includes(live.blink) && !files.includes(live.mask), 'the old files are gone')

  // Not a picture: refused, nothing changed.
  assert.equal((await call(`/api/cards/${id}/sprites/${girl.id}/live`, { method: 'PUT', body: { depth: 'data:text/plain;base64,aGk=' } })).status, 400)
  assert.equal((await call(`/api/cards/${id}/sprites/${girl.id}/live`, { method: 'PUT', body: { kind: 'nonsense', depth: url(PNG) } })).status, 400)

  // A new 立绘: they were made for the old one, so they go with it.
  const kept = view.sprites[girl.id].live
  view = (await call(`/api/cards/${id}/sprites/${girl.id}`, { method: 'PUT', body: { image: url(PNG) } })).body
  assert.equal(view.sprites[girl.id].live, undefined)
  files = await readdir(spritesDir)
  for (const file of Object.values(kept)) assert.ok(!files.includes(file))
})

test('a 表情 and an outfit carry their own; deleting the picture deletes them', async t => {
  const { call, id, girl, spritesDir } = await setup(t)
  await call(`/api/cards/${id}/sprites/${girl.id}`, { method: 'PUT', body: { image: url(PNG) } })
  await call(`/api/cards/${id}/sprites/${girl.id}/expressions/smile`, { method: 'PUT', body: { image: url(PNG) } })
  const outfit = (await call(`/api/cards/${id}/media`)).body.roster[0].wardrobe[0]
  await call(`/api/cards/${id}/sprites/${girl.id}/outfits/${outfit.id}`, { method: 'PUT', body: { image: url(PNG) } })

  assert.equal((await call(`/api/cards/${id}/sprites/${girl.id}/live`, { method: 'PUT', body: { kind: 'face', key: 'angry', blink: url(PNG) } })).status, 404)
  assert.equal((await call(`/api/cards/${id}/sprites/${girl.id}/live`, { method: 'PUT', body: { kind: 'face', key: 'nonsense', blink: url(PNG) } })).status, 404)
  let view = (await call(`/api/cards/${id}/sprites/${girl.id}/live`, { method: 'PUT', body: { kind: 'face', key: 'smile', blink: url(PNG) } })).body
  const face = view.expressions[girl.id].smile.live.blink
  view = (await call(`/api/cards/${id}/sprites/${girl.id}/live`, { method: 'PUT', body: { kind: 'outfit', key: outfit.id, depth: url(PNG) } })).body
  const coat = view.outfits[girl.id][outfit.id].live.depth
  assert.ok(face && coat)
  assert.equal(view.sprites[girl.id].live, undefined, 'the 立绘 itself has none')

  await call(`/api/cards/${id}/sprites/${girl.id}/expressions/smile`, { method: 'DELETE' })
  await call(`/api/cards/${id}/sprites/${girl.id}/outfits/${outfit.id}`, { method: 'DELETE' })
  const files = await readdir(spritesDir)
  assert.ok(!files.includes(face) && !files.includes(coat))
})

test('extra pictures made for a picture replaced meanwhile are refused (409), the new one untouched; the same one takes them', async t => {
  const { call, id, girl, spritesDir } = await setup(t)
  let view = (await call(`/api/cards/${id}/sprites/${girl.id}`, { method: 'PUT', body: { image: url(PNG) } })).body
  const first = view.sprites[girl.id].file
  // Made from the picture in the slot: saved.
  view = (await call(`/api/cards/${id}/sprites/${girl.id}/live`, { method: 'PUT', body: { file: first, depth: url(PNG), blink: url(PNG) } })).body
  assert.ok(view.sprites[girl.id].live.depth && view.sprites[girl.id].live.blink)
  // A new upload while a run was going (uploads do not wait in the pictures' queue).
  view = (await call(`/api/cards/${id}/sprites/${girl.id}`, { method: 'PUT', body: { image: url(PNG) } })).body
  const second = view.sprites[girl.id].file
  assert.notEqual(second, first)
  const before = await readdir(spritesDir)
  const late = await call(`/api/cards/${id}/sprites/${girl.id}/live`, { method: 'PUT', body: { file: first, depth: url(PNG), blink: url(PNG) } })
  assert.equal(late.status, 409)
  assert.match(late.body.error, /换掉了/)
  assert.equal((await call(`/api/cards/${id}/sprites`)).body.sprites[girl.id].live, undefined, 'the new picture got none of them')
  assert.deepEqual((await readdir(spritesDir)).sort(), before.sort(), 'no file written')
  // A part left out is kept, null clears it (a failed eye edit sends nothing; 不眨眼 sends null).
  view = (await call(`/api/cards/${id}/sprites/${girl.id}/live`, { method: 'PUT', body: { file: second, depth: url(PNG), blink: url(PNG), half: url(PNG) } })).body
  const kept = view.sprites[girl.id].live
  view = (await call(`/api/cards/${id}/sprites/${girl.id}/live`, { method: 'PUT', body: { file: second, mask: url(PNG) } })).body
  assert.equal(view.sprites[girl.id].live.blink, kept.blink)
  assert.equal(view.sprites[girl.id].live.half, kept.half)
  view = (await call(`/api/cards/${id}/sprites/${girl.id}/live`, { method: 'PUT', body: { file: second, blink: null, half: null } })).body
  assert.equal(view.sprites[girl.id].live.blink, undefined)
  assert.equal(view.sprites[girl.id].live.half, undefined)
})

test('sprites.json naming files it should not: the bad names are dropped on reading', async t => {
  const { call, id, girl, spritesDir } = await setup(t)
  await call(`/api/cards/${id}/sprites/${girl.id}`, { method: 'PUT', body: { image: url(PNG) } })
  const { writeFile, readFile } = await import('node:fs/promises')
  const file = path.join(spritesDir, '..', 'sprites.json')
  const saved = JSON.parse(await readFile(file, 'utf8'))
  saved.sprites[girl.id].live = { depth: '../../secret.png', blink: 'fine.png', extra: 'x.png' }
  await writeFile(file, JSON.stringify(saved))
  assert.deepEqual((await call(`/api/cards/${id}/sprites`)).body.sprites[girl.id].live, { blink: 'fine.png' })
})

test('a pack carries the extra pictures to the card it is imported as', async t => {
  const { call, raw, id, girl, base } = await setup(t)
  await call(`/api/cards/${id}/sprites/${girl.id}`, { method: 'PUT', body: { image: url(PNG) } })
  await call(`/api/cards/${id}/sprites/${girl.id}/expressions/smile`, { method: 'PUT', body: { image: url(PNG) } })
  await call(`/api/cards/${id}/sprites/${girl.id}/live`, { method: 'PUT', body: { depth: url(PNG), mask: url(PNG) } })
  await call(`/api/cards/${id}/sprites/${girl.id}/live`, { method: 'PUT', body: { kind: 'face', key: 'smile', blink: url(PNG) } })

  const survey = (await call(`/api/cards/${id}/pack`)).body
  assert.equal(survey.parts.find(part => part.key === 'sprites').count, 2, 'the count is of pictures, not their extra ones')
  const made = (await call(`/api/cards/${id}/pack`, { method: 'POST', body: { include: ['sprites'] } })).body
  const zip = (await raw(made.path)).data
  const entries = zipEntries(zip)
  assert.equal(entries.filter(entry => entry.name.startsWith('sprites/')).length, 5)
  const manifest = JSON.parse(Buffer.from(await zipData(zip, entries.find(entry => entry.name === PACK_MANIFEST), bytes => zlib.inflateRawSync(bytes))).toString('utf8'))
  assert.deepEqual(Object.keys(manifest.sprites[girl.id].live).sort(), ['depth', 'mask'])
  assert.deepEqual(Object.keys(manifest.expressions[girl.id].smile.live), ['blink'])

  const sent = await fetch(`${base}/api/card-packs`, { method: 'POST', headers: { 'content-type': 'application/zip', 'x-agent-tavern': '1' }, body: zip }).then(res => res.json())
  const fresh = (await call('/api/cards/import', { method: 'POST', body: { pack: sent.pack } })).body
  assert.equal(fresh.arrived.sprites, 2)
  const view = (await call(`/api/cards/${fresh.id}/sprites`)).body
  assert.deepEqual(view.sprites[girl.id].live, manifest.sprites[girl.id].live)
  assert.deepEqual(view.expressions[girl.id].smile.live, manifest.expressions[girl.id].smile.live)
  for (const file of [...Object.values(view.sprites[girl.id].live), view.expressions[girl.id].smile.live.blink]) {
    assert.equal((await raw(`/api/sprites/${fresh.id}/${file}`)).status, 200)
  }
})

test('a mouth atlas travels with its box; rejecting a bad box or replacing the picture leaves no dangling file', async t => {
  const { call, raw, id, girl, base } = await setup(t)
  const sprite = `/api/cards/${id}/sprites/${girl.id}`
  await call(sprite, { method: 'PUT', body: { image: url(PNG) } })
  const mouthBox = [0.41, 0.25, 0.5, 0.29]
  const put = body => call(sprite + '/live', { method: 'PUT', body })
  const saved = await put({ mouth: url(PNG), mouthBox, depth: url(PNG) })
  const live = saved.body.sprites[girl.id].live
  assert.deepEqual(live.mouthBox, mouthBox)
  assert.match(live.mouth, /^lv-mouth-\w+\.png$/)
  assert.equal((await put({ mouth: url(PNG), mouthBox: [0, 0, 1, 1] })).status, 400)
  assert.equal((await put({ half: url(PNG) })).body.sprites[girl.id].live.mouth, live.mouth)
  const made = (await call(`/api/cards/${id}/pack`, { method: 'POST', body: { include: ['sprites'] } })).body
  const zip = (await raw(made.path)).data
  const sent = await fetch(base + '/api/card-packs', { method: 'POST', headers: { 'content-type': 'application/zip', 'x-agent-tavern': '1' }, body: zip }).then(res => res.json())
  const fresh = (await call('/api/cards/import', { method: 'POST', body: { pack: sent.pack } })).body
  const copied = (await call(`/api/cards/${fresh.id}/sprites`)).body.sprites[girl.id].live
  assert.deepEqual(copied.mouthBox, mouthBox)
  assert.ok((await raw(`/api/sprites/${fresh.id}/${copied.mouth}`)).data.equals(PNG))
  const cleared = (await put({ mouth: null })).body.sprites[girl.id].live
  assert.equal(cleared.mouthBox, undefined)
  assert.equal(cleared.depth, live.depth)
  assert.equal((await raw(`/api/sprites/${id}/${live.mouth}`)).status, 404)
  const again = (await put({ mouth: url(PNG), mouthBox })).body.sprites[girl.id].live
  await call(sprite, { method: 'PUT', body: { image: url(PNG) } })
  assert.equal((await raw(`/api/sprites/${id}/${again.mouth}`)).status, 404)
})

test('a pack whose live names a file it does not hold, or a bad name, brings the picture without it', async t => {
  const { call, raw, id, girl, base } = await setup(t)
  await call(`/api/cards/${id}/sprites/${girl.id}`, { method: 'PUT', body: { image: url(PNG) } })
  await call(`/api/cards/${id}/sprites/${girl.id}/live`, { method: 'PUT', body: { depth: url(PNG) } })
  const made = (await call(`/api/cards/${id}/pack`, { method: 'POST', body: { include: ['sprites'] } })).body
  const zip = (await raw(made.path)).data
  // Rewrite the manifest: the depth points at a file the zip lacks, the mask at a bad name.
  const { zipEntries: writeZip, crcOf } = await import('../server/update/zip.mjs')
  const entries = zipEntries(zip)
  const files = []
  for (const entry of entries) {
    let data = Buffer.from(await zipData(zip, entry, bytes => zlib.inflateRawSync(bytes)))
    if (entry.name === PACK_MANIFEST) {
      const manifest = JSON.parse(data.toString('utf8'))
      manifest.sprites[girl.id].live = { depth: 'lv-depth-ffffff.png', mask: '../../x.png' }
      data = Buffer.from(JSON.stringify(manifest))
    }
    files.push({ name: entry.name, data, when: new Date(), crc: crcOf(data) })
  }
  const bent = writeZip(files)
  const sent = await fetch(`${base}/api/card-packs`, { method: 'POST', headers: { 'content-type': 'application/zip', 'x-agent-tavern': '1' }, body: bent }).then(res => res.json())
  const fresh = (await call('/api/cards/import', { method: 'POST', body: { pack: sent.pack } })).body
  assert.equal(fresh.arrived.sprites, 1)
  assert.equal((await call(`/api/cards/${fresh.id}/sprites`)).body.sprites[girl.id].live, undefined)
})

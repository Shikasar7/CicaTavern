// @ts-check
// The picture a NovelAI drawing goes by (精准参考: a 人设图, or a 立绘 for its expressions and outfits) on a canvas the
// model reads. NovelAI's own page fits it before sending, each model its own way, and V4.5 answers any other size with
// "Error encoding v4 director references". Fitted here, not on the page: a 立绘 comes in the size it was drawn or
// uploaded, and which model draws is only known now (V5 with its allowance used up falls back to V4.5).
import { createHash } from 'node:crypto'
import { breather, pngHead, pngRows, writePng } from './png-pixels.mjs'

/** @type {[number, number][]} */
const V45_CANVASES = [[1024, 1536], [1536, 1024], [1472, 1472]]

/**
 * V5's, as NovelAI's page lists them since 2026-11-24 (97): every height from 1024 to 4096 in steps of 64 with the
 * widest multiple of 64 that stays within 1024 × 1024 pixels, and each turned on its side.
 * @type {[number, number][]}
 */
export const V5_CANVASES = Array.from({ length: 49 }, (_, n) => 1024 + n * 64).flatMap(long => {
  const short = Math.floor(1024 * 1024 / long / 64) * 64
  return short === long ? [[long, long]] : [[short, long], [long, short]]
})

/** The canvas nearest in shape: by the ratio for V4.5, by its logarithm for V5, as NovelAI's page picks them. */
export function referenceCanvas(width, height, v5) {
  const off = (/** @type {[number, number]} */ [w, h]) => (v5 ? Math.abs(Math.log(w / h) - Math.log(width / height)) : Math.abs(w / h - width / height))
  return (v5 ? V5_CANVASES : V45_CANVASES).reduce((best, size) => (off(size) < off(best) ? size : best))
}

const cubic = d => (d < 1 ? (1.5 * d - 2.5) * d * d + 1 : d < 2 ? ((-0.5 * d + 2.5) * d - 4) * d + 2 : 0)

/** For each of `size` pixels along one side, which of the `from` there are make it and how much each counts. */
function tapsOf(from, size, scale) {
  const wide = Math.max(1, 1 / scale) // made smaller: each stands for several
  const start = (from - size / scale) / 2
  return Array.from({ length: size }, (_, n) => {
    const middle = start + (n + 0.5) / scale - 0.5
    const first = Math.ceil(middle - 2 * wide)
    const weights = []
    for (let at = first; at <= middle + 2 * wide; at++) weights.push(cubic(Math.abs(at - middle) / wide))
    const sum = weights.reduce((a, b) => a + b, 0)
    // Past an edge, the edge itself: what V4.5's canvas has left over takes on the picture's own edges, as the page's
    // padForReference does it (padded in black, the band gets drawn).
    return weights.map((weight, i) => [Math.min(from - 1, Math.max(0, first + i)) * 4, weight / sum])
  })
}

/** Rows of pixels made `size` long, each times its alpha while they are added up. */
async function across(rgba, width, height, size, scale, breathe) {
  const taps = tapsOf(width, size, scale)
  // Turned on the way: done twice, the picture is upright again.
  const out = new Uint8ClampedArray(size * height * 4)
  for (let y = 0; y < height; y++) {
    const row = y * width * 4
    for (let x = 0; x < size; x++) {
      let r = 0
      let g = 0
      let b = 0
      let a = 0
      for (const [at, weight] of taps[x]) {
        const i = row + at
        const alpha = rgba[i + 3] * weight
        r += rgba[i] * alpha
        g += rgba[i + 1] * alpha
        b += rgba[i + 2] * alpha
        a += alpha
      }
      const o = (x * height + y) * 4
      if (a > 0) {
        out[o] = r / a
        out[o + 1] = g / a
        out[o + 2] = b / a
        out[o + 3] = a
      }
    }
    await breathe()
  }
  return out
}

/**
 * The picture for that model: V5 fills its canvas (what sticks out is cut off evenly) and keeps what is see-through;
 * V4.5 has the whole picture on it, on white. As it is when it fits already, or is not a PNG read here.
 */
async function fit(png, v5) {
  const head = pngHead(png)
  const { width, height } = head
  if (!width || !height) return png
  const [w, h] = referenceCanvas(width, height, v5)
  const same = w === width && h === height
  if (same && head.color !== 4 && head.color !== 6) return png
  const next = await pngRows(head)
  if (!next) return png
  const breathe = breather()
  let pixels = new Uint8ClampedArray(width * height * 4)
  let opaque = true
  for (let y = 0; y < height; y++) {
    const row = pixels.subarray(y * width * 4, (y + 1) * width * 4)
    next(row)
    for (let i = 0; i < row.length; i += 4) {
      // NovelAI's own pictures carry their settings in the alpha's last bit: 254 is solid, 1 is nothing.
      let a = row[i + 3]
      if (a === 254) a = 255
      else if (a === 1) a = 0
      if (!v5 && a < 255) {
        for (let c = 0; c < 3; c++) row[i + c] = (row[i + c] * a + 255 * (255 - a)) / 255
        a = 255
      }
      row[i + 3] = a
      if (a !== 255) opaque = false
    }
    await breathe()
  }
  if (!same) {
    const scale = v5 ? Math.max(w / width, h / height) : Math.min(w / width, h / height)
    pixels = await across(pixels, width, height, w, scale, breathe)
    pixels = await across(pixels, height, w, h, scale, breathe)
  }
  return writePng(pixels, w, h, { opaque, level: 6 })
}

const KEPT = 4
const kept = new Map() // the last few made: one 立绘 goes along with eight expressions in a row

/** The picture as NovelAI's V5 or V4.5 takes it, as base64. */
export async function naiReference(picture, v5) {
  const key = `${v5 ? 5 : 4} ${createHash('sha1').update(picture).digest('hex')}`
  const made = kept.get(key) ?? (await fit(picture, v5).catch(() => picture)).toString('base64')
  kept.delete(key)
  kept.set(key, made)
  if (kept.size > KEPT) kept.delete(kept.keys().next().value)
  return made
}

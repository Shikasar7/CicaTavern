// @ts-check
// A PNG's pixels and back, in plain JavaScript (the server has no picture library, and iOS no WebAssembly): what the
// small avatars (avatar-thumb.mjs) and NovelAI's reference pictures (nai-reference.mjs) are made with.
import { promisify } from 'node:util'
import { deflate, inflate } from 'node:zlib'
import { pngChunk } from './cards.mjs'

const inflated = promisify(inflate)
const deflated = promisify(deflate)

/** A picture larger than this (as bytes undone) is not worth the memory: not read. */
const MAX_RAW = 96 * 1024 * 1024
/** How long the work may keep the server to itself before others get their turn. */
const SLICE_MS = 8
/** Values of each pixel, by the PNG's colour type. @type {Record<number, number>} */
const CHANNELS = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }

/**
 * What a PNG says of itself, its data still packed. A broken one lacks a head: no size.
 * @typedef {object} PngHead
 * @property {Buffer[]} data
 * @property {Buffer | null} palette
 * @property {Buffer | null} alpha
 * @property {number} [width]
 * @property {number} [height]
 * @property {number} [depth]
 * @property {number} [color]
 * @property {boolean} [interlaced]
 */

/** To be awaited often in a long piece of work: lets others have their turn once it has run for SLICE_MS. */
export function breather() {
  let since = performance.now()
  return async () => {
    if (performance.now() - since <= SLICE_MS) return
    await new Promise(resolve => setImmediate(resolve))
    since = performance.now()
  }
}

/** What a PNG says of itself, and its data still packed. @param {Buffer} png */
export function pngHead(png) {
  /** @type {PngHead} */
  const head = { data: [], palette: null, alpha: null }
  for (let offset = 8; offset + 12 <= png.length;) {
    const length = png.readUInt32BE(offset)
    const type = png.toString('latin1', offset + 4, offset + 8)
    const body = png.subarray(offset + 8, offset + 8 + length)
    offset += 12 + length
    if (type === 'IHDR') Object.assign(head, { width: body.readUInt32BE(0), height: body.readUInt32BE(4), depth: body[8], color: body[9], interlaced: body[12] !== 0 })
    else if (type === 'PLTE') head.palette = body
    else if (type === 'tRNS') head.alpha = body
    else if (type === 'IDAT') head.data.push(body)
    else if (type === 'IEND') break
  }
  return head
}

/** Undo a row's filter in place (PNG 9.2); `before` is the row above, undone. @param {number} kind @param {Uint8Array} row @param {Uint8Array} before @param {number} step */
function unfilter(kind, row, before, step) {
  if (kind === 1) for (let i = step; i < row.length; i++) row[i] += row[i - step]
  else if (kind === 2) for (let i = 0; i < row.length; i++) row[i] += before[i]
  else if (kind === 3) for (let i = 0; i < row.length; i++) row[i] += ((i < step ? 0 : row[i - step]) + before[i]) >> 1
  else if (kind === 4) for (let i = 0; i < row.length; i++) row[i] += paeth(i < step ? 0 : row[i - step], before[i], i < step ? 0 : before[i - step])
  else if (kind !== 0) throw new Error('bad PNG filter')
}

/** @param {number} a @param {number} b @param {number} c */
function paeth(a, b, c) {
  const pa = Math.abs(b - c)
  const pb = Math.abs(a - c)
  const pc = Math.abs(a + b - c - c)
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c
}

/**
 * A PNG's rows from the top: a function that writes the next one into the array given, as r, g, b, a of 8 bits.
 * Null for a kind not read here (interlaced, under 8 bits, a see-through colour), too large, or not whole.
 * @param {PngHead} head
 * @returns {Promise<((out: Uint8Array | Uint8ClampedArray) => void) | null>}
 */
export async function pngRows({ width, height, depth, color, interlaced, palette, alpha, data }) {
  const channels = CHANNELS[/** @type {number} */ (color)]
  if (!width || !height || !channels || interlaced || (depth !== 8 && depth !== 16)) return null
  if (color === 3 ? !palette : alpha) return null
  const bytes = depth / 8
  const step = channels * bytes
  const stride = width * step
  const size = (stride + 1) * height
  if (size > MAX_RAW) return null
  const raw = await inflated(Buffer.concat(data), { maxOutputLength: size + 1024 })
  if (raw.length < size) return null
  /** @type {Uint8Array} */
  let before = new Uint8Array(stride)
  let y = 0
  return out => {
    const start = y++ * (stride + 1)
    const row = raw.subarray(start + 1, start + 1 + stride)
    unfilter(raw[start], row, before, step)
    before = row
    for (let o = 0, i = 0; i < stride; i += step, o += 4) {
      let r = row[i]
      let g = r
      let b = r
      let a = 255
      if (color === 3) {
        a = alpha && r < alpha.length ? alpha[r] : 255
        const p = r * 3
        r = /** @type {Buffer} */ (palette)[p]
        g = /** @type {Buffer} */ (palette)[p + 1]
        b = /** @type {Buffer} */ (palette)[p + 2]
      } else if (channels > 2) {
        g = row[i + bytes]
        b = row[i + 2 * bytes]
        if (channels === 4) a = row[i + 3 * bytes]
      } else if (channels === 2) a = row[i + bytes]
      out[o] = r
      out[o + 1] = g
      out[o + 2] = b
      out[o + 3] = a
    }
  }
}

/**
 * A PNG from its pixels (r, g, b, a).
 * @param {ArrayLike<number>} rgba
 * @param {number} width
 * @param {number} height
 * @param {object} [options]
 * @param {boolean} [options.opaque] - nothing see-through in it: written without the alpha.
 * @param {Record<string, string>} [options.text] - tEXt chunks, { keyword: text }.
 * @param {number} [options.level]
 */
export async function writePng(rgba, width, height, { opaque = false, text = {}, level = 9 } = {}) {
  const breathe = breather()
  const step = opaque ? 3 : 4
  const stride = width * step
  const raw = Buffer.alloc((stride + 1) * height)
  let before = new Uint8Array(stride)
  for (let y = 0; y < height; y++) {
    const row = new Uint8Array(stride)
    for (let x = 0; x < width; x++) for (let c = 0; c < step; c++) row[x * step + c] = rgba[(y * width + x) * 4 + c]
    const start = y * (stride + 1)
    raw[start] = 4
    for (let i = 0; i < stride; i++) raw[start + 1 + i] = row[i] - paeth(i < step ? 0 : row[i - step], before[i], i < step ? 0 : before[i - step])
    before = row
    await breathe()
  }
  const head = Buffer.alloc(13)
  head.writeUInt32BE(width, 0)
  head.writeUInt32BE(height, 4)
  head[8] = 8
  head[9] = opaque ? 2 : 6
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', head),
    ...Object.entries(text).map(([key, value]) => pngChunk('tEXt', Buffer.from(`${key}\0${value}`, 'latin1'))),
    pngChunk('IDAT', await deflated(raw, { level })),
    pngChunk('IEND', Buffer.alloc(0)),
  ])
}

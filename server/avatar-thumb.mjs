// 左栏和发言人的小头像 (GET /api/cards/:id/avatar?thumb=1): a card's avatar.png is the whole card file, its lorebook and
// scripts inside (tens of MB for some), and the list drew it 38 pixels wide. This makes a small copy once, kept outside
// the card's folder (thumbs/, which neither a backup nor 多端同步 takes) and made again when the picture changes.
import { access, mkdir, readFile, rename, stat, writeFile } from 'node:fs/promises'
import { promisify } from 'node:util'
import { deflate, inflate } from 'node:zlib'
import path from 'node:path'
import { pictureOnly, pngChunk, readPngText } from './cards.mjs'

const inflated = promisify(inflate)
const deflated = promisify(deflate)

/** The shorter side of a small copy: the list's 38 px, on a phone with three pixels to one. */
const SIDE = 128
/** A picture larger than this (as bytes undone) is not worth the memory: sent as it is, less the card's text. */
const MAX_RAW = 96 * 1024 * 1024
/** How long the work may keep the server to itself before others get their turn. */
const SLICE_MS = 8
const CHANNELS = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }
const KEY = 'avatar-thumb'
/** On iOS, how long a request waits for the app's shell to make its copy (plans/65): about 25 ms a picture there. */
const SHELL_WAIT_MS = 1500
const SHELL_POLL_MS = 25

const breath = () => new Promise(resolve => setImmediate(resolve))
const pause = ms => new Promise(resolve => setTimeout(resolve, ms))

/** What tells one avatar file from the next: its time and size. */
export const avatarVersion = info => `${Math.round(info.mtimeMs).toString(36)}-${info.size.toString(36)}`

function headOf(png) {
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

/** Undo a row's filter in place (PNG 9.2); `before` is the row above, undone. */
function unfilter(kind, row, before, step) {
  if (kind === 1) for (let i = step; i < row.length; i++) row[i] += row[i - step]
  else if (kind === 2) for (let i = 0; i < row.length; i++) row[i] += before[i]
  else if (kind === 3) for (let i = 0; i < row.length; i++) row[i] += ((i < step ? 0 : row[i - step]) + before[i]) >> 1
  else if (kind === 4) for (let i = 0; i < row.length; i++) row[i] += paeth(i < step ? 0 : row[i - step], before[i], i < step ? 0 : before[i - step])
  else if (kind !== 0) throw new Error('bad PNG filter')
}

function paeth(a, b, c) {
  const pa = Math.abs(b - c)
  const pb = Math.abs(a - c)
  const pc = Math.abs(a + b - c - c)
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c
}

/**
 * A PNG made smaller, its shorter side `side` pixels, each the average of those it stands for; null when it is small
 * already or of a kind not read here (interlaced, under 8 bits, a see-through colour).
 */
export async function shrinkPng(png, { side = SIDE, mark = '' } = {}) {
  const { width, height, depth, color, interlaced, palette, alpha, data } = headOf(png)
  const channels = CHANNELS[color]
  if (!width || !height || !channels || interlaced || (depth !== 8 && depth !== 16) || Math.min(width, height) <= side) return null
  if (color === 3 ? !palette : alpha) return null
  const bytes = depth / 8
  const step = channels * bytes
  const stride = width * step
  const size = (stride + 1) * height
  if (size > MAX_RAW) return null
  const raw = await inflated(Buffer.concat(data), { maxOutputLength: size + 1024 })
  if (raw.length < size) return null

  const scale = side / Math.min(width, height)
  const w = Math.round(width * scale)
  const h = Math.round(height * scale)
  const place = Int32Array.from({ length: width }, (_, x) => Math.floor(x * w / width) * 5)
  const sums = new Float64Array(w * 5) // r, g, b (each times its alpha), alpha, how many
  const out = new Uint8Array(w * h * 4)
  let opaque = true
  const flush = row => {
    for (let x = 0; x < w; x++) {
      const s = x * 5
      const o = (row * w + x) * 4
      const a = sums[s + 3]
      if (a > 0) for (let c = 0; c < 3; c++) out[o + c] = Math.round(sums[s + c] / a)
      out[o + 3] = Math.round(a / sums[s + 4])
      if (out[o + 3] !== 255) opaque = false
    }
    sums.fill(0)
  }
  let before = new Uint8Array(stride)
  let target = 0
  let since = performance.now()
  for (let y = 0; y < height; y++) {
    const start = y * (stride + 1)
    const row = raw.subarray(start + 1, start + 1 + stride)
    unfilter(raw[start], row, before, step)
    before = row
    const to = Math.floor(y * h / height)
    if (to !== target) flush(target)
    target = to
    for (let x = 0, i = 0; x < width; x++, i += step) {
      let r = row[i]
      let g = r
      let b = r
      let a = 255
      if (color === 3) {
        a = alpha && r < alpha.length ? alpha[r] : 255
        const p = r * 3
        r = palette[p]
        g = palette[p + 1]
        b = palette[p + 2]
      } else if (channels > 2) {
        g = row[i + bytes]
        b = row[i + 2 * bytes]
        if (channels === 4) a = row[i + 3 * bytes]
      } else if (channels === 2) a = row[i + bytes]
      const s = place[x]
      sums[s] += r * a
      sums[s + 1] += g * a
      sums[s + 2] += b * a
      sums[s + 3] += a
      sums[s + 4]++
    }
    if (performance.now() - since > SLICE_MS) {
      await breath()
      since = performance.now()
    }
  }
  flush(target)
  return written(out, w, h, opaque, mark)
}

async function written(rgba, width, height, opaque, mark) {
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
  }
  const head = Buffer.alloc(13)
  head.writeUInt32BE(width, 0)
  head.writeUInt32BE(height, 4)
  head[8] = 8
  head[9] = opaque ? 2 : 6
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', head),
    ...(mark ? [pngChunk('tEXt', Buffer.from(`${KEY}\0${mark}`, 'latin1'))] : []),
    pngChunk('IDAT', await deflated(raw, { level: 9 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ])
}

/**
 * The small copies of the cards' avatars.
 * @param slow - the app's server runs without a compiler (iOS): no copies made here. Where the app's shell makes
 *   them instead (ios/CicaTavern/AvatarThumbs.swift, plans/65), it keeps a folder thumbs/want/: a file put there
 *   named for the card, with the version in it, asks for one; the shell writes thumbs/<id>.png marked with that
 *   version, then takes the file away. Without the shell, the picture as it is, less the card's text.
 * @param shellWaitMs - how long one request waits for the shell.
 */
export function createAvatarThumbs(store, { slow = typeof WebAssembly === 'undefined', shellWaitMs = SHELL_WAIT_MS } = {}) {
  const making = new Map()
  let last = Promise.resolve()
  // The shell: not waited for again in this run once it let a wait pass without making anything at all.
  let shellGone = false
  let shellCompletions = 0
  // Versions the shell gave up on (a picture it cannot read): not asked for again in this run.
  const refused = new Set()

  const markOf = png => {
    try {
      return readPngText(png)[KEY]
    } catch {
      return undefined // not whole
    }
  }

  /** The shell's copy of that version, or null when there is no shell, it gave up, or it took too long. */
  async function fromShell(id, version) {
    const initialCompletions = shellCompletions
    const file = store.avatarThumbPath(id)
    const want = path.join(path.dirname(file), 'want')
    if (shellGone || refused.has(`${id} ${version}`) || !(await access(want).then(() => true, () => false))) return null
    const asked = path.join(want, id)
    // Whole or not at all: the shell skips names that start with a dot.
    await writeFile(path.join(want, `.${id}.tmp`), version)
    await rename(path.join(want, `.${id}.tmp`), asked)
    const since = Date.now()
    while (Date.now() - since < shellWaitMs) {
      await pause(SHELL_POLL_MS)
      if (await access(asked).then(() => false, () => true)) {
        shellCompletions++
        shellGone = false
        const made = await readFile(file).catch(() => null)
        if (made && markOf(made) === version) return made
        refused.add(`${id} ${version}`)
        return null
      }
    }
    // Still working on others (a list asks for many at once): only this one is sent whole, the copy comes next time.
    // A delayed poll can wake well past the deadline even though a sibling
    // completed during this wait. Only silence for the entire request counts.
    if (shellCompletions === initialCompletions) shellGone = true
    return null
  }

  /** { png, final }: final is false when a small copy may come later (iOS), so it is not kept by the page for good. */
  async function make(id, version) {
    const file = store.avatarThumbPath(id)
    const kept = await readFile(file).catch(() => null)
    if (kept && markOf(kept) === version) return { png: kept, final: true }
    if (slow) {
      const made = await fromShell(id, version).catch(() => null)
      if (made) return { png: made, final: true }
      return { png: pictureOnly(await readFile(store.avatarPath(id))), final: false }
    }
    const picture = await readFile(store.avatarPath(id))
    const small = await shrinkPng(picture, { mark: version }).catch(() => null)
    if (!small) return { png: pictureOnly(picture), final: true }
    // Kept for next time; a full disk only means making it again.
    try {
      await mkdir(path.dirname(file), { recursive: true })
      await writeFile(`${file}.tmp`, small)
      await rename(`${file}.tmp`, file)
    } catch {}
    return { png: small, final: true }
  }

  return {
    /** The avatar's version, null for a card without one. */
    version: id => stat(store.avatarPath(id)).then(avatarVersion, () => null),
    /**
     * The small copy of that version, as make gives it. Made here, one at a time: a list of cards asks for them all
     * together. Asked of the shell (slow), all at once: it takes them one by one itself.
     */
    get(id, version) {
      const key = `${id} ${version}`
      if (!making.has(key)) {
        const job = (slow ? make(id, version) : last.then(() => make(id, version))).finally(() => making.delete(key))
        if (!slow) last = job.catch(() => {})
        making.set(key, job)
      }
      return making.get(key)
    },
  }
}

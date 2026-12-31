// @ts-check
// 左栏和发言人的小头像 (GET /api/cards/:id/avatar?thumb=1): a card's avatar.png is the whole card file, its lorebook and
// scripts inside (tens of MB for some), and the list drew it 38 pixels wide. This makes a small copy once, kept outside
// the card's folder (thumbs/, which neither a backup nor 多端同步 takes) and made again when the picture changes.
import { access, mkdir, readFile, rename, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { pictureOnly, readPngText } from './cards.mjs'
import { breather, pngHead, pngRows, writePng } from './png-pixels.mjs'

/** The shorter side of a small copy: the list's 38 px, on a phone with three pixels to one. */
const SIDE = 128
const KEY = 'avatar-thumb'
/** On iOS, how long a request waits for the app's shell to make its copy (plans/65): about 25 ms a picture there. */
const SHELL_WAIT_MS = 1500
const SHELL_POLL_MS = 25

const pause = ms => new Promise(resolve => setTimeout(resolve, ms))

/** What tells one avatar file from the next: its time and size. */
export const avatarVersion = info => `${Math.round(info.mtimeMs).toString(36)}-${info.size.toString(36)}`

/**
 * A PNG made smaller, its shorter side `side` pixels, each the average of those it stands for; null when it is small
 * already or of a kind not read here (interlaced, under 8 bits, a see-through colour).
 */
export async function shrinkPng(png, { side = SIDE, mark = '' } = {}) {
  const head = pngHead(png)
  const { width, height } = head
  if (!width || !height || Math.min(width, height) <= side) return null
  const next = await pngRows(head)
  if (!next) return null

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
  const row = new Uint8Array(width * 4)
  let target = 0
  const breathe = breather()
  for (let y = 0; y < height; y++) {
    next(row)
    const to = Math.floor(y * h / height)
    if (to !== target) flush(target)
    target = to
    for (let x = 0, i = 0; x < width; x++, i += 4) {
      const a = row[i + 3]
      const s = place[x]
      sums[s] += row[i] * a
      sums[s + 1] += row[i + 1] * a
      sums[s + 2] += row[i + 2] * a
      sums[s + 3] += a
      sums[s + 4]++
    }
    await breathe()
  }
  flush(target)
  return writePng(out, w, h, { opaque, text: mark ? { [KEY]: mark } : {} })
}

/**
 * The small copies of the cards' avatars.
 * @param slow - the app's server runs without a compiler (iOS): no copies made here. Where the app's shell makes
 *   them instead (ios/CicaTavern/AvatarThumbs.swift, plans/65), it keeps a folder thumbs/want/: a file put there
 *   named for the card, with the version in it, asks for one; the shell writes thumbs/<id>.png marked with that
 *   version, then takes the file away. Without the shell, the picture as it is, less the card's text.
 * @param shellWaitMs - how long one request waits for the shell.
 */
export function createAvatarThumbs(store, { slow = typeof globalThis.WebAssembly === 'undefined', shellWaitMs = SHELL_WAIT_MS } = {}) {
  const making = new Map()
  /** @type {Promise<unknown>} */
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

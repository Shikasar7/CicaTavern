// 增量更新 (the user, 2026-12-19): a 文件包 or a mod's new version put together from the one kept here and only the parts
// of it that are not. Both are zips whose pictures are stored as they are, and a zip ends with a directory of what it
// holds (each file's CRC-32, sizes and place): the new one's directory is fetched first (a Range), what the old one has
// too is copied from it, the rest fetched by Ranges, all written in order. What comes out is the very file the listing
// names, byte for byte: its SHA-256 is checked as a whole download's is. Whatever does not fit (a server without
// Ranges, a zip made another way, an old file gone bad) is no error here: the caller downloads the file whole.
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { createReadStream, createWriteStream } from 'node:fs'
import { open, rename, rm } from 'node:fs/promises'
import { finished } from 'node:stream/promises'

const LOCAL = 0x04034b50
const CENTRAL = 0x02014b50
const END = 0x06054b50
const MAX32 = 0xffffffff
/** A file smaller than this is fetched whole: nothing to gain. */
export const DELTA_MIN = 1024 * 1024
/** Fetched by parts only when that is at most this share of the file. */
const WORTH = 0.8
/** The first look at a file's end: a directory of about 1500 files. */
const TAIL = 128 * 1024
/** Two parts to fetch this near each other are fetched as one; further ones too while there are more than MAX_RANGES. */
const NEAR = 32 * 1024
const MAX_RANGES = 48
const MAX_DIRECTORY = 32 * 1024 * 1024

/** Why the parts could not be used; the caller goes on with the whole file. */
const unfit = why => Object.assign(new Error(why), { code: 'delta' })

/**
 * The directory of a zip of `size` bytes, read by `readAt(from, to)`: { entries, start, tail: { at, bytes } } — `tail` is
 * all that was read of its end. Zip64 is none of ours (500 MB at most): unfit.
 */
export async function directoryOf(readAt, size) {
  let at = Math.max(0, size - TAIL)
  let bytes = await readAt(at, size)
  if (bytes.length !== size - at) throw unfit('short')
  let end = bytes.length - 22
  while (end >= 0 && bytes.readUInt32LE(end) !== END) end--
  if (end < 0) throw unfit('not a zip')
  const count = bytes.readUInt16LE(end + 10)
  const length = bytes.readUInt32LE(end + 12)
  const start = bytes.readUInt32LE(end + 16)
  if (count === 0xffff || length === MAX32 || start === MAX32 || length > MAX_DIRECTORY || start + length > at + end) throw unfit('zip64 or broken')
  if (start < at) {
    const head = await readAt(start, at)
    if (head.length !== at - start) throw unfit('short')
    bytes = Buffer.concat([head, bytes])
    at = start
  }
  const entries = []
  let p = start - at
  for (let i = 0; i < count; i++) {
    if (p + 46 > bytes.length || bytes.readUInt32LE(p) !== CENTRAL) throw unfit('broken directory')
    const nameLength = bytes.readUInt16LE(p + 28)
    const entry = {
      need: bytes.readUInt16LE(p + 6), flags: bytes.readUInt16LE(p + 8), method: bytes.readUInt16LE(p + 10), time: bytes.readUInt16LE(p + 12), date: bytes.readUInt16LE(p + 14),
      crc: bytes.readUInt32LE(p + 16), compressed: bytes.readUInt32LE(p + 20), size: bytes.readUInt32LE(p + 24), offset: bytes.readUInt32LE(p + 42),
      name: bytes.subarray(p + 46, p + 46 + nameLength),
    }
    if ([entry.compressed, entry.size, entry.offset].includes(MAX32) || entry.offset + 30 + nameLength + entry.compressed > start) throw unfit('zip64 or broken')
    entries.push(entry)
    p += 46 + nameLength + bytes.readUInt16LE(p + 30) + bytes.readUInt16LE(p + 32)
  }
  // In the order they lie; each has the room up to the next one.
  entries.sort((a, b) => a.offset - b.offset)
  entries.forEach((entry, i) => { entry.until = i + 1 < entries.length ? entries[i + 1].offset : start })
  return { entries, start, tail: { at, bytes } }
}

/** A file's local header as a plain zip writer makes it from what the directory says. */
export function localHeader(entry) {
  const head = Buffer.alloc(30)
  head.writeUInt32LE(LOCAL, 0)
  head.writeUInt16LE(entry.need, 4)
  head.writeUInt16LE(entry.flags, 6)
  head.writeUInt16LE(entry.method, 8)
  head.writeUInt16LE(entry.time, 10)
  head.writeUInt16LE(entry.date, 12)
  head.writeUInt32LE(entry.crc, 14)
  head.writeUInt32LE(entry.compressed, 18)
  head.writeUInt32LE(entry.size, 22)
  head.writeUInt16LE(entry.name.length, 26)
  return Buffer.concat([head, entry.name])
}

const likeness = entry => `${entry.crc}:${entry.size}:${entry.compressed}:${entry.method}`

/**
 * How the new file is put together: [{ from, to, entry?, old? }] end to end, up to its tail (`old`: copied from that
 * entry of the old file after `entry`'s own header; none: fetched), and how much is fetched. Few parts rather than
 * many: what lies between two near ones is fetched along with them.
 */
export function planOf(fresh, old) {
  const have = new Map(old.entries.filter(entry => !(entry.flags & 9)).map(entry => [likeness(entry), entry]))
  const stop = fresh.tail.at
  const pieces = []
  let at = 0
  for (const entry of fresh.entries) {
    if (entry.offset >= stop) break
    if (entry.offset > at) pieces.push({ from: at, to: entry.offset })
    const plain = !(entry.flags & 9) && entry.until - entry.offset === 30 + entry.name.length + entry.compressed
    const match = plain && entry.compressed > 0 && entry.until <= stop ? have.get(likeness(entry)) : null
    pieces.push({ from: entry.offset, to: Math.min(entry.until, stop), ...(match ? { entry, old: match } : {}) })
    at = Math.min(entry.until, stop)
  }
  if (at < stop) pieces.push({ from: at, to: stop })
  for (let near = NEAR; ; near *= 2) {
    const plan = []
    for (const piece of pieces) {
      const last = plan.at(-1)
      if (!piece.old && last && !last.old) last.to = piece.to
      else if (!piece.old && last && plan.at(-2) && !plan.at(-2).old && last.from === plan.at(-2).to && last.run <= near) {
        // A short run of what is here between two parts that are not: fetched with them.
        plan.pop()
        plan.at(-1).to = piece.to
      } else if (piece.old && last?.old) {
        last.parts.push(piece)
        last.to = piece.to
        last.run = last.to - last.from
      } else plan.push(piece.old ? { from: piece.from, to: piece.to, run: piece.to - piece.from, old: true, parts: [piece] } : { from: piece.from, to: piece.to })
    }
    const ranges = plan.filter(piece => !piece.old)
    if (ranges.length <= MAX_RANGES) return { plan, need: ranges.reduce((sum, piece) => sum + piece.to - piece.from, 0) }
  }
}

/**
 * The file of `size` bytes and SHA-256 `sha` into `dest`, from `base` (the old one, on disk) and what `fetchRange(from,
 * to)` gives (an async iterable of buffers, exactly that many bytes; it does its own tries). → true when it is in place;
 * false when it has to be fetched whole (nothing of it left behind). Throws only what `stopped` says (取消, too late).
 * @param onPlan - (bytes to fetch in all), once known; onProgress - (bytes fetched so far).
 */
export async function deltaTo(base, dest, { sha, size, fetchRange, stopped = () => null, onPlan = () => {}, onProgress = () => {} }) {
  if (!(size >= DELTA_MIN)) return false
  const part = `${dest}.delta.part`
  let handle = null
  let out = null
  try {
    let got = 0
    const fetched = async function* (from, to) {
      for await (const chunk of fetchRange(from, to)) {
        got += chunk.length
        onProgress(got)
        yield chunk
      }
    }
    const remote = async (from, to) => {
      const chunks = []
      for await (const chunk of fetched(from, to)) chunks.push(chunk)
      return Buffer.concat(chunks)
    }
    handle = await open(base, 'r')
    const baseSize = (await handle.stat()).size
    const readAt = async (from, to) => {
      const buffer = Buffer.alloc(to - from)
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, from)
      return buffer.subarray(0, bytesRead)
    }
    const old = await directoryOf(readAt, baseSize)
    const fresh = await directoryOf(remote, size)
    const { plan, need } = planOf(fresh, old)
    if (need + got > size * WORTH) return false
    // The headers made here are the ones it has: seen on those that came with its end, before anything is copied.
    for (const entry of fresh.entries) {
      const from = entry.offset - fresh.tail.at
      if (from < 0 || entry.flags & 9 || entry.until - entry.offset !== 30 + entry.name.length + entry.compressed) continue
      const head = localHeader(entry)
      if (!head.equals(fresh.tail.bytes.subarray(from, from + head.length))) return false
    }
    onPlan(need + got)
    const hash = createHash('sha256')
    out = createWriteStream(part, { flags: 'w' })
    let failed = null
    out.on('error', error => { failed = error })
    let written = 0
    const put = async chunk => {
      if (failed) throw failed
      if (stopped()) throw stopped()
      hash.update(chunk)
      written += chunk.length
      if (!out.write(chunk)) await new Promise(resolve => {
        const go = () => {
          out.off('drain', go)
          out.off('close', go)
          resolve()
        }
        out.on('drain', go)
        out.on('close', go)
      })
    }
    for (const piece of plan) {
      if (!piece.old) for await (const chunk of fetched(piece.from, piece.to)) await put(chunk)
      else for (const { entry, old: source } of piece.parts) {
        await put(localHeader(entry))
        const head = await readAt(source.offset, source.offset + 30)
        if (head.length < 30 || head.readUInt32LE(0) !== LOCAL) throw unfit('broken old file')
        const start = source.offset + 30 + head.readUInt16LE(26) + head.readUInt16LE(28)
        if (start + source.compressed > source.until) throw unfit('broken old file')
        for await (const chunk of createReadStream(base, { start, end: start + source.compressed - 1, highWaterMark: 1024 * 1024 })) await put(chunk)
      }
      if (written !== piece.to) throw unfit('lengths')
    }
    await put(fresh.tail.bytes)
    out.end()
    await finished(out)
    if (written !== size || hash.digest('hex') !== sha) return false
    await rename(part, dest)
    return true
  } catch {
    if (stopped()) throw stopped()
    return false
  } finally {
    await handle?.close().catch(() => {})
    if (out && !out.closed) {
      out.destroy()
      await once(out, 'close').catch(() => {})
    }
    // Windows may still hold a file just closed (a virus scan): tried a few times (node's own retries are for folders only).
    for (let tries = 0; tries < 10; tries++) {
      if (await rm(part, { force: true }).then(() => true, () => false)) break
      await new Promise(resolve => setTimeout(resolve, 100))
    }
  }
}

// @ts-check
// 工坊: a 文件包 or a mod read where it is. One the workshop downloaded stays on disk (a DiskFile, up to 500 MB from
// the official sources): it is never read whole into memory, only the entries asked for, and its files' fingerprints
// are taken as streams (backup-zip.mjs openZipFile). One in memory (the author's own, a submission, a test) is read as
// before. Both give the same { entries, read, sha256, close }.
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { inflateRawSync } from 'node:zlib'
import { openZipFile } from '../backup-zip.mjs'
import { zipData, zipEntries } from '../../web/shared/zip.js'
import { msg } from '../i18n.mjs'

/** Why a zip could not be read, in words: a file name this device cannot decode is said as such (web/shared/zip.js nameOf). */
export const zipProblem = (error, otherwise) => (error?.code === 'ZIP_NAME_ENCODING' ? msg`这个文件里的文件名不是 UTF-8 编码，这台设备读不了：请作者用 UTF-8 文件名重新打包` : otherwise)

/** A file the workshop keeps on disk, passed where its bytes were. */
export const diskFile = (path, size) => Object.freeze({ diskPath: path, size })
export const isDiskFile = value => Boolean(value && typeof value === 'object' && !ArrayBuffer.isView(value) && typeof value.diskPath === 'string')

/** A file's SHA-256 (hex), read as a stream. */
export async function hashFile(file) {
  const digest = createHash('sha256')
  for await (const chunk of createReadStream(file, { highWaterMark: 1024 * 1024 })) digest.update(chunk)
  return digest.digest('hex')
}

/**
 * A zip from a DiskFile or from bytes → { entries: [{ name, size, compressed, method, encrypted }], read(entry, max) →
 * Buffer (throws past `max` or when it cannot be read), sha256(entry) → hex of what it holds (a wrong size throws),
 * close() }. Throws when it is no zip.
 */
export async function zipSource(input, { strict = true } = {}) {
  if (isDiskFile(input)) {
    // A 文件包's names must match its files.json: one this device cannot decode is refused (strict), not guessed at.
    // A zip of the player's own (strict false) is read with such names garbled.
    const zip = await openZipFile(input.diskPath, { strictNames: strict })
    return {
      entries: zip.entries,
      read: (entry, max = Infinity) => zip.read(entry, max),
      sha256: entry => zip.hash(entry),
      close: () => zip.close(),
    }
  }
  const bytes = Buffer.isBuffer(input) ? input : Buffer.from(input)
  const entries = zipEntries(bytes, { strict })
  const read = async (entry, max = Infinity) => {
    if (entry.encrypted) throw new Error(`${entry.name}: encrypted`)
    if (entry.size > max) throw new Error(`${entry.name}: too large`)
    const data = Buffer.from(await zipData(bytes, entry, raw => inflateRawSync(raw, { maxOutputLength: Math.max(1, Math.min(max, entry.size)) })))
    if (data.length !== entry.size) throw new Error(`${entry.name}: size`)
    return data
  }
  return {
    entries,
    read,
    sha256: async entry => createHash('sha256').update(await read(entry)).digest('hex'),
    close: async () => {},
  }
}

// @ts-check
// 附带文件 (web/shared/card-files.js says what they are): cards/<id>/files.json is { files: { name: { file, size } } }; the
// files are cards/<id>/files/<print>.<ext>, named by what is in them. In the card's folder, as its pictures are: a
// backup, a sync, the bin and 使用空间 take them along by that alone.
// They come with a card pack, the whole set at once, in the place of the older one (card-pack.mjs), or one by one from the
// card's 卡的文件 window (put, rename, remove); a newer version of the card that brings none goes on with the older one's
// (http.mjs).
// Always so: files.json names only files that are there whole. New files are written first, then the list, and what the
// list no longer names goes last: stopped in between (the power gone), a few are left over that the next set sweeps out.
import { createHash, randomBytes } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import { copyFile, mkdir, readdir, rename, rm, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { pipeline } from 'node:stream/promises'
import { msg } from './i18n.mjs'
import { httpError, readJsonFile, writeJson } from './store.mjs'
import { FILE_EXT, KEPT_FILE, MAX_CARD_FILES, MAX_FILE_BYTES, MAX_FILES_BYTES, cleanFileIndex, cleanFileName } from '../web/shared/card-files.js'

/** @typedef {ReturnType<typeof import('./store.mjs').createStore>} Store */

// What a browser may be told a file is. Anything else, and what it would open as a page with scripts of its own (html,
// svg, xml), goes as plain bytes: a card's file is read by the card's own frame, never run at the app's address.
/** @type {Record<string, string>} */
const TYPES = {
  glb: 'model/gltf-binary', vrm: 'model/gltf-binary', gltf: 'model/gltf+json', json: 'application/json', txt: 'text/plain; charset=utf-8', csv: 'text/csv; charset=utf-8',
  mp3: 'audio/mpeg', ogg: 'audio/ogg', opus: 'audio/ogg', wav: 'audio/wav', m4a: 'audio/mp4', flac: 'audio/flac', mp4: 'video/mp4', webm: 'video/webm',
  woff2: 'font/woff2', woff: 'font/woff', ttf: 'font/ttf', otf: 'font/otf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', avif: 'image/avif',
  ktx2: 'image/ktx2', wasm: 'application/wasm',
}
const typeOf = (/** @type {string} */ file) => TYPES[file.slice(file.lastIndexOf('.') + 1)] ?? 'application/octet-stream'
// What a file is called on disk, by what is in it.
const keptAs = (/** @type {string} */ sha256, /** @type {string} */ ext) => `${sha256.slice(0, 40)}.${ext === 'tmp' || ext === 'bak' ? 'bin' : ext}`

/** @param {Store} store */
export function createCardFiles(store) {
  const at = (/** @type {string} */ cardId, /** @type {string[]} */ ...parts) => path.join(store.dirs.cards, cardId, ...parts)
  /** @type {Map<string, Promise<unknown>>} */
  const locks = new Map()
  /** One change to a card's files after another. @template T @param {string} cardId @param {() => Promise<T>} fn @returns {Promise<T>} */
  const alone = (cardId, fn) => {
    const run = (locks.get(cardId) ?? Promise.resolve()).then(fn)
    locks.set(cardId, run.catch(() => {}))
    return run
  }
  const read = async (/** @type {string} */ cardId) => cleanFileIndex((await readJsonFile(at(cardId, 'files.json'), null).catch(() => null))?.files)
  /** The list as it is from now on, and what it does not name gone. @param {string} cardId @param {Record<string, { file: string, size: number }>} files */
  async function save(cardId, files) {
    await writeJson(at(cardId, 'files.json'), { files })
    const keep = new Set(Object.values(files).map(one => one.file))
    for (const name of await readdir(at(cardId, 'files')).catch(() => [])) if (!keep.has(name)) await rm(at(cardId, 'files', name), { force: true })
  }

  /** A card's files, for its frames and a pack: [{ name, file, size, type }]. @param {string} cardId */
  async function list(cardId) {
    return Object.entries(await read(cardId)).map(([name, { file, size }]) => ({ name, file, size, type: typeOf(file) }))
  }

  /**
   * A whole set in place of the one the card has → how many. One that does not come is an error, and the older set stays.
   * @param {string} cardId
   * @param {{ name: string, ext: string, read: () => Promise<Buffer> }[]} entries - checked by the pack's reader.
   */
  function replace(cardId, entries) {
    return alone(cardId, async () => {
      /** @type {Record<string, { file: string, size: number }>} */
      const files = {}
      await mkdir(at(cardId, 'files'), { recursive: true })
      // One at a time: a card's models together may be a quarter of a gigabyte.
      for (const entry of entries) {
        const data = await entry.read()
        const file = keptAs(createHash('sha256').update(data).digest('hex'), entry.ext)
        if ((await stat(at(cardId, 'files', file)).catch(() => null))?.size !== data.length) {
          const part = at(cardId, 'files', `${randomBytes(6).toString('hex')}.tmp`)
          await writeFile(part, data)
          await rename(part, at(cardId, 'files', file))
        }
        files[entry.name] = { file, size: data.length }
      }
      await save(cardId, files)
      return Object.keys(files).length
    })
  }

  /**
   * One file put in under `name`, in the place of one of that name → the list. Written as it comes, never whole in memory.
   * `length`, as the request says it: one too big is turned down before it is read, for its answer to reach the page (one
   * that is given up half way takes the connection with it).
   * @param {string} cardId @param {string} name @param {string} ext @param {AsyncIterable<Buffer>} source @param {number} [length]
   */
  function put(cardId, name, ext, source, length = 0) {
    if (!name || cleanFileName(name) !== name) throw httpError(400, msg`附带文件的名字不能用：${name.slice(0, 80)}`)
    if (!FILE_EXT.test(ext)) throw httpError(400, msg`文件要有后缀名，比如 .glb、.mp3`)
    return alone(cardId, async () => {
      await store.getCard(cardId)
      const files = await read(cardId)
      if (!Object.hasOwn(files, name) && Object.keys(files).length >= MAX_CARD_FILES) throw httpError(400, msg`附带文件太多：最多 ${MAX_CARD_FILES} 个`)
      const others = Object.entries(files).reduce((sum, [key, one]) => (key === name ? sum : sum + one.size), 0)
      const fits = (/** @type {number} */ size) => {
        if (size > MAX_FILE_BYTES) throw httpError(413, msg`附带文件「${name}」太大：每个最多 ${MAX_FILE_BYTES / 1048576} MB`)
        if (others + size > MAX_FILES_BYTES) throw httpError(413, msg`附带文件合计太大：一张卡最多 ${MAX_FILES_BYTES / 1048576} MB`)
      }
      fits(length)
      await mkdir(at(cardId, 'files'), { recursive: true })
      const part = at(cardId, 'files', `${randomBytes(6).toString('hex')}.tmp`)
      const hash = createHash('sha256')
      let size = 0
      try {
        await pipeline(source, async function* (/** @type {AsyncIterable<Buffer>} */ chunks) {
          for await (const chunk of chunks) {
            size += chunk.length
            fits(size)
            hash.update(chunk)
            yield chunk
          }
        }, createWriteStream(part))
        if (!size) throw httpError(400, msg`这个文件是空的`)
        files[name] = { file: keptAs(hash.digest('hex'), ext), size }
        await rename(part, at(cardId, 'files', files[name].file))
      } finally {
        await rm(part, { force: true })
      }
      await save(cardId, files)
      return list(cardId)
    })
  }

  /** One file called something else → the list, each where it was. @param {string} cardId @param {string} from @param {string} to */
  function renameOne(cardId, from, to) {
    if (!to || cleanFileName(to) !== to) throw httpError(400, msg`附带文件的名字不能用：${String(to).slice(0, 80)}`)
    return alone(cardId, async () => {
      const files = await read(cardId)
      if (!Object.hasOwn(files, from)) throw httpError(404, msg`这台设备上没有这个附带文件`)
      if (to !== from && Object.hasOwn(files, to)) throw httpError(409, msg`已经有一个叫「${to}」的了`)
      await save(cardId, Object.fromEntries(Object.entries(files).map(([name, one]) => [name === from ? to : name, one])))
      return list(cardId)
    })
  }

  /** One file taken away → the list. @param {string} cardId @param {string} name */
  function remove(cardId, name) {
    return alone(cardId, async () => {
      const { [name]: gone, ...files } = await read(cardId)
      if (gone) await save(cardId, files)
      return list(cardId)
    })
  }

  /** One file to send (http.mjs sendPiece), or null. @param {string} cardId @param {string} file */
  async function find(cardId, file) {
    if (!KEPT_FILE.test(file)) return null
    const info = await stat(at(cardId, 'files', file)).catch(() => null)
    return info?.isFile() ? { file: at(cardId, 'files', file), size: info.size, type: typeOf(file) } : null
  }

  /** A newer version of a card goes on with the older one's files (until a pack of its own brings a set). @param {string} fromId @param {string} toId */
  async function inherit(fromId, toId) {
    const files = await read(fromId)
    if (!Object.keys(files).length) return
    await mkdir(at(toId, 'files'), { recursive: true })
    for (const { file } of Object.values(files)) await copyFile(at(fromId, 'files', file), at(toId, 'files', file)).catch(() => {})
    await writeJson(at(toId, 'files.json'), { files })
  }

  return { list, replace, put, rename: renameOne, remove, find, inherit }
}

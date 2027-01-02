// @ts-check
// 界面图 (plans/31): a card's pictures by name for its own interface (an item's icon in its 市集, a banner of its
// 本命剑). cards/<id>/images.json is { images: { name: file } }; the pictures are cards/<id>/images/img-<12 hex>.<ext>,
// never renamed (a new picture is a new file), so they are served cached for good like the skills' pictures.
// They arrive with a card pack (card-pack.mjs, the whole set at once: a newer pack's set takes the place of the
// older one), go with an export, go to a newer version of the card (http.mjs, as scenes.inherit), and reach the card's
// frames by name (shared/frame-assets.js). Names and limits: shared/card-images.js.
import { randomBytes } from 'node:crypto'
import { copyFile, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { imageKind } from './appearance.mjs'
import { httpError, readJsonFile, writeJson } from './store.mjs'
import { msg } from './i18n.mjs'
import { IMAGE_FILE, MAX_CARD_IMAGES, MAX_IMAGE_BYTES, cleanImageIndex, cleanImageName } from '../web/shared/card-images.js'

/** @typedef {ReturnType<typeof import('./store.mjs').createStore>} Store */
/** A picture brought in: its bytes, or how to read them when it is their turn. @typedef {{ name?: unknown, data?: unknown, read?: () => Promise<Buffer | null> }} NewImage */

/** @type {Record<string, string>} */
const TYPES = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' }

/** images.json read as it is in the folder, without the card: { name: file }. @param {{ cards: string }} dirs @param {string} cardId @returns {Promise<Record<string, string>>} */
export async function readCardImages(dirs, cardId) {
  const value = await readJsonFile(path.join(dirs.cards, cardId, 'images.json'), null).catch(() => null)
  return /** @type {Record<string, string>} */ (cleanImageIndex(value?.images))
}

/** @param {Store} store */
export function createCardImages(store) {
  const listFile = (/** @type {string} */ cardId) => path.join(store.dirs.cards, cardId, 'images.json')
  const dir = (/** @type {string} */ cardId) => path.join(store.dirs.cards, cardId, 'images')
  /** @type {Map<string, Promise<unknown>>} */
  const locks = new Map()
  /** One change to a card's pictures after another. @template T @param {string} cardId @param {() => Promise<T>} fn @returns {Promise<T>} */
  const alone = (cardId, fn) => {
    const run = (locks.get(cardId) ?? Promise.resolve()).then(fn)
    locks.set(cardId, run.catch(() => {}))
    return run
  }

  /** { name: file } of a card's pictures. @param {string} cardId */
  async function list(cardId) {
    await store.getCard(cardId)
    return readCardImages(store.dirs, cardId)
  }

  /**
   * A whole set in place of the one the card has: [{ name, data }] → how many were kept. A picture that is no PNG,
   * JPG or WebP, too big, or nameless is passed over; of two with one name, the first; past MAX_CARD_IMAGES, none.
   * The older set's files go.
   * @param {string} cardId
   * @param {NewImage[]} entries
   */
  function replace(cardId, entries) {
    return alone(cardId, async () => {
      /** @type {Record<string, string>} */
      const images = {}
      let count = 0
      await mkdir(dir(cardId), { recursive: true })
      for (const entry of Array.isArray(entries) ? entries : []) {
        if (count >= MAX_CARD_IMAGES) break
        const name = cleanImageName(entry?.name)
        if (!name || Object.hasOwn(images, name)) continue
        // { data } or { read }: a card pack's, read only now, one at a time.
        const data = typeof entry?.read === 'function' ? await entry.read() : entry?.data
        if (!Buffer.isBuffer(data) || data.length > MAX_IMAGE_BYTES) continue
        const kind = imageKind(data)
        if (!TYPES[kind]) continue
        const file = `img-${randomBytes(6).toString('hex')}.${kind}`
        await writeFile(path.join(dir(cardId), file), data)
        images[name] = file
        count++
      }
      await writeJson(listFile(cardId), { images })
      // What the older set had, and anything else in the folder, is not kept.
      const keep = new Set(Object.values(images))
      for (const name of await readdir(dir(cardId)).catch(() => [])) if (!keep.has(name)) await rm(path.join(dir(cardId), name), { force: true })
      return count
    })
  }

  /**
   * One picture put in under `name` (PUT /api/cards/:id/images): { name, image: data URL } → the index. A picture
   * already of that name is replaced (its old file goes); a new name past MAX_CARD_IMAGES is refused.
   * @param {string} cardId
   * @param {unknown} name
   * @param {unknown} image
   */
  function put(cardId, name, image) {
    const clean = cleanImageName(name)
    if (!clean) throw httpError(400, msg`界面图要有名字`)
    const match = /^data:image\/(?:png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(String(image ?? ''))
    // null: no kind either, refused below.
    const data = /** @type {Buffer} */ (match ? Buffer.from(match[1], 'base64') : null)
    const kind = data ? imageKind(data) : ''
    if (!TYPES[kind]) throw httpError(400, msg`界面图要是 PNG、JPG 或 WebP`)
    if (data.length > MAX_IMAGE_BYTES) throw httpError(400, msg`图片太大了（12 MB 以内）`)
    return alone(cardId, async () => {
      await store.getCard(cardId)
      const images = await readCardImages(store.dirs, cardId)
      if (!Object.hasOwn(images, clean) && Object.keys(images).length >= MAX_CARD_IMAGES) throw httpError(400, msg`一张卡最多 ${MAX_CARD_IMAGES} 张界面图`)
      await mkdir(dir(cardId), { recursive: true })
      const file = `img-${randomBytes(6).toString('hex')}.${kind}`
      await writeFile(path.join(dir(cardId), file), data)
      const old = images[clean]
      images[clean] = file
      await writeJson(listFile(cardId), { images })
      if (old) await rm(path.join(dir(cardId), old), { force: true })
      return { images }
    })
  }

  /** One picture taken away by name (DELETE /api/cards/:id/images/:name) → the index. @param {string} cardId @param {unknown} name */
  function remove(cardId, name) {
    const clean = cleanImageName(name)
    return alone(cardId, async () => {
      await store.getCard(cardId)
      const images = await readCardImages(store.dirs, cardId)
      const old = images[clean]
      if (!old) throw httpError(404, msg`没有这张界面图`)
      delete images[clean]
      await writeJson(listFile(cardId), { images })
      await rm(path.join(dir(cardId), old), { force: true })
      return { images }
    })
  }

  /** One picture called something else → the index, each where it was. @param {string} cardId @param {unknown} from @param {unknown} to */
  function rename(cardId, from, to) {
    const [was, clean] = [cleanImageName(from), cleanImageName(to)]
    if (!clean) throw httpError(400, msg`界面图要有名字`)
    return alone(cardId, async () => {
      const images = await readCardImages(store.dirs, cardId)
      if (!images[was]) throw httpError(404, msg`没有这张界面图`)
      if (clean !== was && Object.hasOwn(images, clean)) throw httpError(409, msg`已经有一个叫「${clean}」的了`)
      const next = Object.fromEntries(Object.entries(images).map(([name, file]) => [name === was ? clean : name, file]))
      await writeJson(listFile(cardId), { images: next })
      return { images: next }
    })
  }

  /** One picture's bytes and type, or null. @param {string} cardId @param {string} file */
  async function readPicture(cardId, file) {
    if (!IMAGE_FILE.test(file)) return null
    try {
      return { data: await readFile(path.join(dir(cardId), file)), type: TYPES[/** @type {string} */ (file.split('.').pop())] }
    } catch {
      return null
    }
  }

  /** A newer version of a card takes the older one's pictures (until a pack of its own brings a set). @param {string} fromId @param {string} toId */
  async function inherit(fromId, toId) {
    const images = await readCardImages(store.dirs, fromId)
    if (!Object.keys(images).length) return
    await mkdir(dir(toId), { recursive: true })
    for (const file of Object.values(images)) await copyFile(path.join(dir(fromId), file), path.join(dir(toId), file)).catch(() => {})
    await writeJson(listFile(toId), { images })
  }

  return { list, replace, put, rename, remove, readPicture, inherit, dir }
}

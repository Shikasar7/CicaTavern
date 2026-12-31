// @ts-check
// 表情包 (plans/27): each cast member's own stickers, kept with the card. cards/<id>/stickers.json holds
// { packs: { 名册 id: { style, extra, items: [{ id, mood, file, … }] } } } (web/shared/stickers.js cleanPack), the pictures
// in cards/<id>/stickers/. Keyed by the 名册's ids, so a rename keeps them; a pack whose owner left the 名册 is kept
// and listed as such until it is deleted. Uploaded here; drawn by plans/27's fourth step.
import { randomBytes } from 'node:crypto'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { ITEMS_MAX, MOODS, MOOD_MAX, cleanPack, sendable } from '../web/shared/stickers.js'
import { imageKind } from './appearance.mjs'
import { httpError, readJsonFile, writeJson } from './store.mjs'
import { msg } from './i18n.mjs'

/** @typedef {ReturnType<typeof import('./store.mjs').createStore>} Store */
/** @typedef {Pick<ReturnType<typeof import('./media.mjs').createMedia>, 'drawSticker'>} Media */
/** @typedef {Pick<ReturnType<typeof import('./scenes.mjs').createScenes>, 'sprites' | 'readSprite'>} Scenes */

const MAX_BYTES = 8 * 1024 * 1024
const FILE = /^[\w-]{1,64}\.(png|jpg|webp|gif)$/
const ID = /^[\w-]{1,40}$/
// NovelAI: at least this long between two pictures (one at a time per account, and gently).
const NAI_GAP_MS = 30 * 1000
const TYPES = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif' }

const listFile = (dirs, cardId) => path.join(dirs.cards, cardId, 'stickers.json')
const folder = (dirs, cardId) => path.join(dirs.cards, cardId, 'stickers')
const kindOf = buffer => imageKind(buffer) || (buffer.subarray(0, 4).toString('latin1') === 'GIF8' ? 'gif' : '')

/** The packs as kept: { 名册 id: pack }. */
export async function readStickers(dirs, cardId) {
  const value = await readJsonFile(listFile(dirs, cardId), null)
  const packs = {}
  for (const [entryId, pack] of Object.entries(value?.packs ?? {})) if (ID.test(entryId)) packs[entryId] = cleanPack(pack)
  return packs
}

/** What each cast member may send this turn (server/prompt.mjs groupFormat), from the card's packs. */
export async function sendableStickers(dirs, card) {
  return sendable(await readStickers(dirs, card.id).catch(() => ({})), card.media?.roster ?? [])
}

/**
 * @param {Store} store
 * @param {object} [deps]
 * @param {Media | null} [deps.media] - createMedia(): drawSticker draws one (plans/27 一键画表情包).
 * @param {Scenes | null} [deps.scenes] - createScenes(): the 立绘 a sticker is drawn from.
 */
export function createStickers(store, { media = null, scenes = null } = {}) {
  const dirs = store.dirs
  const locks = new Map()
  // 一键画: one picture at a time for the whole app (Codex draws one at a time; a local ComfyUI should not get a pile).
  const queue = [] // { cardId, entryId, itemId, choice }
  const pending = new Set() // what is queued or being drawn: cardId/entryId/itemId
  const keyOf = (cardId, entryId, itemId) => `${cardId}/${entryId}/${itemId}`
  let working = false
  // How long the last picture took with each 画法 ('' the settings'), for 「约几分钟」; a minute and a half until one is drawn.
  const took = new Map()
  const tookFor = backend => took.get(backend ?? '') ?? 90 * 1000
  let gapMs = 0 // NovelAI: a pause between pictures

  /** fn(packs) changes them in place, alone for this card; null means the target is gone and nothing should be written. */
  function change(cardId, fn) {
    const run = (locks.get(cardId) ?? Promise.resolve()).then(async () => {
      const packs = await readStickers(dirs, cardId)
      const result = await fn(packs)
      if (result === null) return null
      await writeJson(listFile(dirs, cardId), { packs })
      return result
    })
    locks.set(cardId, run.catch(() => {}))
    return run
  }

  async function view(cardId) {
    const card = await store.getCard(cardId)
    const ids = new Set((card.media?.roster ?? []).map(entry => entry.id))
    const packs = await readStickers(dirs, cardId)
    // A picture left queued or being drawn when the app stopped: it failed.
    const unfinished = item => item.state === 'queued' || item.state === 'drawing'
    const stale = Object.entries(packs).flatMap(([entryId, pack]) => pack.items.filter(item => unfinished(item) && !pending.has(keyOf(cardId, entryId, item.id))).map(item => [entryId, item.id]))
    if (stale.length) {
      await change(cardId, fresh => {
        for (const [entryId, itemId] of stale) {
          const item = fresh[entryId]?.items.find(one => one.id === itemId)
          // Still so? It may have been finished since it was read above.
          if (item && unfinished(item) && !pending.has(keyOf(cardId, entryId, itemId))) Object.assign(item, { state: 'failed', error: msg`应用重启了，这张没画完` })
        }
      })
      return view(cardId)
    }
    // 没有主人: a pack whose member left the 名册. `minutes`: about how long one picture takes now.
    return { packs, orphans: Object.keys(packs).filter(id => !ids.has(id)), moods: MOODS, waiting: pending.size, minutes: Math.max(0.5, Math.round(tookFor('') / 30000) / 2), took: Object.fromEntries(took) }
  }

  async function memberOf(cardId, entryId) {
    if (!ID.test(String(entryId))) throw httpError(404, msg`名单里没有这个角色`)
    const entry = ((await store.getCard(cardId)).media?.roster ?? []).find(item => item.id === entryId)
    if (!entry) throw httpError(404, msg`名单里没有这个角色`)
    return entry
  }

  const newItemId = () => `s${randomBytes(4).toString('hex')}`
  const itemOf = (pack, itemId) => {
    const item = pack?.items.find(one => one.id === itemId)
    if (!item) throw httpError(404, msg`没有这一格表情`)
    return item
  }
  const dropFile = async (cardId, file) => {
    if (file && FILE.test(file)) await rm(path.join(folder(dirs, cardId), file), { force: true })
  }
  const moodName = value => {
    const mood = String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, MOOD_MAX)
    if (!mood) throw httpError(400, msg`写一个表情的名字，比如「害羞」`)
    return mood
  }

  /** A new pack for a member with the usual moods, nothing drawn yet; one there already stays as it is. */
  async function create(cardId, entryId) {
    await memberOf(cardId, entryId)
    await change(cardId, packs => {
      if (!packs[entryId]) packs[entryId] = cleanPack({ items: MOODS.map(({ mood }) => ({ id: newItemId(), mood })) })
    })
    return view(cardId)
  }

  /** { style, extra } of a pack. */
  async function update(cardId, entryId, body) {
    await change(cardId, packs => {
      const pack = packs[entryId]
      if (!pack) throw httpError(404, msg`这个角色还没有表情包`)
      packs[entryId] = cleanPack({ ...pack, ...(body?.style !== undefined ? { style: body.style } : {}), ...(body?.extra !== undefined ? { extra: body.extra } : {}) })
    })
    return view(cardId)
  }

  /** A pack and its pictures (also one whose owner left the 名册). */
  async function remove(cardId, entryId) {
    if (!ID.test(String(entryId))) throw httpError(404, msg`没有这套表情包`)
    await change(cardId, async packs => {
      for (const item of packs[entryId]?.items ?? []) await dropFile(cardId, item.file)
      delete packs[entryId]
    })
    return view(cardId)
  }

  async function addItem(cardId, entryId, mood) {
    const name = moodName(mood)
    await change(cardId, packs => {
      const pack = packs[entryId]
      if (!pack) throw httpError(404, msg`这个角色还没有表情包`)
      if (pack.items.length >= ITEMS_MAX) throw httpError(400, msg`一套最多 ${ITEMS_MAX} 张`)
      if (pack.items.some(item => item.mood === name)) throw httpError(400, msg`已经有「${name}」了`)
      pack.items.push({ id: newItemId(), mood: name })
    })
    return view(cardId)
  }

  /** { mood, locked } of one item. */
  async function updateItem(cardId, entryId, itemId, body) {
    await change(cardId, packs => {
      const pack = packs[entryId]
      const item = itemOf(pack, itemId)
      if (body?.mood !== undefined) {
        const name = moodName(body.mood)
        if (pack.items.some(one => one !== item && one.mood === name)) throw httpError(400, msg`已经有「${name}」了`)
        item.mood = name
      }
      if (body?.locked !== undefined) item.locked = Boolean(body.locked)
      if (!item.locked) delete item.locked
    })
    return view(cardId)
  }

  async function removeItem(cardId, entryId, itemId) {
    await change(cardId, async packs => {
      const pack = packs[entryId]
      const item = itemOf(pack, itemId)
      await dropFile(cardId, item.file)
      pack.items = pack.items.filter(one => one !== item)
    })
    return view(cardId)
  }

  /**
   * A picture for one mood: `buffer` (PNG, JPG, WebP or GIF), from the page ('upload', 'sprite': cut from a 表情) or drawn
   * ('drawn', with its backend). `small`: the page made it small already (a drawn one it shrank is put back with it).
   */
  async function setPicture(cardId, entryId, itemId, buffer, { source = 'upload', backend = '', small = false } = {}) {
    const kind = kindOf(buffer)
    if (!kind) throw httpError(400, msg`表情要是 PNG、JPG、WebP 或 GIF`)
    if (buffer.length > MAX_BYTES) throw httpError(400, msg`表情图太大（最多 8MB）`)
    const file = `${itemId}-${randomBytes(3).toString('hex')}.${kind}`
    await mkdir(folder(dirs, cardId), { recursive: true })
    await writeFile(path.join(folder(dirs, cardId), file), buffer)
    try {
      await change(cardId, async packs => {
        const item = itemOf(packs[entryId], itemId)
        await dropFile(cardId, item.file)
        Object.assign(item, { file, source, at: Date.now() }, backend ? { backend } : {}, small ? { small: true } : {})
        if (!backend) delete item.backend
        if (!small) delete item.small
      })
    } catch (error) {
      await dropFile(cardId, file)
      throw error
    }
    return view(cardId)
  }

  async function clearPicture(cardId, entryId, itemId) {
    await change(cardId, async packs => {
      const item = itemOf(packs[entryId], itemId)
      await dropFile(cardId, item.file)
      for (const key of ['file', 'source', 'backend', 'at']) delete item[key]
    })
    return view(cardId)
  }

  async function readPicture(cardId, file) {
    if (!ID.test(cardId) || !FILE.test(file)) return null
    try {
      return { data: await readFile(path.join(folder(dirs, cardId), file)), type: TYPES[file.split('.').pop()] }
    } catch {
      return null
    }
  }

  // ─── 一键画 ──────────────────────────────────────────────────────────

  /** The 立绘 a member's stickers are drawn from (null: their 人设图, which media.drawSticker reads itself). */
  async function baseOf(cardId, entryId) {
    const file = scenes ? (await scenes.sprites(cardId).catch(() => null))?.sprites?.[entryId]?.file : ''
    return file ? (await /** @type {Scenes} */ (scenes).readSprite(cardId, file))?.data ?? null : null
  }

  const hasRef = (cardId, entryId) => readFile(path.join(dirs.cards, cardId, 'roster', `${entryId}.png`)).then(() => true, () => false)

  /** Fields of one item, a null or '' one taken away; nothing when the item has gone. */
  const setState = (cardId, entryId, itemId, fields) => change(cardId, packs => {
    const item = packs[entryId]?.items.find(one => one.id === itemId)
    if (!item) return
    for (const [key, value] of Object.entries(fields)) {
      if (value === null || value === '' || value === undefined) delete item[key]
      else item[key] = value
    }
  }).catch(() => {})

  /**
   * Queue pictures of a member's pack to draw: 'missing' (none yet), 'all' (every one again but the locked), or these
   * item ids. `choice`: { backend, model } of a 生图方案 (media.js drawChoiceOf), else the current settings.
   * → the view with { queued, minutes } (about how long until all that is waiting is drawn).
   */
  async function draw(cardId, entryId, which, choice = {}) {
    if (!media?.drawSticker) throw httpError(500, msg`这个版本还不能画表情包`)
    const entry = await memberOf(cardId, entryId)
    if (!(await baseOf(cardId, entryId)) && !(await hasRef(cardId, entryId))) throw httpError(400, msg`先给${entry.name}画或上传立绘（或人设图），再画表情包`)
    const pack = (await readStickers(dirs, cardId))[entryId]
    if (!pack) throw httpError(404, msg`这个角色还没有表情包`)
    const busy = item => pending.has(keyOf(cardId, entryId, item.id))
    const wanted = Array.isArray(which) ? new Set(which) : null
    const chosen = pack.items.filter(item => !busy(item) && (wanted ? wanted.has(item.id) : which === 'all' ? !item.locked : !item.file))
    if (!chosen.length) throw httpError(400, msg`没有要画的了`)
    await change(cardId, packs => {
      for (const item of packs[entryId]?.items ?? []) {
        if (!chosen.some(one => one.id === item.id)) continue
        item.state = 'queued'
        delete item.error
        delete item.note
      }
    })
    const pick = { backend: typeof choice?.backend === 'string' ? choice.backend : '', model: typeof choice?.model === 'string' ? choice.model : '' }
    for (const item of chosen) {
      pending.add(keyOf(cardId, entryId, item.id))
      queue.push({ cardId, entryId, itemId: item.id, choice: pick })
    }
    work()
    return { ...(await view(cardId)), queued: chosen.length, minutes: Math.max(1, Math.round((pending.size * tookFor(pick.backend)) / 60000)) }
  }

  /** 停下: what is still waiting of this member's pack is taken off the queue (the picture being drawn is finished). */
  async function stop(cardId, entryId) {
    const dropped = []
    for (let i = queue.length - 1; i >= 0; i--) {
      const job = queue[i]
      if (job.cardId !== cardId || job.entryId !== entryId) continue
      queue.splice(i, 1)
      pending.delete(keyOf(cardId, entryId, job.itemId))
      dropped.push(job.itemId)
    }
    await change(cardId, packs => {
      for (const item of packs[entryId]?.items ?? []) if (dropped.includes(item.id) && item.state === 'queued') delete item.state
    })
    return view(cardId)
  }

  async function work() {
    if (working) return
    working = true
    try {
      while (queue.length) {
        const job = queue.shift()
        try {
          await drawOne(job)
        } finally {
          pending.delete(keyOf(job.cardId, job.entryId, job.itemId))
        }
        if (gapMs && queue.length) await new Promise(resolve => setTimeout(resolve, gapMs))
      }
    } finally {
      working = false
    }
  }

  async function drawOne({ cardId, entryId, itemId, choice }) {
    try {
      // Register the change as soon as work() takes the job off the queue. An immediate stop()
      // must see it drawing, even if reading this card takes longer than clearing the rest.
      const drawing = await change(cardId, packs => {
        const pack = packs[entryId]
        const item = pack?.items.find(one => one.id === itemId)
        if (!item || item.state !== 'queued') return null
        item.state = 'drawing'
        return { item, pack }
      })
      if (!drawing) return
      const { item, pack } = drawing
      const started = Date.now()
      const look = MOODS.find(one => one.mood === item.mood) ?? { mood: item.mood }
      const picture = await /** @type {Media} */ (media).drawSticker(cardId, entryId, look, { style: pack.style, extra: pack.extra }, await baseOf(cardId, entryId), null, choice)
      took.set(choice?.backend ?? '', Date.now() - started)
      gapMs = /novel/i.test(picture.backend ?? '') ? NAI_GAP_MS : 0
      await setPicture(cardId, entryId, itemId, picture.buffer, { source: 'drawn', backend: String(picture.backend ?? '').slice(0, 40) })
      await setState(cardId, entryId, itemId, { state: null, error: null, note: picture.note || null })
    } catch (error) {
      await setState(cardId, entryId, itemId, { state: 'failed', error: msg`没画成：${String(error?.message ?? error).slice(0, 160)}` })
    }
  }

  return { view, create, update, remove, addItem, updateItem, removeItem, setPicture, clearPicture, readPicture, draw, stop }
}

/** A picture sent by the page as a data URL. */
export function decodeSticker(image) {
  const match = /^data:image\/(?:png|jpeg|webp|gif);base64,([A-Za-z0-9+/=]+)$/.exec(String(image ?? ''))
  if (!match) throw httpError(400, msg`表情要是 PNG、JPG、WebP 或 GIF`)
  return Buffer.from(match[1], 'base64')
}

// @ts-check
// 卡的 CG: pictures a card brings for moments of its story, in named groups (one moment, a few pictures in order).
// The visual novel shows a group full screen when the reply marks it (【CG|组名】, asked for in the turn's message
// with the groups listed: server/prompt.mjs dialogueFormat). cards/<id>/cgs.json lists them; the pictures are
// cards/<id>/cgs/<groupId>-<6 hex>.<ext>, never renamed (a new picture is a new file), so the page keeps them cached.
// Filled by hand in the visual novel's library, from a picture pack (card-bundle.mjs) or a card pack (card-pack.mjs).
import { randomBytes } from 'node:crypto'
import { copyFile, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { cgList, cleanCgKeys, cleanCgWhen, LISTED_GROUPS, normalizePlace, placeKeys, usedCgs } from '../web/shared/vn.js'
import { imageKind } from './appearance.mjs'
import { STYLE_ID, baseStyle } from '../web/shared/art-styles.js'
import { readArtStyles } from './art-styles.mjs'
import { httpError, newId, readJsonFile, writeJson } from './store.mjs'
import { msg } from './i18n.mjs'

/** @import { CgGroup, CgPicture } from '../types/card.d.ts' */
/** @typedef {ReturnType<typeof import('./store.mjs').createStore>} Store */
/** What a page sends of a group: checked as it is read. @typedef {{ name?: unknown, aliases?: unknown, note?: unknown, motion?: unknown }} CgGroupChange */
/** A group brought in whole, from a pack: `when` and `keys` left out leave the group's. @typedef {CgGroupChange & { when?: unknown, keys?: unknown, pictures?: unknown, styles?: any }} NewCgGroup */

export const MAX_GROUPS = 400
export const MAX_GROUP_PICTURES = 24
export const MAX_CG_BYTES = 12 * 1024 * 1024
// The groups offered each turn (shared/vn.js: the SillyTavern build lists them the same way).
export { cgList, LISTED_GROUPS, usedCgs }
// 动态 CG (plans/29): a group may hold short videos too, looped where they are shown.
export const MAX_CG_VIDEO_BYTES = 100 * 1024 * 1024
export const VIDEO_KINDS = ['mp4', 'webm']
const FILE = /^[\w-]{1,64}\.(png|jpg|webp|mp4|webm)$/
const ID = /^[\w-]{1,40}$/
/** @type {Record<string, string>} */
const TYPES = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', mp4: 'video/mp4', webm: 'video/webm' }
const maxBytes = (/** @type {string} */ kind) => (VIDEO_KINDS.includes(kind) ? MAX_CG_VIDEO_BYTES : MAX_CG_BYTES)

/** A CG's type from its first bytes: a picture's (appearance.mjs), mp4 (an ftyp box) or webm (EBML); '' for none. @param {Buffer} buffer @returns {string} */
export function cgKind(buffer) {
  const picture = imageKind(buffer)
  if (picture) return picture
  if (buffer.length > 12 && buffer.subarray(4, 8).toString('latin1') === 'ftyp') return 'mp4'
  if (buffer.length > 4 && buffer[0] === 0x1a && buffer[1] === 0x45 && buffer[2] === 0xdf && buffer[3] === 0xa3) return 'webm'
  return ''
}
// 假动态 (web/game-look.js cgMotion): how a group's pictures move while shown. '' is still; calm, a slow push and breathing;
// climax, the same with a shake and a white flash on its last picture.
export const MOTIONS = ['calm', 'climax']
/** @param {unknown} value */
export const cleanMotion = value => (MOTIONS.includes(/** @type {string} */ (value)) ? /** @type {string} */ (value) : '')
const clip = (/** @type {unknown} */ value, /** @type {number} */ max) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '')

/** A group's name and aliases as kept: trimmed, no repeats, no alias equal to the name, no 【】| that would break the mark. @param {unknown} name @param {unknown} aliases */
function cleanNames(name, aliases) {
  const strip = (/** @type {unknown} */ value) => clip(value, 40).replace(/[【】|｜\n]/g, '')
  const clean = strip(name)
  if (!clean) throw httpError(400, msg`CG 组要有名字`)
  const seen = new Set([normalizePlace(clean)])
  /** @type {string[]} */
  const list = []
  for (const alias of Array.isArray(aliases) ? aliases : []) {
    const value = strip(alias)
    const key = normalizePlace(value)
    if (!value || seen.has(key) || list.length >= 8) continue
    seen.add(key)
    list.push(value)
  }
  return { name: clean, aliases: list }
}

// Every name a group answers to, as compared (as a scene's: the page finds the group a mark names with matchScene).
const groupKeys = placeKeys


/**
 * 卡的画风 (plans/37): a group's pictures in the card's other styles, { style id: [{ file, at }] }, as kept: ids of the
 * shape, files of the shape, at most MAX_GROUP_PICTURES each, none left empty.
 * @param {any} group - as its file has it.
 */
export function groupStyles(group) {
  /** @type {Record<string, CgPicture[]>} */
  const out = {}
  const given = group?.styles && typeof group.styles === 'object' && !Array.isArray(group.styles) ? group.styles : {}
  for (const [id, list] of Object.entries(given)) {
    if (!STYLE_ID.test(id) || !Array.isArray(list)) continue
    const pictures = list.filter(picture => FILE.test(picture?.file ?? '')).slice(0, MAX_GROUP_PICTURES)
    if (pictures.length) out[id] = pictures
  }
  return out
}
/** Every file of a group, its other styles' too. @param {CgGroup | null | undefined} group @returns {string[]} */
export const groupFiles = group => [...(group?.pictures ?? []), ...Object.values(groupStyles(group)).flat()].map(picture => picture?.file).filter(Boolean)
/** @param {CgGroup} group @param {Record<string, CgPicture[]>} styles @returns {CgGroup} */
const withStyles = (group, styles) => {
  const { styles: _styles, ...rest } = group
  return Object.keys(styles).length ? { ...rest, styles } : rest
}

/** cgs.json read as it is in the folder, without the card. @param {{ cards: string }} dirs @param {string} cardId @returns {Promise<CgGroup[]>} */
export async function readCgs(dirs, cardId) {
  const value = await readJsonFile(path.join(dirs.cards, cardId, 'cgs.json'), null).catch(() => null)
  return Array.isArray(value?.groups) ? value.groups : []
}

/** @param {Store} store */
export function createCardCgs(store) {
  const listFile = (/** @type {string} */ cardId) => path.join(store.dirs.cards, cardId, 'cgs.json')
  const dir = (/** @type {string} */ cardId) => path.join(store.dirs.cards, cardId, 'cgs')
  /** @type {Map<string, Promise<unknown>>} */
  const locks = new Map()

  /** @param {string} cardId */
  async function read(cardId) {
    await store.needCard(cardId)
    return readCgs(store.dirs, cardId)
  }

  /**
   * fn(groups) → { groups, result }: run alone for this card, the list saved after.
   * @template T
   * @param {string} cardId
   * @param {(groups: CgGroup[]) => Promise<{ groups: CgGroup[], result: T }>} fn
   * @returns {Promise<T>}
   */
  function change(cardId, fn) {
    const run = (locks.get(cardId) ?? Promise.resolve()).then(async () => {
      const { groups, result } = await fn(await read(cardId))
      await writeJson(listFile(cardId), { groups })
      return result
    })
    locks.set(cardId, run.catch(() => {}))
    return run
  }

  /** @param {string} cardId @param {string} groupId @param {Buffer} buffer */
  async function writeImage(cardId, groupId, buffer) {
    const kind = cgKind(buffer)
    if (!kind) throw httpError(400, msg`CG 要是 PNG、JPG、WebP，或者 MP4、WebM 短视频`)
    if (buffer.length > maxBytes(kind)) throw httpError(400, VIDEO_KINDS.includes(kind) ? msg`CG 视频太大（最多 100MB）` : msg`CG 太大（最多 12MB）`)
    const file = `${groupId}-${randomBytes(3).toString('hex')}.${kind}`
    await mkdir(dir(cardId), { recursive: true })
    await writeFile(path.join(dir(cardId), file), buffer)
    return file
  }
  const dropFile = async (/** @type {string} */ cardId, /** @type {string} */ file) => {
    if (file && FILE.test(file)) await rm(path.join(dir(cardId), file), { force: true })
  }

  // With the card's styles (plans/37): the library lists a group's pictures by style when it has more than one.
  const view = async (/** @type {string} */ cardId) => {
    const art = await readArtStyles(store.dirs, cardId)
    return { groups: await read(cardId), ...(art.styles.length ? { artStyles: art } : {}) }
  }
  /** The style a picture goes in: '' for the card's own, else one of the card's other styles (400 for one it has not). @param {string} cardId @param {string} style */
  async function styleSlot(cardId, style) {
    if (!style) return ''
    const art = await readArtStyles(store.dirs, cardId)
    if (!art.styles.some(item => item.id === style)) throw httpError(400, msg`这张卡没有这种画风`)
    return style === baseStyle(art) ? '' : style
  }
  const found = (/** @type {CgGroup[]} */ groups, /** @type {string} */ groupId) => {
    const group = groups.find(item => item.id === groupId)
    if (!group) throw httpError(404, msg`没有这组 CG`)
    return group
  }
  const taken = (/** @type {CgGroup[]} */ groups, /** @type {{ name: string, aliases: string[] }} */ names, except = '') => groups.some(group => group.id !== except && groupKeys(group).some(key => groupKeys(names).includes(key)))

  /** A group added by hand: { name, aliases, note }, no pictures yet. @param {string} cardId @param {CgGroupChange} [change] */
  function add(cardId, { name, aliases, note, motion } = {}) {
    const names = cleanNames(name, aliases)
    return change(cardId, async groups => {
      if (groups.length >= MAX_GROUPS) throw httpError(400, msg`CG 组太多了（最多 ${MAX_GROUPS} 组），先删掉一些`)
      if (taken(groups, names)) throw httpError(400, msg`已经有叫「${names.name}」的 CG 组了`)
      const group = { id: newId(), ...names, note: clip(note, 80), ...(cleanMotion(motion) ? { motion: cleanMotion(motion) } : {}), pictures: [], at: new Date().toISOString() }
      return { groups: [...groups, group], result: group }
    }).then(async group => ({ group, ...(await view(cardId)) }))
  }

  /**
   * Its name, aliases, note, and the order of its pictures (`files`: the same files, reordered).
   * @param {string} cardId
   * @param {string} groupId
   * @param {CgGroupChange & { files?: unknown, style?: unknown }} [change] - one left out stays.
   */
  function update(cardId, groupId, { name, aliases, note, files, motion, style = '' } = {}) {
    return change(cardId, async groups => {
      const before = found(groups, groupId)
      const names = cleanNames(name ?? before.name, aliases ?? before.aliases)
      if (taken(groups, names, groupId)) throw httpError(400, msg`已经有叫「${names.name}」的 CG 组了`)
      // `files` reorders the card's own pictures, or with `style` those of that style.
      const slot = typeof style === 'string' && STYLE_ID.test(style) ? await styleSlot(cardId, style) : ''
      const styles = groupStyles(before)
      const reorder = (/** @type {CgPicture[]} */ list) => {
        if (!Array.isArray(files)) return list
        const byFile = new Map(list.map(picture => [picture.file, picture]))
        const ordered = /** @type {CgPicture[]} */ (files.map(file => byFile.get(file)).filter(Boolean))
        return ordered.length === list.length && new Set(files).size === files.length ? ordered : list
      }
      const pictures = slot ? before.pictures : reorder(before.pictures)
      if (slot && styles[slot]) styles[slot] = reorder(styles[slot])
      const group = withStyles({ ...before, ...names, note: note === undefined ? before.note : clip(note, 80), pictures }, styles)
      if (motion !== undefined) {
        if (cleanMotion(motion)) group.motion = cleanMotion(motion)
        else delete group.motion
      }
      return { groups: groups.map(item => (item.id === groupId ? group : item)), result: group }
    }).then(async group => ({ group, ...(await view(cardId)) }))
  }

  /** One more picture at the end of a group (a data URL from the page, or its bytes); with `style`, of that style's. @param {string} cardId @param {string} groupId @param {unknown} image */
  async function addPicture(cardId, groupId, image, style = '') {
    const buffer = Buffer.isBuffer(image) ? image : decode(image)
    const slot = await styleSlot(cardId, style)
    return change(cardId, async groups => {
      const before = found(groups, groupId)
      const styles = groupStyles(before)
      const list = slot ? styles[slot] ?? [] : before.pictures
      if (list.length >= MAX_GROUP_PICTURES) throw httpError(400, msg`一组 CG 最多 ${MAX_GROUP_PICTURES} 张`)
      const file = await writeImage(cardId, groupId, buffer)
      const added = [...list, { file, at: new Date().toISOString() }]
      const group = slot ? withStyles(before, { ...styles, [slot]: added }) : { ...before, pictures: added }
      return { groups: groups.map(item => (item.id === groupId ? group : item)), result: group }
    }).then(async group => ({ group, ...(await view(cardId)) }))
  }

  /** 存为 CG: a picture of a chat into one of the card's groups (`groupId`), or into a new one ({ name, note }). @param {string} cardId @param {Buffer} buffer */
  async function keep(cardId, buffer, { groupId = '', name = '', note = '' } = {}) {
    // Looked at first: a new group is not left empty by a picture that cannot go in.
    if (!cgKind(buffer)) throw httpError(400, msg`CG 要是 PNG、JPG、WebP，或者 MP4、WebM 短视频`)
    if (buffer.length > maxBytes(cgKind(buffer))) throw httpError(400, msg`CG 太大（最多 12MB）`)
    const id = groupId || (await add(cardId, { name, note })).group.id
    return addPicture(cardId, id, buffer)
  }

  /** A picture taken out of its group, whichever of the card's styles it is in. @param {string} cardId @param {string} groupId @param {string} file */
  function removePicture(cardId, groupId, file) {
    return change(cardId, async groups => {
      const before = found(groups, groupId)
      if (!groupFiles(before).includes(file)) throw httpError(404, msg`这组 CG 里没有这张`)
      await dropFile(cardId, file)
      const styles = Object.fromEntries(Object.entries(groupStyles(before)).map(([id, list]) => [id, list.filter(picture => picture.file !== file)]).filter(([, list]) => list.length))
      const group = withStyles({ ...before, pictures: before.pictures.filter(picture => picture.file !== file) }, styles)
      return { groups: groups.map(item => (item.id === groupId ? group : item)), result: group }
    }).then(async group => ({ group, ...(await view(cardId)) }))
  }

  /** @param {string} cardId @param {string} groupId */
  function remove(cardId, groupId) {
    return change(cardId, async groups => {
      const before = groups.find(item => item.id === groupId)
      for (const file of groupFiles(before)) await dropFile(cardId, file)
      return { groups: groups.filter(item => item.id !== groupId), result: null }
    }).then(() => view(cardId))
  }

  /**
   * Groups brought in whole (a picture pack, a card pack): [{ name, aliases?, note?, motion?, when?, keys?, pictures: Buffer[], styles?:
   * { style id: Buffer[] } }]. One of a name the card already has takes its place (its pictures replaced); pictures that
   * are no PNG, JPG or WebP, or are too big, are left out, and a group left with none is not added. 卡的画风 (plans/37):
   * one with pictures only in other styles (a 画风包 mod) adds those styles to the group of its name the card has, its
   * own pictures and the rest of its styles kept (none of that name: left out). → how many groups and pictures came
   * in, and the names of groups left out for the most.
   * @param {string} cardId
   * @param {NewCgGroup[]} incoming
   */
  function bring(cardId, incoming) {
    return change(cardId, async groups => {
      let list = [...groups]
      const result = { groups: 0, pictures: 0, skipped: /** @type {string[]} */ ([]) }
      for (const item of incoming) {
        let names
        try {
          names = cleanNames(item.name, item.aliases)
        } catch {
          continue
        }
        const same = list.find(group => groupKeys(group).includes(normalizePlace(names.name)))
        if (!same && list.length >= MAX_GROUPS) {
          result.skipped.push(names.name)
          continue
        }
        const id = same?.id ?? newId()
        const written = async (/** @type {unknown} */ buffers) => {
          /** @type {CgPicture[]} */
          const out = []
          for (const buffer of (Array.isArray(buffers) ? buffers : []).slice(0, MAX_GROUP_PICTURES)) {
            if (!Buffer.isBuffer(buffer) || !cgKind(buffer) || buffer.length > maxBytes(cgKind(buffer))) continue
            out.push({ file: await writeImage(cardId, id, buffer), at: new Date().toISOString() })
          }
          return out
        }
        const pictures = await written(item.pictures)
        /** @type {Record<string, CgPicture[]>} */
        const styles = {}
        for (const [style, buffers] of Object.entries(item.styles && typeof item.styles === 'object' ? item.styles : {})) {
          if (!STYLE_ID.test(style)) continue
          const own = await written(buffers)
          if (own.length) styles[style] = own
        }
        const count = pictures.length + Object.values(styles).flat().length
        if (!pictures.length) {
          // Only other styles: put on the group the card has, else nothing (its pictures would be none of its own).
          if (!same || !Object.keys(styles).length) {
            for (const picture of Object.values(styles).flat()) await dropFile(cardId, picture.file)
            continue
          }
          const kept = groupStyles(same)
          for (const style of Object.keys(styles)) for (const picture of kept[style] ?? []) await dropFile(cardId, picture.file)
          const group = withStyles(same, { ...kept, ...styles })
          list = list.map(old => (old.id === id ? group : old))
          result.groups++
          result.pictures += count
          continue
        }
        for (const file of groupFiles(same)) await dropFile(cardId, file)
        const motion = cleanMotion(item.motion) || (item.motion === undefined ? same?.motion ?? '' : '')
        // 出现条件 and 关键词 (shared/vn.js cgList): a card pack brings them, as they are now; a picture pack has none, and leaves the group's.
        const when = item.when === undefined ? same?.when ?? null : cleanCgWhen(item.when)
        const keys = item.keys === undefined ? same?.keys ?? [] : cleanCgKeys(item.keys)
        const group = withStyles({ id, ...names, note: clip(item.note, 80) || same?.note || '', ...(motion ? { motion } : {}), ...(when ? { when } : {}), ...(keys.length ? { keys } : {}), pictures, at: same?.at ?? new Date().toISOString() }, styles)
        list = same ? list.map(old => (old.id === id ? group : old)) : [...list, group]
        result.groups++
        result.pictures += count
      }
      return { groups: list, result }
    })
  }

  /** → { data, type }, or null. @param {string} cardId @param {string} file */
  async function readPicture(cardId, file) {
    if (!ID.test(cardId) || !FILE.test(file)) return null
    try {
      return { data: await readFile(path.join(dir(cardId), file)), type: TYPES[/** @type {string} */ (file.split('.').pop())] }
    } catch {
      return null
    }
  }

  /** Where a picture or video is on disk, for sending it in pieces without reading it whole (http.mjs sendPiece). @param {string} cardId @param {string} file */
  async function pictureFile(cardId, file) {
    if (!ID.test(cardId) || !FILE.test(file)) return null
    const at = path.join(dir(cardId), file)
    try {
      const info = await stat(at)
      return info.isFile() ? { file: at, size: info.size, type: TYPES[/** @type {string} */ (file.split('.').pop())] } : null
    } catch {
      return null
    }
  }

  /** A newer version of a card takes the older one's CG (http.mjs, as scenes.inherit). @param {string} fromId @param {string} toId */
  async function inherit(fromId, toId) {
    const groups = await readCgs(store.dirs, fromId)
    if (!groups.length) return
    await mkdir(dir(toId), { recursive: true })
    for (const group of groups) {
      for (const file of groupFiles(group)) {
        if (FILE.test(file)) await copyFile(path.join(dir(fromId), file), path.join(dir(toId), file)).catch(() => {})
      }
    }
    await writeJson(listFile(toId), { groups })
  }

  return { list: view, read, add, update, addPicture, keep, removePicture, remove, bring, readPicture, pictureFile, inherit, dir, FILE }
}

/** A picture from the page: a data URL. @param {unknown} image */
function decode(image) {
  const match = /^data:(?:image\/(?:png|jpeg|webp)|video\/(?:mp4|webm));base64,([A-Za-z0-9+/=]+)$/.exec(String(image ?? ''))
  if (!match) throw httpError(400, msg`CG 要是 PNG、JPG、WebP，或者 MP4、WebM 短视频`)
  return Buffer.from(match[1], 'base64')
}

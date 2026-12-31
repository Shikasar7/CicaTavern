// @ts-check
// 外观库 (plans/19 第八节 4.2): 状态栏外观 kept apart from any card — a 定制外观's name, its styles, the theme it is worn
// over, its three colours when it is worn over none, and the decorations drawn for it (底纹、角花、分隔纹、徽记). Not the
// card's own pictures it may name (scenes, 立绘, the avatar): on another card those show the look's fallback, as the
// look check already makes sure they can. A look is taken from a card (存进外观库), tried on a card as a draft of its
// 定制外观 (the page's preview, check, 用这套外观 and 保存 as for a look a model wrote), written to a file and read back.
//
//   <data>/looks.json        [{ id, name, skin: { name, css, base?, decor? }, palette?, decor: { token: file }, previews: [file], createdAt }]
//   <data>/looks/<id>/…      its decorations and previews
// A file: { format: 'cicatavern-look', version: 1, name, skin, palette?, pictures: { token: data URL } }.
import { randomBytes } from 'node:crypto'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { cleanPalette as cleanStatusPalette, cleanSkin, LOOK_TOKEN } from '../web/shared/status.js'
import { imageKind } from './appearance.mjs'
import { httpError, readJsonFile, writeJson } from './store.mjs'
import { msg } from './i18n.mjs'

export const LOOK_FORMAT = 'cicatavern-look'
const MAX_LOOKS = 100
// A decoration picture's most (the 创作者工具包's spec states it: workshop/fields.mjs).
export const LOOK_PICTURE_MAX = 2 * 1024 * 1024
const MAX_PICTURE = LOOK_PICTURE_MAX
const MAX_PREVIEWS = 4
const DECOR = /^--pic-decor-[a-z]+$/
const FILE = /^[\w-]{1,60}\.(png|jpg|webp)$/
const TYPES = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' }
const newId = () => randomBytes(6).toString('hex')
const nameOf = value => String(value ?? '').trim().slice(0, 24)

function pictureOf(dataUrl, max = MAX_PICTURE) {
  const match = /^data:image\/(?:png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl ?? ''))
  const buffer = match ? Buffer.from(match[1], 'base64') : null
  const kind = buffer ? imageKind(buffer) : ''
  return kind && /** @type {Buffer} */ (buffer).length <= max ? /** @type {{ buffer: Buffer, kind: string }} */ ({ buffer, kind }) : null
}
const dataUrl = buffer => `data:${TYPES[imageKind(buffer)]};base64,${buffer.toString('base64')}`

/**
 * A look file (or what a card wears) → { name, skin, palette, pictures: { token: { buffer, kind } } }, or throws in
 * words. The styles are cleaned as a card's are on import (web/shared/status.js cleanSkin): what loads from the web,
 * fixed layers and anything outside the bar go.
 */
export function cleanLookFile(json) {
  if (!json || typeof json !== 'object' || (json.format !== undefined && json.format !== LOOK_FORMAT)) throw httpError(400, msg`这不是 CicaTavern 的状态栏外观文件`)
  const skin = cleanSkin(json.skin)
  if (!skin) throw httpError(400, msg`外观文件里没有能用的样式`)
  const palette = skin.base ? null : cleanStatusPalette(json.palette)
  const pictures = {}
  for (const [token, value] of Object.entries(json.pictures && typeof json.pictures === 'object' ? json.pictures : {})) {
    const picture = DECOR.test(token) ? pictureOf(value) : null
    if (picture) pictures[token] = picture
  }
  return { name: nameOf(json.name) || skin.name || msg`外观`, skin, palette, pictures }
}

/**
 * @param lookPictures - look-pictures.mjs: a card's decorations, read and written.
 * @param checks - the 检查这张卡 sessions (forge): a look tried on a card goes in as its 定制外观's draft.
 */
export function createLooks(store, { lookPictures, checks }) {
  const listFile = path.join(store.dirs.root, 'looks.json')
  const dirOf = id => path.join(store.dirs.root, 'looks', id)
  const read = async () => {
    const list = await readJsonFile(listFile, [])
    return Array.isArray(list) ? list : []
  }
  const find = async id => {
    const one = (await read()).find(look => look.id === id)
    if (!one) throw httpError(404, msg`外观库里没有这一套`)
    return one
  }
  const view = one => ({ id: one.id, name: one.name, base: one.skin.base ?? '', decor: Object.keys(one.decor ?? {}), previews: (one.previews ?? []).map(file => `/api/looks/${one.id}/pictures/${file}`), createdAt: one.createdAt })

  /** A new look from cleaned parts → the saved one. */
  async function add({ name, skin, palette, pictures }) {
    const list = await read()
    if (list.length >= MAX_LOOKS) throw httpError(400, msg`外观库最多存 ${MAX_LOOKS} 套`)
    const id = newId()
    await mkdir(dirOf(id), { recursive: true })
    const decor = {}
    for (const [token, { buffer, kind }] of Object.entries(pictures)) {
      const file = `${token.slice('--pic-'.length)}.${kind}`
      await writeFile(path.join(dirOf(id), file), buffer)
      decor[token] = file
    }
    const one = { id, name: nameOf(name) || msg`外观`, skin, ...(palette ? { palette } : {}), decor, previews: [], createdAt: new Date().toISOString() }
    await writeJson(listFile, [...list, one])
    return one
  }

  return {
    list: async () => (await read()).map(view),

    /** 存进外观库: the 定制外观 a card wears, with the decorations it names. */
    async saveFromCard(cardId, name = '') {
      const card = await store.getCard(cardId)
      const skin = cleanSkin(card.statusBar?.skin)
      if (!skin) throw httpError(400, msg`这张卡的状态栏还没有定制外观`)
      const pictures = {}
      for (const [token, url] of Object.entries(await lookPictures.addresses(cardId))) {
        if (!DECOR.test(token) || !skin.css.includes(token)) continue
        const file = /\/api\/look\/[\w-]+\/([^?]+)/.exec(url)?.[1]
        const found = file ? await lookPictures.readPicture(cardId, file).catch(() => null) : null
        const kind = found ? imageKind(found.data) : ''
        if (kind) pictures[token] = { buffer: found.data, kind }
      }
      return view(await add({ name: name || skin.name, skin, palette: skin.base ? null : cleanStatusPalette(card.statusBar.palette), pictures }))
    },

    /**
     * 从外观库换上: its decorations into the card's look pictures, the look into the card's 定制外观 draft. Nothing of
     * the card changes till the player wears it and saves, as with a look a model wrote.
     */
    async tryOn(id, cardId) {
      const one = await find(id)
      await store.getCard(cardId)
      for (const [token, file] of Object.entries(one.decor ?? {})) {
        const buffer = await readFile(path.join(dirOf(id), file)).catch(() => null)
        if (buffer && imageKind(buffer)) await lookPictures.save(cardId, token, buffer, { from: `looks:${id}` })
      }
      return checks.checkSkinPut(cardId, { ...one.skin, name: one.name, ...(one.palette ? { palette: one.palette } : {}) })
    },

    async rename(id, name) {
      const list = await read()
      const one = list.find(look => look.id === id)
      if (!one) throw httpError(404, msg`外观库里没有这一套`)
      one.name = nameOf(name) || one.name
      await writeJson(listFile, list)
      return view(one)
    },

    async remove(id) {
      const list = await read()
      if (!list.some(look => look.id === id)) throw httpError(404, msg`外观库里没有这一套`)
      await writeJson(listFile, list.filter(look => look.id !== id))
      await rm(dirOf(id), { recursive: true, force: true })
      return { ok: true }
    },

    /** 预览图 (the author's own, or what the page drew of the bar): at most four, each a picture. */
    async setPreviews(id, images) {
      const list = await read()
      const one = list.find(look => look.id === id)
      if (!one) throw httpError(404, msg`外观库里没有这一套`)
      for (const file of one.previews ?? []) await rm(path.join(dirOf(id), file), { force: true })
      one.previews = []
      for (const image of (Array.isArray(images) ? images : []).slice(0, MAX_PREVIEWS)) {
        const picture = pictureOf(image, 4 * 1024 * 1024)
        if (!picture) continue
        const file = `preview-${one.previews.length + 1}-${randomBytes(3).toString('hex')}.${picture.kind}`
        await writeFile(path.join(dirOf(id), file), picture.buffer)
        one.previews.push(file)
      }
      await writeJson(listFile, list)
      return view(one)
    },

    async importJson(json, name = '') {
      const clean = cleanLookFile(json)
      return view(await add({ ...clean, name: nameOf(name) || clean.name }))
    },

    /** 导出 / 发布: the file, its decorations inside as data. */
    async fileOf(id) {
      const one = await find(id)
      const pictures = {}
      for (const [token, file] of Object.entries(one.decor ?? {})) {
        const buffer = await readFile(path.join(dirOf(id), file)).catch(() => null)
        if (buffer && imageKind(buffer)) pictures[token] = dataUrl(buffer)
      }
      return { format: LOOK_FORMAT, version: 1, name: one.name, skin: one.skin, ...(one.palette ? { palette: one.palette } : {}), pictures }
    },

    /** Its previews, as data URLs (the publish wizard sends them as the 投稿's pictures). */
    async previewData(id) {
      const one = await find(id)
      const out = []
      for (const file of one.previews ?? []) {
        const buffer = await readFile(path.join(dirOf(id), file)).catch(() => null)
        if (buffer && imageKind(buffer)) out.push(dataUrl(buffer))
      }
      return out
    },

    async picture(id, file) {
      if (!/^[a-f0-9]{12}$/.test(id) || !FILE.test(file)) return null
      const data = await readFile(path.join(dirOf(id), file)).catch(() => null)
      return data && imageKind(data) ? { data, type: TYPES[imageKind(data)] } : null
    },

    print: async id => {
      const one = await find(id)
      return JSON.stringify({ css: one.skin.css, base: one.skin.base ?? '', palette: one.palette ?? null, decor: Object.keys(one.decor ?? {}).sort() })
    },
    get: find,
    LOOK_TOKEN,
  }
}

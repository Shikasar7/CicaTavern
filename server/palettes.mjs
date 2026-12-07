// 我的配色 (plans/19 第八节 4.1): saved palettes of the 主题 window, each a name, the twelve colours for light and for
// dark, and maybe a backdrop picture with its opacity. One is worn by copying it into settings.appearance (style
// 'custom'); its picture is copied too, so taking another backdrop never removes a saved one's. A palette goes out as
// a file (导出, 工坊) and comes in from one: { format: 'cicatavern-palette', version: 1, name, light, dark,
// backdrop?: data URL, backdropOpacity? }.
//
//   <data>/palettes.json         [{ id, name, light, dark, backdrop: file | '', backdropOpacity, createdAt }]
//   <data>/ui/palette-*.jpg|png|webp  their pictures
import { randomBytes } from 'node:crypto'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { cleanCustom } from '../web/shared/appearance.js'
import { imageKind } from './appearance.mjs'
import { httpError, readJsonFile, writeJson } from './store.mjs'
import { msg } from './i18n.mjs'

export const PALETTE_FORMAT = 'cicatavern-palette'
const MAX_PALETTES = 100
// A palette's background picture's most (the 创作者工具包's spec states it: workshop/fields.mjs).
export const PALETTE_PICTURE_MAX = 12 * 1024 * 1024
const MAX_PICTURE = PALETTE_PICTURE_MAX
const PICTURE_FILE = /^palette-[a-z0-9]{6,20}\.(jpg|png|webp)$/
const TYPES = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' }
const newId = () => randomBytes(6).toString('hex')
const nameOf = value => String(value ?? '').trim().slice(0, 30)
const opacityOf = value => (Number.isFinite(Number(value)) ? Math.min(1, Math.max(0.05, Number(value))) : 0.5)

/** A data URL of a picture → { buffer, kind }, or null. */
function pictureOf(dataUrl) {
  const match = /^data:image\/(?:png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl ?? ''))
  const buffer = match ? Buffer.from(match[1], 'base64') : null
  const kind = buffer ? imageKind(buffer) : ''
  if (!kind) return null
  if (buffer.length > MAX_PICTURE) throw httpError(400, msg`配色的背景图太大（最多 12MB）`)
  return { buffer, kind }
}

/** A palette file (or the page's request) → { name, light, dark, picture?, backdropOpacity }, or throws in words. */
export function cleanPaletteFile(json) {
  if (!json || typeof json !== 'object') throw httpError(400, msg`这不是 CicaTavern 的配色文件`)
  if (json.format !== undefined && json.format !== PALETTE_FORMAT) throw httpError(400, msg`这不是 CicaTavern 的配色文件`)
  const colors = cleanCustom(json)
  if (!colors) throw httpError(400, msg`配色文件里浅色和深色的 12 个颜色要齐`)
  return { name: nameOf(json.name) || msg`配色`, ...colors, picture: json.backdrop ? pictureOf(json.backdrop) : null, backdropOpacity: opacityOf(json.backdropOpacity) }
}

/**
 * @param appearance - appearance.mjs: the backdrop worn now.
 */
export function createPalettes(store) {
  const file = path.join(store.dirs.root, 'palettes.json')
  const dir = path.join(store.dirs.root, 'ui')
  const read = async () => {
    const list = await readJsonFile(file, [])
    return Array.isArray(list) ? list : []
  }
  const find = async id => {
    const one = (await read()).find(palette => palette.id === id)
    if (!one) throw httpError(404, msg`没有这套配色`)
    return one
  }
  const keepPicture = async (buffer, kind) => {
    const name = `palette-${randomBytes(6).toString('hex')}.${kind}`
    await mkdir(dir, { recursive: true })
    await writeFile(path.join(dir, name), buffer)
    return name
  }

  /** A new palette from colours (and maybe a picture) → the saved one. */
  async function add({ name, light, dark, picture = null, backdropOpacity = 0.5 }) {
    const list = await read()
    if (list.length >= MAX_PALETTES) throw httpError(400, msg`最多存 ${MAX_PALETTES} 套配色`)
    const one = { id: newId(), name: nameOf(name) || msg`配色`, light, dark, backdrop: picture ? await keepPicture(picture.buffer, picture.kind) : '', backdropOpacity: opacityOf(backdropOpacity), createdAt: new Date().toISOString() }
    await writeJson(file, [...list, one])
    return one
  }

  return {
    list: read,
    get: find,

    /** 存成一套: the colours given (the page sends what is on screen), with the backdrop worn now when asked. */
    async save({ name, light, dark, withBackdrop = false }) {
      const colors = cleanCustom({ light, dark })
      if (!colors) throw httpError(400, msg`浅色和深色的 12 个颜色要齐`)
      const look = (await store.getSettings()).appearance
      let picture = null
      if (withBackdrop && look.backdrop) {
        const buffer = await readFile(path.join(dir, look.backdrop)).catch(() => null)
        if (buffer && imageKind(buffer)) picture = { buffer, kind: imageKind(buffer) }
      }
      return add({ name, ...colors, picture, backdropOpacity: look.backdropOpacity })
    },

    /** A file read in (导入, or 工坊) → the saved one. */
    async importJson(json, name = '') {
      const clean = cleanPaletteFile(json)
      return add({ ...clean, name: nameOf(name) || clean.name })
    },

    async rename(id, name) {
      const list = await read()
      const one = list.find(palette => palette.id === id)
      if (!one) throw httpError(404, msg`没有这套配色`)
      one.name = nameOf(name) || one.name
      await writeJson(file, list)
      return one
    },

    async remove(id) {
      const list = await read()
      const one = list.find(palette => palette.id === id)
      if (!one) throw httpError(404, msg`没有这套配色`)
      await writeJson(file, list.filter(palette => palette.id !== id))
      if (PICTURE_FILE.test(one.backdrop)) await rm(path.join(dir, one.backdrop), { force: true })
      return { ok: true }
    },

    /**
     * 用上: its colours become the custom style; its picture (a copy) the backdrop, unless `colorsOnly`. The backdrop
     * worn before is let go as 移除 would.
     */
    async use(id, { colorsOnly = false, appearance }) {
      const one = await find(id)
      const now = (await store.getSettings()).appearance
      const change = { ...now, style: 'custom', custom: { light: one.light, dark: one.dark } }
      if (!colorsOnly && one.backdrop) {
        const buffer = await readFile(path.join(dir, one.backdrop)).catch(() => null)
        if (buffer && imageKind(buffer)) {
          const worn = await appearance.storeBackdrop(buffer)
          const saved = await store.saveSettings({ appearance: { ...change, backdropOpacity: one.backdropOpacity } }, { backdrop: worn })
          if (now.backdrop && now.backdrop !== worn) await rm(path.join(dir, now.backdrop), { force: true })
          return saved
        }
      }
      return store.saveSettings({ appearance: change })
    },

    /** 导出 / 发布: the file, its picture inside as a data URL. */
    async fileOf(id) {
      const one = await find(id)
      const picture = one.backdrop ? await readFile(path.join(dir, one.backdrop)).catch(() => null) : null
      const kind = picture ? imageKind(picture) : ''
      return {
        format: PALETTE_FORMAT,
        version: 1,
        name: one.name,
        light: one.light,
        dark: one.dark,
        ...(kind ? { backdrop: `data:${TYPES[kind]};base64,${picture.toString('base64')}`, backdropOpacity: one.backdropOpacity } : {}),
      }
    },

    /** A saved palette's picture, for the 主题 window's list. → { data, type } or null. */
    async picture(name) {
      if (!PICTURE_FILE.test(name)) return null
      const data = await readFile(path.join(dir, name)).catch(() => null)
      return data && { data, type: TYPES[name.split('.').pop()] }
    },
  }
}

// 我的主题 (plans/42): themes made here, read from a file or got from 工坊. What one is, and how it is drawn, is
// web/shared/theme-pack.js; here they are kept, worn and written to files.
//
//   <data>/themes.json             [{ id, name, ui, vn, stamp, createdAt }]  their pictures by file name
//   <data>/ui/theme-*.jpg|png|webp  the pictures, each theme its own (never shared, so one removed takes none of another's)
//
// 界面 is worn for the whole app: a copy in settings.appearance ({ style: 'theme', theme: { id, name, ui } }). 视觉小说 is worn on
// each device, as its looks are (web/game-look.js), read from here by id. A theme changed or updated keeps its id, so whoever
// wears it follows; `stamp` says it changed.
import { randomBytes } from 'node:crypto'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { APPEARANCE_DEFAULTS } from '../web/shared/appearance.js'
import { THEME_FORMAT, THEME_LIMITS, THEME_PARTS, THEME_PICTURE, cleanTheme, renamePictures, themePictures } from '../web/shared/theme-pack.js'
import { imageKind } from './appearance.mjs'
import { httpError, readJsonFile, writeJson } from './store.mjs'
import { msg } from './i18n.mjs'

const MAX_THEMES = 100
const TYPES = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' }
const DATA_URL = /^data:image\/(?:png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/
const MB = 1024 * 1024
/** A theme as it is written out: what was left as it comes (no font, no picture, a part not dressed) is left out. */
const said = value => (value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).filter(([, one]) => one !== '' && one !== null).map(([key, one]) => [key, said(one)])) : value)
const token = () => randomBytes(6).toString('hex')
const nameOf = value => String(value ?? '').trim().slice(0, THEME_LIMITS.name)

/**
 * A theme file (or what the maker sends) → { name, ui, vn, pictures: Map(name → { buffer, kind }) }, or throws in words.
 * Only pictures the theme uses are kept.
 */
export function cleanThemeFile(json) {
  if (!json || typeof json !== 'object' || json.format !== THEME_FORMAT || json.version !== 1) throw httpError(400, msg`这不是 CicaTavern 的主题文件`)
  const given = json.pictures && typeof json.pictures === 'object' ? json.pictures : {}
  const has = name => (typeof name === 'string' && Object.hasOwn(given, name) ? name : '')
  const theme = cleanTheme(json, has)
  // Reject a malformed half before replacing a worn theme or writing any pictures.
  if (Object.hasOwn(json, 'ui') && !theme?.ui) throw httpError(400, msg`「ui」要有 light 和 dark，各 12 个颜色，都写成 #rrggbb`)
  if (Object.hasOwn(json, 'vn') && !theme?.vn) throw httpError(400, msg`「vn.base」要是 plain、ink、console、bold、glass 之一`)
  for (const part of THEME_PARTS) if (json.vn?.[part] != null && !theme.vn[part]) throw httpError(400, msg`「vn.${part}」要有 fill 和 ink，写成 #rrggbb`)
  if (!theme) throw httpError(400, msg`主题文件里没有可用的内容：「界面」要有浅色和深色各 12 个颜色，「视觉小说」要写明底子`)
  const used = themePictures(theme)
  if (used.length > THEME_LIMITS.pictures) throw httpError(400, msg`主题里的图太多（最多 ${THEME_LIMITS.pictures} 张）`)
  const pictures = new Map()
  let total = 0
  for (const { name, kind } of used) {
    const match = DATA_URL.exec(String(given[name]))
    const buffer = match ? Buffer.from(match[1], 'base64') : null
    const type = buffer ? imageKind(buffer) : ''
    if (!type) throw httpError(400, msg`主题里的图「${name}」读不出来：要是 PNG、JPG 或 WebP`)
    const most = THEME_LIMITS[kind]
    if (buffer.length > most) throw httpError(400, msg`主题里的图「${name}」太大（最多 ${most / MB} MB）`)
    total += buffer.length
    pictures.set(name, { buffer, kind: type })
  }
  if (total > THEME_LIMITS.total) throw httpError(400, msg`主题里的图加起来太大（最多 ${THEME_LIMITS.total / MB} MB）`)
  return { name: nameOf(json.name) || msg`主题`, ...theme, pictures }
}

export function createThemes(store) {
  const file = path.join(store.dirs.root, 'themes.json')
  const dir = path.join(store.dirs.root, 'ui')
  const read = async () => {
    const list = await readJsonFile(file, [])
    // Checked again as it is read: a list may have come in with a backup or from another device.
    return (Array.isArray(list) ? list : []).flatMap(one => {
      const theme = typeof one?.id === 'string' && /^[\w-]{1,64}$/.test(one.id) ? cleanTheme(one, name => (THEME_PICTURE.test(String(name ?? '')) ? name : '')) : null
      return theme ? [{ id: one.id, name: nameOf(one.name) || msg`主题`, ...theme, stamp: String(one.stamp ?? '').slice(0, 40), createdAt: String(one.createdAt ?? '').slice(0, 40) }] : []
    })
  }
  const find = async id => {
    const one = (await read()).find(theme => theme.id === id)
    if (!one) throw httpError(404, msg`没有这套主题`)
    return one
  }
  const dropFiles = names => Promise.all(names.filter(name => THEME_PICTURE.test(name)).map(name => rm(path.join(dir, name), { force: true })))
  const filesOf = theme => themePictures(theme).map(one => one.name)

  // One change at a time: each reads the whole list and writes it back.
  let turn = Promise.resolve()
  const inTurn = work => {
    const mine = turn.then(work)
    turn = mine.catch(() => {})
    return mine
  }

  /** The pictures written down, and the theme with their files' names in it. */
  async function keepPictures({ ui, vn, pictures }) {
    const files = new Map()
    if (pictures.size) await mkdir(dir, { recursive: true })
    for (const [name, { buffer, kind }] of pictures) {
      const saved = `theme-${token()}.${kind}`
      await writeFile(path.join(dir, saved), buffer)
      files.set(name, saved)
    }
    return renamePictures({ ui, vn }, name => files.get(name) ?? name)
  }

  /** Who wears it goes along: the new one in its place, or the app's own style when its 界面 is gone. */
  async function follow(id, theme) {
    const look = (await store.getSettings()).appearance
    if (look.style !== 'theme' || look.theme?.id !== id) return
    const worn = theme?.ui ? { style: 'theme', theme: { id, name: theme.name, ui: theme.ui } } : { style: APPEARANCE_DEFAULTS.style, theme: null }
    await store.saveSettings({ appearance: { ...look, ...worn } })
  }

  const add = clean => inTurn(async () => {
    const list = await read()
    if (list.length >= MAX_THEMES) throw httpError(400, msg`最多存 ${MAX_THEMES} 套主题`)
    const one = { id: token(), name: clean.name, ...await keepPictures(clean), stamp: token(), createdAt: new Date().toISOString() }
    await writeJson(file, [...list, one])
    return one
  })

  const put = (id, json, name) => inTurn(async () => {
    const list = await read()
    const at = list.findIndex(theme => theme.id === id)
    if (at < 0) throw httpError(404, msg`没有这套主题`)
    const before = list[at]
    const clean = cleanThemeFile(json)
    const one = { ...before, name: nameOf(name) || clean.name, ...await keepPictures(clean), stamp: token() }
    await writeJson(file, list.map((theme, i) => (i === at ? one : theme)))
    await follow(id, one)
    await dropFiles(filesOf(before))
    return one
  })

  return {
    list: read,
    get: find,
    /** A file read in (导入, 工坊), or a new one from the maker → the saved one. */
    importJson: async (json, name = '') => {
      const clean = cleanThemeFile(json)
      return add({ ...clean, name: nameOf(name) || clean.name })
    },
    /** Changed in the maker, or a new version from 工坊: in its place. */
    replace: put,

    remove: id => inTurn(async () => {
      const list = await read()
      const one = list.find(theme => theme.id === id)
      if (!one) throw httpError(404, msg`没有这套主题`)
      await writeJson(file, list.filter(theme => theme !== one))
      await follow(id, null)
      await dropFiles(filesOf(one))
      return { ok: true }
    }),

    /** 用上 (界面): → the settings. */
    async use(id) {
      const one = await find(id)
      if (!one.ui) throw httpError(400, msg`这套主题没有「界面」这一部分`)
      const look = (await store.getSettings()).appearance
      return store.saveSettings({ appearance: { ...look, style: 'theme', theme: { id, name: one.name, ui: one.ui } } })
    },

    /** 导出 / 发布: the file, its pictures inside as data URLs, named for what they are. */
    async fileOf(id) {
      const one = await find(id)
      const pictures = {}
      const names = new Map()
      for (const { name, kind } of themePictures(one)) {
        const data = THEME_PICTURE.test(name) ? await readFile(path.join(dir, name)).catch(() => null) : null
        const type = data ? imageKind(data) : ''
        if (!type) continue
        names.set(name, `${kind}-${names.size + 1}`)
        pictures[names.get(name)] = `data:${TYPES[type]};base64,${data.toString('base64')}`
      }
      // A picture lost from the disk leaves its place empty; the rest of the theme still goes out.
      const theme = cleanTheme(renamePictures({ ui: one.ui, vn: one.vn }, name => names.get(name) ?? ''), name => name)
      return { format: THEME_FORMAT, version: 1, name: one.name, ...(theme.ui ? { ui: said(theme.ui) } : {}), ...(theme.vn ? { vn: said(theme.vn) } : {}), ...(names.size ? { pictures } : {}) }
    },

    /** → { data, type } or null. */
    async picture(name) {
      if (!THEME_PICTURE.test(name)) return null
      const data = await readFile(path.join(dir, name)).catch(() => null)
      return data && { data, type: TYPES[name.split('.').pop()] }
    },
  }
}

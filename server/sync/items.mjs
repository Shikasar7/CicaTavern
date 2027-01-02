// 多端同步 (plans/36): the data folder as items, each with a fingerprint, readable and writable whole.
// An item is what one decision is about: a card with its folder, a chat with its pictures, a book, a preset, one list
// file, the portable settings, the providers. Its description: the document (parsed JSON, merged part by part) and the
// files beside it ({ rel: { hash, size } }, rel from the data folder with '/'). Hashes of files are kept by file
// identity, size and timestamps (sync/hash-cache.json), so an unchanged folder of pictures is read once.
// Only a file that is not there (ENOENT) is absent. One that is there and cannot be read (damaged, held by another
// program) makes its item `unreadable`: left out of the run on both sides, never taken as deleted.
import { readdir, readFile, stat } from 'node:fs/promises'
import { createReadStream } from 'node:fs'
import { createHash } from 'node:crypto'
import path from 'node:path'
import { canonical, sha } from './parts.mjs'
import { mendControlChars, writeJson } from '../store.mjs'
import { unpackChat } from '../chat-form.mjs'
import { BACKDROP_FILE } from '../../web/shared/appearance.js'
import { exportProviders, withoutSecrets } from '../providers.mjs'
import { frameStorageName } from '../frame-storage.mjs'
import { chatOfData, dataKey, isPluginData } from '../plugin-data.mjs'
import { oldImageFiles, withoutOldImages } from '../draw-history.mjs'
import { DIRECT_CARD } from '../../web/shared/basic.js'
import { SHARED_MUSIC, SHARED_MUSIC_FILE } from '../../web/shared/game/sound.js'
import { AVATAR_FILE } from '../../web/shared/personas.js'

/** The kinds, in the order the page lists them; history and keys are off unless ticked. */
export const KINDS = ['cards', 'chats', 'books', 'presets', 'lists', 'settings', 'providers', 'keys', 'history']
export const DEFAULT_KINDS = ['cards', 'chats', 'books', 'presets', 'lists', 'settings']
// The order items are written in: what others point at first.
const KIND_ORDER = ['settings', 'providers', 'keys', 'books', 'presets', 'lists', 'cards', 'chats']

const SAFE_ID = /^[a-zA-Z0-9_-]{1,64}$/
const JUNK = /\.tmp$|\.bak$|\.bak-|\.bad-\d+$|\.before-|\.importing-/
const FRAME_STORAGE_FILE = /^[0-9a-f]{40}\.json$/
// The pictures of 我的配色 and 我的主题, each an item.
const OWN_PICTURE = /^(palette|theme)-[a-z0-9]{6,20}\.(jpg|png|webp)$/
const ownFile = name => OWN_PICTURE.test(name) || AVATAR_FILE.test(name) || SHARED_MUSIC_FILE.test(name)
// Not ending in a dot or a space either: to Windows programs card.json. is card.json.
const SEGMENT = /^(?!\.{1,2}$)[^\\/:*?"<>|\0-\x1f]{0,179}[^\\/:*?"<>|\0-\x1f. ]$/

// One file each, by the kind it goes with (as backup.mjs, but for three). script-permissions.json stays: what a card's
// scripts may do is asked on each device. The global scripts' three files are one item ('globals'): their lists go by
// position, so one taken without the others would switch the wrong script. workshop/sources.json stays: each device
// notes its own reads of the sources there, and the player's age and agreement are given on each.
export const REGEX_SETS = 'file:regex-sets.json'
const FILES = {
  'card-order.json': 'cards', 'group-order.json': 'cards',
  'regex.json': 'lists', 'regex-sets.json': 'lists', 'personas.json': 'lists', 'persona.json': 'lists', 'styles.json': 'lists',
  'blockwords.json': 'lists', 'prompt-library.json': 'lists', 'looks.json': 'lists', 'genre-packs.json': 'lists',
  'model-context.json': 'settings', 'palettes.json': 'settings', 'themes.json': 'settings', [SHARED_MUSIC]: 'settings',
  'voice-keys.json': 'keys', 'tts-key.json': 'keys', 'novelai.json': 'keys', 'image-keys.json': 'keys',
}
const COMFY = /^comfy-workflow(-[\w-]+)?\.json$/

// Settings by the kind they go with; never: this device's own.
const SETTINGS_OF = { presets: ['presetId', 'cardPresets', 'basic', 'vn', 'basicEdits', 'vnEdits'], books: ['globalBookIds'], providers: ['model', 'media'] }
export const LOCAL_SETTINGS = new Set(['listen', 'proxy', 'subscription', 'privacyNotice'])
const LOCAL_MEDIA = ['comfyUrl', 'sdUrl', 'ttsUrl']
const settingsKind = key => Object.keys(SETTINGS_OF).find(kind => SETTINGS_OF[kind].includes(key)) ?? 'settings'
const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value)
/** What a card is apart from where it sits: two imports of one card have the same (同一张卡导入过两次). */
export const cardSig = card => (isRecord(card) ? sha(canonical({ ...card, id: undefined, importedAt: undefined, hasAvatar: undefined })).slice(0, 32) : '')

/** The kinds as a set the rest can trust: known names; 密钥 brings 供应商. */
export function cleanKinds(list) {
  const picked = new Set((Array.isArray(list) ? list : []).filter(kind => KINDS.includes(kind)))
  if (picked.has('keys')) picked.add('providers')
  return picked
}

/** The kind and the id of an item key ('card:<id>', 'file:regex.json', 'settings'). */
export function parseKey(key) {
  const text = String(key ?? '')
  const colon = text.indexOf(':')
  return colon < 0 ? { type: text, id: '' } : { type: text.slice(0, colon), id: text.slice(colon + 1) }
}

const TYPE_KIND = { card: 'cards', draft: 'cards', frame: 'cards', chat: 'chats', book: 'books', preset: 'presets', plib: 'lists', look: 'lists', ui: 'settings', settings: 'settings', providers: 'providers', globals: 'presets' }
export function kindOfKey(key) {
  const { type, id } = parseKey(key)
  if (type === 'file') return FILES[id] ?? (COMFY.test(id) ? 'providers' : null)
  if (isPluginData(key)) return chatOfData(key) ? 'chats' : 'presets'
  // 我的头像 goes with the personas that name it.
  if (type === 'ui' && AVATAR_FILE.test(id)) return 'lists'
  return TYPE_KIND[type] ?? null
}
/** The merge rules a key's document follows (parts.mjs). */
export const docKindOf = key => ({ card: 'card', chat: 'chat', settings: 'settings', frame: 'frame', plocal: 'frame', pdata: 'rows' })[parseKey(key).type] ?? 'doc'
/** What a card's or a preset's frames keep: its key. It goes with them and comes back with them (apply.mjs). */
export function frameOf(key) {
  const { type, id } = parseKey(key)
  return type === 'card' || type === 'preset' ? `frame:${frameStorageName(type === 'card' ? id : key)}` : null
}
/** Items made of part of a file, or of several: written through their module, what is this device's own kept. */
export const isVirtual = key => ['settings', 'providers', 'globals', REGEX_SETS].includes(key) || isPluginData(key)
/** What a plugin keeps for a chat last: the chat has to be there. */
export const orderOf = key => (chatOfData(key) ? KIND_ORDER.length : KIND_ORDER.indexOf(kindOfKey(key)))

/** Whether a key is of 所有卡通用的音乐 (music.mjs): a version before 4.1.0 turns it down, so it is not offered any. */
export const isSharedMusic = key => key === `file:${SHARED_MUSIC}` || (key.startsWith('ui:') && SHARED_MUSIC_FILE.test(key.slice(3)))

/** Whether a key may name something this module reads or writes (a key from the other device is checked first). */
export function validKey(key) {
  const { type, id } = parseKey(key)
  if (['settings', 'providers', 'globals'].includes(type)) return key === type
  if (isPluginData(key)) return dataKey(key) !== null
  if (type === 'file') return Boolean(FILES[id] || COMFY.test(id))
  if (['card', 'chat', 'book', 'preset', 'draft', 'look'].includes(type)) return SAFE_ID.test(id) && !(type === 'card' && id === DIRECT_CARD)
  if (type === 'frame') return FRAME_STORAGE_FILE.test(id)
  // The background picture goes with the settings that name it.
  if (type === 'ui') return ownFile(id)
  if (type === 'plib') return SEGMENT.test(id) && !id.includes('/')
  return false
}

/** A rel path from the other device: inside the data folder, no `..`, nothing Windows refuses. */
export function safeRel(rel) {
  const parts = String(rel ?? '').split('/')
  return parts.length > 0 && parts.every(part => SEGMENT.test(part)) ? parts.join('/') : null
}

/**
 * Why an item is left out of a run: 'unreadable' (its files cannot be read now), 'workshop' (it stays on its device),
 * 'chat' (the chat it goes with cannot be read, which is said of that).
 */
export const leftOut = (code, message = code, cause) => Object.assign(new Error(message), { code, status: 409, cause })
const unreadable = error => leftOut('unreadable', error?.code ?? error?.message ?? 'unreadable', error)
/** The old pictures of a chat (抽图历史) that nothing shows: one a message still shows is in use, whatever else keeps it. */
export function oldPictures(chat) {
  const shown = new Set(Object.values(chat?.nodes ?? {}).flatMap(node => (node?.media?.images ?? []).map(image => image?.file)))
  return oldImageFiles(chat ?? {}).filter(file => !shown.has(file))
}
// <file>.bad-<time>: where the store moves a file it could not read.
const MOVED_ASIDE = /^(.+)\.bad-(\d+)$/
// A restore can preserve the size and mtime of a document, guide or picture.
// Rebuild old cache entries that don't carry the complete stamp.
const stamp = info => ({ s: info.size, m: info.mtimeMs, ino: info.ino, ctime: info.ctimeMs })
const matches = (known, info) => known && known.s === info.size && known.m === info.mtimeMs &&
  known.ino === info.ino && known.ctime === info.ctimeMs

/** A file's stat, null only when it is not there. */
async function statOrNone(file) {
  try {
    return await stat(file)
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return null
    throw unreadable(error)
  }
}
/** The names in a folder, [] only when it is not there. */
async function namesIn(dir) {
  try {
    return await readdir(dir)
  } catch (error) {
    if (error.code === 'ENOENT') return []
    throw error
  }
}

/** `aside`: a Map told of the files moved aside (rel without the .bad-<time> → the newest time). */
async function walk(dir, prefix = '', aside = null) {
  let entries
  try {
    entries = await readdir(path.join(dir, prefix), { withFileTypes: true })
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return []
    throw unreadable(error)
  }
  const files = []
  for (const entry of entries) {
    const [, moved, time] = (aside && MOVED_ASIDE.exec(entry.name)) || []
    if (moved) {
      const was = prefix ? `${prefix}/${moved}` : moved
      aside.set(was, Math.max(aside.get(was) ?? 0, Number(time)))
    }
    if (JUNK.test(entry.name)) continue
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name
    if (entry.isDirectory()) files.push(...(await walk(dir, rel, aside)))
    else if (entry.isFile()) files.push(rel)
  }
  return files
}

export function hashFile(file) {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha256')
    createReadStream(file).on('error', reject).on('data', chunk => hash.update(chunk)).on('end', () => resolve(hash.digest('hex')))
  })
}

/**
 * @param store - createStore()
 * @param options.root - the sync folder (<data>/sync)
 * @param options.owned - async () → { preset, regex, plugin: Set or Map of local ids } the workshop put in here: the
 *   player trusts their code on each device and a 下架 reaches what is installed there, so a plain copy of one must not
 *   go to another (it would run unasked and never be taken down).
 * @param options.globals - { read(owned) → the player's own global scripts and plugins as one document, or null } (plugins.mjs)
 * @param options.pluginData - createPluginData(): what plugins store. In a list only with `opts.plugins`, those both
 *   devices have (its `agree`).
 */
export function createItems(store, { root: syncRoot, owned = async () => ({}), globals = null, pluginData = null } = {}) {
  const dataRoot = store.dirs.root
  const at = rel => path.join(dataRoot, ...rel.split('/'))
  const cacheFile = path.join(syncRoot, 'hash-cache.json')
  // Files keep a stamp and a hash; documents also distinguish the history variants.
  let cache = null
  let cacheDirty = false
  let saveTimer = null
  const loadCache = async () => {
    if (cache) return cache
    try {
      const saved = JSON.parse(await readFile(cacheFile, 'utf8'))
      cache = { files: new Map(Object.entries(saved.files ?? {})), docs: new Map(Object.entries(saved.docs ?? {})) }
    } catch {
      cache = { files: new Map(), docs: new Map() }
    }
    return cache
  }
  const saveCache = () => {
    if (!cacheDirty || saveTimer) return
    saveTimer = setTimeout(async () => {
      saveTimer = null
      cacheDirty = false
      await writeJson(cacheFile, { files: Object.fromEntries(cache.files), docs: Object.fromEntries(cache.docs) }).catch(() => {})
    }, 2000)
    saveTimer.unref?.()
  }

  /** { hash, size, mtime } of a file, or null when there is none. */
  async function fileInfo(rel) {
    const info = await statOrNone(at(rel))
    if (!info?.isFile()) return null
    const { files } = await loadCache()
    const known = files.get(rel)
    const json = rel.endsWith('.json') && !/^cards\/[^/]+\/files\//.test(rel)
    if (matches(known, info) && (!json || known.j)) return { hash: known.h, size: info.size, mtime: info.mtimeMs }
    let hash
    try {
      if (json) {
        // Validate exactly the bytes that are being identified. A damaged
        // companion must not replace the readable one on the other device.
        const data = await readFile(at(rel))
        const value = JSON.parse(data.toString('utf8'))
        if (value === null || typeof value !== 'object') throw new Error('empty')
        hash = sha(data)
      } else hash = await hashFile(at(rel))
    } catch (error) {
      // Deleted since it was listed: not there. Held by another program: not known.
      if (error.code === 'ENOENT') return null
      throw unreadable(error)
    }
    files.set(rel, { ...stamp(info), h: hash, ...(json ? { j: 1 } : {}) })
    cacheDirty = true
    saveCache()
    return { hash, size: info.size, mtime: info.mtimeMs }
  }

  /** A document, read as the store reads it: control characters a power cut left in it are mended, not a damaged file. */
  const readWritten = async rel => {
    const text = await readFile(at(rel), 'utf8')
    try {
      return JSON.parse(text)
    } catch {
      const value = JSON.parse(mendControlChars(text))
      // Readable, with something gone from it: where the other device still has it whole, that one is taken.
      if (value && typeof value === 'object') mended.add(value)
      return value
    }
  }
  const mended = new WeakSet()
  /**
   * readWritten, a chat in the second form (chat-form.mjs) as the app works with it: that is what travels and what is
   * compared. One that cannot be put back together throws: left out of the sync, not taken for deleted.
   */
  const readJsonFile = async rel => {
    const value = await readWritten(rel)
    const whole = rel.startsWith('chats/') ? unpackChat(value) : value
    if (whole !== value && mended.has(value)) mended.add(whole)
    return whole
  }

  /** What a chat's document is without the pictures it keeps as old ones (抽图历史), when those stay. */
  const chatVariant = (chat, history) => (history ? chat : { ...chat, nodes: withoutOldImages(chat.nodes) })

  /** A document's hash and what the lists show of it, from the cache while its file stays as it was. */
  async function docInfo(rel, variant, read) {
    const info = await statOrNone(at(rel))
    if (!info?.isFile()) return null
    const { docs } = await loadCache()
    let known = docs.get(rel)
    if (!matches(known, info)) known = { ...stamp(info), d: {} }
    // Each variant with its own old pictures: kept once for both, the one read first decided which files the other has.
    if (!known.d[variant] || !known.old?.[variant]) {
      let value
      try {
        value = await readJsonFile(rel)
      } catch (error) {
        if (error.code === 'ENOENT') return null
        throw unreadable(error)
      }
      // A file of zero bytes mends to nothing: damaged, not an empty chat.
      if (value === null || typeof value !== 'object') throw unreadable(new Error('empty'))
      const shown = read(value)
      known.d[variant] = sha(canonical(shown.doc))
      known.label = shown.label ?? ''
      if (shown.cardId !== undefined) known.cardId = shown.cardId
      known.old = { ...known.old, [variant]: shown.old ?? [] }
      if (shown.updatedAt) known.updatedAt = shown.updatedAt
      if (shown.sig) known.sig = shown.sig
      known.mended = mended.has(value)
      docs.set(rel, known)
      cacheDirty = true
      saveCache()
    }
    return { hash: known.d[variant], label: known.label ?? '', cardId: known.cardId, old: known.old[variant], updatedAt: known.updatedAt, sig: known.sig, mended: known.mended === true, mtime: info.mtimeMs }
  }

  // ─── What each type of item holds ──────────────────────────────────

  const portableSettings = (settings, kinds, ids = {}) => {
    const out = {}
    for (const [key, value] of Object.entries(settings)) {
      if (LOCAL_SETTINGS.has(key) || !kinds.has(settingsKind(key))) continue
      out[key] = value
    }
    // A preset from the workshop is not on the other device: new chats there keep to the one picked there.
    if (ids.preset?.has(out.presetId)) delete out.presetId
    // Nor does a card's new chats' pick of one (apply.mjs keeps those of the device written to).
    if (isRecord(out.cardPresets)) out.cardPresets = Object.fromEntries(Object.entries(out.cardPresets).filter(([, presetId]) => !ids.preset?.has(presetId)))
    if (isRecord(out.media)) out.media = Object.fromEntries(Object.entries(out.media).filter(([key]) => !LOCAL_MEDIA.includes(key)))
    return out
  }
  const portableProviders = async keys => {
    const { archive } = exportProviders((await store.getProviders()).filter(p => !p.local), '')
    return { providers: keys ? archive.providers : archive.providers.map(withoutSecrets) }
  }

  /** The 正则集 of the player's own; the workshop's stay on the device they were installed on. */
  const portableSets = async ids => ({ sets: (await store.getRegexSets()).filter(set => !ids.regex?.has(set.id)) })

  const readCard = card => ({ doc: card, label: String(card?.name ?? ''), sig: cardSig(card) })
  const readPreset = preset => ({ doc: preset, label: String(preset?.name ?? '') })
  const readChat = history => chat => ({ doc: chatVariant(chat, history), label: String(chat?.title ?? ''), cardId: String(chat?.cardId ?? ''), old: history ? [] : oldPictures(chat), updatedAt: String(chat?.updatedAt ?? '') })
  const chatVariantName = history => (history ? 'full' : 'stripped')
  /** Whose frames keep it (frame-storage.mjs `owner`), by name; '' when that is not here. */
  async function ownerName(owner) {
    const [, type, id] = /^(preset|plugin|global):(.*)$/s.exec(owner) ?? ['', 'card', owner]
    if (type === 'global') return id
    if (type === 'plugin') return String((await store.getGlobalScripts()).plugins?.find(one => one.id === id)?.name ?? '')
    if (!SAFE_ID.test(id)) return ''
    return (await (type === 'card' ? docInfo(`cards/${id}/card.json`, 'full', readCard) : docInfo(`presets/${id}.json`, 'full', readPreset)))?.label ?? ''
  }

  /**
   * An item's files and document: { kind, docRel, virtual, files: [rel], read(value) } where `read` gives { doc, label,
   * cardId, old }. Null when the key names nothing this device could hold.
   */
  async function layout(key, opts) {
    const { type, id } = parseKey(key)
    const history = opts.kinds.has('history')
    switch (type) {
      case 'card': {
        const aside = new Map()
        // Nor the paragraph a novel is read at (novel-vn.mjs): scrolling on two devices is no conflict between two cards.
        const ours = rel => rel !== 'card.json' && rel !== 'novel/place.json' && (history || !(rel === 'history.json' || rel.startsWith('history/') || rel.startsWith('history-')))
        const files = (await walk(at(`cards/${id}`), '', aside)).filter(ours)
        return { docRel: `cards/${id}/card.json`, files: files.map(rel => `cards/${id}/${rel}`), aside: [...aside].filter(([rel]) => ours(rel)).map(([rel, time]) => [`cards/${id}/${rel}`, time]), read: readCard }
      }
      case 'draft': {
        const files = (await walk(at('forge'))).filter(rel => rel.split('/')[0].split('.')[0] === id && (history || !/\.history\//.test(rel)))
        return { docRel: null, files: files.map(rel => `forge/${rel}`), label: async () => {
          const draft = await readJsonFile(`forge/${id}.json`).catch(() => null)
          return String(draft?.card?.name ?? draft?.name ?? '')
        } }
      }
      case 'frame': {
        // A workshop plugin has another id on each device: nothing there would read what this one's keeps.
        const ids = opts.owned ?? (await owned())
        if ([...(ids.plugin?.keys() ?? [])].some(plugin => frameStorageName(`plugin:${plugin}`) === id)) throw leftOut('workshop')
        // `variant`: 4.0.0's hash cache has it as 'full', without the owner.
        return { docRel: `frame-storage/${id}`, files: [], variant: 'owner', read: value => ({ doc: value, label: String(value?.owner ?? '') }), label: owner => ownerName(owner).catch(() => '') }
      }
      case 'chat': {
        const media = (await walk(at(`media/${id}`))).map(rel => `media/${id}/${rel}`)
        const guide = (await statOrNone(at(`guides/${id}.json`))) ? [`guides/${id}.json`] : []
        return {
          docRel: `chats/${id}.json`,
          variant: chatVariantName(history),
          files: [...guide, ...media],
          aside: guide.length ? [] : await asideOf(`guides/${id}.json`, opts),
          read: readChat(history),
          // The pictures kept as old ones stay behind (their names are in the document's cache entry).
          dropOld: true,
        }
      }
      case 'book':
        return { docRel: `worldbooks/${id}.json`, files: [], read: book => ({ doc: book, label: String(book?.name ?? '') }) }
      case 'preset': {
        const ids = opts.owned ?? (await owned())
        if (ids.preset?.has(id)) throw leftOut('workshop')
        const scripts = (await statOrNone(at(`preset-scripts/${id}.json`))) ? [`preset-scripts/${id}.json`] : []
        return { docRel: `presets/${id}.json`, files: scripts, aside: scripts.length ? [] : await asideOf(`preset-scripts/${id}.json`, opts), read: readPreset }
      }
      case 'file':
        if (key === REGEX_SETS) return { virtual: true, realFiles: [id], files: [], label: async () => id }
        return { docRel: id, files: [], read: value => ({ doc: value, label: id }) }
      case 'plib':
        return { docRel: null, files: [`prompt-library/${id}`], label: async () => id }
      case 'look':
        return { docRel: null, files: (await walk(at(`looks/${id}`))).map(rel => `looks/${id}/${rel}`), label: async () => id }
      case 'ui':
        return { docRel: null, files: [`ui/${id}`], label: async () => id }
      case 'settings': {
        // The background picture goes with the settings that name it: apart from them, the other device had a picture
        // nothing named, took that for a deletion and deleted it on the one that set it.
        const backdrop = (await store.getSettings()).appearance?.backdrop
        return { virtual: true, realFiles: ['settings.json'], files: BACKDROP_FILE.test(String(backdrop ?? '')) ? [`ui/${backdrop}`] : [], label: async () => '' }
      }
      case 'globals':
        return { virtual: true, realFiles: ['global-scripts.json', 'global-scripts-text.json'], files: [], label: async () => '' }
      case 'providers':
        return { virtual: true, realFiles: ['providers.json'], files: [], label: async () => '' }
      default:
        return null
    }
  }

  /** When a file beside its document was moved aside: [[rel, time]] or []. `opts.folders` keeps the folders read for a whole list. */
  async function asideOf(rel, opts) {
    const [dir, name] = rel.split('/')
    const names = opts.folders?.get(dir) ?? (await namesIn(at(dir)))
    opts.folders?.set(dir, names)
    const times = names.map(one => MOVED_ASIDE.exec(one)).filter(found => found?.[1] === name).map(found => Number(found[2]))
    return times.length ? [[rel, Math.max(...times)]] : []
  }

  async function virtualDoc(key, opts) {
    if (key === 'providers') return portableProviders(opts.kinds.has('keys'))
    const ids = opts.owned ?? (await owned())
    if (key === 'settings') return portableSettings(await store.getSettings(), opts.kinds, ids)
    if (key === REGEX_SETS) return portableSets(ids)
    if (key === 'globals') return (await globals?.read(ids)) ?? null
    return null
  }
  /** Nothing of the player's own to sync in it (a new device's): none, so there is nothing to choose between. */
  const emptyDoc = (key, doc) => !doc || (key === 'providers' && !doc.providers.length) || (key === REGEX_SETS && !doc.sets.length) || (key === 'globals' && !doc.scripts.length && !doc.plugins.length)

  const fpOf = (docHash, files) => sha(canonical({ d: docHash, f: Object.fromEntries(Object.entries(files).map(([rel, info]) => [rel, info.hash])) })).slice(0, 32)

  /** What a plugin keeps (plugin-data.mjs), as describe() gives an item; what goes with a chat only where that is. */
  async function describeData(key, opts) {
    const kept = await pluginData?.look(key, opts.here).catch(error => {
      throw unreadable(error)
    })
    if (!kept) return null
    const history = opts.kinds.has('history')
    const chat = kept.chat && await docInfo(`chats/${kept.chat}.json`, chatVariantName(history), readChat(history)).catch(error => {
      throw leftOut('chat', error.message, error)
    })
    if (kept.chat && !chat) return null
    return { key, kind: kindOfKey(key), label: chat ? `${kept.label} · ${chat.label}` : kept.label, at: kept.at, fp: fpOf(kept.hash, {}), docHash: kept.hash, files: {}, ...(chat ? { cardId: chat.cardId } : {}), lost: {}, docRel: null, real: [] }
  }

  /**
   * One item as it is here: { key, kind, label, at, fp, docHash, files: { rel: { hash, size } }, cardId?, of?, real: [rel] }
   * (`of`: what keeps it, of a store that is no card's: 'preset', 'plugin' or 'global')
   * or null when this device has none of it. Throws leftOut when it has, and it cannot be read or stays here.
   */
  async function describe(key, opts) {
    if (!validKey(key)) return null
    if (isPluginData(key)) return describeData(key, opts)
    const shape = await layout(key, opts)
    if (!shape) return null
    let docHash = null
    let label = ''
    let cardId
    let of
    let mtime = 0
    let old = new Set()
    let updatedAt
    let sig
    let patched = false
    if (shape.virtual) {
      let doc
      try {
        doc = await virtualDoc(key, opts)
      } catch (error) {
        throw unreadable(error)
      }
      if (emptyDoc(key, doc)) return null
      docHash = sha(canonical(doc))
    } else if (shape.docRel) {
      const info = await docInfo(shape.docRel, shape.variant ?? 'full', shape.read)
      if (!info) return null
      docHash = info.hash
      label = info.label
      cardId = info.cardId
      mtime = info.mtime
      old = new Set(info.old)
      updatedAt = info.updatedAt
      sig = info.sig
      patched = info.mended
    }
    const files = {}
    for (const rel of shape.files) {
      if (shape.dropOld && old.has(rel.split('/').slice(2).join('/'))) continue
      const info = await fileInfo(rel)
      if (!info) continue
      files[rel] = { hash: info.hash, size: info.size }
      mtime = Math.max(mtime, info.mtime)
    }
    if (!shape.virtual && !shape.docRel && !Object.keys(files).length) return null
    if (key.startsWith('frame:')) of = /^(preset|plugin|global):/.exec(label)?.[1]
    if (shape.label) label = await shape.label(label)
    if (shape.virtual) mtime = Math.max(0, ...(await Promise.all(shape.realFiles.map(async rel => (await statOrNone(at(rel)))?.mtimeMs ?? 0))))
    const fp = fpOf(docHash, files)
    // Files this item had that were moved aside as damaged: { rel: when }.
    const lost = Object.fromEntries((shape.aside ?? []).filter(([rel]) => !files[rel]))
    const when = updatedAt && !Number.isNaN(Date.parse(updatedAt)) ? Date.parse(updatedAt) : Math.round(mtime)
    return { key, kind: kindOfKey(key), label, at: when, fp, docHash, files, ...(cardId !== undefined ? { cardId } : {}), ...(of ? { of } : {}), ...(sig ? { sig } : {}), ...(patched ? { mended: true } : {}), lost, docRel: shape.docRel ?? null, real: shape.virtual ? [...shape.realFiles, ...Object.keys(files)] : [...(shape.docRel ? [shape.docRel] : []), ...Object.keys(files)] }
  }

  /** The keys of every item of the ticked kinds this device has (unchecked: describe() decides). */
  async function keys(opts) {
    const out = []
    const kinds = opts.kinds
    // A folder that cannot be listed stops the sync: taken as empty, everything in it would count as deleted.
    const names = async dir => (await namesIn(at(dir))).filter(name => !JUNK.test(name))
    if (kinds.has('cards')) {
      for (const id of await names('cards')) if (SAFE_ID.test(id) && id !== DIRECT_CARD) out.push(`card:${id}`)
      const drafts = new Set((await names('forge')).map(name => name.split('.')[0]).filter(id => SAFE_ID.test(id)))
      for (const id of drafts) out.push(`draft:${id}`)
      for (const name of await names('frame-storage')) if (FRAME_STORAGE_FILE.test(name)) out.push(`frame:${name}`)
    }
    if (kinds.has('chats')) for (const name of await names('chats')) if (name.endsWith('.json') && SAFE_ID.test(name.slice(0, -5))) out.push(`chat:${name.slice(0, -5)}`)
    if (kinds.has('books')) for (const name of await names('worldbooks')) if (name.endsWith('.json') && SAFE_ID.test(name.slice(0, -5))) out.push(`book:${name.slice(0, -5)}`)
    if (kinds.has('presets')) {
      for (const name of await names('presets')) if (name.endsWith('.json') && SAFE_ID.test(name.slice(0, -5))) out.push(`preset:${name.slice(0, -5)}`)
      out.push('globals')
    }
    if (kinds.has('lists')) {
      for (const name of await names('prompt-library')) if (SEGMENT.test(name)) out.push(`plib:${name}`)
      for (const id of await names('looks')) if (SAFE_ID.test(id)) out.push(`look:${id}`)
      for (const name of await names('ui')) if (AVATAR_FILE.test(name)) out.push(`ui:${name}`)
    }
    if (kinds.has('settings')) {
      out.push('settings')
      for (const name of await names('ui')) if (OWN_PICTURE.test(name) || SHARED_MUSIC_FILE.test(name)) out.push(`ui:${name}`)
    }
    if (kinds.has('providers')) {
      out.push('providers')
      for (const name of await names('.')) if (COMFY.test(name)) out.push(`file:${name}`)
    }
    for (const [name, kind] of Object.entries(FILES)) if (kinds.has(kind)) out.push(`file:${name}`)
    return out
  }

  /**
   * Every item of the ticked kinds: { items: Map(key → description), skip: Map(key → why it is left out: leftOut, or
   * 'scope': here, but not of the cards synced) }.
   * `cards`: only these cards and what is theirs (null: all; inScope). `only`: only these keys. `opts.plugins`: createItems.
   */
  async function list(opts, { cards = null, only = null } = {}) {
    const out = new Map()
    const skip = new Map()
    const data = opts.plugins ? await pluginData.keys(opts.plugins) : { keys: [], damaged: [] }
    const wanted = (only ?? [...(await keys(opts)), ...data.keys]).filter(key => kindOfKey(key) && opts.kinds.has(kindOfKey(key)))
    if (opts.kinds.has('presets') || opts.kinds.has('chats')) for (const key of data.damaged) skip.set(key, 'unreadable')
    // Asked once for all of them.
    const ids = await owned()
    const all = { ...opts, owned: ids, here: data.plugins, folders: new Map() }
    // Its localStorage goes under a name both devices know, not as a file named by its id here.
    if (opts.plugins) all.owned = { ...ids, plugin: new Map([...(ids.plugin ?? []), ...(await pluginData.localIds(opts.plugins)).map(id => [id, ''])]) }
    for (const key of wanted) {
      let item
      try {
        item = await describe(key, all)
      } catch (error) {
        skip.set(key, ['workshop', 'chat'].includes(error.code) ? error.code : 'unreadable')
        continue
      }
      if (!item) continue
      if (!inScope(cards, key, item, opts.kinds)) {
        skip.set(key, 'scope')
        continue
      }
      out.set(key, item)
    }
    return { items: out, skip }
  }
  /**
   * Whether an item goes when only `cards` are synced (null: all): those cards, their chats, what a plugin keeps for one,
   * what their frames keep. What a preset's or a plugin's frames keep goes with 预设和脚本 (`kinds`). Cards being written,
   * and the order of the list, are of no chosen card. `item`: null where it is not here; a store then is taken by its name.
   */
  function inScope(cards, key, item, kinds) {
    if (!cards) return true
    const { type, id } = parseKey(key)
    if (type === 'card') return cards.has(id)
    if (type === 'chat' || chatOfData(key)) return cards.has(String(item?.cardId ?? ''))
    if (type === 'frame') return item?.of ? kinds.has('presets') : [...cards].some(card => frameOf(`card:${card}`) === key)
    return kindOfKey(key) !== 'cards'
  }

  /**
   * Whether an item that is not here was lost rather than deleted: the store moves a document it cannot read aside to
   * <file>.bad-<time>. One moved since `since` (when the two last agreed on it) comes back from the other device; an
   * older one says nothing of a deletion made after it.
   */
  async function damaged(key, since = 0) {
    const { type, id } = parseKey(key)
    const rel = { card: `cards/${id}/card.json`, chat: `chats/${id}.json`, book: `worldbooks/${id}.json`, preset: `presets/${id}.json`, file: id }[type]
    if (!rel || !validKey(key) || (await statOrNone(at(rel)))) return false
    const name = rel.split('/').pop()
    return (await namesIn(path.dirname(at(rel)))).some(one => one.startsWith(`${name}.bad-`) && Number(one.slice(name.length + 5)) > since)
  }
  /**
   * Files of an item that are here again after they were moved or mended as damaged since `since`: the app wrote them
   * anew from what it could read (a 存档 list of one, where there were twelve). Their paths.
   */
  async function rewritten(item, since) {
    const out = []
    const folders = new Map()
    for (const rel of [...(item.docRel ? [item.docRel] : []), ...Object.keys(item.files).filter(one => one.endsWith('.json'))]) {
      const dir = path.dirname(at(rel))
      if (!folders.has(dir)) folders.set(dir, await namesIn(dir))
      if (folders.get(dir).some(name => MOVED_ASIDE.exec(name)?.[1] === path.basename(rel) && Number(MOVED_ASIDE.exec(name)[2]) > since)) out.push(rel)
    }
    return out
  }
  /** Every document moved aside and not back: its keys. One this device has no base for is only found this way. */
  async function movedAside(opts) {
    const out = new Set()
    for (const [dir, type, kind] of [['chats', 'chat', 'chats'], ['worldbooks', 'book', 'books'], ['presets', 'preset', 'presets']]) {
      if (!opts.kinds.has(kind)) continue
      const names = await namesIn(at(dir))
      for (const name of names) {
        const was = MOVED_ASIDE.exec(name)?.[1]
        if (was?.endsWith('.json') && !names.includes(was)) out.add(`${type}:${was.slice(0, -5)}`)
      }
    }
    for (const name of Object.keys(FILES)) if (opts.kinds.has(FILES[name]) && (await damaged(`file:${name}`))) out.add(`file:${name}`)
    if (opts.kinds.has('cards')) for (const id of await namesIn(at('cards'))) if (SAFE_ID.test(id) && (await damaged(`card:${id}`))) out.add(`card:${id}`)
    return [...out].filter(validKey)
  }

  /** The document of an item as it travels (parsed; a chat without its old pictures when those stay). */
  async function readDoc(key, opts) {
    if (isPluginData(key)) {
      return pluginData ? pluginData.read(key).catch(error => {
        throw unreadable(error)
      }) : null
    }
    const shape = await layout(key, opts)
    if (!shape) return null
    if (shape.virtual) return virtualDoc(key, opts)
    if (!shape.docRel) return null
    try {
      return shape.read(await readJsonFile(shape.docRel)).doc
    } catch (error) {
      if (error.code === 'ENOENT') return null
      throw unreadable(error)
    }
  }

  /**
   * An item and its document as of one moment: { item, doc } (item null: not here). Looked at and then read, a chat saved
   * in between went over with a picture the list of its files did not have.
   */
  async function readWhole(key, opts) {
    for (let tries = 0; ; tries++) {
      const item = await describe(key, opts)
      const doc = item ? await readDoc(key, opts) : null
      if (!item || item.docHash === null || (doc && sha(canonical(doc)) === item.docHash)) return { item, doc }
      if (tries >= 4) throw leftOut('changing', 'changing')
    }
  }

  /** The hash of an item's document as it is now: asked right before it is written over. */
  async function docHashNow(key, opts) {
    const doc = await readDoc(key, opts)
    return doc === null || (isVirtual(key) && emptyDoc(key, doc)) ? null : sha(canonical(doc))
  }

  /** The portable settings of a device that never changed one (the base of a first sync). */
  const defaultSettings = kinds => portableSettings(store.settingsFrom({}), kinds)

  return { describe, list, keys, damaged, rewritten, movedAside, inScope, readDoc, readWhole, docHashNow, at, fileInfo, defaultSettings, flush: async () => {
    if (saveTimer) {
      clearTimeout(saveTimer)
      saveTimer = null
    }
    if (cache && cacheDirty) {
      cacheDirty = false
      await writeJson(cacheFile, { files: Object.fromEntries(cache.files), docs: Object.fromEntries(cache.docs) })
    }
  }, forget: rel => {
    cache?.files.delete(rel)
    cache?.docs.delete(rel)
  }, LOCAL_MEDIA }
}


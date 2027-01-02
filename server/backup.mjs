// 备份与换设备 (设置 → 更多): everything movable in the data folder as one zip, by kind, and that zip merged into
// another device's data. The zip mirrors the folder under data/ (cards/<id>/…, chats/<id>.json, media/<chatId>/…),
// with cicatavern-backup.json saying what it holds. What stays on the device that has it: the access token, logs,
// the 朗读 cache, Codex's workspace, the proxy and listen settings, the local ComfyUI / SD / voice bridge addresses,
// and providers on this machine's own address (exportProviders). Keys go only when asked for.
//
// With a passphrase the keys go locked (sealed.mjs): the rest is as if they had not been ticked, and data/sealed/keys.json
// has the files they would have been in. It is in a folder of its own, and the manifest's `include` says nothing of it, so
// an app older than 4.0.1 counts it as a file it does not know and takes everything else.
//
// 扩展 (server/extensions.mjs) go as a kind of their own, code and all, and come back switched off on every device.
//
// Import merges: what is not here is added under its own id (so a chat still finds its card, a card its books);
// what is here already is kept or replaced, as the player chose once for all of it. A unit that fails (one card,
// one chat) is reported and the rest go on. Each unit is written beside its place and moved in whole.
//
// The text snapshot (exportText, restoreText: what an extension's 退回 goes by, server/extensions.mjs) is another thing in
// the same clothes: for this device only, the words of everything and none of its pictures, sound or keys. Going back to
// one writes file by file what it has and takes nothing away: a card's or chat's pictures stay where they are, and so
// does all that was made since.
import { mkdir, open, readdir, readFile, rename, rm, rmdir, stat, utimes, writeFile } from 'node:fs/promises'
import { createWriteStream } from 'node:fs'
import path from 'node:path'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { checkedStorage } from './plugin-storage.mjs'
import { frameStorageName } from './frame-storage.mjs'
import { createZipWriter, openZipFile } from './backup-zip.mjs'
import { createStore, renameOver, writeJson } from './store.mjs'
import { exportProviders, hasSecrets, importProviders, keyless, PROVIDERS_FORMAT, withKeyOf, withOwnSecrets, withoutSecrets } from './providers.mjs'
import { cleanPassphrase, seal, unseal } from './sealed.mjs'
import { pictureMark, rawOfPicture, withoutCard, writeCardPng } from './cards.mjs'
import { oldImageFiles, withoutOldImages } from './draw-history.mjs'
import { unpackChat, ancestorOrder } from './chat-form.mjs'
import { msg } from './i18n.mjs'
import { guideFor } from './guide-session.mjs'
import { mediaDigest, restoreSnapshot, restoreChat } from './chat-restore.mjs'
import { DIRECT_CARD, isBuiltinPreset } from '../web/shared/basic.js'
import { cleanMedia } from './media.mjs'
import { SHARED_MUSIC, SHARED_MUSIC_FILE } from '../web/shared/game/sound.js'
import { AVATAR_FILE, cleanList, keepAvatars } from '../web/shared/personas.js'
import { THEME_PICTURE, cleanTheme, themePictures } from '../web/shared/theme-pack.js'

export const BACKUP_FORMAT = 'cicatavern-backup'
export const BACKUP_MANIFEST = 'cicatavern-backup.json'
const VERSION = 1

/** The kinds, in the order the window lists them. history and keys are off unless ticked. */
export const CATEGORIES = ['cards', 'chats', 'history', 'books', 'presets', 'lists', 'settings', 'providers', 'keys', 'usage', 'extensions']
export const DEFAULT_OFF = new Set(['history', 'keys'])

// What the text snapshot has: all but the keys and the bill (the old pictures' lists come with their cards).
const TEXT_KINDS = ['cards', 'chats', 'books', 'presets', 'lists', 'settings', 'providers']
const TEXT_FILE = /\.(json|txt)$/i
// A card's files and pictures stay with their lists, even when rolling back to an older snapshot.
const CARD_ASSETS = /^(files|images)(\.json$|\/)/
// In it only: the card JSON inside a card's picture (Tavern Helper scripts and what else card.json does not keep), and
// the 剧本 being written, which no backup takes.
const CARD_TEXT = 'card-text'
const PLOT_DRAFTS = 'plot-drafts'

const SAFE_ID = /^[a-zA-Z0-9_-]{1,64}$/
// Leftovers of earlier writes and hand repairs: never moved.
const JUNK = /\.tmp$|\.bak$|\.bak-|\.bad-\d+$|\.before-|\.importing-/
// A path segment a zip may name: no separators, no `..`, nothing Windows refuses.
const SEGMENT = /^(?!\.{1,2}$)[^\\/:*?"<>|\0-\x1f]{1,180}$/
const KEY_FILES = ['voice-keys.json', 'tts-key.json', 'novelai.json', 'image-keys.json']
const SEALED_KEYS = 'data/sealed/keys.json'
// 全局脚本 (store.getGlobalScripts): the list, then their text, then the pages of the plugins among them (plugins.mjs).
const GLOBAL_SCRIPT_FILES = ['global-scripts.json', 'global-scripts-text.json', 'plugin-pages.json']
const LIST_FILES = { persona: 'personas.json', style: 'styles.json' }
// A frame storage file (frame-storage.mjs fileName), a palette's background picture (palettes.mjs keepPicture).
const FRAME_STORAGE_FILE = /^(?:batch-)?[0-9a-f]{40}\.json$/
const PALETTE_PICTURE = /^palette-[a-z0-9]{6,20}\.(jpg|png|webp)$/
const ownPicture = name => PALETTE_PICTURE.test(name) || THEME_PICTURE.test(name)

// Settings by the kind they move with. Never: listen, proxy, subscription, privacyNotice (this device's own).
const SETTINGS_OF = {
  presets: ['presetId', 'basic', 'vn', 'basicEdits', 'vnEdits'],
  books: ['globalBookIds'],
  providers: ['model', 'media'],
}
const LOCAL_SETTINGS = new Set(['listen', 'proxy', 'subscription', 'privacyNotice'])
// 配图 and 朗读 settings that name this machine's own services.
const LOCAL_MEDIA = ['comfyUrl', 'sdUrl', 'ttsUrl']

const settingsKind = key => Object.keys(SETTINGS_OF).find(kind => SETTINGS_OF[kind].includes(key)) ?? 'settings'
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value)

/** Every file under `dir`, as paths relative to it with '/' ([] when there is no such folder). */
async function walk(dir, prefix = '') {
  let entries
  try {
    entries = await readdir(path.join(dir, prefix), { withFileTypes: true })
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return []
    throw error
  }
  const files = []
  for (const entry of entries) {
    if (JUNK.test(entry.name)) continue
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name
    if (entry.isDirectory()) files.push(...(await walk(dir, rel)))
    else if (entry.isFile()) files.push(rel)
  }
  return files
}

const sizeOf = async file => (await stat(file).catch(() => null))?.size ?? 0
const readJsonOr = async (file, fallback) => {
  try {
    return JSON.parse(await readFile(file, 'utf8'))
  } catch {
    return fallback
  }
}
// The chat will refer to these files once its own rename succeeds. Do not
// replace a working unit if a delayed write error surfaces at flush time.
async function flushCompanion(file) {
  const handle = await open(file, 'r+')
  try { await handle.sync() } finally { await handle.close() }
}

const CHAT_ENTRY_LIMIT = 64 * 1024 * 1024
function checkedChat(saved, id) {
  const chat = unpackChat(saved)
  if (!isRecord(chat) || !isRecord(chat.nodes) || (chat.id && chat.id !== id) || typeof chat.updatedAt !== 'string') throw new Error('not a chat')
  // Older files sometimes omit the root's parent or an id that
  // the containing key supplies. Validate links without rewriting.
  ancestorOrder(Object.fromEntries(Object.entries(chat.nodes).map(([key, node]) => {
    if (!isRecord(node)) throw new Error('not a floor')
    return [key, { id: node.id ?? key, parent: node.parent ?? null }]
  })))
  return chat
}

function portableEntry(label, value) {
  const text = JSON.stringify(value)
  const excess = Buffer.byteLength(text) - CHAT_ENTRY_LIMIT
  if (excess > 0) throw Object.assign(new Error(msg`对话「${label}」展开后超过备份导入上限 64 MiB，超出 ${excess} 字节。请保留原文件，未导出备份。`), { status: 413 })
  return text
}
const chatValue = (chat, history) => (history ? chat : { ...chat, nodes: withoutOldImages(chat.nodes) })
function portableChat(chat, history) {
  return portableEntry(chat.title || chat.id, chatValue(chat, history))
}
/** A chat as it goes in a backup, and by how many bytes it is past what an import reads (CHAT_ENTRY_LIMIT): { text, excess }. */
function chatEntry(chat, history) {
  const text = JSON.stringify(chatValue(chat, history))
  return { text, excess: Buffer.byteLength(text) - CHAT_ENTRY_LIMIT }
}
async function portableGuide(file, id, localChats) {
  const raw = await readFile(file)
  let session
  try { session = JSON.parse(raw.toString('utf8')) } catch { /* guideFor reports an incomplete guide */ }
  // A legacy sync copy can still name its original. Never trust that
  // embedded ID as a path. An unknown owner fails preflight, as in 3.2.2.
  if (localChats && session?.chatId && session.chatId !== id && !localChats.has(session.chatId)) {
    throw Object.assign(new Error(msg`备份里的剧情向导记录与对话不符，未替换。`), { status: 409 })
  }
  return { text: portableEntry(id, guideFor(id, session)), snapshot: digest(raw) }
}
/** The preview is bounded. Whether a guide was omitted must be checked against the entire manifest. */
const omissions = manifest => (Array.isArray(manifest.left) ? manifest.left : []).filter(item => isRecord(item) && ['chats', 'guides'].includes(item.kind) && typeof item.id === 'string' && SAFE_ID.test(item.id))
const leftIn = manifest => omissions(manifest).slice(0, 200)
  .map(item => ({ kind: item.kind, id: String(item.id ?? '').slice(0, 80), title: String(item.title ?? '').slice(0, 200), reason: item.reason === 'large' ? 'large' : 'unreadable' }))
const digest = text => createHash('sha256').update(text).digest('hex')
const exists = async file => Boolean(await stat(file).catch(() => null))

/** The names of the providers among `list` with a key in them, in whatever field. */
const namesWithKeys = list => list.filter(hasSecrets).map(p => String(p.name ?? p.id))

/** The ticked kinds as a set the rest can trust: known names only; 密钥 brings 供应商 (the keys are theirs). */
export function cleanInclude(include) {
  const picked = new Set((Array.isArray(include) ? include : []).filter(key => CATEGORIES.includes(key)))
  if (picked.has('keys')) picked.add('providers')
  return picked
}

/**
 * @param store - createStore()
 * @param info - { version, edition, platform }: what the manifest says the zip came from; storeOptions, the store's
 *   own ({ subscription, lan }), so this device's defaults are known; extensions, createExtensions() where there are any.
 */
export function createBackup(store, { version = '0.0.0', edition = '', platform = process.platform, storeOptions = {}, chatBusy = () => false, extensions = null } = {}) {
  const root = store.dirs.root
  const at = (...parts) => path.join(root, ...parts)

  // Use the same projection for the estimate, preflight and download.
  // A broken story still counts in the estimate. Exporting, one that cannot go (it cannot be read, or it is past what an
  // import takes) stays out with its pictures and is put in `left`: one chat must not keep the rest from a backup. Its
  // file here is not touched. A 剧情向导 record that cannot go stays out alone; its chat goes.
  async function visitChats(picked, visit, left = []) {
    const ids = new Set((await readdir(store.dirs.chats))
      .filter(name => name.endsWith('.json') && SAFE_ID.test(name.slice(0, -5)))
      .map(name => name.slice(0, -5)).sort())
    for (const id of ids) {
      const name = id + '.json'
      let chat
      try {
        chat = checkedChat(await readJsonOr(at('chats', name), null), id)
      } catch {
        if (picked) {
          left.push({ kind: 'chats', id, title: '', reason: 'unreadable' })
          continue
        }
      }
      let text = null
      if (picked) {
        const entry = chatEntry(chat, picked.has('history'))
        if (entry.excess > 0) {
          left.push({ kind: 'chats', id, title: String(chat.title ?? ''), reason: 'large', excess: entry.excess })
          continue
        }
        text = entry.text
      }
      const file = at('guides', name)
      const info = await stat(file).catch(error => {
        if (error.code !== 'ENOENT') throw error
        return null
      })
      let guide
      if (info) {
        let snapshot = null
        if (picked) snapshot = await portableGuide(file, id, ids).then(kept => kept.snapshot, () => {
          left.push({ kind: 'guides', id, title: String(chat.title ?? ''), reason: 'unreadable' })
          return null
        })
        if (!picked || snapshot) guide = { unit: id, guideId: id, snapshot, bytes: info.size }
      }
      if (visit) await visit(id, name, chat, text, guide)
    }
    return left
  }

  /**
   * What would go, by kind: { kind: [{ name (in the zip), file, bytes, strip? }] } (strip: a chat whose old pictures,
   * 抽图历史, come out of its file when they stay behind), plus the providers left out for their address.
   */
  async function plan(picked = null, { text = false } = {}) {
    const files = Object.fromEntries(CATEGORIES.map(kind => [kind, []]))
    const items = { cards: [], chats: [], books: [], presets: [] }
    const add = async (kind, rel, extra = {}) => {
      if (text && !TEXT_FILE.test(rel)) return
      const file = at(...rel.split('/'))
      const bytes = extra.bytes ?? (await sizeOf(file))
      files[kind].push({ name: `data/${rel}`, file, bytes, ...extra })
    }
    const rootFile = async (kind, name) => {
      if (await exists(at(name))) await add(kind, name)
    }

    // 角色卡: each card's folder; its 抽图历史 apart.
    for (const id of (await readdir(store.dirs.cards).catch(() => [])).filter(name => SAFE_ID.test(name)).sort()) {
      const card = await readJsonOr(at('cards', id, 'card.json'), null)
      if (!card) continue
      if (!card.direct) items.cards.push({ id, name: String(card.name ?? '') })
      for (const rel of await walk(at('cards', id))) {
        if (text && CARD_ASSETS.test(rel)) continue
        const old = !text && (rel === 'history.json' || rel.startsWith('history/'))
        await add(old ? 'history' : 'cards', `cards/${id}/${rel}`, { unit: id })
      }
    }
    for (const name of ['card-order.json', 'group-order.json', 'script-permissions.json']) await rootFile('cards', name)
    // What the cards' and plugins' frames kept in their localStorage (frame-storage.mjs, a file an owner): in the browser
    // till 3.0.0, which a backup never needed (the release check on 7dbcef5: restored elsewhere, it was gone).
    for (const rel of await walk(at('frame-storage'))) if (FRAME_STORAGE_FILE.test(rel)) await add('cards', `frame-storage/${rel}`)
    // 创作中的卡 (drafts): with the cards; a draft's old avatars (<id>.history/) are 抽图历史.
    for (const rel of await walk(at('forge'))) await add(!text && /\.history\//.test(rel) ? 'history' : 'cards', `forge/${rel}`)

    const left = []
    // 我的头像 a chat has of its own goes with the chats.
    const worn = new Set()
    if (!picked || picked.has('chats')) await visitChats(picked, async (id, name, chat, text, guide) => {
      if (AVATAR_FILE.test(String(chat?.avatar ?? ''))) worn.add(chat.avatar)
      items.chats.push({ id, title: String(chat?.title ?? ''), cardId: String(chat?.cardId ?? '') })
      await add('chats', 'chats/' + name, { chatId: id, snapshot: text && digest(text) })
      if (guide) await add('chats', 'guides/' + name, guide)
      const old = new Set(chat ? oldImageFiles(chat) : [])
      for (const rel of await walk(at('media', id))) await add(old.has(rel) ? 'history' : 'chats', 'media/' + id + '/' + rel, { unit: id })
    }, left)
    for (const name of worn) if (await exists(at('ui', name))) await add('chats', `ui/${name}`)

    for (const name of (await readdir(store.dirs.books).catch(() => [])).filter(name => name.endsWith('.json')).sort()) {
      const book = await readJsonOr(at('worldbooks', name), null)
      if (!book) continue
      items.books.push({ id: name.slice(0, -5), name: String(book.name ?? '') })
      await add('books', `worldbooks/${name}`)
    }
    for (const name of (await readdir(store.dirs.presets).catch(() => [])).filter(name => name.endsWith('.json')).sort()) {
      const preset = await readJsonOr(at('presets', name), null)
      if (!preset) continue
      items.presets.push({ id: name.slice(0, -5), name: String(preset.name ?? '') })
      await add('presets', `presets/${name}`)
    }
    for (const rel of await walk(at('preset-scripts'))) if (rel.endsWith('.json')) await add('presets', `preset-scripts/${rel}`)
    // 全局脚本 (global-scripts.mjs) go with the presets' scripts; what they may do goes too, as it is the player's.
    for (const name of GLOBAL_SCRIPT_FILES) await rootFile('presets', name)

    for (const name of ['regex.json', 'regex-sets.json', 'personas.json', 'persona.json', 'styles.json', 'blockwords.json', 'prompt-library.json']) await rootFile('lists', name)
    for (const rel of await walk(at('prompt-library'))) await add('lists', `prompt-library/${rel}`)
    // 我的头像 (avatars.mjs): with the personas that name them (a chat's own: above, with the chats).
    for (const rel of await walk(at('ui'))) if (AVATAR_FILE.test(rel)) await add('lists', `ui/${rel}`)
    // 3.0.0's own lists: 外观库 (looks.mjs: the list and a folder a look) and 我的题材包 (genre-packs.mjs).
    for (const name of ['looks.json', 'genre-packs.json']) await rootFile('lists', name)
    for (const rel of await walk(at('looks'))) if (SAFE_ID.test(rel.split('/')[0]) && rel.includes('/')) await add('lists', `looks/${rel}`)

    const settings = await store.getSettings()
    if (settings.appearance?.backdrop && SEGMENT.test(settings.appearance.backdrop)) await rootFile('settings', `ui/${settings.appearance.backdrop}`)
    await rootFile('settings', 'model-context.json')
    // 我的配色 (palettes.mjs): the list and its background pictures (ui/palette-*).
    // 我的主题 (themes.mjs): the same (ui/theme-*).
    await rootFile('settings', 'palettes.json')
    await rootFile('settings', 'themes.json')
    // 所有卡通用的音乐 (music.mjs): the same (ui/music-*). Without the files the list would name what is not there.
    if (!text) await rootFile('settings', SHARED_MUSIC)
    for (const rel of await walk(at('ui'))) if (ownPicture(rel) || SHARED_MUSIC_FILE.test(rel)) await add('settings', `ui/${rel}`)

    const { archive, skipped } = exportProviders((await store.getProviders()).filter(p => !p.local), settings.model)
    for (const name of (await readdir(root).catch(() => [])).filter(name => /^comfy-workflow(-[\w-]+)?\.json$/.test(name)).sort()) await rootFile('providers', name)
    for (const name of KEY_FILES) await rootFile('keys', name)
    await rootFile('usage', 'usage.jsonl')
    const packs = text || !extensions ? [] : await extensions.forBackup()
    for (const { record, files: own, data } of packs) {
      for (const rel of own) await add('extensions', `extensions/${record.id}/${record.print}/${rel}`)
      if (data) await add('extensions', `extension-data/${record.id}.json`)
    }
    return { extensions: packs.map(pack => pack.record), files, items, settings, providers: archive, skippedProviders: skipped, left }
  }

  /** The export window's rows: { kinds: [{ key, files, bytes, count }], skippedProviders, keyNames }. */
  async function survey() {
    const { files, items, settings, providers, skippedProviders, extensions: packs } = await plan()
    const count = {
      cards: items.cards.length,
      chats: items.chats.length,
      books: items.books.length,
      presets: items.presets.length,
      providers: providers.providers.length,
      keys: providers.providers.filter(hasSecrets).length + files.keys.length,
      history: files.history.length,
      lists: files.lists.length,
      settings: 1,
      usage: files.usage.length ? 1 : 0,
      extensions: packs.length,
    }
    // 扩展 is a row only where there are any.
    const kinds = CATEGORIES.filter(key => key !== 'extensions' || packs.length).map(key => ({
      key,
      files: files[key].length,
      bytes: files[key].reduce((sum, file) => sum + file.bytes, 0) + (key === 'settings' ? JSON.stringify(settings).length : 0),
      count: count[key] ?? 0,
    }))
    return { kinds, skippedProviders, defaultOff: [...DEFAULT_OFF] }
  }

  /** The settings that go with the ticked kinds, this device's own taken out. */
  function portableSettings(settings, picked) {
    const out = {}
    for (const [key, value] of Object.entries(settings)) {
      if (LOCAL_SETTINGS.has(key) || !picked.has(settingsKind(key))) continue
      out[key] = value
    }
    if (isRecord(out.media)) out.media = Object.fromEntries(Object.entries(out.media).filter(([key]) => !LOCAL_MEDIA.includes(key)))
    return out
  }

  /**
   * The zip of the ticked kinds, written through `write(buffer)` (a promise: the response drained). `signal` stops it
   * between files. `passphrase`: the keys go locked with it (SEALED_KEYS); '' and they go as they are.
   * `expected`: what checkExport found, which the player was told. A chat that was to go and by now cannot, or is gone,
   * stops it before the first byte. → { bytes, entries, counts, left } (left: what stayed behind, visitChats).
   */
  async function exportTo(include, write, { signal, passphrase = '', expected = null } = {}) {
    const picked = cleanInclude(include)
    const sealing = picked.has('keys') && Boolean(cleanPassphrase(passphrase))
    // From here on 密钥 means keys anyone can read.
    if (sealing) picked.delete('keys')
    const { files, items, settings, providers, skippedProviders, extensions: packs, left } = await plan(picked)
    if (expected) {
      const going = new Set(items.chats.map(chat => chat.id))
      const guides = new Set(files.chats.filter(file => file.guideId).map(file => file.guideId))
      // An unreadable guide still exists. If even its omission disappears, a replace would delete the local guide.
      for (const item of left) if (item.kind === 'guides') guides.add(item.id)
      const told = new Set(expected.left.map(item => `${item.kind}/${item.id}`))
      if (expected.chats.some(id => !going.has(id)) || expected.guides.some(id => !guides.has(id)) || left.some(item => !told.has(`${item.kind}/${item.id}`))) {
        throw Object.assign(new Error(msg`对话在备份时有变动，请重新导出。`), { status: 409 })
      }
    }
    const zip = createZipWriter(write)
    const history = picked.has('history')
    const counts = {}
    const oldPictures = []
    // One a persona and a chat both have is in both kinds: written once.
    const faces = new Set()
    const stopped = () => {
      if (signal?.aborted) throw Object.assign(new Error('export stopped'), { code: 'ABORTED' })
    }
    for (const kind of CATEGORIES) {
      if (!picked.has(kind) || kind === 'history' || kind === 'keys') continue
      counts[kind] = 0
      for (const file of files[kind]) {
        stopped()
        if (file.name.startsWith('data/ui/avatar-')) {
          if (faces.has(file.name)) continue
          faces.add(file.name)
        }
        // Never stream a raw chat: an older tree may have changed form since enumeration.
        if (file.chatId) {
          const text = portableChat(await store.getChat(file.chatId), history)
          if (file.snapshot !== digest(text)) throw new Error(msg`对话在备份时有变动，请重新导出。`)
          await zip.addBuffer(file.name, Buffer.from(text))
        } else if (file.guideId) {
          // Compare the original bytes, even when canonicalizing the owner
          // would have hidden an edit to the embedded ID.
          const guide = await portableGuide(file.file, file.guideId)
          if (file.snapshot !== guide.snapshot) throw new Error(msg`配图或剧情向导在备份时有变动，请重新导出。`)
          await zip.addBuffer(file.name, Buffer.from(guide.text))
        } else if ((await zip.addFile(file.name, file.file)) < 0) {
          if (file.name.startsWith('data/media/')) throw new Error(msg`配图或剧情向导在备份时有变动，请重新导出。`)
          continue
        }
        counts[kind]++
      }
    }
    // 抽图历史 only where its card or chat goes.
    if (history) {
      counts.history = 0
      for (const file of files.history) {
        stopped()
        const chat = file.name.startsWith('data/media/')
        const forge = file.name.startsWith('data/forge/')
        if (!(forge ? picked.has('cards') : chat ? picked.has('chats') : picked.has('cards'))) continue
        if ((await zip.addFile(file.name, file.file)) < 0) {
          if (chat) throw new Error(msg`配图或剧情向导在备份时有变动，请重新导出。`)
          continue
        }
        counts.history++
        // A chat's old pictures sit in its folder with the others: the import window tells them apart by this list.
        if (chat) oldPictures.push(file.name)
      }
    }
    if (picked.has('keys')) {
      counts.keys = 0
      for (const file of files.keys) if ((await zip.addFile(file.name, file.file)) >= 0) counts.keys++
    }
    if (picked.has('providers')) {
      const archive = picked.has('keys') ? providers : { ...providers, providers: providers.providers.map(withoutSecrets) }
      await zip.addBuffer('data/providers.json', Buffer.from(JSON.stringify(archive, null, 1), 'utf8'))
    }
    if (sealing) {
      const locked = { 'providers.json': providers }
      for (const name of KEY_FILES) {
        const value = await readJsonOr(at(name), null)
        if (value !== null) locked[name] = value
      }
      const names = { providers: namesWithKeys(providers.providers), files: KEY_FILES.filter(name => name in locked) }
      await zip.addBuffer(SEALED_KEYS, Buffer.from(JSON.stringify(await seal({ files: locked }, passphrase, names), null, 1), 'utf8'))
    }
    if (picked.has('extensions')) {
      counts.extensions = packs.length
      await zip.addBuffer('data/extensions.json', Buffer.from(JSON.stringify({ list: packs }, null, 1), 'utf8'))
    }
    const portable = portableSettings(settings, picked)
    if (Object.keys(portable).length) await zip.addBuffer('data/settings.json', Buffer.from(JSON.stringify(portable, null, 1), 'utf8'))
    const manifest = {
      format: BACKUP_FORMAT,
      version: VERSION,
      app: version,
      edition,
      platform,
      exportedAt: new Date().toISOString(),
      include: CATEGORIES.filter(kind => picked.has(kind)),
      keys: picked.has('keys'),
      counts,
      oldPictures,
      skippedProviders: picked.has('providers') ? skippedProviders : [],
      // What stayed on the device it came from (visitChats): said when the export began, kept here for whoever reads the zip.
      left,
      items: {
        cards: picked.has('cards') ? items.cards : [],
        chats: picked.has('chats') ? items.chats : [],
        books: picked.has('books') ? items.books : [],
        presets: picked.has('presets') ? items.presets : [],
      },
    }
    await zip.addBuffer(BACKUP_MANIFEST, Buffer.from(JSON.stringify(manifest, null, 1), 'utf8'))
    const done = await zip.finish()
    return { ...done, counts, left }
  }

  /**
   * The text snapshot into the new file `target`. A chat or file that cannot be read is left out and named, never a
   * reason to have no snapshot. → { bytes, skipped: [{ kind, id, title, reason: 'unreadable' | 'large' }] }. `step` is told
   * { done, total }. Whatever stops it (no room) takes the half file away and is thrown.
   */
  async function exportText(target, { step = () => {} } = {}) {
    const kinds = new Set(TEXT_KINDS)
    const { files, items, settings } = await plan(new Set(TEXT_KINDS.filter(kind => kind !== 'chats')), { text: true })
    const chatIds = (await readdir(store.dirs.chats).catch(() => [])).filter(name => name.endsWith('.json') && SAFE_ID.test(name.slice(0, -5))).map(name => name.slice(0, -5)).sort()
    const cardIds = (await readdir(store.dirs.cards).catch(() => [])).filter(name => SAFE_ID.test(name)).sort()
    const plain = [...TEXT_KINDS.flatMap(kind => files[kind])]
    for (const rel of await walk(at(PLOT_DRAFTS))) if (/^[\w-]+\.json$/.test(rel)) plain.push({ name: `data/${PLOT_DRAFTS}/${rel}`, file: at(PLOT_DRAFTS, rel) })
    const total = plain.length + cardIds.length + chatIds.length
    const skipped = []
    let done = 0
    const tick = () => step({ done: ++done, total })
    await mkdir(path.dirname(target), { recursive: true })
    const stream = createWriteStream(target, { flags: 'wx' })
    let broken = null
    stream.on('error', error => { broken ??= error })
    // Each write waits until it is taken, so what goes wrong on the disk is thrown at the file it went wrong with.
    const write = buffer => new Promise((resolve, reject) => {
      if (broken) return reject(broken)
      stream.write(buffer, error => (error ? reject(error) : resolve()))
    })
    try {
      const zip = createZipWriter(write)
      for (const file of plain) {
        if ((await zip.addFile(file.name, file.file)) < 0 && (await exists(file.file))) skipped.push({ kind: 'files', id: file.name.slice(5), title: '', reason: 'unreadable' })
        tick()
      }
      for (const id of cardIds) {
        const picture = await readFile(store.avatarPath(id)).catch(error => (error.code === 'ENOENT' ? null : undefined))
        const raw = rawOfPicture(picture)
        // null, that there are none, is kept too: some may be written since (placeCardText). Not of one that cannot be read now.
        if (raw || picture !== undefined) await zip.addBuffer(`data/${CARD_TEXT}/${id}.json`, Buffer.from(JSON.stringify(raw)))
        tick()
      }
      const known = new Set(chatIds)
      for (const id of chatIds) {
        const file = at('chats', `${id}.json`)
        const raw = await readFile(file).catch(() => null)
        let text = raw
        let chat = null
        try {
          chat = checkedChat(JSON.parse(raw.toString('utf8')), id)
        } catch {
          // Damaged in a way the store mends as it reads: as it reads it.
          chat = await store.getChat(id).catch(() => null)
          text = chat && Buffer.from(JSON.stringify(chat))
        }
        if (!chat || text.length > CHAT_ENTRY_LIMIT) {
          // Gone since the folder was read: nothing to keep.
          if (raw || (await exists(file))) skipped.push({ kind: 'chats', id, title: String(chat?.title ?? ''), reason: chat ? 'large' : 'unreadable' })
          tick()
          continue
        }
        items.chats.push({ id, title: String(chat.title ?? ''), cardId: String(chat.cardId ?? '') })
        await zip.addBuffer(`data/chats/${id}.json`, text)
        const guide = at('guides', `${id}.json`)
        if (await exists(guide)) {
          const kept = await portableGuide(guide, id, known).catch(() => null)
          if (kept) await zip.addBuffer(`data/guides/${id}.json`, Buffer.from(kept.text))
          else skipped.push({ kind: 'guides', id, title: String(chat.title ?? ''), reason: 'unreadable' })
        }
        tick()
      }
      const providers = (await store.getProviders()).filter(p => !p.local)
      await zip.addBuffer('data/providers.json', Buffer.from(JSON.stringify({ format: PROVIDERS_FORMAT, version: 1, providers: providers.map(p => ({ ...keyless(p), hadKey: Boolean(p.apiKey) })) })))
      await zip.addBuffer('data/settings.json', Buffer.from(JSON.stringify(portableSettings(settings, kinds))))
      await zip.addBuffer(BACKUP_MANIFEST, Buffer.from(JSON.stringify({ format: BACKUP_FORMAT, version: VERSION, app: version, edition, platform, exportedAt: new Date().toISOString(), text: true, include: TEXT_KINDS, keys: false, items, skipped })))
      const { bytes } = await zip.finish()
      await new Promise((resolve, reject) => stream.end(error => (error ? reject(error) : resolve())))
      await flushCompanion(target)
      return { bytes, skipped }
    } catch (error) {
      stream.destroy()
      await new Promise(resolve => (stream.closed ? resolve() : stream.once('close', resolve)))
      await rm(target, { force: true }).catch(() => {})
      throw error
    }
  }

  // ─── Import ─────────────────────────────────────────────────────────

  /**
   * A zip's entries sorted into what they are; anything else is counted and left alone.
   * → { manifest, cards: Map(id → [entry, rel]), chats: Map(id → entry), media: Map(chatId → [entry, rel]), forge:
   *   Map(group → [entry, rel]), books, presets, presetScripts: Map(id → entry), library: [entry, file], ui: Map, root:
   *   Map(name → entry), sealed: the locked keys' entry or null, unknown }
   */
  async function sortEntries(zip) {
    const manifestEntry = zip.entries.find(entry => entry.name === BACKUP_MANIFEST)
    if (!manifestEntry) throw Object.assign(new Error('not a backup'), { status: 400, code: 'NOT_BACKUP' })
    let manifest
    try {
      manifest = JSON.parse((await zip.read(manifestEntry, 16 * 1024 * 1024)).toString('utf8'))
    } catch {
      manifest = null
    }
    if (manifest?.format !== BACKUP_FORMAT) throw Object.assign(new Error('not a backup'), { status: 400, code: 'NOT_BACKUP' })
    if (!(manifest.version <= VERSION)) throw Object.assign(new Error('newer backup'), { status: 400, code: 'NEWER' })
    const out = { manifest, cards: new Map(), chats: new Map(), guides: new Map(), media: new Map(), forge: new Map(), books: new Map(), presets: new Map(), presetScripts: new Map(), library: [], ui: new Map(), frameStorage: new Map(), looks: new Map(), cardText: new Map(), plotDrafts: [], extensions: new Map(), extensionData: new Map(), root: new Map(), sealed: null, unknown: 0 }
    const push = (map, key, value) => map.set(key, [...(map.get(key) ?? []), value])
    for (const entry of zip.entries) {
      if (entry === manifestEntry) continue
      const parts = entry.name.split('/')
      if (parts[0] !== 'data' || parts.length < 2 || !parts.slice(1).every(part => SEGMENT.test(part)) || JUNK.test(entry.name)) {
        out.unknown++
        continue
      }
      const [, top, ...rest] = parts
      const jsonId = name => (name?.endsWith('.json') && SAFE_ID.test(name.slice(0, -5)) ? name.slice(0, -5) : null)
      if (top === 'cards' && rest.length >= 2 && SAFE_ID.test(rest[0])) push(out.cards, rest[0], [entry, rest.slice(1).join('/')])
      else if (top === 'chats' && rest.length === 1 && jsonId(rest[0])) out.chats.set(jsonId(rest[0]), entry)
      else if (top === 'guides' && rest.length === 1 && jsonId(rest[0])) out.guides.set(jsonId(rest[0]), entry)
      else if (top === 'media' && rest.length >= 2 && SAFE_ID.test(rest[0]) && !['codex-work', 'tts'].includes(rest[0])) push(out.media, rest[0], [entry, rest.slice(1).join('/')])
      else if (top === 'forge' && rest.length >= 1) {
        // A draft's files share the name before the first dot: <id>.json, <id>.avatar, <id>.history/…; edits/ likewise.
        const inEdits = rest[0] === 'edits' && rest.length >= 2
        const head = (inEdits ? rest[1] : rest[0]).split('.')[0]
        if (!SAFE_ID.test(head)) out.unknown++
        else push(out.forge, `${inEdits ? 'edits/' : ''}${head}`, [entry, rest.join('/')])
      } else if (top === 'worldbooks' && rest.length === 1 && jsonId(rest[0])) out.books.set(jsonId(rest[0]), entry)
      else if (top === 'presets' && rest.length === 1 && jsonId(rest[0])) out.presets.set(jsonId(rest[0]), entry)
      else if (top === 'preset-scripts' && rest.length === 1 && jsonId(rest[0])) out.presetScripts.set(jsonId(rest[0]), entry)
      else if (top === 'prompt-library' && rest.length === 1) out.library.push([entry, rest[0]])
      else if (top === 'ui' && rest.length === 1 && (/^backdrop-[\w.-]+$/.test(rest[0]) || ownPicture(rest[0]) || AVATAR_FILE.test(rest[0]) || SHARED_MUSIC_FILE.test(rest[0]))) out.ui.set(rest[0], entry)
      else if (top === 'frame-storage' && rest.length === 1 && FRAME_STORAGE_FILE.test(rest[0])) out.frameStorage.set(rest[0], entry)
      else if (top === 'looks' && rest.length >= 2 && SAFE_ID.test(rest[0])) push(out.looks, rest[0], [entry, rest.slice(1).join('/')])
      else if (top === 'extensions' && rest.length >= 3 && SAFE_ID.test(rest[0])) push(out.extensions, `${rest[0]}/${rest[1]}`, [entry, rest.slice(2).join('/')])
      else if (top === 'extension-data' && rest.length === 1 && jsonId(rest[0])) out.extensionData.set(jsonId(rest[0]), entry)
      else if (manifest.text === true && top === CARD_TEXT && rest.length === 1 && jsonId(rest[0])) out.cardText.set(jsonId(rest[0]), entry)
      else if (manifest.text === true && top === PLOT_DRAFTS && rest.length === 1) out.plotDrafts.push([entry, rest[0]])
      else if (entry.name === SEALED_KEYS) out.sealed = entry
      else if (rest.length === 0) out.root.set(top, entry)
      else out.unknown++
    }
    return out
  }

  const readJsonEntry = async (zip, entry, most = CHAT_ENTRY_LIMIT) => JSON.parse((await zip.read(entry, most)).toString('utf8'))

  /**
   * The locked keys of the zip at `file`, opened with `passphrase`, for startImport's `keys`: { files: { name: value } }.
   * null when 密钥 is not among the kinds to take or the zip has none locked. Throws as unseal does.
   */
  async function openKeys(file, { include, passphrase = '' } = {}) {
    if (!cleanInclude(include).has('keys')) return null
    const zip = await openZipFile(file)
    try {
      const { sealed } = await sortEntries(zip)
      if (!sealed) return null
      const opened = await unseal(await readJsonEntry(zip, sealed).catch(() => null), passphrase)
      return { files: isRecord(opened?.files) ? opened.files : {} }
    } finally {
      await zip.close()
    }
  }

  /** The import window's rows: what the zip holds by kind, and how many of each are here already. */
  async function inspect(file) {
    const zip = await openZipFile(file)
    try {
      const sorted = await sortEntries(zip)
      const { manifest } = sorted
      // 直接聊天's card is on every device: never one the player has to choose for.
      const here = {
        cards: [...sorted.cards.keys()].filter(id => id !== DIRECT_CARD && sorted.cards.get(id).some(([, rel]) => rel === 'card.json')),
        chats: [...sorted.chats.keys()],
        books: [...sorted.books.keys()],
        presets: [...sorted.presets.keys()],
      }
      const conflicts = {}
      conflicts.cards = (await Promise.all(here.cards.map(id => exists(at('cards', id, 'card.json'))))).filter(Boolean).length
        + (await Promise.all([...sorted.forge.keys()].map(group => exists(at('forge', `${group}.json`))))).filter(Boolean).length
      conflicts.chats = (await Promise.all(here.chats.map(id => exists(at('chats', `${id}.json`))))).filter(Boolean).length
      conflicts.books = (await Promise.all(here.books.map(id => exists(at('worldbooks', `${id}.json`))))).filter(Boolean).length
      conflicts.presets = (await Promise.all(here.presets.map(id => exists(at('presets', `${id}.json`))))).filter(Boolean).length
      const providersEntry = sorted.root.get('providers.json')
      const archive = providersEntry ? await readJsonEntry(zip, providersEntry).catch(() => null) : null
      const saved = (await store.getProviders()).filter(p => !p.local)
      const fileProviders = Array.isArray(archive?.providers) ? archive.providers : []
      conflicts.providers = fileProviders.filter(p => saved.some(s => s.id === p?.id)).length
      // Locked keys tell their names without the passphrase.
      const locked = sorted.sealed ? await readJsonEntry(zip, sorted.sealed).catch(() => null) : null
      const lockedNames = key => (Array.isArray(locked?.names?.[key]) ? locked.names[key] : []).filter(name => typeof name === 'string').slice(0, 200)
      const keyFiles = KEY_FILES.filter(name => sorted.root.has(name) || lockedNames('files').includes(name))
      conflicts.keys = (await Promise.all(keyFiles.map(name => exists(at(name))))).filter(Boolean).length
      const installedIds = extensions ? new Set((await extensions.forBackup()).map(pack => pack.record.id)) : new Set()
      conflicts.extensions = new Set([...sorted.extensions.keys()].map(key => key.split('/')[0]).filter(id => installedIds.has(id))).size
      conflicts.lists = await listConflicts(zip, sorted)
      const settingsEntry = sorted.root.get('settings.json')
      const fileSettings = settingsEntry ? await readJsonEntry(zip, settingsEntry).catch(() => ({})) : {}
      const changed = await settingsChanged(fileSettings)
      conflicts.settings = changed.filter(key => settingsKind(key) === 'settings').length ? 1 : 0
      for (const kind of ['presets', 'books', 'providers']) if (changed.some(key => settingsKind(key) === kind)) conflicts[kind] = (conflicts[kind] ?? 0) + 1
      const bytes = {}
      const files = {}
      const old = new Set(Array.isArray(manifest.oldPictures) ? manifest.oldPictures : [])
      const kindOf = entry => {
        const name = entry.name
        if (name.startsWith('data/cards/')) return /^data\/cards\/[^/]+\/history(\.json|\/)/.test(name) ? 'history' : 'cards'
        if (name.startsWith('data/frame-storage/')) return 'cards'
        if (name.startsWith('data/looks') || name === 'data/genre-packs.json') return 'lists'
        if (['palettes.json', 'themes.json', SHARED_MUSIC].some(file => name === `data/${file}`)) return 'settings'
        if (name.startsWith('data/forge/')) return /\.history\//.test(name) ? 'history' : 'cards'
        if (old.has(name)) return 'history'
        if (name.startsWith('data/chats/') || name.startsWith('data/media/') || name.startsWith('data/guides/')) return 'chats'
        if (name.startsWith('data/worldbooks/')) return 'books'
        if (name.startsWith('data/presets/') || name.startsWith('data/preset-scripts/') || GLOBAL_SCRIPT_FILES.some(file => name === `data/${file}`)) return 'presets'
        if (name.startsWith('data/prompt-library') || /^data\/(regex|regex-sets|personas|persona|styles|blockwords)\.json$/.test(name)) return 'lists'
        if (name.startsWith('data/ui/avatar-')) return (manifest.include ?? []).includes('lists') ? 'lists' : 'chats'
        if (name.startsWith('data/ui/') || name === 'data/model-context.json') return 'settings'
        if (name === 'data/providers.json' || /^data\/comfy-workflow/.test(name)) return 'providers'
        if (name === SEALED_KEYS || KEY_FILES.some(key => name === `data/${key}`)) return 'keys'
        if (name === 'data/usage.jsonl') return 'usage'
        if (name === 'data/extensions.json' || name.startsWith('data/extensions/') || name.startsWith('data/extension-data/')) return 'extensions'
        // settings.json holds the settings of every kind ticked: no kind of its own (the manifest says which came).
        return ''
      }
      for (const entry of zip.entries) {
        const kind = kindOf(entry)
        if (!kind) continue
        bytes[kind] = (bytes[kind] ?? 0) + entry.size
        files[kind] = (files[kind] ?? 0) + 1
      }
      const withKeys = [...namesWithKeys(fileProviders), ...lockedNames('providers')]
      // A backup from before 4.0.1 can carry custom credentials without listing 密钥.
      const kinds = CATEGORIES.filter(kind => (kind !== 'extensions' || (extensions && sorted.extensions.size)) && ((manifest.include ?? []).includes(kind) || files[kind] || (kind === 'keys' && withKeys.length))).map(key => ({
        key,
        files: files[key] ?? 0,
        bytes: bytes[key] ?? 0,
        count: key === 'cards' ? manifest.items?.cards?.length ?? 0
          : key === 'chats' ? sorted.chats.size
            : key === 'books' ? sorted.books.size
              : key === 'presets' ? sorted.presets.size
                : key === 'providers' ? fileProviders.length
                  : key === 'keys' ? withKeys.length + keyFiles.length
                    : key === 'history' ? files.history ?? 0
                      : manifest.counts?.[key] ?? files[key] ?? 0,
        here: conflicts[key] ?? 0,
      }))
      return {
        from: { app: String(manifest.app ?? ''), edition: String(manifest.edition ?? ''), platform: String(manifest.platform ?? ''), exportedAt: String(manifest.exportedAt ?? '') },
        kinds,
        keys: { providers: withKeys, files: keyFiles, locked: Boolean(sorted.sealed) },
        unknown: sorted.unknown,
        left: leftIn(manifest),
        size: zip.size,
      }
    } finally {
      await zip.close()
    }
  }

  /** How many list items (正则, 正则集, 人设, 文风, 提示词库) the zip has that are here already. */
  async function listConflicts(zip, sorted) {
    let n = 0
    const ids = value => new Set((Array.isArray(value) ? value : []).map(item => item?.id).filter(Boolean))
    const overlap = (a, b) => [...a].filter(id => b.has(id)).length
    const pairs = [
      ['regex.json', async () => ids(await store.getRegex()), value => ids(value?.scripts)],
      ['regex-sets.json', async () => ids(await store.getRegexSets()), value => ids(value?.sets)],
      ['prompt-library.json', async () => ids((await readJsonOr(at('prompt-library.json'), {})).entries), value => ids(value?.entries)],
    ]
    for (const [kind, name] of Object.entries(LIST_FILES)) {
      pairs.push([name, async () => ((await exists(at(name))) ? ids((await store.getList(kind)).items) : new Set()), value => ids(value?.items)])
    }
    for (const [name, local, inFile] of pairs) {
      const entry = sorted.root.get(name)
      if (!entry) continue
      const value = await readJsonEntry(zip, entry).catch(() => null)
      n += overlap(inFile(value), await local())
    }
    return n
  }

  /** The defaults as this device would have them: settings never saved here. */
  const defaults = () => createStore(path.join(root, 'backup-defaults-never-written'), storeOptions).getSettings()

  /** The settings in `incoming` that this device has changed from the default and the file has otherwise. */
  async function settingsChanged(incoming) {
    const [current, base] = await Promise.all([store.getSettings(), defaults()])
    return Object.keys(isRecord(incoming) ? incoming : {}).filter(key => !LOCAL_SETTINGS.has(key) && key in current && !same(current[key], base[key]) && !same(current[key], incoming[key]))
  }

  // One import at a time; its state for the page to ask after.
  let job = null

  /**
   * Merge the zip at `file` into this device. `include`: the kinds to take; `conflict`: 'keep' (what is here stays)
   * or 'replace' (the file's wins); `keys`: the zip's locked ones, opened (openKeys). Runs in the background;
   * status() says how far. `done` is told the report.
   */
  function startImport(file, { include, conflict = 'keep', keys = null } = {}, { done = () => {} } = {}) {
    if (job?.state === 'running') throw Object.assign(new Error('busy'), { status: 409, code: 'BUSY' })
    const picked = cleanInclude(include)
    const replace = conflict === 'replace'
    job = { state: 'running', done: 0, total: 0, step: '', report: null, error: null, startedAt: Date.now() }
    const current = job
    ;(async () => {
      try {
        current.report = await runImport(file, picked, replace, current, { keys })
        current.state = 'done'
        await done(current.report)
      } catch (error) {
        current.state = 'failed'
        current.error = error.message
        current.code = error.code ?? ''
      }
    })()
    return status()
  }

  /**
   * Back to the text snapshot at `file` (exportText): all it has, as it was then; no picture touched, nothing made since
   * taken away. Waits until it is done; meanwhile status() says how far and no import starts. → the report, `keyless` the
   * providers whose key has to be typed again. `before`: awaited with what the snapshot has (['card:<id>', …], as
   * changes.mjs names them) before anything is written.
   */
  async function restoreText(file, { before = null } = {}) {
    if (job?.state === 'running') throw Object.assign(new Error('busy'), { status: 409, code: 'BUSY' })
    const current = job = { state: 'running', done: 0, total: 0, step: '', report: null, error: null, startedAt: Date.now() }
    try {
      return await runImport(file, new Set(TEXT_KINDS), true, current, { text: true, before })
    } finally {
      // Not an import the backup window has to tell of.
      if (job === current) job = null
    }
  }

  function status() {
    if (!job) return { state: 'idle' }
    const { state, done, total, step, report, error, code } = job
    return { state, done, total, step, report, error, code }
  }

  /** `text`: from a text snapshot (restoreText): written file by file, no folder and no picture ever taken away. */
  async function runImport(file, picked, replace, progress, { text = false, before = null, keys = null } = {}) {
    const zip = await openZipFile(file)
    const stage = at('backup-import', randomBytes(6).toString('hex'))
    const report = { added: {}, replaced: {}, kept: {}, failed: [], skipped: [] }
    const count = (bucket, kind, n = 1) => {
      report[bucket][kind] = (report[bucket][kind] ?? 0) + n
    }
    const fail = (kind, what, error) => report.failed.push({ kind, what: String(what), error: String(error?.message ?? error).slice(0, 300) })
    try {
      const sorted = await sortEntries(zip)
      if (text !== (sorted.manifest.text === true)) throw Object.assign(new Error('not that kind of zip'), { status: 400, code: 'NOT_BACKUP' })
      const history = text || picked.has('history')
      const take = kind => picked.has(kind)
      progress.total = (take('cards') ? sorted.cards.size + sorted.forge.size : 0) + (take('chats') ? sorted.chats.size : 0) + (take('books') ? sorted.books.size : 0) + (take('presets') ? sorted.presets.size : 0) + 6
      const tick = step => {
        progress.done++
        if (step) progress.step = step
      }

      /** Write `files` ([entry, rel]) into a fresh folder, then put it at `target` (the old one gone when replacing). */
      const stageFolder = async (files, target, hashes = null) => {
        const temp = path.join(stage, path.basename(target) + '-' + randomBytes(3).toString('hex'))
        await mkdir(temp, { recursive: true })
        const copy = async ([entry, rel]) => {
          const dest = path.join(temp, ...rel.split('/'))
          if (path.relative(temp, dest).startsWith('..')) throw new Error(`bad path ${rel}`)
          if (path.dirname(dest) !== temp) await mkdir(path.dirname(dest), { recursive: true })
          const hash = await zip.copyTo(entry, dest, { hash: Boolean(hashes), exclusive: Boolean(hashes) })
          if (hashes) {
            await flushCompanion(dest)
            hashes.set(rel, hash)
          }
        }
        // Only independent media entries overlap. The ZIP reads use explicit
        // byte offsets. Stop scheduling on error and drain the active copies
        // before the staging directory or archive can be closed.
        const queue = files.values()
        let failure
        const worker = async () => {
          for (const pair of queue) {
            if (failure) return
            try { await copy(pair) } catch (error) { failure ??= error }
          }
        }
        await Promise.all(Array.from({ length: hashes ? Math.min(4, files.length) : 1 }, worker))
        if (failure) throw failure
        return temp
      }
      const placeFolder = async (files, target) => {
        const temp = await stageFolder(files, target)
        await mkdir(path.dirname(target), { recursive: true })
        await rm(target, { recursive: true, force: true })
        await rename(temp, target)
      }
      /** One file from the zip to `target`, through a file beside it. */
      const placeFile = async (entry, target) => {
        await mkdir(path.dirname(target), { recursive: true })
        const temp = `${target}.importing-${randomBytes(3).toString('hex')}`
        try {
          await zip.copyTo(entry, temp)
          await rm(target, { force: true })
          await rename(temp, target)
        } catch (error) {
          await rm(temp, { force: true }).catch(() => {})
          throw error
        }
      }
      const jsonOf = entry => readJsonEntry(zip, entry)
      if (before) {
        const keys = [...[...sorted.cards.keys()].map(id => `card:${id}`), ...[...sorted.books.keys()].map(id => `book:${id}`), ...[...sorted.presets.keys()].map(id => `preset:${id}`)]
        for (const [kind, name] of Object.entries(LIST_FILES)) {
          const list = sorted.root.get(name) ? await jsonOf(sorted.root.get(name)).catch(() => null) : null
          for (const item of Array.isArray(list?.items) ? list.items : []) keys.push(`${kind}:${item?.id}`)
        }
        await before(keys)
      }
      /** Each of `files` ([entry, rel]) to its place under `dir`, the others there left alone; one that is the same already not written. */
      const placeEach = async (files, dir) => {
        for (const [entry, rel] of files) {
          const target = path.join(dir, ...rel.split('/'))
          const local = await stat(target).catch(() => null)
          if (local?.size === entry.size && digest(await readFile(target)) === (await zip.hash(entry))) continue
          await placeFile(entry, target)
        }
      }
      // Plugins' batch files read from the zip, to be written after the chats (see there): [{ name, target, here, owner, batch }].
      const batches = []
      /**
       * A list kept as [{ id, … }] at the data folder's top (palettes.json, themes.json, shared-music.json, looks.json, genre-packs.json): the zip's merged
       * in by id: one not here added, one here kept or (replacing) replaced; `take(item, here)` brings what goes with
       * one taken (its pictures, its folder).
       */
      const mergeById = async (name, kind, take = async () => {}) => {
        const entry = sorted.root.get(name)
        if (!entry) return
        try {
          const incoming = await jsonOf(entry)
          if (!Array.isArray(incoming)) throw new Error(`${name} is not a list`)
          const local = await readJsonOr(at(name), [])
          const list = Array.isArray(local) ? [...local] : []
          for (const item of incoming) {
            if (!isRecord(item) || typeof item.id !== 'string' || !SAFE_ID.test(item.id)) continue
            const index = list.findIndex(one => one?.id === item.id)
            if (index >= 0 && !replace) {
              count('kept', kind)
              continue
            }
            await take(item, index >= 0)
            if (index >= 0) list[index] = item
            else list.push(item)
            count(index >= 0 ? 'replaced' : 'added', kind)
          }
          await writeJson(at(name), list)
        } catch (error) {
          fail(kind, name, error)
        }
      }

      // 世界书 and 预设 first: the cards and chats coming after point at them.
      if (take('books')) {
        progress.step = 'books'
        for (const [id, entry] of sorted.books) {
          try {
            const book = await jsonOf(entry)
            // The list sorts by these: one without them would break the whole list here.
            if (!isRecord(book) || typeof book.name !== 'string') throw new Error('not a book')
            const target = at('worldbooks', `${id}.json`)
            const here = await exists(target)
            if (here && !replace) count('kept', 'books')
            else {
              await writeJson(target, { ...book, id })
              count(here ? 'replaced' : 'added', 'books')
            }
          } catch (error) {
            fail('books', id, error)
          }
          tick()
        }
      }
      if (take('presets')) {
        progress.step = 'presets'
        for (const [id, entry] of sorted.presets) {
          try {
            const preset = await jsonOf(entry)
            if (!isRecord(preset) || typeof preset.importedAt !== 'string') throw new Error('not a preset')
            const target = at('presets', `${id}.json`)
            const here = await exists(target)
            if (here && !replace) count('kept', 'presets')
            else {
              await writeJson(target, { ...preset, id })
              const scripts = sorted.presetScripts.get(id)
              if (!text) await rm(at('preset-scripts', `${id}.json`), { force: true })
              if (scripts) await writeJson(at('preset-scripts', `${id}.json`), await jsonOf(scripts))
              count(here ? 'replaced' : 'added', 'presets')
            }
          } catch (error) {
            fail('presets', id, error)
          }
          tick()
        }
        // The global scripts as one: kept unless replacing, or none here yet.
        const globals = GLOBAL_SCRIPT_FILES.map(name => sorted.root.get(name))
        if (globals[0]) {
          try {
            const here = await exists(at(GLOBAL_SCRIPT_FILES[0]))
            if (here && !replace) count('kept', 'presets')
            else {
              const [meta, texts, pages] = await Promise.all(globals.map(entry => (entry ? jsonOf(entry) : null)))
              if (!isRecord(meta) || !Array.isArray(meta.helperList)) throw new Error('not the global scripts')
              if (text) {
                const merged = await withLaterGlobals(meta, texts, pages)
                await writeJson(at(GLOBAL_SCRIPT_FILES[1]), { scripts: merged.scripts })
                await writeJson(at(GLOBAL_SCRIPT_FILES[2]), merged.pages)
                await writeJson(at(GLOBAL_SCRIPT_FILES[0]), merged.meta)
              } else await writeJson(at(GLOBAL_SCRIPT_FILES[0]), meta)
              if (!text) {
                await rm(at(GLOBAL_SCRIPT_FILES[1]), { force: true })
                await rm(at(GLOBAL_SCRIPT_FILES[2]), { force: true })
                if (isRecord(texts)) await writeJson(at(GLOBAL_SCRIPT_FILES[1]), texts)
                if (isRecord(pages)) await writeJson(at(GLOBAL_SCRIPT_FILES[2]), pages)
              }
              count(here ? 'replaced' : 'added', 'presets')
            }
          } catch (error) {
            fail('presets', 'global-scripts', error)
          }
        }
      }

      if (take('lists')) {
        progress.step = 'lists'
        await mergeLists(zip, sorted, replace, { count, fail, placeFile, text })
        // 外观库: each look with its folder; 我的题材包.
        await mergeById('looks.json', 'looks', async (look, here) => {
          const files = sorted.looks.get(look.id) ?? []
          if (text) await placeEach(files, at('looks', look.id))
          else if (files.length) await placeFolder(files, at('looks', look.id))
          else if (here) await rm(at('looks', look.id), { recursive: true, force: true })
        })
        await mergeById('genre-packs.json', 'genrePacks')
        tick()
      }
      if (take('settings')) {
        // 我的配色, and the background pictures the ones taken name (new names: none is ever written over).
        await mergeById('palettes.json', 'palettes', async palette => {
          const picture = typeof palette.backdrop === 'string' ? palette.backdrop : ''
          const entry = PALETTE_PICTURE.test(picture) ? sorted.ui.get(picture) : null
          if (entry && !(await exists(at('ui', picture)))) await placeFile(entry, at('ui', picture))
        })
        // 我的主题, the same; the one worn names its pictures in the settings, from this list.
        await mergeById('themes.json', 'themes', async theme => {
          const names = themePictures(cleanTheme(theme, name => (THEME_PICTURE.test(String(name ?? '')) ? name : '')) ?? {}).map(one => one.name)
          for (const picture of names) if (sorted.ui.get(picture) && !(await exists(at('ui', picture)))) await placeFile(sorted.ui.get(picture), at('ui', picture))
        })
        await mergeById(SHARED_MUSIC, 'sharedMusic', async track => {
          const file = SHARED_MUSIC_FILE.test(String(track.file)) ? track.file : ''
          if (sorted.ui.get(file) && !(await exists(at('ui', file)))) await placeFile(sorted.ui.get(file), at('ui', file))
        })
      }

      if (take('providers')) {
        progress.step = 'providers'
        try {
          const entry = sorted.root.get('providers.json')
          if (entry) {
            const archive = keys?.files['providers.json'] ?? await jsonOf(entry)
            const saved = (await store.getProviders()).filter(p => !p.local)
            const all = Array.isArray(archive?.providers) ? archive.providers : []
            const incoming = all
              .filter(p => replace || !saved.some(s => s.id === p?.id))
              // Keys only when 密钥 was ticked, whatever the file has; without them, the ones here stay.
              .map(p => (picked.has('keys') ? p : withOwnSecrets(p, saved.find(s => s.id === p?.id), { snapshot: text })))
            // One kept that has no key here gets the file's: the backup was read in once without its keys.
            let filled = 0
            const base = replace || !picked.has('keys') || archive?.format !== PROVIDERS_FORMAT ? saved : saved.map(here => {
              const same = all.find(p => p?.id === here.id)
              try {
                const full = same ? withKeyOf(here, same) : null
                if (full) filled++
                return full ?? here
              } catch (error) {
                fail('keys', here.name, error)
                return here
              }
            })
            const kept = all.length - incoming.length
            if (kept) count('kept', 'providers', kept)
            if (filled && !incoming.length) await store.saveProviders(base)
            if (incoming.length && archive?.format === PROVIDERS_FORMAT) {
              const merged = importProviders(base, { ...archive, providers: incoming })
              await store.saveProviders(merged.list)
              if (merged.added.length) count('added', 'providers', merged.added.length)
              if (merged.updated.length) count('replaced', 'providers', merged.updated.length)
              for (const failed of merged.failed) fail('providers', failed, '')
              if (merged.keyless.length) report.keyless = merged.keyless
              // From a snapshot, which has no keys: one deleted since comes back without the key it had.
              const without = text ? incoming.filter(p => p.hadKey === true && !saved.some(s => s.id === p.id)).map(p => String(p.name)) : []
              if (without.length) report.keyless = [...(report.keyless ?? []), ...without]
            }
            if (filled) count('added', 'keys', filled)
          }
          for (const [name, entry] of sorted.root) {
            if (!/^comfy-workflow(-[\w-]+)?\.json$/.test(name)) continue
            const here = await exists(at(name))
            if (here && !replace) continue
            await placeFile(entry, at(name))
          }
        } catch (error) {
          fail('providers', 'providers.json', error)
        }
        tick()
      }
      if (take('keys')) {
        for (const name of KEY_FILES) {
          const entry = sorted.root.get(name)
          const opened = keys?.files[name]
          if (!entry && opened === undefined) continue
          try {
            const here = await exists(at(name))
            if (here && !replace) count('kept', 'keys')
            else {
              if (opened !== undefined) await writeJson(at(name), opened)
              else {
                JSON.parse((await zip.read(entry, 1024 * 1024)).toString('utf8'))
                await placeFile(entry, at(name))
              }
              count(here ? 'replaced' : 'added', 'keys')
            }
          } catch (error) {
            fail('keys', name, error)
          }
        }
      }

      // 角色卡: each folder whole. The 抽图历史 in it only when ticked.
      if (take('cards')) {
        for (const [id, files] of sorted.cards) {
          progress.step = 'cards'
          try {
            const own = files.filter(([, rel]) => history || !(rel === 'history.json' || rel.startsWith('history/')))
            const cardEntry = own.find(([, rel]) => rel === 'card.json')?.[0]
            if (!cardEntry) throw new Error('no card.json')
            const card = await jsonOf(cardEntry)
            if (!isRecord(card) || card.id !== id || typeof card.importedAt !== 'string') throw new Error('card.json does not match its folder')
            const target = at('cards', id)
            const here = await exists(path.join(target, 'card.json'))
            // 直接聊天's card is on every device: taken or not as asked, never counted as a card.
            const counted = id !== DIRECT_CARD
            if (here && !replace) {
              if (counted) count('kept', 'cards')
            } else {
              if (text) await placeCardText(card, own.filter(([, rel]) => rel !== 'card.json' && !CARD_ASSETS.test(rel)), sorted.cardText.get(id), { jsonOf, placeEach })
              else await placeFolder(own, target)
              if (counted) count(here ? 'replaced' : 'added', 'cards')
            }
          } catch (error) {
            fail('cards', id, error)
          }
          tick()
        }
        for (const [group, files] of sorted.forge) {
          try {
            const own = files.filter(([, rel]) => history || !/\.history\//.test(rel))
            const main = own.find(([, rel]) => rel === `${group}.json`)
            const here = await exists(at('forge', `${group}.json`))
            if (here && !replace) count('kept', 'drafts')
            else {
              if (main) JSON.parse((await zip.read(main[0])).toString('utf8'))
              const base = path.basename(group)
              // The draft's own files and folder (<id>.history/), none of the others in forge/.
              const folder = path.dirname(at('forge', ...group.split('/')))
              if (!text) for (const name of await readdir(folder).catch(() => [])) {
                if (name === `${base}.json` || name.startsWith(`${base}.`)) await rm(path.join(folder, name), { recursive: true, force: true })
              }
              for (const [entry, rel] of own) await placeFile(entry, at('forge', ...rel.split('/')))
              count(here ? 'replaced' : 'added', 'drafts')
            }
          } catch (error) {
            fail('cards', group, error)
          }
          tick()
        }
        await mergeOrders(zip, sorted, replace, text)
        if (text) await placeEach(sorted.plotDrafts, at(PLOT_DRAFTS)).catch(error => fail('cards', PLOT_DRAFTS, error))
        // What the frames kept, an owner a file: kept unless replacing (an owner's storage is one, as a card is). Where there
        // was none it is as old as it was in the backup: 多端同步 goes by the time, and what the first device has played since
        // must not give way to it.
        const backedUp = Math.min(Date.parse(sorted.manifest.exportedAt) || Date.now(), Date.now())
        for (const [name, entry] of sorted.frameStorage) {
          try {
            const kept = await jsonOf(entry)
            if (!isRecord(kept) || typeof kept.owner !== 'string' || !isRecord(kept.data)) throw new Error('not a frame storage file')
            const target = at('frame-storage', name)
            const here = await exists(target)
            if (here && !replace) count('kept', 'frameStorage')
            else {
              if (name.startsWith('batch-')) {
                if (!/^plugin:[\w-]{1,100}$/.test(kept.owner) || name !== 'batch-' + frameStorageName(kept.owner) || !kept.batch) throw new Error('Invalid plugin snapshot')
                // Restore the data, not a grant from a different device or an old revision. Written once the chats
                // are in place (below: only the rows of chats that are there then).
                // Put in the place of what is here, it is changed now, all of it (frame-storage.mjs withTimes).
                const times = chat => [Date.now(), Math.min(Number(kept.batch.at?.[chat]?.[1]) || backedUp, backedUp)]
                const batch = { ...checkedStorage(kept.batch), expanded: false, revision: randomUUID(), at: here ? undefined : Object.fromEntries(kept.batch.rows.map(([chat]) => [chat, times(chat)])) }
                if (text) {
                  // This device's own: the room the player gave it stays, and so do the rows of the chats the snapshot
                  // does not put back (made since, or left out of it).
                  let now = null
                  try {
                    now = checkedStorage((await readJsonOr(target, null))?.batch)
                  } catch { /* damaged since: the snapshot's alone */ }
                  batch.expanded = kept.batch.expanded || now?.expanded === true
                  batch.rows = [...batch.rows.filter(([chat]) => chat === '*' || sorted.chats.has(chat)), ...(now?.rows ?? []).filter(([chat]) => chat !== '*' && !sorted.chats.has(chat))]
                }
                batches.push({ name, target, here, owner: kept.owner, batch })
                continue
              }
              await placeFile(entry, target)
              if (!here) await utimes(target, backedUp / 1000, backedUp / 1000).catch(() => {})
              count(here ? 'replaced' : 'added', 'frameStorage')
            }
          } catch (error) {
            fail('cards', `frame-storage/${name}`, error)
          }
        }
      }

      const cardIds = new Set([DIRECT_CARD, ...(await readdir(store.dirs.cards).catch(() => [])).filter(name => SAFE_ID.test(name))])
      const bookIds = new Set((await readdir(store.dirs.books).catch(() => [])).filter(name => name.endsWith('.json')).map(name => name.slice(0, -5)))
      const presetIds = new Set((await readdir(store.dirs.presets).catch(() => [])).filter(name => name.endsWith('.json')).map(name => name.slice(0, -5)))

      // The books a card mounts that this device has none of are let go of (they would be looked for every turn).
      if (take('cards')) {
        for (const id of sorted.cards.keys()) {
          const file = at('cards', id, 'card.json')
          const card = await readJsonOr(file, null)
          if (!Array.isArray(card?.worldbookIds)) continue
          const kept = card.worldbookIds.filter(bookId => bookIds.has(bookId))
          if (kept.length !== card.worldbookIds.length) await writeJson(file, { ...card, worldbookIds: kept })
        }
      }

      // 对话: each chat and its pictures; one whose card is on neither side is left out.
      if (take('chats')) {
        progress.step = 'chats'
        const omittedGuides = new Set(omissions(sorted.manifest).filter(item => item.kind === 'guides').map(item => item.id))
        for (const [id, entry] of sorted.chats) {
          try {
            if (text) {
              const live = await readFile(at('chats', `${id}.json`)).catch(() => null)
              // As it is already: not written again, so its time and the other devices' copy stay.
              if (live && digest(live) === digest(await zip.read(entry, CHAT_ENTRY_LIMIT))) {
                await placeGuide(id, sorted.guides.get(id), placeEach)
                count('kept', 'chats')
                tick()
                continue
              }
              // One that cannot be read any more must not keep the readable one out: kept beside it.
              if (live) await store.getChat(id).catch(async error => {
                if (error.status === 500) await renameOver(at('chats', `${id}.json`), at('chats', `${id}.json.bad-${Date.now()}`))
              })
            }
            const snapshot = await restoreSnapshot(store, id)
            let chat = checkedChat(await jsonOf(entry), id)
            if (!cardIds.has(String(chat.cardId))) {
              report.skipped.push({ kind: 'chats', what: String(chat.title || id), reason: 'no-card' })
              tick()
              continue
            }
            const here = snapshot.chat !== null
            if (here && !replace) {
              count('kept', 'chats')
              tick()
              continue
            }
            // Ordinary absence means deletion on replace. A guide the exporter could not take is different:
            // keep its local story and pictures with it, rather than binding it to another version of the story.
            if (replace && !text && snapshot.guide && !sorted.guides.has(id) && omittedGuides.has(id)) {
              report.skipped.push({ kind: 'chats', what: String(chat.title || id), reason: 'missing-guide' })
              tick()
              continue
            }
            const old = new Set(history ? [] : oldImageFiles(chat))
            if (!history) chat = { ...chat, nodes: withoutOldImages(chat.nodes) }
            // What it points at that this device does not have: let go of, as when a preset or book is deleted.
            if (chat.presetId && !isBuiltinPreset(chat.presetId) && !presetIds.has(chat.presetId)) chat.presetId = null
            // The card's own book (server/chats.mjs booksForCard) is in the card, not among the books.
            if (Array.isArray(chat.bookIds)) chat.bookIds = chat.bookIds.filter(bookId => bookIds.has(bookId) || bookId === `card-${chat.cardId}`)
            const pictures = (sorted.media.get(id) ?? []).filter(([, rel]) => !old.has(rel))
            // Check the entire unit before moving any live attachment. In
            // particular, a bad guide must not leave the new story installed.
            const talk = sorted.guides.get(id)
            let guide = null
            if (talk) {
              const contents = await zip.read(talk, CHAT_ENTRY_LIMIT)
              const session = JSON.parse(contents.toString('utf8'))
              if (!isRecord(session) || (session.chatId && session.chatId !== id) || !Array.isArray(session.turns)) throw new Error(msg`备份里的剧情向导记录与对话不符，未替换。`)
              const file = path.join(stage, 'guide-' + randomBytes(6).toString('hex'))
              await mkdir(stage, { recursive: true })
              await writeFile(file, contents, { flag: 'wx' })
              await flushCompanion(file)
              guide = { file, proof: digest(contents) }
            }
            let media = null
            if (pictures.length) {
              const hashes = new Map()
              const file = await stageFolder(pictures, at('media', id), hashes)
              media = { file, proof: mediaDigest(hashes) }
            }
            // Not replacing, to restoreChat: what the zip lacks stays (a text snapshot has no picture).
            await restoreChat(store, { ...chat, id }, { snapshot, media, guide, replace: replace && !text, busy: chatBusy })
            // Its own 我的头像: named by what it is, so one here already is the same picture.
            const face = AVATAR_FILE.test(String(chat.avatar ?? '')) ? sorted.ui.get(chat.avatar) : null
            if (face && !(await exists(at('ui', chat.avatar)))) await placeFile(face, at('ui', chat.avatar))
            if (text) (report.chats ??= []).push({ id, cardId: chat.cardId })
            count(here ? 'replaced' : 'added', 'chats')
          } catch (error) {
            fail('chats', id, error)
          }
          tick()
        }
      }

      // A plugin's batches are rows of [chat, key, value] (plugin-storage.mjs; '*' for what it keeps across chats): only
      // that and those of chats this device has now, its own and the ones that just came, are kept. The rows of a chat that is nowhere (its card on neither side, 对话
      // not ticked) would count against the plugin's room for good, with no chat to delete to let go of them.
      if (batches.length) {
        const chatIds = new Set((await readdir(store.dirs.chats).catch(() => [])).filter(name => name.endsWith('.json')).map(name => name.slice(0, -5)))
        for (const { name, target, here, owner, batch } of batches) {
          try {
            await writeJson(target, { owner, data: {}, batch: { ...batch, rows: batch.rows.filter(([chat]) => chat === '*' || chatIds.has(chat)) } })
            count(here ? 'replaced' : 'added', 'frameStorage')
          } catch (error) {
            fail('cards', `frame-storage/${name}`, error)
          }
        }
      }

      if (take('settings') || take('presets') || take('books') || take('providers')) {
        progress.step = 'settings'
        try {
          await mergeSettings(zip, sorted, picked, replace, { bookIds, presetIds, placeFile, count, text })
        } catch (error) {
          fail('settings', 'settings.json', error)
        }
        tick()
      }
      if (take('settings')) {
        const entry = sorted.root.get('model-context.json')
        if (entry) {
          try {
            const heard = await jsonOf(entry)
            if (isRecord(heard)) {
              const local = await store.getModelContext()
              await store.learnModelContext(replace ? heard : Object.fromEntries(Object.entries(heard).filter(([key]) => !(key in local))))
            }
          } catch (error) {
            fail('settings', 'model-context.json', error)
          }
        }
      }
      if (take('usage')) {
        const entry = sorted.root.get('usage.jsonl')
        if (entry) {
          try {
            const lines = (await zip.read(entry, 256 * 1024 * 1024)).toString('utf8').split('\n').filter(line => line.trim())
            const file = at('usage.jsonl')
            const local = await readFile(file, 'utf8').catch(() => '')
            const have = new Set(local.split('\n'))
            const fresh = lines.filter(line => !have.has(line))
            if (fresh.length) await writeFile(file, `${local && !local.endsWith('\n') ? '\n' : ''}${fresh.join('\n')}\n`, { flag: 'a' })
            count('added', 'usage', fresh.length)
          } catch (error) {
            fail('usage', 'usage.jsonl', error)
          }
        }
        tick()
      }
      if (take('extensions') && extensions) {
        progress.step = 'extensions'
        const listed = sorted.root.get('extensions.json') ? await jsonOf(sorted.root.get('extensions.json')).catch(() => null) : null
        for (const record of Array.isArray(listed?.list) ? listed.list : []) {
          try {
            const files = []
            for (const [entry, name] of sorted.extensions.get(`${record?.id}/${record?.print}`) ?? []) files.push({ name, data: await zip.read(entry) })
            const data = sorted.extensionData.get(record?.id)
            count(await extensions.adopt({ record, files, data: data ? await jsonOf(data) : null }, { replace }), 'extensions')
          } catch (error) {
            fail('extensions', record?.name ?? 'extensions.json', error)
          }
        }
      }
      progress.done = progress.total
      return report
    } finally {
      await zip.close().catch(() => {})
      await rm(stage, { recursive: true, force: true }).catch(() => {})
      await rmdir(at('backup-import')).catch(() => {})
    }
  }

  /** The plot guide's talk of a chat that is as it was: put back alone when it is not. */
  const placeGuide = (id, entry, placeEach) => (entry ? placeEach([[entry, `${id}.json`]], at('guides')) : null)

  /**
   * A card's words back as the snapshot has them: its lists, the JSON inside its picture (the picture as it is now), and
   * last card.json, which says whether there is a picture by whether there is one.
   */
  async function placeCardText(card, files, textEntry, { jsonOf, placeEach }) {
    await placeEach(files, at('cards', card.id))
    const picture = await readFile(store.avatarPath(card.id)).catch(() => null)
    const source = files.find(([, rel]) => rel === 'source.json')
    // One without a picture then had its JSON beside it: a picture since carries that.
    const raw = textEntry ? await jsonOf(textEntry) ?? (source ? await jsonOf(source[0]) : null) : null
    let written = Boolean(picture)
    if (textEntry && picture && !same(rawOfPicture(picture), raw)) {
      let png = null
      try {
        png = raw ? writeCardPng(picture, raw) : withoutCard(picture)
      } catch {
        // A picture that is no PNG carries no words.
        written = false
      }
      // Never a picture other than the one there.
      if (png && pictureMark(png) === pictureMark(picture)) {
        const temp = `${store.avatarPath(card.id)}.importing-${randomBytes(3).toString('hex')}`
        await writeFile(temp, png)
        await renameOver(temp, store.avatarPath(card.id))
      }
    }
    // No picture to carry them (deleted since): beside the card, where a card imported from a JSON keeps its own.
    if (raw && !written && !source) await writeJson(store.sourcePath(card.id), raw)
    // None then, neither in a picture nor beside it.
    if (textEntry && !raw) await rm(store.sourcePath(card.id), { force: true })
    const next = { ...card, hasAvatar: Boolean(picture) }
    if (next.coverArt && !(await exists(store.coverArtPath(card.id)))) delete next.coverArt
    await writeJson(at('cards', card.id, 'card.json'), next)
  }

  /**
   * The global scripts and plugins of a snapshot, and after them those that came since, whole (each script with its
   * switch, a plugin with its record, pages and what the player lets it do). → { meta, scripts, pages }.
   */
  async function withLaterGlobals(meta, texts, pages) {
    const [here, hereTexts, herePages] = await Promise.all(GLOBAL_SCRIPT_FILES.map(name => readJsonOr(at(name), {})))
    const list = value => (Array.isArray(value) ? value : [])
    const ids = new Set(list(meta.plugins).map(one => one?.id))
    const keyOf = script => (script?.plugin ? `plugin ${script.plugin}` : `script ${script?.id || script?.name}`)
    const scripts = [...list(texts?.scripts)]
    const switches = [...meta.helperList]
    const had = new Set(scripts.map(keyOf))
    list(hereTexts?.scripts).forEach((script, i) => {
      if (had.has(keyOf(script)) || (script?.plugin && ids.has(script.plugin))) return
      scripts.push(script)
      switches.push(list(here?.helperList)[i] ?? { name: script?.name ?? '', on: false })
    })
    const permissions = kind => ({ ...here?.scriptPermissions?.[kind], ...meta.scriptPermissions?.[kind] })
    return {
      scripts,
      pages: { ...(isRecord(herePages) ? herePages : {}), ...(isRecord(pages) ? pages : {}) },
      meta: {
        ...here,
        ...meta,
        helperList: switches,
        plugins: [...list(meta.plugins), ...list(here?.plugins).filter(one => !ids.has(one?.id))],
        gonePlugins: list(here?.gonePlugins).filter(one => !ids.has(one?.id)),
        scriptPermissions: { ...here?.scriptPermissions, ...meta.scriptPermissions, byScript: permissions('byScript'), byPlugin: permissions('byPlugin') },
      },
    }
  }

  /** 正则, 正则集, 你的角色, 文风, 屏蔽词, 提示词库: item by item, by id. `text`: the file's order and default too, what came since after. */
  async function mergeLists(zip, sorted, replace, { count, fail, placeFile, text = false }) {
    const read = async name => {
      const entry = sorted.root.get(name)
      return entry ? readJsonEntry(zip, entry).catch(error => {
        fail('lists', name, error)
        return null
      }) : null
    }
    /** `incoming` merged into `local` by id: new ones added, ones here kept or replaced. */
    const byId = (local, incoming, kind) => {
      if (text) {
        const items = incoming.filter(isRecord)
        count('replaced', kind, items.length)
        const has = new Set(items.map(item => item.id))
        return [...items, ...local.filter(item => (item?.id ? !has.has(item.id) : !items.some(one => same(one, item))))]
      }
      const out = [...local]
      for (const item of incoming) {
        if (!isRecord(item)) continue
        const index = item.id ? out.findIndex(have => have?.id === item.id) : out.findIndex(have => same(have, item))
        if (index < 0) {
          out.push(item)
          count('added', kind)
        } else if (replace && !same(out[index], item)) {
          out[index] = item
          count('replaced', kind)
        } else count('kept', kind)
      }
      return out
    }
    const regex = await read('regex.json')
    if (Array.isArray(regex?.scripts)) await store.saveRegex(byId(await store.getRegex(), regex.scripts, 'regex'))
    const sets = await read('regex-sets.json')
    if (Array.isArray(sets?.sets)) await store.updateRegexSets(local => byId(local, sets.sets, 'regexSets'))
    // 我的头像: named by what they are, so one here already is the same picture.
    for (const [name, entry] of sorted.ui) if (AVATAR_FILE.test(name) && !(await exists(at('ui', name)))) await placeFile(entry, at('ui', name))
    for (const [kind, name] of Object.entries(LIST_FILES)) {
      const value = await read(name)
      if (!Array.isArray(value?.items)) continue
      const savedBefore = await exists(at(name))
      await store.updateList(kind, local => {
        const incoming = cleanList(kind, value)
        // Never set up here (only the item made from the old single setting): the file's list as it is.
        if (!savedBefore) {
          count('added', kind === 'persona' ? 'personas' : 'styles', incoming.items.length)
          return incoming
        }
        // A file from before 4.0.1 says nothing of 我的头像.
        const items = byId(local.items, kind === 'persona' ? keepAvatars(incoming.items, local.items) : incoming.items, kind === 'persona' ? 'personas' : 'styles')
        const cards = replace ? { ...local.cards, ...incoming.cards } : { ...incoming.cards, ...local.cards }
        return { defaultId: text ? incoming.defaultId : local.defaultId, items, cards }
      })
    }
    const legacy = sorted.root.get('persona.json')
    if (legacy && !(await exists(at('persona.json'))) && !(await exists(at('personas.json')))) await placeFile(legacy, at('persona.json'))
    const words = await read('blockwords.json')
    if (Array.isArray(words?.words)) await store.saveBlockWords(byId(await store.getBlockWords(), words.words, 'blockwords'))
    const library = await read('prompt-library.json')
    if (Array.isArray(library?.entries)) {
      const file = at('prompt-library.json')
      const local = await readJsonOr(file, null)
      const entries = byId(Array.isArray(local?.entries) ? local.entries : [], library.entries, 'prompts')
      // The pictures saved with the library: each the file of an entry that is now the file's.
      const wanted = new Set(entries.map(entry => entry?.own).filter(Boolean))
      for (const [entry, name] of sorted.library) {
        if (!wanted.has(name)) continue
        const target = at('prompt-library', name)
        if ((await exists(target)) && !replace) continue
        await placeFile(entry, target)
      }
      await writeJson(file, { ...(isRecord(local) ? local : {}), entries })
    }
  }

  /** 拖拽排序 and 分组 order, and which cards may call the model from scripts. */
  async function mergeOrders(zip, sorted, replace, text = false) {
    // A snapshot's order first, and after it what is new since.
    const together = (local, incoming) => (text ? [...incoming, ...local.filter(one => !incoming.includes(one))] : [...local, ...incoming.filter(one => !local.includes(one))])
    const read = async name => (sorted.root.get(name) ? readJsonEntry(zip, sorted.root.get(name)).catch(() => null) : null)
    const order = await read('card-order.json')
    if (Array.isArray(order?.ids)) {
      const local = await store.getCardOrder()
      await store.saveCardOrder(together(local, order.ids))
    }
    const groups = await read('group-order.json')
    if (Array.isArray(groups?.names)) {
      const local = await store.getGroupOrder()
      await store.saveGroupOrder(together(local, groups.names))
    }
    const permissions = await read('script-permissions.json')
    if (isRecord(permissions)) {
      const file = at('script-permissions.json')
      const local = await readJsonOr(file, {})
      await writeFile(file, JSON.stringify(replace ? { ...local, ...permissions } : { ...permissions, ...(isRecord(local) ? local : {}) }))
    }
  }

  /**
   * The file's settings for the ticked kinds: on this device's defaults, or over what it has when replacing. Books
   * and presets this device does not have are let go of. The background picture comes with 外观.
   */
  async function mergeSettings(zip, sorted, picked, replace, { bookIds, presetIds, placeFile, count, text = false }) {
    const entry = sorted.root.get('settings.json')
    if (!entry) return
    const incoming = await readJsonEntry(zip, entry)
    if (!isRecord(incoming)) return
    const [current, base] = await Promise.all([store.getSettings(), defaults()])
    // A snapshot's, and after them those of the cards that came since.
    if (text && isRecord(incoming.cardPresets)) {
      const later = Object.entries(current.cardPresets).filter(([cardId, presetId]) => !sorted.cards.has(cardId) && (isBuiltinPreset(presetId) || presetIds.has(presetId)))
      incoming.cardPresets = { ...Object.fromEntries(later), ...incoming.cardPresets }
    }
    const patch = {}
    for (const [key, value] of Object.entries(incoming)) {
      if (LOCAL_SETTINGS.has(key) || !(key in current) || !picked.has(settingsKind(key))) continue
      if (!replace && !same(current[key], base[key])) continue
      if (same(current[key], value)) continue
      patch[key] = value
    }
    if (isRecord(patch.media)) {
      // This device's own addresses stay; a value this build would refuse leaves the 配图 and 朗读 settings as they are.
      const local = Object.fromEntries(LOCAL_MEDIA.filter(key => current.media?.[key] !== undefined).map(key => [key, current.media[key]]))
      patch.media = { ...current.media, ...patch.media, ...local }
      try {
        cleanMedia(patch.media)
      } catch {
        delete patch.media
      }
    } else delete patch.media
    if (Array.isArray(patch.globalBookIds)) patch.globalBookIds = [...new Set([...(replace ? [] : current.globalBookIds), ...patch.globalBookIds])].filter(id => bookIds.has(id))
    if (typeof patch.presetId === 'string' && patch.presetId && !isBuiltinPreset(patch.presetId) && !presetIds.has(patch.presetId)) delete patch.presetId
    let backdrop
    if (isRecord(patch.appearance)) {
      const name = patch.appearance.backdrop
      const picture = name ? sorted.ui.get(name) : null
      if (picture) {
        await placeFile(picture, at('ui', name))
        backdrop = name
      } else if (text && (!name || (SEGMENT.test(name) && (await exists(at('ui', name)))))) backdrop = name ?? ''
      else backdrop = current.appearance?.backdrop ?? ''
    }
    if (!Object.keys(patch).length) return
    await store.saveSettings(patch, backdrop === undefined ? {} : { backdrop })
    count(replace ? 'replaced' : 'added', 'settings', Object.keys(patch).length)
  }

  /** Before an export: what stays behind, and the chats and guides exportTo must still find. */
  async function checkExport(include) {
    const picked = cleanInclude(include)
    const chats = []
    const guides = []
    const left = picked.has('chats') ? await visitChats(picked, (id, name, chat, text, guide) => {
      chats.push(id)
      if (guide) guides.push(id)
    }) : []
    for (const item of left) if (item.kind === 'guides') guides.push(item.id)
    return { left, chats, guides }
  }
  return { survey, checkExport, exportTo, exportText, restoreText, inspect, openKeys, startImport, status }
}

/** A name for the zip: CicaTavern-backup-20261118-2130.zip. */
export function backupName(when = new Date()) {
  const pad = n => String(n).padStart(2, '0')
  return `CicaTavern-backup-${when.getFullYear()}${pad(when.getMonth() + 1)}${pad(when.getDate())}-${pad(when.getHours())}${pad(when.getMinutes())}.zip`
}

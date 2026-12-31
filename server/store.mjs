// @ts-check
// Plain JSON-file storage under one data root. Every write goes through a
// temp file + rename so a crash mid-write never leaves a half-written JSON.
import { AsyncLocalStorage } from 'node:async_hooks'
import { copyFile, lstat, mkdir, open, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises'
import { randomBytes, randomUUID } from 'node:crypto'
import { homedir } from 'node:os'
import path from 'node:path'
import { cleanProxySetting } from './proxy.mjs'
import { cleanBasic, cleanBuiltinEdits, cleanVn } from '../web/shared/basic.js'
import { cleanAppearance } from '../web/shared/appearance.js'
import { cleanList, DEFAULT_ITEM, defaultOf } from '../web/shared/personas.js'
import { cleanCompaction, cleanMemory, cleanToolPrompts } from './context.mjs'
import { span } from './perf.mjs'
import { unpackChat, isPacked } from './chat-form.mjs'
import { packChat } from './chat-pack.mjs'
import { createRecentChatText, readChatText } from './chat-source.mjs'

/** @import { Stats } from 'node:fs' */
/** @import { Card, HelperItem, HelperScript, KeptPreset, Persona, PickList, RegexScript, Style } from '../types/card.d.ts' */
/** @import { Chat } from '../types/chat.d.ts' */
/** @import { Appearance, ModelTraits, Provider, QuickReplies, Settings } from '../types/settings.d.ts' */
/** @import { WorldBook } from '../types/worldbook.d.ts' */

/** @typedef {ReturnType<typeof createStore>} Store */
/** What a save changes of the settings: a field left out (or undefined) stays, and the look is put together field by field. @typedef {Partial<Omit<Settings, 'appearance'>> & { appearance?: Partial<Appearance> }} SettingsPatch */
/** The settings as a save returns them; without the counts where the save was one already done. @typedef {Settings & { [GLOBAL_VARS_REV]?: Record<string, number> }} SavedSettings */
/** 正则集: scripts for the cards ticked for it (regex.mjs); `cardIds` their ids. @typedef {{ id: string, name: string, description: string, cardIds: any, scripts: RegexScript[], createdAt: string }} RegexSet */
/** 屏蔽词: one of them. @typedef {ReturnType<typeof import('../web/shared/blockwords.js').normalizeBlockWords>[number]} BlockWord */
/**
 * 全局脚本 and 插件 as kept: `plugin` on an item whose it is, `plugins` and `gonePlugins` as plugins.mjs and
 * global-scripts.mjs clean them where they read them.
 * @typedef {{ helperList: (HelperItem & { plugin?: string })[], helperReadAt: string, scriptPermissions: Record<string, any>, plugins: Record<string, any>[], gonePlugins?: Record<string, any>[], pluginModels?: Record<string, any>, compactor?: string }} GlobalScripts
 */
/** What the listeners are told: of a chat, a card (the card list when it has no `id`) or the extensions. @typedef {{ kind: 'chat' | 'card' | 'extensions', id?: string, cardId?: string | null, deleted?: boolean }} StoreChange */
/** A data file found damaged: mended as it was read, or moved aside, or left where it is. @typedef {{ file: string, mended?: boolean, movedTo?: string, message?: string }} DamagedReport */
/** @typedef {(report: DamagedReport) => void} TellDamaged */
/** What a list learned of a big chat's file, for the read that opens it next (chat-source.mjs fills it in). @typedef {{ value?: Chat, digest?: string, ticket?: symbol, hit?: boolean, mended?: boolean }} Handoff */
/** How a chat's file is read (chat-source.mjs readChatText). @typedef {{ native: boolean, handoff?: Handoff | null, recent?: ReturnType<typeof createRecentChatText> | null }} ChatSource */
/** A card in the list as `summarize` made it: null, and `error` what it threw, when it could not. @template Row @typedef {{ id: string, importedAt: string, workshopPending: boolean, summary: Row | null, error: any }} CardRow */
/** A chat in the list as `summarize` made it. @template Row @typedef {{ stamp: string, summarize: (chat: Chat) => Row, cardId: string, trial: boolean, id: string, updatedAt: string, summary: Row }} ChatHead */

/** @param {string} [dir] - the edition's folder under the home directory (edition.mjs dataDir). */
export function defaultDataRoot(dir = '.agent-tavern') {
  return process.env.AGENT_TAVERN_HOME || path.join(homedir(), dir)
}

export function newId() {
  return randomUUID().replace(/-/g, '').slice(0, 16)
}

const SAFE_ID = /^[a-zA-Z0-9_-]{1,64}$/
const DAMAGED_FILE = '有个数据文件坏了，读不出来，多半是存档时断电或强制关机。设置 → 更多 → 错误日志 里写了是哪个文件'
// A bounded duplicate-delivery window, not a queue: loading a file never replays an operation.
/** @param {any} raw settings.json as it was read @returns {string[]} */
const receipts = raw => Array.isArray(raw?._globalTurnIds)
  ? raw._globalTurnIds.slice(-256).filter(id => typeof id === 'string' && SAFE_ID.test(id)) : []

// 全局变量的写入版本: each name's count of the saves that changed it, whoever wrote (a turn, a page, a script, the
// settings), kept in settings.json beside the settings, never in their views, sync or exports. An opening that wrote
// one keeps the count it left, so a switch of opening sees it changed since, even if back to the same value.
// (`GLOBAL_VARS_REV` on what a save returns; the second argument of updateSettings' `change`.)
export const GLOBAL_VARS_REV = Symbol('globalVarsRev')
const GLOBAL_VARS_REV_MAX = 5000
/** @param {any} raw settings.json as it was read @returns {Record<string, number>} */
const revsOf = raw => (raw?._globalVarsRev && typeof raw._globalVarsRev === 'object' && !Array.isArray(raw._globalVarsRev)
  ? Object.fromEntries(Object.entries(raw._globalVarsRev).filter(([, count]) => Number.isInteger(count) && count > 0)) : {})
/**
 * `revs` with one more for each name whose value differs between `before` and `after`.
 * @param {Record<string, number>} revs
 * @param {Record<string, any>} [before]
 * @param {Record<string, any>} [after]
 */
function bumpRevs(revs, before = {}, after = {}) {
  const next = { ...revs }
  for (const name of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (JSON.stringify(before[name]) !== JSON.stringify(after[name])) next[name] = (next[name] ?? 0) + 1
  }
  const names = Object.keys(next)
  // Bounded: names no longer there go first.
  if (names.length > GLOBAL_VARS_REV_MAX) for (const name of names.filter(one => !Object.hasOwn(after, one)).slice(0, names.length - GLOBAL_VARS_REV_MAX)) delete next[name]
  return next
}

/** @param {unknown} id @returns {string} */
function checkId(id) {
  if (typeof id !== 'string' || !SAFE_ID.test(id)) throw httpError(400, '无效的 ID')
  return id
}

/** @param {number} status @param {string} message */
export function httpError(status, message) {
  const error = /** @type {Error & { status: number }} */ (new Error(message))
  error.status = status
  return error
}

/**
 * JSON the store wrote never holds a raw control character (JSON.stringify escapes them). One that does was damaged
 * on disk (a computer switched off mid-save can leave a run of zero bytes in a file) or edited by hand; JSON.parse
 * then fails with "Bad control character in string literal". Drops the zero bytes, escapes the other control
 * characters inside strings and drops them outside: the text unchanged when there was nothing to mend.
 * @param {string} text
 */
export function mendControlChars(text) {
  const parts = []
  let start = 0
  let inString = false
  let escaped = false
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i)
    if (code < 0x20 && (inString || (code !== 0x09 && code !== 0x0a && code !== 0x0d))) {
      parts.push(text.slice(start, i))
      if (inString && code !== 0) parts.push(`\\u${code.toString(16).padStart(4, '0')}`)
      start = i + 1
      escaped = false
      continue
    }
    if (escaped) escaped = false
    else if (code === 0x5c) escaped = inString
    else if (code === 0x22) inString = !inString
  }
  if (!parts.length) return text
  parts.push(text.slice(start))
  return parts.join('')
}

/** Parsed `text`; one damaged by control characters, mended (`mended` set). Throws what JSON.parse threw otherwise. @param {string} text @returns {{ value: any, mended: boolean }} */
function parseStored(text) {
  try {
    return { value: JSON.parse(text), mended: false }
  } catch (error) {
    const mended = mendControlChars(text)
    if (mended === text) throw error
    try {
      return { value: JSON.parse(mended), mended: true }
    } catch {
      throw error
    }
  }
}

/**
 * `file` as JSON, `fallback` when there is none. One that had to be mended is read as mended and `damaged` is told
 * ({ file, mended: true }, once per damaged state of the file) after the original was copied to <file>.bad-<time>:
 * the next save writes it clean. One that cannot be read at all throws its SyntaxError with `unreadable` set.
 * @param {string} file
 * @param {any} fallback
 * @param {TellDamaged | null} [damaged]
 * @param {ChatSource | null} [source] - for a chat.
 * @returns {Promise<any>}
 */
async function readJson(file, fallback, damaged, source = null) {
  let text
  try {
    text = source ? await readChatText(file, /** @type {Parameters<typeof readChatText>[1]} */ (source)) : await readFile(file, 'utf8')
    if (source?.handoff?.hit) return source.handoff.value
  } catch (error) {
    if (error.code === 'ENOENT') return fallback
    throw error
  }
  let read
  try {
    read = parseStored(text)
  } catch (error) {
    source?.recent?.discard(file)
    error.unreadable = file
    throw error
  }
  if (read.mended) {
    source?.recent?.discard(file)
    if (source?.handoff) source.handoff.mended = true
    const key = `${file}\0${text.length}`
    if (!mendedFiles.has(key)) {
      mendedFiles.add(key)
      await copyFile(file, `${file}.bad-${Date.now()}`).catch(() => {})
      damaged?.({ file, mended: true })
    }
  }
  return read.value
}
/** @type {Set<string>} */
const mendedFiles = new Set()

/**
 * readJson for a list: a file that cannot be read is moved aside to <file>.bad-<time> (kept to recover by hand)
 * and left out, `damaged` told ({ file, movedTo }), so one broken chat or card does not stop the whole list.
 * @param {string} file
 * @param {TellDamaged | null} [damaged]
 * @param {ChatSource | null} [source]
 * @returns {Promise<any>} null: left out
 */
async function readListed(file, damaged, source = null) {
  try {
    return await readJson(file, null, damaged, source)
  } catch (error) {
    if (!error.unreadable) throw error
    const movedTo = `${file}.bad-${Date.now()}`
    await rename(file, movedTo).catch(() => {})
    damaged?.({ file, movedTo, message: error.message })
    return null
  }
}

/**
 * A list a feature keeps in a file of its own (存档, scenes, sprites, the prompt library): `fallback` when there
 * is none yet. One that no longer parses (cut off by a write that was not atomic) is moved aside to
 * <file>.bad-<time> and read as `fallback`, as before, but kept to recover by hand instead of being written
 * over by the next save. Any other read error (Windows: a scanner holding the file) is thrown, so nothing
 * overwrites the list on the strength of a failed read.
 * @param {string} file
 * @param {any} [fallback]
 * @returns {Promise<any>} what the file holds, not checked
 */
export async function readJsonFile(file, fallback) {
  let text
  try {
    text = await readFile(file, 'utf8')
  } catch (error) {
    // ENOTDIR: a file where its folder would be (Windows says ENOENT to that too).
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return fallback
    throw error
  }
  try {
    return parseStored(text).value
  } catch {
    await rename(file, `${file}.bad-${Date.now()}`).catch(() => {})
    return fallback
  }
}

// Writes to one file, one after another: two at once would race each other's rename.
/** @type {Map<string, Promise<any>>} */
const writing = new Map() // file → its latest write

/**
 * `work` with no other write to `file` meanwhile (writeJson's included: `work` itself must not call it for that file).
 * @template T
 * @param {string} file
 * @param {() => T | Promise<T>} work
 * @returns {Promise<T>}
 */
export function lockFile(file, work) {
  const run = (writing.get(file) ?? Promise.resolve()).catch(() => {}).then(work)
  writing.set(file, run)
  run.finally(() => {
    if (writing.get(file) === run) writing.delete(file)
  }).catch(() => {})
  return run
}

/**
 * `value` as JSON into `file` through a temp file and a rename, so a write cut off never leaves half a file.
 * `still`: asked last, with everything ready and no other write to the file under way; false leaves the file as it
 * is (多端同步: the player saved it since). → whether it was written.
 * @param {string} file
 * @param {unknown} value
 * @param {object} [options]
 * @param {(() => unknown) | null} [options.still]
 * @param {(() => unknown) | null} [options.afterRename] - waited for with the file still locked.
 * @param {boolean} [options.compact]
 * @param {((tmp: string) => unknown) | null} [options.verify] - given the temp file before the rename; what it throws stops the write.
 * @returns {Promise<boolean>}
 */
export function writeJson(file, value, { still = null, afterRename = null, compact = false, verify = null } = {}) {
  const text = JSON.stringify(value, null, compact ? 0 : 1)
  return lockFile(file, async () => {
    await mkdir(path.dirname(file), { recursive: true })
    // A name of its own: two writes in one millisecond once shared one and mixed their bytes.
    const tmp = `${file}.${process.pid}.${randomBytes(6).toString('hex')}.tmp`
    try {
      // On disk before the rename: a computer switched off right after it otherwise could keep the new name over
      // contents never written, read back as a run of zero bytes ("Bad control character in string literal").
      const handle = await open(tmp, 'w')
      try {
        await handle.writeFile(text, 'utf8')
        await handle.sync()
      } finally {
        await handle.close()
      }
      if (verify) await verify(tmp)
      if (still && !(await still())) {
        await rm(tmp, { force: true })
        return false
      }
      await renameOver(tmp, file)
      if (afterRename) await afterRename()
      return true
    } catch (error) {
      await rm(tmp, { force: true }).catch(() => {})
      throw error
    }
  })
}

// A killed writer never gets to its catch. A second instance may start while the first
// is still writing (or suspended on a phone): age alone does not prove the file is idle.
/** @param {string} dir */
async function cleanChatTemps(dir) {
  const cutoff = Date.now() - 24 * 60 * 60 * 1000
  const names = await readdir(dir).catch(() => []) // cleanup is best effort
  for (const name of names) {
    const match = /^([a-zA-Z0-9_-]{1,64})\.json\.([1-9]\d{0,9})\.[a-f0-9]{12}\.tmp$/.exec(name)
    if (!match) continue
    const pid = Number(match[2])
    if (pid === process.pid || pid > 0x7fffffff) continue
    const file = path.join(dir, name)
    const info = await lstat(file).catch(() => null)
    if (!info?.isFile() || !(info.mtimeMs < cutoff)) continue
    try {
      process.kill(pid, 0) // probe only; alive (even a reused PID) or uncertain: leave it
    } catch (error) {
      if (error.code === 'ESRCH') await rm(file, { force: true }).catch(() => {})
    }
  }
}

// Windows refuses a rename onto a file someone is reading (EPERM, EACCES, EBUSY): tried again for a moment.
const RENAME_REFUSED = new Set(['EPERM', 'EACCES', 'EBUSY'])

/** rename, tried again a few times when Windows refuses it for a moment (a file just closed, a scanner looking). @param {string} from @param {string} to @returns {Promise<void>} */
export async function renameOver(from, to) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await rename(from, to)
    } catch (error) {
      // About 1.6 s in all: a virus scanner looking at the file just written held it past 0.7 s on a busy machine.
      if (attempt >= 12 || !RENAME_REFUSED.has(error.code)) throw error
      await new Promise(resolve => setTimeout(resolve, Math.min(25 * attempt, 250)))
    }
  }
}

/**
 * Read-change-save, one at a time per key: two at once, each saving what it read, lost the other's change.
 * A section already holding the key (a helper it calls) goes straight on, so nesting never waits on itself.
 * @returns {<R>(key: string, fn: () => R) => R | Promise<Awaited<R>>}
 */
function createLocks() {
  /** @type {Map<string, Promise<any>>} */
  const tails = new Map() // key → the latest section's promise
  /** @type {AsyncLocalStorage<Set<string>>} */
  const held = new AsyncLocalStorage() // the keys the running code holds
  return function locked(key, fn) {
    const holding = held.getStore()
    if (holding?.has(key)) return fn()
    /** @type {Promise<any>} */
    const run = (tails.get(key) ?? Promise.resolve()).catch(() => {}).then(() => held.run(new Set([...(holding ?? []), key]), fn))
    tails.set(key, run)
    run.finally(() => {
      if (tails.get(key) === run) tails.delete(key)
    }).catch(() => {})
    return run
  }
}

// Navigation only needs file stamps for unchanged entries. Bound concurrency
// on phones, preserve directory order on ties and never parse many large
// dossiers at once.
/** @param {Stats} info */
const listStamp = info => [info.ino, info.size, info.mtimeMs, info.ctimeMs].join(':')
/** @param {string} dir */
async function jsonFiles(dir) {
  try {
    return (await readdir(dir)).filter(name => name.endsWith('.json')).map(name => path.join(dir, name))
  } catch (error) {
    if (error.code === 'ENOENT') return []
    throw error
  }
}

/** @param {string} dir @returns {Promise<Map<string, Stats | null>>} */
async function listedStats(dir) {
  const files = await jsonFiles(dir)
  /** @type {Map<string, Stats | null>} */
  const found = new Map(files.map(file => [file, null]))
  let next = 0
  async function worker() {
    while (next < files.length) {
      const file = files[next++]
      found.set(file, await stat(file).catch(() => null))
    }
  }
  await Promise.all(Array.from({ length: Math.min(files.length, 8) }, worker))
  return found
}

/** @param {string} dir @param {TellDamaged} damaged @returns {Promise<any[]>} */
async function listJson(dir, damaged) {
  const items = []
  for (const file of await jsonFiles(dir)) {
    const value = await readListed(file, damaged)
    if (value) items.push(value)
  }
  return items
}

export const DEFAULT_SETTINGS = Object.freeze({
  model: 'sonnet',
  effort: 'low',
  thinking: 'off',
  showReasoning: false, // 显示思考过程: the model's own thinking, when its API gives it, shown folded above each reply
  language: '简体中文', // the language the model writes the story in
  uiLanguage: 'auto', // the page's own language (界面语言): 'zh' | 'en' | 'zh-Hant' | 'auto' = the browser's (server/i18n.mjs)
  scanDepth: 4,
  reinjectAfter: 6,
  stateRefreshEvery: 5,
  statePresent: true, // 只发在场角色的变量: a long state goes without the groups of characters not around (present.mjs)
  autoFillUpdate: true, // 自动补写变量: a reply without a readable update block gets one right after the turn
  autoFillChoices: true, // 自动补写选项: a built-in preset's reply without its <choices> gets them right after the turn
  autoContinue: true, // 自动续写: a reply cut at the output limit is written on from there, into the same reply
  replyToTop: true, // a reply written to its end is shown from its first line (not in the visual novel mode)
  dynamicStrip: 'rare', // when piled-up <动态设定> copies are stripped: 'often' | 'rare' | 'off' (dynamic.mjs)
  // 递归触发: 'off' | 'keyword' (entries found by keyword find more) | 'all' (always-on ones too) (worldbook.mjs triggeredEntries).
  // Off unless asked for: a book read from a novel names its people in nearly every entry, and on, one name brought
  // half of a 437-entry book (about 49 000 characters) every turn.
  worldRecursion: 'off',
  compaction: null, // 自动压缩: { auto, percent, cap, windows } (context.mjs cleanCompaction); null = its defaults
  memory: null, // 长期记忆（Beta）: { enabled, tidy: { enabled, every, model }, budget } (memory.mjs cleanMemory); null = all off
  toolPrompts: null, // 内置功能的附加提示词: { memory, check, forge, helper } (context.mjs cleanToolPrompts); null = none
  replyLength: 0, // target reply length in characters; 0 = no requirement
  presetId: '', // SillyTavern preset for new chats; empty = the built-in preset (basic.mjs)
  cardPresets: {}, // 这张卡的新对话用哪个预设: { <card id>: <preset id> }, a card not here follows presetId; set through PUT /api/cards/:id/preset
  basic: null, // the built-in preset's options (web/shared/basic.js); null = their defaults
  vn: null, // the visual novel preset's (视觉小说预设, the same file); null = its defaults
  basicEdits: null, // the built-in presets' own edits: rewritten and switched-off paragraphs, added entries, own regex
  vnEdits: null, // (web/shared/basic.js cleanBuiltinEdits); null = none; written through PUT /api/presets/basic|vn
  listen: 'local', // 'local' or 'lan'; applied on the next start
  subscription: 'on', // 'off' hides the Claude subscription models (API providers only)
  proxy: null, // 'none' | 'system' | an http(s) URL; null = the edition's default (proxy.mjs)
  // Connections nobody configured (隐私与网络; the public builds ask once, privacyNotice = the notice's version seen):
  cdnLibraries: true, // jQuery, Vue, Tailwind… from jsDelivr for cards built for Tavern Helper (web/compat.js)
  privacyNotice: 0,
  media: null, // pictures and voice (media.mjs cleanMedia); written through /api/media/settings only
  appearance: null, // colour style and background picture (web/shared/appearance.js); the picture itself through /api/appearance/backdrop only
  globalBookIds: [], // 全局世界书: imported books every chat uses, mounted or not (chats.mjs booksForCard); set through PUT /api/worldbooks/:id/global
  globalVars: {}, // app-wide variables: the template `global` scope (template.mjs), Tavern Helper's global variables
  // Plugins from the workshop that wrote into chats: { 'plugin:<id>': { print (its file's SHA-256), globals (wrote the global
  // variables) } } (chats.mjs workshopWriter, 第九次复核 X2, X3): the page holds what they wrote until it trusts that file.
  pluginWriters: {},
  // What the workshop's regex ever did here (SHA-256 of shared/regex.js contentOf), its sets deleted since too: a script's
  // replacement of a chat's regex never takes it in as the chat's own (http.mjs useWorkshopRegex, 第九次复核 X8).
  workshopRegexSeen: [],
  quickReplies: null, // 快捷回复: { show, items: [{ id, label, text, fill }] } (cleanQuickReplies); null = never set up
  // 读书用的模型: the provider model last picked for reading a novel (从小说抽取, 从小说开始, 读小说), the next book's
  // own to begin with; '' = never picked (each falls back as it always did).
  readModel: '',
  // 隐藏楼层: the 只留最近 N 层 last used in any chat (web/shared/hide-floors.js); a new chat's panel opens on it. null, never.
  hideKeep: null,
})

/**
 * 快捷回复 as settings keep them: buttons over the input box, each a label and what it does (a command starting with
 * `/`, or words to send or, `fill`, to put in the box). null: never set up (web/quick-replies.js offers its defaults).
 * @param {any} value
 * @returns {QuickReplies | null}
 */
export function cleanQuickReplies(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const seen = new Set()
  const items = []
  for (const item of Array.isArray(value.items) ? value.items.slice(0, 60) : []) {
    if (!item || typeof item !== 'object') continue
    const label = String(item.label ?? '').trim().slice(0, 24)
    const text = String(item.text ?? '').trim().slice(0, 4000)
    if (!label || !text) continue
    let id = typeof item.id === 'string' && /^[a-z0-9]{4,16}$/.test(item.id) ? item.id : ''
    while (!id || seen.has(id)) id = Math.random().toString(36).slice(2, 10)
    seen.add(id)
    items.push({ id, label, text, fill: item.fill === true })
    if (items.length >= 30) break
  }
  return { show: value.show !== false, items }
}

/** Book ids as settings keep them: strings that can name a file, each once. */
/** 这张卡的新对话用哪个预设 as the settings keep it: card id → preset id. */
const cleanCardPresets = value => Object.fromEntries(Object.entries(value !== null && typeof value === 'object' && !Array.isArray(value) ? value : {}).filter(([card, preset]) => /^[\w-]{1,64}$/.test(card) && typeof preset === 'string' && /^[\w-]{1,64}$/.test(preset)).slice(-5000))

const cleanIds = ids => [...new Set((Array.isArray(ids) ? ids : []).filter(id => typeof id === 'string' && /^[\w-]{1,64}$/.test(id)))]

/** Variables as settings keep them: a plain object. */
const cleanVars = value => (value !== null && typeof value === 'object' && !Array.isArray(value) ? value : {})
const cleanPluginWriters = value => Object.fromEntries(Object.entries(cleanVars(value)).filter(([key, one]) => /^plugin:[\w.-]{1,80}$/.test(key) && /^[0-9a-f]{64}$/.test(String(one?.print ?? ''))).slice(-200).map(([key, one]) => [key, { print: one.print, globals: one.globals === true }]))
// The app-wide variables, as JSON, at most: card scripts and templates write them, settings.json is read on most
// requests, and they go into every template's sandbox (26 MB of them once broke every other card's templates).
const GLOBAL_VARS_MAX = 1_000_000

/** The 隐私与网络 notice's version: settings.privacyNotice below it means not seen yet. */
export const PRIVACY_NOTICE = 1

export const DEFAULT_PERSONA = Object.freeze({ name: '你', description: '' })

// 你的角色 and 文风 as lists (web/shared/personas.js), each in a file of its own.
const LIST_FILES = { persona: 'personas.json', style: 'styles.json' }

/** What a list of names needs of a card (listCardSummaries keeps it, so asking again reads no card). @param {Card} card */
export const cardName = card => ({ id: card.id, name: card.name })

/**
 * @param {string} [root]
 * @param {object} [options]
 * @param {boolean} [options.subscription] - false in builds without Claude Code (release, Android):
 *   the subscription stays off and the default model must come from a provider.
 * @param {boolean} [options.lan] - false where the server only listens on loopback (Android).
 * @param {() => Provider[]} [options.localProviders] - () → providers this install's own backends add (server/http.mjs): listed with the saved
 *   ones for the model picker and turns, never saved, not on the providers page.
 * @param {((chat: Chat) => any) | null} [options.summarizeChat] - the chat list's (chats.mjs chatSummary): each save keeps the chat's row ready.
 * @param {number} [options.chatForm] - 2: chats are written in the second form (chat-form.mjs).
 * @param {boolean} [options.reuseOpening]
 * @param {boolean} [options.nativeChatReads]
 */
export function createStore(root = defaultDataRoot(), { subscription = true, lan = true, localProviders = () => [], summarizeChat = null, chatForm = 1, reuseOpening = false, nativeChatReads = false } = {}) {
  /** @param {Settings} settings @returns {Settings} */
  const lockSettings = settings => {
    let locked = settings
    if (!subscription) locked = { ...locked, subscription: 'off', model: String(locked.model ?? '').includes('/') ? locked.model : '' }
    if (!lan) locked = { ...locked, listen: 'local' }
    return locked
  }
  const dirs = {
    root,
    cards: path.join(root, 'cards'),
    books: path.join(root, 'worldbooks'),
    chats: path.join(root, 'chats'),
    presets: path.join(root, 'presets'),
  }
  /** @param {string} id */
  const cardFile = id => path.join(dirs.cards, checkId(id), 'card.json')
  /** @param {string} id */
  const bookFile = id => path.join(dirs.books, `${checkId(id)}.json`)
  /** @param {string} id */
  const chatFile = id => path.join(dirs.chats, `${checkId(id)}.json`)
  // chatHeads: a chat file's summary, kept while the file stays as it was read (same stamp for reads and saves).
  /** @type {Map<string, ChatHead<any>>} */
  const headCache = new Map()
  // One single-use weak hint for a large chat just parsed by the list.
  // A small home chat is often selected first, then the player opens the story.
  // Only the app's read-only projection may supply it; never lend it to a writer.
  /** @type {{ file: string, proof: Handoff, ref: WeakRef<Chat>, at: number } | null} */
  let opening = null
  const recent = reuseOpening && !nativeChatReads ? createRecentChatText() : null
  // Bulk projections should not push out the source reserved for the active chat.
  const bulkSource = { native: nativeChatReads }
  /** @param {Handoff | null | undefined} handoff @returns {ChatSource} */
  const activeSource = handoff => ({ native: nativeChatReads, handoff, recent })
  /** @template Row @param {Chat} chat @param {(chat: Chat) => Row} summarize @returns {Omit<ChatHead<Row>, 'stamp'>} */
  const chatHead = (chat, summarize) => ({
    summarize, cardId: chat.cardId, trial: Boolean(chat.trial), id: chat.id,
    updatedAt: String(chat.updatedAt ?? ''), summary: summarize(chat),
  })
  /** @type {Map<string, { stamp: string, name: string }>} */
  const bookNames = new Map()
  /** @param {string} id */
  const presetFile = id => path.join(dirs.presets, `${checkId(id)}.json`)
  // A preset's Tavern Helper scripts (server/preset-scripts.mjs), beside it rather than in it: the list reads every preset.
  /** @param {string} id */
  const presetScriptsFile = id => path.join(root, 'preset-scripts', `${checkId(id)}.json`)
  // The player's own Tavern Helper scripts (全局脚本), the same way: the list small, the text beside it.
  const globalScriptsFile = path.join(root, 'global-scripts.json')
  const globalScriptTextsFile = path.join(root, 'global-scripts-text.json')
  const locked = createLocks()
  /** @type {Set<string>} */
  const restoring = new Set()
  // Told of each chat and card saved or deleted (http.mjs passes it on to the open pages: a phone's turn shows on the computer).
  /** @type {Set<(change: StoreChange) => void>} */
  const listeners = new Set()
  /** @param {StoreChange} change */
  const changed = change => {
    for (const listener of listeners) {
      try {
        listener(change)
      } catch {}
    }
  }
  // Told of a data file damaged on disk: mended as it was read, or moved aside and left out of a list (http.mjs logs it).
  /** @type {Set<TellDamaged>} */
  const damagedListeners = new Set()
  /** @type {TellDamaged} */
  const damaged = report => {
    const named = { ...report, file: path.relative(root, report.file), movedTo: report.movedTo && path.relative(root, report.movedTo) }
    for (const listener of damagedListeners) {
      try {
        listener(named)
      } catch {}
    }
  }
  // A file only the store writes (settings, a card, a chat): mended if it can be. One that cannot be read is told
  // ({ file, message }: the error log names the file to move out of the data folder) and thrown as a message of
  // its own, not JSON.parse's.
  /** @param {string} file @param {any} fallback @param {ChatSource | null} [source] @returns {Promise<any>} */
  const readData = async (file, fallback, source = null) => {
    try {
      return await readJson(file, fallback, damaged, source)
    } catch (error) {
      if (!error.unreadable) throw error
      damaged({ file, message: error.message })
      throw httpError(500, DAMAGED_FILE)
    }
  }
  /** @param {string} file */
  const readInList = file => readListed(file, damaged)
  // For a list: one that cannot be put back together is listed as its file says (its title is there) and stays where it
  // is; opening it says why.
  /** @param {any} chat as its file has it @param {boolean} [summaryOnly] @returns {Chat | null} */
  const listedChat = (chat, summaryOnly = false) => {
    try {
      return unpackChat(chat)
    } catch {
      return summaryOnly && chat ? /** @type {Chat} */ (/** @type {unknown} */ ({ id: chat.id, cardId: chat.cardId, title: chat.title, updatedAt: chat.updatedAt, nodes: {} })) : null
    }
  }
  // The card list's row of each card (listCardSummaries), by its folder: kept while card.json stays the same file
  // (identity, time, size), so opening the list does not read every card whole again (64 cards were 48 MB to read,
  // 0.3–2 s a list; user 2026-12-17: 新开 8791 加载列表有点慢).
  // One set for each `summarize` asked with (a function kept by its caller): the list, the gallery and the names side by side.
  /** @type {WeakMap<Function, Map<string, any>>} */
  const cardRowsOf = new WeakMap()
  // Those made of every card read for any of them (keepOfCards): the start reads each card once for the list, and the
  // gallery's first look has what it needs.
  /** @type {Set<(card: Card) => any>} */
  const ofEveryCard = new Set([cardName])
  // The same for the lists of world books and presets (listed).
  /** @type {WeakMap<Function, Map<string, any>>} */
  const fileRowsOf = new WeakMap()
  /** @param {WeakMap<Function, Map<string, any>>} kept @param {Function} summarize */
  const rowsFor = (kept, summarize) => {
    if (!kept.has(summarize)) kept.set(summarize, new Map())
    return /** @type {Map<string, any>} */ (kept.get(summarize))
  }
  /**
   * Each file of `dir` as `summarize` makes it (undefined: what it threw said by `failed`), read again only once it changed.
   * @template {object} Row
   * @param {string} dir
   * @param {(value: any) => Row} summarize
   * @param {(id: string, error: any) => void} [failed]
   * @returns {Promise<Row[]>}
   */
  async function listed(dir, summarize, failed = () => {}) {
    const rows = rowsFor(fileRowsOf, summarize)
    const files = await listedStats(dir)
    const out = []
    for (const [file, info] of files) {
      if (!info) continue
      const stamp = listStamp(info)
      let row = rows.get(file)
      if (row?.stamp !== stamp) {
        const value = await readInList(file)
        if (!value) {
          rows.delete(file)
          continue
        }
        row = { stamp, id: value.id, summary: null, error: null }
        try {
          row.summary = summarize(value)
        } catch (error) {
          row.error = error
        }
        rows.set(file, row)
      }
      if (row.error) failed(row.id, row.error)
      else out.push({ ...row.summary })
    }
    for (const file of rows.keys()) if (!files.has(file)) rows.delete(file)
    return out
  }
  /** The settings a saved file means, cleaned as every read cleans them. @param {any} file @returns {Settings} */
  const settingsFrom = file => {
    const saved = { ...DEFAULT_SETTINGS, ...file }
    // Local receipts travel with the atomic file write, not with settings views, sync or exports.
    delete saved._globalTurnIds
    delete saved._globalVarsRev
    return lockSettings({ ...saved, basic: cleanBasic(saved.basic), vn: cleanVn(saved.vn), basicEdits: cleanBuiltinEdits(saved.basicEdits), vnEdits: cleanBuiltinEdits(saved.vnEdits), appearance: cleanAppearance(saved.appearance), globalBookIds: cleanIds(saved.globalBookIds), cardPresets: cleanCardPresets(saved.cardPresets), globalVars: cleanVars(saved.globalVars), pluginWriters: cleanPluginWriters(saved.pluginWriters), workshopRegexSeen: (Array.isArray(saved.workshopRegexSeen) ? saved.workshopRegexSeen : []).filter(one => /^[0-9a-f]{64}$/.test(String(one))).slice(-2000), compaction: cleanCompaction(saved.compaction), memory: cleanMemory(saved.memory), toolPrompts: cleanToolPrompts(saved.toolPrompts), quickReplies: cleanQuickReplies(saved.quickReplies) })
  }

  return {
    dirs,
    /** Call `listener({ kind: 'chat' | 'card', id, cardId?, deleted? })` on each change; returns the way to stop. @param {(change: StoreChange) => void} listener */
    onChange(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    /** Tell the listeners of a change made beside the store (多端同步 writes a card's or chat's files itself). @param {StoreChange} change */
    notify(change) {
      changed(change)
    },
    /**
     * Call `listener({ file, mended: true } | { file, movedTo, message })` for each data file found damaged (paths
     * relative to the data folder); returns the way to stop.
     * @param {TellDamaged} listener
     */
    onDamaged(listener) {
      damagedListeners.add(listener)
      return () => damagedListeners.delete(listener)
    },
    /**
     * Run `fn` (its getChat … saveChat of chat `id`) with no other such section on that chat meanwhile.
     * @template R
     * @param {string} id
     * @param {() => R} fn
     * @param {{ restore?: boolean }} [options]
     * @returns {R | Promise<Awaited<R>>}
     */
    withChat(id, fn, { restore = false } = {}) {
      if (!restore) return locked(`chat:${id}`, fn)
      return /** @type {Promise<Awaited<R>>} */ (locked(`chat:${id}`, async () => {
        restoring.add(id)
        try { return await fn() } finally { restoring.delete(id) }
      }))
    },
    /**
     * Run `fn` (its read … save of one thing) with no other such section on it meanwhile: `card:<id>`, `book:<id>`,
     * `preset:<id>`, `persona:<id>`, `style:<id>`, or `picks` (what cards and new chats pick: server/changes.mjs).
     * @template R
     * @param {string} key
     * @param {() => R} fn
     * @returns {R | Promise<Awaited<R>>}
     */
    withItem(key, fn) {
      if (key === 'picks') return ['settings', 'list:persona', 'list:style', 'regex-sets'].reduceRight((inner, name) => () => locked(name, inner), /** @type {() => any} */ (fn))()
      const list = /^(persona|style):/.exec(key)
      return locked(list ? `list:${list[1]}` : `item:${key}`, fn)
    },
    /** Run `fn` with no other change being recorded or taken back meanwhile (server/changes.mjs). @template R @param {() => R} fn @returns {R | Promise<Awaited<R>>} */
    withChanges(fn) {
      return locked('changes', fn)
    },
    async init() {
      for (const dir of Object.values(dirs)) await mkdir(dir, { recursive: true })
      await cleanChatTemps(dirs.chats)
    },

    /** @returns {Promise<Settings>} */
    async getSettings() {
      return settingsFrom(await readData(path.join(root, 'settings.json'), {}))
    },
    /** The settings a saved file means (`{}`: what a new device has; 多端同步 compares against it the first time). */
    settingsFrom,
    /**
     * Settings worked out from the saved ones and saved, with no other save in between (template global writes).
     * @param {(current: Settings, more: { globalVarsRev: Record<string, number> }) => SettingsPatch | Promise<SettingsPatch>} change
     * @param {{ globalTurnId?: string }} [options]
     * @returns {Promise<SavedSettings>}
     */
    updateSettings(change, options) {
      return locked('settings', async () => {
        const raw = await readData(path.join(root, 'settings.json'), {})
        const current = settingsFrom(raw)
        if (options?.globalTurnId && receipts(raw).includes(options.globalTurnId)) return current
        return this.saveSettings(await change(current, { globalVarsRev: revsOf(raw) }), options)
      })
    },
    // One at a time: each starts from what the last one saved.
    /**
     * @param {SettingsPatch} patch
     * @param {{ backdrop?: string, globalTurnId?: string }} [options] - globalTurnId: the turn whose write this is, saved once however often it comes.
     * @returns {Promise<SavedSettings>}
     */
    saveSettings(patch, { backdrop, globalTurnId } = {}) {
      return locked('settings', async () => {
        // Only a save that writes them: settings already that big still save everything else.
        if (patch.globalVars !== undefined && JSON.stringify(cleanVars(patch.globalVars)).length > GLOBAL_VARS_MAX) throw httpError(400, '全局变量太大')
        const raw = await readData(path.join(root, 'settings.json'), {})
        const current = settingsFrom(raw)
        const ids = receipts(raw)
        if (globalTurnId) {
          checkId(globalTurnId)
          if (ids.includes(globalTurnId)) return current
          ids.push(globalTurnId)
        }
        // As the page or a script wrote them, until each is cleaned below.
        /** @type {Record<string, any>} */
        const next = { ...current }
        for (const key of Object.keys(DEFAULT_SETTINGS)) {
          if (/** @type {Record<string, any>} */ (patch)[key] !== undefined) next[key] = /** @type {Record<string, any>} */ (patch)[key]
        }
        if (next.listen !== 'lan') next.listen = 'local'
        if (next.subscription !== 'off') next.subscription = 'on'
        next.proxy = cleanProxySetting(next.proxy)
        if (!['often', 'rare', 'off'].includes(next.dynamicStrip)) next.dynamicStrip = 'rare'
        if (!['off', 'keyword', 'all'].includes(next.worldRecursion)) next.worldRecursion = 'off'
        next.autoFillUpdate = next.autoFillUpdate !== false
        next.autoFillChoices = next.autoFillChoices !== false
        next.autoContinue = next.autoContinue !== false
        next.statePresent = next.statePresent !== false
        next.replyToTop = next.replyToTop !== false
        next.compaction = cleanCompaction(next.compaction)
        next.memory = cleanMemory(next.memory)
        next.toolPrompts = cleanToolPrompts(next.toolPrompts)
        next.quickReplies = cleanQuickReplies(next.quickReplies)
        // As web/shared/hide-floors.js cleanHideKeep (not imported: this file stays light for bin/launch.mjs).
        next.hideKeep = Number.isInteger(next.hideKeep) && next.hideKeep >= 0 && next.hideKeep <= 100000 ? next.hideKeep : null
        next.readModel = typeof next.readModel === 'string' && /^[^/\s]+\/\S/.test(next.readModel.trim()) ? next.readModel.trim().slice(0, 200) : ''
        if (!['auto', 'zh', 'en', 'zh-Hant'].includes(next.uiLanguage)) next.uiLanguage = 'auto'
        next.showReasoning = next.showReasoning === true
        // 网络字体 is no more: the body font is on this device (web/fonts).
        delete next.webFonts
        next.cdnLibraries = next.cdnLibraries !== false
        next.privacyNotice = Math.max(0, Math.floor(Number(next.privacyNotice) || 0))
        next.basic = cleanBasic(next.basic)
        next.vn = cleanVn(next.vn)
        next.basicEdits = cleanBuiltinEdits(next.basicEdits)
        next.vnEdits = cleanBuiltinEdits(next.vnEdits)
        next.globalBookIds = cleanIds(next.globalBookIds)
        next.cardPresets = cleanCardPresets(next.cardPresets)
        next.globalVars = cleanVars(next.globalVars)
        // The picture's file name only changes with the picture (setBackdrop below).
        next.appearance = cleanAppearance({ ...current.appearance, ...next.appearance, backdrop: backdrop ?? current.appearance.backdrop })
        const saved = lockSettings(/** @type {Settings} */ (next))
        const revs = bumpRevs(revsOf(raw), current.globalVars, saved.globalVars)
        await writeJson(path.join(root, 'settings.json'), { ...saved, ...(ids.length ? { _globalTurnIds: ids.slice(-256) } : {}), ...(Object.keys(revs).length ? { _globalVarsRev: revs } : {}) })
        return Object.assign(saved, { [GLOBAL_VARS_REV]: revs })
      })
    },
    /** @returns {Promise<string>} */
    async ensureAccessToken() {
      const file = path.join(root, 'access.json')
      const current = await readData(file, {})
      if (typeof current.token === 'string' && /^[a-f0-9]{24,}$/.test(current.token)) return current.token
      const token = randomBytes(18).toString('hex')
      await writeJson(file, { token })
      return token
    },
    /** Custom API providers, keys included (see providers.mjs publicProvider for what the UI gets). @returns {Promise<Provider[]>} */
    async getProviders() {
      const value = await readData(path.join(root, 'providers.json'), {})
      /** @type {Provider[]} */
      const saved = Array.isArray(value.providers) ? value.providers : []
      // This install's own backends (`localProviders`): after the saved ones, marked `local`, never written.
      const local = localProviders().filter(p => !saved.some(s => s.id === p.id)).map(p => ({ ...p, local: /** @type {const} */ (true) }))
      return [...saved, ...local]
    },
    /** @param {Provider[]} providers */
    async saveProviders(providers) {
      const saved = providers.filter(p => !p.local)
      await writeJson(path.join(root, 'providers.json'), { providers: saved })
      return saved
    },
    /**
     * 你的角色 or 文风 (`kind` persona | style): { defaultId, items, cards }. Until the list is first saved it is the one
     * setting there was before (persona.json, settings.writingRules) as its only item, the default; those files are
     * left as they were.
     * @param {string} kind
     * @returns {Promise<PickList<any>>} its items: Persona or Style, by the kind
     */
    async getList(kind) {
      const saved = await readJsonFile(path.join(root, LIST_FILES[kind]), null)
      if (saved) return /** @type {PickList<any>} */ (cleanList(kind, saved))
      const before = kind === 'persona'
        ? { ...DEFAULT_PERSONA, ...(await readData(path.join(root, 'persona.json'), {})) }
        : { text: (await readData(path.join(root, 'settings.json'), {})).writingRules }
      return /** @type {PickList<any>} */ (cleanList(kind, { defaultId: DEFAULT_ITEM, items: [{ ...before, id: DEFAULT_ITEM }] }))
    },
    /**
     * `change` (the list → the list to keep) over the list as saved, with no other change in between.
     * @param {string} kind
     * @param {(list: PickList<any>) => PickList<any> | Promise<PickList<any>>} change
     * @returns {Promise<PickList<any>>}
     */
    updateList(kind, change) {
      return locked(`list:${kind}`, async () => {
        const list = /** @type {PickList<any>} */ (cleanList(kind, await change(await this.getList(kind))))
        await writeJson(path.join(root, LIST_FILES[kind]), list)
        return list
      })
    },
    getPersonas() {
      return this.getList('persona')
    },
    /** @returns {Promise<PickList<Style>>} */
    getStyles() {
      return this.getList('style')
    },
    /** The default persona ({ id, name, title, description }): the player in new chats on cards that picked none. @returns {Promise<Persona>} */
    async getPersona() {
      return defaultOf(await this.getPersonas())
    },
    /** The default persona's name and description changed (the old single setting's route). @param {unknown} patch @returns {Promise<Persona>} */
    async savePersona(patch) {
      const list = await this.updateList('persona', list => ({
        ...list,
        items: list.items.map(item => (item.id === list.defaultId ? { ...item, ...pick(patch, ['name', 'description']) } : item)),
      }))
      return defaultOf(list)
    },

    /** @returns {Promise<Card[]>} */
    async listCards() {
      /** @type {string[]} */
      let names = []
      try {
        names = await readdir(dirs.cards)
      } catch (error) {
        if (error.code !== 'ENOENT') throw error
      }
      /** @type {Card[]} */
      const cards = []
      for (const name of names) {
        if (!SAFE_ID.test(name)) continue
        const card = await readInList(path.join(dirs.cards, name, 'card.json'))
        if (card && !card.direct) cards.push(card)
      }
      return cards.sort((a, b) => b.importedAt.localeCompare(a.importedAt))
    },
    /**
     * The cards as the list shows them, in listCards' order: `{ id, importedAt, workshopPending, summary, error }`,
     * `summary` what `summarize(card)` made of it (or `error` what it threw). A card is read again only when its
     * card.json changed since; the summary given out is a copy, the caller may add to it.
     * @template {object} Row
     * @param {(card: Card) => Row} summarize
     * @returns {Promise<CardRow<Row>[]>}
     */
    async listCardSummaries(summarize) {
      const cardRows = rowsFor(cardRowsOf, summarize)
      /** @type {string[]} */
      let names = []
      try {
        names = await readdir(dirs.cards)
      } catch (error) {
        if (error.code !== 'ENOENT') throw error
      }
      /** @type {CardRow<Row>[]} */
      const rows = []
      const seen = new Set()
      for (const name of names) {
        if (!SAFE_ID.test(name)) continue
        const file = path.join(dirs.cards, name, 'card.json')
        let info
        try {
          info = await stat(file, { bigint: true })
        } catch (error) {
          if (error.code === 'ENOENT') continue
          throw error
        }
        seen.add(name)
        // Read after the look at the file: what is kept is never older than the stamp it is kept under.
        const stamp = `${info.ino}:${info.mtimeNs}:${info.size}`
        let row = cardRows.get(name)
        if (row?.stamp !== stamp) {
          const card = await readInList(file)
          if (!card) {
            cardRows.delete(name)
            continue
          }
          for (const make of new Set([...ofEveryCard, summarize])) {
            let summary = null
            let error = null
            try {
              summary = make(card)
            } catch (caught) {
              error = caught
            }
            row = { stamp, id: card.id, importedAt: card.importedAt, direct: Boolean(card.direct), workshopPending: card.workshopPending === true, summary, error }
            rowsFor(cardRowsOf, make).set(name, row)
          }
          row = cardRows.get(name)
        }
        if (!row.direct) rows.push({ id: row.id, importedAt: row.importedAt, workshopPending: row.workshopPending, summary: row.summary && { ...row.summary }, error: row.error })
      }
      for (const name of cardRows.keys()) if (!seen.has(name)) cardRows.delete(name)
      return rows.sort((a, b) => b.importedAt.localeCompare(a.importedAt))
    },
    /** `summarize` made too of every card read from here on, for listCardSummaries(summarize) later. @param {(card: Card) => object} summarize */
    keepOfCards(summarize) {
      ofEveryCard.add(summarize)
    },
    /** Every card's id and name, as listCards has them, no card read again that did not change. @returns {Promise<{ id: any, name: string }[]>} */
    async listCardNames() {
      return (await this.listCardSummaries(cardName)).map(row => /** @type {{ id: string, name: string }} */ (row.summary))
    },
    /**
     * `change(card)` on every card whose row (`summarize`, `wanted(row)`) says it is concerned, the others not read. → the cards saved.
     * @template {object} Row
     * @param {(card: Card) => Row} summarize
     * @param {(row: Row) => unknown} wanted
     * @param {(card: Card) => unknown} change - false: this one stays as it was.
     */
    async changeCards(summarize, wanted, change) {
      /** @type {Card[]} */
      const saved = []
      for (const { id, summary } of await this.listCardSummaries(summarize)) {
        if (summary && !wanted(summary)) continue
        await this.withItem(`card:${id}`, async () => {
          const card = await this.getCard(id).catch(error => {
            if (error.status !== 404) throw error
          })
          if (card && change(card) !== false) saved.push(await this.saveCard(card))
        })
      }
      return saved
    },
    /** Whether a card is here: the same 404 as getCard, without reading it whole. @param {string} id */
    async needCard(id) {
      if (!(await stat(cardFile(id)).catch(() => null))?.isFile()) throw httpError(404, '角色卡不存在')
    },
    /** @param {string} id @returns {Promise<Card>} */
    async getCard(id) {
      const card = await readData(cardFile(id), null)
      if (!card) throw httpError(404, '角色卡不存在')
      return card
    },
    /** @param {Card} card @param {Uint8Array | null} [avatar] */
    async saveCard(card, avatar) {
      await writeJson(cardFile(card.id), card)
      if (avatar) await writeFile(path.join(dirs.cards, card.id, 'avatar.png'), avatar)
      changed({ kind: 'card', id: card.id })
      return card
    },
    /** @param {string} id */
    avatarPath(id) {
      return path.join(dirs.cards, checkId(id), 'avatar.png')
    },
    /** The small copy of it the lists show (avatar-thumb.mjs): outside the card's folder, which is backed up and synced. @param {string} id */
    avatarThumbPath(id) {
      return path.join(root, 'thumbs', `${checkId(id)}.png`)
    },
    /**
     * The SillyTavern JSON a card came in when it came without a picture (a JSON file): kept whole beside it, as a
     * picture keeps its own, so an export or a picture set later still has what the app does not keep (Tavern Helper
     * scripts, other extensions, group_only_greetings…). cards.mjs cardRaw reads it.
     * @param {string} id
     */
    sourcePath(id) {
      return path.join(dirs.cards, checkId(id), 'source.json')
    },
    /** 开场页的图: the picture the card's cover shows behind it, picked in 修改角色卡 (card.coverArt says when). @param {string} id */
    coverArtPath(id) {
      return path.join(dirs.cards, checkId(id), 'cover.jpg')
    },
    /** Another file of the card's, by its name: game.json, its rule book (game.mjs); sim.json (sim.mjs). @param {string} id @param {string} name */
    besidePath(id, name) {
      return path.join(dirs.cards, checkId(id), name)
    },
    /** @param {string} id */
    async deleteCard(id) {
      // Not while the card is being written (多端同步): it would come back without its pictures.
      await lockFile(cardFile(id), () => rm(path.join(dirs.cards, checkId(id)), { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }))
      await rm(this.avatarThumbPath(id), { force: true }).catch(() => {})
      changed({ kind: 'card', id, deleted: true })
    },

    /** @returns {Promise<WorldBook[]>} */
    async listBooks() {
      return (await listJson(dirs.books, damaged)).sort((a, b) => a.name.localeCompare(b.name))
    },
    /**
     * The books as `summarize` makes them, by name: one that did not change is not read again.
     * @template {{ name: string }} Row
     * @param {(book: WorldBook) => Row} summarize
     */
    async listBookSummaries(summarize) {
      return (await listed(dirs.books, summarize)).sort((a, b) => a.name.localeCompare(b.name))
    },
    // Frames need the names of the whole library, not every book's entries.
    // Only names are retained; attached books still use the normal fresh read.
    async listBookNames() {
      const files = await listedStats(dirs.books)
      /** @type {string[]} */
      const result = []
      for (const [file, info] of files) {
        if (!info) continue
        const stamp = listStamp(info)
        let cached = bookNames.get(file)
        if (cached?.stamp !== stamp) {
          const book = await readInList(file)
          if (typeof book?.name !== 'string') continue
          cached = { stamp, name: book.name }
          bookNames.set(file, cached)
        }
        result.push(cached.name)
      }
      for (const file of bookNames.keys()) if (!files.has(file)) bookNames.delete(file)
      return result.sort((a, b) => a.localeCompare(b))
    },
    /** @param {string} id @returns {Promise<WorldBook>} */
    async getBook(id) {
      const book = await readData(bookFile(id), null)
      if (!book) throw httpError(404, '世界书不存在')
      return book
    },
    /** @param {WorldBook} book */
    async saveBook(book) {
      await writeJson(bookFile(book.id), book)
      bookNames.delete(bookFile(book.id))
      return book
    },
    /** @param {string} id */
    async deleteBook(id) {
      await lockFile(bookFile(id), () => rm(bookFile(id), { force: true }))
      bookNames.delete(bookFile(id))
    },

    /** @returns {Promise<KeptPreset[]>} */
    async listPresets() {
      return (await listJson(dirs.presets, damaged)).sort((a, b) => b.importedAt.localeCompare(a.importedAt))
    },
    /**
     * The presets the same way, the last imported first; `failed(id, error)` for one no summary can be made of.
     * @template {{ importedAt: string }} Row
     * @param {(preset: KeptPreset) => Row} summarize
     * @param {(id: string, error: any) => void} [failed]
     */
    async listPresetSummaries(summarize, failed) {
      return (await listed(dirs.presets, summarize, failed)).sort((a, b) => b.importedAt.localeCompare(a.importedAt))
    },
    /** @param {string} id @returns {Promise<any>} a KeptPreset, imported or a 快照: `builtin` tells */
    async getPreset(id) {
      const preset = await readData(presetFile(id), null)
      if (!preset) throw httpError(404, '预设不存在')
      return preset
    },
    /** @template {KeptPreset} T @param {T} preset */
    async savePreset(preset) {
      await writeJson(presetFile(preset.id), preset)
      return preset
    },
    /** @param {string} id */
    async deletePreset(id) {
      await lockFile(presetFile(id), () => rm(presetFile(id), { force: true }))
      await rm(presetScriptsFile(id), { force: true })
    },
    /** A preset's Tavern Helper scripts as imported ([{ id, name, content, enabled, button, info }]), [] for none. @param {string} id @returns {Promise<HelperScript[]>} */
    async getPresetScripts(id) {
      const kept = await readData(presetScriptsFile(id), null)
      return Array.isArray(kept?.scripts) ? kept.scripts : []
    },
    /** @param {string} id @param {HelperScript[]} scripts */
    async savePresetScripts(id, scripts) {
      if (scripts.length) await writeJson(presetScriptsFile(id), { scripts })
      else await rm(presetScriptsFile(id), { force: true })
    },
    /** When a preset's scripts file last changed ('' for none): what is read from it is kept until it does. @param {string} id */
    async presetScriptsSign(id) {
      const info = await stat(presetScriptsFile(id)).catch(() => null)
      return info ? `${info.size}:${Math.round(info.mtimeMs)}` : ''
    },
    /**
     * 全局脚本 (server/global-scripts.mjs): what each is and its switch, and what the player lets them do —
     * { helperList, helperReadAt, scriptPermissions }. Small: every event reads it.
     * @returns {Promise<GlobalScripts>}
     */
    async getGlobalScripts() {
      const kept = await readData(globalScriptsFile, null)
      return {
        helperList: Array.isArray(kept?.helperList) ? kept.helperList : [],
        helperReadAt: typeof kept?.helperReadAt === 'string' ? kept.helperReadAt : '',
        scriptPermissions: kept?.scriptPermissions && typeof kept.scriptPermissions === 'object' ? kept.scriptPermissions : {},
        // 插件 (server/plugins.mjs): which of them are a plugin's, and what each plugin may do.
        plugins: Array.isArray(kept?.plugins) ? kept.plugins : [],
        // Plugins uninstalled lately (global-scripts.mjs gonePluginsOf): what they kept under their name goes.
        gonePlugins: Array.isArray(kept?.gonePlugins) ? kept.gonePlugins : [],
        // The model the player chose for a plugin (plugin-api.mjs), by its id; none kept, none written.
        ...(kept?.pluginModels && typeof kept.pluginModels === 'object' ? { pluginModels: kept.pluginModels } : {}),
        // 谁来写剧情存档: a plugin's id, '' for the app; none kept while the player has not said.
        ...(typeof kept?.compactor === 'string' ? { compactor: kept.compactor } : {}),
      }
    },
    /** @param {GlobalScripts} meta */
    async saveGlobalScripts(meta) {
      await writeJson(globalScriptsFile, meta)
      return meta
    },
    /** Their text, as imported ([{ id, name, content, enabled, button, info, data }]), [] for none. @returns {Promise<HelperScript[]>} */
    async getGlobalScriptTexts() {
      const kept = await readData(globalScriptTextsFile, null)
      return Array.isArray(kept?.scripts) ? kept.scripts : []
    },
    /** @param {HelperScript[]} scripts */
    async saveGlobalScriptTexts(scripts) {
      if (scripts.length) await writeJson(globalScriptTextsFile, { scripts })
      else await rm(globalScriptTextsFile, { force: true })
    },
    /** When their text last changed ('' for none): what is read of it is kept until it does. */
    async globalScriptsSign() {
      const info = await stat(globalScriptTextsFile).catch(() => null)
      return info ? `${info.size}:${Math.round(info.mtimeMs)}` : ''
    },
    /** Regex scripts for every chat (regex.mjs, which cleans them before they are saved). @returns {Promise<RegexScript[]>} */
    async getRegex() {
      const value = await readData(path.join(root, 'regex.json'), {})
      return Array.isArray(value.scripts) ? value.scripts : []
    },
    /** @param {RegexScript[]} scripts */
    async saveRegex(scripts) {
      await writeJson(path.join(root, 'regex.json'), { scripts })
      return scripts
    },
    /** 正则集: named lists of scripts, each for the cards ticked for it (regex.mjs). In run order. @returns {Promise<RegexSet[]>} */
    async getRegexSets() {
      const value = await readData(path.join(root, 'regex-sets.json'), {})
      return Array.isArray(value.sets) ? value.sets : []
    },
    /** `change` (the sets → the sets to keep) over the sets as saved, with no other change in between. @param {(sets: RegexSet[]) => RegexSet[] | Promise<RegexSet[]>} change */
    updateRegexSets(change) {
      return locked('regex-sets', async () => {
        const sets = await change(await this.getRegexSets())
        await writeJson(path.join(root, 'regex-sets.json'), { sets })
        return sets
      })
    },
    /** The card list's own order (拖拽排序): card ids, first on top; cards not in it are newer and go above (cards.mjs orderCards). @returns {Promise<string[]>} */
    async getCardOrder() {
      const value = await readData(path.join(root, 'card-order.json'), {})
      return Array.isArray(value.ids) ? value.ids.filter(id => typeof id === 'string' && SAFE_ID.test(id)) : []
    },
    /** @param {Iterable<string>} ids */
    saveCardOrder(ids) {
      return locked('card-order', async () => {
        const kept = [...new Set(ids)].filter(id => typeof id === 'string' && SAFE_ID.test(id))
        await writeJson(path.join(root, 'card-order.json'), { ids: kept })
        return kept
      })
    },
    /** The groups' own order (拖动分组): names, first on top; groups not in it go after, by name (web/app.js cardGroups). @returns {Promise<string[]>} */
    async getGroupOrder() {
      const value = await readData(path.join(root, 'group-order.json'), {})
      return Array.isArray(value.names) ? value.names.filter(name => typeof name === 'string' && name) : []
    },
    /** @param {Iterable<string>} names */
    saveGroupOrder(names) {
      return locked('group-order', async () => {
        const kept = [...new Set(names)].filter(name => typeof name === 'string' && name)
        await writeJson(path.join(root, 'group-order.json'), { names: kept })
        // The other open pages read the list again.
        changed({ kind: 'card' })
        return kept
      })
    },
    /** Context windows heard of (context.mjs): what a provider's model list or a context-full error said, by model. @returns {Promise<Record<string, number>>} */
    async getModelContext() {
      const value = await readData(path.join(root, 'model-context.json'), {})
      return value !== null && typeof value === 'object' && !Array.isArray(value) ? value : {}
    },
    /** `heard`: { ref or model id: tokens }, added to what is kept. @param {Record<string, number>} heard */
    learnModelContext(heard) {
      return locked('model-context', async () => {
        const next = { ...(await this.getModelContext()), ...heard }
        await writeJson(path.join(root, 'model-context.json'), next)
        return next
      })
    },
    /**
     * What this device has learned of models besides their context: { 'provider/model': { refused?, listed? } }, whether
     * one takes pictures (providers.mjs seesPictures). Not carried to other devices: each finds out for itself, and the
     * player's own word for a model is with the provider.
     * @returns {Promise<ModelTraits>}
     */
    async getModelTraits() {
      const value = await readData(path.join(root, 'model-traits.json'), {})
      return value !== null && typeof value === 'object' && !Array.isArray(value) ? value : {}
    },
    /** @param {ModelTraits} heard @returns {Promise<ModelTraits>} */
    learnModelTraits(heard) {
      return locked('model-traits', async () => {
        const next = { ...(await this.getModelTraits()) }
        for (const [ref, traits] of Object.entries(heard)) next[ref] = { ...next[ref], ...traits }
        await writeJson(path.join(root, 'model-traits.json'), next)
        return next
      })
    },
    /** 屏蔽词 for every chat (blockwords.mjs, which cleans them before they are saved). @returns {Promise<BlockWord[]>} */
    async getBlockWords() {
      const value = await readData(path.join(root, 'blockwords.json'), {})
      return Array.isArray(value.words) ? value.words : []
    },
    /** @param {BlockWord[]} words */
    async saveBlockWords(words) {
      await writeJson(path.join(root, 'blockwords.json'), { words })
      return words
    },

    // Project while visiting each file: rebuilding a small index must not
    // retain every full chat. Only the writer still holding the chat lock
    // may supply its just-committed tree, and only to a read-only projection.
    /**
     * Newest first; with no `cardId` every card's.
     * @template [T=Chat]
     * @param {string | null} [cardId]
     * @param {{ project?: (chat: Chat) => T, committed?: Chat | null }} [options]
     * @returns {Promise<T[]>}
     */
    async listChats(cardId, { project, committed } = {}) {
      const current = project && committed ? chatFile(committed.id) : null
      /** @type {{ at: string, value: T }[]} */
      const rows = []
      for (const file of await jsonFiles(dirs.chats)) {
        let chat
        if (file === current) {
          const head = headCache.get(file)
          const info = head && await stat(file).catch(() => null)
          if (info && listStamp(info) === head.stamp && head.updatedAt === /** @type {Chat} */ (committed).updatedAt) chat = committed
        }
        chat ??= listedChat(await readListed(file, damaged, bulkSource))
        if (!chat || (cardId && chat.cardId !== cardId)) continue
        rows.push({ at: String(chat.updatedAt ?? ''), value: project ? project(chat) : /** @type {T} */ (chat) })
      }
      return rows.sort((a, b) => b.at.localeCompare(a.at)).map(row => row.value)
    },
    /**
     * The chats of a card (all with no `cardId`), newest first, as `summarize(chat)` puts each, with its `trial`.
     * A chat file read once is not read again until it changes: the list is asked for at each switch of card,
     * and reading every long chat whole for it took longer than opening one.
     * @template Row
     * @param {string | null | undefined} cardId
     * @param {(chat: Chat) => Row} summarize
     * @returns {Promise<ChatHead<Row>[]>}
     */
    async chatHeads(cardId, summarize) {
      const timing = span('chat.list')
      let read = 0
      /** @type {ChatHead<Row>[]} */
      const heads = []
      const present = await listedStats(dirs.chats)
      /** @type {{ file: string, time: number } | null} */
      let newest = null
      if (reuseOpening && summarizeChat && summarize === summarizeChat) {
        for (const [file, info] of present) {
          if (!info || info.size < 1024 * 1024 || info.size > 40 * 1024 * 1024) continue
          if (newest && newest.time >= info.mtimeMs) continue
          const known = headCache.get(file)
          if (!known || known.stamp !== listStamp(info)) newest = { file, time: info.mtimeMs }
        }
      }
      for (const [file, info] of present) {
        if (!info) continue
        let head = headCache.get(file)
        const stamp = listStamp(info)
        if (!head || head.stamp !== stamp || head.summarize !== summarize) {
          /** @type {Handoff | null} */
          const capture = file === newest?.file ? {} : null
          const raw = await readListed(file, damaged, capture ? activeSource(capture) : bulkSource)
          const chat = listedChat(raw, true)
          read++
          if (!chat) continue
          head = { stamp, ...chatHead(chat, summarize) }
          if (capture && !capture.mended && (capture.digest || capture.ticket) && raw === chat && !chat.trial) {
            opening = { file, proof: capture, ref: new WeakRef(chat), at: Date.now() }
          }
          headCache.set(file, head)
        }
        if (!cardId || head.cardId === cardId) heads.push(head)
      }
      for (const file of headCache.keys()) if (!present.has(file)) headCache.delete(file)
      timing({ files: present.size, read })
      return heads.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    },
    /** @param {string} id @param {{ preview?: boolean }} [options] - preview: only to look at, never to save. @returns {Promise<Chat>} */
    async getChat(id, { preview = false } = {}) {
      // Unlike an ordinary save, a restore switches the associated files too.
      if (restoring.has(id)) await locked(`chat:${id}`, () => {})
      const timing = span('chat.read')
      const file = chatFile(id)
      /** @type {Handoff | undefined} */
      let handoff
      if (opening && Date.now() - opening.at >= 3000) opening = null
      if (preview && opening?.file === file) {
        const value = opening.ref.deref()
        if (value) handoff = { value, ...opening.proof }
        opening = null
      }
      const saved = await readData(file, null, activeSource(handoff))
      let chat
      try {
        chat = unpackChat(saved, { preview })
      } catch (error) {
        if (error.code === 'CHAT_EDITED') throw httpError(409, '旧版改动过提示页，原对话只读。请先保留原文件再恢复。')
        if (error.code === 'CHAT_NEWER') throw httpError(409, '这段对话是用更新的 CicaTavern 存的，请先更新再打开')
        damaged({ file, message: error.message })
        throw httpError(500, DAMAGED_FILE)
      }
      timing({ nodes: chat ? Object.keys(chat.nodes ?? {}).length : 0, ...(handoff?.hit ? { reused: true } : {}) })
      if (!chat) throw httpError(404, '对话不存在')
      return chat
    },
    /**
     * `keepTime`: a change no one made to the story (housekeeping): the chat keeps its place in the lists.
     * @param {Chat} chat
     * @param {{ keepTime?: boolean, notify?: boolean, beforeReplace?: ((tmp: string) => unknown) | null }} [options] - beforeReplace: writeJson's `verify`.
     */
    async saveChat(chat, { keepTime = false, notify = true, beforeReplace = null } = {}) {
      // Never persist an encoded shell as a domain chat, even during a restore.
      if (isPacked(chat)) throw httpError(409, '不能把未解码的对话写入存档')
      if (chat.noticeEdited) throw httpError(409, '旧版改动过提示页，原对话只读。请先保留原文件再恢复。')
      if (!keepTime || !chat.updatedAt) chat.updatedAt = new Date().toISOString()
      const timing = span('chat.write')
      const file = chatFile(chat.id)
      // Capture the summary synchronously, from the same revision writeJson serializes.
      // A list projection must never prevent a save or make a successful save look failed.
      /** @type {Omit<ChatHead<any>, 'stamp'> | undefined} */
      let head
      if (summarizeChat) {
        try { head = chatHead(chat, summarizeChat) } catch { /* let the next list rebuild it */ }
      }
      const stored = chatForm === 2 ? packChat(chat) : chat
      await writeJson(file, stored, { compact: true, verify: beforeReplace, afterRename: async () => {
        // Still inside lockFile: another writer cannot pair this title with its own stat.
        const info = head && await stat(file).catch(() => null)
        if (opening?.file === file) opening = null
        recent?.discard(file)
        if (info) headCache.set(file, /** @type {ChatHead<any>} */ ({ ...head, stamp: listStamp(info) }))
        else headCache.delete(file)
      } })
      timing()
      if (notify) changed({ kind: 'chat', id: chat.id, cardId: chat.cardId })
      return chat
    },
    /** @param {string} id */
    async deleteChat(id) {
      const file = chatFile(id)
      await lockFile(file, async () => {
        await rm(file, { force: true })
        if (opening?.file === file) opening = null
        recent?.discard(file)
        headCache.delete(file)
      })
      changed({ kind: 'chat', id, deleted: true })
    },
  }
}

/** @param {any} object @param {string[]} keys */
function pick(object, keys) {
  /** @type {Record<string, string>} */
  const out = {}
  for (const key of keys) if (typeof object?.[key] === 'string') out[key] = object[key]
  return out
}

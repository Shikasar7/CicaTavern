// @ts-check
// SillyTavern character card import: PNG (tEXt/iTXt "ccv3" or "chara") and
// raw JSON (V1 flat, V2/V3 `{ spec, data }`).
import { assetPack } from './asset-manifest.mjs'
import { createHash } from 'node:crypto'
import { readFile, rm, writeFile } from 'node:fs/promises'
import { inflateSync } from 'node:zlib'
import path from 'node:path'
import { normalizeBook } from './worldbook.mjs'
import { httpError, newId } from './store.mjs'
import { normalizeScripts, withoutMarks, withUniqueIds } from '../web/shared/regex.js'
import { risuScripts } from '../web/shared/risu.js'
import { DIRECT_CARD } from '../web/shared/basic.js'
import { cleanPath, cleanStatusSpec, withoutLookRule } from '../web/shared/status.js'
import { COVER_HIDE_SCRIPT, COVER_MARK, COVER_SCRIPT, cleanCover } from '../web/shared/cover.js'
import { msg } from './i18n.mjs'
import { cleanPlots } from '../web/shared/plot.js'
import { usesMvu } from './mvu.mjs'
import { cleanHelperList, helperSummary } from './helper-scripts.mjs'
import { mayRunOnPage } from '../web/shared/th-api.js'
import { helperScriptsOf, schemaScript } from './schema.mjs'

/** @import { Card, CardSummary, CardToSend, FileJson, StCard } from '../types/card.d.ts' */
/** @import { EntryExtra, WorldEntry } from '../types/worldbook.d.ts' */
/** @typedef {ReturnType<typeof import('./store.mjs').createStore>} Store */

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
// The chunks a card lives in, the only compressed ones worth undoing; and as far as one may grow when undone
// (a 300 KB chunk once grew to 300 MB).
const CARD_KEYWORDS = new Set(['chara', 'ccv3'])
const MAX_INFLATED = 64 * 1024 * 1024

/**
 * Read every text chunk of a PNG into { keyword: text } (of compressed ones, only a card's).
 * @param {Buffer} buffer
 */
export function readPngText(buffer) {
  if (buffer.length < 8 || !buffer.subarray(0, 8).equals(PNG_SIGNATURE)) throw httpError(400, msg`不是 PNG 文件`)
  /** @type {Record<string, string>} */
  const texts = {}
  let offset = 8
  while (offset + 8 <= buffer.length) {
    const length = buffer.readUInt32BE(offset)
    const type = buffer.toString('latin1', offset + 4, offset + 8)
    const data = buffer.subarray(offset + 8, offset + 8 + length)
    offset += 12 + length
    if (type === 'tEXt') {
      const sep = data.indexOf(0)
      if (sep > 0) texts[data.toString('latin1', 0, sep)] = data.toString('latin1', sep + 1)
    } else if (type === 'iTXt') {
      const sep = data.indexOf(0)
      if (sep <= 0) continue
      const keyword = data.toString('latin1', 0, sep)
      const compressed = data[sep + 1] === 1
      if (compressed && !CARD_KEYWORDS.has(keyword)) continue
      let cursor = sep + 3
      cursor = data.indexOf(0, cursor) + 1 // language tag
      cursor = data.indexOf(0, cursor) + 1 // translated keyword
      if (cursor <= 0) continue
      const body = data.subarray(cursor)
      texts[keyword] = (compressed ? inflated(body) : body).toString('utf8')
    } else if (type === 'IEND') {
      break
    }
  }
  return texts
}

/** @param {Buffer} body */
function inflated(body) {
  try {
    return inflateSync(body, { maxOutputLength: MAX_INFLATED })
  } catch (error) {
    if (/** @type {NodeJS.ErrnoException} */ (error).code === 'ERR_BUFFER_TOO_LARGE') throw httpError(413, msg`文件太大`)
    throw error
  }
}

// CRC-32 as PNG chunks use it (no zlib.crc32 on the phone's Node 18).
const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
/** @param {Uint8Array} bytes */
function crc32(bytes) {
  let c = 0xffffffff
  for (const byte of bytes) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

/** @param {string} type - its four letters. @param {Uint8Array} data */
export function pngChunk(type, data) {
  const head = Buffer.alloc(8)
  head.writeUInt32BE(data.length, 0)
  head.write(type, 4, 'latin1')
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0)
  return Buffer.concat([head, data, crc])
}

/**
 * A PNG carrying a card the way SillyTavern writes one: base64 JSON in tEXt
 * chunks "chara" (V2, for older readers) and "ccv3" (V3), before IEND. Card
 * chunks already in the picture are replaced.
 * @param {Buffer} png
 * @param {StCard | FileJson} card - as SillyTavern's file.
 */
export function writeCardPng(png, card) {
  if (png.length < 8 || !png.subarray(0, 8).equals(PNG_SIGNATURE)) throw httpError(400, msg`头像不是 PNG`)
  const kept = [png.subarray(0, 8), ...pictureChunks(png)]
  const text = (/** @type {string} */ keyword, /** @type {unknown} */ value) => pngChunk('tEXt', Buffer.concat([Buffer.from(keyword, 'latin1'), Buffer.from([0]), Buffer.from(Buffer.from(JSON.stringify(value), 'utf8').toString('base64'), 'latin1')]))
  const v2 = { ...card, spec: 'chara_card_v2', spec_version: '2.0' }
  return Buffer.concat([...kept, text('chara', v2), text('ccv3', card), pngChunk('IEND', Buffer.alloc(0))])
}

/** A PNG's chunks before IEND, less the card ones: the picture itself. @param {Buffer} png */
function pictureChunks(png) {
  const kept = []
  let offset = 8
  while (offset + 12 <= png.length) {
    const length = png.readUInt32BE(offset)
    const type = png.toString('latin1', offset + 4, offset + 8)
    const whole = png.subarray(offset, offset + 12 + length)
    offset += 12 + length
    if (type === 'IEND') break
    if (type === 'tEXt' || type === 'iTXt') {
      const keyword = whole.toString('latin1', 8, 8 + Math.max(0, whole.indexOf(0, 8) - 8)).toLowerCase()
      if (keyword === 'chara' || keyword === 'ccv3') continue
    }
    kept.push(whole)
  }
  return kept
}

/** A PNG less the card in it; one with none, or no PNG, as it is. @param {Buffer} png */
export const withoutCard = png => (rawOfPicture(png) ? Buffer.concat([png.subarray(0, 8), ...pictureChunks(png), pngChunk('IEND', Buffer.alloc(0))]) : png)

/** A PNG less all its text chunks (the card's and others'), for showing; anything else as it is. @param {Buffer} buffer */
export function pictureOnly(buffer) {
  if (buffer.length < 8 || !buffer.subarray(0, 8).equals(PNG_SIGNATURE)) return buffer
  const kept = pictureChunks(buffer).filter(part => !['tEXt', 'iTXt', 'zTXt'].includes(part.toString('latin1', 4, 8)))
  return Buffer.concat([buffer.subarray(0, 8), ...kept, pngChunk('IEND', Buffer.alloc(0))])
}

/**
 * A short hash of a card's picture apart from the card text in it, which every edit of the card rewrites;
 * null for none. Not a PNG (a picture set by hand): the whole file.
 * @param {Buffer | null | undefined} buffer
 */
export function pictureMark(buffer) {
  if (!buffer?.length) return null
  const isPng = buffer.length >= 8 && buffer.subarray(0, 8).equals(PNG_SIGNATURE)
  const hash = createHash('sha1')
  for (const part of isPng ? pictureChunks(buffer) : [buffer]) hash.update(part)
  return hash.digest('hex').slice(0, 16)
}

/** @param {string} text - JSON, or it in base64. @returns {unknown} */
function decodeCardPayload(text) {
  const trimmed = text.trim()
  const json = trimmed.startsWith('{') ? trimmed : Buffer.from(trimmed, 'base64').toString('utf8')
  return JSON.parse(json)
}

/**
 * Some editors save a card or worldbook inside their own workspace file, e.g.
 * DSH Tavern's `{ kind, version, raw, meta }`; the SillyTavern JSON is `raw`.
 * @param {any} json - a file's.
 */
export function unwrapWorkspace(json) {
  if (json && typeof json === 'object' && typeof json.kind === 'string' && json.raw && typeof json.raw === 'object') return json.raw
  return json
}

// A card as this app keeps it (edits made to its data included) with its picture,
// to move it to another device; import it like any card file.
export const CARD_FORMAT = 'agent-tavern-card'

/** @param {CardToSend} raw - the card as kept. @param {Buffer | null} [avatar] @param {Buffer | null} [coverArt] */
export function exportCard(raw, avatar = null, coverArt = null) {
  // Never the workshop's mark (第七次复核 U6): read in again, it is dropped anyway.
  const card = Array.isArray(raw?.regexScripts) ? { ...raw, regexScripts: withoutMarks(raw.regexScripts) } : raw
  return { format: CARD_FORMAT, version: 1, exportedAt: new Date().toISOString(), card, avatar: avatar ? avatar.toString('base64') : null, ...(coverArt ? { coverArt: coverArt.toString('base64') } : {}) }
}

/**
 * An exported card → { card (fresh id, no media), avatar, coverArt (开场页的图), game (its rule book) }; null when the file is not one.
 * What only this server says of a card is not taken from a file: 直连对话's `direct`, and the workshop's `workshopPending`
 * and `workshopScripts`. (`scriptsOff` and `scriptsLock` are: they hold its scripts back.)
 * @param {any} json - a file's.
 * @returns {{ card: Card, avatar: Buffer | null, coverArt: Buffer | null, game: unknown, sim: unknown } | null}
 */
export function importOwnCard(json) {
  if (json?.format !== CARD_FORMAT) return null
  const card = json.card
  if (!card || typeof card !== 'object' || typeof card.name !== 'string' || !card.name.trim()) throw httpError(400, msg`角色卡文件不完整`)
  const { media, game, sim, coverArt: _picked, fileName: _asked, direct: _direct, workshopPending: _pending, workshopScripts: _checked, ...rest } = card
  const avatar = typeof json.avatar === 'string' && json.avatar ? Buffer.from(json.avatar, 'base64') : null
  const coverArt = typeof json.coverArt === 'string' && json.coverArt ? Buffer.from(json.coverArt, 'base64') : null
  return { card: { ...rest, ...assetPack(card.assetPack), ...ownCardFields(card), id: newId(), worldbookIds: [], hasAvatar: Boolean(avatar), ...(coverArt ? { coverArt: Date.now() } : {}), importedAt: new Date().toISOString() }, avatar, coverArt, game, sim }
}

/** @param {unknown} value @returns {string[]} */
const strings = value => (Array.isArray(value) ? value.filter(item => typeof item === 'string') : [])
/** @param {unknown} value @returns {value is FileJson} */
const isRecord = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value)

/**
 * The fields the app reads, in the shapes it reads them, from an exported card (hand-edited, older or made
 * elsewhere): a file missing one used to be saved as it was and then broke the whole card list. What a
 * well-formed export holds comes out the same; the book's entries keep their own fields.
 * @param {FileJson} card
 */
function ownCardFields(card) {
  const book = isRecord(card.book) && Array.isArray(card.book.entries)
    ? {
        ...card.book,
        name: str(card.book.name) || `${str(card.name).trim()} 内嵌世界书`,
        entries: card.book.entries.filter(isRecord).map((/** @type {FileJson} */ entry, /** @type {number} */ i) => ({
          ...entry,
          uid: String(entry.uid ?? i),
          keys: strings(entry.keys),
          secondaryKeys: strings(entry.secondaryKeys),
          content: str(entry.content),
          comment: str(entry.comment),
        })),
      }
    : null
  return {
    name: str(card.name).trim(),
    description: str(card.description),
    personality: str(card.personality),
    scenario: str(card.scenario),
    firstMes: str(card.firstMes),
    alternateGreetings: strings(card.alternateGreetings),
    mesExample: str(card.mesExample),
    systemPrompt: str(card.systemPrompt),
    postHistoryInstructions: str(card.postHistoryInstructions),
    creatorNotes: str(card.creatorNotes),
    creator: str(card.creator),
    tags: strings(card.tags).slice(0, 20),
    book,
    // A file read in never says it came from the workshop (第七次复核 U2): only the server marks.
    regexScripts: withUniqueIds(withoutMarks(normalizeScripts(card.regexScripts))),
    depthPrompt: str(card.depthPrompt),
    helperScripts: Number.isInteger(card.helperScripts) && card.helperScripts > 0 ? card.helperScripts : 0,
    helperList: cleanHelperList(card.helperList),
    statusBar: cleanStatusSpec(card.statusBar),
    cover: cleanCover(card.cover),
    userName: str(card.userName).trim().slice(0, 24),
    readOnly: cleanReadOnly(card.readOnly),
    // 剧本 (web/shared/plot.js), and the one a new chat starts on unless the player picks another.
    plots: cleanPlots(card.plots),
    defaultPlot: typeof card.defaultPlot === 'string' ? card.defaultPlot : '',
  }
}

/** 只读变量: the paths of the variables a card keeps as they are, whatever a reply writes (创作角色卡 marks them). @param {unknown} paths @returns {string[]} */
export function cleanReadOnly(paths) {
  return [...new Set((Array.isArray(paths) ? paths : []).map(path => cleanPath(str(path).trim().slice(0, 60))).filter(Boolean))].slice(0, 200)
}

/** The hidden card 直连对话's chats hang on (DIRECT_CARD): it lists nowhere, and adds nothing to what the model reads. @returns {Card} */
export const directCard = () => ({ ...normalizeCard({ name: '助手' }), id: DIRECT_CARD, direct: true })

/**
 * Extract the card JSON from an uploaded file.
 * @param {string} filename
 * @param {Buffer} buffer
 * @returns {{ raw: any, avatar: Buffer | null }} raw: the file's JSON, nothing of it checked (normalizeCard, importOwnCard).
 */
export function parseCardFile(filename, buffer) {
  if (/\.png$/i.test(filename) || buffer.subarray(0, 8).equals(PNG_SIGNATURE)) {
    const texts = readPngText(buffer)
    const payload = texts.ccv3 ?? texts.chara
    if (!payload) throw httpError(400, msg`这张 PNG 里没有角色卡数据`)
    return { raw: decodeCardPayload(payload), avatar: buffer }
  }
  try {
    return { raw: withOldNames(unwrapWorkspace(JSON.parse(buffer.toString('utf8').replace(/^﻿/, '')))), avatar: null }
  } catch {
    throw httpError(400, msg`无法解析角色卡 JSON`)
  }
}

// The older tools' card (TavernAI's and Pygmalion's char_name…), under the names every later one has.
const OLD_NAMES = { char_name: 'name', char_persona: 'description', char_greeting: 'first_mes', world_scenario: 'scenario', example_dialogue: 'mes_example' }
/** @param {unknown} raw */
function withOldNames(raw) {
  if (!isRecord(raw) || isRecord(raw.data) || typeof raw.char_name !== 'string' || str(raw.name)) return raw
  const card = { ...raw }
  for (const [from, to] of Object.entries(OLD_NAMES)) if (typeof raw[from] === 'string' && !str(raw[to])) card[to] = raw[from]
  return card
}

/** @param {unknown} value */
const str = value => (typeof value === 'string' ? value : '')

/** The rule book a SillyTavern file carries: it is kept beside the card (server/game.mjs), so the card itself has none. @param {any} raw */
export function rulebookOf(raw) {
  const book = (raw?.data ?? raw)?.extensions?.cicatavern?.game
  return book && typeof book === 'object' && !Array.isArray(book) ? book : null
}

/** The simulation rule book a SillyTavern file carries (server/sim.mjs). @param {any} raw */
export function simbookOf(raw) {
  const book = (raw?.data ?? raw)?.extensions?.cicatavern?.sim
  return book && typeof book === 'object' && !Array.isArray(book) ? book : null
}

/**
 * Flatten V1/V2/V3 into the fields the prompt builder uses.
 * @param {any} raw - a card file's JSON: nothing of it is known before this.
 * @returns {Card}
 */
export function normalizeCard(raw) {
  const data = raw && typeof raw.data === 'object' && raw.data !== null ? raw.data : raw
  if (!data || typeof data !== 'object' || !str(data.name)) throw httpError(400, msg`角色卡缺少 name 字段`)
  const extensions = data.extensions && typeof data.extensions === 'object' ? data.extensions : {}
  const book = data.character_book ? normalizeBook(data.character_book, `${data.name} 内嵌世界书`) : null
  const openings = Array.isArray(data.alternate_greetings) ? data.alternate_greetings.filter(g => typeof g === 'string') : []
  const covered = str(data.first_mes).startsWith(COVER_MARK) && Boolean(cleanCover(extensions.cicatavern?.cover))
  return {
    id: newId(),
    name: str(data.name).trim(),
    ...(extensions.cicatavern?.asset_manifest_url && extensions.cicatavern.asset_bindings?.version === 1
      ? { assetBindings: extensions.cicatavern.asset_bindings } : {}),
    ...assetPack(extensions.cicatavern?.asset_manifest_url !== undefined
      ? { manifestUrl: extensions.cicatavern.asset_manifest_url, files: extensions.cicatavern.asset_pack }
      : extensions.cicatavern?.asset_pack),
    description: str(data.description),
    personality: str(data.personality),
    scenario: str(data.scenario),
    // A card that went out with its cover as the first opening (forge/cover-frame.mjs) comes back with its own openings.
    firstMes: covered ? openings[0] ?? '' : str(data.first_mes),
    alternateGreetings: covered ? openings.slice(1) : openings,
    mesExample: str(data.mes_example),
    systemPrompt: str(data.system_prompt),
    postHistoryInstructions: str(data.post_history_instructions),
    creatorNotes: str(data.creator_notes || data.creatorcomment),
    creator: str(data.creator),
    tags: Array.isArray(data.tags) ? data.tags.filter(t => typeof t === 'string').slice(0, 20) : [],
    spec: str(raw.spec) || 'v1',
    book,
    // A look's pictures set for SillyTavern (forge/st-export.mjs withLookPictures) come off: here the look sets them itself.
    // A RisuAI card's regex after its SillyTavern ones (web/shared/risu.js).
    regexScripts: withUniqueIds(withoutMarks(normalizeScripts([...(Array.isArray(extensions.regex_scripts) ? extensions.regex_scripts : []), ...risuScripts(extensions.risuai?.customScripts, normalizeScripts(extensions.regex_scripts))]))).filter(script => !covered || (script.id !== COVER_SCRIPT && script.id !== COVER_HIDE_SCRIPT)).map(script => (script.replaceString?.includes('.skinned{--pic-') ? { ...script, replaceString: withoutLookRule(script.replaceString) } : script)),
    // Character note inserted near the end of the context in SillyTavern; here: the tail of each turn.
    depthPrompt: str(extensions.depth_prompt?.prompt),
    // Tavern Helper scripts are not run; MVU behaviour is built in, and a schema among them is kept to (schema.mjs).
    helperScripts: helperScriptsOf(extensions).length,
    // What they are, for a card whose picture is not the file it came in (a JSON, an avatar changed since).
    helperList: helperSummary(helperScriptsOf(extensions)),
    mvuSchema: schemaScript(extensions),
    // The status bar layout a card creator card carries (web/shared/status.js); the page draws it.
    statusBar: cleanStatusSpec(extensions.cicatavern?.status_bar),
    // 开场页 (web/shared/cover.js): what a card creator card shows above its opening; the page draws it.
    cover: cleanCover(extensions.cicatavern?.cover),
    // The player's name a card creator card has of its own; '' = the one in settings.
    userName: str(extensions.cicatavern?.user_name).trim().slice(0, 24),
    // The variables a card creator card marks read-only.
    readOnly: cleanReadOnly(extensions.cicatavern?.read_only),
    // 剧本 a card brought (web/shared/plot.js): someone else's, so played blind unless the player says otherwise.
    plots: cleanPlots(extensions.cicatavern?.plots).map(plot => ({ ...plot, source: 'imported' })),
    defaultPlot: str(extensions.cicatavern?.default_plot),
    worldbookIds: [],
    hasAvatar: false,
    importedAt: new Date().toISOString(),
  }
}

/**
 * Cards imported before worldbook positions were kept: read them back from
 * the saved PNG (it is the original file). JSON imports keep "before character".
 * @param {Store} store
 */
export async function backfillEntryPositions(store) {
  for (const card of await store.listCards()) {
    const entries = card.book?.entries
    if (!entries?.length || entries.every(e => e.position !== undefined) || !card.hasAvatar) continue
    try {
      const { raw } = parseCardFile('card.png', await readFile(store.avatarPath(card.id)))
      const fresh = normalizeCard(raw).book?.entries ?? []
      entries.forEach((entry, i) => {
        entry.position = (fresh.find(f => f.uid === entry.uid) ?? fresh[i])?.position ?? 0
      })
      await store.saveCard(card)
    } catch {
      // Leave the card as it is; its entries count as "before character".
    }
  }
}

/** @param {Pick<Card, 'firstMes' | 'alternateGreetings'>} card */
export function greetingsOf(card) {
  return [card.firstMes, ...card.alternateGreetings].filter(g => g.trim() !== '')
}

// ─── Back to SillyTavern ──────────────────────────────────────────────────
// A card is kept as the fields this app reads; its picture is the file it came
// in (or the last one written by 修改角色卡), so what the app does not read
// (character_version, entry groups and depths, Tavern Helper scripts…) comes
// from there and the fields kept here go over it.

/**
 * The SillyTavern JSON a card's exports build on: the one in its picture, else the JSON file it was imported from
 * (store.sourcePath; a card imported from a JSON has no picture to carry it). `picture` when the caller has read it
 * already (undefined: read it here). Null when there is neither.
 * @param {Store} store
 * @param {Pick<Card, 'id' | 'hasAvatar' | 'helperScripts'> | null | undefined} card
 * @param {Buffer | null} [picture]
 * @returns {Promise<FileJson | null>}
 */
export async function cardRaw(store, card, picture = undefined) {
  const png = picture !== undefined ? picture : card?.hasAvatar ? await readFile(store.avatarPath(card.id)).catch(() => null) : null
  const fromPicture = rawOfPicture(png)
  if (fromPicture || !card?.id) return fromPicture
  try {
    const raw = JSON.parse(await readFile(store.sourcePath(card.id), 'utf8'))
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) return raw
  } catch {
    // none kept: a card imported from a JSON before the file was kept (3.1.0 and before)
  }
  // Such a card still has its Tavern Helper scripts as they came, kept for running them (card-scripts.mjs remember):
  // its exports get those back, if not the rest of the file.
  if (!(card.helperScripts > 0)) return null
  try {
    const helpers = JSON.parse(await readFile(path.join(path.dirname(store.sourcePath(card.id)), 'hook-scripts.json'), 'utf8'))?.helpers
    return Array.isArray(helpers) && helpers.length ? { data: { extensions: { tavern_helper: { scripts: helpers } } } } : null
  } catch {
    return null
  }
}

/**
 * Keeps `raw`, the JSON a card came in, beside it when it came without a picture; a picture of its own drops it.
 * @param {Store} store @param {string} cardId @param {unknown} raw
 */
export async function keepCardSource(store, cardId, raw, { picture = false } = {}) {
  if (picture) return rm(store.sourcePath(cardId), { force: true })
  if (raw && typeof raw === 'object') await writeFile(store.sourcePath(cardId), JSON.stringify(raw))
}

/** The card JSON in a picture's text chunks, or null. @param {Buffer | null | undefined} buffer @returns {FileJson | null} */
export function rawOfPicture(buffer) {
  if (!buffer) return null
  try {
    const texts = readPngText(buffer)
    const payload = texts.ccv3 ?? texts.chara
    const raw = payload ? decodeCardPayload(payload) : null
    return raw && typeof raw === 'object' ? raw : null
  } catch {
    return null
  }
}

/** @param {unknown} value @returns {FileJson} */
const plain = value => (value && typeof value === 'object' && !Array.isArray(value) ? value : {})

/** A worldbook entry as character_book keeps it, over the entry it was read from. @param {WorldEntry} entry @param {FileJson} [base] */
function stEntry(entry, base = {}) {
  /** @type {FileJson} */
  const out = {
    ...base,
    id: /^\d+$/.test(entry.uid) ? Number(entry.uid) : entry.uid,
    keys: entry.keys,
    secondary_keys: entry.secondaryKeys,
    comment: entry.comment,
    content: entry.content,
    constant: entry.constant,
    selective: entry.selective,
    insertion_order: entry.order,
    enabled: entry.enabled,
    position: entry.position === 1 ? 'after_char' : 'before_char',
    extensions: {
      ...plain(base.extensions),
      position: entry.position,
      selectiveLogic: entry.selectiveLogic,
      probability: entry.probability,
      useProbability: entry.useProbability,
      ...(entry.caseSensitive ? { case_sensitive: true } : {}),
      ...(entry.wholeWords ? { match_whole_words: true } : {}),
      // 递归 as set here (worldbook.mjs recursionFlags), over what the card came with.
      exclude_recursion: entry.extra?.excludeRecursion === true,
      prevent_recursion: entry.extra?.preventRecursion === true,
      delay_until_recursion: entry.extra?.delayUntilRecursion ?? false,
      // 聊天中 @深度 as set here (worldbook.mjs depthOf); the old 紧挨着回复 of an entry not set again since.
      ...(Number.isFinite(entry.extra?.depth) ? { depth: /** @type {EntryExtra} */ (entry.extra).depth } : {}),
      ...(entry.extra?.cicaSend === 'near' ? { cica_send: 'near' } : {}),
    },
  }
  // A world-file style entry keeps its own names for the same things.
  if ('disable' in base) out.disable = !entry.enabled
  if ('key' in base) out.key = entry.keys
  if ('keysecondary' in base) out.keysecondary = entry.secondaryKeys
  if ('order' in base) out.order = entry.order
  return out
}

/**
 * The card as SillyTavern's V3 JSON, for export: the fields kept here over
 * `base`, the JSON it was imported from (rawOfPicture), so the rest survives.
 * @param {CardToSend} card
 * @param {FileJson | null} [base]
 * @returns {StCard}
 */
export function sillyTavernCard(card, base = null) {
  const from = plain(base?.data && typeof base.data === 'object' ? base.data : base)
  const extensions = { ...plain(from.extensions) }
  if (Array.isArray(card.regexScripts)) {
    const before = Array.isArray(extensions.regex_scripts) ? extensions.regex_scripts : []
    // Never the workshop's mark (第七次复核 U6).
    extensions.regex_scripts = withoutMarks(card.regexScripts.map((script, i) => ({ ...plain(before.find(s => s?.id && String(s.id) === script.id) ?? before[i]), ...script })))
  }
  extensions.depth_prompt = { depth: 4, role: 'system', ...plain(extensions.depth_prompt), prompt: card.depthPrompt ?? '' }
  /** @type {FileJson} */
  const own = { ...plain(extensions.cicatavern), ...(card.assetPack?.manifestUrl ? { asset_manifest_url: card.assetPack.manifestUrl } : card.assetPack ? { asset_pack: card.assetPack } : {}), ...(card.statusBar ? { status_bar: card.statusBar } : {}), ...(card.cover ? { cover: card.cover } : {}), ...(card.userName ? { user_name: card.userName } : {}), ...(card.readOnly?.length ? { read_only: card.readOnly } : {}), ...(card.game ? { game: card.game } : {}), ...(card.sim ? { sim: card.sim } : {}), ...(card.plots?.length ? { plots: card.plots.map(({ source: _source, ...plot }) => plot) } : {}), ...(card.plots?.length && card.defaultPlot ? { default_plot: card.defaultPlot } : {}) }
  if (card.assetBindings) own.asset_bindings = card.assetBindings
  if (card.assetPack?.manifestUrl) delete own.asset_pack
  else if (card.assetPack) delete own.asset_manifest_url
  if (Object.keys(own).length) extensions.cicatavern = own
  /** @type {FileJson} */
  const data = {
    ...from,
    name: card.name,
    description: card.description,
    personality: card.personality,
    scenario: card.scenario,
    first_mes: card.firstMes,
    mes_example: card.mesExample,
    creator_notes: card.creatorNotes,
    system_prompt: card.systemPrompt,
    post_history_instructions: card.postHistoryInstructions,
    alternate_greetings: card.alternateGreetings,
    tags: card.tags,
    creator: card.creator,
    extensions,
  }
  delete data.creatorcomment
  if (card.book) {
    const book = plain(from.character_book)
    const rawEntries = Array.isArray(book.entries) ? book.entries : Object.values(plain(book.entries))
    const byUid = new Map(rawEntries.filter(e => e && typeof e === 'object').map((e, i) => [String(e.uid ?? e.id ?? i), e]))
    data.character_book = { ...book, name: book.name || card.book.name || card.name, entries: card.book.entries.map(entry => stEntry(entry, byUid.get(entry.uid))) }
    // SillyTavern links the book it takes out of a card only by this name (1.18: its 「导入世界书」 fills the form in and
    // saves nothing): without it the entries, and the variables that start in them, were never used there.
    if (!extensions.world) extensions.world = data.character_book.name
  } else delete data.character_book
  return { spec: 'chara_card_v3', spec_version: '3.0', data }
}

/** A card's name without its version ("林雪-异能抽奖系统-v1.2" → "林雪-异能抽奖系统"), to find older versions of it. @param {string | null | undefined} name */
export function baseName(name) {
  return String(name ?? '')
    .trim()
    .replace(/[\s_-]*[vV]\d+(\.\d+)*$/, '')
    .trim()
}

/**
 * The newest other card with the same base name.
 * @template {Pick<Card, 'id' | 'name' | 'importedAt'>} Row
 * @param {Row[]} cards - or their rows in the list.
 * @param {Pick<Card, 'id' | 'name'>} card
 * @returns {Row | null}
 */
export function previousVersion(cards, card) {
  const base = baseName(card.name)
  if (!base) return null
  return cards.filter(other => other.id !== card.id && baseName(other.name) === base).sort((a, b) => b.importedAt.localeCompare(a.importedAt))[0] ?? null
}

/**
 * The scripts switch a card keeps across a new version of itself (reimported in place, saved again from 创作角色卡).
 * @param {Card | null | undefined} old
 * @returns {Pick<Card, 'scriptsOff' | 'scriptsLock' | 'workshopScripts' | 'grantsEpoch'>}
 */
export function keptScriptSwitch(old) {
  /** @type {FileJson} */
  const kept = {}
  for (const key of /** @type {const} */ (['scriptsOff', 'scriptsLock', 'workshopScripts', 'grantsEpoch'])) if (old?.[key] !== undefined) kept[key] = old[key]
  return kept
}

/**
 * `card`, read from a file, as the next version of `old`: its id, and what the player set on it (pictures, voices,
 * mounted lorebooks, group, switches) stay. `avatar`, `coverArt`: whether the file brings pictures of its own.
 * @param {Card} card
 * @param {Card} old
 */
export function asNextVersion(card, old, { avatar = false, coverArt = false } = {}) {
  // fileName: the name a script brought it in by (library-writes.mjs importRawCharacter), where it is another than its own.
  Object.assign(card, { id: old.id, ...(old.fileName ? { fileName: old.fileName } : {}), media: old.media, worldbookIds: old.worldbookIds ?? [], hasAvatar: avatar || old.hasAvatar, group: old.group ?? '', archived: old.archived === true, pinned: old.pinned === true, favorite: old.favorite === true, ...keptScriptSwitch(old) })
  // 开场页的图 stays, unless the file brings one of its own.
  if (!coverArt && old.coverArt) card.coverArt = old.coverArt
  else if (!coverArt) delete card.coverArt
  return card
}

/** @param {Card} card @returns {CardSummary} */
export function cardSummary(card) {
  return {
    id: card.id,
    name: card.name,
    creator: card.creator,
    tags: card.tags,
    hasAvatar: card.hasAvatar,
    // 开场页的图 picked for the card: when (a number for the picture's address to change with it), else 0.
    coverArt: Number(card.coverArt) || 0,
    greetings: greetingsOf(card).length,
    ...(card.assetPack ? { hasAssetPack: true } : {}),
    ...(Array.isArray(card.assetBindings?.cgs) && card.assetBindings.cgs.some(g => Array.isArray(g?.pictures) && g.pictures.some(p => /\.mp4$/i.test(p))) ? { assetVideo: true } : {}),
    bookEntries: card.book?.entries.length ?? 0,
    // Of those, the ones in use, and the always-on ones among them (the rest wait for their keywords).
    bookEnabled: card.book?.entries.filter(e => e.enabled !== false).length ?? 0,
    bookConstant: card.book?.entries.filter(e => e.enabled !== false && e.constant).length ?? 0,
    worldbookIds: card.worldbookIds,
    creatorNotes: card.creatorNotes.slice(0, 400),
    // Cards imported before 0.2 stored only a count.
    regexScripts: Array.isArray(card.regexScripts) ? card.regexScripts.length : Number(card.regexScripts) || 0,
    helperScripts: card.helperScripts ?? 0,
    // Scripts the page runs while the card's chat is open, and 脚本按钮 above the input box (web/card-scripts.js).
    pageScripts: Boolean(card.helperList?.some(item => item.on && mayRunOnPage(item))),
    hasSchema: Boolean(card.mvuSchema),
    // Replies end with an <UpdateVariable> block (the page offers 补写变量 when one does not).
    mvu: usesMvu(card, card.book ? [card.book] : []),
    importedAt: card.importedAt,
    group: card.group ?? '',
    // 脚本 (the card's ⋯, plans/19 第八节 2): off, why the app turned it off ('malicious'), the hosts its frames may
    // reach when it came from the workshop (null: no limit), and when its asked-for answers were last reset.
    scriptsOff: card.scriptsOff === true,
    scriptsLock: card.scriptsLock ?? null,
    workshopHosts: card.workshopScripts ? card.workshopScripts.hosts ?? [] : null,
    grantsEpoch: Number(card.grantsEpoch) || 0,
    archived: card.archived === true,
    pinned: card.pinned === true,
    favorite: card.favorite === true,
    // 衣柜 (wear.mjs): somebody in the cast has more than the usual outfit.
    wardrobe: Boolean(card.media?.roster?.some(entry => entry?.wardrobe?.length || entry?.wearPath)),
    // 换装间 (plans/85) opens for any card with a cast, a wardrobe or none yet.
    cast: Boolean(card.media?.roster?.length),
    // 读小说 (novel-vn.mjs): a book's card, read in its own chat rather than played.
    ...(card.novel ? { novel: true } : {}),
  }
}

const GROUP_MAX = 30

/** A group name as the card list keeps it: trimmed, one line, short; '' is no group. @param {unknown} value */
export function cleanGroup(value) {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, GROUP_MAX) : ''
}

/**
 * Where a card sits in the list: its group, whether it is archived, pinned (置顶) or a favorite (收藏). Returns the changed card.
 * @param {Card} card
 * @param {{ group?: unknown, archived?: unknown, pinned?: unknown, favorite?: unknown }} [change] - one left out stays.
 */
export function organizeCard(card, { group, archived, pinned, favorite } = {}) {
  if (group !== undefined) card.group = cleanGroup(group)
  if (pinned !== undefined) card.pinned = pinned === true
  if (favorite !== undefined) card.favorite = favorite === true
  if (archived !== undefined) {
    card.archived = archived === true
    card.archivedAt = card.archived ? new Date().toISOString() : undefined
  }
  return card
}

/**
 * Cards in the list's own order (拖拽排序, `order` the ids as dragged): the ones not in it yet, newly
 * imported, first, newest on top as they come; then the rest as ordered. Pinned cards and groups are
 * the page's to sort out; this order holds inside each.
 * @template {{ id: string }} Row
 * @param {Row[]} cards
 * @param {string[]} order
 */
export function orderCards(cards, order) {
  const at = new Map(order.map((id, i) => /** @type {const} */ ([id, i])))
  const fresh = cards.filter(card => !at.has(card.id))
  const placed = cards.filter(card => at.has(card.id)).sort((a, b) => /** @type {number} */ (at.get(a.id)) - /** @type {number} */ (at.get(b.id)))
  return [...fresh, ...placed]
}

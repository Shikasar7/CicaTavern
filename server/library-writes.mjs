// @ts-check
// What plugins, cards, presets and global scripts read and write of the library: presets, personas, cards, lorebooks
// (plans/86 第 6 节). One table of writes and one of reads, each by the name a frame calls it: CicaTavern's groups
// ('presets.create', by id) and Tavern Helper's functions ('createPreset', by name, answering as it does), so the page
// hands a call over as it is; and what SillyTavern's own functions hand over in its shapes ('savePreset', 'saveWorldInfo',
// st-library.mjs). Every write is one changes.run (changes.mjs): recorded first, to be taken back, nothing
// done when it is refused. The open chat follows at once: its fixed prefix is built again when what it goes by changed.
//
// A lorebook a script made (createWorldbook) is its chat's alone (frames.mjs chatBooks) until it is bound to more than
// the chat: then it is saved into the library with what the chat made of it.
import { BASIC_ID, VN_ID, builtinCopy, isCopyRecord } from './basic.mjs'
import { asNextVersion, cardRaw, rawOfPicture, rulebookOf, simbookOf, writeCardPng } from './cards.mjs'
import { chatPicks, presetFor } from './chats.mjs'
import { chatBooks, entriesFromTh, prefixEntries, thEntry, withChatChanges } from './frames.mjs'
import { ensureBook } from './forge/edit.mjs'
import { bindRoster } from './native-assets.mjs'
import { refusal } from './plugin-api.mjs'
import { importOwnPreset, normalizePreset } from './presets.mjs'
import { applyThPreset, builtinToRead, newThPreset, presetScriptsOf, thPresetWhole, withPresetScripts } from './preset-scripts.mjs'
import { applyStPreset, stPreset, worldEntries } from './st-library.mjs'
import { applyThCharacter, newThCharacter, thCharacter, touchesRaw, writeCardExtension } from './th-character.mjs'
import { bookCounts, emptyBook, normalizeBook, worldFile } from './worldbook.mjs'
import { cleanPersona } from '../web/shared/personas.js'
import { newId } from './store.mjs'
import { msg } from './i18n.mjs'

/** @import { Card, FileJson, KeptPreset, Persona, PickList } from '../types/card.d.ts' */
/** @import { Chat } from '../types/chat.d.ts' */
/** @import { WorldBook, WorldEntry } from '../types/worldbook.d.ts' */
/** @typedef {ReturnType<typeof import('./store.mjs').createStore>} Store */
/** Whoever asked. @typedef {{ kind: string, id?: string, name?: string }} Writer */
/** A row of one of the finders below. @typedef {{ id: string, name: string }} Row */
/**
 * What one run writes with (changes.mjs run). What a key's document is, its kind says: any here.
 * @typedef {object} Op
 * @property {(key: string, options?: { raw?: boolean }) => Promise<any>} read
 * @property {(key: string, change: (doc: any) => any, options?: { raw?: boolean, pictures?: Record<string, Buffer | null>, follows?: boolean }) => Promise<any>} edit
 * @property {(key: string, doc: any, options?: { pictures?: Record<string, Buffer> }) => Promise<any>} create
 * @property {(key: string) => Promise<unknown>} remove
 * @property {(key: string, name: string) => Promise<Buffer | null>} picture
 */
/**
 * What the chat itself is to change to, once the rest is written.
 * @typedef {object} Turn
 * @property {string} [presetId]
 * @property {string} [personaId]
 * @property {{ book: WorldBook, to?: string }[]} away - lorebooks of its own that go, and the library's each became (none: deleted).
 * @property {string} [unbind] - the name of a deleted one that may be the chat's bound book.
 * @property {{ book: WorldBook, entries: WorldEntry[] }} [entries] - one of its own that stays, and what it has from now on.
 */
/** One write under way; `shownRegex`: the regex as the page showed them to the script. @typedef {{ op: Op, chat: Chat | null, turn: Turn, shownRegex?: any[] }} Run */
/** The ability a plugin needs for a read; null: none. @typedef {string | null} Need */
/** @typedef {Record<string, [need: Need | ((chat: Chat | null, ...args: any[]) => Promise<Need>), work: (chat: Chat | null, ...args: any[]) => Promise<any>]>} Reads */
/** @typedef {Record<string, [need: string, work: (run: Run, ...args: any[]) => Promise<any>]>} Writes */

/** @param {unknown} value @returns {value is FileJson} */
const isRecord = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value)
const same = (/** @type {unknown} */ a, /** @type {unknown} */ b) => JSON.stringify(a) === JSON.stringify(b)
/** @param {unknown} value */
const textOf = value => (typeof value === 'string' ? value.trim() : '')
const PNG_DATA = /^data:image\/png;base64,([A-Za-z0-9+/=\s]+)$/
const MAX_PICTURE = 15 * 1024 * 1024

// The rows the finders go by, one function each: the store keeps what it made of a file by the function (store.mjs listed).
const presetRow = (/** @type {KeptPreset} */ preset) => ({ id: preset.id, name: String(preset.name ?? ''), copy: isCopyRecord(preset), importedAt: preset.importedAt ?? '' })
// `file`: the name a script brought it in by (importRawCharacter), where that is not its own. `book`: the lorebook in it.
const cardRow = (/** @type {Card} */ card) => ({ id: card.id, name: card.name, file: card.fileName ?? '', book: card.book?.name ?? '' })
const bookRow = (/** @type {WorldBook} */ book) => ({ id: book.id, name: book.name, description: book.description ?? '', scanDepth: book.scanDepth ?? null, ...bookCounts(book) })
// Fields of a card that no open chat's prefix has: a change to these alone leaves the open chat as it is.
const BESIDE_PROMPT = ['creatorNotes', 'creator', 'tags', 'firstMes', 'alternateGreetings', 'hasAvatar', 'coverArt', 'importedAt']

/** Tavern Helper's entries of a book, and the same book with each entry under the number it goes by there. */
const thEntries = (/** @type {WorldBook} */ book) => book.entries.map(thEntry)
const numbered = (/** @type {WorldBook} */ book) => book.entries.map((entry, index) => ({ ...entry, uid: String(thEntry(entry, index).uid) }))

const invalid = (/** @type {string} */ message) => refusal(400, message, 'invalid')
const noChat = () => refusal(409, msg`没有打开的对话`, 'no-chat')
const noPreset = (/** @type {string} */ name) => refusal(400, msg`没有叫「${name}」的预设`, 'not-found')
const builtinInUse = () => refusal(400, msg`这个对话用的是应用自带的预设，脚本不能改它`, 'builtin')
const builtinPreset = () => refusal(400, msg`应用自带的预设和它的快照，脚本不能改`, 'builtin')
const noBook = (/** @type {string[]} */ names) => refusal(404, msg`没有叫「${names.join('、')}」的世界书`, 'not-found')
const noCard = (/** @type {string} */ name) => refusal(404, msg`没有叫「${name}」的角色卡`, 'not-found')
const noPersona = (/** @type {string} */ name) => refusal(404, msg`没有叫「${name}」的角色，或者不止一个`, 'not-found')

/** A name something new may have: not empty, not one of Tavern Helper's own words. @param {unknown} value */
function nameOf(value) {
  const name = textOf(value)
  if (!name) throw invalid(msg`名字不能空着`)
  return name
}

/**
 * @param {object} deps
 * @param {Store} deps.store
 * @param {ReturnType<typeof import('./changes.mjs').createChanges>} deps.changes - createChanges()
 * @param {(chatId: string) => boolean} deps.isRunning - (chatId) → a reply is being written there
 * @param {(chat: Chat, keys: string[], at: { card: Card, globalBookIds: string[] }) => Promise<boolean>} deps.goesBy - async (chat, keys, { card, settings }) → whether any of these is in what the chat's prefix is built from
 * @param {(chatId: string, keys: string[], options: { also: ((chat: Chat) => Promise<any>) | null, personas: any, noted: (followed: any) => Promise<unknown> }) => Promise<{ chat: Chat }>} deps.followChange - async (chatId, keys, { also, personas, noted }) → { chat }: the chat's prefix built again (http.mjs)
 * @param {(owner: any, need: Need) => Promise<Writer>} deps.writer - async (owner, need) → { kind, id, name }, throws when it is a plugin that may not
 * @param {(file: { filename: string, data: string }) => { card: Card, avatar: Buffer | null, raw?: FileJson | null, game?: unknown, sim?: unknown, coverArt?: Buffer | null }} deps.readCard - ({ filename, data }) → a card file read (http.mjs readCardUpload)
 * @param {(rules: { game: unknown, sim: unknown }) => Record<string, Buffer>} deps.ruleFiles - ({ game, sim }) → the rule books a card file brings as the files a card has them in, { name: Buffer }
 * @param {(cardId: string, file: { text: string, filename: string }) => Promise<Chat>} deps.importChat - async (cardId, { text, filename }) → the chat made
 * @param {(chat: Chat) => any} deps.chatView - the chat as the page has it (http.mjs)
 * @param {(error: any) => void} [deps.failed] - (error): the chat could not follow a change already made
 */
export function createLibraryWrites({ store, changes, isRunning, goesBy, followChange, writer, readCard, ruleFiles, importChat, chatView, failed = () => {} }) {
  // ─── Finding things, by id or by the name Tavern Helper calls them ───
  store.keepOfCards(cardRow)
  const cardRows = async () => (await store.listCardSummaries(cardRow)).flatMap(({ summary }) => summary ?? [])

  const presetRows = () => store.listPresetSummaries(presetRow)
  /** The preset called `name`, the chat's first where two have it; 'in_use' the chat's. null for none, or a built-in one. @param {Chat | null} chat @param {unknown} name */
  async function presetNamed(chat, name) {
    const rows = await presetRows()
    const inUse = rows.find(row => row.id === chat?.presetId)
    if (name === 'in_use') return inUse ?? null
    const wanted = String(name ?? '').trim()
    return inUse?.name.trim() === wanted ? inUse : rows.find(row => row.name.trim() === wanted) ?? null
  }
  /** Id → what Tavern Helper calls it, and its name in the player's language. @type {Record<string, [string, () => string]>} */
  const BUILTIN = /** @type {any} */ ({ __proto__: null, [BASIC_ID]: ['基础预设', () => msg`基础预设`], [VN_ID]: ['视觉小说预设', () => msg`视觉小说预设`] })
  const builtinNamed = (/** @type {string} */ name) => Object.keys(BUILTIN).find(id => BUILTIN[id][0] === name || String(BUILTIN[id][1]()) === name) ?? null
  const presetTaken = async (/** @type {string} */ name) => name === 'in_use' || Boolean(builtinNamed(name)) || (await presetRows()).some(row => row.name.trim() === name)

  /** The card called `name` (its id, its name, the file name it came in by, or that with .png), the chat's first; 'current' the chat's. @param {Chat | null} chat @param {unknown} name */
  async function cardNamed(chat, name) {
    const rows = await cardRows()
    const own = rows.find(row => row.id === chat?.cardId) ?? null
    if (name === 'current') return own
    const wanted = String(name ?? '').trim().toLowerCase()
    if (!wanted) return null
    const called = (/** @type {ReturnType<typeof cardRow>} */ row) => [row.id, row.name, `${row.name}.png`, ...(row.file ? [row.file, `${row.file}.png`] : [])].some(one => String(one).trim().toLowerCase() === wanted)
    return own && called(own) ? own : rows.find(row => row.id.toLowerCase() === wanted) ?? rows.find(called) ?? null
  }

  /** The persona the chat is played as; without a chat, the default. @param {Chat | null} chat @returns {Promise<Persona>} */
  async function personaInUse(chat) {
    const card = chat && await store.getCard(chat.cardId).catch(() => null)
    return card ? (await chatPicks(store, chat, card)).persona : (list => list.items.find(item => item.id === list.defaultId))(await store.getPersonas())
  }
  /** The persona Tavern Helper means by `name`: 'current' (or nothing), an id, or a name only one has. 'user' is what this app called the current one. @param {Chat | null} chat @param {any} name @returns {Promise<Persona | null>} */
  async function personaNamed(chat, name) {
    if (!name || name === 'current') return personaInUse(chat)
    const { items } = await store.getPersonas()
    const wanted = String(name).toLowerCase()
    const called = items.filter(item => item.name.toLowerCase() === wanted)
    return items.find(item => item.id === name) ?? (called.length === 1 ? called[0] : !called.length && name === 'user' ? personaInUse(chat) : null)
  }

  /** The library's books called `name`, those the chat reads or that are global first. @param {Chat | null} chat @param {unknown} name @returns {Promise<ReturnType<typeof bookRow>[]>} */
  async function booksNamed(chat, name) {
    const wanted = String(name ?? '').trim()
    if (!wanted) return []
    const { globalBookIds } = await store.getSettings()
    const near = new Set([...(chat?.bookIds ?? []), ...globalBookIds])
    return (await store.listBookSummaries(bookRow)).filter(row => row.name.trim() === wanted).sort((a, b) => /** @type {any} */ (near.has(b.id)) - /** @type {any} */ (near.has(a.id)))
  }
  /** The lorebook called `name` in a card itself: the chat's card's, else (`any`) another's. @param {Chat | null} chat @param {string} name @param {boolean} any @returns {Promise<WorldBook | null>} */
  async function bookInCard(chat, name, any) {
    const own = chat && (await store.getCard(chat.cardId).catch(() => null))?.book
    if (own?.name.trim() === name) return own
    const row = any && (await cardRows()).find(one => one.book.trim() === name)
    return row ? (await store.getCard(row.id)).book : null
  }
  const chatBookNamed = (/** @type {Chat | null} */ chat, /** @type {unknown} */ name) => chatBooks(chat).find(book => book.name === String(name ?? '').trim()) ?? null
  /**
   * The one lorebook SillyTavern's loadWorldInfo and saveWorldInfo mean by a name: one a script made in this chat, the one in
   * the chat's card, else the library's. → { made } | { own: the card's id, book } | { row } | {}
   * @param {Chat | null} chat
   * @param {unknown} name
   * @returns {Promise<{ made?: WorldBook, own?: string, book?: WorldBook, row?: Row }>}
   */
  async function worldNamed(chat, name) {
    const given = textOf(name)
    const card = chat && await store.getCard(chat.cardId).catch(() => null)
    // By the name as it is, else as a new one of that name is called (emptyBook).
    for (const wanted of given ? new Set([given, emptyBook(given).name]) : []) {
      const made = chatBookNamed(chat, wanted)
      if (made) return { made }
      if (card?.book?.name.trim() === wanted) return { own: card.id, book: card.book }
      const [row] = await booksNamed(chat, wanted)
      if (row) return { row }
    }
    return {}
  }
  const cardOfBook = (/** @type {unknown} */ id) => /^card-([\w-]+)$/.exec(String(id))?.[1] ?? null
  const keyOf = (/** @type {string} */ type, /** @type {unknown} */ id) => {
    if (!/^[\w-]{1,64}$/.test(String(id ?? ''))) throw invalid(msg`编号不对`)
    return `${type}:${id}`
  }
  /** A card's key, to be changed: not the hidden one 直连对话's chats are on. @param {any} id */
  async function cardKey(id) {
    const key = keyOf('card', id)
    if ((await store.getCard(id)).direct) throw refusal(404, '角色卡不存在', 'not-found')
    return key
  }

  // ─── The shapes ──────────────────────────────────────────────────────

  /** @param {Persona} item @param {PickList<Persona>} picks */
  function thPersona(item, picks) {
    return {
      avatar_id: item.id, avatar: item.id, name: item.name, title: item.title, description: item.description, position: 0, depth: 2, role: 0, lorebook: '',
      connections: Object.entries(picks.cards).filter(([, id]) => id === item.id).map(([id]) => ({ type: 'character', id })), is_default: picks.defaultId === item.id,
    }
  }
  /** The name of the lorebook a card has as its own: the one in it, else the first mounted on it. @param {Card} card @returns {Promise<string | null>} */
  async function mainBook(card) {
    if (card.book) return card.book.name
    for (const id of card.worldbookIds ?? []) {
      const book = await store.getBook(id).catch(() => null)
      if (book) return book.name
    }
    return null
  }
  const characterOf = async (/** @type {Card} */ card) => thCharacter(card, await cardRaw(store, card), /** @type {any} */ (await mainBook(card)))
  const presetWhole = async (/** @type {any} */ kept) => {
    const preset = isCopyRecord(kept) ? builtinCopy(kept) : kept
    return preset.builtin ? thPresetWhole(builtinToRead(preset, (await store.getSettings()).language)) : thPresetWhole(preset, await store.getPresetScripts(preset.id))
  }

  // ─── Reads: (chat, ...args) → the answer ─────────────────────────────

  /** @type {Reads} */
  const reads = {
    'presets.list': ['presets', async chat => [
      ...Object.entries(BUILTIN).map(([id, [, name]]) => ({ id, name: name(), builtin: true, inUse: (chat?.presetId || (chat ? BASIC_ID : null)) === id })),
      ...(await presetRows()).map(({ id, name, copy }) => ({ id, name, builtin: copy, inUse: chat?.presetId === id })),
    ]],
    'presets.get': ['presets', async (chat, id) => {
      keyOf('preset', id)
      const preset = BUILTIN[id] ? await presetFor(store, id) : await store.getPreset(id)
      return { id: preset.id, name: preset.name, ...await presetWhole(preset) }
    }],
    // Any preset by name. What the chat itself goes by (its preset, card and persona) a plugin reads with no ability.
    getPreset: [async (chat, name) => (name === 'in_use' ? null : 'presets'), async (chat, name) => {
      const row = await presetNamed(chat, name)
      if (!row && name !== 'in_use') throw noPreset(String(name))
      if (!row && !chat) throw noChat()
      return presetWhole(row ? await store.getPreset(row.id) : await presetFor(store, /** @type {Chat} */ (chat).presetId ?? BASIC_ID) ?? await presetFor(store, BASIC_ID))
    }],
    // The same as SillyTavern's preset file (getPresetManager().getCompletionPresetByName).
    getCompletionPresetByName: [async (chat, name) => (name === 'in_use' ? null : 'presets'), async (chat, name) => {
      const row = await presetNamed(chat, name)
      const id = row?.id ?? (name === 'in_use' ? chat?.presetId ?? BASIC_ID : builtinNamed(textOf(name)))
      if (name === 'in_use' && !chat) throw noChat()
      if (!id) throw noPreset(String(name))
      const kept = BUILTIN[id] ? await presetFor(store, id) : await store.getPreset(id).catch(() => null) ?? await presetFor(store, BASIC_ID)
      const preset = isCopyRecord(kept) ? builtinCopy(kept) : kept
      return preset.builtin ? stPreset(builtinToRead(preset, (await store.getSettings()).language)) : stPreset(preset, await store.getPresetScripts(preset.id))
    }],
    'personas.list': ['personas', async chat => {
      const [list, current] = await Promise.all([store.getPersonas(), personaInUse(chat)])
      return list.items.map(({ id, name, title }) => ({ id, name, title, isDefault: id === list.defaultId, current: id === current.id }))
    }],
    'personas.get': ['personas', async (chat, id) => {
      const list = await store.getPersonas()
      const item = list.items.find(one => one.id === id)
      if (!item) throw refusal(404, msg`没有这个角色`, 'not-found')
      return { ...item, isDefault: id === list.defaultId, current: id === (await personaInUse(chat)).id, cardIds: Object.keys(list.cards).filter(cardId => list.cards[cardId] === id) }
    }],
    getPersona: [async (chat, name) => (!name || name === 'current' || name === 'user' ? null : 'personas'), async (chat, name) => {
      const item = await personaNamed(chat, name)
      if (!item) throw noPersona(String(name))
      return thPersona(item, /** @type {PickList<Persona>} */ (await store.getPersonas()))
    }],
    'characters.list': ['characters', async chat => (await store.listCardNames()).map(({ id, name }) => ({ id, name, current: id === chat?.cardId }))],
    'characters.get': ['characters', async (chat, id) => {
      keyOf('card', id)
      const card = await store.getCard(id)
      return { ...await characterOf(card), worldbook_ids: card.worldbookIds ?? [] }
    }],
    getCharacter: [async (chat, name) => (name === 'current' ? null : 'characters'), async (chat, name) => {
      // 直连对话's card is in no list, and is still what its chats have.
      const id = name === 'current' ? chat?.cardId : (await cardNamed(chat, name))?.id
      const card = id && await store.getCard(id).catch(() => null)
      if (!card) throw noCard(String(name))
      return characterOf(card)
    }],
    'books.list': ['books', async () => {
      const { globalBookIds } = await store.getSettings()
      return (await store.listBookSummaries(bookRow)).map(row => ({ ...row, global: globalBookIds.includes(row.id) }))
    }],
    // SillyTavern's lorebook file, null for none of that name. As it is kept: what this chat's card changed for the chat alone is not in it.
    loadWorldInfo: ['books', async (chat, name) => {
      const { made, book, row } = await worldNamed(chat, name)
      return made || book || row ? worldFile(made ? asRead(chat, made) : book ?? await store.getBook(/** @type {Row} */ (row).id)) : null
    }],
    // `card-<id>`: the lorebook in a card itself.
    'books.get': ['books', async (chat, id) => {
      const cardId = cardOfBook(id)
      keyOf('book', id)
      const book = cardId ? (await store.getCard(cardId)).book : await store.getBook(id)
      if (!book) throw refusal(404, msg`这张卡没有自带世界书`, 'not-found')
      return { id, name: book.name, description: book.description ?? '', scanDepth: book.scanDepth ?? null, entries: thEntries(book) }
    }],
  }

  // ─── Writes: (run, ...args) → the answer ─────────────────────────────
  // run: { op (changes.mjs), chat (or null), turn }. `turn` is what the chat itself is to change to once the rest is
  // written: { presetId, personaId, away: [{ book: a lorebook of its own, as it reads it, that goes, to: the library's
  // it became }], entries: { book: one of its own that stays, entries: what it has from now on } }.

  /** @param {Run} run @param {string} name @param {any} th - a preset in Tavern Helper's shape. */
  async function makePreset({ op }, name, th) {
    let made
    try {
      made = newThPreset(name, th ?? null)
    } catch (error) {
      throw invalid(/** @type {Error} */ (error).message)
    }
    await op.create(`preset:${made.preset.id}`, made)
    return { id: made.preset.id, name }
  }
  /** @param {Run} run @param {string} id @param {any} th @param {any[]} [shownRegex] */
  async function writePreset({ op }, id, th, shownRegex = []) {
    keyOf('preset', id)
    if (BUILTIN[id]) throw builtinPreset()
    if (!isRecord(th) || (th.prompts !== undefined && !Array.isArray(th.prompts))) throw invalid(msg`预设的格式不对`)
    const { preset } = await op.edit(`preset:${id}`, doc => {
      if (isCopyRecord(doc.preset)) throw builtinPreset()
      try {
        // Only its settings, say: the entries stay.
        applyThPreset(doc.preset, { ...th, prompts: th.prompts ?? [] }, /** @type {any} */ ({ scripts: doc.scripts, onScripts: (/** @type {any[]} */ scripts) => (doc.scripts = scripts), shownRegex }))
      } catch (error) {
        throw invalid(/** @type {Error} */ (error).message)
      }
      return doc
    })
    return { id, name: preset.name }
  }
  /** @param {Run} run @param {string} id @param {string} name */
  async function renamePreset({ op }, id, name) {
    if (BUILTIN[id]) throw builtinPreset()
    await op.edit(keyOf('preset', id), doc => {
      doc.preset.name = name
      return doc
    })
    return { id, name }
  }
  /** The preset 'in_use' or by name, to be changed. @param {Run} run @param {unknown} name */
  async function presetToWrite({ chat }, name) {
    if (name === 'in_use' && !chat) throw noChat()
    const row = await presetNamed(chat, name)
    if (row && !row.copy) return row
    if (name === 'in_use') throw builtinInUse()
    throw row || builtinNamed(String(name).trim()) ? builtinPreset() : noPreset(String(name))
  }
  /** @param {Run} run @param {string} id */
  async function usePreset({ chat, turn }, id) {
    if (!chat) throw noChat()
    if ((chat.presetId ?? '') !== id) turn.presetId = id
    return { id }
  }

  const PERSONA = /** @type {const} */ (['name', 'title', 'description'])
  /** @param {any} given */
  function personaPart(given) {
    const part = Object.fromEntries(PERSONA.filter(key => typeof given?.[key] === 'string' && (key !== 'name' || given.name.trim())).map(key => [key, given[key]]))
    // The list would keep the start of it: a name cut short is another one, which the next call by name does not find.
    const kept = cleanPersona(part)
    if (/** @type {(typeof PERSONA[number])[]} */ (Object.keys(part)).some(key => part[key].trim().length > kept[key].trim().length)) throw invalid(msg`人设的名字和备注最多 80 个字，描述最多 10 万个字`)
    return part
  }
  /** @param {Run} run @param {any} given */
  async function makePersona({ op }, given) {
    const id = newId()
    const item = await op.create(`persona:${id}`, personaPart(given))
    return { id, name: item.name }
  }
  /** Tavern Helper's `is_default` and `connections` of a persona. No default at all is not a thing here: that one stays. @param {Run} run @param {string} id @param {any} given */
  async function pickPersona({ op }, id, { is_default: isDefault, connections }) {
    if (isDefault !== true && !Array.isArray(connections)) return
    const cards = await store.listCardNames()
    const linked = Array.isArray(connections) ? new Set(connections.filter(one => one?.type === 'character').map(one => cards.find(row => [row.id, row.name, `${row.name}.png`].includes(one.id))?.id).filter(Boolean)) : null
    await op.edit('picks', picks => {
      if (isDefault === true) picks.personaDefault = id
      if (linked) {
        for (const [cardId, own] of Object.entries(picks.personaCards)) if (own === id && !linked.has(cardId)) delete picks.personaCards[cardId]
        for (const cardId of linked) picks.personaCards[cardId] = id
      }
      return picks
    })
  }
  /** @param {Run} run @param {string} id @param {unknown} given */
  async function writePersona(run, id, given) {
    if (!isRecord(given)) throw invalid(msg`角色设定的格式不对`)
    const item = await run.op.edit(keyOf('persona', id), item => ({ ...item, ...personaPart(given) }))
    return { id, name: item.name }
  }
  /** @param {Run} run @param {unknown} name @param {any} [given] */
  async function makePersonaNamed(run, name, given = {}) {
    const wanted = nameOf(name)
    if (wanted === 'current' || (await store.getPersonas()).items.some(item => item.name.toLowerCase() === wanted.toLowerCase())) return false
    const { id } = await makePersona(run, { ...(isRecord(given) ? given : {}), name: wanted })
    await pickPersona(run, id, given ?? {})
    return true
  }
  /** @param {Run} run @param {string} id @param {any} given */
  async function replacePersona(run, id, given) {
    await writePersona(run, id, given)
    await pickPersona(run, id, given)
  }

  /** A picture a page sent (a PNG as a data: address), null for anything else: a name of one is no new picture. @param {unknown} value */
  function pictureOf(value) {
    const match = typeof value === 'string' ? PNG_DATA.exec(value) : null
    if (!match) {
      if (typeof value === 'string' && value.startsWith('data:')) throw invalid(msg`头像要转成 PNG 再保存`)
      return null
    }
    const png = Buffer.from(match[1], 'base64')
    if (png.length > MAX_PICTURE) throw invalid(msg`图片太大了（15 MB 以内）`)
    return png
  }
  /** @param {Run} run @param {string} name @param {any} [given] - a character in Tavern Helper's shape. */
  async function makeCharacter(run, name, given = {}) {
    if (!isRecord(given)) throw invalid(msg`角色卡的格式不对`)
    const { card, raw } = newThCharacter(name, given)
    const picture = pictureOf(given.avatar)
    if (textOf(given.worldbook)) card.worldbookIds = await bookIds(run, [given.worldbook], { copy: true })
    bindRoster(card)
    const files = ruleFiles({ game: rulebookOf(raw), sim: simbookOf(raw) })
    await run.op.create(`card:${card.id}`, { card, raw }, { pictures: { ...files, ...(picture ? { 'avatar.png': pngWith(picture, raw) } : {}) } })
    return { id: card.id, name: card.name }
  }
  /** @param {Buffer} picture @param {FileJson} raw */
  function pngWith(picture, raw) {
    try {
      return writeCardPng(picture, raw)
    } catch {
      throw invalid(msg`头像要转成 PNG 再保存`)
    }
  }
  /** @param {Run} run @param {string} id @param {any} given @param {{ rename?: boolean }} [options] */
  async function writeCharacter(run, id, given, options) {
    if (!isRecord(given)) throw invalid(msg`角色卡的格式不对`)
    await cardKey(id)
    const card = await store.getCard(id)
    const picture = pictureOf(given.avatar)
    if (picture) pngWith(picture, {})
    // The card's own file is read and written only for what is in it alone.
    const raw = touchesRaw(given) ? await cardRaw(store, card) : null
    const inRaw = !same(raw, applyThCharacter({ card: structuredClone(card), raw: structuredClone(raw) }, given).raw ?? null)
    const { regex_scripts: regex } = isRecord(given.extensions) ? given.extensions : {}
    const { version: _version, extensions: _extensions, ...fields } = given
    const asked = inRaw ? given : { ...fields, ...(regex ? { extensions: { regex_scripts: regex } } : {}) }
    // Its lorebook, when it is another than it reads back as: '' and null take the mounted one off. The one in the card stays.
    const main = await mainBook(card)
    const rebind = given.worldbook !== undefined && (textOf(given.worldbook) || null) !== main
    const [first] = rebind && textOf(given.worldbook) ? await bookIds(run, [given.worldbook], { move: run.chat?.cardId === id, copy: true, had: card.worldbookIds ?? [] }) : []
    const { card: next } = await run.op.edit(`card:${id}`, doc => {
      applyThCharacter(doc, asked, options)
      if (rebind) {
        const mounted = doc.card.worldbookIds ?? []
        const others = (doc.card.book ? mounted : mounted.slice(1)).filter(one => one !== first)
        doc.card.worldbookIds = [...(first ? [first] : []), ...others]
      }
      return doc
    }, { raw: inRaw, pictures: picture ? { 'avatar.png': picture } : {} })
    return { id, name: next.name }
  }

  /** A lorebook of the chat's own as the chat reads it. @type {(chat: Chat | null, book: WorldBook) => WorldBook} */
  const asRead = (chat, book) => withChatChanges([book], chat)[0]
  /**
   * The library's ids of books by name. One a script made in this chat goes into the library: moved there when the chat
   * goes on reading it from there (`move`), or it would be read twice; else a copy. So does one in a card itself, which
   * SillyTavern has in its library too: where the library has none of that name, or (`copy`: a card's content is written
   * into another) before the library's. One of that name with the same entries is it already. `had`: the ids where they
   * go now, first among those of a name. A name nothing has: refused before anything is changed.
   * @param {Run} run
   * @param {unknown[]} names
   * @param {{ move?: boolean, copy?: boolean, own?: string, had?: string[] }} [options] - own: the name of the one in the card, left out.
   */
  async function bookIds(run, names, { move = false, copy = false, own = '', had = [] } = {}) {
    const wanted = [...new Set(names.map(textOf).filter(Boolean))].filter(name => name !== own)
    const found = await Promise.all(wanted.map(async name => {
      const made = chatBookNamed(run.chat, name)
      const rows = await booksNamed(run.chat, name)
      const kept = made ? null : rows.find(row => had.includes(row.id)) ?? null
      const inCard = made || kept || (rows.length && !copy) ? null : await bookInCard(run.chat, name, !rows.length)
      return { name, made, rows, row: kept ?? (inCard ? null : rows[0]), inCard }
    }))
    const unknown = found.filter(one => !one.made && !one.row && !one.inCard).map(one => one.name)
    if (unknown.length) throw noBook(unknown)
    /** @type {string[]} */
    const ids = []
    for (const { name, made, rows, row, inCard } of found) {
      if (!made && row) {
        ids.push(row.id)
        continue
      }
      const read = /** @type {WorldBook} */ (made ? asRead(run.chat, made) : inCard)
      let id = null
      for (const one of rows) if (!id && same(thEntries(await store.getBook(one.id)), thEntries(read))) id = one.id
      if (!id) {
        const { description, scanDepth } = read
        const book = { ...emptyBook(name), name, entries: structuredClone(read.entries), ...(description ? { description } : {}), ...(scanDepth ? { scanDepth } : {}) }
        id = book.id
        await run.op.create(`book:${id}`, book)
      }
      ids.push(id)
      if (made && move) run.turn.away.push({ book: read, to: id })
    }
    return ids
  }
  /**
   * The books of a list of ids; one id by itself is that book, null none. Anything else is no list: refused, not read as an empty one.
   * @param {unknown} ids
   */
  async function knownBooks(ids) {
    if (ids !== null && typeof ids !== 'string' && !Array.isArray(ids)) throw invalid(msg`世界书要写成编号的数组`)
    const list = [...new Set([ids ?? []].flat().map(String))]
    for (const id of list) {
      keyOf('book', id)
      await store.getBook(id)
    }
    return list
  }
  /** @param {Run} run @param {string[]} ids */
  async function setGlobal({ op }, ids) {
    await op.edit('picks', picks => ({ ...picks, globalBookIds: ids }))
    return { ids }
  }
  /** @param {Run} run @param {string} cardId @param {(had: string[]) => string[]} ids */
  async function mount({ op }, cardId, ids) {
    await op.edit(await cardKey(cardId), doc => {
      doc.card.worldbookIds = ids(doc.card.worldbookIds ?? [])
      return doc
    })
  }
  /** @param {Run} run @param {string} id - the library's, or `card-<id>`. @param {any} entries - in Tavern Helper's shape. */
  async function writeEntries({ op }, id, entries) {
    const cardId = cardOfBook(id)
    const put = (/** @type {WorldBook} */ book) => {
      const had = numbered(book)
      // Each under the uid the book has it by, which a chat's own changes to it go by too.
      const uidOf = new Map(had.map((entry, index) => /** @type {const} */ ([entry.uid, book.entries[index].uid])))
      book.entries = /** @type {WorldEntry[]} */ (entriesFromTh(entries, /** @type {any} */ (had))).map(entry => ({ ...entry, uid: uidOf.get(entry.uid) ?? entry.uid }))
      return book
    }
    if (!cardId) return { id, name: (await op.edit(keyOf('book', id), put)).name }
    const { card } = await op.edit(await cardKey(cardId), doc => {
      put(ensureBook(doc.card))
      return doc
    })
    return { id, name: card.book.name }
  }
  /**
   * Tavern Helper's { primary, additional }: one left out stays; the lorebook in the card itself always does. Of a card
   * without one the first mounted is the primary (mainBook).
   * @param {Run} run
   * @param {unknown} name
   * @param {unknown} books
   */
  async function bindCharBooks(run, name, books) {
    const row = await cardNamed(run.chat, name)
    if (!row) throw noCard(String(name))
    if (!isRecord(books)) throw invalid(msg`世界书的绑定要写成 { primary, additional }`)
    const card = await store.getCard(row.id)
    const options = { move: row.id === run.chat?.cardId, own: card.book?.name.trim() ?? '', had: card.worldbookIds ?? [] }
    const primary = textOf(books.primary)
    const others = Array.isArray(books.additional) ? books.additional.filter(name => textOf(name) !== primary) : null
    const ids = await bookIds(run, [primary, ...(others ?? [])], options)
    const given = primary && primary !== options.own ? 1 : 0
    await mount(run, row.id, had => {
      const first = given ? ids.slice(0, 1) : card.book || books.primary !== undefined ? [] : had.slice(0, 1)
      return [...new Set([...first, ...(others ? ids.slice(given) : had.slice(card.book ? 0 : 1))])]
    })
  }

  /** `text` as JSON, or undefined: Tavern Helper's importRaw… answer false to a file they cannot read. */
  const jsonOf = (/** @type {unknown} */ text) => {
    try {
      return JSON.parse(String(text ?? '').replace(/^\uFEFF/, ''))
    } catch {
      return undefined
    }
  }

  /** @type {Writes} */
  const writes = {
    'presets.create': ['presets', async (run, name, preset) => {
      const wanted = nameOf(name)
      if (await presetTaken(wanted)) throw refusal(409, msg`已经有预设叫「${wanted}」，换个名字`, 'taken')
      return makePreset(run, wanted, preset)
    }],
    'presets.update': ['presets', (run, id, preset) => writePreset(run, id, preset)],
    'presets.rename': ['presets', async (run, id, name) => {
      const wanted = nameOf(name)
      if ((await presetRows()).find(row => row.id === id)?.name !== wanted && await presetTaken(wanted)) throw refusal(409, msg`已经有预设叫「${wanted}」，换个名字`, 'taken')
      return renamePreset(run, id, wanted)
    }],
    'presets.remove': ['presets', async ({ op }, id) => {
      if (BUILTIN[id]) throw builtinPreset()
      await op.remove(keyOf('preset', id))
      return { id }
    }],
    'presets.use': ['presets', async (run, id) => {
      keyOf('preset', id)
      if (!BUILTIN[id]) await store.getPreset(id)
      return usePreset(run, id)
    }],
    createPreset: ['presets', async (run, name, preset) => {
      const wanted = nameOf(name)
      return !(await presetTaken(wanted)) && Boolean(await makePreset(run, wanted, preset))
    }],
    createOrReplacePreset: ['presets', async (run, name, preset) => {
      const wanted = nameOf(name)
      if (!(await presetTaken(wanted))) return Boolean(await makePreset(run, wanted, preset))
      await writePreset(run, (await presetToWrite(run, wanted)).id, preset ?? {})
      return false
    }],
    replacePreset: ['presets', async (run, name, preset) => {
      if (!isRecord(preset) || !Array.isArray(preset.prompts)) throw invalid('预设的格式不对：缺少 prompts')
      await writePreset(run, (await presetToWrite(run, name)).id, preset, run.shownRegex)
    }],
    deletePreset: ['presets', async (run, name) => {
      const row = name === 'in_use' ? null : await presetNamed(run.chat, name)
      if (row) await run.op.remove(`preset:${row.id}`)
      return Boolean(row)
    }],
    // In place, so the chats that use it keep it. Tavern Helper makes a copy and deletes the old one, even when the new name is taken.
    renamePreset: ['presets', async (run, name, wanted) => {
      const row = name === 'in_use' ? null : await presetNamed(run.chat, name)
      const next = nameOf(wanted)
      if (!row || (row.name !== next && await presetTaken(next))) return false
      await renamePreset(run, row.id, next)
      return true
    }],
    // This chat's only: Tavern Helper has one preset for all.
    loadPreset: ['presets', async (run, name) => {
      if (!run.chat) throw noChat()
      const id = (await presetNamed(run.chat, name))?.id ?? builtinNamed(String(name ?? '').trim())
      if (!id) return false
      await usePreset(run, id)
      return true
    }],
    importRawPreset: ['presets', async (run, name, content) => {
      const json = jsonOf(content)
      const wanted = textOf(name)
      let next
      try {
        next = importOwnPreset(json) ?? normalizePreset(json, wanted)
      } catch {
        return false
      }
      const row = await presetNamed(run.chat, wanted)
      if (!wanted || wanted === 'in_use' || builtinNamed(wanted)) return false
      const scripts = isCopyRecord(next) ? [] : presetScriptsOf(json)
      if (scripts.length) withPresetScripts(next, scripts)
      if (!row) await run.op.create(`preset:${next.id}`, { preset: { ...next, name: wanted }, scripts })
      else await run.op.edit(`preset:${row.id}`, ({ preset }) => ({ preset: { ...next, id: row.id, name: preset.name, ...(preset.scriptPermissions ? { scriptPermissions: preset.scriptPermissions } : {}) }, scripts }))
      return true
    }],

    // SillyTavern's getPresetManager().savePreset: its file saved under this name, a new preset or in place of the one that
    // has it, which keeps what the file has no words for (st-library.mjs). `select`: this chat goes over to it, as there.
    savePreset: ['presets', async (run, name, json, { select = false } = {}) => {
      const wanted = nameOf(name)
      let id
      if (await presetTaken(wanted)) {
        id = (await presetToWrite(run, wanted)).id
        await run.op.edit(`preset:${id}`, doc => applyStPreset(doc, json, wanted))
      } else {
        const made = applyStPreset(null, json, wanted)
        id = made.preset.id
        await run.op.create(`preset:${id}`, made)
      }
      if (select && run.chat) await usePreset(run, id)
      return true
    }],

    'personas.create': ['personas', (run, persona) => makePersona(run, { ...persona, name: nameOf(persona?.name) })],
    'personas.update': ['personas', (run, id, patch) => writePersona(run, id, patch)],
    'personas.remove': ['personas', async ({ op }, id) => {
      await op.remove(keyOf('persona', id))
      return { id }
    }],
    'personas.use': ['personas', async ({ chat, turn }, id) => {
      if (!(await store.getPersonas()).items.some(item => item.id === id)) throw refusal(404, msg`没有这个角色`, 'not-found')
      if (!chat) throw noChat()
      if (chat.personaId !== id) turn.personaId = id
      return { id }
    }],
    'personas.setDefault': ['personas', async ({ op }, id) => {
      if (!(await store.getPersonas()).items.some(item => item.id === id)) throw refusal(404, msg`没有这个角色`, 'not-found')
      await op.edit('picks', picks => ({ ...picks, personaDefault: id }))
      return { id }
    }],
    createPersona: ['personas', makePersonaNamed],
    createOrReplacePersona: ['personas', async (run, name, persona = {}) => {
      const found = await personaNamed(run.chat, name)
      if (!found && (await store.getPersonas()).items.some(item => item.name.toLowerCase() === String(name).toLowerCase())) throw noPersona(String(name))
      if (!found) return makePersonaNamed(run, name, persona)
      await replacePersona(run, found.id, persona ?? {})
      return false
    }],
    replacePersona: ['personas', async (run, name, persona) => {
      const found = await personaNamed(run.chat, name)
      if (!found) throw noPersona(String(name))
      await replacePersona(run, found.id, persona)
    }],
    deletePersona: ['personas', async (run, name) => {
      const found = await personaNamed(run.chat, name)
      if (!found || (await store.getPersonas()).items.length < 2) return false
      await run.op.remove(`persona:${found.id}`)
      return true
    }],

    'characters.create': ['characters', (run, character) => makeCharacter(run, nameOf(character?.name), character)],
    'characters.update': ['characters', (run, id, patch) => writeCharacter(run, id, patch, { rename: true })],
    // Its chats stay, whoever asks and whatever `delete_chats` says: nothing brings those back.
    'characters.remove': ['characters', async ({ op }, id) => {
      await op.remove(await cardKey(id))
      return { id }
    }],
    createCharacter: ['characters', async (run, name, character) => {
      const wanted = nameOf(name)
      if (wanted === 'current' || await cardNamed(run.chat, wanted)) return false
      return Boolean(await makeCharacter(run, wanted.replace(/\.png$/i, '') || wanted, character ?? {}))
    }],
    createOrReplaceCharacter: ['characters', async (run, name, character) => {
      const found = await cardNamed(run.chat, name)
      if (!found) return writes.createCharacter[1](run, name, character)
      await writeCharacter(run, found.id, character ?? {})
      return false
    }],
    replaceCharacter: ['characters', async (run, name, character) => {
      const found = await cardNamed(run.chat, name)
      if (!found) throw noCard(String(name))
      await writeCharacter(run, found.id, character)
    }],
    deleteCharacter: ['characters', async (run, name) => {
      const found = await cardNamed(run.chat, name)
      if (found) await run.op.remove(`card:${found.id}`)
      return Boolean(found)
    }],
    /** SillyTavern's writeExtensionField: one field of a card's `data.extensions`, `unset` for taking it away. */
    writeExtensionField: ['characters', async (run, name, key, value, unset) => {
      const found = await cardNamed(run.chat, name)
      if (!found) throw noCard(String(name))
      const field = textOf(key)
      if (!field) throw invalid(msg`名字不能空着`)
      // The name of its lorebook is what mounts one here.
      if (field === 'world') return void (await writeCharacter(run, found.id, { worldbook: unset ? '' : value }))
      if (field === 'regex_scripts' && !unset && !Array.isArray(value)) throw invalid(msg`角色卡的格式不对`)
      await run.op.edit(await cardKey(found.id), doc => writeCardExtension(doc, field, value, unset === true), { raw: field !== 'regex_scripts' })
    }],
    /** (name, the file in base64): the card of that name becomes this version of it; with none, a new card, found by that name from then on. */
    importRawCharacter: ['characters', async (run, name, data) => {
      const wanted = textOf(name).replace(/\.(?:png|json)$/i, '')
      const { card, avatar, raw: read = null, game = null, sim = null, coverArt = null } = readCard({ filename: `${wanted || 'card'}.json`, data: String(data ?? '').replace(/^data:[^,]*,/, '') })
      // This app's own export says nothing of SillyTavern's JSON: it is in its picture.
      const raw = read ?? rawOfPicture(avatar)
      const old = await cardNamed(run.chat, wanted || card.name)
      // The rules a card has already stay: those are the player's settings.
      const files = ruleFiles({ game, sim })
      if (old) for (const name of Object.keys(files)) if (await run.op.picture(`card:${old.id}`, name)) delete files[name]
      const pictures = { ...files, ...(avatar ? { 'avatar.png': avatar } : {}), ...(coverArt ? { 'cover.jpg': coverArt } : {}) }
      delete card.fileSha256
      if (coverArt) card.coverArt = Date.now()
      const doc = target => ({ card: target, ...(raw ? { raw } : {}) })
      if (old) await run.op.edit(`card:${old.id}`, was => {
        const next = asNextVersion(structuredClone(card), was.card, { avatar: Boolean(avatar), coverArt: Boolean(coverArt) })
        bindRoster(next)
        return { ...was, ...doc(next) }
      }, { raw: Boolean(raw), pictures })
      else {
        bindRoster(card)
        if (wanted && wanted !== card.name) card.fileName = wanted
        await run.op.create(`card:${card.id}`, doc(card), { pictures })
      }
      return { file_name: old?.id ?? card.id }
    }],

    'books.create': ['books', async ({ op }, name, entries = []) => {
      const book = emptyBook(nameOf(name))
      if ((await booksNamed(null, book.name)).length) throw refusal(409, msg`已经有一本叫「${book.name}」的世界书了，换个名字`, 'taken')
      book.entries = /** @type {WorldEntry[]} */ (entriesFromTh(entries ?? []))
      await op.create(`book:${book.id}`, book)
      return { id: book.id, name: book.name }
    }],
    'books.replace': ['books', writeEntries],
    'books.remove': ['books', async ({ op }, id) => {
      if (cardOfBook(id)) throw invalid(msg`卡里自带的世界书跟着卡走，不能单独删`)
      await op.remove(keyOf('book', id))
      return { id }
    }],
    'books.setGlobal': ['books', async (run, ids) => setGlobal(run, await knownBooks(ids))],
    'books.setCard': ['books', async (run, cardId, ids) => {
      const list = await knownBooks(ids)
      await mount(run, cardId, () => list)
      return { cardId, ids: list }
    }],
    // One a script made in this chat before one of the library's; the one in the card itself stays with the card.
    deleteWorldbook: ['books', async (run, name) => {
      const made = chatBookNamed(run.chat, name)
      if (made) {
        run.turn.away.push({ book: asRead(run.chat, made) })
        run.turn.unbind = made.name
        return true
      }
      const [row] = await booksNamed(run.chat, name)
      if (row) await run.op.remove(`book:${row.id}`)
      return Boolean(row)
    }],
    rebindGlobalWorldbooks: ['books', async (run, names) => {
      if (!Array.isArray(names)) throw invalid(msg`世界书的名字要是列表`)
      await setGlobal(run, await bookIds(run, names, { move: Boolean(run.chat), had: (await store.getSettings()).globalBookIds }))
    }],
    rebindCharWorldbooks: ['books', bindCharBooks],
    importRawWorldbook: ['books', async (run, name, content) => {
      const json = jsonOf(content)
      const wanted = emptyBook(textOf(name)).name
      let book
      try {
        book = normalizeBook({ name: wanted, entries: json?.entries }, wanted, { standalone: true })
      } catch {
        return false
      }
      if (!textOf(name)) return false
      const [row] = await booksNamed(run.chat, wanted)
      if (row) await run.op.edit(`book:${row.id}`, old => ({ ...old, entries: book.entries, extras: true }))
      else await run.op.create(`book:${book.id}`, book)
      return true
    }],
    // SillyTavern's saveWorldInfo: its file in place of the entries of the book of that name (worldNamed), or a new one.
    saveWorldInfo: ['books', async (run, name, json) => {
      const wanted = nameOf(name)
      const { made, own, row } = await worldNamed(run.chat, wanted)
      const put = (/** @type {WorldBook} */ book, /** @type {{ extras?: boolean }} */ more = { extras: true }) => {
        const entries = worldEntries(book, json)
        return same(entries, book.entries) ? book : Object.assign(book, { entries }, more)
      }
      if (made) run.turn.entries = { book: made, entries: put(structuredClone(asRead(run.chat, made))).entries }
      else if (own) await run.op.edit(await cardKey(own), doc => {
        put(doc.card.book, {})
        return doc
      })
      else if (row) await run.op.edit(`book:${row.id}`, book => put(book))
      else {
        const book = put(emptyBook(wanted))
        await run.op.create(`book:${book.id}`, book)
      }
      return true
    }],
  }

  // ─── One call ────────────────────────────────────────────────────────

  /** `op` (changes.mjs) noting what came out different (`touched`); a card's own fields no chat reads are not. @param {Op} op @param {Set<string>} touched @returns {Op} */
  function noting(op, touched) {
    const seen = (/** @type {any} */ { raw: _raw, ...doc }) => (doc.card ? JSON.stringify(doc.card, (key, value) => (BESIDE_PROMPT.includes(key) ? undefined : value)) : JSON.stringify(doc))
    return {
      ...op,
      async edit(key, fn, options = {}) {
        const was = await op.read(key, { raw: options.raw === true })
        const next = await op.edit(key, fn, options)
        if (!was || seen(was) !== seen(next)) touched.add(key)
        return next
      },
      create(key, ...rest) {
        touched.add(key)
        return op.create(key, ...rest)
      },
      remove(key) {
        touched.add(key)
        return op.remove(key)
      },
    }
  }

  const prefixOf = (/** @type {Chat} */ chat) => JSON.stringify([chat.systemPrompt, chat.presetLead ?? null])

  /** What `perform` throws, nothing written, when the reply under way ended meanwhile and the chat has to change: once more, `held`. */
  const FREE = Symbol('free')
  /**
   * `held`: nobody else changes the chat meanwhile (no reply was being written to it).
   * @param {{ by: Writer, what: string, args: any[], chatId: string, held: boolean, work: Writes[string][1], shownRegex: any[] }} asked
   */
  async function perform({ by, what, args, chatId, held, work, shownRegex }) {
    /** @type {Chat | null} */
    const chat = chatId ? await store.getChat(chatId).catch((/** @type {any} */ error) => {
      if (error.status !== 404) throw error
      return null
    }) : null
    const prefix = chat && prefixOf(chat)
    /** @type {Set<string>} */
    const touched = new Set()
    /** @type {Turn} */
    const turn = { away: [] }
    const personas = chat && await store.getPersonas()
    const moves = () => turn.presetId !== undefined || turn.personaId !== undefined || turn.away.length > 0 || turn.entries !== undefined
    const { value, changeId, change } = await changes.run({ by, what, chatId: chat ? chatId : '' }, async op => {
      const answer = await work({ op: noting(op, touched), chat, turn, shownRegex }, ...args)
      if (!chat) return answer
      if (moves() && chat.noticeEdited) throw refusal(409, msg`旧版改动过提示页，原对话只读。请先保留原文件再恢复。`, 'failed')
      // The one time a reply under way stands in the way: when it is this chat that has to change.
      if (moves() || await concerns(chat, op)) {
        if (isRunning(chatId)) throw refusal(409, msg`正在生成，先停止`, 'busy')
        if (!held) throw FREE
      }
      return answer
    })
    /** Whether what the chat's prefix is built from comes out different, as planned. @param {Chat} chat @param {Op} op */
    async function concerns(chat, op) {
      const card = (await op.read(`card:${chat.cardId}`))?.card
      if (touched.has(`card:${chat.cardId}`)) return true
      return goesBy(chat, [...touched], { card, globalBookIds: (await op.read('picks')).globalBookIds })
    }
    let open = null
    let rebuilt = false
    if (chat && held && (touched.size || moves())) {
      const also = moves() ? (/** @type {Chat} */ target) => goOver(target, turn) : null
      // On disk before the chat is: with the app closed in between, taking it back finds a chat still as it was.
      const noted = (/** @type {any} */ followed) => noteFollowed(followed, { by, changeId, chatId }).catch(failed)
      const after = await followChange(chatId, [...touched], { also, personas, noted }).catch(error => {
        // The change itself is made and recorded. One that was to change the chat alone has failed.
        if (!changeId) throw error
        failed(error)
      })
      if (after?.chat) {
        open = chatView(after.chat)
        rebuilt = prefixOf(after.chat) !== prefix
      }
    }
    return { value: value ?? null, changeId, ...(change ? { change } : {}), ...(open ? { chat: open, rebuilt } : {}) }
  }

  /**
   * What of the chat went over to something else, kept with the change, to go back with it. A switch alone is no change:
   * one to a preset or a persona this same one made is kept with its making, or taking that back would leave the chat
   * without the one it had.
   * @param {any} followed
   * @param {{ by: Writer, changeId: string | null, chatId: string }} at
   */
  async function noteFollowed(followed, { by, changeId, chatId }) {
    if (changeId) return changes.note(changeId, { [chatId]: followed })
    const { presetId, personaId, user } = followed
    for (const [type, part] of /** @type {[string, Record<string, any>][]} */ ([['preset', { presetId }], ['persona', { personaId, user }]])) {
      const kept = Object.fromEntries(Object.entries(part).filter(([, pair]) => pair))
      const made = kept[`${type}Id`] && await changes.madeBy(by, `${type}:${kept[`${type}Id`][1]}`)
      if (made) await changes.note(made, { [chatId]: kept })
    }
  }

  /** What the write asks of the chat itself, before its prefix is built again. → { moved: the library's id of each lorebook of its own that went there, still: the prefix holds none of it }. @param {Chat} chat @param {Turn} turn */
  async function goOver(chat, { presetId, personaId, away, unbind, entries }) {
    if (presetId !== undefined) chat.presetId = presetId
    if (personaId !== undefined) {
      chat.personaId = personaId
      chat.names = { ...chat.names, user: (await store.getPersonas()).items.find(item => item.id === personaId)?.name ?? chat.names.user }
    }
    for (const { book } of away) {
      chat.chatBooks = chatBooks(chat).filter(one => one.id !== book.id)
      if (chat.bookOverlay) delete chat.bookOverlay[book.id]
    }
    if (unbind && chat.boundBook === unbind) delete chat.boundBook
    // Such a book is empty as kept: what it has is the chat's changes to it (frames.mjs).
    const was = entries && prefixEntries(asRead(chat, entries.book).entries)
    if (entries) chat.bookOverlay = { ...chat.bookOverlay, [entries.book.id]: Object.fromEntries(entries.entries.map(entry => [entry.uid, entry])) }
    // As replaceWorldbook has it (frames.mjs writeChatBook): built again only for an entry the prefix holds. `entries` comes alone.
    const still = Boolean(entries) && was === prefixEntries(asRead(chat, /** @type {NonNullable<Turn['entries']>} */ (entries).book).entries)
    return { moved: Object.fromEntries(away.map(({ book, to }) => [book.id, to])), still }
  }

  const chatIdOf = (/** @type {unknown} */ value) => (typeof value === 'string' && /^[\w-]{1,64}$/.test(value) ? value : '')
  /** Every refusal a frame gets has a code (plans/86 约定 1). */
  const coded = (/** @type {any} */ error) => {
    if (!error.apiCode && error.status) error.apiCode = error.status === 404 ? 'not-found' : error.status === 400 ? 'invalid' : 'failed'
    throw error
  }

  return {
    /**
     * One write. `owner`: whose frame asks, as the page keeps it (never what the frame says); `what`: its name in
     * `writes`; `args`: the call's arguments in their order; `chatId`: the open chat, which 'current' and 'in_use' are of.
     * → { value, changeId, change?, chat?, rebuilt? }: the function's answer; the record (null: nothing came out
     * different), as changes.list shows it; the chat as it is now, where it changed, and whether its fixed prefix did.
     * @param {{ owner: any, what: string, args?: unknown, chatId?: unknown }} call
     * @param {{ shownRegex?: any[] }} [options]
     */
    async write({ owner, what, args, chatId }, { shownRegex = [] } = {}) {
      const list = Array.isArray(args) ? args : []
      const id = chatIdOf(chatId)
      try {
        if (what === 'importRawChat') {
          const by = await writer(owner, 'characters')
          return await rawChat(by, id, list)
        }
        const [need, work] = Object.hasOwn(writes, what) ? writes[what] : []
        if (!work) throw invalid(msg`不认识的操作：${String(what).slice(0, 80)}`)
        const by = await writer(owner, /** @type {string} */ (need))
        const go = (/** @type {boolean} */ held) => perform({ by, what, args: list, chatId: id, held, work, shownRegex })
        if (!id) return await go(false)
        for (;;) {
          if (!isRunning(id)) return await store.withChat(id, () => go(true))
          try {
            return await go(false)
          } catch (error) {
            if (error !== FREE) throw error
          }
        }
      } catch (error) {
        return coded(error)
      }
    },
    /** One read: as `write`, → { value }. @param {{ owner: any, what: string, args?: unknown, chatId?: unknown }} call */
    async read({ owner, what, args, chatId }) {
      const list = Array.isArray(args) ? args : []
      try {
        const [need, work] = Object.hasOwn(reads, what) ? reads[what] : []
        if (!work) throw invalid(msg`不认识的操作：${String(what).slice(0, 80)}`)
        const id = chatIdOf(chatId)
        const chat = id ? await store.getChat(id).catch(() => null) : null
        await writer(owner, typeof need === 'function' ? await need(chat, ...list) : /** @type {Need} */ (need))
        return { value: await work(chat, ...list) }
      } catch (error) {
        return coded(error)
      }
    },
  }

  /** importRawChat(name, a SillyTavern chat file as text): a new chat of the open chat's card. Chats are not recorded. @param {Writer} by @param {string} chatId @param {any[]} args */
  async function rawChat(by, chatId, [name, content]) {
    const chat = chatId ? await store.getChat(chatId).catch(() => null) : null
    if (!chat) throw noChat()
    const made = await importChat(chat.cardId, { text: String(content ?? ''), filename: `${textOf(name).replace(/\.jsonl$/i, '')}.jsonl` })
    return { value: { res: true, fileNames: [`${made.title}.jsonl`], chatId: made.id }, changeId: null }
  }
}

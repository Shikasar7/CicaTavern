// @ts-check
import { createHash } from 'node:crypto'
import { archiveBoards, boardFields, projectRecord, readBoards, storyText, turnWritesOf } from './gameplay-record.mjs'
// A chat is a tree of turns. Each assistant node remembers the Agent SDK
// session + message uuid it ended on, so any node can be continued (resume) or
// branched from (fork at that uuid) without replaying anything.
import { greetingsOf } from './cards.mjs'
import { guideView } from './guide-text.mjs'
import { picturesOn } from './chat-pictures.mjs'
import { chatPlot, plotView } from './plot.mjs'
import { cleanPlot, fitProgress, progressOn, sceneOf, SPOILERS, cleanPace, TIGHTNESS } from '../web/shared/plot.js'
import { buildChatPrompt, chatTemplates, fixedWorldBooks, replaceMacros, templateText } from './prompt.mjs'
import { openingInit, greetingState } from './initial-vars.mjs'
import { constantEntries, entryText, entryTitle, initialState, isInitvar, lateEntries, worldFile } from './worldbook.mjs'
import { sentActs, waitingActs } from './injections.mjs'
import { applyStateUpdates, applyWrites, displayText } from './state.mjs'
import { diffWrites, hasEjs, renderTemplate } from './template.mjs'
import { GLOBAL_VARS_REV, httpError, newId } from './store.mjs'
import { MIN_TURNS, RECENT_TURNS, STORY_FORMAT, storyPath, storyTurns, swapArchive, turnsSinceCompaction, withoutHidden } from './recap.mjs'
import { msg } from './i18n.mjs'
import { MACRO_POLICY, macroPolicyOf, perTurn, withMacroContext } from './macros.mjs'
import { estimateTokens } from './context.mjs'
import { BASIC_ID, VN_ID, asksChoices, basicPreset, builtinCopy, isCopyRecord, vnPreset } from './basic.mjs'
import { readSillyTavernChat, writeSillyTavernChat } from './st-chat.mjs'
import { markSpeakers } from '../web/shared/vn.js'
import { hasAnyVariableMacros, hasVariableMacros, objectVariables, replaceVariableMacros, writeVariableMacros } from '../web/shared/vars.js'
import { gateOf } from '../web/shared/game/marks.js'
import { chatScriptList, regexChanges, regexTarget, thRegex, withRegexChanges, writerOf } from '../web/shared/regex.js'
import { applyScripts } from './regex-guard.mjs'
import { cardPick, cleanAvatar, DEFAULT_ITEM, defaultOf, itemOf, pickFor } from '../web/shared/personas.js'
import { chatBooks, withChatChanges } from './frames.mjs'
import { startWear } from './wear.mjs'
import { cardScriptsFor } from './card-scripts.mjs'
import { canUndoMemory, retainEditedBook } from './memory-snapshot.mjs'
import { revision, storyRevision, writeMemory, historyOf } from './memory-write.mjs'
import { cleanEntry, condensePlan, MAX_ENTRIES, memoryOf, snapshotOf } from './memory.mjs'

/** @import { Card, Persona, PickList, Preset, RegexScript, Style } from '../types/card.d.ts' */
/** @import { PlotProgress } from '../types/plot.d.ts' */
/** @import { Chat, ChatNames, ChatPlot, CompactionRecord, GameSheet, MemoryEntry, MemorySnapshot, OpeningWrite, ReplyApi, ReplyNode, RootNode, SimBoard, StateTree, StoryNode, UserNode, VariableWrite } from '../types/chat.d.ts' */
/** @import { Settings } from '../types/settings.d.ts' */
/** @import { WorldBook, WorldEntry } from '../types/worldbook.d.ts' */
/** Every floor's children, by its id (childIndex). @typedef {Map<string | null, StoryNode[]>} ChildIndex */
/** What a text's templates and macros are run with (prompt.mjs chatTemplates). @typedef {{ names: ChatNames, card: Card, preset: Preset | null, books: WorldBook[], scripts: RegexScript[], local: Record<string, any>, global: Record<string, any>, macroPolicy?: number }} OpenContext */
/** An opening as it came out (openWith): `local` and `global` the writes to the chat's and the app's variables. @typedef {{ text: string, state: StateTree, local: VariableWrite[], global: VariableWrite[], errors: string[], macroWrites: OpeningWrite[] }} Opened */
/** What a new chat's root is made of (startChat). @typedef {{ text: string, state: StateTree, compaction?: CompactionRecord, title?: string, local?: VariableWrite[], global?: VariableWrite[], errors?: string[], wear?: RootNode['wear'] | null, game?: GameSheet | null, sim?: SimBoard | null, plot?: PlotProgress }} RootMade */

// The card's own lorebook in the library too, as it is in SillyTavern (made global, or mounted beside it: library-writes.mjs
// bookIds): read once.
const readOnce = (/** @type {WorldBook[]} */ books, /** @type {WorldBook | null | undefined} */ own) => (own ? books.filter((book, i) => !i || book.name.trim() !== own.name.trim() || JSON.stringify(book.entries) !== JSON.stringify(own.entries)) : books)

/**
 * A chat's books: the card's own, the imported ones it has mounted, then the
 * global ones (全局世界书) it has not, each once; with a chat, then the ones its card made there.
 * @param {any} store
 * @param {Card} card
 * @param {Settings | null} [settings] - when the caller has them already.
 * @param {Chat | null} [chat] - a chat whose card wrote to its books (frames.mjs): what that chat reads.
 * @returns {Promise<WorldBook[]>}
 */
export async function booksForCard(store, card, settings = null, chat = null) {
  if (card.direct) return []
  /** @type {WorldBook[]} */
  const books = card.book ? [{ ...card.book, id: `card-${card.id}` }] : []
  const { globalBookIds = [] } = settings ?? await store.getSettings()
  for (const id of new Set([...(card.worldbookIds ?? []), ...globalBookIds])) {
    try {
      books.push(await store.getBook(id))
    } catch {
      // A deleted worldbook is simply skipped.
    }
  }
  if (!chat) return books
  const used = withChatChanges([...readOnce(books, card.book), ...chatBooks(chat)], chat)
  // 宏统一 (plans/58 第 1.3 节): on the new rules an entry whose text changes each turn (its time, the last messages,
  // directly or by a field of the card it names) is worked out each turn, where it stands (worldbook.mjs isDynamic).
  if (macroPolicyOf(chat) < MACRO_POLICY) return used
  // {{persona}} names the player's own description, which may hold a {{time}} of its own.
  const { persona } = await chatPicks(store, chat, card).catch(() => ({ persona: null }))
  return markPerTurn(used, chat, card, persona ? playerOf(card, persona, chat.names?.user) : null)
}

/** `books` with the entries a chat on the new macro rules works out each turn marked so (as they are for the old: unmarked). @param {WorldBook[]} books @param {{ macroPolicy?: number }} chat @param {Card} card @param {any} [persona] @returns {WorldBook[]} */
export function markPerTurn(books, chat, card, persona = null) {
  if (macroPolicyOf(chat) < MACRO_POLICY) return books
  const each = (/** @type {WorldEntry} */ entry) => perTurn(entry.content, /** @type {any} */ (card), persona)
  return books.map(book => (book.entries.some(each) ? { ...book, entries: book.entries.map(entry => (each(entry) ? { ...entry, perTurn: true } : entry)) } : book))
}

/**
 * What mounting or taking off books means for a chat's frozen prefix: the
 * books mounted or taken off since its prefix was built that hold constant
 * entries ({ id, name, entries }). null when the prefix would come out the
 * same (keyword entries follow the mounts on the next turn by themselves),
 * or for a chat from before chats recorded their books.
 * @param {any} store @param {Chat} chat @param {Card} card
 */
export async function mountChange(store, chat, card) {
  if (!Array.isArray(chat.bookIds)) return null
  const books = await booksForCard(store, card)
  const now = new Set(books.map(book => book.id))
  const before = new Set(chat.bookIds)
  const frozen = (/** @type {WorldBook} */ book) => constantEntries([book]).length + lateEntries([book], { atDepth: chat.loreAtDepth === true }).length
  const added = readOnce(books, card.book).filter(book => !before.has(book.id) && frozen(book) > 0).map(book => ({ id: book.id, name: book.name, entries: frozen(book) }))
  /** @type {{ id: string, name: string, entries: number }[]} */
  const removed = []
  for (const id of before) {
    if (now.has(id) || id.startsWith('card-')) continue
    const book = await store.getBook(id).catch(() => null)
    if (book && frozen(book) > 0) removed.push({ id, name: book.name, entries: frozen(book) })
  }
  return added.length || removed.length ? { added, removed } : null
}

/** What a chat's prefix holds of its books: each entry that goes in there → what it says and where (loreBehind). @param {WorldBook[]} books @returns {Record<string, string>} */
export function loreStamp(books) {
  const entries = books.flatMap(book => [...constantEntries([book]), ...lateEntries([book])].map(entry => [`${book.id}/${entry.uid}`, createHash('sha1').update(JSON.stringify([entry.content, entry.position, entry.order])).digest('hex').slice(0, 12)]))
  return Object.fromEntries(entries)
}

/**
 * The constant entries that are otherwise in a chat's books now than in its prefix, which stays as it was built until the
 * player applies it: { added, changed, gone } (titles), or null when none are. Told by what was in the books, not by
 * building the prefix again: that also comes out otherwise with a newer app, or a random macro. A chat from before
 * loreStamp says only which books were mounted or taken off (mountChange).
 * @param {any} store @param {Chat} chat
 */
export async function loreBehind(store, chat) {
  const card = await store.getCard(chat.cardId).catch(() => null)
  if (!card || !Array.isArray(chat.bookIds)) return null
  const books = await booksForCard(store, card, await store.getSettings(), chat)
  const titled = (/** @type {WorldBook} */ book) => [...constantEntries([book]), ...lateEntries([book])].map(entry => ({ key: `${book.id}/${entry.uid}`, title: entryTitle(entry) }))
  /** @type {{ added: string[], changed: string[], gone: string[] }} */
  const out = { added: [], changed: [], gone: [] }
  if (!chat.loreStamp) {
    const before = new Set(chat.bookIds)
    const now = new Set(books.map(book => book.id))
    for (const book of readOnce(books, card.book)) if (!before.has(book.id)) out.added.push(...titled(book).map(({ title }) => title))
    for (const id of before) if (!now.has(id) && !id.startsWith('card-')) out.gone.push(...titled(await store.getBook(id).catch(() => ({ id, entries: [] }))).map(({ title }) => title))
  } else {
    const now = loreStamp(books)
    for (const { key, title } of books.flatMap(titled)) {
      if (!(key in chat.loreStamp)) out.added.push(title)
      else if (chat.loreStamp[key] !== now[key]) out.changed.push(title)
    }
    for (const key of Object.keys(chat.loreStamp)) {
      if (key in now) continue
      // By its name where it still is one: turned off, taken off this card, moved to its depth.
      const [bookId, uid] = [key.slice(0, key.lastIndexOf('/')), key.slice(key.lastIndexOf('/') + 1)]
      const book = books.find(one => one.id === bookId) ?? await store.getBook(bookId).catch(() => null)
      const entry = book?.entries.find((/** @type {WorldEntry} */ one) => String(one.uid) === uid)
      out.gone.push(entry ? entryTitle(entry) : '')
    }
  }
  return out.added.length || out.changed.length || out.gone.length ? out : null
}

/**
 * The preset a chat uses. '' (the setting's default) and BASIC_ID are the
 * built-in preset; null when the chat predates it (plain built-in rules) or
 * its preset was deleted.
 * @param {any} store @param {string | null | undefined} presetId
 * @returns {Promise<any>} a Preset
 */
export async function presetFor(store, presetId) {
  if (presetId === '' || presetId === BASIC_ID) return basicPreset(await store.getSettings())
  if (presetId === VN_ID) return vnPreset(await store.getSettings())
  if (!presetId) return null
  const kept = await store.getPreset(presetId).catch(() => null)
  // 预设快照 of a built-in preset: told as that preset is, with the options and edits it was taken with.
  return isCopyRecord(kept) ? builtinCopy(kept) : kept
}

/**
 * Regex scripts that apply to a chat: the global ones, then the preset's, then the card's, as in SillyTavern,
 * then the 正则集 (regex.mjs) attached to the card.
 * @param {Card | null | undefined} card
 * @param {{ regexScripts?: RegexScript[] } | null | undefined} preset
 * @param {RegexScript[]} [global]
 * @param {any[]} [sets]
 * @param {Chat['regexChanges'] | null} [changes] - the chat's own changes to them (a card's script, web/shared/regex.js withRegexChanges), or null.
 * @returns {RegexScript[]}
 */
export function scriptsOf(card, preset, global = [], sets = [], changes = null) {
  return chatScriptList(/** @type {any} */ ({ global, preset: preset?.regexScripts ?? [], card: Array.isArray(card?.regexScripts) ? card.regexScripts : [], cardId: card?.id ?? '', sets, changes }))
}

/**
 * A plugin wrote to this chat (专门复核 W1): `by` (plugin:<id>, shared/regex.js writerOf) kept on the message it wrote or
 * changed (`nodeId`), or on the chat for its variables. The page holds what a plugin from the workshop wrote as untrusted
 * until the player trusts it. Nothing for anyone else.
 * @param {Chat} chat @param {unknown} by @param {string | null} [nodeId]
 */
export function notePluginWrite(chat, by, nodeId = null) {
  // Several at once: a command from the input box carries everyone who wrote into it (第十三次复核 R2).
  if (Array.isArray(by)) {
    for (const one of by.slice(0, 10)) notePluginWrite(chat, one, nodeId)
    return
  }
  const who = writerOf(by)
  if (!who) return
  if (nodeId) {
    const node = chat.nodes?.[nodeId]
    if (node) node.pluginEdits = [...new Set([...(node.pluginEdits ?? []), who])].slice(-10)
  } else chat.pluginVars = [...new Set([...(chat.pluginVars ?? []), who])].slice(-20)
}

// The plugins from the workshop: Map(plugin id → the SHA-256 of its file), from the app (http.mjs). Empty until it says.
/** @type {() => Promise<Map<string, string>>} */
let workshopPlugins = async () => new Map()
/** The app tells which plugins came from the workshop (第九次复核 X3). @param {() => Promise<Map<string, string>>} provider */
export function useWorkshopPlugins(provider) {
  workshopPlugins = provider
}
/** Map(plugin id → its file's SHA-256) of the plugins from the workshop, now. */
export const workshopPluginPrints = () => workshopPlugins().catch(() => new Map())

/**
 * `by` (plugin:<id>) when it names a plugin from the workshop, else null: only theirs are held (a plugin from a file is
 * the player's, 第九次复核 X3). Its file's print is kept in the settings (`pluginWriters`), so what it wrote can still be
 * trusted once it is uninstalled; `globals`: it wrote the app's global variables, which every chat may show (X2).
 * @param {any} store @param {unknown} by @param {{ globals?: boolean, prints?: Map<string, string> | null }} [options]
 * @returns {Promise<any>} the writer, a list of them for a list, or null
 */
export async function workshopWriter(store, by, { globals = false, prints = null } = {}) {
  // A list: each of the workshop's kept, the rest left out (null when none is).
  if (Array.isArray(by)) {
    /** @type {string[]} */
    const out = []
    for (const one of by.slice(0, 20)) {
      const who = await workshopWriter(store, one, { globals, prints })
      if (who && !out.includes(who)) out.push(who)
    }
    return out.length ? out : null
  }
  const who = writerOf(by)
  if (!who) return null
  const print = (prints ?? (await workshopPluginPrints())).get(who.slice('plugin:'.length))
  if (!print) return null
  let changed = false
  const saved = await store.updateSettings((/** @type {Settings} */ current) => {
    const was = current.pluginWriters?.[who]
    if (was?.print === print && (!globals || was.globals)) return {}
    changed = true
    // The newest last: the store keeps the latest 200 when there are more (第十次复核 Y2).
    const rest = { ...(current.pluginWriters ?? {}) }
    delete rest[who]
    return { pluginWriters: { ...rest, [who]: { print, globals: Boolean(was?.globals || globals) } } }
  }).catch(() => null)
  if (changed && saved) pluginWritersChanged(saved.pluginWriters ?? {})
  return who
}

// The app hears when that record changes (http.mjs): every chat it sends after carries it, and open pages read it again
// (第十次复核 Y1).
/** @type {(writers: Record<string, any>) => void} */
let pluginWritersChanged = () => {}
/** @param {(writers: Record<string, any>) => void} listener */
export function onPluginWriters(listener) {
  pluginWritersChanged = listener
}

// What the workshop's regex does (a Set of shared/regex.js contentOf strings), from the app (http.mjs useWorkshopRegex):
// its 正则集 and presets, and the copies marked as its. Empty until the app says.
/** @type {() => Promise<Set<string> | null>} */
let workshopRegex = async () => null
/** The app tells where the workshop's regex is (专门复核 W4). @param {() => Promise<Set<string> | null>} provider */
export function useWorkshopRegex(provider) {
  workshopRegex = provider
}

/**
 * Tavern Helper's regex functions for `chat` (a card's script, on the server or in a frame): the lists it names as they
 * are saved, the chat's own changes over them (web/shared/regex.js), and text run through them. Loaded once, then plain
 * calls. `type`: 'global', 'preset' or 'character' (the card's own and its attached sets; a script's new ones go here).
 * @param {any} store @param {Chat} chat
 */
export async function chatRegexes(store, chat) {
  const [card, preset, global, sets, workshop] = await Promise.all([store.getCard(chat.cardId).catch(() => null), presetFor(store, chat.presetId), store.getRegex(), store.getRegexSets(), workshopRegex().catch(() => null)])
  const base = (/** @type {string} */ type) => (type === 'global' ? global : type === 'preset' ? preset?.regexScripts ?? [] : chatScriptList({ card: Array.isArray(card?.regexScripts) ? card.regexScripts : [], cardId: card?.id ?? '', sets }))
  const typeOf = (/** @type {any} */ option) => (['global', 'preset'].includes(option?.type) ? option.type : 'character')
  return {
    /** @param {any} option */
    get(option) {
      const type = typeOf(option)
      const changes = type === 'character' ? chat.regexChanges : chat.regexChanges && { changed: chat.regexChanges.changed }
      return withRegexChanges(base(type), changes).map(thRegex)
    },
    /**
     * → whether the chat's changes are other than before. `by`: a plugin's `plugin:<id>` when one asks (专门复核 W1).
     * What the workshop's regex does is never taken in as the chat's own (W4).
     * @param {unknown} list @param {any} option @param {{ by?: string | null }} [who]
     */
    replace(list, option, { by = null } = {}) {
      const before = JSON.stringify(chat.regexChanges ?? null)
      const type = typeOf(option)
      const next = regexChanges(base(type), list, /** @type {any} */ (chat.regexChanges), /** @type {any} */ ({ own: type === 'character', by, workshop }))
      if (next) chat.regexChanges = next
      else delete chat.regexChanges
      return JSON.stringify(chat.regexChanges ?? null) !== before
    },
    /** @param {unknown} text @param {string} source @param {string} destination @param {number} [depth] */
    format(text, source, destination, depth) {
      const scripts = scriptsOf(card, preset, global, sets, chat.regexChanges)
      return applyScripts(String(text ?? ''), scripts, { ...regexTarget(source, destination), depth: Number.isInteger(depth) ? depth : undefined, macros: (/** @type {string} */ value) => replaceMacros(value, chat.names ?? {}) })
    },
  }
}

/** scriptsOf() for a chat's card and preset as they are now. @param {any} store @param {Chat} chat */
export async function chatScripts(store, chat) {
  const [card, preset, global, sets] = await Promise.all([store.getCard(chat.cardId).catch(() => null), presetFor(store, chat.presetId), store.getRegex(), store.getRegexSets()])
  return scriptsOf(card, preset, global, sets, chat.regexChanges)
}

/**
 * The player in a chat on `card`: `name` (the chat's, or for a new chat the
 * card's own name for the player, else the persona's) and the persona's
 * description. A card with a name of its own says who that person is itself,
 * so a persona's description, written for someone else, is left out while the
 * player goes by the card's name (unless the persona has that name too).
 * @param {Card} card @param {Persona} persona @param {string} [name]
 * @returns {Persona}
 */
export function playerOf(card, persona, name = card.userName || persona.name || '你') {
  const cardsOwn = Boolean(card.userName) && name === card.userName && persona.name !== card.userName
  return { ...persona, name, description: cardsOwn ? '' : persona.description }
}

/**
 * What a new chat on `card` uses from 你的角色 and 文风 (web/shared/personas.js):
 * the card's pick, else the default; and the player's name there: a persona
 * the card picked brings its own, else the card's name for the player, else
 * the default persona's.
 * @param {Card} card @param {PickList<Persona>} personas @param {PickList<Style>} styles
 * @returns {{ persona: Persona, style: Style, name: string }}
 */
export function newChatPicks(card, personas, styles) {
  const picked = cardPick(personas, card.id)
  const persona = picked ?? defaultOf(personas)
  return { persona, style: pickFor(styles, card.id), name: (picked ? persona.name : card.userName || persona.name) || '你' }
}

/**
 * The persona and the style a chat uses: the ones it started with or was
 * switched to (a chat from before the lists: their first item, the one
 * setting there was), else (deleted since) what a new chat on its card
 * would use. `name` is the player's name then, null while the chat's persona
 * is there.
 * @param {any} store @param {Chat} chat @param {Card} card
 * @returns {Promise<{ persona: Persona, style: Style, name: string | null }>}
 */
export async function chatPicks(store, chat, card) {
  const [personas, styles] = await Promise.all([store.getPersonas(), store.getStyles()])
  const own = itemOf(personas, chat.personaId ?? DEFAULT_ITEM)
  const fresh = newChatPicks(card, personas, styles)
  return { persona: own ?? fresh.persona, style: itemOf(styles, chat.styleId ?? DEFAULT_ITEM) ?? fresh.style, name: own ? null : fresh.name }
}

/**
 * Another persona or style for a chat: `personaId` / `styleId` an item's id,
 * or '' for what a new chat on its card would use now; left out, it stays. A
 * persona brings its name as the player's from here on. The prefix is built
 * again, so the next turn writes the cache once more.
 * @param {any} store @param {Chat} chat @param {{ personaId?: unknown, styleId?: unknown }} [picks]
 */
export async function switchPicks(store, chat, { personaId, styleId } = {}) {
  const card = await store.getCard(chat.cardId)
  const [personas, styles] = await Promise.all([store.getPersonas(), store.getStyles()])
  const fresh = newChatPicks(card, personas, styles)
  if (typeof personaId === 'string') {
    const persona = personaId ? itemOf(personas, personaId) : fresh.persona
    if (!persona) throw httpError(404, msg`没有这个角色`)
    chat.personaId = persona.id
    chat.names = { ...chat.names, user: personaId ? persona.name : fresh.name }
  }
  if (typeof styleId === 'string') {
    const style = styleId ? itemOf(styles, styleId) : fresh.style
    if (!style) throw httpError(404, msg`没有这个文风`)
    chat.styleId = style.id
  }
  return rebuildPrompt(store, chat)
}

/** The preset's 用户 / AI 助手 entries before the history, their templates' placeholders filled as the system prompt's. @param {any} built @param {ReturnType<typeof prefixTemplates>} prefix @returns {{ role: string, content: string }[]} */
const leadOf = (built, prefix) => (built.presetLead ?? []).map((/** @type {any} */ m) => ({ role: m.role, content: prefix.resolve(m.content) })).filter((/** @type {any} */ m) => m.content.trim())
const leadText = (/** @type {Chat} */ chat) => (chat.presetLead ?? []).map(m => m.content).join('\n\n')
const leadChars = (/** @type {Chat} */ chat) => leadText(chat).length

/** How many times a chat's prefix has changed since it began; a turn's message keeps the one it went with. @param {{ prefixEpoch?: unknown } | null | undefined} item @returns {number} */
export const prefixEpochOf = item => (Number.isInteger(item?.prefixEpoch) ? /** @type {{ prefixEpoch: number }} */ (item).prefixEpoch : 0)

/**
 * Re-render a chat's frozen system prompt from the card, persona, settings and
 * preset as they are now. The next turn writes the cache once more. Templates
 * there render with the opening's state again; what they write is not kept.
 * @param {any} store @param {Chat} chat @param {string | null} [presetId]
 * @returns {Promise<Chat>}
 */
export async function rebuildPrompt(store, chat, presetId = chat.presetId ?? '') {
  const card = await store.getCard(chat.cardId)
  const [picks, settings, chosen, globalScripts, regexSets] = await Promise.all([chatPicks(store, chat, card), store.getSettings(), presetFor(store, presetId ?? ''), store.getRegex(), store.getRegexSets()])
  // A deleted preset, or a chat from before the built-in one: rebuilt with the built-in preset.
  const preset = chosen ?? basicPreset(settings)
  const books = await booksForCard(store, card, settings, chat)
  // A card renamed in 修改角色卡: {{char}} in later turns follows the prefix. So does
  // the player's name when the chat's persona was deleted and another took its place.
  chat.names = { ...chat.names, char: card.name, ...(picks.name ? { user: picks.name } : {}) }
  chat.personaId = picks.persona.id
  chat.styleId = picks.style.id
  // A chat begun without variables on a card that has them now (修改角色卡 made it an MVU card): they start
  // here, at its opening and at its latest reply. A chat that had variables keeps them as they are.
  if (!Object.keys(chat.nodes.root.state ?? {}).length) {
    const initial = initialState(books, initvarText(chat.names))
    if (Object.keys(initial).length) {
      const tip = activePath(chat).findLast(node => node.role === 'assistant')
      chat.nodes.root.state = initial
      if (tip && tip !== chat.nodes.root) tip.state = mergeState(initial, tip.state ?? {})
    }
  }
  const hasState = Object.keys(chat.nodes.root.state ?? {}).length > 0
  const scripts = scriptsOf(card, preset, globalScripts, regexSets, chat.regexChanges)
  const prefix = prefixTemplates({
    names: chat.names, card, preset, books, scripts,
    state: chat.nodes.root.state ?? {}, local: chat.frameVars ?? {}, global: settings.globalVars ?? {},
    messages: [{ role: 'assistant', text: chat.nodes.root.text ?? '' }],
  })
  /** @type {any} */
  let built
  try {
    // The preset's {{getglobalvar}} reads the app's variables; what its {{setglobalvar}} writes is not kept on a rebuild, as
    // its templates' writes are not.
    built = buildChatPrompt({ card, persona: playerOf(card, picks.persona, chat.names.user), style: picks.style.text, settings, books: fixedWorldBooks(books, scripts, withMacroContext(chat.names, chat, { card, persona: playerOf(card, picks.persona, chat.names.user) })), hasState, preset, render: prefix.render, fill: prefix.fill, globals: structuredClone(settings.globalVars ?? {}), macroContext: /** @type {any} */ (macroPolicyOf(chat) >= MACRO_POLICY ? { card, persona: playerOf(card, picks.persona, chat.names.user) } : null) })
    built.systemPrompt = prefix.resolve(built.systemPrompt)
    built.presetLead = leadOf(built, prefix)
  } finally {
    prefix.dispose()
  }
  // Which prefix a turn's message went with (turn-commit.mjs): what this one no longer holds is not in the messages kept
  // from before it (engine.mjs standingFor). One that comes out the same is the same.
  if (JSON.stringify([built.systemPrompt, built.presetLead]) !== JSON.stringify([chat.systemPrompt, chat.presetLead ?? []])) chat.prefixEpoch = prefixEpochOf(chat) + 1
  chat.systemPrompt = built.systemPrompt
  // Built since there was 聊天中 @深度: its constant @深度 entries go each turn at their depth, not in here (engine.mjs).
  chat.loreAtDepth = true
  chat.presetVars = built.presetVars
  if (built.presetLead.length) chat.presetLead = built.presetLead
  else delete chat.presetLead
  chat.presetId = preset?.id ?? null
  chat.presetName = preset?.name ?? null
  chat.bookIds = books.map(b => b.id)
  chat.loreStamp = loreStamp(books)
  return chat
}

/**
 * A new chat with the card's opening `greetingIndex`; `plotId`: one of the card's 剧本 to play (plot.mjs chatPlot),
 * '' none (自由发挥).
 * @param {any} store @param {string} cardId @param {number} [greetingIndex] @param {{ plotId?: string }} [options]
 * @returns {Promise<Chat>}
 */
export async function createChat(store, cardId, greetingIndex = 0, { plotId = '' } = {}) {
  const card = plotId ? await store.getCard(cardId) : null
  const plot = plotId ? card.plots?.find((/** @type {any} */ item) => item.id === plotId) : null
  if (plotId && !plot) throw httpError(404, msg`这个剧本不在了`)
  // Made before the chat, so a broken one is refused with nothing saved.
  const playing = plot ? chatPlot(plot, { spoiler: plot.source === 'imported' ? 'blind' : 'all' }) : null
  return startChat(store, cardId, ({ card, names, state, open }) => {
    const greetings = greetingsOf(card)
    const opened = open(state, greetings[Math.min(Math.max(0, greetingIndex), greetings.length - 1)] ?? '')
    return { ...opened, wear: /** @type {RootNode['wear'] | null} */ (startWear(card.media?.roster, opened.text, names.user)) }
  }, { initialize: true, plot: /** @type {ChatPlot | null} */ (playing) })
}

// [InitVar]-style entries with their EJS run once, as ST-Prompt-Template renders @@initial_variables before reading it.
const initvarText = (/** @type {ChatNames} */ names) => (/** @type {WorldEntry} */ entry) => renderTemplate(entry.content, { names }).text ?? entryText(entry)

/**
 * 中途挂上的世界书: the starting variables ([InitVar]) of each book the chat has none of yet (one mounted as a global
 * book or beside the card after the chat began), as writes on `state` (state.mjs applyWrites), the book's own values
 * at the top. A book some of whose variables the chat has is in it already (the story may have taken the rest away);
 * the card's own book started the chat (an opening's <initvar> may have put others in its place).
 * @param {WorldBook[] | null | undefined} books @param {StateTree | null | undefined} state @param {ChatNames} names
 */
export function mountedInitWrites(books, state, names) {
  const has = new Set(Object.keys(state ?? {}))
  /** @type {VariableWrite[]} */
  const writes = []
  for (const book of books ?? []) {
    if (String(book?.id ?? '').startsWith('card-') || !book.entries?.some(isInitvar)) continue
    const initial = initialState([book], initvarText(names))
    const keys = Object.keys(initial)
    if (!keys.length || keys.some(key => has.has(key))) continue
    for (const key of keys) {
      writes.push({ op: 'replace', path: `/${key.replace(/~/g, '~0').replace(/\//g, '~1')}`, value: initial[key] })
      has.add(key)
    }
  }
  return writes
}

/**
 * An opening as a chat keeps it. Its templates run once with the opening's
 * state (ST-Prompt-Template evaluates a new message's raw text once and keeps
 * the result), then macros (incl. {{random}}) resolve once, so the shown and the
 * prompted opening match. What its templates write lands after its own update blocks.
 * @param {OpenContext} ctx - chatTemplates options.
 * @param {StateTree} state
 * @param {string} greeting
 * @returns {Opened}
 */
function openWith(ctx, state, greeting) {
  let rendered = greeting
  /** @type {{ message: VariableWrite[], local: VariableWrite[], global: VariableWrite[] } | null} */
  let writes = null
  /** @type {string[]} */
  const errors = []
  if (hasEjs(greeting)) {
    const session = chatTemplates(/** @type {any} */ ({ ...ctx, state: openingInit(state, greeting), messages: [{ role: 'assistant', text: greeting }], runType: 'render_permanent' }))
    try {
      rendered = session.resolveInjected(templateText(session, greeting, errors))
      writes = session.writes()
    } finally {
      session.dispose()
    }
  }
  // 开场白的变量宏 (plans/58 第 1.4 节): on the new macro rules its {{setvar}}, {{setglobalvar}} and the like run once
  // here, at the start or a switch of opening, and its {{getvar}} are read now and kept in its text (what the model is
  // sent too). What they wrote is said variable by variable (`macroWrites`), for a switch to take it back.
  /** @type {OpeningWrite[]} */
  let macroWrites = []
  let local = writes?.local ?? []
  let global = writes?.global ?? []
  if (/** @type {number} */ (ctx.macroPolicy) >= MACRO_POLICY && hasAnyVariableMacros(rendered)) {
    const before = { local: structuredClone(applyWrites(ctx.local ?? {}, local)), global: structuredClone(applyWrites(ctx.global ?? {}, global)) }
    const stores = structuredClone(before)
    rendered = writeVariableMacros(rendered, objectVariables(stores, /** @type {any} */ (state)))
    rendered = replaceVariableMacros(rendered, state, /** @type {any} */ ({ local: stores.local, global: stores.global }))
    local = [...local, ...diffWrites(before.local, stores.local)]
    global = [...global, ...diffWrites(before.global, stores.global)]
    macroWrites = /** @type {('local' | 'global')[]} */ (['local', 'global']).flatMap(scope => [...new Set([...Object.keys(before[scope]), ...Object.keys(stores[scope])])]
      .filter(name => JSON.stringify(before[scope][name]) !== JSON.stringify(stores[scope][name]))
      .map(name => ({ scope, name, had: Object.hasOwn(before[scope], name), before: before[scope][name] ?? null, after: stores[scope][name] ?? null })))
  }
  const text = replaceMacros(rendered, ctx.names)
  return { text, state: applyWrites(greetingState(state, text), writes?.message), local, global, errors, macroWrites }
}

/**
 * What an opening's variable macros wrote (openWith `macroWrites`), taken back before another opening's run: the chat's
 * variables and the app's put back as they were, each one only where it still holds what the opening wrote (one changed
 * since is left, and named). An app-wide one with the write count it was left at (`rev`, stampOpeningWrites) is changed
 * since when the count (`revs`, store.mjs GLOBAL_VARS_REV) has moved on, even back to the same value; without one (an
 * older chat, a count not kept), by its value. → { frameVars, globalVars, kept: [names left] }.
 * @param {OpeningWrite[] | null | undefined} writes
 * @param {Record<string, any>} [frameVars] @param {Record<string, any>} [globalVars] @param {Record<string, number> | null} [revs]
 */
export function undoOpeningWrites(writes, frameVars = {}, globalVars = {}, revs = null) {
  const stores = { local: structuredClone(frameVars), global: structuredClone(globalVars) }
  /** @type {string[]} */
  const kept = []
  for (const write of Array.isArray(writes) ? writes : []) {
    const store = stores[write.scope]
    if (!store || typeof write.name !== 'string') continue
    const counted = write.scope === 'global' && Number.isInteger(write.rev) && Number.isInteger(revs?.[write.name])
    if (counted ? /** @type {Record<string, number>} */ (revs)[write.name] !== write.rev : JSON.stringify(store[write.name] ?? null) !== JSON.stringify(write.after ?? null)) {
      kept.push(write.name)
      continue
    }
    if (write.had) store[write.name] = write.before
    else delete store[write.name]
  }
  return { frameVars: stores.local, globalVars: stores.global, kept }
}

/**
 * The frozen prefix's templates (card fields, persona, preset prompts) through
 * one sandbox: `render` for buildChatPrompt, then `resolve` on the whole prompt
 * for getPromptsInjected. Rendered once; see buildChatPrompt.
 * @param {OpenContext & { state: StateTree, messages: { role: string, text: string }[] }} ctx
 */
function prefixTemplates(ctx) {
  const session = chatTemplates(/** @type {any} */ ({ ...ctx, runType: 'preparation' }))
  /** @type {string[]} */
  const errors = []
  return {
    render: (/** @type {string} */ text) => (hasEjs(text) ? templateText(session, text, errors) : text),
    // A built-in preset's card fields: {{getvar::…}} and the like as the chat starts (a preset's own prompts read
    // theirs in presets.mjs expandMacros, where their {{setvar}} comes first).
    // Their {{setvar}} / {{setglobalvar}} and the like write in the same sandbox (kept as its templates' writes are).
    fill: (/** @type {string} */ text) => {
      const written = session.variableMacros(text)
      return hasVariableMacros(written) ? replaceVariableMacros(written, session.currentState(), session.currentVariables()) : written
    },
    resolve: (/** @type {string} */ text) => session.resolveInjected(text),
    writes: () => session.writes(),
    errors,
    dispose: () => session.dispose(),
  }
}

/**
 * Whether a chat's prefix material holds templates (an opening switched before the first turn renders it again). On the
 * new macro rules its variable macros too ({{getvar::…}} reads what the new opening set). A rebuild keeps none of what
 * the prefix's own macros write (rebuildPrompt), so nothing is written twice.
 * @param {Card} card @param {any} preset @param {Persona | null | undefined} persona @param {number} policy
 */
function prefixHasTemplates(card, preset, persona, policy) {
  const texts = [card.description, card.personality, card.scenario, card.mesExample, card.systemPrompt, card.postHistoryInstructions, persona?.description, ...(preset?.prompts ?? []).map((/** @type {any} */ p) => p.content)]
  return texts.some(text => hasEjs(text) || (policy >= MACRO_POLICY && hasAnyVariableMacros(text)))
}

/** Template writes to the app-wide variables (the plugin's `global` scope), saved in settings. → the saved settings, or null. @param {any} store @param {VariableWrite[] | null | undefined} writes */
async function saveGlobalWrites(store, writes) {
  if (!writes?.length) return null
  // Too big to keep (store.mjs GLOBAL_VARS_MAX): left unwritten, as a turn's are; the chat opens all the same.
  return store.updateSettings((/** @type {Settings} */ settings) => ({ globalVars: applyWrites(settings.globalVars ?? {}, writes) })).catch((/** @type {any} */ error) => {
    if (error.status !== 400) throw error
    return null
  })
}

/**
 * An opening's writes with the write count each app-wide one was left at by the save (`saved`: saveGlobalWrites'), for
 * undoOpeningWrites. Only where the saved value is the opening's own (the same save may have written it on).
 * @param {OpeningWrite[]} writes @param {any} saved
 * @returns {OpeningWrite[]}
 */
function stampOpeningWrites(writes, saved) {
  const revs = saved?.[GLOBAL_VARS_REV]
  return writes.map(write => (write.scope === 'global' && Number.isInteger(revs?.[write.name]) && JSON.stringify(saved.globalVars?.[write.name] ?? null) === JSON.stringify(write.after ?? null) ? { ...write, rev: revs[write.name] } : write))
}

/**
 * Another of the card's openings for a chat nobody has played yet (a card's
 * welcome page that switches the first message, as SillyTavern's swipes do),
 * with that opening's variables. `text`: an opening the card's page wrote itself
 * instead (one it had the model write, set as floor 0), its variables from its update blocks.
 * @param {any} store @param {Chat} chat @param {number} index @param {string} [text]
 * @returns {Promise<Chat>}
 */
export async function switchOpening(store, chat, index, text) {
  if (Object.values(chat.nodes).some(node => node.parent === 'root')) throw httpError(409, msg`对话已经开始，不能再换开场白`)
  const card = await store.getCard(chat.cardId)
  const greetings = greetingsOf(card)
  const own = typeof text === 'string'
  if (own && !text.trim()) throw httpError(400, msg`没有这个开场白`)
  if (!own && (!Number.isInteger(index) || index < 0 || index >= greetings.length)) throw httpError(400, msg`没有这个开场白`)
  const [settings, { persona }, globalScripts, regexSets] = await Promise.all([store.getSettings(), chatPicks(store, chat, card), store.getRegex(), store.getRegexSets()])
  const preset = await presetFor(store, chat.presetId ?? '')
  const books = await booksForCard(store, card, settings, chat)
  // On the new macro rules: what the last opening's macros wrote taken back first (A → B → A adds nothing up).
  let globalVars = settings.globalVars ?? {}
  /** @type {string[]} */
  let keptGlobals = []
  if (macroPolicyOf(chat) >= MACRO_POLICY && chat.openingWrites?.length) {
    const writes = chat.openingWrites
    const local = undoOpeningWrites(writes.filter(write => write.scope === 'local'), chat.frameVars ?? {}, {})
    chat.frameVars = local.frameVars
    keptGlobals = local.kept
    // The app-wide ones from what is saved now, inside the settings' lock: another chat's write in the meantime stays
    // (only the names this opening wrote are touched). Said by value: one changed and changed back counts as unchanged.
    const global = writes.filter(write => write.scope === 'global')
    if (global.length) {
      /** @type {string[]} */
      let kept = []
      const saved = await store.updateSettings((/** @type {Settings} */ current, /** @type {{ globalVarsRev?: Record<string, number> }} */ { globalVarsRev } = {}) => {
        const undone = undoOpeningWrites(global, {}, current.globalVars ?? {}, globalVarsRev)
        kept = undone.kept
        return { globalVars: undone.globalVars }
      })
      globalVars = saved.globalVars ?? {}
      keptGlobals = [...keptGlobals, ...kept]
    }
    delete chat.openingWrites
  }
  const ctx = { names: chat.names, card, preset, books, scripts: scriptsOf(card, preset, globalScripts, regexSets, chat.regexChanges), local: chat.frameVars ?? {}, global: globalVars, macroPolicy: macroPolicyOf(chat) }
  const opened = openWith(ctx, initialState(books, initvarText(chat.names)), own ? text.replace(/\r\n/g, '\n') : greetings[index])
  if (keptGlobals.length) chat.nodes.root.openingKept = keptGlobals
  else delete chat.nodes.root.openingKept
  // 新对话默认穿: what the last opening left to it, unless the player has changed their clothes since.
  const roster = card.media?.roster
  if (JSON.stringify(chat.nodes.root.wear ?? null) === JSON.stringify(startWear(roster, chat.nodes.root.text, chat.names?.user))) {
    const wear = /** @type {RootNode['wear'] | null} */ (startWear(roster, opened.text, chat.names?.user))
    if (wear) chat.nodes.root.wear = wear
    else delete chat.nodes.root.wear
  }
  Object.assign(chat.nodes.root, { text: opened.text, display: displayText(opened.text), state: opened.state })
  // Said of the variables the opening before had (http.mjs putState).
  delete chat.nodes.root.schemaProblem
  // The card's scripts set the new opening's variables up as they did the first's (VARIABLE_INITIALIZED).
  chat.nodes.root.state = await cardScriptsFor(store).initialized(card, chat, /** @type {StateTree} */ (chat.nodes.root.state))
  if (opened.errors.length) chat.nodes.root.templateErrors = opened.errors
  else delete chat.nodes.root.templateErrors
  if (opened.local.length) chat.frameVars = applyWrites(chat.frameVars ?? {}, opened.local)
  const savedGlobals = await saveGlobalWrites(store, opened.global)
  if (opened.macroWrites.length) chat.openingWrites = stampOpeningWrites(opened.macroWrites, savedGlobals)
  // Nothing has been sent yet: a prefix whose templates read the opening's state is rendered again.
  if (prefixHasTemplates(card, preset, persona, macroPolicyOf(chat))) await rebuildPrompt(store, chat, chat.presetId ?? '')
  chat.updatedAt = new Date().toISOString()
  return store.saveChat(chat)
}

export { greetingState }

/**
 * A new chat for `cardId` whose root is what `makeRoot({ card, names, state, open })`
 * returns: { text, state, compaction?, title?, local?, global?, errors?, wear? }. `state` is
 * the card's initial one; `open(state, greeting)` makes an opening (openWith).
 * The frozen prefix's templates render once here, with the opening's state;
 * what they and the opening write is kept.
 * The persona and the style are the card's picks, else the defaults (newChatPicks).
 * @param {any} store
 * @param {string} cardId
 * @param {(given: { card: Card, names: ChatNames, state: StateTree, open: (state: StateTree, greeting: string) => Opened }) => RootMade} makeRoot
 * @param {object} [options]
 * @param {string} [options.userName] - the player's name in this chat, instead of the card's or the persona's.
 * @param {ChatPlot | null} [options.plot] - the 剧本 it plays.
 * @param {boolean} [options.initialize] - a new opening (not a story brought in): the card's scripts set its variables up
 *   (VARIABLE_INITIALIZED, card-scripts.mjs).
 * @returns {Promise<Chat>}
 */
async function startChat(store, cardId, makeRoot, { userName = '', initialize = false, plot = null } = {}) {
  const stored = await store.getCard(cardId)
  // 直连对话 answers under a name in the page's language, and without a preset's story rules.
  const card = stored.direct ? { ...stored, name: msg`助手` } : stored
  const [personas, styles, settings, globalScripts, regexSets] = await Promise.all([store.getPersonas(), store.getStyles(), store.getSettings(), store.getRegex(), store.getRegexSets()])
  // 这张卡的新对话用哪个预设 (settings.cardPresets), else the default for new chats; a preset deleted since is the default too.
  const own = card.direct ? '' : settings.cardPresets?.[cardId] ?? ''
  const preset = card.direct ? null : (own ? await presetFor(store, own) : null) ?? await presetFor(store, settings.presetId)
  // A new chat is on the new macro rules: its prefix is built without what it will work out each turn.
  const picks = newChatPicks(card, personas, styles)
  const player = playerOf(card, picks.persona, userName || picks.name)
  const books = markPerTurn(await booksForCard(store, card, settings), { macroPolicy: MACRO_POLICY }, card, player)
  const names = { char: card.name, user: player.name }
  const ctx = { names, card, preset, books, scripts: scriptsOf(card, preset, globalScripts, regexSets), local: {}, global: settings.globalVars ?? {}, macroPolicy: MACRO_POLICY }
  /** @type {OpeningWrite[]} */
  let openingWrites = []
  const root = makeRoot({ card, names, state: initialState(books, initvarText(names)), open: (state, greeting) => {
    const opened = openWith(ctx, state, greeting)
    openingWrites = opened.macroWrites
    return opened
  } })
  let frameVars = applyWrites({}, root.local)
  const globalVars = applyWrites(settings.globalVars ?? {}, root.global)
  const errors = [...(root.errors ?? [])]
  const now = new Date().toISOString()
  const prefix = prefixTemplates({ ...ctx, state: root.state, local: frameVars, global: globalVars, messages: [{ role: 'assistant', text: root.text }] })
  /** @type {any} */
  let built
  let globalWrites = root.global ?? []
  try {
    const presetGlobals = structuredClone(globalVars)
    built = buildChatPrompt({ card, persona: player, style: picks.style.text, settings, books: fixedWorldBooks(books, ctx.scripts, withMacroContext(names, { macroPolicy: MACRO_POLICY }, { card, persona: player })), hasState: Object.keys(root.state).length > 0, preset, render: prefix.render, fill: prefix.fill, globals: presetGlobals, macroContext: /** @type {any} */ ({ card, persona: player }) })
    built.systemPrompt = prefix.resolve(built.systemPrompt)
    built.presetLead = leadOf(built, prefix)
    const writes = prefix.writes()
    root.state = applyWrites(root.state, writes.message)
    frameVars = applyWrites(frameVars, writes.local)
    // The preset's {{setglobalvar}} and the like as it was rendered, then its templates'.
    globalWrites = [...globalWrites, ...diffWrites(globalVars, presetGlobals), ...writes.global]
    errors.push(...prefix.errors)
  } finally {
    prefix.dispose()
  }
  const savedGlobals = await saveGlobalWrites(store, globalWrites)
  openingWrites = stampOpeningWrites(openingWrites, savedGlobals)
  /** @type {Chat} */
  const chat = {
    id: newId(),
    cardId,
    title: root.title ?? `${card.name} · ${localStamp(new Date())}`,
    createdAt: now,
    updatedAt: now,
    names,
    // Frozen at creation: editing the card later does not invalidate this chat's cache.
    systemPrompt: built.systemPrompt,
    loreAtDepth: true,
    // 宏统一 (plans/58): a new chat is on the new macro rules; one from before stays on its own until the player rebuilds it.
    macroPolicy: MACRO_POLICY,
    // What the opening's variable macros wrote, for a switch of opening to take back (undoOpeningWrites).
    ...(openingWrites.length ? { openingWrites } : {}),
    presetId: preset?.id ?? null,
    presetName: preset?.name ?? null,
    presetVars: built.presetVars,
    ...(built.presetLead.length ? { presetLead: built.presetLead } : {}),
    bookIds: books.map(b => b.id),
    loreStamp: loreStamp(books),
    // 你的角色 and 文风 it was started with: kept when the card's picks or the defaults change (chatPicks).
    personaId: picks.persona.id,
    styleId: picks.style.id,
    tips: {},
    stateDirty: false,
    // Every reply keeps its <choices> in the history (basic.mjs keepsChoices).
    choicesKept: '',
    // Chat-wide variables: the template `local` scope, Tavern Helper's chat variables.
    ...(Object.keys(frameVars).length ? { frameVars } : {}),
    nodes: {
      root: {
        id: 'root',
        parent: null,
        role: 'assistant',
        text: root.text,
        display: displayText(root.text),
        state: root.state,
        ...(errors.length ? { templateErrors: errors } : {}),
        ...(root.compaction ? { compaction: root.compaction } : {}),
        ...boardFields(/** @type {any} */ (root)),
        // 剧本: where an imported story was on its plot.
        ...(root.plot ? { plot: root.plot } : {}),
        // 新对话默认穿 (wear.mjs startWear).
        ...(root.wear ? { wear: root.wear } : {}),
        sel: null,
        sdk: null,
        createdAt: now,
      },
    },
  }
  if (plot) chat.plot = plot
  if (initialize) chat.nodes.root.state = await cardScriptsFor(store).initialized(card, chat, /** @type {StateTree} */ (chat.nodes.root.state))
  return store.saveChat(chat)
}

const isPlainObject = (/** @type {any} */ value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value)

/** Saved variables over the card's initial ones, so variables a newer card version added still appear. @param {any} base @param {any} saved @returns {any} */
export function mergeState(base, saved) {
  if (!isPlainObject(base) || !isPlainObject(saved)) return saved === undefined ? base : saved
  const merged = { ...base }
  for (const [key, value] of Object.entries(saved)) merged[key] = key in base ? mergeState(base[key], value) : value
  return merged
}

/**
 * A story archive of the active path up to assistant `nodeId` (default: the
 * last reply): the newest summary on it, the turns after that summary verbatim
 * (at least the last RECENT_TURNS), and the variables. Importing it starts a
 * new chat that continues the story the way a compaction does.
 * @param {Chat} chat @param {string} [nodeId]
 */
export function exportStory(chat, nodeId) {
  const lastAssistant = [...activePath(chat)].reverse().find(node => node.role === 'assistant')
  const path = pathTo(chat, nodeId ? compactionAt(chat, nodeId) : /** @type {StoryNode} */ (lastAssistant).id)
  const tip = /** @type {StoryNode} */ (path.at(-1))
  if (tip.role !== 'assistant') throw httpError(400, msg`只能从一条叙述导出`)
  const at = path.findLastIndex(node => node.compaction)
  if (at < 0) throw httpError(400, msg`还没有剧情存档：先压缩一次再导出`)
  const since = path.slice(at + 1).filter(node => node.role === 'user').length
  const tail = withoutHidden(storyPath(path).slice(1)).slice(-Math.max(RECENT_TURNS, since) * 2)
  if (tail[0]?.role === 'assistant') tail.shift()
  const compaction = /** @type {CompactionRecord} */ (path[at].compaction)
  return {
    format: STORY_FORMAT,
    version: 1,
    exportedAt: new Date().toISOString(),
    card: chat.names.char,
    user: chat.names.user,
    title: chat.title,
    turns: storyTurns(path),
    model: compaction.model ?? null,
    summary: compaction.summary,
    // Oldest first; the last one is the reply the story continues from.
    recent: tail.map(node => ({ role: node.role, text: node.text })),
    state: tip.state ?? {},
    ...archiveBoards(path),
    // 长期记忆: the 记忆簿 in force there (its turns numbered as this story's are).
    ...(memoryOf(path)?.entries.length ? { memory: /** @type {{ entries: MemoryEntry[] }} */ (memoryOf(path)).entries } : {}),
    // 剧本: the chat's copy, its settings, and where the story was on it.
    ...(chat.plot?.copy ? { plot: { copy: chat.plot.copy, start: chat.plot.start, tightness: chat.plot.tightness, ...(chat.plot.pace ? { pace: chat.plot.pace } : {}), spoiler: chat.plot.spoiler, askAtFork: Boolean(chat.plot.askAtFork), paused: Boolean(chat.plot.paused), progress: progressOn(chat.plot.copy, withoutHidden(path), chat.plot.start) } } : {}),
  }
}

/** The plot an archive brought (exportStory), as the chat it starts keeps it, and the progress for its first reply. @param {any} raw @returns {{ plot: ChatPlot, progress: PlotProgress | null } | null} */
function storyPlot(raw) {
  const copy = isPlainObject(raw) ? cleanPlot(raw.copy) : null
  if (!copy) return null
  return {
    plot: {
      copy,
      start: sceneOf(copy, raw.start) ? raw.start : copy.start,
      tightness: TIGHTNESS.includes(raw.tightness) ? raw.tightness : copy.tightness,
      ...(cleanPace(raw.pace) ? { pace: cleanPace(raw.pace) } : {}),
      spoiler: SPOILERS.includes(raw.spoiler) ? raw.spoiler : 'all',
      askAtFork: raw.askAtFork === true,
      paused: raw.paused === true,
      pending: null,
      version: 1,
    },
    progress: isPlainObject(raw.progress) ? fitProgress(copy, { ...raw.progress, of: copy.id, ticks: Array.isArray(raw.progress.ticks) ? raw.progress.ticks : [], seen: Array.isArray(raw.progress.seen) ? raw.progress.seen : [], turns: Number(raw.progress.turns) || 0 }) : null,
  }
}

/** Validate an uploaded archive; throws a readable error. @param {any} archive */
export function readStory(archive) {
  if (!isPlainObject(archive) || archive.format !== STORY_FORMAT) throw httpError(400, msg`这不是酒馆的剧情存档`)
  const summary = typeof archive.summary === 'string' ? archive.summary.trim() : ''
  if (!summary) throw httpError(400, msg`存档里没有剧情摘要`)
  const recent = (Array.isArray(archive.recent) ? archive.recent : [])
    .filter((/** @type {any} */ item) => isPlainObject(item) && (item.role === 'user' || item.role === 'assistant') && typeof item.text === 'string')
    .map((/** @type {{ role: 'user' | 'assistant', text: string }} */ { role, text }) => ({ role, text }))
  if (recent.at(-1)?.role !== 'assistant') throw httpError(400, msg`存档里缺少最后一轮叙述`)
  return {
    summary,
    recent,
    state: isPlainObject(archive.state) ? archive.state : {},
    ...readBoards(archive, isPlainObject),
    turns: Math.max(0, Number(archive.turns) || 0),
    model: typeof archive.model === 'string' ? archive.model : null,
    title: typeof archive.title === 'string' ? archive.title.replace(/(（导入）| \(imported\))$/, '').slice(0, 60) : '',
    card: typeof archive.card === 'string' ? archive.card : '',
    exportedAt: typeof archive.exportedAt === 'string' ? archive.exportedAt : null,
    memory: importedMemory(archive.memory),
    plot: storyPlot(archive.plot),
  }
}

/**
 * A new chat for `cardId` continuing an archived story. Its root is the
 * archive's last reply carrying the summary as a compaction, so the first turn
 * opens a new session with the recap (and the turns before that reply) as usual.
 * @param {any} store @param {string} cardId @param {any} archive
 */
export async function importStory(store, cardId, archive) {
  const story = readStory(archive)
  return startChat(store, cardId, ({ card, state }) => ({
    text: story.recent.at(-1).text,
    state: mergeState(state, story.state),
    ...boardFields(story),
    title: msg`${story.title || card.name}（导入）`,
    compaction: {
      summary: story.summary,
      turns: story.turns,
      model: story.model,
      usage: null,
      at: new Date().toISOString(),
      imported: { card: story.card, title: story.title, exportedAt: story.exportedAt },
      recent: story.recent.slice(0, -1),
      ...(story.memory.length ? { memory: snapshotOf(story.memory, { turns: story.turns, by: 'import' }) } : {}),
    },
    ...(story.plot?.progress ? { plot: story.plot.progress } : {}),
  }), { plot: story.plot?.plot ?? null })
}

// SillyTavern's default player names: the persona here names the player instead.
const DEFAULT_USER = /^(user|you|你)$/i

/**
 * 读小说 (novel-vn.mjs): a chat a book is read in. Its opening is `opening`; the chapters come in as rounds later.
 * `book` ({ cardId, at }) marks it: no turns are written in it, and the visual novel shows the chapter at `at`.
 * @param {any} store @param {string} cardId @param {{ title: string, opening: string, book: { cardId: string } }} options
 */
export async function startBookChat(store, cardId, { title, opening, book }) {
  const chat = await startChat(store, cardId, () => ({ text: opening, state: {}, title }), { userName: msg`读者` })
  chat.book = { cardId: book.cardId }
  return store.saveChat(chat)
}

/**
 * A new chat for `cardId` from a SillyTavern chat file (st-chat.mjs): every
 * turn on one path, a reply's swipes as its other versions, each reply's
 * variables as SillyTavern kept them (else replayed from its update blocks).
 * Nodes are marked `imported`; nothing here wrote them, so a long chat is
 * compacted before it continues (engine.compactChat).
 * A last player message with no reply comes back as `pendingInput`.
 * @param {any} store
 * @param {string} cardId
 * @param {{ text?: string, filename?: string }} [file]
 * @returns {Promise<{ chat: Chat, turns: number, chars: number, pendingInput: string }>}
 */
export async function importSillyTavern(store, cardId, { text, filename = '' } = {}) {
  const st = readSillyTavernChat(text)
  const messages = [...st.messages]
  const opening = messages[0].role === 'assistant' ? messages.shift() : null
  const pendingInput = messages.at(-1)?.role === 'user' ? /** @type {typeof messages[number]} */ (messages.pop()).versions[0].text : ''
  const title = String(filename).replace(/\.jsonl$/i, '').trim().slice(0, 60)
  /** @type {StateTree} */
  let base = {}
  const chat = await startChat(
    store,
    cardId,
    ({ card, state }) => {
      base = state
      const first = opening?.versions[opening.selected] ?? { text: '', state: null }
      return { text: first.text, state: first.state ? mergeState(state, first.state) : greetingState(state, first.text), title: msg`${title || card.name}（导入）` }
    },
    { userName: DEFAULT_USER.test(st.userName) ? '' : st.userName },
  )
  const now = new Date().toISOString()
  const root = chat.nodes.root
  root.imported = 'sillytavern'
  if (opening?.versions[opening.selected].at) root.createdAt = opening.versions[opening.selected].at
  // The chat's own variables (SillyTavern's chat_metadata.variables): what the card's scripts and {{getvar}} read.
  if (Object.keys(st.chatVars).length) chat.frameVars = { ...(chat.frameVars ?? {}), ...structuredClone(st.chatVars) }
  /** @type {RootNode | ReplyNode} */
  let parent = root
  let chars = root.text.length
  for (let i = 0; i < messages.length; i += 2) {
    const said = messages[i].versions[0]
    const reply = messages[i + 1]
    /** @type {UserNode} */
    const user = { id: newId(), parent: parent.id, role: 'user', text: said.text, prompt: said.text, injected: [], injectedTitles: [], templateErrors: [], sel: null, createdAt: said.at ?? now, imported: true }
    chat.nodes[user.id] = user
    parent.sel = user.id
    chars += said.text.length
    /** @type {any} */
    let chosen = null
    reply.versions.forEach((/** @type {any} */ version, /** @type {number} */ index) => {
      const { state, changes } = version.state ? { state: mergeState(base, version.state), changes: [] } : applyStateUpdates(parent.state, version.text)
      /** @type {ReplyNode} */
      const node = { id: newId(), parent: user.id, role: 'assistant', text: version.text, display: displayText(version.text), state, stateChanges: changes, sdk: null, ...(version.reasoning ? { reasoning: version.reasoning } : {}), model: null, sel: null, createdAt: version.at ?? now, imported: true }
      chat.nodes[node.id] = node
      if (index === reply.selected) chosen = node
    })
    chars += chosen.text.length
    user.sel = chosen.id
    // Hidden there (/hide): kept, not sent (hideRound).
    if (messages[i].hidden && reply.hidden) chosen.hidden = true
    parent = chosen
  }
  chat.updatedAt = now
  return { chat: await store.saveChat(chat), turns: messages.length / 2, chars, pendingInput }
}

/**
 * The chat on screen as a SillyTavern chat file (.jsonl, st-chat.mjs writeSillyTavernChat): the active path from the
 * opening on, a reply's other versions as its swipes, each with its variables, a hidden round hidden there too.
 * Deleted messages stay out; the other branches (a player's line edited and sent again) are not SillyTavern's.
 * importSillyTavern reads it back as the same chat. `books`: the worldbooks the chat reads, for MVU (writeSillyTavernChat).
 * The lorebooks a script made for this chat alone (chatBooks) have no place in that file: each goes beside it as
 * SillyTavern's lorebook file, named as the book is (that name is the book's there), and the chat names one as its own.
 * @param {Chat} chat
 * @param {{ books?: string[] }} [options]
 * @returns {{ text: string, filename: string, worlds?: { name: string, filename: string, text: string }[] }} `worlds` only where there are such books.
 */
export function exportSillyTavern(chat, { books = [] } = {}) {
  const index = childIndex(chat)
  const kept = (/** @type {StoryNode} */ node) => !node.deleted
  /** @type {any[]} */
  const messages = []
  for (const node of activePath(chat, index).filter(kept)) {
    if (node.role === 'user') {
      messages.push({ role: 'user', selected: 0, versions: [{ text: node.text, state: null, at: node.createdAt }] })
      continue
    }
    const siblings = node.parent ? (index.get(node.parent) ?? []).filter(kid => kid.role === 'assistant' && kept(kid)) : [node]
    const versions = siblings.map(kid => ({ text: kid.text ?? '', state: kid.state ?? null, at: kid.createdAt, reasoning: kid.reasoning || '', model: kid.model || '' }))
    // A hidden round: the reply and the player's line before it (as chatView shows them).
    const hidden = Boolean(node.hidden) && messages.at(-1)?.role === 'user'
    if (hidden) messages.at(-1).hidden = true
    messages.push({ role: 'assistant', selected: Math.max(0, siblings.indexOf(node)), versions, ...(hidden ? { hidden: true } : {}) })
  }
  // Under the name its file can have (web/app.js fileName): SillyTavern calls the book by that.
  const own = withChatChanges(chatBooks(chat), chat).filter((/** @type {any} */ book) => book.entries.length).map((/** @type {any} */ book) => ({ ...book, bound: book.name === chat.boundBook, name: book.name.replace(/[\\/:*?"<>|]+/g, ' ').trim() }))
  const text = writeSillyTavernChat({
    userName: chat.names?.user || 'User',
    characterName: chat.names?.char || 'Character',
    createdAt: chat.createdAt,
    chatVars: chat.frameVars ?? {},
    books: /** @type {any} */ (books),
    world: (own.find((/** @type {any} */ book) => book.bound) ?? own[0])?.name,
    messages,
  })
  return {
    text, filename: `${String(chat.title || chat.names?.char || chat.id).replace(/(（导入）| \(imported\))$/, '').trim()}.jsonl`,
    ...(own.length ? { worlds: own.map((/** @type {any} */ book) => ({ name: book.name, filename: `${book.name}.json`, text: JSON.stringify(worldFile(book), null, 2) })) } : {}),
  }
}

/**
 * A new chat holding only the path from the opening to assistant `nodeId`:
 * later turns and other swipes stay behind. It keeps the frozen system prompt,
 * so the cached prefix still hits. No SDK tips are carried over, so its first
 * turn forks the Claude session at that reply instead of writing into the
 * original chat's session.
 * @param {Chat} chat @param {string} nodeId
 * @returns {Chat}
 */
export function forkChat(chat, nodeId) {
  const tip = chat.nodes[nodeId]
  if (!tip || tip.role !== 'assistant') throw httpError(400, msg`只能从一条叙述分出新对话`)
  const now = new Date().toISOString()
  const nodes = /** @type {Chat['nodes']} */ ({})
  const path = pathTo(chat, compactionAt(chat, nodeId))
  path.forEach((node, i) => {
    const copy = structuredClone(node)
    delete copy.cut
    copy.sel = path[i + 1]?.id ?? null
    nodes[copy.id] = copy
  })
  const turns = path.filter(node => node.role === 'user').length
  return {
    ...structuredClone(chat),
    id: newId(),
    title: msg`${chat.title.replace(/(（分支[^）]*）| \(branch[^)]*\))$/, '')}（分支·第 ${turns} 轮）`,
    createdAt: now,
    updatedAt: now,
    tips: {},
    forkedFrom: { chatId: chat.id, nodeId, at: now },
    // 剧本: a change of the player's not sent yet stays with the chat it was made in.
    ...(chat.plot ? { plot: { ...structuredClone(chat.plot), pending: null } } : {}),
    nodes,
  }
}

/** @param {Date} date */
function localStamp(date) {
  const pad = (/** @type {number} */ n) => String(n).padStart(2, '0')
  return `${date.getMonth() + 1}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

const byCreated = (/** @type {StoryNode} */ a, /** @type {StoryNode} */ b) => String(a.createdAt ?? '').localeCompare(String(b.createdAt ?? ''))

/** A floor's children, oldest first. @param {Chat} chat @param {string | null} id */
export function childrenOf(chat, id) {
  return Object.values(chat.nodes).filter(node => node.parent === id).sort(byCreated)
}

/**
 * Every node's children (childrenOf for all of them), in one pass: a long chat walked
 * node by node with childrenOf went through all its nodes at each step.
 * Built for one look at the chat: a node added or moved afterwards is not in it.
 * @param {Chat} chat
 * @returns {ChildIndex}
 */
export function childIndex(chat) {
  /** @type {ChildIndex} */
  const index = new Map()
  for (const node of Object.values(chat.nodes)) {
    const kids = index.get(node.parent)
    if (kids) kids.push(node)
    else index.set(node.parent, [node])
  }
  for (const kids of index.values()) if (kids.length > 1) kids.sort(byCreated)
  return index
}

/** The child a node continues into: its `sel`, else the newest. @param {ChildIndex} index @param {StoryNode} node @returns {StoryNode | null} */
function nextOf(index, node) {
  const kids = index.get(node.id) ?? []
  // A book's chapter put in ahead for its pictures (novel-vn.mjs placeAhead) is taken only when chosen (opened).
  return kids.find(kid => kid.id === node.sel) ?? kids.findLast(kid => !kid.ahead) ?? null
}

/**
 * Follow `sel` pointers from the root; falls back to the newest child. A node
 * marked `cut` (rolled back to) ends the path; what follows it is kept, folded.
 * A node met again (a damaged chat file) ends it too.
 * @param {Chat} chat
 * @param {ChildIndex} [index] - childIndex(chat), when the caller has one for the chat as it is.
 * @returns {StoryNode[]}
 */
export function activePath(chat, index = childIndex(chat)) {
  /** @type {StoryNode[]} */
  const path = []
  const seen = new Set()
  /** @type {StoryNode | null} */
  let node = chat.nodes.root
  while (node && !seen.has(node)) {
    seen.add(node)
    path.push(node)
    if (node.cut) break
    node = nextOf(index, node)
  }
  return path
}

/**
 * 读小说 (novel-vn.mjs): the path as far as the chapter being read; the chapters after it stay in the chat, out of
 * sight until they are opened. Any other chat: the path as it is.
 * @param {Chat} chat @param {StoryNode[]} path
 */
const readTo = (chat, path) => {
  const at = chat.book?.at ? path.findIndex(node => node.id === /** @type {{ at?: string }} */ (chat.book).at) : -1
  return at < 0 ? path : path.slice(0, at + 1)
}

/** The variables the chat is at: its latest reply's, as the side panel and that reply's status bar show them; null before any. @param {Chat} chat */
export function latestState(chat) {
  return [...activePath(chat)].reverse().find(node => node.role === 'assistant' && !node.deleted)?.state ?? null
}

/** Turns hidden behind a rollback at the end of the active path. @param {Chat} chat @param {ChildIndex} [index] @param {StoryNode[]} [path] */
export function foldedTurns(chat, index = childIndex(chat), path = activePath(chat, index)) {
  const last = path.at(-1)
  if (!last?.cut) return 0
  let turns = 0
  const seen = new Set([last])
  for (let node = nextOf(index, last); node && !seen.has(node); node = node.cut ? null : nextOf(index, node)) {
    seen.add(node)
    if (node.role === 'user') turns++
  }
  return turns
}

/** Roll the visible chat back to assistant `id`; later turns stay as a folded branch. @param {Chat} chat @param {string} id */
export function rollbackTo(chat, id) {
  // Back to a reply that shows a deleted one's compaction: the story goes on from that archive, as it did.
  const compacted = compactionAt(chat, id)
  if (childrenOf(chat, compacted).length) id = compacted
  const node = chat.nodes[id]
  if (!node || node.role !== 'assistant') throw httpError(400, msg`只能回滚到一条叙述`)
  selectNode(chat, id)
  if (!childrenOf(chat, id).length) throw httpError(400, msg`这已经是最后一轮`)
  node.cut = true
}

/**
 * 隐藏这一轮: reply `id` and the player's message before it stay in the chat but are no longer
 * sent (withoutHidden), e.g. a round the model's content check keeps tripping over. The mark is
 * on this version of the reply: a new one (重新生成) is sent again. The variables stay as they are.
 * Only after the last compaction: the turns before it reach the model as its archive alone.
 * @param {Chat} chat @param {string} id @param {boolean} [hidden]
 */
export function hideRound(chat, id, hidden = true) {
  const path = activePath(chat)
  const index = path.findIndex(node => node.id === id)
  if (index < 0) throw httpError(404, msg`这一轮不在当前对话里`)
  const node = path[index]
  if (node.role !== 'assistant' || node.id === 'root') throw httpError(400, msg`开场不能隐藏，只能隐藏之后的回合`)
  if (node.compaction) throw httpError(400, msg`压缩点所在的这一轮不能隐藏：之后接着写的都从这里开始`)
  const compactedAt = path.findLastIndex(n => n.compaction)
  if (index < compactedAt) throw httpError(400, msg`这一轮在上次压缩之前，模型现在只读剧情存档，隐藏它不起作用；要去掉内容，可以修改存档`)
  if (path.slice(compactedAt + 1).some(n => n.sdk)) throw httpError(400, msg`订阅模型的会话里已经有这一轮，不能隐藏；可以用「修改」改掉这一轮的内容`)
  if (Boolean(node.hidden) === Boolean(hidden)) return
  if (hidden) node.hidden = true
  else delete node.hidden
  // The model missed (or now sees again) whatever the round changed: the next turn sends the variables in full.
  chat.stateDirty = true
}

/**
 * 删除: this one message goes from the chat and from what the model reads, a reply or the player's own. It stays in
 * the tree, marked, so what came after it keeps its place and the variables stay as they are; undone with `deleted`
 * false, until the next turn clears its words (forgetDeleted). A version with others beside it gives way to the newest,
 * unless the story goes on from it: that stays where it is, and only this message goes.
 * @param {Chat} chat @param {string} id @param {boolean} [deleted]
 */
export function deleteMessage(chat, id, deleted = true) {
  const path = activePath(chat)
  const index = path.findIndex(node => node.id === id)
  const node = index < 0 ? chat.nodes[id] : path[index]
  if (!node || (index < 0 && !node.deleted)) throw httpError(404, msg`这条消息不在当前对话里`)
  if (!deleted && node.forgotten) throw httpError(400, msg`这条消息的内容已经清掉了，不能恢复：删除之后又写了新的一轮`)
  if (node.id === 'root') throw httpError(400, msg`开场不能删除`)
  if (node.compaction) throw httpError(400, msg`压缩点所在的这一条不能删除：之后接着写的都从这里开始`)
  const compactedAt = path.findLastIndex(n => n.compaction)
  if (index >= 0 && index < compactedAt) throw httpError(400, msg`这条消息在上次压缩之前，模型现在只读剧情存档，删除它不起作用；要去掉内容，可以修改存档`)
  if (path.slice(compactedAt + 1).some(n => n.sdk)) throw httpError(400, msg`订阅模型的会话里已经有这条消息，不能删除；可以用「修改」改掉它的内容`)
  if (Boolean(node.deleted) === Boolean(deleted)) return
  if (deleted) node.deleted = true
  else delete node.deleted
  if (deleted) {
    const other = childrenOf(chat, node.id).length ? null : childrenOf(chat, node.parent).findLast(kid => !kid.deleted)
    if (other) selectNode(chat, other.id)
  } else selectNode(chat, id)
  // What the model read has changed: the next turn sends the variables in full.
  chat.stateDirty = true
}

/**
 * 只有思考的回复 (plans/91): a reply the model thought for and wrote no text of, still without it. api.thoughtOnly is 'end',
 * or 'cap' when the thinking took the whole output limit. Text put in (engine.mjs editMessage) makes it a reply like any
 * other; on an older version of the app it is only words, and the mark no longer counts.
 * @param {StoryNode | null | undefined} node
 * @returns {node is ReplyNode & { api: ReplyApi }}
 */
export const awaitsBody = node => Boolean(node?.api?.thoughtOnly) && !/** @type {StoryNode} */ (node).deleted && !String(/** @type {StoryNode} */ (node).text ?? '').trim()

/** The latest reply when it is one of those and nothing comes after it, folded or not: its text can be settled. Or null. @param {Chat} chat */
export function bodyDue(chat) {
  const tip = activePath(chat).at(-1)
  return awaitsBody(tip) && chat.nodes[tip.parent]?.role === 'user' && !childrenOf(chat, tip.id).length ? tip : null
}

/** A turn went on: deleted messages can no longer come back, and their words go (the thinking too). → the picture files they had (chat-pictures.mjs removeUnusedPictures). @param {Chat} chat */
export function forgetDeleted(chat) {
  /** @type {string[]} */
  const files = []
  for (const node of Object.values(chat.nodes)) {
    if (!node.deleted || node.forgotten) continue
    node.forgotten = true
    node.text = ''
    node.display = ''
    if (node.role === 'user') node.prompt = ''
    delete node.reasoning
    delete node.thought
    delete node.files
    files.push(...picturesOn(node).map(picture => picture.file))
    delete node.pictures
  }
  return files
}

/** Undo a rollback: show the folded turns again. @param {Chat} chat */
export function restoreFolded(chat) {
  const last = activePath(chat).at(-1)
  if (last?.cut) delete last.cut
}

/** From the root to floor `id`, both in. @param {Chat} chat @param {string} id */
export function pathTo(chat, id) {
  /** @type {StoryNode[]} */
  const path = []
  /** @type {StoryNode | null} */
  let node = chat.nodes[id]
  if (!node) throw httpError(404, msg`节点不存在`)
  const seen = new Set()
  while (node && !seen.has(node)) {
    seen.add(node)
    path.push(node)
    node = node.parent ? chat.nodes[node.parent] : null
  }
  return path.reverse()
}

/** Make `id` visible: point every ancestor's `sel` along its path and lift any rollback above it. @param {Chat} chat @param {string} id */
export function selectNode(chat, id) {
  const path = pathTo(chat, id)
  for (let i = 0; i < path.length - 1; i++) {
    path[i].sel = path[i + 1].id
    delete path[i].cut
  }
}

/**
 * Why the story on `path` cannot be compacted at its tip, or '' when it can: 'none' nothing a
 * model wrote yet; 'start' fewer than MIN_TURNS turns and never compacted; 'recent' compacted
 * fewer than that ago; 'folded' fewer than that left in sight in front of a rollback.
 * @param {Chat} chat @param {StoryNode[]} path @param {ChildIndex} [index]
 */
export function compactBlock(chat, path, index) {
  const tip = path.at(-1)
  if (tip?.role !== 'assistant' || (!tip.sdk && !tip.api && !tip.imported)) return 'none'
  if (turnsSinceCompaction(path) >= MIN_TURNS) return ''
  if ((index ? index.get(tip.id) : childrenOf(chat, tip.id))?.length) return 'folded'
  return path.some(node => node.compaction) ? 'recent' : 'start'
}

/** Turns written from a compaction point after it was made (turns folded behind a rollback came before). */
const continuedAfter = (/** @type {StoryNode} */ node, /** @type {StoryNode[]} */ children) => children.some(child => !node.compaction?.at || !child.createdAt || child.createdAt > /** @type {{ at: string }} */ (node.compaction).at)

/** The model reads only the last archive on the selected path, even when its reply is deleted. */
const archiveInForce = (/** @type {StoryNode[]} */ path) => path.findLast(node => node.compaction)?.id

/** @param {StoryNode & { compaction: CompactionRecord }} node @param {string | undefined} archiveId @param {ChildIndex} index */
function compactionView(node, archiveId, index) {
  const { summary, turns, model, usage, at, imported, kept, asks, by } = node.compaction
  // asks: the preset's 压缩要求 / 记忆要求 it was written by (plans/57; `dropped`: tried, set aside); by: the plugin that wrote it (no model then).
  return { memorySkipped: node.compaction.memorySkipped, memoryFull: node.compaction.memory?.skipped, summary, chars: summary.length, turns, model, usage, at, imported, kept, ...(asks ? { asks } : {}), ...(by ? { by: by.name } : {}), editable: archiveId === node.id, continued: continuedAfter(node, index.get(node.id) ?? []) }
}

/**
 * The node whose compaction reply `id` shows: its own, or a deleted reply's after it. 压缩 writes into the latest
 * reply, also one deleted, which the page does not have: the last reply before it that is still there shows it
 * (chatView), and what the page asks of that reply is meant for the compaction.
 * @param {Chat} chat @param {string} id
 */
function compactionAt(chat, id) {
  const path = activePath(chat)
  const index = path.findIndex(node => node.id === id)
  let at = id
  for (const node of index < 0 ? [] : path.slice(index + 1)) {
    if (node.role === 'assistant' && !node.deleted) break
    if (node.compaction) at = node.id
  }
  return at
}

/** @param {Chat} chat @param {string} id */
function compactedNode(chat, id) {
  const node = chat.nodes[compactionAt(chat, id)]
  if (!node?.compaction) throw httpError(404, msg`这里没有压缩记录`)
  return /** @type {StoryNode & { compaction: CompactionRecord }} */ (node)
}

/**
 * Change the archive the story goes on from. The first turn written from it keeps it in its recorded prompt, on
 * every branch and in every version: changed there too, so the next turn reads the new one.
 * @param {Chat} chat
 * @param {string} id
 * @param {unknown} summary
 * @returns {{ before: string, after: string, sessions: Set<string>, unchanged?: boolean }} the archive before and after, and the subscription sessions
 *   that were opened with it (they hold a copy of their own).
 */
export function editCompaction(chat, id, summary) {
  const after = String(summary ?? '').replace(/\r\n/g, '\n').trim()
  if (!after) throw httpError(400, msg`摘要不能为空`)
  const node = compactedNode(chat, id)
  if (archiveInForce(activePath(chat)) !== node.id) throw httpError(409, msg`后面又压缩过，模型现在读的是最后那份存档，改这份不起作用`)
  const before = node.compaction.summary
  const sessions = new Set()
  if (after === before) return { before, after, sessions, unchanged: true }
  node.compaction.summary = after
  const index = childIndex(chat)
  /** @type {{ node: StoryNode, carried: boolean }[]} */
  const left = [{ node, carried: false }]
  while (left.length) {
    const { node: parent, carried } = /** @type {{ node: StoryNode, carried: boolean }} */ (left.pop())
    for (const kid of index.get(parent.id) ?? []) {
      let holds = carried
      if (kid.role === 'user' && typeof kid.prompt === 'string') {
        const swapped = swapArchive(kid.prompt, before, after, { loose: !node.compaction.at || !kid.createdAt || kid.createdAt > node.compaction.at })
        if (swapped !== null) {
          kid.prompt = swapped
          holds = true
        }
      }
      if (holds && kid.sdk?.sessionId) sessions.add(kid.sdk.sessionId)
      // What was written from a later compaction opened with that one's archive.
      if (!kid.compaction) left.push({ node: kid, carried: holds })
    }
  }
  return { before, after, sessions }
}

/** 撤销这次压缩. @param {Chat} chat @param {string} id @returns {boolean} whether a 记忆簿 the player edited since was kept */
export function dropCompaction(chat, id) {
  const node = compactedNode(chat, id)
  if (continuedAfter(node, childrenOf(chat, node.id))) throw httpError(409, msg`压缩之后已经接着写了，不能再撤销这次压缩`)
  if (node.compaction.imported) throw httpError(400, msg`这是导入的存档，没有原来的上下文可接，不能撤销`)
  const kept = retainEditedBook(node)
  delete (/** @type {StoryNode} */ (node).compaction)
  return kept
}

/**
 * Rewrite a message on the active path, e.g. to take something out of the
 * context. Shown and sent from now on; the turn's state and variables stay as
 * they were. A user message's recorded prompt (what was sent: the input plus
 * injected lore and preset text) has the old input swapped for the new one.
 * @param {Chat} chat
 * @param {string} id
 * @param {unknown} text
 * @param {object} [options]
 * @param {(input: string) => string} [options.sentInput] - input => the input as a turn sends it (the card's prompt-side regex, macros).
 * @returns what changed: { node, before, beforePrompt, behindCompaction, promptMissed }, promptMissed when
 *   the recorded prompt held the old input nowhere, so the model still reads it as it was.
 */
export function editMessage(chat, id, text, { sentInput = input => input } = {}) {
  const next = String(text ?? '').replace(/\r\n/g, '\n').trim()
  const path = activePath(chat)
  const index = path.findIndex(n => n.id === id)
  // A message with a picture may have no words.
  if (!next && !picturesOn(path[index]).length) throw httpError(400, msg`内容不能为空；整轮不要了可以用「回滚到这里」`)
  if (index < 0) throw httpError(404, msg`这条消息不在当前对话里`)
  const node = path[index]
  if (node.id === 'root' || node.compaction) throw httpError(400, msg`开场和剧情存档不能在这里改；存档用「查看 / 修改」`)
  const before = node.text
  const beforePrompt = node.prompt
  if (next === before) return { node, before, beforePrompt, unchanged: true }
  // Only its thinking came, and here are its words (one further back: its turn is not settled again).
  if (awaitsBody(node)) {
    const { truncated: _truncated, thoughtOnly: _thoughtOnly, ...api } = node.api
    node.api = api
  }
  node.text = next
  let promptMissed = false
  if (node.role === 'assistant') {
    // 模拟经营's marks go the same way: a reply settled with the venue on carries its board.
    node.display = displayText(storyText(next, node.game, node.sim), node.reasoningTags ?? [])
    // The stop written out of the reply is no stop.
    if (node.gate && !gateOf(next)) delete node.gate
    delete node.historyTrim
  } else if (typeof node.prompt === 'string') {
    const swapped = swapInput(node.prompt, sentInput(before), sentInput(next)) ?? swapInput(node.prompt, before, next)
    if (swapped === null) promptMissed = true
    else node.prompt = swapped
  }
  node.edited = { at: new Date().toISOString(), count: (node.edited?.count ?? 0) + 1 }
  // Context before the latest compaction is the recap, not these messages.
  const behindCompaction = path.slice(index + 1).some(n => n.compaction)
  return { node, before, beforePrompt, behindCompaction, promptMissed }
}

const INPUT_OPEN = '<玩家输入>\n'
const INPUT_CLOSE = '\n</玩家输入>'

/**
 * A turn's recorded prompt with the player's input swapped: the body of its
 * <玩家输入> block (found by the text that was sent, else the last such block)
 * and the preset's copy of it ({{lastUserMessage}} in <预设指令>), or, for a
 * prompt without that block, where the old text sits. null when it is in neither.
 * @param {string} prompt @param {string} before @param {string} next
 */
function swapInput(prompt, before, next) {
  let start = prompt.lastIndexOf(`${INPUT_OPEN}${before}${INPUT_CLOSE}`)
  let end = start < 0 ? -1 : start + INPUT_OPEN.length + before.length
  if (start < 0) {
    start = prompt.lastIndexOf(INPUT_OPEN)
    end = start < 0 ? -1 : prompt.indexOf(INPUT_CLOSE, start + INPUT_OPEN.length)
  }
  if (end < 0) {
    // Sent as pictures alone, with no words around them.
    if (!before && !prompt) return next
    const at = before ? prompt.indexOf(before) : -1
    return at < 0 ? null : prompt.slice(0, at) + next + prompt.slice(at + before.length)
  }
  const tail = prompt.slice(end).replace(/(<预设指令>\n)([\s\S]*?)(\n<\/预设指令>)/, (whole, open, body, close) => open + (before ? body.split(before).join(next) : body) + close)
  return prompt.slice(0, start + INPUT_OPEN.length) + next + tail
}

/**
 * A chapter of a book read before (chatView): its place in the path, its pictures and what was put on there, without its
 * text. Every chapter's in full made a long book megabytes to send at each one opened.
 */
const awayView = (/** @type {StoryNode} */ node) => ({
  id: node.id, parent: node.parent, role: node.role, text: node.role === 'user' ? node.text : '', raw: '', state: {},
  siblingIndex: 0, siblingCount: 1, siblingIds: [node.id],
  media: node.media?.images?.length ? node.media : undefined,
  wear: node.wear ?? undefined,
  artStyle: node.artStyle ?? undefined,
  imported: node.imported || undefined,
  chapter: node.chapter ?? undefined,
  createdAt: node.createdAt,
  away: true,
})

/** Which of a book's path come without their text: all but the opening, the chapter being read and the one right before it. @param {Chat} chat @param {StoryNode[]} path @returns {Set<StoryNode>} */
function awayIn(chat, path) {
  if (!chat.book?.at || path.at(-1)?.id !== chat.book.at) return new Set()
  const near = path.at(-3)?.chapter === /** @type {{ chapter: number }} */ (path.at(-1)).chapter - 1 ? 4 : 2
  return new Set(path.slice(1, -near))
}

/** Client view: the active path plus sibling counts for swipe controls. @param {Chat} chat */
export function chatView(chat) {
  const index = childIndex(chat)
  const active = readTo(chat, activePath(chat, index))
  const away = awayIn(chat, active)
  // A long game can have hundreds of summaries. All belong to this exact snapshot.
  const archiveId = archiveInForce(active)
  const path = active.filter(node => !node.deleted).map(node => {
    if (away.has(node)) return awayView(node)
    // Keep the public slots in order. Spreading a record mid-literal makes every
    // following property dynamic, even on thousands of floors with no game.
    const { game, sim, gate, check, battle, gameOps, simOps, auto } = projectRecord(node)
    // A book's chapters beside each other are no versions of one another.
    const siblings = node.parent && !chat.book ? (index.get(node.parent) ?? []).filter(kid => !kid.deleted) : [node]
    return {
      id: node.id,
      parent: node.parent,
      role: node.role,
      // `text` is ready to show; `raw` + `state` let the UI run the card's display regex and variable macros.
      text: node.role === 'user' ? node.text : node.display,
      raw: node.text,
      // A player's message: the variables before it, with what its turn's templates wrote.
      state: node.role === 'assistant' ? node.state ?? {} : applyWrites(chat.nodes[node.parent]?.state ?? {}, turnWritesOf(node)),
      game, sim, gate, check, battle, gameOps, simOps, auto,
      templateErrors: node.templateErrors?.length ? node.templateErrors : undefined,
      historyTrim: node.historyTrim ?? undefined,
      edited: node.edited ?? undefined,
      siblingIndex: siblings.findIndex(s => s.id === node.id),
      siblingCount: siblings.length,
      siblingIds: siblings.map(s => s.id),
      injected: node.injectedTitles ?? undefined,
      usage: node.usage ?? undefined,
      timing: node.timing ?? undefined,
      model: node.model ?? undefined,
      // The model name a provider answered with: relays that switch upstream show it here.
      served: node.api?.model ?? undefined,
      truncated: node.api?.truncated || undefined,
      // Cut off by this app itself being closed (engine.mjs recoverTurn), not upstream.
      closed: node.api?.closed || undefined,
      // 只有思考: 'end' or 'cap' while its text is still to be put in; `fromThought`: the text was at the end of the thinking.
      thoughtOnly: awaitsBody(node) ? node.api.thoughtOnly : undefined,
      fromThought: node.api?.fromThought || undefined,
      // Why the model says it stopped, as its API puts it.
      stop: node.api?.stop || undefined,
      // The output cap it ran into and where that came from; how many times it was written on by itself.
      cap: (node.api?.truncated === true || awaitsBody(node)) && /** @type {ReplyApi} */ (node.api).capFrom ? { tokens: /** @type {ReplyApi} */ (node.api).cap ?? 0, from: /** @type {ReplyApi} */ (node.api).capFrom } : undefined,
      more: node.api?.more || undefined,
      // 聊天发图: how many pictures of the history the model did not get.
      picturesLeft: node.api?.picturesLeft || undefined,
      // 插件请求钩子 (plans/53): who changed this turn's request or reply, a rescue's kind and round (transport-turn.mjs summary).
      transport: node.api?.transport || undefined,
      rescued: node.api?.rescued || undefined,
      // 联网: what the reply searched for and the pages it drew on.
      search: node.search ?? undefined,
      // 应用帮助: what the assistant looked up before this reply ({ op, target }).
      lookups: node.lookups?.length ? node.lookups : undefined,
      // 直连对话's tools: what the assistant did before this reply, and whether it changed files (to take back).
      steps: node.steps?.length ? node.steps.map(({ name, said, args, kept, ok, summary }) => ({ name, said, args, kept, ok, summary })) : undefined,
      fileRun: node.fileRun ?? undefined,
      fileUndone: node.fileUndone || undefined,
      // 剧本: the progress a reply made, a player message's own change to it (plot.mjs).
      plot: node.plot ?? undefined,
      plotSet: node.plotSet ?? undefined,
      // 显示思考过程: the model's own thinking before this reply (not part of the story, never sent back).
      reasoning: node.reasoning || undefined,
      // The reply's own thinking tags (a preset's custom reasoning format, plans/58): the page folds `raw` by them.
      reasoningTags: node.reasoningTags?.length ? node.reasoningTags : undefined,
      stateChanges: node.stateChanges ?? undefined,
      updateUnread: node.updateUnread || undefined,
      schemaProblem: node.schemaProblem || undefined,
      // 这轮变量没更新上 (turn-vars.mjs), and 修好 with whether it can still be taken back (the reply is as it left it).
      varIssues: node.varIssues?.length ? node.varIssues : undefined,
      varFix: node.varFix ? { at: node.varFix.at, changed: node.varFix.changed ?? [], count: node.varFix.count ?? 0, undo: Boolean(node.varFix.before) && node.varFix.text === node.text } : undefined,
      // What the card's own scripts said with this reply (their toastr, card-scripts.mjs).
      scriptNotes: node.scriptNotes?.length ? node.scriptNotes : undefined,
      globalWriteFailed: node.globalWriteFailed === true ? true : undefined,
      compaction: node.compaction ? compactionView(/** @type {StoryNode & { compaction: CompactionRecord }} */ (node), archiveId, index) : undefined,
      media: node.media?.images?.length ? node.media : undefined,
      // 换衣服: the player's own change here (wear.mjs), for the 立绘 on the stage.
      wear: node.wear ?? undefined,
      // 换画风 (plans/37): the player's own choice of the card's styles here ('*' the whole card, an entry id one person).
      artStyle: node.artStyle ?? undefined,
      // Brought in from SillyTavern (importSillyTavern): no model of ours wrote it.
      imported: node.imported || undefined,
      // 读小说: which of the book's chapters (0 on) this reply is.
      chapter: node.chapter ?? undefined,
      rewroteChoices: node.rewroteChoices ?? undefined,
      // 隐藏这一轮: on the reply, and on the player's message of the same round.
      hidden: node.hidden || undefined,
      // 直连对话: the files that came with the message (what is in them went to the model).
      files: node.files?.length ? node.files.map(({ name, kind, chars }) => ({ name, kind, chars })) : undefined,
      // 聊天发图: the pictures the player sent with it (chat-pictures.mjs).
      pictures: picturesOn(node).length ? picturesOn(node).map(({ file, w, h, off }) => ({ file, w, h, ...(off ? { off } : {}) })) : undefined,
      // 长期记忆: the 记忆簿 entries the turn brought back (on the player's message).
      recalled: node.recalledTitles?.length ? node.recalledTitles : undefined,
      // The plugins that chose them, by name (none: the app did).
      recalledBy: node.recalledBy?.length ? node.recalledBy : undefined,
      // The plugins that wrote or changed this message (plugin:<id>): its pages are theirs until trusted (专门复核 W1).
      pluginEdits: node.pluginEdits?.length ? node.pluginEdits : undefined,
      // What the player did in the card's picture, sent with this message (injections.mjs).
      acts: node.sentWith?.length ? sentActs(node) : undefined,
      createdAt: node.createdAt,
    }
  })
  path.forEach((/** @type {any} */ node, index) => {
    if (node.role === 'user' && /** @type {any} */ (path[index + 1])?.hidden) node.hidden = true
  })
  // A compaction in a deleted reply shows on the last reply before it that is still there (compactionAt).
  if (active.some(node => node.deleted && node.compaction)) {
    const shown = new Map(path.map(node => [node.id, node]))
    /** @type {any} */
    let last = null
    for (const node of active) {
      if (node.role === 'assistant' && shown.has(node.id)) last = shown.get(node.id)
      else if (node.compaction && last) last.compaction = compactionView(/** @type {StoryNode & { compaction: CompactionRecord }} */ (node), archiveId, index)
    }
  }
  const lastAssistant = active.findLast(n => n.role === 'assistant')
  const tip = active.at(-1)
  const blocked = compactBlock(chat, active, index)
  const sinceCompaction = turnsSinceCompaction(active)
  return {
    id: chat.id,
    cardId: chat.cardId,
    title: chat.title,
    names: chat.names,
    model: chat.model ?? null,
    // Its own 思考 for its replies ('off' or an effort), null following the provider and the settings.
    thinking: chat.thinking ?? null,
    webSearch: Boolean(chat.webSearch),
    // 群聊显示 (plans/27): the lines someone says drawn as bubbles with their faces. Only how it shows; the text is the same.
    group: Boolean(chat.group?.on),
    // 我的头像: this chat's own ('none': no picture), or null with its persona's.
    avatar: cleanAvatar(chat.avatar) || null,
    // 应用帮助 (直连对话): on unless turned off.
    appHelp: chat.appHelp !== false,
    presetId: chat.presetId ?? null,
    // 按角色定开局 turned back to the card's own: not read again when the chat is opened anew.
    ...(chat.startBy === 'card' ? { startBy: 'card' } : {}),
    // A fight in any branch, not only the one shown: the start cannot change after it (engine.mjs setStart).
    ...(Object.values(chat.nodes ?? {}).some(node => node?.battle) ? { fought: true } : {}),
    presetName: chat.presetName ?? null,
    // 隐藏楼层: the 只留最近 N 层 last used here (the panel opens on it); null, never.
    hideKeep: chat.hideKeep ?? null,
    // null: a chat from before 你的角色 and 文风 were lists, on their first item.
    personaId: chat.personaId ?? null,
    styleId: chat.styleId ?? null,
    createdAt: chat.createdAt,
    updatedAt: chat.updatedAt,
    path,
    // What the next turn follows: the latest reply, even one deleted (it is not in `path` then).
    replyTip: lastAssistant?.id ?? null,
    // What the player did in a card's picture since, not sent yet: it goes with their next message (injections.mjs).
    acts: waitingActs(chat, lastAssistant?.id ?? ''),
    folded: foldedTurns(chat, index, active),
    // Turns a manual compaction would fold into a summary; 0 when there is nothing worth it, and why
    // (compactBlock). Folded branches can be summarized without changing the book.
    compactable: !blocked ? sinceCompaction : 0,
    compactBlock: blocked,
    state: lastAssistant?.state ?? {},
    // The chat variables (Tavern Helper's chat scope, the templates' local scope), for the card's frames.
    frameVars: chat.frameVars ?? {},
    // The chat's own changes to the regex it runs (a card's script, web/shared/regex.js): the page draws with them too.
    ...(chat.regexChanges ? { regexChanges: chat.regexChanges } : {}),
    // The plugins that wrote this chat's variables (plugin:<id>): its cards' pages are theirs until trusted (专门复核 W1).
    ...(chat.pluginVars?.length ? { pluginVars: chat.pluginVars } : {}),
    // Its preset asks each reply for <choices>: the latest reply can have them written again (重写选项).
    asksChoices: asksChoices(chat),
    systemPromptChars: chat.systemPrompt.length + leadChars(chat),
    // What compaction cannot shrink (card, constant worldbook entries, preset): the page warns when it is most of the threshold.
    systemPromptTokens: estimateTokens(chat.systemPrompt) + estimateTokens(leadText(chat)),
    // 长期记忆: how many entries the 记忆簿 in force has.
    memoryFull: memoryOf(active)?.skipped,
    memoryEntries: memoryOf(active)?.entries.length ?? 0,
    // 剧情向导: the plan being followed, and whether it holds on this branch (guide-text.mjs); it rests while a 剧本 runs.
    guide: guideView(chat.guide, active, { held: Boolean(chat.plot?.copy && !chat.plot.paused) }),
    // 剧本: the chat's copy of the plot and where the story is on it (plot.mjs).
    plot: plotView(chat, active),
    // 读小说 (novel-vn.mjs): the book read here, and the chapter (its reply's id) being read.
    ...(chat.book ? { book: { cardId: chat.book.cardId, at: chat.book.at ?? null } } : {}),
  }
}

/**
 * 记忆簿 as the page shows it: the snapshot in force on the active path, each entry with the
 * player message of its first turn (to jump to), and up to where the latest compaction reaches.
 * @param {Chat} chat
 */
export function memoryView(chat) {
  const path = activePath(chat)
  const snapshot = memoryOf(path)
  let turn = path[0]?.compaction?.imported ? Number(path[0].compaction.turns) || 0 : 0
  /** @type {Record<number, string>} */
  const ids = {}
  for (const node of path) if (node.role === 'user') ids[++turn] = node.id
  const compacted = /** @type {{ compaction: CompactionRecord } | undefined} */ (path.findLast(node => node.compaction))
  const story = storyRevision(path)
  return {
    nodeId: /** @type {StoryNode} */ (path.at(-1)).id,
    storyRevision: story,
    baseRevision: revision(path, story),
    folded: !!childrenOf(chat, /** @type {StoryNode} */ (path.at(-1)).id).length,
    blocked: snapshot?.blocked ?? [],
    skipped: snapshot?.skipped ?? 0,
    max: MAX_ENTRIES,
    // How few 合并条目 can come to: pinned, edited and set-aside ones stay as they are.
    least: condensePlan(snapshot?.entries ?? [], 0).least,
    shortened: snapshot?.shortened,
    history: historyOf(path).reverse().map(({ opId, changes, count, actor, plugin }) => {
      const change = changes?.[0]
      const prev = change?.before
      const current = snapshot?.entries.find(e => e.id === change?.id)
      const action = !current ? 'delete' : !prev ? 'add' : !!prev.pinned !== !!current.pinned ? (current.pinned ? 'pin' : 'unpin') : 'edit'
      return {
        opId, count, actor, action, oversized: !changes, ...(plugin ? { plugin } : {}),
        title: prev?.title ?? change?.block?.title ?? current?.title,
        available: canUndoMemory(snapshot, { opId, changes }),
      }
    }),
    entries: (snapshot?.entries ?? []).map(entry => ({ ...entry, sourceId: ids[/** @type {number} */ (entry.from)] ?? null })),
    turns: snapshot?.turns ?? 0,
    at: snapshot?.at ?? null,
    by: snapshot?.by ?? null,
    model: snapshot?.model ?? null,
    // The preset's 记忆要求 its last note was written by (plans/57), or null.
    ask: snapshot?.ask ?? null,
    storyTurns: turn,
    compactedTurns: Number(compacted?.compaction.turns) || 0,
  }
}

/** @param {Chat} chat @param {any} body what the page sent */
export function saveMemory(chat, body) {
  const path = activePath(chat)
  const tip = path.at(-1)
  if (!Array.isArray(body?.ops)) throw httpError(400, msg`记忆条目格式无效`)
  if (tip?.role !== 'assistant' || childrenOf(chat, tip.id).length) throw httpError(409, msg`请先恢复后面的回合，或接着写一轮再改记忆`)
  // Validate the stamped result without changing the live tip on failure. (Its `memory` is read only once written.)
  const draft = /** @type {(RootNode | ReplyNode) & { memory: MemorySnapshot }} */ ({ ...tip })
  writeMemory([...path.slice(0, -1), draft], body)
  if (draft.memory === tip.memory) return
  const op = body.ops[0]
  if (op.type === 'add' || op.type === 'edit') {
    const saved = draft.memory.entries.find((/** @type {MemoryEntry} */ e) => e.lastOp === draft.memory.lastOp)
    if (saved && (Buffer.byteLength(JSON.stringify(saved)) > 4096 ||
        saved.text !== String(op.entry.text).trim() || saved.title !== String(op.entry.title).trim())) {
      throw httpError(400, msg`记忆过长，请精简后保存（标题 40 字、正文 600 字、整条 4 KiB）`)
    }
  }
  Object.assign(tip, draft)
}

/** @param {unknown} raw @returns {MemoryEntry[]} */
function importedMemory(raw) {
  /** @type {MemoryEntry[]} */
  const entries = []
  const ids = new Set()
  for (const item of Array.isArray(raw) ? raw : []) {
    const entry = cleanEntry(item, { archive: true })
    if (!entry) continue
    if (ids.has(entry.id)) entry.id = newId()
    ids.add(entry.id)
    entries.push({ ...entry, source: 'import' })
  }
  if (entries.length > MAX_ENTRIES) throw httpError(400, msg`存档中的记忆超过 ${MAX_ENTRIES} 条，请先精简再导入`)
  return entries
}

/** What the lists show of a chat. @param {Chat} chat */
export function chatSummary(chat) {
  const turns = Object.values(chat.nodes).filter(n => n.role === 'user').length
  const last = readTo(chat, activePath(chat)).filter(node => !node.deleted).at(-1)
  return {
    id: chat.id,
    cardId: chat.cardId,
    title: chat.title,
    updatedAt: chat.updatedAt,
    turns,
    preview: (last?.role === 'user' ? last.text : markSpeakers(last?.display ?? '')).slice(0, 80),
    // What it is on, for who asks before one of them goes (server/workshop/in-use.mjs).
    presetId: chat.presetId ?? null,
    personaId: chat.personaId ?? null,
    styleId: chat.styleId ?? null,
    bookIds: Array.isArray(chat.bookIds) ? chat.bookIds : [],
    // 剧本: the one it plays (the card's 剧本 window says which chats are on which).
    ...(chat.plot?.copy ? { plot: { id: chat.plot.copy.id, name: chat.plot.copy.name } } : {}),
  }
}

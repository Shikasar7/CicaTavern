// What a card's own HTML (its message frames, web/compat.js) may read and write
// besides the story turns, in Tavern Helper's terms:
//   - the chat's card-kept variables (Tavern Helper's chat variables);
//   - the books this chat uses, as Tavern Helper's worldbook entries; a card's
//     changes are kept on the chat (`bookOverlay`), never on the book itself, so
//     the card's other chats and its export stay as they were; a book it makes
//     is the chat's too (`chatBooks`);
//   - the app's own MVU parser (Mvu.parseMessage);
//   - the prompt for a model call the card makes without the chat's history (generateRaw).
import { applyStateUpdates } from './state.mjs'
import { emptyBook, inPrefix, normalizeBook } from './worldbook.mjs'
import { httpError } from './store.mjs'
import { msg } from './i18n.mjs'

// SillyTavern's numbers for an entry's position, role and secondary-key logic, by Tavern Helper's names.
const POSITIONS = ['before_character_definition', 'after_character_definition', 'before_author_note', 'after_author_note', 'at_depth', 'before_example_messages', 'after_example_messages', 'outlet']
const ROLES = ['system', 'user', 'assistant']
const LOGICS = ['and_any', 'not_all', 'not_any', 'and_all']
// What a card may keep in chat variables, at most.
const FRAME_VARS_MAX = 200_000
// The books a card may make in one chat, at most.
const CHAT_BOOKS_MAX = 20

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const keyText = key => (typeof key === 'string' ? key : String(key ?? ''))

/** An entry as Tavern Helper's getWorldbook gives it. */
export function thEntry(entry, index = 0) {
  const extra = entry.extra ?? {}
  const uid = /^\d+$/.test(entry.uid) ? Number(entry.uid) : index
  return {
    uid,
    name: entry.comment,
    enabled: entry.enabled !== false,
    strategy: {
      type: entry.constant ? 'constant' : 'selective',
      keys: [...(entry.keys ?? [])],
      keys_secondary: { logic: LOGICS[entry.selectiveLogic] ?? 'and_any', keys: [...(entry.secondaryKeys ?? [])] },
      scan_depth: Number.isFinite(extra.scanDepth) ? extra.scanDepth : 'same_as_global',
    },
    position: {
      type: POSITIONS[entry.position] ?? 'before_character_definition',
      role: ROLES[extra.role] ?? 'system',
      depth: Number.isFinite(extra.depth) ? extra.depth : 4,
      order: entry.order ?? 100,
    },
    content: entry.content ?? '',
    probability: entry.probability ?? 100,
    recursion: { prevent_incoming: extra.excludeRecursion === true, prevent_outgoing: extra.preventRecursion === true, delay_until: extra.delayUntilRecursion || null },
    effect: { sticky: extra.sticky ?? null, cooldown: extra.cooldown ?? null, delay: extra.delay ?? null },
  }
}

const deepMerge = (base, change) => {
  const out = { ...base }
  for (const [key, value] of Object.entries(change ?? {})) out[key] = isObject(value) && isObject(out[key]) ? deepMerge(out[key], value) : value
  return out
}

/**
 * A Tavern Helper entry (whole or partial) back to this app's entry: over `base`
 * when the card changed one it read, keeping what this app keeps beside the
 * fields Tavern Helper has (group, depth…); read the way an imported book is.
 * One handed back as it was read is `base` itself: not all of it can be told in
 * Tavern Helper's terms (whether its secondary keys and its probability count).
 */
export function entryFromTh(change, base = null, uid = '0') {
  const was = base && thEntry(base)
  const same = key => Boolean(was) && JSON.stringify(key(was)) === JSON.stringify(key(th))
  const th = deepMerge(was ?? thEntry({ uid, comment: '', content: '', keys: [], secondaryKeys: [], selectiveLogic: 0, constant: false, enabled: true, order: 100, position: 0, probability: 100 }), change)
  if (same(({ uid: _uid, ...entry }) => entry)) return base
  const raw = {
    uid: String(th.uid ?? uid),
    comment: String(th.name ?? ''),
    key: (th.strategy?.keys ?? []).map(keyText),
    keysecondary: (th.strategy?.keys_secondary?.keys ?? []).map(keyText),
    selective: same(entry => entry.strategy?.keys_secondary) ? base.selective : true,
    selectiveLogic: Math.max(0, LOGICS.indexOf(th.strategy?.keys_secondary?.logic)),
    // A new entry with neither a type nor keywords is always there, as Tavern Helper makes it: by keywords it never would be.
    constant: th.strategy?.type === 'constant' || (!base && !change?.strategy?.type && !change?.strategy?.keys?.length),
    disable: th.enabled === false,
    order: Number(th.position?.order ?? 100),
    position: Math.max(0, POSITIONS.indexOf(th.position?.type)),
    probability: Number(th.probability ?? 100),
    useProbability: same(entry => entry.probability) ? base.useProbability : Number(th.probability ?? 100) < 100,
    content: String(th.content ?? ''),
    caseSensitive: base?.caseSensitive ?? false,
    matchWholeWords: base?.wholeWords ?? false,
    depth: Number(th.position?.depth ?? 4),
    role: Math.max(0, ROLES.indexOf(th.position?.role)),
    ...(Number.isFinite(th.strategy?.scan_depth) ? { scanDepth: th.strategy.scan_depth } : {}),
    excludeRecursion: th.recursion?.prevent_incoming === true,
    preventRecursion: th.recursion?.prevent_outgoing === true,
    delayUntilRecursion: th.recursion?.delay_until || false,
    sticky: th.effect?.sticky ?? null,
    cooldown: th.effect?.cooldown ?? null,
    delay: th.effect?.delay ?? null,
  }
  const [entry] = normalizeBook({ entries: [raw] }, 'x', { standalone: true }).entries
  if (!base?.extra) return entry
  const extra = { ...base.extra, ...entry.extra }
  // 'same_as_global' is no number: the one it had goes.
  if (!Number.isFinite(th.strategy?.scan_depth)) delete extra.scanDepth
  return { ...entry, extra }
}

/** The books a card made in this chat. Each is empty as stored: its entries are the chat's changes to it, as with any other book. */
export const chatBooks = chat => (Array.isArray(chat?.chatBooks) ? chat.chatBooks : [])

/**
 * A card makes a book (Tavern Helper createWorldbook, createLorebook): for this chat only, and in use at once.
 * @param books - the books the chat has by name.
 * @returns whether it was made: false when the chat has a book of that name, as Tavern Helper answers.
 */
export function createChatBook(chat, name, books) {
  if (typeof name !== 'string' || !name.trim()) throw httpError(400, msg`世界书要有名字`)
  const book = emptyBook(name)
  if (books.some(b => b.name === book.name)) return false
  if (chatBooks(chat).length >= CHAT_BOOKS_MAX) throw httpError(400, msg`这个对话的卡新建的世界书太多了（最多 ${CHAT_BOOKS_MAX} 本）`)
  chat.chatBooks = [...chatBooks(chat), { ...book, id: `chat-${book.id}` }]
  return true
}

/** The name of the chat's own worldbook (Tavern Helper getChatWorldbookName): the one bound to it, while the chat still reads it; '' for none. */
export const boundBookOf = (chat, books) => (chat?.boundBook && [...books, ...chatBooks(chat)].some(b => b.name === chat.boundBook) ? chat.boundBook : '')

/**
 * Tavern Helper's rebindChatWorldbook / setChatLorebook: one of the books the chat reads becomes its chat book, or none
 * (`base` null). Nothing in the prompt changes: a book bound twice is read once there, and it is read here already.
 * @returns whether that changed anything.
 */
export function bindChatBook(chat, base) {
  const name = base?.name ?? ''
  if ((chat.boundBook ?? '') === name) return false
  if (name) chat.boundBook = name
  else delete chat.boundBook
  return true
}

/**
 * Tavern Helper's getOrCreateChatWorldbook: the book bound to this chat, or a new one made for it and bound.
 * @param name - what a new one is called; as Tavern Helper, "Chat_Book_<the chat>" without. One the card made in this
 *   chat before is bound as it is; another book's name is refused, as there.
 * @returns { name, created }
 */
export function chatBookFor(chat, name, books) {
  const bound = boundBookOf(chat, books)
  if (bound) return { name: bound, created: false }
  const wanted = emptyBook(typeof name === 'string' && name.trim() ? name : `Chat Book ${chat.id}`.replace(/[^a-z0-9]/gi, '_').replace(/_{2,}/g, '_').slice(0, 64)).name
  const created = createChatBook(chat, wanted, [...books, ...chatBooks(chat)])
  if (!created && !chatBooks(chat).some(b => b.name === wanted)) throw httpError(409, msg`已经有一本叫「${wanted}」的世界书了，给对话世界书换个名字`)
  bindChatBook(chat, { name: wanted })
  return { name: wanted, created }
}

/** The books with this chat's own changes (what its card's HTML wrote) on top. */
export function withChatChanges(books, chat) {
  const overlay = chat?.bookOverlay
  if (!isObject(overlay)) return books
  return books.map(book => {
    const changes = overlay[book.id]
    if (!isObject(changes)) return book
    const kept = book.entries.filter(e => changes[e.uid] !== null).map(e => changes[e.uid] ?? e)
    const known = new Set(book.entries.map(e => e.uid))
    const added = Object.entries(changes).filter(([uid, e]) => e && !known.has(uid)).map(([, e]) => e)
    return { ...book, entries: [...kept, ...added] }
  })
}

/**
 * The names a card sees: its own book, the books mounted on it, the global ones, the ones it made in this chat.
 * @param books - booksForCard: the card's own first (id card-<id>).
 */
export function bookNames(books, card, globalIds = [], chat = null) {
  const own = books.find(b => b.id === `card-${card.id}`)
  const named = ids => books.filter(b => ids.includes(b.id)).map(b => b.name)
  return { own: own?.name ?? '', mounted: named(card.worldbookIds ?? []), global: named(globalIds), chat: chatBooks(chat).map(b => b.name), bound: boundBookOf(chat, books) }
}

/** The book a card means by `name` ('' = its own); its own, then mounted, then global. */
export function bookByName(books, name, card) {
  const wanted = String(name ?? '').trim()
  const own = books.find(b => b.id === `card-${card.id}`)
  if (!wanted) return own ?? null
  return books.find(b => b.name === wanted) ?? null
}

/** Tavern Helper entries (whole or partial) as this app's, each over the one of its uid in `current`; one without a uid gets the next free one. */
export function entriesFromTh(entries, current = []) {
  if (!Array.isArray(entries)) throw httpError(400, msg`世界书条目要是列表`)
  if (entries.length > 2000) throw httpError(400, msg`条目太多`)
  const before = new Map(current.map(e => [e.uid, e]))
  let next = current.reduce((max, e) => Math.max(max, Number(e.uid) || 0), -1) + 1
  const seen = new Set()
  return entries.filter(isObject).map(change => {
    let uid = change.uid !== undefined && change.uid !== null ? String(change.uid) : String(next++)
    while (seen.has(uid)) uid = String(next++)
    seen.add(uid)
    return entryFromTh({ ...change, uid: Number(uid) }, before.get(uid) ?? null, uid)
  })
}

/** What of these entries the frozen prefix holds, to compare. */
export const prefixEntries = list => JSON.stringify(list.filter(inPrefix).map(e => [e.uid, e.comment, e.content, e.order, e.position]))

/**
 * A card replaced a book's entries (Tavern Helper replaceWorldbook): stored as
 * this chat's changes against the book. `prefix`: an entry in the frozen prefix
 * changed, so the chat's prompt is rebuilt.
 * @param base - the book as saved (without this chat's changes).
 */
export function writeChatBook(chat, base, entries) {
  const [current] = withChatChanges([base], chat)
  const written = entriesFromTh(entries, current.entries)
  const seen = new Set(written.map(entry => entry.uid))
  const saved = new Map(base.entries.map(e => [e.uid, e]))
  const changes = {}
  // Changed as the card sees an entry; one it only read back stays the book's own.
  const seenAs = entry => JSON.stringify(thEntry(entry))
  for (const entry of written) {
    const was = saved.get(entry.uid)
    if (!was || seenAs(was) !== seenAs(entry)) changes[entry.uid] = entry
  }
  for (const entry of base.entries) if (!seen.has(entry.uid)) changes[entry.uid] = null
  const overlay = { ...(isObject(chat.bookOverlay) ? chat.bookOverlay : {}) }
  if (Object.keys(changes).length) overlay[base.id] = changes
  else delete overlay[base.id]
  chat.bookOverlay = overlay
  const [after] = withChatChanges([base], chat)
  return { entries: after.entries.map(thEntry), prefix: prefixEntries(current.entries) !== prefixEntries(after.entries) }
}

/** What a card keeps in chat variables (Tavern Helper `{ type: 'chat' }`), checked and capped. */
export function setFrameVars(chat, value) {
  if (!isObject(value)) throw httpError(400, msg`变量必须是 JSON 对象`)
  if (JSON.stringify(value).length > FRAME_VARS_MAX) throw httpError(400, msg`界面保存的变量太大`)
  chat.frameVars = value
  return chat
}

/** Mvu.parseMessage: the update commands in `text` applied to `state`; nothing is saved. */
export function parseUpdates(state, text) {
  return applyStateUpdates(isObject(state) ? state : {}, String(text ?? '')).state
}

/**
 * generateRaw: the prompt a card lays out itself. Its ordered prompts are
 * messages of their own or Tavern Helper's placeholders, filled from the card,
 * the player, the story so far and the card's `overrides`.
 * @param history - the story so far as [{ role, content }], newest last.
 */
export function rawRequest({ card, persona, history = [], config = {} }) {
  const overrides = isObject(config.overrides) ? config.overrides : {}
  const recent = Number.isInteger(config.max_chat_history) && config.max_chat_history >= 0 ? history.slice(history.length - config.max_chat_history) : history
  const fill = {
    world_info_before: '',
    world_info_after: '',
    persona_description: persona?.description ?? '',
    char_description: card.description ?? '',
    char_personality: card.personality ?? '',
    scenario: card.scenario ?? '',
    dialogue_examples: card.mesExample ?? '',
  }
  const items = Array.isArray(config.ordered_prompts) && config.ordered_prompts.length
    ? config.ordered_prompts
    : ['char_description', 'char_personality', 'scenario', 'chat_history', 'user_input']
  const out = []
  const push = (role, content) => {
    const text = String(content ?? '').trim()
    if (!text) return
    const last = out.at(-1)
    if (last && last.role === role) last.content += `\n\n${text}`
    else out.push({ role, content: text })
  }
  for (const item of items) {
    if (typeof item === 'string') {
      if (item === 'chat_history') {
        if (typeof overrides.chat_history === 'string') push('user', overrides.chat_history)
        else for (const m of recent) push(m.role, m.content)
      } else if (item === 'user_input') push('user', typeof overrides.user_input === 'string' ? overrides.user_input : config.user_input)
      else if (item in fill) push('system', typeof overrides[item] === 'string' ? overrides[item] : fill[item])
    } else if (isObject(item)) push(item.role === 'assistant' ? 'assistant' : item.role === 'user' ? 'user' : 'system', item.content)
  }
  // The system parts lead; any later ones are read as the player's text, which every model accepts.
  const lead = []
  while (out[0]?.role === 'system') lead.push(out.shift().content)
  const messages = out.map(m => (m.role === 'system' ? { role: 'user', content: m.content } : m))
  if (!messages.length || messages.at(-1).role !== 'user') messages.push({ role: 'user', content: typeof config.user_input === 'string' && config.user_input.trim() ? config.user_input : '继续。' })
  return { system: lead.join('\n\n'), messages }
}

/** `/setentryfield`'s field names for a Tavern Helper entry change. */
export function fieldChange(field, value) {
  const text = String(value ?? '')
  const list = () => text.split(/[,，]/).map(k => k.trim()).filter(Boolean)
  switch (String(field || 'content')) {
    case 'content': return { content: text }
    case 'comment': return { name: text }
    case 'key': case 'keys': return { strategy: { keys: list() } }
    case 'keysecondary': return { strategy: { keys_secondary: { keys: list() } } }
    case 'disable': return { enabled: !/^(1|true|on|yes)$/i.test(text) }
    case 'constant': return { strategy: { type: /^(1|true|on|yes)$/i.test(text) ? 'constant' : 'selective' } }
    case 'order': return { position: { order: Number(text) || 0 } }
    case 'probability': return { probability: Number(text) || 0 }
    default: throw httpError(400, msg`不支持修改条目的「${field}」`)
  }
}


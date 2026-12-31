// @ts-check
// SillyTavern chats (.jsonl): a header line (the player's and the character's
// names, the chat's metadata), then one line per message. Read here into
// messages that alternate player and reply; chats.mjs importSillyTavern turns
// them into a chat. A reply's swipes are its versions; the variables a
// message carries (MVU keeps them under stat_data, one set per swipe) are that
// version's state. A round hidden there (/hide: the player's line and the reply
// both is_system) comes in hidden; other hidden and system messages were never
// sent to the model, so they stay out. The reasoning SillyTavern keeps beside a
// reply (extra.reasoning, one per swipe in swipe_info) comes with its version.
// The chat's own variables (chat_metadata.variables) come too.
// writeSillyTavernChat is the other way: chats.mjs exportSillyTavern's messages
// as a file SillyTavern imports, that reads back here as the same chat.
import { httpError } from './store.mjs'
import { msg } from './i18n.mjs'

const isPlainObject = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value)

// SillyTavern's own date format: "August 4, 2026 4:35am".
const ST_DATE = /^([A-Za-z]+ \d{1,2}, \d{4}) (\d{1,2}):(\d{2})(?::(\d{2}))?\s*(am|pm)$/i

/** A message's date as an ISO string: SillyTavern's own format, an ISO string or epoch ms; null when unreadable. */
export function dateOf(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return new Date(value).toISOString()
  if (typeof value !== 'string' || !value.trim()) return null
  const own = ST_DATE.exec(value.trim())
  if (own) {
    const hour = (Number(own[2]) % 12) + (own[5].toLowerCase() === 'pm' ? 12 : 0)
    const date = new Date(`${own[1]} ${hour}:${own[3]}:${own[4] ?? '00'}`)
    return Number.isNaN(date.getTime()) ? null : date.toISOString()
  }
  const parsed = Date.parse(value)
  return Number.isNaN(parsed) ? null : new Date(parsed).toISOString()
}

/** The variables one version of a message carries (MVU's stat_data when there is one), or null. */
function variablesOf(message, index, selected) {
  const all = message.variables
  const value = Array.isArray(all) ? all[index] : index === selected ? all : null
  if (!isPlainObject(value)) return null
  if (isPlainObject(value.stat_data)) return value.stat_data
  return Object.keys(value).length ? value : null
}

/** The model's own thinking beside one version of a reply, or ''. */
function reasoningOf(message, index, selected) {
  const kept = index === selected ? message.extra?.reasoning ?? message.swipe_info?.[index]?.extra?.reasoning : message.swipe_info?.[index]?.extra?.reasoning
  return typeof kept === 'string' ? kept.trim() : ''
}

/**
 * The text of a SillyTavern chat file → { userName, characterName, messages }.
 * Each message is { role: 'user'|'assistant', selected, versions: [{ text, state, at, reasoning? }] };
 * roles alternate (two in a row become one), the first may be either.
 */
export function readSillyTavernChat(text) {
  const rows = []
  for (const line of String(text ?? '').split(/\r?\n/)) {
    if (!line.trim()) continue
    try {
      rows.push(JSON.parse(line))
    } catch {
      throw httpError(400, msg`这不是 SillyTavern 的对话记录（.jsonl）`)
    }
  }
  const header = rows.find(row => isPlainObject(row) && typeof row.mes !== 'string' && ('chat_metadata' in row || 'user_name' in row || 'character_name' in row))
  const said = rows.filter(row => isPlainObject(row) && typeof row.mes === 'string')
  // Hidden with /hide (is_system, no type of SillyTavern's own notes): a player's line and the reply after it, kept as a hidden round.
  const hiddenRow = row => Boolean(row?.is_system) && !row.extra?.type
  const hiddenPair = new Set()
  said.forEach((row, i) => {
    const next = said[i + 1]
    if (row.is_user && hiddenRow(row) && next && !next.is_user && hiddenRow(next)) hiddenPair.add(row).add(next)
  })
  const messages = []
  for (const row of said) {
    if (row.is_system && !hiddenPair.has(row)) continue
    const hidden = hiddenPair.has(row)
    const role = row.is_user ? 'user' : 'assistant'
    const swipes = role === 'assistant' && Array.isArray(row.swipes) && row.swipes.length > 1 ? row.swipes.map(swipe => String(swipe ?? '')) : [row.mes]
    const selected = swipes.length > 1 ? Math.min(Math.max(0, Math.trunc(Number(row.swipe_id)) || 0), swipes.length - 1) : 0
    const at = dateOf(row.send_date)
    const versions = swipes.map((swipe, i) => {
      const reasoning = role === 'assistant' ? reasoningOf(row, i, selected) : ''
      return {
        // The chosen swipe is what the message shows (an edit may have changed only mes).
        text: i === selected ? row.mes : swipe,
        state: variablesOf(row, i, selected),
        at: dateOf(row.swipe_info?.[i]?.send_date) ?? at,
        ...(reasoning ? { reasoning } : {}),
      }
    })
    let last = messages.at(-1)
    // A hidden round and a line that is not hidden never become one turn (the release check on 7dbcef5: [player, hidden]
    // [reply, hidden][another reply, not hidden], a group chat's or one with lines deleted, made the hidden round seen and
    // sent to the model): the other side put between them, empty, so each keeps what it was.
    if (last?.role === role && Boolean(last.hidden) !== hidden) {
      messages.push({ role: role === 'user' ? 'assistant' : 'user', selected: 0, versions: [{ text: '', state: null, at }] })
      last = messages.at(-1)
    }
    if (last?.role === role) {
      // Two in a row (several player lines, a reply continued in a new message): one turn, hidden only when both were.
      const before = last.versions[last.selected]
      const both = Boolean(last.hidden) && hidden
      if (role === 'user') {
        before.text = `${before.text}\n\n${versions[0].text}`
        if (!both) delete last.hidden
      } else messages[messages.length - 1] = { role, selected, versions: versions.map(version => {
        const reasoning = [before.reasoning, version.reasoning].filter(Boolean).join('\n\n')
        return { ...version, text: `${before.text}\n\n${version.text}`, state: version.state ?? before.state, ...(reasoning ? { reasoning } : {}) }
      }), ...(both ? { hidden: true } : {}) }
      continue
    }
    messages.push({ role, selected, versions, ...(hidden ? { hidden: true } : {}) })
  }
  if (!messages.length) throw httpError(400, msg`这个文件里没有对话消息`)
  // Newer SillyTavern writes "unused" in the header; the names are on the messages.
  const name = value => (typeof value === 'string' && value.trim() !== 'unused' ? value.trim() : '')
  const spoken = isUser => name(rows.find(row => isPlainObject(row) && typeof row.mes === 'string' && !row.is_system && Boolean(row.is_user) === isUser)?.name)
  const chatVars = isPlainObject(header?.chat_metadata?.variables) ? header.chat_metadata.variables : {}
  return { userName: name(header?.user_name) || spoken(true), characterName: name(header?.character_name) || spoken(false), chatVars, messages }
}

/** SillyTavern's date in a chat file's name and header (humanizedDateTime, local time): "2026-08-04@04h35m41s023ms". */
export function humanizedDate(value = Date.now()) {
  const date = new Date(value)
  const pad = (n, width = 2) => String(n).padStart(width, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}@${pad(date.getHours())}h${pad(date.getMinutes())}m${pad(date.getSeconds())}s${pad(date.getMilliseconds(), 3)}ms`
}

/** A message's date as SillyTavern writes it now (ISO 8601); an unreadable one is `fallback`. */
const isoOf = (value, fallback) => {
  const time = Date.parse(value ?? '')
  return Number.isNaN(time) ? fallback : new Date(time).toISOString()
}

/**
 * Messages as readSillyTavernChat gives them → the text of a SillyTavern chat file (.jsonl).
 * `messages`: { role, selected, hidden?, versions: [{ text, state, at, reasoning?, model? }] }; a player's line has one version.
 * A reply's versions are its swipes; each version's variables go beside it as MVU keeps them
 * ({ stat_data, initialized_lorebooks } per swipe: the books listed are not set up again from their [InitVar]).
 * A hidden round is is_system, as SillyTavern's /hide leaves it. `chatVars`: the chat's own variables. `world`: the name of
 * the lorebook bound to the chat, for SillyTavern to read it once it has one of that name.
 */
export function writeSillyTavernChat({ userName, characterName, createdAt, chatVars = {}, books = [], world = '', messages }) {
  const now = new Date().toISOString()
  const initialized = Object.fromEntries([...new Set(books.filter(Boolean))].map(name => [name, []]))
  const mvu = state => (isPlainObject(state) && Object.keys(state).length ? { stat_data: state, initialized_lorebooks: initialized } : {})
  const header = {
    user_name: userName,
    character_name: characterName,
    create_date: humanizedDate(isoOf(createdAt, now)),
    chat_metadata: { ...(isPlainObject(chatVars) && Object.keys(chatVars).length ? { variables: chatVars } : {}), ...(world ? { world_info: world } : {}) },
  }
  const lines = messages.map(message => {
    const chosen = message.versions[message.selected] ?? message.versions[0]
    const sendDate = isoOf(chosen.at, now)
    const base = { name: message.role === 'user' ? userName : characterName, is_user: message.role === 'user', is_system: Boolean(message.hidden), send_date: sendDate, mes: chosen.text }
    if (message.role === 'user') return { ...base, extra: {} }
    const extraOf = version => ({ ...(version.model ? { model: version.model } : {}), ...(version.reasoning ? { reasoning: version.reasoning } : {}) })
    const variables = message.versions.map(version => mvu(version.state))
    return {
      ...base,
      extra: extraOf(chosen),
      swipe_id: message.versions.indexOf(chosen),
      swipes: message.versions.map(version => version.text),
      swipe_info: message.versions.map(version => ({ send_date: isoOf(version.at, sendDate), extra: extraOf(version) })),
      ...(variables.some(set => set.stat_data) ? { variables } : {}),
    }
  })
  return [header, ...lines].map(row => JSON.stringify(row)).join('\n')
}

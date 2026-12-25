// 卡片界面权限: what a card's own interface (the HTML it draws in replies) may do
// without a click from the player, asked once per card and kept in this browser:
// send what is in the input box as a turn ('send'), call the model ('generate'),
// and reach an address through the app ('relay', per address; 'local' once more
// for one on this computer or the local network). A no is kept as a yes is, so a
// card cannot ask again and again; both are changed in the card's menu
// (web/card-permissions.js).

import { GRANT_KINDS } from './abilities.js'

export const PERMISSIONS_KEY = 'agent-tavern:frame-permissions'
// Before: the cards allowed to call the model, and per card the addresses allowed (a no lasted until a reload).
const OLD_GENERATE = 'agent-tavern:frame-generate'
const OLD_RELAY = 'agent-tavern:frame-relay'
const OLD_LOCAL = 'agent-tavern:frame-relay-local'

const DECISIONS = new Set(['allow', 'deny'])
// Kept one per address; `play` (a plugin doing on a card's game what cannot be taken back, plans/81) one per card's id.
const PER_ADDRESS = new Set(['relay', 'local', 'play'])
// The answers kept one per card (or preset), as the abilities table names them (abilities.js `grant`): send, generate (an
// ability's `model`), preset (a card from the workshop changing the chat's preset, 专门复核 W2: '' asks each time, allow
// is 「这张卡以后都允许」). Nothing else is kept.
const ONE_ANSWER = new Set(GRANT_KINDS.filter(kind => !PER_ADDRESS.has(kind)))
// A plugin's abilities the player turned off (abilities.js pluginNow). Kept with its answers, not in its record: an older
// app drops what it does not know of a record, and passes the answers on as they are. An empty list is kept too: it
// says the player turned everything back on, which none at all (an older app rewrote the answers) does not.
const CODE = /^\w{1,40}$/
const OFF_MOST = 64
const isObject = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value)

/** One card's (or preset's, or plugin's) answers, only what this file writes: { send, generate, relay: { [origin]: decision }, local: { … }, off: [ability] }. */
export function cleanEntry(entry) {
  if (!isObject(entry)) return {}
  const kept = {}
  for (const kind of ONE_ANSWER) if (DECISIONS.has(entry[kind])) kept[kind] = entry[kind]
  for (const kind of PER_ADDRESS) {
    if (!isObject(entry[kind])) continue
    const origins = Object.fromEntries(Object.entries(entry[kind]).filter(([origin, decision]) => origin.length <= 300 && DECISIONS.has(decision)).slice(0, 200))
    if (Object.keys(origins).length) kept[kind] = origins
  }
  if (Array.isArray(entry.off)) kept.off = [...new Set(entry.off.filter(code => typeof code === 'string' && CODE.test(code)))].slice(0, OFF_MOST)
  return kept
}

/** `entry` with one ability of a plugin's turned off, or on again. */
export function switchEntry(entry, code, on) {
  const { off = [], ...rest } = cleanEntry(entry)
  return cleanEntry({ ...rest, off: on ? off.filter(one => one !== code) : [...off, code] })
}

/** Only what this file writes: { [cardId]: entry }. */
function clean(all) {
  const out = {}
  if (!isObject(all)) return out
  for (const [cardId, entry] of Object.entries(all)) {
    const kept = cleanEntry(entry)
    if (Object.keys(kept).length) out[cardId] = kept
  }
  return out
}

/**
 * `entry` with one answer kept; null forgets it (asked again next time). A changed answer for an address forgets its
 * 'local' one too, so the question about this computer or the local network comes again.
 */
export function decideEntry(entry, kind, decision, origin) {
  const next = { ...entry }
  const value = DECISIONS.has(decision) ? decision : null
  if (PER_ADDRESS.has(kind)) {
    if (typeof origin !== 'string' || !origin) return cleanEntry(next)
    const origins = { ...next[kind] }
    if (value) origins[origin] = value
    else delete origins[origin]
    next[kind] = origins
    if (kind === 'relay' && next.local) {
      next.local = { ...next.local }
      delete next.local[origin]
    }
  } else if (ONE_ANSWER.has(kind)) {
    if (value) next[kind] = value
    else delete next[kind]
  }
  return cleanEntry(next)
}

/** 'allow', 'deny', or undefined: `entry`'s answer for `kind` (and `origin`, for 'relay' and 'local'). */
export function entryDecision(entry, kind, origin) {
  return PER_ADDRESS.has(kind) ? entry?.[kind]?.[origin] : entry?.[kind]
}

/**
 * @param storage - localStorage, or anything with getItem / setItem / removeItem. It may be missing or throw
 *   (private mode, blocked site data): the answers then last until the page is closed.
 */
export function createFramePermissions(storage) {
  let memory = null

  function readOld(key) {
    try {
      return JSON.parse(storage.getItem(key) || 'null')
    } catch {
      return null
    }
  }

  /** What the keys before this one allowed, moved over once. */
  function migrate() {
    const all = {}
    const entry = cardId => (all[cardId] = all[cardId] ?? ({}))
    const generate = readOld(OLD_GENERATE)
    if (Array.isArray(generate)) for (const cardId of generate) if (typeof cardId === 'string') entry(cardId).generate = 'allow'
    for (const [key, kind] of [[OLD_RELAY, 'relay'], [OLD_LOCAL, 'local']]) {
      const map = readOld(key)
      if (!isObject(map)) continue
      for (const [cardId, origins] of Object.entries(map)) {
        if (!Array.isArray(origins)) continue
        for (const origin of origins) if (typeof origin === 'string') (entry(cardId)[kind] = entry(cardId)[kind] ?? ({}))[origin] = 'allow'
      }
    }
    const moved = clean(all)
    if (save(moved)) {
      for (const key of [OLD_GENERATE, OLD_RELAY, OLD_LOCAL]) {
        try {
          storage.removeItem(key)
        } catch {
          // Left behind: read again only if the new key goes missing.
        }
      }
    }
    return moved
  }

  function load() {
    let text
    try {
      text = storage.getItem(PERMISSIONS_KEY)
    } catch {
      return memory ?? {}
    }
    if (text === null) return memory ?? migrate()
    try {
      return clean(JSON.parse(text))
    } catch {
      return {}
    }
  }

  /** @returns whether it reached the storage. */
  function save(all) {
    memory = all
    try {
      storage.setItem(PERMISSIONS_KEY, JSON.stringify(all))
      return true
    } catch {
      return false
    }
  }

  return {
    /** 'allow', 'deny', or undefined when the card has not been asked. `origin` for 'relay' and 'local'. */
    decision(cardId, kind, origin) {
      return entryDecision(load()[cardId], kind, origin)
    },

    /** Keep an answer; null forgets it (decideEntry). */
    decide(cardId, kind, decision, origin) {
      const all = load()
      save(clean({ ...all, [cardId]: decideEntry(all[cardId], kind, decision, origin) }))
    },

    /** The addresses a card may reach through the app ('relay'), or those allowed as local ones ('local'). */
    allowedOrigins(cardId, kind = 'relay') {
      return Object.entries(load()[cardId]?.[kind] ?? {})
        .filter(([, decision]) => decision === 'allow')
        .map(([origin]) => origin)
    },

    /** Everything kept for a card, for the panel: { send, generate, relay, local }. */
    of(cardId) {
      const entry = load()[cardId] ?? {}
      return { send: entry.send, generate: entry.generate, request: entry.request, preset: entry.preset, relay: { ...entry.relay }, local: { ...entry.local } }
    },
  }
}

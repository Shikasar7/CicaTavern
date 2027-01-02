// Tavern Helper (酒馆助手) compatibility for card and preset HTML.
//
// SillyTavern runs message HTML in same-origin iframes and hands them its own
// functions. Ours stay sandboxed (opaque origin, see render.js), so the frame
// gets a stand-in instead: the common Tavern Helper globals, storage that does
// not throw, and a `parent` whose `#send_textarea` is our input box. Anything
// that has to touch the app goes through postMessage and is checked here:
// filling or sending the input, toasts, and saving global variables / storage.
// Calling the model, editing messages or reaching the real page is not offered.

import { IFRAME_EVENTS, MVU_EVENTS, SERVER_HEARS, STANDS_FOR, TAVERN_EVENTS, olderLorebooks } from './shared/th-api.js'
import { frameData, frameIdb } from './frame-idb.js'
import { audioChannels } from './shared/card-audio.js'
import { FACE_NAMES, frameAssets } from './shared/frame-assets.js'
import { librariesUsed } from './shared/frame-libraries.js'
import { reachHost, reachHostHtml } from './shared/host-window.js'
import { frameKin, KIN_PRELUDE } from './frame-world.js'
import { API_VERSION, hasMember } from './shared/plugin-api.js'
import { FRAME_EVENT_KINDS } from './shared/frame-events.js'
import { themeVars } from './frame-theme.js'
import { frameRegexSource } from './shared/regex.js'
import { FOLD_TAG, matchScene, normalizePlace, partOfDay, placeKeys, timedPlace } from './shared/vn.js'

const STORAGE_KEY = 'agent-tavern:frame-storage'
const VARS_KEY = 'agent-tavern:th-vars'
const MAX_STORED = 1_000_000

// Pinned core libraries run before card scripts. Optional third-party styling remains online.
const LIBRARIES = [
  { name: 'jquery', script: true, tags: ['<script src="/frame-libs/jquery.min.js"></script>'] },
  {
    name: 'jquery-ui',
    tags: [
      '<script src="https://testingcf.jsdelivr.net/npm/jquery-ui/dist/jquery-ui.min.js"></script>',
      '<link rel="stylesheet" href="https://testingcf.jsdelivr.net/npm/jquery-ui/themes/base/theme.min.css">',
    ],
  },
  { name: 'lodash', script: true, tags: ['<script src="/frame-libs/lodash.min.js"></script>'] },
  // Tavern Helper's script windows always have Vue and VueRouter (its third_party_script.html): a script that only
  // imports its program from a CDN (`import 'https://…/index.js'`, 性斗学园) takes them as globals without naming them.
  { name: 'vue', script: true, tags: ['<script src="/frame-libs/vue.global.prod.js"></script>'] },
  { name: 'vue-router', script: true, tags: ['<script src="/frame-libs/vue-router.global.prod.js"></script>'] },
  { name: 'zod', tags: ['<script src="/frame-libs/zod.js"></script>'] },
  { name: 'yaml', tags: ['<script src="/frame-libs/yaml.js"></script>'] },
  { name: 'fontawesome', tags: ['<link rel="stylesheet" href="https://testingcf.jsdelivr.net/npm/@fortawesome/fontawesome-free/css/all.min.css">'] },
  { name: 'tailwind', tags: ['<script src="https://cdn.tailwindcss.com"></script>'] },
]

// 隐私与网络 → 酒馆助手脚本库 (and, in the public builds, not before the notice).
let librariesAllowed = true
export function allowLibraries(on) {
  librariesAllowed = Boolean(on)
}
export const librariesOn = () => librariesAllowed

/**
 * `<script>`/`<link>` tags for the libraries a frame body seems to use. A Tavern Helper script's own frame
 * (`script`, web/card-scripts.js) always has jQuery and lodash, as in Tavern Helper: a script bundled with its
 * template takes them as globals without naming them the way the tests look for. `also`: names of more to load
 * (shared/frame-libraries.js), those the card's 卡片界面代码 uses (render.js).
 */
export function libraryTags(body, script = false, also = []) {
  const map = schemaRegistrarMap(body)
  if (!librariesAllowed) return map
  const needed = new Set([...librariesUsed(body), ...also])
  return map + LIBRARIES.filter(lib => needed.has(lib.name) || (script && lib.script)).flatMap(lib => lib.tags).join('')
}

// MVU's schema registrar (StageDog's mvu_zod.js), where a card's program imports it from: here the server keeps the
// story's variables to the card's rules (server/schema.mjs), so on the page registering them does nothing.
const MVU_ZOD = /https?:\/\/[^\s'"`()<>\\]+\/mvu_zod(?:\.min)?\.js\b/g
const MVU_ZOD_HERE = `data:text/javascript,${encodeURIComponent('export const registerMvuSchema = () => {}; export default { registerMvuSchema }')}`

/** An import map sending the addresses `body` imports mvu_zod.js from to the stand-in; '' when it has none. */
function schemaRegistrarMap(body) {
  const urls = [...new Set(String(body).match(MVU_ZOD) ?? [])]
  if (!urls.length) return ''
  const imports = Object.fromEntries(urls.map(url => [url, MVU_ZOD_HERE]))
  return `<script type="importmap">${JSON.stringify({ imports }).replace(/</g, '\\u003c')}</script>`
}

/**
 * Tavern Helper keeps `min-height: …vh` from growing with the frame by pinning
 * vh to the page's viewport; do the same.
 */
export function replaceViewportHeight(body) {
  const toVariable = value =>
    value.replace(/(\d+(?:\.\d+)?)vh\b/gi, (match, n) => {
      const parsed = parseFloat(n)
      if (!isFinite(parsed)) return match
      return parsed === 100 ? 'var(--TH-viewport-height)' : `calc(var(--TH-viewport-height) * ${parsed / 100})`
    })
  return body
    .replace(/(min-height\s*:\s*)([^;{}"']*?\d+(?:\.\d+)?vh)/gi, (_, prefix, value) => prefix + toVariable(value))
    .replace(/(\.style\.minHeight\s*=\s*(["']))([^"']*?vh)(\2)/gi, (_, prefix, _q, value, suffix) => prefix + toVariable(value) + suffix)
}

function readJson(key) {
  try {
    return JSON.parse(localStorage.getItem(key) || '{}') || {}
  } catch {
    return {}
  }
}

/** → whether it was kept (over MAX_STORED, or the browser's quota, or private mode: not; frames keep it in memory). */
function writeJson(key, value, max = MAX_STORED) {
  try {
    const text = JSON.stringify(value)
    if (text.length > max) return false
    localStorage.setItem(key, text)
    return true
  } catch {
    return false
  }
}

/**
 * Saved variables the frames may read: global, plus this preset's and card's. The card's start as its author shipped
 * them (`cardVars`, its tavern_helper.variables) until something here saves its own.
 */
export function storedVariables({ presetId, cardId, cardVars = {} }) {
  const all = readJson(VARS_KEY)
  return { global: all.global ?? {}, preset: all.preset?.[presetId] ?? {}, character: all.character?.[cardId] ?? cardVars ?? {} }
}

/**
 * A Tavern Helper script's own variables (getVariables({ type: 'script' })), by its key in web/card-scripts.js
 * (owner/name): as it last saved them in this browser, else as its author shipped them (`seed`, the script's data).
 */
export function storedScriptVariables(key, seed = {}) {
  const kept = readJson(VARS_KEY).script?.[key]
  return kept && typeof kept === 'object' ? kept : seed && typeof seed === 'object' ? seed : {}
}

/** A script's variables kept under `from` moved to `to` (a plugin's, from its name to its id), unless `to` has some. */
export function moveScriptVariables(from, to) {
  const all = readJson(VARS_KEY)
  if (!all.script || all.script[from] === undefined) return
  if (all.script[to] === undefined) all.script[to] = all.script[from]
  delete all.script[from]
  writeJson(VARS_KEY, all)
}

/**
 * Scripts' variables gone: every key starting with one of `prefixes` (a plugin uninstalled: its scripts', both ways),
 * but those in `keep` (a script of the player's with such a name now).
 */
export function forgetScriptVariables(prefixes, keep = []) {
  const all = readJson(VARS_KEY)
  const kept = new Set(keep)
  const gone = Object.keys(all.script ?? {}).filter(key => !kept.has(key) && prefixes.some(prefix => key.startsWith(prefix)))
  if (!gone.length) return
  for (const key of gone) delete all.script[key]
  writeJson(VARS_KEY, all)
}

function saveVariables(type, ids, value) {
  const all = readJson(VARS_KEY)
  if (type === 'global') all.global = value
  else if (type === 'preset' && ids.presetId) all.preset = { ...all.preset, [ids.presetId]: value }
  else if (type === 'character' && ids.cardId) all.character = { ...all.character, [ids.cardId]: value }
  else if (type === 'script' && ids.script) all.script = { ...all.script, [ids.script]: value }
  else return
  writeJson(VARS_KEY, all)
}

// ─── What cards' and plugins' frames keep in their localStorage ───
// Kept on the server, one file per owner (server/frame-storage.mjs; the reviewer's 第 5 条 on 1328aa4, the design
// session's choice 2026-12-06): in the browser's own localStorage all of them shared its quota, and one filling it was
// seen by every other frame. The page reads an owner's map when a frame of it is made (the reviewer's 第 4、5 条 on
// 9473618: not all of them at the start, and not once for good: another tab, or a phone on the LAN, may have saved since);
// a save is judged against its owner's own limit there and then, changes the page's copy at once, goes to the other tabs
// of this browser, and on to the server behind it, tried again until it is kept. Nothing one owner keeps or does is told
// to another. Keys are any string: kept in Maps (__proto__ too, the reviewer's 第 11 条).

// What one card's or plugin's frames may keep, all its frames together (as server/frame-storage.mjs FRAME_OWNER_CHARS).
export const FRAME_OWNER_CHARS = 500_000
// A copy read this long ago is read again for the next frame made (another device may have saved since).
const FRAME_STORAGE_FRESH_MS = 10_000
// owner → { data: Map, at }: the page's copies.
const frameStore = new Map()
const storageChars = map => JSON.stringify(Object.fromEntries(map)).length
const plainOf = map => Object.fromEntries(map)
const mapOf = value => new Map(value && typeof value === 'object' && !Array.isArray(value) ? Object.entries(value).filter(([, one]) => typeof one === 'string') : [])
// What the page does when the server did not keep a save, or an owner's map could not be read (handlers in app.js:
// storageFailed, storageUnavailable; the frame is not told what the server said).
let frameSaveFailed = () => {}
let frameStorageUnavailable = () => {}
// Whose storage a frame's is: what it was made with (render.js htmlFrame: a plugin's frame keeps its under plugin:<id>,
// the app's code saying so from the plugin's record), else its owner key. Never worked out from a name (the reviewer's M-a
// on b730d1a: a player's own script and a plugin of the same name shared one).
const storageOf = frame => frame?.dataset?.storage || frame?.dataset?.card || ''
// The other tabs of this browser: told each change, so their copies are not left behind.
const storageTabs = typeof BroadcastChannel === 'function' ? new BroadcastChannel('agent-tavern-frame-storage') : null
// (Node's keeps a test running until closed; browsers have no unref.)
storageTabs?.unref?.()
storageTabs?.addEventListener('message', event => {
  const { owner, key, value, data } = event.data ?? {}
  const kept = frameStore.get(owner)
  if (!kept) return
  // Another tab's: taken, with this tab's own saves not yet sent put back on top (the reviewer's L2 on 153d2cf), for one
  // key as for the whole map (the reviewer's 4 on the release-p0 merge). No value (null, undefined) takes it out.
  if (data && typeof data === 'object') kept.data = withPending(owner, mapOf(data))
  else if (typeof key === 'string') {
    if (value === null || value === undefined) kept.data.delete(key)
    else kept.data.set(key, String(value))
    kept.data = withPending(owner, kept.data)
  }
  kept.at = Date.now()
})

// An owner's map from the server, there and then (a frame is made synchronously, and its scripts read their storage as
// they start). → a Map, or null when it could not be read.
function readOwnerNow(owner) {
  try {
    const request = new XMLHttpRequest()
    request.open('GET', `/api/frame-storage/owner?owner=${encodeURIComponent(owner)}`, false)
    request.send()
    if (request.status !== 200) return null
    return mapOf(JSON.parse(request.responseText).data)
  } catch {
    return null
  }
}

// After a read that failed, none is tried again for this long: each frame made would wait on it again, and a phone on
// the LAN with the app gone froze for each (the reviewer's L3 on 153d2cf).
const READ_RETRY_MS = 30_000
const readFailedAt = new Map()

/** An owner's copy, read again when old (and nothing of its own is still on its way); null when it cannot be read. */
function ownerCopy(owner) {
  if (!owner) return null
  const kept = frameStore.get(owner)
  if (kept && (Date.now() - kept.at < FRAME_STORAGE_FRESH_MS || pending(owner).size)) return kept
  if (Date.now() - (readFailedAt.get(owner) ?? -Infinity) < READ_RETRY_MS) return kept ?? null
  const data = readOwnerNow(owner)
  if (!data) {
    readFailedAt.set(owner, Date.now())
    if (kept) return kept
    frameStorageUnavailable(owner)
    // Not read is not full (the release check on 7dbcef5: every setItem threw, a card script saving as it started
    // stopped; 2.9.1 never threw): a copy of its own in the page, empty till read, what is saved meanwhile kept in it and
    // sent behind by key (the server keeps its other keys, and says no only past the real limit: takeServers then). Read
    // again at the next frame once the retry wait is over (at 0: old at once).
    const provisional = { data: new Map(), at: 0 }
    frameStore.set(owner, provisional)
    return provisional
  }
  readFailedAt.delete(owner)
  const fresh = { data, at: Date.now() }
  frameStore.set(owner, fresh)
  return fresh
}

/** A card's or plugin's frames' localStorage, for a frame made now: its own only ({ key: value }). */
export function storedFrameStorage(cardId) {
  const own = ownerCopy(cardId)
  return own ? plainOf(own.data) : {}
}

/** How many more characters a card's or plugin's frames may keep: what is left of its own FRAME_OWNER_CHARS. */
export function frameStorageRoom(cardId) {
  const own = cardId ? frameStore.get(cardId) ?? ownerCopy(cardId) : null
  return own ? Math.max(0, FRAME_OWNER_CHARS - storageChars(own.data)) : 0
}

/** A call to the server's frame storage → its answer; not answered: an error, with the status when there was one. */
async function storageCall(pathname, body) {
  const text = body === undefined ? undefined : JSON.stringify(body)
  // A save sent with keepalive reaches the server even if the page is closed right after; the browser takes only 64 KiB
  // of keepalive bodies in flight in all (bytes, not characters: the reviewer's 第 1 条 on 9473618), and refuses a fetch
  // past it. So keepalive only while the ones in flight with this one stay under 60 KiB; any other goes as a plain one.
  const bytes = text === undefined ? 0 : new TextEncoder().encode(text).length
  const keep = text !== undefined && keptAliveBytes + bytes <= KEEPALIVE_BYTES
  if (keep) keptAliveBytes += bytes
  try {
    const res = await fetch(pathname, { method: text === undefined ? 'GET' : 'POST', headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: text, keepalive: keep })
    if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status}`), { status: res.status })
    return await res.json()
  } finally {
    if (keep) keptAliveBytes -= bytes
  }
}
const KEEPALIVE_BYTES = 60 * 1024
let keptAliveBytes = 0

// What the page said about the storage moved over from the browser, so a start that finds the same says nothing again.
const MOVE_TOLD_KEY = 'agent-tavern:frame-storage-told'

/**
 * At the start: what this browser kept itself before (localStorage, until 8c254e9) goes to the server, owner by owner,
 * and out of the browser once there. Keys an owner had no room for, and owners the server does not take (a name too
 * long), stay where they were (the reviewer's L5 on 153d2cf). → { left: keys that stayed, skipped: owners not taken,
 * fresh: whether the page has not said so before }, or null when the server could not be reached (tried next start).
 */
export async function moveOldFrameStorage() {
  const before = readJson(STORAGE_KEY).cards
  if (!before || typeof before !== 'object' || !Object.keys(before).length) return { left: 0, skipped: 0, fresh: false }
  try {
    const { taken, left } = await storageCall('/api/frame-storage/take-over', { owners: before })
    const stays = left && typeof left === 'object' ? { ...left } : {}
    const moved = new Set(Array.isArray(taken) ? taken : [])
    let skipped = 0
    for (const owner of Object.keys(before)) {
      if (moved.has(owner) || owner in stays) continue
      stays[owner] = before[owner]
      skipped++
    }
    if (Object.keys(stays).length) writeJson(STORAGE_KEY, { cards: stays }, Infinity)
    else localStorage.removeItem(STORAGE_KEY)
    const count = Object.values(stays).reduce((sum, one) => sum + Object.keys(one ?? {}).length, 0)
    const said = JSON.stringify([count, skipped])
    let fresh = false
    try {
      fresh = Boolean(count || skipped) && localStorage.getItem(MOVE_TOLD_KEY) !== said
      if (fresh) localStorage.setItem(MOVE_TOLD_KEY, said)
    } catch {}
    return { left: count, skipped, fresh }
  } catch {
    return null
  }
}

// Saves on their way to the server, by owner: key → its last value (null: taken out). One call at a time per owner; what
// is saved again meanwhile replaces what waited (the reviewer's M2 on 153d2cf: an autosave every second, the server gone,
// grew past what a request may carry and never went).
const unsent = new Map()
const inFlight = new Map()
const sending = new Set()
const later = ms => new Promise(resolve => setTimeout(resolve, ms))
/** An owner's saves not yet kept by the server: those sent and not answered, under those still waiting. */
const pending = owner => new Map([...(inFlight.get(owner) ?? []), ...(unsent.get(owner) ?? [])])
/** `map` with the owner's saves not yet kept put on top. */
function withPending(owner, map) {
  for (const [key, value] of pending(owner)) value === null ? map.delete(key) : map.set(key, value)
  return map
}
// The server's map taken as the page's copy (it said no, or a save could not be kept): this page's saves not yet kept put
// back on top, the other tabs told, and the owner's frames given it.
function takeServers(owner, data) {
  const map = withPending(owner, mapOf(data))
  frameStore.set(owner, { data: map, at: Date.now() })
  storageTabs?.postMessage({ owner, data: plainOf(map) })
  const room = Math.max(0, FRAME_OWNER_CHARS - storageChars(map))
  if (typeof document?.querySelectorAll !== 'function') return
  for (const frame of document.querySelectorAll('iframe[data-frame]')) {
    if (!frame.dataset.card || storageOf(frame) !== owner || !frameListens(frame)) continue
    frame.contentWindow?.postMessage({ agentTavernStorageReset: { data: plainOf(map), room } }, '*')
  }
}
/** The server's own map for an owner, then taken (takeServers); not read, the page's copy stays. */
async function resync(owner) {
  try {
    takeServers(owner, (await storageCall(`/api/frame-storage/owner?owner=${encodeURIComponent(owner)}`)).data)
  } catch {
    // Read when a frame of it is made next.
    const kept = frameStore.get(owner)
    if (kept) kept.at = 0
  }
}
async function sendChanges(owner) {
  sending.add(owner)
  let failures = 0
  try {
    while (unsent.get(owner)?.size) {
      const batch = unsent.get(owner)
      unsent.delete(owner)
      inFlight.set(owner, batch)
      let answer
      try {
        answer = await storageCall('/api/frame-storage/change', { owner, changes: [...batch].map(([key, value]) => ({ key, value })) })
      } catch (error) {
        inFlight.delete(owner)
        // No answer, or the server's own trouble (5xx): tried again a little later each time, what was saved since on top.
        if (!error.status || error.status >= 500) {
          unsent.set(owner, new Map([...batch, ...(unsent.get(owner) ?? [])]))
          frameSaveFailed(owner, 'retry')
          await later(Math.min(30_000, 500 * 2 ** failures++))
          continue
        }
        // Refused as it is (4xx): it would be refused again. Dropped, the server's copy taken, and said.
        await resync(owner)
        frameSaveFailed(owner, 'lost')
        continue
      }
      inFlight.delete(owner)
      failures = 0
      if (answer?.gone) {
        unsent.delete(owner)
        frameStore.delete(owner)
        break
      }
      // Said no to (past the limit by the server's count: another tab or device saved meanwhile): its map taken.
      if (answer?.refused) {
        try {
          takeServers(owner, answer.data)
        } catch (error) {
          console.error(error)
        }
        frameSaveFailed(owner, 'refused')
      }
    }
  } finally {
    sending.delete(owner)
  }
}

/**
 * A frame's save (a value, or null to take it out) → { room, refused? }. Past its owner's own FRAME_OWNER_CHARS (its
 * frames went over it together): `refused`, nothing kept, which tells the frame only about itself. Kept: in the page's
 * copy now, in the other tabs', on the server behind it (not waited for). `room`: its own left.
 */
export function saveFrameStorage(cardId, key, given) {
  // No value (null, undefined) takes the key out, here, in the other tabs and on the server alike (the reviewer's 5 on
  // the release-p0 merge): never the text "undefined" in one place and nothing in another.
  const value = given === null || given === undefined ? null : String(given)
  const own = cardId ? frameStore.get(cardId) ?? ownerCopy(cardId) : null
  if (!own) return { room: 0, refused: true }
  const k = String(key)
  const next = new Map(own.data)
  if (value === null) next.delete(k)
  else next.set(k, value)
  if (storageChars(next) > FRAME_OWNER_CHARS) return { room: frameStorageRoom(cardId), refused: true }
  own.data = next
  storageTabs?.postMessage({ owner: cardId, key: k, value })
  const waiting = unsent.get(cardId) ?? new Map()
  waiting.delete(k)
  waiting.set(k, value)
  unsent.set(cardId, waiting)
  if (!sending.has(cardId)) sendChanges(cardId)
  return { room: FRAME_OWNER_CHARS - storageChars(next) }
}

/**
 * The bridge's answer to a frame's save (installFrameBridge, op 'storage') → { answer }: what the frame is told (its
 * own room, `refused` when not kept). A frame that is nobody's keeps nothing.
 */
export function storageAnswer(cardId, key, value) {
  if (!cardId) return { answer: { room: 0, refused: true } }
  const saved = saveFrameStorage(cardId, String(key), value === null || value === undefined ? null : String(value))
  return { answer: saved.refused ? { room: saved.room, refused: true } : { room: saved.room } }
}

/** Whether every save made so far has reached the server (tests). */
export const frameStorageSettled = async () => {
  while (sending.size || unsent.size) await later(5)
}
/** The page's copies forgotten (tests: as a page opened again). */
export const forgetFrameStorage = () => {
  frameStore.clear()
  readFailedAt.clear()
}

// How much of its floors' variables a message frame gets (app.js frameContextFor). A card that keeps a big state (a map,
// a cast, a world: 200 KB a floor) gave the latest frames twenty floors of it, 4 MB written into each frame and cloned
// over again inside it, for floors no card reads the variables of. Past this a floor further back comes with its
// message only (getChatMessages gives it empty `data`).
export const FRAME_STATE_CHARS = 600_000
const stateChars = new WeakMap()
function stateSize(state) {
  if (!state || typeof state !== 'object') return 0
  let size = stateChars.get(state)
  if (size === undefined) stateChars.set(state, (size = JSON.stringify(state).length))
  return size
}

/** Which of `floors` (indexes into chat.path) carry their variables: `near` always (its own, the latest), the rest newest first while they fit. */
export function floorsWithState(chat, floors, near) {
  const out = new Set(near.filter(i => floors.includes(i)))
  let used = 0
  for (const i of out) used += stateSize(chat.path[i]?.state)
  for (const i of [...floors].sort((a, b) => b - a)) {
    if (out.has(i)) continue
    used += stateSize(chat.path[i]?.state)
    if (used > FRAME_STATE_CHARS) break
    out.add(i)
  }
  return out
}

/**
 * The script that goes first into a message frame. `ctx` is plain JSON:
 * { frame, frameName, messageId, lastId, chatId, cardId, names, vars: { message, latest, global, preset, character },
 *   messages: [{ message_id, name, role, message, state }], storage, viewport: { width, height } }
 */
export function frameShim(ctx, { indexedDb = false } = {}) {
  // `<` escaped so a `</script>` inside the story text cannot end the tag.
  // Read with JSON.parse, not as an object literal: a key named __proto__ (a card may store one) would set the prototype
  // there and be lost (the reviewer's L1 on 153d2cf).
  const told = `JSON.parse(${JSON.stringify(frameContext(ctx).replace(/</g, '\\u003c'))})`
  return `<script>${frameCode({ indexedDb, mirror: Boolean(ctx.mirrorAnchors?.length), regex: Boolean(ctx.regexes), audio: Boolean(ctx.audio) }).replace(TOLD, () => told)}<\/script>`
}

// Tavern Helper answers these at once, and a script goes on with the answer (`formatAsTavernRegexedString(…).replace(…)`,
// `getTavernRegexes().find(…)`): a promise in its place is an error it may well swallow. So a frame whose code asks has
// the chat's regexes and the audio lists itself, as they are when it is made and as they change (tellRegexes, tellAudio).
const ASKS_REGEX = /\b(?:getTavernRegexes|formatAsTavernRegexedString|formatAsDisplayedMessage|retrieveDisplayedMessage)\b/
const ASKS_AUDIO = /\b(?:getAudioList|getAudioSettings|getCurrentAudio)\b/
// Or one whose code is not all here: a message's page gets the regexes then only while they are small (a card's may hold
// whole pages, megabytes, and a chat has many frames); a script's window, of which there are few, always.
const LOADS_CODE = /<script\b[^>]*\bsrc\s*=|createElement\(\s*\\?['"`]script\\?['"`]\s*\)|\bimport\s*\(|\bimport\s*\\?['"]https?:|\bgetScript\s*\(|\.load\s*\(/
const REGEX_CHARS_UNASKED = 20_000
const regexSizes = new WeakMap()
const sizeOfRegexes = regexes => {
  if (!regexSizes.has(regexes)) regexSizes.set(regexes, JSON.stringify(regexes).length)
  return regexSizes.get(regexes)
}
let regexesNow = () => null
/** Where the chat's regexes come from (app.js): () → { global, preset, character } (shared/regex.js scriptsByScope), or null. */
export function useFrameRegexes(provider) {
  regexesNow = provider
}

/** What a frame with this code is made with besides its context: { regexes, audio }, each only when it may ask for it. */
export function frameHolds(code, context) {
  const text = String(code ?? '')
  const loads = Boolean(context?.frameUi) || LOADS_CODE.test(text)
  const out = {}
  if (ASKS_REGEX.test(text) || loads) {
    const regexes = regexesNow()
    if (regexes && (ASKS_REGEX.test(text) || context?.scriptFrame || sizeOfRegexes(regexes) <= REGEX_CHARS_UNASKED)) out.regexes = regexes
  }
  if (ASKS_AUDIO.test(text) || loads) out.audio = audioSnapshot()
  return out
}

/** What the stand-in is told (`ctx`), as JSON. */
export function frameContext(ctx) {
  // foldTag: the tags a reply's thinking is taken from (shared/basic.js FOLD_TAG), for SillyTavern's reasoning settings.
  return JSON.stringify({ ...ctx, foldTag: FOLD_TAG, standsFor: STANDS_FOR, events: { tavern: TAVERN_EVENTS, iframe: IFRAME_EVENTS, mvu: MVU_EVENTS, server: SERVER_HEARS }, eventKinds: FRAME_EVENT_KINDS })
}

// Where frameCode says what it is told: given there by the page it is started in (frame-world.js become).
const TOLD = '__cicaTold()'
const frameCodes = new Map()
/**
 * The stand-in as code (frameShim), called as it is read: in a function of its own, the browser would read it twice. One text for all frames alike, which the browser reads once where
 * it is given apart from their pages (frame-world.js become). `indexedDb`: IndexedDB's own with it, for every page that runs
 * code of its own (shared/frame-libraries.js mayUseIndexedDb); `mirror`: a card's face copied for its scripts (plans/63);
 * `regex`, `audio`: what answers at once in a frame that holds them (frameHolds); `world`: and the pages it makes readied
 * (frame-world.js).
 */
export function frameCode({ indexedDb = false, mirror = false, regex = false, audio = false, world = false } = {}) {
  const which = `${indexedDb}/${mirror}/${regex}/${audio}/${world}`
  if (!frameCodes.has(which)) {
    const kin = world && indexedDb ? `[${frameKin.toString()}, ${JSON.stringify(KIN_PRELUDE).replace(/</g, '\\u003c')}]` : 'null'
    frameCodes.set(which, `(${shimMain.toString()})(${TOLD}, ${frameFetch.toString()}, ${olderLorebooks.toString()}, ${indexedDb ? frameIdb.toString() : 'null'}, ${FRAME_ASSETS_SOURCE}, ${mirror ? frameMirror.toString() : 'null'}, ${API_VERSION}, ${hasMember.toString()}, ${themeVars.toString()}, ${reachHost.toString()}, ${reachHostHtml.toString()}, ${regex ? frameRegexSource() : 'null'}, ${audio ? audioChannels.toString() : 'null'}, ${kin})`)
  }
  return frameCodes.get(which)
}

// CicaTavern.assetUrl / assetIndex inside a frame (shared/frame-assets.js): finding a picture by name, with the place
// matching the visual novel uses, all serialised with toString() so the frame needs nothing from the page.
export const FRAME_ASSETS_SOURCE = `((index, where) => {
${normalizePlace.toString()}
const placeKeys = ${placeKeys.toString()}
${partOfDay.toString()}
${timedPlace.toString()}
${matchScene.toString()}
return (${frameAssets.toString()})(index, where, { normalize: normalizePlace, match: matchScene, faces: ${JSON.stringify(FACE_NAMES).replace(/</g, '\\u003c')} })
})`

/**
 * The frame's `fetch`. Straight out first, as in SillyTavern. A call the browser
 * cannot make (an API that does not let pages call it, the browser's own proxy,
 * an address on this computer a sandboxed frame may not reach) is offered to the
 * page, which makes it from the app once the player allows this card and address
 * (web/app.js frameHandlers.fetch) and passes the answer back as it comes:
 * `fetches.get(id)` gets head({ status, statusText, headers }), chunk(bytes), done().
 * Only GET and HEAD are sent again that way: any other call may have reached the
 * API before the browser refused the page its answer, so the player is asked
 * (frameHandlers.fetchAllow) and the call fails saying to try again, which then
 * goes through the app. Addresses relayed before go that way at once; this app's
 * own address never.
 * Runs inside the frame. Self-contained: it is serialised with toString().
 * @param deps - { direct (the browser's fetch), post(op, args), call(op, args) → Promise, fetches: Map,
 *   frame, appOrigin, relayed: origins allowed before }
 */
export function frameFetch({ direct, post, call, fetches, frame, appOrigin, relayed: allowed }) {
  const relayed = new Set(Array.isArray(allowed) ? allowed : [])
  const NULL_BODY = [101, 103, 204, 205, 304]
  // Calls that do nothing twice when sent twice.
  const RESENT = ['GET', 'HEAD']
  let seq = 0
  // As a fetch fails, with the refusal's own `code` (`not-allowed`: 联网 turned off in the plugin's 权限).
  const refused = error => Object.assign(new TypeError(error.message), typeof error.code === 'string' ? { code: error.code } : {})
  function relay(request, url, signal) {
    return new Promise((resolve, reject) => {
      if (signal?.aborted) return reject(new DOMException('The user aborted a request.', 'AbortError'))
      const id = `${frame}-${++seq}`
      let stream = null
      let answered = false
      // The card stopped reading: the app is told, and what still arrives is dropped (a closed stream throws).
      const body = new ReadableStream({
        start: controller => {
          stream = controller
        },
        cancel: () => {
          fetches.delete(id)
          post('fetchCancel', { id })
        },
      })
      const fail = error => {
        if (!fetches.has(id)) return
        fetches.delete(id)
        if (!answered) return reject(error)
        try {
          stream.error(error)
        } catch {
          // Read to the end already.
        }
      }
      fetches.set(id, {
        head: head => {
          answered = true
          relayed.add(url.origin)
          try {
            resolve(new Response(NULL_BODY.includes(head.status) || request.method === 'HEAD' ? null : body, { status: head.status, statusText: head.statusText, headers: head.headers }))
          } catch (error) {
            answered = false
            fail(new TypeError(error.message))
          }
        },
        chunk: bytes => {
          try {
            stream.enqueue(bytes)
          } catch {
            // Cancelled by the reader meanwhile.
          }
        },
        done: () => {
          fetches.delete(id)
          try {
            stream.close()
          } catch {
            // Cancelled by the reader.
          }
        },
        fail,
      })
      signal?.addEventListener('abort', () => {
        post('fetchCancel', { id })
        fail(new DOMException('The user aborted a request.', 'AbortError'))
      }, { once: true })
      ;(RESENT.includes(request.method) ? Promise.resolve(null) : request.arrayBuffer())
        .then(buffer => call('fetch', { id, url: url.href, method: request.method, headers: [...request.headers], body: buffer }))
        .catch(error => fail(refused(error)))
    })
  }
  const relayedFetch = async (input, init) => {
    const request = new Request(input, init)
    // The caller's own signal, listened to as it is: a Request's (a clone's above all) follows it through links
    // Node's fetch keeps weakly, so once the first Request was let go a cancel no longer came through.
    const signal = init?.signal ?? (input instanceof Request ? input.signal : request.signal)
    let url = null
    try {
      url = new URL(request.url)
    } catch {
      return direct(request)
    }
    // Not http(s), or this app's own address: as it is.
    if (!/^https?:$/.test(url.protocol) || url.origin === appOrigin) return direct(request)
    if (relayed.has(url.origin)) return relay(request, url, signal)
    const spare = RESENT.includes(request.method) ? request.clone() : null
    try {
      return await direct(request)
    } catch (error) {
      if (signal?.aborted || error?.name === 'AbortError') throw error
      if (spare) return relay(spare, url, signal)
      const note = await call('fetchAllow', { url: url.href }).catch(refusal => {
        throw refused(refusal)
      })
      relayed.add(url.origin)
      throw new TypeError(note)
    }
  }
  // Addresses the player allowed after this frame was made (web/app.js askRelay → broadcastRelay).
  relayedFetch.allow = origins => {
    for (const origin of Array.isArray(origins) ? origins : []) if (typeof origin === 'string') relayed.add(origin)
  }
  return relayedFetch
}

/**
 * 回复里的卡面由卡脚本接管 (plans/63). In SillyTavern a display regex's HTML sits in the floor's .mes_text, and the card's
 * Tavern Helper script finds it there to bind its buttons. Here the HTML is in a message's frame and the script in its
 * window's: the window gets a copy of the card's own markup its scripts look for (ctx.mirrorAnchors, server card-scripts
 * anchorsOf), in its stand-in chat under that floor, and the script works on the copy. What the player does in the
 * message's frame (a click, typing, a key) is done again on the copy; what the script changes in the copy is made so in
 * the message's frame. The script runs once, as in SillyTavern: nothing is sent or written twice.
 * The message's frame sends a piece once, when it appears; from then on the copy is what it is (what the frame's own
 * clicks change, the copy changes the same way when they are done again there), so the two never undo each other.
 * Runs inside the frame. Self-contained: it is serialised with toString().
 * @param deps - { ctx, post(op, args), call(op, args) → Promise, host, side: 'message' | 'script', floorText(messageId) → the
 *   .mes_text of that floor in the stand-in chat (script side) }
 * @returns script side: { place(), mine(node) } (place: after the stand-in chat was filled anew; mine: a node of a copy); else null
 */
export function frameMirror({ ctx, post, call, host, side, floorText }) {
  const anchors = (Array.isArray(ctx.mirrorAnchors) ? ctx.mirrorAnchors : []).filter(selector => {
    if (typeof selector !== 'string') return false
    try {
      document.createDocumentFragment().querySelector(selector)
      return true
    } catch {
      return false
    }
  })
  if (!anchors.length) return null
  const selector = anchors.join(',')
  const MARK = 'data-agent-tavern-anchor'
  const BOX = 'data-agent-tavern-mirror'
  const DROP = 'script, iframe, frame, frameset, object, embed, link, meta, base, noscript, template'
  const URL_ATTR = /^(href|src|srcset|action|formaction|xlink:href|poster|background|data)$/i
  /** `root` (a copy) without code: no script or page in it, no on… handler, no javascript: address, none of ours. */
  const clean = (root, dropCustom) => {
    for (const node of [...root.querySelectorAll(DROP)]) node.remove()
    for (const node of [root, ...root.querySelectorAll('*')]) {
      for (const { name, value } of [...node.attributes]) {
        if (/^on/i.test(name) || name.startsWith('data-agent-tavern') || (URL_ATTR.test(name) && /^\s*(?:javascript|vbscript|data:text\/html)/i.test(value))) node.removeAttribute(name)
      }
      // The copy has SillyTavern's custom- classes beside the card's own (its HTML in a floor has them): not sent back.
      if (dropCustom) for (const name of [...node.classList]) if (name.startsWith('custom-') && node.classList.contains(name.slice(7))) node.classList.remove(name)
    }
    return root
  }
  const htmlOf = (el, dropCustom) => clean(el.cloneNode(true), dropCustom).outerHTML
  const parse = text => {
    const made = document.createElement('template')
    made.innerHTML = String(text ?? '')
    const el = made.content.firstElementChild
    return el ? clean(el, false) : null
  }
  const controls = root => [...root.querySelectorAll('input, select, textarea')]
  const formOf = root => controls(root).map(c => (c.type === 'checkbox' || c.type === 'radio' ? { c: c.checked } : c.tagName === 'SELECT' && c.multiple ? { s: [...c.options].map(o => o.selected) } : { v: String(c.value ?? '') }))
  const sameField = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)
  /**
   * `root`'s fields as `form` says. `skip`: one left as it is. `seen`: the fields as the player's frame had them when it
   * sent what the other side last answered (null: not known): a field the other side has as it was then is left as
   * the player has it now (typed on since, or ticked); one it has otherwise, the script changed, so it is set, the field
   * being typed in too. Not known, the field being typed in is left. A file field is never set (the browser refuses).
   */
  const setForm = (root, form, skip = null, seen = undefined) => {
    if (!Array.isArray(form)) return
    controls(root).forEach((c, i) => {
      const f = form[i]
      if (!f || typeof f !== 'object' || c === skip || c.type === 'file') return
      if (seen !== undefined && (seen ? sameField(seen[i], f) : c === document.activeElement)) return
      if ('c' in f) c.checked = Boolean(f.c)
      else if (Array.isArray(f.s)) [...c.options].forEach((o, j) => (o.selected = Boolean(f.s[j])))
      else if (typeof f.v === 'string' && c.value !== f.v) c.value = f.v
    })
  }
  /** `to` made like `from` (parsed), keeping what is the same: the script's listeners on it, a field being typed in. */
  const morph = (to, from, keep) => {
    for (const { name } of [...to.attributes]) if (!from.hasAttribute(name) && !keep(name)) to.removeAttribute(name)
    for (const { name, value } of [...from.attributes]) if (to.getAttribute(name) !== value) to.setAttribute(name, value)
    const now = [...to.childNodes]
    const wanted = [...from.childNodes]
    wanted.forEach((y, i) => {
      const x = now[i]
      if (!x) to.append(document.importNode(y, true))
      else if (x.nodeType !== y.nodeType || x.nodeName !== y.nodeName) to.replaceChild(document.importNode(y, true), x)
      else if (x.nodeType === 1) morph(x, y, keep)
      else if (x.nodeValue !== y.nodeValue) x.nodeValue = y.nodeValue
    })
    for (const x of now.slice(wanted.length)) x.remove()
  }
  const EVENTS = ['click', 'dblclick', 'input', 'change', 'keydown', 'keyup', 'submit']
  const INIT_KEYS = ['key', 'code', 'ctrlKey', 'shiftKey', 'altKey', 'metaKey', 'repeat', 'button', 'data', 'inputType']
  const plainInit = from => {
    const init = {}
    for (const key of INIT_KEYS) if (from && ['string', 'number', 'boolean'].includes(typeof from[key])) init[key] = from[key]
    return init
  }

  // ── The message's frame: its pieces sent as they appear, the player's doings passed on, the script's changes taken ──
  if (side === 'message') {
    const roots = new Map()
    const firsts = new Map()
    // The fields of each piece as sent with the player's doings, by their number (the latest few): what an answer is to.
    const sentForms = new Map()
    let next = 0
    let sequence = 0
    let applying = false
    const scan = () => {
      if (!document.body) return
      const fresh = []
      for (const el of document.body.querySelectorAll(selector)) {
        // The outermost of them: one inside another is part of it.
        if (el.hasAttribute(MARK) || el.parentElement?.closest(`[${MARK}]`)) continue
        const id = String(++next)
        el.setAttribute(MARK, id)
        roots.set(id, el)
        // As it first was: what a script's window made later (or made again) starts from, as a reply drawn anew.
        firsts.set(id, { id, html: htmlOf(el, false), form: formOf(el) })
        fresh.push(el)
      }
      const gone = [...roots].filter(([, el]) => !el.isConnected).map(([id]) => id)
      for (const id of gone) {
        roots.delete(id)
        firsts.delete(id)
        sentForms.delete(id)
      }
      if (fresh.length || gone.length) post('mirrorPut', { messageId: ctx.messageId, gone, items: fresh.map(el => ({ ...firsts.get(el.getAttribute(MARK)), width: Math.round(el.getBoundingClientRect().width) })) })
    }
    let timer = 0
    const later = () => {
      if (applying || timer) return
      timer = setTimeout(() => {
        timer = 0
        scan()
      }, 120)
    }
    const watch = new MutationObserver(later)
    const start = () => {
      scan()
      watch.observe(document.documentElement, { subtree: true, childList: true })
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true })
    else start()
    window.addEventListener('load', later)
    // Not said at pagehide: a frame taken away is told of by the page (installFrameBridge), and one loaded again (moved
    // where the browser has no moveBefore) sends its pieces as they first were, to be shown as the copy has them.
    const pathOf = (root, el) => {
      const path = []
      for (let node = el; node && node !== root; node = node.parentElement) path.unshift([...node.parentElement.children].indexOf(node))
      return path
    }
    // The field a label's click goes on to: that second click is the label's doing, done again there by its own click.
    let labelled = null
    for (const type of EVENTS) {
      document.addEventListener(type, event => {
        const target = event.target instanceof Element ? event.target : event.target?.parentElement
        const root = target?.closest?.(`[${MARK}]`)
        const id = root?.getAttribute(MARK)
        if (!id || roots.get(id) !== root) return
        // A form in it is the script's to answer, as in SillyTavern (where its HTML has no handler of its own). One sent
        // by its button (clicked, or Enter in a field: the browser clicks the form's button then) was passed on as that
        // button's click.
        if (type === 'submit') {
          event.preventDefault()
          if (event.submitter) return
        }
        // A box's or a round button's input and change follow its click: done again there by that click.
        if ((type === 'input' || type === 'change') && (target.type === 'checkbox' || target.type === 'radio')) return
        if (type === 'click') {
          if (labelled && target === labelled) {
            labelled = null
            return
          }
          const label = target.closest('label')
          const control = label?.control
          if (control && control !== target && !control.contains(target)) {
            labelled = control
            setTimeout(() => (labelled = null))
          }
          // A link in it goes nowhere from here (its <base> would open it in a new tab): the script answers it. One to the
          // web opens as any.
          const link = target.closest('a[href]')
          if (link && root.contains(link) && !/^\s*https?:\/\//i.test(link.getAttribute('href') ?? '')) event.preventDefault()
        }
        const form = formOf(root)
        const seq = ++sequence
        const forms = sentForms.get(id) ?? []
        forms.push({ seq, form })
        sentForms.set(id, forms.slice(-40))
        post('mirrorEvent', { messageId: ctx.messageId, id, seq, type, path: pathOf(root, target), form, init: plainInit(event) })
      }, true)
    }
    // The card's scripts' window started (opened after this reply was drawn, or made again): it has no copy yet.
    window.addEventListener('message', event => {
      if (event.source !== host || !event.data?.agentTavernMirrorAsk) return
      const items = [...roots].filter(([, el]) => el.isConnected).map(([id, el]) => ({ ...firsts.get(id), width: Math.round(el.getBoundingClientRect().width) }))
      if (items.length) post('mirrorPut', { messageId: ctx.messageId, gone: [], items })
    })
    window.addEventListener('message', event => {
      const patch = event.source === host && event.data?.agentTavernMirrorPatch
      if (!patch || !Array.isArray(patch.items)) return
      applying = true
      try {
        for (const item of patch.items) {
          const id = String(item?.id ?? '')
          const root = roots.get(id)
          if (!root?.isConnected) continue
          // Taken away by the script: hidden here, as it is gone there.
          if (item.gone) {
            root.style.setProperty('display', 'none', 'important')
            continue
          }
          const from = parse(item.html)
          if (!from) continue
          if (from.tagName !== root.tagName) {
            const made = document.importNode(from, true)
            made.setAttribute(MARK, id)
            root.replaceWith(made)
            roots.set(id, made)
            setForm(made, item.form)
            continue
          }
          morph(root, from, name => name === MARK)
          // Its fields as they were when sent what this answers (none sent yet: as they first were).
          const seen = Number.isInteger(item.seen) && item.seen > 0 ? (sentForms.get(id) ?? []).find(sent => sent.seq === item.seen)?.form ?? null : firsts.get(id)?.form ?? null
          setForm(root, item.form, null, seen)
        }
      } finally {
        watch.takeRecords()
        applying = false
      }
    })
    return null
  }

  // ── The script's window: the copies, under their floors in the stand-in chat ──
  const kept = new Map()
  const keyOf = (frame, id) => `${frame}:${id}`
  const sent = new Map()
  const dirty = new Set()
  /**
   * The copy of a piece: the element made of it, or, the script having put another in its place, that one. What the
   * script puts beside it (a style before it) is not it.
   */
  const rootOf = item => {
    if (item.root?.parentNode === item.box) return item.root
    item.root = [...item.box.children].find(el => !/^(STYLE|SCRIPT|LINK|META|TEMPLATE|NOSCRIPT)$/.test(el.tagName)) ?? null
    return item.root
  }
  // The card's own classes of each element of a copy (it has each twice there, as itself and as SillyTavern's custom-):
  // what the script did to either name is done to the class (settle).
  const classes = new WeakMap()
  const own = el => {
    const names = new Set(el.classList)
    classes.set(el, new Set([...names].filter(name => !(name.startsWith('custom-') && names.has(name.slice(7))))))
  }
  const register = root => {
    for (const el of [root, ...root.querySelectorAll('*')]) own(el)
  }
  const settle = root => {
    for (const el of [root, ...root.querySelectorAll('*')]) {
      const was = classes.get(el)
      if (!was) continue
      const now = new Set(el.classList)
      const twice = [...was].filter(name => !name.startsWith('custom-'))
      const before = new Set([...was, ...twice.map(name => `custom-${name}`)])
      if (now.size === before.size && [...now].every(name => before.has(name))) continue
      const base = name => (name.startsWith('custom-') && !was.has(name) ? name.slice(7) : name)
      const plain = twice.some(name => now.has(name))
      const custom = twice.some(name => now.has(`custom-${name}`))
      let out
      // All of it written anew, in SillyTavern's names or (of two or more) in the card's own: as written.
      if (twice.length && ((!plain && custom) || (twice.length > 1 && plain && !custom))) out = new Set([...now].map(base))
      else {
        // Each class taken off as either name; each added as either.
        out = new Set([...was].filter(name => (twice.includes(name) ? now.has(name) && now.has(`custom-${name}`) : now.has(name))))
        for (const name of now) if (!before.has(name)) out.add(base(name))
      }
      const wanted = [...out, ...[...out].filter(name => !name.startsWith('custom-')).map(name => `custom-${name}`)]
      if (wanted.length !== now.size || wanted.some(name => !now.has(name))) el.setAttribute('class', wanted.join(' '))
      classes.set(el, out)
    }
  }
  let flushTimer = 0
  const flush = () => {
    flushTimer = 0
    const byFrame = new Map()
    for (const key of dirty) {
      const item = kept.get(key)
      if (!item) continue
      const root = rootOf(item)
      if (root) settle(root)
      // `seen`: the player's doing this answers (the frame keeps its fields as they were then): sent again after each.
      const out = root ? { id: item.id, seen: item.seen, html: htmlOf(root, true), form: formOf(root) } : { id: item.id, seen: item.seen, gone: true }
      const sign = JSON.stringify(out)
      if (sent.get(key) === sign) continue
      sent.set(key, sign)
      if (!byFrame.has(item.frame)) byFrame.set(item.frame, [])
      byFrame.get(item.frame).push(out)
    }
    dirty.clear()
    for (const [frame, items] of byFrame) post('mirrorPatch', { frame, items })
  }
  const touch = key => {
    dirty.add(key)
    if (!flushTimer) flushTimer = setTimeout(flush, 30)
  }
  const watch = new MutationObserver(records => {
    for (const record of records) {
      const node = record.target.nodeType === 1 ? record.target : record.target.parentElement
      const box = node?.closest?.(`[${BOX}]`)
      if (box && kept.has(box.getAttribute(BOX))) touch(box.getAttribute(BOX))
    }
  })
  const withCustom = root => {
    for (const node of [root, ...root.querySelectorAll('[class]')]) for (const name of [...node.classList]) if (!name.startsWith('custom-')) node.classList.add(`custom-${name}`)
    return root
  }
  // Placed under floor `id` (a floor past the chat's end has none: one gone, or one not told of yet).
  const place = () => {
    for (const item of kept.values()) {
      const text = floorText(item.messageId)
      if (text && item.box.parentNode !== text) text.append(item.box)
      else if (!text) item.box.remove()
    }
  }
  const drop = key => {
    kept.get(key)?.box.remove()
    kept.delete(key)
    sent.delete(key)
  }
  window.addEventListener('message', event => {
    const m = event.source === host && event.data?.agentTavernMirror
    if (!m || typeof m.frame !== 'string') return
    // The reply's frame is gone (taken away, the chat drawn anew): its copies go with it.
    if (m.op === 'drop') {
      for (const [key, item] of [...kept]) if (item.frame === m.frame) drop(key)
      return
    }
    if (m.op === 'put') {
      for (const id of Array.isArray(m.gone) ? m.gone : []) drop(keyOf(m.frame, id))
      for (const piece of Array.isArray(m.items) ? m.items : []) {
        const from = parse(piece?.html)
        if (!from) continue
        const key = keyOf(m.frame, String(piece.id))
        const had = kept.get(key)
        const root = had && rootOf(had)
        if (root) {
          // Its frame loaded again (the same piece as it first was): shown there as the copy has it now. Another piece in
          // its place: the copy made like it.
          had.seen = 0
          had.form = Array.isArray(piece.form) ? piece.form : null
          sent.delete(key)
          if (had.first !== piece.html) {
            had.first = String(piece.html ?? '')
            morph(root, withCustom(from), () => false)
            setForm(root, piece.form)
            register(root)
          }
          touch(key)
          continue
        }
        const box = document.createElement('div')
        box.setAttribute(BOX, key)
        // Laid out (a script may measure it) but out of sight, and no part of what the script's window shows: fixed, it
        // makes nothing of the stand-in chat scroll.
        box.style.cssText = `position:fixed;left:-99999px;top:0;width:${Math.max(40, Math.min(4000, Number(piece.width) || 600))}px`
        const made = document.importNode(withCustom(from), true)
        box.append(made)
        setForm(made, piece.form)
        register(made)
        kept.set(key, { frame: m.frame, id: String(piece.id), messageId: Number.isInteger(m.messageId) ? m.messageId : 0, box, root: made, first: String(piece.html ?? ''), seen: 0, form: Array.isArray(piece.form) ? piece.form : null })
        sent.set(key, JSON.stringify({ id: String(piece.id), seen: 0, html: htmlOf(made, true), form: formOf(made) }))
        watch.observe(box, { subtree: true, childList: true, attributes: true, characterData: true })
      }
      place()
    } else if (m.op === 'event') {
      const key = keyOf(m.frame, String(m.id ?? ''))
      const item = kept.get(key)
      const root = item && rootOf(item)
      if (!root || !EVENTS.includes(m.type)) return
      let target = root
      for (const i of Array.isArray(m.path) ? m.path : []) {
        target = Number.isInteger(i) ? target.children[i] : null
        if (!target) return
      }
      if (Number.isInteger(m.seq) && m.seq > 0) item.seen = m.seq
      // The fields the player changed since what the frame last sent (a box ticked there is ticked already; ticked here by
      // the click done again); not the ones the script has changed since (a field it cleared, the key's release after).
      const form = Array.isArray(m.form) ? m.form : null
      setForm(root, form, m.type === 'click' ? target : null, item.form)
      if (form) item.form = form
      const init = { bubbles: true, cancelable: true, composed: true, ...plainInit(m.init) }
      const event = m.type === 'click' || m.type === 'dblclick' ? new MouseEvent(m.type, { ...init, view: window, detail: m.type === 'dblclick' ? 2 : 1 })
        : m.type === 'keydown' || m.type === 'keyup' ? new KeyboardEvent(m.type, init)
        : m.type === 'input' ? new InputEvent('input', { ...init, cancelable: false })
        : new Event(m.type, init)
      try {
        target.dispatchEvent(event)
      } catch (error) {
        console.error(error)
      }
      // A value the script set (a field cleared) changes no markup: sent anyway.
      touch(key)
    }
  })
  // A copy's link or form goes nowhere from here (this window would leave its page): the script's handlers had it first.
  window.addEventListener('click', event => {
    if (event.target?.closest?.(`[${BOX}] a[href]`)) event.preventDefault()
  })
  window.addEventListener('submit', event => {
    if (event.target?.closest?.(`[${BOX}]`)) event.preventDefault()
  })
  // The copies of frames no longer on the page (the chat drawn anew, another branch) go with them.
  const prune = () => {
    if (!kept.size) return
    const frames = [...new Set([...kept.values()].map(item => item.frame))]
    call('mirrorAlive', { frames }).then(alive => {
      const live = new Set(Array.isArray(alive) ? alive : [])
      for (const [key, item] of [...kept]) if (!live.has(item.frame)) drop(key)
    }, () => {})
  }
  setInterval(prune, 15000)
  window.addEventListener('message', event => {
    if (event.source === host && event.data?.agentTavernChat) setTimeout(prune, 1500)
  })
  const mine = node => Boolean(node?.closest?.(`[${BOX}]`))
  // The replies drawn before this window was made sent their pieces to nobody: asked again.
  post('mirrorHello', {})
  return { place, mine }
}

/* Runs inside the frame. Self-contained: it is serialised with toString(). `makeFetch` is frameFetch, `makeMirror` frameMirror. */
function shimMain(ctx, makeFetch, olderLorebooks, indexedDb, makeAssets, makeMirror, interfaceVersion, hasMember, themeVars, reachHost, reachHtml, regexEngine, makeAudio, kinOf) {
  const reachHostHtml = html => reachHtml(html, reachHost)
  const host = window.parent
  // A floor's extra as SillyTavern keeps it: the model's own thinking before a reply (显示思考过程) in `reasoning`, which
  // a preset's script reads to take the story back out when the model wrote all of it as thinking.
  const extraOf = m => (typeof m.reasoning === 'string' && m.reasoning ? { reasoning: m.reasoning } : {})
  // A floor's other versions: the opening of a chat nobody has played yet has the card's other openings as its swipes, the
  // one it is on told by its text (the first where none is the same).
  const swipesOf = m => {
    if (m.message_id !== 0 || !(ctx.openings > 1)) return { swipe_id: 0, swipes: [m.message] }
    const texts = ctx.openingTexts || []
    const swipe_id = Math.max(0, Array.from({ length: ctx.openings }, (_x, i) => i > 0 && Boolean(texts[i]) && texts[i] === m.message).indexOf(true))
    return { swipe_id, swipes: Array.from({ length: ctx.openings }, (_x, i) => (i === swipe_id ? m.message : texts[i] ?? '')) }
  }
  // A floor of SillyTavern.chat.
  const stChatMessage = m => withVariables({ name: m.name, is_user: m.role === 'user', is_system: Boolean(m.hidden), mes: m.message, extra: extraOf(m), ...(m.role === 'user' ? {} : swipesOf(m)) }, m.message_id)
  // And the floor's variables on it, by swipe (`chat[i].variables[swipe_id]`), as MVU keeps them there: what getVariables gives
  // of that floor, read when asked for, so one just written is there; written, they go where replaceVariables puts them.
  // Not listed: a card that copies the whole chat does not copy every floor's state with it.
  const withVariables = (floor, id) => {
    const swipe = floor.swipe_id ?? 0
    const put = value => isObject(value) && write({ type: 'message', message_id: id }, clone(value))
    return Object.defineProperty(floor, 'variables', {
      configurable: true,
      get: () => Object.defineProperty([], swipe, { configurable: true, enumerable: true, get: () => clone(messageVars.get(id) ?? {}), set: put }),
      set: all => put(all && all[swipe]),
    })
  }
  // A page that writes itself anew (document.open, or document.write once loaded: a card that fetches its page and writes
  // it in) keeps this window and all this puts on it, but the browser takes every listener off: the page's answers were
  // no longer heard, and each call waited for ever. So the listeners put on the window here, while this script runs, are
  // put back after it (one still there is not added twice). Not load: it comes again for the new page.
  if (typeof Document === 'function' && document instanceof Document) {
    const listen = window.addEventListener
    const kept = []
    window.addEventListener = function (type, fn, options) {
      if (type !== 'load' && !options?.once) kept.push([type, fn, options])
      return listen.call(window, type, fn, options)
    }
    // Before the next script runs, however this one ends.
    Promise.resolve().then(() => {
      delete window.addEventListener
    })
    const again = () => {
      for (const one of kept) listen.call(window, ...one)
    }
    const { open, write, writeln } = document
    document.open = function (...args) {
      // With three, it is window.open.
      const out = open.apply(document, args)
      if (args.length < 3) again()
      return out
    }
    for (const [name, own] of [['write', write], ['writeln', writeln]]) {
      document[name] = function (...args) {
        const out = own.apply(document, args)
        again()
        return out
      }
    }
  }
  // A form submitted and not stopped by the card's own handler would load its action in the frame, the card's page gone
  // (as in SillyTavern no form ever leaves): the last to hear it, it stops it. One meant for a new window still opens.
  window.addEventListener('submit', event => {
    const form = event.target
    const target = String(event.submitter?.getAttribute?.('formtarget') || form?.getAttribute?.('target') || '').toLowerCase()
    const method = String(event.submitter?.getAttribute?.('formmethod') || form?.getAttribute?.('method') || '').toLowerCase()
    if (!event.defaultPrevented && target !== '_blank' && method !== 'dialog') event.preventDefault()
  })
  // Every request carries the frame's key (render.js htmlFrame): a page the frame was sent on to does not have it.
  const post = (op, args) => host.postMessage({ agentTavernCall: ctx.frame, agentTavernKey: ctx.key, op, args }, '*')
  // A press of the player's in here, said to the page before this frame's code hears it (takePress): a finger's when it is
  // lifted, and a click that came without either (by the keyboard held long, or a reader of the screen).
  let pressedAt = 0
  const tellPress = event => {
    if (!event.isTrusted || event.repeat || (event.type === 'pointerdown' && event.pointerType !== 'mouse') || (event.type === 'pointerup' && event.pointerType === 'mouse')) return
    if (event.type === 'click' && Date.now() - pressedAt < 1000) return
    pressedAt = Date.now()
    post('press')
  }
  for (const type of ['pointerdown', 'pointerup', 'keydown', 'click']) addEventListener(type, tellPress, true)
  // ── A card's (or a preset's) scripts' window (web/card-scripts.js): each script a module of its own, in one page, as
  // they share SillyTavern's page there. `ctx.scripts`: [{ key, id, name }] in order; their code is in the page as data
  // (#agent-tavern-scripts), each loaded from an address of its own. Which script calls what is each script's own (its
  // id, its variables, its buttons) is told, in this order: by the script's own copy of the function, which its code is
  // given by name (`pinned`, ownOf below); by the nearest address in the call's stack (a program loaded from the web,
  // which has no copies); by the listener being run (`running`); else the last one told. The stack alone does not do:
  // WebKit drops a function from it when the call is the last thing it does (`() => getScriptId()`). ──
  const scriptList = Array.isArray(ctx.scripts) ? ctx.scripts : []
  // [address, script]: the script's own address, and those it loads its program from (a script that is only
  // `import 'https://…/index.js'` runs none of its own code: the stack names that address, and the files beside it).
  const scriptAddresses = []
  let lastCaller = scriptList[0] || null
  let callerWarned = false
  let pinned = null
  let running = null
  /** The script that called, as far as it can be told (see above); null when nothing tells. */
  const identify = () => {
    if (scriptList.length <= 1) return scriptList[0] || null
    if (pinned) return (lastCaller = pinned)
    // Deep enough to reach the script through a library's own calls (V8 keeps ten by default).
    const limit = Error.stackTraceLimit
    let stack = ''
    try {
      if (typeof limit === 'number') Error.stackTraceLimit = 60
      stack = String(new Error().stack || '')
    } catch {}
    if (typeof limit === 'number') Error.stackTraceLimit = limit
    let found = null
    let at = Infinity
    let size = 0
    for (const [address, script] of scriptAddresses) {
      const i = stack.indexOf(address)
      // The nearest; of two at one place (a folder and a file in it), the longer.
      if (i < 0 || i > at || (i === at && address.length <= size)) continue
      at = i
      size = address.length
      found = script
    }
    if (found) lastCaller = found
    return found || running
  }
  /** The script that called, for one of its own; the last one told when the stack does not say (a function passed on bound). */
  const callerScript = () => {
    const found = identify()
    if (found || scriptList.length <= 1) return found
    if (!callerWarned) {
      callerWarned = true
      console.warn(`[酒馆] 认不出是哪个脚本在调用，按「${lastCaller && lastCaller.name}」算`) // i18n-ignore: for the card's scripts, inside its frame
    }
    return lastCaller
  }
  /** One of this window's scripts by its id (or key, or name), as a script names another: getVariables({ type: 'script', script_id }). */
  const scriptNamed = id => scriptList.find(script => script.id === id || script.key === id || script.name === id) || null
  /** Which script an error came from, by the address in its stack or file. */
  const scriptOf = text => {
    for (const [address, script] of scriptAddresses) if (String(text || '').includes(address)) return script
    return null
  }
  /**
   * The addresses each script's code names to load a program from (.js, .mjs), and their folders (a bundle's other
   * files): each for the one script that names it, none for an address or a folder two of them name.
   */
  const webAddresses = codes => {
    const named = codes.map(code => {
      const urls = new Set()
      for (const text of String(code).match(/https?:\/\/[^\s'"`<>()\\]+/g) || []) {
        if (!/\.m?js(?:$|[?#])/.test(text)) continue
        try {
          const url = new URL(text)
          urls.add(url.href)
          // Its folder, when it is deeper than a host's top folders (not all of a CDN's /npm/).
          const folder = url.pathname.slice(0, url.pathname.lastIndexOf('/') + 1)
          if (folder.split('/').filter(Boolean).length >= 2) urls.add(url.origin + folder)
        } catch {}
      }
      return urls
    })
    const users = new Map()
    for (const urls of named) for (const url of urls) users.set(url, (users.get(url) || 0) + 1)
    return named.map(urls => [...urls].filter(url => users.get(url) === 1))
  }
  // What is each script's own, by name, and where each takes its option ({ type: 'script' } is then that script's, also
  // when it is used after a wait: updateVariablesWith with a function that waits).
  const OWN_CALLS = ['getScriptId', 'getScriptName', 'getIframeName', 'getVariables', 'replaceVariables', 'updateVariablesWith', 'insertOrAssignVariables', 'insertVariables', 'deleteVariable', 'eventOn', 'eventMakeLast', 'eventMakeFirst', 'eventOnce', 'eventOnButton', 'eventClearEvent', 'eventClearAll', 'errorCatched']
  const OPTION_AT = { getVariables: 0, replaceVariables: 1, updateVariablesWith: 1, insertOrAssignVariables: 1, insertVariables: 1, deleteVariable: 1 }
  /** A script's own copies of those functions: each call of one is that script's. */
  const ownOf = script => {
    const own = {}
    for (const name of OWN_CALLS) {
      const fn = window[name]
      if (typeof fn !== 'function') continue
      const at = OPTION_AT[name]
      // A function of the variables is the script's by its option, wherever that is used from (what the function it is
      // given calls of another script's is still that other's); the rest by `pinned`, while they run.
      own[name] = at !== undefined
        ? function (...args) {
            const option = args[at]
            if (option && typeof option === 'object' && option.type === 'script' && (option.script_id === undefined || option.script_id === null || option.script_id === '')) args[at] = { ...option, script_id: script.key }
            return fn.apply(this, args)
          }
        : function (...args) {
            const before = pinned
            pinned = script
            try {
              return fn.apply(this, args)
            } finally {
              pinned = before
            }
          }
    }
    return own
  }
  /** The names of OWN_CALLS a script's code can be given: not one it declares or imports itself (declared twice, it would not load). */
  const OWN_DECLARED = new RegExp('\\b(?:const|let|var|class|function\\*?|import|as)\\s+(NAMES)\\b|[{,\\[]\\s*(NAMES)(?=\\s*[},=\\]])|:\\s*(NAMES)(?=\\s*[},=])'.replace(/NAMES/g, OWN_CALLS.join('|')), 'g')
  const ownNames = code => {
    const taken = new Set()
    for (const found of String(code).matchAll(OWN_DECLARED)) taken.add(found[1] || found[2] || found[3])
    return OWN_CALLS.filter(name => !taken.has(name))
  }
  if (scriptList.length) {
    let ran = false
    // Asked for by the line put before a script's code (below): its copies; and, before anything it loads runs, that it
    // is the one starting (what a program from the web calls with no telling is then its own).
    // (Asking for them is also the sign that the script's own code has begun: one that fails after that is not loaded again.)
    const begun = new Set()
    Object.defineProperty(window, '__agentTavernOwn', {
      value: i => {
        begun.add(scriptList[i])
        return ownOf(scriptList[i])
      },
    })
    Object.defineProperty(window, '__agentTavernEnter', { value: i => void (lastCaller = scriptList[i] || lastCaller) })
    // A script that did not load with that line before it (a name declared in a way ownNames does not see, or the line's
    // own address not loading here) is loaded again as it is, once, if its own code has not begun.
    const plain = new Map()
    const loadPlain = script => {
      const again = script && !begun.has(script) ? plain.get(script) : null
      if (!again) return false
      plain.delete(script)
      again()
      return true
    }
    Object.defineProperty(window, '__agentTavernPlain', { value: i => void loadPlain(scriptList[i]) })
    // The code in the page, named for the stack: where no address of its own can be made here, or one made does not load
    // (an old WebView that loads no module from blob: in a frame like this one; the release check on 7dbcef5 found the
    // script then never ran, nothing said).
    const inline = (text, i, write) => {
      const name = `agent-tavern-script-${i}.js`
      scriptAddresses.push([name, scriptList[i]])
      const source = `${text}\n//# sourceURL=${name}`
      if (write) return document.write(`<script type="module">${source.replace(/<\/script/gi, '<\\/script')}<\/script>`)
      const tag = document.createElement('script')
      tag.type = 'module'
      tag.textContent = source
      document.head.append(tag)
    }
    // A script whose address did not load (nor anything it imports): in the page instead, once. Its code never ran (a
    // module that fails to load runs none of it), so it runs once in all.
    const inPage = new Map()
    Object.defineProperty(window, '__agentTavernFailed', {
      value: i => {
        const again = inPage.get(scriptList[i])
        if (!again) return
        inPage.delete(scriptList[i])
        again()
      },
    })
    // Called from the page right after the scripts' code (render.js puts it there): each written in as a module of its
    // own while the page is read, so they run as module scripts in a page do, in order, before DOMContentLoaded.
    Object.defineProperty(window, '__agentTavernRunScripts', {
      value: () => {
        if (ran) return
        ran = true
        const data = document.getElementById('agent-tavern-scripts')
        let codes = []
        try {
          codes = JSON.parse(data ? data.textContent : '[]')
        } catch {}
        if (data) data.remove()
        if (scriptList.length > 1) webAddresses(scriptList.map((_, i) => codes[i] ?? '')).forEach((urls, i) => urls.forEach(url => scriptAddresses.push([url, scriptList[i]])))
        const blobOf = code => {
          try {
            return URL.createObjectURL(new Blob([code], { type: 'text/javascript' }))
          } catch {
            return ''
          }
        }
        scriptList.forEach((script, i) => {
          const own = reachHost(codes[i])
          let code = own
          if (scriptList.length > 1) {
            // On its first line, so that its lines keep their numbers.
            const names = ownNames(own)
            const enter = blobOf(`__agentTavernEnter(${i})`)
            // `let`: a script may put its own function in place of one of these names.
            const copies = names.length ? `let { ${names.join(', ')} } = __agentTavernOwn(${i});` : `__agentTavernOwn(${i});`
            code = `${enter ? `import "${enter}";` : ''}${copies}${own}`
            // In the page (below), the one starting told by a line of its own: an import from blob: would not load there.
            inPage.set(script, () => inline(`__agentTavernEnter(${i});${copies}${own}`, i))
            plain.set(script, () => {
              const address = blobOf(own)
              if (!address) return inline(own, i)
              scriptAddresses.push([address, script])
              const tag = document.createElement('script')
              tag.type = 'module'
              tag.src = address
              tag.onerror = () => inline(own, i)
              document.head.append(tag)
            })
          } else inPage.set(script, () => inline(own, i))
          const address = blobOf(code)
          if (address) {
            scriptAddresses.push([address, script])
            document.write(`<script type="module" src="${address}" onerror="__agentTavernFailed(${i})"><\/script>`)
          } else {
            // No addresses of its own here: the code in the page.
            inPage.delete(script)
            inline(scriptList.length > 1 ? code.replace(/^import "[^"]*";/, '') : code, i, true)
          }
        })
      },
    })
    // A script's error, named: the page says so once for one that fails as it starts.
    // Whole for the 错误日志 (Safari puts the code it ran in the message: 「$(async function () {…}) is not a
    // function」 was 300 characters of code on a toast with nothing to read the rest in); `line` of the script's own code
    // (the line put before it is on its first line, so its lines keep their numbers).
    const failed = (text, message, line = 0, stack = '') => {
      const script = scriptOf(text)
      // The page's own address says nothing, and is long where it is the code that loaded it (frame-world.js).
      if (/^data:/.test(location.href)) stack = String(stack || '').split(location.href.replace(/#.*$/, '')).join('page')
      if (script) post('scriptError', { script: script.name, message: String(message || '').slice(0, 2000), line: Number(line) || 0, stack: String(stack || '').slice(0, 2000) })
    }
    window.addEventListener('error', event => {
      const stack = (event.error && event.error.stack) || ''
      const where = `${event.filename || ''}\n${stack}`
      // Not read as a program (the line put before it, most likely): loaded again as it is. One that has begun and
      // then fails this way (JSON.parse of something broken) has simply failed.
      if (event.error instanceof SyntaxError && loadPlain(scriptOf(where))) return
      // A line counts in the script's own file only (written into the page, it would count in the page).
      failed(where, event.message, /^blob:/.test(event.filename || '') ? event.lineno : 0, stack)
    })
    // What the player turned off in the plugin's 权限 is no failure of the script's: said nowhere.
    const turnedOff = reason => Boolean(reason) && (reason.code === 'not-allowed' || reason.code === 'NOT_ALLOWED')
    window.addEventListener('unhandledrejection', event => turnedOff(event.reason) || failed((event.reason && event.reason.stack) || '', (event.reason && event.reason.message) || event.reason, 0, (event.reason && event.reason.stack) || ''))
  }
  // CicaTavern.onSheet: the card's code that hears each change of the player's sheet.
  const sheetListeners = new Set()
  // CicaTavern.onSim: code in a card or plugin frame that hears each change of the 2D venue board.
  const simListeners = new Set()
  // CicaTavern.plugin.onMessage: a plugin's code that hears what another of its frames posted (plans/19 第八节 5).
  const pluginListeners = new Set()
  // CicaTavern.navigation.onChange: another chat or card is open (told to those the player lets read the lists).
  const placeListeners = new Set()
  // CicaTavern.plugins (web/plugin-interop.js): what other plugins say (`on`), and what this one answers them (`handle`).
  const othersListeners = new Set()
  const othersHandlers = new Map()
  const othersOn = (type, listener) => {
    if (typeof listener !== 'function') return () => {}
    const one = { type: String(type ?? ''), listener }
    othersListeners.add(one)
    return () => othersListeners.delete(one)
  }
  const othersHandle = (type, handler) => {
    if (typeof handler !== 'function') return () => {}
    const name = String(type ?? '')
    othersHandlers.set(name, handler)
    call('pluginsHandle', { type: name, on: true }).catch(error => {
      if (othersHandlers.get(name) === handler) othersHandlers.delete(name)
      report(error)
    })
    return () => {
      // One put in its place since stays.
      if (othersHandlers.get(name) !== handler) return
      othersHandlers.delete(name)
      call('pluginsHandle', { type: name, on: false }).catch(() => {})
    }
  }
  const othersSaid = ({ ask, type, data, from }) => {
    if (!ask) {
      for (const one of [...othersListeners]) if (one.type === type) Promise.resolve().then(() => one.listener({ type, data: clone(data), from: clone(from) })).catch(error => report(error))
      return
    }
    const handler = othersHandlers.get(type)
    if (!handler) return post('pluginsAnswer', { ask, none: true })
    Promise.resolve().then(() => handler({ type, data, from })).then(value => post('pluginsAnswer', { ask, value: clone(value) })).catch(error => {
      console.error(error)
      post('pluginsAnswer', { ask, error: String((error && error.message) || error) })
    })
  }
  // 通知 (plans/56 第三节): who hears what the app saved (CicaTavern.context.onCompaction, memory.onChange, vn.onChange),
  // each notice once (its eventId).
  const noticeListeners = { context: new Set(), memory: new Set(), vn: new Set(), voice: new Set() }
  const NOTICE_TO = { compaction: ['context'], compactionStarted: ['context'], compactionFailed: ['context'], compactionEdited: ['context'], compactionDropped: ['context'], memory: ['memory'], reload: ['context', 'memory', 'vn'], vn: ['vn'], speakStart: ['voice'], speakEnd: ['voice'] }
  const noticesHeard = []
  // CicaTavern.scriptWindow: how this script's own window shows ('away', 'docked', 'big', 'full', 'split'), as the page
  // tells it (web/card-scripts.js tellModes: a script's window of itself, a plugin's panel and settings page of the
  // plugin's window), and who hears each change with whose doing it was.
  let windowMode = 'away'
  const windowListeners = new Set()
  const windowModeIs = (mode, by) => {
    if (!['away', 'docked', 'big', 'full', 'split'].includes(mode) || mode === windowMode) return
    windowMode = mode
    const said = { mode, by: ['player', 'plugin', 'script', 'app'].includes(by) ? by : 'app' }
    for (const listener of [...windowListeners]) {
      try {
        listener({ ...said })
      } catch (error) {
        console.error(error)
      }
    }
  }
  // CicaTavern.events (shared/frame-events.js): who hears which kind ('*': all but the reply as it is written, which the
  // page sends only to a frame that asked), and whether each has missed one since it last heard: the page numbers what it
  // tells this frame one by one, also while the frame was still loading.
  const eventListeners = new Set()
  let eventSeq = 0
  const eventIs = event => {
    if (event.seq !== eventSeq + 1) for (const one of eventListeners) one.missed = true
    eventSeq = event.seq
    for (const one of [...eventListeners]) {
      if (!one.kinds.includes(event.kind) && (event.kind === 'generation.stream' || !one.kinds.includes('*'))) continue
      const said = { ...event, missed: one.missed }
      one.missed = false
      try {
        one.listener(said)
      } catch (error) {
        console.error(error)
      }
    }
  }
  const streamHeard = () => [...eventListeners].some(one => one.kinds.includes('generation.stream'))
  const onEvents = (kinds, listener) => {
    if (typeof listener !== 'function') return () => {}
    const before = streamHeard()
    const one = { kinds: (Array.isArray(kinds) ? kinds : [kinds]).map(String), listener, missed: false }
    eventListeners.add(one)
    if (streamHeard() !== before) post('eventStream', { on: true })
    return () => {
      const heard = streamHeard()
      if (eventListeners.delete(one) && streamHeard() !== heard) post('eventStream', { on: false })
    }
  }
  // CicaTavern.ui.menu, ui.message (web/frame-ui.js draws them): what to run when the player presses one of ours. A
  // message's by the floor's node, which stays its when floors before it go.
  const menuPresses = new Map()
  const messagePresses = new Map()
  const pressed = ({ kind, key, node, button, ...said }) => {
    const run = kind === 'menu' ? menuPresses.get(key) : messagePresses.get(node)?.[button]
    if (!run) return
    Promise.resolve().then(() => run(said)).catch(error => report(error))
  }
  const menuAdd = (options, onClick) => {
    const { id, label, where, hint, role } = options && typeof options === 'object' ? options : {}
    const own = String(id ?? '').trim()
    if (!own || !String(label ?? '').trim()) throw new Error('ui.menu.add 要写 id 和 label') // i18n-ignore: for the frame's own code
    if (!['message', 'chat'].includes(where)) throw new Error("ui.menu.add 的 where 只能是 'message' 或 'chat'") // i18n-ignore: for the frame's own code
    if (typeof onClick !== 'function') throw new Error('ui.menu.add 的第二个参数要是函数') // i18n-ignore: for the frame's own code
    const key = `${where}/${own}`
    menuPresses.set(key, onClick)
    call('uiMenu', { add: true, key, where, label: String(label), hint: String(hint ?? ''), role: role === 'user' || role === 'assistant' ? role : '' }).catch(error => {
      if (menuPresses.get(key) === onClick) menuPresses.delete(key)
      report(error)
    })
    return () => {
      // One put in its place since stays.
      if (menuPresses.get(key) !== onClick) return
      menuPresses.delete(key)
      call('uiMenu', { key }).catch(() => {})
    }
  }
  const messageSet = async (messageId, what) => {
    const { badge, tone, note, buttons } = what && typeof what === 'object' ? what : {}
    const own = (Array.isArray(buttons) ? buttons : []).filter(one => one && String(one.label ?? '').trim())
    const node = await call('uiMessage', { messageId: Number(messageId), badge: String(badge ?? ''), tone: String(tone ?? ''), note: String(note ?? ''), buttons: own.map(one => String(one.label)) })
    if (!node) return false
    if (own.length) messagePresses.set(node, own.map(one => (typeof one.onClick === 'function' ? one.onClick : null)))
    else messagePresses.delete(node)
    return true
  }
  const uiDialog = options => {
    const { title, text, buttons, input } = options && typeof options === 'object' ? options : {}
    return call('uiDialog', {
      title: String(title ?? ''),
      text: String(text ?? ''),
      buttons: (Array.isArray(buttons) ? buttons : []).map(one => (one && typeof one === 'object' ? { label: String(one.label ?? ''), danger: one.danger === true } : { label: String(one ?? '') })),
      input: input ? { value: String(input.value ?? ''), placeholder: String(input.placeholder ?? ''), long: input.long === true } : null,
    })
  }
  // Slash commands of this frame's code (web/slash-commands.js keeps them and asks for one here): CicaTavern.commands, and
  // SillyTavern's SlashCommandParser below. By a number of their own: the same name registered again is another command.
  const commandRuns = new Map()
  let commandsMade = 0
  const commandSet = async (spec, run) => {
    const id = ++commandsMade
    commandRuns.set(id, run)
    const refused = await call('commandSet', { ...spec, id }).catch(error => {
      commandRuns.delete(id)
      throw error
    })
    if (refused) commandRuns.delete(id)
    return { id, refused }
  }
  const commandOff = id => {
    if (commandRuns.delete(id)) call('commandSet', { id, off: true }).catch(() => {})
  }
  /** What a command gave, as the page can have it. What cannot be sent (a function, an object round itself) is nothing: the command did its work. */
  const commandGave = value => {
    try {
      return typeof value === 'string' ? value : clone(value) ?? ''
    } catch {
      return ''
    }
  }
  const commandRun = ({ run, id, ...said }) => {
    const own = commandRuns.get(id)
    if (!own) return post('commandAnswer', { run, none: true })
    Promise.resolve().then(() => own(said)).then(value => {
      post('commandAnswer', { run, value: commandGave(value) })
    }).catch(error => {
      console.error(error)
      post('commandAnswer', { run, error: String((error && error.message) || error) })
    })
  }
  const commandRegister = async options => {
    const { name, help, aliases, args, run } = options && typeof options === 'object' ? options : {}
    if (typeof run !== 'function') throw Object.assign(new Error('commands.register 要写 name 和 run'), { code: 'invalid' }) // i18n-ignore: for the frame's own code
    const { id } = await commandSet({
      name: String(name ?? ''), help: String(help ?? ''), aliases: (Array.isArray(aliases) ? aliases : []).map(String),
      args: (Array.isArray(args) ? args : []).map(one => ({ name: String((one && one.name) ?? ''), about: String((one && one.about) ?? '') })),
    }, ({ args: given, text, chatId, by }) => run({ args: given, text, chatId, by }))
    return () => commandOff(id)
  }
  // CicaTavern.compaction (web/plugin-compaction.js keeps who writes the story archive, and asks for it here).
  let compactWriter = null
  const compactRuns = new Map() // run → its AbortController
  const compactProvide = async write => {
    if (typeof write !== 'function') throw Object.assign(new Error('compaction.provide 要传一个函数'), { code: 'invalid' }) // i18n-ignore: for the frame's own code
    await call('compactSet', {})
    const own = compactWriter = { write }
    return () => {
      // One put in its place since stays.
      if (compactWriter !== own) return
      compactWriter = null
      call('compactSet', { off: true }).catch(() => {})
    }
  }
  const compactAsked = ({ run, cancel, task }) => {
    if (cancel) return compactRuns.get(run)?.abort()
    const own = compactWriter
    if (!own) return post('compactAnswer', { run, none: true })
    const stop = new AbortController()
    compactRuns.set(run, stop)
    Promise.resolve().then(() => own.write({ ...task, signal: stop.signal })).then(value => {
      if (value === null || value === undefined) return post('compactAnswer', { run, none: true })
      const given = typeof value === 'string' ? { summary: value } : value
      if (typeof given.summary !== 'string') throw new Error('compaction.provide 的函数要返回存档的文字，或 { summary, memory }') // i18n-ignore: as above
      post('compactAnswer', { run, summary: given.summary, memory: given.memory && typeof given.memory === 'object' ? clone(given.memory) : null })
    }).catch(error => {
      console.error(error)
      post('compactAnswer', { run, error: String((error && error.message) || error), code: error && typeof error.code === 'string' ? error.code : '' })
    }).finally(() => compactRuns.delete(run))
  }
  // CicaTavern.model, .chat, .memory.add… (web/frame-api.js): `modelStreams` those that hear their text as it comes.
  const modelStreams = new Map()
  let modelCalls = 0
  const preparers = new Map(), preparing = new Map(), prepareKeys = new WeakMap()
  function registerPreparation({ id, priority, timeoutMs, historyLimit, prepare }) {
    if (!ctx.plugin) throw Object.assign(Error('plugin only'), { code:'unavailable' })
    if (typeof prepare !== 'function' || typeof id !== 'string' || !id.trim() || id.length > 80 ||
        !Number.isInteger(historyLimit ?? 12) || historyLimit < 0 || historyLimit > 50 ||
        !Number.isFinite(priority ?? 0) || !Number.isInteger(timeoutMs ?? 30000) || timeoutMs < 1 || timeoutMs > 120000) throw TypeError('sendPipeline.register: id / prepare')
    const token = ++modelCalls
    preparers.set(token, prepare)
    appApi('sendPipeline.register', { action:'register', token, id, priority, timeoutMs, historyLimit }).catch(error => {
      preparers.delete(token)
      console.error(error)
    })
    return () => {
      if (preparers.delete(token)) appApi('sendPipeline.register', { action:'off', token }).catch(() => {})
    }
  }
  async function prepareSend({ key, token, data, stop }) {
    if (stop) return preparing.get(stop)?.abort()
    const fn = preparers.get(token)
    if (!fn) return
    const controller = new AbortController()
    preparing.set(key, controller)
    prepareKeys.set(controller.signal, key)
    const answer = value => appApi('sendPipeline.register', { action:'answer', key, ...value }).catch(() => {})
    try {
      const messages = Object.freeze(data.messages.map(item => Object.freeze(item)))
      const reportProgress = (value, total) => {
        const current = typeof value === 'object' ? value?.current : value
        if (typeof value === 'object') total = value?.total
        if (controller.signal.aborted || !Number.isSafeInteger(current) || !Number.isSafeInteger(total) || current < 0 || total < 1 || current > total) return
        appApi('sendPipeline.register', { action:'progress', key, current, total }).catch(() => {})
      }
      const result = await fn(Object.freeze({ ...data, messages, signal:controller.signal, reportProgress }))
      if (!controller.signal.aborted) await answer({ result:result == null ? null : { context:result.context, cut:!!result.cut } })
    } catch {
      if (!controller.signal.aborted) await answer({ failed:true })
    } finally {
      preparing.delete(key)
      controller.abort()
    }
  }
  const appApi = async (method, args = {}) => call('appApi', { method, args: clone(args) })
  const reach = async (method, ...args) => call('pluginReach', { method, args: args.map(clone) })
  const listenTo = (set, listener) => {
    if (typeof listener !== 'function') return () => {}
    set.add(listener)
    return () => set.delete(listener)
  }
  let seq = 0
  const pending = new Map()
  // What our input box holds, kept current by the host (see broadcastInput).
  let draft = String(ctx.input || '')
  const call = (op, args) =>
    new Promise((resolve, reject) => {
      const id = ++seq
      pending.set(id, { resolve, reject })
      host.postMessage({ agentTavernCall: ctx.frame, agentTavernKey: ctx.key, id, op, args }, '*')
    })
  // IndexedDB, which an opaque-origin frame is refused: one of its own, kept by the page (frame-idb.js).
  if (indexedDb) indexedDb({ call, frame: ctx.frame })
  // navigator.locks, which an opaque-origin frame has but may not use ("Access to the Locks API is denied"): locks held
  // within this frame, as a card's program takes one to keep two of its own steps apart (魂穿古代当神豪's 抽取绑定礼).
  try {
    const held = new Map() // name → { mode, count }
    const waiting = []
    const free = (name, mode) => {
      const now = held.get(name)
      return !now || (mode === 'shared' && now.mode === 'shared')
    }
    const pump = () => {
      for (let i = 0; i < waiting.length; i++) {
        if (!free(waiting[i].name, waiting[i].mode)) continue
        waiting.splice(i--, 1)[0].start()
      }
    }
    const request = (name, ...rest) => {
      const callback = rest.pop()
      const options = rest[0] || {}
      const mode = options.mode === 'shared' ? 'shared' : 'exclusive'
      return new Promise((resolve, reject) => {
        if (typeof callback !== 'function') return reject(new TypeError('callback is not a function'))
        const aborted = () => options.signal.reason === undefined ? new DOMException('', 'AbortError') : options.signal.reason
        if (options.signal?.aborted) return reject(aborted())
        const start = () => {
          const now = held.get(name)
          held.set(name, { mode, count: (now?.count ?? 0) + 1 })
          Promise.resolve()
            .then(() => callback({ name, mode }))
            .then(resolve, reject)
            .finally(() => {
              const left = held.get(name)
              if (left && left.count > 1) left.count--
              else held.delete(name)
              pump()
            })
        }
        if (free(name, mode) && !waiting.some(item => item.name === name)) return start()
        // Held already: ifAvailable gets null at once, as the real one does.
        if (options.ifAvailable) return Promise.resolve().then(() => callback(null)).then(resolve, reject)
        waiting.push({ name, mode, start })
        options.signal?.addEventListener('abort', () => {
          const at = waiting.findIndex(item => item.start === start)
          if (at < 0) return
          waiting.splice(at, 1)
          reject(aborted())
        })
      })
    }
    const query = async () => ({ held: [...held].map(([name, { mode }]) => ({ name, mode })), pending: waiting.map(({ name, mode }) => ({ name, mode })) })
    Object.defineProperty(navigator, 'locks', { value: { request, query }, configurable: true })
  } catch {}
  // The app's theme (frame-theme.js): the --cica-* variables, and who hears a change (CicaTavern.ui). In a plugin's
  // frame they are on the root itself, over a value its page gives them; in a card's, the page's own word goes first.
  let theme = ctx.theme
  const themeListeners = new Set()
  const paintTheme = () => {
    const vars = Object.entries(themeVars(theme))
    const tag = document.querySelector('style[data-at-theme]')
    if (tag) tag.textContent = ':root{' + vars.map(([name, value]) => name + ':' + value).join(';') + '}'
    if (ctx.plugin) for (const [name, value] of vars) document.documentElement.style.setProperty(name, value)
  }
  const themeIs = next => {
    if (JSON.stringify(next) === JSON.stringify(theme)) return
    theme = next
    paintTheme()
    for (const listener of [...themeListeners]) {
      try {
        listener(clone(theme))
      } catch (error) {
        console.error(error)
      }
    }
  }
  if (ctx.plugin && theme) paintTheme()
  window.addEventListener('message', event => {
    if (event.source !== host) return
    const data = event.data
    if (data?.agentTavernTheme) themeIs(data.agentTavernTheme)
    if (data && typeof data.agentTavernMode === 'string') windowModeIs(data.agentTavernMode, data.by)
    if (data && typeof data.agentTavernInput === 'string') draft = data.agentTavernInput
    // The chat's state changed (a card saved it, or 编辑状态): the latest floor and the chat variables follow.
    // MVU's listeners hear it only when it is news here: not this frame's own write coming back as saved (`own`), and
    // not the state this frame has already. In SillyTavern a script's own replaceVariables fires no MVU event; here it
    // did, and a card that answers the event by writing again (星纹录's rules script stamps a new id each time)
    // went round for ever: a save, the event, a save… (plans/66 第三节第 4 条).
    if (data && data.agentTavernState && typeof data.agentTavernState === 'object') {
      const next = data.agentTavernState.state || {}
      const news = data.agentTavernState.own !== true && JSON.stringify(next) !== JSON.stringify(ctx.vars.latest || {})
      ctx.vars.latest = next
      messageVars.set(ctx.lastId, mvuShape(ctx.vars.latest))
      buckets.chat = chatShape()
      if (news) eventEmit('mag_variable_update_ended', messageVars.get(ctx.lastId)).catch(() => {})
    }
    // The chat moved on (a reply, 补写变量, 编辑状态, a swipe, a rollback): the latest floor, the messages near it and their
    // variables, as a frame made now would get them. A frame that lives on (a card script's window) read the chat as it
    // was when it opened and kept answering getVariables / getLastMessageId with that. `changed`: the variables changed,
    // so MVU's listeners hear it, as in SillyTavern after an update.
    if (data && data.agentTavernChat && typeof data.agentTavernChat === 'object') {
      const fresh = data.agentTavernChat
      if (Number.isInteger(fresh.lastId) && fresh.lastId >= 0) {
        for (const id of [...messageVars.keys()]) if (id > fresh.lastId) messageVars.delete(id)
        ctx.lastId = fresh.lastId
      }
      if (Array.isArray(fresh.messages)) {
        // The floors near the end, merged over what this frame has (floors past the new end go).
        const byId = new Map((ctx.messages || []).filter(m => m.message_id <= ctx.lastId).map(m => [m.message_id, m]))
        for (const m of fresh.messages) {
          // A floor sent without its variables (over the budget, app.js floorsWithState) keeps the ones it had here.
          if ('state' in m) {
            byId.set(m.message_id, m)
            messageVars.put(m.message_id, m.state)
          } else {
            const before = byId.get(m.message_id)
            byId.set(m.message_id, before && 'state' in before ? { ...m, state: before.state } : m)
          }
        }
        ctx.messages = [...byId.values()].sort((a, b) => a.message_id - b.message_id)
        chat.length = 0
        for (const m of ctx.messages) chat[m.message_id] = stChatMessage(m)
      }
      ctx.vars.latest = fresh.latest && typeof fresh.latest === 'object' ? fresh.latest : {}
      if (ctx.messageId === ctx.lastId) ctx.vars.message = ctx.vars.latest
      messageVars.set(ctx.lastId, mvuShape(ctx.vars.latest))
      buckets.chat = chatShape()
      if (fresh.changed) eventEmit('mag_variable_update_ended', messageVars.get(ctx.lastId)).catch(() => {})
    }
    // The player's sheet changed (a turn, a thing used, the card's variables): CicaTavern.sheet() and those listening.
    if (data && data.agentTavernSheet && typeof data.agentTavernSheet === 'object') {
      ctx.sheet = data.agentTavernSheet.sheet || null
      for (const listener of [...sheetListeners]) {
        try {
          listener(clone(ctx.sheet))
        } catch (error) {
          console.error(error)
        }
      }
    }
    if (data && data.agentTavernSim && typeof data.agentTavernSim === 'object') {
      ctx.sim = data.agentTavernSim.sim || null
      for (const listener of [...simListeners]) {
        try {
          listener(clone(ctx.sim))
        } catch (error) {
          console.error(error)
        }
      }
    }
    // Something the app saved, for a plugin with `system` (the page passes it on only to those: app.js noticeFrames).
    const told = data && data.agentTavernTold
    if (told && typeof told === 'object' && Number.isInteger(told.seq) && ctx.eventKinds.includes(told.kind)) eventIs(told)
    const notice = data && data.agentTavernNotice
    if (notice && typeof notice === 'object' && typeof notice.eventId === 'string' && NOTICE_TO[notice.kind] && noticesHeard.indexOf(notice.eventId) < 0) {
      noticesHeard.push(notice.eventId)
      if (noticesHeard.length > 200) noticesHeard.shift()
      const said = { chatId: String(notice.chatId || ''), nodeId: notice.nodeId || null, revision: notice.revision || null, eventId: notice.eventId, kind: notice.kind }
      for (const which of NOTICE_TO[notice.kind]) {
        for (const listener of [...noticeListeners[which]]) {
          try {
            listener({ ...said })
          } catch (error) {
            console.error(error)
          }
        }
      }
    }
    // The player pressed something of ours on the app's page (CicaTavern.ui.menu, ui.message).
    if (data && data.agentTavernUi && typeof data.agentTavernUi === 'object') pressed(data.agentTavernUi)
    // Another frame of the same plugin posted something (CicaTavern.plugin.post): to this frame's listeners.
    if (data && Object.prototype.hasOwnProperty.call(data, 'agentTavernPlugin')) {
      for (const listener of [...pluginListeners]) {
        try {
          listener(clone(data.agentTavernPlugin))
        } catch (error) {
          console.error(error)
        }
      }
    }
    if (ctx.plugin && data && data.agentTavernPlace && typeof data.agentTavernPlace === 'object') {
      for (const listener of [...placeListeners]) Promise.resolve().then(() => listener(clone(data.agentTavernPlace))).catch(error => report(error))
    }
    if (ctx.plugin && data && data.agentTavernPlugins && typeof data.agentTavernPlugins === 'object') othersSaid(data.agentTavernPlugins)
    // A command this frame registered was typed, or run by a script (CicaTavern.commands).
    if (data && data.agentTavernCommand && typeof data.agentTavernCommand === 'object') commandRun(data.agentTavernCommand)
    // The story archive asked of this frame, or no longer (CicaTavern.compaction).
    if (data?.agentTavernPrepare && ctx.plugin) prepareSend(data.agentTavernPrepare)
    if (data && data.agentTavernCompact && typeof data.agentTavernCompact === 'object') compactAsked(data.agentTavernCompact)
    // The chat's variables as saved now (another frame, or /setvar from STscript): this frame reads and writes over them.
    if (data && data.agentTavernChatVars && typeof data.agentTavernChatVars === 'object') {
      chatExtras = clone(data.agentTavernChatVars.vars || {})
      buckets.chat = chatShape()
    }
    // One of SillyTavern's events, as the page tells every frame (broadcastEvent), or a card's own event another frame
    // emitted (web/card-scripts.js deliver): to this frame's listeners, and no further (it has been everywhere it goes).
    if (data && data.agentTavernEvent && typeof data.agentTavernEvent.type === 'string') {
      emitHere(data.agentTavernEvent.type, Array.isArray(data.agentTavernEvent.args) ? data.agentTavernEvent.args : []).catch(error => console.error(error))
    }
    if (data && data.agentTavernRequest && typeof data.agentTavernRequest.id === 'string') answerRequest(data.agentTavernRequest)
    // Another frame of this card wrote its storage: this one's reads it, and its listeners hear it, as in one browser tab.
    if (data && data.agentTavernStorage && typeof data.agentTavernStorage.key === 'string' && ownStorage) {
      const { key, value } = data.agentTavernStorage
      const oldValue = ownStorage.getItem(key)
      ownStorage.receive(key, typeof value === 'string' ? value : null)
      try {
        window.dispatchEvent(new StorageEvent('storage', { key, oldValue, newValue: typeof value === 'string' ? value : null }))
      } catch {}
    }
    // An event a card's page dispatched on "SillyTavern's window" (parent.dispatchEvent, fakeParent below): here too.
    if (data && data.agentTavernParentEvent && typeof data.agentTavernParentEvent.type === 'string') {
      window.dispatchEvent(new CustomEvent(data.agentTavernParentEvent.type, { detail: data.agentTavernParentEvent.detail ?? null }))
    }
    // A model call this frame asked for (generate): the text so far, then the end.
    if (data && data.agentTavernApiStream && data.agentTavernApiStream.frame === ctx.frame) {
      const { id, text } = data.agentTavernApiStream
      const hear = modelStreams.get(id)
      if (hear) Promise.resolve().then(() => hear(String(text))).catch(error => report(error))
    }
    if (data && data.agentTavernStream && data.agentTavernStream.frame === ctx.frame) {
      const { id, full, delta, done } = data.agentTavernStream
      if (delta) {
        eventEmit('js_stream_token_received_incrementally', delta, id).catch(() => {})
        eventEmit('js_stream_token_received_fully', full, id).catch(() => {})
      }
      if (done) eventEmit('js_generation_ended', full, id).catch(() => {})
    }
    // Addresses this card may now reach through the app (see fetch below).
    if (data && Array.isArray(data.agentTavernRelay)) relayedFetch.allow(data.agentTavernRelay)
    // The presets as they are now (a script changed the one in use, or the chat switched): getPreset reads these.
    if (data && data.agentTavernPresets && typeof data.agentTavernPresets === 'object') presetInfo = data.agentTavernPresets
    // The chat's regexes and the audio lists as they are now, for a frame made with them (frameHolds).
    if (data && data.agentTavernRegexes && regexes) regexes = data.agentTavernRegexes
    if (data && data.agentTavernAudio && audio) for (const kind of Object.keys(data.agentTavernAudio)) Object.assign(audio.channels[kind], data.agentTavernAudio[kind])
    // What there is by name now (app.js tellFramesNames): a preset, a persona, a card or a lorebook was made, renamed or
    // deleted, or the chat goes by another.
    if (data && data.agentTavernNames && typeof data.agentTavernNames === 'object') {
      const { books: now, ...others } = data.agentTavernNames
      Object.assign(books, now)
      Object.assign(ctx, others)
    }
    // An API call the page made for this frame (see fetch below): its status and headers, the body in pieces, the end.
    if (data && data.agentTavernFetch && data.agentTavernFetch.frame === ctx.frame) {
      const { id, head, chunk, done } = data.agentTavernFetch
      const entry = fetches.get(id)
      if (entry && head) entry.head(head)
      if (entry && chunk) entry.chunk(chunk)
      if (entry && done) entry.done()
    }
    if (data && data.agentTavernReply === ctx.frame && pending.has(data.id)) {
      const { resolve, reject } = pending.get(data.id)
      pending.delete(data.id)
      if (data.ok) resolve(data.value)
      // `code` (plugin.storage's refusals: STORAGE_CODES in installFrameBridge) says which refusal it is, in any language.
      else reject(Object.assign(new Error(data.error || '失败'), typeof data.code === 'string' ? { code: data.code } : {})) // i18n-ignore: for the card's scripts, inside its frame
    }
  })
  const unsupported = name => (..._args) => {
    console.warn(`[酒馆] ${name} 在这里不可用`) // i18n-ignore: for the card's scripts, inside its frame
    return Promise.reject(new Error(`酒馆不支持 ${name}`)) // i18n-ignore: for the card's scripts, inside its frame
  }

  // ── What only a page from a secure address is given ──
  // A frame loaded as one world with its pages (ctx.world, frame-world.js) is not one, on whatever address the app is:
  // the browser then leaves these out. An id is made here; copying (right after the player clicks in the frame, as the
  // browser has it) and crypto.subtle are done by the app's page where that has them (ctx.secure), a key staying there, one
  // that stands for it here. Elsewhere (a phone on the LAN) a card finds them missing, as before.
  const keysHere = new WeakMap()
  const keyFrom = ({ id, type, extractable, algorithm, usages }) => {
    const key = { type, extractable, algorithm, usages }
    keysHere.set(key, id)
    return key
  }
  const forPage = (value, deep = true) => {
    if (keysHere.has(value)) return { agentTavernSecretKey: keysHere.get(value) }
    return deep && isObject(value) && Object.getPrototypeOf(value) === Object.prototype ? Object.fromEntries(Object.entries(value).map(([name, one]) => [name, forPage(one, false)])) : value
  }
  const subtle = Object.fromEntries(['digest', 'generateKey', 'importKey', 'exportKey', 'sign', 'verify', 'encrypt', 'decrypt', 'deriveBits', 'deriveKey', 'wrapKey', 'unwrapKey'].map(name => [name, async (...args) => {
    const { value, key, pair } = await call('subtle', { name, args: args.map(one => forPage(one)) })
    return key ? keyFrom(key) : pair ? { publicKey: keyFrom(pair.publicKey), privateKey: keyFrom(pair.privateKey) } : value
  }]))
  // The rest a frame here has and may not use: there, and refused as ever, so that a card that tries goes its other way
  // (`caches.open(…).catch`) instead of not finding the name. What none of this can stand for keeps the frame as it was
  // (shared/frame-world.js worldNeed).
  const refuse = (message, name = 'NotAllowedError') => async () => {
    throw name === 'TypeError' ? new TypeError(message) : new DOMException(message, name)
  }
  const noCopy = refuse('The Clipboard API has been blocked because of a permissions policy applied to the current document.')
  const clipboard = {
    writeText: text => call('copy', { text: String(text) }).then(() => {}, error => {
      throw new DOMException(error.message, 'NotAllowedError')
    }),
    write: noCopy, readText: noCopy, read: noCopy,
  }
  const noStorage = refuse('The operation is not supported in this context.', 'TypeError')
  const refusedNames = {
    clipboard,
    storage: { estimate: noStorage, persist: noStorage, persisted: noStorage, getDirectory: refuse('Storage directory access is denied because the context is sandboxed.', 'SecurityError') },
    mediaDevices: { getUserMedia: refuse('Invalid security origin', 'SecurityError'), getDisplayMedia: refuse('Access is denied.'), enumerateDevices: async () => [], addEventListener() {}, removeEventListener() {} },
    wakeLock: { request: refuse('Access to Screen Wake Lock features is disallowed by permissions policy') },
  }
  const denied = message => () => {
    throw new DOMException(message, 'SecurityError')
  }
  const secureStandIns = win => {
    const { crypto, navigator } = win
    const put = (on, name, value) => Object.defineProperty(on, name, { value, configurable: true, writable: true })
    if (crypto && !crypto.randomUUID) {
      put(crypto, 'randomUUID', () => '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, c => (Number(c) ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (Number(c) / 4)))).toString(16)))
    }
    if (!ctx.secure) return
    if (crypto && !crypto.subtle) put(crypto, 'subtle', subtle)
    for (const [name, value] of Object.entries(refusedNames)) if (!(name in navigator)) put(navigator, name, value)
    const deny = (on, name, message) => name in on || Object.defineProperty(on, name, { get: denied(message), configurable: true })
    deny(navigator, 'serviceWorker', 'Service worker is disabled because the context is sandboxed.')
    deny(win, 'caches', 'Cache storage is disabled because the context is sandboxed.')
    put(win, 'isSecureContext', true)
  }
  if (ctx.world) secureStandIns(window)

  // ── Storage: opaque-origin frames throw on localStorage / cookies ──
  let ownStorage = null
  // localStorage is kept by the page and the server, each card's or plugin's in a space of its own (compat.js
  // FRAME_OWNER_CHARS), no limit they share. `room`: what it may still keep, told when the frame is made and again by the page after every save of
  // any of its frames, less what this frame sent that the page has not answered yet (the reviewer's 第 7 条 on 5233e11). A
  // save past it throws there and then, as a full browser storage does; one the page refused after all (another of its
  // frames got there first) is taken back here.
  function makeStorage(seed, persist) {
    const data = new Map(Object.entries(seed || {}))
    let told = persist && typeof ctx.storageRoom === 'number' ? ctx.storageRoom : Infinity
    // Saves sent, not answered yet: id → how much more each keeps.
    const onTheWay = new Map()
    let sent = 0
    const room = () => {
      let more = 0
      for (const one of onTheWay.values()) more += one
      return told - more
    }
    if (persist) {
      window.addEventListener('message', event => {
        if (event.source !== host || !event.data) return
        if (typeof event.data.agentTavernStorageRoom === 'number') told = event.data.agentTavernStorageRoom
        // The server said no to a save the page let through (another tab or device had saved): what it keeps, here too.
        const reset = event.data.agentTavernStorageReset
        if (reset && typeof reset === 'object' && reset.data && typeof reset.data === 'object') {
          data.clear()
          for (const [key, value] of Object.entries(reset.data)) if (typeof value === 'string') data.set(key, value)
          onTheWay.clear()
          if (typeof reset.room === 'number') told = reset.room
        }
      })
    }
    const cost = (key, value) => JSON.stringify(key).length + JSON.stringify(value).length + 2
    const save = (key, value, before, more) => {
      if (!persist) return
      const id = ++sent
      onTheWay.set(id, more)
      call('storage', { key, value }).then(answer => {
        onTheWay.delete(id)
        if (!answer || typeof answer !== 'object') return
        if (typeof answer.room === 'number') told = answer.room
        if (!answer.refused) return
        // Refused: back to what was there, if nothing changed it since.
        if (value === null ? !data.has(key) : data.get(key) === value) {
          if (before === null) data.delete(key)
          else data.set(key, before)
        }
        console.error(`[酒馆] localStorage「${key.slice(0, 60)}」没有存进去：存储空间满了`) // i18n-ignore: for the card's scripts, inside its frame
      }, () => onTheWay.delete(id))
    }
    const full = () => {
      try {
        return new DOMException('存储已满：每张卡或每个插件最多存约 50 万字，这次没存进去', 'QuotaExceededError') // i18n-ignore: for the card's scripts, inside its frame
      } catch {
        return Object.assign(new Error('QuotaExceededError'), { name: 'QuotaExceededError' })
      }
    }
    const storage = {
      get length() {
        return data.size
      },
      key: index => [...data.keys()][index] ?? null,
      getItem: key => (data.has(String(key)) ? data.get(String(key)) : null),
      setItem: (key, value) => {
        const k = String(key)
        const v = String(value)
        const before = data.has(k) ? data.get(k) : null
        const more = cost(k, v) - (before === null ? 0 : cost(k, before))
        if (more > room()) throw full()
        data.set(k, v)
        save(k, v, before, more)
      },
      removeItem: key => {
        const k = String(key)
        if (!data.has(k)) return
        const before = data.get(k)
        data.delete(k)
        save(k, null, before, -cost(k, before))
      },
      clear: () => {
        for (const [key, value] of [...data]) {
          data.delete(key)
          save(key, null, value, -cost(key, value))
        }
      },
    }
    // Another frame of the card wrote this (in SillyTavern they share one storage): taken, not sent back. Not one of its
    // keys (a card lists them with Object.keys).
    Object.defineProperty(storage, 'receive', {
      value: (key, value) => {
        if (value === null) data.delete(String(key))
        else data.set(String(key), String(value))
      },
    })
    return storage
  }
  for (const [name, seed, persist] of [['localStorage', ctx.storage, true], ['sessionStorage', {}, false]]) {
    try {
      void window[name].length
    } catch {
      try {
        const made = makeStorage(seed, persist)
        if (persist) ownStorage = made
        Object.defineProperty(window, name, { value: made, configurable: true })
      } catch {}
    }
  }
  try {
    void document.cookie
  } catch {
    try {
      Object.defineProperty(document, 'cookie', { get: () => '', set: () => {}, configurable: true })
    } catch {}
  }

  // ── Small lodash-like helpers ──
  const clone = value => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)))
  // The presets as a script frame got them (web/card-scripts.js, GET /api/chats/:id/th-preset): { names, loaded,
  // inUse, editable }. Only the one the chat uses is read whole; changes go to the app, which saves them.
  var presetInfo = ctx.presets || null
  // The chat's regexes ({ global, preset, character }, as saved) and the audio channels, in a frame whose code may ask
  // for them (frameHolds): null in any other, which asks the page and gets a promise.
  var regexes = (regexEngine && ctx.regexes) || null
  var audio = makeAudio && ctx.audio ? { lists: makeAudio(), channels: ctx.audio } : null
  // Their names alone are in every frame.
  const presetsKnown = () => presetInfo || ctx.presetNames || { names: [], loaded: '' }
  const saysInUse = name => name === undefined || name === null || name === 'in_use'
  const isInUse = name => saysInUse(name) || (Boolean(name) && name === presetsKnown().loaded)
  // loadPreset answers at once and is done a moment later (`to` what it goes to): till then this frame has the content of
  // the one before, and what goes by the chat's preset (a model call, a command) waits for it.
  let switching = null
  const readPreset = name => {
    if (!presetInfo) throw new Error('这个界面读不到预设：只有脚本（酒馆助手脚本库里的）能读') // i18n-ignore: for the card's scripts, inside its frame
    if (!isInUse(name)) throw new Error(`只能读这个对话正在用的预设，读不到「${name}」：别的预设用 updatePresetWith 读和改`) // i18n-ignore: for the card's scripts, inside its frame
    if (switching) throw new Error('预设正在切换，这时读到的还是原来那个：先等 loadPreset 换好') // i18n-ignore: for the card's scripts, inside its frame
    return clone(presetInfo.inUse)
  }
  // The player's presets, personas, cards and lorebooks (web/library-api.js; the server's library-writes.mjs answers as Tavern
  // Helper does, by the same names). A picture goes as the Blob it is: the page makes it a PNG.
  const isBlob = value => typeof Blob === 'function' && value instanceof Blob
  // A keyword or a regex may be given as a RegExp, as Tavern Helper takes it: written as text ('/foo/i'), which is read as one.
  const plain = value => JSON.parse(JSON.stringify(value, (key, one) => (Object.prototype.toString.call(one) === '[object RegExp]' ? String(one) : one)))
  const sent = value => (value === undefined ? null : isBlob(value) ? value : isObject(value) && isBlob(value.avatar) ? { ...plain({ ...value, avatar: null }), avatar: value.avatar } : plain(value))
  const library = async (method, ...args) => call('appApi', { method, args: args.map(sent) })
  // By its name while another is on its way in: 'in_use' will be that one then.
  const presetAt = name => (saysInUse(name) || (!switching && isInUse(name)) ? 'in_use' : String(name))
  // It as SillyTavern's preset file (server/http.mjs thPresetInfo): the entries' texts and the scripts are in `inUse`.
  const stInUse = () => {
    const { st, inUse } = clone({ st: presetInfo.st, inUse: presetInfo.inUse })
    st.prompts.forEach((prompt, i) => prompt.marker || (prompt.content = inUse.prompts[i].content))
    if (st.extensions.tavern_helper === null) st.extensions.tavern_helper = inUse.extensions.tavern_helper
    return st
  }
  // The one in use as this frame has it: the page tells it each change before the call that made it is answered.
  const presetNow = async name => {
    await switching
    return presetInfo && isInUse(name) ? readPreset(name) : library('getPreset', presetAt(name))
  }
  const presetSaved = async name => {
    await switching
    return library('getPreset', presetAt(name))
  }
  /** One thing read, changed by `updater` and written back, → as it is then. */
  const updated = async (now, updater, write, read) => {
    const next = await updater(now)
    await write(next === undefined ? now : next)
    return read()
  }
  const contentText = async content => (isBlob(content) ? content.text() : String(content === undefined || content === null ? '' : content))
  // Tavern Helper hands back SillyTavern's own answer to an import.
  const responseOf = value => new Response(JSON.stringify(value), { status: 200, headers: { 'Content-Type': 'application/json' } })
  const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value)
  const toPath = path => (Array.isArray(path) ? path : String(path).replace(/\[(\w+)\]/g, '.$1').split('.').filter(Boolean))
  const getPath = (object, path) => toPath(path).reduce((at, key) => (at == null ? undefined : at[key]), object)
  const hasPath = (object, path) => {
    const keys = toPath(path)
    let at = object
    for (const key of keys) {
      if (at == null || !Object.prototype.hasOwnProperty.call(at, key)) return false
      at = at[key]
    }
    return true
  }
  const setPath = (object, path, value) => {
    const keys = toPath(path)
    let at = object
    keys.slice(0, -1).forEach((key, i) => {
      if (at[key] == null || typeof at[key] !== 'object') at[key] = /^\d+$/.test(keys[i + 1]) ? [] : {}
      at = at[key]
    })
    at[keys.at(-1)] = value
    return object
  }
  const unsetPath = (object, path) => {
    const keys = toPath(path)
    const parent = keys.length > 1 ? getPath(object, keys.slice(0, -1)) : object
    if (parent == null || !(keys.at(-1) in Object(parent))) return false
    delete parent[keys.at(-1)]
    return true
  }
  const merge = (target, source, onlyMissing = false) => {
    for (const [key, value] of Object.entries(source || {})) {
      if (isObject(value) && isObject(target[key])) merge(target[key], value, onlyMissing)
      else if (!onlyMissing || !(key in target)) target[key] = clone(value)
    }
    return target
  }

  // ── Variables ──
  // Our story state is MVU's `stat_data`. Message variables expose it both ways
  // (`vars.stat_data.x` and `vars.x`) so MVU and plain cards both find it.
  const MVU_KEYS = ['stat_data', 'display_data', 'delta_data', 'initialized_lorebooks']
  const mvuShape = state => ({ ...clone(state || {}), stat_data: clone(state || {}), display_data: clone(state || {}), delta_data: {}, initialized_lorebooks: {} })
  // Each floor's variables, put in MVU's shape when first read: a frame of a long chat gets several floors of what can be a
  // big state, and cloning each three times as the frame opened was most of what opening it cost. `put` keeps a floor's
  // state as it came, `set` a shape made already (a card's own write).
  const messageVars = (() => {
    const shaped = new Map()
    const plain = new Map()
    return {
      has: id => shaped.has(id) || plain.has(id),
      get: id => {
        if (!shaped.has(id) && plain.has(id)) {
          shaped.set(id, mvuShape(plain.get(id)))
          plain.delete(id)
        }
        return shaped.get(id)
      },
      set: (id, value) => {
        plain.delete(id)
        shaped.set(id, value)
      },
      put: (id, state) => {
        shaped.delete(id)
        plain.set(id, state)
      },
      delete: id => Boolean(plain.delete(id) | shaped.delete(id)),
      keys: () => [...new Set([...shaped.keys(), ...plain.keys()])],
    }
  })()
  for (const m of ctx.messages || []) messageVars.put(m.message_id, m.state)
  messageVars.put(ctx.messageId, ctx.vars.message)
  messageVars.put(ctx.lastId, ctx.vars.latest)
  // Chat variables: the latest state (as MVU cards read it there too) under what the card saved for this chat.
  let chatExtras = clone(ctx.vars.chat || {})
  const chatShape = () => merge(mvuShape(ctx.vars.latest), chatExtras)
  const buckets = {
    chat: chatShape(),
    global: clone(ctx.vars.global || {}),
    preset: clone(ctx.vars.preset || {}),
    character: clone(ctx.vars.character || {}),
    // A script frame's own (web/card-scripts.js): its author's settings, as last saved here.
    script: clone(ctx.vars.script || {}),
    extension: {},
  }
  // A scripts' window: each script's own, by its key (`ctx.vars.scripts`).
  const scriptVars = new Map(scriptList.map(script => [script.key, clone((ctx.vars.scripts || {})[script.key] || {})]))
  /** Whose variables `type: 'script'` means: the one it names (script_id), else the one calling. */
  const scriptFor = option => {
    const named = option && option.script_id !== undefined && option.script_id !== null && option.script_id !== ''
    const script = named ? scriptNamed(String(option.script_id)) : callerScript()
    if (!script) throw new Error(named ? `这个窗口里没有脚本「${option.script_id}」` : '认不出是哪个脚本') // i18n-ignore: for the card's scripts, inside its frame
    return script
  }
  /**
   * The story state a message-variable write means: MVU's `stat_data` when the card
   * changed it, else the plain keys it changed (a card that keeps its variables at
   * the top). null when nothing of the state changed.
   */
  const stateOf = (before, after) => {
    if (!isObject(after)) return null
    const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)
    if (isObject(after.stat_data) && !same(after.stat_data, before.stat_data)) return clone(after.stat_data)
    const plain = value => Object.fromEntries(Object.entries(value || {}).filter(([key]) => !MVU_KEYS.includes(key)))
    return same(plain(after), plain(before)) ? null : plain(after)
  }
  // Saving the latest state waits a moment, so a card writing field by field saves once.
  let pendingState = null
  let stateTimer = 0
  const saveState = state => {
    pendingState = state
    clearTimeout(stateTimer)
    stateTimer = setTimeout(flushState, 250)
  }
  /** The state still waiting to be saved, saved now. */
  async function flushState() {
    clearTimeout(stateTimer)
    if (!pendingState) return
    const next = pendingState
    pendingState = null
    await call('state', { state: next }).catch(error => console.warn('[酒馆] 变量没有保存：', error.message)) // i18n-ignore: for the card's scripts, inside its frame
  }
  const messageIdOf = id => {
    if (id === undefined || id === 'latest') return ctx.lastId
    const n = Number(id)
    return n < 0 ? ctx.lastId + 1 + n : n
  }
  const read = (option = {}) => {
    const type = (option && option.type) || 'chat'
    if (type === 'message') {
      const id = messageIdOf(option.message_id)
      if (id < 0 || id > ctx.lastId) throw new Error(`楼层 ${option.message_id} 不存在`) // i18n-ignore: for the card's scripts, inside its frame
      if (!messageVars.has(id)) messageVars.set(id, {})
      return messageVars.get(id)
    }
    if (type === 'script' && scriptList.length) return scriptVars.get(scriptFor(option).key)
    return buckets[type] ?? (buckets[type] = {})
  }
  // The top-level keys a write changed: the app saves only those over what is saved now, so keys a turn's
  // template or another frame wrote after this frame opened are kept (app.js frameHandlers, patchVars).
  const changesOf = (before, after) => {
    const set = {}
    for (const [key, value] of Object.entries(after || {})) if (JSON.stringify(value) !== JSON.stringify((before || {})[key])) set[key] = value
    const unset = Object.keys(before || {}).filter(key => !Object.prototype.hasOwnProperty.call(after || {}, key))
    return { set, unset }
  }
  const write = (option = {}, value) => {
    const type = (option && option.type) || 'chat'
    if (type === 'message') {
      const id = messageIdOf(option.message_id)
      const before = messageVars.get(id) || {}
      messageVars.set(id, value)
      // The latest floor's state is the chat's state: saved (as 编辑状态 does). Earlier floors have moved on.
      const state = stateOf(before, value)
      if (state && id === ctx.lastId) saveState(state)
      else if (state) console.warn(`[酒馆] 只有最新一楼的变量会保存，第 ${id} 楼的改动只在这个界面里有效`) // i18n-ignore: for the card's scripts, inside its frame
      return
    }
    if (type === 'script' && scriptList.length) {
      const script = scriptFor(option)
      scriptVars.set(script.key, value)
      // Kept in this browser under that script (the page checks it is one of this window's).
      post('vars', { type, value, script: script.key })
      return
    }
    const before = buckets[type]
    buckets[type] = value
    if (type === 'chat') {
      // What the card keeps for this chat, without the state mirrored into it.
      const mirrored = new Set([...MVU_KEYS, ...Object.keys(ctx.vars.latest || {})])
      const extrasBefore = chatExtras
      chatExtras = Object.fromEntries(Object.entries(value || {}).filter(([key]) => !mirrored.has(key)))
      post('chatVars', { value: chatExtras, ...changesOf(extrasBefore, chatExtras) })
      return
    }
    // Kept in this browser between renders.
    if (type === 'global') post('vars', { type, value, ...changesOf(before, value) })
    else if (type === 'preset' || type === 'character' || (type === 'script' && ctx.scriptFrame)) post('vars', { type, value })
  }
  const getVariables = option => clone(read(option))
  const replaceVariables = (variables, option) => write(option, clone(variables || {}))
  const updateVariablesWith = (updater, option) => {
    const current = getVariables(option)
    const result = updater(current)
    if (result && typeof result.then === 'function') {
      return result.then(next => {
        replaceVariables(next ?? current, option)
        return next ?? current
      })
    }
    replaceVariables(result ?? current, option)
    return result ?? current
  }
  const insertOrAssignVariables = (variables, option) => updateVariablesWith(current => merge(current, variables), option)
  const insertVariables = (variables, option) => updateVariablesWith(current => merge(current, variables, true), option)
  const deleteVariable = (path, option) => {
    const current = getVariables(option)
    const removed = unsetPath(current, path)
    replaceVariables(current, option)
    return { variables: current, delete_occurred: removed }
  }
  const getAllVariables = () =>
    merge(merge(merge(merge({}, buckets.global), buckets.character), buckets.chat), read({ type: 'message', message_id: ctx.messageId }))

  // ── Messages ──
  const messageOf = m => ({
    message_id: m.message_id,
    name: m.name,
    role: m.role,
    is_hidden: Boolean(m.hidden),
    message: m.message,
    data: clone(messageVars.get(m.message_id) || mvuShape(m.state)),
    extra: extraOf(m),
  })
  // The frame's scripts' own macros (registerMacroLike), after the usual ones.
  const macroLikes = []
  const substitudeMacros = text => {
    let out = String(text ?? '')
      .replace(/\{\{user\}\}/gi, ctx.names.user)
      .replace(/\{\{char\}\}/gi, ctx.names.char)
      .replace(/\{\{lastMessageId\}\}/gi, String(ctx.lastId))
      .replace(/\{\{getvar::([^}]+)\}\}/gi, (_, key) => {
        const value = getPath(buckets.chat, key.trim())
        return value === undefined ? '' : typeof value === 'object' ? JSON.stringify(value) : String(value)
      })
    for (const macro of macroLikes) {
      const regex = new RegExp(macro.regex.source, macro.regex.flags.includes('g') ? macro.regex.flags : `${macro.regex.flags}g`)
      out = out.replace(regex, (...found) => {
        try {
          return String(macro.replace({ message_id: ctx.messageId, role: 'assistant' }, ...found))
        } catch (error) {
          console.error(error)
          return found[0]
        }
      })
    }
    return out
  }
  const getChatMessages = (range, option = {}) => {
    const text = substitudeMacros(range)
    const match = /^(-?\d+)(?:-(-?\d+))?$/.exec(text.trim())
    if (!match) return []
    let from = messageIdOf(match[1])
    let to = match[2] === undefined ? from : messageIdOf(match[2])
    if (from > to) [from, to] = [to, from]
    return (ctx.messages || [])
      .filter(m => m.message_id >= from && m.message_id <= to)
      .filter(m => !option.role || option.role === 'all' || m.role === option.role)
      .map(m => {
        const out = messageOf(m)
        const { swipe_id, swipes } = swipesOf(m)
        if (option.include_swipes || option.include_swipe) Object.assign(out, { swipe_id, swipes, swipes_data: swipes.map(() => out.data), swipes_info: swipes.map(() => ({})) })
        return out
      })
  }

  // ── Events: a local bus, so scripts that listen and emit among themselves work ──
  const listeners = new Map()
  // In a window of several scripts: which script put each listener there (its button's press reaches only its own, and
  // eventClearAll clears only its own, as each has a window of its own in Tavern Helper).
  const listenerOwner = new WeakMap()
  const several = scriptList.length > 1
  // A script the server runs too (it follows the variables, and registers slash commands, which are the page's) hears
  // there what the server says, and its own events and buttons: not here again.
  const heardThere = type => {
    if (!scriptList.some(script => script.onServer) || !identify()?.onServer) return false
    return !KNOWN_EVENTS.has(type) || ctx.events.server.includes(type)
  }
  const on = (type, fn, first = false) => {
    if (heardThere(type)) return { stop() {} }
    const list = listeners.get(type) || []
    if (!list.includes(fn)) first ? list.unshift(fn) : list.push(fn)
    listeners.set(type, list)
    sayRequestEars()
    // Whose it is, when the stack says: one of no telling is no script's own (every press of that name reaches it).
    if (several && typeof fn === 'function') {
      const owner = identify()
      if (owner) listenerOwner.set(fn, owner.key)
      else listenerOwner.delete(fn)
    }
    return { stop: () => removeListener(type, fn) }
  }
  const removeListener = (type, fn) => {
    listeners.set(type, (listeners.get(type) || []).filter(f => f !== fn))
    sayRequestEars()
  }
  // SillyTavern's events around a turn's request: the page is told whether this window listens for one, and sends the
  // request here before it goes (web/request-scripts.js; answerRequest below).
  const REQUEST_EVENTS = ['chat_completion_prompt_ready', 'generate_after_data', 'chat_completion_settings_ready']
  let requestEars = false
  function sayRequestEars() {
    const now = REQUEST_EVENTS.some(type => (listeners.get(type) || []).length)
    if (now === requestEars) return
    requestEars = now
    if (ctx.plugin) {
      if (now) console.warn('[酒馆] 插件不能用 SillyTavern 的事件改请求，改用 CicaTavern.transport.register') // i18n-ignore: for the plugin's author
      return
    }
    post('requestEars', { on: now })
  }
  /** The caller's own listeners (all of them in a window of one script; those of no telling for a caller of no telling). */
  const mine = () => {
    if (!several) return () => true
    const key = identify()?.key
    return fn => listenerOwner.get(fn) === key
  }
  const eventOnce = (type, fn) => {
    const once = (...data) => {
      removeListener(type, once)
      return fn(...data)
    }
    return on(type, once)
  }
  /** To this window's listeners only; `only`, a script's key: to that script's (its button pressed). */
  const emitHere = async (type, data = [], only = null) => {
    for (const fn of [...(listeners.get(type) || [])]) {
      if (only && several && listenerOwner.has(fn) && listenerOwner.get(fn) !== only) continue
      // While it runs (till its first wait), what it calls with no other telling is its script's.
      // (A listener of no telling run for a script's button: that script's.)
      const before = running
      const owner = listenerOwner.get(fn) || only
      running = several && owner ? scriptList.find(script => script.key === owner) || null : null
      let result
      try {
        result = fn(...data)
      } finally {
        running = before
      }
      await result
    }
  }
  const eventEmit = async (type, ...data) => {
    await emitHere(type, data)
    // An event of the card's own (a status bar's 重随 button) reaches the card's scripts on the server too, as in
    // SillyTavern it reaches its script frames; the page sends on only the names they listen for.
    if (typeof type === 'string' && type && !KNOWN_EVENTS.has(type)) {
      let args = []
      try {
        args = JSON.parse(JSON.stringify(data))
      } catch {
        // what cannot be sent as data stays here
      }
      post('scriptEvent', { type, args })
    }
  }
  // The event names (web/shared/th-api.js); the page tells the frames SillyTavern's as they happen (broadcastEvent).
  const tavern_events = { ...((ctx.events && ctx.events.tavern) || {}) }
  const iframe_events = { ...((ctx.events && ctx.events.iframe) || {}) }
  const mvu_events = { ...((ctx.events && ctx.events.mvu) || {}) }
  // SillyTavern's, Tavern Helper's and MVU's names: never a card's own.
  const KNOWN_EVENTS = new Set([...Object.values(tavern_events), ...Object.values(iframe_events), ...Object.values(mvu_events)])

  // ── Toasts, errors, slash commands ──
  const toast = level => (message, title) => post('toast', { level, text: String(message ?? ''), title: title ? String(title) : '' })
  const toastr = { success: toast('success'), info: toast('info'), warning: toast('warning'), error: toast('error'), clear() {}, remove() {}, options: {} }
  const report = (error, script = null) => {
    console.error(error)
    toastr.error(String((error && error.message) || error), several && script ? script.name : '')
  }
  // As Tavern Helper: show the error (named for the script that wrapped it, in a window of several), then throw it on.
  const errorCatched = fn => {
    const script = several ? callerScript() : null
    return (...args) => {
      try {
        const result = fn(...args)
        return result && typeof result.catch === 'function'
          ? result.catch(error => {
              report(error, script)
              throw error
            })
          : result
      } catch (error) {
        report(error, script)
        throw error
      }
    }
  }
  // Rejects on a command this app does not run, so the card takes its own way round. Variables written just before are
  // saved first: a /trigger right after a card's write (its opening) sends the turn from them.
  const triggerSlash = async command => {
    if (switching) await switching
    await flushState()
    return call('slash', { command: String(command ?? '') })
  }

  // ── Writing messages ──
  // { message_id, message?, data?, swipe_id? }: an unplayed chat's opening switched to another of the
  // card's (a welcome page's swipe), a message's text (this frame's floor or the latest), the latest floor's variables.
  const setMessage = async (item = {}) => {
    const id = messageIdOf(item.message_id)
    if (id === 0 && Number.isInteger(item.swipe_id)) {
      if (item.swipe_id >= ctx.openings) throw new Error(`没有第 ${item.swipe_id} 个开场白，或者对话已经开始`) // i18n-ignore: for the card's scripts, inside its frame
      return call('opening', { index: item.swipe_id })
    }
    // A reply with only its thinking gets its text first: its variables are worked out from that, and the script's own go over them.
    const floor = (ctx.messages || []).find(m => m.message_id === id)
    const textFirst = id > 0 && typeof item.message === 'string' && Boolean(item.message.trim()) && Boolean(floor) && floor.role !== 'user' && !String(floor.message || '').trim()
    if (isObject(item.data) && !textFirst) write({ type: 'message', message_id: id }, clone(item.data))
    if (typeof item.message === 'string') {
      // The opening of a chat nobody has played yet: it becomes the opening, its variables from its update blocks
      // (a card's start page that has the model write the opening and sets it as floor 0).
      if (id === 0 && ctx.lastId === 0) return call('opening', { text: item.message })
      // A floor's text written back as it was read (getChatMessages, change its data, setChatMessages): nothing to
      // change, so no floor it may not change (诡秘之主 does so with floor 0 at its first turn).
      if (item.message === (ctx.messages || []).find(m => m.message_id === id)?.message) return
      if (id !== ctx.messageId && id !== ctx.lastId) throw new Error('只能改这个界面所在的楼层或最新一楼') // i18n-ignore: for the card's scripts, inside its frame
      await call('editMessage', { messageId: id, text: item.message })
      if (isObject(item.data) && textFirst) write({ type: 'message', message_id: id }, clone(item.data))
    }
  }

  // ── A message as it is shown: the macros, the display regex this window knows of, and the marks of Markdown ──
  const ofThisCard = name => name === undefined || name === null || name === '' || name === 'current' || name === ctx.names.char
  // The cards by name and id, the chat's first; the personas, the one this chat is played as first, by the name it has here.
  const cardList = () => [{ id: ctx.cardId, name: ctx.names.char }, ...(ctx.characters || []).filter(card => card.id !== ctx.cardId)]
  // A number is SillyTavern.characterId (cardNumber): its place in `characters`, where the chat's card is the first.
  const cardAt = name => (ofThisCard(name) || name === ctx.cardId || name === `${ctx.names.char}.png` || String(name) === '0' || (/^\d+$/.test(String(name)) && characters[name] === characters[0]) ? 'current' : String(name))
  const readCard = async name => {
    // With no chat open there is none: its name, as ever.
    const card = await library('getCharacter', name).catch(error => {
      if (name !== 'current' || error.code !== 'not-found') throw error
      return { name: ctx.names.char }
    })
    return name === 'current' ? { ...card, avatar: (ctx.card && ctx.card.avatar) || '' } : card
  }
  // By their own names: a card may call the player something else in its story (ctx.names.user), and that is no persona.
  const personaList = () => {
    const { current = 'user', items = [] } = ctx.personas || {}
    const own = items.find(item => item.id === current)
    return [{ id: current, name: own ? own.name : ctx.names.user }, ...items.filter(item => item.id !== current)]
  }
  const personaAt = name => {
    const [{ id, name: called }, ...others] = personaList()
    // The id every persona had here once.
    if (name === 'user' && !others.some(item => item.id === name || item.name === name)) return 'current'
    return name === undefined || name === null || name === '' || name === 'current' || name === called || name === id ? 'current' : String(name)
  }
  /** `text` through the chat's regexes, by the engine the replies go through (shared/regex.js); as it is in a frame without them. */
  const regexed = (text, source, destination, depth) => {
    if (!regexes) return text
    const { applyScripts, regexTarget } = regexEngine
    return applyScripts(text, [...regexes.global, ...regexes.preset, ...regexes.character], { ...regexTarget(source, destination), depth: Number.isInteger(depth) ? depth : undefined, macros: substitudeMacros })
  }
  const displayedHtml = (text, { message_id = 'last' } = {}) => {
    const at = messageIdOf(message_id)
    const message = (ctx.messages || []).find(m => m.message_id === at)
    const shown = regexed(substitudeMacros(String(text ?? '')), message && message.role === 'user' ? 'user_input' : 'ai_output', 'display', ctx.lastId - at)
    return shown.split(/\n{2,}/).map(part => (/^\s*(?:<|```)/.test(part) ? part : `<p>${part
      .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
      .replace(/(^|[^*])\*([^*\n]+?)\*/g, '$1<em>$2</em>')
      .replace(/“[^”\n]*”|「[^」\n]*」/g, '<q>$&</q>')
      .replace(/\n/g, '<br>')}</p>`)).join('\n')
  }

  // ── Worldbooks ──
  const books = { own: '', mounted: [], global: [], chat: [], bound: '', library: [], ...(ctx.books || {}) }
  // The ones this chat uses first, then the rest of the library (Tavern Helper's getWorldbookNames: every imported book).
  const bookNames = () => [...new Set([books.own, ...books.mounted, ...books.global, ...books.chat, ...books.library].filter(Boolean))]
  const usedBookNames = () => [...new Set([books.own, ...books.mounted, ...books.global, ...books.chat].filter(Boolean))]
  // The card's own books, the main one first: the one in it, else the first mounted on it, as getCharacter names it.
  const charBooks = () => (books.own ? { primary: books.own, additional: [...books.mounted] } : { primary: books.mounted[0] || null, additional: books.mounted.slice(1) })
  const deleteWorldbook = name => library('deleteWorldbook', String(name ?? ''))
  const rebindGlobalWorldbooks = async names => void (await library('rebindGlobalWorldbooks', names))
  const rebindCharWorldbooks = async (name, bound) => void (await library('rebindCharWorldbooks', cardAt(name), bound))
  const getWorldbook = async name => call('worldbook', { action: 'get', name: String(name ?? '') })
  const replaceWorldbook = async (name, entries) => call('worldbook', { action: 'replace', name: String(name ?? ''), entries: plain(entries || []) })
  // A new book is this chat's (server/frames.mjs createChatBook). false: the chat has one of that name, as Tavern Helper answers.
  const createWorldbook = async (name, entries) => {
    const wanted = String(name ?? '').replace(/\s+/g, ' ').trim().slice(0, 100)
    const created = await call('worldbook', { action: 'create', name: wanted })
    if (created && !books.chat.includes(wanted)) books.chat.push(wanted)
    if (created && entries?.length) await replaceWorldbook(wanted, entries)
    return created
  }
  // The chat's own book (Tavern Helper's chat worldbook): one the chat reads is bound to it, null for none.
  const bindChatBook = async name => {
    if (name === null) {
      await call('worldbook', { action: 'bind', name: null })
      books.bound = ''
      return
    }
    const wanted = String(name ?? '').trim()
    if (!usedBookNames().includes(wanted)) throw new Error(`这个对话没有用名为「${wanted}」的世界书，绑不上：先在世界书里把它挂到这张卡上`) // i18n-ignore: for the card's scripts, inside its frame
    await call('worldbook', { action: 'bind', name: wanted })
    books.bound = wanted
  }
  // The server says which: another frame may have made it since this one was drawn.
  const getOrCreateChatBook = async name => {
    const { name: bound, created } = await call('worldbook', { action: 'chat', name: typeof name === 'string' ? name : '' })
    if (created && !books.chat.includes(bound)) books.chat.push(bound)
    books.bound = bound
    return bound
  }
  const createOrReplaceWorldbook = async (name, entries) => {
    const created = await createWorldbook(name, entries)
    if (!created) await replaceWorldbook(name, entries)
    return created
  }
  const updateWorldbookWith = async (name, updater) => {
    const entries = await getWorldbook(name)
    const next = (await updater(clone(entries))) ?? entries
    return replaceWorldbook(name, next)
  }
  const createWorldbookEntries = async (name, partials) => {
    const entries = await getWorldbook(name)
    let uid = entries.reduce((max, e) => Math.max(max, Number(e.uid) || 0), -1)
    const fresh = (partials || []).map(p => ({ ...plain(p), uid: ++uid }))
    const worldbook = await replaceWorldbook(name, [...entries, ...fresh])
    const added = new Set(fresh.map(e => e.uid))
    return { worldbook, new_entries: worldbook.filter(e => added.has(e.uid)) }
  }
  const deleteWorldbookEntries = async (name, predicate) => {
    const entries = await getWorldbook(name)
    const marks = entries.map(e => Boolean(predicate(e)))
    const worldbook = await replaceWorldbook(name, entries.filter((_e, i) => !marks[i]))
    return { worldbook, deleted_entries: entries.filter((_e, i) => marks[i]) }
  }

  // ── Model calls ──
  let generations = 0
  const generating = new Set() // the ids of those this frame has running
  const generate = async (config = {}, raw = false) => {
    if (config.custom_api && (config.custom_api.apiurl || config.custom_api.proxy_preset || config.custom_api.key)) throw new Error('酒馆不支持 custom_api：只用你在酒馆里选的模型') // i18n-ignore: for the card's scripts, inside its frame
    if (config.tools || config.json_schema || config.image) throw new Error('酒馆的 generate 不支持 tools、json_schema 和图片') // i18n-ignore: for the card's scripts, inside its frame
    const id = String(config.generation_id || `cica-${Date.now().toString(36)}-${++generations}`)
    await eventEmit('js_generation_requested', id, raw ? 'generateRaw' : 'generate', config)
    eventEmit('js_generation_started', id).catch(() => {})
    if (switching) await switching
    const strings = value => (isObject(value) ? Object.fromEntries(Object.entries(value).filter(([, v]) => typeof v === 'string')) : {})
    generating.add(id)
    return call('generate', {
      id,
      raw,
      config: {
        user_input: typeof config.user_input === 'string' ? config.user_input : '',
        should_stream: config.should_stream === true,
        ...(config.memoryModel === true ? { memoryModel: true } : {}),
        ...(config.memoryModelRef !== undefined ? { memoryModelRef: typeof config.memoryModelRef === 'string' ? config.memoryModelRef : '' } : {}),
        ...(config.memoryMaxTokens !== undefined ? { memoryMaxTokens: Number.isInteger(config.memoryMaxTokens) ? config.memoryMaxTokens : null } : {}),
        ...(config.memoryThinking !== undefined ? { memoryThinking: typeof config.memoryThinking === 'string' ? config.memoryThinking : null } : {}),
        max_chat_history: Number.isInteger(config.max_chat_history) ? config.max_chat_history : null,
        ordered_prompts: raw && Array.isArray(config.ordered_prompts) ? config.ordered_prompts.map(p => (typeof p === 'string' ? p : { role: String(p?.role ?? 'system'), content: String(p?.content ?? '') })) : null,
        overrides: strings(config.overrides),
      },
    }).finally(() => generating.delete(id))
  }

  // ── Audio (shared/card-audio.js): the page plays; this frame keeps the lists too where its code asks what is in them ──
  const audioRead = (action, type) => {
    if (!audio) return call('audio', { action, type })
    const channel = audio.channels[audio.lists.kindOf(type)]
    const { playing, time, duration, at } = channel.now
    const seconds = time + (playing ? (Date.now() - at) / 1000 : 0)
    return audio.lists.run(channel, { action }, '', { playing, progress: duration ? Math.min(100, Math.round((seconds / duration) * 100)) : 0 }).value
  }
  const audioCall = (action, type, given = {}) => {
    post('audio', { action, type, ...given })
    if (!audio) return
    const channel = audio.channels[audio.lists.kindOf(type)]
    const { does } = audio.lists.run(channel, { action, ...given })
    // Till the page says how it goes (tellAudio).
    if (does === 'play') channel.now = { playing: true, time: 0, duration: 0, at: Date.now() }
    else if (does === 'pause' || (does === 'settings' && !channel.settings.enabled)) channel.now = { ...channel.now, playing: false }
  }

  // ── Direct API calls: straight out first, the page as a way round (frameFetch) ──
  const fetches = new Map()
  const relayedFetch = makeFetch({ direct: window.fetch.bind(window), post, call, fetches, frame: ctx.frame, appOrigin: ctx.appOrigin, relayed: ctx.relay })
  window.fetch = relayedFetch

  // ── MVU ──
  const Mvu = {
    events: { ...mvu_events },
    getMvuData: option => getVariables(option || { type: 'message', message_id: 'latest' }),
    replaceMvuData: async (data, option) => replaceVariables(data, option || { type: 'message', message_id: 'latest' }),
    // The update commands in `message` applied to `oldData`, by the app's own parser; nothing is saved.
    parseMessage: async (message, oldData) => {
      const before = isObject(oldData?.stat_data) ? oldData.stat_data : oldData || {}
      const { state } = await call('mvuParse', { text: String(message ?? ''), state: before })
      return { ...clone(oldData || {}), stat_data: state, display_data: clone(state), delta_data: {} }
    },
    isDuringExtraAnalysis: () => false,
    getMvuVariable: (data, path, { default_value } = {}) => getPath(data && data.stat_data, path) ?? default_value,
    setMvuVariable: async (data, path, value) => {
      setPath(data.stat_data, path, value)
      return true
    },
  }
  const globals = { Mvu }

  const helper = {
    getVariables, replaceVariables, updateVariablesWith, insertOrAssignVariables, insertVariables, deleteVariable, getAllVariables,
    registerVariableSchema: () => {},
    getChatMessages,
    getLastMessageId: () => ctx.lastId,
    getCurrentMessageId: () => ctx.messageId,
    getMessageId: name => Number(/--(\d+)--/.exec(String(name))?.[1] ?? ctx.messageId),
    // A script's own in a scripts' window (web/card-scripts.js): as Tavern Helper names a script's frame, its id, its name.
    getIframeName: () => {
      const script = callerScript()
      return script ? `TH-script--${script.name}--${script.id || script.key}` : ctx.frameName
    },
    getScriptId: () => {
      const script = callerScript()
      return script ? script.id || script.key : ''
    },
    getScriptName: () => callerScript()?.name ?? '',
    getScriptInfo: () => '',
    replaceScriptInfo: () => {},
    getScriptButtons: () => [],
    replaceScriptButtons: () => {},
    updateScriptButtonsWith: () => [],
    appendInexistentScriptButtons: () => {},
    getButtonEvent: name => String(name),
    substitudeMacros,
    errorCatched,
    triggerSlash,
    // 小白X (LittleWhiteBox) names the same bridge STscript() in its message frames.
    STscript: triggerSlash,
    // A scripts' window is made again by the page (with the chat as it is now, not as it was), all its scripts with it.
    reloadIframe: () => (scriptList.length ? post('reload', {}) : location.reload()),
    eventOn: (type, fn) => on(type, fn),
    eventMakeLast: (type, fn) => on(type, fn),
    eventMakeFirst: (type, fn) => on(type, fn, true),
    eventOnce,
    eventOnButton: (name, fn) => on(String(name), fn),
    eventEmit,
    eventEmitAndWait: (type, ...data) => void eventEmit(type, ...data),
    eventRemoveListener: removeListener,
    // The caller's own (in a window of several scripts the others' stay, as each has a window of its own in Tavern Helper).
    eventClearEvent: type => {
      const own = mine()
      listeners.set(type, (listeners.get(type) || []).filter(fn => !own(fn)))
      sayRequestEars()
    },
    eventClearListener: fn => {
      listeners.forEach((list, type) => listeners.set(type, list.filter(f => f !== fn)))
      sayRequestEars()
    },
    eventClearAll: () => {
      const own = mine()
      listeners.forEach((list, type) => listeners.set(type, list.filter(fn => !own(fn))))
    },
    initializeGlobal: (name, value) => {
      globals[name] = value
      window[name] = value
    },
    waitGlobalInitialized: async name => {
      for (let i = 0; i < 100 && !(name in globals) && !(name in window); i++) await new Promise(r => setTimeout(r, 100))
      return globals[name] ?? window[name]
    },
    // ── Messages the card writes: this chat only ──
    setChatMessages: async list => {
      for (const item of Array.isArray(list) ? list : []) await setMessage(item)
    },
    setChatMessage: (values, messageId, option = {}) =>
      setMessage({ ...(typeof values === 'string' ? { message: values } : values || {}), message_id: messageId, ...(Number.isInteger(option?.swipe_id) ? { swipe_id: option.swipe_id } : {}) }),
    // The player's messages (a creation screen's sheet, a fight log) wait for the card's /trigger to send them as the
    // turn, whatever the card then does with the input box; messages from the character are added to the chat as they are.
    createChatMessages: async messages => {
      const list = (Array.isArray(messages) ? messages : []).filter(m => m && typeof m.message === 'string')
      if (!list.length) return
      await flushState()
      if (list.every(m => m.role === 'user')) {
        const text = list.map(m => m.message).join('\n\n')
        await call('input', { text, at: 'turn' })
        waitForTurn(text)
        return
      }
      return call('createMessages', { messages: list.map(m => ({ role: m.role === 'user' ? 'user' : 'assistant', text: m.message })) })
    },
    // Only the last messages, folded away as 回滚 does (they can be brought back).
    deleteChatMessages: async ids => call('deleteMessages', { ids: (Array.isArray(ids) ? ids : [ids]).map(id => messageIdOf(id)) }),

    // ── Audio: the page's player for card scripts (cardAudio below); what is in it is answered at once (audioCall) ──
    playAudio: (type, track) => audioCall('play', type, { audio: track }),
    pauseAudio: type => audioCall('pause', type),
    replaceAudioList: (type, list) => audioCall('replace', type, { list }),
    appendAudioList: (type, list) => audioCall('append', type, { list }),
    setAudioSettings: (type, settings) => audioCall('settings', type, { settings }),
    getAudioList: type => audioRead('list', type),
    getAudioSettings: type => audioRead('getSettings', type),
    getCurrentAudio: type => audioRead('current', type),

    // ── A script's own macros: in this frame's substitudeMacros (the page's messages and prompts are the server's) ──
    // The declared form (plans/58 第 1.5 节), registerMacroLike({ name, text }) or ({ name, replace: '变量路径' }): {{name}}
    // here, and kept by the server for the chat, so the turns put it in with no page open (till the script is off).
    // The function form is this frame's only: while the page is open, in its substitudeMacros.
    registerMacroLike: (regex, replace) => {
      if (regex && typeof regex === 'object' && !(regex instanceof RegExp)) {
        const name = typeof regex.name === 'string' ? regex.name.trim() : ''
        const text = typeof regex.text === 'string' ? regex.text : null
        const path = typeof regex.replace === 'string' ? regex.replace.trim() : ''
        if (!/^[^{}:\s][^{}:]{0,39}$/.test(name) || (text === null && !path)) return { unregister() {} }
        const key = name.toLowerCase()
        helper.unregisterMacroLike(key, { local: true })
        const pattern = new RegExp(`\\{\\{\\s*${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\}\\}`, 'gi')
        const read = () => {
          const value = getPath(buckets.chat, path)
          return value === undefined || value === null ? '' : typeof value === 'object' ? JSON.stringify(value) : String(value)
        }
        macroLikes.push({ regex: pattern, replace: () => (text !== null ? text : read()), key })
        const script = callerScript()
        call('macroLike', { name, ...(text !== null ? { text } : { replace: path }), script: script ? script.name : '' }).catch(error => console.warn(error))
        return { unregister: () => helper.unregisterMacroLike(key) }
      }
      if (!(regex instanceof RegExp) || typeof replace !== 'function') return { unregister() {} }
      helper.unregisterMacroLike(regex)
      macroLikes.push({ regex, replace })
      return { unregister: () => helper.unregisterMacroLike(regex) }
    },
    unregisterMacroLike: (regex, { local = false } = {}) => {
      const name = typeof regex === 'string' ? regex.trim() : regex && typeof regex === 'object' && !(regex instanceof RegExp) && typeof regex.name === 'string' ? regex.name.trim() : null
      const key = name === null ? null : name.toLowerCase()
      const at = macroLikes.findIndex(macro => (key !== null ? macro.key === key : macro.regex === regex || String(macro.regex) === String(regex)))
      if (at >= 0) macroLikes.splice(at, 1)
      if (key !== null && !local) {
        const script = callerScript()
        call('macroLike', { name, remove: true, script: script ? script.name : '' }).catch(error => console.warn(error))
      }
    },

    // ── Regex, changed for this chat only (web/shared/regex.js) ──
    // The list and a text through it at once, as in Tavern Helper, in every frame whose code asks for them (frameHolds). One
    // that got here some other way asks the page (a promise). A change goes through the page (await it).
    getTavernRegexes: (option = { type: 'character' }) => {
      const type = ['global', 'preset'].includes(option && option.type) ? option.type : 'character'
      if (presetInfo && presetInfo.regexes) return clone(presetInfo.regexes[type] || [])
      return regexes ? clone(regexes[type].map(regexEngine.thRegex)) : call('regex', { action: 'get', option })
    },
    replaceTavernRegexes: async (regexes, option = { type: 'character' }) => {
      await call('regex', { action: 'replace', list: Array.isArray(regexes) ? regexes : [], option })
      if (presetInfo && presetInfo.regexes) {
        const type = ['global', 'preset'].includes(option && option.type) ? option.type : 'character'
        presetInfo.regexes[type] = await call('regex', { action: 'get', option })
      }
    },
    updateTavernRegexesWith: async (updater, option = { type: 'character' }) => {
      const list = await call('regex', { action: 'get', option })
      const result = await updater(list)
      await call('regex', { action: 'replace', list: result === undefined ? list : result, option })
      return call('regex', { action: 'get', option })
    },
    isCharacterTavernRegexesEnabled: () => true,
    formatAsTavernRegexedString: (text, source, destination, option = {}) => regexes ? regexed(String(text ?? ''), source, destination, option && option.depth) : call('regex', { action: 'format', text: String(text ?? ''), source, destination, depth: option && option.depth }),

    // ── Prompts for the next turns, kept on this chat (server/injections.mjs); a `filter` cannot be kept: such a prompt counts as on ──
    injectPrompts: (prompts, options = {}) => {
      const list = (Array.isArray(prompts) ? prompts : [prompts]).filter(p => p && p.id !== undefined && p.id !== null)
        .map(p => ({ id: String(p.id), position: p.position, depth: p.depth, role: p.role, content: String(p.content ?? ''), should_scan: p.should_scan === true, ...(typeof p.label === 'string' ? { label: p.label } : {}) }))
      // `withMessage`, of this app's own: part of the player's next message here, as what they did in the card's picture is
      // (server/injections.mjs); a prompt's `label` is what the player reads of it. Elsewhere it is passed over, and goes with one turn all the same when `once` is given.
      call('inject', { prompts: list, once: Boolean(options && options.once), withMessage: Boolean(options && options.withMessage) }).catch(error => console.warn('[酒馆] 注入没有保存：', error.message)) // i18n-ignore: for the card's scripts, inside its frame
      return { uninject: () => helper.uninjectPrompts(list.map(p => p.id)) }
    },
    uninjectPrompts: ids => {
      call('inject', { uninject: (Array.isArray(ids) ? ids : [ids]).map(String) }).catch(() => {})
    },
    rotateChatMessages: unsupported('rotateChatMessages'),

    // ── Worldbooks: the books this chat uses; what a card writes is kept for this chat ──
    getWorldbookNames: () => bookNames(),
    // As the app reads the books; it has none of SillyTavern's budgets.
    getLorebookSettings: () => ({
      selected_global_lorebooks: [...books.global], scan_depth: Number.isInteger(ctx.scanDepth) ? ctx.scanDepth : 4, context_percentage: 100, budget_cap: 0, min_activations: 0, max_depth: 0, max_recursion_steps: 0,
      insertion_strategy: 'character_first', include_names: true, recursive: true, case_sensitive: false, match_whole_words: false, use_group_scoring: false, overflow_alert: false,
    }),
    getGlobalWorldbookNames: () => [...books.global],
    getCharWorldbookNames: () => charBooks(),
    // The book a card bound to this chat (rebindChatWorldbook), one this chat already reads.
    getChatWorldbookName: () => books.bound || null,
    getWorldbook,
    replaceWorldbook: async (name, entries) => void (await replaceWorldbook(name, entries)),
    updateWorldbookWith,
    createWorldbookEntries,
    deleteWorldbookEntries,
    createWorldbook,
    createOrReplaceWorldbook,
    deleteWorldbook,
    deleteLorebook: deleteWorldbook,
    rebindGlobalWorldbooks,
    rebindCharWorldbooks,
    setCurrentCharLorebooks: bound => rebindCharWorldbooks('current', bound),
    // Which books are global is all of these settings the app has.
    setLorebookSettings: async settings => {
      if (settings && Array.isArray(settings.selected_global_lorebooks)) await rebindGlobalWorldbooks(settings.selected_global_lorebooks)
    },
    rebindChatWorldbook: (_chat, name) => bindChatBook(name),
    getOrCreateChatWorldbook: (_chat, name) => getOrCreateChatBook(name),
    // The older lorebook names for the same books (web/shared/th-api.js).
    ...olderLorebooks({
      getWorldbook, replaceWorldbook, updateWorldbookWith, createWorldbookEntries, deleteWorldbookEntries, createWorldbook,
      names: bookNames,
      charBooks,
      chatBook: () => books.bound || null,
      bindChatBook,
      getOrCreateChatBook,
    }),

    // ── Model calls the card asks for (the user allows each card once) ──
    generate: config => generate(config, false),
    generateRaw: config => generate(config, true),
    // Answered at once: whether this frame has such a call running (another frame's is stopped too, and said to be none).
    stopGenerationById: id => {
      call('stopGenerate', { id: String(id) }).catch(() => {})
      return generating.has(String(id))
    },
    stopAllGeneration: () => {
      call('stopGenerate', {}).catch(() => {})
      return true
    },

    // ── What this stands in for, and what there is none of here (web/shared/th-api.js STANDS_FOR) ──
    getTavernHelperVersion: () => ctx.standsFor.helper,
    getFrontendVersion: () => ctx.standsFor.helper,
    getTavernVersion: () => ctx.standsFor.tavern,
    isAdmin: () => false,
    getExtensionType: () => null,
    getExtensionInstallationInfo: async () => null,

    // ── This card's other chats: read-only, through the page ──
    getChatHistoryBrief: async name => (ofThisCard(name) ? call('chatHistory', { action: 'list' }) : null),
    getChatHistoryDetail: async list => call('chatHistory', { action: 'read', files: (Array.isArray(list) ? list : [list]).map(item => String((item && item.file_name) || item || '')).slice(0, 20) }),

    // ── A message as it is shown ──
    formatAsDisplayedMessage: (text, option = {}) => displayedHtml(text, option),
    retrieveDisplayedMessage: id => {
      const $ = window.jQuery || window.$
      if (typeof $ !== 'function') throw new Error('retrieveDisplayedMessage 要用 jQuery，这个界面里没有') // i18n-ignore: for the card's scripts, inside its frame
      const at = messageIdOf(id)
      const own = $(`#chat > .mes[mesid="${at}"] .mes_text`)
      if (own.length) return own
      const message = (ctx.messages || []).find(m => m.message_id === at)
      return message ? $('<div class="mes_text"></div>').html(displayedHtml(message.message, { message_id: at })) : $()
    },
    // The app draws a message again by itself whenever it changes.
    refreshOneMessage: async () => {},

    // ── Who is playing: read-only ──
    getCharacterNames: () => cardList().map(card => card.name),
    getCharacterIds: () => cardList().map(card => card.id),
    getCurrentCharacterName: () => ctx.names.char,
    getCurrentCharacterId: () => ctx.cardId,
    getCharAvatarPath: () => ctx.card?.avatar || '',
    getCharacter: name => readCard(cardAt(name)),
    createCharacter: (name, character) => library('createCharacter', name, character),
    createOrReplaceCharacter: (name, character) => library('createOrReplaceCharacter', name, character),
    replaceCharacter: async (name, character) => void (await library('replaceCharacter', cardAt(name), character)),
    updateCharacterWith: async (name, updater) => {
      const at = cardAt(name)
      const now = await readCard(at)
      return updated(now, updater, next => library('replaceCharacter', now.id, next), () => readCard(at === 'current' ? at : now.id))
    },
    deleteCharacter: name => library('deleteCharacter', String(name ?? '')),
    importRawCharacter: async (name, content) => responseOf(await library('importRawCharacter', String(name ?? ''), content)),
    importRawChat: async (name, content) => responseOf(await library('importRawChat', String(name ?? ''), await contentText(content))),
    importRawPreset: async (name, content) => library('importRawPreset', String(name ?? ''), await contentText(content)),
    importRawWorldbook: async (name, content) => library('importRawWorldbook', String(name ?? ''), await contentText(content)),
    // With the card's extensions for a script window whose code reads them (card-scripts.js cardData).
    getCharData: () => ({ name: ctx.names.char, avatar: ctx.card?.avatar || '', data: { ...(ctx.cardData || {}), name: ctx.names.char } }),
    getPersonaNames: () => personaList().map(item => item.name),
    // The proxies SillyTavern keeps for its own sources: there is no such list here.
    getProxyPresetNames: () => [],
    // The models an address has, asked as the card's own request to it (relayedFetch: the same permission and way round).
    getModelList: async ({ apiurl, key } = {}) => {
      const base = String(apiurl ?? '').trim().replace(/\/+$/, '').replace(/\/chat\/completions$/, '')
      const answer = await window.fetch(`${base}/models`, { headers: key ? { Authorization: `Bearer ${key}` } : {} })
      const { data } = await answer.json()
      return [...new Set((Array.isArray(data) ? data : []).map(model => String((model && (model.id ?? model.name)) ?? '').trim()).filter(Boolean))].sort()
    },
    getPersonaIds: () => personaList().map(item => item.id),
    getCurrentPersonaName: () => ctx.names.user,
    getCurrentPersonaId: () => personaList()[0].id,
    // A promise here; what this frame knows of the current one is on it as well, for a script that reads it at once as
    // Tavern Helper has it.
    getPersona: name => {
      // The player's name in this story, read back from getCurrentPersonaName: the current one, unless a persona has that name.
      const at = name === ctx.names.user && !personaList().some(item => item.name === name) ? 'current' : personaAt(name)
      const asked = library('getPersona', at)
      if (at !== 'current') return asked
      asked.catch(() => {})
      const [{ id, name: called }] = personaList()
      return Object.assign(asked, { avatar_id: id, avatar: id, name: called, description: ctx.personas?.description ?? (ctx.persona?.description || '') })
    },
    getPersonaAvatarPath: () => '',
    createPersona: (name, persona) => library('createPersona', name, persona),
    createOrReplacePersona: (name, persona) => library('createOrReplacePersona', personaAt(name) === 'current' && name ? 'current' : name, persona),
    replacePersona: async (name, persona) => void (await library('replacePersona', personaAt(name), persona)),
    updatePersonaWith: async (name, updater) => {
      const at = personaAt(name)
      const now = await library('getPersona', at)
      // By its id from here on: the name may be what changes.
      return updated(now, updater, next => library('replacePersona', now.avatar_id, next), () => library('getPersona', at === 'current' ? at : now.avatar_id))
    },
    deletePersona: async name => Boolean(name) && library('deletePersona', personaAt(name)),

    // ── Presets: the chat's, read when the frame was made; a change is saved to it and its fixed prefix built again ──
    getPresetNames: () => [...presetsKnown().names],
    getLoadedPresetName: () => presetsKnown().loaded,
    getPreset: name => readPreset(name),
    replacePreset: async (name, preset) => void (await library('replacePreset', presetAt(name), preset)),
    setPreset: (name, partial) => helper.updatePresetWith(name, current => {
      const part = isObject(partial) ? partial : {}
      const over = key => ({ ...current[key], ...(isObject(part[key]) ? part[key] : {}) })
      return { ...current, ...part, settings: over('settings'), extensions: over('extensions') }
    }),
    // Read anew, not as this frame has it: the player may have changed it since (快捷开关), and all of it is written back.
    updatePresetWith: async (name, updater) => updated(await presetSaved(name), updater, next => library('replacePreset', presetAt(name), next), () => presetNow(name)),
    // Answered at once, from the names, as Tavern Helper does. This chat's preset only: there is one for each chat here.
    loadPreset: name => {
      const { names, loaded } = presetsKnown()
      if (name === (switching ? switching.to : loaded) && Boolean(name)) return true
      if (!names.includes(name) && !['基础预设', '视觉小说预设'].includes(name)) return false // i18n-ignore: the built-in presets' names
      const mine = (switching = library('loadPreset', name).catch(error => report(error)).then(() => {
        if (switching === mine) switching = null
      }))
      mine.to = name
      return true
    },
    createPreset: (name, preset) => library('createPreset', name, preset),
    createOrReplacePreset: (name, preset) => library('createOrReplacePreset', name === 'in_use' ? name : String(name ?? ''), preset),
    deletePreset: name => library('deletePreset', String(name ?? '')),
    renamePreset: (name, wanted) => library('renamePreset', String(name ?? ''), wanted),

    triggerSlashWithResult: triggerSlash,
    getAllEnabledScriptButtons: () => ({}),
    getScriptTrees: () => [],
    builtin: {
      uuidv4: () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now().toString(16)}-${Math.random().toString(16).slice(2)}`),
      parseRegexFromString: text => {
        const match = /^\/([\s\S]+)\/([dgimsuvy]*)$/.exec(String(text))
        try {
          return match ? new RegExp(match[1], match[2]) : null
        } catch {
          return null
        }
      },
      duringGenerating: () => false,
    },
  }
  // Floor ids as indexes, as SillyTavern's chat array has them (floors not handed to this frame stay empty).
  const chat = []
  for (const m of ctx.messages || []) chat[m.message_id] = stChatMessage(m)

  // The player's message a card added (createChatMessages): SillyTavern puts it at the end of the chat, a floor of its
  // own with the latest floor's variables; here the page keeps it (app.js waitingSaid) until the card's /trigger sends it
  // as the turn. Till the chat has it, this frame reads it as that floor: a card's opening checks its message is there, and
  // has taken the variables, before it asks for the reply (魂穿古代当神豪). { id, text, before: the last floor without it }
  let waiting = null
  function waitForTurn(text) {
    dropWaiting()
    waiting = { id: ctx.lastId + 1, text, before: ctx.lastId }
    showWaiting()
  }
  function showWaiting() {
    const { id, text, before } = waiting
    const name = ctx.names?.user ?? ''
    // The floor before's variables as this frame has them, the card's own write a moment ago included.
    const inherited = messageVars.get(before) ?? mvuShape(ctx.vars.latest)
    ctx.messages = [...(ctx.messages || []).filter(m => m.message_id < id), { message_id: id, name, role: 'user', message: text, state: clone(inherited.stat_data ?? {}) }]
    messageVars.set(id, clone(inherited))
    chat[id] = stChatMessage(ctx.messages.at(-1))
    ctx.lastId = id
  }
  function dropWaiting() {
    if (waiting && ctx.lastId === waiting.id) {
      ctx.messages = (ctx.messages || []).filter(m => m.message_id !== waiting.id)
      messageVars.delete(waiting.id)
      chat.length = waiting.id
      ctx.lastId = waiting.before
    }
    waiting = null
  }
  window.addEventListener('message', event => {
    if (event.source !== host || !waiting) return
    const data = event.data
    // The player changed the words in the input box: theirs go instead (app.js waitingSaid).
    if (data && data.agentTavernUnsaid) dropWaiting()
    if (data && data.agentTavernChat && typeof data.agentTavernChat === 'object') {
      // Sent: the chat has its floor now. Not yet (another write to the latest floor): it is still the floor after.
      if (ctx.lastId >= waiting.id) waiting = null
      else {
        waiting.before = ctx.lastId
        waiting.id = ctx.lastId + 1
        showWaiting()
      }
    }
  })
  // Cards read `characters[characterId]`: its place in the list, as in SillyTavern (some check it is a number). Under the
  // card's id too, which characterId was before 4.1.
  const characters = [helper.getCharData()]
  if (ctx.cardId) characters[ctx.cardId] = characters[0]
  // What a card kept by that id (a chat's record under it, from before) goes on by it, or it would not be found again. A
  // script of the player's own, a preset's or a plugin's keeps every card's things in one place: a number of each card's own,
  // not one 0 for them all.
  const cardNumber = () => {
    if (!ctx.cardId) return undefined
    // (Each script's variables without the key they are under, which the app made of that id.)
    const kept = JSON.stringify([ctx.storage, { ...ctx.vars, scripts: Object.values(ctx.vars?.scripts || {}) }])
    // Not in an address (the card's picture), nor as the app writes it (card:…, card-…).
    for (let at = kept.indexOf(ctx.cardId); at >= 0; at = kept.indexOf(ctx.cardId, at + 1)) if (!/(?:\/|%2F|card[:-])$/i.test(kept.slice(Math.max(0, at - 5), at))) return ctx.cardId
    if (!ctx.owner) return '0'
    const own = String(parseInt(ctx.cardId.replace(/[^0-9a-f]/gi, '').slice(0, 13) || '1', 16))
    characters[own] = characters[0]
    return own
  }
  // SillyTavern's callGenericPopup as scripts use it to ask the player: text (or HTML, or an element), and for INPUT a
  // field; resolves with POPUP_RESULT, or the text typed (false when cancelled), as SillyTavern's does.
  const POPUP_TYPE = { TEXT: 1, CONFIRM: 2, INPUT: 3, DISPLAY: 4, CROP: 5 }
  const POPUP_RESULT = { AFFIRMATIVE: 1, NEGATIVE: 0, CANCELLED: null }
  const asking = new WeakSet() // the popups open now, or that were: the window goes full for one (coverOf)
  const callGenericPopup = (content, type = POPUP_TYPE.TEXT, inputValue = '', options = {}) => new Promise(resolve => {
    const dialog = document.createElement('dialog')
    dialog.style.cssText = 'max-width:min(90vw,520px);border:1px solid #8886;border-radius:10px;padding:16px;background:Canvas;color:CanvasText'
    const body = document.createElement('div')
    if (content instanceof Node) body.append(content)
    else body.innerHTML = String(content ?? '')
    dialog.append(body)
    const field = type === POPUP_TYPE.INPUT ? document.createElement(options && options.rows > 1 ? 'textarea' : 'input') : null
    if (field) {
      field.value = String(inputValue ?? '')
      field.style.cssText = 'display:block;width:100%;box-sizing:border-box;margin-top:10px'
      dialog.append(field)
    }
    const row = document.createElement('div')
    row.style.cssText = 'display:flex;justify-content:flex-end;gap:8px;margin-top:14px'
    const done = value => {
      dialog.close()
      dialog.remove()
      resolve(value)
    }
    const button = (text, answer) => {
      const node = document.createElement('button')
      node.type = 'button'
      node.textContent = text
      node.onclick = () => done(answer())
      row.append(node)
    }
    const ok = (options && typeof options.okButton === 'string' && options.okButton) || '确定' // i18n-ignore: a card script's popup, inside its frame
    const cancel = (options && typeof options.cancelButton === 'string' && options.cancelButton) || '取消' // i18n-ignore: a card script's popup, inside its frame
    if (type === POPUP_TYPE.CONFIRM || type === POPUP_TYPE.INPUT) button(cancel, () => (field ? false : POPUP_RESULT.NEGATIVE))
    button(ok, () => (field ? field.value : POPUP_RESULT.AFFIRMATIVE))
    dialog.append(row)
    dialog.addEventListener('cancel', () => done(type === POPUP_TYPE.INPUT ? false : POPUP_RESULT.CANCELLED))
    document.body.append(dialog)
    asking.add(dialog)
    dialog.showModal()
    field?.focus()
  })
  // SillyTavern's extension prompts (getContext().setExtensionPrompt), as tools written for its page set them: kept on
  // this chat as Tavern Helper's injected prompts are (injectPrompts); position -1 (NONE) is read for keywords only.
  const extensionPrompts = {}
  const setExtensionPrompt = (key, value, position = 0, depth = 4, scan = false, role = 0) => {
    const id = String(key)
    const content = String(value ?? '')
    if (!content) {
      delete extensionPrompts[id]
      helper.uninjectPrompts([id])
      return
    }
    extensionPrompts[id] = { value: content, position, depth, scan, role }
    helper.injectPrompts([{ id, content, position: position === -1 ? 'none' : 'in_chat', depth: Number(depth) || 0, role: ['system', 'user', 'assistant'][role] || 'system', should_scan: Boolean(scan) }])
  }
  // SillyTavern's 推理格式 (Reasoning settings, power_user.reasoning), as this app works: a reply's <think> (and the like:
  // shared/basic.js FOLD_TAG) is taken as its thinking by itself, folded and kept out of the story; nothing to set. It
  // stays in the reply's text, which goes back to the model with the history (add_to_prompts: true) unless the
  // preset's regex takes it out; the model's own thinking (extra.reasoning) never goes back. A tool that checks the setting finds it on. One that saves a template of its own
  // (getPresetManager('reasoning').savePreset) has it taken when its tags are of those; a pair of its own (`<x>` … `</x>`,
  // plans/58) is kept on the chat's preset (at most 3), and the replies written with it fold it as thinking; anything
  // else (a pattern, two different names) is refused, said why.
  const reasoningSettings = { name: '', auto_parse: true, add_to_prompts: true, auto_expand: false, show_hidden: false, prefix: '<think>\n', suffix: '\n</think>', separator: '', max_additions: 1 }
  const folds = new RegExp(`^(?:${ctx.foldTag || 'think'})$`, 'i')
  const reasoningPresets = []
  const reasoningManager = {
    apiId: 'reasoning',
    savePreset: async (name, template) => {
      const given = template && typeof template === 'object' ? template : {}
      const open = String(given.prefix ?? '').trim().match(/^<([^<>\s/]+)>$/)
      const close = String(given.suffix ?? '').trim().match(/^<\/([^<>\s/]+)>$/)
      // A pair of its own: kept on the preset the chat uses (the page asks the server; refused there in words).
      if (open && close && open[1] === close[1] && !folds.test(open[1]) && /^[A-Za-z0-9_-]{1,40}$/.test(open[1])) await call('reasoningTag', { name: open[1] })
      else if (!open || !close || open[1].toLowerCase() !== close[1].toLowerCase() || !folds.test(open[1])) {
        const shown = `${String(given.prefix ?? '').trim()}…${String(given.suffix ?? '').trim()}`
        console.warn(`[酒馆] 推理格式 ${shown} 没有保存：CicaTavern 自己认 <think>、<thinking>、<思考> 这一类标签；自定义的只收一对字面标签 <名字>…</名字>（名字用字母、数字、_、-）`) // i18n-ignore: for the preset's scripts, inside its frame
        throw new Error(`CicaTavern 不支持这种推理格式 ${shown}：自定义的只收一对字面标签 <名字>…</名字>（名字用字母、数字、_、-）`) // i18n-ignore: for the preset's scripts, inside its frame
      }
      const kept = { name: String(name ?? given.name ?? ''), prefix: String(given.prefix), suffix: String(given.suffix), separator: String(given.separator ?? '') }
      const at = reasoningPresets.findIndex(item => item.name === kept.name)
      if (at >= 0) reasoningPresets[at] = kept
      else reasoningPresets.push(kept)
      Object.assign(reasoningSettings, kept)
      return kept
    },
    getSelectedPresetName: () => reasoningSettings.name,
    getPresetList: () => ({ presets: reasoningPresets.map(item => ({ ...item })), preset_names: reasoningPresets.map(item => item.name) }),
    getAllPresets: () => reasoningPresets.map(item => item.name),
    findPreset: name => reasoningPresets.find(item => item.name === name)?.name,
    selectPreset: name => {
      const found = reasoningPresets.find(item => item.name === name)
      if (found) Object.assign(reasoningSettings, found)
    },
  }
  // SillyTavern's preset manager of its chat completion presets (preset-manager.js, 1.18), over the same presets as the Tavern
  // Helper functions above; the shapes are SillyTavern's (server/st-library.mjs). There all of it is at hand, so reading is at
  // once; here that holds for the preset in use, in a script's window. Any other comes a moment later: a promise, which
  // says so when it is read as the preset itself.
  const later = (promise, name) => {
    const early = () => {
      throw new Error(`预设「${name}」的内容要等一下才读得到：前面加 await（在这里只有对话正在用的预设能马上读）`) // i18n-ignore: for the script's author
    }
    return new Proxy(promise, {
      get: (target, key) => (['then', 'catch', 'finally'].includes(key) ? target[key].bind(target) : typeof key === 'symbol' || key === 'constructor' ? target[key] : early()),
      set: early, has: early, ownKeys: early, deleteProperty: early, defineProperty: early,
    })
  }
  const notDone = (name, instead) => () => {
    throw new Error(`CicaTavern 没有 ${name}：${instead}`) // i18n-ignore: for the script's author
  }
  const frozen = value => {
    if (value && typeof value === 'object') Object.values(Object.freeze(value)).forEach(frozen)
    return value
  }
  const presetNames = () => {
    const { names, loaded } = presetsKnown()
    return loaded && !names.includes(loaded) ? [...names, loaded] : [...names]
  }
  const presetContent = name => {
    const inUse = name === presetsKnown().loaded
    return inUse && !switching && presetInfo && presetInfo.st ? stInUse() : later((async () => {
      await switching
      return library('getCompletionPresetByName', name === presetsKnown().loaded ? 'in_use' : name)
    })(), name)
  }
  const presetManager = {
    apiId: 'openai',
    isKeyedApi: () => false,
    isAdvancedFormatting: () => false,
    getAllPresets: presetNames,
    // SillyTavern's value of a preset is its place in the list; here its name, which stays right when the list changes.
    findPreset: name => (presetNames().includes(name) ? name : undefined),
    getSelectedPreset: () => presetsKnown().loaded,
    getSelectedPresetName: () => presetsKnown().loaded,
    selectPreset: value => {
      const names = presetNames()
      const name = names.includes(value) ? value : names[value]
      if (name === undefined || !helper.loadPreset(name)) throw new Error(`没有叫「${value}」的预设`) // i18n-ignore: for the script's author
    },
    getCompletionPresetByName: name => {
      if (presetNames().includes(name)) return presetContent(name)
      console.error(`Preset ${name} not found`)
      return undefined
    },
    // What is set now is the preset itself here: there is nothing beside it that is not saved.
    getPresetSettings: () => presetContent(presetsKnown().loaded),
    getPresetList: api => {
      if (api === 'reasoning') return { ...reasoningManager.getPresetList(), settings: reasoningSettings }
      if (api !== undefined && api !== 'openai') return { presets: [], preset_names: {}, settings: {} }
      const names = presetNames()
      const presets = []
      names.forEach((name, i) => Object.defineProperty(presets, i, { enumerable: true, configurable: true, get: () => presetContent(name) }))
      return {
        presets,
        preset_names: Object.fromEntries(names.map((name, i) => [name, i])),
        // To read: a change to SillyTavern's live settings would be kept nowhere here, so there is none (savePreset keeps one).
        get settings() {
          const now = presetContent(presetsKnown().loaded)
          return typeof now.then === 'function' ? now : frozen(now)
        },
      }
    },
    savePreset: async (name, settings, { skipUpdate = false } = {}) => {
      const preset = settings === undefined || settings === null ? await presetContent(presetsKnown().loaded) : await settings
      await library('savePreset', String(name === undefined || name === null ? '' : name), preset, { select: !skipUpdate })
    },
    renamePreset: async wanted => {
      await switching
      if (!(await library('renamePreset', presetsKnown().loaded, wanted))) throw new Error(`预设「${presetsKnown().loaded}」没有改名：应用自带的不能改，或者已经有叫「${wanted}」的`) // i18n-ignore: for the script's author
    },
    deletePreset: async name => {
      await switching
      return library('deletePreset', name ? String(name) : presetsKnown().loaded)
    },
    readPresetExtensionField: ({ name, path } = {}) => {
      const at = name || presetsKnown().loaded
      if (!presetNames().includes(at)) return null
      const pick = ({ extensions = {} }) => {
        const value = path ? getPath(extensions, path) : extensions
        return value === undefined ? null : value
      }
      const preset = presetContent(at)
      return typeof preset.then === 'function' ? later(preset.then(pick), at) : pick(preset)
    },
    writePresetExtensionField: async ({ name, path, value } = {}) => {
      await switching
      const at = name || presetsKnown().loaded
      const preset = clone(await library('getCompletionPresetByName', at === presetsKnown().loaded ? 'in_use' : at))
      if (path) setPath(preset, ['extensions', ...toPath(path)], value)
      else preset.extensions = value
      await library('savePreset', at, preset)
    },
    updatePreset: notDone('updatePreset', '这里没有「改了还没存」的预设设置；要改就用 getCompletionPresetByName 读、改好以后 savePreset(名字, 内容)'), // i18n-ignore: for the script's author
    savePresetAs: notDone('savePresetAs', '用 savePreset(新名字)'), // i18n-ignore: for the script's author
    getDefaultPreset: notDone('getDefaultPreset', '应用自带的预设不会被改，不用恢复'), // i18n-ignore: for the script's author
    updateList: notDone('updateList', 'savePreset 存好以后，列表自己会更新'), // i18n-ignore: for the script's author
  }
  // SillyTavern's drop-down, which a script reaches only to click it. Not listed, so looking through the manager's own does not throw.
  Object.defineProperty(presetManager, 'select', { get: notDone('getPresetManager().select', '没有 SillyTavern 的预设下拉框；列表用 getAllPresets()，切换用 selectPreset(名字)') }) // i18n-ignore: for the script's author
  // ── A card's extensions, by SillyTavern's names. characterId: 0 is the chat's card (`characters`); a card's id does too.
  const UNSET = '__@@UNSET@@__'
  const writeExtensionField = async (characterId, key, value) => {
    const at = characterId === undefined || characterId === null || characterId === '' ? '' : cardAt(characterId)
    if (!at) throw new Error('writeExtensionField 要说是哪张卡：写 SillyTavern.characterId') // i18n-ignore: for the script's author
    await library('writeExtensionField', at, String(key), value === UNSET ? null : value, value === UNSET)
    if (at !== 'current') return
    // What the script reads next of its own card is what it wrote.
    const { [key]: _was, ...others } = (characters[0].data && characters[0].data.extensions) || {}
    characters[0].data.extensions = value === UNSET ? others : { ...others, [key]: clone(value) }
    ctx.cardData = { ...ctx.cardData, extensions: characters[0].data.extensions }
  }
  // ── A turn's request through this window's listeners, before it goes (SillyTavern's own order), each changing what it is
  // given in place as there. What comes back is held to the app's own rules (server/page-request.mjs).
  // What SillyTavern has set for its requests, as scripts read it; how the app sends is the provider's settings, so
  // writing here changes nothing, and says so.
  const usedPreset = (presetInfo && presetInfo.inUse && presetInfo.inUse.settings) || {}
  const requestSettings = {
    chat_completion_source: 'custom', custom_prompt_post_processing: '', function_calling: true, squash_system_messages: false,
    stream_openai: usedPreset.should_stream !== false, preset_settings_openai: presetInfo ? presetInfo.loaded : '',
    openai_max_context: usedPreset.max_context, openai_max_tokens: usedPreset.max_completion_tokens,
    temp_openai: usedPreset.temperature, top_p_openai: usedPreset.top_p, freq_pen_openai: usedPreset.frequency_penalty, pres_pen_openai: usedPreset.presence_penalty,
  }
  const toldOnce = new Set()
  const sayOnce = text => {
    if (toldOnce.has(text)) return
    toldOnce.add(text)
    console.warn(`[酒馆] ${text}`) // i18n-ignore: for the script's author
  }
  const chatCompletionSettings = new Proxy(requestSettings, {
    set(_target, key) {
      sayOnce(`改 chatCompletionSettings.${String(key)} 不起作用：发送的参数由供应商和预设的设置决定`) // i18n-ignore: for the script's author
      return true
    },
  })
  // SillyTavern's tools for the model. Kept and found again here, but not offered to the model by themselves: a script
  // that wants one in the request puts it in `tools` of chat_completion_settings_ready.
  const tools = []
  const unregisterFunctionTool = name => {
    const at = tools.findIndex(tool => tool.toFunctionOpenAI().function.name === name)
    if (at >= 0) tools.splice(at, 1)
  }
  const registerFunctionTool = tool => {
    const { name, displayName, description, parameters, action, formatMessage, shouldRegister, stealth } = tool || {}
    if (!name) return
    unregisterFunctionTool(name)
    tools.push({
      name, displayName: displayName || name, description, parameters, stealth: Boolean(stealth),
      toFunctionOpenAI: () => ({ type: 'function', function: { name, description, parameters } }),
      invoke: async args => (typeof action === 'function' ? action(args) : undefined),
      formatMessage: async args => (typeof formatMessage === 'function' ? formatMessage(args) : ''),
      shouldRegister: async () => (typeof shouldRegister === 'function' ? shouldRegister() : true),
    })
    if (typeof shouldRegister !== 'function') sayOnce(`registerFunctionTool「${name}」：这里不会自动把工具交给模型，也不会替你执行；要带上它，在 chat_completion_settings_ready 里写进 tools`) // i18n-ignore: for the script's author
  }
  let canUseTools = true
  const canPerformToolCalls = type => canUseTools && !['swipe', 'impersonate', 'quiet', 'continue'].includes(type)
  const ToolManager = { tools, registerFunctionTool, unregisterFunctionTool, isToolCallingSupported: () => canUseTools, canPerformToolCalls }
  async function answerRequest({ id, request, canUseTools: may }) {
    const errors = []
    const data = request
    const before = JSON.stringify(data)
    canUseTools = may !== false
    requestSettings.function_calling = canUseTools
    requestSettings.chat_completion_source = data.chat_completion_source
    // One listener that fails is passed over: the others' changes, and the turn, go on.
    const tell = async (type, args) => {
      for (const fn of [...(listeners.get(type) || [])]) {
        try {
          await fn(...args)
        } catch (error) {
          console.error(error)
          errors.push(String((error && error.message) || error).slice(0, 300))
        }
      }
    }
    await tell('chat_completion_prompt_ready', [{ chat: data.messages, dryRun: false }])
    const made = { prompt: data.messages }
    await tell('generate_after_data', [made, false])
    if (Array.isArray(made.prompt)) data.messages = made.prompt
    await tell('chat_completion_settings_ready', [data])
    let sent = null
    const ignored = []
    try {
      const after = JSON.stringify(data)
      if (after !== before) {
        const [was, now] = [JSON.parse(before), JSON.parse(after)]
        const used = ['messages', 'tools', 'tool_choice', 'stream']
        for (const key of new Set([...Object.keys(was), ...Object.keys(now)])) if (!used.includes(key) && JSON.stringify(was[key]) !== JSON.stringify(now[key])) ignored.push(key)
        if (used.some(key => JSON.stringify(was[key]) !== JSON.stringify(now[key]))) sent = Object.fromEntries(used.filter(key => now[key] !== undefined).map(key => [key, now[key]]))
      }
    } catch (error) {
      errors.push(String((error && error.message) || error).slice(0, 300))
    }
    post('requestAnswer', { id, request: sent, errors: errors.slice(0, 10), ignored: ignored.slice(0, 20) })
  }
  // SillyTavern's slash commands (its SlashCommandParser, SlashCommand…, registerSlashCommand): the same registry as
  // CicaTavern.commands. A callback gets (named, unnamed) as there: names as typed (an alias of one under its name too), an
  // argument that takes several as a list, the unnamed text in words where the command asks for them, a closure as
  // { rawText, execute() }. These calls answer nothing, so a name that is taken is said in the console (and in 错误日志).
  const ARGUMENT_TYPE = { STRING: 'string', NUMBER: 'number', RANGE: 'range', BOOLEAN: 'bool', VARIABLE_NAME: 'varname', CLOSURE: 'closure', SUBCOMMAND: 'subcommand', LIST: 'list', DICTIONARY: 'dictionary' }
  const listOf = value => (Array.isArray(value) ? value : value === undefined || value === null ? [] : [value])
  class SlashCommandEnumValue {
    constructor(value, description = null, type = 'enum', typeIcon = '◊') {
      Object.assign(this, { value, description, type, typeIcon })
    }
    toString() {
      return this.value
    }
  }
  const enumsOf = list => listOf(list).map(one => (one && typeof one === 'object' ? one : new SlashCommandEnumValue(String(one))))
  class SlashCommandArgument {
    static fromProps(props) {
      return new SlashCommandArgument(props.description, props.typeList ?? [ARGUMENT_TYPE.STRING], props.isRequired, props.acceptsMultiple, props.defaultValue, props.enumList, props.enumProvider, props.forceEnum)
    }
    constructor(description, types, isRequired = false, acceptsMultiple = false, defaultValue = null, enums = [], enumProvider = null, forceEnum = false) {
      Object.assign(this, { description, typeList: listOf(types), isRequired, acceptsMultiple, defaultValue, enumList: enumsOf(enums), enumProvider, forceEnum })
    }
  }
  class SlashCommandNamedArgument extends SlashCommandArgument {
    static fromProps(props) {
      return new SlashCommandNamedArgument(props.name, props.description, props.typeList ?? [ARGUMENT_TYPE.STRING], props.isRequired, props.acceptsMultiple, props.defaultValue, props.enumList, props.aliasList, props.enumProvider, props.forceEnum)
    }
    constructor(name, description, types, isRequired = false, acceptsMultiple = false, defaultValue = null, enums = [], aliases = [], enumProvider = null, forceEnum = false) {
      super(description, types, isRequired, acceptsMultiple, defaultValue, enums, enumProvider, forceEnum)
      Object.assign(this, { name, aliasList: listOf(aliases) })
    }
  }
  class SlashCommand {
    static fromProps(props) {
      return Object.assign(new SlashCommand(), props)
    }
    constructor() {
      Object.assign(this, { name: undefined, callback: undefined, helpString: undefined, splitUnnamedArgument: false, splitUnnamedArgumentCount: undefined, rawQuotes: false, aliases: [], returns: undefined, namedArgumentList: [], unnamedArgumentList: [] })
    }
  }
  const plainText = html => {
    const text = String(html ?? '')
    try {
      return new DOMParser().parseFromString(text, 'text/html').body.textContent
    } catch {
      return text.replace(/<[^>]*>/g, ' ')
    }
  }
  const runSlash = async (text, { handleExecutionErrors } = {}) => {
    const result = { pipe: '', isAborted: false, isQuietlyAborted: false, isBreak: false, isError: false, abortReason: '', errorMessage: '' }
    try {
      return { ...result, pipe: await triggerSlash(text) }
    } catch (error) {
      if (!handleExecutionErrors) throw error
      return { ...result, isError: true, errorMessage: String((error && error.message) || error) }
    }
  }
  const fromTyped = value => {
    if (Array.isArray(value)) return value.map(fromTyped)
    if (!value || typeof value !== 'object') return value
    const rawText = value.closure
    return { rawText, execute: () => runSlash(rawText), toString: () => rawText }
  }
  const stCommandIds = new Map() // the command object → the number it was registered under
  const stCommand = command => ({ given, unnamed }) => {
    const named = {}
    const known = listOf(command.namedArgumentList)
    for (const [key, typedValue] of given) {
      const value = fromTyped(typedValue)
      const taken = known.find(one => one && (one.name === key || listOf(one.aliasList).includes(key)))
      for (const name of new Set([taken ? taken.name : key, key])) named[name] = taken && taken.acceptsMultiple ? [...listOf(named[name]), value] : value
    }
    return command.callback(named, fromTyped(unnamed))
  }
  // Taken out of the list by name (`delete SlashCommandParser.commands.x`), a command is gone from the app too.
  const stCommands = new Proxy({}, {
    deleteProperty(own, name) {
      const command = own[name]
      delete own[name]
      if (command && !Object.values(own).includes(command)) {
        commandOff(stCommandIds.get(command))
        stCommandIds.delete(command)
      }
      return true
    },
  })
  const SlashCommandParser = {
    commands: stCommands,
    addCommand(name, callback, aliases, helpString = '') {
      this.addCommandObject(SlashCommand.fromProps({ name, callback, aliases: listOf(aliases), helpString }))
    },
    addCommandObject(command) {
      const wrong = ['/', '#', ':', 'parser-flag', 'breakpoint'].find(start => [command.name, ...listOf(command.aliases)].some(name => String(name).toLowerCase().startsWith(start)))
      if (wrong) throw new Error(`Illegal Name. Slash command name cannot begin with "${wrong}".`)
      this.addCommandObjectUnsafe(command)
    },
    addCommandObjectUnsafe(command) {
      const names = [command.name, ...listOf(command.aliases)].map(String)
      for (const name of names) stCommands[name] = command
      const about = list => listOf(list).filter(Boolean).map(one => ({ name: String(one.name ?? ''), about: plainText(one.description) }))
      commandSet({
        loose: true, name: names[0], aliases: names.slice(1), help: plainText(command.helpString),
        args: [...about(command.namedArgumentList), ...about(command.unnamedArgumentList)],
        split: command.splitUnnamedArgument === true, count: Number(command.splitUnnamedArgumentCount) || 0, quotes: command.rawQuotes === true,
      }, stCommand(command)).then(({ id, refused }) => {
        if (refused) console.warn(`[酒馆] /${names[0]}：${refused.refused}`) // i18n-ignore: for the script's author
        else if (Object.values(stCommands).includes(command)) stCommandIds.set(command, id)
        else commandOff(id)
      }, error => console.error(error))
    },
  }
  const registerSlashCommand = (name, callback, aliases, helpString) => SlashCommandParser.addCommand(name, callback, aliases, helpString)
  const EXTENSION_SETTINGS = '__extension_settings'
  const extensionSettings = {}
  try {
    Object.assign(extensionSettings, JSON.parse(localStorage.getItem(EXTENSION_SETTINGS) || '{}'))
  } catch {}
  let savedSettings = JSON.stringify(extensionSettings)
  // The template plugin's as they are now (EjsTemplate.setFeatures); not among what is kept.
  Object.defineProperty(extensionSettings, 'EjsTemplate', {
    enumerable: true,
    get: () => ejsFeatures,
    set: features => EjsTemplate.setFeatures(features),
  })
  const saveExtensionSettings = () => {
    const { EjsTemplate: _own, ...kept } = extensionSettings
    const text = JSON.stringify(kept)
    if (text === savedSettings) return
    try {
      localStorage.setItem(EXTENSION_SETTINGS, text)
      savedSettings = text
    } catch (error) {
      console.error(error)
    }
  }
  const SillyTavern = {
    name1: ctx.names.user,
    name2: ctx.names.char,
    chatId: ctx.chatId,
    // Worked out when first asked for.
    get characterId() {
      const value = cardNumber()
      Object.defineProperty(this, 'characterId', { value, enumerable: true, configurable: true, writable: true })
      return value
    },
    set characterId(value) {
      Object.defineProperty(this, 'characterId', { value, enumerable: true, configurable: true, writable: true })
    },
    characters,
    chat,
    chatMetadata: {},
    getCurrentChatId: () => ctx.chatId,
    substituteParams: substitudeMacros,
    eventSource: { on: helper.eventOn, once: eventOnce, emit: eventEmit, removeListener, makeFirst: helper.eventOn, makeLast: helper.eventOn },
    eventTypes: tavern_events,
    // SillyTavern's own name for it (getContext().event_types), which cards built against SillyTavern's code read.
    event_types: tavern_events,
    uuidv4: helper.builtin.uuidv4,
    // SillyTavern's own popup, drawn in this frame (a sandboxed frame may not use the browser's confirm and prompt).
    POPUP_TYPE,
    POPUP_RESULT,
    callGenericPopup,
    mainApi: 'openai',
    chatCompletionSettings,
    ToolManager,
    registerFunctionTool,
    unregisterFunctionTool,
    isToolCallingSupported: ToolManager.isToolCallingSupported,
    canPerformToolCalls,
    // What tools written for SillyTavern's page check on getContext() before they start (SillyTavern's st-context.js):
    // here they do nothing, so the card's own play goes on (道渊工坊 opens; installing its mods needs SillyTavern).
    getOneCharacter: async () => {},
    getRequestHeaders: () => ({ 'Content-Type': 'application/json' }),
    selectCharacterById: async () => {},
    reloadCurrentChat: async () => {},
    // What SillyTavern keeps of its extensions: whether EJS templates are on, as cards ask before they start; and what a
    // script puts there of its own, kept with the card once it saves.
    extensionSettings,
    saveSettingsDebounced: saveExtensionSettings,
    saveSettings: async () => saveExtensionSettings(),
    powerUserSettings: Object.defineProperties({ reasoning: reasoningSettings }, Object.fromEntries(['personas', 'persona_descriptions'].map(key => [key, { get: () => undefined, set: notDone(`powerUserSettings.${key}`, '人设用 createPersona、updatePersonaWith、deletePersona 改') }]))), // i18n-ignore: for the script's author
    // The presets this app has are SillyTavern's chat completion ones (mainApi). For another kind (kobold, instruct…) null, as
    // there for a name it does not know.
    getPresetManager: (apiId = '') => (apiId === 'reasoning' ? reasoningManager : !apiId || apiId === 'openai' ? presetManager : null),
    // The lorebooks as SillyTavern's files, { entries: { uid: entry } }. Each call a copy of its own; one of a name there is
    // none of is empty, as SillyTavern's server answers. Saving waits till it is saved (SillyTavern's waits a second first).
    getWorldInfoNames: bookNames,
    loadWorldInfo: async name => (name ? (await library('loadWorldInfo', String(name))) || { entries: {} } : undefined),
    saveWorldInfo: async (name, data) => {
      if (name && data) await library('saveWorldInfo', String(name), data)
    },
    reloadWorldInfoEditor: () => {},
    updateWorldInfoList: async () => {},
    writeExtensionField,
    writeExtensionFieldBulk: async () => notDone('writeExtensionFieldBulk', '一张一张用 writeExtensionField 写')(), // i18n-ignore: for the script's author
    constants: { unset: UNSET },
    extensionPrompts,
    setExtensionPrompt,
    ARGUMENT_TYPE,
    SlashCommand,
    SlashCommandArgument,
    SlashCommandNamedArgument,
    SlashCommandEnumValue,
    SlashCommandParser,
    registerSlashCommand,
    executeSlashCommandsWithOptions: runSlash,
    executeSlashCommands: text => runSlash(text),
    // A card's page that changed SillyTavern.chat[i].mes in place, then saves the chat: the floors it changed. The opening
    // put on another of its swipes is switched to that one, its variables with it, not written over with its text.
    saveChat: async () => {
      const first = (ctx.messages || []).find(m => m.message_id === 0)
      const to = chat[0] && chat[0].swipe_id
      if (first && ctx.openings > 1 && Number.isInteger(to) && to !== swipesOf(first).swipe_id) return void (await helper.setChatMessages([{ message_id: 0, swipe_id: to }]))
      await saveChatFrom(chat.map(m => (m ? m.mes : undefined)))
    },
  }
  // Not listed: a script that copies the whole of getContext() goes on.
  Object.defineProperty(SillyTavern, 'createCharacterData', { get: notDone('createCharacterData', '新建角色卡用 createCharacter(名字, { description, first_messages… })') }) // i18n-ignore: for the script's author
  SillyTavern.getContext = () => SillyTavern
  // SillyTavern's isGenerating as a card's script imports it from SillyTavern's page (`import { isGenerating } from
  // './script.js'`, the app's /script.js): it runs in this frame and asks this, the page's word as it last came.
  let writing = Boolean(ctx.generating)
  window.addEventListener('message', event => {
    if (event.source === host && event.data && typeof event.data.agentTavernBusy === 'boolean') writing = event.data.agentTavernBusy
  })
  try {
    Object.defineProperty(window, '__agentTavernGenerating', { value: () => writing })
  } catch {}
  async function saveChatFrom(texts) {
    const changed = []
    for (const m of ctx.messages || []) {
      const text = texts[m.message_id]
      if (typeof text === 'string' && text !== m.message) changed.push({ message_id: m.message_id, message: text })
    }
    if (changed.length) await helper.setChatMessages(changed)
  }

  // ── A page a card's code makes of its own (an iframe given srcdoc: a phone's status page, a card under each floor).
  // This frame is sandboxed with no origin of its own, so a page made in it gets another: it cannot reach back
  // (frameElement null, parent's names refused) and this frame cannot reach in (contentWindow's names, contentDocument).
  // In SillyTavern they are one origin. So each such page gets, ahead of its own code, what it reaches for:
  // frameElement.__host as the card set it (its values; a copy of what its getters give, chat(); its other functions run
  // here, by message), parent.SillyTavern with a copy of the chat (saveChat sends back what changed). What this frame
  // calls on its window (frame.contentWindow.refresh()) goes to it by message with the chat as it is then; its
  // contentDocument and ResizeObserver are stand-ins that follow the height it tells.
  // Only where the browser cannot load the frame as one world with its pages (ctx.world, frame-world.js): there they
  // are one origin as in SillyTavern, and need none of this.
  const NESTED_GETTERS = /^(?:chat|messages|(?:get|read)[A-Z_]\w*)$/
  const nestedPages = new Map()
  const nestedOf = new WeakMap()
  let nestedCount = 0
  const plainCopy = value => {
    try {
      return JSON.parse(JSON.stringify(value === undefined ? null : value))
    } catch {
      return null
    }
  }
  /** What a page made here reads of its frame and of SillyTavern, as they are now. */
  const nestedState = frame => {
    const own = frame.__host && typeof frame.__host === 'object' ? frame.__host : null
    const host = own ? { fields: {}, values: {}, calls: [] } : null
    for (const [name, value] of Object.entries(own || {})) {
      if (typeof value !== 'function') host.fields[name] = plainCopy(value)
      else if (value.length === 0 && NESTED_GETTERS.test(name)) {
        try {
          host.values[name] = plainCopy(value())
        } catch {
          host.values[name] = null
        }
      } else host.calls.push(name)
    }
    return { host, chat: plainCopy(chat), names: { user: ctx.names.user, char: ctx.names.char } }
  }
  // Ahead of the page's own code, in it (serialised: it runs there, not here).
  function nestedMain(id, first, idb) {
    const real = window.parent
    let state = first
    let seq = 0
    const waiting = new Map()
    const copy = value => {
      try {
        return JSON.parse(JSON.stringify(value === undefined ? null : value))
      } catch {
        return null
      }
    }
    const send = message => real.postMessage({ agentTavernNested: id, ...message }, '*')
    // IndexedDB, refused here as in the frame around it: the same stand-in (frame-idb.js), kept by the page through that frame.
    if (idb) {
      const asked = new Map()
      let asks = 0
      addEventListener('message', event => {
        const data = event.data
        if (event.source !== real || !data || data.agentTavernNestedIdb !== id || !asked.has(data.seq)) return
        const job = asked.get(data.seq)
        asked.delete(data.seq)
        if (data.ok) job.resolve(data.value)
        else job.reject(new Error(data.error || 'IndexedDB'))
      })
      try {
        idb({
          frame: id,
          call: (op, args) =>
            new Promise((resolve, reject) => {
              asks += 1
              asked.set(asks, { resolve, reject })
              send({ op: 'idb', seq: asks, name: op, args })
            }),
        })
      } catch {}
    }
    const call = (name, args) => new Promise(resolve => {
      seq += 1
      waiting.set(seq, resolve)
      send({ op: 'call', name, args: copy(args), seq })
    })
    const host = {}
    // The floors' text as the copy came: saveChat sends only what the page changed since, never an older text of a
    // floor changed elsewhere in the meantime.
    let came = []
    const textsOf = chat => (chat || []).map(m => (m ? m.mes : null))
    const apply = next => {
      state = next
      came = textsOf(state.chat)
      if (!state.host) return
      Object.assign(host, state.host.fields)
      for (const name of Object.keys(state.host.values)) host[name] = () => state.host.values[name]
      for (const name of state.host.calls) host[name] = (...args) => call(name, args)
    }
    apply(state)
    // Always there: a card that sets frame.__host after srcdoc gets it once the page has asked (hello, below).
    try {
      Object.defineProperty(window, 'frameElement', { configurable: true, get: () => (state.host ? { __host: host } : null) })
    } catch {}
    const tavern = {
      get chat() { return state.chat || [] },
      get name1() { return state.names.user },
      get name2() { return state.names.char },
      saveChat: () => call('@saveChat', [textsOf(state.chat).map((text, i) => (text !== came[i] ? text : null))]),
    }
    tavern.getContext = () => tavern
    window.SillyTavern = tavern
    const page = new Proxy({}, {
      get: (_, key) => {
        if (key === 'SillyTavern') return tavern
        if (key === 'parent' || key === 'top') return page
        if (key === 'postMessage') return (...args) => real.postMessage(...args)
        try {
          const value = real[key]
          return typeof value === 'function' ? value.bind(real) : value
        } catch {
          return undefined
        }
      },
    })
    try {
      window.parent = page
    } catch {}
    // window.top as this page's code reaches for it (shared/host-window.js). Read this way as this very code may go through there too.
    const top = Reflect.get(window, 'top')
    Object.defineProperty(window, '__cicaHost', { value: from => (from === window || from === top ? page : from) })
    addEventListener('message', event => {
      if (event.source !== real || !event.data) return
      const data = event.data
      if (data.agentTavernNestedReply === id && waiting.has(data.seq)) {
        waiting.get(data.seq)(data.value)
        waiting.delete(data.seq)
      }
      if (data.agentTavernNestedCall === id) {
        if (data.state) apply(data.state)
        const fn = data.name ? window[data.name] : null
        if (typeof fn === 'function') {
          try {
            fn(...(data.args || []))
          } catch (error) {
            console.error(error)
          }
        }
      }
    })
    // No host when the srcdoc was set (the card sets frame.__host after it): asked for as the page starts.
    if (!state.host) send({ op: 'hello' })
    let told = -1
    const tell = () => {
      const root = document.documentElement
      const height = Math.ceil(Math.max(root ? root.scrollHeight : 0, document.body ? document.body.getBoundingClientRect().bottom : 0))
      if (height !== told) send({ op: 'size', height, width: Math.ceil(root ? root.scrollWidth : 0) })
      told = height
    }
    addEventListener('load', () => {
      tell()
      try {
        new ResizeObserver(tell).observe(document.documentElement)
      } catch {}
    })
  }
  const nestedPrelude = (id, frame) => `<script>(${nestedMain.toString()})(${JSON.stringify(id)}, ${JSON.stringify(nestedState(frame)).replace(/</g, '\\u003c')}, ${indexedDb ? indexedDb.toString() : 'null'})<\/script>`
  /** The page's HTML with what it reaches for first: in its head (a script before the doctype would put it in quirks mode). */
  const withPrelude = (html, prelude) => {
    const text = String(html ?? '')
    for (const tag of [/<head\b[^>]*>/i, /<html\b[^>]*>/i, /<!doctype[^>]*>/i]) {
      const found = tag.exec(text)
      if (found) return text.slice(0, found.index + found[0].length) + prelude + text.slice(found.index + found[0].length)
    }
    return prelude + text
  }
  const FrameProto = typeof HTMLIFrameElement === 'function' ? HTMLIFrameElement.prototype : null
  const srcdocOf = FrameProto && Object.getOwnPropertyDescriptor(FrameProto, 'srcdoc')
  const windowOf = FrameProto && Object.getOwnPropertyDescriptor(FrameProto, 'contentWindow')
  const documentOf = FrameProto && Object.getOwnPropertyDescriptor(FrameProto, 'contentDocument')
  if (!ctx.world && srcdocOf && windowOf && documentOf) {
    Object.defineProperty(FrameProto, 'srcdoc', {
      configurable: true,
      enumerable: true,
      get() {
        const page = nestedPages.get(nestedOf.get(this))
        return page ? page.html : srcdocOf.get.call(this)
      },
      set(html) {
        nestedCount += 1
        const id = `n${nestedCount}`
        const before = nestedPages.get(nestedOf.get(this))
        // The page this one replaces, and pages whose frame is gone, are dropped (a status page rebuilt every turn).
        nestedPages.delete(nestedOf.get(this))
        for (const [old, page] of nestedPages) if (!page.frame.isConnected) nestedPages.delete(old)
        nestedOf.set(this, id)
        nestedPages.set(id, { frame: this, html: String(html ?? ''), height: before?.height ?? 0, width: before?.width ?? 0, watchers: new Set() })
        srcdocOf.set.call(this, withPrelude(reachHostHtml(html), nestedPrelude(id, this)))
      },
    })
    // A page made as a file of its own (a Blob's address given to src) is such a page too: the same goes ahead of it.
    const srcOf = Object.getOwnPropertyDescriptor(FrameProto, 'src')
    const pageBlobs = new Map()
    const { createObjectURL, revokeObjectURL } = URL
    if (indexedDb && srcOf && createObjectURL) {
      URL.createObjectURL = function (blob) {
        const url = createObjectURL.call(URL, blob)
        if (blob instanceof Blob && /html/i.test(blob.type)) pageBlobs.set(url, blob)
        return url
      }
      URL.revokeObjectURL = function (url) {
        pageBlobs.delete(String(url))
        return revokeObjectURL.call(URL, url)
      }
      Object.defineProperty(FrameProto, 'src', {
        configurable: true,
        enumerable: true,
        get() {
          return srcOf.get.call(this)
        },
        set(value) {
          const blob = pageBlobs.get(String(value))
          if (!blob) return srcOf.set.call(this, value)
          nestedCount += 1
          const id = `n${nestedCount}`
          nestedPages.delete(nestedOf.get(this))
          nestedOf.set(this, id)
          nestedPages.set(id, { frame: this, html: '', height: 0, width: 0, watchers: new Set() })
          // The doctype first, as the blob's own can no longer be: without one the page would be in quirks mode.
          const url = createObjectURL.call(URL, new Blob(['<!doctype html>', nestedPrelude(id, this), blob], { type: blob.type }))
          this.addEventListener('load', () => revokeObjectURL.call(URL, url), { once: true })
          srcOf.set.call(this, url)
        },
      })
    }
    const setAttribute = Element.prototype.setAttribute
    FrameProto.setAttribute = function (name, value) {
      const attribute = String(name).toLowerCase()
      if (attribute === 'srcdoc' || (attribute === 'src' && pageBlobs.has(String(value)))) {
        this[attribute] = value
        return
      }
      return setAttribute.call(this, name, value)
    }
    // And one that comes as markup (innerHTML, the page's own HTML): given again as if by code, before its page has loaded.
    if (indexedDb) {
      const given = frame => {
        if (nestedOf.has(frame)) return
        if (frame.hasAttribute('srcdoc')) frame.srcdoc = frame.getAttribute('srcdoc')
        else if (pageBlobs.has(frame.getAttribute('src') || '')) frame.src = frame.getAttribute('src')
      }
      new MutationObserver(records => {
        for (const record of records) {
          for (const node of record.addedNodes) {
            if (node.nodeType !== 1) continue
            if (node.tagName === 'IFRAME') given(node)
            else if (node.firstElementChild) for (const frame of node.getElementsByTagName('iframe')) given(frame)
          }
        }
      }).observe(document, { childList: true, subtree: true })
    }
    // Its window as this frame's code uses it: a name called is called there, with the chat as it is now.
    Object.defineProperty(FrameProto, 'contentWindow', {
      configurable: true,
      enumerable: true,
      get() {
        const win = windowOf.get.call(this)
        const id = nestedOf.get(this)
        const page = id && nestedPages.get(id)
        if (!win || !page) return win
        // One for the page, so a card comparing event.source with it (MessageEvent's source, below) finds it.
        if (page.proxy) return page.proxy
        const frame = this
        page.proxy = new Proxy({}, {
          get: (_, key) => {
            if (key === 'postMessage') return (...args) => win.postMessage(...args)
            if (key === 'ResizeObserver') {
              return class {
                constructor(fn) {
                  this.fn = fn
                }
                observe() {
                  page.watchers.add(this.fn)
                }
                unobserve() {
                  page.watchers.delete(this.fn)
                }
                disconnect() {
                  page.watchers.delete(this.fn)
                }
              }
            }
            if (key === 'document') return frame.contentDocument
            if (typeof key !== 'string' || key === 'then') return undefined
            return (...args) => win.postMessage({ agentTavernNestedCall: id, name: key, args: plainCopy(args), state: nestedState(frame) }, '*')
          },
        })
        return page.proxy
      },
    })
    // A message from such a page names as its source the window this frame's code knows for it (the one above).
    const sourceOf = typeof MessageEvent === 'function' ? Object.getOwnPropertyDescriptor(MessageEvent.prototype, 'source') : null
    const realSource = event => (sourceOf && sourceOf.get ? sourceOf.get.call(event) : event.source)
    if (sourceOf && sourceOf.get) {
      Object.defineProperty(MessageEvent.prototype, 'source', {
        configurable: true,
        enumerable: true,
        get() {
          const source = sourceOf.get.call(this)
          if (source) for (const page of nestedPages.values()) if (page.proxy && windowOf.get.call(page.frame) === source) return page.proxy
          return source
        },
      })
    }
    // Its document, for what this frame measures of it: a body as tall as the page says it is.
    Object.defineProperty(FrameProto, 'contentDocument', {
      configurable: true,
      enumerable: true,
      get() {
        const page = nestedPages.get(nestedOf.get(this))
        if (!page) return documentOf.get.call(this)
        // Before the page has told its size: the frame's own, so code sizing the frame on load does not shrink it to 0.
        const frame = this
        const tall = () => page.height || frame.clientHeight || 0
        const wide = () => page.width || frame.clientWidth || 0
        const box = () => ({ top: 0, left: 0, x: 0, y: 0, width: wide(), height: tall(), right: wide(), bottom: tall() })
        const body = { getBoundingClientRect: box, get scrollHeight() { return tall() }, get offsetHeight() { return tall() }, get clientHeight() { return tall() } }
        return { body, documentElement: body, readyState: 'complete', querySelector: () => null, querySelectorAll: () => [] }
      },
    })
    window.addEventListener('message', async event => {
      const data = event.data
      const page = data && typeof data.agentTavernNested === 'string' ? nestedPages.get(data.agentTavernNested) : null
      if (!page || realSource(event) !== windowOf.get.call(page.frame)) return
      if (data.op === 'hello') {
        realSource(event).postMessage({ agentTavernNestedCall: data.agentTavernNested, name: '', state: nestedState(page.frame) }, '*')
        return
      }
      if (data.op === 'size') {
        page.height = Number(data.height) || 0
        page.width = Number(data.width) || 0
        for (const fn of [...page.watchers]) {
          try {
            fn([])
          } catch (error) {
            console.error(error)
          }
        }
        return
      }
      if (data.op === 'idb') {
        const answer = message => realSource(event).postMessage({ agentTavernNestedIdb: data.agentTavernNested, seq: data.seq, ...message }, '*')
        if (!indexedDb) return answer({ ok: false, error: 'IndexedDB' })
        call(String(data.name ?? ''), data.args).then(
          value => answer({ ok: true, value }),
          error => answer({ ok: false, error: String(error?.message ?? error) }),
        )
        return
      }
      if (data.op !== 'call') return
      let value = null
      try {
        if (data.name === '@saveChat') await saveChatFrom(Array.isArray(data.args?.[0]) ? data.args[0] : [])
        else {
          const fn = page.frame.__host && page.frame.__host[data.name]
          if (typeof fn === 'function') value = plainCopy(await fn(...(Array.isArray(data.args) ? data.args : [])))
        }
      } catch (error) {
        console.error(error)
      }
      realSource(event).postMessage({ agentTavernNestedReply: data.agentTavernNested, seq: data.seq, value }, '*')
    })
  }
  const TavernHelper = { ...helper, Mvu }
  // 提示词模板 (ST-Prompt-Template): the app runs the same templates (world book entries and presets before a
  // turn, a reply once written, what messages show), so a card looking for the plugin finds it. Code is rendered
  // by the app with this floor's variables; a context passed in is not used. Features are what the app does.
  const EJS_FEATURES = {
    enabled: true, generate_enabled: true, generate_loader_enabled: false, inject_loader_enabled: false,
    render_enabled: true, render_loader_enabled: false, raw_message_evaluation_enabled: true, filter_message_enabled: false,
    code_blocks_enabled: false, depth_limit: -1, preload_worldinfo_enabled: true, preload_only: true, invert_enabled: true,
    autosave_enabled: true, with_context_disabled: false, sandbox: true, compile_workers: false,
    cache_enabled: 0, cache_size: 64, cache_hasher: 'h32ToString', debug_enabled: false, code_editor: false,
  }
  let ejsFeatures = { ...EJS_FEATURES }
  const allVariables = () => merge(merge(clone(buckets.global), clone(buckets.chat)), clone(messageVars.get(ctx.messageId) || {}))
  const EjsTemplate = {
    evalTemplate: async code => (await call('ejs', { code: String(code ?? ''), messageId: ctx.messageId })).text,
    getSyntaxErrorInfo: async code => (await call('ejs', { code: String(code ?? ''), check: true })).error || '',
    prepareContext: async context => ({ ...allVariables(), ...(isObject(context) ? context : {}) }),
    allVariables,
    saveVariables: async () => {}, // variable writes are saved as they happen
    getFeatures: () => ({ ...ejsFeatures }),
    setFeatures: features => { ejsFeatures = { ...ejsFeatures, ...(isObject(features) ? features : {}) } }, // this frame only
    resetFeatures: () => { ejsFeatures = { ...EJS_FEATURES } },
  }
  // Which app this is, for cards that want to know; no Tavern Helper version is claimed (it would promise all of it).
  // `openSlab`: the card's own button for the 随身册 (养成) → whether it was opened; only right after a click in the frame.
  // `assetUrl` / `assetIndex`: the card's 立绘, 表情, 场景, CG and 界面图 by name, as addresses this frame may load (shared/frame-assets.js).
  const assets = makeAssets ? makeAssets(ctx.assets, { origin: ctx.appOrigin || '', cardId: ctx.cardId || '', key: (ctx.assets && ctx.assets.key) || '', avatar: (ctx.card && ctx.card.avatar) || '', style: (ctx.assets && ctx.assets.shown) || null }) : null
  // The CicaTavern object, one line a member: what the 创作者工具包 publishes as api/cicatavern.md (scripts/creator-kit-spec.mjs
  // reads the @api lines; test/workshop-kit-spec.test.mjs keeps them and the object below one). Each line:
  //   @api <name> | <signature> | <who may call it: 卡 (a card's frames), 插件 (a plugin's), 都可以> | <what it does>
  // and after it, optionally, `@api-meta <name> {JSON}`: since (the first app with it), needs (the abilities it needs, any one
  // of them will do), click (要: only right after the player clicked in the frame), errors (what a failure, a refusal or
  // a timeout looks like). A `|` in a signature is written &#124; (the generator puts it back).
  // @api help | CicaTavern.help() → Promise<{ app, version, apiVersion, apis, abilities, docs }> | 都可以 | 这个应用给框架里的代码的说明：apis 是这一页列的每个接口（名字、写法、谁能用、从哪版起、要的能力……），abilities 是能力表（代号、说法、要不要问玩家、从哪版起……），docs 是创作者工具包的地址（github、mirror 国内镜像）。给编程助手查用
  // @api-meta help {"since": "3.2.0", "errors": "不会失败；旧版应用没有这个函数，写成 CicaTavern.help?.()"}
  // @api has | CicaTavern.has(name) → boolean | 都可以 | 这个应用在这里有没有某个接口：name 写这一页的名字，不带 CicaTavern.，如 'scriptWindow.open'。只看有没有，不看插件声明没声明要的能力。旧版应用没有这个函数，写成 CicaTavern.has?.('…')，得到 undefined 就当没有
  // @api-meta has {"since": "4.0.0", "errors": "不会失败；没有这个接口、名字写错都是 false"}
  // @api apiVersion | CicaTavern.apiVersion → number | 都可以 | 接口的版本，整数，和应用版本分开：某一版应用加了接口或改了行为就加一。要知道有没有某个接口用 has；同一个接口多了选项或改了行为，才看这个数。旧版应用没有，是 undefined
  // @api-meta apiVersion {"since": "4.0.0"}
  // @api compat | CicaTavern.compat → { app, target, functions } | 都可以 | 这是哪个应用；target 写明只兼容酒馆助手 4.x 的一部分；functions 是这里有的酒馆助手函数名
  // @api-meta compat {"since": "1.9.3"}
  // @api openSlab | CicaTavern.openSlab() → Promise<boolean> | 都可以 | 打开当前这张卡的随身册（养成）；只在玩家刚在这个框架里点过之后有效，返回打开了没有。插件 4.0.0 起能用
  // @api-meta openSlab {"since": "2.8.0", "needs": ["game"], "click": "要", "errors": "没打开（没点过、没开游戏规则、在战斗里）返回 false"}
  // @api spar | CicaTavern.spar(name, { practice?, tier? }) → Promise<{ ok, error? }> | 都可以 | 和当前这张卡的敌人图鉴里叫 name 的那个切磋；practice 为 true 是试招（不记结果，要先在框架里点一下）；tier 是 'normal'、'elite'（默认）或 'boss'；不会抛错。插件 4.0.0 起能用；不是试招的会发出一轮，插件还要声明 `send`，没点过就按「自己发送」问玩家
  // @api-meta spar {"since": "2.9.1", "needs": ["game"], "click": "试招要", "errors": "不抛错：失败返回 { ok: false, error }"}
  // @api assetUrl | CicaTavern.assetUrl(ask) → string | 卡 | 卡自己的一张图或一个附带文件的地址，没有就是空字符串。ask 是 { sprite, expression?, outfit? }、{ scene }、{ cg, index? }、{ image }、{ file }、{ avatar: true } 之一；只给一个字符串时先找人物的立绘、再找场景。expression 也可以是自己加的表情或动作的名字；和 outfit 一起写时，那套衣服有这个表情的图就给那张（4.0.0 起）。卡有几种画风时，立绘和 CG 按这一条消息上的画风给（这种画风没有的退回默认那张）。要当 WebGL 贴图，或者要在画布上读像素：先写 image.crossOrigin = 'anonymous'，再设 src（4.1.0 起，更早的版本只能显示）。{ file: '名字' } 是文件包里的附带文件（4.1.0 起，模型、动作、声音、字体、表格都行），用 fetch 读，声音和视频也能直接放进 audio、video；地址只在这一次打开里有效，不要存起来
  // @api-meta assetUrl {"since": "2.9.1", "errors": "没有这张图返回空字符串"}
  // @api assetIndex | CicaTavern.assetIndex() → { avatar, characters, scenes, cgs, images, style, styles } | 卡 | 卡的全部图，按人物、场景、CG、界面图列出地址，给人物志、地图、CG 画廊用；有自己加的表情和动作的人物多一项 moods（id、name、kind、url），画过表情的衣服多 expressions 和 moods（4.0.0 起）；卡有几种画风时 style 是这一条消息上整体用的画风 id，styles 是卡的画风（id、name、note、samples 例图地址），立绘和 CG 都按这条消息上的画风给。卡有附带文件时多一项 files（name、type、size、url，4.1.0 起）
  // @api-meta assetIndex {"since": "2.9.1"}
  // @api frameUi | CicaTavern.frameUi → boolean | 卡 | 应用有没有把卡片界面代码（标题为 @frame-ui 的世界书条目）放进这个框架；为 true 时卡自己不用再读那个条目
  // @api-meta frameUi {"since": "2.9.1"}
  // @api sheet | CicaTavern.sheet() → object 或 null | 都可以 | 玩家的角色表（等级、属性、技能、装备、队伍、钱），和游戏菜单里看到的一样，每次给一份拷贝；卡没开游戏规则时是 null。只读：要改就改卡的变量
  // @api-meta sheet {"since": "2.9.1", "errors": "没开游戏规则是 null"}
  // @api onSheet | CicaTavern.onSheet(fn) → stop() | 都可以 | 角色表每次变了就调用 fn；返回的函数用来停止
  // @api-meta onSheet {"since": "2.9.1"}
  // @api sim | CicaTavern.sim() → object 或 null | 都可以 | 2D 模拟经营盘面的当前视图（天数、节气天气、资金、口碑、预计营收、房间槽位、库房、搭档好感与精力、店里每个伙计的星级等级本事、岗位和是不是跟着出门、手里的招贤帖、等你拿主意的事件和它的选项、上一件事的结果、一局多少天、到了哪个结局、还欠多少债和每天的工钱、今天上门的客人、各方阵营对店里的态度），卡没开模拟经营时是 null。4.0.0 起还有：每个位置能做的货 `slots[].makes`（id）、要用的操作 `slots[].makeBy`，和这些货的名字、本钱、售价、天数 `catalog`。只读拷贝
  // @api-meta sim {"since": "3.2.0", "errors": "没开模拟经营是 null"}
  // @api simAct | CicaTavern.simAct(op) → Promise<boolean> | 都可以 | 在模拟经营盘面上做一件事，和玩家在盘面上点是一样的：排进这一轮，下一条消息一起结算，盘面上能看到、能撤。op 是 {op, …}，比如 {op:'assign', slotId, who} 派岗、{op:'plant', slotId, itemId} 培育、{op:'serve', who, itemId} 给来客上菜、{op:'choose', eventId, option} 拿主意。做不了（钱不够、没有这个人）返回 false。表白（{op:'confess', eventId}，能选谁看 sim().hearts）、招人、买帖子、请走、派活、救人、接着开店、打烊（{op:'open_day'}，会发出这一轮）撤不回来：4.0.0 起玩家在你的界面里亲手点一下能做一件，没点就调返回 false（3.2 一律返回 false）。插件 4.0.0 起能用，盘面上会写明是哪个插件排的；插件排的出行（trek）、哄路上遇见的留下（tame）、给贵客上菜（treat）、打探悬赏（probe），还有熟客会说出口味的卡里的陪来客说话（chat）和上菜（serve），也要玩家点；插件在每张卡上第一次做撤不回来的事时，应用会问玩家一句
  // @api-meta simAct {"since": "3.2.0", "needs": ["game"], "click": "撤不回来的事：玩家刚点过，点一下做一件", "errors": "做不了、没点过、玩家没允许都返回 false；卡的经营规则写了 plugins: false 时，插件调用返回 false"}
  // @api onSim | CicaTavern.onSim(fn) → stop() | 都可以 | 模拟经营盘面每次变了就调用 fn；返回的函数用来停止
  // @api-meta onSim {"since": "3.2.0"}
  // @api switchHero | CicaTavern.switchHero(name) → Promise<boolean> | 都可以 | 群像卡：从下一轮起扮演另一位主角，和游戏菜单里的「切换」一样；name 不是主角之一就不换。插件 4.0.0 起能用
  // @api-meta switchHero {"since": "2.9.1", "needs": ["game"], "errors": "不是主角之一、没开游戏规则返回 false；卡的游戏规则写了 plugins: false 时，插件调用返回 false"}
  // @api ui.theme | CicaTavern.ui.theme() → Promise<{ dark, lang, colors, fonts, radius }> | 都可以 | 应用现在的主题：深浅、语言、颜色、字体、圆角。CSS 里直接用同一份的 `--cica-*` 变量
  // @api-meta ui.theme {"since": "4.0.0", "errors": "不会失败"}
  // @api ui.onThemeChange | CicaTavern.ui.onThemeChange(fn) → stop() | 都可以 | 主题变了时调用 fn(theme)，值和 ui.theme() 的一样；`--cica-*` 变量自己会跟着变，不用管
  // @api-meta ui.onThemeChange {"since": "4.0.0"}
  // @api ui.menu.add | CicaTavern.ui.menu.add({ id, label, where, hint?, role? }, onClick) → remove() | 都可以 | 往应用的菜单里加一项，由应用画。where 是 'message'（每条消息的「⋯」；role 写 'user' 或 'assistant' 就只在那一方的消息上出现）或 'chat'（输入框旁的插件按钮，视觉小说里在「游戏」菜单）。点了调用 onClick：'message' 的带 { messageId, nodeId, role, text }，text 是玩家在那条消息里选中的字，没选是空字符串；'chat' 的带 {}。同一个 id 再加就换掉旧的；返回的函数用来去掉。label 最多 24 字，hint（下面一行小字）60 字，每处最多 8 项
  // @api-meta ui.menu.add {"since": "4.0.0", "errors": "没写 id、label、onClick 或 where 写错：当场抛 Error；超过 8 项：不加，弹出提示"}
  // @api ui.message.set | CicaTavern.ui.message.set(messageId, { badge?, tone?, note?, buttons? } 或 null) → Promise<boolean> | 都可以 | 在一条消息下面挂一行，由应用画：badge 是短标签（24 字），tone 是标签的颜色 'info'、'good' 或 'warn'，note 是说明（300 字，超过两行先折起来），buttons 是最多 3 个 { label, onClick }，点了调用 onClick({ messageId, nodeId })。再调用就整行换掉，写 null 去掉。messageId 是楼层，-1 是最新一楼。只画在那一个版本的回复上，左右翻过去就不显示。不存盘：框架没了就没了，换对话、重新载入后自己再挂
  // @api-meta ui.message.set {"since": "4.0.0", "errors": "没有这一楼返回 false；挂了超过 200 条消息：Promise 以 Error 拒绝"}
  // @api ui.input.get | CicaTavern.ui.input.get() → string | 都可以 | 输入框里现在的字
  // @api-meta ui.input.get {"since": "4.0.0"}
  // @api ui.input.set | CicaTavern.ui.input.set(text, { at }?) → Promise<string> | 都可以 | 写进输入框，不发送。at 是 'replace'（默认，整个换掉）、'end'（接在后面）或 'cursor'（插在光标处，换掉选中的字）；返回写完后输入框里的全文
  // @api-meta ui.input.set {"since": "4.0.0", "needs": ["messages", "send"], "errors": "没声明能力：Promise 以 Error 拒绝"}
  // @api ui.dialog | CicaTavern.ui.dialog({ title, text, buttons?, input? }) → Promise<{ button, text? } 或 { closed: true }> | 都可以 | 弹一个应用样式的对话框，标明是谁弹的。text 是纯文本（2000 字），buttons 是最多 3 个名字或 { label, danger? }，第一个最显眼，不写就只有「知道了」；input 写 { value?, placeholder?, long? } 会多一个输入框（long 是多行）。返回点了第几个（从 0 数）和填的字；玩家关掉返回 { closed: true }。不限时间；一次一个，后面的排队，最多排 5 个
  // @api-meta ui.dialog {"since": "4.0.0", "errors": "title 和 text 都没写、排队超过 5 个：Promise 以 Error 拒绝"}
  // @api ui.toast | CicaTavern.ui.toast(text) | 都可以 | 弹一行提示，几秒后自己消失
  // @api-meta ui.toast {"since": "4.0.0"}
  // @api ui.scrollTo | CicaTavern.ui.scrollTo(messageId) → Promise<boolean> | 都可以 | 把对话滚到这一楼并闪一下；-1 是最新一楼
  // @api-meta ui.scrollTo {"since": "4.0.0", "errors": "没有这一楼、开着视觉小说返回 false"}
  // @api commands.register | CicaTavern.commands.register({ name, help?, aliases?, args?, run }) → Promise<remove()> | 都可以 | 登记一个斜杠命令：玩家在输入框里打「/名字」就能用（打 / 会列出来，写明是谁的），triggerSlash 和快捷回复也能调，能用 `&#124;` 和自带命令接起来。run({ args, text, chatId, by }) 里 args 是写成 key=值 的参数，text 是其余的字（写成闭包的是闭包里的原文，用 triggerSlash(text) 执行），by 是 'player'（玩家打的，算刚点过你）或 'script'；返回的文字交给下一个命令，可以返回 Promise，不限时。args 写 [{ name, about }]，只用来提示用法，不写 name 的那条说明其余的字。命令按登记它的那一方的权限执行。框架没了命令就没了，回复里的卡面每次出现都登记一次就行
  // @api-meta commands.register {"since": "EXTEND_SINCE", "errors": "看 error.code：taken（和自带命令重名，或别人先登记了）、invalid（没写 name 或 run；名字里有空格或 |，或以 / # : 开头）。run 抛错：那一串命令停下，把你的错误告诉玩家"}
  // @api commands.list | CicaTavern.commands.list() → Promise<[{ name, aliases, help, from, builtIn }]> | 都可以 | 现在能用的斜杠命令：登记的（from 是谁的）和应用自带、能直接打的（builtIn 为 true）
  // @api-meta commands.list {"since": "EXTEND_SINCE", "errors": "不会失败"}
  // @api sendPipeline.register | CicaTavern.sendPipeline.register({ id, priority?, timeoutMs?, historyLimit?, prepare }) → () => void | 插件 | 玩家普通发送时，扩展改字之后，按 priority 由小到大依次调用 prepare({ chatId, turnId, input, messages, signal, reportProgress })。historyLimit 默认 12，0–50 条；reportProgress(current, total) 只显示数字。返回 { context: 临时参考文字 } 或 null，可异步。建议在插件常驻脚本登记；只支持无持久会话的 API 正文模型。调用模型还要声明 model 并把 signal 传给 generate。返回注销函数
  // @api-meta sendPipeline.register {"since":"4.1.0","needs":["prepare"],"errors":"参数不合法抛错；玩家拒绝、失败或超时跳过，不改输入"}
  // @api model.quota | CicaTavern.model.quota() → Promise<ModelQuota> | 都可以 | 只查本页自己的本地额度，不询问授权，不调用模型，不是供应商余额。limit 为每 windowMs 毫秒最多几次，remaining 为剩余次数，concurrency 为并发上限，inFlight 已发出，queued 在等待。resetInMs 是最早一笔额度释放还需的毫秒（无记录为 0），nextInMs 是当前有空位还需的毫秒（并发满或等候前序核对时可能为 null、可用为 0，不预留）。queueSupported 为 true 才可传 queue:true。后台任务没有此方法
  // @api-meta model.quota {"since":"4.1.0","needs":["model"],"errors":"undeclared、not-allowed、unavailable"}
  // @api model.budget | CicaTavern.model.budget({ model?, maxTokens? }) → Promise<{ model, maxTokens, upstreamMaxTokens: null }> | 都可以 | 只估算本次请求在酒馆内的输出上限，不发模型请求。与 generate 使用同样的选择和上限；上游真实上限未知。普通框架、独立悬浮页和原生扩展可用
  // @api-meta model.budget {"since":"4.1.0","needs":["model"],"errors":"no-model（未就绪）、invalid（参数不合法）、undeclared、unavailable、no-chat"}
  // @api model.list | CicaTavern.model.list() → Promise<[{ id, label, ready }]> | 都可以 | 能用哪几个模型：id 是 'chat'（这段对话的模型）、'helper'（玩家选的辅助模型）、'own'（玩家给这个插件单独选的，只有插件有）；label 是模型的名字，ready 为 false 就是没选或用不了。看不到供应商、地址和密钥
  // @api-meta model.list {"since": "4.0.0", "needs": ["model"], "errors": "看 error.code：undeclared、unavailable、no-chat"}
  // @api model.pick | CicaTavern.model.pick() → Promise<{ label } 或 null> | 插件 | 请玩家给这个插件单独选一个模型（应用弹出选择框），以后用 model: 'own' 调它；不选是 null。玩家也能在插件的「权限」里改
  // @api-meta model.pick {"since": "4.0.0", "needs": ["model"], "click": "玩家刚点过这个插件", "errors": "看 error.code：need-gesture（没有刚点过）、undeclared、unavailable"}
  // @api model.generate | CicaTavern.model.generate({ prompt, system?, context?, model?, maxTokens?, onText?, id?, signal?, queue? }) → Promise<{ text, model, cut, usage }> | 都可以 | 调一次模型，内容不进对话。普通框架从 4.1.0 起可传 AbortSignal 取消，也可传 queue:true 按调用方先到先等空位（悬浮页和后台任务不支持排队）。默认不排队。等待不扣次数，失败不重试。准备阶段要传当轮 signal，等待也算超时。context 是 'chat'（默认，带角色卡、世界书和剧情）或 'none'（只发 system 和 prompt）；model 是 model.list 里的 id，默认 'chat'；maxTokens 不写是 32000（玩家在供应商里填的「最大输出 token」更大就按玩家的，更小也按玩家的），最多 65536。思考也算在里面。4.0.x 默认 8192，最多 32768。onText(目前为止的全文) 边写边调用。cut 为 true 是写到上限被截断；usage 是 { input, output }。回复正在写时也能调。每个插件（或卡）同时 2 次、每分钟 10 次，各算各的
  // @api-meta model.generate {"since": "4.0.0", "needs": ["model"], "errors": "看 error.code：no-model（选的那个没有，不会改用别的）、not-allowed（玩家没允许）、busy、too-many、stopped、invalid、chat-changed、model-changed（排队期间更换模型）、failed"}
  // @api model.stop | CicaTavern.model.stop(id?) → Promise<number> | 都可以 | 停下自己的 model.generate 调用（包括排队的），写 id 只停那一个；返回停了几个
  // @api-meta model.stop {"since": "4.0.0", "needs": ["model"], "errors": "没有在写的返回 0"}
  // @api chat.info | CicaTavern.chat.info() → Promise<{ id, title, cardId, card, user, messages, turns, preset, style, model }> | 都可以 | 这段对话是什么：标题、卡名、玩家名、楼层数、轮数、预设名、模型名；style 是正在用的文风 { name, text }
  // @api-meta chat.info {"since": "4.0.0", "needs": ["system"], "errors": "看 error.code：no-chat、undeclared、unavailable"}
  // @api chat.messages | CicaTavern.chat.messages({ from?, limit? }?) → Promise<{ total, from, next, messages }> | 都可以 | 读当前分支的整段对话，一次最多 100 楼（合计约 30 万字）；from 是从第几楼读起，负数从末尾数；next 是下一页的 from，读完是 null。每楼 { messageId, nodeId, role, text, hidden, version, versions }。玩家那一楼做过检定时多一项 check { roll, stat, modifier, total, dc, tier }（4.1.0 起），是已经存下的结果，拿来重放骰子，不要再掷
  // @api-meta chat.messages {"since": "4.0.0", "needs": ["history"], "errors": "看 error.code：invalid、no-chat、undeclared、unavailable"}
  // @api chat.injections | CicaTavern.chat.injections() → Promise<{ waiting, sent }> | 都可以 | 自己用 injectPrompts 放进这段对话的提示词，只有编号，没有内容。waiting 是玩家接着最新一楼说话时会带上的：[{ id, once, withMessage }]。sent 是当前分支上随玩家的消息发出去过的：[{ nodeId, id }]，从早到晚，nodeId 是玩家那一楼；只有放的时候写了 withMessage: true 的才记。换分支、删消息、编辑重发以后重新读一次，就知道玩家在这条线上做过什么
  // @api-meta chat.injections {"since": "4.1.0", "needs": ["inject"], "errors": "看 error.code：no-chat、undeclared、unavailable"}
  // @api chat.addVersion | CicaTavern.chat.addVersion(text, { nodeId }?) → Promise<{ nodeId, versions }> | 都可以 | 给最新的回复加一个版本并翻到它：变量和游戏照原来那版，原来那版还在，玩家左右翻就能换回。写 nodeId（开始时最新回复的）就只在它还是最新一楼、还显示着时才加。4.0.1 起，最新一楼只有思考、没有正文时，放进去的就是这一轮的正文，变量和游戏按它算
  // @api-meta chat.addVersion {"since": "4.0.0", "needs": ["messages"], "errors": "看 error.code：changed（最新的回复换了）、busy（正在生成）、no-reply、folded、archived、subscription（这条回复不支持加版本，改用 setChatMessages）、invalid"}
  // @api chat.showVersion | CicaTavern.chat.showVersion(nodeId) → Promise<{ nodeId }> | 都可以 | 最新的回复翻到它的另一个版本，nodeId 是那一版的
  // @api-meta chat.showVersion {"since": "4.0.0", "needs": ["messages"], "errors": "同 chat.addVersion"}
  // @api memory.add | CicaTavern.memory.add({ kind, title, text, keys? }) → Promise<条目> | 插件 | 往记忆簿加一条，kind 是 'person'、'event'、'thing' 或 'promise'；标题最多 40 字，正文最多 600 字。玩家在记忆簿里能看到、能撤销
  // @api-meta memory.add {"since": "4.0.0", "needs": ["memoryWrite"], "errors": "看 error.code：off（长期记忆没开）、full（满了）、protected（玩家删过同名的）、busy、folded、invalid"}
  // @api memory.update | CicaTavern.memory.update(id, { kind?, title?, text?, keys? }) → Promise<条目> | 插件 | 改一条记忆，没写的照旧。玩家改过、固定或限定知情的不能动
  // @api-meta memory.update {"since": "4.0.0", "needs": ["memoryWrite"], "errors": "同 memory.add，另有 protected（玩家的）、not-found"}
  // @api memory.remove | CicaTavern.memory.remove(id) → Promise<null> | 插件 | 去掉一条记忆，规则同 memory.update
  // @api-meta memory.remove {"since": "4.0.0", "needs": ["memoryWrite"], "errors": "同 memory.update"}
  // @api changes.list | CicaTavern.changes.list() → Promise<[{ id, at, undone, items: [{ kind, id, name, op }] }]> | 都可以 | 自己对预设、人设、角色卡和世界书做过的改动，新的在前，留 30 天。「自己」是这个插件、这张卡或这个预设的脚本，看不到别人的。kind 是 preset、persona、card、book、style 或 picks（默认选用的），op 是 edit、create 或 delete。消息、变量和记忆簿的改动不在里面
  // @api-meta changes.list {"since": "EXTEND_SINCE", "errors": "看 error.code：failed"}
  // @api changes.undo | CicaTavern.changes.undo(id, { conflicts }?) → Promise<{ changeId, left: [{ kind, id, name, part, why }] }> | 都可以 | 撤销自己的一次改动，删除的也会还原。玩家后来改过别处的留着；改了同一处时默认什么都不动，报 changed，写 conflicts: 'mine' 就留玩家的、撤掉其余的，留下的在 left 里。撤销本身也是一次改动，用返回的 changeId 能再撤回来。不用玩家点过，也不问
  // @api-meta changes.undo {"since": "EXTEND_SINCE", "errors": "看 error.code：changed（玩家后来改过同一处）、gone（记录过期、已经撤销过，或者那样东西整个删掉了）、not-found（不是自己的改动）、busy（正在生成，或文件被占用）、invalid"}
  // @api presets.list | CicaTavern.presets.list() → Promise<[{ id, name, builtin, inUse }]> | 都可以 | 玩家的全部预设，和应用自带的两个。builtin 是自带的和它们的快照：能用、能删快照，内容改不了；inUse 是这段对话在用的那个
  // @api-meta presets.list {"since": "EXTEND_SINCE", "needs": ["presets"], "errors": "看 error.code：undeclared、not-allowed、unavailable"}
  // @api presets.get | CicaTavern.presets.get(id) → Promise<{ id, name, settings, prompts, prompts_unused, extensions }> | 都可以 | 一个预设的全部内容，写法和酒馆助手的 getPreset 一样；自带的两个也能读，规则在条目里，拿去新建就是一份能改的
  // @api-meta presets.get {"since": "EXTEND_SINCE", "needs": ["presets"], "errors": "看 error.code：not-found、undeclared、not-allowed、unavailable"}
  // @api presets.create | CicaTavern.presets.create(name, preset?) → Promise<{ id, name, changeId }> | 都可以 | 新建一个预设，不会自动换上。preset 是 presets.get 给的那种内容，正则和脚本放在 extensions 里；不写就是只有角色卡、世界书、聊天记录这些位置的空预设
  // @api-meta presets.create {"since": "EXTEND_SINCE", "needs": ["presets"], "errors": "看 error.code：taken（重名）、invalid、undeclared、not-allowed、unavailable"}
  // @api presets.update | CicaTavern.presets.update(id, preset) → Promise<{ id, name, changeId }> | 都可以 | 改一个预设，只写要改的部分：settings、prompts、prompts_unused、extensions。写了 prompts 时，没列进去的条目留着、照原来的开关
  // @api-meta presets.update {"since": "EXTEND_SINCE", "needs": ["presets"], "errors": "看 error.code：not-found、builtin（应用自带的）、invalid、busy（这段对话在用它，又正在生成）、undeclared、not-allowed、unavailable"}
  // @api presets.rename | CicaTavern.presets.rename(id, name) → Promise<{ id, name, changeId }> | 都可以 | 改名，用它的对话照旧用它
  // @api-meta presets.rename {"since": "EXTEND_SINCE", "needs": ["presets"], "errors": "看 error.code：taken、not-found、builtin、invalid、undeclared、not-allowed、unavailable"}
  // @api presets.remove | CicaTavern.presets.remove(id) → Promise<{ id, changeId }> | 都可以 | 删掉一个预设，进回收站，玩家 30 天内能还原
  // @api-meta presets.remove {"since": "EXTEND_SINCE", "needs": ["presets"], "errors": "看 error.code：not-found、builtin、busy、undeclared、not-allowed、unavailable"}
  // @api presets.use | CicaTavern.presets.use(id) → Promise<{ id, changeId }> | 都可以 | 这段对话换用一个预设，别的对话不变；自带的写 'basic'（基础预设）或 'vn'（视觉小说预设）。下一轮会重写一次缓存。换预设不算改动，changeId 是 null，要换回去再调一次
  // @api-meta presets.use {"since": "EXTEND_SINCE", "needs": ["presets"], "errors": "看 error.code：no-chat、not-found、busy、undeclared、not-allowed、unavailable"}
  // @api personas.list | CicaTavern.personas.list() → Promise<[{ id, name, title, isDefault, current }]> | 都可以 | 玩家的全部人设（设置里的「你的角色」）；current 是这段对话在用的
  // @api-meta personas.list {"since": "EXTEND_SINCE", "needs": ["personas"], "errors": "看 error.code：undeclared、not-allowed、unavailable"}
  // @api personas.get | CicaTavern.personas.get(id) → Promise<{ id, name, title, description, isDefault, current, cardIds }> | 都可以 | 一个人设的内容；cardIds 是指定用它的卡
  // @api-meta personas.get {"since": "EXTEND_SINCE", "needs": ["personas"], "errors": "看 error.code：not-found、undeclared、not-allowed、unavailable"}
  // @api personas.create | CicaTavern.personas.create({ name, title?, description? }) → Promise<{ id, name, changeId }> | 都可以 | 新建一个人设，可以和别的重名。title 是只给玩家看的备注，不发给模型
  // @api-meta personas.create {"since": "EXTEND_SINCE", "needs": ["personas"], "errors": "看 error.code：invalid（没写名字）、undeclared、not-allowed、unavailable"}
  // @api personas.update | CicaTavern.personas.update(id, { name?, title?, description? }) → Promise<{ id, name, changeId }> | 都可以 | 改一个人设，没写的照旧。这段对话在用它的话马上跟着变，下一轮会重写一次缓存
  // @api-meta personas.update {"since": "EXTEND_SINCE", "needs": ["personas"], "errors": "看 error.code：not-found、invalid、busy（这段对话在用它，又正在生成）、undeclared、not-allowed、unavailable"}
  // @api personas.remove | CicaTavern.personas.remove(id) → Promise<{ id, changeId }> | 都可以 | 删掉一个人设，进回收站。删的是默认的，下一个就成了默认的
  // @api-meta personas.remove {"since": "EXTEND_SINCE", "needs": ["personas"], "errors": "看 error.code：last（只剩这一个）、not-found、busy、undeclared、not-allowed、unavailable"}
  // @api personas.use | CicaTavern.personas.use(id) → Promise<{ id, changeId }> | 都可以 | 这段对话换用一个人设，玩家的名字跟着换，写过的内容不变。不算改动，changeId 是 null
  // @api-meta personas.use {"since": "EXTEND_SINCE", "needs": ["personas"], "errors": "看 error.code：no-chat、not-found、busy、undeclared、not-allowed、unavailable"}
  // @api personas.setDefault | CicaTavern.personas.setDefault(id) → Promise<{ id, changeId }> | 都可以 | 卡没指定时，新对话用哪个人设；开始了的对话不变
  // @api-meta personas.setDefault {"since": "EXTEND_SINCE", "needs": ["personas"], "errors": "看 error.code：not-found、undeclared、not-allowed、unavailable"}
  // @api characters.list | CicaTavern.characters.list() → Promise<[{ id, name, current }]> | 都可以 | 玩家的全部角色卡，归档的也在；current 是这段对话的卡。id 和 navigation.cards 里的是同一个
  // @api-meta characters.list {"since": "EXTEND_SINCE", "needs": ["characters"], "errors": "看 error.code：undeclared、not-allowed、unavailable"}
  // @api characters.get | CicaTavern.characters.get(id) → Promise<Character> | 都可以 | 一张卡的内容，写法和酒馆助手的 getCharacter 一样（description、first_messages、creator_notes、version、worldbook、extensions…），另有 id、name、personality、scenario、mes_example、system_prompt、post_history_instructions、tags 和 worldbook_ids。avatar 是卡的 id，头像用 navigation.avatar 读
  // @api-meta characters.get {"since": "EXTEND_SINCE", "needs": ["characters"], "errors": "看 error.code：not-found、undeclared、not-allowed、unavailable"}
  // @api characters.create | CicaTavern.characters.create({ name, avatar?, worldbook?, … }) → Promise<{ id, name, changeId }> | 都可以 | 新建一张卡，字段同 characters.get，只有 name 必须写，可以重名。avatar 写图片的 Blob；worldbook 写一本世界书的名字，会挂到卡上
  // @api-meta characters.create {"since": "EXTEND_SINCE", "needs": ["characters"], "errors": "看 error.code：invalid（没写名字，图片读不了或超过 15 MB）、not-found（没有这本世界书，卡也没有建）、undeclared、not-allowed、unavailable"}
  // @api characters.update | CicaTavern.characters.update(id, patch) → Promise<{ id, name, changeId }> | 都可以 | 改一张卡，没写的照旧；写 name 就是改名。worldbook 写 null 会摘下挂着的那本，卡里自带的世界书不受影响，用 books.replace('card-' + id, …) 改
  // @api-meta characters.update {"since": "EXTEND_SINCE", "needs": ["characters"], "errors": "看 error.code：not-found、invalid、busy（是这段对话的卡，又正在生成）、undeclared、not-allowed、unavailable"}
  // @api characters.remove | CicaTavern.characters.remove(id) → Promise<{ id, changeId }> | 都可以 | 删掉一张卡，进回收站，立绘、配乐都能一起还原。它的对话都留着
  // @api-meta characters.remove {"since": "EXTEND_SINCE", "needs": ["characters"], "errors": "看 error.code：not-found、busy、undeclared、not-allowed、unavailable"}
  // @api books.list | CicaTavern.books.list() → Promise<[{ id, name, description, scanDepth, entries, enabled, constant, global }]> | 都可以 | 玩家的全部独立世界书。entries、enabled、constant 是条数；卡里自带的不在里面，用 'card-' + 卡的 id 读
  // @api-meta books.list {"since": "EXTEND_SINCE", "needs": ["books"], "errors": "看 error.code：undeclared、not-allowed、unavailable"}
  // @api books.get | CicaTavern.books.get(id) → Promise<{ id, name, description, scanDepth, entries }> | 都可以 | 一本世界书，条目写法和酒馆助手的 getWorldbook 一样。id 写 'card-' + 卡的 id 就是那张卡自带的
  // @api-meta books.get {"since": "EXTEND_SINCE", "needs": ["books"], "errors": "看 error.code：not-found（卡没有自带世界书也是它）、undeclared、not-allowed、unavailable"}
  // @api books.create | CicaTavern.books.create(name, entries?) → Promise<{ id, name, changeId }> | 都可以 | 新建一本独立世界书。建好还没有对话读它，要挂到卡上（setCard）或设成全局（setGlobal）。只对这段对话有效的书用 createWorldbook
  // @api-meta books.create {"since": "EXTEND_SINCE", "needs": ["books"], "errors": "看 error.code：taken（重名）、invalid、undeclared、not-allowed、unavailable"}
  // @api books.replace | CicaTavern.books.replace(id, entries) → Promise<{ id, name, changeId }> | 都可以 | 换掉一本书的全部条目：没列进去的就删了，uid 对得上的只改写了的部分。'card-' + 卡的 id 也能写，卡没有自带的就新建
  // @api-meta books.replace {"since": "EXTEND_SINCE", "needs": ["books"], "errors": "看 error.code：not-found、invalid、busy（这段对话在用它，又正在生成）、undeclared、not-allowed、unavailable"}
  // @api books.remove | CicaTavern.books.remove(id) → Promise<{ id, changeId }> | 都可以 | 删掉一本独立世界书，进回收站；用到它的卡一起摘下，还原时再挂回去
  // @api-meta books.remove {"since": "EXTEND_SINCE", "needs": ["books"], "errors": "看 error.code：not-found、invalid（卡里自带的不能单独删）、busy、undeclared、not-allowed、unavailable"}
  // @api books.setGlobal | CicaTavern.books.setGlobal(ids) → Promise<{ ids, changeId }> | 都可以 | 哪几本是全局的（每段对话都用）。整个换掉：要加一本，先用 books.list 看现在有哪些
  // @api-meta books.setGlobal {"since": "EXTEND_SINCE", "needs": ["books"], "errors": "看 error.code：not-found（一本都不会改）、busy、undeclared、not-allowed、unavailable"}
  // @api books.setCard | CicaTavern.books.setCard(cardId, ids) → Promise<{ cardId, ids, changeId }> | 都可以 | 一张卡挂哪几本，整个换掉，现在挂着的在 characters.get 的 worldbook_ids 里。卡里自带的一直在，不用写
  // @api-meta books.setCard {"since": "EXTEND_SINCE", "needs": ["books"], "errors": "看 error.code：not-found、busy、undeclared、not-allowed、unavailable"}
  // @api events.on | CicaTavern.events.on(kind, fn) → stop() | 都可以 | 应用里发生了什么，发生时调用 fn({ kind, seq, missed, chatId, … })：生成开始和结束、换对话、楼层增删改、面板开合、应用切到后台等，每种带什么见下面的「事件」表。kind 是一种的名字、几种的数组，或 '*'（除了 generation.stream 的全部）。只给编号和楼层，内容用已有的函数去读。seq 在这个框架里从 1 起逐个加一；missed 是 true 说明上次收到以后漏过事件（框架还没载入完时发的也算），该把要用的重读一遍。返回取消函数
  // @api-meta events.on {"since": "4.0.0", "errors": "不会失败；不认识的 kind 收不到东西，先看 events.kinds"}
  // @api events.kinds | CicaTavern.events.kinds → string[] | 都可以 | 这个应用会发的事件的名字，用来看某一种有没有
  // @api-meta events.kinds {"since": "4.0.0"}
  // @api plugin.storage.usage | CicaTavern.plugin.storage.usage() → Promise | 插件 | 查询本插件所有对话合计用量、上限、只读状态和版本
  // @api-meta plugin.storage.usage {"since": "3.2.0", "errors": "Promise 以 Error 拒绝，按 error.code 分支（见下）"}
  // @api plugin.storage.read | CicaTavern.plugin.storage.read({prefix, after, revision}?) → Promise | 插件 | 当前对话的一批键值，返回 {entries, next, revision}；next 为空时读完
  // @api-meta plugin.storage.read {"since": "3.2.0", "errors": "同 usage"}
  // @api plugin.storage.write | CicaTavern.plugin.storage.write(entries, revision?) → Promise | 插件 | 当前对话批量写入 [[键, 字符串值]]；整批成功才返回新用量
  // @api-meta plugin.storage.write {"since": "3.2.0", "errors": "同 usage；整批没写进去"}
  // @api plugin.storage.remove | CicaTavern.plugin.storage.remove(keys, revision?) → Promise | 插件 | 当前对话批量删除，返回新用量
  // @api-meta plugin.storage.remove {"since": "3.2.0", "errors": "同 usage"}
  // @api plugin.post | CicaTavern.plugin.post(data) → Promise | 插件 | 发给同一个插件的其他框架（脚本、面板、设置页），它们用 plugin.onMessage 收到
  // @api-meta plugin.post {"since": "3.0.0", "errors": "不在插件的框架里调用会失败"}
  // @api plugin.onMessage | CicaTavern.plugin.onMessage(fn) → stop() | 插件 | 收同一个插件其他框架发来的消息；返回的函数用来停止
  // @api-meta plugin.onMessage {"since": "3.0.0"}
  // @api panel.open | CicaTavern.panel.open() → Promise | 插件 | 展开插件在右栏的面板（要声明 panel）。手机和窄窗口里右栏是收着的抽屉：玩家刚点过这个插件时会把面板拉出来，不然只是展开，等玩家自己点开（4.0.0 起）
  // @api-meta panel.open {"since": "3.0.0", "needs": ["panel"], "errors": "没声明 panel：Promise 以 Error 拒绝，错误日志记一条"}
  // @api panel.close | CicaTavern.panel.close() → Promise | 插件 | 关上插件的面板（要声明 panel）
  // @api-meta panel.close {"since": "3.0.0", "needs": ["panel"], "errors": "同 panel.open"}
  // @api panel.setTitle | CicaTavern.panel.setTitle(text) → Promise | 插件 | 改面板的标题，最多 30 个字（要声明 panel）
  // @api-meta panel.setTitle {"since": "3.0.0", "needs": ["panel"], "errors": "同 panel.open；超过 30 个字截掉"}
  // @api context.usage | CicaTavern.context.usage() → Promise<{ used, window, threshold, auto, source }> | 插件 | 这段对话上下文用了多少：和顶栏「8.6万/100万」同一个数（上一轮实际算的，不算思考；刚压缩完是 0），window 是模型上限，threshold 是到多少自动压缩，auto 是开没开自动压缩，source 是上限从哪来（set 玩家设的、learned、table、guess）
  // @api-meta context.usage {"since": "3.2.0", "needs": ["system"], "errors": "没声明 system、插件关着、对话切走了：Promise 以 Error 拒绝"}
  // @api context.archive | CicaTavern.context.archive() → Promise<{ summary, turns, at, model, kept, by } 或 null> | 插件 | 当前分支上最新一份剧情存档：summary 正文，turns 压缩到第几轮，at 时间，model 写它的模型，kept 是不用模型、只留原文时留的轮数，by 是写它的插件的名字（4.0.1 起；应用写的是 null，插件写的 model 是 null）；没有存档是 null
  // @api-meta context.archive {"since": "3.2.0", "needs": ["system"], "errors": "同 context.usage"}
  // @api memory.list | CicaTavern.memory.list({ kind?, since? }?) → Promise<条目[]> | 插件 | 当前分支在用的记忆簿条目 { id, kind, title, keys, text, from, to, pinned, story? }，旧版或未标注时可无 story；可选标注含 when（时间）、people（涉及人物数组）、knownBy（知情人数组，空数组表示待核实）、basis（fact/rumor/guess）、state（open/done/cancelled/past）、muted（仅留档）。读取包含受限条目，勿当作角色已知。from、to 是整数轮次；kind 只要一类（person、event、thing、promise），since 只要到这一轮还有效的；玩家关着长期记忆时是空数组
  // @api-meta memory.list {"since": "3.2.0", "needs": ["system"], "errors": "同 context.usage"}
  // @api memory.lineage | CicaTavern.memory.lineage() → Promise<{native,path,floors,first,api,grant,nativeTurns,receipt,memoryModelLabel,memoryModelRef,memoryOptionsV1}> | 插件 | native 为内置长期记忆开关；api 表示使用 API 对话模型；grant 为本机对本插件改写请求的授权（allow、deny 或尚未选择的 null）。path 是本分支可见完整问答对的指纹；floors 是对应楼层号对；first 是可取正文的首个序号（1 起）。nativeTurns 为每对对应的内置剧情轮次。memoryOptionsV1 为 true 才支持本次整理单独指定输出上限和思考。memoryModelLabel 为记忆簿所选整理模型的显示名，memoryModelRef 为对应的不透明标记，不可用时为空。receipt 只反馈本插件在当前已完成末轮给模型的请求：{status:included/none/timeout/failed,count:条数,n:问答序号} 或 null。旧版无此方法，请先检查。
  // @api-meta memory.lineage {"since": "3.2.2", "needs": ["system"], "errors": "同 context.usage"}
  // @api memory.turns | CicaTavern.memory.turns({from,to,anchor}) → Promise<数组> | 插件 | 仅页面：取最近消息范围内的问答正文 [{n,user,assistant}]，从 first 起，含首尾最多十对，anchor 必须是 path[to-1]。请在整理完成后再次核对指纹。
  // @api-meta memory.turns {"since": "3.2.2", "needs": ["system","messages"], "errors": "无权限、范围不符、对话切换或指纹变化时拒绝"}
  // @api memory.recalled | CicaTavern.memory.recalled() → Promise<string[]> | 插件 | 最近一轮「想起」的记忆条目的标题；关闭长期记忆时是空数组
  // @api-meta memory.recalled {"since": "3.2.0", "needs": ["system"], "errors": "同 context.usage"}
  // @api vn.state | CicaTavern.vn.state() → Promise<{ on, scene, sprites, line, lines }> | 插件 | 视觉小说：on 是这段对话开没开视觉小说，scene 是当前地点 { place, drawn }，sprites 是台上的人 [{ name, expression }]，line 是正在读第几句（从 0 数），lines 是这一轮一共几句；没开时 scene、sprites 为空
  // @api-meta vn.state {"since": "3.2.0", "needs": ["system"], "errors": "同 context.usage"}
  // @api context.onCompaction | CicaTavern.context.onCompaction(fn) → stop() | 插件 | 剧情存档有变化时调用 fn({ chatId, nodeId, revision, eventId, kind })：kind 是 compactionStarted（开始压缩）、compaction（压缩完、存好了）、compactionFailed、compactionEdited（玩家改了存档）、compactionDropped（撤销了存档）、reload（切了分支、回退或同步了，状态要重读）。只说变了，不带内容：要内容调 context.archive()。只发保存成功之后的，页面关着、切走时的不补发：回来时自己重读一遍
  // @api-meta context.onCompaction {"since": "3.2.0", "needs": ["system"], "errors": "不会失败；没声明 system 时收不到"}
  // @api compaction.provide | CicaTavern.compaction.provide(fn) → Promise<remove()> | 插件 | 登记：压缩时由你来写剧情存档，写不成由应用写。fn(task) 返回存档的文字（模型的原话就行，标签由应用去掉），或 { summary, memory }；返回 null 这次不接，由应用写；抛错时玩家看到原因，存档不动。自动压缩也先问你，最多等 180 秒，没写成就由应用写。task：by 是谁发起的（'player'、'plugin'，自动压缩是 'auto'），names，direct（true 是直连对话），opening 开场，turns 上次压缩以后的每一轮 [{ turn, user, reply }]（不含隐藏、删除的和思考），archive 之前的存档 { summary, turns } 或 null（新的要把它也写进去），instruction 应用自己会发给模型的完整说明，memory 声明了 memoryWrite、这次会写记忆时是 { entries }（交回的 memory 写 { entries: [{ kind, title, text, keys }], removed: ['标题'] }），signal 玩家停下时触发。剧情存档至少 200 字，最多 6 万字。登记随框架，每次加载登记一次；同一个插件再登记，用新的
  // @api-meta compaction.provide {"since": "SINCE_4_0_1", "needs": ["compact"], "errors": "看 error.code：undeclared、not-allowed（玩家关了这一项）、invalid（没传函数）"}
  // @api compaction.run | CicaTavern.compaction.run() → Promise<{ turns, chars, by }> | 插件 | 现在就把打开的对话压缩一次：自己登记过 provide 就由自己写，没有就由应用写（花玩家的钱，还要声明 model，第一次用时问玩家）。turns 是压缩到第几轮，chars 是存档字数，by 是写它的插件的名字，应用写的是 null
  // @api-meta compaction.run {"since": "SINCE_4_0_1", "needs": ["compact"], "errors": "看 error.code：busy、no-chat、too-few（没有够压缩的剧情）、undeclared、not-allowed、stopped（玩家停了）、changed（写的时候剧情变了）、chat-changed、too-short、too-long、failed"}
  // @api memory.onChange | CicaTavern.memory.onChange(fn) → stop() | 插件 | 记忆簿有变化时调用 fn（同上，kind 是 memory 或 reload）：压缩顺带写了记忆、边玩边整理、玩家改了记忆簿。要内容调 memory.list()；不补发。仅页面的可选标志 CicaTavern.memory.notifiesSwitch === true 表示开关变化也会通知，无需轮询；旧版可无此标志
  // @api-meta memory.onChange {"since": "3.2.0", "needs": ["system"], "errors": "不会失败；没声明 system 时收不到"}
  // @api vn.onChange | CicaTavern.vn.onChange(fn) → stop() | 插件 | 视觉小说换了地点、人或读到下一句时调用 fn（kind 是 vn 或 reload）；要内容调 vn.state()
  // @api-meta vn.onChange {"since": "3.2.0", "needs": ["system"], "errors": "不会失败；没声明 system 时收不到"}
  // @api voice.speak | CicaTavern.voice.speak(text, { voice? }?) → Promise<boolean> | 插件 | 用玩家设好的朗读读一段话：voice 写卡的名册里一个人的名字就用他的音色，不写用对白音色。应用自己正在读时排在后面，不打断。读完是 true，被停下或没读成是 false。每个插件每分钟最多 10 次，一次最多 500 字；玩家的音色是云端服务时，第一次用会问玩家（按设备记），浏览器音色和本地语音桥接不问
  // @api-meta voice.speak {"since": "3.2.0", "needs": ["audio"], "errors": "没声明 audio、超过 500 字、一分钟超过 10 次、玩家没允许云端朗读、这个人设成了不读：Promise 以 Error 拒绝"}
  // @api voice.stop | CicaTavern.voice.stop() → Promise | 插件 | 停下这个插件的朗读（还在排队的一起取消），应用自己的朗读不动
  // @api-meta voice.stop {"since": "3.2.0", "needs": ["audio"], "errors": "没声明 audio：Promise 以 Error 拒绝"}
  // @api voice.onSpeak | CicaTavern.voice.onSpeak(fn) → stop() | 插件 | 应用自己的朗读开始、结束时调用 fn({ kind })，kind 是 speakStart 或 speakEnd（插件自己的不算）
  // @api-meta voice.onSpeak {"since": "3.2.0", "needs": ["system"], "errors": "不会失败；没声明 system 时收不到"}
  // @api settingsPage.setDirty | CicaTavern.settingsPage.setDirty(dirty) → Promise<boolean> | 插件 | 只在自己的设置页里有效。编辑草稿时传 true，保存或放弃时传 false。用户点击关闭或按 Esc 时若有未保存内容会先询问。不会为插件保存草稿，也不拦退出应用。
  // @api-meta settingsPage.setDirty {"since": "3.2.2", "needs": ["settings"], "errors": "不是当前设置页返回 false"}
  // @api settingsPage.open | CicaTavern.settingsPage.open() → Promise | 插件 | 打开插件在 设置 → 更多 → 插件 里的设置页（要声明 settings）
  // @api-meta settingsPage.open {"since": "3.0.0", "needs": ["settings"], "errors": "没声明 settings：Promise 以 Error 拒绝"}
  // @api scriptWindow.open | CicaTavern.scriptWindow.open({ size }?) → Promise<{ ok, mode, reason? }> | 都可以 | 打开自己的脚本窗。size 是 'big'（默认）、'docked'（右下角小窗）、'split'（4.1.0 起，和正文并排：宽的在左边，窄的在上面，正文照样能读能打字；视觉小说里先用小窗，退出后回到并排）或 'full'（盖住整个应用，没画到的地方透明，只适合自己画满整个窗口的界面，比如游戏画面）。玩家收起过这个窗口时，要玩家刚点过（按脚本的按钮、点脚本画的东西、点这个插件的任一框架）才打开，并且从此不再算收起；没点过就不弹，只让屏幕边上的标签亮一下，返回 { ok: false, reason: 'dismissed' }，可以提示玩家「点一下打开」。没收起过的照开。脚本还什么都没画时，5 秒内画出来就按 size 打开（返回时 mode 还是 'away'），所以先画一句「正在加载」再调。插件的脚本、面板、设置页里都能调，插件有几段页面脚本时，面板和设置页打开的是第一段的窗口。卡、预设和全局脚本 4.1.0 起能用，要在脚本的窗口里调；消息里的界面没有自己的脚本窗，返回 'no-script'，要打开就发脚本的按钮事件：eventEmit(getButtonEvent('按钮名'))
  // @api-meta scriptWindow.open {"since": "4.0.0", "click": "玩家收起过才要", "errors": "不抛错：玩家收起过又没点过 reason 是 'dismissed'；没有打开的对话 'no-chat'；没有在页面上跑的脚本，或者 4.0.x 上由卡、预设、全局脚本调用 'no-script'"}
  // @api scriptWindow.close | CicaTavern.scriptWindow.close() → Promise<{ ok, mode }> | 都可以 | 自己收起脚本窗：不算玩家收起，输入框上方的按钮和 scriptWindow.open 照常能打开。收起后脚本的界面不变时窗口不会自己回来；清空再画才会。卡、预设和全局脚本 4.1.0 起能用
  // @api-meta scriptWindow.close {"since": "4.0.0", "errors": "不会失败"}
  // @api scriptWindow.mode | CicaTavern.scriptWindow.mode() → 'away'、'docked'、'big'、'split' 或 'full' | 都可以 | 脚本窗现在怎么显示：away 收着，docked 右下角小窗，big 大窗口，split 和正文并排（4.1.0 起），full 盖住整个应用。插件的面板和设置页刚载入的一瞬间可能还是 'away'，以 onChange 为准。卡、预设和全局脚本 4.1.0 起在自己的脚本窗里有，消息里的界面一直是 'away'
  // @api-meta scriptWindow.mode {"since": "4.0.0"}
  // @api scriptWindow.onChange | CicaTavern.scriptWindow.onChange(fn) → stop() | 都可以 | 脚本窗的显示变了就调用 fn({ mode, by })：by 是 'player'（玩家点收起、按 Esc、缩小、放大、点边上的标签、按输入框上方的按钮）、'plugin'（这个插件自己 open、close）、'script'（卡、预设、全局脚本自己 open、close，4.1.0 起）或 'app'（脚本画了或清空了界面、换了对话、别的窗口顶替了它或盖住了整个应用）。收到 away 时停掉动画和声音，再显示时接着画；只在显示方式变了时通知，大小变了听网页自己的 resize。返回的函数用来停止
  // @api-meta scriptWindow.onChange {"since": "4.0.0"}
  // @api page.open | CicaTavern.page.open() → Promise<{ ok, reason? }> | 插件 | 打开这个插件的整页（文件里的 pages.page，要声明 page），占满应用；已经开着就什么也不做。没有打开的对话也能用。关上后页面不销毁，再开还是原来的样子；换了对话、更新了插件才重新载入
  // @api-meta page.open {"since": "4.0.0", "needs": ["page"], "click": "玩家关掉过、或应用正开着别的对话框时才要", "errors": "玩家关掉过又没点过这个插件：不抛错，reason 是 'dismissed'；正开着别的对话框 'busy'。没声明 page、文件里没有 pages.page：Promise 以 Error 拒绝"}
  // @api page.close | CicaTavern.page.close() → Promise<{ ok }> | 插件 | 关上这个插件的整页，回到打开它之前的地方；不算玩家关的，page.open 照常能打开。打开脚本窗、面板时会自动关上，不用先调它
  // @api-meta page.close {"since": "4.0.0", "needs": ["page"], "errors": "同 page.open"}
  // @api page.onChange | CicaTavern.page.onChange(fn) → stop() | 插件 | 整页打开或关上时调用 fn({ open, by })：by 是 'player'（玩家从菜单打开、点返回、按 Esc 或返回键）、'plugin'（插件自己 open、close）或 'app'（插件被关掉）。整页自己也收得到，关上时可以停掉动画和轮询
  // @api-meta page.onChange {"since": "4.0.0", "errors": "不会失败"}
  // @api navigation.cards | CicaTavern.navigation.cards() → Promise<[{ id, name, group, favorite, pinned }]> | 插件 | 角色卡列表，不含已归档的（正开着的除外）。悬浮页里 3.2.1 起就有，这里和下面几个是给脚本、面板、设置页、整页的，写法和结果相同。装上就能用，不弹窗；玩家可以在插件的「权限…」里单独关掉
  // @api-meta navigation.cards {"since": "4.0.0", "needs": ["navigationRead"], "errors": "看 error.code：NOT_ALLOWED（玩家在权限里关掉了这一项）"}
  // @api navigation.chats | CicaTavern.navigation.chats({ cardId }?) → Promise<[{ id, cardId, title, updatedAt, turns }]> | 插件 | 对话列表，只有标题和轮数，没有正文；可以只要一张卡的
  // @api-meta navigation.chats {"since": "4.0.0", "needs": ["navigationRead"], "errors": "看 error.code：NOT_ALLOWED（玩家在权限里关掉了这一项）"}
  // @api navigation.recent | CicaTavern.navigation.recent({ limit }?) → Promise<[{ id, cardId, title, updatedAt, turns }]> | 插件 | 最近打开过的在前，默认 64 条，最多 512 条
  // @api-meta navigation.recent {"since": "4.0.0", "needs": ["navigationRead"], "errors": "看 error.code：NOT_ALLOWED（玩家在权限里关掉了这一项）"}
  // @api navigation.avatar | CicaTavern.navigation.avatar(cardId) → Promise<string 或 null> | 插件 | 头像缩略图的 data: 地址，没有就是 null
  // @api-meta navigation.avatar {"since": "4.0.0", "needs": ["navigationRead"], "errors": "看 error.code：NOT_ALLOWED（玩家在权限里关掉了这一项）"}
  // @api navigation.current | CicaTavern.navigation.current() → Promise<{ cardId, chatId }> | 插件 | 现在开着哪张卡、哪段对话；没开对话时 chatId 是 null
  // @api-meta navigation.current {"since": "4.0.0", "needs": ["navigationRead"], "errors": "看 error.code：NOT_ALLOWED（玩家在权限里关掉了这一项）"}
  // @api navigation.onChange | CicaTavern.navigation.onChange(fn) → stop() | 插件 | 玩家换了卡或对话时调用 fn({ cardId, chatId })。玩家关掉了读列表就收不到；换对话时会重新载入的框架（脚本、面板、整页）收不到，它们起来时自己读一次 navigation.current()
  // @api-meta navigation.onChange {"since": "4.0.0", "needs": ["navigationRead"], "errors": "不会失败"}
  // @api navigation.openChat | CicaTavern.navigation.openChat(chatId) → Promise<true> | 插件 | 打开一段对话。先回答再切换，切换后这个框架可能就没了
  // @api-meta navigation.openChat {"since": "4.0.0", "needs": ["navigationSwitch"], "click": "玩家刚点过这个插件", "errors": "看 error.code：NOT_ALLOWED（玩家在权限里关掉了这一项）、NEED_GESTURE（没有刚点过）、NOT_FOUND、BUSY（正在切换别的）、STALE"}
  // @api navigation.openCard | CicaTavern.navigation.openCard(cardId) → Promise<true> | 插件 | 打开一张角色卡
  // @api-meta navigation.openCard {"since": "4.0.0", "needs": ["navigationSwitch"], "click": "玩家刚点过这个插件", "errors": "看 error.code：NOT_ALLOWED（玩家在权限里关掉了这一项）、NEED_GESTURE（没有刚点过）、NOT_FOUND、BUSY、STALE"}
  // @api library.updateCard | CicaTavern.library.updateCard(cardId, { favorite, pinned, group }) → Promise<boolean> | 插件 | 收藏、置顶、分组，每次由应用问玩家；玩家不同意是 false
  // @api-meta library.updateCard {"since": "4.0.0", "needs": ["libraryEdit"], "click": "玩家刚点过这个插件", "errors": "看 error.code：NOT_ALLOWED（玩家在权限里关掉了这一项）、NEED_GESTURE（没有刚点过）、NOT_FOUND、INVALID_CARD、INVALID_CHANGE、BUSY"}
  // @api library.renameChat | CicaTavern.library.renameChat(chatId, title) → Promise<boolean> | 插件 | 给对话改名（最多 80 字），每次由应用问玩家；玩家不同意是 false
  // @api-meta library.renameChat {"since": "4.0.0", "needs": ["libraryEdit"], "click": "玩家刚点过这个插件", "errors": "看 error.code：NOT_ALLOWED（玩家在权限里关掉了这一项）、NEED_GESTURE（没有刚点过）、NOT_FOUND、INVALID_TEXT、BUSY"}
  // @api ui.open | CicaTavern.ui.open(name) → Promise<true> | 插件 | 打开应用的一个窗口：settings、presets、worldbooks、gallery、memory、plugins
  // @api-meta ui.open {"since": "4.0.0", "needs": ["appUi"], "click": "玩家刚点过这个插件", "errors": "看 error.code：NOT_ALLOWED（玩家在权限里关掉了这一项）、NEED_GESTURE（没有刚点过）、UNKNOWN_SCREEN、NO_CHAT（memory 要先开着对话）"}
  // @api plugins.list | CicaTavern.plugins.list() → Promise<[{ id, name, item, version, provides }]> | 插件 | 别的、开着的、也会互通的插件。id 是安装时随机给的，每台设备不同；item 是条目编号：从工坊装的是 作者.条目名（应用填的，冒充不了），从文件装的是文件里自己写的 release.id，没写是空；provides 是 [{ type, about }]，照 type 找能回应你的插件
  // @api-meta plugins.list {"since": "4.0.0", "needs": ["plugins"], "errors": "没声明 plugins：Promise 以 Error 拒绝"}
  // @api plugins.emit | CicaTavern.plugins.emit(type, data?) → Promise | 插件 | 告诉别的插件一件事。type 要写在自己插件文件的 provides 里；data 要能转成 JSON，一次最多 100 万字符。只有正在跑的代码收得到，不补发；同一个插件自己的框架收不到，那个用 plugin.post
  // @api-meta plugins.emit {"since": "4.0.0", "needs": ["plugins"], "errors": "Promise 以 Error 拒绝，看 error.code：not-provided（自己没声明这个 type）、invalid（不能转成 JSON）、too-big、too-many（emit 和 request 合计每分钟 600 次）"}
  // @api plugins.on | CicaTavern.plugins.on(type, fn) → stop() | 插件 | 别的插件 emit 这个 type 时调用 fn({ type, data, from })；from 是 { id, name, item }，由应用填
  // @api-meta plugins.on {"since": "4.0.0", "needs": ["plugins"], "errors": "不会失败"}
  // @api plugins.request | CicaTavern.plugins.request(to, type, data?, { timeout }?) → Promise<对方的返回值> | 插件 | 问另一个插件一件事，等它回应。to 是 plugins.list() 里的 id 或 item（从工坊装的也可以只写条目名）；type 要在对方的 provides 里。默认等 10 秒，timeout 写毫秒，最多 600000；对方要问玩家或调模型时写长一点
  // @api-meta plugins.request {"since": "4.0.0", "needs": ["plugins"], "errors": "Promise 以 Error 拒绝，看 error.code：unavailable（没装、没开或关掉了）、not-provided（对方没声明这个 type）、ambiguous（几个插件同一个 item）、no-handler（3 秒内对方没有代码在听）、timeout、failed（对方的代码出错，message 是它的话）、invalid、too-big、too-many"}
  // @api plugins.handle | CicaTavern.plugins.handle(type, fn) → stop() | 插件 | 回应别的插件的 request：fn({ type, data, from }) 的返回值（可以是 Promise）就是回应，抛错就是失败。type 要写在自己的 provides 里。写在脚本里：面板和整页没打开过时没有代码在跑。一个 type 只有最后登记的那个框架回应。做的事用的是你自己插件的权限，也不算玩家点过：要不要替对方做，由你决定
  // @api-meta plugins.handle {"since": "4.0.0", "needs": ["plugins"], "errors": "不抛错；没在 provides 里声明这个 type：弹出提示，不生效"}
  const CicaTavern = {
    // What this app has for the code in a frame (plans/55 第四节), for an author's agent: the page answers it from the
    // lines above and the abilities table (web/app.js frameHandlers.help).
    help: () => call('help', {}),
    // What there is to call here, and which version of it (shared/plugin-api.js; the overlay and the sandboxes too).
    has: name => hasMember(CicaTavern, name),
    apiVersion: interfaceVersion,
    compat: { app: ctx.app || '', target: 'Tavern Helper 4.x, in part', functions: Object.keys(helper).sort() },
    openSlab: () => call('openSlab', {}),
    // 切磋 with one of the card's bestiary (encounter.js sparResult) → a promise of { ok, error? }, never a rejection.
    // The story's by default: a turn sent as the player's, ending on the 切磋. `opts.practice`: 试招, the fight screen at
    // once with nothing kept (a click in this frame first); `opts.tier`: 'normal' | 'elite' (the default) | 'boss'.
    spar: (name, opts) => call('spar', { name: String(name ?? ''), practice: Boolean(opts && opts.practice === true), ...(opts && typeof opts.tier === 'string' ? { tier: opts.tier } : {}) })
      .catch(error => ({ ok: false, error: String((error && error.message) || error) })),
    assetUrl: ask => (assets ? assets.assetUrl(ask) : ''),
    assetIndex: () => (assets ? assets.assetIndex() : { avatar: '', characters: [], scenes: [], cgs: [], images: [], foes: [], skills: [] }),
    // Whether the app loads the card's 卡片界面代码 (@frame-ui) into this frame (render.js): a shell made for SillyTavern
    // too, which there reads that entry itself, leaves it alone here.
    frameUi: Boolean(ctx.frameUi),
    // 游戏规则: the player's sheet as the 游戏菜单 shows it (level, rank, attributes, skills, gear, party, money; see
    // web/shared/game/sheet-view.js), a copy each time, or null where the card's rules are off. Read only: the page
    // changes things through the card's variables, which the rules read. `onSheet(fn)` hears each change; → a stop.
    sheet: () => (ctx.sheet ? clone(ctx.sheet) : null),
    onSheet: listener => {
      if (typeof listener !== 'function') return () => {}
      sheetListeners.add(listener)
      return () => sheetListeners.delete(listener)
    },
    sim: () => (ctx.sim ? clone(ctx.sim) : null),
    simAct: op => call('simAct', { op: op && typeof op === 'object' ? clone(op) : null }),
    onSim: listener => {
      if (typeof listener !== 'function') return () => {}
      simListeners.add(listener)
      return () => simListeners.delete(listener)
    },
    // 群像 (plans/30): play another of the story's heroes from the next turn on, as the 游戏菜单's 切换 does; the rules
    // move the card's variables then (主角 and 群像.成员). → whether it was taken (a name that is none of them is not).
    switchHero: name => call('switchHero', { name: String(name ?? '') }),
    // 插件 (plans/19 第八节 5), for a plugin's frames (its scripts, its panel, its settings page); elsewhere they fail.
    // `plugin.post(data)` reaches the plugin's other frames, which hear it with `plugin.onMessage(fn)` (→ a stop).
    // `panel.open()` / `panel.close()` / `panel.setTitle(text)`: its panel in the right column (declared: panel).
    // `settingsPage.open()`: its page in 设置 → 更多 → 插件 (declared: settings).
    plugin: {
      storage: {
        usage: () => call('pluginStorage', { chat: ctx.chatId, op: 'usage' }),
        read: ({ prefix, after, revision, scope } = {}) => call('pluginStorage', { chat: ctx.chatId, op: 'read', prefix, after, revision, scope }),
        write: (entries, revision, { scope } = {}) => call('pluginStorage', { chat: ctx.chatId, op: 'write', entries, revision, scope }),
        remove: (keys, revision, { scope } = {}) => call('pluginStorage', { chat: ctx.chatId, op: 'delete', keys, revision, scope }),
      },
      post: data => call('pluginPost', { data: clone(data === undefined ? null : data) }),
      onMessage: listener => {
        if (typeof listener !== 'function') return () => {}
        pluginListeners.add(listener)
        return () => pluginListeners.delete(listener)
      },
    },
    panel: {
      open: () => call('pluginPanel', { action: 'open' }),
      close: () => call('pluginPanel', { action: 'close' }),
      setTitle: text => call('pluginPanel', { action: 'title', text: String(text ?? '').slice(0, 30) }),
    },
    settingsPage: {
      open: () => call('pluginSettings', {}),
      setDirty: dirty => call('pluginSettings', { action: 'dirty', dirty: dirty === true }),
    },
    // This script's own window, or the plugin's (web/card-scripts.js scriptWindow): opened as the player's word when the
    // player just clicked in one of its owner's frames; put away by it without that being the player's (plans/75 第 4.1 节).
    scriptWindow: {
      open: options => call('scriptWindow', { action: 'open', size: options && typeof options.size === 'string' ? options.size : 'big' }),
      close: () => call('scriptWindow', { action: 'close' }),
      mode: () => windowMode,
      onChange: listener => listenTo(windowListeners, listener),
    },
    // The plugin's own page over the whole app (web/plugins.js, declared: page).
    page: {
      open: () => call('pluginPage', { action: 'open' }),
      close: () => call('pluginPage', { action: 'close' }),
      onChange: listener => (typeof listener === 'function' ? onEvents('page.change', ({ open, by }) => listener({ open, by })) : () => {}),
    },
    // The other plugins that are on (web/plugin-interop.js, declared: plugins).
    plugins: {
      list: () => call('pluginsList', {}),
      emit: async (type, data) => call('pluginsEmit', { type: String(type ?? ''), data: clone(data) }),
      on: othersOn,
      request: async (to, type, data, options) => call('pluginsAsk', { to: String(to ?? ''), type: String(type ?? ''), data: clone(data), timeout: options && Number(options.timeout) }),
      handle: othersHandle,
    },
    // Across cards and chats, as in a plugin's overlay (web/plugin-library.js; declared: navigationRead, navigationSwitch,
    // libraryEdit), under the same switches of the player's.
    navigation: {
      cards: () => reach('cards'),
      chats: options => reach('chats', options),
      recent: options => reach('recent', options),
      avatar: id => reach('avatar', id),
      current: () => reach('current'),
      onChange: listener => listenTo(placeListeners, listener),
      openChat: id => reach('openChat', id),
      openCard: id => reach('openCard', id),
    },
    library: {
      updateCard: (id, patch) => reach('updateCard', id, patch),
      renameChat: (id, title) => reach('renameChat', id, title),
    },
    // How the app looks now (frame-theme.js), as in a plugin's overlay; and what this frame's code puts on the app's own
    // page (web/frame-ui.js), drawn by the app and gone with this frame (plans/80).
    ui: {
      theme: () => Promise.resolve(clone(theme)),
      onThemeChange: listener => listenTo(themeListeners, listener),
      menu: {
        add: menuAdd,
      },
      message: {
        set: messageSet,
      },
      input: {
        get: () => draft,
        set: (text, options) => call('input', { text: String(text ?? ''), at: options && typeof options.at === 'string' ? options.at : 'replace' }),
      },
      dialog: uiDialog,
      open: name => reach('screen', name),
      toast: text => post('toast', { level: 'info', title: '', text: String(text ?? '') }),
      scrollTo: messageId => call('uiScroll', { messageId: Number(messageId) }),
    },
    // Slash commands (web/slash-commands.js): typed in the input box, or run by a script, this frame runs them.
    commands: {
      register: commandRegister,
      list: () => call('commandsList', {}),
    },
    // What happens in the app, numbered (shared/frame-events.js), for a card's code as for a plugin's.
    events: {
      on: onEvents,
      kinds: [...ctx.eventKinds],
    },
    // 读剧情存档和记忆簿 (plans/56 第二节, declared: system): what the app keeps of the open chat, read through the page.
    // The models the player lets it use, and the open chat whole (plans/84): asked of the page by name.
    sendPipeline: {
      register: registerPreparation,
    },
    model: {
      list: () => appApi('model.list'),
      quota: () => appApi('model.quota'),
      budget: ({ model, maxTokens } = {}) => appApi('model.budget', { model, maxTokens }),
      pick: () => appApi('model.pick'),
      generate: ({ onText, id, signal, ...options } = {}) => {
        const ticket = `m-${ctx.frame}-${++modelCalls}`
        const own = String(id ?? '') || ticket
        const stream = typeof onText === 'function'
        if (stream) modelStreams.set(ticket, onText)
        const stop = () => appApi('model.stop', { id:own, ticket }).catch(() => {})
        const ask = async () => {
          if (signal?.aborted) throw Object.assign(Error('stopped'), { code:'stopped' })
          const prepareKey = prepareKeys.get(signal)
          if (options.queue === true && preparing.size && !prepareKey) throw Object.assign(Error('queue: pass the prepare signal'), { code:'invalid' })
          if (!prepareKey) signal?.addEventListener('abort', stop, { once:true })
          const result = await appApi('model.generate', { ...options, id:own, stream, prepareKey, ticket })
          if (signal?.aborted) throw Object.assign(Error('stopped'), { code:'stopped' })
          return result
        }
        return (switching ? switching.then(ask) : ask()).finally(() => {
          modelStreams.delete(ticket)
          signal?.removeEventListener('abort', stop)
        })
      },
      stop: id => appApi('model.stop', { id: id === undefined ? '' : String(id) }),
    },
    chat: {
      info: () => appApi('chat.info'),
      messages: ({ from, limit } = {}) => appApi('chat.messages', { from, limit }),
      injections: () => appApi('chat.injections'),
      addVersion: (text, { nodeId } = {}) => appApi('chat.addVersion', { text: String(text ?? ''), nodeId }),
      showVersion: nodeId => appApi('chat.showVersion', { nodeId }),
    },
    context: {
      usage: () => call('pluginRead', { chat: ctx.chatId, what: 'usage' }),
      archive: () => call('pluginRead', { chat: ctx.chatId, what: 'archive' }),
      onCompaction: listener => listenTo(noticeListeners.context, listener),
    },
    // Writing the story archive in the app's place (web/plugin-compaction.js; declared: compact).
    compaction: {
      provide: compactProvide,
      run: () => call('compactRun', {}),
    },
    memory: {
      get notifiesSwitch() { return true },
      list: (options = {}) => call('pluginRead', { chat: ctx.chatId, what: 'memory', kind: options && typeof options.kind === 'string' ? options.kind : null, since: options && Number.isInteger(options.since) ? options.since : null }),
      lineage: () => call('pluginRead', { chat: ctx.chatId, what: 'lineage' }),
      turns: ({ from, to, anchor } = {}) => call('pluginRead', { chat: ctx.chatId, what: 'turns', from, to, anchor }),
      recalled: () => call('pluginRead', { chat: ctx.chatId, what: 'recalled' }),
      onChange: listener => listenTo(noticeListeners.memory, listener),
      add: entry => appApi('memory.add', { entry }),
      update: (id, entry) => appApi('memory.update', { id: String(id ?? ''), entry }),
      remove: id => appApi('memory.remove', { id: String(id ?? '') }),
    },
    // What this frame's own code changed of the player's things (server/changes.mjs).
    changes: {
      list: () => appApi('changes.list'),
      undo: (id, { conflicts } = {}) => appApi('changes.undo', { id: String(id ?? ''), conflicts }),
    },
    // The player's presets, personas, cards and lorebooks, by id (server/library-writes.mjs): every write is recorded there.
    presets: {
      list: () => library('presets.list'),
      get: id => library('presets.get', id),
      create: (name, preset) => library('presets.create', name, preset),
      update: (id, preset) => library('presets.update', id, preset),
      rename: (id, name) => library('presets.rename', id, name),
      remove: id => library('presets.remove', id),
      use: id => library('presets.use', id),
    },
    personas: {
      list: () => library('personas.list'),
      get: id => library('personas.get', id),
      create: persona => library('personas.create', persona),
      update: (id, patch) => library('personas.update', id, patch),
      remove: id => library('personas.remove', id),
      use: id => library('personas.use', id),
      setDefault: id => library('personas.setDefault', id),
    },
    characters: {
      list: () => library('characters.list'),
      get: id => library('characters.get', id),
      create: character => library('characters.create', character),
      update: (id, patch) => library('characters.update', id, patch),
      remove: id => library('characters.remove', id),
    },
    books: {
      list: () => library('books.list'),
      get: id => library('books.get', id),
      create: (name, entries) => library('books.create', name, entries),
      replace: (id, entries) => library('books.replace', id, entries),
      remove: id => library('books.remove', id),
      setGlobal: ids => library('books.setGlobal', ids),
      setCard: (cardId, ids) => library('books.setCard', cardId, ids),
    },
    vn: {
      state: () => call('vnState', { chat: ctx.chatId }),
      onChange: listener => listenTo(noticeListeners.vn, listener),
    },
    // 朗读 (plans/56 第五节): in a voice the player set, after the app's own reading (declared: audio; hearing the
    // app's own reading start and end: system).
    voice: {
      speak: (text, options) => call('voiceSpeak', { text: String(text ?? ''), voice: options && typeof options.voice === 'string' ? options.voice : '' }),
      stop: () => call('voiceStop', {}),
      onSpeak: listener => listenTo(noticeListeners.voice, listener),
    },
  }
  Object.assign(window, helper, { TavernHelper, SillyTavern, Mvu, EjsTemplate, toastr, tavern_events, iframe_events, CicaTavern })
  // A plugin's panel and settings page: how the plugin's window shows as they start (a script's window starts away, and
  // the page tells it each change).
  if (ctx.plugin && !ctx.scriptFrame) call('scriptWindow', { action: 'mode' }).then(answer => windowModeIs(answer && answer.mode, 'app'), () => {})

  // ── SillyTavern's chat as a card reads it off the page: #chat, a .mes a floor (mesid, is_user, ch_name), its text in
  // .mes_text. A phone or a status bar that finds the latest reply's status block there, not by getChatMessages, read
  // nothing here. The floors this frame has (the latest CHAT_FLOORS, as SillyTavern keeps about that many on its page),
  // their text as written, its tags elements a script can find; never shown, and nothing in it runs or loads.
  const CHAT_FLOORS = 100
  // In a script's window, fewer: what a script draws under each floor (a card a floor) is made for each, unseen.
  const STUB_FLOORS = 30
  const UNSAFE = 'script, iframe, frame, frameset, object, embed, link, meta, base, style, template, noscript'
  const OWN = 'data-agent-tavern-own'
  const floorsOnPage = (upTo = Infinity) => (ctx.messages || []).filter(m => m.message_id <= upTo).slice(-CHAT_FLOORS)
  /** A floor's text as nodes of this document. */
  const floorNodes = text => {
    let body = null
    try {
      body = new DOMParser().parseFromString(`<body>${String(text ?? '')}`, 'text/html').body
    } catch {
      return [document.createTextNode(String(text ?? ''))]
    }
    for (const node of body.querySelectorAll(UNSAFE)) node.remove()
    for (const node of body.querySelectorAll('*')) {
      for (const { name, value } of [...node.attributes]) {
        if (/^on/i.test(name) || /^(src|srcset|poster|background|data|formaction|action|xlink:href)$/i.test(name) || (/^href$/i.test(name) && /^\s*javascript:/i.test(value))) node.removeAttribute(name)
      }
    }
    return [...body.childNodes].map(node => document.importNode(node, true))
  }
  /** One floor's .mes, as SillyTavern's (its .mes_text empty when `text` is false). */
  const floorElement = (m, last, text = true) => {
    const made = tag => {
      const node = document.createElement(tag)
      node.setAttribute(OWN, '')
      return node
    }
    const mes = made('div')
    mes.className = last ? 'mes last_mes' : 'mes'
    mes.setAttribute('mesid', String(m.message_id))
    mes.setAttribute('is_user', String(m.role === 'user'))
    mes.setAttribute('is_system', 'false')
    mes.setAttribute('ch_name', String(m.name ?? ''))
    const block = made('div')
    block.className = 'mes_block'
    const name = made('div')
    name.className = 'ch_name'
    const nameText = made('span')
    nameText.className = 'name_text'
    nameText.textContent = String(m.name ?? '')
    name.append(nameText)
    const body = made('div')
    body.className = 'mes_text'
    if (text) body.append(...floorNodes(m.message))
    block.append(name, body)
    mes.append(block)
    return mes
  }
  // What a message's frame finds asking "SillyTavern's page" (parent.document, parent.$) for the chat: one made when
  // first asked, made again after the chat moved on. In a detached root, so '#chat' finds the chat itself.
  let pageChat = null
  const chatOnPage = () => {
    if (pageChat) return pageChat
    const root = document.createElement('div')
    const list = document.createElement('div')
    list.id = 'chat'
    const floors = floorsOnPage()
    list.append(...floors.map((m, i) => floorElement(m, i === floors.length - 1)))
    root.append(list)
    return (pageChat = root)
  }
  window.addEventListener('message', event => {
    if (event.source === host && event.data?.agentTavernChat) pageChat = null
  })
  const ASKS_FOR_CHAT = /#chat(?![\w-])|\.(?:mes|mes_text|last_mes|mes_block|name_text|ch_name)(?![\w-])|\[mesid/

  // A card script with buttons of its own, in a frame of its own (web/card-scripts.js): a press is its button's event,
  // and the page shows the frame as a window while the script has something on it (what it puts on "the page").
  if (ctx.scriptFrame) {
    // What is drawn when a button is pressed, kept to tell the page when more is drawn after it (set below, `check`).
    let pressed = () => {}
    window.addEventListener('message', event => {
      // A press of a script's button: to that script's listeners (a button of the same name of another is its own), and no
      // further: in Tavern Helper its event is that script's alone (getButtonEvent is the script's id and the name).
      if (event.source !== host || !event.data || typeof event.data.agentTavernButton !== 'string') return
      pressed()
      emitHere(event.data.agentTavernButton, Array.isArray(event.data.args) ? event.data.args : [], typeof event.data.script === 'string' ? event.data.script : null).catch(error => console.error(error))
    })
    // SillyTavern's chat as a script looks for it (#chat, its .mes, the latest one's .mes_text), for one that puts itself
    // under the latest reply (a status bar's 内嵌模式): one empty message, the latest floor's, in this frame, so that
    // what it puts there shows in the script's window. Only for a script that looks for them (web/card-scripts.js).
    const stub = ctx.stubChat ? document.createElement('div') : null
    // The card's own markup its scripts look for, copied here under its floor (plans/63, frameMirror): set below once the
    // stand-in chat is made.
    let mirror = null
    const stubText = document.createElement('div')
    if (stub) {
      stub.id = 'chat'
      stub.dataset.agentTavernStub = ''
      // What is put here scrolls in it, a status bar taller than the docked window too (letStubScroll: by touch on an iPhone).
      // What is put in it takes the clicks, not the chat itself: a script's own page beside it is not under it (发版前审查 11).
      stub.style.cssText = 'position: fixed; inset: 0; overflow: auto; overscroll-behavior: contain; pointer-events: none'
      const message = document.createElement('div')
      message.className = 'mes last_mes'
      message.setAttribute('is_user', 'false')
      // The latest floor that is not the player's: in SillyTavern their message has a .mes of its own below the reply, so a
      // script that puts itself under the latest reply still finds it while the player's message waits for one.
      const shownFloor = () => {
        for (let id = ctx.lastId ?? 0; id > 0; id--) if ((ctx.messages || []).find(m => m.message_id === id)?.role !== 'user') return id
        return 0
      }
      stubText.className = 'mes_text'
      for (const node of [stub, message, stubText]) node.setAttribute(OWN, '')
      message.append(stubText)
      stub.append(message)
      // The floors up to it, hidden before it, and its own text hidden in its .mes_text (what the script puts there
      // shows): a script reading the chat off the page reads them, as in SillyTavern.
      const fillStub = () => {
        const id = shownFloor()
        message.setAttribute('mesid', String(id))
        for (const node of [...stub.querySelectorAll(`:scope > [${OWN}]:not(.last_mes), :scope > .last_mes > .mes_text > [data-agent-tavern-text]`)]) node.remove()
        const floors = floorsOnPage(id).slice(-STUB_FLOORS)
        const own = floors.find(m => m.message_id === id)
        message.setAttribute('is_user', String(own?.role === 'user'))
        message.setAttribute('ch_name', String(own?.name ?? ''))
        for (const m of floors) {
          if (m.message_id === id) continue
          const floor = floorElement(m, false)
          floor.hidden = true
          stub.insertBefore(floor, message)
        }
        const text = document.createElement('div')
        text.setAttribute('data-agent-tavern-text', '')
        text.hidden = true
        text.append(...floorNodes(own?.message ?? ''))
        stubText.prepend(text)
        mirror?.place()
      }
      fillStub()
      // Before the script runs (a module runs once the page is read, after 'interactive').
      const clicks = document.createElement('style')
      clicks.setAttribute(OWN, '')
      clicks.textContent = '[data-agent-tavern-stub] > * { pointer-events: auto }'
      const place = () => {
        if (document.body && !stub.isConnected) document.body.prepend(stub)
        if (!clicks.isConnected) (document.head || document.documentElement).append(clicks)
      }
      place()
      document.addEventListener('readystatechange', place)
      // The chat moved on: the latest floor is another.
      window.addEventListener('message', event => {
        if (event.source === host && event.data?.agentTavernChat) fillStub()
      })
      // The .mes_text of floor `id` in the stand-in chat, for a copy of its card face (plans/63): the latest floor's own, or
      // a hidden floor (one of those above, or made for it in its place by number).
      const floorText = id => {
        // None past the chat's end: a floor gone (taken back, deleted) is not made again (发版前审查 1).
        if (!Number.isInteger(id) || id < 0 || id > (ctx.lastId ?? 0)) return null
        if (message.getAttribute('mesid') === String(id)) return stubText
        let floor = stub.querySelector(`:scope > .mes[mesid="${id}"]`)
        if (!floor) {
          const m = (ctx.messages || []).find(item => item.message_id === id) || { message_id: id, role: 'assistant', name: '', message: '' }
          floor = floorElement(m, false)
          floor.hidden = true
          const after = [...stub.querySelectorAll(':scope > .mes')].find(item => Number(item.getAttribute('mesid')) > id)
          stub.insertBefore(floor, after || message)
        }
        return floor.querySelector('.mes_text')
      }
      if (makeMirror && ctx.mirrorAnchors) mirror = makeMirror({ ctx, post, call, host, side: 'script', floorText })
    }
    // SillyTavern's page has a bar over its chat and the input box under it, and a layer laid over the chat (a stage the
    // story is played on) leaves both free: a script measures them (#top-bar, #form_sheld), or leaves room for their usual
    // height. Two boxes stand where they are in this window: along its top and bottom, or, with the window full for such a
    // layer, where the app's input box shows through it (`agentTavernInputBox`, web/card-scripts.js). Nothing shows of them;
    // what a script puts in one does, and takes the clicks. Only for a script that looks for them.
    const BAR_TOP = 42
    const BAR_BOTTOM = 68
    let inputBox = null
    /** Where the room between them is: { top, bottom } in this window. */
    const between = height => ({ top: BAR_TOP, bottom: inputBox ? inputBox.top : height - BAR_BOTTOM })
    const bars = (ctx.stubBars ? [['top-bar', 'top-settings-holder'], ['form_sheld', 'send_form']] : []).map(([id, inner]) => {
      const bar = document.createElement('div')
      bar.id = id
      const inside = document.createElement('div')
      inside.id = inner
      for (const node of [bar, inside]) node.setAttribute(OWN, '')
      bar.append(inside)
      return bar
    })
    const placeBars = () => {
      if (!bars.length || !document.body) return
      const [top, form] = bars
      // Over a script's own word: one lays SillyTavern's input box anew with its styles, and measures it then.
      const set = (node, style) => {
        for (const [name, value] of Object.entries({ display: 'block', 'box-sizing': 'border-box', margin: '0', padding: '0', border: '0', background: 'none', transform: 'none', 'min-height': '0', 'max-height': 'none', 'min-width': '0', 'max-width': 'none', 'pointer-events': 'none', ...style })) node.style.setProperty(name, value, 'important')
      }
      set(top, { position: 'fixed', 'z-index': '1', left: '0', right: '0', top: '0', bottom: 'auto', width: 'auto', height: `${BAR_TOP}px` })
      set(form, { position: 'fixed', 'z-index': '1', ...(inputBox ? { left: `${inputBox.left}px`, top: `${inputBox.top}px`, right: 'auto', bottom: 'auto', width: `${inputBox.width}px`, height: `${inputBox.height}px` } : { left: '0', right: '0', top: 'auto', bottom: '0', width: 'auto', height: `${BAR_BOTTOM}px` }) })
      for (const bar of bars) set(bar.firstElementChild, { position: 'static', width: 'auto', height: '100%' })
      for (const bar of bars) if (!bar.isConnected) document.body.append(bar)
    }
    if (bars.length) {
      const clicks = document.createElement('style')
      clicks.setAttribute(OWN, '')
      clicks.textContent = `[${OWN}] > :not([${OWN}]) { pointer-events: auto }`
      document.head.append(clicks)
      placeBars()
      document.addEventListener('readystatechange', placeBars)
    }
    /** Something a script put in the stand-in chat (only the empty message there counts for nothing). */
    const stubUsed = () => {
      const ours = node => Boolean(mirror?.mine(node)) || node.hasAttribute(OWN) || Boolean(node.closest('[data-agent-tavern-text]')) || Boolean(node.closest('[hidden][' + OWN + ']'))
      if ([...stub.querySelectorAll('*')].some(node => !ours(node))) return true
      const walk = document.createTreeWalker(stub, NodeFilter.SHOW_TEXT)
      for (let node = walk.nextNode(); node; node = walk.nextNode()) if (node.textContent.trim() && !ours(node.parentElement)) return true
      return false
    }
    // What the script draws, looked for as drawn (the frame keeps its size and layout while the page keeps it put away):
    // `visible`, something there at all; `full`, something that covers the whole window and takes the clicks, as a
    // galgame overlay or a modal popup covers all of SillyTavern's page. The page shows the window full over the app
    // then (web/card-scripts.js), and small again when that is gone.
    const SKIPPED = /^(SCRIPT|STYLE|LINK|TEMPLATE|META|NOSCRIPT|HEAD)$/
    const MEDIA = /^(IMG|CANVAS|VIDEO|SVG|IFRAME|INPUT|BUTTON|TEXTAREA|SELECT|PROGRESS|METER|OBJECT|EMBED|PICTURE)$/i
    // The shadow roots the script makes, open or closed: what is in them is drawn too, and what changes in them is heard
    // (an observer of the document hears nothing inside one).
    const roots = new WeakMap()
    const watchOpts = { subtree: true, childList: true, attributes: true, attributeFilter: ['open', 'style', 'class', 'hidden'] }
    const watchRoot = root => {
      new MutationObserver(later).observe(root, watchOpts)
      for (const type of ['transitionend', 'animationend']) root.addEventListener(type, later, true)
    }
    try {
      const attach = Element.prototype.attachShadow
      Element.prototype.attachShadow = function (...args) {
        const root = attach.apply(this, args)
        roots.set(this, root)
        watchRoot(root)
        return root
      }
    } catch {}
    const rootOf = item => item.shadowRoot || roots.get(item) || null
    const placed = () => [...(document.body?.children ?? []), ...[...document.documentElement.children].filter(item => item !== document.head && item !== document.body)]
      .flatMap(item => (bars.includes(item) ? [...item.querySelectorAll('*')].filter(node => !node.hasAttribute(OWN) && node.parentElement.hasAttribute(OWN)) : [item]))
      .filter(item => item !== stub && !SKIPPED.test(item.tagName))
    // A box of display: contents has none of its own, and is never "visible" itself: what is in it is looked at (a
    // card's phone and its button in one, one card's #fc-phone-root on <html>, were taken for nothing drawn).
    const drawn = item => (item.checkVisibility ? item.checkVisibility({ opacityProperty: true, visibilityProperty: true }) : item.getClientRects().length > 0) || getComputedStyle(item).display === 'contents'
    const children = item => [...item.children, ...(rootOf(item)?.children ?? [])]
    /** A box of `item` or under it that shows something: text, a picture, a control, a background. */
    function drawsSomething(item, budget) {
      const stack = [item]
      while (stack.length && budget.n-- > 0) {
        const node = stack.pop()
        if (SKIPPED.test(node.tagName) || !drawn(node)) continue
        const box = node.getBoundingClientRect()
        if (box.width > 0 && box.height > 0) {
          if (MEDIA.test(node.tagName)) return true
          if ([...node.childNodes].some(child => child.nodeType === 3 && child.data.trim())) return true
          const style = getComputedStyle(node)
          if (style.backgroundImage !== 'none' || !/^(transparent|rgba\([^)]*,\s*0\))$/.test(style.backgroundColor)) return true
          if (parseFloat(style.borderTopWidth) > 0 && style.borderTopStyle !== 'none') return true
        }
        stack.push(...children(node))
      }
      return false
    }
    const shown = () => {
      if (stub && stubUsed()) return true
      const budget = { n: 3000 }
      return placed().some(item => drawsSomething(item, budget))
    }
    /** Something drawn at the top level in the page's own flow: positioned boxes are over the stand-in chat, this is under it. */
    const flowsUnderStub = () => {
      const stack = placed()
      let budget = 3000
      while (stack.length && budget-- > 0) {
        const node = stack.pop()
        if (SKIPPED.test(node.tagName) || !drawn(node) || getComputedStyle(node).position !== 'static') continue
        const box = node.getBoundingClientRect()
        const own = MEDIA.test(node.tagName) || [...node.childNodes].some(child => child.nodeType === 3 && child.data.trim()) || getComputedStyle(node).backgroundImage !== 'none' || !/^(transparent|rgba\([^)]*,\s*0\))$/.test(getComputedStyle(node).backgroundColor)
        if (own && box.width > 0 && box.height > 0) return true
        stack.push(...children(node))
      }
      return false
    }
    // Safari on iPhone does not scroll by touch a box with pointer-events: none, whatever is in it takes: the stand-in
    // chat takes them while what is in it is taller than the window, unless a script's own page lies under it.
    const letStubScroll = () => {
      if (!stub) return
      const takes = stub.scrollHeight > stub.clientHeight + 1 && !flowsUnderStub() ? 'auto' : 'none'
      if (stub.style.pointerEvents !== takes) stub.style.pointerEvents = takes
    }
    const isModal = item => {
      try {
        return item.matches(':modal')
      } catch {
        return false
      }
    }
    /**
     * Whether `item` covers the window edge to edge (its scroll bars aside): all but 8px or 2% of its width and of its
     * height. Not a panel that leaves a margin around itself (a phone 7px inside a small window is a panel in it, not a
     * layer over the page; taken for one, the window went full and came back as soon as it was measured there).
     */
    const covers = item => {
      const box = item.getBoundingClientRect()
      // Cut to a shape, it is only where that is (a phone's frame over the whole page, cut to its button).
      if (getComputedStyle(item).clipPath !== 'none' && !fillsItsBox(item, box)) return ''
      const width = document.documentElement.clientWidth || innerWidth
      const height = document.documentElement.clientHeight || innerHeight
      const w = Math.min(box.right, width) - Math.max(box.left, 0)
      const [top, bottom] = [Math.max(box.top, 0), Math.min(box.bottom, height)]
      const slack = Math.max(8, height * 0.02)
      if (w < width - Math.max(8, width * 0.02)) return ''
      if (bottom - top >= height - slack) return 'all'
      // Or all the room between SillyTavern's bar and its input box, for a script that looks for them.
      if (!bars.length) return ''
      const room = between(height)
      return top <= room.top + slack && bottom >= room.bottom - slack ? 'stage' : ''
    }
    /** Whether `item`, cut by a clip-path, is still there at its box's corners and middle. */
    function fillsItsBox(item, box) {
      const root = item.getRootNode()
      const at = (from, to, part) => Math.max(from + (to - from) * part, 1)
      return [0.04, 0.5, 0.96].every(x => [0.08, 0.5, 0.92].every(y => root.elementsFromPoint(Math.min(at(box.left, box.right, x), innerWidth - 2), Math.min(at(box.top, box.bottom, y), innerHeight - 2)).includes(item)))
    }
    // A layer laid over the page that the player can click (pointer-events: none is a frame for floating things that
    // lets the page under it be used, as SillyTavern's page stays usable under a galgame's host until it opens).
    const takesClicks = item => getComputedStyle(item).pointerEvents !== 'none'
    const layer = item => {
      const style = getComputedStyle(item)
      return (style.position === 'fixed' || style.position === 'absolute') && style.pointerEvents !== 'none'
    }
    // When the player last clicked or typed in this window, or pressed one of its scripts' buttons (`pressed`).
    const ASKED_MS = 5000
    let touchedAt = -Infinity
    const touched = () => { touchedAt = Date.now() }
    for (const type of ['pointerdown', 'click', 'keydown']) window.addEventListener(type, event => event.isTrusted && touched(), true)
    // Modal panels a script opened by itself, smaller than the window (我即浪潮 opens its status panel each time the chat
    // opens): shown in the small window, not over the whole app, which nobody asked for and which held every tap until it
    // was closed. Not SillyTavern's own popup (`asking`): that one asks the player something. Known by the first look at
    // it; its script's button pressed, it is taken as any other.
    let unasked = new WeakSet()
    const looked = new WeakSet()
    const byItself = item => {
      if (!looked.has(item)) {
        looked.add(item)
        if (!asking.has(item) && Date.now() - touchedAt > ASKED_MS) unasked.add(item)
      }
      return unasked.has(item)
    }
    // Layers that covered the small window but not the big one (a fixed size): not taken for a full one again.
    const misfits = new WeakSet()
    /** The layer that covers the window, the nearest the top of the page first; null when none does. */
    function coverOf(only = '') {
      const queue = placed().map(item => [item, 0])
      for (let n = 0; queue.length && n < 800; n++) {
        const [item, depth] = queue.shift()
        if (SKIPPED.test(item.tagName) || !drawn(item)) continue
        if ((isModal(item) && !byItself(item)) || (!misfits.has(item) && layer(item) && (only ? covers(item) === only : covers(item)))) return item
        if (depth < 6) queue.push(...children(item).map(child => [child, depth + 1]))
      }
      return null
    }
    // Full for one layer stays full while that layer is there, takes clicks and still covers the window (one made a
    // floating ball, or slid off the page, is over nothing any more); it is taken only when seen twice a moment apart,
    // and let go only when gone a moment (a scene that swaps its layer, a layer that sizes itself after the window).
    // How the page shows this window now ('full', 'big', 'docked', 'away'), and since when full: a layer the window
    // went full for is measured in it, and one of a fixed size that only covered the small window goes back (a misfit,
    // not taken again); `fitted`, it has covered the full window.
    let mode = 'away'
    let fullSince = 0
    let fitted = false
    let fullFor = null
    // The layer it is full for leaves the input box free ('stage'), or is over everything.
    let stage = false
    let maybe = null
    let lost = 0
    const settle = ms => setTimeout(() => check(), ms)
    function fullNow() {
      if (fullFor) {
        const there = fullFor.isConnected && drawn(fullFor)
        if (there && isModal(fullFor)) {
          lost = 0
          stage = false
          return true
        }
        if (there && takesClicks(fullFor)) {
          const how = covers(fullFor)
          if (how) {
            // Over a stage, a layer over everything (a menu of its own) takes the input box's place too.
            stage = how === 'stage' && !coverOf('all')
            if (mode === 'full') fitted = true
            lost = 0
            return true
          }
          if (mode === 'full' && !fitted) {
            // The window has just gone full for it: measured once it has its size.
            if (Date.now() - fullSince < 350) {
              settle(120)
              return true
            }
            misfits.add(fullFor)
            fullFor = null
            lost = 0
          }
        }
      }
      if (fullFor) {
        if (!lost) lost = Date.now()
        if (Date.now() - lost < 250) {
          settle(260)
          return true
        }
        fullFor = null
        lost = 0
      }
      const found = coverOf()
      if (!found) {
        maybe = null
        return false
      }
      if (!maybe || maybe.item !== found) {
        maybe = { item: found, at: Date.now() }
        settle(130)
        return false
      }
      if (Date.now() - maybe.at < 100) {
        settle(130)
        return false
      }
      fullFor = found
      stage = !isModal(found) && covers(found) === 'stage'
      fitted = mode === 'full'
      maybe = null
      return true
    }
    // A button's press in a window of several scripts: the page keeps the window as it is (what is on it may be another
    // script's, a floating ball), and is told again when more is drawn after the press, to show it big.
    let press = null
    let told = null
    let again = false
    const check = (idle = false) => {
      const full = fullNow()
      const visible = full || shown()
      letStubScroll()
      let grew = false
      if (press && Date.now() - press.at > 5000) press = null
      if (press && visible && drawnCount() > press.count) {
        grew = true
        press = null
      }
      const now = `${visible}/${full}${full && stage ? '/stage' : ''}`
      if (now !== told || grew) post('scriptView', { visible, full, ...(full && stage ? { stage: true } : {}), ...(again && !grew ? { again: true } : {}) })
      again = false
      // Changes that keep coming (an animation by styles) with nothing new to tell are looked at less and less often.
      // Not the look taken every second with nothing changed: the next change after it is looked at at once.
      if (!idle) {
        gap = now !== told || grew || maybe || lost || press ? 30 : Math.min(gap * 2, 240)
        checkedAt = Date.now()
      }
      told = now
    }
    // Not requestAnimationFrame: a frame put away is not drawn, and would never call it back. A change after a quiet
    // while is looked at at once.
    let queued = false
    let gap = 30
    let checkedAt = 0
    let changed = false
    function later(event) {
      // Called for a change (by an observer, an event), or with nothing for the look taken every second.
      if (event !== undefined) changed = true
      if (queued) return
      queued = true
      if (Date.now() - checkedAt > 500) gap = 30
      setTimeout(() => {
        queued = false
        const idle = !changed
        changed = false
        check(idle)
      }, gap)
    }
    new MutationObserver(later).observe(document.documentElement, watchOpts)
    for (const type of ['transitionend', 'animationend']) document.addEventListener(type, later, true)
    window.addEventListener('load', later)
    window.addEventListener('resize', later)
    // What none of these hear: a style sheet changed, a picture that loaded. Every third time only while the window is
    // put away with nothing on it.
    let ticks = 0
    setInterval(() => {
      if (mode === 'away' && told === 'false/false' && ++ticks % 3) return
      later()
    }, 1000)
    // Shown full, or the full window resized (a phone turned): the layer is measured in it again (fullNow).
    const measureAgain = () => {
      fitted = false
      fullSince = Date.now()
      settle(380)
    }
    window.addEventListener('resize', () => mode === 'full' && measureAgain())
    // Escape is the script's first (a galgame closes its menu, then itself): the page shrinks the window only when the
    // script did nothing with it, seen by the key's default prevented or what is drawn changing soon after.
    function drawnCount() {
      let n = 0
      const stack = placed()
      for (let seen = 0; stack.length && seen < 4000; seen++) {
        const node = stack.pop()
        if (SKIPPED.test(node.tagName) || !drawn(node)) continue
        n++
        stack.push(...children(node))
      }
      return n
    }
    pressed = () => {
      touched()
      unasked = new WeakSet()
      if (several) press = { at: Date.now(), count: drawnCount() }
    }
    let keyTimer = 0
    window.addEventListener('keydown', event => {
      if (event.key !== 'Escape') return
      const before = `${drawnCount()}/${Boolean(fullFor)}`
      clearTimeout(keyTimer)
      keyTimer = setTimeout(() => post('scriptKey', { key: 'Escape', handled: event.defaultPrevented || `${drawnCount()}/${Boolean(fullFor)}` !== before }), 200)
    }, true)
    window.addEventListener('message', event => {
      if (event.source !== host || !event.data) return
      if (event.data.agentTavernInputBox !== undefined) {
        const box = event.data.agentTavernInputBox
        inputBox = box && ['left', 'top', 'width', 'height'].every(name => Number.isFinite(box[name])) ? box : null
        placeBars()
        // As SillyTavern's page changing its size: what measures the bars does so again.
        window.dispatchEvent(new Event('resize'))
      }
      if (typeof event.data.agentTavernMode === 'string') {
        const was = mode
        mode = event.data.agentTavernMode
        if (mode === 'full') measureAgain()
        // Shown again after it was put away: what it has on it said once more, for the page to set right what it had
        // missed (the script's page as it was, unchanged, says nothing new by itself).
        if (was === 'away' && mode !== 'away') {
          told = null
          again = true
          later()
        }
      }
      // The page's own Escape (its key, Android's back): to what has the focus here, as the player's own would go.
      if (event.data.agentTavernKey === 'Escape') {
        const target = document.activeElement && document.activeElement !== document.body ? document.activeElement : document.body || document.documentElement
        target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true, composed: true }))
      }
    })
  }
  // Tavern Helper's avatar classes.
  if (ctx.card?.avatar) {
    const style = document.createElement('style')
    style.textContent = `.char_avatar,.char-avatar{background-image:url(${JSON.stringify(ctx.card.avatar)})}`
    document.head?.append(style)
  }

  // ── A stand-in `parent`: `#send_textarea` / `#send_but` are our input box and send button, the rest is this frame ──
  const element = extra => ({
    focus() {},
    blur() {},
    click() {},
    dispatchEvent: () => true,
    addEventListener() {},
    removeEventListener() {},
    setAttribute() {},
    getAttribute: () => null,
    style: {},
    classList: { add() {}, remove() {}, contains: () => false, toggle() {} },
    ...extra,
  })
  const input = element({ id: 'send_textarea' })
  Object.defineProperty(input, 'value', {
    get: () => draft,
    set: text => {
      draft = String(text ?? '')
      post('input', { text: draft })
    },
  })
  const sendButton = element({ id: 'send_but', click: () => post('send', {}) })
  const hostElement = selector => {
    const text = String(selector)
    if (/#send_textarea\b/.test(text)) return input
    if (/#send_but\b/.test(text)) return sendButton
    return null
  }
  // `parent.$('#send_textarea')`: cards that drive SillyTavern's input with its jQuery get our
  // input box and send button; any other selector is this frame's own jQuery.
  const hostQuery = selector => {
    const found = typeof selector === 'string' ? hostElement(selector) : null
    // The chat as SillyTavern's page has it: a script frame's own stand-in, or one for a message's frame.
    if (!found && typeof selector === 'string' && ASKS_FOR_CHAT.test(selector) && typeof window.jQuery === 'function' && !document.getElementById('chat')) return window.jQuery(chatOnPage()).find(selector)
    if (!found) return typeof window.jQuery === 'function' ? window.jQuery(selector) : { length: 0, val: () => '', trigger() { return this }, prop: () => undefined, focus() { return this } }
    const wrapped = {
      length: 1,
      0: found,
      val(value) {
        if (value === undefined) return found.value ?? ''
        found.value = value
        return wrapped
      },
      trigger(type) {
        if (type === 'click') found.click()
        return wrapped
      },
      click() {
        found.click()
        return wrapped
      },
      prop: name => (name === 'disabled' ? false : found[name]),
      attr: name => found.getAttribute(name),
      focus: () => wrapped,
      blur: () => wrapped,
      on: () => wrapped,
      off: () => wrapped,
      each(fn) {
        fn.call(found, 0, found)
        return wrapped
      },
    }
    return wrapped
  }
  const fakeDocument = new Proxy(document, {
    get(target, key) {
      // The chat (#chat, .mes, .mes_text): this frame's own stand-in when it has one, else the one made for it.
      const pageAsked = selector => typeof selector === 'string' && ASKS_FOR_CHAT.test(selector) && !target.getElementById('chat')
      if (key === 'querySelector') return selector => hostElement(selector) ?? (pageAsked(selector) ? chatOnPage().querySelector(selector) : target.querySelector(selector))
      if (key === 'querySelectorAll') return selector => (pageAsked(selector) ? chatOnPage().querySelectorAll(selector) : target.querySelectorAll(selector))
      if (key === 'getElementsByClassName') return names => (pageAsked(String(names).trim().split(/\s+/).map(name => `.${name}`).join('')) ? chatOnPage().getElementsByClassName(names) : target.getElementsByClassName(names))
      if (key === 'getElementById') return id => hostElement(`#${id}`) ?? (id === 'chat' && !target.getElementById('chat') ? chatOnPage().firstElementChild : target.getElementById(id))
      const value = Reflect.get(target, key)
      return typeof value === 'function' ? value.bind(target) : value
    },
  })
  const fakeParent = new Proxy(window, {
    get(target, key) {
      if (key === 'document') return fakeDocument
      if (key === 'postMessage') return (...args) => host.postMessage(...args)
      // An event dispatched on "SillyTavern's window" (an opening page telling the card's galgame to open): heard here, and
      // by the card's scripts' windows, which share that window in SillyTavern (web/card-scripts.js passes it on).
      if (key === 'dispatchEvent') {
        return event => {
          const result = target.dispatchEvent(event)
          if (event && event.isTrusted === false && typeof event.type === 'string') {
            let detail = null
            try {
              detail = JSON.parse(JSON.stringify(event.detail ?? null))
            } catch {}
            post('parentEvent', { type: event.type, detail })
          }
          return result
        }
      }
      if (key === 'parent' || key === 'top' || key === 'window' || key === 'self') return fakeParent
      if (key === '$' || key === 'jQuery') return hostQuery
      // A message's frame grows with what is in it: SillyTavern's window is the page's. A script's frame is a window of
      // its own (web/card-scripts.js), small while docked: what it draws by "SillyTavern's window" has to fit there. So is
      // a plugin's whole page (web/plugins.js).
      if (key === 'innerHeight') return ctx.scriptFrame || ctx.fullPage ? window.innerHeight : ctx.viewport.height
      if (key === 'innerWidth') return ctx.scriptFrame || ctx.fullPage ? window.innerWidth : ctx.viewport.width
      const value = Reflect.get(target, key)
      // The browser's own functions want the window they are of. A class goes as it is: bound, it lost what is on it
      // (`parent.URL.createObjectURL`), and was not the same class as here.
      return typeof value === 'function' && !Object.prototype.hasOwnProperty.call(value, 'prototype') ? value.bind(target) : value
    },
    // What a card keeps on "SillyTavern's window" (`parent.__its_slot__ = …`, read back as the sign it mounted) is
    // kept on this frame's window, where it reads it from; only the names above stay ours.
    set: (target, key, value) => {
      if (!['document', 'postMessage', 'dispatchEvent', 'parent', 'top', 'window', 'self', '$', 'jQuery', 'innerHeight', 'innerWidth'].includes(key)) Reflect.set(target, key, value)
      return true
    },
  })
  try {
    window.parent = fakeParent
  } catch {}
  // `window.top` cannot be given another value as `parent` is: code that reaches for it comes in with the window it starts
  // from passed through this (shared/host-window.js). The page's HTML has been through it (render.js); below, what comes
  // in later: a script made by code (jQuery's load and html() make theirs so), a page written in, a file made here.
  const realTop = window.top
  Object.defineProperty(window, '__cicaHost', { value: from => (from === window || from === realTop ? fakeParent : from) })
  const PROGRAM = /^\s*(?:module|(?:text|application)\/(?:x-)?(?:java|ecma)script)?\s*(?:;|$)/i
  const passTop = win => {
    if (typeof win.HTMLScriptElement === 'function') {
      const script = win.HTMLScriptElement.prototype
      const codeOf = (element, text) => (PROGRAM.test(element.type || '') ? reachHost(text ?? '') : text)
      for (const [name, from] of [['text', script], ['textContent', win.Node.prototype], ['innerHTML', win.Element.prototype], ['innerText', win.HTMLElement.prototype]]) {
        const own = Object.getOwnPropertyDescriptor(from, name)
        if (!own || !own.set) continue
        Object.defineProperty(script, name, {
          configurable: true,
          enumerable: true,
          get() {
            return own.get.call(this)
          },
          set(value) {
            own.set.call(this, codeOf(this, value))
          },
        })
      }
      for (const name of ['append', 'appendChild']) {
        const add = script[name]
        Object.defineProperty(script, name, {
          configurable: true,
          writable: true,
          value(...nodes) {
            for (const node of nodes) if (node && node.nodeType === 3) node.data = codeOf(this, node.data)
            return add.apply(this, nodes.map(node => (typeof node === 'string' ? codeOf(this, node) : node)))
          },
        })
      }
    }
    if (typeof win.Range === 'function' && win.Range.prototype.createContextualFragment) {
      const make = win.Range.prototype.createContextualFragment
      win.Range.prototype.createContextualFragment = function (html) {
        return make.call(this, reachHostHtml(html))
      }
    }
    if (typeof win.Blob === 'function') {
      win.Blob = new Proxy(win.Blob, {
        construct(made, [parts, options, ...rest], target) {
          const type = String((options && options.type) || '')
          const through = /html/i.test(type) ? reachHostHtml : type && PROGRAM.test(type) ? reachHost : null
          const list = through && Array.isArray(parts) ? parts.map(part => (typeof part === 'string' ? through(part) : part)) : parts
          return Reflect.construct(made, list === undefined ? [] : [list, options, ...rest], target)
        },
      })
    }
  }
  /** The same for what is written into a document. */
  const passWrites = ({ Document, document }) => {
    if (typeof Document !== 'function' || !(document instanceof Document)) return
    for (const name of ['write', 'writeln']) {
      const write = document[name]
      document[name] = function (...parts) {
        return write.call(this, reachHostHtml(parts.join('')))
      }
    }
  }
  passTop(window)
  passWrites(window)
  if (kinOf) kinOf[0]({ outer: window, host: () => fakeParent, reachHtml: reachHostHtml, passTop, passWrites, prelude: kinOf[1], given: ['localStorage', 'sessionStorage', 'indexedDB'], secure: secureStandIns, broke: () => post('worldBroke', {}) })
  // A message's frame of a card whose scripts look for its markup: what of it they look for goes to the card's scripts'
  // window as a copy, and comes back as they change it (plans/63, frameMirror).
  if (makeMirror && ctx.mirrorAnchors && !ctx.scriptFrame && !ctx.owner && !ctx.plugin) makeMirror({ ctx, post, call, host, side: 'message' })
  // vh, pinned to the page's height in a message's frame; a script's frame and a whole page keep their own (they do not grow).
  document.documentElement.style.setProperty('--TH-viewport-height', ctx.scriptFrame || ctx.fullPage ? '100vh' : `${ctx.viewport.height}px`)
  // A page the card brings in later ($('body').load(url)) has its own `height: 100vh`: in a
  // frame that grows with its content, that is the frame itself, so it would grow without end.
  // Pin those to the page's viewport, as the message's own HTML is (replaceViewportHeight).
  const pinVh = css =>
    css.replace(/((?:^|[;{\s"'])(?:min-)?height\s*:\s*)([^;{}"']*?\d(?:\.\d+)?vh\b[^;{}"']*)/gi, (_, prefix, value) =>
      prefix + value.replace(/(\d+(?:\.\d+)?)vh\b/gi, (_m, n) => (parseFloat(n) === 100 ? 'var(--TH-viewport-height)' : `calc(var(--TH-viewport-height) * ${parseFloat(n) / 100})`)))
  const pinTree = node => {
    if (node.nodeType !== 1) return
    for (const el of [node, ...node.querySelectorAll('style, [style]')]) {
      if (el.tagName === 'STYLE') {
        const next = pinVh(el.textContent)
        if (next !== el.textContent) el.textContent = next
      } else if (el.hasAttribute('style')) {
        const style = el.getAttribute('style')
        const next = pinVh(style)
        if (next !== style) el.setAttribute('style', next)
      }
    }
  }
  new MutationObserver(records => {
    for (const record of records) for (const node of record.addedNodes) pinTree(node)
  }).observe(document.documentElement, { childList: true, subtree: true })
}

// 回复里的卡面由卡脚本接管 (plans/63): what a reply's frame and a card's scripts' window say to each other through the page.
const MIRROR_OPS = ['mirrorPut', 'mirrorEvent', 'mirrorPatch', 'mirrorAlive', 'mirrorHello']
// The most pieces of a card face one message carries.
const MIRROR_MOST = 50
// The player's click or key on a card's face in a reply, and how long after it the card's scripts answering it count as
// answering the player (its /send, what it asks to do only after a click).
const MIRROR_PRESSES = /^(?:click|dblclick|keydown|change|submit)$/
const MIRROR_PRESS_MS = 2000
let mirrorPressed = null
// What a frame's code put on the app's own page (web/frame-ui.js: a menu's entry, a button under a message, a dialog's
// button), pressed by the player: a press in that owner's frames, for as long as a browser lets a click count.
const UI_PRESS_MS = 5000
let uiPressed = null
// Whose frames the player pressed something in, and nothing has yet been done with that press that may be done once for
// each (what cannot be taken back in a game, plans/81). Each frame says of its own presses, seen before its code sees them.
const unspent = new Set()
export const notePress = owner => { if (owner) unspent.add(owner) }
/** The press behind what `owner` asks for, spent by it: false when there is none left. */
export const takePress = owner => unspent.delete(owner)
export const pressedFor = owner => {
  uiPressed = { owner, until: Date.now() + UI_PRESS_MS }
  notePress(owner)
}
// The replies' frames that sent pieces, and their card: one taken off the page (the chat drawn anew, a reply edited or
// taken back) is told to the card's scripts' windows at once, its copies to go (it cannot say so itself once taken off).
const mirrorFrames = new Map()
let mirrorSweep = 0
function sweepMirrors() {
  for (const [id, card] of [...mirrorFrames]) {
    const frame = document.querySelector(`iframe[data-frame="${CSS.escape(id)}"]`)
    if (frame?.isConnected && !('away' in frame.dataset)) continue
    mirrorFrames.delete(id)
    passOn(null, { agentTavernMirror: { op: 'drop', frame: id } }, card)
  }
  if (!mirrorFrames.size) {
    clearInterval(mirrorSweep)
    mirrorSweep = 0
  }
}

/**
 * Host side: answers frames that are ours. `handlers.slash(command, context)` runs a
 * slash command (resolves to its output), `handlers.input(text)` fills the
 * input box, `handlers.send(context)` sends it, `handlers.toast(level, text)` shows a
 * toast, `handlers.opening(index)` switches an unplayed chat to another opening;
 * `ids()` returns the current { presetId, cardId } for saving variables. `context`
 * is { frame, window, card, clicked }: who asked, and whether right after a click in it.
 */
let askHere = null
/** What a frame's request gets, for a page of a plugin's that is no such frame: `context` as below, with `alive()`. */
export const askPage = (op, args, context) => askHere(op, args, context)

export function installFrameBridge(handlers) {
  // A save the server did not keep (tried again: it stays in the page's copy meanwhile), and an owner's storage that could
  // not be read (its frames keep nothing this time): the page says so (handlers.storageFailed, storageUnavailable).
  frameSaveFailed = (owner, why) => handlers.storageFailed?.(owner, why)
  frameStorageUnavailable = owner => handlers.storageUnavailable?.(owner)
  // What the frames may ask the page for, each answered with its result (handlers in web/app.js).
  // What a refusal of plugin.storage is, for the plugin's code (error.code); the words beside it are the player's.
  const STORAGE_CODES = ['conflict', 'quota', 'unavailable', 'chat-gone', 'chat-changed', 'damaged', 'invalid', 'failed']
  const ANSWERED = ['chatHistory', 'appApi', 'pluginReach', 'pluginsList', 'pluginsEmit', 'pluginsHandle', 'pluginsAsk', 'pluginsAnswer', 'pluginPage', 'uiMenu', 'uiMessage', 'uiDialog', 'uiScroll', 'commandSet', 'commandsList', 'commandAnswer', 'compactSet', 'compactAnswer', 'compactRun', 'state', 'chatVars', 'mvuParse', 'editMessage', 'createMessages', 'deleteMessages', 'worldbook', 'generate', 'stopGenerate', 'ejs', 'fetch', 'fetchCancel', 'fetchAllow', 'inject', 'regex', 'audio', 'preset', 'openSlab', 'spar', 'switchHero', 'simAct', 'pluginPost', 'pluginStorage', 'pluginPanel', 'pluginSettings', 'scriptWindow', 'help', 'pluginRead', 'vnState', 'voiceSpeak', 'voiceStop', 'reasoningTag', 'macroLike']
  // A plugin's overlay asks by its own channel (web/plugin-overlays.js), held to what its plugin declared as a frame is.
  askHere = async (op, args, context) => {
    if (!ANSWERED.includes(op)) throw new Error('NOT_ALLOWED')
    handlers.gate?.(op, args, context)
    return handlers[op](args, context)
  }
  window.addEventListener('message', async event => {
    const data = event.data
    const id = data?.agentTavernCall
    if (typeof id !== 'string') {
      passOnToScripts(event)
      return
    }
    const frame = document.querySelector(`iframe[data-frame="${CSS.escape(id)}"]`)
    // Ours only while it shows the page it was made with: the key that page was given, and not a frame with its scripts
    // off (it has no stand-in and asks for nothing) or one that went elsewhere (render.js htmlFrame).
    // And only a frame that is someone's (a card's, a script's or plugin's owner): one that is nobody's is never answered
    // (第十一次复核 Z1; render.js htmlFrame makes none with its scripts on).
    if (!frame || event.source !== frame.contentWindow || !frameListens(frame) || !frame.dataset.card || typeof data.agentTavernKey !== 'string' || data.agentTavernKey !== frameKeys.get(frame)) return
    const reply =(ok, value, code) => data.id && event.source.postMessage({ agentTavernReply: id, id: data.id, ok, value: ok ? value : undefined, error: ok ? undefined : String(value), ...(code ? { code } : {}) }, '*')
    const args = data.args ?? {}
    // Who asks: the frame's id and window, the card it was made for (render.js htmlFrame), never one it names
    // itself, and whether the player just clicked in it: the click's activation reaches this page and the frame
    // has the focus (a click on the page's own buttons takes it away). Taken now, before a step such as /setinput
    // moves the focus. What a card may do without a click is asked per card (web/shared/frame-permissions.js).
    // A card's scripts' window answering what the player just clicked on that card's face in a reply (plans/63): the click
    // was the player's, made in the reply's frame (the copy only heard it again).
    const pressedFace = Boolean(frame.dataset.script) && mirrorPressed?.card === frame.dataset.card && Date.now() < mirrorPressed.until
    // A plugin's frames are one thing to the player: a press in any of them counts for the one that asks.
    const at = document.activeElement
    const inIt = at === frame || (/^plugin:/.test(frame.dataset.card) && at?.localName === 'iframe' && at.dataset.card === frame.dataset.card)
    const pressedUi = uiPressed?.owner === frame.dataset.card && Date.now() < uiPressed.until
    const clicked = (navigator.userActivation?.isActive === true && inIt) || pressedFace || pressedUi
    const context = { frame: id, window: event.source, card: frame.dataset.card || null, node: frame.dataset.node || null, clicked }
    if (data.op === 'press') return notePress(context.card)
    // 回复里的卡面由卡脚本接管 (plans/63, frameMirror): a reply's frame of a card sends what of its markup the card's scripts
    // look for, and what the player does there, to that card's own scripts' windows only (never a preset's, the player's
    // own or a plugin's); the card's window sends its changes back to a reply's frame of the same card only.
    if (MIRROR_OPS.includes(data.op)) {
      const card = frame.dataset.card
      if (data.op === 'mirrorPatch') {
        const target = frame.dataset.script ? document.querySelector(`iframe[data-frame="${CSS.escape(String(args.frame ?? ''))}"]`) : null
        if (!target || target.dataset.script || target.dataset.card !== card || !frameListens(target)) return
        target.contentWindow?.postMessage({ agentTavernMirrorPatch: { items: Array.isArray(args.items) ? args.items.slice(0, MIRROR_MOST) : [] } }, '*')
        return
      }
      if (data.op === 'mirrorHello') {
        if (!frame.dataset.script) return
        for (const other of document.querySelectorAll('iframe.card-frame:not([data-script])')) if (other.dataset.card === card && frameListens(other)) other.contentWindow?.postMessage({ agentTavernMirrorAsk: true }, '*')
        return
      }
      if (data.op === 'mirrorAlive') {
        const frames = Array.isArray(args.frames) ? args.frames.slice(0, 1000).map(String) : []
        const live = frame.dataset.script ? frames.filter(other => {
          const target = document.querySelector(`iframe[data-frame="${CSS.escape(other)}"]`)
          return target && !target.dataset.script && target.dataset.card === card && frameListens(target)
        }) : []
        reply(true, live)
        return
      }
      // From a reply's frame of a card (not a script's window, not a preset's, the player's own or a plugin's frame).
      if (frame.dataset.script || !card || /^(?:preset|global|plugin):/.test(card)) return
      const messageId = Number.isInteger(args.messageId) && args.messageId >= 0 ? args.messageId : 0
      const message = data.op === 'mirrorPut'
        ? { op: 'put', frame: id, messageId, gone: Array.isArray(args.gone) ? args.gone.slice(0, 1000).map(String) : [], items: Array.isArray(args.items) ? args.items.slice(0, MIRROR_MOST) : [] }
        : { op: 'event', frame: id, messageId, id: String(args.id ?? ''), seq: Number.isInteger(args.seq) && args.seq > 0 ? args.seq : 0, type: String(args.type ?? ''), path: Array.isArray(args.path) ? args.path.slice(0, 200) : [], form: Array.isArray(args.form) ? args.form.slice(0, 500) : [], init: args.init && typeof args.init === 'object' ? args.init : {} }
      if (data.op === 'mirrorPut' && message.items.length && !mirrorFrames.has(id)) {
        mirrorFrames.set(id, card)
        if (!mirrorSweep) mirrorSweep = setInterval(sweepMirrors, 400)
      }
      if (data.op === 'mirrorEvent' && context.clicked && MIRROR_PRESSES.test(message.type)) mirrorPressed = { card, until: Date.now() + MIRROR_PRESS_MS }
      passOn(frame, { agentTavernMirror: message }, card)
      return
    }
    try {
      // A plugin's frame may do only what its plugin declared (app.js pluginGate): what else it asks fails here.
      handlers.gate?.(data.op, args, context)
      if (data.op === 'toast') handlers.toast(args.level, [args.title, args.text].filter(Boolean).join('：')) // i18n-ignore: a card script's own toast
      else if (data.op === 'input') {
        reply(true, handlers.input(String(args.text ?? ''), context, args.at))
      } else if (data.op === 'send') {
        await handlers.send(context)
        reply(true)
      } else if (data.op === 'slash') reply(true, await handlers.slash(String(args.command ?? ''), context))
      else if (data.op === 'opening') reply(true, await handlers.opening(Number(args.index), typeof args.text === 'string' ? args.text : undefined, context))
      else if (data.op === 'scriptEvent') await handlers.scriptEvent({ type: String(args.type ?? ''), args: Array.isArray(args.args) ? args.args : [] }, context)
      else if (data.op === 'scriptView') handlers.scriptView?.({ visible: args.visible === true, full: args.full === true, stage: args.stage === true, again: args.again === true }, context)
      else if (data.op === 'requestEars') handlers.requestEars?.(args.on === true, frame)
      else if (data.op === 'requestAnswer') handlers.requestAnswer?.({ id: String(args.id ?? ''), request: args.request ?? null, errors: (Array.isArray(args.errors) ? args.errors : []).slice(0, 10).map(String), ignored: (Array.isArray(args.ignored) ? args.ignored : []).slice(0, 20).map(key => String(key).slice(0, 60)) }, frame)
      else if (data.op === 'scriptKey') handlers.scriptKey?.({ key: String(args.key ?? ''), handled: args.handled === true }, context)
      else if (data.op === 'scriptError') handlers.scriptError?.({ script: String(args.script ?? '').slice(0, 200), message: String(args.message ?? '').slice(0, 2000), line: Number.isInteger(args.line) && args.line > 0 ? args.line : 0, stack: String(args.stack ?? '').slice(0, 2000) }, context)
      else if (data.op === 'reload') handlers.reloadScripts?.(context)
      else if (data.op === 'parentEvent') {
        // To the scripts' windows of the same owner (a card's pages and that card's scripts share "SillyTavern's window";
        // a global script's or a preset's window is another owner's, which a card does not reach), and never under the
        // name of one of the browser's own events (message, error, storage, a key).
        const type = String(args.type ?? '')
        if (type && frame.dataset.card && !isBrowserEvent(type)) passOn(frame, { agentTavernParentEvent: { type, detail: args.detail ?? null } }, frame.dataset.card)
      }
      else if (data.op === 'copy') {
        // For a frame the browser gives no clipboard (compat.js secureStandIns): only right after the player clicked in it.
        if (!context.clicked) throw new Error('Write permission denied.')
        await navigator.clipboard.writeText(String(args.text ?? ''))
        reply(true)
      } else if (data.op === 'worldBroke') worldBroke(frame)
      else if (data.op === 'subtle') reply(true, await frameSubtle(frame, args))
      else if (data.op === 'eventStream') args.on === true ? streamHearers.add(frame) : streamHearers.delete(frame)
      else if (data.op === 'audio' && !data.id) handlers.audio?.(args, context)
      else if (ANSWERED.includes(data.op)) reply(true, await handlers[data.op](args, context))
      else if (data.op === 'idb') {
        // Kept under the card the frame was made for, as its localStorage is; a save goes on to its other frames.
        const tell = (other, message) => {
          const target = document.querySelector(`iframe[data-frame="${CSS.escape(other)}"]`)
          if (!frameListens(target) || !target.dataset.card || storageOf(target) !== storageOf(frame)) return false
          target.contentWindow?.postMessage({ agentTavernIdb: message }, '*')
          return true
        }
        // Under whose storage it is, as its localStorage (a plugin's apart from a global script of its name).
        reply(true, await frameData(frame.dataset.card ? storageOf(frame) : '', id, args, tell))
      } else if (data.op === 'storage') {
        // Kept under the card the frame was made for (render.js htmlFrame), never one it names itself; a frame that is
        // nobody's keeps nothing. Answered with its own room left (and `refused` when its frames together went past it);
        // its own other frames are told the room too, no other owner's frame anything.
        const card = frame.dataset.card
        // Whose storage it is (a plugin's under plugin:<id>, apart from a global script of its name).
        const owner = card ? storageOf(frame) : card
        const saved = storageAnswer(owner, args.key, args.value)
        reply(true, saved.answer)
        if (!card) return
        for (const other of document.querySelectorAll('iframe[data-frame]')) {
          if (other === frame || !other.dataset.card || storageOf(other) !== owner || !frameListens(other)) continue
          other.contentWindow?.postMessage({ agentTavernStorageRoom: saved.answer.room }, '*')
          // They read it now, as they would share one storage in SillyTavern (not a save the server refused).
          if (!saved.answer.refused) other.contentWindow?.postMessage({ agentTavernStorage: { key: String(args.key), value: args.value === null ? null : String(args.value) } }, '*')
        }
      } else if (data.op === 'vars') {
        const value = args.value && typeof args.value === 'object' ? args.value : {}
        // Global variables are the app's (templates share them), saved as the keys the frame changed;
        // preset and character ones stay in this browser.
        if (args.type === 'global') await handlers.globalVars(value, args.set || args.unset ? { set: args.set, unset: args.unset } : null, context)
        // A script's own variables are kept under a script its frame was made for, never another.
        else saveVariables(args.type, { ...handlers.ids(), script: scriptsOfFrame(frame).includes(args.script) ? args.script : '' }, value)
      }
    } catch (error) {
      // plugin.storage's refusals say which they are (creator-kit/api/cicatavern.md lists them): the error's own code
      // where it is one of these (app.js pluginStorage, the server's answer), else `failed` (the network, the gate).
      // Those of CicaTavern.plugins too (web/plugin-interop.js).
      // Any other call's too, where the error says one (`undeclared`: the plugin did not list it; `not-allowed`: the
      // player turned it off); without one, those calls had none before and have none.
      const own = typeof error?.code === 'string' ? error.code : undefined
      const code = data.op === 'pluginStorage' ? (STORAGE_CODES.includes(own) ? own : 'failed') : /^plugins|^pluginReach$|^appApi$/.test(data.op) ? own ?? 'failed' : own
      reply(false, error?.message ?? error, code)
    }
  })
}

const SUBTLE = ['digest', 'generateKey', 'importKey', 'exportKey', 'sign', 'verify', 'encrypt', 'decrypt', 'deriveBits', 'deriveKey', 'wrapKey', 'unwrapKey']
// The keys made for a frame: they stay here, the frame has their numbers.
const frameSecretKeys = new WeakMap()
/** crypto.subtle for a frame that has none (compat.js secureStandIns): the browser's own, a key told by its number. */
async function frameSubtle(frame, { name, args }) {
  if (!SUBTLE.includes(name) || !Array.isArray(args)) throw new Error('NOT_ALLOWED')
  if (!frameSecretKeys.has(frame)) frameSecretKeys.set(frame, new Map())
  const keys = frameSecretKeys.get(frame)
  const own = (value, deep = true) => {
    if (!value || typeof value !== 'object') return value
    if (Number.isInteger(value.agentTavernSecretKey)) return keys.get(value.agentTavernSecretKey)
    return deep && Object.getPrototypeOf(value) === Object.prototype ? Object.fromEntries(Object.entries(value).map(([key, one]) => [key, own(one, false)])) : value
  }
  const told = key => {
    const id = keys.size + 1
    keys.set(id, key)
    return { id, type: key.type, extractable: key.extractable, algorithm: key.algorithm, usages: [...key.usages] }
  }
  const value = await crypto.subtle[name](...args.map(one => own(one)))
  if (value instanceof CryptoKey) return { key: told(value) }
  if (value?.privateKey instanceof CryptoKey) return { pair: { publicKey: told(value.publicKey), privateKey: told(value.privateKey) } }
  return { value }
}

/**
 * A message a card's page posts to "SillyTavern's window" (parent.postMessage, fakeParent in shimMain) for the card's
 * scripts: in SillyTavern its message frames and its Tavern Helper scripts share that window, and a script listens there
 * (an opening page that tells the card's galgame overlay to open). Here each script has a frame of its own: a message
 * that is none of the app's own, from a card frame, goes on to the scripts' frames, not back to the one that sent it.
 * A plugin's frame's messages go on too (第九次复核 X6, noted): a card's script that writes what such a message says writes
 * it as the card, not as the plugin. Whether that can be used depends on the card's own script.
 */
function passOnToScripts(event) {
  const data = event.data
  if (data == null || (typeof data !== 'object' && typeof data !== 'string')) return
  if (typeof data === 'object' && Object.keys(data).some(key => key.startsWith('agentTavern'))) return
  let from = null
  for (const frame of document.querySelectorAll('iframe.card-frame')) if (frame.contentWindow === event.source) from = frame
  if (from && frameListens(from)) passOn(from, data)
}

/** `message` to the scripts' windows (web/card-scripts.js), not back to the frame `from` that sent it; `owner`: to that owner's only. */
function passOn(from, message, owner = null) {
  for (const frame of document.querySelectorAll('iframe.card-frame[data-script]')) {
    if (frame === from || (owner !== null && frame.dataset.card !== owner) || !frameListens(frame)) continue
    try {
      frame.contentWindow?.postMessage(message, '*')
    } catch {}
  }
}

// The browser's own events a script's listener reads more from than a passed-on event has (a message's data, a key's
// key), or that the stand-in itself acts on: not passed on under these names. A card's own names (close, change,
// toggle) are its own.
const BROWSER_EVENTS = /^(message|messageerror|error|unhandledrejection|rejectionhandled|storage|load|unload|beforeunload|pagehide|pageshow|domcontentloaded|readystatechange|visibilitychange|resize|hashchange|popstate|online|offline|focus|blur|keydown|keyup|keypress)$/
const isBrowserEvent = type => BROWSER_EVENTS.test(String(type).toLowerCase())

/** The keys of the scripts a scripts' window was made for (web/card-scripts.js), whose variables it may save. */
function scriptsOfFrame(frame) {
  try {
    const keys = JSON.parse(frame.dataset.scripts || '[]')
    return Array.isArray(keys) ? keys.filter(key => typeof key === 'string') : []
  } catch {
    return []
  }
}

// The frames that have loaded (render.js marks them at their first height report): one still loading reads all
// this from what it was made with, and a long chat's hundreds of frames each told at every keystroke slowed typing.
// Never one with its scripts off (nothing in it listens: what it is told would only reach a page it was sent on to) or one
// that went elsewhere.
const loadedFrames = () => document.querySelectorAll('iframe.card-frame[data-loaded]:not([data-scripts-off]):not([data-away]):not([data-leaving])')

// What to do with a frame whose inner page stayed out of its reach (render.js loadsApart).
let worldBroke = () => {}
export const setWorldBroke = run => { worldBroke = run }

/**
 * Each frame's key (render.js htmlFrame puts it in the frame's own page): a request without it is not the frame's page,
 * even from the frame's window (a page it navigated to).
 */
export const frameKeys = new WeakMap()

/** Whether a frame may be told things and asked by: connected, its scripts on, still showing the page it was made with. */
export const frameListens = frame => Boolean(frame?.isConnected) && !('scriptsOff' in frame.dataset) && !('away' in frame.dataset) && !('leaving' in frame.dataset)

// ─── Card scripts' audio (Tavern Helper's playAudio and the rest) ──────────
// Two channels, background music and ambient sound, each a playlist and settings, played on this page. Scripts in
// frames reach it through the bridge; scripts on the server through their notes (app.js). Only web and data addresses.
// `by`: whose doing it is (an owner key), a track put in a list and what is playing: a plugin's stops with it (stopAudioOf).
const AUDIO_TYPES = ['bgm', 'ambient']
const audioLists = audioChannels()
const players = new Map()
// The page's own music (web/page-sound.js) stops for a card's: told when that begins to sound and when it ends.
let musicWatcher = null
/** @param {(on: boolean) => void} watcher */
export function watchCardMusic(watcher) {
  musicWatcher = watcher
}
function tellMusic() {
  const { audio } = players.get('bgm') ?? {}
  if (audio) musicWatcher?.(!audio.paused && !audio.ended && !audio.error && !audio.muted && audio.volume > 0)
}

function audioPlayer(type) {
  const kind = audioLists.kindOf(type)
  if (!players.has(kind)) {
    const audio = typeof Audio === 'undefined' ? null : new Audio()
    const player = { audio, by: '', ...audioLists.channel() }
    audio?.addEventListener('ended', () => {
      const { mode } = player.settings
      if (mode === 'play_one_and_stop' || !player.list.length) return
      if (mode === 'repeat_one') goOn(player, player.index)
      else if (mode === 'shuffle') goOn(player, Math.floor(Math.random() * player.list.length))
      else goOn(player, (player.index + 1) % player.list.length)
    })
    for (const event of ['playing', 'pause', 'ended', 'durationchange']) audio?.addEventListener(event, () => tellAudio(false))
    if (kind === 'bgm') for (const event of ['playing', 'pause', 'ended', 'volumechange', 'error']) audio?.addEventListener(event, tellMusic)
    players.set(kind, player)
  }
  return players.get(kind)
}

/** Both channels as a frame keeps them (shimMain audioRead): the lists (left out unless `whole`), and how what plays was going `at` that time. */
function audioSnapshot(whole = true) {
  return Object.fromEntries(AUDIO_TYPES.map(kind => {
    const { list, index, settings, audio } = players.get(kind) ?? audioLists.channel()
    const now = { playing: Boolean(audio && !audio.paused), time: audio?.currentTime || 0, duration: Number.isFinite(audio?.duration) ? audio.duration : 0, at: Date.now() }
    return [kind, { ...(whole ? { list: list.map(({ url, title }) => ({ url, title })), settings: { ...settings } } : {}), index, now }]
  }))
}
let audioTold = null
let audioWhole = false
/**
 * Every frame that keeps the audio lists hears what they are now, once for all that changed in this turn of the page. The
 * lists themselves only when they may have changed (`whole`): a track may be a whole file (data:audio/…).
 */
function tellAudio(whole = true) {
  if (typeof document === 'undefined') return
  audioWhole = audioWhole || whole
  audioTold = audioTold ?? Promise.resolve().then(() => {
    const agentTavernAudio = audioSnapshot(audioWhole)
    audioTold = null
    audioWhole = false
    for (const frame of loadedFrames()) if ('audio' in frame.dataset) frame.contentWindow?.postMessage({ agentTavernAudio }, '*')
  })
}

/** And every one that keeps the chat's regexes, after they changed (app.js). */
export function tellRegexes() {
  const frames = [...loadedFrames()].filter(frame => 'regexes' in frame.dataset)
  const agentTavernRegexes = frames.length ? regexesNow() : null
  if (agentTavernRegexes) for (const frame of frames) frame.contentWindow?.postMessage({ agentTavernRegexes }, '*')
}

/** What a frame was made with (`held`, frameHolds), once it has loaded: what changed while nothing in it listened. */
export function retellHeld(frame, held) {
  if (!frameListens(frame)) return
  if (held.audio) frame.contentWindow?.postMessage({ agentTavernAudio: audioSnapshot() }, '*')
  const agentTavernRegexes = held.regexes ? regexesNow() : null
  if (agentTavernRegexes && agentTavernRegexes !== held.regexes) frame.contentWindow?.postMessage({ agentTavernRegexes }, '*')
}

function playIndex(player, index) {
  const item = player.list[index]
  if (!item || !player.audio || !player.settings.enabled) return
  player.index = index
  player.audio.src = item.url
  player.audio.volume = Math.max(0, Math.min(1, player.settings.volume / 100))
  player.audio.muted = player.settings.muted
  player.audio.play().catch(() => {})
}

/** The list going on by itself: what plays now is whose track it is, no more the last caller's. */
function goOn(player, index) {
  player.by = player.list[index]?.by ?? player.by
  playIndex(player, index)
}

/**
 * What an owner `gone(by)` says yes to put in the lists goes, and what it started or is its own stops: where its track was
 * playing, the list goes on to the next one left, as at the track's end.
 */
export function stopAudioOf(gone) {
  for (const player of players.values()) {
    const { audio, list, index } = player
    const now = list[index]
    const next = [...list.slice(index + 1), ...list.slice(0, Math.max(0, index))].find(item => !gone(item.by))
    player.list = list.filter(item => !gone(item.by))
    player.index = player.list.indexOf(now)
    if (!audio || !(gone(player.by) || (now && gone(now.by)))) continue
    if (next && player.index < 0 && !audio.paused && player.settings.mode !== 'play_one_and_stop') goOn(player, player.list.indexOf(next))
    else audio.pause()
  }
  tellAudio()
}

/** One of Tavern Helper's audio calls: { action, type, audio?, list?, settings? } → what it returns. `by`: whose call it is. */
export function cardAudio({ action, type, ...given } = {}, by = '') {
  const player = audioPlayer(type)
  const { audio } = player
  const { value, does } = audioLists.run(player, { action, ...given }, by, { playing: Boolean(audio && !audio.paused), progress: audio?.duration ? Math.round((audio.currentTime / audio.duration) * 100) : 0 })
  if (does === 'play') player.by = by
  if (does === 'play') playIndex(player, player.index)
  else if (does === 'pause') audio?.pause()
  else if (does === 'settings' && audio) {
    audio.muted = player.settings.muted
    audio.volume = player.settings.volume / 100
    if (!player.settings.enabled) audio.pause()
  }
  if (!['list', 'getSettings', 'current'].includes(action)) tellAudio()
  return value
}

/**
 * Tell every card frame one of SillyTavern's events as it happens (a reply received, the chat changed): their scripts'
 * listeners run. `type` is a value of web/shared/th-api.js TAVERN_EVENTS.
 */
export function broadcastEvent(type, ...args) {
  for (const frame of loadedFrames()) frame.contentWindow?.postMessage({ agentTavernEvent: { type, args } }, '*')
}

/** broadcastEvent to the frames whose owner (a card's id, plugin:<id>…) `hears(owner)` says should hear it. */
export function broadcastEventWhere(hears, type, ...args) {
  for (const frame of loadedFrames()) if (hears(frame.dataset.card || '')) frame.contentWindow?.postMessage({ agentTavernEvent: { type, args } }, '*')
}

// CicaTavern.events (shared/frame-events.js): each frame's own count of what it was told, so that one it did not hear
// (still loading) shows as a gap; and the task it was made in, as what was told in that one its page already has.
const toldTo = new WeakMap()
const madeIn = new WeakMap()
let thisTask = null
function currentTask() {
  if (!thisTask) {
    thisTask = {}
    setTimeout(() => { thisTask = null }, 0)
  }
  return thisTask
}
/** A frame made (render.js htmlFrame), its page written from the chat as it is now. */
export const frameMade = frame => {
  madeIn.set(frame, currentTask())
  boardsAt.set(frame, boardsTold)
}
// The sheet and the venue as last told, and how many times: a frame that was still loading then is told when it has.
const boardsNow = {}
let boardsTold = 0
const boardsAt = new WeakMap()
function tellBoards(now) {
  Object.assign(boardsNow, now)
  boardsTold++
  overlaysHear?.boards(now)
  for (const frame of loadedFrames()) tellBoardsTo(frame, now)
}
function tellBoardsTo(frame, now) {
  if ('sheet' in now) frame.contentWindow?.postMessage({ agentTavernSheet: { sheet: now.sheet } }, '*')
  if ('sim' in now) frame.contentWindow?.postMessage({ agentTavernSim: { sim: now.sim } }, '*')
}
function tellFrame(frame, event) {
  const loaded = 'loaded' in frame.dataset
  if (!loaded && madeIn.get(frame) === currentTask()) return
  const seq = (toldTo.get(frame) ?? 0) + 1
  toldTo.set(frame, seq)
  if (loaded) frame.contentWindow?.postMessage({ agentTavernTold: { ...event, seq } }, '*')
}
// The turn being written, if any (app.js): told to a frame that loads meanwhile, which did not hear it start.
let writingNow = () => null
export const setWritingNow = get => { writingNow = get }
/** A frame has loaded (render.js): its page listens from here on. */
export function frameLoaded(frame) {
  const turn = frameListens(frame) ? writingNow() : null
  if (turn) tellFrame(frame, { kind: 'generation.start', ...turn })
  if (frameListens(frame) && boardsAt.get(frame) !== boardsTold) tellBoardsTo(frame, boardsNow)
}
/** An event to the frames (`owner`: to that owner's only). */
// The plugins' overlays, which are no frames of these: told the same (web/plugin-overlays.js).
let overlaysHear = null
export const setOverlaysHear = hear => { overlaysHear = hear }
// 扩展 (web/extensions.js), in the page itself.
let extensionsHear = null
export const setExtensionsHear = hear => { extensionsHear = hear }
export function tellFrames(kind, detail, owner = null) {
  overlaysHear?.told(kind, detail, owner)
  extensionsHear?.told(kind, detail, owner)
  for (const frame of document.querySelectorAll('iframe.card-frame')) {
    if (frameListens(frame) && (!owner || frame.dataset.card === owner)) tellFrame(frame, { kind, ...detail })
  }
}

// The frames that listen for the reply as it is written, told at most every STREAM_MS and never after its end.
const STREAM_MS = 200
const streamHearers = new Set()
/** A script's window taken away for good hears no more of a reply, and is not kept here till one is written. */
export const forgetFrameStream = frame => streamHearers.delete(frame)
let streamNext = null
let streamTimer = 0
let streamAt = 0
/** The reply as far as it is written; `null`: no more of it (what was still to be told is in the chat by then). */
export function tellStream(detail) {
  extensionsHear?.stream(detail)
  for (const frame of streamHearers) if (!frame.isConnected) streamHearers.delete(frame)
  streamNext = streamHearers.size ? detail : null
  if (!streamNext) {
    clearTimeout(streamTimer)
    streamTimer = 0
    return
  }
  if (streamTimer) return
  streamTimer = setTimeout(() => {
    streamTimer = 0
    streamAt = Date.now()
    for (const frame of streamHearers) if (frameListens(frame)) tellFrame(frame, { kind: 'generation.stream', ...streamNext })
  }, Math.max(0, streamAt + STREAM_MS - Date.now()))
}

/** Tell every card frame whether a reply is being written in the open chat (SillyTavern's isGenerating, /script.js). */
export function broadcastBusy(on) {
  for (const frame of loadedFrames()) frame.contentWindow?.postMessage({ agentTavernBusy: Boolean(on) }, '*')
}

/** Tell every card frame the player's sheet as it is now (CicaTavern.sheet(), web/shared/game/sheet-view.js); null with the rules off. */
export function broadcastSheet(sheet) {
  tellBoards({ sheet: sheet ?? null })
}

/**
 * A notice (shared/plugin-notices.js) to the frames that should hear it: `hears(owner)` says of each frame's owner (a
 * plugin's frames are owned by plugin:<id>).
 */
export function tellNotice(notice, hears) {
  overlaysHear?.notice(notice, hears)
  for (const frame of loadedFrames()) if (hears(frame.dataset.card || '')) frame.contentWindow?.postMessage({ agentTavernNotice: notice }, '*')
}

/** Tell every frame the 2D simulation board's current view (CicaTavern.sim()); null with simulation off. */
export function broadcastSim(sim) {
  tellBoards({ sim: sim ?? null })
}

/**
 * Tell every card frame the chat's state changed, so the latest floor's variables and MVU listeners follow. `from`: the
 * window of the frame whose write this is; it takes the state as saved but its listeners do not hear its own write.
 */
export function broadcastState(state, from = null) {
  for (const frame of loadedFrames()) {
    const own = Boolean(from) && frame.contentWindow === from
    frame.contentWindow?.postMessage({ agentTavernState: { state, ...(own ? { own } : {}) } }, '*')
  }
}

/**
 * Tell every card frame the chat as it is now (`fresh`: { lastId, messages, latest, changed }), so a frame that outlives
 * a turn reads the new latest floor and its variables, and MVU's listeners hear that they changed.
 */
export function broadcastChat(fresh) {
  for (const frame of loadedFrames()) frame.contentWindow?.postMessage({ agentTavernChat: fresh }, '*')
}

/** Tell every card frame what there is by name now, as `of(owner)` says for its owner: one still loading too, for its scripts run already. */
export function broadcastNames(of) {
  for (const frame of document.querySelectorAll('iframe.card-frame')) if (frameListens(frame)) frame.contentWindow?.postMessage({ agentTavernNames: of(frame.dataset.card || '') }, '*')
}

/** Tell every card frame the chat's variables as saved, so a frame's copy has what another wrote (or /setvar). */
export function broadcastChatVars(vars) {
  for (const frame of loadedFrames()) frame.contentWindow?.postMessage({ agentTavernChatVars: { vars } }, '*')
}

/**
 * Tell every card frame the addresses its card may now reach through the app (frameFetch's `allow`); with `owner`, only
 * the frames of that card or preset (a preset's script frames are preset:<id>, render.js).
 */
export function broadcastRelay(origins, owner = null) {
  for (const frame of loadedFrames()) if (!owner || frame.dataset.card === owner) frame.contentWindow?.postMessage({ agentTavernRelay: origins }, '*')
}

/**
 * Tell every card frame what the input box now holds, so `#send_textarea.value` reads true. `unsaid`: the player changed
 * the message a card had waiting there, so it is not the next floor any more (compat.js dropWaiting).
 */
export function broadcastInput(text, unsaid = false) {
  for (const frame of loadedFrames()) frame.contentWindow?.postMessage({ agentTavernInput: String(text), ...(unsaid ? { agentTavernUnsaid: true } : {}) }, '*')
}

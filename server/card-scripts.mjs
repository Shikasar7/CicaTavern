// @ts-check
// A card's Tavern Helper scripts that follow the story's variables (helper-scripts.mjs, kind 'hooks'), run on the
// server as MVU runs them in SillyTavern: at a chat's start (VARIABLE_INITIALIZED), and around each reply's update
// (VARIABLE_UPDATE_STARTED, COMMAND_PARSED with the commands they may change, VARIABLE_UPDATE_ENDED with the new
// variables they may change, BEFORE_MESSAGE_UPDATE, then MESSAGE_RECEIVED and GENERATION_ENDED). A card frame's event of
// the card's own (web/compat.js eventEmit) reaches them too (emit). So they work the same on the computer, the phone and
// in the visual novel, with no page open.
//
// Each card with such scripts gets one QuickJS sandbox, each script a context of its own in it (its own globals, as
// each has its own frame in SillyTavern): no network, no files, no host objects; Tavern Helper's functions and MVU's
// work on copies the server hands in and reads back (variables, the latest floors, the chat's books as this chat
// changes them, the script's localStorage kept per chat). What a sandbox cannot do (call the model, change the chat's
// messages, SillyTavern's page) is refused or left undone, as a missing feature, never a crash. A script that fails
// is left out for the rest of the run and named in the error log; the turn goes on without it.
//
// A card without such scripts costs nothing: its list says so (card.helperList), and no file is read.
//
// A preset's scripts (preset-scripts.mjs) run the same way in every chat that uses the preset: a sandbox of the
// preset's own, which hears each event before the card's does (SillyTavern's order: global, preset, then the
// card's scripts), with storage and permissions of its own. So do the player's own scripts (全局脚本,
// global-scripts.mjs), in every chat, before the preset's. Each sandbox has an owner: { key, kind: 'card', 'preset' or
// 'global', id, name, prefix (before its scripts' names in a chat's storage) }.
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { readFile, stat, writeFile } from 'node:fs/promises'
import { writeJson } from './store.mjs'
import path from 'node:path'
import { shouldInterruptAfterDeadline } from 'quickjs-emscripten'
import { sandboxEngine } from './template.mjs'
import { createZ } from './schema-z.mjs'
import { createLodash } from './sandbox-lodash.mjs'
import { browserBasics } from './sandbox-web.mjs'
import { helperScriptsOf } from './schema.mjs'
import { codeButtons, helperSummary, listedName, runsOnServer } from './helper-scripts.mjs'
import { presetPermissions, scriptsAsSwitched } from './preset-scripts.mjs'
import { globalPermissionOf, gonePluginsOf, pluginPermissionOf } from './global-scripts.mjs'
import { pluginsNow, pluginsOf } from './plugins.mjs'
import { msg, pageMsg } from './i18n.mjs'
import { abilityWords, wordsOf } from '../web/shared/abilities.js'
import { readOf } from './plugin-reads.mjs'
import { cardRaw, rawOfPicture } from './cards.mjs'
import { applyCommands, applyStateUpdates, readUpdates } from './state.mjs'
import { bindChatBook, bookByName, bookNames, chatBookFor, chatBooks, createChatBook, thEntry, withChatChanges, writeChatBook } from './frames.mjs'
import { injectPrompts, uninjectPrompts } from './injections.mjs'
import { mergeChange } from './turn-side.mjs'
import { API_VERSION, hasMember } from '../web/shared/plugin-api.js'
import { writerOf } from '../web/shared/regex.js'
import { applyDeclared, declaredKey } from './macros.mjs'
import { replaceVariableMacros } from '../web/shared/vars.js'
import { IFRAME_EVENTS, MVU_EVENTS, TAVERN_EVENTS, isHostEvent, mayRunOnPage, mirrorAnchors, olderLorebooks, runsOnPage, sandboxNeed, windowMarks } from '../web/shared/th-api.js'

export { MVU_EVENTS, TAVERN_EVENTS }

/** @import { Card, FileJson, HelperItem, ImportedPreset } from '../types/card.d.ts' */
/** @import { Chat, StateTree } from '../types/chat.d.ts' */
/** @import { WorldBook } from '../types/worldbook.d.ts' */
/** @typedef {ReturnType<typeof import('./store.mjs').createStore>} Store */
/** @typedef {import('quickjs-emscripten').QuickJSContext} VM */
/** @typedef {import('quickjs-emscripten').QuickJSRuntime} Runtime */

/** A Tavern Helper script as a file has it, or as kept: only what is looked at here, each field checked first. @typedef {FileJson} RawScript */
/**
 * A script that runs here (hookScriptsFrom), as kept in hook-scripts.json.
 * @typedef {object} HookScript
 * @property {string} name
 * @property {string} content
 * @property {string} [key] - the name what it stores is kept under, where another script here has its name.
 * @property {Record<string, any>} [data] - its own variables as shipped.
 * @property {string} [plugin] - the plugin it came with, by id.
 * @property {string} [keptAs] - the name its plugin's storage began under.
 * @property {string[]} [allowed] - what its plugin may do; absent for any script but a plugin's.
 * @property {string[]} [off] - of what its plugin declared, what the player turned off.
 * @property {string} [pluginName]
 */
/**
 * A script for the page (web/card-scripts.js).
 * @typedef {object} PageScript
 * @property {string} name
 * @property {string} [keptAs]
 * @property {string} id
 * @property {string} content
 * @property {boolean} remote
 * @property {string[]} buttons
 * @property {string[]} events - the names it listens for.
 * @property {Record<string, any>} data
 * @property {boolean} [onServer] - it runs here too: on the page only for its slash commands.
 * @property {string} [plugin]
 * @property {boolean} [own] - it has a window of its own (th-api.js windowMarks).
 * @property {string} [onDemand] - it starts at a press of one of its buttons; this is the print of its code, which the
 *   page asks for only then (laterCode).
 */
/** 脚本按钮 of the scripts run here: whose, and its name. @typedef {{ script: string, name: string, plugin?: string }} ServerButton */
/** @typedef {{ page: PageScript[], server: ServerButton[] }} ScriptButtons */
/**
 * hook-scripts.json, beside a card. Any version may have written it.
 * @typedef {object} SavedScripts
 * @property {number} [v] - LIST_VERSION; absent before there was one.
 * @property {string} [sign] - of the picture they were read from; '' for one imported.
 * @property {boolean} [imported]
 * @property {HookScript[]} [scripts]
 * @property {any} [buttons] - as a page showed them when it was written.
 * @property {RawScript[]} [helpers] - all the card's scripts, as they came; absent on the oldest.
 */
/** Whose scripts a sandbox runs; `prefix` goes before their names in a chat's storage. @typedef {{ key: string, kind: 'card' | 'preset' | 'global', id: string, name: string, prefix: string }} Owner */
/**
 * A script in its sandbox.
 * @typedef {object} BoxScript
 * @property {string} name
 * @property {string} key
 * @property {string} keptAs
 * @property {Record<string, any>} data
 * @property {VM} vm
 * @property {boolean} broken - it failed: left out from then on.
 * @property {Set<string>} listens
 * @property {Set<string> | null} allowed - null: held to nothing (no plugin's).
 * @property {Set<string>} off
 * @property {string | null} plugin
 * @property {string | null} pluginId
 */
/** What a script said while an event ran, for the page. @typedef {{ script: string, level: string, text: string, audio?: any, plugin?: string }} Note */
/** A floor of the chat as an event has it: a node, or one being written. @typedef {any} Floor */
/** The variables as MVU hands them over. @typedef {FileJson & { stat_data: StateTree }} MvuData */
/**
 * The event a sandbox is running.
 * @typedef {object} ActiveEvent
 * @property {Card} card
 * @property {Chat} chat
 * @property {{ base: WorldBook[], all: WorldBook[] } | null} books - null: no script here reads any.
 * @property {any} [bookList] - their names, as bookNames gives them.
 * @property {any} regexes - chats.mjs chatRegexes; null as for books.
 * @property {any} prints - the workshop's plugins, by id.
 * @property {Set<string>} writers
 * @property {any} reads
 * @property {Note[]} notes
 * @property {boolean} settling
 * @property {boolean} prefix - a book was changed where the chat's prefix holds it.
 * @property {boolean} changed
 * @property {AbortSignal} signal
 * @property {number} [modelCalls]
 */
/**
 * @typedef {object} Sandbox
 * @property {Owner} owner
 * @property {string} sign - what it was opened from.
 * @property {Runtime} runtime
 * @property {BoxScript[]} scripts
 * @property {NodeJS.Timeout | null} timer
 * @property {ActiveEvent | null} active
 * @property {Promise<unknown>} queue
 * @property {Set<Promise<unknown>>} pending
 * @property {boolean} books - whether a script of it asks for books, or for regex.
 * @property {boolean} regexes
 */
/**
 * What an event is about, for the scripts that hear it.
 * @typedef {object} EventContext
 * @property {Card} card
 * @property {Chat} chat
 * @property {MvuData} current - MVU data of the latest floor.
 * @property {Floor[]} path - the floors, the last the latest.
 * @property {string} [text] - the latest floor's text.
 * @property {0 | 'variables' | null} [currentAt] - where the event's arguments hold the latest floor's variables.
 * @property {Note[]} [notes]
 * @property {boolean} [settling]
 * @property {AbortSignal} [signal]
 * @property {() => void} [onPrefix]
 */

// An event a page script listens for by name: eventOn('x'), eventOn(getButtonEvent('x')), eventOnButton('x').
const LISTENED = /\b(?:eventOn|eventOnce|eventMakeFirst|eventMakeLast|eventOnButton)\(\s*(?:getButtonEvent\(\s*)?(['"`])([^'"`$\n]{1,60})\1/g
// A whole card's scripts at most (bundles carry Zod and lodash: a big card's three came to 1.3 MB).
const MAX_SOURCE = 4_000_000
// One script for the page at most: it runs in the browser, not the sandbox (a big preset's own app came to 5 MB).
const MAX_PAGE_SOURCE = 8_000_000
const MEMORY_LIMIT = 256 * 1024 * 1024
// A big card's guard takes 0.7 s of its own work in V8 and 2.8 s here; a phone is slower still.
const LOAD_MS = 20_000
// Tests set a shorter one (CARD_SCRIPTS_FIRE_MS) to see a script that never ends cut off.
const FIRE_MS = Number(process.env.CARD_SCRIPTS_FIRE_MS) || 20_000
const IDLE_MS = 5 * 60_000
// Sandboxes kept warm at once: a card switched back to does not load again (a chat's preset has one too).
const WARM_MAX = 3
// The floors a script sees, and the newest of them with their variables (older ones as text only).
const FLOORS = 40
const FLOORS_WITH_DATA = 6
// What a chat keeps for its scripts (their localStorage and script variables), at most.
const STORAGE_MAX = 200_000
// A script's own variables as shipped in the card or preset (its data), at most.
const MAX_SCRIPT_DATA = 200_000
const MVU_KEYS = ['stat_data', 'display_data', 'delta_data', 'initialized_lorebooks', 'schema']

/** @param {unknown} value @returns {value is Record<string, any>} */
const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value)
/** @param {StateTree | null | undefined} state @returns {MvuData} */
const mvuData = state => ({ stat_data: structuredClone(state ?? {}), display_data: structuredClone(state ?? {}), delta_data: {}, initialized_lorebooks: {} })

/** The story state in what a script left as the variables: MVU's stat_data, else its plain keys. @param {unknown} data @param {StateTree} before @returns {StateTree} */
function stateOf(data, before) {
  if (!isObject(data)) return before
  if (isObject(data.stat_data)) return data.stat_data
  const plain = Object.fromEntries(Object.entries(data).filter(([key]) => !MVU_KEYS.includes(key)))
  return Object.keys(plain).length ? plain : before
}

/** @type {(script: string, message: string) => void} */
let report = () => {}

// What a plugin may do (web/shared/abilities.js), as its refusals name it.
const abilityName = (/** @type {string} */ code) => wordsOf(code, abilityWords({ t: pageMsg })).short

/** `fn(script, message)` when a card's script cannot load or fails (the error log, server/http.mjs). @param {typeof report} fn */
export function onCardScriptProblem(fn) {
  report = fn
}

/** A card's scripts that run here, from its file's extensions: [{ name, content }], the author's enabled ones. @param {unknown} extensions */
export function hookScriptsOf(extensions) {
  return hookScriptsFrom(helperScriptsOf(extensions))
}

// How hookScriptsFrom's list is kept beside a card (hook-scripts.json): one kept before its scripts had their data, or
// before those in folders were read, is read again.
const LIST_VERSION = 2

/** Names as they come, the second of a name and on as 名字#2…: each script keeps its own variables and storage. */
function uniqueNames() {
  /** @type {Map<string, number>} */
  const named = new Map()
  return (/** @type {string} */ name) => {
    const n = (named.get(name) ?? 0) + 1
    named.set(name, n)
    return n === 1 ? name : `${name}#${n}`
  }
}

/** A card's variables as its author shipped them, in either shape cards keep tavern_helper: an object, or pairs. @param {any} extensions */
function shippedVariables(extensions) {
  const helper = extensions?.tavern_helper
  const value = Array.isArray(helper) ? helper.find(pair => Array.isArray(pair) && pair[0] === 'variables')?.[1] : helper?.variables
  return shippedData({ data: value })
}

/** A script's own variables as its author shipped them (getVariables({ type: 'script' }) starts from these). @param {{ data?: unknown }} script @returns {Record<string, any>} */
const shippedData = script => (isObject(script.data) && JSON.stringify(script.data).length <= MAX_SCRIPT_DATA ? script.data : {})

/**
 * The scripts of a list (a card's, a preset's) that run here: [{ name, content, key?, data? }], the enabled ones. `key`:
 * the name what it stores is kept under, where another script here has its name; `data`: its own variables as shipped.
 * @param {RawScript[]} scripts
 * @returns {HookScript[]}
 */
function hookScriptsFrom(scripts) {
  const kinds = helperSummary(scripts)
  const unique = uniqueNames()
  let room = MAX_SOURCE
  return scripts
    .map((script, i) => ({ script, info: kinds[i] }))
    .filter(({ script, info }) => info?.kind === 'hooks' && info.on && typeof script.content === 'string')
    .filter(({ script }) => (room -= script.content.length) >= 0)
    .map(({ script, info }) => {
      const name = info.name || 'script'
      // A plugin's script keeps its things under the name they began with (plugins.mjs keptNameOf).
      const keptAs = script.keptAs ? listedName(script.keptAs) : ''
      const own = keptAs || name
      // A plugin's scripts are kept apart by their plugin (fireNow keyOf): only the same plugin's count as of one name.
      const key = script.plugin ? unique(`${script.plugin}\u0000${own}`).slice(String(script.plugin).length + 1) : unique(own)
      const data = shippedData(script)
      return { name, content: script.content, ...(key !== name ? { key } : {}), ...(Object.keys(data).length ? { data } : {}), ...(script.plugin ? { plugin: String(script.plugin) } : {}), ...(keptAs ? { keptAs } : {}) }
    })
}

/**
 * A card's scripts for the page and the 脚本按钮 in a card's file's extensions: { page: [{ name, content, remote, buttons,
 * events }], server: [{ script, name }] }. Every enabled script that does not run here goes to the page, which starts
 * them all when the chat opens, as SillyTavern does (web/card-scripts.js); so does one that runs here and registers slash
 * commands (`onServer`), for those alone.
 */
// A script listed (helperSummary, kept from when it was read in) that may give the bar something: one run on the page, one
// with buttons, or one whose code puts buttons up (read from its code since 2026-12-06: a list kept from before has not
// those names, but has the use).
const mayHaveButtons = (/** @type {HelperItem} */ item) => mayRunOnPage(item) || Boolean(item.buttons?.length) || Boolean(item.uses?.includes('buttons'))

/** @param {unknown} extensions */
function buttonsFrom(extensions) {
  return buttonsFromScripts(helperScriptsOf(extensions))
}

/** @param {RawScript[]} scripts */
function buttonsFromScripts(scripts) {
  const kinds = helperSummary(scripts)
  /** @type {ScriptButtons} */
  const value = { page: [], server: [] }
  // Two page scripts of one name: the second and on as 名字#2…, so each runs and keeps its own variables (the page keys
  // them by owner and name). The first keeps its name, and what it saved.
  const unique = uniqueNames()
  // A plugin's script keeps its variables under the name they began with (plugins.mjs keptNameOf, keptScriptNames), numbered as they were then.
  const uniqueKept = uniqueNames()
  scripts.forEach((script, i) => {
    const info = kinds[i]
    if (!info?.on) return
    // A plugin's say whose they are: the page shows them only when its plugin declared buttons, as with the page's below.
    if (info.kind === 'hooks') value.server.push(...info.buttons.map((/** @type {string} */ name) => ({ script: info.name, name, ...(script.plugin ? { plugin: String(script.plugin) } : {}) })))
    if (runsOnPage(info) && typeof script.content === 'string' && script.content.length <= MAX_PAGE_SOURCE) {
      // The names it listens for, as written in its code: a button hidden from the bar, an event a card's frame emits.
      const events = [...new Set([...script.content.matchAll(LISTENED)].map(match => match[2]).filter(name => info.kind !== 'hooks' && !isHostEvent(name)))]
      const data = shippedData(script)
      // Its id as Tavern Helper gave it (getScriptId() answers it; a script tags what it puts on the page with it).
      const id = typeof script.id === 'string' ? script.id.slice(0, 80) : ''
      // A plugin's (plugins.mjs) says so: the page holds it to what its plugin may do.
      const name = unique(info.name)
      const keptAs = uniqueKept(script.keptAs ? listedName(script.keptAs) : info.name)
      const buttons = info.kind === 'hooks' ? [] : info.buttons
      const marks = windowMarks(script.content)
      value.page.push({
        name, ...(keptAs !== name ? { keptAs } : {}), id, content: script.content, remote: info.remote === true, buttons, events, data,
        ...(info.kind === 'hooks' ? { onServer: true } : {}), ...(script.plugin ? { plugin: String(script.plugin) } : {}),
        ...(marks.own ? { own: true } : {}),
        // With no button on the bar nothing would ever start it: it starts with the chat, as the others do.
        ...(marks.onDemand && buttons.length ? { onDemand: createHash('sha256').update(script.content).digest('hex').slice(0, 24) } : {}),
      })
    }
  })
  return value
}

/**
 * The list without the code of the scripts that wait for their button (`onDemand`), for a page that will ask for it then
 * (GET /api/cards/:id/script-code). The list itself is kept and read by others: a copy.
 * @param {ScriptButtons} list
 */
export const laterCode = list => ({ ...list, page: list.page.map(script => (script.onDemand ? { ...script, content: '' } : script)) })

/**
 * A JSON card imported before its scripts were kept (only the buttons it had then): its scripts as near as they can be
 * made again, once. The page's and the server's scripts are kept whole, so the names their code writes come back whole;
 * a name only in a script's settings was kept as it was shown then (cut at 30 characters, spaces squeezed), and stays so.
 * @param {SavedScripts} saved
 */
function helpersOfOldList(saved) {
  const shown = (/** @type {unknown} */ name) => String(name ?? '').replace(/[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim().slice(0, 30)
  const set = (/** @type {any} */ content, /** @type {string[] | undefined} */ names) => {
    const written = codeButtons(content)
    return { enabled: true, buttons: (names ?? []).filter(name => !written.some(full => shown(full) === name)).map(name => ({ name, visible: true })) }
  }
  const page = (saved.buttons?.page ?? []).map((/** @type {any} */ entry) => ({ type: 'script', enabled: true, name: entry.name, id: entry.name, content: String(entry.content ?? ''), data: entry.data ?? {}, button: set(entry.content, entry.buttons), ...(entry.plugin ? { plugin: entry.plugin } : {}) }))
  const server = (saved.scripts ?? []).map(entry => ({ type: 'script', enabled: true, name: entry.name, id: entry.name, content: String(entry.content ?? ''), button: set(entry.content, (saved.buttons?.server ?? []).filter((/** @type {ServerButton} */ one) => one.script === entry.name).map((/** @type {ServerButton} */ one) => one.name)) }))
  return [...server, ...page]
}

// Events only some scripts hear (plans/56): what the app saved of a story, a plugin's with `system` only; which world book
// entries a turn took, a script that may read the books (a plugin's that declared `book`; a card's, a preset's).
/** @type {Record<string, string>} */
const EVENT_NEEDS = { compacted: 'system', memoryChanged: 'system', world_info_activated: 'book' }
/** Whether a script ({ broken, listens, pluginId, allowed }) hears an event of `type`. @param {Pick<BoxScript, 'broken' | 'listens' | 'pluginId' | 'allowed'>} script @param {string} type */
export function scriptHears(script, type) {
  if (script.broken || !script.listens.has(type)) return false
  const need = EVENT_NEEDS[type]
  if (!need) return true
  if (need === 'system') return Boolean(script.pluginId && script.allowed?.has('system'))
  return !script.allowed || script.allowed.has(need)
}

// ─── Inside the sandbox ─────────────────────────────────────────────────
// Put in as source text before each script: it uses nothing from outside itself but `__host` (hostCall below).
function sandboxSide() {
  // The sandbox's own global, not this process's: whatever the lines below put on it.
  /** @type {any} */
  const g = globalThis
  const clone = value => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)))
  const isObj = value => value !== null && typeof value === 'object' && !Array.isArray(value)
  // A call the server answers later (the model): a promise of its value.
  const hostLater = (op, data) => g.__hostAsync(op, JSON.stringify(data === undefined ? null : data)).then(text => {
    const answer = JSON.parse(text)
    if (answer && answer.error) throw answer.code ? Object.assign(new Error(answer.error), { code: answer.code }) : new Error(answer.error)
    return answer ? answer.value : undefined
  })
  const host = (op, data) => {
    const answer = JSON.parse(g.__host(op, JSON.stringify(data === undefined ? null : data)))
    if (answer && answer.error) throw answer.code ? Object.assign(new Error(answer.error), { code: answer.code }) : new Error(answer.error)
    return answer ? answer.value : undefined
  }
  /** @type {string[]} */
  const errors = []
  // What a script let fail, for the error log; not what the player turned off (`not-allowed`).
  const failed = error => { if (!(error && error.code === 'not-allowed')) errors.push(String(error && error.message || error).slice(0, 300)) }
  const say = (level, args) => {
    const text = args.map(a => (a instanceof Error ? a.message : typeof a === 'object' ? (() => { try { return JSON.stringify(a) } catch { return String(a) } })() : String(a))).join(' ')
    if (level === 'error') errors.push(text.slice(0, 300))
  }
  g.console = { log() {}, info() {}, debug() {}, trace() {}, group() {}, groupEnd() {}, groupCollapsed() {}, table() {}, warn: (...a) => say('warn', a), error: (...a) => say('error', a) }
  g.window = g
  g.self = g
  g.parent = g
  g.top = g
  g.globalThis = g

  // Timers run on a clock of their own: what a listener puts off a little (a debounce, a "next tick") runs before the
  // event is over; what it puts off further does not run.
  let now = 0
  let nextId = 0
  /** @type {{ id: number, at: number, fn: any, args: any[] }[]} */
  const timers = []
  g.setTimeout = (fn, ms = 0, ...args) => {
    const id = ++nextId
    timers.push({ id, at: now + Math.max(0, Number(ms) || 0), fn, args })
    return id
  }
  g.clearTimeout = id => {
    const at = timers.findIndex(t => t.id === id)
    if (at >= 0) timers.splice(at, 1)
  }
  g.setInterval = () => ++nextId
  g.clearInterval = () => {}
  g.requestAnimationFrame = fn => g.setTimeout(fn, 16)
  g.cancelAnimationFrame = id => g.clearTimeout(id)
  let fireStart = 0
  g.__tick = () => {
    timers.sort((a, b) => a.at - b.at)
    const next = timers[0]
    if (!next || next.at - fireStart > 3000) return false
    timers.shift()
    now = Math.max(now, next.at)
    try {
      if (typeof next.fn === 'function') next.fn(...next.args)
    } catch (error) {
      failed(error)
    }
    return true
  }

  // jQuery: only `$(fn)` (run it now) means anything here; the rest is a chain that does nothing.
  const inert = new Proxy(function () {}, { get: (_t, name) => (name === 'length' ? 0 : name === 'then' || typeof name === 'symbol' ? undefined : inert), apply: () => inert })
  g.$ = (what, ...rest) => {
    if (typeof what === 'function') {
      try {
        const result = what()
        if (result && typeof result.catch === 'function') result.catch(failed)
      } catch (error) {
        failed(error)
      }
      return inert
    }
    return inert
  }
  g.jQuery = g.$

  // ── What one event hands in (set by __fire) ──
  /** @type {Record<string, any>} */
  let current = { stat_data: {}, display_data: {}, delta_data: {}, initialized_lorebooks: {} }
  /** @type {any[]} */
  let messages = []
  let lastId = 0
  /** @type {Record<string, any>} */
  let chatVars = {}
  /** @type {Record<string, any>} */
  let globalVars = {}
  /** @type {Record<string, any>} */
  let cardVars = {}
  /** @type {Record<string, any>} */
  let storage = { local: {}, vars: {} }
  let names = { user: '', char: '' }
  /** @type {{ own: string, mounted: string[], global: string[], chat: string[], bound: string }} */
  let books = { own: '', mounted: [], global: [], chat: [], bound: '' }
  let chatId = ''

  const makeStorage = bucket => ({
    get length() {
      return Object.keys(storage[bucket]).length
    },
    key: i => Object.keys(storage[bucket])[i] ?? null,
    getItem: key => (Object.prototype.hasOwnProperty.call(storage[bucket], String(key)) ? storage[bucket][String(key)] : null),
    setItem: (key, value) => {
      storage[bucket][String(key)] = String(value)
    },
    removeItem: key => {
      delete storage[bucket][String(key)]
    },
    clear: () => {
      storage[bucket] = {}
    },
  })
  g.localStorage = makeStorage('local')
  g.sessionStorage = makeStorage('local')

  // ── Events: one bus for every script of the card is the server's; here, this script's listeners ──
  /** @type {Record<string, any[]>} */
  const listeners = {}
  g.__listeners = listeners
  const on = (type, fn, first = false) => {
    if (typeof fn !== 'function') return { stop() {} }
    const list = (listeners[String(type)] ||= [])
    if (!list.includes(fn)) first ? list.unshift(fn) : list.push(fn)
    return { stop: () => off(type, fn) }
  }
  const off = (type, fn) => {
    const list = listeners[String(type)]
    if (list) listeners[String(type)] = list.filter(f => f !== fn && f.__of !== fn)
  }
  const once = (type, fn) => {
    const wrapped = (...args) => {
      off(type, wrapped)
      return fn(...args)
    }
    wrapped.__of = fn
    return on(type, wrapped)
  }
  // An event a script emits itself: its own listeners hear it now (another script's, the next time the server fires it).
  const emit = async (type, ...args) => {
    for (const fn of [...(listeners[String(type)] || [])]) await fn(...args)
  }

  // ── Variables ──
  const messageIndex = id => {
    if (id === undefined || id === null || id === 'latest' || id === -1 || id === '-1') return lastId
    const n = Number(id)
    return Number.isInteger(n) ? (n < 0 ? lastId + 1 + n : n) : lastId
  }
  const floor = id => messages.find(m => m.message_id === messageIndex(id))
  const merge = (into, from) => {
    for (const key of Object.keys(from || {})) {
      if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue
      if (isObj(into[key]) && isObj(from[key])) merge(into[key], from[key])
      else into[key] = clone(from[key])
    }
    return into
  }
  const chatShape = () => merge(clone(chatVars), { stat_data: clone(current.stat_data || {}) })
  const getVariables = (/** @type {any} */ option = {}) => {
    const type = option && option.type ? option.type : 'chat'
    if (type === 'message') {
      const at = messageIndex(option.message_id)
      return at === lastId ? current : clone(floor(at)?.data || {})
    }
    if (type === 'chat') return chatShape()
    if (type === 'global') return clone(globalVars)
    if (type === 'script') return clone(storage.vars)
    // The card's as its author shipped them: what the page keeps of them since is in the player's browser.
    if (type === 'character') return clone(cardVars)
    return {}
  }
  // The latest floor's variables are replaced in place: an event's own argument is that same object.
  const setCurrent = data => {
    const next = isObj(data) && isObj(data.stat_data) ? clone(data) : { ...clone(current), stat_data: clone(Object.fromEntries(Object.entries(data || {}).filter(([k]) => !['stat_data', 'display_data', 'delta_data', 'initialized_lorebooks', 'schema'].includes(k)))) }
    for (const key of Object.keys(current)) delete current[key]
    Object.assign(current, next)
  }
  const replaceVariables = (/** @type {any} */ variables, /** @type {any} */ option = {}) => {
    const type = option && option.type ? option.type : 'chat'
    if (type === 'message') {
      if (messageIndex(option.message_id) === lastId) setCurrent(variables)
      return
    }
    if (type === 'chat') {
      const value = isObj(variables) ? variables : {}
      if (isObj(value.stat_data) && JSON.stringify(value.stat_data) !== JSON.stringify(current.stat_data)) setCurrent({ ...current, stat_data: value.stat_data })
      chatVars = clone(Object.fromEntries(Object.entries(value).filter(([k]) => !['stat_data', 'display_data', 'delta_data', 'initialized_lorebooks', 'schema'].includes(k))))
      return
    }
    if (type === 'global') globalVars = clone(isObj(variables) ? variables : {})
    else if (type === 'script') storage.vars = clone(isObj(variables) ? variables : {})
  }
  const updateVariablesWith = (/** @type {any} */ fn, /** @type {any} */ option = {}) => {
    const variables = (option && option.type === 'message' && messageIndex(option.message_id) === lastId) ? clone(current) : getVariables(option)
    const result = fn(variables)
    const done = value => {
      replaceVariables(value === undefined ? variables : value, option)
      return getVariables(option)
    }
    return result && typeof result.then === 'function' ? result.then(done) : done(result)
  }
  const pathKeys = p => (Array.isArray(p) ? p.map(String) : String(p).replace(/\[(\d+)\]/g, '.$1').split('.').filter(Boolean))
  g.getVariables = getVariables
  g.replaceVariables = replaceVariables
  g.updateVariablesWith = updateVariablesWith
  g.insertOrAssignVariables = (variables, option) => updateVariablesWith(v => merge(v, variables), option)
  g.insertVariables = (variables, option) => updateVariablesWith(v => {
    const add = (into, from) => {
      for (const key of Object.keys(from || {})) {
        if (into[key] === undefined) into[key] = clone(from[key])
        else if (isObj(into[key]) && isObj(from[key])) add(into[key], from[key])
      }
    }
    add(v, variables)
    return v
  }, option)
  g.deleteVariable = (path, option) => {
    let found = false
    updateVariablesWith(v => {
      const keys = pathKeys(path)
      const parent = keys.slice(0, -1).reduce((o, k) => (o && typeof o === 'object' ? o[k] : undefined), v)
      if (parent && typeof parent === 'object' && keys.length && Object.prototype.hasOwnProperty.call(parent, /** @type {string} */ (keys.at(-1)))) {
        delete parent[/** @type {string} */ (keys.at(-1))]
        found = true
      }
      return v
    }, option)
    return { variables: getVariables(option), delete_occurred: found }
  }
  g.getAllVariables = () => merge(merge(clone(globalVars), chatShape()), clone(current))
  g.registerVariableSchema = () => {}

  // ── The chat: the latest floors, read only; the one being written is the last ──
  const extraOf = m => (m.reasoning ? { reasoning: m.reasoning } : {})
  const stMessage = m => ({ name: m.name, is_user: m.role === 'user', is_system: Boolean(m.hidden), mes: m.message, swipe_id: 0, swipes: [m.message], extra: extraOf(m), variables: [m.message_id === lastId ? current : m.data || {}] })
  const chatMessage = m => ({
    message_id: m.message_id, name: m.name, role: m.role, is_hidden: Boolean(m.hidden), message: m.message,
    data: m.message_id === lastId ? current : clone(m.data || {}), extra: extraOf(m),
    swipe_id: 0, swipes: [m.message], swipes_data: [m.message_id === lastId ? current : clone(m.data || {})], swipes_info: [{}],
  })
  g.getChatMessages = (/** @type {any} */ range = 'latest', /** @type {any} */ option = {}) => {
    let from = lastId
    let to = lastId
    if (typeof range === 'number') from = to = messageIndex(range)
    else if (typeof range === 'string' && /^-?\d+\s*-\s*-?\d+$/.test(range.trim())) {
      const [a, b] = range.split(/(?<=\d)\s*-\s*/).map(n => messageIndex(Number(n)))
      from = Math.min(a, b)
      to = Math.max(a, b)
    } else if (typeof range === 'string' && /^-?\d+$/.test(range.trim())) from = to = messageIndex(Number(range))
    const role = option && option.role && option.role !== 'all' ? option.role : null
    return messages.filter(m => m.message_id >= from && m.message_id <= to && (!role || m.role === role)).map(chatMessage)
  }
  g.getLastMessageId = () => lastId
  g.getCurrentMessageId = () => lastId
  g.getMessageId = () => lastId
  // Changing the chat's messages is not done here: a script's own variables on the latest floor are.
  g.setChatMessages = async list => {
    for (const item of Array.isArray(list) ? list : []) {
      if (item && isObj(item.data) && messageIndex(item.message_id) === lastId) setCurrent(item.data)
    }
  }
  g.setChatMessage = async (values, id) => g.setChatMessages([{ ...(typeof values === 'string' ? {} : values || {}), message_id: id }])
  g.createChatMessages = async () => {
    throw new Error('这里不能新建聊天消息')
  }
  g.deleteChatMessages = async () => {
    throw new Error('这里不能删除聊天消息')
  }
  g.rotateChatMessages = g.deleteChatMessages
  g.refreshOneMessage = async () => {}
  g.formatAsDisplayedMessage = text => String(text ?? '')
  // A script's own macros (registerMacroLike): over each turn's message (__applyMacros), and in substitudeMacros.
  /** @type {any[]} */
  const macroLikes = []
  const applyMacroLikes = (text, context) => {
    let out = String(text ?? '')
    for (const macro of macroLikes) {
      const regex = new RegExp(macro.regex.source, macro.regex.flags.includes('g') ? macro.regex.flags : `${macro.regex.flags}g`)
      out = out.replace(regex, (...found) => {
        try {
          return String(macro.replace(context, ...found))
        } catch (error) {
          failed(error)
          return found[0]
        }
      })
    }
    return out
  }
  // The declared form too (plans/58 第 1.5 节): registerMacroLike({ name, text }) or ({ name, replace: '变量路径' }), for {{name}}.
  const declaredOf = spec => {
    const name = spec && typeof spec.name === 'string' ? spec.name.trim() : ''
    if (!/^[^{}:\s][^{}:]{0,39}$/.test(name)) return null
    const path = typeof spec.replace === 'string' ? spec.replace.trim() : ''
    if (typeof spec.text !== 'string' && !path) return null
    const regex = new RegExp(`\\{\\{\\s*${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\}\\}`, 'gi')
    const text = typeof spec.text === 'string' ? spec.text.slice(0, 2000) : null
    const read = () => {
      // The turn's variables as it is put together (macrosOf gives them), over what the script last saw.
      const all = g.getAllVariables()
      const value = g._.get(macroState ? { ...all, stat_data: macroState } : all, path)
      return value === undefined || value === null ? '' : typeof value === 'object' ? JSON.stringify(value) : String(value)
    }
    return { regex, replace: () => (text !== null ? text : read()), key: name.toLowerCase() }
  }
  g.registerMacroLike = (regex, replace) => {
    if (regex && typeof regex === 'object' && !(regex instanceof RegExp)) {
      const declared = declaredOf(regex)
      if (!declared) return { unregister() {} }
      g.unregisterMacroLike(declared.key)
      macroLikes.push(declared)
      return { unregister: () => g.unregisterMacroLike(declared.key) }
    }
    if (!(regex instanceof RegExp) || typeof replace !== 'function') return { unregister() {} }
    g.unregisterMacroLike(regex)
    macroLikes.push({ regex, replace })
    return { unregister: () => g.unregisterMacroLike(regex) }
  }
  g.unregisterMacroLike = regex => {
    const key = typeof regex === 'string' ? regex.trim().toLowerCase() : regex && typeof regex === 'object' && typeof regex.name === 'string' ? regex.name.trim().toLowerCase() : null
    const at = macroLikes.findIndex(macro => (key !== null ? macro.key === key : macro.regex === regex || String(macro.regex) === String(regex)))
    if (at >= 0) macroLikes.splice(at, 1)
  }
  g.__macroCount = () => macroLikes.length
  /** @type {any} */
  let macroState = null
  g.__applyMacros = () => {
    const payload = JSON.parse(g.__payload)
    macroState = payload.state && typeof payload.state === 'object' ? payload.state : null
    try {
      return JSON.stringify(applyMacroLikes(payload.text, { message_id: payload.messageId, role: payload.role }))
    } finally {
      macroState = null
    }
  }
  g.substitudeMacros = text => applyMacroLikes(String(text ?? '').replace(/\{\{user\}\}/gi, names.user).replace(/\{\{char\}\}/gi, names.char), { message_id: lastId, role: 'assistant' })
  g.substituteMacros = g.substitudeMacros

  // ── 读剧情存档和记忆簿 (plans/56 第二节): a plugin's (declared: system), read only, as the page's frames have them ──
  const read = (what, more) => Promise.resolve().then(() => host('read', { what, ...more }))
  g.CicaTavern = {
    has: name => g.__hasMember(g.CicaTavern, name),
    apiVersion: g.__apiVersion,
    context: { usage: () => read('usage'), archive: () => read('archive') },
    memory: {
      list: (options = {}) => read('memory', { kind: options && typeof options.kind === 'string' ? options.kind : null, since: options && Number.isInteger(options.since) ? options.since : null }),
      recalled: () => read('recalled'),
    },
  }

  // ── Books: the ones this chat uses, as this chat changed them ──
  const book = name => host('book.get', { name: String(name ?? '') })
  g.getWorldbookNames = () => [books.own, ...books.mounted, ...books.global, ...books.chat].filter(Boolean)
  g.getGlobalWorldbookNames = () => books.global.slice()
  // The first one mounted is the card's main book where it brings none, as the page has it (compat.js charBooks).
  g.getCharWorldbookNames = () => (books.own ? { primary: books.own, additional: books.mounted.slice() } : { primary: books.mounted[0] || null, additional: books.mounted.slice(1) })
  // The chat's own book, as a card frame has it (compat.js).
  const chatBook = () => books.bound || null
  const bindChatBook = async name => {
    const bound = host('book.bind', { name: name === null ? null : String(name ?? '') })
    if (bound === null) throw new Error(`这个对话没有用名为「${name}」的世界书，绑不上：先在世界书里把它挂到这张卡上`)
    books.bound = bound
  }
  const getOrCreateChatBook = async name => {
    const made = host('book.chat', { name: typeof name === 'string' ? name : '' })
    if (!made) throw new Error('这时没有对话，没有对话世界书')
    if (made.created) books.chat.push(made.name)
    books.bound = made.name
    return made.name
  }
  g.getChatWorldbookName = () => chatBook()
  g.rebindChatWorldbook = (_chat, name) => bindChatBook(name)
  g.getOrCreateChatWorldbook = (_chat, name) => getOrCreateChatBook(name)
  g.getWorldbook = async name => {
    const entries = book(name)
    if (!entries) throw new Error(`没有名为「${name}」的世界书`)
    return entries
  }
  g.replaceWorldbook = async (name, entries) => {
    host('book.replace', { name: String(name ?? ''), entries })
  }
  g.updateWorldbookWith = async (name, fn) => {
    const entries = await g.getWorldbook(name)
    const result = await fn(entries)
    const next = result === undefined ? entries : result
    await g.replaceWorldbook(name, next)
    return next
  }
  g.createWorldbookEntries = async (name, added) => {
    const entries = await g.getWorldbook(name)
    let uid = entries.reduce((max, e) => Math.max(max, Number(e.uid) || 0), -1)
    const fresh = (Array.isArray(added) ? added : []).map(e => ({ ...clone(e), uid: ++uid }))
    const next = [...entries, ...fresh]
    await g.replaceWorldbook(name, next)
    return { worldbook: next, new_entries: fresh }
  }
  g.deleteWorldbookEntries = async (name, test) => {
    const entries = await g.getWorldbook(name)
    const kept = entries.filter(e => !test(e))
    await g.replaceWorldbook(name, kept)
    return { worldbook: kept, deleted_entries: entries.filter(e => test(e)) }
  }
  // A new book is this chat's, as from a card frame. false: the chat has one of that name.
  g.createWorldbook = async (name, entries) => {
    const wanted = String(name ?? '').replace(/\s+/g, ' ').trim().slice(0, 100)
    if (!host('book.create', { name: wanted })) return false
    if (!books.chat.includes(wanted)) books.chat.push(wanted)
    if (Array.isArray(entries) && entries.length) await g.replaceWorldbook(wanted, entries)
    return true
  }
  g.createOrReplaceWorldbook = async (name, entries) => {
    const created = await g.createWorldbook(name, entries)
    if (!created) await g.replaceWorldbook(name, entries || [])
    return created
  }
  // The older lorebook names for the same books (web/shared/th-api.js).
  Object.assign(g, g.__olderLorebooks({
    getWorldbook: g.getWorldbook,
    replaceWorldbook: g.replaceWorldbook,
    updateWorldbookWith: g.updateWorldbookWith,
    createWorldbookEntries: g.createWorldbookEntries,
    deleteWorldbookEntries: g.deleteWorldbookEntries,
    createWorldbook: g.createWorldbook,
    names: g.getWorldbookNames,
    charBooks: g.getCharWorldbookNames,
    chatBook,
    bindChatBook,
    getOrCreateChatBook,
  }))

  // ── Who is playing: read-only, as a card frame has them (compat.js) ──
  g.getCharacterNames = () => [names.char]
  g.getCharacterIds = () => [`${names.char}.png`]
  g.getCurrentCharacterName = () => names.char
  g.getCurrentCharacterId = () => `${names.char}.png`
  g.getCharAvatarPath = () => ''
  g.getProxyPresetNames = () => []
  g.getCharacter = async () => ({ name: names.char, avatar: '' })
  g.getCharData = () => ({ name: names.char, avatar: '', data: { name: names.char } })
  g.getPersonaNames = () => [names.user]
  g.getPersonaIds = () => ['user']
  g.getCurrentPersonaName = () => names.user
  g.getCurrentPersonaId = () => 'user'
  // A promise with the persona on it as well, as in a frame (web/compat.js), for a script that reads it at once.
  g.getPersona = () => {
    const persona = { name: names.user, title: '', description: '' }
    return Object.assign(Promise.resolve(persona), persona)
  }
  g.getPersonaAvatarPath = () => ''

  // ── Audio: played on the page after the event (with the notes, app.js); what the page plays is not known here ──
  const audio = (action, extra) => host('note', { level: 'audio', text: '', audio: { action, ...extra } })
  g.playAudio = (type, item) => audio('play', { type, audio: item })
  g.pauseAudio = type => audio('pause', { type })
  g.replaceAudioList = (type, list) => audio('replace', { type, list })
  g.appendAudioList = (type, list) => audio('append', { type, list })
  g.setAudioSettings = (type, settings) => audio('settings', { type, settings })
  g.getAudioList = () => []
  g.getAudioSettings = () => ({ enabled: true, mode: 'repeat_all', muted: false, volume: 100 })
  g.getCurrentAudio = () => ({ src: '', title: '', playing: false, progress: 0 })

  // ── Regex: the chat's, changed for this chat only (web/shared/regex.js) ──
  g.getTavernRegexes = (option = { type: 'character' }) => host('regex.get', { option }) || []
  g.replaceTavernRegexes = async (regexes, option = { type: 'character' }) => {
    host('regex.replace', { list: Array.isArray(regexes) ? regexes : [], option })
  }
  g.updateTavernRegexesWith = async (updater, option = { type: 'character' }) => {
    const list = g.getTavernRegexes(option)
    const result = await updater(list)
    const next = result === undefined ? list : result
    await g.replaceTavernRegexes(next, option)
    return g.getTavernRegexes(option)
  }
  g.isCharacterTavernRegexesEnabled = () => true
  g.formatAsTavernRegexedString = (text, source, destination, option = {}) => host('regex.format', { text: String(text ?? ''), source, destination, depth: option && option.depth })

  // ── Prompts for the next turns (injections.mjs): a `filter` cannot cross over, so such a prompt counts as on ──
  g.injectPrompts = (prompts, options = {}) => {
    const list = (Array.isArray(prompts) ? prompts : [prompts]).filter(p => p && p.id !== undefined && p.id !== null)
      .map(p => ({ id: String(p.id), position: p.position, depth: p.depth, role: p.role, content: String(p.content ?? ''), should_scan: p.should_scan === true }))
    host('inject', { prompts: list, once: Boolean(options && options.once) })
    return { uninject: () => g.uninjectPrompts(list.map(p => p.id)) }
  }
  g.uninjectPrompts = ids => {
    host('uninject', { ids: (Array.isArray(ids) ? ids : [ids]).map(String) })
  }

  // ── What a sandbox cannot do ──
  const refuse = (what, instead = '') => async () => {
    throw new Error(`${what}在这里不运行${instead}`)
  }
  // The model, when the player has let this card's scripts call it (检查这张卡); the reply's text comes back.
  g.generate = config => hostLater('generate', { raw: false, config: config && typeof config === 'object' ? config : {} })
  g.generateRaw = config => hostLater('generate', { raw: true, config: config && typeof config === 'object' ? config : {} })
  g.stopGenerationById = () => false
  g.stopAllGeneration = () => false
  // Slash commands: the page's own runner (web/stscript.js, loaded as virtual:stscript), with what the server has.
  // Starting a turn (/send, /trigger) is the page's: such a command is skipped and said.
  const slashHost = {
    getVar: key => getVariables({ type: 'chat' })[key],
    setVar: (key, value) => updateVariablesWith(v => ({ ...v, [key]: value }), { type: 'chat' }),
    deleteVar: key => updateVariablesWith(v => {
      delete v[key]
      return v
    }, { type: 'chat' }),
    getGlobal: key => globalVars[key],
    setGlobal: (key, value) => {
      globalVars = { ...globalVars, [key]: value }
    },
    deleteGlobal: key => {
      globalVars = Object.fromEntries(Object.entries(globalVars).filter(([k]) => k !== key))
    },
    macro: name => {
      const lower = String(name).toLowerCase()
      if (lower === 'user') return names.user
      if (lower === 'char') return names.char
      if (lower === 'lastmessageid') return String(lastId)
      if (lower === 'lastmessage') return (messages.find(m => m.message_id === lastId) || {}).message || ''
      return undefined
    },
    command: async (name, { named, text }) => {
      if (name === 'inject') {
        const id = named.id || `slash-${Date.now()}`
        g.injectPrompts([{ id, position: named.position === 'none' ? 'none' : 'in_chat', depth: Number(named.depth) || 0, role: named.role, content: text, should_scan: String(named.scan) === 'true' }])
        return id
      }
      if (name === 'flushinject' || name === 'flushinjects') {
        if (text) g.uninjectPrompts([text])
        return ''
      }
      if (name === 'gen') return g.generate({ user_input: text })
      if (name === 'genraw') return g.generateRaw({ ordered_prompts: [{ role: 'user', content: text }] })
      return undefined
    },
    unknown: name => {
      host('note', { level: 'warning', text: `斜杠命令 /${name} 在这里不运行` })
    },
    toast: text => host('note', { level: 'info', text: String(text) }),
    sleep: () => undefined,
  }
  g.triggerSlash = command => g.__runScript(String(command ?? ''), slashHost)
  g.triggerSlashWithResult = g.triggerSlash
  g.STscript = g.triggerSlash
  g.fetch = refuse('联网', '：插件要联网，放到后台任务里（CicaTavern.background.register）')

  // ── Script buttons, globals, toasts ──
  g.getButtonEvent = name => String(name)
  g.eventOnButton = (name, fn) => on(String(name), fn)
  g.getScriptButtons = () => []
  g.replaceScriptButtons = () => {}
  g.appendInexistentScriptButtons = () => {}
  g.updateScriptButtonsWith = () => []
  g.getScriptId = () => g.__scriptName || ''
  g.getScriptName = () => g.__scriptName || ''
  g.getScriptInfo = () => ''
  g.replaceScriptInfo = () => {}
  g.getIframeName = () => `TH-script--${g.__scriptName || ''}`
  g.reloadIframe = () => {}
  // The versions stood in for (web/shared/th-api.js STANDS_FOR), and what there is none of here.
  g.getTavernHelperVersion = () => '4.8.19'
  g.getFrontendVersion = g.getTavernHelperVersion
  g.getTavernVersion = () => '1.13.5'
  g.isAdmin = () => false
  g.getExtensionType = () => null
  g.getExtensionInstallationInfo = async () => null
  g.getAllEnabledScriptButtons = () => ({})
  g.getScriptTrees = () => []
  g.initializeGlobal = (name, value) => {
    g[name] = value
  }
  g.waitGlobalInitialized = async name => g[name]
  g.errorCatched = fn => fn
  const toast = level => (message, title) => {
    host('note', { level, text: String(title ? `${title}：${message}` : message ?? '').slice(0, 300) })
  }
  g.toastr = { success: toast('success'), info: toast('info'), warning: toast('warning'), error: toast('error'), clear() {}, remove() {}, options: {} }

  g.eventOn = on
  g.eventMakeLast = on
  g.eventMakeFirst = (type, fn) => on(type, fn, true)
  g.eventOnce = once
  g.eventEmit = emit
  g.eventEmitAndWait = (type, ...args) => {
    emit(type, ...args)
  }
  g.eventRemoveListener = off
  g.eventClearEvent = type => {
    delete listeners[String(type)]
  }
  g.eventClearListener = fn => {
    for (const type of Object.keys(listeners)) off(type, fn)
  }
  g.eventClearAll = () => {
    for (const type of Object.keys(listeners)) delete listeners[type]
  }
  g.tavern_events = { ...g.__events.tavern }
  g.iframe_events = { ...g.__events.iframe }

  // ── MVU ──
  const getPathValue = (root, p) => pathKeys(String(p).replace(/^stat_data\./, '')).reduce((o, k) => (o && typeof o === 'object' ? o[k] : undefined), root)
  g.Mvu = {
    events: { ...g.__events.mvu },
    getMvuData: (option = { type: 'message', message_id: 'latest' }) => getVariables(option),
    replaceMvuData: async (data, option = { type: 'message', message_id: 'latest' }) => replaceVariables(data, option),
    parseMessage: async (message, oldData) => {
      const before = isObj(oldData && oldData.stat_data) ? oldData.stat_data : oldData || {}
      const state = host('parse', { state: before, text: String(message ?? '') })
      return { ...clone(oldData || {}), stat_data: state, display_data: clone(state), delta_data: {} }
    },
    isDuringExtraAnalysis: () => false,
    getMvuVariable: (/** @type {any} */ data, /** @type {any} */ p, /** @type {any} */ { default_value } = {}) => getPathValue(data && data.stat_data, p) ?? default_value,
    setMvuVariable: async (data, p, value) => {
      const keys = pathKeys(String(p).replace(/^stat_data\./, ''))
      if (!keys.length || !data) return false
      data.stat_data ||= {}
      let cursor = data.stat_data
      keys.slice(0, -1).forEach(k => {
        if (!cursor[k] || typeof cursor[k] !== 'object') cursor[k] = {}
        cursor = cursor[k]
      })
      cursor[/** @type {string} */ (keys.at(-1))] = value
      return true
    },
    reloadInitVar: async () => false,
  }

  // ── SillyTavern ──
  // Floor ids as indexes, as SillyTavern's chat array has them and the page's frames do (web/compat.js): past the
  // latest floors a script sees, the older ones stay empty, and chat[id] is still the floor `id`.
  const stChat = () => {
    /** @type {any[]} */
    const chat = []
    for (const m of messages) chat[m.message_id] = stMessage(m)
    return chat
  }
  g.SillyTavern = {
    get chat() {
      return stChat()
    },
    getContext: () => ({
      chat: stChat(), name1: names.user, name2: names.char, characterId: 0, chatId, groupId: null,
      chatMetadata: { variables: chatShape() }, characters: [], extensionSettings: { EjsTemplate: { enabled: true } }, substituteParams: g.substitudeMacros,
    }),
    substituteParams: g.substitudeMacros,
  }
  // Slash commands are the page's (web/slash-commands.js), which runs this script too for them (`onServer` in
  // buttonsFromScripts): here registering one does nothing, so what the script does with the variables still runs.
  const nothing = () => {}
  const props = class { static fromProps(given) { return Object.assign(new this(), given) } }
  /** @type {Record<string, any>} */
  const commandParts = {
    SlashCommandParser: { commands: {}, addCommand: nothing, addCommandObject: nothing, addCommandObjectUnsafe: nothing },
    SlashCommand: props, SlashCommandArgument: props, SlashCommandNamedArgument: props, SlashCommandEnumValue: props,
    ARGUMENT_TYPE: { STRING: 'string', NUMBER: 'number', RANGE: 'range', BOOLEAN: 'bool', VARIABLE_NAME: 'varname', CLOSURE: 'closure', SUBCOMMAND: 'subcommand', LIST: 'list', DICTIONARY: 'dictionary' },
    registerSlashCommand: nothing,
  }
  const contextOnly = g.SillyTavern.getContext
  g.SillyTavern.getContext = () => ({ ...contextOnly(), ...commandParts })
  Object.assign(g.SillyTavern, commandParts)
  for (const name of Object.keys(commandParts)) g[name] = commandParts[name]
  g.CicaTavern.commands = { register: async () => nothing, list: async () => [] }
  // So is writing the story archive (web/plugin-compaction.js).
  g.CicaTavern.compaction = { provide: async () => nothing, run: async () => null }
  g.TavernHelper = new Proxy({}, { get: (_t, name) => g[name] })

  /**
   * One event to this script's listeners, in order, each awaited: what a listener throws is noted and the next one
   * still runs. The result is put in `__result` (the server runs the jobs and timers until it is there).
   */
  g.__fire = () => {
    const payload = JSON.parse(g.__payload)
    g.__payload = ''
    g.__result = undefined
    current = payload.current
    messages = payload.messages
    lastId = payload.lastId
    chatVars = payload.chatVars
    globalVars = payload.globalVars
    cardVars = payload.cardVars || {}
    storage = { local: payload.storage.local || {}, vars: payload.storage.vars || {} }
    names = payload.names
    books = payload.books
    chatId = payload.chatId
    errors.length = 0
    fireStart = now
    const args = payload.args
    // The variables an MVU event hands over are the latest floor's: one object, however a listener reaches them.
    if (payload.currentAt === 0) args[0] = current
    else if (payload.currentAt === 'variables' && isObj(args[0])) args[0].variables = current
    ;(async () => {
      for (const fn of [...(listeners[payload.type] || [])]) {
        try {
          await fn(...args)
        } catch (error) {
          failed(error)
        }
      }
    })().then(() => {
      while (g.__tick()) {}
      timers.length = 0
      g.__result = JSON.stringify({ args, current, chatVars, globalVars, storage, errors, listens: Object.keys(listeners).filter(type => listeners[type].length) })
    })
  }
  g.__listening = () => JSON.stringify(Object.keys(listeners).filter(type => listeners[type].length))
  g.__errors = () => JSON.stringify(errors.splice(0))
}

// Exported for the test that runs it (plugin-needs-scan): what each function asks of the server.
export const PRELUDE = `;(${browserBasics})(); globalThis.__olderLorebooks = (${olderLorebooks}); globalThis.__apiVersion = ${API_VERSION}; globalThis.__hasMember = (${hasMember}); globalThis.__events = ${JSON.stringify({ tavern: TAVERN_EVENTS, iframe: IFRAME_EVENTS, mvu: MVU_EVENTS })}; globalThis._ = (${createLodash})(); globalThis.lodash = globalThis._; globalThis.z = (${createZ})(); (${sandboxSide})()`

// The page's slash command runner, as it is (it has no imports).
const STSCRIPT = readFileSync(new URL('../web/stscript.js', import.meta.url), 'utf8')

/** @type {Record<string, string>} */
const VIRTUAL = {
  'virtual:stscript': STSCRIPT,
  'virtual:mvu': 'export const registerMvuSchema = () => {}; export default {}',
  'virtual:zod': 'export const z = globalThis.z; export default globalThis.z',
  'virtual:lodash': 'export default globalThis._',
}

/** @param {string} _base @param {string} name */
function resolveModule(_base, name) {
  if (name === 'virtual:stscript') return name
  if (/mvu_zod|MagVarUpdate/i.test(name)) return 'virtual:mvu'
  if (/(^|\/)zod(@|\/|\.|$)/.test(name)) return 'virtual:zod'
  if (/(^|\/)lodash(@|\/|\.|$)/.test(name)) return 'virtual:lodash'
  return `virtual:unknown:${name}`
}

/** @param {string} name */
function loadModule(name) {
  if (VIRTUAL[name]) return VIRTUAL[name]
  throw new Error(`脚本引用了 ${name.slice('virtual:unknown:'.length)}，这里加载不了`)
}

/** @param {VM} vm @param {string} code @param {{ file?: string, type?: 'module' | 'global' }} [options] */
function evaluate(vm, code, options) {
  const result = vm.evalCode(code, options?.file, options?.type ? { type: options.type } : undefined)
  if (result.error) {
    const error = vm.dump(result.error)
    result.error.dispose()
    throw new Error(String(error?.message ?? error).slice(0, 300))
  }
  return result.value
}

/** @param {VM} vm @param {string} code @returns {any} */
function evalJson(vm, code) {
  const handle = evaluate(vm, code)
  const value = vm.dump(handle)
  handle.dispose()
  return typeof value === 'string' ? JSON.parse(value) : value
}

/** @param {VM} vm @param {Runtime} runtime */
function runJobs(vm, runtime) {
  const jobs = runtime.executePendingJobs()
  if (jobs.error) {
    const error = vm.dump(jobs.error)
    jobs.error.dispose()
    throw new Error(String(error?.message ?? error).slice(0, 300))
  }
}

/** Runs the jobs and timers a script left until `done()`, or until there is nothing more to run. @param {VM} vm @param {Runtime} runtime @param {() => boolean} done */
function settle(vm, runtime, done) {
  for (let round = 0; round < 500; round++) {
    runJobs(vm, runtime)
    if (done()) return true
    if (!evalJson(vm, '__tick()')) {
      runJobs(vm, runtime)
      return done()
    }
  }
  return done()
}

// An event that waits for the server (a model call) is given up after this long, waiting included.
const WAIT_MS = 180_000

/**
 * settle, and while the script waits for a call the server answers later (box.pending), that answer: each stretch of
 * the script's own work has FIRE_MS, the whole event WAIT_MS.
 * @param {VM} vm
 * @param {Runtime} runtime
 * @param {Pick<Sandbox, 'pending'>} box
 * @param {() => boolean} done
 */
async function settleWaiting(vm, runtime, box, done) {
  const until = Date.now() + WAIT_MS
  for (let round = 0; round < 1000; round++) {
    runtime.setInterruptHandler(shouldInterruptAfterDeadline(Date.now() + FIRE_MS))
    if (settle(vm, runtime, done)) return true
    if (!box.pending.size || Date.now() > until) return done()
    await Promise.race([...box.pending, new Promise(resolve => setTimeout(resolve, until - Date.now()).unref?.())])
  }
  return done()
}

/** The cards' scripts for one store (one data folder): cardScriptsFor(store). */
const instances = new WeakMap()
/** @param {Store} store @returns {ReturnType<typeof createCardScripts>} */
export function cardScriptsFor(store) {
  if (!instances.has(store)) instances.set(store, createCardScripts(store))
  return instances.get(store)
}

/** @param {Store} store */
function createCardScripts(store) {
  /** @type {Map<string, Sandbox>} */
  const sandboxes = new Map() // owner key (a card's id, preset:<id>) → { owner, sign, runtime, scripts: [{ name, vm, broken, listens }], timer, active }

  // ─── Which scripts a card has ───
  const fileOf = (/** @type {string} */ cardId) => path.join(store.dirs.cards, cardId, 'hook-scripts.json')
  // Each card's file read and written one change after another (an import, a migration, a picture read again), each write
  // whole to a file of its own and renamed over (store.mjs writeJson): the reviewer's 第 7 条 on 838d06d.
  /** @type {Map<string, Promise<unknown>>} */
  const fileTurns = new Map()
  /** @template T @param {string} cardId @param {() => Promise<T>} job @returns {Promise<T>} */
  const inFileTurn = (cardId, job) => {
    const run = (fileTurns.get(cardId) ?? Promise.resolve()).catch(() => {}).then(job)
    const settled = run.catch(() => {})
    fileTurns.set(cardId, settled)
    settled.then(() => fileTurns.get(cardId) === settled && fileTurns.delete(cardId))
    return run
  }
  /** @param {string} cardId @returns {Promise<SavedScripts | null>} */
  const readSaved = cardId => readFile(fileOf(cardId), 'utf8').then(JSON.parse).catch(() => null)

  /**
   * A card's scripts that run here, from its picture (kept beside the card until the picture changes), or as it was
   * imported (a JSON card has no picture to read them from). [] for nearly every card, read from nothing.
   * @param {Card | null | undefined} card
   * @returns {Promise<HookScript[]>}
   */
  async function scriptsOf(card) {
    if (!card || card.direct || !(card.helperScripts > 0)) return []
    // Listed at import: nothing a sandbox runs (mvu, a schema, SillyTavern's own tools) means nothing to read.
    if (Array.isArray(card.helperList) && !card.helperList.some(item => item.on && (item.kind === 'hooks' || item.kind === 'custom'))) return []
    const picture = card.hasAvatar ? store.avatarPath(card.id) : null
    const info = picture ? await stat(picture).catch(() => null) : null
    const sign = info ? `${info.size}:${Math.round(info.mtimeMs)}` : ''
    return inFileTurn(card.id, async () => {
      const saved = await readSaved(card.id)
      if (saved?.v === LIST_VERSION && Array.isArray(saved.scripts) && (saved.sign === sign || (saved.imported && !sign))) return saved.scripts
      // As imported: from the whole scripts kept with the list, where they were (an older list has only those that ran).
      const imported = () => (Array.isArray(saved?.helpers) ? hookScriptsOf({ tavern_helper: { scripts: saved.helpers } }) : (saved?.scripts ?? []).filter(script => runsOnServer(script.content)))
      if (!info) {
        if (!saved) return []
        const scripts = imported()
        await writeJson(fileOf(card.id), { ...saved, v: LIST_VERSION, scripts }).catch(() => {})
        return scripts
      }
      const raw = rawOfPicture(await readFile(/** @type {string} */ (picture)).catch(() => null))
      const scripts = hookScriptsOf((raw?.data ?? raw)?.extensions)
      // An imported card's own list stays when the picture set since carries no scripts at all.
      const asImported = !scripts.length && saved?.imported && !helperScriptsOf((raw?.data ?? raw)?.extensions).length
      const kept = asImported ? imported() : scripts
      await writeJson(fileOf(card.id), { v: LIST_VERSION, sign, scripts: kept, ...(asImported ? { imported: true, ...(saved.helpers ? { helpers: saved.helpers } : {}) } : {}) }).catch(() => {})
      return kept
    })
  }

  // A card held by the workshop for now (useHeld): none of its scripts run, no buttons.
  /** @typedef {(cardId: string) => Promise<unknown>} HeldBy */
  /** @type {HeldBy} */
  let heldBy = async () => false
  // Not known (the workshop's lists not read): held, as the page holds them (the reviewer's L6 on 153d2cf).
  const isHeld = (/** @type {string} */ cardId) => heldBy(cardId).then(Boolean, () => true)

  // 脚本按钮, by card: { sign, value } (read from the picture again when it changes).
  /** @type {Map<string, { sign: string, value: ScriptButtons }>} */
  const buttonLists = new Map()
  // The variables its author set for the card in Tavern Helper (角色变量), by card: { sign, value }.
  /** @type {Map<string, { sign: string, value: Record<string, any> }>} */
  const variableLists = new Map()

  /**
   * A card's own variables as its author shipped them (its file's tavern_helper.variables): what getVariables({ type:
   * 'character' }) starts from. Read from its file once per change of its picture (a JSON card's, once per import).
   * @param {Card | null | undefined} card
   */
  async function variablesOf(card) {
    if (!card || card.direct) return {}
    const info = card.hasAvatar ? await stat(store.avatarPath(card.id)).catch(() => null) : null
    const sign = info ? `${info.size}:${Math.round(info.mtimeMs)}` : 'json'
    const kept = variableLists.get(card.id)
    if (kept?.sign === sign) return kept.value
    const generation = generations.get(card.id) ?? 0
    const raw = await cardRaw(store, card).catch(() => null)
    const value = shippedVariables((raw?.data ?? raw)?.extensions)
    if ((generations.get(card.id) ?? 0) === generation) variableLists.set(card.id, { sign, value })
    return value
  }

  // Each card's scripts as kept, counted up by every import (remember): a list read before one is not kept after it
  // (the reviewer's 第 10 条 on 1328aa4: read at the same time, the old buttons were kept once it had cleared them).
  /** @type {Map<string, number>} */
  const generations = new Map()
  const keepButtons = (/** @type {string} */ cardId, /** @type {number} */ generation, /** @type {{ sign: string, value: ScriptButtons }} */ entry) => {
    if ((generations.get(cardId) ?? 0) === generation) buttonLists.set(cardId, entry)
  }

  /**
   * A card's scripts with buttons of their own (脚本按钮 above the input box, web/card-scripts.js), its picture read once
   * per change: `page` the ones run on the page in a frame of their own when a button is pressed ({ name, content,
   * buttons }), `server` the buttons of the ones run here (a press is their event, card-scripts emit).
   * @param {Card | null | undefined} card
   * @returns {Promise<ScriptButtons>}
   */
  async function buttonsOf(card) {
    const none = { page: [], server: [] }
    if (!card || card.direct || !(card.helperScripts > 0) || card.scriptsOff === true || (await isHeld(card.id))) return none
    if (Array.isArray(card.helperList) && !card.helperList.some(item => item.on && mayHaveButtons(item))) return none
    const generation = generations.get(card.id) ?? 0
    const info = card.hasAvatar ? await stat(store.avatarPath(card.id)).catch(() => null) : null
    // A card without a picture (imported from a JSON): from its scripts as they were imported, read again each time, so
    // a change in how buttons are read reaches it too (the reviewer's 第 6 条 on 5233e11: names kept whole).
    if (!info) {
      const kept = buttonLists.get(card.id)
      if (kept?.sign === 'json') return kept.value
      const helpers = await inFileTurn(card.id, async () => {
        const saved = await readSaved(card.id)
        if (!saved) return null
        if (Array.isArray(saved.helpers)) return saved.helpers
        const made = helpersOfOldList(saved)
        await writeJson(fileOf(card.id), { ...saved, helpers: made }).catch(() => {})
        return made
      })
      if (!helpers) return none
      const value = buttonsFrom({ tavern_helper: { scripts: helpers } })
      keepButtons(card.id, generation, { sign: 'json', value })
      return value
    }
    const sign = `${info.size}:${Math.round(info.mtimeMs)}`
    const kept = buttonLists.get(card.id)
    if (kept?.sign === sign) return kept.value
    const raw = rawOfPicture(await readFile(store.avatarPath(card.id)).catch(() => null))
    const value = buttonsFrom((raw?.data ?? raw)?.extensions)
    keepButtons(card.id, generation, { sign, value })
    return value
  }

  // 回复里的卡面由卡脚本接管 (plans/63): the selectors of the card's own markup its page scripts look for, by the list of
  // its page scripts (buttonsOf, kept until its picture changes) and what its display regex and openings put in.
  // Kept by the list buttonsOf keeps (the same one until the scripts change) and by what is shown, its content (发版前审查 10).
  const anchorLists = new WeakMap()
  /** @param {Card} card */
  async function anchorsOf(card) {
    const list = (await buttonsOf(card)).page
    const page = list.filter(script => !script.plugin)
    if (!page.length) return []
    // What is shown: the display regex (not 仅格式提示词, not off) of the AI's replies or the player's, and the openings.
    const regex = (Array.isArray(card.regexScripts) ? card.regexScripts : []).filter(script => script && !script.disabled && !script.promptOnly)
    const pages = [...regex.map(script => String(script.replaceString ?? '')), String(card.firstMes ?? ''), ...(Array.isArray(card.alternateGreetings) ? card.alternateGreetings.map(String) : [])]
    const sign = createHash('sha1').update(JSON.stringify(pages)).digest('base64')
    const kept = anchorLists.get(list)
    if (kept?.sign === sign) return kept.value
    const value = mirrorAnchors(page.map(script => script.content), pages)
    anchorLists.set(list, { sign, value })
    return value
  }

  /**
   * A card just imported from `raw` (its SillyTavern JSON): its scripts kept now, a JSON card's included. `helpers`: its
   * Tavern Helper scripts as they came, from which its buttons are read (buttonsOf).
   * @param {string} cardId
   * @param {any} raw
   */
  async function remember(cardId, raw) {
    const extensions = (raw?.data ?? raw)?.extensions
    const scripts = hookScriptsOf(extensions)
    const helpers = helperScriptsOf(extensions)
    const buttons = buttonsFromScripts(helpers)
    close(cardId)
    generations.set(cardId, (generations.get(cardId) ?? 0) + 1)
    buttonLists.delete(cardId)
    variableLists.delete(cardId)
    await inFileTurn(cardId, () => writeJson(fileOf(cardId), { v: LIST_VERSION, sign: '', ...(scripts.length || buttons.page.length || buttons.server.length ? { imported: true } : {}), scripts, buttons, helpers }).catch(() => {}))
  }

  // ─── Sandboxes ───
  /** @param {string} cardId - the owner's key. */
  function close(cardId) {
    const box = sandboxes.get(cardId)
    if (!box) return
    clearTimeout(/** @type {NodeJS.Timeout} */ (box.timer))
    for (const script of box.scripts) {
      try {
        script.vm.dispose()
      } catch {
        // already gone with a broken runtime
      }
    }
    try {
      box.runtime.dispose()
    } catch {
      // a runtime that ran out of memory may not dispose cleanly
    }
    sandboxes.delete(cardId)
  }

  /** @param {string} cardId - the owner's key. @param {Sandbox} box */
  function keepWarm(cardId, box) {
    clearTimeout(/** @type {NodeJS.Timeout} */ (box.timer))
    box.timer = setTimeout(() => close(cardId), IDLE_MS)
    box.timer.unref?.()
    sandboxes.delete(cardId)
    sandboxes.set(cardId, box)
    while (sandboxes.size > WARM_MAX) close(/** @type {string} */ (sandboxes.keys().next().value))
  }

  // What each call a script makes here needs of a plugin's list (plugins.mjs) is sandboxNeed (shared/th-api.js, which
  // the workshop's scan reads too): a plugin's script may do only what its plugin declared; what else it tries fails,
  // and the error log says which plugin and what. What the player turned off fails too, and is said nowhere: they know.
  const refused = (/** @type {string} */ text, /** @type {string} */ code) => Object.assign(new Error(text), { hostCode: code })
  /** @param {Sandbox} box @param {BoxScript} script @param {string} need */
  function mayDo(box, script, need) {
    if (!script.allowed || script.allowed.has(need)) return
    if (script.off.has(need)) throw refused(msg`玩家在权限里关掉了插件「${script.plugin}」的「${abilityName(need)}」，没有执行`, 'not-allowed')
    const text = msg`插件「${script.plugin}」没有声明「${abilityName(need)}」，脚本「${script.name}」这样做被拦下了`
    if (box.active) box.active.notes.push({ script: script.name, level: 'warning', text })
    report(logName(box.owner, script.name), text)
    throw refused(text, 'undeclared')
  }

  /** What a script asks of the server while an event runs (`box.active`: the chat it is about). @param {Sandbox} box @param {BoxScript} script @param {string} op @param {any} data @returns {any} */
  function hostCall(box, script, op, data) {
    const active = box.active
    const need = sandboxNeed(op, data)
    if (need) mayDo(box, script, need)
    if (op === 'read') {
      // Only a plugin's, with `system` (mayDo above); what was read before its scripts ran (fireNow: active.reads).
      if (!script.pluginId) throw new Error(msg`只有插件能用`)
      if (!active?.reads) return null
      return readOf(String(data?.what ?? ''), active.reads.path, { ...active.reads, kind: data?.kind ?? null, since: Number.isInteger(data?.since) ? data.since : null })
    }
    if (op === 'note') {
      if (active) active.notes.push({ script: script.name, level: String(data?.level ?? 'info'), text: String(data?.text ?? ''), ...(isObject(data?.audio) ? { audio: data.audio, ...(script.pluginId ? { plugin: script.pluginId } : {}) } : {}) })
      return null
    }
    if (op === 'parse') return applyStateUpdates(isObject(data?.state) ? data.state : {}, String(data?.text ?? '')).state
    if (op.startsWith('regex.')) {
      if (!active?.regexes) return op === 'regex.format' ? String(data?.text ?? '') : null
      if (op === 'regex.get') return active.regexes.get(data?.option)
      if (op === 'regex.format') return active.regexes.format(data?.text, data?.source, data?.destination, data?.depth)
      // A plugin's replacement carries it (专门复核 W1): what it adds or changes is the workshop's until trusted.
      const by = script.pluginId && active.prints?.has(script.pluginId) ? `plugin:${script.pluginId}` : null
      if (by) active.writers?.add(by)
      active.regexes.replace(data?.list, data?.option, { by })
      return null
    }
    if (op === 'inject' || op === 'uninject') {
      if (!active) return null
      // Whose: the plugin a script came with, else the sandbox's owner (card, preset, global).
      const from = script.pluginId ? `plugin:${script.pluginId}` : `${box.owner.kind}:${box.owner.id}`
      if (op === 'inject') injectPrompts(active.chat, data?.prompts, /** @type {any} */ ({ once: data?.once === true, from, writing: active.settling }))
      else uninjectPrompts(active.chat, data?.ids)
      return null
    }
    if (op === 'book.create' || op === 'book.chat' || op === 'book.bind') {
      if (!active?.books) return null
      const { chat, card, books, bookList } = active
      let answer
      if (op === 'book.create') answer = createChatBook(chat, data?.name, books.base)
      else if (op === 'book.chat') answer = chatBookFor(chat, data?.name, books.base)
      else {
        const base = data?.name === null ? null : bookByName(books.base, data?.name, card)
        if (data?.name !== null && !base) return null
        bindChatBook(chat, base)
        answer = base?.name ?? ''
      }
      // The scripts after this one, and what it does next, have the new book too.
      const known = new Set(books.base.map(book => book.id))
      books.base.push(...chatBooks(chat).filter(book => !known.has(book.id)))
      Object.assign(bookList, { chat: chatBooks(chat).map(book => book.name), bound: chat.boundBook ?? '' })
      active.changed = true
      return answer
    }
    if (op === 'book.get' || op === 'book.replace') {
      if (!active?.books) return null
      const base = bookByName(active.books.base, data?.name, active.card)
      if (!base) return null
      if (op === 'book.get') return withChatChanges([base], active.chat)[0].entries.map(thEntry)
      const written = writeChatBook(active.chat, base, data?.entries)
      if (written.prefix) active.prefix = true
      active.changed = true
      return null
    }
    throw new Error(`不认识的操作 ${op}`)
  }

  // The model for scripts the player has let call it (engine.mjs generateFor); none until the engine gives it.
  /** @typedef {(chat: Chat, asked: { plugin: string | null, raw: boolean, config: any }, signal: AbortSignal) => Promise<unknown>} ModelCall */
  /** @type {ModelCall | null} */
  let model = null
  // Model calls a card's scripts made in the last minute, by card, and at most per event.
  const MODEL_PER_MINUTE = 6
  const MODEL_PER_EVENT = 3
  /** @type {Map<string, number[]>} */
  const modelCalls = new Map()

  /** @param {Sandbox} box @param {BoxScript} script @param {string} op @param {any} data */
  async function hostLaterCall(box, script, op, data) {
    const active = box.active
    if (op !== 'generate') throw new Error(`不认识的操作 ${op}`)
    if (!active) throw new Error(msg`这时没有对话，调用不了模型`)
    mayDo(box, script, /** @type {string} */ (sandboxNeed(op, data)))
    const { owner } = box
    // A plugin's scripts are asked and allowed as the plugin, all together.
    if (!(await mayCallModel(owner, script.name, script.pluginId))) {
      active.notes.push({ script: script.name, level: 'warning', text: owner.kind === 'global'
        ? msg`全局脚本「${script.name}」想调用模型，没有被允许：在 设置 → 写作 → 酒馆助手脚本 里这个脚本的「权限」里可以允许`
        : owner.kind === 'preset'
        ? msg`预设「${owner.name}」的脚本「${script.name}」想调用模型，没有被允许：在这个预设的「脚本权限」里可以允许`
        : msg`「${script.name}」想调用模型，没有被允许：在「检查这张卡」里可以允许` })
      throw new Error(owner.kind === 'global' ? msg`全局脚本「${script.name}」没有被允许调用模型` : owner.kind === 'preset' ? msg`这个预设的脚本没有被允许调用模型` : msg`这张卡的脚本没有被允许调用模型`)
    }
    if (!model) throw new Error(msg`这里调用不了模型`)
    const now = Date.now()
    const times = (modelCalls.get(owner.key) ?? []).filter(at => now - at < 60_000)
    if (times.length >= MODEL_PER_MINUTE || (active.modelCalls = (active.modelCalls ?? 0) + 1) > MODEL_PER_EVENT) throw new Error(msg`调用模型太频繁`)
    modelCalls.set(owner.key, [...times, now])
    return model(active.chat, { plugin: script.pluginId, raw: data?.raw === true, config: data?.config ?? {} }, active.signal)
  }

  /** What the player lets an owner's scripts call the model: a card's in 检查这张卡, a preset's or the global ones' in their 脚本权限. @param {Owner} owner @param {string} [name] @param {string | null} [pluginId] */
  async function mayCallModel(owner, name = '', pluginId = null) {
    // A plugin's scripts by the plugin's answer, kept by its id (the reviewer's 6 on 51e5c05: by its name, a script of
    // that name shared it); a global script by its own: one allowed does not make the others allowed.
    if (owner.kind === 'global' && pluginId) return pluginPermissionOf(await store.getGlobalScripts(), pluginId).generate === 'allow'
    if (owner.kind === 'global') return globalPermissionOf(await store.getGlobalScripts(), name).generate === 'allow'
    if (owner.kind === 'preset') return presetPermissions(await store.getPreset(owner.id).catch(() => null)).generate === 'allow'
    return (await permissions(owner.id)).model
  }

  /** A script's name in the error log: a preset's says whose it is. */
  const logName = (/** @type {Owner} */ owner, /** @type {string} */ name) => (owner.kind === 'global' ? `${name}（全局脚本）` : owner.kind === 'preset' ? `${name}（预设「${owner.name}」）` : name)

  /** What a sandbox was opened from: another text or other shipped variables, and it is opened again. */
  const signOf = (/** @type {HookScript} */ s) => `${s.name}:${s.key ?? ''}:${s.keptAs ?? ''}:${s.content.length}:${hash(s.content)}:${s.data ? hash(JSON.stringify(s.data)) : ''}`

  /** A call's failure as the sandbox hears it: its words, and which it is when a plugin may not do it (`error.code`). */
  const failed = (/** @type {any} */ error) => ({ error: String(error?.message ?? error).slice(0, 300), ...(typeof error?.hostCode === 'string' ? { code: error.hostCode } : {}) })

  /** @param {Owner} owner @param {HookScript[]} scripts @param {string} sign */
  function open(owner, scripts, sign) {
    const runtime = sandboxEngine().newRuntime()
    runtime.setMemoryLimit(MEMORY_LIMIT)
    runtime.setMaxStackSize(1024 * 1024)
    runtime.setModuleLoader(loadModule, resolveModule)
    // `queue`: the card's events, one after another (two chats of the card share its sandbox). `pending`: calls the server answers later.
    /** @type {Sandbox} */
    const box = { owner, sign, runtime, scripts: [], timer: null, active: null, queue: Promise.resolve(), pending: new Set(), books: scripts.some(s => /Worldbook|Lorebook/.test(s.content)), regexes: scripts.some(s => /TavernRegex/.test(s.content)) }
    for (const source of scripts) {
      const vm = runtime.newContext()
      // A plugin's script: what its plugin may do (a Set), and the plugin's name; null for any other.
      /** @type {BoxScript} */
      const script = { name: source.name, key: source.key ?? source.name, keptAs: source.keptAs ?? source.name, data: source.data ?? {}, vm, broken: false, listens: new Set(), allowed: Array.isArray(source.allowed) ? new Set(source.allowed) : null, off: new Set(source.off ?? []), plugin: source.pluginName ?? null, pluginId: source.plugin ? String(source.plugin) : null }
      box.scripts.push(script)
      try {
        const fn = vm.newFunction('__host', (opHandle, dataHandle) => {
          let answer
          try {
            answer = { value: hostCall(box, script, vm.getString(opHandle), JSON.parse(vm.getString(dataHandle) || 'null')) }
          } catch (error) {
            answer = failed(error)
          }
          return vm.newString(JSON.stringify(answer ?? null))
        })
        vm.setProp(vm.global, '__host', fn)
        fn.dispose()
        const later = vm.newFunction('__hostAsync', (opHandle, dataHandle) => {
          const deferred = vm.newPromise()
          const op = vm.getString(opHandle)
          const data = JSON.parse(vm.getString(dataHandle) || 'null')
          const job = Promise.resolve()
            .then(() => hostLaterCall(box, script, op, data))
            .then(value => ({ value }), failed)
            .then(answer => {
              // The sandbox may have gone meanwhile (closed, or the script cut off).
              if (!deferred.alive) return
              const text = vm.newString(JSON.stringify(answer ?? null))
              deferred.resolve(text)
              text.dispose()
            })
            .catch(() => {})
            .finally(() => box.pending.delete(job))
          box.pending.add(job)
          return deferred.handle
        })
        vm.setProp(vm.global, '__hostAsync', later)
        later.dispose()
        const name = vm.newString(source.name)
        vm.setProp(vm.global, '__scriptName', name)
        name.dispose()
        runtime.setInterruptHandler(shouldInterruptAfterDeadline(Date.now() + LOAD_MS))
        evaluate(vm, PRELUDE).dispose()
        evaluate(vm, "import { runScript } from 'virtual:stscript'; globalThis.__runScript = runScript", { file: 'stscript.mjs', type: 'module' }).dispose()
        const loaded = evaluate(vm, source.content, { file: `${source.name}.mjs`, type: 'module' })
        // Scripts set up in `$(fn)` and after awaiting waitGlobalInitialized: that runs now.
        settle(vm, runtime, () => false)
        // A module that could not load (an import from the web) rejects its promise rather than throwing.
        const outcome = vm.getPromiseState(loaded)
        loaded.dispose()
        if (outcome.type === 'rejected') {
          const error = vm.dump(outcome.error)
          outcome.error.dispose()
          throw new Error(String(error?.message ?? error).slice(0, 300))
        }
        if (outcome.type === 'fulfilled' && !outcome.notAPromise) outcome.value.dispose()
        script.listens = new Set(evalJson(vm, '__listening()'))
        // What it logged setting up has no chat to go on (a book not found yet): not worth the error log.
        evalJson(vm, '__errors()')
      } catch (error) {
        script.broken = true
        report(logName(owner, source.name), String(/** @type {Error} */ (error)?.message ?? error))
      }
    }
    return box
  }

  /** The card's sandbox, opened when it has scripts that run here; null for a card without (nearly all). @param {Card} card */
  async function sandboxOf(card) {
    // 脚本 off (the card's ⋯, or a malicious 下架 from the workshop), or held by the workshop for now (from 深渊区 while it
    // is not open, 18+ with 成人内容 off: useHeld): none of its scripts runs here.
    if (card?.scriptsOff === true || (card && (await isHeld(card.id)))) {
      close(card.id)
      return null
    }
    const scripts = await scriptsOf(card)
    if (!scripts.length) {
      close(card?.id)
      return null
    }
    const sign = scripts.map(signOf).join('|')
    /** @type {Sandbox | null | undefined} */
    let box = sandboxes.get(card.id)
    if (box && box.sign !== sign) {
      close(card.id)
      box = null
    }
    if (!box) box = open({ key: card.id, kind: 'card', id: card.id, name: card.name ?? '', prefix: '' }, scripts, sign)
    keepWarm(card.id, box)
    return box
  }

  // ─── A preset's scripts ───
  // What was read of a preset's scripts file, by preset: { sign, hooks, buttons } (read again when the file or a switch changes).
  /** @type {Map<string, { sign: string, hooks: HookScript[], buttons: ScriptButtons }>} */
  const presetLists = new Map()

  /**
   * A preset's scripts as the player switched them: { preset, hooks, buttons }; null for one without any that
   * `wanted(item)` (its list's entries) picks, read from nothing.
   * @param {string | null | undefined} presetId
   * @param {(item: HelperItem) => boolean} wanted
   */
  async function presetScripts(presetId, wanted) {
    if (!presetId) return null
    /** @type {ImportedPreset | null} */
    const preset = await store.getPreset(presetId).catch(() => null)
    if (!preset?.helperSaved || !Array.isArray(preset.helperList) || !preset.helperList.some(item => item.on && wanted(item))) return null
    const sign = `${await store.presetScriptsSign(presetId)}|${preset.helperList.map(item => (item.on ? 1 : 0)).join('')}`
    const kept = presetLists.get(presetId)
    if (kept?.sign === sign) return { preset, ...kept }
    const scripts = scriptsAsSwitched(preset, await store.getPresetScripts(presetId))
    const value = { sign, hooks: hookScriptsFrom(scripts), buttons: buttonsFromScripts(scripts) }
    presetLists.set(presetId, value)
    return { preset, ...value }
  }

  /** The sandbox of the preset `chat` uses, when it has scripts that run here; null otherwise (nearly always). @param {Chat | null | undefined} chat */
  async function presetSandbox(chat) {
    const id = typeof chat?.presetId === 'string' ? chat.presetId : ''
    const key = `preset:${id}`
    const found = await presetScripts(id, item => item.kind === 'hooks')
    if (!found?.hooks.length) {
      if (id) close(key)
      return null
    }
    const sign = found.hooks.map(signOf).join('|')
    /** @type {Sandbox | null | undefined} */
    let box = sandboxes.get(key)
    if (box && box.sign !== sign) {
      close(key)
      box = null
    }
    if (!box) box = open({ key, kind: 'preset', id, name: found.preset.name ?? '', prefix: `${key}/` }, found.hooks, sign)
    // Renamed since: its notes say the name the player sees.
    box.owner.name = found.preset.name ?? box.owner.name
    keepWarm(key, box)
    return box
  }

  // ─── The player's own scripts (全局脚本) ───
  // What was read of their text: { sign, hooks, buttons } (read again when it or a switch changes).
  /** @type {{ sign: string, hooks: HookScript[], buttons: ScriptButtons } | null} */
  let globalRead = null

  /** The global scripts as the player switched them: { hooks, buttons }; null when none on is one `wanted` picks. @param {(item: HelperItem) => boolean} wanted */
  async function globalScripts(wanted) {
    const meta = await store.getGlobalScripts()
    if (!meta.helperList.some(item => item.on && wanted(item))) return null
    const sign = `${await store.globalScriptsSign()}|${meta.helperList.map(item => (item.on ? 1 : 0)).join('')}`
    const plugins = pluginsNow(meta)
    const pluginSign = JSON.stringify(plugins.map(plugin => [plugin.id, plugin.name, plugin.uses, plugin.off]))
    if (globalRead?.sign !== `${sign}|${pluginSign}`) {
      const scripts = scriptsAsSwitched(meta, await store.getGlobalScriptTexts())
      const byId = new Map(plugins.map(plugin => [plugin.id, plugin]))
      // A plugin's scripts carry what it may do (and a plugin since gone, nothing).
      const ofPlugin = (/** @type {{ plugin?: string }} */ script) => (script.plugin ? { allowed: byId.get(script.plugin)?.uses ?? [], off: byId.get(script.plugin)?.off ?? [], pluginName: byId.get(script.plugin)?.name ?? script.plugin } : {})
      const buttons = buttonsFromScripts(scripts)
      // A plugin that did not declare buttons, or has them turned off, shows none.
      buttons.server = buttons.server.filter(button => {
        const script = scripts.find(one => one.name === button.script)
        return !script?.plugin || byId.get(script.plugin)?.uses.includes('buttons')
      })
      globalRead = { sign: `${sign}|${pluginSign}`, hooks: hookScriptsFrom(scripts).map(hook => ({ ...hook, ...ofPlugin(hook) })), buttons }
    }
    return globalRead
  }

  /** Their sandbox, when some of them run here; null otherwise (nearly always). */
  async function globalSandbox() {
    const key = 'global'
    const found = await globalScripts(item => item.kind === 'hooks')
    if (!found?.hooks.length) {
      close(key)
      return null
    }
    const sign = found.hooks.map(s => `${signOf(s)}:${s.allowed ? `${s.allowed.join(',')}-${(s.off ?? []).join(',')}` : '*'}`).join('|')
    /** @type {Sandbox | null | undefined} */
    let box = sandboxes.get(key)
    if (box && box.sign !== sign) {
      close(key)
      box = null
    }
    // Its storage under a prefix no card's or preset's script name makes (a card's are its names as they are: one
    // named 「global/…」 reached the global scripts').
    if (!box) box = open({ key, kind: 'global', id: key, name: '', prefix: `\u0000${key}/` }, found.hooks, sign)
    keepWarm(key, box)
    return box
  }

  /**
   * The scripts that run on the page for a chat now, as `${owner}\u0000${name}` (declaredKey): the owner as a frame
   * has it (web/card-scripts.js): the card's id, preset:<id>, global:<name>, plugin:<id>.
   * @param {Card} card
   * @param {Chat | null | undefined} chat
   */
  async function pageScriptKeys(card, chat) {
    /** @type {Set<string>} */
    const keys = new Set()
    for (const item of (await buttonsOf(card)).page) keys.add(`${card.id}\u0000${item.name}`)
    if (chat?.presetId) for (const item of (await presetScripts(chat.presetId, mayHaveButtons))?.buttons?.page ?? []) keys.add(`preset:${chat.presetId}\u0000${item.name}`)
    for (const item of (await globalScripts(mayHaveButtons))?.buttons?.page ?? []) keys.add(`${item.plugin ? `plugin:${item.plugin}` : `global:${item.name}`}\u0000${item.name}`)
    return keys
  }

  /**
   * The sandboxes an event of `chat` goes to, in order: the global scripts', its preset's, then its card's (`only`:
   * one kind of them).
   * @param {Card} card @param {Chat | null | undefined} chat @param {string | null} [only]
   * @returns {Promise<Sandbox[]>}
   */
  async function boxesFor(card, chat, only = null) {
    const global = only && only !== 'global' ? null : await globalSandbox()
    const preset = only && only !== 'preset' ? null : await presetSandbox(chat)
    const own = only && only !== 'card' ? null : await sandboxOf(card)
    return /** @type {Sandbox[]} */ ([global, preset, own].filter(Boolean))
  }

  /**
   * `type` to each sandbox's scripts in turn: what the preset's make of the variables and the arguments, the card's
   * see. → { args, current } of the last that listened, or null when none did.
   * @param {Sandbox[]} boxes
   * @param {string} type
   * @param {any[]} args
   * @param {EventContext} ctx
   */
  async function fireAll(boxes, type, args, ctx) {
    /** @type {{ args: any[], current: MvuData } | null} */
    let result = null
    for (const box of boxes) {
      const fired = await fire(box, type, result ? result.args : args, result ? { ...ctx, current: result.current } : ctx)
      if (fired) result = fired
    }
    return result
  }

  const hears = scriptHears
  const anyListens = (/** @type {Sandbox[]} */ boxes, /** @type {string[]} */ types) => boxes.some(box => box.scripts.some(script => types.some(type => hears(script, type))))

  // ─── Firing an event ───
  /** The latest floors as a script sees them; the last is the floor being written, with `current` as its variables. @param {Chat} chat @param {Floor[]} path @param {string | undefined} text */
  function floorsOf(chat, path, text) {
    const names = chat.names ?? { user: '', char: '' }
    const nodes = path.slice(-FLOORS)
    const offset = path.length - nodes.length
    return nodes.map((node, i) => ({
      message_id: offset + i,
      role: node.role === 'user' ? 'user' : 'assistant',
      name: node.role === 'user' ? names.user : names.char,
      message: i === nodes.length - 1 && text !== undefined ? text : String(node.display ?? node.text ?? ''),
      data: offset + i >= path.length - FLOORS_WITH_DATA ? mvuData(node.state ?? {}) : {},
      // 显示思考过程: the model's own thinking before the reply (extra.reasoning, as SillyTavern keeps it).
      ...(node.reasoning ? { reasoning: node.reasoning } : {}),
      // 隐藏这一轮 / 隐藏楼层: on the reply, and the player's line before it goes with it.
      ...((node.role === 'user' ? path[offset + i + 1]?.hidden : node.hidden) ? { hidden: true } : {}),
    }))
  }

  /**
   * `type` to every script of the card listening for it, one after another (what one changes, the next sees).
   * @param {Sandbox} box
   * @param {string} type
   * @param {any[]} args
   * @param {EventContext} ctx - { card, chat, current: MVU data of the latest floor, path: the floors (the last the latest), text?:
   *   the latest floor's text, currentAt: 0 or 'variables' when the event's arguments hold the latest floor's variables }
   * @returns {Promise<{ args: any[], current: MvuData } | null>} { args, current } or null when no script listens.
   */
  function fire(box, type, args, ctx) {
    if (!box.scripts.some(script => hears(script, type))) return Promise.resolve(null)
    const run = box.queue.then(() => fireNow(box, type, args, ctx))
    box.queue = run.catch(() => {})
    return run
  }

  /** @param {Sandbox} box @param {string} type @param {any[]} args @param {EventContext} ctx @returns {Promise<{ args: any[], current: MvuData } | null>} */
  async function fireNow(box, type, args, ctx) {
    const listening = box.scripts.filter(script => hears(script, type))
    if (!listening.length) return null
    const { card, chat } = ctx
    const settings = await store.getSettings()
    const books = box.books ? await bookBases(card, chat, settings) : null
    const chats = await import('./chats.mjs')
    const regexes = box.regexes ? await chats.chatRegexes(store, chat) : null
    // The plugins from the workshop: only what they write is held (第九次复核 X3).
    const prints = await chats.workshopPluginPrints()
    /** @type {Set<string>} */
    const globalsBy = new Set()
    // Every plugin from the workshop that wrote here, kept with its file (第十次复核 Y2): what it wrote stays held once
    // it is uninstalled, and can still be trusted by that file.
    /** @type {Set<string>} */
    const writers = new Set()
    // 读剧情存档和记忆簿 (plans/56): what a plugin with `system` reads here, of the floors as this event has them.
    const reads = listening.some(script => script.allowed?.has('system')) ? { path: ctx.path ?? [], ref: chat.model || settings.model, settings, learned: await store.getModelContext().catch(() => ({})) } : null
    box.active = { card, chat, books, regexes, prints, writers, reads, notes: ctx.notes ?? [], settling: ctx.settling === true, prefix: false, changed: false, signal: ctx.signal ?? new AbortController().signal }
    // A preset's scripts keep theirs apart from the card's of the same name.
    const storeKey = (/** @type {string} */ name) => `${box.owner.prefix}${name}`
    // A plugin's script keeps its under its plugin's id, never under its name alone: a script of the player's named so
    // after the plugin is gone does not find it (the reviewer's 2 on the release-p0 merge). Its keys start with a NUL
    // no script's name has (preset-scripts.mjs keptScripts), so no script of the player's (one named 「plugin/…」 say)
    // meets them. What it kept under its name before is taken the first time it runs here, and moved. A plugin renamed
    // since goes on under its first name (`keptAs`), in both places.
    const pluginSpace = `${box.owner.prefix}\u0000plugin/`
    const keyOf = (/** @type {BoxScript} */ script) => (script.pluginId ? `${pluginSpace}${script.pluginId}/${script.key}` : storeKey(script.key))
    const storageOf = (/** @type {BoxScript} */ script) => structuredClone(chat.scriptStorage?.[keyOf(script)] ?? (script.pluginId ? chat.scriptStorage?.[storeKey(script.keptAs)] : undefined) ?? { local: {}, vars: script.data })
    // What plugins no longer here kept on this chat goes before any script reads (uninstalled: their storage with them),
    // and what one uninstalled lately kept under its name before, unless a script of the player's has that name now.
    if (box.owner.kind === 'global' && chat.scriptStorage && Object.keys(chat.scriptStorage).length) {
      const meta = await store.getGlobalScripts()
      const here = new Set(pluginsOf(meta).map(plugin => String(plugin.id)))
      const gone = gonePluginsOf(meta)
      const names = new Set(meta.helperList.map(item => item.name))
      const first = pluginsOf(meta).filter(plugin => plugin.keyName).map(plugin => `${plugin.keyName}/`)
      const kept = Object.fromEntries(Object.entries(chat.scriptStorage).filter(([key]) => {
        if (key.startsWith(pluginSpace)) return here.has(key.slice(pluginSpace.length).split('/')[0])
        const name = key.startsWith(box.owner.prefix) ? key.slice(box.owner.prefix.length) : ''
        return !(gone.some(one => name.startsWith(`${one.name}/`)) && !names.has(name) && !first.some(prefix => name.startsWith(prefix)))
      }))
      if (Object.keys(kept).length !== Object.keys(chat.scriptStorage).length) chat.scriptStorage = kept
    }
    let current = ctx.current
    let chatVars = structuredClone(chat.frameVars ?? {})
    let globalVars = structuredClone(settings.globalVars ?? {})
    const before = { chatVars: JSON.stringify(chatVars), globalVars: JSON.stringify(globalVars) }
    const messages = floorsOf(chat, ctx.path, ctx.text)
    const lastId = messages.at(-1)?.message_id ?? 0
    const names = chat.names ?? { user: '', char: '' }
    const cardVars = await variablesOf(card)
    const bookList = books ? bookNames(books.all, card, settings.globalBookIds ?? [], /** @type {any} */ (chat)) : { own: '', mounted: [], global: [], chat: [], bound: '' }
    box.active.bookList = bookList
    try {
      for (const script of listening) {
        const { vm } = script
        const payload = vm.newString(JSON.stringify({ type, args, currentAt: ctx.currentAt ?? null, current, messages, lastId, chatVars, globalVars, cardVars, storage: storageOf(script), names, books: bookList, chatId: chat.id ?? '' }))
        vm.setProp(vm.global, '__payload', payload)
        payload.dispose()
        try {
          box.runtime.setInterruptHandler(shouldInterruptAfterDeadline(Date.now() + FIRE_MS))
          evaluate(vm, '__fire()').dispose()
          const done = await settleWaiting(vm, box.runtime, box, () => evalJson(vm, 'typeof __result === "string"'))
          if (!done) throw new Error('事件处理没有结束（在等联网或别的这里没有的东西）')
          const out = evalJson(vm, '__result')
          // What it listens for now: a listener put on while an event ran (after a button, say) hears the next ones.
          script.listens = new Set(out.listens)
          // A plugin that did not declare 改变量 changes none: what it changed is dropped, and the log says so. Nor does one
          // with it turned off: dropped, and said nowhere.
          const same = (/** @type {unknown} */ a, /** @type {unknown} */ b) => JSON.stringify(a) === JSON.stringify(b)
          const varsHeld = script.allowed && !script.allowed.has('vars') && !(same(out.args, args) && same(out.current, current) && same(out.chatVars, chatVars) && same(out.globalVars, globalVars))
          if (varsHeld) {
            if (!script.off.has('vars')) {
              const text = msg`插件「${script.plugin}」没有声明「${abilityName('vars')}」，脚本「${script.name}」改的变量没有保存`
              box.active.notes.push({ script: script.name, level: 'warning', text })
              report(logName(box.owner, script.name), text)
            }
          } else {
            // A plugin that changed them: kept on the chat (专门复核 W1; its pages are held until the player trusts it).
            const wrote = !(same(out.args, args) && same(out.current, current) && same(out.chatVars, chatVars) && same(out.globalVars, globalVars))
            const by = script.pluginId && prints.has(script.pluginId) ? writerOf(`plugin:${script.pluginId}`) : null
            if (wrote && by) {
              chat.pluginVars = [...new Set([...(chat.pluginVars ?? []), by])].slice(-20)
              writers.add(by)
            }
            // The app's global variables: every chat may show them, so it is kept app-wide, not on this chat (第九次复核 X2).
            if (by && !same(out.globalVars, globalVars)) globalsBy.add(by)
            args = out.args
            current = out.current
            chatVars = out.chatVars
            globalVars = out.globalVars
          }
          if (JSON.stringify(out.storage) !== JSON.stringify(storageOf(script)) || (script.pluginId && chat.scriptStorage?.[storeKey(script.keptAs)] !== undefined)) {
            const next = { ...(chat.scriptStorage ?? {}), [keyOf(script)]: out.storage }
            // A plugin's, under its name from before: moved, not kept twice.
            if (script.pluginId) delete next[storeKey(script.keptAs)]
            if (JSON.stringify(next).length <= STORAGE_MAX) chat.scriptStorage = next
            // Not kept: said in 错误日志, not dropped without a word (the plugin guide's finding, 2026-12-06).
            else report(logName(box.owner, script.name), msg`脚本存的东西超过这个对话的上限（${Math.round(STORAGE_MAX / 1000)} 千字），这次没存进去`)
          }
          if (out.errors.length) report(logName(box.owner, script.name), out.errors.join('；'))
        } catch (error) {
          // Past its time or its memory: what it holds may be half-changed, so it does not run again this time.
          script.broken = true
          report(logName(box.owner, script.name), String(/** @type {Error} */ (error)?.message ?? error))
        }
      }
    } finally {
      const active = box.active
      box.active = null
      if (JSON.stringify(chatVars) !== before.chatVars && JSON.stringify(chatVars).length <= 200_000) chat.frameVars = chatVars
      // Over those saved now: a page, or another chat's turn, may have saved some since they were read (a script waits on the model).
      if (JSON.stringify(globalVars) !== before.globalVars) await store.updateSettings(saved => ({ globalVars: mergeChange(settings.globalVars ?? {}, globalVars, saved.globalVars ?? {}) })).catch(() => {})
      for (const by of new Set([...writers, ...globalsBy])) await chats.workshopWriter(store, by, { globals: globalsBy.has(by), prints })
      if (active.prefix) ctx.onPrefix?.()
    }
    return { args, current }
  }

  /** The chat's books as saved (writes are this chat's changes against them) and as it uses them. @param {Card} card @param {Chat} chat @param {any} settings */
  async function bookBases(card, chat, settings) {
    const { booksForCard } = await import('./chats.mjs')
    const base = [...await booksForCard(store, card, settings), ...chatBooks(chat)]
    return { base, all: withChatChanges(base, chat) }
  }

  // ─── What the app asks ───
  /** @param {Chat} chat */
  async function prefixRebuilt(chat) {
    const { rebuildPrompt } = await import('./chats.mjs')
    await rebuildPrompt(store, chat)
  }

  // ─── What the player lets a card's scripts do (检查这张卡): { [cardId]: { model } } ───
  const permissionFile = path.join(store.dirs.root, 'script-permissions.json')
  /** @returns {Promise<Record<string, any>>} */
  async function readPermissions() {
    const value = await readFile(permissionFile, 'utf8').then(JSON.parse).catch(() => ({}))
    return isObject(value) ? value : {}
  }
  /** @param {string} cardId */
  async function permissions(cardId) {
    const all = await readPermissions()
    return { model: all[cardId]?.model === true }
  }

  return {
    scriptsOf,
    buttonsOf,
    anchorsOf,
    variablesOf,
    remember,
    permissions,
    /** Lets (or stops) a card's scripts calling the model. → its permissions. @param {string} cardId @param {{ model?: boolean }} allow */
    async permit(cardId, { model: allowed }) {
      const all = await readPermissions()
      if (allowed) all[cardId] = { ...(all[cardId] ?? {}), model: true }
      else delete all[cardId]
      await writeFile(permissionFile, JSON.stringify(all))
      return permissions(cardId)
    },
    /** The engine's model call for scripts (engine.mjs generateFor). @param {ModelCall} fn */
    useModel(fn) {
      model = fn
    },
    /** Whether a card's scripts are held by the workshop now: cardId → promise of a boolean (http.mjs). @param {HeldBy} fn */
    useHeld(fn) {
      heldBy = fn
    },
    close,
    closeAll: () => [...sandboxes.keys()].forEach(close),

    /** A preset's scripts with buttons of their own, as buttonsOf has a card's (read again when its file or a switch changes). @param {string} presetId */
    async presetButtonsOf(presetId) {
      const found = await presetScripts(presetId, mayHaveButtons)
      return found?.buttons ?? { page: [], server: [] }
    },

    /** The global scripts with buttons of their own, or that run on the page, as presetButtonsOf has a preset's. */
    async globalButtonsOf() {
      const found = await globalScripts(mayHaveButtons)
      return found?.buttons ?? { page: [], server: [] }
    },

    /** The global scripts changed: their sandbox closes, and their text is read again. */
    forgetGlobal() {
      close('global')
      globalRead = null
    },

    /** A preset changed or gone: its sandbox closes, and what was read of it is read again. @param {string} presetId */
    forgetPreset(presetId) {
      close(`preset:${presetId}`)
      presetLists.delete(presetId)
    },

    /** Whether the scripts of the chat's card or preset listen for `type` (a card frame's own event worth sending to the server). @param {Card} card @param {string} type @param {Chat | null} [chat] */
    async listens(card, type, chat = null) {
      return anyListens(await boxesFor(card, chat), [type])
    },

    /** The own event names (none of SillyTavern's or MVU's) the scripts of the card, and of `chat`'s preset, listen for. @param {Card} card @param {Chat | null} [chat] */
    async ownEvents(card, chat = null) {
      const boxes = await boxesFor(card, chat)
      const names = boxes.flatMap(box => box.scripts.filter(script => !script.broken).flatMap(script => [...script.listens]))
      return [...new Set(names)].filter(type => !isHostEvent(type))
    },

    /**
     * A new chat's opening state through VARIABLE_INITIALIZED. → the state, the same one when nothing listens.
     * @param {Card} card
     * @param {Chat} chat - the chat being made (its scripts' storage, chat variables and book changes land on it).
     * @param {StateTree} state
     */
    async initialized(card, chat, state) {
      const boxes = await boxesFor(card, chat)
      if (!boxes.length) return state
      const current = mvuData(state)
      let prefix = false
      const fired = await fireAll(boxes, MVU_EVENTS.VARIABLE_INITIALIZED, [current, 0], { card, chat, current, path: [{ role: 'assistant', text: chat.nodes?.root?.text ?? '', state }], currentAt: 0, onPrefix: () => (prefix = true) })
      if (prefix) await prefixRebuilt(chat)
      return fired ? stateOf(fired.current, state) : state
    },

    /**
     * A reply's update blocks with the card's scripts around them, as MVU runs them; null for a card without scripts
     * that run here (the caller applies the updates as it always has).
     * @param {Card} card
     * @param {Chat} chat
     * @param {{ before: StateTree, text: string, path: Floor[], received?: boolean, reasoning?: string }} options - { before: the state the reply starts from, text: the reply, path: the floors before it (the
     *   player's message last; deleted ones left out, as the page numbers them),
     *   received: also MESSAGE_RECEIVED and GENERATION_ENDED (a new reply, not a refill), reasoning: the reply's own
     *   thinking as it is kept (显示思考过程), its extra.reasoning }
     * @returns {Promise<{ state: StateTree, changes: any[], unread: any, notes: Note[] } | null>} { state, changes, unread, notes }
     */
    async update(card, chat, { before, text, path, received = false, reasoning = '' }) {
      const boxes = await boxesFor(card, chat)
      if (!boxes.length) return null
      /** @type {Note[]} */
      const notes = []
      let prefix = false
      const read = readUpdates(before, text)
      const floors = [...path, { role: 'assistant', text, state: read.state, ...(reasoning ? { reasoning } : {}) }]
      // settling: the turn's prompt has gone out already, so what they inject now is for the next (injections.mjs).
      const ctx = { card, chat, path: floors, text, notes, settling: received, onPrefix: () => (prefix = true) }
      let current = mvuData(read.state)
      const step = async (/** @type {string} */ type, /** @type {any[]} */ args, /** @type {EventContext['currentAt']} */ currentAt) => {
        const fired = await fireAll(boxes, type, args, { ...ctx, current, currentAt })
        if (fired) current = fired.current
        return fired
      }
      await step(MVU_EVENTS.VARIABLE_UPDATE_STARTED, [current, false], 0)
      // The commands as MVU hands them over; one a script left as it was runs exactly as read.
      const parsed = await step(MVU_EVENTS.COMMAND_PARSED, [current, read.commands.map(c => ({ ...c })), text], 0)
      let commands = read.commands
      if (parsed && Array.isArray(parsed.args?.[1])) {
        const unused = read.commands.map(command => ({ command, key: JSON.stringify([command.type, command.args]) }))
        commands = parsed.args[1].filter(isObject).map((/** @type {any} */ command) => {
          const at = unused.findIndex(item => item.key === JSON.stringify([command.type, command.args]))
          return at >= 0 ? unused.splice(at, 1)[0].command : command
        })
      }
      const startState = stateOf(current, read.state)
      const applied = applyCommands(startState, commands)
      const old = mvuData(startState)
      current = mvuData(applied.state)
      await step(MVU_EVENTS.VARIABLE_UPDATE_ENDED, [current, old], 0)
      await step(MVU_EVENTS.BEFORE_MESSAGE_UPDATE, [{ variables: current, message_content: text }], 'variables')
      if (received) {
        const id = floors.length - 1
        await step(TAVERN_EVENTS.MESSAGE_RECEIVED, [id, 'normal'], null)
        await step(TAVERN_EVENTS.GENERATION_ENDED, [id], null)
      }
      if (prefix) await prefixRebuilt(chat)
      const state = stateOf(current, applied.state)
      return { state, changes: [...new Set([...read.changes, ...applied.changes])], unread: read.unread, notes }
    },

    /**
     * `text` (a turn's message) with the macros the card's scripts registered (registerMacroLike) put in; the same text
     * for a card whose scripts have none.
     * @param {Card} card
     * @param {string} text
     * @param {MacroCall} [context] - { role, messageId } as the macros' callbacks get it; `chat`, whose preset's scripts' go first.
     */
    async applyMacros(card, text, context = {}) {
      let out = text
      for (const box of await boxesFor(card, context.chat ?? null)) out = await macrosOf(box, out, context)
      // 声明式的脚本宏 (plans/58 第 1.5 节): the ones the page's scripts declared, of the scripts still on.
      const declared = context.chat?.scriptMacros
      if (Array.isArray(declared) && declared.length && String(out).includes('{{')) {
        const live = await pageScriptKeys(card, context.chat)
        const vars = context.variables ?? {}
        const read = (/** @type {string} */ path) => replaceVariableMacros(`{{getvar::${path}}}`, vars.state ?? {}, { local: vars.local ?? null, global: vars.global ?? null })
        // Those of a plugin whose 给模型加指示 is off wait on the chat till it is on again.
        const held = new Set(pluginsNow(await store.getGlobalScripts()).filter(plugin => plugin.off?.includes('inject')).map(plugin => `plugin:${plugin.id}`))
        out = applyDeclared(out, declared.filter(macro => live.has(declaredKey(macro)) && !held.has(macro.owner)), /** @type {any} */ (read))
      }
      return out
    },

    pageScriptKeys,

    /**
     * A new turn about to be put together (SillyTavern's MESSAGE_SENT, GENERATION_STARTED and GENERATION_AFTER_COMMANDS,
     * in that order): scripts inject prompts for it, set variables it starts from, change the chat's books.
     * @param {Card} card
     * @param {Chat} chat
     * @param {Floor[]} path - the floors up to the player's message (the last).
     * @returns {Promise<{ state: StateTree | null, notes: Note[] }>} { state, notes }: `state` the variables the turn starts from when a script changed them, else null.
     */
    async turnStarting(card, chat, path) {
      const boxes = await boxesFor(card, chat)
      const types = [TAVERN_EVENTS.MESSAGE_SENT, TAVERN_EVENTS.GENERATION_STARTED, TAVERN_EVENTS.GENERATION_AFTER_COMMANDS]
      if (!anyListens(boxes, types)) return { state: null, notes: [] }
      /** @type {Note[]} */
      const notes = []
      let prefix = false
      const start = path.at(-1)?.state ?? {}
      let current = mvuData(start)
      const ctx = { card, chat, path, notes, onPrefix: () => (prefix = true) }
      const sent = path.length - 1
      for (const [type, args] of /** @type {[string, any[]][]} */ ([[types[0], [sent]], [types[1], ['normal', {}, false]], [types[2], ['normal', {}, false]]])) {
        const fired = await fireAll(boxes, type, args, { ...ctx, current })
        if (fired) current = fired.current
      }
      if (prefix) await prefixRebuilt(chat)
      const state = stateOf(current, start)
      return { state: JSON.stringify(state) === JSON.stringify(start) ? null : state, notes }
    },

    /**
     * A card frame's own event (web/compat.js eventEmit with a name of the card's), or a script button's press, to the
     * scripts listening, with the latest floor's variables. → { handled, state, notes }: `state` the latest floor's
     * after it (unchanged: null).
     * @param {Card} card
     * @param {Chat} chat
     * @param {string} type
     * @param {unknown} args
     * @param {Floor[]} path - the chat's floors, the latest last.
     * @param {string | null} [only] - 'card', 'preset' or 'global': a button's press reaches only the scripts of the one it belongs to.
     * @returns {Promise<{ handled: boolean, state: StateTree | null, notes: Note[] }>}
     */
    async emit(card, chat, type, args, path, only = null) {
      const boxes = await boxesFor(card, chat, only)
      if (!anyListens(boxes, [type])) return { handled: false, state: null, notes: [] }
      /** @type {Note[]} */
      const notes = []
      let prefix = false
      const latest = path.at(-1)
      const current = mvuData(latest?.state ?? {})
      const fired = await fireAll(boxes, String(type), Array.isArray(args) ? args : [], { card, chat, current, path, notes, onPrefix: () => (prefix = true) })
      if (prefix) await prefixRebuilt(chat)
      const state = fired ? stateOf(fired.current, latest?.state ?? {}) : null
      const changed = state && JSON.stringify(state) !== JSON.stringify(latest?.state ?? {})
      return { handled: Boolean(fired), state: changed ? state : null, notes }
    },
  }

  /**
   * What applyMacros is told of the text; `variables`: the turn's, as it is put together.
   * @typedef {{ role?: string, messageId?: number, chat?: Chat | null, variables?: { state?: StateTree | null, local?: any, global?: any } }} MacroCall
   */
  /** `text` with the macros one sandbox's scripts registered put in, in its queue. @param {Sandbox} box @param {string} text @param {MacroCall} context @returns {Promise<string>} */
  function macrosOf(box, text, context) {
    const run = box.queue.then(() => {
      let out = text
      for (const script of box.scripts) {
        if (script.broken || script.off.has('inject')) continue
        const { vm } = script
        try {
          if (!evalJson(vm, '__macroCount()')) continue
          const payload = vm.newString(JSON.stringify({ text: out, role: context.role ?? 'user', messageId: context.messageId ?? 0, state: context.variables?.state ?? null }))
          vm.setProp(vm.global, '__payload', payload)
          payload.dispose()
          box.runtime.setInterruptHandler(shouldInterruptAfterDeadline(Date.now() + FIRE_MS))
          out = evalJson(vm, '__applyMacros()')
        } catch (error) {
          script.broken = true
          report(logName(box.owner, script.name), String(/** @type {Error} */ (error)?.message ?? error))
        }
      }
      return out
    })
    box.queue = run.catch(() => {})
    return run
  }
}

/** Every character of `text` (FNV-1a, two ways): a script edited anywhere opens its sandbox anew. @param {string} text */
function hash(text) {
  let a = 0x811c9dc5
  let b = 0x01000193
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i)
    a = Math.imul(a ^ c, 0x01000193)
    b = Math.imul(b ^ c, 0x5bd1e995) ^ (b >>> 15)
  }
  return `${(a >>> 0).toString(36)}${(b >>> 0).toString(36)}`
}

// Tavern Helper (酒馆助手) compatibility for card and preset HTML.
//
// SillyTavern runs message HTML in same-origin iframes and hands them its own
// functions. Ours stay sandboxed (opaque origin, see render.js), so the frame
// gets a stand-in instead: the common Tavern Helper globals, storage that does
// not throw, and a `parent` whose `#send_textarea` is our input box. Anything
// that has to touch the app goes through postMessage and is checked here:
// filling or sending the input, toasts, and saving global variables / storage.
// Calling the model, editing messages or reaching the real page is not offered.

import { IFRAME_EVENTS, MVU_EVENTS, TAVERN_EVENTS, olderLorebooks } from './shared/th-api.js'
import { frameData, frameIdb } from './frame-idb.js'
import { FACE_NAMES, frameAssets } from './shared/frame-assets.js'
import { LIBRARY_TESTS } from './shared/frame-libraries.js'
import { matchScene, normalizePlace, placeKeys } from './shared/vn.js'

const STORAGE_KEY = 'agent-tavern:frame-storage'
const VARS_KEY = 'agent-tavern:th-vars'
const MAX_STORED = 1_000_000

// CDN copies of what Tavern Helper preloads into every message frame, loaded
// only when the frame's code looks like it uses them. `always`: also for a
// frame that pulls its page in from elsewhere (REMOTE_PAGE), whose code cannot
// be looked through beforehand.
const ZOD = 'https://testingcf.jsdelivr.net/npm/zod/+esm'

/* Runs inside the frame (serialised with toString). Zod, there before the next script runs: jsDelivr's build of it is
   one module whose only export is the statement at its end, so it runs as a function returning what that names. */
function zodNow(url) {
  if (window.z) return
  try {
    const request = new XMLHttpRequest()
    request.open('GET', url, false)
    request.send()
    if (request.status !== 200) return
    const code = request.responseText
    const at = code.lastIndexOf('export{')
    const end = code.indexOf('}', at)
    if (at < 0 || end < 0) return
    const names = code.slice(at + 7, end).split(',').map(pair => pair.trim().split(/\s+as\s+/)).filter(pair => pair[0])
    const body = `"use strict";${code.slice(0, at)}\nreturn{${names.map(([local, name]) => `${JSON.stringify(name || local)}:${local}`).join(',')}}`
    window.z = new Function(body)()
  } catch (error) {
    console.warn('[酒馆] Zod 没能先载入，等模块载入后再有：', error) // i18n-ignore: for the card's scripts, inside its frame
  }
}

const LIBRARIES = [
  { name: 'jquery', always: true, script: true, tags: ['<script src="https://testingcf.jsdelivr.net/npm/jquery/dist/jquery.min.js"></script>'] },
  {
    name: 'jquery-ui',
    tags: [
      '<script src="https://testingcf.jsdelivr.net/npm/jquery-ui/dist/jquery-ui.min.js"></script>',
      '<link rel="stylesheet" href="https://testingcf.jsdelivr.net/npm/jquery-ui/themes/base/theme.min.css">',
    ],
  },
  { name: 'lodash', always: true, script: true, tags: ['<script src="https://testingcf.jsdelivr.net/npm/lodash/lodash.min.js"></script>'] },
  { name: 'vue', always: true, tags: ['<script src="https://testingcf.jsdelivr.net/npm/vue/dist/vue.global.prod.min.js"></script>'] },
  { name: 'vue-router', tags: ['<script src="https://testingcf.jsdelivr.net/npm/vue-router/dist/vue-router.global.prod.min.js"></script>'] },
  // Zod as Tavern Helper's frames have it, the global `z`: the whole module (a bundled script reads `z.z.object`, a
  // hand-written one `z.object`). There it is there before any of the frame's scripts, and a page's plain script
  // makes its schemas as it loads, before any module has run: so loaded at once (ZOD_NOW), the module only where that failed.
  { name: 'zod', tags: [`<script>(${zodNow})(${JSON.stringify(ZOD)})</script>`, `<script type="module">import * as m from "${ZOD}"; window.z = window.z || m</script>`] },
  // The yaml package's browser build is a module: the global `YAML` set the same way as `z`.
  { name: 'yaml', tags: ['<script type="module">import * as m from "https://testingcf.jsdelivr.net/npm/yaml/+esm"; window.YAML = m.default ?? m</script>'] },
  { name: 'fontawesome', tags: ['<link rel="stylesheet" href="https://testingcf.jsdelivr.net/npm/@fortawesome/fontawesome-free/css/all.min.css">'] },
  { name: 'tailwind', tags: ['<script src="https://cdn.tailwindcss.com"></script>'] },
].map(lib => ({ ...lib, test: LIBRARY_TESTS[lib.name] }))

// 隐私与网络 → 酒馆助手脚本库 (and, in the public builds, not before the notice).
let librariesAllowed = true
export function allowLibraries(on) {
  librariesAllowed = Boolean(on)
}
export const librariesOn = () => librariesAllowed

// A card's UI kept on GitHub or a CDN: $('body').load(url), or fetching a page. The address may sit apart from the
// fetch (a status bar that keeps two CDNs' addresses in a list and fetches each in turn).
const REMOTE_PAGE = /\.load\(\s*["'`]https?:\/\/|fetch\(\s*["'`]https?:\/\/[^"'`]+\.html?\b/
const PAGE_ADDRESS = /["'`]https?:\/\/[^"'`\s]+\.html?(?:[?#][^"'`\s]*)?["'`]/
const FETCHES = /\bfetch\s*\(/
const pullsPage = body => REMOTE_PAGE.test(body) || (FETCHES.test(body) && PAGE_ADDRESS.test(body))

/**
 * `<script>`/`<link>` tags for the libraries a frame body seems to use. A Tavern Helper script's own frame
 * (`script`, web/card-scripts.js) always has jQuery and lodash, as in Tavern Helper: a script bundled with its
 * template takes them as globals without naming them the way the tests look for. `also`: names of more to load
 * (shared/frame-libraries.js), those the card's 卡片界面代码 uses (render.js).
 */
export function libraryTags(body, script = false, also = []) {
  const map = schemaRegistrarMap(body)
  if (!librariesAllowed) return map
  const remote = pullsPage(String(body))
  return map + LIBRARIES.filter(lib => lib.test.test(body) || (remote && lib.always) || (script && lib.script) || also.includes(lib.name)).flatMap(lib => lib.tags).join('')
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

function writeJson(key, value) {
  try {
    const text = JSON.stringify(value)
    if (text.length <= MAX_STORED) localStorage.setItem(key, text)
  } catch {
    // Quota or private mode: frames keep working from memory.
  }
}

/** Saved variables the frames may read: global, plus this preset's and card's. */
export function storedVariables({ presetId, cardId }) {
  const all = readJson(VARS_KEY)
  return { global: all.global ?? {}, preset: all.preset?.[presetId] ?? {}, character: all.character?.[cardId] ?? {} }
}

/**
 * A Tavern Helper script's own variables (getVariables({ type: 'script' })), by its key in web/card-scripts.js
 * (owner/name): as it last saved them in this browser, else as its author shipped them (`seed`, the script's data).
 */
export function storedScriptVariables(key, seed = {}) {
  const kept = readJson(VARS_KEY).script?.[key]
  return kept && typeof kept === 'object' ? kept : seed && typeof seed === 'object' ? seed : {}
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

/**
 * A card's frames' localStorage as kept in this browser: each card its own ({ cards: { [cardId]: { key: value } } }),
 * so one card cannot read what another saved (an API key, say). The map all cards once shared goes to none of them.
 */
export function storedFrameStorage(cardId) {
  const own = readJson(STORAGE_KEY).cards?.[cardId]
  return own && typeof own === 'object' ? own : {}
}

function saveFrameStorage(cardId, key, value) {
  const all = readJson(STORAGE_KEY)
  const own = { ...storedFrameStorage(cardId) }
  if (value === null) delete own[key]
  else own[String(key)] = String(value)
  writeJson(STORAGE_KEY, { ...all, cards: { ...(all.cards ?? {}), [cardId]: own } })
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
  const json = JSON.stringify({ ...ctx, events: { tavern: TAVERN_EVENTS, iframe: IFRAME_EVENTS, mvu: MVU_EVENTS } }).replace(/</g, '\\u003c')
  // IndexedDB's stand-in only for a page that may use it (frame-idb.js USES_INDEXED_DB): most never do.
  return `<script>(${shimMain.toString()})(${json}, ${frameFetch.toString()}, ${olderLorebooks.toString()}, ${indexedDb ? frameIdb.toString() : 'null'}, ${FRAME_ASSETS_SOURCE})<\/script>`
}

// CicaTavern.assetUrl / assetIndex inside a frame (shared/frame-assets.js): finding a picture by name, with the place
// matching the visual novel uses, all serialised with toString() so the frame needs nothing from the page.
export const FRAME_ASSETS_SOURCE = `((index, where) => {
${normalizePlace.toString()}
const placeKeys = ${placeKeys.toString()}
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
        .catch(error => fail(new TypeError(error.message)))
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
        throw new TypeError(refusal.message)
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

/* Runs inside the frame. Self-contained: it is serialised with toString(). `makeFetch` is frameFetch. */
function shimMain(ctx, makeFetch, olderLorebooks, indexedDb, makeAssets) {
  const host = window.parent
  // A form submitted and not stopped by the card's own handler would load its action in the frame, the card's page gone
  // (as in SillyTavern no form ever leaves): the last to hear it, it stops it. One meant for a new window still opens.
  window.addEventListener('submit', event => {
    const form = event.target
    const target = String(event.submitter?.getAttribute?.('formtarget') || form?.getAttribute?.('target') || '').toLowerCase()
    const method = String(event.submitter?.getAttribute?.('formmethod') || form?.getAttribute?.('method') || '').toLowerCase()
    if (!event.defaultPrevented && target !== '_blank' && method !== 'dialog') event.preventDefault()
  })
  const post = (op, args) => host.postMessage({ agentTavernCall: ctx.frame, op, args }, '*')
  // CicaTavern.onSheet: the card's code that hears each change of the player's sheet.
  const sheetListeners = new Set()
  let seq = 0
  const pending = new Map()
  // What our input box holds, kept current by the host (see broadcastInput).
  let draft = String(ctx.input || '')
  const call = (op, args) =>
    new Promise((resolve, reject) => {
      const id = ++seq
      pending.set(id, { resolve, reject })
      host.postMessage({ agentTavernCall: ctx.frame, id, op, args }, '*')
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
        if (options.signal?.aborted) return reject(options.signal.reason)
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
          reject(options.signal.reason)
        })
      })
    }
    const query = async () => ({ held: [...held].map(([name, { mode }]) => ({ name, mode })), pending: waiting.map(({ name, mode }) => ({ name, mode })) })
    Object.defineProperty(navigator, 'locks', { value: { request, query }, configurable: true })
  } catch {}
  window.addEventListener('message', event => {
    if (event.source !== host) return
    const data = event.data
    if (data && typeof data.agentTavernInput === 'string') draft = data.agentTavernInput
    // The chat's state changed (a card saved it, or 编辑状态): the latest floor and the chat variables follow.
    if (data && data.agentTavernState && typeof data.agentTavernState === 'object') {
      ctx.vars.latest = data.agentTavernState.state || {}
      messageVars.set(ctx.lastId, mvuShape(ctx.vars.latest))
      buckets.chat = chatShape()
      eventEmit('mag_variable_update_ended', messageVars.get(ctx.lastId)).catch(() => {})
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
        for (const m of ctx.messages) chat[m.message_id] = { name: m.name, is_user: m.role === 'user', is_system: false, mes: m.message }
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
    // The chat's variables as saved now (another frame, or /setvar from STscript): this frame reads and writes over them.
    if (data && data.agentTavernChatVars && typeof data.agentTavernChatVars === 'object') {
      chatExtras = clone(data.agentTavernChatVars.vars || {})
      buckets.chat = chatShape()
    }
    // One of SillyTavern's events, as the page tells every frame (broadcastEvent): to this frame's listeners.
    if (data && data.agentTavernEvent && typeof data.agentTavernEvent.type === 'string') {
      eventEmit(data.agentTavernEvent.type, ...(Array.isArray(data.agentTavernEvent.args) ? data.agentTavernEvent.args : [])).catch(error => console.error(error))
    }
    // A model call this frame asked for (generate): the text so far, then the end.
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
      else reject(new Error(data.error || '失败')) // i18n-ignore: for the card's scripts, inside its frame
    }
  })
  const unsupported = name => (..._args) => {
    console.warn(`[酒馆] ${name} 在这里不可用`) // i18n-ignore: for the card's scripts, inside its frame
    return Promise.reject(new Error(`酒馆不支持 ${name}`)) // i18n-ignore: for the card's scripts, inside its frame
  }

  // ── Storage: opaque-origin frames throw on localStorage / cookies ──
  function makeStorage(seed, persist) {
    const data = new Map(Object.entries(seed || {}))
    const save = (key, value) => persist && post('storage', { key, value })
    return {
      get length() {
        return data.size
      },
      key: index => [...data.keys()][index] ?? null,
      getItem: key => (data.has(String(key)) ? data.get(String(key)) : null),
      setItem: (key, value) => {
        data.set(String(key), String(value))
        save(String(key), String(value))
      },
      removeItem: key => {
        data.delete(String(key))
        save(String(key), null)
      },
      clear: () => {
        for (const key of data.keys()) save(key, null)
        data.clear()
      },
    }
  }
  for (const [name, seed, persist] of [['localStorage', ctx.storage, true], ['sessionStorage', {}, false]]) {
    try {
      void window[name].length
    } catch {
      try {
        Object.defineProperty(window, name, { value: makeStorage(seed, persist), configurable: true })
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
  const isInUse = name => name === undefined || name === null || name === 'in_use' || (presetInfo && name === presetInfo.loaded)
  const readPreset = name => {
    if (!presetInfo) throw new Error('这个界面读不到预设：只有脚本（酒馆助手脚本库里的）能读') // i18n-ignore: for the card's scripts, inside its frame
    if (!isInUse(name)) throw new Error(`只能读这个对话正在用的预设，读不到「${name}」`) // i18n-ignore: for the card's scripts, inside its frame
    return clone(presetInfo.inUse)
  }
  const writePreset = async (name, preset) => {
    const answer = await call('preset', { name: isInUse(name) ? 'in_use' : String(name), preset: clone(preset) })
    if (answer && answer.info) presetInfo = answer.info
    return Boolean(answer && answer.changed)
  }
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
    is_hidden: false,
    message: m.message,
    data: clone(messageVars.get(m.message_id) || mvuShape(m.state)),
    extra: {},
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
        // The opening of a chat nobody has played yet has the card's other openings as its swipes (setChatMessage below).
        const swipes = m.message_id === 0 && ctx.openings > 1 ? Array.from({ length: ctx.openings }, (_x, i) => (i === 0 ? m.message : '')) : [m.message]
        if (option.include_swipes || option.include_swipe) Object.assign(out, { swipe_id: 0, swipes, swipes_data: swipes.map(() => out.data), swipes_info: swipes.map(() => ({})) })
        return out
      })
  }

  // ── Events: a local bus, so scripts that listen and emit among themselves work ──
  const listeners = new Map()
  const on = (type, fn, first = false) => {
    const list = listeners.get(type) || []
    if (!list.includes(fn)) first ? list.unshift(fn) : list.push(fn)
    listeners.set(type, list)
    return { stop: () => removeListener(type, fn) }
  }
  const removeListener = (type, fn) => listeners.set(type, (listeners.get(type) || []).filter(f => f !== fn))
  const eventOnce = (type, fn) => {
    const once = (...data) => {
      removeListener(type, once)
      return fn(...data)
    }
    return on(type, once)
  }
  const eventEmit = async (type, ...data) => {
    for (const fn of [...(listeners.get(type) || [])]) await fn(...data)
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
  const report = error => {
    console.error(error)
    toastr.error(String((error && error.message) || error))
  }
  // As Tavern Helper: show the error, then throw it on to the caller.
  const errorCatched = fn => (...args) => {
    try {
      const result = fn(...args)
      return result && typeof result.catch === 'function'
        ? result.catch(error => {
            report(error)
            throw error
          })
        : result
    } catch (error) {
      report(error)
      throw error
    }
  }
  // Rejects on a command this app does not run, so the card takes its own way round. Variables written just before are
  // saved first: a /trigger right after a card's write (its opening) sends the turn from them.
  const triggerSlash = async command => {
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
    if (isObject(item.data)) write({ type: 'message', message_id: id }, clone(item.data))
    if (typeof item.message === 'string') {
      // The opening of a chat nobody has played yet: it becomes the opening, its variables from its update blocks
      // (a card's start page that has the model write the opening and sets it as floor 0).
      if (id === 0 && ctx.lastId === 0) return call('opening', { text: item.message })
      if (id !== ctx.messageId && id !== ctx.lastId) throw new Error('只能改这个界面所在的楼层或最新一楼') // i18n-ignore: for the card's scripts, inside its frame
      await call('editMessage', { messageId: id, text: item.message })
    }
  }

  // ── Worldbooks ──
  const books = { own: '', mounted: [], global: [], chat: [], ...(ctx.books || {}) }
  const bookNames = () => [...new Set([books.own, ...books.mounted, ...books.global, ...books.chat].filter(Boolean))]
  const getWorldbook = async name => call('worldbook', { action: 'get', name: String(name ?? '') })
  const replaceWorldbook = async (name, entries) => call('worldbook', { action: 'replace', name: String(name ?? ''), entries: clone(entries || []) })
  // A new book is this chat's (server/frames.mjs createChatBook). false: the chat has one of that name, as Tavern Helper answers.
  const createWorldbook = async (name, entries) => {
    const wanted = String(name ?? '').replace(/\s+/g, ' ').trim().slice(0, 100)
    const created = await call('worldbook', { action: 'create', name: wanted })
    if (created && !books.chat.includes(wanted)) books.chat.push(wanted)
    if (created && entries?.length) await replaceWorldbook(wanted, entries)
    return created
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
    const fresh = (partials || []).map(p => ({ ...clone(p), uid: ++uid }))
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
  const generate = async (config = {}, raw = false) => {
    if (config.custom_api && (config.custom_api.apiurl || config.custom_api.proxy_preset || config.custom_api.key)) throw new Error('酒馆不支持 custom_api：只用你在酒馆里选的模型') // i18n-ignore: for the card's scripts, inside its frame
    if (config.tools || config.json_schema || config.image) throw new Error('酒馆的 generate 不支持 tools、json_schema 和图片') // i18n-ignore: for the card's scripts, inside its frame
    const id = String(config.generation_id || `cica-${Date.now().toString(36)}-${++generations}`)
    await eventEmit('js_generation_requested', id, raw ? 'generateRaw' : 'generate', config)
    eventEmit('js_generation_started', id).catch(() => {})
    const strings = value => (isObject(value) ? Object.fromEntries(Object.entries(value).filter(([, v]) => typeof v === 'string')) : {})
    return call('generate', {
      id,
      raw,
      config: {
        user_input: typeof config.user_input === 'string' ? config.user_input : '',
        should_stream: config.should_stream === true,
        max_chat_history: Number.isInteger(config.max_chat_history) ? config.max_chat_history : null,
        ordered_prompts: raw && Array.isArray(config.ordered_prompts) ? config.ordered_prompts.map(p => (typeof p === 'string' ? p : { role: String(p?.role ?? 'system'), content: String(p?.content ?? '') })) : null,
        overrides: strings(config.overrides),
      },
    })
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
    getIframeName: () => ctx.frameName,
    getScriptId: () => '',
    getScriptName: () => '',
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
    reloadIframe: () => location.reload(),
    eventOn: (type, fn) => on(type, fn),
    eventMakeLast: (type, fn) => on(type, fn),
    eventMakeFirst: (type, fn) => on(type, fn, true),
    eventOnce,
    eventOnButton: (name, fn) => on(String(name), fn),
    eventEmit,
    eventEmitAndWait: (type, ...data) => void eventEmit(type, ...data),
    eventRemoveListener: removeListener,
    eventClearEvent: type => listeners.delete(type),
    eventClearListener: fn => listeners.forEach((list, type) => listeners.set(type, list.filter(f => f !== fn))),
    eventClearAll: () => listeners.clear(),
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
    // The player's messages (a creation screen's sheet, a fight log) go into the input box, for the card's
    // /trigger to send as the turn; messages from the character are added to the chat as they are.
    createChatMessages: async messages => {
      const list = (Array.isArray(messages) ? messages : []).filter(m => m && typeof m.message === 'string')
      if (!list.length) return
      await flushState()
      if (list.every(m => m.role === 'user')) {
        const text = list.map(m => m.message).join('\n\n')
        await call('input', { text })
        waitForTurn(text)
        return
      }
      return call('createMessages', { messages: list.map(m => ({ role: m.role === 'user' ? 'user' : 'assistant', text: m.message })) })
    },
    // Only the last messages, folded away as 回滚 does (they can be brought back).
    deleteChatMessages: async ids => call('deleteMessages', { ids: (Array.isArray(ids) ? ids : [ids]).map(id => messageIdOf(id)) }),

    // ── Audio: the page's player for card scripts (cardAudio below). What it reports comes back as promises (await them) ──
    playAudio: (type, audio) => post('audio', { action: 'play', type, audio }),
    pauseAudio: type => post('audio', { action: 'pause', type }),
    replaceAudioList: (type, list) => post('audio', { action: 'replace', type, list }),
    appendAudioList: (type, list) => post('audio', { action: 'append', type, list }),
    setAudioSettings: (type, settings) => post('audio', { action: 'settings', type, settings }),
    getAudioList: type => call('audio', { action: 'list', type }),
    getAudioSettings: type => call('audio', { action: 'getSettings', type }),
    getCurrentAudio: type => call('audio', { action: 'current', type }),

    // ── A script's own macros: in this frame's substitudeMacros (the page's messages and prompts are the server's) ──
    registerMacroLike: (regex, replace) => {
      if (!(regex instanceof RegExp) || typeof replace !== 'function') return { unregister() {} }
      helper.unregisterMacroLike(regex)
      macroLikes.push({ regex, replace })
      return { unregister: () => helper.unregisterMacroLike(regex) }
    },
    unregisterMacroLike: regex => {
      const at = macroLikes.findIndex(macro => macro.regex === regex || String(macro.regex) === String(regex))
      if (at >= 0) macroLikes.splice(at, 1)
    },

    // ── Regex, changed for this chat only (web/shared/regex.js). Through the page, so these answer as promises (await them) ──
    // A script's frame has the chat's regex already (with the presets): the list at once, as in Tavern Helper. Any
    // other frame asks the page (a promise of it).
    getTavernRegexes: (option = { type: 'character' }) => {
      const type = ['global', 'preset'].includes(option && option.type) ? option.type : 'character'
      return presetInfo && presetInfo.regexes ? clone(presetInfo.regexes[type] || []) : call('regex', { action: 'get', option })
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
    formatAsTavernRegexedString: (text, source, destination, option = {}) => call('regex', { action: 'format', text: String(text ?? ''), source, destination, depth: option && option.depth }),

    // ── Prompts for the next turns, kept on this chat (server/injections.mjs); a `filter` cannot be kept: such a prompt counts as on ──
    injectPrompts: (prompts, options = {}) => {
      const list = (Array.isArray(prompts) ? prompts : [prompts]).filter(p => p && p.id !== undefined && p.id !== null)
        .map(p => ({ id: String(p.id), position: p.position, depth: p.depth, role: p.role, content: String(p.content ?? ''), should_scan: p.should_scan === true }))
      call('inject', { prompts: list, once: Boolean(options && options.once) }).catch(error => console.warn('[酒馆] 注入没有保存：', error.message)) // i18n-ignore: for the card's scripts, inside its frame
      return { uninject: () => helper.uninjectPrompts(list.map(p => p.id)) }
    },
    uninjectPrompts: ids => {
      call('inject', { uninject: (Array.isArray(ids) ? ids : [ids]).map(String) }).catch(() => {})
    },
    rotateChatMessages: unsupported('rotateChatMessages'),

    // ── Worldbooks: the books this chat uses; what a card writes is kept for this chat ──
    getWorldbookNames: () => bookNames(),
    getGlobalWorldbookNames: () => [...books.global],
    getCharWorldbookNames: () => ({ primary: books.own || null, additional: [...books.mounted] }),
    getChatWorldbookName: () => null,
    getWorldbook,
    replaceWorldbook: async (name, entries) => void (await replaceWorldbook(name, entries)),
    updateWorldbookWith,
    createWorldbookEntries,
    deleteWorldbookEntries,
    createWorldbook,
    createOrReplaceWorldbook,
    deleteWorldbook: unsupported('deleteWorldbook'),
    rebindGlobalWorldbooks: unsupported('rebindGlobalWorldbooks'),
    rebindCharWorldbooks: unsupported('rebindCharWorldbooks'),
    rebindChatWorldbook: unsupported('rebindChatWorldbook'),
    getOrCreateChatWorldbook: unsupported('getOrCreateChatWorldbook'),
    // The older lorebook names for the same books (web/shared/th-api.js).
    ...olderLorebooks({
      getWorldbook, replaceWorldbook, updateWorldbookWith, createWorldbookEntries, deleteWorldbookEntries, createWorldbook,
      names: bookNames,
      charBooks: () => ({ primary: books.own || null, additional: [...books.mounted] }),
    }),

    // ── Model calls the card asks for (the user allows each card once) ──
    generate: config => generate(config, false),
    generateRaw: config => generate(config, true),
    stopGenerationById: id => call('stopGenerate', { id: String(id) }).then(() => true, () => false),
    stopAllGeneration: () => call('stopGenerate', {}).then(() => true, () => false),

    // ── Who is playing: read-only ──
    getCharacterNames: () => [ctx.names.char],
    getCharacterIds: () => [ctx.cardId],
    getCurrentCharacterName: () => ctx.names.char,
    getCurrentCharacterId: () => ctx.cardId,
    getCharAvatarPath: () => ctx.card?.avatar || '',
    getCharacter: async () => ({ name: ctx.names.char, avatar: ctx.card?.avatar || '' }),
    getCharData: () => ({ name: ctx.names.char, avatar: ctx.card?.avatar || '', data: { name: ctx.names.char } }),
    getPersonaNames: () => [ctx.names.user],
    getPersonaIds: () => ['user'],
    getCurrentPersonaName: () => ctx.names.user,
    getCurrentPersonaId: () => 'user',
    getPersona: async () => ({ name: ctx.names.user, title: '', description: ctx.persona?.description || '' }),
    getPersonaAvatarPath: () => '',
    createPersona: unsupported('createPersona'),
    createOrReplacePersona: unsupported('createOrReplacePersona'),
    replacePersona: unsupported('replacePersona'),
    updatePersonaWith: unsupported('updatePersonaWith'),
    deletePersona: unsupported('deletePersona'),

    // ── Presets: the chat's, read when the frame was made; a change is saved to it and its fixed prefix built again ──
    getPresetNames: () => (presetInfo ? [...presetInfo.names] : []),
    getLoadedPresetName: () => (presetInfo ? presetInfo.loaded : ''),
    getPreset: name => readPreset(name),
    replacePreset: async (name, preset) => {
      await writePreset(name, preset)
    },
    setPreset: async (name, partial) => {
      const current = readPreset(name)
      const part = isObject(partial) ? partial : {}
      await writePreset(name, { ...current, ...part, settings: { ...current.settings, ...(isObject(part.settings) ? part.settings : {}) } })
      return readPreset(name)
    },
    updatePresetWith: async (name, updater) => {
      const current = readPreset(name)
      const next = await updater(current)
      await writePreset(name, next === undefined ? current : next)
      return readPreset(name)
    },
    loadPreset: unsupported('loadPreset'),
    createPreset: unsupported('createPreset'),
    createOrReplacePreset: unsupported('createOrReplacePreset'),
    deletePreset: unsupported('deletePreset'),
    renamePreset: unsupported('renamePreset'),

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
  for (const m of ctx.messages || []) chat[m.message_id] = { name: m.name, is_user: m.role === 'user', is_system: false, mes: m.message }

  // The player's message a card added (createChatMessages): SillyTavern puts it at the end of the chat, a floor of its
  // own with the latest floor's variables; here it waits in the input box until the card's /trigger sends it as the
  // turn. Till the chat has it, this frame reads it as that floor: a card's opening checks its message is there, and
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
    chat[id] = { name, is_user: true, is_system: false, mes: text }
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
    // Another text in the input box (the player's own, or another card's): the message is no longer waiting there.
    // Emptied, it was sent: the chat shows it as its own floor soon.
    if (data && typeof data.agentTavernInput === 'string' && data.agentTavernInput && data.agentTavernInput !== waiting.text) dropWaiting()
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
  // Cards read `characters[characterId]`; characterId is this card's id here, not an index, so the card sits under both.
  const characters = [helper.getCharData()]
  if (ctx.cardId) characters[ctx.cardId] = characters[0]
  // SillyTavern's callGenericPopup as scripts use it to ask the player: text (or HTML, or an element), and for INPUT a
  // field; resolves with POPUP_RESULT, or the text typed (false when cancelled), as SillyTavern's does.
  const POPUP_TYPE = { TEXT: 1, CONFIRM: 2, INPUT: 3, DISPLAY: 4, CROP: 5 }
  const POPUP_RESULT = { AFFIRMATIVE: 1, NEGATIVE: 0, CANCELLED: null }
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
    dialog.showModal()
    field?.focus()
  })
  const SillyTavern = {
    name1: ctx.names.user,
    name2: ctx.names.char,
    chatId: ctx.chatId,
    characterId: ctx.cardId,
    characters,
    chat,
    chatMetadata: {},
    getCurrentChatId: () => ctx.chatId,
    substituteParams: substitudeMacros,
    eventSource: { on: helper.eventOn, once: eventOnce, emit: eventEmit, removeListener },
    eventTypes: tavern_events,
    uuidv4: helper.builtin.uuidv4,
    // SillyTavern's own popup, drawn in this frame (a sandboxed frame may not use the browser's confirm and prompt).
    POPUP_TYPE,
    POPUP_RESULT,
    callGenericPopup,
    // A card's page that changed SillyTavern.chat[i].mes in place, then saves the chat: the floors it changed.
    saveChat: () => saveChatFrom(chat.map(m => (m ? m.mes : undefined))),
  }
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
  function nestedMain(id, first) {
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
  const nestedPrelude = (id, frame) => `<script>(${nestedMain.toString()})(${JSON.stringify(id)}, ${JSON.stringify(nestedState(frame)).replace(/</g, '\\u003c')})<\/script>`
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
  if (srcdocOf && windowOf && documentOf) {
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
        srcdocOf.set.call(this, withPrelude(html, nestedPrelude(id, this)))
      },
    })
    const setAttribute = Element.prototype.setAttribute
    FrameProto.setAttribute = function (name, value) {
      if (String(name).toLowerCase() === 'srcdoc') {
        this.srcdoc = value
        return
      }
      return setAttribute.call(this, name, value)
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
  const assets = makeAssets ? makeAssets(ctx.assets, { origin: ctx.appOrigin || '', cardId: ctx.cardId || '', key: (ctx.assets && ctx.assets.key) || '', avatar: (ctx.card && ctx.card.avatar) || '' }) : null
  const CicaTavern = {
    compat: { app: ctx.app || '', target: 'Tavern Helper 4.x, in part', functions: Object.keys(helper).sort() },
    openSlab: () => call('openSlab', {}),
    // 切磋 with one of the card's bestiary (encounter.js sparResult) → a promise of { ok, error? }, never a rejection.
    // The story's by default: a turn sent as the player's, ending on the 切磋. `opts.practice`: 试招, the fight screen at
    // once with nothing kept (a click in this frame first); `opts.tier`: 'normal' | 'elite' (the default) | 'boss'.
    spar: (name, opts) => call('spar', { name: String(name ?? ''), practice: Boolean(opts && opts.practice === true), ...(opts && typeof opts.tier === 'string' ? { tier: opts.tier } : {}) })
      .catch(error => ({ ok: false, error: String((error && error.message) || error) })),
    assetUrl: ask => (assets ? assets.assetUrl(ask) : ''),
    assetIndex: () => (assets ? assets.assetIndex() : { avatar: '', characters: [], scenes: [], cgs: [], images: [] }),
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
    // 群像 (plans/30): play another of the story's heroes from the next turn on, as the 游戏菜单's 切换 does; the rules
    // move the card's variables then (主角 and 群像.成员). → whether it was taken (a name that is none of them is not).
    switchHero: name => call('switchHero', { name: String(name ?? '') }),
  }
  Object.assign(window, helper, { TavernHelper, SillyTavern, Mvu, EjsTemplate, toastr, tavern_events, iframe_events, CicaTavern })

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
    window.addEventListener('message', event => {
      if (event.source === host && event.data && typeof event.data.agentTavernButton === 'string') eventEmit(event.data.agentTavernButton, ...(Array.isArray(event.data.args) ? event.data.args : [])).catch(error => console.error(error))
    })
    // SillyTavern's chat as a script looks for it (#chat, its .mes, the latest one's .mes_text), for one that puts itself
    // under the latest reply (a status bar's 内嵌模式): one empty message, the latest floor's, in this frame, so that
    // what it puts there shows in the script's window. Only for a script that looks for them (web/card-scripts.js).
    const stub = ctx.stubChat ? document.createElement('div') : null
    const stubText = document.createElement('div')
    if (stub) {
      stub.id = 'chat'
      stub.dataset.agentTavernStub = ''
      // The frame does not scroll (its page is the window's size): what is put here does, a status bar taller than
      // the docked window too.
      stub.style.cssText = 'position: fixed; inset: 0; overflow: auto; overscroll-behavior: contain'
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
      }
      fillStub()
      // Before the script runs (a module runs once the page is read, after 'interactive').
      const place = () => { if (document.body && !stub.isConnected) document.body.prepend(stub) }
      place()
      document.addEventListener('readystatechange', place)
      // The chat moved on: the latest floor is another.
      window.addEventListener('message', event => {
        if (event.source === host && event.data?.agentTavernChat) fillStub()
      })
    }
    /** Something a script put in the stand-in chat (only the empty message there counts for nothing). */
    const stubUsed = () => {
      const ours = node => node.hasAttribute(OWN) || Boolean(node.closest('[data-agent-tavern-text]')) || Boolean(node.closest('[hidden][' + OWN + ']'))
      if ([...stub.querySelectorAll('*')].some(node => !ours(node))) return true
      const walk = document.createTreeWalker(stub, NodeFilter.SHOW_TEXT)
      for (let node = walk.nextNode(); node; node = walk.nextNode()) if (node.textContent.trim() && !ours(node.parentElement)) return true
      return false
    }
    // By what is there, not by its size: the frame is not laid out while the page keeps it put away.
    const shown = () => {
      if (document.querySelector('dialog[open]')) return true
      // What it put on the page: in the body, or beside it (a floating button added to <html> itself).
      const placed = [...(document.body?.children ?? []), ...[...document.documentElement.children].filter(item => item !== document.head && item !== document.body)]
      for (const item of placed) {
        if (item === stub) {
          if (stubUsed()) return true
          continue
        }
        if (/^(SCRIPT|STYLE|LINK|TEMPLATE|DIALOG)$/.test(item.tagName) || item.hidden) continue
        const style = getComputedStyle(item)
        if (style.display === 'none' || style.visibility === 'hidden') continue
        // A shadow root's content counts (a status bar that keeps its look apart in one).
        if (item.childElementCount || item.shadowRoot?.childElementCount || item.textContent.trim() || /^(IMG|CANVAS|VIDEO|SVG|IFRAME)$/i.test(item.tagName)) return true
      }
      return false
    }
    let seen = null
    const check = () => {
      const visible = shown()
      if (visible !== seen) post('scriptView', { visible })
      seen = visible
    }
    // Not requestAnimationFrame: a frame put away is not drawn, and would never call it back.
    let queued = false
    const later = () => {
      if (queued) return
      queued = true
      setTimeout(() => {
        queued = false
        check()
      }, 30)
    }
    new MutationObserver(later).observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ['open', 'style', 'class', 'hidden'] })
    window.addEventListener('load', later)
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
      if (key === 'parent' || key === 'window' || key === 'self') return fakeParent
      if (key === '$' || key === 'jQuery') return hostQuery
      // A message's frame grows with what is in it: SillyTavern's window is the page's. A script's frame is a window of
      // its own (web/card-scripts.js), small while docked: what it draws by "SillyTavern's window" has to fit there.
      if (key === 'innerHeight') return ctx.scriptFrame ? window.innerHeight : ctx.viewport.height
      if (key === 'innerWidth') return ctx.scriptFrame ? window.innerWidth : ctx.viewport.width
      const value = Reflect.get(target, key)
      return typeof value === 'function' ? value.bind(target) : value
    },
    // What a card keeps on "SillyTavern's window" (`parent.__its_slot__ = …`, read back as the sign it mounted) is
    // kept on this frame's window, where it reads it from; only the names above stay ours.
    set: (target, key, value) => {
      if (!['document', 'postMessage', 'parent', 'window', 'self', '$', 'jQuery', 'innerHeight', 'innerWidth'].includes(key)) Reflect.set(target, key, value)
      return true
    },
  })
  try {
    window.parent = fakeParent
  } catch {}
  // vh, pinned to the page's height in a message's frame; a script's frame keeps its own (it does not grow).
  document.documentElement.style.setProperty('--TH-viewport-height', ctx.scriptFrame ? '100vh' : `${ctx.viewport.height}px`)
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

/**
 * Host side: answers frames that are ours. `handlers.slash(command, context)` runs a
 * slash command (resolves to its output), `handlers.input(text)` fills the
 * input box, `handlers.send(context)` sends it, `handlers.toast(level, text)` shows a
 * toast, `handlers.opening(index)` switches an unplayed chat to another opening;
 * `ids()` returns the current { presetId, cardId } for saving variables. `context`
 * is { frame, window, card, clicked }: who asked, and whether right after a click in it.
 */
export function installFrameBridge(handlers) {
  // What the frames may ask the page for, each answered with its result (handlers in web/app.js).
  const ANSWERED = ['state', 'chatVars', 'mvuParse', 'editMessage', 'createMessages', 'deleteMessages', 'worldbook', 'generate', 'stopGenerate', 'ejs', 'fetch', 'fetchCancel', 'fetchAllow', 'inject', 'regex', 'audio', 'preset', 'openSlab', 'spar', 'switchHero']
  window.addEventListener('message', async event => {
    const data = event.data
    const id = data?.agentTavernCall
    if (typeof id !== 'string') return
    const frame = document.querySelector(`iframe[data-frame="${CSS.escape(id)}"]`)
    if (!frame || event.source !== frame.contentWindow) return
    const reply = (ok, value) => data.id && event.source.postMessage({ agentTavernReply: id, id: data.id, ok, value: ok ? value : undefined, error: ok ? undefined : String(value) }, '*')
    const args = data.args ?? {}
    // Who asks: the frame's id and window, the card it was made for (render.js htmlFrame), never one it names
    // itself, and whether the player just clicked in it: the click's activation reaches this page and the frame
    // has the focus (a click on the page's own buttons takes it away). Taken now, before a step such as /setinput
    // moves the focus. What a card may do without a click is asked per card (web/shared/frame-permissions.js).
    const clicked = navigator.userActivation?.isActive === true && document.activeElement === frame
    const context = { frame: id, window: event.source, card: frame.dataset.card || null, node: frame.dataset.node || null, clicked }
    try {
      if (data.op === 'toast') handlers.toast(args.level, [args.title, args.text].filter(Boolean).join('：')) // i18n-ignore: a card script's own toast
      else if (data.op === 'input') {
        handlers.input(String(args.text ?? ''))
        reply(true)
      } else if (data.op === 'send') {
        await handlers.send(context)
        reply(true)
      } else if (data.op === 'slash') reply(true, await handlers.slash(String(args.command ?? ''), context))
      else if (data.op === 'opening') reply(true, await handlers.opening(Number(args.index), typeof args.text === 'string' ? args.text : undefined))
      else if (data.op === 'scriptEvent') await handlers.scriptEvent({ type: String(args.type ?? ''), args: Array.isArray(args.args) ? args.args : [] }, context)
      else if (data.op === 'scriptView') handlers.scriptView?.({ visible: args.visible === true }, context)
      else if (data.op === 'audio' && !data.id) handlers.audio?.(args)
      else if (ANSWERED.includes(data.op)) reply(true, await handlers[data.op](args, context))
      else if (data.op === 'idb') {
        // Kept under the card the frame was made for, as its localStorage is; a save goes on to its other frames.
        const tell = (other, message) => {
          const target = document.querySelector(`iframe[data-frame="${CSS.escape(other)}"]`)
          if (!target?.isConnected || target.dataset.card !== frame.dataset.card) return false
          target.contentWindow?.postMessage({ agentTavernIdb: message }, '*')
          return true
        }
        reply(true, await frameData(frame.dataset.card || '', id, args, tell))
      } else if (data.op === 'storage') {
        // Kept under the card the frame was made for (render.js htmlFrame), never one it names itself.
        if (frame.dataset.card) saveFrameStorage(frame.dataset.card, args.key, args.value)
      } else if (data.op === 'vars') {
        const value = args.value && typeof args.value === 'object' ? args.value : {}
        // Global variables are the app's (templates share them), saved as the keys the frame changed;
        // preset and character ones stay in this browser.
        if (args.type === 'global') await handlers.globalVars(value, args.set || args.unset ? { set: args.set, unset: args.unset } : null)
        // A script's own variables are kept under the script its frame was made for, never one it names itself.
        else saveVariables(args.type, { ...handlers.ids(), script: frame.dataset.script || '' }, value)
      }
    } catch (error) {
      reply(false, error?.message ?? error)
    }
  })
}

// The frames that have loaded (render.js marks them at their first height report): one still loading reads all
// this from what it was made with, and a long chat's hundreds of frames each told at every keystroke slowed typing.
const loadedFrames = () => document.querySelectorAll('iframe.card-frame[data-loaded]')

// ─── Card scripts' audio (Tavern Helper's playAudio and the rest) ──────────
// Two channels, background music and ambient sound, each a playlist and settings, played on this page. Scripts in
// frames reach it through the bridge; scripts on the server through their notes (app.js). Only web and data addresses.
const AUDIO_TYPES = ['bgm', 'ambient']
const AUDIO_MODES = ['repeat_one', 'repeat_all', 'shuffle', 'play_one_and_stop']
const players = new Map()

function audioPlayer(type) {
  const kind = AUDIO_TYPES.includes(type) ? type : 'bgm'
  if (!players.has(kind)) {
    const audio = typeof Audio === 'undefined' ? null : new Audio()
    const player = { audio, list: [], index: -1, settings: { enabled: true, mode: 'repeat_all', muted: false, volume: 100 } }
    audio?.addEventListener('ended', () => {
      const { mode } = player.settings
      if (mode === 'play_one_and_stop' || !player.list.length) return
      if (mode === 'repeat_one') playIndex(player, player.index)
      else if (mode === 'shuffle') playIndex(player, Math.floor(Math.random() * player.list.length))
      else playIndex(player, (player.index + 1) % player.list.length)
    })
    players.set(kind, player)
  }
  return players.get(kind)
}

const audioUrl = url => (typeof url === 'string' && /^(https?:|data:audio\/)/i.test(url.trim()) ? url.trim() : '')
const titled = item => ({ url: audioUrl(item?.url), title: String(item?.title || decodeURIComponent(String(item?.url ?? '').split(/[?#]/)[0].split('/').pop() || '')) })

function playIndex(player, index) {
  const item = player.list[index]
  if (!item || !player.audio || !player.settings.enabled) return
  player.index = index
  player.audio.src = item.url
  player.audio.volume = Math.max(0, Math.min(1, player.settings.volume / 100))
  player.audio.muted = player.settings.muted
  player.audio.play().catch(() => {})
}

/** One of Tavern Helper's audio calls: { action, type, audio?, list?, settings? } → what it returns. */
export function cardAudio({ action, type, audio, list, settings } = {}) {
  const player = audioPlayer(type)
  const items = value => (Array.isArray(value) ? value : []).map(titled).filter(item => item.url)
  switch (action) {
    case 'play': {
      const item = titled(audio)
      if (!item.url) return null
      let at = player.list.findIndex(known => known.url === item.url)
      if (at < 0) at = player.list.push(item) - 1
      playIndex(player, at)
      return null
    }
    case 'pause':
      player.audio?.pause()
      return null
    case 'replace':
      player.list = items(list)
      player.index = -1
      return null
    case 'append':
      for (const item of items(list)) if (!player.list.some(known => known.url === item.url || known.title === item.title)) player.list.push(item)
      return null
    case 'settings': {
      const next = settings && typeof settings === 'object' ? settings : {}
      if (typeof next.enabled === 'boolean') player.settings.enabled = next.enabled
      if (AUDIO_MODES.includes(next.mode)) player.settings.mode = next.mode
      if (typeof next.muted === 'boolean') player.settings.muted = next.muted
      if (Number.isFinite(next.volume)) player.settings.volume = Math.max(0, Math.min(100, next.volume))
      if (player.audio) {
        player.audio.muted = player.settings.muted
        player.audio.volume = player.settings.volume / 100
        if (!player.settings.enabled) player.audio.pause()
      }
      return null
    }
    case 'list':
      return player.list.map(item => ({ ...item }))
    case 'getSettings':
      return { ...player.settings }
    case 'current': {
      const item = player.list[player.index]
      const audioNow = player.audio
      return { src: item?.url ?? '', title: item?.title ?? '', playing: Boolean(audioNow && !audioNow.paused), progress: audioNow?.duration ? Math.round((audioNow.currentTime / audioNow.duration) * 100) : 0 }
    }
    default:
      return null
  }
}

/**
 * Tell every card frame one of SillyTavern's events as it happens (a reply received, the chat changed): their scripts'
 * listeners run. `type` is a value of web/shared/th-api.js TAVERN_EVENTS.
 */
export function broadcastEvent(type, ...args) {
  for (const frame of loadedFrames()) frame.contentWindow?.postMessage({ agentTavernEvent: { type, args } }, '*')
}

/** Tell every card frame whether a reply is being written in the open chat (SillyTavern's isGenerating, /script.js). */
export function broadcastBusy(on) {
  for (const frame of loadedFrames()) frame.contentWindow?.postMessage({ agentTavernBusy: Boolean(on) }, '*')
}

/** Tell every card frame the player's sheet as it is now (CicaTavern.sheet(), web/shared/game/sheet-view.js); null with the rules off. */
export function broadcastSheet(sheet) {
  for (const frame of loadedFrames()) frame.contentWindow?.postMessage({ agentTavernSheet: { sheet: sheet ?? null } }, '*')
}

/** Tell every card frame the chat's state changed, so the latest floor's variables and MVU listeners follow. */
export function broadcastState(state) {
  for (const frame of loadedFrames()) frame.contentWindow?.postMessage({ agentTavernState: { state } }, '*')
}

/**
 * Tell every card frame the chat as it is now (`fresh`: { lastId, messages, latest, changed }), so a frame that outlives
 * a turn reads the new latest floor and its variables, and MVU's listeners hear that they changed.
 */
export function broadcastChat(fresh) {
  for (const frame of loadedFrames()) frame.contentWindow?.postMessage({ agentTavernChat: fresh }, '*')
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

/** Tell every card frame what the input box now holds, so `#send_textarea.value` reads true. */
export function broadcastInput(text) {
  for (const frame of loadedFrames()) frame.contentWindow?.postMessage({ agentTavernInput: String(text) }, '*')
}

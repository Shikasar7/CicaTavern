// Overlay pages never receive the chat frame's message history, storage,
// credentials or method table. One MessagePort per sandbox, closed on teardown.
import { t } from '/i18n.js'
import { pluginRunnable } from '/shared/plugin-state.js'
import { keyFor, read, stamp, textOf, wantsGesture } from '/plugin-library.js'
import { LIBRARY_READS, LIBRARY_WRITES, REACH_NEEDS } from '/shared/th-api.js'
import { NOTICE_KINDS } from '/shared/plugin-notices.js'
import { FRAME_EVENT_KINDS } from '/shared/frame-events.js'
import { readTheme, themeVars } from '/frame-theme.js'
import { API_VERSION, hasMember } from '/shared/plugin-api.js'

// Serialized into srcdoc before any plugin code. A private channel, not
// window-wide events, carries the replies and user-gesture notifications.
function bootstrap(apiVersion, hasMember, themeVars, plainNames, eventKinds, noticeTo, libraryMethods) {
  const channel = new MessageChannel()
  const port = channel.port1
  const send = port.postMessage.bind(port)
  const pending = new Map()
  const listeners = new Map()
  let id = 0, visible = false, theme, heard = 0
  // CicaTavern.sheet() and .sim(), as the page last said them (from each opening on).
  const boards = { sheet: null, sim: null }
  const copy = value => value === null ? null : JSON.parse(JSON.stringify(value))
  function call(method, ...args) {
    return new Promise((resolve, reject) => {
      if (!visible || pending.size >= 48) return reject(Object.assign(new Error('OVERLAY_NOT_READY'), { code: 'OVERLAY_NOT_READY' }))
      const seq = ++id
      send({ seq, method, args })
      pending.set(seq, { resolve, reject })
    })
  }
  function listen(name, fn) {
    const set = listeners.get(name) || new Set()
    listeners.set(name, set)
    if (typeof fn !== 'function') return () => {}
    set.add(fn)
    if (name === 'open' && visible) Promise.resolve().then(() => visible && set.has(fn) && fn())
    return () => set.delete(fn)
  }
  port.onmessage = ({ data }) => {
    if (data.event) {
      if (data.event === 'told') {
        data.value.gap = data.value.seq !== heard + 1
        heard = data.value.seq
      }
      if (data.event === 'close') {
        visible = false
        for (const item of pending.values()) item.reject(Object.assign(new Error('OVERLAY_CLOSED'), { code: 'OVERLAY_CLOSED' }))
        pending.clear()
      }
      if (data.event === 'open') visible = true
      if (data.boards) for (const [name, now] of Object.entries(data.boards)) {
        if (JSON.stringify(now) === JSON.stringify(boards[name])) continue
        boards[name] = now
        for (const fn of listeners.get(name) || []) Promise.resolve().then(() => fn(copy(boards[name])))
      }
      if (data.event === 'boards') return
      if (data.theme) {
        theme = data.theme
        const root = document.documentElement
        root.lang = theme.lang
        // Under the app's own names only the six it has had from the start: a page may have a --line of its own.
        for (const name of plainNames) if (theme.colors[name]) root.style.setProperty(name, theme.colors[name])
        for (const [name, value] of Object.entries(themeVars(theme))) root.style.setProperty(name, value)
      }
      for (const fn of listeners.get(data.event) || []) Promise.resolve().then(() => fn(data.value ?? data.theme))
      return
    }
    const item = pending.get(data.seq)
    if (!item) return
    pending.delete(data.seq)
    if (data.error) item.reject(data.code ? Object.assign(new Error(data.error), { code: data.code }) : new Error(data.error))
    else item.resolve(data.value)
  }
  // As the plugin's other frames have them (web/compat.js), asked of the page by the same names.
  const page = (op, args = {}) => call('page', op, args)
  let modelCalls = 0
  const app = (method, args = {}) => page('appApi', { method, args })
  // The player's presets, personas, cards and lorebooks: each call goes to the page with its arguments in their order.
  // A regular expression as its text, as the plugin's other frames send it: the page makes JSON of what it gets, and there one is {}.
  const written = value => Object.prototype.toString.call(value) === '[object RegExp]' ? String(value)
    : Array.isArray(value) ? value.map(written)
    : Object.prototype.toString.call(value) === '[object Object]' ? Object.fromEntries(Object.entries(value).map(([key, one]) => [key, written(one)]))
    : value
  const LIBRARY = {}
  for (const method of libraryMethods) {
    const [group, name] = method.split('.')
    LIBRARY[group] = LIBRARY[group] || {}
    LIBRARY[group][name] = (...args) => app(method, args.map(written))
  }
  const events = (kinds, fn) => {
    if (typeof fn !== 'function') return () => {}
    const names = (Array.isArray(kinds) ? kinds : [kinds]).map(String)
    const one = { missed: false }
    return listen('told', event => {
      if (event.gap) one.missed = true
      if (!names.includes('*') && !names.includes(event.kind)) return
      const { gap, ...said } = event
      fn({ ...said, missed: one.missed })
      one.missed = false
    })
  }
  const notices = (which, fn) => typeof fn !== 'function' ? () => {} : listen('notice', ({ chatId, nodeId, revision, eventId, kind }) => {
    if ((noticeTo[kind] || []).includes(which)) fn({ chatId, nodeId: nodeId || null, revision: revision || null, eventId, kind })
  })
  const api = {
    has: name => hasMember(api, name),
    apiVersion,
    overlay: {
      onOpen: fn => listen('open', fn), onClose: fn => listen('close', fn),
      close: () => call('close'), minimize: () => call('minimize'),
      preferences: { get: () => call('getPrefs'), set: obj => call('setPrefs', obj) },
    },
    navigation: {
      cards: () => call('cards'), chats: options => call('chats', options), recent: options => call('recent', options),
      avatar: id => call('avatar', id), current: () => call('current'), onChange: fn => listen('change', fn),
      openChat: id => call('openChat', id), openCard: id => call('openCard', id),
    },
    ui: {
      theme: () => Promise.resolve(theme), onThemeChange: fn => listen('theme', fn),
      toast: text => call('toast', text), dialog: options => call('dialog', options), open: name => call('screen', name),
    },
    library: {
      updateCard: (id, patch) => call('updateCard', id, patch),
      renameChat: (id, title) => call('renameChat', id, title),
    },
    plugin: {
      post: data => page('pluginPost', { data }), onMessage: fn => listen('plugin', fn),
      storage: {
        usage: () => page('pluginStorage', { op: 'usage' }),
        read: ({ prefix, after, revision, scope } = {}) => page('pluginStorage', { op: 'read', prefix, after, revision, scope }),
        write: (entries, revision, { scope } = {}) => page('pluginStorage', { op: 'write', entries, revision, scope }),
        remove: (keys, revision, { scope } = {}) => page('pluginStorage', { op: 'delete', keys, revision, scope }),
      },
    },
    plugins: {
      list: () => page('pluginsList'), emit: (type, data) => page('pluginsEmit', { type: String(type), data }),
      on: (type, fn) => typeof fn !== 'function' ? () => {} : listen('plugins', event => { if (event.type === String(type)) fn(event) }),
      request: (to, type, data, options) => page('pluginsAsk', { to: String(to), type: String(type), data, timeout: options && Number(options.timeout) }),
    },
    sheet: () => copy(boards.sheet), onSheet: fn => listen('sheet', fn),
    sim: () => copy(boards.sim), onSim: fn => listen('sim', fn),
    simAct: op => page('simAct', { op: op && typeof op === 'object' ? op : null }),
    switchHero: name => page('switchHero', { name: String(name ?? '') }),
    openSlab: () => page('openSlab'),
    spar: (name, options) => page('spar', { name: String(name ?? ''), practice: Boolean(options && options.practice === true), ...(options && typeof options.tier === 'string' ? { tier: options.tier } : {}) })
      .catch(error => ({ ok: false, error: String((error && error.message) || error) })),
    events: { on: events, kinds: [...eventKinds] },
    panel: { open: () => page('pluginPanel', { action: 'open' }), close: () => page('pluginPanel', { action: 'close' }), setTitle: text => page('pluginPanel', { action: 'title', text: String(text).slice(0, 30) }) },
    settingsPage: { open: () => page('pluginSettings') },
    page: { open: () => page('pluginPage', { action: 'open' }), close: () => page('pluginPage', { action: 'close' }) },
    scriptWindow: {
      open: options => page('scriptWindow', { action: 'open', size: options && typeof options.size === 'string' ? options.size : 'big' }),
      close: () => page('scriptWindow', { action: 'close' }),
    },
    // An overlay hears a call's text whole at the end only: no onText here.
    model: {
      quota: () => app('model.quota'),
      budget: ({ model, maxTokens } = {}) => app('model.budget', { model, maxTokens }),
      list: () => app('model.list'), pick: () => app('model.pick'), stop: id => app('model.stop', { id: id === undefined ? '' : String(id) }),
      generate: ({ onText, id, ...options } = {}) => app('model.generate', { ...options, id: String(id ?? '') || 'o-' + Date.now().toString(36) + '-' + ++modelCalls }),
    },
    chat: {
      info: () => app('chat.info'), messages: ({ from, limit } = {}) => app('chat.messages', { from, limit }), injections: () => app('chat.injections'),
      addVersion: (text, { nodeId } = {}) => app('chat.addVersion', { text: String(text ?? ''), nodeId }), showVersion: nodeId => app('chat.showVersion', { nodeId }),
    },
    context: { usage: () => page('pluginRead', { what: 'usage' }), archive: () => page('pluginRead', { what: 'archive' }), onCompaction: fn => notices('context', fn) },
    memory: {
      list: (options = {}) => page('pluginRead', { what: 'memory', kind: options && typeof options.kind === 'string' ? options.kind : null, since: options && Number.isInteger(options.since) ? options.since : null }),
      lineage: () => page('pluginRead', { what: 'lineage' }), recalled: () => page('pluginRead', { what: 'recalled' }),
      turns: ({ from, to, anchor } = {}) => page('pluginRead', { what: 'turns', from, to, anchor }),
      onChange: fn => notices('memory', fn),
      add: entry => app('memory.add', { entry }), update: (id, entry) => app('memory.update', { id: String(id ?? ''), entry }), remove: id => app('memory.remove', { id: String(id ?? '') }),
    },
    changes: { list: () => app('changes.list'), undo: (id, { conflicts } = {}) => app('changes.undo', { id: String(id ?? ''), conflicts }) },
    ...LIBRARY,
    vn: { state: () => page('vnState'), onChange: fn => notices('vn', fn) },
    voice: {
      speak: (text, options) => page('voiceSpeak', { text: String(text), voice: options && typeof options.voice === 'string' ? options.voice : '' }),
      stop: () => page('voiceStop'), onSpeak: fn => notices('voice', fn),
    },
  }
  Object.defineProperty(window, 'CicaTavern', { value: api })
  let pressedAt = 0
  for (const type of ['click', 'pointerup', 'keydown']) addEventListener(type, event => {
    if (!visible || !event.isTrusted || event.repeat) return
    if (event.key === 'Escape') return send({ escape: true })
    // The click a key or a pointer makes is the same press; one that came without either is its own.
    const press = type !== 'click' || Date.now() - pressedAt > 1000
    if (press) pressedAt = Date.now()
    send({ gesture: true, press })
  }, true)
  addEventListener('pagehide', () => send({ gone: true }), { once: true })
  parent.postMessage({ overlayReady: true }, '*', [channel.port2])
}

// What of the page's own the other frames of a plugin have too (web/compat.js), asked as they ask it: held to what the
// plugin declared (app.js pluginGate). `chat`: it is about the open chat, which is not the overlay's to name. `opens`: which of the plugin's pages (or its script's window) it brings up.
const PAGE_OPS = {
  pluginPost: {}, pluginsList: {}, pluginsEmit: {}, pluginsAsk: {}, voiceSpeak: {}, voiceStop: {},
  simAct: {}, switchHero: {}, openSlab: { opens: 'app' }, spar: { opens: 'app', when: args => args.practice === true },
  appApi: { opens: 'app', when: args => args.method === 'model.pick' }, pluginRead: { chat: true }, vnState: { chat: true }, pluginStorage: { chat: true },
  pluginPanel: { opens: 'panel' }, pluginPage: { opens: 'page' }, pluginSettings: { opens: 'settings' }, scriptWindow: { opens: 'script' },
}
// CicaTavern.presets, .personas, .characters, .books: an overlay has none of Tavern Helper's functions.
const LIBRARY_METHODS = [...LIBRARY_READS, ...LIBRARY_WRITES].filter(method => method.includes('.'))
// The reply as it is written goes only to a frame of the chat's.
const TOLD = FRAME_EVENT_KINDS.filter(kind => kind !== 'generation.stream')
const needs = { ...REACH_NEEDS, toast: 'appUi', dialog: 'appUi' }
const storage = 'cicatavern.overlay.'
const glyph = body => '<svg viewBox="0 0 24 24" aria-hidden="true">' + body + '</svg>'
const compass = glyph('<circle cx="12" cy="12" r="8.4" stroke-dasharray="3 3.6"/><path d="m16.6 7.4-2.8 6.4-6.4 2.8 2.8-6.4z" fill="currentColor" stroke="none"/>')
const closeIcon = glyph('<path d="m6 6 12 12M6 18 18 6"/>')
const foldIcon = glyph('<rect x="3.5" y="4" width="17" height="16" rx="4"/><path d="M15 4.5v15m-7-10 2.5 2.5L8 14.5"/>')

// The six colours an overlay had before the frames shared one theme (frame-theme.js): written as the app writes
// them (#rrggbb), and also under the app's own names, as pages made for 3.2 read them.
const PLAIN_COLORS = ['--surface', '--raised', '--ink', '--muted', '--accent', '--accent-soft']
function themeNow() {
  const theme = readTheme()
  const style = getComputedStyle(document.documentElement)
  const colors = { ...theme.colors }
  for (const name of PLAIN_COLORS) {
    const color = style.getPropertyValue(name).trim()
    if (CSS.supports('color', color)) colors[name] = color
  }
  return { ...theme, colors }
}

/**
 * @param options.library - web/plugin-library.js: the lists, and what the player lets each plugin do with them.
 * @param options.boards - → { sheet, sim }: as the chat's frames have them (gameplay-view.js), told at each opening.
 * @param options.pressed - (owner): the player pressed something in it (web/compat.js notePress).
 * @param options.askPage - (op, args, context): as a frame of the plugin's asks the page (web/compat.js askPage).
 */
export function initOverlays({ api, el, toast, plugins, current, pending, dock, library, askPage, boards, pressed }) {
  const entries = new Map()
  const button = (name, cls, onclick, html) => el('button', {
    type: 'button', class: cls, onclick, 'aria-label': name, title: name, html, text: html ? null : name,
  })

  const available = p => p.pages?.overlay && pluginRunnable(p) && p.uses?.includes('overlay')
  function refresh() {
    const active = new Map(plugins().filter(available).map(p => [p.id, p]))
    for (const [id, item] of entries) {
      if (active.has(id) && stamp(active.get(id)) === item.version) continue
      entries.delete(id)
      item.dispose()
    }
    for (const plugin of active.values()) {
      if (entries.has(plugin.id)) continue
      const entry = create(plugin)
      entries.set(plugin.id, entry)
      entry.place()
    }
  }

  function create(plugin) {
    const { id, name } = plugin
    const version = stamp(plugin)
    const state = read(keyFor(id), {})
    let left = state.left === true, folded = Boolean(state.folded)
    let y = Number.isFinite(state.y) ? state.y : .62
    // Additional tools start in the tray, never in a pile over the same text.
    if (entries.size && state.folded === undefined) folded = true
    const save = () => {
      try { localStorage.setItem(keyFor(id), JSON.stringify({ ...read(keyFor(id), {}), left, y, folded })) } catch {}
    }
    const can = code => library.can(plugin, code)
    const live = () => entries.get(id) === instance && plugins().some(p => p.id === id && available(p) && stamp(p) === version)
    let frame, port, question, closeQuestion, loading = false, opened = false, handing = false
    let told = 0, epoch = 0, lastGesture = 0, lastToast = -Infinity
    const orb = button(name, 'plugin-orb', e => { if (!dragged || !e.detail) requestOpen() }, compass)
    orb.dataset.plugin = id
    orb.setAttribute('aria-haspopup', 'dialog')
    const dialog = el('dialog', { class: 'plugin-overlay', 'aria-label': name, 'data-plugin': id })
    const bar = el('div', { class: 'overlay-bar' }, [
      button(t`收起到侧边栏`, 'overlay-minimize', minimize, foldIcon),
      el('span', { text: name }),
      button(t`关闭`, 'overlay-close', close, closeIcon),
    ])
    dialog.append(bar)
    document.body.append(orb, dialog)
    const send = message => port?.postMessage(message)
    function changed() {
      if (opened && can('navigationRead')) send({ event: 'change', value: current() })
    }
    const observer = new MutationObserver(() => {
      if (opened) send({ event: 'theme', theme: themeNow() })
    })
    function close() {
      if (!opened) return
      opened = false
      epoch++
      lastGesture = 0
      library.forget()
      observer.disconnect()
      closeQuestion?.(-1)
      send({ event: 'close' })
      dialog.close()
    }
    dialog.addEventListener('cancel', event => { event.preventDefault(); close() })
    dialog.addEventListener('close', () => { if (!dialog.open && !handing) close() })
    function destroyFrame() {
      close()
      port?.close()
      port = null
      frame?.remove()
      frame = null
    }
    function dispose() {
      destroyFrame()
      removeEventListener('message', connect)
      dock(id, name, null)
      orb.remove()
      dialog.remove()
    }

    // The app always owns the launcher, close and minimize controls.
    let drag, dragged = false
    function position() {
      orb.classList.toggle('on-left', left)
      orb.style.setProperty('--orb-y', Math.max(0, Math.min(100, y * 100)) + '%')
      orb.style.transform = ''
    }
    async function place() {
      position()
      orb.hidden = folded
      if (!folded) return
      const ok = await dock(id, name, () => {
        if (!live()) return
        folded = false
        save()
        dock(id, name, null)
        orb.hidden = false
        requestOpen()
      }, () => live() && folded)
      if (!live()) return
      if (!ok) { folded = false; orb.hidden = false }
      save()
    }
    function minimize() {
      close()
      folded = true
      place()
    }
    orb.addEventListener('pointerdown', e => {
      if (!e.isPrimary || e.button !== 0) return
      dragged = false
      drag = { id: e.pointerId, x: e.clientX, y: e.clientY }
      orb.setPointerCapture(e.pointerId)
    })
    orb.addEventListener('pointermove', e => {
      if (drag?.id !== e.pointerId) return
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y
      if (!dragged && Math.hypot(dx, dy) < 7) return
      dragged = true
      orb.style.transform = 'translate(' + dx + 'px,' + dy + 'px)'
    })
    orb.addEventListener('pointerup', e => {
      if (drag?.id !== e.pointerId) return
      drag = null
      if (!dragged) return
      left = e.clientX < innerWidth / 2
      y = e.clientY / innerHeight
      position()
      save()
      if (Math.min(e.clientX, innerWidth - e.clientX) < 18) minimize()
    })
    orb.addEventListener('pointercancel', () => { drag = null; position() })

    function connect(event) {
      if (!live() || port || !frame || event.source !== frame.contentWindow ||
          event.data?.overlayReady !== true || !event.ports[0]) return
      port = event.ports[0]
      port.onmessage = handle
      // Focusing a just-created iframe can focus its initial blank page.
      // Wait for the sandbox's own document before handing it the keyboard.
      if (opened) {
        frame.focus({ preventScroll: true })
        send({ event: 'open', theme: themeNow(), boards: boards() })
      }
    }
    addEventListener('message', connect)
    function mount(html) {
      const lang = themeNow().lang.replace(/[^a-z-]/gi, '')
      const policy = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'"
      const doc = '<!doctype html><html lang="' + lang + '"><meta charset="utf-8">' +
        '<meta http-equiv="Content-Security-Policy" content="' + policy + '">' +
        '<script>(' + bootstrap.toString() + ')(' + API_VERSION + ',' + hasMember.toString() + ',' + themeVars.toString() + ',' + JSON.stringify(PLAIN_COLORS) + ',' + JSON.stringify(TOLD) + ',' + JSON.stringify(NOTICE_KINDS) + ',' + JSON.stringify(LIBRARY_METHODS) + ')</script>' + html
      frame = el('iframe', { title: name, sandbox: 'allow-scripts', referrerpolicy: 'no-referrer' })
      frame.srcdoc = doc
      told = 0
      let loaded = false
      frame.addEventListener('load', () => {
        if (loaded) destroyFrame()
        loaded = true
      })
      dialog.append(frame)
    }
    async function requestOpen() {
      if (!live() || loading || pending() || opened) return
      loading = true
      try {
        const doc = frame ? null : await api('/api/plugins/' + id + '/pages/overlay')
        if (!live() || pending()) return
        if (!frame && !doc?.html) throw new Error('NO_PAGE')
        opened = true
        epoch++
        dialog.showModal()
        observer.observe(document.documentElement, { attributes: true, attributeFilter: ['style', 'class', 'data-theme', 'data-style', 'data-color', 'lang'] })
        if (frame) {
          frame.focus({ preventScroll: true })
          send({ event: 'open', theme: themeNow(), boards: boards() })
        } else mount(doc.html)
      } catch {
        destroyFrame()
        if (live()) toast(t`没能打开插件悬浮窗，请重新打开插件后再试。`)
      } finally { loading = false }
    }

    function ask({ title, text, buttons }) {
      if (question || !Array.isArray(buttons) || buttons.length < 1 || buttons.length > 5) throw new Error('INVALID_DIALOG')
      const labels = buttons.map(label => textOf(label, 40))
      const head = textOf(title, 80), body = textOf(text, 1500)
      return new Promise(resolve => {
        closeQuestion = answer => {
          question.close()
          question.remove()
          question = closeQuestion = null
          resolve(answer)
        }
        question = el('dialog', { class: 'dialog overlay-question', 'aria-label': name }, [
          el('small', { text: t`来自插件「${name}」` }), el('h2', { text: head }), el('p', { text: body }),
          el('div', { class: 'row end' }, [
            button(t`取消`, 'btn ghost', () => closeQuestion(-1)),
            ...labels.map((label, i) => button(label, 'btn', () => closeQuestion(i))),
          ]),
        ])
        question.addEventListener('cancel', () => closeQuestion?.(-1))
        document.body.append(question)
        question.showModal()
      })
    }

    async function execute(method, args, valid) {
      const [value, change] = args
      if (method === 'close' || method === 'minimize') return
      if (method === 'getPrefs') return read(storage + 'prefs.' + id, {})
      if (method === 'setPrefs') {
        if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('INVALID_PREFERENCES')
        const json = JSON.stringify(value)
        if (new TextEncoder().encode(json).length > 16384) throw new Error('PREFERENCES_TOO_LARGE')
        localStorage.setItem(storage + 'prefs.' + id, json)
        return true
      }
      if (method === 'toast') {
        if (performance.now() - lastToast < 1500) throw new Error('BUSY')
        lastToast = performance.now()
        toast(name + ' · ' + textOf(value, 180))
        return true
      }
      if (method === 'dialog') {
        // Written as the other frames write it (a field, buttons as objects), it is theirs, and answers as theirs does.
        const whole = value && (value.input || (Array.isArray(value.buttons) && value.buttons.some(one => one && typeof one === 'object')))
        return whole ? askPage('uiDialog', value, contextOf(valid)) : ask(value)
      }
      if (REACH_NEEDS[method]) return library.execute(plugin, method, args, valid)
      throw new Error('UNKNOWN_METHOD')
    }

    const contextOf = (valid, clicked = false) => ({ overlay: true, frame: 'overlay-' + id, window: frame?.contentWindow ?? null, card: 'plugin:' + id, node: null, clicked, alive: valid })
    /** Asked of the page as the plugin's other frames ask it (PAGE_OPS). */
    async function pageOp(seq, op, given, valid) {
      const how = Object.prototype.hasOwnProperty.call(PAGE_OPS, op) ? PAGE_OPS[op] : null
      if (!how) throw new Error('NOT_ALLOWED')
      const args = { ...(given && typeof given === 'object' ? given : {}), ...(how.chat ? { chat: current().chatId } : {}) }
      const context = contextOf(valid, lastGesture > 0 && performance.now() - lastGesture < 1500)
      if (!how.opens || (how.when && !how.when(args)) || (args.action ?? 'open') !== 'open') return send({ seq, value: await askPage(op, args, context) })
      if (!['script', 'app'].includes(how.opens) && !plugin.pages[how.opens]) throw Object.assign(new Error('NO_PAGE'), { code: 'NO_PAGE' })
      // What it opens is under this window: put away first, back if it did not open.
      handing = true
      dialog.close()
      let value, problem
      try { value = await askPage(op, args, context) } catch (error) { problem = error }
      handing = false
      if (!opened) return
      if (problem || value === false || value?.ok === false) {
        dialog.showModal()
        if (problem) throw problem
        return send({ seq, value })
      }
      send({ seq, value })
      close()
    }

    async function handle({ data }) {
      if (!live() || !data) return
      if (data.gone) return destroyFrame()
      if (!opened || question) {
        if (data.seq) send({ seq: data.seq, error: 'BUSY', code: 'BUSY' })
        return
      }
      if (data.escape) return close()
      if (data.gesture) {
        if (data.press) pressed('plugin:' + id)
        lastGesture = performance.now()
        return
      }
      const { seq, method, args } = data
      const ticket = epoch
      const valid = () => live() && opened && epoch === ticket
      if (method === 'page') {
        try {
          await pageOp(seq, args?.[0], args?.[1], valid)
        } catch (error) {
          if (valid()) send({ seq, error: String(error?.message || error), code: typeof error?.code === 'string' ? error.code : 'failed' })
        }
        return
      }
      const need = Object.prototype.hasOwnProperty.call(needs, method) ? needs[method] : null
      try {
        if (!Array.isArray(args) || !(need ? can(need) : ['getPrefs', 'setPrefs', 'close', 'minimize'].includes(method))) throw new Error('NOT_ALLOWED')
        if (wantsGesture(method)) {
          if (!lastGesture || performance.now() - lastGesture > 1500) throw new Error('NEED_GESTURE')
          lastGesture = 0
        }
        const value = await execute(method, args, valid)
        if (!valid()) return
        const after = typeof value?.after === 'function' ? value.after : null
        send({ seq, value: after ? true : value })
        if (after) {
          close()
          await after()
        } else if (method === 'close') close()
        else if (method === 'minimize') minimize()
      } catch (error) {
        // A dialog written as the other frames write it says what is wrong with it as theirs does.
        const plain = /^[A-Z_]+$/.test(error?.message)
        const message = plain ? error.message : method === 'dialog' && error?.message ? String(error.message) : 'FAILED'
        if (valid()) send({ seq, error: message, code: plain ? message : 'failed' })
      }
    }
    /** Something for its code (an event, another frame's or plugin's message): heard while it is open. */
    function tell(event, value) {
      if (opened) send({ event, value })
    }
    const instance = {
      boards: now => { if (opened) send({ event: 'boards', boards: now }) },
      version, changed, place, dispose, tell,
      // Counted closed too: what it missed shows as a gap.
      told(event) {
        told++
        tell('told', { ...event, seq: told })
      },
    }
    return instance
  }
  return {
    refresh,
    /** Another chat is open. */
    changed: () => { for (const entry of entries.values()) entry.changed() },
    tell: (id, event, value) => entries.get(id)?.tell(event, value),
    /** CicaTavern.events (web/compat.js tellFrames), to all of them or `owner`'s. */
    told(kind, detail, owner = null) {
      if (!TOLD.includes(kind)) return
      for (const [id, entry] of entries) if (!owner || owner === 'plugin:' + id) entry.told({ kind, ...detail })
    },
    /** The player's sheet or the venue changed (web/compat.js broadcastSheet, broadcastSim). */
    boards: now => { for (const entry of entries.values()) entry.boards(now) },
    /** What the app saved (web/compat.js tellNotice): `hears(owner)`, whether that plugin may know. */
    notice(notice, hears) {
      for (const [id, entry] of entries) if (hears('plugin:' + id)) entry.tell('notice', notice)
    },
  }
}

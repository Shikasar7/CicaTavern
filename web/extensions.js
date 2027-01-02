// @ts-check
// 扩展 in the page (plans/86 第 3 节; server/extensions.mjs): code the player installed from a file or the workshop, run in this
// very page after the app has started. This file loads each, gives it `ctx` (the part that stays the same from version
// to version; everything else in the page is there to be used too, but may change), takes back what it registered when
// it is switched off, and sees to it that one that breaks the page does not keep the player out (安全模式).
// app.js loads this only when something is installed. The window that manages them is extensions-window.js.
import { t } from '/i18n.js'
import { FRAME_EVENT_KINDS } from '/shared/frame-events.js'

// What ctx.on hears: the frames' events, less the two about a frame's own panel and page, and the chat being changed for
// another, which a frame never lives to see.
export const EXTENSION_EVENTS = Object.freeze([...FRAME_EVENT_KINDS.filter(kind => kind !== 'panel.change' && kind !== 'page.change'), 'chat.open'])
/**
 * The elements an extension may count on from version to version (creator-kit/tutorial/12-扩展.md; test/extensions-page.test.mjs
 * checks they are there): the messages, one of them, its words, the input box, the send button, the top bar, the right column.
 */
export const STABLE_ELEMENTS = Object.freeze({
  messages: '#transcript', message: '#transcript .msg[data-id]', words: '.msg-body', input: '#input', send: '#send', topbar: '.topbar', right: '#right',
})
const DEVICE_KEY = 'cicatavern.extensions.device'
const SAID_KEY = 'cicatavern.extensions.said'
// Struck off once the page has run this long with them (a page that hangs never gets here).
const SETTLED_MS = 5000
// One that takes longer to start does not hold up the others.
const SLOW_MS = 8000
const STREAM_MS = 200
// What the app lays over the page without a <dialog>, closed by its own button.
const APP_OVER = '.pop-menu, .slab, .guide-panel, .script-window, .script-chips'
const OWNER = /\/extensions\/([a-z0-9-]+)\/[0-9a-f]{16}\//

const copyOf = value => (value === undefined || value === null ? value : JSON.parse(JSON.stringify(value)))
const wait = ms => new Promise(resolve => setTimeout(resolve, ms))

/** This browser's own name, made once: which device an extension is on for. (The phone app is one device whatever it says.) */
function deviceId() {
  try {
    const kept = localStorage.getItem(DEVICE_KEY)
    if (kept) return kept
  } catch {}
  const id = Array.from(crypto.getRandomValues(new Uint8Array(12)), byte => byte.toString(16).padStart(2, '0')).join('')
  try {
    localStorage.setItem(DEVICE_KEY, id)
  } catch {}
  return id
}

/** Words for the next start of the page to say (it is loaded again now). */
export function sayNextTime(text) {
  try {
    sessionStorage.setItem(SAID_KEY, text)
  } catch {}
}

/**
 * @param deps - { api, el, toast, guard, getChat(), getCard(), getSettings(), redraw() (the messages drawn anew, none kept
 *   from before), menusChanged(), reportError(kind, error), version, edition, registerCommand? (the page's command
 *   registry: slash-commands.js register), aboutToRun? (before the code of one runs), manage() (opens the window), goBack(id)
 *   (one's 退回 window) }
 */
export function initExtensions(deps) {
  const { api, el, toast, guard } = deps
  const device = deviceId()
  const running = new Map() // id → what makeOne gives
  const errors = new Map() // id → { at, message }: the last thing that went wrong in this page
  const names = new Map() // id → name, of all that ran in this page
  let bar = null

  // ─── One extension ──────────────────────────────────────────────────

  /** Something of one's went wrong: written in the error log under its name, kept for its row. */
  function failed(one, error) {
    errors.set(one.id, { at: Date.now(), message: String(error?.message ?? error ?? '') })
    // An error the server gave is in its log already, but not whose it was.
    deps.reportError('extension', { message: t`扩展「${one.name}」：${String(error?.message ?? error ?? '')}`, stack: String(error?.stack ?? '') })
  }
  /** `fn` called for one: what it throws, now or later, is its own and stops nothing else. */
  function call(one, fn, ...args) {
    try {
      const answer = fn(...args)
      if (typeof answer?.then === 'function') answer.then(null, error => failed(one, error))
      return answer
    } catch (error) {
      failed(one, error)
      return undefined
    }
  }
  const needsFunction = (fn, where) => {
    if (typeof fn !== 'function') throw new TypeError(t`${where} 要传一个函数`)
    return fn
  }

  function makeContext(one) {
    /** Kept until `off` is called or the extension is switched off, whichever is first. → off */
    const hold = (add, remove) => {
      add()
      const off = () => {
        if (!one.offs.delete(off)) return
        remove()
      }
      one.offs.add(off)
      return off
    }
    const addTo = (list, item, after = () => {}) => hold(() => { list.add(item); after() }, () => { list.delete(item); after() })

    const ui = {
      menu(entry) {
        const { label, run, place = 'input' } = entry ?? {}
        needsFunction(run, 'ctx.ui.menu({ run })')
        if (typeof label !== 'string' || !label.trim()) throw new TypeError(t`ctx.ui.menu 要写 label`)
        if (!['input', 'message'].includes(place)) throw new TypeError(t`ctx.ui.menu 的 place 只能是 input 或 message`)
        return addTo(one.menus, { label: label.trim(), run, place }, deps.menusChanged)
      },
      toast(text, { ms = 4000, action = null } = {}) {
        toast(String(text ?? ''), ms, action ? { action: { text: String(action.text ?? ''), run: () => call(one, needsFunction(action.run, 'action.run')) } } : {})
      },
      dialog: options => openDialog(options),
      settingsPage(render) {
        needsFunction(render, 'ctx.ui.settingsPage')
        return hold(() => { one.settings = render }, () => { if (one.settings === render) one.settings = null })
      },
      style(css) {
        const sheet = el('style', { text: String(css ?? '') })
        return hold(() => document.head.append(sheet), () => sheet.remove())
      },
    }

    let kept = null
    const readKept = () => {
      if (!kept) {
        kept = api(`/api/extensions/${one.id}/storage`).then(answer => answer.data)
        kept.catch(() => { kept = null })
      }
      return kept
    }
    const write = async body => {
      const { data } = await api(`/api/extensions/${one.id}/storage`, { method: 'PUT', body })
      kept = Promise.resolve(data)
    }
    const storage = {
      get: async (key, fallback) => {
        const data = await readKept()
        return Object.hasOwn(data, key) ? copyOf(data[key]) : fallback
      },
      all: async () => copyOf(await readKept()),
      set: (key, value) => write({ set: typeof key === 'object' && key ? key : { [key]: value } }),
      remove: (...keys) => write({ unset: keys.flat() }),
    }

    const ctx = {
      id: one.id,
      release: one.release,
      on(kind, fn) {
        needsFunction(fn, 'ctx.on')
        // As a frame's: one, a list, or '*' for all but the reply as it is written, which is asked for by its name.
        const kinds = kind === '*' ? EXTENSION_EVENTS.filter(name => name !== 'generation.stream') : [].concat(kind)
        const wrong = kinds.find(name => !EXTENSION_EVENTS.includes(name))
        if (wrong !== undefined || !kinds.length) throw new Error(t`没有叫「${String(wrong ?? kind)}」的事件`)
        const handler = { fn }
        const offs = kinds.map(name => {
          if (!one.hears.has(name)) one.hears.set(name, new Set())
          return addTo(one.hears.get(name), handler)
        })
        return () => { for (const off of offs) off() }
      },
      sendPipeline: {
        register(options) {
          const off = deps.sendPipeline.register(one, () => running.get(one.id) === one, options)
          return hold(() => {}, off)
        },
      },
      model: {
        list: () => deps.sendPipeline.list(one),
        quota: () => deps.sendPipeline.quota(one),
        budget: options => deps.sendPipeline.budget(one, options),
        generate: options => deps.sendPipeline.generate(one, options),
      },
      beforeSend: fn => addTo(one.before, { fn: needsFunction(fn, 'ctx.beforeSend') }),
      onRender(fn) {
        const handler = { fn: needsFunction(fn, 'ctx.onRender'), seen: new WeakSet() }
        one.drew = true
        const off = addTo(one.renders, handler)
        // The messages on screen already.
        const box = document.querySelector(STABLE_ELEMENTS.messages)
        if (box) drawnFor(one, handler, box)
        return off
      },
      ui,
      api: (path, /** @type {{ method?: string, body?: unknown }} */ { method, body } = {}) => api(String(path), { method: method ?? (body === undefined ? 'GET' : 'POST'), body }),
      storage,
      chat: () => chatNow(),
      card: () => copyOf(deps.getCard()),
      settings: () => copyOf(deps.getSettings()),
      app: Object.freeze({ version: deps.version, edition: deps.edition, platform: platformHere(), has: name => hasMember(ctx, name) }),
    }
    // ── ctx.command ── The one place where an extension's slash command goes into the page's registry (plans/86 第 4 节,
    // web/slash-commands.js): there while app.js passes `registerCommand`; without it ctx.app.has('command') is false.
    if (deps.registerCommand) {
      ctx.command = command => {
        needsFunction(command?.run, 'ctx.command({ run })')
        let remove = () => {}
        return hold(() => {
          try {
            remove = deps.registerCommand({ ...command, loose: true, owner: `ext:${one.id}`, from: one.name, alive: () => running.get(one.id) === one })
          } catch (error) {
            // Whose name it is by now depends on the chat that is open: it does without this command, not without the rest.
            if (error.code !== 'taken') throw error
            failed(one, error)
          }
        }, () => remove())
      }
    }
    return ctx
  }

  const makeOne = item => ({
    ...item, offs: new Set(), hears: new Map(), before: new Set(), renders: new Set(), menus: new Set(), settings: null, cleanup: null, seq: 0, drew: false,
  })

  /** Loaded and started. One that fails is taken away again, whole; the player hears of it. */
  async function load(item) {
    deps.aboutToRun?.()
    const one = makeOne(item)
    running.set(one.id, one)
    names.set(one.id, one.name)
    errors.delete(one.id)
    let link = null
    if (one.style) {
      link = el('link', { rel: 'stylesheet', href: one.style })
      document.head.append(link)
      one.offs.add(() => link.remove())
    }
    const work = (async () => {
      const module = await import(one.main)
      if (typeof module.activate !== 'function') throw new Error(t`${one.main.split('/').pop()} 没有导出 activate 函数`)
      const cleanup = await module.activate(makeContext(one))
      if (running.get(one.id) === one) one.cleanup = cleanup
      // Switched off before it had started.
      else if (typeof cleanup === 'function') call(one, cleanup)
    })().catch(error => {
      if (running.get(one.id) !== one) return
      failed(one, error)
      stop(one.id)
      toast(t`扩展「${one.name}」没能启动：${String(error?.message ?? error)}`, 8000, { action: { text: t`管理扩展`, run: () => deps.manage() } })
    })
    await Promise.race([work, wait(SLOW_MS)])
  }

  /** Out of the page: its own cleaning up, then everything registered with ctx. → whether it was running. */
  function stop(id) {
    const one = running.get(id)
    if (!one) return false
    running.delete(id)
    // The message it was looking at stays in the box.
    if (waiting?.one === one) waiting.end(false)
    if (typeof one.cleanup === 'function') call(one, one.cleanup)
    for (const off of [...one.offs]) {
      try {
        off()
      } catch (error) {
        failed(one, error)
      }
    }
    // What it did to the messages went with them.
    if (one.drew) deps.redraw()
    deps.menusChanged()
    return true
  }

  // ─── What the app tells them ────────────────────────────────────────

  function chatNow() {
    const chat = deps.getChat()
    if (!chat) return null
    return copyOf({ id: chat.id, title: chat.title, cardId: chat.cardId, state: chat.state ?? {}, messages: chat.path.map((node, index) => messageOf(chat, node, index)) })
  }
  const messageOf = (chat, node, index) => ({ nodeId: node.id, messageId: index, role: node.role === 'user' ? 'user' : 'assistant', text: node.text ?? '', raw: node.raw ?? node.text ?? '', latest: index === chat.path.length - 1 })

  /** An event to all that listen for it, each counted for itself (`missed`, as the frames have it, is never more than 0 here). */
  function tell(kind, detail = {}) {
    for (const one of [...running.values()]) {
      const handlers = one.hears.get(kind)
      if (!handlers?.size) continue
      const event = { kind, seq: ++one.seq, missed: 0, ...copyOf(detail) }
      for (const { fn } of [...handlers]) call(one, fn, event)
    }
  }
  let streaming = null
  let streamTimer = 0
  /** The reply being written, as often as the frames hear of it; null once it is over. */
  function stream(detail) {
    streaming = detail
    if (!detail) {
      clearTimeout(streamTimer)
      streamTimer = 0
    } else if (!streamTimer && [...running.values()].some(one => one.hears.get('generation.stream')?.size)) {
      streamTimer = setTimeout(() => {
        streamTimer = 0
        if (streaming) tell('generation.stream', streaming)
      }, STREAM_MS)
    }
  }

  /** The messages in `box` (one message, or all) that `handler` has not had, given to it. */
  function drawnFor(one, handler, box) {
    const chat = deps.getChat()
    if (!chat) return
    const places = new Map(chat.path.map((node, index) => [node.id, index]))
    for (const element of box.matches('.msg[data-id]') ? [box] : box.querySelectorAll('.msg[data-id]')) {
      const index = places.get(element.dataset.id)
      if (index === undefined || handler.seen.has(element)) continue
      handler.seen.add(element)
      call(one, handler.fn, { element, message: messageOf(chat, chat.path[index], index) })
    }
  }
  /** Messages drawn (`again`: one the app has just drawn over in place). */
  function drawn(box, again = false) {
    for (const one of [...running.values()]) {
      for (const handler of [...one.renders]) {
        if (again) handler.seen.delete(box)
        drawnFor(one, handler, box)
      }
    }
  }

  let sending = false
  let waiting = null // the extension the message waits for: { one, say(), end(answer) }
  /**
   * What the player is about to send, through each beforeSend in turn. → the words to send, or null: not now (one said
   * no, was switched off meanwhile, or the last press is still being looked at: whose turn it is is said again).
   */
  async function beforeSend(text) {
    if (sending) {
      waiting?.say()
      return null
    }
    sending = true
    try {
      let now = text
      for (const one of [...running.values()]) {
        for (const { fn } of [...one.before]) {
          const words = t`扩展「${one.name}」正在处理这条消息…`
          let end
          const ended = new Promise(resolve => { end = resolve })
          waiting = { one, end, say: () => toast(words, 60000, { action: { text: t`不等它，直接发`, run: () => end() } }) }
          // Said when it takes its time: the button looks dead otherwise. One that never answers can be left out.
          const slow = setTimeout(waiting.say, 1500)
          try {
            const answer = await Promise.race([fn(now), ended])
            if (answer === false) return null
            if (typeof answer === 'string') now = answer
          } catch (error) {
            failed(one, error)
            toast(t`扩展「${one.name}」处理这条消息时出错，照原来的文字发了`, 6000)
          } finally {
            clearTimeout(slow)
            waiting = null
            deps.hideToast(words)
          }
        }
      }
      return now
    } finally {
      sending = false
    }
  }

  /** The menu entries at a place: 'input' (by the input box) or 'message' (a message's ⋯; `message()` what it is), each one's under its name, as a plugin's (frame-ui.js). */
  function entries(place, message = () => undefined) {
    return [...running.values()].flatMap(one => {
      const own = [...one.menus].filter(menu => menu.place === place)
      return own.length ? [{ header: one.name }, ...own.map(menu => ({ icon: 'plugin', label: menu.label, onClick: () => call(one, menu.run, message()) }))] : []
    })
  }

  // ─── Windows ────────────────────────────────────────────────────────

  /**
   * A window of the app's own look. `body`: words or an element. `buttons`: [{ text, value, primary }].
   * → the value of the button pressed; null when closed any other way.
   * @param {{ title?: string, body?: string | Node, buttons?: { text: string, value?: unknown, primary?: boolean }[], wide?: boolean }} [options]
   */
  function openDialog({ title = '', body = '', buttons = [{ text: t`知道了`, value: true, primary: true }], wide = false } = {}) {
    return new Promise(resolve => {
      const box = el('dialog', { class: `dialog extension-dialog${wide ? ' wide' : ''}`, 'aria-label': String(title) })
      const finish = value => {
        if (box.open) box.close()
        box.remove()
        resolve(value)
      }
      box.addEventListener('close', () => finish(null))
      box.append(
        ...(title ? [el('h2', { text: String(title) })] : []),
        el('div', { class: 'extension-dialog-body' }, [body instanceof Node ? body : el('p', { text: String(body) })]),
        el('div', { class: 'row end' }, buttons.map(one => el('button', { type: 'button', class: `btn small${one.primary ? ' primary' : ''}`, text: String(one.text), onclick: () => finish(one.value ?? null) }))),
      )
      document.body.append(box)
      box.showModal()
    })
  }

  /** An extension's own settings (ctx.ui.settingsPage), in a window. */
  async function openSettings(id) {
    const one = running.get(id)
    if (!one?.settings) return
    const page = el('div', { class: 'extension-settings' })
    const done = call(one, one.settings, page)
    await openDialog({ title: one.name, body: page, wide: true, buttons: [{ text: t`完成`, primary: true }] })
    const leave = await done
    if (typeof leave === 'function') call(one, leave)
  }

  // ─── 安全模式 ────────────────────────────────────────────────────────

  let known = null // what is on the page before any of them ran
  let startedAt = 0 // the note of the start under way, on the server
  /**
   * What keeps the player from the settings: 'gone' (the page was emptied or hidden), 'covered' (something laid over
   * it), or ''. On a narrow screen the settings are in the drawer, so the button that opens it is looked for.
   */
  function trouble() {
    const app = document.getElementById('app')
    const settings = document.getElementById('open-settings')
    if (!app || !settings || app.getBoundingClientRect().height < 40) return 'gone'
    // A window with its own way to close it.
    if (document.querySelector('dialog[open]')) return ''
    let shown = false
    for (const button of [settings, document.getElementById('toggle-left')]) {
      const rect = button?.getBoundingClientRect()
      const x = rect && rect.left + rect.width / 2
      const y = rect && rect.top + rect.height / 2
      if (!rect?.width || !rect.height || x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) continue
      shown = true
      const top = document.elementFromPoint(x, y)
      if (!top || button.contains(top)) return ''
      // Something of the app's own over it (视觉小说, a menu) is the app's to close; a thing that came since is not.
      let outer = top
      while (outer.parentElement && outer.parentElement !== document.body && outer.parentElement !== app) outer = outer.parentElement
      if (known?.has(outer) || outer.matches(APP_OVER)) return ''
    }
    return shown ? 'covered' : 'gone'
  }
  let usual = ''
  const fine = () => {
    const now = trouble()
    // As it was before any ran (the settings put away on this screen): no doing of theirs.
    return !now || now === usual
  }
  const look = () => {
    known = new Set([...document.body.children, ...(document.getElementById('app')?.children ?? [])])
    usual = ''
    usual = trouble()
  }
  const strike = (more = {}, options = {}) => {
    if (!startedAt) return
    const ran = startedAt
    startedAt = 0
    fetch('/api/extensions/device', {
      method: 'PUT', headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: JSON.stringify({ device, ran, ...more }), ...options,
    }).catch(() => {})
  }
  // Left or loaded again before the time is up, with nothing wrong: that start was fine (several in a row are not: one of
  // them keeps loading the page again). A page that hangs never says so.
  addEventListener('pagehide', () => { if (startedAt && fine()) strike({ left: true }, { keepalive: true }) })
  let watching = 0
  function watch() {
    clearTimeout(watching)
    let rescue = null
    const check = () => {
      if (!startedAt) return
      // Its own line is not what it looks for over the buttons.
      if (rescue) rescue.style.visibility = 'hidden'
      if (fine()) {
        rescue?.remove()
        strike()
        return
      }
      if (rescue) rescue.style.visibility = ''
      else rescue = offerRescue()
      watching = setTimeout(check, 1000)
    }
    watching = setTimeout(check, SETTLED_MS)
  }

  const withoutThem = () => {
    const url = new URL(location.href)
    url.searchParams.set('extensions', 'off')
    location.replace(url)
  }
  /** On a page they broke: a way out that needs nothing of the page, not even its styles. */
  function offerRescue() {
    const box = document.createElement('div')
    box.id = 'extensions-rescue'
    box.setAttribute('popover', 'manual')
    box.style.cssText = 'all:initial;position:fixed;top:12px;right:12px;left:12px;margin:0 auto;max-width:460px;box-sizing:border-box;z-index:2147483647;display:flex;flex-wrap:wrap;gap:10px;align-items:center;justify-content:space-between;padding:12px 16px;border-radius:12px;background:#2b2723;color:#fff;font:14px/1.6 system-ui,sans-serif;box-shadow:0 8px 30px rgba(0,0,0,.4)'
    const text = document.createElement('span')
    text.style.cssText = 'flex:1 1 200px'
    text.textContent = t`页面好像被扩展弄坏了，设置点不到。`
    const button = document.createElement('button')
    button.type = 'button'
    button.textContent = t`不带扩展重新打开`
    button.style.cssText = 'all:initial;cursor:pointer;min-height:36px;padding:6px 14px;border-radius:999px;background:#fff;color:#2b2723;font:600 14px/1.5 system-ui,sans-serif'
    button.addEventListener('click', withoutThem)
    box.append(text, button)
    document.documentElement.append(box)
    try {
      box.showPopover?.()
    } catch {}
    return box
  }

  /** A line under the top bar that stays until answered. */
  function showBar(text, actions) {
    bar?.remove()
    bar = el('div', { class: 'banner extensions-bar', role: 'status' }, [
      el('span', { text }),
      el('span', { class: 'extensions-bar-actions' }, actions.map(one => el('button', { type: 'button', class: `btn small${one.primary ? ' primary' : ''}`, text: one.text, onclick: guard(async () => { await one.run() }) }))),
    ])
    const banner = document.getElementById('auth-banner')
    if (banner) banner.after(bar)
    else document.body.prepend(bar)
  }
  const hideBar = () => {
    bar?.remove()
    bar = null
  }

  /** The ones a start was stopped over run again now, `without` the one switched off first. */
  async function tryAgain(without = '') {
    await api('/api/extensions/device', { method: 'PUT', body: { device, again: true, ...(without ? { set: { [without]: false } } : {}) } })
    hideBar()
    await run()
  }

  async function run() {
    look()
    shut.clear()
    const begun = await api('/api/extensions/start', { method: 'POST', body: { device } })
    startedAt = begun.at ?? 0
    if (begun.stopped) {
      const { why, latest } = begun.stopped
      if (begun.locked.length) sayLocked(begun.locked)
      showBar({ restarts: t`两分钟里打开了三次，这次先没带扩展。`, reloads: t`页面接连自己重新打开，这次先没带扩展。` }[why] ?? t`上次带扩展启动没成功，这次先没带。`, [
        { text: t`全部再试`, primary: true, run: () => tryAgain() },
        ...(latest ? [{ text: t`只停用「${latest.name}」`, run: () => tryAgain(latest.id) }] : []),
        { text: t`管理扩展`, run: () => deps.manage() },
      ])
      return
    }
    if (begun.locked.length) sayLocked(begun.locked)
    // One locked while those before it were loading is not begun (follow).
    for (const item of begun.load) if (!shut.has(item.id)) await load(item)
    if (startedAt) watch()
    if (begun.outdated.length) {
      const list = begun.outdated.map(one => t`「${one.name}」`).join('')
      showBar(t`应用升级了，作者还没在这一版上测过${list}，先停用了。`, [
        { text: t`照样启用`, run: async () => {
          hideBar()
          const view = await api('/api/extensions/device', { method: 'PUT', body: { device, set: Object.fromEntries(begun.outdated.map(one => [one.id, true])) } })
          for (const { id } of begun.outdated) await start(view.items.find(item => item.id === id))
        } },
        { text: t`管理扩展`, run: () => { hideBar(); return deps.manage() } },
        { text: t`知道了`, primary: true, run: hideBar },
      ])
    }
  }

  /**
   * Named malicious by the workshop (server: locked), said once on each device. `ran`: the ids that were running in this
   * page, and have been stopped: what they did to the page by themselves goes when it is loaded again.
   */
  async function sayLocked(list, ran = []) {
    const here = list.some(({ id }) => ran.includes(id))
    const answer = await openDialog({
      title: list.length === 1 ? t`扩展「${list[0].name}」被标为恶意，已经停用` : t`${list.length} 个扩展被标为恶意，已经停用`,
      body: el('div', { class: 'extension-locked' }, [
        ...list.map(({ name, note }) => el('p', { text: note ? t`「${name}」：${note}` : t`「${name}」：工坊没有写原因。` })),
        el('ul', {}, [
          el('li', { text: t`它可能已经读到你的 API 密钥。建议到供应商的网站上换掉密钥，再把新的填进「模型供应商」。` }),
          el('li', { text: t`它在每台设备上都停用了，不能再打开。` }),
          el('li', { text: t`它可能改过你的对话、角色卡或设置。可以退回到装它之前，那之后写的剧情会丢掉。` }),
          here ? el('li', { text: t`它在这个页面里改过的东西，刷新以后才会消失。` }) : null,
        ].filter(Boolean)),
      ]),
      buttons: [
        ...(list.length === 1 ? [{ text: t`退回…`, value: 'back' }] : []),
        ...(here ? [{ text: t`知道了`, value: 'ok' }, { text: t`刷新页面`, value: 'reload', primary: true }] : [{ text: t`知道了`, value: 'ok', primary: true }]),
      ],
    })
    await api('/api/extensions/device', { method: 'PUT', body: { device, told: list.map(({ id }) => id) } }).catch(() => {})
    if (answer === 'reload') location.reload()
    if (answer === 'back') await deps.goBack(list[0].id)
  }
  let following = null
  const shut = new Set() // ids that may not run, as last heard: for a start under way
  /**
   * What runs here made what the server says it should be, after something changed elsewhere (a 下架 read, an update or
   * an uninstall in the workshop, another page): one locked, held or gone is stopped at once; one updated runs as its
   * new version. What is only switched on elsewhere waits for its own start.
   */
  function follow() {
    following = following ?? (async () => {
      const { items } = await api(`/api/extensions?device=${encodeURIComponent(device)}`)
      const ran = []
      shut.clear()
      for (const item of items) if (!item.runs) shut.add(item.id)
      for (const one of [...running.values()]) {
        const item = items.find(other => other.id === one.id)
        if (!item?.runs) {
          stop(one.id)
          ran.push(one.id)
        } else if (item.load.main !== one.main) await start(item)
      }
      const locked = items.filter(item => item.locked && !item.told)
      // Not waited for: another locked while this is still open is stopped all the same.
      if (locked.length && !document.querySelector('.extension-locked')) sayLocked(locked.map(({ id, name, locked: { note } }) => ({ id, name, note })), ran).catch(() => {})
    })().catch(() => {}).finally(() => { following = null }) // The server away: asked again when it is back (app.js noteAllChanged).
    return following
  }

  /** One switched on, installed or updated while the page is open: run now, noted like a start. */
  async function start(item) {
    stop(item?.id)
    if (!item?.runs) return
    if (!startedAt) look()
    const { at } = await api('/api/extensions/device', { method: 'PUT', body: { device, note: [item.id] } })
    // A start was stopped and still waits for the player's word: this one with it.
    if (!at) return
    startedAt = at
    await load(item.load)
    watch()
  }

  return {
    device,
    /** At the app's start, everything drawn. */
    async begin() {
      try {
        const said = sessionStorage.getItem(SAID_KEY)
        sessionStorage.removeItem(SAID_KEY)
        if (said) toast(said, 8000)
      } catch {}
      if (new URLSearchParams(location.search).get('extensions') === 'off') {
        showBar(t`这次没带扩展。`, [
          { text: t`带上扩展重新打开`, primary: true, run: () => {
            const url = new URL(location.href)
            url.searchParams.delete('extensions')
            location.replace(url)
          } },
          { text: t`管理扩展`, run: () => deps.manage() },
        ])
        return
      }
      await run()
    },
    start, stop, follow, tryAgain, openDialog, openSettings,
    /** Whether they are left out of this page by its address: switching one on is only for the next time. */
    leftOut: () => new URLSearchParams(location.search).get('extensions') === 'off',
    running: id => running.has(id),
    hasSettings: id => Boolean(running.get(id)?.settings),
    errorOf: id => errors.get(id) ?? null,
    told: (kind, detail, owner) => { if (!owner) tell(kind, detail) },
    stream,
    chatOpened: chat => tell('chat.open', { chatId: chat?.id ?? null, cardId: chat?.cardId ?? null }),
    drawn, beforeSend, entries,
    remindBeforeSend: () => waiting?.say(),
    get asksBeforeSend() { return [...running.values()].some(one => one.before.size) },
    /** Whose code an error came from, by the addresses in its stack; noted on its row. '' when nobody's. */
    blame(error) {
      const id = OWNER.exec(`${error?.stack ?? ''}`)?.[1]
      if (!id || !names.has(id)) return ''
      errors.set(id, { at: Date.now(), message: String(error?.message ?? error) })
      return names.get(id)
    },
  }
}

/** Whether ctx has a member: 'command', 'ui.menu', 'storage.get'… */
function hasMember(ctx, name) {
  let at = ctx
  for (const part of String(name).split('.')) {
    if (at === null || typeof at !== 'object' || !Object.hasOwn(at, part)) return false
    at = at[part]
  }
  return at !== undefined
}

/** What this page runs on: 'windows', 'mac', 'linux', 'android', 'ios' (a phone looking at a computer's page is the phone). */
function platformHere() {
  const agent = navigator.userAgent
  if (/Android/i.test(agent)) return 'android'
  if (/iPhone|iPad|iPod/i.test(agent)) return 'ios'
  if (/Windows/i.test(agent)) return 'windows'
  if (/Mac/i.test(agent)) return navigator.maxTouchPoints > 1 ? 'ios' : 'mac'
  return 'linux'
}

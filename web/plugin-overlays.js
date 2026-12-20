// Overlay pages never receive the chat frame's message history, storage,
// credentials or method table. One MessagePort per sandbox, closed on teardown.
import { t } from '/i18n.js'
import { pluginRunnable } from '/shared/plugin-state.js'
import { abilityWords } from '/shared/abilities.js'
import { DIRECT_CARD } from '/shared/basic.js'

// Serialized into srcdoc before any plugin code. A private channel, not
// window-wide events, carries the replies and user-gesture notifications.
function bootstrap() {
  const channel = new MessageChannel()
  const port = channel.port1
  const send = port.postMessage.bind(port)
  const pending = new Map()
  const listeners = new Map()
  let id = 0, visible = false, theme
  function call(method, ...args) {
    return new Promise((resolve, reject) => {
      if (!visible || pending.size >= 48) return reject(new Error('OVERLAY_NOT_READY'))
      const seq = ++id
      send({ seq, method, args })
      pending.set(seq, { resolve, reject })
    })
  }
  function listen(name, fn) {
    const set = listeners.get(name) || new Set()
    listeners.set(name, set)
    set.add(fn)
    if (name === 'open' && visible) Promise.resolve().then(() => visible && set.has(fn) && fn())
    return () => set.delete(fn)
  }
  port.onmessage = ({ data }) => {
    if (data.event) {
      if (data.event === 'close') {
        visible = false
        for (const item of pending.values()) item.reject(new Error('OVERLAY_CLOSED'))
        pending.clear()
      }
      if (data.event === 'open') visible = true
      if (data.theme) {
        theme = data.theme
        const root = document.documentElement
        root.lang = theme.lang
        for (const [key, color] of Object.entries(theme.colors)) root.style.setProperty(key, color)
      }
      for (const fn of listeners.get(data.event) || []) Promise.resolve().then(() => fn(data.value ?? data.theme))
      return
    }
    const item = pending.get(data.seq)
    if (!item) return
    pending.delete(data.seq)
    if (data.error) item.reject(new Error(data.error))
    else item.resolve(data.value)
  }
  const api = {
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
  }
  Object.defineProperty(window, 'CicaTavern', { value: api })
  for (const type of ['click', 'pointerup', 'keydown']) addEventListener(type, event => {
    if (!visible || !event.isTrusted || event.repeat) return
    if (event.key === 'Escape') return send({ escape: true })
    send({ gesture: true })
  }, true)
  addEventListener('pagehide', () => send({ gone: true }), { once: true })
  parent.postMessage({ overlayReady: true }, '*', [channel.port2])
}

const allowed = {
  navigationRead: ['cards', 'chats', 'recent', 'current', 'avatar'],
  navigationSwitch: ['openCard', 'openChat'],
  appUi: ['toast', 'screen', 'dialog'],
  libraryEdit: ['updateCard', 'renameChat'],
}
const needs = new Map(Object.entries(allowed).flatMap(([key, names]) => names.map(name => [name, key])))
const gesture = new Set(['openCard', 'openChat', 'screen', 'updateCard', 'renameChat', 'dialog'])
const storage = 'cicatavern.overlay.'
const keyFor = id => storage + id
const stamp = p => JSON.stringify([p.updatedAt, p.installedAt, p.workshopPrint, p.uses])
const read = (key, fallback) => {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback } catch { return fallback }
}
const textOf = (s, limit) => {
  if (typeof s !== 'string' || !s.trim() || s.length > limit) throw new Error('INVALID_TEXT')
  return s.trim()
}
const glyph = body => '<svg viewBox="0 0 24 24" aria-hidden="true">' + body + '</svg>'
const compass = glyph('<circle cx="12" cy="12" r="8.4" stroke-dasharray="3 3.6"/><path d="m16.6 7.4-2.8 6.4-6.4 2.8 2.8-6.4z" fill="currentColor" stroke="none"/>')
const closeIcon = glyph('<path d="m6 6 12 12M6 18 18 6"/>')
const foldIcon = glyph('<rect x="3.5" y="4" width="17" height="16" rx="4"/><path d="M15 4.5v15m-7-10 2.5 2.5L8 14.5"/>')

function themeNow() {
  const root = document.documentElement
  const style = getComputedStyle(root)
  const colors = {}
  for (const name of ['--surface', '--raised', '--ink', '--muted', '--accent', '--accent-soft']) {
    const color = style.getPropertyValue(name).trim()
    if (CSS.supports('color', color)) colors[name] = color
  }
  return { colors, lang: root.lang || 'zh-CN' }
}

// Re-encode pixels; never hand a plugin the card file behind a thumbnail URL.
async function thumbnail(card, url) {
  if (!card?.hasAvatar) return null
  const image = new Image()
  image.src = url(card)
  await image.decode()
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 96
  const side = Math.min(image.naturalWidth, image.naturalHeight)
  canvas.getContext('2d').drawImage(image, (image.naturalWidth - side) / 2, (image.naturalHeight - side) * .18, side, side, 0, 0, 96, 96)
  return canvas.toDataURL('image/png')
}

export function initOverlays({ api, el, toast, plugins, cards, current, pending, select, avatarThumb, dock, screens, editCard, rename }) {
  const entries = new Map()
  const words = abilityWords({ t })
  const recentKey = storage + 'visits'
  const history = read(recentKey, [])
  let visits = Array.isArray(history) ? history.filter(id => typeof id === 'string').slice(0, 64) : []
  const button = (name, cls, onclick, html) => el('button', {
    type: 'button', class: cls, onclick, 'aria-label': name, title: name, html, text: html ? null : name,
  })

  function visit(id) {
    if (id && visits[0] !== id && [...entries.values()].some(item => item.can('navigationRead'))) {
      visits = [id, ...visits.filter(other => other !== id)].slice(0, 64)
      try { localStorage.setItem(recentKey, JSON.stringify(visits)) } catch {}
    }
    for (const entry of entries.values()) entry.changed()
  }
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
    const requested = Object.keys(allowed).filter(code => plugin.uses.includes(code))
    let grants = state.version === version && Array.isArray(state.grants) ? state.grants.filter(code => requested.includes(code)) : null
    let left = state.left === true, folded = Boolean(state.folded)
    let y = Number.isFinite(state.y) ? state.y : .62
    // Additional tools start in the tray, never in a pile over the same text.
    if (entries.size && state.folded === undefined) folded = true
    const save = (permissionsChanged = false) => {
      try {
        localStorage.setItem(keyFor(id), JSON.stringify({ version, grants, left, y, folded }))
        return true
      } catch {
        if (permissionsChanged) {
          // A full store must not silently bring back an earlier consent.
          try { localStorage.removeItem(keyFor(id)) } catch {}
          alert(t`未能保存悬浮窗权限。请检查存储空间，重新确认前先关闭这个插件。`)
        }
        return false
      }
    }
    const can = code => Boolean(grants?.includes(code))
    const live = () => entries.get(id) === instance && plugins().some(p => p.id === id && available(p) && stamp(p) === version)
    let frame, port, access, question, closeQuestion, loading = false, opened = false
    let index, epoch = 0, lastGesture = 0, lastToast = -Infinity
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
      index = null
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
      index = null
      observer.disconnect()
      closeQuestion?.(-1)
      send({ event: 'close' })
      dialog.close()
    }
    dialog.addEventListener('cancel', event => { event.preventDefault(); close() })
    dialog.addEventListener('close', () => { if (!dialog.open) close() })
    function destroyFrame() {
      close()
      port?.close()
      port = null
      frame?.remove()
      frame = null
    }
    function dispose() {
      destroyFrame()
      access?.remove()
      removeEventListener('message', connect)
      dock(id, name, null)
      orb.remove()
      dialog.remove()
    }
    function permissions(launch = false) {
      if (access || !live()) return
      const inputs = requested.map(code => el('input', { type: 'checkbox', checked: can(code) }))
      const cancel = () => { access?.close(); access?.remove(); access = null }
      access = el('dialog', { class: 'dialog overlay-permissions', 'aria-label': name }, [
        el('h2', { text: t`「${name}」的悬浮窗权限` }),
        el('p', { class: 'hint', text: t`只勾选你愿意开放的功能。插件更新后需重新选择，可在插件设置里随时收回。` }),
        ...inputs.map((input, i) => el('label', {}, [input, el('span', { text: words[requested[i]].words })])),
        el('div', { class: 'row end' }, [
          button(t`取消`, 'btn ghost', cancel),
          button(t`保存选择`, 'btn primary overlay-approve', () => {
            if (!live()) return cancel()
            destroyFrame()
            grants = requested.filter((_, i) => inputs[i].checked)
            if (!save(true)) { grants = null; return }
            cancel()
            if (launch) requestOpen()
          }),
        ]),
      ])
      access.addEventListener('cancel', cancel)
      document.body.append(access)
      access.showModal()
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
      if (opened) send({ event: 'open', theme: themeNow() })
    }
    addEventListener('message', connect)
    function mount(html) {
      const lang = themeNow().lang.replace(/[^a-z-]/gi, '')
      const policy = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'"
      const doc = '<!doctype html><html lang="' + lang + '"><meta charset="utf-8">' +
        '<meta http-equiv="Content-Security-Policy" content="' + policy + '">' +
        '<script>(' + bootstrap.toString() + ')()</script>' + html
      frame = el('iframe', { title: name, sandbox: 'allow-scripts', referrerpolicy: 'no-referrer' })
      frame.srcdoc = doc
      let loaded = false
      frame.addEventListener('load', () => {
        if (loaded) destroyFrame()
        loaded = true
      })
      dialog.append(frame)
    }
    async function requestOpen() {
      if (!live() || loading || pending() || opened) return
      if (requested.length && grants === null) return permissions(true)
      loading = true
      try {
        const doc = frame ? null : await api('/api/plugins/' + id + '/pages/overlay')
        if (!live() || pending() || access) return
        if (!frame && !doc?.html) throw new Error('NO_PAGE')
        opened = true
        epoch++
        dialog.showModal()
        observer.observe(document.documentElement, { attributes: true, attributeFilter: ['style', 'class', 'data-theme', 'data-style', 'data-color', 'lang'] })
        if (frame) send({ event: 'open', theme: themeNow() })
        else mount(doc.html)
        frame.focus()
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

    function cardIndex() {
      const result = new Map(cards().filter(c => !c.archived || c.id === current().cardId).map(c => [c.id, c]))
      result.set(DIRECT_CARD, { id: DIRECT_CARD, name: t`直连对话` })
      return result
    }
    async function summaries() {
      if (!index) {
        const request = api('/api/chats').then(list => list.map(({ id, cardId, title, updatedAt, turns }) =>
          ({ id, cardId, title, updatedAt, turns })))
        index = request
        request.catch(() => { if (index === request) index = null })
      }
      const rows = await index
      const known = cardIndex()
      return rows.filter(row => known.has(row.cardId))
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
      if (method === 'current') return current()
      if (method === 'cards') return [...cardIndex().values()].map(({ id, name, group = '', favorite, pinned }) =>
        ({ id, name, group, favorite: Boolean(favorite), pinned: Boolean(pinned) }))
      if (method === 'avatar') return thumbnail(cardIndex().get(value), avatarThumb).catch(() => null)
      if (method === 'chats' || method === 'recent') {
        const rows = await summaries()
        if (method === 'chats') return value?.cardId == null ? rows : rows.filter(row => row.cardId === value.cardId)
        const rank = new Map(visits.map((id, i) => [id, i]))
        const limit = Number.isInteger(value?.limit) ? Math.max(0, Math.min(512, value.limit)) : 64
        return rows.sort((a, b) => (rank.get(a.id) ?? 99) - (rank.get(b.id) ?? 99)).slice(0, limit)
      }
      if (method === 'toast') {
        if (performance.now() - lastToast < 1500) throw new Error('BUSY')
        lastToast = performance.now()
        toast(name + ' · ' + textOf(value, 180))
        return true
      }
      if (method === 'dialog') return ask(value)
      if (method === 'screen') {
        if (typeof value !== 'string' || !Object.prototype.hasOwnProperty.call(screens, value)) throw new Error('UNKNOWN_SCREEN')
        if (value === 'memory' && !current().chatId) throw new Error('NO_CHAT')
        return { after: screens[value] }
      }

      if (pending()) throw new Error('BUSY')
      const row = method === 'openChat' || method === 'renameChat' ? (await summaries()).find(c => c.id === value) : null
      if (!valid() || pending()) throw new Error('STALE')
      const card = cardIndex().get(row?.cardId ?? value)
      if (!card || ((method === 'openChat' || method === 'renameChat') && !row)) throw new Error('NOT_FOUND')
      if (method === 'openCard' || method === 'openChat') return { after: () => select(card.id, row?.id ?? '') }
      if (method === 'renameChat') {
        const title = textOf(change, 80)
        if (!confirm(t`插件「${name}」要将「${card.name}」的对话「${row.title}」改名为「${title}」。允许吗？`)) return false
        if (!valid()) throw new Error('STALE')
        await rename(row.id, title)
        index = null
        return true
      }
      if (method === 'updateCard') {
        if (card.id === DIRECT_CARD || !change || typeof change !== 'object') throw new Error('INVALID_CARD')
        const patch = {}, lines = []
        for (const [key, setting] of Object.entries(change)) {
          if (key === 'group' && typeof setting === 'string' && setting.length <= 40) {
            patch.group = setting.trim()
            lines.push(patch.group ? t`移到分组「${patch.group}」` : t`移出分组`)
          } else if (key === 'favorite' && typeof setting === 'boolean') {
            patch.favorite = setting
            lines.push(setting ? t`收藏` : t`取消收藏`)
          } else if (key === 'pinned' && typeof setting === 'boolean') {
            patch.pinned = setting
            lines.push(setting ? t`置顶` : t`取消置顶`)
          } else throw new Error('INVALID_CHANGE')
        }
        if (!lines.length) throw new Error('INVALID_CHANGE')
        if (!confirm(t`插件「${name}」要调整角色卡「${card.name}」：${lines.join(t`、`)}。允许吗？`)) return false
        if (!valid()) throw new Error('STALE')
        await editCard(card.id, patch)
        return true
      }
      throw new Error('UNKNOWN_METHOD')
    }

    async function handle({ data }) {
      if (!live() || !data) return
      if (data.gone) return destroyFrame()
      if (!opened || question) {
        if (data.seq) send({ seq: data.seq, error: 'BUSY' })
        return
      }
      if (data.escape) return close()
      if (data.gesture) { lastGesture = performance.now(); return }
      const { seq, method, args } = data
      const ticket = epoch
      const valid = () => live() && opened && epoch === ticket
      const need = needs.get(method)
      try {
        if (!Array.isArray(args) || !(need ? can(need) : ['getPrefs', 'setPrefs', 'close', 'minimize'].includes(method))) throw new Error('NOT_ALLOWED')
        if (gesture.has(method)) {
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
        if (valid()) send({ seq, error: /^[A-Z_]+$/.test(error?.message) ? error.message : 'FAILED' })
      }
    }
    const instance = { version, can, changed, place, dispose, permissions }
    return instance
  }
  return { visit, refresh, permissions: id => entries.get(id)?.permissions() }
}

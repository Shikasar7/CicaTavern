// @ts-check
// What a card's or a plugin's code puts on the app's own page (CicaTavern.ui.menu, ui.message, ui.dialog: plans/80):
// entries in a message's ⋯ and by the input box, a line under a message, a dialog. The code says where and what in words;
// the app draws it, says whose it is, and tells the code when it is pressed. Nothing of it is kept: it goes with the
// frame that asked (another chat, the plugin off, its script loaded again), and that code puts it back when it runs.
import { frameKeys, frameListens, pressedFor } from '/compat.js'
import { t } from '/i18n.js'

const MOST_ITEMS = 8 // of one owner in one place
const MOST_MESSAGES = 200 // of one owner
const MOST_WAITING = 5 // dialogs of one owner, the open one with them
const TONES = ['info', 'good', 'warn']
const FOLD_PAST = 80 // characters of a note that may take more than its two lines

const clip = (value, most) => {
  const chars = Array.from(String(value ?? '').trim())
  return chars.length > most ? chars.slice(0, most - 1).join('') + '…' : chars.join('')
}
const oneLine = (value, most) => clip(String(value ?? '').replace(/\s+/g, ' '), most)

/**
 * @param options -
 *   nameOf: an owner (a card's id, plugin:<id>…) as the player knows it.
 *   orderOf: where an owner stands among the others (the plugins as they are listed).
 *   steady: run(what): the transcript read at its bottom stays there while `what` changes its height.
 *   pages: the plugins' whole pages, by the input box ahead of what their code put there: [{ owner, label, open }].
 *   onMenu: after what is by the input box changed.
 */
export function initFrameUi({ el, getChat, transcript, nameOf, orderOf, steady, pages, onMenu, showMessage }) {
  // `${owner}|${place}/${id}` → { by, where, key, label, hint, role }
  const items = new Map()
  // node id → owner → { by, badge, tone, note, buttons, open }
  const messages = new Map()
  // owner → its dialogs in turn, the first the one open: { by, spec, answer, box }
  const dialogs = new Map()

  // `alive`: said by a plugin's overlay for itself, which is no frame of these.
  const whoAsks = ({ frame, window, card, alive }) => ({ frame: document.querySelector(`iframe[data-frame="${CSS.escape(frame)}"]`), window, owner: card, alive })
  // The page that asked is still there: not taken down, not gone elsewhere.
  const alive = ({ frame, window, alive: own }) => own ? own() : frameListens(frame) && frameKeys.has(frame) && frame.contentWindow === window
  const press = (by, said) => {
    if (!alive(by)) return
    pressedFor(by.owner)
    by.window.postMessage({ agentTavernUi: said }, '*')
  }
  const inOrder = list => [...list].sort((a, b) => orderOf(a.by.owner) - orderOf(b.by.owner))

  // ─── what is left of a frame that is gone ───
  let watching = 0
  const watch = () => {
    if (!watching) watching = setInterval(sweep, 1000)
  }
  function sweep() {
    let menu = false
    for (const [key, item] of items) if (!alive(item.by)) menu = items.delete(key) || menu
    const changed = []
    for (const [node, notes] of messages) {
      for (const [owner, note] of notes) if (!alive(note.by)) {
        notes.delete(owner)
        changed.push(node)
      }
      if (!notes.size) messages.delete(node)
    }
    for (const line of dialogs.values()) for (const one of [...line]) if (!alive(one.by)) one.box ? one.box.close() : line.splice(line.indexOf(one), 1)
    if (menu) onMenu()
    for (const node of new Set(changed)) redraw(node)
    if (!items.size && !messages.size && !dialogs.size) {
      clearInterval(watching)
      watching = 0
    }
  }

  // ─── menus ───
  const itemsOf = (where, role = '') => [...items.values()].filter(item => item.where === where && (!item.role || item.role === role) && alive(item.by))
  /** What was put in a place, as popMenu's entries: each owner's under its name. `said`: what the press tells the code. */
  function entries(where, said = () => ({}), role = '') {
    let owner = null
    const whole = where === 'chat' ? pages().map(({ owner, label, open }) => ({ by: { owner }, label, hint: '', open })) : []
    return inOrder([...whole, ...itemsOf(where, role)]).flatMap(item => {
      const head = item.by.owner === owner ? [] : [{ header: nameOf(owner = item.by.owner) }]
      return [...head, { icon: 'plugin', label: item.label, sub: item.hint, onClick: item.open ?? (() => {
        const what = said()
        if (what) press(item.by, { kind: 'menu', key: item.key, ...what })
      }) }]
    })
  }
  function setMenu({ add, key, where, label, hint, role }, context) {
    const by = whoAsks(context)
    const at = `${by.owner}|${key}`
    if (!add) {
      // Another frame of the owner's may have put its own there since.
      if (items.get(at)?.by.frame === by.frame && items.delete(at)) onMenu()
      return
    }
    if (!['message', 'chat'].includes(where)) throw new Error(t`这个应用没有这个菜单位置：${String(where)}`)
    if (!items.has(at) && [...items.values()].filter(item => item.by.owner === by.owner && item.where === where && alive(item.by)).length >= MOST_ITEMS) {
      throw new Error(t`「${nameOf(by.owner)}」往同一处加的菜单项超过了 ${MOST_ITEMS} 个，多的没有加`)
    }
    items.set(at, { by, where, key: String(key), label: oneLine(label, 24), hint: oneLine(hint, 60), role })
    watch()
    onMenu()
  }

  // ─── under a message ───
  function setMessage({ messageId, badge, tone, note, buttons }, context) {
    const by = whoAsks(context)
    const path = getChat()?.path ?? []
    const node = Number.isInteger(messageId) ? path.at(messageId < 0 || messageId < path.length ? messageId : path.length) : null
    if (!node) return null
    const said = {
      by, open: messages.get(node.id)?.get(by.owner)?.open === true,
      badge: oneLine(badge, 24), tone: TONES.includes(tone) ? tone : 'info', note: clip(note, 300),
      buttons: (Array.isArray(buttons) ? buttons : []).slice(0, 3).map(label => oneLine(label, 16)),
    }
    const notes = messages.get(node.id) ?? new Map()
    if (!said.badge && !said.note && !said.buttons.length) {
      if (!notes.delete(by.owner)) return node.id
      if (!notes.size) messages.delete(node.id)
    } else {
      if (!notes.has(by.owner) && [...messages.values()].filter(one => one.has(by.owner)).length >= MOST_MESSAGES) {
        throw new Error(t`「${nameOf(by.owner)}」在消息下面挂的内容超过了 ${MOST_MESSAGES} 条，先去掉一些`)
      }
      notes.set(by.owner, said)
      messages.set(node.id, notes)
      watch()
    }
    redraw(node.id)
    return node.id
  }
  function drawn(nodeId) {
    const notes = inOrder([...(messages.get(nodeId)?.values() ?? [])].filter(note => alive(note.by)))
    if (!notes.length) return null
    return el('div', { class: 'frame-notes', role: 'group', 'aria-label': t`插件和卡挂的内容` }, notes.map(note => {
      const long = note.note.includes('\n') || Array.from(note.note).length > FOLD_PAST
      const text = !note.note ? null : long
        ? el('button', { type: 'button', class: `frame-note-text${note.open ? ' open' : ''}`, 'aria-expanded': String(note.open), text: note.note, onclick: event => {
            note.open = !note.open
            event.currentTarget.classList.toggle('open', note.open)
            event.currentTarget.setAttribute('aria-expanded', String(note.open))
          } })
        : el('span', { class: 'frame-note-text open', text: note.note })
      return el('div', { class: 'frame-note' }, [
        el('span', { class: 'frame-note-by', text: nameOf(note.by.owner) }),
        note.badge ? el('span', { class: `chip ${note.tone}`, text: note.badge }) : null,
        text,
        note.buttons.length ? el('span', { class: 'frame-note-acts' }, note.buttons.map((label, button) => el('button', { type: 'button', class: 'btn small', text: label, onclick: () => {
          const messageId = getChat()?.path.findIndex(one => one.id === nodeId) ?? -1
          if (messageId >= 0) press(note.by, { kind: 'message', node: nodeId, button, messageId, nodeId })
        } }))) : null,
      ])
    }))
  }
  /** A message's article with what is under it as it is now. */
  function place(article, nodeId) {
    const old = article.querySelector(':scope > .frame-notes')
    if (!old && !messages.has(nodeId)) return
    old?.remove()
    const now = drawn(nodeId)
    if (now) (article.querySelector(':scope > .msg-tools') ?? article.querySelector(':scope > .msg-body') ?? article.lastElementChild)?.after(now)
  }
  function redraw(nodeId) {
    const article = transcript.querySelector(`.msg[data-id="${CSS.escape(nodeId)}"]`)
    if (article) steady(() => place(article, nodeId))
  }
  /** The transcript was drawn again: an article kept from before has what was under it then. */
  function sync() {
    if (!messages.size && !transcript.querySelector('.frame-notes')) return
    for (const article of transcript.querySelectorAll('.msg[data-id]')) place(article, article.dataset.id)
  }

  // ─── dialogs ───
  function ask({ title, text, buttons, input }, context) {
    const by = whoAsks(context)
    const spec = {
      title: oneLine(title, 60), text: clip(text, 2000),
      buttons: (Array.isArray(buttons) ? buttons : []).slice(0, 3).map((one, i) => ({ i, label: oneLine(one?.label, 24), danger: one?.danger === true })).filter(one => one.label),
      input: input ? { value: String(input.value ?? '').slice(0, 20000), placeholder: oneLine(input.placeholder, 60), long: input.long === true } : null,
    }
    if (!spec.title && !spec.text) throw new Error(t`对话框要写标题或内容`)
    if (!spec.buttons.length) spec.buttons.push({ i: 0, label: spec.input ? t`确定` : t`知道了`, danger: false })
    const line = dialogs.get(by.owner) ?? []
    if (line.length >= MOST_WAITING) throw new Error(t`「${nameOf(by.owner)}」已经有 ${MOST_WAITING} 个对话框在等，这个没有弹`)
    dialogs.set(by.owner, line)
    watch()
    return new Promise(answer => {
      line.push({ by, spec, answer, box: null })
      if (line.length === 1) show(line)
    })
  }
  function show(line) {
    const [one] = line
    const { spec, by } = one
    const field = spec.input ? el(spec.input.long ? 'textarea' : 'input', { class: 'frame-ask-input', placeholder: spec.input.placeholder, 'aria-label': spec.input.placeholder || spec.title || t`填写`, ...(spec.input.long ? { rows: 5 } : { type: 'text' }) }) : null
    if (field) field.value = spec.input.value
    /** @type {{ closed?: boolean, button?: number, text?: string }} */
    let said = { closed: true }
    const pick = button => {
      said = { button, ...(field ? { text: field.value } : {}) }
      box.close()
    }
    const box = one.box = el('dialog', { class: 'dialog frame-ask', 'aria-label': spec.title || nameOf(by.owner) }, [
      el('p', { class: 'frame-ask-by', text: nameOf(by.owner) }),
      spec.title ? el('h2', { text: spec.title }) : null,
      spec.text ? el('p', { class: 'frame-ask-text', text: spec.text }) : null,
      field,
      el('div', { class: 'row frame-ask-acts' }, spec.buttons.map(({ i, label, danger }, at) => el('button', { type: 'button', class: `btn${danger ? ' danger' : at ? '' : ' primary'}`, text: label, onclick: () => pick(i) }))),
    ].filter(Boolean))
    // Enter in a field of one line is its first button; not the Enter that ends a word being composed.
    if (field && !spec.input.long) field.addEventListener('keydown', event => {
      if (event.key !== 'Enter' || event.isComposing) return
      event.preventDefault()
      pick(spec.buttons[0].i)
    })
    box.addEventListener('click', event => {
      if (event.target === box) box.close()
    })
    box.addEventListener('close', () => {
      box.remove()
      if (said.closed !== true && alive(by)) pressedFor(by.owner)
      one.answer(said)
      line.shift()
      while (line.length && !alive(line[0].by)) line.shift()
      if (line.length) show(line)
      else if (dialogs.get(by.owner) === line) dialogs.delete(by.owner)
    })
    document.body.append(box)
    box.showModal()
    field?.focus()
  }

  return {
    entries, place, sync,
    has: (where, role) => itemsOf(where, role).length > 0 || (where === 'chat' && pages().length > 0),
    // What the frames ask (compat.js installFrameBridge).
    handlers: {
      uiMenu: setMenu,
      uiMessage: setMessage,
      uiDialog: ask,
      uiScroll({ messageId }) {
        const path = getChat()?.path ?? []
        const node = Number.isInteger(messageId) ? path.at(messageId < 0 || messageId < path.length ? messageId : path.length) : null
        return node ? showMessage(node.id) : false
      },
    },
  }
}

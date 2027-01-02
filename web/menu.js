// @ts-check
// The settings windows' layout (设置, 配图与声音): a menu of panels whose rows
// each open one part on its own page, or run an action (another window). The
// title row and the save row stay in place while the middle scrolls. From a
// page, 返回 (the close button there), a click outside the window or Esc goes
// back to the menu; on the menu, or on a page the window was opened straight
// to, they close it, asking first when something typed is not saved. Everything stays
// in one form, so one 保存 saves every part.
import { t } from '/i18n.js'
import { inputQuery } from '/finger.js'
import { guideMark } from '/manual-links.js'

// Line icons in the app's stroke style (style.css draws them).
export const MENU_ICONS = {
  picture: '<svg viewBox="0 0 20 20"><rect x="3" y="4" width="14" height="12" rx="2.5"/><circle cx="7.6" cy="8.4" r="1.4"/><path d="m3.6 14.6 4.1-4 3.1 3 2.1-2 3.5 3.3"/></svg>',
  voice: '<svg viewBox="0 0 20 20"><path d="M3.5 8.2v3.6h2.8L10 15V5L6.3 8.2z"/><path d="M13.2 7.4a3.6 3.6 0 0 1 0 5.2M15.4 5.2a6.8 6.8 0 0 1 0 9.6"/></svg>',
  mic: '<svg viewBox="0 0 20 20"><rect x="7.4" y="2.8" width="5.2" height="9.2" rx="2.6"/><path d="M4.6 9.6a5.4 5.4 0 0 0 10.8 0M10 15v2.4"/></svg>',
  model: '<svg viewBox="0 0 20 20"><rect x="5" y="5" width="10" height="10" rx="2.5"/><path d="M8 2.8v2.2M12 2.8v2.2M8 15v2.2M12 15v2.2M2.8 8h2.2M2.8 12h2.2M15 8h2.2M15 12h2.2"/></svg>',
  write: '<svg viewBox="0 0 20 20"><path d="M4 16h3.2l8.4-8.4a1.9 1.9 0 0 0-2.7-2.7L4.5 13.3z"/><path d="m11.8 6 2.7 2.7"/></svg>',
  book: '<svg viewBox="0 0 20 20"><path d="M10 5.6C8.6 4.5 6.6 4 4 4v11c2.6 0 4.6.5 6 1.6 1.4-1.1 3.4-1.6 6-1.6V4c-2.6 0-4.6.5-6 1.6z"/><path d="M10 5.6v11"/></svg>',
  link: '<svg viewBox="0 0 20 20"><circle cx="10" cy="10" r="6.5"/><path d="M3.5 10h13M10 3.5c1.8 1.8 2.7 4 2.7 6.5s-.9 4.7-2.7 6.5c-1.8-1.8-2.7-4-2.7-6.5s.9-4.7 2.7-6.5"/></svg>',
  workshop: '<svg viewBox="0 0 20 20"><path d="M3.5 8.5 10 4l6.5 4.5"/><path d="M5 8v7.5h10V8"/><path d="M8.5 15.5v-4h3v4"/></svg>',
  tools: '<svg viewBox="0 0 20 20"><path d="M4 6h7M15 6h1M4 14h1M9 14h7"/><circle cx="13" cy="6" r="2"/><circle cx="7" cy="14" r="2"/></svg>',
}
// What can be done with a message (app.js renderNode) and with a picture under it (media.js), in the same stroke.
const line = paths => `<svg viewBox="0 0 20 20" aria-hidden="true">${paths}</svg>`
export const ACTION_ICONS = {
  plugin: line('<path d="M8 4.6a1.9 1.9 0 0 1 3.8 0V6H15a1.2 1.2 0 0 1 1.2 1.2v2.6h-1.4a1.9 1.9 0 0 0 0 3.8h1.4v1.7a1.2 1.2 0 0 1-1.2 1.2H5a1.2 1.2 0 0 1-1.2-1.2V7.2A1.2 1.2 0 0 1 5 6h3z"/>'),
  redo: line('<path d="M15.6 8.2A6 6 0 1 0 16 11"/><path d="M16.2 4.4v4h-4"/>'),
  more: line('<path d="M4.6 10h.01M10 10h.01M15.4 10h.01" stroke-width="2.4"/>'),
  copy: line('<rect x="7" y="7" width="9.5" height="9.5" rx="2.2"/><path d="M13 7V5.2A1.7 1.7 0 0 0 11.3 3.5H5.2a1.7 1.7 0 0 0-1.7 1.7v6.1A1.7 1.7 0 0 0 5.2 13H7"/>'),
  done: line('<path d="m4.5 10.5 3.5 3.5 7.5-8"/>'),
  edit: MENU_ICONS.write,
  picture: MENU_ICONS.picture,
  voice: MENU_ICONS.voice,
  stop: line('<rect x="6" y="6" width="8" height="8" rx="1.8"/>'),
  library: line('<path d="M5 3.8h8.2A1.8 1.8 0 0 1 15 5.6v10.6l-5-2.6-5 2.6z"/><path d="M8 7.4h4"/>'),
  upload: line('<path d="M4 13.5v1.3a1.7 1.7 0 0 0 1.7 1.7h8.6a1.7 1.7 0 0 0 1.7-1.7v-1.3"/><path d="M10 12.6V3.8M6.8 6.8 10 3.6l3.2 3.2"/>'),
  save: line('<path d="M4 13.5v1.3a1.7 1.7 0 0 0 1.7 1.7h8.6a1.7 1.7 0 0 0 1.7-1.7v-1.3"/><path d="M10 3.6v8.8M6.8 9.4l3.2 3.2 3.2-3.2"/>'),
  onward: line('<path d="M3.5 6h9M3.5 10h6M3.5 14h4"/><path d="m12.5 10.5 4 3.2-4 3.2z"/>'),
  branch: line('<circle cx="5.5" cy="4.8" r="1.8"/><circle cx="5.5" cy="15.2" r="1.8"/><circle cx="14.5" cy="6.8" r="1.8"/><path d="M5.5 6.6v6.8M14.5 8.6c0 3.4-9 1.6-9 4.6"/>'),
  fork: line('<path d="M4 5.6a1.8 1.8 0 0 1 1.8-1.8h8.4A1.8 1.8 0 0 1 16 5.6v6a1.8 1.8 0 0 1-1.8 1.8H9.2l-3.4 3v-3A1.8 1.8 0 0 1 4 11.6z"/><path d="M10 6.6v4M8 8.6h4"/>'),
  back: line('<path d="M7.4 4.6 3.6 8.4l3.8 3.8"/><path d="M4 8.4h7.4a4.4 4.4 0 0 1 0 8.8H8.6"/>'),
  hide: line('<path d="M3 10s2.6-4.6 7-4.6S17 10 17 10s-2.6 4.6-7 4.6S3 10 3 10z"/><path d="m4.4 16 11.2-12"/>'),
  show: line('<path d="M3 10s2.6-4.6 7-4.6S17 10 17 10s-2.6 4.6-7 4.6S3 10 3 10z"/><circle cx="10" cy="10" r="1.9"/>'),
  facts: line('<path d="M4 5.5h12M4 10h12M4 14.5h7"/>'),
  remove: line('<path d="M4.5 6h11M8 6V4.3h4V6M6 6l.7 9.6a1.4 1.4 0 0 0 1.4 1.3h3.8a1.4 1.4 0 0 0 1.4-1.3L14 6"/>'),
  warn: line('<path d="M10 3.8 17 16H3z"/><path d="M10 8.4v3.4M10 14v.1"/>'),
  resend: line('<path d="M16.5 3.5 9 11M16.5 3.5l-4.6 13L9 11 3.5 8.1z"/>'),
  swap: line('<path d="M4 7h10.5M11.6 4l3 3-3 3M16 13H5.5M8.4 10l-3 3 3 3"/>'),
  wear: line('<path d="M7.2 3.6 3.4 5.8l1.4 3.4 1.7-.7v7.9h7V8.5l1.7.7 1.4-3.4-3.8-2.2a2.9 2.9 0 0 1-5.6 0z"/>'),
  star: line('<rect x="3.5" y="4.5" width="13" height="11" rx="1.7"/><path d="M6.4 4.5v11M13.6 4.5v11M3.5 10h13"/>'),
  old: line('<circle cx="10" cy="10" r="6.5"/><path d="M10 6.4V10l2.6 1.6"/>'),
  left: line('<path d="m12 5-5 5 5 5"/>'),
  right: line('<path d="m8 5 5 5-5 5"/>'),
  down: line('<path d="m5 8 5 5 5-5"/>'),
}
const ICON_NEXT = '<svg viewBox="0 0 20 20"><path d="m8 5 5 5-5 5"/></svg>'
const ICON_OPEN = '<svg viewBox="0 0 20 20"><path d="M9 4.5H6A1.5 1.5 0 0 0 4.5 6v8A1.5 1.5 0 0 0 6 15.5h8a1.5 1.5 0 0 0 1.5-1.5v-3"/><path d="M11.5 4.5h4v4M15.5 4.5 9.5 10.5"/></svg>'
const ICON_BACK = '<svg viewBox="0 0 20 20"><path d="m12 5-5 5 5 5"/></svg>'

/** A change that waits for 保存: a named field, not a file picker, not a key field (those save at once). */
export const countsAsEdit = target => Boolean(target?.name) && target.type !== 'file' && !/Key$/.test(target.name)

// Boxes the player has been in (createMenu notes them), by hand or with Tab.
const visited = new WeakSet()
/**
 * Whether what a box holds was put there by the browser, not the player: filled in from a saved sign-in as the window
 * opened (a user name in the box before a key's, the password in the key's), in a box the player has not been in.
 */
export function filledByBrowser(box) {
  if (!box?.matches || visited.has(box)) return false
  // Each on its own: a browser that does not know the one refuses the whole selector.
  return [':autofill', ':-webkit-autofill'].some(state => {
    try {
      return box.matches(state)
    } catch {
      return false
    }
  })
}

/**
 * The line in a panel that says whose settings follow: a card's picture (or its
 * first letter), its name and a note.
 */
export function whoLine(el, { cardId, name, note }) {
  const letter = el('span', { class: 'menu-who-mark letter', text: (name || t`卡`).slice(0, 1) })
  let mark = letter
  if (cardId) {
    mark = el('img', { class: 'menu-who-mark', src: `/api/cards/${cardId}/avatar`, alt: '' })
    mark.addEventListener('error', () => mark.replaceWith(letter), { once: true })
  }
  return el('div', { class: 'menu-who' }, [mark, el('span', { class: 'menu-who-name', text: name || t`这张卡` }), el('span', { class: 'menu-who-note', text: note })])
}

let comboCount = 0

/**
 * A text box with a list to pick from, the name still typed by hand when it is not listed: a model a service offers, say.
 * Not <input list>: a browser offers only what matches the text already in the box, so a filled box offers nothing,
 * and an Android system WebView may draw no list at all. This list opens under the box inside the page, not as a popup,
 * so a window that scrolls scrolls to it, on any screen.
 * @param el - the page's element helper.
 * @param input - the text box; its name, form and change handlers stay as they are.
 * @param options - () => the names, read each time the list opens; [name, note] for one with a word on it beside.
 * @param empty - what the arrow says while there are none.
 * @returns box to place instead of the input; open() to show the list once there is something new in it.
 */
export function comboBox(el, { input, options, empty = '' }) {
  const id = `combo-${++comboCount}`
  const list = el('span', { id, class: 'combo-list', role: 'listbox', hidden: true })
  const arrow = el('button', { type: 'button', class: 'combo-arrow', tabindex: '-1', title: t`展开列表`, 'aria-label': t`展开列表`, html: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="m5.5 8 4.5 4.5L14.5 8" /></svg>' })
  const box = el('span', { class: 'combo' }, [input, arrow, list])
  for (const [name, value] of Object.entries({ role: 'combobox', autocomplete: 'off', 'aria-autocomplete': 'list', 'aria-expanded': 'false', 'aria-controls': id })) input.setAttribute(name, value)
  /** name → its note ('' for none), each name once. */
  const offered = () => {
    const out = new Map()
    for (const item of options()) {
      const [name, note = ''] = Array.isArray(item) ? item : [item]
      if (name && !out.has(name)) out.set(name, note)
    }
    return out
  }
  const names = () => [...offered().keys()]
  // A finger's keyboard would cover the list: only a mouse gets the box focused for it.
  const focusBox = () => { if (inputQuery('(hover: hover) and (pointer: fine)').matches) input.focus({ preventScroll: true }) }
  let rows = []
  let active = -1
  let picking = false

  const outside = event => { if (!box.contains(event.target)) close() }
  function close() {
    if (list.hidden) return
    list.hidden = true
    box.classList.remove('open')
    input.setAttribute('aria-expanded', 'false')
    input.removeAttribute('aria-activedescendant')
    document.removeEventListener('pointerdown', outside, true)
  }

  function mark(index) {
    list.querySelector('.active')?.classList.remove('active')
    active = index
    const row = list.children[index]
    if (!row) return input.removeAttribute('aria-activedescendant')
    row.classList.add('active')
    input.setAttribute('aria-activedescendant', row.id)
    if (row.offsetTop < list.scrollTop) list.scrollTop = row.offsetTop
    else if (row.offsetTop + row.offsetHeight > list.scrollTop + list.clientHeight) list.scrollTop = row.offsetTop + row.offsetHeight - list.clientHeight
  }

  function pick(name) {
    input.value = name
    picking = true
    input.dispatchEvent(new Event('input', { bubbles: true }))
    picking = false
    input.dispatchEvent(new Event('change', { bubbles: true }))
    close()
    focusBox()
  }

  /** Every name for an empty query; what has all its words otherwise, or no list when nothing does. */
  function show(query) {
    const terms = query.toLowerCase().split(/\s+/).filter(Boolean)
    const notes = offered()
    const all = [...notes.keys()]
    const current = input.value.trim()
    rows = all.filter(name => terms.every(term => `${name} ${notes.get(name)}`.toLowerCase().includes(term)))
    if (!rows.length && (all.length || !empty || query)) return close()
    list.replaceChildren(...(rows.length
      ? rows.map((name, i) => el('button', { type: 'button', id: `${id}-${i}`, class: `combo-option${name === current ? ' current' : ''}`, role: 'option', 'aria-selected': String(name === current), onclick: () => pick(name) }, [name, notes.get(name) ? el('span', { class: 'combo-note', text: notes.get(name) }) : null]))
      : [el('span', { class: 'combo-empty', text: empty })]))
    if (list.hidden) document.addEventListener('pointerdown', outside, true)
    list.hidden = false
    box.classList.add('open')
    input.setAttribute('aria-expanded', 'true')
    list.scrollTop = 0
    mark(terms.length ? -1 : rows.indexOf(current))
    list.scrollIntoView({ block: 'nearest' })
  }

  input.addEventListener('input', () => { if (!picking) show(input.value) })
  input.addEventListener('click', () => { if (list.hidden && names().length) show('') })
  input.addEventListener('keydown', event => {
    if (event.isComposing) return
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      if (list.hidden) show('')
      else if (rows.length) mark((active + (event.key === 'ArrowDown' ? 1 : rows.length - (active < 0 ? 0 : 1))) % rows.length)
    } else if (event.key === 'Tab') close()
    else if (list.hidden) return
    else if (event.key === 'Enter') {
      // Not the form's Enter while the list is what is being answered: what was typed stays when no row is lit.
      event.preventDefault()
      if (active >= 0) pick(rows[active])
      else close()
    } else if (event.key === 'Escape') {
      // Only the list: the window it is in stays open.
      event.preventDefault()
      event.stopPropagation()
      close()
    }
  })
  box.addEventListener('focusout', event => { if (!box.contains(event.relatedTarget)) close() })
  // A press on the arrow or a row must not take the focus from the box and close the list before the click lands.
  for (const node of [arrow, list]) node.addEventListener('mousedown', event => event.preventDefault())
  arrow.addEventListener('click', () => {
    if (!list.hidden) return close()
    show('')
    focusBox()
  })
  return {
    box,
    open() {
      show('')
      focusBox()
    },
  }
}

/**
 * @param dialog - the <dialog>; it gets the menu-dialog look.
 * @param form - the form inside it that holds every part.
 * @param el - the page's element helper.
 * @param title - the menu's own title.
 * @param edits - target => whether a change to it waits for 保存.
 * @param onPage - (shown, left) after the page changes; a page's id, or null for the menu.
 */
export function createMenu({ dialog, form, el, title: menuTitle, edits = countsAsEdit, onPage = /** @type {(shown: string | null, left: string | null) => void} */ (() => {}) }) {
  dialog.classList.add('menu-dialog')
  form.classList.add('menu-form')
  let sections = []
  let current = null
  let dirty = false
  let only = null // the one panel this opening shows as the menu (a window of its own), else every panel
  let view = null // the mounted layout's parts

  const setDirty = value => {
    dirty = value
    if (!view) return
    view.dirtyNote.hidden = !dirty
    view.saveButton?.classList.toggle('pending', dirty)
  }
  for (const type of ['focusin', 'pointerdown']) form.addEventListener(type, event => visited.add(event.target), true)
  // What the browser fills in by itself is taken out again before anything hears of it: it made the window say
  // 有改动还没保存 as it opened, and stopped 保存 for a box on another page (2026-12-16).
  for (const type of ['input', 'change']) {
    form.addEventListener(type, event => {
      if (!filledByBrowser(event.target)) return
      event.stopPropagation()
      event.target.value = event.target.defaultValue ?? ''
    }, true)
  }
  form.addEventListener('input', event => edits(event.target) && setDirty(true))
  form.addEventListener('change', event => edits(event.target) && setDirty(true))

  // The page the window was opened on (start), when it was opened straight to one: the level
  // above that page is whatever opened the window, not this menu.
  let entered = null
  const goesBack = () => Boolean(current) && current !== entered
  /** One level up: from a page to the menu, from the menu (or a page opened directly) out. */
  const up = () => (goesBack() ? show(null, 'back') : close())

  dialog.addEventListener('click', event => {
    if (event.target !== dialog || !goesBack()) return
    const box = dialog.getBoundingClientRect()
    const outside = event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom
    if (outside) show(null, 'back')
  })
  // Esc is caught as a key, before it becomes a close request: a second Esc in a row is a close request
  // the page can't refuse (Chrome's close-watcher rule), and 有改动还没保存 → 取消 would close it anyway.
  dialog.addEventListener('keydown', event => {
    // Not one meant for a window opened over this one (its own Esc closes it).
    if (event.key !== 'Escape' || event.isComposing || event.target.closest?.('dialog') !== dialog) return
    event.preventDefault()
    up()
  })
  dialog.addEventListener('cancel', event => {
    event.preventDefault()
    up()
  })

  // Panels the player opened, by id: kept through a redraw of the menu and a trip to a page and back; every one
  // folded again each time the window opens (start).
  const openPanels = new Set()

  /** A panel open or folded; `animate` false when it is drawn so (no motion at the window's opening). */
  function setOpen(node, open, animate = true) {
    const { toggle, rows } = node.parts
    const id = node.dataset.panel
    if (open) openPanels.add(id)
    else openPanels.delete(id)
    node.classList.toggle('no-motion', !animate)
    node.classList.toggle('open', open)
    toggle.setAttribute('aria-expanded', String(open))
    // Folded rows are out of reach of Tab and of the screen reader, as out of sight.
    rows.inert = !open
    if (animate) return
    // Laid out as it is now, then movable again (a frame callback waits while the window is in the background).
    void node.offsetWidth
    node.classList.remove('no-motion')
  }

  function entry(section) {
    const summary = el('span', { class: 'menu-entry-sub' })
    const status = el('span', { class: 'menu-pill', hidden: true })
    const button = el('button', {
      type: 'button',
      class: `menu-entry ${section.look ?? 'own'}${section.lead ? ' lead' : ''}${section.action ? ' action' : ''}`,
      hidden: section.hidden,
      onclick: () => (section.action ? section.action() : show(section.id, 'forward')),
    }, [
      el('span', { class: 'menu-entry-main' }, [
        el('span', { class: 'menu-entry-title' }, [section.title, section.tag ? el('span', { class: 'menu-tag', text: section.tag }) : null]),
        summary,
      ]),
      status,
      el('span', { class: 'menu-entry-go', 'aria-hidden': 'true', html: section.action ? ICON_OPEN : ICON_NEXT }),
    ])
    return { section, button, summary, status }
  }

  /**
   * Lay the window out (again). Keeps the page shown if it is still there.
   * @param panels - [{ id, title, icon, aside, guide, rows: (section id | Node)[] }]; guide: the chapter of 使用指南 its pages have a ? to,
   *   a section's own `guide` first.
   * @param sections - [{ id, title, crumb, tag, look: 'own' | 'shared', lead (the row the next ones hang on: it stands out), summary(), status() → [kind, text] | null,
   *   body: Node[] | pane: Element (a page), or action() (another window), hidden }]
   * @param footStart / footEnd - buttons at the start / before 保存 in the save row.
   * @param save - { text, onClick } for the primary button.
   * @param search - { find: query → [[category, [{ title, place, go }]]], snippet: (item, query) → why it matched, parts: (text, query) → [{ text, hit }] }:
   *   a search box in the title row, what it finds under each category with the words searched for marked.
   */
  function mount({ panels, sections: list, note = '', footStart = [], footEnd = [], save = null, search = null }) {
    sections = list
    const entries = new Map()
    // The page the window was opened on, back on the menu: its panel stands open.
    const startPanel = panels.find(panel => panel.rows.includes(current))?.id
    if (startPanel) openPanels.add(startPanel)
    const panelNodes = panels.map(panel => {
      const rows = el('div', { class: 'menu-panel-inner' }, panel.rows.map(row => {
        if (typeof row !== 'string') return row
        const section = sections.find(s => s.id === row)
        if (!section) return null
        // A page says where it sits: its panel, unless it says more itself.
        section.guide = section.guide ?? panel.guide
        section.crumb = section.crumb ?? (section.tag ? `${panel.title} · ${section.tag}` : panel.title)
        const made = entry(section)
        entries.set(row, made)
        return made.button
      }))
      const rowsId = `menu-rows-${panel.id}`
      // Folded: the rows' names under the title (refresh), and a row's warning beside it, so nothing is out of sight.
      const peek = el('span', { class: 'menu-panel-peek' })
      const alert = el('span', { class: 'menu-pill', hidden: true })
      const toggle = el('button', { type: 'button', class: 'menu-panel-toggle', 'aria-controls': rowsId, onclick: () => setOpen(node, !openPanels.has(panel.id)) }, [
        el('span', { class: 'menu-panel-icon', 'aria-hidden': 'true', html: panel.icon }),
        el('span', { class: 'menu-panel-name' }, [el('span', { class: 'menu-panel-title', text: panel.title }), peek]),
        alert,
        el('span', { class: 'menu-panel-chevron', 'aria-hidden': 'true', html: ICON_NEXT }),
      ])
      const node = el('section', { class: 'menu-panel folds', 'data-panel': panel.id }, [
        el('header', { class: 'menu-panel-head' }, [el('h3', {}, [toggle]), panel.aside ?? null]),
        el('div', { class: 'menu-panel-rows', id: rowsId }, [rows]),
      ])
      node.parts = { toggle, rows, peek, alert }
      setOpen(node, openPanels.has(panel.id), false)
      return node
    })
    const home = el('div', { class: 'menu-home' }, [...panelNodes, note ? el('p', { class: 'menu-home-note', text: note }) : null])
    const homeTitle = panels.find(panel => panel.id === only)?.title ?? menuTitle
    const panes = sections
      .filter(section => !section.action)
      .map(section => {
        const pane = section.pane ?? el('div', {}, section.body ?? [])
        pane.classList.add('menu-pane')
        pane.dataset.section = section.id
        pane.hidden = true
        return pane
      })
    const back = el('button', { type: 'button', class: 'btn ghost icon menu-back', 'aria-label': t`回到菜单`, title: t`回到菜单（也可以点窗口外面，或按 Esc）`, html: ICON_BACK, onclick: () => show(null, 'back') })
    const crumb = el('span', { class: 'menu-crumb', hidden: true })
    const title = el('h2', { text: homeTitle })
    const found = el('div', { class: 'menu-found', hidden: true })
    const finder = search ? el('input', { type: 'search', class: 'menu-search', placeholder: t`搜索设置`, 'aria-label': t`搜索设置` }) : null
    finder?.addEventListener('input', () => drawFound(search))
    finder?.addEventListener('keydown', event => {
      // Enter would send the form; Esc clears the box first.
      if (event.key === 'Enter') {
        event.preventDefault()
        found.querySelector('button')?.click()
      } else if (event.key === 'Escape' && finder.value) {
        event.preventDefault()
        event.stopPropagation()
        finder.value = ''
        drawFound(search)
      }
    })
    const body = el('div', { class: 'menu-body' }, [home, ...panes, found])
    const dirtyNote = el('span', { class: 'menu-dirty', hidden: true, text: t`有改动还没保存` })
    const saveButton = save ? el('button', { type: 'button', class: 'btn primary', text: save.text ?? t`保存`, onclick: save.onClick }) : null
    const closeButton = el('button', { type: 'button', class: 'btn', text: t`关闭`, onclick: () => up() })
    const mark = el('span', { class: 'menu-guide' })
    const head = el('div', { class: 'menu-head' }, [back, el('div', { class: 'menu-titles' }, [crumb, title]), mark, finder])
    form.replaceChildren(
      head,
      body,
      el('div', { class: 'menu-foot' }, [
        el('div', { class: 'row' }, footStart),
        el('div', { class: 'row' }, [dirtyNote, ...footEnd, closeButton, saveButton]),
      ]),
    )
    view = { home, homeTitle, head, panels: panelNodes, panes, back, crumb, title, mark, body, found, finder, entries, dirtyNote, saveButton, closeButton }
    setDirty(dirty)
    show(sections.some(s => s.id === current && !s.action) ? current : null)
  }

  /** What the box found, in place of the menu or the page; with nothing typed they come back. */
  function drawFound({ find, snippet, parts }) {
    const query = view.finder.value.trim()
    view.found.hidden = !query
    view.home.hidden = Boolean(query || current)
    for (const pane of view.panes) pane.hidden = Boolean(query) || pane.dataset.section !== current
    if (!query) return
    const marked = text => parts(text, query).map(part => (part.hit ? el('mark', { text: part.text }) : part.text))
    const row = item => el('button', { type: 'button', class: 'menu-entry shared action', onclick: () => {
      view.finder.value = ''
      view.found.hidden = true
      show(current)
      item.go()
    } }, [
      el('span', { class: 'menu-entry-main' }, [
        el('span', { class: 'menu-entry-title' }, el('span', {}, marked(item.title))),
        el('span', { class: 'menu-entry-sub' }, marked([item.place, snippet(item, query)].filter(Boolean).join(' · '))),
      ]),
      el('span', { class: 'menu-entry-go', 'aria-hidden': 'true', html: ICON_NEXT }),
    ])
    const groups = find(query)
    view.found.replaceChildren(...(groups.length ? groups.map(([name, items]) => el('section', { class: 'menu-panel' }, [
      el('header', { class: 'menu-panel-head' }, [el('h3', { text: name })]),
      ...items.map(row),
    ])) : [el('p', { class: 'menu-found-none', text: t`没有找到「${query}」` })]))
    view.body.scrollTop = 0
  }

  /** One page ('forward' from the menu), or the menu (null, 'back'). Typed values stay. */
  function show(id = null, direction = '') {
    if (!view) return
    if (view.finder) {
      view.finder.value = ''
      view.found.hidden = true
    }
    const section = sections.find(s => s.id === id && !s.action) ?? null
    const was = current
    current = section?.id ?? null
    // Once on the menu, every page is one level below it.
    if (!section) entered = null
    view.closeButton.textContent = goesBack() ? t`返回` : t`关闭`
    view.home.hidden = Boolean(section)
    for (const pane of view.panes) pane.hidden = pane.dataset.section !== current
    view.back.hidden = !section
    // On a phone a page's title row puts the search box below (style.css), whatever its names' length.
    view.head.classList.toggle('on-page', Boolean(section))
    view.crumb.hidden = !section?.crumb
    view.crumb.textContent = section?.crumb ?? ''
    view.title.textContent = section ? section.title : view.homeTitle
    view.mark.replaceChildren(...(section?.guide ? [guideMark(section.guide)] : []))
    if (!section) refresh()
    view.body.scrollTop = 0
    // The row clicked (or the page left) is hidden now: focus stays in the window, so its next Esc is the
    // menu's one level up rather than the browser closing the window from the page behind it.
    const focused = document.activeElement
    if (!dialog.contains(focused) || focused.closest('[hidden]')) (section ? view.back : view.entries.get(was)?.button)?.focus({ preventScroll: true })
    const shown = section ? view.panes.find(pane => pane.dataset.section === current) : view.home
    if (direction && shown && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      shown.classList.remove('enter-forward', 'enter-back')
      void shown.offsetWidth
      shown.classList.add(`enter-${direction}`)
    }
    if (was !== current) onPage(current, was)
  }

  /** Each row's summary and status, as the form shows the settings now. */
  function refresh() {
    for (const { section, button, summary, status } of view?.entries.values() ?? []) {
      button.hidden = Boolean(typeof section.hidden === 'function' ? section.hidden() : section.hidden)
      summary.textContent = section.summary?.() ?? ''
      // 'need': nothing usable set up yet; the whole row stands out.
      const [kind, text] = section.status?.() ?? []
      status.hidden = !kind
      status.className = `menu-pill ${kind ?? ''}`
      status.textContent = text ?? ''
      button.classList.toggle('need', kind === 'need')
    }
    // A panel with every row hidden goes too (the phone app has nothing under 连接).
    for (const panel of view?.panels ?? []) {
      const { rows, peek, alert } = panel.parts
      const shown = [...rows.children].filter(row => !row.hidden)
      panel.hidden = (only && panel.dataset.panel !== only) || !shown.length
      // On its own under its own title: its head needn't say the name again, and nothing folds.
      const alone = only === panel.dataset.panel
      panel.classList.toggle('alone', alone)
      if (alone && !panel.classList.contains('open')) setOpen(panel, true, false)
      peek.textContent = shown.map(row => row.querySelector('.menu-entry-title')?.firstChild?.textContent ?? '').filter(Boolean).join(' · ')
      // A row's warning (没选模型, 先添加一个) shows on the head while the panel is folded.
      const warned = shown.map(row => row.querySelector('.menu-pill:not([hidden])')).find(Boolean)
      alert.hidden = !warned
      alert.className = warned ? warned.className : 'menu-pill'
      alert.textContent = warned?.textContent ?? ''
    }
  }

  /** Close; with unsaved changes, ask first. */
  function close() {
    if (dirty && !confirm(t`有改动还没保存，关掉就不要了？`)) return false
    setDirty(false)
    dialog.close()
    return true
  }

  return {
    mount,
    show,
    refresh,
    close,
    /**
     * Before showing the dialog: start on a page, or on the menu.
     * @param panel - a panel's id: the menu is that panel alone, under its title.
     */
    start(id = null, panel = null) {
      current = id
      entered = id
      only = panel
      openPanels.clear()
      setDirty(false)
    },
    get current() {
      return current
    },
    get dirty() {
      return dirty
    },
    markClean: () => setDirty(false),
  }
}

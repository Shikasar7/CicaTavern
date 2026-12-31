// @ts-check
// The list over the input box while a command's name is typed there: `/` and on, what there is to run, what each does and
// whose it is (web/slash-commands.js). ↑ ↓ choose, Tab or a click puts the name in the box, Esc puts the list away. Nothing
// is chosen at first, so Enter sends as it always did until the player has moved to a row. With the name typed out and a
// space after it, one line of how it is used.
import { t } from '/i18n.js'

const GAP = 8 // px kept free above the list

/**
 * @param {object} options
 * @param {any} options.el
 * @param {HTMLTextAreaElement} options.input - the input box; `box`: what the list stands on (its positioned parent).
 * @param {HTMLElement} options.box
 * @param {ReturnType<typeof import('/slash-commands.js').initSlashCommands>['list']} options.commands - () → slash-commands.js list(); `onChange(fn)`: they changed.
 * @param {(fn: () => void) => void} options.onChange
 * @param {() => boolean} options.ready - () whether a command can be typed now (a chat is open).
 * @param {() => number} options.zoom - () the page's own zoom.
 */
export function initSlashList({ el, input, box, commands, onChange, ready, zoom }) {
  const list = el('div', { class: 'slash-list', id: 'slash-list', role: 'listbox', 'aria-label': t`命令`, hidden: true })
  box.append(list)
  input.setAttribute('aria-controls', 'slash-list')
  input.setAttribute('aria-autocomplete', 'list')
  let rows = [] // [{ command, node }]
  let at = -1
  let closed = false // put away with Esc, until the box no longer starts with a command

  const typed = () => /^\/([^\s|]*)/.exec(input.value)
  const choose = next => {
    rows[at]?.node.setAttribute('aria-selected', 'false')
    at = next
    const row = rows[at]
    row?.node.setAttribute('aria-selected', 'true')
    row?.node.scrollIntoView({ block: 'nearest' })
    if (row) input.setAttribute('aria-activedescendant', row.node.id)
    else input.removeAttribute('aria-activedescendant')
  }
  function hide() {
    if (list.hidden) return
    list.hidden = true
    rows = []
    choose(-1)
    list.replaceChildren()
  }
  /** Between where it stands and the top of what is seen: with an iPhone's keyboard up the page is moved, not made smaller. */
  function fit() {
    const seen = window.visualViewport
    const stage = box.closest('.stage')?.getBoundingClientRect().top ?? 0
    const room = list.getBoundingClientRect().bottom - Math.max(stage, seen ? seen.offsetTop : 0) - GAP
    list.style.maxHeight = `${Math.max(96, Math.min(room / zoom(), 340))}px`
  }
  function show(children) {
    list.replaceChildren(...children)
    list.hidden = false
    fit()
  }

  /** The commands a few typed letters may mean: by their names, else by what they do (`/隐藏`). */
  function matching(word) {
    const all = commands()
    if (!word) return all
    const names = one => [one.name, ...one.aliases]
    const starts = all.filter(one => names(one).some(name => name.startsWith(word)))
    const holds = all.filter(one => !starts.includes(one) && names(one).some(name => name.includes(word)))
    return starts.length || holds.length ? [...starts, ...holds] : all.filter(one => one.help.toLowerCase().includes(word))
  }

  function fill(command) {
    const rest = input.value.slice(typed()?.[0].length ?? 0).replace(/^\s+/, '')
    input.value = `/${command.name} ${rest}`
    const caret = command.name.length + 2
    input.setSelectionRange(caret, caret)
    input.focus()
    input.dispatchEvent(new Event('input', { bubbles: true }))
  }

  /** `composing`: letters on their way to a word, a Chinese one's or (Android's keyboards) any: a list that has none of them stays. */
  function draw(composing = false) {
    const word = typed()
    if (!word) closed = false
    if (!word || closed || !ready() || document.activeElement !== input) return hide()
    const name = word[1].toLowerCase()
    const caret = input.selectionStart
    if (caret > word[0].length) {
      // Past the name: how it is used, while that is one line of the box.
      const one = commands().find(command => command.name === name || command.aliases.includes(name))
      if (!one || (!one.usage && !one.help) || input.value.includes('|') || input.value.includes('\n')) return hide()
      rows = []
      choose(-1)
      return show([el('div', { class: 'slash-usage' }, [
        el('span', { class: 'slash-name', text: `/${one.name}` }),
        one.usage ? el('span', { class: 'slash-args', text: one.usage }) : null,
        one.help ? el('span', { class: 'slash-help', text: one.help }) : null,
        one.from ? el('span', { class: 'slash-from', text: one.from }) : null,
      ])])
    }
    // Typing the same name on: the row chosen stays chosen while it is still there.
    const kept = rows[at]?.command.name
    const found = matching(name)
    if (!found.length) return composing || hide()
    const groups = new Map()
    for (const one of found) {
      const from = one.builtIn ? t`应用自带` : one.from
      groups.set(from, [...(groups.get(from) ?? []), one])
    }
    rows = []
    at = -1
    const parts = []
    for (const [from, ones] of groups) {
      parts.push(el('div', { class: 'slash-group', role: 'group', 'aria-label': from }, [
        el('div', { class: 'slash-head', 'aria-hidden': 'true', text: from }),
        ...ones.map(command => {
          const node = el('div', { class: 'slash-row', role: 'option', id: `slash-row-${rows.length}`, 'aria-selected': 'false', onclick: () => fill(command) }, [
            el('span', { class: 'slash-name', text: `/${command.name}` }),
            el('span', { class: 'slash-help', text: command.help || command.usage }),
          ])
          rows.push({ command, node })
          return node
        }),
      ]))
    }
    show(parts)
    list.scrollTop = 0
    choose(kept ? rows.findIndex(row => row.command.name === kept) : -1)
  }

  // Before the box's own keys (Enter sends) and the page's (Esc closes other things).
  input.addEventListener('keydown', event => {
    if (list.hidden || event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return
    const take = () => {
      event.preventDefault()
      event.stopImmediatePropagation()
    }
    if (event.key === 'Escape') {
      take()
      closed = true
      hide()
    } else if (!rows.length || event.shiftKey) return
    else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      take()
      const step = event.key === 'ArrowDown' ? 1 : -1
      choose(at < 0 ? (step > 0 ? 0 : rows.length - 1) : (at + step + rows.length) % rows.length)
    } else if (event.key === 'Tab' || (event.key === 'Enter' && at >= 0)) {
      take()
      fill((rows[at] ?? rows[0]).command)
    }
  }, true)
  input.addEventListener('input', event => draw(event.isComposing === true))
  input.addEventListener('compositionend', () => draw())
  // The caret moved into or out of the name.
  for (const type of ['click', 'keyup']) input.addEventListener(type, (/** @type {Event & { key?: string }} */ event) => {
    if (type === 'keyup' && !/^(?:Arrow(?:Left|Right)|Home|End)$/.test(event.key)) return
    draw()
  })
  input.addEventListener('focus', () => draw())
  input.addEventListener('blur', hide)
  // A press on the list leaves the box its focus, and a phone its keyboard.
  list.addEventListener('mousedown', event => event.preventDefault())
  for (const type of ['resize', 'scroll']) window.visualViewport?.addEventListener(type, () => list.hidden || fit())
  // The box's top moves too: the text grows, a bar above it opens; and the page around it may get shorter only after the
  // viewport has said so (a phone's keyboard): fitted to where it had stood, the list's first row was past the top.
  if (typeof ResizeObserver === 'function') {
    const moved = new ResizeObserver(() => list.hidden || fit())
    for (const one of [box.parentElement ?? box, box.closest('.stage')]) if (one) moved.observe(one)
  }
  // A frame loaded, or went, while the list is up.
  onChange(() => {
    if (list.hidden) return
    const from = list.scrollTop
    draw()
    if (at < 0) list.scrollTop = from
  })

  return {
    /** The box's text was changed by the page (sent, a choice put in): the list goes if it is no command any more, and one put away comes with the next. */
    sync: () => {
      if (typed()) return
      closed = false
      hide()
    },
  }
}

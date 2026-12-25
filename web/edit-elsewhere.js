// A window that edits one thing (presets.js, books.js, personas.js, card-edit.js), while a plugin, a script, an undo or
// another page changes that same thing (app.js libraryChanged). Each of these saves a field as it is left, so what the
// player has written and not saved is in the field they are in, nowhere else: with nothing written there the window
// shows the thing as it is now; else their words stay, it is said beside them, and the rest follows once they are saved.
import { t } from '/i18n.js'

// What the player writes in. A search box is none, nor what is saved with the click.
const WRITTEN = 'textarea, input:not([type=search]):not([type=checkbox]):not([type=radio]):not([type=file])'

/** `api` knowing when what it was asked is done: a window's own saves come before it is read again. */
export function countedApi(api) {
  const calls = new Set()
  return {
    api(...args) {
      const call = api(...args)
      calls.add(call)
      const over = () => calls.delete(call)
      call.then(over, over)
      return call
    },
    settled: () => Promise.allSettled ? Promise.allSettled([...calls]) : Promise.all([...calls].map(call => call.catch(() => {}))),
  }
}

/**
 * @param options - { el, dialog, settled() (→ a promise: the window's own saves are done), read() (→ what it shows, as it
 *   is now; null when it is gone), show(fresh), gone(), same(fresh) (nothing of it is another), kept(fresh) (the player's
 *   words stay for now) }
 * @returns { changed() }: call when what the window shows was changed elsewhere
 */
export function watchElsewhere({ el, dialog, settled, read, show, gone, same = () => false, kept = () => {} }) {
  let field = null
  let was = ''
  let waiting = false
  let note = null
  let reading = 0

  const writing = () => Boolean(field && field.isConnected) && document.activeElement === field && field.value !== was
  dialog.addEventListener('focusin', event => {
    field = event.target.matches(WRITTEN) ? event.target : null
    was = field ? field.value : ''
  })
  // After the window's own listeners, which start the save.
  const left = () => {
    if (waiting) setTimeout(() => { if (waiting && !writing()) changed().catch(() => {}) }, 0)
  }
  dialog.addEventListener('change', event => {
    if (event.target === field) was = field.value
    left()
  })
  dialog.addEventListener('focusout', left)
  dialog.addEventListener('close', () => {
    waiting = false
    unsay()
  })

  function unsay() {
    note?.remove()
    note = null
  }
  function say(text) {
    unsay()
    note = el('p', { class: 'elsewhere', role: 'status', text })
    field.after(note)
    // In sight, where that does not push out what is being written.
    if (field.offsetHeight + note.offsetHeight < innerHeight / 2) note.scrollIntoView({ block: 'nearest' })
  }

  /** Where the focus is: the row it is in and which of that row's fields. */
  function place() {
    const at = document.activeElement
    if (!dialog.contains(at) || !at.matches(WRITTEN)) return null
    const row = at.closest('[data-uid], [data-id]')
    const [name] = row ? ['uid', 'id'].filter(key => row.dataset[key] !== undefined) : []
    const inside = row ? `[data-${name}="${CSS.escape(row.dataset[name])}"]` : ''
    const fields = () => [...((inside ? dialog.querySelector(inside) : dialog) || dialog).querySelectorAll(WRITTEN)]
    const index = fields().indexOf(at)
    const { selectionStart: from, selectionEnd: to } = at
    return () => {
      const next = fields()[index]
      if (!next) return
      next.focus({ preventScroll: true })
      try {
        next.setSelectionRange(from, to)
      } catch {} // a number has no place in it
    }
  }

  async function changed() {
    const turn = ++reading
    await settled()
    const fresh = dialog.open ? await read() : null
    if (turn !== reading || !dialog.open) return
    // After the player's own save the window has the rest already, not drawn yet.
    if (fresh && !waiting && same(fresh)) return
    if (writing()) {
      waiting = Boolean(fresh)
      if (fresh) kept(fresh)
      return say(fresh ? t`刚才别处改了它（插件、脚本，或另一台设备）。你正在写的这一格不动，以你写的为准；写完点到别处，就会存好，再换成新的内容。`
        : t`它刚才在别处被删掉了，这里写的存不进去。先把字复制下来，再到「设置 → 更多 → 改动和回收站」里还原。`)
    }
    waiting = false
    unsay()
    if (!fresh) return gone()
    const back = place()
    show(fresh)
    back?.()
  }
  return { changed }
}

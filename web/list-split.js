// @ts-check
// The line between the card list and the chat list, dragged to give one of them more room.
import { pageZoom } from '/theme.js'

export function createListSplit({ $ }) {
  const LIST_HEIGHT_KEY = 'cicatavern.cardListHeight'
  const LIST_MIN = { cards: 56, chats: 96 }

  /** Dragged, or with the arrow keys; kept on this device. Double-clicked, back to what the page does on its own. */
  function bindListSplit() {
    const split = $('list-split')
    if (!split) return
    const pane = split.closest('.pane')
    const cards = $('card-list')
    const chats = $('chat-list')
    const put = height => pane.style.setProperty('--card-list-h', `${Math.round(height)}px`)
    const keep = height => {
      try {
        if (height) localStorage.setItem(LIST_HEIGHT_KEY, String(Math.round(height)))
        else localStorage.removeItem(LIST_HEIGHT_KEY)
      } catch {
        // Private windows may refuse: it lasts until the page is closed.
      }
    }
    /** The two lists' heights now, and the most the first may have. */
    const room = () => {
      const zoom = pageZoom()
      const now = cards.getBoundingClientRect().height / zoom
      return { now, most: Math.max(LIST_MIN.cards, now + chats.getBoundingClientRect().height / zoom - LIST_MIN.chats) }
    }
    const fit = (height, most) => Math.min(most, Math.max(LIST_MIN.cards, height))
    try {
      const saved = Number(localStorage.getItem(LIST_HEIGHT_KEY))
      if (saved > 0) put(saved)
    } catch {
      // As above.
    }
    split.addEventListener('pointerdown', event => {
      if (event.button) return
      event.preventDefault()
      split.setPointerCapture(event.pointerId)
      split.classList.add('dragging')
      const { now, most } = room()
      const zoom = pageZoom()
      const startY = event.clientY
      let height = 0
      let frame = 0
      const move = moved => {
        height = fit(now + (moved.clientY - startY) / zoom, most)
        frame = frame || requestAnimationFrame(() => {
          frame = 0
          put(height)
        })
      }
      const end = () => {
        cancelAnimationFrame(frame)
        split.removeEventListener('pointermove', move)
        split.removeEventListener('pointerup', end)
        split.removeEventListener('pointercancel', end)
        split.classList.remove('dragging')
        if (!height) return
        put(height)
        keep(height)
      }
      split.addEventListener('pointermove', move)
      split.addEventListener('pointerup', end)
      split.addEventListener('pointercancel', end)
    })
    split.addEventListener('keydown', event => {
      const step = { ArrowUp: -32, ArrowDown: 32 }[event.key]
      if (!step) return
      event.preventDefault()
      const { now, most } = room()
      const height = fit(now + step, most)
      put(height)
      keep(height)
    })
    split.addEventListener('dblclick', () => {
      pane.style.removeProperty('--card-list-h')
      keep(0)
    })
  }
  bindListSplit()
}

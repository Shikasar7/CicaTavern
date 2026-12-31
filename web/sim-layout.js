// @ts-check
// Where the 模拟经营 board stands: over the input box, under the story (上下, as it always was), or beside the story in a column
// of its own (并列), where neither covers the other. Either half can have all the room: the board the whole window, the story the
// whole page; the half put away leaves one button at the edge that brings it back. Kept on this device.
import { t } from '/i18n.js'
import { SPLIT, cleanLayout } from '/shared/sim/look.js'
import { PHONE } from '/sim-stage.js'

const KEY = 'cicatavern.simLayout'
/** Narrower than this there is no room for two columns: 上下 until there is. */
const LEAST = 860
/** Neither column gets narrower than this, whatever the split says. */
const COLUMN = 340

const FULL = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 8V4h4M16 8V4h-4M4 12v4h4M16 12v4h-4"/></svg>'
const LESS = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M8 4v4H4M12 4v4h4M8 16v-4H4M12 16v-4h4"/></svg>'
const BESIDE = '<svg viewBox="0 0 20 20" aria-hidden="true"><rect x="3" y="4" width="14" height="12" rx="2"/><path d="M9 4v12"/></svg>'
const STACK = '<svg viewBox="0 0 20 20" aria-hidden="true"><rect x="3" y="4" width="14" height="12" rx="2"/><path d="M3 10.5h14"/></svg>'
export const LAYOUT_ICONS = { full: FULL, less: LESS, beside: BESIDE, stack: STACK }

/**
 * @param page - the page's middle (.stage): top bar, story, input box.
 * @param root - the board. `home()` → what it stands before while it is over the input box.
 * @param onChange - the layout changed, or there came to be room for it, or no more: draw the board again.
 */
export function createSimLayout({ el, page, root, home, onChange }) {
  let kept = cleanLayout(recall())
  let focus = '' // '' both, 'game' the board alone, 'chat' the story alone (beside only)
  let on = false
  const phone = globalThis.matchMedia?.(PHONE) ?? { matches: false }
  const fits = () => !phone.matches && page.clientWidth >= LEAST && !page.classList.contains('vn-on')
  const beside = () => kept.way === 'beside' && fits()
  const whole = () => focus === 'game' && !phone.matches

  const chatFull = el('button', { type: 'button', class: 'sim-chat-full', title: t`对话全屏，收起经营`, 'aria-label': t`对话全屏，收起经营`, html: FULL, onclick: () => setFocus('chat') })
  const tabWords = el('span')
  const tabMark = el('i', { hidden: true })
  const tab = el('button', { type: 'button', class: 'sim-side-tab', onclick: () => setFocus('') }, [tabWords, tabMark])
  const edge = el('div', { class: 'sim-split', role: 'separator', tabindex: '0', 'aria-orientation': 'vertical', 'aria-label': t`对话和经营的宽度`, 'aria-valuemin': SPLIT.least, 'aria-valuemax': SPLIT.most, title: t`拖动调整两边的宽度，双击恢复默认` }, [el('i')])
  const extras = [chatFull, tab, edge]

  function recall() {
    try {
      return JSON.parse(localStorage.getItem(KEY))
    } catch {
      return null
    }
  }
  function keep(patch) {
    kept = cleanLayout({ ...kept, ...patch })
    try {
      localStorage.setItem(KEY, JSON.stringify(kept))
    } catch {
      // A private window: for this visit only.
    }
  }
  function setFocus(next) {
    if (focus === next) return
    focus = next
    onChange()
  }
  function setWay(way) {
    keep({ way })
    focus = ''
    onChange()
  }

  // ─── The line between the two ───────────────────────────────────────────
  const drawSplit = () => {
    page.style.setProperty('--sim-split', `${kept.split}%`)
    edge.setAttribute('aria-valuenow', String(kept.split))
  }
  edge.addEventListener('pointerdown', event => {
    event.preventDefault()
    edge.setPointerCapture(event.pointerId)
    page.classList.add('sim-splitting')
    const box = page.getBoundingClientRect()
    const move = at => {
      const x = Math.min(box.width - COLUMN, Math.max(COLUMN, at.clientX - box.left))
      kept = cleanLayout({ ...kept, split: (x / box.width) * 100 })
      drawSplit()
    }
    const end = () => {
      edge.removeEventListener('pointermove', move)
      page.classList.remove('sim-splitting')
      keep({})
    }
    edge.addEventListener('pointermove', move)
    edge.addEventListener('lostpointercapture', end, { once: true })
  })
  edge.addEventListener('dblclick', () => { keep({ split: SPLIT.usual }); drawSplit() })
  edge.addEventListener('keydown', event => {
    const step = { ArrowLeft: -2, ArrowRight: 2 }[event.key]
    if (!step) return
    event.preventDefault()
    keep({ split: kept.split + step })
    drawSplit()
  })
  // Esc leaves the whole window, once nothing on the board took it (sim-board.js) and no window is open over it.
  globalThis.addEventListener?.('keydown', event => {
    if (event.key === 'Escape' && on && whole() && !event.defaultPrevented && !document.querySelector('dialog[open]')) setFocus('')
  })

  // Room for two columns comes and goes with the window and the side panes; 视觉小说 takes the story's place.
  let was = ''
  const look = () => {
    const now = `${fits()}`
    if (now === was) return
    was = now
    if (on) onChange()
  }
  if (typeof ResizeObserver === 'function') new ResizeObserver(look).observe(page)
  if (typeof MutationObserver === 'function') new MutationObserver(look).observe(page, { attributes: true, attributeFilter: ['class'] })

  return {
    beside, whole, fits,
    focus: () => focus,
    setFocus,
    setWay,
    way: () => kept.way,
    /** The board into its place, and the page laid out for it. `waiting`: something there waits for the player. */
    place({ waiting = false } = {}) {
      on = true
      was = `${fits()}`
      if (!beside() && focus === 'chat') focus = ''
      const two = beside()
      const apart = two || whole()
      if (apart ? root.parentNode !== page : root.parentNode === page || !root.isConnected) {
        if (apart) page.append(root)
        else home()?.before(root)
      }
      for (const extra of extras) if (extra.parentNode !== page) page.append(extra)
      page.classList.toggle('sim-beside', two && focus !== 'chat')
      page.classList.toggle('sim-whole', whole())
      root.classList.toggle('beside', two && focus !== 'chat' && !whole())
      chatFull.hidden = edge.hidden = !two || focus !== ''
      const shut = whole() ? 'chat' : two && focus === 'chat' ? 'game' : ''
      tab.hidden = !shut
      tab.className = `sim-side-tab ${shut}`
      tabWords.textContent = shut === 'chat' ? t`展开对话` : t`展开经营`
      tabMark.hidden = !(shut === 'game' && waiting)
      if (two) drawSplit()
    },
    /** No board on this page: as if there were none of this. */
    clear() {
      on = false
      focus = ''
      page.classList.remove('sim-beside', 'sim-whole')
      for (const extra of extras) extra.hidden = true
    },
  }
}

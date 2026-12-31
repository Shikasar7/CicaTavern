// @ts-check
// The panes beside the story on a wide window: opened, folded and dragged to a width, kept in this browser.
import { t } from '/i18n.js'

export function createPanes({ $, el }) {
  function closeDrawers() {
    // On a desktop neither drawer is open. Avoid asking for computed styles
    // just after inserting the whole conversation and the variables panel.
    const app = $('app')
    if (!app.classList.contains('show-left') && !app.classList.contains('show-right')) return
    app.classList.remove('show-left', 'show-right')
    showPanes()
  }

  /**
   * The side panes. Where a pane has a column of its own it folds away and stays folded on this device (index.html
   * reads that before the first paint); where it is a drawer it opens over the page. style.css decides which at
   * each width, so it is read from there: a drawer is position: fixed.
   */
  const PANES = ['left', 'right']
  const isDrawer = side => getComputedStyle($(side)).position === 'fixed'
  const paneFolded = side => document.documentElement.hasAttribute(`data-fold-${side}`)

  function showPanes() {
    const app = document.querySelector('.app')
    $('plugin-panels-open').setAttribute('aria-expanded', String(isDrawer('right') && app.classList.contains('show-right') && $('right').hasAttribute('data-panels-only')))
    for (const side of PANES) $(`toggle-${side}`).setAttribute('aria-expanded', String(isDrawer(side) ? app.classList.contains(`show-${side}`) : !paneFolded(side)))
  }

  /** A drawer that is away takes another shape at once: it comes in from the edge of the new one. */
  function pose(side, change) {
    const pane = $(side)
    pane.style.transition = 'none'
    change()
    void pane.offsetWidth
    pane.style.transition = ''
  }

  /**
   * The plugins' panels where the right column is a drawer: the same column with nothing but them in it (a sheet from the
   * bottom on a phone, style.css), so their frames stay where they are and are not loaded again.
   */
  function openPanelsDrawer() {
    if (!isDrawer('right')) return false
    const app = $('app')
    const only = $('right').hasAttribute('data-panels-only')
    if (!only || !app.classList.contains('show-right')) {
      app.classList.remove('show-left', 'show-right')
      pose('right', () => $('right').setAttribute('data-panels-only', ''))
      app.classList.add('show-right')
    }
    showPanes()
    return true
  }

  function togglePane(side) {
    const app = document.querySelector('.app')
    if (isDrawer(side)) {
      if (!app.classList.contains(`show-${side}`) && side === 'right') pose('right', () => $('right').removeAttribute('data-panels-only'))
      app.classList.toggle(`show-${side}`)
    } else {
      const folded = !paneFolded(side)
      document.documentElement.toggleAttribute(`data-fold-${side}`, folded)
      try {
        localStorage.setItem(`fold-${side}`, folded ? '1' : '0')
      } catch {
        // Private windows: for this page only.
      }
    }
    // The arrow that had the keyboard is going away with its pane.
    if ($(side).contains(document.activeElement)) $(`toggle-${side}`).focus({ preventScroll: true })
    showPanes()
  }

  /**
   * 拖动调宽度: a strip on the inner edge of each docked side pane. Dragged, the pane follows (between its limits, and
   * leaving the story at least STAGE_MIN wide); the width is kept on this device (index.html sets it before the first
   * paint). A double click, or Home, gives the usual width back; the arrow keys move it a step. Drawers have none.
   */
  const PANE_LIMITS = { left: [200, 480], right: [240, 640] }
  const STAGE_MIN = 420
  const paneSet = side => `--${side}-set`

  function setPaneWidth(side, width) {
    const root = document.documentElement
    if (width == null) root.style.removeProperty(paneSet(side))
    else root.style.setProperty(paneSet(side), `${Math.round(width)}px`)
    try {
      if (width == null) localStorage.removeItem(`pane-width-${side}`)
      else localStorage.setItem(`pane-width-${side}`, String(Math.round(width)))
    } catch {
      // Private windows: for this page only.
    }
  }

  function initPaneResize() {
    const app = $('app')
    for (const side of PANES) {
      const pane = $(side)
      const strip = el('div', { class: `pane-resize ${side}`, role: 'separator', tabindex: '0', 'aria-orientation': 'vertical', 'aria-label': side === 'left' ? t`拖动调整左栏宽度` : t`拖动调整右栏宽度`, title: t`拖动调整宽度，双击恢复默认` })
      // CSS pixels per screen pixel (the page may be zoomed), and how wide the pane may be with the story still readable.
      const scale = () => strip.getBoundingClientRect().width / strip.offsetWidth || 1
      const bounds = () => {
        const [min, max] = PANE_LIMITS[side]
        const other = PANES.find(item => item !== side)
        const otherWidth = paneFolded(other) || isDrawer(other) ? 0 : $(other).offsetWidth
        return [min, Math.max(min, Math.min(max, app.offsetWidth - otherWidth - STAGE_MIN))]
      }
      const clamp = width => {
        const [min, max] = bounds()
        return Math.min(max, Math.max(min, width))
      }
      strip.addEventListener('pointerdown', event => {
        if (event.button !== 0) return
        event.preventDefault()
        strip.setPointerCapture(event.pointerId)
        const startX = event.clientX
        const startWidth = pane.offsetWidth
        const ratio = scale()
        strip.classList.add('dragging')
        document.body.classList.add('pane-resizing')
        const move = moved => {
          const delta = (moved.clientX - startX) / ratio
          setPaneWidth(side, clamp(startWidth + (side === 'left' ? delta : -delta)))
        }
        const end = () => {
          strip.classList.remove('dragging')
          document.body.classList.remove('pane-resizing')
          strip.removeEventListener('pointermove', move)
        }
        strip.addEventListener('pointermove', move)
        strip.addEventListener('pointerup', end, { once: true })
        strip.addEventListener('pointercancel', end, { once: true })
      })
      strip.addEventListener('dblclick', () => setPaneWidth(side, null))
      strip.addEventListener('keydown', event => {
        const step = event.shiftKey ? 48 : 16
        const grow = { ArrowRight: side === 'left' ? step : -step, ArrowLeft: side === 'left' ? -step : step }[event.key]
        if (event.key === 'Home') setPaneWidth(side, null)
        else if (grow) setPaneWidth(side, clamp(pane.offsetWidth + grow))
        else return
        event.preventDefault()
      })
      app.append(strip)
    }
  }

  return { closeDrawers, openPanelsDrawer, isDrawer, PANES, togglePane, initPaneResize, showPanes }
}

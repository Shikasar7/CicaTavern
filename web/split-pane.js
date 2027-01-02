// @ts-check
// A script's window beside the story (CicaTavern.scriptWindow.open({ size: 'split' }), web/card-scripts.js): left of it
// where the chat is wide enough for both, above it where it is not. The story is not moved in the page or drawn again: it
// gives up part of its room by a margin, and the window's layer is laid over that room. Each side keeps its own scrolling,
// and the line being read stays where it is as the room changes. The line between the two is the player's to drag; how
// much each gets is kept on this device, once for side by side and once for one above the other.
import { t } from '/i18n.js'
import { pageZoom } from '/theme.js'

// Beside each other from this width on (or from the second in a low window, a phone on its side): the story keeps at least
// about 360 px. Under it the window goes on top, and a keyboard's remaining height is the story's first.
const BESIDE = 680
const BESIDE_LOW = 470
const LOW = 340
const WIDEST = 680
// The least each is left with, dragged or not: the window's, the story's beside it, the story's under it.
const PANE_LEAST = { w: 240, h: 130 }
const STORY_LEAST = { w: 280, h: 125 }
const KEPT = 'agentTavernSplit'

/**
 * `set(layer)` lays that layer (a script's window, fixed over the page) beside the story, in the place of the one there
 * was; null gives the story its whole room back. `possible()`: whether there is a story to be beside (not in the visual
 * novel, whose text box lies over its picture); `above()`: whether the two are one above the other, as the room is now.
 * @param {() => void} turned - told when that changes while a layer is there.
 */
export function splitPane(turned) {
  const stage = document.querySelector('.stage')
  // Without a chat's page around it (a test's) there is nothing to be beside: `watch` is null, and nothing below runs.
  const reader = /** @type {HTMLElement} */ (stage?.querySelector('.reader'))
  const text = /** @type {HTMLElement} */ (reader?.querySelector('#transcript'))
  /** @type {HTMLElement | null} */
  let layer = null
  let last = ''
  /** @type {boolean | null} */
  let wasBeside = null
  /** The window's share of the room, as the player dragged it: beside the story, above it. @type {{ beside?: number, above?: number }} */
  const share = (() => {
    try {
      const kept = JSON.parse(localStorage.getItem(KEPT) || '{}')
      return Object.fromEntries(['beside', 'above'].filter(way => kept?.[way] > 0 && kept[way] < 1).map(way => [way, kept[way]]))
    } catch {
      return {}
    }
  })()
  const grip = document.createElement('div')
  grip.className = 'split-grip'
  grip.tabIndex = 0
  grip.setAttribute('role', 'separator')
  grip.append(document.createElement('i'))
  /** → a function that puts the line being read (or the end, when the story stood there) back where it was. */
  function hold() {
    const atEnd = text.scrollHeight > text.clientHeight + 1 && text.scrollHeight - text.scrollTop - text.clientHeight < 36
    const top = text.getBoundingClientRect().top
    const floor = atEnd ? null : [...text.querySelectorAll('.msg')].find(one => one.getBoundingClientRect().bottom > top)
    const was = floor ? floor.getBoundingClientRect().top - top : 0
    return () => {
      if (atEnd) text.scrollTop = text.scrollHeight
      else if (floor?.isConnected) text.scrollTop += (floor.getBoundingClientRect().top - text.getBoundingClientRect().top - was) / pageZoom()
    }
  }
  /** The room there is, and how the two share it. */
  function room() {
    const zoom = pageZoom()
    const box = reader.getBoundingClientRect()
    const [left, top, width, height] = [box.left, box.top, box.width, box.height].map(value => value / zoom)
    const beside = width >= BESIDE || (width >= BESIDE_LOW && height < LOW)
    return { left, top, width, height, beside, way: /** @type {'beside' | 'above'} */ (beside ? 'beside' : 'above'), whole: beside ? width : height }
  }
  /** The window's part of the room: the share wanted, as it was dragged or as it comes, with enough left for both. @param {ReturnType<typeof room>} now @param {number} [wanted] */
  function partOf({ beside, way, whole }, wanted = share[way]) {
    const side = beside ? 'w' : 'h'
    const least = Math.min(PANE_LEAST[side], whole * 0.4)
    const most = Math.max(least, whole - STORY_LEAST[side])
    const usual = beside ? Math.min(whole * 0.44, WIDEST) : whole * 0.52
    return Math.floor(Math.min(most, Math.max(least, wanted ? wanted * whole : usual)))
  }
  function place() {
    if (!layer) return
    const now = room()
    const { left, top, width, height, beside, whole } = now
    const part = partOf(now)
    const [w, h] = beside ? [part, height] : [width, part]
    const sign = [left, top, w, h, beside].join('/')
    if (sign === last) return
    last = sign
    const back = hold()
    text.style.setProperty('--pane-left', `${beside ? w : 0}px`)
    text.style.setProperty('--pane-top', `${beside ? 0 : h}px`)
    Object.assign(layer.style, { left: `${left}px`, top: `${top}px`, width: `${w}px`, height: `${h}px` })
    grip.classList.toggle('across', !beside)
    grip.title = beside ? t`拖动调整画面的宽度，双击恢复默认` : t`拖动调整画面的高度，双击恢复默认`
    for (const [name, value] of [['aria-label', beside ? t`画面宽度` : t`画面高度`], ['aria-orientation', beside ? 'vertical' : 'horizontal'], ['aria-valuemin', '0'], ['aria-valuemax', '100'], ['aria-valuenow', String(Math.round((part / whole) * 100))]]) grip.setAttribute(name, value)
    back()
    if (wasBeside !== null && wasBeside !== beside) setTimeout(turned)
    wasBeside = beside
  }
  const keep = () => {
    try {
      localStorage.setItem(KEPT, JSON.stringify(share))
    } catch {}
  }
  // A mouse moves the line as it goes, once a frame. A finger moves the line only, and both sides follow when it is let
  // go: each size lays the story out again and gives a stage a new canvas, which a phone cannot do as fast as a finger.
  grip.addEventListener('pointerdown', event => {
    if (event.button || !layer) return
    event.preventDefault()
    const held = layer
    const now = room()
    const { beside, way, whole } = now
    const from = partOf(now)
    const finger = event.pointerType !== 'mouse'
    let to = from
    let frame = 0
    grip.setPointerCapture(event.pointerId)
    held.classList.add('dragging')
    const show = () => {
      frame = 0
      if (!finger) {
        share[way] = to / whole
        return place()
      }
      grip.style.transform = beside ? `translateX(${to - from}px)` : `translateY(${to - from}px)`
    }
    /** @param {PointerEvent} moved */
    const move = moved => {
      if (moved.pointerId !== event.pointerId) return
      const by = (beside ? moved.clientX - event.clientX : moved.clientY - event.clientY) / pageZoom()
      to = partOf(now, Math.max(0.01, (from + by) / whole))
      frame = frame || requestAnimationFrame(show)
    }
    const end = () => {
      for (const [name, heard] of /** @type {[string, any][]} */ ([['pointermove', move], ['pointerup', end], ['pointercancel', end]])) grip.removeEventListener(name, heard)
      cancelAnimationFrame(frame)
      grip.style.transform = ''
      held.classList.remove('dragging')
      if (to === from) return
      share[way] = to / whole
      place()
      keep()
    }
    for (const [name, heard] of /** @type {[string, any][]} */ ([['pointermove', move], ['pointerup', end], ['pointercancel', end]])) grip.addEventListener(name, heard)
  })
  const reset = () => {
    delete share[room().way]
    place()
    keep()
  }
  grip.addEventListener('dblclick', reset)
  grip.addEventListener('keydown', event => {
    const now = room()
    const step = { ArrowLeft: now.beside ? -1 : 0, ArrowRight: now.beside ? 1 : 0, ArrowUp: now.beside ? 0 : -1, ArrowDown: now.beside ? 0 : 1 }[event.key]
    if (event.key === 'Home') reset()
    else if (step) {
      share[now.way] = partOf(now, (partOf(now) + step * 24) / now.whole) / now.whole
      place()
      keep()
    } else return
    event.preventDefault()
  })
  // The chat's own room changes with the window, a column opened or folded, a keyboard coming up, the input box growing.
  const watch = reader && text ? new ResizeObserver(place) : null
  // A column sliding in moves the chat without resizing it until it is there.
  const moved = () => place()
  /** @param {HTMLElement | null} next */
  function set(next) {
    if (!watch || layer === next) return
    const back = hold()
    const was = layer
    layer = next
    last = ''
    if (was) for (const name of ['left', 'top', 'width', 'height']) was.style.removeProperty(name)
    reader.classList.toggle('split', Boolean(next))
    if (next) {
      next.append(grip)
      watch.observe(reader)
      window.addEventListener('resize', moved)
      stage?.parentElement?.addEventListener('transitionend', moved)
      place()
    } else {
      watch.disconnect()
      window.removeEventListener('resize', moved)
      stage?.parentElement?.removeEventListener('transitionend', moved)
      wasBeside = null
      for (const name of ['--pane-left', '--pane-top']) text.style.removeProperty(name)
    }
    back()
  }
  return { set, possible: () => Boolean(watch) && !stage?.classList.contains('vn-on'), above: () => Boolean(watch) && !room().beside }
}

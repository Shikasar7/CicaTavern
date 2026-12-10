// A picture looked at full screen (视觉小说的 CG, 卡的 CG): pinched or wheeled bigger and smaller, dragged about once it is
// larger than the screen, swiped left and right to the next one while it is whole, double-tapped in and out. One picture
// in a frame; the frame's owner keeps its buttons (which never sit inside the frame, so a gesture never presses one)
// and is told of a tap, a step and each change of size.
//
// Pointer events only (no touch events, no gesture events): the old WebViews of some Android phones have them, and a
// mouse, a pen and a finger go the same way. The frame is `touch-action: none`, so the browser neither scrolls nor zooms
// the page under two fingers there.

/** How far a press may wander and still be a tap; how long a tap waits for a second one (a double tap). */
export const TAP_SLOP = 10
export const DOUBLE_TAP_MS = 280
/** A swipe that turns the page: this far across (or at least SWIPE_MIN, faster than SWIPE_SPEED px/ms). */
export const SWIPE_SHARE = 0.18
export const SWIPE_MIN = 36
export const SWIPE_SPEED = 0.45

/**
 * How big 铺满 is: the scale (1 = the picture whole, as it is fitted) at which the picture covers the frame, or, for a
 * picture already about the frame's shape, a closer look (2).
 * @param box - { fw, fh }: the frame; { w, h }: the picture as fitted (at scale 1).
 */
export function fillScale({ fw, fh, w, h }) {
  if (!(w > 0 && h > 0)) return 2
  const cover = Math.max(fw / w, fh / h)
  return cover >= 1.15 ? cover : 2
}

/** The most it may be made bigger: four times, or twice 铺满 for a long picture. */
export const maxScale = box => Math.max(4, fillScale(box) * 2)

/**
 * Where the picture may be, at scale `s`: centred along a side it does not fill, and along one it does, never leaving
 * a gap at either edge. `x`, `y`: its offset from the centre.
 */
export function clampOffset({ fw, fh, w, h }, s, x, y) {
  const spareX = Math.max(0, (w * s - fw) / 2)
  const spareY = Math.max(0, (h * s - fh) / 2)
  return { x: Math.min(spareX, Math.max(-spareX, x)), y: Math.min(spareY, Math.max(-spareY, y)) }
}

/**
 * Scaled from `from` to `to` about a point of the frame (px from its top left): the offset that keeps what was under
 * that point under it.
 */
export function zoomAbout({ fw, fh }, from, to, point) {
  const px = point.x - fw / 2
  const py = point.y - fh / 2
  const k = to / from.s
  return { s: to, x: px - k * (px - from.x), y: py - k * (py - from.y) }
}

/** Whether a press that went from `start` to `end` in `ms` is a swipe to the next (1) or the last (-1) picture, else 0. */
export function swipeOf(dx, dy, ms, width) {
  if (Math.abs(dx) < Math.max(SWIPE_MIN, Math.abs(dy) * 1.2)) return 0
  const far = Math.abs(dx) >= Math.max(SWIPE_MIN * 2, width * SWIPE_SHARE)
  const fast = Math.abs(dx) / Math.max(1, ms) >= SWIPE_SPEED
  return far || fast ? (dx < 0 ? 1 : -1) : 0
}

const still = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

/**
 * Makes `frame` a place to look at one picture closely.
 * @param frame - the element the picture fills (the gestures are taken here).
 * @param options.onTap({ onPicture, mouse }) - a single tap or click (after the wait for a second one); not after a
 *   drag, a pinch or a swipe.
 * @param options.onStep(by) - a swipe at the picture's whole size: 1 the next, -1 the one before. Without it, no swiping.
 * @param options.canStep() - whether there is another picture to go to (else the swipe springs back).
 * @param options.onChange({ zoomed, scale, fill, covers }) - when it is made bigger or whole again, or the picture is
 *   another (a button shows 铺满, 放大 or 看全貌 by it): `covers`, whether 铺满 fills the frame with it.
 * → { show(element), toggle(point?), zoomBy(factor), fit(), zoomed(), state(), destroy() }
 */
export function zoomView(frame, { onTap = () => {}, onStep = null, canStep = () => true, onChange = () => {} } = {}) {
  const layer = document.createElement('div')
  layer.className = 'zoom-layer'
  frame.classList.add('zoom-frame')
  frame.replaceChildren(layer)
  let picture = null
  let view = { s: 1, x: 0, y: 0 }

  /** Lengths in the frame's own pixels: a page zoomed with CSS (界面大小) measures the pointer in the screen's. */
  const ratio = () => {
    const rect = frame.getBoundingClientRect()
    return { rect, k: frame.offsetWidth ? rect.width / frame.offsetWidth : 1 }
  }
  /** The frame, and the picture as it is drawn at scale 1: its element may be larger, the picture contained in it. */
  const box = () => {
    const fw = frame.clientWidth
    const fh = frame.clientHeight
    const ew = picture?.offsetWidth ?? 0
    const eh = picture?.offsetHeight ?? 0
    const nw = picture?.naturalWidth || picture?.videoWidth || 0
    const nh = picture?.naturalHeight || picture?.videoHeight || 0
    if (!(nw && nh && ew && eh)) return { fw, fh, w: ew, h: eh }
    const k = Math.min(ew / nw, eh / nh)
    return { fw, fh, w: nw * k, h: nh * k }
  }
  const local = event => {
    const { rect, k } = ratio()
    return { x: (event.clientX - rect.left) / k, y: (event.clientY - rect.top) / k }
  }
  const zoomed = () => view.s > 1.01
  let told = ''
  const tell = () => {
    const b = box()
    // Whether 铺满 fills the screen with it (a picture of another shape than the screen's), or only looks closer.
    const covers = b.w > 0 && b.h > 0 && Math.max(b.fw / b.w, b.fh / b.h) >= 1.15
    const said = `${zoomed()}|${covers}`
    if (said === told) return
    told = said
    onChange({ zoomed: zoomed(), scale: view.s, fill: fillScale(b), covers })
  }
  const paint = (glide = false) => {
    layer.classList.toggle('glide', glide && !still())
    const round = n => Math.round(n * 100) / 100
    layer.style.transform = view.s === 1 && !round(view.x) && !round(view.y) ? '' : `translate(${round(view.x)}px, ${round(view.y)}px) scale(${round(view.s * 1000) / 1000})`
    frame.classList.toggle('zoomed', zoomed())
    tell()
  }
  /** Back inside what is allowed: no smaller than whole, no bigger than the most, no gap at an edge. */
  const settle = (glide = true) => {
    const b = box()
    let next = view
    if (view.s < 1) next = { s: 1, x: 0, y: 0 }
    else if (view.s > maxScale(b)) next = zoomAbout(b, view, maxScale(b), { x: b.fw / 2, y: b.fh / 2 })
    view = { s: next.s, ...clampOffset(b, next.s, next.x, next.y) }
    paint(glide)
  }
  const fit = (glide = true) => {
    view = { s: 1, x: 0, y: 0 }
    paint(glide)
  }
  /** 铺满 / 看全貌, and a double tap: whole if bigger, else as big as 铺满 (about the point tapped). */
  const toggle = point => {
    if (zoomed()) return fit()
    const b = box()
    view = zoomAbout(b, view, fillScale(b), point ?? { x: b.fw / 2, y: b.fh / 2 })
    settle()
  }
  const zoomBy = (factor, point) => {
    const b = box()
    const to = Math.min(maxScale(b), Math.max(1, view.s * factor))
    view = zoomAbout(b, view, to, point ?? { x: b.fw / 2, y: b.fh / 2 })
    settle()
  }

  // ─── the pointers on the frame ───
  const pointers = new Map()
  let press = null // one finger (or the mouse): { id, start: {x, y}, at, from: view, moved, mode: 'pan' | 'swipe' | '' }
  let pinch = null // two: { d0, m0, from: view }
  let lastTap = null // { x, y, at }
  let tapTimer = null
  const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y)
  const middle = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })
  const startPinch = () => {
    const [a, b] = [...pointers.values()]
    pinch = { d0: Math.max(1, distance(a, b)), m0: middle(a, b), from: { ...view } }
    press = null
  }
  const onPicture = point => {
    if (!picture) return false
    const b = box()
    const cx = b.fw / 2 + view.x
    const cy = b.fh / 2 + view.y
    return Math.abs(point.x - cx) <= (b.w * view.s) / 2 && Math.abs(point.y - cy) <= (b.h * view.s) / 2
  }

  const down = event => {
    if (event.button > 0) return
    // A gesture over the picture is the picture's: nothing under the frame (the story) hears it.
    event.stopPropagation()
    try {
      frame.setPointerCapture?.(event.pointerId)
    } catch {
      // A pointer the frame cannot hold (gone already): followed as far as it is.
    }
    pointers.set(event.pointerId, local(event))
    layer.classList.remove('glide')
    if (pointers.size === 2) return startPinch()
    if (pointers.size > 2) return
    press = { id: event.pointerId, start: local(event), at: event.timeStamp || Date.now(), from: { ...view }, moved: false, mode: '', mouse: event.pointerType === 'mouse' }
  }
  const move = event => {
    if (!pointers.has(event.pointerId)) return
    pointers.set(event.pointerId, local(event))
    if (pinch && pointers.size >= 2) {
      event.preventDefault()
      const [a, b] = [...pointers.values()]
      const m = middle(a, b)
      const bx = box()
      // A little under whole and a little over the most while the fingers are down; back inside when they let go.
      const to = Math.min(maxScale(bx) * 1.25, Math.max(0.6, (pinch.from.s * distance(a, b)) / pinch.d0))
      const about = zoomAbout(bx, pinch.from, to, pinch.m0)
      view = { s: to, x: about.x + (m.x - pinch.m0.x), y: about.y + (m.y - pinch.m0.y) }
      return paint()
    }
    if (!press || press.id !== event.pointerId) return
    const here = local(event)
    const dx = here.x - press.start.x
    const dy = here.y - press.start.y
    if (!press.moved && Math.hypot(dx, dy) < TAP_SLOP) return
    event.preventDefault()
    if (!press.moved) {
      press.moved = true
      press.mode = zoomed() ? 'pan' : onStep && Math.abs(dx) > Math.abs(dy) ? 'swipe' : ''
    }
    if (press.mode === 'pan') {
      const b = box()
      view = { s: view.s, ...clampOffset(b, view.s, press.from.x + dx, press.from.y + dy) }
      paint()
    } else if (press.mode === 'swipe') {
      // Follows the finger; past the first or the last picture, only a little way.
      view = { s: 1, x: canStep(dx < 0 ? 1 : -1) ? dx : dx / 4, y: 0 }
      paint()
    }
  }
  const up = event => {
    if (!pointers.has(event.pointerId)) return
    event.stopPropagation()
    pointers.delete(event.pointerId)
    if (pinch) {
      if (pointers.size >= 2) return startPinch()
      pinch = null
      settle()
      // The finger still down goes on dragging, never a tap.
      const [id, at] = [...pointers.entries()][0] ?? []
      if (id !== undefined) press = { id, start: at, at: event.timeStamp || Date.now(), from: { ...view }, moved: true, mode: zoomed() ? 'pan' : '' }
      return
    }
    if (!press || press.id !== event.pointerId) return
    const done = press
    press = null
    if (event.type === 'pointercancel') return settle()
    if (done.mode === 'swipe') {
      const here = local(event)
      const by = swipeOf(here.x - done.start.x, here.y - done.start.y, (event.timeStamp || Date.now()) - done.at, frame.clientWidth)
      if (by && canStep(by)) {
        // In from the side it went towards (still where motion is reduced).
        view = { s: 1, x: 0, y: 0 }
        onStep(by)
        if (!still()) {
          view = { s: 1, x: by * Math.min(120, frame.clientWidth * 0.25), y: 0 }
          paint()
          void layer.offsetWidth
          view = { s: 1, x: 0, y: 0 }
        }
        return paint(true)
      }
      return fit()
    }
    if (done.moved) return settle()
    // A tap: a second one soon after, near the first, is a double tap; else it is told once the wait is over.
    const point = done.start
    const now = event.timeStamp || Date.now()
    if (lastTap && now - lastTap.at < DOUBLE_TAP_MS * 1.4 && distance(lastTap, point) < TAP_SLOP * 3) {
      clearTimeout(tapTimer)
      lastTap = null
      return toggle(point)
    }
    lastTap = { ...point, at: now }
    const where = { onPicture: onPicture(point), mouse: done.mouse }
    clearTimeout(tapTimer)
    tapTimer = setTimeout(() => {
      lastTap = null
      onTap(where)
    }, DOUBLE_TAP_MS)
  }
  const wheel = event => {
    if (!picture) return
    event.preventDefault()
    event.stopPropagation()
    // Lines and pages as pixels; a trackpad's pinch comes as a wheel with Ctrl, finer.
    const pixels = event.deltaY * (event.deltaMode === 1 ? 40 : event.deltaMode === 2 ? frame.clientHeight : 1)
    const factor = Math.exp(-pixels * (event.ctrlKey ? 0.01 : 0.0018))
    layer.classList.remove('glide')
    const b = box()
    const to = Math.min(maxScale(b), Math.max(1, view.s * factor))
    view = zoomAbout(b, view, to, local(event))
    view = { s: to, ...clampOffset(b, to, view.x, view.y) }
    paint()
  }
  // What the pointer started is the frame's: no click reaches what is around it (a tap is told by onTap).
  const swallow = event => event.stopPropagation()
  const noDrag = event => event.preventDefault()
  frame.addEventListener('pointerdown', down)
  frame.addEventListener('pointermove', move)
  frame.addEventListener('pointerup', up)
  frame.addEventListener('pointercancel', up)
  frame.addEventListener('wheel', wheel, { passive: false })
  frame.addEventListener('click', swallow)
  frame.addEventListener('dragstart', noDrag)
  // A screen turned or a window made smaller: still inside the frame.
  const resized = () => settle(false)
  const watcher = typeof ResizeObserver === 'function' ? new ResizeObserver(resized) : null
  if (watcher) watcher.observe(frame)
  else addEventListener('resize', resized)

  return {
    /** Another picture (an img or a video, made by the caller): whole, at first. */
    show(element) {
      if (element !== picture) {
        picture = element
        layer.replaceChildren(element)
        if (element.tagName === 'IMG' && !element.complete) element.addEventListener('load', () => tell(), { once: true })
        if (element.tagName === 'VIDEO') element.addEventListener('loadedmetadata', () => tell(), { once: true })
      }
      view = { s: 1, x: 0, y: 0 }
      told = ''
      paint()
    },
    toggle: point => toggle(point),
    zoomBy: factor => zoomBy(factor),
    fit: () => fit(),
    zoomed,
    state: () => ({ ...view, fill: fillScale(box()) }),
    destroy() {
      clearTimeout(tapTimer)
      watcher?.disconnect()
      if (!watcher) removeEventListener('resize', resized)
    },
  }
}

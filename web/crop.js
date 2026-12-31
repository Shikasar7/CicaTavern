// 裁切图片: the player places a frame on a picture before it is used (the player's ask, 2026-12-08: the automatic crop
// was not always where they wanted it). One dialog for every place that takes a picture: the workshop's thumbnail
// (4:3), its preview pictures (any shape, or the whole picture), the 我的发布 avatar (1:1), the palette's background.
//
// cropImage(source, options) → the part chosen, in the picture's own pixels: { x, y, w, h, moved }; { whole: true } for
// 不裁，用原图; null when cancelled. `moved` is false when the frame is where it started: the caller then makes the picture
// exactly as before (the same automatic crop, byte for byte).
//
// The frame moves by dragging inside it (mouse or finger), resizes by its corners, and grows or shrinks around its
// middle with the wheel or two fingers (a smaller frame is a closer look). The arrow keys move it a pixel of the picture
// (Shift: ten); + and − resize it. Enter is 确定, Escape 取消. A fixed shape (aspect) stays fixed through all of it.
import { t } from '/i18n.js'

const STYLE_ID = 'crop-style'
const MIN_SIDE = 16

function addStyle() {
  if (document.getElementById(STYLE_ID)) return
  const style = document.createElement('style')
  style.id = STYLE_ID
  style.textContent = `
.crop-dialog { width: min(760px, calc(100vw - 24px)); max-width: none; padding: 16px; }
.crop-dialog h2 { margin: 0 0 4px; font-size: 1.1em; }
.crop-dialog .crop-hint { margin: 0 0 10px; color: var(--muted, #777); font-size: .9em; }
.crop-stage { position: relative; margin: 0 auto; overflow: hidden; touch-action: none; user-select: none; -webkit-user-select: none; outline: none; }
.crop-stage:focus-visible { outline: 2px solid var(--accent, #c05030); outline-offset: 3px; }
.crop-stage img { display: block; width: 100%; height: 100%; pointer-events: none; }
.crop-frame { position: absolute; box-sizing: border-box; border: 2px solid #fff; box-shadow: 0 0 0 9999px rgba(0, 0, 0, .55), 0 0 0 1px rgba(0, 0, 0, .6) inset; cursor: move; touch-action: none; }
.crop-round { position: absolute; inset: 0; border: 2px solid rgba(255, 255, 255, .9); border-radius: 50%; box-shadow: 0 0 0 1px rgba(0, 0, 0, .45); pointer-events: none; }
.crop-frame::before, .crop-frame::after { content: ''; position: absolute; pointer-events: none; border: 0 dashed rgba(255, 255, 255, .5); }
.crop-frame::before { left: 33.333%; right: 33.333%; top: 0; bottom: 0; border-left-width: 1px; border-right-width: 1px; }
.crop-frame::after { top: 33.333%; bottom: 33.333%; left: 0; right: 0; border-top-width: 1px; border-bottom-width: 1px; }
.crop-handle { position: absolute; width: 18px; height: 18px; box-sizing: border-box; background: #fff; border: 1px solid rgba(0, 0, 0, .5); border-radius: 3px; touch-action: none; }
.crop-handle[data-corner=nw] { left: -2px; top: -2px; cursor: nwse-resize; }
.crop-handle[data-corner=ne] { right: -2px; top: -2px; cursor: nesw-resize; }
.crop-handle[data-corner=sw] { left: -2px; bottom: -2px; cursor: nesw-resize; }
.crop-handle[data-corner=se] { right: -2px; bottom: -2px; cursor: nwse-resize; }
.crop-actions { display: flex; flex-wrap: wrap; gap: 8px; justify-content: flex-end; margin-top: 12px; }
.crop-actions .crop-spacer { flex: 1; }
@media (max-width: 600px) {
  .crop-dialog { width: 100vw; max-height: 100dvh; padding: 12px; border-radius: 0; }
  .crop-handle { width: 28px; height: 28px; }
  .crop-actions .btn { min-height: 44px; flex: 1 1 40%; }
  .crop-actions .crop-spacer { display: none; }
}`
  document.head.append(style)
}

const loadImage = src => new Promise((resolve, reject) => {
  const image = new Image()
  image.onload = () => resolve(image)
  image.onerror = () => reject(new Error(t`这张图读不了，换一张试试`))
  image.src = src
})

/** The largest frame of `aspect` (width ÷ height) in the middle of a picture: the automatic crop. */
export function centeredRect(width, height, aspect) {
  if (!aspect) return { x: 0, y: 0, w: width, h: height }
  const w = Math.min(width, height * aspect)
  const h = w / aspect
  return { x: (width - w) / 2, y: (height - h) / 2, w, h }
}

/** A frame kept inside the picture, at least MIN_SIDE, of its shape when it has one. */
export function clampRect(rect, width, height, aspect) {
  let { w, h } = rect
  const least = Math.min(MIN_SIDE, width, height)
  if (aspect) {
    w = Math.min(Math.max(w, least, least * aspect), width, height * aspect)
    h = w / aspect
  } else {
    w = Math.min(Math.max(w, least), width)
    h = Math.min(Math.max(h, least), height)
  }
  const x = Math.min(Math.max(rect.x, 0), width - w)
  const y = Math.min(Math.max(rect.y, 0), height - h)
  return { x, y, w, h }
}

/** The frame grown (factor > 1) or shrunk around a point of the picture, shape kept. */
export function scaleRect(rect, factor, width, height, aspect, at = { x: rect.x + rect.w / 2, y: rect.y + rect.h / 2 }) {
  const w = rect.w * factor
  const h = aspect ? w / aspect : rect.h * factor
  return clampRect({ x: at.x - (at.x - rect.x) * (w / rect.w), y: at.y - (at.y - rect.y) * (h / rect.h), w, h }, width, height, aspect)
}

/** A corner dragged to a point of the picture: the opposite corner stays, the shape is kept. */
export function dragCorner(rect, corner, point, width, height, aspect) {
  const fixedX = corner.includes('w') ? rect.x + rect.w : rect.x
  const fixedY = corner.includes('n') ? rect.y + rect.h : rect.y
  const room = { w: corner.includes('w') ? fixedX : width - fixedX, h: corner.includes('n') ? fixedY : height - fixedY }
  let w = Math.min(Math.max(Math.abs(point.x - fixedX), MIN_SIDE), room.w)
  let h = Math.min(Math.max(Math.abs(point.y - fixedY), MIN_SIDE), room.h)
  if (aspect) {
    // The larger of the two pulls; neither goes past the picture.
    w = Math.max(w, h * aspect)
    w = Math.min(w, room.w, room.h * aspect)
    h = w / aspect
  }
  return { x: corner.includes('w') ? fixedX - w : fixedX, y: corner.includes('n') ? fixedY - h : fixedY, w, h }
}

/**
 * @param source - a File/Blob or an image address.
 * @param {{ aspect?: number | null, whole?: boolean, start?: 'center' | 'whole' | { x: number, y: number, w: number, h: number }, round?: boolean, title?: string }} [options]
 *   aspect: width ÷ height to keep (4 / 3, 1); none: any shape.
 *   whole: offer 不裁，用原图 (where the picture may be used as it is).
 *   start: 'center' (the automatic crop: the largest frame of `aspect` in the middle), 'whole', or a frame { x, y, w, h }.
 *   round: the picture is shown in a circle: one is drawn in the frame.
 *   title: the dialog's heading.
 */
export async function cropImage(source, { aspect = null, whole = false, start = 'center', round = false, title = t`裁切图片` } = {}) {
  addStyle()
  const url = typeof source === 'string' ? source : URL.createObjectURL(source)
  let image
  try {
    image = await loadImage(url)
  } finally {
    if (typeof source !== 'string') setTimeout(() => URL.revokeObjectURL(url), 0)
  }
  const width = image.naturalWidth
  const height = image.naturalHeight
  if (!width || !height) throw new Error(t`这张图读不了，换一张试试`)
  const first = typeof start === 'object' ? start : start === 'whole' ? { x: 0, y: 0, w: width, h: height } : centeredRect(width, height, aspect)
  let rect = clampRect(first, width, height, aspect)
  const initial = { ...rect }

  return new Promise(resolve => {
    const dialog = document.createElement('dialog')
    dialog.className = 'dialog crop-dialog'
    dialog.setAttribute('aria-label', title)
    const heading = Object.assign(document.createElement('h2'), { textContent: title })
    const hint = Object.assign(document.createElement('p'), {
      className: 'crop-hint',
      textContent: aspect ? t`拖动框选位置，拖四角或用滚轮、双指缩放；比例固定。方向键微调。` : t`拖动框选位置，拖四角调大小，也可以用滚轮、双指缩放。方向键微调。`,
    })
    const stage = document.createElement('div')
    stage.className = 'crop-stage'
    stage.tabIndex = 0
    stage.setAttribute('role', 'application')
    stage.setAttribute('aria-label', t`裁切框：方向键移动，Shift 加方向键移动得多，加号减号缩放`)
    const shown = image.cloneNode()
    shown.alt = ''
    const frame = document.createElement('div')
    frame.className = 'crop-frame'
    if (round) frame.append(Object.assign(document.createElement('span'), { className: 'crop-round' }))
    for (const corner of ['nw', 'ne', 'sw', 'se']) {
      const handle = document.createElement('span')
      handle.className = 'crop-handle'
      handle.dataset.corner = corner
      frame.append(handle)
    }
    stage.append(shown, frame)
    const actions = document.createElement('div')
    actions.className = 'crop-actions'
    const button = (text, className, onclick) => Object.assign(document.createElement('button'), { type: 'button', className, textContent: text, onclick })
    let done = false
    const finish = value => {
      if (done) return
      done = true
      dialog.close()
      dialog.remove()
      resolve(value)
    }
    const moved = () => Math.abs(rect.x - initial.x) > 0.5 || Math.abs(rect.y - initial.y) > 0.5 || Math.abs(rect.w - initial.w) > 0.5 || Math.abs(rect.h - initial.h) > 0.5
    const result = () => {
      const changed = moved()
      const out = changed ? clampRect({ x: Math.round(rect.x), y: Math.round(rect.y), w: Math.round(rect.w), h: Math.round(rect.h) }, width, height, null) : { ...initial }
      return { ...out, moved: changed }
    }
    actions.append(
      button(t`复原`, 'btn small ghost crop-reset', () => { rect = { ...initial }; place() }),
      Object.assign(document.createElement('span'), { className: 'crop-spacer' }),
      ...(whole ? [button(t`不裁，用原图`, 'btn ghost crop-whole', () => finish({ whole: true }))] : []),
      button(t`取消`, 'btn ghost crop-cancel', () => finish(null)),
      button(t`确定`, 'btn primary crop-ok', () => finish(result())),
    )
    dialog.append(heading, hint, stage, actions)
    dialog.addEventListener('cancel', event => {
      event.preventDefault()
      finish(null)
    })
    dialog.addEventListener('close', () => finish(null))
    document.body.append(dialog)

    // The picture fitted into the window: `scale` screen pixels per picture pixel.
    let scale = 1
    const fit = () => {
      const roomW = Math.min(dialog.clientWidth - 32, 728)
      const roomH = Math.max(160, Math.min(window.innerHeight * 0.62, 560))
      scale = Math.min(roomW / width, roomH / height, 4)
      stage.style.width = `${Math.round(width * scale)}px`
      stage.style.height = `${Math.round(height * scale)}px`
      place()
    }
    const place = () => {
      frame.style.left = `${rect.x * scale}px`
      frame.style.top = `${rect.y * scale}px`
      frame.style.width = `${rect.w * scale}px`
      frame.style.height = `${rect.h * scale}px`
      stage.dataset.rect = [rect.x, rect.y, rect.w, rect.h].map(n => Math.round(n)).join(',')
    }
    const toPicture = event => {
      const box = stage.getBoundingClientRect()
      return { x: (event.clientX - box.left) / scale, y: (event.clientY - box.top) / scale }
    }

    // Pointers: one drags (the frame, or a corner); two pinch.
    const pointers = new Map()
    let drag = null
    let pinch = null
    stage.addEventListener('pointerdown', event => {
      event.preventDefault()
      stage.focus({ preventScroll: true })
      pointers.set(event.pointerId, toPicture(event))
      try { stage.setPointerCapture(event.pointerId) } catch {}
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()]
        pinch = { distance: Math.hypot(a.x - b.x, a.y - b.y) || 1, rect: { ...rect } }
        drag = null
        return
      }
      const corner = event.target.closest?.('.crop-handle')?.dataset.corner
      const at = toPicture(event)
      if (corner) drag = { corner }
      else if (event.target.closest?.('.crop-frame')) drag = { from: at, rect: { ...rect } }
      else {
        // A press outside the frame: the frame's middle comes there.
        rect = clampRect({ ...rect, x: at.x - rect.w / 2, y: at.y - rect.h / 2 }, width, height, aspect)
        drag = { from: at, rect: { ...rect } }
        place()
      }
    })
    stage.addEventListener('pointermove', event => {
      if (!pointers.has(event.pointerId)) return
      const at = toPicture(event)
      pointers.set(event.pointerId, at)
      if (pinch && pointers.size === 2) {
        const [a, b] = [...pointers.values()]
        const distance = Math.hypot(a.x - b.x, a.y - b.y) || 1
        // Fingers apart: a closer look (a smaller frame).
        rect = scaleRect(pinch.rect, pinch.distance / distance, width, height, aspect)
      } else if (drag?.corner) rect = dragCorner(rect, drag.corner, at, width, height, aspect)
      else if (drag) rect = clampRect({ ...drag.rect, x: drag.rect.x + at.x - drag.from.x, y: drag.rect.y + at.y - drag.from.y }, width, height, aspect)
      place()
    })
    const lift = event => {
      pointers.delete(event.pointerId)
      if (pointers.size < 2) pinch = null
      if (!pointers.size) drag = null
    }
    stage.addEventListener('pointerup', lift)
    stage.addEventListener('pointercancel', lift)
    stage.addEventListener('wheel', event => {
      event.preventDefault()
      // Wheel up: a closer look (a smaller frame), around where the pointer is when it is in the frame.
      const at = toPicture(event)
      const inside = at.x >= rect.x && at.x <= rect.x + rect.w && at.y >= rect.y && at.y <= rect.y + rect.h
      rect = scaleRect(rect, event.deltaY < 0 ? 0.92 : 1 / 0.92, width, height, aspect, inside ? at : undefined)
      place()
    }, { passive: false })
    dialog.addEventListener('keydown', event => {
      if (event.target.closest?.('button')) return
      const step = event.shiftKey ? 10 : 1
      const moves = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }
      if (moves[event.key]) {
        rect = clampRect({ ...rect, x: rect.x + moves[event.key][0], y: rect.y + moves[event.key][1] }, width, height, aspect)
      } else if (event.key === '+' || event.key === '=') rect = scaleRect(rect, 1 / 1.05, width, height, aspect)
      else if (event.key === '-' || event.key === '_') rect = scaleRect(rect, 1.05, width, height, aspect)
      else if (event.key === 'Enter') return void (event.preventDefault(), finish(result()))
      else return
      event.preventDefault()
      place()
    })
    window.addEventListener('resize', fit)
    dialog.addEventListener('close', () => window.removeEventListener('resize', fit))
    dialog.showModal()
    fit()
    stage.focus({ preventScroll: true })
  })
}

/** The part `rect` of a picture drawn at outW × outH (the caller encodes the canvas). */
export async function drawCrop(source, rect, outW, outH) {
  const image = typeof source === 'string' ? await loadImage(source) : source
  const canvas = document.createElement('canvas')
  canvas.width = outW
  canvas.height = outH
  canvas.getContext('2d').drawImage(image, rect.x, rect.y, rect.w, rect.h, 0, 0, outW, outH)
  return canvas
}

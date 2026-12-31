// @ts-check
// How far a picture is made smaller before it is shown small (web/crisp.js). Pure.

/** A copy is worth making only when the picture is drawn at less than this of its own size. */
const WORTH = 0.6
/** Copies are made for at most this many screen pixels to one of the page's. */
const DENSEST = 3

/** The size to draw a picture at for a box it covers (object-fit: cover), or null when it is near enough as it is. */
export function crispSize(picture, box, density = 1) {
  if (!(picture.width > 0 && picture.height > 0 && box.width > 0 && box.height > 0)) return null
  const scale = Math.max(box.width / picture.width, box.height / picture.height) * Math.max(1, Math.min(DENSEST, density))
  if (scale >= WORTH) return null
  return { width: Math.max(1, Math.round(picture.width * scale)), height: Math.max(1, Math.round(picture.height * scale)) }
}

/** The sizes drawn on the way there: each half of the last, so every pixel of the picture counts, then the one wanted. */
export function halvings(width, height, size) {
  const steps = []
  while (width > size.width * 2 && height > size.height * 2) {
    width = Math.max(size.width, Math.round(width / 2))
    height = Math.max(size.height, Math.round(height / 2))
    steps.push({ width, height })
  }
  return [...steps, { width: size.width, height: size.height }]
}

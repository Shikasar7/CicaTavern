// @ts-check
// Small pictures of large ones, drawn well. A browser draws a 1248×1920 picture 220 pixels wide from a few of its
// pixels: hair and folds break into steps. Here the picture is halved until it is near the size shown, once, and that
// copy shown instead (kept for the next time the board is drawn). Still pictures only: a moving one would stop.
import { crispSize, halvings } from '/shared/crisp.js'

const MOST = 160
const kept = new Map() // address → { url, width, height } of the copy last made
const making = new Map()

/** The copy made of a picture, when there is one, else the picture: what to give an <img> at once. */
export const crispOf = src => kept.get(src)?.url ?? src

function shrink(image, size) {
  let source = image
  for (const step of halvings(image.naturalWidth, image.naturalHeight, size)) {
    const canvas = Object.assign(document.createElement('canvas'), step)
    const context = canvas.getContext('2d')
    context.imageSmoothingEnabled = true
    context.imageSmoothingQuality = 'high'
    context.drawImage(source, 0, 0, step.width, step.height)
    if (source !== image) source.width = source.height = 0
    source = canvas
  }
  return new Promise(resolve => source.toBlob(blob => {
    source.width = source.height = 0
    resolve(blob)
  }, 'image/webp', 0.92))
}

function loaded(src) {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = reject
    image.src = src
  })
}

async function make(src, box) {
  const image = await loaded(src)
  const size = crispSize({ width: image.naturalWidth, height: image.naturalHeight }, box, devicePixelRatio || 1)
  if (!size) return null
  const blob = await shrink(image, size)
  if (!blob) return null
  const copy = { ...size, url: URL.createObjectURL(blob) }
  await loaded(copy.url)
  const before = kept.get(src)
  kept.delete(src)
  kept.set(src, copy)
  // One on screen keeps its picture after its address is given back; a drawing after that asks anew.
  if (before) URL.revokeObjectURL(before.url)
  while (kept.size > MOST) {
    const [oldest, { url }] = kept.entries().next().value
    kept.delete(oldest)
    URL.revokeObjectURL(url)
  }
  return copy
}

/**
 * Has `img` show a copy of `src` drawn at the size it is shown (object-fit: cover), as soon as it has one. An <img>
 * made with crispOf(src) starts with the copy made before, so drawing the board again does not flash.
 */
export function crisp(img, src) {
  if (!src || typeof ResizeObserver !== 'function') return img
  const watch = new ResizeObserver(() => {
    const box = { width: img.clientWidth, height: img.clientHeight }
    if (!box.width || !box.height) return
    watch.disconnect()
    const copy = kept.get(src)
    const enough = copy && copy.width >= box.width * 0.95 && copy.height >= box.height * 0.95
    if (enough) return
    const key = `${src}|${Math.round(box.width)}`
    if (!making.has(key)) making.set(key, make(src, box).catch(() => null).finally(() => making.delete(key)))
    making.get(key).then(made => { if (made && kept.get(src) === made) img.src = made.url })
  })
  watch.observe(img)
  return img
}

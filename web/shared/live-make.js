// @ts-check
// 立绘微动 made in the app (plans/33): the extra pictures of a 立绘 (plans/32) worked out from its cut-out, in plain
// arrays, so a Web Worker (web/live-make-worker.js), the page and the tests run the same code. Ported from
// scripts/sprite-live-assets.py without its libraries: the depth swelled from the outline, what sways (far from the
// body's trunk), the head and shoulders to send for an edit of the eyes, the edited picture lined up with the original,
// and only the two eyes pasted back. No OffscreenCanvas (old Android WebViews lack it): pictures come in and go out as
// RGBA bytes; decoding and encoding them is the page's.
import { bodyRows } from './sprite-live.js'

/** What the model is asked, for each edit (the script's two). */
export const EYE_PROMPTS = {
  closed: 'Edit this anime illustration: close the character\'s eyes naturally, as at the bottom of a blink - relaxed upper '
    + 'eyelids lowered fully, eyelashes pointing down along a soft closed-lid curve, the same eyelid colour and line style '
    + 'as the original art. Change NOTHING else: keep the exact same face, eyebrows, mouth, hair strands, clothes, colours, '
    + 'lighting, framing, image size and plain white background. Every pixel outside the eyes must stay as it is.',
  half: 'Edit this anime illustration: make the character\'s eyes HALF-CLOSED, as in the middle of a blink - upper eyelids '
    + 'lowered halfway so only the lower half of each iris shows, eyelashes following the lowered lid, same eyelid colour '
    + 'and line style as the original art. Change NOTHING else: keep the exact same face, eyebrows, mouth, hair strands, '
    + 'clothes, colours, lighting, framing, image size and plain white background. Every pixel outside the eyes must stay '
    + 'as it is.',
}

/** The head crop goes to the model this big (a square). */
export const HEAD_SIDE = 1024

// ─── Small tools ─────────────────────────────────────────────────────

/** The alpha channel of RGBA bytes. */
export function alphaOf(rgba, width, height) {
  const out = new Uint8Array(width * height)
  for (let i = 0; i < out.length; i++) out[i] = rgba[i * 4 + 3]
  return out
}

/**
 * Distance from each set pixel to the nearest unset one (two chamfer passes, 1 and √2: within a few per cent of the
 * true distance). Unset pixels are 0; the picture's border counts as unset when `edge` (a figure running off the
 * bottom is not thin there: false).
 */
export function distanceInside(set, width, height, edge = false) {
  const INF = 1e9
  const d = new Float32Array(width * height)
  for (let i = 0; i < d.length; i++) d[i] = set[i] ? INF : 0
  const D = Math.SQRT2
  const at = (x, y) => (x < 0 || y < 0 || x >= width || y >= height ? (edge ? 0 : INF) : d[y * width + x])
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x
      if (!d[i]) continue
      d[i] = Math.min(d[i], at(x - 1, y) + 1, at(x, y - 1) + 1, at(x - 1, y - 1) + D, at(x + 1, y - 1) + D)
    }
  }
  for (let y = height - 1; y >= 0; y--) {
    for (let x = width - 1; x >= 0; x--) {
      const i = y * width + x
      if (!d[i]) continue
      d[i] = Math.min(d[i], at(x + 1, y) + 1, at(x, y + 1) + 1, at(x + 1, y + 1) + D, at(x - 1, y + 1) + D)
    }
  }
  // Nothing unset anywhere (and no edge): far, but finite.
  for (let i = 0; i < d.length; i++) if (d[i] >= INF) d[i] = width + height
  return d
}

/** One box blur pass along rows (then columns), radius r, edges held. In place via `tmp`. */
function boxPass(src, dst, width, height, r, horizontal) {
  const n = horizontal ? width : height
  const lines = horizontal ? height : width
  const step = horizontal ? 1 : width
  const span = 2 * r + 1
  for (let line = 0; line < lines; line++) {
    const base = horizontal ? line * width : line
    let sum = 0
    for (let k = -r; k <= r; k++) sum += src[base + Math.min(n - 1, Math.max(0, k)) * step]
    for (let k = 0; k < n; k++) {
      dst[base + k * step] = sum / span
      const out = Math.max(0, k - r)
      const into = Math.min(n - 1, k + r + 1)
      sum += src[base + into * step] - src[base + out * step]
    }
  }
}

/** A Gaussian blur of `sigma` px, near enough: three box blurs each way. A new Float32Array. */
export function blur(values, width, height, sigma) {
  const out = Float32Array.from(values)
  if (!(sigma > 0.3)) return out
  // Three boxes whose variance adds up to sigma².
  const r = Math.max(1, Math.round((Math.sqrt(4 * sigma * sigma + 1) - 1) / 2))
  const tmp = new Float32Array(out.length)
  for (let pass = 0; pass < 3; pass++) {
    boxPass(out, tmp, width, height, r, true)
    boxPass(tmp, out, width, height, r, false)
  }
  return out
}

/**
 * Values outside the figure taken from the nearest inside (blurs of growing size, normalised), so a later blur never
 * pulls the edge toward the background's nothing.
 */
export function spread(values, inside, width, height) {
  const out = Float32Array.from(values)
  let known = new Float32Array(width * height)
  for (let i = 0; i < known.length; i++) known[i] = inside[i] ? 1 : 0
  const reach = Math.max(width, height)
  for (const radius of [3, 9, 27, 81, 243]) {
    const sigma = radius / 2
    const weighted = new Float32Array(out.length)
    for (let i = 0; i < out.length; i++) weighted[i] = out[i] * known[i]
    const num = blur(weighted, width, height, sigma)
    const den = blur(known, width, height, sigma)
    const next = new Float32Array(known.length)
    for (let i = 0; i < out.length; i++) {
      if (known[i] >= 1) {
        next[i] = 1
        continue
      }
      if (den[i] > 1e-3) {
        out[i] = num[i] / den[i]
        next[i] = 1
      }
    }
    known = next
    if (radius > reach) break
  }
  return out
}

/** The value below which a share `q` of `values` (where `where` is set) lies. */
function percentile(values, where, q) {
  const list = []
  for (let i = 0; i < values.length; i++) if (!where || where[i]) list.push(values[i])
  if (!list.length) return 0
  list.sort((a, b) => a - b)
  return list[Math.min(list.length - 1, Math.max(0, Math.floor(q * (list.length - 1))))]
}

/** The biggest 4-connected group of set pixels, as 0/1 bytes. */
export function largestPart(set, width, height) {
  const labels = new Int32Array(width * height)
  const stack = new Int32Array(width * height)
  let best = 0
  let bestSize = 0
  let label = 0
  for (let start = 0; start < set.length; start++) {
    if (!set[start] || labels[start]) continue
    label++
    let top = 0
    let size = 0
    stack[top++] = start
    labels[start] = label
    while (top) {
      const i = stack[--top]
      size++
      const x = i % width
      const near = [x > 0 ? i - 1 : -1, x < width - 1 ? i + 1 : -1, i - width, i + width]
      for (const j of near) {
        if (j < 0 || j >= set.length || !set[j] || labels[j]) continue
        labels[j] = label
        stack[top++] = j
      }
    }
    if (size > bestSize) {
      bestSize = size
      best = label
    }
  }
  const out = new Uint8Array(set.length)
  for (let i = 0; i < out.length; i++) out[i] = labels[i] === best && best ? 1 : 0
  return out
}

const solidOf = (alpha, cut = 128) => {
  const out = new Uint8Array(alpha.length)
  for (let i = 0; i < alpha.length; i++) out[i] = alpha[i] > cut ? 1 : 0
  return out
}

const toBytes = values => {
  const out = new Uint8Array(values.length)
  for (let i = 0; i < values.length; i++) out[i] = Math.max(0, Math.min(255, Math.round(values[i] * 255)))
  return out
}

// ─── The head ────────────────────────────────────────────────────────

/**
 * Where the head is: its middle and radius, read from how thick the figure is (the distance inside its outline)
 * rather than from its top rows, which a fox's ears, a crown, a tall hat or a raised sword make wrong. Thin things
 * (a blade, an ear's tip, a crown's points, strands of hair) are never thick; the head is the first round, thick part
 * from the top: the first row whose thickest point is near the thickness the head should have, then the thickest point
 * a little below that. → { x, y, r } in pixels.
 */
export function headOf(alpha, width, height) {
  const solid = solidOf(alpha)
  const dist = distanceInside(solid, width, height)
  let top = 0
  while (top < height - 1 && !rowHas(solid, width, top)) top++
  let bottom = height - 1
  while (bottom > top && !rowHas(solid, width, bottom)) bottom--
  const tall = bottom - top + 1
  // Each row's thickest point (and where it is).
  const peak = new Float32Array(height)
  const peakX = new Int32Array(height)
  for (let y = top; y <= bottom; y++) {
    let best = 0
    let bx = 0
    for (let x = 0; x < width; x++) {
      const v = dist[y * width + x]
      if (v > best) {
        best = v
        bx = x
      }
    }
    peak[y] = best
    peakX[y] = bx
  }
  // The upper body's middle across: the thick part of its rows (thin things — a blade, strands — weigh little).
  let sum = 0
  let weight = 0
  for (let y = top; y < top + tall * 0.4; y++) {
    for (let x = 0; x < width; x++) {
      const v = dist[y * width + x]
      if (v > tall * 0.02) {
        sum += x * v
        weight += v
      }
    }
  }
  const axis = weight ? sum / weight : width / 2
  // The first row from the top at least r thick, for growing r. Going past the head's own thickness, that row jumps
  // from the head down to the shoulders: the biggest such jump (for its size) gives the head. Ears, a crown, a blade
  // are thinner than the head, so they only move the first rows for small r.
  const first = []
  const reach = top + Math.round(tall * 0.6)
  let y = top
  const rMin = Math.max(2, tall * 0.022)
  const rMax = tall * 0.13
  const step = Math.max(0.5, tall * 0.002)
  for (let r = rMin; r <= rMax; r += step) {
    while (y < reach && peak[y] < r) y++
    first.push({ r, y })
  }
  let best = null
  for (let i = 0; i + 1 < first.length; i++) {
    const { r, y: at } = first[i]
    if (at >= reach) break
    // The thickest row of this part, before the jump.
    let cy = at
    // (Within a head's height of where it first was that thick: further down is the neck widening into shoulders.)
    for (let k = at; k < first[i + 1].y && k < reach && k < at + r * 1.2; k++) if (peak[k] > peak[cy] && peak[k] < first[i + 1].r) cy = k
    const jump = (first[i + 1].y - at) / r
    const off = Math.abs(peakX[cy] - axis) / Math.max(r, tall * 0.05)
    // A head is near the upper body's middle, and between a twenty-fifth and a ninth of the figure's height across
    // (r: half of that): weighed against, not ruled out.
    const fits = (r >= tall * 0.028 && r <= tall * 0.1 ? 1 : 0.6) * (off < 1.6 ? 1 : 0.3)
    const score = Math.min(jump, 3) * fits
    if (!best || score > best.score) best = { score, x: peakX[cy], y: cy, r: peak[cy] }
  }
  // Sure enough: a clear jump. Else (hair, arms or a weapon all one mass with the head) the head is guessed from the
  // figure's proportions: in the middle of the upper body, a little below its thick top.
  if (best && best.score >= 0.8) return { x: best.x, y: best.y, r: best.r, sure: false }
  let thick = top
  while (thick < reach && peak[thick] < tall * 0.03) thick++
  const r = tall * 0.06
  return { x: Math.round(axis), y: Math.round(Math.min(thick, top + tall * 0.15) + r * 1.3), r, sure: false }
}

function rowHas(solid, width, y) {
  for (let x = 0; x < width; x++) if (solid[y * width + x]) return true
  return false
}

/** Whether a pixel looks like skin as anime paints it: warm, light, not grey, not strongly coloured. */
export function skinLike(r, g, b) {
  const max = Math.max(r, g, b)
  const sat = (max - Math.min(r, g, b)) / Math.max(max, 1)
  return r >= g && g >= b * 0.9 && r - b > 12 && r - b < 120 && r - g < 70 && max > 140 && sat > 0.06 && sat < 0.55
}

/**
 * The face: the topmost patch of skin of a face's size in the upper half of the figure (hands and a bare chest are
 * lower, or smaller). Reads colour, so ears, crowns, hats and weapons sticking up above the head never count; a mask
 * or veil, very pale or dark skin, or no one human gives null (headOf reads the outline then).
 * @param rgba - the cut-out (its alpha set), width × height → { x, y, w, h } (its box) or null
 */
export function faceOf(rgba, width, height) {
  // A small copy: a face is big, and it is quick.
  const k = Math.min(1, 320 / height)
  const w = Math.max(1, Math.round(width * k))
  const h = Math.max(1, Math.round(height * k))
  const small = k < 1 ? resize(rgba, width, height, w, h) : rgba
  let top = -1
  let bottom = -1
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (small[(y * w + x) * 4 + 3] > 128) {
        if (top < 0) top = y
        bottom = y
        break
      }
    }
  }
  if (top < 0) return null
  const tall = bottom - top + 1
  let skin = new Uint8Array(w * h)
  for (let y = top; y < top + tall * 0.5; y++) {
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4
      if (small[o + 3] > 200 && skinLike(small[o], small[o + 1], small[o + 2])) skin[y * w + x] = 1
    }
  }
  // Specks (a lit strand, a bead) away; the face's own gaps (eyes, brows) closed.
  skin = grow(grow(skin, w, h, -1), w, h, 1)
  skin = grow(grow(skin, w, h, 2), w, h, -2)
  const found = parts(skin, w, h)
  const least = (tall * 0.035) ** 2
  const big = found.filter(part => part.n >= least)
  if (!big.length) return null
  const largest = big[0].n
  // The topmost of the big ones (a strip between a veil and the fringe is a face too; a speck of neck is not). A face
  // starts high: one starting a quarter of the figure down is a bare chest under a face in shadow.
  const faces = big.filter(part => part.n >= largest * 0.3 && part.x1 - part.x0 >= tall * 0.03 && part.y1 - part.y0 >= tall * 0.025 && part.y0 - top < tall * 0.25)
  if (!faces.length) return null
  const face = faces.reduce((a, b) => (b.y0 < a.y0 ? b : a))
  // The face alone, when the skin runs on into a neck, shoulders or a chest: how wide its first rows are, and about
  // as tall again.
  const inPart = new Uint8Array(w * h)
  for (const i of face.pixels) inPart[i] = 1
  const widthOver = (from, to) => {
    const widths = []
    for (let y = from; y <= Math.min(to, face.y1); y++) {
      let x0 = -1
      let x1 = -1
      for (let x = face.x0; x <= face.x1; x++) {
        if (!inPart[y * w + x]) continue
        if (x0 < 0) x0 = x
        x1 = x
      }
      if (x0 >= 0) widths.push(x1 - x0 + 1)
    }
    widths.sort((a, b) => a - b)
    return widths.length ? widths[Math.floor(widths.length / 2)] : face.x1 - face.x0 + 1
  }
  const first = widthOver(face.y0, face.y0 + Math.round(tall * 0.05))
  const fh = Math.min(face.y1 - face.y0 + 1, Math.round(first * 1.3))
  const fw = Math.max(first, widthOver(face.y0, face.y0 + Math.round(fh * 0.7)))
  // A face is not as wide as the body: that is a bare back or a robe the colour of skin.
  if (fw > tall * 0.22) return null
  let sum = 0
  let n = 0
  for (const i of face.pixels) {
    if (Math.floor(i / w) > face.y0 + fh) continue
    sum += i % w
    n++
  }
  const cx = n ? sum / n : (face.x0 + face.x1) / 2
  return { x: (cx - fw / 2) / k, y: face.y0 / k, w: fw / k, h: fh / k }
}

/**
 * The head and shoulders, to send for an edit of the eyes: a square with the head's middle at 40% down and in the
 * middle across, about six head-radii wide, so whatever sits on the head (ears, a crown, a hat) and a misread head both
 * still leave the eyes inside. The face is found by its skin (faceOf), else the head by the outline (headOf). May run
 * past the picture's edges (that part is sent white).
 * @param rgba - the cut-out, width × height → { x, y, side, head: { x, y, r, sure } } in pixels
 */
export function headBox(rgba, width, height) {
  const alpha = alphaOf(rgba, width, height)
  const solid = solidOf(alpha)
  const face = faceOf(rgba, width, height)
  // The face's skin runs from under the fringe to the chin (and the neck, often): the head's middle is about its
  // upper third, the head about as wide as the face again with hair.
  const head = face ? { x: face.x + face.w / 2, y: face.y + face.h * 0.35, r: face.w * 0.95, sure: true } : headOf(alpha, width, height)
  let top = 0
  while (top < height - 1 && !rowHas(solid, width, top)) top++
  let bottom = height - 1
  while (bottom > top && !rowHas(solid, width, bottom)) bottom--
  const tall = bottom - top + 1
  // Head and shoulders: about six head-widths of the face across, at least a third of the figure. Found only by its
  // outline (no face to see), the head may be anything on top: half the figure, the head guess high in it.
  const side = Math.round(head.sure ? Math.min(width, tall * 0.62, Math.max(head.r * 6.8, tall * 0.36)) : Math.min(width, tall * 0.5))
  const box = { x: Math.round(head.x - side / 2), y: Math.round(head.y - side * (head.sure ? 0.38 : 0.3)), side, head }
  // Never starting above the figure by more than a little: what is up there is nothing.
  box.y = Math.max(box.y, top - Math.round(side * 0.06))
  return box
}

/**
 * The square `box` cut out of RGBA bytes, `out` × `out`, on white (what the model is shown: no transparency).
 * Bilinear when scaled. → Uint8ClampedArray RGBA, alpha 255.
 */
export function cropOnWhite(rgba, width, height, box, out = box.side) {
  const pixels = new Uint8ClampedArray(out * out * 4)
  const scale = box.side / out
  for (let y = 0; y < out; y++) {
    for (let x = 0; x < out; x++) {
      const sx = box.x + (x + 0.5) * scale - 0.5
      const sy = box.y + (y + 0.5) * scale - 0.5
      const [r, g, b, a] = sample(rgba, width, height, sx, sy)
      const o = (y * out + x) * 4
      const k = a / 255
      pixels[o] = r * k + 255 * (1 - k)
      pixels[o + 1] = g * k + 255 * (1 - k)
      pixels[o + 2] = b * k + 255 * (1 - k)
      pixels[o + 3] = 255
    }
  }
  return pixels
}

/** RGBA at a point between pixels (bilinear); outside the picture, nothing (transparent). */
function sample(rgba, width, height, x, y) {
  const x0 = Math.floor(x)
  const y0 = Math.floor(y)
  const fx = x - x0
  const fy = y - y0
  const out = [0, 0, 0, 0]
  for (const [dx, dy, w] of [[0, 0, (1 - fx) * (1 - fy)], [1, 0, fx * (1 - fy)], [0, 1, (1 - fx) * fy], [1, 1, fx * fy]]) {
    const px = x0 + dx
    const py = y0 + dy
    if (!w || px < 0 || py < 0 || px >= width || py >= height) continue
    const i = (py * width + px) * 4
    out[0] += rgba[i] * w * rgba[i + 3] / 255
    out[1] += rgba[i + 1] * w * rgba[i + 3] / 255
    out[2] += rgba[i + 2] * w * rgba[i + 3] / 255
    out[3] += rgba[i + 3] * w
  }
  // Un-premultiplied, so the edge of the picture fades rather than darkens.
  if (out[3] > 0) for (let c = 0; c < 3; c++) out[c] = out[c] * 255 / out[3]
  return out
}

/** A picture scaled to w × h (bilinear, or the average of a box when shrinking a lot). RGBA → RGBA. */
export function resize(rgba, width, height, w, h) {
  const out = new Uint8ClampedArray(w * h * 4)
  const sx = width / w
  const sy = height / h
  // Shrinking: average over the source box (no aliasing); growing: bilinear.
  const box = sx > 1.5 || sy > 1.5
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4
      if (box) {
        const x0 = Math.floor(x * sx)
        const x1 = Math.max(x0 + 1, Math.floor((x + 1) * sx))
        const y0 = Math.floor(y * sy)
        const y1 = Math.max(y0 + 1, Math.floor((y + 1) * sy))
        let r = 0
        let g = 0
        let b = 0
        let a = 0
        let n = 0
        for (let yy = y0; yy < y1 && yy < height; yy++) {
          for (let xx = x0; xx < x1 && xx < width; xx++) {
            const i = (yy * width + xx) * 4
            r += rgba[i]
            g += rgba[i + 1]
            b += rgba[i + 2]
            a += rgba[i + 3]
            n++
          }
        }
        out[o] = r / n
        out[o + 1] = g / n
        out[o + 2] = b / n
        out[o + 3] = a / n
        continue
      }
      const fx = Math.min(width - 1, Math.max(0, (x + 0.5) * sx - 0.5))
      const fy = Math.min(height - 1, Math.max(0, (y + 0.5) * sy - 0.5))
      const x0 = Math.floor(fx)
      const y0 = Math.floor(fy)
      const x1 = Math.min(width - 1, x0 + 1)
      const y1 = Math.min(height - 1, y0 + 1)
      const ax = fx - x0
      const ay = fy - y0
      for (let c = 0; c < 4; c++) {
        const top = rgba[(y0 * width + x0) * 4 + c] * (1 - ax) + rgba[(y0 * width + x1) * 4 + c] * ax
        const low = rgba[(y1 * width + x0) * 4 + c] * (1 - ax) + rgba[(y1 * width + x1) * 4 + c] * ax
        out[o + c] = top * (1 - ay) + low * ay
      }
    }
  }
  return out
}

// ─── Depth ───────────────────────────────────────────────────────────

/**
 * Depth without a model: the figure swells from its outline (round in the middle, thin at the edges), white = near;
 * the head a little nearer. Outside the figure the nearest inside value (the renderer blurs it). → Uint8Array, a byte a
 * pixel. (The script's depth_outline + finish_depth.)
 */
export function depthFromOutline(alpha, width, height, head = headOf(alpha, width, height)) {
  const solid = solidOf(alpha)
  let dist = distanceInside(solid, width, height)
  dist = blur(dist, width, height, width * 0.02)
  let max = 1e-3
  for (let i = 0; i < dist.length; i++) if (solid[i] && dist[i] > max) max = dist[i]
  const depth = new Float32Array(dist.length)
  for (let i = 0; i < depth.length; i++) depth[i] = Math.sqrt(Math.max(0, dist[i]) / max)
  // The head nearer by a little: faces lean toward the viewer more than a round body would.
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const d = Math.hypot(x - head.x, y - head.y) / (head.r * 1.6)
      if (d < 1) depth[y * width + x] += 0.12 * (1 - d * d)
    }
  }
  const lo = percentile(depth, solid, 0.02)
  const hi = percentile(depth, solid, 0.98)
  for (let i = 0; i < depth.length; i++) depth[i] = Math.min(1, Math.max(0, (depth[i] - lo) / Math.max(hi - lo, 1e-4)))
  const spread_ = spread(depth, solid, width, height)
  return toBytes(blur(spread_, width, height, Math.max(1.5, width / 400)))
}

// ─── What sways ──────────────────────────────────────────────────────

/**
 * What sways, without a segmenter: what reaches out from the body's trunk (long hair, wide sleeves, sashes), more the
 * further out; above the shoulders a little only (hair hangs from the head); the face never. The trunk is the figure
 * with its thin parts opened away, its biggest piece. → Uint8Array, a byte a pixel (the mask's red). (mask_outline.)
 */
export function swayFromOutline(alpha, width, height, head = headOf(alpha, width, height)) {
  const solid = solidOf(alpha)
  const rows = bodyRows(alpha, width, height)
  const radius = Math.max(5, Math.round(width * 0.07))
  // Opening by a disc of `radius`: the parts at least that thick (the core), grown back by as much.
  const inside = distanceInside(solid, width, height)
  const core = new Uint8Array(solid.length)
  for (let i = 0; i < core.length; i++) core[i] = inside[i] >= radius ? 1 : 0
  const notCore = new Uint8Array(core.length)
  for (let i = 0; i < core.length; i++) notCore[i] = core[i] ? 0 : 1
  const toCore = distanceInside(notCore, width, height)
  let trunk = new Uint8Array(solid.length)
  for (let i = 0; i < trunk.length; i++) trunk[i] = solid[i] && toCore[i] <= radius ? 1 : 0
  trunk = largestPart(trunk, width, height)
  const notTrunk = new Uint8Array(trunk.length)
  for (let i = 0; i < trunk.length; i++) notTrunk[i] = trunk[i] ? 0 : 1
  const out = distanceInside(notTrunk, width, height)
  const shoulder = rows.shoulder * height
  const sway = new Float32Array(solid.length)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x
      if (!solid[i]) continue
      let v = Math.pow(Math.min(1, out[i] / (width * 0.14)), 0.8)
      if (y < shoulder) v *= 0.35
      // The face, and a little round it, never moves.
      const d = Math.hypot((x - head.x) / 1.1, y - head.y) / (head.r * 1.25)
      if (d < 1) v *= Math.min(1, Math.max(0, (d - 0.7) / 0.3))
      sway[i] = v
    }
  }
  return toBytes(blur(spread(sway, solid, width, height), width, height, width * 0.02))
}

// ─── Lining an edit up ───────────────────────────────────────────────

/** Grey levels (0–1), mean taken away, of RGBA bytes, `size` × `size` (the picture is a square). */
function greyOf(rgba, side, size) {
  const small = size === side ? rgba : resize(rgba, side, side, size, size)
  const out = new Float32Array(size * size)
  let sum = 0
  for (let i = 0; i < out.length; i++) {
    out[i] = (small[i * 4] * 0.299 + small[i * 4 + 1] * 0.587 + small[i * 4 + 2] * 0.114) / 255
    sum += out[i]
  }
  const mean = sum / out.length
  for (let i = 0; i < out.length; i++) out[i] -= mean
  return out
}

/** How far `moving`, scaled by s about the middle and moved by (dx, dy) (pixels of this size), is from `fixed`. */
function mismatch(fixed, moving, size, s, dx, dy, step = 1) {
  const c = (size - 1) / 2
  let sum = 0
  let n = 0
  for (let y = 0; y < size; y += step) {
    const sy = (y - c - dy) / s + c
    const y0 = Math.floor(sy)
    if (y0 < 0 || y0 >= size - 1) continue
    const fy = sy - y0
    for (let x = 0; x < size; x += step) {
      const sx = (x - c - dx) / s + c
      const x0 = Math.floor(sx)
      if (x0 < 0 || x0 >= size - 1) continue
      const fx = sx - x0
      const i = y0 * size + x0
      const v = (moving[i] * (1 - fx) + moving[i + 1] * fx) * (1 - fy) + (moving[i + size] * (1 - fx) + moving[i + size + 1] * fx) * fy
      sum += Math.abs(v - fixed[y * size + x])
      n++
    }
  }
  return n > size * size * 0.5 / (step * step) ? sum / n : Infinity
}

/**
 * The edited head lined up with the original: models keep the framing but often scale it a little and shift it.
 * Searched coarse to fine (a 64-pixel copy over 0.95–1.05 and ±4%, then 128 and 256, then the full size), the least
 * difference wins. Replaces the script's OpenCV ECC.
 * @param base, edited - RGBA bytes, both `side` × `side`
 * → { scale, dx, dy (pixels of `side`), image: the edited picture moved onto the original, error }
 */
export function alignEdit(base, edited, side) {
  let best = { s: 1, dx: 0, dy: 0 }
  const levels = [64, 128, 256].filter(size => size < side).concat([side])
  let previous = 0
  for (const size of levels) {
    const a = greyOf(base, side, size)
    const b = greyOf(edited, side, size)
    const k = previous ? size / previous : 1
    const centre = { s: best.s, dx: best.dx * k, dy: best.dy * k }
    const first = !previous
    const reach = first ? Math.ceil(size * 0.04) : 2
    const scales = first ? [0.95, 0.96, 0.97, 0.98, 0.99, 1, 1.01, 1.02, 1.03, 1.04, 1.05] : [-1, -0.5, 0, 0.5, 1].map(step => centre.s + step * (size >= side ? 0.0025 : 0.005))
    const shift = size >= side ? 1 : first ? 1 : 0.5
    // The full size is big: every other pixel is enough to compare.
    const stride = size > 300 ? 2 : 1
    let found = { ...centre, err: Infinity }
    for (const s of scales) {
      for (let dy = -reach; dy <= reach; dy += shift) {
        for (let dx = -reach; dx <= reach; dx += shift) {
          const err = mismatch(a, b, size, s, centre.dx * (first ? 0 : 1) + dx, centre.dy * (first ? 0 : 1) + dy, stride)
          if (err < found.err) found = { s, dx: centre.dx * (first ? 0 : 1) + dx, dy: centre.dy * (first ? 0 : 1) + dy, err }
        }
      }
    }
    best = found
    previous = size
  }
  return { scale: best.s, dx: best.dx, dy: best.dy, error: best.err, image: warp(edited, side, best.s, best.dx, best.dy) }
}

/** RGBA `side` × `side` scaled by s about the middle and moved by (dx, dy); edges held. */
function warp(rgba, side, s, dx, dy) {
  const out = new Uint8ClampedArray(rgba.length)
  const c = (side - 1) / 2
  for (let y = 0; y < side; y++) {
    const sy = Math.min(side - 1, Math.max(0, (y - c - dy) / s + c))
    const y0 = Math.min(side - 2, Math.floor(sy))
    const fy = sy - y0
    for (let x = 0; x < side; x++) {
      const sx = Math.min(side - 1, Math.max(0, (x - c - dx) / s + c))
      const x0 = Math.min(side - 2, Math.floor(sx))
      const fx = sx - x0
      const o = (y * side + x) * 4
      const i = (y0 * side + x0) * 4
      for (let ch = 0; ch < 4; ch++) {
        const top = rgba[i + ch] * (1 - fx) + rgba[i + 4 + ch] * fx
        const low = rgba[i + side * 4 + ch] * (1 - fx) + rgba[i + side * 4 + 4 + ch] * fx
        out[o + ch] = top * (1 - fy) + low * fy
      }
    }
  }
  return out
}

// ─── The eyes ────────────────────────────────────────────────────────

/** Groups of set pixels (8-connected): [{ x0, y0, x1, y1, n, cx, cy }], biggest first. */
function parts(set, width, height) {
  const seen = new Uint8Array(set.length)
  const stack = []
  const found = []
  for (let start = 0; start < set.length; start++) {
    if (!set[start] || seen[start]) continue
    seen[start] = 1
    stack.push(start)
    const part = { x0: width, y0: height, x1: 0, y1: 0, n: 0, cx: 0, cy: 0, pixels: /** @type {number[]} */ ([]) }
    while (stack.length) {
      const i = stack.pop()
      const x = i % width
      const y = (i - x) / width
      part.n++
      part.cx += x
      part.cy += y
      part.pixels.push(i)
      if (x < part.x0) part.x0 = x
      if (x > part.x1) part.x1 = x
      if (y < part.y0) part.y0 = y
      if (y > part.y1) part.y1 = y
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx
          const ny = y + dy
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue
          const j = ny * width + nx
          if (set[j] && !seen[j]) {
            seen[j] = 1
            stack.push(j)
          }
        }
      }
    }
    part.cx /= part.n
    part.cy /= part.n
    found.push(part)
  }
  return found.sort((a, b) => b.n - a.n)
}

/** Set pixels grown (radius > 0) or shrunk (< 0) by `radius`, a disc. */
function grow(set, width, height, radius) {
  if (radius > 0) {
    const away = new Uint8Array(set.length)
    for (let i = 0; i < set.length; i++) away[i] = set[i] ? 0 : 1
    const d = distanceInside(away, width, height)
    const out = new Uint8Array(set.length)
    for (let i = 0; i < set.length; i++) out[i] = set[i] || d[i] <= radius ? 1 : 0
    return out
  }
  const d = distanceInside(set, width, height, true)
  const out = new Uint8Array(set.length)
  for (let i = 0; i < set.length; i++) out[i] = d[i] > -radius ? 1 : 0
  return out
}

/**
 * The original head with only the eyes of the lined-up edit: where they differ in the face, two blobs side by side and
 * eye-sized, pasted with a soft edge. Anything else (nothing changed, one eye a few pixels, a redrawn picture, blobs
 * too big or in the wrong place) is refused, so a bad edit never becomes a blink.
 * @param base - the head crop (RGBA, `side` × `side`, on white)
 * @param aligned - the edit lined up (alignEdit's image)
 * @param alpha - the figure's alpha over the crop (a byte a pixel), so only changes on the figure count
 * → { ok: true, image: RGBA (the crop with the eyes pasted), soft: Float32Array (where pasted, 0–1), eyes: [boxes] }
 *   or { ok: false, why: 'unchanged' | 'too-much' | 'one-eye' | 'not-eyes' | 'too-big' | 'too-small' }
 * @returns {{ ok: true, image: Uint8ClampedArray, soft: Float32Array, eyes: { x0: number, y0: number, x1: number, y1: number }[] } | { ok: false, why: string }}
 */
export function pasteEyes(base, aligned, alpha, side) {
  const n = side * side
  const diff = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    const o = i * 4
    diff[i] = Math.abs(base[o] - aligned[o]) + Math.abs(base[o + 1] - aligned[o + 1]) + Math.abs(base[o + 2] - aligned[o + 2])
  }
  const soft = blur(diff, side, side, Math.max(0.8, side / 200))
  // Eyes are in the face: the head sits in the upper middle of the head-and-shoulders crop (headBox).
  const zone = { x0: side * 0.15, x1: side * 0.85, y0: side * 0.12, y1: side * 0.7 }
  const score = new Float32Array(n)
  let inZone = 0
  let changed = 0
  for (let y = Math.floor(zone.y0); y < zone.y1; y++) {
    for (let x = Math.floor(zone.x0); x < zone.x1; x++) {
      const i = y * side + x
      if (alpha && alpha[i] <= 160) continue
      inZone++
      score[i] = soft[i]
      if (soft[i] > 60) changed++
    }
  }
  if (!changed) return { ok: false, why: 'unchanged' }
  // Most of the face changed: the model drew another picture (or lining up failed).
  if (changed > inZone * 0.2) return { ok: false, why: 'too-much' }
  const threshold = Math.max(60, percentile(score, score.map(v => (v > 0 ? 1 : 0)), 0.97))
  let blobs = new Uint8Array(n)
  for (let i = 0; i < n; i++) blobs[i] = score[i] > threshold ? 1 : 0
  // Closing: the pieces of one eye (lashes, lid, iris) joined.
  const close = Math.max(2, Math.round(side * 0.006))
  blobs = grow(grow(blobs, side, side, close), side, side, -close)
  const found = parts(blobs, side, side).slice(0, 6)
  if (!found.length) return { ok: false, why: 'unchanged' }
  const size = part => ({ w: part.x1 - part.x0 + 1, h: part.y1 - part.y0 + 1 })
  const eyeSized = part => {
    const { w, h } = size(part)
    return w >= side * 0.02 && h >= side * 0.008 && w <= side * 0.2 && h <= side * 0.12
  }
  // The pair: about as high, beside each other (not on top of each other, not a head apart), each eye-sized, not one
  // a speck of the other.
  let pair = null
  for (let i = 0; i < found.length && !pair; i++) {
    for (let j = i + 1; j < found.length && !pair; j++) {
      const [a, b] = [found[i], found[j]]
      const apart = Math.abs(a.cx - b.cx)
      if (Math.abs(a.cy - b.cy) < side * 0.07 && apart > side * 0.05 && apart < side * 0.4 && b.n > a.n * 0.15 && eyeSized(a) && eyeSized(b)) pair = [a, b]
    }
  }
  if (!pair) {
    const biggest = found[0]
    const { w, h } = size(biggest)
    if (w > side * 0.2 || h > side * 0.12) return { ok: false, why: 'too-big' }
    if (!eyeSized(biggest)) return { ok: false, why: 'too-small' }
    return { ok: false, why: found.length === 1 ? 'one-eye' : 'not-eyes' }
  }
  // Pasted: each eye's pixels, grown by about half its height, feathered.
  const keep = new Uint8Array(n)
  for (const part of pair) for (const i of part.pixels) keep[i] = 1
  const tall = Math.max(...pair.map(part => size(part).h))
  const reach = Math.max(3, Math.round(tall * 0.45))
  const grown = grow(keep, side, side, reach)
  const feathered = blur(grown, side, side, Math.max(1.5, reach / 2))
  const image = new Uint8ClampedArray(base.length)
  for (let i = 0; i < n; i++) {
    const k = Math.min(1, feathered[i] * 1.4)
    feathered[i] = k
    const o = i * 4
    for (let c = 0; c < 3; c++) image[o + c] = base[o + c] * (1 - k) + aligned[o + c] * k
    image[o + 3] = base[o + 3]
  }
  return { ok: true, image, soft: feathered, eyes: pair.map(part => ({ x0: part.x0, y0: part.y0, x1: part.x1, y1: part.y1 })) }
}

/**
 * The whole picture with a crop's pasted eyes put in: `rgba` (the 立绘 file's pixels, width × height) where `soft`
 * says, from `patch` (the crop `box`, `side` × `side`, scaled to box.side). → new RGBA bytes, alpha the original's.
 */
export function putBack(rgba, width, height, box, patch, soft, side) {
  const out = Uint8ClampedArray.from(rgba)
  const scale = side / box.side
  const x0 = Math.max(0, box.x)
  const y0 = Math.max(0, box.y)
  const x1 = Math.min(width, box.x + box.side)
  const y1 = Math.min(height, box.y + box.side)
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const px = Math.min(side - 1, Math.max(0, Math.round((x - box.x + 0.5) * scale - 0.5)))
      const py = Math.min(side - 1, Math.max(0, Math.round((y - box.y + 0.5) * scale - 0.5)))
      const k = soft[py * side + px]
      if (k <= 0.003) continue
      const o = (y * width + x) * 4
      const p = (py * side + px) * 4
      for (let c = 0; c < 3; c++) out[o + c] = rgba[o + c] * (1 - k) + patch[p + c] * k
    }
  }
  return out
}

/**
 * All of one blink frame from an edited head: the edit scaled to the crop, lined up, its eyes pasted into the 立绘.
 * @param rgba - the 立绘 (its file's pixels, the cut-out's alpha), width × height
 * @param box - the crop sent (headBox, or as the player moved it)
 * @param edited - the model's answer, RGBA, ew × eh (any size; squeezed to the crop's square)
 * → { ok: true, image: RGBA width × height, eyes, shift: { scale, dx, dy } } or { ok: false, why }
 */
export function eyesFrom(rgba, width, height, box, edited, ew, eh) {
  // Worked at most 768 px a side: plenty for eyes, and quick.
  const side = Math.min(768, box.side)
  const base = cropOnWhite(rgba, width, height, box, side)
  const scaled = resize(edited, ew, eh, side, side)
  const alpha = new Uint8Array(side * side)
  const cropped = cropAlpha(rgba, width, height, box, side)
  for (let i = 0; i < alpha.length; i++) alpha[i] = cropped[i]
  const lined = alignEdit(base, scaled, side)
  const pasted = pasteEyes(base, lined.image, alpha, side)
  if (!pasted.ok) return pasted
  const image = putBack(rgba, width, height, box, pasted.image, pasted.soft, side)
  const k = box.side / side
  return { ok: true, image, eyes: pasted.eyes.map(eye => ({ x0: box.x + eye.x0 * k, y0: box.y + eye.y0 * k, x1: box.x + eye.x1 * k, y1: box.y + eye.y1 * k })), shift: { scale: lined.scale, dx: lined.dx * k, dy: lined.dy * k } }
}

function cropAlpha(rgba, width, height, box, side) {
  const out = new Uint8Array(side * side)
  const scale = box.side / side
  for (let y = 0; y < side; y++) {
    for (let x = 0; x < side; x++) {
      const sx = Math.floor(box.x + (x + 0.5) * scale)
      const sy = Math.floor(box.y + (y + 0.5) * scale)
      out[y * side + x] = sx < 0 || sy < 0 || sx >= width || sy >= height ? 0 : rgba[(sy * width + sx) * 4 + 3]
    }
  }
  return out
}

/** Why an edit gave no blink, for the player. Keys of pasteEyes' `why`. */
export const EYE_TROUBLE = ['unchanged', 'too-much', 'one-eye', 'not-eyes', 'too-big', 'too-small']

// ─── What the worker does (web/live-make-worker.js; the page itself when it has no worker) ─────

const OPS = {
  /** { rgba, width, height } → { depth, sway }: a byte a pixel each, the same size. The head found by its face. */
  outline: ({ rgba, width, height }) => {
    const alpha = alphaOf(rgba, width, height)
    const { head } = headBox(rgba, width, height)
    return { depth: depthFromOutline(alpha, width, height, head), sway: swayFromOutline(alpha, width, height, head) }
  },
  /** { rgba, width, height } → the head and shoulders to send (headBox), read from a copy at most 640 high. */
  headBox: ({ rgba, width, height }) => {
    const k = Math.min(1, 640 / height)
    if (k >= 1) return headBox(rgba, width, height)
    const w = Math.max(1, Math.round(width * k))
    const h = Math.max(1, Math.round(height * k))
    const box = headBox(resize(rgba, width, height, w, h), w, h)
    return { x: Math.round(box.x / k), y: Math.round(box.y / k), side: Math.round(box.side / k), head: { ...box.head, x: box.head.x / k, y: box.head.y / k, r: box.head.r / k } }
  },
  /** { rgba, width, height, box, side } → the crop sent for the edit: side × side RGBA on white. */
  crop: ({ rgba, width, height, box, side }) => ({ image: cropOnWhite(rgba, width, height, box, side) }),
  /** { rgba, width, height, box, edited, ew, eh } → eyesFrom's answer. */
  eyes: ({ rgba, width, height, box, edited, ew, eh }) => eyesFrom(rgba, width, height, box, edited, ew, eh),
}

/** One of OPS by name: what web/live-make-worker.js is asked. */
export function liveOp(op, args) {
  if (!Object.prototype.hasOwnProperty.call(OPS, op)) throw new Error(`no such op: ${op}`)
  return OPS[op](args)
}

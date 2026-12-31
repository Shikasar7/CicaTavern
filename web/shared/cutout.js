// 立绘 for the visual novel mode (web/vn.js): a character drawn on a plain
// background, the background made see-through. The background is what the
// edges mostly are; it is cleared from the edges inwards as far as it reaches,
// so a white collar inside the outline stays, and a white stocking running off
// the bottom edge stays too (edgeRegions). Pixel data as canvas gives it
// ({ data: RGBA bytes, width, height }); shared with the tests.

/** The largest difference in any channel between pixel `i` and a colour. */
// What counts as the background showing through: within this of its colour, and at least this many pixels.
// What counts as a padded band: as dark as this, this many pixels wide, the same at both ends.
const BAR_BLACK = 6
const MIN_BAR = 3
const GAP_TOLERANCE = 6
const MIN_GAP = 24
// A patch of the background's colour cut off from the main one is background when it ends at an outline:
// a pixel this far from the background's colour within OUTLINE_REACH pixels on, for at least OUTLINED of its rim.
// Real pictures (2026-11-30, BiRefNet's masks as the truth): background between legs and below arms 0.64–1.0,
// white stockings and hair running off the frame 0.20–0.52.
const OUTLINE = 90
const OUTLINE_REACH = 8
const OUTLINED = 0.6
// A picture painted without line art (thick paint, 3D): bare legs end the white between them in skin, not a line. A
// warm colour this far from the background's counts as an end too; a stocking's or white hair's own shading is grey.
const SKIN_CONTRAST = 45
const SKIN_WARMTH = 20
// A patch along this share of as much of the top and upper sides as the main one has is background too
// (between a headdress's horns, ended by its pale silver).
const UPPER_SHARE = 0.1
// A patch of white the figure closes all round (between an arm on the hip and the waist, between strands of hair) is
// the background when it is the background's own paint: at least HOLE_FLAT of it within FLAT_NEAR of its colour, and
// its middle value no further from it than the background around the figure is, give or take HOLE_LIFT. White
// clothing is painted a white of its own, a little off the background's even where it looks as flat. Real pictures
// (2026-12-05, 48 立绘 from six drawing setups, BiRefNet's masks as the truth): the white left in figures went from
// 2–9 % of the background to 0.8–1.9 % (Krea 2's, 9 % to 4.8 %), the figure cut into by 0.05–0.35 % more, at the
// frayed rims of white robes.
const HOLE_FLAT = 0.5
const FLAT_NEAR = 6
const HOLE_LIFT = 1
const MIN_HOLE = 60
// One solid figure (isFigure): how deep its core lies, as a share of the height, and how much of all that is painted the
// largest piece of it must be.
const CORE_REACH = 0.01
const FIGURE_SHARE = 1 / 3
const STEPS = [[1, 0], [-1, 0], [0, 1], [0, -1]]

const distance = (data, i, [r, g, b]) => Math.max(Math.abs(data[i] - r), Math.abs(data[i + 1] - g), Math.abs(data[i + 2] - b))

/**
 * The colour most of the edge is (to within 16 per channel), and how much of
 * the edge it is. Only the top and the upper sides: a half-body picture is cut
 * off at the bottom, and wide sleeves can fill the lower sides.
 */
function edgeColour(data, width, height, cleared) {
  const counts = new Map()
  let total = 0
  const look = (x, y) => {
    const p = y * width + x
    if (cleared[p]) return
    const i = p * 4
    if (data[i + 3] < 16) return
    total++
    const key = ((data[i] >> 4) << 8) | ((data[i + 1] >> 4) << 4) | (data[i + 2] >> 4)
    const entry = counts.get(key) ?? { n: 0, r: 0, g: 0, b: 0 }
    entry.n++
    entry.r += data[i]
    entry.g += data[i + 1]
    entry.b += data[i + 2]
    counts.set(key, entry)
  }
  // Just inside any bars: the first pixel down each column, in from each side of the upper rows.
  for (let x = 0; x < width; x++) {
    let y = 0
    while (y < height - 1 && cleared[y * width + x]) y++
    look(x, y)
  }
  for (let y = 0; y < height * 0.55; y++) {
    let left = 0
    while (left < width - 1 && cleared[y * width + left]) left++
    let right = width - 1
    while (right > 0 && cleared[y * width + right]) right--
    if (left > right) continue
    look(left, y)
    look(right, y)
  }
  let best = null
  for (const entry of counts.values()) if (!best || entry.n > best.n) best = entry
  if (!best || !total) return null
  // 立绘 and 人设图 are drawn on white: white along a good part of the edge is the background,
  // even when a figure running off one side has as much of its own colour there (a shirt).
  const white = [...counts.values()].filter(entry => Math.min(entry.r, entry.g, entry.b) / entry.n >= 224).sort((a, b) => b.n - a.n)[0]
  if (white && white !== best && white.n / total >= 0.3) best = white
  return { colour: [best.r / best.n, best.g / best.n, best.b / best.n], share: best.n / total }
}

/**
 * Letterbox bars: flat rows at both top and bottom (or columns at both sides)
 * of the same colour, marked as background. One flat edge alone is not a bar
 * (a robe of one flat colour can fill the bottom row).
 */
function clearBars(data, width, height, cleared) {
  const limit = Math.floor(Math.min(width, height) / 4)
  // How many lines in from an edge are each one flat colour (a bar may fade a little line by line), and the outermost colour.
  const run = (count, at) => {
    let n = 0
    let colour = null
    let previous = null
    for (; n < limit; n++) {
      const first = at(n, 0)
      const own = [data[first], data[first + 1], data[first + 2]]
      let flat = true
      for (let k = 1; k < count && flat; k++) flat = distance(data, at(n, k), own) <= 6
      if (!flat) break
      // A flat line of another colour ends the bar, and goes with it (the blend between bar and picture).
      if (previous && distance(data, first, previous) > 12) {
        n++
        break
      }
      colour = colour ?? (own)
      previous = own
    }
    return { n, colour }
  }
  const pair = (a, b, clearA, clearB) => {
    if (!a.n || !b.n || Math.max(...a.colour.map((c, i) => Math.abs(c - b.colour[i]))) > 12) return
    for (let n = 0; n < a.n; n++) clearA(n)
    for (let n = 0; n < b.n; n++) clearB(n)
  }
  pair(
    run(width, (n, k) => (n * width + k) * 4),
    run(width, (n, k) => ((height - 1 - n) * width + k) * 4),
    n => cleared.fill(1, n * width, (n + 1) * width),
    n => cleared.fill(1, (height - 1 - n) * width, (height - n) * width),
  )
  pair(
    run(height, (n, k) => (k * width + n) * 4),
    run(height, (n, k) => (k * width + width - 1 - n) * 4),
    n => { for (let y = 0; y < height; y++) cleared[y * width + n] = 1 },
    n => { for (let y = 0; y < height; y++) cleared[y * width + width - 1 - n] = 1 },
  )
}

/**
 * Clears the background of `image` in place.
 * @param options.tolerance - how far (per channel) a pixel may be from the background colour and still be background.
 * @param options.gaps - clear every flat patch of near the background's colour the fill could not reach (a foe,
 *   drawn with no white of its own). Without it, only those of the background's own paint go (clearHoles): a white
 *   blouse in a white of its own stays.
 * @returns {{ ok: boolean, box: { x, y, width, height }, removed: number, why: string }} ok when there was a
 *   plain background to clear and a figure left; box is what is not see-through; why, when not ok:
 *   'busy' (the background is not one plain colour), 'fill' (the figure fills the picture, hardly
 *   any background to clear), 'faint' (nearly all of it went: the figure is the background's colour),
 *   'edge' (much is left down both upper sides: a second background colour, or a figure cut off by the frame).
 */
/** The background showing through the figure: patches of just its colour, not so small that they are a highlight. */
function clearGaps(data, width, height, cleared, bg) {
  const size = width * height
  const seen = new Uint8Array(size)
  const stack = new Int32Array(size)
  const near = p => cleared[p] !== 2 && distance(data, p * 4, bg) <= GAP_TOLERANCE
  for (let start = 0; start < size; start++) {
    if (seen[start] || !near(start)) continue
    const patch = []
    let top = 0
    seen[start] = 1
    stack[top++] = start
    while (top) {
      const p = stack[--top]
      patch.push(p)
      const x = p % width
      for (const next of [x > 0 ? p - 1 : -1, x < width - 1 ? p + 1 : -1, p - width, p + width]) {
        if (next < 0 || next >= size || seen[next] || !near(next)) continue
        seen[next] = 1
        stack[top++] = next
      }
    }
    if (patch.length >= MIN_GAP) for (const p of patch) cleared[p] = 2
  }
}

/**
 * Patches of the background's own white closed in by the figure (HOLE_FLAT), cleared, and those edgeRegions left at
 * the sides (a white block beside a robe, its rim too faint to call an outline). Not those running off the bottom edge:
 * white stockings and robes go there, sometimes as flat. Too small ones (MIN_HOLE) are a highlight or a catchlight.
 */
function clearHoles(data, width, height, cleared, bg, tolerance) {
  const size = width * height
  // How far the background around the figure is from its colour, as a rule (noise, a faint gradient).
  const around = []
  for (let p = 0; p < size; p += 5) {
    if (cleared[p] !== 2) continue
    const d = distance(data, p * 4, bg)
    if (d <= tolerance) around.push(d)
  }
  if (!around.length) return
  around.sort((a, b) => a - b)
  const usual = around[around.length >> 1]
  const seen = new Uint8Array(size)
  const stack = new Int32Array(size)
  const near = p => cleared[p] !== 2 && distance(data, p * 4, bg) <= tolerance
  for (let start = 0; start < size; start++) {
    if (seen[start] || !near(start)) continue
    const patch = []
    let bottom = false
    let top = 0
    seen[start] = 1
    stack[top++] = start
    while (top) {
      const p = stack[--top]
      patch.push(p)
      const x = p % width
      const y = (p - x) / width
      if (y === height - 1) bottom = true
      for (const next of [x > 0 ? p - 1 : -1, x < width - 1 ? p + 1 : -1, p - width, p + width]) {
        if (next < 0 || next >= size || seen[next] || !near(next)) continue
        seen[next] = 1
        stack[top++] = next
      }
    }
    if (bottom || patch.length < MIN_HOLE) continue
    const far = patch.map(p => distance(data, p * 4, bg)).sort((a, b) => a - b)
    let flat = 0
    while (flat < far.length && far[flat] <= FLAT_NEAR) flat++
    if (flat / far.length < HOLE_FLAT || far[far.length >> 1] > usual + HOLE_LIFT) continue
    for (const p of patch) cleared[p] = 2
  }
}

/**
 * The black bands a picture was padded out with: { top, bottom, left, right } in pixels, or null for a picture with none.
 * Pure black from edge to edge at both ends alike: a dark picture has neither.
 */
export function blackBars({ width, height, data }) {
  const dark = (x, y) => {
    const at = (y * width + x) * 4
    return data[at] <= BAR_BLACK && data[at + 1] <= BAR_BLACK && data[at + 2] <= BAR_BLACK && data[at + 3] > 250
  }
  const rowDark = y => {
    for (let x = 0; x < width; x++) if (!dark(x, y)) return false
    return true
  }
  const columnDark = x => {
    for (let y = 0; y < height; y++) if (!dark(x, y)) return false
    return true
  }
  const inward = (count, isDark) => {
    let bar = 0
    while (bar < count && isDark(bar)) bar++
    return bar
  }
  const alike = (a, b, whole) => a >= MIN_BAR && Math.abs(a - b) <= 1 && a + b < whole
  const top = inward(height, rowDark)
  const bottom = inward(height, i => rowDark(height - 1 - i))
  if (alike(top, bottom, height)) return { top, bottom, left: 0, right: 0 }
  const left = inward(width, columnDark)
  const right = inward(width, i => columnDark(width - 1 - i))
  return alike(left, right, width) ? { top: 0, bottom: 0, left, right } : null
}

/**
 * The background-coloured patches reaching the frame, each grown apart, and which of them are background.
 * The one along the top and upper sides is (where edgeColour found the colour), and the bars. Another
 * patch, cut off from it by the figure (between the legs, below an arm), is background when what
 * stops it is the figure's outline: a dark line within a few pixels of where it ends. White clothing
 * or hair running off the frame (stockings off the bottom edge) is the background's colour too, but
 * it ends in its own shading, fading to grey with no line.
 * @returns {{ order: Int32Array, from: number, to: number, clear: boolean, upper: number, hard: number, rim: number }[]}
 */
export function edgeRegions(data, width, height, cleared, bg, tolerance) {
  const size = width * height
  const upperRows = height * 0.55
  const label = new Int32Array(size).fill(-1)
  const order = new Int32Array(size)
  let tail = 0
  const regions = []
  const passes = p => cleared[p] === 1 || distance(data, p * 4, bg) <= tolerance
  const hardAt = (x, y) => x >= 0 && y >= 0 && x < width && y < height && distance(data, (y * width + x) * 4, bg) > OUTLINE
  const skinAt = (x, y) => {
    if (x < 0 || y < 0 || x >= width || y >= height) return false
    const i = (y * width + x) * 4
    // Red over green over blue: skin, not a pink pillow or a red ribbon.
    return distance(data, i, bg) > SKIN_CONTRAST && data[i] - data[i + 2] > SKIN_WARMTH && data[i] >= data[i + 1] && data[i + 1] > data[i + 2] + 8
  }
  const grow = (seeds, bar) => {
    const region = { order, from: tail, to: tail, clear: false, upper: 0, hard: 0, rim: 0, bar }
    const id = regions.length
    for (const p of seeds) {
      if (label[p] !== -1 || !passes(p)) continue
      label[p] = id
      order[tail++] = p
    }
    if (tail === region.from) return
    regions.push(region)
    for (let head = region.from; head < tail; head++) {
      const p = order[head]
      const x = p % width
      const y = (p - x) / width
      if (y === 0 || ((x === 0 || x === width - 1) && y < upperRows)) region.upper++
      for (const [dx, dy] of STEPS) {
        const nx = x + dx
        const ny = y + dy
        if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue
        const q = ny * width + nx
        if (label[q] !== -1) continue
        if (passes(q)) {
          label[q] = id
          order[tail++] = q
          continue
        }
        // Where the patch ends: an outline is dark within a few pixels on (past the blend into it).
        region.rim++
        for (let k = 0; k < OUTLINE_REACH; k++) {
          if (!hardAt(nx + dx * k, ny + dy * k) && !skinAt(nx + dx * k, ny + dy * k)) continue
          region.hard++
          break
        }
      }
    }
    region.to = tail
  }
  const bars = []
  for (let p = 0; p < size; p++) if (cleared[p] === 1) bars.push(p)
  grow(bars, true)
  for (let x = 0; x < width; x++) grow([x], false)
  for (let y = 0; y < height; y++) {
    grow([y * width], false)
    grow([y * width + width - 1], false)
  }
  for (let x = 0; x < width; x++) grow([(height - 1) * width + x], false)
  // The main one (the bars count, a white side column marked as one grows into it).
  let main = null
  for (const region of regions) if (!main || region.upper > main.upper) main = region
  const upperLimit = Math.max(1, (main?.upper ?? 0) * UPPER_SHARE)
  for (const region of regions) {
    region.clear = region.bar || region === main || region.upper >= upperLimit || !region.rim || region.hard / region.rim >= OUTLINED
  }
  return regions
}

export function cutOut(image, { tolerance = 28, gaps = false } = {}) {
  const { data, width, height } = image
  const size = width * height
  const cleared = new Uint8Array(size)
  // A picture that is already cut out: keep it.
  let seeThrough = 0
  for (let x = 0; x < width; x++) if (data[x * 4 + 3] < 16) seeThrough++
  if (seeThrough > width / 2) return { ok: true, box: boundsOf(data, width, height), removed: 0, why: '' }
  clearBars(data, width, height, cleared)
  const edge = edgeColour(data, width, height, cleared)
  // Not a plain background (a scene behind the character): nothing to clear.
  if (!edge || edge.share < 0.4) return { ok: false, box: { x: 0, y: 0, width, height }, removed: 0, why: 'busy' }
  const bg = edge.colour
  for (const region of edgeRegions(data, width, height, cleared, bg, tolerance)) {
    if (!region.clear) continue
    for (let k = region.from; k < region.to; k++) cleared[region.order[k]] = 2
  }
  if (gaps) clearGaps(data, width, height, cleared, bg)
  else clearHoles(data, width, height, cleared, bg, tolerance)
  let removed = 0
  for (let p = 0; p < size; p++) {
    if (cleared[p] !== 2) continue
    data[p * 4 + 3] = 0
    removed++
  }
  // The figure's rim: a pixel next to the cleared background, partly background-coloured, is partly see-through.
  for (let p = 0; p < size; p++) {
    if (cleared[p] === 2) continue
    const x = p % width
    const touches = (x > 0 && cleared[p - 1] === 2) || (x < width - 1 && cleared[p + 1] === 2) || (p >= width && cleared[p - width] === 2) || (p < size - width && cleared[p + width] === 2)
    if (!touches) continue
    const i = p * 4
    const alpha = Math.min(1, distance(data, i, bg) / (tolerance * 3))
    if (alpha >= 1) continue
    data[i + 3] = Math.round(255 * Math.max(alpha, 0.25))
  }
  removed += dropStrays(data, width, height)
  const share = removed / size
  // Down the upper half of both sides a cut-out 立绘 is see-through; much left there is a second
  // background colour (a pale panel beside a white one) or a figure cut off by the frame. Real
  // pictures: clean ones kept at most 16 %, ones with a panel left 45–50 %.
  let sides = 0
  let kept = 0
  for (let y = 0; y < height * 0.55; y++) {
    for (const x of [0, width - 1]) {
      sides++
      if (data[(y * width + x) * 4 + 3] > 128) kept++
    }
  }
  const why = share <= 0.08 ? 'fill' : share >= 0.92 ? 'faint' : kept / sides > 0.3 ? 'edge' : ''
  return { ok: !why, box: boundsOf(data, width, height), removed: share, why }
}

/**
 * What is left apart from the figure made see-through: specks and splashes a model
 * painted on the white (Krea 2 does, at CFG 1 where no negative prompt holds), and
 * patches at the frame's sides and bottom. The largest piece is the figure; another
 * stays when it is big beside it (a sword held apart from the body). Returns how many
 * pixels went.
 */
function dropStrays(data, width, height) {
  const size = width * height
  const piece = new Int32Array(size).fill(-1)
  const pieces = []
  const stack = new Int32Array(size)
  for (let start = 0; start < size; start++) {
    if (piece[start] !== -1 || data[start * 4 + 3] < 16) continue
    const id = pieces.length
    const info = { area: 0, rim: false, pixels: [] }
    let top = 0
    stack[top++] = start
    piece[start] = id
    while (top) {
      const p = stack[--top]
      info.area++
      info.pixels.push(p)
      const x = p % width
      const y = (p - x) / width
      if (x === 0 || x === width - 1 || y === height - 1) info.rim = true
      // Eight neighbours: a thin strand of hair still holds to the head.
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx
          const ny = y + dy
          if ((!dx && !dy) || nx < 0 || ny < 0 || nx >= width || ny >= height) continue
          const q = ny * width + nx
          if (piece[q] !== -1 || data[q * 4 + 3] < 16) continue
          piece[q] = id
          stack[top++] = q
        }
      }
    }
    pieces.push(info)
  }
  if (pieces.length < 2) return 0
  const largest = Math.max(...pieces.map(p => p.area))
  let gone = 0
  for (const info of pieces) {
    if (info.area === largest) continue
    // Big beside the figure and clear of the frame: part of it.
    if (info.area >= largest * (info.rim ? 0.5 : 0.06)) continue
    for (const p of info.pixels) data[p * 4 + 3] = 0
    gone += info.area
  }
  return gone
}

/**
 * Whether what a cut-out picture leaves is one solid figure, not lettering, a logo or scattered ornaments: a card's
 * own picture may be a title on nothing (web/vn.js spriteSources), and stood on the stage as if it were a 立绘.
 * Told by its core, what is more than CORE_REACH of the height from anything see-through: a body keeps most of its
 * own in one piece, strokes of lettering lose theirs and come apart. The frame is no edge (a figure runs off it).
 * @param image - the picture cutOut cleared
 */
export function isFigure({ data, width, height }) {
  const size = width * height
  const reach = Math.max(1, Math.round(height * CORE_REACH))
  // Rows then columns: a pixel stays with nothing see-through within reach of it.
  const across = new Uint8Array(size)
  let painted = 0
  for (let y = 0; y < height; y++) {
    let run = reach
    for (let x = 0; x < width + reach; x++) {
      const solid = x >= width || data[(y * width + x) * 4 + 3] > 128
      if (solid && x < width) painted++
      run = solid ? run + 1 : 0
      if (x >= reach && run > 2 * reach) across[y * width + x - reach] = 1
    }
  }
  if (!painted) return false
  const core = new Uint8Array(size)
  for (let x = 0; x < width; x++) {
    let run = reach
    for (let y = 0; y < height + reach; y++) {
      run = y >= height || across[y * width + x] ? run + 1 : 0
      if (y >= reach && run > 2 * reach) core[(y - reach) * width + x] = 1
    }
  }
  const stack = new Int32Array(size)
  for (let start = 0; start < size; start++) {
    if (!core[start]) continue
    let area = 0
    let top = 0
    stack[top++] = start
    core[start] = 0
    while (top) {
      const p = stack[--top]
      area++
      const x = p % width
      for (const q of [x > 0 ? p - 1 : -1, x < width - 1 ? p + 1 : -1, p - width, p + width]) {
        if (q < 0 || q >= size || !core[q]) continue
        core[q] = 0
        stack[top++] = q
      }
    }
    if (area >= painted * FIGURE_SHARE) return true
  }
  return false
}

// How much of a figure is its head (headShare). Real 立绘 (2026-10-29): whole figures 0.11–0.13, thighs up 0.165–0.23;
// big hair takes a whole one to 0.15 (a card's 27 outfits, 2026-12-30: 18 below WHOLE_BELOW, 9 above, one person's own
// on both sides). Their shape does not tell them (3.0–4.1 tall to wide against 2.45–3.2), nor the feet (models stand
// them on the bottom edge).
const WHOLE_BELOW = 0.145
export const HALF_FROM = 0.165
/** How much of a whole figure's height, from the top, is head to mid-thigh. */
export const TO_THIGH = 0.58

/**
 * Whether a cut-out figure stands on the stage from the thighs up only. A 立绘 is asked for so, and models draw a whole
 * figure all the same: it would stand smaller than the others.
 * @param {number} head - its headShare
 * @param {{ whole?: boolean, usual?: number }} [options]
 *   whole: 取景, their 名册 entry's: true the whole figure always; false the thighs up; none: told by the head
 *   usual: the head's share in their usual 立绘 (0: none). Someone's whole figures all stand as that one
 *   does: told each by itself, a new hairdo made them jump between big and small.
 */
export function endsAtThigh(head, { whole, usual = 0 } = {}) {
  if (whole === true || !head || head >= HALF_FROM) return false
  if (whole === false) return true
  return (usual && usual < HALF_FROM ? usual : head) < WHOLE_BELOW
}

/**
 * The width of a cut-out figure's head beside its height: the widest of its top tenth. 0 for no figure.
 * @param image - the picture cutOut cleared
 * @param box - cutOut's box
 */
export function headShare(image, box) {
  const { data, width } = image
  let head = 0
  for (let y = box.y; y < box.y + box.height * 0.1; y++) {
    let left = -1
    let right = -1
    for (let x = box.x; x < box.x + box.width; x++) {
      if (data[(y * width + x) * 4 + 3] <= 128) continue
      if (left < 0) left = x
      right = x
    }
    if (left >= 0) head = Math.max(head, right - left + 1)
  }
  return box.height ? head / box.height : 0
}

/** The smallest box holding every pixel that is not see-through. */
function boundsOf(data, width, height) {
  let minX = width
  let minY = height
  let maxX = -1
  let maxY = -1
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3] < 16) continue
      if (x < minX) minX = x
      if (x > maxX) maxX = x
      if (y < minY) minY = y
      if (y > maxY) maxY = y
    }
  }
  return maxX < 0 ? { x: 0, y: 0, width: 0, height: 0 } : { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 }
}

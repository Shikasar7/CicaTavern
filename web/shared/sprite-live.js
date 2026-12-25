// 立绘微动 (plans/31): what a 立绘 may carry to move a little (a depth map, the same picture with the eyes closed, a
// mask of what sways), which way it is shown (着色器 / a whole-picture breath in CSS / still), and the motion's clocks:
// breathing, blinking, the slow lean. Pure: the page's renderer (web/sprite-live.js), the server and the tests share it.

/** The extra pictures a 立绘 may have, each a file beside it (sprites/<file>). */
export const LIVE_KINDS = ['depth', 'blink', 'half', 'mask', 'mouth']
const FILE = /^[\w-]{1,64}\.(png|jpg|webp)$/
/** An extra picture is used only with the 立绘's own shape: width / height within this much of it. */
export const LIVE_ASPECT_SLACK = 0.02

/** The atlas coordinates refer to the original file, before the stage trims transparent edges. */
export function validMouthBox(box) {
  if (!Array.isArray(box) || box.length !== 4 || !box.every(Number.isFinite)) return false
  const [x, y, right, bottom] = box
  return x >= 0 && y >= 0 && right <= 1 && bottom <= 1 && right > x && bottom > y && right - x <= 0.200001 && bottom - y <= 0.100001
}

/** Three opaque patches, or seven isolated ink layers and one stationary skin repair.
 * The original frame and its rectangle determine the tile aspect, including after scaling. */
export function mouthColumns(w, h, box, frame) {
  if (!validMouthBox(box) || !frame || !(w > 0 && h > 0) || w > 3072 || h > 1024) return 0
  const width = (box[2] - box[0]) * frame.width
  const height = (box[3] - box[1]) * frame.height
  return [3, 8].find(n => w % n === 0 && sameShape(w / n, h, width, height)) ?? 0
}

/** Keep even the clipped part of a rectangle so a tile never stretches to fit. */
export function mouthFrame(box, frame) {
  if (!validMouthBox(box) || !frame) return null
  const { x, y, w, h, width, height } = frame
  if (![x, y, w, h, width, height].every(Number.isFinite) || Math.min(w, h, width, height) <= 0) return null
  const [left, top, right, bottom] = box
  const x0 = (left * width - x) / w
  const y0 = (top * height - y) / h
  const x1 = (right * width - x) / w
  const y1 = (bottom * height - y) / h
  return x0 >= 1 || y0 >= 1 || x1 <= 0 || y1 <= 0 ? null : { x0, y0, x1, y1 }
}

/** A 立绘 record's `live`, kept to known kinds with file names the app writes: { depth?, blink?, mask? }, or null. */
export function cleanLive(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const out = {}
  for (const kind of LIVE_KINDS) if (typeof value[kind] === 'string' && FILE.test(value[kind])) out[kind] = value[kind]
  if (out.mouth && validMouthBox(value.mouthBox)) out.mouthBox = [...value.mouthBox]
  else delete out.mouth
  return Object.keys(out).length ? out : null
}

/** Every file a record's `live` names (to copy into a pack, or delete with the picture). */
export const liveEntries = live => Object.entries(cleanLive(live) ?? {}).filter(([kind]) => kind !== 'mouthBox')
export const liveFiles = record => liveEntries(record?.live).map(([, file]) => file)

export function liveUrls(cardId, live) {
  const urls = Object.fromEntries(liveEntries(live).map(([kind, file]) => [kind, `/api/sprites/${cardId}/${file}`]))
  if (urls.mouth) urls.mouthBox = live.mouthBox
  return Object.keys(urls).length ? urls : null
}

/**
 * The extra pictures for the picture on stage. A 表情 is the 立绘 with another face, the same pose: without a depth map
 * or mask of its own it borrows the 立绘's (the renderer still checks the shape matches); never its closed eyes, which
 * a smile or tears change. An outfit's own 表情 (dressed) borrows the same way from that outfit's picture. An outfit's
 * clothes and a 动作 have another shape, so they borrow nothing.
 * @param kind - 'sprite' | 'face' | 'outfit' | 'pose' | 'dressed', as shared/closet.js pictureOf says it
 * @param record - the picture's record ({ file, live? })
 * @param base - what it may borrow from: the person's 立绘 record for a 表情, the outfit's for one of its own; null for a 动作
 * → { depth?, blink?, mask? } or null
 */
export function liveOf(kind, record, base = null) {
  const own = cleanLive(record?.live) ?? {}
  const borrowed = kind === 'face' || kind === 'dressed' ? cleanLive(base?.live) ?? {} : {}
  const out = { ...own }
  for (const key of ['depth', 'mask']) if (!out[key] && borrowed[key]) out[key] = borrowed[key]
  return Object.keys(out).length ? out : null
}

/** Whether an extra picture of w×h fits a 立绘 of width×height (same shape, a little rounding allowed). */
export function sameShape(w, h, width, height) {
  if (!(w > 0 && h > 0 && width > 0 && height > 0)) return false
  const a = w / h
  const b = width / height
  return Math.abs(a - b) / b <= LIVE_ASPECT_SLACK
}

/**
 * The parts of 立绘微动 a player can turn up, down or off: how strong each motion is (1 as made, 0.1–2) and whether
 * it is on (`off` lists those turned off, their strength kept for turning them on again); `look` (the head follows
 * the mouse) and `blink` only on or off.
 */
export const LIVE_PARTS = { breath: 1, head: 1, sway: 1, depth: 1, lean: 1, look: true, blink: true, off: [] }
export const LIVE_LEVELS = ['breath', 'head', 'sway', 'depth', 'lean']

/** A player's saved parts, cleaned: unknown keys dropped, strengths kept to 0.1–2, bad values the defaults. */
export function cleanLiveParts(value) {
  const given = value && typeof value === 'object' ? value : {}
  const out = { ...LIVE_PARTS, off: [] }
  for (const key of LIVE_LEVELS) {
    const level = Number(given[key])
    if (Number.isFinite(level)) out[key] = Math.round(Math.min(2, Math.max(0.1, level)) * 100) / 100
  }
  for (const key of ['look', 'blink']) if (typeof given[key] === 'boolean') out[key] = given[key]
  if (Array.isArray(given.off)) out.off = LIVE_LEVELS.filter(key => given.off.includes(key))
  return out
}

/** What the stage uses: each strength, 0 when turned off; look and blink as they are. */
export function liveStrengths(value) {
  const parts = cleanLiveParts(value)
  const out = { look: parts.look, blink: parts.blink }
  for (const key of LIVE_LEVELS) out[key] = parts.off.includes(key) ? 0 : parts[key]
  return out
}

/**
 * How 立绘 move here: 'gl' (the shader, for pictures with extra pictures), 'css' (the whole picture breathes), 'off'.
 * @param env - { setting: the player's switch (default on), reduced: prefers-reduced-motion, webgl: a context could
 *   be made, saveData, battery: { level 0–1, charging } or null, memory: navigator.deviceMemory (GB) or undefined,
 *   slow: frames were measured too slow this time }
 */
export function liveMode(env = {}) {
  if (env.setting === false || env.reduced) return 'off'
  if (!env.webgl || env.slow || env.saveData) return 'css'
  if (env.battery && !env.battery.charging && env.battery.level <= 0.2) return 'css'
  if (typeof env.memory === 'number' && env.memory > 0 && env.memory <= 2) return 'css'
  return 'gl'
}

/** One picture's way under a mode: the shader only for one with extra pictures (their addresses); the rest breathe in CSS. */
export function pictureMode(mode, live) {
  if (mode === 'off') return 'off'
  return mode === 'gl' && live && LIVE_KINDS.some(kind => typeof live[kind] === 'string' && live[kind]) ? 'gl' : 'css'
}

// ─── Clocks ──────────────────────────────────────────────────────────

/**
 * A blink as drawn ones are, a few pictures in turn rather than a lid sliding (which looks like a wipe): half shut,
 * shut, half shut again (a little longer: eyes open slower than they close), open; each change a short fade. ms.
 * Without a half-shut picture the half steps show the open eyes, so it is open → shut → open.
 */
// Lids close fast and open about twice as slowly (Trutoiu et al., "Modeling and Animating Eye Blinks", 2011).
export const BLINK = { half: 55, shut: 75, again: 110, fade: 12 }
export const BLINK_TOTAL = BLINK.half + BLINK.shut + BLINK.again + BLINK.fade
/** Between two blinks of a double one. */
export const DOUBLE_GAP = 140

/** Which picture of the eyes shows `ms` into a blink: 0 open, 0.5 half shut, 1 shut (between them, a fade). */
export function blinkClosure(ms) {
  if (!(ms > 0) || ms >= BLINK_TOTAL) return 0
  const { half, shut, again, fade } = BLINK
  const ramp = (t, from, to) => from + (to - from) * Math.min(1, Math.max(0, t / fade))
  if (ms < half) return ramp(ms, 0, 0.5)
  if (ms < half + shut) return ramp(ms - half, 0.5, 1)
  if (ms < half + shut + again) return ramp(ms - half - shut, 1, 0.5)
  return ramp(ms - half - shut - again, 0.5, 0)
}

/**
 * The weights of the half-shut and shut pictures for a blink's value (blinkClosure): { half, shut }. Without a
 * half-shut picture its steps keep the eyes open.
 */
export function blinkWeights(closure, hasHalf) {
  const c = Math.min(1, Math.max(0, closure))
  if (!hasHalf) return { half: 0, shut: Math.max(0, c - 0.5) * 2 }
  return c <= 0.5 ? { half: c * 2, shut: 0 } : { half: 2 - c * 2, shut: c * 2 - 1 }
}

/** A normal number from two uniform ones (Box–Muller). */
function gauss(random) {
  const u = Math.max(1e-9, random())
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * random())
}

/**
 * The wait before the next blink, ms: log-normal around 4.5 s, kept to 2.5–9 s, so it is never a metronome and
 * never busy; now and then a double blink.
 */
export function nextBlink(random = Math.random) {
  const wait = Math.round(Math.min(9000, Math.max(2500, 4500 * Math.exp(0.35 * gauss(random)))))
  return { wait, double: random() < 0.08 }
}

/** One breath, ms, and how deep, both a little different every time. */
export function nextBreath(random = Math.random) {
  return { length: Math.round(4000 + random() * 1500), depth: 0.85 + random() * 0.25 }
}

/**
 * The breath `x` (0–1) through it: in over the first 38%, out until 86%, then a rest before the next one, as a breath
 * at rest has (inhale, exhale, pause); 0 at both ends, smooth there.
 */
export function breathCurve(x) {
  if (!(x > 0) || x >= 1) return 0
  const IN = 0.38
  const OUT = 0.86
  if (x >= OUT) return 0
  return x < IN ? 0.5 - 0.5 * Math.cos(Math.PI * x / IN) : 0.5 + 0.5 * Math.cos(Math.PI * (x - IN) / (OUT - IN))
}

/** The shoulders follow the chest this much later, ms: the ribs lift first. */
export const SHOULDER_LAG = 220

/**
 * Where the head turns next while nobody draws its look, as a person standing glances about: { x, y, tilt } each
 * -1–1 (mostly near the middle), held `hold` ms after a turn of `move` ms.
 */
export function nextGlance(random = Math.random) {
  const clamp = (value, limit) => Math.max(-limit, Math.min(limit, value))
  return {
    x: clamp(0.45 * gauss(random), 1),
    y: clamp(0.3 * gauss(random), 0.7),
    tilt: clamp(0.5 * gauss(random), 1),
    hold: Math.round(Math.min(9000, Math.max(1800, 3800 * Math.exp(0.45 * gauss(random))))),
    move: Math.round(380 + random() * 320),
  }
}

/** 0 → 1, flat at both ends (a turn that starts and stops gently). */
function ease(t) {
  const x = Math.min(1, Math.max(0, t))
  return x * x * x * (x * (x * 6 - 15) + 10)
}

/**
 * The clocks of one person on stage. Their pictures share it, so another expression or outfit fading in keeps the
 * breath and the sway where they were. at(now ms) → { breath 0–~1.1, shoulders (the breath a moment later), head
 * { x, y, tilt } each about -1–1 (where it glances), blink 0–1, lean -1–1, time s }.
 */
export function createTracks(random = Math.random, start = 0) {
  let breath = { from: start - random() * 4000, ...nextBreath(random) }
  let before = { from: breath.from - 4500, length: 4500, depth: 1 }
  let blink = { at: start + 1200 + random() * 3500, second: false }
  let lastBlink = -Infinity
  let glance = { from: start, prev: { x: 0, y: 0, tilt: 0 }, ...nextGlance(random) }
  const phase = random() * Math.PI * 2
  const phase2 = random() * Math.PI * 2
  const phase3 = random() * Math.PI * 2
  const breathAt = t => {
    const one = t >= breath.from ? breath : before
    return breathCurve((t - one.from) / one.length) * one.depth
  }
  return {
    at(now) {
      while (now >= breath.from + breath.length) {
        before = breath
        breath = { from: breath.from + breath.length, ...nextBreath(random) }
      }
      while (now >= glance.from + glance.hold) {
        const prev = { x: glance.x, y: glance.y, tilt: glance.tilt }
        glance = { from: glance.from + glance.hold, prev, ...nextGlance(random) }
        // A bigger turn of the head often comes with a blink (blinks go with shifts of gaze), if none was just now
        // and the next is not about to come anyway; only for a turn happening now, not one caught up on.
        const far = Math.abs(glance.x - prev.x) + Math.abs(glance.y - prev.y) > 0.45
        if (far && now - glance.from < 100 && now < blink.at && blink.at - glance.from > 600 && glance.from - lastBlink > 1500 && random() < 0.6) {
          blink = { at: glance.from + 40, second: false }
        }
      }
      if (now >= blink.at) lastBlink = blink.at
      let closure = 0
      if (now >= blink.at) {
        const into = now - blink.at
        closure = blinkClosure(into)
        if (into >= BLINK_TOTAL) {
          const next = nextBlink(random)
          // A double blink: a second one right after; never a third.
          blink = !blink.second && next.double ? { at: now + DOUBLE_GAP, second: true } : { at: now + next.wait, second: false }
        }
      }
      const t = now / 1000
      const turned = ease((now - glance.from) / glance.move)
      const toward = key => glance.prev[key] + (glance[key] - glance.prev[key]) * turned
      // Never quite still between glances: a slow drift of a few hundredths.
      const drift = (rate, shift) => 0.06 * Math.sin(t * 2 * Math.PI * rate + shift)
      return {
        breath: breathAt(now),
        shoulders: breathAt(now - SHOULDER_LAG),
        head: { x: toward('x') + drift(0.13, phase3), y: toward('y') + drift(0.09, phase), tilt: toward('tilt') + drift(0.07, phase2) },
        blink: closure,
        lean: 0.7 * Math.sin(t * 2 * Math.PI / 9.2 + phase) + 0.3 * Math.sin(t * 2 * Math.PI / 5.3 + phase2),
        time: t,
      }
    },
  }
}

/**
 * A damped spring toward `target` (the pointer, the phone's tilt), so the picture eases after it instead of
 * jumping: { x, y, vx, vy } moved `dt` seconds; damping 1 is critically damped, less swings past and back (hair
 * following the head).
 */
export function springTo(state, target, dt, stiffness = 7, damping = 1) {
  const step = Math.min(0.05, Math.max(0, dt))
  const k = stiffness * stiffness
  const c = 2 * damping * stiffness
  const ax = k * (target.x - state.x) - c * state.vx
  const ay = k * (target.y - state.y) - c * state.vy
  const vx = state.vx + ax * step
  const vy = state.vy + ay * step
  return { x: state.x + vx * step, y: state.y + vy * step, vx, vy }
}

/** How long the head stays on a mouse that has stopped, and how long it takes to lose it (ms). */
export const LOOK_HOLD = 2500
export const LOOK_FADE = 2500

/**
 * How much the mouse holds someone's look, 0–1: all while it moves, less and less once it stops. Nothing for a move
 * made before their picture `born` (a new one does not whip round to where the click was), nor one outside the place
 * they answer to (`inside`).
 */
export function lookPull({ at = 0, born = 0, now = 0, inside = true } = {}) {
  if (!at || at <= born || !inside) return 0
  return 1 - Math.min(1, Math.max(0, (now - at - LOOK_HOLD) / LOOK_FADE))
}

/** That pull taken up and let go gently, `dt` seconds on: a head turns to the mouse, it is not thrown at it. */
export function easePull(value, wanted, dt) {
  return value + (wanted - value) * (1 - Math.exp(-Math.max(0, dt) / (wanted > value ? 0.45 : 0.7)))
}

// ─── Reading a picture ───────────────────────────────────────────────

/**
 * Where the body breathes, from a cut-out's alpha: the figure's top, its shoulders (the first row after the head
 * clearly wider than the head) and its waist, each a fraction of the height, and the body's middle across; and the
 * head the stage turns: its middle across (headX, of the width), its middle down (headY) and how far it reaches
 * (headR), of the height. The stage moves the head's middle across to the eyes when it finds them.
 * @param alpha - one byte a pixel (Uint8Array, width × height)
 */
export function bodyRows(alpha, width, height) {
  const counts = new Array(height).fill(0)
  let sumX = 0
  let sumN = 0
  for (let y = 0; y < height; y++) {
    let n = 0
    for (let x = 0; x < width; x++) {
      if (alpha[y * width + x] > 128) {
        n++
        sumX += x
      }
    }
    counts[y] = n
    sumN += n
  }
  let top = counts.findIndex(n => n > 0)
  if (top < 0) return { top: 0, shoulder: 0.25, waist: 0.55, axis: 0.5, headX: 0.5, headY: 0.12, headR: 0.1 }
  let bottom = height - 1
  while (bottom > top && !counts[bottom]) bottom--
  const tall = bottom - top + 1
  const rows = (from, to) => counts.slice(top + Math.round(tall * from), top + Math.round(tall * to)).filter(n => n > 0).sort((a, b) => a - b)
  const head = rows(0.03, 0.09)
  const headWidth = head.length ? head[Math.floor(head.length / 2)] : width * 0.2
  let shoulder = -1
  for (let y = top + Math.round(tall * 0.08); y < top + Math.round(tall * 0.4); y++) {
    if (counts[y] > headWidth * 1.75) {
      shoulder = y
      break
    }
  }
  // Hair loose about the head passes for shoulders: where the figure narrows below that (a neck) and then goes wider
  // than the head was, the shoulders are there.
  const neck = neckOf(counts, top + Math.round(tall * 0.08), top + Math.round(tall * 0.42))
  if (neck > shoulder) shoulder = neck
  const at = y => y / height
  const shoulderAt = Math.min(top + tall * 0.34, Math.max(top + tall * 0.1, shoulder < 0 ? top + tall * 0.22 : shoulder))
  const waistAt = Math.min(top + tall * 0.66, shoulderAt + (shoulderAt - top) * 1.25 + tall * 0.06)
  // The head's middle across: where its rows (as for its width) have their pixels, on average.
  let headSum = 0
  let headN = 0
  for (let y = top + Math.round(tall * 0.03); y < top + Math.round(tall * 0.09); y++) {
    for (let x = 0; x < width; x++) {
      if (alpha[y * width + x] > 128) {
        headSum += x
        headN++
      }
    }
  }
  const axis = sumN ? sumX / sumN / width : 0.5
  return {
    top: at(top), shoulder: at(shoulderAt), waist: at(waistAt), axis,
    headX: headN ? headSum / headN / width : axis,
    headY: at(top + (shoulderAt - top) * 0.42),
    headR: at((shoulderAt - top) * 0.5),
  }
}

/** The row the shoulders begin at below a neck between two rows (the narrowest one after the widest), or -1. */
function neckOf(counts, from, to) {
  let widest = from
  for (let y = from; y < to; y++) {
    if (counts[y] > counts[widest]) {
      // Wider than ever after a narrowing: that was the neck.
      let thin = widest
      for (let i = widest; i < y; i++) if (counts[i] < counts[thin]) thin = i
      if (y - widest > 2 && counts[thin] < counts[widest] * 0.8) return y
      widest = y
    }
  }
  return -1
}

/**
 * The body again, by the eyes when the stage found them (eyeBand): the outline alone takes loose hair, a hat or wide
 * sleeves beside the head for the shoulders, and the chest would then breathe across the face. A drawn face goes by
 * the distance between its eyes: the chin a little over one below them, the shoulders about two, the waist some five.
 * With one eye found (a face turned away), the face is as long below the eye as the head above it.
 * @param aspect - the picture's width over its height
 */
export function bodyByEyes(body, eyes, aspect) {
  if (!eyes) return body
  const middle = box => ({ x: (box.x0 + box.x1) / 2, y: (box.y0 + box.y1) / 2 })
  const all = middle(eyes)
  const [one, two] = (eyes.eyes ?? []).map(middle)
  const apart = two ? Math.hypot((two.x - one.x) * aspect, two.y - one.y) : 0
  const known = apart > 0.015 && apart < 0.3
  const unit = known ? apart : Math.max(0.02, (all.y - body.top) / 1.5)
  const y = known ? (one.y + two.y) / 2 : all.y
  const shoulder = Math.min(0.8, y + unit * 1.9)
  return {
    ...body,
    shoulder,
    waist: Math.max(shoulder + 0.08, Math.min(0.94, shoulder + unit * 3.4)),
    headX: all.x,
    headY: y - unit * 0.1,
    headR: unit * 1.35,
  }
}

/**
 * The eyes, from a 立绘 and its closed-eyes picture (both RGBA, the same size): where they differ, within the upper part
 * of the figure. The blink lowers the closed picture over each eye from its top; a tilted head has one eye higher, so
 * each has its own box. → { x0, y0, x1, y1, eyes: [{ x0, y0, x1, y1 }, …one or two] } as fractions (padded a little),
 * or null when they do not differ like eyes do (nothing, noise, or half the picture).
 * @param top - the figure's top as a fraction (bodyRows), so the search starts at the head
 */
export function eyeBand(base, blink, width, height, top = 0) {
  const from = Math.max(0, Math.floor(top * height))
  const to = Math.min(height, from + Math.ceil(height * 0.4))
  const points = []
  for (let y = from; y < to; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4
      if (base[i + 3] < 160) continue
      const diff = Math.abs(base[i] - blink[i]) + Math.abs(base[i + 1] - blink[i + 1]) + Math.abs(base[i + 2] - blink[i + 2])
      if (diff >= 60) points.push([x, y])
    }
  }
  const area = width * (to - from)
  if (points.length < Math.max(12, area * 0.0004) || points.length > area * 0.08) return null
  const all = boxOf(points)
  // Eyes are a wide, short band: a tall one is something else that changed (hair, the head moved).
  if (all.y1 - all.y0 > (all.x1 - all.x0) * 0.9 || all.y1 - all.y0 > height * 0.12) return null
  // Two eyes: the widest empty gap across the band splits them (one eye in profile: no gap).
  const xs = [...new Set(points.map(([x]) => x))].sort((a, b) => a - b).filter(x => x >= all.x0 && x <= all.x1)
  let gap = 0
  let cut = -1
  for (let i = 1; i < xs.length; i++) {
    if (xs[i] - xs[i - 1] > gap) {
      gap = xs[i] - xs[i - 1]
      cut = (xs[i] + xs[i - 1]) / 2
    }
  }
  const groups = gap > (all.x1 - all.x0) * 0.12 ? [points.filter(([x]) => x < cut), points.filter(([x]) => x > cut)].filter(group => group.length >= 6) : [points]
  const clamp = v => Math.min(1, Math.max(0, v))
  const padded = box => {
    const padY = Math.max(2, (box.y1 - box.y0) * 0.35)
    const padX = Math.max(2, (box.x1 - box.x0) * 0.08)
    return { x0: clamp((box.x0 - padX) / width), y0: clamp((box.y0 - padY) / height), x1: clamp((box.x1 + 1 + padX) / width), y1: clamp((box.y1 + 1 + padY) / height) }
  }
  return { ...padded(all), eyes: groups.map(group => padded(boxOf(group))) }
}

/** The box of points, stray ones (the outer 2% each way) left out. */
function boxOf(points) {
  const xs = points.map(([x]) => x).sort((a, b) => a - b)
  const ys = points.map(([, y]) => y).sort((a, b) => a - b)
  const pick = (list, q) => list[Math.min(list.length - 1, Math.floor(list.length * q))]
  return { x0: pick(xs, 0.02), x1: pick(xs, 0.98), y0: pick(ys, 0.02), y1: pick(ys, 0.98) }
}

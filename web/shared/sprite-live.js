// 立绘微动 (plans/31): what a 立绘 may carry to move a little (a depth map, the same picture with the eyes closed, a
// mask of what sways), which way it is shown (着色器 / a whole-picture breath in CSS / still), and the motion's clocks:
// breathing, blinking, the slow lean. Pure: the page's renderer (web/sprite-live.js), the server and the tests share it.

/** The extra pictures a 立绘 may have, each a file beside it (sprites/<file>). */
export const LIVE_KINDS = ['depth', 'blink', 'half', 'mask']
const FILE = /^[\w-]{1,64}\.(png|jpg|webp)$/
/** An extra picture is used only with the 立绘's own shape: width / height within this much of it. */
export const LIVE_ASPECT_SLACK = 0.02

/** A 立绘 record's `live`, kept to known kinds with file names the app writes: { depth?, blink?, mask? }, or null. */
export function cleanLive(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const out = {}
  for (const kind of LIVE_KINDS) if (typeof value[kind] === 'string' && FILE.test(value[kind])) out[kind] = value[kind]
  return Object.keys(out).length ? out : null
}

/** Every file a record's `live` names (to copy into a pack, or delete with the picture). */
export const liveFiles = record => Object.values(cleanLive(record?.live) ?? {})

/**
 * The extra pictures for the picture on stage. A 表情 is the 立绘 with another face, the same pose: without a depth map
 * or mask of its own it borrows the 立绘's (the renderer still checks the shape matches); never its closed eyes, which
 * a smile or tears change. An outfit's clothes have another shape, so it borrows nothing.
 * @param kind - 'sprite' | 'face' | 'outfit'
 * @param record - the picture's record ({ file, live? })
 * @param base - the person's 立绘 record, for a 表情
 * → { depth?, blink?, mask? } or null
 */
export function liveOf(kind, record, base = null) {
  const own = cleanLive(record?.live) ?? {}
  const borrowed = kind === 'face' ? cleanLive(base?.live) ?? {} : {}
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
export const BLINK = { half: 60, shut: 80, again: 80, fade: 12 }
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

/** The breath `x` (0–1) through it: in over the first 42%, out over the rest; 0 at both ends, smooth there. */
export function breathCurve(x) {
  if (!(x > 0) || x >= 1) return 0
  const IN = 0.42
  return x < IN ? 0.5 - 0.5 * Math.cos(Math.PI * x / IN) : 0.5 + 0.5 * Math.cos(Math.PI * (x - IN) / (1 - IN))
}

/**
 * The clocks of one person on stage. Their pictures share it, so another expression or outfit fading in keeps the
 * breath and the sway where they were. at(now ms) → { breath 0–~1.1, blink 0–1, lean -1–1, time s }.
 */
export function createTracks(random = Math.random, start = 0) {
  let breath = { from: start - random() * 4000, ...nextBreath(random) }
  let blink = { at: start + 1200 + random() * 3500, second: false }
  const phase = random() * Math.PI * 2
  const phase2 = random() * Math.PI * 2
  return {
    at(now) {
      while (now >= breath.from + breath.length) breath = { from: breath.from + breath.length, ...nextBreath(random) }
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
      return {
        breath: breathCurve((now - breath.from) / breath.length) * breath.depth,
        blink: closure,
        lean: 0.7 * Math.sin(t * 2 * Math.PI / 9.2 + phase) + 0.3 * Math.sin(t * 2 * Math.PI / 5.3 + phase2),
        time: t,
      }
    },
  }
}

/**
 * A damped spring toward `target` (the pointer, the phone's tilt), so the picture eases after it instead of
 * jumping: { x, y, vx, vy } moved `dt` seconds, critically damped.
 */
export function springTo(state, target, dt, stiffness = 7) {
  const step = Math.min(0.05, Math.max(0, dt))
  const k = stiffness * stiffness
  const c = 2 * stiffness
  const ax = k * (target.x - state.x) - c * state.vx
  const ay = k * (target.y - state.y) - c * state.vy
  const vx = state.vx + ax * step
  const vy = state.vy + ay * step
  return { x: state.x + vx * step, y: state.y + vy * step, vx, vy }
}

// ─── Reading a picture ───────────────────────────────────────────────

/**
 * Where the body breathes, from a cut-out's alpha: the figure's top, its shoulders (the first row after the head
 * clearly wider than the head) and its waist, each a fraction of the height, and the body's middle across.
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
  if (top < 0) return { top: 0, shoulder: 0.25, waist: 0.55, axis: 0.5 }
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
  const at = y => y / height
  const shoulderAt = Math.min(top + tall * 0.34, Math.max(top + tall * 0.1, shoulder < 0 ? top + tall * 0.22 : shoulder))
  const waistAt = Math.min(top + tall * 0.66, shoulderAt + (shoulderAt - top) * 1.25 + tall * 0.06)
  return { top: at(top), shoulder: at(shoulderAt), waist: at(waistAt), axis: sumN ? sumX / sumN / width : 0.5 }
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

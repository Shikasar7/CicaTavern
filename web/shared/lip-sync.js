// @ts-check
// Continuous lip motion for VN. Analyse the existing PCM once per clip. Mouth atlases are
// reference poses, not an animation strip: the jaw and lip width move between them.
const HZ = 100
const clamp = (x, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, x))
const ease = x => clamp(x) ** 2 * (3 - 2 * clamp(x))
const quantile = (a, q) => a.slice().sort((x, y) => x - y)[Math.floor(q * a.length)] ?? 0

// Short-time energy in a broad band, in 10 ms bins. A two-pole bandpass follows pitch
// changes without assuming any one voice's fundamental. Keep no PCM in the result.
function band(samples, rate, center, q, count) {
  const a = 2 * Math.PI * center / rate
  const alpha = Math.sin(a) / (2 * q)
  const gain = alpha / (1 + alpha)
  const f1 = 2 * Math.cos(a) / (1 + alpha)
  const f2 = (alpha - 1) / (1 + alpha)
  const out = new Float32Array(count)
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0
  for (let i = 0, j = 0; i < count; i++) {
    const end = Math.min(samples.length, Math.round((i + 1) * rate / HZ))
    let sum = 0
    for (; j < end; j++) {
      const y = gain * (samples[j] - x2) + f1 * y1 + f2 * y2
      sum += y * y
      x2 = x1
      x1 = samples[j]
      y2 = y1
      y1 = y
    }
    out[i] = Math.sqrt(sum * HZ / rate)
  }
  return out
}

// A centred triangular window. The voice envelope, spread and rounding have different inertia.
/** @param {Float32Array} values @param {number} radius @param {Float32Array | null} [brief] @param {number} [slow] */
function soften(values, radius, brief = null, slow = radius) {
  const average = (i, span) => {
    let sum = 0
    for (let k = 1 - span; k < span; k++) sum += (span - Math.abs(k)) * (values[i + k] ?? 0)
    return sum / (span * span)
  }
  return values.map((_, i) => {
    const normal = average(i, radius)
    return brief?.[i] ? normal + brief[i] * (average(i, slow) - normal) : normal
  })
}

// Measure spoken groups, not file length: a single word often comes with a second of
// padding. Bridge brief consonant gaps so fast continuous speech keeps its full range.
function shortGroups(gate) {
  const amount = new Float32Array(gate.length)
  const gap = Math.round(HZ * 0.20)
  let start = -1, last = -1
  for (let i = 0; i <= gate.length; i++) {
    if (i < gate.length && gate[i] > 0.4) {
      if (start < 0) start = i
      last = i
    }
    if (start < 0 || (i < gate.length && i - last < gap)) continue
    const duration = (last + 1 - start) / HZ
    // Full softening to 300 ms, taper to none by 800 ms. Include the fade on each side.
    const strength = ease((0.80 - duration) / 0.50)
    amount.fill(strength, Math.max(0, start - 10), last + 11)
    start = -1
  }
  return amount
}

function delivery(text) {
  const tags = (text.match(/\[[^\]]{1,80}\]/g) ?? []).join(' ')
  const words = text.replace(/\[[^\]]{1,80}\]/g, '').trim()
  const quiet = /whisper|gentle|soft|sad|quiet|低声|耳语|轻声|温柔|悲伤/i.test(tags)
  const strong = /shout|angry|excited|yell|愤怒|激动|大喊/i.test(tags)
  return {
    force: quiet ? 0.68 : strong ? 1.19 : /[!！]/.test(words) ? 1.12 : /…|\.{3}/.test(words) ? 0.85 : 1,
    smile: /laugh|happy|smil|微笑|开心|笑声/i.test(tags),
    roundStart: /^[哦噢喔呜]|^o(?:h|oh)\b/i.test(words),
    humStart: /^[嗯唔]|^hmm\b/i.test(words),
  }
}

/** Audio determines timing; text only biases delivery, never schedules a syllable by character count. */
export function mouthTrack(samples, rate, { text = '' } = {}) {
  if (!samples?.length || !Number.isFinite(rate) || rate < 8000 || samples.length > rate * 120) return null
  const n = Math.ceil(samples.length * HZ / rate)
  const rms = new Float32Array(n)
  for (let i = 0, j = 0; i < n; i++) {
    const end = Math.min(samples.length, Math.round((i + 1) * rate / HZ))
    let sum = 0
    for (; j < end; j++) sum += samples[j] ** 2
    rms[i] = Math.sqrt(sum * HZ / rate)
  }
  const peak = quantile(rms, 0.95)
  if (!(peak > 0.004)) return null
  const low = soften(band(samples, rate, 345, 1.1, n), 3)
  const vowel = soften(band(samples, rate, 760, 1.6, n), 3)
  const back = soften(band(samples, rate, 1130, 2.5, n), 3)
  const bright = soften(band(samples, rate, 2350, 1.45, n), 3)
  // Frication needs its own cue: it can be loud above 4 kHz while the jaw is almost shut.
  const hiss = soften(band(samples, rate, Math.min(rate * 0.41, 4900), 1.35, n), 3)
  const energy = soften(rms, 3)
  const volume = soften(rms, 13)
  const intent = delivery(String(text))
  const start = energy.findIndex(v => v > 0.13 * peak)
  // Relative brightness changes with timbre. An absolute bound prevents a low voice
  // or a single-syllable response from being assigned a quota of round shapes.
  const ratios = energy.map((v, i) => bright[i] / (v + 1e-6))
  const reference = clamp(quantile(ratios.filter((_, i) => energy[i] > 0.2 * peak), 0.5), 0.11, 0.36)
  const body = vowel.map((v, i) => v / (energy[i] + 1e-6))
  const center = clamp(quantile(body.filter((_, i) => energy[i] > 0.2 * peak), 0.50), 0.21, 0.46)
  const jaw = new Float32Array(n)
  const spread = new Float32Array(n)
  const purse = new Float32Array(n)
  const gate = new Float32Array(n)
  const teeth = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    const level = energy[i] / peak
    const audible = ease((level - 0.035) / 0.14)
    gate[i] = audible
    if (!audible) continue
    const onset = ease((start + 28 - i) / 12)
    const hum = intent.humStart ? onset : 0
    const oh = intent.roundStart ? onset : 0
    const relative = energy[i] / (volume[i] + 0.07 * peak)
    const lift = ease((relative - 0.2) / 1.13)
    const front = ease((ratios[i] - reference * 0.58) / (0.25 + reference * 0.4))
    const full = ease((body[i] / center - 0.64) / 1.04)
    const dark = 1 - ease((ratios[i] - 0.125) / 0.18)
    const narrow = ease((back[i] / (bright[i] + peak * 0.003) - 1.22) / 0.6)
    const resonant = ease((low[i] / (energy[i] + 1e-6) - 0.31) / 0.33)
    // A darker vowel only narrows the lips unless both a low resonance and a distinct
    // second band support rounding. A voiced hum stays near closed.
    const round = Math.max(oh * 0.98, dark * narrow * resonant)
    const noise = ease((hiss[i] / (energy[i] + 1e-6) - 0.21) / 0.42)
    teeth[i] = audible * (1 - hum) * noise * (1 - resonant)
    const accent = 0.16 + 0.50 * Math.sqrt(Math.min(1.35, level)) + 0.34 * lift
    const vowelOpening = 0.455 + 0.46 * full - 0.19 * front + 0.12 * round
    jaw[i] = audible * (1 - 0.94 * hum) * accent * vowelOpening * intent.force
    spread[i] = audible * (front * 0.88 + 0.18 * lift - 0.65 * round)
    purse[i] = audible * (1 - hum) * round
  }
  const brief = shortGroups(gate)
  // Ease into an isolated syllable instead of racing through every vowel pose. Centred
  // smoothing leaves the audio clock alone, with the gate closing real pauses.
  return {
    jaw: soften(jaw, 6, brief, 12), spread: soften(spread, 6, brief, 11), purse: soften(purse, 6, brief, 10),
    gate: soften(gate, 3, brief, 7), teeth: soften(teeth, 7, brief, 11), brief,
    smile: intent.smile, duration: samples.length / rate,
  }
}

function sample(values, t) {
  const i = Math.floor(t)
  return (values[i] ?? 0) * (1 - (t - i)) + (values[i + 1] ?? 0) * (t - i)
}

/** Width/height are relative to the open tile. Pose weights are separate from deformation. */
export function mouthAt(track, seconds, style = 'natural', face = '') {
  if (!track || !(seconds >= 0 && seconds < track.duration)) return null
  const t = seconds * HZ + 1.4
  const gate = sample(track.gate, t)
  if (gate < 0.025) return null
  const soft = style === 'subtle'
  const lively = style === 'expressive'
  const smile = track.smile || face === 'happy' || face === 'smile'
  const quiet = face === 'shy' || face === 'sad' || face === 'thinking'
  const force = face === 'surprised' || face === 'angry' ? 1.16 : quiet ? 0.79 : 1
  const brief = sample(track.brief, t)
  const raw = sample(track.jaw, t) * force * (soft ? 0.74 : lively ? 1.18 : 1)
  // Compress peaks more than quiet motions; don't turn a soft reply into silence.
  const jaw = clamp(raw / (1 + 0.82 * brief * raw), 0, 1.12)
  const hiss = sample(track.teeth, t)
  const opacity = gate * ease((Math.max(jaw, hiss * 0.24) - 0.025) / 0.16)
  if (opacity < 0.002) return null
  const spread = sample(track.spread, t + 0.8) * (1 - 0.34 * brief)
  const purse = sample(track.purse, t + 0.6)
  const round = ease((purse - 0.33) / 0.50) * (smile ? 0.64 : 0.91)
  const open = ease((jaw - 0.27) / 0.32)
  // Additional ink layers share the available weight. No hard switches at a threshold.
  // Preserve the three original weights for cards with the old opaque atlas.
  const dental = (1 - round) * ease((hiss - 0.09) / 0.57) * (1 - 0.50 * brief)
  const free = (1 - round) - dental
  const wide = free * ease((jaw - 0.54) / 0.27)
  const front = (free - wide) * ease((spread + (smile ? 0.21 : 0) - 0.14) / 0.37) * (1 - 0.42 * brief)
  const parted = ease((jaw - 0.30) / 0.25)
  return {
    stretch: front * (1 - parted),
    dental,
    parted: front * parted,
    wide,
    small: opacity * (1 - round) * (1 - open),
    open: opacity * (1 - round) * open,
    round: opacity * round,
    width: clamp(1.04 + 0.23 * spread + (smile ? 0.11 : 0) + (lively ? 0.06 : soft ? -0.045 : 0) - 0.18 * purse, 0.74, 1.36),
    height: clamp(0.12 + 1.04 * jaw, 0.25, 1.10),
  }
}

/** A late stop must never close the next clip, even one with the same voice. */
export function mouthPlayer() {
  let current = null
  return {
    bind(speaker, audio, track) {
      const clip = { speaker, audio, track }
      current = clip
      return () => { if (current === clip) current = null }
    },
    pose(speaker, style, face) {
      if (!current || !speaker || current.speaker !== speaker) return null
      const { audio, track } = current
      if (audio.paused || audio.ended || audio.error || audio.readyState < 2) return null
      return mouthAt(track, audio.currentTime, style, face)
    },
  }
}

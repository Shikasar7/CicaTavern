// @ts-check
// 音乐与音效: the page's sounds (web/page-sound.js makes this once there is something to play). What happens in a fight is
// recorded sounds laid over each other (web/sounds/, CC0; the recipes are web/shared/game/sfx.js); what is not recorded
// yet, and the weather, is made here and now with Web Audio. Every recipe takes a context and where to play, so the
// same code plays in the page and renders to a file for listening.
import { keepPrefs, recallPrefs } from '/page-sound.js'
import { LAYERS, ambienceFor, cleanSound, layerLevel, nextTrack, tracksFor } from '/shared/game/sound.js'
import { DUCKS, RECIPES, SYNTH_FALLBACK, cleanIndex, layersFor } from '/shared/game/sfx.js'

const SOUNDS = '/sounds/'
// How much of the effects goes through the room: a little, so blows have air around them but stay close.
const ROOM = 0.14
const ROOM_SECONDS = 1.3

const FADE = 0.25
const LOOP_SECONDS = 8
const THUNDER_EVERY = [18, 42]
const QUIET = 0.0001

function noiseBuffer(ctx, seconds, brown = false) {
  const buffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * seconds), ctx.sampleRate)
  const data = buffer.getChannelData(0)
  let last = 0
  for (let i = 0; i < data.length; i++) {
    const white = Math.random() * 2 - 1
    if (brown) {
      last = (last + 0.02 * white) / 1.02
      data[i] = last * 3.5
    } else data[i] = white
  }
  return buffer
}

/** The start of a loop's sound laid over its end, so it goes round without a seam. */
function seamless(buffer, seconds) {
  const fade = Math.floor(buffer.sampleRate * seconds)
  for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
    const data = buffer.getChannelData(channel)
    const end = data.length - fade
    for (let i = 0; i < fade; i++) {
      const mix = i / fade
      data[i] = data[i] * mix + data[end + i] * (1 - mix)
    }
  }
  const out = new AudioBuffer({ length: buffer.length - fade, numberOfChannels: buffer.numberOfChannels, sampleRate: buffer.sampleRate })
  for (let channel = 0; channel < buffer.numberOfChannels; channel++) out.copyToChannel(buffer.getChannelData(channel).subarray(0, buffer.length - fade), channel)
  return out
}

function envelope(param, at, peak, attack, decay) {
  param.setValueAtTime(QUIET, at)
  param.exponentialRampToValueAtTime(peak, at + attack)
  param.exponentialRampToValueAtTime(QUIET, at + attack + decay)
}

function tone(ctx, out, at, { type = 'sine', from, to = from, peak, attack = 0.005, decay }) {
  const osc = ctx.createOscillator()
  const gain = ctx.createGain()
  osc.type = type
  osc.frequency.setValueAtTime(from, at)
  if (to !== from) osc.frequency.exponentialRampToValueAtTime(to, at + attack + decay)
  envelope(gain.gain, at, peak, attack, decay)
  osc.connect(gain).connect(out)
  osc.start(at)
  osc.stop(at + attack + decay + 0.05)
}

function burst(ctx, out, at, { buffer, filter, freq, q = 1, peak, attack = 0.002, decay, offset = 0 }) {
  const source = ctx.createBufferSource()
  const shape = ctx.createBiquadFilter()
  const gain = ctx.createGain()
  source.buffer = buffer
  shape.type = filter
  shape.frequency.value = freq
  shape.Q.value = q
  envelope(gain.gain, at, peak, attack, decay)
  source.connect(shape).connect(gain).connect(out)
  source.start(at, offset, attack + decay + 0.05)
}

const noises = new WeakMap()

/** A context's own second of white noise and four of brown, made once. */
function noiseOf(ctx) {
  if (!noises.has(ctx)) noises.set(ctx, { white: noiseBuffer(ctx, 1), brown: noiseBuffer(ctx, 5, true) })
  return noises.get(ctx)
}

const NOTE = { D4: 293.66, F4: 349.23, A4: 440, C5: 523.25, E5: 659.25, G5: 783.99, C6: 1046.5 }

/** What happens. Each: (ctx, out, at). */
export const EFFECTS = {
  tap(ctx, out, at) {
    tone(ctx, out, at, { from: 900, to: 620, peak: 0.1, attack: 0.002, decay: 0.05 })
  },
  // The die on a table: quick knocks, slowing, the last ones softer. As long as its animation.
  dice(ctx, out, at) {
    const { white } = noiseOf(ctx)
    const gaps = [0, 0.055, 0.12, 0.2, 0.3, 0.42, 0.58, 0.78, 1.02]
    gaps.forEach((gap, i) => {
      const force = 1 - i / (gaps.length + 3)
      burst(ctx, out, at + gap, { buffer: white, filter: 'bandpass', freq: 1900 + Math.random() * 1900, q: 5, peak: 0.55 * force, decay: 0.03, offset: Math.random() * 0.8 })
      tone(ctx, out, at + gap, { from: 230 + Math.random() * 110, peak: 0.2 * force, attack: 0.001, decay: 0.045 })
    })
  },
  hit(ctx, out, at) {
    tone(ctx, out, at, { from: 150, to: 52, peak: 0.7, decay: 0.16 })
    burst(ctx, out, at, { buffer: noiseOf(ctx).white, filter: 'lowpass', freq: 1400, peak: 0.34, decay: 0.07 })
  },
  crit(ctx, out, at) {
    EFFECTS.hit(ctx, out, at)
    burst(ctx, out, at, { buffer: noiseOf(ctx).white, filter: 'highpass', freq: 3000, peak: 0.2, decay: 0.05 })
    tone(ctx, out, at + 0.01, { type: 'triangle', from: 1760, to: 1320, peak: 0.2, decay: 0.3 })
    tone(ctx, out, at + 0.01, { from: 2637, peak: 0.08, decay: 0.34 })
  },
  heal(ctx, out, at) {
    [NOTE.C5, NOTE.E5, NOTE.G5, NOTE.C6].forEach((note, i) => {
      tone(ctx, out, at + i * 0.09, { from: note, peak: 0.15, attack: 0.02, decay: 0.6 })
      tone(ctx, out, at + i * 0.09, { type: 'triangle', from: note / 2, peak: 0.04, attack: 0.02, decay: 0.45 })
    })
  },
  win(ctx, out, at) {
    [[NOTE.C5, 0, 0.3], [NOTE.E5, 0.13, 0.3], [NOTE.G5, 0.26, 0.3], [NOTE.C6, 0.42, 1]].forEach(([note, wait, decay]) => {
      tone(ctx, out, at + wait, { type: 'triangle', from: note, peak: 0.2, attack: 0.01, decay })
      tone(ctx, out, at + wait, { from: note * 2, peak: 0.05, attack: 0.01, decay: decay * 0.7 })
    })
  },
  lose(ctx, out, at) {
    const soft = ctx.createBiquadFilter()
    soft.type = 'lowpass'
    soft.frequency.value = 1100
    soft.connect(out)
    ;[[NOTE.A4, 0, 0.45], [NOTE.F4, 0.24, 0.45], [NOTE.D4, 0.48, 1.1]].forEach(([note, wait, decay]) => {
      tone(ctx, soft, at + wait, { type: 'triangle', from: note, peak: 0.26, attack: 0.03, decay })
    })
  },
  // A crack, then the long roll behind it.
  thunder(ctx, out, at) {
    const { white, brown } = noiseOf(ctx)
    burst(ctx, out, at, { buffer: white, filter: 'highpass', freq: 1500, peak: 0.28, decay: 0.09 })
    burst(ctx, out, at + 0.11, { buffer: white, filter: 'bandpass', freq: 900, q: 0.7, peak: 0.22, decay: 0.14 })
    burst(ctx, out, at + 0.05, { buffer: brown, filter: 'lowpass', freq: 190, q: 0.7, peak: 1.1, attack: 0.12, decay: 3.4 })
    burst(ctx, out, at + 0.8, { buffer: brown, filter: 'lowpass', freq: 110, q: 0.7, peak: 0.8, attack: 0.3, decay: 2.8, offset: 1.5 })
  },
}

/** Rain as a loop: a steady hiss, with drops in it, a little different in each ear. */
function rainBuffer(ctx) {
  const rate = ctx.sampleRate
  const fade = 0.6
  const buffer = ctx.createBuffer(2, Math.ceil(rate * (LOOP_SECONDS + fade)), rate)
  for (let channel = 0; channel < 2; channel++) {
    const data = buffer.getChannelData(channel)
    let low = 0
    let lower = 0
    for (let i = 0; i < data.length; i++) {
      const white = Math.random() * 2 - 1
      low += 0.42 * (white - low)
      lower += 0.02 * (white - lower)
      data[i] = (low - lower) * 0.55 + lower * 1.6
    }
    const drops = Math.round((LOOP_SECONDS + fade) * 34)
    for (let n = 0; n < drops; n++) {
      const start = Math.floor(Math.random() * (data.length - rate * 0.03))
      const pitch = (1400 + Math.random() * 3600) / rate
      const length = Math.floor(rate * (0.006 + Math.random() * 0.016))
      const force = 0.06 + Math.random() * 0.16
      for (let i = 0; i < length; i++) data[start + i] += Math.sin(2 * Math.PI * pitch * i) * force * (1 - i / length) ** 2
    }
  }
  return seamless(buffer, fade)
}

/** What goes on all the time. Each: (ctx, out) → stop(). */
export const AMBIENCE = {
  rain(ctx, out) {
    const source = ctx.createBufferSource()
    const gain = ctx.createGain()
    source.buffer = rainBuffer(ctx)
    source.loop = true
    gain.gain.value = 0.55
    source.connect(gain).connect(out)
    source.start()
    return () => source.stop()
  },
  wind(ctx, out) {
    const source = ctx.createBufferSource()
    const shape = ctx.createBiquadFilter()
    const gain = ctx.createGain()
    const sway = ctx.createOscillator()
    const swayBy = ctx.createGain()
    const gust = ctx.createOscillator()
    const gustBy = ctx.createGain()
    source.buffer = seamless(noiseBuffer(ctx, LOOP_SECONDS, true), 0.8)
    source.loop = true
    shape.type = 'bandpass'
    shape.frequency.value = 430
    shape.Q.value = 0.8
    gain.gain.value = 0.75
    sway.frequency.value = 0.09
    swayBy.gain.value = 190
    sway.connect(swayBy).connect(shape.frequency)
    gust.frequency.value = 0.17
    gustBy.gain.value = 0.3
    gust.connect(gustBy).connect(gain.gain)
    source.connect(shape).connect(gain).connect(out)
    for (const node of [source, sway, gust]) node.start()
    return () => [source, sway, gust].forEach(node => node.stop())
  },
}

/** A room's echo made from noise dying away, a little different in each ear: no file to load. */
function roomOf(ctx, seconds = ROOM_SECONDS) {
  const rate = ctx.sampleRate
  const buffer = ctx.createBuffer(2, Math.ceil(rate * seconds), rate)
  for (let channel = 0; channel < 2; channel++) {
    const data = buffer.getChannelData(channel)
    for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length) ** 3.2
  }
  return buffer
}

/**
 * The effects' way out: everything together through a compressor, so a pile of layers never clips, with some of it
 * sent through the room. → the node recipes play into.
 */
export function effectsBus(ctx, out) {
  const input = ctx.createGain()
  const squeeze = ctx.createDynamicsCompressor()
  squeeze.threshold.value = -16
  squeeze.knee.value = 10
  squeeze.ratio.value = 4
  squeeze.attack.value = 0.003
  squeeze.release.value = 0.18
  const room = ctx.createConvolver()
  room.buffer = roomOf(ctx)
  const wet = ctx.createGain()
  wet.gain.value = ROOM
  input.connect(squeeze).connect(out)
  input.connect(room).connect(wet).connect(squeeze)
  return input
}

/**
 * Play a recipe's layers (sfx.js layersFor) from the decoded files at `at`. Each layer: its file a little higher or
 * lower, louder or softer, a little to one side.
 */
export function playLayers(ctx, out, at, layers, buffers) {
  for (const layer of layers) {
    const buffer = buffers.get(layer.file)
    if (!buffer) continue
    const source = ctx.createBufferSource()
    const gain = ctx.createGain()
    source.buffer = buffer
    source.playbackRate.value = layer.rate
    gain.gain.value = layer.gain
    let node = source.connect(gain)
    if (layer.pan && ctx.createStereoPanner) {
      const pan = ctx.createStereoPanner()
      pan.pan.value = layer.pan
      node = node.connect(pan)
    }
    node.connect(out)
    source.start(at + layer.at)
  }
}

/** A file's sound, decoded: the callback form too, for older browsers whose decodeAudioData gives no promise. */
function decode(ctx, data) {
  return new Promise((resolve, reject) => {
    const promise = ctx.decodeAudioData(data, resolve, reject)
    promise?.then?.(resolve, reject)
  })
}

/**
 * The page's sound. Browsers keep audio shut until a tap: it starts on the first one there is something to play for, and
 * everything asked for before that begins then.
 * @param {{ phone?: () => boolean }} [options] - phone(): out of sight, this page is to be still (a phone in a pocket).
 */
export function createSound({ phone = () => false } = {}) {
  let prefs = recallPrefs()
  let ctx = null
  const layers = {}
  // Who is reading aloud now: the visual novel's line, the chat's player.
  const readers = new Set()
  const reading = () => readers.size > 0
  // The 游戏规则 of the open card are on, and whether anything here has effects to play.
  let ruled = false
  let effectsWanted = false
  // The weather the visual novel says there is, and the one heard.
  let weather = null
  let heard = null
  let stops = []
  let thunderTimer = 0
  let tracks = []
  let fighting = false
  // The visual novel is on, and where its line is; a chat is open beside it, and where its story is.
  let staged = false
  let stagePlace = ''
  let chatting = false
  let chatPlace = ''
  let same = (a, b) => a === b
  // The track in the player: kept there while nothing may play, to go on from where it was.
  let playing = null
  // The tracks for now, one after another as the settings say.
  let playlist = []
  // Where the tracks left for others were: { id: seconds }, the last one left last.
  const left = new Map()
  let startAt = 0
  // The card's own scripts play music (web/compat.js): one music at a time, and theirs was made for the scene.
  let held = false
  let away = false
  // Paused by the player: here, with a media key, or by pulling the headphones out.
  let paused = false
  // The player has touched the page (before this was made, too: the tap that opened the chat); the browser would still
  // not let the music play.
  let touched = navigator.userActivation?.hasBeenActive ?? false
  let refused = false
  let misses = 0
  const watchers = new Set()
  const tell = () => { for (const watcher of watchers) watcher() }
  const audio = typeof Audio === 'undefined' ? null : new Audio()
  audio?.addEventListener('ended', () => advance())
  audio?.addEventListener('loadedmetadata', () => {
    if (startAt && startAt < audio.duration) audio.currentTime = startAt
    startAt = 0
  })
  audio?.addEventListener('playing', () => {
    misses = 0
    paused = false
    settle()
    tell()
  })
  audio?.addEventListener('pause', () => {
    // Not by this page (settle stops only what may not play), nor at a track's end.
    if (audio.paused && !audio.ended && mayPlay()) paused = true
    tell()
  })
  // A file that is not here (still on its way from another device) or will not play: the next one, until all were tried.
  audio?.addEventListener('error', () => {
    if (!playing || !audio.getAttribute('src')) return
    misses++
    if (misses < playlist.length) advance(true)
  })
  // The recordings: which there are (index.json), and those decoded so far. Loaded once, when effects or the weather are
  // first wanted: music alone needs none of them.
  let recordingsAsked = false
  let recorded = {}
  const buffers = new Map()
  const lastPlayed = {}
  let effectsIn = null
  // Between the weather and the music and their way out: what a big moment pushes back for a while.
  const ducks = {}

  async function loadRecordings() {
    try {
      const res = await fetch(`${SOUNDS}index.json`)
      if (!res.ok) return
      const have = cleanIndex(await res.json())
      const files = [...new Set(Object.values(have).flat())]
      // A few at a time: the page goes on meanwhile, and what is not ready yet plays as it is made here.
      for (let i = 0; i < files.length; i += 6) {
        await Promise.all(files.slice(i, i + 6).map(async file => {
          try {
            const data = await (await fetch(SOUNDS + file)).arrayBuffer()
            buffers.set(file, await decode(ctx, data))
          } catch {
            // One file that will not load or decode: that layer is left out.
          }
        }))
      }
      recorded = have
      // The weather was already going, as it is made here: now as it was recorded.
      if (loopsMade) hearWeather(true)
    } catch {
      // No recordings (an older package, offline): everything is made here.
    }
  }

  // The weather playing now is the one made here (not yet the recordings).
  let loopsMade = false
  // A recorded loop with its ends laid over each other, once per file.
  const loops = new Map()

  /** A recorded weather loop going round, or null when there is none ready. → stop(). */
  function recordedLoop(group) {
    const files = ready()[group]
    if (!files?.length) return null
    const file = files[Math.floor(Math.random() * files.length)]
    if (!loops.has(file)) loops.set(file, seamless(buffers.get(file), 1.2))
    const source = ctx.createBufferSource()
    const gain = ctx.createGain()
    source.buffer = loops.get(file)
    source.loop = true
    // In from nothing, so a change of weather (or the recording taking over) is no jolt.
    gain.gain.setValueAtTime(QUIET, ctx.currentTime)
    gain.gain.exponentialRampToValueAtTime(0.9, ctx.currentTime + 1.5)
    source.connect(gain).connect(layers.ambience)
    source.start(ctx.currentTime, Math.random() * source.buffer.duration)
    return () => {
      gain.gain.setTargetAtTime(QUIET, ctx.currentTime, 0.4)
      source.stop(ctx.currentTime + 2)
    }
  }

  /** What of the recordings is ready to play: the files decoded, by group. */
  const ready = () => Object.fromEntries(Object.entries(recorded).map(([group, files]) => [group, files.filter(file => buffers.has(file))]).filter(([, files]) => files.length))

  function needRecordings() {
    if (!ctx || recordingsAsked) return
    recordingsAsked = true
    loadRecordings()
  }

  function start() {
    if (!ctx) {
      const Context = window.AudioContext ?? /** @type {Window & { webkitAudioContext?: typeof AudioContext }} */ (window).webkitAudioContext
      if (!Context) return false
      ctx = new Context()
      for (const layer of LAYERS) {
        layers[layer] = ctx.createGain()
        layers[layer].gain.value = layerLevel(prefs, layer, reading())
        if (layer === 'effects') layers[layer].connect(ctx.destination)
        else {
          ducks[layer] = ctx.createGain()
          layers[layer].connect(ducks[layer]).connect(ctx.destination)
        }
      }
      effectsIn = effectsBus(ctx, layers.effects)
      if (audio) ctx.createMediaElementSource(audio).connect(layers.music)
      if (effectsWanted) needRecordings()
      hearWeather()
      settle()
    }
    // An iPhone says 'interrupted' after a call.
    if (ctx.state !== 'running' && !away) ctx.resume()?.catch?.(() => {})
    return true
  }

  /** Whether there is anything to open the sound for: reading in quiet, this page stays out of the phone's audio. */
  const wanted = () => prefs.on && (effectsWanted || Boolean(playlist.length && layerLevel(prefs, 'music')) || Boolean(ambienceFor(airNow()).length && layerLevel(prefs, 'ambience')))
  const wake = () => { if (!ctx && touched && wanted()) start() }

  /** A big moment: the weather and the music step back to `down` of themselves, and come back over `seconds`. */
  function duck([down, seconds]) {
    const now = ctx.currentTime
    for (const gain of Object.values(ducks)) {
      gain.gain.cancelScheduledValues(now)
      gain.gain.setValueAtTime(gain.gain.value, now)
      gain.gain.linearRampToValueAtTime(down, now + 0.04)
      gain.gain.setTargetAtTime(1, now + 0.04 + seconds * 0.4, seconds * 0.3)
    }
  }

  const unlock = () => {
    touched = true
    if (!wanted() || (ctx?.state === 'running' && !refused)) return
    start()
    if (!refused) return
    refused = false
    settle()
  }
  // A finger's pointerdown is no leave to play everywhere (an iPhone wants the click).
  for (const name of ['pointerdown', 'click']) document.addEventListener(name, unlock, true)
  // Out of sight on a phone everything stops, and goes on when the page is back; on a computer the music plays on.
  document.addEventListener('visibilitychange', () => {
    if (!phone() && !away) return
    away = document.hidden
    settle()
    if (away) ctx?.suspend()?.catch?.(() => {})
    else if (ctx && wanted()) start()
  })

  function applyLevels() {
    if (!ctx) return
    for (const layer of LAYERS) layers[layer].gain.setTargetAtTime(layerLevel(prefs, layer, reading()), ctx.currentTime, FADE / 3)
  }

  /** @param rate - how much higher (over 1) or lower a recording is played: a run of the same one climbs. */
  function play(name, rate = 1) {
    if (!layerLevel(prefs, 'effects') || !start()) return
    needRecordings()
    const at = ctx.currentTime + 0.01
    const parts = RECIPES[name] ? layersFor(name, ready(), lastPlayed) : []
    if (parts.length) playLayers(ctx, effectsIn, at, rate === 1 ? parts : parts.map(part => ({ ...part, rate: (part.rate ?? 1) * rate })), buffers)
    else EFFECTS[SYNTH_FALLBACK[name] ?? name]?.(ctx, effectsIn, at)
    if (DUCKS[name]) duck(DUCKS[name])
  }

  function nextThunder() {
    const [least, most] = THUNDER_EVERY
    thunderTimer = setTimeout(() => {
      if (ctx && layerLevel(prefs, 'ambience')) {
        const claps = ready().thunder
        if (claps?.length) {
          const file = claps[Math.floor(Math.random() * claps.length)]
          playLayers(ctx, layers.ambience, ctx.currentTime + 0.01, [{ file, at: 0, rate: 0.85 + Math.random() * 0.2, gain: 0.7 + Math.random() * 0.3, pan: Math.random() - 0.5 }], buffers)
        } else EFFECTS.thunder(ctx, layers.ambience, ctx.currentTime + 0.01)
      }
      nextThunder()
    }, (least + Math.random() * (most - least)) * 1000)
  }

  /** The weather to be heard now: the visual novel's, on a card with the 游戏规则 or where the player asked for it on every card. */
  const airNow = () => (staged && (ruled || prefs.plainAmbience) ? weather : null)

  /** @param again - start the weather over though it is the same (the recordings have come in). */
  function hearWeather(again = false) {
    const next = airNow()
    if (!ctx) return wake()
    if (next === heard && !again) return
    heard = next
    stops.forEach(stop => stop())
    stops = []
    clearTimeout(thunderTimer)
    loopsMade = false
    if (ambienceFor(next).length) needRecordings()
    for (const kind of ambienceFor(next)) {
      if (kind === 'thunder') {
        nextThunder()
        continue
      }
      const stop = recordedLoop(`amb-${kind}`)
      if (stop) stops.push(stop)
      else {
        stops.push(AMBIENCE[kind](ctx, layers.ambience))
        loopsMade = true
      }
    }
  }

  /** Whether the track in the player is one for now, with nothing in its way but the browser. */
  const mayPlay = () => Boolean(playing && playlist.some(track => track.id === playing.id) && !held && !away && !paused && layerLevel(prefs, 'music'))

  /** The track in the player plays if it may, and stops where it is if it may not. */
  function settle() {
    if (!audio) return
    if (!mayPlay()) return audio.pause()
    // Turned down by the browser: asked again at the next tap (unlock), not at every line.
    if (ctx && audio.paused && !refused) audio.play().catch(error => { refused = error?.name === 'NotAllowedError' })
  }

  /** The track at `at` of the playlist into the player, from `from` seconds on (-1: what is in it stays, still). */
  function cue(at, from = 0) {
    const track = playlist[at] ?? null
    if (track && track.id !== playing?.id) {
      playing = track
      startAt = from
      left.delete(track.id)
      audio.src = track.url
    }
    // One track, or one asked to repeat, loops by itself: no gap at its end.
    audio.loop = playlist.length === 1 || prefs.musicMode === 'one'
    wake()
    settle()
    tell()
  }

  /** The next track of the playlist: at a track's end, or asked for. */
  function advance(skipping = false) {
    if (!audio || !playlist.length) return
    const at = playlist.findIndex(track => track.id === playing?.id)
    // Asked to skip, even 单曲循环 moves on.
    const mode = skipping && prefs.musicMode === 'one' ? 'all' : prefs.musicMode
    const next = nextTrack(playlist.length, at, mode)
    if (next === at) {
      audio.currentTime = 0
      return settle()
    }
    cue(next)
  }

  /** What is in the player is put by, with where it was: back in its place or its chat, it goes on from there. A fight's starts anew. */
  function leaveTrack() {
    if (!playing) return
    left.delete(playing.id)
    if (playing.use !== 'battle') left.set(playing.id, audio.currentTime)
  }

  /** The right playlist for now, playing if it can: asked again when the place, the chat or the settings change. */
  function pickTrack() {
    if (!audio) return
    const now = staged || fighting || (chatting && prefs.chatMusic)
    playlist = now ? tracksFor(tracks, { place: staged ? stagePlace : chatPlace, fighting, same }) : []
    // Another card's, deleted, or of a fight that is over: out of the player.
    if (playing && (!tracks.some(track => track.id === playing.id) || (playing.use === 'battle' && !fighting))) {
      leaveTrack()
      playing = null
      audio.pause()
      audio.removeAttribute('src')
    }
    // What is playing goes on while it is still one of them: a new place with the same music changes nothing.
    const at = playlist.findIndex(track => track.id === playing?.id)
    if (at >= 0 || !playlist.length) return cue(at)
    leaveTrack()
    const back = [...left.keys()].reverse().find(id => playlist.some(track => track.id === id))
    if (back !== undefined) return cue(playlist.findIndex(track => track.id === back), left.get(back))
    cue(nextTrack(playlist.length, -1, prefs.musicMode === 'shuffle' ? 'shuffle' : 'all'))
  }

  return {
    prefs: () => prefs,
    play,
    setPrefs(next) {
      prefs = cleanSound({ ...prefs, ...next })
      keepPrefs(prefs)
      applyLevels()
      hearWeather()
      pickTrack()
    },
    /** 下一首: the next track of the playlist now playing. */
    skip() {
      paused = false
      advance(true)
    },
    /** One of the playlist, asked for by the player. */
    choose(id) {
      const at = playlist.findIndex(track => track.id === id)
      if (at < 0) return
      paused = false
      cue(at)
    },
    /** 暂停 and 接着放: for this visit, whatever track comes up. */
    pause(on) {
      paused = on
      settle()
      tell()
    },
    playlist: () => playlist.map(track => ({ id: track.id, name: track.name })),
    /** The track for now and whether it sounds: { id, name, on }, or null when there is none for now. */
    playing: () => (playing && playlist.some(track => track.id === playing.id) ? { id: playing.id, name: playing.name, on: Boolean(audio && !audio.paused) } : null),
    /** Called whenever what plays, or how, has changed. → a function that ends it. */
    watch(watcher) {
      watchers.add(watcher)
      return () => watchers.delete(watcher)
    },
    /** @param who - each reader for itself: 'stage' the visual novel's line, 'chat' the page's player. */
    setReading(on, who = 'stage') {
      if (on) readers.add(who)
      else readers.delete(who)
      applyLevels()
    },
    /** The effects are for the 游戏规则, and the 经营 board: from now on there are some to play. */
    useEffects() {
      effectsWanted = true
      needRecordings()
    },
    setRules(on) {
      ruled = on
      if (on) this.useEffects()
      hearWeather()
      wake()
    },
    setTracks(list, compare) {
      tracks = list
      misses = 0
      if (compare) same = compare
      pickTrack()
    },
    /** The visual novel's line: where it is and its weather. */
    setStage(air, at) {
      staged = true
      weather = air || null
      stagePlace = at ?? ''
      hearWeather()
      pickTrack()
    },
    /** Out of the visual novel. */
    leaveStage() {
      staged = false
      weather = null
      stagePlace = ''
      hearWeather()
      pickTrack()
    },
    /** A chat on the page, or none, and where its story is. */
    setChat(open, at) {
      chatting = open
      chatPlace = at ?? ''
      pickTrack()
    },
    setFighting(on) {
      fighting = on
      pickTrack()
    },
    /** The card's own music plays, or has stopped. */
    setHeld(on) {
      held = on
      settle()
      tell()
    },
    held: () => held,
    state: () => ({ context: ctx?.state ?? 'none', recorded: buffers.size, recordingsAsked, weather: heard, weatherRecorded: Boolean(stops.length) && !loopsMade, loops: stops.length, reading: reading(), levels: ctx ? Object.fromEntries(LAYERS.map(layer => [layer, layerLevel(prefs, layer, reading())])) : null, track: playing?.id ?? null, playlist: playlist.map(track => track.id), loop: Boolean(audio?.loop), paused: audio?.paused ?? true, at: audio?.currentTime ?? 0, refused }),
  }
}

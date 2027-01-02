// @ts-check
// 音乐与音效: what is on and how loud. The sounds themselves are made in the page (web/game-sound.js). Pure, so
// Node can test it. Three layers: 音效 for what the 游戏规则 do, 环境音 for the weather, 音乐 the player's own.

export const LAYERS = ['effects', 'ambience', 'music']
// Music waits to be asked for: it is the player's to bring. Outside the visual novel (chatMusic), and the weather on a card
// without the 游戏规则 (plainAmbience), each waits for a word of its own: who reads in quiet is not to be surprised.
export const SOUND_DEFAULTS = { on: true, effects: 0.7, ambience: 0.5, music: 0, off: [], musicMode: 'all', chatMusic: false, plainAmbience: false }
// How the tracks for one use follow each other: the list round and round, in any order, or one over and over.
export const MUSIC_MODES = ['all', 'shuffle', 'one']
// What the voice reading a line leaves of everything else.
const UNDER_VOICE = 0.35

// 所有卡通用 (server/music.mjs): the list in the data folder, and its files in ui/.
export const SHARED_MUSIC = 'shared-music.json'
export const SHARED_MUSIC_FILE = /^music-[0-9a-f]{16}\.(mp3|ogg|wav|m4a|flac|aac)$/

const level = value => (Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : null)

/** The settings as kept: what is missing is the default. */
export function cleanSound(value) {
  const stored = value && typeof value === 'object' ? value : {}
  const out = { on: stored.on !== false }
  for (const layer of LAYERS) out[layer] = level(stored[layer]) ?? SOUND_DEFAULTS[layer]
  // A layer switched off keeps its volume for when it comes back.
  out.off = LAYERS.filter(layer => Array.isArray(stored.off) && stored.off.includes(layer))
  out.musicMode = MUSIC_MODES.includes(stored.musicMode) ? stored.musicMode : SOUND_DEFAULTS.musicMode
  out.chatMusic = stored.chatMusic === true
  out.plainAmbience = stored.plainAmbience === true
  return out
}

/** What to change for a layer's own switch, turned `on` or off: one that was at nothing has to be heard too. */
export function switched(prefs, layer, on, first = 0.6) {
  if (!on) return { off: [...new Set([...prefs.off, layer])] }
  return { on: true, off: prefs.off.filter(item => item !== layer), ...(prefs[layer] ? {} : { [layer]: first }) }
}

/** How loud a layer plays. Under a voice, what goes on all the time steps back; a blow still lands. */
export function layerLevel(prefs, layer, reading = false) {
  if (!prefs.on || prefs.off?.includes(layer)) return 0
  return prefs[layer] * (reading && layer !== 'effects' ? UNDER_VOICE : 1)
}

/** What a weather sounds like: rain, wind, thunder now and then. Sunshine has no sound of its own. */
export function ambienceFor(weather) {
  if (weather === 'rain') return ['rain']
  if (weather === 'storm') return ['rain', 'wind', 'thunder']
  if (weather === 'snow' || weather === 'fog') return ['wind']
  return []
}

/** Whether a track is for one place, not for the story or the fights. */
export const ofPlace = track => track.use !== 'story' && track.use !== 'battle'

/**
 * The tracks to play, in the order they were uploaded: a fight's, else the place's, else the story's. A track is
 * { id, use: 'story'|'battle'|place name, shared? }. Several for one use make a playlist. For each use the card's own
 * come first: those for every card (`shared`) only where it has none.
 */
export function tracksFor(tracks, { place = '', fighting = false, same = (a, b) => a === b } = {}) {
  const pick = wanted => {
    const all = tracks.filter(wanted)
    const own = all.filter(track => !track.shared)
    return own.length ? own : all
  }
  const fight = fighting ? pick(track => track.use === 'battle') : []
  if (fight.length) return fight
  const here = place ? pick(track => ofPlace(track) && same(track.use, place)) : []
  return here.length ? here : pick(track => track.use === 'story')
}

/** The first track to play now. */
export const trackFor = (tracks, options) => tracksFor(tracks, options)[0] ?? null

/** Which of `count` tracks follows the one at `at` (-1: none yet). Shuffled, never the same one twice running. */
export function nextTrack(count, at, mode, random = Math.random) {
  if (!count) return -1
  if (mode === 'one' && at >= 0) return at
  if (mode !== 'shuffle') return (at + 1) % count
  if (count === 1) return 0
  const pick = Math.floor(random() * (at >= 0 ? count - 1 : count))
  return at >= 0 && pick >= at ? pick + 1 : pick
}

// @ts-check
// 游戏规则的音效配方: what each thing that happens sounds like, as layers of recorded sounds played together. The
// recordings are in web/sounds/ (CC0, see web/sounds/CREDITS.md), sorted into groups by what they are: `index.json`
// says which files each group has. Pure, so Node can test it; web/game-sound.js plays it. A layer whose group has no
// file is left out; a sound none of whose layers can play falls back to the one made in the page (game-sound.js
// EFFECTS), or is quiet.
//
// A layer: { group, at (seconds after the start), gain, pitch: [lowest, highest] in semitones, pan: how far it may
// wander from the middle (0–1) }.

const L = (group, { at = 0, gain = 1, pitch = [-1, 1], pan = 0.15 } = {}) => ({ group, at, gain, pitch, pan })

export const RECIPES = {
  // ── 界面
  tap: [L('ui-tap', { gain: 0.45, pitch: [-0.5, 0.5], pan: 0 })],
  dice: [L('dice', { gain: 0.9, pitch: [-0.5, 0.5], pan: 0.1 })],
  // ── 出手 (the player's or a companion's blow lands on a foe)
  hit: [L('whoosh-light', { gain: 0.5, pitch: [-2, 2] }), L('slash', { at: 0.06, gain: 0.45, pitch: [-2, 1] }), L('impact-flesh', { at: 0.07, gain: 0.95, pitch: [-2, 1] }), L('impact-blunt', { at: 0.07, gain: 0.45, pitch: [-3, 0] })],
  crit: [L('whoosh-heavy', { gain: 0.75, pitch: [-1, 1] }), L('slash', { at: 0.07, gain: 0.6, pitch: [-3, 0] }), L('impact-flesh', { at: 0.08, gain: 1, pitch: [-3, -1] }), L('impact-heavy', { at: 0.08, gain: 0.9, pitch: [-2, 0], pan: 0 }), L('impact-metal', { at: 0.09, gain: 0.45, pitch: [-1, 2] })],
  // ── 挨打 (a blow lands on the player or one of the party): heavier and lower, felt more than heard.
  hurt: [L('whoosh-light', { gain: 0.35, pitch: [-3, 0] }), L('impact-blunt', { at: 0.06, gain: 0.95, pitch: [-4, -1] }), L('impact-flesh', { at: 0.06, gain: 0.6, pitch: [-4, -2] })],
  hurtCrit: [L('whoosh-heavy', { gain: 0.6, pitch: [-3, -1] }), L('impact-heavy', { at: 0.07, gain: 1, pitch: [-3, -1], pan: 0 }), L('impact-blunt', { at: 0.07, gain: 0.8, pitch: [-5, -2] })],
  // ── 防
  block: [L('block', { gain: 0.9, pitch: [-1, 1] }), L('impact-metal', { gain: 0.35, pitch: [-2, 1] })],
  guard: [L('cloth', { gain: 0.6, pitch: [-1, 1] }), L('block', { at: 0.05, gain: 0.3, pitch: [-3, -1] })],
  dodge: [L('whoosh-light', { gain: 0.65, pitch: [1, 4], pan: 0.4 }), L('cloth', { gain: 0.4, pitch: [0, 2] })],
  // ── 招式
  // 技能特写 and a skill with a name of its own: a big draw of breath, then the burst.
  skill: [L('whoosh-heavy', { gain: 0.7, pitch: [-2, 0], pan: 0 }), L('magic-burst', { at: 0.1, gain: 0.85, pitch: [-1, 1], pan: 0 }), L('impact-heavy', { at: 0.18, gain: 0.55, pitch: [-4, -2], pan: 0 })],
  charge: [L('magic-charge', { gain: 0.8, pitch: [-1, 1], pan: 0 })],
  heal: [L('magic-heal', { gain: 0.7, pitch: [-1, 1], pan: 0.1 })],
  buff: [L('magic-buff', { gain: 0.7, pitch: [-1, 1], pan: 0.1 })],
  debuff: [L('magic-debuff', { gain: 0.7, pitch: [-1, 1] })],
  poison: [L('poison', { gain: 0.7, pitch: [-2, 1] })],
  stun: [L('impact-blunt', { gain: 0.6, pitch: [-2, 0] }), L('magic-debuff', { at: 0.05, gain: 0.5, pitch: [1, 3] })],
  down: [L('body-fall', { gain: 1, pitch: [-2, 0] }), L('impact-heavy', { at: 0.04, gain: 0.35, pitch: [-5, -3], pan: 0 })],
  // ── 缠斗
  hold: [L('cloth', { gain: 0.85, pitch: [-2, 0] }), L('grapple', { at: 0.04, gain: 0.8, pitch: [-2, 1] }), L('impact-blunt', { at: 0.05, gain: 0.45, pitch: [-4, -2] })],
  holding: [L('cloth', { gain: 0.8, pitch: [-1, 1] }), L('grapple', { at: 0.03, gain: 0.7, pitch: [-1, 1] }), L('impact-blunt', { at: 0.05, gain: 0.5, pitch: [-3, -1] })],
  holdMiss: [L('whoosh-light', { gain: 0.6, pitch: [-1, 2], pan: 0.3 }), L('cloth', { gain: 0.35, pitch: [-1, 1] })],
  free: [L('cloth', { gain: 0.8, pitch: [0, 2] }), L('whoosh-heavy', { at: 0.03, gain: 0.6, pitch: [0, 2] })],
  fall: [L('magic-debuff', { gain: 0.6, pitch: [-4, -2], pan: 0 }), L('heartbeat', { at: 0.1, gain: 0.8, pitch: [-1, 0], pan: 0 })],
  subdue: [L('body-fall', { gain: 0.8, pitch: [-1, 1] }), L('chime-good', { at: 0.25, gain: 0.5, pitch: [-2, -2], pan: 0 })],
  // ── QTE
  qteTick: [L('ui-tick', { gain: 0.5, pitch: [-0.5, 0.5], pan: 0 })],
  qteGood: [L('chime-good', { gain: 0.65, pitch: [0, 0], pan: 0 }), L('impact-blunt', { gain: 0.3, pitch: [-1, 1] })],
  qtePerfect: [L('chime-perfect', { gain: 0.75, pitch: [0, 0], pan: 0 }), L('impact-metal', { gain: 0.4, pitch: [1, 3] })],
  qteFail: [L('buzz-fail', { gain: 0.55, pitch: [0, 0], pan: 0 }), L('impact-blunt', { at: 0.04, gain: 0.55, pitch: [-4, -2] })],
  // ── 道具和别的
  item: [L('pouch', { gain: 0.7, pitch: [-1, 1] })],
  potion: [L('potion', { gain: 0.75, pitch: [-1, 1] })],
  flee: [L('whoosh-light', { gain: 0.5, pitch: [-1, 1], pan: 0.4 }), L('steps', { at: 0.08, gain: 0.7, pitch: [-1, 1], pan: 0.3 })],
  // 胜负: no tune (the player's own music is for that), a moment. Won (and 经验 coming in, a level in the visual novel):
  // a soft swell and two bright chimes at their own pitch, no blow (a heavy hit and a clang there were found harsh,
  // and the chimes pitched down sounded eerie); lost: sinking.
  win: [L('magic-heal', { gain: 0.5, pitch: [0, 0], pan: 0 }), L('chime-good', { at: 0.1, gain: 0.4, pitch: [0, 0], pan: 0 }), L('chime-perfect', { at: 0.34, gain: 0.32, pitch: [0, 0], pan: 0 })],
  lose: [L('impact-heavy', { gain: 0.8, pitch: [-7, -6], pan: 0 }), L('magic-debuff', { at: 0.15, gain: 0.6, pitch: [-5, -4], pan: 0 }), L('heartbeat', { at: 0.5, gain: 0.7, pitch: [-2, -2], pan: 0 })],
}

// Where a sound with no recordings yet goes instead, among those made in the page (game-sound.js EFFECTS).
export const SYNTH_FALLBACK = {
  tap: 'tap', dice: 'dice', hit: 'hit', crit: 'crit', hurt: 'hit', hurtCrit: 'crit', block: 'hit', guard: 'tap', skill: 'crit', heal: 'heal', buff: 'heal',
  qteTick: 'tap', qteGood: 'heal', qtePerfect: 'heal', qteFail: 'hit', hold: 'hit', holding: 'hit', subdue: 'win', down: 'hit', win: 'win', lose: 'lose', potion: 'heal',
}

// What pushes the weather and the music back for a moment, and how far (0–1) for how long (seconds).
export const DUCKS = { crit: [0.45, 0.9], hurtCrit: [0.45, 0.9], skill: [0.3, 1.4], hold: [0.4, 1.2], fall: [0.2, 2.5], win: [0.35, 2.5], lose: [0.35, 2.5] }

export const groupsOf = name => [...new Set((RECIPES[name] ?? []).map(layer => layer.group))]

/** Every group any recipe uses. */
export const ALL_GROUPS = [...new Set(Object.values(RECIPES).flat().map(layer => layer.group))]

/**
 * Which of a group's files to play: any but the one played last, so the same blow never sounds twice running.
 * @param last - the index played last time (-1: none).
 */
export function pickIndex(count, last = -1, random = Math.random) {
  if (count <= 0) return -1
  if (count === 1) return 0
  const pick = Math.floor(random() * (last >= 0 && last < count ? count - 1 : count))
  return last >= 0 && last < count && pick >= last ? pick + 1 : pick
}

/** How much faster a layer plays, for a pitch somewhere in its range (semitones). */
export const rateFor = ([low, high], random = Math.random) => 2 ** ((low + (high - low) * random()) / 12)

/**
 * The layers of a sound that can play with the files there are: each with the file to play, how fast, how loud,
 * where. → [] when none can.
 * @param have - { group: [file, …] } as index.json says.
 * @param last - { group: index played last }, updated.
 */
export function layersFor(name, have, last = {}, random = Math.random) {
  const out = []
  for (const layer of RECIPES[name] ?? []) {
    const files = have?.[layer.group] ?? []
    const index = pickIndex(files.length, last[layer.group] ?? -1, random)
    if (index < 0) continue
    last[layer.group] = index
    out.push({
      group: layer.group,
      file: files[index],
      at: layer.at,
      rate: rateFor(layer.pitch, random),
      // A little louder or softer each time, as no two blows are the same.
      gain: layer.gain * (0.85 + 0.3 * random()),
      pan: (random() * 2 - 1) * layer.pan,
    })
  }
  return out
}

/** The kept list of groups and their files, as index.json is read: anything odd left out. */
export function cleanIndex(value) {
  const groups = value?.groups && typeof value.groups === 'object' ? value.groups : {}
  const out = {}
  for (const [group, files] of Object.entries(groups)) {
    if (!/^[a-z][a-z-]{1,30}$/.test(group) || !Array.isArray(files)) continue
    const kept = files.filter(file => typeof file === 'string' && /^[a-z0-9-]+\.(mp3|m4a|ogg)$/.test(file)).slice(0, 24)
    if (kept.length) out[group] = kept
  }
  return out
}

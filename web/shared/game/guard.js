// @ts-check
// 护体、劲路、压制技和领悟 (plans/38): the data of the rules a fight with 擒技 plays by, and what a card may write of
// them, as kept. No fight runs here: battle.js plays them. Runs on old WebViews too.
//
// A foe has a 护体 in front of its life (two 层 for a 首领): a blow on it takes life at a share only and wears the 护体
// down by how its 劲路 stands to the 护体's kind. Worn through, the foe 破防: it staggers, and the player may 压制 it
// with one of the two 压制技 they carry. 压制 is a lasting state: the foe takes more, the 压制技 adds its own, and the
// foe's 回气 rises each round until it is free again. Who breaks free of a foe's 擒技 well enough, often enough, comes to
// know it (领悟): at so many points it is theirs to turn back on others (以彼之道).

/** 劲路: how a blow comes. 真劲 goes past any 护体 to the life and does nothing to the 护体 itself. */
export const FORCES = ['外劲', '内劲', '点穴', '破法', '心法', '真劲']
export const TRUE_FORCE = '真劲'
const PLAIN_FORCE = '外劲'
/**
 * The four 护体: the 劲路 that cracks each (×2 on it) and those it stands up to (×0.5). A card may change these or add
 * its own (a 题材 with 护盾 and 装甲): `guards` in its rule book.
 */
export const GUARDS = {
  罡气: { weak: ['内劲'], strong: ['外劲'] },
  真气: { weak: ['点穴'], strong: ['内劲'] },
  灵光: { weak: ['破法'], strong: ['点穴'] },
  心防: { weak: ['心法'], strong: ['外劲'] },
}
export const GUARD_IDS = Object.keys(GUARDS)
// What a blow's 劲路 does to a 护体: cracks it, is turned by it, or is neither; 真劲 does nothing to it.
export const FORCE_X = { crack: 2, blunt: 0.5, '': 1, true: 0 }
const MAX_GUARD_NAME = 6
const MAX_GUARDS = 8
const MAX_TELL = 24
const MAX_MOVE = 12

// A skill's 劲路 by its name, for one the card does not set; nothing found is 外劲.
/** @type {[RegExp, string][]} */
const FORCE_WORDS = [
  [/[魅媚幻惑琴笛箫]|音波|心法|摄魂|迷魂|歌声/, '心法'],
  [/[点指穴]|截脉/, '点穴'],
  [/[符雷咒]|法术|法诀|破法|剑气|破魔|驱邪/, '破法'],
  [/[掌震透]|内劲|内力|功力/, '内劲'],
]
/** A skill's 劲路 by its name. */
export const forceOf = name => FORCE_WORDS.find(([word]) => word.test(String(name ?? '')))?.[1] ?? PLAIN_FORCE
export const cleanForce = value => (FORCES.includes(value) ? value : '')

/** 劲路 the card set for its skills: { name: force }; `攻击` is the player's plain attack. */
export function cleanSkillAs(value, limit) {
  const out = {}
  if (!isRecord(value)) return out
  for (const [name, force] of Object.entries(value).slice(0, limit)) if (name.trim() && cleanForce(force)) out[name.trim().slice(0, 40)] = force
  return out
}

/** A card's own 护体 table, as kept: { name: { weak: [forces], strong: [forces] } } (in place of, or beside, the four). */
export function cleanGuardTable(value) {
  const out = {}
  if (!isRecord(value)) return out
  const forces = list => [...new Set((Array.isArray(list) ? list : [list]).filter(item => cleanForce(item) && item !== TRUE_FORCE))]
  for (const [name, rule] of Object.entries(value).slice(0, MAX_GUARDS)) {
    const id = name.trim().slice(0, MAX_GUARD_NAME)
    if (!id || !isRecord(rule)) continue
    out[id] = { weak: forces(rule.weak), strong: forces(rule.strong).filter(item => !forces(rule.weak).includes(item)) }
  }
  return out
}

/** The 护体 a fight knows: the four, and the card's own over them. */
export const guardTable = own => ({ ...GUARDS, ...(own ?? {}) })

/** How a blow's 劲路 stands to a 护体: 'crack' (克), 'blunt' (被克), 'true' (真劲) or ''. */
export function forceEdge(table, force, type) {
  if (force === TRUE_FORCE) return 'true'
  const rule = (table ?? GUARDS)[type]
  if (!rule || !force) return ''
  return rule.weak.includes(force) ? 'crack' : rule.strong.includes(force) ? 'blunt' : ''
}

// ─── A foe's 护体 ───────────────────────────────────────────────────────
// So much of its life, by tier, for each 层 (a 首领 has two unless the card says one); a 喽啰 has none.
export const GUARD_SIZE = { minion: 0, normal: 0.3, elite: 0.35, boss: 0.3 }
export const GUARD_LAYERS = { minion: 0, normal: 1, elite: 1, boss: 2 }
// The 护体 a foe the card did not give one has, by the 擒技 it has; none at all is 罡气.
const GUARD_BY_HOLD = { charm: '心防', bind: '罡气', pin: '罡气', drain: '真气', seal: '真气' }
const INNER = { 罡气: '真气', 真气: '罡气', 灵光: '真气', 心防: '真气' }

/**
 * A foe's 护体 as the card wrote it: null (not said: the tier's own), false (none) or [{ type, size? }], two at most.
 * `{ type, size }` alone is one 层.
 */
export function cleanGuard(value) {
  if (value === false || value === 'none') return false
  const list = Array.isArray(value) ? value : isRecord(value) ? [value] : typeof value === 'string' && value.trim() ? [{ type: value }] : []
  const out = []
  for (const item of list) {
    const type = typeof item === 'string' ? item.trim().slice(0, MAX_GUARD_NAME) : isRecord(item) && typeof item.type === 'string' ? item.type.trim().slice(0, MAX_GUARD_NAME) : ''
    if (!type) continue
    const size = isRecord(item) ? Number(item.size) : NaN
    out.push({ type, ...(Number.isFinite(size) && size > 0 ? { size: Math.round(Math.min(1, Math.max(0.05, size)) * 100) / 100 } : {}) })
    if (out.length === 2) break
  }
  return out.length ? out : null
}

/**
 * The 层 of a foe's 护体 in a fight: [{ type, size }] from what the card wrote, else by its tier and its 擒技. A 喽啰
 * has none whatever the card says; a tier with one 层 keeps only the first.
 */
export function guardLayersOf(foe) {
  const most = GUARD_LAYERS[foe.tier] ?? 0
  if (!most || foe.guard === false) return []
  const written = Array.isArray(foe.guard) ? foe.guard : null
  if (written) return written.slice(0, most).map(item => ({ type: item.type, size: item.size ?? GUARD_SIZE[foe.tier] }))
  const outer = GUARD_BY_HOLD[foe.holds?.[0]?.kind] ?? '罡气'
  return [outer, INNER[outer] ?? '真气'].slice(0, most).map(type => ({ type, size: GUARD_SIZE[foe.tier] }))
}

// ─── 擒技 written more fully ─────────────────────────────────────────────
/**
 * What each 层 of a foe's 擒技 does beyond its words, as kept: [null | { foe?, moves?, drain? }] for the three 层.
 * `foe`: what it becomes there (crit: its next blow is sure to be a 暴击; attack: it deals so much more for the rest of
 * the fight; guard: its 护体 back to so much of what it was). `moves`: the moves it makes there. `drain`: what the 层
 * takes from the player in place of the usual (energy, life, weak: shares).
 */
export function cleanLayers(stages) {
  const out = (Array.isArray(stages) ? stages : []).slice(0, 3).map(stage => {
    if (!isRecord(stage)) return null
    const foe = isRecord(stage.foe) ? stage.foe : {}
    const share = (value, most) => (Number.isFinite(Number(value)) && Number(value) > 0 ? Math.round(Math.min(most, Number(value)) * 100) / 100 : undefined)
    const kept = {
      ...(foe.crit === 1 || foe.crit === true ? { crit: true } : {}),
      ...(share(foe.attack, 1) !== undefined ? { attack: share(foe.attack, 1) } : {}),
      ...(share(foe.guard, 1) !== undefined ? { guard: share(foe.guard, 1) } : {}),
    }
    const moves = (Array.isArray(stage.moves) ? stage.moves : []).filter(move => typeof move === 'string' && move.trim()).map(move => move.trim().slice(0, MAX_MOVE)).slice(0, 3)
    const drain = isRecord(stage.drain) ? Object.fromEntries(['energy', 'life', 'weak'].map(key => [key, share(stage.drain[key], 0.5)]).filter(([, value]) => value !== undefined)) : {}
    const layer = { ...(Object.keys(kept).length ? { foe: kept } : {}), ...(moves.length ? { moves } : {}), ...(Object.keys(drain).length ? { drain } : {}) }
    return Object.keys(layer).length ? layer : null
  })
  return out.some(Boolean) ? out : []
}

/** A 擒技's 起手 as written (what the screen and the story show the round before it comes), or ''. */
export const cleanTell = value => (typeof value === 'string' ? value.trim().slice(0, MAX_TELL) : '')

// ─── 压制技 ──────────────────────────────────────────────────────────────
/**
 * What a 压制技 does while the foe is held, 层 by 层, and when it is 降服. Built in: a card picks one, it writes no code.
 * weaken 卸力 (it deals less), disarm 缴械 (no 蓄力, then no 招式效果, then less), bind 缠缚 (it acts every other round,
 * then not at all), sealMoves 封穴 (its 擒技, then its 蓄力, then its 招式效果, sealed for the rest of the fight), drain
 * 采补 (energy back to the player each round), turn 倒戈 (its blows may land on its own side), counter 剑架 (striking the
 * player is struck back), mirror 以彼之道 (what the 擒技 it was learned from does).
 */
export const PIN_EFFECTS = ['weaken', 'disarm', 'bind', 'sealMoves', 'drain', 'turn', 'counter', 'mirror']
// A 擒技 turned back on another does what a 压制技 of its kind does.
export const KIND_EFFECT = { pin: 'weaken', bind: 'bind', seal: 'sealMoves', drain: 'drain', charm: 'turn' }
export const MAX_PINNED = 2
export const MIRROR = '以彼之道'
/** The one every player has where the card gives none: a 压制 in its plainest form. */
export const PLAIN_PIN = '擒拿手'
// With adult content off, the words a 压制技 of these names goes by.
const PLAIN_PIN_NAMES = { 狐媚: '惑心', 媚术: '惑心', 魅惑: '惑心', 反采之术: '吸功', 采补: '吸功', 采补之术: '吸功' }

/** A 压制技 as kept: { kind, qte, effect, cg?, plain? } (its name is the skill's). */
export function cleanPin(value, { kinds, qtes }) {
  const item = isRecord(value) ? value : {}
  const kind = kinds.includes(item.kind) ? item.kind : 'pin'
  const effect = PIN_EFFECTS.includes(item.effect) ? item.effect : KIND_EFFECT[kind]
  const word = (text, most) => (typeof text === 'string' ? text.trim().slice(0, most) : '')
  return { kind, qte: qtes.includes(item.qte) ? item.qte : null, effect, ...(word(item.cg, 40) ? { cg: word(item.cg, 40) } : {}), ...(word(item.plain, 12) ? { plain: word(item.plain, 12) } : {}) }
}

/** What a 压制技 is called on the screen: with adult content off, its plain words. */
export const pinShown = (pin, plain = false) => (plain ? pin.plain || PLAIN_PIN_NAMES[pin.name] || pin.name : pin.name)

// ─── 领悟 ────────────────────────────────────────────────────────────────
/** Points a 擒技 needs to be known (以彼之道), and what each way of coming to know it is worth. */
export const INSIGHT_NEEDS = 10
export const INSIGHT = { escape: 1, perfect: 3, subdue: 4 }

/** 领悟 as kept: { 擒技名: points }, none past what is needed. */
export function cleanInsight(value) {
  const out = {}
  if (!isRecord(value)) return out
  for (const [name, points] of Object.entries(value).slice(0, 40)) {
    const kept = Math.round(Number(points))
    if (name.trim() && Number.isFinite(kept) && kept > 0) out[name.trim().slice(0, 12)] = Math.min(INSIGHT_NEEDS, kept)
  }
  return out
}

/** 领悟 with more points: { insight, learned: [names come to be known now] }. */
export function insightAdded(insight, gains) {
  const out = { ...(insight ?? {}) }
  const learned = []
  for (const [name, points] of Object.entries(gains ?? {})) {
    if (!points) continue
    const before = out[name] ?? 0
    out[name] = Math.max(0, Math.min(INSIGHT_NEEDS, before + points))
    if (before < INSIGHT_NEEDS && out[name] >= INSIGHT_NEEDS) learned.push(name)
    if (!out[name]) delete out[name]
  }
  return { insight: out, learned }
}

/** The name of the 以彼之道 of a 擒技. */
export const mirrorName = hold => `${MIRROR}·${hold}`

function isRecord(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

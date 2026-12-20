// 战斗: the rules of a fight, with no screen and no model. A fight is its setup and the actions taken, played through
// `step`: the same setup and actions always come to the same thing, so nothing but those needs keeping. Numbers are
// relative: a foe's life is so many of the player's blows, its damage a share of the most life of whoever it strikes,
// so a card that counts life in hundreds and one that counts in thousands fight the same. Runs on old WebViews too.
//
// 队伍: the player may stand with up to three others (setup.allies), each with their own attributes, life, energy and
// skills. A round is then as in RPG Maker: every one of the party who can still act is given a command, and then all,
// foes too, act in the order of their speed. A fight of the player alone keeps the order it always had (the player,
// then the foes in turn) and rolls nothing more, so its dice, and so its outcomes, are what they were.
import { absorb, afterAttack, beginPair, endPair, offeredPair, pairedHit } from './resonance-round.js'
import { chanceOf, judge, marredBy, modifierOf, randomFrom, seedOf, worstAil } from './dice.js'
import { FORCE_X, KIND_EFFECT, TRUE_FORCE, cleanLayers, cleanTell, forceEdge, forceOf, guardLayersOf, guardTable } from './guard.js'

/** How tough a foe is. `hits`: plain blows to bring it down. `damage`: percent of the most life of whom it strikes. */
export const TIERS = {
  minion: { hits: 2, damage: 7, points: 1, flee: 8, speed: 0 },
  normal: { hits: 3, damage: 12, points: 2, flee: 10, speed: 1 },
  elite: { hits: 5, damage: 16, points: 4, flee: 14, speed: 2, charges: true },
  boss: { hits: 8, damage: 18, points: 8, flee: null, speed: 3, charges: true, rages: true },
}
const TIER_ORDER = ['minion', 'normal', 'elite', 'boss']
// A foe's level, from the player's: only words, as a fight's numbers are relative anyway.
const LEVEL_OFFSET = { minion: -1, normal: 0, elite: 2, boss: 5 }
// How a foe stands to the player (rank.js): what it can take and deals, how much harder it is to get away from, the level shown for it, what it is worth.
const GAPS = {
  [-2]: { life: 0.6, damage: 0.5, flee: -2, level: -4, reward: 0.25 },
  [-1]: { life: 0.8, damage: 0.75, flee: 0, level: -2, reward: 0.5 },
  0: { life: 1, damage: 1, flee: 0, level: 0, reward: 1 },
  1: { life: 1.4, damage: 1.3, flee: 1, level: 2, reward: 1.5 },
  2: { life: 2.4, damage: 2.1, flee: 4, level: 5, reward: 2.5, shock: 5 },
  3: { life: 6, damage: 4, flee: 8, level: 12, reward: 4, shock: 12 },
}
/**
 * A foe that stands at a level of its own (`fine`, encounter.js peerStrength, plans/65) may stand between two of GAPS:
 * what it takes and deals, its reward and how hard it is to get away from, taken that far from the one to the next, so
 * that a level more or less is a little more or less, never a step to another kind of foe.
 */
function between(fine) {
  const at = Math.max(-2, Math.min(3, fine)), low = Math.floor(at), high = Math.ceil(at)
  if (low === high) return GAPS[low]
  const part = at - low, a = GAPS[low], b = GAPS[high]
  const times = (x, y) => x * (y / x) ** part, plus = (x = 0, y = 0) => x + (y - x) * part
  return { life: times(a.life, b.life), damage: times(a.damage, b.damage), flee: plus(a.flee, b.flee), level: plus(a.level, b.level), reward: times(a.reward, b.reward), ...(a.shock || b.shock ? { shock: plus(a.shock, b.shock) } : {}) }
}
const gapOf = foe => (Number.isFinite(foe.fine) ? between(foe.fine) : GAPS[foe.gap ?? 0] ?? GAPS[0])

/** The level of a foe said only to stand so to the player: what the panel in front of a fight shows. */
export const levelBeside = (foe, level) => Math.max(1, level + LEVEL_OFFSET[foe.tier] + gapOf(foe).level)

/** What beating a foe is worth, for how it stands to the player: there is nothing to be had from those far below. */
export const rewardOf = foe => gapOf(foe).reward

/** What facing a foe does to the mind, on a card that counts it: what is far beyond the player is more than a fight. */
export const shockOf = foe => gapOf(foe).shock ?? 0
// Getting up from a lost fight, once: this much of the most life.
const RALLY_LIFE = 0.4
const MAX_FOES = 4
/** The most who stand on the player's side: the player and three. */
export const MAX_PARTY = 4
const BUDGET = 10
// More foes, or tougher ones, for each one more who stands with the player.
const BUDGET_PER_MEMBER = 5
const BLOW = 10
const CRIT_CHANCE = 0.1
const CRIT = 1.5
const CHARGE_CHANCE = 0.3
const RAGE = 1.3
const GUARD = 0.5
const GUARD_ENERGY = 0.05
const BOOST = 1.3
const BOOST_ROUNDS = 3
const POISON_ROUNDS = 3
const POISON = 0.4
const STUN_CHANCE = 0.5
const ARMOUR = 0.04
const MANY_TOUGH = 0.75
const MANY_SHARE = 0.35
const DIFFICULTY = { easy: 0.8, normal: 1, hard: 1.2 }
// How much a foe can take, on top of how hard it hits.
const TOUGHNESS = { easy: 0.85, normal: 1, hard: 1.2 }
const MAX_ROUNDS = 60
// What a party of so many does to the foes (index: how many stand on the player's side), worked out by `simulate`
// so that a fight is about as hard with four as with one: see plans/13.
const PARTY_LIFE = [1, 1, 1.85, 2.75, 3.7]
// How many times a foe acts in a round, on average: its blows stay the size they are, there are more of them.
const PARTY_PACE = [1, 1, 1.75, 2.5, 3.25]
// A foe that stands alone gets this share of the more: a party falls on it from every side, but each of its blows is bigger.
const LONE_PACE = 0.75
// How far speed is rolled about a unit's own: a d4.
const SPEED_SPREAD = 4
// A guard draws blows: twice as likely to be the one struck.
const GUARD_DRAW = 2
// What one brought back up in a fight gets: a share of the most life.
const REVIVE_LIFE = 0.25

/** What a skill does: how hard, at whom, and how much of the most energy it takes. */
export const SKILLS = {
  strike: { power: 1.8, cost: 0.33, target: 'one' },
  sweep: { power: 0.9, cost: 0.33, target: 'all' },
  flurry: { power: 0.9, hits: 2, cost: 0.25, target: 'one' },
  poison: { power: 0.8, cost: 0.25, target: 'one', status: 'poison' },
  stun: { power: 0.8, cost: 0.33, target: 'one', status: 'stun' },
  heal: { heal: 0.3, cost: 0.33, target: 'self' },
  boost: { cost: 0.25, target: 'self', status: 'boost' },
  // 技能效果 (plans/17): more of what a skill can be. None of these is guessed from a name: a card sets them.
  finish: { power: 1.3, cost: 0.25, target: 'one', finish: 2 },
  mend: { heal: 0.18, cost: 0.4, target: 'party' },
  // 众盾: a ward over everyone on the player's side.
  shelter: { ward: 0.2, cost: 0.45, target: 'party', hand: true },
  ward: { ward: 0.3, cost: 0.2, target: 'self' },
  rally: { cost: 0.25, target: 'party', status: 'rally' },
  taunt: { cost: 0.25, target: 'self', status: 'taunt' },
  // 自由技能 (plans/26): kinds a card's author picks by hand (`hand`); a model that writes a card is not offered them.
  // 格挡: a share of the most life taken off blows, until its holder next acts (or the round after this one is over).
  block: { block: 0.45, cost: 0.2, target: 'self', friend: true, hand: true },
  // 虚化: so many blows pass through them, for so many rounds; at less than a sure chance it is a 闪避.
  phase: { count: 2, rounds: 2, chance: 1, cost: 0.4, target: 'self', friend: true, hand: true },
  // 反击: for so many rounds, a foe that strikes them is struck back, a blow this many times a plain one.
  counter: { counter: 1, rounds: 3, cost: 0.33, target: 'self', hand: true },
  // 荆棘: for so many rounds, a foe that strikes them takes this share of a plain blow.
  thorns: { thorns: 0.8, rounds: 3, cost: 0.25, target: 'self', hand: true },
  // 力量: what they deal is this share more for the rest of the fight, each use on top of the last.
  might: { might: 0.25, cost: 0.33, target: 'self', hand: true },
  // 蓄力: this round spent making ready; the blow lands on their next action.
  windup: { power: 3.6, cost: 0.33, target: 'one', windup: true, hand: true },
  // 擒技 (plans/29): drags the foe into a 缠斗, no blow of its own. Only the player's: one of the party who has it strikes plainly.
  hold: { cost: 0.33, target: 'one', hold: true, hand: true },
}

/**
 * 自定义数值: what a card's author may set of a skill's own numbers, by the kind of skill. `power` how hard (a plain
 * blow is 1; for 反击 the blow struck back), `amount` how much (a share of the most life healed, warded or 格挡; of a
 * plain blow for 荆棘; of what is dealt for 力量, 蓄势 and 鼓舞), `rounds`, and for 虚化 `count` and `chance`.
 * Whatever is set stands as it is: the budget that keeps a model's skills in bounds is not the author's.
 */
export const TUNE_RANGES = { power: [0, 20], amount: [0, 5], rounds: [1, 9], count: [1, 9], chance: [0.01, 1] }
const WHOLE = new Set(['rounds', 'count'])
// What a skill may be set to cost, in the card's own energy (or life), and its 倍率 at most.
export const MAX_SET_COST = 9999
export const MAX_LEVELS = 4
const LEVEL_X = [0.1, 10]
const AMOUNT_OF = ['heal', 'ward', 'block', 'thorns', 'might']
// 蓄势 and 鼓舞 as numbers: what they add to what is dealt.
const LIFTS = { boost: Math.round((BOOST - 1) * 100) / 100, rally: 0.2 }
const ROUNDS_OF = new Set(['ward', 'shelter', 'boost', 'rally', 'taunt', 'phase', 'counter', 'thorns'])

/** What of a skill's numbers can be set for a kind, in the order the page asks for them. */
export function tuneFieldsOf(kind) {
  const rule = SKILLS[kind]
  if (!rule) return []
  return [
    rule.power || rule.counter ? 'power' : '',
    AMOUNT_OF.some(key => rule[key]) || LIFTS[kind] ? 'amount' : '',
    ROUNDS_OF.has(kind) ? 'rounds' : '',
    kind === 'phase' ? 'count' : '',
    kind === 'phase' ? 'chance' : '',
  ].filter(Boolean)
}

/** Whether a skill of a kind can be used at more than one 倍率: one with a blow, a heal, a ward or a 格挡. */
export const levelsFit = kind => Boolean(SKILLS[kind] && (SKILLS[kind].power || SKILLS[kind].heal || SKILLS[kind].ward || SKILLS[kind].block))

/** What a skill of a kind does by default, in the fields an author may set: what the page shows before any is. */
export function tuneDefaults(kind) {
  const rule = SKILLS[kind]
  if (!rule) return {}
  const out = {}
  for (const field of tuneFieldsOf(kind)) {
    if (field === 'power') out.power = rule.power ?? rule.counter
    else if (field === 'amount') out.amount = LIFTS[kind] ?? rule[AMOUNT_OF.find(key => rule[key])]
    else if (field === 'rounds') out.rounds = rule.rounds ?? (kind === 'boost' || kind === 'rally' ? BOOST_ROUNDS : STATUS_ROUNDS)
    else out[field] = rule[field]
  }
  return out
}

const numberIn = (value, [low, high], whole = false) => {
  const number = Number(value)
  if (value === null || value === '' || typeof value === 'boolean' || !Number.isFinite(number)) return undefined
  const kept = Math.min(high, Math.max(low, number))
  return whole ? Math.round(kept) : Math.round(kept * 1000) / 1000
}

/**
 * A skill's own numbers as kept, or null for none: { power?, amount?, rounds?, count?, chance?, cost?, pay?, levels? }.
 * `cost`: what it takes, in the card's energy (or life, with `pay: 'life'`), in place of a share of the most there is.
 * `levels`: 倍率, two to four of { x, cost? }: what it does is so many times as much, at its own cost.
 */
export function cleanTune(value, kind) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || !SKILLS[kind]) return null
  const out = {}
  for (const field of tuneFieldsOf(kind)) {
    const kept = numberIn(value[field], TUNE_RANGES[field], WHOLE.has(field))
    if (kept !== undefined) out[field] = kept
  }
  const cost = numberIn(value.cost, [0, MAX_SET_COST], true)
  if (cost !== undefined) out.cost = cost
  if (value.pay === 'life') out.pay = 'life'
  if (levelsFit(kind) && Array.isArray(value.levels)) {
    const levels = value.levels.filter(level => level && typeof level === 'object').map(level => {
      const x = numberIn(level.x, LEVEL_X)
      const price = numberIn(level.cost, [0, MAX_SET_COST], true)
      return x === undefined ? null : { x, ...(price === undefined ? {} : { cost: price }) }
    }).filter(Boolean).slice(0, MAX_LEVELS)
    if (levels.length >= 2) out.levels = levels
  }
  return Object.keys(out).length ? out : null
}

/** What a skill does with its own numbers in place of its kind's: the kind's rule itself, for one with none set. */
export function ruleOf(skill) {
  const rule = SKILLS[skill.kind]
  const tune = skill.tune
  if (!tune) return rule
  const out = { ...rule }
  if (tune.power !== undefined) out[rule.power ? 'power' : 'counter'] = tune.power
  if (tune.amount !== undefined) {
    const key = AMOUNT_OF.find(item => rule[item])
    if (key) out[key] = tune.amount
    else out.lift = tune.amount
  }
  for (const field of ['rounds', 'count', 'chance']) if (tune[field] !== undefined) out[field] = tune[field]
  return out
}

/** 倍率: how many times as much a skill does at a level of its own (0, the first, for one with none). */
export const levelX = (skill, level = 0) => skill.tune?.levels?.[level]?.x ?? 1
// A skill whose author set how hard or how much: what its adds would take from it is not taken.
const setByHand = skill => Boolean(skill.tune && (skill.tune.power !== undefined || skill.tune.amount !== undefined))

/**
 * 附加: what a skill does on top of what its kind does, each in three sizes. `on`: what kind of skill can carry it
 * ('blow' one that strikes, 'care' one that mends or wards, 'any'). `minus`: a price paid, which gives points back.
 * A skill's adds come to `ADD_BUDGET` points at most, and each point takes a little from what the skill itself does:
 * one that does more things does each of them less.
 */
export const ADD_SIZES = ['small', 'medium', 'large']
export const SKILL_ADDS = {
  poison: { sizes: [0.12, 0.22, 0.32], on: 'blow' },
  stun: { sizes: [0.3, 0.5, 0.7], on: 'blow' },
  weaken: { sizes: [0.06, 0.12, 0.18], on: 'blow' },
  expose: { sizes: [0.06, 0.12, 0.18], on: 'blow' },
  slow: { sizes: [0.12, 0.2, 0.28], on: 'blow' },
  leech: { sizes: [0.2, 0.35, 0.5], on: 'blow' },
  surge: { sizes: [0.07, 0.12, 0.18], on: 'blow' },
  cleanse: { cost: 1, on: 'care' },
  recoil: { sizes: [0.03, 0.05, 0.08], on: 'any', minus: true },
  // 自由技能 (plans/26), picked by hand: 打断 a foe's 蓄力; 封印 it for so many rounds (no 蓄力, its blows leave nothing);
  // 多段 so many blows, each its share of the whole and a little more; 暴击 this much likelier; 处决 a chance to end a
  // foe that is not a 首领, below a share of its life; 先手 first in the next round (a party's; alone one is first anyway).
  interrupt: { cost: 1, on: 'blow', hand: true },
  seal: { sizes: [1, 2, 3], on: 'blow', hand: true },
  multi: { sizes: [2, 3, 4], on: 'blow', hand: true },
  crit: { sizes: [0.25, 0.5, 1], on: 'blow', hand: true },
  execute: { sizes: [0.2, 0.35, 0.5], on: 'blow', hand: true },
  first: { cost: 1, on: 'any', hand: true },
}
export const SKILL_ADD_IDS = Object.keys(SKILL_ADDS)
/** The most adds of the sizes a model writes; an author who sets their numbers may have one more. */
export const MAX_ADDS = 2
export const MAX_ALL_ADDS = 3
export const ADD_BUDGET = 3
/**
 * 自定义数值 of an add: `value` in place of its size (a share, a chance, or for 封印 and 多段 a count), and `rounds` for
 * those that last, `below` for 处决. An add with a value set is the author's: it is not counted against the budget.
 */
export const ADD_RANGES = { poison: [0, 5], stun: [0, 1], weaken: [0, 0.9], expose: [0, 3], slow: [0, 1], leech: [0, 2], surge: [0, 1], recoil: [0, 0.9], seal: [1, 9], multi: [2, 9], crit: [0, 1], execute: [0, 1] }
export const ADD_LASTING = new Set(['poison', 'weaken', 'expose', 'slow'])
const ADD_WHOLE = new Set(['seal', 'multi'])
// 处决: below this share of its life, unless said.
export const EXECUTE_BELOW = 0.25
// 多段: each of the blows is its share of the whole, and this much more for each past the first.
const MULTI_MORE = 0.1
// What each point of adds takes from what the skill itself does (its blow, its heal, its ward).
const ADD_WEIGHT = 0.05
// How long what a skill leaves on someone lasts, in rounds.
const STATUS_ROUNDS = 3
// 斩杀 does its more to a foe below this share of its life.
const FINISH_AT = 0.4
// 鼓舞 is 蓄势 for everyone, and less of it.
const RALLY = 1.2
// 挑衅: so much likelier to be the one struck, and so much less of each blow taken.
const TAUNT_DRAW = 4
const TAUNT_GUARD = 0.25
// A 首领 is harder to stop: an add's chance to stun it is this much of what it is.
const BOSS_STUN = 0.5

/** What an add comes to: the value its author set, else what its size is. */
export const addSize = add => add.value ?? SKILL_ADDS[add.id].sizes?.[ADD_SIZES.indexOf(add.size)] ?? 0
/** What is left of a skill's own doing for the adds it carries. */
const addWeight = adds => 1 - ADD_WEIGHT * Math.max(0, addPoints(adds))
const addCost = add => {
  if (add.value !== undefined) return 0
  const rule = SKILL_ADDS[add.id]
  const own = rule.sizes ? ADD_SIZES.indexOf(add.size) + 1 : rule.cost
  return rule.minus ? -own / 2 : own
}

/** What a skill's adds come to, in points: what they give less half of what they cost. */
export const addPoints = adds => (adds ?? []).reduce((sum, add) => sum + addCost(add), 0)

/** Whether a skill of a kind can carry an add. */
export function addFits(kind, id) {
  const rule = SKILLS[kind]
  const add = SKILL_ADDS[id]
  if (!rule || !add) return false
  if (add.on === 'blow') return Boolean(rule.power) && rule.status !== id
  if (add.on === 'care') return Boolean(rule.heal || rule.ward)
  return true
}

/**
 * A skill's adds as kept: [{ id, size? }], those the rules know and its kind can carry, no two the same, two at most,
 * the last made smaller and then dropped while they come to more than the budget. A price alone is no add.
 */
export function cleanAdds(value, kind) {
  const out = []
  for (const item of Array.isArray(value) ? value : []) {
    if (!item || typeof item !== 'object' || !addFits(kind, item.id) || out.some(other => other.id === item.id)) continue
    const rule = SKILL_ADDS[item.id]
    // 自定义数值: what its author set, within what it can be.
    const set = rule.sizes ? numberIn(item.value, ADD_RANGES[item.id], ADD_WHOLE.has(item.id)) : undefined
    const rounds = set !== undefined && ADD_LASTING.has(item.id) ? numberIn(item.rounds, TUNE_RANGES.rounds, true) : undefined
    const below = set !== undefined && item.id === 'execute' ? numberIn(item.below, [0.05, 0.9]) : undefined
    // Of those of a size, two at most, as a model writes them.
    if (set === undefined && out.filter(add => add.value === undefined).length === MAX_ADDS) continue
    out.push({ id: item.id, ...(rule.sizes ? { size: ADD_SIZES.includes(item.size) ? item.size : 'medium' } : {}), ...(set === undefined ? {} : { value: set }), ...(rounds === undefined ? {} : { rounds }), ...(below === undefined ? {} : { below }) })
    if (out.length === MAX_ALL_ADDS) break
  }
  while (out.length && addPoints(out) > ADD_BUDGET) {
    const last = out.findLast(add => !SKILL_ADDS[add.id].minus && add.value === undefined)
    const at = ADD_SIZES.indexOf(last.size)
    if (at > 0) last.size = ADD_SIZES[at - 1]
    else out.splice(out.indexOf(last), 1)
  }
  return out.some(add => !SKILL_ADDS[add.id].minus) ? out : []
}

/**
 * 敌人的招式效果: what the blows of a foe leave behind, for a 精英 (one of them) or a 首领 (two). A card's bestiary
 * says which (sheet.js cleanFoes); how much each is worth is set here, as with a skill's adds. They land on whom the
 * foe strikes: 持续伤害 (a share of their life each round), 削弱 (they deal less), 破绽 (they take more), 眩晕 (a
 * chance they lose their next action), 吸取 (the foe mends by a share of what it dealt). A foe that does more with
 * its blows strikes a little less hard, a point at a time, as a skill does.
 */
export const FOE_ADDS = {
  poison: { sizes: [0.02, 0.035, 0.05] },
  weaken: { sizes: [0.05, 0.1, 0.15] },
  expose: { sizes: [0.08, 0.15, 0.22] },
  stun: { sizes: [0.06, 0.11, 0.16] },
  leech: { sizes: [0.04, 0.07, 0.1] },
}
export const FOE_ADD_IDS = Object.keys(FOE_ADDS)
/** How many a foe of a tier may have, and what they may come to in points; the lesser tiers have none. */
export const FOE_ADD_ROOM = { elite: { count: 1, points: 2 }, boss: { count: 2, points: 3 } }
const FOE_ADD_WEIGHT = 0.03
// One just stunned cannot be stunned again for this many rounds: nobody stands there for a whole fight.
const DAZED_ROUNDS = 2
const foeAddSize = add => FOE_ADDS[add.id].sizes[ADD_SIZES.indexOf(add.size)] ?? 0
const foeAddPoints = adds => adds.reduce((sum, add) => sum + ADD_SIZES.indexOf(add.size) + 1, 0)

/**
 * A foe's adds as kept: [{ id, size }], those the rules know, no two the same, the last made smaller and then dropped
 * while they come to more than there is room for. `tier`: whose they are; none said is the most any foe may have.
 */
export function cleanFoeAdds(value, tier = 'boss') {
  const room = FOE_ADD_ROOM[tier]
  if (!room) return []
  const out = []
  for (const item of Array.isArray(value) ? value : []) {
    if (!item || typeof item !== 'object' || !Object.hasOwn(FOE_ADDS, item.id) || out.some(other => other.id === item.id)) continue
    out.push({ id: item.id, size: ADD_SIZES.includes(item.size) ? item.size : 'medium' })
    if (out.length === room.count) break
  }
  while (out.length && foeAddPoints(out) > room.points) {
    const last = out[out.length - 1]
    const at = ADD_SIZES.indexOf(last.size)
    if (at > 0) last.size = ADD_SIZES[at - 1]
    else out.pop()
  }
  return out
}

// ─── 擒技 and 缠斗 (plans/29) ───────────────────────────────────────────
// A 擒技 does not strike: it drags whom it lands on into a 缠斗, three 层 deep at most. Each 层 is one QTE, played on
// the screen (its outcome is the action that follows: { kind: 'qte', ok, perfect? }) or rolled by the fight's own
// dice ({ kind: 'qte', auto: true }). Held by a foe: a QTE won is the way out, one lost a 层 deeper, and one lost at
// the third is 沦陷, the fight lost and a 处境 left behind. Holding a foe: a QTE won takes it a 层 deeper, the third
// won is 降服; one lost and it breaks free. A 缠斗 is the whole of the round it came in; its QTEs take no round.

/**
 * The kinds of 擒技: the QTE each comes with by default, the attribute that 处境 it leaves weighs on. What each is
 * called, and what it leaves, the card says or holdWords does, with and without adult content.
 */
export const HOLD_KINDS = {
  charm: { qte: 'heart', stat: 'mind' },
  bind: { qte: 'struggle', stat: 'grace' },
  pin: { qte: 'struggle', stat: 'body' },
  drain: { qte: 'focus', stat: 'body' },
  seal: { qte: 'points', stat: 'grace' },
}
export const HOLD_KIND_IDS = Object.keys(HOLD_KINDS)
/** The QTEs: 挣脱 (press, again and again), 定神 (press as the ring closes), 破绽 (press the points in turn), 心魔 (choose the true one). */
export const QTE_TYPES = ['struggle', 'focus', 'points', 'heart']
// What helps with each: 体魄 to break free, 心智 to keep one's head, 灵巧 to find the points; 心魔 is 心智 and 魅力 together.
const QTE_STATS = { struggle: ['body'], focus: ['mind'], points: ['grace'], heart: ['mind', 'charm'] }
export const HOLD_DEPTH = 3
// How many a foe of a tier may have.
const HOLD_ROOM = { minion: 0, normal: 1, elite: 1, boss: 2 }
const MAX_HOLD_WORD = 12
const MAX_STAGE_WORDS = 80
// The card's words for a 擒技, by kind: [adult, plain]. What it is, the 处境 a 沦陷 to it leaves, the 印记 it brands.
const HOLD_WORDS = {
  charm: { name: ['魅惑', '惑心'], after: ['媚毒', '心神不宁'], brand: ['媚印', '心魔印'] },
  bind: { name: ['缠缚', '缠缚'], after: ['筋脉受缚', '筋脉受缚'], brand: ['缚印', '缚印'] },
  pin: { name: ['压制', '压制'], after: ['伤筋动骨', '伤筋动骨'], brand: ['屈印', '败印'] },
  drain: { name: ['采补', '吸功'], after: ['被采补', '内力亏空'], brand: ['炉印', '损印'] },
  seal: { name: ['封穴', '封穴'], after: ['封穴', '封穴'], brand: ['锁印', '锁印'] },
}
/** What a kind of 擒技 is called, and what it leaves: { name, after, brand }. `plain`: with adult content off. */
export const holdWords = (kind, plain = false) => Object.fromEntries(Object.entries(HOLD_WORDS[kind] ?? HOLD_WORDS.pin).map(([key, pair]) => [key, pair[plain ? 1 : 0]]))

// Each 层 held by a foe: so much of the most energy drained, of the most life lost (never the last of it), and how
// much less one deals (削弱, for the rest of the 缠斗 and a few rounds after). A 采补 takes what it drains for itself.
const HOLD_LAYERS = [{ energy: 0.12, weak: 0.08 }, { energy: 0.08, life: 0.08, weak: 0.12 }, { life: 0.12, weak: 0.16 }]
// Each 层 the player takes a foe deeper: a blow this many times a plain one, and it deals less.
const HOLDING_LAYERS = [{ power: 0, weak: 0.1 }, { power: 0.8, weak: 0.15 }, { power: 1.2, weak: 0.2 }]
// How likely a foe is to try its 擒技 instead of a blow, while it can; once tried, it rests so many rounds.
const HOLD_TRY = { minion: 0, normal: 0.2, elite: 0.25, boss: 0.3 }
const HOLD_REST = 2
// How likely it is to land: so much, more for each 层 of a 处境 it left, and each 层 of the 印记 of its kind.
const HOLD_HIT = 0.55
const PLIGHT_HIT = 0.08
const BRAND_HIT = 0.03
const MOST_HIT = 0.9
// The player's 擒技, by the foe's tier.
const HOLDING_HIT = { minion: 0.85, normal: 0.7, elite: 0.5, boss: 0.35 }
// A QTE's difficulty, 0 (none) to 1: so much to start, more each 层, for a foe above the player and for its tier,
// less for the attribute that helps and for 定力 (a 天赋), more for a 处境 the same foe left.
const QTE_BASE = 0.42
const QTE_DEPTH = 0.08
const QTE_GAP = 0.1
const QTE_TIER = { minion: -0.1, normal: 0, elite: 0.06, boss: 0.12 }
const QTE_STAT = 0.05
const QTE_PLIGHT = 0.04
// 破绽 found while breaking free: a blow back, and the foe left open.
const BACK_OPEN = 0.15

/**
 * A foe's 擒技 as kept, or a player's: [{ name, kind, qte, stages?, after?, brand?, cg? }], as many as its tier has
 * room for. `stages`: what each 层 looks like, for the screen and the story; `after`/`brand`: the 处境 and the 印记 it
 * leaves (holdWords by default); `cg`: the CG groups' name, 缠斗·<cg>·一层 and so on (its name by default).
 */
export function cleanHolds(value, tier = 'boss') {
  const room = HOLD_ROOM[tier] ?? 0
  const out = []
  const word = (text, most = MAX_HOLD_WORD) => (typeof text === 'string' ? text.trim().slice(0, most) : '')
  for (const item of Array.isArray(value) ? value : []) {
    if (out.length >= room) break
    if (!item || typeof item !== 'object') continue
    const kind = Object.hasOwn(HOLD_KINDS, item.kind) ? item.kind : 'pin'
    const name = word(item.name) || holdWords(kind).name
    if (out.some(other => other.name === name)) continue
    // A 层 written as { text, foe, moves, drain } (plans/38): its words stay with the others, what it does goes to `layers`.
    const stages = Array.isArray(item.stages) ? item.stages.slice(0, HOLD_DEPTH).map(stage => word(stage && typeof stage === 'object' ? stage.text : stage, MAX_STAGE_WORDS)) : []
    // Kept as `layers` once cleaned: what is cleaned again keeps them.
    const layers = cleanLayers(Array.from({ length: HOLD_DEPTH }, (_, i) => (item.stages?.[i] && typeof item.stages[i] === 'object' ? item.stages[i] : item.layers?.[i])))
    out.push({ name, kind, qte: QTE_TYPES.includes(item.qte) ? item.qte : HOLD_KINDS[kind].qte, ...(stages.some(Boolean) ? { stages } : {}), ...(word(item.after) ? { after: word(item.after) } : {}), ...(word(item.brand) ? { brand: word(item.brand) } : {}), ...(word(item.cg, 40) ? { cg: word(item.cg, 40) } : {}), ...(layers.length ? { layers } : {}), ...(cleanTell(item.tell) ? { tell: cleanTell(item.tell) } : {}), ...(item.quick === true ? { quick: true } : {}), ...(item.learn === 'story' ? { learn: 'story' } : {}) })
  }
  return out
}

/** A player's skill made a 擒技 (its kind `hold`): { kind, qte, cg? }, its name and the rest are the skill's. */
export function cleanSkillHold(value) {
  const [hold] = cleanHolds([{ ...(value && typeof value === 'object' ? value : {}), name: '_' }], 'boss')
  const { name, ...rest } = hold
  return rest
}

const plightOf = (state, foe) => state.plight?.[foe.kindName ?? foe.name] ?? 0
const brandOf = (state, kind) => state.brands?.[kind] ?? 0

/** Whether a foe's 擒技 lands on the player now. */
function holdLands(state, foe, hold, guarding) {
  const player = playerOf(state)
  const chance = Math.min(MOST_HIT, HOLD_HIT + PLIGHT_HIT * plightOf(state, foe) + BRAND_HIT * brandOf(state, hold.kind) - 0.03 * player.modifiers.grace - (guarding ? 0.25 : 0))
  return random(state) < Math.max(0.1, chance)
}

/** What a 层 of a foe's 缠斗 does to the player as it comes on. */
function holdLayer(state, events) {
  const hold = state.hold
  const foe = unitOf(state, hold.by)
  const player = playerOf(state)
  // What this 层 is, where the card says (plans/38): what it takes from the player, and what the foe becomes in it.
  const own = foe.holds?.find(item => item.name === hold.name)?.layers?.[hold.depth - 1]
  const layer = own?.drain ? { ...HOLD_LAYERS[hold.depth - 1], ...own.drain } : HOLD_LAYERS[hold.depth - 1]
  holdForm(state, foe, own, events)
  const energy = Math.min(player.energy, Math.round(player.maxEnergy * (layer.energy ?? 0)))
  const life = Math.min(player.life - 1, Math.round(lifeBefore(player) * (layer.life ?? 0)))
  player.energy -= energy
  if (life > 0) player.life -= life
  player.weak = Math.max(player.weak ?? 0, STATUS_ROUNDS + 1)
  player.weakBy = Math.max(player.weakBy ?? 0, layer.weak)
  // 采补: what it drains is its own.
  const back = hold.kind === 'drain' && foe.life < foe.maxLife ? Math.min(foe.maxLife - foe.life, Math.round(foe.maxLife * 0.05 * hold.depth)) : 0
  foe.life += back
  events.push({ type: 'hold', by: foe.id, name: hold.name, kind: hold.kind, depth: hold.depth, energy, life: Math.max(0, life), left: player.life, ...(back ? { drained: back } : {}), ...(own?.moves ? { moves: own.moves } : {}) })
}

/** What a 层 the player takes a foe deeper does to it. */
function holdingLayer(state, events) {
  const hold = state.hold
  const foe = unitOf(state, hold.to)
  const player = playerOf(state)
  const layer = HOLDING_LAYERS[hold.depth - 1]
  foe.weak = Math.max(foe.weak ?? 0, STATUS_ROUNDS)
  foe.weakBy = Math.max(foe.weakBy ?? 0, layer.weak)
  events.push({ type: 'holding', target: foe.id, name: hold.name, kind: hold.kind, depth: hold.depth })
  if (layer.power) blow(state, player, foe, layer.power, events)
  if (holdGone(state)) return
  // 采补 the other way: what is taken from it is the player's.
  if (hold.kind === 'drain' && player.energy < player.maxEnergy) giveEnergy(state, player, 0.1, events)
}

/**
 * What the fight keeps of a 缠斗 or a 压制 for the story (`log`: which of state.holds is its own). With 护体 two can go on
 * at once, and a 起手 stopped is kept too: the last one written is not always it.
 */
const logOf = (state, hold) => state.holds[hold.log] ?? state.holds[state.holds.length - 1]

/**
 * A 缠斗 whose other side is down (毒发, 荆棘, the blow of a 层) is over: nobody holds, or is held by, one who has
 * fallen, and a 采补 does not bring it back. → whether it ended.
 */
function holdGone(state) {
  const hold = state.hold
  if (!hold) return false
  const foe = unitOf(state, hold.to === 'player' ? hold.by : hold.to)
  if (foe.life > 0) return false
  state.hold = null
  logOf(state, hold).end = 'down'
  return true
}

/** Which of its 擒技 a foe tries: a 首领 with two either, by the dice (one alone rolls nothing more). */
const holdPicked = (state, foe) => (foe.holds.length > 1 ? foe.holds[Math.floor(random(state) * foe.holds.length)] : foe.holds[0])

/**
 * A foe tries its 擒技 on the player. → whether it did (the round is then over). `chosen`: the one its 起手 showed
 * (plans/38), and whether it is sure to land (试招).
 */
function foeHolds(state, foe, events, chosen = null) {
  const hold = chosen ? foe.holds.find(item => item.name === chosen.name) ?? foe.holds[0] : holdPicked(state, foe)
  // One round more than it rests: it is counted down at the end of the round it tried in.
  foe.holdRest = HOLD_REST + 1
  // 试招: the first goes on, so its QTE and CG are there to be seen.
  const sure = chosen ? chosen.sure === true : foe.holdFirst === true
  delete foe.holdFirst
  if (!sure && !holdLands(state, foe, hold, playerOf(state).guarding)) {
    events.push({ type: 'holdMiss', by: foe.id, name: hold.name })
    return true
  }
  state.hold = { by: foe.id, to: 'player', name: hold.name, kind: hold.kind, qte: hold.qte, depth: 1, log: state.holds.length, ...(state.guard ? { rescues: 0 } : {}), ...(hold.quick ? { quick: true } : {}) }
  state.holds.push({ by: foe.name, from: foe.kindName ?? foe.name, to: '', name: hold.name, kind: hold.kind, depth: 1, end: '' })
  holdLayer(state, events)
  return true
}

// ─── 护体、破防、压制 (plans/38) ───────────────────────────────────────
// Only in a fight whose setup says so (setup.guard: a card with 擒技 or 护体 of its own); any other fights as it did.
// A blow on a foe whose 护体 stands: the life takes a share of it, the 护体 a share by its 劲路. Worn through: 破防, the
// foe reels (its next action lost, more taken for a round), its 起手 comes to nothing, and for two rounds the player may
// 压制 it. 压制: an entry QTE, then each round the foe's 回气 rises (slower the less life it has), blows on it beat it
// back, and a QTE at the round's end takes it a 层 deeper; full, it is free and its 护体 back at so much.
const GUARD_LIFE = 0.75
const GUARD_BITE = 0.3
const GUARD_MEND = 0.1
const BROKEN_ROUNDS = 2
const GUARD_BACK = 0.5
const REEL_ROUNDS = 2
const REEL = 1.5
const PIN_FAIL_BACK = 0.3
const PIN_FREE_BACK = 0.6
const VULNERABLE = [0.2, 0.4, 0.7]
const GAUGE_RATE = { minion: 0.2, normal: 0.2, elite: 0.25, boss: 0.3 }
const GAUGE_HIT = 0.06
const GAUGE_QTE = { ok: 0.2, perfect: 0.35, fail: 0.1 }
// 降服: a foe brought this low gives in; above it, the 压制 ends in one heavy blow.
const SUBDUE_AT = { minion: 0.5, normal: 0.5, elite: 0.5, boss: 0.3 }
const SUBDUE_BLOW = 2.5
const PIN_QTE = 0.32
// 起手: so many in a fight at most.
const TELL_MOST = { minion: 0, normal: 2, elite: 2, boss: 3 }
// QTE: what the state of both sides does, a 护体 still more than half there, a 解围, a 快擒技.
const STATUS_GAP = 0.15
const GUARD_HIGH = 0.05
const RESCUE_EASE = 0.1
const QUICK_EASE = 0.06
// 完美 breaking free shatters so much of the 护体.
const SHATTER = 0.5
// What each 压制技 does, 层 by 层.
const PIN_WEAKEN = [0.1, 0.2, 0.3]
const PIN_DRAIN = [0.08, 0.12, 0.16]
const PIN_TURN = [0.15, 0.3, 0.45]
const PIN_COUNTER = { power: 0.5, gauge: 0.1 }
const DISARMED = 0.7

/** The 层 of a foe's 护体 in front: the first still standing. */
const frontLayer = foe => foe.layers?.find(layer => layer.left > 0) ?? null
/** The 压制 on a foe, once it has taken hold. */
const pinOn = (state, foe) => (state.pin && state.pin.to === foe.id && state.pin.depth > 0 ? state.pin : null)
/** What a 压制 does: 以彼之道 that of the kind of 擒技 it was learned from. */
const pinEffect = pin => (pin.effect === 'mirror' ? KIND_EFFECT[pin.kind] ?? 'weaken' : pin.effect)
/** How deep a foe is held by a 压制 that does this. */
const pinned = (state, foe, effect) => { const pin = pinOn(state, foe); return pin && pinEffect(pin) === effect ? pin.depth : 0 }
/** The 劲路 of one's blow now: the skill's, else their plain one. */
const forceNow = unit => unit.forceAs ?? unit.attackAs ?? '外劲'

/**
 * A blow on a foe in a fight with 护体: what of it reaches the life, and what it does on the way. → { amount, extra,
 * broke } (`extra` goes with the hit: what the 护体 took and how the 劲路 stood to it; `broke`: the 层 it wore through).
 */
function guarded(state, unit, foe, amount) {
  if (!state.guard || foe.side !== 'foe' || !foe.layers?.length) return { amount, extra: {}, broke: null }
  const force = forceNow(unit)
  const pin = pinOn(state, foe)
  if (pin) {
    // 易伤, and the blow beats its 回气 back by how its 劲路 stands to the 护体 that was broken.
    const edge = forceEdge(state.guard.table, force, pin.type)
    pin.gauge = Math.max(0, Math.round((pin.gauge - GAUGE_HIT * FORCE_X[edge]) * 1000) / 1000)
    return { amount: Math.max(1, Math.round(amount * (1 + VULNERABLE[pin.depth - 1]))), extra: { pinned: pin.depth, ...(edge ? { force: edge } : {}) }, broke: null }
  }
  if (foe.reel > 0) return { amount: Math.max(1, Math.round(amount * REEL)), extra: { reel: true }, broke: null }
  const layer = frontLayer(foe)
  if (!layer) return { amount, extra: {}, broke: null }
  const edge = forceEdge(state.guard.table, force, layer.type)
  if (edge === 'true') return { amount, extra: { force: 'true' }, broke: null }
  const bite = Math.min(layer.left, Math.max(1, Math.round(amount * GUARD_BITE * FORCE_X[edge])))
  layer.left -= bite
  foe.struck = state.round
  return { amount: Math.max(1, Math.round(amount * GUARD_LIFE)), extra: { guard: bite, guardLeft: layer.left, ...(edge ? { force: edge } : {}) }, broke: layer.left === 0 ? layer : null }
}

/** A 起手 that comes to nothing: told to the story, its 擒技 rests as if tried. */
function tellStopped(state, foe, why, events) {
  const tell = foe.tell
  if (!tell) return
  delete foe.tell
  const hold = foe.holds?.find(item => item.name === tell.name)
  state.holds.push({ by: foe.name, from: foe.kindName ?? foe.name, to: '', name: tell.name, kind: hold?.kind ?? 'pin', depth: 0, end: 'stopped', why })
  events.push({ type: 'tellStopped', by: foe.id, name: tell.name, why })
}

/** 破防: a 层 of a foe's 护体 worn through. */
function breakGuard(state, foe, layer, events) {
  layer.left = 0
  // Counted down at the end of this round too.
  layer.down = BROKEN_ROUNDS + 1
  layer.tried = false
  foe.reel = REEL_ROUNDS
  foe.lose = true
  foe.charging = false
  events.push({ type: 'guardBreak', target: foe.id, guard: layer.type, layer: foe.layers.indexOf(layer) })
  state.moments.push({ round: state.round, kind: 'break', foe: foe.name })
  tellStopped(state, foe, 'broken', events)
  // 解围: the one holding the player broke, and lets go.
  if (state.hold && state.hold.to === 'player' && state.hold.by === foe.id) {
    logOf(state, state.hold).end = 'rescued'
    events.push({ type: 'rescued', by: foe.id, name: state.hold.name })
    state.hold = null
  }
}

/** Whether the player can 压制 a foe now: still standing, its 护体 broken, not tried on this break, none held already. */
export const canPin = (state, foe) => Boolean(state.guard && playerOf(state).life > 0 && !state.pin && !state.hold && state.pins?.length && foe?.side === 'foe' && foe.life > 0 && foe.layers?.some(layer => layer.down > 0 && !layer.tried))

/** The foes the player may 压制 now. */
export const pinnable = state => (state.guard ? aliveFoes(state).filter(foe => canPin(state, foe)) : [])

/** A 压制技 laid on a foe whose 护体 is broken: its entry QTE comes next. Takes no round. */
function startPin(state, action, events) {
  const foe = unitOf(state, action.target)
  const layer = foe.layers.find(item => item.down > 0 && !item.tried)
  layer.tried = true
  const pin = state.pins.find(item => item.name === action.name)
  state.pin = { to: foe.id, name: pin.name, kind: pin.kind, qte: pin.qte ?? HOLD_KINDS[pin.kind]?.qte ?? 'struggle', effect: pin.effect, type: layer.type, layer: foe.layers.indexOf(layer), depth: 0, gauge: 0, check: 'enter', log: state.holds.length, ...(pin.mirror ? { mirror: pin.mirror } : {}) }
  state.holds.push({ by: '', to: foe.name, name: pin.name, kind: pin.kind, depth: 0, end: '', pin: pinEffect(pin) })
  events.push({ type: 'pinTry', target: foe.id, name: pin.name })
}

/** A 压制 over: the foe is free, its 护体 back at so much. */
function releasePin(state, events, end) {
  const pin = state.pin
  const foe = unitOf(state, pin.to)
  const layer = foe.layers[pin.layer]
  layer.left = Math.max(layer.left, Math.round(layer.max * PIN_FREE_BACK))
  layer.down = 0
  layer.tried = false
  foe.reel = 0
  logOf(state, pin).end = end
  state.pin = null
  events.push({ type: 'pinFree', target: foe.id, name: pin.name, why: end })
}

/** A 压制 whose foe is down is over. */
function pinGone(state) {
  if (!state.pin) return
  const foe = unitOf(state, state.pin.to)
  if (foe.life > 0) return
  const log = logOf(state, state.pin)
  if (!log.end) log.end = foe.subdued ? 'subdue' : 'down'
  state.pin = null
}

/**
 * A player knocked down (the others of the party may fight on) holds nobody and is held by nobody: no QTE is asked of
 * them, and no 沦陷 comes of one. Only with 护体 can it happen: there the foes act while a 缠斗 or a 压制 goes on.
 */
function playerOut(state, events) {
  if (!state.guard || playerOf(state).life > 0) return
  if (state.hold) {
    logOf(state, state.hold).end = 'out'
    state.hold = null
  }
  if (state.pin) releasePin(state, events, 'free')
}

/** The end of a round, for a foe held: its 回气 rises, a 采补 feeds the player, and the next QTE waits; full, it is free. */
function pinRound(state, events) {
  const pin = state.pin
  if (!pin || !pin.depth) return
  const foe = unitOf(state, pin.to)
  if (foe.life <= 0) return pinGone(state)
  pin.gauge = Math.round((pin.gauge + (GAUGE_RATE[foe.tier] ?? 0.2) * (0.5 + (0.5 * foe.life) / foe.maxLife)) * 1000) / 1000
  if (pinEffect(pin) === 'drain') {
    const player = playerOf(state)
    if (player.energy < player.maxEnergy) giveEnergy(state, player, PIN_DRAIN[pin.depth - 1], events)
  }
  if (pin.gauge >= 1) return releasePin(state, events, 'free')
  pin.check = 'deepen'
  events.push({ type: 'pinCheck', target: foe.id, gauge: pin.gauge, depth: pin.depth })
}

/** A foe struck by one of its own (倒戈). */
function strikeOwn(state, foe, other, power, events) {
  const amount = Math.max(1, Math.round(BLOW * power * (0.9 + random(state) * 0.2)))
  other.life = Math.max(0, other.life - amount)
  events.push({ type: 'turned', by: foe.id, target: other.id, amount, life: other.life })
  if (other.life === 0) events.push({ type: 'down', target: other.id })
}

/** 降服, at the third 层: a foe low enough gives in; one with more left takes a heavy blow, and is free. */
function subdue(state, unit, foe, events) {
  const pin = state.pin
  if (foe.life <= foe.maxLife * (SUBDUE_AT[foe.tier] ?? 0.5)) {
    const effect = pinEffect(pin)
    foe.life = 0
    foe.subdued = true
    foe.subduedBy = { name: pin.name, effect: pin.effect, ...(pin.mirror ? { mirror: pin.mirror } : {}) }
    logOf(state, pin).end = 'subdue'
    state.pin = null
    state.moments.push({ round: state.round, kind: 'subdue', foe: foe.name, name: pin.name })
    events.push({ type: 'subdue', target: foe.id, name: pin.name, effect: pin.effect })
    events.push({ type: 'down', target: foe.id })
    // 倒戈: on its way over it strikes one of its own.
    const other = effect === 'turn' ? aliveFoes(state).sort((a, b) => b.life - a.life)[0] : null
    if (other) strikeOwn(state, foe, other, 1.5, events)
    return
  }
  // Free first: the blow is a heavy one, not one on a foe held.
  events.push({ type: 'subdueFail', target: foe.id, name: pin.name })
  releasePin(state, events, 'heavy')
  unit.forceAs = TRUE_FORCE
  blow(state, unit, foe, SUBDUE_BLOW, events)
  delete unit.forceAs
}

/** Whether a foe may show a 起手 now (plans/38): so many a fight, not sealed, not reeling or held deep. */
const canTell = (state, foe) => (foe.tells ?? 0) < (TELL_MOST[foe.tier] ?? 0) && !((foe.sealedMoves ?? 0) >= 1) && !(foe.reel > 0) && !((pinOn(state, foe)?.depth ?? 0) >= 2)

/** A foe's 起手: shown this action, it comes on its next. A 快擒技 has none and comes at once. */
function foeTells(state, foe, events) {
  const hold = holdPicked(state, foe)
  if (hold.quick) {
    foe.tells = (foe.tells ?? 0) + 1
    return foeHolds(state, foe, events, { name: hold.name, sure: foe.holdFirst === true })
  }
  foe.tell = { name: hold.name, ...(foe.holdFirst === true ? { sure: true } : {}) }
  delete foe.holdFirst
  foe.tells = (foe.tells ?? 0) + 1
  events.push({ type: 'tell', by: foe.id, name: hold.name, ...(hold.tell ? { line: hold.tell } : {}) })
  return true
}

/** What a 层 of a foe's 擒技 makes of it, where the card says (plans/38): a sure 暴击 next, more to its blows, its 护体 back. */
function holdForm(state, foe, layer, events) {
  const form = layer?.foe
  if (!form) return
  if (form.crit) foe.critNext = true
  if (form.attack) foe.fury = Math.max(foe.fury ?? 0, form.attack)
  if (form.guard && foe.layers) {
    for (const item of foe.layers) {
      item.left = Math.max(item.left, Math.round(item.max * form.guard))
      item.down = 0
    }
  }
  events.push({ type: 'holdForm', by: foe.id, ...(form.crit ? { crit: true } : {}), ...(form.attack ? { attack: form.attack } : {}), ...(form.guard ? { guard: form.guard } : {}) })
}

/** How likely the player's 擒技 is to land on a foe: less on a stronger one, more on one stunned or open. */
const holdingChance = (unit, foe) => Math.max(0.1, Math.min(MOST_HIT, (HOLDING_HIT[foe.tier] ?? 0.5) - 0.1 * (foe.gap ?? 0) + 0.03 * unit.modifiers.grace + (foe.stun > 0 || foe.open > 0 ? 0.15 : 0)))

/** The player's 擒技 on a foe. */
function playerHolds(state, unit, skill, foe, events) {
  const hold = skill.hold ?? { kind: 'pin', qte: 'struggle' }
  if (random(state) >= holdingChance(unit, foe)) {
    events.push({ type: 'holdMiss', by: unit.id, target: foe.id, name: skill.name })
    return
  }
  foe.charging = false
  state.hold = { by: 'player', to: foe.id, name: skill.name, kind: hold.kind, qte: hold.qte, depth: 1, log: state.holds.length }
  state.holds.push({ by: '', to: foe.name, name: skill.name, kind: hold.kind, depth: 1, end: '' })
  holdingLayer(state, events)
}

/**
 * The QTE a 缠斗 waits on, or null: { type, side ('held' by a foe, 'holding' one), name, kind, depth, foe (its name),
 * level (0 to 1: how hard), chance (percent: what 自动 succeeds with), stat (the attributes that help) }.
 */
export function qteOf(state) {
  // 压制 (plans/38): its entry, or the QTE at a round's end; a 缠斗 that waits on a round has none now.
  const hold = state.hold && state.hold.wait !== 'round' ? state.hold : !state.hold && state.pin?.check ? state.pin : null
  if (!hold) return null
  const pinning = hold === state.pin
  const held = hold.to === 'player'
  const foe = unitOf(state, held ? hold.by : hold.to)
  const player = playerOf(state)
  const stats = QTE_STATS[hold.qte] ?? QTE_STATS.struggle
  const modifier = stats.reduce((sum, id) => sum + (player.modifiers[id] ?? 0), 0) / stats.length
  // 压制 is the player's own doing: its QTE starts a step easier, and is harder the deeper it goes.
  const base = pinning ? PIN_QTE + QTE_DEPTH * Math.min(2, hold.depth) : QTE_BASE + QTE_DEPTH * (hold.depth - 1)
  const plain = base + QTE_GAP * (foe.gap ?? 0) + (QTE_TIER[foe.tier] ?? 0) - QTE_STAT * modifier - (player.bonus?.steady ?? 0) + (held ? QTE_PLIGHT * plightOf(state, foe) : 0)
  const level = state.guard ? Math.min(0.9, Math.max(0.1, plain + guardedQte(state, foe, held ? hold : null))) : Math.min(0.95, Math.max(0.05, plain))
  const depth = pinning ? Math.max(1, Math.min(HOLD_DEPTH, hold.depth + (hold.check === 'deepen' && hold.depth < HOLD_DEPTH ? 1 : 0))) : hold.depth
  return { type: hold.qte, side: held ? 'held' : 'holding', name: hold.name, kind: hold.kind, depth, foe: foe.name, level: Math.round(level * 100) / 100, chance: Math.round((1 - level) * 100), stat: stats, ...(pinning ? { pin: hold.check, gauge: hold.gauge } : {}), ...(held && hold.rescues ? { rescues: hold.rescues } : {}) }
}

/**
 * What a fight with 护体 adds to a QTE (plans/38): how the two sides stand (the foe's life against the player's life
 * and energy: one worn down fights a fresh foe the harder), its 护体 still more than half there, each 解围, a 快擒技.
 */
function guardedQte(state, foe, hold) {
  const player = playerOf(state)
  const ours = (player.life / player.maxLife + (player.maxEnergy ? player.energy / player.maxEnergy : player.life / player.maxLife)) / 2
  const gap = Math.max(-1, Math.min(1, foe.life / foe.maxLife - ours))
  const layer = frontLayer(foe)
  const high = hold && layer && layer.left * 2 >= layer.max ? GUARD_HIGH : 0
  return STATUS_GAP * gap + high - (hold ? RESCUE_EASE * (hold.rescues ?? 0) + (hold.quick ? QUICK_EASE : 0) : 0)
}

/** A QTE played: what comes of it. `yield`: the player gave in (only to a foe's hold), which the story hears of. */
function resolveQte(state, action, events) {
  if (!state.hold && state.pin?.check) return resolvePin(state, action, events)
  const qte = qteOf(state)
  const hold = state.hold
  const log = logOf(state, hold)
  const giving = action.give === true && qte.side === 'held'
  const ok = !giving && (action.auto ? random(state) * 100 < qte.chance : action.ok === true)
  // 完美: found a 破绽 in it (on the screen; for 自动, now and then).
  const perfect = ok && (action.auto ? random(state) < 0.25 : action.perfect === true)
  events.push({ type: 'qte', ok, depth: hold.depth, side: qte.side, ...(perfect ? { perfect } : {}), ...(giving ? { give: true } : {}), ...(action.auto ? { auto: true } : {}) })
  if (giving) state.gave = (state.gave ?? 0) + 1
  if (qte.side === 'held') {
    const foe = unitOf(state, hold.by)
    if (ok) {
      state.hold = null
      log.end = 'escape'
      events.push({ type: 'free', by: foe.id, name: hold.name })
      if (perfect) {
        log.perfect = true
        foe.open = STATUS_ROUNDS
        foe.openBy = BACK_OPEN
        events.push({ type: 'counter', by: 'player', target: foe.id })
        blow(state, playerOf(state), foe, 1, events)
        // 反制 (plans/38): the strength of it shakes its 护体; shaken through, it is 破防 and can be held in turn.
        const layer = foe.life > 0 ? frontLayer(foe) : null
        if (state.guard && layer) {
          const bite = Math.min(layer.left, Math.round(layer.max * SHATTER))
          layer.left -= bite
          events.push({ type: 'shatter', target: foe.id, amount: bite, guardLeft: layer.left })
          if (!layer.left) breakGuard(state, foe, layer, events)
        }
      }
      return
    }
    if (hold.depth >= HOLD_DEPTH) {
      state.hold = null
      log.end = 'fall'
      state.fell = { by: foe.name, from: foe.kindName ?? foe.name, name: hold.name, kind: hold.kind }
      state.over = 'lost'
      state.moments.push({ round: state.round, kind: 'fall', foe: foe.name, name: hold.name })
      events.push({ type: 'fall', by: foe.id, name: hold.name })
      return
    }
    hold.depth += 1
    log.depth = hold.depth
    // 解围 (plans/38): with others beside the player, a round goes by before the next 层's QTE, theirs to act in.
    if (state.guard && fightersOf(state).some(unit => unit.id !== 'player')) hold.wait = 'round'
    holdLayer(state, events)
    return
  }
  const foe = unitOf(state, hold.to)
  if (!ok) {
    state.hold = null
    log.end = 'broke'
    events.push({ type: 'free', target: foe.id, name: hold.name })
    return
  }
  if (hold.depth >= HOLD_DEPTH) {
    state.hold = null
    log.end = 'subdue'
    foe.life = 0
    foe.subdued = true
    state.moments.push({ round: state.round, kind: 'subdue', foe: foe.name, name: hold.name })
    events.push({ type: 'subdue', target: foe.id, name: hold.name })
    events.push({ type: 'down', target: foe.id })
    return
  }
  hold.depth += 1
  log.depth = hold.depth
  holdingLayer(state, events)
}

/** A 压制's QTE played (plans/38): its entry, or the one at a round's end. */
function resolvePin(state, action, events) {
  const qte = qteOf(state)
  const pin = state.pin
  const log = logOf(state, pin)
  const foe = unitOf(state, pin.to)
  const ok = action.auto ? random(state) * 100 < qte.chance : action.ok === true
  const perfect = ok && (action.auto ? random(state) < 0.25 : action.perfect === true)
  events.push({ type: 'qte', ok, depth: qte.depth, side: 'holding', pin: pin.check, ...(perfect ? { perfect } : {}), ...(action.auto ? { auto: true } : {}) })
  const entering = pin.check === 'enter'
  pin.check = null
  if (entering && !ok) {
    // It shook itself free: its 护体 comes back at a little.
    const layer = foe.layers[pin.layer]
    layer.left = Math.max(layer.left, Math.round(layer.max * PIN_FAIL_BACK))
    layer.down = 0
    foe.reel = 0
    log.end = 'broke'
    state.pin = null
    events.push({ type: 'pinFail', target: foe.id, name: pin.name })
    return
  }
  if (!ok) {
    pin.gauge = Math.round((pin.gauge + GAUGE_QTE.fail) * 1000) / 1000
    events.push({ type: 'pinStrain', target: foe.id, gauge: pin.gauge })
    if (pin.gauge >= 1) releasePin(state, events, 'free')
    return
  }
  if (!entering) pin.gauge = Math.max(0, Math.round((pin.gauge - (perfect ? GAUGE_QTE.perfect : GAUGE_QTE.ok)) * 1000) / 1000)
  pin.depth = Math.min(HOLD_DEPTH, pin.depth + 1)
  log.depth = pin.depth
  // 封穴: what is sealed stays sealed, held or not, to the end of the fight.
  if (pinEffect(pin) === 'sealMoves') foe.sealedMoves = Math.max(foe.sealedMoves ?? 0, pin.depth)
  if (pinEffect(pin) === 'sealMoves' && foe.tell) tellStopped(state, foe, 'sealed', events)
  foe.charging = foe.charging && !(pinEffect(pin) === 'disarm' || (pinEffect(pin) === 'sealMoves' && pin.depth >= 2))
  events.push({ type: 'pinned', target: foe.id, name: pin.name, depth: pin.depth, gauge: pin.gauge })
}

/** What one with no skills of their own fights with. */
export const DEFAULT_SKILLS = ['强击', '横扫']
// 临时进化: taking the next 形态 for one fight costs this share of the most energy, and comes with this share of life
// back, a few rounds of hitting harder and a blow struck at once. Without the blow it cost more than it gave: one alone
// against a 首领 won 75 times in a hundred with it and 85 without (测试卡/题材/成长测试/平衡模拟/sim_forms).
export const SHIFT_COST = 0.6
const SHIFT_HEAL = 0.25
// 能量耗尽: a form that feeds on energy takes this share of the most each round after the one it was taken in; with
// less than that left, whoever took it is back as they were.
export const SHIFT_UPKEEP = 0.1
// 类型克制: a blow of a type that beats its target's lands this much harder, one that is beaten by it this much
// lighter; what a foe's blow does to one of the party is moved less either way. The design had 0.75 and no word of
// the foe's side: with a whole party of the type a 首领 beats, that and 1.25 taken won 25 fights in a hundred where
// it had won 97 (测试卡/题材/成长测试/平衡模拟/sim_command).
export const EDGE = { strong: 1.5, weak: 0.8 }
const EDGE_TAKEN = { strong: 1.1, weak: 0.9 }
// 指挥: one who leads from behind and does not fight can hearten one of those who do, a little less than a skill would.
const CHEER = 1.2
// 收服: bosses require an explicit opt-in on the card, even with a guaranteed lure.
export const TAME_DC = { minion: 8, normal: 11, elite: 14 }
const BOSS_TAME_DC = 17
// 收服道具: what one adds to the roll; a large one needs none.
export const LURES = { small: 3, medium: 6, large: Infinity }
// 成长 (growth.js): from here down, one who fights harder when cornered is cornered.
const CORNERED = 0.3
const SKILL_WORDS = [[/[扫群旋]|全弹|新星/, 'sweep'], [/连/, 'flurry'], [/毒/, 'poison'], [/[晕震定]|脉冲|麻痹|冰封/, 'stun'], [/[疗愈回]|修复|急救/, 'heal'], [/[护势气]|祝福|强化|增幅|过载/, 'boost']]
const ITEM_HEAL = { small: 0.25, medium: 0.5, large: 1 }
const ITEM_ENERGY = { small: 0.33, medium: 0.66, large: 1 }
const ITEM_DAMAGE = { small: 2, medium: 3, large: 5 }
// What may be given to one of the party other than the one who uses it.
const FOR_ANOTHER = new Set(['heal', 'energy', 'boost'])

/** A skill's kind by its name, for one nobody has set. */
export const skillKindOf = name => SKILL_WORDS.find(([word]) => word.test(name))?.[1] ?? 'strike'

/**
 * The foes of a fight from what a mark asks for: four at most, and if they add up to more than the party
 * can face, the last of them come down a tier at a time until they do not.
 * @param members - how many stand on the player's side, the player too.
 */
export function fieldFoes(groups, { members = 1 } = {}) {
  const budget = BUDGET + BUDGET_PER_MEMBER * (Math.min(MAX_PARTY, Math.max(1, members)) - 1)
  const foes = []
  for (const group of groups) {
    for (let i = 0; i < group.count && foes.length < MAX_FOES; i++) foes.push({ name: group.name, tier: group.tier, ...(group.gap ? { gap: group.gap } : {}), ...(Number.isFinite(group.fine) ? { fine: group.fine } : {}), ...(group.rank ? { rank: group.rank } : {}), ...(group.up ? { up: group.up } : {}), ...(group.since ? { since: group.since } : {}), ...(group.adds?.length ? { adds: group.adds } : {}), ...(group.holds?.length ? { holds: group.holds } : {}), ...(group.guard !== undefined && group.guard !== null ? { guard: group.guard } : {}), ...(group.from ? { from: group.from } : {}), ...(group.type ? { type: group.type } : {}), ...(group.kind ? { kind: group.kind } : {}) })
  }
  const points = () => foes.reduce((sum, foe) => sum + TIERS[foe.tier].points, 0)
  for (let at = foes.length - 1; at >= 0 && points() > budget; at--) {
    while (foes[at].tier !== 'minion' && points() > budget) foes[at].tier = TIER_ORDER[TIER_ORDER.indexOf(foes[at].tier) - 1]
  }
  return foes
}

// 劲路 (plans/38): in a fight with 护体 (`as` given), each skill strikes as the card says or its name tells; a skill of
// the kind `hold` is a 压制技 there, used when a 护体 breaks, not from the list.
const skillsFrom = (names, kinds, grown = {}, adds = {}, types = {}, tunes = {}, holds = {}, as = null) => {
  const fighting = as ? names.filter(name => (kinds[name] ?? skillKindOf(name)) !== 'hold') : names
  return (fighting.length ? fighting : DEFAULT_SKILLS).map(name => {
    const kind = kinds[name] ?? skillKindOf(name)
    const own = adds[name] ? cleanAdds(adds[name], kind) : []
    const tune = tunes[name] ? cleanTune(tunes[name], kind) : null
    // 擒技: what kind of one, and its QTE.
    return { name, kind, ...(grown[name] ?? {}), ...(own.length ? { adds: own } : {}), ...(types[name] ? { type: types[name] } : {}), ...(tune ? { tune } : {}), ...(kind === 'hold' ? { hold: cleanSkillHold(holds[name]) } : {}), ...(as && SKILLS[kind]?.power ? { as: as[name] ?? forceOf(name) } : {}) }
  })
}

/**
 * What a fight needs from the sheet, plain data that a fight can be replayed from.
 * @param effects - name → what a thing does (sheet.js effectOf).
 * @param kinds - name → a skill's kind, for those set on the card.
 * @param allies - who stands with the player, at most three: { name, level, attributes, life, maxLife, energy, maxEnergy, skills: [names], kinds, bonus?, grown? }.
 * @param bonus - what the player has from growing (growth.js fightBonus), or null; an ally's own is on the ally.
 * @param grown - what growth did to the player's skills (growth.js skillGrowth): { name: { power?, cost?, stage? } }.
 * @param grows - the card counts growth: the fight says how often each skill was used.
 * @param adds - name → what a skill does on top of its kind ([{ id, size }]), for those the card has set.
 * @param types - 类型克制, on a card that has it: { beats: { type: [those it beats] }, skills: { name: type }, player? (the player's own) }.
 * @param lead - 'command': the player leads from behind and does not fight, where someone stands with them.
 * @param tame - 收服, on a card that has it: { charm (the player's modifier) }.
 * @param tunes - name → a skill's own numbers (cleanTune), for those the card's author has set.
 * @param holds - 擒技: name → what kind of one a skill of the kind `hold` is ({ kind, qte }).
 * @param plight - 处境: the foe's name (its kind in the 敌人图鉴) → the 层 of what it left on the player; its 擒技 land more often.
 * @param brands - 印记: a kind of 擒技 → its 层 on the player.
 * @param plain - adult content is off: a 缠斗 is told without it.
 * @param guard - 护体、破防、压制 (plans/38), on a card that has them: { table? (the card's own 护体), as? (name → 劲路;
 *   `攻击` the plain attack), pins? (the 压制技 the player carries: [{ name, kind, qte, effect, mirror? }]) }.
 */
export function battleSetup(sheet, { foes, seed, difficulty = 'normal', effects = () => null, kinds = {}, allies = [], bonus = null, grown = {}, grows = false, adds = {}, shift = null, types = null, lead = '', tame = null, tunes = {}, holds = {}, plight = null, brands = null, plain = false, guard = null }) {
  const strain = sheet.strain ?? []
  const typed = types?.skills ?? {}
  // 形态: what one of the party becomes if they take their next form in this fight ({ name, names, bonus?, grown? }).
  const as = guard ? guard.as ?? {} : null
  const shiftOf = (to, known) => ({ name: String(to.name), ...(to.bonus ? { bonus: to.bonus } : {}), skills: skillsFrom(to.names ?? [], known, to.grown ?? {}, adds, typed, tunes, holds, as), ...(to.type ? { type: String(to.type) } : {}), ...(to.drain ? { drain: true } : {}), ...(to.then ? { then: shiftOf(to.then, known) } : {}) })
  const of = id => modifierOf(sheet.attributes[id]) - marredBy([...(sheet.conditions ?? []), ...strain], id)
  const others = allies.slice(0, MAX_PARTY - 1).map(member => ({
    name: String(member.name),
    level: member.level ?? sheet.level ?? 1,
    life: member.life,
    maxLife: member.maxLife,
    energy: member.energy ?? member.maxEnergy,
    maxEnergy: member.maxEnergy,
    modifiers: { body: modifierOf(member.attributes?.body), grace: modifierOf(member.attributes?.grace), mind: modifierOf(member.attributes?.mind) },
    skills: skillsFrom(member.skills ?? [], { ...kinds, ...(member.kinds ?? {}) }, member.grown ?? {}, adds, typed, tunes, {}, as),
    ...(types && member.type ? { type: String(member.type) } : {}),
    // 形态: what they go by in the form they are in; who they are stays their name.
    ...(member.shown ? { shown: String(member.shown) } : {}),
    ...(member.bonus ? { bonus: member.bonus } : {}),
    ...(member.cue ? { cue: member.cue } : {}),
    // 养成: how far their level stands from the player's, in what they deal and take (raise.js liftOf).
    ...(member.lift ? { lift: member.lift } : {}),
    ...(member.shift ? { shift: shiftOf(member.shift, { ...kinds, ...(member.kinds ?? {}) }) } : {}),
  }))
  return {
    seed,
    difficulty,
    foes,
    ...(grows ? { grows: true } : {}),
    ...(types ? { types: types.beats ?? {} } : {}),
    ...(lead === 'command' && others.length ? { lead: 'command' } : {}),
    ...(tame ? { tame } : {}),
    ...(plain ? { plain: true } : {}),
    ...(guard ? { guard: guard.table && Object.keys(guard.table).length ? { table: guard.table } : {} } : {}),
    player: {
      level: sheet.level ?? 1,
      life: sheet.life,
      maxLife: sheet.maxLife,
      // Every fight starts rested, unless the card counts it itself.
      energy: sheet.bound?.includes('energy') ? sheet.energy : sheet.maxEnergy,
      maxEnergy: sheet.maxEnergy,
      modifiers: { body: of('body'), grace: of('grace'), mind: of('mind') },
      // 心魔 is 心智 and 魅力 together: 魅力 is told only to a fight with a 擒技 in it.
      ...(foes.some(foe => foe.holds?.length) || Object.values(kinds).includes('hold') ? { charm: of('charm') } : {}),
      ails: (sheet.conditions ?? []).map(({ name, stat, size }) => ({ name, stat, size })),
      strain,
      ...(sheet.sanity === undefined ? {} : { counts: { sanity: true } }),
      skills: skillsFrom(sheet.skills, kinds, grown, adds, typed, tunes, holds, as),
      ...(guard ? { pins: (guard.pins ?? []).slice(0, 2), attackAs: as['攻击'] ?? '外劲' } : {}),
      ...(plight && Object.keys(plight).length ? { plight } : {}),
      ...(brands && Object.keys(brands).length ? { brands } : {}),
      ...(types?.player ? { type: String(types.player) } : {}),
      ...(bonus ? { bonus } : {}),
      ...(shift ? { shift: shiftOf(shift, kinds) } : {}),
      things: sheet.things.map(thing => ({ name: thing.name, count: thing.count, effect: effects(thing.name) })).filter(thing => thing.effect && thing.effect.type !== 'none' && thing.effect.type !== 'calm' && thing.effect.type !== 'gear' && thing.effect.type !== 'tame' && thing.effect.type !== 'teach' && thing.effect.type !== 'talent'),
    },
    ...(others.length ? { allies: others } : {}),
  }
}

// 开局: what the way a fight was gone into gives or costs before the first blow. Never more than two of what helps, so
// that a fight is still a fight; a foe is never brought in at less than a quarter of its life.
export const OPENING_MOST = 2
const OPENING_LIFE_LEAST = 0.25
const OPENING_OPEN = 0.12
const lifeShare = value => (Number.isFinite(Number(value)) && Number(value) > 0 ? Math.min(1, Math.max(OPENING_LIFE_LEAST, Number(value))) : 1)

/**
 * A fight's 开局 as the rules keep it, or null: { first?, open?, boost?, caught?, life?, lives? }.
 * `first`: the foes lose their first turn. `open`: they start with a 破绽. `boost`: the party starts 强化.
 * `caught`: the party loses its first turn, and only gets its guard up. `life`: every foe starts at this share of its life; `lives`: the named ones.
 */
export function cleanOpening(value) {
  if (!value || typeof value !== 'object') return null
  const lives = Object.fromEntries(Object.entries(value.lives && typeof value.lives === 'object' ? value.lives : {}).map(([name, share]) => [String(name).slice(0, 40), lifeShare(share)]).filter(([name, share]) => name && share < 1).slice(0, 4))
  const life = lifeShare(value.life)
  // Taken by surprise and striking first at once is neither.
  const caught = value.caught === true && value.first !== true
  const helps = [value.first === true && value.caught !== true ? 'first' : '', value.open === true ? 'open' : '', value.boost === true ? 'boost' : '', life < 1 || Object.keys(lives).length ? 'life' : ''].filter(Boolean).slice(0, OPENING_MOST)
  const out = { ...Object.fromEntries(helps.filter(id => id !== 'life').map(id => [id, true])), ...(caught ? { caught: true } : {}), ...(helps.includes('life') && life < 1 ? { life } : {}), ...(helps.includes('life') && Object.keys(lives).length ? { lives } : {}) }
  return Object.keys(out).length ? out : null
}

// 时机 (a companion's 特性, growth.js cleanTrait): what comes of itself when something happens, once for each time it does.
// What each may do: to themselves, to the foe it was about (all of them where it was about none), or to the whole party.
export const CUES = {
  start: ['dodge', 'expose', 'weaken', 'slow', 'ward', 'energy'],
  round: ['dodge', 'might', 'energy', 'heal'],
  hit: ['slow', 'weaken', 'expose', 'poison', 'interrupt'],
  crit: ['surge', 'might', 'dodge'],
  kill: ['dodge', 'might', 'surge', 'heal', 'energy'],
  struck: ['poison', 'weaken', 'expose', 'surge', 'strike'],
  friend: ['strike', 'ward', 'heal'],
  low: ['heal', 'ward'],
}
export const CUE_DOES = {
  dodge: [0.35, 0.5, 1], might: [0.03, 0.06, 0.1], surge: [0.15, 0.25, 0.35],
  expose: [0.06, 0.12, 0.18], weaken: [0.06, 0.12, 0.18], slow: [0.12, 0.2, 0.28], poison: [0.12, 0.22, 0.32], strike: [0.3, 0.5, 0.8], interrupt: [1, 1, 1],
  energy: [0.04, 0.08, 0.14], heal: [0.05, 0.1, 0.18], ward: [0.08, 0.14, 0.2],
}
/** How low one of the party is for 有人快倒下. */
export const CUE_LOW = 0.35
/** A 时机 as kept: { on, do, size }, or null. */
export function cleanCue(value) {
  if (!value || typeof value !== 'object' || !Object.hasOwn(CUES, value.on) || !CUES[value.on].includes(value.do)) return null
  return { on: value.on, do: value.do, size: ADD_SIZES.includes(value.size) ? value.size : 'small' }
}
/** What a 时机 comes to: for one in need of it, a heal is twice as much as one for everybody. */
export const cueSize = cue => CUE_DOES[cue.do][ADD_SIZES.indexOf(cue.size)] * (cue.on === 'low' && cue.do === 'heal' ? 2 : 1)

/** The same fight begun again: the dice are new. */
export const attemptSetup = (setup, attempt) => (attempt ? { ...setup, seed: `${setup.seed}:${attempt}` } : setup)

/** How many stand on the player's side in a fight's setup. */
export const partySize = setup => (setup.lead === 'command' ? 0 : 1) + Math.min(MAX_PARTY - 1, setup.allies?.length ?? 0)

/** A fight at its first round. */
export function startBattle(setup) {
  const many = setup.foes.length > 1
  const share = 1 / (1 + MANY_SHARE * (setup.foes.length - 1))
  const members = partySize(setup)
  const foes = setup.foes.map((foe, i) => {
    const tier = TIERS[foe.tier]
    const gap = gapOf(foe)
    const life = Math.round(tier.hits * BLOW * (many ? MANY_TOUGH : 1) * (TOUGHNESS[setup.difficulty] ?? 1) * gap.life * PARTY_LIFE[members] * (foe.up?.life ?? 1))
    // 招式效果: only what its tier has room for (a foe brought down a tier to fit the field loses what it had).
    const adds = foe.adds ? cleanFoeAdds(foe.adds, foe.tier) : []
    // 擒技: only what its tier has room for, as with its adds.
    const holds = foe.holds ? cleanHolds(foe.holds, foe.tier) : []
    // 护体 (plans/38): so much of its life, 层 by 层, in a fight that has them.
    const layers = setup.guard ? guardLayersOf({ tier: foe.tier, guard: foe.guard, holds }).map(layer => ({ type: layer.type, max: Math.max(1, Math.round(life * layer.size)), left: Math.max(1, Math.round(life * layer.size)) })) : []
    // 试招 (setup.practice): one with a 擒技 opens with it.
    return { ...(layers.length ? { layers } : {}), ...(holds.length ? { holds, holdRest: 0, ...(foe.from ? { kindName: foe.from } : {}), ...(setup.practice ? { holdFirst: true } : {}) } : {}), id: `foe-${i}`, side: 'foe', name: foe.name, tier: foe.tier, gap: foe.gap ?? 0, ...(Number.isFinite(foe.fine) ? { fine: foe.fine } : {}), life, maxLife: life, damage: (tier.damage / 100) * share * gap.damage * (foe.up?.damage ?? 1) * (adds.length ? 1 - FOE_ADD_WEIGHT * foeAddPoints(adds) : 1), pace: 1 + (PARTY_PACE[members] - 1) * (many ? 1 : LONE_PACE), tempo: 0, charging: false, poison: 0, stun: 0, ...(adds.length ? { adds } : {}), ...(foe.type ? { type: foe.type } : {}) }
  })
  // 开局: what was won or lost before the first blow.
  const opening = cleanOpening(setup.opening)
  if (opening) {
    for (const foe of foes) {
      const share = Math.min(opening.life ?? 1, opening.lives?.[foe.name] ?? 1)
      if (share < 1) foe.life = Math.max(1, Math.round(foe.maxLife * share))
      if (opening.first) Object.assign(foe, { stun: 1, late: true })
      if (opening.open) Object.assign(foe, { open: STATUS_ROUNDS, openBy: OPENING_OPEN })
    }
  }
  const opened = unit => (unit.commander || !opening ? unit : { ...unit, ...(opening.boost ? { boost: BOOST_ROUNDS } : {}), ...(opening.caught ? { stun: 1, late: true, guarding: true } : {}) })
  const { player } = setup
  const allies = (setup.allies ?? []).slice(0, MAX_PARTY - 1).map((ally, i) => ({ id: `ally-${i}`, side: 'player', ally: true, name: ally.name, life: ally.life, maxLife: ally.maxLife, energy: ally.energy, maxEnergy: ally.maxEnergy, modifiers: ally.modifiers, skills: ally.skills, guarding: false, boost: 0, ...(ally.type ? { type: ally.type } : {}), ...(ally.shown ? { shown: ally.shown } : {}), ...(ally.bonus ? { bonus: ally.bonus } : {}), ...(ally.cue ? { cue: ally.cue } : {}), ...(ally.lift ? { lift: ally.lift } : {}), ...(ally.shift ? { shift: ally.shift } : {}) }))
  return {
    round: 1,
    ...(setup.resonance?.version === 1 ? { resonance: setup.resonance } : {}),
    rng: seedOf('battle', String(setup.seed)),
    difficulty: setup.difficulty,
    units: [opened({ id: 'player', side: 'player', ...(player.attackAs ? { attackAs: player.attackAs } : {}), life: player.life, maxLife: player.maxLife, energy: player.energy, maxEnergy: player.maxEnergy, modifiers: player.charm === undefined ? player.modifiers : { ...player.modifiers, charm: player.charm }, guarding: false, boost: 0, ...(setup.lead === 'command' && allies.length ? { commander: true } : {}), ...(player.type ? { type: player.type } : {}), ...(player.bonus ? { bonus: player.bonus } : {}), ...(player.shift ? { shift: player.shift } : {}) }), ...allies.map(opened), ...foes],
    ...(setup.types ? { types: setup.types } : {}),
    skills: player.skills,
    things: player.things.map(thing => ({ ...thing })),
    used: {},
    // 缠斗: the one going on ({ by, to, name, kind, qte, depth }), and all of them so far, for the story.
    hold: null,
    holds: [],
    // 护体、压制 (plans/38): the table the fight's 护体 go by, the 压制技 the player carries, and the 压制 going on.
    ...(setup.guard ? { guard: { table: guardTable(setup.guard.table) }, pins: player.pins ?? [], pin: null } : {}),
    ...(player.plight ? { plight: player.plight } : {}),
    ...(player.brands ? { brands: player.brands } : {}),
    ails: player.ails ?? [],
    strain: player.strain ?? [],
    cured: [],
    over: null,
    rallied: false,
    moments: [],
  }
}

/** What a fight's foes are before a blow is struck, for the panel in front of it. */
export function foeSheets(setup) {
  const { level = 1 } = setup.player
  return foesOf(startBattle(setup)).map((foe, i) => ({
    name: foe.name,
    tier: foe.tier,
    gap: foe.gap,
    rank: setup.foes[i].rank ?? '',
    since: setup.foes[i].since ?? 0,
    level: setup.foes[i].level ?? Math.max(1, level + LEVEL_OFFSET[foe.tier] + gapOf(foe).level),
    life: foe.maxLife,
    attack: Math.round(lifeBefore(setup.player) * foe.damage * DIFFICULTY[setup.difficulty] * (1 - (setup.player.bonus?.guard ?? 0))),
    charges: Boolean(TIERS[foe.tier].charges),
    noEscape: TIERS[foe.tier].flee === null,
    ...(foe.adds ? { adds: foe.adds } : {}),
    ...(foe.type ? { type: foe.type } : {}),
    // 护体 (plans/38): the kind of each 层.
    ...(foe.layers ? { guard: foe.layers.map(layer => layer.type) } : {}),
  }))
}

/** 类型克制: how a blow of one type stands to a target of another: 'strong', 'weak' or ''. */
export const edgeOf = (state, from, to) => (!state.types || !from || !to ? '' : state.types[from]?.includes(to) ? 'strong' : state.types[to]?.includes(from) ? 'weak' : '')

/**
 * 收服: the roll for a foe brought down in a fight that was won, the same however often it is asked for. `lure`: the
 * 收服道具 used on it (setup.tame.lures), `attempt`: which go at the fight it was, each with a roll of its own.
 * → { dc, modifier, roll, total, tier, ok, chance (percent), sure? }, or null for one that cannot be tamed.
 */
export function tameTry(setup, foe, { lure = '', attempt = 0 } = {}) {
  if (!setup.tame || !foe || (setup.tame.have ?? []).includes(foe.name)) return null
  const boss = foe.tier === 'boss' && setup.tame.bosses?.includes(foe.name)
  if (!boss && !Object.hasOwn(TAME_DC, foe.tier)) return null
  const dc = (boss ? BOSS_TAME_DC : TAME_DC[foe.tier]) + 2 * (foe.gap ?? 0)
  const size = lure ? setup.tame.lures?.find(thing => thing.name === lure)?.size : ''
  const sure = LURES[size] === Infinity
  const modifier = (setup.tame.charm ?? 0) + (sure ? 0 : LURES[size] ?? 0)
  const roll = sure ? 20 : 1 + Math.floor(randomFrom(seedOf('tame', String(attemptSetup(setup, attempt).seed), String(foe.name)))() * 20)
  const result = judge(roll, modifier, dc)
  return { dc, modifier, ...result, ok: result.tier !== 'fail', chance: sure ? 100 : chanceOf(modifier, dc), ...(sure ? { sure } : {}) }
}

/**
 * The life a foe's blow is a share of: what one of the party would have had without growing. What growth added is
 * theirs to keep, so more life is more blows taken, not bigger blows.
 */
const lifeBefore = unit => unit.maxLife / (unit.bonus?.tough ?? 1)
/** The energy a skill's cost is a share of, the same way: what growth added is more skills used, not dearer ones. */
const energyBefore = unit => Math.max(1, unit.maxEnergy - (unit.bonus?.spare ?? 0))

const copy = state => ({
  ...state,
  units: state.units.map(unit => (unit.layers ? { ...unit, layers: unit.layers.map(layer => ({ ...layer })) } : { ...unit })),
  things: state.things.map(thing => ({ ...thing })),
  used: { ...state.used },
  cured: state.cured.slice(),
  moments: state.moments.slice(),
  hold: state.hold ? { ...state.hold } : null,
  ...(state.pin ? { pin: { ...state.pin } } : {}),
  holds: (state.holds ?? []).map(item => ({ ...item })),
})

export const playerOf = state => state.units[0]
/** The player's side: the player first, then whoever stands with them. */
export const partyOf = state => state.units.filter(unit => unit.side === 'player')
export const alivePartyOf = state => partyOf(state).filter(unit => unit.life > 0)
/** Those of the party a foe can reach: all who stand, but one who leads from behind. */
const fightersOf = state => alivePartyOf(state).filter(unit => !unit.commander)
export const alliesOf = state => partyOf(state).slice(1)
export const foesOf = state => state.units.filter(unit => unit.side === 'foe')
export const aliveFoes = state => foesOf(state).filter(foe => foe.life > 0)
const unitOf = (state, id) => state.units.find(unit => unit.id === id) ?? null
/** Whose turn an action is: the player unless it says. */
const actorOf = (state, action) => unitOf(state, action?.who ?? 'player')
const partyMember = (state, id) => { const unit = unitOf(state, id); return unit?.side === 'player' ? unit : null }
/** What one of the party can do: the player's skills are the fight's, the others bring their own. */
export const skillsOf = (state, unit = playerOf(state)) => (unit.id === 'player' ? state.skills : unit.skills ?? [])
const solo = state => partyOf(state).length === 1

/** The next number of the fight's own dice: the same fight rolls the same (mulberry32). */
function random(state) {
  state.rng = (state.rng + 0x6d2b79f5) >>> 0
  let mixed = Math.imul(state.rng ^ (state.rng >>> 15), state.rng | 1)
  mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61)
  return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296
}

/** What a skill costs here, for whom uses it. */
export function skillCost(state, skill, unit = playerOf(state), level = 0) {
  // 自定义数值: what its author set it to cost, at this 倍率 or at all; a 倍率 with none costs so many times as much.
  const set = skill.tune?.levels?.[level]?.cost ?? (skill.tune?.levels ? undefined : skill.tune?.cost)
  if (set !== undefined) return Math.ceil(set * (skill.cost ?? 1) - 1e-9)
  // A 倍率 left without a cost: the first one's, so many times as much (what the rules window says).
  const first = skill.tune?.levels?.[0]?.cost
  if (first !== undefined) return Math.ceil(first * (skill.cost ?? 1) * (levelX(skill, level) / levelX(skill, 0)) - 1e-9)
  const base = skill.tune?.cost ?? energyBefore(unit) * SKILLS[skill.kind].cost
  return Math.ceil(base * (skill.cost ?? 1) * levelX(skill, level) - 1e-9)
}

/** Whether one has what a skill costs at a level: its energy, or for one paid in blood more life than that. */
export const canPay = (state, skill, unit, level = 0) => (skill.tune?.pay === 'life' ? unit.life > skillCost(state, skill, unit, level) : unit.energy >= skillCost(state, skill, unit, level))

/** What taking their next 形态 for this fight costs one of the party. */
export const shiftCost = unit => Math.ceil(energyBefore(unit) * SHIFT_COST)

/** Whether the player can still get up from this: once a fight, and only from being brought down. */
export const canRally = state => state.over === 'lost' && !state.rallied && playerOf(state).life === 0 && !playerOf(state).commander

const foeAt = (state, id) => { const unit = id ? unitOf(state, id) : null; return unit?.side === 'foe' && unit.life > 0 ? unit : null }

/** Why an action cannot be done now, or null when it can. The words are the screen's. */
export function refusal(state, action) {
  if (action.kind === 'rally') return (action.who ?? 'player') === 'player' && canRally(state) ? null : 'over'
  if (state.over) return 'over'
  // 缠斗: nothing but its QTE, by the player, until it is over; one that waits on a round (plans/38 解围) is the
  // others' to act in, and the player's QTE comes after it.
  const holdRound = state.hold?.wait === 'round'
  if (state.hold && !holdRound) return action.kind === 'qte' && (action.who ?? 'player') === 'player' ? null : 'hold'
  if (holdRound && (action.kind === 'qte' || (action.who ?? 'player') === 'player')) return 'hold'
  // 压制 (plans/38): its QTE waits for the player.
  if (!state.hold && state.pin?.check) return action.kind === 'qte' && (action.who ?? 'player') === 'player' ? null : 'pin'
  if (action.kind === 'qte') return 'unknown'
  const actor = actorOf(state, action)
  if (!actor || actor.side !== 'player') return 'who'
  if (actor.life <= 0) return 'down'
  if (action.kind === 'pin') {
    if (actor.id !== 'player') return 'who'
    if (!state.pins?.some(pin => pin.name === action.name)) return 'unknown'
    return canPin(state, foeAt(state, action.target)) ? null : 'target'
  }
  if (action.kind === 'subdue') return actor.id === 'player' && state.pin?.depth === HOLD_DEPTH && !state.pin.check && state.pin.to === action.target && foeAt(state, action.target) ? null : 'target'
  if (action.kind === 'rescue') return holdRound && actor.id !== 'player' && !actor.commander && action.target === state.hold.by ? null : 'unknown'
  const foe = foeAt(state, action.target)
  // 指挥: one who leads from behind hands things out, heartens, waits or calls the retreat.
  if (actor.commander && !['item', 'cheer', 'guard', 'flee'].includes(action.kind)) return 'who'
  // 蓄力: one who made ready can only let it go, and nobody else has anything to let go.
  if (actor.windup && action.kind !== 'release') return 'windup'
  if (action.kind === 'release') return actor.windup ? null : 'unknown'
  if (action.kind === 'cheer') return !actor.commander ? 'unknown' : fightersOf(state).some(unit => unit.id === action.target) ? null : 'target'
  if (action.kind === 'resonance') {
    const pair = offeredPair(state, actor)
    if (!pair) return 'unknown'
    return pair.effect === 'dive' ? (foe ? null : 'target') : action.target ? 'target' : null
  }
  if (action.kind === 'attack') return foe ? null : 'target'
  if (action.kind === 'guard') return null
  if (action.kind === 'shift') return !actor.shift ? 'unknown' : actor.energy < shiftCost(actor) ? 'energy' : null
  if (action.kind === 'flee') {
    if (actor.id !== 'player') return 'who'
    return aliveFoes(state).some(item => TIERS[item.tier].flee === null) ? 'boss' : null
  }
  if (action.kind === 'skill') {
    const skill = skillsOf(state, actor).find(item => item.name === action.name)
    if (!skill) return 'unknown'
    const level = action.level ?? 0
    if (!Number.isInteger(level) || level < 0 || (level > 0 && !skill.tune?.levels?.[level])) return 'level'
    if (!canPay(state, skill, actor, level)) return skill.tune?.pay === 'life' ? 'life' : 'energy'
    const rule = SKILLS[skill.kind]
    if (rule.target === 'one') return foe ? null : 'target'
    if (forOne(rule) && action.target && !solo(state) && !partyMember(state, action.target)) return 'target'
    return null
  }
  if (action.kind === 'item') {
    const thing = state.things.find(item => item.name === action.name && item.count > 0)
    if (!thing) return 'unknown'
    if (thing.effect.type === 'cure' && !state.ails.length) return 'nothing'
    if (thing.effect.type === 'damage') return foe ? null : 'target'
    if (action.target && !solo(state) && (!FOR_ANOTHER.has(thing.effect.type) || !partyMember(state, action.target))) return 'target'
    return null
  }
  return 'unknown'
}

/** Whether a skill is given to one of the party: a heal or a ward, not one for all of them. */
const forOne = rule => Boolean(rule && (rule.heal || rule.ward || rule.friend) && rule.target !== 'party')

/**
 * Why a round's commands cannot be given, or null: one each for those of the party who can still act, none for others,
 * each one possible now. A fight of the player alone may be given its one action as it is.
 */
export function roundRefusal(state, commands) {
  const list = Array.isArray(commands) ? commands : [commands]
  if (list.length === 1 && list[0]?.kind === 'rally') return refusal(state, list[0])
  if (state.over) return 'over'
  // 压制 (plans/38): laid on, or its QTE, on its own, between rounds.
  if (list.length === 1 && (list[0]?.kind === 'pin' || (state.pin?.check && !state.hold))) return refusal(state, list[0])
  const holdRound = state.hold?.wait === 'round'
  if (state.hold && !holdRound) return list.length === 1 ? refusal(state, list[0]) : 'hold'
  // A round of a 缠斗 (解围): the player is held and is told nothing.
  const want = alivePartyOf(state).filter(unit => !(holdRound && unit.id === 'player')).map(unit => unit.id)
  const given = list.map(command => command?.who ?? 'player')
  if (given.length !== want.length || want.some(id => !given.includes(id))) return 'commands'
  for (const command of list) {
    if (command.kind === 'rally') return 'over'
    const reason = refusal(state, command)
    if (reason) return reason
  }
  if (state.resonance) {
    const chosen = list.filter(c => c.kind === 'resonance')
    if (chosen.length > 1) return 'resonance'
    if (chosen.length && state.resonance.pairs[chosen[0].who].effect === 'chase' && !canChase(state, list.find(c => (c.who ?? 'player') === 'player'))) return 'target'
  }
  return null
}

export function canChase(state, action) {
  if (action?.kind === 'attack') return true
  if (action?.kind === 'release') return Boolean(foeAt(state, playerOf(state).windup?.target))
  if (action?.kind !== 'skill') return false
  const rule = SKILLS[state.skills.find(s => s.name === action.name)?.kind]
  return Boolean(rule?.power && rule.target === 'one' && !rule.windup)
}

/** Whether an action needs a foe picked. */
export function needsTarget(state, action) {
  const actor = actorOf(state, action) ?? playerOf(state)
  if (action.kind === 'resonance') return offeredPair(state, actor)?.effect === 'dive'
  if (action.kind === 'attack' || action.kind === 'rescue' || action.kind === 'subdue' || action.kind === 'pin') return true
  if (action.kind === 'skill') return SKILLS[skillsOf(state, actor).find(item => item.name === action.name)?.kind]?.target === 'one'
  if (action.kind === 'item') return state.things.find(item => item.name === action.name)?.effect.type === 'damage'
  return false
}

/** Whether an action may be given to one of the party (a heal, a draught): then the page asks for whom. */
export function needsFriend(state, action) {
  if (solo(state)) return false
  const actor = actorOf(state, action) ?? playerOf(state)
  if (action.kind === 'cheer') return true
  if (action.kind === 'skill') return forOne(SKILLS[skillsOf(state, actor).find(item => item.name === action.name)?.kind])
  if (action.kind === 'item') return FOR_ANOTHER.has(state.things.find(item => item.name === action.name)?.effect.type)
  return false
}

// In a fight of the party, what an event says of who did it; a fight of the player alone says it as it always did.
const byOf = (state, unit) => (solo(state) ? {} : { by: unit.id })

function blow(state, unit, foe, power, events, stat = 'body') {
  // 暴击 (an add): likelier, while the skill that carries it is being used.
  const crit = random(state) < CRIT_CHANCE + (unit.bonus?.crit ?? 0) + (unit.critUp ?? 0)
  const swing = 0.9 + random(state) * 0.2
  const cornered = unit.bonus?.fury && unit.life < unit.maxLife * CORNERED ? 1 + unit.bonus.fury : 1
  // 类型克制: the skill's own type, or that of whoever strikes. No dice are rolled for it.
  const edge = edgeOf(state, unit.hitsAs ?? unit.type, foe.type)
  const dealt = Math.max(1, Math.round(BLOW * (1 + 0.1 * unit.modifiers[stat]) * (1 + (unit.bonus?.attack ?? 0)) * (unit.lift?.deal ?? 1) * cornered * (unit.boost > 0 ? unit.boostBy ?? BOOST : 1) * power * swing * (crit ? CRIT : 1) * (1 + (foe.open > 0 ? foe.openBy : 0)) * (unit.weak > 0 ? 1 - unit.weakBy : 1) * (edge ? EDGE[edge] : 1) * (unit.might ? 1 + unit.might : 1)))
  // 护体 (plans/38): what of it gets through, and what it does to the 护体 or the 回气 on the way.
  const { amount, extra, broke } = guarded(state, unit, foe, dealt)
  foe.life = Math.max(0, foe.life - amount)
  events.push({ type: 'hit', ...byOf(state, unit), target: foe.id, amount, crit, life: foe.life, ...(edge ? { edge } : {}), ...extra })
  if (crit) state.moments.push({ round: state.round, kind: 'crit', foe: foe.name, ...(unit.id === 'player' ? {} : { who: unit.name }) })
  if (foe.life === 0) events.push({ type: 'down', target: foe.id })
  else if (broke) breakGuard(state, foe, broke, events)
}

const giveLife = (state, unit, share, events, from = unit) => {
  if (unit.life === 0) {
    unit.life = Math.max(1, Math.round(unit.maxLife * Math.min(share, REVIVE_LIFE)))
    events.push({ type: 'revive', ...byOf(state, from), target: unit.id, life: unit.life })
    return
  }
  const amount = Math.min(unit.maxLife - unit.life, Math.round(unit.maxLife * share))
  unit.life += amount
  events.push({ type: 'heal', ...(solo(state) ? {} : { by: from.id, target: unit.id }), amount, life: unit.life })
}

const giveEnergy = (state, unit, share, events, from = unit) => {
  const amount = Math.min(unit.maxEnergy - unit.energy, Math.round(unit.maxEnergy * share))
  unit.energy += amount
  events.push({ type: 'energy', ...(solo(state) ? {} : { by: from.id, target: unit.id }), amount, energy: unit.energy })
}

const giveBoost = (state, unit, events, from = unit) => {
  unit.boost = BOOST_ROUNDS
  if (unit.boostBy) delete unit.boostBy
  events.push({ type: 'status', ...(solo(state) ? {} : { by: from.id }), target: unit.id, status: 'boost' })
}

/** 时机: what is due of one's 特性 when `on` happens; `foe` the one it was about, `friend` the one in need. Told only when something came of it. */
function cued(state, unit, on, events, { foe = null, friend = null } = {}) {
  const { cue } = unit
  if (!cue || cue.on !== on || unit.life <= 0) return
  const size = cueSize(cue)
  const said = []
  const foes = foe ? [foe].filter(one => one.life > 0) : aliveFoes(state)
  const told = (target, status, more = {}) => said.push({ type: 'status', by: unit.id, target: target.id, status, ...more })
  const held = { expose: 'open', weaken: 'weak', slow: 'slow', poison: 'poison' }[cue.do]
  if (held) for (const one of foes) {
    // One it holds already as hard is not told of again at every blow.
    const fresh = !(one[held] > 0) || (one[`${held}By`] ?? 1) < size
    if (!fresh && on !== 'start') { one[held] = Math.max(one[held], STATUS_ROUNDS); continue }
    one[held] = STATUS_ROUNDS
    one[`${held}By`] = size
    told(one, cue.do)
  }
  if (cue.do === 'interrupt') for (const one of foes) if (one.charging) {
    one.charging = false
    told(one, 'interrupt')
  }
  if (cue.do === 'dodge' && !(unit.phase > 0)) {
    unit.phase = 1
    unit.phaseFor = on === 'round' ? 1 : 3
    unit.phaseChance = size
    // Each round anew is what they are like, not news.
    if (on !== 'round') told(unit, 'phase', { amount: 1 })
  }
  if (cue.do === 'might') {
    unit.might = Math.round(((unit.might ?? 0) + size) * 1000) / 1000
    told(unit, 'might', { amount: unit.might })
  }
  if (cue.do === 'surge' && unit.energy < unit.maxEnergy) giveEnergy(state, unit, size, said)
  if (cue.do === 'strike' && foes.length) blow(state, unit, foes[0], size, said)
  const party = friend ? [friend] : alivePartyOf(state)
  if (cue.do === 'heal') for (const one of party) if (one.life > 0 && one.life < one.maxLife) giveLife(state, one, size, said, unit)
  if (cue.do === 'ward') for (const one of party) if (one.life > 0) {
    one.ward = Math.max(one.ward > 0 ? one.ward : 0, Math.round(lifeBefore(one) * size))
    one.wardFor = STATUS_ROUNDS
    told(one, 'ward', { amount: one.ward })
  }
  // 全队回气 is told in one line, as it may come every round.
  const rested = cue.do === 'energy' ? party.filter(one => one.energy < one.maxEnergy) : []
  for (const one of rested) one.energy = Math.min(one.maxEnergy, one.energy + Math.max(1, Math.round(one.maxEnergy * size)))
  if (said.length || rested.length) events.push({ type: 'cue', by: unit.id, on, ...(cue.name ? { name: cue.name } : {}), ...(rested.length ? { energies: rested.map(one => [one.id, one.energy]) } : {}) }, ...said)
}

/** What one's own action set off: a foe hit, a 暴击, one brought down. */
function cuedByAct(state, unit, from, events) {
  if (!unit.cue) return
  const mine = events.slice(from)
  const hits = mine.filter(event => event.type === 'hit' && event.by === unit.id)
  if (unit.cue.on === 'hit') for (const id of new Set(hits.map(event => event.target))) cued(state, unit, 'hit', events, { foe: unitOf(state, id) })
  if (hits.some(event => event.crit)) cued(state, unit, 'crit', events)
  if (mine.some(event => event.type === 'down')) cued(state, unit, 'kill', events)
}

/** And what came of a blow on one of the party: for the one struck, for the others, and for whoever minds one brought low. */
function cuedByBlow(state, victim, foe, events) {
  if (solo(state)) return
  cued(state, victim, 'struck', events, { foe })
  for (const unit of alivePartyOf(state)) {
    if (unit === victim || !unit.cue) continue
    if (foe.life > 0) cued(state, unit, 'friend', events, unit.cue.do === 'strike' ? { foe } : { friend: victim })
    if (victim.life > 0 && victim.life < victim.maxLife * CUE_LOW && !unit.helped) {
      if (unit.cue.on === 'low') unit.helped = true
      cued(state, unit, 'low', events, { friend: victim })
    }
  }
}

/** Who a heal, a draught or a blessing is for: the one named, if they stand with the party, or the one who gives it. */
const friendOf = (state, unit, target) => partyMember(state, target) ?? unit

function useSkill(state, unit, skill, target, events, friend, level = 0) {
  const rule = ruleOf(skill)
  const cost = skillCost(state, skill, unit, level)
  // 以血代蓝: paid in life, never the last of it.
  const blood = skill.tune?.pay === 'life'
  if (blood) unit.life = Math.max(1, unit.life - cost)
  else unit.energy -= cost
  const x = levelX(skill, level)
  events.push({ type: 'skill', ...byOf(state, unit), name: skill.name, energy: unit.energy, ...(blood ? { paid: cost, life: unit.life } : {}), ...(level ? { level, x } : {}) })
  // The player's are the fight's to tell; the others keep their own.
  if (unit.id === 'player') state.used[`skill:${skill.name}`] = (state.used[`skill:${skill.name}`] ?? 0) + 1
  else {
    if (!(unit.usedSkills ?? []).includes(skill.name)) unit.usedSkills = [...(unit.usedSkills ?? []), skill.name]
    unit.uses = { ...(unit.uses ?? {}), [skill.name]: (unit.uses?.[skill.name] ?? 0) + 1 }
  }
  // What use has made of it (growth.js): a skill come further does more.
  const adds = skill.adds ?? []
  const sized = id => { const add = adds.find(item => item.id === id); return add ? addSize(add) : 0 }
  const has = id => adds.some(item => item.id === id)
  // 倍率: so many times what it does; numbers its author set are not made lighter for its adds.
  const grown = (skill.power ?? 1) * (setByHand(skill) ? 1 : addWeight(adds)) * x
  // 反噬: paid before anything comes of it, and never the last of one's life.
  if (has('recoil')) {
    const amount = Math.min(unit.life - 1, Math.max(1, Math.round(unit.maxLife * sized('recoil'))))
    if (amount > 0) {
      unit.life -= amount
      events.push({ type: 'recoil', target: unit.id, amount, life: unit.life })
    }
  }
  const whom = friend ?? unit
  const by = solo(state) ? {} : { by: unit.id }
  if (rule.heal) for (const one of rule.target === 'party' ? alivePartyOf(state) : [whom]) giveLife(state, one, rule.heal * grown, events, unit)
  if (rule.ward) for (const one of rule.target === 'party' ? alivePartyOf(state) : [whom]) {
    one.ward = Math.max(1, Math.round(lifeBefore(one) * rule.ward * grown))
    one.wardFor = rule.rounds ?? STATUS_ROUNDS
    events.push({ type: 'status', ...by, target: one.id, status: 'ward', amount: one.ward })
  }
  // 格挡: more of it on what is left of the last, until its holder next acts.
  if (rule.block) {
    whom.block = (whom.block > 0 ? whom.block : 0) + Math.max(1, Math.round(lifeBefore(whom) * rule.block * grown))
    whom.blockFor = 2
    events.push({ type: 'status', ...by, target: whom.id, status: 'block', amount: whom.block })
  }
  if (rule.count) {
    whom.phase = rule.count
    whom.phaseFor = rule.rounds
    whom.phaseChance = rule.chance
    events.push({ type: 'status', ...by, target: whom.id, status: 'phase', amount: rule.count })
  }
  if (rule.counter) {
    unit.counter = rule.rounds
    unit.counterBy = rule.counter * (skill.power ?? 1)
    events.push({ type: 'status', ...by, target: unit.id, status: 'counter' })
  }
  if (rule.thorns) {
    unit.thorns = rule.rounds
    unit.thornsBy = rule.thorns * (skill.power ?? 1)
    events.push({ type: 'status', ...by, target: unit.id, status: 'thorns' })
  }
  if (rule.might) {
    unit.might = Math.round(((unit.might ?? 0) + rule.might * (skill.power ?? 1)) * 1000) / 1000
    events.push({ type: 'status', ...by, target: unit.id, status: 'might', amount: unit.might })
  }
  // 净化: the worst of what ails the player goes, when what was given reaches them.
  if (has('cleanse') && state.ails.length && (rule.target === 'party' || whom.id === 'player')) cure(state, events)
  // And what a foe's blows left on those it reaches.
  if (has('cleanse')) for (const one of rule.target === 'party' ? alivePartyOf(state) : [whom]) shake(one, events)
  // 先手: first in the next round, where there is an order to be first in.
  if (has('first') && !solo(state)) {
    unit.quick = 2
    events.push({ type: 'status', by: unit.id, target: unit.id, status: 'first' })
  }
  if (rule.status === 'boost') {
    giveBoost(state, unit, events)
    // 自定义数值: how much more, and for how long.
    if (rule.lift !== undefined) unit.boostBy = 1 + rule.lift * (skill.power ?? 1)
    if (rule.rounds) unit.boost = rule.rounds
  }
  if (rule.status === 'rally') {
    for (const one of alivePartyOf(state)) {
      // One who has 蓄势 of their own keeps the more of the two.
      if (rule.lift !== undefined) {
        const lift = 1 + rule.lift * (skill.power ?? 1)
        if (!(one.boost > 0 && (one.boostBy ?? BOOST) > lift)) one.boostBy = lift
      } else if (!(one.boost > 0 && !one.boostBy)) one.boostBy = RALLY
      one.boost = rule.rounds ?? BOOST_ROUNDS
    }
    events.push({ type: 'status', ...by, target: unit.id, status: 'rally' })
  }
  if (rule.status === 'taunt') {
    unit.taunt = rule.rounds ?? STATUS_ROUNDS
    events.push({ type: 'status', ...by, target: unit.id, status: 'taunt' })
  }
  // 擒技: the player's drags the foe into a 缠斗; another of the party has no QTE to play, and strikes.
  if (rule.hold) {
    if (unit.id === 'player') playerHolds(state, unit, skill, target, events)
    else blow(state, unit, target, 1, events)
    return
  }
  if (!rule.power) return
  // 蓄力: made ready now, let go on their next action.
  if (rule.windup) {
    unit.windup = { name: skill.name, skill, power: rule.power * grown, ...(target ? { target: target.id } : {}) }
    events.push({ type: 'status', ...by, target: unit.id, status: 'windup' })
    return
  }
  strikeWith(state, unit, skill, rule, rule.power * grown, target, events)
}

/** What a skill that strikes does with its blow (`power`, all that makes it more counted in), and what its adds leave. */
function strikeWith(state, unit, skill, rule, power, target, events) {
  const adds = skill.adds ?? []
  const sized = id => { const add = adds.find(item => item.id === id); return add ? addSize(add) : 0 }
  const has = id => adds.some(item => item.id === id)
  const roundsOf = id => adds.find(item => item.id === id)?.rounds ?? STATUS_ROUNDS
  // 多段: as many blows as it says, each its share of the whole and a little more.
  const hits = has('multi') ? sized('multi') : rule.hits ?? 1
  const each = has('multi') ? (power * (rule.hits ?? 1) * (1 + MULTI_MORE * (hits - 1))) / hits : power
  if (has('crit')) unit.critUp = sized('crit')
  let dealt = 0
  for (const foe of rule.target === 'all' ? aliveFoes(state) : [target]) {
    const before = foe.life
    const finishing = rule.finish && foe.life < foe.maxLife * FINISH_AT ? rule.finish : 1
    for (let i = 0; i < hits && foe.life > 0; i++) blow(state, unit, foe, each * finishing, events, 'mind')
    dealt += before - foe.life
    if (foe.life > 0 && rule.status === 'poison') {
      foe.poison = POISON_ROUNDS
      if (foe.poisonBy) delete foe.poisonBy
      events.push({ type: 'status', target: foe.id, status: 'poison' })
    }
    if (foe.life > 0 && rule.status === 'stun' && random(state) < STUN_CHANCE) {
      foe.stun = 1
      foe.charging = false
      events.push({ type: 'status', target: foe.id, status: 'stun' })
    }
    if (foe.life === 0 || !adds.length) continue
    // 处决: one not a 首领, brought low enough, may be ended there.
    if (has('execute') && foe.tier !== 'boss' && foe.life < foe.maxLife * (adds.find(item => item.id === 'execute').below ?? EXECUTE_BELOW) && random(state) < sized('execute')) {
      foe.life = 0
      events.push({ type: 'execute', ...byOf(state, unit), target: foe.id })
      events.push({ type: 'down', target: foe.id })
      continue
    }
    if (has('interrupt') && foe.charging) {
      foe.charging = false
      events.push({ type: 'status', target: foe.id, status: 'interrupt' })
    }
    // 打断 (plans/38): a 起手 comes to nothing too.
    if (has('interrupt') && foe.tell) tellStopped(state, foe, 'interrupt', events)
    if (has('seal')) {
      foe.seal = sized('seal')
      foe.charging = false
      events.push({ type: 'status', target: foe.id, status: 'seal' })
    }
    if (has('poison')) {
      foe.poison = roundsOf('poison')
      foe.poisonBy = sized('poison')
      events.push({ type: 'status', target: foe.id, status: 'poison' })
    }
    if (has('stun') && random(state) < sized('stun') * (foe.tier === 'boss' ? BOSS_STUN : 1)) {
      foe.stun = 1
      foe.charging = false
      events.push({ type: 'status', target: foe.id, status: 'stun' })
    }
    for (const [id, held] of [['weaken', 'weak'], ['expose', 'open'], ['slow', 'slow']]) {
      if (!has(id)) continue
      foe[held] = roundsOf(id)
      foe[`${held}By`] = sized(id)
      events.push({ type: 'status', target: foe.id, status: id })
    }
  }
  if (unit.critUp) delete unit.critUp
  if (!dealt) return
  if (has('leech') && unit.life < unit.maxLife) {
    const amount = Math.min(unit.maxLife - unit.life, Math.max(1, Math.round(dealt * sized('leech'))))
    unit.life += amount
    events.push({ type: 'heal', ...(solo(state) ? {} : { by: unit.id, target: unit.id }), amount, life: unit.life })
  }
  if (has('surge') && unit.energy < unit.maxEnergy) giveEnergy(state, unit, sized('surge'), events)
}

/** What a foe's blows left on one of the party goes: said only when there was something. */
function shake(unit, events) {
  if (!(unit.poison > 0 || unit.weak > 0 || unit.open > 0 || unit.stun > 0)) return
  for (const held of ['poison', 'weak', 'open', 'stun']) if (unit[held] > 0) unit[held] = 0
  events.push({ type: 'cleansed', target: unit.id })
}

/** The worst of what holds the player back goes, here and on the sheet afterwards. */
function cure(state, events) {
  const player = playerOf(state)
  const ail = worstAil(state.ails)
  const left = state.ails.filter(item => item !== ail)
  player.modifiers = Object.fromEntries(Object.entries(player.modifiers).map(([stat, value]) => [stat, value + marredBy([...state.ails, ...state.strain], stat) - marredBy([...left, ...state.strain], stat)]))
  state.ails = left
  state.cured.push(ail.name)
  events.push({ type: 'cure', name: ail.name })
}

function useThing(state, unit, thing, target, events, friend) {
  thing.count -= 1
  state.used[thing.name] = (state.used[thing.name] ?? 0) + 1
  events.push({ type: 'item', ...byOf(state, unit), name: thing.name })
  const { type, size } = thing.effect
  const whom = friend ?? unit
  if (type === 'heal') giveLife(state, whom, ITEM_HEAL[size], events, unit)
  else if (type === 'energy') giveEnergy(state, whom, ITEM_ENERGY[size], events, unit)
  else if (type === 'cure') cure(state, events)
  else if (type === 'boost') giveBoost(state, whom, events, unit)
  else if (type === 'damage') {
    target.life = Math.max(0, target.life - BLOW * ITEM_DAMAGE[size])
    events.push({ type: 'hit', ...byOf(state, unit), target: target.id, amount: BLOW * ITEM_DAMAGE[size], crit: false, life: target.life })
    if (target.life === 0) events.push({ type: 'down', target: target.id })
  }
}

function tryToFlee(state, events) {
  const player = playerOf(state)
  const dc = Math.max(...aliveFoes(state).map(foe => TIERS[foe.tier].flee + gapOf(foe).flee))
  const roll = 1 + Math.floor(random(state) * 20)
  const result = judge(roll, player.modifiers.grace + (player.bonus?.flee ?? 0), dc)
  events.push({ type: 'flee', ...result })
  if (result.tier !== 'fail') state.over = 'fled'
}

/** Whom the one holding the player strikes in a round of the 缠斗: one of the others who can be reached, or none. */
function holdVictim(state) {
  const others = fightersOf(state).filter(unit => unit.id !== 'player')
  return others.length ? others[Math.floor(random(state) * others.length)] : null
}

/** Whom a foe strikes: the player, when they stand alone; else one of the party, a guard more likely than the rest. */
function victimOf(state) {
  if (solo(state)) return playerOf(state)
  const alive = fightersOf(state)
  const weights = alive.map(unit => (unit.guarding ? GUARD_DRAW : 1) * (unit.taunt > 0 ? TAUNT_DRAW : 1))
  let roll = random(state) * weights.reduce((sum, weight) => sum + weight, 0)
  for (let i = 0; i < alive.length; i++) {
    roll -= weights[i]
    if (roll < 0) return alive[i]
  }
  return alive[alive.length - 1]
}

function foeActs(state, foe, events, joint) {
  if (foe.stun > 0) {
    foe.stun -= 1
    events.push({ type: 'stunned', by: foe.id, ...(foe.late ? { late: true } : {}) })
    delete foe.late
    // 打断 (plans/38): a 起手 does not outlast it.
    if (foe.tell) tellStopped(state, foe, 'stun', events)
    return
  }
  // 破防 (plans/38): it reels, and the action is lost.
  if (foe.lose) {
    delete foe.lose
    events.push({ type: 'reeling', by: foe.id })
    return
  }
  // 缠缚 (a 压制技): it acts every other round at the second 层, not at all at the third.
  const bound = pinned(state, foe, 'bind')
  if (bound >= 3 || (bound === 2 && state.round % 2 === 0)) {
    events.push({ type: 'bound', by: foe.id, depth: bound })
    return
  }
  const tier = TIERS[foe.tier]
  const charged = foe.charging
  const player = playerOf(state)
  // 起手 (plans/38): the 擒技 it showed comes now, unless the player is in another's 缠斗 or out of the fight.
  if (state.guard && foe.tell) {
    const tell = foe.tell
    delete foe.tell
    if (!state.hold && player.life > 0 && !player.commander) {
      foeHolds(state, foe, events, tell)
      return
    }
  }
  // 擒技: now and then in place of a blow, on the player alone (whom the screen plays QTEs for), while it is not
  // making ready, not sealed, not resting from the last, and nobody is in a 缠斗 already. With 护体 it is shown first.
  if (foe.holds && !charged && !state.hold && !(foe.seal > 0) && !(foe.holdRest > 0) && !player.commander && player.life > 0 && (!state.guard || canTell(state, foe)) && (solo(state) || victimOf(state) === player) && (foe.holdFirst === true || random(state) < HOLD_TRY[foe.tier])) {
    if (state.guard) foeTells(state, foe, events)
    else foeHolds(state, foe, events)
    return
  }
  // 压制技 that keep it from making ready, and from what its blows leave.
  const disarmed = pinned(state, foe, 'disarm')
  const sealed = foe.sealedMoves ?? 0
  // 封印: a sealed foe cannot make ready.
  if (!charged && tier.charges && !(foe.seal > 0) && !disarmed && sealed < 2 && random(state) < CHARGE_CHANCE) {
    foe.charging = true
    events.push({ type: 'charge', by: foe.id })
    return
  }
  foe.charging = false
  // 倒戈 (a 压制技): its blow may go to one of its own.
  const turning = pinned(state, foe, 'turn')
  const own = turning ? aliveFoes(state).filter(other => other !== foe) : []
  if (own.length && random(state) < PIN_TURN[turning - 1]) {
    strikeOwn(state, foe, own[Math.floor(random(state) * own.length)], 1, events)
    return
  }
  // 解围 (plans/38): the one holding the player turns on those who come at it, with this 层's moves.
  const holding = state.hold?.wait === 'round' && state.hold.by === foe.id
  const layerMoves = holding ? foe.holds?.find(item => item.name === state.hold.name)?.layers?.[state.hold.depth - 1]?.moves ?? [] : []
  let victim = holding ? holdVictim(state) : victimOf(state)
  if (!victim) {
    events.push({ type: 'grips', by: foe.id })
    return
  }
  // 护卫: one of the others may step in front. Rolled only where someone can, so a fight with none rolls what it did.
  const shield = solo(state) ? null : fightersOf(state).find(unit => unit !== victim && unit.bonus?.cover && random(state) < unit.bonus.cover)
  if (shield) {
    events.push({ type: 'cover', by: shield.id, target: victim.id })
    victim = shield
  }
  // 身法压制: a foe of a lower rank misses them now and then (growth's evade), shown as a dodge.
  if (victim.bonus?.evade && (foe.gap ?? 0) < 0 && random(state) < victim.bonus.evade) {
    events.push({ type: 'phased', by: foe.id, ...(solo(state) ? {} : { target: victim.id }), left: victim.phase ?? 0, dodge: true, evade: true, ...(charged ? { charged: true } : {}) })
    return
  }
  // 虚化: the blow passes through them, while they have passes left; at less than a sure chance it may not (闪避).
  if (victim.phase > 0 && (victim.phaseChance >= 1 || random(state) < victim.phaseChance)) {
    victim.phase -= 1
    if (!victim.phase) victim.phaseFor = 0
    events.push({ type: 'phased', by: foe.id, ...(solo(state) ? {} : { target: victim.id }), left: victim.phase, ...(victim.phaseChance < 1 ? { dodge: true } : {}), ...(charged ? { charged: true } : {}) })
    return
  }
  // 缠斗的形态 (plans/38): a 层 may leave its next blow sure to be a 暴击.
  const crit = random(state) < CRIT_CHANCE || foe.critNext === true
  delete foe.critNext
  const swing = 0.75 + random(state) * 0.5
  const rage = tier.rages && !charged && foe.life < foe.maxLife / 2 ? RAGE : 1
  const armour = Math.max(0.2, 1 - ARMOUR * victim.modifiers.body) * (1 - (victim.bonus?.guard ?? 0)) * (victim.lift?.take ?? 1) * (victim.taunt > 0 ? 1 - TAUNT_GUARD : 1)
  // 类型克制: the foe's type against that of whom it strikes.
  const edge = edgeOf(state, foe.type, victim.type)
  let amount = Math.max(1, Math.round(lifeBefore(victim) * foe.damage * DIFFICULTY[state.difficulty] * armour * swing * rage * (charged ? 2 : 1) * (crit ? CRIT : 1) * (victim.guarding ? GUARD : 1) * (foe.weak > 0 ? 1 - foe.weakBy : 1) * (victim.open > 0 ? 1 + victim.openBy : 1) * (edge ? EDGE_TAKEN[edge] : 1) * (foe.fury ? 1 + foe.fury : 1) * (1 - (PIN_WEAKEN[pinned(state, foe, 'weaken') - 1] ?? 0)) * (disarmed >= 3 ? DISARMED : 1)))
  // 格挡: what is left of it comes off the blow before anything else.
  const blocking = victim.block > 0
  if (blocking) {
    const held = Math.min(victim.block, amount)
    victim.block -= held
    amount -= held
    events.push({ type: 'blocked', target: victim.id, amount: held, left: victim.block })
  }
  // 护盾: what it can still take comes off the blow first.
  if (victim.ward > 0 && amount > 0) {
    const held = Math.min(victim.ward, amount)
    victim.ward -= held
    amount -= held
    events.push({ type: 'warded', target: victim.id, amount: held, left: victim.ward })
  }
  const absorbed = absorb(joint, victim, amount, events)
  amount -= absorbed
  // 不屈: the first blow that would bring them down in a fight leaves them standing, on 1 point or, from a later form
  // (a share for `stand`), on that much of their most life: never more than they had before the blow.
  const stands = victim.bonus?.stand && !victim.stood && amount >= victim.life
  if (stands) victim.stood = true
  const left = typeof victim.bonus?.stand === 'number' ? Math.max(1, Math.min(victim.life, Math.round((victim.maxLife ?? 1) * victim.bonus.stand))) : 1
  victim.life = stands ? left : Math.max(0, victim.life - amount)
  events.push({ type: 'struck', by: foe.id, ...(solo(state) ? {} : { target: victim.id }), amount, crit, charged, life: victim.life, ...(edge ? { edge } : {}), ...(blocking && !amount ? { blocked: true } : {}), ...(layerMoves.length ? { move: layerMoves[state.round % layerMoves.length] } : {}) })
  if (stands) events.push({ type: 'stand', target: victim.id })
  // 招式效果: what a blow that got through leaves on one still standing.
  // 封印: what its blows would leave is held back.
  if (foe.adds && amount > 0 && !(foe.seal > 0) && sealed < 3 && disarmed < 2) afflict(state, foe, victim, amount, events)
  if (charged) state.moments.push({ round: state.round, kind: 'charged', foe: foe.name })
  if (absorbed && victim.life > 0) pairedHit(joint, state, foe, events, blow)
  // 荆棘 and 反击: what striking them costs the foe, while they stand.
  if (victim.life > 0 && victim.thorns > 0 && foe.life > 0) {
    const hurt = Math.max(1, Math.round(BLOW * victim.thornsBy))
    foe.life = Math.max(0, foe.life - hurt)
    events.push({ type: 'thorns', by: victim.id, target: foe.id, amount: hurt, life: foe.life })
    if (foe.life === 0) events.push({ type: 'down', target: foe.id })
  }
  if (victim.life > 0 && victim.counter > 0 && foe.life > 0) {
    events.push({ type: 'counter', by: victim.id, target: foe.id })
    blow(state, victim, foe, victim.counterBy, events)
  }
  // 剑架 (a 压制技): striking the player is struck back, 内劲, and its 回气 the lower for it.
  if (victim.id === 'player' && victim.life > 0 && foe.life > 0 && pinned(state, foe, 'counter')) {
    events.push({ type: 'counter', by: victim.id, target: foe.id })
    victim.forceAs = '内劲'
    blow(state, victim, foe, PIN_COUNTER.power, events)
    delete victim.forceAs
    if (state.pin) state.pin.gauge = Math.max(0, Math.round((state.pin.gauge - PIN_COUNTER.gauge) * 1000) / 1000)
  }
  cuedByBlow(state, victim, foe, events)
  if (victim.life === 0 && !solo(state)) {
    victim.fell = true
    events.push({ type: 'fallen', target: victim.id })
    if (victim.id !== 'player') state.moments.push({ round: state.round, kind: 'fallen', who: victim.name })
  }
}

/** What a foe's blow leaves behind, on whom it struck and on itself. Rolled only for a foe that may stun. */
function afflict(state, foe, victim, amount, events) {
  const sized = id => { const add = foe.adds.find(item => item.id === id); return add ? foeAddSize(add) : 0 }
  if (sized('leech') && foe.life < foe.maxLife) {
    const back = Math.min(foe.maxLife - foe.life, Math.max(1, Math.round(amount * sized('leech'))))
    foe.life += back
    events.push({ type: 'drain', by: foe.id, amount: back, life: foe.life })
  }
  if (victim.life <= 0) return
  if (sized('poison')) {
    victim.poison = POISON_ROUNDS
    victim.poisonBy = sized('poison')
    events.push({ type: 'afflict', by: foe.id, target: victim.id, status: 'poison' })
  }
  // One round more than a foe bears them: these are counted down at the end of the round they came in.
  for (const [id, held] of [['weaken', 'weak'], ['expose', 'open']]) {
    if (!sized(id)) continue
    victim[held] = STATUS_ROUNDS + 1
    victim[`${held}By`] = sized(id)
    events.push({ type: 'afflict', by: foe.id, target: victim.id, status: id })
  }
  if (sized('stun') && !(victim.stun > 0) && !(victim.dazed > 0) && random(state) < sized('stun')) {
    victim.stun = 1
    victim.dazed = DAZED_ROUNDS + 1
    events.push({ type: 'afflict', by: foe.id, target: victim.id, status: 'stun' })
  }
}

function endRound(state, events) {
  for (const foe of aliveFoes(state)) for (const held of ['weak', 'open', 'slow', 'seal', 'holdRest']) if (foe[held] > 0) foe[held] -= 1
  if (state.guard) guardRound(state, events)
  for (const foe of aliveFoes(state)) {
    if (foe.poison <= 0) continue
    foe.poison -= 1
    // Not made more for a party, though its foes have more life: it is one member's doing, as their blows are, and
    // those are not made more either (made 3.7 times as much for four, one who poisons did the work of the party).
    const amount = Math.max(1, Math.round(BLOW * (foe.poisonBy ?? POISON)))
    foe.life = Math.max(0, foe.life - amount)
    events.push({ type: 'poison', target: foe.id, amount, life: foe.life })
    if (foe.life === 0) events.push({ type: 'down', target: foe.id })
  }
  for (const unit of partyOf(state)) {
    // What a foe's blows left: it wears off, and the 持续伤害 takes its share, never the last of one's life.
    for (const held of ['weak', 'open', 'dazed']) if (unit[held] > 0) unit[held] -= 1
    if (unit.poison > 0) {
      unit.poison -= 1
      const amount = Math.min(unit.life - 1, Math.max(1, Math.round(lifeBefore(unit) * unit.poisonBy)))
      if (unit.life > 0 && amount > 0) {
        unit.life -= amount
        events.push({ type: 'sap', target: unit.id, amount, life: unit.life })
      }
    }
    unit.guarding = false
    if (unit.boost > 0) unit.boost -= 1
    if (unit.boostBy && !unit.boost) delete unit.boostBy
    if (unit.taunt > 0) unit.taunt -= 1
    if (unit.wardFor > 0 && --unit.wardFor === 0) unit.ward = 0
    // 自由技能: what one's own skills left on them wears off.
    if (unit.blockFor > 0 && --unit.blockFor === 0) unit.block = 0
    if (unit.phaseFor > 0 && --unit.phaseFor === 0) unit.phase = 0
    for (const held of ['counter', 'thorns', 'quick']) if (unit[held] > 0) unit[held] -= 1
    // 回复: a little back each round, while there are foes left to need it against.
    if (unit.bonus?.regen && unit.life > 0 && unit.life < unit.maxLife && aliveFoes(state).length) giveLife(state, unit, unit.bonus.regen, events)
    // 能量耗尽: a form that feeds on energy takes its share, from the round after it was taken; with none to take it is lost.
    if (unit.back && unit.life > 0 && aliveFoes(state).length) {
      const cost = Math.ceil(energyBefore(unit) * SHIFT_UPKEEP)
      if (unit.back.fresh) delete unit.back.fresh
      else if (unit.energy >= cost) {
        unit.energy -= cost
        events.push({ type: 'upkeep', target: unit.id, amount: cost, energy: unit.energy })
      } else {
        const { bonus, skills, type } = unit.back
        if (bonus) unit.bonus = bonus
        else delete unit.bonus
        if (unit.id === 'player') state.skills = skills
        else unit.skills = skills
        if (type) unit.type = type
        else delete unit.type
        events.push({ type: 'revert', by: unit.id, name: unit.shifted })
        unit.reverted = unit.shifted
        delete unit.shifted
        delete unit.shift
        delete unit.back
      }
    }
  }
}

/**
 * 护体 at the end of a round (plans/38): one broken comes back after its rounds at half; one not struck this round
 * mends a little; a foe held by a 压制 mends nothing, and its 回气 rises instead.
 */
function guardRound(state, events) {
  for (const foe of aliveFoes(state)) {
    if (foe.reel > 0) foe.reel -= 1
    if (!foe.layers || pinOn(state, foe) || state.pin?.to === foe.id) continue
    for (const layer of foe.layers) {
      if (layer.down > 0) {
        layer.down -= 1
        if (layer.down) continue
        layer.left = Math.max(layer.left, Math.round(layer.max * GUARD_BACK))
        layer.tried = false
        events.push({ type: 'guardBack', target: foe.id, guard: layer.type, left: layer.left })
      } else if (foe.struck !== state.round && layer.left < layer.max) layer.left = Math.min(layer.max, layer.left + Math.max(1, Math.round(layer.max * GUARD_MEND)))
    }
  }
  pinRound(state, events)
}

/** Up again with what is left, at a price the sheet settles afterwards. The foes do not get a blow in for it. */
function rally(state, events) {
  const player = playerOf(state)
  state.over = null
  state.rallied = true
  player.life = Math.round(player.maxLife * RALLY_LIFE)
  player.energy = player.maxEnergy
  events.push({ type: 'rally', life: player.life, energy: player.energy })
}

/** One of the party does what they were told. A foe gone down by now is passed over for the next one standing. */
function act(state, unit, command, events) {
  const kind = command.kind
  // 格挡 holds until its holder acts again.
  if (unit.blockFor === 1) {
    unit.block = 0
    unit.blockFor = 0
  }
  let target = command.target ? unitOf(state, command.target) : null
  if (target?.side === 'foe' && target.life === 0) target = aliveFoes(state)[0] ?? null
  const friend = command.target ? partyMember(state, command.target) : null
  if (kind === 'attack') blow(state, unit, target, 1, events)
  else if (kind === 'rescue') {
    // 解围 (plans/38): a blow at the one holding the player, and the player's next QTE the easier for it.
    if (!state.hold || target?.id !== state.hold.by || target.life <= 0) return blow(state, unit, target ?? weakest(state), 1, events)
    state.hold.rescues = (state.hold.rescues ?? 0) + 1
    events.push({ type: 'rescue', by: unit.id, target: target.id })
    blow(state, unit, target, 1, events)
  } else if (kind === 'subdue') {
    if (state.pin && target?.id === state.pin.to && target.life > 0) subdue(state, unit, target, events)
    else if (target) blow(state, unit, target, 1, events)
  } else if (kind === 'guard') {
    // Already braced at the start of the round: only the breath it gives back is left.
  } else if (kind === 'flee') tryToFlee(state, events)
  else if (kind === 'cheer') {
    if (!friend || friend.life <= 0) return
    // One who is already hitting as hard as a skill makes them goes on doing so.
    const full = friend.boost > 0 && !friend.boostBy
    friend.boost = BOOST_ROUNDS
    if (!full) friend.boostBy = CHEER
    events.push({ type: 'status', by: unit.id, target: friend.id, status: 'cheer' })
  } else if (kind === 'shift') {
    const to = unit.shift
    if (!to || unit.energy < shiftCost(unit)) return events.push({ type: 'fizzle', by: unit.id, reason: 'energy' })
    unit.energy -= shiftCost(unit)
    // What the form gives takes the place of what they had: the most life and energy stay, so more of either is
    // felt as blows that take less and skills that cost less.
    // 能量耗尽: what they were is kept, to come back to when the form can no longer be fed.
    if (to.drain && !unit.back) unit.back = { ...(unit.bonus ? { bonus: unit.bonus } : {}), skills: unit.id === 'player' ? state.skills : unit.skills, ...(unit.type ? { type: unit.type } : {}), fresh: true }
    if (to.bonus) unit.bonus = to.bonus
    else delete unit.bonus
    if (unit.id === 'player') state.skills = to.skills
    else unit.skills = to.skills
    if (to.type) unit.type = to.type
    unit.shifted = to.name
    // A form for a fight only that follows this one can be taken next, at the same cost.
    if (to.then) unit.shift = to.then
    else delete unit.shift
    const healed = Math.min(unit.maxLife - unit.life, Math.round(unit.maxLife * SHIFT_HEAL))
    unit.life += healed
    events.push({ type: 'shift', by: unit.id, name: to.name, heal: healed, life: unit.life, energy: unit.energy })
    state.moments.push({ round: state.round, kind: 'shift', form: to.name, ...(unit.id === 'player' ? {} : { who: unit.name }) })
    giveBoost(state, unit, events)
    // And a blow with it: one who changes does not stand idle for it.
    const prey = target?.side === 'foe' && target.life > 0 ? target : aliveFoes(state).length ? weakest(state) : null
    if (prey) blow(state, unit, prey, 1, events)
  } else if (kind === 'release') {
    // 蓄力: the blow made ready lands, on the one it was meant for or the next standing.
    const { skill, power, target: meant } = unit.windup
    delete unit.windup
    const prey = foeAt(state, meant) ?? (aliveFoes(state).length ? weakest(state) : null)
    if (!prey) return
    events.push({ type: 'release', ...byOf(state, unit), name: skill.name })
    if (skill.type) unit.hitsAs = skill.type
    if (skill.as) unit.forceAs = skill.as
    strikeWith(state, unit, skill, ruleOf(skill), power, prey, events)
    delete unit.hitsAs
    delete unit.forceAs
  } else if (kind === 'skill') {
    const skill = skillsOf(state, unit).find(item => item.name === command.name)
    if (!canPay(state, skill, unit, command.level ?? 0)) return events.push({ type: 'fizzle', by: unit.id, reason: skill.tune?.pay === 'life' ? 'life' : 'energy' })
    // 类型克制: what it strikes as, while it is being used.
    if (skill.type) unit.hitsAs = skill.type
    // 劲路 (plans/38): what it strikes the 护体 as.
    if (skill.as) unit.forceAs = skill.as
    useSkill(state, unit, skill, target, events, friend, command.level ?? 0)
    delete unit.hitsAs
    delete unit.forceAs
  } else {
    const thing = state.things.find(item => item.name === command.name && item.count > 0)
    // Two of the party reached for the last of it.
    if (!thing) return events.push({ type: 'fizzle', by: unit.id, reason: 'item' })
    useThing(state, unit, thing, target, events, friend)
  }
}

const speedOf = unit => (unit.side === 'foe' ? TIERS[unit.tier].speed + (unit.gap ?? 0) : unit.modifiers.grace + (unit.bonus?.speed ?? 0))
// 先手: in the first round, before anyone that has not got it.
const FIRST = 100

/**
 * Who acts in what order this round. The player alone acts first and the foes after in turn, as it always was;
 * a party and its foes go by speed, rolled anew each round, the party first where it is even.
 */
function turnOrder(state, commands) {
  const party = partyOf(state).filter(unit => unit.life > 0 && commands.has(unit.id))
  if (solo(state)) return [...party, ...aliveFoes(state)]
  const all = [...party, ...aliveFoes(state)].map((unit, i) => ({ unit, i, speed: speedOf(unit) + random(state) * SPEED_SPREAD + (unit.bonus?.first && state.round <= (typeof unit.bonus.first === 'number' ? unit.bonus.first : 1) ? FIRST : 0) + (unit.quick > 0 ? FIRST : 0) }))
  all.sort((a, b) => b.speed - a.speed || (a.unit.side === b.unit.side ? a.i - b.i : a.unit.side === 'player' ? -1 : 1))
  return all.map(entry => entry.unit)
}

const lostAll = state => fightersOf(state).length === 0

/**
 * A round: what each of the party was told and all that follows from it, to the next choice. → { state, events }
 * `commands` is one action per one of the party who can act ({ who, kind, name?, target? }); a fight of the player alone
 * may be given its action as it is. A round of the party opens with a `turn` event for each that acts, in the order they do.
 */
export function step(before, commands) {
  const reason = roundRefusal(before, commands)
  if (reason) throw new Error(`battle: ${reason}`)
  const list = Array.isArray(commands) ? commands : [commands]
  const state = copy(before)
  const events = []
  // 压制 (plans/38): laid on a foe whose 护体 broke, between rounds; its QTE comes next.
  if (list.length === 1 && list[0].kind === 'pin') {
    startPin(state, list[0], events)
    return { state, events }
  }
  // 缠斗: a QTE played is no round; the round goes on (or the next is chosen) when the 缠斗 is over. One that waits on
  // a round (解围) has that round played first. A 压制's QTE is the same.
  const holdRound = state.hold?.wait === 'round'
  if ((state.hold && !holdRound) || (!state.hold && state.pin?.check)) {
    if (!holdGone(state)) resolveQte(state, list[0], events)
    pinGone(state)
    if (!state.over && !aliveFoes(state).length) state.over = 'won'
    if (state.over) events.push({ type: 'over', result: state.over })
    return { state, events }
  }
  const rallying = list.length === 1 && list[0].kind === 'rally'
  if (rallying) rally(state, events)
  // Getting up is the whole round: the foes do not get a blow in for it.
  const told = new Map(rallying ? [] : list.map(command => [command.who ?? 'player', command]))
  if (!rallying && !state.hold) for (const unit of alivePartyOf(state)) {
    if (!unit.cue) continue
    if (state.round === 1) cued(state, unit, 'start', events)
    cued(state, unit, 'round', events)
  }
  const joint = state.resonance && beginPair(state, list.find(c => c.kind === 'resonance'), told.get('player'), events)
  let lastHit
  // A guard holds from the start of the round, whoever is quicker.
  for (const [id, command] of told) {
    if (command.kind !== 'guard') continue
    const unit = unitOf(state, id)
    if (unit.stun > 0) continue
    unit.guarding = true
    events.push({ type: 'guard', ...byOf(state, unit) })
    giveEnergy(state, unit, GUARD_ENERGY, events)
  }
  for (const unit of rallying ? [] : turnOrder(state, told)) {
    // 缠斗: a 擒技 that landed is the rest of the round; the round of one under way (解围) goes on.
    if (state.over || lostAll(state) || (state.hold && !(holdRound && state.hold.wait === 'round'))) break
    if (unit.life <= 0) continue
    if (!aliveFoes(state).length) break
    if (!solo(state)) events.push({ type: 'turn', who: unit.id })
    if (unit.side === 'foe') {
      // A foe of a party acts more than once some rounds: what is over carries to the next.
      unit.tempo += unit.pace ?? 1
      // 迟缓: what it holds back adds up, round by round, until it is a whole action lost.
      if (unit.slow > 0) unit.lag = (unit.lag ?? 0) + unit.slowBy
      for (; unit.tempo >= 1 - 1e-9; unit.tempo -= 1) {
        if (unit.life <= 0 || lostAll(state) || (state.hold && state.hold.wait !== 'round')) continue
        if (unit.lag >= 1 - 1e-9) {
          unit.lag -= 1
          events.push({ type: 'slowed', by: unit.id })
        } else foeActs(state, unit, events, joint)
      }
    }
    else if (unit.stun > 0) {
      // 眩晕: whatever they were told, the action is lost, and what they were making ready with it.
      unit.stun -= 1
      events.push({ type: 'stunned', by: unit.id, ...(unit.late ? { late: true } : {}) })
      delete unit.late
      if (unit.windup) {
        delete unit.windup
        events.push({ type: 'unwound', by: unit.id })
      }
    } else {
      const from = events.length
      const command = told.get(unit.id)
      if (command.kind === 'resonance') {
        if (unit.blockFor === 1) unit.block = unit.blockFor = 0
        if (joint.pair.effect === 'dive') {
          pairedHit(joint, state, foeAt(state, joint.target), events, blow)
          cuedByAct(state, unit, from, events)
        }
      } else {
        const exposed = joint && foeAt(state, joint.target)?.open > 0
        act(state, unit, command, events)
        if (joint && unit === joint.hero) afterAttack(joint, state, command, events, from, exposed, blow)
        if (state.resonance && !joint) {
          const hits = events.slice(from).filter(e => e.type === 'hit' && e.by === unit.id)
          if (lastHit && (lastHit.by === 'player') !== (unit.id === 'player') && hits.some(e => e.target === lastHit.target)) {
            events.push({ type: 'linked', by: unit.id, other: lastHit.by, target: lastHit.target })
          }
          lastHit = hits.at(-1)
        }
        cuedByAct(state, unit, from, events)
      }
    }
  }
  if (!state.over && !lostAll(state)) endRound(state, events)
  if (joint) endPair(joint, state, events)
  // 毒发 at the end of the round may take down the one in the 缠斗 just begun.
  holdGone(state)
  pinGone(state)
  playerOut(state, events)
  // 解围: the round of the 缠斗 is over; its next QTE is the player's.
  if (state.hold?.wait === 'round') delete state.hold.wait
  if (!state.over && !aliveFoes(state).length) state.over = 'won'
  else if (!state.over && lostAll(state)) state.over = 'lost'
  else if (!state.over && state.round >= MAX_ROUNDS) state.over = 'lost'
  // Those who fell in a fight that was won get up when it is over, hurt.
  if (state.over === 'won') for (const unit of partyOf(state)) if (unit.life === 0) unit.life = 1
  if (state.over) events.push({ type: 'over', result: state.over })
  else {
    state.round += 1
    events.push({ type: 'round', round: state.round })
  }
  return { state, events }
}

/** A fight replayed from what was done: all a page needs to keep to come back to it. */
export function replay(setup, actions) {
  let state = startBattle(setup)
  for (const action of actions) state = step(state, action).state
  return state
}

const weakest = state => aliveFoes(state).reduce((least, foe) => (foe.life < least.life ? foe : least))

/**
 * What 自动 does for one of the party, and what a chance is worked out with: drink when the next blows could end it,
 * brace for a charge, mend the worst hurt of the party, hit hardest. `who`: the player unless said; `left` the things
 * still to be had this round, when others of the party have reached for some already.
 */
export function autoAction(state, who = 'player', left = null) {
  // 缠斗: its QTE, on the dice; a 压制's the same (plans/38).
  if ((state.hold && state.hold.wait !== 'round') || (!state.hold && state.pin?.check)) return { kind: 'qte', auto: true }
  const unit = unitOf(state, who)
  const tag = who === 'player' && solo(state) ? {} : { who }
  // 解围: the one holding the player, for any who can reach it.
  const holder = state.hold?.wait === 'round' && who !== 'player' ? foeAt(state, state.hold.by) : null
  if (holder && !unit.commander) return { ...tag, kind: 'rescue', target: holder.id }
  const foes = aliveFoes(state)
  const armour = (1 - ARMOUR * unit.modifiers.body) * (1 - (unit.bonus?.guard ?? 0))
  const incoming = foes.reduce((sum, foe) => sum + lifeBefore(unit) * foe.damage * (foe.charging ? 2 : 1), 0) * armour * DIFFICULTY[state.difficulty]
  const has = thing => thing.count - (left?.[thing.name] ?? 0) > 0
  const healing = state.things.find(thing => has(thing) && thing.effect.type === 'heal')
  // 指挥: a draught to whoever is worst off, else heart to one who has none.
  if (unit.commander) {
    const worst = fightersOf(state).sort((a, b) => a.life / a.maxLife - b.life / b.maxLife)[0]
    if (healing && worst.life < worst.maxLife * 0.45) return { who, kind: 'item', name: healing.name, target: worst.id }
    const plain = fightersOf(state).find(one => !(one.boost > 0))
    return plain ? { who, kind: 'cheer', target: plain.id } : { who, kind: 'guard' }
  }
  // 蓄力: what was made ready is let go.
  if (unit.windup) return { ...tag, kind: 'release' }
  // 群疗: whoever can mend everyone keeps the 气力 for it, while the fight has some way to go.
  const keeper = solo(state) ? null : skillsOf(state, unit).find(skill => SKILLS[skill.kind].heal && SKILLS[skill.kind].target === 'party' && skill.tune?.pay !== 'life')
  const kept = keeper && foes.reduce((sum, foe) => sum + foe.life, 0) > BLOW * 6 ? skillCost(state, keeper, unit) : 0
  // One paid in blood only while there is plenty of life to pay it with.
  const skills = skillsOf(state, unit).filter(skill => (skill === keeper || !kept || unit.energy - skillCost(state, skill, unit) >= kept) && canPay(state, skill, unit) && (skill.tune?.pay !== 'life' || unit.life > unit.maxLife * 0.5))
  if (!solo(state)) {
    if (keeper && skills.includes(keeper) && alivePartyOf(state).filter(item => item.life < item.maxLife * 0.65).length > 1) return { ...tag, kind: 'skill', name: keeper.name }
    const mend = skills.find(skill => SKILLS[skill.kind].heal)
    const hurt = alivePartyOf(state).concat(partyOf(state).filter(item => item.life === 0)).sort((a, b) => a.life / a.maxLife - b.life / b.maxLife)[0]
    if (mend && hurt && (hurt.life === 0 || hurt.life < hurt.maxLife * 0.45)) return { ...tag, kind: 'skill', name: mend.name, ...(hurt.id === unit.id ? {} : { target: hurt.id }) }
  }
  // Alone, what may come at you is everything; in a party, about a share of it, with some to spare.
  const threat = solo(state) ? incoming : (incoming / Math.max(1, fightersOf(state).length)) * 1.6
  if (unit.life <= threat * 1.1 && healing) return { ...tag, kind: 'item', name: healing.name }
  // 降服 (plans/38): at the third 层, once it is low enough to give in.
  const held = who === 'player' && state.pin?.depth === HOLD_DEPTH && !state.pin.check ? foeAt(state, state.pin.to) : null
  if (held && held.life <= held.maxLife * (SUBDUE_AT[held.tier] ?? 0.5)) return { ...tag, kind: 'subdue', target: held.id }
  const charging = foes.find(foe => foe.charging)
  const big = charging && charging.life > BLOW * SKILLS.strike.power * 1.2
  // 护盾: before a blow that is coming, or when the next ones could end it and there is nothing to drink.
  const ward = skills.find(skill => SKILLS[skill.kind].ward)
  if (ward && !(unit.ward > 0) && big) return { ...tag, kind: 'skill', name: ward.name }
  // 虚化 and 格挡 the same way; and a blow that can 打断 or 封印 one making ready goes to it.
  // A 闪避 that may well fail is no better than a guard, which costs nothing.
  const dodge = skills.find(skill => (SKILLS[skill.kind].count && ruleOf(skill).chance >= 0.75) || SKILLS[skill.kind].block)
  // In a party the blow may well be for another: only one who draws them, or can least take one, makes ready for it.
  if (dodge && !(unit.phase > 0) && !(unit.block > 0) && big && (solo(state) || unit.taunt > 0 || unit.life < unit.maxLife * 0.5)) return { ...tag, kind: 'skill', name: dodge.name }
  const breaker = charging ? skills.find(skill => SKILLS[skill.kind].target === 'one' && skill.adds?.some(add => add.id === 'interrupt' || add.id === 'seal')) : null
  if (breaker && big) return levelled(state, unit, { ...tag, kind: 'skill', name: breaker.name, target: charging.id }, breaker, charging)
  // 挑衅: alone it is a lighter guard that lasts; in a party it is for one who can take what another cannot.
  const taunt = skills.find(skill => SKILLS[skill.kind].status === 'taunt')
  if (taunt && !(unit.taunt > 0) && !solo(state) && (unit.life > unit.maxLife * 0.6 && alivePartyOf(state).some(other => other !== unit && other.life < other.maxLife * 0.5))) return { ...tag, kind: 'skill', name: taunt.name }
  if (big && (solo(state) || unit.life < unit.maxLife * 0.6)) return { ...tag, kind: 'guard' }
  // 临时进化: for a fight worth it, as soon as it can be afforded.
  if (unit.shift && unit.energy >= shiftCost(unit) && foes.some(foe => foe.tier === 'elite' || foe.tier === 'boss')) return { ...tag, kind: 'shift' }
  // 鼓舞: once, while there is a fight left to be had of it.
  const rally = alivePartyOf(state).length < 3 ? null : skills.find(skill => SKILLS[skill.kind].status === 'rally')
  if (rally && !alivePartyOf(state).some(other => other.boost > 0) && foes.reduce((sum, foe) => sum + foe.life, 0) > BLOW * 12) return { ...tag, kind: 'skill', name: rally.name }
  // 力量 once, and 反击、荆棘 for one the blows come to (alone, or drawing them), for a fight long enough to be worth it.
  const standing = foes.reduce((sum, foe) => sum + foe.life, 0)
  const drawn = solo(state) || unit.taunt > 0
  const lasting = standing > BLOW * 5 ? skills.find(skill => { const rule = SKILLS[skill.kind]; return (drawn && rule.counter && !(unit.counter > 0)) || (drawn && rule.thorns && !(unit.thorns > 0)) || (rule.might && !(unit.might > 0) && standing > BLOW * 10) }) : null
  if (lasting) return { ...tag, kind: 'skill', name: lasting.name }
  const blows = skills.filter(skill => SKILLS[skill.kind].power)
  const sweep = foes.length > 1 ? blows.find(skill => skill.kind === 'sweep') : null
  if (sweep) return levelled(state, unit, { ...tag, kind: 'skill', name: sweep.name }, sweep, weakest(state))
  // 压制 (plans/38): the foe held takes more, and is kept down by being struck.
  const prey = (state.pin?.depth ? foeAt(state, state.pin.to) : null) ?? weakest(state)
  const might = skill => {
    const rule = ruleOf(skill)
    const sized = id => { const add = skill.adds?.find(item => item.id === id); return add ? addSize(add) : 0 }
    const edge = edgeOf(state, skill.type ?? unit.type, prey.type)
    const multi = skill.adds?.find(item => item.id === 'multi')
    const plain = rule.power * (rule.hits ?? 1) * (skill.power ?? 1) * (setByHand(skill) ? 1 : addWeight(skill.adds)) * (rule.finish && prey.life < prey.maxLife * FINISH_AT ? rule.finish : 1) * (edge ? EDGE[edge] : 1) * (multi ? 1 + MULTI_MORE * (addSize(multi) - 1) : 1) * (rule.windup ? 0.55 : 1) * guardWorth(state, skill, prey)
    if (!skill.adds) return plain
    // What it would leave on a foe is worth something while the foe will be there to bear it, and does not bear it already.
    const lasting = prey.life > BLOW * rule.power * 1.5
    const fresh = [['poison', prey.poison > 0], ['weaken', prey.weak > 0], ['expose', prey.open > 0], ['slow', prey.slow > 0], ['stun', false]].reduce((sum, [id, held]) => sum + (lasting && !held && sized(id) ? addCost(skill.adds.find(item => item.id === id)) : 0), 0)
    const back = (unit.life < unit.maxLife * 0.7 && sized('leech') ? 0.2 : 0) + (sized('surge') ? 0.1 : 0)
    const more = plain * (CRIT - 1) * Math.min(1, sized('crit')) + (prey.tier !== 'boss' ? 0.5 * sized('execute') : 0)
    return plain + 0.25 * fresh + back + more
  }
  const hardest = blows.filter(skill => SKILLS[skill.kind].target === 'one').sort((a, b) => might(b) - might(a))[0]
  if (hardest) return levelled(state, unit, { ...tag, kind: 'skill', name: hardest.name, target: prey.id }, hardest, prey)
  return { ...tag, kind: 'attack', target: prey.id }
}

/** What a skill's 劲路 is worth against a foe's 护体, for 自动 (plans/38): one that cracks it, the more; one it turns, the less. */
function guardWorth(state, skill, foe) {
  if (!state.guard || !skill.as) return 1
  const type = pinOn(state, foe)?.type ?? frontLayer(foe)?.type
  if (!type || foe.reel > 0) return 1
  const edge = forceEdge(state.guard.table, skill.as, type)
  if (pinOn(state, foe)) return edge === 'true' ? 0.9 : 1 + 0.1 * FORCE_X[edge]
  return edge === 'true' ? 1 : GUARD_LIFE + 0.5 * FORCE_X[edge]
}

/**
 * 倍率, for 自动: against a 精英 or a 首领 the most that can be paid for; else the least that brings the foe down, or
 * the most there is if none does. A skill with no 倍率 is used as it is.
 */
function levelled(state, unit, action, skill, prey) {
  const levels = skill.tune?.levels
  if (!levels) return action
  // One paid in blood: a 倍率 above the first only while what is left after it is still a good part of the life.
  const spare = level => level === 0 || skill.tune?.pay !== 'life' || unit.life - skillCost(state, skill, unit, level) > unit.maxLife * 0.3
  const can = levels.map((_, level) => level).filter(level => canPay(state, skill, unit, level) && spare(level))
  if (!can.length) return action
  const top = can[can.length - 1]
  const big = prey && (prey.tier === 'elite' || prey.tier === 'boss')
  const fells = prey && !big ? can.find(level => (skillPreview(state, skill, { who: unit.id, level, target: prey.id }).mean ?? 0) >= prey.life) : undefined
  const level = big ? top : fells ?? top
  return level ? { ...action, level } : action
}

/**
 * What a skill would do now, for the page that offers it: what it costs and in what, and the size of its blow
 * (each hit, without and with a 暴击, about the foe it would strike), or of what it heals, wards or 格挡s.
 * → { cost, pay, x, hits?, low?, high?, crit?, mean?, all?, later?, heal?, ward?, block?, counter?, thorns?, might?, phase? }
 */
export function skillPreview(state, skill, { who = 'player', level = 0, target = null } = {}) {
  const unit = unitOf(state, who) ?? playerOf(state)
  const rule = ruleOf(skill)
  const x = levelX(skill, level)
  const adds = skill.adds ?? []
  const grown = (skill.power ?? 1) * (setByHand(skill) ? 1 : addWeight(adds)) * x
  const out = { cost: skillCost(state, skill, unit, level), pay: skill.tune?.pay === 'life' ? 'life' : 'energy', x }
  if (rule.power && aliveFoes(state).length) {
    const foe = foeAt(state, target) ?? weakest(state)
    const multi = adds.find(item => item.id === 'multi')
    const hits = multi ? addSize(multi) : rule.hits ?? 1
    const each = multi ? (rule.power * grown * (rule.hits ?? 1) * (1 + MULTI_MORE * (hits - 1))) / hits : rule.power * grown
    const cornered = unit.bonus?.fury && unit.life < unit.maxLife * CORNERED ? 1 + unit.bonus.fury : 1
    const edge = edgeOf(state, skill.type ?? unit.type, foe.type)
    const finishing = rule.finish && foe.life < foe.maxLife * FINISH_AT ? rule.finish : 1
    const base = BLOW * (1 + 0.1 * unit.modifiers.mind) * (1 + (unit.bonus?.attack ?? 0)) * (unit.lift?.deal ?? 1) * cornered * (unit.boost > 0 ? unit.boostBy ?? BOOST : 1) * (unit.might ? 1 + unit.might : 1) * each * finishing * (1 + (foe.open > 0 ? foe.openBy : 0)) * (unit.weak > 0 ? 1 - unit.weakBy : 1) * (edge ? EDGE[edge] : 1)
    // 劲路 (plans/38): how it stands to the 护体 of the foe it would strike (or the one broken, of a foe held).
    const type = state.guard && skill.as ? pinOn(state, foe)?.type ?? frontLayer(foe)?.type : ''
    const force = skill.as === TRUE_FORCE ? 'true' : type ? forceEdge(state.guard.table, skill.as, type) : ''
    if (state.guard && skill.as) Object.assign(out, { as: skill.as, ...(force ? { force } : {}) })
    Object.assign(out, { hits, low: Math.max(1, Math.round(base * 0.9)), high: Math.max(1, Math.round(base * 1.1)), crit: Math.max(1, Math.round(base * 1.1 * CRIT)), mean: Math.round(base * hits), ...(rule.target === 'all' ? { all: true } : {}), ...(rule.windup ? { later: true } : {}), ...(edge ? { edge } : {}) })
  }
  if (rule.heal) out.heal = Math.round(unit.maxLife * rule.heal * grown)
  if (rule.ward) out.ward = Math.max(1, Math.round(lifeBefore(unit) * rule.ward * grown))
  if (rule.block) out.block = Math.max(1, Math.round(lifeBefore(unit) * rule.block * grown))
  if (rule.counter) out.counter = Math.round(BLOW * (1 + 0.1 * unit.modifiers.body) * rule.counter * (skill.power ?? 1))
  if (rule.thorns) out.thorns = Math.max(1, Math.round(BLOW * rule.thorns * (skill.power ?? 1)))
  if (rule.might) out.might = rule.might * (skill.power ?? 1)
  if (rule.count) out.phase = { count: rule.count, rounds: rule.rounds, chance: rule.chance }
  // 擒技: the chance it lands on the foe it is for.
  if (rule.hold && aliveFoes(state).length) out.hold = Math.round(holdingChance(unit, foeAt(state, target) ?? weakest(state)) * 100)
  return out
}

/** What 自动 tells the whole party this round: one action each, not two reaching for the last draught. */
export function autoCommands(state) {
  // 压制 (plans/38): laid on as soon as a 护体 breaks, with the first the player carries.
  const open = pinnable(state)[0]
  if (open) return { kind: 'pin', name: state.pins[0].name, target: open.id }
  if (solo(state) || (state.hold && state.hold.wait !== 'round') || (!state.hold && state.pin?.check)) return autoAction(state)
  const taken = {}
  // A round of a 缠斗 (解围): the player is held, and told nothing.
  return alivePartyOf(state).filter(unit => !(state.hold?.wait === 'round' && unit.id === 'player')).map(unit => {
    const action = autoAction(state, unit.id, taken)
    if (action.kind === 'item') taken[action.name] = (taken[action.name] ?? 0) + 1
    return action
  })
}

/**
 * Fights played through with 自动, each on its own dice.
 * → { chance (percent won), rounds, left (percent of the player's most life, after a win), fallen (share of the others who fell) }
 */
export function simulate(setup, runs) {
  let wins = 0
  let rounds = 0
  let left = 0
  let fallen = 0
  for (let i = 0; i < runs; i++) {
    let state = startBattle({ ...setup, seed: `${setup.seed}:${i}` })
    let downs = new Set()
    while (!state.over) {
      state = step(state, autoCommands(state)).state
      for (const ally of alliesOf(state)) if (ally.life === 0) downs.add(ally.id)
    }
    rounds += state.round
    if (state.over === 'won') {
      wins += 1
      left += (playerOf(state).life / playerOf(state).maxLife) * 100
      if (alliesOf(state).length) fallen += downs.size / alliesOf(state).length
    }
  }
  return { chance: (wins / runs) * 100, rounds: rounds / runs, left: wins ? left / wins : 0, fallen: wins ? fallen / wins : 0 }
}

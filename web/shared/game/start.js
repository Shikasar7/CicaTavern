// @ts-check
// 按角色定开局 (plans/27): how strong the player is at the start of a chat, from who they are. A model reads the
// player's own description and the card once and says how strong they are (a 强度档), what stands out and what is weak,
// and what they can do; the rules roll the numbers from that with the chat's own dice, so 再掷一次 needs no model.
// What comes of it is the sheet the chat's opening keeps (chat.nodes.root.game); a card's own rule book is not touched.
import { SKILLS, SKILL_ADDS, cleanAdds } from './battle.js'
import { randomFrom, seedOf } from './dice.js'
import { STEPS_PER_RANK, rankPower } from './rank.js'
import { ATTRIBUTES, AVERAGE, MIN_ATTRIBUTE, cleanRulebook, startSheet } from './sheet.js'

/** The 强度档, weakest first. */
export const TIERS = ['common', 'skilled', 'expert', 'peak', 'legend']

/**
 * What each 档 is worth: the points over the average shared out (a range the dice pick in), the most one attribute
 * may have, the level it starts at where the card has no ladder, how many skills it may know and how many of them
 * may carry 附加 (battle.js SKILL_ADDS).
 */
export const TIER_TABLE = {
  common: { points: [4, 8], most: 16, level: 1, skills: 2, adds: 1 },
  skilled: { points: [10, 14], most: 17, level: 3, skills: 3, adds: 2 },
  expert: { points: [16, 20], most: 18, level: 6, skills: 4, adds: 3 },
  peak: { points: [22, 26], most: 19, level: 10, skills: 5, adds: 4 },
  legend: { points: [28, 32], most: 20, level: 15, skills: 6, adds: 5 },
}

// What a 短板 takes off, at most, and how much more often a 长项 gets a point than any other.
const MAX_WEAK = 3
const STRONG_WEIGHT = 3
const MAX_REASON = 80
const MAX_STRONG = 2
const MAX_WEAK_IDS = 2
// As far as a ladder goes, in levels: its last rank's 圆满.
const ladderTop = ranks => ranks.length * STEPS_PER_RANK

const isRecord = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value)
const ids = value => [...new Set((Array.isArray(value) ? value : []).filter(id => ATTRIBUTES.some(item => item.id === id)))]

/** The kinds a model may give a skill here: those it is offered anywhere (growth.js skillsAsk), not those only an author picks. */
const modelKind = kind => Object.hasOwn(SKILLS, kind) && !SKILLS[kind].hand

/**
 * What a model said of the player, as kept; null for nothing that can be used.
 * → { tier, reason, rank?, strong: [ids], weak: [ids], skills: [{ name, kind, adds? }] }
 * @param ranks - the card's ladder: a rank it does not have is left out.
 */
export function cleanPick(value, ranks = []) {
  if (!isRecord(value) || !TIERS.includes(value.tier)) return null
  const table = TIER_TABLE[value.tier]
  const strong = ids(value.strong).slice(0, MAX_STRONG)
  const weak = ids(value.weak).filter(id => !strong.includes(id)).slice(0, MAX_WEAK_IDS)
  const rank = typeof value.rank === 'string' && rankPower(ranks, value.rank) !== null ? value.rank.trim().slice(0, 24) : ''
  const seen = new Set()
  const skills = (Array.isArray(value.skills) ? value.skills : [])
    .filter(skill => isRecord(skill) && typeof skill.name === 'string' && skill.name.trim())
    .map(skill => ({ name: skill.name.trim().slice(0, 24), kind: modelKind(skill.kind) ? skill.kind : 'strike', adds: skill.adds }))
    .filter(skill => !seen.has(skill.name) && seen.add(skill.name))
    .slice(0, table.skills)
    // Only so many of them carry something on top, the first ones; what is never offered here is left out.
    .map((skill, at) => {
      const offered = (Array.isArray(skill.adds) ? skill.adds : []).filter(add => isRecord(add) && SKILL_ADDS[add.id] && !SKILL_ADDS[add.id].hand).map(({ id, size }) => ({ id, size }))
      const adds = at < table.adds ? cleanAdds(offered, skill.kind) : []
      return { name: skill.name, kind: skill.kind, ...(adds.length ? { adds } : {}) }
    })
  return {
    tier: value.tier,
    reason: typeof value.reason === 'string' ? value.reason.trim().slice(0, MAX_REASON) : '',
    ...(rank ? { rank } : {}),
    strong,
    weak,
    skills,
  }
}

/**
 * The attributes the dice give a 档: each 短板 a little under the average (what it gives up goes to the rest), then
 * the points one at a time, a 长项 three times as likely as any other, none past the 档's most.
 */
export function rollAttributes(pick, seed) {
  const table = TIER_TABLE[pick.tier]
  const random = randomFrom(seedOf('start-pick', String(seed)))
  const attributes = Object.fromEntries(ATTRIBUTES.map(({ id }) => [id, AVERAGE]))
  let spare = table.points[0] + Math.floor(random() * (table.points[1] - table.points[0] + 1))
  for (const id of pick.weak) {
    const less = Math.min(AVERAGE - MIN_ATTRIBUTE, 1 + Math.floor(random() * MAX_WEAK))
    attributes[id] -= less
    spare += less
  }
  const weightOf = id => (pick.weak.includes(id) ? 0 : pick.strong.includes(id) ? STRONG_WEIGHT : 1)
  for (; spare > 0; spare--) {
    const open = ATTRIBUTES.map(({ id }) => id).filter(id => attributes[id] < table.most && weightOf(id) > 0)
    if (!open.length) break
    const total = open.reduce((sum, id) => sum + weightOf(id), 0)
    let at = random() * total
    const id = /** @type {string} */ (open.find(one => (at -= weightOf(one)) < 0) ?? open.at(-1))
    attributes[id]++
  }
  return attributes
}

/** The level a pick starts at: the rank it names on the card's ladder, else its 档's own, no higher than the ladder goes. */
export function pickLevel(pick, ranks = []) {
  const named = pick.rank ? rankPower(ranks, pick.rank) : null
  if (named !== null) return named + 1
  const level = TIER_TABLE[pick.tier].level
  return ranks.length ? Math.min(level, ladderTop(ranks)) : level
}

/**
 * The chat's first sheet from a pick, the `tries`th roll of it: the card's opening with this player's level,
 * attributes and skills. The skills a card sets itself are as it says (sheet.js withOwn); with none given, the card's own.
 * `sheet.startPick` keeps the pick, so that it can be rolled again.
 */
export function startPickSheet(book, pick, { seed = '', tries = 0 } = {}) {
  const clean = cleanRulebook(book)
  const skills = pick.skills.length ? pick.skills.map(skill => skill.name) : clean.start.skills
  const kinds = Object.fromEntries(pick.skills.filter(skill => !clean.skills[skill.name]).map(skill => [skill.name, skill.kind]))
  const adds = Object.fromEntries(pick.skills.filter(skill => skill.adds?.length && !clean.skills[skill.name]).map(skill => [skill.name, skill.adds]))
  const own = Object.keys(kinds).length ? { kinds, ...(Object.keys(adds).length ? { adds } : {}) } : null
  return startSheet(book, /** @type {any} */ ({
    level: pickLevel(pick, clean.ranks),
    attributes: rollAttributes(pick, `${seed}:${tries}`),
    skills,
    ...(own ? { own } : {}),
    startPick: { ...pick, tries },
  }))
}

/**
 * A sheet further on in the story, moved from one opening to another: what was gained since stays (the points spent,
 * the levels gone up, what was learned), on top of the new opening instead of the old.
 * @param was - the opening it stood on; @param now - the one it stands on from now.
 */
export function rebased(game, was, now) {
  const clamp = value => Math.max(MIN_ATTRIBUTE, Math.min(20, value))
  const attributes = Object.fromEntries(ATTRIBUTES.map(({ id }) => [id, clamp(now.attributes[id] + (game.attributes?.[id] ?? AVERAGE) - was.attributes[id])]))
  const learned = (game.skills ?? []).filter(name => !was.skills.includes(name))
  const { own: _own, startPick: _pick, ...rest } = game
  // Those who came with the player at the start take the new start's level, what they gained since kept; one who
  // joined later keeps what they joined at.
  const shift = (now.level ?? 1) - (was.level ?? 1)
  const party = Array.isArray(game.party)
    ? game.party.map(member => {
        const before = (was.party ?? []).find(one => one?.name === member?.name)
        if (!before || !Number.isFinite(member?.level)) return member
        const after = (now.party ?? []).find(one => one?.name === member.name)
        const base = Number.isFinite(after?.level) ? after.level : (before.level ?? 1) + shift
        return { ...member, level: Math.max(1, member.level - (before.level ?? 1) + base) }
      })
    : game.party
  return {
    ...rest,
    ...(party ? { party } : {}),
    level: Math.max(1, (game.level ?? 1) - (was.level ?? 1) + (now.level ?? 1)),
    attributes,
    skills: [...now.skills, ...learned.filter(name => !now.skills.includes(name))],
    ...(now.own ? { own: now.own } : {}),
    ...(now.startPick ? { startPick: now.startPick } : {}),
  }
}

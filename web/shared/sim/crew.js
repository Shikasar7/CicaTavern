// @ts-check
// 店里的人 (docs/2026-12-15_模拟经营重设计 第 3 节): who works at the venue. Two kinds together: the partners the card
// names (`book.cast`), and those who came to work since (`sim.staff`: 招募, 入伙, 收服). What each can do is on the
// board (`sim.staff[name]`: star, level, stats); how they are today (energy, rest, bond) is in `sim.cast[name]`, the
// same for both kinds. Pure, shared by the page and the server; what it takes from effects.js it only calls, so every
// other part may use it.
import { beastHelp } from './beasts.js'
import { bondTierOf } from './effects.js'
import { tuned, tunedAt } from './tune.js'

/** The four things a person can be good at: 手艺, 待客, 武艺, 机灵 (a card may call them otherwise, `statWords`). */
export const SIM_STATS = ['craft', 'host', 'arms', 'wits']
export const DEFAULT_STAT = 10

/** Which of the four a post asks for; a `train` slot is no post: people are sent there for a lesson. */
export const POST_STAT = { service: 'host', craft: 'craft', grow: 'craft', guard: 'arms', intel: 'wits', forge: 'craft' }

/** 后天特长: what someone can learn at level LEARN_AT, one of two (staff.js learnChoices). */
export const LEARN_AT = 10
export const LEARNED = {
  quick: { name: '手脚麻利', effect: { id: 'grow_speed', size: 'small' } },
  keen: { name: '精益求精', effect: { id: 'quality_up', size: 'small' } },
  warm: { name: '招呼周全', effect: { id: 'add_base', size: 'medium' } },
  steady: { name: '会照顾人', effect: { id: 'mood_care', size: 'small' } },
  shrewd: { name: '能说会道', effect: { id: 'haggle_edge', size: 'small' } },
  lucky: { name: '旺店', effect: { id: 'mult_all', size: 'small' } },
}

const factionWith = (book, name) => (book?.factions ?? []).find(faction => faction.members.includes(name)) ?? null

/** What the card says of someone: one of its partners, one of its `recruits`, or only a name one of its sides has. */
export function personOf(book, name) {
  const partner = (book?.cast ?? []).find(member => member.name === name)
  if (partner) return partner
  const recruit = (book?.recruits ?? []).find(person => person.name === name)
  const likes = recruit?.likes?.length ? recruit.likes : factionWith(book, name)?.likes ?? []
  return { ...(recruit ?? { name, role: '' }), specialty: recruit?.trait?.effect?.tag ?? '', likes }
}

/** Who of the card's own partners the keeper has let go (`sim.left`, staff.js letGo): no longer of the house until called back. */
export const hasLeft = (sim, name) => Boolean(sim?.left?.[name])

/** Everyone who works at the venue, as the card has them: its partners first, then those who came since. */
export function crewOf(sim, book) {
  const partners = (book?.cast ?? []).filter(member => !hasLeft(sim, member.name))
  const named = new Set(partners.map(member => member.name))
  return [...partners, ...Object.keys(sim?.staff ?? {}).filter(name => !named.has(name)).map(name => personOf(book, name))]
}

export const inCrew = (sim, book, name) => Boolean(name) && ((book?.cast ?? []).some(member => member.name === name && !hasLeft(sim, name)) || Boolean(sim?.staff?.[name]))
/** Of the house but not there (shadow.js): on the road with a load ('run'), or held ('held'); else ''. */
export const goneFrom = (sim, name) => (!sim?.shadow ? '' : (sim.shadow.runs ?? []).some(run => run.who === name) ? 'run' : (sim.shadow.held ?? []).some(one => one.who === name) ? 'held' : '')

// ─── Places ───────────────────────────────────────────────────────────────

/** 场地 go to level 5. At PATH_AT one of two ways is picked for good; more hands find room as it grows. */
export const MAX_SLOT = 5
export const PATH_AT = 3
/**
 * 两条路 by kind. service: busy sells two more a day, fine one fewer at 1.4 the price; craft: quick a day sooner, careful
 * finer; grow: wide one more, rich finer; guard: strict a fifth less trouble, patrol what breaks is mended a day sooner;
 * intel: ears hears as if four points better, doors a tenth off what the shop and the merchant ask; train: drill one more
 * pupil a day, master half as much again learnt.
 */
export const PATHS = { service: ['busy', 'fine'], craft: ['quick', 'careful'], grow: ['wide', 'rich'], guard: ['strict', 'patrol'], intel: ['ears', 'doors'], train: ['drill', 'master'] }
/** How many may stand at a place: one, two from level 3, three at 5; none at a 练功 place. */
export const seatsOf = (slot, kind = '') => (kind === 'train' ? 0 : (slot?.level || 1) >= 5 ? 3 : (slot?.level || 1) >= 3 ? 2 : 1)
/** Who is at a place, the best at it first (`staff`, then `aides`). */
export const crewAt = slot => [slot?.staff, ...(slot?.aides ?? [])].filter(Boolean)
/** The same by how good they are at it now, whatever order they were sent in: who leads is who does it best today. */
export const handsAt = (sim, book, slot, stat) => crewAt(slot).sort((a, b) => statOf(sim, book, b, stat) - statOf(sim, book, a, stat))
/** Takes someone off a place (in place); the next in line steps up. */
export function leavePlace(slot, name) {
  const left = crewAt(slot).filter(one => one !== name)
  slot.staff = left[0] ?? ''
  if (left.length > 1) slot.aides = left.slice(1)
  else delete slot.aides
}
/** What each of those at a place counts for: the first whole, the others less. */
export const HANDS = [1, 0.6, 0.4]
/** Whether a place with that way taken is open with someone at it (a 练功 place needs none). */
export const pathOn = (sim, path) => (sim?.slots ?? []).some(slot => slot.path === path && slot.unlocked && !(slot.damaged > 0) && (slot.staff || path === 'drill' || path === 'master'))

/**
 * 默契: how two who work at one place get on, by the days they have (`sim.pairs`, under both names). At 7 and at 21 days
 * the place does better for it. A card's `pairs` start some further on (level 1 or 2), or at odds (-1): a week of doing
 * worse, after which they know each other all the better.
 */
export const RAPPORT_AT = [7, 21]
export const RAPPORT_GAIN = [0, 0.08, 0.15]
export const AT_ODDS = -7
const pairKey = (a, b) => [a, b].sort().join('|')
export const pairOf = (book, a, b) => (book?.pairs ?? []).find(pair => pair.who.includes(a) && pair.who.includes(b)) ?? null
export function daysTogether(sim, book, a, b) {
  const days = sim?.pairs?.[pairKey(a, b)]
  if (Number.isFinite(days)) return days
  const level = pairOf(book, a, b)?.level ?? 0
  return level < 0 ? AT_ODDS : level ? RAPPORT_AT[level - 1] : 0
}
/** -1 at odds, 0, 1 or 2. */
export function rapportOf(sim, book, a, b) {
  const days = daysTogether(sim, book, a, b)
  return days < 0 ? -1 : RAPPORT_AT.filter(at => days >= at).length
}
const pairsAt = slot => crewAt(slot).flatMap((a, i, all) => all.slice(i + 1).map(b => [a, b]))
/** What the two who get on best there bring (or, with nobody who does, two at odds cost): { who, level, gain }, or null. */
export function rapportAt(sim, book, slot) {
  const pairs = pairsAt(slot).map(who => ({ who, level: rapportOf(sim, book, ...who) })).sort((a, b) => b.level - a.level)
  if (!pairs.length) return null
  const found = pairs[0].level > 0 ? pairs[0] : pairs.find(pair => pair.level < 0) ?? pairs[0]
  return { ...found, gain: found.level < 0 ? -0.1 : RAPPORT_GAIN[found.level] }
}
/** One more day side by side for everyone at a post together (in place); those who came to a new step. */
export function workTogether(sim, book) {
  const ups = []
  for (const slot of sim?.slots ?? []) {
    for (const [a, b] of pairsAt(slot)) {
      if (!canWork(sim, book, a) || !canWork(sim, book, b)) continue
      const was = rapportOf(sim, book, a, b)
      const days = daysTogether(sim, book, a, b) + 1
      sim.pairs = { ...(sim.pairs ?? {}), [pairKey(a, b)]: Math.min(99, days === 0 ? RAPPORT_AT[0] : days) }
      const now = rapportOf(sim, book, a, b)
      if (now > was) ups.push({ who: [a, b], level: now, ...(was < 0 ? { mended: true } : {}), slotId: slot.id })
    }
  }
  return ups
}

/** 品级 (renown.js): how far the house has come, 0 to 4. */
export const MAX_GRADE = 4
export const gradeOf = sim => Math.min(MAX_GRADE, Math.max(0, Math.floor(sim?.grade || 0)))
/** What the rules' own steps give, and from which on: another 招牌, another action a day, a guest more, the takings a tenth up. */
export const GRADE_GIVES = { relic: 1, ap: 2, guest: 3, takings: 4 }
/** How much of one of these the steps taken so far have given: the rules', or what a card's own steps (`grades`) say. */
export function gradeSum(sim, book, id) {
  const grade = gradeOf(sim)
  if (!book?.grades || typeof book.grades[0] !== 'object') return grade >= GRADE_GIVES[id] ? 1 : 0
  return book.grades.slice(1, grade + 1).flatMap(step => step.gives).filter(give => give.id === id).reduce((sum, give) => sum + give.value, 0)
}

/** What someone has on (gear.js): { tool, charm } by the things' ids; '' is the keeper. */
export const wornBy = (sim, who) => sim?.gear?.worn?.[who || ''] ?? {}
const wornGear = (sim, book, who) => Object.values(wornBy(sim, who)).map(id => (book?.gear ?? []).find(item => item.id === id)).filter(Boolean)

/** How much of an effect someone's 饰物 has: 1 to 3, or 0 with none of it on. */
/** 强化 (forge.js) adds to what a 家伙 is first of all for. */
export const charmLevel = (sim, book, who, effect) => wornGear(sim, book, who).find(item => item.effect === effect)?.level ?? 0

/** Whether someone carries the 信物 with this power (gear.js POWERS). */
export const hasPower = (sim, book, who, power) => wornGear(sim, book, who).some(item => item.power === power)
/** Who has it and is at a post today, or ''. A 信物 works only with its owner at work. */
export function powerAt(sim, book, power) {
  if (!sim?.gear) return ''
  for (const slot of sim.slots ?? []) {
    const who = crewAt(slot).find(name => hasPower(sim, book, name, power) && canWork(sim, book, name))
    if (who) return who
  }
  return ''
}

/**
 * 掌柜自己 (docs/2026-12-15_模拟经营重设计 第 19.6 节): the keeper grows too (`sim.keeper` { exp, level, points, stats, arts }),
 * a point of a stat a level and at every fifth one of the 本事 below. A board from before there was any starts at 1.
 */
export const KEEPER_ARTS = ['talk', 'early', 'eye', 'thrift']
export const KEEPER_TOP = 20
export const ART_EVERY = 5
export const keeperNeeds = (level, book = null) => tuned(book, 'keeper.expBase') + tuned(book, 'keeper.expPerLevel') * level

/**
 * 掌柜的样子 (`book.keepers`): who the player may be at this venue, as the card draws them, one of which is picked at the
 * opening (`sim.look`, its id) and may be changed on the keeper's page. [{ id, name (what the choice says), who (whose
 * pictures of the card's are theirs: 立绘 and 头像·<who>), say (how the model is told they look) }]
 */
export const MAX_KEEPERS = 12
export function cleanKeepers(raw) {
  const seen = new Set()
  const words = (value, max) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '')
  return (Array.isArray(raw) ? raw : []).filter(item => item && typeof item === 'object' && words(item.name, 12)).slice(0, MAX_KEEPERS).map((item, i) => ({
    id: /^[\w-]{1,24}$/.test(item.id ?? '') ? item.id : `keeper-${i + 1}`,
    name: words(item.name, 12),
    who: words(item.who, 24) || words(item.name, 12),
    ...(words(item.say, 160) ? { say: words(item.say, 160) } : {}),
  })).filter(item => !seen.has(item.id) && seen.add(item.id))
}
/** The one picked, or null while none is (or the card has none). */
export const keeperLook = (sim, book) => book?.keepers?.find(item => item.id === sim?.look) ?? null
export const keeperOf = sim => ({ exp: 0, level: 1, points: 0, ...(sim?.keeper ?? {}), stats: sim?.keeper?.stats ?? {}, arts: sim?.keeper?.arts ?? [] })
export const hasArt = (sim, art) => Boolean(sim?.keeper?.arts?.includes(art))
/** How many of the 本事 the keeper may pick now. */
export const artsOpen = sim => Math.max(0, Math.min(KEEPER_ARTS.length, Math.floor(keeperOf(sim).level / ART_EVERY)) - keeperOf(sim).arts.length)
/** What the keeper learns from a day (in place); the level come to, or 0. */
export function keeperLearns(sim, exp, book = null) {
  const keeper = { ...keeperOf(sim) }
  const was = keeper.level
  keeper.exp += Math.max(0, Math.round(exp))
  while (keeper.level < KEEPER_TOP && keeper.exp >= keeperNeeds(keeper.level, book)) {
    keeper.exp -= keeperNeeds(keeper.level, book)
    keeper.level += 1
    keeper.points += 1
  }
  if (keeper.level >= KEEPER_TOP) keeper.exp = 0
  sim.keeper = keeper
  return keeper.level > was ? keeper.level : 0
}

/** One of the four stats without what is worn: of someone at the venue by name (as they have grown), or of the keeper (the player) with none. */
export function bareStat(sim, book, who, stat) {
  if (!who) return (book?.keeper?.[stat] ?? DEFAULT_STAT) + (sim?.keeper?.stats?.[stat] ?? 0)
  return sim?.staff?.[who]?.stats?.[stat] ?? (book?.cast ?? []).find(member => member.name === who)?.stats?.[stat] ?? DEFAULT_STAT
}
/** The same with it, at most MOST_STAT. */
export const MOST_STAT = 50
/** 五星 (rise.js): the highest there is, and what a stat of theirs may come to with all they have. */
export const PEAK_STAR = 5
export const PEAK_STAT = 60
export const isPeak = (sim, who) => (sim?.staff?.[who]?.star ?? 0) >= PEAK_STAR
export const mostOf = (sim, who) => (isPeak(sim, who) ? PEAK_STAT : MOST_STAT)

/** 谈心: what a talk with one of the house is worth in 好感, the first of the day and those after it (`sim.talked` { day, who: { <name>: n } }). */
// 聊几句 the first, second and later times in a day (user 2026-12-17: 好感度升满一般需要 20 天以上).
export const talkWorth = (sim, who, book = null) => tunedAt(book, 'favour.talk', sim?.talked?.day === sim?.day ? sim.talked.who?.[who] ?? 0 : 0)
export function noteTalk(sim, who) {
  const today = sim.talked?.day === sim.day ? sim.talked.who : {}
  sim.talked = { day: sim.day, who: { ...today, [who]: (today[who] ?? 0) + 1 } }
}

/** 交情: what knowing the keeper well is worth to someone of the house, by the stage they are at (1 to 5): where they lean, and the rest. Gone again with the 好感. */
const LIFT = { lean: [0, 0, 1, 2, 4, 6], rest: [0, 0, 0, 1, 1, 2] }
export function bondLift(sim, book, who, stat) {
  if (!who || !inCrew(sim, book, who)) return 0
  const tier = Math.max(1, Math.min(5, bondTierOf(sim.cast?.[who]?.bond ?? 0, book).tier))
  const person = personOf(book, who), from = person.stats ?? sim.staff?.[who]?.stats ?? {}
  const lean = person.lean ?? SIM_STATS.reduce((best, id) => ((from[id] ?? DEFAULT_STAT) > (from[best] ?? DEFAULT_STAT) ? id : best))
  return (stat === lean ? LIFT.lean : LIFT.rest)[tier]
}
export function statOf(sim, book, who, stat) {
  // 会说话: what the keeper sees to in person goes a little easier.
  const own = bareStat(sim, book, who, stat) + (!who && hasArt(sim, 'talk') ? 2 : 0)
  const lift = bondLift(sim, book, who, stat)
  const most = mostOf(sim, who)
  if (!sim?.gear) return Math.max(own, Math.min(most, own + lift))
  return Math.max(own, Math.min(most, own + lift + wornGear(sim, book, who).reduce((sum, item) => sum + (item.stats?.[stat] ?? 0) + (item.stat?.[0] === stat ? sim.gear.plus?.[item.id] ?? 0 : 0), 0)))
}

/** Out with the keeper today (trek.js), and back tonight. */
export const outToday = (sim, who) => Boolean(who) && sim?.out?.day === sim?.day && (sim?.out?.who ?? []).includes(who)
/** Whether someone can work or be sent today: there, with energy, not resting, and not out fighting beside the player or hurt (house.js syncAway). */
export function canWork(sim, book, who) {
  if (!inCrew(sim, book, who) || outToday(sim, who)) return false
  const st = sim?.cast?.[who]
  return Boolean(st) && (st.energy ?? 3) > 0 && !(st.rest > 0) && !sim.away?.[who] && !goneFrom(sim, who)
}

/** Past this a stat goes on being worth more, only slower: the last stretch is for who was brought up with care. */
export const STEEP = 20

/**
 * What someone brings to a 营业 post: 10 points are the ×1.15 anyone posted there used to be worth, 20 are ×1.5.
 */
export const hostMult = stat => Math.round((stat <= 10 ? 1 + 0.015 * stat : stat <= STEEP ? 1.15 + 0.035 * (stat - 10) : 1.5 + 0.015 * (stat - STEEP)) * 1000) / 1000

/** How much likelier a better make is with someone at a 加工 or 培育 post. */
export const makeBonus = stat => (stat <= STEEP ? stat : STEEP + (stat - STEEP) / 2) / 100

/** The best anyone does at the posts of a kind today (its slot's levels add 2 each), or 0 with no one there. */
export function postScore(sim, book, kind) {
  let best = 0
  for (const slot of sim?.slots ?? []) {
    if (!slot.unlocked || slot.damaged > 0) continue
    const hands = handsAt(sim, book, slot, POST_STAT[kind]).filter(name => canWork(sim, book, name))
    if (!hands.length) continue
    if ((book?.slots ?? []).find(def => def.id === slot.id)?.kind !== kind) continue
    const worth = hands.reduce((sum, name, i) => sum + statOf(sim, book, name, POST_STAT[kind]) * [1, 0.25, 0.15][i], 0)
    best = Math.max(best, Math.round(worth) + 2 * ((slot.level || 1) - 1) + (slot.path === 'ears' ? 4 : 0) + (hands.length > 1 ? /** @type {{ level: number }} */ (rapportAt(sim, book, slot)).level : 0))
  }
  // 活物 (beasts.js) that keep an eye on the door: as good as five points each, with nobody there too.
  return best + (kind === 'guard' ? 5 * beastHelp(sim, book, 'guard') : 0)
}

/** 护院: what is left of the weight of a 危机 that could come, with someone on guard. 10 in 武艺 leaves 0.6, 19 or more a quarter. */
export const guardLeaves = score => (score > 0 ? (score <= 18.75 ? 1 - score / 25 : Math.max(0.1, 0.25 - (score - 18.75) * 0.005)) : 1)

/** What a stat puts on the die: one for every two points as far as STEEP, then one for every five. */
export const dieOf = stat => (stat <= STEEP ? Math.floor((stat - 10) / 2) : 5 + Math.floor((stat - STEEP) / 5))

/** 打探: what someone listening lets the keeper know of tomorrow, by what their 机灵 comes to. */
export const INTEL_AT = { guests: 1, title: 10, options: 14 }

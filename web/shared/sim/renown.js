// @ts-check
// 招牌菜和店的品级 (docs/2026-12-15_模拟经营重设计 第 19.5、19.7 节). A thing made often enough is made well and sells
// dearer, and one of them may hang as the house's own; and the house as a whole climbs five steps, each with what it
// asks and what it gives: the rules' own, or a card's (`grades` written with `asks` and `gives`: the chapters of its game).
// `sim.mastery` {item: made}, `sim.signature` an item's id, `sim.grade` 0 to 4: all on the
// board, so they go with the branch. Pure, shared by the page and the server.
import { MAX_RELIC_SLOTS } from './archetypes.js'
import { beatBoss, wallOn } from './bouts.js'
import { GRADE_GIVES, MAX_GRADE, gradeOf, gradeSum } from './crew.js'
import { factionTiersOf, neutralRank, repOf, repTierOf } from './factions.js'

/** How many made for each step, and what the thing then sells for. A house that makes by the batch (yield.js) makes many. */
export const MASTER_AT = [6, 18, 40]
export const MASTER_AT_BATCH = [30, 90, 200]
export const MASTER_WORTH = [1, 1.1, 1.2, 1.35]
const MASTER_WORTH_BATCH = [1, 1.06, 1.12, 1.2]
export const masterWorths = book => (book?.production ? MASTER_WORTH_BATCH : MASTER_WORTH)
export const masterSteps = book => (book?.production ? MASTER_AT_BATCH : MASTER_AT)
export const masteryOf = (sim, itemId, book = null) => masterSteps(book).filter(at => (sim?.mastery?.[itemId] ?? 0) >= at).length
export const masterWorth = (sim, itemId, book = null) => masterWorths(book)[masteryOf(sim, itemId, book)]
/** Counts what was made (in place); the step it came to, or 0 when it is the same. */
export function noteMade(sim, itemId, count, book = null) {
  const was = masteryOf(sim, itemId, book)
  sim.mastery = { ...(sim.mastery ?? {}), [itemId]: Math.min(999, (sim.mastery?.[itemId] ?? 0) + count) }
  const now = masteryOf(sim, itemId, book)
  return now > was ? now : 0
}
/** What can hang as the house's own: anything made as often as it takes. */
export const maySign = (sim, itemId, book = null) => masteryOf(sim, itemId, book) >= masterSteps(book).length

/** 品级: what the rules call the five (a card may name them, `grades`). */
export const GRADE_NAMES = ['路边小店', '有名有姓', '一方老号', '过路必停', '天下第一']

const whole = (value, least, most, fallback) => {
  const n = Math.round(Number(value))
  return Number.isFinite(n) ? Math.max(least, Math.min(most, n)) : fallback
}
/** Steps of the sides' 声望: how many at 友善 or better, how many at the top. */
const ranksOf = (sim, book) => (book?.factions ?? []).map(faction => repTierOf(repOf(sim, book, faction.id), book).rank)
const topRank = book => Math.min(factionTiersOf(book).length - 1, neutralRank(book) + 2)
/**
 * What a step may ask, each with where it is read: { id, need, level? (places: at that level) }. More kinds are more rows
 * here. `most`: how high a card may ask; `fits`: whether the book has any of it at all.
 */
export const GRADE_ASKS = {
  patrons: { most: 999, have: sim => sim?.records?.patrons ?? 0 },
  earned: { most: 1000000, money: true, have: sim => sim?.records?.earned ?? 0 },
  deeds: { most: 12, have: sim => (sim?.deeds ?? []).length, fits: book => Boolean(book?.deeds?.length), cap: book => book.deeds.length },
  recipes: { most: 20, have: sim => (sim?.unlockedRecipes ?? []).length },
  star: { most: 5, have: sim => Object.values(sim?.staff ?? {}).reduce((best, one) => Math.max(best, one.star ?? 0), 0) },
  fame: { most: 10, have: sim => sim?.fameLevel ?? 1 },
  places: { most: 14, have: (sim, book, ask) => (sim?.slots ?? []).filter(slot => slot.unlocked && (slot.level || 1) >= (ask.level ?? 2)).length },
  friends: { most: 24, have: (sim, book) => ranksOf(sim, book).filter(rank => rank > neutralRank(book)).length, fits: book => Boolean(book?.factions?.length), cap: book => book.factions.length },
  // 头目 (bouts.js) of a rank beaten; not asked for where the card's fights are off.
  boss: { most: 1, have: (sim, book, ask) => (beatBoss(sim, ask.rank ?? 1) ? 1 : 0), fits: (book, ask) => wallOn(book) && book.bounties.some(item => item.boss && !item.area && item.rank === (ask.rank ?? 1)) },
  sworn: { most: 24, have: (sim, book) => ranksOf(sim, book).filter(rank => rank >= topRank(book)).length, fits: book => Boolean(book?.factions?.length), cap: book => book.factions.length },
}
/** What only a card's own steps give: 方子 of a higher 档, notices of a higher rank on the wall. */
const GIVE_IDS = [...Object.keys(GRADE_GIVES), 'rank', 'wall']
const HIGHEST = ['rank', 'wall']

/**
 * A card's steps: five names, all of them or none, as it always was; or so many of { name, asks: [{ id, need, level? }], gives:
 * [{ id, value }], note?, volume? }, the first asking nothing. `volume`: a step that belongs to a later 卷 is there by name and cannot be taken yet.
 */
export function cleanGrades(raw) {
  if (!Array.isArray(raw)) return null
  const list = raw.slice(0, GRADE_NAMES.length)
  const nameOf = item => (typeof item === 'string' ? item : typeof item?.name === 'string' ? item.name : '').trim().slice(0, 8)
  const names = list.map(nameOf)
  if (!names.every(Boolean)) return null
  if (!list.some(item => item && typeof item === 'object')) return names.length === GRADE_NAMES.length ? names : null
  if (names.length < 2) return null
  return list.map((item, i) => {
    const asks = i ? (Array.isArray(item?.asks) ? item.asks : []).filter(ask => Object.hasOwn(GRADE_ASKS, ask?.id)).slice(0, 5).map(ask => ({ id: ask.id, need: whole(ask.need, 1, GRADE_ASKS[ask.id].most, 1), ...(ask.id === 'places' ? { level: whole(ask.level, 1, 5, 2) } : {}), ...(ask.id === 'boss' ? { rank: whole(ask.rank, 1, 5, 1) } : {}) })) : []
    const gives = i ? (Array.isArray(item?.gives) ? item.gives : []).filter(give => GIVE_IDS.includes(give?.id)).slice(0, 5).map(give => ({ id: give.id, value: whole(give.value, 1, HIGHEST.includes(give.id) ? 9 : 3, 1) })) : []
    const note = typeof item?.note === 'string' ? item.note.trim().slice(0, 60) : ''
    return { name: names[i], asks, gives, ...(note ? { note } : {}), ...(whole(item?.volume, 1, 99, 1) > 1 ? { volume: whole(item.volume, 1, 99, 1) } : {}) }
  })
}
export const gradeName = (book, grade) => {
  const own = book?.grades?.[grade]
  return (typeof own === 'string' ? own : own?.name) || GRADE_NAMES[grade] || ''
}
/** What each step asks: 口碑, so many places at a level, so many sides at 友善 (or one at the top). */
const ASKS = [
  null,
  [{ id: 'fame', need: 3 }, { id: 'places', level: 2, need: 2 }],
  [{ id: 'fame', need: 5 }, { id: 'places', level: 3, need: 2 }, { id: 'friends', need: 1 }],
  [{ id: 'fame', need: 7 }, { id: 'places', level: 5, need: 1 }, { id: 'friends', need: 3 }],
  [{ id: 'fame', need: 10 }, { id: 'places', level: 5, need: 3 }, { id: 'sworn', need: 1 }],
]
/** What a step gives: the card's own, or the rules'. → [{ id, value }] */
export function givesOf(book, grade) {
  const own = book?.grades?.[grade]
  if (own && typeof own === 'object') return own.gives
  return Object.entries(GRADE_GIVES).filter(([, at]) => at === grade).map(([id]) => ({ id, value: 1 }))
}
/** What the next step asks and how far each is, or null at the top. A card with no sides is not asked for them. */
export function nextGrade(sim, book) {
  const grade = gradeOf(sim) + 1
  const own = book?.grades?.[grade]
  const mine = Boolean(own) && typeof own === 'object'
  if (grade > MAX_GRADE || (mine ? (own.volume ?? 1) > 1 : !ASKS[grade] || typeof book?.grades?.[0] === 'object')) return null
  const needs = (mine ? own.asks : ASKS[grade])
    .filter(ask => !GRADE_ASKS[ask.id].fits || GRADE_ASKS[ask.id].fits(book, ask))
    .map(ask => ({ ...ask, need: GRADE_ASKS[ask.id].cap ? Math.min(ask.need, GRADE_ASKS[ask.id].cap(book)) : ask.need, have: GRADE_ASKS[ask.id].have(sim, book, ask) }))
    .map(item => ({ ...item, done: item.have >= item.need }))
  return { grade, needs, ready: needs.every(item => item.done), ...(mine ? { gives: own.gives } : {}) }
}
/** Takes the next step when it is earned (in place), one a day; the step come to, or 0. It is never lost again. */
export function climbGrade(sim, book) {
  const next = nextGrade(sim, book)
  if (!next?.ready) return 0
  sim.grade = next.grade
  return next.grade
}

export { GRADE_GIVES }
export const relicRoom = (sim, book = null) => MAX_RELIC_SLOTS + gradeSum(sim, book, 'relic')
/** 第几档货: how high a thing's `rank` the house may come by the 方子 of; all of them for a card whose steps say nothing of it. */
export const rankOpen = (sim, book) => (book?.grades?.some?.(grade => typeof grade === 'object' && grade.gives.some(give => give.id === 'rank')) ? Math.max(1, ...book.grades.slice(0, gradeOf(sim) + 1).flatMap(grade => grade.gives ?? []).filter(give => give.id === 'rank').map(give => give.value)) : 99)
/** Whether the 方子 of a thing is to be had yet. */
export const recipeOpen = (sim, book, item) => (item?.rank ?? 1) <= rankOpen(sim, book)

// @ts-check
// 档案 and 礼物: what a card tells of each of its people, a piece at a time as they warm to the keeper (`book.dossiers`),
// and the presents it sells for giving (`book.gifts`). Pure, shared by the page and the server.
import { inCrew, goneFrom, personOf } from './crew.js'
import { qualityOf } from './effects.js'
import { bondStep } from './factions.js'
import { tuned } from './tune.js'

const MAX_DOSSIERS = 60
const MAX_GIFTS = 30
/**
 * 好感 a liking and a birthday multiply, for gifts, serving and presents alike: the card's 数值表 (tune.js), half again
 * and twice unless it says otherwise (user 2026-12-17: 好感度升满一般需要 20 天以上; 合口味 1.5 倍).
 */
export const likedBy = book => tuned(book, 'favour.liked')
export const birthdayBy = book => tuned(book, 'favour.birthday')
/** 旁人眼里 is open from here on, where the card does not say. */
export const WORDS_AT = 15

const clip = (value, max) => (typeof value === 'string' ? value.trim().slice(0, max) : '')
const line = (value, max) => clip(typeof value === 'string' ? value.replace(/\s+/g, ' ') : '', max)
const at = (value, fallback) => (Number.isFinite(Number(value)) ? Math.max(0, Math.min(100, Math.round(Number(value)))) : fallback)
const listed = (value, most) => (Array.isArray(value) ? value : []).filter(item => item && typeof item === 'object').slice(0, most)

/** Presents: { id, name, kind, cost, worth, note? }: what they cost in the venue's money, how much 好感 they are worth. */
export function cleanGifts(raw) {
  const seen = new Set()
  return listed(raw, MAX_GIFTS).filter(item => line(item.name, 16)).map((item, i) => ({
    id: String(item.id ?? '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24) || `gift-${i + 1}`,
    name: line(item.name, 16),
    kind: line(item.kind, 10),
    cost: Math.max(1, Math.min(100000, Math.round(Number(item.cost)) || 50)),
    worth: Math.max(1, Math.min(20, Math.round(Number(item.worth)) || 4)),
    ...(line(item.note, 80) ? { note: line(item.note, 80) } : {}),
  })).filter(item => !seen.has(item.id) && seen.add(item.id))
}

/**
 * 档案: { who, likes: [kinds of present], facts: [{ name, text }], words: [{ by, text }] (what others say), wordsAt,
 * stories: [{ title, at, text }] } with `at` the 好感 a piece opens at.
 */
export function cleanDossiers(raw) {
  const seen = new Set()
  return listed(raw, MAX_DOSSIERS).filter(item => line(item.who, 24)).map(item => ({
    who: line(item.who, 24),
    likes: [...new Set((Array.isArray(item.likes) ? item.likes : []).map(kind => line(kind, 10)).filter(Boolean))].slice(0, 4),
    facts: listed(item.facts, 8).map(fact => ({ name: line(fact.name, 8), text: line(fact.text, 80) })).filter(fact => fact.name && fact.text),
    words: listed(item.words, 6).map(one => ({ by: line(one.by, 24), text: line(one.text, 120) })).filter(one => one.by && one.text),
    wordsAt: at(item.wordsAt, WORDS_AT),
    stories: listed(item.stories, 10).map(story => ({ title: line(story.title, 16), at: at(story.at, 0), text: clip(story.text, 900) })).filter(story => story.title && story.text).sort((a, b) => a.at - b.at),
  })).filter(item => !seen.has(item.who) && seen.add(item.who))
}

export const dossierOf = (book, who) => (book?.dossiers ?? []).find(item => item.who === who) ?? null
export const giftById = (book, id) => (book?.gifts ?? []).find(item => item.id === id) ?? null

/** Everything someone likes to be given: the goods their side or the card says (personOf), and their 档案's kinds. */
export const likesOf = (book, who) => [...new Set([...(personOf(book, who)?.likes ?? []), ...(dossierOf(book, who)?.likes ?? [])])]

/**
 * What giving it would come to: { base, liked, birthday, gain }, `gain` as 好感 really moves (what they wear, where it is
 * full). `item`: a present, or something from the store ({ tags, star }).
 */
export function giftWorth(sim, book, who, item) {
  const likes = likesOf(book, who)
  const kinds = item.kind !== undefined && item.worth !== undefined ? [item.kind] : item.tags ?? []
  const liked = kinds.some(kind => kind && likes.includes(kind))
  const birthday = book.birthdays?.[who] === sim.day
  const base = item.worth ?? qualityOf(item.star, book).gift
  return { base, liked, birthday, gain: bondStep(sim, book, who, base * (liked ? likedBy(book) : 1) * (birthday ? birthdayBy(book) : 1)) }
}

/** Whether they are there to be given something: of the house, or in today. */
export const canReceive = (sim, book, who) => Boolean(who) && ((inCrew(sim, book, who) && !goneFrom(sim, who)) || (sim.guests ?? []).some(guest => guest.name === who))
/** Whether they were given a present today (one a day each). */
export const givenToday = (sim, who) => sim?.given?.day === sim?.day && Boolean(sim?.given?.who?.includes(who))

// @ts-check
// 群像 (plans/30): a story with more than one 主角. The player plays one of them at a time (`sheet.hero`, their name);
// each of the others is kept whole beside them (`sheet.heroes`: { name: their sheet }), or, met up with, travels in the
// party as one of it (`hero: true`: what a fight needs on them, the rest in `self`). The card keeps each one's
// variables too: the one played in its own subtree of them (主角, as its bindings say), the others under
// `bindings.heroes` (群像.成员.<name>), and who is played at `bindings.hero` (群像.当前). Only the rules move those.
// A card with neither binding, or with nobody played (a story of one), is as it always was.
import { getPath, splitPath, unwrap } from '../vars.js'

/** As many heroes as a story keeps: the card's start page offers four. */
export const MAX_HEROES = 8

const isRecord = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value)
const PROTOTYPE_KEYS = new Set(['__proto__', 'constructor', 'prototype'])
const pick = (value, keys) => Object.fromEntries(keys.filter(key => Object.hasOwn(value ?? {}, key)).map(key => [key, value[key]]))
const omit = (value, keys) => Object.fromEntries(Object.entries(value ?? {}).filter(([key]) => !keys.includes(key)))

export const heroesOn = book => Boolean(book?.bindings?.heroes && book?.bindings?.hero)

// The field of the sheet a binding stands for.
const SHEET_KEY = { life: 'life', maxLife: 'maxLife', energy: 'energy', maxEnergy: 'maxEnergy', sanity: 'sanity', level: 'level', rank: 'rank', money: 'money', money2: 'money2', things: 'things', quests: 'quests', plight: 'conditions', brands: 'brands', falls: 'brands' }
// What goes with the story and not with whoever is played: what has been taken on, the foes met, who the heroes are.
const STORY_KEYS = ['quests', 'met', 'hero', 'heroes']
// What sheetOf works out each time it reads the sheet.
const WORKED_OUT = ['bound', 'broken', 'strain', 'named']
/** What one who travels in the party has on them, as one of the party: what a fight and growing up need. */
export const FIGHT_FIELDS = ['level', 'experience', 'points', 'attributes', 'life', 'maxLife', 'energy', 'maxEnergy', 'skills', 'perks', 'gear', 'mastery', 'bigs', 'bigSkips', 'perkSkips', 'form', 'practice', 'grew']
// Who is with them: with whoever leads the group.
const GROUP = ['party', 'box']

/**
 * The card's subtree of the one played (主角): the first key most of the player's bindings start with. Null with
 * none that has one.
 */
export function selfRoot(book) {
  const counts = new Map()
  for (const [field, path] of Object.entries(book?.bindings ?? {})) {
    if (!SHEET_KEY[field]) continue
    const keys = splitPath(path)
    if (keys.length > 1) counts.set(keys[0], (counts.get(keys[0]) ?? 0) + 1)
  }
  let best = null
  for (const [key, count] of counts) if (best === null || count > counts.get(best)) best = key
  return best
}

/** Where under the played one's subtree a binding is (['生命']), or null for one outside it: that one is the story's. */
function ownKeys(book, field) {
  const root = selfRoot(book)
  const keys = splitPath(book?.bindings?.[field] ?? '')
  return root && keys.length > 1 && keys[0] === root ? keys.slice(1) : null
}

/** The fields of the sheet that stay with the story whoever is played: those above, and what is bound outside the played one's subtree. */
export function storyKeys(book) {
  const out = new Set(STORY_KEYS)
  for (const field of Object.keys(book?.bindings ?? {})) if (SHEET_KEY[field] && !ownKeys(book, field)) out.add(SHEET_KEY[field])
  return [...out]
}

export const pointer = keys => `/${keys.map(key => String(key).replace(/~/g, '~0').replace(/\//g, '~1')).join('/')}`

/** One of the others' bindings: those of the played one, under their own row of `bindings.heroes`. */
export function heroBindings(book, name) {
  const out = {}
  const base = splitPath(book.bindings.heroes)
  for (const field of Object.keys(book.bindings)) {
    const keys = SHEET_KEY[field] ? ownKeys(book, field) : null
    if (keys) out[field] = pointer([...base, name, ...keys])
  }
  return out
}

/** The one played, as one of the others keeps it: the sheet but for what is the story's. */
export const recordOf = (sheet, book) => omit(sheet, [...storyKeys(book), ...WORKED_OUT])

/** One who travels in the party, from their sheet. Those they had with them are the group's now; what has no room stays theirs. */
export function heroMember(record, name, left = []) {
  const rest = omit(record, GROUP)
  return { name, ...pick(rest, FIGHT_FIELDS), hero: true, self: { ...omit(rest, FIGHT_FIELDS), ...(left.length ? { party: left } : {}) }, bench: false, hurt: false }
}

/** Their sheet again, as one of the party has kept it. */
export const memberRecord = member => ({ ...omit(member.self ?? {}, ['party']), ...pick(member, FIGHT_FIELDS), party: member.self?.party ?? [] })

/** The heroes of the story: the one played, those in the party, the others. Empty in a story of one. */
export const rosterOf = sheet => (sheet?.hero ? [sheet.hero, ...(sheet.party ?? []).filter(member => member.hero).map(member => member.name), ...Object.keys(sheet.heroes ?? {})] : [])

/** One of them, as their own sheet: the one played is the sheet itself. Null for nobody of them. */
export function heroSheet(sheet, book, name) {
  if (!sheet?.hero) return null
  if (name === sheet.hero) return sheet
  if (Object.hasOwn(sheet.heroes ?? {}, name)) return sheet.heroes[name]
  const member = (sheet.party ?? []).find(one => one.hero && one.name === name)
  return member ? memberRecord(member) : null
}

/**
 * 切换视角: the story as another of them plays it. One elsewhere brings their own sheet and those with them, and the
 * one played goes to wait where they were; one in the party leads it now, and the one played takes their place in it.
 * → the sheet, or null for nobody to switch to.
 */
export function switchedTo(sheet, book, name) {
  const to = String(name ?? '').trim()
  if (!sheet?.hero || !to || to === sheet.hero) return null
  const story = { ...pick(sheet, storyKeys(book)), ...pick(sheet, ['bound', 'named']), broken: [], strain: [] }
  const mine = recordOf(sheet, book)
  const heroes = sheet.heroes ?? {}
  if (Object.hasOwn(heroes, to)) {
    const { [to]: next, ...rest } = heroes
    return { ...next, ...story, hero: to, heroes: { ...rest, [sheet.hero]: mine } }
  }
  const party = sheet.party ?? []
  const at = party.findIndex(member => member.hero && member.name === to)
  if (at < 0) return null
  const was = party[at]
  // Those the one played had with them are the party itself.
  const group = party.map((member, i) => (i === at ? { ...heroMember(mine, sheet.hero), bench: was.bench === true, hurt: was.hurt === true } : member))
  return { ...omit(memberRecord(was), GROUP), ...story, party: group, ...(sheet.box ? { box: sheet.box } : {}), hero: to, heroes }
}

/** A write applied to a copy of the variables, as the server's applyWrites does (replace and remove). */
export function withWrites(state, writes) {
  const next = structuredClone(state ?? {})
  for (const write of writes) {
    const keys = splitPath(write?.path)
    if (!keys.length || keys.some(key => PROTOTYPE_KEYS.has(key))) continue
    let at = next
    for (const key of keys.slice(0, -1)) {
      if (at[key] === null || typeof at[key] !== 'object') at[key] = {}
      at = at[key]
    }
    if (write.op === 'remove') delete at[/** @type {string} */ (keys.at(-1))]
    else at[/** @type {string} */ (keys.at(-1))] = structuredClone(write.value)
  }
  return next
}

/**
 * The card's variables as they go with a switch to `to`: the played one's subtree into their row of the others (with
 * the fields `heroFields` keeps outside it), the new one's row into the subtree and out of the others, and who is
 * played. Read from `state`, whoever it says is played now.
 */
export function swapWrites(book, state, to) {
  const root = selfRoot(book)
  const said = unwrap(getPath(state ?? {}, book.bindings.hero))
  const from = typeof said === 'string' ? said.trim() : ''
  const kept = unwrap(getPath(state ?? {}, book.bindings.heroes))
  const others = isRecord(kept) ? omit(kept, [to]) : {}
  const next = isRecord(kept?.[to]) ? structuredClone(kept[to]) : {}
  const fields = Object.entries(book.heroFields ?? {})
  const writes = []
  if (from && from !== to) {
    const mine = root ? getPath(state ?? {}, root) : null
    const leaving = isRecord(mine) ? structuredClone(mine) : {}
    for (const [key, path] of fields) {
      const value = getPath(state ?? {}, path)
      if (value !== undefined) leaving[key] = structuredClone(value)
    }
    others[from] = leaving
  }
  for (const [key, path] of fields) {
    if (!Object.hasOwn(next, key)) continue
    writes.push({ op: 'replace', path, value: next[key] })
    delete next[key]
  }
  if (root) writes.push({ op: 'replace', path: root, value: next })
  writes.push({ op: 'replace', path: book.bindings.heroes, value: others }, { op: 'replace', path: book.bindings.hero, value: to })
  return writes
}

/** Who the story says is played, and who the others are by its variables: { now, others (null where unreadable) }. */
export function castIn(book, state) {
  const said = unwrap(getPath(state ?? {}, book.bindings.hero))
  const now = typeof said === 'string' ? said.trim().slice(0, 40) : ''
  const kept = unwrap(getPath(state ?? {}, book.bindings.heroes))
  const others = isRecord(kept) ? Object.keys(kept).filter(name => name.trim() && !name.startsWith('$') && name !== now).map(name => name.slice(0, 40)).slice(0, MAX_HEROES) : null
  return { now, others }
}

/** Where one of the others is, by the fields `heroFields` keeps in their row: ['云渡集', '云阙']. */
export function whereOf(book, state, name) {
  const row = unwrap(getPath(state ?? {}, book.bindings.heroes))?.[name]
  if (!isRecord(row)) return []
  return Object.keys(book.heroFields ?? {}).map(key => unwrap(row[key])).filter(value => typeof value === 'string' && value.trim()).map(value => value.trim().slice(0, 24))
}

/**
 * The heroes for the model: who is played, and each of the others, whether they are with the player and where.
 * Null in a story of one.
 */
export function heroesTold(sheet, book, state) {
  if (!heroesOn(book) || !sheet?.hero) return null
  const together = new Set((sheet.party ?? []).filter(member => member.hero).map(member => member.name))
  return { now: sheet.hero, others: rosterOf(sheet).slice(1).map(name => ({ name, together: together.has(name), where: together.has(name) ? [] : whereOf(book, state, name) })) }
}

/** heroFields as kept: { the key in a row of the others: a path outside the played one's subtree }. */
export function cleanHeroFields(value) {
  const out = {}
  if (!isRecord(value)) return out
  for (const [key, path] of Object.entries(value).slice(0, 8)) if (key.trim() && !PROTOTYPE_KEYS.has(key) && typeof path === 'string' && path.trim()) out[key.trim().slice(0, 24)] = path.trim().slice(0, 120)
  return out
}

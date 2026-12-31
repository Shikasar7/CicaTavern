// @ts-check
// 活物 (creator-kit/tutorial/04a-模拟经营.md): what lives with the house beside its people. A card that writes `beasts` may have
// some come to stay: each is fed once a day, petted, grows up step by step (its 形态) and lends a paw about the house.
// One that lives `with` someone needs no 栏; the others each take one (a place of the `pen` kind, one for each of its levels).
// `sim.beasts`: [{ id, level, exp, close, form, post, fed (the day), pet (the day) }]. Pure, shared by the page and the
// server: no DOM, no clock. Runs on old WebViews too: no ??=, no \p{}.
import { cleanNeeds, hasAll, needsNow, takeAll } from './stuff.js'
import { tuned, tunedAt } from './tune.js'

export const PEN_TOP = 3
export const BEAST_TOP = 25
/** What they do: more days a dish keeps, more guests, less trouble at the door, more of the rations on the road, a plot more and a better make where they are. */
export const BEAST_JOBS = ['fresh', 'patrons', 'guard', 'carry', 'harvest', 'quality']
/** The two that are done at a place, and the kinds of place. */
export const PLACED = { harvest: ['grow', 'craft'], quality: ['grow', 'craft'] }
// One not fed for more than so many days mopes and does nothing; what a meal (plain, to its liking, what it loves) and
// an hour with it come to: the card's 数值表 (tune.js beasts.*).
const TASTES = ['plain', 'likes', 'loves']
const clip = (value, max = 24) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '')
const cleanId = (value, fallback) => String(value ?? '').trim().replace(/[^a-zA-Z0-9_一-龥-]/g, '').slice(0, 24) || fallback
const whole = (value, least, most, fallback) => {
  const n = Math.round(Number(value))
  return value !== null && value !== undefined && value !== '' && Number.isFinite(n) ? Math.max(least, Math.min(most, n)) : fallback
}
const cleanJob = raw => (BEAST_JOBS.includes(raw?.id) ? { id: raw.id, value: whole(raw.value, 1, 9, 1) } : null)

/**
 * A card's `beasts`: [{ id, name, with? (whom it lives with), likes: [tags], loves: [things], note?, forms: [{ name, at?: { level, close },
 * needs?, job, also? }] (up to three, the first from the start) }]. `known(ref)` → a thing of the store's, or null.
 */
export function cleanBeasts(raw, known, book = null) {
  const seen = new Set()
  return (Array.isArray(raw) ? raw : []).slice(0, tuned(book, 'caps.beasts')).map((item, i) => ({
    id: cleanId(item?.id, `beast-${i + 1}`), name: clip(item?.name, 12), ...(clip(item?.with) ? { with: clip(item.with) } : {}),
    likes: [...new Set((Array.isArray(item?.likes) ? item.likes : []).map(tag => clip(tag, 10)).filter(Boolean))].slice(0, 4),
    loves: [...new Set((Array.isArray(item?.loves) ? item.loves : []).map(ref => known(clip(ref))?.id).filter(Boolean))].slice(0, 4),
    ...(clip(item?.note, 80) ? { note: clip(item.note, 80) } : {}),
    forms: (Array.isArray(item?.forms) ? item.forms : []).slice(0, 3).map((form, n) => ({
      name: clip(form?.name, 12) || clip(item?.name, 12), ...(clip(form?.note, 80) ? { note: clip(form.note, 80) } : {}),
      ...(n ? { at: { level: whole(form?.at?.level, 2, BEAST_TOP, 8 * n), close: whole(form?.at?.close, 0, 100, 40 * n) } } : {}),
      ...(n && cleanNeeds(form?.needs, known).length ? { needs: cleanNeeds(form.needs, known) } : {}),
      ...(cleanJob(form?.job) ? { job: cleanJob(form.job) } : {}), ...(cleanJob(form?.also) ? { also: cleanJob(form.also) } : {}),
    })),
  })).filter(item => item.name && item.forms.length && !seen.has(item.id) && seen.add(item.id))
}

export const beastsOn = book => Boolean(book?.beasts?.length)
export const beastDef = (book, ref) => (book?.beasts ?? []).find(item => item.id === ref || item.name === ref) ?? null
export const beastsOf = sim => sim?.beasts ?? []
export const ownsBeast = (sim, id) => beastsOf(sim).some(one => one.id === id)
export const formOf = (book, one) => beastDef(book, one?.id)?.forms[one?.form ?? 0] ?? null
/** How many can be kept beside those who live with someone, and how many are. */
export const penRoom = (sim, book) => (sim?.slots ?? []).reduce((sum, slot) => (slot.unlocked && (book?.slots ?? []).find(def => def.id === slot.id)?.kind === 'pen' ? sum + Math.min(PEN_TOP, slot.level || 1) : sum), 0)
export const pensUsed = (sim, book) => beastsOf(sim).filter(one => !beastDef(book, one.id)?.with).length
/** Whether a beast can come to stay now: 'had' | 'full' | ''. */
export const beastBars = (sim, book, id) => (ownsBeast(sim, id) ? 'had' : !beastDef(book, id)?.with && pensUsed(sim, book) >= penRoom(sim, book) ? 'full' : '')
/** One comes to stay (in place). → its definition, or null */
export function gainBeast(sim, book, ref) {
  const def = beastDef(book, ref)
  if (!def || beastBars(sim, book, def.id)) return null
  sim.beasts = [...beastsOf(sim), { id: def.id, level: 1, exp: 0, close: 10, form: 0, fed: sim.day, pet: 0 }]
  return def
}

/** What the next level takes. */
export const beastNeeds = (level, book = null) => tuned(book, 'beasts.expBase') + tuned(book, 'beasts.expPerLevel') * level
/** How far it can come in the form it has. */
export const beastCap = (book, one) => Math.min(BEAST_TOP, (beastDef(book, one.id)?.forms[(one.form ?? 0) + 1]?.at.level ?? BEAST_TOP - 2) + 2)
function learns(book, one, exp) {
  const top = beastCap(book, one), was = one.level
  one.exp += exp
  while (one.level < top && one.exp >= beastNeeds(one.level, book)) {
    one.exp -= beastNeeds(one.level, book)
    one.level += 1
  }
  if (one.level >= top) one.exp = Math.min(one.exp, beastNeeds(one.level, book) - 1)
  return one.level - was
}
/** How much a beast makes of a pile: 'loves' | 'likes' | 'plain'. */
export const tasteOf = (def, pile) => (def.loves.includes(pile.itemId) ? 'loves' : (pile.tags ?? []).some(tag => def.likes.includes(tag)) ? 'likes' : 'plain')
/** What it can be given: every pile that is food to it, the best liked first. */
export const mealsFor = (sim, book, id) => {
  const def = beastDef(book, id), rank = { loves: 0, likes: 1, plain: 2 }
  return (sim?.stock ?? []).filter(pile => tasteOf(def, pile) !== 'plain').map(pile => ({ pile, taste: tasteOf(def, pile) })).sort((a, b) => rank[a.taste] - rank[b.taste] || Number(Boolean(b.pile.stale)) - Number(Boolean(a.pile.stale)) || a.pile.price - b.pile.price)
}
/** One piece from the store for today's meal (in place). → { def, taste, name, ups } or null */
export function feedBeast(sim, book, id, itemId) {
  const one = beastsOf(sim).find(item => item.id === id), def = beastDef(book, id)
  if (!one || !def || one.fed === sim.day) return null
  const meal = mealsFor(sim, book, id).find(item => item.pile.itemId === itemId)
  if (!meal) return null
  meal.pile.count -= 1
  sim.stock = sim.stock.filter(pile => pile.count > 0)
  const exp = tunedAt(book, 'beasts.mealExp', TASTES.indexOf(meal.taste)), close = tunedAt(book, 'beasts.mealClose', TASTES.indexOf(meal.taste))
  // What has gone off is eaten too, with half the good of it.
  one.close = Math.min(100, one.close + (meal.pile.stale ? Math.floor(close / 2) : close))
  one.fed = sim.day
  return { def, taste: meal.taste, name: meal.pile.name, ups: learns(book, one, meal.pile.stale ? Math.round(exp / 2) : exp), level: one.level }
}
/** An hour with it (in place), once a day. → { def } or null */
export function petBeast(sim, book, id) {
  const one = beastsOf(sim).find(item => item.id === id), def = beastDef(book, id)
  if (!one || !def || one.pet === sim.day || sim.ap < 1) return null
  sim.ap -= 1
  one.pet = sim.day
  one.close = Math.min(100, one.close + tuned(book, 'beasts.petClose'))
  learns(book, one, tuned(book, 'beasts.petExp'))
  return { def }
}
/** How a beast's next form stands: { form, level, close, needs, ready, lacksLevel, lacksClose }, or null with none. */
export function nextForm(sim, book, id) {
  const one = beastsOf(sim).find(item => item.id === id), form = beastDef(book, id)?.forms[(one?.form ?? 0) + 1]
  if (!one || !form) return null
  const lacksLevel = Math.max(0, form.at.level - one.level), lacksClose = Math.max(0, form.at.close - one.close)
  return { form, ...form.at, needs: needsNow(sim, book, form.needs), lacksLevel, lacksClose, ready: !lacksLevel && !lacksClose && hasAll(sim, form.needs) }
}
/** It grows into its next form (in place). → { def, was, form } or null */
export function evolveBeast(sim, book, id) {
  const next = nextForm(sim, book, id)
  if (!next?.ready || !takeAll(sim, next.form.needs)) return null
  const one = beastsOf(sim).find(item => item.id === id), was = formOf(book, one)
  one.form = (one.form ?? 0) + 1
  return { def: beastDef(book, id), was, form: next.form }
}

/** Where a beast may be put: the places its work is done at; none for one whose work is about the house. */
export const postsFor = (sim, book, id) => {
  const form = formOf(book, beastsOf(sim).find(one => one.id === id)), kinds = [form?.job, form?.also].flatMap(job => PLACED[job?.id] ?? [])
  return kinds.length ? (sim.slots ?? []).filter(slot => slot.unlocked && kinds.includes((book.slots ?? []).find(def => def.id === slot.id)?.kind)) : []
}
export function postBeast(sim, book, id, slotId) {
  const one = beastsOf(sim).find(item => item.id === id)
  // Once a day: one beast does not lend a paw at every place in turn.
  if (!one || one.moved === sim.day || (slotId && !postsFor(sim, book, id).some(slot => slot.id === slotId)) || (one.post ?? '') === slotId) return null
  if (slotId) one.post = slotId
  else delete one.post
  one.moved = sim.day
  return beastDef(book, id)
}
/** Whether it is up to anything today: fed lately. */
export const beastWell = (sim, one, book = null) => sim.day - (one.fed ?? 0) <= tuned(book, 'beasts.hungryDays')
/** How much the beasts do of one thing: about the house, or at a place. */
export function beastHelp(sim, book, job, slotId = '') {
  if (!sim?.beasts?.length) return 0
  return sim.beasts.filter(one => beastWell(sim, one, book) && (!PLACED[job] || one.post === slotId)).flatMap(one => { const form = formOf(book, one); return [form?.job, form?.also] }).reduce((sum, one) => (one?.id === job ? sum + one.value : sum), 0)
}
/** Who of them can go along to a fight, and how far above what the card gives them: a level for each three they came up. */
export const beastFighters = (sim, book) => beastsOf(sim).filter(one => beastWell(sim, one, book)).map(one => ({ name: beastDef(book, one.id)?.name ?? '', more: Math.floor((one.level - 1) / 2) + 2 * (one.form ?? 0), beast: one.id })).filter(one => one.name)
/** What a fight beside the keeper comes to for it (in place). → how many levels it came up */
export function beastFought(sim, book, name, won) {
  const one = beastsOf(sim).find(item => beastDef(book, item.id)?.name === name)
  if (!one) return null
  one.close = Math.min(100, one.close + 2)
  return { levels: learns(book, one, won ? 30 : 12), level: one.level }
}

/** A board's beasts put right (in place). */
export function mendBeasts(sim, book) {
  if (!beastsOn(book)) {
    delete sim.beasts
    return
  }
  if (sim.beasts === undefined) return
  const seen = new Set()
  sim.beasts = (Array.isArray(sim.beasts) ? sim.beasts : []).filter(one => one && beastDef(book, one.id) && !seen.has(one.id) && seen.add(one.id)).map(one => ({
    id: one.id, level: whole(one.level, 1, BEAST_TOP, 1), exp: whole(one.exp, 0, 9999, 0), close: whole(one.close, 0, 100, 0), form: whole(one.form, 0, beastDef(book, one.id).forms.length - 1, 0),
    fed: whole(one.fed, 0, 9999, 0), pet: whole(one.pet, 0, 9999, 0), ...((book.slots ?? []).some(slot => slot.id === one.post) ? { post: one.post } : {}), ...(Number.isInteger(one.moved) ? { moved: one.moved } : {}),
  }))
}

// 下一步 (creator-kit/tutorial/04a-模拟经营.md): what is nearest to be had, so there is always something to go for: what the
// next 品级 asks (renown.js), the next thing money buys that makes the house do more, and what will not wait past today.
// Told in fields, not words: the page says them in its own language. Pure, shared by the page and the server.
// Runs on old WebViews too: no ??=, no \p{}.
import { beastDef, beastsOf, mealsFor, nextForm } from './beasts.js'
import { wallNow } from './bouts.js'
import { MAX_SLOT, PATH_AT, POST_STAT, canWork, crewAt, crewOf, seatsOf } from './crew.js'
import { deedsLeft, deedsNow, deedsOn, slotShown } from './deeds.js'
import { forgeOf, levelNeeds, printsNow, temperNow, topOf } from './forge.js'
import { atEnding } from './endings.js'
import { currentGoalOf, recipesFor, upgradeCost } from './engine.js'
import { MENU, SEATS, almsFit, almsRoom, goingOff, lotRoom, patronsOn, spareOf } from './patrons.js'
import { pledgeNow } from './ledger.js'
import { dishChoices, feastNow, feastsOn, laidOn } from './feasts.js'
import { nextGrade } from './renown.js'
import { hasAll } from './stuff.js'
import { BATCH, PLOTS, batchOn, grownBy, knows } from './yield.js'

/** A house that has made nothing yet is taken to make this much a day. */
const FIRST_NET = 150
/** What the house has made of a day lately, wages paid. */
export const netOf = sim => Math.max(20, sim?.recent?.length ? sim.recent.reduce((sum, n) => sum + n, 0) / sim.recent.length : FIRST_NET)

/** What another level of a place gives: [{ id: 'plots' | 'batch' | 'seats' | 'menu' | 'hands' | 'day' | 'path' | 'fresh', n }]. */
export function levelGives(sim, book, slot) {
  const def = (book.slots ?? []).find(one => one.id === slot?.id)
  const level = slot?.level || 1
  if (!def || level >= topOf(def)) return []
  const grows = (growth, more = 0) => grownBy(growth, level + 1) - grownBy(growth, level) + (level + 1 >= MAX_SLOT ? more : 0)
  return [
    ...(batchOn(book) && def.kind === 'grow' ? [{ id: 'plots', n: grows(def.plots ?? PLOTS, 2) }] : []),
    ...(batchOn(book) && def.kind === 'craft' ? [{ id: 'batch', n: grows(def.batch ?? BATCH, 2) }] : []),
    ...(patronsOn(book) && def.kind === 'service' ? [{ id: 'seats', n: grows(def.seats ?? SEATS) }, { id: 'menu', n: grows(def.menu ?? MENU) }] : []),
    ...(def.kind === 'store' ? [{ id: 'fresh', n: 1 }] : []),
    ...(def.kind === 'pen' ? [{ id: 'pens', n: 1 }] : []),
    ...(def.kind === 'forge' ? [{ id: 'temper', n: level + 1 }] : []),
    ...(POST_STAT[def.kind] && seatsOf({ level: level + 1 }, def.kind) > seatsOf({ level }, def.kind) ? [{ id: 'hands', n: 1 }] : []),
    ...(level + 1 === 4 && ['grow', 'craft'].includes(def.kind) ? [{ id: 'day', n: 1 }] : []),
    ...(level + 1 === PATH_AT && !['store', 'forge', 'pen'].includes(def.kind) ? [{ id: 'path', n: 1 }] : []),
  ].filter(one => one.n > 0)
}

/** Everything money buys now that makes the house do more: [{ what, id, cost, days (0: there is the money), op }], the soonest first and of those the dearest. */
export function buysNow(sim, book) {
  const net = netOf(sim)
  const out = []
  const add = (what, id, cost, op, more = {}) => out.push({ what, id, cost, short: Math.max(0, cost - sim.funds), days: Math.ceil(Math.max(0, cost - sim.funds) / net), op, ...more })
  if (deedsOn(book)) for (const { deed, own, before, cost } of deedsNow(sim, book)) if (!own && !before.length) add('deed', deed.id, cost, { op: 'redeem', id: deed.id })
  for (const slot of sim.slots ?? []) {
    const def = (book.slots ?? []).find(one => one.id === slot.id)
    if (!def || !slotShown(sim, book, slot.id)) continue
    if (!slot.unlocked) add('slot', slot.id, def.unlockCost || 220, { op: 'unlock_slot', slotId: slot.id })
    else if ((slot.level || 1) < Math.min(MAX_SLOT, topOf(def)) && hasAll(sim, levelNeeds(def, slot.level || 1))) add('upgrade', slot.id, upgradeCost(book, slot, sim.day), { op: 'upgrade_slot', slotId: slot.id }, { level: (slot.level || 1) + 1, gives: levelGives(sim, book, slot) })
  }
  for (const { item, price, open } of recipesFor(sim, book)) if (open) add('recipe', item.id, price, { op: 'buy_recipe', itemId: item.id })
  for (const relic of book.relics ?? []) if (!relic.gift && !(sim.unlockedRelics ?? []).includes(relic.id)) add('relic', relic.id, relic.cost || 180, { op: 'buy_relic', relicId: relic.id })
  // What the forge could make now, and make better, with the stuff there is.
  const forge = forgeOf(sim, book)
  if (forge && !forge.work) for (const { print, item, own, needs, stalled } of printsNow(sim, book)) if (!own && hasAll(sim, needs) && !['busy', 'hands'].includes(stalled)) add('forge', print.id, print.cost, { op: 'forge', slotId: forge.id, blueprint: print.id }, { name: item.name })
  if (forge) for (const id of sim.gear?.own ?? []) {
    const better = temperNow(sim, book, id)
    if (better && !['stuff', 'level', 'busy'].includes(better.stalled)) add('temper', id, better.cost, { op: 'temper', gear: id }, { name: better.item.name, to: better.to })
  }
  // Of what there is the money for: a 地契 before all else, then what makes the house sell more, then the rest.
  const kindOf = id => (book.slots ?? []).find(def => def.id === id)?.kind
  const rank = one => (one.what === 'deed' ? 0 : one.what === 'recipe' || ['craft', 'service', 'grow'].includes(kindOf(one.id)) ? 1 : 2)
  return out.sort((a, b) => a.days - b.days || (a.days ? a.cost - b.cost : rank(a) - rank(b) || b.cost - a.cost))
}

/** What will not wait past today, the weightiest: { what: 'goal' | 'debt' | 'order' | 'feast' | 'recruit' | 'short' | 'stalled' | 'spare' | 'off' | 'bounty', … }, or null. */
export function dueToday(sim, book) {
  const goal = currentGoalOf(book, sim.day)
  if (goal && goal.daysLeft <= 1) return { what: 'goal', need: goal.target, have: sim.funds, ...(goal.big ? { big: true } : {}) }
  if (book.debt && sim.debt > 0 && book.debt.due >= sim.day && book.debt.due - sim.day <= 2) return { what: 'debt', need: sim.debt, have: sim.funds, left: book.debt.due - sim.day + 1 }
  const order = (sim.orders ?? []).find(one => !one.done && one.daysLeft <= 1)
  if (order) return { what: 'order', id: order.id, name: order.itemName, count: order.count ?? 1, have: (sim.stock ?? []).reduce((sum, pile) => ((pile.itemId === order.itemId || pile.name === order.itemName) && !pile.stale ? sum + pile.count : sum), 0) }
  const table = feastsOn(book) ? feastNow(sim, book) : null
  const there = table ? laidOn(sim, table.feast).filter(one => one.laid).length : 0
  if (table && table.left <= 4 && there < table.feast.menu.length) return { what: 'feast', name: table.feast.name, left: table.left, have: there, need: table.feast.menu.length }
  // A place that stands still: somebody or something is wanted there.
  const still = batchOn(book) ? (sim.slots ?? []).filter(slot => slot.unlocked && !(slot.damaged > 0) && slot.status === 'idle' && ['grow', 'craft'].includes(book.slots.find(def => def.id === slot.id)?.kind)) : []
  const worst = still.find(slot => !slot.order || slot.stalled === 'hands' || !crewAt(slot).length) ?? still.find(slot => slot.stalled)
  // Nobody to put there, and 招贤帖 in hand: that is what to do about it.
  const idle = crewOf(sim, book).some(person => canWork(sim, book, person.name) && !sim.slots.some(slot => crewAt(slot).includes(person.name)))
  if (worst?.order && (worst.stalled ?? 'hands') === 'hands' && !idle && sim.tokens > 0 && book.recruits?.length) return { what: 'recruit', count: sim.tokens }
  if (worst) return { what: 'stalled', id: worst.id, why: !worst.order ? 'order' : worst.stalled ?? 'hands' }
  // The kind most short yesterday, of what it came for, eaten or seen not to be there.
  const short = patronsOn(book) ? shortest(sim, book) : null
  if (short) return short
  // More of a thing than guests will take, and what there is to do with it.
  const spare = patronsOn(book) && (book.patrons.lots || book.patrons.alms) ? spareWays(sim, book) : null
  if (spare) return spare
  const off = patronsOn(book) ? goingOff(sim, book) : 0
  if (off) return { what: 'off', count: off }
  const bounty = wallNow(sim, book).find(up => up.left === 1 && !up.sent)
  if (bounty) return { what: 'bounty', title: bounty.bounty.title }
  return null
}

/**
 * What there is more of than will be sold, and the ways out for it that are open today: { what: 'spare', itemId, name, count,
 * off, ways: ['lot' | 'alms' | 'feed' | 'keep' | 'feast'], into? (what it can be made into that keeps) }, or null with none.
 */
export function spareWays(sim, book, seedBase = 'sim') {
  const spare = spareOf(sim, book, seedBase)
  if (!spare) return null
  const piles = (sim.stock ?? []).filter(pile => pile.itemId === spare.itemId && !pile.stale)
  const into = (book.catalog ?? []).find(item => item.kind === 'product' && (item.from === spare.itemId || item.from === spare.name) && (item.keeps ?? 'keeps') !== 'fresh' && knows(sim, item))
  const table = feastsOn(book) ? feastNow(sim, book) : null
  const ways = [
    ...(lotRoom(sim, book) > 0 ? ['lot'] : []),
    ...(almsRoom(sim, book) > 0 && piles.some(pile => almsFit(book, pile)) ? ['alms'] : []),
    ...(beastsOf(sim).some(one => one.fed !== sim.day && mealsFor(sim, book, one.id).some(meal => meal.pile.itemId === spare.itemId)) ? ['feed'] : []),
    ...(into ? ['keep'] : []),
    ...(table && laidOn(sim, table.feast).some(({ dish, laid }) => !laid && dishChoices(sim, book, dish).some(one => one.itemId === spare.itemId)) ? ['feast'] : []),
  ]
  return ways.length ? { what: 'spare', ...spare, ways, ...(into ? { into: into.name } : {}) } : null
}

/** Yesterday's guests: the kind that most went without, if enough did to be worth a word: { what: 'short', kind, wants, count, left }, or null. */
export function shortest(sim, book) {
  const report = sim.lastReport?.patrons
  if (!report || report.came === undefined || sim.lastReport.day !== sim.day - 1) return null
  const all = report.came + (report.left ?? 0)
  const [id, one] = Object.entries(report.byKind ?? {}).map(([id, one]) => [id, { left: one.left ?? 0, count: one.came - one.served + (one.left ?? 0) }]).sort((a, b) => b[1].count - a[1].count)[0] ?? []
  const kind = book.patrons.kinds.find(one => one.id === id)
  return kind && one.count >= 3 && one.count >= all * 0.1 ? { what: 'short', kind: kind.name, wants: kind.wants, count: one.count, left: one.left } : null
}

/** The 地契 not bought back yet as their last day comes near: { what: 'deeds', count, need, have, left (days, today among them) }, or null. */
const DUE_DAYS = 7
export function dueDeeds(sim, book) {
  const left = book.debt ? book.debt.due - sim.day + 1 : 0
  const still = deedsOn(book) ? deedsLeft(sim, book).length : 0
  return still && left > 0 && left <= DUE_DAYS ? { what: 'deeds', count: still, need: sim.debt, have: sim.funds, left } : null
}
/** The beast nearest to its next form: { what: 'evolve', id, name, form, level, close, lacks, ready }, or null. */
function nearForm(sim, book) {
  return beastsOf(sim).map(one => ({ one, next: nextForm(sim, book, one.id) })).filter(({ next }) => next).map(({ one, next }) => ({ what: 'evolve', id: one.id, name: beastDef(book, one.id).name, form: next.form.name, level: next.lacksLevel, close: next.lacksClose, lacks: next.needs.filter(need => need.have < need.count).map(need => ({ name: need.name, count: need.count - need.have })), ready: next.ready }))
    .sort((a, b) => Number(b.ready) - Number(a.ready) || a.level + a.close / 4 - (b.level + b.close / 4))[0] ?? null
}

/** The piece the forge is nearest to making for want of stuff: { what: 'forge', id, name, lacks: [{ name, count }] }, or null. */
function nearForge(sim, book) {
  const forge = forgeOf(sim, book)
  if (!forge || forge.work) return null
  const short = one => one.needs.reduce((sum, need) => sum + Math.max(0, need.count - need.have), 0)
  const one = printsNow(sim, book).filter(found => !found.own && short(found) > 0).sort((a, b) => short(a) - short(b) || b.item.grade - a.item.grade)[0]
  return one ? { what: 'forge', id: one.print.id, name: one.item.name, lacks: one.needs.filter(need => need.have < need.count).map(need => ({ name: need.name, count: need.count - need.have })) } : null
}

/**
 * The 下一步 of a board, at most three: { kind: 'grade', grade, id, have, need, level?, done (how many of it are), of, gives, ready },
 * { kind: 'buy', what, id, cost, short, days, op, gives? }, { kind: 'today', what, … }; with nothing that will not wait, { kind: 'raise', what: 'forge' | 'evolve', … } (what is nearest of what is brought up or made);
 * { kind: 'pledge', … } in place of the 品级 while an aim of these seven days is taken on (ledger.js); before them all { kind: 'due', … } as the last day of the 地契 comes near. One there is nothing of is left out.
 */
export function nextSteps(sim, book) {
  if (!sim || atEnding(sim)) return []
  const out = []
  const next = nextGrade(sim, book)
  if (next) {
    const left = next.needs.filter(item => !item.done).sort((a, b) => b.have / b.need - a.have / a.need)
    out.push({ kind: 'grade', grade: next.grade, ...(left[0] ? { id: left[0].id, have: left[0].have, need: left[0].need, ...(left[0].level ? { level: left[0].level } : {}) } : {}), done: next.needs.length - left.length, of: next.needs.length, gives: next.gives ?? [], ready: next.ready })
  }
  const [buy] = buysNow(sim, book)
  if (buy) out.push({ kind: 'buy', ...buy })
  const today = dueToday(sim, book)
  const beast = nearForm(sim, book), piece = today && !beast?.ready ? null : nearForge(sim, book)
  const raise = beast?.ready ? beast : today ? null : sim.day % 2 && piece ? piece : beast ?? piece
  if (today && !beast?.ready) out.push({ kind: 'today', ...today })
  else if (raise) out.push({ kind: 'raise', ...raise })
  // An aim the keeper has taken on for these days is what is first on their mind.
  const aim = pledgeNow(sim, book)
  if (aim && !aim.done) out.splice(0, out[0]?.kind === 'grade' && !out[0].ready ? 1 : 0, { kind: 'pledge', name: aim.item.name, ask: aim.item.ask, have: aim.have, need: aim.need, left: aim.left, gives: aim.item.gives })
  const due = dueDeeds(sim, book)
  return due ? [{ kind: 'due', ...due }, ...out.filter(step => step.kind !== 'grade' && step.what !== 'debt').slice(0, 2)] : out.slice(0, 3)
}

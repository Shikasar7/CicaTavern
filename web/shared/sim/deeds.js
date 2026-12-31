// @ts-check
// 地契 (creator-kit/tutorial/04a-模拟经营.md): a card that writes `deeds` has its debt in pieces, each a part of the house
// bought back for good: more plots, more seats, a place that was not to be had, a kind of guest. `sim.deeds`: the ids of
// those bought. `sim.debt` goes on being what is owed in all, always what those left cost, so every ending that asks
// after the debt reads as before. Pure, shared by the page and the server: no DOM, no clock.
// Runs on old WebViews too: no ??=, no \p{}.

const MAX_DEEDS = 12
const clip = (value, max = 24) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '')
const cleanId = (value, fallback) => String(value ?? '').trim().replace(/[^a-zA-Z0-9_一-龥-]/g, '').slice(0, 24) || fallback
const whole = (value, least, most, fallback) => {
  const n = Math.round(Number(value))
  return value !== null && value !== undefined && value !== '' && Number.isFinite(n) ? Math.max(least, Math.min(most, n)) : fallback
}
const counts = (raw, most) => Object.fromEntries(Object.entries(raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}).map(([id, n]) => [cleanId(id, ''), whole(n, 0, most, 0)]).filter(([id, n]) => id && n).slice(0, 8))
const ids = raw => [...new Set((Array.isArray(raw) ? raw : []).map(id => cleanId(id, '')).filter(Boolean))].slice(0, 8)

/**
 * { id, name, cost, first?, last?, after?: [ids], note?, opens: { plots: { place: n }, seats: { place: n }, guests, slots: [places], kinds:
 * [guests], aging, areas: [ids], wall, rooms, volume } }. `slots`: places that show only once it is bought. `areas`, `wall`, `rooms` and
 * `volume` are kept for what reads them.
 */
export function cleanDeeds(raw) {
  const seen = new Set()
  const out = (Array.isArray(raw) ? raw : []).slice(0, MAX_DEEDS).map((item, i) => {
    const opens = item?.opens && typeof item.opens === 'object' ? item.opens : {}
    const plots = counts(opens.plots, 20), seats = counts(opens.seats, 60)
    return {
      id: cleanId(item?.id, `deed-${i + 1}`), name: clip(item?.name, 12), cost: whole(item?.cost, 1, 1000000, 0),
      ...(item?.first === true ? { first: true } : {}), ...(item?.last === true && item?.first !== true ? { last: true } : {}),
      ...(ids(item?.after).length ? { after: ids(item.after) } : {}),
      ...(clip(item?.note, 80) ? { note: clip(item.note, 80) } : {}),
      opens: {
        ...(Object.keys(plots).length ? { plots } : {}), ...(Object.keys(seats).length ? { seats } : {}),
        ...(whole(opens.guests, 0, 60, 0) ? { guests: whole(opens.guests, 0, 60, 0) } : {}),
        ...(ids(opens.slots).length ? { slots: ids(opens.slots) } : {}), ...(ids(opens.kinds).length ? { kinds: ids(opens.kinds) } : {}),
        ...(ids(opens.areas).length ? { areas: ids(opens.areas) } : {}),
        ...(opens.aging === true ? { aging: true } : {}), ...(opens.rooms === true ? { rooms: true } : {}),
        ...(whole(opens.wall, 0, 9, 0) ? { wall: whole(opens.wall, 0, 9, 0) } : {}), ...(whole(opens.volume, 0, 99, 0) ? { volume: whole(opens.volume, 0, 99, 0) } : {}),
        // What of it a later version does, in the card's words.
        ...(clip(opens.later, 40) ? { later: clip(opens.later, 40) } : {}),
      },
    }
  }).filter(deed => deed.name && deed.cost && !seen.has(deed.id) && seen.add(deed.id))
  // One that waits for a 地契 that is not there would wait for ever.
  for (const deed of out) {
    const after = (deed.after ?? []).filter(id => id !== deed.id && seen.has(id))
    if (after.length) deed.after = after
    else delete deed.after
  }
  return out
}

export const deedsOn = book => Boolean(book?.deeds?.length)
export const totalOf = deeds => deeds.reduce((sum, deed) => sum + deed.cost, 0)
export const ownsDeed = (sim, id) => (sim?.deeds ?? []).includes(id)
export const deedsLeft = (sim, book) => (book?.deeds ?? []).filter(deed => !ownsDeed(sim, deed.id))
/** Whether a place is to be seen at all: one that comes with a 地契 only once it is bought. */
export const slotShown = (sim, book, id) => !(book?.deeds ?? []).some(deed => !ownsDeed(sim, deed.id) && deed.opens.slots?.includes(id))

/** What stands before a 地契 can be bought: [deeds to buy first], none when it is its turn. */
export function deedsBefore(sim, book, deed) {
  const left = deedsLeft(sim, book).filter(one => one.id !== deed.id)
  const first = left.filter(one => one.first)
  if (!deed.first && first.length) return first
  if (deed.last) return left.filter(one => !one.last)
  return left.filter(one => deed.after?.includes(one.id))
}
/** What it costs now: what the keeper has had let off (`sim.relief`, shadow.js) goes to the next one bought. */
export const deedCost = (sim, deed) => Math.max(0, deed.cost - (sim?.relief ?? 0))
/** Every 地契 as the board has it: [{ deed, own, before: [names], cost, able }]. */
export const deedsNow = (sim, book) => (book?.deeds ?? []).map(deed => {
  const own = ownsDeed(sim, deed.id), before = own ? [] : deedsBefore(sim, book, deed), cost = deedCost(sim, deed)
  return { deed, own, before, cost, able: !own && !before.length && sim.funds >= cost }
})

/** `sim.debt` as the 地契 left make it (in place). */
export function syncDebt(sim, book) {
  if (!deedsOn(book)) {
    delete sim.deeds
    delete sim.relief
    return
  }
  const left = totalOf(deedsLeft(sim, book))
  if (!left) delete sim.relief
  sim.debt = Math.max(0, left - (sim.relief ?? 0))
}
/** Something let off what is owed (in place): off the next 地契 bought. → how much */
export function letOff(sim, book, amount) {
  const off = Math.max(0, Math.min(sim.debt ?? 0, Math.round(amount)))
  if (deedsOn(book)) {
    sim.relief = (sim.relief ?? 0) + off
    syncDebt(sim, book)
  } else sim.debt -= off
  return off
}
/** One bought back (in place), if it is its turn and there is the money. → { deed, paid }, or null */
export function redeem(sim, book, id) {
  const now = deedsNow(sim, book).find(one => one.deed.id === id)
  if (!now?.able) return null
  sim.funds -= now.cost
  const over = (sim.relief ?? 0) - (now.deed.cost - now.cost)
  if (over > 0) sim.relief = over
  else delete sim.relief
  sim.deeds = [...(sim.deeds ?? []), id]
  syncDebt(sim, book)
  return { deed: now.deed, paid: now.cost }
}

/**
 * A board's 地契 put right (in place). One from before there were any had paid so much of the whole: that buys back as many
 * as it goes for, in their order and the cheapest first, and the rest goes back in the till.
 */
export function mendDeeds(sim, book) {
  if (!deedsOn(book)) {
    delete sim.deeds
    delete sim.relief
    return
  }
  if (!Array.isArray(sim.deeds)) {
    let paid = totalOf(book.deeds) - (Number.isFinite(sim.debt) ? Math.min(sim.debt, totalOf(book.deeds)) : totalOf(book.deeds))
    sim.deeds = []
    for (;;) {
      const next = deedsLeft(sim, book).filter(deed => !deedsBefore(sim, book, deed).length && deed.cost <= paid).sort((a, b) => a.cost - b.cost)[0]
      if (!next) break
      paid -= next.cost
      sim.deeds.push(next.id)
    }
    sim.funds += paid
  } else sim.deeds = book.deeds.map(deed => deed.id).filter(id => sim.deeds.includes(id))
  if (!(Number.isInteger(sim.relief) && sim.relief > 0)) delete sim.relief
  syncDebt(sim, book)
}

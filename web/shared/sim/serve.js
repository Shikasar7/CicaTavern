// @ts-check
// 上客 (web/sim-serve.js): a day's counter as it is shown after closing, one guest after another: what comes when, and what
// there is to say at the end of it. The ticks are the engine's (patrons.js servePatrons); nothing here is worked out anew.
// Pure, so it can be tested without a page. Runs on old WebViews too: no ??=, no \p{}.

/** How long the whole of it may take, what one guest takes when there are few, and how long a big one is looked at. */
export const SHOW = { most: 20000, each: 620, big: 1100, out: 420 }

/**
 * When each thing is shown: [{ at (ms), tick } | { at, out (a thing just sold out) }], and how long it all takes.
 * `sum` on each is the day's takings as they stand after it, the cup of tea of whoever has come by then with it.
 */
export function showPlan(report) {
  const ticks = report?.ticks ?? []
  const out = new Map((report?.soldOut ?? []).map(item => [item.itemId, item.name]))
  // The last of a thing is when it runs out; said only where someone came for it after.
  const last = new Map()
  ticks.forEach((tick, i) => { if (tick.itemId && out.has(tick.itemId)) last.set(tick.itemId, i) })
  const bigs = ticks.filter(tick => tick.big).length
  const room = SHOW.most - bigs * SHOW.big - last.size * SHOW.out
  const step = ticks.length ? Math.min(SHOW.each, Math.max(60, room / ticks.length)) : 0
  const came = report?.patrons?.came ?? 0
  const heads = ticks.filter(tick => !tick.also && !tick.big).length
  const tea = heads ? (report.steps ?? []).filter(one => one.kind === 'tea').reduce((sum, one) => sum + one.delta, 0) / heads : 0
  const list = []
  let at = 0, sum = 0, seen = 0
  ticks.forEach((tick, i) => {
    if (!tick.also && !tick.big) seen += 1
    sum += (tick.sale ?? 0) + (tick.tip ?? 0)
    list.push({ at: Math.round(at), tick, sum: Math.round(sum + tea * seen) })
    at += step + (tick.big ? SHOW.big : 0)
    if (tick.itemId && last.get(tick.itemId) === i) {
      list.push({ at: Math.round(at), out: out.get(tick.itemId), sum: Math.round(sum + tea * seen) })
      at += SHOW.out
    }
  })
  return { list, length: Math.round(at), came }
}

/** What the day came to, in a few numbers: { came, served, missed, turned, left (went for want of goods), lost, sold, best: { item, star, sale, big } }. */
export function daySum(report) {
  const { came = 0, served = 0, missed = 0, turned = 0, left = 0 } = report?.patrons ?? {}
  const best = (report?.ticks ?? []).filter(tick => tick.sale).sort((a, b) => b.sale + b.tip - (a.sale + a.tip))[0] ?? null
  return { came, served, missed, turned, left, lost: report?.lost ?? 0, sold: (report?.soldItems ?? []).reduce((sum, item) => sum + item.count, 0), best }
}

/** Where the page's own closing and the server's are not the same: [{ id, here, there }], none when all is well. */
export function unlike(here, there) {
  if (!here || !there) return []
  return [['earned', here.earned, there.earned], ['came', here.patrons?.came, there.patrons?.came], ['missed', here.patrons?.missed, there.patrons?.missed], ['ticks', here.ticks?.length, there.ticks?.length]]
    .filter(([, a, b]) => a !== b).map(([id, a, b]) => ({ id, here: a, there: b }))
}

/** What only the server knows, for the page to leave sealed till the story is there: [{ id: 'event' | 'hunt' | 'night' | 'runs' | 'bids', … }]. */
export function sealedOf(sim, ops = []) {
  const out = []
  const choice = ops.find(op => op.op === 'choose')
  if (choice) out.push({ id: 'event', eventId: choice.eventId ?? sim?.pending?.id })
  for (const op of ops.filter(one => one.op === 'hunt')) {
    const id = op.id || sim?.bounty?.id
    out.push({ id: 'hunt', eventId: id ? `hunt-${id}` : '', who: op.who ?? '' })
  }
  if (sim?.shadow?.tonight) out.push({ id: 'night' })
  if ((sim?.shadow?.runs ?? []).some(run => run.day <= sim.day + 1)) out.push({ id: 'runs' })
  if (ops.some(op => op.op === 'trade' && op.stance && op.stance !== 'pass')) out.push({ id: 'bids' })
  return out
}

/** Match by both kind and id: a card can give an ordinary event the same id as a notice. */
export function letterResult(letter, results) {
  if (letter.id !== 'event' && letter.id !== 'hunt') return null
  return results.find(item => !item.ignored && item.id === letter.eventId && (item.builtin === 'hunt') === (letter.id === 'hunt')) ?? null
}

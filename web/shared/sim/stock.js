// @ts-check
// 库房: how the venue's store is kept. A pile is one thing of one make (and, where goods are sold by the guest, of one
// age: patrons.js), so what comes in joins the pile it is the same as. Pure, shared by the page and the server.
// Runs on old WebViews too: no ??=, no \p{}.

/** Whether two piles are of one age, gone off alike: a pile that says neither is fresh today. */
const sameAge = (a, b) => (a.age || 0) === (b.age || 0) && Boolean(a.stale) === Boolean(b.stale)

/** 往库房添加物品（相同 itemId + star + traitMult，放了一样久的自动合并堆叠）。 */
export function addStockItem(stock, item, count = 1) {
  if (count <= 0) return
  const star = Math.max(1, Math.min(4, Math.round(Number(item.star) || 1)))
  const traitMult = Number(item.traitMult) || 1
  const found = stock.find(s => s.itemId === item.itemId && s.star === star && Math.abs((s.traitMult || 1) - traitMult) < 0.01 && sameAge(s, item))
  if (found) {
    found.count += count
    return
  }
  stock.push({
    itemId: item.itemId,
    name: item.name,
    star,
    price: Math.max(5, Math.round(Number(item.price) || 30)),
    tags: [...(item.tags ?? [])],
    traitMult,
    ...(item.traitLabel ? { traitLabel: item.traitLabel } : {}),
    ...(item.age > 0 ? { age: item.age } : {}),
    ...(item.stale ? { stale: true } : {}),
    count,
  })
}

/** So many out of one pile that has them, the freshest of those that will do. → what was taken, or null. */
export function takeStockItem(stock, matcher, count = 1) {
  let idx = -1
  stock.forEach((s, i) => {
    if (s.count < count || !matcher(s)) return
    if (idx < 0 || keptFor(s) < keptFor(stock[idx])) idx = i
  })
  if (idx < 0) return null
  const picked = { ...stock[idx], count }
  stock[idx].count -= count
  if (stock[idx].count <= 0) stock.splice(idx, 1)
  return picked
}
const keptFor = pile => (pile.stale ? 1000 : 0) + (pile.age || 0)

/** How many of a thing there are, over all its piles. */
export const countOf = (stock, matcher) => (stock ?? []).reduce((sum, s) => (matcher(s) ? sum + s.count : sum), 0)

/**
 * So many of a thing from as many piles as it takes, the longest kept first and of those the plainest make; nothing when
 * there are not that many. → [piles taken], or null.
 */
export function takeMany(stock, matcher, count) {
  if (countOf(stock, matcher) < count) return null
  const out = []
  let left = count
  for (const pile of stock.filter(matcher).sort((a, b) => keptFor(b) - keptFor(a) || a.star - b.star)) {
    if (left <= 0) break
    const n = Math.min(left, pile.count)
    out.push({ ...pile, count: n })
    pile.count -= n
    left -= n
  }
  for (let i = stock.length - 1; i >= 0; i--) if (stock[i].count <= 0) stock.splice(i, 1)
  return out
}

// @ts-check
// 穿书 (创作角色卡 → 穿书): a card made from several novels, the player crossing between their worlds. Each book
// goes into the card at a detail the player picks (精简 / 标准 / 详细), so that several books together do not
// crowd the chat out. What each detail comes to is worked out on the server, from the book's own entries
// (server/forge/crossbook.mjs tierStats); this puts them together, for the page and for the server alike.

/** @typedef {'lean' | 'standard' | 'full'} Tier */
/**
 * What a book comes to at one detail (server/forge/tiers.mjs tierStats); `eachTokens`: one entry of the ones a turn brings in.
 * @typedef {{ digestChars: number, digestTokens: number, entries: number, entryChars: number, entryTokens: number, eachTokens: number }} TierStats
 */
/** `cut`: entries left out because the card holds no more. @typedef {{ name: string, tier: Tier, cut?: number } & Partial<TierStats>} BookTotals */

/** @type {Tier[]} */
export const TIERS = ['lean', 'standard', 'full']
/** @type {Tier} */
export const DEFAULT_TIER = 'standard'
// The most books one card is made from.
export const MAX_CROSSBOOKS = 4
// How many of a book's entries one turn of chat brings in, about: the names said in the last few messages.
export const TYPICAL_HITS = 6
export const MOST_HITS = 15

/** Where the card keeps which book the player is in (under the player's own root: 主角 / Protagonist). */
export const bookWorldPath = (/** @type {string} */ root, english = false) => `${root}.${english ? 'World' : '当前世界'}` // i18n-ignore: a variable's name in the card's language
export const bookWorldLabel = (/** @type {boolean} */ english) => (english ? 'World' : '当前世界') // i18n-ignore: as above

/** @param {unknown} value */
export const cleanTier = value => (TIERS.includes(/** @type {Tier} */ (value)) ? /** @type {Tier} */ (value) : DEFAULT_TIER)

// As many of the books' entries as a card's worldbook holds (server/worldbook.mjs), less room for the guide's own.
export const MAX_CARRIED = 1800

/**
 * How many entries each book brings when together they are more than the card holds: an even share each, what a
 * small book does not use going to the others. [counts] → [carried]
 * @param {(number | undefined)[]} counts
 */
export function carriedCounts(counts, cap = MAX_CARRIED) {
  const want = counts.map(n => Math.max(0, Math.floor(Number(n) || 0)))
  const out = want.map(() => 0)
  let left = cap
  let open = want.map((_, i) => i).filter(i => want[i] > 0)
  while (left > 0 && open.length) {
    const share = Math.max(1, Math.floor(left / open.length))
    for (const i of open) {
      const take = Math.min(share, want[i] - out[i], left)
      out[i] += take
      left -= take
    }
    open = open.filter(i => out[i] < want[i])
  }
  return out
}

/**
 * What the card comes to with these books at these details.
 * @param {{ name: string, tier?: unknown, tiers?: Partial<Record<Tier, TierStats>> }[] | null | undefined} books
 * @param {number} [listTokens] - the list of the books (sent every turn), when known
 * @returns `{ books: [{ name, tier, ...that tier's numbers }], entries, entryChars, entryTokens, cut, constantTokens, typicalTokens, mostTokens }`
 *   constant: the list and the 梗概 of the book the player is in (the longest of them, to be safe); typical and most:
 *   that, and as many entries as a turn brings in, of the book with the biggest entries.
 */
export function crossbookTotals(books, listTokens = 0) {
  const whole = (books ?? []).map(book => ({ name: book.name, tier: cleanTier(book.tier), ...(book.tiers?.[cleanTier(book.tier)] ?? {}) }))
  // Past what the card holds, each book's entries as many as it is given room for (carriedCounts), its sizes with them.
  const room = carriedCounts(whole.map(row => row.entries))
  const rows = whole.map(/** @returns {BookTotals} */ (row, i) => {
    const all = Number(row.entries) || 0
    if (!all || room[i] >= all) return row
    const part = room[i] / all
    return { ...row, entries: room[i], entryChars: Math.round((Number(row.entryChars) || 0) * part), entryTokens: Math.round((Number(row.entryTokens) || 0) * part), cut: all - room[i] }
  })
  const sum = (/** @type {Exclude<keyof BookTotals, 'name' | 'tier'>} */ key) => rows.reduce((total, row) => total + (Number(row[key]) || 0), 0)
  const most = (/** @type {keyof TierStats} */ key) => rows.reduce((top, row) => Math.max(top, Number(row[key]) || 0), 0)
  const list = listTokens || rows.length * 60
  const constantTokens = list + most('digestTokens')
  const each = most('eachTokens')
  return {
    books: rows,
    entries: sum('entries'),
    entryChars: sum('entryChars'),
    entryTokens: sum('entryTokens'),
    // Entries left out because the card holds no more (each book loses some, not the last ones all).
    cut: sum('cut'),
    constantTokens,
    typicalTokens: constantTokens + each * TYPICAL_HITS,
    mostTokens: constantTokens + each * MOST_HITS,
  }
}

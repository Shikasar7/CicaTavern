// @ts-check
/** @import { CardSummary } from '../../types/card.d.ts' */
/** What the list is put in order by. @typedef {Pick<CardSummary, 'id' | 'name' | 'archived' | 'pinned' | 'group'>} SortCard */
/**
 * How the list is shown.
 * @template {SortCard} C
 * @typedef {object} CardSort
 * @property {(card: C) => boolean} [include] - the search; absent: all of them.
 * @property {string} [mode] - 'manual' (the order given), or 'name', 'recent', 'size', each with the function it needs below.
 * @property {(a: string, b: string) => number} [compareNames]
 * @property {(id: string) => number} [timeOf]
 * @property {(id: string) => number | null | undefined} [bytesOf] - nothing: not known, last.
 */

// Display only: don't change the manual order used by drag/drop or the group editor.
/** @template {SortCard} C @param {C[]} cards @param {CardSort<C>} [sort] */
export function cardSections(cards, { include = () => true, mode = 'manual', compareNames, timeOf, bytesOf } = {}) {
  const found = cards.filter(include)
  if (mode === 'name') found.sort((a, b) => /** @type {NonNullable<typeof compareNames>} */ (compareNames)(a.name, b.name))
  else if (mode === 'recent') found.sort((a, b) => /** @type {NonNullable<typeof timeOf>} */ (timeOf)(b.id) - /** @type {NonNullable<typeof timeOf>} */ (timeOf)(a.id))
  else if (mode === 'size') found.sort((a, b) => (/** @type {NonNullable<typeof bytesOf>} */ (bytesOf)(b.id) ?? -1) - (/** @type {NonNullable<typeof bytesOf>} */ (bytesOf)(a.id) ?? -1))

  /** @type {C[]} */
  const pinned = [], /** @type {C[]} */ loose = [], /** @type {C[]} */ archived = []
  /** `cards` shown under it, `menuCards` what its menu acts on. @type {Map<string, { cards: C[], menuCards: C[] }>} */
  const groups = new Map()
  for (const card of found) {
    if (card.archived) {
      archived.push(card)
      continue
    }
    if (card.pinned) pinned.push(card)
    if (!card.group) {
      if (!card.pinned) loose.push(card)
      continue
    }
    // A group action includes its pinned cards although they appear at the top.
    if (!groups.has(card.group)) groups.set(card.group, { cards: [], menuCards: [] })
    const group = /** @type {{ cards: C[], menuCards: C[] }} */ (groups.get(card.group))
    group.menuCards.push(card)
    if (!card.pinned) group.cards.push(card)
  }
  return { count: found.length, pinned, loose, groups, archived }
}

// Group menus and the visible list must agree on the manual order even when
// filtering hides every card in one group. The caller supplies locale comparison.
/** @param {Pick<SortCard, 'group'>[]} cards @param {string[] | null | undefined} groupOrder @param {(a: string, b: string) => number} compareGroups */
export function orderedGroups(cards, groupOrder, compareGroups) {
  const at = new Map((groupOrder ?? []).map((name, i) => [name, i]))
  return [...new Set(cards.filter(card => card.group).map(card => card.group))]
    .sort((a, b) => (at.get(a) ?? Infinity) - (at.get(b) ?? Infinity) || compareGroups(a, b))
}

/**
 * A row of the list.
 * @template {SortCard} C
 * @typedef {{ kind: 'card', card: C, section: string, nested: boolean }
 *   | { kind: 'direct' }
 *   | { kind: 'group', name: string, cards: C[], menuCards: C[], folded: boolean, draggable: true, archive?: undefined }
 *   | { kind: 'group', archive: true, cards: C[], folded: boolean, name?: undefined }} CardRow
 */

// Project a snapshot to rows; the source cards, group order and folded set are read only.
/**
 * @template {SortCard} C
 * @param {C[]} cards
 * @param {CardSort<C> & { groupOrder?: string[] | null, compareGroups: (a: string, b: string) => number, foldedGroups: Set<string>,
 *   filtering?: boolean, archiveOpen?: boolean, direct?: boolean }} how - `direct`: 直连对话 has a row of its own.
 */
export function cardRows(cards, { groupOrder, compareGroups, foldedGroups, filtering, archiveOpen, direct, ...sort }) {
  const { count, pinned, loose, groups, archived } = cardSections(cards, sort)
  /** @type {CardRow<C>[]} */
  const rows = []
  const add = (/** @type {C} */ card, /** @type {string} */ section, nested = false) => rows.push({ kind: 'card', card, section, nested })
  if (direct && !filtering) rows.push({ kind: 'direct' })
  for (const card of pinned) add(card, 'pinned')
  for (const card of loose) add(card, 'loose')
  for (const name of orderedGroups(cards, groupOrder, compareGroups)) {
    const group = groups.get(name)
    if (!group?.cards.length) continue
    const folded = !filtering && foldedGroups.has(name)
    rows.push({ kind: 'group', name, ...group, folded, draggable: true })
    if (!folded) for (const card of group.cards) add(card, 'group:' + name, true)
  }
  if (archived.length) {
    const folded = !filtering && !archiveOpen
    rows.push({ kind: 'group', archive: true, cards: archived, folded })
    if (!folded) for (const card of archived) add(card, 'archived', true)
  }
  return { count, rows }
}

// 最近访问: the later of opening the card on this device and its latest chat update.
// A card with no chat (`activity` undefined) has no time and sorts last.
/** @param {number | undefined} visit @param {number | undefined} activity */
export function recentStamp(visit, activity) {
  if (activity === undefined) return 0
  return Math.max(Number.isFinite(visit) ? /** @type {number} */ (visit) : 0, activity)
}

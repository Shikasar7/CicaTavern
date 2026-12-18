// Display only: don't change the manual order used by drag/drop or the group editor.
export function cardSections(cards, { include = () => true, mode = 'manual', compareNames, timeOf, bytesOf } = {}) {
  const found = cards.filter(include)
  if (mode === 'name') found.sort((a, b) => compareNames(a.name, b.name))
  else if (mode === 'recent') found.sort((a, b) => timeOf(b.id) - timeOf(a.id))
  else if (mode === 'size') found.sort((a, b) => (bytesOf(b.id) ?? -1) - (bytesOf(a.id) ?? -1))

  const pinned = [], loose = [], archived = []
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
    const group = groups.get(card.group)
    group.menuCards.push(card)
    if (!card.pinned) group.cards.push(card)
  }
  return { count: found.length, pinned, loose, groups, archived }
}

// Group menus and the visible list must agree on the manual order even when
// filtering hides every card in one group. The caller supplies locale comparison.
export function orderedGroups(cards, groupOrder, compareGroups) {
  const at = new Map((groupOrder ?? []).map((name, i) => [name, i]))
  return [...new Set(cards.filter(card => card.group).map(card => card.group))]
    .sort((a, b) => (at.get(a) ?? Infinity) - (at.get(b) ?? Infinity) || compareGroups(a, b))
}

// Project a snapshot to rows; the source cards, group order and folded set are read only.
export function cardRows(cards, { groupOrder, compareGroups, foldedGroups, filtering, archiveOpen, direct, ...sort }) {
  const { count, pinned, loose, groups, archived } = cardSections(cards, sort)
  const rows = []
  const add = (card, section, nested = false) => rows.push({ kind: 'card', card, section, nested })
  if (direct && !filtering) rows.push({ kind: 'direct' })
  for (const card of pinned) add(card, 'pinned')
  for (const card of loose) add(card, 'loose')
  for (const name of orderedGroups(cards, groupOrder, compareGroups)) {
    const group = groups.get(name)
    if (!group?.cards.length) continue
    const folded = !filtering && foldedGroups.has(name)
    rows.push({ kind: 'group', name, ...group, folded, draggable: !filtering && sort.mode === 'manual' })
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
export function recentStamp(visit, activity) {
  if (activity === undefined) return 0
  return Math.max(Number.isFinite(visit) ? visit : 0, activity)
}

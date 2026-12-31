// @ts-check
// A transcript has a live tail and, after a distant jump, an earlier reading
// range. Keep only the IDs at their boundaries, never a previous path.
const RECENT = 40
const MORE_ROUNDS = 20
export const roundsToAdd = n => n <= MORE_ROUNDS * 1.5 ? n : MORE_ROUNDS

export function transcriptWindow() {
  let anchors = null

  function anchor(chat, starts, first, gap, tail) {
    const idAt = i => chat.path[starts[i]]?.id
    anchors = { id: chat.id, first: first ? idAt(first) : null, gap: idAt(gap), tail: idAt(tail) }
  }

  // Work in whole rounds. Only the predicate passed to the drawing code and
  // history panel deals in absolute message positions.
  function range(chat) {
    const saved = anchors?.id === chat.id ? anchors : null
    const starts = []
    let first = saved?.first === null ? 0 : -1
    let gap = -1, tail = -1
    for (let i = 0; i < chat.path.length; i++) {
      const node = chat.path[i]
      if (node.role !== 'user' || node.id === 'pending-user') continue
      if (node.id === saved?.first) first = starts.length
      if (node.id === saved?.gap) gap = starts.length
      if (node.id === saved?.tail) tail = starts.length
      starts.push(i)
    }
    // A different branch or rollback can remove an anchor or reverse its order.
    if (first < 0 || (saved?.gap && !(first < gap && gap < tail))) {
      first = starts.length > RECENT + MORE_ROUNDS / 2 ? starts.length - RECENT : 0
      gap = tail = -1
      anchor(chat, starts, first)
    }
    const from = first ? starts[first] : 0
    const split = starts[gap]
    const end = starts[tail]
    return {
      starts, first, gap, tail, split, middle: tail - gap,
      omitted: i => i < from || (gap >= 0 && i >= split && i < end),
    }
  }

  function reveal(chat, id) {
    const index = chat.path.findIndex(node => node.id === id)
    const { starts, first, tail, omitted } = range(chat)
    if (index < 0 || !omitted(index)) return false
    let at = 0
    while (at < starts.length && starts[at] <= index) at++
    const begin = Math.max(0, at - 3) // two rounds of context, or the opening
    const live = tail < 0 ? first : tail
    if (live - begin <= MORE_ROUNDS * 3) anchor(chat, starts, begin)
    else anchor(chat, starts, begin, begin + MORE_ROUNDS, live)
    return true
  }

  function expand(chat, where) {
    const { starts, first, gap, tail, middle } = range(chat)
    if (where === 'all') anchor(chat, starts, 0)
    else if (where === 'earlier') anchor(chat, starts, first - roundsToAdd(first), gap, tail)
    else if (gap >= 0) {
      if (roundsToAdd(middle) === middle) anchor(chat, starts, first)
      else if (where === 'next') anchor(chat, starts, first, gap + MORE_ROUNDS, tail)
      else if (where === 'previous') anchor(chat, starts, first, gap, tail - MORE_ROUNDS)
    }
  }

  function latest(chat) {
    const { starts, first, middle } = range(chat)
    if (!middle && starts.length - first <= RECENT + MORE_ROUNDS / 2) return false
    anchors = null
    return true
  }

  return { range, reveal, expand, latest, reset: () => { anchors = null } }
}

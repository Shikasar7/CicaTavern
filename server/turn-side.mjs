// @ts-check
// What a card's scripts changed, put over what is saved now: they worked from a copy read some time ago (a turn's start
// is kept with its reply, card-scripts.mjs waits on the model), and a page may have saved its own in between.
const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)

/** A list's items by what tells them apart (an injection's, a regex's or a book's id; a name itself), or null for another list. */
function named(list) {
  const items = new Map()
  for (const item of list) {
    const id = typeof item === 'string' ? item : isObject(item) && typeof item.id === 'string' ? item.id : null
    if (id === null || items.has(id)) return null
    items.set(id, item)
  }
  return items
}

/** Of two lists from one: what `mine` took out, changed or added, over `now`. Null when they are no lists of named items. */
function mergeLists(was, mine, now) {
  const [a, b, c] = [was, mine, now].map(list => (Array.isArray(list ?? []) ? named(list ?? []) : null))
  if (!a || !b || !c) return null
  for (const id of a.keys()) if (!b.has(id)) c.delete(id)
  for (const [id, item] of b) if (!same(item, a.get(id))) c.set(id, item)
  return [...c.values()]
}

/**
 * `now` with what was changed from `was` to `mine`: key by key in objects, as deep as all three have them. What both
 * changed is `mine`'s. Nothing changed since `was`: `mine`, as it is.
 * @param lists - lists of named items are put together item by item too (not in variables: what a list there is, is the card's).
 */
export function mergeChange(was, mine, now, { lists = false } = {}) {
  if (same(now, was)) return mine
  if (same(mine, was)) return now
  if (isObject(mine) && isObject(now)) {
    const from = isObject(was) ? was : {}
    const out = {}
    for (const key of new Set([...Object.keys(now), ...Object.keys(mine)])) {
      const value = mergeChange(own(from, key), own(mine, key), own(now, key), { lists })
      if (value !== undefined) Object.defineProperty(out, key, { value, enumerable: true, configurable: true, writable: true })
    }
    return out
  }
  return (lists && mergeLists(was, mine, now)) || mine
}
const own = (object, key) => (Object.hasOwn(object, key) ? object[key] : undefined)

// The chat's fields that hold variables: what is in them is the card's.
const VARIABLES = new Set(['frameVars', 'scriptStorage'])

/** What differs between a chat's fields before and after its scripts ran, its messages apart: { field: { was, mine } }, or null. */
export function sideChanges(before, after) {
  const changes = {}
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (key !== 'nodes' && !same(before[key], after[key])) changes[key] = { was: before[key], mine: after[key] }
  }
  return Object.keys(changes).length ? changes : null
}

/** Those changes put on `chat` as it is now. */
export function applySide(chat, changes) {
  for (const [key, { was, mine }] of Object.entries(changes ?? {})) {
    const value = mergeChange(was, mine, chat[key], { lists: !VARIABLES.has(key) })
    // A list left empty goes, as injections.mjs leaves it.
    if (value === undefined || (mine === undefined && Array.isArray(value) && !value.length)) delete chat[key]
    else chat[key] = value
  }
}

// 多端同步 (plans/36): a document as parts, and two versions of it merged part by part against the version both had
// at the last sync (the base, kept as hashes only). Pure functions; the rest of server/sync/ reads and writes files.
//
// A part is a leaf of the document: a top-level field, an element of a top-level array (by its id, or by its content
// when it has none), a member of a list of strings, and, where the kind says so, one level deeper (a chat's nodes, a
// card's own world book and its entries). Each container has a marker part saying what it is and the order of what it
// holds: markers never conflict, the order is the primary side's with what only the other side has after it.
// A file of the item (a picture, a script) is a part too: its key ['f:<rel>'], its value the file's hash.
import { createHash } from 'node:crypto'
import { cleanFileIndex } from '../../web/shared/card-files.js'
import { cleanImageIndex } from '../../web/shared/card-images.js'
import { picturesOn } from '../chat-pictures.mjs'
import { MAX_ENTRIES, memoryOf, trimLog, memoryRecord, stampMemory, supersedes, keepRestrictions } from '../memory-snapshot.mjs'

const order = (a, b) => a === b ? 0 : a > b ? 1 : -1
const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value)

/** JSON with every object's keys sorted: the same value gives the same text on every device. */
export function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(item => canonical(item === undefined ? null : item)).join(',')}]`
  if (isRecord(value)) return `{${Object.keys(value).sort().filter(key => value[key] !== undefined).map(key => `${JSON.stringify(key)}:${canonical(value[key])}`).join(',')}}`
  return JSON.stringify(value ?? null)
}

export const sha = text => createHash('sha256').update(text).digest('hex')
/** A part's hash: 64 bits are plenty to tell versions of one part apart. */
export const partHash = value => sha(canonical(value)).slice(0, 16)

// An older initiator asks for the same item whether it is pulling or about
// to merge it. It would replace an entire book during a merge. Remember one
// digest per chat, not a list of every entry at every turn. Legacy books
// with no new edits or annotations still travel exactly as before.
export const MEMORY_PART = JSON.stringify(['v:memory'])
export function memoryStamp(chat) {
  const books = []
  for (const node of Object.values(chat?.nodes ?? {})) {
    for (const [where, book] of [['note', node?.memory], ['archive', node?.compaction?.memory]]) {
      if (!book) continue
      const entries = Array.isArray(book.entries) ? book.entries : []
      const versioned = (book.ver && entries.length) || book.blocked?.length || book.removed?.length ||
        entries.some(entry => entry?.lastOp || entry?.story)
      if (versioned) books.push([node.id, where, partHash(book)])
    }
  }
  return books.length ? partHash(books.sort(([a, key], [b, key2]) => order(a, b) || order(key, key2))) : null
}

export function needsMemoryUpgrade(doc, fp, shared, memoryMerge) {
  if (memoryMerge === 1 || shared?.fp === fp) return false
  const current = memoryStamp(doc)
  return !!current && current !== shared?.parts?.[MEMORY_PART]
}

// What each kind expands below the top level, and what its parts leave out of their hashes.
//   deep: paths (dot-joined field names) expanded like the top level.
//   skip: top-level fields that are not parts (they follow the primary side).
//   strip(path, value): the value a part is compared by.
//   settle: { field: (mine, theirs) → value }: a top-level field both changed that nobody is asked about.
const both = (a, b) => [a, b].filter(value => value !== undefined && value !== null)
// What the workshop holds a card to (workshop/local.mjs cardScripts): where the two differ, the tighter. Asked about, or
// taken from the newer side, a card marked malicious on one device could come out of a merge with its scripts on.
const CARD_LIMITS = {
  scriptsOff: (a, b) => a === true || b === true,
  scriptsLock: (a, b) => both(a, b)[0] ?? null,
  grantsEpoch: (a, b) => Math.max(Number(a) || 0, Number(b) || 0),
  workshopScripts(a, b) {
    const [one, two] = both(a, b)
    if (!two) return one ?? null
    return { ...one, uses: [...new Set([...(one.uses ?? []), ...(two.uses ?? [])])], hosts: (one.hosts ?? []).filter(host => (two.hosts ?? []).includes(host)) }
  },
}
/** Who of the workshop's plugins wrote into chats, known on either side: one forgotten would no longer be held. */
export function joinWriters(a, b) {
  const out = { ...(isRecord(a) ? a : {}) }
  for (const [key, one] of Object.entries(isRecord(b) ? b : {})) out[key] = out[key] ? { ...out[key], globals: out[key].globals === true || one?.globals === true } : one
  return out
}
const KINDS = {
  chat: {
    deep: ['nodes'],
    skip: ['updatedAt'],
    // Which child a node shows is the reader's place, not the story: it follows the primary side (rebuild below).
    strip: (path, value) => (path.length === 2 && path[0] === 'k:nodes' && isRecord(value) ? { ...value, sel: undefined } : value),
  },
  card: { deep: ['book', 'book.entries'], skip: [], settle: CARD_LIMITS },
  settings: { deep: [], skip: [], settle: { pluginWriters: joinWriters } },
  // What a card's or a plugin's frames keep (frame-storage.mjs), by the keys they gave it.
  frame: { deep: ['data'], skip: [] },
  // What a plugin stores in batches (plugin-data.mjs), a row a key.
  rows: { deep: ['rows'], skip: [] },
  // What changes.mjs records and takes back. byId: only a list whose elements name themselves goes by element; any other
  // (openings, a list of plain values) is one part, for an element changed twice could not be told from two.
  // sets: the lists of strings whose members come and go on their own.
  'preset-change': { deep: ['preset', 'preset.prompts', 'preset.params', 'preset.regexScripts', 'preset.edits', 'scripts'], skip: [], byId: true, sets: ['preset.quick'] },
  'card-change': {
    deep: ['card', 'card.book', 'card.book.entries', 'card.regexScripts', 'card.worldbookIds', 'card.tags', 'card.plots', 'raw', 'raw.data', 'raw.data.extensions'],
    skip: [], byId: true, sets: ['card.worldbookIds', 'card.tags'],
  },
  'item-change': { deep: ['entries'], skip: [], byId: true, sets: [] },
  picks: { deep: ['cardPresets', 'personaCards', 'styleCards'], skip: [], byId: true, sets: ['globalBookIds', 'regexCards'] },
}
const kindOf = kind => KINDS[kind] ?? { deep: [], skip: [] }

const ID_KEYS = ['id', 'uid', 'identifier']
/** The field that names an array's elements, when every element is an object with a distinct one. */
function idKeyOf(array) {
  if (!array.every(isRecord)) return null
  for (const key of ID_KEYS) {
    const ids = array.map(item => item[key])
    if (ids.every(id => typeof id === 'string' || typeof id === 'number') && new Set(ids.map(String)).size === ids.length) return key
  }
  // Elements without ids go by their content, when no two are the same.
  return new Set(array.map(item => partHash(item))).size === array.length ? '' : null
}
const elementId = (item, key) => (key ? String(item[key]) : `@${partHash(item)}`)

/**
 * The parts of `doc`: Map(partKey → value). partKey is the JSON of the path's segments: 'k:<field>', 'e:<id>' (an array
 * element), 's:<text>' (a member of a list of strings), '#' (the marker of the container the path names), 'f:<rel>'.
 * `whole`: a Set of paths (as partKeys) kept as one part, not opened.
 */
export function partsOf(doc, kind, files = {}, whole = null) {
  const spec = kindOf(kind)
  const out = new Map()
  const deep = new Set(spec.deep)
  const walk = (value, path, names, top) => {
    if (whole?.has(JSON.stringify(path))) return out.set(JSON.stringify(path), value)
    if (Array.isArray(value) && spec.byId) {
      const isSet = spec.sets.includes(names.join('.'))
      const key = isSet ? null : idKeyOf(value)
      if (isSet ? !value.every(item => typeof item === 'string') || new Set(value).size !== value.length : !key && value.length) return out.set(JSON.stringify(path), value)
      const ids = isSet ? value : value.map(item => elementId(item, key))
      out.set(JSON.stringify([...path, '#']), { t: isSet ? 's' : 'a', order: [...ids] })
      value.forEach((item, i) => out.set(JSON.stringify([...path, `${isSet ? 's' : 'e'}:${ids[i]}`]), item))
      return
    }
    if (Array.isArray(value)) {
      // A list of strings is a set only when no string repeats (the greetings of a card may, and keep their order).
      if (value.every(item => typeof item === 'string') && new Set(value).size === value.length) {
        out.set(JSON.stringify([...path, '#']), { t: 's', order: [...value] })
        for (const item of value) out.set(JSON.stringify([...path, `s:${item}`]), item)
        return
      }
      const key = idKeyOf(value)
      if (key === null) return out.set(JSON.stringify(path), value)
      const ids = value.map(item => elementId(item, key))
      out.set(JSON.stringify([...path, '#']), { t: 'a', order: ids })
      value.forEach((item, i) => out.set(JSON.stringify([...path, `e:${ids[i]}`]), item))
      return
    }
    if (isRecord(value)) {
      out.set(JSON.stringify([...path, '#']), { t: 'o', order: Object.keys(value) })
      for (const [name, item] of Object.entries(value)) {
        if (top && spec.skip.includes(name)) continue
        const at = [...names, name].join('.')
        const segment = [...path, `k:${name}`]
        if (top && (Array.isArray(item) || deep.has(at))) walk(item, segment, [...names, name], false)
        else if (deep.has(at)) walk(item, segment, [...names, name], false)
        else out.set(JSON.stringify(segment), item)
      }
      return
    }
    out.set(JSON.stringify(path), value)
  }
  if (doc !== null && doc !== undefined) walk(doc, [], [], true)
  for (const [rel, info] of Object.entries(files)) out.set(JSON.stringify([`f:${rel}`]), typeof info === 'string' ? info : info.hash)
  return out
}

const isMarker = key => key.endsWith('"#"]')
const isFileKey = key => key.startsWith('["f:')

/** The hashes of a document's parts (what the base keeps): { partKey: hash }. */
export function partHashes(parts, kind) {
  const spec = kindOf(kind)
  const out = {}
  for (const [key, value] of parts) {
    if (isMarker(key)) continue
    out[key] = isFileKey(key) ? String(value) : partHash(spec.strip ? spec.strip(JSON.parse(key), value) : value)
  }
  return out
}

/**
 * Three-way merge of parts. `base` is { partKey: hash } (or null: the two never synced this item). A part one side
 * changed and the other did not takes the change; a part both changed alike is that; both changed differently is a
 * conflict, decided by `picks[partKey]` ('mine' | 'theirs') or, when not picked, by `primary`. Two new elements that
 * only share a number (both devices gave their new world book entry the next one) are both kept, the second renumbered.
 * → { parts: Map, conflicts: [partKey], changed: { mine: n, theirs: n } }
 */
export function mergeParts({ base, mine, theirs, kind, primary = 'mine', picks = {} }) {
  const spec = kindOf(kind)
  const hashOf = (key, value) => (value === undefined ? undefined : isFileKey(key) ? String(value) : partHash(spec.strip ? spec.strip(JSON.parse(key), value) : value))
  const keys = []
  const seen = new Set()
  for (const key of [...(primary === 'mine' ? mine : theirs).keys(), ...(primary === 'mine' ? theirs : mine).keys()]) {
    if (!seen.has(key)) {
      seen.add(key)
      keys.push(key)
    }
  }
  if (base) for (const key of Object.keys(base)) if (!seen.has(key)) keys.push(key)
  const parts = new Map()
  const conflicts = []
  const renumber = []
  const changed = { mine: 0, theirs: 0 }
  for (const key of keys) {
    if (isMarker(key)) continue
    const m = hashOf(key, mine.get(key))
    const t = hashOf(key, theirs.get(key))
    const b = base ? base[key] : undefined
    let take
    if (m === t) take = 'mine'
    else if (!base) take = m === undefined ? 'theirs' : t === undefined ? 'mine' : null
    else if (m === b) take = 'theirs'
    else if (t === b) take = 'mine'
    else take = null
    const settle = take === null && spec.settle?.[topField(key)]
    if (settle) {
      parts.set(key, settle(mine.get(key), theirs.get(key)))
      continue
    }
    if (take === null && base && b === undefined && m !== undefined && t !== undefined && numberedElement(key, mine.get(key))) {
      parts.set(key, (primary === 'mine' ? mine : theirs).get(key))
      renumber.push([key, (primary === 'mine' ? theirs : mine).get(key)])
      continue
    }
    if (take === null) {
      conflicts.push(key)
      take = picks[key] === 'mine' || picks[key] === 'theirs' ? picks[key] : primary
    } else if (m !== t) changed[take]++
    const value = (take === 'mine' ? mine : theirs).get(key)
    if (value !== undefined) parts.set(key, value)
  }
  // The markers: the type from whichever side has the container, the order the primary side's then the other's.
  const first = primary === 'mine' ? mine : theirs
  const second = primary === 'mine' ? theirs : mine
  const gone = []
  for (const key of new Set([...first.keys(), ...second.keys()])) {
    if (!isMarker(key) || gone.some(inside => key.startsWith(inside))) continue
    const a = first.get(key)
    const b = second.get(key)
    // One side no longer has the container (a card's book taken out), and nothing in it was changed on the other.
    if (!a !== !b && base) {
      const inside = key.slice(0, -4)
      const under = one => !isMarker(one) && one.startsWith(inside)
      if (inside !== '[' && ![...parts.keys()].some(under) && Object.keys(base).some(under)) {
        gone.push(inside)
        continue
      }
    }
    const order = [...(a?.order ?? [])]
    const listed = new Set(order)
    for (const id of b?.order ?? []) if (!listed.has(id)) order.push(id)
    // An empty list does not say what it holds: the type is the other side's then.
    const typed = [a, b].find(one => one?.order.length) ?? a ?? b
    parts.set(key, { t: typed.t, order })
  }
  for (const [key, value] of renumber) {
    const path = JSON.parse(key)
    const inside = path.slice(0, -1)
    const siblings = [...parts].filter(([one]) => {
      const at = JSON.parse(one)
      return at.length === path.length && at.at(-1).startsWith('e:') && inside.every((segment, i) => at[i] === segment)
    })
    const field = ID_KEYS.find(name => String(value[name]) === path.at(-1).slice(2))
    const content = one => partHash({ ...one, [field]: undefined })
    // There already: this merge was written here before and did not reach the other device.
    if (siblings.some(([, one]) => content(one) === content(value))) continue
    const next = Math.max(...siblings.map(([, one]) => Number(one?.[field]) || 0)) + 1
    parts.set(JSON.stringify([...inside, `e:${next}`]), { ...value, [field]: typeof value[field] === 'number' ? next : String(next) })
    parts.get(JSON.stringify([...inside, '#']))?.order.push(String(next))
  }
  return { parts, conflicts, changed }
}

/** The top-level field a part is the whole of, or ''. */
const topField = key => {
  const path = JSON.parse(key)
  return path.length === 1 && path[0].startsWith('k:') ? path[0].slice(2) : ''
}
/** An element known by a number, which another device gives to its own new one just as well. */
const numberedElement = (key, value) => {
  const last = JSON.parse(key).at(-1)
  return /^e:\d+$/.test(last) && isRecord(value) && ID_KEYS.some(name => String(value[name]) === last.slice(2))
}

/** The document the parts make (files apart: { doc, files: { rel: hash } }). */
export function rebuild(parts) {
  const files = {}
  // A tree of containers: { t, order, items: Map(segment → node | value) }.
  const root = { t: 'o', order: [], items: new Map(), leaf: undefined }
  const containerAt = segments => {
    let node = root
    for (const segment of segments) {
      if (!node.items.has(segment) || !node.items.get(segment)?.container) node.items.set(segment, { container: true, t: 'o', order: [], items: new Map() })
      node = node.items.get(segment)
    }
    return node
  }
  const entries = [...parts.entries()].sort((a, b) => JSON.parse(a[0]).length - JSON.parse(b[0]).length)
  for (const [key, value] of entries) {
    const path = JSON.parse(key)
    if (path.length === 1 && path[0].startsWith('f:')) {
      files[path[0].slice(2)] = value
      continue
    }
    if (path.at(-1) === '#') {
      const node = path.length === 1 ? root : containerAt(path.slice(0, -1))
      node.t = value.t
      node.order = value.order
      continue
    }
    if (path.length === 0) return { doc: value, files }
    const parent = path.length === 1 ? root : containerAt(path.slice(0, -1))
    if (!parent.items.get(path.at(-1))?.container) parent.items.set(path.at(-1), { value })
  }
  const build = node => {
    const valueOf = item => (item.container ? build(item) : item.value)
    if (node.t === 's' || node.t === 'a') {
      // By the segment each is kept under: a merged list may hold elements of either type.
      const segments = new Set()
      for (const id of node.order) for (const segment of [`e:${id}`, `s:${id}`]) if (node.items.has(segment)) segments.add(segment)
      for (const segment of node.items.keys()) segments.add(segment)
      return [...segments].map(segment => valueOf(node.items.get(segment)))
    }
    const out = {}
    const names = [...node.order.filter(name => node.items.has(`k:${name}`))]
    for (const segment of node.items.keys()) if (!names.includes(segment.slice(2))) names.push(segment.slice(2))
    for (const name of names) {
      // A key named __proto__ (a frame may keep one): assigned, it would be no key of its own.
      Object.defineProperty(out, name, { value: valueOf(node.items.get(`k:${name}`)), enumerable: true, configurable: true, writable: true })
    }
    return out
  }
  return { doc: root.items.size || root.order.length || parts.has('["#"]') ? build(root) : null, files }
}

// ─── One change, and taking it back (server/changes.mjs) ────────────────

/** The container a part is in, as its marker's key. */
const markerOf = key => JSON.stringify([...JSON.parse(key).slice(0, -1), '#'])
const sameOrder = (a, b) => a.length === b.length && a.every((id, i) => id === b[i])
const only = (order, has) => order.filter(id => has.has(id))

/**
 * What `after` changed of `before` (documents of `kind`): `{ parts: { key: [hash before, hash after] }, before: { key:
 * value }, orders: { key: { t, before, after } }, whole: [key] }`, a missing part's hash null and its value left out.
 * `orders` has each container a changed part is in, and each whose order changed. A list that came, went or changed its
 * way of naming elements is one part (`whole`). null when nothing changed.
 */
export function changeOf(before, after, kind) {
  const whole = new Set()
  let a
  let b
  for (;;) {
    a = partsOf(before, kind, {}, whole)
    b = partsOf(after, kind, {}, whole)
    const odd = [...new Set([...a.keys(), ...b.keys()])].filter(key => key !== '["#"]' && isMarker(key) && a.get(key)?.t !== b.get(key)?.t)
    if (!odd.length) break
    // The outermost first: what is inside it goes with it.
    whole.add(JSON.stringify(JSON.parse(odd.sort((x, y) => x.length - y.length)[0]).slice(0, -1)))
  }
  const change = { parts: {}, before: {}, orders: {}, whole: [...whole] }
  const orderOf = key => (change.orders[key] ??= { t: (a.get(key) ?? b.get(key)).t, before: [...(a.get(key)?.order ?? [])], after: [...(b.get(key)?.order ?? [])] })
  for (const key of new Set([...a.keys(), ...b.keys()])) {
    if (isMarker(key)) {
      if (!sameOrder(a.get(key)?.order ?? [], b.get(key)?.order ?? [])) orderOf(key)
      continue
    }
    const [was, is] = [a.get(key), b.get(key)].map(value => (value === undefined ? null : partHash(value)))
    if (was === is) continue
    change.parts[key] = [was, is]
    if (was !== null) change.before[key] = a.get(key)
    if (JSON.parse(key).length) orderOf(markerOf(key))
  }
  return Object.keys(change.parts).length || Object.keys(change.orders).length ? change : null
}

/**
 * `now` with a change (changeOf) taken back, whatever else was changed since staying: a three-way merge with what the
 * change left as the base. `pick`: what a part changed again since takes: 'mine' as it is now, 'before' as it was.
 * → { doc, conflicts: [{ key, now, before }] (parts changed again since, both values; a changed order's are its lists),
 *   lost: [key] (what it was in is gone, so there is nowhere to put it back) }
 */
export function takeBack(now, change, kind, { pick = 'mine' } = {}) {
  const parts = partsOf(now, kind, {}, new Set(change.whole))
  const start = new Map([...parts].filter(([key]) => isMarker(key)))
  const conflicts = []
  const lost = []
  for (const [key, [was, left]] of Object.entries(change.parts)) {
    const value = parts.get(key)
    const is = value === undefined ? null : partHash(value)
    if (is === was) continue
    // Its list or record is not there any more, or cannot be told apart now.
    if (JSON.parse(key).length && !start.has(markerOf(key))) {
      lost.push(key)
      continue
    }
    if (is !== left) {
      conflicts.push({ key, now: value, before: change.before[key] })
      if (pick !== 'before') continue
    }
    if (was === null) parts.delete(key)
    else parts.set(key, change.before[key])
  }
  for (const [key, order] of Object.entries(change.orders)) {
    const marker = start.get(key)
    if (!marker) continue
    // As keys: the element itself, or, opened, its own marker.
    const inside = id => `${key.slice(0, -4)}${JSON.stringify(`${{ a: 'e', s: 's', o: 'k' }[marker.t]}:${id}`)}`
    const has = new Set([...order.before, ...marker.order].filter(id => parts.has(`${inside(id)}]`) || parts.has(`${inside(id)},"#"]`)))
    const settled = settleOrder({ ...order, now: marker.order }, has)
    if (settled.conflict && marker.t !== 'o') {
      conflicts.push({ key, now: marker.order, before: order.before })
      parts.set(key, { t: marker.t, order: pick === 'before' ? settled.back : settled.kept })
    } else parts.set(key, { t: marker.t, order: settled.conflict ? settled.kept : settled.order })
  }
  return { doc: rebuild(parts).doc, conflicts, lost }
}

/** `order` with each of `more` not in it put after what comes before it in `from`. */
function putIn(order, more, from) {
  const out = [...order]
  const placed = new Set(out)
  for (const id of only(from, new Set(more))) {
    if (placed.has(id)) continue
    const at = from.indexOf(id)
    const before = from.slice(0, at).reverse().find(one => placed.has(one))
    const after = before === undefined ? from.slice(at + 1).find(one => placed.has(one)) : undefined
    out.splice(before !== undefined ? out.indexOf(before) + 1 : after !== undefined ? out.indexOf(after) : out.length, 0, id)
    placed.add(id)
  }
  return out
}

/** The order of a container once a change to it is taken back; `has`, the ids in it then. */
function settleOrder({ before, after, now }, has) {
  // The order of those the change left alone, as it was and as it made it; and the player's own moves since.
  const both = new Set(before.filter(id => after.includes(id)))
  const moved = !sameOrder(only(before, both), only(after, both))
  const still = new Set(after.filter(id => now.includes(id)))
  const movedSince = !sameOrder(only(after, still), only(now, still))
  const kept = putIn(only(now, has), before.filter(id => has.has(id)), before)
  const back = putIn(only(before, has), now.filter(id => has.has(id)), now)
  return { order: moved ? back : kept, kept, back, conflict: moved && movedSince }
}

/** The names on disk that a card's merged list still needs after a rename on one side and a deletion on the other. */
export function cardFilesIn(kind, list) {
  return kind === 'files' ? Object.values(cleanFileIndex(list.files)).map(one => one.file) : Object.values(cleanImageIndex(list.images))
}

/**
 * A card's 存档 (saves.mjs) from both sides as one: every save either side made; one deleted or replaced on one side
 * (`base`: { id: hash } at the last sync) goes unless the other changed it; a slot both saved into keeps the newer, and
 * of the automatic ones the newest `autos` stay. `offset`: the other device's clock minus this one's.
 */
export function mergeSaves({ base = {}, mine, theirs, offset = 0, autos = 10 }) {
  const time = save => (Date.parse(save.savedAt) || 0) - (theirs.includes(save) ? offset : 0)
  const other = list => new Map(list.map(save => [save.id, save]))
  const [m, t] = [other(mine), other(theirs)]
  const all = []
  for (const save of mine) {
    const there = t.get(save.id)
    if (there) all.push(partHash(save) === base[save.id] ? there : save)
    else if (base[save.id] !== partHash(save)) all.push(save)
  }
  for (const save of theirs) if (!m.has(save.id) && base[save.id] !== partHash(save)) all.push(save)
  const newest = [...all].sort((a, b) => time(b) - time(a))
  const taken = new Map()
  const kept = new Set(newest.filter(save => {
    const n = (taken.get(save.slot) ?? 0) + 1
    taken.set(save.slot, n)
    return n <= (save.slot === 'auto' ? autos : 1)
  }))
  return all.filter(save => kept.has(save))
}

/**
 * The parts both sides changed differently, for the page to show side by side: [{ key, label, mine, theirs }] (the
 * values as text, a missing one as null). `labelOf(path)` names a path.
 */
export function conflictDetail({ base, mine, theirs, kind }) {
  const { conflicts } = mergeParts({ base, mine, theirs, kind })
  const text = value => (value === undefined ? null : typeof value === 'string' ? value : JSON.stringify(value, null, 1))
  return conflicts.map(key => ({ key, path: JSON.parse(key), mine: text(mine.get(key)), theirs: text(theirs.get(key)) }))
}

// What the player puts on a message beside its text: one side's pictures and the other's 画风 are both wanted.
const BESIDE = new Set(['media', 'artStyle', 'wear'])
/** Two values of a field beside the text: records by key, lists of pictures by file; `a`'s where nothing can be joined. */
function join(a, b) {
  if (isRecord(a) && isRecord(b)) return Object.fromEntries([...new Set([...Object.keys(a), ...Object.keys(b)])].map(key => [key, a[key] === undefined ? b[key] : b[key] === undefined ? a[key] : join(a[key], b[key])]))
  if (Array.isArray(a) && Array.isArray(b) && [...a, ...b].every(one => isRecord(one) && typeof one.file === 'string')) {
    const out = a.map(one => {
      const same = b.find(other => other.file === one.file)
      return same?.history || one.history ? { ...one, history: joinOld(one.history, same?.history) } : one
    })
    out.push(...b.filter(one => !a.some(other => other.file === one.file)))
    // Drawn again on one side: the old picture is among the new one's old ones, not beside it.
    return out.filter(one => !out.some(other => other !== one && other.history?.some(old => old.file === one.file)))
  }
  return a
}
const joinOld = (a = [], b = []) => [...a, ...b.filter(one => !a.some(other => other.file === one.file))]
/** One message changed on both sides, its text the same: `kept` with what only `other` has. Deleted only when both say so. */
function joinNode(kept, other) {
  const out = { ...kept }
  for (const [key, value] of Object.entries(other)) {
    if (key === 'deleted' || key === 'sel') continue
    // Which of the workshop's plugins wrote here: either side's (the page holds what they wrote until it is trusted).
    if (key === 'pluginEdits' && Array.isArray(value) && Array.isArray(out[key])) {
      out[key] = [...new Set([...out[key], ...value])]
      continue
    }
    if (out[key] === undefined || out[key] === null) out[key] = value
    else if (BESIDE.has(key)) out[key] = join(out[key], value)
  }
  joinMemory(out, kept, other)
  if (out.deleted && !other.deleted) delete out.deleted
  return out
}

/**
 * Two versions of a chat as one (合并): every node either side has, the primary side's reading place. A node whose text
 * both changed stays as the primary side has it and the other side's version becomes its sibling (another version of
 * that reply); one both changed beside its text (a picture here, the 画风 there) is joined; a node one side deleted and
 * the other changed is kept. The sibling's id is made from what it is, so a merge done again (the other device was
 * busy, the connection dropped) adds nothing.
 * → { doc, files, forked: n (siblings made), branches: bool (both sides went on) } or { memoryOverflow: n }.
 */
export function mergeChat({ base, mine, theirs, primary }) {
  const m = partsOf(mine.doc, 'chat', mine.files)
  const t = partsOf(theirs.doc, 'chat', theirs.files)
  const { parts, conflicts } = mergeParts({ base, mine: m, theirs: t, kind: 'chat', primary })
  const [first, second] = primary === 'mine' ? [m, t] : [t, m]
  const joined = []
  const beside = {}
  const besideId = (segment, version) => sha(`${segment}|${partHash({ ...version, sel: undefined })}`).slice(0, 16)
  let forked = 0
  for (const key of conflicts) {
    const path = JSON.parse(key)
    if (path.length !== 2 || path[0] !== 'k:nodes') continue
    const kept = first.get(key)
    const other = second.get(key)
    // Deleted on one side, changed on the other: the changed one stays.
    if (kept === undefined && other !== undefined) {
      parts.set(key, other)
      continue
    }
    if (kept === undefined || other === undefined) continue
    if (kept.role === other.role && kept.parent === other.parent && (kept.text ?? '') === (other.text ?? '')) {
      const joinedNode = joinNode(kept, other)
      // Two legal full books can have different additions. Do not make
      // a chat which cannot be exported and brought back in. Neither side
      // may be written until the player trims the book or saves both copies.
      const count = memoryOf([joinedNode])?.entries?.length ?? 0
      if (count > MAX_ENTRIES) return { memoryOverflow: count - MAX_ENTRIES }
      parts.set(key, joinedNode)
      joined.push(path[1].slice(2))
      continue
    }
    if (path[1] === 'k:root' || !['user', 'assistant'].includes(other.role)) continue
    const id = besideId(path[1], other)
    if (first.has(JSON.stringify(['k:nodes', `k:${id}`])) || second.has(JSON.stringify(['k:nodes', `k:${id}`]))) continue
    beside[id] = { ...other, id, sel: null }
    parts.set(JSON.stringify(['k:nodes', `k:${id}`]), beside[id])
    const marker = parts.get('["k:nodes","#"]')
    if (marker) marker.order.push(id)
    forked++
  }
  const { doc, files } = rebuild(parts)
  if (!doc) return { doc, files, forked, branches: false }
  // A node whose parent one side deleted: the parent comes back from whichever side has it.
  const nodes = doc.nodes ?? {}
  // A picture one side deleted does not come back on a joined message without its file.
  for (const id of joined) {
    const images = nodes[id]?.media?.images
    if (!Array.isArray(images)) continue
    const lost = image => {
      const rel = `media/${doc.id}/${image?.file}`
      return files[rel] === undefined && (mine.files?.[rel] !== undefined || theirs.files?.[rel] !== undefined)
    }
    if (images.some(lost)) nodes[id] = { ...nodes[id], media: { ...nodes[id].media, images: images.filter(image => !lost(image)) } }
  }
  const from = id => first.get(JSON.stringify(['k:nodes', `k:${id}`])) ?? second.get(JSON.stringify(['k:nodes', `k:${id}`]))
  for (let again = true; again;) {
    again = false
    for (const node of Object.values(nodes)) {
      if (node.parent && !nodes[node.parent] && from(node.parent)) {
        nodes[node.parent] = structuredClone(from(node.parent))
        again = true
      }
    }
  }
  // A version one merge put beside a message and another, on a third device, put in its place: there twice. The one
  // beside goes, unless it was played on.
  const doubled = new Map()
  const parents = new Set(Object.values(nodes).map(node => node.parent))
  for (const [id, node] of Object.entries(nodes)) {
    if (!['user', 'assistant'].includes(node.role)) continue
    const twin = besideId(`k:${id}`, node)
    if (!nodes[twin] || parents.has(twin)) continue
    delete nodes[twin]
    doubled.set(twin, id)
  }
  const [mineNodes, theirNodes] = [mine, theirs].map(version => version.doc?.nodes ?? {})
  const over = carryBooks(nodes, base, primary === 'mine' ? mineNodes : { ...mineNodes, ...beside }, primary === 'mine' ? { ...theirNodes, ...beside } : theirNodes)
  if (over) return { memoryOverflow: over }
  // Every picture the messages show (and keep as old ones) has its file, from whichever side has it: drawn again on one
  // side while the other changed the text, the old picture is an old one there and in use here.
  for (const node of Object.values(nodes)) {
    for (const image of [...(node?.media?.images ?? []).flatMap(one => [one, ...(one?.history ?? [])]), ...picturesOn(node)]) {
      const rel = `media/${doc.id}/${image?.file}`
      const hash = (primary === 'mine' ? mine : theirs).files?.[rel] ?? mine.files?.[rel] ?? theirs.files?.[rel]
      if (files[rel] === undefined && hash !== undefined) files[rel] = hash
    }
  }
  // Where each node stands: the primary side's choice when that child is here, else the other side's, else none.
  const selOf = (version, id) => version.doc?.nodes?.[id]?.sel
  const [p, s] = primary === 'mine' ? [mine, theirs] : [theirs, mine]
  for (const [id, node] of Object.entries(nodes)) {
    const pick = [selOf(p, id), selOf(s, id)].map(child => doubled.get(child) ?? child).find(child => child && nodes[child])
    node.sel = pick ?? null
  }
  for (const key of ['updatedAt']) {
    const a = p.doc?.[key]
    const b = s.doc?.[key]
    if (a || b) doc[key] = String(a ?? '') > String(b ?? '') ? a : b
  }
  // Both went on: a node with children from both sides that neither had at the base.
  const baseNodes = new Set(Object.keys(base ?? {}).filter(key => key.startsWith('["k:nodes","k:')).map(key => JSON.parse(key)[1].slice(2)))
  const newOn = version => new Set(Object.keys(version.doc?.nodes ?? {}).filter(id => !baseNodes.has(id)))
  const a = newOn(mine)
  const b = newOn(theirs)
  const branches = [...a].some(id => !b.has(id)) && [...b].some(id => !a.has(id))
  return { doc, files, forked, branches }
}

// The peer baseline is still the whole node. Only an explicit predecessor id
// proves that a delete, undo or release superseded the other side's version.
const newer = (a, b) => (a.ver ?? a.rev ?? 0) - (b.ver ?? b.rev ?? 0) ||
  order(a.at ?? '', b.at ?? '') || order(a.lastOp ?? '', b.lastOp ?? '') || order(canonical(a), canonical(b))
const manual = entry => Number(entry.edited === true || entry.source === 'edit' || entry.source === 'player')
const memoryFields = ['entries', 'blocked', 'removed']
function memoryItems(book) {
  const items = new Map()
  for (const field of memoryFields) {
    for (const item of book[field] ?? []) if (!items.has(item.id)) items.set(item.id, { field, item })
  }
  return items
}

function joinMemoryItem(left, right, conflicts) {
  const a = left.item
  const b = right.item
  if (left.field === right.field && canonical(a) === canonical(b)) return left
  if (supersedes(a, b)) return left
  if (supersedes(b, a)) return right

  // Concurrent edit vs deletion: retain the edit. Concurrent bans take precedence
  // over an unrelated receipt; an explicit allow is handled by supersedes above.
  if (left.field !== right.field) return memoryFields.indexOf(left.field) < memoryFields.indexOf(right.field) ? left : right
  if (left.field !== 'entries') return newer(a, b) >= 0 ? left : right

  const [winner, before] = (manual(a) - manual(b) || newer(a, b)) >= 0 ? [a, b] : [b, a]
  const opId = 'sync-' + sha(canonical([winner, before])).slice(0, 24)
  const at = [winner.at ?? '', before.at ?? ''].sort()[1]
  const item = stampMemory(keepRestrictions(winner, before), [winner, before], opId, at)
  // Different operation ids for identical content do not need a visible undo.
  const content = e => canonical([e.kind, e.title, e.text, e.keys, !!e.pinned, e.story])
  if (content(item) !== content(before)) conflicts.push({ id: item.id, before, expected: opId })
  return { field: 'entries', item }
}

function joinMemory(out, left, right) {
  const a = memoryOf([left])
  const b = memoryOf([right])
  if (!a && !b) return
  const log = new Map()
  for (const record of [...(left.memoryLog ?? []), ...(right.memoryLog ?? [])]) {
    const old = log.get(record.opId)
    if (!old || (!old.changes && record.changes)) log.set(record.opId, record)
  }
  if (a && b && canonical(a) !== canonical(b)) {
    const [first, second] = newer(a, b) >= 0 ? [a, b] : [b, a]
    const conflicts = []
    const items = memoryItems(first)
    for (const [id, other] of memoryItems(second)) {
      items.set(id, items.has(id) ? joinMemoryItem(items.get(id), other, conflicts) : other)
    }
    // Keep individual recoveries for small merges. One large merge must not
    // evict its own first conflicts from the 50-operation undo window.
    const width = Math.max(1, Math.ceil(conflicts.length / 50))
    for (let i = 0; i < conflicts.length; i += width) {
      const group = conflicts.slice(i, i + width)
      const opId = group.length === 1 ? group[0].expected : 'sync-' + sha(canonical(group.map(c => c.expected))).slice(0, 24)
      const at = group.map(change => items.get(change.id).item.at).sort().at(-1)
      log.set(opId, memoryRecord(opId, at, 'sync', group, (first.ver ?? 0) + 1))
    }
    const { nodeId, onCompaction, ...snapshot } = first
    const merged = { ...snapshot, turns: Math.max(a.turns ?? 0, b.turns ?? 0), entries: [], blocked: [], removed: [] }
    for (const { field, item } of items.values()) merged[field].push(item)
    if (!merged.removed.length) delete merged.removed
    // A retried merge already contains the result. Never tick the version merely
    // because another device sent the same older snapshot again.
    if (canonical(merged) !== canonical(snapshot)) merged.ver = (snapshot.ver ?? 0) + 1
    if (a.onCompaction && b.onCompaction && out.compaction) out.compaction = { ...out.compaction, memory: merged }
    else {
      const compactionVer = Math.max(left.compaction?.memory?.ver ?? -1, right.compaction?.memory?.ver ?? -1)
      out.memory = { ...merged, ver: Math.max(merged.ver ?? 0, compactionVer + 1) }
    }
  } else if ((a ?? b).onCompaction && !out.compaction?.memory && out.compaction) {
    // A newer archive on the primary side may lack a memory field entirely.
    out.compaction = { ...out.compaction, memory: (a ? left : right).compaction.memory }
  }
  if (log.size) out.memoryLog = trimLog([...log.values()].sort((x, y) =>
    (x.ver ?? 0) - (y.ver ?? 0) || order(x.at ?? '', y.at ?? '') || Number(x.actor === 'sync') - Number(y.actor === 'sync') || order(x.opId, y.opId)))
}

/**
 * One side changed the book on an earlier message while the other went on and wrote one further down: the latest on the
 * path is what is read, so the change goes into that one too. Only what a side did change since the base, book by book
 * and entry by entry: an old one joined into a much later book would pass for a change made beside it (stampMemory keeps
 * few predecessors), and one deleted there would come back.
 * `mine`, `theirs`: each side's nodes. → 0, or how many entries over the limit a book would be.
 */
function carryBooks(nodes, base, mine, theirs) {
  const stamp = base?.[MEMORY_PART]
  for (const [from, to] of [[mine, theirs], [theirs, mine]]) {
    if (stamp && memoryStamp({ nodes: from }) === stamp) continue
    const own = id => (from[id] ? memoryOf([from[id]]) : null)
    for (const id of Object.keys(nodes)) {
      if (!to[id] || own(id) || !memoryOf([nodes[id]])) continue
      let at = nodes[id].parent
      while (at && !own(at)) at = nodes[at]?.parent
      const was = at && base?.[JSON.stringify(['k:nodes', `k:${at}`])]
      if (!was || was === partHash({ ...from[at], sel: undefined })) continue
      // What the other side has there, or had: its book may be thinned out by now, the log of its operations stays.
      const there = memoryItems((to[at] && memoryOf([to[at]])) ?? {})
      const known = new Set()
      for (let node = to[at]; node; node = to[node.parent]) for (const { opId } of node.memoryLog ?? []) known.add(opId)
      const changed = own(at)
      for (const field of memoryFields) changed[field] = (changed[field] ?? []).filter(item => !known.has(item.lastOp) && canonical(item) !== canonical(there.get(item.id)?.item))
      if (!memoryFields.some(field => changed[field].length)) continue
      const node = { ...nodes[id] }
      joinMemory(node, node, { memory: changed })
      const count = memoryOf([node]).entries.length
      if (count > MAX_ENTRIES) return count - MAX_ENTRIES
      nodes[id] = node
    }
  }
  return 0
}

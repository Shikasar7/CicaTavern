// The map editor's side of a status bar's 地图 (web/map-editor.js): which picture it is on, pins that run into each other,
// free spots, pasted lines, a place renamed. No page needed (test/status-map.test.mjs). What the bar itself draws from
// (cleanMap, laidOut, which pin a name means) is in status.js. Positions are 0–100 across and down the map.
import { MAP_PLACES, cleanMap } from './status.js'

// ─── The picture ──────────────────────────────────────────────────────────

/** A 场景 called this is the card's map, unless the map names another. */
export const MAP_NAME = /^(?:地图|世界地图|全图|大地图|map|world ?map)$/i
/** `map.scene`: no picture at all, though a 场景 is called 地图. */
export const NO_PICTURE = 'none'

/**
 * The 场景 whose picture a map shows: the one picked for it, else the first with a picture called 地图; null for none.
 * One picked that is gone (deleted, or the card came without its pictures) falls back to the name; mapSceneLost says so.
 */
export function mapScene(scenes, map) {
  if (map?.scene === NO_PICTURE) return null
  const drawn = (scenes ?? []).filter(scene => scene.file)
  return drawn.find(scene => map?.scene && scene.id === map.scene) ?? drawn.find(scene => MAP_NAME.test(String(scene.name ?? '').trim())) ?? null
}

export const mapSceneLost = (scenes, map) => Boolean(map?.scene) && map.scene !== NO_PICTURE && !(scenes ?? []).some(scene => scene.id === map.scene && scene.file)

// ─── Where places stand ───────────────────────────────────────────────────

// A pin and the name under it as the bar draws them (web/style.css .status-pin), on a map this wide. Narrower than
// this (a phone) names may still touch; a map is made to read well at the width of a reply on a computer.
const WIDTH = 640
const PLAIN_RATIO = 16 / 9
const NAME_MAX = 99
const ABOVE = 8
const BELOW = 26
const GAP = 2
const one = value => Math.round(value * 10) / 10
// Leave at least one row, including the 1% margins on either side of it.
const MIN_HEIGHT = ABOVE + BELOW + GAP
export const tooWide = ratio => ratio > WIDTH / MIN_HEIGHT
const heightOf = ratio => Math.max(MIN_HEIGHT, WIDTH / (ratio > 0 ? ratio : PLAIN_RATIO))
const widthOf = place => Math.max(24, Math.min(NAME_MAX, [...(place.short || place.name)].reduce((sum, char) => sum + (char.codePointAt(0) < 0x2e80 ? 6.3 : 11), 0)) + 12)

function boxOf(place, height) {
  const [x, y, half] = [(place.x / 100) * WIDTH, (place.y / 100) * height, widthOf(place) / 2]
  return { left: x - half, right: x + half, top: y - ABOVE, bottom: y + BELOW }
}

const overlap = (a, b) => Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left) - GAP) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) - GAP)

/** The pairs of pins that run into each other: [[index, index]]. `ratio`: the map's width over its height. */
export function crowded(places, ratio = PLAIN_RATIO) {
  const boxes = places.map(place => boxOf(place, heightOf(ratio)))
  const pairs = []
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) if (overlap(boxes[i], boxes[j])) pairs.push([i, j])
  return pairs
}

/**
 * A spot for a place among the others, its name within the map: the free one nearest to `near` ({ x, y }), else nearest
 * to the others of its zone, else the one with the most room. With no free one, where it covers the least.
 */
export function freeSpot(others, place, { ratio = PLAIN_RATIO, near = null } = {}) {
  const height = heightOf(ratio)
  const boxes = others.map(other => boxOf(other, height))
  const kin = place.zone ? others.filter(other => other.zone === place.zone) : []
  const to = near ?? (kin.length ? { x: kin.reduce((sum, other) => sum + other.x, 0) / kin.length, y: kin.reduce((sum, other) => sum + other.y, 0) / kin.length } : null)
  const away = (a, b) => Math.hypot(((a.x - b.x) / 100) * WIDTH, ((a.y - b.y) / 100) * height)
  const edge = Math.min(48, (widthOf(place) / 2 / WIDTH) * 100 + 0.5)
  const [top, bottom] = [(ABOVE / height) * 100 + 1, 100 - (BELOW / height) * 100 - 1]
  let best = null
  for (let y = top; y <= bottom; y += 2) {
    for (let x = edge; x <= 100 - edge; x += 1.5) {
      const spot = { x: one(x), y: one(y) }
      const box = boxOf({ ...place, ...spot }, height)
      const covers = boxes.reduce((sum, other) => sum + overlap(box, other), 0)
      const score = to ? away(spot, to) : -Math.min(140, ...others.map(other => away(spot, other)))
      if (!best || covers < best.covers || (covers === best.covers && score < best.score - 0.01)) best = { ...spot, covers, score }
    }
  }
  return { x: best.x, y: best.y }
}

/**
 * Every place that is not locked put anew: in lines, as words on a page, a zone starting a line of its own where there
 * is room for that. Around locked ones, each goes to the free spot nearest its zone.
 */
export function arranged(places, ratio = PLAIN_RATIO) {
  const zones = [...new Set(places.map(place => place.zone ?? ''))]
  const free = zones.flatMap(zone => places.filter(place => !place.locked && (place.zone ?? '') === zone))
  const put = new Map()
  if (free.length < places.length) {
    const stand = places.filter(place => place.locked)
    for (const place of free) {
      const spot = freeSpot(stand, place, { ratio })
      put.set(place, spot)
      stand.push({ ...place, ...spot })
    }
    return places.map(place => (put.has(place) ? { ...place, ...put.get(place) } : place))
  }
  const height = heightOf(ratio)
  const most = Math.max(1, Math.floor(height / (ABOVE + BELOW + GAP)))
  const rows = apart => {
    const out = []
    let width = 0
    free.forEach((place, i) => {
      const own = widthOf(place) + 10
      if (!out.length || width + own > WIDTH - 12 || (apart && (place.zone ?? '') !== (free[i - 1].zone ?? ''))) {
        out.push([])
        width = 0
      }
      out.at(-1).push(place)
      width += own
    })
    return out
  }
  const lines = rows(true).length <= most ? rows(true) : rows(false)
  lines.forEach((line, row) => {
    const room = (WIDTH - line.reduce((sum, place) => sum + widthOf(place), 0)) / (line.length + 1)
    let x = room
    for (const place of line) {
      put.set(place, { x: one(((x + widthOf(place) / 2) / WIDTH) * 100), y: Math.max(0, one(((((row + 0.5) * height) / lines.length - (BELOW - ABOVE) / 2) / height) * 100)) })
      x += widthOf(place) + room
    }
  })
  return places.map(place => ({ ...place, ...put.get(place) }))
}

/** Pins that run into others moved to the free spots nearest them, the rest left where they are: { places, moved, left: pairs still touching }. */
export function untangled(places, ratio = PLAIN_RATIO) {
  const out = places.map(place => ({ ...place }))
  const moved = new Set()
  // Each pin moves once at most: where there is no room left, it would only go back and forth.
  for (;;) {
    const index = crowded(out, ratio).flatMap(([a, b]) => [b, a]).find(i => !out[i].locked && !moved.has(i))
    if (index === undefined) break
    moved.add(index)
    Object.assign(out[index], freeSpot(out.filter((_, i) => i !== index), out[index], { ratio, near: places[index] }))
  }
  const changed = out.filter((place, i) => place.x !== places[i].x || place.y !== places[i].y).length
  return { places: out, moved: changed, left: crowded(out, ratio).length }
}

// ─── Pasted lines ─────────────────────────────────────────────────────────

const NAME = 40
const ZONE = 16

/**
 * Lines of places put into a map: 地点, or 片区：地点. One already there keeps its spot and takes the zone written; a
 * new one gets a free spot. Nothing is dropped unsaid: { places, added, changed, kept, repeated, long, over, gone },
 * each a list of names (long, over: the lines as written, to be put right and tried again).
 * @param only - the lines are the whole list: places they do not name are taken off (gone).
 */
export function pasted(places, text, { ratio = PLAIN_RATIO, only = false } = {}) {
  const result = { places: [], added: [], changed: [], kept: [], repeated: [], long: [], over: [], gone: [] }
  const named = new Map()
  for (const raw of String(text ?? '').split('\n')) {
    const line = raw.trim()
    if (!line) continue
    const [, zone = '', name = ''] = /^(?:([^：:]*)[：:])?(.*)$/.exec(line).map(part => part?.trim() ?? '')
    if (!name) continue
    if (name.length > NAME || zone.length > ZONE) result.long.push(line)
    else if (named.has(name)) result.repeated.push(name)
    else named.set(name, { zone, line })
  }
  const stays = only ? places.filter(place => named.has(place.name)) : places
  result.gone = places.filter(place => !stays.includes(place)).map(place => place.name)
  result.places = stays.map(place => {
    const wrote = named.get(place.name)
    if (!wrote) return place
    if (!wrote.zone || wrote.zone === place.zone) {
      result.kept.push(place.name)
      return place
    }
    result.changed.push(place.name)
    return { ...place, zone: wrote.zone }
  })
  const fresh = []
  for (const [name, { zone, line }] of named) {
    if (places.some(place => place.name === name)) continue
    if (result.places.length + fresh.length >= MAP_PLACES) result.over.push(line)
    else fresh.push({ name, ...(zone ? { zone } : {}) })
  }
  result.added = fresh.map(place => place.name)
  if (!result.places.length) result.places = arranged(fresh, ratio)
  else for (const place of fresh) result.places = [...result.places, { ...place, ...freeSpot(result.places, place, { ratio }) }]
  return result
}

/** The places as lines to paste. */
export const asLines = places => places.map(place => (place.zone ? `${place.zone}：${place.name}` : place.name)).join('\n') // i18n-ignore: what pasted() reads

/**
 * A place given another name: its spot stays, and the old name still finds it in chats where the variables use it.
 * Null when another place has that name, or it is empty or too long.
 */
export function renamed(places, index, name, { known = true } = {}) {
  const [place, next] = [places[index], String(name ?? '').trim()]
  if (!next || next.length > NAME || places.some((other, i) => i !== index && other.name === next)) return null
  if (next === place.name) return places
  const aliases = [...(place.aliases ?? []), ...(known ? [place.name] : [])].filter(alias => alias !== next)
  const { aliases: _, ...rest } = place
  return cleanMap({ places: places.map((other, i) => (i === index ? { ...rest, name: next, ...(aliases.length ? { aliases } : {}) } : other)) }).places
}

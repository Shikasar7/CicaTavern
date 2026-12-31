// @ts-check
// 卡的画风 (plans/37): a card with its pictures in a few styles (水墨丹青, 极光旧梦 …), the player choosing one.
// The card says which styles it has and the variable that picks one (cards/<id>/art-styles.json, from its pack's
// `styles` and `styleVar`). The first style is the card's own: its pictures are where they have always been. Another
// style's picture hangs beside it: a 立绘's (表情's, outfit's) record has `styles: { id: { file, live? } }`, a CG
// group `styles: { id: [{ file, at }] }`; one with none of a style shows the first style's. Which style shows follows
// the story (stylesOn): the variable, and the player's own choices kept on the newest message (node.artStyle), so a
// branch, a rewrite or a step back has its own. It only changes what is shown: nothing of it goes to the model.
// Shared by the server and the page: no \p{} (old Android WebViews).
import { getPath } from './vars.js'

export const MAX_STYLES = 8
export const MAX_STYLE_SAMPLES = 6
export const STYLE_ID = /^[a-z0-9][\w-]{0,23}$/
export const STYLE_NAME_MAX = 24
export const STYLE_NOTE_MAX = 80
export const STYLE_VAR_MAX = 120
// The key of node.artStyle that sets the whole card's style (a cast member's is their roster id).
export const WHOLE = '*'
// The card's own style where nobody has said what it is: a 画风包 put on a card that declares none leaves it first, so
// the style it brings has something to be chosen against. A pack that says what the card's own style is takes its
// place (mergeArtStyles); the server says its name in the page's language (server/art-styles.mjs readArtStyles).
export const OWN_STYLE = Object.freeze({ id: 'default', name: '原来的画风', note: '', samples: Object.freeze([]) }) // i18n-ignore: as kept, shown through msg
export const isOwnStyle = style => style?.id === OWN_STYLE.id && style.name === OWN_STYLE.name

const text = (value, max) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '')
const record = value => (value && typeof value === 'object' && !Array.isArray(value) ? value : {})
const plain = value => String(value ?? '').replace(/\s+/g, '').toLowerCase()

/**
 * The styles a card has, as kept: { var, styles: [{ id, name, note, samples }] }. Ids of the shape above and not
 * repeated, a name for each (its id when it has none), at most MAX_STYLES. A card with fewer than two has no choice
 * to make (hasStyles).
 */
export function cleanArtStyles(value) {
  const input = record(value)
  const styles = []
  for (const item of Array.isArray(input.styles) ? input.styles : []) {
    if (styles.length >= MAX_STYLES) break
    const id = typeof item?.id === 'string' ? item.id.trim() : ''
    if (!STYLE_ID.test(id) || styles.some(style => style.id === id)) continue
    const samples = (Array.isArray(item.samples) ? item.samples : []).map(name => text(name, 40)).filter(Boolean).slice(0, MAX_STYLE_SAMPLES)
    styles.push({ id, name: text(item.name, STYLE_NAME_MAX) || id, note: text(item.note, STYLE_NOTE_MAX), samples })
  }
  return { var: text(input.var ?? input.styleVar, STYLE_VAR_MAX), styles }
}

/**
 * The card's styles with those of `more` put in: one of the same id takes its place, new ones go last.
 * @param beside - the style ids `more` brings pictures of beside the card's own (card-pack.mjs). Its first style among
 *   them is not the card's own: on a card that declares none, OWN_STYLE goes in front of it (alone, or as the card's
 *   own, its pictures could never be chosen). Its first style not among them is the card's own, and takes
 *   OWN_STYLE's place.
 */
export function mergeArtStyles(base, more, beside = new Set()) {
  const before = cleanArtStyles(base)
  const added = cleanArtStyles(more)
  const first = added.styles[0]
  if (first && beside.has(first.id)) {
    if (!before.styles.length) before.styles = [{ ...OWN_STYLE, samples: [] }]
  } else if (first && isOwnStyle(before.styles[0]) && !before.styles.some(style => style.id === first.id)) before.styles[0] = first
  const styles = before.styles.map(style => added.styles.find(item => item.id === style.id) ?? style)
  for (const style of added.styles) if (!styles.some(item => item.id === style.id)) styles.push(style)
  return cleanArtStyles({ var: added.var || before.var, styles })
}

export const hasStyles = art => (art?.styles?.length ?? 0) > 1
/** The card's own style (its pictures without `styles`): the first; '' for a card with none. */
export const baseStyle = art => art?.styles?.[0]?.id ?? ''
export const styleName = (art, id) => art?.styles?.find(style => style.id === id)?.name ?? id

/** Which style words mean (an id or a name, spaces and case aside): its id, or '' for none of them. */
export function styleSaid(art, words) {
  const said = plain(words)
  if (!said) return ''
  return (art?.styles ?? []).find(style => plain(style.id) === said || plain(style.name) === said)?.id ?? ''
}

/** What the card's variable says now, as words ('' when it says nothing). */
export function styleValue(state, path) {
  const key = String(path ?? '').trim().replace(/^\/?stat_data[./]/, '')
  if (!key || !state || typeof state !== 'object') return ''
  let value = getPath(state, key)
  // An old MVU value, [value, what it is].
  if (Array.isArray(value) && value.length === 2) value = value[0]
  return typeof value === 'string' || typeof value === 'number' ? String(value).trim() : ''
}

/**
 * The styles shown at the end of a path (the chat's nodes from the start to the one looked at): { base, people:
 * { entry id: style id } }. The base starts as the card's own; the variable changes it when what it says changes
 * (so the player's own choice stays until then); a node's artStyle['*'] changes it, artStyle[entry id] gives one
 * person a style of their own ('' back to the base).
 * @param read - whether the last node has been read to where its variables change (the visual novel, mid-reply).
 */
export function stylesOn(path, art, { read = true } = {}) {
  const base = baseStyle(art)
  const out = { base, people: {} }
  if (!hasStyles(art)) return out
  // A choice of the card's own style made before a pack said which it is (OWN_STYLE) is still the card's own.
  const styleOf = id => (art.styles.some(style => style.id === id) ? id : id === OWN_STYLE.id ? base : '')
  let said = ''
  const nodes = Array.isArray(path) ? path : []
  nodes.forEach((node, index) => {
    if (!node || node.deleted) return
    if (art.var && (index < nodes.length - 1 || read)) {
      const words = styleValue(node.state, art.var)
      if (words && words !== said) {
        said = words
        const id = styleSaid(art, words)
        if (id) out.base = id
      }
    }
    for (const [key, id] of Object.entries(record(node.artStyle))) {
      if (key === WHOLE) {
        if (styleOf(id)) out.base = styleOf(id)
      } else if (!id) delete out.people[key]
      else if (styleOf(id)) out.people[key] = styleOf(id)
    }
  })
  return out
}

/** The style someone is shown in. */
export const styleFor = (shown, entryId) => (entryId && shown?.people?.[entryId]) || shown?.base || ''

/** The styles a picture's record has besides the card's own: { id: { file, … } } of those with a file. */
export function stylesOf(picture) {
  const out = {}
  for (const [id, value] of Object.entries(record(picture?.styles))) if (STYLE_ID.test(id) && typeof value?.file === 'string' && value.file) out[id] = value
  return out
}

/**
 * A 立绘's (表情's, outfit's) record in a style: that style's when it has one, else the record itself (the card's
 * own). Null stays null.
 */
export function inStyle(picture, style) {
  if (!picture) return picture ?? null
  const own = style ? stylesOf(picture)[style] : null
  return own ?? picture
}

/** A CG group's pictures in a style: that style's when it has any, else its own. */
export function groupPictures(group, style) {
  const own = style ? record(group?.styles)[style] : null
  return Array.isArray(own) && own.length ? own : Array.isArray(group?.pictures) ? group.pictures : []
}

/**
 * The groups as they show in a style: each one's `pictures` that style's where it has them (`style` says whose they
 * are), so what finds a group and takes its pictures (holdCgFor, fightCgsFor, a reply's 【CG|组名】) needs no change.
 * A group with pictures only in another style (none of its own) shows those of the style asked for, else none.
 */
export function styledGroups(groups, style) {
  return (Array.isArray(groups) ? groups : []).map(group => {
    const own = style ? record(group?.styles)[style] : null
    return Array.isArray(own) && own.length ? { ...group, pictures: own, shownStyle: style } : group
  })
}

/** Every picture of a group with the style it is in: [{ picture, style }] (the card's own first, '' for its style). */
export function groupByStyle(group, art) {
  const out = (Array.isArray(group?.pictures) ? group.pictures : []).map(picture => ({ picture, style: baseStyle(art) }))
  for (const [id, list] of Object.entries(record(group?.styles))) {
    if (!STYLE_ID.test(id) || !Array.isArray(list)) continue
    for (const picture of list) out.push({ picture, style: id })
  }
  return out
}

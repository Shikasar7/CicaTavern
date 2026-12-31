// 卡的画风 (plans/37, web/shared/art-styles.js): which styles a card's pictures come in and the variable that picks one,
// cards/<id>/art-styles.json = { var, styles: [{ id, name, note, samples }] }. Written by a card pack or a mod (card-pack.mjs
// restore merges a pack's into the card's), taken by a newer version of the card (http.mjs, as scenes.inherit), backed up
// with the pictures by a mod's layers (workshop/mods.mjs). Never part of the prompt.
import path from 'node:path'
import { rm } from 'node:fs/promises'
import { WHOLE, cleanArtStyles, hasStyles, isOwnStyle, mergeArtStyles, styleFor, stylesOf, stylesOn } from '../web/shared/art-styles.js'
import { closetPictures } from '../web/shared/closet.js'
import { liveFiles } from '../web/shared/sprite-live.js'
import { readJsonFile, writeJson } from './store.mjs'
import { nameFor } from './roster.mjs'
import { msg } from './i18n.mjs'

export const ART_STYLES_FILE = 'art-styles.json'

/** The card's styles as kept ({ var, styles }), read without the card: to write them again, or into a pack. */
export async function keptArtStyles(dirs, cardId) {
  return cleanArtStyles(await readJsonFile(path.join(dirs.cards, cardId, ART_STYLES_FILE), null).catch(() => null))
}

/** The same, to show: the card's own style nobody named (OWN_STYLE) called what it is in the page's language. */
export async function readArtStyles(dirs, cardId) {
  const art = await keptArtStyles(dirs, cardId)
  return { ...art, styles: art.styles.map(style => (isOwnStyle(style) ? { ...style, name: msg`原来的画风` } : style)) }
}

/** Every file of a 立绘's, 表情's or outfit's record: its own, its 立绘微动 pictures, and those of its other styles. */
export const pictureFiles = picture => [picture?.file, ...liveFiles(picture), ...Object.values(stylesOf(picture)).flatMap(styled => [styled.file, ...liveFiles(styled)])].filter(file => typeof file === 'string' && file)

/** Every file sprites.json names, and closet.json (`own`, `dressed`: plans/85) where given, once for each record that names it. */
export const spriteFiles = ({ sprites, expressions, outfits, own, dressed } = {}) => [...Object.values(sprites ?? {}), ...[...Object.values(expressions ?? {}), ...Object.values(outfits ?? {})].flatMap(faces => Object.values(faces ?? {})), ...closetPictures({ own, dressed })].flatMap(pictureFiles)

export function createArtStyles(store) {
  const file = cardId => path.join(store.dirs.cards, cardId, ART_STYLES_FILE)
  const read = cardId => readArtStyles(store.dirs, cardId)

  /** `more` ({ var, styles }) put into what the card has (shared/art-styles.js mergeArtStyles). → what is kept. */
  async function merge(cardId, more, beside) {
    const next = mergeArtStyles(await keptArtStyles(store.dirs, cardId), more, beside)
    if (next.styles.length || next.var) await writeJson(file(cardId), next)
    return next
  }

  /** What the card has, replaced (an empty list takes the file away). */
  async function replace(cardId, value) {
    const next = cleanArtStyles(value)
    if (!next.styles.length && !next.var) await rm(file(cardId), { force: true })
    else await writeJson(file(cardId), next)
    return next
  }

  async function inherit(fromId, toId) {
    const art = await keptArtStyles(store.dirs, fromId)
    if (art.styles.length || art.var) await writeJson(file(toId), art)
  }

  return { read, merge, replace, inherit }
}

/**
 * For 换画风…: the card's styles, the one the whole card shows at the newest message and each cast member's.
 * → { var, styles, base, people: [{ id, name, player?, style, own (one of their own) }] }, of the cast members `listed`
 * (those with a 立绘).
 * @param {any[]} path
 * @param {any} art
 * @param {any[]} roster
 * @param {{ listed?: Set<string> | null, userName?: string }} [more]
 */
export function artStyleView(path, art, roster, { listed = null, userName = '' } = {}) {
  const shown = stylesOn(path, art)
  const people = (roster ?? []).filter(entry => entry?.id && (!listed || listed.has(entry.id))).map(entry => ({
    id: entry.id,
    name: nameFor(entry, userName),
    ...(entry.player ? { player: true } : {}),
    style: styleFor(shown, entry.id),
    own: Boolean(shown.people[entry.id]),
  }))
  return { var: art.var, styles: art.styles, base: shown.base, people }
}

/**
 * The player's own choice, kept on the newest message (node.artStyle): { whole?: style id, people?: { entry id: style
 * id, or '' to follow the whole card again } }. Styles the card does not have and people not on its roster are left
 * out. → the node, or null when nothing was named.
 */
export function changeArtStyle(node, art, roster, change) {
  if (!hasStyles(art) || !node) return null
  const known = id => art.styles.some(style => style.id === id)
  const kept = { ...(node.artStyle && typeof node.artStyle === 'object' ? node.artStyle : {}) }
  let any = false
  if (typeof change?.whole === 'string' && known(change.whole)) {
    kept[WHOLE] = change.whole
    any = true
  }
  const ids = new Set((roster ?? []).map(entry => entry?.id).filter(Boolean))
  for (const [id, style] of Object.entries(change?.people && typeof change.people === 'object' ? change.people : {})) {
    if (!ids.has(id) || typeof style !== 'string' || (style && !known(style))) continue
    kept[id] = style
    any = true
  }
  if (!any) return null
  node.artStyle = kept
  return node
}

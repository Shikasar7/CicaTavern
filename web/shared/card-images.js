// @ts-check
// 界面图 (plans/31): pictures a card brings for its own interface, each by a name of the card's choosing (an item's
// icon in its 市集 and 行囊, a banner such as 本命剑·凡铁). They come in a card pack (server/card-pack.mjs: images/
// and the manifest's `images`), are kept as cards/<id>/images.json and cards/<id>/images/ (server/card-images.mjs),
// reach the card's frames through CicaTavern.assetUrl / assetIndex (shared/frame-assets.js), and the 游戏菜单 shows
// the one named exactly as a rule item. Shared by the server and the page: no \p{} (old Android WebViews).

export const MAX_CARD_IMAGES = 600
export const MAX_IMAGE_NAME = 40
export const MAX_IMAGE_BYTES = 12 * 1024 * 1024
/** A kept picture's file: as the server writes it (img-<hex>.<ext>), and as a pack's zip may name it. */
export const IMAGE_FILE = /^[\w-]{1,64}\.(png|jpg|webp)$/
// Characters a file system or an address would trip on, and control characters.
const UNSAFE = /[/\\:*?"<>|\u0000-\u001f\u007f]/g

/** A picture's name as kept: no /\:*?"<>| or control characters, spaces run together, at most 40 characters; '' for none. */
export function cleanImageName(value) {
  if (typeof value !== 'string') return ''
  const name = value.replace(UNSAFE, '').replace(/\s+/g, ' ').trim().slice(0, MAX_IMAGE_NAME).trim()
  return name === '__proto__' ? '' : name
}

/**
 * An index as kept: { name: file }, the names cleaned, files of the shape above, the first of a name winning, at most
 * MAX_CARD_IMAGES.
 */
export function cleanImageIndex(value) {
  const out = {}
  if (!value || typeof value !== 'object' || Array.isArray(value)) return out
  let count = 0
  for (const key of Object.keys(value)) {
    if (count >= MAX_CARD_IMAGES) break
    const name = cleanImageName(key)
    const file = value[key]
    if (!name || typeof file !== 'string' || !IMAGE_FILE.test(file) || Object.prototype.hasOwnProperty.call(out, name)) continue
    out[name] = file
    count++
  }
  return out
}

/** The index as a list, for the frames and the page: [{ name, file }] in the index's order. */
export function imageList(index) {
  const clean = cleanImageIndex(index)
  return Object.keys(clean).map(name => ({ name, file: clean[name] }))
}

/**
 * The picture named exactly so (spaces at the ends aside), from a list of { name, … }; null when there is none. For
 * the 游戏菜单: an item shows a card's picture only when one has its very name.
 */
export function imageNamed(list, name) {
  const want = typeof name === 'string' ? name.trim() : ''
  if (!want || !Array.isArray(list)) return null
  for (const item of list) if (item && item.name === want) return item
  return null
}

/**
 * The 游戏菜单's picture of a rule item (its 背包, the items in a fight): the address of the card's 界面图 named
 * exactly as the item, '' for none (the row looks as it always has).
 * @param images - the card's [{ name, file }] (frame-info's assets.images), or nothing.
 */
export function itemPictureOf(images, cardId, name) {
  const found = cardId ? imageNamed(images, name) : null
  return found && IMAGE_FILE.test(found.file || '') ? `/api/images/${encodeURIComponent(cardId)}/${encodeURIComponent(found.file)}` : ''
}

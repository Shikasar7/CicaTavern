// @ts-check
// 附带文件 (plans/97): what a card brings for its own scripts to read, each by a name of the card's choosing: a model, its
// motions, a sound, a font, a table. The app knows nothing of what is in them. They come in a card pack (server/card-pack.mjs:
// files/ and the manifest's `files`), are kept as cards/<id>/files.json and cards/<id>/files/ (server/card-files.mjs), and
// reach the card's frames through CicaTavern.assetUrl / assetIndex (shared/frame-assets.js). Pictures are 界面图
// (shared/card-images.js). Shared by the server and the page: no \p{} (old Android WebViews).

export const MAX_CARD_FILES = 200
export const MAX_FILE_NAME = 80
export const MAX_FILE_BYTES = 64 * 1024 * 1024
export const MAX_FILES_BYTES = 256 * 1024 * 1024
/** A file as it is kept: the print of what is in it, so the same file of a newer version is not written or synced anew. */
export const KEPT_FILE = /^[0-9a-f]{40}\.[a-z0-9]{1,8}$/
/** A file as a pack's zip may name it. */
export const PACKED_FILE = /^[\w-][\w.-]{0,80}\.[A-Za-z0-9]{1,8}$/
export const FILE_EXT = /^[a-z0-9]{1,8}$/
// Characters a file system or an address would trip on, and control characters; `/` may part a name (动作/坐下).
const UNSAFE = /[\\:*?"<>|\u0000-\u001f\u007f]/g

/** A file's name as the card asks for it: spaces run together, at most 80 characters; '' for none. @param {unknown} value */
export function cleanFileName(value) {
  if (typeof value !== 'string') return ''
  const name = value.replace(UNSAFE, '').replace(/\s+/g, ' ').trim().slice(0, MAX_FILE_NAME).trim()
  return name === '__proto__' ? '' : name
}

/**
 * files.json as kept: { name: { file, size } }, whatever a hand made of it left out.
 * @param {any} value
 * @returns {Record<string, { file: string, size: number }>}
 */
export function cleanFileIndex(value) {
  /** @type {Record<string, { file: string, size: number }>} */
  const out = {}
  if (!value || typeof value !== 'object' || Array.isArray(value)) return out
  for (const key of Object.keys(value).slice(0, MAX_CARD_FILES)) {
    const { file, size } = value[key] ?? {}
    const name = cleanFileName(key)
    if (name && typeof file === 'string' && KEPT_FILE.test(file) && !Object.prototype.hasOwnProperty.call(out, name)) out[name] = { file, size: Number(size) || 0 }
  }
  return out
}

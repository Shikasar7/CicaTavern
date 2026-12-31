// @ts-check
// 我的头像: the player's own pictures, small squares the page cut (web/avatar.js), in the data folder's ui/ as
// avatar-<the start of the file's SHA-256>. A persona names one (web/shared/personas.js), a chat may name one of its own
// (chat.avatar). The name being the content's, one put back after 删掉 is the same file again wherever it was named.
// Nothing here is told to a model.
import { createHash } from 'node:crypto'
import { mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { AVATAR_FILE } from '../web/shared/personas.js'
import { imageKind } from './appearance.mjs'
import { msg } from './i18n.mjs'
import { httpError } from './store.mjs'

// The page sends 256 × 256: anything near this is not one of its pictures.
const MAX_BYTES = 1024 * 1024
/** @type {Record<string, string>} */
const TYPES = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' }

/** @param {{ dirs: { root: string } }} store */
export function createAvatars(store) {
  const dir = path.join(store.dirs.root, 'ui')
  const named = (/** @type {unknown} */ file) => {
    if (!AVATAR_FILE.test(String(file))) throw httpError(404, msg`图片不存在`)
    return path.join(dir, String(file))
  }
  return {
    /** All of them, newest first: the window shows the latest, and the rest when asked. */
    async list() {
      const names = (await readdir(dir).catch(() => /** @type {string[]} */ ([]))).filter(name => AVATAR_FILE.test(name))
      const made = await Promise.all(names.map(async name => ({ name, at: (await stat(path.join(dir, name)).catch(() => null))?.mtimeMs ?? 0 })))
      return { pictures: made.sort((a, b) => b.at - a.at).map(one => one.name) }
    },
    /** A data URL from the page → its file's name. @param {unknown} dataUrl */
    async add(dataUrl) {
      const match = /^data:image\/(?:png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl ?? ''))
      const buffer = match ? Buffer.from(match[1], 'base64') : null
      const kind = buffer ? imageKind(buffer) : ''
      if (!buffer || !kind) throw httpError(400, msg`头像要是 PNG、JPG 或 WebP`)
      if (buffer.length > MAX_BYTES) throw httpError(400, msg`头像太大（最多 1MB）`)
      const file = `avatar-${createHash('sha256').update(buffer).digest('hex').slice(0, 16)}.${kind}`
      await mkdir(dir, { recursive: true })
      await writeFile(path.join(dir, file), buffer)
      return { file }
    },
    /** Gone for good: where it was named, the name's first letter shows. @param {unknown} file */
    async remove(file) {
      await rm(named(file), { force: true })
      return { ok: true }
    },
    /** → { data, type }, or null when there is no such picture. @param {string} file */
    async read(file) {
      const data = await readFile(named(file)).catch(() => null)
      return data && { data, type: TYPES[/** @type {string} */ (file.split('.').pop())] }
    },
  }
}

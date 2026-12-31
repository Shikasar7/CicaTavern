// @ts-check
// 头像 (plans/19 第十三节 4): what the page may hand in, and the copies kept here of others' avatars. The page never loads
// one from the backend: it asks this server (/api/workshop/avatar/<sha256>), which fetches it once and keeps it, checked
// against its name (the sha256 of its bytes) and its kind (a webp or png by its first bytes), as the workshop's pictures
// are.
import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'

/** At most this many bytes (as the backend takes: 200 KiB). */
export const AVATAR_BYTES = 200 * 1024
const SHA = /^[a-f0-9]{64}$/

/** An image's kind by its first bytes → 'webp' | 'png' | null (anything else: not an avatar). */
export function avatarKind(bytes) {
  if (!bytes || bytes.length < 12) return null
  const head = Buffer.from(bytes.subarray(0, 12))
  if (head.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png'
  if (head.toString('latin1', 0, 4) === 'RIFF' && head.toString('latin1', 8, 12) === 'WEBP') return 'webp'
  return null
}

const sha256 = bytes => createHash('sha256').update(bytes).digest('hex')

/**
 * @param dir - where the copies are kept.
 * @param fetchAvatar - (sha) → { bytes } from the backend.
 * → { get(sha) → { bytes, type } }: kept here, else fetched and kept; refused (404) when it is not one, or its bytes are
 * not what its name says.
 */
export function createAvatarCache({ dir, fetchAvatar }) {
  const notFound = () => Object.assign(new Error('not an avatar'), { status: 404 })
  const typeOf = kind => (kind === 'webp' ? 'image/webp' : 'image/png')
  return {
    async get(sha) {
      if (!SHA.test(String(sha))) throw notFound()
      const file = path.join(dir, sha)
      const kept = await readFile(file).catch(() => null)
      if (kept && sha256(kept) === sha && avatarKind(kept)) return { bytes: kept, type: typeOf(avatarKind(kept)) }
      const { bytes } = await fetchAvatar(sha)
      const data = Buffer.from(bytes ?? [])
      if (data.length > AVATAR_BYTES || sha256(data) !== sha || !avatarKind(data)) throw notFound()
      await mkdir(dir, { recursive: true })
      await writeFile(file, data).catch(() => {})
      return { bytes: data, type: typeOf(avatarKind(data)) }
    },
  }
}

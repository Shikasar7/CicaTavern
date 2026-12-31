// @ts-check
// Only the card chooses the manifest location. Remote files must share its origin.
import { httpError } from './store.mjs'
import { msg } from './i18n.mjs'

export const formats = new Map([['png', 'image/png'], ['jpg', 'image/jpeg'], ['webp', 'image/webp'], ['mp3', 'audio/mpeg'], ['ogg', 'audio/ogg'], ['wav', 'audio/wav'], ['mp4', 'video/mp4']])

export const limits = { files: 4096, fileSize: 64 * 1024 ** 2, total: 4 * 1024 ** 3, manifest: 4 * 1024 ** 2 }
const invalid = () => { throw httpError(400, msg`素材包清单无效，请检查版本、文件名、HTTPS 地址、格式、大小和 SHA-256。`) }

function source(url) {
  if (typeof url !== 'string' || url.length > 2048 || !URL.canParse(url)) invalid()
  const src = new URL(url)
  if (src.protocol !== 'https:' || src.username || src.password || src.port || src.hash || src.href.length > 2048) invalid()
  return src
}

export function assetPack(value, origin) {
  if (value == null && !origin) return {}
  if (!origin && value.manifestUrl !== undefined) {
    if (value.files !== undefined) invalid()
    return { assetPack: { manifestUrl: source(value.manifestUrl).href } }
  }
  const { version, files } = value ?? {}
  if (typeof version !== 'string' || !/^[\w.-]{1,48}$/.test(version) || !Array.isArray(files) || !files.length || files.length > limits.files) invalid()
  const names = new Set()
  const hosts = new Set()
  let total = 0
  const list = files.map(item => {
    const { name, url, format, size, sha256 } = item ?? {}
    if (typeof name !== 'string' || !name.trim() || name.trim() !== name || name.length > 96 || names.has(name) || !formats.has(format)) invalid()
    if (typeof sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(sha256) || !Number.isSafeInteger(size) || size < 1 || size > limits.fileSize) invalid()
    if (format === 'mp4' && !/^cgs\/[\w-]{1,64}\.mp4$/.test(name)) invalid()
    const src = source(url)
    if (origin && src.origin !== origin) invalid()
    names.add(name)
    hosts.add(src.host)
    total += size
    if (total > limits.total || hosts.size > 8) invalid()
    return { name, url: src.href, format, size, sha256 }
  })
  return { assetPack: { version, files: list } }
}

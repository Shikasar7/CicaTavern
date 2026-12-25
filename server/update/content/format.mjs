// Data only. The application owns the fields, units and rendering. No resource paths from the feed.
import { createHash } from 'node:crypto'
import { inflateSync } from 'node:zlib'
import { crcOf, listZip, zipEntries } from '../zip.mjs'
import { verifyLatest } from '../release.mjs'
import { tuneProblem } from './tune.mjs'

export const MAX_PACKAGE = 5 * 1024 * 1024
export const MAX_FEED = 128 * 1024
export const hash = bytes => createHash('sha256').update(bytes).digest('hex')
export const digest = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value)
export const identifier = value => typeof value === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,119}$/.test(value)
export const emptyContent = () => ({ schema: 1, layout: {}, text: {}, images: [] })
const natural = n => Number.isSafeInteger(n) && n > 0
const plain = (s, max) => typeof s === 'string' && s.trim() && s.length <= max && !/[<>{}\x00-\x1f\x7f-\x9f\u2028-\u202e]/.test(s)
function requireValue(ok, message = '小修复格式不正确') {
  if (!ok) throw new Error(message)
}
function fields(value, names, all = true) {
  requireValue(value && Object.getPrototypeOf(value) === Object.prototype)
  const keys = Object.keys(value)
  requireValue((!all || keys.length === names.length) && keys.every(k => names.includes(k)), '未登记的资源或字段')
}

// Schema 2 (4.0.0) is schema 1 with the parameters of tune.mjs. One without any stays schema 1.
export function validateContent(data, platform = null) {
  const next = data?.schema === 2
  fields(data, ['schema', 'layout', 'text', 'images', ...(next ? ['tune'] : [])])
  requireValue(next || data.schema === 1)
  if (next) {
    const problem = tuneProblem(data.tune, platform)
    requireValue(!problem && Object.keys(data.tune).length, problem || '没有参数的小修复用旧格式')
  }
  fields(data.layout, ['memory.story.rowGapPx'], false)
  for (const gap of Object.values(data.layout)) requireValue(Number.isInteger(gap) && gap >= 8 && gap <= 16, '剧情标注行距须为 8 至 16 的整数')
  fields(data.text, ['zh-Hans', 'zh-Hant', 'en'], false)
  for (const entries of Object.values(data.text)) {
    fields(entries, ['help.patch.nextBoot'], false)
    for (const text of Object.values(entries)) requireValue(plain(text, 160), '帮助文字须为纯文本')
  }
  requireValue(Array.isArray(data.images) && data.images.length <= 1)
  for (const image of data.images) {
    fields(image, ['id', 'type', 'bytes', 'sha256'])
    requireValue(image.id === 'help.patch.preview' && image.type === 'image/png' && digest(image.sha256) && natural(image.bytes) && image.bytes <= MAX_PACKAGE)
  }
  return data
}

// A single non-interlaced, 8-bit RGB(A) illustration. Reject metadata, animation and other formats.
// Validate decompressed scanlines here. The page also requires a successful native decode before acknowledging.
function checkPng(bytes) {
  const invalid = '说明配图必须是有效的静态 RGB 或 RGBA PNG'
  requireValue(bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a', invalid)
  const blocks = []
  let stride, height
  for (let at = 8; at + 12 <= bytes.length;) {
    const size = bytes.readUInt32BE(at)
    const type = bytes.toString('latin1', at + 4, at + 8)
    const end = at + 8 + size
    requireValue(end + 4 <= bytes.length && crcOf(bytes.subarray(at + 4, end)) === bytes.readUInt32BE(end), invalid)
    const body = bytes.subarray(at + 8, end)
    if (at === 8) {
      requireValue(type === 'IHDR' && size === 13 && body[8] === 8 && [2, 6].includes(body[9]) && body.readUIntBE(10, 3) === 0, invalid)
      const width = body.readUInt32BE(0)
      height = body.readUInt32BE(4)
      requireValue(width && height && width <= 2048 && height <= 2048, invalid)
      stride = 1 + width * (body[9] === 6 ? 4 : 3)
    } else if (type === 'IDAT') blocks.push(body)
    else {
      requireValue(type === 'IEND' && !size && end + 4 === bytes.length && blocks.length, invalid)
      const packed = Buffer.concat(blocks)
      const { buffer, engine } = inflateSync(packed, { maxOutputLength: stride * height, info: true })
      requireValue(engine.bytesWritten === packed.length && buffer.length === stride * height, invalid)
      for (let row = 0; row < height; row++) requireValue(buffer[row * stride] <= 4, invalid)
      return
    }
    at = end + 4
  }
  throw new Error(invalid)
}

// Canonical stored ZIP, including DOS timestamp in local calendar fields. Never extract to the filesystem.
export function pack(content, png = null) {
  validateContent(content)
  const when = new Date(2000, 0, 1)
  const files = [{ name: 'content.json', data: Buffer.from(JSON.stringify(content)), when }]
  const [image] = content.images
  if (image) {
    requireValue(Buffer.isBuffer(png) && image.bytes === png.length && image.sha256 === hash(png), '说明配图校验失败')
    checkPng(png)
    files.push({ name: image.sha256 + '.png', data: png, when })
  } else requireValue(!png)
  const bytes = zipEntries(files)
  requireValue(bytes.length <= MAX_PACKAGE, '超过小修复上限，请发正式包')
  return bytes
}

export function unpack(bytes, ref, platform = null) {
  requireValue(bytes.length <= MAX_PACKAGE && bytes.length === ref.bytes && hash(bytes) === ref.sha256, '小修复文件校验失败')
  requireValue(bytes.length >= 22 && bytes.readUInt16LE(bytes.length - 12) <= 2)
  const entries = listZip(bytes)
  requireValue(entries.length <= 2 && entries[0]?.name === 'content.json' && entries[0].size <= 8192)
  const [manifest, png] = entries.map(entry => {
    requireValue(!entry.method && !entry.encrypted && entry.size === entry.compressed)
    const start = entry.offset + 30 + Buffer.byteLength(entry.name)
    return bytes.subarray(start, start + entry.size)
  })
  const content = JSON.parse(manifest.toString('utf8'))
  // Byte equality also excludes duplicate names/JSON fields, symlinks, extra data and mismatched local headers.
  requireValue(pack(content, png).equals(bytes), '小修复包与清单不符')
  validateContent(content, platform)
  return { content, png }
}

export function readFeed(envelope, { publicKey, baseId, channel }) {
  requireValue(Buffer.isBuffer(envelope) && envelope.length <= MAX_FEED)
  const outer = JSON.parse(envelope.toString('utf8'))
  fields(outer, ['payload', 'signature'])
  requireValue(typeof outer.payload === 'string' && typeof outer.signature === 'string')
  const bytes = Buffer.from(outer.payload, 'base64')
  requireValue(publicKey && verifyLatest(bytes, outer.signature, publicKey), '小修复签名无效')
  const index = JSON.parse(bytes.toString('utf8'))
  fields(index, ['schema', 'purpose', 'baseId', 'channel', 'sequence', 'expiresAt', 'rollout', 'target', 'fallback', 'revoked', 'note'])
  requireValue(index.schema === 1 && index.purpose === 'cicatavern.content' && index.baseId === baseId && index.channel === channel, '小修复不适用于此构建')
  requireValue(natural(index.sequence) && typeof index.expiresAt === 'string' && Number.isFinite(Date.parse(index.expiresAt)) && plain(index.note, 240))
  fields(index.rollout, ['seed', 'percent'])
  const { seed, percent } = index.rollout
  requireValue(identifier(seed) && Number.isInteger(percent) && percent >= 0 && percent <= 100)
  requireValue(Array.isArray(index.revoked) && index.revoked.every(digest))
  for (const ref of [index.target, index.fallback]) {
    if (ref === null) continue
    fields(ref, ['revision', 'bytes', 'sha256'])
    requireValue(natural(ref.revision) && natural(ref.bytes) && ref.bytes <= MAX_PACKAGE && digest(ref.sha256) && !index.revoked.includes(ref.sha256))
  }
  requireValue(!index.fallback || index.target?.revision > index.fallback.revision)
  return { index, id: hash(bytes), receipt: envelope.toString('base64') }
}

export function chooseFeed(feeds, prior, now) {
  const latest = feeds.reduce((a, b) => a.index.sequence >= b.index.sequence ? a : b)
  const { index, id } = latest
  requireValue(!prior || index.sequence >= prior.index.sequence, '更新源的序号过旧')
  for (const other of prior ? [...feeds, prior] : feeds) {
    requireValue(index.sequence !== other.index.sequence || id === other.id, '同序号的小修复记录不一致')
    requireValue(other.index.revoked.every(key => index.revoked.includes(key)), '更新源丢失了撤回记录')
  }
  const ttl = Date.parse(index.expiresAt) - now
  requireValue(ttl > 0 && ttl <= 31 * 86400000, '小修复索引已过期或系统时间异常')
  return latest
}

export function selectTarget(index, installation) {
  const slot = parseInt(hash(installation + ':' + index.rollout.seed).slice(0, 8), 16) / 0x100000000
  return slot * 100 < index.rollout.percent ? index.target : index.fallback
}

// @ts-check
// The .cicaext file (plans/86 第 3.2 节): a zip with manifest.json, the code and what it uses. Read and checked here, by the
// server when one is installed (extensions.mjs) and by the creator kit's check and pack (scripts/creator-kit-cli.mjs).
// Only what would really go wrong is refused: a path out of the folder, too much unpacked, a manifest nothing can run by.
// The code is not looked through here: what the workshop looks for is workshop/extension-scan.mjs.
import { createHash } from 'node:crypto'
import { inflateRaw, inflateRawSync } from 'node:zlib'
import { promisify } from 'node:util'
import { httpError } from './store.mjs'
import { msg } from './i18n.mjs'
import { zipData, zipEntries } from '../web/shared/zip.js'
import { cleanAccess, cleanHosts } from '../web/shared/extension-access.js'

export const EXTENSION_FORMAT = 'cicatavern-extension'
export const EXTENSION_VERSION = 1
// Told apart by folder: lower case, so two ids are never one folder on Windows; never one of its device names.
export const ID = /^(?!(?:con|prn|aux|nul|com\d|lpt\d)$)[a-z0-9][a-z0-9-]{1,63}$/
export const SEGMENT = /^(?!\.{1,2}$)[^\\/:*?"<>|\0-\x1f]{0,179}[^\\/:*?"<>|\0-\x1f. ]$/
// A zip that says it is small and is not: this app's page would never use so much.
const MAX_BYTES = 100 * 1024 * 1024
const MAX_FILES = 5000
const inflate = promisify(inflateRaw)
const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value)
export const refused = (code, message, status = 400) => Object.assign(httpError(status, message), { apiCode: code })
/** Where the source is: an https address, or ''. */
export const sourceOf = value => {
  const text = typeof value === 'string' ? value.trim() : ''
  return text.length <= 300 && /^https:\/\/[^\s"'<>\\]+$/i.test(text) ? text : ''
}
const words = (value, most) => (typeof value === 'string' ? value.trim().slice(0, most) : '')
export const versionOf = value => /^v?(\d+(?:\.\d+){0,2})/.exec(String(value ?? '').trim())?.[1] ?? ''
/** 4.1 → 4.1.0, so versions written short compare. */
export const whole = version => (version ? [...version.split('.'), '0', '0'].slice(0, 3).join('.') : '')
export const majorOf = version => (versionOf(version) ? Number(versionOf(version).split('.')[0]) : 0)

/** A version's own fingerprint: its files' names and bytes. Short: the error log blacks out 40 characters of hex or more. */
export function printOf(files) {
  const hash = createHash('sha256')
  for (const { name, data } of [...files].sort((a, b) => (a.name < b.name ? -1 : 1))) hash.update(JSON.stringify([name, data.length])).update(data)
  return hash.digest('hex').slice(0, 16)
}

/** The manifest as a record keeps it; throws, in the author's words, on what cannot run. `has(name)`: a file of the package. */
export function readManifest(json, /** @type {(name: string) => boolean} */ has = () => true) {
  if (!isRecord(json) || json.format !== EXTENSION_FORMAT) throw refused('not-extension', msg`这不是扩展文件：里面没有 manifest.json，或者它不是扩展的`)
  if (!(json.version <= EXTENSION_VERSION)) throw refused('newer', msg`这个扩展是给更新版本的 CicaTavern 做的，先更新应用`)
  if (typeof json.id !== 'string' || !ID.test(json.id)) throw refused('not-extension', msg`manifest.json 的 id 要用小写英文字母、数字和连字符，2 到 64 个字`)
  const name = words(json.name, 60)
  if (!name) throw refused('not-extension', msg`manifest.json 里缺 name`)
  const file = value => String(value ?? '').replace(/^\.?\//, '')
  const main = file(json.main ?? 'index.js')
  if (!/\.m?js$/i.test(main) || !has(main)) throw refused('not-extension', msg`文件里没有 manifest.json 的 main 写的 ${main}`)
  const style = file(json.style)
  if (style && (!/\.css$/i.test(style) || !has(style))) throw refused('not-extension', msg`文件里没有 manifest.json 的 style 写的 ${style}`)
  return {
    id: json.id, name, about: words(json.about, 2000), release: words(json.release, 30) || '1.0.0', main, style,
    app: { min: versionOf(json.app?.min), tested: versionOf(json.app?.tested) },
    // What its author says it uses (shared/extension-access.js); access null: nothing said. An app before 4.0.1 reads none of these.
    access: cleanAccess(json.access), hosts: cleanHosts(json.hosts), source: sourceOf(json.source),
  }
}

const tooBig = () => refused('too-big', msg`这个扩展解开后太大（最多 ${MAX_BYTES / 1024 / 1024} MB、${MAX_FILES} 个文件）`)
/** The files a .cicaext lists, by their names in the extension's folder: their paths and what they say they weigh checked. */
function entriesOf(buffer) {
  let entries
  try {
    entries = zipEntries(buffer)
  } catch {
    throw refused('not-extension', msg`这不是扩展文件：它不是 zip`)
  }
  // The junk systems put in a zip is no file of the extension's.
  entries = entries.filter(entry => !/(^|\/)(__MACOSX\/|\.DS_Store$|Thumbs\.db$|desktop\.ini$)/i.test(entry.name))
  // Zipped with its folder: everything under the one that has the manifest.
  const manifestEntry = entries.find(entry => entry.name === 'manifest.json') ?? entries.find(entry => /^[^/]+\/manifest\.json$/.test(entry.name))
  if (!manifestEntry) throw refused('not-extension', msg`这不是扩展文件：里面没有 manifest.json，或者它不是扩展的`)
  const top = manifestEntry.name.slice(0, -'manifest.json'.length)
  entries = entries.filter(entry => entry.name.startsWith(top)).map(entry => ({ ...entry, name: entry.name.slice(top.length) }))
  for (const { name } of entries) {
    if (!name.split('/').every(part => SEGMENT.test(part))) throw refused('bad-path', msg`这个文件不能装：里面有一个不能用的路径「${name.slice(0, 80)}」`)
  }
  if (entries.length > MAX_FILES || entries.reduce((sum, entry) => sum + entry.size, 0) > MAX_BYTES) throw tooBig()
  const seen = new Set()
  return entries.filter(({ name }) => {
    // Two names Windows would write to one file: the first is the file.
    const same = seen.has(name.toLowerCase())
    seen.add(name.toLowerCase())
    return !same
  })
}
const unread = (error, name) => (error.code === 'ERR_BUFFER_TOO_LARGE' ? tooBig() : refused('not-extension', msg`读不了「${name}」，文件可能没有传完整`))
function packageOf(files) {
  const bytes = files.reduce((sum, { data }) => sum + data.length, 0)
  if (bytes > MAX_BYTES) throw tooBig()
  let json
  try {
    json = JSON.parse(files.find(file => file.name === 'manifest.json').data.toString('utf8').replace(/^\uFEFF/, ''))
  } catch {
    throw refused('not-extension', msg`manifest.json 不是有效的 JSON`)
  }
  const names = new Set(files.map(file => file.name))
  return { manifest: readManifest(json, name => names.has(name)), files, print: printOf(files), bytes }
}

/** A .cicaext's files and manifest → { manifest, files: [{ name, data }], print, bytes }. */
export async function readPackage(buffer) {
  const files = []
  let left = MAX_BYTES
  for (const entry of entriesOf(buffer)) {
    let data
    try {
      data = Buffer.from(await zipData(buffer, entry, raw => inflate(raw, { maxOutputLength: Math.max(1, left) })))
    } catch (error) {
      throw unread(error, entry.name)
    }
    left -= data.length
    if (left < 0) throw tooBig()
    files.push({ name: entry.name, data })
  }
  return packageOf(files)
}
/** The same at once, for the tools that make a source (scripts/workshop-source.mjs). */
export function readPackageSync(buffer) {
  const files = []
  let left = MAX_BYTES
  for (const entry of entriesOf(buffer)) {
    let data
    try {
      if (entry.encrypted || ![0, 8].includes(entry.method)) throw new Error('cannot be read')
      const start = entry.offset + 30 + buffer.readUInt16LE(entry.offset + 26) + buffer.readUInt16LE(entry.offset + 28)
      const raw = buffer.subarray(start, start + entry.compressed)
      data = entry.method === 0 ? Buffer.from(raw) : inflateRawSync(raw, { maxOutputLength: Math.max(1, left) })
    } catch (error) {
      throw unread(error, entry.name)
    }
    left -= data.length
    if (left < 0) throw tooBig()
    files.push({ name: entry.name, data })
  }
  return packageOf(files)
}

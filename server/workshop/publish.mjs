// 工坊 M3 (plans/19 第六节 3, 第七节 1): 发布到工坊. A card or a content pack of the player's made into a 投稿: its file
// (the card's PNG as 导出角色卡 writes it, a 文件包 when pictures go along, a pack's JSON as its window exports it),
// pictures, the 投稿单 that lists them with their SHA-256, and the author key's signature over the 投稿单. Sent to the
// backend in pieces, or saved as one file to hand in by other means when the backend cannot be reached.
// The program's 检查这张卡 runs first (free, no model): an error stops it.
// What was published is kept in workshop/published.json, so the next 发布 of the same card is a new version of it.
import { createHash } from 'node:crypto'
import path from 'node:path'
import { readJsonFile, writeJson, httpError } from '../store.mjs'
import { msg } from '../i18n.mjs'
import { appVersion } from '../edition.mjs'
import { zipParts, crcOf } from '../update/zip.mjs'
import { inflateRawSync } from 'node:zlib'
import { zipData as rawZipData, zipEntries } from '../../web/shared/zip.js'
import { parseVersion, compareVersions } from '../update/release.mjs'
import { ABYSS_OPEN, MAX_FILE, MAX_PACK_FILE, OFFICIAL_MAX_PACK_FILE, RATINGS, TYPES, ZONES, sha256, zoneMatchesRating } from './format.mjs'
import { scanCard } from './scan.mjs'
import { parseCardFile } from '../cards.mjs'
import { cleanScripts } from '../regex.mjs'
import { PACK_MANIFEST } from '../card-pack.mjs'
import { cleanPluginFile, scanPlugin } from '../plugins.mjs'
import { checkItemFile } from './checks.mjs'
import { zipProblem, zipSource } from './zip-source.mjs'

export const SUBMISSION_FORMAT = 'cicatavern-submission'
export const WITHDRAWAL_FORMAT = 'cicatavern-withdrawal'
/** The 成人投稿说明's version an 18+ 投稿 says it ticked (plans/19 第十四节). */
export const ADULT_PLEDGE = '2026-12-7'
export { MAX_PACK_FILE }
export const FILES_LIST = 'files.json'
// What the 发布 page's form may hold (itemOf keeps to it; the 创作者工具包's spec/item.md states it: workshop/fields.mjs).
export const ITEM_LIMITS = Object.freeze({ slug: 48, name: 80, summary: 200, description: 2000, tags: 8, tagLength: 20, ratingWhy: 6, ratingWhyLength: 20, source: 80, scriptsWhy: 300, changes: 600 })
// A file out of a zip, stored or deflated (an uploaded pack may have been zipped again by hand), at most 200 MB.
const zipData = (zip, entry) => rawZipData(zip, entry, bytes => inflateRawSync(bytes, { maxOutputLength: 200 * 1024 * 1024 }))
const SLUG = /^[a-z0-9][a-z0-9-]{0,47}$/
export const MAX_PREVIEWS = 6
const MAX_PICTURE = 2 * 1024 * 1024

const str = (value, max) => (typeof value === 'string' ? value.trim().slice(0, max) : '')
const strings = (value, most, each) => (Array.isArray(value) ? value.map(v => str(v, each)).filter(Boolean).slice(0, most) : [])

/** A picture the page made (a data URL of webp, png or jpeg) → { ext, bytes }, or null. */
export function pictureOf(dataUrl) {
  const m = /^data:image\/(webp|png|jpeg);base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl ?? ''))
  if (!m) return null
  const bytes = Buffer.from(m[2], 'base64')
  return bytes.length && bytes.length <= MAX_PICTURE ? { ext: m[1] === 'jpeg' ? 'jpg' : m[1], bytes } : null
}

/**
 * A card pack zip (card-pack.mjs) made into a 文件包: the same zip with files.json beside the rest, every file's path,
 * size and SHA-256 (第六节 2). → Buffer.
 */
export async function toCicapack(zip) {
  const entries = zipEntries(zip)
  const files = []
  for (const entry of entries) {
    if (entry.name.endsWith('/') || entry.name === FILES_LIST) continue
    const data = Buffer.from(await zipData(zip, entry))
    files.push({ name: entry.name, data })
  }
  const list = files.map(file => ({ path: file.name, size: file.data.length, sha256: sha256(file.data) }))
  const when = new Date()
  const all = [...files, { name: FILES_LIST, data: Buffer.from(JSON.stringify({ format: 'cicatavern-pack-files', version: 1, files: list }, null, 1)) }]
  const parts = zipParts(all.map(file => ({ ...file, when, crc: crcOf(file.data) })))
  return Buffer.concat(parts.parts)
}

/** The card inside a 文件包 (card.png or card.json, as card-pack.mjs writes it) → its file, or null. Synchronous. */
export function cardFileOfPack(zip) {
  const entries = zipEntries(zip, { strict: true })
  // The card the import takes (card-pack.mjs read): the one the manifest names; card.png when it names none.
  const manifest = packManifestOf(zip, entries)
  const names = manifest ? [manifest.card === 'card.json' ? 'card.json' : 'card.png'] : ['card.png', 'card.json']
  for (const name of names) {
    const data = storedData(zip, entries.find(one => one.name === name))
    if (data) return { name, data }
  }
  return null
}

function storedData(zip, entry, max = 200 * 1024 * 1024) {
  if (!entry || entry.encrypted) return null
  const start = entry.offset + 30 + zip.readUInt16LE(entry.offset + 26) + zip.readUInt16LE(entry.offset + 28)
  const stored = zip.subarray(start, start + entry.compressed)
  const data = entry.method === 0 ? stored : entry.method === 8 ? inflateRawSync(stored, { maxOutputLength: max }) : null
  return data ? Buffer.from(data) : null
}

/** A 文件包's manifest (card-pack.mjs PACK_MANIFEST), or null. Synchronous. */
export function packManifestOf(zip, entries = zipEntries(zip, { strict: true })) {
  try {
    const data = storedData(zip, entries.find(one => one.name === PACK_MANIFEST), 8 * 1024 * 1024)
    const json = data ? JSON.parse(data.toString('utf8')) : null
    return json && typeof json === 'object' ? json : null
  } catch {
    return null
  }
}

/**
 * The code a 文件包 brings, as card JSON to scan (scan.mjs): its card read as 导入 reads it (throws when it cannot be),
 * with the regex of every 正则集 it carries (card-pack.mjs restore attaches them to the card) among the card's regex.
 * The app's install reads a pack the same way (http.mjs packCardJson). Synchronous, for the source and review tools.
 */
export function packCodeRaw(zip) {
  const inner = cardFileOfPack(zip)
  if (!inner) throw httpError(400, msg`文件包里没有角色卡`)
  return withPackRegex(parseCardFile(inner.name, inner.data).raw, packManifestOf(zip)?.regexSets)
}

/** `raw` (a copy) with the scripts of `sets` (a pack manifest's regexSets) among its regex. */
export function withPackRegex(raw, sets) {
  const brought = (Array.isArray(sets) ? sets : []).flatMap(set => cleanScripts(set?.scripts))
  if (!brought.length) return raw
  const copy = structuredClone(raw)
  const data = copy.data && typeof copy.data === 'object' ? copy.data : copy
  data.extensions = data.extensions && typeof data.extensions === 'object' ? data.extensions : {}
  data.extensions.regex_scripts = [...(Array.isArray(data.extensions.regex_scripts) ? data.extensions.regex_scripts : []), ...brought]
  return copy
}

/**
 * A 文件包 checked before anything in it is used: files.json lists every file, nothing else is there, no path goes up
 * or out, sizes and hashes hold, and it unpacks to at most twice the most a pack may weigh. → `input`, or throws.
 * @param input - its bytes, or a DiskFile (one the workshop downloaded: read entry by entry, each hashed as a stream).
 * @param max - the most a pack may weigh where it comes from (format.mjs maxFileOf).
 */
export async function checkCicapack(input, max = MAX_PACK_FILE) {
  let zip
  try {
    zip = await zipSource(input)
  } catch (error) {
    throw httpError(400, zipProblem(error, msg`文件包读不出来`))
  }
  try {
    const listEntry = zip.entries.find(entry => entry.name === FILES_LIST)
    if (!listEntry || listEntry.size > 4 * 1024 * 1024) throw httpError(400, msg`文件包里没有文件清单`)
    let list
    try {
      list = JSON.parse((await zip.read(listEntry, 4 * 1024 * 1024)).toString('utf8'))
    } catch {
      throw httpError(400, msg`文件包的文件清单读不懂`)
    }
    const listed = new Map((Array.isArray(list?.files) ? list.files : []).map(file => [String(file?.path ?? ''), file]))
    let total = 0
    for (const entry of zip.entries) {
      if (entry.name === FILES_LIST || entry.name.endsWith('/')) continue
      const name = entry.name
      if (name.startsWith('/') || name.includes('\\') || name.split('/').some(part => part === '..' || part === '.' || !part)) throw httpError(400, msg`文件包里有不安全的路径：${name.slice(0, 80)}`)
      const file = listed.get(name)
      if (!file) throw httpError(400, msg`文件包里有清单没写的文件：${name.slice(0, 80)}`)
      total += entry.size
      if (total > max * 2) throw httpError(400, msg`文件包解开后太大`)
      const print = entry.size === file.size ? await zip.sha256(entry).catch(() => null) : null
      if (print !== file.sha256) throw httpError(400, msg`文件包里的 ${name.slice(0, 80)} 对不上清单`)
      listed.delete(name)
    }
    if (listed.size) throw httpError(400, msg`文件包少了清单里的文件`)
    return input
  } finally {
    await zip.close()
  }
}

/** The card inside a 文件包 as cardFileOfPack finds it, from its bytes or a DiskFile (only that entry read). */
export async function cardFileOfPackFile(input) {
  const zip = await zipSource(input)
  try {
    const entryOf = name => zip.entries.find(one => one.name === name)
    let manifest = null
    try {
      const entry = entryOf(PACK_MANIFEST)
      manifest = entry ? JSON.parse((await zip.read(entry, 8 * 1024 * 1024)).toString('utf8')) : null
    } catch {
      manifest = null
    }
    const names = manifest && typeof manifest === 'object' ? [manifest.card === 'card.json' ? 'card.json' : 'card.png'] : ['card.png', 'card.json']
    for (const name of names) {
      const entry = entryOf(name)
      const data = entry ? await zip.read(entry, 200 * 1024 * 1024).catch(() => null) : null
      if (data) return { name, data }
    }
    return null
  } finally {
    await zip.close()
  }
}

/**
 * @param fileOf - (type, localId, { parts }) → { name, data, raw? } the item's main file (http.mjs: the card's PNG or
 *   its pack, the preset / worldbook / 正则集 / 文风 as their windows export them).
 * @param checkOf - (cardId) → the program's 检查这张卡 findings (no model).
 */
export function createPublisher({ root, author, backend, fileOf, checkOf, labelOf, now = () => Date.now(), abyssOpen = ABYSS_OPEN }) {
  const publishedFile = path.join(root, 'workshop', 'published.json')
  const readPublished = async () => ({ items: {}, ...(await readJsonFile(publishedFile, {})) })
  const recordOf = async (type, localId) => Object.values((await readPublished()).items).find(one => one.type === type && one.localId === localId) ?? null

  /** What the wizard starts from: what was published of this before (its id, the next version), the checks, the code. */
  async function prepare({ type, localId }) {
    if (!TYPES.includes(type)) throw httpError(400, msg`不认识的类型`)
    const before = await recordOf(type, localId)
    const label = await labelOf(type, localId)
    const findings = type === 'card' ? await checkOf(localId) : []
    const file = await fileOf(type, localId, { parts: [] })
    // A card's code, or (做成 mod) the code the mod brings, or a plugin's.
    const scripts = codeOf(type, file)
    const draft = type === 'mod' ? file.draft : null
    const status = await backend.status()
    const key = await author.status()
    return {
      type,
      localId,
      label,
      before: before ? { itemId: before.itemId, version: before.version, name: before.name, info: before.info ?? null } : null,
      nextVersion: before ? bump(before.version) : '1.0.0',
      handle: status.identity?.handle ?? '',
      // The 分区 page greys 深渊区 out while it is not open.
      abyssOpen,
      loggedIn: status.loggedIn,
      key,
      errors: findings.filter(item => item.level === 'error').map(item => ({ title: item.title, why: item.why })),
      warnings: findings.filter(item => item.level === 'warn').map(item => ({ title: item.title, why: item.why })),
      scripts,
      size: file.data.length,
      // 做成 mod: the card it is for, and every change it found (the page lets the author leave some out).
      ...(draft ? { mod: { for: draft.record, changes: draft.changes, notes: draft.notes } } : {}),
    }
  }

  /** What the code going out can do: a card's or a mod's (its SillyTavern JSON), a plugin's (its file). */
  function codeOf(type, file) {
    if (type === 'plugin') {
      const plugin = file.plugin ? cleanPluginFile(file.plugin) : null
      return plugin ? scanPlugin(plugin) : null
    }
    return (type === 'card' || type === 'mod') && file.raw ? scanCard(file.raw) : null
  }

  const bump = version => {
    const v = parseVersion(version)
    return v ? `${v[0]}.${v[1]}.${v[2] + 1}` : '1.0.0'
  }

  /** The page's form → the 投稿单's item, cleaned; throws in words on what is missing. */
  function itemOf(info, handle, type, forCard = null) {
    const L = ITEM_LIMITS
    const slug = str(info.slug, L.slug).toLowerCase()
    if (!SLUG.test(slug)) throw httpError(400, msg`条目名只能用小写字母、数字和连字符`)
    if (!handle) throw httpError(400, msg`先设好作者短名`)
    const version = str(info.version, 40)
    if (!parseVersion(version)) throw httpError(400, msg`版本号要写成 1.0.0 这样`)
    const rating = str(info.rating, 4)
    if (!RATINGS.includes(rating)) throw httpError(400, msg`分级必须选一个`)
    const zone = info.zone
    if (!ZONES.includes(zone)) throw httpError(400, msg`分区必须选一个`)
    if (zone === 'abyss' && !abyssOpen) throw httpError(400, msg`深渊区暂未开放`)
    if (!zoneMatchesRating(zone, rating)) throw httpError(400, msg`分区与分级不匹配`)
    const name = str(info.name, L.name)
    if (!name) throw httpError(400, msg`名字不能空`)
    const summary = str(info.summary, L.summary)
    if (!summary) throw httpError(400, msg`写一句话简介`)
    const terms = info.terms ?? {}
    if (!['repost', 'remix', 'credit'].every(key => typeof terms[key] === 'boolean')) throw httpError(400, msg`许可的三项都要勾选`)
    const source = str(terms.source, L.source)
    if (!source) throw httpError(400, msg`写明来源：原创、同人（原作名）或获授权转载`)
    return {
      id: `${handle}.${slug}`,
      type,
      name,
      summary,
      description: str(info.description, L.description),
      version,
      rating,
      zone,
      ratingWhy: strings(info.ratingWhy, L.ratingWhy, L.ratingWhyLength),
      tags: strings(info.tags, L.tags, L.tagLength),
      language: /^[a-z]{2,3}(-[A-Za-z]{2,4})?$/.test(str(info.language, 10)) ? info.language : 'zh',
      terms: { repost: terms.repost, remix: terms.remix, credit: terms.credit, source, basedOn: str(terms.basedOn, 81) || null },
      scriptsWhy: Object.fromEntries(Object.entries(info.scriptsWhy ?? {}).filter(([code, text]) => /^\w{1,20}$/.test(code) && str(text, L.scriptsWhy)).map(([code, text]) => [code, str(text, L.scriptsWhy)])),
      requiresItems: (Array.isArray(info.requiresItems) ? info.requiresItems : []).filter(dep => /^[a-z0-9-]+\.[a-z0-9-]+$/.test(str(dep?.id, 81))).slice(0, 20).map(dep => ({ id: dep.id, version: str(dep.version, 40) })),
      conflicts: strings(info.conflicts, 20, 81).filter(id => /^[a-z0-9-]+\.[a-z0-9-]+$/.test(id)),
      changes: str(info.changes, L.changes),
      // A card says whether others may make mods for it; a mod which card (from the card itself, not the page) and versions.
      ...(type === 'card' ? { mods: info.mods !== false } : {}),
      ...(type === 'mod' ? { for: { id: forCard.id, version: modRange(info.forVersion) } } : {}),
    }
  }

  /** The versions of its card a mod is for: ">=1.2.0" and the like, or '' for any. */
  function modRange(value) {
    const range = str(value, 40)
    if (range && !/^(>=|<=|>|<|=)?\s*v?\d+\.\d+\.\d+(-[0-9a-z.-]+)?$/i.test(range)) throw httpError(400, msg`适用版本要写成 >=1.0.0 这样`)
    return range
  }

  /**
   * The 投稿 put together: files, the 投稿单 (its exact bytes: the signature covers them) and the signature.
   * → { item, form (string), signature, files: [{ role, name, data }] }
   */
  async function build({ type, localId, info = {}, parts = [], leave = [], thumb, previews = [], pledge = {}, handle, exportOnly = false }) {
    const before = await recordOf(type, localId)
    const main = await fileOf(type, localId, { parts, leave: Array.isArray(leave) ? leave.map(String).slice(0, 5000) : [] })
    if (type === 'mod' && main.draft.empty) throw httpError(400, msg`这个 mod 是空的：和装的那一版比，没有留下任何改动`)
    const item = itemOf(info, handle, type, main.draft?.record)
    if (before && before.itemId !== item.id) throw httpError(400, msg`这个已经以「${before.itemId}」发布过，新版本要用同一个条目编号`)
    if (before && compareVersions(item.version, before.version) <= 0) throw httpError(400, msg`版本号要比上次发布的 ${before.version} 大`)
    if (type === 'card') {
      const errors = (await checkOf(localId)).filter(found => found.level === 'error')
      if (errors.length) throw httpError(400, msg`「检查这张卡」还有 ${errors.length} 个错误，先修好再发布`)
    }
    if (pledge.ownWork !== true) throw httpError(400, msg`先勾选发布声明`)
    if (item.rating === '18' && pledge.adult !== ADULT_PLEDGE) throw httpError(400, msg`18+ 的作品要先看完并勾选成人投稿说明`)
    // A 文件包 or mod: the backend takes up to MAX_PACK_FILE; a bigger one (up to what the official sources carry) is
    // handed to the owner as a file (只导出文件), who checks it the same way (scripts/workshop-review.mjs add).
    const packFile = /\.(cicapack|cicamod)$/.test(main.name)
    const max = packFile ? (exportOnly ? OFFICIAL_MAX_PACK_FILE : MAX_PACK_FILE) : MAX_FILE
    if (main.data.length > max) {
      throw httpError(413, packFile && !exportOnly && main.data.length <= OFFICIAL_MAX_PACK_FILE
        ? msg`文件超过 ${Math.round(MAX_PACK_FILE / 1048576)} MB，传不上工坊的服务器：用「只导出文件」做成投稿文件，交给站长`
        : msg`文件太大`)
    }
    // The file's own checks, the review's and the 创作者工具包's (checks.mjs): the first error stops it here, in the
    // app's words where it has its own (they say what to do in the app).
    const { findings } = await checkItemFile({ type, name: main.name, data: main.data, item, max, abyssOpen })
    const errors = findings.filter(found => found.level === 'error')
    const remote = errors.find(found => found.code === 'remote-code')
    if (remote) throw httpError(400, type === 'plugin' ? msg`插件里有从网上加载代码的部分，官方的工坊不收。把代码放进插件里，或者投到第三方源` : msg`卡里有从网上加载代码的脚本，官方的工坊不收。把代码放进卡里，或者投到第三方源`)
    const unexplained = errors.find(found => found.code === 'scripts-why-missing')
    if (unexplained) {
      const code = unexplained.where.replace(/^scriptsWhy\./, '')
      throw httpError(400, type === 'plugin' ? msg`插件会「${code}」，写一句为什么需要` : msg`卡的脚本会「${code}」，写一句为什么需要`)
    }
    // 检查这张卡's own: with what to do about it (its why), so the author need not run the check again.
    if (errors.length) throw httpError(400, errors[0].code === 'card-check-error' && errors[0].fix ? `${errors[0].message}（${errors[0].fix}）` : errors[0].message)
    const files = [{ role: 'main', name: `${item.id}-${item.version}${path.extname(main.name)}`, data: main.data }]
    const thumbPicture = pictureOf(thumb)
    if (thumbPicture) files.push({ role: 'thumb', name: `thumb.${thumbPicture.ext}`, data: thumbPicture.bytes })
    previews.map(pictureOf).filter(Boolean).slice(0, MAX_PREVIEWS).forEach((picture, i) => files.push({ role: 'preview', name: `preview-${i + 1}.${picture.ext}`, data: picture.bytes }))
    const key = await author.ensure()
    const form = JSON.stringify({
      format: SUBMISSION_FORMAT,
      version: 1,
      item,
      author: { publicKey: key.publicKey },
      pledge: { ownWork: true, adult: item.rating === '18' ? ADULT_PLEDGE : null, at: new Date(now()).toISOString() },
      builtWith: appVersion(),
      files: files.map(file => ({ role: file.role, name: file.name, size: file.data.length, sha256: sha256(file.data) })),
    }, null, 1)
    const signature = await author.sign(Buffer.from(form, 'utf8'))
    return { item, form, signature, files, info }
  }

  async function remember(type, localId, built, submission) {
    const all = await readPublished()
    all.items[built.item.id] = { itemId: built.item.id, type, localId, name: built.item.name, version: built.item.version, info: built.info, submission: submission ?? null, at: new Date(now()).toISOString() }
    await writeJson(publishedFile, all)
  }

  /** 提交: the key registered, the files sent in pieces, the 投稿 handed in. → the backend's submission. */
  async function submit(request) {
    const status = await backend.status()
    if (!status.loggedIn) throw httpError(401, msg`先登录`)
    const me = await backend.me()
    const handle = me.identity?.handle
    const key = await author.ensure()
    if (!me.identity?.keys?.includes(key.print)) await backend.registerKey(key.publicKey)
    const built = await build({ ...request, handle })
    const uploads = {}
    for (const file of built.files) uploads[file.name] = await backend.upload(file.name, file.data, createHash('sha256').update(file.data).digest('hex'))
    const answer = await backend.submit(built.form, built.signature, uploads, str(request.contact, 300) || undefined)
    await remember(request.type, request.localId, built, answer.submission?.id ?? null)
    return { submission: answer.submission, item: built.item }
  }

  /**
   * 只导出文件: the 投稿 as one zip (form.json, form.sig, the files) to hand in by other means; the review script reads it
   * as it reads the backend's. Needs no login: the handle is the one asked for.
   */
  async function exportFile(request) {
    const handle = str(request.handle, 32).toLowerCase()
    if (!/^[a-z0-9][a-z0-9-]{1,31}$/.test(handle)) throw httpError(400, msg`作者短名只能用小写字母、数字和连字符`)
    const built = await build({ ...request, handle, exportOnly: true })
    const when = new Date()
    const entries = [
      { name: 'form.json', data: Buffer.from(built.form, 'utf8') },
      { name: 'form.sig', data: Buffer.from(built.signature, 'utf8') },
      ...built.files.map(file => ({ name: `files/${file.name}`, data: file.data })),
    ].map(entry => ({ ...entry, when, crc: crcOf(entry.data) }))
    await remember(request.type, request.localId, built, null)
    return { name: `${built.item.id}-${built.item.version}.cicasubmit`, data: Buffer.concat(zipParts(entries).parts), item: built.item }
  }

  /** 撤回: a statement signed with the author key, handed to the backend; the next publishing marks the item 下架. */
  async function withdraw({ itemId, versions = null, reason = '' }) {
    const statement = JSON.stringify({ format: WITHDRAWAL_FORMAT, version: 1, itemId: str(itemId, 81), versions: Array.isArray(versions) && versions.length ? strings(versions, 20, 40) : null, reason: str(reason, 300), at: new Date(now()).toISOString() })
    const signature = await author.sign(Buffer.from(statement, 'utf8'))
    return backend.withdraw(statement, signature)
  }

  return { prepare, build, submit, exportFile, withdraw, published: readPublished }
}

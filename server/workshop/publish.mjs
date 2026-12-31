// 工坊 M3 (plans/19 第六节 3, 第七节 1): 发布到工坊. A card or a content pack of the player's made into a 投稿: its file
// (the card's PNG as 导出角色卡 writes it, a 文件包 when pictures go along, a pack's JSON as its window exports it),
// pictures, the 投稿单 that lists them with their SHA-256, and the author key's signature over the 投稿单. Sent to the
// backend in pieces, or saved as one file to hand in by other means when the backend cannot be reached.
// The program's 检查这张卡 runs first (free, no model): an error stops it.
// What was published is kept in workshop/published.json, so the next 发布 of the same card is a new version of it.
import { createHash } from 'node:crypto'
import path from 'node:path'
import { mkdir } from 'node:fs/promises'
import { readJsonFile, writeJson, httpError } from '../store.mjs'
import { msg, pageMsg } from '../i18n.mjs'
import { abilityWords, addedBy, upgradeDiff, wordsOf } from '../../web/shared/abilities.js'
import { appVersion } from '../edition.mjs'
import { zipParts, crcOf } from '../update/zip.mjs'
import { inflateRawSync } from 'node:zlib'
import { zipData as rawZipData, zipEntries } from '../../web/shared/zip.js'
import { parseVersion, compareVersions } from '../update/release.mjs'
import { ABYSS_OPEN, CREDITS, HANDLE, MAX_ABILITIES, MAX_FILE, MAX_PACK_FILE, MAX_PICTURE, MAX_PREVIEWS, RATINGS, TYPES, UPLOAD_MAX_PACK_FILE, ZONES, cleanCredits, sha256, zoneMatchesRating } from './format.mjs'
import { scanCard } from './scan.mjs'
import { baseName, parseCardFile } from '../cards.mjs'
import { cleanScripts } from '../regex.mjs'
import { PACK_MANIFEST } from '../card-pack.mjs'
import { abilityPlan, cleanPluginFile, pluginCapacity } from '../plugins.mjs'
import { pluginBase, versionIn } from '../../web/shared/file-kind.js'
import { checkItemFile } from './checks.mjs'
import { checkExtensionFile } from './extension-checks.mjs'
import { cleanAccess, cleanHosts, moreAccess } from '../../web/shared/extension-access.js'
import { zipProblem, zipSource } from './zip-source.mjs'

export const SUBMISSION_FORMAT = 'cicatavern-submission'
export const WITHDRAWAL_FORMAT = 'cicatavern-withdrawal'
/** The 成人投稿说明's version an 18+ 投稿 says it ticked (plans/19 第十四节). */
export const ADULT_PLEDGE = '2026-12-7'
export { MAX_PACK_FILE }
export const FILES_LIST = 'files.json'
// What the 发布 page's form may hold (itemOf keeps to it; the 创作者工具包's spec/item.md states it: workshop/fields.mjs).
export const ITEM_LIMITS = Object.freeze({ slug: 48, name: 80, summary: 200, description: 2000, tags: 8, tagLength: 20, ratingWhy: 6, ratingWhyLength: 20, source: 80, scriptsWhy: 300, accessNote: 600, changes: 600, credits: CREDITS.most, creditName: CREDITS.name, creditRole: CREDITS.role })

/**
 * 贡献者 as the page wrote them → the item's, or thrown in words on the first wrong one. A row left empty is no one; a
 * handle may be written with its @.
 */
export function creditsOf(value) {
  const rows = (Array.isArray(value) ? value : []).map(one => ({
    name: typeof one?.name === 'string' ? one.name.replace(/\s+/g, ' ').trim() : '',
    role: typeof one?.role === 'string' ? one.role.replace(/\s+/g, ' ').trim() : '',
    handle: typeof one?.handle === 'string' ? one.handle.trim().replace(/^@/, '') : '',
  })).filter(one => one.name || one.role || one.handle)
  if (rows.length > CREDITS.most) throw httpError(400, msg`贡献者最多 ${CREDITS.most} 位`)
  rows.forEach((one, i) => {
    if (!one.name) throw httpError(400, msg`第 ${i + 1} 位贡献者没写名字`)
    if (one.name.length > CREDITS.name) throw httpError(400, msg`第 ${i + 1} 位贡献者的名字最多 ${CREDITS.name} 个字`)
    if (one.role.length > CREDITS.role) throw httpError(400, msg`第 ${i + 1} 位贡献者做了什么最多写 ${CREDITS.role} 个字`)
    if (one.handle && !HANDLE.test(one.handle)) throw httpError(400, msg`第 ${i + 1} 位贡献者的工坊短名只能用小写字母、数字和连字符`)
  })
  return cleanCredits(rows)
}
// A file out of a zip, stored or deflated (an uploaded pack may have been zipped again by hand), at most 200 MB.
const zipData = (zip, entry) => rawZipData(zip, entry, bytes => inflateRawSync(bytes, { maxOutputLength: 200 * 1024 * 1024 }))
const SLUG = /^[a-z0-9][a-z0-9-]{0,47}$/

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
/**
 * Whether a 投稿's main file is too big to hand in: → what to say, or null. A 文件包 or mod: up to what the official
 * sources carry, online or as a file (只导出文件) alike (用户 2026-12-08); anything else: MAX_FILE.
 */
export function packSizeProblem(name, size) {
  const packFile = /\.(cicapack|cicamod)$/.test(String(name))
  if (size <= (packFile ? UPLOAD_MAX_PACK_FILE : MAX_FILE)) return null
  return packFile ? msg`文件超过 ${Math.round(UPLOAD_MAX_PACK_FILE / 1048576)} MB，官方工坊收不了：把图片、音乐压小一点再发` : msg`文件太大：${size} 字节，上限 ${MAX_FILE} 字节（20 MiB），超出 ${size - MAX_FILE} 字节`
}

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
/**
 * @param extensionItem - (manifest id) → the official item that id belongs to, or null.
 * @param listing - (itemId) → { version, scripts? } as an official source kept here lists it now, or null.
 * @param hintOf - (type, localId) → { version?, changes? } what the file it came from says of the version it is, or null.
 * @param existsOf - (type, localId) → whether that item is still on this device. A record whose item is gone (deleted,
 *   imported again under a new id) is an orphan: the item that takes its place may take its record over (relink).
 */
export function createPublisher({ root, author, backend, fileOf, checkOf, labelOf, existsOf = async () => true, cachedPictures = async () => null, listedInfo = async () => null, listing = async () => null, hintOf = async () => null, extensionItem = async () => null, now = () => Date.now(), abyssOpen = ABYSS_OPEN }) {
  const publishedFile = path.join(root, 'workshop', 'published.json')
  // The thumbnail and previews a 投稿 or 投稿文件 went with, kept by item (workshop/pictures/<id>.json, data URLs): the
  // next version starts with them (the user, 2026-12-08: a new version without its pictures chosen again had none).
  const picturesFile = itemId => path.join(root, 'workshop', 'pictures', `${String(itemId).replace(/[^\w.-]/g, '_')}.json`)
  async function keepPictures(itemId, { thumb, previews = [] }) {
    const kept = { thumb: pictureOf(thumb) ? thumb : null, previews: (Array.isArray(previews) ? previews : []).filter(one => pictureOf(one)).slice(0, MAX_PREVIEWS) }
    await mkdir(path.dirname(picturesFile(itemId)), { recursive: true })
    await writeJson(picturesFile(itemId), kept)
  }
  // The last version's pictures: kept here, else what a source read here has cached of it; `from` says which.
  async function lastPictures(itemId) {
    const kept = await readJsonFile(picturesFile(itemId), null)
    if (kept) return { thumb: kept.thumb ?? null, previews: kept.previews ?? [], from: 'here' }
    const cached = await cachedPictures(itemId).catch(() => null)
    return cached && (cached.thumb || cached.previews.length) ? { ...cached, from: 'source' } : null
  }
  const cleanParts = value => strings(value, 40, 20).filter(key => /^\w+$/.test(key))
  const readPublished = async () => ({ items: {}, ...(await readJsonFile(publishedFile, {})) })
  const recordOf = async (type, localId) => Object.values((await readPublished()).items).find(one => one.type === type && one.localId === localId) ?? null
  const sameName = (a, b) => String(a ?? '').trim().toLowerCase() === String(b ?? '').trim().toLowerCase()

  /**
   * The records of `type` this item could take over, for the 发布 page (the user, 2026-12-10: a card deleted and imported
   * again started over as a new work, its form empty and at 1.0.0). `others`: every record of that type but its own,
   * each with whether it is an orphan (its item gone from this device) or whose it is (`owner`); the 条目名 typed is
   * checked against them. `relink`: what to ask about at once: the orphans named as this item is, else the one orphan
   * when there is only one.
   */
  async function othersOf(type, localId, label) {
    const records = Object.values((await readPublished()).items).filter(one => one.type === type && one.localId !== localId)
    const others = await Promise.all(records.map(async one => {
      const orphan = !(await existsOf(type, one.localId).catch(() => true))
      const owner = orphan ? null : await labelOf(type, one.localId).catch(() => '')
      return { itemId: one.itemId, name: one.name, version: one.version, at: one.at ?? '', orphan, owner, localId: one.localId }
    }))
    const orphans = others.filter(one => one.orphan).sort((a, b) => String(b.at).localeCompare(String(a.at)))
    const named = orphans.filter(one => sameName(one.name, label))
    const relink = (named.length ? named : orphans.length === 1 ? orphans : []).map(({ itemId, name, version }) => ({ itemId, name, version }))
    // And those whose item is still here but goes by the same name apart from its version (plans/44 第二节 4: the new
    // version put in beside the old one): asked about too, unless the player said it is another work.
    const not = (await readPublished()).notSame?.[`${type}|${localId}`] ?? []
    const base = baseOf(type, label)
    const same = others.filter(one => !one.orphan && !not.includes(one.itemId) && base && [one.owner, one.name].some(name => baseOf(type, name) === base))
      .sort((a, b) => String(b.at).localeCompare(String(a.at))).map(({ itemId, name, version, owner, localId: id }) => ({ itemId, name, version, owner: owner || name, localId: id }))
    return { others: others.map(({ at: _at, localId: _id, ...one }) => one), relink, same }
  }
  const baseOf = (type, name) => (type === 'plugin' ? pluginBase(name) : baseName(name).toLowerCase())

  /** 「不是，当新作品」: not asked again whether this is a new version of those. */
  async function notSame({ type, localId, itemIds = [] }) {
    if (!TYPES.includes(type) || !localId) throw httpError(400, msg`不认识的类型`)
    const all = await readPublished()
    const key = `${type}|${localId}`
    all.notSame = { ...(all.notSame ?? {}), [key]: [...new Set([...(all.notSame?.[key] ?? []), ...strings(itemIds, 50, 81)])] }
    await writeJson(publishedFile, all)
    return { ok: true }
  }

  /** The record of an item published from here, or made from the account's own 投稿 of it (relink); null for neither. */
  const recordFor = async itemId => (await readPublished()).items[itemId] ?? (await recordFromAccount(itemId))

  /**
   * 接上: the record `itemId` made this item's (`localId`), so its next 发布 is that work's next version. Only a record of
   * the same type, onto an item here that has none of its own; one whose item is still here only when asked to move it
   * (`move`, the page asked twice). → { itemId, from }.
   * No record on this device (another computer, the app installed anew): made from the account's own 投稿 of it at the
   * backend, so only the author's, with its newest version and the 信息 a source read here lists.
   */
  async function relink({ type, localId, itemId, move = false }) {
    if (!TYPES.includes(type)) throw httpError(400, msg`不认识的类型`)
    const all = await readPublished()
    const record = all.items[itemId] ?? (await recordFromAccount(itemId))
    if (!record) throw httpError(404, msg`这台设备上没有「${String(itemId).slice(0, 81)}」的发布记录`)
    if (record.type !== type) throw httpError(400, msg`「${itemId}」发布的不是这一类东西，接不上`)
    if (record.localId === localId) return { itemId, from: localId }
    if (!localId || !(await existsOf(type, localId))) throw httpError(404, msg`要接上的东西不在这台设备上`)
    const own = Object.values(all.items).find(one => one.type === type && one.localId === localId)
    if (own) throw httpError(409, msg`这个已经有自己的发布记录（「${own.itemId}」），不能再接上另一个`)
    if (move !== true && record.localId && (await existsOf(type, record.localId))) throw httpError(409, msg`「${itemId}」原来的东西还在这台设备上：要挪过来得先确认`)
    const from = record.localId
    all.items[itemId] = { ...record, localId }
    await writeJson(publishedFile, all)
    return { itemId, from }
  }

  async function recordFromAccount(itemId) {
    if (!(await backend.status()).loggedIn) return null
    const mine = ((await backend.submissions()).submissions ?? []).filter(one => one.itemId === itemId && TYPES.includes(one.type)).sort((a, b) => compareVersions(b.version, a.version))
    if (!mine.length) return null
    const { type, name, version, id, at } = mine[0]
    return { itemId, type, localId: '', name, version, info: await listedInfo(itemId).catch(() => null), submission: id, at }
  }

  /** 我的发布: each record with whether its item is gone from this device (`missing`: 选一个接着发…). */
  async function publishedHere() {
    const all = await readPublished()
    const items = {}
    for (const [id, one] of Object.entries(all.items)) items[id] = { ...one, missing: !(await existsOf(one.type, one.localId).catch(() => true)) }
    return { ...all, items }
  }

  /** What the wizard starts from: what was published of this before (its id, the next version), the checks, the code. */
  /**
   * The 简介 and 详细介绍 the item has online ({ summary, description }), where they are not what its author last filled in
   * here: put right by a review, or handed in from another device. null when they are the same, or the last version sent
   * from here is not online yet (what is listed is older than what was filled in then).
   */
  async function onlineIntro(before, online) {
    if (!before.info || !online?.version || compareVersions(online.version, before.version) < 0) return null
    const listed = await listedInfo(before.itemId).catch(() => null)
    if (!listed?.summary) return null
    const words = value => String(value ?? '').replace(/\r\n?/g, '\n').trim()
    const intro = { summary: words(listed.summary), description: words(listed.description) }
    return intro.summary === words(before.info.summary) && intro.description === words(before.info.description) ? null : intro
  }

  async function prepare({ type, localId }) {
    if (!TYPES.includes(type)) throw httpError(400, msg`不认识的类型`)
    const before = await recordOf(type, localId)
    const label = await labelOf(type, localId)
    const { others, relink, same } = before ? { others: [], relink: [], same: [] } : await othersOf(type, localId, label)
    const findings = type === 'card' ? await checkOf(localId) : []
    const file = await fileOf(type, localId, { parts: [] })
    // A card's code, or (做成 mod) the code the mod brings, or a plugin's.
    const scripts = codeOf(type, file)
    // Not dead after codeOf (whose cleanPluginFile throws past a limit in UTF-16 units): the file's 20 MiB is bytes,
    // counted only here, and a plugin within every unit limit can be past it (text of three bytes a unit).
    const capacity = type === 'plugin' && file.plugin ? pluginCapacity(file.plugin, file.data.length) : null
    for (const title of capacity?.errors ?? []) findings.push({ level: 'error', title })
    const draft = type === 'mod' ? file.draft : null
    const status = await backend.status()
    const key = await author.status()
    const online = before ? await listing(before.itemId).catch(() => null) : null
    const extension = type === 'extension' ? await prepareExtension({ file, localId, before, handle: status.identity?.handle ?? '' }) : null
    if (extension) findings.push(...extension.findings)
    const hint = await hintOf(type, localId).catch(() => null)
    // What the code can do now that the last version could not: by what was kept of it, else as it is listed.
    const was = before ? before.scripts ?? online?.scripts ?? null : null
    return {
      type,
      localId,
      label,
      before: before ? { itemId: before.itemId, version: before.version, name: before.name, info: before.info ?? null, parts: Array.isArray(before.parts) ? before.parts : null, online: online?.version ?? null, intro: await onlineIntro(before, online) } : null,
      // Its thumbnail and previews to start the new version with (沿用上一版), to change or take away.
      lastPictures: before ? await lastPictures(before.itemId) : null,
      // The file's own word, or the one in its name, when it is above the last; else the last one's and one more.
      nextVersion: extension ? extension.release : before ? [hint?.version, versionIn(label)].find(version => parseVersion(version) && compareVersions(version, before.version) > 0) ?? bump(before.version) : '1.0.0',
      // 改了什么 as the file says it, when it is this new version's (said of one already out, it is an old story).
      changes: before && hint?.changes && (hint.version ? compareVersions(hint.version, before.version) > 0 : hint.changes !== before.info?.changes) ? hint.changes : '',
      more: was && scripts ? addedBy(upgradeDiff(was, scripts)) : null,
      // Not published from here before: published records it may be the next version of (othersOf).
      relink,
      same,
      others,
      handle: status.identity?.handle ?? '',
      // The 分区 page greys 深渊区 out while it is not open.
      abyssOpen,
      loggedIn: status.loggedIn,
      key,
      errors: findings.filter(item => item.level === 'error').map(item => ({ title: item.title, why: item.why })),
      warnings: findings.filter(item => item.level === 'warn').map(item => ({ title: item.title, why: item.why })),
      scripts,
      ...(capacity ? { capacity } : {}),
      ...(extension ? { extension: extension.view } : {}),
      size: file.data.length,
      // 做成 mod: the card it is for, and every change it found (the page lets the author leave some out).
      ...(draft ? { mod: { for: draft.record, changes: draft.changes, notes: draft.notes } } : {}),
    }
  }

  /**
   * An extension, for the window: what its author says it uses, what the program found that is not said (with where), and
   * what stops it. What is said can be put right in the window (build writes it into the file); the rest is the file's.
   */
  async function prepareExtension({ file, localId, before, handle }) {
    const { findings, extension: manifest, scan } = await checkExtensionFile({ name: file.name, data: file.data, item: { version: '' } })
    if (!manifest) return { findings: findings.map(one => ({ level: 'error', title: one.message, why: one.fix })), release: '', view: null }
    const said = ['extension-access', 'extension-access-local', 'extension-use-unsaid', 'extension-host-unsaid', 'extension-unseen', 'extension-code']
    const out = findings.filter(one => !said.includes(one.code) && one.level !== 'info').map(one => ({ level: one.level, title: one.message, why: one.fix }))
    const { release } = manifest
    if (!parseVersion(release)) out.push({ level: 'error', title: msg`manifest.json 的 release 是「${release}」`, why: msg`要写成 1.0.0 这样，作品的版本就是它` })
    else if (before && compareVersions(release, before.version) <= 0) out.push({ level: 'error', title: msg`manifest.json 的 release 是 ${release}，上次发布的是 ${before.version}`, why: msg`把 release 改大，再选一次文件` })
    const owner = await extensionItem(localId)
    if (owner && (before ? owner !== before.itemId : !handle || !owner.startsWith(`${handle}.`))) out.push({ level: 'error', title: msg`扩展编号「${localId}」已经是工坊里另一个作品的`, why: msg`在 manifest.json 里换一个 id：一个编号只能属于一个作品` })
    // What was written in the window for the last version and not put into the file since.
    const last = before?.info ?? {}
    const access = cleanAccess({ ...(cleanAccess(last.access) ?? {}), ...(manifest.access ?? {}) }) ?? {}
    const hosts = manifest.hosts.length ? manifest.hosts : manifest.access ? [] : cleanHosts(last.hosts)
    const places = list => list.slice(0, 20).map(({ file: name, line }) => `${name}:${line}`)
    const now = { access: manifest.access === null ? access : manifest.access, hosts }
    return {
      findings: out,
      release,
      view: {
        id: manifest.id, access: now.access, hosts, reasons: access, tested: manifest.app.tested, source: manifest.source, lines: scan.lines, files: scan.files,
        found: {
          ...Object.fromEntries(Object.entries(scan.uses).filter(([, list]) => list.length).map(([code, list]) => [code, places(list)])),
          ...(scan.uses.net.length + scan.built.length + scan.hosts.some(one => !one.link) ? { net: places([...scan.uses.net, ...scan.built, ...scan.hosts.filter(one => !one.link)]) } : {}),
        },
        foundHosts: [...new Set(scan.hosts.filter(one => !one.link).map(one => one.host))].map(host => ({ host, where: places(scan.hosts.filter(one => one.host === host)) })),
        more: before ? moreAccess({ access: cleanAccess(last.access) ?? {}, hosts: cleanHosts(last.hosts) }, now) : null,
      },
    }
  }

  /** What the code going out can do: a card's or a mod's (its SillyTavern JSON), a plugin's (its file). */
  function codeOf(type, file) {
    if (type === 'plugin') {
      const plugin = file.plugin ? cleanPluginFile(file.plugin) : null
      return plugin ? abilityPlan(plugin).scripts : null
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
      credits: creditsOf(info.credits),
      scriptsWhy: Object.fromEntries(Object.entries(info.scriptsWhy ?? {}).filter(([code, text]) => /^\w{1,20}$/.test(code) && str(text, L.scriptsWhy)).slice(0, MAX_ABILITIES).map(([code, text]) => [code, str(text, L.scriptsWhy)])),
      requiresItems: (Array.isArray(info.requiresItems) ? info.requiresItems : []).filter(dep => /^[a-z0-9-]+\.[a-z0-9-]+$/.test(str(dep?.id, 81))).slice(0, 20).map(dep => ({ id: dep.id, version: str(dep.version, 40) })),
      conflicts: strings(info.conflicts, 20, 81).filter(id => /^[a-z0-9-]+\.[a-z0-9-]+$/.test(id)),
      changes: str(info.changes, L.changes),
      // A card says whether others may make mods for it; a mod which card (from the card itself, not the page) and versions.
      ...(type === 'card' ? { mods: info.mods !== false } : {}),
      ...(type === 'mod' ? { for: { id: forCard.id, version: modRange(info.forVersion) } } : {}),
      // An extension: a word to the review. What it uses is in its file alone.
      ...(type === 'extension' && str(info.accessNote, L.accessNote) ? { accessNote: str(info.accessNote, L.accessNote) } : {}),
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
  async function build({ type, localId, info = {}, parts = [], leave = [], thumb, previews = [], pledge = {}, handle, exportOnly = false, proposal = null }) {
    const before = await recordOf(type, localId)
    const listed = type === 'extension' ? { access: cleanAccess(info.access) ?? {}, hosts: cleanHosts(info.hosts) } : null
    const main = await fileOf(type, localId, { parts, leave: Array.isArray(leave) ? leave.map(String).slice(0, 5000) : [], ...(listed ? { listing: listed } : {}) })
    if (type === 'mod' && main.draft.empty) throw httpError(400, msg`这个 mod 是空的：和装的那一版比，没有留下任何改动`)
    // An extension's version is its file's to say.
    const item = itemOf(type === 'extension' ? { ...info, version: main.release } : info, handle, type, main.draft?.record)
    if (before && before.itemId !== item.id) throw httpError(400, msg`这个已经以「${before.itemId}」发布过，新版本要用同一个条目编号`)
    if (before && compareVersions(item.version, before.version) <= 0) throw httpError(400, msg`版本号要比上次发布的 ${before.version} 大`)
    // That id published from here as something else: taken over only by 接上 (relink), never by publishing over it.
    const taken = before ? null : (await readPublished()).items[item.id]
    if (taken) throw httpError(409, msg`「${item.id}」已经发布过「${taken.name}」：先接上它的发布记录再发新版本，或者换个条目名`)
    const owner = type === 'extension' ? await extensionItem(localId) : null
    if (owner && owner !== item.id) throw httpError(409, msg`扩展编号「${localId}」已经是工坊里另一个作品的：在 manifest.json 里换一个 id`)
    if (type === 'card') {
      const errors = (await checkOf(localId)).filter(found => found.level === 'error')
      if (errors.length) throw httpError(400, msg`「检查这张卡」还有 ${errors.length} 个错误，先修好再发布`)
    }
    if (pledge.ownWork !== true) throw httpError(400, msg`先勾选发布声明`)
    if (item.rating === '18' && pledge.adult !== ADULT_PLEDGE) throw httpError(400, msg`18+ 的作品要先看完并勾选成人投稿说明`)
    const tooBig = packSizeProblem(main.name, main.data.length)
    if (tooBig) throw httpError(413, tooBig)
    // The file's own checks, the review's and the 创作者工具包's (checks.mjs): the first error stops it here, in the
    // app's words where it has its own (they say what to do in the app).
    const { findings } = await checkItemFile({ type, name: main.name, data: main.data, item, max: /\.(cicapack|cicamod)$/.test(main.name) ? UPLOAD_MAX_PACK_FILE : MAX_FILE, abyssOpen })
    const errors = findings.filter(found => found.level === 'error')
    const remote = errors.find(found => found.code === 'remote-code')
    if (remote) throw httpError(400, type === 'plugin' ? msg`插件里有从网上加载代码的部分，官方的工坊不收。把代码放进插件里，或者投到第三方源` : msg`卡里有从网上加载代码的脚本，官方的工坊不收。把代码放进卡里，或者投到第三方源`)
    const unexplained = errors.find(found => found.code === 'scripts-why-missing')
    if (unexplained) {
      const code = wordsOf(unexplained.where.replace(/^scriptsWhy\./, ''), abilityWords({ t: pageMsg })).words
      throw httpError(400, type === 'plugin' ? msg`插件会「${code}」，写一句为什么需要` : msg`卡的脚本会「${code}」，写一句为什么需要`)
    }
    // 检查这张卡's own: with what to do about it (its why), so the author need not run the check again.
    if (errors.length) throw httpError(400, errors[0].code === 'card-check-error' && errors[0].fix ? `${errors[0].message}（${errors[0].fix}）` : errors[0].message)
    const files = [{ role: 'main', name: `${item.id}-${item.version}${path.extname(main.name)}`, data: main.data }]
    const thumbPicture = pictureOf(thumb)
    if (thumbPicture) files.push({ role: 'thumb', name: `thumb.${thumbPicture.ext}`, data: thumbPicture.bytes })
    previews.map(pictureOf).filter(Boolean).slice(0, MAX_PREVIEWS).forEach((picture, i) => files.push({ role: 'preview', name: `preview-${i + 1}.${picture.ext}`, data: picture.bytes }))
    const key = await author.ensure()
    // 共同更新: the update someone handed in that this publishes (the backend marks it 已采纳 once it is up).
    const adopted = typeof proposal?.id === 'string' && /^p_[a-f0-9]{48}$/.test(proposal.id) ? { id: proposal.id } : null
    const form = JSON.stringify({
      format: SUBMISSION_FORMAT,
      version: 1,
      item,
      ...(adopted ? { proposal: adopted } : {}),
      author: { publicKey: key.publicKey },
      pledge: { ownWork: true, adult: item.rating === '18' ? ADULT_PLEDGE : null, at: new Date(now()).toISOString() },
      builtWith: appVersion(),
      files: files.map(file => ({ role: file.role, name: file.name, size: file.data.length, sha256: sha256(file.data) })),
    }, null, 1)
    const signature = await author.sign(Buffer.from(form, 'utf8'))
    return { item, form, signature, files, info, parts: cleanParts(parts), scripts: codeOf(type, main) }
  }

  // `exported`: handed in as a file (只导出文件), so the backend has no record of it (我的发布 shows it from here).
  async function remember(type, localId, built, submission, { exported = false } = {}) {
    const all = await readPublished()
    all.items[built.item.id] = { itemId: built.item.id, type, localId, name: built.item.name, version: built.item.version, info: built.info, parts: built.parts, scripts: built.scripts ? { uses: built.scripts.uses, hosts: built.scripts.hosts } : { uses: [], hosts: [] }, submission: submission ?? null, ...(exported ? { exported: true } : {}), at: new Date(now()).toISOString() }
    await writeJson(publishedFile, all)
  }

  /** 我的发布 (http.mjs withListing): a file-handed 投稿 seen up in an official source, signed with this device's key. */
  async function markListed(itemId, version) {
    const all = await readPublished()
    if (all.items[itemId]?.version !== version) return
    all.items[itemId].seenListed = version
    await writeJson(publishedFile, all)
  }

  /** 提交: the key registered, the files sent in pieces, the 投稿 handed in. → the backend's submission. */
  async function submit(request) {
    const status = await backend.status()
    if (!status.loggedIn) throw httpError(401, msg`先登录`)
    const me = await backend.me()
    const handle = me.identity?.handle
    // The account has a key already, and not this device's (a new device, nothing imported): registering this one makes
    // it the account's key, and the other devices' can no longer publish or withdraw. Asked once (replaceKey), with
    // importing offered instead (the release check after b75e847).
    const keys = Array.isArray(me.identity?.keys) ? me.identity.keys : []
    const here = await author.status()
    if (keys.length && !(here && keys.includes(here.print)) && request.replaceKey !== true) {
      throw Object.assign(httpError(409, msg`这会给账号换上这台设备的新钥匙，其他设备上的那把就不能再发布和撤回了。建议先在旧设备导出、到这里导入。`), { needsConfirm: true, more: { replaceKey: true } })
    }
    const key = await author.ensure()
    if (!keys.includes(key.print)) await backend.registerKey(key.publicKey)
    const built = await build({ ...request, handle })
    // One of it waits for review already, and an item has one at a time there: this one takes its place, once the player
    // said so of that very one (`replaceQueued`, its id). Asked before anything is uploaded.
    const itemId = built.item.id
    const waiting = await queuedOf(itemId).catch(() => null)
    if (waiting) mayReplace(waiting, request, me)
    const uploads = {}
    // How far all of it is, for the page: the files gone up before this one and what of this one has.
    const total = built.files.reduce((sum, file) => sum + file.data.length, 0)
    let before = 0
    try {
      for (const file of built.files) {
        stage = 'uploading'
        progress = { sent: before, total, retrying: 0 }
        uploads[file.name] = await backend.upload(file.name, file.data, createHash('sha256').update(file.data).digest('hex'), { onStage: now => { stage = now }, onProgress: now => { progress = { sent: before + now.sent, total, retrying: now.retrying } } })
        before += file.data.length
      }
    } finally {
      stage = null
      progress = null
    }
    const handIn = () => backend.submit(built.form, built.signature, uploads, str(request.contact, 300) || undefined)
    // Handed in first as it is: the backend looks at all of it (the signature, the files) before it says one is waiting,
    // so the old one is only taken back for a new one it would take.
    const answer = await handIn().catch(async error => {
      if (error.code !== 'pending') throw error
      const queued = await queuedOf(itemId)
      if (queued) mayReplace(queued, request, me)
      stage = 'swapping'
      try {
        return await swap(queued, handIn, built.item)
      } finally {
        stage = null
      }
    })
    await remember(request.type, request.localId, built, answer.submission?.id ?? null)
    await keepPictures(built.item.id, request)
    return { submission: answer.submission, item: built.item }
  }

  /** The 投稿 of an item waiting for review, with how many were sent today (`sentToday`); null for none. */
  async function queuedOf(itemId) {
    const list = (await backend.submissions()).submissions ?? []
    const queued = list.find(one => one.itemId === itemId && one.status === 'queued')
    const midnight = Math.floor(now() / 86_400_000) * 86_400_000
    return queued ? { ...queued, sentToday: list.filter(one => !String(one.id).startsWith('file-') && Date.parse(one.at) >= midnight).length } : null
  }

  /** Throws unless the player said the waiting one may go for this one, and the day has a 投稿 left to send it with. */
  function mayReplace(queued, request, me) {
    if (request.replaceQueued !== queued.id) {
      throw Object.assign(httpError(409, msg`${queued.version} 还在审核。一个作品同时只能有一份在审核：要换成这一版，再点一次提交`), { needsConfirm: true, more: { replaceQueued: { id: queued.id, version: queued.version } } })
    }
    // Taken back it still counts for its day, and the new one needs one more: with none left, the old one would go and
    // nothing take its place. As the backend counts (5 a day from UTC midnight, 2 in the account's first; the date here
    // has no hour, so the first day is taken as the longest it may be), files handed over by hand aside.
    const { role, since } = me.identity ?? {}
    if (['owner', 'moderator'].includes(role)) return
    const day = 86_400_000
    const limit = now() - Date.parse(since) < 2 * day ? 2 : 5
    if (queued.sentToday < limit) return
    const hours = Math.max(1, Math.ceil((day - (now() % day)) / 3_600_000))
    throw httpError(429, msg`今天投稿的次数用完了（每天 ${limit} 份）。现在换，${queued.version} 会撤下，新的又交不上去，所以没有动：${hours} 小时后再换，或者先「只导出文件」交给站长`)
  }

  /**
   * The waiting one taken back and the new one handed in (its files are up). What came of it is said as it is: the old
   * one still there, or gone with the new one not in, which pressing 提交 again puts right.
   */
  async function swap(queued, handIn, item) {
    let gone = false
    if (queued) {
      try {
        await backend.cancel(queued.id)
        gone = true
      } catch (error) {
        // 409: decided meanwhile (passed, returned): nothing waits any more.
        if (error.status !== 409) {
          // The answer was lost: what the backend has of it now.
          const now = await backend.submissions().then(list => list.submissions?.find(one => one.id === queued.id) ?? null, () => null)
          gone = now?.status === 'withdrawn'
          if (now?.status === 'queued') throw Object.assign(httpError(error.status ?? 502, msg`${error.message}。${queued.version} 还在审核，没有动`), { code: error.code })
          if (!now) throw Object.assign(httpError(error.status ?? 502, msg`${error.message}。${queued.version} 可能撤下了，也可能还在审核：到「我的发布」看一眼再交`), { code: error.code })
        }
      }
    }
    for (let tries = 1; ; tries++) {
      try {
        return await handIn()
      } catch (error) {
        if (error.code === 'network') {
          // It may have gone in, its answer lost.
          const landed = await backend.submissions().then(list => list.submissions?.find(one => one.itemId === item.id && one.version === item.version && one.status === 'queued') ?? null, () => null)
          if (landed) return { submission: landed }
          if (tries < 2) continue
        }
        if (!gone) throw error
        throw Object.assign(httpError(error.status ?? 502, msg`${queued.version} 已经撤下，新的没交上去：${error.message}。填的都还在，再点一次就会重新提交`), { withdrawn: queued.version })
      }
    }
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
    await remember(request.type, request.localId, built, null, { exported: true })
    await keepPictures(built.item.id, request)
    return { name: `${built.item.id}-${built.item.version}.cicasubmit`, data: Buffer.concat(zipParts(entries).parts), item: built.item }
  }

  /** 撤回: a statement signed with the author key, handed to the backend; the next publishing marks the item 下架. */
  async function withdraw({ itemId, versions = null, reason = '' }) {
    // Signed with the author key: a device without one (a new one, nothing imported) cannot, and says what to do.
    if (!(await author.status())) throw httpError(400, msg`这台设备还没有作者钥匙，撤回要用它签名：到「我的发布 → 作者钥匙」导入你在别的设备用的那把`)
    const statement = JSON.stringify({ format: WITHDRAWAL_FORMAT, version: 1, itemId: str(itemId, 81), versions: Array.isArray(versions) && versions.length ? strings(versions, 20, 40) : null, reason: str(reason, 300), at: new Date(now()).toISOString() })
    const signature = await author.sign(Buffer.from(statement, 'utf8'))
    return backend.withdraw(statement, signature)
  }

  // What a 提交 is doing now, for the page to say (web/workshop-publish.js): 'uploading', 'checking' (the backend puts a
  // file together and checks it; a big one takes a minute or more), or null.
  let stage = null
  // While 'uploading': { sent, total, retrying }, in bytes over all its files.
  let progress = null
  /** What the items of `type` here were published as: local id → its 条目名 (no author before it). */
  const slugs = async type => new Map(Object.values((await readPublished()).items).filter(one => one.type === type).map(one => [one.localId, one.itemId.split('.').slice(1).join('.')]))

  return { recordOf, recordFor, slugs, notSame, prepare, build, submit, exportFile, withdraw, markListed, relink, published: publishedHere, stage: () => ({ stage, ...(stage === 'uploading' && progress ? { progress } : {}) }) }
}

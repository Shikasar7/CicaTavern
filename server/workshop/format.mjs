// @ts-check
// 工坊 (plans/19): what a source's files look like, and what the app makes of them. Pure functions:
// the network and the data folder are in index.mjs.
//
// A source is a list of addresses and a public key. The app reads source.json and source.json.sig
// (Ed25519 over exactly those bytes, as the app's own update does: update/release.mjs), and only
// then the files source.json names, each checked against the SHA-256 written there.
//
// What a source's files can do to this app is all here: an item shows or does not, and carries a
// note (下架, 已审核). NOTHING IN A SOURCE CAN DELETE A FILE OF THE PLAYER'S OR CHANGE A SETTING:
// the cleaners below keep data only, and index.mjs acts on a source's files in no other way
// (test/workshop.test.mjs holds it to that).
import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, sign, verify } from 'node:crypto'
import { compareVersions, parseVersion } from '../update/release.mjs'
import { presetScriptsOf } from '../preset-scripts.mjs'
import { LOOKS } from '../../web/shared/look.js'
import { scriptsInFile } from '../../web/shared/regex.js'
import { assemblesTags, codeOfBook, codeOfCard, stylesOnly } from './scan.mjs'
import { helperScriptsOf } from '../schema.mjs'
import { importOwnPreset, normalizePreset } from '../presets.mjs'
import { unwrapWorkspace } from '../cards.mjs'
import { normalizeBook } from '../worldbook.mjs'
import { ID as EXTENSION_ID, sourceOf, versionOf } from '../extension-format.mjs'
import { cleanAccess, cleanHosts } from '../../web/shared/extension-access.js'

export const FORMAT = 'cicatavern-workshop'
export const FORMAT_VERSION = 1
export const HEADER_FILE = 'source.json'
export const SIGNATURE_FILE = 'source.json.sig'

/**
 * The official source. PLACEHOLDERS until the organisations and the signing keys exist (plans/19 第十七节「准备」):
 * while `keys` is empty the app says the workshop is not open yet and connects to nothing.
 *   keys:      SPKI DER, base64 (two: the one in use and a spare whose private key is kept offline).
 *   addresses: tried together; whichever answers with a signature that holds is used.
 *              base  - where source.json, the shards, 下架表 and the pictures are.
 *              files - where the items' files are: `${files}/${tag}/${name}` (release downloads, by month).
 *   ratings:   what this source may carry, whatever its own header says: an 18+ item here is dropped.
 */
// Where the official source lives: change the repositories here and nowhere else. The files a source names are read
// raw from the branch; the items' files are release downloads (`${files}/${tag}/${name}`), as the app's own updates
// are (update/release.mjs: github.com/<repo>/releases/download, cnb.cool/<repo>/-/releases/download).
export const OFFICIAL_GITHUB_REPO = 'CicaTavern-Workshop/CicaTavern-Workshop'
export const OFFICIAL_MIRROR_REPO = 'cicatavern/workshop/cicatavern-workshop'
export const OFFICIAL_BRANCH = 'main'

// 创作者工具包 (plans/35): its home on GitHub and its mirror on cnb.cool, as `owner/name` (made public 2026-12-07). While
// the GitHub one is empty the app shows no way to it, so no release carries a link to nothing.
export const CREATOR_KIT = Object.freeze({ github: 'CicaTavern-Workshop/creator-kit', mirror: 'cicatavern/workshop/creator-kit' })
const KIT_REPO = /^[\w.-]+(\/[\w.-]+)+$/
const KIT_AGENT_PAGE = 'tutorial/11-让你的 agent 来做.md'

/** The links the 发布 page shows: the kit's front page and its page on handing the work to an agent; null: none. */
export function creatorKitLinks(kit = CREATOR_KIT) {
  const github = KIT_REPO.test(kit?.github ?? '') ? kit.github : ''
  if (!github) return null
  const mirror = KIT_REPO.test(kit?.mirror ?? '') ? kit.mirror : ''
  const page = encodeURI(KIT_AGENT_PAGE)
  return {
    tutorial: `https://github.com/${github}`,
    agent: `https://github.com/${github}/blob/${OFFICIAL_BRANCH}/${page}`,
    mirror: mirror ? { tutorial: `https://cnb.cool/${mirror}`, agent: `https://cnb.cool/${mirror}/-/blob/${OFFICIAL_BRANCH}/${page}` } : null,
  }
}
// The official source's public keys (SPKI DER, base64): the one in use (fingerprint 5dd59f1c01db9efd) and the spare
// (ec012271f4979559). The private keys stay with the release machine.
export const OFFICIAL_KEYS = Object.freeze([
  'MCowBQYDK2VwAyEAQSzzIJe3DVeAm2IaFzCKSJaOdNtd0o7Mdzwhu6uEqBk=',
  'MCowBQYDK2VwAyEAPdYfEaNGm094SPovjel4VEHfzEdMZI94tg6okTRFT5M=',
])

export const OFFICIAL = Object.freeze({
  id: 'official',
  keys: OFFICIAL_KEYS,
  addresses: Object.freeze([
    Object.freeze({ name: 'GitHub', base: `https://raw.githubusercontent.com/${OFFICIAL_GITHUB_REPO}/${OFFICIAL_BRANCH}`, files: `https://github.com/${OFFICIAL_GITHUB_REPO}/releases/download` }),
    Object.freeze({ name: 'cnb.cool', base: `https://cnb.cool/${OFFICIAL_MIRROR_REPO}/-/git/raw/${OFFICIAL_BRANCH}`, files: `https://cnb.cool/${OFFICIAL_MIRROR_REPO}/-/releases/download` }),
  ]),
  ratings: Object.freeze(['all', '15']),
})

// The official 成人源 (plans/19 第十四节): its own key, and no address here. The app's repository and the 普通源 must
// not name where it is: the app asks the backend after the player has confirmed being an adult (index.mjs). Its key is
// here, so a backend that lies can only point at a place whose header will not verify. Its keys: the one in use
// (fingerprint eda2c3ecf6aebbea) and the spare (2c75ecdfa7e2e1df), apart from the 普通源's. It stays closed until the
// backend names where it is (ADULT_SOURCE).
export const OFFICIAL_ADULT_KEYS = Object.freeze([
  'MCowBQYDK2VwAyEA0p/YiiITgAlx4lKi1gwe4qXWfTh5k0r8ovoS3h3Y9HU=',
  'MCowBQYDK2VwAyEA+S1SDwqUPNDCnjXoP5WDOmai8Vrb5qnKqqn3hpCi7Z4=',
])
export const OFFICIAL_ADULT = Object.freeze({ id: 'adult', keys: OFFICIAL_ADULT_KEYS, addresses: Object.freeze([]), ratings: Object.freeze(['18']) })

/** The two sources the official key signs: their items are 已审核. */
export const isOfficial = sourceId => sourceId === OFFICIAL.id || sourceId === OFFICIAL_ADULT.id

// 条目举报 (用户 2026-12-07): the reasons the backend takes, one of them required; the note at most 500 characters.
// 搬运或侵权 / 分级不对 / 无码或露骨的图片 / 涉及真人 / 恶意脚本 / 其他.
export const ITEM_REPORT_REASONS = ['repost', 'rating', 'explicit', 'real-person', 'script', 'other']
export const ITEM_REPORT_NOTE = 500

/** A third-party source's id: from its key's fingerprint, so the same source is the same id wherever it is added from. */
export const thirdPartyId = print => `tp-${print}`

export const RATINGS = Object.freeze(['all', '15', '18'])
export const ZONES = Object.freeze(['sfw', 'nsfw-all', 'nsfw-m', 'nsfw-f', 'abyss'])
// 深渊区 not open yet (用户 2026-12-07:「一开始先不开深渊区」): its switch in 源 cannot be ticked, the settings refuse it,
// one turned on before is taken as off (what came from there held as it is now when it is closed), and nothing is
// handed in to it (发布、共用检查、审核脚本). To open it, this is the one place in the app; the backend has its own
// (ABYSS_OPEN in its environment). Tests pass workshop.abyssOpen.
export const ABYSS_OPEN = false
export const defaultZone = rating => rating === '18' ? 'nsfw-all' : 'sfw'
export const zoneMatchesRating = (zone, rating) => ZONES.includes(zone)
  && (rating === '18' ? zone !== 'sfw' : (rating === 'all' || rating === '15') && zone === 'sfw')
// plugin: 插件 (server/plugins.mjs, 第八节 5), code by what it is: held to the list of what it may do.
// extension: 扩展 (server/extensions.mjs, plans/90), code that runs in the app's own page and is held to nothing: from an
// official source only, each version read by a person.
export const TYPES = Object.freeze(['card', 'preset', 'style', 'worldbook', 'regex', 'mod', 'palette', 'theme', 'look', 'genre', 'plugin', 'extension'])
export const PACK_TYPES = Object.freeze(['preset', 'style', 'worldbook', 'regex', 'palette', 'theme', 'look', 'genre'])
export const REVOKE_REASONS = Object.freeze(['author', 'copied', 'rating', 'rules', 'malicious'])
/** The most a card's PNG or a pack's JSON may weigh (plans/19 第六节, 暂定). */
export const MAX_FILE = 20 * 1024 * 1024
/** A 文件包 (a card with its pictures, music, rule book) or a mod may weigh more: from a third-party source, this. */
export const MAX_PACK_FILE = 100 * 1024 * 1024
/**
 * From the official sources (普通源、成人源), more (用户 2026-12-06 定: a big card's 整合包 runs to 157 MB, and one is
 * coming at about 500 MB). Such a file is downloaded to disk and read from there, never whole in memory (index.mjs
 * downloadTo, zip-source.mjs).
 */
export const OFFICIAL_MAX_PACK_FILE = 500 * 1024 * 1024
/**
 * What the official workshop's backend takes online, for a 文件包 or mod (用户 2026-12-08: 在线上传也提到 500 MB): as much
 * as the official sources carry, the same as 只导出文件. A third party's limit (MAX_PACK_FILE) is apart from it.
 */
export const UPLOAD_MAX_PACK_FILE = OFFICIAL_MAX_PACK_FILE
export const MAX_SHARD = 4 * 1024 * 1024
export const MAX_HEADER = 512 * 1024
export const MAX_PICTURE = 2 * 1024 * 1024
/** An item's preview pictures, at most (the user, 2026-12-19: more of them; 6 before, which an older app still shows of it). */
export const MAX_PREVIEWS = 12
export const DAY_MS = 24 * 60 * 60 * 1000
/** How long a signed header is good for (第五节 expiresAt). */
export const VALID_DAYS = 14

export const sha256 = bytes => createHash('sha256').update(bytes).digest('hex')

// ─── keys and signatures ────────────────────────────────────────────────

/** A new Ed25519 pair → { publicKey (SPKI DER, base64: what the app holds), privateKeyPem (PKCS#8: stays with the publisher) }. */
export function newKeyPair() {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519')
  return { publicKey: publicKey.export({ type: 'spki', format: 'der' }).toString('base64'), privateKeyPem: privateKey.export({ type: 'pkcs8', format: 'pem' }) }
}

/** A key's fingerprint as people compare it: the first 16 hex digits of its SHA-256. */
export const keyPrint = publicKey => sha256(Buffer.from(String(publicKey), 'base64')).slice(0, 16)

/** source.json's bytes signed → the .sig file's text. */
export function signHeader(bytes, privateKeyPem) {
  return sign(null, Buffer.from(bytes), createPrivateKey(privateKeyPem)).toString('base64')
}

/** true when `signature` (base64) is one of `keys`' signature of exactly these bytes. */
export function verifyHeader(bytes, signature, keys) {
  for (const publicKey of Array.isArray(keys) ? keys : [keys]) {
    try {
      const key = createPublicKey({ key: Buffer.from(String(publicKey), 'base64'), format: 'der', type: 'spki' })
      if (verify(null, Buffer.from(bytes), key, Buffer.from(String(signature).trim(), 'base64'))) return true
    } catch {
      // not a key: the next one
    }
  }
  return false
}

// ─── cleaning what a source says ────────────────────────────────────────

const str = (value, max = 200) => (typeof value === 'string' ? value.slice(0, max) : '')
const HEX64 = /^[a-f0-9]{64}$/
export const ITEM_ID = /^[a-z0-9][a-z0-9-]{0,31}\.[a-z0-9][a-z0-9-]{0,47}$/
// An author's handle on the workshop (the part of an item id before the dot).
export const HANDLE = /^[a-z0-9][a-z0-9-]{0,31}$/
// 贡献者 (the user, 2026-12-11: 「现在插件可以有共同作者/contributor嘛」「加」): at most this many, names and what each did this long.
export const CREDITS = Object.freeze({ most: 10, name: 30, role: 30 })

/**
 * 贡献者 as an item lists them: [{ name, role, handle }], name required, role and handle '' when not given (handle: a
 * workshop handle, to link the name to that author's page). What is not one is left out; at most CREDITS.most.
 */
export function cleanCredits(value) {
  if (!Array.isArray(value)) return []
  const out = []
  for (const one of value) {
    if (out.length >= CREDITS.most) break
    if (!one || typeof one !== 'object') continue
    const name = str(one.name).replace(/\s+/g, ' ').trim().slice(0, CREDITS.name)
    if (!name) continue
    const role = str(one.role).replace(/\s+/g, ' ').trim().slice(0, CREDITS.role)
    const handle = HANDLE.test(str(one.handle, 40)) ? one.handle : ''
    out.push({ name, role, handle })
  }
  return out
}
const FILE_NAME = /^[\w][\w.-]{0,119}$/
const TAG = /^[\w][\w.-]{0,39}$/
const isoTime = value => (typeof value === 'string' && Number.isFinite(Date.parse(value)) ? new Date(Date.parse(value)).toISOString() : null)
const count = value => (Number.isFinite(Number(value)) && Number(value) > 0 ? Math.floor(Number(value)) : 0)

/** A path inside the source (a shard, a picture): relative, forward slashes, no `..`, no scheme. '' when it is not. */
export function safePath(value) {
  const text = str(value, 200)
  if (!text || /^[/\\]|[\\:?#]|\/\//.test(text)) return ''
  const parts = text.split('/')
  if (parts.some(part => !part || part === '.' || part === '..' || !/^[\w][\w.@-]*$/.test(part))) return ''
  return text
}

/** `${base}/${path}` for a path safePath let through. */
export const sourceUrl = (address, relative) => `${address.base.replace(/\/+$/, '')}/${relative}`

/**
 * Where an item's file is at one address. The source only names a tag and a file name; the host and
 * the path before them are the app's own, so a source cannot point a download anywhere else.
 */
export function fileUrl(address, file) {
  const prefix = (address.files ?? `${address.base.replace(/\/+$/, '')}/files`).replace(/\/+$/, '')
  return `${prefix}/${encodeURIComponent(file.tag)}/${encodeURIComponent(file.name)}`
}

/** How an item's file is installed, by its name: 'png', 'json', 'cicapack', 'cicamod', 'cicaext', or null. */
export const fileKind = name => /\.(png|json|cicapack|cicamod|cicaext)$/i.exec(String(name ?? ''))?.[1].toLowerCase() ?? null
/** A file that may weigh as much as a pack: a 文件包, a mod with its pictures. */
export const packLike = name => /** @type {(string | null)[]} */ (['cicapack', 'cicamod']).includes(fileKind(name))
/** The most a file named `name` may weigh, from an official source or not. */
export const maxFileOf = (name, official) => (packLike(name) ? (official ? OFFICIAL_MAX_PACK_FILE : MAX_PACK_FILE) : MAX_FILE)

function cleanFile(value, type) {
  if (!value || typeof value !== 'object') return null
  const name = str(value.name)
  const tag = str(value.tag)
  const hash = str(value.sha256).toLowerCase()
  const kind = fileKind(name)
  if (!FILE_NAME.test(name) || name.includes('..') || !TAG.test(tag) || tag.includes('..') || !HEX64.test(hash) || !kind) return null
  // A card is a PNG, or a pack with its pictures; the four kinds of 内容包 are the JSON their own windows export.
  if (type === 'card' ? !['png', 'cicapack'].includes(kind) : type === 'mod' ? kind !== 'cicamod' : type === 'extension' ? kind !== 'cicaext' : kind !== 'json') return null
  return { tag, name, size: count(value.size), sha256: hash }
}

const strings = (value, max, each = 40) => (Array.isArray(value) ? value.filter(v => typeof v === 'string' && v.trim()).map(v => v.trim().slice(0, each)).slice(0, max) : [])

function cleanRequires(value) {
  const requires = value && typeof value === 'object' ? value : {}
  const features = {}
  if (requires.features && typeof requires.features === 'object') {
    for (const [code, need] of Object.entries(requires.features).slice(0, 40)) {
      if (/^[A-Za-z][\w-]{0,31}$/.test(code) && (need === 'required' || need === 'optional')) features[code] = need
    }
  }
  const items = (Array.isArray(requires.items) ? requires.items : [])
    .filter(dep => dep && ITEM_ID.test(str(dep.id)))
    .slice(0, 20)
    .map(dep => ({ id: dep.id, version: str(dep.version, 40) }))
  return { app: parseVersion(requires.app) ? str(requires.app, 40) : '', features, items }
}

/** The most abilities (and reasons) an item's `scripts` lists. */
export const MAX_ABILITIES = 32

function cleanScripts(value) {
  if (!value || typeof value !== 'object' || !count(value.count)) return null
  const why = {}
  // Up to 32 abilities and as many reasons (plans/55: 16 and 12 before). An older app reading more keeps the first 16 and
  // 12 and refuses nothing.
  if (value.why && typeof value.why === 'object') for (const [code, text] of Object.entries(value.why).slice(0, MAX_ABILITIES)) if (/^\w{1,20}$/.test(code)) why[code] = str(text, 300)
  return {
    count: count(value.count),
    server: count(value.server),
    page: count(value.page),
    uses: strings(value.uses, MAX_ABILITIES, 20).filter(code => /^\w+$/.test(code)),
    why,
    hosts: strings(value.hosts, 20, 120),
    remote: value.remote === true,
    sha256: HEX64.test(str(value.sha256).toLowerCase()) ? value.sha256.toLowerCase() : '',
    read: value.read === true,
  }
}

const SWATCH_KEYS = ['bg', 'surface', 'ink', 'muted', 'accent', 'lamp']
function cleanSwatch(value) {
  const half = one => Object.fromEntries(SWATCH_KEYS.map(key => [key, /^#[0-9a-f]{6}$/i.test(str(one?.[key])) ? one[key].toLowerCase() : '#888888']))
  return { light: half(value?.light), dark: half(value?.dark) }
}

/**
 * What a 主题 dresses (plans/42), and a few of its colours ([ground, ink, accent]): { light, dark } for 界面, { base, vn } for
 * 视觉小说 (`vn` null where it keeps its look's own colours); a part it has not is null.
 */
function cleanThemeMark(value) {
  const three = list => (Array.isArray(list) && list.length === 3 && list.every(color => /^#[0-9a-f]{6}$/i.test(str(color))) ? list.map(color => color.toLowerCase()) : null)
  const [light, dark] = [three(value?.light), three(value?.dark)]
  const base = LOOKS.includes(value?.base) ? value.base : ''
  return { ui: light && dark ? { light, dark } : null, vn: base ? { base, colors: three(value?.vn) } : null }
}

/** A mod's card: { id, version (a range, as 依赖 have) }. */
function cleanFor(value) {
  const one = value && typeof value === 'object' ? value : {}
  return ITEM_ID.test(str(one.id)) ? { id: one.id, version: str(one.version, 40) } : null
}

/** An extension's own: { id (its manifest's), tested, source }, or null. */
function cleanExtension(value) {
  const one = value && typeof value === 'object' ? value : {}
  if (!EXTENSION_ID.test(str(one.id))) return null
  return { id: one.id, tested: versionOf(str(one.tested, 40)), source: sourceOf(one.source) }
}

/** What a mod changes, as the tool that makes a source counted it (mods.mjs modSummary). */
function cleanModChanges(value) {
  const one = value && typeof value === 'object' ? value : {}
  return {
    add: count(one.add),
    replace: strings(one.replace, 50, 80),
    off: strings(one.off, 50, 80),
    regex: count(one.regex),
    regexOff: count(one.regexOff),
    scripts: count(one.scripts),
    scriptsOff: count(one.scriptsOff),
    openings: count(one.openings),
    fields: strings(one.fields, 7, 20),
    statusBar: one.statusBar === true,
    parts: strings(one.parts, 8, 20),
  }
}

/**
 * An item as a shard gives it → the item the app keeps, or null for one it cannot use: a bad id or
 * file, a kind it does not know, or a rating this source may not carry (an 18+ item in a source for
 * 全年龄 and 15+ is dropped, not shown).
 */
export function cleanItem(value, allowed = RATINGS) {
  if (!value || typeof value !== 'object') return null
  const id = str(value.id)
  const type = str(value.type)
  let rating = str(value.rating)
  let zone = value.zone
  if (!ITEM_ID.test(id) || !TYPES.includes(type) || !RATINGS.includes(rating)) return null
  if (zone === undefined) zone = defaultZone(rating)
  else if (!ZONES.includes(zone)) {
    // Older app versions treat unrecognized future zones as adult-only.
    rating = '18'
    zone = 'nsfw-all'
  }
  if (!allowed.includes(rating) || !zoneMatchesRating(zone, rating)) return null
  const file = cleanFile(value.file, type)
  const name = str(value.name, 80).trim()
  const version = str(value.version, 40)
  if (!file || !name || !parseVersion(version)) return null
  if (type === 'mod' && !cleanFor(value.for)) return null
  if (type === 'extension' && !cleanExtension(value.extension)) return null
  const author = value.author && typeof value.author === 'object' ? value.author : {}
  const terms = value.terms && typeof value.terms === 'object' ? value.terms : {}
  const contains = {}
  if (value.contains && typeof value.contains === 'object') for (const key of ['entries', 'greetings', 'regex', 'sprites', 'scenes', 'music', 'prompts', 'styles', 'pictures']) if (count(value.contains[key])) contains[key] = count(value.contains[key])
  const older = (Array.isArray(value.older) ? value.older : [])
    .map(one => ({ version: str(one?.version, 40), file: cleanFile(one?.file, type), changes: str(one?.changes, 600) }))
    .filter(one => one.file && parseVersion(one.version) && one.version !== version)
    .slice(0, 2)
  return {
    id,
    type,
    name,
    summary: str(value.summary, 200),
    description: str(value.description, 2000),
    author: { key: str(author.key, 16), handle: id.split('.')[0], name: str(author.name, 40) || id.split('.')[0] },
    version,
    serial: count(value.serial),
    rating,
    zone,
    ratingWhy: strings(value.ratingWhy, 6, 20),
    tags: strings(value.tags, 8, 20),
    language: /^[a-z]{2,3}(-[A-Za-z]{2,4})?$/.test(str(value.language)) ? value.language : 'zh',
    createdAt: isoTime(value.createdAt),
    updatedAt: isoTime(value.updatedAt) ?? isoTime(value.createdAt),
    thumb: safePath(value.thumb),
    previews: (Array.isArray(value.previews) ? value.previews : []).map(safePath).filter(Boolean).slice(0, MAX_PREVIEWS),
    file,
    older,
    contains,
    tokens: { constant: count(value.tokens?.constant), total: count(value.tokens?.total) },
    requires: cleanRequires(value.requires),
    conflicts: (Array.isArray(value.conflicts) ? value.conflicts : []).filter(other => ITEM_ID.test(str(other)) && other !== id).slice(0, 20),
    scripts: cleanScripts(value.scripts),
    // Text that may lead the model to write a page with a script (专门复核 W3): shown on the item, never a refusal.
    promptCode: count(value.promptCode?.count) ? { count: count(value.promptCode.count), where: strings(value.promptCode.where, 20, 80) } : null,
    terms: { repost: terms.repost === true, remix: terms.remix === true, credit: terms.credit !== false, source: str(terms.source, 80), basedOn: ITEM_ID.test(str(terms.basedOn)) ? terms.basedOn : null },
    credits: cleanCredits(value.credits),
    changes: str(value.changes, 600),
    // A card: whether it takes mods (its author may say no). A mod: the card it is for, the versions of it, what it changes.
    ...(type === 'card' ? { mods: value.mods !== false } : {}),
    ...(type === 'mod' ? { for: cleanFor(value.for), modChanges: cleanModChanges(value.modChanges) } : {}),
    // A 配色: a few of its colours, light and dark, for the list to show without fetching the file.
    ...(type === 'palette' ? { swatch: cleanSwatch(value.swatch) } : {}),
    ...(type === 'theme' ? { theme: cleanThemeMark(value.theme) } : {}),
    // An extension: what its author says it uses and why, where it connects, as its manifest.json has them (the review
    // checked them; an install checks that the file says the same).
    ...(type === 'extension' ? { extension: cleanExtension(value.extension), access: cleanAccess(value.access) ?? {}, hosts: cleanHosts(value.hosts) } : {}),
    // The author's Ed25519 signature over authorSigned(this item), base64, when the source carries one.
    authorSig: str(value.authorSig, 200),
    review: { at: isoTime(value.review?.at), fileSha256: HEX64.test(str(value.review?.fileSha256).toLowerCase()) ? value.review.fileSha256.toLowerCase() : '' },
  }
}

/**
 * source.json (already verified) → the header the app keeps. Throws { code } for one it cannot use:
 * 'format' (not a workshop source, or a newer shape than this app reads).
 * @param cap - the ratings this source may carry at most (the official one: 全年龄 and 15+).
 */
export function cleanHeader(json, cap = RATINGS) {
  if (!json || typeof json !== 'object' || json.format !== FORMAT) throw Object.assign(new Error('not a workshop source'), { code: 'format' })
  if (json.version !== FORMAT_VERSION) throw Object.assign(new Error('a newer workshop format'), { code: 'newer' })
  const shards = (Array.isArray(json.shards) ? json.shards : [])
    .map(shard => ({ file: safePath(shard?.file), sha256: str(shard?.sha256).toLowerCase(), count: count(shard?.count) }))
    .filter(shard => shard.file && HEX64.test(shard.sha256))
    .slice(0, 200)
  const hashed = (file, hash) => (safePath(file) && HEX64.test(str(hash).toLowerCase()) ? { file: safePath(file), sha256: hash.toLowerCase() } : null)
  return {
    id: str(json.id, 40),
    name: str(json.name, 60),
    maintainer: str(json.maintainer, 60),
    about: str(json.about, 400),
    ratings: strings(json.ratings, 3, 4).filter(rating => RATINGS.includes(rating) && cap.includes(rating)),
    serial: count(json.serial),
    updatedAt: isoTime(json.updatedAt),
    expiresAt: isoTime(json.expiresAt),
    minApp: parseVersion(json.minApp) ? str(json.minApp, 40) : '',
    shards,
    featured: (Array.isArray(json.featured) ? json.featured : []).filter(id => ITEM_ID.test(str(id))).slice(0, 12),
    revoked: hashed(json.revoked, json.revokedSha256),
    authors: hashed(json.authors, json.authorsSha256),
    // Where the backend is (backend.mjs takes every call's address from here): https, or http on this machine (tests).
    backend: strings(json.backend, 6, 200).filter(url => /^https:\/\//.test(url) || /^http:\/\/(127\.0\.0\.1|localhost|\[::1\])[:/]/.test(url)),
    notices: (Array.isArray(json.notices) ? json.notices : [])
      .filter(notice => notice && typeof notice === 'object' && str(notice.text, 400).trim())
      .slice(0, 10)
      .map(notice => ({ id: str(notice.id, 40), kind: str(notice.kind, 20) || 'notice', text: str(notice.text, 400), until: isoTime(notice.until), ...(notice.kind === 'poll' ? { options: strings(notice.options, 10, 60) } : {}) })),
    // The key the header is signed with (SPKI DER, base64): what a third-party source is added by (第九节).
    publicKey: str(json.publicKey, 200),
  }
}

/**
 * The official 下架表's sources marked malicious, by their key's fingerprint (第九节): [{ print, note, at }]. The app warns
 * about such a third-party source the player added; it does not remove it.
 */
export function badSourcesOf(json) {
  return (Array.isArray(json) ? json : [])
    .filter(entry => entry && /^[a-f0-9]{16}$/.test(str(entry.source)) && entry.reason === 'malicious')
    .slice(0, 1000)
    .map(entry => ({ print: entry.source, note: str(entry.note, 300), at: isoTime(entry.at) }))
}

/**
 * 下架表 → [{ id, versions (null: the whole item), reason, note, at, scriptsSha256 }]. It says which
 * items are marked; it is never a list of things to remove.
 */
export function cleanRevoked(json) {
  return (Array.isArray(json) ? json : [])
    .filter(entry => entry && ITEM_ID.test(str(entry.id)) && REVOKE_REASONS.includes(entry.reason))
    .slice(0, 20_000)
    .map(entry => ({
      id: entry.id,
      versions: Array.isArray(entry.versions) && entry.versions.length ? strings(entry.versions, 20, 40) : null,
      reason: entry.reason,
      note: str(entry.note, 300),
      at: isoTime(entry.at),
      scriptsSha256: strings(entry.scriptsSha256, 20, 64).filter(hash => HEX64.test(hash)),
      // A malicious one: the SHA-256 of each of its files (every version), written by the publish script, so an app that
      // never had it installed and no longer finds it listed still knows them (the reviewer's 第 8 条 on 838d06d).
      prints: strings(entry.prints, 200, 64).filter(hash => HEX64.test(hash)),
    }))
}

/**
 * authors.json → Map of key fingerprint (16 hex) → { handle, name, publicKey }. A former key of an author maps to
 * the same author with that key, so older versions still verify as theirs. An entry whose fingerprint is not its
 * key's is left out.
 */
export function cleanAuthors(json) {
  const authors = new Map()
  if (!json || typeof json !== 'object' || Array.isArray(json)) return authors
  for (const [print, entry] of Object.entries(json).slice(0, 50_000)) {
    if (!entry || typeof entry !== 'object' || !/^[a-z0-9][a-z0-9-]{0,31}$/.test(str(entry.handle))) continue
    const author = { handle: entry.handle, name: str(entry.name, 40) || entry.handle }
    if (keyPrint(str(entry.publicKey, 200)) === print) authors.set(print, { ...author, publicKey: entry.publicKey })
    for (const former of Array.isArray(entry.formerKeys) ? entry.formerKeys.slice(0, 20) : []) {
      const key = str(typeof former === 'string' ? former : former?.publicKey, 200)
      if (key && !authors.has(keyPrint(key))) authors.set(keyPrint(key), { ...author, publicKey: key, former: true })
    }
  }
  return authors
}

/** The bytes an author signs for one version of an item: its id, version and file. */
export const authorSigned = item => Buffer.from(['cicatavern-item', item.id, item.version, item.file.sha256].join('\n'))

/**
 * An item against authors.json: its key must be an author's whose handle is the one in its id, and a signature it
 * carries must be that author's. → the item with the author's own name, or null.
 */
export function checkAuthor(item, authors) {
  const author = authors.get(item.author.key)
  if (!author || author.handle !== item.author.handle) return null
  if (item.authorSig && !verifyHeader(authorSigned(item), item.authorSig, [author.publicKey])) return null
  return { ...item, author: { ...item.author, name: author.name }, authorSigned: Boolean(item.authorSig) }
}

/** The 下架表's entry that covers this version of an item, or null. */
export function revokedFor(revoked, id, version) {
  return revoked.find(entry => entry.id === id && (!entry.versions || entry.versions.includes(version))) ?? null
}

// ─── 依赖 (第十一节) ─────────────────────────────────────────────────────

/**
 * The features an item may ask for, and whether this app has each. All of them on every edition for
 * now but 扩展 (edition.mjs `extensions`, given by the caller); one a platform lacks goes here.
 */
export function appFeatures(edition = 'personal', { extensions = false } = {}) {
  void edition
  return { extensions, pluginMemoryV1: true, pluginCapacityV2: true, pluginOverlayV1: true, mvu: true, scripts: true, frames: true, template: true, statusBar: true, cover: true, game: true, vn: true, music: true, draw: true }
}

/** ">=1.0.0", "1.2.0", "<2.0.0"… against a version; an empty or unreadable range takes any. */
export function versionInRange(version, range) {
  const m = /^\s*(>=|<=|>|<|=)?\s*v?(\d+\.\d+\.\d+(?:-[0-9a-z.-]+)?)\s*$/i.exec(String(range ?? ''))
  if (!m) return true
  const order = compareVersions(version, m[2])
  return { '>=': order >= 0, '<=': order <= 0, '>': order > 0, '<': order < 0, '=': order === 0 }[m[1] ?? '>=']
}

/**
 * What an item needs of this app → { blocks, lacks, needs }.
 *   blocks: why it cannot be installed here, each { code, … }: 'app' (needs a newer version), 'feature'
 *           (a 必须 feature this platform has not), 'unknown-feature' (a 必须 feature this version does
 *           not know: update the app), 'cicapack' (not from the workshop yet), 'size'; for code (M2): 'remote'
 *           (loads code from the web: an official source takes none), 'unread' (an official item whose code no
 *           person has read), 'pack-scripts' (a content pack with code: only cards carry code for now); for an extension:
 *           'no-extensions' (this edition of the app has none: `features.extensions`), 'third-party-extension' (nobody
 *           has read it there; installing it from its file stays the player's own doing).
 *   lacks:  最好有 features missing here (it installs; these effects are absent). An unknown 最好有 one is ignored.
 *   needs:  every requirement with whether it is met, for the 详情's「需要」.
 * @param official - the item is the official source's.
 */
export function checkRequires(item, { version, features, official = false }) {
  const blocks = []
  const lacks = []
  const needs = []
  if (item.requires.app) {
    const met = compareVersions(version, item.requires.app) >= 0
    needs.push({ kind: 'app', need: item.requires.app, have: version, met })
    if (!met) blocks.push({ code: 'app', need: item.requires.app, have: version })
  }
  for (const [code, level] of Object.entries(item.requires.features)) {
    const known = Object.hasOwn(features, code)
    const met = known && features[code] === true
    if (!known && level === 'optional') continue
    needs.push({ kind: 'feature', code, level, met, known })
    if (met) continue
    if (level === 'required') blocks.push({ code: known ? 'feature' : 'unknown-feature', feature: code })
    else lacks.push(code)
  }
  if (item.type === 'extension') {
    if (!features.extensions) blocks.push({ code: 'no-extensions' })
    else if (!official) blocks.push({ code: 'third-party-extension' })
    // Its code is what it is: one listed with nothing said of a reading was read by nobody.
    else if (!item.scripts?.read) blocks.push({ code: 'unread' })
  } else if (item.scripts) {
    if (item.type !== 'card' && item.type !== 'mod' && item.type !== 'plugin') blocks.push({ code: 'pack-scripts' })
    else if (item.scripts.remote || item.scripts.uses.includes('remote')) blocks.push({ code: 'remote' })
    else if (official && !item.scripts.read) blocks.push({ code: 'unread' })
  }
  if (item.file.size > maxFileOf(item.file.name, official)) blocks.push({ code: 'size', size: item.file.size })
  return { blocks, lacks, needs }
}

// ─── what a file runs ───────────────────────────────────────────────────

/**
 * The code a file would run here, counted: Tavern Helper scripts, the HTML the page shows in a frame (a card's
 * openings, what regex puts in, a preset's or a regex set's too), 卡片界面代码 in a world book. → { helper, html }.
 * Read as scan.mjs reads a card (the same readers as import and the page): the tool that makes a source writes an
 * item's `scripts` from this, and an install checks the file against it again: a file with code in an item that
 * declares none is not installed.
 */
export function scriptSigns(type, json) {
  const data = json?.data && typeof json.data === 'object' ? json.data : json ?? {}
  const count = pieces => ({ helper: pieces.filter(piece => piece.where === 'script').length, html: pieces.filter(piece => piece.where !== 'script').length })
  // A pack's regex is code unless what it puts in is styles only (scan.mjs stylesOnly, the player's choice 2026-12-05).
  // Any markup counts here, framed or not (an <img> the page shows outside a frame still fetches its address).
  const packRegex = list => (Array.isArray(list) ? list : [])
    .map(script => String(script?.replaceString ?? ''))
    // Any that could take part in a tag: markup, an address in a style, something filled in right before a tag's name.
    .filter(text => (/[<>]|url\s*\(|@import/i.test(text) || assemblesTags(text)) && !stylesOnly(text))
    .map(code => ({ where: 'regex', code }))
  if (type === 'card') return count(codeOfCard(json))
  // A regex set as the import reads one (its scripts, whatever wraps them).
  if (type === 'regex') return count(packRegex(scriptsInFile(json)))
  // A preset as 导入 reads it (importOwnPreset, else normalizePreset; presetScriptsOf for its scripts), beside the file's
  // own fields in both shapes: the union counted, so no `format` value picks a reading the import does not use.
  if (type === 'preset') {
    let kept = null
    try {
      kept = importOwnPreset(json) ?? normalizePreset(json)
    } catch {}
    const regex = [kept?.regexScripts, json?.preset?.regexScripts, json?.extensions?.regex_scripts].flatMap(list => (Array.isArray(list) ? list : []))
    const scripts = new Set([...presetScriptsOf(json), ...helperScriptsOf(json?.extensions), ...(Array.isArray(json?.preset?.helperScriptList) ? json.preset.helperScriptList : [])].map(script => String(script?.content ?? '')).filter(Boolean))
    return { helper: scripts.size, html: new Set(packRegex(regex).map(piece => piece.code)).size }
  }
  // A world book as 导入 reads it (unwrapWorkspace, normalizeBook), beside the file's own fields.
  if (type === 'worldbook') {
    let kept = null
    try {
      kept = normalizeBook(unwrapWorkspace(json), 'x', { standalone: true })
    } catch {}
    return { helper: 0, html: new Set([...codeOfBook(kept), ...codeOfBook(data), ...codeOfBook(json), ...codeOfBook(unwrapWorkspace(json))].map(piece => piece.code)).size }
  }
  return { helper: 0, html: 0 }
}

export const runsCode = signs => signs.helper + signs.html > 0

// ─── what was installed, and whether it was changed since ───────────────

/** JSON with its keys in order, so the same content always gives the same text. */
export function stable(value) {
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`
  if (value && typeof value === 'object') return `{${Object.keys(value).sort().filter(key => value[key] !== undefined).map(key => `${JSON.stringify(key)}:${stable(value[key])}`).join(',')}}`
  return JSON.stringify(value ?? null)
}

// What the app keeps on a card beside its content: where it sits in the list, its pictures and voices, times.
const CARD_SETTINGS = ['id', 'media', 'worldbookIds', 'hasAvatar', 'group', 'archived', 'pinned', 'favorite', 'coverArt', 'importedAt', 'updatedAt', 'createdAt', 'fileSha256', 'filePrint',
  // The scripts switch and what the workshop said of them (plans/19 第八节 2): settings, not content.
  'scriptsOff', 'scriptsLock', 'workshopScripts', 'workshopPending', 'grantsEpoch']

// Changed whenever cardPrint would give another print for the same card (card-prints.mjs keeps them across starts).
export const CARD_PRINT_FORM = 1
/** The fingerprint of a card's content as kept here: what the player edits in 修改角色卡, not its settings. */
export function cardPrint(card) {
  const content = { ...card }
  for (const key of CARD_SETTINGS) delete content[key]
  if (content.book) content.book = { ...content.book, id: undefined }
  return sha256(stable(content))
}

/** The same for a worldbook, a preset, a 正则集 or 文风 (what `content` is, is the caller's: index.mjs). */
export const contentPrint = content => sha256(stable(content))

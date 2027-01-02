// 创作者工具包的检查和打包命令 (plans/35 第二节「检查命令」). This is the source: scripts/creator-kit.mjs build bundles it
// with the app's checks (server/workshop/checks.mjs) into one file, creator-kit/tools/cica-workshop.mjs, that runs on
// Node 18 or newer with nothing installed. It never touches an author key, the backend or the app's data: a 投稿 is
// made by the author in the app.
//
//   node cica-workshop.mjs check <file or folder> [--type <kind>] [--item <投稿信息.json>] [--json]
//   node cica-workshop.mjs pack <folder> [--out <file>] [--item <投稿信息.json>] [--json]
//   node cica-workshop.mjs new <kind or template> <folder>
//   node cica-workshop.mjs schema <kind>
//   node cica-workshop.mjs version
//
// The bundle gives this file what it carries (the templates, the schemas, the app's version) as the module
// 'kit:embedded'; the 'quickjs-emscripten' it imports is optional (the rules of a card's MVU variables are checked only
// when it is installed beside the tool).
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { APP_VERSION, KIT_FORMAT, SCHEMAS, TEMPLATES } from 'kit:embedded'
import { CHECK_CODES, checkItemFile } from '../server/workshop/checks.mjs'
import { FILES_LIST } from '../server/workshop/publish.mjs'
import { MOD_FORMAT, MOD_MANIFEST } from '../server/workshop/mods.mjs'
import { PACK_FORMAT, PACK_MANIFEST } from '../server/card-pack.mjs'
import { PRESET_FORMAT } from '../server/presets.mjs'
import { crcOf, zipParts } from '../server/update/zip.mjs'
import { initTemplates } from '../server/template.mjs'
import { maxFileOf, TYPES } from '../server/workshop/format.mjs'
import { REASONED } from '../web/shared/abilities.js'
import { withPluginHeader } from '../web/shared/kit-links.js'
import { EXTENSION_FORMAT } from '../server/extension-format.mjs'
import { checkExtensionFile } from '../server/workshop/extension-checks.mjs'
import { accessWords } from '../web/shared/extension-access.js'
import { createTag } from '../web/shared/i18n.js'
import { runAsCommand } from './run-as-command.mjs'

const TYPE_NAMES = { card: '角色卡', mod: 'mod', plugin: '插件', extension: '扩展', palette: '界面配色', theme: '主题', look: '状态栏外观', genre: '题材包', preset: '预设', regex: '正则集', worldbook: '世界书', style: '文风' }
const LEVEL_NAMES = { error: '错误', warn: '注意', info: '提示' }
// What a person still looks at in the review, whatever the program says (plans/35 第六节「检查放宽」).
const PEOPLE_LOOK = '审核时人还会看：图片和分级是否相符（缩略图、预览图不能有裸露）、是否涉及真人、是否搬运、代码做的事和写的理由是否一致、角色外观是否像未成年人。check 通过不等于审核一定通过。'
const FORMATS = { 'cicatavern-plugin': 'plugin', 'cicatavern-palette': 'palette', 'cicatavern-theme': 'theme', 'cicatavern-look': 'look', 'cicatavern-genre': 'genre', [MOD_FORMAT]: 'mod', [PRESET_FORMAT]: 'preset' }
// The format versions this tool knows; a newer one is a newer app's: the tool says to update itself.
const KNOWN_VERSIONS = { 'cicatavern-plugin': 1, 'cicatavern-palette': 1, 'cicatavern-theme': 1, 'cicatavern-look': 1, 'cicatavern-genre': 1, [MOD_FORMAT]: 1, [PACK_FORMAT]: 1 }
const SKIP = /^(\.|Thumbs\.db$|desktop\.ini$)/i

/** The kind a single file is, from its ending and (JSON) what it says it is. */
export function kindOfFile(name, bytes) {
  const ext = path.extname(name).toLowerCase()
  if (ext === '.png' || ext === '.cicapack') return 'card'
  if (ext === '.cicamod') return 'mod'
  if (ext === '.txt' || ext === '.md') return 'style'
  let json
  try {
    json = JSON.parse(bytes.toString('utf8').replace(/^﻿/, ''))
  } catch {
    return null
  }
  if (FORMATS[json?.format]) return FORMATS[json.format]
  if (Array.isArray(json?.prompts)) return 'preset'
  if (json?.spec || json?.data?.name || (typeof json?.first_mes === 'string' && typeof json?.name === 'string')) return 'card'
  if (json?.entries && typeof json.entries === 'object') return 'worldbook'
  if (Array.isArray(json) ? json.some(one => typeof one?.findRegex === 'string') : typeof json?.findRegex === 'string' || Array.isArray(json?.regex_scripts)) return 'regex'
  if (typeof json?.content === 'string' || typeof json?.text === 'string' || json?.sysprompt) return 'style'
  return null
}

/** Every file under a folder, its path inside with forward slashes; hidden files and system litter left out. */
async function filesOf(dir, base = dir) {
  const out = []
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (SKIP.test(entry.name)) continue
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) out.push(...(await filesOf(full, base)))
    else if (entry.isFile()) out.push({ path: path.relative(base, full).split(path.sep).join('/'), data: await readFile(full) })
  }
  return out.sort((a, b) => a.path.localeCompare(b.path))
}

// 扩展 (server/extensions.mjs): packed its own way, and checked as the review does it (server/workshop/extension-checks.mjs).
// One that is only handed from person to person need not say what it uses; one for the workshop must (--item).
const EXTENSION_MANIFEST = 'manifest.json'
// The author's own, not the extension's.
const EXTENSION_LEFT = /^(README|AGENTS|CLAUDE|GEMINI)(\.\w+)?\.md$|(^|\/)node_modules\/|\.cicaext$/i

/** Whether a folder, a .cicaext or its manifest.json is an extension's. */
async function isExtension(target) {
  if (/\.cicaext$/i.test(target)) return true
  const info = await stat(target).catch(() => null)
  const manifest = info?.isDirectory() ? path.join(target, EXTENSION_MANIFEST) : path.basename(target) === EXTENSION_MANIFEST ? target : ''
  if (!manifest) return false
  try {
    return JSON.parse((await readFile(manifest, 'utf8')).replace(/^\uFEFF/, '')).format === EXTENSION_FORMAT
  } catch {
    return false
  }
}

/** An extension's folder made into its .cicaext. → { name, data, notes } */
export async function packExtension(dir) {
  const all = await filesOf(dir)
  const files = all.filter(file => !EXTENSION_LEFT.test(file.path))
  const left = all.filter(file => EXTENSION_LEFT.test(file.path)).map(file => file.path)
  const when = new Date()
  const data = Buffer.concat(zipParts(files.map(file => ({ name: file.path, data: file.data, when, crc: crcOf(file.data) }))).parts)
  return { name: `${path.basename(path.resolve(dir))}.cicaext`, data, notes: left.length ? [`没打进去（写给人看的说明等）：${left.slice(0, 12).join('、')}${left.length > 12 ? ' 等' : ''}`] : [] }
}

/**
 * check for an extension: what the app says when it is installed, what its author most likely forgot, and what the
 * review looks for in its code. `item`: its 投稿信息, when it is for the workshop. → the report as check gives it
 */
export async function checkExtension(target, { item = null } = {}) {
  const info = await stat(target)
  const folder = info.isDirectory() ? target : path.basename(target) === EXTENSION_MANIFEST ? path.dirname(target) : ''
  const packed = folder ? await packExtension(folder) : { name: path.basename(target), data: await readFile(target), notes: [] }
  const { findings, extension: manifest, scan, files, print, bytes } = await checkExtensionFile({ name: packed.name, data: packed.data, item, max: maxFileOf('x.cicaext', true) })
  const notes = [...packed.notes]
  let extension = null
  if (manifest) {
    extension = {
      ...manifest, print, files: files.length, bytes, lines: scan.lines, libraries: scan.libraries,
      // Where each thing is used, for the author (or their agent) to go through.
      found: { access: Object.fromEntries(Object.entries(scan.uses).filter(([, list]) => list.length)), hosts: scan.hosts, addresses: scan.built, code: [...scan.remote, ...scan.dynamic] },
    }
    notes.push(`${manifest.name}（${manifest.id}）${manifest.release}：${files.length} 个文件，${bytes} 字节，自己写的代码 ${scan.lines} 行`)
    const words = accessWords({ t: createTag(null) })
    if (manifest.access) notes.push(`写明会用到：${Object.entries(manifest.access).map(([code, why]) => `${words[code]}（${why || '没写原因'}）`).join('、') || '（没有）'}；${manifest.hosts.length ? `连接 ${manifest.hosts.join('、')}` : '不联网'}`)
  }
  return { path: target, type: 'extension', extension, notes, findings, packed }
}

/** What a folder holds: a card (card.json or card.png) or a mod (mod.json). */
async function folderKind(dir) {
  if (existsSync(path.join(dir, MOD_MANIFEST))) return 'mod'
  if (existsSync(path.join(dir, 'card.json')) || existsSync(path.join(dir, 'card.png'))) return 'card'
  return null
}

/** The one work file of a folder that holds a single-file work (.json or .txt; README and notes left out), or null. */
async function singleFile(dir) {
  const files = (await readdir(dir, { withFileTypes: true })).filter(entry => entry.isFile() && /\.(json|txt)$/i.test(entry.name) && !SKIP.test(entry.name))
  return files.length === 1 ? path.join(dir, files[0].name) : null
}

// What a card's or a mod's zip carries (card-pack.mjs's layout): the card or mod.json, the manifest, a cover, and the
// folders of its parts. Anything else in the folder (README, the sources @file reads) stays out.
const PACKED_TOP = /^(card\.json|card\.png|mod\.json|cicatavern-pack\.json|cover\.(jpg|png|webp))$/
const PACKED_DIRS = ['roster', 'sprites', 'scenes', 'cgs', 'stickers', 'foes', 'skills', 'look', 'images']

/**
 * "@file <path>" anywhere in a JSON work (a plugin's script and page, a card's @frame-ui entry…): that file's words,
 * read from beside it (never above the folder). So code is written as .js and .html, not inside JSON strings.
 * → { json, used: [path] }
 */
export async function withFiles(json, dir) {
  const used = []
  const root = path.resolve(dir)
  const fill = async value => {
    if (typeof value === 'string' && value.startsWith('@file ')) {
      const want = value.slice(6).trim()
      const at = path.resolve(root, want)
      if (at !== root && !at.startsWith(root + path.sep)) throw new Error(`@file 只能读文件夹里的文件：${want}`)
      const text = await readFile(at, 'utf8').catch(() => null)
      if (text === null) throw new Error(`@file 要读的文件不在：${want}`)
      used.push(path.relative(root, at).split(path.sep).join('/'))
      return text
    }
    if (Array.isArray(value)) return Promise.all(value.map(fill))
    if (value && typeof value === 'object') return Object.fromEntries(await Promise.all(Object.entries(value).map(async ([key, one]) => [key, await fill(one)])))
    return value
  }
  return { json: await fill(json), used }
}

/** A JSON file's bytes with its @file parts put in (unchanged when it has none, or is not JSON). */
async function filled(bytes, dir) {
  let json
  try {
    json = JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/, ''))
  } catch {
    return { data: bytes, used: [] }
  }
  if (!JSON.stringify(json).includes('"@file ')) return { data: bytes, used: [] }
  const done = await withFiles(json, dir)
  return { data: Buffer.from(`${JSON.stringify(done.json, null, 2)}\n`), used: done.used }
}

/**
 * A folder made into what is handed in: a card's → .cicapack, a mod's → .cicamod (the files it carries, @file put in,
 * files.json worked out here, never by hand; a card's folder without cicatavern-pack.json gets the smallest one), a
 * single-file work's (a plugin with its src/, a 配色…) → its JSON with @file put in.
 * → { kind, name, data, notes }
 */
export async function packFolder(dir) {
  const kind = await folderKind(dir)
  if (!kind) {
    const single = await singleFile(dir)
    if (!single) throw new Error('文件夹里要有 card.json（或 card.png）、mod.json，或者只有一个作品的 .json 文件，才知道打成什么')
    const { data, used } = await filled(await readFile(single), dir)
    return { kind: null, name: `${path.basename(path.resolve(dir))}${path.extname(single)}`, data: withHeader(data), notes: used.length ? [`@file 放进去的：${used.join('、')}`] : [] }
  }
  const notes = []
  const all = (await filesOf(dir)).filter(file => file.path !== FILES_LIST)
  // Only the attachments the card names, never the rest of the author's files/ folder.
  const manifest = kind === 'card' && all.find(file => file.path === PACK_MANIFEST)
  const attached = new Set()
  if (manifest) {
    let names
    try {
      names = JSON.parse(manifest.data.toString('utf8').replace(/^\uFEFF/, ''))?.files
    } catch {
      // Leave an unreadable manifest to the pack check as before.
    }
    if (names && typeof names === 'object' && !Array.isArray(names)) {
      for (const name of Object.values(names)) if (typeof name === 'string') attached.add(`files/${name}`)
    }
  }
  const carried = file => PACKED_TOP.test(file.path) || PACKED_DIRS.some(folder => file.path.startsWith(`${folder}/`)) || attached.has(file.path)
  const files = all.filter(carried)
  const left = all.filter(file => !carried(file)).map(file => file.path)
  const used = []
  for (const file of files.filter(one => /\.json$/.test(one.path))) {
    const done = await filled(file.data, dir)
    file.data = done.data
    used.push(...done.used)
  }
  if (used.length) notes.push(`@file 放进去的：${[...new Set(used)].join('、')}`)
  const skipped = left.filter(name => !used.includes(name))
  if (skipped.length) notes.push(`没打进去（不是${kind === 'mod' ? ' mod' : '卡'}要带的文件）：${skipped.slice(0, 12).join('、')}${skipped.length > 12 ? ' 等' : ''}`)
  if (kind === 'card' && !files.some(file => file.path === PACK_MANIFEST)) {
    const cardName = files.some(file => file.path === 'card.json') ? 'card.json' : 'card.png'
    let name = path.basename(dir)
    try {
      const raw = JSON.parse(files.find(file => file.path === 'card.json')?.data.toString('utf8') ?? 'null')
      name = raw?.data?.name ?? raw?.name ?? name
    } catch {}
    files.push({ path: PACK_MANIFEST, data: Buffer.from(JSON.stringify({ format: PACK_FORMAT, version: 1, name, card: cardName, parts: [] }, null, 1)) })
    notes.push(`没有 ${PACK_MANIFEST}，写了一个最小的（不带立绘、场景图等）；要带图就照 spec/cicapack.md 写这个文件`)
  }
  const list = files.map(file => ({ path: file.path, size: file.data.length, sha256: createHash('sha256').update(file.data).digest('hex') }))
  const zipped = [...files.map(file => ({ name: file.path, data: file.data })), { name: FILES_LIST, data: Buffer.from(JSON.stringify({ format: 'cicatavern-pack-files', version: 1, files: list }, null, 1)) }]
  const when = new Date()
  const data = Buffer.concat(zipParts(zipped.map(file => ({ ...file, when, crc: crcOf(file.data) }))).parts)
  return { kind, name: `${path.basename(path.resolve(dir))}.${kind === 'mod' ? 'cicamod' : 'cicapack'}`, data, notes }
}

/**
 * A plugin's JSON with the kit's address at its top ($schema, $comment, made anew: plans/55 第四节), as the app's 导出
 * writes it; any other file as it is.
 */
function withHeader(data) {
  let json
  try {
    json = JSON.parse(data.toString('utf8').replace(/^\uFEFF/, ''))
  } catch {
    return data
  }
  if (json?.format !== 'cicatavern-plugin') return data
  return Buffer.from(`${JSON.stringify(withPluginHeader(json), null, 2)}\n`)
}

/** A file's format newer than this tool knows: the tool is older than the app the file was made for. */
function newerFormat(bytes, name) {
  if (!/\.json$/i.test(name)) return null
  try {
    const json = JSON.parse(bytes.toString('utf8').replace(/^﻿/, ''))
    const known = KNOWN_VERSIONS[json?.format]
    return known && Number(json.version) > known ? json.format : null
  } catch {
    return null
  }
}

let quickjs = null
/** QuickJS, when it is installed beside the tool (the MVU rules of a card run in it); null when not. */
async function withQuickJS() {
  if (quickjs !== null) return quickjs
  try {
    await initTemplates()
    quickjs = true
  } catch {
    quickjs = false
  }
  return quickjs
}

/**
 * What a work's code can do and needs, as check and pack both say it (plans/55 第三节): `uses` and `hosts` (its code's
 * abilities and the hosts it connects to; empty for no code), `requires` (a plugin's: { app, file, abilities }, the
 * oldest app it works in and why; null for other kinds), `requiredReasons` (with 投稿信息 given: the abilities it uses
 * that want a reason and have none there; null without).
 */
function codeReport({ scripts, requires }, kind, item) {
  const uses = scripts?.uses ?? []
  return {
    uses,
    hosts: scripts?.hosts ?? [],
    requires: kind === 'plugin' && requires ? { app: requires.app || null, file: requires.file || null, abilities: requires.abilities } : null,
    requiredReasons: item ? uses.filter(code => REASONED.includes(code) && !String(item.scriptsWhy?.[code] ?? '').trim()) : null,
  }
}

/** 投稿信息 (spec/item.md) from a file, for check's --item. */
export async function readItem(file) {
  try {
    const item = JSON.parse((await readFile(file, 'utf8')).replace(/^\uFEFF/, ''))
    if (!item || typeof item !== 'object' || Array.isArray(item)) throw new Error('不是一个对象')
    return item
  } catch (error) {
    throw new Error(`读不懂投稿信息 ${file}：${error.message}`)
  }
}

/**
 * check: what the checks say of a file or a folder. → { path, type, findings, notes, uses, hosts, requires, requiredReasons }
 * @param item - 投稿信息 (spec/item.md), when there is one: its scriptsWhy are checked against what the code can do.
 */
export async function check(target, { type = null, item = null } = {}) {
  const info = await stat(target)
  let name = path.basename(target)
  let data
  let kind = type
  const notes = []
  if (info.isDirectory()) {
    // As pack makes it: a card's or mod's zip, a single-file work's JSON with its @file parts put in.
    const packed = await packFolder(target)
    ;({ name, data } = packed)
    kind ??= packed.kind ?? kindOfFile(name, data)
    notes.push(...packed.notes, packed.kind ? `文件夹按 pack 的做法在内存里打包成 ${name} 再查` : `查的是 ${name}（pack 会打出的样子）`)
  } else {
    data = await readFile(target)
    // A JSON with @file parts: as pack would put them in, from beside it.
    if (/\.json$/i.test(name)) {
      const done = await filled(data, path.dirname(target))
      data = done.data
      if (done.used.length) notes.push(`@file 放进去的：${done.used.join('、')}`)
    }
    kind ??= kindOfFile(name, data)
  }
  if (!kind) {
    return { path: target, type: null, notes, ...codeReport({}, null, item), findings: [{ code: 'type-unknown', level: 'error', where: name, message: `认不出这是哪种作品：${name}`, fix: `${CHECK_CODES['type-unknown'].fix}用 --type 指定。` }] }
  }
  const extra = []
  const newer = newerFormat(data, name)
  if (newer) extra.push({ code: 'kit-outdated', level: 'warn', where: name, message: `文件的格式（${newer}）比这个工具新`, fix: CHECK_CODES['kit-outdated'].fix })
  if (kind === 'card' && !(await withQuickJS())) extra.push({ code: 'schema-skipped', level: 'info', where: name, message: '没装 QuickJS，卡里 MVU 变量规则（schema）的检查跳过了', fix: CHECK_CODES['schema-skipped'].fix })
  // A single card.json is a card file as SillyTavern reads it: checked as card.json (not a PNG).
  const checked = await checkItemFile({ type: kind, name: kind === 'card' && /\.json$/i.test(name) ? 'card.json' : name, data, item })
  const { findings, capacity } = checked
  if (checked.card?.assetPack?.manifestUrl) {
    notes.push(`服务器素材清单：${new URL(checked.card.assetPack.manifestUrl).host}。未联网，内容可由作者独立更新，下载时校验。`)
  } else if (checked.card?.assetPack) {
    const { version, files } = checked.card.assetPack
    const domains = [...new Set(files.map(f => new URL(f.url).host))]
    notes.push(`素材包 ${version}：${files.length} 份，${files.reduce((n, f) => n + f.size, 0)} 字节，来源：${domains.join('、')}。只检查了清单，下载时才会核对内容。`)
  }
  return { path: target, type: kind, ...(capacity ? { capacity } : {}), notes, ...codeReport(checked, kind, item), findings: [...extra, ...findings] }
}

function printExtension(report) {
  const lines = [`检查 ${report.path}（扩展）`, ...report.notes.map(note => `  · ${note}`)]
  for (const found of report.findings.filter(found => found.level !== 'info')) {
    lines.push(`${found.level === 'error' ? '✗' : '!'} ${LEVEL_NAMES[found.level]} [${found.code}] ${found.message}${found.where ? `（${found.where}）` : ''}`, `    怎么改：${found.fix}`)
  }
  const people = report.findings.filter(found => found.level === 'info')
  if (people.length) lines.push('审核时人会看的：', ...people.map(found => `  · [${found.code}] ${found.message}`))
  const { errors, warnings } = counts(report.findings)
  lines.push(errors ? `结果：${errors} 个错误。改完再查。` : `结果：没有错误${warnings ? `，${warnings} 个注意` : ''}。`)
  lines.push('这里只找得出该看的地方，不保证代码没问题。投到工坊的，审核时会有人读完你写的全部代码；不投的，把 .cicaext 直接发给用的人。')
  console.log(lines.join('\n'))
}

/** new: a copy of a built-in template into a folder that is empty or not there. */
export async function newFrom(which, dir) {
  const key = TEMPLATES[which] ? which : TEMPLATES[`${which}-basic`] ? `${which}-basic` : Object.keys(TEMPLATES).find(name => name === which || name.startsWith(`${which}`))
  if (!key) throw new Error(`没有这个样板：${which}。有：${Object.keys(TEMPLATES).join('、')}`)
  if (existsSync(dir) && (await readdir(dir)).length) throw new Error(`${dir} 不是空的：换一个文件夹`)
  for (const [file, base64] of Object.entries(TEMPLATES[key])) {
    const to = path.join(dir, ...file.split('/'))
    await mkdir(path.dirname(to), { recursive: true })
    await writeFile(to, Buffer.from(base64, 'base64'))
  }
  return { template: key, files: Object.keys(TEMPLATES[key]) }
}

const counts = findings => ({ errors: findings.filter(found => found.level === 'error').length, warnings: findings.filter(found => found.level === 'warn').length })

function printReport(report) {
  const lines = [`检查 ${report.path}${report.type ? `（${TYPE_NAMES[report.type] ?? report.type}）` : ''}`]
  if (report.capacity) lines.push(report.capacity.text)
  if (report.uses?.length || report.hosts?.length) lines.push(`代码能做：${report.uses.join('、') || '（没认出）'}${report.hosts.length ? `；连接：${report.hosts.join('、')}` : ''}`)
  if (report.requires?.app) lines.push(`最低要 CicaTavern ${report.requires.app}${report.requires.abilities ? `（用到了 ${report.requires.abilities.codes.join('、')}，${report.requires.abilities.version} 起）` : ''}`)
  if (report.requiredReasons?.length) lines.push(`投稿信息里还要写理由的能力：${report.requiredReasons.join('、')}`)
  for (const note of report.notes) lines.push(`  · ${note}`)
  // About the tool itself, not the work: with the notes.
  for (const found of report.findings.filter(found => found.code === 'schema-skipped')) lines.push(`  · ${found.message}：${found.fix}`)
  const shown = report.findings.filter(found => found.level !== 'info')
  const people = report.findings.filter(found => found.level === 'info' && found.code !== 'schema-skipped')
  for (const found of shown) {
    lines.push(`${found.level === 'error' ? '✗' : '!'} ${LEVEL_NAMES[found.level]} [${found.code}] ${found.message}${found.where ? `（${found.where}）` : ''}`)
    lines.push(`    怎么改：${found.fix}`)
  }
  if (people.length) {
    lines.push('审核时人会看的：')
    for (const found of people) lines.push(`  · [${found.code}] ${found.message}`)
  }
  const { errors, warnings } = counts(report.findings)
  lines.push(errors ? `结果：${errors} 个错误、${warnings} 个注意。有错误的投不了稿：照「怎么改」改完再查。` : `结果：没有错误${warnings ? `，${warnings} 个注意` : ''}。`)
  lines.push(PEOPLE_LOOK)
  console.log(lines.join('\n'))
}

const jsonReport = report => ({ tool: 'cica-workshop', version: APP_VERSION, kitFormat: KIT_FORMAT, ...report, ...counts(report.findings), peopleLook: PEOPLE_LOOK })

function options(args) {
  const out = { _: [] }
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--json') out.json = true
    else if (args[i].startsWith('--')) out[args[i].slice(2)] = args[++i]
    else out._.push(args[i])
  }
  return out
}

const USAGE = `CicaTavern 创作者工具包 ${APP_VERSION}
  node cica-workshop.mjs check <文件或文件夹> [--type <种类>] [--item <投稿信息.json>] [--json]
  node cica-workshop.mjs pack <文件夹> [--out <文件>] [--item <投稿信息.json>] [--json]
  node cica-workshop.mjs new <种类或样板> <文件夹>
  node cica-workshop.mjs schema <种类>
  node cica-workshop.mjs version
种类：${TYPES.join('、')}`

/** The command line. → the exit code: 0 done (no error found), 1 errors found, 2 could not run. */
export async function main(args) {
  const [command, ...rest] = args
  const opts = options(rest)
  try {
    if (command === 'version') {
      console.log(opts.json ? JSON.stringify({ version: APP_VERSION, kitFormat: KIT_FORMAT }) : `CicaTavern ${APP_VERSION}（创作者工具包，格式 ${KIT_FORMAT}）`)
      return 0
    }
    if (command === 'schema') {
      const schema = SCHEMAS[opts._[0]]
      if (!schema) throw new Error(`没有这种作品的 schema：${opts._[0] ?? ''}。有：${Object.keys(SCHEMAS).join('、')}`)
      console.log(JSON.stringify(schema, null, 2))
      return 0
    }
    if (command === 'new') {
      if (opts._.length < 2) throw new Error('要写样板和文件夹：new <种类或样板> <文件夹>')
      const made = await newFrom(opts._[0], opts._[1])
      console.log(`从样板 ${made.template} 复制了 ${made.files.length} 个文件到 ${opts._[1]}。改好以后：node cica-workshop.mjs check ${opts._[1]}`)
      return 0
    }
    if (command === 'check') {
      if (!opts._[0]) throw new Error('要写检查哪个文件或文件夹')
      if (opts.type === 'extension' || (!opts.type && (await isExtension(opts._[0])))) {
        const { packed: _packed, ...report } = await checkExtension(opts._[0], { item: opts.item ? await readItem(opts.item) : null })
        if (opts.json) console.log(JSON.stringify({ tool: 'cica-workshop', version: APP_VERSION, kitFormat: KIT_FORMAT, ...report, ...counts(report.findings) }, null, 1))
        else printExtension(report)
        return counts(report.findings).errors ? 1 : 0
      }
      if (opts.type && !TYPES.includes(opts.type)) throw new Error(`不认识的种类：${opts.type}`)
      const report = await check(opts._[0], { type: opts.type ?? null, item: opts.item ? await readItem(opts.item) : null })
      if (opts.json) console.log(JSON.stringify(jsonReport(report), null, 1))
      else printReport(report)
      return counts(report.findings).errors ? 1 : 0
    }
    if (command === 'pack') {
      if (!opts._[0]) throw new Error('要写打包哪个文件夹')
      if (await isExtension(opts._[0])) {
        const { packed, ...report } = await checkExtension(opts._[0], { item: opts.item ? await readItem(opts.item) : null })
        const out = opts.out ?? path.join(path.dirname(path.resolve(opts._[0])), packed.name)
        // One that would not install is not written. (One the workshop would not take is: it may be meant for no workshop.)
        const { errors, warnings } = counts(report.findings)
        const made = Boolean(report.extension)
        if (made) {
          await writeFile(out, packed.data)
          report.notes.unshift(`打包好了：${out}（${packed.data.length} 字节）。拖进 CicaTavern 的窗口就能装`)
        }
        if (opts.json) console.log(JSON.stringify({ tool: 'cica-workshop', version: APP_VERSION, kitFormat: KIT_FORMAT, ...report, errors, warnings, out: made ? out : null }, null, 1))
        else printExtension(report)
        return errors ? 1 : 0
      }
      const packed = await packFolder(opts._[0])
      const out = opts.out ?? path.join(path.dirname(path.resolve(opts._[0])), packed.name)
      await writeFile(out, packed.data)
      // What was written, checked again as it will be handed in.
      const report = await check(out, { type: packed.kind ?? opts.type ?? null, item: opts.item ? await readItem(opts.item) : null })
      report.notes.unshift(...packed.notes, `打包好了：${out}（${packed.data.length} 字节）`)
      if (opts.json) console.log(JSON.stringify({ ...jsonReport(report), out }, null, 1))
      else printReport(report)
      return counts(report.findings).errors ? 1 : 0
    }
    console.log(USAGE)
    return command ? 2 : 0
  } catch (error) {
    if (opts.json) console.log(JSON.stringify({ error: error.message }))
    else console.error(`出错了：${error.message}`)
    return 2
  }
}

/** Once all that `stream` was given has gone out (a write's callback comes after the writes before it). */
const flushed = stream => new Promise(resolve => {
  try {
    stream.write('', () => resolve())
  } catch {
    resolve()
  }
})

// Run as the command (not imported): exit when done, whatever is left waiting (the MVU sandbox keeps a timer), but
// only after what was printed has gone out. To a pipe, macOS (and Linux) write stdout later: exiting at once cut a long
// --json report short, or left nothing of it (the release check on a Mac). Never stuck waiting either: 10 s at most.
if (runAsCommand(import.meta.url)) {
  const code = await main(process.argv.slice(2))
  process.exitCode = code
  await Promise.race([Promise.all([flushed(process.stdout), flushed(process.stderr)]), new Promise(resolve => setTimeout(resolve, 10_000).unref())])
  process.exit(code)
}

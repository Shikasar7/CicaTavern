// 插件 (plans/19 第八节 5): global Tavern Helper scripts (global-scripts.mjs) and/or pages (a panel in the right column,
// a settings page or an overlay), with a list of what it may do that the app holds it
// to (card-scripts.mjs on the server, app.js on the page). A plugin is not a card's: it runs in every chat.
//
// Its scripts are kept with the other global scripts, each tagged with the plugin's id and named 「插件名/脚本名」, so
// one of the player's own never takes the place of one of a plugin's. The plugin itself (its name, its switch, what it
// may do, where it came from) is kept beside their list (`meta.plugins`), its pages in a file of their own. All of a
// plugin's frames ask and keep their answers as one: `plugin:<id>` (scriptPermissions.byPlugin).
//
// It comes in switched off, from the workshop or a file, and runs once the player has looked at what it may do and
// switched it on. One from a source that is not the official one, or from a file, is marked 未审核.
import path from 'node:path'
import { mkdir, readFile, readdir, rm } from 'node:fs/promises'
import { keptScripts } from './preset-scripts.mjs'
import { cleanEntry } from '../web/shared/frame-permissions.js'
import { globalPermissions, listOf, pluginPermissions, withGonePlugin, withPluginAnswers } from './global-scripts.mjs'
import { ABILITIES, scanPieces } from './workshop/scan.mjs'
import { contentPrint, MAX_FILE } from './workshop/format.mjs'
import { msg } from './i18n.mjs'
import { unpackedFileRefs, unpackedFileWords } from './file-refs.mjs'
import { pluginBase, versionIn } from '../web/shared/file-kind.js'
import { compareVersions, parseVersion } from './update/release.mjs'
import { appVersion as packageVersion } from './edition.mjs'
import { ABILITIES_SINCE, abilitiesSince } from '../web/shared/abilities.js'
import { withPluginHeader } from '../web/shared/kit-links.js'
import { httpError, newId, writeJson } from './store.mjs'
import { decideTransport, forgetTransport, grantPrint, transportGrants } from './transport-grants.mjs'

export const PLUGIN_FORMAT = 'cicatavern-plugin'
export const PLUGIN_PAGES = Object.freeze(['panel', 'settings', 'overlay'])
// A plugin file's limits, as cleanPluginFile keeps to them and the 创作者工具包's spec states them (workshop/fields.mjs).
export const PLUGIN_LIMITS = Object.freeze({ name: 40, about: 1000, title: 30, page: 2_000_000, scripts: 20, scriptChars: 8_000_000 })
const NAME_MAX = PLUGIN_LIMITS.name
const ABOUT_MAX = PLUGIN_LIMITS.about
const TITLE_MAX = PLUGIN_LIMITS.title
// Measure the original, not the subset kept by the shared preset importer.
export function pluginCapacity(json, bytes) {
  const scripts = Array.isArray(json.scripts) ? json.scripts : []
  const length = text => typeof text === 'string' ? text.length : 0
  const panel = length(json.pages?.panel?.html)
  const settings = length(json.pages?.settings?.html)
  const overlay = length(json.pages?.overlay?.html)
  const scriptChars = scripts.reduce((n, script) => n + length(script?.content), 0)
  const extended = panel > 500_000 || settings > 500_000 || overlay > 500_000 || scripts.length > 10
  const rows = [
    [msg`右栏面板 pages.panel.html`, panel, PLUGIN_LIMITS.page],
    [msg`设置页 pages.settings.html`, settings, PLUGIN_LIMITS.page],
    ...(overlay ? [[msg`悬浮页 pages.overlay.html`, overlay, PLUGIN_LIMITS.page]] : []),
    [msg`独立脚本`, scripts.length, PLUGIN_LIMITS.scripts, msg`段`],
    [msg`脚本正文合计`, scriptChars, PLUGIN_LIMITS.scriptChars],
    ...(bytes == null ? [] : [[msg`工坊 JSON（20 MiB）`, bytes, MAX_FILE, msg`字节`]]),
  ]
  const lines = rows.map(([label, used, limit, unit = msg`UTF-16 单位`]) =>
    `${label}：${used} / ${limit} ${unit}` + (used > limit ? msg`（超出 ${used - limit} ${unit}）` : ''))
  const errors = lines.filter((_, i) => rows[i][1] > rows[i][2])
  if (extended) lines.push(msg`超过旧版容量，请用支持扩容的新版安装。`)
  // Past nine tenths of a limit: the page asks before it installs one that is (web/plugins.js), as it does for `extended`.
  const near = rows.some(([, used, limit]) => used > limit * 0.9)
  return { panel, settings, overlay, scripts: scripts.length, scriptChars, bytes, extended, near, errors, text: lines.join('\n') }
}

/**
 * A plugin file's `release` (plans/44 第二节 5, all of it optional): { id: the work's 条目名 (no author before it), version:
 * the work's version (the file's own `version` is its format's), changes }. A part written wrong is passed over, with why
 * in `problems`, the file taken all the same. It tells an old copy of it and fills in the 发布 page, and is no proof of
 * anything: nothing is replaced, allowed or signed by it.
 */
export const RELEASE = Object.freeze({ id: '^[a-z0-9][a-z0-9-]{0,47}$', version: '^\\d{1,9}\\.\\d{1,9}\\.\\d{1,9}(-[0-9A-Za-z.-]{1,20})?$', changes: 600 })
export function releaseOf(json) {
  const given = json?.release
  const problems = []
  if (given === undefined || given === null) return { release: null, problems }
  if (!isRecord(given)) return { release: null, problems: [msg`release 要写成 { "id", "version", "changes" }，没有用上`] }
  const release = {}
  if (given.id !== undefined) {
    if (typeof given.id === 'string' && new RegExp(RELEASE.id).test(given.id)) release.id = given.id
    else problems.push(msg`release.id 要写条目名：小写字母、数字和连字符，最多 48 个，不带作者短名；这一项没有用上`)
  }
  if (given.version !== undefined) {
    if (typeof given.version === 'string' && new RegExp(RELEASE.version).test(given.version)) release.version = given.version
    else problems.push(msg`release.version 要写成 "1.0.0" 这样；这一项没有用上`)
  }
  if (given.changes !== undefined) {
    if (typeof given.changes === 'string' && given.changes.trim().length <= RELEASE.changes) {
      if (given.changes.trim()) release.changes = given.changes.trim()
    } else problems.push(msg`release.changes 要是 ${RELEASE.changes} 字以内的一段话；这一项没有用上`)
  }
  return { release: Object.keys(release).length ? release : null, problems }
}

/**
 * A plugin file's `requires` (plans/55 第二节, optional, the shape of a workshop item's): { app: the oldest CicaTavern it
 * works in, "3.2.0" }. Apart from `release.version` (the work's version) and `version` (the file format's). Written
 * wrong, it is passed over with why in `problems`. An app older than it refuses the file (one that knows the field: the
 * apps out before it do not read it; the workshop's own `requires.app` holds those back).
 */
export function requiresOf(json) {
  const given = json?.requires
  if (given === undefined || given === null) return { requires: null, problems: [] }
  if (!isRecord(given)) return { requires: null, problems: [msg`requires 要写成 { "app": "3.2.0" }，没有用上`] }
  if (given.app === undefined) return { requires: null, problems: [] }
  if (typeof given.app === 'string' && given.app.length <= 40 && parseVersion(given.app)) return { requires: { app: given.app.trim() }, problems: [] }
  return { requires: null, problems: [msg`requires.app 要写成 "3.2.0" 这样（最低要哪一版 CicaTavern）；这一项没有用上`] }
}

/** A read introduced after the original system capability: older 3.2.x can read a book but not the visible branch. */
export const PLUGIN_MEMORY_VERSION = '3.2.2'
export const needsPluginMemory = plugin => [...(plugin.scripts ?? []).map(one => one.content), ...Object.values(plugin.pages ?? {}).map(one => one.html)]
  .some(code => /\bCicaTavern\s*(?:\?\.|\.)\s*memory\s*(?:\?\.|\.)\s*(?:lineage|turns)\b|\bmemoryLineage\b/.test(code))

/** The newest of some versions ('' and unreadable ones passed over), or ''. */
export const newestVersion = versions => versions.filter(version => parseVersion(version)).reduce((top, version) => (!top || compareVersions(version, top) > 0 ? version : top), '')

/**
 * The oldest app a plugin works in, as far as can be told: the newest of what its file says (`requires.app`) and what
 * the abilities it uses need (those newer than the first app with abilities). → { app ('' for any), file (its
 * requires.app or ''), abilities ({ version, codes } of the newest it uses, or null) }.
 */
export function pluginNeedsApp(plugin, uses = scanPlugin(plugin)?.uses ?? []) {
  const since = abilitiesSince(uses)
  const abilities = needsPluginMemory(plugin) && (!since || compareVersions(since.version, PLUGIN_MEMORY_VERSION) < 0)
    ? { version: PLUGIN_MEMORY_VERSION, codes: ['pluginMemoryV1'] }
    : since && compareVersions(since.version, ABILITIES_SINCE) > 0 ? since : null
  const file = plugin?.requires?.app ?? ''
  return { app: newestVersion([file, abilities?.version ?? '']), file, abilities }
}

/** Throws when this app (`version`) is older than a plugin file asks for. */
export function refuseTooOld(requires, version) {
  if (requires?.app && version && compareVersions(version, requires.app) < 0) {
    throw Object.assign(httpError(400, msg`这个插件要 CicaTavern ${requires.app} 以上，现在是 ${version}：先更新应用`), { needsApp: requires.app })
  }
}

const MAX_PLUGINS = 30

const isRecord = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value)
const line = (value, max) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max)
// A plugin's name names its scripts (插件名/脚本名) and its frames' owner (global:插件名): no slash in it.
const cleanName = value => line(value, NAME_MAX).replace(/[/\\\u0000]/g, '-')

/**
 * A plugin file as it may be kept: { name, about, scripts, pages: { panel?: { title, html }, settings?: …, overlay?: … } }; null for
 * a file that is not one (no scripts and no pages, or not this format).
 */
export function cleanPluginFile(json) {
  if (!isRecord(json) || json.format !== PLUGIN_FORMAT) return null
  const { errors } = pluginCapacity(json)
  if (errors.length) throw httpError(400, errors.join('；'))
  const raw = json.scripts ?? []
  if (!Array.isArray(raw)) throw httpError(400, msg`scripts 必须是数组`)
  // Past a limit the whole file is refused (above). An item that is not one (a script with no text for content, a page
  // whose html is not text or is blank) is passed over and the rest installed, as before the limits were raised.
  const scripts = keptScripts(raw)
    .map((script, i) => ({ ...script, name: cleanName(script.name) || `脚本${i + 1}`, enabled: false }))
  const pages = {}
  for (const which of PLUGIN_PAGES) {
    const page = json.pages?.[which]
    if (!isRecord(page) || typeof page.html !== 'string' || !page.html.trim()) continue
    pages[which] = { title: line(page.title, TITLE_MAX), html: page.html }
  }
  if (!scripts.length && !Object.keys(pages).length) return null
  const { requires } = requiresOf(json)
  return { name: cleanName(json.name), about: String(json.about ?? '').trim().slice(0, ABOUT_MAX), scripts, pages, ...(requires ? { requires } : {}) }
}

/**
 * What a plugin's code can do, as scan.mjs reads a card's: its scripts and its pages, and the places it takes (a
 * panel, settings or overlay) by the pages it brings. → { count, server, page, uses, hosts, remote, sha256 } or null.
 */
export function scanPlugin(plugin) {
  const pieces = [
    ...plugin.scripts.map(script => ({ where: 'script', name: script.name, code: script.content })),
    ...PLUGIN_PAGES.filter(which => plugin.pages[which]).map(which => ({ where: 'page', name: which, code: plugin.pages[which].html })),
  ]
  const found = scanPieces(pieces, { plugin: true })
  if (!found) return null
  const uses = new Set(found.uses)
  for (const which of PLUGIN_PAGES) if (plugin.pages[which]) uses.add(which)
  // Buttons set in the script's own settings (not by its code) are buttons too.
  if (plugin.scripts.some(script => script.button?.buttons?.some(button => button.visible !== false))) uses.add('buttons')
  return { ...found, uses: ABILITIES.filter(code => uses.has(code)) }
}

/** The plugin's record as kept in `meta.plugins`, only what this file writes. */
function cleanRecord(record) {
  if (!isRecord(record) || typeof record.id !== 'string' || !record.name) return null
  const strings = value => (Array.isArray(value) ? value.filter(item => typeof item === 'string') : [])
  return {
    id: record.id,
    name: String(record.name),
    about: String(record.about ?? ''),
    // Held by the workshop for now (from the 成人源 with 成人内容 off, or 深渊区 while it is closed: hold): off, and what
    // its switch was before kept to be put back (`heldOn`).
    on: record.on === true && !HELD.includes(record.held),
    ...(HELD.includes(record.held) ? { held: record.held, heldOn: record.heldOn === true || (record.on === true && record.heldOn === undefined) } : {}),
    uses: strings(record.uses).filter(code => ABILITIES.includes(code)),
    hosts: strings(record.hosts),
    pages: Object.fromEntries(PLUGIN_PAGES.filter(which => isRecord(record.pages?.[which])).map(which => [which, { title: String(record.pages[which].title ?? '') }])),
    from: record.from === 'workshop' ? 'workshop' : 'file',
    unreviewed: record.unreviewed === true,
    ...(typeof record.locked === 'string' ? { locked: record.locked } : {}),
    installedAt: String(record.installedAt ?? ''),
    ...(record.updatedAt ? { updatedAt: String(record.updatedAt) } : {}),
    // Its first name, once it has another (keptNameOf).
    ...(typeof record.keyName === 'string' && record.keyName && record.keyName !== record.name ? { keyName: record.keyName } : {}),
    // The version its file or its file's name says, to fill in the 发布 page.
    ...(/^\d+\.\d+\.\d+$/.test(record.fileVersion ?? '') ? { fileVersion: record.fileVersion } : {}),
    // What its file said of its release (releaseOf).
    ...(releaseOf(record).release ? { release: releaseOf(record).release } : {}),
    // The oldest app its file says it works in (requiresOf), passed on with it.
    ...(requiresOf(record).requires ? { requires: requiresOf(record).requires } : {}),
  }
}

const HELD = ['adult', 'abyss']

// How many of a plugin's earlier selves are kept to go back to (撤销 after a replacement).
const BACKUPS_KEPT = 3

/**
 * The name a plugin's scripts' variables and their storage on chats are kept under (「原来的名字/脚本名」, under the
 * plugin's id: web/card-scripts.js keyOfScript, card-scripts.mjs keyOf). Its first name, whatever it is called since:
 * the variables are in every browser that opened it, where nothing could move them all to a new name. Read off its
 * scripts too (`keptAs`): an older version of the app on another device, synced with, passes those on and not the record's.
 */
export function keptNameOf(plugin, scripts = []) {
  if (plugin.keyName) return plugin.keyName
  // No plugin's name has a slash (cleanName): what is before the first one.
  const kept = scripts.find(script => script.plugin === plugin.id && typeof script.keptAs === 'string' && script.keptAs.includes('/'))
  return kept ? kept.keptAs.slice(0, kept.keptAs.indexOf('/')) : plugin.name
}

/**
 * The names `scripts` (a plugin's, as its new file has them) keep their things under, after the plugin's: each goes on
 * with what the script here it is the next version of had: the one of its name, else the only one that is its name apart
 * from the version (「主程序 0.40」 → 「主程序 0.41」); a script that is new, under its own. Never two under one.
 * Several of one name follow each other in their order.
 * @param old - the plugin's scripts here, each { own (its name in the plugin), kept (what it keeps its things under) }.
 */
export function keptScriptNames(scripts, old) {
  const names = scripts.map(script => String(script.name))
  const left = [...old]
  const take = own => {
    const at = left.findIndex(one => one.own === own)
    return at < 0 ? undefined : left.splice(at, 1)[0].kept
  }
  const out = names.map(take)
  const baseOf = name => pluginBase(name)
  names.forEach((name, i) => {
    const base = baseOf(name)
    if (out[i] !== undefined || !base) return
    const before = left.filter(one => baseOf(one.own) === base)
    if (before.length !== 1 || names.filter((one, n) => out[n] === undefined && baseOf(one) === base).length !== 1) return
    out[i] = take(before[0].own)
  })
  const used = new Set(out.filter(one => one !== undefined))
  return out.map((kept, i) => {
    if (kept !== undefined) return kept
    let own = names[i]
    for (let n = 2; used.has(own); n++) own = `${names[i]} (${n})`
    used.add(own)
    return own
  })
}

/** What a new version can do that the one kept could not: { uses, hosts }, as a workshop update counts it (moreThan). */
export const moreOf = (found, old) => ({
  uses: (found?.uses ?? []).filter(code => !old.uses.includes(code)),
  hosts: (found?.hosts ?? []).filter(host => !(old.hosts ?? []).includes(host)),
})

/** `incoming` in the places of what `local` has apart from what stays here (`stays`), which keeps its place in the list. */
export function weave(local, stays, incoming) {
  const rest = [...incoming]
  const out = []
  for (const one of local) {
    if (stays(one)) out.push(one)
    else if (rest.length) out.push(rest.shift())
  }
  return [...out, ...rest]
}

/** The plugins kept in the global scripts' list (store.getGlobalScripts), cleaned. */
export const pluginsOf = meta => (Array.isArray(meta?.plugins) ? meta.plugins.map(cleanRecord).filter(Boolean) : [])

/** The owner key a plugin's frames ask and keep their answers as (app.js, card-scripts.js). */
export const pluginOwner = id => `plugin:${id}`

/**
 * What the plugin a global script belongs to may do: a Set of abilities, or null for one of the player's own scripts
 * (which may do what any global script may).
 */
export function allowedOf(meta, pluginId) {
  if (!pluginId) return null
  const plugin = pluginsOf(meta).find(one => one.id === pluginId)
  return new Set(plugin ? plugin.uses : [])
}

/**
 * The plugins from files a file called `name` may be a new version of, the first of these that finds any: the same
 * `release.id` (its file's, or the 条目名 it was published as from here); the same name; the same name apart from its
 * version (there may be several). → [{ plugin, by: 'release' | 'name' | 'version' }].
 */
export function matchesFor(plugins, { name, release = '', published = new Map() }) {
  const own = plugins.filter(one => one.from === 'file')
  const told = release ? own.filter(one => (published.get(one.id) ?? one.release?.id) === release) : []
  if (told.length) return told.map(plugin => ({ plugin, by: 'release' }))
  const named = own.filter(one => one.name === name)
  if (named.length) return named.map(plugin => ({ plugin, by: 'name' }))
  const base = pluginBase(name)
  return base ? own.filter(one => pluginBase(one.name) === base).map(plugin => ({ plugin, by: 'version' })) : []
}

/**
 * @param onChanged - () after the scripts changed: the sandbox closes and the pages read them again (http.mjs).
 */
/** @param appVersion - this app's version: a file asking for a newer one is refused (requires.app). */
export function createPlugins(store, { onChanged = () => {}, appVersion = packageVersion() } = {}) {
  const pagesFile = path.join(store.dirs.root, 'plugin-pages.json')
  const readPages = () => readFile(pagesFile, 'utf8').then(JSON.parse).then(value => (isRecord(value) ? value : {}), () => ({}))
  const savePages = async pages => (Object.keys(pages).length ? writeJson(pagesFile, pages) : rm(pagesFile, { force: true }))
  let queue = Promise.resolve()
  /** One change at a time: (meta, scripts, pages) → result; what it leaves in them is saved. */
  const change = edit => {
    const next = queue.then(async () => {
      const meta = await store.getGlobalScripts()
      const scripts = await store.getGlobalScriptTexts()
      const pages = await readPages()
      const on = meta.helperList.map(item => item?.on === true)
      const state = { meta, scripts, on, pages, plugins: pluginsOf(meta) }
      const result = await edit(state)
      // Each plugin's scripts follow its switch; a locked one's stay off.
      const byId = new Map(state.plugins.map(plugin => [plugin.id, plugin]))
      state.on = state.scripts.map((script, i) => (script.plugin ? byId.get(script.plugin)?.on === true && !byId.get(script.plugin)?.locked : state.on[i] === true))
      await store.saveGlobalScriptTexts(state.scripts)
      await savePages(state.pages)
      await store.saveGlobalScripts({ ...state.meta, helperList: listOf(state.scripts, state.on), helperReadAt: new Date().toISOString(), plugins: state.plugins })
      onChanged()
      return result
    })
    queue = next.catch(() => {})
    return next
  }
  const find = (plugins, id) => {
    const plugin = plugins.find(one => one.id === id)
    if (!plugin) throw httpError(404, msg`没有这个插件`)
    return plugin
  }

  /** A name no other plugin has (nor had first: what it kept under it is still its own), and none of the player's own scripts is named as. */
  function freeName(state, wanted, except = null) {
    const base = cleanName(wanted) || msg`插件`
    const taken = name => state.plugins.some(one => one.id !== except && (one.name === name || keptNameOf(one, state.scripts) === name))
      || state.scripts.some(script => !script.plugin && (script.name === name || String(script.name).startsWith(`${name}/`)))
    let name = base
    for (let n = 2; taken(name); n++) name = `${base.slice(0, NAME_MAX - 4)} (${n})`
    return name
  }

  /**
   * A plugin's scripts and pages set in `state`, where its old ones stood (or at the end), each script named 「插件名/脚本名」
   * and, when it or its plugin has been called something else, with the name it keeps its things under (`keptAs`).
   */
  function setContent(state, { id, name, keyName, scripts, pages }) {
    const was = state.plugins.find(one => one.id === id)
    const kept = keptScriptNames(scripts, state.scripts.filter(script => script.plugin === id && was).map(script => {
      const own = String(script.name).slice(was.name.length + 1)
      return { own, kept: typeof script.keptAs === 'string' ? script.keptAs.slice(script.keptAs.indexOf('/') + 1) : own }
    }))
    const named = scripts.map((script, i) => {
      const [now, keptAs] = [`${name}/${script.name}`, `${keyName}/${kept[i]}`]
      return { ...script, name: now, plugin: id, ...(keptAs !== now ? { keptAs } : {}) }
    })
    const at = state.scripts.findIndex(script => script.plugin === id)
    const keptIndexes = state.scripts.map((script, i) => i).filter(i => state.scripts[i].plugin !== id)
    const before = keptIndexes.filter(i => at < 0 || i < at)
    const after = keptIndexes.filter(i => at >= 0 && i > at)
    const others = i => state.scripts[i]
    const on = state.on
    state.scripts = [...before.map(others), ...named, ...after.map(others)]
    state.on = [...before.map(i => on[i]), ...named.map(() => false), ...after.map(i => on[i])]
    if (state.scripts.length > 40) throw httpError(400, msg`安装后共 ${state.scripts.length} 个全局脚本，上限 40，超出 ${state.scripts.length - 40} 个`)
    state.pages = { ...state.pages, [id]: Object.fromEntries(Object.entries(pages).map(([which, page]) => [which, page.html])) }
    if (!Object.keys(pages).length) delete state.pages[id]
  }

  // ─── its earlier selves ───
  const backupsDir = path.join(store.dirs.root, 'plugin-backups')
  const backupDir = id => path.join(backupsDir, String(id).replace(/[^\w-]/g, '_'))
  const backupsOf = async id => (await readdir(backupDir(id)).catch(() => [])).filter(name => /^[\dTZ-]+\.json$/.test(name)).sort()
  /**
   * The plugin as it stands in `state`, kept before it is replaced: a plugin file like any other (the player may read it
   * in again by hand), with its record and answers beside (`backup`) for 撤销, and what this device said to its request
   * hooks (transport-grants.mjs: kept apart from the answers, as 多端同步 does not carry it). → its name.
   */
  async function keepBackup(state, plugin, put) {
    await mkdir(backupDir(plugin.id), { recursive: true })
    const last = (await backupsOf(plugin.id)).at(-1) ?? ''
    let name = ''
    for (let at = Date.now(); !name || name <= last; at++) name = `${new Date(at).toISOString().replace(/[:.]/g, '-')}.json`
    await writeJson(path.join(backupDir(plugin.id), name), { ...fileFrom(plugin, state.scripts, state.pages), backup: { record: plugin, answers: pluginPermissions(state.meta)[plugin.id] ?? null, transport: (await transportGrants(store))[plugin.id] ?? null, put } })
    for (const old of (await backupsOf(plugin.id)).slice(0, -BACKUPS_KEPT)) await rm(path.join(backupDir(plugin.id), old), { force: true })
    return name
  }

  /** A plugin's file, from its record, the scripts and the pages. */
  function fileFrom(plugin, scripts, pages) {
    const html = pages[plugin.id] ?? {}
    return {
      format: PLUGIN_FORMAT,
      version: 1,
      name: plugin.name,
      about: plugin.about,
      ...(plugin.requires ? { requires: { ...plugin.requires } } : {}),
      scripts: scripts.filter(script => script.plugin === plugin.id).map(({ plugin: _id, keptAs: _kept, ...script }) => ({ ...script, name: String(script.name).slice(plugin.name.length + 1), enabled: true })),
      pages: Object.fromEntries(Object.entries(plugin.pages).map(([which, page]) => [which, { title: page.title, html: html[which] ?? '' }])),
    }
  }

  /**
   * The plugin in `json` put in (a new one, or `replace`'s new version in its place, its switch and answers kept).
   * → its record, with `backup` (undo) when `backup` was asked for. `from`: 'workshop' | 'file'; `unreviewed` for one
   * nobody reviewed. `rename`: a replacement takes the file's name (what it keeps stays: keptNameOf); else the old one's.
   */
  // `off`: a replacement that can do more comes in switched off, and what the player let the old one do (自己发送、调用模型、
  // 联网) is asked again; written so in one go, never on for a moment (the reviewer's 第 3 条, 2026-12-06).
  function put(json, { name = '', replace = null, from = 'file', unreviewed = true, off = false, rename = false, backup = false, fileVersion = '' } = {}) {
    const plugin = cleanPluginFile(json)
    if (!plugin) throw httpError(400, msg`这不是 CicaTavern 的插件文件`)
    refuseTooOld(plugin.requires, appVersion)
    return change(async state => {
      const old = replace ? find(state.plugins, replace) : null
      if (!old && state.plugins.length >= MAX_PLUGINS) throw httpError(409, msg`最多装 ${MAX_PLUGINS} 个插件，先卸载几个用不着的`)
      const id = old?.id ?? newId().slice(0, 15)
      const pluginName = old && !(rename && (name || plugin.name)) ? old.name : freeName(state, name || plugin.name, old?.id)
      const keyName = old ? keptNameOf(old, state.scripts) : pluginName
      const was = { scripts: state.scripts, pages: state.pages, meta: state.meta }
      setContent(state, { id, name: pluginName, keyName, scripts: plugin.scripts, pages: plugin.pages })
      const found = scanPlugin(plugin)
      const now = new Date().toISOString()
      const record = cleanRecord({
        id,
        name: pluginName,
        about: plugin.about,
        // A new one comes in off; a new version keeps the player's switch (the workshop asks first when it can do more).
        on: old && !off ? old.on : false,
        uses: found?.uses ?? [],
        hosts: found?.hosts ?? [],
        pages: plugin.pages,
        from,
        unreviewed,
        ...(old?.locked ? { locked: old.locked } : {}),
        installedAt: old?.installedAt ?? now,
        ...(old ? { updatedAt: now } : {}),
        keyName,
        fileVersion,
        release: releaseOf(json).release,
        requires: plugin.requires,
      })
      // Nothing is changed before what was there is kept.
      const kept = old && backup ? await keepBackup(was, old, { at: now, off }) : ''
      state.plugins = old ? state.plugins.map(one => (one.id === id ? record : one)) : [...state.plugins, record]
      if (old && off) {
        state.meta.scriptPermissions = withPluginAnswers(state.meta, old.id, null)
        // And what this device said to its request hooks (transport-grants.mjs).
        await forgetTransport(store, old.id)
      }
      return kept ? { ...record, backup: kept } : record
    })
  }

  /**
   * 撤销 a replacement: the plugin as `backup` kept it (its file, name, switch and answers). Refused once it has been
   * replaced again, or the backup is gone. What the player said since stays said: a plugin they switched off, a
   * permission they refused, one marked malicious meanwhile is not turned on again by it.
   */
  function undo(id, backup) {
    return change(async state => {
      const now = find(state.plugins, id)
      const file = /^[\dTZ-]+\.json$/.test(String(backup)) ? await readFile(path.join(backupDir(id), backup), 'utf8').then(JSON.parse).catch(() => null) : null
      const kept = file?.backup
      const plugin = kept?.record?.id === id ? cleanPluginFile(file) : null
      if (!plugin) throw httpError(404, msg`换掉的那一版没有留下备份，撤销不了`)
      if (now.updatedAt !== kept.put?.at) throw httpError(409, msg`「${now.name}」后来又换过一次，这次撤销不了`)
      const old = cleanRecord(kept.record)
      const name = freeName(state, old.name, id)
      const keyName = keptNameOf(now, state.scripts)
      setContent(state, { id, name, keyName, scripts: plugin.scripts, pages: plugin.pages })
      const record = cleanRecord({ ...old, name, keyName, on: old.on && (kept.put.off === true || now.on), ...(now.locked ? { locked: now.locked, on: false } : {}), updatedAt: new Date().toISOString() })
      state.plugins = state.plugins.map(one => (one.id === id ? record : one))
      const said = pluginPermissions(state.meta)[id] ?? {}
      state.meta.scriptPermissions = withPluginAnswers(state.meta, id, kept.put.off === true ? withRefusals(kept.answers ?? {}, said) : said)
      // Its request hooks' answer, forgotten by that replacement: back too when it was given to the plugin as it comes
      // back (when it was put in, what it may do); one refused since stays refused.
      if (kept.put.off === true && kept.transport?.print === grantPrint(record)) {
        const since = (await transportGrants(store))[id]?.decision
        await decideTransport(store, record, since === 'deny' ? 'deny' : kept.transport.decision)
      }
      await rm(path.join(backupDir(id), backup), { force: true })
      return record
    })
  }
  /** `answers` with what `said` refuses since. */
  function withRefusals(answers, said) {
    const out = cleanEntry(answers)
    for (const [kind, answer] of Object.entries(cleanEntry(said))) {
      if (answer === 'deny') out[kind] = 'deny'
      else if (isRecord(answer)) out[kind] = { ...out[kind], ...Object.fromEntries(Object.entries(answer).filter(([, one]) => one === 'deny')) }
    }
    return out
  }

  return {
    /** Every plugin: { id, name, about, on, uses, hosts, pages, from, unreviewed, locked?, scripts: [names] }. */
    async list() {
      await queue
      const meta = await store.getGlobalScripts()
      const scripts = await store.getGlobalScriptTexts()
      return pluginsOf(meta).map(plugin => ({ ...plugin, scripts: scripts.filter(script => script.plugin === plugin.id).map(script => script.name) }))
    },
    async get(id) {
      return find(await this.list(), id)
    },
    put,
    undo,
    /**
     * A plugin file read in by the player (设置 → 更多 → 插件 → 从文件安装…): unreviewed. The same plugin read in again
     * (the plugin guide's finding, 2026-12-06: it came in a second time as 「名字 (2)」, its settings, kept by name, left
     * behind): `check` says which plugins from files it may be the new version of (matchesFor), nothing put in, each with
     * what the new one can do more; `replace` puts it in that one's place, its switch and settings kept, its name the
     * file's, the old one kept to go back to (`backup`). With both, that one is the match whatever it is called
     * (从文件更新…). If the new one can do more, it is switched off to be looked at again (`turnedOff`). One from the
     * workshop is updated there, not replaced from a file.
     * @param fileName - the file's own name: its version, when the plugin's name has none.
     * @param published - plugin id → the 条目名 it was last published as from here (to tell it by the file's `release.id`).
     */
    async importJson(json, name, { check = false, capacity = false, replace = null, fileName = '', published = new Map() } = {}) {
      const bytes = check && capacity ? Buffer.byteLength(typeof json === 'string' ? json : JSON.stringify(json)) : 0
      if (typeof json === 'string') {
        try {
          json = JSON.parse(json.replace(/^﻿/, ''))
        } catch {
          throw httpError(400, msg`读不懂这个 JSON 文件。`)
        }
      }
      // Made with the creator kit and never packed (随手记 1.0.0, 2026-12-08): its scripts are "@file …" words.
      const refs = unpackedFileRefs(json)
      if (refs.length) throw httpError(400, unpackedFileWords(refs, '.json'))
      const plugin = cleanPluginFile(json)
      if (!plugin) throw httpError(400, msg`这不是 CicaTavern 的插件文件`)
      refuseTooOld(plugin.requires, appVersion)
      const { release } = releaseOf(json)
      const problems = [...releaseOf(json).problems, ...requiresOf(json).problems]
      const listed = await this.list()
      const found = scanPlugin(plugin)
      const old = replace ? listed.find(one => one.id === replace) : null
      if (replace && (!old || old.from !== 'file')) throw httpError(409, msg`只能替换从文件装的插件；从工坊装的到工坊里更新`)
      if (check) {
        const matches = (old ? [{ plugin: old, by: 'picked' }] : matchesFor(listed, { name: name || plugin.name, release: release?.id ?? '', published }))
          .map(({ plugin: one, by }) => ({ id: one.id, name: one.name, by, on: one.on, more: moreOf(found, one) }))
        const same = matches.find(one => one.by === 'name')
        return { ...(capacity ? { capacity: pluginCapacity(json, bytes) } : {}), name: name || plugin.name, ...(plugin.requires ? { requires: plugin.requires } : {}), same: same ? { id: same.id, name: same.name } : null, matches, ...(problems.length ? { problems } : {}) }
      }
      const fileVersion = versionIn(plugin.name) || versionIn(fileName)
      if (!old) return { ...(await put(json, { name, from: 'file', unreviewed: true, fileVersion })), ...(problems.length ? { problems } : {}) }
      const more = moreOf(found, old)
      const off = more.uses.length > 0 || more.hosts.length > 0
      const saved = await put(json, { name, from: 'file', unreviewed: true, replace, off, rename: true, backup: true, fileVersion })
      return { ...saved, was: old.name, ...(problems.length ? { problems } : {}), ...(off && old.on ? { turnedOff: true } : {}) }
    },
    /**
     * What the workshop found it may do, after it is put in (the source's list and the app's own reading, together),
     * and whether it was reviewed. `resetGrants`: a new version that can do more is asked again what the player let
     * it do (自己发送、调用模型、联网).
     */
    setAbilities(id, { uses, hosts, unreviewed, resetGrants = false }) {
      return change(async state => {
        const plugin = find(state.plugins, id)
        state.plugins = state.plugins.map(one => (one.id === id ? { ...one, uses: ABILITIES.filter(code => uses.includes(code)), hosts: [...hosts], from: 'workshop', unreviewed } : one))
        if (resetGrants) {
          state.meta.scriptPermissions = withPluginAnswers(state.meta, plugin.id, null)
          await forgetTransport(store, plugin.id)
        }
        return find(state.plugins, id)
      })
    },
    /** Its switch. A plugin marked malicious stays off unless the player turns it on knowingly. */
    setOn(id, on, { knowingly = false } = {}) {
      return change(state => {
        const plugin = find(state.plugins, id)
        if (on && plugin.locked && !knowingly) throw Object.assign(httpError(409, msg`这个插件被工坊标为恶意内容，已经关掉`), { locked: plugin.locked })
        if (on && plugin.held) throw Object.assign(httpError(409, plugin.held === 'abyss' ? msg`这个插件来自深渊区：在工坊的「源」里开启深渊区后才能打开` : msg`这个插件是成人内容：在工坊里打开成人内容后才能打开`), { held: plugin.held })
        // Held: the switch it will have back is what is set now.
        state.plugins = state.plugins.map(one => (one.id === id ? { ...one, on: on === true, ...(one.held ? { heldOn: on === true } : {}), ...(on && knowingly ? { locked: undefined } : {}) } : one)).map(cleanRecord)
        return find(state.plugins, id)
      })
    },
    /**
     * Held by the workshop (`reason` 'adult' | 'abyss', the reviewer's M3 on 153d2cf), or no longer (null): off while
     * held, its switch as it was put back after. → its record.
     */
    hold(id, reason) {
      return change(state => {
        const plugin = find(state.plugins, id)
        const why = HELD.includes(reason) ? reason : null
        if ((plugin.held ?? null) === why) return plugin
        state.plugins = state.plugins.map(one => {
          if (one.id !== id) return one
          if (why) return cleanRecord({ ...one, held: why, heldOn: one.held ? one.heldOn === true : one.on === true, on: false })
          const { held: _held, heldOn, ...rest } = one
          // One locked meanwhile stays off (the reviewer's L-a on b730d1a).
          return cleanRecord({ ...rest, on: heldOn === true && !one.locked })
        })
        return find(state.plugins, id)
      })
    },
    /** A malicious 下架: off, and held off (setOn). */
    lock(id, reason) {
      return change(state => {
        find(state.plugins, id)
        // Held too: what it would come back as is off as well (the reviewer's L-a on b730d1a).
        state.plugins = state.plugins.map(one => (one.id === id ? { ...one, on: false, locked: reason, ...(one.held ? { heldOn: false } : {}) } : one))
        return find(state.plugins, id)
      })
    },
    /** Out with its scripts, its pages and what the player let it do. */
    remove(id) {
      return change(async state => {
        const plugin = find(state.plugins, id)
        const scriptsBefore = state.scripts
        const keep = state.scripts.map((script, i) => i).filter(i => state.scripts[i].plugin !== id)
        state.scripts = keep.map(i => state.scripts[i])
        state.on = keep.map(i => state.on[i])
        state.plugins = state.plugins.filter(one => one.id !== id)
        delete state.pages[id]
        state.meta.scriptPermissions = withPluginAnswers(state.meta, plugin.id, null)
        await forgetTransport(store, plugin.id)
        // What it kept before it was kept by id is under its first name.
        const name = keptNameOf(plugin, scriptsBefore)
        // Remembered as gone in the same write, before the pages are told (the reviewer's L3-b on e1f3ca7), with the
        // player's own scripts named under it now: theirs is kept wherever its storage is cleared (gonePluginsOf).
        const mine = state.scripts.filter(script => !script.plugin && String(script.name).startsWith(`${name}/`)).map(script => String(script.name))
        state.meta = withGonePlugin(state.meta, { id: plugin.id, name, keep: mine })
        await rm(backupDir(id), { recursive: true, force: true }).catch(() => {})
        return { ok: true, gone: { id: plugin.id, name, keep: mine } }
      })
    },
    /** One of its pages, as HTML ('' for none). */
    async page(id, which) {
      await queue
      return String((await readPages())[id]?.[which] ?? '')
    },
    /**
     * The file it came in as, from what is kept (to publish it, or pass it on), with the kit's address at its top
     * ($schema, $comment: made anew each time, passed over when read in).
     */
    async fileOf(id) {
      const plugin = await this.get(id)
      return withPluginHeader(fileFrom(plugin, await store.getGlobalScriptTexts(), await readPages()))
    },
    /**
     * 导出: its file, with its `release` so it is known again when it comes back changed: what it was published as from
     * here (`published` { slug, version }) and the version it is now (the file's own when above that); else its own.
     */
    async exportOf(id, published = null) {
      const plugin = await this.get(id)
      const { $schema, $comment, format, version, name, about, ...rest } = await this.fileOf(id)
      const own = plugin.release?.version ?? plugin.fileVersion ?? ''
      const release = published ? { id: published.slug, version: compareVersions(own, published.version) > 0 ? own : published.version } : plugin.release
      return { $schema, $comment, format, version, name, about, ...(release ? { release } : {}), ...rest }
    },
    /**
     * 多端同步 (server/sync/): the player's own global scripts and the plugins from files, as one document: { scripts:
     * [{ …, on }], plugins: [{ …record, html }], answers: { byScript, byPlugin } }. A plugin from the workshop (`owned`
     * or marked so) is left out: it is installed on each device, where the player switches it on and a 下架 reaches it.
     */
    async portable(owned = {}) {
      await queue
      const meta = await store.getGlobalScripts()
      const texts = await store.getGlobalScriptTexts()
      // Read here, not as readPages does: pages that cannot be read are not a plugin without pages.
      const pages = await readFile(pagesFile, 'utf8').then(JSON.parse, error => {
        if (error.code === 'ENOENT') return {}
        throw error
      })
      const plugins = pluginsOf(meta).filter(plugin => plugin.from !== 'workshop' && !owned.plugin?.has(plugin.id))
      const ids = new Set(plugins.map(plugin => plugin.id))
      const named = new Set()
      const scripts = []
      texts.forEach((script, i) => {
        if (script.plugin && !ids.has(script.plugin)) return
        if (!script.plugin) named.add(script.name ?? '')
        scripts.push({ ...script, on: meta.helperList[i]?.on === true })
      })
      return {
        scripts,
        plugins: plugins.map(plugin => ({ ...plugin, html: pages[plugin.id] ?? {} })),
        answers: {
          byScript: Object.fromEntries(Object.entries(globalPermissions(meta)).filter(([name]) => named.has(name))),
          byPlugin: Object.fromEntries(Object.entries(pluginPermissions(meta)).filter(([id]) => ids.has(id))),
        },
      }
    },
    /** A `portable` document from another device put in place of this one's; the workshop's plugins here stay as they are, where they stood. */
    takePortable(doc, owned = {}) {
      return change(async state => {
        const stays = id => Boolean(id) && (owned.plugin?.has(id) || state.plugins.some(one => one.id === id && one.from === 'workshop'))
        const incoming = (Array.isArray(doc?.plugins) ? doc.plugins : []).filter(one => isRecord(one) && !stays(one.id))
        const records = incoming.map(one => cleanRecord({ ...one, from: 'file' })).filter(Boolean)
        const ids = new Set(records.map(one => one.id))
        const scripts = (Array.isArray(doc?.scripts) ? doc.scripts : []).filter(one => isRecord(one) && (!one.plugin || ids.has(one.plugin)))
        const next = weave(state.scripts.map((script, i) => ({ ...script, on: state.on[i] })), script => stays(script.plugin), scripts)
        state.scripts = next.map(({ on: _on, ...script }) => script)
        state.on = next.map(script => script.on === true)
        // What was said here to a plugin's request hooks (transport-grants.mjs) is not for one 多端同步 took away, brought
        // back or made able to do more.
        const before = new Map(state.plugins.map(one => [one.id, one]))
        state.plugins = weave(state.plugins, plugin => stays(plugin.id), records)
        const after = new Map(state.plugins.map(one => [one.id, one]))
        for (const id of new Set([...before.keys(), ...after.keys()])) {
          const was = before.get(id)
          const now = after.get(id)
          if (!was || !now || now.uses.some(code => !was.uses.includes(code)) || now.installedAt !== was.installedAt) await forgetTransport(store, id)
        }
        const html = Object.fromEntries(incoming.filter(one => ids.has(one.id) && isRecord(one.html) && Object.keys(one.html).length).map(one => [one.id, one.html]))
        state.pages = { ...Object.fromEntries(Object.entries(state.pages).filter(([id]) => stays(id))), ...html }
        const answers = isRecord(doc?.answers) ? doc.answers : {}
        state.meta.scriptPermissions = {
          ...(state.meta.scriptPermissions ?? {}),
          byScript: isRecord(answers.byScript) ? answers.byScript : {},
          byPlugin: { ...(isRecord(answers.byPlugin) ? Object.fromEntries(Object.entries(answers.byPlugin).filter(([id]) => ids.has(id))) : {}), ...Object.fromEntries(Object.entries(pluginPermissions(state.meta)).filter(([id]) => stays(id))) },
        }
      })
    },
    /** Its fingerprint as kept (the workshop's 本地改过): its scripts' code and its pages. */
    async print(id) {
      const file = await this.fileOf(id)
      return contentPrint({ scripts: file.scripts.map(script => ({ name: script.name, content: script.content })), pages: file.pages })
    },
  }
}

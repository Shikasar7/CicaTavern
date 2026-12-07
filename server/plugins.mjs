// 插件 (plans/19 第八节 5): one or more global Tavern Helper scripts (global-scripts.mjs) and, if it has them, a panel
// in the right column and a page of its own in 设置 → 更多 → 插件, with a list of what it may do that the app holds it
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
import { readFile, rm } from 'node:fs/promises'
import { keptScripts } from './preset-scripts.mjs'
import { listOf, withGonePlugin, withPluginAnswers } from './global-scripts.mjs'
import { ABILITIES, scanPieces } from './workshop/scan.mjs'
import { contentPrint } from './workshop/format.mjs'
import { msg } from './i18n.mjs'
import { httpError, newId, writeJson } from './store.mjs'

export const PLUGIN_FORMAT = 'cicatavern-plugin'
export const PLUGIN_PAGES = Object.freeze(['panel', 'settings'])
// A plugin file's limits, as cleanPluginFile keeps to them and the 创作者工具包's spec states them (workshop/fields.mjs).
export const PLUGIN_LIMITS = Object.freeze({ name: 40, about: 1000, title: 30, page: 500_000, scripts: 10 })
const NAME_MAX = PLUGIN_LIMITS.name
const ABOUT_MAX = PLUGIN_LIMITS.about
const TITLE_MAX = PLUGIN_LIMITS.title
const PAGE_MAX = PLUGIN_LIMITS.page
const MAX_SCRIPTS = PLUGIN_LIMITS.scripts
const MAX_PLUGINS = 30

const isRecord = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value)
const line = (value, max) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max)
// A plugin's name names its scripts (插件名/脚本名) and its frames' owner (global:插件名): no slash in it.
const cleanName = value => line(value, NAME_MAX).replace(/[/\\\u0000]/g, '-')

/**
 * A plugin file as it may be kept: { name, about, scripts, pages: { panel?: { title, html }, settings?: … } }; null for
 * a file that is not one (no scripts and no pages, or not this format).
 */
export function cleanPluginFile(json) {
  if (!isRecord(json) || json.format !== PLUGIN_FORMAT) return null
  const scripts = keptScripts(Array.isArray(json.scripts) ? json.scripts : []).slice(0, MAX_SCRIPTS)
    .map((script, i) => ({ ...script, name: cleanName(script.name) || `脚本${i + 1}`, enabled: false }))
  const pages = {}
  for (const which of PLUGIN_PAGES) {
    const page = json.pages?.[which]
    if (!isRecord(page) || typeof page.html !== 'string' || !page.html.trim() || page.html.length > PAGE_MAX) continue
    pages[which] = { title: line(page.title, TITLE_MAX), html: page.html }
  }
  if (!scripts.length && !Object.keys(pages).length) return null
  return { name: cleanName(json.name), about: String(json.about ?? '').trim().slice(0, ABOUT_MAX), scripts, pages }
}

/**
 * What a plugin's code can do, as scan.mjs reads a card's: its scripts and its pages, and the places it takes (a
 * panel, a settings page) by the pages it brings. → { count, server, page, uses, hosts, remote, sha256 } or null.
 */
export function scanPlugin(plugin) {
  const pieces = [
    ...plugin.scripts.map(script => ({ where: 'script', name: script.name, code: script.content })),
    ...PLUGIN_PAGES.filter(which => plugin.pages[which]).map(which => ({ where: 'page', name: which, code: plugin.pages[which].html })),
  ]
  const found = scanPieces(pieces)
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
  }
}

const HELD = ['adult', 'abyss']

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
 * @param onChanged - () after the scripts changed: the sandbox closes and the pages read them again (http.mjs).
 */
export function createPlugins(store, { onChanged = () => {} } = {}) {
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

  /** A name no other plugin has, and none of the player's own scripts is named as. */
  function freeName(state, wanted, except = null) {
    const base = cleanName(wanted) || msg`插件`
    const taken = name => state.plugins.some(one => one.id !== except && one.name === name)
      || state.scripts.some(script => !script.plugin && (script.name === name || String(script.name).startsWith(`${name}/`)))
    let name = base
    for (let n = 2; taken(name); n++) name = `${base.slice(0, NAME_MAX - 4)} (${n})`
    return name
  }

  /**
   * The plugin in `json` put in (a new one, or `replace`'s new version in its place, its switch and answers kept).
   * → its record. `from`: 'workshop' | 'file'; `unreviewed` for one nobody reviewed.
   */
  // `off`: a replacement that can do more comes in switched off, and what the player let the old one do (自己发送、调用模型、
  // 联网) is asked again; written so in one go, never on for a moment (the reviewer's 第 3 条, 2026-12-06).
  function put(json, { name = '', replace = null, from = 'file', unreviewed = true, off = false } = {}) {
    const plugin = cleanPluginFile(json)
    if (!plugin) throw httpError(400, msg`这不是 CicaTavern 的插件文件`)
    return change(state => {
      const old = replace ? find(state.plugins, replace) : null
      if (!old && state.plugins.length >= MAX_PLUGINS) throw httpError(409, msg`最多装 ${MAX_PLUGINS} 个插件，先卸载几个用不着的`)
      const id = old?.id ?? newId().slice(0, 15)
      const pluginName = old ? old.name : freeName(state, name || plugin.name)
      const scripts = plugin.scripts.map(script => ({ ...script, name: `${pluginName}/${script.name}`, plugin: id }))
      // Its old scripts out, the new in where the first of them stood (or at the end).
      const at = state.scripts.findIndex(script => script.plugin === id)
      const keptIndexes = state.scripts.map((script, i) => i).filter(i => state.scripts[i].plugin !== id)
      const before = keptIndexes.filter(i => at < 0 || i < at)
      const after = keptIndexes.filter(i => at >= 0 && i > at)
      const others = i => state.scripts[i]
      state.scripts = [...before.map(others), ...scripts, ...after.map(others)]
      state.on = [...before.map(i => state.on[i]), ...scripts.map(() => false), ...after.map(i => state.on[i])]
      if (state.scripts.length > 40) throw httpError(400, msg`最多 40 个全局脚本，先删掉几个用不着的`)
      const found = scanPlugin(plugin)
      const now = new Date().toISOString()
      const record = {
        id,
        name: pluginName,
        about: plugin.about,
        // A new one comes in off; a new version keeps the player's switch (the workshop asks first when it can do more).
        on: old && !off ? old.on : false,
        uses: found?.uses ?? [],
        hosts: found?.hosts ?? [],
        pages: Object.fromEntries(Object.entries(plugin.pages).map(([which, page]) => [which, { title: page.title }])),
        from,
        unreviewed,
        ...(old?.locked ? { locked: old.locked } : {}),
        installedAt: old?.installedAt ?? now,
        ...(old ? { updatedAt: now } : {}),
      }
      state.plugins = old ? state.plugins.map(one => (one.id === id ? record : one)) : [...state.plugins, record]
      if (old && off) {
        state.meta.scriptPermissions = withPluginAnswers(state.meta, old.id, null)
      }
      state.pages = { ...state.pages, [id]: Object.fromEntries(Object.entries(plugin.pages).map(([which, page]) => [which, page.html])) }
      if (!Object.keys(plugin.pages).length) delete state.pages[id]
      return record
    })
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
    /**
     * A plugin file read in by the player (设置 → 更多 → 插件 → 从文件安装…): unreviewed. The same plugin read in again
     * (the plugin guide's finding, 2026-12-06: it came in a second time as 「名字 (2)」, its settings, kept by name, left
     * behind): `check` says whether one of that name came from a file ({ same: { id, name } | null }, nothing put in), and
     * `replace` puts it in that one's place, its name, switch and settings kept. If the new one can do more, it is
     * switched off to be looked at again (`turnedOff`). One from the workshop is updated there, not replaced from a file.
     */
    async importJson(json, name, { check = false, replace = null } = {}) {
      if (typeof json === 'string') {
        try {
          json = JSON.parse(json.replace(/^﻿/, ''))
        } catch {
          throw httpError(400, msg`读不懂这个 JSON 文件。`)
        }
      }
      const plugin = cleanPluginFile(json)
      if (!plugin) throw httpError(400, msg`这不是 CicaTavern 的插件文件`)
      const listed = await this.list()
      if (check) {
        const same = listed.find(one => one.from === 'file' && one.name === (name || plugin.name))
        return { same: same ? { id: same.id, name: same.name } : null }
      }
      if (!replace) return put(json, { name, from: 'file', unreviewed: true })
      const old = listed.find(one => one.id === replace)
      if (!old || old.from !== 'file') throw httpError(409, msg`只能替换从文件装的插件；从工坊装的到工坊里更新`)
      // More than before, as a workshop update counts it (moreThan): an ability, or an address to reach, it had not.
      const found = scanPlugin(plugin)
      const more = (found?.uses ?? []).some(code => !old.uses.includes(code)) || (found?.hosts ?? []).some(host => !(old.hosts ?? []).includes(host))
      const saved = await put(json, { name, from: 'file', unreviewed: true, replace, off: more })
      return more && old.on ? { ...saved, turnedOff: true } : saved
    },
    /**
     * What the workshop found it may do, after it is put in (the source's list and the app's own reading, together),
     * and whether it was reviewed. `resetGrants`: a new version that can do more is asked again what the player let
     * it do (自己发送、调用模型、联网).
     */
    setAbilities(id, { uses, hosts, unreviewed, resetGrants = false }) {
      return change(state => {
        const plugin = find(state.plugins, id)
        state.plugins = state.plugins.map(one => (one.id === id ? { ...one, uses: ABILITIES.filter(code => uses.includes(code)), hosts: [...hosts], from: 'workshop', unreviewed } : one))
        if (resetGrants) {
          state.meta.scriptPermissions = withPluginAnswers(state.meta, plugin.id, null)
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
      return change(state => {
        const plugin = find(state.plugins, id)
        const keep = state.scripts.map((script, i) => i).filter(i => state.scripts[i].plugin !== id)
        state.scripts = keep.map(i => state.scripts[i])
        state.on = keep.map(i => state.on[i])
        state.plugins = state.plugins.filter(one => one.id !== id)
        delete state.pages[id]
        state.meta.scriptPermissions = withPluginAnswers(state.meta, plugin.id, null)
        // Remembered as gone in the same write, before the pages are told (the reviewer's L3-b on e1f3ca7), with the
        // player's own scripts named under it now: theirs is kept wherever its storage is cleared (gonePluginsOf).
        const mine = state.scripts.filter(script => !script.plugin && String(script.name).startsWith(`${plugin.name}/`)).map(script => String(script.name))
        state.meta = withGonePlugin(state.meta, { id: plugin.id, name: plugin.name, keep: mine })
        return { ok: true, gone: { id: plugin.id, name: plugin.name, keep: mine } }
      })
    },
    /** One of its pages, as HTML ('' for none). */
    async page(id, which) {
      await queue
      return String((await readPages())[id]?.[which] ?? '')
    },
    /** The file it came in as, from what is kept (to publish it, or pass it on). */
    async fileOf(id) {
      const plugin = await this.get(id)
      const scripts = (await store.getGlobalScriptTexts()).filter(script => script.plugin === id)
      const html = (await readPages())[id] ?? {}
      return {
        format: PLUGIN_FORMAT,
        version: 1,
        name: plugin.name,
        about: plugin.about,
        scripts: scripts.map(({ plugin: _id, ...script }) => ({ ...script, name: String(script.name).slice(plugin.name.length + 1), enabled: true })),
        pages: Object.fromEntries(Object.entries(plugin.pages).map(([which, page]) => [which, { title: page.title, html: html[which] ?? '' }])),
      }
    },
    /** Its fingerprint as kept (the workshop's 本地改过): its scripts' code and its pages. */
    async print(id) {
      const file = await this.fileOf(id)
      return contentPrint({ scripts: file.scripts.map(script => ({ name: script.name, content: script.content })), pages: file.pages })
    },
  }
}

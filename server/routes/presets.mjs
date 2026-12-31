// @ts-check
// Presets, regex sets and the player's own scripts (全局脚本).
import { builtinKey, editsKey } from '../../web/shared/basic.js'
import { decideEntry } from '../../web/shared/frame-permissions.js'
import { withoutMarks } from '../../web/shared/regex.js'
import { BASIC_ID, basicDetail, builtinCopy, builtinCopyRecord, builtinDetail, builtinPreset, editBuiltin, editBuiltinCopy, isCopyRecord, ownTexts, VN_ID } from '../basic.mjs'
import { addScripts, globalPermissionOf, globalPermissions, globalView, gonePluginsOf, listOf, pluginPermissionOf, scriptsOfFile, withPluginAnswers, withScriptAnswers } from '../global-scripts.mjs'
import { msg } from '../i18n.mjs'
import { presetPermissions, presetScriptsOf, scriptsAsSwitched, withPresetScripts } from '../preset-scripts.mjs'
import { cleanReasoningTags, editPreset, exportPreset, presetCompatibility, presetDetail, presetSummary, REASONING_TAGS_MAX, snapshotName, snapshotPreset } from '../presets.mjs'
import { httpError } from '../store.mjs'

const pageBody = body => (body && Array.isArray(body.scripts) ? { ...body, scripts: withoutMarks(body.scripts) } : body ?? {})

export function presetRoutes({
  regex, workshop, forge, store, leftOut, importPresetJson, engine, withPluginPrints, plugins, sweepScriptStorage, frameStorage, tellPages,
  removePreset, workshopRegexNow, pageScripts, summaryOrNone, decodeUpload,
}) {
  /**
   * 预设快照: the preset as it is now, kept as a new preset of the player's own under `wanted` (snapshotName). A
   * built-in preset's (`basic`, `vn`) is its options and edits out of the settings; the preset itself is not touched.
   */
  async function takeSnapshot(id, wanted) {
    const [settings, list] = await Promise.all([store.getSettings(), store.listPresets()])
    const stock = id === BASIC_ID || id === VN_ID
    const source = stock ? builtinPreset(settings, id) : await store.getPreset(id)
    const name = snapshotName(wanted, source.name, ['基础预设', '视觉小说预设', msg`基础预设`, msg`视觉小说预设`, ...list.map(p => p.name)])
    if (stock || isCopyRecord(source)) return store.savePreset(builtinCopyRecord(source, name))
    // What its regex from the workshop does is known as the workshop's before there is a second preset with it.
    await workshopRegexNow().catch(() => null)
    const print = (await workshop.localIds().catch(() => ({}))).preset?.get(id) ?? ''
    const scripts = source.helperSaved ? await store.getPresetScripts(id) : []
    const copy = snapshotPreset(source, scripts, name, typeof print === 'string' ? print : '')
    if (scripts.length) {
      withPresetScripts(copy, scripts)
      // Each script on or off as in the preset it was taken from.
      /** @type {import('../../types/card.d.ts').HelperItem[]} */ (/** @type {any} */ (copy).helperList).forEach((item, i) => {
        if (typeof source.helperList?.[i]?.on === 'boolean') item.on = source.helperList[i].on
      })
    }
    await store.savePresetScripts(copy.id, scripts)
    return store.savePreset(copy)
  }

  return [
    // 正则管理 (regex.mjs): the global scripts, 正则集 for the cards ticked for them, and the
    // ones a card or a preset carries. A place is global, set-<id>, card-<id> or preset-<id>.
    ['GET', /^\/api\/regex$/, async () => {
      const [list, ids] = await Promise.all([regex.list(), workshop.localIds()])
      return { ...list, sets: list.sets.map(set => (ids.regex?.has(set.id) ? { ...set, workshop: true, workshopPrint: ids.regex.get(set.id), ...(ids.thirdParty?.has(`regex|${set.id}`) ? { workshopUnreviewed: true } : {}) } : set)) }
    }],
    // What the page sends never says it came from the workshop: the server puts back the marks its scripts had, by id
    // (第八次复核 V2). The moves inside (transfer, the workshop's own) keep theirs.
    ['PUT', /^\/api\/regex$/, (_, body) => regex.save(pageScripts(body?.scripts))],
    // Into `to` (global when not said), or a new set named `name` (`to` = 'new').
    ['POST', /^\/api\/regex\/import$/, (_, body) => regex.importScripts(body?.scripts, body?.to, body?.name)],
    ['POST', /^\/api\/regex\/sets$/, (_, body) => regex.createSet(pageBody(body))],
    ['PUT', /^\/api\/regex\/sets\/([\w-]+)$/, ([id], body) => regex.updateSet(id, pageBody(body))],
    ['POST', /^\/api\/regex\/sets\/([\w-]+)\/copy$/, ([id]) => regex.copySet(id)],
    // The cards that use a set, ticked at once: `{ ids }` is all of them.
    ['PUT', /^\/api\/regex\/sets\/([\w-]+)\/cards$/, ([id], body) => regex.setCards(id, body?.ids)],
    ['DELETE', /^\/api\/regex\/sets\/([\w-]+)$/, async ([id]) => {
      const result = await regex.deleteSet(id)
      await forge.dropTalk('regex', `set-${id}`)
      return result
    }],
    // Scripts copied or moved from one place to another, or into a new set (`to` empty).
    ['POST', /^\/api\/regex\/transfer$/, (_, body) => regex.transfer(body ?? {})],
    ['PUT', /^\/api\/presets\/([\w-]+)\/regex$/, ([id], body) => store.withItem(`preset:${id}`, () => regex.savePresetScripts(id, pageScripts(body?.scripts)))],

    ['GET', /^\/api\/presets$/, async () => store.listPresetSummaries(presetSummary, (id, error) => summaryOrNone(() => { throw error }, { id }, 'preset', leftOut))],
    ['POST', /^\/api\/presets\/import$/, async (_, body) => {
      const { filename, buffer } = decodeUpload(body)
      let json
      try {
        json = JSON.parse(buffer.toString('utf8').replace(/^﻿/, ''))
      } catch {
        throw httpError(400, msg`无法解析预设 JSON`)
      }
      // Its Tavern Helper scripts, kept beside it: they run in the chats that use it (preset-scripts.mjs).
      return presetSummary(await importPresetJson(json, filename.replace(/\.json$/i, '')))
    }],
    ['GET', /^\/api\/presets\/([\w-]+)\/export$/, async ([id]) => {
      const preset = await store.getPreset(id)
      return exportPreset(preset, preset.helperSaved ? await store.getPresetScripts(preset.id) : [])
    }],
    // 读入脚本: a preset imported before its scripts were kept gets them from its file again (its entries stay as edited here).
    ['POST', /^\/api\/presets\/([\w-]+)\/helper-scripts$/, ([id], body) => store.withItem(`preset:${id}`, async () => {
      const preset = await store.getPreset(id)
      const { buffer } = decodeUpload(body)
      let json
      try {
        json = JSON.parse(buffer.toString('utf8').replace(/^\uFEFF/, ''))
      } catch {
        throw httpError(400, msg`无法解析预设 JSON`)
      }
      const scripts = presetScriptsOf(json)
      if (!scripts.length) throw httpError(400, msg`这个文件里没有酒馆助手脚本`)
      withPresetScripts(preset, scripts)
      // An older import did not keep this information. Reading its helper
      // scripts again can add a warning, not replace the edited prompts.
      const { externalSteps } = presetCompatibility(json)
      if (externalSteps) preset.externalSteps = externalSteps
      await store.savePresetScripts(preset.id, scripts)
      engine.cardScripts.forgetPreset(preset.id)
      return presetDetail(await store.savePreset(preset))
    })],
    // What the player lets a preset's scripts do (asked once per preset, web/app.js): { send, generate, relay, local }.
    ['GET', /^\/api\/presets\/([\w-]+)\/script-permissions$/, async ([id]) => presetPermissions(await store.getPreset(id))],
    // One answer kept ({ kind, decision: 'allow' | 'deny' | null, origin }), as frame-permissions.js keeps a card's.
    ['PUT', /^\/api\/presets\/([\w-]+)\/script-permissions$/, ([id], body) => store.withItem(`preset:${id}`, async () => {
      const preset = await store.getPreset(id)
      preset.scriptPermissions = decideEntry(presetPermissions(preset), String(body?.kind ?? ''), body?.decision ?? null, typeof body?.origin === 'string' ? body.origin : undefined)
      await store.savePreset(preset)
      return preset.scriptPermissions
    })],
    // 脚本按钮 of a preset's scripts (card-scripts.mjs presetButtonsOf): the page starts them beside the card's.
    ['GET', /^\/api\/presets\/([\w-]+)\/script-buttons$/, async ([id]) => engine.cardScripts.presetButtonsOf((await store.getPreset(id)).id)],

    // ─── 全局脚本 (global-scripts.mjs): the player's own Tavern Helper scripts, in every chat ───
    ['GET', /^\/api\/global-scripts$/, async () => withPluginPrints(globalView(await store.getGlobalScripts()))],
    // 导入: a Tavern Helper script file ({ filename, data }); each comes in switched off, one of the same name replaced.
    // → { ...the library, added, replaced }
    ['POST', /^\/api\/global-scripts$/, async (_, body) => {
      const { buffer } = decodeUpload(body)
      let json
      try {
        json = JSON.parse(buffer.toString('utf8').replace(/^﻿/, ''))
      } catch {
        throw httpError(400, msg`无法解析脚本 JSON`)
      }
      const incoming = scriptsOfFile(json)
      if (!incoming.length) throw httpError(400, msg`这不是酒馆助手导出的脚本文件。预设和角色卡里带的脚本，跟着预设、角色卡导入就行`)
      const meta = await store.getGlobalScripts()
      let next
      try {
        next = addScripts(await store.getGlobalScriptTexts(), meta.helperList, incoming, (await plugins.list()).flatMap(plugin => (plugin.keyName ? [plugin.name, plugin.keyName] : [plugin.name])))
      } catch (error) {
        if (!error.limit) throw error
        throw httpError(400, error.limit === 'count' ? msg`最多 ${error.max} 个全局脚本，先删掉几个用不着的` : msg`全局脚本加起来太大了，先删掉几个用不着的`)
      }
      // A script of the player's under the name of a plugin uninstalled lately (and not one it had then): what that
      // plugin kept on chats under the name goes first, before the script can read it (the reviewer's L3-a on e1f3ca7).
      const gone = gonePluginsOf(meta)
      const taken = next.names.filter(name => name && gone.some(one => String(name).startsWith(`${one.name}/`) && !(one.keep ?? []).includes(name)))
      if (taken.length) await sweepScriptStorage(key => taken.some(name => key === `\u0000global/${name}`))
      await store.saveGlobalScriptTexts(next.scripts)
      // One under the name of one deleted before keeps its saves again (it starts with none: frameStorage.forget).
      for (const name of next.names) frameStorage.again(`global:${name ?? ''}`)
      // A new version under an old name is asked again what it may do.
      const fresh = new Set(next.names.map(name => name ?? ''))
      const kept = Object.fromEntries(Object.entries(globalPermissions(meta)).filter(([name]) => !fresh.has(name)))
      const saved = await store.saveGlobalScripts({ ...meta, helperList: next.list, helperReadAt: new Date().toISOString(), scriptPermissions: withScriptAnswers(meta, kept) })
      engine.cardScripts.forgetGlobal()
      // The other pages (a phone, another tab) read them again: their frames and buttons follow.
      tellPages({ kind: 'global-scripts' })
      return { ...(await withPluginPrints(globalView(saved))), added: next.added, replaced: next.replaced, renamed: next.renamed }
    }],
    // A switch ({ helpers: [{ index, on }] }) or one taken out ({ remove: index }).
    ['PUT', /^\/api\/global-scripts$/, async (_, body) => {
      const meta = await store.getGlobalScripts()
      const list = meta.helperList.map(item => ({ ...item }))
      // The page says whose row it was: a list changed elsewhere (another device) does not switch or delete another.
      const same = (at, name) => typeof name !== 'string' || (list[at]?.name ?? '') === name
      if (Number.isInteger(body?.remove)) {
        const at = body.remove
        if (!list[at] || !same(at, body.name)) throw httpError(409, msg`脚本列表在别处改过了，关掉窗口再打开`)
        if (list[at].plugin) throw httpError(400, msg`这是插件的脚本：在 设置 → 更多 → 插件 里卸载整个插件`)
        const scripts = await store.getGlobalScriptTexts()
        const goneName = list[at].name ?? ''
        // What its frames kept goes with it: a plugin of its name installed later gets nothing of it (M-a on b730d1a).
        if (goneName) await frameStorage.forget(`global:${goneName}`).catch(() => {})
        scripts.splice(at, 1)
        list.splice(at, 1)
        await store.saveGlobalScriptTexts(scripts)
        meta.helperReadAt = new Date().toISOString()
        // What each is, read again from what is left (a list from before kept its own).
        meta.helperList = listOf(scripts, list.map(item => item.on))
        const { [goneName]: _gone, ...left } = globalPermissions(meta)
        meta.scriptPermissions = withScriptAnswers(meta, left)
      } else {
        const changes = Array.isArray(body?.helpers) ? body.helpers : []
        if (changes.some(change => list[change?.index] && !same(change.index, change.name))) throw httpError(409, msg`脚本列表在别处改过了，关掉窗口再打开`)
        if (changes.some(change => list[change?.index]?.plugin)) throw httpError(400, msg`这是插件的脚本：在 设置 → 更多 → 插件 里开关整个插件`)
        for (const change of changes) if (list[change?.index]) list[change.index].on = change.on === true
        meta.helperList = list
      }
      const saved = await store.saveGlobalScripts(meta)
      engine.cardScripts.forgetGlobal()
      // The other pages (a phone, another tab) read them again: their frames and buttons follow.
      tellPages({ kind: 'global-scripts' })
      return withPluginPrints(globalView(saved))
    }],
    // One script's text, to look at before it is switched on.
    ['GET', /^\/api\/global-scripts\/(\d+)$/, async ([index], _, url) => {
      const meta = await store.getGlobalScripts()
      const script = scriptsAsSwitched(meta, await store.getGlobalScriptTexts())[Number(index)]
      if (!script) throw httpError(404, msg`没有这个脚本`)
      const named = url.searchParams.get('name')
      if (named !== null && (script.name ?? '') !== named) throw httpError(409, msg`脚本列表在别处改过了，关掉窗口再打开`)
      return { name: script.name, content: script.content, info: script.info ?? '' }
    }],
    // One script's answer ({ script, kind, decision, origin }): each global script is asked and allowed on its own.
    ['PUT', /^\/api\/global-scripts\/permissions$/, (_, body) => plugins.inTurn(async () => {
      const meta = await store.getGlobalScripts()
      const decide = old => decideEntry(old, String(body?.kind ?? ''), body?.decision ?? null, typeof body?.origin === 'string' ? body.origin : undefined)
      // A plugin's ({ plugin: id }) kept by its id, apart from a script of its name (the reviewer's 6 on 51e5c05).
      if (typeof body?.plugin === 'string') {
        if (!(meta.plugins ?? []).some(plugin => plugin?.id === body.plugin)) throw httpError(404, msg`没有这个插件`)
        const entry = decide(pluginPermissionOf(meta, body.plugin))
        meta.scriptPermissions = withPluginAnswers(meta, body.plugin, entry)
        await store.saveGlobalScripts(meta)
        tellPages({ kind: 'global-scripts' })
        return entry
      }
      const name = typeof body?.script === 'string' ? body.script : ''
      if (!meta.helperList.some(item => (item.name ?? '') === name && !item.plugin)) throw httpError(404, msg`没有这个脚本`)
      const byScript = { ...globalPermissions(meta), [name]: decide(globalPermissionOf(meta, name)) }
      meta.scriptPermissions = withScriptAnswers(meta, byScript)
      await store.saveGlobalScripts(meta)
      tellPages({ kind: 'global-scripts' })
      return byScript[name]
    })],
    ['GET', /^\/api\/global-scripts\/script-buttons$/, async () => engine.cardScripts.globalButtonsOf()],
    // The built-in preset: its options live in the settings (PUT /api/settings { basic }).
    ['GET', /^\/api\/presets\/basic$/, async () => basicDetail(await store.getSettings())],
    ['GET', /^\/api\/presets\/vn$/, async () => basicDetail(await store.getSettings(), VN_ID)],
    // Its entries as the player edits them (basic.mjs editBuiltin), kept in the settings; `reset: 'all'` puts
    // the options, the texts, the player's entries and their regex back as the app comes.
    ['PUT', /^\/api\/presets\/(basic|vn)$/, async ([id], body) => {
      const key = editsKey(id)
      const settings = await store.updateSettings(current =>
        body?.reset === 'all'
          ? { [key]: null, [builtinKey(id)]: null }
          : { [key]: editBuiltin(current[key], body ?? {}, ownTexts(current, id)) })
      return basicDetail(settings, id)
    }],
    // 预设快照 (存成快照): { name } → the new preset's summary. Any preset, the built-in ones too.
    ['POST', /^\/api\/presets\/([\w-]+)\/snapshot$/, async ([id], body) => presetSummary(await takeSnapshot(id, body?.name))],
    ['GET', /^\/api\/presets\/([\w-]+)$/, async ([id]) => {
      const [preset, ids] = await Promise.all([store.getPreset(id), workshop.localIds()])
      // A built-in preset's 快照: shown as that preset is, with its own options and entries.
      if (isCopyRecord(preset)) return builtinDetail(builtinCopy(preset), (await store.getSettings()).language)
      return { ...presetDetail(preset), ...(ids.preset?.has(id) ? { workshop: true, workshopPrint: ids.preset.get(id), ...(ids.thirdParty?.has(`preset|${id}`) ? { workshopUnreviewed: true } : {}) } : {}) }
    }],
    ['PUT', /^\/api\/presets\/([\w-]+)$/, ([id], body) => store.withItem(`preset:${id}`, async () => {
      const preset = await store.getPreset(id)
      // 改名: never the name another preset has (the built-in ones' too), so no two read the same in a list.
      const renamed = typeof body?.name === 'string' ? body.name.trim().slice(0, 80) : ''
      if (renamed && renamed !== preset.name) {
        const taken = ['基础预设', '视觉小说预设', msg`基础预设`, msg`视觉小说预设`, ...(await store.listPresets()).filter(p => p.id !== id).map(p => String(p.name ?? '').trim())]
        if (taken.includes(renamed)) throw httpError(409, msg`已经有预设叫「${renamed}」，换个名字`)
      }
      if (!isCopyRecord(preset)) return presetDetail(await store.savePreset(editPreset(preset, body)))
      const { language } = await store.getSettings()
      return builtinDetail(builtinCopy(await store.savePreset(editBuiltinCopy(preset, body ?? {}, language))), language)
    })],
    ['DELETE', /^\/api\/presets\/([\w-]+)$/, ([id]) => removePreset(id)],
    // 自定义思考标签 (plans/58 第 2.2 节): a script's getPresetManager('reasoning').savePreset with a pair of its own,
    // kept on the preset (at most 3; a built-in one keeps none). → { reasoningTags }.
    ['POST', /^\/api\/presets\/([\w-]+)\/reasoning-tags$/, ([id], body) => store.withItem(`preset:${id}`, async () => {
      const name = String(body?.name ?? '')
      if (!/^[A-Za-z0-9_-]{1,40}$/.test(name)) throw httpError(400, msg`思考标签只能是 <名字> 和 </名字>，名字由字母、数字、下划线和连字符组成，最多 40 个字`)
      const preset = id === BASIC_ID || id === VN_ID ? null : await store.getPreset(id)
      if (!preset || preset.builtin || isCopyRecord(preset)) throw httpError(400, msg`应用自带的预设不保存自定义的思考标签：换成导入的预设再试`)
      const kept = cleanReasoningTags(preset.reasoningTags)
      if (!kept.includes(name) && cleanReasoningTags([name]).length) {
        if (kept.length >= REASONING_TAGS_MAX) throw httpError(409, msg`一个预设最多保存 ${REASONING_TAGS_MAX} 个自定义思考标签：先在预设窗口里删掉一个`)
        await store.savePreset(editPreset(preset, { reasoningTags: [...kept, name] }))
      }
      return { reasoningTags: cleanReasoningTags((await store.getPreset(id)).reasoningTags) }
    })],
  ]
}

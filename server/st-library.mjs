// @ts-check
// A preset and a lorebook in SillyTavern's own shapes, as scripts written for its page read and save them
// (getPresetManager().getCompletionPresetByName / savePreset, loadWorldInfo / saveWorldInfo: web/compat.js, written by
// library-writes.mjs). SillyTavern writes over the whole file with what it is given; here what has no place in its file (the
// preset's quick switches, its uses, 注入方式, what its scripts may do) stays as the player has it, and what comes back as
// it was read changes nothing.
import { helperScriptsOf } from './schema.mjs'
import { keptScripts, scriptsAsSwitched, withPresetScripts } from './preset-scripts.mjs'
import { cleanPresetUses, normalizePreset, orderedPrompts, presetCompatibility } from './presets.mjs'
import { normalizeBook, worldFile } from './worldbook.mjs'
import { normalizeScripts, stScripts, withUniqueIds, withoutMarks } from '../web/shared/regex.js'
import { httpError } from './store.mjs'
import { msg } from './i18n.mjs'

const isRecord = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value)
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)

// The entries SillyTavern has itself (PromptManager.js): marked so there, and not to be deleted.
const SYSTEM_PROMPTS = new Set(['main', 'nsfw', 'jailbreak', 'enhanceDefinitions'])

/**
 * One of this app's presets as SillyTavern's preset file. A value the preset does not set is left out: a default shown
 * would be saved as the preset's own.
 * @param scripts - its Tavern Helper scripts (kept beside it)
 */
export function stPreset(preset, scripts = []) {
  const { params = {}, formats = {}, extensions = {} } = preset
  const set = values => Object.fromEntries(Object.entries(values).filter(([, value]) => value !== null && value !== undefined))
  const helper = isRecord(extensions.tavern_helper) ? extensions.tavern_helper : {}
  return {
    ...set({ temperature: params.temperature, top_p: params.topP, openai_max_context: params.maxContext, openai_max_tokens: params.maxTokens }),
    ...set({ wi_format: formats.wi, scenario_format: formats.scenario, personality_format: formats.personality, new_example_chat_prompt: formats.exampleChat }),
    prompts: (preset.prompts ?? []).map(prompt => ({
      identifier: prompt.id, name: prompt.name, system_prompt: prompt.marker || SYSTEM_PROMPTS.has(prompt.id), marker: prompt.marker === true,
      role: prompt.role, ...(prompt.marker ? {} : { content: prompt.content ?? '' }),
      injection_position: prompt.absolute ? 1 : 0, injection_depth: prompt.depth ?? 4, forbid_overrides: prompt.forbidOverrides === true,
    })),
    prompt_order: [{ character_id: 100001, order: (preset.prompts ?? []).map(prompt => ({ identifier: prompt.id, enabled: prompt.enabled !== false })) }],
    show_thoughts: preset.showThoughts === true,
    reasoning_effort: preset.effort || 'auto',
    ...(preset.uses ? { uses: structuredClone(preset.uses) } : {}),
    extensions: {
      ...structuredClone(extensions),
      regex_scripts: stScripts(preset.regexScripts ?? []),
      ...(scripts.length || Object.keys(helper).length ? { tavern_helper: { ...structuredClone(helper), scripts: structuredClone(scriptsAsSwitched(preset, scripts)), variables: structuredClone(helper.variables ?? {}) } } : {}),
    },
  }
}

/**
 * SillyTavern's preset file `json` saved over a preset (`doc`: { preset, scripts }, null for a new one) → the same as it is
 * then. Entries it leaves out are gone; one that is in `prompts` and not in the order is kept, switched off (SillyTavern
 * keeps it and sends it not). A setting it does not name stays, and so do the regex, the scripts and the rest of
 * `extensions` when it has no `extensions`.
 */
export function applyStPreset(doc, json, name) {
  if (!isRecord(json) || !Array.isArray(json.prompts) || !json.prompts.length) throw httpError(400, msg`预设的内容不对：要有 prompts（条目列表）和 prompt_order（顺序和开关）`)
  if (json.prompts.some(prompt => !isRecord(prompt) || typeof prompt.identifier !== 'string' || !prompt.identifier)) throw httpError(400, msg`预设里有条目没有 identifier（编号），存进去就找不到它了`)
  const order = orderedPrompts(json)
  const listed = new Set(order.map(item => item?.identifier))
  const aside = json.prompts.filter(prompt => !listed.has(prompt.identifier)).map(({ identifier }) => ({ identifier, enabled: false }))
  const next = normalizePreset({ ...json, prompt_order: [{ character_id: 100001, order: [...order, ...aside] }] }, name)
  const old = doc?.preset ?? null
  const has = key => json[key] !== undefined && json[key] !== null
  const preset = { ...(old ?? next), name: old?.name ?? name }
  if (old) {
    const byId = new Map(old.prompts.map(prompt => [prompt.id, prompt]))
    preset.prompts = next.prompts.map(prompt => {
      const { forbidOverrides: _was, ...was } = byId.get(prompt.id) ?? {}
      return { ...was, ...prompt }
    })
    const given = (values, before, names) => Object.fromEntries(Object.keys(names).map(key => [key, has(names[key]) ? values[key] : before?.[key] ?? values[key]]))
    preset.params = { ...old.params, ...given(next.params, old.params, { temperature: 'temperature', topP: 'top_p', maxTokens: 'openai_max_tokens', maxContext: 'openai_max_context' }) }
    preset.formats = { ...old.formats, ...given(next.formats, old.formats, { wi: 'wi_format', scenario: 'scenario_format', personality: 'personality_format', exampleChat: 'new_example_chat_prompt' }) }
    for (const [key, theirs] of [['showThoughts', 'show_thoughts'], ['effort', 'reasoning_effort']]) {
      if (!has(theirs)) continue
      if (next[key]) preset[key] = next[key]
      else delete preset[key]
    }
    if (old.quick) preset.quick = old.quick.filter(id => preset.prompts.some(prompt => prompt.id === id))
    const uses = cleanPresetUses(has('uses') ? json.uses : old.uses, preset.prompts)
    if (uses) preset.uses = uses
    else delete preset.uses
  }
  if (!isRecord(json.extensions)) return { ...doc, preset, scripts: doc?.scripts ?? [] }
  const { regex_scripts: regex, tavern_helper: _helper, TavernHelper_scripts: _older, ...others } = json.extensions
  if (Array.isArray(regex) && old) preset.regexScripts = regexOver(regex, old.regexScripts ?? [])
  const helper = isRecord(json.extensions.tavern_helper) ? json.extensions.tavern_helper : {}
  const variables = json.extensions.tavern_helper ? helper.variables : old?.extensions?.tavern_helper?.variables
  if (isRecord(variables) && Object.keys(variables).length) others.tavern_helper = { variables }
  if (Object.keys(others).length) preset.extensions = others
  else delete preset.extensions
  if (isRecord(others.SPreset)) {
    delete preset.externalSteps
    Object.assign(preset, presetCompatibility(json))
  }
  const before = doc?.scripts ?? []
  if (!json.extensions.tavern_helper && !json.extensions.TavernHelper_scripts) return { ...doc, preset, scripts: before }
  const scripts = keptScripts(helperScriptsOf(json.extensions))
  if (old && same(scripts, keptScripts(scriptsAsSwitched(old, before)))) return { ...doc, preset, scripts: before }
  if (old || scripts.length) withPresetScripts(preset, scripts)
  return { ...doc, preset, scripts }
}

/** SillyTavern's list of regex in place of `base`: one as it was read is the very one it was; one of the workshop's stays marked as that when changed. */
function regexOver(list, base) {
  const shown = stScripts(base)
  return withUniqueIds(list.flatMap(one => {
    const at = shown.findIndex(regex => same(regex, one))
    if (at >= 0) return [base[at]]
    const mark = base.find(script => script.id && script.id === String(one?.id ?? ''))?.workshopPrint
    return withoutMarks(normalizeScripts([one])).map(script => (mark ? { ...script, workshopPrint: mark } : script))
  }))
}

/**
 * The entries of SillyTavern's lorebook file `json` in place of `book`'s: one as it was read (worldFile) stays what it was,
 * each keeps the uid the book has it by, and the list keeps its order (a file's entries come by number).
 */
export function worldEntries(book, json) {
  if (!isRecord(json) || !json.entries || typeof json.entries !== 'object') throw httpError(400, msg`世界书的内容不对：要有 entries`)
  const shown = worldFile(book).entries
  // As worldFile numbers them.
  let next = Math.max(-1, ...book.entries.map(entry => entry.uid).filter(uid => /^\d+$/.test(uid)).map(Number)) + 1
  const known = new Map()
  book.entries.forEach((own, index) => {
    const uid = String(/^\d+$/.test(own.uid) && !known.has(String(Number(own.uid))) ? Number(own.uid) : next++)
    known.set(uid, { own, index, shown: shown[uid] })
  })
  // Where it was, unless the script moved it (SillyTavern's displayIndex); a new one that says nothing goes last.
  const place = ({ uid, displayIndex }) => {
    const was = known.get(String(uid))
    if (was && (displayIndex === undefined || displayIndex === was.shown.displayIndex)) return was.index
    return Number.isFinite(displayIndex) ? displayIndex : Infinity
  }
  const given = Object.entries(json.entries).filter(([, entry]) => isRecord(entry)).map(([key, entry]) => ({ ...entry, uid: entry.uid ?? key }))
    .map((entry, i) => [entry, i]).sort(([a, i], [b, j]) => (place(a) === place(b) ? i - j : place(a) - place(b))).map(([entry]) => entry)
  const seen = new Set()
  return given.flatMap(entry => {
    if (seen.has(String(entry.uid))) return []
    seen.add(String(entry.uid))
    const was = known.get(String(entry.uid))
    if (was && same(sorted(was.shown), sorted(entry))) return [was.own]
    const [read] = normalizeBook({ entries: [entry] }, book.name, { standalone: true }).entries
    if (!was) return [read]
    // What worldFile filled in, handed back, is nothing the entry has.
    const { extra = {}, ...rest } = read
    const kept = Object.fromEntries(Object.entries(extra).filter(([key, value]) => key in (was.own.extra ?? {}) || !same(value, was.shown[key])))
    return [{ ...rest, uid: was.own.uid, ...(Object.keys(kept).length ? { extra: kept } : {}) }]
  })
}
const sorted = value => Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1)))

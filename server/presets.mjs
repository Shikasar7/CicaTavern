// @ts-check
// SillyTavern Chat Completion presets ("OpenAI Settings" JSON: prompts +
// prompt_order). The prompts before the chat-history marker are rendered once
// into a chat's frozen system prompt, where the card markers (description,
// personality, worldbook...) expand in the preset's own order.
//
// SillyTavern sends the prompts after the marker (and depth injections) once,
// at the end of every request. Here every user message stays in the session
// history — and cannot be edited later without losing the cache for all that
// follows — so repeating them each turn would pile up thousands of characters
// per turn. By default ("prefix" mode) they join the frozen prefix, in order,
// under the every-turn rules; only the paragraphs that change per turn
// ({{lastUserMessage}}, dice, time) go into the turn's message. "turn" mode
// sends all of them each turn, closest to SillyTavern but growing the history.
import { normalizeScripts, withoutMarks, withUniqueIds } from '../web/shared/regex.js'
import { httpError, newId } from './store.mjs'
import { replaceMacros } from './prompt.mjs'
import { risuBlocks } from '../web/shared/risu.js'
import { readNamed, variableMacro } from '../web/shared/vars.js'
import { msg } from './i18n.mjs'
import { FOLD_TAG } from '../web/shared/basic.js'
import { builtinCopyRecord, hasBasicFormat, isCopyRecord } from './basic.mjs'

/** @import { FileJson, HelperScript, ImportedPreset, KeptPreset, Persona, PostMode, Preset, PresetEffort, PresetPrompt, PresetUses, Card } from '../types/card.d.ts' */
/** @typedef {'marker' | 'pre' | 'post'} Section */
/** The names a turn's macros give. @typedef {{ user: string, char: string }} Names */
/**
 * What the macros of a text are filled in with, changed as it is read ({{setvar}}).
 * @typedef {object} MacroContext
 * @property {Names} names
 * @property {Record<string, any>} vars - the preset's own variables.
 * @property {Record<string, any>} [globals] - the app's.
 * @property {(name: string, change: any) => void} [onGlobalMacro] - told of each change to one of the app's.
 * @property {Partial<Card> | null} [card]
 * @property {Pick<Persona, 'description'> | null} [persona]
 * @property {(text: string) => string} [render] - its templates.
 * @property {string} [original] - {{original}}: the preset's words the card's take the place of.
 * @property {string} [lastUser]
 * @property {string} [lastChar]
 * @property {boolean} [inField] - inside a field of the card already.
 */

export const MARKERS = new Set([
  'chatHistory', 'dialogueExamples', 'worldInfoBefore', 'worldInfoAfter',
  'charDescription', 'charPersonality', 'scenario', 'personaDescription',
])
const ROLES = new Set(['system', 'user', 'assistant'])
/** @param {unknown} value */
const str = value => (typeof value === 'string' ? value : '')

// 努力程度 a preset may ask for (the app's own levels, providers.mjs EFFORTS), and SillyTavern's reasoning_effort in
// them: its 最低 / 最高 are the app's lowest and highest; 自动 (auto) and what is not known ask for nothing.
/** @type {PresetEffort[]} */
export const PRESET_EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max']
/** @type {Record<string, PresetEffort>} */
const ST_EFFORTS = { min: 'low', minimum: 'low', low: 'low', medium: 'medium', high: 'high', xhigh: 'xhigh', max: 'max', maximum: 'max' }
/** @param {unknown} value @returns {PresetEffort | ''} */
export const presetEffort = value => (typeof value === 'string' ? ST_EFFORTS[value.trim().toLowerCase()] ?? '' : '')
/** The preset's own thinking asks, as kept: { showThoughts? , effort? } (only what it asks). @param {{ showThoughts?: unknown, effort?: any }} asked @returns {Pick<ImportedPreset, 'showThoughts' | 'effort'>} */
const thinkingAsks = ({ showThoughts, effort }) => ({ ...(showThoughts === true ? { showThoughts: true } : {}), ...(PRESET_EFFORTS.includes(effort) ? { effort } : {}) })

/** @param {any} json */
export function isPresetJson(json) {
  return Boolean(json && typeof json === 'object' && Array.isArray(json.prompts) && json.prompts.length)
}

// A preset as this app keeps it, edits made here included, to move it to another device.
export const PRESET_FORMAT = 'agent-tavern-preset'

/**
 * 预设条目的用途 (plans/57 第一节): entries the preset gives the app's own tasks, not the turns: `compact` how the
 * story archive is written, `memory` what the 记忆簿 keeps; `replace` says of each whether they take the place of the
 * app's own words of what to write (the output format stays). At most USES_MAX entries each, of this preset's own
 * (not its markers). SillyTavern knows nothing of it.
 */
export const USES_MAX = 10
export const USE_KINDS = Object.freeze(/** @type {const} */ (['compact', 'memory']))
/** A preset's `uses` as kept: { compact, memory, replace }, or undefined for none. @param {any} value @param {Pick<PresetPrompt, 'id' | 'marker'>[]} [prompts] @returns {PresetUses | undefined} */
export function cleanPresetUses(value, prompts = []) {
  const known = new Set((Array.isArray(prompts) ? prompts : []).filter(p => p && !p.marker).map(p => p.id))
  const list = (/** @type {unknown} */ ids) => [...new Set((Array.isArray(ids) ? ids : []).filter(id => typeof id === 'string' && known.has(id)))].slice(0, USES_MAX)
  /** @type {PresetUses} */
  const uses = { compact: list(value?.compact), memory: list(value?.memory), replace: {} }
  for (const kind of USE_KINDS) if (value?.replace?.[kind] === true && uses[kind].length) uses.replace[kind] = true
  return uses.compact.length || uses.memory.length ? uses : undefined
}
/**
 * 自定义思考标签 (plans/58 第 2.2 节): a preset's own reasoning tags, from a script's getPresetManager('reasoning')
 * .savePreset: literal names (`<x>` … `</x>`), letters, digits, _ and -, at most 40 each, REASONING_TAGS_MAX of them; one
 * FOLD_TAG already takes is not kept again.
 */
export const REASONING_TAGS_MAX = 3
const FOLD_NAME = new RegExp(`^(?:${FOLD_TAG})$`, 'i')
/** @param {unknown} value @returns {string[]} */
export function cleanReasoningTags(value) {
  const names = (Array.isArray(value) ? value : []).filter(name => typeof name === 'string' && /^[A-Za-z0-9_-]{1,40}$/.test(name) && !FOLD_NAME.test(name))
  return [...new Set(names)].slice(0, REASONING_TAGS_MAX)
}

/** The entries a preset gives to its uses, which no turn sends (engine.mjs, prompt.mjs). @param {{ uses?: PresetUses } | null | undefined} preset */
export const usedEntryIds = preset => new Set([...(preset?.uses?.compact ?? []), ...(preset?.uses?.memory ?? [])])
/**
 * The preset as a turn sends it: its entries given to a use switched off there (they are the tasks' alone).
 * @template {{ prompts?: PresetPrompt[], uses?: PresetUses } | null | undefined} P
 * @param {P} preset
 * @returns {P}
 */
export function turnPreset(preset) {
  const used = usedEntryIds(preset)
  if (!used.size || !Array.isArray(preset?.prompts)) return preset
  return { ...preset, prompts: preset.prompts.map(p => (used.has(p.id) ? { ...p, enabled: false } : p)) }
}

/**
 * @param {KeptPreset} preset
 * @param {HelperScript[]} [scripts] - its Tavern Helper scripts (kept beside it, preset-scripts.mjs), carried in the file. What the player
 *   let them do is the player's, not the preset's: it stays here.
 */
export function exportPreset(preset, scripts = []) {
  const { scriptPermissions, ...own } = /** @type {ImportedPreset} */ (preset)
  // Never the workshop's mark (第七次复核 U6): the server alone puts it on.
  const kept = Array.isArray(own.regexScripts) ? { ...own, regexScripts: withoutMarks(own.regexScripts) } : own
  return { format: PRESET_FORMAT, version: 1, exportedAt: new Date().toISOString(), preset: scripts.length ? { ...kept, helperScriptList: scripts } : kept }
}

/** An exported preset → a new preset (fresh id); null when the file is not one. @param {any} json - the file's. @returns {KeptPreset | null} */
export function importOwnPreset(json) {
  if (json?.format !== PRESET_FORMAT) return null
  const preset = json.preset
  // 预设快照 of a built-in preset: its options and edits, cleaned as the settings' are; its regex says nothing of
  // the workshop, as any file's.
  if (isCopyRecord(preset) && typeof preset.name === 'string') {
    const edits = preset.edits && typeof preset.edits === 'object' ? preset.edits : {}
    return builtinCopyRecord({ base: preset.base, options: preset.options, edits: /** @type {any} */ ({ ...edits, regexScripts: withUniqueIds(withoutMarks(normalizeScripts(edits.regexScripts))) }) }, preset.name.trim().slice(0, 80) || '预设')
  }
  const valid = preset && typeof preset.name === 'string' && Array.isArray(preset.prompts) &&
    preset.prompts.every((/** @type {any} */ p) => p && typeof p.id === 'string' && typeof p.content === 'string')
  if (!valid) throw httpError(400, msg`预设文件不完整`)
  // The fields the app reads, in the shapes it reads them (a file missing one used to break every preset
  // list and each turn); a well-formed export comes out the same. Only the built-in preset is built in:
  // its options live in the settings.
  // Its scripts are kept beside it (the caller saves them, preset-scripts.mjs presetScriptsOf); what scripts may do is
  // asked again here.
  const { builtin, options, helperScriptList, helperList, helperSaved, helperReadAt, scriptPermissions, showThoughts, effort, uses: _uses, reasoningTags: _tags, ...rest } = preset
  const num = (/** @type {unknown} */ value) => (Number.isFinite(Number(value)) && value !== null && value !== '' ? Number(value) : null)
  const params = isRecord(preset.params) ? preset.params : {}
  const formats = isRecord(preset.formats) ? preset.formats : {}
  return {
    ...rest,
    name: preset.name.trim() || '预设',
    prompts: preset.prompts.map((/** @type {FileJson} */ p) => ({
      ...p,
      name: str(p.name).trim() || p.id,
      role: ROLES.has(p.role) ? p.role : 'system',
      marker: p.marker === true,
      absolute: p.absolute === true,
      depth: Number.isFinite(Number(p.depth)) ? Number(p.depth) : 4,
      enabled: p.enabled !== false,
    })),
    formats: {
      wi: str(formats.wi) || '{0}',
      scenario: str(formats.scenario) || '{{scenario}}',
      personality: str(formats.personality) || '{{personality}}',
      exampleChat: str(formats.exampleChat) || '[Example Chat]',
    },
    regexScripts: withUniqueIds(withoutMarks(normalizeScripts(preset.regexScripts))),
    ...presetCompatibility(json),
    helperScripts: Number.isInteger(preset.helperScripts) && preset.helperScripts > 0 ? preset.helperScripts : 0,
    params: { temperature: num(params.temperature), topP: num(params.topP), maxTokens: num(params.maxTokens), maxContext: num(params.maxContext) },
    postMode: POST_MODES.includes(preset.postMode) ? preset.postMode : 'prefix',
    ...thinkingAsks({ showThoughts, effort }),
    ...(preset.quick !== undefined ? { quick: Array.isArray(preset.quick) ? preset.quick.filter(id => typeof id === 'string') : [] } : {}),
    ...(cleanPresetUses(preset.uses, preset.prompts) ? { uses: cleanPresetUses(preset.uses, preset.prompts) } : {}),
    ...(cleanReasoningTags(preset.reasoningTags).length ? { reasoningTags: cleanReasoningTags(preset.reasoningTags) } : {}),
    id: newId(),
    importedAt: new Date().toISOString(),
  }
}

/** @param {unknown} value @returns {value is FileJson} */
const isRecord = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value)

// Diagnostics only. A helper script name or a tag in the prompt does not
// prove a dependency. Never persist extension scripts or addresses here.
const EXTERNAL_STEPS = /** @type {const} */ (['request', 'tools', 'response'])
/** @param {{ externalSteps?: unknown } | null | undefined} preset @returns {Pick<ImportedPreset, 'externalSteps'>} */
function savedCompatibility(preset) {
  const saved = preset?.externalSteps
  if (!Array.isArray(saved)) return {}
  const externalSteps = EXTERNAL_STEPS.filter(step => saved.includes(step))
  return externalSteps.length ? { externalSteps } : {}
}
/** What a preset's file asks of a request that is not done here. @param {any} json @returns {Pick<ImportedPreset, 'externalSteps'>} */
export function presetCompatibility(json) {
  if (json?.format === PRESET_FORMAT) return savedCompatibility(json.preset)
  const ext = json?.extensions?.SPreset
  if (!isRecord(ext) || ext.enabled === false) return {}
  const enabled = (/** @type {any} */ part) => part?.enabled === true
  const hasScript = (/** @type {any} */ part) => enabled(part) && typeof part.script === 'string' && part.script.trim().length > 0
  const output = ext?.OutputPreprocessing
  const force = ext?.ForcedPostProcessing
  const active = {
    request: hasScript(ext?.FinalRequestProcessing) || enabled(ext?.ChatSquash) ||
      (enabled(force) && typeof force.mode === 'string' && !['', 'none', 'off'].includes(force.mode.trim().toLowerCase())),
    tools: isRecord(ext?.ToolBindings) && Object.values(ext.ToolBindings).some(binding => enabled(binding) && binding.valid !== false),
    response: hasScript(output) || (enabled(output) && (output.consumeToolCalls === true || hasScript(output.toolCallFormatter))),
  }
  const externalSteps = EXTERNAL_STEPS.filter(step => active[step])
  return externalSteps.length ? { externalSteps } : {}
}

/** @param {any} value */
function countHelperScripts(value) {
  if (Array.isArray(value)) return value.length
  if (Array.isArray(value?.scripts)) return value.scripts.length
  return 0
}

/** The order of a SillyTavern preset's entries: [{ identifier, enabled }]. @param {FileJson} json @returns {{ identifier: string, enabled?: boolean }[]} */
export function orderedPrompts(json) {
  const orders = (Array.isArray(json.prompt_order) ? json.prompt_order : []).filter(o => Array.isArray(o?.order) && o.order.length)
  // 100001 is the order SillyTavern edits for every character; older files only have 100000.
  const chosen = orders.find(o => String(o.character_id) === '100001') ?? [...orders].sort((a, b) => b.order.length - a.order.length)[0]
  return chosen ? chosen.order : json.prompts.map(p => ({ identifier: p.identifier, enabled: p.enabled !== false }))
}

/** @param {any} json - a SillyTavern preset's file. @returns {ImportedPreset} */
export function normalizePreset(json, fallbackName = '预设') {
  if (!isPresetJson(json)) throw httpError(400, msg`这不是 SillyTavern 预设（没有 prompts）`)
  const byId = new Map(json.prompts.filter(p => p && typeof p.identifier === 'string').map(p => [p.identifier, p]))
  const order = orderedPrompts(json)
  const seen = new Set()
  /** @type {PresetPrompt[]} */
  const prompts = []
  for (const item of order) {
    const raw = byId.get(item?.identifier)
    if (!raw || seen.has(raw.identifier)) continue
    seen.add(raw.identifier)
    const content = str(raw.content)
    prompts.push({
      id: raw.identifier,
      name: str(raw.name).trim() || raw.identifier,
      role: ROLES.has(raw.role) ? raw.role : 'system',
      content,
      marker: raw.marker === true || (MARKERS.has(raw.identifier) && !content),
      absolute: Number(raw.injection_position) === 1,
      depth: Number.isFinite(Number(raw.injection_depth)) ? Number(raw.injection_depth) : 4,
      enabled: item.enabled !== false,
      // ST's 阻止覆盖 (Block overrides): the card's own system prompt / post-history instructions don't replace it.
      ...(raw.forbid_overrides === true ? { forbidOverrides: true } : {}),
    })
  }
  const num = (/** @type {unknown} */ value) => (Number.isFinite(Number(value)) ? Number(value) : null)
  return {
    id: newId(),
    name: str(json.name).trim() || fallbackName,
    prompts,
    // 预设条目的用途 (plans/57): a SillyTavern preset carries none; one made for this app may, by its entries' identifiers.
    ...(cleanPresetUses(json.uses, prompts) ? { uses: cleanPresetUses(json.uses, prompts) } : {}),
    formats: {
      wi: str(json.wi_format) || '{0}',
      scenario: str(json.scenario_format) || '{{scenario}}',
      personality: str(json.personality_format) || '{{personality}}',
      exampleChat: str(json.new_example_chat_prompt) || '[Example Chat]',
    },
    regexScripts: withUniqueIds(withoutMarks(normalizeScripts(json.extensions?.regex_scripts))),
    helperScripts: countHelperScripts(json.extensions?.tavern_helper),
    ...presetCompatibility(json),
    // Sampling knobs: only maxTokens is used, said to the model (engine softLength).
    params: { temperature: num(json.temperature), topP: num(json.top_p), maxTokens: num(json.openai_max_tokens), maxContext: num(json.openai_max_context) },
    // As SillyTavern sends them: the after-history entries with the newest message (同酒馆). Presets imported
    // before keep what they had (a missing one reads as 'prefix').
    postMode: 'latest',
    // 思考: SillyTavern's 显示思考 (show_thoughts) is only said to the player (the preset window offers to switch it on;
    // the setting is the player's); its 推理强度 (reasoning_effort) is the chats' 努力程度 (engine.mjs generateApi).
    ...thinkingAsks({ showThoughts: json.show_thoughts === true, effort: presetEffort(json.reasoning_effort) }),
    importedAt: new Date().toISOString(),
  }
}

/** 'pre' (before the chat history), 'post' (after it, or a depth injection) or 'marker'. @param {{ prompts: PresetPrompt[] }} preset @returns {Section[]} */
export function sectionsOf(preset) {
  const history = preset.prompts.findIndex(p => p.id === 'chatHistory')
  return preset.prompts.map((p, index) => {
    if (p.marker) return 'marker'
    if (p.absolute) return 'post'
    return history >= 0 && index > history ? 'post' : 'pre'
  })
}

/**
 * Where the prompts after the chat history go. 'prefix': the frozen prefix (per-turn
 * paragraphs with the turn). 'turn': every turn's message, kept in the history.
 * 'latest': every turn's message, and dropped from older messages when a provider's
 * history is rebuilt, which is what SillyTavern sends.
 * @type {PostMode[]}
 */
export const POST_MODES = ['prefix', 'latest', 'turn']
const sentEachTurn = (/** @type {{ postMode?: PostMode }} */ preset) => preset.postMode === 'turn' || preset.postMode === 'latest'

/** Whether the preset's post-history prompts went into the frozen prefix (not sent each turn). @param {Preset | null | undefined} preset */
export function hasPrefixRules(preset) {
  if (preset?.builtin) return hasBasicFormat(preset.options)
  preset = turnPreset(preset)
  if (!preset || sentEachTurn(preset)) return false
  const sections = sectionsOf(preset)
  return preset.prompts.some((p, i) => p.enabled && sections[i] === 'post' && str(p.content).trim())
}

// Macros whose value differs from one turn to the next.
// The app's variables count too: a card's script or another chat may change them between turns.
const PER_TURN = /\{\{\s*(lastUserMessage|lastCharMessage|lastMessage|random|pick|roll|time|date|weekday|isotime|isodate|incvar|decvar|addvar|incglobalvar|decglobalvar|addglobalvar|getglobalvar|hasglobalvar|globalvarexists)\b/i

/** @param {string} content */
export function isPerTurn(content) {
  return PER_TURN.test(content)
}

/** The {{setvar::…}} / {{setglobalvar::…}} macros in a text, nested braces included. @param {string} text */
function setterMacros(text) {
  /** @type {string[]} */
  const found = []
  const start = /\{\{\s*set(?:global)?var\s*::/gi
  let match
  while ((match = start.exec(text))) {
    let depth = 0
    let i = match.index
    for (; i < text.length - 1; i++) {
      const pair = text.slice(i, i + 2)
      if (pair !== '{{' && pair !== '}}') continue
      depth += pair === '{{' ? 1 : -1
      i++
      if (depth === 0) break
    }
    if (depth !== 0) break
    found.push(text.slice(match.index, i + 1))
    start.lastIndex = i + 1
  }
  return found
}

/**
 * Paragraphs: split on blank lines and `---` rules, the way presets lay out
 * blocks. A template block (EJS) running across blank lines stays in one piece.
 * @param {string} content
 */
function paragraphsOf(content) {
  const parts = content.replace(/^[ \t]*-{3,}[ \t]*$/gm, '').split(/\n[ \t]*\n/).filter(p => p.trim())
  if (!content.includes('<%')) return parts
  /** @type {string[]} */
  const out = []
  let open = ''
  for (const part of parts) {
    open = open ? `${open}\n\n${part}` : part
    if (templateClosed(open)) {
      out.push(open)
      open = ''
    }
  }
  if (open) out.push(open)
  return out
}

/** Whether every `<%` in `text` is closed and the code between the tags opens no more brackets than it closes. @param {string} text */
function templateClosed(text) {
  // The tags (not `<%%` literals) found by scanning, as /<%(?!%)[\s\S]*?%>/g matches them: that regex took
  // quadratic time on a preset full of `<%` with no `%>`.
  /** @type {string[]} */
  const tags = []
  let rest = ''
  let at = 0
  for (let open = text.indexOf('<%'); open >= 0; ) {
    if (text[open + 2] === '%') {
      open = text.indexOf('<%', open + 1)
      continue
    }
    const end = text.indexOf('%>', open + 2)
    if (end < 0) break
    tags.push(text.slice(open + 2, end))
    rest += text.slice(at, open)
    at = end + 2
    open = text.indexOf('<%', at)
  }
  if (/<%(?!%)/.test(rest + text.slice(at))) return false
  const code = tags.join('\n')
  const bare = code.replace(/(["'`])(?:\\.|(?!\1)[^\\])*\1/g, '')
  let depth = 0
  for (const c of bare) {
    if (c === '{' || c === '(' || c === '[') depth++
    else if (c === '}' || c === ')' || c === ']') depth--
  }
  return depth <= 0
}

/**
 * Where each prompt ends up: 'prefix' (frozen system prompt), 'turn' (each
 * turn's message), 'split' (its per-turn paragraphs go per turn, the rest into
 * the prefix) or 'marker' (card data placeholder).
 * @param {{ prompts: PresetPrompt[], postMode?: PostMode }} preset
 */
export function placementsOf(preset) {
  const turnMode = sentEachTurn(preset)
  return sectionsOf(preset).map((section, i) => {
    if (section === 'marker') return 'marker'
    if (section === 'pre') return 'prefix'
    if (turnMode) return 'turn'
    const paragraphs = paragraphsOf(preset.prompts[i].content)
    const perTurn = paragraphs.filter(isPerTurn).length
    if (!perTurn) return 'prefix'
    return perTurn === paragraphs.length ? 'turn' : 'split'
  })
}

/** @param {KeptPreset} preset */
export function presetSummary(preset) {
  const sections = sectionsOf(preset)
  const enabled = preset.prompts.filter((p, i) => p.enabled && sections[i] !== 'marker')
  return {
    id: preset.id,
    name: preset.name,
    prompts: preset.prompts.filter(p => !p.marker).length,
    enabled: enabled.length,
    regexScripts: Array.isArray(preset.regexScripts) ? preset.regexScripts.length : 0,
    importedAt: preset.importedAt,
    ...savedCompatibility(/** @type {ImportedPreset} */ (preset)),
    // 预设快照 of a built-in preset: shown with that preset's options, not as a list of entries.
    ...(isCopyRecord(preset) ? { builtin: true, base: preset.base } : {}),
  }
}

/**
 * 预设快照's name: `wanted` as typed, else 「<the preset's name> 快照」; a name some preset has already gets a
 * number after it (快照 2, 快照 3…), so two presets never read the same in a list.
 * @param {unknown} wanted
 * @param {unknown} sourceName
 * @param {Iterable<string>} taken - the names in use (the built-in presets' among them).
 */
export function snapshotName(wanted, sourceName, taken) {
  const used = new Set([...taken].map(name => String(name ?? '').trim()))
  const base = str(wanted).trim().slice(0, 76) || msg`${str(sourceName).trim().slice(0, 60) || msg`预设`} 快照`
  if (!used.has(base)) return base
  for (let n = 2; ; n++) if (!used.has(`${base} ${n}`)) return `${base} ${n}`
}

/**
 * 预设快照 of an imported preset: everything in it as it is now (entries, their order and switches, regex, the
 * scripts' switches, 选项的写法, 快捷开关) under a new id and `name`. What the player let its scripts do is asked
 * again, as for a preset read from a file; regex the workshop put in stays marked as the workshop's (`print`: the
 * workshop file the preset itself came from, '' for none).
 * @param {KeptPreset} source
 * @param {HelperScript[]} scripts - its Tavern Helper scripts as kept beside it.
 * @param {string} name
 */
export function snapshotPreset(source, scripts, name, print = '') {
  const copy = /** @type {KeptPreset} */ (importOwnPreset(exportPreset(structuredClone(source), scripts)))
  copy.name = name
  const marks = normalizeScripts(source.regexScripts).map(script => script.workshopPrint || print)
  copy.regexScripts = copy.regexScripts.map((script, i) => (marks[i] ? { ...script, workshopPrint: marks[i] } : script))
  return copy
}

/**
 * 选项的标签名或类名: up to 8 names as a tag or a class is written (letters, digits, CJK, _ - . :), from a list or a
 * text with commas, spaces or 、 between them; <>, a leading . and quotes dropped.
 * @param {unknown} value
 */
export function cleanChoiceNames(value) {
  const parts = Array.isArray(value) ? value : String(value ?? '').split(/[\s,，、;；|]+/)
  const names = parts.map(part => String(part ?? '').trim().replace(/^[<.\/'"]+|[>'"]+$/g, '')).filter(name => /^[A-Za-z_㐀-鿿][\w㐀-鿿.:-]{0,39}$/.test(name))
  return [...new Set(names)].slice(0, 8)
}

/** What the preset window shows of an imported preset. @param {ImportedPreset} preset */
export function presetDetail(preset) {
  const sections = sectionsOf(preset)
  const placements = placementsOf(preset)
  return {
    ...presetSummary(preset),
    postMode: POST_MODES.includes(/** @type {PostMode} */ (preset.postMode)) ? preset.postMode : 'prefix',
    showThoughts: preset.showThoughts === true,
    effort: PRESET_EFFORTS.includes(/** @type {PresetEffort} */ (preset.effort)) ? preset.effort : '',
    helperScripts: preset.helperScripts ?? 0,
    // What each script is and whether it is on (preset-scripts.mjs); helperSaved: their text is kept, so they run.
    helperList: Array.isArray(preset.helperList) ? preset.helperList : [],
    helperSaved: preset.helperSaved === true,
    helperReadAt: typeof preset.helperReadAt === 'string' ? preset.helperReadAt : '',
    scriptPermissions: isRecord(preset.scriptPermissions) ? preset.scriptPermissions : {},
    params: preset.params ?? {},
    regexScriptList: withUniqueIds(normalizeScripts(preset.regexScripts)),
    quick: preset.quick ?? [],
    uses: cleanPresetUses(preset.uses, preset.prompts) ?? { compact: [], memory: [], replace: {} },
    reasoningTags: cleanReasoningTags(preset.reasoningTags),
    choiceNames: cleanChoiceNames(preset.choiceNames),
    hideChoiceButtons: preset.hideChoiceButtons === true,
    prompts: preset.prompts.map((p, i) => ({ ...p, section: sections[i], placement: placements[i] })),
  }
}

/**
 * Apply an edit from the UI: name, postMode; per prompt enabled/content and,
 * as in SillyTavern's prompt editor, name/role/position (absolute = in-chat at
 * `depth`); `add` a new prompt, `remove` prompts, `order` (all ids, new order).
 * @param {ImportedPreset} preset
 * @param {FileJson} patch - from the page, checked field by field.
 */
export function editPreset(preset, patch) {
  // More than a use holds is refused, not cut: an entry switched on with it in the same edit would go to every turn.
  if (patch.uses !== undefined && USE_KINDS.some(kind => Array.isArray(patch.uses?.[kind]) && new Set(patch.uses[kind]).size > USES_MAX)) throw httpError(400, msg`每种用途最多 ${USES_MAX} 个条目`)
  if (typeof patch.name === 'string' && patch.name.trim()) preset.name = patch.name.trim().slice(0, 80)
  if (POST_MODES.includes(patch.postMode)) preset.postMode = patch.postMode
  // 努力程度: one of the levels, or '' for the settings' own.
  if (PRESET_EFFORTS.includes(patch.effort)) preset.effort = patch.effort
  else if (patch.effort === '') delete preset.effort
  for (const change of Array.isArray(patch.prompts) ? patch.prompts : []) {
    const prompt = preset.prompts.find(p => p.id === change?.id)
    if (!prompt) continue
    if (typeof change.enabled === 'boolean') prompt.enabled = change.enabled
    if (prompt.marker) continue
    if (typeof change.content === 'string') prompt.content = change.content
    if (typeof change.title === 'string' && change.title.trim()) prompt.name = change.title.trim().slice(0, 80)
    if (ROLES.has(change.role)) prompt.role = change.role
    if (typeof change.absolute === 'boolean') prompt.absolute = change.absolute
    if (change.depth !== undefined) {
      const depth = Math.trunc(Number(change.depth))
      if (Number.isFinite(depth)) prompt.depth = Math.min(999, Math.max(0, depth))
    }
  }
  if (patch.add && typeof patch.add === 'object') {
    /** @type {PresetPrompt} */
    const prompt = {
      id: `custom-${newId()}`,
      name: str(patch.add.name).trim().slice(0, 80) || '新条目',
      role: ROLES.has(patch.add.role) ? patch.add.role : 'system',
      content: str(patch.add.content),
      marker: false,
      absolute: false,
      depth: 4,
      enabled: true,
    }
    // New entries go just before the chat history, where SillyTavern users usually want them.
    const history = preset.prompts.findIndex(p => p.id === 'chatHistory')
    preset.prompts.splice(history >= 0 ? history : preset.prompts.length, 0, prompt)
  }
  if (Array.isArray(patch.remove)) {
    const gone = new Set(patch.remove.filter(id => preset.prompts.some(p => p.id === id && !p.marker)))
    preset.prompts = preset.prompts.filter(p => !gone.has(p.id))
    if (preset.quick) preset.quick = preset.quick.filter(id => !gone.has(id))
    if (preset.uses) {
      const uses = cleanPresetUses(preset.uses, preset.prompts)
      if (uses) preset.uses = uses
      else delete preset.uses
    }
  }
  if (Array.isArray(patch.order)) {
    const ids = preset.prompts.map(p => p.id)
    const order = patch.order.map(String)
    if (order.length !== ids.length || new Set(order).size !== ids.length || !order.every(id => ids.includes(id))) {
      throw httpError(409, msg`条目列表已经变了，刷新后再排`)
    }
    const byId = new Map(preset.prompts.map(p => [p.id, p]))
    preset.prompts = order.map(id => /** @type {PresetPrompt} */ (byId.get(id)))
  }
  // Its Tavern Helper scripts switched on or off, by their place in its list.
  if (Array.isArray(patch.helpers) && Array.isArray(preset.helperList)) {
    for (const change of patch.helpers) {
      const item = preset.helperList[Number(change?.index)]
      if (item && typeof change.on === 'boolean') item.on = change.on
    }
  }
  // 选项的标签名或类名: the preset's own way of writing choices, when the page does not know it (web/shared/basic.js).
  if (patch.choiceNames !== undefined) preset.choiceNames = cleanChoiceNames(patch.choiceNames)
  if (typeof patch.hideChoiceButtons === 'boolean') preset.hideChoiceButtons = patch.hideChoiceButtons
  // Entries pinned to the chat's quick-switch panel (what Tavern Helper floating menus are usually for).
  if (Array.isArray(patch.quick)) {
    const known = new Set(preset.prompts.filter(p => !p.marker).map(p => p.id))
    preset.quick = [...new Set(patch.quick.filter(id => known.has(id)))].slice(0, 40)
  }
  // 自定义思考标签 (plans/58): those kept, as the window leaves them (taking one away); a script adds by savePreset.
  if (patch.reasoningTags !== undefined) {
    const tags = cleanReasoningTags(patch.reasoningTags)
    if (tags.length) preset.reasoningTags = tags
    else delete preset.reasoningTags
  }
  // 预设条目的用途 (plans/57): which entries ask what of a compaction and of the 记忆簿, and whether they replace.
  if (patch.uses !== undefined) {
    const uses = cleanPresetUses(patch.uses, preset.prompts)
    if (uses) preset.uses = uses
    else delete preset.uses
  }
  return preset
}

// ─── Macros ─────────────────────────────────────────────────────────────

/**
 * SillyTavern macros as presets use them: names, {{setvar}}/{{getvar}} and
 * friends (the variables carry from the prefix into every turn), the last
 * messages, dates, {{random}}/{{roll}}. Innermost macros resolve first; an
 * unknown macro is left as written.
 * @param {string | null | undefined} text
 * @param {MacroContext} ctx
 * @returns {string}
 */
export function expandMacros(text, ctx) {
  // SillyTavern's older macros without braces, in any case, before the rest (as its MacroEngine does): presets write
  // 「绝不代替 <user> 做决定」 and mean the player's name. The name itself, not {{user}}: `${<user>的决策}` would
  // otherwise read as `${{{user}}…` and lose its braces.
  const source = String(text ?? '')
    .replace(/\{\{\/\/[\s\S]*?\}\}/g, '')
    .replace(/<USER>/gi, () => ctx.names?.user ?? '')
    .replace(/<(?:BOT|CHAR)>/gi, () => ctx.names?.char ?? '')
  // {{trim}} removes the whitespace around it.
  // RisuAI's {{#if}} and comparisons (web/shared/risu.js) on what the macros have filled in.
  return risuBlocks(expandFrom(source, 0, ctx, false).text).replace(/\s*\u0001\s*/g, '')
}

/**
 * Left to right, so a {{setvar}} takes effect before a later {{getvar}};
 * a macro's arguments are expanded before the macro itself.
 * @param {string} source
 * @param {number} start
 * @param {MacroContext} ctx
 * @param {boolean} inner - inside a macro's braces.
 * @returns {{ text: string, end: number }} `end` is the index after the closing braces when `inner`.
 */
function expandFrom(source, start, ctx, inner) {
  let out = ''
  let i = start
  while (i < source.length) {
    if (source.startsWith('{{', i)) {
      const body = expandFrom(source, i + 2, ctx, true)
      if (body.end < 0) {
        out += source.slice(i)
        return { text: out, end: -1 }
      }
      const value = macroValue(body.text, ctx)
      out += value === undefined ? `{{${body.text}}}` : value
      i = body.end
    } else if (inner && source.startsWith('}}', i)) {
      return { text: out, end: i + 2 }
    } else {
      out += source[i]
      i++
    }
  }
  return { text: out, end: inner ? -1 : i }
}

/**
 * A card or persona field as its marker puts it: its templates, then its macros ({{char}} and {{user}} in a
 * description), as SillyTavern's baseChatReplace runs them first. A field's macro inside a field is left as
 * written (undefined), so a description naming {{description}} cannot go round.
 * @param {string | null | undefined} text
 * @param {MacroContext} ctx
 * @returns {string | undefined}
 */
function cardField(text, ctx) {
  const value = String(text ?? '')
  if (ctx.inField) return undefined
  if (!value) return ''
  ctx.inField = true
  try {
    return expandMacros((ctx.render ?? (t => t))(value), ctx)
  } finally {
    ctx.inField = false
  }
}

const WEEKDAYS = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六']
const pad2 = (/** @type {number} */ n) => String(n).padStart(2, '0')

/** A macro's text; undefined: not one known here. @param {string} body @param {MacroContext} ctx @returns {string | undefined} */
function macroValue(body, ctx) {
  const [head, ...args] = body.split('::')
  const key = head.trim().toLowerCase()
  const now = new Date()
  // {{setvar}}, {{getvar}}, {{incglobalvar}}… (web/shared/vars.js): the preset's own variables, which every later turn
  // starts from (chat.presetVars), and the app's (`globals`, settings.globalVars: what the caller saves of them).
  const scopes = { local: ctx.vars, global: (ctx.globals ??= {}) }
  /** @typedef {'local' | 'global'} Scope */
  const variable = variableMacro(key, args.join('::'), {
    // Written under the name as it is, as SillyTavern does; read so too, else as a path (what a card's macros wrote).
    read: (/** @type {Scope} */ scope, /** @type {string} */ name) => readNamed(scopes[scope], name),
    write: (/** @type {Scope} */ scope, /** @type {string} */ name, /** @type {any} */ value, /** @type {any} */ change) => {
      if (scope === 'global') ctx.onGlobalMacro?.(name, change)
      if (value === undefined) delete scopes[scope][name]
      else scopes[scope][name] = value
    },
  })
  if (variable !== undefined) return variable
  switch (key) {
    case 'char': return ctx.names.char
    case 'user': return ctx.names.user
    case 'newline': return '\n'
    case 'trim': return '\u0001'
    case 'noop': return ''
    case 'original': return ctx.original ?? ''
    case 'lastusermessage': return ctx.lastUser ?? ''
    case 'lastcharmessage': return ctx.lastChar ?? ''
    case 'lastmessage': return ctx.lastUser ?? ctx.lastChar ?? ''
    case 'description': return cardField(ctx.card?.description, ctx)
    case 'personality': return cardField(ctx.card?.personality, ctx)
    case 'scenario': return cardField(ctx.card?.scenario, ctx)
    case 'persona': return cardField(ctx.persona?.description, ctx)
    case 'mesexamples': return cardField(ctx.card?.mesExample, ctx)
    case 'charprompt': return cardField(ctx.card?.systemPrompt, ctx)
    case 'charjailbreak': return cardField(ctx.card?.postHistoryInstructions, ctx)
    // By hand, not toLocale*String('zh-CN'): the Android app's Node has no ICU and would answer in English.
    case 'date': return `${now.getFullYear()}年${now.getMonth() + 1}月${now.getDate()}日`
    case 'time': return `${pad2(now.getHours())}:${pad2(now.getMinutes())}`
    case 'weekday': return WEEKDAYS[now.getDay()]
    // This device's own day, as {{date}} and {{isotime}} have it (toISOString's is UTC's).
    case 'isodate': return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`
    case 'isotime': return now.toTimeString().slice(0, 5)
  }
  if (/^(random|pick|roll)\b/.test(key)) return replaceMacros(`{{${body.trimStart()}}}`, ctx.names)
  return undefined
}

// ─── Assembly ───────────────────────────────────────────────────────────

/** A tag opened right before the chat history and closed right after it wraps
 * history we do not inline (the SDK session carries it), so the wrapper goes:
 * the opening tag to the end of its prompt, the start of the next through the
 * closing tag. The rest of both prompts (an output order after `</history>`)
 * stays. @param {{ prompts: PresetPrompt[] }} preset @param {Section[]} sections @returns {Map<string, string>} Map of prompt id → its content without the wrapper. */
function historyWrapper(preset, sections) {
  const history = preset.prompts.findIndex(p => p.id === 'chatHistory')
  if (history < 0) return new Map()
  const before = preset.prompts.slice(0, history).map((p, i) => /** @type {const} */ ([p, i])).reverse().find(([p, i]) => p.enabled && sections[i] === 'pre')
  const after = preset.prompts.slice(history + 1).map((p, i) => /** @type {const} */ ([p, i + history + 1])).find(([p, i]) => p.enabled && sections[i] === 'post' && !p.absolute)
  if (!before || !after) return new Map()
  const [open, close] = [before[0].content, after[0].content]
  const opened = [...open.matchAll(/<([^\s<>/]+)>/g)].map(m => m[1]).filter(tag => !open.includes(`</${tag}>`))
  const tag = opened.find(tag => close.includes(`</${tag}>`) && !close.includes(`<${tag}>`))
  if (!tag) return new Map()
  const end = `</${tag}>`
  return new Map([
    [before[0].id, open.slice(0, open.lastIndexOf(`<${tag}>`))],
    [after[0].id, close.slice(close.indexOf(end) + end.length)],
  ])
}

/**
 * The preset's part of the frozen system prompt.
 * @param {Preset} preset
 * @param {{ card: Card, persona: Pick<Persona, 'description'>, names: Names, worldBefore?: string, worldAfter?: string, render?: (text: string) => string, globals?: Record<string, any> }} data - { card, persona, names, worldBefore, worldAfter } with the
 *   constant worldbook text already rendered.
 * @returns {{ text: string, rules: string, vars: Record<string, any>, globals: Record<string, any>, lead: { role: 'user' | 'assistant', content: string }[] }}
 *   { text, rules, vars, lead }: `text` is the part before the chat history,
 *   `rules` the post-history prompts that read the same every turn (prefix
 *   mode), `vars` the macro variables every later turn starts from, `globals` the app's variables as its
 *   {{setglobalvar}} and the like left them (the object given, changed in place), `lead` the
 *   entries before the history marked 用户 or AI 助手, in order ([{ role, content }]), with the 系统 entries and
 *   markers after the first of them in the user messages where they sit (one user message for a run of them):
 *   messages of their own ahead of the history, as SillyTavern sends them. They read
 *   the same every turn, so they stay in the cached prefix.
 */
export function renderPresetPrefix(preset, { card, persona, names, worldBefore = '', worldAfter = '', render = text => text, globals = {} }) {
  preset = turnPreset(preset)
  const sections = sectionsOf(preset)
  const unwrapped = historyWrapper(preset, sections)
  /** @type {Record<string, any>} */
  const vars = {}
  /** @type {MacroContext & { card: Card }} */
  const ctx = { names, vars, globals, card, persona, render }
  // Templates first, then macros, as a worldbook entry renders (prompt.mjs renderEntry).
  const m = (/** @type {string} */ text) => expandMacros(render(text), ctx).trim()
  const format = (/** @type {string} */ template, /** @type {string} */ value, /** @type {RegExp} */ macro) => {
    const text = render(value)
    return text.trim() ? expandMacros(template.replace(macro, () => text), ctx).trim() : ''
  }
  /** @type {Record<string, () => string>} */
  const markers = {
    personaDescription: () => m(persona.description),
    charDescription: () => m(card.description),
    charPersonality: () => format(preset.formats.personality, card.personality, /\{\{personality\}\}/gi),
    scenario: () => format(preset.formats.scenario, card.scenario, /\{\{scenario\}\}/gi),
    dialogueExamples: () => m(card.mesExample.replace(/<START>/gi, preset.formats.exampleChat)),
    worldInfoBefore: () => (worldBefore ? preset.formats.wi.replace('{0}', () => worldBefore) : ''),
    worldInfoAfter: () => (worldAfter ? preset.formats.wi.replace('{0}', () => worldAfter) : ''),
  }
  /** @type {string[]} */
  const parts = []
  /** @type {{ role: 'user' | 'assistant', content: string }[]} */
  const lead = []
  // As SillyTavern sends them: only the 系统 entries (and the card's markers) ahead of the first 用户 / AI 助手 one make
  // the system prompt; those after it go where they sit, in a user message among the lead. Gathered into the system
  // prompt, a jailbreak-style preset's story and rules read as the model's own instructions, and Gemini refused
  // explicit turns far more often (2026-12-06, the same preset, card and input, sent alternately with SillyTavern in the same
  // runs: 12/16 against its 2/16; now 3/18 against its 3/18).
  const place = (/** @type {string} */ text) => {
    if (!lead.length) return parts.push(text)
    if (/** @type {typeof lead[number]} */ (lead.at(-1)).role === 'user') /** @type {typeof lead[number]} */ (lead.at(-1)).content += `\n\n${text}`
    else lead.push({ role: 'user', content: text })
  }
  let placedWorld = false
  preset.prompts.forEach((p, i) => {
    if (!p.enabled) return
    if (sections[i] === 'marker') {
      if (p.id.startsWith('worldInfo')) placedWorld = true
      const render = markers[p.id]
      const text = render ? render() : ''
      if (text) place(text)
      return
    }
    if (sections[i] !== 'pre') return
    // The card's own main prompt / post-history instructions replace the preset's, as in SillyTavern.
    let content = unwrapped.get(p.id) ?? p.content
    if (p.id === 'main' && card.systemPrompt.trim() && !p.forbidOverrides) {
      ctx.original = m(content)
      content = card.systemPrompt
    }
    const text = m(content)
    if (!text) return
    if (p.role === 'assistant') lead.push({ role: 'assistant', content: text })
    else if (p.role === 'user' && !lead.length) lead.push({ role: 'user', content: text })
    else place(text)
  })
  // A preset without worldbook markers would otherwise drop the constant entries.
  if (!placedWorld && (worldBefore || worldAfter)) parts.push([worldBefore, worldAfter].filter(Boolean).join('\n\n'))
  const rules = renderPost(preset, ctx, 'prefix')
  return { text: parts.join('\n\n'), rules, vars, globals, lead }
}

/** An entry sent after the chat history; `depth`: one in the chat. @typedef {{ text: string, role: PresetPrompt['role'], depth?: number }} PostItem */

/**
 * The post-history prompts' paragraphs for one side: 'prefix' takes those that
 * read the same every turn, 'turn' those that change (in turn mode, all of
 * them). Depth injections come first, deepest first, as SillyTavern orders them.
 * @param {Preset} preset
 * @param {MacroContext & { card: Card }} ctx
 * @param {'prefix' | 'turn'} side
 * @returns {PostItem[]} in that order
 */
function postItems(preset, ctx, side) {
  const render = ctx.render ?? (text => text)
  const sections = sectionsOf(preset)
  const unwrapped = historyWrapper(preset, sections)
  const turnMode = sentEachTurn(preset)
  /** @type {PostItem[]} */
  const relative = []
  /** @type {(PostItem & { depth: number })[]} */
  const injected = []
  preset.prompts.forEach((p, i) => {
    if (!p.enabled || sections[i] !== 'post') return
    let content = unwrapped.get(p.id) ?? p.content
    if (p.id === 'jailbreak' && ctx.card.postHistoryInstructions.trim() && !p.forbidOverrides) {
      ctx.original = expandMacros(render(content), ctx).trim()
      content = ctx.card.postHistoryInstructions
    }
    const texts = []
    for (const para of paragraphsOf(content)) {
      if ((turnMode || isPerTurn(para)) === (side === 'turn')) texts.push(expandMacros(render(para), ctx).trim())
      // A per-turn paragraph may also set a variable a later prefix paragraph reads (an output
      // order listing {{getvar::…}} blocks): set it now, as SillyTavern's in-order pass would.
      else if (side === 'prefix') for (const setter of setterMacros(para)) expandMacros(setter, ctx)
    }
    const text = texts.filter(Boolean).join('\n\n')
    if (!text) return
    const item = { text, role: ROLES.has(p.role) ? p.role : 'system' }
    if (p.absolute) injected.push({ ...item, depth: p.depth })
    else relative.push(item)
  })
  injected.sort((a, b) => b.depth - a.depth)
  return [...injected, ...relative]
}

const joinItems = (/** @type {PostItem[]} */ items) => items.map(item => item.text).join('\n\n')
const renderPost = (/** @type {Preset} */ preset, /** @type {MacroContext & { card: Card }} */ ctx, /** @type {'prefix' | 'turn'} */ side) => joinItems(postItems(preset, ctx, side))

/**
 * What a turn's part of the preset is made with.
 * @typedef {object} TailOptions
 * @property {Card} card
 * @property {Pick<Persona, 'description'> | null} [persona]
 * @property {Names} names
 * @property {Record<string, any>} [vars]
 * @property {Record<string, any> | null} [globals]
 * @property {(name: string, change: any) => void} [onGlobalMacro]
 * @property {string} [input]
 * @property {string} [lastChar]
 * @property {(text: string) => string} [render] - text => text, their templates through the turn's sandbox.
 */

/**
 * The preset's part of one turn's message: the paragraphs that change per turn (all post-history ones in turn mode).
 * @param {Preset} preset
 * @param {TailOptions} options
 */
export function renderPresetTail(preset, options) {
  return renderPresetTailParts(preset, options).text
}

/**
 * The same, rendered once, whole (`text`, as it goes in the turn's message) and by role, for a provider that takes
 * them as messages of their own after that message (engine.mjs turnMessages): `messages` each entry with its own role,
 * in order, a run of one role in one message ([{ role, text }]); `system` the 系统 entries, `user` the 用户 and AI 助手
 * ones, joined (what a turn kept before they went one message per role: engine.mjs tailMessagesOf reads both).
 * Under 同酒馆 ('latest'), the 聊天中 @深度 entries deeper than 0 go where SillyTavern puts them, in the chat (`deep`,
 * [{ depth, text }]: engine.mjs placeDeep), not with the rest.
 * @param {Preset} preset
 * @param {TailOptions} options
 */
export function renderPresetTailParts(preset, { card, persona, names, vars = {}, globals = {}, onGlobalMacro, input = '', lastChar = '', render = text => text }) {
  preset = turnPreset(preset)
  // The app's variables on a copy: `globals` in the answer is how this turn's macros left them, for the caller to save.
  const changed = structuredClone(globals ?? {})
  const all = postItems(preset, { names, vars: { ...vars }, globals: changed, onGlobalMacro, card, persona, lastUser: input, lastChar, render }, 'turn')
  const deep = /** @type {(PostItem & { depth: number })[]} */ (preset.postMode === 'latest' ? all.filter(item => /** @type {number} */ (item.depth) >= 1) : [])
  const items = all.filter(item => !deep.includes(/** @type {typeof deep[number]} */ (item)))
  // `messages`: by role, in order, a run of one role joined in one ([{ role, text }]), as SillyTavern sends them.
  const byRole = (/** @type {PostItem[]} */ list) => list.reduce((/** @type {Pick<PostItem, 'role' | 'text'>[]} */ out, item) => {
    if (out.at(-1)?.role === item.role) /** @type {PostItem} */ (out.at(-1)).text += `\n\n${item.text}`
    else out.push({ role: item.role, text: item.text })
    return out
  }, [])
  const partsOf = (/** @type {PostItem[]} */ list) => ({ text: joinItems(list), system: joinItems(list.filter(item => item.role === 'system')), user: joinItems(list.filter(item => item.role !== 'system')), messages: byRole(list) })
  // 预填: the AI 助手 entries at the very end (「首先从思考开始：<think>」), which SillyTavern sends as the reply's own
  // start, so the model writes on from there. `rest` is the rest, for when they go that way (engine.mjs prefillOf).
  let cut = items.length
  while (cut > 0 && items[cut - 1].role === 'assistant') cut--
  const prefill = joinItems(items.slice(cut))
  return { ...partsOf(items), prefill, rest: partsOf(items.slice(0, cut)), deep: deep.map(item => ({ depth: Math.min(9999, Math.trunc(item.depth)), text: item.text })), globals: changed }
}

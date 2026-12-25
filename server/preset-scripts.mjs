// The Tavern Helper scripts an imported SillyTavern preset carries, and the preset as Tavern Helper's preset functions
// see it (getPreset / replacePreset). The scripts run as a card's do (card-scripts.mjs, web/card-scripts.js), in every
// chat that uses the preset; their text is kept in a file beside the preset (store.getPresetScripts), since a big one
// is most of a megabyte and the preset list reads every preset whole. The preset keeps what each is (helperList) and
// whether it is on, which the player switches in the preset window.
import { EVERY_TURN_TITLE, builtinDetail, ownScripts } from './basic.mjs'
import { helperScriptsOf } from './schema.mjs'
import { cleanHelperList, helperSummary } from './helper-scripts.mjs'
import { cleanEntry } from '../web/shared/frame-permissions.js'
import { normalizeScripts, scriptFromTh, thRegex, withUniqueIds, withoutMarks } from '../web/shared/regex.js'
import { MARKERS, cleanPresetUses, presetCompatibility, presetEffort } from './presets.mjs'
import { newId } from './store.mjs'
import { pageMsg as t } from './i18n.mjs'

// A preset's scripts at most, all together (a big preset's seven came to 1.2 MB).
const MAX_SCRIPTS_CHARS = 8_000_000
const MAX_SCRIPTS = 40
const isRecord = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value)
const str = value => (typeof value === 'string' ? value : '')

/**
 * The scripts a preset file carries, each as kept beside the preset: { id, name, content, enabled, button, info }.
 * A SillyTavern preset has them in its extensions; a preset this app exported, in `helperScriptList`.
 */
export function presetScriptsOf(json) {
  const listed = json?.format ? json?.preset?.helperScriptList : helperScriptsOf(json?.extensions)
  return keptScripts(Array.isArray(listed) ? listed : [])
}

/**
 * Tavern Helper scripts as kept here: { id, name, content, enabled, button, info, data }, the first MAX_SCRIPTS while
 * they come to MAX_SCRIPTS_CHARS. Older Tavern Helper put a script's buttons beside it (`buttons`), newer in `button`.
 */
export function keptScripts(list) {
  let room = MAX_SCRIPTS_CHARS
  const buttonsOf = list => (Array.isArray(list) ? list : []).filter(isRecord).slice(0, 20).map(b => ({ name: str(b.name).slice(0, 40), visible: b.visible !== false }))
  return list
    .filter(script => isRecord(script) && typeof script.content === 'string')
    .slice(0, MAX_SCRIPTS)
    .filter(script => (room -= script.content.length) >= 0)
    .map(script => ({
      id: str(script.id).slice(0, 80),
      // No control characters: a name never reaches the keys kept apart for plugins' (card-scripts.mjs: \u0000plugin/).
      name: str(script.name).replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 120),
      content: script.content,
      enabled: script.enabled !== false,
      ...(isRecord(script.button)
        ? { button: { enabled: script.button.enabled !== false, buttons: buttonsOf(script.button.buttons) } }
        : Array.isArray(script.buttons) ? { button: { enabled: true, buttons: buttonsOf(script.buttons) } } : {}),
      info: str(script.info).slice(0, 4000),
      // Its own variables (Tavern Helper's script variables): its settings, as its author shipped them.
      ...(isRecord(script.data) && JSON.stringify(script.data).length <= 200_000 ? { data: script.data } : {}),
    }))
}

/** `preset` told what scripts it now has (their text is saved beside it): each on as its file had it. */
export function withPresetScripts(preset, scripts) {
  preset.helperScripts = scripts.length
  preset.helperList = cleanHelperList(helperSummary(scripts)) ?? []
  preset.helperSaved = scripts.length > 0
  // When they were read: a page running the old ones starts the new ones (web/app.js presetPageScripts).
  preset.helperReadAt = new Date().toISOString()
  return preset
}

/** A preset's scripts as they run: the text kept beside it, each on or off as the player switched it. */
export function scriptsAsSwitched(preset, scripts) {
  const list = Array.isArray(preset?.helperList) ? preset.helperList : []
  return (scripts ?? []).map((script, i) => ({ ...script, enabled: list[i] ? list[i].on !== false : script.enabled !== false }))
}

/** What the player lets this preset's scripts do: as frame-permissions.js keeps a card's. */
export function presetPermissions(preset) {
  return cleanEntry(preset?.scriptPermissions)
}

// ─── The preset as Tavern Helper's functions see it ─────────────────────
// SillyTavern's own entries are named differently there.
const TH_IDS = {
  enhanceDefinitions: 'enhance_definitions',
  worldInfoBefore: 'world_info_before',
  personaDescription: 'persona_description',
  charDescription: 'char_description',
  charPersonality: 'char_personality',
  worldInfoAfter: 'world_info_after',
  dialogueExamples: 'dialogue_examples',
  chatHistory: 'chat_history',
}
const FROM_TH = Object.fromEntries(Object.entries(TH_IDS).map(([own, th]) => [th, own]))
const ROLES = new Set(['system', 'user', 'assistant'])

function thPrompt(prompt) {
  const position = prompt.absolute ? { type: 'in_chat', depth: prompt.depth ?? 4, order: 100 } : { type: 'relative' }
  const id = TH_IDS[prompt.id] ?? prompt.id
  const extra = isRecord(prompt.extra) ? { extra: structuredClone(prompt.extra) } : {}
  if (prompt.marker) return { id, name: prompt.name, enabled: prompt.enabled !== false, position, ...extra }
  return { id, name: prompt.name, enabled: prompt.enabled !== false, position, role: prompt.role, content: prompt.content ?? '', ...extra }
}

/** One of this app's presets in Tavern Helper's shape (getPreset). A built-in preset is read as its entries. */
export function thPreset(preset) {
  const params = preset?.params ?? {}
  return {
    settings: {
      max_context: params.maxContext ?? 200000,
      max_completion_tokens: params.maxTokens ?? 8192,
      reply_count: 1,
      should_stream: true,
      temperature: params.temperature ?? 1,
      frequency_penalty: 0,
      presence_penalty: 0,
      top_p: params.topP ?? 1,
      repetition_penalty: 1,
      min_p: 0,
      top_k: 0,
      top_a: 0,
      seed: -1,
      squash_system_messages: false,
      // The preset's own 努力程度 and 显示思考 ask (its reasoning_effort / show_thoughts, presets.mjs), not the settings'.
      reasoning_effort: preset?.effort || 'auto',
      request_thoughts: preset?.showThoughts === true,
      request_images: false,
      enable_function_calling: false,
      enable_web_search: false,
      allow_sending_images: 'disabled',
      allow_compressing_images: false,
      character_name_prefix: 'none',
      wrap_user_messages_in_quotes: false,
    },
    prompts: (preset?.prompts ?? []).map(thPrompt),
    prompts_unused: [],
    // What scripts keep there of their own; thPresetWhole adds the regex and the scripts.
    extensions: isRecord(preset?.extensions) ? structuredClone(preset.extensions) : {},
    // 预设条目的用途 (plans/57): read only here; changed in the preset's window.
    ...(preset?.uses ? { uses: structuredClone(preset.uses) } : {}),
  }
}

/** The same with all a preset holds in its `extensions`: its regex, its Tavern Helper scripts (as switched) and its variables. */
export function thPresetWhole(preset, scripts = []) {
  const th = thPreset(preset)
  const helper = isRecord(th.extensions.tavern_helper) ? th.extensions.tavern_helper : {}
  return {
    ...th,
    extensions: { ...th.extensions, regex_scripts: (preset?.regexScripts ?? []).map(thRegex), tavern_helper: { ...helper, scripts: structuredClone(scriptsAsSwitched(preset, scripts)), variables: helper.variables ?? {} } },
  }
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)

/**
 * A list of regex in Tavern Helper's shape (SillyTavern's own is read too) as this app's scripts, over `base`, those it
 * replaces: one handed back as it was read stays as it is, whatever it has that Tavern Helper does not show; one left out
 * is gone. `shown`: the same scripts as a chat with changes of its own shows them, which say nothing of a change either.
 */
export function regexFromTh(list, base = [], shown = []) {
  const read = [...shown, ...base.map(thRegex)]
  const next = list.map(one => {
    const was = base.find(script => script.id === String(one?.id ?? ''))
    if (was && read.some(regex => same(regex, one))) return was
    return typeof one?.findRegex === 'string' ? withoutMarks(normalizeScripts([one]))[0] ?? null : scriptFromTh(one, was)
  })
  return withUniqueIds(next.filter(Boolean))
}

/**
 * `th.extensions` put into `preset` and its `scripts`; what it leaves out stays. `stale`: something else of the preset
 * was changed with it, so a list of regex shown some time ago is only carried along. → the scripts now.
 */
function applyThExtensions(preset, extensions, scripts, shownRegex, stale) {
  if (!isRecord(extensions)) return scripts
  const { regex_scripts: regex, tavern_helper: given, TavernHelper_scripts: _older, ...others } = extensions
  if (Array.isArray(regex) && !(stale && shownRegex.some(list => same(list, regex)))) preset.regexScripts = regexFromTh(regex, preset.regexScripts ?? [], shownRegex.at(-1))
  const helper = isRecord(given) ? given : Array.isArray(given) ? Object.fromEntries(given.filter(Array.isArray)) : {}
  if (isRecord(helper.variables) && (Object.keys(helper.variables).length || preset.extensions?.tavern_helper)) others.tavern_helper = { variables: helper.variables }
  if (Object.keys(others).length) preset.extensions = { ...preset.extensions, ...others }
  if (!Array.isArray(helper.scripts)) return scripts
  const next = keptScripts(helperScriptsOf({ tavern_helper: { scripts: helper.scripts } }))
  if (same(next, keptScripts(scriptsAsSwitched(preset, scripts)))) return scripts
  withPresetScripts(preset, next)
  return next
}

/**
 * `th` (Tavern Helper's shape, as replacePreset hands it) put into `preset`: each entry's switch, text, name, role
 * and place, the order of the entries, new entries added. An entry left out stays as it was; one moved to
 * prompts_unused is switched off (nothing outside the order is sent). → whether anything changed.
 * @param options.scripts - its Tavern Helper scripts, and `onScripts`: called with them when `th` has others.
 * @param options.shownRegex - its regex as the chat showed it (thPresetInfo), each time, the last as it does now: written
 *   back, that is no change.
 */
export function applyThPreset(preset, th, { scripts = [], onScripts = () => {}, shownRegex = [] } = {}) {
  if (!isRecord(th) || !Array.isArray(th.prompts)) throw new Error('预设的格式不对：缺少 prompts')
  const print = () => JSON.stringify([preset.prompts, preset.params, preset.effort ?? '', preset.showThoughts === true, preset.regexScripts ?? [], preset.extensions ?? {}])
  const before = print()
  // The settings as getPreset showed them: only what a script changed is taken (a default shown is no setting).
  const shown = thPreset(preset).settings
  const byId = new Map(preset.prompts.map(p => [p.id, p]))
  const seen = new Set()
  const ordered = []
  const aside = []
  const take = (item, used) => {
    if (!isRecord(item) || typeof item.id !== 'string' || !item.id) return
    let id = (FROM_TH[item.id] ?? item.id).slice(0, 80)
    const marks = MARKERS.has(id) && !item.content
    if (seen.has(id)) {
      // An entry copied with its id: an entry of its own, as Tavern Helper has it. A place there is once.
      if (!used || MARKERS.has(id) || typeof item.content !== 'string') return
      id = newId()
    }
    let prompt = byId.get(id)
    if (!prompt) {
      // A new entry: one with text of its own, or one of the places for the story, the card and the lorebooks.
      if (!marks && typeof item.content !== 'string') return
      prompt = { id, name: '', role: 'system', content: '', marker: marks, absolute: false, depth: 4, enabled: true }
      if (!used) aside.push(prompt)
    }
    seen.add(id)
    if (typeof item.enabled === 'boolean') prompt.enabled = item.enabled
    if (!prompt.marker) {
      if (typeof item.content === 'string') prompt.content = item.content
      if (ROLES.has(item.role)) prompt.role = item.role
    }
    if ((!prompt.marker || !prompt.name) && typeof item.name === 'string' && item.name.trim()) prompt.name = item.name.trim().slice(0, 80)
    if (isRecord(item.position)) {
      if (item.position.type === 'in_chat') {
        prompt.absolute = true
        const depth = Math.trunc(Number(item.position.depth))
        if (Number.isFinite(depth)) prompt.depth = Math.min(999, Math.max(0, depth))
      } else if (item.position.type === 'relative') prompt.absolute = false
    }
    if (isRecord(item.extra)) prompt.extra = item.extra
    if (!prompt.name) prompt.name = prompt.id
    if (used) ordered.push(prompt)
    else prompt.enabled = false
  }
  th.prompts.forEach(item => take(item, true))
  if (Array.isArray(th.prompts_unused)) th.prompts_unused.forEach(item => take(item, false))
  // Those not in the order (left out, or moved to prompts_unused) keep their places after the ordered ones.
  preset.prompts = [...ordered, ...preset.prompts.filter(p => !ordered.includes(p)), ...aside]
  if (isRecord(th.settings)) {
    const num = value => (Number.isFinite(Number(value)) && value !== null && value !== '' ? Number(value) : undefined)
    const params = { ...preset.params }
    const set = (key, thKey) => {
      const value = num(th.settings[thKey])
      if (value !== undefined && value !== shown[thKey]) params[key] = value
    }
    set('temperature', 'temperature')
    set('topP', 'top_p')
    set('maxTokens', 'max_completion_tokens')
    set('maxContext', 'max_context')
    preset.params = params
    const { reasoning_effort: effort, request_thoughts: thoughts } = th.settings
    if (typeof effort === 'string' && effort !== shown.reasoning_effort) {
      if (presetEffort(effort)) preset.effort = presetEffort(effort)
      else delete preset.effort
    }
    if (typeof thoughts === 'boolean' && thoughts !== shown.request_thoughts) {
      if (thoughts) preset.showThoughts = true
      else delete preset.showThoughts
    }
  }
  if (preset.quick) preset.quick = preset.quick.filter(id => preset.prompts.some(p => p.id === id))
  // An entry a script took away goes from what it was used for (plans/57).
  if (preset.uses) {
    const uses = cleanPresetUses(preset.uses, preset.prompts)
    if (uses) preset.uses = uses
    else delete preset.uses
  }
  const now = applyThExtensions(preset, th.extensions, scripts, shownRegex, print() !== before)
  if (now !== scripts) onScripts(now)
  return now !== scripts || print() !== before
}

// Tavern Helper's own default preset (createPreset without one): the places alone, in its order.
const PLACES = [
  ['worldInfoBefore', 'World Info (before)'], ['personaDescription', 'Persona Description'], ['charDescription', 'Char Description'], ['charPersonality', 'Char Personality'],
  ['scenario', 'Scenario'], ['worldInfoAfter', 'World Info (after)'], ['dialogueExamples', 'Chat Examples'], ['chatHistory', 'Chat History'],
].map(([id, name]) => ({ id, name, enabled: true, position: { type: 'relative' } }))

// What the app's own paragraphs of a built-in preset are called among its entries, as its window has them.
const OWN_NAMES = () => ({
  intro: t`开场身份`, rules: t`基本规则`, person: t`人称`, style: t`文风`, cliche: t`去人机感`, pace: t`剧情推进`, impersonation: t`防抢话`, knowledge: t`防全知`, repetition: t`防重复`,
  themes: t`题材尺度`, jailbreak: t`破限`, intimacy: t`亲密描写`, format: t`回复格式`, jailbreakTail: t`破限（结尾确认）`,
  'vn-intro': t`视觉小说`, 'vn-dialogue': t`对白`, 'vn-narration': t`旁白`, 'vn-scenery': t`场景描写`, 'vn-paging': t`段落`, 'vn-flavor': t`展开方式`,
})

/**
 * A built-in preset as entries, for scripts to read whole and make a preset of their own from: the narrator's rules, the
 * places the app lays out by itself, then what every reply is to follow, all as the player has set them now and in the
 * order the prompt has them.
 * @param language - the settings' 语言 (the rules name it)
 */
export function builtinToRead(preset, language) {
  const names = OWN_NAMES()
  const detail = builtinDetail(preset, language).prompts
  const at = place => detail.filter(entry => entry.kind !== 'marker' && entry.place === place)
    .map(({ id, slot, name, content, enabled }) => ({ id, name: name ?? names[slot] ?? slot, role: 'system', content, marker: false, absolute: false, depth: 4, enabled }))
  const places = PLACES.map(({ id, name }) => ({ id, name, role: 'system', content: '', marker: true, absolute: false, depth: 4, enabled: true }))
  // What hides 写前自查 goes with the rule that asks for it.
  const regexScripts = [...ownScripts(preset.options).slice(1), ...(preset.edits?.regexScripts ?? [])]
  // Under the title the narrator's rules call them by.
  const title = { id: 'every-turn', name: EVERY_TURN_TITLE, role: 'system', content: `## ${EVERY_TURN_TITLE}`, marker: false, absolute: false, depth: 4, enabled: true }
  return { ...preset, prompts: [...at('top'), ...places.slice(0, -1), title, ...at('rules'), places.at(-1), ...at('turn')], regexScripts }
}

/**
 * A new preset from Tavern Helper's shape (createPreset): what `th` holds, no more; without entries, the places alone, or
 * the card would not be in what is sent.
 * → { preset, scripts }
 */
export function newThPreset(name, th = null) {
  if (th !== null && !isRecord(th)) throw new Error('预设的格式不对：缺少 prompts')
  const preset = {
    id: newId(), name, prompts: [],
    formats: { wi: '{0}', scenario: '{{scenario}}', personality: '{{personality}}', exampleChat: '[Example Chat]' },
    regexScripts: [], helperScripts: 0, ...presetCompatibility({ extensions: th?.extensions }),
    params: { temperature: null, topP: null, maxTokens: null, maxContext: null },
    postMode: 'latest', importedAt: new Date().toISOString(),
  }
  let scripts = []
  applyThPreset(preset, { ...th, prompts: Array.isArray(th?.prompts) && th.prompts.length ? th.prompts : PLACES }, { onScripts: now => (scripts = now) })
  if (isRecord(th?.uses)) {
    const uses = cleanPresetUses(th.uses, preset.prompts)
    if (uses) preset.uses = uses
  }
  return { preset, scripts }
}

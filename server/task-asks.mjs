// @ts-check
// What the app asks of a model for its own tasks (a story archive, the 记忆簿's entries), put together in one place
// (plans/57 第一节): the system's words of the task (what to write) → the preset's asks (its entries given to the task:
// presets.mjs `uses`) → later, the plugins' asks → the player's 附加提示词 (context.mjs toolNote) → the output format,
// which nothing replaces (the app reads the reply by it). A preset's asks are added after the system's words, or take
// their place (`uses.replace`); the format stays either way.
import { replaceMacros } from './prompt.mjs'
import { replaceVariableMacros } from '../web/shared/vars.js'

/** @import { StateTree } from '../types/chat.d.ts' */
/** @import { KeptPreset, Preset, PresetPrompt } from '../types/card.d.ts' */
/** @typedef {NonNullable<ReturnType<typeof presetAsk>>} PresetAsk */

/** The most of a preset's asks for one task, in characters; past it, cut. */
export const PRESET_ASKS_MAX = 8000

/**
 * A preset's asks for a task (`kind`: 'compact' or 'memory'): its entries given to it, on, with something in them, in
 * their order, with their macros put in (`state`, `vars`: the variables at that moment; `names`) → { text, ids,
 * presetId, presetName, replace, truncated }, or null for none (a built-in preset has none).
 * @param {Preset | KeptPreset | null | undefined} preset
 * @param {'compact' | 'memory'} kind
 * @param {{ names?: { user: string, char: string }, state?: StateTree, vars?: { local: any, global: any } }} [options]
 */
export function presetAsk(preset, kind, { names = { user: '', char: '' }, state = {}, vars = { local: {}, global: {} } } = {}) {
  if (!preset || preset.builtin || !Array.isArray(preset.prompts)) return null
  const ids = Array.isArray(preset.uses?.[kind]) ? preset.uses[kind] : []
  const entries = /** @type {PresetPrompt[]} */ (ids.map(id => preset.prompts.find(p => p.id === id)).filter(p => p && p.enabled !== false && !p.marker && String(p.content ?? '').trim()))
  const rendered = entries.map(p => ({ id: p.id, text: replaceMacros(replaceVariableMacros(String(p.content), state, vars), names).trim() })).filter(one => one.text)
  if (!rendered.length) return null
  let text = rendered.map(one => one.text).join('\n\n')
  const truncated = text.length > PRESET_ASKS_MAX
  if (truncated) text = text.slice(0, PRESET_ASKS_MAX)
  return { text, ids: rendered.map(one => one.id), presetId: String(preset.id ?? ''), presetName: String(preset.name ?? ''), replace: preset.uses?.replace?.[kind] === true, truncated }
}

/** A preset's asks added after the task's words (the same say as the player's 附加提示词: the task and its format win). */
export const presetBlock = ask => `<预设的附加要求>\n${ask.text}\n</预设的附加要求>\n以上是预设「${ask.presetName}」给这类任务加的要求，照着做；和这项任务本身的说明、输出格式冲突的地方，以任务说明和输出格式为准。`

/**
 * The task's words put together: `what` (the system's, or the preset's in its place) → the preset's asks → `plugins`'
 * (each a block, plans/60) → `note` (the player's) → `format` (never replaced). Parts joined by `joiner`, empty ones
 * left out: with nothing but `what` and `format`, the same text as before there were asks.
 * @param {{ what?: string, ask?: Pick<PresetAsk, 'text' | 'presetName' | 'replace'> | null, plugins?: string[], note?: string, format?: string, joiner?: string }} options
 */
export function assembleTask({ what = '', ask = null, plugins = [], note = '', format = '', joiner = '\n' }) {
  const parts = [ask?.replace ? ask.text : what]
  if (ask && !ask.replace) parts.push(presetBlock(ask))
  parts.push(...plugins, note, format)
  return parts.filter(part => typeof part === 'string' && part !== '').join(joiner)
}

/** What a compaction or a 记忆簿 note records of the asks it used: { presetId, presetName, ids, replace } (or with `dropped`: tried, not kept). */
export const askRecord = (ask, dropped = false) => (ask ? { presetId: ask.presetId, presetName: ask.presetName, ids: [...ask.ids], replace: ask.replace, ...(ask.truncated ? { truncated: true } : {}), ...(dropped ? { dropped: true } : {}) } : null)

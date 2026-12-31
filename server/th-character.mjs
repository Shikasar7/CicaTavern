// @ts-check
// A card as Tavern Helper's character functions see it (getCharacter, replaceCharacter, createCharacter), both ways.
// The plain fields are the card's own; `version` and most of `extensions` are in the SillyTavern JSON its picture carries
// (cards.mjs cardRaw), and its scripts are read from there again whenever that changes (card-scripts.mjs remember).
import { normalizeCard, sillyTavernCard } from './cards.mjs'
import { helperSummary } from './helper-scripts.mjs'
import { regexFromTh } from './preset-scripts.mjs'
import { helperScriptsOf, schemaScript } from './schema.mjs'
import { editCard } from '../web/shared/card-edit.js'
import { stScripts, thRegex } from '../web/shared/regex.js'

const isRecord = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value)
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)

// Tavern Helper's names of the card's fields, and ours. Those from `personality` on it does not show; they are here too.
const FIELDS = { creator: 'creator', creator_notes: 'creatorNotes', description: 'description', personality: 'personality', scenario: 'scenario', mes_example: 'mesExample', system_prompt: 'systemPrompt', post_history_instructions: 'postHistoryInstructions' }
// What Tavern Helper leaves out of the extensions it shows: they are fields of their own, or other tools'.
const UNSHOWN = ['TavernHelper_scripts', 'TavernHelper_characterScriptVariables', 'fav', 'talkativeness', 'world', 'depth_prompt', 'pygmalion_id', 'github_repo', 'source_url', 'chub', 'risuai', 'sd_character_prompt']
// This app's own part of a card file (cards.mjs sillyTavernCard), and the card's field for each.
const OWN = { status_bar: 'statusBar', cover: 'cover', user_name: 'userName', read_only: 'readOnly', plots: 'plots', default_plot: 'defaultPlot' }

/** Tavern Helper's part of a card's extensions, in the shape it has now, from any older one. */
function helperOf(extensions) {
  const helper = extensions?.tavern_helper
  const now = Array.isArray(helper) ? Object.fromEntries(helper.filter(Array.isArray)) : isRecord(helper) ? helper : {}
  return { ...now, scripts: Array.isArray(now.scripts) && now.scripts.length ? now.scripts : helperScriptsOf(extensions), variables: now.variables ?? extensions?.TavernHelper_characterScriptVariables ?? {} }
}

/**
 * @param raw - its SillyTavern JSON (cardRaw), or null.
 * @param worldbook - the name of its lorebook, null for none.
 */
export function thCharacter(card, raw, worldbook = null) {
  const data = sillyTavernCard(card, raw).data
  const extensions = Object.fromEntries(Object.entries(data.extensions).filter(([key]) => !UNSHOWN.includes(key)))
  return structuredClone({
    id: card.id,
    name: card.name,
    avatar: card.id,
    version: typeof data.character_version === 'string' ? data.character_version : '',
    ...Object.fromEntries(Object.entries(FIELDS).map(([th, own]) => [th, card[own] ?? ''])),
    first_messages: [card.firstMes ?? '', ...(card.alternateGreetings ?? [])],
    tags: card.tags ?? [],
    worldbook,
    extensions: /** @type {Record<string, any>} */ ({ ...extensions, regex_scripts: (Array.isArray(card.regexScripts) ? card.regexScripts : []).map(thRegex), tavern_helper: helperOf(data.extensions) }),
  })
}

/** Whether `given` (Tavern Helper's shape, any part of it) says anything of what is in the card's own JSON. */
export const touchesRaw = given => typeof given?.version === 'string' || (isRecord(given?.extensions) && Object.keys(given.extensions).some(key => key !== 'regex_scripts'))

/**
 * `given` put into `doc` ({ card, raw? }) in place, as Tavern Helper's replaceCharacter does: what it leaves out stays,
 * each key of `extensions` it has is replaced whole. `rename`: its `name` is the card's from now on. The lorebook and the
 * picture are the caller's.
 */
export function applyThCharacter(doc, given, { rename = false } = {}) {
  const { card } = doc
  const first = Array.isArray(given.first_messages) ? given.first_messages : null
  editCard(card, {
    ...(rename && typeof given.name === 'string' && given.name.trim() ? { name: given.name } : {}),
    ...Object.fromEntries(Object.entries(FIELDS).filter(([th]) => typeof given[th] === 'string').map(([th, own]) => [own, given[th]])),
    // As there: an empty list takes the others away, not the first.
    ...(first ? { greetings: first.length ? first : [card.firstMes ?? ''] } : {}),
    ...(Array.isArray(given.tags) ? { tags: given.tags } : {}),
  }, { cut: false })
  const extensions = isRecord(given.extensions) ? given.extensions : {}
  if (Array.isArray(extensions.regex_scripts)) card.regexScripts = regexFromTh(extensions.regex_scripts, Array.isArray(card.regexScripts) ? card.regexScripts : [])
  if (!touchesRaw(given)) return doc
  const shown = thCharacter(card, doc.raw ?? null)
  // One of the oldest files (its fields not in `data`), or a card with no file of its own: as a card file is now.
  const raw = isRecord(doc.raw?.data) ? doc.raw : sillyTavernCard(card, doc.raw ?? null)
  const { data } = raw
  let changed = false
  if (typeof given.version === 'string' && given.version !== shown.version) {
    data.character_version = given.version
    changed = true
  }
  for (const [key, value] of Object.entries(extensions)) {
    if (key === 'regex_scripts' || UNSHOWN.includes(key) || same(value, shown.extensions[key])) continue
    data.extensions = { ...(isRecord(data.extensions) ? data.extensions : {}) }
    if (key === 'tavern_helper') {
      // Partial too: its scripts alone, or its variables alone.
      const helper = { ...shown.extensions.tavern_helper, ...(isRecord(value) ? value : {}) }
      if (same(helper, shown.extensions.tavern_helper)) continue
      changed = true
      data.extensions.tavern_helper = helper
      delete data.extensions.TavernHelper_scripts
      delete data.extensions.TavernHelper_characterScriptVariables
      Object.assign(card, { helperScripts: helperScriptsOf(data.extensions).length, helperList: helperSummary(helperScriptsOf(data.extensions)), mvuSchema: schemaScript(data.extensions) })
      continue
    }
    changed = true
    data.extensions[key] = value
    if (key !== 'cicatavern') continue
    const read = normalizeCard({ data: { name: card.name, extensions: { cicatavern: value } } })
    for (const [part, field] of Object.entries(OWN)) if (!same(value?.[part], shown.extensions.cicatavern?.[part])) card[field] = read[field]
  }
  if (changed) doc.raw = raw
  return doc
}

/**
 * One field of the card's extensions set to `value`, or taken away (`unset`), as SillyTavern's writeExtensionField does:
 * any of them, those Tavern Helper does not show too. `world` is the caller's (its lorebook).
 */
export function writeCardExtension(doc, key, value, unset = false) {
  if (key === 'regex_scripts') return applyThCharacter(doc, { extensions: { regex_scripts: unset || !Array.isArray(value) ? [] : value } })
  if (!UNSHOWN.includes(key) && !unset) return applyThCharacter(doc, { extensions: { [key]: value } })
  if (key === 'tavern_helper' || key === 'cicatavern') return applyThCharacter(doc, { extensions: { [key]: key === 'cicatavern' ? {} : { scripts: [], variables: {} } } })
  const raw = isRecord(doc.raw?.data) ? doc.raw : sillyTavernCard(doc.card, doc.raw ?? null)
  const { [key]: _was, ...others } = isRecord(raw.data.extensions) ? raw.data.extensions : {}
  raw.data.extensions = unset ? others : { ...others, [key]: value }
  // The one of these the app uses itself.
  if (key === 'depth_prompt') doc.card.depthPrompt = !unset && typeof value?.prompt === 'string' ? value.prompt : ''
  doc.raw = raw
  return doc
}

/** A new card called `name` from Tavern Helper's shape (createCharacter) → { card, raw }: read as a file with that in it is. */
export function newThCharacter(name, given = {}) {
  const text = value => (typeof value === 'string' ? value : '')
  const list = value => (Array.isArray(value) ? value.filter(item => typeof item === 'string') : [])
  const [first = '', ...others] = list(given.first_messages)
  const { regex_scripts: regex, ...extensions } = isRecord(given.extensions) ? given.extensions : {}
  const raw = {
    spec: 'chara_card_v3', spec_version: '3.0',
    data: {
      name,
      ...Object.fromEntries(Object.keys(FIELDS).map(th => [th, text(given[th])])),
      first_mes: first, alternate_greetings: others, tags: list(given.tags), character_version: text(given.version),
      extensions: { ...extensions, ...(Array.isArray(regex) ? { regex_scripts: stScripts(regexFromTh(regex)) } : {}) },
    },
  }
  return { card: normalizeCard(raw), raw }
}

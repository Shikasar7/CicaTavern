// 做成 mod (plans/19 第八节 3, M4b): a card installed from the workshop and changed here, set against the version
// installed → the mod that turns the one into the other, as a list of changes the author can leave out one by one.
//
// Compared as the app keeps cards (normalizeCard), so what an import tidies is no change; written as SillyTavern
// JSON (the card exported now), which is what a mod carries (mods.mjs applyMod).
import { normalizeCard } from '../cards.mjs'
import { helperScriptsOf } from '../schema.mjs'
import { MOD_FORMAT, MOD_MANIFEST, cleanMod } from './mods.mjs'
import { stable } from './format.mjs'

// What makes two entries the same to a player: not how the file wrote them.
const ENTRY_KEYS = ['comment', 'keys', 'secondaryKeys', 'content', 'constant', 'enabled', 'order', 'position', 'selective', 'selectiveLogic', 'probability', 'useProbability', 'caseSensitive', 'wholeWords']
const sameEntry = (a, b) => ENTRY_KEYS.every(key => stable(a[key]) === stable(b[key]))
const FIELDS = { description: 'description', personality: 'personality', scenario: 'scenario', systemPrompt: 'systemPrompt', postHistory: 'postHistoryInstructions', firstMes: 'firstMes', depthPrompt: 'depthPrompt' }

const dataOf = raw => (raw?.data && typeof raw.data === 'object' ? raw.data : raw ?? {})
const short = (text, n = 40) => {
  const one = String(text ?? '').replace(/\s+/g, ' ').trim()
  return one.length > n ? `${one.slice(0, n)}…` : one
}

/**
 * @param baseRaw - the card file installed, as SillyTavern JSON.
 * @param currentRaw - the card as it is now, exported (http.mjs packedCardFile).
 * @param current - the card as kept here (store), with the player's changes.
 * @param forId - the workshop item id of the card.
 * @param leave - keys of changes the author leaves out.
 * → { mod (as mod.json writes it), changes: [{ key, kind, title, detail? }], notes: [text] }
 */
export function diffCard({ baseRaw, currentRaw, current, forId, leave = [] }) {
  const base = normalizeCard(baseRaw)
  const left = new Set(leave)
  const changes = []
  const notes = []
  const take = (key, kind, title, detail = '') => {
    changes.push({ key, kind, title, ...(detail ? { detail } : {}) })
    return !left.has(key)
  }
  const mod = { format: MOD_FORMAT, version: 1, for: forId, entries: { add: [], replace: [], off: [] }, regex: { add: [], off: [] }, scripts: { add: [], off: [] }, openings: { add: [] }, fields: {} }
  const now = dataOf(currentRaw)
  const stEntries = Array.isArray(now.character_book?.entries) ? now.character_book.entries : []
  const stEntryOf = uid => stEntries.find((entry, i) => String(entry?.uid ?? entry?.id ?? i) === uid)

  // 世界书条目, by uid: new ones added, changed ones replaced, deleted or turned off ones turned off.
  const before = new Map((base.book?.entries ?? []).map(entry => [entry.uid, entry]))
  const after = new Map((current.book?.entries ?? []).map(entry => [entry.uid, entry]))
  for (const [uid, entry] of after) {
    const was = before.get(uid)
    const title = entry.comment || short(entry.content, 20)
    if (!was) {
      const st = stEntryOf(uid)
      if (st && take(`entry-add:${uid}`, 'entry-add', title, short(entry.content, 80))) mod.entries.add.push(st)
    } else if (!sameEntry(was, entry)) {
      if (was.enabled && !entry.enabled && sameEntry({ ...was, enabled: false }, entry)) {
        if (take(`entry-off:${uid}`, 'entry-off', title)) mod.entries.off.push({ uid, title: was.comment })
      } else {
        const st = stEntryOf(uid)
        if (st && take(`entry-replace:${uid}`, 'entry-replace', title, short(entry.content, 80))) mod.entries.replace.push({ uid, title: was.comment, entry: st })
      }
    }
  }
  for (const [uid, was] of before) {
    if (after.has(uid)) continue
    if (was.enabled && take(`entry-off:${uid}`, 'entry-gone', was.comment || short(was.content, 20))) mod.entries.off.push({ uid, title: was.comment })
  }

  // 几段文字: what was written after the old text is added to it; anything else replaces it.
  for (const [name, key] of Object.entries(FIELDS)) {
    const was = String(base[key] ?? '')
    const is = String(current[key] ?? '')
    if (was === is) continue
    const append = was.trim() && is.startsWith(was) ? is.slice(was.length).replace(/^\s+/, '') : null
    if (take(`field:${name}`, append ? 'field-append' : 'field-replace', name, short(append ?? is, 80))) mod.fields[name] = append ? { append } : { replace: is }
  }

  // 开场: new ones added; one taken away cannot be said by a mod.
  const openings = new Set(base.alternateGreetings)
  current.alternateGreetings.forEach((text, i) => {
    if (!openings.has(text) && take(`opening:${i}`, 'opening', short(text, 40))) mod.openings.add.push(text)
  })
  if (base.alternateGreetings.some(text => !current.alternateGreetings.includes(text))) notes.push('opening-removed')

  // 正则, by id.
  const regexBefore = new Map(base.regexScripts.map(script => [script.id, script]))
  const regexAfter = new Map(current.regexScripts.map(script => [script.id, script]))
  const stRegex = Array.isArray(now.extensions?.regex_scripts) ? now.extensions.regex_scripts : []
  for (const [id, script] of regexAfter) {
    const was = regexBefore.get(id)
    if (was && stable(was) === stable(script)) continue
    if (was && !was.disabled && script.disabled && stable({ ...was, disabled: true }) === stable(script)) {
      if (take(`regex-off:${id}`, 'regex-off', script.scriptName)) mod.regex.off.push({ id, name: was.scriptName })
      continue
    }
    const st = stRegex.find(one => one?.id === id) ?? script
    // A changed one: the old turned off and the new added, one change to the author.
    if (!take(`regex:${id}`, was ? 'regex-replace' : 'regex-add', script.scriptName)) continue
    if (was) mod.regex.off.push({ id, name: was.scriptName })
    mod.regex.add.push(st)
  }
  for (const [id, was] of regexBefore) if (!regexAfter.has(id) && !was.disabled && take(`regex-off:${id}`, 'regex-off', was.scriptName)) mod.regex.off.push({ id, name: was.scriptName })

  // 酒馆助手脚本, by id or name.
  const keyOf = script => String(script.id || script.name || '')
  const scriptsBefore = new Map(helperScriptsOf(dataOf(baseRaw).extensions).map(script => [keyOf(script), script]))
  const scriptsAfter = new Map(helperScriptsOf(now.extensions).map(script => [keyOf(script), script]))
  for (const [key, script] of scriptsAfter) {
    const was = scriptsBefore.get(key)
    if (was && stable(was) === stable(script)) continue
    const name = script.name || key
    if (was && was.enabled !== false && script.enabled === false && stable({ ...was, enabled: false }) === stable(script)) {
      if (take(`script-off:${key}`, 'script-off', name)) mod.scripts.off.push({ id: was.id ?? '', name: was.name ?? '' })
      continue
    }
    if (take(`script:${key}`, was ? 'script-replace' : 'script-add', name)) {
      if (was) mod.scripts.off.push({ id: was.id ?? '', name: was.name ?? '' })
      mod.scripts.add.push(script)
    }
  }
  for (const [key, was] of scriptsBefore) if (!scriptsAfter.has(key) && was.enabled !== false && take(`script-off:${key}`, 'script-off', was.name || key)) mod.scripts.off.push({ id: was.id ?? '', name: was.name ?? '' })

  // 状态栏, the whole of it.
  if (stable(base.statusBar) !== stable(current.statusBar) && current.statusBar) {
    const bar = now.extensions?.cicatavern?.status_bar
    if (bar && take('statusBar', 'statusBar', '')) mod.statusBar = bar
  }
  return { mod, changes, notes }
}

/** A mod with nothing in it (every change left out, no pictures): there is nothing to publish. */
export function emptyMod(mod) {
  const m = cleanMod(mod)
  return !m.entries.add.length && !m.entries.replace.length && !m.entries.off.length && !m.regex.add.length && !m.regex.off.length && !m.scripts.add.length && !m.scripts.off.length && !m.openings.add.length && !Object.keys(m.fields).length && !m.statusBar && !m.pack
}

export { MOD_MANIFEST }

// @ts-check
// Prompts a card's scripts inject (Tavern Helper injectPrompts / uninjectPrompts), kept on the chat they were made in
// (`chat.scriptInjections`), as Tavern Helper keeps them to the chat file. Made by a script on the server
// (card-scripts.mjs) or in a frame on the page (web/compat.js, through the chat's /injections route), read by the turn
// (engine.mjs buildPrompt). The history is cached as sent, so an injection goes into the turn's own message, not back
// among earlier messages: at depth 0 after the player's input, deeper ones before it. `once` ones go after the turn that
// sent them: one made while a reply is being written was not in that turn, so it stays for the next.

/** @import { ScriptInjection } from '../types/chat.d.ts' */

const MAX_PROMPTS = 50
const MAX_CHARS = 60_000
const ROLES = new Set(['system', 'assistant', 'user'])
// Whose an injection is (`from`): `plugin:<id>`, `card:<id>`, `preset:<id>` or `global:<name>`, as the page or the
// server's sandbox names the frame or script that made it (never what the script says). A plugin turned off,
// uninstalled, held or locked takes its own out of every chat (dropInjections; the release check on 2026-12-08: they
// stayed and went on into every turn).
const SOURCE = /^(plugin|card|preset|global):[^\s]{1,120}$/

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)

/** One prompt as a script wrote it, checked; null for one without an id. A `filter` function cannot be kept: the prompt counts as on. */
function cleanPrompt(prompt, once, from) {
  if (!isObject(prompt) || prompt.id === undefined || prompt.id === null) return null
  return {
    ...(typeof from === 'string' && SOURCE.test(from) ? { from } : {}),
    id: String(prompt.id).slice(0, 120),
    position: prompt.position === 'none' ? 'none' : 'in_chat',
    depth: Math.max(0, Math.min(1000, Math.round(Number(prompt.depth) || 0))),
    role: ROLES.has(prompt.role) ? prompt.role : 'system',
    content: String(prompt.content ?? ''),
    scan: prompt.should_scan === true || prompt.position === 'none',
    ...(once ? { once: true } : {}),
  }
}

/**
 * `prompts` injected into `chat` (replacing those of the same id). → whether the chat changed: a script that injects
 * the same prompts again each time its chat opens changes nothing.
 * @param {{ scriptInjections?: ScriptInjection[] }} chat
 * @param {unknown} prompts - one or a list, as the script wrote them.
 * @param {{ once?: boolean, from?: string | null, writing?: boolean }} [options] - `writing`: a reply is being written. The same `once` prompt as the one that turn sent is then one
 *   more, for the next turn (`again` tells them apart in afterTurn).
 */
export function injectPrompts(chat, prompts, { once = false, from = null, writing = false } = {}) {
  const asked = /** @type {ScriptInjection[]} */ ((Array.isArray(prompts) ? prompts : [prompts]).map(prompt => cleanPrompt(prompt, once, from)).filter(Boolean))
  if (!asked.length) return false
  const added = asked.map(prompt => {
    const { again = 0, ...old } = (chat.scriptInjections ?? []).find(one => one.id === prompt.id) ?? {}
    if (!prompt.once || !same(old, prompt)) return prompt
    const times = again + (writing ? 1 : 0)
    return times ? { ...prompt, again: times } : prompt
  })
  const ids = new Set(added.map(prompt => prompt.id))
  const next = [...(chat.scriptInjections ?? []).filter(prompt => !ids.has(prompt.id)), ...added].slice(-MAX_PROMPTS)
  let total = 0
  const kept = next.filter(prompt => (total += prompt.content.length) <= MAX_CHARS)
  const was = chat.scriptInjections ?? []
  // The same prompts again: they stay where they were.
  if (kept.length === was.length && kept.every(prompt => was.some(old => same(old, prompt)))) return false
  chat.scriptInjections = kept
  return true
}

/** The prompts of `ids` taken out of `chat`. → whether any was there. */
export function uninjectPrompts(chat, ids) {
  const gone = new Set((Array.isArray(ids) ? ids : [ids]).map(String))
  const before = chat.scriptInjections ?? []
  const kept = before.filter(prompt => !gone.has(prompt.id))
  if (kept.length === before.length) return false
  if (kept.length) chat.scriptInjections = kept
  else delete chat.scriptInjections
  return true
}

/**
 * What a turn makes of `chat`'s injections: `before` and `after` the player's input (by depth, deepest first), and
 * `scan`, the text keyword entries also look through.
 */
export function turnInjections(chat) {
  const list = chat.scriptInjections ?? []
  const sent = list.filter(prompt => prompt.position === 'in_chat' && prompt.content.trim())
  const item = prompt => ({ title: '', text: prompt.content })
  return {
    before: sent.filter(prompt => prompt.depth > 0).sort((a, b) => b.depth - a.depth).map(item),
    after: sent.filter(prompt => prompt.depth === 0).map(item),
    scan: list.filter(prompt => prompt.scan).map(prompt => prompt.content).join('\n'),
  }
}

/** What `from` injected taken out of `chat` (a plugin off or gone). → whether any was there. */
export function dropInjections(chat, from) {
  const before = chat.scriptInjections ?? []
  const kept = before.filter(prompt => prompt.from !== from)
  if (kept.length === before.length) return false
  if (kept.length) chat.scriptInjections = kept
  else delete chat.scriptInjections
  return true
}

/** The `once` injections of `chat` as a turn is put together: what afterTurn takes out once it has its reply. */
export const onceOf = chat => (chat.scriptInjections ?? []).filter(prompt => prompt.once).map(prompt => ({ ...prompt }))

/** After a turn: the `once` injections it `sent` (onceOf) go; one made or changed since stays for the next. → whether any went. */
export function afterTurn(chat, sent) {
  const before = chat.scriptInjections ?? []
  const kept = before.filter(prompt => !prompt.once || !sent.some(one => same(one, prompt)))
  if (kept.length === before.length) return false
  if (kept.length) chat.scriptInjections = kept
  else delete chat.scriptInjections
  return true
}

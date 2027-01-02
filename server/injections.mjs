// @ts-check
// Prompts a card's scripts inject (Tavern Helper injectPrompts / uninjectPrompts), kept on the chat they were made in
// (`chat.scriptInjections`), as Tavern Helper keeps them to the chat file. Made by a script on the server
// (card-scripts.mjs) or in a frame on the page (web/compat.js, through the chat's /injections route), read by the turn
// (engine.mjs buildPrompt). The history is cached as sent, so an injection goes into the turn's own message, not back
// among earlier messages: at depth 0 after the player's input, deeper ones before it. `once` ones go after the turn that
// sent them: one made while a reply is being written was not in that turn, so it stays for the next.
//
// A `once` one may be part of the player's message (`withMessage`, plans/97): the player read the letter on a card's 3D
// stage, and the next line they send says so. It is kept with the message it went with (the node's `sentWith`), which
// 编辑重发 sends anew with it, and by which the card knows on this branch what was done (injectionsOf). Till then it has a
// place, the reply it was done at (`at`): it goes with a message that follows that reply, or another version of it, and not
// with one sent from an earlier place, where the letter has not come yet (goesAfter). The others are as they were: a
// script that injects at every turn would be in a message sent anew twice.

/** @import { ScriptInjection } from '../types/chat.d.ts' */

const MAX_PROMPTS = 50
const MAX_CHARS = 60_000
const ROLES = new Set(['system', 'assistant', 'user'])
// Whose an injection is (`from`): `plugin:<id>`, `card:<id>`, `preset:<id>` or `global:<name>`, as the page or the
// server's sandbox names the frame or script that made it (never what the script says). A plugin turned off,
// uninstalled, held or locked takes its own out of every chat (dropInjections; the release check on 2026-12-08: they
// stayed and went on into every turn).
const SOURCE = /^(?:(?:plugin|card|preset):\S{1,120}|global:[^\r\n\u2028\u2029]{1,120})$/

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)

/** One prompt as a script wrote it, checked; null for one without an id. A `filter` function cannot be kept: the prompt counts as on. */
function cleanPrompt(prompt, { once, withMessage, from, at }) {
  if (!isObject(prompt) || prompt.id === undefined || prompt.id === null) return null
  return {
    ...(typeof from === 'string' && SOURCE.test(from) ? { from } : {}),
    id: String(prompt.id).slice(0, 120),
    position: prompt.position === 'none' ? 'none' : 'in_chat',
    depth: Math.max(0, Math.min(1000, Math.round(Number(prompt.depth) || 0))),
    role: ROLES.has(prompt.role) ? prompt.role : 'system',
    content: String(prompt.content ?? ''),
    scan: prompt.should_scan === true || prompt.position === 'none',
    ...(once || withMessage ? { once: true } : {}),
    ...(withMessage ? { withMessage: true, ...(at ? { at } : {}), ...(typeof prompt.label === 'string' && prompt.label.trim() ? { label: prompt.label.trim().slice(0, 40) } : {}) } : {}),
  }
}

/** Whether `prompt` may go with a message that follows the reply `parentId`. @param {any} chat @param {ScriptInjection} prompt @param {string} parentId */
function goesAfter(chat, prompt, parentId) {
  if (!prompt.at || prompt.at === parentId) return true
  const above = chat.nodes?.[prompt.at]?.parent
  return Boolean(above) && above === chat.nodes?.[parentId]?.parent
}

/**
 * `prompts` injected into `chat` (replacing those of the same id). → whether the chat changed: a script that injects
 * the same prompts again each time its chat opens changes nothing.
 * @param {{ scriptInjections?: ScriptInjection[] }} chat
 * @param {unknown} prompts - one or a list, as the script wrote them.
 * @param {{ once?: boolean, withMessage?: boolean, from?: string | null, at?: string, writing?: boolean }} [options] - `writing`: a reply is being written. The same `once` prompt as the one that turn sent is then one
 *   more, for the next turn (`again` tells them apart in afterTurn). `at`: the latest reply of the open branch.
 */
export function injectPrompts(chat, prompts, { once = false, withMessage = false, from = null, at = '', writing = false } = {}) {
  const asked = /** @type {ScriptInjection[]} */ ((Array.isArray(prompts) ? prompts : [prompts]).map(prompt => cleanPrompt(prompt, { once, withMessage, from, at })).filter(Boolean))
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
 * What a turn after the reply `parentId` makes of `chat`'s injections: `before` and `after` the player's input (by depth,
 * deepest first), and `scan`, the text keyword entries also look through.
 */
export function turnInjections(chat, parentId = '') {
  const list = (chat.scriptInjections ?? []).filter(prompt => goesAfter(chat, prompt, parentId))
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

/** Of the injections a turn sent (onceOf), those that are part of the player's message, as its node keeps them. */
export const withMessage = sent => sent.filter(prompt => prompt.withMessage).map(({ again: _again, at: _at, ...prompt }) => prompt)

/** What the player is told of those that are part of a message: [{ id, from, label, text }]. Without the script's own label, how its words begin. @param {ScriptInjection[] | undefined} list */
const told = list => (list ?? []).filter(prompt => prompt.withMessage).map(({ id, from, label, content }) => {
  const words = content.replace(/^[\s（(【[]+|[\s）)】\]]+$/g, '').replace(/\s+/g, ' ')
  return { id, from: from ?? '', label: label ?? (words.length > 18 ? `${words.slice(0, 17)}…` : words || id), text: content.slice(0, 500) }
})
/** Those a message after the reply `tip` would take along, for the page to show over the input box. */
export const waitingActs = (chat, tip) => told((chat.scriptInjections ?? []).filter(prompt => goesAfter(chat, prompt, tip)))
/** Those a message of the player's took along. */
export const sentActs = node => told(node.sentWith)

/**
 * 编辑重发: what was part of `message` put into `chat` for the turn that sends it anew, but for what the player took off
 * (`without`, by id). One made again under its id takes its place only if it goes with this turn.
 */
export function bringBack(chat, message, without = []) {
  const here = new Set([...(chat.scriptInjections ?? []).filter(prompt => goesAfter(chat, prompt, message?.parent)).map(prompt => prompt.id), ...without])
  const back = (message?.sentWith ?? []).filter(prompt => !here.has(prompt.id))
  if (back.length) chat.scriptInjections = [...back, ...(chat.scriptInjections ?? [])]
}

/**
 * CicaTavern.chat.injections(): what `from` has in `chat`: `waiting` for a message sent at the end of `path` (or for every
 * one), and `sent` as part of the player's messages on it, the earliest first. The same id more than once: done again.
 */
export function injectionsOf(chat, path, from) {
  const own = list => (list ?? []).filter(prompt => prompt.from === from)
  const tip = path.findLast(node => node.role === 'assistant')?.id ?? ''
  return {
    waiting: own(chat.scriptInjections).filter(prompt => goesAfter(chat, prompt, tip)).map(prompt => ({ id: prompt.id, once: prompt.once === true, withMessage: prompt.withMessage === true })),
    sent: path.filter(node => !node.deleted).flatMap(node => own(node.sentWith).map(prompt => ({ nodeId: node.id, id: prompt.id }))),
  }
}

/** The `once` injections of `chat` as a turn after the reply `parentId` is put together: what afterTurn takes out once it has its reply. */
export const onceOf = (chat, parentId = '') => (chat.scriptInjections ?? []).filter(prompt => prompt.once && goesAfter(chat, prompt, parentId)).map(prompt => ({ ...prompt }))

/**
 * After a turn: the `once` injections it `sent` (onceOf) go; one made or changed since stays for the next, and what the
 * player did while the reply was written was done at that reply: `reply` takes the place of `parent`. → whether any went.
 */
export function afterTurn(chat, sent, { parent = '', reply = '' } = {}) {
  const before = chat.scriptInjections ?? []
  const kept = before.filter(prompt => !prompt.once || !sent.some(one => same(one, prompt)))
  if (reply) for (const prompt of kept) if (prompt.at && prompt.at === parent) prompt.at = reply
  if (kept.length === before.length) return false
  if (kept.length) chat.scriptInjections = kept
  else delete chat.scriptInjections
  return true
}

// @ts-check
// What code in a frame reads and does of the open chat through the app (plans/84): CicaTavern.model, .chat and the
// writing half of .memory. A card's page has the first two as well; a plugin is held to what it declared, here again
// after the page. Nothing here says where a model is or how it is paid for: a model is one of three places the player
// filled ('chat', 'helper', 'own'), by its name.
import { httpError, newId } from './store.mjs'
import { msg } from './i18n.mjs'
import { activePath, childrenOf } from './chats.mjs'
import { displayText } from './state.mjs'
import { gateOf } from '../web/shared/game/marks.js'
import { storyText } from './gameplay-record.mjs'
import { KINDS, memoryOf, titleKey } from './memory.mjs'
import { storyVisible } from './memory-story.mjs'
import { storyTurns } from './recap.mjs'
import { applyMemoryOps, installLog } from './memory-write.mjs'

/** @import { Card, Persona, Style } from '../types/card.d.ts' */
/** @import { Chat, MemoryEntry, MemoryRecord, MemorySnapshot, StoryNode } from '../types/chat.d.ts' */
/** @import { Provider, Settings } from '../types/settings.d.ts' */
/** A model by its place. `label`: the name the page shows. @typedef {{ ref: string, label: string }} Place */
/** null: none there. @typedef {{ chat: Place | null, helper: Place | null, own: Place | null }} Places */

/** A refusal the caller's code can tell apart (error.code), beside the words for the player. @param {number} status @param {string} message @param {string} code */
export const refusal = (status, message, code) => Object.assign(httpError(status, message), { apiCode: code })

export const MODEL_USES = Object.freeze(/** @type {const} */ (['chat', 'helper', 'own']))
/** At most this many output tokens for one CicaTavern.model.generate. */
export const MODEL_MAX_TOKENS = 65536
const PAGE = 100
const PAGE_CHARS = 300_000

/** The models the player chose for plugins, by plugin: { id: 'provider/model' }. @param {any} meta global-scripts.json @returns {Record<string, string>} */
export const pluginModels = meta => (meta?.pluginModels && typeof meta.pluginModels === 'object' && !Array.isArray(meta.pluginModels) ? meta.pluginModels : {})
/** The same with plugin `id`'s set to `ref`, or taken out. @param {any} meta @param {string} id @param {string | null | undefined} ref */
export function withPluginModel(meta, id, ref) {
  const { [id]: _old, ...rest } = pluginModels(meta)
  return ref ? { ...rest, [id]: ref } : rest
}

/** What a model is called; null for none there. @param {unknown} ref @param {Provider[]} providers */
const nameOf = (ref, providers) => {
  if (typeof ref !== 'string' || !ref.includes('/')) return null
  const at = ref.indexOf('/')
  const provider = providers.find(one => one.id === ref.slice(0, at))
  // One that writes stories alone is not lent (story-session.mjs).
  const model = provider?.storyOnly ? null : provider?.models?.find(one => one.id === ref.slice(at + 1))
  return model ? String(model.label || model.id).trim() || model.id : null
}

/**
 * The three places a model can be asked for: { chat, helper, own } → { ref, label } or null where there is none (none
 * chosen, one no longer there, the chat's on a subscription, which cannot be borrowed).
 * @param {Chat} chat @param {{ settings: Settings, providers: Provider[], own?: string | null }} from
 * @returns {Places}
 */
export function modelPlaces(chat, { settings, providers, own = null }) {
  const tip = activePath(chat).findLast(node => node.role === 'assistant')
  const place = (/** @type {unknown[]} */ refs) => {
    for (const ref of refs) {
      const label = nameOf(ref, providers)
      if (label) return { ref: /** @type {string} */ (ref), label }
    }
    return null
  }
  return {
    chat: place([tip?.api ? tip.model : null, chat.model || settings.model]),
    helper: place([settings.media?.helperModel]),
    own: place([own]),
  }
}

/** CicaTavern.model.list(): [{ id, label, ready }], a plugin's with its own. @param {Places} places @param {{ plugin?: boolean }} [options] */
export const modelList = (places, { plugin = false } = {}) =>
  MODEL_USES.filter(use => use !== 'own' || plugin).map(id => ({ id, label: places[id]?.label ?? '', ready: Boolean(places[id]) }))

const shown = (/** @type {Chat} */ chat) => activePath(chat).filter(node => !node.deleted)
/** A floor's versions, itself among them. @param {Chat} chat @param {StoryNode} node @returns {StoryNode[]} */
export const versionsOf = (chat, node) => (node.parent ? childrenOf(chat, node.parent).filter(kid => !kid.deleted && kid.role === node.role) : [node])

/** CicaTavern.chat.info(). `picks`: the chat's persona, style and preset as its next turn takes them. @param {Chat} chat @param {{ card?: Card | null, picks?: { persona: Persona, style: Style } | null, preset?: { name?: string } | null, model?: Place | null }} what */
export function chatInfo(chat, { card, picks, preset, model }) {
  const path = shown(chat)
  return {
    id: chat.id, title: chat.title ?? '', cardId: chat.cardId, card: card?.name ?? chat.names?.char ?? '', user: chat.names?.user ?? '',
    messages: path.length, turns: path.filter(node => node.role === 'user').length,
    preset: preset?.name ?? '', style: { name: picks?.style?.name ?? '', text: picks?.style?.text ?? '' }, model: model?.label ?? '',
  }
}

/** CicaTavern.chat.messages({ from, limit }): the open branch, a page at a time, as written. @param {Chat} chat @param {{ from?: number, limit?: number }} [options] */
export function chatMessages(chat, { from = 0, limit = PAGE } = {}) {
  if (!Number.isInteger(from) || !Number.isInteger(limit) || limit < 1) throw refusal(400, msg`from 和 limit 要是整数`, 'invalid')
  const path = shown(chat)
  const start = Math.min(path.length, Math.max(0, from < 0 ? path.length + from : from))
  const messages = []
  let chars = 0
  for (let id = start; id < path.length && messages.length < Math.min(limit, PAGE); id++) {
    const node = path[id]
    const text = node.text ?? ''
    chars += text.length
    if (messages.length && chars > PAGE_CHARS) break
    const versions = versionsOf(chat, node)
    // 游戏规则: the roll the player's message was settled by, for a picture of the dice to show again, never to roll again.
    const check = node.role === 'user' && node.check ? { roll: node.check.roll, stat: node.check.stat, modifier: node.check.modifier, total: node.check.total, dc: node.check.dc, tier: node.check.tier } : null
    messages.push({ messageId: id, nodeId: node.id, role: node.role === 'user' ? 'user' : 'assistant', text, hidden: node.hidden === true, version: Math.max(0, versions.indexOf(node)), versions: versions.length, ...(check ? { check } : {}) })
  }
  const next = start + messages.length
  return { total: path.length, from: start, next: next < path.length ? next : null, messages }
}

/** The latest reply, if a version may be put beside it; `nodeId`: the one the caller means. @param {Chat} chat @param {unknown} nodeId */
function latestReply(chat, nodeId) {
  const tip = activePath(chat).at(-1)
  if (tip?.role !== 'assistant' || tip.id === 'root' || !tip.parent || tip.deleted) throw refusal(409, msg`最新一楼不是角色的回复`, 'no-reply')
  if (nodeId !== undefined && nodeId !== tip.id && !versionsOf(chat, tip).some(node => node.id === nodeId)) throw refusal(409, msg`最新的回复已经变了，没有改`, 'changed')
  return tip
}

/**
 * CicaTavern.chat.addVersion(text): another version of the latest reply, the one shown from now on. It is that reply in
 * everything but its words: its variables, its game and its place in the story; the one it was made from stays, a swipe
 * away. → { nodeId, versions }. A reply still without its text is not made here: the version is that text, with its turn's
 * variables (http.mjs frame-api, engine.mjs editMessage).
 * @param {Chat} chat @param {unknown} text @param {{ nodeId?: string }} [options]
 */
export function addVersion(chat, text, { nodeId } = {}) {
  const words = String(text ?? '').replace(/\r\n/g, '\n').trim()
  if (!words) throw refusal(400, msg`内容不能为空`, 'invalid')
  const tip = latestReply(chat, nodeId)
  // The one meant is no longer the one shown: the player went to another version meanwhile.
  if (nodeId !== undefined && nodeId !== tip.id) throw refusal(409, msg`最新的回复已经变了，没有改`, 'changed')
  if (childrenOf(chat, tip.id).length) throw refusal(409, msg`后面还有收起的回合，先恢复或接着写一轮`, 'folded')
  if (tip.compaction) throw refusal(409, msg`这条回复上有剧情存档，不能加版本`, 'archived')
  // A subscription session goes on only from a reply it wrote itself.
  if (tip.sdk) throw refusal(409, msg`Claude 订阅写的回复不能加版本，可以直接修改它`, 'subscription')
  const node = structuredClone(tip)
  // Not what the model did to write it (its thinking, its tool calls, the time it took), nor the pictures and readings of
  // the old words: they are files of that version. What it cost stays, as the context is counted from it.
  for (const key of /** @type {const} */ (['cut', 'edited', 'historyTrim', 'memoryLog', 'reasoning', 'pluginFeedback', 'timing', 'steps', 'thought', 'media'])) delete node[key]
  if (node.api?.truncated) delete node.api.truncated
  if (node.gate && !gateOf(words)) delete node.gate
  const now = new Date().toISOString()
  Object.assign(node, { id: newId(), sel: null, createdAt: now, text: words, display: displayText(storyText(words, tip.game, tip.sim), tip.reasoningTags ?? []) })
  chat.nodes[node.id] = node
  chat.nodes[tip.parent].sel = node.id
  return { nodeId: node.id, versions: versionsOf(chat, node).length }
}

/** CicaTavern.chat.showVersion(nodeId): another version of the latest reply shown. → the node to select. @param {Chat} chat @param {unknown} nodeId */
export function versionToShow(chat, nodeId) {
  if (typeof nodeId !== 'string' || !nodeId) throw refusal(400, msg`要写 nodeId`, 'invalid')
  latestReply(chat, nodeId)
  return nodeId
}

/**
 * CicaTavern.memory.add / update / remove by a plugin: one change to the 记忆簿 in force, on the latest reply, kept in its
 * 最近修改与撤销 as any other. What the player pinned, wrote or set aside is not a plugin's to change.
 * → { entry } (null when removed), or { same: true } when nothing changed.
 * @param {Chat} chat
 * @param {{ op: 'add' | 'update' | 'remove', id?: string, entry?: any }} change
 * @param {{ plugin: string, history: MemoryRecord[] }} from
 */
export function writeEntry(chat, { op, id, entry }, { plugin, history }) {
  const path = activePath(chat)
  const tip = path.at(-1)
  if (tip?.role !== 'assistant' || childrenOf(chat, tip.id).length) throw refusal(409, msg`请先恢复后面的回合，或接着写一轮再改记忆`, 'folded')
  const before = memoryOf(path)
  const old = (before?.entries ?? []).find(one => one.id === id)
  if (op !== 'add') {
    if (!old) throw refusal(404, msg`没有这条记忆`, 'not-found')
    if (old.edited || old.pinned || !storyVisible(old.story)) throw refusal(403, msg`这条记忆是玩家改过、固定或限定的，插件不能动`, 'protected')
  }
  const raw = entry && typeof entry === 'object' ? entry : {}
  if (op !== 'remove') {
    const title = op === 'add' ? raw.title : raw.title ?? /** @type {MemoryEntry} */ (old).title
    const text = op === 'add' ? raw.text : raw.text ?? /** @type {MemoryEntry} */ (old).text
    if (typeof title !== 'string' || !title.trim() || title.trim().length > 40 || typeof text !== 'string' || !text.trim() || text.trim().length > 600) throw refusal(400, msg`标题 1 到 40 字，正文 1 到 600 字`, 'invalid')
    if (op === 'add' && !KINDS.includes(raw.kind)) throw refusal(400, msg`kind 只能是 person、event、thing、promise`, 'invalid')
  }
  // The player took one of this title out and said not to note it again.
  if (op === 'add' && before?.blocked?.some(one => titleKey(one.title) === titleKey(raw.title))) throw refusal(403, msg`玩家删过同名的记忆，不再记录`, 'protected')
  const turn = storyTurns(path)
  const kept = op === 'remove' ? null : {
    kind: KINDS.includes(raw.kind) ? raw.kind : old?.kind, title: String(raw.title ?? old?.title).trim(), text: String(raw.text ?? old?.text).trim(),
    keys: Array.isArray(raw.keys) ? raw.keys.map(String) : old?.keys ?? [],
    ...(op === 'add' ? { from: turn, to: turn } : {}),
  }
  /** @type {{ snapshot: MemorySnapshot, log: MemoryRecord | null }} */
  let made
  try {
    made = /** @type {{ snapshot: MemorySnapshot, log: MemoryRecord | null }} */ (applyMemoryOps(before, [op === 'remove' ? { type: 'delete', id } : { type: op === 'add' ? 'add' : 'edit', id, entry: kept }], { actor: 'plugin', plugin, history }))
  } catch (error) {
    throw /** @type {any} */ (error).status === 409 && !/** @type {any} */ (error).memoryConflict ? refusal(409, /** @type {Error} */ (error).message, 'full') : error
  }
  if (made.snapshot === before) return { same: true, entry: old }
  if (op !== 'remove' && Buffer.byteLength(JSON.stringify(made.snapshot.entries.find(one => one.lastOp === made.snapshot.lastOp))) > 4096) throw refusal(400, msg`记忆过长，请精简后保存（标题 40 字、正文 600 字、整条 4 KiB）`, 'invalid')
  tip.memory = made.snapshot
  installLog(tip, made.log)
  return { entry: op === 'remove' ? null : made.snapshot.entries.find(one => one.lastOp === made.snapshot.lastOp) }
}

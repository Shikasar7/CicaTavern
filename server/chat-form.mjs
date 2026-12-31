// @ts-check
// A chat file in its second form (4.0 writes it; 3.2.1 only reads it, so that going back from 4.0 keeps the story).
// A reply keeps the variables, the venue's board and the sheet whole as they stood there: most of a long chat's file is
// the same thing again. In the second form such a field is the change from the nearest floor above that has it.
//
//   { …the chat's own fields, nodes: { root: a floor asking for the newer app }, storedAs: 2,
//     packed: { fields: ['state', …], same: { display: 'text' }, nodes: { id: floor } } }
//
// `nodes` is what a version before 3.2.1 shows: it plays on from that floor at worst, and `packed` stays as it was.
// In `packed.nodes` a field of `fields` is whole, or { $from, $c }: the change $c (0: none) from the floor $from, or
// with $from null the value itself (one that has a key named $from). A field of `same` that is 0 is the other's text.
// Changes: ['=', value] · ['o', [keys gone], { key: change }] (a new key goes last) · ['e', { index: change }] ·
// ['a', [start, gone, [items]], …] one after another.

// The three field names are always declared; later fields are additive. A change never
// borrows a sibling. Count edges even across an already decoded node (64 inclusive).
// Optional packed.context preserves the original interpretation if an older app edited the notice.
import { applyChange, broken, record } from '../web/shared/chat-delta.js'

/** @import { Chat } from '../types/chat.d.ts' */

export const CHAT_FORM = 2
export const CORE_FIELDS = Object.freeze(['state', 'sim', 'game'])
export const NOTICE = '这段对话是用更新的 CicaTavern 存的，请更新后再打开。'
const CONTEXT = ['id', 'cardId', 'names', 'presetId', 'bookIds', 'personaId', 'styleId']
/** @param {any} chat @returns {Record<string, any>} */
export const chatContext = chat => Object.fromEntries(CONTEXT.filter(k => Object.hasOwn(chat, k) && chat[k] !== undefined).map(k => [k, chat[k]]))
/** @param {any} chat */
export const isPacked = chat => record(chat) && Object.hasOwn(chat, 'storedAs')

/**
 * Parents first without recursion; the actual output map keeps the input's key order.
 * @param {any} nodes a chat file's, not checked yet
 */
export function ancestorOrder(nodes) {
  if (!record(nodes) || !Object.hasOwn(nodes, 'root') || nodes.root?.parent !== null) throw broken()
  const done = new Set()
  /** @type {string[]} */
  const order = []
  for (const id of Object.keys(nodes)) {
    if (done.has(id)) continue
    let at = id
    /** @type {string[]} */
    const chain = []
    while (!done.has(at)) {
      if (typeof at !== 'string' || !Object.hasOwn(nodes, at) || nodes[at]?.id !== at) throw broken()
      done.add(at)
      chain.push(at)
      if (at === 'root') break
      at = nodes[at].parent
    }
    if (at !== 'root' && chain.includes(at)) throw broken()
    while (chain.length) order.push(/** @type {string} */ (chain.pop()))
  }
  return order
}

/** @param {any} file */
function noticeChanged(file) {
  const root = file.nodes?.root
  return !record(file.nodes) || Object.keys(file.nodes).length !== 1 || !record(root) ||
    root.id !== 'root' || root.parent !== null || root.role !== 'assistant' || root.sel !== null ||
    root.text !== NOTICE || root.display !== NOTICE || !record(root.state) || Object.keys(root.state).length ||
    Object.keys(root).some(k => !['id','parent','role','text','display','state','sel','createdAt'].includes(k))
}

/**
 * Only a read-only preview may ignore an older app's edits to the placeholder.
 * @param {any} file as it was parsed, in either form; null: there was none
 * @returns {Chat} `file` itself in the first form (so null for null, whatever the type says)
 */
export function unpackChat(file, { preview = false } = {}) {
  if (!isPacked(file)) return file
  if (file.storedAs !== CHAT_FORM) throw Object.assign(new Error('chat file: a newer form'), { code: 'CHAT_NEWER' })
  const { storedAs, packed, ...chat } = file
  const { fields, nodes: kept, same, context } = packed ?? {}
  if (!Array.isArray(fields) || new Set(fields).size !== fields.length || !CORE_FIELDS.every(f => fields.includes(f)) ||
      fields.some(f => typeof f !== 'string' || !f || ['id','parent','sel','text','display','role','__proto__','constructor','prototype'].includes(f)) ||
      !record(same) || same.display !== 'text' || Object.keys(same).length !== 1) throw broken()
  const order = ancestorOrder(kept)
  if (context !== undefined && (!record(context) || Object.keys(context).some(k => !CONTEXT.includes(k)))) throw broken()
  const edited = noticeChanged(file) || (context !== undefined && JSON.stringify(chatContext(file)) !== JSON.stringify(chatContext(context)))
  if (edited && !preview) throw Object.assign(new Error('The notice was edited by an older app'), { code: 'CHAT_EDITED' })
  if (edited && context) {
    for (const key of CONTEXT) {
      if (Object.hasOwn(context, key)) chat[key] = context[key]
      else delete chat[key]
    }
  }
  const nodes = { ...kept }
  for (const id of order) {
    const node = nodes[id] = { ...kept[id] }
    if (node.display === 0) {
      if (typeof node.text !== 'string') throw broken()
      node.display = node.text
    }
  }
  for (const field of fields) {
    const nearest = new Map()
    for (const id of order) {
      const node = nodes[id]
      const base = nearest.get(node.parent)
      if (!Object.hasOwn(node, field)) {
        nearest.set(id, base)
        continue
      }
      const value = node[field]
      let depth = 0
      if (record(value) && Object.hasOwn(value, '$from')) {
        const { $from, $c } = value
        if (Object.keys(value).length !== 2 || !Object.hasOwn(value, '$c')) throw broken()
        if ($from === null) {
          if (!Array.isArray($c) || $c[0] !== '=') throw broken()
          node[field] = applyChange(undefined, $c)
        } else {
          if (!base || $from !== base.id || base.depth >= 64) throw broken()
          depth = base.depth + 1
          const prior = nodes[$from][field]
          node[field] = $c === 0 ? prior : applyChange(prior, $c)
        }
      }
      nearest.set(id, { id, depth })
    }
  }
  chat.nodes = nodes
  if (edited) chat.noticeEdited = true
  return chat
}

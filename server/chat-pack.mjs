// @ts-check
import { record } from '../web/shared/chat-delta.js'
import { CHAT_FORM, CORE_FIELDS, NOTICE, ancestorOrder, chatContext } from './chat-form.mjs'
import { bytes, candidate, savesSpace } from './chat-change.mjs'

/** @import { Chat } from '../types/chat.d.ts' */
/** @import { Prior } from './chat-change.mjs' */

// Return the original first-form object when compression cannot pay for its
// own envelope. Nothing here changes the live tree, including a shared base.
/** @param {Chat} chat @returns {any} what goes in the file: `chat` itself, or its second form (chat-form.mjs) */
export function packChat(chat) {
  if (Object.hasOwn(chat, 'packed') || Object.hasOwn(chat, 'storedAs') || !chat.nodes?.root) return chat
  /** @type {string[]} */
  let order
  try {
    order = ancestorOrder(chat.nodes)
  } catch (error) {
    if (/** @type {any} */ (error).code === 'CHAT_BROKEN') return chat // older, noncanonical tree: never change its representation
    throw error
  }
  /** @type {Record<string, any>} */
  const nodes = { ...chat.nodes }
  const notice = { root: { id: 'root', parent: null, role: 'assistant', text: NOTICE, display: NOTICE, state: {}, sel: null, createdAt: chat.createdAt } }
  const packed = { fields: CORE_FIELDS, same: { display:'text' }, context: chatContext(chat), nodes }
  // Charge the whole placeholder and metadata; no second full serialization.
  let saved = -bytes({ nodes: notice, storedAs: CHAT_FORM, packed: { ...packed, nodes:{} } })
  for (const id of order) {
    const node = nodes[id]
    if (node.display === 0) return chat
    if (typeof node.display === 'string' && node.display === node.text) {
      nodes[id] = { ...node, display: 0 }
      saved-- // the zero placeholder; count omitted strings last
    }
  }
  for (const field of CORE_FIELDS) {
    /** @type {Map<string | null, Prior>} */
    const nearest = new Map()
    for (const id of order) {
      const node = chat.nodes[id]
      const base = nearest.get(node.parent)
      const value = node[field]
      if (value === undefined) {
        if (base) nearest.set(id, base)
        continue
      }
      const next = base
        ? candidate(base, value, c => ({ $from: base.id, $c: c }))
        : { value, size: bytes(value), depth: 0 }
      next.id = id
      nearest.set(id, next)
      let encoded = next.encoded
      if (encoded) saved += /** @type {number} */ (next.saved)
      else if (record(value) && Object.hasOwn(value, '$from')) {
        encoded = { $from: null, $c: ['=', value] }
        saved -= bytes(encoded) - (next.size ?? bytes(value))
      }
      if (encoded) {
        if (nodes[id] === node) nodes[id] = { ...node }
        nodes[id][field] = encoded
      }
    }
  }
  const useful = savesSpace(saved, order, id => nodes[id].display === 0 ? chat.nodes[id].display : undefined)
  return useful ? { ...chat, nodes: notice, storedAs: CHAT_FORM, packed } : chat
}

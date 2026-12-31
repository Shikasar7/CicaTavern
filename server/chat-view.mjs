// @ts-check
import { bytes, candidate, savesSpace } from './chat-change.mjs'
import { CORE_FIELDS } from './chat-form.mjs'

/** @import { Prior } from './chat-change.mjs' */

// Only chatView's public projection. No file IDs, disk-only fields, or previous
// requests are needed to decode this answer.
/** @param {any} view chats.mjs chatView's answer */
function encodeView(view) {
  /** @type {any[]} */
  const refs = []
  /** @type {Map<string, Prior>} */
  const last = new Map()
  let latest = -1, savings = 0
  const path = view.path.map((/** @type {any} */ node, /** @type {number} */ i) => {
    let out = node
    /** @param {string} key @param {any[]} ref @param {number} saved */
    function use(key, ref, saved) {
      if (out === node) out = { ...node }
      out[key] = null
      refs.push(ref)
      savings += saved - 5 // null and a comma
    }
    for (const key of CORE_FIELDS) {
      const value = node[key]
      if (value === undefined) continue
      if (key === 'state' && value === view.state && value && typeof value === 'object') latest = i
      const base = last.get(key)
      const next = base
        ? candidate(base, value, c => [i, key, base.index, key, c])
        : { value, size: bytes(value), depth: 0 }
      if (next.encoded) use(key, next.encoded, /** @type {number} */ (next.saved))
      next.index = i
      last.set(key, next)
    }
    if (typeof node.raw === 'string' && node.raw === node.text && node.raw.length >= 32) {
      const ref = [i, 'raw', i, 'text', 0]
      use('raw', ref, -bytes(ref)) // credit the omitted text after all costs are known
    }
    return out
  })
  const value = { ...view, path }
  if (latest >= 0) {
    const ref = ['tip','state',latest,'state',0]
    value.state = null
    refs.push(ref)
    savings += bytes(view.state) - bytes(ref) - 5
  }
  const useful = savesSpace(savings - 128, refs, ([i, key]) => key === 'raw' ? view.path[i].raw : undefined)
  return useful ? { $cicaView: 2, value, refs, count: refs.length } : view
}

/** @param {any} v */
const isView = v => typeof v?.id === 'string' && Array.isArray(v.path) && Object.hasOwn(v, 'replyTip') && Object.hasOwn(v, 'systemPromptChars')

/** What the page is sent, a chat in it made smaller where that pays (web/shared/chat-delta.js reads it). @param {any} answer */
export function encodeAnswer(answer) {
  try {
    if (isView(answer)) return encodeView(answer)
    if (isView(answer?.chat)) {
      const chat = encodeView(answer.chat)
      if (chat !== answer.chat) return { ...answer, chat }
    }
  } catch (error) {
    // A completed turn must not be reported as a failed write because its
    // optional projection could not be compressed.
    console.warn('Chat response sent whole:', /** @type {Error} */ (error).name)
  }
  return answer
}

// @ts-check
import { applyChange, broken, record } from './chat-delta.js'

const fields = new Set(['state','sim','game'])

function decode(envelope) {
  const { value, refs, count } = envelope
  if (envelope.$cicaView !== 2 || !Array.isArray(value?.path) || !Array.isArray(refs) || !count || refs.length !== count) throw broken()
  // Private parsed response: publish only once all references have succeeded.
  const path = value.path
  const nearest = new Map()
  let at = 0
  for (let i = 0; i <= path.length; i++) {
    const tip = i === path.length
    const node = tip ? value : path[i]
    if (!record(node)) throw broken()
    const used = new Set()
    while (at < count && refs[at]?.[0] === (tip ? 'tip' : i)) {
      const ref = refs[at++]
      if (!Array.isArray(ref) || ref.length !== 5) throw broken()
      const [, key, index, source, change] = ref
      if (used.has(key) || node[key] !== null || !Number.isInteger(index) || index < 0 || index >= path.length) throw broken()
      used.add(key)
      if (!tip && key === 'raw') {
        if (source !== 'text' || index !== i || change !== 0 || typeof node.text !== 'string') throw broken()
      } else {
        if (!fields.has(key) || source !== key || index >= i || !Object.hasOwn(path[index], key)) throw broken()
        if (tip ? key !== 'state' || change !== 0 : nearest.get(key) !== index) throw broken()
      }
      const base = path[index][source]
      node[key] = change === 0 ? base : applyChange(base, change)
    }
    for (const field of fields) if (Object.hasOwn(node, field)) nearest.set(field, i)
  }
  if (at !== count) throw broken()
  return value
}

// Only call after explicit confirmation by the server, not on arbitrary user data.
export function decodeAnswer(answer) {
  if (answer?.$cicaView === 2) return decode(answer)
  if (answer?.chat?.$cicaView !== 2) throw broken()
  answer.chat = decode(answer.chat)
  return answer
}

// A failed decode can have assigned some refs already. Never merge the damaged
// projection into a fresh one: absent optional fields are meaningful. Outer
// events (including the turn id and warnings) and write receipts are separate.
export async function recoverAnswer(answer, expectedId, read) {
  const nested = answer?.chat?.$cicaView === 2
  const envelope = nested ? answer.chat : answer
  const value = envelope?.value
  const id = value?.id
  if (envelope?.$cicaView !== 2 || typeof id !== 'string' || !/^[\w-]{1,64}$/.test(id) ||
      (expectedId != null && expectedId !== id)) throw broken()
  const fresh = await read(id)
  if (fresh?.id !== id || !Array.isArray(fresh.path)) throw broken()
  if (nested) return { ...answer, chat: fresh }
  for (const key of ['edit', 'imported', 'lost']) if (Object.hasOwn(value, key)) fresh[key] = value[key]
  return fresh
}

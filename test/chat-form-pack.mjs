// A chat in the second form (server/chat-form.mjs), as 4.0 will write it: for the tests, 3.2.1 only reads it.
const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value)
export const NOTICE = '这段对话是用更新的 CicaTavern 存的，请更新后再打开。'

/** The change from `a` to `b`, 0 when there is none. Exact to the order of the keys: the prompt shows it. */
export function changeOf(a, b) {
  if (a === b) return 0
  if (isObject(a) && isObject(b)) {
    const after = Object.keys(b)
    // A key that is no longer where it was goes and comes back at the end.
    const gone = []
    let at = 0
    for (const key of Object.keys(a)) {
      if (after[at] === key) at++
      else gone.push(key)
    }
    const kept = new Set(after.slice(0, at))
    const sets = {}
    for (const key of after) {
      const one = kept.has(key) ? changeOf(a[key], b[key]) : ['=', b[key]]
      if (one) Object.defineProperty(sets, key, { value: one, enumerable: true, configurable: true, writable: true })
    }
    // Keys that are whole numbers come first whatever the order they were put in.
    return gone.length || Object.keys(sets).length ? ['o', gone, sets] : 0
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length === b.length) {
      const sets = {}
      a.forEach((one, i) => { const c = changeOf(one, b[i]); if (c) sets[i] = c })
      return Object.keys(sets).length ? ['e', sets] : 0
    }
    let head = 0
    while (head < a.length && head < b.length && changeOf(a[head], b[head]) === 0) head++
    let tail = 0
    while (tail < a.length - head && tail < b.length - head && changeOf(a.at(-1 - tail), b.at(-1 - tail)) === 0) tail++
    return ['a', [head, a.length - head - tail, b.slice(head, b.length - tail)]]
  }
  return ['=', b]
}

export function packChat(chat, { fields = ['state', 'sim', 'game'], chainMax = 32 } = {}) {
  const nodes = {}
  const depth = {}
  for (const [id, node] of Object.entries(chat.nodes)) {
    const out = { ...node }
    for (const field of fields) {
      if (node[field] === undefined) continue
      let base = node.parent
      while (base && chat.nodes[base] && chat.nodes[base][field] === undefined) base = chat.nodes[base].parent
      const n = base && chat.nodes[base] ? (depth[`${field} ${base}`] ?? Infinity) + 1 : 0
      if (n > 0 && n < chainMax) {
        depth[`${field} ${id}`] = n
        out[field] = { $from: base, $c: changeOf(chat.nodes[base][field], node[field]) }
      } else {
        depth[`${field} ${id}`] = 0
        if (isObject(node[field]) && Object.hasOwn(node[field], '$from')) out[field] = { $from: null, $c: ['=', node[field]] }
      }
    }
    if (typeof node.display === 'string' && node.display === node.text) out.display = 0
    nodes[id] = out
  }
  return { ...chat, nodes: { root: { id: 'root', parent: null, role: 'assistant', text: NOTICE, display: NOTICE, state: {}, sel: null, createdAt: chat.createdAt } }, storedAs: 2, packed: { fields, same: { display: 'text' }, nodes } }
}

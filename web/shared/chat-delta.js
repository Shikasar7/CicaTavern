// @ts-check
// Pure data operations, shared between the file and a single HTTP answer.
// Values come from JSON. Never assign a user-chosen key through an inherited setter.
export const record = value => value !== null && typeof value === 'object' && !Array.isArray(value)
export const broken = () => Object.assign(new Error('Invalid chat snapshot'), { code: 'CHAT_BROKEN' })

export function applyChange(from, change) {
  if (!Array.isArray(change)) throw broken()
  const [op, a, b] = change
  if (op === '=' && change.length === 2 && a !== undefined) return a
  if (op === 'o' && change.length === 3 && record(from) && Array.isArray(a) && record(b)) {
    const out = { ...from }
    for (const key of a) {
      if (typeof key !== 'string' || !Object.hasOwn(out, key)) throw broken()
      delete out[key]
    }
    // Replacing a surviving key keeps its position. Deleting and re-adding moves it to the end.
    for (const key of Object.keys(b)) {
      const value = applyChange(Object.hasOwn(out, key) ? out[key] : undefined, b[key])
      if (key === '__proto__') Object.defineProperty(out, key, { value, enumerable: true, configurable: true, writable: true })
      else out[key] = value
    }
    return out
  }
  if (op === 'e' && change.length === 2 && Array.isArray(from) && record(a)) {
    const out = from.slice()
    for (const key of Object.keys(a)) {
      const i = Number(key)
      if (!Number.isSafeInteger(i) || String(i) !== key || i < 0 || i >= from.length) throw broken()
      out[i] = applyChange(from[i], a[key])
    }
    return out
  }
  if (op === 'a' && change.length > 1 && Array.isArray(from)) {
    let out = from
    for (let i = 1; i < change.length; i++) {
      const part = change[i]
      if (!Array.isArray(part) || part.length !== 3) throw broken()
      const [start, gone, items] = part
      if (!Number.isSafeInteger(start) || !Number.isSafeInteger(gone) || start < 0 || gone < 0 ||
          start + gone > out.length || !Array.isArray(items)) throw broken()
      out = out.slice(0, start).concat(items, out.slice(start + gone))
    }
    return out
  }
  throw broken()
}

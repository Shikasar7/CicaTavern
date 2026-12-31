// @ts-check
// JSON as models write it: read wherever an answer may have words around it, a comma too many, or quotes left open.

/** JSON from a model's answer: fences and chatter around it are ignored. */
export function looseJson(text) {
  const body = String(text ?? '').replace(/^\s*```(?:json)?\s*/i, '').replace(/\s*```\s*$/, '').trim()
  try {
    return JSON.parse(body)
  } catch {
    const start = body.search(/[[{]/)
    const end = Math.max(body.lastIndexOf('}'), body.lastIndexOf(']'))
    if (start < 0 || end <= start) return null
    const json = body.slice(start, end + 1).replace(/,\s*([}\]])/g, '$1')
    try {
      return JSON.parse(json)
    } catch {
      try {
        return JSON.parse(innerQuotes(json))
      } catch {
        return null
      }
    }
  }
}

/**
 * Straight quotes inside a string turned into “ ”: models quote a line of dialogue
 * in a sample or an opening as "…" and the JSON breaks there. A quote ends the
 * string only where JSON can go on after it (a colon, a bracket, a comma before
 * the next value, the end).
 */
function innerQuotes(json) {
  let out = ''
  let quoted = false
  let inner = 0
  for (let i = 0; i < json.length; i++) {
    const char = json[i]
    if (!quoted) {
      if (char === '"') {
        quoted = true
        inner = 0
      }
      out += char
    } else if (char === '\\') {
      out += char + (json[i + 1] ?? '')
      i++
    } else if (char === '"') {
      const after = json.slice(i + 1).match(/^\s*(.?)\s*(.?)/)
      const ends = !after[1] || ':}]'.includes(after[1]) || (after[1] === ',' && /["{[\]}\d\-tfn]/.test(after[2]))
      if (ends) quoted = false
      out += ends ? char : inner++ % 2 ? '”' : '“'
    } else out += char
  }
  return out
}

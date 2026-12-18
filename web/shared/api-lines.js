// The CicaTavern object's members as web/compat.js says them in its @api lines (plans/55 第三、四节): read by the creator
// kit's generator (scripts/creator-kit-spec.mjs → api/cicatavern.md) and by the page for CicaTavern.help(), from one text.
//
//   // @api <name> | <signature> | <who: 卡, 插件 or 都可以> | <what it does>
//   // @api-meta <name> {"since": "3.0.0", "needs": ["panel"], "click": "要", "errors": "…"}
// A `|` in a signature is written &#124; (the parts are split at ' | ') and put back here.

const unbar = text => String(text ?? '').replace(/&#124;/g, '|')

/** The @api lines of a text → [{ name, signature, who, about, meta }]; `meta` {} where there is no @api-meta. */
export function apiLines(text) {
  const metas = new Map()
  for (const match of String(text ?? '').matchAll(/^\s*\/\/ @api-meta (\S+) (\{.*\})\s*$/gm)) {
    try {
      metas.set(match[1], JSON.parse(match[2]))
    } catch (error) {
      throw new Error(`@api-meta ${match[1]}: ${error.message}`)
    }
  }
  return [...String(text ?? '').matchAll(/^\s*\/\/ @api (.+)$/gm)].map(match => {
    const [name, signature, who, about] = match[1].split(' | ').map(part => unbar(part.trim()))
    return { name, signature, who, about, meta: metas.get(name) ?? {} }
  })
}

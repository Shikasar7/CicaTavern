// @ts-check
// The CicaTavern object's members as web/compat.js says them in its @api lines (plans/55 第三、四节): read by the creator
// kit's generator (scripts/creator-kit-spec.mjs → api/cicatavern.md) and by the page for CicaTavern.help(), from one text.
//
//   // @api <name> | <signature> | <who: 卡, 插件 or 都可以> | <what it does>
//   // @api-meta <name> {"since": "3.0.0", "needs": ["panel"], "click": "要", "errors": "…"}
// One on its way out has "deprecated": {"since": "4.0.1", "use": "what to write in its place"} there too, and stays for
// at least one more minor version (docs/plugin-guide.md「接口版本和弃用」).
// A `|` in a signature is written &#124; (the parts are split at ' | ') and put back here.

import { EXTEND_SINCE, SINCE_4_0_1 } from './plugin-api.js'

const SINCE = { EXTEND_SINCE, SINCE_4_0_1 }

const unbar = text => String(text ?? '').replace(/&#124;/g, '|')

/** The @api lines of a text → [{ name, signature, who, about, meta }]; `meta` {} where there is no @api-meta. */
export function apiLines(text) {
  const metas = new Map()
  for (const match of String(text ?? '').matchAll(/^\s*\/\/ @api-meta (\S+) (\{.*\})\s*$/gm)) {
    try {
      const meta = JSON.parse(match[2])
      if (SINCE[meta.since]) meta.since = SINCE[meta.since]
      metas.set(match[1], meta)
    } catch (error) {
      throw new Error(`@api-meta ${match[1]}: ${error.message}`)
    }
  }
  return [...String(text ?? '').matchAll(/^\s*\/\/ @api (.+)$/gm)].map(match => {
    const [name, signature, who, about] = match[1].split(' | ').map(part => unbar(part.trim()))
    return { name, signature, who, about, meta: metas.get(name) ?? {} }
  })
}

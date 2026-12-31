// @ts-check
// "@file <path>" left in a work: the creator kit's way of keeping a script or a page in a file of its own while it is
// made (scripts/creator-kit-cli.mjs: `pack` puts each file's words in its place). One still there was never packed:
// what runs is the words "@file src/script.js", not the script (随手记 1.0.0 handed in so, 2026-12-08). Refused where
// such a work comes in (a plugin imported or installed, a card or 文件包, a mod) and where one goes out (发布, the
// workshop's checks), saying how to pack it.
import { msg } from './i18n.mjs'

const REF = /^@file\s+(\S.*)$/

/** The paths of every "@file …" string in `value` (a parsed JSON work), the first `most`. */
export function unpackedFileRefs(value, most = 5) {
  const found = []
  const walk = node => {
    if (found.length >= most) return
    if (typeof node === 'string') {
      const ref = REF.exec(node)
      if (ref) found.push(ref[1].trim().slice(0, 120))
    } else if (Array.isArray(node)) node.forEach(walk)
    else if (node && typeof node === 'object') Object.values(node).forEach(walk)
  }
  walk(value)
  return found
}

/** What to say of a work with `refs` left in it; `made` is what pack makes of it (.json, .cicapack, .cicamod). */
export function unpackedFileWords(refs, made) {
  return msg`里面还有没展开的「@file ${refs[0]}」：先用创作者工具包打包（node tools/cica-workshop.mjs pack <文件夹>），再导入打包出来的 ${made}`
}

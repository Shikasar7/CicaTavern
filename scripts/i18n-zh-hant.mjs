// 繁體中文 for the interface (设置 → 界面语言; web/shared/i18n.js), made from the
// code: every text English needs (scripts/i18n-check.mjs hantTexts) converted
// from Simplified to Traditional as written in Taiwan, words included (软件 →
// 軟體, 视频 → 影片), by OpenCC's s2twp (opencc-js, a dev dependency: nothing
// here runs in the app). Where the conversion reads wrong or unnatural,
// scripts/zh-hant-fixes.json says what to write instead:
//   words  a Simplified word → its Traditional, taken out before OpenCC sees the text
//   after  a word as OpenCC writes it → what to write instead, in what it made
//   texts  a whole text → its Traditional, for what a word cannot fix
// {0}, {1}… stay as they are; only characters and words change, never meaning.
//
// The user guide (docs/guide, docs/help) in 繁體中文 is made when a package is staged (writeHantGuide), not kept here:
// it is as long as the guide itself and changes with every line of it.
//
//   node scripts/i18n-zh-hant.mjs           write web/i18n/zh-hant.js and server/i18n/zh-hant.mjs
//   node scripts/i18n-zh-hant.mjs --check   say whether they are what the code makes now (test/i18n.test.mjs runs it)
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import * as OpenCC from 'opencc-js'
import { hantTexts } from './i18n-check.mjs'
import { runAsCommand } from './run-as-command.mjs'

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
export const FIXES = 'scripts/zh-hant-fixes.json'
export const OUTPUT = { web: 'web/i18n/zh-hant.js', server: 'server/i18n/zh-hant.mjs' }

const escapeRegExp = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * Simplified → Traditional (Taiwan) with the fixes. used says which words and
 * texts of the fixes were needed, so ones no text needs any more can go.
 */
export function hantConverter(fixes = {}, convert = OpenCC.Converter({ from: 'cn', to: 'twp' })) {
  const words = new Map(Object.entries(fixes.words ?? {}))
  const texts = fixes.texts ?? {}
  const after = Object.entries(fixes.after ?? {}).sort((a, b) => b[0].length - a[0].length)
  // The longest word first: 默认预设 before 预设.
  const pattern = words.size ? new RegExp([...words.keys()].sort((a, b) => b.length - a.length).map(escapeRegExp).join('|'), 'g') : null
  const used = { words: new Set(), after: new Set(), texts: new Set() }
  const fixAfter = text => {
    for (const [from, to] of after) {
      if (!text.includes(from)) continue
      used.after.add(from)
      text = text.split(from).join(to)
    }
    return text
  }
  const hant = text => {
    if (Object.hasOwn(texts, text)) {
      used.texts.add(text)
      return texts[text]
    }
    if (!pattern) return fixAfter(convert(text))
    let out = ''
    let last = 0
    for (const match of text.matchAll(pattern)) {
      out += convert(text.slice(last, match.index)) + words.get(match[0])
      used.words.add(match[0])
      last = match.index + match[0].length
    }
    return fixAfter(out + convert(text.slice(last)))
  }
  return { hant, used }
}

const sorted = map => [...map.keys()].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
const table = (keys, hant) => keys.map(key => `  ${JSON.stringify(key)}: ${JSON.stringify(hant(key))},`).join('\n')

const HEADER = `// Made by scripts/i18n-zh-hant.mjs from the code: do not edit. A word that reads
// wrong goes into scripts/zh-hant-fixes.json; then run the script again.`

/** The two tables as files, and the fixes no text needs. */
export async function buildHant(root = ROOT) {
  const fixes = JSON.parse(readFileSync(path.join(root, FIXES), 'utf8'))
  const { hant, used } = hantConverter(fixes)
  const texts = await hantTexts(root)
  const web = `${HEADER}
// 繁體中文 for the web UI (设置 → 界面语言 → 繁體中文; web/i18n.js): the t\`…\` texts
// of web/*.js, with each \${…} as {0}, {1}…, and the shown texts of index.html.

export default {
${table(sorted(texts.web), hant)}
}
`
  const server = `${HEADER}
// 繁體中文 for the messages the server shows on the page (msg\`…\`; server/i18n.mjs),
// and in whole the finished messages of the modules that cannot import it.

export default {
${table(sorted(texts.server), hant)}
}

export const whole = {
${table(sorted(texts.whole), hant)}
}
`
  const unused = {
    words: [...Object.keys(fixes.words ?? {}).filter(word => !used.words.has(word)), ...Object.keys(fixes.after ?? {}).filter(word => !used.after.has(word))],
    texts: Object.keys(fixes.texts ?? {}).filter(text => !used.texts.has(text)),
  }
  return { files: { [OUTPUT.web]: web, [OUTPUT.server]: server }, unused }
}

/** The files that differ from what the code makes now (line ends aside). */
export async function staleHant(root = ROOT) {
  const { files, unused } = await buildHant(root)
  const read = file => {
    try {
      return readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n')
    } catch {
      return null
    }
  }
  return { stale: Object.keys(files).filter(file => read(file) !== files[file]), unused }
}

// What stays as it is in the guide's Markdown: code (also what a model writes, file names), the name of a help section's
// field, a link's target.
const KEPT = /(^\s*(?:```|~~~)[^]*?^\s*(?:```|~~~).*$|`[^`\n]+`|^- (?:也叫|在哪|平台|版本|原文|英文|出现在|原因|解决)：|\]\([^)]*\)|\{#[^}]+\})/gm

/** The guide and the help in 繁體中文: file → text. A name in 「」 and an error's text are what the interface has. */
export function hantGuide(root = ROOT) {
  const { hant } = hantConverter(JSON.parse(readFileSync(path.join(root, FIXES), 'utf8')))
  const markdown = text => text.split(KEPT).map((part, at) => (at % 2 ? part : part.split(/(「[^「」\n]+」)/).map((piece, i) => (i % 2 ? `「${hant(piece.slice(1, -1))}」` : hant(piece))).join(''))).join('')
  const read = (...parts) => readFileSync(path.join(root, 'docs', ...parts), 'utf8').replace(/\r\n/g, '\n')
  const files = new Map([['docs/guide/zh-hant/contents.json', hant(read('guide', 'contents.json'))]])
  for (const folder of ['guide', 'help']) {
    for (const file of readdirSync(path.join(root, 'docs', folder)).filter(name => name.endsWith('.md') && name !== 'README.md')) files.set(`docs/${folder}/zh-hant/${file}`, markdown(read(folder, file)))
  }
  return files
}

/** Writes them into a package being staged. */
export function writeHantGuide(out, root = ROOT) {
  for (const [file, text] of hantGuide(root)) {
    mkdirSync(path.dirname(path.join(out, file)), { recursive: true })
    writeFileSync(path.join(out, file), text)
  }
}

if (runAsCommand(import.meta.url)) {
  if (process.argv.includes('--check')) {
    const { stale, unused } = await staleHant()
    for (const file of stale) console.log(`${file} is not what the code makes now: run node scripts/i18n-zh-hant.mjs`)
    if (unused.texts.length) console.log(`${FIXES}: texts no longer in the code:\n  ${unused.texts.join('\n  ')}`)
    if (unused.words.length) console.log(`${FIXES}: words no text has (fine to keep): ${unused.words.join('、')}`)
    process.exitCode = stale.length || unused.texts.length ? 1 : 0
    if (!process.exitCode) console.log('繁體中文 is up to date')
  } else {
    const { files, unused } = await buildHant()
    for (const [file, text] of Object.entries(files)) writeFileSync(path.join(ROOT, file), text)
    if (unused.texts.length) console.log(`${FIXES}: texts no longer in the code:\n  ${unused.texts.join('\n  ')}`)
    console.log(`wrote ${Object.keys(files).join(', ')}`)
  }
}

// Checks the user guide (plans/78): docs/guide/contents.json, the chapters beside it (docs/guide/<id>.md, as far as they
// are written) and the links of the pages people start from.
//
//   node scripts/guide-check.mjs      list the problems (exit 1 if any)
//
// - Every feature section of docs/help/features.md is in exactly one chapter: a new feature needs a place.
// - A chapter's file is named and titled as the contents say.
// - **设置 → 模型 → 默认模型** (a bold path) is a real place in the settings.
// - 「…」 in a chapter is what the app shows, letter for letter (… and N stand for what changes).
//   In the English chapters (docs/guide/en) it is “…”, held to the English interface.
// - Links land: on a file, a heading, or a page of the reference made at export (guide-pages.mjs).
// - Pictures stay small: they go into every package.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chaptersOf, guideContents, indexPages, REFERENCE_DIR, referencePages } from './guide-pages.mjs'
import { parseSections, settingsRows } from './help-coverage.mjs'
import { runAsCommand } from './run-as-command.mjs'
import serverEnglish from '../server/i18n/en.mjs'
import webEnglish from '../web/i18n/en.js'

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const GUIDE = path.join('docs', 'guide')
const ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
// Pages of the reference that are no chapter's.
const TAKEN = new Set(['readme', 'errors', 'faq', 'overview', 'versions', 'updates'])
const PICTURE_MAX = 100 * 1024
const PICTURES_MAX = 4 * 1024 * 1024
// The pages the public repository opens with: here → where they are in the public tree.
const ENTRIES = [
  ['docs/README-release.md', 'README.md'], ['docs/README-release.en.md', 'README.en.md'], ['docs/llms-release.txt', 'llms.txt'],
  ['docs/AGENTS-release.md', 'AGENTS.md'], ['docs/CONTRIBUTING-release.md', 'CONTRIBUTING.md'],
  ['docs/guide.md', 'docs/guide.md'], ['docs/guide.en.md', 'docs/guide.en.md'], ['docs/how-it-works.md', 'docs/how-it-works.md'], ['docs/how-it-works.en.md', 'docs/how-it-works.en.md'], ['docs/help/README.md', 'docs/help/README.md'],
]

const read = file => readFileSync(file, 'utf8').replace(/\r\n/g, '\n')
const posix = file => file.split(path.sep).join('/')

/** Problems in the contents: ids, and each feature in one chapter. */
export function contentsProblems(contents, featureIds) {
  const problems = []
  const chapters = chaptersOf(contents)
  const ids = new Set()
  for (const { id, title, summary } of [...contents.parts.map(part => ({ summary: '-', ...part })), ...chapters]) {
    if (!title || !summary) problems.push(`目录里的「${id}」缺少标题或一句话说明`)
  }
  for (const { id } of chapters) {
    if (!ID.test(id) || TAKEN.has(id)) problems.push(`章的 id「${id}」不能用`)
    if (ids.has(id)) problems.push(`章的 id「${id}」重复`)
    ids.add(id)
  }
  const known = new Set(featureIds)
  const placed = new Map()
  for (const chapter of chapters) {
    for (const id of chapter.features) {
      if (!known.has(id)) problems.push(`「${chapter.title}」列了没有的功能：${id}`)
      if (placed.has(id)) problems.push(`功能 ${id} 归了两次：「${placed.get(id)}」和「${chapter.title}」`)
      placed.set(id, chapter.title)
    }
  }
  for (const [id, { file, alt }] of Object.entries(contents.pictures ?? {})) {
    if (!known.has(id)) problems.push(`配图给了没有的功能：${id}`)
    if (!file || !alt || /[[\]]/.test(alt)) problems.push(`功能 ${id} 的配图缺少文件或说明，或者说明里有方括号`)
    // The only two places the app has pictures to show (server/manual.mjs).
    else if (!/^(?:web\/whatsnew|docs\/guide\/img)\/[\w.-]+$/.test(file)) problems.push(`功能 ${id} 的配图要放在 docs/guide/img 或 web/whatsnew：${file}`)
  }
  for (const id of known) if (!placed.has(id)) problems.push(`功能 ${id} 还没归到哪一章（docs/guide/contents.json）`)
  return problems
}

/** The settings menu (web/settings-layout.js): category title → the titles of its rows. */
export function settingsMenu(root = ROOT) {
  const src = read(path.join(root, 'web', 'settings-layout.js'))
  // The rows come first, then the categories, some under the same id: a row keeps its own title.
  const titles = new Map(settingsRows().reverse().map(row => [row.id, row.title]))
  const start = src.indexOf('const panels = [', src.indexOf('function layOutSettings('))
  const panels = src.slice(start, src.indexOf('settingsMenu().mount(', start))
  return new Map([...panels.matchAll(/\{ id: '[\w-]+', title: t`([^`$]+)`,.*?rows: \[([^\]]*)\]/g)]
    .map(([, title, rows]) => [title, [...rows.matchAll(/'([\w-]+)'/g)].map(row => titles.get(row[1])).filter(Boolean)]))
}

/** Bold paths into the settings that lead nowhere. Past the row, a path names what is on that page: not checked. */
export function pathProblems(text, menu) {
  return [...text.matchAll(/\*\*((?:设置|Settings) → [^*\n]+)\*\*/g)].flatMap(([, where]) => {
    const [, category, row] = where.split('→').map(step => step.trim())
    if (!menu.has(category)) return [`设置里没有「${category}」这一类：${where}`]
    return row && !menu.get(category).includes(row) ? [`「${category}」里没有「${row}」：${where}`] : []
  })
}

/** Every text of the app: what a name in 「」 has to be found in. */
export function appTexts(root = ROOT) {
  const files = ['web', 'server'].flatMap(dir => readdirSync(path.join(root, dir), { recursive: true }).map(file => path.join(root, dir, file)))
  return files.filter(file => /\.(?:m?js|html)$/.test(file) && !/zh-hant|whatsnew/.test(file)).map(read).join('\n')
}

/** Names in 「」 the app does not show. Words of other programs and sites are written “…”, which nobody checks. */
export function labelProblems(text, texts) {
  const plain = text.replace(/^\s*(```|~~~)[\s\S]*?^\s*\1.*$/gm, '').replace(/`[^`\n]*`/g, '')
  const labels = new Set([...plain.matchAll(/「([^「」\n]+)」/g)].flatMap(([, label]) => label.split(/ → /)))
  return [...labels].filter(label => {
    if (texts.includes(label)) return false
    if (!/…|\bN\b/.test(label)) return true
    const found = label.split(/…|\bN\b/).map(part => part.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.{0,80}')
    return !new RegExp(found).test(texts)
  }).map(label => `应用里没有「${label}」这几个字`)
}

/** The app's English words, for the chapters in docs/guide/en: { texts, menu } as appTexts and settingsMenu give them for the Chinese ones. */
export function englishApp(root = ROOT) {
  const words = { ...serverEnglish, ...webEnglish }
  const menu = new Map([...settingsMenu(root)].map(([category, rows]) => [words[category], rows.map(row => words[row])]))
  return { texts: `${Object.values(words).map(String).join('\n')}\n${appTexts(root)}`, menu }
}

/** Names in “” of an English chapter the English app does not show. Words of other programs are written "…". */
export const englishLabelProblems = (text, texts) => [...new Set([...text.replace(/`[^`\n]*`/g, '').matchAll(/“([^“”\n]+)”/g)].map(([, label]) => label))].filter(label => {
  const parts = label.split(/…|\bN\b/).map(part => part.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  return !texts.includes(label) && !(parts.length > 1 && new RegExp(parts.join('.{0,80}')).test(texts))
}).map(label => `英文界面里没有 “${label}”`)

/** What can be linked to on a page: its <a id>s, and its headings as GitHub names them. */
export function anchorsOf(text) {
  const plain = text.replace(/^\s*(```|~~~)[\s\S]*?^\s*\1.*$/gm, '')
  const headings = [...plain.matchAll(/^#{1,6} (.+?)\s*$/gm)]
    .map(m => m[1].toLowerCase().replace(/[^\p{L}\p{M}\p{N}_\- ]/gu, '').replace(/ /g, '-'))
  return new Set([...headings, ...[...text.matchAll(/<a id="([^"]+)">/g)].map(m => m[1])])
}

/** The addresses a page links to or shows, web ones left out. */
export const linksOf = text => [...text.matchAll(/\]\(([^)\s]+)\)|(?:href|src)="([^"]+)"/g)]
  .map(m => m[1] ?? m[2]).filter(link => !/^[a-z][a-z+.-]*:|^…/i.test(link))

/**
 * Links on a page that lead nowhere.
 * @param at - where the page is in the public tree, / between folders.
 * @param pageAt - (place in the public tree) → a page's text, '' for a file that is no page, null for none.
 */
export function linkProblems(text, at, pageAt) {
  return linksOf(text).flatMap(link => {
    const [file, anchor] = decodeURI(link).split('#')
    const target = file ? path.posix.join(path.posix.dirname(at), file).replace(/\/$/, '') : at
    const page = target === at ? text : pageAt(target)
    if (page === null) return [`链接 ${link} 指向的文件不存在`]
    return anchor && !anchorsOf(page).has(anchor) ? [`链接 ${link} 指向的位置不存在`] : []
  })
}

export function check(root = ROOT) {
  const contents = guideContents(root)
  const features = parseSections(read(path.join(root, 'docs', 'help', 'features.md')), 'features.md').filter(section => section.id !== 'feature-list')
  const problems = contentsProblems(contents, features.map(section => section.id))
  // Without a whole table of contents there are no pages to check the links against.
  if (problems.length) return { problems, written: 0, chapters: chaptersOf(contents).length }

  const reference = new Map([...referencePages(root)].map(([name, text]) => [posix(path.join(REFERENCE_DIR, name)), text]))
  const moved = new Map(ENTRIES.map(([here, there]) => [there, here]))
  const pageAt = place => {
    if (reference.has(place)) return reference.get(place)
    const full = path.join(root, moved.has(place) && existsSync(path.join(root, moved.get(place))) ? moved.get(place) : place)
    if (!existsSync(full)) return null
    return /\.md$/.test(place) ? read(full) : ''
  }
  for (const [place, text] of reference) problems.push(...linkProblems(text, place, pageAt).map(problem => `${place}：${problem}`))
  for (const [here, there] of ENTRIES) {
    const full = path.join(root, here)
    if (existsSync(full)) problems.push(...linkProblems(read(full), there, pageAt).map(problem => `${here}：${problem}`))
  }

  for (const [file, text] of indexPages(root)) {
    if (existsSync(path.join(root, file)) && read(path.join(root, file)) !== text) problems.push(`${file} 和目录对不上：运行 node scripts/guide-pages.mjs`)
  }

  const menu = settingsMenu(root)
  const texts = appTexts(root)
  const byId = new Map(chaptersOf(contents).map(chapter => [chapter.id, chapter]))
  const files = readdirSync(path.join(root, GUIDE)).filter(file => file.endsWith('.md'))
  for (const file of files) {
    const place = posix(path.join(GUIDE, file))
    const text = read(path.join(root, GUIDE, file))
    const chapter = byId.get(file.slice(0, -3))
    if (!chapter) problems.push(`${place}：目录里没有这一章`)
    else if (!text.startsWith(`# ${chapter.title}\n`)) problems.push(`${place}：第一行要是「# ${chapter.title}」`)
    problems.push(...[...pathProblems(text, menu), ...labelProblems(text, texts), ...linkProblems(text, place, pageAt)].map(problem => `${place}：${problem}`))
  }

  const english = englishApp(root)
  for (const file of existsSync(path.join(root, GUIDE, 'en')) ? readdirSync(path.join(root, GUIDE, 'en')) : []) {
    const place = posix(path.join(GUIDE, 'en', file))
    const text = read(path.join(root, place))
    const chapter = byId.get(file.slice(0, -3))
    if (!chapter) problems.push(`${place}：目录里没有这一章`)
    else if (!text.startsWith(`# ${chapter.en?.title}\n`)) problems.push(`${place}：第一行要是「# ${chapter.en?.title}」`)
    problems.push(...[...pathProblems(text, english.menu), ...englishLabelProblems(text, english.texts), ...linkProblems(text, place, pageAt)].map(problem => `${place}：${problem}`))
  }

  const pictures = path.join(root, GUIDE, 'img')
  let total = 0
  for (const file of existsSync(pictures) ? readdirSync(pictures) : []) {
    const { size } = statSync(path.join(pictures, file))
    total += size
    if (size > PICTURE_MAX) problems.push(`docs/guide/img/${file} 有 ${Math.round(size / 1024)} KB，超过 ${PICTURE_MAX / 1024} KB`)
  }
  if (total > PICTURES_MAX) problems.push(`docs/guide/img 一共 ${(total / 1024 / 1024).toFixed(1)} MB，超过 ${PICTURES_MAX / 1024 / 1024} MB`)
  return { problems, written: files.length, chapters: byId.size }
}

if (runAsCommand(import.meta.url)) {
  const { problems, written, chapters } = check()
  for (const problem of problems) console.log(problem)
  console.log(problems.length ? `\n${problems.length} 个问题` : `指南没问题（目录 ${chapters} 章，写好 ${written} 章）`)
  process.exitCode = problems.length ? 1 : 0
}

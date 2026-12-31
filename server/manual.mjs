// @ts-check
// 使用指南 (web/manual.js): the user guide inside the app, read from the same Markdown GitHub shows. The table of contents
// and the chapters are docs/guide (contents.json, <chapter>.md), what each feature does and each error means is docs/help
// (help.mjs, which also searches it). Read only, from the app's own files: no network, no model, nothing kept.
// docs/guide/contents.json puts every feature in exactly one chapter (scripts/guide-check.mjs).
// In the page's language as far as it is there: the English chapters are docs/guide/en (the help itself is Chinese); in
// 繁體中文 all of it is, in a package, made when it is staged (docs/guide/zh-hant, docs/help/zh-hant; scripts/i18n-zh-hant.mjs).
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { appHelp, helpIndex } from './help.mjs'
import { currentLanguage, translationsOf } from './i18n.mjs'

const APP_ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')

// 出了问题 has no features of its own: the questions and the errors are its.
const TROUBLE = 'trouble'
const KIND = { 'features.md': 'feature', 'errors.md': 'error', 'faq.md': 'question', 'overview.md': 'question', 'versions.md': 'version' }
const FOUND = 24
// A keyword hit this far below the best one only shares a common word or two.
const FAINT = 0.3
const BRIEF = 90

const loaded = new Map()

// The languages the guide has: what is not written in one yet is Chinese.
const FOLDER = { en: 'en', 'zh-Hant': 'zh-hant' }
/** A file of the guide or null. The public tree has the way to the next chapter under each (guide-pages.mjs NAV): the window has its own. */
const readText = file => readFile(file, 'utf8').then(text => text.replace(/\r\n/g, '\n').split('\n<!-- nav -->')[0], () => null)

async function load(root) {
  const lang = FOLDER[currentLanguage()] ?? ''
  const key = `${root}|${lang}`
  if (loaded.has(key)) return loaded.get(key)
  const folder = path.join(root, 'docs', 'guide')
  const own = lang === 'zh-hant' ? await readText(path.join(folder, lang, 'contents.json')) : null
  const [help, contents] = await Promise.all([
    lang === 'zh-hant' ? appHelp(root, lang).then(found => found ?? appHelp(root)) : appHelp(root),
    own ? JSON.parse(own) : readText(path.join(folder, 'contents.json')).then(/** @type {(text: string | null) => any} */ (JSON.parse)),
  ])
  if (!help) throw new Error('docs/help is missing')
  if (lang === 'en') for (const item of contents.parts.flatMap(part => [part, ...part.chapters])) Object.assign(item, item.en)
  const chapters = await Promise.all(contents.parts.flatMap(part => part.chapters).map(async chapter => {
    const translated = lang ? await readText(path.join(folder, lang, `${chapter.id}.md`)) : null
    // A chapter not written yet is its features alone.
    const text = translated ?? await readText(path.join(folder, `${chapter.id}.md`)) ?? ''
    return { ...chapter, text: text.replace(/^# .*\n+/, '') }
  }))
  const guide = {
    help, contents, errors: errorPatterns(await appHelp(root)), chapters: new Map(chapters.map(chapter => [chapter.id, chapter])),
    chapterOf: new Map(chapters.flatMap(chapter => chapter.features.map(id => [id, chapter.id]))),
    search: helpIndex(chapters.map(chapter => ({ id: chapter.id, title: chapter.title, fields: { 也叫: [chapter.summary] }, body: chapter.text }))).search,
  }
  loaded.set(key, guide)
  return guide
}

// Under this many letters, signs not counted, a message says too little to know it by (生成失败, 连不上 {0}：{1}).
const KNOWN_BY = 5
// Signs spelled out: the phone's Node has no ICU, so no \p{L} (test/android.test.mjs).
export const lettersOf = text => text.replace(/[\s!-/:-@[-`{-~\u00a0-\u00bf\u2000-\u2bff\u3000-\u303f\uff00-\uff0f\uff1a-\uff20\uff3b-\uff40\uff5b-\uff65\ufe00-\ufe6f]/g, '').length
const literal = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Each error's own texts as patterns, in every language the page may show them: [{ section, letters, pattern }], the longest first. */
function errorPatterns(help) {
  return help.sections.filter(section => section.file === 'errors.md').flatMap(section => {
    const said = section.fields['原文'] ?? []
    return [...new Set([...said, ...(section.fields['英文'] ?? []), ...said.flatMap(translationsOf)])].map(text => {
      const parts = text.split(/\{\d+\}/)
      return { section, letters: lettersOf(parts.join('')), pattern: new RegExp(parts.map(literal).join('[^]{0,400}?')) }
    })
  }).filter(({ letters }) => letters >= KNOWN_BY).sort((a, b) => b.letters - a.letters)
}

const named = ({ id, title }) => ({ id, title })

/** The table of contents: { parts: [{ title, chapters: [{ id, title, summary, groups: [{ kind, sections: [{ id, title }] }] }] }] }. */
export async function manualContents(root = APP_ROOT) {
  const { help, contents } = await load(root)
  const of = file => help.sections.filter(section => section.file === file).map(named)
  const groups = chapter => (chapter.id === TROUBLE
    ? [{ kind: 'question', sections: of('faq.md') }, { kind: 'error', sections: of('errors.md') }]
    : [{ kind: 'feature', sections: chapter.features.map(id => named(help.byId.get(id))) }])
  return { parts: contents.parts.map(part => ({ title: part.title, chapters: part.chapters.map(chapter => ({ ...named(chapter), summary: chapter.summary, groups: groups(chapter) })) })) }
}

/** A chapter's own words, Markdown ('' while it is not written); null for no such chapter. */
export async function manualChapter(id, root = APP_ROOT) {
  const chapter = (await load(root)).chapters.get(id)
  return chapter ? { id, text: chapter.text } : null
}

/** Where the page gets a picture the contents name: the announcements' are served already, the guide's own at /guide/img/. */
const pictureUrl = file => (file.startsWith('web/') ? file.slice('web'.length) : file.replace('docs/guide/', '/guide/'))

/** One section of the help, whole: { id, title, kind, chapter, fields, body, picture }; null for no such section. */
export async function manualSection(id, root = APP_ROOT) {
  const { help, contents, chapterOf } = await load(root)
  const section = help.byId.get(id)
  if (!section) return null
  const picture = contents.pictures?.[id]
  const kind = KIND[section.file]
  return {
    ...named(section), kind, fields: section.fields, body: section.body,
    chapter: chapterOf.get(id) ?? (kind === 'version' ? '' : TROUBLE),
    picture: picture ? { src: pictureUrl(picture.file), alt: picture.alt } : null,
  }
}

/** What the player looks for, or an error message pasted whole: { quoted, chapters, sections }, best first; `quoted`: it has an error's own words. */
export async function searchManual(query, root = APP_ROOT) {
  const { help, search, chapterOf } = await load(root)
  const exact = await manualError(query, root)
  const quoted = [...(exact ? [help.byId.get(exact.id)] : []), ...help.errors(query)]
  const hits = help.search(query, FOUND * 2)
  const sections = [...new Set([...quoted, ...hits.filter(hit => hit.score >= hits[0].score * FAINT).map(hit => hit.section)])]
    .filter(section => section.file !== 'versions.md').slice(0, FOUND)
  const brief = section => (section.body || (section.fields['解决'] ?? []).join(' ')).replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*`#>|]/g, '').replace(/\s+/g, ' ').trim()
  const chapters = search(query, 4)
  return {
    quoted: quoted.length > 0,
    chapters: chapters.filter(hit => hit.score >= chapters[0].score * FAINT).map(({ section }) => ({ ...named(section), brief: section.fields['也叫'][0] })),
    sections: sections.map(section => ({ ...named(section), kind: KIND[section.file], chapter: chapterOf.get(section.id) ?? TROUBLE, brief: brief(section).slice(0, BRIEF) })),
  }
}

/** The error a message on the page is, by its exact words: { id, title }, or null. */
export async function manualError(message, root = APP_ROOT) {
  const { help, errors } = await load(root)
  const found = errors.find(({ pattern }) => pattern.test(message))
  return found ? named(help.byId.get(found.section.id)) : null
}

/** One of the guide's own pictures (docs/guide/img). */
export const manualPicture = (name, root = APP_ROOT) => readFile(path.join(root, 'docs', 'guide', 'img', name))

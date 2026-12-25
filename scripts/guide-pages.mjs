// The help docs as pages people can read on GitHub (plans/78): docs/help/features.md is one file of over 1 MB, which
// GitHub does not render, and its {#id} marks are no anchors there. referencePages() lays the same sections out by the
// guide's chapters (docs/guide/contents.json), one page each, every section behind an <a id>, the links between them
// pointing at the page they are on now. export-public.mjs writes them into the public tree (docs/guide/reference/);
// they are never kept here or edited. The pictures are the contents' (pictures: feature → a file of the repository, most of
// them the announcements'); past announcements are made into pages too, from web/whatsnew/notes.json. docs/help itself goes out as it is: the app and the group's answer bot read it.
//
// indexPages() makes the guide's two front pages (docs/guide.md, guide.en.md) from the contents; they are kept here, and
// guide-check.mjs says when they are not what the contents make:
//   node scripts/guide-pages.mjs      write them
// chapterPages() is the chapters as the public tree has them, with the way to the next under each.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseSections } from './help-coverage.mjs'
import { runAsCommand } from './run-as-command.mjs'

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
export const REFERENCE_DIR = path.join('docs', 'guide', 'reference')
const LIST_ID = 'feature-list'
const REPOSITORY = 'https://github.com/Shikasar7/CicaTavern'
const releaseUrl = version => `${REPOSITORY}/releases/tag/v${version}`
// From the pages to the top of the repository.
const UP = '../../../'
const STAR = `> ⭐ **GitHub 仓库：[Shikasar7/CicaTavern](${REPOSITORY})**\n>\n> 如果觉得好用，请在 GitHub 上帮忙点一个 Star，你的喜欢就是作者持续更新的动力。`
// The help files that stay one page each.
const WHOLE = ['errors.md', 'faq.md', 'overview.md', 'versions.md']
const HEADING = /^(#{2,6}) (.+?) \{#([^}]+)\}\s*$/
const LINK = /\]\(((?:[\w-]+\.md)?)(?:#([^)\s]+))?\)/g
const FENCE = /^\s*(?:```|~~~)/

const read = (root, ...parts) => readFileSync(path.join(root, ...parts), 'utf8').replace(/\r\n/g, '\n')

/** The guide's table of contents: { parts: [{ id, title, picture, chapters: [{ id, title, summary, features }] }], pictures: { feature: { file, alt } } }. */
export const guideContents = (root = ROOT) => JSON.parse(read(root, 'docs', 'guide', 'contents.json'))
export const chaptersOf = contents => contents.parts.flatMap(part => part.chapters)

// What the front pages say around the contents.
const FRONT = {
  '': {
    file: 'docs/guide.md', folder: 'guide', of: item => item,
    title: 'CicaTavern 使用指南',
    top: '<p><a href="../README.md">← 回到主页</a> · 简体中文 | <a href="guide.en.md">English</a></p>',
    star: STAR,
    lead: '按你想做的事分章，每章先写最短的做法，再写怎么选、怎么省。应用里也有同样的指南：点左栏最下面的「指南」，不联网也能看，路径点一下就到。',
    more: ['- 提示了报错：[报错](guide/reference/errors.md)，把提示里的字复制到页面里搜（Ctrl+F）', '- 某个功能的全部用法：[功能详解](guide/reference/README.md) · [常见问题](guide/reference/faq.md)', '- 以前每一版更新了什么：[历次更新公告](guide/reference/updates.md) · [更新日志](../CHANGELOG.md)', '- 里面怎么做的、会连哪些地方、怎么从源码运行：[工作原理、隐私和源码](how-it-works.md)'],
    table: '| 章 | 讲什么 |',
    back: '目录', features: '这一章的功能详解', featuresAt: 'reference',
  },
  en: {
    file: 'docs/guide.en.md', folder: 'guide/en', of: item => item.en,
    title: 'CicaTavern user guide',
    top: '<p><a href="../README.en.md">← Back to the home page</a> · <a href="guide.md">简体中文</a> | English</p>',
    star: `> ⭐ **GitHub repository: [Shikasar7/CicaTavern](${REPOSITORY})**\n>\n> If you enjoy it, please give it a star on GitHub. Your support is what keeps the updates coming.`,
    lead: 'Chapters by what you want to do: each starts with the shortest way, then helps you choose and save. The same guide is in the app: click **Guide** at the bottom of the left panel. It works offline, and a settings path takes you there. The pictures show the Chinese interface.',
    more: ['- An error message: search the [errors](guide/reference/errors.md) for its text (Ctrl+F). They have the English messages; the explanations are in Chinese', '- Everything about one feature: [features](guide/reference/README.md) · [questions](guide/reference/faq.md) (in Chinese)', '- What each version changed: [past updates](guide/reference/updates.md) · [changelog](../CHANGELOG.md) (in Chinese)', '- What happens inside, what the app connects to, running from source: [how it works, privacy and source](how-it-works.en.md)'],
    table: '| Chapter | What it covers |',
    back: 'Contents', features: 'Features of this chapter (in Chinese)', featuresAt: '../reference',
  },
}
/** Under a chapter on GitHub: from here on it is not the chapter's (server/manual.mjs leaves it out). */
export const NAV = '<!-- nav -->'

/** The guide's front pages: file → text. */
export function indexPages(root = ROOT) {
  const { parts } = guideContents(root)
  return new Map(Object.values(FRONT).map(({ file, folder, of, title, top, star, lead, more, table }) => [file, [
    `# ${title}`, top, star, lead, more.join('\n'),
    ...parts.flatMap(part => [
      `## ${of(part).title}`,
      [table, '| --- | --- |', ...part.chapters.map(chapter => `| [${of(chapter).title}](${folder}/${chapter.id}.md) | ${of(chapter).summary} |`)].join('\n'),
    ]),
  ].join('\n\n') + '\n']))
}

/** The chapters as the public tree has them: file → text. */
export function chapterPages(root = ROOT) {
  const chapters = chaptersOf(guideContents(root))
  return new Map(Object.values(FRONT).flatMap(({ file, folder, of, back, features, featuresAt }) => {
    const written = chapters.filter(({ id }) => existsSync(path.join(root, 'docs', folder, `${id}.md`)))
    const front = `${'../'.repeat(folder.split('/').length)}${path.posix.basename(file)}`
    return written.map((chapter, at) => {
      const turn = (to, words) => (to ? `[${words(of(to).title)}](${to.id}.md)` : '')
      const own = chapter.features.length ? `[${features}](${featuresAt}/${chapter.id}.md)` : ''
      return [`docs/${folder}/${chapter.id}.md`, [
        read(root, 'docs', folder, `${chapter.id}.md`).trim(), NAV, '---', own,
        [turn(written[at - 1], title => `← ${title}`), `[${back}](${front})`, turn(written[at + 1], title => `${title} →`)].filter(Boolean).join(' · '),
      ].filter(Boolean).join('\n\n') + '\n']
    })
  }))
}

/**
 * `text` (from the help file `from`) as it reads on the page `page`: headings behind their anchors, links to a section
 * going to the page `pageOf` says it is on. A link to nowhere is an error: it would be a dead one in public.
 */
function placed(text, { from, page, pageOf }) {
  let fenced = false
  return text.split('\n').map(line => {
    if (FENCE.test(line)) fenced = !fenced
    if (fenced) return line
    const heading = line.match(HEADING)
    if (heading) return `<a id="${heading[3]}"></a>\n\n${heading[1]} ${heading[2]}`
    return line.replace(LINK, (whole, file, id) => {
      if (!file && !id) return whole
      const source = file || from
      if (!id) return source === 'features.md' ? '](README.md)' : whole
      const target = pageOf.get(`${source}#${id}`)
      if (!target) throw new Error(`docs/help/${from} 的链接 ${file}#${id} 指向的小节不存在`)
      return `](${target === page ? '' : target}#${id})`
    })
  }).join('\n')
}

const image = ({ file, alt }) => `![${alt}](${UP}${file})`
const plain = text => String(text).replace(/[\\<*_`[\]]/g, '\\$&')
const seriesOf = version => version.split('.').slice(0, 2).join('.')

/**
 * The announcements of the versions listed in versions.md, as the app shows them after an update: updates.md lists them
 * all, updates-3.2.md has a series' pictures and words.
 * @returns {{ pages: Map<string, string>, pictured: Set<string> }} pictured: the versions with a place on a series' page.
 */
function updatePages(versions, notes) {
  const items = new Map(notes.versions.map(entry => [entry.version, entry.items.filter(item => !item.recap)]))
  const pictured = new Set(versions.map(entry => entry.version).filter(version => items.get(version)?.length))
  const link = ({ version, id }) => [
    `[公告](${releaseUrl(version)})`,
    pictured.has(version) ? `[图文](updates-${seriesOf(version)}.md#${id})` : '',
    `[摘要](versions.md#${id})`,
  ].filter(Boolean).join(' · ')
  // Before 1.8.0, and for a few small versions, there were no pages in the app: the first change says what it was.
  const gist = ({ version, body }) => (items.get(version)?.length
    ? items.get(version).slice(0, 3).map(item => plain(item.zh.title.replace(/。$/, ''))).join('；')
    : (body.match(/^- ((?:新增|改进|修复)：[^。；]+)/m)?.[1] ?? '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')).replaceAll('|', '\\|')
  const pages = new Map([['updates.md', [
    '# 历次更新公告',
    `[← 全部功能](README.md) · [GitHub 仓库](${REPOSITORY})`,
    '「公告」是 GitHub 上那一版的发布页，有完整说明和安装包；「图文」是更新后应用里弹出的那几页；「摘要」是几句话的改动。应用里也能翻以前的：点左上角名字旁边的版本号，再在窗口上面选是哪个系列。',
    ['| 版本 | 日期 | 主要内容 | 看 |', '| --- | --- | --- | --- |', ...versions.map(entry =>
      `| **${entry.version}** | ${entry.date} | ${gist(entry)} | ${link(entry)} |`)].join('\n'),
  ].join('\n\n') + '\n']])
  for (const series of new Set([...pictured].map(seriesOf))) {
    const own = versions.filter(entry => pictured.has(entry.version) && seriesOf(entry.version) === series)
    pages.set(`updates-${series}.md`, [
      `# ${series} 的更新公告`,
      `[← 历次更新公告](updates.md) · [全部功能](README.md) · [GitHub 仓库](${REPOSITORY})`,
      ...own.flatMap(entry => [
        `<a id="${entry.id}"></a>\n\n## ${entry.version}（${entry.date}）`,
        `[在 GitHub 上看这一版的公告](${releaseUrl(entry.version)})`,
        ...items.get(entry.version).flatMap(({ image: picture, zh }) => [
          `### ${plain(zh.title)}`,
          picture ? image({ file: `web/whatsnew/${picture}`, alt: plain(zh.title) }) : '',
          plain(zh.text).replaceAll('\n', '\n\n'),
        ]),
      ]),
    ].filter(Boolean).join('\n\n') + '\n')
  }
  return { pages, pictured }
}

/** The pages: file name → text. */
export function referencePages(root = ROOT) {
  const contents = guideContents(root)
  const chapters = chaptersOf(contents)
  const features = read(root, 'docs', 'help', 'features.md')
  // A section's own lines, heading and fields and all: from its heading to the next heading of level 1 or 2.
  const lines = features.split('\n')
  const sections = parseSections(features, 'features.md').filter(section => section.id !== LIST_ID)
  const byId = new Map(sections.map(section => {
    const start = section.line - 1
    let end = start + 1
    while (end < lines.length && !/^#{1,2} /.test(lines[end])) end++
    const text = lines.slice(start, end).join('\n').trim()
    // The picture goes between the fields and the words.
    const picture = contents.pictures?.[section.id]
    const words = text.length - section.body.length
    return [section.id, { title: section.title, text: picture ? `${text.slice(0, words).trimEnd()}\n\n${image(picture)}\n\n${text.slice(words)}` : text }]
  }))

  const pageOf = new Map()
  for (const chapter of chapters) for (const id of chapter.features) pageOf.set(`features.md#${id}`, `${chapter.id}.md`)
  pageOf.set(`features.md#${LIST_ID}`, 'README.md')
  const whole = new Map(WHOLE.map(file => [file, read(root, 'docs', 'help', file)]))
  for (const [file, text] of whole) for (const section of parseSections(text, file)) pageOf.set(`${file}#${section.id}`, file)

  const pages = new Map()
  const back = `[← 全部功能](README.md) · [更新公告](updates.md) · [GitHub 仓库](${REPOSITORY})`
  for (const chapter of chapters) {
    if (!chapter.features.length) continue
    const page = `${chapter.id}.md`
    const own = chapter.features.map(id => {
      const section = byId.get(id)
      if (!section) throw new Error(`docs/guide/contents.json 的「${chapter.title}」列了没有的功能：${id}`)
      return { id, ...section }
    })
    pages.set(page, [
      `# ${chapter.title}：功能详解`,
      back,
      `${chapter.summary}。`,
      own.map(({ id, title }) => `- [${title}](#${id})`).join('\n'),
      ...own.map(({ text }) => placed(text, { from: 'features.md', page, pageOf })),
      back,
    ].join('\n\n') + '\n')
  }
  const versions = [...whole.get('versions.md').matchAll(/^## ([\d.]+)（([\d-]+)） \{#([^}]+)\}([^]*?)(?=\n## |$(?![^]))/gm)].map(([, version, date, id, body]) => ({ version, date, id, body }))
  const updates = updatePages(versions, JSON.parse(read(root, 'web', 'whatsnew', 'notes.json')))
  for (const [file, text] of updates.pages) pages.set(file, text)
  whole.set('versions.md', whole.get('versions.md').replace(/^## ([\d.]+)（[\d-]+） \{#([^}]+)\}\s*$/gm, (heading, version, id) => {
    const links = [`[这一版的更新公告](${releaseUrl(version)})`, updates.pictured.has(version) ? `[图文](updates-${seriesOf(version)}.md#${id})` : ''].filter(Boolean)
    return `${heading.trim()}\n\n${links.join(' · ')}\n\n`
  }))
  for (const [file, text] of whole) {
    const own = placed(text.trim(), { from: file, page: file, pageOf }).replaceAll('](../../CHANGELOG.md)', '](../../../CHANGELOG.md)')
    // The way back goes under the page's title.
    pages.set(file, `${own.replace(/^(# .+)$/m, `$1\n\n${back}`)}\n`)
  }
  pages.set('README.md', [
    '# 功能详解和报错',
    '[← 使用指南](../../guide.md)',
    STAR,
    '每个功能写在哪里打开、怎么用、哪些平台有。应用里也能问：左栏「直连对话」默认打开「应用帮助」，直接问就行。',
    `- 提示了报错：[报错](errors.md)，把提示里的字复制到页面里搜（Ctrl+F）\n- [常见问题](faq.md)\n- [简介、下载和数据位置](overview.md)\n- **[历次更新公告](updates.md)**：每一版的公告和图`,
    ...contents.parts.flatMap(part => {
      const shown = part.chapters.filter(chapter => chapter.features.length)
      return [`## ${part.title}`, ...(part.picture ? [image(part.picture)] : []), ...shown.map(chapter => [
        `### [${chapter.title}](${chapter.id}.md)`,
        `${chapter.summary}。`,
        `<details>\n<summary>${chapter.features.length} 个功能</summary>\n\n${chapter.features.map(id => `- [${byId.get(id).title}](${chapter.id}.md#${id})`).join('\n')}\n\n</details>`,
      ].join('\n\n'))]
    }),
  ].join('\n\n') + '\n')
  return pages
}

if (runAsCommand(import.meta.url)) {
  for (const [file, text] of indexPages()) writeFileSync(path.join(ROOT, file), text)
  console.log('wrote docs/guide.md, docs/guide.en.md')
}

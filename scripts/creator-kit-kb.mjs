#!/usr/bin/env node
// 创作者工具包的资料库 (creator-kit/knowledge/, plans/35 第七节): hand-written pages on how CicaTavern does what a card
// relies on, each verified against the app's code. Each page starts with a front matter that says what it rests on:
//
//   ---
//   title: EJS 模板（提示词模板）
//   summary: 一句话，进目录
//   since: 1.0.0            the oldest version the page is true for
//   checked: 3.1.0          the app version it was last checked against the code at
//   help: [card-ejs-template, book-dynamic-strip]      sections of docs/help/*.md
//   sources: [server/template.mjs, server/worldbook.mjs] the code it was checked against
//   fingerprint: 0123abcd4567   those sources' contents when it was checked (mark writes it)
//   ---
//
// The pages are kept true the way docs/help is: when one of a page's sources changes, the page is stale until someone
// reads the change, fixes the page and marks it checked again. A changed source does not fail the tests (most edits
// change nothing a page says); the release runs `stale` and goes through what it lists (plans/19「资料库」).
//
//   node scripts/creator-kit-kb.mjs check            the pages' problems: fields, headings, help ids, sources, links
//   node scripts/creator-kit-kb.mjs stale            the pages whose sources changed since they were checked
//   node scripts/creator-kit-kb.mjs mark <page…>     record a page as checked now (fingerprint, checked = this version)
//   node scripts/creator-kit-kb.mjs mark --all       the same for every page (only after reading them all)
//
// knowledge/README.md (the table of contents) is written by scripts/creator-kit-spec.mjs from the pages' front matter,
// with the generated pages, so the test that keeps creator-kit/ in step with the code keeps it too.
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { readdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { publicFile } from './public-files.mjs'
import { runAsCommand } from './run-as-command.mjs'

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
export const KB_DIR = 'knowledge'
const FIELDS = ['title', 'summary', 'since', 'checked', 'help', 'sources', 'fingerprint']
const LISTS = new Set(['help', 'sources'])
const VERSION = /^\d+\.\d+\.\d+$/
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
// Sections every page has, in this order (other sections go between 要点 and 常见错误).
export const REQUIRED_SECTIONS = ['要点', '常见错误', '在 SillyTavern 里', '相关']
const SUMMARY_MAX = 80

const kitOf = root => path.join(root, 'creator-kit')
const posix = file => file.split(path.sep).join('/')

/** `[a, b]` → ['a', 'b']; a bare value → itself. */
function fieldValue(name, raw) {
  const text = raw.trim()
  if (!LISTS.has(name)) return text
  const inner = /^\[(.*)\]$/.exec(text)
  return (inner ? inner[1] : text).split(',').map(one => one.trim()).filter(Boolean)
}

/** A page's text → { meta, body, metaLines } (meta is {} when there is no front matter). */
export function parsePage(text) {
  const source = String(text).replace(/\r\n/g, '\n')
  const match = /^---\n([\s\S]*?)\n---\n/.exec(source)
  if (!match) return { meta: {}, body: source, unknown: [] }
  const meta = {}
  const unknown = []
  for (const line of match[1].split('\n')) {
    if (!line.trim()) continue
    const field = /^([a-z]+):\s?(.*)$/.exec(line)
    if (!field || !FIELDS.includes(field[1])) unknown.push(line)
    else meta[field[1]] = fieldValue(field[1], field[2])
  }
  return { meta, body: source.slice(match[0].length), unknown }
}

/** The front matter written back, fields in their order. */
export function formatMeta(meta) {
  const lines = FIELDS.filter(name => meta[name] !== undefined).map(name => `${name}: ${LISTS.has(name) ? `[${meta[name].join(', ')}]` : meta[name]}`)
  return `---\n${lines.join('\n')}\n---\n`
}

/** The pages of the knowledge folder (README.md, the generated table of contents, left out), by file name. */
export async function readPages(root = ROOT) {
  const dir = path.join(kitOf(root), KB_DIR)
  if (!existsSync(dir)) return []
  const names = (await readdir(dir)).filter(name => name.endsWith('.md') && name !== 'README.md').sort()
  return Promise.all(names.map(async name => {
    const text = await readFile(path.join(dir, name), 'utf8')
    return { name, slug: name.slice(0, -3), text, ...parsePage(text) }
  }))
}

const versionParts = v => v.split('.').map(Number)
export function compareVersions(a, b) {
  const [x, y] = [versionParts(a), versionParts(b)]
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i]
  return 0
}

/** Every help section id in docs/help/*.md. */
export async function helpIds(root = ROOT) {
  const dir = path.join(root, 'docs', 'help')
  const ids = new Set()
  if (!existsSync(dir)) return ids
  for (const name of await readdir(dir)) {
    if (!name.endsWith('.md')) continue
    for (const match of (await readFile(path.join(dir, name), 'utf8')).matchAll(/^## .+? \{#([^}]+)\}\s*$/gm)) ids.add(match[1])
  }
  return ids
}

/** What the sources hold now: their contents (line ends as \n) hashed in the order the page lists them. */
export async function fingerprintOf(sources, root = ROOT) {
  const hash = createHash('sha256')
  for (const file of sources) {
    const full = path.join(root, ...file.split('/'))
    hash.update(`${file}\n`)
    hash.update(existsSync(full) ? (await readFile(full, 'utf8')).replace(/\r\n/g, '\n') : '(missing)')
    hash.update('\n\0')
  }
  return hash.digest('hex').slice(0, 12)
}

const sectionsOf = body => [...body.matchAll(/^## (.+?)\s*$/gm)].map(match => match[1])

/** The relative links of a page's body that point at no file in the kit (anchors and web addresses left alone). */
function brokenLinks(page, kit) {
  const out = []
  // Links inside code are examples, not links.
  const prose = page.body.replace(/```[\s\S]*?```/g, '').replace(/`[^`\n]*`/g, '')
  for (const match of prose.matchAll(/\]\(([^)\s]+)\)/g)) {
    const target = match[1]
    if (/^[a-z]+:/i.test(target) || target.startsWith('#')) continue
    const file = decodeURI(target.split('#')[0])
    if (!file) continue
    if (!existsSync(path.join(kit, KB_DIR, ...file.split('/')))) out.push(target)
  }
  return [...new Set(out)]
}

/** The problems of every page (a list of `page: what`); empty when all is well. */
const NOT_PUBLIC = /Claude\s*订阅|订阅(?:的)?模型|订阅那边|server\/subscription|\bplans\/|docs\/reviews|[A-Z]:[\\/]/

export async function checkPages(root = ROOT) {
  const pages = await readPages(root)
  const version = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8')).version
  const ids = await helpIds(root)
  const kit = kitOf(root)
  const out = []
  for (const page of pages) {
    const say = what => out.push(`${KB_DIR}/${page.name}: ${what}`)
    const { meta } = page
    if (!SLUG.test(page.slug)) say('the file name is not a short name (lowercase letters, digits, hyphens)')
    for (const line of page.unknown) say(`front matter line not understood: ${line}`)
    for (const name of FIELDS) if (meta[name] === undefined || (LISTS.has(name) ? !meta[name].length : !meta[name])) say(`no ${name}`)
    if (meta.summary && [...meta.summary].length > SUMMARY_MAX) say(`summary longer than ${SUMMARY_MAX}`)
    for (const name of ['since', 'checked']) if (meta[name] && !VERSION.test(meta[name])) say(`${name} is not a version like 3.1.0`)
    if (VERSION.test(meta.since ?? '') && VERSION.test(meta.checked ?? '') && compareVersions(meta.since, meta.checked) > 0) say('since is after checked')
    if (VERSION.test(meta.checked ?? '') && compareVersions(meta.checked, version) > 0) say(`checked ${meta.checked} is after the app's version ${version}`)
    if (meta.fingerprint && !/^[0-9a-f]{12}$/.test(meta.fingerprint)) say('fingerprint is not 12 hex digits (run mark)')
    for (const id of meta.help ?? []) if (!ids.has(id.replace(/^#/, ''))) say(`help section #${id} is not in docs/help`)
    for (const file of meta.sources ?? []) {
      const full = path.join(root, ...file.split('/'))
      if (!existsSync(full)) say(`source ${file} does not exist`)
      // The kit and this script go public (scripts/export-public.mjs): a page may only rest on what goes with them.
      else if (!publicFile(full)) say(`source ${file} is not in the public tree`)
    }
    // What only this private checkout has, or is for (the subscription backend, the plans, a folder of this computer).
    const inside = NOT_PUBLIC.exec(page.body)
    if (inside) say(`「${inside[0]}」 is not for the public kit`)
    const heading = /^# (.+?)\s*$/m.exec(page.body)
    if (!heading) say('no # heading')
    else if (meta.title && heading[1] !== meta.title) say(`the # heading is not the title (${heading[1]})`)
    const sections = sectionsOf(page.body)
    const at = REQUIRED_SECTIONS.map(name => sections.indexOf(name))
    REQUIRED_SECTIONS.forEach((name, i) => { if (at[i] < 0) say(`no ## ${name} section`) })
    if (at.every(i => i >= 0) && (at[0] !== 0 || at.some((i, k) => k && i <= at[k - 1]))) say(`sections out of order: ${REQUIRED_SECTIONS.join(', ')} (要点 first)`)
    for (const link of brokenLinks(page, kit)) say(`link to nothing: ${link}`)
  }
  return out
}

/** The pages whose sources changed since they were checked: [{ name, checked, sources }]. */
export async function stalePages(root = ROOT) {
  const out = []
  for (const page of await readPages(root)) {
    const now = await fingerprintOf(page.meta.sources ?? [], root)
    if (now !== page.meta.fingerprint) out.push({ name: page.name, checked: page.meta.checked, sources: page.meta.sources ?? [] })
  }
  return out
}

/** Records pages as checked against the code as it is now. → the names marked. */
export async function markPages(names, root = ROOT) {
  const version = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8')).version
  const pages = await readPages(root)
  const wanted = names === 'all' ? pages : names.map(name => {
    const page = pages.find(one => one.name === name || one.slug === name || `${KB_DIR}/${one.name}` === posix(name))
    if (!page) throw new Error(`no page ${name} in creator-kit/${KB_DIR}/`)
    return page
  })
  for (const page of wanted) {
    const meta = { ...page.meta, checked: version, fingerprint: await fingerprintOf(page.meta.sources ?? [], root) }
    await writeFile(path.join(kitOf(root), KB_DIR, page.name), formatMeta(meta) + page.body)
  }
  return wanted.map(page => page.name)
}

/**
 * knowledge/README.md: what the folder is and every page with its summary, versions and the help it rests on.
 * @param generated - the generated pages the knowledge pages lean on: [{ file, about }], paths inside the kit.
 */
export function indexPage(pages, generated = []) {
  const row = page => `| [${page.meta.title ?? page.slug}](${page.name}) | ${page.meta.summary ?? ''} | ${page.meta.since ?? ''} 起 | ${page.meta.checked ?? ''} |`
  return [
    '<!-- 由 scripts/creator-kit-spec.mjs 从各篇开头的信息生成，不要手改。 -->',
    '# 资料库',
    '',
    '写卡要用到、但教程和格式说明里讲不全的知识：CicaTavern 实际怎么处理卡里的每样东西，卡该怎么写，常见的坑。每篇都对照应用代码核对过。',
    '',
    '- **给 agent**：做卡之前，先按下表找到和这次要做的事有关的几篇读完；每篇开头的「要点」最要紧。',
    '- **核对到**：这一篇最后一次对照代码核对时的应用版本。比你用的 CicaTavern 旧得多时，以应用的帮助资料和实际表现为准。',
    '- 每篇开头的 `help` 是应用帮助资料里的条目编号（CicaTavern 仓库 `docs/help/features.md`，搜 `{#编号}`），`sources` 是核对时依据的应用代码（CicaTavern 是开源的，代码在 <https://github.com/Shikasar7/CicaTavern>）。',
    '',
    '| 篇 | 讲什么 | 适用 | 核对到 |',
    '| --- | --- | --- | --- |',
    ...pages.map(row),
    '',
    ...(generated.length ? ['从代码生成的清单（随应用版本自动更新）：', '', ...generated.map(one => `- [${one.file}](../${one.file})：${one.about}`), ''] : []),
    '资料库里没写到、又拿不准的，不要编：查帮助资料，或者问作者。',
    '',
  ].join('\n')
}

async function main(argv) {
  const [command, ...rest] = argv
  if (command === 'check') {
    const problems = await checkPages()
    for (const line of problems) console.log(line)
    console.log(problems.length ? `\n${problems.length} 处要改。` : '资料库没有问题。')
    return problems.length ? 1 : 0
  }
  if (command === 'stale') {
    const stale = await stalePages()
    for (const page of stale) console.log(`${KB_DIR}/${page.name}（核对到 ${page.checked}）：${page.sources.join('、')}`)
    console.log(stale.length ? `\n${stale.length} 篇依据的代码改过：读一遍改动，把页面改对，再 mark。` : '每一篇依据的代码都没变。')
    return 0
  }
  if (command === 'mark') {
    if (!rest.length) throw new Error('mark 后面写页面名，或者 --all')
    for (const name of await markPages(rest.includes('--all') ? 'all' : rest)) console.log(`已记为核对过：${KB_DIR}/${name}`)
    return 0
  }
  console.log('用法：node scripts/creator-kit-kb.mjs check | stale | mark <页面…> | mark --all')
  return command ? 1 : 0
}

if (runAsCommand(import.meta.url)) process.exitCode = await main(process.argv.slice(2))

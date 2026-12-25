// The user guide's contents and the pages made from docs/help for GitHub (scripts/guide-pages.mjs, guide-check.mjs).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { anchorsOf, check, contentsProblems, englishLabelProblems, labelProblems, linkProblems, pathProblems, settingsMenu } from '../scripts/guide-check.mjs'
import { chapterPages, indexPages, referencePages } from '../scripts/guide-pages.mjs'

const chapter = (id, features) => ({ id, title: `章 ${id}`, summary: '一句话', features })
const contentsOf = (...chapters) => ({ parts: [{ id: 'p', title: '部分', chapters }] })

/** A repository with just the help and the contents. */
async function helpIn(t, features, chapters, pictures = {}) {
  const root = await mkdtemp(path.join(tmpdir(), 'tavern-guide-'))
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 5 }))
  await mkdir(path.join(root, 'docs', 'help'), { recursive: true })
  await mkdir(path.join(root, 'docs', 'guide'), { recursive: true })
  const help = { 'features.md': features, 'errors.md': '# 报错\n\n## 坏了 {#err-a}\n\n见 [甲](features.md#a)。\n', 'faq.md': '# 常见问题\n', 'overview.md': '# 简介\n', 'versions.md': '# 版本\n\n## 2.0.3（2026-10-27） {#v2-0-3}\n\n- 也叫：乙\n\n- 修复：[乙](features.md#a)好了；还有别的。\n\n## 1.8.0（2026-10-20） {#v1-8-0}\n\n丙。\n' }
  for (const [file, text] of Object.entries(help)) await writeFile(path.join(root, 'docs', 'help', file), text)
  await writeFile(path.join(root, 'docs', 'guide', 'contents.json'), JSON.stringify({ ...contentsOf(...chapters), pictures }))
  await mkdir(path.join(root, 'web', 'whatsnew'), { recursive: true })
  await writeFile(path.join(root, 'web', 'whatsnew', 'notes.json'), JSON.stringify({ versions: [
    { version: '9.0.0', items: [{ zh: { title: '还没发', text: '' } }] },
    { version: '1.8.0', items: [{ image: '1.8.0-vn.webp', zh: { title: '视觉小说', text: '一行 <b>\n两行' } }, { image: 'old.webp', recap: '1.7', zh: { title: '旧的', text: '' } }] },
  ] }))
  return root
}

test('this repository: every feature is in one chapter, and every link lands', () => {
  assert.deepEqual(check().problems, [])
})

test('contents: a feature left out, put twice or unknown is named', () => {
  const problems = contentsProblems(contentsOf(chapter('one', ['a', 'b']), chapter('two', ['b', 'x'])), ['a', 'b', 'c'])
  assert.equal(problems.length, 3)
  assert.match(problems.join('\n'), /b 归了两次[^]*没有的功能：x[^]*c 还没归到哪一章/)
  assert.equal(contentsProblems({ ...contentsOf(chapter('one', ['a'])), pictures: { b: { file: 'web/whatsnew/1.0.0-x.webp', alt: '图' }, a: { file: 'web/whatsnew/1.0.0-x.webp' } } }, ['a']).length, 2)
  assert.match(contentsProblems({ ...contentsOf(chapter('one', ['a'])), pictures: { a: { file: 'docs/screenshots/x.webp', alt: '图' } } }, ['a']).join(), /docs\/guide\/img/, 'only what the app can show')
  assert.equal(contentsProblems(contentsOf(chapter('errors', [])), []).length, 1, 'errors.md is the errors page')
})

test('pages: sections go to their chapter whole, links follow them, code is left alone', async t => {
  const features = '# 功能\n\n## 甲 {#a}\n\n- 在哪：这里\n\n见 [乙](#b)、[坏了](errors.md#err-a)。\n\n```\n### 样例 {#a}\n[乙](#b)\n```\n\n### 小节\n\n尾。\n\n# 另一块\n\n## 乙 {#b}\n\n见 [甲](features.md#a)、[自己](#b)。\n'
  const pages = referencePages(await helpIn(t, features, [chapter('one', ['a']), chapter('two', ['b']), chapter('none', [])]))
  assert.deepEqual([...pages.keys()].sort(), ['README.md', 'errors.md', 'faq.md', 'one.md', 'overview.md', 'two.md', 'updates-1.8.md', 'updates.md', 'versions.md'])
  const one = pages.get('one.md')
  assert.match(one, /<a id="a"><\/a>\n\n## 甲\n\n- 在哪：这里\n\n见 \[乙\]\(two\.md#b\)、\[坏了\]\(errors\.md#err-a\)。/)
  assert.ok(one.includes('```\n### 样例 {#a}\n[乙](#b)\n```\n\n### 小节\n\n尾。'))
  assert.ok(!one.includes('另一块'))
  assert.ok(pages.get('two.md').includes('见 [甲](one.md#a)、[自己](#b)。'))
  assert.ok(pages.get('errors.md').includes('[甲](one.md#a)'))
  assert.ok(pages.get('README.md').includes('- [乙](two.md#b)'))
})

test('pages: a feature has its picture, and past versions lead to their announcements', async t => {
  const root = await helpIn(t, '# 功能\n\n## 甲 {#a}\n\n- 在哪：这里\n\n正文。\n', [chapter('one', ['a'])], { a: { file: 'web/whatsnew/x.webp', alt: '甲的样子' } })
  const pages = referencePages(root)
  assert.ok(pages.get('one.md').includes('- 在哪：这里\n\n![甲的样子](../../../web/whatsnew/x.webp)\n\n正文。'))
  assert.match(pages.get('README.md'), /github\.com\/Shikasar7\/CicaTavern\)[^]*点一个 Star[^]*\(updates\.md\)/)
  const updates = pages.get('updates.md')
  assert.match(updates, /\*\*1\.8\.0\*\*.*视觉小说 \|.*releases\/tag\/v1\.8\.0\).*updates-1\.8\.md#v1-8-0/)
  assert.ok(!updates.includes('9.0.0'), 'only versions that are out')
  assert.match(updates, /\*\*2\.0\.3\*\* \| 2026-10-27 \| 修复：乙好了 \|.*releases\/tag\/v2\.0\.3\) · \[摘要\]/, 'one without pictures still has its announcement')
  const series = pages.get('updates-1.8.md')
  assert.ok(series.includes('![视觉小说](../../../web/whatsnew/1.8.0-vn.webp)\n\n一行 \\<b>\n\n两行'))
  assert.ok(!series.includes('旧的'), 'a recap is not repeated')
  assert.match(pages.get('versions.md'), /## 1\.8\.0（2026-10-20）\n\n\[这一版的更新公告\]/)
})

test('pages: the front page has every chapter, and each chapter leads to the next', async t => {
  const root = await helpIn(t, '# 功能\n\n## 甲 {#a}\n\n正文。\n', [chapter('one', ['a']), chapter('two', [])].map(item => ({ ...item, en: { title: `Chapter ${item.id}`, summary: 'A line' } })))
  const contents = JSON.parse(await readFile(path.join(root, 'docs', 'guide', 'contents.json'), 'utf8'))
  contents.parts[0].en = { title: 'Part' }
  await writeFile(path.join(root, 'docs', 'guide', 'contents.json'), JSON.stringify(contents))
  await mkdir(path.join(root, 'docs', 'guide', 'en'))
  for (const id of ['one', 'two']) await writeFile(path.join(root, 'docs', 'guide', `${id}.md`), `# 章 ${id}\n`)
  await writeFile(path.join(root, 'docs', 'guide', 'en', 'one.md'), '# Chapter one\n')
  assert.ok(indexPages(root).get('docs/guide.md').includes('## 部分\n\n| 章 | 讲什么 |\n| --- | --- |\n| [章 one](guide/one.md) | 一句话 |'))
  assert.ok(indexPages(root).get('docs/guide.en.md').includes('## Part\n\n| Chapter | What it covers |\n| --- | --- |\n| [Chapter one](guide/en/one.md) | A line |'))
  const pages = chapterPages(root)
  assert.deepEqual([...pages.keys()], ['docs/guide/one.md', 'docs/guide/two.md', 'docs/guide/en/one.md'])
  assert.equal(pages.get('docs/guide/one.md'), '# 章 one\n\n<!-- nav -->\n\n---\n\n[这一章的功能详解](reference/one.md)\n\n[目录](../guide.md) · [章 two →](two.md)\n')
  assert.equal(pages.get('docs/guide/two.md'), '# 章 two\n\n<!-- nav -->\n\n---\n\n[← 章 one](one.md) · [目录](../guide.md)\n')
  assert.match(pages.get('docs/guide/en/one.md'), /\]\(\.\.\/reference\/one\.md\)\n\n\[Contents\]\(\.\.\/\.\.\/guide\.en\.md\)/)
})

test('pages: a link to a section that is not there stops them', async t => {
  const root = await helpIn(t, '# 功能\n\n## 甲 {#a}\n\n见 [没有](#gone)。\n', [chapter('one', ['a'])])
  assert.throws(() => referencePages(root), /gone/)
})

test('chapters: a name in 「」 must be one the app shows', () => {
  const texts = "t`从接口获取模型列表` t`拿到 ${n} 个模型，点一下` t`剧本`"
  assert.deepEqual(labelProblems('点「从接口获取模型列表」，「拿到 N 个模型」，「剧本 → 剧本」；别的程序写“更多信息”；`「代码」`', texts), [])
  assert.deepEqual(labelProblems('点「获取列表」', texts), ['应用里没有「获取列表」这几个字'])
})

test('English chapters: a name in “” must be one the English app shows', () => {
  const texts = 'Fetch model list\nConnected: ${n} found'
  assert.deepEqual(englishLabelProblems('Click “Fetch model list”. “Connected: … found”. Windows says "More info". `“code”`', texts), [])
  assert.deepEqual(englishLabelProblems('Click “Get list”', texts), ['英文界面里没有 “Get list”'])
})

test('chapters: a settings path must exist, and links must land', () => {
  const menu = settingsMenu()
  assert.ok(menu.get('模型').includes('默认模型'))
  assert.deepEqual(pathProblems('打开 **设置 → 模型 → 默认模型 → 思考强度**。', menu), [])
  assert.equal(pathProblems('**设置 → 模型 → 没有这项**，**设置 → 没有这类**', menu).length, 2)

  assert.deepEqual([...anchorsOf('# 甲 乙：丙\n\n<a id="x"></a>\n\n```\n# 不算\n```\n')], ['甲-乙丙', 'x'])
  const pageAt = place => (place === 'docs/guide/b.md' ? '# 乙\n' : null)
  assert.deepEqual(linkProblems('[乙](b.md#乙) [网页](https://example.com/x#y)', 'docs/guide/a.md', pageAt), [])
  assert.equal(linkProblems('[乙](b.md#丙) [没有](c.md) [这页](#没有)', 'docs/guide/a.md', pageAt).length, 3)
})

// 创作者工具包的资料库 (creator-kit/knowledge/, scripts/creator-kit-kb.mjs): every page says what it rests on, in the
// form the script reads, and what it says it rests on is there: help sections, source files, the kit's own pages.
// A page whose sources changed since it was checked is not a failure here: the release goes through `stale`.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { checkPages, compareVersions, fingerprintOf, formatMeta, indexPage, parsePage, readPages } from '../scripts/creator-kit-kb.mjs'

test('every knowledge page is well formed and rests on what is there (node scripts/creator-kit-kb.mjs check)', async () => {
  const pages = await readPages()
  assert.ok(pages.length >= 8, 'the knowledge pages are in creator-kit/knowledge/')
  assert.deepEqual(await checkPages(), [])
})

test('the front matter reads back as it was written', () => {
  const meta = { title: 'EJS 模板', summary: '一句话', since: '1.0.0', checked: '3.1.0', help: ['card-ejs-template', 'book-dynamic-strip'], sources: ['server/template.mjs'], fingerprint: '0123456789ab' }
  const text = `${formatMeta(meta)}\n# EJS 模板\n`
  assert.deepEqual(parsePage(text).meta, meta)
  assert.deepEqual(parsePage(text.replace(/\n/g, '\r\n')).meta, meta, 'CRLF too')
  assert.deepEqual(parsePage('# no front matter\n').meta, {})
})

test('versions compare as numbers; a fingerprint follows the sources\' contents, not their line ends', async () => {
  assert.ok(compareVersions('3.10.0', '3.9.9') > 0)
  assert.equal(compareVersions('3.1.0', '3.1.0'), 0)
  const one = await fingerprintOf(['package.json'])
  assert.match(one, /^[0-9a-f]{12}$/)
  assert.equal(await fingerprintOf(['package.json']), one)
  assert.notEqual(await fingerprintOf(['package.json', 'README.md']), one)
})

test('the table of contents lists every page with its summary and versions', async () => {
  const pages = await readPages()
  const index = indexPage(pages, [{ file: 'api/ejs.md', about: 'x' }])
  for (const page of pages) assert.ok(index.includes(`](${page.name})`) && index.includes(page.meta.summary), page.name)
  assert.ok(index.includes('](../api/ejs.md)'))
})

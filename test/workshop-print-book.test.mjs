// The record of malicious file prints (server/workshop/print-book.mjs; the reviewer's 第 2 条 on 838d06d): written whole
// and renamed over, the version before kept; read from that one when the file does not read; broken when neither does;
// changes one after another, so two at once lose nothing.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createPrintBook } from '../server/workshop/print-book.mjs'

const p = c => c.repeat(64)

test('two changes at once both kept; the version before kept beside it', async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 'print-book-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const file = path.join(dir, 'blocked.json')
  const book = createPrintBook(file)
  await Promise.all([book.remember([p('a')]), book.remember([p('b')]), book.remember([p('c'), 'not-a-print'])])
  assert.deepEqual([...(await book.read())].sort(), [p('a'), p('b'), p('c')])
  assert.deepEqual(JSON.parse(await readFile(file, 'utf8')).prints, [p('a'), p('b'), p('c')])
  assert.equal(JSON.parse(await readFile(`${file}.prev`, 'utf8')).prints.length, 2, 'the one before the last change')
})

test('a file that does not read: the version before is used and written back; both broken: broken until rebuilt', async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 'print-book-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const file = path.join(dir, 'blocked.json')
  const book = createPrintBook(file)
  await book.remember([p('a')])
  await book.remember([p('b')])
  // Cut short, or JSON of another shape: never read as empty.
  await writeFile(file, '{"prints":["aaa')
  assert.deepEqual([...(await book.read())], [p('a')], 'the version before')
  await book.remember([p('c')])
  assert.deepEqual(JSON.parse(await readFile(file, 'utf8')).prints, [p('a'), p('c')], 'written whole again from it')
  await writeFile(file, '{"prints":"no"}')
  await writeFile(`${file}.prev`, '[]')
  assert.equal(await book.read(), null)
  assert.equal(await book.remember([p('d')]), null, 'nothing added to what cannot be read')
  // 重新整理: made again from what can be worked out now.
  assert.deepEqual([...(await book.rebuild([p('e')]))], [p('e')])
  assert.deepEqual([...(await book.read())], [p('e')])
})

test('none there yet: an empty record, not a broken one', async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 'print-book-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  assert.deepEqual([...(await createPrintBook(path.join(dir, 'blocked.json')).read())], [])
})

test("the reviewer's 第 10 条 on 9473618: a record that cannot be read just now is not broken; a rebuild whose copies cannot be kept aside is refused", async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 'print-book-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const file = path.join(dir, 'blocked.json')
  const book = createPrintBook(file)
  await book.remember([p('a')])
  // Not readable (a folder where the file is, as a held file reads: an error other than not there): tried again, then
  // an error, never `broken` (null).
  await rm(file)
  await mkdir(file)
  await assert.rejects(book.read(), error => error.status === 503)
  await rm(file, { recursive: true })
  // Broken (both parse wrong), and its copy cannot be kept aside: not made again.
  await writeFile(file, 'garbage')
  await writeFile(`${file}.prev`, '[]')
  assert.equal(await book.read(), null)
  await mkdir(`${file}.broken-now`)
  await assert.rejects(book.rebuild([p('e')], 'now'))
  assert.equal(await readFile(file, 'utf8'), 'garbage', 'left as it was')
  // Kept aside: made again.
  await rm(`${file}.broken-now`, { recursive: true })
  assert.deepEqual([...(await book.rebuild([p('e')], 'now'))], [p('e')])
  assert.equal(await readFile(`${file}.broken-now`, 'utf8'), 'garbage')
})

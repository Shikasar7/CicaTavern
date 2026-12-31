// The type check (plans/93): the code stays JavaScript, its types are in comments and in types/*.d.ts.
// A file of server/ or web/ either starts with `// @ts-check` and passes, or is named in types/unchecked.txt:
// the old files nobody has been through yet. That list only gets shorter, and a new file never goes in it.
import assert from 'node:assert/strict'
import test from 'node:test'
import { execFile } from 'node:child_process'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('../', import.meta.url))
// Words, other people's libraries, and what is built from them.
const SKIP = new Set(['web/i18n', 'server/i18n', 'web/frame-libs', 'web/shared/vendor'])
const PROJECTS = ['server', 'shared', 'page', 'strict']

const slashed = file => path.relative(ROOT, file).split(path.sep).join('/')
const sources = dir => readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap(one => {
  const file = `${dir}/${one.name}`
  if (one.isDirectory()) return SKIP.has(file) ? [] : sources(file)
  return /\.m?js$/.test(one.name) ? [file] : []
})
const files = [...sources('server'), ...sources('web')].sort()

/** Whether the check is on: the file's first line says so. */
const checked = file => /^\/\/ @ts-check\r?\n/.test(readFileSync(path.join(ROOT, file), 'utf8'))

// A folder that does not leave this repository keeps its own list.
const lists = ['types/unchecked.txt', ...readdirSync(path.join(ROOT, 'server'), { withFileTypes: true }).filter(one => one.isDirectory()).map(one => `server/${one.name}/unchecked.txt`)]
const unchecked = lists.filter(file => existsSync(path.join(ROOT, file)))
  .flatMap(file => readFileSync(path.join(ROOT, file), 'utf8').split(/\r?\n/).map(line => line.trim()).filter(line => line && !line.startsWith('#')))

const run = project => new Promise(resolve => {
  const tsc = createRequire(import.meta.url).resolve('typescript/bin/tsc')
  execFile(process.execPath, [tsc, '-p', path.join(ROOT, 'types', `tsconfig.${project}.json`), '--pretty', 'false', '--listFiles'], { cwd: ROOT, maxBuffer: 1 << 26 }, (error, stdout, stderr) => {
    const lines = stdout.split(/\r?\n/)
    const isFile = line => path.isAbsolute(line) && !/: error TS\d+/.test(line)
    resolve({ failed: Boolean(error), said: lines.filter(line => line && !isFile(line)).join('\n') + stderr, files: lines.filter(isFile).map(slashed) })
  })
})

test('every file is checked, or named as not checked yet', () => {
  const list = new Set(unchecked)
  assert.equal(list.size, unchecked.length, 'a file is in types/unchecked.txt twice')
  assert.deepEqual(files.filter(file => !list.has(file) && !checked(file)), [], 'start these with // @ts-check')
  assert.deepEqual(files.filter(file => list.has(file) && checked(file)), [], 'checked now: take these out of types/unchecked.txt')
  assert.deepEqual(unchecked.filter(file => !files.includes(file)), [], 'in types/unchecked.txt, and there is no such file')
  assert.deepEqual(files.filter(file => /@ts-nocheck/.test(readFileSync(path.join(ROOT, file), 'utf8'))), [], 'a file is checked whole or not at all')
})

test('the types hold (type checking only; nothing is built)', async t => {
  const results = await Promise.all(PROJECTS.map(run))
  for (const [i, project] of PROJECTS.entries()) await t.test(project, () => assert.ok(!results[i].failed, `\n${results[i].said}`))
  // A new folder no project reads would be named above as checked, and never be.
  const read = new Set(results.flatMap(one => one.files))
  assert.deepEqual(files.filter(file => !read.has(file)), [], 'no types/tsconfig.*.json reads these')
})

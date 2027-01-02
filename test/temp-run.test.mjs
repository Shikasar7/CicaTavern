// A test run's own temporary folder (test/temp-run.mjs), and the runner that never takes "no file" for "every file".
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readdir, rm, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { AFTER_FAIL, AFTER_KILL, sweep } from './temp-run.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const make = async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 'temp-run-'))
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5 }))
  return dir
}

test('a later run takes away what a killed one left, a failed one after three days, and nothing else', async t => {
  const home = await make(t)
  const now = Date.now()
  const put = async (name, mark, age) => {
    await mkdir(path.join(home, name, 'deep'), { recursive: true })
    await writeFile(path.join(home, name, 'deep', 'file'), 'x')
    if (mark) await writeFile(path.join(home, name, 'run.json'), mark)
    if (mark) await utimes(path.join(home, name, 'run.json'), new Date(now - age), new Date(now - age))
  }
  const minute = 60e3
  await put('killed', '{"pid":1}', AFTER_KILL + minute)
  await put('killed-now', '{"pid":1}', AFTER_KILL - minute)
  await put('running', '{"pid":2}', AFTER_FAIL + minute)
  await put('failed', '{"pid":1,"failed":true}', AFTER_FAIL - minute)
  await put('failed-long-ago', '{"pid":2,"failed":true}', AFTER_FAIL + minute)
  await put('broken-mark', 'no', AFTER_FAIL + minute)
  await put('no-mark')
  await writeFile(path.join(home, 'a-file'), '')
  sweep(home, { now, alive: pid => pid === 2 })
  assert.deepEqual((await readdir(home)).sort(), ['a-file', 'broken-mark', 'failed', 'killed-now', 'no-mark', 'running'])
})

test('a run that passes leaves nothing, one that fails keeps its files; no file named runs nothing', { skip: process.platform === 'win32' ? false : 'Windows only' }, async t => {
  const dir = await make(t)
  // Leaves a folder behind, as a killed test does.
  const code = end => `import test from 'node:test'; import { mkdtempSync } from 'node:fs'; import { tmpdir } from 'node:os'; import path from 'node:path'; test('one', () => { mkdtempSync(path.join(tmpdir(), 'left-')); ${end} })`
  await writeFile(path.join(dir, 'good.test.mjs'), code(''))
  await writeFile(path.join(dir, 'bad.test.mjs'), code("throw new Error('no')"))
  const env = { ...process.env, TEMP: dir, TMP: dir }
  // Not the runner of this very test.
  delete env.NODE_TEST_CONTEXT
  const run = (...args) => spawnSync(process.execPath, [path.join(here, 'run.mjs'), ...args], { cwd: dir, env, encoding: 'utf8', windowsHide: true })
  const left = async () => (existsSync(path.join(dir, 'cica-t')) ? readdir(path.join(dir, 'cica-t')) : [])
  for (const args of [[], ['--test-concurrency=2'], ['--all.test.mjs'], ['good'], ['good.test.mjs', 'gone.test.mjs']]) assert.equal(run(...args).status, 2, args.join(' '))
  assert.deepEqual(await left(), [])
  assert.equal(run('good.test.mjs').status, 0)
  assert.deepEqual(await left(), [])
  const bad = run('bad.test.mjs')
  assert.equal(bad.status, 1)
  const [kept, ...more] = await left()
  assert.deepEqual(more, [])
  assert.match(bad.stdout, new RegExp(`kept for three days: .*${kept}`))
  assert.equal((await readdir(path.join(dir, 'cica-t', kept))).filter(name => name.startsWith('left-')).length, 1)
  assert.deepEqual((await readdir(dir)).filter(name => name.startsWith('left-')), [], 'nothing outside the run\'s folder')
})

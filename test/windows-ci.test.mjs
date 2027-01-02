// How GitHub's Windows runners share the suite (test/windows-ci.mjs): nothing left out, nothing twice, about even; a file
// that fails is tried once more alone, and only a pass then is a pass.
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { cp, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { partsOf, RETRY_MOST } from './windows-ci.mjs'
import { browserPath } from './browser-page.mjs'

const here = import.meta.dirname ?? path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1'))

test('the parts together are the suite, each file once, and take about as long as each other', async () => {
  const files = (await readdir(here)).filter(name => name.endsWith('.test.mjs')).sort()
  const times = JSON.parse(await readFile(path.join(here, 'windows-ci-times.json'), 'utf8'))
  for (const count of [1, 6]) {
    const parts = partsOf(files, count, times)
    assert.deepEqual(parts.flat().sort(), files)
    assert.deepEqual(parts, partsOf([...files].reverse(), count, times), 'the same on every runner')
    const long = parts.map(part => part.reduce((sum, name) => sum + (times[name] ?? 5), 0))
    assert.ok(Math.max(...long) < Math.min(...long) * 1.5, long.map(Math.round).join())
  }
  // With no times at all, still every file once.
  assert.deepEqual(partsOf(files, 4).flat().sort(), files)
})

test('a failing file is tried again alone: a pass then is green and named; one that fails again, a broken one or too many are red', { skip: browserPath() ? false : 'needs Chrome or Edge', timeout: 120000 }, async t => {
  const suite = async files => {
    const dir = await mkdtemp(path.join(tmpdir(), 'windows-ci-test-'))
    t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5 }))
    await mkdir(path.join(dir, 'test'))
    for (const name of ['windows-ci.mjs', 'windows-ci-files.mjs', 'browser-page.mjs', 'temp-run.mjs']) await cp(path.join(here, name), path.join(dir, 'test', name))
    const good = "import test from 'node:test'; test('fine', () => {})"
    for (const [name, code] of Object.entries({ 'update.test.mjs': good, 'workshop-trust-marks.test.mjs': good, 'fine.test.mjs': good, ...files })) await writeFile(path.join(dir, 'test', name), code)
    const env = { ...process.env, GITHUB_STEP_SUMMARY: path.join(dir, 'summary.md') }
    // Not the runner of this very test.
    delete env.NODE_TEST_CONTEXT
    const { status } = spawnSync(process.execPath, ['test/windows-ci.mjs'], { cwd: dir, env, encoding: 'utf8', windowsHide: true })
    return { status, summary: await readFile(env.GITHUB_STEP_SUMMARY, 'utf8').catch(() => '') }
  }
  const once = "import test from 'node:test'; import { existsSync, writeFileSync } from 'node:fs'; test('once', () => { if (!existsSync('seen')) { writeFileSync('seen', ''); throw new Error('first time') } })"
  const bad = "import test from 'node:test'; test('bad', () => { throw new Error('always') })"
  assert.deepEqual(await suite({}), { status: 0, summary: '' })
  assert.deepEqual(await suite({ 'once.test.mjs': once }), { status: 0, summary: 'once.test.mjs failed among the others and passed alone.\n\n' })
  assert.deepEqual(await suite({ 'once.test.mjs': once, 'bad.test.mjs': bad }), { status: 1, summary: 'bad.test.mjs failed, and again alone.\n\nonce.test.mjs failed among the others and passed alone.\n\n' })
  // One that cannot even be read.
  assert.equal((await suite({ 'broken.test.mjs': 'import nothing from' })).status, 1)
  const many = await suite(Object.fromEntries(Array.from({ length: RETRY_MOST + 1 }, (_, i) => [`bad${i}.test.mjs`, bad])))
  assert.equal(many.status, 1)
  assert.match(many.summary, /too many/)
})

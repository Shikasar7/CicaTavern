// The scripts that run as commands know they were run, though the path typed goes through a link (scripts/run-as-command.mjs).
// On macOS /tmp and /var are links to /private/…, and a script there compared its own address with the path typed,
// said "not run", and did nothing, said nothing and exited 0 (the creator kit's tool and its tests on a Mac, 3.0.0).
// A junction stands in for the link here: on Windows it needs no rights.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const SCRIPTS = path.dirname(fileURLToPath(new URL('../scripts/run-as-command.mjs', import.meta.url)))

function run(file, args = []) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [file, ...args], { stdio: ['ignore', 'pipe', 'pipe'] })
    let out = ''
    let err = ''
    child.stdout.on('data', chunk => (out += chunk))
    child.stderr.on('data', chunk => (err += chunk))
    child.on('error', reject)
    child.on('exit', code => resolve({ code, out, err }))
  })
}

async function linkedFolder(t, target) {
  const dir = await mkdtemp(path.join(tmpdir(), 'tavern-run-as-'))
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5 }))
  const linked = path.join(dir, 'linked')
  await symlink(target, linked, 'junction')
  return { dir, linked }
}

test('runAsCommand: yes for the script run, by its path or through a link; no for a module it imports', async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 'tavern-run-as-own-'))
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5 }))
  const helper = pathToFileURL(path.join(SCRIPTS, 'run-as-command.mjs')).href
  await writeFile(path.join(dir, 'lib.mjs'), `import { runAsCommand } from ${JSON.stringify(helper)}\nexport const lib = runAsCommand(import.meta.url)\n`)
  await writeFile(path.join(dir, 'probe.mjs'), `import { runAsCommand } from ${JSON.stringify(helper)}\nimport { lib } from './lib.mjs'\nconsole.log(JSON.stringify({ run: runAsCommand(import.meta.url), lib }))\n`)
  const { linked } = await linkedFolder(t, dir)
  for (const file of [path.join(dir, 'probe.mjs'), path.join(linked, 'probe.mjs')]) {
    const done = await run(file)
    assert.deepEqual(JSON.parse(done.out || 'null'), { run: true, lib: false }, `${file}: ${done.err}`)
  }
  const { runAsCommand } = await import(helper)
  assert.equal(runAsCommand(helper, undefined), false, 'nothing typed (a REPL, -e)')
})

test('the scripts themselves run through a linked folder: help-coverage, i18n-check, creator-kit say what they say', async t => {
  const { linked } = await linkedFolder(t, SCRIPTS)
  const coverage = await run(path.join(linked, 'help-coverage.mjs'))
  assert.match(coverage.out, /帮助资料|个问题/, `help-coverage (exit code ${coverage.code}): ${coverage.err.slice(0, 1000)}`)
  const i18n = await run(path.join(linked, 'i18n-check.mjs'))
  assert.ok(i18n.out.trim(), `i18n-check said something (exit code ${i18n.code}): ${i18n.err.slice(0, 1000)}`)
  const kit = await run(path.join(linked, 'creator-kit.mjs'))
  assert.match(kit.out, /creator-kit\.mjs build/, `creator-kit (exit code ${kit.code}): ${kit.err.slice(0, 1000)}`)
})

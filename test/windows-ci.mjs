// Run from the repository root, in the Windows preflight and the release build alike.
// Keep the launcher switch and the expensive multi-frame browser test off a busy runner.
import { spawnSync } from 'node:child_process'
import { readdirSync } from 'node:fs'
import { browserPath } from './browser-page.mjs'

if (!browserPath()) throw new Error('Windows CI needs Chrome or Edge; refusing to skip the browser tests.')
const files = readdirSync('test').filter(name => name.endsWith('.test.mjs')).sort()
const isolated = ['update.test.mjs', 'workshop-trust-marks.test.mjs']
const remaining = files.filter(name => !isolated.includes(name))
if (!remaining.length || isolated.some(name => !files.includes(name))) throw new Error('Incomplete Windows test suite')

// Two at a time: GitHub's Windows runner (4 cores) with three files and their browsers at once timed out browser
// tests, reset connections and ran past the EJS sandbox's 200 ms on tiny templates (7 failures, 2026-12-15).
for (const [group, concurrency] of [[isolated, 1], [remaining, 2]]) {
  console.log(`Node ${process.version}: ${group.length} of ${files.length} files, concurrency ${concurrency}`)
  const result = spawnSync(process.execPath, [
    '--test', '--test-reporter=spec', `--test-concurrency=${concurrency}`, ...group.map(name => 'test/' + name),
  ], { stdio: 'inherit', windowsHide: true })
  if (result.error) throw result.error
  // Report both groups, but never let a later pass or an unrecognized error turn the run green.
  if (result.status !== 0) process.exitCode = 1
}

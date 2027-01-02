// Run from the repository root, in the Windows preflight and the release build alike:
//   node test/windows-ci.mjs                 the whole suite here
//   node test/windows-ci.mjs --part 2/6      one of six parts, each on a runner of its own; together they are the suite
// A file that fails is run once more alone, after the rest: GitHub's slow runners fail a browser test now and then (a
// release waited two hours for four whole runs, 2026-12-25), and a real fault fails alone as well. One that passes only
// then is named in the run's summary. More than a few failing is no accident: they are not tried again.
// Each file's seconds go to the log, and with --times <file> to a file: test/windows-ci-times.json is made of those
// (node test/windows-ci.mjs --merge-times <file>...), so that the parts take about as long as each other.
import { spawnSync } from 'node:child_process'
import { appendFileSync, existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { tempRun } from './temp-run.mjs'

const TIMES = 'test/windows-ci-times.json'
// The launcher switch and the expensive multi-frame browser test: off a busy runner.
const ISOLATED = ['update.test.mjs', 'workshop-trust-marks.test.mjs']
// Two at a time: GitHub's Windows runner (4 cores) with three files and their browsers at once timed out browser
// tests, reset connections and ran past the EJS sandbox's 200 ms on tiny templates (7 failures, 2026-12-15).
const AT_ONCE = 2
export const RETRY_MOST = 4

/** `files` in `count` parts of about the same time by `times` (file → seconds; a new file: a middling one). Every file is in exactly one. */
export function partsOf(files, count, times = {}) {
  const known = Object.values(times).sort((a, b) => a - b)
  const middling = known[Math.floor(known.length * .75)] ?? 5
  const parts = Array.from({ length: count }, () => ({ seconds: 0, files: [] }))
  const weigh = name => times[name] ?? middling
  for (const name of [...files].sort((a, b) => weigh(b) - weigh(a) || (a < b ? -1 : 1))) {
    const least = parts.reduce((best, part) => (part.seconds < best.seconds ? part : best))
    // Starting a file costs something too.
    least.seconds += weigh(name) + .5
    least.files.push(name)
  }
  return parts.map(part => part.files.sort())
}

/** One run of node --test → { ok, failed: the files with a failing test, times }. `ok` only when node itself said so. */
function run(names, concurrency) {
  const out = path.join(mkdtempSync(path.join(tmpdir(), 'windows-ci-')), 'files.jsonl')
  const result = spawnSync(process.execPath, [
    '--test', `--test-concurrency=${concurrency}`,
    '--test-reporter=spec', '--test-reporter-destination=stdout',
    '--test-reporter=./test/windows-ci-files.mjs', `--test-reporter-destination=${out}`,
    ...names.map(name => `test/${name}`),
  ], { stdio: 'inherit', windowsHide: true })
  if (result.error) throw result.error
  const failed = new Set()
  const times = {}
  for (const line of existsSync(out) ? readFileSync(out, 'utf8').split('\n').filter(Boolean) : []) {
    const { file, seconds, ok } = JSON.parse(line)
    const name = path.basename(file)
    times[name] = (times[name] ?? 0) + seconds
    if (!ok) failed.add(name)
  }
  return { ok: result.status === 0, failed: [...failed].sort(), times }
}

async function main(args) {
  const option = name => (args.includes(name) ? args[args.indexOf(name) + 1] : null)
  if (args.includes('--merge-times')) {
    const all = Object.assign({}, ...args.slice(args.indexOf('--merge-times') + 1).map(file => JSON.parse(readFileSync(file, 'utf8'))))
    // Tests that stay out of the public tree are not named in it (scripts/public-files.mjs, not there itself).
    const { publicFile = () => true } = await import('../scripts/public-files.mjs').catch(() => ({}))
    for (const name of Object.keys(all)) if (!publicFile(path.resolve('test', name))) delete all[name]
    writeFileSync(TIMES, `${JSON.stringify(Object.fromEntries(Object.entries(all).sort(([a], [b]) => (a < b ? -1 : 1)).map(([name, seconds]) => [name, Math.round(seconds * 10) / 10])), null, 1)}\n`)
    return console.log(`${TIMES}: ${Object.keys(all).length} files`)
  }
  const { browserPath } = await import('./browser-page.mjs')
  if (!browserPath()) throw new Error('Windows CI needs Chrome or Edge; refusing to skip the browser tests.')
  const files = readdirSync('test').filter(name => name.endsWith('.test.mjs')).sort()
  if (files.length <= ISOLATED.length || ISOLATED.some(name => !files.includes(name))) throw new Error('Incomplete Windows test suite')
  const [, part, count] = /^([1-9]\d*)\/([1-9]\d*)$/.exec(option('--part') ?? '1/1') ?? []
  if (!part || Number(part) > Number(count)) throw new Error(`--part ${option('--part')}: which of how many, like 2/6`)
  const mine = partsOf(files, Number(count), existsSync(TIMES) ? JSON.parse(readFileSync(TIMES, 'utf8')) : {})[part - 1]
  if (!mine.length) throw new Error('Nothing to test in this part')

  const temp = tempRun()
  const times = {}
  const failed = []
  let ok = true
  for (const [group, concurrency] of [[mine.filter(name => ISOLATED.includes(name)), 1], [mine.filter(name => !ISOLATED.includes(name)), AT_ONCE]]) {
    if (!group.length) continue
    console.log(`Node ${process.version}: part ${part} of ${count}, ${group.length} of ${files.length} files, concurrency ${concurrency}`)
    const result = run(group, concurrency)
    Object.assign(times, result.times)
    failed.push(...result.failed)
    // Never let a later pass or an unrecognized error turn the run green: a run that failed names a file, or is red.
    if (!result.ok && !result.failed.length) ok = false
  }
  if (option('--times')) writeFileSync(option('--times'), JSON.stringify(times))
  const note = text => {
    console.log(text)
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${text}\n\n`)
  }
  if (failed.length > RETRY_MOST) {
    ok = false
    note(`${failed.length} files failed, too many to be the runner's doing: ${failed.join(', ')}`)
  } else {
    for (const name of failed) {
      console.log(`Again, alone: ${name}`)
      if (run([name], 1).ok) note(`${name} failed among the others and passed alone.`)
      else {
        ok = false
        note(`${name} failed, and again alone.`)
      }
    }
  }
  temp.done(ok)
  if (!ok) process.exitCode = 1
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main(process.argv.slice(2))

// One temporary folder for a whole test run, taken away at its end. Each test removes its own folder, but one killed half
// way does not, and a write that comes late makes a folder again just after its removal: by 2026-12-29 the PC's temporary
// folder held 3,000 of them, 26 with a whole SillyTavern inside. What a run leaves goes with its folder; a run that failed
// is kept three days to look at, and one that was killed is taken away by a later run.
//   const temp = tempRun(); ...the tests, which inherit TEMP...; temp.done(ok)
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

// A short name: Windows' paths end at 260 characters, and tests make deep ones.
const HOME = 'cica-t'
const MARK = 'run.json'
const HOUR = 3600e3
/** A killed runner's tests may go on for a while: theirs is left alone this long. */
export const AFTER_KILL = 2 * HOUR
export const AFTER_FAIL = 72 * HOUR

function running(pid) {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return error.code === 'EPERM'
  }
}

const remove = dir => {
  // One that something still has open stays for the next time.
  try { rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }) } catch {}
}

/** Takes away what earlier runs left in `home`. Only folders with a run's own mark, so nothing else that got in there. */
export function sweep(home, { now = Date.now(), alive = running } = {}) {
  for (const name of readdirSync(home)) {
    const dir = path.join(home, name)
    let run
    try { run = JSON.parse(readFileSync(path.join(dir, MARK), 'utf8')) } catch { continue }
    const age = now - statSync(path.join(dir, MARK)).mtimeMs
    if (run.failed ? age > AFTER_FAIL : age > AFTER_KILL && !alive(run.pid)) remove(dir)
  }
}

/**
 * Makes this process and those it starts use a new folder as the temporary one. Windows' names only: a Mac's folder is a
 * long one already, and the path of Chrome's socket in it would be too long (test/browser-page.mjs); there `dir` is null.
 */
export function tempRun() {
  if (process.platform !== 'win32') return { dir: null, done() {} }
  const before = { TEMP: process.env.TEMP, TMP: process.env.TMP }
  const home = path.join(tmpdir(), HOME)
  mkdirSync(home, { recursive: true })
  sweep(home)
  const dir = mkdtempSync(home + path.sep)
  const mark = more => writeFileSync(path.join(dir, MARK), JSON.stringify({ pid: process.pid, ...more }))
  mark()
  process.env.TEMP = process.env.TMP = dir
  return {
    dir,
    done(ok) {
      for (const [name, value] of Object.entries(before)) {
        if (value === undefined) delete process.env[name]
        else process.env[name] = value
      }
      if (ok) return remove(dir)
      mark({ failed: true })
      console.log(`The run's temporary files are kept for three days: ${dir}`)
    },
  }
}

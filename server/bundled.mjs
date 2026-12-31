// @ts-check
// What a package brings with it: a build made for one card (a 内测包) carries `bundled/` beside server/, with
// bundled.json { id } and data/, laid out as the data folder is. The first start puts it there, before anything is read.
// A later package with another id brings its cards up to date; what the player has of their own is never touched:
// only files under cards/ are ever written over, the rest only where there is none.
// Plain and synchronous: both entries (bin/start.mjs, bin/android.mjs) call it before the server is loaded.
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const APP_ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const idIn = file => {
  try { return String(JSON.parse(readFileSync(file, 'utf8')).id ?? '') } catch { return '' }
}

/**
 * Puts the package's data into `dataRoot`. `take`: the files are moved, not copied, and what is left of them cleared
 * away (the phone, where the app's own copy of the package would only take up room twice). → how many files came.
 */
export function unpackBundled(dataRoot, { appRoot = APP_ROOT, take = false } = {}) {
  const from = path.join(appRoot, 'bundled')
  const id = idIn(path.join(from, 'bundled.json'))
  const data = path.join(from, 'data')
  if (!id || !existsSync(data)) return 0
  const mark = path.join(dataRoot, 'bundled.json')
  let count = 0
  if (idIn(mark) !== id) {
    for (const name of readdirSync(data, { recursive: true }).map(String)) {
      const source = path.join(data, name), target = path.join(dataRoot, name)
      if (statSync(source).isDirectory()) continue
      if (existsSync(target) && !/^cards[\\/]./.test(name)) continue
      mkdirSync(path.dirname(target), { recursive: true })
      if (take) {
        try { renameSync(source, target) } catch { copyFileSync(source, target) }
      } else copyFileSync(source, target)
      count++
    }
    // Last: a start cut short does it all again.
    writeFileSync(mark, JSON.stringify({ id }))
  }
  if (take) rmSync(data, { recursive: true, force: true })
  return count
}

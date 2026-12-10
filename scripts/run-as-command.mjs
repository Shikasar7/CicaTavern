// Whether a script is the one run (`node scripts/x.mjs …`) rather than imported, by real paths on both sides. The path
// typed may go through a link and a module's own address never does: on macOS /tmp and /var are links to /private/…
// (the system's temporary folder is under /var/folders), and comparing the two as they were said no there, so the
// script did nothing, said nothing and exited 0 (the creator kit's tests on a Mac, 3.0.0). Shared by the scripts that
// run as commands; the creator kit's tool bundles it in.
import { realpathSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

/** A file's path with every link resolved (and, on Windows, its letters' case as on disk); as it is if it cannot be read. */
function real(file) {
  try {
    return realpathSync.native(file)
  } catch {
    try {
      return realpathSync(file)
    } catch {
      return path.resolve(file)
    }
  }
}

/**
 * Whether the module at `url` (its import.meta.url) is the script Node was started with.
 * @param typed - the path it was started with (process.argv[1])
 */
export function runAsCommand(url, typed = process.argv[1]) {
  if (!typed) return false
  const same = (a, b) => (process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b)
  return same(real(path.resolve(typed)), real(fileURLToPath(url)))
}

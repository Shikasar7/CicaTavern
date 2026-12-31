// @ts-check
// Only the local development launcher opts in. Web files are read per request;
// modules loaded by Node (including shared code and dictionaries) live until exit.
import { createHash } from 'node:crypto'
import { fork } from 'node:child_process'
import { readdir, stat } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { setTimeout as delay } from 'node:timers/promises'

const ROOT = fileURLToPath(new URL('../', import.meta.url))
export const workspaceId = (root = ROOT) => createHash('sha256').update(path.resolve(root)).digest('hex').slice(0, 20)

// A change detector, not a version number: local edits need not touch package.json.
export async function revision(root = ROOT) {
  const names = ['package.json', 'package-lock.json']
  async function visit(dir) {
    for (const entry of await readdir(path.join(root, dir), { withFileTypes: true })) {
      const name = path.join(dir, entry.name)
      if (entry.isDirectory()) await visit(name)
      else if (entry.isFile() && /\.(m?js|json)$/.test(name)) names.push(name)
    }
  }
  await Promise.all(['server', 'bin', 'web/shared', 'web/i18n'].map(visit))
  const hash = createHash('sha256')
  names.sort()
  for (let i = 0; i < names.length; i += 32) {
    const entries = await Promise.all(names.slice(i, i + 32).map(async name => {
      const info = await stat(path.join(root, name))
      return [name, info.size, info.mtimeMs]
    }))
    hash.update(JSON.stringify(entries))
  }
  return hash.digest('hex')
}

export async function desktopBoot(restartable) {
  const initial = await revision().catch(() => null)
  let reading
  return {
    async status() {
      if (!reading) reading = revision().catch(() => null).finally(() => { reading = null })
      const current = await reading
      return { workspace: workspaceId(), stale: Boolean(initial && current && current !== initial), restart: restartable }
    },
    prepare: restartable ? () => prepareChild(process.argv[1], process.argv.slice(2).filter(arg => arg !== '--open')) : null,
  }
}

// Import the replacement before stopping the good process. No path, flag, data
// directory or port ever comes from the browser. Keep the launcher's log handles.
export function prepareChild(entry, args) {
  return new Promise((resolve, reject) => {
    const child = fork(entry, args, /** @type {import('node:child_process').ForkOptions & { windowsHide: boolean }} */ ({
      detached: true, windowsHide: true, stdio: ['ignore', 1, 2, 'ipc'], execArgv: [],
      env: { ...process.env, CICA_RESTART_PARENT: String(process.pid) },
    }))
    function failed() {
      clearTimeout(timer)
      if (child.connected) child.disconnect()
      reject(new Error('Replacement server did not start'))
    }
    const timer = setTimeout(failed, 20000)
    child.once('error', failed)
    child.once('exit', failed)
    child.once('message', message => {
      if (message !== 'ready') return failed()
      clearTimeout(timer)
      child.removeListener('exit', failed)
      resolve(proceed => {
        if (!proceed) {
          if (child.connected) child.disconnect()
          return
        }
        if (!child.connected) throw new Error('Replacement server exited')
        return /** @type {Promise<void>} */ (new Promise((sent, fail) => child.send('start', err => err ? fail(err) : sent())))
      })
    })
  })
}

export async function waitForHandover() {
  const parent = Number(process.env.CICA_RESTART_PARENT)
  delete process.env.CICA_RESTART_PARENT
  if (!process.send || !Number.isSafeInteger(parent) || parent <= 0) throw new Error('Missing launcher')
  const approved = await new Promise(resolve => {
    const timeout = setTimeout(() => resolve(false), 30000)
    const finish = ok => { clearTimeout(timeout); resolve(ok) }
    process.once('disconnect', () => finish(false))
    process.once('message', message => finish(message === 'start'))
    ;/** @type {NonNullable<NodeJS.Process['send']>} */ (process.send)('ready')
  })
  if (!approved) process.exit(0)
  if (process.connected) process.disconnect()
  for (let attempt = 0; attempt < 200; attempt++) {
    try { process.kill(parent, 0) } catch (error) {
      if (error.code === 'ESRCH') return
      throw error
    }
    await delay(50)
  }
  throw new Error('Previous server did not exit')
}

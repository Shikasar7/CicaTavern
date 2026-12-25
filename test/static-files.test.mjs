// Every script of the page is in the server's list of files (server/static-files.mjs STATIC): one that is not answers 404, and the
// page that imports it does not start.
import { test } from 'node:test'
import { instance } from './sync-helpers.mjs'
import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')

async function scripts(dir, base = '') {
  const found = []
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) found.push(...await scripts(path.join(dir, entry.name), `${base}${entry.name}/`))
    else if (/\.m?js$/.test(entry.name)) found.push(`${base}${entry.name}`)
  }
  return found
}

test('every script under web/ is served', async () => {
  const { STATIC } = await import('../server/static-files.mjs')
  const source = await readFile(path.join(ROOT, 'server', 'static-files.mjs'), 'utf8')
  const keys = [...source.matchAll(/^  '([^']+)':/gm)].map(match => match[1])
  assert.equal(new Set(keys).size, keys.length, 'duplicate URL')
  assert.deepEqual(keys, [...keys].sort(), 'sort URLs')
  assert.deepEqual(keys, Object.keys(STATIC))
  const served = new Set(Object.values(STATIC).map(([file]) => file))
  const missing = (await scripts(path.join(ROOT, 'web'))).filter(file => !served.has(file))
  assert.deepEqual(missing, [], 'add them to server/static-files.mjs')
  for (const file of await scripts(path.join(ROOT, 'web'))) {
    const url = file === 'st-script.js' ? '/script.js' : '/' + file
    assert.deepEqual(STATIC[url], [file, 'text/javascript; charset=utf-8'])
  }
})

test('the HTTP server serves the public aliases and shared modules as declared', async t => {
  const { mkdtemp, rm } = await import('node:fs/promises')
  const { tmpdir } = await import('node:os')
  const { createApp } = await import('../server/http.mjs')
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'static-table-'))
  const app = createApp({ dataRoot, proxy: 'off', edition: 'release' })
  const server = await app.listen({ port: 0 })
  t.after(async () => {
    app.network?.stop()
    server.closeAllConnections()
    server.close()
    await rm(dataRoot, { recursive: true, force: true, maxRetries: 5 })
  })
  for (const [url, file] of [['/shared/abilities.js','shared/abilities.js'],['/script.js','st-script.js']]) {
    const res = await fetch('http://127.0.0.1:' + server.address().port + url)
    assert.equal(res.status, 200)
    assert.match(res.headers.get('content-type'), /javascript/)
    assert.equal(await res.text(), await readFile(path.join(ROOT, 'web', file), 'utf8'))
  }
})

// Routes include computed entries such as frame-libs. Check what a page actually receives.
test('each script is served byte-for-byte over HTTP', async t => {
  const { app } = await instance(t)
  const root = path.join(ROOT, 'web')
  const names = await scripts(root)
  const port = app.bound().port
  for (const name of names) {
    const url = name === 'st-script.js' ? 'script.js' : name
    const response = await fetch('http://127.0.0.1:' + port + '/' + url)
    assert.equal(response.status, 200, name)
    assert.match(response.headers.get('content-type'), /javascript/, name)
    assert.ok(Buffer.from(await response.arrayBuffer()).equals(await readFile(path.join(root, name))), name)
  }
  t.diagnostic(names.length + ' scripts checked')
})

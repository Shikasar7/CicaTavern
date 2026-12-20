// Every script of the page is in the server's list of files (server/http.mjs STATIC): one that is not answers 404, and the
// page that imports it does not start.
import { instance } from './sync-helpers.mjs'
import { test } from 'node:test'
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

// Routes include computed entries such as frame-libs. Check what a page actually receives.
test('every script under web/ is served', async t => {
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

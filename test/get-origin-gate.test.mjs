// A GET to the app's /api/ that the browser says came from somewhere else is refused (plans/19-工坊代码审查 第五次复核 S2):
// many of them fetch from the web, start a program or write a file, and a page elsewhere (or a card's frame with an
// origin of its own) can send one with an <img>. The page's own, and a browser that says nothing, go through; the files a
// card's frames load by address are not asked. The pack upload asks for the page's header as every other POST does.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'

test('第五次复核 S2: a GET from another site is refused; the page\'s own and the frames\' files are not', async t => {
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'tavern-gate-'))
  const app = createApp({ dataRoot, proxy: 'off', edition: 'release' })
  const server = await app.listen({ port: 0 })
  t.after(async () => {
    app.network.stop()
    server.closeAllConnections?.()
    server.close()
    await rm(dataRoot, { recursive: true, force: true, maxRetries: 5 })
  })
  const base = `http://127.0.0.1:${server.address().port}`
  const get = (pathname, site) => fetch(`${base}${pathname}`, { headers: site ? { 'sec-fetch-site': site } : {} })
  for (const site of ['cross-site', 'same-site']) assert.equal((await get('/api/settings', site)).status, 403, site)
  for (const site of ['same-origin', 'none', null]) assert.equal((await get('/api/settings', site)).status, 200, String(site))
  // A frame's file is answered whatever it says (here: none such, so 404, not the gate's 403).
  assert.equal((await get('/api/sprites/nope/a.png', 'cross-site')).status, 404)
  const upload = await fetch(`${base}/api/card-packs`, { method: 'POST', headers: { 'content-type': 'application/zip' }, body: 'x' })
  assert.equal(upload.status, 403)
})

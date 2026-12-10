// The app's start with the workshop window closed connects to nothing unless 启动时检查下架 says so (隐私与网络: "the
// only connection the workshop makes without being opened"). The release check on 7dbcef5 found the start's catalog read
// a source with no verified copy here (never read, cache cleared, offline before) at every start, its counts with it,
// and asked the backend for the player's level when logged in. Now: what is kept here only; the backend once the window
// is open.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { newKeyPair, OFFICIAL } from '../server/workshop/format.mjs'
import { browserPath, openPage } from './browser-page.mjs'

const KEYS = newKeyPair()

test('启动时检查下架 off, nothing installed: opening the app reaches no source and no backend; opening the window does (in a browser)', { skip: !browserPath() && 'no Chrome or Edge here' }, async t => {
  const reached = []
  const server = http.createServer((req, res) => {
    reached.push(req.url)
    res.writeHead(404, { 'content-type': 'application/json' })
    res.end('{"error":"not-found"}')
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => { server.closeAllConnections?.(); server.close() })
  const base = `http://127.0.0.1:${server.address().port}`
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'tavern-start-'))
  await mkdir(path.join(dataRoot, 'workshop'), { recursive: true })
  // Agreed long ago, 启动时检查下架 off, logged in; no copy of the source kept here.
  await writeFile(path.join(dataRoot, 'workshop', 'sources.json'), JSON.stringify({ agreed: true, checkAtStart: false }))
  await writeFile(path.join(dataRoot, 'workshop', 'session.json'), JSON.stringify({ token: 't', identity: { uid: 'u1', handle: 'me', name: '写卡人', role: 'user', since: '2026-12-05' } }))
  const app = createApp({ dataRoot, proxy: 'off', edition: 'release', workshop: { sources: [{ ...OFFICIAL, keys: [KEYS.publicKey], addresses: [{ name: 'a', base: `${base}/source` }] }], backend: [`${base}/v1`] } })
  const listening = await app.listen({ port: 0 })
  t.after(async () => {
    app.network.stop()
    listening.closeAllConnections?.()
    listening.close()
    await rm(dataRoot, { recursive: true, force: true, maxRetries: 5 })
  })
  await app.store.saveSettings({ privacyNotice: 1 })
  const page = await openPage(`http://127.0.0.1:${listening.address().port}/?mute`)
  t.after(() => page.close())
  // The app started (openPage waits for that); a while longer, to see that nothing is reached meanwhile either.
  await new Promise(resolve => setTimeout(resolve, 5000))
  assert.deepEqual(reached, [], 'the start connected to nothing')

  // The window opened: now the source is read (and the backend asked). Waited for, never a set time.
  await page.click('#workshop-open')
  for (const end = Date.now() + 45000; !reached.some(url => url.startsWith('/source/')) && Date.now() < end;) await new Promise(resolve => setTimeout(resolve, 100))
  assert.ok(reached.some(url => url.startsWith('/source/')), `the window reads the source: ${reached.join(' ')}`)
})

// 打开工坊时自动刷新 (the player's ask, 2026-12-06: the list only changed after a manual 刷新; reloading the page did
// nothing): opening the window reads the sources again when the last read is over an hour old, behind the list; under an
// hour the kept list is used. Not before the player has agreed. A restart opens on what was kept, without waiting on the
// network; a source never kept is still read at once. The source is served from this machine and counts its requests.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { writeCardPng } from '../server/cards.mjs'
import { newKeyPair, OFFICIAL } from '../server/workshop/format.mjs'
import { buildSource } from '../scripts/workshop-source.mjs'

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64')
const KEYS = newKeyPair()
const CARD = (id, name) => ({ meta: { id, type: 'card', name, version: '1.0.0', rating: 'all', fileName: `${id}-1.0.0.png` }, bytes: writeCardPng(PNG, { spec: 'chara_card_v2', spec_version: '2.0', data: { name, description: name, first_mes: '你好。', extensions: {} } }) })

async function host(t, files) {
  const state = { files, hits: 0 }
  const server = http.createServer((req, res) => {
    state.hits++
    const body = state.files.get(decodeURIComponent(new URL(req.url, 'http://x').pathname.slice(1)))
    res.writeHead(body ? 200 : 404)
    res.end(body ?? undefined)
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  state.base = `http://127.0.0.1:${server.address().port}`
  return state
}

async function tavern(t, dataRoot, workshop) {
  const app = createApp({ dataRoot, proxy: 'off', edition: 'release', workshop })
  const server = await app.listen({ port: 0 })
  const root = `http://127.0.0.1:${server.address().port}`
  const call = async (pathname, { method = 'GET', body } = {}) => {
    const res = await fetch(`${root}${pathname}`, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: body ? JSON.stringify(body) : undefined })
    return { status: res.status, body: await res.json() }
  }
  const close = async () => {
    app.network.stop()
    server.closeAllConnections?.()
    await new Promise(resolve => server.close(resolve))
  }
  return { call, close }
}

/** The last read of every source moved `ms` into the past (what an hour going by does). */
async function age(dataRoot, ms) {
  const file = path.join(dataRoot, 'workshop', 'sources.json')
  const prefs = JSON.parse(await readFile(file, 'utf8'))
  for (const one of Object.values(prefs.sources ?? {})) one.checkedAt -= ms
  await writeFile(file, JSON.stringify(prefs))
}

test('opening the workshop: read again behind the list after an hour, not before; not before agreeing; a restart opens on what was kept', async t => {
  const source = await host(t, buildSource({ items: [CARD('someone.first', '第一张')], privateKeyPem: KEYS.privateKeyPem, serial: 1 }))
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'tavern-open-refresh-'))
  t.after(() => rm(dataRoot, { recursive: true, force: true, maxRetries: 5 }))
  const workshop = { sources: [{ ...OFFICIAL, keys: [KEYS.publicKey], addresses: [{ name: 'a', base: source.base }] }], defaultBackend: ['http://127.0.0.1:9/v1'] }
  const first = await tavern(t, dataRoot, workshop)

  // Not agreed yet: nothing is read.
  assert.deepEqual((await first.call('/api/workshop/refresh-if-stale', { method: 'POST' })).body, { refreshed: false })
  assert.equal(source.hits, 0, 'nothing read before the player agreed')

  await first.call('/api/settings', { method: 'PUT', body: { privacyNotice: 1 } })
  await first.call('/api/workshop/agree', { method: 'POST', body: {} })
  const listed = (await first.call('/api/workshop/catalog')).body
  assert.deepEqual(listed.items.map(item => item.id), ['someone.first'], 'the first open reads (nothing kept yet)')
  const afterFirst = source.hits
  assert.ok(afterFirst > 0)

  // Just read: opening again keeps the list.
  assert.deepEqual((await first.call('/api/workshop/refresh-if-stale', { method: 'POST' })).body, { refreshed: false })
  assert.equal(source.hits, afterFirst, 'under an hour: not read again')

  // A new version of the source, and 59 minutes later: still the kept list.
  source.files = buildSource({ items: [CARD('someone.first', '第一张'), CARD('someone.second', '第二张')], privateKeyPem: KEYS.privateKeyPem, serial: 2 })
  await age(dataRoot, 59 * 60 * 1000)
  assert.equal((await first.call('/api/workshop/refresh-if-stale', { method: 'POST' })).body.refreshed, false)
  assert.equal((await first.call('/api/workshop/catalog')).body.items.length, 1)

  // Over an hour: read again, the new item listed.
  await age(dataRoot, 2 * 60 * 1000)
  const fresh = (await first.call('/api/workshop/refresh-if-stale', { method: 'POST' })).body
  assert.equal(fresh.refreshed, true)
  assert.deepEqual(fresh.items.map(item => item.id).sort(), ['someone.first', 'someone.second'])
  assert.ok(source.hits > afterFirst)
  assert.equal((await first.call('/api/workshop/refresh-if-stale', { method: 'POST' })).body.refreshed, false, 'and then not again within the hour')
  await first.close()

  // A restart (the app's own, or the page reloaded on a new run): the list opens on what was kept, with no request.
  const before = source.hits
  const second = await tavern(t, dataRoot, workshop)
  const reopened = (await second.call('/api/workshop/catalog')).body
  assert.deepEqual(reopened.items.map(item => item.id).sort(), ['someone.first', 'someone.second'])
  assert.equal(source.hits, before, 'opened on what was kept, without waiting on the network')
  assert.equal((await second.call('/api/workshop/refresh-if-stale', { method: 'POST' })).body.refreshed, false)
  // An hour later in that run: read again.
  await age(dataRoot, 61 * 60 * 1000)
  assert.equal((await second.call('/api/workshop/refresh-if-stale', { method: 'POST' })).body.refreshed, true)
  assert.ok(source.hits > before)
  await second.close()
})

test('sources read side by side each keep their own last read and serial (one write did not undo another)', async t => {
  const keys = [KEYS, newKeyPair(), newKeyPair(), newKeyPair()]
  const hosts = await Promise.all(keys.map((pair, i) => host(t, buildSource({ items: [CARD(`someone.card-${i}`, `卡${i}`)], privateKeyPem: pair.privateKeyPem, serial: 3 + i, id: i ? `extra-${i}` : 'official' }))))
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'tavern-open-refresh-'))
  t.after(() => rm(dataRoot, { recursive: true, force: true, maxRetries: 5 }))
  const sources = keys.map((pair, i) => ({ ...OFFICIAL, ...(i ? { id: `extra-${i}`, official: false } : {}), keys: [pair.publicKey], addresses: [{ name: `s${i}`, base: hosts[i].base }] }))
  const app = await tavern(t, dataRoot, { sources, defaultBackend: ['http://127.0.0.1:9/v1'] })
  await app.call('/api/settings', { method: 'PUT', body: { privacyNotice: 1 } })
  await app.call('/api/workshop/agree', { method: 'POST', body: {} })
  for (let round = 0; round < 3; round++) await app.call('/api/workshop/refresh', { method: 'POST' })
  await app.close()
  const kept = JSON.parse(await readFile(path.join(dataRoot, 'workshop', 'sources.json'), 'utf8')).sources
  for (const [i, source] of sources.entries()) {
    assert.equal(kept[source.id]?.seenSerial, 3 + i, `${source.id}: its serial kept`)
    assert.ok(Date.now() - kept[source.id].checkedAt < 60_000, `${source.id}: its last read kept`)
  }
})

// 工坊: an official source's listing and its signature are uploaded one after the other and a CDN keeps each a few
// minutes, so a client can catch a pair that does not match while a new one goes up (the reviewer's M4 on 87b64c3).
// Such a pair is fetched once more; still wrong with a verified listing kept, it is 正在更新 until it has been so for
// six minutes, and only then said to be tampered with. A listing that does not verify is never used. A third-party
// source stays strict. Everything is served from this machine.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import http from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { keyPrint, newKeyPair, OFFICIAL } from '../server/workshop/format.mjs'
import { buildSource } from '../scripts/workshop-source.mjs'

const KEYS = newKeyPair()
const THIRD = newKeyPair()
const MINUTE = 60 * 1000

const book = (version, content) => ({ meta: { id: 'someone.north', type: 'worldbook', name: '北境设定', version, rating: 'all', fileName: `someone.north-${version}.json` }, bytes: Buffer.from(JSON.stringify({ name: '北境设定', entries: { 0: { uid: 0, key: ['雁回关'], content, comment: '地点' } } })) })
const listing = (serial, keys = KEYS, extra = {}) => buildSource({ items: [book(`1.0.${serial}`, `第 ${serial} 版`)], privateKeyPem: keys.privateKeyPem, serial, ...extra })

/**
 * Serves `files`; while `staleSig` is set, the signature comes from there instead, for `staleFor` requests (Infinity:
 * until changed), as a CDN would serve the last signature beside a new listing.
 */
async function host(t, files) {
  const state = { files, staleSig: null, staleFor: 0, sigHits: 0, down: false }
  const server = http.createServer((req, res) => {
    // Down for a while (a dropped connection, a 5xx): says nothing of whether the pair matched.
    if (state.down) {
      res.writeHead(503)
      return res.end()
    }
    const key = decodeURIComponent(new URL(req.url, 'http://x').pathname.slice(1))
    let body = state.files.get(key)
    if (key === 'source.json.sig') {
      state.sigHits++
      if (state.staleSig && state.staleFor > 0) {
        state.staleFor--
        body = state.staleSig
      }
    }
    if (!body) {
      res.writeHead(404)
      return res.end()
    }
    res.writeHead(200)
    res.end(body)
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => new Promise(resolve => server.close(resolve)))
  state.base = `http://127.0.0.1:${server.address().port}`
  /** The new listing up, its signature still the old one's. */
  state.midUpdate = (next, staleFor = Infinity) => {
    state.staleSig = state.files.get('source.json.sig')
    state.staleFor = staleFor
    state.files = next
  }
  return state
}

async function tavern(t, base) {
  const clock = { at: Date.now() }
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'tavern-listing-update-'))
  const app = createApp({ dataRoot, proxy: 'off', edition: 'release', workshop: { sources: [{ ...OFFICIAL, keys: [KEYS.publicKey], addresses: [{ name: '主线路', base }] }], signatureRetryMs: 50, now: () => clock.at } })
  const server = await app.listen({ port: 0 })
  t.after(async () => {
    app.network.stop()
    server.closeAllConnections?.()
    server.close()
    await rm(dataRoot, { recursive: true, force: true, maxRetries: 5 })
  })
  const url = `http://127.0.0.1:${server.address().port}`
  const call = async (pathname, { method = 'GET', body } = {}) => {
    const res = await fetch(`${url}${pathname}`, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: body ? JSON.stringify(body) : undefined })
    return { status: res.status, body: await res.json() }
  }
  await call('/api/settings', { method: 'PUT', body: { privacyNotice: 1 } })
  await call('/api/workshop/agree', { method: 'POST', body: {} })
  const refresh = async () => (await call('/api/workshop/refresh', { method: 'POST' })).body
  return { call, refresh, clock }
}

const official = catalog => catalog.sources.find(source => source.id === 'official')
const versions = catalog => catalog.items.map(item => item.version)

test('a pair caught mid-update is fetched once more a moment later; matching then, the new listing is used with no error', async t => {
  const server = await host(t, listing(1))
  const { refresh } = await tavern(t, server.base)
  assert.deepEqual(versions(await refresh()), ['1.0.1'])
  server.midUpdate(listing(2), 1)
  const hits = server.sigHits
  const catalog = await refresh()
  assert.equal(server.sigHits - hits, 2, 'the signature asked for twice')
  assert.equal(official(catalog).error ?? null, null)
  assert.deepEqual(versions(catalog), ['1.0.2'])
})

test('still not matching with a verified listing kept: 正在更新 and the kept one used; six minutes on, said to be tampered with; matching again, it starts over', async t => {
  const server = await host(t, listing(1))
  const { refresh, clock } = await tavern(t, server.base)
  await refresh()
  server.midUpdate(listing(2))
  let catalog = await refresh()
  assert.match(official(catalog).error, /主线路：清单正在更新，稍后再试/)
  assert.doesNotMatch(official(catalog).error, /签名对不上/)
  assert.deepEqual(versions(catalog), ['1.0.1'], 'the listing that does not verify is not used')
  // A check five minutes on: still within the CDN's few minutes.
  clock.at += 5 * MINUTE
  catalog = await refresh()
  assert.match(official(catalog).error, /清单正在更新/)
  // Past six minutes from when it was first seen: tampered with, the kept listing still used.
  clock.at += 2 * MINUTE
  catalog = await refresh()
  assert.match(official(catalog).error, /签名对不上，可能被人改过/)
  assert.deepEqual(versions(catalog), ['1.0.1'])
  // The signature arrives: used, no error; a later mismatch gets its six minutes again.
  server.staleSig = null
  catalog = await refresh()
  assert.equal(official(catalog).error ?? null, null)
  assert.deepEqual(versions(catalog), ['1.0.2'])
  clock.at += 60 * MINUTE
  server.midUpdate(listing(3))
  assert.match(official(await refresh()).error, /清单正在更新/)
})

test('with no verified listing kept, a pair that does not match is said to be tampered with at once (after the one retry)', async t => {
  const server = await host(t, listing(1))
  server.midUpdate(listing(2, newKeyPair()))
  const { refresh } = await tavern(t, server.base)
  const catalog = await refresh()
  assert.match(official(catalog).error, /签名对不上，可能被人改过/)
  assert.deepEqual(catalog.items, [])
  assert.equal(server.sigHits, 2)
})

test('a third-party source stays strict: no second fetch, and a changed signature is said at once even with a listing kept', async t => {
  const normal = await host(t, listing(1))
  const third = await host(t, listing(1, THIRD, { id: 'fan-source', name: '饭的源', ratings: ['all'] }))
  const { call, refresh } = await tavern(t, normal.base)
  await refresh()
  const link = `${third.base}/source.json#key=${keyPrint(THIRD.publicKey)}`
  assert.equal((await call('/api/workshop/sources', { method: 'POST', body: { link } })).status, 200)
  await refresh()
  third.midUpdate(listing(2, THIRD, { id: 'fan-source', name: '饭的源', ratings: ['all'] }))
  const hits = third.sigHits
  const catalog = await refresh()
  assert.equal(third.sigHits - hits, 1, 'asked once')
  assert.match(catalog.sources.find(source => source.thirdParty).error, /签名变了/)
})

test('the reviewer\'s 7 on e3e140a: a check that fails some other way in between does not start the six minutes again', async t => {
  const server = await host(t, listing(1))
  const { refresh, clock } = await tavern(t, server.base)
  await refresh()
  server.midUpdate(listing(2))
  assert.match(official(await refresh()).error, /清单正在更新/)
  // Three minutes on, the address is down; four more on, the pair still does not match: seven minutes since first seen.
  clock.at += 3 * MINUTE
  server.down = true
  assert.doesNotMatch(official(await refresh()).error, /签名对不上/)
  clock.at += 4 * MINUTE
  server.down = false
  assert.match(official(await refresh()).error, /签名对不上，可能被人改过/)
})

test('the reviewer\'s low on 9955ab3: a listing that verifies ends the mismatch even when a shard then fails; a first sighting a day old is not counted', async t => {
  const server = await host(t, listing(1))
  const { refresh, clock } = await tavern(t, server.base)
  await refresh()
  server.midUpdate(listing(2))
  assert.match(official(await refresh()).error, /清单正在更新/)
  // Five minutes on the pair matches, but a shard cannot be read: the pair was not being tampered with.
  clock.at += 5 * MINUTE
  const three = listing(3)
  const header = JSON.parse(three.get('source.json'))
  three.delete(header.shards[0].file)
  server.staleSig = null
  server.files = three
  assert.match(official(await refresh()).error, /分片/)
  // Two minutes later a mismatch again: its six minutes start now.
  clock.at += 2 * MINUTE
  server.midUpdate(listing(4))
  assert.match(official(await refresh()).error, /清单正在更新/)
  // Seen first more than a day ago (a note left from long before): counted from now, not taken as six minutes passed.
  clock.at += 25 * 60 * MINUTE
  assert.match(official(await refresh()).error, /清单正在更新/)
})

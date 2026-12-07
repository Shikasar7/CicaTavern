// 工坊: big 文件包 and mods (用户 2026-12-06 定: up to 500 MB from the official sources, 100 MB from a third party).
// Such a file is downloaded straight to disk with its SHA-256 taken on the way, taken up again where it stopped when
// the server can, never left half-written, checked for room first, and read from disk entry by entry: memory stays
// flat however big it is. The big pack here is made on the fly in a temp folder and removed; nothing leaves this machine.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { createReadStream, createWriteStream, existsSync } from 'node:fs'
import { mkdir, mkdtemp, open, readdir, readFile, rm, stat, utimes, writeFile } from 'node:fs/promises'
import http from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { once } from 'node:events'
import v8 from 'node:v8'
import vm from 'node:vm'
import { crc32, deflateRawSync } from 'node:zlib'
import { createApp } from '../server/http.mjs'
import { writeCardPng } from '../server/cards.mjs'
import { createZipWriter, openZipFile } from '../server/backup-zip.mjs'
import { checkRequires, maxFileOf, MAX_PACK_FILE, newKeyPair, OFFICIAL, OFFICIAL_MAX_PACK_FILE, sha256, signHeader } from '../server/workshop/format.mjs'
import { downloadTo } from '../server/workshop/index.mjs'
import { buildSource } from '../scripts/workshop-source.mjs'
import { checkCicapack } from '../server/workshop/publish.mjs'
import { diskFile } from '../server/workshop/zip-source.mjs'
import { zipEntries } from '../web/shared/zip.js'

const MB = 1024 * 1024
// A garbage collection on demand (as --expose-gc gives it), for a memory baseline.
v8.setFlagsFromString('--expose-gc')
const collect = vm.runInNewContext('gc')
const KEYS = newKeyPair()
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64')

async function scratch(t) {
  const dir = await mkdtemp(path.join(tmpdir(), 'tavern-big-'))
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5 }))
  return dir
}

const hashOf = async file => {
  const digest = createHash('sha256')
  for await (const chunk of createReadStream(file, { highWaterMark: MB })) digest.update(chunk)
  return digest.digest('hex')
}

// ─── the limit, by source ───────────────────────────────────────────────

test('a 文件包 or mod may weigh 500 MB from an official source, 100 MB from a third party; other files 20 MB either way', () => {
  assert.equal(OFFICIAL_MAX_PACK_FILE, 500 * MB)
  assert.equal(MAX_PACK_FILE, 100 * MB)
  for (const name of ['a.cicapack', 'a.cicamod']) {
    assert.equal(maxFileOf(name, true), 500 * MB)
    assert.equal(maxFileOf(name, false), 100 * MB)
  }
  assert.equal(maxFileOf('a.png', true), 20 * MB)
  const item = size => ({ id: 'a.b', type: 'card', name: 'x', version: '1.0.0', rating: '18', file: { tag: 't', name: 'a.b-1.0.0.cicapack', size, sha256: 'c'.repeat(64) }, requires: { app: '', features: {}, items: [] }, scripts: null })
  const blocked = (size, official) => checkRequires(item(size), { version: '3.0.0', features: {}, official }).blocks.some(block => block.code === 'size')
  // 星纹录's 157 MB, 红尘剑心录's about 500 MB.
  assert.equal(blocked(157 * MB, true), false)
  assert.equal(blocked(500 * MB, true), false)
  assert.equal(blocked(500 * MB + 1, true), true)
  assert.equal(blocked(157 * MB, false), true, 'a third-party source stays at 100 MB')
  assert.equal(blocked(100 * MB, false), false)
})

test('the tool that makes a source refuses a file bigger than its source may carry', () => {
  const pack = { meta: { id: 'fan.big', type: 'card', name: '大', version: '1.0.0', rating: 'all', fileName: 'fan.big-1.0.0.cicapack' }, bytes: Buffer.alloc(100 * MB + 1) }
  assert.throws(() => buildSource({ items: [pack], privateKeyPem: KEYS.privateKeyPem, id: 'fan-source' }), /太大了（100 MB），应用不会从这个源下载它/)
})

// ─── downloading to disk ─────────────────────────────────────────────────

/**
 * Serves `body` at /f. `cut(request number)` → bytes after which that response is cut off (null: whole). `ranges`:
 * whether a Range is answered (206) or ignored (200, the whole file).
 */
async function fileServer(t, body, { cut = () => null, ranges = true } = {}) {
  const state = { requests: [], active: 0, most: 0 }
  const server = http.createServer(async (req, res) => {
    const number = state.requests.push({ range: req.headers.range ?? null })
    state.active++
    state.most = Math.max(state.most, state.active)
    res.on('close', () => state.active--)
    const asked = ranges ? /^bytes=(\d+)-$/.exec(req.headers.range ?? '') : null
    const from = asked ? Number(asked[1]) : 0
    const part = body.subarray(from)
    res.writeHead(asked ? 206 : 200, { 'content-length': part.length, 'accept-ranges': ranges ? 'bytes' : 'none', ...(asked ? { 'content-range': `bytes ${from}-${body.length - 1}/${body.length}` } : {}) })
    const stop = cut(number)
    if (stop === null) return res.end(part)
    res.write(part.subarray(0, stop))
    setTimeout(() => res.socket?.destroy(), 30)
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => new Promise(resolve => server.close(resolve)))
  state.url = `http://127.0.0.1:${server.address().port}/f`
  return state
}

const BODY = Buffer.from(Array.from({ length: 3 * MB }, (_, i) => (i * 31) & 0xff))

test('a download cut off is taken up where it stopped (Range); the file is renamed into place only once its fingerprint holds', async t => {
  const dir = await scratch(t)
  const server = await fileServer(t, BODY, { cut: n => (n === 1 ? 1 * MB : null) })
  const dest = path.join(dir, 'x.cicapack')
  const seen = []
  await downloadTo([server.url], dest, { sha: sha256(BODY), max: 10 * MB, retryMs: 0, onProgress: got => seen.push(got) })
  assert.deepEqual((await readFile(dest)).equals(BODY), true)
  assert.equal(server.requests.length, 2)
  assert.match(server.requests[1].range, /^bytes=\d+-$/, 'the second asked for the rest')
  assert.ok(Number(/\d+/.exec(server.requests[1].range)[0]) > 0)
  assert.equal(seen.at(-1), BODY.length, 'progress reaches the whole size')
  assert.equal(existsSync(`${dest}.part`), false)
})

test('a server that does not take a Range: the download starts again from the beginning', async t => {
  const dir = await scratch(t)
  const server = await fileServer(t, BODY, { cut: n => (n === 1 ? 1 * MB : null), ranges: false })
  const dest = path.join(dir, 'x.cicapack')
  await downloadTo([server.url], dest, { sha: sha256(BODY), max: 10 * MB, retryMs: 0 })
  assert.equal((await readFile(dest)).equals(BODY), true)
  assert.equal(server.requests.length, 2)
})

test('cut off every time, the wrong bytes, or more than may come: refused, and nothing half-written is left', async t => {
  const dir = await scratch(t)
  const always = await fileServer(t, BODY, { cut: () => 1000 })
  const dest = path.join(dir, 'x.cicapack')
  await assert.rejects(downloadTo([always.url], dest, { sha: sha256(BODY), max: 10 * MB, retryMs: 0 }))
  assert.equal(always.requests.length, 3, 'tried three times')
  assert.deepEqual(await readdir(dir), [], 'no part file, no file')
  // Whole, but not what the listing says.
  const other = await fileServer(t, BODY)
  await assert.rejects(downloadTo([other.url], dest, { sha: 'a'.repeat(64), max: 10 * MB, retryMs: 0 }), /指纹对不上/)
  assert.deepEqual(await readdir(dir), [])
  // Saying it is more than may come: refused before it is read; one that says nothing is cut off at the most.
  await assert.rejects(downloadTo([other.url], dest, { sha: sha256(BODY), max: MB, retryMs: 0 }), /文件太大/)
  assert.deepEqual(await readdir(dir), [])
  // The first address failing, the next one is tried.
  await downloadTo([always.url, other.url], dest, { sha: sha256(BODY), max: 10 * MB, retryMs: 0 })
  assert.equal((await readFile(dest)).equals(BODY), true)
})

// ─── installing from an official source ─────────────────────────────────

/** A 文件包 written straight to `file` (never in memory): its card, its manifest, files.json, and `filler` bytes of zeros. */
async function writePack(file, dir, { filler = 0, name = '大卡' } = {}) {
  const card = writeCardPng(PNG, { spec: 'chara_card_v2', spec_version: '2.0', data: { name, description: `${name}的设定`, first_mes: `${name}：你好。`, extensions: {} } })
  const manifest = Buffer.from(JSON.stringify({ format: 'cicatavern-card-pack', version: 1, card: 'card.png', parts: [] }))
  const fillerFile = path.join(dir, `filler-${filler}.bin`)
  const listed = [{ path: 'card.png', size: card.length, sha256: sha256(card) }, { path: 'cicatavern-pack.json', size: manifest.length, sha256: sha256(manifest) }]
  if (filler) {
    const handle = await open(fillerFile, 'w')
    await handle.truncate(filler)
    await handle.close()
    listed.push({ path: 'images/filler.bin', size: filler, sha256: await hashOf(fillerFile) })
  }
  const out = createWriteStream(file)
  const write = buffer => (out.write(buffer) ? undefined : once(out, 'drain'))
  const zip = createZipWriter(write)
  await zip.addBuffer('card.png', card)
  await zip.addBuffer('cicatavern-pack.json', manifest)
  if (filler) await zip.addFile('images/filler.bin', fillerFile)
  await zip.addBuffer('files.json', Buffer.from(JSON.stringify({ format: 'cicatavern-pack-files', version: 1, files: listed })))
  await zip.finish()
  await new Promise((resolve, reject) => out.end(error => (error ? reject(error) : resolve())))
  if (filler) await rm(fillerFile, { force: true })
}

/**
 * An official source listing `someone.big` as the 文件包 at `packFile`: the listing is built from a small pack with the
 * same card, then made to name the big file's size and fingerprint and signed again (the builder holds files in memory).
 */
async function sourceFor(dir, packFile) {
  const small = path.join(dir, 'small.cicapack')
  await writePack(small, dir)
  const files = buildSource({ items: [{ meta: { id: 'someone.big', type: 'card', name: '大卡', version: '1.0.0', rating: 'all', fileName: 'someone.big-1.0.0.cicapack' }, bytes: await readFile(small) }], privateKeyPem: KEYS.privateKeyPem })
  const size = (await stat(packFile)).size
  const print = await hashOf(packFile)
  const header = JSON.parse(files.get('source.json'))
  const shard = JSON.parse(files.get(header.shards[0].file))
  shard[0].file = { ...shard[0].file, size, sha256: print }
  shard[0].review = { ...shard[0].review, fileSha256: print }
  const shardBytes = Buffer.from(JSON.stringify(shard))
  files.set(header.shards[0].file, shardBytes)
  header.shards[0].sha256 = sha256(shardBytes)
  const headerBytes = Buffer.from(JSON.stringify(header))
  files.set('source.json', headerBytes)
  files.set('source.json.sig', Buffer.from(signHeader(headerBytes, KEYS.privateKeyPem)))
  return { files, path: `files/${shard[0].file.tag}/${shard[0].file.name}`, size }
}

/** Serves the listing from memory and the pack from disk, as a stream. Counts the pack's requests. */
async function sourceServer(t, listing, packFile) {
  const state = { packHits: 0 }
  const server = http.createServer((req, res) => {
    const key = decodeURIComponent(new URL(req.url, 'http://x').pathname.slice(1))
    if (key === listing.path) {
      state.packHits++
      res.writeHead(200, { 'content-length': listing.size })
      return createReadStream(packFile).pipe(res)
    }
    const body = listing.files.get(key)
    res.writeHead(body ? 200 : 404)
    res.end(body)
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => new Promise(resolve => server.close(resolve)))
  state.base = `http://127.0.0.1:${server.address().port}`
  return state
}

async function tavern(t, base, workshop = {}) {
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'tavern-big-app-'))
  const app = createApp({ dataRoot, proxy: 'off', edition: 'release', workshop: { sources: [{ ...OFFICIAL, keys: [KEYS.publicKey], addresses: [{ name: 'a', base }] }], downloadRetryMs: 0, ...workshop } })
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
  await call('/api/workshop/refresh', { method: 'POST' })
  return { call, dataRoot }
}

test('a 120 MB 文件包 from an official source installs with memory flat: downloaded to disk, checked and unpacked from there, with progress', async t => {
  const dir = await scratch(t)
  const packFile = path.join(dir, 'big.cicapack')
  await writePack(packFile, dir, { filler: 120 * MB })
  const listing = await sourceFor(dir, packFile)
  assert.ok(listing.size > 120 * MB)
  const host = await sourceServer(t, listing, packFile)
  const { call, dataRoot } = await tavern(t, host.base)
  // Buffers' memory sampled while it installs: a 120 MB file read whole would show as much.
  // The baseline right before, after a collection (other files running beside this one leave garbage about): the
  // growth is what installing holds, not what was lying around. The old path, the file read whole, grew 320 MB here.
  collect()
  const base = process.memoryUsage().arrayBuffers
  let most = base
  const sampler = setInterval(() => {
    most = Math.max(most, process.memoryUsage().arrayBuffers)
  }, 5)
  const progress = []
  let polling = true
  const poll = (async () => {
    while (polling) {
      const { body } = await call('/api/workshop/downloads')
      if (body.downloads.length) progress.push(body.downloads[0])
      await new Promise(resolve => setTimeout(resolve, 20))
    }
  })()
  let done
  try {
    done = await call('/api/workshop/items/someone.big/install', { method: 'POST', body: {} })
  } finally {
    clearInterval(sampler)
    polling = false
    await poll
  }
  assert.equal(done.status, 200, JSON.stringify(done.body))
  const card = (await call('/api/cards')).body.find(one => one.id === done.body.installed[0].localId)
  assert.equal(card.name, '大卡')
  assert.ok(most - base < 80 * MB, `buffers grew by ${Math.round((most - base) / MB)} MB while a ${Math.round(listing.size / MB)} MB pack installed`)
  assert.ok(progress.some(one => one.received > 0 && one.total === listing.size), 'the page could show how far it had got')
  assert.deepEqual((await call('/api/workshop/downloads')).body.downloads, [], 'nothing left downloading')
  // Kept in the cache whole, nothing half-written beside it.
  const cache = path.join(dataRoot, 'workshop', 'cache', 'official', 'files')
  const names = await readdir(cache)
  assert.ok(names.some(name => name.endsWith('.cicapack')))
  assert.ok(!names.some(name => name.endsWith('.part')))
  assert.equal(host.packHits, 1)
})

test('not enough room on disk: refused before downloading, said with the sizes', async t => {
  const dir = await scratch(t)
  const packFile = path.join(dir, 'pack.cicapack')
  await writePack(packFile, dir)
  const listing = await sourceFor(dir, packFile)
  const host = await sourceServer(t, listing, packFile)
  const { call, dataRoot } = await tavern(t, host.base, { freeSpace: async () => 1000 })
  const refused = await call('/api/workshop/items/someone.big/install', { method: 'POST', body: {} })
  assert.equal(refused.status, 507)
  assert.match(refused.body.error, /存储空间不够：装「大卡」要大约 1 MB，现在只剩 1 MB/)
  assert.equal(host.packHits, 0, 'not downloaded')
  assert.equal(existsSync(path.join(dataRoot, 'workshop', 'cache', 'official', 'files')) ? (await readdir(path.join(dataRoot, 'workshop', 'cache', 'official', 'files'))).length : 0, 0)
  // Room enough: it installs.
  const roomy = await tavern(t, host.base, { freeSpace: async () => 10 * 1024 * MB })
  assert.equal((await roomy.call('/api/workshop/items/someone.big/install', { method: 'POST', body: {} })).status, 200)
})

test('a download that keeps failing: the install says so and leaves nothing half-written in the cache', async t => {
  const dir = await scratch(t)
  const packFile = path.join(dir, 'pack.cicapack')
  await writePack(packFile, dir, { filler: 2 * MB })
  const listing = await sourceFor(dir, packFile)
  let hits = 0
  const server = http.createServer((req, res) => {
    const key = decodeURIComponent(new URL(req.url, 'http://x').pathname.slice(1))
    if (key === listing.path) {
      hits++
      res.writeHead(200, { 'content-length': listing.size })
      res.write(Buffer.alloc(64 * 1024))
      return setTimeout(() => res.socket?.destroy(), 30)
    }
    const body = listing.files.get(key)
    res.writeHead(body ? 200 : 404)
    res.end(body)
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => new Promise(resolve => server.close(resolve)))
  const { call, dataRoot } = await tavern(t, `http://127.0.0.1:${server.address().port}`)
  const failed = await call('/api/workshop/items/someone.big/install', { method: 'POST', body: {} })
  assert.equal(failed.status, 502)
  assert.match(failed.body.error, /下载失败/)
  assert.equal(hits, 3)
  const cache = path.join(dataRoot, 'workshop', 'cache', 'official', 'files')
  assert.deepEqual(existsSync(cache) ? await readdir(cache) : [], [])
})

// ─── the reviewer's findings on e3e140a ──────────────────────────────────

/** A pack server whose pack answer sends `first` bytes, then waits for `release()` before the rest. */
async function pausingServer(t, listing, packFile, first) {
  const state = { packHits: 0, sent: false }
  let release
  state.paused = new Promise(resolve => {
    release = resolve
  })
  state.release = () => release()
  const server = http.createServer(async (req, res) => {
    const key = decodeURIComponent(new URL(req.url, 'http://x').pathname.slice(1))
    if (key === listing.path) {
      state.packHits++
      const bytes = await readFile(packFile)
      res.writeHead(200, { 'content-length': bytes.length })
      res.write(bytes.subarray(0, first))
      state.sent = true
      await state.paused
      return res.end(bytes.subarray(first))
    }
    const body = listing.files.get(key)
    res.writeHead(body ? 200 : 404)
    res.end(body)
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => {
    state.release()
    server.closeAllConnections?.()
    return new Promise(resolve => server.close(resolve))
  })
  state.base = `http://127.0.0.1:${server.address().port}`
  return state
}

const waitFor = async (check, ms = 10000) => {
  const until = Date.now() + ms
  while (!(await check())) {
    if (Date.now() > until) throw new Error('timed out')
    await new Promise(resolve => setTimeout(resolve, 20))
  }
}

test('the reviewer\'s M1 on e3e140a: a prune while a download is under way leaves its part file; the download finishes and installs', async t => {
  const dir = await scratch(t)
  const packFile = path.join(dir, 'pack.cicapack')
  await writePack(packFile, dir, { filler: 2 * MB })
  const listing = await sourceFor(dir, packFile)
  const host = await pausingServer(t, listing, packFile, MB)
  const { call, dataRoot } = await tavern(t, host.base)
  const cache = path.join(dataRoot, 'workshop', 'cache', 'official', 'files')
  const install = call('/api/workshop/items/someone.big/install', { method: 'POST', body: {} })
  await waitFor(async () => host.sent && (await readdir(cache).catch(() => [])).some(name => name.endsWith('.part')))
  // installed.json saved from elsewhere (已读 here): the cache pruned while the part file is being written.
  await call('/api/workshop/installed/someone.other/seen', { method: 'POST' })
  assert.ok((await readdir(cache)).some(name => name.endsWith('.part')), 'the part file is still there')
  host.release()
  const done = await install
  assert.equal(done.status, 200, JSON.stringify(done.body))
  assert.ok((await readdir(cache)).some(name => name.endsWith('.cicapack')))
})

test('part files: one left by an earlier run is gone at start; with no download running, one a day old is pruned and a newer one kept', async t => {
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'tavern-big-app-'))
  t.after(() => rm(dataRoot, { recursive: true, force: true, maxRetries: 5 }))
  const cache = path.join(dataRoot, 'workshop', 'cache', 'official', 'files')
  await mkdir(cache, { recursive: true })
  await writeFile(path.join(cache, `${'a'.repeat(64)}.cicapack.part`), 'left over')
  const app = createApp({ dataRoot, proxy: 'off', edition: 'release', workshop: { sources: [{ ...OFFICIAL, keys: [KEYS.publicKey], addresses: [{ name: 'a', base: 'http://127.0.0.1:9' }] }] } })
  const server = await app.listen({ port: 0 })
  t.after(async () => {
    app.network.stop()
    server.closeAllConnections?.()
    server.close()
  })
  await waitFor(async () => !existsSync(path.join(cache, `${'a'.repeat(64)}.cicapack.part`)))
  const old = path.join(cache, `${'b'.repeat(64)}.cicapack.part`)
  const fresh = path.join(cache, `${'c'.repeat(64)}.cicapack.part`)
  await writeFile(old, 'x')
  await writeFile(fresh, 'x')
  const dayAgo = (Date.now() - 25 * 3600 * 1000) / 1000
  await utimes(old, dayAgo, dayAgo)
  const url = `http://127.0.0.1:${server.address().port}`
  await fetch(`${url}/api/workshop/installed/x.y/seen`, { method: 'POST', headers: { 'x-agent-tavern': '1' } })
  assert.equal(existsSync(old), false)
  assert.equal(existsSync(fresh), true)
})

test('the reviewer\'s M2 on e3e140a: a server that drips is stopped as too slow; past its deadline a download stops', async t => {
  const dir = await scratch(t)
  const drip = http.createServer((req, res) => {
    res.writeHead(200, { 'content-length': MB })
    const timer = setInterval(() => res.write(Buffer.alloc(100)), 50)
    res.on('close', () => clearInterval(timer))
  })
  await new Promise(resolve => drip.listen(0, '127.0.0.1', resolve))
  t.after(() => {
    drip.closeAllConnections?.()
    return new Promise(resolve => drip.close(resolve))
  })
  const url = `http://127.0.0.1:${drip.address().port}/f`
  const dest = path.join(dir, 'x.cicapack')
  const started = Date.now()
  await assert.rejects(downloadTo([url], dest, { sha: 'a'.repeat(64), max: 10 * MB, retryMs: 0, minRate: 64 * 1024, rateWindowMs: 300 }), /下载太慢/)
  assert.ok(Date.now() - started < 5000)
  assert.deepEqual(await readdir(dir), [])
  await assert.rejects(downloadTo([url], dest, { sha: 'a'.repeat(64), max: 10 * MB, retryMs: 0, deadline: Date.now() + 200 }), error => error.code === 'deadline')
  assert.deepEqual(await readdir(dir), [])
})

test('the reviewer\'s M2 on e3e140a: 取消 stops a download that hangs, deletes what it wrote, and the next install goes ahead', async t => {
  const dir = await scratch(t)
  const packFile = path.join(dir, 'pack.cicapack')
  await writePack(packFile, dir, { filler: 2 * MB })
  const listing = await sourceFor(dir, packFile)
  const host = await pausingServer(t, listing, packFile, MB)
  const { call, dataRoot } = await tavern(t, host.base)
  const cache = path.join(dataRoot, 'workshop', 'cache', 'official', 'files')
  const install = call('/api/workshop/items/someone.big/install', { method: 'POST', body: {} })
  let download = null
  await waitFor(async () => {
    download = (await call('/api/workshop/downloads')).body.downloads[0]
    return download?.received > 0
  })
  assert.equal(download.itemId, 'someone.big')
  assert.match(download.id, /^[0-9a-f]{16}$/, 'its own id, not the item\'s')
  assert.equal((await call(`/api/workshop/downloads/${download.id}/cancel`, { method: 'POST' })).status, 200)
  const stopped = await install
  assert.equal(stopped.status, 409)
  assert.equal(stopped.body.cancelled, true)
  assert.match(stopped.body.error, /已取消下载/)
  assert.deepEqual((await readdir(cache).catch(() => [])).filter(name => name.endsWith('.part')), [])
  assert.equal((await call(`/api/workshop/downloads/${download.id}/cancel`, { method: 'POST' })).status, 404)
  // Not stuck behind it: the same install again, the server answering in full this time.
  host.release()
  const again = await call('/api/workshop/items/someone.big/install', { method: 'POST', body: {} })
  assert.equal(again.status, 200, JSON.stringify(again.body))
})

/** /f serves `files[version]` with ETag "v<version>"; If-Range honoured unless `ignoreIfRange`; `cut(n)` as fileServer. */
async function changingServer(t, files, { cut = () => null, ignoreIfRange = false, refuse = () => false } = {}) {
  const state = { requests: [], version: 0 }
  const server = http.createServer((req, res) => {
    const number = state.requests.push({ range: req.headers.range ?? null, ifRange: req.headers['if-range'] ?? null })
    const body = files[state.version]
    const etag = `"v${state.version}"`
    if (refuse(number)) {
      res.writeHead(416)
      return res.end()
    }
    const asked = /^bytes=(\d+)-$/.exec(req.headers.range ?? '')
    const honour = asked && (ignoreIfRange || !req.headers['if-range'] || req.headers['if-range'] === etag)
    const from = honour ? Number(asked[1]) : 0
    const part = body.subarray(from)
    res.writeHead(honour ? 206 : 200, { etag, 'accept-ranges': 'bytes', 'content-length': part.length, ...(honour ? { 'content-range': `bytes ${from}-${body.length - 1}/${body.length}` } : {}) })
    const stop = cut(number)
    if (stop === null) return res.end(part)
    res.write(part.subarray(0, stop))
    setTimeout(() => res.socket?.destroy(), 30)
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => new Promise(resolve => server.close(resolve)))
  state.url = `http://127.0.0.1:${server.address().port}/f`
  return state
}

const OTHER = Buffer.from(Array.from({ length: 3 * MB }, (_, i) => (i * 17 + 5) & 0xff))

test('the reviewer\'s 3 on e3e140a: the file changing between tries is never pieced together (If-Range), and a pieced file that does not hold is fetched again from the start', async t => {
  const dir = await scratch(t)
  const dest = path.join(dir, 'x.cicapack')
  // If-Range honoured: the changed file comes whole.
  const honest = await changingServer(t, [BODY, OTHER], { cut: n => (n === 1 ? MB : null) })
  const first = downloadTo([honest.url], dest, { sha: sha256(OTHER), max: 10 * MB, retryMs: 50 })
  await waitFor(() => honest.requests.length >= 1)
  honest.version = 1
  await first
  assert.equal((await readFile(dest)).equals(OTHER), true)
  assert.equal(honest.requests[1].ifRange, '"v0"')
  await rm(dest)
  // A server that ignores If-Range: the two halves do not hold; once more from the start, whole.
  const careless = await changingServer(t, [BODY, OTHER], { cut: n => (n === 1 ? MB : null), ignoreIfRange: true })
  const second = downloadTo([careless.url], dest, { sha: sha256(OTHER), max: 10 * MB, retryMs: 50 })
  await waitFor(() => careless.requests.length >= 1)
  careless.version = 1
  await second
  assert.equal((await readFile(dest)).equals(OTHER), true)
  assert.ok(careless.requests[1].range, 'the second asked for the rest')
  assert.equal(careless.requests.at(-1).range, null, 'the last asked for the whole file')
  await rm(dest)
  // A 416 for the rest: from the start.
  const refusing = await changingServer(t, [BODY], { cut: n => (n === 1 ? MB : null), refuse: n => n === 2 })
  await downloadTo([refusing.url], dest, { sha: sha256(BODY), max: 10 * MB, retryMs: 0 })
  assert.equal((await readFile(dest)).equals(BODY), true)
  assert.equal(refusing.requests[2].range, null)
})

test('the reviewer\'s 4 on e3e140a: no more than the listing\'s size is taken, said or not', async t => {
  const dir = await scratch(t)
  const dest = path.join(dir, 'x.cicapack')
  const server = await fileServer(t, BODY)
  await assert.rejects(downloadTo([server.url], dest, { sha: sha256(BODY), max: 10 * MB, size: MB, retryMs: 0 }), /文件比清单里写的大/)
  assert.deepEqual(await readdir(dir), [])
  // Sent without a length (chunked): cut off at the listing's size.
  const chunked = http.createServer((req, res) => {
    res.writeHead(200)
    res.end(BODY)
  })
  await new Promise(resolve => chunked.listen(0, '127.0.0.1', resolve))
  t.after(() => new Promise(resolve => chunked.close(resolve)))
  await assert.rejects(downloadTo([`http://127.0.0.1:${chunked.address().port}/f`], dest, { sha: sha256(BODY), max: 10 * MB, size: MB, retryMs: 0 }), /文件比清单里写的大/)
  assert.deepEqual(await readdir(dir), [])
})

/**
 * A zip written by hand, its entries as given: { name (string or bytes), data (as stored), method, size (said),
 * crc, utf8 }. For the zips no tool here would write.
 */
function handZip(entries) {
  const locals = []
  const centrals = []
  let offset = 0
  for (const entry of entries) {
    const name = Buffer.isBuffer(entry.name) ? entry.name : Buffer.from(entry.name)
    const flags = entry.utf8 === false ? 0 : 0x0800
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(flags, 6)
    local.writeUInt16LE(entry.method ?? 0, 8)
    local.writeUInt32LE(entry.crc >>> 0, 14)
    local.writeUInt32LE(entry.data.length, 18)
    local.writeUInt32LE(entry.size, 22)
    local.writeUInt16LE(name.length, 26)
    const central = Buffer.alloc(46)
    central.writeUInt32LE(0x02014b50, 0)
    central.writeUInt16LE(20, 4)
    central.writeUInt16LE(20, 6)
    central.writeUInt16LE(flags, 8)
    central.writeUInt16LE(entry.method ?? 0, 10)
    central.writeUInt32LE(entry.crc >>> 0, 16)
    central.writeUInt32LE(entry.data.length, 20)
    central.writeUInt32LE(entry.size, 24)
    central.writeUInt16LE(name.length, 28)
    central.writeUInt32LE(offset, 42)
    locals.push(local, name, entry.data)
    centrals.push(central, name)
    offset += 30 + name.length + entry.data.length
  }
  const dir = Buffer.concat(centrals)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(entries.length, 8)
  end.writeUInt16LE(entries.length, 10)
  end.writeUInt32LE(dir.length, 12)
  end.writeUInt32LE(offset, 16)
  return Buffer.concat([...locals, dir, end])
}

const stored = (name, data) => ({ name, data, size: data.length, crc: crc32(data) })
const filesList = entries => stored('files.json', Buffer.from(JSON.stringify({ format: 'cicatavern-pack-files', version: 1, files: entries.map(one => ({ path: one.name, size: one.size, sha256: one.sha })) })))

test('the reviewer\'s 10 on e3e140a: from disk, a 文件包 that unpacks too big, lies about a size, or names a file twice is refused', async t => {
  const dir = await scratch(t)
  const onDisk = async (name, bytes) => {
    const file = path.join(dir, name)
    await writeFile(file, bytes)
    return diskFile(file, bytes.length)
  }
  // Says it unpacks to 300 MB: refused from what it says, nothing inflated.
  const said = Buffer.alloc(16)
  const bomb = handZip([filesList([{ name: 'big.bin', size: 300 * MB, sha: 'a'.repeat(64) }]), { name: 'big.bin', data: deflateRawSync(said), method: 8, size: 300 * MB, crc: 0 }])
  await assert.rejects(checkCicapack(await onDisk('bomb.cicapack', bomb), MAX_PACK_FILE), /文件包解开后太大/)
  // Says 1 KB, unpacks to 8 MB: stopped once it passes what it said.
  const zeros = Buffer.alloc(8 * MB)
  const liar = handZip([filesList([{ name: 'small.bin', size: 1024, sha: sha256(zeros.subarray(0, 1024)) }]), { name: 'small.bin', data: deflateRawSync(zeros), method: 8, size: 1024, crc: crc32(zeros.subarray(0, 1024)) }])
  await assert.rejects(checkCicapack(await onDisk('liar.cicapack', liar), MAX_PACK_FILE), /small\.bin 对不上清单/)
  // The same name twice, listed once.
  const card = Buffer.from('card')
  const twice = handZip([filesList([{ name: 'card.png', size: card.length, sha: sha256(card) }]), stored('card.png', card), stored('card.png', card)])
  await assert.rejects(checkCicapack(await onDisk('twice.cicapack', twice), MAX_PACK_FILE), /清单没写的文件：card\.png/)
})

test('the reviewer\'s 5 on e3e140a: a name stored without the UTF-8 flag reads the same from disk as in memory (GBK)', async t => {
  const dir = await scratch(t)
  const gbk = Buffer.from([0xbf, 0xa8, 0x2e, 0x70, 0x6e, 0x67])
  const bytes = handZip([{ ...stored(gbk, Buffer.from('x')), utf8: false }])
  const file = path.join(dir, 'gbk.zip')
  await writeFile(file, bytes)
  const zip = await openZipFile(file)
  t.after(() => zip.close())
  assert.equal(zip.entries[0].name, zipEntries(bytes)[0].name)
  assert.notEqual(zip.entries[0].name, gbk.toString('latin1'))
})

// ─── the reviewer's findings on 9955ab3 ──────────────────────────────────

/** A raw server that answers with a status line, then drips one header byte every `every` ms, never finishing. */
async function headerDrip(t, { every = 100 } = {}) {
  const { createServer } = await import('node:net')
  const state = { connections: 0 }
  const server = createServer(socket => {
    state.connections++
    socket.on('error', () => {})
    socket.once('data', () => {
      socket.write('HTTP/1.1 200 OK\r\nX-Slow: ')
      const timer = setInterval(() => socket.write('a'), every)
      socket.on('close', () => clearInterval(timer))
    })
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => new Promise(resolve => {
    server.close(resolve)
    for (const socket of server.connections ?? []) socket.destroy()
  }))
  state.url = `http://127.0.0.1:${server.address().port}/f`
  return state
}

test('the reviewer\'s 1 on 9955ab3: a server that drips its headers is stopped by 取消, by the deadline, and by the headers timeout, a redirect included', async t => {
  const dir = await scratch(t)
  const dest = path.join(dir, 'x.cicapack')
  const drip = await headerDrip(t)
  // 取消 at 300 ms.
  const stop = new AbortController()
  setTimeout(() => stop.abort(), 300)
  let started = Date.now()
  await assert.rejects(downloadTo([drip.url], dest, { sha: 'a'.repeat(64), max: MB, retryMs: 0, signal: stop.signal }), error => error.code === 'cancelled')
  assert.ok(Date.now() - started < 3000, `stopped after ${Date.now() - started} ms`)
  // The deadline, 400 ms on, through a redirect to it.
  const redirect = http.createServer((req, res) => {
    res.writeHead(302, { location: drip.url })
    res.end()
  })
  await new Promise(resolve => redirect.listen(0, '127.0.0.1', resolve))
  t.after(() => new Promise(resolve => redirect.close(resolve)))
  started = Date.now()
  await assert.rejects(downloadTo([`http://127.0.0.1:${redirect.address().port}/f`], dest, { sha: 'a'.repeat(64), max: MB, retryMs: 0, deadline: Date.now() + 400 }), error => error.code === 'deadline')
  assert.ok(Date.now() - started < 3000, `stopped after ${Date.now() - started} ms`)
  // No headers within the time a request may wait: each try given up, then the download.
  started = Date.now()
  await assert.rejects(downloadTo([drip.url], dest, { sha: 'a'.repeat(64), max: MB, retryMs: 0, headersTimeoutMs: 300 }), /网络超时/)
  assert.ok(Date.now() - started < 5000)
  assert.deepEqual(await readdir(dir), [])
})

test('the reviewer\'s 2 on 9955ab3: a dip below the slowest rate keeps what came and the next try asks for the rest', async t => {
  const dir = await scratch(t)
  const requests = []
  const server = http.createServer((req, res) => {
    requests.push(req.headers.range ?? null)
    const asked = /^bytes=(\d+)-$/.exec(req.headers.range ?? '')
    const from = asked ? Number(asked[1]) : 0
    const part = BODY.subarray(from)
    res.writeHead(asked ? 206 : 200, { 'content-length': part.length, 'accept-ranges': 'bytes', ...(asked ? { 'content-range': `bytes ${from}-${BODY.length - 1}/${BODY.length}` } : {}) })
    if (asked) return res.end(part)
    // The first answer: half a megabyte at once, then a trickle.
    res.write(part.subarray(0, 512 * 1024))
    let at = 512 * 1024
    const timer = setInterval(() => {
      res.write(part.subarray(at, at + 50))
      at += 50
    }, 50)
    res.on('close', () => clearInterval(timer))
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => {
    server.closeAllConnections?.()
    return new Promise(resolve => server.close(resolve))
  })
  const dest = path.join(dir, 'x.cicapack')
  await downloadTo([`http://127.0.0.1:${server.address().port}/f`], dest, { sha: sha256(BODY), max: 10 * MB, retryMs: 0, minRate: 64 * 1024, rateWindowMs: 300 })
  assert.equal((await readFile(dest)).equals(BODY), true)
  assert.equal(requests.length, 2)
  assert.ok(Number(/\d+/.exec(requests[1])?.[0]) >= 512 * 1024, `the second asked for the rest: ${requests[1]}`)
})

test('the reviewer\'s low on 9955ab3: a listing that gives no size (0) is held to the most the file may weigh, not to nothing', async t => {
  const dir = await scratch(t)
  const server = await fileServer(t, BODY)
  const dest = path.join(dir, 'x.cicapack')
  await downloadTo([server.url], dest, { sha: sha256(BODY), max: 10 * MB, size: 0, retryMs: 0 })
  assert.equal((await readFile(dest)).equals(BODY), true)
})

/** As sourceFor, with a world book `someone.north` the big card needs (a dependency, installed first). */
async function sourceWithDep(dir, packFile) {
  const small = path.join(dir, 'small.cicapack')
  await writePack(small, dir)
  const book = { meta: { id: 'someone.north', type: 'worldbook', name: '北境设定', version: '1.0.0', rating: 'all', fileName: 'someone.north-1.0.0.json' }, bytes: Buffer.from(JSON.stringify({ name: '北境设定', entries: { 0: { uid: 0, key: ['北境'], content: '北境很冷。', comment: '地点' } } })) }
  const big = { meta: { id: 'someone.big', type: 'card', name: '大卡', version: '1.0.0', rating: 'all', fileName: 'someone.big-1.0.0.cicapack', requires: { items: [{ id: 'someone.north', version: '>=1.0.0' }] } }, bytes: await readFile(small) }
  const files = buildSource({ items: [big, book], privateKeyPem: KEYS.privateKeyPem })
  const size = (await stat(packFile)).size
  const print = await hashOf(packFile)
  const header = JSON.parse(files.get('source.json'))
  const at = header.shards.findIndex(shard => shard.file.startsWith('shards/cards'))
  const shard = JSON.parse(files.get(header.shards[at].file))
  shard[0].file = { ...shard[0].file, size, sha256: print }
  shard[0].review = { ...shard[0].review, fileSha256: print }
  const shardBytes = Buffer.from(JSON.stringify(shard))
  files.set(header.shards[at].file, shardBytes)
  header.shards[at].sha256 = sha256(shardBytes)
  const headerBytes = Buffer.from(JSON.stringify(header))
  files.set('source.json', headerBytes)
  files.set('source.json.sig', Buffer.from(signHeader(headerBytes, KEYS.privateKeyPem)))
  return { files, path: `files/${shard[0].file.tag}/${shard[0].file.name}`, size, bookSha: sha256(book.bytes) }
}

test('the reviewer\'s low on 9955ab3: what an install has fetched (a dependency, not yet in installed.json) and a day-old part file stay through a prune while it downloads', async t => {
  const dir = await scratch(t)
  const packFile = path.join(dir, 'pack.cicapack')
  await writePack(packFile, dir, { filler: 2 * MB })
  const listing = await sourceWithDep(dir, packFile)
  const host = await pausingServer(t, listing, packFile, MB)
  const { call, dataRoot } = await tavern(t, host.base)
  const cache = path.join(dataRoot, 'workshop', 'cache', 'official', 'files')
  const install = call('/api/workshop/items/someone.big/install', { method: 'POST', body: { ticket: 'page-ticket-1' } })
  await waitFor(async () => host.sent && (await readdir(cache).catch(() => [])).some(name => name.endsWith('.part')))
  // A part file a day old (no download of it under way): left too while any download runs.
  const old = path.join(cache, `${'d'.repeat(64)}.cicapack.part`)
  await writeFile(old, 'x')
  const dayAgo = (Date.now() - 25 * 3600 * 1000) / 1000
  await utimes(old, dayAgo, dayAgo)
  const download = (await call('/api/workshop/downloads')).body.downloads[0]
  assert.equal(download.ticket, 'page-ticket-1', 'the page finds it by its request')
  await call('/api/workshop/installed/someone.other/seen', { method: 'POST' })
  assert.ok(existsSync(path.join(cache, `${listing.bookSha}.json`)), 'the dependency fetched for this install is still there')
  assert.ok(existsSync(old), 'no part file pruned while a download runs')
  host.release()
  assert.equal((await install).status, 200)
  // Done: the old part file goes at the next prune.
  await call('/api/workshop/installed/someone.other/seen', { method: 'POST' })
  assert.equal(existsSync(old), false)
})

test('the reviewer\'s low on 9955ab3: without a GBK decoder (a phone\'s Node), a 文件包 with GBK file names is refused in words, on disk and in memory', async t => {
  const dir = await scratch(t)
  const gbk = Buffer.from([0xbf, 0xa8, 0x2e, 0x70, 0x6e, 0x67])
  const bytes = handZip([{ ...stored(gbk, Buffer.from('x')), utf8: false }])
  const file = path.join(dir, 'gbk.cicapack')
  await writeFile(file, bytes)
  const Real = globalThis.TextDecoder
  globalThis.TextDecoder = class extends Real {
    constructor(label, options) {
      if (String(label).toLowerCase() === 'gbk') throw new RangeError('no gbk')
      super(label, options)
    }
  }
  try {
    for (const input of [diskFile(file, bytes.length), bytes]) {
      await assert.rejects(checkCicapack(input, MAX_PACK_FILE), /文件名不是 UTF-8 编码，这台设备读不了/)
    }
  } finally {
    globalThis.TextDecoder = Real
  }
})

// ─── the reviewer's findings on ae609ac and e0a4c7f ──────────────────────

/** `run` with no GBK decoder (a phone's Node without full ICU). */
async function withoutGbk(run) {
  const Real = globalThis.TextDecoder
  globalThis.TextDecoder = class extends Real {
    constructor(label, options) {
      if (String(label).toLowerCase() === 'gbk') throw new RangeError('no gbk')
      super(label, options)
    }
  }
  try {
    return await run()
  } finally {
    globalThis.TextDecoder = Real
  }
}

test('the reviewer\'s M1 on ae609ac: without a GBK decoder a card zip and a backup are still read (the names garbled, as before); only a workshop 文件包 is refused', async t => {
  const dir = await scratch(t)
  const gbk = Buffer.from([0xbf, 0xa8, 0x2e, 0x70, 0x6e, 0x67])
  const bytes = handZip([{ ...stored(gbk, Buffer.from('x')), utf8: false }, stored('card.png', PNG)])
  const file = path.join(dir, 'zip-from-windows.zip')
  await writeFile(file, bytes)
  const { openZip } = await import('../server/card-bundle.mjs')
  await withoutGbk(async () => {
    // 导入 a card zip: read; its card found by its own (ASCII) name.
    const zip = openZip(bytes)
    assert.ok(zip)
    assert.equal(zipEntries(bytes).length, 2)
    // 备份 read from disk: read.
    const disk = await openZipFile(file)
    assert.equal(disk.entries.length, 2)
    assert.equal(disk.entries[1].name, 'card.png')
    await disk.close()
    // A workshop 文件包: refused, in words.
    await assert.rejects(checkCicapack(diskFile(file, bytes.length), MAX_PACK_FILE), /文件名不是 UTF-8 编码/)
    await assert.rejects(checkCicapack(bytes, MAX_PACK_FILE), /文件名不是 UTF-8 编码/)
  })
})

/** /f serves `body` with Range; each answer sends `burst` bytes at once, then a trickle until it is dropped as too slow. */
async function dippingServer(t, body, { burst, failAfterFirst = false }) {
  const state = { requests: [] }
  const server = http.createServer((req, res) => {
    state.requests.push(req.headers.range ?? null)
    if (failAfterFirst && state.requests.length > 1) {
      res.writeHead(503)
      return res.end()
    }
    const asked = /^bytes=(\d+)-$/.exec(req.headers.range ?? '')
    const from = asked ? Number(asked[1]) : 0
    const part = body.subarray(from)
    res.writeHead(asked ? 206 : 200, { 'content-length': part.length, 'accept-ranges': 'bytes', ...(asked ? { 'content-range': `bytes ${from}-${body.length - 1}/${body.length}` } : {}) })
    res.write(part.subarray(0, burst))
    if (part.length <= burst) return res.end()
    let at = burst
    const timer = setInterval(() => {
      res.write(part.subarray(at, at + 20))
      at += 20
    }, 50)
    res.on('close', () => clearInterval(timer))
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => {
    server.closeAllConnections?.()
    return new Promise(resolve => server.close(resolve))
  })
  state.url = `http://127.0.0.1:${server.address().port}/f`
  return state
}

test('the reviewer\'s M2 on ae609ac: tries that got somewhere do not run out the tries (four dips still finish); what came is kept for the next address', async t => {
  const dir = await scratch(t)
  const big = Buffer.from(Array.from({ length: 5 * MB }, (_, i) => (i * 13 + 7) & 0xff))
  const dips = await dippingServer(t, big, { burst: 1.2 * MB })
  const dest = path.join(dir, 'x.cicapack')
  await downloadTo([dips.url], dest, { sha: sha256(big), max: 10 * MB, size: big.length, retryMs: 0, minRate: 64 * 1024, rateWindowMs: 300 })
  assert.equal((await readFile(dest)).equals(big), true)
  assert.ok(dips.requests.length >= 5, `${dips.requests.length} tries`)
  await rm(dest)
  // The first address gives a part, then nothing but errors: the next one is asked for the rest.
  const first = await dippingServer(t, big, { burst: 1.2 * MB, failAfterFirst: true })
  const second = await fileServer(t, big)
  await downloadTo([first.url, second.url], dest, { sha: sha256(big), max: 10 * MB, size: big.length, retryMs: 0, minRate: 64 * 1024, rateWindowMs: 300 })
  assert.equal((await readFile(dest)).equals(big), true)
  assert.ok(Number(/\d+/.exec(second.requests[0].range ?? '')?.[0]) >= 1.2 * MB, `the next address asked for the rest: ${second.requests[0].range}`)
})

test('the reviewer\'s L1 on ae609ac: a listing with no size is weighed as the most such a file may be (the room asked for)', async t => {
  const dir = await scratch(t)
  const packFile = path.join(dir, 'pack.cicapack')
  await writePack(packFile, dir)
  const listing = await sourceFor(dir, packFile)
  // No size in the listing, signed again.
  const header = JSON.parse(listing.files.get('source.json'))
  const shard = JSON.parse(listing.files.get(header.shards[0].file))
  delete shard[0].file.size
  const shardBytes = Buffer.from(JSON.stringify(shard))
  listing.files.set(header.shards[0].file, shardBytes)
  header.shards[0].sha256 = sha256(shardBytes)
  const headerBytes = Buffer.from(JSON.stringify(header))
  listing.files.set('source.json', headerBytes)
  listing.files.set('source.json.sig', Buffer.from(signHeader(headerBytes, KEYS.privateKeyPem)))
  const host = await sourceServer(t, listing, packFile)
  // 1 GB free: enough for the file, not for the most it might be (500 MB × 2.5).
  const { call } = await tavern(t, host.base, { freeSpace: async () => 1024 * MB })
  const refused = await call('/api/workshop/items/someone.big/install', { method: 'POST', body: {} })
  assert.equal(refused.status, 507)
  assert.match(refused.body.error, /要大约 1250 MB/)
  const roomy = await tavern(t, host.base, { freeSpace: async () => 4096 * MB })
  assert.equal((await roomy.call('/api/workshop/items/someone.big/install', { method: 'POST', body: {} })).status, 200)
})

test('the reviewer\'s L5 on e0a4c7f: a small file that drips its headers or its body is given up within its limits, not held for good', async t => {
  const book = Buffer.from(JSON.stringify({ name: '北境设定', entries: { 0: { uid: 0, key: ['北境'], content: '冷。', comment: '地点' } } }))
  const files = buildSource({ items: [{ meta: { id: 'someone.north', type: 'worldbook', name: '北境设定', version: '1.0.0', rating: 'all', fileName: 'someone.north-1.0.0.json' }, bytes: book }], privateKeyPem: KEYS.privateKeyPem })
  const filePath = [...files.keys()].find(key => key.startsWith('files/'))
  let mode = 'headers'
  const server = http.createServer((req, res) => {
    const key = decodeURIComponent(new URL(req.url, 'http://x').pathname.slice(1))
    if (key !== filePath) {
      const body = files.get(key)
      res.writeHead(body ? 200 : 404)
      return res.end(body)
    }
    // Its headers never finish, or its body comes a byte at a time.
    if (mode === 'headers') {
      res.socket.write('HTTP/1.1 200 OK\r\nX-Slow: ')
      const timer = setInterval(() => res.socket.write('a'), 100)
      return res.socket.on('close', () => clearInterval(timer))
    }
    res.writeHead(200, { 'content-length': book.length })
    let at = 0
    const timer = setInterval(() => res.write(book.subarray(at, ++at)), 100)
    res.on('close', () => clearInterval(timer))
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => {
    server.closeAllConnections?.()
    return new Promise(resolve => server.close(resolve))
  })
  const { call } = await tavern(t, `http://127.0.0.1:${server.address().port}`, { smallLimits: { headersTimeoutMs: 400, totalMs: 1000 } })
  for (const which of ['headers', 'body']) {
    mode = which
    const started = Date.now()
    const failed = await call('/api/workshop/items/someone.north/install', { method: 'POST', body: {} })
    assert.equal(failed.status, 502, which)
    assert.ok(Date.now() - started < 5000, `${which}: given up after ${Date.now() - started} ms`)
  }
})

test('the reviewer\'s L4 on e0a4c7f: a plugin runs only when it says it is on, is not locked and is not held', async () => {
  const { pluginRunnable } = await import('../web/shared/plugin-state.js')
  assert.equal(pluginRunnable({ on: true }), true)
  assert.equal(pluginRunnable({}), false, 'no `on`: does not run')
  assert.equal(pluginRunnable({ on: true, locked: 'malicious' }), false)
  assert.equal(pluginRunnable({ on: true, held: 'adult' }), false)
  assert.equal(pluginRunnable(null), false)
})

test('the reviewer\'s M2-a on 6c9102d: a server that ignores Range and breaks off later each time runs out the tries; what is fetched for one file is held to three times its size', async t => {
  const dir = await scratch(t)
  const big = Buffer.from(Array.from({ length: 8 * MB }, (_, i) => (i * 7 + 3) & 0xff))
  let served = 0
  let requests = 0
  const server = http.createServer((req, res) => {
    requests++
    // Always from byte 0, whatever is asked; a little more each time, then cut.
    const upTo = Math.min(big.length, Math.round(requests * 1.1 * MB))
    res.writeHead(200, { 'content-length': big.length })
    // Written as it is taken (64 KB at a time, waiting when the client is not reading): `served` is what went out.
    ;(async () => {
      for (let at = 0; at < upTo && !res.destroyed; at += 64 * 1024) {
        const piece = big.subarray(at, Math.min(upTo, at + 64 * 1024))
        served += piece.length
        if (!res.write(piece)) await new Promise(resolve => { res.once('drain', resolve); res.once('close', resolve) })
      }
      setTimeout(() => res.socket?.destroy(), 30)
    })()
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => new Promise(resolve => server.close(resolve)))
  const url = `http://127.0.0.1:${server.address().port}/f`
  const dest = path.join(dir, 'x.cicapack')
  await assert.rejects(downloadTo([url], dest, { sha: sha256(big), max: 20 * MB, size: big.length, retryMs: 0 }))
  assert.equal(requests, 3, 'a start over is a try, however far it got')
  assert.ok(served <= 7 * MB, `${Math.round(served / MB)} MB served`)
  assert.deepEqual(await readdir(dir), [])
  // Many addresses that each start over: stopped at three times the file, not all of them followed to the end.
  served = 0
  requests = 0
  const five = Array.from({ length: 5 }, () => url)
  await assert.rejects(downloadTo(five, dest, { sha: sha256(big), max: 20 * MB, size: big.length, retryMs: 0 }), /好几倍/)
  assert.ok(served <= 3 * big.length + 3 * MB, `${Math.round(served / MB)} MB served for an 8 MB file`)
  assert.deepEqual(await readdir(dir), [])
})

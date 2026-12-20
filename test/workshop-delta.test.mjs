// 增量更新 (the user, 2026-12-19): an update of a 文件包 fetches only what the version kept here does not have, and what
// comes out is the listed file byte for byte; whenever that cannot be, the whole file is fetched as before.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import http from 'node:http'
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { createZipWriter } from '../server/backup-zip.mjs'
import { writeCardPng } from '../server/cards.mjs'
import { deltaTo } from '../server/workshop/delta.mjs'
import { newKeyPair, OFFICIAL, sha256 } from '../server/workshop/format.mjs'
import { rangesOf } from '../server/workshop/index.mjs'
import { buildSource } from '../scripts/workshop-source.mjs'

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64')
const KEYS = newKeyPair()
const KB = 1024
const MB = 1024 * KB
/** Bytes that do not compress and are the same every time for the same `seed`. */
function noise(seed, size) {
  const out = []
  for (let i = 0, left = size; left > 0; i++, left -= 64) out.push(createHash('sha512').update(`${seed}:${i}`).digest().subarray(0, Math.min(64, left)))
  return Buffer.concat(out)
}
/** A 文件包 with these pictures ({ name: seed }), 200 KB each, packed at `when`. */
async function pack(pictures, when, greeting = '你好。') {
  const parts = []
  const zip = createZipWriter(buffer => { parts.push(Buffer.from(buffer)) })
  const files = [
    ['card.png', writeCardPng(PNG, { spec: 'chara_card_v2', spec_version: '2.0', data: { name: '大卡', description: '大', first_mes: greeting, extensions: {} } })],
    ['cicatavern-pack.json', Buffer.from(JSON.stringify({ format: 'cicatavern-card-pack', version: 1 }))],
    ...Object.entries(pictures).map(([name, seed]) => [`images/${name}.bin`, noise(seed, 200 * KB)]),
  ]
  for (const [name, bytes] of files) await zip.addBuffer(name, bytes, when)
  await zip.addBuffer('files.json', Buffer.from(JSON.stringify({ format: 'cicatavern-pack-files', version: 1, files: files.map(([name, bytes]) => ({ path: name, size: bytes.length, sha256: sha256(bytes) })) })), when)
  await zip.finish()
  return Buffer.concat(parts)
}
const TWENTY = Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`p${i}`, `v1-${i}`]))
const OLD = await pack(TWENTY, new Date(2026, 10, 1, 8, 0, 0))
// Two pictures changed far apart, one gone, one new, one under another name; every file's date another.
const { p3: _gone, p7: moved, ...rest } = TWENTY
const NEW = await pack({ ...rest, p5: 'v2-5', p15: 'v2-15', renamed: moved, added: 'v2-new' }, new Date(2026, 11, 2, 9, 30, 0), '你又来了。')

/** Serves `state.files` ({ path: bytes }); Ranges unless `state.ranges` is off. Counts what went out, by request. */
async function host(t, files) {
  const state = { files, ranges: true, cut: null, sent: 0, asked: [], hold: false, waiting: [] }
  const server = http.createServer((req, res) => {
    const key = decodeURIComponent(new URL(req.url, 'http://x').pathname.slice(1))
    const body = state.files.get(key)
    if (!body) return res.writeHead(404).end()
    const big = key.endsWith('.cicapack')
    const range = state.ranges && /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? '')
    const from = range ? Number(range[1]) : 0
    const to = range && range[2] ? Number(range[2]) + 1 : body.length
    if (big) state.asked.push(req.headers.range ?? '')
    const part = body.subarray(from, to)
    res.writeHead(range ? 206 : 200, { 'content-length': part.length, ...(range ? { 'content-range': `bytes ${from}-${to - 1}/${body.length}` } : {}) })
    const stop = big ? state.cut?.(state.asked.length, part.length) ?? null : null
    if (big) state.sent += stop ?? part.length
    if (big && state.hold && state.asked.length > 1) {
      res.write(part.subarray(0, 10))
      return state.waiting.push(() => res.destroy())
    }
    if (stop === null) return res.end(part)
    res.write(part.subarray(0, stop))
    setTimeout(() => res.socket?.destroy(), 20)
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => { server.closeAllConnections?.(); server.close() })
  state.url = `http://127.0.0.1:${server.address().port}`
  return state
}
async function scratch(t) {
  const dir = await mkdtemp(path.join(tmpdir(), 'tavern-delta-'))
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5 }))
  return dir
}
async function by(t, { old = OLD, fresh = NEW, sha = sha256(fresh), ...more } = {}) {
  const dir = await scratch(t)
  const server = await host(t, new Map([['f.cicapack', fresh]]))
  Object.assign(server, more)
  await writeFile(path.join(dir, 'old'), old)
  const ranges = rangesOf([`${server.url}/f.cicapack`], { size: fresh.length, retryMs: 0 })
  t.after(() => ranges.close())
  const dest = path.join(dir, 'new')
  const done = await deltaTo(path.join(dir, 'old'), dest, { sha, size: fresh.length, ...ranges })
  return { done, server, made: await readFile(dest).catch(() => null), left: await readdir(dir) }
}

test('only what changed is fetched, and the file is the new one byte for byte (another date on every file, one renamed, one gone)', async t => {
  const { done, server, made, left } = await by(t)
  assert.equal(done, true)
  assert.ok(made.equals(NEW))
  // Two changed and one new of 200 KB, the card and the end: not the 4 MB.
  assert.ok(server.sent > 600 * KB && server.sent < 900 * KB, `${Math.round(server.sent / KB)} KB of ${Math.round(NEW.length / KB)}`)
  assert.deepEqual(left.sort(), ['new', 'old'])
})

test('a part cut off is taken up where it stopped', async t => {
  const { done, server, made } = await by(t, { cut: (n, length) => (n === 3 && length > 50 * KB ? 40 * KB : null) })
  assert.equal(done, true)
  assert.ok(made.equals(NEW))
  assert.ok(server.sent < 900 * KB, 'what had come was not fetched again')
})

test('given up, with nothing left behind, for the whole file to be fetched: no Ranges, an old file gone bad, most of it changed, another fingerprint, no zip, a zip made another way', async t => {
  const gives = async (why, options) => {
    const { done, made, left } = await by(t, options)
    assert.equal(done, false, why)
    assert.equal(made, null, why)
    assert.deepEqual(left, ['old'], why)
  }
  await gives('no Ranges', { ranges: false })
  // In a picture the new version has too (the eleventh): it would be copied.
  const bad = Buffer.from(OLD)
  bad[2100 * KB] ^= 1
  await gives('an old file with a byte turned', { old: bad })
  await gives('all changed', { old: await pack(Object.fromEntries(Object.keys(TWENTY).map(name => [name, `other-${name}`])), new Date(2026, 1, 1)) })
  await gives('another fingerprint', { sha: 'a'.repeat(64) })
  await gives('the old one is no zip', { old: noise('x', 2 * MB) })
  await gives('the new one is no zip', { fresh: noise('y', 2 * MB) })
  // Its headers are not what its directory says (another tool's zip): seen before anything is put together.
  const odd = Buffer.from(NEW)
  for (let at = odd.indexOf('PK\x03\x04', 0, 'latin1'); at >= 0; at = odd.indexOf('PK\x03\x04', at + 4, 'latin1')) odd[at + 4] = 10
  await gives('other headers', { fresh: odd })
})

/** An app with someone.big 1.0.0 (OLD) installed, its source then listing 1.1.0 (NEW). */
async function updated(t) {
  const listing = (version, bytes, serial, older) => buildSource({ serial, privateKeyPem: KEYS.privateKeyPem, items: [{ meta: { id: 'someone.big', type: 'card', name: '大卡', version, rating: 'all', fileName: `someone.big-${version}.cicapack` }, bytes, ...(older ? { older } : {}) }] })
  const server = await host(t, listing('1.0.0', OLD, 1))
  const dataRoot = await scratch(t)
  const app = createApp({ dataRoot, proxy: 'off', edition: 'release', workshop: { downloadRetryMs: 0, sources: [{ ...OFFICIAL, keys: [KEYS.publicKey], addresses: [{ name: 'a', base: server.url }] }] } })
  const listening = await app.listen({ port: 0 })
  t.after(() => {
    app.network.stop()
    listening.closeAllConnections?.()
    listening.close()
  })
  const call = async (pathname, method = 'GET', body) => {
    const res = await fetch(`http://127.0.0.1:${listening.address().port}${pathname}`, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: method === 'GET' ? undefined : JSON.stringify(body ?? {}) })
    return { status: res.status, body: await res.json() }
  }
  await call('/api/settings', 'PUT', { privacyNotice: 1 })
  await call('/api/workshop/agree', 'POST')
  await call('/api/workshop/refresh', 'POST')
  const installed = await call('/api/workshop/items/someone.big/install', 'POST')
  assert.equal(installed.status, 200, JSON.stringify(installed.body))
  assert.ok(server.sent >= OLD.length, 'the first time, whole')
  server.files = listing('1.1.0', NEW, 2, [{ version: '1.0.0', name: 'someone.big-1.0.0.cicapack', bytes: OLD }])
  await call('/api/workshop/refresh', 'POST')
  Object.assign(server, { sent: 0, asked: [] })
  const cached = async sha => readFile(path.join(dataRoot, 'workshop', 'cache', OFFICIAL.id, 'files', `${sha}.cicapack`)).catch(() => null)
  return { call, server, cached, dataRoot }
}

test('an update in the app: only the changed parts come, the list says so, the new version is in; back to the one before needs nothing fetched', async t => {
  const { call, server, cached } = await updated(t)
  const done = await call('/api/workshop/items/someone.big/update', 'POST')
  assert.equal(done.status, 200, JSON.stringify(done.body))
  assert.equal(done.body.installed.version, '1.1.0')
  assert.ok(server.sent < 900 * KB, `${Math.round(server.sent / KB)} KB`)
  assert.ok((await cached(sha256(NEW))).equals(NEW))
  const task = (await call('/api/workshop/downloads')).body.tasks.at(-1)
  assert.deepEqual([task.state, task.kind, task.partial.whole, task.partial.fetched < 900 * KB], ['done', 'update', NEW.length, true])
  server.asked = []
  assert.equal((await call('/api/workshop/items/someone.big/rollback', 'POST')).body.installed.version, '1.0.0')
  assert.deepEqual(server.asked, [])
})

test('an update where the server takes no Ranges, or the old file here went bad: the whole file, and it is in all the same', async t => {
  const plain = await updated(t)
  plain.server.ranges = false
  assert.equal((await plain.call('/api/workshop/items/someone.big/update', 'POST')).body.installed?.version, '1.1.0')
  assert.ok((await plain.cached(sha256(NEW))).equals(NEW))
  assert.equal('partial' in (await plain.call('/api/workshop/downloads')).body.tasks.at(-1), false)

  const broken = await updated(t)
  // In a picture the new version has too (the eleventh): it would be copied.
  const bad = Buffer.from(OLD)
  bad[2100 * KB] ^= 1
  await writeFile(path.join(broken.dataRoot, 'workshop', 'cache', OFFICIAL.id, 'files', `${sha256(OLD)}.cicapack`), bad)
  assert.equal((await broken.call('/api/workshop/items/someone.big/update', 'POST')).body.installed?.version, '1.1.0')
  assert.equal('partial' in (await broken.call('/api/workshop/downloads')).body.tasks.at(-1), false)
  assert.ok((await broken.cached(sha256(NEW))).equals(NEW))
})

test('取消 while the parts come: stopped, nothing left half-written, the version installed stays, and the next try goes through', async t => {
  const { call, server, dataRoot } = await updated(t)
  server.hold = true
  const update = call('/api/workshop/items/someone.big/update', 'POST', { ticket: 'a'.repeat(16) })
  for (const end = Date.now() + 20000; !((await call('/api/workshop/downloads')).body.tasks.at(-1)?.part?.whole && server.waiting.length); await new Promise(resolve => setTimeout(resolve, 20))) assert.ok(Date.now() < end, 'the parts are being fetched')
  assert.equal((await call(`/api/workshop/downloads/tasks/${'a'.repeat(16)}/cancel`, 'POST')).status, 200)
  assert.equal((await update).body.cancelled, true)
  assert.deepEqual((await readdir(path.join(dataRoot, 'workshop', 'cache', OFFICIAL.id, 'files'))).filter(name => name.endsWith('.part')), [])
  assert.equal((await call('/api/workshop/installed')).body.items[0].version, '1.0.0')
  server.hold = false
  assert.equal((await call('/api/workshop/items/someone.big/update', 'POST')).body.installed?.version, '1.1.0')
})

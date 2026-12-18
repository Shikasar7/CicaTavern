// The lists' small avatars (server/avatar-thumb.mjs): a card's own file was sent whole to be drawn 38 pixels wide
// (247 MB on one open, the user's screenshot of 2026-12-16).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { access, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { deflateSync, inflateSync } from 'node:zlib'
import { createApp } from '../server/http.mjs'
import { createAvatarThumbs, shrinkPng } from '../server/avatar-thumb.mjs'
import { pngChunk, readPngText, writeCardPng } from '../server/cards.mjs'

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

/** A PNG from its rows of samples, the rows filtered each in the next of the five ways. */
function pngOf(width, height, { color, depth = 8, interlaced = false, sample, extra = [] }) {
  const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[color]
  const step = channels * depth / 8
  const head = Buffer.alloc(13)
  head.writeUInt32BE(width, 0)
  head.writeUInt32BE(height, 4)
  Object.assign(head, { 8: depth, 9: color, 12: interlaced ? 1 : 0 })
  const raw = []
  let before = Buffer.alloc(width * step)
  for (let y = 0; y < height; y++) {
    const row = Buffer.from(Array.from({ length: width }, (_, x) => sample(x, y).flatMap(v => (depth === 16 ? [v, 77] : [v]))).flat())
    const kind = y % 5
    raw.push(Buffer.from([kind]), Buffer.from(row.map((v, i) => {
      const a = i < step ? 0 : row[i - step]
      const b = before[i]
      const c = i < step ? 0 : before[i - step]
      const p = a + b - c
      const near = [a, b, c].reduce((best, n) => (Math.abs(p - n) < Math.abs(p - best) ? n : best))
      return v - [0, a, b, (a + b) >> 1, near][kind]
    })))
    before = row
  }
  const data = deflateSync(Buffer.concat(raw))
  return Buffer.concat([SIGNATURE, pngChunk('IHDR', head), ...extra, pngChunk('IDAT', data.subarray(0, 50)), pngChunk('IDAT', data.subarray(50)), pngChunk('IEND', Buffer.alloc(0))])
}

/** One made by shrinkPng back to pixels: size and a reader. */
function read(png) {
  const width = png.readUInt32BE(16)
  const height = png.readUInt32BE(20)
  const step = png[25] === 2 ? 3 : 4
  const parts = []
  for (let at = 8; at < png.length; at += 12 + png.readUInt32BE(at)) if (png.toString('latin1', at + 4, at + 8) === 'IDAT') parts.push(png.subarray(at + 8, at + 8 + png.readUInt32BE(at)))
  const raw = inflateSync(Buffer.concat(parts))
  const stride = width * step
  const out = Buffer.alloc(stride * height)
  for (let y = 0; y < height; y++) for (let i = 0; i < stride; i++) {
    assert.equal(raw[y * (stride + 1)], 4)
    const a = i < step ? 0 : out[y * stride + i - step]
    const b = y ? out[(y - 1) * stride + i] : 0
    const c = y && i >= step ? out[(y - 1) * stride + i - step] : 0
    const p = a + b - c
    out[y * stride + i] = raw[y * (stride + 1) + 1 + i] + [a, b, c].reduce((best, n) => (Math.abs(p - n) < Math.abs(p - best) ? n : best))
  }
  return { width, height, step, at: (x, y) => [...out.subarray(y * stride + x * step, y * stride + x * step + step)] }
}

// Left half one colour, right half another, so an average inside a half is exact.
const halves = (left, right) => x => (x < 100 ? left : right)

test('a picture is made smaller, in every way a PNG writes its colours and rows', async () => {
  const red = [200, 30, 10]
  const blue = [5, 60, 250]
  const kinds = [
    { color: 2, sample: halves(red, blue), want: [red, blue] },
    { color: 2, depth: 16, sample: halves(red, blue), want: [red, blue] },
    { color: 6, sample: halves([...red, 255], [...blue, 255]), want: [red, blue] },
    { color: 6, sample: halves([...red, 255], [...blue, 128]), want: [[...red, 255], [...blue, 128]] },
    { color: 0, sample: halves([40], [220]), want: [[40, 40, 40], [220, 220, 220]] },
    { color: 4, sample: halves([40, 255], [220, 0]), want: [[40, 40, 40, 255], [0, 0, 0, 0]] },
    { color: 3, sample: halves([0], [1]), extra: [pngChunk('PLTE', Buffer.from([...red, ...blue]))], want: [red, blue] },
  ]
  for (const { want, ...kind } of kinds) {
    const small = read(await shrinkPng(pngOf(200, 300, kind), { side: 20 }))
    assert.deepEqual([small.width, small.height, small.step], [20, 30, want[0].length])
    assert.deepEqual([small.at(0, 0), small.at(19, 29), small.at(9, 15)], [want[0], want[1], want[0]], JSON.stringify({ color: kind.color, depth: kind.depth }))
  }
  // Rows that differ everywhere: each small pixel the average of its ten by ten.
  const noise = (x, y) => [(x * 7 + y * 13) % 256, (x * y) % 256, (x * 31) ^ (y & 255) & 255].map(v => v & 255)
  const small = read(await shrinkPng(pngOf(200, 300, { color: 2, sample: noise }), { side: 20 }))
  for (const [x, y] of [[0, 0], [7, 11], [19, 29]]) {
    const sum = [0, 0, 0]
    for (let j = 0; j < 10; j++) for (let i = 0; i < 10; i++) noise(x * 10 + i, y * 10 + j).forEach((v, c) => { sum[c] += v })
    assert.deepEqual(small.at(x, y), sum.map(v => Math.round(v / 100)))
  }
})

test('one that is small already, or written in a way not read here, is left to be sent as it is', async () => {
  const sample = () => [1, 2, 3]
  assert.equal(await shrinkPng(pngOf(20, 400, { color: 2, sample }), { side: 20 }), null)
  assert.equal(await shrinkPng(pngOf(200, 200, { color: 2, sample, interlaced: true }), { side: 20 }), null)
  assert.equal(await shrinkPng(pngOf(200, 200, { color: 2, sample, extra: [pngChunk('tRNS', Buffer.alloc(6))] }), { side: 20 }), null)
  assert.equal(await shrinkPng(Buffer.from('GIF89a, not a PNG at all')), null)
})

test('the list\'s avatar: small, kept, cached till the picture changes; the whole card file still there', async t => {
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'tavern-thumb-'))
  const app = createApp({ dataRoot, proxy: 'off', edition: 'release' })
  const server = await app.listen({ port: 0 })
  t.after(async () => {
    app.network.stop()
    server.closeAllConnections?.()
    server.close()
    await rm(dataRoot, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  })
  const base = `http://127.0.0.1:${server.address().port}`
  const send = (pathname, method, body) => fetch(`${base}${pathname}`, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: body && JSON.stringify(body) }).then(res => res.json())
  const listed = async () => (await (await fetch(`${base}/api/cards`)).json()).find(item => item.id === card.id)

  const raw = { spec: 'chara_card_v3', spec_version: '3.0', data: { name: '青禾', description: 'x'.repeat(400_000), first_mes: '你好' } }
  const picture = color => pngOf(300, 450, { color: 2, sample: () => color })
  const card = await send('/api/cards/import', 'POST', { filename: 'c.png', data: writeCardPng(picture([200, 30, 10]), raw).toString('base64') })
  const { avatarVersion } = await listed()
  assert.ok(avatarVersion)

  const url = `${base}/api/cards/${card.id}/avatar`
  // The picture to be shown: without the card's text (400 KB here, 11.6 MB in a card seen on a phone).
  const shown = await fetch(url)
  const shownPicture = Buffer.from(await shown.arrayBuffer())
  assert.ok(shownPicture.length < 10_000)
  assert.deepEqual([shownPicture.readUInt32BE(16), shownPicture.readUInt32BE(20), Object.keys(readPngText(shownPicture))], [300, 450, []])
  // Asked again with its tag: not sent again.
  assert.equal((await fetch(url, { headers: { 'if-none-match': shown.headers.get('etag') } })).status, 304)
  // ?whole=1: the card file itself, its own tag.
  const asFile = await fetch(`${url}?whole=1`)
  const whole = Buffer.from(await asFile.arrayBuffer())
  assert.ok(whole.length > 400_000 && readPngText(whole).chara, 'the card file as it is')
  assert.notEqual(asFile.headers.get('etag'), shown.headers.get('etag'))
  assert.equal((await fetch(`${url}?whole=1`, { headers: { 'if-none-match': shown.headers.get('etag') } })).status, 200)

  const first = await fetch(`${url}?thumb=1&v=${avatarVersion}`)
  assert.match(first.headers.get('cache-control'), /immutable/)
  const small = Buffer.from(await first.arrayBuffer())
  assert.ok(small.length < 10_000)
  assert.deepEqual([read(small).width, read(small).height, read(small).at(5, 5)], [128, 192, [200, 30, 10]])
  assert.equal(readPngText(small).chara, undefined)
  assert.deepEqual(await readFile(app.store.avatarThumbPath(card.id)), small, 'kept for next time')

  // Asked for without its version, or with an old one: not for good, but not sent again while it is the same.
  const loose = await fetch(`${url}?thumb=1&v=old`)
  assert.match(loose.headers.get('cache-control'), /no-cache/)
  assert.equal((await fetch(`${url}?thumb=1`, { headers: { 'if-none-match': loose.headers.get('etag') } })).status, 304)

  await send(`/api/cards/${card.id}/avatar`, 'PUT', { image: `data:image/png;base64,${picture([5, 60, 250]).toString('base64')}` })
  const next = await listed()
  assert.notEqual(next.avatarVersion, avatarVersion)
  assert.deepEqual(read(Buffer.from(await (await fetch(`${url}?thumb=1&v=${next.avatarVersion}`)).arrayBuffer())).at(5, 5), [5, 60, 250])

  // Where no copy is made (iOS): the picture as it is, without the card in it.
  const { png: plain, final } = await createAvatarThumbs(app.store, { slow: true }).get(card.id, 'another')
  assert.deepEqual([plain.readUInt32BE(16), Object.keys(readPngText(plain)), final], [300, [], false])

  await app.store.deleteCard(card.id)
  await assert.rejects(access(app.store.avatarThumbPath(card.id)))
  assert.equal((await fetch(`${url}?thumb=1`)).status, 404)
})

// iOS (plans/65): the phone's Node has no JIT and takes up to a second a picture; the app's shell (Swift) makes the
// copy in about 25 ms, asked through thumbs/want/. This plays the shell.
function fakeShell(store, { refuse = false, gate = async () => {} } = {}) {
  const want = path.join(path.dirname(store.avatarThumbPath('x')), 'want')
  let on = true
  const asked = []
  ;(async () => {
    while (on) {
      for (const name of await readdir(want).catch(() => [])) {
        if (name.startsWith('.')) continue
        const version = await readFile(path.join(want, name), 'latin1').catch(() => '')
        asked.push(`${name} ${version}`)
        await gate(asked.length)
        // The test may be over by now, its folder gone.
        if (!refuse) await writeFile(store.avatarThumbPath(name), await shrinkPng(await readFile(store.avatarPath(name)), { mark: version })).catch(() => {})
        await rm(path.join(want, name), { force: true }).catch(() => {})
      }
      await new Promise(resolve => setTimeout(resolve, 5))
    }
  })()
  return { asked, stop: () => { on = false } }
}

test('iOS: the shell makes the small copy; without it, or when it gives up, the picture as it is, asked for again later', async t => {
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'tavern-thumb-ios-'))
  // As on the phone: no WebAssembly, so no copies made by the server itself.
  const kept = globalThis.WebAssembly
  delete globalThis.WebAssembly
  let app
  try {
    app = createApp({ dataRoot, proxy: 'off', edition: 'release' })
  } finally {
    globalThis.WebAssembly = kept
  }
  const server = await app.listen({ port: 0 })
  const shells = []
  t.after(async () => {
    for (const shell of shells) shell.stop()
    app.network.stop()
    server.closeAllConnections?.()
    server.close()
    await rm(dataRoot, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  })
  const base = `http://127.0.0.1:${server.address().port}`
  const picture = color => pngOf(300, 450, { color: 2, sample: () => color })
  const card = await fetch(`${base}/api/cards/import`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' },
    body: JSON.stringify({ filename: 'c.png', data: writeCardPng(picture([200, 30, 10]), { spec: 'chara_card_v3', spec_version: '3.0', data: { name: '青禾', first_mes: '你好' } }).toString('base64') }),
  }).then(res => res.json())
  const version = (await (await fetch(`${base}/api/cards`)).json()).find(item => item.id === card.id).avatarVersion
  const url = `${base}/api/cards/${card.id}/avatar?thumb=1&v=${version}`
  const want = path.join(dataRoot, 'thumbs', 'want')

  // No shell (no want folder): the picture at once, not kept by the page for good.
  let res = await fetch(url)
  assert.deepEqual([res.headers.get('cache-control'), res.headers.get('etag')], ['private, no-cache', `"full-${version}"`])
  assert.equal(Buffer.from(await res.arrayBuffer()).readUInt32BE(16), 300)
  // The page asks again with that tag: not a 304, since a small copy may be there now.
  assert.equal((await fetch(url, { headers: { 'if-none-match': `"full-${version}"` } })).status, 200)

  // With the shell: its copy, cached for good like the computer's.
  await mkdir(want, { recursive: true })
  const shell = fakeShell(app.store)
  shells.push(shell)
  res = await fetch(url)
  assert.match(res.headers.get('cache-control'), /immutable/)
  const small = Buffer.from(await res.arrayBuffer())
  assert.deepEqual([read(small).width, read(small).height, read(small).at(5, 5)], [128, 192, [200, 30, 10]])
  assert.deepEqual(shell.asked, [`${card.id} ${version}`])
  assert.deepEqual(await readdir(want), [], 'nothing left asked for')
  // Next time from the kept copy, the shell not asked again.
  assert.equal((await fetch(url)).status, 200)
  assert.equal(shell.asked.length, 1)
  shell.stop()

  // A shell that gives up on a picture: sent whole, not asked for again in this run.
  const thumbs = createAvatarThumbs(app.store, { slow: true })
  const refusing = fakeShell(app.store, { refuse: true })
  shells.push(refusing)
  for (let i = 0; i < 2; i++) {
    const got = await thumbs.get(card.id, 'v2')
    assert.deepEqual([got.final, got.png.readUInt32BE(16)], [false, 300])
  }
  assert.deepEqual(refusing.asked, [`${card.id} v2`])
  refusing.stop()

  // A shell that never answers: waited for once, then no more in this run.
  const silent = createAvatarThumbs(app.store, { slow: true, shellWaitMs: 1500 })
  let since = Date.now()
  assert.equal((await silent.get(card.id, 'v3')).final, false)
  assert.ok(Date.now() - since >= 1500)
  await rm(path.join(want, card.id))
  since = Date.now()
  assert.equal((await silent.get(card.id, 'v4')).final, false)
  assert.ok(Date.now() - since < 1000, 'not waited for again')
  assert.deepEqual(await readdir(want), [])

  // A slow shell still working through a list: those it has not reached are sent whole, and it is asked again.
  const more = []
  for (const name of ['二', '三']) {
    more.push(await fetch(`${base}/api/cards/import`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' },
      body: JSON.stringify({ filename: 'c.png', data: writeCardPng(picture([5, 60, 250]), { spec: 'chara_card_v3', spec_version: '3.0', data: { name, first_mes: '你好' } }).toString('base64') }),
    }).then(res => res.json()))
  }
  // It makes the first at once and holds the others until let go: they are sent whole meanwhile.
  let letGo
  const held = new Promise(resolve => { letGo = resolve })
  const busy = fakeShell(app.store, { gate: count => (count > 1 ? held : undefined) })
  shells.push(busy)
  const patient = createAvatarThumbs(app.store, { slow: true, shellWaitMs: 1000 })
  const list = [card, ...more].map(item => item.id)
  assert.deepEqual((await Promise.all(list.map(id => patient.get(id, 'v5')))).map(got => got.final).sort(), [false, false, true])
  letGo()
  for (let i = 0; i < 200 && (await readdir(want)).length; i++) await new Promise(resolve => setTimeout(resolve, 25))
  assert.deepEqual((await Promise.all(list.map(id => patient.get(id, 'v5')))).map(got => got.final), [true, true, true], 'made meanwhile')
  assert.equal((await patient.get(card.id, 'v6')).final, true, 'and still asked')
  busy.stop()
})

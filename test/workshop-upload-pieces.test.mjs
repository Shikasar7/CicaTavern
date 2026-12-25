// A big upload goes up in pieces: one whose connection broke is sent again, the ones before it are not; what the backend
// refuses is said at once; a connection that stays gone ends the upload.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createBackend } from '../server/workshop/backend.mjs'

/** A backend taking pieces of 4 bytes; `answer(piece, how often it came)` is 'ok', 'drop', or a status. */
async function backendWith(t, answer, { bytes = 'aaaabbbbcc', wait = 0, timing = {} } = {}) {
  const sent = [], pieces = new Map(), seen = { now: 0, most: 0 }, told = []
  const server = http.createServer((req, res) => {
    const route = new URL(req.url, 'http://x').pathname
    const parts = []
    const piece = req.method === 'PUT'
    if (piece) seen.most = Math.max(seen.most, ++seen.now)
    req.on('data', part => parts.push(part)).on('end', async () => {
      if (piece && wait) await new Promise(resolve => setTimeout(resolve, wait))
      if (piece) seen.now--
      const json = (status, body) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)) }
      if (route === '/v1/uploads') return json(200, { upload: 'up', chunkSize: 4 })
      if (route.endsWith('/done')) return json(200, { upload: 'up' })
      const n = Number(route.split('/').at(-1))
      sent.push(n)
      const said = answer(n, sent.filter(one => one === n).length)
      if (said === 'drop') return req.socket.destroy()
      if (said === 'hang') return
      if (said !== 'ok') return json(said, { error: 'size', message: '不行' })
      pieces.set(n, Buffer.concat(parts).toString())
      json(200, { received: [...pieces.keys()] })
    })
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const root = await mkdtemp(path.join(tmpdir(), 'tavern-pieces-'))
  t.after(async () => { server.closeAllConnections?.(); server.close(); await rm(root, { recursive: true, force: true }) })
  const backend = createBackend({ root, addresses: async () => [`http://127.0.0.1:${server.address().port}/v1`], timing: { pause: 5, ...timing } })
  return { sent, pieces, seen, told, whole: () => [...pieces].sort((a, b) => a[0] - b[0]).map(one => one[1]).join(''), upload: () => backend.upload('big.cicapack', Buffer.from(bytes), 'x', { onProgress: now => told.push(now) }) }
}

test('a piece whose connection broke is sent again, and only that one', async t => {
  const { sent, whole, told, upload } = await backendWith(t, (n, times) => (n === 1 && times < 4 ? (times === 2 ? 500 : 'drop') : 'ok'))
  assert.equal(await upload(), 'up')
  assert.deepEqual([...sent].sort(), [0, 1, 1, 1, 1, 2])
  assert.equal(whole(), 'aaaabbbbcc')
  assert.ok(told.some(one => one.retrying === 1), 'said while it waits to be sent again')
  assert.deepEqual(told.at(-1), { sent: 10, retrying: 0 }, 'a piece sent twice counts once')
})

test('a refusal is said at once', async t => {
  const { sent, upload } = await backendWith(t, n => (n === 1 ? 413 : 'ok'), { bytes: 'x'.repeat(400) })
  await assert.rejects(upload(), { status: 413 })
  await new Promise(resolve => setTimeout(resolve, 100))
  assert.equal(sent.filter(n => n === 1).length, 1)
  assert.ok(sent.length < 20, `the rest is left: ${sent.length} of 100 sent`)
})

test('a connection that stays gone ends the upload', async t => {
  const { sent, upload } = await backendWith(t, () => 'drop')
  await assert.rejects(upload(), { code: 'network' })
  assert.ok(Math.max(...[0, 1, 2].map(n => sent.filter(one => one === n).length)) === 8)
})

test('four pieces go at once, each once, and never more', async t => {
  const text = Array.from({ length: 20 }, (_, n) => String(n).padStart(4, '0')).join('')
  const { sent, seen, whole, upload } = await backendWith(t, () => 'ok', { bytes: text, wait: 15 })
  await upload()
  assert.equal(seen.most, 4)
  assert.equal(sent.length, 20)
  assert.equal(whole(), text)
})

test('a line that carries only one at a time: fewer at once after each time-out, and it still gets there', async t => {
  const text = Array.from({ length: 12 }, (_, n) => String(n).padStart(4, '0')).join('')
  let open = 0
  const came = [], pieces = new Map()
  const server = http.createServer((req, res) => {
    const n = req.method === 'PUT' ? Number(req.url.split('/').at(-1)) : null
    if (n !== null) came.push(++open)
    res.on('close', () => { if (n !== null) open-- })
    const parts = []
    req.on('data', part => parts.push(part)).on('end', () => setTimeout(() => {
      // More than one on the line: none of them gets an answer in time.
      if (n !== null && open > 1) return
      if (n !== null) pieces.set(n, Buffer.concat(parts).toString())
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ upload: 'up', chunkSize: 4 }))
    }, 10))
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const root = await mkdtemp(path.join(tmpdir(), 'tavern-pieces-'))
  t.after(async () => { server.closeAllConnections?.(); server.close(); await rm(root, { recursive: true, force: true }) })
  const backend = createBackend({ root, addresses: async () => [`http://127.0.0.1:${server.address().port}/v1`], timing: { pause: 5, piece: 150 } })
  assert.equal(await backend.upload('big.cicapack', Buffer.from(text), 'x'), 'up')
  assert.equal(Array.from({ length: 12 }, (_, n) => pieces.get(n)).join(''), text)
  assert.equal(Math.max(...came), 4)
  assert.deepEqual(came.slice(-6), [1, 1, 1, 1, 1, 1], 'one at a time by the end')
})

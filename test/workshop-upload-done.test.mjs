// A finished upload's check (POST /v1/uploads/:id/done) waits as long as its file needs (doneTimeout), and a connection
// lost or a 409 "still checking" meanwhile is no failure: …/done is asked again until it answers or the time is up. The
// first 480 MiB on the live backend (2026-12-08) took 86 s there, where every call waited 30 s, and the first ask's
// connection was lost after 5 s though the backend went on.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createBackend, doneTimeout } from '../server/workshop/backend.mjs'

const MB = 1024 * 1024

test('how long …/done may take: 30 s and 30 s for each 100 MB, 10 minutes at most', () => {
  assert.equal(doneTimeout(0), 30_000)
  assert.equal(doneTimeout(MB), 60_000)
  assert.equal(doneTimeout(100 * MB), 60_000)
  assert.equal(doneTimeout(480 * MB), 180_000, 'what took 86 s has time to spare')
  assert.equal(doneTimeout(500 * MB), 180_000)
  assert.equal(doneTimeout(5000 * MB), 600_000)
})

/** A backend for one upload whose …/done answers as `answers` say, one per ask: 'drop', 'checking', 'hang' or 'ok'. */
async function backendWith(t, answers) {
  const asked = []
  const server = http.createServer((req, res) => {
    const route = new URL(req.url, 'http://x').pathname
    req.resume().on('end', () => {
      const json = (status, body) => {
        res.writeHead(status, { 'content-type': 'application/json' })
        res.end(JSON.stringify(body))
      }
      if (route === '/v1/uploads') return json(200, { upload: 'up_1', chunkSize: 4 * MB, chunks: 1 })
      if (route === '/v1/uploads/up_1/0') return json(200, { received: [0] })
      if (route !== '/v1/uploads/up_1/done') return json(404, { error: 'route', message: route })
      const answer = answers[Math.min(asked.length, answers.length - 1)]
      asked.push(answer)
      if (answer === 'drop') return req.socket.destroy()
      if (answer === 'hang') return
      if (answer === 'checking') return json(409, { error: 'upload-state', message: '上传正在校验' })
      return json(200, { upload: 'up_1', size: 3, sha256: 'x' })
    })
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => {
    server.closeAllConnections?.()
    server.close()
  })
  const root = await mkdtemp(path.join(tmpdir(), 'tavern-done-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  return { asked, url: `http://127.0.0.1:${server.address().port}/v1`, root }
}

test('the connection lost while the backend checks: asked again, and the upload is there', async t => {
  const { asked, url, root } = await backendWith(t, ['drop', 'ok'])
  const backend = createBackend({ root, addresses: async () => [url], timing: { done: () => 5000, pause: 50 } })
  const stages = []
  assert.equal(await backend.upload('big.cicapack', Buffer.from('abc'), 'x', { onStage: stage => stages.push(stage) }), 'up_1')
  assert.deepEqual(asked, ['drop', 'ok'])
  assert.deepEqual(stages, ['checking'], 'the page is told the backend checks')
})

test('the backend still checking (409): waited for, asked again, and the upload is there', async t => {
  const { asked, url, root } = await backendWith(t, ['checking', 'checking', 'ok'])
  const backend = createBackend({ root, addresses: async () => [url], timing: { done: () => 5000, pause: 50 } })
  assert.equal(await backend.upload('big.cicapack', Buffer.from('abc'), 'x'), 'up_1')
  assert.deepEqual(asked, ['checking', 'checking', 'ok'])
})

test('a check that never answers: given up once its time is up, saying so', async t => {
  const { asked, url, root } = await backendWith(t, ['hang'])
  const backend = createBackend({ root, addresses: async () => [url], timing: { done: () => 600, pause: 50 } })
  const started = Date.now()
  await assert.rejects(backend.upload('big.cicapack', Buffer.from('abc'), 'x'), error => error.code === 'network')
  assert.ok(Date.now() - started >= 550, 'waited its time')
  assert.ok(asked.length >= 1)
})

test('a refusal of another kind is said at once, not asked again', async t => {
  const asked = []
  const server = http.createServer((req, res) => {
    const route = new URL(req.url, 'http://x').pathname
    req.resume().on('end', () => {
      res.writeHead(route === '/v1/uploads/up_1/done' ? 400 : 200, { 'content-type': 'application/json' })
      if (route === '/v1/uploads/up_1/done') asked.push(route)
      res.end(JSON.stringify(route === '/v1/uploads' ? { upload: 'up_1', chunkSize: 4 * MB, chunks: 1 } : route === '/v1/uploads/up_1/done' ? { error: 'hash', message: '文件大小或 SHA-256 不匹配，上传已删除' } : {}))
    })
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => { server.closeAllConnections?.(); server.close() })
  const root = await mkdtemp(path.join(tmpdir(), 'tavern-done-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const backend = createBackend({ root, addresses: async () => [`http://127.0.0.1:${server.address().port}/v1`], timing: { done: () => 5000, pause: 50 } })
  await assert.rejects(backend.upload('big.cicapack', Buffer.from('abc'), 'x'), error => error.status === 400 && error.code === 'hash')
  assert.equal(asked.length, 1)
})

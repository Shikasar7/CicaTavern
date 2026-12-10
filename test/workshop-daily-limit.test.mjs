// A day's 投稿 used up (the user, 2026-12-08: the sixth plugin of the day refused as 「操作太频繁」): said as such, how
// long until more go (retryAfter), and that 只导出文件 still goes; the same from a backend that still says `rate`.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createBackend } from '../server/workshop/backend.mjs'

async function backendSaying(t, answer) {
  const server = http.createServer((req, res) => {
    req.resume().on('end', () => {
      const route = new URL(req.url, 'http://x').pathname
      const [status, body] = route === '/v1/submissions' ? answer : [429, { error: 'rate', message: '操作太频繁，请稍后再试', retryAfter: 30 }]
      res.writeHead(status, { 'content-type': 'application/json' })
      res.end(JSON.stringify(body))
    })
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => { server.closeAllConnections?.(); server.close() })
  const root = await mkdtemp(path.join(tmpdir(), 'tavern-daily-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  return createBackend({ root, addresses: async () => [`http://127.0.0.1:${server.address().port}/v1`] })
}

test('投稿 used up: how many a day, how long until more, and 只导出文件; a 429 for the page to offer the export', async t => {
  const backend = await backendSaying(t, [429, { error: 'daily-limit', message: '每个账号每天最多投 5 份', retryAfter: 7 * 3600 + 5, limit: 5 }])
  await assert.rejects(backend.submit('{}', 'sig', {}), error => {
    assert.equal(error.status, 429)
    assert.equal(error.message, '每个账号每天最多投 5 份：8 小时后可以再投，或者先「只导出文件」交给站长')
    return true
  })
  const soon = await backendSaying(t, [429, { error: 'daily-limit', message: '每个账号每天最多投 2 份', retryAfter: 125, limit: 2 }])
  await assert.rejects(soon.submit('{}', 'sig', {}), { message: '每个账号每天最多投 2 份：3 分钟后可以再投，或者先「只导出文件」交给站长' })
})

test('the backend before 2026-12-08 says `rate` for it: on 投稿 the same words; anywhere else still 操作太频繁', async t => {
  const backend = await backendSaying(t, [429, { error: 'rate', message: '操作太频繁，请稍后再试', retryAfter: 3 * 3600 }])
  await assert.rejects(backend.submit('{}', 'sig', {}), { message: '每个账号每天最多投 5 份：3 小时后可以再投，或者先「只导出文件」交给站长' })
  await assert.rejects(backend.submissions(), { message: '操作太频繁了：等一会儿再试' })
})

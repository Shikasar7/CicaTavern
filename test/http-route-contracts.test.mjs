// Exercise the public HTTP dispatcher; none of these calls needs a remote source or a model.
import test from 'node:test'
import assert from 'node:assert/strict'
import { instance } from './sync-helpers.mjs'

test('route contracts: sync errors retain their classification; wrong methods never fall through to another handler', async t => {
  const { call, ok } = await instance(t)
  const failure = await call('/api/sync/pair', { method: 'POST', body: { host: '127.0.0.1', port: 0, code: '123456' } })
  assert.equal(failure.status, 400)
  assert.ok(failure.body.error)
  assert.deepEqual(failure.body.syncFailure, { stage: 'input', reason: 'address', retryable: false })
  assert.deepEqual(await ok('/api/sync/pairing', { method: 'DELETE' }), { ok: true })
  for (const url of ['/api/sync/pair', '/api/workshop/agree', '/api/worldbooks/missing/copy']) {
    const result = await call(url)
    assert.equal(result.status, 404, url)
    assert.ok(result.body.error)
    assert.equal(result.body.syncFailure, undefined)
  }
})

test('route contracts: worldbook creation, global state, copy and deletion keep their response shapes', async t => {
  const { call, ok } = await instance(t)
  const first = await ok('/api/worldbooks', { method: 'POST', body: { name: 'Fixture' } })
  const path = '/api/worldbooks/' + first.id
  assert.deepEqual(await ok(path + '/global', { method: 'PUT', body: { global: true } }),
    { id: first.id, global: true, prefix: false })
  const copy = await ok(path + '/copy', { method: 'POST' })
  assert.notEqual(copy.id, first.id)
  const list = await ok('/api/worldbooks')
  assert.equal(list.find(book => book.id === first.id).global, true)
  assert.equal(list.find(book => book.id === copy.id).global, false)
  await ok(path, { method: 'DELETE' })
  assert.equal((await call(path)).status, 404)
  assert.equal((await ok('/api/worldbooks/' + copy.id)).id, copy.id)
})

test('route contracts: workshop and intervening frame storage remain local to each app', async t => {
  const a = await instance(t)
  const b = await instance(t)
  assert.ok(Object.hasOwn(await a.ok('/api/workshop'), 'creatorKit'))
  assert.deepEqual((await a.ok('/api/frame-storage/owner?owner=fixture')).data, {})
  assert.ok(Array.isArray((await a.ok('/api/workshop/trust-marks')).blocked))
  const path = '/api/workshop/hidden-submissions'
  const hidden = await a.ok(path, { method: 'POST', body: { key: 'one', answersSeen: ['answer', 'answer', 7] } })
  assert.deepEqual(hidden, { keys: ['one'], answersSeen: ['answer'] })
  assert.deepEqual(await a.ok(path), hidden)
  assert.deepEqual(await b.ok(path), { keys: [], answersSeen: [] })
})

import test from 'node:test'
import assert from 'node:assert/strict'
import { modelQueue } from '../web/model-queue.js'

function clock() {
  let time = 0
  const timers = new Map()
  const queue = modelQueue({
    now: () => time,
    later(fn, delay) { timers.set(fn, time + delay); return fn },
    clear: fn => timers.delete(fn),
  })
  const tick = ms => {
    time += ms
    for (const [fn, at] of timers) if (time >= at) { timers.delete(fn); fn() }
  }
  const sent = []
  const submit = (id, { owner = 'plugin:one', wait = true, check = () => {}, capture, result = () => id } = {}) => {
    const job = {
      owner, key: owner + ':' + id, controller: new AbortController(), queue: wait, check, capture,
      start() { sent.push([id, time]); return result() },
    }
    return queue.submit(job, code => Object.assign(Error(code), { code }))
  }
  return { ...queue, submit, sent, timers, tick, peek: () => queue.quota('plugin:one') }
}

test('13 batches: only 10 start, the 11th wakes at the oldest slot, later ones each at their own expiry', async () => {
  const { submit, tick, peek, timers, sent, quota } = clock()
  for (let n = 1; n <= 10; n++) {
    assert.equal(await submit(n, { wait: false }), n)
    tick(100)
  }
  assert.throws(() => submit(11, { wait: false }), { code: 'too-many' })
  const pending = [submit(11), submit(12), submit(13)]
  assert.deepEqual(peek(), { limit: 10, windowMs: 60000, concurrency: 2, inFlight: 0, queued: 3, remaining: 0, resetInMs: 59000, nextInMs: 59000 })
  assert.equal(timers.size, 1)
  assert.equal(quota('plugin:other').remaining, 10)
  await submit(99, { owner: 'plugin:other' })
  tick(58999)
  assert.equal(sent.length, 11)
  assert.equal(peek().nextInMs, 1)
  tick(1)
  assert.equal(await pending[0], 11)
  assert.equal(peek().queued, 2)
  tick(100)
  assert.equal(await pending[1], 12)
  tick(100)
  assert.equal(await pending[2], 13)
  assert.deepEqual(sent.slice(-3), [[11, 60000], [12, 60100], [13, 60200]])
  tick(60000)
  assert.equal(peek().remaining, 10)
  assert.equal(timers.size, 0)
})

test('FIFO across concurrent slots: pending cancellation, duplicate id and old fail-fast calls do not spend quota', async () => {
  const { submit, calls, sent, peek } = clock()
  const gates = Array.from({ length: 4 }, () => Promise.withResolvers())
  const jobs = gates.map((gate, i) => submit(i, { result: () => gate.promise }))
  const tail = submit(4)
  assert.equal(peek().nextInMs, null)
  assert.equal(peek().queued, 3)
  assert.equal(peek().inFlight, 2)
  assert.throws(() => submit(5, { wait:false }), { code:'busy' })
  assert.throws(() => submit(3), { code:'invalid' })
  calls.get('plugin:one:2').controller.abort()
  await assert.rejects(jobs[2], { code:'stopped' })
  calls.get('plugin:one:1').controller.abort()
  assert.equal(peek().inFlight, 2)
  assert.equal(peek().remaining, 8)
  gates[1].reject(Error('stream closed'))
  await assert.rejects(jobs[1], /stream closed/)
  assert.equal(peek().inFlight, 2)
  assert.equal(peek().queued, 1)
  gates[0].reject(Error('upstream failed'))
  await assert.rejects(jobs[0], /upstream failed/)
  assert.equal(await tail, 4)
  gates[3].resolve(3)
  assert.equal(await jobs[3], 3)
  assert.deepEqual(sent.map(([id]) => id), [0,1,3,4])
  assert.equal(peek().remaining, 6)
  assert.equal(calls.size, 0)
})

test('late target lookup cannot dispatch a canceled waiter or cancel a replacement with its id', async () => {
  const { submit, calls, sent, peek } = clock()
  const first = Promise.withResolvers()
  const second = Promise.withResolvers()
  const lookup = Promise.withResolvers()
  const pending = [submit(1, {result: () => first.promise}), submit(2, {result: () => second.promise})]
  const old = submit(3, {capture: () => lookup.promise})
  const next = submit(4, {capture: async () => {}})
  first.resolve(1)
  await pending[0]
  assert.equal(peek().nextInMs, null)
  assert.equal(sent.length, 2, 'the completed lookup may not overtake the head')
  calls.get('plugin:one:3').controller.abort()
  const replacement = submit(3)
  lookup.reject(Error('late error'))
  await assert.rejects(old, {code:'stopped'})
  second.resolve(2)
  await Promise.all([...pending, next, replacement])
  assert.deepEqual(sent.map(([id]) => id), [1, 2, 4, 3])
  assert.equal(peek().remaining, 6)
})

test('revalidate before dispatch and on lifecycle changes; an empty queue leaves no alarm', async () => {
  const { submit, calls, timers, tick, recheck, peek, sent } = clock()
  for (let n = 0; n < 10; n++) await submit(n)
  let allowed = true
  const check = () => { if (!allowed) throw Error('revoked') }
  const old = submit(10, { check })
  const gone = submit(11)
  allowed = false
  recheck()
  await assert.rejects(old, {code:'stopped'})
  calls.get('plugin:one:11').controller.abort()
  await assert.rejects(gone, {code:'stopped'})
  assert.equal(timers.size, 0)
  const expired = submit(12, { check })
  const last = submit(13)
  tick(60000)
  await assert.rejects(expired, /revoked/)
  assert.equal(await last, 13)
  assert.equal(sent.length, 11)
  assert.equal(peek().remaining, 9)
})

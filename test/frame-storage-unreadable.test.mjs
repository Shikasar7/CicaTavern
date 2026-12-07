// A frame's localStorage while its owner's record cannot be read for a moment (the synchronous read failed: the server
// busy, a phone's network not back): 2.9.1 never threw there; the release check on 7dbcef5 found every setItem threw
// QuotaExceededError (the room taken as 0) and a card script that saved as it started stopped. Now what it saves is kept
// in the page and sent behind; only going past the real limit throws.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

test('the record unreadable: the frame saves without throwing, and what it saved reaches the server once it answers', async t => {
  const kept = new Map()
  globalThis.localStorage = { getItem: key => kept.get(key) ?? null, setItem: (key, value) => kept.set(key, String(value)), removeItem: key => kept.delete(key) }
  globalThis.location ??= { origin: 'http://127.0.0.1:8791' }
  globalThis.getComputedStyle ??= () => ({ getPropertyValue: () => '' })
  globalThis.document ??= { documentElement: {}, createElement: () => ({ dataset: {}, style: {}, setAttribute() {}, getAttribute: () => null, removeAttribute() {}, addEventListener() {}, isConnected: true }), querySelectorAll: () => [] }
  const dir = await mkdtemp(path.join(tmpdir(), 'tavern-frame-unreadable-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const { createFrameStorage } = await import('../server/frame-storage.mjs')
  const server = createFrameStorage(dir)
  await server.change('card-a', [{ key: 'before', value: '早就存着的' }])
  const realFetch = globalThis.fetch
  const realXhr = globalThis.XMLHttpRequest
  t.after(() => { globalThis.fetch = realFetch; globalThis.XMLHttpRequest = realXhr })
  // The synchronous read (a frame being made) fails; the saves sent behind (fetch) get through.
  globalThis.XMLHttpRequest = class {
    open() {}
    send() { throw new Error('network down') }
  }
  globalThis.fetch = async (pathname, init = {}) => {
    const body = init.body ? JSON.parse(init.body) : null
    const value = pathname === '/api/frame-storage/change' ? await server.change(body.owner, body.changes) : null
    return { ok: value !== null, status: value ? 200 : 404, json: async () => value }
  }
  const { FRAME_OWNER_CHARS, frameStorageRoom, frameStorageSettled, storageAnswer, storedFrameStorage } = await import('../web/compat.js')
  const { frame, settle } = await import('./frame-vm.mjs')

  // Not read: nothing to show yet, but the room is not taken as none.
  assert.deepEqual(storedFrameStorage('card-a'), {})
  assert.equal(frameStorageRoom('card-a'), FRAME_OWNER_CHARS - 2, 'the whole room ({} counted as two)')
  const one = frame({ storage: storedFrameStorage('card-a'), storageRoom: frameStorageRoom('card-a') }, { answer: (op, args) => (op === 'storage' ? storageAnswer('card-a', args.key, args.value).answer : null) })
  assert.equal(one.eval("localStorage.setItem('score', '12'); localStorage.getItem('score')"), '12', 'saved as it starts, no throw')
  await settle(30)
  await frameStorageSettled()
  // Sent behind and kept beside what the server had (a change by key: nothing of its was lost for being unread here).
  assert.deepEqual((await server.one('card-a')).data, { before: '早就存着的', score: '12' })
  // Past the real limit still throws.
  assert.deepEqual(one.eval(`localStorage.setItem('big', 'x'.repeat(${FRAME_OWNER_CHARS + 1}))`), { threw: 'QuotaExceededError' })
})

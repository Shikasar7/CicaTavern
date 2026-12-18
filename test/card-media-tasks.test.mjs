import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createCardMedia, createRosterReader } from '../web/card-media.js'

function delayed() {
  const requests = []
  const api = (path, options) => new Promise(resolve => requests.push({ path, options, resolve }))
  return { requests, api }
}

test('card media: switching A → B → A drops old reads and old save responses, without replaying writes', async () => {
  const { requests, api } = delayed()
  const events = [], state = {}
  const media = createCardMedia({ state, api, notify: (id, value) => events.push([id, value.voice]) })
  const pending = [media.setCard('A'), media.save('A', { voice: 'old' }), media.setCard('B'), media.setCard('A')]
  for (const i of [3, 0, 2, 1]) requests[i].resolve({ voice: String(i) })
  await Promise.all(pending)
  assert.equal(state.cardMedia.voice, '3')
  assert.equal(requests.filter(r => r.options?.method === 'PUT').length, 1)
  assert.deepEqual(events, [])
  const earlier = media.refChanged('A')
  const saved = media.save('A', { voice: 'new' })
  requests[5].resolve({ voice: 'new' })
  requests[4].resolve({ voice: 'stale' })
  await Promise.all([earlier, saved])
  assert.deepEqual(events, [['A', 'new']])
  assert.equal(state.cardMedia.voice, 'new')
  const editOther = media.save('B', { voice: 'other' })
  assert.equal(requests[6].path, '/api/cards/B/media')
  requests[6].resolve({ voice: 'other' })
  await editOther
  assert.equal(events.length, 1)
  assert.equal(state.cardMedia.voice, 'new')
})

test('roster reads: share a load; a save supersedes it; late cleanup never drops the following load', async () => {
  const { requests, api } = delayed()
  const roster = new Map()
  const updates = []
  const reader = createRosterReader({ api, roster, accept: (id, rows) => {
    roster.set(id, rows)
    updates.push([id, rows])
  } })
  const old = [reader.load('A'), reader.load('A')]
  assert.equal(requests.length, 1)
  reader.saved('A', { roster: ['saved'] })
  const fresh = reader.load('A', true)
  requests[0].resolve({ roster: ['old'] })
  await Promise.all(old)
  const joined = reader.load('A')
  assert.equal(requests.length, 2)
  requests[1].resolve({ roster: ['new'] })
  await Promise.all([fresh, joined])
  await reader.load('A')
  assert.deepEqual(updates, [['A', ['saved']], ['A', ['new']]])
})

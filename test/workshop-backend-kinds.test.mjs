// The kinds the app lists (format.mjs TYPES) and those the workshop's backend takes: one added here and not there would be
// refused when it is handed in (主题 was, plans/42). Against the real backend, run here from its own repository; skipped without it.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { newKeyPair, OFFICIAL, TYPES } from '../server/workshop/format.mjs'
import { BACKEND_REPO, login, realBackend, tavern } from './support/workshop-backend.mjs'

const skip = BACKEND_REPO ? false : 'the backend is not here'

test('the backend takes every kind the app lists, and no other', { skip }, async () => {
  const { types } = await import(pathToFileURL(path.join(BACKEND_REPO, 'src', 'submissions.js')).href)
  assert.deepEqual([...types].sort(), [...TYPES].sort())
})

test('a 主题 handed in online, from 我的主题 to the review queue', { skip, timeout: 60000 }, async t => {
  const backend = await realBackend(t)
  const app = await tavern(t, { sources: [{ ...OFFICIAL, keys: [newKeyPair().publicKey], addresses: [] }], backendUrl: backend.url })
  await login(app, backend.env, 'writer@example.test', 'writer')
  const theme = await app.ok('/api/themes', { method: 'POST', body: { json: { format: 'cicatavern-theme', version: 1, name: '落霞', vn: { base: 'ink', box: { fill: '#241a16', ink: '#f7ecdc' } } } } })
  const info = { slug: 'dusk', name: '落霞', summary: '傍晚的颜色。', description: '', version: '1.0.0', rating: 'all', zone: 'sfw', ratingWhy: [], tags: [], language: 'zh', terms: { repost: false, remix: true, credit: true, source: '原创', basedOn: null }, changes: '', why: {} }
  await app.ok('/api/workshop/publish/submit', { method: 'POST', body: { type: 'theme', localId: theme.id, info, pledge: { ownWork: true } } })
  const queue = await (await fetch(`${backend.url}/review/queue`, { headers: { authorization: `Bearer ${backend.env.OWNER_TOKEN}` } })).json()
  assert.deepEqual(queue.submissions.map(one => [one.itemId, one.type, one.files[0].name]), [['writer.dusk', 'theme', 'writer.dusk-1.0.0.json']])
})

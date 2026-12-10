// 最近更新 (the user, 2026-12-08: something new up was not first): an item's updatedAt is when its version was passed,
// not when the listing was signed. Signed again, every item had the same time (the 5th listing: all six at
// 2026-12-08T04:52:38.859Z), and the order was nothing.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { writeCardPng } from '../server/cards.mjs'
import { newKeyPair } from '../server/workshop/format.mjs'
import { buildSource } from '../scripts/workshop-source.mjs'

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64')
const KEYS = newKeyPair()
const card = (id, version, times) => ({ meta: { id, type: 'card', name: id, version, rating: 'all', fileName: `${id}-${version}.png`, ...times }, bytes: writeCardPng(PNG, { spec: 'chara_card_v2', spec_version: '2.0', data: { name: id, description: '设定', first_mes: '你好。', extensions: {} } }) })
const listedOf = files => Object.fromEntries([...files].filter(([name]) => name.startsWith('shards/')).flatMap(([, bytes]) => JSON.parse(bytes.toString('utf8'))).map(item => [item.id, item]))

test('signed twice: an item not changed keeps its updatedAt; one from an items.json without it has its createdAt; a new version moves it', () => {
  const items = [
    card('someone.old', '1.0.0', { createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z' }),
    card('someone.before', '1.0.0', { createdAt: '2026-12-02T00:00:00.000Z' }),
  ]
  const first = listedOf(buildSource({ items, privateKeyPem: KEYS.privateKeyPem, serial: 1, now: new Date('2026-12-08T04:52:38.859Z') }))
  const second = listedOf(buildSource({ items, privateKeyPem: KEYS.privateKeyPem, serial: 2, now: new Date('2026-12-09T00:00:00.000Z') }))
  for (const listed of [first, second]) {
    assert.equal(listed['someone.old'].updatedAt, '2026-12-01T00:00:00.000Z', 'when it was passed, not when signed')
    assert.equal(listed['someone.before'].updatedAt, '2026-12-02T00:00:00.000Z', 'an items.json from before: its createdAt')
  }
  // 1.0.1 of the old one passed later (decide writes updatedAt): it moves up, its createdAt stays.
  const moved = listedOf(buildSource({ items: [card('someone.old', '1.0.1', { createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-09T08:00:00.000Z' }), items[1]], privateKeyPem: KEYS.privateKeyPem, serial: 3, now: new Date('2026-12-09T09:00:00.000Z') }))
  assert.deepEqual([moved['someone.old'].createdAt, moved['someone.old'].updatedAt], ['2026-12-01T00:00:00.000Z', '2026-12-09T08:00:00.000Z'])
})

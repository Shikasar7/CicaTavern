// 工坊 → 已安装 with many cards (the user, 2026-12-23: 「点击创意工坊里的各个按钮有点卡卡的，但是空包就不会」): a card's
// fingerprint is worked out once and kept while its file stays as it was, across starts too; one changed, replaced or
// deleted is never told by an old print.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createStore } from '../server/store.mjs'
import { createCardPrints } from '../server/workshop/card-prints.mjs'
import { cardPrint } from '../server/workshop/format.mjs'

async function world(t) {
  const root = await mkdtemp(path.join(tmpdir(), 'tavern-card-prints-'))
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 5 }))
  const store = createStore(root)
  let reads = 0
  const counted = { ...store, dirs: store.dirs, getCard: id => { reads++; return store.getCard(id) } }
  const file = path.join(root, 'card-prints.json')
  const save = async (id, more = {}) => {
    const card = { id, name: id, description: `${id}的故事`, importedAt: '2026-12-23T00:00:00.000Z', ...more }
    if (card.fileSha256) card.filePrint ??= cardPrint(card)
    await store.saveCard(card)
    return card
  }
  return { store, file, save, open: () => createCardPrints({ store: counted, file }), reads: () => { const n = reads; reads = 0; return n } }
}

test('a card is read once while its file stays, and again after any save', async t => {
  const { save, open, reads } = await world(t)
  const first = await save('one')
  const prints = open()
  assert.equal(await prints.print('one'), cardPrint(first))
  assert.equal(await prints.print('one'), cardPrint(first))
  assert.equal(reads(), 1)
  const second = await save('one', { description: '改过了' })
  assert.equal(await prints.print('one'), cardPrint(second))
  assert.equal(reads(), 1)
})

test('kept for the next start; a file of another form, or a broken one, is made anew', async t => {
  const { save, open, reads, file } = await world(t)
  const card = await save('one')
  const prints = open()
  await prints.print('one')
  await prints.keep()
  reads()
  assert.equal(await open().print('one'), cardPrint(card))
  assert.equal(reads(), 0)
  const other = JSON.parse(await readFile(file, 'utf8'))
  other.form = 0
  other.cards.one.print = 'wrong'
  await writeFile(file, JSON.stringify(other))
  assert.equal(await open().print('one'), cardPrint(card))
  await writeFile(file, '{ half')
  assert.equal(await open().print('one'), cardPrint(card))
  assert.equal(reads(), 2)
})

test('a deleted card is a 404, not its old print', async t => {
  const { store, save, open } = await world(t)
  await save('one')
  const prints = open()
  await prints.print('one')
  await store.deleteCard('one')
  await assert.rejects(() => prints.print('one'), error => error.status === 404)
  assert.deepEqual(await prints.unchanged(), [])
})

test('unchanged: imported from a file and as it was then', async t => {
  const { save, open, reads, store } = await world(t)
  const sha = 'a'.repeat(64)
  const card = await save('same', { fileSha256: sha })
  await save('made-here')
  await save('direct', { fileSha256: sha, direct: true })
  await save('edited', { fileSha256: sha, filePrint: 'as it was' })
  const prints = open()
  assert.deepEqual(await prints.unchanged(), [{ id: 'same', file: sha }])
  assert.equal(reads(), 4)
  assert.deepEqual(await prints.unchanged(), [{ id: 'same', file: sha }])
  assert.equal(reads(), 0)
  await store.saveCard({ ...card, description: '改过了' })
  assert.deepEqual(await prints.unchanged(), [])
})

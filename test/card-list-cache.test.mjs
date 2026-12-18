// The card list keeps each card's summary while its card.json stays the same file, so opening the list does not read
// every card whole again (user 2026-12-17: 新开 8791 加载列表有点慢); any change to the file is read again.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createStore } from '../server/store.mjs'
import { cardSummary } from '../server/cards.mjs'

async function storeIn(t) {
  const root = await mkdtemp(path.join(tmpdir(), 'tavern-card-list-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const store = createStore(root)
  await store.init()
  return store
}

const card = (id, name, importedAt, more = {}) => ({ id, name, importedAt, creatorNotes: '', firstMes: '', alternateGreetings: [], ...more })

test('the card list reads a card once, and again only when its file changed', async t => {
  const store = await storeIn(t)
  await store.saveCard(card('card1', '小雨', '2026-10-01T00:00:00.000Z'))
  await store.saveCard(card('card2', '阿晴', '2026-10-02T00:00:00.000Z', { workshopPending: true }))
  let reads = 0
  const counted = one => {
    reads++
    return cardSummary(one)
  }
  const first = await store.listCardSummaries(counted)
  assert.deepEqual(first.map(row => [row.id, row.summary.name, row.workshopPending]), [['card2', '阿晴', true], ['card1', '小雨', false]], 'newest first, as listCards')
  assert.equal(reads, 2)

  // What the caller adds to a summary stays out of the kept one.
  first[0].summary.avatarVersion = 99
  const again = await store.listCardSummaries(counted)
  assert.equal(reads, 2, 'nothing changed: nothing read')
  assert.equal(again[0].summary.avatarVersion, undefined)

  await store.saveCard(card('card1', '小雨改名', '2026-10-01T00:00:00.000Z'))
  assert.deepEqual((await store.listCardSummaries(counted)).map(row => row.summary.name), ['阿晴', '小雨改名'])
  assert.equal(reads, 3, 'only the saved card read again')

  // Written by something else than the store (a backup put back, sync): read again too.
  await writeFile(path.join(store.dirs.cards, 'card2', 'card.json'), JSON.stringify(card('card2', '阿晴二', '2026-10-02T00:00:00.000Z')))
  const rows = await store.listCardSummaries(counted)
  assert.deepEqual(rows.map(row => [row.summary.name, row.workshopPending]), [['阿晴二', false], ['小雨改名', false]])
  assert.equal(reads, 4)

  await store.deleteCard('card2')
  assert.deepEqual((await store.listCardSummaries(counted)).map(row => row.id), ['card1'])

  // A card made direct (the box's own chat) stays out, as in listCards.
  await store.saveCard(card('direct1', '直接聊', '2026-10-03T00:00:00.000Z', { direct: true }))
  assert.deepEqual((await store.listCardSummaries(counted)).map(row => row.id), ['card1'])
})

test('the card list: a summary that fails is said each time, a damaged file moved aside and left out', async t => {
  const store = await storeIn(t)
  await store.saveCard(card('card1', '小雨', '2026-10-01T00:00:00.000Z'))
  await store.saveCard(card('card2', '坏的', '2026-10-02T00:00:00.000Z'))
  const picky = one => {
    if (one.name === '坏的') throw new Error('no summary')
    return cardSummary(one)
  }
  for (let i = 0; i < 2; i++) {
    const rows = await store.listCardSummaries(picky)
    assert.deepEqual(rows.map(row => [row.id, row.error?.message ?? null]), [['card2', 'no summary'], ['card1', null]])
  }
  await writeFile(path.join(store.dirs.cards, 'card2', 'card.json'), '{"id": "card2", "name": "阿')
  assert.deepEqual((await store.listCardSummaries(picky)).map(row => row.id), ['card1'])
})

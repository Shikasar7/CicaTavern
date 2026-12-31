import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createNavigation } from '../web/navigation.js'
import { cardRows } from '../web/shared/card-sorting.js'

function controller() {
  const pending = [], retries = []
  const navigation = createNavigation({
    onPending: intent => pending.push(intent?.cardId ?? null),
    onRetry: (error, cardId, chatId) => retries.push([error.message, cardId, chatId]),
    mismatch: () => new Error('mismatch'),
  })
  return { navigation, pending, retries }
}

test('navigation: only the last ticket may commit and a cancellation invalidates pending reads', async () => {
  const { navigation, pending, retries } = controller()
  const { navigate, accept } = navigation
  let release, first
  const stale = navigate('a', '', async intent => {
    first = intent
    await new Promise(resolve => { release = resolve })
    throw new Error('late')
  })
  await navigate('b', '', async intent => {
    release()
    await stale
    assert.equal(accept(first, 'a'), false)
    assert.equal(navigation.pending, intent)
    assert.equal(accept(intent, 'b'), true)
    assert.equal(accept(intent, 'b'), false)
  })
  await navigate('a', '', intent => {
    navigation.cancel()
    assert.equal(intent.current(), false)
    assert.equal(accept(intent, 'a'), false)
  })
  assert.deepEqual(pending, ['a', 'b', null, 'a', null])
  assert.deepEqual(retries, [])
})

test('navigation: retry the original selection, not a discovered default, a write or a committed read', async () => {
  const { navigation, retries } = controller()
  const { navigate, accept } = navigation
  await navigate('a', '', intent => {
    intent.chatId = 'default'
    accept(intent, 'a', { id: 'default', cardId: 'a' }, { chatId: 'other' })
  })
  await navigate('a', 'one', intent => accept(intent, 'a', { id: 'one', cardId: 'b' }))
  await assert.rejects(navigate('a', '', () => { throw new Error('write') }, { retryable: false }), /write/)
  await assert.rejects(navigate('a', '', intent => {
    accept(intent, 'a')
    throw new Error('already committed')
  }), /already committed/)
  assert.deepEqual(retries, [['mismatch', 'a', ''], ['mismatch', 'a', 'one']])
  assert.equal(navigation.pending, null)
})

test('card rows: filtering only expands the visible projection; folding and order remain unchanged', () => {
  const cards = Object.freeze([
    { id: 'p', pinned: true, group: 'G' }, { id: 'g', group: 'G' },
    { id: 'h', group: 'H' }, { id: 'a', archived: true }, { id: 'l' },
  ].map(card => Object.freeze(card)))
  const foldedGroups = new Set(['G'])
  const options = Object.freeze({
    groupOrder: Object.freeze(['H', 'G']), compareGroups: (a, b) => a.localeCompare(b),
    foldedGroups, archiveOpen: false, direct: true, filtering: false, mode: 'manual',
  })
  const labels = rows => rows.map(row => row.card?.id ?? row.name ?? (row.archive ? 'archive' : row.kind))
  const before = cardRows(cards, options)
  assert.deepEqual(labels(before.rows), ['direct', 'p', 'l', 'H', 'h', 'G', 'archive'])
  const group = before.rows.find(row => row.name === 'G')
  assert.deepEqual(group.menuCards.map(card => card.id), ['p', 'g'])
  assert.ok(group.folded && group.draggable)
  const found = cardRows(cards, { ...options, filtering: true, include: card => card.id !== 'l' })
  assert.deepEqual(labels(found.rows), ['p', 'H', 'h', 'G', 'g', 'archive', 'a'])
  assert.equal(found.count, 4)
  assert.ok(found.rows.filter(row => row.name).every(row => row.draggable), 'the groups shown can be dragged among a search too')
  assert.ok(!found.rows.find(row => row.archive).draggable)
  assert.deepEqual([...foldedGroups], ['G'])
  assert.deepEqual(cardRows(cards, options), before)
})

// The optional LongMemory provider against the installed package: an in-memory store, no service; ingest, recall,
// the provideRecall adapter, and close. Nothing else of the SDK is called.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createLongMemoryProvider, createLongMemoryRecall, longMemoryPicks } from '../server/memory-longmemory.mjs'

test('longmemory: ingest and recall in memory; the answer becomes the recall seam\'s own picks', async t => {
  const provider = await createLongMemoryProvider()
  t.after(() => provider.close())
  await provider.ingest({ user_id: 'alice', text: 'I prefer TypeScript' })
  await provider.ingest({ user_id: 'alice', text: 'I live in Lisbon' })

  const result = await provider.recall({ text: 'What language?', mode: 'strict' })
  assert.ok(result && typeof result === 'object')
  const picks = longMemoryPicks(result)
  assert.ok(picks.some(pick => pick.text.includes('TypeScript')), JSON.stringify(picks))
  assert.ok(picks.every(pick => typeof pick.title === 'string' && pick.title && typeof pick.text === 'string'))
  assert.deepEqual(longMemoryPicks(null), [])
  assert.deepEqual(longMemoryPicks({ items: [] }), [])
})

test('longmemory: provideRecall reads ctx.input and the provider closes', async t => {
  const recall = await createLongMemoryRecall()
  t.after(() => recall.close())
  await recall.ingest({ user_id: 'alice', text: 'I prefer TypeScript' })

  const picks = await recall.provideRecall({ input: 'Which language do I prefer?' })
  assert.ok(Array.isArray(picks))
  assert.ok(picks.some(pick => pick.text.includes('TypeScript')), JSON.stringify(picks))
  assert.equal(await recall.provideRecall({ input: '   ' }), null)
  assert.equal(await recall.provideRecall({}), null)
})

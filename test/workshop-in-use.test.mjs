// What uses each thing about to go (工坊 → 已安装 → 批量卸载, server/workshop/in-use.mjs).
import assert from 'node:assert/strict'
import test from 'node:test'
import { createInUse } from '../server/workshop/in-use.mjs'

test('a card that cannot be read is left out, and what the others use is still said', async () => {
  const store = {
    chatHeads: async () => [{ trial: false, summary: { cardId: 'a', presetId: 'p', bookIds: ['b'] } }],
    listCardSummaries: async () => [
      { id: 'a', summary: { name: '甲', worldbookIds: ['b'] } },
      { id: 'old', summary: null, error: 'creatorNotes' },
    ],
    getSettings: async () => ({ cardPresets: { a: 'p', old: 'p' }, presetId: '', globalBookIds: [] }),
    getRegexSets: async () => [],
    getList: async () => ({ cards: {}, defaultId: '' }),
  }
  const [book, preset] = await createInUse({ store })([{ type: 'worldbook', localId: 'b' }, { type: 'preset', localId: 'p' }])
  assert.deepEqual([book.chats, book.cards, preset.chats, preset.cards], [1, ['甲'], 1, ['甲']])
})

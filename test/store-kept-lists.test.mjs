// Many cards, books and presets (the user, 2026-12-23: 「别的交互按钮、界面如果有可能导致卡顿的问题也帮我一并修复一下」):
// the windows that only need names and counts ask the store for those, and a file that did not change is not read again.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createStore } from '../server/store.mjs'

async function storeIn(t) {
  const root = await mkdtemp(path.join(tmpdir(), 'tavern-kept-lists-'))
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 5 }))
  return createStore(root)
}
const at = day => `2026-10-0${day}T00:00:00.000Z`
const counting = make => {
  const fn = value => { fn.made.push(value.id); return make(value) }
  fn.made = []
  return fn
}

test('books and presets: made once, again after a save, gone after a delete; the caller may add to a row', async t => {
  const store = await storeIn(t)
  for (const [kind, save, drop, list] of [['books', 'saveBook', 'deleteBook', 'listBookSummaries'], ['presets', 'savePreset', 'deletePreset', 'listPresetSummaries']]) {
    await store[save]({ id: 'one', name: '甲', importedAt: at(1), entries: [], prompts: [] })
    await store[save]({ id: 'two', name: '乙', importedAt: at(2), entries: [], prompts: [] })
    const make = counting(value => ({ id: value.id, name: value.name, importedAt: value.importedAt }))
    const rows = await store[list](make)
    assert.deepEqual(rows.map(row => row.id).sort(), ['one', 'two'], kind)
    rows[0].extra = true
    assert.equal((await store[list](make)).some(row => row.extra), false, kind)
    assert.equal(make.made.length, 2, kind)
    await store[save]({ id: 'one', name: '改名', importedAt: at(1), entries: [], prompts: [] })
    assert.equal((await store[list](make)).find(row => row.id === 'one').name, '改名', kind)
    assert.equal(make.made.length, 3, kind)
    await store[drop]('two')
    assert.deepEqual((await store[list](make)).map(row => row.id), ['one'], kind)
  }
})

test('a preset no summary can be made of is said each time and left out', async t => {
  const store = await storeIn(t)
  await store.savePreset({ id: 'good', name: '好', importedAt: at(1), prompts: [] })
  await store.savePreset({ id: 'bad', name: '坏', importedAt: at(2), prompts: [] })
  const make = value => { if (value.id === 'bad') throw new Error('no'); return { id: value.id, importedAt: value.importedAt } }
  for (let i = 0; i < 2; i++) {
    const said = []
    assert.deepEqual((await store.listPresetSummaries(make, (id, error) => said.push([id, error.message]))).map(row => row.id), ['good'])
    assert.deepEqual(said, [['bad', 'no']])
  }
})

test('two lists of the cards side by side do not undo each other; one kept of every card is there after the first', async t => {
  const store = await storeIn(t)
  await store.saveCard({ id: 'card1', name: '小雨', importedAt: at(1) })
  await store.saveCard({ id: 'card2', name: '阿晴', importedAt: at(2) })
  const [list, cast] = [counting(card => ({ id: card.id, long: true })), counting(card => ({ id: card.id }))]
  store.keepOfCards(cast)
  await store.listCardSummaries(list)
  assert.equal(cast.made.length, 2)
  await store.listCardSummaries(cast)
  await store.listCardSummaries(list)
  assert.deepEqual([list.made.length, cast.made.length], [2, 2])
  assert.deepEqual(await store.listCardNames(), [{ id: 'card2', name: '阿晴' }, { id: 'card1', name: '小雨' }])
})

test('changeCards reads and saves only the cards concerned; needCard says 404 as getCard does', async t => {
  const store = await storeIn(t)
  await store.saveCard({ id: 'card1', name: '小雨', group: '甲', importedAt: at(1) })
  await store.saveCard({ id: 'card2', name: '阿晴', importedAt: at(2) })
  const summary = card => ({ id: card.id, group: card.group ?? '' })
  const asked = []
  const saved = await store.changeCards(summary, row => row.group === '甲', card => { asked.push(card.id); card.group = '乙' })
  assert.deepEqual([asked, saved.map(card => card.id)], [['card1'], ['card1']])
  assert.equal((await store.getCard('card1')).group, '乙')
  await store.needCard('card1')
  await assert.rejects(() => store.needCard('gone'), error => error.status === 404)
  // Damaged: left out, as listCards leaves it.
  await writeFile(path.join(store.dirs.cards, 'card2', 'card.json'), '{ half')
  assert.deepEqual((await store.changeCards(summary, () => true, () => {})).map(card => card.id), ['card1'])
})

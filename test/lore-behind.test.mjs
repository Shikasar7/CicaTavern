// 世界书改了还没应用: a chat's prefix keeps the constant entries as they were until the player applies them; what the
// books have otherwise by now is said for as long as it is so (server/chats.mjs loreBehind).
import assert from 'node:assert/strict'
import test from 'node:test'
import { instance } from './sync-helpers.mjs'

const file = value => Buffer.from(JSON.stringify(value)).toString('base64')
const entry = (uid, comment, content, more = {}) => ({ uid, key: [], comment, content, constant: true, disable: false, position: 0, order: uid, ...more })

async function start(t, entries = [entry(1, '返现', '十倍返现。'), entry(2, '物价', '一碗面八文，今天是 {{random::晴::雨::雪}}。'), entry(3, '规则', '每轮都写变量。', { position: 4, depth: 0 }), entry(4, '桥', '桥塌了。', { constant: false, key: ['桥'] })]) {
  const a = await instance(t), { ok } = a
  await ok('/api/settings', { method: 'PUT', body: { privacyNotice: 1 } })
  const card = await ok('/api/cards/import', { method: 'POST', body: { filename: '布商.json', data: file({ spec: 'chara_card_v2', data: { name: '布商', first_mes: '门开了。' } }) } })
  const book = await ok('/api/worldbooks/import', { method: 'POST', body: { filename: '临安.json', data: file({ name: '临安', entries: Object.fromEntries(entries.map(one => [one.uid, one])) }) } })
  const mount = ids => ok(`/api/cards/${card.id}/worldbooks`, { method: 'PUT', body: { ids } })
  const chat = () => ok('/api/chats', { method: 'POST', body: { cardId: card.id } })
  return { a, ok, card, book, mount, chat, edit: list => ok(`/api/worldbooks/${book.id}`, { method: 'PUT', body: { entries: list } }), behind: async id => (await ok(`/api/chats/${id}/lore-behind`)).behind, apply: id => ok(`/api/chats/${id}/preset`, { method: 'POST', body: {} }) }
}

test('nothing is behind in a chat just begun, or after an edit that goes with each turn', async t => {
  const s = await start(t)
  await s.mount([s.book.id])
  const { id } = await s.chat()
  assert.equal(await s.behind(id), null)
  // A random macro comes out otherwise each time it is built: no change of the book's.
  await s.edit([{ uid: 3, content: '变量写两遍。' }, { uid: 4, content: '桥修好了。' }])
  assert.equal(await s.behind(id), null)
})

test('an entry changed, turned off, moved to its depth or new is said by name till it is applied', async t => {
  const s = await start(t)
  await s.mount([s.book.id])
  const { id } = await s.chat()
  await s.edit([{ uid: 1, content: '百倍返现。' }])
  assert.deepEqual(await s.behind(id), { added: [], changed: ['返现'], gone: [] })
  await s.edit([{ uid: 1, content: '十倍返现。' }])
  assert.equal(await s.behind(id), null, 'put back as it was')
  await s.edit([{ uid: 1, position: 4, depth: 0 }, { uid: 2, enabled: false }, { uid: 4, constant: true }])
  assert.deepEqual(await s.behind(id), { added: ['桥'], changed: [], gone: ['返现', '物价'] })
  await s.apply(id)
  assert.equal(await s.behind(id), null)
})

test('a book mounted or taken off later is said, in a chat from before it was kept too', async t => {
  const s = await start(t)
  const { id } = await s.chat()
  await s.mount([s.book.id])
  assert.deepEqual(await s.behind(id), { added: ['返现', '物价'], changed: [], gone: [] })
  // As an older app saved it: which books, not what was in them.
  const rel = `chats/${id}.json`, kept = await s.a.read(rel)
  assert.ok(kept.loreStamp, 'kept with the chat')
  delete kept.loreStamp
  await s.a.put(rel, kept)
  await s.edit([{ uid: 1, content: '百倍返现。' }])
  assert.deepEqual(await s.behind(id), { added: ['返现', '物价'], changed: [], gone: [] })
  await s.apply(id)
  await s.mount([])
  assert.deepEqual(await s.behind(id), { added: [], changed: [], gone: ['返现', '物价'] })
})

test('a chat package: the same books here are still its books, others are not said', async t => {
  const s = await start(t)
  await s.mount([s.book.id])
  const { id } = await s.chat()
  const pack = async (from, to) => {
    const bytes = Buffer.from(await (await fetch(`${from.a.base}/api/chats/${id}/package`, { headers: { 'x-agent-tavern': '1' } })).arrayBuffer()).toString('utf8')
    const header = JSON.parse(bytes.slice(bytes.indexOf('{')))
    return (await to.ok('/api/chats/import-package', { method: 'POST', body: { cardId: to.card.id, header } })).chat.id
  }
  const again = await pack(s, s)
  assert.equal(await s.behind(again), null)
  await s.edit([{ uid: 1, content: '百倍返现。' }])
  assert.deepEqual((await s.behind(again)).changed, ['返现'])
  const other = await start(t)
  await other.mount([other.book.id])
  assert.equal(await other.behind(await pack(s, other)), null)
})

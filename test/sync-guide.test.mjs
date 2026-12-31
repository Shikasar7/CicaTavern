// An old copy of the same story can exist on two devices before their first
// sync. "Save a copy" moves its companion, not just the main chat file.
import assert from 'node:assert/strict'
import test from 'node:test'
import { readFile, rename, utimes } from 'node:fs/promises'
import { createBackup } from '../server/backup.mjs'
import { pairedPair, instance, card, chat, nodes } from './sync-helpers.mjs'

test('copy a chat conflict with its real guide and edit only the copy', async t => {
  const { a, b, idOfA } = await pairedPair(t)
  const sync = () => b.ok('/api/sync/peers/' + idOfA + '/now', { method: 'POST' })
  const talk = 'guides/h1.json'
  const guide = side => ({ chatId: 'h1', model: 'chat', turns: [{ note: side }] })
  for (const [side, name] of [[a, 'from A'], [b, 'from B']]) {
    await side.put('cards/c1/card.json', card('c1', 'Lin'))
    const story = chat('h1', 'c1', nodes('hello', 'first'))
    story.title = name
    story.nodes.n1.text = name
    await side.app.store.saveChat(story)
    await side.put(talk, guide(name))
  }
  const diff = await sync()
  assert.equal(diff.conflicts, 1)
  const { done } = await b.ok('/api/sync/peers/' + idOfA + '/resolve', { method: 'POST', body: { key: 'chat:h1', action: 'copy' } })
  const copy = done.copied.split(':')[1]
  const peer = 'guides/' + copy + '.json'
  const before = await b.read(talk)
  const copyBefore = await b.read(peer)
  assert.deepEqual(before, guide('from B'))
  assert.equal(copyBefore.turns[0].note, 'from A')
  assert.equal(copyBefore.chatId, copy)
  assert.deepEqual(await a.read(peer), copyBefore)
  await b.ok('/api/chats/' + copy + '/guide/model', { method: 'PUT', body: { model: 'helper' } })
  const edited = await b.read(peer)
  const after = await b.read(talk)
  assert.deepEqual(after, before)
  assert.equal(edited.chatId, copy)
  assert.equal(edited.model, 'helper')
  assert.equal(edited.turns[0].note, 'from A')
  assert.equal((await sync()).conflicts, 0)
  assert.deepEqual(await a.read(peer), edited)
  assert.deepEqual(await a.read(talk), before)
  const quiet = await sync()
  assert.deepEqual([quiet.pushed, quiet.pulled, quiet.deleted, quiet.conflicts], [0, 0, 0, 0])
})

test('old copied guides keep the conversation named by the path, including through a backup', async t => {
  const a = await instance(t)
  const b = await instance(t)
  const original = { chatId: 'base', turns: [{ note: 'original' }] }
  const legacy = { chatId: 'base', turns: [{ note: 'older copy' }], future: { preserve: true } }
  await a.put('cards/c1/card.json', card('c1', 'Lin'))
  for (const id of ['base', 'other']) await a.put('chats/' + id + '.json', chat(id, 'c1', nodes('first', 'second')))
  await a.put('guides/base.json', original)
  await a.put('guides/other.json', legacy)
  const got = await a.ok('/api/chats/other/guide')
  assert.deepEqual(got.turns, legacy.turns)
  const zip = []
  await createBackup(a.app.store).exportTo(['cards', 'chats'], async chunk => { zip.push(Buffer.from(chunk)) })
  assert.deepEqual(await a.read('guides/other.json'), legacy, 'opening and backing up never rewrite local data')
  await b.put('talks.zip', Buffer.concat(zip))
  const backup = createBackup(b.app.store)
  backup.startImport(b.file('talks.zip'), { include: ['cards', 'chats'], conflict: 'replace' })
  while (backup.status().state === 'running') await new Promise(resolve => setTimeout(resolve, 10))
  assert.equal(backup.status().state, 'done')
  assert.deepEqual(backup.status().report.failed, [])
  assert.deepEqual(await b.read('guides/base.json'), original)
  assert.deepEqual(await b.read('guides/other.json'), { ...legacy, chatId: 'other' })
  await a.ok('/api/chats/other/guide/model', { method: 'PUT', body: { model: 'helper' } })
  assert.deepEqual(await a.read('guides/base.json'), original)
  const updated = await a.read('guides/other.json')
  assert.equal(updated.model, 'helper')
  assert.equal(updated.chatId, 'other')
  assert.deepEqual(updated.turns, legacy.turns)
  assert.deepEqual(updated.future, legacy.future)
})

test('a guide with no embedded ID is saved only under the chat that opened it', async t => {
  const a = await instance(t)
  await a.put('chats/old.json', chat('old', 'c1', nodes('first', 'second')))
  await a.put('guides/old.json', { turns: [{ note: 'mine' }] })
  await a.ok('/api/chats/old/guide/model', { method: 'PUT', body: { model: 'helper' } })
  assert.equal(await a.has('guides/undefined.json'), false)
  const corrected = await a.read('guides/old.json')
  assert.equal(corrected.chatId, 'old')
  assert.equal(corrected.model, 'helper')
  assert.deepEqual(corrected.turns, [{ note: 'mine' }])
})

test('a malformed local guide stays out of an export, its chat goes; a guide edit during streaming stops this snapshot', async t => {
  const a = await instance(t)
  await a.put('cards/c1/card.json', card('c1', 'Lin'))
  await a.put('chats/base.json', chat('base', 'c1', nodes('first', 'second')))
  const rel = 'guides/base.json'
  const backup = createBackup(a.app.store)
  await a.put(rel, { chatId: 'base', incomplete: true })
  assert.deepEqual((await backup.checkExport(['chats'])).left, [{ kind: 'guides', id: 'base', title: String((await a.read('chats/base.json')).title ?? ''), reason: 'unreadable' }])
  await a.put(rel, { chatId: 'base', turns: [] })
  let written = false
  await assert.rejects(backup.exportTo(['chats'], async () => {
    if (written) return
    written = true
    await a.ok('/api/chats/base/guide/model', { method: 'PUT', body: { model: 'helper' } })
  }), /有变动/)
  assert.equal((await a.read(rel)).model, 'helper')
})

test('sync cannot replace a guide whose answer is still on its way', { timeout: 20000 }, async t => {
  const { a, b, idOfA } = await pairedPair(t)
  const url = '/api/sync/peers/' + idOfA
  for (const [side, name] of [[a, 'A'], [b, 'B']]) {
    await side.put('cards/c1/card.json', card('c1', 'Lin'))
    await side.put('chats/h1.json', chat('h1', 'c1', nodes('hello', name)))
    await side.put('guides/h1.json', { chatId: 'h1', model: 'chat', turns: [{ note: name }] })
  }
  const diff = await b.ok(url + '/now', { method: 'POST' })
  assert.equal(diff.conflicts, 1)
  let arrived, release
  const request = new Promise(resolve => { arrived = resolve })
  const answer = new Promise(resolve => { release = resolve })
  t.mock.method(b.app.engine, 'askInContext', async () => { arrived(); return answer })
  await b.ok('/api/chats/h1/guide', { method: 'POST', body: { text: 'what next?' } })
  await request
  const pull = () => b.call(url + '/resolve', { method: 'POST', body: { key: 'chat:h1', action: 'replace', side: 'theirs' } })
  let refused
  try {
    refused = await pull()
  } finally {
    release({ text: 'my answer', model: 'local test' })
  }
  let result
  do {
    result = await b.ok('/api/chats/h1/guide')
  } while (result.job)
  assert.match(refused.body.error ?? '', /正在生成/)
  assert.equal(result.turns[0].note, 'B')
  assert.equal(result.turns.at(-1).assistant.text, 'my answer')
  assert.equal((await b.app.store.getChat('h1')).nodes.n1.text, 'B')
  // A deliberate second decision after the answer has finished is allowed.
  assert.equal((await pull()).status, 200)
  assert.equal((await b.read('guides/h1.json')).turns[0].note, 'A')
})

test('a same-size, same-time restore of guide and media is still a change on the other device', async t => {
  const { a, b, idOfA } = await pairedPair(t)
  const sync = () => b.ok('/api/sync/peers/' + idOfA + '/now', { method: 'POST' })
  const talk = 'guides/h1.json'
  const image = 'media/h1/picture.png'
  const put = async text => {
    for (const [name, data] of [[talk, { chatId: 'h1', turns: [{ note: text }] }], [image, text]]) {
      const temp = a.file(name + '.tmp')
      await a.put(name + '.tmp', data)
      await utimes(temp, 1700000000, 1700000000)
      await rename(temp, a.file(name))
    }
  }
  await a.put('cards/c1/card.json', card('c1', 'Lin'))
  await a.put('chats/h1.json', chat('h1', 'c1', nodes('first', 'second')))
  await put('original')
  await sync()
  assert.equal((await b.read(talk)).turns[0].note, 'original')
  assert.equal(await readFile(b.file(image), 'utf8'), 'original')
  await put('replaced')
  const changes = await sync()
  assert.deepEqual(changes.errors, [])
  assert.equal((await b.read(talk)).turns[0].note, 'replaced')
  assert.equal(await readFile(b.file(image), 'utf8'), 'replaced')
  const quiet = await sync()
  assert.deepEqual([quiet.pushed, quiet.pulled, quiet.deleted, quiet.conflicts], [0, 0, 0, 0])
})

// 多端同步 (server/sync/, plans/36): two instances in this process, A letting others connect and B paired with it.
// What one side changed goes over; chats both went on with become branches; a card both changed waits and is
// replaced, merged or saved as a copy as asked; deletions reach the other side into its 同步回收站 and come back from
// there; a sync that would delete many waits; 撤销这次 puts things back; what is not ticked and the keys stay; a pairing
// needs the code; what the other side sends is sealed; a file cut off midway goes on from where it stopped. What cannot
// be read, or is saved meanwhile, is never lost; what came from the workshop keeps its limits.
import assert from 'node:assert/strict'
import test from 'node:test'
import { cp, mkdir, mkdtemp, readFile, readdir, rm, utimes, writeFile } from 'node:fs/promises'
import { createHash, randomBytes } from 'node:crypto'
import http from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { frameStorageName } from '../server/frame-storage.mjs'
import { pairedPair, instance, legacyHub, card, chat, nodes, PNG } from './sync-helpers.mjs'
import { canonical, mergeChat, mergeParts, partHashes, partsOf, rebuild } from '../server/sync/parts.mjs'
import { call, createSyncServer, digitSeal, isPrivateAddress, newKeyPair, pairKey, pairSecret, postJson, seal, send, unseal, CHUNK, PROTO } from '../server/sync/channel.mjs'
import { createApplier, relBelongs } from '../server/sync/apply.mjs'
import { createItems, validKey } from '../server/sync/items.mjs'
import { createStore } from '../server/store.mjs'
import { newKeyPair as workshopKeys, OFFICIAL } from '../server/workshop/format.mjs'
import { buildSource } from '../scripts/workshop-source.mjs'

const now = (b, id) => b.ok(`/api/sync/peers/${id}/now`, { method: 'POST' })
const peerView = async (side, id) => (await side.ok('/api/sync')).peers.find(peer => peer.id === id)

// ─── Parts and merging ───────────────────────────────────────────────

test('a card merges field by field and entry by entry; both changing one field is a conflict', () => {
  const base = card('c', 'Lin', { book: { id: 'b', entries: [{ uid: 1, content: 'one' }, { uid: 2, content: 'two' }] }, tags: ['a'] })
  const baseHashes = partHashes(partsOf(base, 'card', { 'cards/c/avatar.png': 'h1' }), 'card')
  const mine = structuredClone(base)
  mine.description = 'mine'
  mine.book.entries[0].content = 'ONE'
  mine.tags.push('b')
  const theirs = structuredClone(base)
  theirs.personality = 'theirs'
  theirs.book.entries.push({ uid: 3, content: 'three' })
  theirs.tags.push('c')
  const merged = mergeParts({ base: baseHashes, mine: partsOf(mine, 'card', { 'cards/c/avatar.png': 'h1' }), theirs: partsOf(theirs, 'card', { 'cards/c/avatar.png': 'h2' }), kind: 'card' })
  assert.deepEqual(merged.conflicts, [])
  const { doc, files } = rebuild(merged.parts)
  assert.equal(doc.description, 'mine')
  assert.equal(doc.personality, 'theirs')
  assert.deepEqual(doc.book.entries.map(entry => entry.content), ['ONE', 'two', 'three'])
  assert.deepEqual(doc.tags, ['a', 'b', 'c'])
  assert.equal(files['cards/c/avatar.png'], 'h2')

  theirs.description = 'theirs too'
  const clash = mergeParts({ base: baseHashes, mine: partsOf(mine, 'card'), theirs: partsOf(theirs, 'card'), kind: 'card', picks: { '["k:description"]': 'theirs' } })
  assert.deepEqual(clash.conflicts, ['["k:description"]'])
  assert.equal(rebuild(clash.parts).doc.description, 'theirs too')
  // Greetings may repeat: kept as they are, not as a set.
  const greetings = card('g', 'G', { alternateGreetings: ['same', 'same'] })
  assert.deepEqual(rebuild(partsOf(greetings, 'card')).doc.alternateGreetings, ['same', 'same'])
})

test('two chats that went on become branches; a reply both edited keeps the other version beside it', () => {
  const base = chat('h', 'c', nodes('hi', 'yo'))
  const baseHashes = partHashes(partsOf(base, 'chat'), 'chat')
  const mine = structuredClone(base)
  mine.nodes.n1.sel = 'm2'
  mine.nodes.m2 = { id: 'm2', parent: 'n1', role: 'user', text: 'mine goes on', sel: null }
  mine.updatedAt = '2026-12-03T00:00:00.000Z'
  const theirs = structuredClone(base)
  theirs.nodes.n1.sel = 't2'
  theirs.nodes.t2 = { id: 't2', parent: 'n1', role: 'user', text: 'theirs goes on', sel: null }
  theirs.nodes.n1.text = 'yo (edited there)'
  mine.nodes.n1.text = 'yo (edited here)'
  theirs.updatedAt = '2026-12-02T00:00:00.000Z'
  const merged = mergeChat({ base: baseHashes, mine: { doc: mine, files: {} }, theirs: { doc: theirs, files: {} }, primary: 'mine' })
  assert.equal(merged.branches, true)
  assert.equal(merged.forked, 1)
  const kids = id => Object.values(merged.doc.nodes).filter(node => node.parent === id).map(node => node.id).sort()
  assert.deepEqual(kids('n1'), ['m2', 't2'])
  assert.equal(merged.doc.nodes.n1.text, 'yo (edited here)')
  const beside = Object.keys(merged.doc.nodes).find(id => !base.nodes[id] && !['m2', 't2'].includes(id))
  assert.equal(merged.doc.nodes[beside].text, 'yo (edited there)')
  assert.equal(merged.doc.nodes[beside].parent, 'n0')
  assert.equal(merged.doc.nodes.n1.sel, 'm2')
  assert.equal(merged.doc.updatedAt, '2026-12-03T00:00:00.000Z')
  // Merged again over its own result (the other device was never reached), the same nodes.
  const again = mergeChat({ base: baseHashes, mine: { doc: merged.doc, files: {} }, theirs: { doc: theirs, files: {} }, primary: 'mine' })
  assert.equal(canonical(Object.keys(merged.doc.nodes).sort()), canonical(['m2', 'n0', 'n1', 'root', 't2', beside].sort()))
  assert.equal(canonical(again.doc.nodes), canonical(merged.doc.nodes))
})

// ─── The channel ───────────────────────────────────────────────────

test('sealed calls: only the key opens them, a changed byte or another purpose is refused', () => {
  const a = newKeyPair()
  const b = newKeyPair()
  const left = pairSecret(a.privateKey, b.pub, 'p1')
  const right = pairSecret(b.privateKey, a.pub, 'p1')
  assert.deepEqual(left, right)
  const key = Buffer.from(pairKey(left), 'base64')
  const sealed = seal(key, 'dev|item', { hello: 1 }, Buffer.from('payload'))
  assert.equal(sealed.includes(Buffer.from('payload')), false)
  const opened = unseal(key, 'dev|item', sealed)
  assert.deepEqual(opened.header, { hello: 1 })
  assert.equal(opened.payload.toString(), 'payload')
  assert.throws(() => unseal(key, 'dev|commit', sealed))
  const broken = Buffer.from(sealed)
  broken[20] ^= 1
  assert.throws(() => unseal(key, 'dev|item', broken))
  assert.throws(() => unseal(Buffer.alloc(32, 1), 'dev|item', sealed))
  assert.equal(isPrivateAddress('192.168.1.20'), true)
  assert.equal(isPrivateAddress('::ffff:10.0.0.3'), true)
  assert.equal(isPrivateAddress('100.101.1.2'), true)
  assert.equal(isPrivateAddress('8.8.8.8'), false)
  assert.equal(isPrivateAddress('2001:db8::1'), false)
  assert.equal(relBelongs('card:c1', 'cards/c1/sprites/a.png'), true)
  assert.equal(relBelongs('card:c1', 'cards/c2/a.png'), false)
  assert.equal(relBelongs('card:c1', 'cards/c1/../../access.json'), false)
  assert.equal(relBelongs('chat:h1', 'media/h1/x.png'), true)
  assert.equal(validKey('file:access.json'), false)
  assert.equal(validKey('card:direct'), false)
})

test('pairing needs the code: a wrong one is refused and voids it; an unpaired device is turned away', async t => {
  const discoveryPort = 41000 + Math.floor(Math.random() * 8000)
  const a = await instance(t, { discoveryPort })
  const b = await instance(t, { discoveryPort })
  await a.ok('/api/sync/device', { method: 'PUT', body: { name: 'A', serve: true } })
  const port = a.app.sync.serverPort()
  // Not waiting for a pairing: refused before any code.
  assert.equal((await b.call('/api/sync/pair', { method: 'POST', body: { host: '127.0.0.1', port, code: '123456' } })).status, 409)
  const { code } = await a.ok('/api/sync/pairing', { method: 'POST' })
  const wrong = String((Number(code) + 1) % 1000000).padStart(6, '0')
  assert.equal((await b.call('/api/sync/pair', { method: 'POST', body: { host: '127.0.0.1', port, code: wrong } })).status, 403)
  // The right code no longer works: one wrong one voids it.
  assert.equal((await b.call('/api/sync/pair', { method: 'POST', body: { host: '127.0.0.1', port, code } })).status, 409)
  assert.equal((await a.ok('/api/sync')).peers.length, 0)
  // A call from a device A does not know.
  const stranger = { address: { host: '127.0.0.1', port }, me: 'stranger-device-1', key: Buffer.alloc(32, 7).toString('base64') }
  await assert.rejects(call(stranger, 'manifest', { kinds: ['cards'] }), error => error.status === 401)
})

// ─── Syncing ───────────────────────────────────────────────────────

test('first sync takes what each side has; one side changed goes over; nothing changed does nothing', async t => {
  const { a, b, idOfA } = await pairedPair(t)
  await a.put('cards/c1/card.json', card('c1', 'Lin'))
  await a.put('cards/c1/avatar.png', PNG)
  await a.put('chats/h1.json', chat('h1', 'c1', nodes('hello', 'yo')))
  await a.put('media/h1/pic.png', PNG)
  await b.put('worldbooks/w1.json', { id: 'w1', name: 'Book', entries: [{ uid: 1, keys: ['k'], content: 'lore' }], importedAt: '2026-12-01T00:00:00.000Z' })
  const first = await now(b, idOfA)
  assert.equal(first.pulled, 2)
  assert.equal(first.pushed, 1)
  assert.ok(await b.has('cards/c1/avatar.png'))
  assert.ok(await b.has('media/h1/pic.png'))
  assert.equal((await b.read('chats/h1.json')).nodes.n1.text, 'yo')
  assert.equal((await a.read('worldbooks/w1.json')).entries[0].content, 'lore')
  const again = await now(b, idOfA)
  assert.deepEqual([again.pulled, again.pushed, again.merged, again.conflicts], [0, 0, 0, 0])

  // Changed on B: goes to A.
  const edited = await b.read('cards/c1/card.json')
  await b.put('cards/c1/card.json', { ...edited, description: 'from B' })
  await b.put('cards/c1/sprites/smile.png', PNG)
  const pushed = await now(b, idOfA)
  assert.equal(pushed.pushed, 1)
  assert.equal((await a.read('cards/c1/card.json')).description, 'from B')
  assert.ok(await a.has('cards/c1/sprites/smile.png'))
  // Changed on A: comes to B.
  await a.put('chats/h1.json', chat('h1', 'c1', nodes('hello', 'yo', 'more on A'), { updatedAt: '2026-12-05T00:00:00.000Z' }))
  assert.equal((await now(b, idOfA)).pulled, 1)
  assert.equal((await b.read('chats/h1.json')).nodes.n2.text, 'more on A')
  // A's page heard of the change (the presence stream's news is sent through store.onChange).
  assert.equal((await peerView(b, idOfA)).lastError, null)
})

test('a chat both sides went on with becomes branches on both, without asking', async t => {
  const { a, b, idOfA } = await pairedPair(t)
  await a.put('cards/c1/card.json', card('c1', 'Lin'))
  await a.put('chats/h1.json', chat('h1', 'c1', nodes('hello', 'yo')))
  await now(b, idOfA)
  const onA = await a.read('chats/h1.json')
  onA.nodes.n1.sel = 'a2'
  onA.nodes.a2 = { id: 'a2', parent: 'n1', role: 'user', text: 'on A', sel: null, createdAt: '2026-12-02T00:00:00.000Z' }
  onA.updatedAt = '2026-12-02T00:00:00.000Z'
  await a.put('chats/h1.json', onA)
  const onB = await b.read('chats/h1.json')
  onB.nodes.n1.sel = 'b2'
  onB.nodes.b2 = { id: 'b2', parent: 'n1', role: 'user', text: 'on B', sel: null, createdAt: '2026-12-03T00:00:00.000Z' }
  onB.updatedAt = '2026-12-03T00:00:00.000Z'
  await b.put('chats/h1.json', onB)
  const done = await now(b, idOfA)
  assert.equal(done.merged, 1)
  assert.equal(done.conflicts, 0)
  for (const side of [a, b]) {
    const merged = await side.read('chats/h1.json')
    assert.ok(merged.nodes.a2 && merged.nodes.b2)
    // B's is newer: the reading place is B's.
    assert.equal(merged.nodes.n1.sel, 'b2')
  }
  assert.equal((await now(b, idOfA)).merged, 0)
})

test('a card both changed waits; 更新替换, 合并 (with a pick) and 另存一份 each do what they say', async t => {
  const { a, b, idOfA } = await pairedPair(t)
  await a.put('cards/c1/card.json', card('c1', 'Lin'))
  await a.put('cards/c1/avatar.png', PNG)
  await now(b, idOfA)
  const both = async (onA, onB) => {
    await a.put('cards/c1/card.json', { ...(await a.read('cards/c1/card.json')), ...onA })
    await b.put('cards/c1/card.json', { ...(await b.read('cards/c1/card.json')), ...onB })
    const done = await now(b, idOfA)
    assert.equal(done.conflicts, 1)
    const waiting = (await peerView(b, idOfA)).conflicts
    assert.equal(waiting.length, 1)
    assert.equal(waiting[0].key, 'card:c1')
    assert.equal(waiting[0].canMerge, true)
    return waiting[0]
  }

  // 更新替换 with A's version.
  await both({ description: 'A1' }, { description: 'B1' })
  await b.ok(`/api/sync/peers/${idOfA}/resolve`, { method: 'POST', body: { key: 'card:c1', action: 'replace', side: 'theirs' } })
  assert.equal((await b.read('cards/c1/card.json')).description, 'A1')
  assert.equal((await a.read('cards/c1/card.json')).description, 'A1')
  assert.equal((await peerView(b, idOfA)).conflicts.length, 0)

  // 合并: different fields come together, the one both changed as picked.
  await both({ description: 'A2', scenario: 'scene from A' }, { description: 'B2', personality: 'from B' })
  const detail = await b.ok(`/api/sync/peers/${idOfA}/conflict`, { method: 'POST', body: { key: 'card:c1' } })
  assert.deepEqual(detail.parts.map(part => part.key), ['["k:description"]'])
  assert.equal(detail.parts[0].name, '描述')
  assert.equal(detail.parts[0].mine, 'B2')
  assert.equal(detail.parts[0].theirs, 'A2')
  await b.ok(`/api/sync/peers/${idOfA}/resolve`, { method: 'POST', body: { key: 'card:c1', action: 'merge', side: 'mine', picks: { '["k:description"]': 'theirs' } } })
  for (const side of [a, b]) {
    const merged = await side.read('cards/c1/card.json')
    assert.deepEqual([merged.description, merged.scenario, merged.personality], ['A2', 'scene from A', 'from B'])
  }
  assert.equal((await now(b, idOfA)).conflicts, 0)

  // 另存一份: A's version becomes a new card on both, B's stays in place.
  await both({ description: 'A3' }, { description: 'B3' })
  const copied = await b.ok(`/api/sync/peers/${idOfA}/resolve`, { method: 'POST', body: { key: 'card:c1', action: 'copy' } })
  const newId = copied.done.copied.split(':')[1]
  for (const side of [a, b]) {
    assert.equal((await side.read('cards/c1/card.json')).description, 'B3')
    const copy = await side.read(`cards/${newId}/card.json`)
    assert.equal(copy.description, 'A3')
    assert.match(copy.name, /Lin（来自 A）/)
    assert.ok(await side.has(`cards/${newId}/avatar.png`))
  }
  const quiet = await now(b, idOfA)
  assert.deepEqual([quiet.pulled, quiet.pushed, quiet.conflicts], [0, 0, 0])
})

test('a deletion reaches the other side into its 同步回收站, comes back from there, and is undone with its batch', async t => {
  const { a, b, idOfA } = await pairedPair(t)
  await a.put('cards/c1/card.json', card('c1', 'Lin'))
  await a.put('cards/c1/avatar.png', PNG)
  await a.put('worldbooks/w1.json', { id: 'w1', name: 'Book', entries: [], importedAt: '2026-12-01T00:00:00.000Z' })
  await now(b, idOfA)
  await a.ok('/api/cards/c1', { method: 'DELETE' })
  const done = await now(b, idOfA)
  assert.equal(done.deleted, 1)
  assert.equal(await b.has('cards/c1/card.json'), false)
  const trash = await b.ok('/api/sync/trash')
  assert.equal(trash.length, 1)
  assert.equal(trash[0].label, 'Lin')
  await b.ok('/api/sync/trash/restore', { method: 'POST', body: { batch: trash[0].batch, key: 'card:c1' } })
  assert.ok(await b.has('cards/c1/avatar.png'))
  assert.equal((await b.ok('/api/sync/trash')).length, 0)
  // Restored here: the next sync gives it back to A.
  assert.equal((await now(b, idOfA)).pushed, 1)
  assert.ok(await a.has('cards/c1/card.json'))
  // Deleted again, and taken back over there: it is here once more, and in no bin (its old copy would go over it).
  const { changeId } = await a.ok('/api/cards/c1', { method: 'DELETE' })
  await now(b, idOfA)
  assert.equal((await b.ok('/api/sync/trash')).length, 1)
  await a.ok(`/api/trash/${changeId}/restore`, { method: 'POST', body: {} })
  await now(b, idOfA)
  assert.ok(await b.has('cards/c1/card.json'))
  assert.equal((await b.ok('/api/sync/trash')).length, 0)

  // 撤销这次: a pull of a changed book, put back.
  await a.put('worldbooks/w1.json', { id: 'w1', name: 'Book v2', entries: [], importedAt: '2026-12-01T00:00:00.000Z' })
  const pulled = await now(b, idOfA)
  assert.equal((await b.read('worldbooks/w1.json')).name, 'Book v2')
  const history = await b.ok('/api/sync/history')
  assert.equal(history[0].id, pulled.batch)
  await b.ok(`/api/sync/history/${pulled.batch}/undo`, { method: 'POST' })
  assert.equal((await b.read('worldbooks/w1.json')).name, 'Book')
  // The undo is a change here: it goes back to A too.
  await now(b, idOfA)
  assert.equal((await a.read('worldbooks/w1.json')).name, 'Book')
})

test('a sync that would delete many waits; kept, they come back to the side that deleted them', async t => {
  const { a, b, idOfA } = await pairedPair(t, {
    prepareA: async root => {
      const { mkdir } = await import('node:fs/promises')
      for (let i = 0; i < 12; i++) {
        await mkdir(`${root}/worldbooks`, { recursive: true })
        await writeFile(`${root}/worldbooks/w${i}.json`, JSON.stringify({ id: `w${i}`, name: `Book ${i}`, entries: [], importedAt: '2026-12-01T00:00:00.000Z' }))
      }
    },
  })
  await now(b, idOfA)
  const { rm } = await import('node:fs/promises')
  for (let i = 0; i < 12; i++) await rm(a.file(`worldbooks/w${i}.json`))
  const held = await now(b, idOfA)
  assert.equal(held.held, 12)
  assert.equal(held.deleted, 0)
  const view = await peerView(b, idOfA)
  assert.equal(view.deletes.here, 12)
  assert.ok(await b.has('worldbooks/w3.json'))
  // Kept: they go back to A.
  await b.ok(`/api/sync/peers/${idOfA}/deletes`, { method: 'POST', body: { apply: false } })
  assert.ok(await a.has('worldbooks/w3.json'))
  assert.equal((await peerView(b, idOfA)).deletes, null)
  // Deleted again and confirmed: gone on B too.
  for (let i = 0; i < 12; i++) await rm(a.file(`worldbooks/w${i}.json`))
  await now(b, idOfA)
  const applied = await b.ok(`/api/sync/peers/${idOfA}/deletes`, { method: 'POST', body: { apply: true } })
  assert.equal(applied.deleted, 12)
  assert.equal(await b.has('worldbooks/w3.json'), false)
})

test('what is not ticked stays; keys stay unless both tick them; this device\'s own settings stay', async t => {
  const { a, b, idOfA, idOfB } = await pairedPair(t)
  await a.put('worldbooks/w1.json', { id: 'w1', name: 'Book', entries: [], importedAt: '2026-12-01T00:00:00.000Z' })
  await a.put('providers.json', { providers: [{ id: 'p1', name: 'Remote API', api: 'openai', baseURL: 'https://api.example.com/v1', apiKey: 'sk-secret', models: [] }] })
  // B leaves 世界书 out; both tick 供应商 but not 密钥.
  await b.ok(`/api/sync/peers/${idOfA}`, { method: 'PUT', body: { include: ['cards', 'chats', 'settings', 'providers'] } })
  await a.ok(`/api/sync/peers/${idOfB}`, { method: 'PUT', body: { include: ['cards', 'chats', 'books', 'settings', 'providers'] } })
  const first = await now(b, idOfA)
  assert.deepEqual(first.errors, [])
  assert.equal(first.conflicts, 0)
  assert.equal(await b.has('worldbooks/w1.json'), false)
  const providers = (await b.read('providers.json')).providers
  assert.equal(providers[0].name, 'Remote API')
  assert.equal(providers[0].apiKey, '')
  // B's key for it stays B's when A changes the provider.
  providers[0].apiKey = 'sk-b-own'
  await b.put('providers.json', { providers })
  const onA = await a.read('providers.json')
  onA.providers[0].name = 'Renamed on A'
  await a.put('providers.json', onA)
  await now(b, idOfA)
  const after = (await b.read('providers.json')).providers[0]
  assert.equal(after.name, 'Renamed on A')
  assert.equal(after.apiKey, 'sk-b-own')
  assert.equal((await a.read('providers.json')).providers[0].apiKey, 'sk-secret')

  // A setting goes; 手机访问 (listen) does not.
  const settingsA = await a.read('settings.json').catch(() => ({}))
  await a.put('settings.json', { ...settingsA, scanDepth: 7, listen: 'lan' })
  await now(b, idOfA)
  const settingsB = await b.read('settings.json')
  assert.equal(settingsB.scanDepth, 7)
  assert.notEqual(settingsB.listen, 'lan')
  assert.equal((await peerView(b, idOfA)).conflicts.length, 0)
})

test('the same card imported on both before pairing: linked as one, its chats follow', async t => {
  const { a, b, idOfA } = await pairedPair(t)
  await a.put('cards/ca/card.json', card('ca', 'Twin'))
  await a.put('cards/ca/avatar.png', PNG)
  await b.put('cards/cb/card.json', card('cb', 'Twin'))
  await b.put('cards/cb/avatar.png', PNG)
  await b.put('chats/hb.json', chat('hb', 'cb', nodes('on B')))
  await now(b, idOfA)
  const view = await peerView(b, idOfA)
  assert.deepEqual(view.same, [{ local: 'card:cb', remote: 'card:ca', name: 'Twin' }])
  assert.equal(await a.has('cards/cb/card.json'), false)
  await b.ok(`/api/sync/peers/${idOfA}/same`, { method: 'POST', body: { local: 'card:cb', remote: 'card:ca', link: true } })
  assert.equal(await b.has('cards/cb/card.json'), false)
  assert.ok(await b.has('cards/ca/card.json'))
  assert.equal((await b.read('chats/hb.json')).cardId, 'ca')
  assert.equal((await a.read('chats/hb.json')).cardId, 'ca')
  assert.equal(await a.has('cards/cb/card.json'), false)
})

test('a file cut off midway goes on from where it stopped', async t => {
  const { a, b, idOfA } = await pairedPair(t)
  await b.put('cards/c1/card.json', card('c1', 'Big'))
  const big = Buffer.alloc(CHUNK + 1234, 3)
  big[CHUNK + 5] = 9
  await b.put('cards/c1/music/theme.mp3', big)
  const hash = createHash('sha256').update(big).digest('hex')
  // The first chunk only, as a connection that broke after it.
  const peers = JSON.parse(await readFile(b.file('sync/peers.json'), 'utf8')).peers
  const device = JSON.parse(await readFile(b.file('sync/device.json'), 'utf8'))
  const conn = { address: { host: '127.0.0.1', port: a.app.sync.serverPort() }, me: device.id, key: peers[0].key }
  await call(conn, 'upload', { hash, offset: 0, size: big.length }, big.subarray(0, CHUNK))
  const staging = await readdir(a.file('sync/staging'))
  assert.deepEqual(staging, [`${hash}.part`])
  assert.equal((await call(conn, 'has', { key: 'card:c1', hashes: [hash], kinds: ['cards'] })).result[hash].offset, CHUNK)
  await now(b, idOfA)
  const there = await readFile(a.file('cards/c1/music/theme.mp3'))
  assert.equal(createHash('sha256').update(there).digest('hex'), hash)
})

test('opening a chat brings what the other side wrote first', async t => {
  // It is waited for 1.5 s at most before the chat opens without; a machine busy with every other test needs longer.
  const { a, b, idOfA } = await pairedPair(t, { extraB: { openWait: 60_000 } })
  await a.put('cards/c1/card.json', card('c1', 'Lin'))
  await a.put('chats/h1.json', chat('h1', 'c1', nodes('hello')))
  await now(b, idOfA)
  await a.put('chats/h1.json', chat('h1', 'c1', nodes('hello', 'newer on A'), { updatedAt: '2026-12-06T00:00:00.000Z' }))
  const opened = await b.ok('/api/sync/chat-opened', { method: 'POST', body: { chatId: 'h1' } })
  assert.equal(opened.updated, true)
  assert.equal((await b.read('chats/h1.json')).nodes.n1.text, 'newer on A')
})

test('unpairing on one side ends it on both', async t => {
  const { a, b, idOfA } = await pairedPair(t)
  await b.ok(`/api/sync/peers/${idOfA}`, { method: 'DELETE' })
  assert.equal((await b.ok('/api/sync')).peers.length, 0)
  assert.equal((await a.ok('/api/sync')).peers.length, 0)
})

// ─── Nothing lost (the release review of 3.1.0, 2026-12-10) ──────────────────

const book = (id, ...entries) => ({ id, name: `Book ${id}`, entries, importedAt: '2026-12-01T00:00:00.000Z' })
const problemsOf = summary => summary.errors.map(one => one.key)

test('what cannot be read is not deleted: a damaged chat is left out, and comes back once it is moved aside', async t => {
  const { a, b, idOfA } = await pairedPair(t)
  await a.put('cards/c1/card.json', card('c1', 'Lin'))
  for (const id of ['h1', 'h2', 'h3', 'h4', 'h5']) await a.put(`chats/${id}.json`, chat(id, 'c1', nodes('hello', 'yo')))
  await now(b, idOfA)

  // Damaged where it lies (a run of zero bytes after a power cut), on either side: left out of the run on both, said so.
  await b.put('chats/h1.json', '\u0000'.repeat(400))
  await a.put('chats/h2.json', '{"id":"h2","nodes":{')
  const skipped = await now(b, idOfA)
  assert.equal(skipped.deleted, 0)
  assert.deepEqual(problemsOf(skipped).sort(), ['chat:h1', 'chat:h2'])
  assert.deepEqual((await peerView(b, idOfA)).problems.map(one => one.key).sort(), ['chat:h1', 'chat:h2'])
  assert.equal((await a.read('chats/h1.json')).nodes.n1.text, 'yo')
  assert.equal((await b.read('chats/h2.json')).nodes.n1.text, 'yo')

  // What the store mends as it reads is not damaged.
  await b.put('chats/h3.json', JSON.stringify(chat('h3', 'c1', nodes('hello', 'yo'))).replace('hello', 'hel\u0000lo'))
  const mended = await now(b, idOfA)
  assert.deepEqual([mended.deleted, problemsOf(mended).includes('chat:h3')], [0, false])
  assert.ok(await a.has('chats/h3.json'))

  // The app moves a file it cannot read aside (<file>.bad-<time>): the other device's copy comes back, both ways.
  await b.ok('/api/chats')
  assert.equal(await b.has('chats/h1.json'), false)
  await a.ok('/api/chats')
  assert.equal(await a.has('chats/h2.json'), false)
  const back = await now(b, idOfA)
  assert.equal(back.deleted, 0)
  assert.equal((await b.read('chats/h1.json')).nodes.n1.text, 'yo')
  assert.equal((await a.read('chats/h2.json')).nodes.n1.text, 'yo')
  // Deleted after that, it is deleted: the old .bad file says nothing of it.
  await b.ok('/api/chats/h1', { method: 'DELETE' })
  assert.equal((await now(b, idOfA)).deleted, 1)
  assert.equal(await a.has('chats/h1.json'), false)
})

test('a picture that cannot be read leaves its card out, and the other device keeps the card', async t => {
  const { a, b, idOfA } = await pairedPair(t)
  for (const id of ['c1', 'c2', 'c3', 'c4']) await a.put(`cards/${id}/card.json`, card(id, `Card ${id}`))
  await now(b, idOfA)
  await b.put('cards/c1/new.png', PNG)
  // Held by another program, or no right to read it: whatever the reason, it is there.
  const { free, why } = await unreadable(b.file('cards/c1/new.png'))
  if (!free) return t.skip(`this machine cannot hold a file: ${why}`)
  try {
    const done = await now(b, idOfA)
    assert.equal(done.deleted, 0)
    assert.deepEqual(problemsOf(done), ['card:c1'])
    assert.ok(await a.has('cards/c1/card.json'))
  } finally {
    await free()
  }
  assert.equal((await now(b, idOfA)).pushed, 1)
  assert.ok(await a.has('cards/c1/new.png'))
})

/** Make `file` unreadable to this process → a function that lets it go; null with `why` where this machine cannot. */
async function unreadable(file) {
  if (process.platform !== 'win32') {
    const { chmod } = await import('node:fs/promises')
    await chmod(file, 0)
    return { free: () => chmod(file, 0o644) }
  }
  const { spawn } = await import('node:child_process')
  // Held once nobody else has it open (a virus scanner reading the new file): tried for ten seconds.
  const script = `$f=$null; $e=''; for($i=0; -not $f -and $i -lt 200; $i++){ try { $f=[IO.File]::Open('${path.resolve(file).replace(/'/g, "''")}','Open','Read','None') } catch { $e=$_.Exception.Message; Start-Sleep -Milliseconds 50 } }; if(-not $f){ "no: $e"; exit }; 'held'; [Console]::In.ReadLine() | Out-Null; $f.Close()`
  const holder = spawn('powershell', ['-NoProfile', '-NonInteractive', '-Command', script])
  const gone = new Promise(resolve => holder.once('exit', resolve))
  const said = await new Promise((resolve, reject) => {
    holder.stdout.once('data', data => resolve(String(data).trim()))
    holder.once('error', reject)
    holder.once('exit', () => resolve('no: it ended'))
  })
  const free = () => {
    holder.stdin.end('\n')
    return gone
  }
  if (said !== 'held') return { free: null, why: said }
  if (await readFile(file).then(() => true, () => false)) {
    await free()
    return { free: null, why: 'held, and read all the same' }
  }
  return { free }
}

test('the background picture arrives with the settings, shows there, and is never deleted from the device that set it', async t => {
  const { a, b, idOfA } = await pairedPair(t)
  const set = async side => (await side.ok('/api/appearance/backdrop', { method: 'PUT', body: { image: `data:image/png;base64,${PNG.toString('base64')}` } })).appearance.backdrop
  const worn = async side => (await side.ok('/api/settings')).appearance.backdrop
  const first = await set(a)
  for (let i = 0; i < 3; i++) assert.equal((await now(b, idOfA)).deleted, 0)
  assert.equal(await worn(b), first)
  for (const side of [a, b]) assert.equal((await side.call(`/api/appearance/${first}`)).status, 200)
  // Another one from the other side: it replaces the first on both; undone there, the first is back.
  const second = await set(b)
  await now(b, idOfA)
  await now(b, idOfA)
  assert.equal(await worn(a), second)
  assert.deepEqual(await readdir(a.file('ui')), [second])
  const [batch] = await a.ok('/api/sync/history')
  await a.ok(`/api/sync/history/${batch.id}/undo`, { method: 'POST' })
  assert.equal(await worn(a), first)
  assert.ok(await a.has(`ui/${first}`))
})

test('a chat of many megabytes goes both ways', async t => {
  const { a, b, idOfA } = await pairedPair(t)
  await a.put('cards/c1/card.json', card('c1', 'Lin'))
  const long = chat('h1', 'c1', nodes(...Array.from({ length: 300 }, (_, i) => `turn ${i}`)))
  for (const node of Object.values(long.nodes)) node.state = { v: '文'.repeat(9000) }
  await a.put('chats/h1.json', long)
  assert.deepEqual((await now(b, idOfA)).errors, [])
  const onB = await b.read('chats/h1.json')
  onB.nodes.more = { id: 'more', parent: 'n299', role: 'user', text: 'on the phone', sel: null }
  onB.nodes.n299.sel = 'more'
  await b.put('chats/h1.json', onB)
  const done = await now(b, idOfA)
  assert.deepEqual([done.errors, done.pushed], [[], 1])
  assert.equal((await a.read('chats/h1.json')).nodes.more.text, 'on the phone')
  assert.deepEqual(await readdir(a.file('sync/staging')), [], 'nothing left on its way')
})

test('the paragraph a novel is read at stays on its device: scrolling on both is no conflict, nor is the file taken away', async t => {
  const { a, b, idOfA } = await pairedPair(t)
  await a.put('cards/c1/card.json', card('c1', 'Rain'))
  await a.put('cards/c1/novel/book.json', { at: 1 })
  await now(b, idOfA)
  await a.put('cards/c1/novel/place.json', { chapter: 1, line: 3 })
  await b.put('cards/c1/novel/place.json', { chapter: 1, line: 9 })
  assert.deepEqual(await now(b, idOfA).then(done => [done.pulled, done.pushed, done.conflicts]), [0, 0, 0])
  // The card changed beside it: taken over, each device's paragraph left.
  await a.put('cards/c1/novel/book.json', { at: 2 })
  await now(b, idOfA)
  assert.equal((await b.read('cards/c1/novel/book.json')).at, 2)
  assert.deepEqual([(await a.read('cards/c1/novel/place.json')).line, (await b.read('cards/c1/novel/place.json')).line], [3, 9])
})

test('what the player saves while a chat is being written is kept', async t => {
  const { a, b, idOfA } = await pairedPair(t)
  await a.put('cards/c1/card.json', card('c1', 'Lin'))
  await a.put('chats/h1.json', chat('h1', 'c1', nodes('hello', 'yo')))
  for (let i = 0; i < 40; i++) await a.put(`media/h1/p${i}.png`, randomBytes(2 * 1024 * 1024))
  await now(b, idOfA)
  const onB = await b.read('chats/h1.json')
  onB.nodes.b2 = { id: 'b2', parent: 'n1', role: 'user', text: 'from B', sel: null }
  onB.nodes.n1.sel = 'b2'
  onB.updatedAt = '2026-12-03T00:00:00.000Z'
  await b.put('chats/h1.json', onB)
  let running = true
  const sync = now(b, idOfA).finally(() => { running = false })
  while (running && !(await readdir(a.file('sync/history')).catch(() => [])).length) await new Promise(resolve => setTimeout(resolve, 1))
  await a.ok('/api/chats/h1', { method: 'PUT', body: { title: 'RENAMED ON A' } })
  await sync
  await now(b, idOfA)
  for (const side of [a, b]) {
    const kept = await side.read('chats/h1.json')
    assert.equal(kept.title, 'RENAMED ON A')
    assert.equal(kept.nodes.b2.text, 'from B')
  }
})

test('a card saved, or a chat that starts generating, while its files are made ready is left as it is', async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'sync-apply-'))
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 5 }))
  const store = createStore(root)
  await store.init()
  let busy = false
  const items = createItems(store, { root: path.join(root, 'sync') })
  const applier = createApplier(store, items, { root: path.join(root, 'sync'), isBusy: () => busy })
  const opts = { kinds: new Set(['cards', 'chats']) }
  const staged = path.join(root, 'sync', 'staging', 'x')
  const hash = createHash('sha256').update(PNG).digest('hex')
  const ready = async meanwhile => {
    await mkdir(path.dirname(staged), { recursive: true })
    await writeFile(staged, PNG)
    return async () => {
      await meanwhile()
      return { file: staged, staged: true }
    }
  }
  await store.saveCard(card('c1', 'Lin'))
  let was = await items.describe('card:c1', opts)
  const batch = applier.begin()
  const source = await ready(() => store.saveCard(card('c1', 'Lin', { description: 'just written here' })))
  assert.equal((await applier.applyItem(batch, 'card:c1', { doc: card('c1', 'Theirs'), files: { 'cards/c1/a.png': hash } }, { source, opts, expect: was.fp })).stale, true)
  assert.equal((await store.getCard('c1')).description, 'just written here')
  assert.deepEqual(await readdir(path.join(root, 'cards', 'c1')), ['card.json'])
  assert.deepEqual(await readFile(staged), PNG, 'what was fetched is still there for the next run')
  assert.equal(batch.items.length, 0)

  await store.saveChat(chat('h1', 'c1', nodes('hello', 'yo')))
  was = await items.describe('chat:h1', opts)
  const turn = await ready(async () => { busy = true })
  assert.equal((await applier.applyItem(batch, 'chat:h1', { doc: chat('h1', 'c1', nodes('other')), files: { 'media/h1/a.png': hash } }, { source: turn, opts, expect: was.fp })).busy, true)
  assert.equal((await store.getChat('h1')).nodes.n1.text, 'yo')
  assert.deepEqual(await readdir(path.join(root, 'media', 'h1')), [])
})

test('a merge that could not reach the other device is done again without copies; what is beside the text is joined', async t => {
  let busy = false
  const { a, b, idOfA } = await pairedPair(t, { extraA: { isRunning: () => busy } })
  await a.put('cards/c1/card.json', card('c1', 'Lin'))
  await a.put('chats/h1.json', chat('h1', 'c1', nodes('hello', 'yo', 'and', 'then')))
  await now(b, idOfA)
  const change = async (side, at, edit) => {
    const value = await side.read('chats/h1.json')
    edit(value.nodes)
    await side.put('chats/h1.json', { ...value, updatedAt: at })
  }
  await change(a, '2026-12-02T00:00:00.000Z', kept => {
    kept.n1.text = 'yo (A)'
    kept.n3.artStyle = { '*': 'ink' }
  })
  await change(b, '2026-12-03T00:00:00.000Z', kept => {
    kept.n1.text = 'yo (B)'
    kept.n3.media = { images: [{ file: 'p.png' }] }
  })
  // A is generating: its side of the merge is refused, five times.
  busy = true
  for (let i = 0; i < 5; i++) assert.equal((await now(b, idOfA)).errors.length, 1)
  busy = false
  assert.equal((await now(b, idOfA)).merged, 1)
  for (const side of [a, b]) {
    const merged = (await side.read('chats/h1.json')).nodes
    const versions = parent => Object.values(merged).filter(node => node.parent === parent).map(node => node.text).sort()
    assert.deepEqual(versions('n0'), ['yo (A)', 'yo (B)'], 'both texts, each once')
    assert.deepEqual(versions('n2'), ['then'], 'the same text: one message')
    assert.deepEqual([merged.n3.artStyle, merged.n3.media.images.length], [{ '*': 'ink' }, 1])
  }
})

test('a batch keeps only what it replaced; the listening side tidies up; a deletion stays its 30 days whatever the rest takes', async t => {
  const { a, b, idOfA } = await pairedPair(t)
  await a.put('cards/c1/card.json', card('c1', 'Lin'))
  await a.put('chats/h1.json', chat('h1', 'c1', nodes('hello', 'yo')))
  for (let i = 0; i < 4; i++) await a.put(`media/h1/p${i}.png`, randomBytes(300_000))
  await now(b, idOfA)
  assert.deepEqual(await readdir(b.file('sync/staging')), [])
  const onB = await b.read('chats/h1.json')
  onB.nodes.n1.text = 'changed'
  await b.put('chats/h1.json', onB)
  await b.put('media/h1/p0.png', PNG)
  await rm(b.file('media/h1/p1.png'))
  // Old batches of A's, as only phones connect to it: gone once a partner's sync is done.
  const old = async (id, days, entry) => a.put(`sync/history/${id}/batch.json`, { id, at: new Date(Date.now() - days * 86400_000).toISOString(), peer: null, what: 'sync', notes: [], items: [entry] })
  await old('old-update', 8, { key: 'chat:x', existed: true, deleted: false, saved: [], bytes: 10 })
  await old('old-delete', 29, { key: 'card:x', label: 'gone', existed: true, deleted: true, saved: [], bytes: 5e8 })
  for (let i = 0; i < 6; i++) await old(`big-${i}`, 1 + i / 10, { key: 'chat:x', existed: true, deleted: false, saved: [], bytes: 3e8 })
  await now(b, idOfA)
  for (let i = 0; i < 100 && (await a.has('sync/history/old-update/batch.json')); i++) await new Promise(resolve => setTimeout(resolve, 20))
  await new Promise(resolve => setTimeout(resolve, 200))
  const left = await readdir(a.file('sync/history'))
  assert.equal(left.includes('old-update'), false)
  assert.equal(left.filter(name => name.startsWith('big-')).length, 3, 'up to 1 GB of what was replaced')
  assert.deepEqual((await a.ok('/api/sync/trash')).map(one => one.label), ['gone'])
  // Only the chat's document and the two pictures it lost are in the batch; 撤销这次 puts exactly those back.
  const [batch] = await a.ok('/api/sync/history')
  const inBatch = async dir => (await readdir(a.file(`sync/history/${batch.id}/files/${dir}`))).sort()
  assert.deepEqual([await inBatch('chats'), await inBatch('media/h1')], [['h1.json'], ['p0.png', 'p1.png']])
  await a.ok(`/api/sync/history/${batch.id}/undo`, { method: 'POST' })
  assert.equal((await a.read('chats/h1.json')).nodes.n1.text, 'yo')
  assert.deepEqual((await readdir(a.file('media/h1'))).sort(), ['p0.png', 'p1.png', 'p2.png', 'p3.png'])
  assert.equal((await readFile(a.file('media/h1/p0.png'))).length, 300_000)
  assert.equal((await a.ok('/api/sync/trash')).length, 1)
})

test('合并: the first element of an empty list, and two new entries of one number', async t => {
  const { a, b, idOfA } = await pairedPair(t)
  const entry = (uid, content) => ({ uid: String(uid), comment: content, keys: [content], content })
  await a.put('cards/c1/card.json', card('c1', 'Lin', { regexScripts: [], book: book('in', entry(0, 'zero')) }))
  await a.put('worldbooks/w1.json', book('w1', entry(0, 'zero')))
  await now(b, idOfA)
  await a.put('cards/c1/card.json', card('c1', 'Lin', { regexScripts: [{ id: 'r1', scriptName: 'one', findRegex: 'a' }], book: book('in', entry(0, 'zero'), entry(1, 'A in card')) }))
  await a.put('worldbooks/w1.json', book('w1', entry(0, 'zero'), entry(1, 'from A')))
  await new Promise(resolve => setTimeout(resolve, 20))
  await b.put('cards/c1/card.json', card('c1', 'Lin', { regexScripts: [], description: 'B', book: book('in', entry(0, 'zero'), entry(1, 'B in card')) }))
  await b.put('worldbooks/w1.json', book('w1', entry(0, 'zero'), entry(1, 'from B')))
  assert.equal((await now(b, idOfA)).conflicts, 2)
  const detail = await b.ok(`/api/sync/peers/${idOfA}/conflict`, { method: 'POST', body: { key: 'book:w1' } })
  assert.deepEqual(detail.parts, [], 'nothing to choose between')
  const done = await b.ok(`/api/sync/peers/${idOfA}/resolve-all`, { method: 'POST', body: { how: 'merge' } })
  assert.deepEqual(done.map(one => one.ok), [true, true])
  for (const side of [a, b]) {
    const merged = await side.read('cards/c1/card.json')
    assert.deepEqual([merged.description, merged.regexScripts.length], ['B', 1])
    assert.deepEqual(merged.book.entries.map(one => [one.uid, one.content]), [['0', 'zero'], ['1', 'B in card'], ['2', 'A in card']])
    assert.deepEqual((await side.read('worldbooks/w1.json')).entries.map(one => [one.uid, one.content]), [['0', 'zero'], ['1', 'from B'], ['2', 'from A']])
  }
  // Done again over its own result, nothing is added.
  const base = partHashes(partsOf(book('w', entry(0, 'zero')), 'doc'), 'doc')
  const mine = partsOf(book('w', entry(0, 'zero'), entry(1, 'from B'), entry(2, 'from A')), 'doc')
  const again = mergeParts({ base, mine, theirs: partsOf(book('w', entry(0, 'zero'), entry(1, 'from A')), 'doc'), kind: 'doc' })
  assert.equal(rebuild(again.parts).doc.entries.length, 3)
  // A book taken out of a card on one side is out, not an empty one.
  const withBook = card('c', 'C', { book: book('in', entry(0, 'zero')) })
  const out = mergeParts({ base: partHashes(partsOf(withBook, 'card'), 'card'), mine: partsOf({ ...withBook, description: 'x' }, 'card'), theirs: partsOf({ ...withBook, book: null }, 'card'), kind: 'card' })
  assert.deepEqual([rebuild(out.parts).doc.book, rebuild(out.parts).doc.description], [null, 'x'])
})

// ─── What came from the workshop ─────────────────────────────────────────────

const PRINT = 'a'.repeat(64)
const installed = (...records) => ({ items: Object.fromEntries(records.map(record => [record.id, { source: 'official', version: '1.0.0', serial: 1, fileSha256: PRINT, rating: 'all', history: [], ...record }])), undo: null })

test('the workshop\'s 正则集, presets and plugins stay where they are installed; the player\'s own go, and neither is deleted', async t => {
  const { a, b, idOfA } = await pairedPair(t)
  const set = (id, name) => ({ id, name, description: '', cardIds: [], scripts: [{ id: `${id}-1`, scriptName: name, findRegex: '/a/g', replaceString: 'b' }], createdAt: '2026-12-01T00:00:00.000Z' })
  const script = (id, name, extra = {}) => ({ id, name, content: `// ${name}`, enabled: false, button: { enabled: true, buttons: [] }, info: '', data: {}, ...extra })
  const plugin = (id, name, from) => ({ id, name, about: '', on: true, uses: [], hosts: [], pages: {}, from, unreviewed: true, installedAt: '2026-12-01T00:00:00.000Z' })
  await a.put('workshop/installed.json', installed({ id: 'x.set', type: 'regex', localId: 'ws' }, { id: 'x.preset', type: 'preset', localId: 'wp' }, { id: 'x.plugin', type: 'plugin', localId: 'wplug' }))
  await a.put('regex-sets.json', { sets: [set('ws', 'workshop'), set('own', 'mine')] })
  await a.put('presets/wp.json', { id: 'wp', name: 'Workshop preset', prompts: [] })
  await a.put('presets/op.json', { id: 'op', name: 'Own preset', prompts: [] })
  await a.put('settings.json', { presetId: 'wp', scanDepth: 6 })
  await a.put('global-scripts-text.json', { scripts: [script('1', 'P/s', { plugin: 'wplug' }), script('2', 'mine'), script('3', 'F/s', { plugin: 'fplug' })] })
  await a.put('global-scripts.json', { helperList: [{ on: true, plugin: 'wplug', name: 'P/s' }, { on: true, name: 'mine' }, { on: true, plugin: 'fplug', name: 'F/s' }], plugins: [plugin('wplug', 'P', 'workshop'), plugin('fplug', 'F', 'file')], scriptPermissions: {} })
  // B has a set of its own from the workshop.
  await b.put('workshop/installed.json', installed({ id: 'x.other', type: 'regex', localId: 'wb' }))
  await b.put('regex-sets.json', { sets: [set('wb', 'workshop on B')] })
  const sets = async side => (await side.read('regex-sets.json')).sets.map(one => one.id)
  for (let i = 0; i < 3; i++) {
    const done = await now(b, idOfA)
    assert.deepEqual([done.deleted, done.conflicts, done.errors], [0, 0, []])
    assert.deepEqual(await sets(a), ['ws', 'own'])
    assert.deepEqual(await sets(b), ['wb', 'own'])
  }
  assert.deepEqual([await b.has('presets/op.json'), await b.has('presets/wp.json'), await a.has('presets/wp.json')], [true, false, true])
  const settings = await b.read('settings.json')
  assert.deepEqual([settings.scanDepth, settings.presetId, (await a.read('settings.json')).presetId], [6, '', 'wp'])
  assert.deepEqual((await b.read('global-scripts-text.json')).scripts.map(one => one.name), ['mine', 'F/s'])
  const meta = await b.read('global-scripts.json')
  assert.deepEqual([meta.plugins.map(one => one.id), meta.helperList.map(one => one.on)], [['fplug'], [true, true]])
  // The player's own switched off on B: the right one on A, the workshop's plugin as it was.
  await b.ok('/api/global-scripts', { method: 'PUT', body: { helpers: [{ index: 0, name: 'mine', on: false }] } })
  await now(b, idOfA)
  const onA = await a.read('global-scripts.json')
  assert.deepEqual(onA.helperList.map(one => [one.name, one.on]), [['P/s', true], ['mine', false], ['F/s', true]])
  assert.deepEqual(onA.plugins.map(one => one.id), ['wplug', 'fplug'])
  // Nor do a device's own notes on the sources, its age confirmation, or what its player let a card's scripts do.
  assert.equal(validKey('file:workshop/sources.json'), false)
  assert.equal(validKey('file:script-permissions.json'), false)
})

test('global scripts both changed are not offered as 另存一份: replaced or merged, never written over without a copy', async t => {
  const { a, b, idOfA } = await pairedPair(t)
  const script = (id, name, content) => ({ id, name, content, enabled: false, button: { enabled: true, buttons: [] }, info: '', data: {} })
  const write = (side, content) => Promise.all([
    side.put('global-scripts-text.json', { scripts: [script('1', 'mine', content)] }),
    side.put('global-scripts.json', { helperList: [{ on: true, name: 'mine' }], plugins: [], scriptPermissions: {} }),
  ])
  await write(a, '// first')
  await now(b, idOfA)
  await write(a, '// from A')
  await write(b, '// from B')
  assert.equal((await now(b, idOfA)).conflicts, 1)
  const [waiting] = (await peerView(b, idOfA)).conflicts
  assert.deepEqual([waiting.key, waiting.canCopy], ['globals', false])
  const refused = await b.call(`/api/sync/peers/${idOfA}/resolve`, { method: 'POST', body: { key: 'globals', action: 'copy' } })
  assert.equal(refused.status, 400)
  assert.equal((await b.read('global-scripts-text.json')).scripts[0].content, '// from B')
  assert.equal((await a.read('global-scripts-text.json')).scripts[0].content, '// from A')
})

test('a card from the workshop is held on the other device as here, and a 下架 reaches it there', async t => {
  const keys = workshopKeys()
  const listing = options => buildSource({ items: [], privateKeyPem: keys.privateKeyPem, serial: 1, ...options })
  const served = { files: listing() }
  const host = http.createServer((req, res) => {
    const body = served.files.get(decodeURIComponent(new URL(req.url, 'http://x').pathname.slice(1)))
    res.writeHead(body ? 200 : 404)
    res.end(body ?? undefined)
  })
  await new Promise(resolve => host.listen(0, '127.0.0.1', resolve))
  t.after(() => host.close())
  const workshop = { sources: [{ ...OFFICIAL, keys: [keys.publicKey], addresses: [{ name: 'a', base: `http://127.0.0.1:${host.address().port}` }] }] }
  const { a, b, idOfA } = await pairedPair(t, { workshop })
  const limits = { uses: ['net'], hosts: ['ok.example'], sha256: PRINT }
  await a.put('workshop/installed.json', installed({ id: 'x.adult', type: 'card', localId: 'c18', rating: '18' }, { id: 'x.card', type: 'card', localId: 'c1' }))
  await a.put('cards/c18/card.json', card('c18', 'Grown', { workshopScripts: limits }))
  await a.put('cards/c1/card.json', card('c1', 'Lin', { workshopScripts: limits }))
  await a.put('cards/own/card.json', card('own', 'Own'))
  await now(b, idOfA)
  const onB = async () => Object.fromEntries((await b.ok('/api/cards')).map(one => [one.id, one]))
  let cards = await onB()
  assert.deepEqual([cards.c18.workshop, cards.c18.workshopHeld, cards.c18.workshopHosts], [true, 'adult', ['ok.example']])
  assert.deepEqual([cards.c1.workshop, cards.c1.workshopHeld ?? null], [true, null])
  assert.equal(cards.own.workshop, undefined)

  // Taken down as malicious: B reads the list itself.
  await b.ok('/api/workshop/agree', { method: 'POST', body: {} })
  served.files = listing({ serial: 2, revoked: [{ id: 'x.card', reason: 'malicious', note: '' }] })
  await b.ok('/api/workshop/refresh', { method: 'POST' })
  cards = await onB()
  assert.deepEqual([cards.c1.scriptsOff, cards.c1.scriptsLock], [true, 'malicious'])
  // A changed it meanwhile and its version is taken: still off and locked, on both.
  await a.put('cards/c1/card.json', { ...(await a.read('cards/c1/card.json')), description: 'A' })
  assert.equal((await now(b, idOfA)).conflicts, 1)
  await b.ok(`/api/sync/peers/${idOfA}/resolve`, { method: 'POST', body: { key: 'card:c1', action: 'replace', side: 'theirs' } })
  await now(b, idOfA)
  for (const side of [a, b]) {
    const kept = await side.read('cards/c1/card.json')
    assert.deepEqual([kept.description, kept.scriptsOff, kept.scriptsLock], ['A', true, 'malicious'])
  }
  // Merged, the tighter of two limits.
  const base = card('m', 'M', { workshopScripts: limits })
  const merged = mergeParts({ base: partHashes(partsOf(base, 'card'), 'card'), kind: 'card', mine: partsOf({ ...base, scriptsOff: true, scriptsLock: 'malicious', workshopScripts: { ...limits, hosts: ['ok.example', 'b.example'] } }, 'card'), theirs: partsOf({ ...base, scriptsOff: false, workshopScripts: { ...limits, hosts: ['b.example', 'c.example'] } }, 'card'), primary: 'theirs' })
  assert.deepEqual(merged.conflicts, [])
  const doc = rebuild(merged.parts).doc
  assert.deepEqual([doc.scriptsOff, doc.scriptsLock, doc.workshopScripts.hosts], [true, 'malicious', ['b.example']])
})

test('settings both changed are joined field by field; which of the workshop\'s plugins wrote into chats is never forgotten', async t => {
  const { a, b, idOfA } = await pairedPair(t)
  await now(b, idOfA)
  const by = (id, globals) => ({ [`plugin:${id}`]: { print: PRINT, globals } })
  await a.put('settings.json', { scanDepth: 7, pluginWriters: by('one', true) })
  await b.put('settings.json', { replyLength: 500, pluginWriters: { ...by('two', false), ...by('one', false) } })
  const done = await now(b, idOfA)
  assert.deepEqual([done.conflicts, done.merged], [0, 1])
  for (const side of [a, b]) {
    const kept = await side.read('settings.json')
    assert.deepEqual([kept.scanDepth, kept.replyLength], [7, 500])
    assert.deepEqual(kept.pluginWriters, { ...by('two', false), ...by('one', true) })
  }
})

// ─── Pairing and time ────────────────────────────────────────────────────────

test('a computer posing as the real one learns no more than a digit, and the code typed into it is not taken again', async t => {
  const a = await instance(t)
  const b = await instance(t)
  await a.ok('/api/sync/device', { method: 'PUT', body: { name: 'PC', serve: true } })
  const { code } = await a.ok('/api/sync/pairing', { method: 'POST' })
  const keys = newKeyPair()
  const seen = []
  let transcript = ''
  // It answers each step as well as it can: it has to seal a digit before the phone opens its own.
  const fake = http.createServer(async (req, res) => {
    let text = ''
    for await (const chunk of req) text += chunk
    const answer = value => res.end(JSON.stringify(value))
    if (req.url.endsWith('/hello')) return answer({ app: 'cicatavern-sync', proto: PROTO, deviceId: 'fake-device-01', name: 'PC', time: Date.now(), pairing: true })
    const body = JSON.parse(text)
    seen.push([req.url.split('/').pop(), body])
    if (req.url.endsWith('/start')) {
      transcript = [body.deviceId, 'fake-device-01', body.pub, keys.pub, 'p'].join('|')
      return answer({ deviceId: 'fake-device-01', name: 'PC', pub: keys.pub, pairId: 'p' })
    }
    const guess = String((Number(code[0]) + 1) % 10)
    const nonce = 'ab'.repeat(32)
    if (req.url.endsWith('/seal')) return answer({ seal: digitSeal(nonce, 'hub', body.index, guess, transcript) })
    answer({ nonce, proof: '00'.repeat(32) })
  })
  await new Promise(resolve => fake.listen(0, '127.0.0.1', resolve))
  t.after(() => fake.close())
  const pair = (port, pin) => b.call('/api/sync/pair', { method: 'POST', body: { host: '127.0.0.1', port, code: pin } })
  assert.equal((await pair(fake.address().port, code)).status, 403)
  assert.deepEqual(seen.map(([step]) => step), ['start', 'seal', 'open'], 'it stops at the first digit the other side did not know')
  const sent = JSON.stringify(seen)
  assert.equal(sent.includes(code), false)
  // The first digit can be worked out from what was opened; nothing says the second.
  const { seal, index } = seen[1][1]
  const fits = [...'0123456789'].filter(digit => digitSeal(seen[2][1].nonce, 'client', index, digit, transcript) === seal)
  assert.deepEqual(fits, [code[0]])
  // Typed again (even into the real one), it would give the next digit away: refused here until there is a new one.
  assert.equal((await pair(fake.address().port, code)).status, 409)
  assert.equal(seen.length, 3)
  assert.equal((await pair(a.app.sync.serverPort(), code)).status, 409)
  const fresh = await a.ok('/api/sync/pairing', { method: 'POST' })
  assert.equal((await pair(a.app.sync.serverPort(), fresh.code)).status, 200)
})

test('the steps of a pairing in their order, one pairing at a time', async t => {
  const a = await instance(t)
  await a.ok('/api/sync/device', { method: 'PUT', body: { name: 'PC', serve: true } })
  const { code } = await a.ok('/api/sync/pairing', { method: 'POST' })
  const address = { host: '127.0.0.1', port: a.app.sync.serverPort() }
  const step = (name, body) => postJson(address, `/sync/v1/pair/${name}`, body)
  const start = () => {
    const keys = newKeyPair()
    return step('start', { proto: PROTO, deviceId: 'some-device-01', name: 'x', pub: keys.pub, port: 0 }).then(answer => ({ ...answer, transcript: ['some-device-01', answer.deviceId, keys.pub, answer.pub, answer.pairId].join('|') }))
  }
  const one = await start()
  const refused = error => error.status === 403
  await assert.rejects(step('finish', { pairId: one.pairId, proof: '' }), refused)
  await assert.rejects(step('open', { pairId: one.pairId, index: 0, nonce: 'ab'.repeat(32) }), refused)
  await assert.rejects(step('seal', { pairId: one.pairId, index: 3, seal: '' }), refused)
  const nonce = 'cd'.repeat(32)
  await step('seal', { pairId: one.pairId, index: 0, seal: digitSeal(nonce, 'client', 0, code[0], one.transcript) })
  await assert.rejects(start(), error => error.status === 409)
  assert.equal((await step('open', { pairId: one.pairId, index: 0, nonce })).nonce.length, 64)
  // A wrong second digit: void, for the one who knows the code too.
  await step('seal', { pairId: one.pairId, index: 1, seal: digitSeal(nonce, 'client', 1, String((Number(code[1]) + 1) % 10), one.transcript) })
  await assert.rejects(step('open', { pairId: one.pairId, index: 1, nonce }), refused)
  assert.equal((await a.ok('/api/sync')).pairing, null)
  await assert.rejects(start(), refused)
})

test('a long look at a big library is waited for; too big a request is answered, not cut off', async t => {
  const key = Buffer.alloc(32, 5).toString('base64')
  // Longer over its work than the asking side goes without a word: a wait short enough for a busy machine to use up by
  // itself (200 ms) would be no sign that nothing was said.
  const patience = 3000
  const server = createSyncServer({ keyOf: async () => key, call: async () => {
    await new Promise(resolve => setTimeout(resolve, patience + 1000))
    return { result: 'done' }
  } }, { beat: 40 })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => {
    server.closeAllConnections?.()
    server.close()
  })
  const conn = { address: { host: '127.0.0.1', port: server.address().port }, me: 'some-device-01', key }
  assert.equal((await call(conn, 'manifest', {}, undefined, { timeout: patience })).result, 'done')
  const answer = await send(conn.address, '/sync/v1/call', { method: 'POST', body: Buffer.alloc(9 * 1024 * 1024), headers: { 'x-sync-device': conn.me, 'x-sync-op': 'commit' } })
  assert.equal(answer.status, 413)
  await assert.rejects(call(conn, 'commit', { text: 'x'.repeat(7 * 1024 * 1024) }), error => error.status === 413 && !/ECONN/.test(error.message))
})

test('较新的 goes by one clock: a device whose clock is wrong neither wins nor loses by it', async t => {
  // A's clock, and so the times of its files, an hour fast.
  const { a, b, idOfA } = await pairedPair(t, { extraA: { clock: () => Date.now() + 3600_000 } })
  await a.put('cards/c1/card.json', card('c1', 'Lin'))
  await now(b, idOfA)
  const stamp = async (side, description, at) => {
    await side.put('cards/c1/card.json', card('c1', 'Lin', { description }))
    await utimes(side.file('cards/c1/card.json'), new Date(at), new Date(at))
  }
  await stamp(a, 'older, on the fast clock', Date.now() - 120_000 + 3600_000)
  await stamp(b, 'newer', Date.now() - 60_000)
  assert.equal((await now(b, idOfA)).conflicts, 1)
  const [waiting] = (await peerView(b, idOfA)).conflicts
  assert.ok(waiting.theirs.at < waiting.mine.at)
  await b.ok(`/api/sync/peers/${idOfA}/resolve-all`, { method: 'POST', body: { how: 'newer' } })
  for (const side of [a, b]) assert.equal((await side.read('cards/c1/card.json')).description, 'newer')
})

// ─── What a thousand random runs found (2026-12-10) ──────────────────────────

/** One more device paired with `hub`. → { device, id (the hub's), hubs (the device's id as the hub knows it) } */
async function another(t, hub) {
  const device = await instance(t)
  const { code } = await hub.ok('/api/sync/pairing', { method: 'POST' })
  const { id } = await device.ok('/api/sync/pair', { method: 'POST', body: { host: '127.0.0.1', port: hub.app.sync.serverPort(), code } })
  return { device, id, hubs: (await device.ok('/api/sync')).device.id }
}
/** A call to `hub` as `device` makes it. */
async function connOf(device, hub) {
  const [peer] = (await device.read('sync/peers.json')).peers
  return { address: { host: '127.0.0.1', port: hub.app.sync.serverPort() }, me: (await device.read('sync/device.json')).id, key: peer.key }
}
const withPicture = (id, ...images) => {
  const value = chat(id, 'c1', nodes('hi', 'a reply'))
  value.nodes.n1.media = { images }
  return value
}
const editChat = async (side, id, edit, at = new Date().toISOString()) => {
  const value = await side.read(`chats/${id}.json`)
  edit(value.nodes, value)
  await side.put(`chats/${id}.json`, { ...value, updatedAt: at })
}
const DEFAULTS = ['cards', 'chats', 'books', 'presets', 'lists', 'settings']

test('抽图历史 ticked with one device and not with another: the old pictures stay where they are kept', async t => {
  const { a, b: mac, idOfA, idOfB } = await pairedPair(t)
  const { device: phone, id: hubOfPhone } = await another(t, a)
  await mac.ok(`/api/sync/peers/${idOfA}`, { method: 'PUT', body: { include: [...DEFAULTS, 'history'] } })
  await a.ok(`/api/sync/peers/${idOfB}`, { method: 'PUT', body: { include: [...DEFAULTS, 'history'] } })
  await a.put('chats/h1.json', withPicture('h1', { file: 'new.png', history: [{ file: 'old1.png' }, { file: 'old2.png' }] }))
  for (const name of ['new', 'old1', 'old2']) await a.put(`media/h1/${name}.png`, randomBytes(300))
  for (let i = 0; i < 3; i++) {
    await now(mac, idOfA)
    await now(phone, hubOfPhone)
  }
  await editChat(mac, 'h1', kept => { kept.n0.text = 'played on' })
  for (let i = 0; i < 2; i++) {
    await now(mac, idOfA)
    await now(phone, hubOfPhone)
  }
  for (const side of [a, mac]) {
    assert.deepEqual((await readdir(side.file('media/h1'))).sort(), ['new.png', 'old1.png', 'old2.png'])
    assert.equal((await side.read('chats/h1.json')).nodes.n1.media.images[0].history.length, 2)
  }
  assert.deepEqual(await readdir(phone.file('media/h1')), ['new.png'])
  assert.equal((await phone.read('chats/h1.json')).nodes.n0.text, 'played on')
})

test('a damaged list beside a card or chat never goes over the good one, and moved aside it comes back', async t => {
  const { a, b, idOfA } = await pairedPair(t)
  const saves = { saves: Array.from({ length: 12 }, (_, i) => ({ id: `s${i}`, slot: String(i + 1), chatId: 'h1', nodeId: 'n1', savedAt: '2026-12-01T00:00:00.000Z' })) }
  await a.put('cards/c1/card.json', card('c1', 'Lin'))
  await a.put('cards/c1/saves.json', saves)
  await a.put('chats/h1.json', chat('h1', 'c1', nodes('hi', 'yo')))
  await a.put('guides/h1.json', { chatId: 'h1', turns: [{ role: 'user', text: 'a long talk' }] })
  await now(b, idOfA)
  for (const [bad, good] of [[a, b], [b, a]]) {
    await bad.put('cards/c1/saves.json', Buffer.alloc(300))
    await bad.put('guides/h1.json', '{"chatId":"h1","turns":[')
    const left = await now(b, idOfA)
    assert.deepEqual(problemsOf(left).sort(), ['card:c1', 'chat:h1'])
    assert.equal((await good.read('cards/c1/saves.json')).saves.length, 12)
    assert.equal((await good.read('guides/h1.json')).turns.length, 1)
    // The app reads them, and moves them aside.
    await bad.ok('/api/cards/c1/saves')
    await bad.ok('/api/chats/h1/guide')
    assert.deepEqual([await bad.has('cards/c1/saves.json'), await bad.has('guides/h1.json')], [false, false])
    assert.deepEqual((await now(b, idOfA)).errors, [])
    for (const side of [a, b]) {
      assert.equal((await side.read('cards/c1/saves.json')).saves.length, 12)
      assert.equal((await side.read('guides/h1.json')).turns[0].text, 'a long talk')
    }
    assert.deepEqual(await now(b, idOfA).then(done => [done.pulled, done.pushed, done.merged]), [0, 0, 0])
  }
  // Deleted after that, the list is deleted.
  await rm(a.file('guides/h1.json'))
  await now(b, idOfA)
  assert.equal(await b.has('guides/h1.json'), false)
})

test('a chat mended as it was read comes back whole; one this side has no base for too', async t => {
  const { a, b, idOfA } = await pairedPair(t)
  for (const id of ['h1', 'h2', 'h3']) await a.put(`chats/${id}.json`, chat(id, 'c1', nodes('hello there', 'yo')))
  await now(b, idOfA)
  for (const [bad, id] of [[a, 'h1'], [b, 'h2']]) await bad.put(`chats/${id}.json`, JSON.stringify(chat(id, 'c1', nodes('hello there', 'yo'))).replace('hello there', 'hel\u0000\u0000\u0000\u0000\u0000here'))
  assert.deepEqual((await now(b, idOfA)).errors, [])
  for (const side of [a, b]) for (const id of ['h1', 'h2']) assert.equal((await side.read(`chats/${id}.json`)).nodes.n0.text, 'hello there')
  // A's base never heard of it (the answer was lost), and the file was moved aside there.
  await call(await connOf(b, a), 'base', { entries: { 'chat:h3': null }, kinds: ['chats'] })
  await a.put('chats/h3.json', '{"id":"h3"')
  await a.ok('/api/chats')
  assert.equal(await a.has('chats/h3.json'), false)
  for (let i = 0; i < 2; i++) assert.deepEqual(await now(b, idOfA).then(done => [done.deleted, done.errors]), [0, []])
  for (const side of [a, b]) assert.equal((await side.read('chats/h3.json')).nodes.n0.text, 'hello there')
})

test('every picture a message shows has its file: drawn again on one side, the text changed on the other', async t => {
  for (const phoneDraws of [true, false]) {
    const { a, b, idOfA } = await pairedPair(t)
    const [draws, writes] = phoneDraws ? [b, a] : [a, b]
    await a.put('chats/h1.json', withPicture('h1', { file: 'one.png' }))
    await a.put('media/h1/one.png', randomBytes(300))
    await now(b, idOfA)
    await draws.put('media/h1/two.png', randomBytes(300))
    await editChat(draws, 'h1', kept => { kept.n1.media.images = [{ file: 'two.png', history: [{ file: 'one.png' }] }] })
    await editChat(writes, 'h1', kept => { kept.n1.text = 'written anew' })
    assert.equal((await now(b, idOfA)).merged, 1)
    await now(b, idOfA)
    for (const side of [a, b]) {
      const shown = Object.values((await side.read('chats/h1.json')).nodes).flatMap(node => node.media?.images ?? []).map(image => image.file)
      assert.deepEqual(shown.sort(), ['one.png', 'two.png'])
      for (const file of shown) assert.ok(await side.has(`media/h1/${file}`), file)
    }
  }
})

test('抽图历史 not ticked: a picture drawn again on the phone leaves the computer its old ones', async t => {
  const { a, b, idOfA } = await pairedPair(t)
  await a.put('chats/h1.json', withPicture('h1', { file: 'one.png', anchor: 'x', history: [{ file: 'zero.png' }] }, { file: 'other.png', history: [{ file: 'older.png' }] }))
  for (const name of ['zero', 'one', 'other', 'older']) await a.put(`media/h1/${name}.png`, randomBytes(300))
  await now(b, idOfA)
  await b.put('media/h1/two.png', randomBytes(300))
  await editChat(b, 'h1', kept => { kept.n1.media.images[0] = { file: 'two.png', anchor: 'x', history: [{ file: 'one.png' }] } })
  await now(b, idOfA)
  const images = async () => (await a.read('chats/h1.json')).nodes.n1.media.images
  assert.deepEqual((await images()).map(image => [image.file, image.history.map(old => old.file)]), [['two.png', ['one.png', 'zero.png']], ['other.png', ['older.png']]])
  for (const name of ['zero', 'one', 'two', 'other', 'older']) assert.ok(await a.has(`media/h1/${name}.png`), name)
  // Deleted on the phone, it goes with its old ones, as deleting does; the batch has them.
  await editChat(b, 'h1', kept => { kept.n1.media.images.pop() })
  await rm(b.file('media/h1/other.png'))
  await now(b, idOfA)
  assert.equal((await images()).length, 1)
  assert.deepEqual((await readdir(a.file('media/h1'))).sort(), ['one.png', 'two.png', 'zero.png'])
  const [batch] = await a.ok('/api/sync/history')
  await a.ok(`/api/sync/history/${batch.id}/undo`, { method: 'POST' })
  assert.deepEqual((await images())[1].history.map(old => old.file), ['older.png'])
  assert.ok(await a.has('media/h1/older.png'))
})

test('撤销这次 leaves what was changed or deleted since as it is, and says how many', async t => {
  const { a, b, idOfA } = await pairedPair(t)
  await b.put('cards/c1/card.json', card('c1', 'Lin'))
  for (let i = 0; i < 3; i++) await b.put(`cards/c1/p${i}.png`, randomBytes(200))
  await b.put('chats/h1.json', chat('h1', 'c1', nodes('hi', 'yo')))
  await b.put('worldbooks/w1.json', book('w1'))
  await now(b, idOfA)
  await b.put('cards/c1/card.json', card('c1', 'Lin', { description: 'edited' }))
  await editChat(b, 'h1', kept => { kept.n1.text = 'edited' })
  await b.put('worldbooks/w1.json', { ...book('w1'), name: 'edited' })
  await now(b, idOfA)
  const [batch] = await a.ok('/api/sync/history')
  // Played on, deleted, and one left as the sync left it.
  await editChat(a, 'h1', kept => {
    kept.mine = { id: 'mine', parent: 'n1', role: 'user', text: 'played on', sel: null }
    kept.n1.sel = 'mine'
  })
  await a.ok('/api/cards/c1', { method: 'DELETE' })
  const done = await a.ok(`/api/sync/history/${batch.id}/undo`, { method: 'POST' })
  assert.deepEqual([done.changed.sort(), done.busy], [['card:c1', 'chat:h1'], []])
  assert.equal((await a.read('chats/h1.json')).nodes.mine.text, 'played on')
  assert.equal(await a.has('cards/c1/card.json'), false)
  assert.equal((await a.read('worldbooks/w1.json')).name, 'Book w1')
  // And the undo can itself be undone.
  await a.ok(`/api/sync/history/${done.batch}/undo`, { method: 'POST' })
  assert.equal((await a.read('worldbooks/w1.json')).name, 'edited')
})

test('provider sync: custom credentials stay on each device until both opt in, including on a later edit', async t => {
  const { a, b, idOfA, idOfB } = await pairedPair(t)
  const pick = (side, id, keys) => side.ok(`/api/sync/peers/${id}`, { method: 'PUT', body: { include: keys ? ['providers', 'keys'] : ['providers'] } })
  const make = side => ({ id: 'p', name: 'relay', api: 'openai-completions', baseURL: 'https://first.example/v1', apiKey: side,
    headers: { 'X-Credential': side, 'X-Title': 'test' }, extraBody: { api_key: side, options: { auth: side, mode: 'slow' } }, models: ['small'] })
  const get = async side => (await side.read('providers.json')).providers[0]
  await pick(a, idOfB, true)
  await pick(b, idOfA, false)
  await a.put('providers.json', { providers: [make('a')] })
  assert.deepEqual((await now(b, idOfA)).errors, [])
  const bare = await get(b)
  assert.deepEqual([bare.apiKey, bare.headers, bare.extraBody], ['', { 'X-Title': 'test' }, { options: { mode: 'slow' } }])
  const mine = make('b')
  await b.put('providers.json', { providers: [mine] })
  const changed = make('a')
  changed.extraBody.options.mode = 'fast'
  await a.put('providers.json', { providers: [changed] })
  const edited = await now(b, idOfA)
  assert.deepEqual([edited.conflicts, edited.errors], [0, []])
  mine.extraBody.options.mode = 'fast'
  assert.deepEqual(await get(b), mine)
  assert.deepEqual(await get(a), changed)
  const quiet = await now(b, idOfA)
  assert.deepEqual([quiet.pushed, quiet.pulled, quiet.merged, quiet.conflicts, quiet.errors], [0, 0, 0, 0, []])
  const { device, id, hubs } = await another(t, a)
  await pick(a, hubs, true)
  await pick(device, id, true)
  assert.deepEqual((await now(device, id)).errors, [])
  assert.deepEqual(await get(device), changed)
})

test('a legacy hub: ordinary settings go, provider settings stay, no provider document is even requested', async t => {
  const a = await instance(t), b = await instance(t)
  await a.ok('/api/sync/device', { method: 'PUT', body: { name: 'A', serve: true } })
  const { port, seen } = await legacyHub(t, a)
  const { code } = await a.ok('/api/sync/pairing', { method: 'POST' })
  const { id } = await b.ok('/api/sync/pair', { method: 'POST', body: { host: '127.0.0.1', port, code } })
  const include = ['settings', 'providers']
  for (const [device, peer] of [[a, (await a.ok('/api/sync')).peers[0].id], [b, id]]) {
    await device.ok(`/api/sync/peers/${peer}`, { method: 'PUT', body: { include } })
  }
  await a.put('providers.json', { providers: [{ id: 'p', name: 'relay', baseURL: 'https://example.com', headers: { 'X-Credential': 'local' } }] })
  await a.put('settings.json', { model: 'p/sample', scanDepth: 7 })
  const sync = await now(b, id)
  assert.deepEqual(sync.errors.map(error => error.key), ['providers'])
  const settings = await b.read('settings.json')
  assert.equal(settings.scanDepth, 7)
  assert.notEqual(settings.model, 'p/sample')
  assert.equal(await b.has('providers.json'), false)
  assert.ok(seen.some(one => one.op === 'manifest' && one.keys.includes('providers')))
  assert.ok(!seen.some(one => one.op !== 'manifest' && one.keys.includes('providers')))
})

test('a caller unaware of private provider fields cannot clear them, or obtain them without both ticks', async t => {
  const { a, b, idOfB } = await pairedPair(t)
  const conn = await connOf(b, a)
  const kinds = ['providers', 'cards']
  await a.ok(`/api/sync/peers/${idOfB}`, { method: 'PUT', body: { include: kinds } })
  await a.put('cards/c1/card.json', card('c1', 'Lin'))
  const here = { providers: [{ id: 'p', name: 'relay', baseURL: 'https://example.com', headers: { 'X-Credential': 'local' } }] }
  await a.put('providers.json', here)
  const old = (await call(conn, 'manifest', { kinds })).result
  assert.deepEqual(old.kinds, ['cards'])
  assert.ok(old.items['card:c1'])
  assert.equal(old.items.providers, undefined)
  await assert.rejects(call(conn, 'item', { kinds, key: 'providers' }), error => error.status === 403)
  await assert.rejects(call(conn, 'commit', { kinds, key:'providers', delete:true }), error => error.status === 403)
  assert.deepEqual(await a.read('providers.json'), here)
  assert.ok((await peerView(a, idOfB)).problems.some(one => one.key === 'providers'))
  const next = (await call(conn, 'manifest', { kinds, providerSecrets: 1 })).result
  assert.equal(next.providerSecrets, 1)
  assert.ok(next.items.providers)
  assert.equal((await peerView(a, idOfB)).problems.length, 0)
  const item = (await call(conn, 'item', { kinds, key: 'providers', providerSecrets: 1 })).result
  assert.deepEqual(item.doc.providers[0].headers, {})
})

test('a provider moved to another address by a sync does not take this device\'s key there', async t => {
  const { a, b, idOfA, idOfB } = await pairedPair(t)
  for (const [side, id] of [[a, idOfB], [b, idOfA]]) await side.ok(`/api/sync/peers/${id}`, { method: 'PUT', body: { include: [...DEFAULTS, 'providers'] } })
  const provider = (baseURL, apiKey, name = 'relay') => ({ providers: [{ id: 'p1', name, api: 'openai', baseURL, apiKey, headers: { 'x-api-key': `${apiKey}-header`, 'x-plain': apiKey, 'X-Title': '1' }, extraBody: { api_key: apiKey }, models: [] }] })
  await a.put('providers.json', provider('https://first.example/v1', 'key-of-a'))
  await now(b, idOfA)
  const ofA = async () => (await a.read('providers.json')).providers[0]
  await b.put('providers.json', provider('https://first.example/v2', 'key-of-b', 'renamed'))
  await now(b, idOfA)
  assert.deepEqual([(await ofA()).name, (await ofA()).apiKey, (await ofA()).headers['x-api-key']], ['renamed', 'key-of-a', 'key-of-a-header'])
  assert.deepEqual([(await ofA()).headers['x-plain'], (await ofA()).extraBody.api_key], ['key-of-a', 'key-of-a'])
  await b.put('providers.json', provider('https://second.example/v1', 'key-of-b'))
  await now(b, idOfA)
  assert.deepEqual([(await ofA()).baseURL, (await ofA()).apiKey, (await ofA()).headers, (await ofA()).extraBody], ['https://second.example/v1', '', { 'X-Title': '1' }, null])
  // 撤销这次 brings the address back, and the key that was for it.
  const [batch] = await a.ok('/api/sync/history')
  assert.deepEqual((await a.ok(`/api/sync/history/${batch.id}/undo`, { method: 'POST' })).changed, [])
  assert.deepEqual([(await ofA()).baseURL, (await ofA()).apiKey], ['https://first.example/v2', 'key-of-a'])
})

test('the app starts when the sync folder cannot be written, and the window says so', async t => {
  const side = await instance(t, { prepare: root => writeFile(path.join(root, 'sync'), 'in the way') })
  const view = await side.ok('/api/sync')
  assert.match(view.trouble, /sync/)
  assert.equal((await side.ok('/api/cards')).length, 0)
  assert.match(JSON.stringify(await side.ok('/api/diagnostics/report', { method: 'POST', body: {} })), /多端同步/)
  await rm(side.file('sync'))
  assert.equal((await side.ok('/api/sync')).trouble, null)
})

test('what the player saves at the very moment of the write is kept; one item is written by one sync at a time', async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'sync-moment-'))
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 5 }))
  const store = createStore(root)
  await store.init()
  const items = createItems(store, { root: path.join(root, 'sync') })
  const opts = { kinds: new Set(['cards', 'books', 'presets']) }
  for (const [key, save, get] of [['book:x', 'saveBook', 'getBook'], ['preset:x', 'savePreset', 'getPreset'], ['card:x', 'saveCard', 'getCard']]) {
    const value = text => (key === 'card:x' ? card('x', text) : { id: 'x', name: text, entries: [], importedAt: '' })
    await store[save](value('before'))
    // The player's save comes while the sync looks at the document for the last time.
    let saving = null
    const watched = { ...items, docHashNow: async (...args) => {
      const hash = await items.docHashNow(...args)
      saving ??= store[save](value('the player\'s'))
      await new Promise(resolve => setTimeout(resolve, 30))
      return hash
    } }
    const applier = createApplier(store, watched, { root: path.join(root, 'sync') })
    const was = await items.describe(key, opts)
    await applier.applyItem(applier.begin(), key, { doc: value('theirs'), files: {} }, { source: null, opts, expect: was.fp })
    await saving
    assert.equal((await store[get]('x')).name, 'the player\'s', key)
  }
  const applier = createApplier(store, items, { root: path.join(root, 'sync') })
  const { fp } = await items.describe('book:x', opts)
  const both = await Promise.all(['one', 'two'].map(name => applier.applyItem(applier.begin(), 'book:x', { doc: { id: 'x', name, entries: [] }, files: {} }, { source: null, opts, expect: fp })))
  assert.deepEqual(both.map(one => Boolean(one.ok)), [true, false])
  assert.equal((await store.getBook('x')).name, 'one')
})

test('the preset a card\'s new chats use goes with 预设和脚本; one from the workshop stays on its own device, both ways', async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'sync-card-presets-'))
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 5 }))
  const store = createStore(root)
  await store.init()
  const owned = async () => ({ preset: new Set(['wp']) })
  const items = createItems(store, { root: path.join(root, 'sync'), owned })
  await store.saveSettings({ presetId: 'op', scanDepth: 6, cardPresets: { c1: 'wp', c2: 'op' } })
  assert.deepEqual((await items.readDoc('settings', { kinds: new Set(['presets']) })).cardPresets, { c2: 'op' })
  assert.equal((await items.readDoc('settings', { kinds: new Set(['settings']) })).cardPresets, undefined)
  // What comes from the other device: its own picks, and this one's of the workshop's presets kept.
  const opts = { kinds: new Set(['presets', 'settings']) }
  const applier = createApplier(store, items, { root: path.join(root, 'sync'), owned })
  const was = await items.describe('settings', opts)
  const done = await applier.applyItem(applier.begin(), 'settings', { doc: { cardPresets: { c2: 'other', c3: 'op' } }, files: {} }, { source: null, opts, expect: was.fp })
  assert.equal(done.ok, true)
  assert.deepEqual((await store.getSettings()).cardPresets, { c1: 'wp', c2: 'other', c3: 'op' })
})

test('a file that lay beside a damaged card goes over once the card is back', async t => {
  const { a, b, idOfA } = await pairedPair(t)
  await a.put('cards/c1/card.json', card('c1', 'Lin'))
  await now(b, idOfA)
  for (const [bad, good] of [[a, b], [b, a]]) {
    const name = `only-${bad === a ? 'a' : 'b'}.png`
    await bad.put(`cards/c1/${name}`, PNG)
    await bad.put('cards/c1/card.json', '{"id":"c1"')
    await bad.ok('/api/cards')
    assert.equal(await bad.has('cards/c1/card.json'), false)
    await now(b, idOfA)
    await now(b, idOfA)
    for (const side of [bad, good]) assert.deepEqual([(await side.read('cards/c1/card.json')).name, await side.has(`cards/c1/${name}`)], ['Lin', true])
  }
})

test('存档 made on both sides come together without asking; one slot keeps the newer', async t => {
  const { a, b, idOfA } = await pairedPair(t)
  const save = (id, slot, hour, extra = {}) => ({ id, slot, chatId: 'h1', nodeId: 'n1', picture: `${id}.jpg`, savedAt: `2026-12-02T${String(hour).padStart(2, '0')}:00:00.000Z`, ...extra })
  const put = async (side, ...saves) => {
    await side.put('cards/c1/saves.json', { saves })
    for (const name of await readdir(side.file('cards/c1/saves')).catch(() => [])) if (!saves.some(one => one.picture === name)) await rm(side.file(`cards/c1/saves/${name}`))
    for (const one of saves) if (!(await side.has(`cards/c1/saves/${one.picture}`))) await side.put(`cards/c1/saves/${one.picture}`, randomBytes(50))
  }
  await a.put('cards/c1/card.json', card('c1', 'Lin'))
  await put(a, save('s1', '1', 1), save('s2', '2', 1), save('s3', '3', 1))
  await now(b, idOfA)
  // Slot 2 saved over on both, slot 1 emptied on A, slot 3 on B, new ones on each, and ten automatic ones on each.
  const autos = (who, from) => Array.from({ length: 10 }, (_, i) => save(`${who}${i}`, 'auto', from + i))
  await put(a, save('s3', '3', 1), save('a2', '2', 5), save('a4', '4', 5), ...autos('a-auto', 1))
  await put(b, save('s1', '1', 1), save('b2', '2', 6), save('b5', '5', 5), ...autos('b-auto', 6))
  const done = await now(b, idOfA)
  assert.deepEqual([done.conflicts, done.merged, done.errors], [0, 1, []])
  for (const side of [a, b]) {
    const { saves } = await side.read('cards/c1/saves.json')
    assert.deepEqual(saves.filter(one => one.slot !== 'auto').map(one => one.id).sort(), ['a4', 'b2', 'b5'])
    const kept = saves.filter(one => one.slot === 'auto')
    assert.equal(kept.length, 10)
    assert.ok(kept.every(one => one.savedAt >= '2026-12-02T06'))
    assert.deepEqual((await readdir(side.file('cards/c1/saves'))).sort(), saves.map(one => one.picture).sort())
  }
  // The one that gave way is in A's history.
  const [batch] = await a.ok('/api/sync/history')
  assert.match(await readFile(a.file(`sync/history/${batch.id}/files/cards/c1/saves.json`), 'utf8'), /"a2"/)
  assert.deepEqual(await now(b, idOfA).then(next => [next.pulled, next.pushed, next.merged]), [0, 0, 0])
  // Changed beside that on both: asked about, and 合并 puts the 存档 together all the same.
  for (const [side, field] of [[a, 'description'], [b, 'personality']]) {
    await side.put('cards/c1/card.json', { ...(await side.read('cards/c1/card.json')), [field]: 'new' })
    await put(side, ...(await side.read('cards/c1/saves.json')).saves, save(`late-${field}`, side === a ? '7' : '8', 9))
  }
  assert.equal((await now(b, idOfA)).conflicts, 1)
  assert.deepEqual((await b.ok(`/api/sync/peers/${idOfA}/conflict`, { method: 'POST', body: { key: 'card:c1' } })).parts, [])
  await b.ok(`/api/sync/peers/${idOfA}/resolve`, { method: 'POST', body: { key: 'card:c1', action: 'merge' } })
  for (const side of [a, b]) assert.deepEqual((await side.read('cards/c1/saves.json')).saves.map(one => one.slot).filter(slot => slot !== 'auto').sort(), ['2', '4', '5', '7', '8'])
})

test('the base is kept line by line: cut off in the middle of one, it knows less, never more', async t => {
  const { a, b, idOfA } = await pairedPair(t)
  for (let i = 0; i < 8; i++) await a.put(`worldbooks/w${i}.json`, book(`w${i}`))
  await now(b, idOfA)
  const log = await readFile(b.file(`sync/base/${idOfA}.log`), 'utf8')
  assert.equal(log.split('\n').filter(line => line.includes('book:')).length, 8)
  const restarted = async cutTo => instance(t, { prepare: async root => {
    await cp(b.dataRoot, root, { recursive: true })
    await writeFile(path.join(root, 'sync', 'base', `${idOfA}.log`), cutTo)
  } })
  const whole = await restarted(log)
  assert.deepEqual(await now(whole, idOfA).then(done => [done.pulled, done.pushed, done.conflicts, done.errors]), [0, 0, 0, []])
  const torn = await restarted(log.slice(0, -40))
  await torn.put('worldbooks/w0.json', { ...book('w0'), name: 'changed after' })
  assert.deepEqual(await now(torn, idOfA).then(done => [done.pulled, done.pushed, done.deleted, done.conflicts]), [0, 1, 0, 0])
  assert.equal((await a.read('worldbooks/w0.json')).name, 'changed after')
  // What was added after the torn line is read too.
  const again = await instance(t, { prepare: root => cp(torn.dataRoot, root, { recursive: true }) })
  assert.deepEqual(await now(again, idOfA).then(done => [done.pulled, done.pushed, done.conflicts]), [0, 0, 0])
})

test('只同步选中的卡 as ticked on the listening side holds for every call; a file is not the document in other letters', async t => {
  const { a, b, idOfB } = await pairedPair(t)
  for (const id of ['c1', 'c2']) {
    await a.put(`cards/${id}/card.json`, card(id, id))
    await a.put(`chats/h-${id}.json`, chat(`h-${id}`, id, nodes('hi')))
  }
  const conn = await connOf(b, a)
  const ask = (op, args, payload) => call(conn, op, { kinds: DEFAULTS, ...args }, payload)
  const fps = {}
  for (const key of ['card:c1', 'card:c2', 'chat:h-c2']) fps[key] = (await ask('item', { key })).result.fp
  await a.ok(`/api/sync/peers/${idOfB}`, { method: 'PUT', body: { cards: ['c1'] } })
  const refused = error => error.status === 403
  for (const key of ['card:c2', 'chat:h-c2']) {
    await assert.rejects(ask('item', { key }), refused)
    await assert.rejects(ask('has', { key, hashes: [] }), refused)
    await assert.rejects(ask('mend', { key, files: {} }), refused)
    await assert.rejects(ask('commit', { key, expect: fps[key], delete: true }), refused)
  }
  // Nor a chat moved to another card, or a new one of it.
  await assert.rejects(ask('commit', { key: 'chat:new', expect: null, doc: chat('new', 'c2', nodes('x')), files: {}, base: {} }), refused)
  assert.ok(await a.has('cards/c2/card.json') && await a.has('chats/h-c2.json'))
  assert.equal((await ask('item', { key: 'card:c1' })).result.doc.name, 'c1')
  for (const rel of ['cards/c1/CARD.JSON', 'cards/c1/card.json.', 'cards/c1/card.json ', 'cards/c1/Card.json']) assert.equal(relBelongs('card:c1', rel), false, rel)
})

test('only the cards ticked: no drafts, no order of the list, and of what frames keep only theirs and that of what is ticked beside', async t => {
  const { a, b, idOfA, idOfB } = await pairedPair(t)
  const store = (owner, value) => [`frame-storage/${frameStorageName(owner)}`, { owner, data: { k: value } }]
  const fill = async (x, by) => {
    for (const id of ['c1', 'c2']) {
      await x.put(...store(id, by))
      await x.put(`forge/${by}-${id}.json`, { id: `${by}-${id}`, name: by })
    }
    await x.put(...store(`preset:${by}`, by))
  }
  for (const id of ['c1', 'c2']) await a.put(`cards/${id}/card.json`, card(id, id))
  await a.put('card-order.json', ['c2', 'c1'])
  await fill(a, 'a')
  const now = () => b.ok(`/api/sync/peers/${idOfA}/now`, { method: 'POST' })
  const has = (x, owner) => x.has(store(owner)[0])
  await b.ok(`/api/sync/peers/${idOfA}`, { method: 'PUT', body: { cards: ['c1'], include: ['cards', 'chats'] } })
  assert.deepEqual((await now()).errors, [])
  assert.deepEqual([await b.has('cards/c1/card.json'), await has(b, 'c1')], [true, true])
  assert.deepEqual([await b.has('cards/c2/card.json'), await has(b, 'c2'), await has(b, 'preset:a'), await b.has('forge/a-c1.json'), await b.has('card-order.json')], [false, false, false, false, false])
  // Not given by name either.
  const conn = await connOf(b, a)
  await a.ok(`/api/sync/peers/${idOfB}`, { method: 'PUT', body: { cards: ['c1'] } })
  for (const key of [`frame:${frameStorageName('c2')}`, 'draft:a-c1', 'file:card-order.json']) await assert.rejects(call(conn, 'item', { key, kinds: ['cards'] }), error => error.status === 403)
  // The other way, with what this side has of its own; the presets ticked bring what their frames keep.
  await b.put('forge/b-c1.json', { id: 'b-c1', name: 'b' })
  await b.put(...store('c3', 'b'))
  await b.ok(`/api/sync/peers/${idOfA}`, { method: 'PUT', body: { include: ['cards', 'chats', 'presets'] } })
  assert.deepEqual((await now()).errors, [])
  assert.deepEqual([await a.has('forge/b-c1.json'), await has(a, 'c3'), await has(b, 'preset:a')], [false, false, true])
})

test('cards ticked after everything was synced: what is no longer in step is deleted on neither side, whichever deletes it', async t => {
  const { a, b, idOfA, idOfB } = await pairedPair(t)
  const frame = owner => `frame-storage/${frameStorageName(owner)}`
  for (const id of ['c1', 'c2']) {
    await a.put(`cards/${id}/card.json`, card(id, id))
    await a.put(frame(id), { owner: id, data: { k: '1' } })
    await a.put(`forge/d-${id}.json`, { id: `d-${id}`, name: id })
  }
  const now = () => b.ok(`/api/sync/peers/${idOfA}/now`, { method: 'POST' })
  await now()
  assert.ok(await b.has(frame('c2')) && await b.has('forge/d-c2.json'))
  await a.ok(`/api/sync/peers/${idOfB}`, { method: 'PUT', body: { cards: ['c1'] } })
  await rm(b.file(frame('c2')))
  await rm(b.file('forge/d-c1.json'))
  await rm(a.file('forge/d-c2.json'))
  await rm(b.file(frame('c1')))
  const done = await now()
  assert.deepEqual([done.errors, done.held], [[], 0])
  assert.deepEqual([await a.has(frame('c2')), await a.has('forge/d-c1.json'), await b.has('forge/d-c2.json')], [true, true, true])
  // The ticked card's own is still in step.
  assert.equal(await a.has(frame('c1')), await b.has(frame('c1')))
  assert.deepEqual([(await now()).pulled, (await now()).pushed], [0, 0])
})

test('only the cards ticked, with a version before 4.0.1: it is not told that its drafts and what other cards\' frames keep are gone', async t => {
  const { a, b, idOfB } = await pairedPair(t)
  const frame = owner => `frame-storage/${frameStorageName(owner)}`
  await a.put('cards/c1/card.json', card('c1', 'c1'))
  await a.ok(`/api/sync/peers/${idOfB}`, { method: 'PUT', body: { cards: ['c1'] } })
  const conn = await connOf(b, a)
  const kinds = ['cards', 'chats']
  // It sends them all the same, and they are taken; then they are deleted here.
  const send = async (rel, key, doc) => {
    const { result } = await call(conn, 'commit', { key, expect: null, doc, files: {}, base: { other: 'x', parts: {} }, batch: 'b1', kinds })
    assert.equal(result.ok, true)
    assert.ok(await a.has(rel))
    await rm(a.file(rel))
  }
  await send(frame('c1'), `frame:${frameStorageName('c1')}`, { owner: 'c1', data: { k: '1' } })
  await send(frame('c2'), `frame:${frameStorageName('c2')}`, { owner: 'c2', data: { k: '1' } })
  const { result } = await call(conn, 'manifest', { kinds, cards: null })
  assert.deepEqual(result.gone, [`frame:${frameStorageName('c1')}`])
})

test('a chat is sent as of one moment: never a message with a picture that is not among its files', async t => {
  const { a, b } = await pairedPair(t)
  await a.put('chats/h1.json', withPicture('h1', { file: 'p0.png' }))
  await a.put('media/h1/p0.png', PNG)
  const conn = await connOf(b, a)
  let drawing = true
  const drawn = (async () => {
    for (let i = 1; drawing && i < 200; i++) {
      await new Promise(resolve => setTimeout(resolve, 5))
      await a.put(`media/h1/p${i}.png`, PNG)
      await a.app.store.withChat('h1', async () => {
        const value = await a.app.store.getChat('h1')
        value.nodes.n1.media.images = [...value.nodes.n1.media.images.slice(-5), { file: `p${i}.png` }]
        await a.app.store.saveChat(value)
      })
    }
  })()
  try {
    for (let i = 0; i < 200 && drawing; i++) {
      const item = await call(conn, 'item', { key: 'chat:h1', kinds: DEFAULTS }).then(answer => answer.result, error => {
        assert.equal(error.code, 'changing')
        return null
      })
      for (const image of item?.doc.nodes.n1.media.images ?? []) assert.ok(item.files[`media/h1/${image.file}`], image.file)
    }
  } finally {
    drawing = false
    await drawn
  }
})

// ─── The recheck of 3e74de4 ───────────────────────────────────────────────────

test('turns played since the last sync outlive a few zero bytes in the chat; anything else mended is asked about', async t => {
  const { a, b, idOfA } = await pairedPair(t)
  for (const [side, id] of [[a, 'on-a'], [b, 'on-b']]) {
    await a.put(`chats/${id}.json`, chat(id, 'c1', nodes('hello there', 'yo')))
    await now(b, idOfA)
    const played = chat(id, 'c1', nodes('hello there', 'yo', ...Array.from({ length: 10 }, (_, i) => `turn ${i} played since`)), { title: 'renamed', updatedAt: '2026-12-04T00:00:00.000Z' })
    // One run in a new turn, one in an old message, one in the name of the field that says whose chat it is.
    await side.put(`chats/${id}.json`, JSON.stringify(played).replace('turn 9 played', '\u0000\u0000\u0000\u0000 9 played').replace('hello there', 'hel\u0000\u0000\u0000\u0000here').replace('"cardId"', '"car\u0000\u0000\u0000"'))
    const done = await now(b, idOfA)
    assert.deepEqual([done.merged, done.conflicts, done.errors], [1, 0, []])
    for (const one of [a, b]) {
      const kept = await one.read(`chats/${id}.json`)
      const texts = Object.values(kept.nodes).map(node => node.text)
      for (let i = 0; i < 9; i++) assert.ok(texts.includes(`turn ${i} played since`))
      assert.ok(texts.includes(' 9 played since'))
      // The old message whole in its place, what was left of it beside it, the reading place at the newest turn.
      assert.deepEqual([kept.nodes.n0.text, texts.includes('helhere'), kept.nodes.n1.sel], ['hello there', true, 'n2'])
      assert.deepEqual([kept.cardId, kept.title], ['c1', 'renamed'])
    }
    assert.deepEqual(await now(b, idOfA).then(next => [next.pulled, next.pushed, next.merged]), [0, 0, 0])
  }
  await a.put('worldbooks/w1.json', { ...book('w1', { uid: '0', content: 'a long entry' }), description: 'old' })
  await now(b, idOfA)
  for (const side of [a, b]) {
    const text = JSON.stringify({ ...book('w1', { uid: '0', content: 'a long entry' }), description: `new on ${side === a ? 'a' : 'b'}` })
    await side.put('worldbooks/w1.json', text.replace('long', '\u0000\u0000\u0000\u0000'))
    assert.deepEqual(await now(b, idOfA).then(done => [done.conflicts, done.pulled, done.pushed]), [1, 0, 0])
    // 合并 shows what differs, though only one side changed.
    assert.equal((await b.ok(`/api/sync/peers/${idOfA}/conflict`, { method: 'POST', body: { key: 'book:w1' } })).parts.length, 2)
    const picks = { '["k:entries","e:0"]': side === a ? 'mine' : 'theirs', '["k:description"]': side === a ? 'theirs' : 'mine' }
    await b.ok(`/api/sync/peers/${idOfA}/resolve`, { method: 'POST', body: { key: 'book:w1', action: 'merge', picks } })
    for (const one of [a, b]) {
      const kept = await one.read('worldbooks/w1.json')
      assert.deepEqual([kept.entries[0].content, kept.description], ['a long entry', `new on ${side === a ? 'a' : 'b'}`])
    }
  }
})

test('a card left out of 只同步选中的卡 and deleted on one side comes back when it is ticked again', async t => {
  const ids = Array.from({ length: 12 }, (_, i) => `k${i}`)
  for (const onPhone of [true, false]) for (const syncedBetween of [true, false]) {
    const { a, b, idOfA, idOfB } = await pairedPair(t)
    const tick = (device, cards) => (onPhone ? device.ok(`/api/sync/peers/${idOfA}`, { method: 'PUT', body: { cards } }) : a.ok(`/api/sync/peers/${idOfB}`, { method: 'PUT', body: { cards } }))
    for (const id of ids) {
      await a.put(`cards/${id}/card.json`, card(id, id))
      await a.put(`cards/${id}/saves.json`, { saves: [{ id: 's', slot: '1' }] })
      await a.put(`chats/h-${id}.json`, chat(`h-${id}`, id, nodes('hi', 'yo')))
      await a.put(`guides/h-${id}.json`, { chatId: `h-${id}`, turns: [] })
    }
    await now(b, idOfA)
    await tick(b, ids.slice(0, 10))
    if (syncedBetween) await now(b, idOfA)
    // k10 deleted on the phone, k11 on the computer.
    for (const [side, id] of [[b, 'k10'], [a, 'k11']]) {
      await side.ok(`/api/cards/${id}`, { method: 'DELETE' })
      await side.ok(`/api/chats/h-${id}`, { method: 'DELETE' })
    }
    if (syncedBetween) assert.equal((await now(b, idOfA)).deleted, 0)
    // The phone's app started again in between: what it forgot is in the base it reads.
    const phone = await instance(t, { prepare: root => cp(b.dataRoot, root, { recursive: true }) })
    await tick(phone, null)
    const done = await now(phone, idOfA)
    const what = `${onPhone ? 'ticked on the phone' : 'ticked on the computer'}, ${syncedBetween ? 'synced' : 'not synced'} in between`
    assert.deepEqual([done.deleted, done.held, done.conflicts], [0, 0, 0], what)
    for (const [side, id] of [[a, 'k10'], [phone, 'k10'], [a, 'k11'], [phone, 'k11']]) {
      for (const rel of [`cards/${id}/card.json`, `cards/${id}/saves.json`, `chats/h-${id}.json`, `guides/h-${id}.json`]) assert.ok(await side.has(rel), `${rel} (${what})`)
    }
    // A card that was ticked all along is deleted as ever.
    await phone.ok('/api/cards/k0', { method: 'DELETE' })
    assert.equal((await now(phone, idOfA)).deleted, 1)
  }
})

test('the automatic sync does not end the app when the pairings cannot be read', async t => {
  const side = await instance(t, { prepare: root => mkdir(path.join(root, 'sync', 'peers.json'), { recursive: true }) })
  await side.app.sync.syncAll('start')
  assert.match((await side.ok('/api/sync')).trouble, /sync/)
})

test('a list damaged and then written anew, short, does not take the place of the whole one', async t => {
  const { a, b, idOfA } = await pairedPair(t)
  const saves = Array.from({ length: 12 }, (_, i) => ({ id: `s${i}`, slot: String(i + 1), savedAt: '2026-12-01T00:00:00.000Z' }))
  for (const [bad, good, id] of [[a, b, 'c1'], [b, a, 'c2']]) {
    await a.put(`cards/${id}/card.json`, card(id, 'Lin'))
    await a.put(`cards/${id}/saves.json`, { saves })
    await a.put(`chats/h-${id}.json`, chat(`h-${id}`, id, nodes('hi', 'yo')))
    await a.put(`guides/h-${id}.json`, { chatId: `h-${id}`, turns: [1, 2, 3] })
    await now(b, idOfA)
    // As the app does it: moved aside as it is read, then saved with what came after.
    for (const [rel, value] of [[`cards/${id}/saves.json`, { saves: [{ id: 'after', slot: 'auto', savedAt: '2026-12-05T00:00:00.000Z' }] }], [`guides/h-${id}.json`, { chatId: `h-${id}`, turns: [9] }]]) {
      await bad.put(`${rel}.bad-${Date.now()}`, Buffer.alloc(100))
      await bad.put(rel, value)
    }
    assert.deepEqual(await now(b, idOfA).then(done => [done.conflicts, done.errors]), [0, []])
    for (const side of [bad, good]) {
      assert.equal((await side.read(`cards/${id}/saves.json`)).saves.length, 13)
      assert.deepEqual((await side.read(`guides/h-${id}.json`)).turns, [1, 2, 3])
    }
  }
  const list = (...names) => ({ defaultId: 'x0', items: names.map((name, i) => ({ id: `x${i}`, name, title: '', description: name })), cards: {} })
  await a.put('personas.json', list('one', 'two', 'three'))
  await now(b, idOfA)
  await a.put(`personas.json.bad-${Date.now()}`, Buffer.alloc(100))
  await a.put('personas.json', list('new'))
  assert.equal((await now(b, idOfA)).conflicts, 1)
  assert.equal((await b.read('personas.json')).items.length, 3)
})

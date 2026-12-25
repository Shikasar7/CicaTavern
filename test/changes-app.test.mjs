// 改动和回收站 through the app (server/http.mjs, routes/changes.mjs): what 删除 leaves behind and brings back, a script's
// change to a preset taken back with the open chat's prefix, a plugin's own changes only, and the bin beside sync and backup.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { existsSync } from 'node:fs'
import { readdir, rm } from 'node:fs/promises'
import path from 'node:path'
import { zipEntries } from '../web/shared/zip.js'
import { PNG, card, instance, pairedPair } from './sync-helpers.mjs'
import { writeCardPng } from '../server/cards.mjs'

const presetFile = name => ({
  name,
  prompts: [
    { identifier: 'main', name: '主提示', role: 'system', content: '你是叙述者。' },
    { identifier: 'chatHistory', name: 'Chat History', marker: true },
    { identifier: 'style', name: '文风', role: 'system', content: '写得简短。' },
  ],
  prompt_order: [{ character_id: 100001, order: [{ identifier: 'main', enabled: true }, { identifier: 'style', enabled: true }, { identifier: 'chatHistory', enabled: true }] }],
})
const upload = (json, filename) => ({ method: 'POST', body: { filename, data: Buffer.from(JSON.stringify(json)).toString('base64') } })

async function tavern(t) {
  const app = await instance(t)
  const made = await app.ok('/api/cards/import', upload({ spec: 'chara_card_v2', data: { name: '阿青', first_mes: '雨停了。', description: '剑客' } }, 'c.json'))
  const preset = await app.ok('/api/presets/import', upload(presetFile('细写'), 'p.json'))
  const book = await app.ok('/api/worldbooks/import', upload({ name: '江湖', entries: { 0: { uid: 0, key: ['灯'], content: '常驻的设定', constant: true } } }, 'w.json'))
  await app.ok('/api/settings', { method: 'PUT', body: { presetId: preset.id } })
  await app.ok(`/api/cards/${made.id}/worldbooks`, { method: 'PUT', body: { ids: [book.id] } })
  const chat = await app.ok('/api/chats', { method: 'POST', body: { cardId: made.id } })
  return { ...app, card: made, preset, book, chat }
}
/** A chat's prefix as it is kept. */
const promptOf = (app, id) => app.read(`chats/${id}.json`).then(chat => chat.systemPrompt)
/** A script of `by`'s frame writes the preset's 文风. */
async function scriptWrites({ ok, preset, chat }, content, by) {
  const { inUse } = await ok(`/api/chats/${chat.id}/th-preset`)
  inUse.prompts.find(p => p.id === 'style').content = content
  return ok(`/api/chats/${chat.id}/th-preset`, { method: 'PUT', body: { name: preset.name, preset: inUse, ...(by ? { by } : {}) } })
}

test('a script\'s change to a preset is said with whose it is, and taken back with the chat\'s prefix', async t => {
  const place = await tavern(t)
  const { ok, call, card: made, preset, chat } = place
  const before = [await promptOf(place, chat.id), await place.read(`presets/${preset.id}.json`)]
  const answer = await scriptWrites(place, '脚本写的文风', made.id)
  assert.deepEqual([answer.change.by, answer.change.items], [{ kind: 'card', id: made.id, name: '阿青' }, [{ key: `preset:${preset.id}`, op: 'edit', label: '细写' }]])
  assert.match(await promptOf(place, chat.id), /脚本写的文风/)
  assert.deepEqual((await ok('/api/changes?by=card')).map(one => one.id), [answer.change.id])
  // The page need not say which chat: the one it was done in follows.
  const undone = await ok(`/api/changes/${answer.change.id}/undo`, { method: 'POST', body: {} })
  assert.equal(undone.chat, undefined)
  assert.deepEqual([await promptOf(place, chat.id), await place.read(`presets/${preset.id}.json`)], before)
  // Again, with the open chat said: it comes back as it is now.
  const second = await ok(`/api/changes/${undone.changeId}/undo`, { method: 'POST', body: { chatId: chat.id } })
  assert.equal(second.chat.id, chat.id)
  assert.match(await promptOf(place, chat.id), /脚本写的文风/)
  // Changed by the player since: asked, both texts shown, and no failure in the log.
  await ok(`/api/presets/${preset.id}`, { method: 'PUT', body: { prompts: [{ id: 'style', content: '玩家写的文风' }] } })
  const asked = await call(`/api/changes/${answer.change.id}/undo`, { method: 'POST', body: { chatId: chat.id } })
  assert.deepEqual([asked.status, asked.body.code, asked.body.conflicts[0].now, asked.body.conflicts[0].before], [409, 'changed', '玩家写的文风', '写得简短。'])
  assert.equal((await ok(`/api/presets/${preset.id}`)).prompts.find(p => p.id === 'style').content, '玩家写的文风')
  await ok(`/api/changes/${answer.change.id}/undo`, { method: 'POST', body: { chatId: chat.id, conflicts: 'before' } })
  assert.equal(await promptOf(place, chat.id), before[0])
  assert.equal((await call('/api/changes/nosuch/undo', { method: 'POST', body: {} })).body.code, 'gone')
})

test('a frame sees and takes back its own changes only, and never over the player\'s', async t => {
  const place = await tavern(t)
  const { ok, call, card: made, preset } = place
  const mine = (await scriptWrites(place, '甲', `preset:${preset.id}`)).change
  const other = (await scriptWrites(place, '乙', made.id)).change
  assert.deepEqual((await ok(`/api/changes?owner=${encodeURIComponent(`preset:${preset.id}`)}`)).map(one => one.id), [mine.id])
  const refused = await call(`/api/changes/${other.id}/undo`, { method: 'POST', body: { owner: `preset:${preset.id}` } })
  assert.deepEqual([refused.status, refused.body.code], [404, 'not-found'])
  assert.equal((await call(`/api/changes/${mine.id}/undo`, { method: 'POST', body: { owner: `preset:${preset.id}` } })).body.code, 'changed')
  assert.equal((await call(`/api/changes/${mine.id}/undo`, { method: 'POST', body: { owner: `preset:${preset.id}`, conflicts: 'before' } })).body.code, 'invalid')
  // Its own undoing it takes back too, another's not.
  const taken = await ok(`/api/changes/${other.id}/undo`, { method: 'POST', body: { owner: made.id } })
  assert.equal((await call(`/api/changes/${taken.changeId}/undo`, { method: 'POST', body: { owner: `preset:${preset.id}` } })).body.code, 'not-found')
  await ok(`/api/changes/${taken.changeId}/undo`, { method: 'POST', body: { owner: made.id } })
  assert.equal((await ok(`/api/presets/${preset.id}`)).prompts.find(p => p.id === 'style').content, '乙')
  await ok('/api/changes/undo-all', { method: 'POST', body: { by: `card:${made.id}` } })
  assert.equal((await ok(`/api/presets/${preset.id}`)).prompts.find(p => p.id === 'style').content, '甲')
})

test('a deleted card, preset, lorebook and persona: chats stay and go on, and everything is back with them', async t => {
  const model = createServer(async (req, res) => {
    for await (const _ of req);
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ choices: [{ message: { content: '她点头。' }, finish_reason: 'stop' }], usage: { prompt_tokens: 1, completion_tokens: 1 } }))
  })
  await new Promise(resolve => model.listen(0, '127.0.0.1', resolve))
  t.after(() => (model.closeAllConnections(), model.close()))
  const place = await tavern(t)
  const { ok, call, card: made, preset, book, chat, base, has, read } = place
  const provider = await ok('/api/providers', { method: 'POST', body: { name: '本机', api: 'openai-completions', baseURL: `http://127.0.0.1:${model.address().port}/v1`, apiKey: 'sk', models: ['w'] } })
  await ok('/api/settings', { method: 'PUT', body: { model: `${provider.id}/w` } })
  const turn = async () => {
    const { path: nodes } = await ok(`/api/chats/${chat.id}`)
    const res = await fetch(`${base}/api/chats/${chat.id}/turn`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: JSON.stringify({ parentId: nodes.at(-1).id, input: '你好' }) })
    assert.match(await res.text(), /"type":"done"/)
  }
  const story = async () => JSON.stringify((await read(`chats/${chat.id}.json`)).nodes)
  const persona = (await ok('/api/personas', { method: 'POST', body: { name: '小雨', description: '常客' } })).item
  await ok(`/api/chats/${chat.id}/picks`, { method: 'POST', body: { personaId: persona.id } })
  // Its own talks go with it, and what its frames kept.
  await place.put(`forge/edits/edit-${made.id}.json`, { id: `edit-${made.id}`, kind: 'card', turns: [] })
  await place.put(`plot-drafts/card-${made.id}.json`, { key: `card-${made.id}` })
  await ok('/api/frame-storage/change', { method: 'POST', body: { owner: made.id, changes: [{ key: 'k', value: 'v' }] } })
  const files = async () => (await readdir(place.dataRoot, { recursive: true })).filter(rel => rel.includes(made.id) && !rel.startsWith('changes')).sort()
  const had = await files()
  const nodes = await story()

  for (const [url, key] of [[`/api/presets/${preset.id}`, `preset:${preset.id}`], [`/api/worldbooks/${book.id}`, `book:${book.id}`], [`/api/personas/${persona.id}`, `persona:${persona.id}`]]) {
    const { changeId } = await ok(url, { method: 'DELETE' })
    assert.equal((await ok('/api/trash'))[0].items[0].key, key)
    // The story goes on without it.
    assert.equal((await ok(`/api/chats/${chat.id}`)).id, chat.id)
    const restored = await ok(`/api/trash/${changeId}/restore`, { method: 'POST', body: { chatId: chat.id } })
    assert.deepEqual(restored.restored.map(one => one.key), [key])
  }
  assert.equal((await ok(`/api/settings`)).presetId, preset.id)
  assert.deepEqual((await read(`cards/${made.id}/card.json`)).worldbookIds, [book.id])
  assert.equal(await story(), nodes)
  assert.deepEqual((await ok(`/api/frame-storage/owner?owner=${made.id}`)).data, { k: 'v' })

  await ok(`/api/presets/${preset.id}`, { method: 'DELETE' })
  await ok(`/api/worldbooks/${book.id}`, { method: 'DELETE' })
  await turn()
  assert.equal((await read(`chats/${chat.id}.json`)).presetId, preset.id, 'the chat goes on with the prefix it has')
  const { changeId } = await ok(`/api/cards/${made.id}`, { method: 'DELETE' })
  assert.equal((await call(`/api/cards/${made.id}/edit`)).status, 404)
  assert.equal(await has(`chats/${chat.id}.json`), true)
  assert.deepEqual(await files(), [])
  for (const one of await ok('/api/trash')) await ok(`/api/trash/${one.id}/restore`, { method: 'POST', body: {} })
  assert.deepEqual(await files(), had)
  assert.equal((await ok(`/api/chats?cardId=${made.id}`)).length, 1)
  assert.deepEqual((await ok(`/api/frame-storage/owner?owner=${made.id}`)).data, { k: 'v' })
  await turn()
  assert.deepEqual(await ok('/api/trash'), [])
  await assert.rejects(ok(`/api/trash/${changeId}/restore`, { method: 'POST', body: {} }), /gone/)
})

test('a persona taken back is the player\'s name in the open chat too; not while a reply is being written', async t => {
  const place = await tavern(t)
  const { ok, call, chat, app } = place
  const { item } = await ok('/api/personas', { method: 'POST', body: { name: '小雨', description: '常客' } })
  await ok(`/api/chats/${chat.id}/picks`, { method: 'POST', body: { personaId: item.id } })
  // As library-writes will: a plugin's change to it, in this chat.
  const { changes } = app
  const { changeId } = await changes.run({ by: { kind: 'plugin', id: 'p', name: '插件' }, chatId: chat.id }, op => op.edit(`persona:${item.id}`, one => ({ ...one, name: '大雨', description: '改了' })))
  await ok(`/api/chats/${chat.id}/picks`, { method: 'POST', body: { personaId: item.id } })
  assert.match(await promptOf(place, chat.id), /大雨/)
  const { isRunning } = app.engine
  app.engine.isRunning = id => id === chat.id
  const busy = await call(`/api/changes/${changeId}/undo`, { method: 'POST', body: {} })
  assert.deepEqual([busy.status, busy.body.code], [409, 'busy'])
  assert.equal((await ok('/api/personas')).items.find(one => one.id === item.id).name, '大雨')
  // A reply in a chat that has nothing to do with it does not stand in the way.
  const other = await changes.run({ by: { kind: 'plugin', id: 'q', name: '乙' } }, op => op.create('persona:other', { name: '别人' }))
  await ok(`/api/changes/${other.changeId}/undo`, { method: 'POST', body: { chatId: chat.id } })
  app.engine.isRunning = isRunning
  await ok(`/api/changes/${changeId}/undo`, { method: 'POST', body: {} })
  const saved = await place.read(`chats/${chat.id}.json`)
  assert.equal(saved.names.user, '小雨')
  assert.match(saved.systemPrompt, /「小雨」/)
})

test('the bin is emptied for good; the default persona is not deleted', async t => {
  const { ok, call, card: made, preset, dataRoot } = await tavern(t)
  await ok(`/api/cards/${made.id}`, { method: 'DELETE' })
  await ok(`/api/presets/${preset.id}`, { method: 'DELETE' })
  assert.equal((await ok('/api/storage')).others.some(one => one.part === 'bin'), true)
  assert.deepEqual(await ok('/api/trash', { method: 'DELETE' }), { removed: 2 })
  assert.deepEqual(await ok('/api/trash'), [])
  assert.deepEqual((await readdir(path.join(dataRoot, 'changes'))), [])
  assert.equal((await call('/api/personas/default', { method: 'DELETE' })).status, 400)
})

test('deleted here and synced, brought back here and synced: both devices have it; the records stay where they were made', async t => {
  const prepareA = async root => {
    const { mkdir, writeFile } = await import('node:fs/promises')
    await mkdir(path.join(root, 'cards', 'c1'), { recursive: true })
    await writeFile(path.join(root, 'cards', 'c1', 'card.json'), JSON.stringify(card('c1', '阿青'), null, 1))
    await writeFile(path.join(root, 'cards', 'c1', 'avatar.png'), writeCardPng(PNG, { data: { name: '阿青' } }))
  }
  const { a, b, idOfA } = await pairedPair(t, { prepareA })
  const sync = () => b.ok(`/api/sync/peers/${idOfA}/now`, { method: 'POST' })
  await sync()
  assert.equal(await b.has('cards/c1/card.json'), true)
  const { changeId } = await a.ok('/api/cards/c1', { method: 'DELETE' })
  await sync()
  assert.deepEqual([await a.has('cards/c1/card.json'), await b.has('cards/c1/card.json')], [false, false])
  assert.equal(existsSync(path.join(b.dataRoot, 'changes')), false)
  await a.ok(`/api/trash/${changeId}/restore`, { method: 'POST', body: {} })
  await sync()
  assert.deepEqual([await a.has('cards/c1/avatar.png'), await b.has('cards/c1/avatar.png')], [true, true])
  await sync()
  assert.equal((await b.read('cards/c1/card.json')).name, '阿青')
})

test('a backup has none of it, and bringing one in leaves the bin alone', async t => {
  const { ok, base, preset, card: made } = await tavern(t)
  await ok(`/api/presets/${preset.id}`, { method: 'DELETE' })
  const made2 = await ok('/api/backup/export', { method: 'POST', body: { include: ['cards', 'chats', 'books', 'presets', 'lists', 'settings'] } })
  const zip = Buffer.from(await (await fetch(base + made2.path)).arrayBuffer())
  const names = zipEntries(zip).map(entry => entry.name)
  assert.equal(names.some(name => name.includes('changes')), false)
  assert.equal(names.some(name => name.includes(`cards/${made.id}/card.json`)), true)
  assert.equal((await ok('/api/trash')).length, 1)
})

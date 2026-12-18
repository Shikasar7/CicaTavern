// 开场白的变量宏 (plans/58 第 1.4 节): on the new macro rules an opening's {{setvar}}, {{incvar}}, {{setglobalvar}} run
// once, at the start and at a switch of opening, and its {{getvar}} are read then and kept in its text. A switch takes
// back what the last opening wrote first (A → B → A adds nothing up, B is left with nothing of A's); an app-wide
// variable changed since is left as it is, and said. A chat on the old rules: as before.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { undoOpeningWrites } from '../server/chats.mjs'
import { createApp } from '../server/http.mjs'

test('taken back where it still holds what the opening wrote', () => {
  const writes = [
    { scope: 'local', name: '次数', had: false, before: null, after: 1 },
    { scope: 'local', name: '心情', had: true, before: '平', after: '好' },
    { scope: 'global', name: '周目', had: true, before: 1, after: 2 },
  ]
  assert.deepEqual(undoOpeningWrites(writes, { 次数: 1, 心情: '好', 别的: 3 }, { 周目: 2 }), { frameVars: { 心情: '平', 别的: 3 }, globalVars: { 周目: 1 }, kept: [] })
  assert.deepEqual(undoOpeningWrites(writes, { 次数: 1, 心情: '好' }, { 周目: 5 }), { frameVars: { 心情: '平' }, globalVars: { 周目: 5 }, kept: ['周目'] }, 'changed since: left')
})

test('a chat: run at the start, read into the text; A → B → A adds nothing up; an app-wide one changed meanwhile is left', async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'tavern-opening-macros-'))
  const app = createApp({ dataRoot: root, proxy: 'off', edition: 'release' })
  const server = await app.listen({ port: 0 })
  t.after(async () => {
    app.network?.stop()
    server.closeAllConnections?.()
    server.close()
    await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  })
  const base = `http://127.0.0.1:${server.address().port}`
  const send = (p, body, method = 'POST') => fetch(base + p, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: body === undefined ? undefined : JSON.stringify(body) })
  const A = '第{{incvar::次数}}次来，{{setvar::名::阿青}}叫{{getvar::名}}。{{setglobalvar::周目::A}}'
  const B = '换了一个开场。'
  const card = await (await send('/api/cards/import', { filename: 'c.json', data: Buffer.from(JSON.stringify({ spec: 'chara_card_v2', data: { name: '小雨', first_mes: A, alternate_greetings: [B], extensions: {} } })).toString('base64') })).json()
  const created = await (await send('/api/chats', { cardId: card.id })).json()
  const chatOf = () => app.store.getChat(created.id)
  let chat = await chatOf()
  assert.equal(chat.nodes.root.text, '第1次来，叫阿青。', 'run once, the read kept in the text')
  assert.deepEqual(chat.frameVars, { 次数: 1, 名: '阿青' })
  assert.equal((await app.store.getSettings()).globalVars.周目, 'A')
  const open = index => send(`/api/chats/${created.id}/opening`, { index })
  assert.equal((await open(1)).status, 200)
  chat = await chatOf()
  assert.equal(chat.nodes.root.text, B)
  assert.deepEqual(chat.frameVars ?? {}, {}, 'B has nothing of A\'s')
  assert.equal((await app.store.getSettings()).globalVars.周目, undefined)
  assert.equal((await open(0)).status, 200)
  chat = await chatOf()
  assert.equal(chat.nodes.root.text, '第1次来，叫阿青。', 'A again: not 2')
  assert.deepEqual(chat.frameVars, { 次数: 1, 名: '阿青' })
  // The app-wide one changed by someone else meanwhile: left as it is, and said.
  await app.store.updateSettings(() => ({ globalVars: { 周目: '别人改的' } }))
  assert.equal((await open(1)).status, 200)
  chat = await chatOf()
  assert.equal((await app.store.getSettings()).globalVars.周目, '别人改的')
  assert.deepEqual(chat.nodes.root.openingKept, ['周目'])
  assert.deepEqual(chat.frameVars ?? {}, {})
  // A chat on the old rules: the macros as before (left in the text, nothing written).
  const old = await chatOf()
  delete old.macroPolicy
  delete old.openingWrites
  await app.store.saveChat(old)
  assert.equal((await open(0)).status, 200)
  chat = await chatOf()
  assert.match(chat.nodes.root.text, /\{\{incvar::次数\}\}/)
  assert.equal(chat.openingWrites, undefined)
})

test('a switch takes its app-wide variables back from what is saved now: another chat\'s write in the meantime stays', async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'tavern-opening-race-'))
  const app = createApp({ dataRoot: root, proxy: 'off', edition: 'release' })
  const server = await app.listen({ port: 0 })
  t.after(async () => {
    app.network?.stop()
    server.closeAllConnections?.()
    server.close()
    await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  })
  const base = `http://127.0.0.1:${server.address().port}`
  const send = (p, body) => fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: JSON.stringify(body) })
  await app.store.updateSettings(() => ({ globalVars: { 别的: 1 } }))
  const card = await (await send('/api/cards/import', { filename: 'c.json', data: Buffer.from(JSON.stringify({ spec: 'chara_card_v2', data: { name: '小雨', first_mes: '{{setglobalvar::周目::A}}来了。', alternate_greetings: ['换一个。'], extensions: {} } })).toString('base64') })).json()
  const created = await (await send('/api/chats', { cardId: card.id })).json()
  assert.deepEqual((await app.store.getSettings()).globalVars, { 别的: 1, 周目: 'A' })
  // Another chat writes 别的 just after this switch read the settings.
  const getSettings = app.store.getSettings
  app.store.getSettings = async function () {
    const read = await getSettings.call(this)
    app.store.getSettings = getSettings
    await app.store.updateSettings(current => ({ globalVars: { ...current.globalVars, 别的: 2 } }))
    return read
  }
  assert.equal((await send(`/api/chats/${created.id}/opening`, { index: 1 })).status, 200)
  assert.deepEqual((await app.store.getSettings()).globalVars, { 别的: 2 }, 'the opening\'s 周目 taken back, the other chat\'s 别的 kept')
  // A save that fails is said, not passed over.
  await send(`/api/chats/${created.id}/opening`, { index: 0 })
  const updateSettings = app.store.updateSettings
  app.store.updateSettings = async () => { throw Object.assign(new Error('disk full'), { status: 500 }) }
  const failed = await send(`/api/chats/${created.id}/opening`, { index: 1 })
  app.store.updateSettings = updateSettings
  assert.equal(failed.status, 500)
})

test('on the new rules a switch of opening builds the prefix again when its card fields read variables; nothing written twice', async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'tavern-opening-prefix-'))
  const app = createApp({ dataRoot: root, proxy: 'off', edition: 'release' })
  const server = await app.listen({ port: 0 })
  t.after(async () => {
    app.network?.stop()
    server.closeAllConnections?.()
    server.close()
    await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  })
  const base = `http://127.0.0.1:${server.address().port}`
  const send = (p, body) => fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: JSON.stringify(body) })
  const data = { name: '小雨', description: 'PATH={{getvar::path}}{{incvar::读过}}', first_mes: '{{setvar::path::red}}红路。', alternate_greetings: ['{{setvar::path::blue}}蓝路。'], extensions: {} }
  const card = await (await send('/api/cards/import', { filename: 'c.json', data: Buffer.from(JSON.stringify({ spec: 'chara_card_v2', data })).toString('base64') })).json()
  const created = await (await send('/api/chats', { cardId: card.id })).json()
  let chat = await app.store.getChat(created.id)
  assert.match(chat.systemPrompt, /PATH=red/)
  const read = chat.frameVars.读过
  assert.equal(read, 1, 'the prefix\'s {{incvar}} ran once at the start')
  const open = index => send(`/api/chats/${created.id}/opening`, { index })
  assert.equal((await open(1)).status, 200)
  chat = await app.store.getChat(created.id)
  assert.match(chat.systemPrompt, /PATH=blue/, 'the prefix reads the new opening\'s variable')
  assert.equal((await open(0)).status, 200)
  chat = await app.store.getChat(created.id)
  assert.match(chat.systemPrompt, /PATH=red/)
  assert.equal(chat.frameVars.path, 'red')
  assert.equal(chat.frameVars.读过, read, 'the prefix\'s own {{incvar}} not run again by the rebuilds')
})

test('写入版本: every save that changes an app-wide variable counts, whoever wrote; kept beside the settings, not in them', async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'tavern-global-rev-'))
  const app = createApp({ dataRoot: root, proxy: 'off', edition: 'release' })
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }))
  const { readFile } = await import('node:fs/promises')
  const raw = async () => JSON.parse(await readFile(path.join(root, 'settings.json'), 'utf8'))
  await app.store.updateSettings(() => ({ globalVars: { 甲: 1 } }))
  await app.store.saveSettings({ globalVars: { 甲: 2, 乙: 'x' } })
  await app.store.updateSettings(current => ({ globalVars: { ...current.globalVars, 甲: 1 } }))
  await app.store.saveSettings({ replyLength: 300 })
  assert.deepEqual((await raw())._globalVarsRev, { 甲: 3, 乙: 1 }, 'changed back to the same value: counted all the same')
  const seen = await app.store.updateSettings((current, { globalVarsRev }) => (assert.deepEqual(globalVarsRev, { 甲: 3, 乙: 1 }), {}))
  assert.equal(JSON.stringify(seen).includes('_globalVarsRev'), false)
  assert.equal('_globalVarsRev' in await app.store.getSettings(), false, 'not in the settings, so not in sync or exports')
})

test('a switch knows an app-wide variable changed since and back again by its count; one with no count by its value', async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'tavern-opening-rev-'))
  const app = createApp({ dataRoot: root, proxy: 'off', edition: 'release' })
  const server = await app.listen({ port: 0 })
  t.after(async () => {
    app.network?.stop()
    server.closeAllConnections?.()
    server.close()
    await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  })
  const base = `http://127.0.0.1:${server.address().port}`
  const send = (p, body) => fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: JSON.stringify(body) })
  const card = await (await send('/api/cards/import', { filename: 'c.json', data: Buffer.from(JSON.stringify({ spec: 'chara_card_v2', data: { name: '小雨', first_mes: '{{setglobalvar::周目::A}}来了。', alternate_greetings: ['换一个。'], extensions: {} } })).toString('base64') })).json()
  const created = await (await send('/api/chats', { cardId: card.id })).json()
  assert.equal(Number.isInteger((await app.store.getChat(created.id)).openingWrites[0].rev), true, 'the count the opening left it at')
  // Someone else writes it and puts it back: the same value, but not the opening's any more.
  await app.store.updateSettings(current => ({ globalVars: { ...current.globalVars, 周目: 'B' } }))
  await app.store.updateSettings(current => ({ globalVars: { ...current.globalVars, 周目: 'A' } }))
  assert.equal((await send(`/api/chats/${created.id}/opening`, { index: 1 })).status, 200)
  assert.equal((await app.store.getSettings()).globalVars.周目, 'A', 'left as it is')
  assert.deepEqual((await app.store.getChat(created.id)).nodes.root.openingKept, ['周目'])
  // Untouched since: taken back, to what it was before the opening.
  await app.store.updateSettings(current => ({ globalVars: { ...current.globalVars, 周目: 'Z' } }))
  await send(`/api/chats/${created.id}/opening`, { index: 0 })
  assert.equal((await app.store.getSettings()).globalVars.周目, 'A')
  await send(`/api/chats/${created.id}/opening`, { index: 1 })
  assert.equal((await app.store.getSettings()).globalVars.周目, 'Z')
  assert.equal((await app.store.getChat(created.id)).nodes.root.openingKept, undefined)
  // A write recorded before there were counts: by its value, as before.
  const writes = [{ scope: 'global', name: '周目', had: false, before: null, after: 'A' }]
  assert.deepEqual(undoOpeningWrites(writes, {}, { 周目: 'A' }, { 周目: 9 }).globalVars, {}, 'no count kept with it: the value says')
  assert.deepEqual(undoOpeningWrites([{ ...writes[0], rev: 2 }], {}, { 周目: 'A' }, {}).globalVars, {}, 'no count for the name now: the value says')
  assert.deepEqual(undoOpeningWrites([{ ...writes[0], rev: 2 }], {}, { 周目: 'A' }, { 周目: 4 }).kept, ['周目'])
})

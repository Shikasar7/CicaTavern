// What a plugin injects into chats (Tavern Helper injectPrompts) is its own, and goes when it no longer runs: turned
// off, held by the workshop (深渊区, 成人内容), locked as malicious, uninstalled (the release check on 2026-12-08: it
// stayed and went into every turn after). A card's own injections stay. Each injection says whose it is (`from`).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { writeCardPng } from '../server/cards.mjs'
import { PLUGIN_FORMAT } from '../server/plugins.mjs'
import { dropInjections, injectPrompts } from '../server/injections.mjs'

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64')

test('an injection keeps whose it is; one claimed in a shape no frame or script has is kept without', () => {
  const chat = {}
  injectPrompts(chat, [{ id: 'a', content: '插件的' }], { from: 'plugin:p1' })
  injectPrompts(chat, [{ id: 'b', content: '卡的' }], { from: 'card:c1' })
  injectPrompts(chat, [{ id: 'c', content: '预设的' }], { from: 'preset:x' })
  injectPrompts(chat, [{ id: 'd', content: '说不清的' }], { from: 'somebody else' })
  assert.deepEqual(chat.scriptInjections.map(one => [one.id, one.from ?? null]), [['a', 'plugin:p1'], ['b', 'card:c1'], ['c', 'preset:x'], ['d', null]])
  assert.equal(dropInjections(chat, 'plugin:p1'), true)
  assert.deepEqual(chat.scriptInjections.map(one => one.id), ['b', 'c', 'd'])
  assert.equal(dropInjections(chat, 'plugin:p1'), false, 'nothing more of it')
})

test('a plugin off, held, locked or uninstalled: what it injected goes from every chat; the card\'s stays', async t => {
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'tavern-inject-'))
  const app = createApp({ dataRoot, proxy: 'off', edition: 'release' })
  const listening = await app.listen({ port: 0 })
  t.after(async () => {
    listening.closeAllConnections?.()
    listening.close()
    await rm(dataRoot, { recursive: true, force: true, maxRetries: 5 })
  })
  const root = `http://127.0.0.1:${listening.address().port}`
  const call = async (pathname, body, method = body === undefined ? 'GET' : 'POST') => {
    const res = await fetch(`${root}${pathname}`, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: body === undefined ? undefined : JSON.stringify(body) })
    return res.json()
  }
  const plugin = await call('/api/plugins/import', { filename: 'hint.json', data: Buffer.from(JSON.stringify({ format: PLUGIN_FORMAT, version: 1, name: '提示', about: '', scripts: [{ type: 'script', enabled: true, name: 's', id: 's', content: '1', info: '', button: { enabled: true, buttons: [] }, data: {} }], pages: {} })).toString('base64') })
  await call(`/api/plugins/${plugin.id}`, { on: true }, 'PUT')
  const card = await call('/api/cards/import', { filename: 'x.png', data: writeCardPng(PNG, { spec: 'chara_card_v2', spec_version: '2.0', data: { name: '雁回关', description: '边关', first_mes: '你好。', extensions: {} } }).toString('base64') })
  const chats = [(await call('/api/chats', { cardId: card.id })).id, (await call('/api/chats', { cardId: card.id })).id]
  const from = `plugin:${plugin.id}`
  // As the page sends them (web/app.js inject: whose, from the frame's owner).
  const fill = async () => {
    for (const id of chats) await call(`/api/chats/${id}/injections`, { prompts: [{ id: 'hint', content: '插件写的提示', depth: 0 }, { id: 'hint2', content: '又一条', depth: 2 }], from })
    await call(`/api/chats/${chats[0]}/injections`, { prompts: [{ id: 'own', content: '卡自己的', depth: 1 }], from: `card:${card.id}` })
  }
  const left = async () => Promise.all(chats.map(async id => ((await app.store.getChat(id)).scriptInjections ?? []).map(one => one.id).sort()))

  await fill()
  assert.deepEqual(await left(), [['hint', 'hint2', 'own'], ['hint', 'hint2']], 'kept, with whose')
  assert.equal((await app.store.getChat(chats[0])).scriptInjections.find(one => one.id === 'hint').from, from)

  // Turned off.
  await call(`/api/plugins/${plugin.id}`, { on: false }, 'PUT')
  assert.deepEqual(await left(), [['own'], []], 'off: its injections gone from every chat, the card\'s kept')

  // On again: its scripts inject anew. Held by the workshop (深渊区 or 成人内容 closed): gone.
  await call(`/api/plugins/${plugin.id}`, { on: true }, 'PUT')
  await fill()
  await app.plugins.hold(plugin.id, 'adult')
  assert.deepEqual(await left(), [['own'], []], 'held: gone')
  await app.plugins.hold(plugin.id, null)

  // Locked as malicious: gone.
  await fill()
  await app.plugins.lock(plugin.id, 'malicious')
  assert.deepEqual(await left(), [['own'], []], 'locked: gone')

  // Uninstalled: gone.
  await call(`/api/plugins/${plugin.id}`, { on: true, knowingly: true }, 'PUT')
  await fill()
  await call(`/api/plugins/${plugin.id}`, undefined, 'DELETE')
  assert.deepEqual(await left(), [['own'], []], 'uninstalled: gone')
})

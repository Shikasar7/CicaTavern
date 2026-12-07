// 针对性复核 G1–G4 (plans/19-工坊代码审查): a write the server could not tell in a chat stays that chat's to trust, apart from
// the one kept for the global variables; a lone /continue a trusted plugin put in the input box needs 自己发送; a writer
// gone gets no trust button and is said as gone; the regex write keeps a writer it cannot tell as the others do.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { writeCardPng } from '../server/cards.mjs'

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64')
const th = (id, find, replace) => ({ id, script_name: id, find_regex: find, replace_string: replace, trim_strings: [], source: { ai_output: true }, destination: { display: true, prompt: false }, enabled: true })

test('针对性复核 G1, G4: an untold global write has a key of its own; the regex write keeps an untold writer as plugin:unknown', async t => {
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'tavern-g-'))
  const app = createApp({ dataRoot, proxy: 'off', edition: 'release' })
  const listening = await app.listen({ port: 0 })
  t.after(async () => {
    app.network.stop()
    listening.closeAllConnections?.()
    listening.close()
    await rm(dataRoot, { recursive: true, force: true, maxRetries: 5 })
  })
  const root = `http://127.0.0.1:${listening.address().port}`
  const call = async (pathname, { method = 'GET', body } = {}) => (await fetch(`${root}${pathname}`, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: body ? JSON.stringify(body) : undefined })).json()
  const saved = await call('/api/settings', { method: 'PUT', body: { globalVarsPatch: { set: { g: 1 } }, by: 'plugin:nobody' } })
  assert.equal(saved.pluginWriters['plugin:unknown-globals']?.globals, true)
  assert.equal(saved.pluginWriters['plugin:unknown'], undefined, 'never the key a chat\'s untold writes use')
  const card = await call('/api/cards/import', { method: 'POST', body: { filename: 'g.png', data: writeCardPng(PNG, { spec: 'chara_card_v2', spec_version: '2.0', data: { name: '卡', description: 'x', first_mes: '你好。', extensions: {} } }).toString('base64') } })
  const chat = await call('/api/chats', { method: 'POST', body: { cardId: card.id, greetingIndex: 0 } })
  const answer = await call(`/api/chats/${chat.id}/regexes`, { method: 'POST', body: { action: 'replace', list: [th('p', '/$/', '<div>p</div>')], option: { type: 'character' }, by: 'plugin:nobody' } })
  assert.equal(answer.chat.regexChanges.added[0].by, 'plugin:unknown')
})

test('针对性复核 G1–G3: the page keeps the chat\'s untold writes apart, asks 自己发送 of a lone /continue, offers no trust for one gone (source)', () => {
  const app = readFileSync(new URL('../web/app.js', import.meta.url), 'utf8')
  const held = app.slice(app.indexOf('function pluginHeld'), app.indexOf('// node id → the bodies of the pages'))
  assert.match(held, /by === UNKNOWN_WRITER \? null : ui\.pluginWriters\?\.\[by\]\?\.print/)
  assert.match(app, /const UNKNOWN_GLOBALS = 'plugin:unknown-globals'/)
  assert.match(app, /if \(ui\.chat && CONTINUE_COMMAND\.test\(text\) && by\.length\) writersNeed\(\{ card: ui\.chat\.cardId, writers: by \}, 'send'\)/)
  const say = app.slice(app.indexOf('function sayDraftHeld'), app.indexOf('/** The writers in the box the player has not trusted'))
  assert.match(say, /const trustable = one && !one\.unknownWriter && !one\.gone/)
  assert.match(app, /function globalScriptsChanged\(view\) \{\s*ui\.globalScripts = view[\s\S]{0,140}renderDraftWriters\(\)/)
})

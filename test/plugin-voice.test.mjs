// 朗读 (CicaTavern.voice, plans/56 第五节): a plugin reads aloud in a voice the player set: declared `audio`; at most 10
// times a minute and 500 characters a time, counted on the server; a cloud service asked about once (kept by plugin and
// service in this server's data folder), a browser voice or a local bridge never; voice.stop; voice.onSpeak hears the
// app's own reading (system).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createVoiceCounter, voiceGrantOf, VOICE_LIMITS } from '../server/plugin-voice.mjs'
import { createApp } from '../server/http.mjs'
import { PLUGIN_FORMAT } from '../server/plugins.mjs'
import { FRAME_OP_NEEDS } from '../web/shared/th-api.js'
import { scanPieces } from '../server/workshop/scan.mjs'
import { frame, settle } from './frame-vm.mjs'

test('the count: 10 a minute per plugin; a free service is never asked about', () => {
  const counter = createVoiceCounter()
  for (let i = 0; i < VOICE_LIMITS.perMinute; i++) assert.equal(counter.take('p', 1000 + i), true)
  assert.equal(counter.take('p', 2000), false, 'the eleventh in a minute')
  assert.equal(counter.take('q', 2000), true, 'another plugin counts apart')
  assert.equal(counter.take('p', 61_500), true, 'a minute on')
  assert.equal(VOICE_LIMITS.chars, 500)
  const plugin = { id: 'p', installedAt: 'x', uses: ['audio'], hosts: [] }
  assert.equal(voiceGrantOf({}, plugin, 'browser'), 'allow')
  assert.equal(voiceGrantOf({}, plugin, 'bridge'), 'allow')
  assert.equal(voiceGrantOf({}, plugin, 'fish'), null)
  // The scan: speaking and stopping are audio; hearing the app read is system.
  const uses = code => scanPieces([{ where: 'script', name: 'x', code }], { plugin: true }).uses
  assert.deepEqual(uses('CicaTavern.voice.speak("你好")'), ['audio'])
  assert.deepEqual(uses('CicaTavern.voice.stop()'), ['audio'])
  assert.deepEqual(uses('CicaTavern.voice.onSpeak(() => {})'), ['system'])
  assert.equal(FRAME_OP_NEEDS.voiceSpeak, 'audio')
  assert.equal(FRAME_OP_NEEDS.voiceStop, 'audio')
})

test('the server: declared audio, 500 characters, 10 a minute; a cloud service asked once, its answer kept and forgotten with the plugin', async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'tavern-voice-'))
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
  const install = async (name, code) => (await send('/api/plugins/import', { filename: 'p.json', data: Buffer.from(JSON.stringify({ format: PLUGIN_FORMAT, version: 1, name, about: '', scripts: [{ type: 'script', enabled: true, name, id: name, content: code, info: '', button: { enabled: true, buttons: [] }, data: {} }], pages: {} })).toString('base64') })).json()
  const reader = await install('读', 'CicaTavern.voice.speak("你好")')
  const mute = await install('哑', 'toastr.info(1)')
  assert.deepEqual(reader.uses, ['audio'])
  const speak = (one, text, service = 'browser') => send(`/api/plugins/${one.id}/voice`, { text, service })
  assert.equal((await speak(reader, '你好')).status, 403, 'off')
  for (const one of [reader, mute]) await send(`/api/plugins/${one.id}`, { on: true }, 'PUT')
  const refused = await speak(mute, '你好')
  assert.equal(refused.status, 403)
  assert.match((await refused.json()).error, /没有声明「播放声音」/)
  assert.equal((await speak(reader, '字'.repeat(501))).status, 400)
  assert.equal((await speak(reader, '')).status, 400)
  assert.deepEqual(await (await speak(reader, '字'.repeat(500))).json(), { ok: true })
  // A cloud service: asked first; once allowed, it goes; counted with the rest.
  assert.deepEqual(await (await speak(reader, '你好', 'fish')).json(), { ask: true })
  await send(`/api/plugins/${reader.id}/voice-grant`, { service: 'fish', decision: 'allow' }, 'PUT')
  assert.deepEqual(await (await speak(reader, '你好', 'fish')).json(), { ok: true })
  // Another service: asked again; said no, refused.
  assert.deepEqual(await (await speak(reader, '你好', 'minimax')).json(), { ask: true })
  await send(`/api/plugins/${reader.id}/voice-grant`, { service: 'minimax', decision: 'deny' }, 'PUT')
  assert.equal((await speak(reader, '你好', 'minimax')).status, 403)
  const kept = JSON.parse(await readFile(path.join(root, 'voice-grants.json'), 'utf8'))
  assert.deepEqual(Object.keys(kept).sort(), [`${reader.id}:fish`, `${reader.id}:minimax`])
  // Ten a minute: two were taken, eight more go, the next is refused.
  for (let i = 0; i < 8; i++) assert.equal((await speak(reader, '你好')).status, 200)
  const tooMany = await speak(reader, '你好')
  assert.equal(tooMany.status, 429)
  assert.match((await tooMany.json()).error, /一分钟内最多朗读 10 次/)
  // Uninstalled: its answers go with it.
  await send(`/api/plugins/${reader.id}`, undefined, 'DELETE')
  assert.deepEqual(JSON.parse(await readFile(path.join(root, 'voice-grants.json'), 'utf8')), {})
})

test('in a frame: speak and stop ask the page; onSpeak hears the app\'s own reading start and end', async () => {
  const f = frame()
  const asked = await f.run('CicaTavern.voice.speak("你好", { voice: "林雪" }); CicaTavern.voice.stop()')
  assert.deepEqual(JSON.parse(JSON.stringify(asked.map(one => [one.op, one.args]))), [['voiceSpeak', { text: '你好', voice: '林雪' }], ['voiceStop', {}]])
  f.eval('globalThis.spoke = []; CicaTavern.voice.onSpeak(n => spoke.push(n.kind))')
  f.deliver({ agentTavernNotice: { chatId: 'c', eventId: 's1', kind: 'speakStart' } })
  f.deliver({ agentTavernNotice: { chatId: 'c', eventId: 's2', kind: 'speakEnd' } })
  await settle(5)
  assert.deepEqual(JSON.parse(f.eval('JSON.stringify(spoke)')), ['speakStart', 'speakEnd'])
})

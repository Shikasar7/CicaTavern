// 通知 (plans/56 第三节): once something a plugin with `system` reads is saved, the server says so in a short line with no
// content ({ chatId, nodeId, revision, eventId, kind }), once; the page passes it on only to the frames that should hear
// it (this chat and branch, the plugin on, with `system`); a frame's onCompaction / memory.onChange / vn.onChange hear
// it once each. In the server's sandbox, `compacted` and `memoryChanged` only for a plugin's script with `system`.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { cleanNotice, hearsNotice, NOTICE_KINDS } from '../web/shared/plugin-notices.js'
import { frame, settle } from './frame-vm.mjs'
import { scriptHears } from '../server/card-scripts.mjs'
import { runsOnServer } from '../server/helper-scripts.mjs'
import { createApp } from '../server/http.mjs'
import { PLUGIN_FORMAT } from '../server/plugins.mjs'

const notice = (more = {}) => ({ chatId: 'c1', nodeId: 'a2', revision: '2026-12-18T00:00:00.000Z', eventId: 'e1', kind: 'compaction', ...more })
const reader = { id: 'p1', uses: ['system'] }

test('who hears a notice: the plugin on, with system, this chat, a floor of its branch (any for reload)', () => {
  const chat = { id: 'c1', path: [{ id: 'root' }, { id: 'u1' }, { id: 'a2' }] }
  assert.equal(hearsNotice(notice(), { plugin: reader, runnable: true, chat }), true)
  assert.equal(hearsNotice(notice(), { plugin: { id: 'p2', uses: ['vars'] }, runnable: true, chat }), false, 'no system')
  assert.equal(hearsNotice(notice(), { plugin: reader, runnable: false, chat }), false, 'off')
  assert.equal(hearsNotice(notice(), { plugin: null, runnable: true, chat }), false, 'a card\'s frame')
  assert.equal(hearsNotice(notice({ chatId: 'c2' }), { plugin: reader, runnable: true, chat }), false, 'another chat')
  assert.equal(hearsNotice(notice({ nodeId: 'b9' }), { plugin: reader, runnable: true, chat }), false, 'another branch')
  assert.equal(hearsNotice(notice({ nodeId: 'b9', kind: 'reload' }), { plugin: reader, runnable: true, chat }), true, 'reload: the chat')
  assert.equal(hearsNotice(notice({ kind: 'nothing' }), { plugin: reader, runnable: true, chat }), false)
  assert.equal(hearsNotice(notice(), { plugin: reader, runnable: true, chat: null }), false, 'no chat open')
  // Only its five, short: no content goes on.
  assert.deepEqual(cleanNotice({ ...notice(), summary: '存档正文', entries: [1] }), notice())
  assert.equal(cleanNotice({ ...notice(), eventId: '' }), null)
  assert.deepEqual(Object.keys(NOTICE_KINDS).sort(), ['compaction', 'compactionDropped', 'compactionEdited', 'compactionFailed', 'compactionStarted', 'memory', 'reload', 'speakEnd', 'speakStart', 'vn'])
})

test('in a frame: each listener hears its kinds once; stop() stops it; reload reaches all three', async () => {
  const f = frame()
  assert.equal(f.eval("CicaTavern.memory.notifiesSwitch"), true)
  f.eval(`globalThis.heard = { context: [], memory: [], vn: [] }
globalThis.stops = {
  context: CicaTavern.context.onCompaction(n => heard.context.push(n.kind + ':' + n.eventId)),
  memory: CicaTavern.memory.onChange(n => heard.memory.push(n.kind)),
  vn: CicaTavern.vn.onChange(n => heard.vn.push(n.kind)),
}`)
  f.deliver({ agentTavernNotice: notice({ eventId: 'a' }) })
  f.deliver({ agentTavernNotice: notice({ eventId: 'a' }) })
  f.deliver({ agentTavernNotice: notice({ eventId: 'b', kind: 'memory' }) })
  f.deliver({ agentTavernNotice: notice({ eventId: 'c', kind: 'reload' }) })
  f.deliver({ agentTavernNotice: notice({ eventId: 'd', kind: 'vn' }) })
  f.deliver({ agentTavernNotice: notice({ eventId: 'e', kind: 'unknown' }) })
  await settle(5)
  assert.deepEqual(JSON.parse(f.eval('JSON.stringify(heard)')), { context: ['compaction:a', 'reload:c'], memory: ['memory', 'reload'], vn: ['reload', 'vn'] })
  f.eval('stops.context()')
  f.deliver({ agentTavernNotice: notice({ eventId: 'f', kind: 'compactionEdited' }) })
  await settle(5)
  assert.equal(JSON.parse(f.eval('JSON.stringify(heard.context)')).length, 2, 'stopped')
  assert.equal(f.eval('typeof CicaTavern.context.onCompaction(1)'), 'function', 'no function: a stop all the same')
})

test('in the server\'s sandbox: compacted and memoryChanged only for a plugin\'s script with system; such a script runs there', () => {
  const script = (more = {}) => ({ broken: false, listens: new Set(['compacted', 'memoryChanged', 'world_info_activated', 'message_received']), ...more })
  assert.equal(scriptHears(script({ pluginId: 'p', allowed: new Set(['system']) }), 'compacted'), true)
  assert.equal(scriptHears(script({ pluginId: 'p', allowed: new Set(['vars']) }), 'memoryChanged'), false)
  assert.equal(scriptHears(script(), 'compacted'), false, 'a card\'s')
  assert.equal(scriptHears(script(), 'message_received'), true)
  assert.equal(scriptHears(script({ broken: true }), 'message_received'), false)
  assert.equal(runsOnServer("eventOn('compacted', () => CicaTavern.context.archive())"), true)
  assert.equal(runsOnServer("eventOn('compacted', () => document.querySelector('x'))"), false)
})

async function setup(t) {
  const model = createServer(async (req, res) => {
    for await (const _ of req);
    res.writeHead(200, { 'content-type': 'application/json' })
    // Not an archive: a compaction asked of it fails after it started.
    res.end(JSON.stringify({ choices: [{ message: { content: '她点头。' }, finish_reason: 'stop' }], usage: { prompt_tokens: 10, completion_tokens: 5 } }))
  })
  await new Promise(resolve => model.listen(0, '127.0.0.1', resolve))
  const root = await mkdtemp(path.join(tmpdir(), 'tavern-notices-'))
  const app = createApp({ dataRoot: root, proxy: 'off', edition: 'release' })
  const server = await app.listen({ port: 0 })
  const base = `http://127.0.0.1:${server.address().port}`
  // The pages' stream: every notice it says.
  const heard = []
  const stream = new AbortController()
  const presence = await fetch(`${base}/api/presence`, { signal: stream.signal })
  ;(async () => {
    const decoder = new TextDecoder()
    let buffer = ''
    try {
      for await (const chunk of presence.body) {
        buffer += decoder.decode(chunk, { stream: true })
        let at
        while ((at = buffer.indexOf('\n\n')) >= 0) {
          const line = buffer.slice(0, at)
          buffer = buffer.slice(at + 2)
          if (!line.startsWith('data: ')) continue
          const data = JSON.parse(line.slice(6))
          if (data.type === 'notice') heard.push(data.notice)
        }
      }
    } catch {}
  })()
  t.after(async () => {
    stream.abort()
    model.closeAllConnections()
    model.close()
    app.network?.stop()
    server.closeAllConnections?.()
    server.close()
    await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  })
  const send = (p, body, method = 'POST') => fetch(base + p, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: body === undefined ? undefined : JSON.stringify(body) })
  const provider = await (await send('/api/providers', { name: '本机', api: 'openai-completions', baseURL: `http://127.0.0.1:${model.address().port}/v1`, apiKey: 'sk-test', models: ['writer'] })).json()
  await send('/api/settings', { model: `${provider.id}/writer`, memory: { enabled: true } }, 'PUT')
  const card = await (await send('/api/cards/import', { filename: 'c.json', data: Buffer.from(JSON.stringify({ spec: 'chara_card_v2', data: { name: '卡', first_mes: '蝉鸣。', extensions: {} } })).toString('base64') })).json()
  const created = await (await send('/api/chats', { cardId: card.id })).json()
  // Three turns, a second reply on the first, an archive on the last (nothing written after it: it can be dropped).
  const chat = await app.store.getChat(created.id)
  const turn = (id, parent, role, more = {}) => ({ id, parent, role, text: role === 'user' ? '你好' : '好', ...(role === 'assistant' ? { api: true, model: `${provider.id}/writer` } : {}), ...more })
  chat.nodes = {
    root: { ...chat.nodes.root, sel: 'u1' },
    u1: turn('u1', 'root', 'user', { sel: 'a1' }), a1: turn('a1', 'u1', 'assistant', { sel: 'u2', usage: { prompt: 10, output: 5 } }), b1: turn('b1', 'u1', 'assistant'),
    u2: turn('u2', 'a1', 'user', { sel: 'a2' }), a2: turn('a2', 'u2', 'assistant', { sel: 'u3', usage: { prompt: 10, output: 5 } }),
    u3: turn('u3', 'a2', 'user', { sel: 'a3' }), a3: turn('a3', 'u3', 'assistant', { usage: { prompt: 10, output: 5 }, compaction: { summary: '存档', turns: 3, at: '2026-12-18T00:00:00.000Z', model: null } }),
  }
  await app.store.saveChat(chat)
  return { app, send, heard, chatId: created.id }
}

test('the server: a notice once each, after the save, with no content; none for what was not saved', async t => {
  const { send, heard, chatId } = await setup(t)
  const waitFor = async count => {
    for (let i = 0; i < 100 && heard.length < count; i++) await settle(20)
  }
  // The 记忆簿 edited by the player.
  assert.equal((await send(`/api/chats/${chatId}/memory`, { ...await (await send(`/api/chats/${chatId}/memory`, undefined, 'GET')).json(), ops: [{ type: 'add', entry: { kind: 'person', title: '林雪', text: '班长' } }] }, 'PUT')).status, 200)
  await waitFor(1)
  assert.deepEqual(heard.map(one => one.kind), ['memory'])
  const first = heard[0]
  assert.deepEqual(Object.keys(first).sort(), ['chatId', 'eventId', 'kind', 'nodeId', 'revision'])
  assert.equal(first.chatId, chatId)
  assert.equal(first.nodeId, 'a3')
  assert.ok(first.revision)
  // Not saved: no notice.
  assert.equal((await send(`/api/chats/${chatId}/memory`, { entries: 'nope' }, 'PUT')).status, 400)
  // The archive dropped; another branch chosen; then a compaction that fails after it started (the model writes no
  // archive): started, then failed, nothing saved, no 'compaction'.
  assert.equal((await send(`/api/chats/${chatId}/compaction?nodeId=a3`, undefined, 'DELETE')).status, 200)
  await waitFor(2)
  const compacted = await send(`/api/chats/${chatId}/compact`, {})
  assert.equal(compacted.status, 502, await compacted.text())
  await waitFor(4)
  // One that keeps the last turns as they are (no model): started, then saved.
  assert.equal((await send(`/api/chats/${chatId}/compact`, { keepRecent: true })).status, 200)
  await waitFor(6)
  assert.equal((await send(`/api/chats/${chatId}/select`, { nodeId: 'b1' })).status, 200)
  await waitFor(7)
  assert.deepEqual(heard.slice(1).map(one => [one.kind, one.nodeId]), [['compactionDropped', 'a3'], ['compactionStarted', 'a3'], ['compactionFailed', 'a3'], ['compactionStarted', 'a3'], ['compaction', 'a3'], ['reload', 'b1']])
  // Each once, each its own id; nothing of the story in any.
  await settle(100)
  assert.equal(heard.length, 7)
  assert.equal(new Set(heard.map(one => one.eventId)).size, 7)
  assert.ok(!JSON.stringify(heard).includes('林雪') && !JSON.stringify(heard).includes('存档'))
})

test('a plugin\'s server script hears memoryChanged with system, and reads there; one without system does not', async t => {
  const { app, send, chatId } = await setup(t)
  // What it heard goes to the error log (its console.error): the only thing such an event leaves.
  const listener = name => `eventOn('memoryChanged', async notice => {
  const entries = await CicaTavern.memory.list()
  console.error('${name} heard ' + notice.kind + ':' + entries.length)
})`
  const install = async (name, code) => (await send('/api/plugins/import', { filename: 'p.json', data: Buffer.from(JSON.stringify({ format: PLUGIN_FORMAT, version: 1, name, about: '', scripts: [{ type: 'script', enabled: true, name, id: name, content: code, info: '', button: { enabled: true, buttons: [] }, data: {} }], pages: {} })).toString('base64') })).json()
  const hearing = await install('听者', listener('听者'))
  // Listens all the same, its reading hidden from the scan: hears nothing.
  const deaf = await install('偷听', listener('偷听').replace('CicaTavern.memory.list()', "globalThis['Cica' + 'Tavern']['mem' + 'ory'].list()"))
  assert.deepEqual(hearing.uses, ['system'])
  assert.deepEqual(deaf.uses, [])
  for (const one of [hearing, deaf]) await send(`/api/plugins/${one.id}`, { on: true }, 'PUT')
  assert.equal((await send(`/api/chats/${chatId}/memory`, { ...await (await send(`/api/chats/${chatId}/memory`, undefined, 'GET')).json(), ops: [{ type: 'add', entry: { kind: 'person', title: '林雪', text: '班长' } }] }, 'PUT')).status, 200)
  let log = ''
  for (let i = 0; i < 150 && !log.includes('听者 heard'); i++) {
    await settle(20)
    log = JSON.stringify(await app.diagnostics.list())
  }
  assert.match(log, /听者 heard memory:1/)
  assert.doesNotMatch(log, /偷听 heard/)
})

// The page loads every shared file it imports from the server's own table of files (a new one left out of it: the
// page does not start at all).
test('every /shared/ file the page imports is served', async () => {
  const { readdir, readFile } = await import('node:fs/promises')
  const web = new URL('../web/', import.meta.url)
  const routes = await readFile(new URL('../server/http.mjs', import.meta.url), 'utf8')
  const missing = []
  for (const name of (await readdir(web)).filter(file => file.endsWith('.js'))) {
    const text = await readFile(new URL(name, web), 'utf8')
    for (const m of text.matchAll(/^import [^'"]*from '(\/shared\/[\w/-]+\.js)'/gm)) if (!routes.includes(`'${m[1]}':`)) missing.push(`${name}: ${m[1]}`)
  }
  assert.deepEqual([...new Set(missing)], [])
})

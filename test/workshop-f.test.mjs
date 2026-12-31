// 第十四次复核 F1–F7 (plans/19-工坊代码审查): a command a trusted plugin put in the input box still does only what that plugin
// declared; the line under the box says which plugins wrote there and its × gives the box back to the player; a held
// /trigger says so; a 快捷回复 that replaces the box takes the writers with it; the variable, settings and message writes
// keep a writer they cannot tell as plugin:unknown, as the turn does.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import http from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { writeCardPng } from '../server/cards.mjs'
import { newKeyPair, OFFICIAL } from '../server/workshop/format.mjs'
import { PLUGIN_FORMAT } from '../server/plugins.mjs'
import { buildSource } from '../scripts/workshop-source.mjs'
import { browserPath, openPage } from './browser-page.mjs'

const KEYS = newKeyPair()
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64')
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
const pluginFile = (name, content) => Buffer.from(JSON.stringify({ format: PLUGIN_FORMAT, version: 1, name, about: '', scripts: [{ type: 'script', enabled: true, name: 's', id: 's', content, info: '', button: { enabled: true, buttons: [] }, data: {} }] }))
// 送信 declares 自己发送 only (the /trigger it would run is what gives it that): its command is put together so the scan
// does not count 改变量 for it.
const SENDER = { meta: { id: 'someone.sender', type: 'plugin', name: '送信', version: '1.0.0', rating: 'all', fileName: 'someone.sender-1.0.0.json', scripts: { read: true } }, bytes: pluginFile('送信', "(async () => { const later = () => triggerSlash('/trigger'); void later; await new Promise(r => setTimeout(r, 1500)); await triggerSlash('/setinput ' + '/set' + 'var key=f1 送信放的') })()") }

async function world(t) {
  const files = buildSource({ items: [SENDER], privateKeyPem: KEYS.privateKeyPem, serial: 1 })
  const source = http.createServer((req, res) => {
    const body = files.get(decodeURIComponent(new URL(req.url, 'http://x').pathname.slice(1)))
    res.writeHead(body ? 200 : 404)
    res.end(body ?? undefined)
  })
  await new Promise(resolve => source.listen(0, '127.0.0.1', resolve))
  t.after(() => source.close())
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'tavern-f-'))
  const app = createApp({ dataRoot, proxy: 'off', edition: 'release', workshop: { sources: [{ ...OFFICIAL, keys: [KEYS.publicKey], addresses: [{ name: 'a', base: `http://127.0.0.1:${source.address().port}` }] }] } })
  const listening = await app.listen({ port: 0 })
  t.after(async () => {
    app.network.stop()
    listening.closeAllConnections?.()
    listening.close()
    await rm(dataRoot, { recursive: true, force: true, maxRetries: 5 })
  })
  const root = `http://127.0.0.1:${listening.address().port}`
  const call = async (pathname, { method = 'GET', body } = {}) => (await fetch(`${root}${pathname}`, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: body ? JSON.stringify(body) : undefined })).json()
  await app.store.saveSettings({ privacyNotice: 1 })
  await call('/api/workshop/agree', { method: 'POST', body: {} })
  await call('/api/workshop/refresh', { method: 'POST' })
  await call('/api/workshop/items/someone.sender/install', { method: 'POST', body: {} })
  const [sender] = await call('/api/plugins')
  await call(`/api/plugins/${sender.id}`, { method: 'PUT', body: { on: true } })
  const card = await call('/api/cards/import', { method: 'POST', body: { filename: 'f.png', data: writeCardPng(PNG, { spec: 'chara_card_v2', spec_version: '2.0', data: { name: '卡五', description: 'x', first_mes: '开场', extensions: {} } }).toString('base64') } })
  const chat = await call('/api/chats', { method: 'POST', body: { cardId: card.id, greetingIndex: 0 } })
  await call(`/api/chats/${chat.id}`, { method: 'PUT', body: { title: '卡五对话' } })
  return { root, call, sender, chat }
}

test('第十四次复核 F1, F3: a trusted plugin\'s command in the box does only what it declared; the line under the box names it, and × gives the box back (in a browser)', { skip: !browserPath() && 'no Chrome or Edge here' }, async t => {
  const { root, call, sender, chat } = await world(t)
  assert.deepEqual(sender.uses.filter(use => ['vars', 'messages'].includes(use)), [], '送信 declares neither 改变量 nor 改消息')
  assert.ok(sender.uses.includes('send'))
  const page = await openPage(`${root}/?mute`)
  t.after(() => page.close())
  // Each step waits for what it needs, never a set time (busy machines are slow to start the page and its plugin).
  // The chat (the only one) is open before anything is clicked: the app opens it at its start.
  await page.until("document.getElementById('chat-title')?.textContent.includes('卡五对话')")
  await page.evaluate(`localStorage.setItem('agentTavernTrustedRegex', JSON.stringify({ 'plugin:${sender.id}': ${JSON.stringify(sender.workshopPrint)} }))`)
  const li = text => `[...document.querySelectorAll('li')].find(li => li.textContent.includes(${JSON.stringify(text)}))`
  await page.clickWhen(li('卡五'))
  await page.clickWhen(li('卡五对话'))
  assert.match(await page.once("document.getElementById('input').value.includes('key=f1')", "document.getElementById('input').value"), /\/setvar key=f1/)
  const note = "(() => { const n = document.getElementById('draft-writers'); return n && !n.hidden ? n.textContent : '' })()"
  // The toast emptied first, so what this send brings is told from an earlier one.
  const send = () => page.clickWhen("(document.getElementById('toast').textContent = '', document.getElementById('input').form.querySelector('button[type=submit]'))")
  await send()
  // Refused (said at once), and back in the box with its writer.
  const held = await page.once("/插件「送信」没有声明/.test(document.getElementById('toast').textContent) && document.getElementById('input').value.includes('key=f1')", `{ box: document.getElementById('input').value, note: ${note} }`)
  assert.equal((await call(`/api/chats/${chat.id}`)).frameVars?.f1, undefined, 'F1: trusted, it still may not change variables')
  assert.match(held.box, /\/setvar key=f1/, 'the box keeps it')
  assert.match(held.note, /送信/, 'F3: the line under the box names the plugin')
  // The player says it is theirs: × lets the writers go, and the command runs as the player's.
  await page.click('#draft-writers button')
  assert.equal(await page.evaluate(note), '', 'the line goes')
  await send()
  let vars = {}
  for (const end = Date.now() + 45000; vars.f1 === undefined && Date.now() < end; await sleep(200)) vars = (await call(`/api/chats/${chat.id}`)).frameVars ?? {}
  assert.equal(vars.f1, '送信放的', 'the player\'s own now: it runs')
})

test('第十四次复核 F6: the variable, settings and message writes keep a writer they cannot tell as plugin:unknown', async t => {
  const { call, chat } = await world(t)
  await call(`/api/chats/${chat.id}/frame-vars`, { method: 'PUT', body: { set: { a: 1 }, by: 'plugin:nobody' } })
  assert.deepEqual((await call(`/api/chats/${chat.id}`)).pluginVars, ['plugin:unknown'])
  const saved = await call('/api/settings', { method: 'PUT', body: { globalVarsPatch: { set: { g: 1 } }, by: 'plugin:nobody' } })
  assert.equal(saved.pluginWriters['plugin:unknown-globals']?.globals, true)
  assert.match(saved.pluginWriters['plugin:unknown-globals'].print, /^[0-9a-f]{64}$/)
  const opened = await call(`/api/chats/${chat.id}/opening`, { method: 'POST', body: { text: '<div>谁写的</div>', by: ['plugin:nobody'] } })
  assert.deepEqual(opened.path[0].pluginEdits, ['plugin:unknown'])
  // Nobody said: nothing kept.
  const other = await call('/api/chats', { method: 'POST', body: { cardId: chat.cardId, greetingIndex: 0 } })
  await call(`/api/chats/${other.id}/frame-vars`, { method: 'PUT', body: { set: { a: 1 } } })
  assert.equal((await call(`/api/chats/${other.id}`)).pluginVars, undefined)
})

test('第十四次复核 F2, F4: a held /trigger says so; a 快捷回复 that replaces the box takes its writers with it; only workshop writers are sent (source)', () => {
  const app = readFileSync(new URL('../web/app.js', import.meta.url), 'utf8')
  const frameSend = app.slice(app.indexOf('async function frameSend'), app.indexOf('// Who sends the next message'))
  assert.match(frameSend, /if \(held\.length\) \{\s*sayDraftHeld\(held\)/)
  const bar = readFileSync(new URL('../web/quick-replies-bar.js', import.meta.url), 'utf8')
  const quick = bar.slice(bar.indexOf('const quickReply = guard'), bar.indexOf('const quickReply = guard') + 600)
  assert.match(quick, /draftWriters\.clear\(\)\s*if \(item\.fill\)/)
  assert.doesNotMatch(app, /by: pluginWriter\(context\)/)
  assert.match(app, /const needs = need => writersNeed\(context, need\)/)
  assert.match(app, /writersNeed\(\{ \.\.\.context, card: cardId \}, 'send'\)/)
})

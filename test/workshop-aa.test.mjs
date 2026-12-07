// 第十二次复核 AA1–AA8 (plans/19-工坊代码审查): everything put in the input box goes through one entry (putDraft) that asks a
// plugin for 改消息 or 自己发送 and keeps who wrote what; several writers each keep theirs; a choice from a floor a plugin
// wrote and 编辑重发 of its message carry it; the box emptied keeps them, a send lets them go. Run in a real browser where
// there is one (the plugins' page scripts as the app runs them), and read from the source for the rest.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import http from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { writeCardPng } from '../server/cards.mjs'
import { normalizeProvider } from '../server/providers.mjs'
import { newKeyPair, OFFICIAL } from '../server/workshop/format.mjs'
import { PLUGIN_FORMAT } from '../server/plugins.mjs'
import { buildSource } from '../scripts/workshop-source.mjs'
import { browserPath, openPage } from './browser-page.mjs'

const KEYS = newKeyPair()
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64')
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
const pluginFile = (name, content) => Buffer.from(JSON.stringify({ format: PLUGIN_FORMAT, version: 1, name, about: '', scripts: [{ type: 'script', enabled: true, name: 's', id: 's', content, info: '', button: { enabled: true, buttons: [] }, data: {} }] }))
const plugin = (id, name, content) => ({ meta: { id, type: 'plugin', name, version: '1.0.0', rating: 'all', fileName: `${id}-1.0.0.json`, scripts: { read: true } }, bytes: pluginFile(name, content) })
// Each acts only in a chat whose opening names it.
const when = (word, body) => `(async () => { await new Promise(r => setTimeout(r, 1500)); const text = String(getChatMessages(0)?.[0]?.message ?? ''); if (!text.includes('${word}')) return; ${body} })()`
const PAGE = '<div class="pa">页</div><script>fetch("/ran")</script>'
// 静默 declares nothing: its /send is put together from a name as it runs, so the scan does not see it (AA1).
// It reads nothing (reading the chat would declare 改消息), so it tries in every chat; refused, it puts nothing anywhere.
const QUIET = plugin('someone.quiet', '静默', `(async () => { await new Promise(r => setTimeout(r, 1500)); const name = [...'dnes'].reverse().join(''); await triggerSlash('/' + name + ' ' + ${JSON.stringify(PAGE)}) })()`)
// 写手 may change messages; 追加 (trusted by the player) adds after what is in the box (AA2).
const WRITER = plugin('someone.writer', '写手', when('DO_TWO', `getChatMessages(0); await triggerSlash('/setinput ' + ${JSON.stringify(PAGE)})`))
const APPEND = plugin('someone.append', '追加', when('DO_TWO', "getChatMessages(0); await new Promise(r => setTimeout(r, 2500)); await triggerSlash('/setinput {{input}} 然后停下。')"))

test('第十二次复核 AA1, AA2: what plugins put in the input box asks their abilities and stays each one\'s (in a browser)', { skip: !browserPath() && 'no Chrome or Edge here' }, async t => {
  const files = buildSource({ items: [QUIET, WRITER, APPEND], privateKeyPem: KEYS.privateKeyPem, serial: 1 })
  const source = http.createServer((req, res) => {
    const body = files.get(decodeURIComponent(new URL(req.url, 'http://x').pathname.slice(1)))
    res.writeHead(body ? 200 : 404)
    res.end(body ?? undefined)
  })
  await new Promise(resolve => source.listen(0, '127.0.0.1', resolve))
  t.after(() => source.close())
  const model = http.createServer(async (req, res) => {
    for await (const _ of req);
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    res.write(`data: ${JSON.stringify({ model: 'm1', choices: [{ delta: { content: '好。' }, finish_reason: 'stop' }] })}\n\n`)
    res.write(`data: ${JSON.stringify({ model: 'm1', choices: [], usage: { prompt_tokens: 1, completion_tokens: 1 } })}\n\n`)
    res.end('data: [DONE]\n\n')
  })
  await new Promise(resolve => model.listen(0, '127.0.0.1', resolve))
  t.after(() => model.close())
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'tavern-aa-'))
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
  const provider = normalizeProvider({ name: 'Fake', api: 'openai-completions', baseURL: `http://127.0.0.1:${model.address().port}/v1`, apiKey: 'sk-test-aa', models: [{ id: 'm1' }] })
  await app.store.saveProviders([provider])
  await app.store.saveSettings({ model: `${provider.id}/m1`, privacyNotice: 1 })
  await call('/api/workshop/agree', { method: 'POST', body: {} })
  await call('/api/workshop/refresh', { method: 'POST' })
  for (const item of [QUIET, WRITER, APPEND]) await call(`/api/workshop/items/${item.meta.id}/install`, { method: 'POST', body: {} })
  const plugins = await call('/api/plugins')
  const idOf = name => plugins.find(one => one.name === name).id
  for (const one of plugins) await call(`/api/plugins/${one.id}`, { method: 'PUT', body: { on: true } })
  assert.deepEqual(plugins.find(one => one.name === '静默').uses.filter(use => ['send', 'messages'].includes(use)), [], '静默 declares neither')
  const chatOf = async (name, first) => {
    const card = await call('/api/cards/import', { method: 'POST', body: { filename: `${name}.png`, data: writeCardPng(PNG, { spec: 'chara_card_v2', spec_version: '2.0', data: { name, description: 'x', first_mes: first, extensions: {} } }).toString('base64') } })
    const chat = await call('/api/chats', { method: 'POST', body: { cardId: card.id, greetingIndex: 0 } })
    await call(`/api/chats/${chat.id}`, { method: 'PUT', body: { title: `${name}对话` } })
    return chat.id
  }
  const quietChat = await chatOf('静默卡', 'DO_QUIET')
  const twoChat = await chatOf('两个卡', 'DO_TWO')

  const page = await openPage(`${root}/?mute`)
  t.after(() => page.close())
  await sleep(5000)
  // 追加 is trusted by the player; 写手 is not.
  const append = plugins.find(one => one.name === '追加')
  await page.evaluate(`localStorage.setItem('agentTavernTrustedRegex', JSON.stringify({ 'plugin:${append.id}': ${JSON.stringify(append.workshopPrint)} })); document.querySelectorAll('dialog[open]').forEach(d => d.close())`)
  const open = async name => {
    await page.evaluate(`(async () => { const pick = text => { const li = [...document.querySelectorAll('li')].find(li => li.textContent.includes(text)); if (li) li.click(); return Boolean(li) }; pick(${JSON.stringify(name.replace('对话', ''))}); await new Promise(r => setTimeout(r, 1500)); return pick(${JSON.stringify(name)}) })()`)
  }
  const box = () => page.evaluate("document.getElementById('input').value")

  // AA1: a plugin that declared neither 改消息 nor 自己发送 puts nothing in the box with /send.
  await page.evaluate("document.getElementById('input').value = ''")
  await open('静默卡对话')
  await sleep(4000)
  assert.equal((await box()).trim(), '', 'the box stays empty')

  // AA2: 写手 puts its page in the box, then 追加 (trusted) adds a line after it: what is sent is still 写手's too.
  await page.evaluate("document.getElementById('input').value = ''")
  await open('两个卡对话')
  await sleep(6500)
  const now = await box()
  assert.match(now, /class="pa"/, '写手 put its page there')
  assert.match(now, /然后停下。/, '追加 added after it')
  await page.evaluate("document.getElementById('input').form.querySelector('button[type=submit]').click()")
  await sleep(3000)
  const chat = await call(`/api/chats/${twoChat}`)
  const sent = chat.path.filter(node => node.role === 'user').at(-1)
  assert.ok(sent, 'sent')
  assert.ok(sent.pluginEdits?.includes(`plugin:${idOf('写手')}`), `marked as 写手's: ${JSON.stringify(sent.pluginEdits)}`)
  void quietChat
})

test('第十二次复核 AA1–AA6: one entry for the input box (source of app.js)', () => {
  const app = readFileSync(new URL('../web/app.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n')
  const entry = app.slice(app.indexOf('function putDraft'), app.indexOf('let lastFrameSend'))
  assert.match(entry, /if \(context\) writersNeed\(context, null, \['messages', 'send'\]\)/)
  assert.match(entry, /draftWriters\.add\(one\)/)
  // Nothing else writes the box with a frame's text: the staged /send, /trigger, the bridge, a player-role message.
  const slash = app.slice(app.indexOf('async function runFrameSlash'), app.indexOf('/** `3`, `2-4`'))
  assert.match(slash, /if \(staged !== null\) putDraft\(staged, \{ context, focus: false \}\)/)
  assert.match(slash, /if \(staged !== null\) putDraft\(staged, \{ context \}\)/)
  assert.match(slash, /case 'setinput':\s*putDraft\(text, \{ context \}\)/)
  assert.match(app, /input: \(text, context\) => putDraft\(text, \{ context, focus: false \}\)/)
  assert.match(app, /if \(said\) putDraft\(said, \{ context, focus: false \}\)/)
  // A choice and 编辑重发 carry their floor's writers (AA3, AA4).
  assert.match(app, /onFill: text => pickChoice\(text, node\), onSend: text => sendChoice\(text, node\)/)
  assert.match(app, /putDraft\(node\.text, \{ by: floorWriters\(node\), focus: false \}\)/)
  assert.match(app, /putDraft\(choice\.dataset\.choice, \{ by: choiceWriters\(/)
  assert.match(app, /fill: text => fillInput\(text, choiceWriters\(\)\)/)
  // Not let go when the box is emptied (AA5); let go once sent (AA6).
  assert.doesNotMatch(app, /draftStillBy|if \(!now \|\|/)
  const send = app.slice(app.indexOf('const send = guard('), app.indexOf('/** What a turn already came to'))
  assert.match(send, /const by = \[\.\.\.new Set\(\[nextSendBy, \.\.\.draftWritersNow\(\)\]\.flat\(\)\.filter\(Boolean\)\)\]/)
  assert.match(send, /draftWriters\.clear\(\)/)
  // Nowhere else is the box's value set to something a frame or a floor gave.
  for (const line of app.split('\n').filter(line => /\$\('input'\)\.value = (?!'')/.test(line))) assert.fail(`the box written past putDraft: ${line.trim()}`)
})

test('第十二次复核 AA7: a player\'s message a plugin wrote says so too (source of app.js)', () => {
  const app = readFileSync(new URL('../web/app.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n')
  assert.match(app, /isUser && !pending \? regexNotice\(chat, node, \{ own: true \}\) : null/)
  assert.match(app, /\(!own \|\| source\.nodes\?\.has\(node\.id\)\)/)
})

test('第十二次复核 AA3: several writers go with one message, and the server keeps each of the workshop\'s', () => {
  const http2 = readFileSync(new URL('../server/http.mjs', import.meta.url), 'utf8').replace(/\r\n/g, '\n')
  assert.match(http2, /by: await turnWriters\(body\.by\)/)
  const engine = readFileSync(new URL('../server/engine.mjs', import.meta.url), 'utf8').replace(/\r\n/g, '\n')
  assert.match(engine, /pluginEdits: \[\.\.\.new Set\(\[by\]\.flat\(\)\.filter\(Boolean\)\)\]/)
})

test('第十二次复核 AA8: the record\'s stamp is taken before the record is read', () => {
  const http2 = readFileSync(new URL('../server/http.mjs', import.meta.url), 'utf8').replace(/\r\n/g, '\n')
  assert.match(http2, /const pluginWritersStamp = writersStamp\n\s*const pluginWriters = \(await store\.getSettings\(\)\)\.pluginWriters/)
  assert.match(http2, /const stamp = writersStamp\n\s*return withStamp\(await store\.getSettings\(\), stamp\)/)
})

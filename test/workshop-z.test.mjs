// 第十一次复核 Z1, Z2, Z4 (plans/19-工坊代码审查): a message not in the chat yet (the one sent, while the reply is written)
// has no floor, so its pages ran with no trust check, no limits and the key to the app's bridge. Now a frame that is
// nobody's runs with its scripts off, the bridge answers none, and the pending message's pages wait. The input box takes
// a plugin's text only with 改消息 or 自己发送, and what it put there goes out as its. The record of who wrote is stamped.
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
import { browserPath, openPage } from './browser-page.mjs'
import { frameNeed } from '../web/shared/th-api.js'

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64')
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

test('第十一次复核 Z1: while the reply is written, the message sent shows its page with the scripts off (in a browser)', { skip: !browserPath() && 'no Chrome or Edge here' }, async t => {
  // An address that counts who reached it; a model that takes a few seconds to answer.
  const reached = []
  const outside = http.createServer((req, res) => {
    reached.push(req.url)
    res.writeHead(200, { 'access-control-allow-origin': '*' })
    res.end('ok')
  })
  await new Promise(resolve => outside.listen(0, '127.0.0.1', resolve))
  t.after(() => outside.close())
  const model = http.createServer(async (req, res) => {
    for await (const _ of req);
    await sleep(4000)
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    res.write(`data: ${JSON.stringify({ model: 'm1', choices: [{ delta: { content: '好。' }, finish_reason: 'stop' }] })}\n\n`)
    res.write(`data: ${JSON.stringify({ model: 'm1', choices: [], usage: { prompt_tokens: 1, completion_tokens: 1 } })}\n\n`)
    res.end('data: [DONE]\n\n')
  })
  await new Promise(resolve => model.listen(0, '127.0.0.1', resolve))
  t.after(() => model.close())
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'tavern-z1-'))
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
  const provider = normalizeProvider({ name: 'Fake', api: 'openai-completions', baseURL: `http://127.0.0.1:${model.address().port}/v1`, apiKey: 'sk-test-z', models: [{ id: 'm1' }] })
  await app.store.saveProviders([provider])
  await app.store.saveSettings({ model: `${provider.id}/m1`, privacyNotice: 1 })
  const card = await call('/api/cards/import', { method: 'POST', body: { filename: 'x.png', data: writeCardPng(PNG, { spec: 'chara_card_v2', spec_version: '2.0', data: { name: '卡', description: 'x', first_mes: '你好。', extensions: {} } }).toString('base64') } })
  const chat = await call('/api/chats', { method: 'POST', body: { cardId: card.id, greetingIndex: 0 } })
  await call(`/api/chats/${chat.id}`, { method: 'PUT', body: { title: 'Z1对话' } })

  const page = await openPage(`${root}/?mute`)
  t.after(() => page.close())
  // Each step waits for what it needs, never a set time. The chat (the only one) is open before anything is clicked: the
  // app opens it at its start.
  await page.until("document.getElementById('chat-title')?.textContent.includes('Z1对话')")
  await page.clickWhen("[...document.querySelectorAll('li')].find(li => li.textContent.includes('Z1对话'))")
  // Reselecting the open chat refreshes it; wait for the target to be ready to send.
  await page.until("!document.getElementById('send').disabled")
  const sent = `<div class="z1">页</div><script>fetch('http://127.0.0.1:${outside.address().port}/ran')</script>`
  const started = await page.evaluate(`(() => { const box = document.getElementById('input'); box.value = ${JSON.stringify(sent)}; box.dispatchEvent(new Event('input')); const button = box.form.querySelector('button[type=submit]'); button.click(); return true })()`)
  assert.ok(started)
  // Read as soon as it shows (the model answers 4 s after it is asked).
  const pending = await page.once(`document.querySelector('[data-id="pending-user"] iframe.card-frame')`, `(frame => ({ off: 'scriptsOff' in frame.dataset, sandbox: frame.getAttribute('sandbox'), card: frame.dataset.card ?? null, note: Boolean(document.querySelector('[data-id="pending-user"] .regex-notice')) }))(document.querySelector('[data-id="pending-user"] iframe.card-frame'))`).catch(() => null)
  assert.ok(pending, 'the message sent shows while the reply is written')
  // A while for a page whose scripts ran to reach outside (it must not), still before the reply.
  await sleep(1500)
  assert.equal(pending.off, true, 'its page waits with the scripts off')
  assert.doesNotMatch(pending.sandbox, /allow-scripts/)
  assert.equal(pending.note, true, 'a line says why (Z5)')
  assert.deepEqual(reached, [], 'nothing reached outside while it waited')
})

test('第十一次复核 Z1: a frame that is nobody\'s is made with its scripts off, and the bridge answers none (source)', () => {
  const render = readFileSync(new URL('../web/render.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n')
  const head = render.slice(render.indexOf('export function htmlFrame'), render.indexOf('const id = `f${++frameCounter}`'))
  assert.match(head, /if \(!context \|\| !\(context\.owner \|\| context\.cardId\)\) context = \{ \.\.\.\(context \?\? \{\}\), scriptsOff: true, hosts: \[\] \}/)
  const compat = readFileSync(new URL('../web/compat.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n')
  assert.match(compat, /!frameListens\(frame\) \|\| !frame\.dataset\.card \|\|/)
  const app = readFileSync(new URL('../web/app.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n')
  const now = app.slice(app.indexOf('function frameContextNow'), app.indexOf('function frameContextFor'))
  assert.match(now, /if \(!at\) return \{ scriptsOff: true, cardId: chat\.cardId, hosts: \[\] \}/)
})

test('第十一次复核 Z2: the input box takes a plugin\'s text only with 改消息 or 自己发送, and sends it as its (source)', () => {
  const app = readFileSync(new URL('../web/app.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n')
  // The rule is shared with the workshop's scan since 2026-12-06 (第十二条): frameNeed, either of the two.
  assert.deepEqual(frameNeed('input', { text: 'x' }), ['messages', 'send'])
  assert.match(app, /const need = frameNeed\(op, args\)\n\s+if \(Array\.isArray\(need\)\) return pluginNeedsEither\(context\.card, need\)/)
  const setinput = app.slice(app.indexOf("case 'setinput':"), app.indexOf("case 'send':", app.indexOf("case 'setinput':")))
  // Since 第十二次复核 through one entry (putDraft), which asks the abilities and keeps the writer.
  assert.match(setinput, /putDraft\(text, \{ context \}\)/)
  assert.match(app, /if \(context\) writersNeed\(context, null, \['messages', 'send'\]\)/)
  assert.match(app, /const by = \[\.\.\.new Set\(\[nextSendBy, \.\.\.draftWritersNow\(\)\]\.flat\(\)\.filter\(Boolean\)\)\]/)
  // Since 第十三次复核: as all the box's writers, and only when they are all trusted.
  assert.match(app, /await runPlayerSlash\(text, by\)/)
  const compat = readFileSync(new URL('../web/compat.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n')
  assert.match(compat, /handlers\.input\(String\(args\.text \?\? ''\), context, args\.at\)/)
})

test('第十一次复核 Z4: the record comes with a stamp that only grows, and the page keeps the newest', async t => {
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'tavern-z4-'))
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
  const first = await call('/api/settings')
  assert.equal(typeof first.pluginWritersStamp, 'number')
  await app.store.updateSettings(() => ({ pluginWriters: { 'plugin:a': { print: 'c'.repeat(64), globals: true } } }))
  const after = await call('/api/settings', { method: 'PUT', body: { forgetPluginWriter: 'plugin:a' } })
  assert.ok(after.pluginWritersStamp > first.pluginWritersStamp)
  const app2 = readFileSync(new URL('../web/app.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n')
  assert.match(app2, /if \(typeof stamp === 'number' && stamp < \(ui\.pluginWritersStamp \?\? 0\)\) return false/)
  // Read again when the page comes back, and held when it cannot be read.
  assert.match(app2, /function noteAllChanged\(\) \{[\s\S]{0,120}reloadWriters\(\)/)
  assert.match(app2, /ui\.pluginWritersUnknown = true/)
})

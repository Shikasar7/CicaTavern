// The frames' localStorage kept on the server (server/frame-storage.mjs, web/compat.js; the reviewer's 第 5 条 on
// 1328aa4, the design session's choice 2026-12-06), in a browser: a card's page filling its room throws there and then;
// a plugin running beside it hears nothing of it, even with the browser's own storage nearly full; what a browser kept
// before is taken over; all of it is there again after the app starts again.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { writeCardPng } from '../server/cards.mjs'
import { PLUGIN_FORMAT } from '../server/plugins.mjs'
import { browserPath, openPage } from './browser-page.mjs'

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64')
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

// A card whose opening page keeps 30 000 Chinese characters (90 KB: past what keepalive requests may carry, the
// reviewer's 第 1 条 on 9473618; read back after a restart as `zhSeen`), then fills its room: saves of 50 000 characters,
// the tenth past it. What it was told the last time it ran is kept as `was`.
const FILLER = "```html\n<div>存东西</div><script>\nconst was = localStorage.getItem('threw')\nif (localStorage.getItem('zh')) localStorage.setItem('zhSeen', String(localStorage.getItem('zh').length))\nelse localStorage.setItem('zh', '字'.repeat(30000))\nlet threw = ''\ntry { for (let i = 0; i < 12; i++) localStorage.setItem('k' + i, 'x'.repeat(50000)) } catch (e) { threw = e.name }\nlocalStorage.setItem('threw', threw)\nif (was !== null) localStorage.setItem('was', was)\n</script>\n```"
// A plugin beside it that counts every word about room it hears, and keeps the count.
const LISTENER = "let heard = 0\naddEventListener('message', e => { if (e.data && typeof e.data.agentTavernStorageRoom === 'number') heard++ })\nlocalStorage.setItem('mine', 'y'.repeat(1000))\nsetTimeout(() => localStorage.setItem('heard', String(heard)), 9000)"

test('the frames\' localStorage on the server, in a browser: a full card throws there and then, a plugin beside it hears nothing, a browser\'s old keys move over, all of it there after a restart', { skip: !browserPath() && 'no Chrome or Edge here' }, async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'tavern-frame-storage-page-'))
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }))
  const start = async () => {
    const app = createApp({ dataRoot: root, proxy: 'off', edition: 'release' })
    const server = await app.listen({ port: 0 })
    const base = `http://127.0.0.1:${server.address().port}`
    const call = async (p, body, method = body ? 'POST' : 'GET') => (await fetch(base + p, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: body ? JSON.stringify(body) : undefined })).json()
    const stop = async () => {
      app.network?.stop()
      server.closeAllConnections?.()
      await new Promise(resolve => server.close(resolve))
    }
    return { app, base, call, stop }
  }
  let one = await start()
  await one.app.store.saveSettings({ privacyNotice: 1 })
  const card = await one.call('/api/cards/import', { filename: '满.png', data: writeCardPng(PNG, { spec: 'chara_card_v2', spec_version: '2.0', data: { name: '存满的卡', description: 'x', first_mes: FILLER, extensions: {} } }).toString('base64') })
  await one.call('/api/chats', { cardId: card.id, greetingIndex: 0 })
  const plugin = await one.call('/api/plugins/import', { filename: 'ear.json', data: Buffer.from(JSON.stringify({ format: PLUGIN_FORMAT, version: 1, name: '旁听', about: '', scripts: [{ type: 'script', enabled: true, name: 's', id: 's', content: LISTENER, info: '', button: { enabled: true, buttons: [] }, data: {} }], pages: {} })).toString('base64') })
  await one.call(`/api/plugins/${plugin.id}`, { on: true }, 'PUT')

  let page = await openPage(`${one.base}/?mute`)
  t.after(() => page?.close())
  // As a browser had it before: a card's keys in its own localStorage, and the rest of that storage nearly full (in the
  // browser's own storage, one card filling it told every frame there was no room).
  await page.evaluate("localStorage.setItem('agent-tavern:frame-storage', JSON.stringify({ cards: { 'card-legacy': { hello: '旧的' } } })); localStorage.setItem('zz-filler', 'z'.repeat(4600000))")
  await page.evaluate('location.reload()')
  // As the server keeps them, per owner: the card's, the plugin's (global:<its name>), and the one moved over.
  // A plugin's under plugin:<its id> (M4 on 153d2cf), apart from a global script of its name.
  const EAR = `plugin:${plugin.id}`
  const owners = async () => Object.fromEntries(await Promise.all([card.id, EAR, 'card-legacy'].map(async owner => [owner, (await one.call(`/api/frame-storage/owner?owner=${encodeURIComponent(owner)}`)).data])))
  const ownerOf = (all, test) => Object.entries(all).find(([, own]) => test(own))
  let all = {}
  // Read again till all three are there (the old keys too: moved over when the page started again), then checked as read.
  for (let i = 0; i < 60; i++) {
    all = await owners()
    if (all[card.id]?.threw !== undefined && all[EAR]?.heard !== undefined && all['card-legacy']) break
    await sleep(500)
  }
  assert.equal(all[card.id]?.threw, 'QuotaExceededError', 'the card past its room: thrown there and then')
  assert.deepEqual(Object.keys(all[card.id]).filter(key => /^k\d+$/.test(key)).length, 9, 'nine of 50 000 beside 30 000 Chinese characters: the tenth past its room')
  assert.equal(all[card.id].zh.length, 30_000, '30 000 Chinese characters (90 KB) kept')
  const [earOwner, ear] = ownerOf(all, own => own.heard !== undefined) ?? []
  assert.ok(earOwner && earOwner !== card.id, 'the plugin keeps its own')
  assert.equal(ear.heard, '0', 'the plugin heard nothing of the card')
  assert.equal(ear.mine.length, 1000)
  // The browser's old keys: on the server now, out of the browser.
  assert.deepEqual(all['card-legacy'], { hello: '旧的' })
  assert.equal(await page.evaluate("localStorage.getItem('agent-tavern:frame-storage')"), null)
  await page.close()
  page = null

  // The app started again (another port: another browser storage too): the card's page reads what it kept.
  await one.stop()
  one = await start()
  t.after(() => one.stop())
  page = await openPage(`${one.base}/?mute`)
  // Read again till both are there (each save reaches the server on its own), then checked as read.
  let again = {}
  for (let i = 0; i < 60 && !(again[card.id]?.was !== undefined && again[card.id]?.zhSeen !== undefined); i++) {
    await sleep(500)
    again = await owners()
  }
  assert.equal(again[card.id]?.was, 'QuotaExceededError', 'what it kept, read again after a restart')
  assert.equal(again[card.id].zhSeen, '30000', 'its 30 000 Chinese characters too')
  assert.deepEqual(again['card-legacy'], { hello: '旧的' })
})

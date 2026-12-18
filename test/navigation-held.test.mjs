// 正则限时: a chat whose opening held the page is not opened by itself at the next start; once the display regex
// that never finishes is found and left out, it is opened (web/app.js recoverHeldChat).
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { openPage, browserPath } from './browser-page.mjs'

test('a chat that held the page: its regex that never ends is left out, then the chat is opened', { skip: !browserPath() }, async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'cica-held-'))
  const app = createApp({ dataRoot: root, proxy: 'off' })
  const server = await app.listen({ port: 0, listen: 'local' })
  let page
  t.after(async () => {
    await page?.close()
    await new Promise(done => { server.close(done); server.closeAllConnections() })
    await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 })
  })
  const base = 'http://127.0.0.1:' + server.address().port
  async function post(endpoint, body) {
    const response = await fetch(base + '/api/' + endpoint, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: JSON.stringify(body),
    })
    assert.ok(response.ok, endpoint)
    return response.json()
  }
  // (a+)+$ on a run of a's that does not reach the end never finishes: what held the page.
  const json = {
    spec: 'chara_card_v2', spec_version: '2.0',
    data: {
      name: 'Held', description: 'demo', first_mes: 'hello-held ' + 'a'.repeat(40) + '!',
      extensions: { regex_scripts: [{ id: 'r1', scriptName: 'never-ends', findRegex: '/(a+)+$/', replaceString: '', placement: [2], markdownOnly: true, disabled: false }] },
    },
  }
  const { id } = await post('cards/import', { data: Buffer.from(JSON.stringify(json)).toString('base64'), filename: 'held.json' })
  const chat = await post('chats', { cardId: id, greetingIndex: 0 })

  page = await openPage('about:blank')
  // As the last start left it: this chat was being opened when the page stopped answering.
  await page.cdp('Page.addScriptToEvaluateOnNewDocument', { source: `try {
    if (!sessionStorage.getItem('held-set')) {
      sessionStorage.setItem('held-set', '1')
      localStorage.setItem('cicatavern.opening', ${JSON.stringify(JSON.stringify({ chatId: chat.id, title: 'Held chat' }))})
    }
  } catch {}` })
  await page.cdp('Page.navigate', { url: base + '/?mute' })
  // The card is selected at once, the chat is not opened while its regex is looked into.
  await page.until("document.querySelector('#card-list .active .item-name')?.textContent === 'Held'", 15000)
  await page.until("document.querySelector('#transcript')?.textContent.includes('hello-held')", 60000)
  const state = await page.evaluate(`({
    kept: JSON.parse(localStorage.getItem('cicatavern.slowDisplayRegex')),
    active: document.querySelector('#chat-list .active') !== null,
    said: document.querySelector('#toast')?.textContent ?? '',
    sendable: !document.querySelector('#send').disabled,
  })`)
  assert.deepEqual(state.kept, ['/(a+)+$/'], 'the regex is remembered as one to leave out on this device')
  assert.equal(state.active, true, 'the chat is the one picked in the list')
  assert.match(state.said, /never-ends/, 'and the page says which regex it leaves out')
  assert.equal(state.sendable, true)
})

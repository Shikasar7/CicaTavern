// No local profiles or real peers: the test app's timers are off and discovery is loopback only.
import assert from 'node:assert/strict'
import test from 'node:test'
import { browserPath, openPage } from './browser-page.mjs'
import { pairedPair, card, chat, nodes } from './sync-helpers.mjs'
import { createSync } from '../server/sync/index.mjs'

const seed = async (a, b, id) => {
  for (const i of [1, 2]) {
    await a.put(`cards/c${i}/card.json`, card('c' + i, 'Sample' + i))
    const turns = nodes('hello', 'initial-' + i)
    turns.n1.display = turns.n1.text
    await a.put(`chats/h${i}.json`, chat('h' + i, 'c' + i, turns, { title: 'case' + i }))
  }
  const result = await b.ok('/api/sync/peers/' + id + '/now', { method: 'POST' })
  assert.deepEqual(result.errors, [])
}
const update = async (a, text) => {
  const doc = await a.read('chats/h1.json')
  doc.nodes.n1.text = doc.nodes.n1.display = text
  doc.updatedAt = new Date().toISOString()
  await a.put('chats/h1.json', doc)
}

test('auto sync switched on after page startup checks the first selected chat and switching off takes effect', { skip: !browserPath() }, async t => {
  const { a, b, idOfA } = await pairedPair(t, { extraB: { openWait: 30000 } })
  await seed(a, b, idOfA)
  const peer = '/api/sync/peers/' + idOfA
  await b.ok(peer, { method: 'PUT', body: { auto: false } })
  await b.app.store.saveSettings({ privacyNotice: 1 })
  const page = await openPage('http://127.0.0.1:' + b.app.bound().port + '/?mute', { network: true })
  t.after(() => page.close())
  const pick = async n => {
    await page.click(`#card-list li[data-id=c${n}]`)
    await page.until(`document.querySelector('#chat-title').textContent === 'case${n}'`)
  }
  const calls = () => page.requests.filter(r => r.url.endsWith('/api/sync/chat-opened')).length
  const toggle = async flag => {
    await page.click('#open-settings')
    await page.clickWhen("[...document.querySelectorAll('[data-panel=more] button')].find(b => b.textContent.trim().startsWith('多端同步'))")
    const auto = "document.querySelector('dialog.sync[open] .sync-auto input')"
    await page.until(auto + '?.checked === ' + !flag)
    await page.click('dialog.sync[open] .sync-auto input')
    await page.until(auto + '?.checked === ' + flag + ' && !' + auto + '.disabled')
    await page.until("fetch('/api/sync').then(r => r.json()).then(v => v.peers[0].auto === " + flag + ')')
    await page.click('dialog.sync button[value=cancel]')
    await page.evaluate("document.querySelector('#settings-dialog').close()")
  }
  await pick(2)
  await toggle(true)
  await update(a, 'fresh-from-A')
  const before = calls()
  await pick(1)
  assert.equal(calls(), before + 1)
  assert.equal((await b.read('chats/h1.json')).nodes.n1.text, 'fresh-from-A')
  assert.ok(await page.evaluate("document.querySelector('#transcript').textContent.includes('fresh-from-A')"))
  await toggle(false)
  const off = calls()
  await pick(2)
  await update(a, 'after-off')
  await pick(1)
  assert.equal(calls(), off)
  assert.equal((await b.read('chats/h1.json')).nodes.n1.text, 'fresh-from-A')
})

test('a refresh just before or during a change of 自动同步 cannot roll the switch back', { skip: !browserPath() }, async t => {
  const { b, idOfA } = await pairedPair(t)
  await b.app.store.saveSettings({ privacyNotice: 1 })
  const page = await openPage(b.base + '/?mute')
  t.after(() => page.close())
  await page.click('#open-settings')
  await page.clickWhen("[...document.querySelectorAll('[data-panel=more] button')].find(b => b.textContent.trim().startsWith('多端同步'))")
  const control = 'dialog.sync[open] .sync-auto input'
  const box = `document.querySelector('${control}')`
  await page.until(`${box}?.checked`)
  const refresh = "window.dispatchEvent(new CustomEvent('cicatavern-sync', {detail:{what:'report'}}))"
  const hold = write => page.evaluate(`(() => {
    window.oldList = document.querySelector('dialog.sync .sync-peer')
    window.releaseSync = null
    const real = window.fetch.bind(window)
    window.fetch = async (url, options) => {
      if (${write ? `String(url) !== '/api/sync/peers/${idOfA}' || options?.method !== 'PUT'` : "String(url) !== '/api/sync'"}) return real(url, options)
      window.fetch = real
      const old = ${write ? 'null' : 'await real(url, options)'}
      await new Promise(go => { window.releaseSync = go })
      return old ?? real(url, options)
    }
  })()`)
  const redrawn = () => page.until("document.querySelector('dialog.sync .sync-peer') !== window.oldList")
  const saved = async expected => {
    await page.until(`${box} && !${box}.disabled`)
    assert.equal(await page.evaluate(box + '.checked'), expected)
    assert.equal((await b.ok('/api/sync')).peers[0].auto, expected)
  }
  // A report's response is already on its way when the player turns sync off.
  await hold(false)
  await page.evaluate(refresh)
  await page.until('Boolean(window.releaseSync)')
  await page.click(control)
  await saved(false)
  await page.evaluate('window.releaseSync()')
  await redrawn()
  await saved(false)
  // Turning it back on takes longer than a concurrent refresh.
  await hold(true)
  await page.click(control)
  await page.until('Boolean(window.releaseSync)')
  await page.evaluate(refresh)
  await redrawn()
  assert.deepEqual(await page.evaluate(`[${box}.checked, ${box}.disabled]`), [true, true])
  await page.evaluate('window.releaseSync()')
  await saved(true)
})

test('an offline peer is checked once per cooldown; manual sync and a new auto preference still work', async t => {
  let time = Date.now()
  const { a, b, idOfA, port } = await pairedPair(t, { extraB: { clock: () => time, openWait: 30000, discoveryTargets: [] } })
  await seed(a, b, idOfA)
  const events = []
  const off = b.app.sync.onEvent(e => { if (e.what === 'start') events.push(e.peer) })
  t.after(off)
  await a.app.sync.stop()
  const open = chatId => b.ok('/api/sync/chat-opened', { method: 'POST', body: { chatId } })
  await Promise.all([open('h1'), open('h1'), open('h2')])
  assert.equal(events.length, 1)
  await open('h1')
  assert.equal(events.length, 1)
  time += 31000
  await open('h2')
  assert.equal(events.length, 2)
  // Restart on the same test port. This measures manual bypass of the
  // cooldown without depending on a UDP broadcast finding a new port.
  const restored = createSync(a.app.store, { timers: false, port, discoveryPort: 0, discoveryTargets: [] })
  t.after(() => restored.stop())
  await restored.start(0)
  assert.equal(restored.serverPort(), port)
  await update(a, 'returned')
  const result = await b.ok('/api/sync/peers/' + idOfA + '/now', { method: 'POST' })
  assert.equal(result.pulled, 1)
  await update(a, 'auto-again')
  assert.equal((await open('h1')).updated, true)
  assert.equal((await b.read('chats/h1.json')).nodes.n1.text, 'auto-again')
  await b.ok('/api/sync/peers/' + idOfA, { method: 'PUT', body: { auto: false } })
  const count = events.length
  await open('h2')
  assert.equal(events.length, count)
})

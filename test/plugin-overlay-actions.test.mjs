// A real host and a sandboxed test plugin. The plugin reports only its own
// results; no editor state, grants or private bridge methods are stubbed.
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { openPage, browserPath } from './browser-page.mjs'

const encoded = value => Buffer.from(JSON.stringify(value)).toString('base64')

// An import fixture without requires.app, so it can exercise the pre-release
// implementation before the version bump. Distributable plugins declare it.
function example(cardId, chatId, otherId, revision) {
  const html = `<style>button{position:fixed;left:50px;width:160px;height:36px}</style>
    <script>
    const report = (name, value) => parent.postMessage({ overlayTest: true, name, value }, '*')
    const outcome = async task => {
      try { return await task() } catch (error) { return error.message }
    }
    const card = ${JSON.stringify(cardId)}, chat = ${JSON.stringify(chatId)}, other = ${JSON.stringify(otherId)}
    const patch = { favorite: true, pinned: true, group: 'Reading together every evening, just us' }
    CicaTavern.ui.onThemeChange(theme => report('theme', theme.lang))
    CicaTavern.overlay.onOpen(async () => {
      const theme = await CicaTavern.ui.theme()
      const before = await CicaTavern.overlay.preferences.get()
      await CicaTavern.overlay.preferences.set({ order: 'name' })
      const tooBig = await outcome(() => CicaTavern.overlay.preferences.set({ value: '茶'.repeat(6000) }))
      report('ready', {
        revision: ${revision}, lang: theme.lang, accent: theme.colors['--accent'],
        before, tooBig, saved: await CicaTavern.overlay.preferences.get(),
        switching: await outcome(() => CicaTavern.navigation.openChat(other)),
        reading: await outcome(() => CicaTavern.navigation.current()),
        edit: await outcome(() => CicaTavern.library.updateCard(card, patch)),
        ui: await outcome(() => CicaTavern.ui.dialog({ title: 'Test', text: 'Question', buttons: ['One'] })),
      })
    })
    function action(i, name, handler) {
      const b = document.createElement('button')
      b.style.top = (90 + 45 * (i % 6)) + 'px'
      if (i >= 6) b.style.left = '260px'
      b.textContent = name
      addEventListener('message', e => {
        if (e.source !== parent || e.data?.fixtureFocus !== i) return
        b.focus()
        if (document.activeElement === b) report('focused', i)
      })
      b.onclick = async event => { if (event.isTrusted) report(name, await outcome(handler)) }
      document.body.append(b)
    }
    </script><body><script>
    action(0, 'edit', () => CicaTavern.library.updateCard(card, patch))
    action(1, 'rename', () => CicaTavern.library.renameChat(chat, 'New title'))
    action(2, 'question', () => CicaTavern.ui.dialog({ title: 'Pick', text: '<b>Hello</b>', buttons: ['One','Two'] }))
    action(3, 'toast', () => CicaTavern.ui.toast('Hi there'))
    action(4, 'screen', () => CicaTavern.ui.open('settings'))
    action(5, 'unsupported', () => CicaTavern.ui.open('missing'))
    action(6, 'card', async () => (await CicaTavern.navigation.cards()).find(c => c.id === card))
    ;['presets', 'worldbooks', 'gallery', 'memory', 'plugins'].forEach((name, i) =>
      action(i + 7, name, () => CicaTavern.ui.open(name)))
    </script>`
  return { format: 'cicatavern-plugin', version: 1, name: 'Orbit check', pages: { overlay: { title: 'Checks', html } } }
}

test('overlay: basic preferences and theme, each ability turned off alone, gestures, host confirmations and version changes', { skip: !browserPath() }, async t => {
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'cica-overlay-actions-'))
  const app = createApp({ dataRoot, proxy: 'off' })
  const server = await app.listen({ port: 0 })
  const root = 'http://127.0.0.1:' + server.address().port
  let page
  t.after(async () => {
    await page?.close()
    app.network.stop()
    server.closeAllConnections()
    await new Promise(done => server.close(done))
    await rm(dataRoot, { recursive: true, force: true, maxRetries: 5 })
  })
  async function submit(url, body, method = 'POST') {
    const result = await fetch(root + '/api/' + url, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: JSON.stringify(body) })
    const json = await result.json()
    assert.ok(result.ok, url + ': ' + json.error)
    return json
  }
  const { id } = await submit('cards/import', { filename: 'tea.json', data: encoded({ name: 'Tea', description: 'Demo', first_mes: 'Hello' }) })
  const other = await submit('chats', { cardId: id, greetingIndex: 0 })
  const chat = await submit('chats', { cardId: id, greetingIndex: 0 })
  await submit('chats/' + chat.id, { title: 'Original' }, 'PUT')
  const install = async (revision, replace) => {
    const data = encoded(example(id, chat.id, other.id, revision))
    const plugin = await submit('plugins/import', { filename: 'overlay.json', data, replace })
    assert.deepEqual(plugin.uses, ['overlay', 'navigationRead', 'navigationSwitch', 'appUi', 'libraryEdit'])
    if (!plugin.on) await submit('plugins/' + plugin.id, { on: true }, 'PUT')
    return plugin.id
  }
  const plugin = await install(1)
  page = await openPage('about:blank')
  await page.cdp('Page.addScriptToEvaluateOnNewDocument', { source: `
    window.outcomes = {}
    window.confirmations = []
    window.confirm = text => { confirmations.push(text); return window.allow === true }
    addEventListener('message', e => {
      if (e.data?.overlayTest && e.source === document.querySelector('.plugin-overlay iframe')?.contentWindow) {
        outcomes[e.data.name] = e.data.value
      }
    })` })
  await page.cdp('Page.navigate', { url: root + '/' })
  await page.media([{ name: 'prefers-reduced-motion', value: 'reduce' }])
  const result = name => page.once('Object.hasOwn(window.outcomes, "' + name + '")', 'outcomes.' + name)
  const FOUR = ['navigationRead', 'navigationSwitch', 'appUi', 'libraryEdit']
  const press = async (i, name) => {
    // A visible iframe can still be missing from the browser's compositor
    // hit-test tree. Focus the exact fixture button, wait for both documents
    // to agree, then send a single trusted Space activation. No action retries.
    await page.evaluate(`(() => {
      delete outcomes[${JSON.stringify(name)}]
      delete outcomes.focused
      const frame = document.querySelector('.plugin-overlay[open] iframe')
      // An iframe focused by the host before its document loaded may be
      // active in the parent without keyboard focus inside. Re-enter it.
      document.querySelector('.plugin-overlay[open] .overlay-close').focus()
      frame.focus()
      frame.contentWindow.postMessage({ fixtureFocus: ${i} }, '*')
    })()`)
    await page.until(`outcomes.focused === ${i} && document.activeElement === document.querySelector('.plugin-overlay[open] iframe')`)
    // A synthesized text event can blur the focused frame on macOS between
    // press and release. Send just the physical Space pair, with no native scan code.
    for (const type of ['rawKeyDown', 'keyUp']) await page.cdp('Input.dispatchKeyEvent', {
      type, key: ' ', code: 'Space', windowsVirtualKeyCode: 32,
    })
  }
  await page.until("document.querySelector('#chat-title')?.textContent === 'Original'")
  for (const code of FOUR) await submit(`plugins/${plugin}/abilities`, { code, on: false }, 'PUT')
  await page.until("!document.querySelector('.plugin-orb:not([hidden])') ? false : ![...document.querySelectorAll('dialog[open]')].length")
  // The page has them off before it is opened.
  await page.until(`fetch('/api/global-scripts').then(r => r.json()).then(v => v.plugins[0].off?.length === 4)`)
  await new Promise(done => setTimeout(done, 500))
  await page.click('.plugin-orb:not([hidden])')
  const denied = await result('ready')
  assert.equal(denied.revision, 1)
  assert.ok(denied.lang && denied.accent)
  assert.deepEqual(denied.before, {})
  assert.equal(denied.tooBig, 'PREFERENCES_TOO_LARGE')
  assert.deepEqual(denied.saved, { order: 'name' })
  for (const key of ['reading', 'switching', 'ui', 'edit']) assert.equal(denied[key], 'NOT_ALLOWED', key)
  await press(0, 'edit')
  assert.equal(await result('edit'), 'NOT_ALLOWED')
  assert.equal((await app.store.getCard(id)).favorite ?? false, false)
  assert.deepEqual(await page.evaluate('confirmations'), [])
  await page.evaluate("document.documentElement.lang = 'en-US'")
  assert.equal(await result('theme'), 'en-US')
  await page.click('.overlay-close')
  await page.click('#open-settings')
  await page.clickWhen("[...document.querySelectorAll('[data-panel=more] button')].find(b => b.textContent.trim().startsWith('插件'))")
  await page.clickWhen("[...document.querySelectorAll('.plugins-dialog[open] button')].find(b => b.textContent==='权限…')")
  await page.until("!!document.querySelector('.plugin-permissions[open]')")
  assert.deepEqual(await page.evaluate("[...document.querySelectorAll('.plugin-permissions .switch')].map(i=>i.checked)"), [true, false, false, false, false], 'the overlay itself, then the four')
  for (let i = 1; i < 5; i++) {
    const one = `document.querySelectorAll('.plugin-permissions .switch')[${i}]`
    await page.evaluate(`${one}.click()`)
    await page.until(`${one}.checked && !${one}.disabled`)
  }
  await page.evaluate("delete outcomes.ready")
  await page.evaluate("document.querySelectorAll('dialog[open]').forEach(d=>d.close())")
  await page.click('.plugin-orb')
  const allowed = await result('ready')
  assert.deepEqual(allowed.before, { order: 'name' })
  assert.equal(allowed.reading.chatId, chat.id)
  for (const key of ['switching', 'edit', 'ui']) assert.equal(allowed[key], 'NEED_GESTURE', key)
  assert.equal(await page.evaluate("document.querySelector('#chat-title').textContent"), 'Original')

  await press(2, 'question')
  await page.until("!!document.querySelector('.overlay-question[open]')")
  assert.equal(await page.evaluate("document.querySelector('.overlay-question p').textContent"), '<b>Hello</b>')
  await page.click('.overlay-question .ghost')
  assert.equal(await result('question'), -1)
  await press(2, 'question')
  await page.click('.overlay-question .row button:last-child')
  assert.equal(await result('question'), 1)
  await press(3, 'toast')
  assert.equal(await result('toast'), true)
  assert.match(await page.evaluate("document.querySelector('#toast').textContent"), /Orbit check · Hi there/)
  await press(5, 'unsupported')
  assert.equal(await result('unsupported'), 'UNKNOWN_SCREEN')
  for (const allow of [false, true]) {
    await page.evaluate('window.allow = ' + allow)
    await press(0, 'edit')
    assert.equal(await result('edit'), allow)
    const card = await app.store.getCard(id)
    assert.deepEqual([!!card.favorite, !!card.pinned, card.group || ''], [allow, allow, allow ? 'Reading together every evening' : ''])
    await press(1, 'rename')
    assert.equal(await result('rename'), allow)
    assert.equal((await app.store.getChat(chat.id)).title, allow ? 'New title' : 'Original')
  }
  assert.equal(await page.evaluate("confirmations.length"), 4)
  await press(6, 'card')
  const row = await result('card')
  assert.deepEqual([row.favorite, row.pinned, row.group], [true, true, 'Reading together every evening'])
  for (const [i, screen] of ['#preset-dialog', '#book-dialog', '.gallery', '#memory-dialog', '.plugins-dialog'].entries()) {
    await press(i + 7, 'screen')
    await page.until(`!!document.querySelector('${screen}[open]') && !document.querySelector('.plugin-overlay[open]')`)
    await page.evaluate(`document.querySelector('${screen}[open]').close(); delete outcomes.ready`)
    await page.click('.plugin-orb')
    assert.equal((await result('ready')).switching, 'NEED_GESTURE')
  }
  await press(4, 'screen')
  await page.until("!!document.querySelector('#settings-dialog[open]') && !document.querySelector('.plugin-overlay[open]')")
  assert.equal(await install(2, plugin), plugin)
  await page.evaluate('window.beforeReload = true; location.reload()')
  await page.until("!window.beforeReload && document.querySelector('#chat-title')?.textContent === 'New title'")
  await page.click('.plugin-orb:not([hidden])')
  const upgraded = await result('ready')
  assert.equal(upgraded.revision, 2)
  assert.equal(upgraded.reading.chatId, chat.id, 'an update asks nothing')
  for (const key of ['switching', 'edit', 'ui']) assert.equal(upgraded[key], 'NEED_GESTURE', key)
})

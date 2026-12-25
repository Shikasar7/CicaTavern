// What a plugin's overlay and its other frames share since 4.0.0 (web/plugin-library.js, plans/80 第四段), in the app
// itself: the player asked once for both, the refusals, going to another chat, the overlay talking with the rest of its
// plugin and with another one, and opening its panel from the overlay.
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { cleanPluginFile, PLUGIN_FORMAT, pluginNeedsApp, scanPlugin } from '../server/plugins.mjs'
import { browserPath, openPage } from './browser-page.mjs'

const skip = browserPath() ? false : 'no Chrome or Edge on this machine'
const TELL = "const tell = (...said) => parent.postMessage({ tell: said }, '*'); const code = promise => promise.then(value => ({ value }), error => ({ code: error.code }));"
const file = (name, { script, pages = {}, provides } = {}) => ({
  format: PLUGIN_FORMAT, version: 1, name, about: '', ...(provides ? { provides } : {}),
  scripts: script ? [{ type: 'script', enabled: true, name: '主程序', id: 's', content: TELL + script, info: '', button: { enabled: true, buttons: [] }, data: {} }] : [],
  pages: Object.fromEntries(Object.entries(pages).map(([which, html]) => [which, { title: which, html }])),
})
const page_ = code => `<body><script>${TELL}${code}</` + 'script></body>'

async function start(t) {
  const root = await mkdtemp(path.join(tmpdir(), 'cica-reach-'))
  const app = createApp({ dataRoot: root, proxy: 'off', edition: 'release' })
  const server = await app.listen({ port: 0 })
  const base = `http://127.0.0.1:${server.address().port}`
  let page
  t.after(async () => {
    await page?.close()
    app.network?.stop()
    server.closeAllConnections?.()
    await new Promise(done => server.close(done))
    await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  })
  await app.store.saveSettings({ privacyNotice: 1 })
  const send = async (url, body, method = 'POST') => {
    const answer = await fetch(base + url, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: JSON.stringify(body) })
    const json = await answer.json()
    assert.ok(answer.ok, `${url}: ${json.error}`)
    return json
  }
  const upload = (url, json) => send(url, { filename: 'x.json', data: Buffer.from(JSON.stringify(json)).toString('base64') })
  const card = await upload('/api/cards/import', { spec: 'chara_card_v2', data: { name: '茶馆', first_mes: '雨还在下。', extensions: {} } })
  const chats = []
  for (const title of ['第一段', '第二段']) {
    const { id } = await send('/api/chats', { cardId: card.id })
    await send(`/api/chats/${id}`, { title }, 'PUT')
    chats.push(id)
  }
  return {
    card, chats, send,
    offOf: async id => (await app.store.getGlobalScripts()).scriptPermissions?.byPlugin?.[id]?.off,
    install: async json => {
      const { id } = await upload('/api/plugins/import', json)
      await send(`/api/plugins/${id}`, { on: true }, 'PUT')
      return id
    },
    open: async (size, before = '') => {
      page = await openPage('about:blank', size)
      if (before) await page.cdp('Page.addScriptToEvaluateOnNewDocument', { source: `if (window === top) try { ${before} } catch {}` })
      await page.cdp('Page.addScriptToEvaluateOnNewDocument', { source: "window.told = {}; window.times = {}; addEventListener('message', e => { if (e.data?.tell) { told[e.data.tell[0]] = e.data.tell[1]; times[e.data.tell[0]] = (times[e.data.tell[0]] || 0) + 1 } })" })
      await page.cdp('Page.navigate', { url: base + '/?mute' })
      await page.media([{ name: 'prefers-reduced-motion', value: 'reduce' }])
      await page.until('document.documentElement.dataset.edition')
      await page.until("[...document.querySelectorAll('#card-list li')].some(li => li.textContent.includes('茶馆'))")
      // By its own click: on a phone the list is in a drawer.
      await page.evaluate("[...document.querySelectorAll('#card-list li')].find(li => li.textContent.includes('茶馆')).click()")
      return page
    },
  }
}
/** The frame of one of the plugin's pages runs what its code hung on `press`, as a real press in it. */
async function pressIn(page, selector) {
  const at = await page.until(`(() => { const box = document.querySelector(${JSON.stringify(selector)})?.getBoundingClientRect(); return box?.width > 20 && box.height > 20 ? [box.x + 20, box.y + 20] : null })()`, 10000)
  for (const type of ['mousePressed', 'mouseReleased']) await page.cdp('Input.dispatchMouseEvent', { type, x: at[0], y: at[1], button: 'left', clickCount: 1 })
}

test('a panel reaches across chats: never asked, what the player turned off refused by code, then goes to another chat', { skip, timeout: 90000 }, async t => {
  const { chats, install, open, send } = await start(t)
  const id = await install(file('对话夹', { pages: { panel: `<body style="margin:0"><button style="display:block;width:100%;height:100px">去另一段</button><script>${TELL}
    (async () => {
      const [cards, now] = await Promise.all([code(CicaTavern.navigation.cards()), code(CicaTavern.navigation.current())])
      tell('cards', cards); tell('now', now)
      const chats = await code(CicaTavern.navigation.chats())
      tell('chats', chats)
      tell('library', await code(CicaTavern.library.renameChat('x', 'y')))
      tell('unclicked', await code(CicaTavern.navigation.openChat(chats.value[0].id)))
      tell('unknown', await code(CicaTavern.navigation.avatar('没有')))
      document.querySelector('button').onclick = async () => {
        const other = chats.value.find(one => one.id !== now.value.chatId)
        tell('went', await code(CicaTavern.navigation.openChat(other.id)))
      }
      tell('ready', true)
    })()
  </` + 'script></body>' } }))
  await send(`/api/plugins/${id}/abilities`, { code: 'libraryEdit', on: false }, 'PUT')
  const page = await open()
  await page.until('told.ready', 20000)
  assert.equal(await page.evaluate("Boolean(document.querySelector('dialog[open]'))"), false, 'no question')
  const told = await page.evaluate('told')
  assert.deepEqual(told.cards.value.map(one => one.name), ['茶馆', '直连对话'])
  assert.deepEqual(told.chats.value.map(one => one.id).sort(), [...chats].sort())
  assert.equal(told.library.code, 'NOT_ALLOWED')
  assert.equal(told.unclicked.code, 'NEED_GESTURE')
  assert.equal(told.unknown.value, null)
  const other = chats.find(id => id !== told.now.value.chatId)
  await page.evaluate('delete told.ready')
  // The card clicked shows the chat once more after the start did, the panel's frame made anew: pressed again where the
  // new one had not got as far as its button.
  for (let n = 0; n < 5 && !(await page.evaluate('Boolean(told.went)')); n++) {
    await pressIn(page, '.plugin-panel iframe')
    await page.until('told.went', 2000).catch(() => {})
  }
  assert.ok(await page.evaluate('Boolean(told.went)'))
  assert.deepEqual(await page.evaluate('told.went'), { value: true })
  await page.until(`document.querySelector('#chat-title')?.textContent === ${JSON.stringify(other === chats[0] ? '第一段' : '第二段')}`, 10000)
  // Made anew with the chat.
  await page.until('told.ready', 15000)
  assert.equal((await page.evaluate('told.now')).value.chatId, other)
})

test('what this browser was told before (a tick left out) is off once, for the whole server; its switch in 权限 turns it on again', { skip, timeout: 90000 }, async t => {
  const { chats, install, open, offOf } = await start(t)
  const id = await install(file('旁观', { script: `(async () => { tell('first', await code(CicaTavern.navigation.current())); tell('second', await code(CicaTavern.navigation.current())) })()`, pages: {
    settings: page_("CicaTavern.navigation.onChange(place => tell('place', place)); CicaTavern.navigation.current().then(place => tell('settings', place), error => tell('settings', error.code))"),
  } }))
  // As 4.0.0 kept it: asked of the plugin as it was then, reading the lists left without a tick; where its button stood.
  const key = `cicatavern.overlay.${id}`
  const page = await open(undefined, `localStorage.setItem(${JSON.stringify(key)}, localStorage.getItem(${JSON.stringify(key)}) ?? ${JSON.stringify(JSON.stringify({ y: .3, version: JSON.stringify([null, 'then', null, ['navigationRead']]), grants: [] }))})`)
  await page.until('told.second', 20000)
  assert.deepEqual(await page.evaluate('[told.first.code, told.second.code]'), ['NOT_ALLOWED', 'NOT_ALLOWED'])
  await page.until(`!/grants/.test(localStorage.getItem(${JSON.stringify(key)}))`, 10000)
  assert.deepEqual(JSON.parse(await page.evaluate(`localStorage.getItem(${JSON.stringify(key)})`)), { y: .3 })
  assert.deepEqual(await offOf(id), ['navigationRead'])
  await page.clickWhen("document.querySelector('#open-settings')")
  await page.clickWhen("[...document.querySelectorAll('[data-panel=\"more\"] button')].find(one => one.textContent.trim().startsWith('插件'))")
  await page.clickWhen("[...document.querySelectorAll('.plugins-dialog[open] button')].find(one => one.textContent === '权限…')")
  const SWITCH = "[...document.querySelectorAll('.plugin-permissions[open] .switch')].at(-1)"
  await page.until(SWITCH, 10000)
  assert.equal(await page.evaluate(`${SWITCH}.checked`), false)
  await page.evaluate(`${SWITCH}.click()`)
  await page.until(`${SWITCH}.checked && !${SWITCH}.disabled`, 10000)
  assert.deepEqual(await offOf(id), [])
  await page.evaluate("document.querySelector('.plugin-permissions').close()")
  await page.clickWhen("[...document.querySelectorAll('.plugins-dialog[open] button')].find(one => /设置/.test(one.textContent))")
  await page.until('told.settings', 10000)
  const place = await page.evaluate('told.settings')
  assert.ok(chats.includes(place.chatId), JSON.stringify(place))
  // Another chat under it: this page stays, and hears it.
  await page.evaluate("document.querySelector('#chat-list li:not(.active) .item-title').click()")
  await page.until('told.place', 10000)
  assert.equal((await page.evaluate('told.place')).chatId, chats.find(id => id !== place.chatId))
})

test('two ticks left out, the page closed after the server had the first: the second goes the next time; one chosen in 权限 by hand is newer than any tick', { skip, timeout: 90000 }, async t => {
  const { install, open, offOf, send } = await start(t)
  const code = 'CicaTavern.navigation.cards(); CicaTavern.ui.open("gallery")'
  const cut = await install(file('断过的', { script: code }))
  const chosen = await install(file('选过的', { script: code }))
  for (const id of [cut, chosen]) await send(`/api/plugins/${id}/abilities`, { code: 'navigationRead', on: false }, 'PUT')
  const ticks = more => JSON.stringify(JSON.stringify({ version: JSON.stringify([null, 'then', null, ['navigationRead', 'appUi']]), grants: [], ...more }))
  const page = await open(undefined, `for (const [id, value] of [[${JSON.stringify(cut)}, ${ticks({ carrying: true })}], [${JSON.stringify(chosen)}, ${ticks({})}]]) localStorage.setItem('cicatavern.overlay.' + id, localStorage.getItem('cicatavern.overlay.' + id) ?? value)`)
  await page.until(`[${JSON.stringify(cut)}, ${JSON.stringify(chosen)}].every(id => localStorage.getItem('cicatavern.overlay.' + id) === '{}')`, 20000)
  assert.deepEqual([(await offOf(cut)).sort(), await offOf(chosen)], [['appUi', 'navigationRead'], ['navigationRead']])
})

for (const [where, size] of [['on a computer', undefined], ['on a phone, its panel in the drawer', { width: 390, height: 844 }]]) test(`an overlay talks with its plugin and another, hears events, and gives way to the panel it opens: ${where}`, { skip, timeout: 90000 }, async t => {
  const { install, open } = await start(t)
  const overlay = await install(file('悬浮窗', {
    script: "CicaTavern.plugin.onMessage(data => { if (data.ask) CicaTavern.plugin.post({ answer: data.ask + 1 }) })",
    pages: {
      panel: '<body><p>面板在这</p></body>',
      overlay: `<body style="margin:0"><button style="position:fixed;inset:0;width:100%;height:100%">打开面板</button><script>${TELL}
        CicaTavern.overlay.onOpen(() => { tell('opened', true); talk() }); CicaTavern.overlay.onClose(() => tell('closed', true))
        CicaTavern.plugin.onMessage(data => tell('answer', data))
        CicaTavern.events.on('*', event => tell(event.kind, event))
        CicaTavern.plugins.on('tea.ready', event => tell('tea', event))
        const asking = setInterval(() => CicaTavern.plugin.post({ ask: 1 }).catch(() => {}), 150)
        async function talk() {
          tell('request', await code(CicaTavern.plugins.request('茶单', 'x')))
          const [other] = await CicaTavern.plugins.list()
          tell('menu', await code(CicaTavern.plugins.request(other.id, 'tea.menu', { most: 1 })))
          tell('nothing', await code(CicaTavern.page.open()))
        }
        addEventListener('message', event => { if (event.data?.focus) { document.querySelector('button').focus(); tell('focused', true) } })
        document.querySelector('button').onclick = async () => { clearInterval(asking); tell('panel', await code(CicaTavern.panel.open().then(() => 'done'))) }
      </` + 'script></body>',
    },
  }))
  const other = await install(file('茶单', { provides: [{ type: 'tea.menu', about: '' }, { type: 'tea.ready', about: '' }], script: `
    CicaTavern.plugins.handle('tea.menu', ({ data, from }) => ({ list: ['龙井', '普洱'].slice(0, data.most), from }))
    setInterval(() => CicaTavern.plugins.emit('tea.ready', { hot: true }), 300)` }))
  const page = await open(size)
  await page.until("document.querySelector('.plugin-overlay[open]') ? true : (document.querySelector('.plugin-orb:not([hidden])')?.click(), false)", 15000)
  await page.until('told.opened && told.answer && told.menu && told.tea && told.nothing', 20000)
  const told = await page.evaluate('told')
  assert.deepEqual(told.answer, { answer: 2 })
  const from = { id: overlay, name: '悬浮窗', item: '' }
  assert.deepEqual(told.menu, { value: { list: ['龙井'], from } })
  assert.equal(told.request.code, 'unavailable')
  assert.deepEqual(told.tea, { type: 'tea.ready', data: { hot: true }, from: { id: other, name: '茶单', item: '' } })
  assert.equal(told.nothing.code, 'NO_PAGE')
  assert.equal(await page.evaluate("Boolean(document.querySelector('.plugin-overlay[open]')) && !told.closed"), true, 'refused: the overlay stays')
  await page.evaluate("Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange')); delete document.hidden")
  await page.until("told['app.hidden']", 5000)
  assert.ok(Number.isInteger((await page.evaluate("told['app.hidden']")).seq))
  // By the keyboard: an iframe in a dialog just shown can still be missing from the compositor's hit test.
  await page.evaluate("document.querySelector('.plugin-overlay .overlay-close').focus(); document.querySelector('.plugin-overlay iframe').focus(); document.querySelector('.plugin-overlay iframe').contentWindow.postMessage({ focus: 1 }, '*')")
  await page.until('told.focused', 5000)
  for (const type of ['keyDown', 'keyUp']) await page.cdp('Input.dispatchKeyEvent', { type, key: ' ', code: 'Space', windowsVirtualKeyCode: 32, text: type === 'keyDown' ? ' ' : undefined })
  await page.until('told.panel && told.closed', 10000)
  assert.deepEqual(await page.evaluate('told.panel'), { value: 'done' })
  assert.equal(await page.evaluate("Boolean(document.querySelector('.plugin-overlay[open]'))"), false)
  await page.until("(() => { const box = document.querySelector('.plugin-panel iframe')?.getBoundingClientRect(); return box && box.width > 100 && box.left >= 0 && box.right <= innerWidth + 1 && box.top < innerHeight })()", 5000)
})

test('what a file says of it: the abilities by its code, and that it needs 4.0.0', () => {
  const clean = json => cleanPluginFile(json)
  const across = clean(file('对话夹', { script: "CicaTavern.navigation.openChat('x'); CicaTavern['ui'].open('settings')" }))
  assert.deepEqual(['navigationSwitch', 'appUi'].filter(code => scanPlugin(across).uses.includes(code)), ['navigationSwitch', 'appUi'])
  assert.equal(pluginNeedsApp(across).app, '4.0.0')
  const toast = clean(file('提示', { script: "CicaTavern.ui.toast('好')" }))
  assert.ok(!scanPlugin(toast).uses.includes('appUi'), 'a frame\'s toast needs nothing')
})

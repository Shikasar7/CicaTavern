// CicaTavern.ui (web/frame-ui.js, plans/80): what a card's and a plugin's code puts on the app's own page, drawn by the
// app, pressed by the player with the mouse, and gone with the frame that put it there.
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { cleanPluginFile, PLUGIN_FORMAT, PLUGIN_LIMITS, pluginNeedsApp, scanPlugin } from '../server/plugins.mjs'
import { browserPath, openPage } from './browser-page.mjs'

const skip = browserPath() ? false : 'no Chrome or Edge on this machine'
const script = (name, content) => ({ type: 'script', enabled: true, name, id: name, content, info: '', button: { enabled: true, buttons: [] }, data: {} })
const plugin = (name, content, more = {}) => ({ format: PLUGIN_FORMAT, version: 1, name, about: '', scripts: [script(name, content)], pages: {}, ...more })

async function start(t, { width, height, mobile = false }) {
  const root = await mkdtemp(path.join(tmpdir(), 'cica-frame-ui-'))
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
  const install = async json => {
    const { id } = await upload('/api/plugins/import', json)
    await send(`/api/plugins/${id}`, { on: true }, 'PUT')
    return id
  }
  const card = await upload('/api/cards/import', { spec: 'chara_card_v2', data: { name: '茶馆', first_mes: '雨还在下，掌柜的抬头看了你一眼。', extensions: {} } })
  const chat = await send('/api/chats', { cardId: card.id })
  const open = async ({ chat = true } = {}) => {
    page = await openPage('about:blank')
    await page.cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile })
    if (mobile) await page.cdp('Emulation.setTouchEmulationEnabled', { enabled: true })
    if (mobile) await page.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'hover', value: 'none' }, { name: 'pointer', value: 'coarse' }] })
    await page.cdp('Page.addScriptToEvaluateOnNewDocument', { source: "window.told = []; addEventListener('message', e => { if (e.data?.tell) told.push(e.data.tell) })" })
    await page.cdp('Page.navigate', { url: base + '/?mute' })
    await page.until("document.documentElement.dataset.edition")
    if (!chat) return page
    if (mobile) await page.clickWhen("document.querySelector('#toggle-left')")
    await page.clickWhen("[...document.querySelectorAll('#card-list li')].find(li => li.textContent.includes('茶馆'))")
    return page
  }
  const shot = async name => {
    if (!process.env.SCREENSHOTS) return
    await mkdir(process.env.SCREENSHOTS, { recursive: true })
    await writeFile(path.join(process.env.SCREENSHOTS, `${name}.png`), Buffer.from((await page.cdp('Page.captureScreenshot')).data, 'base64'))
  }
  return { app, send, install, card, chat, open, shot }
}
const TELL = "const tell = (...said) => parent.postMessage({ tell: said }, '*');"
const told = page => page.evaluate('JSON.stringify(told)').then(JSON.parse)
const press = (page, find) => page.clickWhen(find)
const entry = label => `[...document.querySelectorAll('.pop-menu [role=menuitem], .select-sheet [role=menuitem]')].find(one => one.textContent.includes(${JSON.stringify(label)}))`

test('entries, a line under a message, the input box, a dialog: drawn by the app, pressed, gone with the plugin', { skip, timeout: 90000 }, async t => {
  const { send, install, open, shot } = await start(t, { width: 1300, height: 860 })
  const comm = await install(plugin('随身通讯器', `${TELL}
    const ui = CicaTavern.ui
    let nth = 0
    ui.menu.add({ id: 'keep', label: '记入通讯录', hint: '把选中的人存下来', where: 'message' }, async said => {
      tell('message', said)
      tell('window', await CicaTavern.scriptWindow.open({ size: 'docked' }))
    })
    ui.menu.add({ id: 'mine', label: '只在玩家的话上', where: 'message', role: 'user' }, () => {})
    ui.menu.add({ id: 'open', label: '打开通讯录', where: 'chat' }, async said => {
      tell('chat', said)
      tell('answer', await ui.dialog({ title: '新联系人', text: '叫什么名字？', input: { value: '掌柜' }, buttons: ['存下', { label: '删掉', danger: true }] }))
      tell('answer', await ui.dialog({ text: '第二个' }))
    })
    const line = () => ui.message.set(-1, { badge: '新消息', tone: 'good', note: '掌柜发来一条', buttons: [{ label: '回复', onClick: async said => {
      tell('button', said)
      tell('input', await ui.input.set('甲乙丙', { at: 'replace' }))
      tell('input', await ui.input.set('丁', { at: 'end' }))
      nth++
      tell('again', await ui.message.set(-1, { badge: '已回 ' + nth }))
    } }] })
    line().then(on => tell('line', on))
    try { ui.menu.add({ id: 'x', label: 'x', where: 'topbar' }, () => {}) } catch (error) { tell('wrong', error.message) }
    document.body.innerHTML = '<div style="width:200px;height:80px">通讯录</div>'`))
  await install(plugin('记账本', "for (let i = 0; i < 9; i++) CicaTavern.ui.menu.add({ id: String(i), label: '第' + i + '笔', where: 'chat' }, () => {})"))
  const page = await open()
  await page.until("told.some(one => one[0] === 'line') && document.querySelector('.frame-note')")
  assert.deepEqual((await told(page)).filter(one => ['line', 'wrong'].includes(one[0])).map(one => one[0] === 'line' ? one[1] : /where/.test(one[1])).sort(), [true, true])
  assert.equal(await page.evaluate("document.querySelector('.msg[data-id] > .frame-notes').innerText.replace(/\\s+/g, ' ')"), '随身通讯器 新消息 掌柜发来一条 回复')

  // A message's ⋯: under the plugin's name, with what the player has selected; the press opens its window.
  await page.evaluate("(() => { const words = document.querySelector('.msg-body p')?.firstChild ?? document.querySelector('.msg-body').firstChild; getSelection().setBaseAndExtent(words, 0, words, 4) })()")
  await press(page, "document.querySelector('.msg .msg-more')")
  await page.until(entry('记入通讯录'))
  assert.equal(await page.evaluate(`Boolean(${entry('只在玩家的话上')})`), false)
  await shot('desktop-menu')
  await press(page, entry('记入通讯录'))
  await page.until("told.some(one => one[0] === 'window')")
  let said = Object.fromEntries(await told(page))
  assert.deepEqual([said.message.messageId, said.message.role, said.message.text], [0, 'assistant', '雨还在下'])
  assert.ok(said.message.nodeId)
  assert.deepEqual(said.window, { ok: true, mode: 'docked' })

  // Its button: into the input box, and the line replaced in place.
  await press(page, "document.querySelector('.frame-note-acts button')")
  await page.until("told.some(one => one[0] === 'again')")
  assert.deepEqual((await told(page)).filter(one => one[0] === 'input').map(one => one[1]), ['甲乙丙', '甲乙丙丁'])
  assert.equal(await page.evaluate("document.querySelector('#input').value"), '甲乙丙丁')
  assert.equal(await page.evaluate("document.querySelectorAll('.frame-notes').length + '|' + document.querySelector('.frame-note').innerText.replace(/\\s+/g, ' ')"), '1|随身通讯器 已回 1')

  // By the input box, each plugin's under its name, at most eight of one.
  await press(page, "document.querySelector('#frame-menu')")
  await page.until(entry('打开通讯录'))
  assert.equal(await page.evaluate("[...document.querySelectorAll('.pop-menu [role=menuitem]')].filter(one => /第\\d笔/.test(one.textContent)).length"), 8)
  await press(page, entry('打开通讯录'))
  await page.until("document.querySelector('dialog.frame-ask[open] input')")
  await shot('desktop-dialog')
  assert.equal(await page.evaluate("document.querySelector('.frame-ask-by').textContent"), '随身通讯器')
  await page.evaluate("document.querySelector('.frame-ask input').value = '老周'")
  await press(page, "[...document.querySelectorAll('.frame-ask button')].find(one => one.textContent === '存下')")
  await page.until("document.querySelector('.frame-ask-text')?.textContent === '第二个'")
  await page.cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
  await page.until("told.filter(one => one[0] === 'answer').length === 2")
  assert.deepEqual((await told(page)).filter(one => one[0] === 'answer').map(one => one[1]), [{ button: 0, text: '老周' }, { closed: true }])

  // The plugin off: nothing of it left.
  await send(`/api/plugins/${comm}`, { on: false }, 'PUT')
  await page.evaluate("document.querySelectorAll('iframe[data-card^=\"plugin:\"]').forEach(one => one.remove())")
  await page.until("!document.querySelector('.frame-notes') && document.querySelector('#frame-menu').hidden")
})

test('a card\'s own page may too; on a phone the menus are sheets; in the visual novel they are in its own menus', { skip, timeout: 90000 }, async t => {
  const { install, open, shot } = await start(t, { width: 390, height: 844, mobile: true })
  await install(plugin('随身通讯器', `${TELL}
    CicaTavern.ui.menu.add({ id: 'keep', label: '记入通讯录', hint: '存下这个人', where: 'message' }, said => tell('message', said))
    CicaTavern.ui.menu.add({ id: 'open', label: '打开通讯录', where: 'chat' }, () => tell('chat'))
    CicaTavern.ui.message.set(0, { badge: '新消息', note: '${'掌柜发来一条很长的话。'.repeat(12)}', buttons: [{ label: '回复', onClick() {} }] })`))
  const page = await open()
  await page.until("document.querySelector('.frame-note')")
  await page.until("!document.querySelector('#app, .app').classList.contains('show-left')")
  await page.evaluate('new Promise(done => setTimeout(done, 400))')
  await shot('phone-note')
  assert.ok(await page.evaluate("(() => { const text = document.querySelector('.frame-note-text'); return text.scrollHeight > text.clientHeight + 4 })()"), 'folded to two lines')
  await press(page, "document.querySelector('.frame-note-text')")
  assert.ok(await page.evaluate("(() => { const text = document.querySelector('.frame-note-text'); return text.scrollHeight <= text.clientHeight + 4 && text.getAttribute('aria-expanded') === 'true' })()"))
  assert.ok(await page.evaluate("document.documentElement.scrollWidth <= innerWidth && document.querySelector('.frame-notes').getBoundingClientRect().right <= innerWidth"))
  assert.ok(await page.evaluate("document.querySelector('.frame-note-acts button').getBoundingClientRect().height >= 40"))
  await press(page, "document.querySelector('.msg .msg-more')")
  await page.until(`document.querySelector('dialog.select-sheet[open]') && ${entry('记入通讯录')}`)
  await page.evaluate(`${entry('记入通讯录')}.scrollIntoView({ block: 'center' })`)
  await page.evaluate('new Promise(done => setTimeout(done, 400))')
  await shot('phone-sheet')
  await press(page, entry('记入通讯录'))
  await page.until("told.some(one => one[0] === 'message')")
  await press(page, "document.querySelector('#frame-menu')")
  await press(page, entry('打开通讯录'))
  await page.until("told.some(one => one[0] === 'chat')")

  // The visual novel: the input box's in 游戏, a message's in the 回看.
  await page.evaluate("document.querySelector('#vn-toggle').click()")
  await page.until("document.querySelector('.stage.vn-on')")
  // What the app asks the first time, one after the other.
  for (const no of ['这次不用', '不再提示']) await press(page, `[...document.querySelectorAll('dialog[open] button')].find(one => one.textContent === '${no}')`)
  await page.until("!document.querySelector('dialog[open]')")
  await page.evaluate('new Promise(done => setTimeout(done, 600))')
  await page.evaluate("[...document.querySelectorAll('.vn-menu-btn')].find(one => one.textContent.includes('游戏')).click()")
  await page.until("[...document.querySelectorAll('.vn-pop .vn-btn')].some(one => one.textContent === '打开通讯录')")
  await shot('vn-game')
  await page.evaluate("[...document.querySelectorAll('.vn-pop .vn-btn')].find(one => one.textContent === '打开通讯录').click()")
  await page.until("told.filter(one => one[0] === 'chat').length === 2")
  await page.evaluate("[...document.querySelectorAll('.vn-btn')].find(one => one.textContent === '回看').click()")
  await page.until("document.querySelector('.vn-log-own')")
  await press(page, "document.querySelector('.vn-log-own')")
  await page.until(entry('记入通讯录'))
  await page.evaluate('new Promise(done => setTimeout(done, 400))')
  await shot('vn-log')
  await press(page, entry('记入通讯录'))
  await page.until("told.filter(one => one[0] === 'message').length === 2")
})

// ─── a plugin's page over the whole app (web/plugins.js openWhole) ───
const WHOLE = `<title>x</title><style>body{margin:0;background:#dbe7e4;color:#17322d}.fill{min-height:100vh;box-sizing:border-box;padding:16px}button{display:block;width:100%;height:60px;margin-top:12px}</style>
<div class="fill"><b>通讯录</b> <span id="n">0</span><button id="add">加一位</button><button id="window">打开脚本窗</button><button id="shut">关上</button></div>
<script>${TELL}
let n = 0
// Once it knows its size: a frame's own process may start before it is told, and read 0 for that moment.
const born = () => document.querySelector('.fill').offsetHeight ? tell('born', innerHeight, parent.innerHeight, document.querySelector('.fill').getBoundingClientRect().height, typeof getCurrentMessageId()) : setTimeout(born, 5)
born()
CicaTavern.page.onChange(said => tell('page', said.open, said.by))
document.getElementById('add').onclick = () => { document.getElementById('n').textContent = String(++n); tell('n', n) }
document.getElementById('window').onclick = async () => tell('window', await CicaTavern.scriptWindow.open({ size: 'docked' }))
document.getElementById('shut').onclick = () => CicaTavern.page.close()
</script>`
const wholePlugin = (more = '') => plugin('随身通讯器', `${TELL}
  CicaTavern.page.onChange(said => tell('script', said.open, said.by))
  document.body.innerHTML = '<div style="width:200px;height:80px">通讯录小窗</div>'
  ${more}`, { pages: { page: { title: '通讯录', html: WHOLE } } })
const isOpen = "Boolean(document.querySelector('dialog.plugin-whole')?.open)"
// A button in the page's frame, pressed with the mouse: `y` from the frame's top.
const pressIn = async (page, y) => {
  const [x, top] = JSON.parse(await page.evaluate("(() => { const box = document.querySelector('.plugin-whole-body iframe').getBoundingClientRect(); return JSON.stringify([box.left + box.width / 2, box.top]) })()"))
  for (const type of ['mousePressed', 'mouseReleased']) await page.cdp('Input.dispatchMouseEvent', { type, x, y: top + y, button: 'left', clickCount: 1 })
}
const has = (page, ...said) => page.until(`told.some(one => JSON.stringify(one) === ${JSON.stringify(JSON.stringify(said))})`)
const settled = page => page.evaluate('new Promise(done => setTimeout(done, 400))')

test('a plugin\'s page: over the whole app, kept as it was left, made again for another chat', { skip, timeout: 90000 }, async t => {
  const { install, open, shot } = await start(t, { width: 1300, height: 860 })
  await install(wholePlugin())
  const page = await open()
  await page.until("document.querySelector('iframe[data-card^=\"plugin:\"]')?.dataset.loaded === '' && !document.querySelector('#frame-menu').hidden")
  await press(page, "document.querySelector('#frame-menu')")
  await press(page, entry('通讯录'))
  await page.until(`${isOpen} && told.some(one => one[0] === 'born')`)
  await settled(page)
  await shot('whole-desktop')
  // The whole window, its frame all of it under the head; the page's own height is what its code reads as the window's.
  const [wide, tall, frame] = JSON.parse(await page.evaluate("(() => { const box = document.querySelector('dialog.plugin-whole').getBoundingClientRect(); return JSON.stringify([box.width, box.height, document.querySelector('.plugin-whole-body iframe').getBoundingClientRect().height]) })()"))
  assert.deepEqual([Math.round(wide), Math.round(tall)], [1300, 860])
  assert.ok(frame > 790 && frame < 830, `the frame is ${frame} tall`)
  const born = (await told(page)).find(one => one[0] === 'born')
  assert.deepEqual([born[1], born[2], born[3], born[4]], [Math.round(frame), Math.round(frame), Math.round(frame), 'number'])
  await has(page, 'script', true, 'player')

  // Put away with 返回 and opened again: as it was left.
  await pressIn(page, 80)
  await has(page, 'n', 1)
  await press(page, "document.querySelector('.plugin-whole-head button')")
  await has(page, 'script', false, 'player')
  await has(page, 'page', false, 'player')
  assert.equal(await page.evaluate(isOpen), false)
  await press(page, "document.querySelector('#frame-menu')")
  await press(page, entry('通讯录'))
  await page.until(isOpen)
  // A browser passes over a click on a frame that has only just come on screen.
  await page.evaluate('new Promise(done => setTimeout(done, 700))')
  await pressIn(page, 80)
  await has(page, 'n', 2)
  assert.equal((await told(page)).filter(one => one[0] === 'born').length, 1)

  // Its script's window opened from it is seen: the page goes. A plugin's own close is not the player's.
  await pressIn(page, 152)
  await has(page, 'window', { ok: true, mode: 'docked' })
  await page.until(`!${isOpen}`)
  await has(page, 'script', false, 'plugin')

  // Another chat: made again when it is opened there.
  await press(page, "document.querySelector('#new-chat')")
  await page.until("!document.querySelector('.plugin-whole-body iframe')")
  await press(page, "document.querySelector('#frame-menu')")
  await press(page, entry('通讯录'))
  await page.until(`${isOpen} && told.filter(one => one[0] === 'born').length === 2`)
  await page.evaluate('new Promise(done => setTimeout(done, 700))')
  await pressIn(page, 224)
  await page.until(`!${isOpen}`)
})

test('a plugin\'s page on a phone: opened by the plugin until the player closes it, which stays so', { skip, timeout: 90000 }, async t => {
  const { install, open, shot } = await start(t, { width: 390, height: 844, mobile: true })
  await install(wholePlugin("CicaTavern.page.open().then(said => tell('first', said))"))
  const page = await open()
  // Nobody closed it yet: the plugin may open it by itself.
  await page.until(`${isOpen} && told.some(one => one[0] === 'born')`)
  await has(page, 'first', { ok: true })
  await settled(page)
  await shot('whole-phone')
  assert.ok(await page.evaluate("document.querySelector('.plugin-whole-head button').getBoundingClientRect().height >= 40 && document.documentElement.scrollWidth <= innerWidth"))
  // Android's back key closes the dialog on top (MainActivity.onBackPressed); so does Escape.
  await page.evaluate("[...document.querySelectorAll('dialog[open]')].pop().close()")
  await has(page, 'script', false, 'player')

  // Reloaded, the script asks again as it starts: the player closed it last.
  await page.cdp('Page.navigate', { url: (await page.evaluate('location.origin')) + '/?mute' })
  await page.until("typeof told !== 'undefined' && told.some(one => one[0] === 'first')")
  await has(page, 'first', { ok: false, reason: 'dismissed' })
  assert.equal(await page.evaluate(isOpen), false)
})

test('a plugin\'s page with no chat open: from its row in the plugins\' window, back to it with Escape, gone with the plugin', { skip, timeout: 90000 }, async t => {
  const { install, open } = await start(t, { width: 1300, height: 860 })
  await install(plugin('随身通讯器', '1', { pages: { page: { html: WHOLE } } }))
  const page = await open({ chat: false })
  await press(page, "document.querySelector('#open-settings')")
  await press(page, "[...document.querySelectorAll('[data-panel=\"more\"] button')].find(one => one.textContent.trim().startsWith('插件'))")
  await press(page, "document.querySelector('.plugin-fold-toggle')")
  await settled(page)
  // With the mouse: dialogs opened with no click of the player's are one to Escape, which would close them all.
  const row = "[...document.querySelectorAll('.plugin-tools button')].find(one => one.textContent === '打开页面' && !one.disabled)"
  const [x, y] = JSON.parse(await page.until(`(() => { const box = ${row}?.getBoundingClientRect(); return box?.height && JSON.stringify([box.left + box.width / 2, box.top + box.height / 2]) })()`))
  for (const type of ['mousePressed', 'mouseReleased']) await page.cdp('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 })
  await page.until(`${isOpen} && told.some(one => one[0] === 'born')`)
  // Untitled, it is called what the plugin is, once.
  assert.equal(await page.evaluate("document.querySelector('.plugin-whole-head').innerText.trim()"), '随身通讯器')
  await page.evaluate("document.querySelector('.plugin-whole-head button').focus()")
  await page.cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
  await page.until(`!${isOpen} && document.querySelector('dialog[open] .plugin-list')`)
  await press(page, "document.querySelector('.plugin-head .switch')")
  await page.until("!document.querySelector('dialog.plugin-whole')")
})

test('a plugin file\'s pages.page: kept, declared as page, needs 4.0.0, held to a page\'s limit', () => {
  const file = cleanPluginFile({ ...plugin('甲', '1'), pages: { page: { title: '页', html: '<b>1</b>' } } })
  assert.deepEqual(file.pages, { page: { title: '页', html: '<b>1</b>' } })
  assert.deepEqual(scanPlugin(file).uses, ['page'])
  assert.equal(pluginNeedsApp(file).app, '4.0.0')
  assert.ok(scanPlugin(plugin('乙', 'CicaTavern.page.open()')).uses.includes('page'))
  assert.throws(() => cleanPluginFile({ ...plugin('甲', '1'), pages: { page: { html: 'x'.repeat(PLUGIN_LIMITS.page + 1) } } }), /pages\.page/)
})

test('writing the input box is found by the scan as 改消息', () => {
  assert.ok(scanPlugin(plugin('甲', "CicaTavern.ui.input.set('走')")).uses.includes('messages'))
  assert.ok(!scanPlugin(plugin('乙', 'CicaTavern.ui.input.get()')).uses.includes('messages'))
})

// 扩展 in a real page (web/extensions.js, web/extensions-window.js; plans/86 第 3 节): the three samples installed by hand,
// used, switched off and deleted, the page as before; every member of ctx; the three broken ones, each of which the page
// comes back from by itself, at a computer's and a phone's size; nothing asked for where nothing is installed.
import assert from 'node:assert/strict'
import test from 'node:test'
import { createServer } from 'node:http'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { browserPath, openPage } from './browser-page.mjs'
import { BROKEN, SAMPLES, packMade, packOf } from './extension-fixtures.mjs'

const options = { skip: browserPath() ? false : 'no browser on this machine', timeout: 180000 }
// SCREENSHOTS=<folder>: what the pages look like, to be looked at.
const shoot = async (page, name) => {
  if (process.env.SCREENSHOTS) await writeFile(path.join(process.env.SCREENSHOTS, `extensions-${name}.png`), await page.screenshot())
}

/** An app with a card, a chat of it open to be written in, and a model that says two parts (it fails at 坏, waits at 慢). */
async function start(t, { edition = 'release' } = {}) {
  let release = () => {}
  const asked = []
  const model = createServer(async (req, res) => {
    let text = ''
    for await (const chunk of req) text += chunk
    const said = JSON.stringify(JSON.parse(text).messages.at(-1))
    asked.push(said)
    if (said.includes('坏')) {
      res.writeHead(400, { 'content-type': 'application/json' })
      return res.end('{"error":{"message":"no"}}')
    }
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    const part = (content, stop = null) => res.write(`data: ${JSON.stringify({ choices: [{ delta: content ? { content } : {}, finish_reason: stop }] })}\n\n`)
    part('雨还在下。')
    if (said.includes('慢')) await new Promise(resolve => { release = resolve; res.on('close', resolve) })
    part('便利店的灯亮着。')
    part('', 'stop')
    res.end('data: [DONE]\n\n')
  })
  await new Promise(resolve => model.listen(0, '127.0.0.1', resolve))
  const root = await mkdtemp(path.join(tmpdir(), 'extensions-page-'))
  const app = createApp({ dataRoot: root, proxy: 'off', edition })
  const server = await app.listen({ port: 0 })
  const base = `http://127.0.0.1:${server.address().port}`
  const pages = []
  t.after(async () => {
    release()
    for (const page of pages) await page.close()
    model.closeAllConnections()
    model.close()
    app.network?.stop()
    server.closeAllConnections?.()
    await new Promise(done => server.close(done))
    await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  })
  await app.store.saveSettings({ privacyNotice: 1, autoFillChoices: false, autoFillUpdate: false })
  const send = async (url, body, method = 'POST') => {
    const answer = await fetch(base + url, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: method === 'GET' ? undefined : JSON.stringify(body) })
    const json = await answer.json()
    assert.ok(answer.ok, `${url}: ${json.error}`)
    return json
  }
  const provider = await send('/api/providers', { name: '本机', api: 'openai-completions', baseURL: `http://127.0.0.1:${model.address().port}/v1`, apiKey: 'sk-test', models: ['writer'] })
  await send('/api/settings', { model: `${provider.id}/writer` }, 'PUT')
  const card = await send('/api/cards/import', { filename: 'x.json', data: Buffer.from(JSON.stringify({ spec: 'chara_card_v2', data: { name: '雨宿', description: '雨夜的便利店', first_mes: '玻璃门外雨声很大，你在便利店的屋檐下收起伞。', extensions: {} } })).toString('base64') })
  const other = await send('/api/chats', { cardId: card.id })
  const chat = await send('/api/chats', { cardId: card.id })
  const open = async ({ width = 1280, height = 860, search = '' } = {}) => {
    const page = await openPage(`${base}/?mute${search}`, { width, height, network: true })
    pages.push(page)
    if (width < 600) await page.resize(width, height)
    return page
  }
  const ready = page => page.until("document.querySelector('#transcript .msg[data-id]') && !document.querySelector('#input').disabled")
  return { root, app, base, send, card, chat, other, asked, open, ready, go: () => release() }
}
/** A file dropped on the window, as the player does it. */
const drop = (page, name, data) => page.evaluate(`(() => {
  const bytes = Uint8Array.from(atob(${JSON.stringify(data)}), c => c.charCodeAt(0))
  const files = new DataTransfer()
  files.items.add(new File([bytes], ${JSON.stringify(name)}))
  document.body.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: files }))
})()`)
const button = text => `[...document.querySelectorAll('button')].find(one => one.textContent.trim() === ${JSON.stringify(text)} && one.offsetParent && !one.disabled)`
const installed = async (page, name, data) => {
  await drop(page, name, data)
  await page.until("document.querySelector('.extension-install[open]')")
}
const say = (page, text) => page.evaluate(`(() => { const box = document.querySelector('#input'); box.value = ${JSON.stringify(text)}; box.dispatchEvent(new Event('input', { bubbles: true })); document.querySelector('#composer').requestSubmit() })()`)
const toastText = "(document.querySelector('.toast:not([hidden])')?.textContent ?? '')"
const manage = async page => {
  await page.evaluate("document.querySelector('.extensions-dialog[open]')?.close()")
  await page.evaluate("document.getElementById('open-settings').click()")
  await page.until("document.querySelector('#settings-dialog[open]')")
  const found = "[...document.querySelectorAll('#settings-dialog button, #settings-dialog [role=button]')].find(one => /^扩展/.test(one.textContent.trim()) && one.textContent.includes('从工坊或本地文件安装'))"
  if (!(await page.evaluate(`Boolean(${found}?.offsetParent)`))) await page.clickWhen("[...document.querySelectorAll('#settings-dialog button')].find(one => /^更多/.test(one.textContent.trim()))")
  await page.clickWhen(found)
  await page.until("document.querySelector('.extensions-dialog[open]')")
}

test('nothing installed: nothing asked for', options, async t => {
  const one = await start(t)
  const page = await one.open()
  await one.ready(page)
  await new Promise(resolve => setTimeout(resolve, 1500))
  assert.deepEqual(page.requests.map(request => request.url).filter(url => /extension/.test(url)), [])
})

test('the three samples: installed by hand, used, switched off, deleted; the page as before', options, async t => {
  const one = await start(t)
  const page = await one.open()
  await one.ready(page)
  const look = "JSON.stringify([getComputedStyle(document.querySelector('#transcript .msg[data-id]')).borderLeftWidth, document.querySelector('#transcript .msg[data-id]').children.length, document.querySelector('#frame-menu').hidden])"
  const before = await page.evaluate(look)

  // 便签气泡: the look of the messages.
  await installed(page, '便签气泡.cicaext', await packOf(SAMPLES.bubbles))
  assert.match(await page.evaluate("document.querySelector('.extension-install').textContent"), /它能做你在这个应用里能做的一切，包括读你的所有聊天、用掉和拿走你的 API 密钥/)
  await shoot(page, 'install')
  await page.clickWhen(button('安装并启用'))
  await page.until("document.querySelector('.note-bubbles-tag')")
  assert.equal(await page.evaluate("getComputedStyle(document.querySelector('#transcript .msg[data-id]')).borderLeftWidth"), '5px')

  // 发送前整理: what is sent.
  await installed(page, 'tidy.cicaext', await packOf(SAMPLES.tidy))
  await page.clickWhen(button('安装并启用'))
  await page.until(`${toastText}.includes('装好了「发送前整理」')`)
  await say(page, '她说"慢一点"')
  await page.until("[...document.querySelectorAll('#transcript .msg.streaming, #transcript .msg')].at(-1).textContent.includes('雨还在下')")
  assert.match(one.asked.at(-1), /她说“慢一点”/)
  const tags = "[...document.querySelectorAll('#transcript .msg[data-id]')].map(one => one.querySelectorAll('.note-bubbles-tag').length)"
  assert.equal(await page.evaluate("document.querySelectorAll('.note-bubbles-tag').length"), 1, 'only what is saved: not the words on their way, nor the reply being written')
  one.go()
  await page.until("document.querySelectorAll('.note-bubbles-tag').length === 3")
  assert.deepEqual(await page.evaluate(tags), [1, 1, 1], 'the finished reply too, and none twice')
  await shoot(page, 'bubbles')

  // 桌上的骰子: a menu entry and a settings page.
  await installed(page, 'dice.cicaext', await packOf(SAMPLES.dice))
  await page.clickWhen(button('安装并启用'))
  await page.until(`${toastText}.includes('桌上的骰子')`)
  await page.click('#frame-menu')
  await page.until("document.querySelector('.pop-menu')")
  await shoot(page, 'menu')
  await page.clickWhen("[...document.querySelectorAll('.pop-menu button, .pop-menu [role=menuitem]')].find(one => one.textContent.includes('掷骰子'))")
  await page.until("/（1d20：\\d+ = \\d+）/.test(document.querySelector('#input').value)")
  await page.evaluate("document.querySelector('#input').value = ''")
  await manage(page)
  await shoot(page, 'manage')
  await page.clickWhen(button('设置页'))
  await page.until("document.querySelector('.extension-settings input')")
  await page.evaluate("(() => { const field = document.querySelector('.extension-settings input'); field.value = '2d6+1'; field.dispatchEvent(new Event('input')) })()")
  await shoot(page, 'settings-page')
  await page.clickWhen(button('完成'))
  await page.until(`fetch('/api/extensions/table-dice/storage').then(res => res.json()).then(answer => answer.data.dice === '2d6+1')`)

  // Off, one by one, then a refresh; the page as before any.
  for (const name of ['便签气泡', '发送前整理', '桌上的骰子']) {
    await page.until(`(() => { const box = document.querySelector('.extensions-dialog .switch[aria-label="${name}"]'); if (!box) return false; if (box.checked) box.click(); return !box.checked })()`)
    await page.until(`${toastText}.includes('已停用「${name}」')`)
  }
  assert.equal(await page.evaluate("document.querySelectorAll('.note-bubbles-tag').length"), 0)
  assert.equal(await page.evaluate(look), before)
  for (const name of ['便签气泡', '发送前整理', '桌上的骰子']) {
    await page.clickWhen(`[...document.querySelectorAll('.extension')].find(row => row.textContent.includes('${name}'))?.querySelector('.plugin-tools button:last-child')`)
    await page.until(`![...document.querySelectorAll('.extension')].some(row => row.textContent.includes('${name}'))`)
  }
  await page.clickWhen(button('撤销'))
  await page.until("document.querySelectorAll('.extension').length === 1")
  assert.equal((await one.send('/api/extensions', null, 'GET')).items[0].name, '桌上的骰子')
  // Any of them, long after the notice is gone.
  await shoot(page, 'removed')
  await page.clickWhen("[...document.querySelectorAll('.extensions-removed li')].find(row => row.textContent.includes('便签气泡'))?.querySelector('button')")
  await page.until("document.querySelectorAll('.extension').length === 2 && document.querySelectorAll('.extensions-removed li').length === 1")
})

test('ctx: prepare sees edited input, signal links model call, unregister removes it', options, async t => {
  const one = await start(t)
  const page = await one.open()
  await one.ready(page)
  await installed(page, 'prepare.cicaext', packMade('prepare-fixture', `
    export function activate(ctx) {
      ctx.beforeSend(text => text + '-edited')
      window.removeReader = ctx.sendPipeline.register({id:'reader', historyLimit:0, async prepare({signal,input,messages,reportProgress}) {
        reportProgress(1,2)
        if (messages.length || (await ctx.model.budget({maxTokens:1000})).maxTokens!==1000) throw Error('budget or history')
        const ready = (await ctx.model.list()).find(m=>m.ready && m.id==='chat')
        if (!(await ctx.model.quota()).queueSupported) throw Error('queue')
        const reply = await ctx.model.generate({model:ready.id,context:'none',prompt:input,signal,maxTokens:1000,queue:true})
        return {context:'REFERENCE_EXT_' + reply.text}
      }})
    }`))
  await page.clickWhen(button('安装并启用'))
  await page.until('!!window.removeReader')
  await page.evaluate("window.confirm=()=>true;document.querySelector('#input').value='first';document.querySelector('#composer').requestSubmit();true")
  await page.until("document.querySelector('#transcript').innerText.includes('first-edited') && !document.querySelector('#input').disabled",10000)
  assert.equal(one.asked.length,2)
  assert.match(one.asked[0],/first-edited/)
  assert.match(one.asked[1],/REFERENCE_EXT_/)
  await page.evaluate("removeReader();document.querySelector('#input').value='second';document.querySelector('#composer').requestSubmit();true")
  await page.until("document.querySelector('#transcript').innerText.includes('second-edited') && !document.querySelector('#input').disabled",10000)
  assert.equal(one.asked.length,3)
  assert.doesNotMatch(one.asked[2],/REFERENCE_EXT_/)
})

test('ctx: every member', options, async t => {
  const one = await start(t)
  const page = await one.open()
  await one.ready(page)
  await installed(page, 'all.cicaext', packMade('all-of-it', `
    export async function activate(ctx) {
      window.ctx = ctx
      window.heard = []
      window.drawn = []
      window.sends = []
      window.offBranch = ctx.on('*', event => heard.push(event))
      ctx.on(['generation.stream'], event => heard.push(event))
      ctx.onRender(({ element, message }) => drawn.push([message.nodeId, message.messageId, message.role, message.text, message.latest, element.dataset.id === message.nodeId]))
      ctx.beforeSend(async text => {
        sends.push(text)
        if (text.includes('等')) await new Promise(resolve => { window.goOn = resolve })
        if (text.includes('不发')) return false
        if (text.includes('出错')) throw new Error('beforeSend failed')
        if (text.includes('改')) return text + '（改过）'
      })
      ctx.ui.menu({ label: '看这条', place: 'message', run: floor => { window.floor = { ...floor, element: floor.element?.className } } })
      ctx.ui.style('.stage { --from-extension: 1 }')
      return () => { window.cleaned = true }
    }`))
  await page.clickWhen(button('安装并启用'))
  await page.until('window.ctx')
  // The parts that stay from version to version (tutorial/12 lists the same).
  assert.deepEqual(JSON.parse(await page.evaluate("JSON.stringify(Object.keys(ctx).sort())")), ['api', 'app', 'beforeSend', 'card', 'chat', 'command', 'id', 'model', 'on', 'onRender', 'release', 'sendPipeline', 'settings', 'storage', 'ui'])
  assert.deepEqual(JSON.parse(await page.evaluate("JSON.stringify([Object.keys(ctx.ui).sort(), Object.keys(ctx.storage).sort(), Object.keys(ctx.app).sort()])")), [['dialog', 'menu', 'settingsPage', 'style', 'toast'], ['all', 'get', 'remove', 'set'], ['edition', 'has', 'platform', 'version']])
  assert.deepEqual(JSON.parse(await page.evaluate("JSON.stringify([ctx.app.has('ui.menu'), ctx.app.has('storage.get'), ctx.app.has('command'), ctx.app.has('nothing.here'), ctx.app.has('toString'), ctx.app.edition, ctx.id])")), [true, true, true, false, false, 'release', 'all-of-it'])
  assert.deepEqual(JSON.parse(await page.evaluate("import('/extensions.js').then(module => JSON.stringify(Object.values(module.STABLE_ELEMENTS).filter(selector => !document.querySelector(selector))))")), [], 'the elements promised are there')
  // What it reads is a copy.
  const chat = JSON.parse(await page.evaluate("(() => { const chat = ctx.chat(); chat.messages[0].text = 'x'; return JSON.stringify(ctx.chat()) })()"))
  assert.deepEqual([chat.id, chat.cardId, chat.messages.length, chat.messages[0].role, chat.messages[0].text.slice(0, 3)], [one.chat.id, one.card.id, 1, 'assistant', '玻璃门'])
  assert.deepEqual(await page.evaluate("[ctx.card().name, typeof ctx.settings().model]"), ['雨宿', 'string'])
  assert.equal(await page.evaluate("ctx.api('/api/status').then(status => status.edition)"), 'release')
  assert.equal(await page.evaluate("ctx.api('/api/nothing').catch(error => error.status)"), 404)
  assert.deepEqual(JSON.parse(await page.evaluate("(async () => { await ctx.storage.set('a', { n: 1 }); await ctx.storage.set({ b: 2, c: 3 }); await ctx.storage.remove('b'); return JSON.stringify([await ctx.storage.get('a'), await ctx.storage.get('b', 'none'), await ctx.storage.all()]) })()")), [{ n: 1 }, 'none', { a: { n: 1 }, c: 3 }])
  assert.match(await page.evaluate("(() => { try { ctx.on('nothing', () => {}) } catch (error) { return error.message } })()"), /没有叫「nothing」的事件/)
  // A window of its own: the button's value, or null.
  await page.evaluate("void ctx.ui.dialog({ title: '选一个', body: '要哪个？', buttons: [{ text: '甲', value: 1 }, { text: '乙', value: 2, primary: true }] }).then(value => { window.picked = value })")
  await page.clickWhen(button('乙'))
  assert.equal(await page.until('window.picked'), 2)
  await page.evaluate("void ctx.ui.dialog({ body: '关掉' }).then(value => { window.dismissed = [value] }); document.querySelector('.extension-dialog[open]').close()")
  assert.deepEqual(await page.until('window.dismissed'), [null])

  // Drawn: the ones there at once, each once; again after an edit; the reply when it is finished.
  assert.equal(await page.evaluate('drawn.length'), 1)
  await say(page, '改一下')
  await page.until("heard.some(event => event.kind === 'generation.end')")
  assert.match(one.asked.at(-1), /改一下（改过）/)
  await page.until("drawn.some(one => one[1] === 2)")
  const drawn = JSON.parse(await page.evaluate('JSON.stringify(drawn)'))
  assert.ok(drawn.every(line => line[5]))
  assert.deepEqual(drawn.filter(line => line[1] === 2).at(-1).slice(2, 5), ['assistant', '雨还在下。便利店的灯亮着。', true])
  const kinds = JSON.parse(await page.evaluate("JSON.stringify([...new Set(heard.map(event => event.kind))])"))
  for (const kind of ['generation.start', 'message.added', 'generation.end']) assert.ok(kinds.includes(kind), kind)
  const seqs = JSON.parse(await page.evaluate('JSON.stringify(heard.map(event => event.seq))'))
  assert.deepEqual(seqs, seqs.map((_, i) => i + 1))
  await page.evaluate("ctx.api('/api/chats/' + ctx.chat().id + '/messages/' + ctx.chat().messages[2].nodeId, { method: 'PUT', body: { text: '改过的回复' } }).catch(() => {})")

  // A message's ⋯.
  await page.clickWhen("[...document.querySelectorAll('#transcript .msg[data-id] .msg-more')].at(-1)")
  await page.clickWhen("[...document.querySelectorAll('.pop-menu button, .pop-menu [role=menuitem]')].find(one => one.textContent.includes('看这条'))")
  const floor = JSON.parse(await page.until('window.floor && JSON.stringify(window.floor)'))
  assert.deepEqual([floor.messageId, floor.role], [2, 'assistant'])
  assert.match(floor.element, /\bmsg\b/)

  // Held back: the words stay. Failing: sent as typed. Pressed twice while it waits: once. The chat changed meanwhile: not sent.
  const count = one.asked.length
  await say(page, '不发这句')
  await page.until("sends.includes('不发这句')")
  assert.equal(await page.evaluate("document.querySelector('#input').value"), '不发这句')
  await say(page, '等一下再改')
  await page.until('window.goOn')
  await page.evaluate("document.querySelector('#composer').requestSubmit()")
  await page.until(`${toastText}.includes('正在处理这条消息')`)
  await page.evaluate('goOn(); goOn = null')
  await page.until("ctx.chat().messages.length === 5")
  assert.equal(one.asked.length, count + 1)
  assert.match(one.asked.at(-1), /等一下再改（改过）/)
  assert.equal(await page.evaluate("sends.filter(text => text === '等一下再改').length"), 1)
  await page.until("!document.querySelector('.msg.streaming')")
  await say(page, '出错也照发')
  await page.until("ctx.chat().messages.length === 7")
  assert.match(one.asked.at(-1), /出错也照发/)
  // The turn fails: what was typed is back, not what it was made into.
  await page.until("!document.querySelector('.msg.streaming')")
  await say(page, '坏的，改')
  await page.until("document.querySelector('#input').value === '坏的，改'")
  assert.match(one.asked.at(-1), /坏的，改（改过）/)
  await say(page, '等着换对话')
  await page.until('window.goOn')
  const asked = one.asked.length
  await page.evaluate("heard.length = 0")
  await page.clickWhen("[...document.querySelectorAll('#chat-list li')].find(li => !li.classList.contains('active'))")
  await page.until("heard.some(event => event.kind === 'chat.open')")
  await page.evaluate('goOn()')
  await new Promise(resolve => setTimeout(resolve, 400))
  assert.equal(one.asked.length, asked)

  // Its errors are written under its name.
  const log = JSON.stringify(await one.app.diagnostics.list())
  assert.match(log, /扩展「all-of-it」：beforeSend failed/)
  await manage(page)
  assert.match(await page.evaluate("document.querySelector('.extension').textContent"), /出错：beforeSend failed/)
  assert.equal(await page.evaluate("getComputedStyle(document.querySelector('.stage')).getPropertyValue('--from-extension')"), '1')
  await page.evaluate("document.querySelector('.extensions-dialog .switch').click()")
  await page.until('window.cleaned')
  assert.equal(await page.evaluate("getComputedStyle(document.querySelector('.stage')).getPropertyValue('--from-extension')"), '')
})

test('ctx.command: into the page\'s registry, under its own name, out again when it stops', options, async t => {
  const one = await start(t)
  await one.send('/api/extensions', { data: await packOf(SAMPLES.dice), device: 'other', snapshot: false })
  const page = await one.open({ search: '&extensions=off' })
  await one.ready(page)
  const done = JSON.parse(await page.evaluate(`(async () => {
    const { initExtensions } = await import('/extensions.js')
    const registry = []
    const api = async (path, { method = 'GET', body } = {}) => (await fetch(path, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: body && JSON.stringify(body) })).json()
    const el = (tag, attrs = {}) => Object.assign(document.createElement(tag), attrs)
    const host = initExtensions({
      api, el, toast() {}, hideToast() {}, guard: fn => fn, reportError(kind, error) { registry.push(error.message) }, redraw() {}, menusChanged() {},
      getChat: () => null, getCard: () => null, getSettings: () => ({}), version: '4.0.0', edition: 'release', manage() {},
      registerCommand(command) { registry.push(command); return () => registry.splice(registry.indexOf(command), 1) },
    })
    await api('/api/extensions/device', { method: 'PUT', body: { device: host.device, set: { 'table-dice': true } } })
    await host.start((await api('/api/extensions?device=' + host.device)).items[0])
    const [command] = registry
    const said = await command.run({ text: '1d1+2', args: [] })
    const alive = command.alive()
    host.stop('table-dice')
    return JSON.stringify({ owner: command.owner, from: command.from, name: command.name, aliases: command.aliases, said, alive, after: command.alive(), left: registry.length })
  })()`))
  assert.deepEqual(done, { owner: 'ext:table-dice', from: '桌上的骰子', name: '掷', aliases: ['dice'], said: '1d1+2：1 +2 = 3', alive: true, after: false, left: 0 })
})

for (const [size, width, height] of [['computer', 1280, 860], ['phone', 390, 844]]) {
  test(`broken ones, ${size}: it says so, and the next start is without them`, options, async t => {
    const one = await start(t)
    const install = data => one.send('/api/extensions', { data, device: 'pc', snapshot: false })
    const named = "localStorage.setItem('cicatavern.extensions.device', 'pc')"
    const openAs = async (search = '') => {
      const page = await one.open({ width: 1280, height: 860, search: '&extensions=off' })
      await page.evaluate(named)
      await page.resize(width, height)
      // The phone's in the light, the computer's in the dark.
      await page.media([{ name: 'prefers-color-scheme', value: size === 'phone' ? 'light' : 'dark' }])
      await page.cdp('Page.navigate', { url: `${one.base}/?mute${search}` })
      return page
    }

    // Throws: the app goes on; what it had registered is gone.
    await install(await packOf(BROKEN.throws))
    let page = await openAs()
    await page.until(`${toastText}.includes('没能启动：忘了写的部分')`)
    assert.equal(await page.evaluate("document.querySelector('#frame-menu').hidden"), true)
    assert.equal(await page.evaluate("getComputedStyle(document.body).outlineWidth === '6px'"), false)
    await shoot(page, `throws-${size}`)
    await page.until("fetch('/api/extensions?device=pc').then(res => res.json()).then(view => !view.stopped)")
    await page.close()
    await one.send('/api/extensions/device', { device: 'pc', set: { 'broken-throws': false }, again: true }, 'PUT')

    // Hangs: the page is dead; closed and opened, it comes without, and says so.
    await install(await packOf(BROKEN.loop))
    page = await openAs()
    await new Promise(resolve => setTimeout(resolve, 3000))
    const dead = await Promise.race([page.evaluate('1').then(() => 'alive'), new Promise(resolve => setTimeout(() => resolve('dead'), 2000))])
    assert.equal(dead, 'dead')
    await page.close()
    page = await openAs()
    await one.ready(page)
    await page.until("document.querySelector('.extensions-bar')")
    assert.match(await page.evaluate("document.querySelector('.extensions-bar').textContent"), /上次带扩展启动没成功，这次先没带。/)
    await shoot(page, `stopped-${size}`)
    // Reloaded without an answer: still without.
    await page.cdp('Page.reload')
    await page.until("document.querySelector('.extensions-bar')")
    await page.clickWhen(button('管理扩展'))
    await page.until("document.querySelector('.extensions-dialog[open] .extension-warning')")
    await shoot(page, `stopped-manage-${size}`)
    await page.evaluate("document.querySelector('.extensions-dialog').close()")
    await page.clickWhen(button('只停用「写坏的扩展：死循环」'))
    await page.until("!document.querySelector('.extensions-bar')")
    assert.deepEqual((await one.send('/api/extensions?device=pc', null, 'GET')).items.map(item => item.on), [false, false])
    await page.close()

    // Empties the page: a way out there and then, and the next start without.
    await install(await packOf(BROKEN.empties))
    page = await openAs()
    await page.until("document.getElementById('extensions-rescue')", 20000)
    await shoot(page, `emptied-${size}`)
    await page.evaluate("document.querySelector('#extensions-rescue button').click()")
    await page.until("location.search.includes('extensions=off') && document.querySelector('.extensions-bar')")
    assert.match(await page.evaluate("document.querySelector('.extensions-bar').textContent"), /这次没带扩展。/)
    await one.ready(page)
    await page.cdp('Page.navigate', { url: `${one.base}/?mute` })
    await page.until("document.querySelector('.extensions-bar')")
    assert.match(await page.evaluate("document.querySelector('.extensions-bar').textContent"), /上次带扩展启动没成功/)
    await one.ready(page)
    // The story is whole.
    assert.equal((await one.app.store.getChat(one.chat.id)).nodes.root.text.slice(0, 3), '玻璃门')
  })
}

test('one that holds the page is not put down to the chat just opened', options, async t => {
  const one = await start(t)
  await one.send('/api/extensions', { data: packMade('looks', "export function activate() { window.markWas = [localStorage.getItem('cicatavern.opening'), performance.now()] }"), device: 'pc' })
  const page = await one.open({ search: '&extensions=off' })
  await page.evaluate("localStorage.setItem('cicatavern.extensions.device', 'pc')")
  // What app.js writes when it opens a chat, seen as it is written.
  await page.cdp('Page.addScriptToEvaluateOnNewDocument', { source: "const put = Storage.prototype.setItem; Storage.prototype.setItem = function (key, value) { if (key === 'cicatavern.opening') window.markedAt = performance.now(); return put.call(this, key, value) }" })
  await page.cdp('Page.navigate', { url: `${one.base}/?mute&again` })
  await one.ready(page)
  await page.until('window.markWas')
  const [mark, ranAt, markedAt] = await page.evaluate('[...markWas, window.markedAt]')
  assert.ok(ranAt - markedAt < 4000, `the mark was still to be there: ${ranAt - markedAt} ms`)
  assert.equal(mark, null)
})

test('laid over the page: not taken for one that works; the app\'s own window over it is no trouble', options, async t => {
  const one = await start(t)
  const page = await one.open()
  await one.ready(page)
  const stopped = () => page.evaluate("fetch('/api/extensions?device=' + localStorage.getItem('cicatavern.extensions.device')).then(res => res.json()).then(view => view.items.length)")
  await installed(page, 'cover.cicaext', packMade('cover', "export function activate() { const box = document.createElement('div'); box.id = 'cover'; box.style.cssText = 'position:fixed;inset:0;z-index:99999;background:#234'; document.body.append(box); return () => box.remove() }"))
  await page.clickWhen(button('安装并启用'))
  await page.until("document.getElementById('extensions-rescue')", 20000)
  assert.equal(await stopped(), 1)
  await shoot(page, 'covered')
  // Gone by itself: struck off after all.
  await page.evaluate("document.getElementById('cover').remove()")
  await page.until("!document.getElementById('extensions-rescue')")
  await page.cdp('Page.navigate', { url: `${one.base}/?mute&extensions=off` })
  await page.until("document.querySelector('.extensions-bar')")
  await one.send('/api/extensions', { data: packMade('cover', 'export function activate() { window.calm = true }', { release: '2.0.0' }), device: await page.evaluate("localStorage.getItem('cicatavern.extensions.device')"), snapshot: false })
  await page.clickWhen(button('带上扩展重新打开'))
  await page.until('window.calm')
  assert.equal(await page.evaluate("location.search.includes('extensions')"), false)
  // Loaded again at once, before the five seconds: nothing was wrong, so it runs again.
  await page.evaluate('window.calm = false; location.reload()')
  await page.until('window.calm === true')
  assert.equal(await page.evaluate("Boolean(document.querySelector('.extensions-bar'))"), false)
})

test('beforeSend that never answers: sent without it, or kept in the box once it is switched off', options, async t => {
  const one = await start(t)
  const page = await one.open()
  await one.ready(page)
  await installed(page, 'polite.cicaext', packMade('polite', "export function activate(ctx) { ctx.beforeSend(text => text + '，谢谢') }"))
  await page.clickWhen(button('安装并启用'))
  await page.until(`${toastText}.includes('装好了「polite」')`)
  await installed(page, 'stuck.cicaext', packMade('stuck', 'export function activate(ctx) { ctx.beforeSend(() => new Promise(() => {})) }', { name: '卡住的' }))
  await page.clickWhen(button('安装并启用'))
  await page.until(`${toastText}.includes('装好了「卡住的」')`)
  await say(page, '一杯热茶')
  await page.until(`${toastText}.includes('扩展「卡住的」正在处理这条消息')`)
  await shoot(page, 'waiting')
  await page.clickWhen(button('不等它，直接发'))
  await page.until("document.querySelectorAll('#transcript .msg[data-id]').length === 3 && !document.querySelector('.msg.streaming')")
  assert.match(one.asked.at(-1), /一杯热茶，谢谢/)
  assert.equal(await page.evaluate(`${toastText}.includes('正在处理')`), false)
  // Pressed again while it waits: whose turn it is is said at once.
  await say(page, '再来一杯')
  await page.evaluate("document.querySelector('#composer').requestSubmit()")
  assert.match(await page.evaluate(toastText), /扩展「卡住的」正在处理这条消息/)
  await manage(page)
  await page.evaluate(`document.querySelector('.extensions-dialog .switch[aria-label="卡住的"]').click()`)
  await page.until(`${toastText}.includes('已停用「卡住的」')`)
  assert.equal(await page.evaluate("document.querySelector('#input').value"), '再来一杯')
  await page.evaluate("document.querySelector('.extensions-dialog').close(); document.querySelector('#settings-dialog').close(); document.querySelector('#composer').requestSubmit()")
  await page.until("document.querySelectorAll('#transcript .msg[data-id]').length === 5")
  assert.match(one.asked.at(-1), /再来一杯，谢谢/)
})

test('beforeSend changing a choice that asks for a roll: rolled all the same', options, async t => {
  const one = await start(t)
  const card = await one.send('/api/cards/import', { filename: 'y.json', data: Buffer.from(JSON.stringify({ spec: 'chara_card_v2', data: { name: '山路', description: '一条山路', first_mes: '前面是断崖。\n<choices>\nA. 翻过断崖【检定|灵巧|DC12】\nB. 绕路走\n</choices>', extensions: {} } })).toString('base64') })
  await one.send(`/api/cards/${card.id}/game`, { level: 'light' }, 'PUT')
  const chat = await one.send('/api/chats', { cardId: card.id })
  const page = await one.open()
  await one.ready(page)
  await page.clickWhen("[...document.querySelectorAll('#card-list li')].find(li => li.textContent.includes('山路'))?.querySelector('button')")
  await page.until("document.querySelector('#transcript').textContent.includes('翻过断崖')")
  await installed(page, 'soft.cicaext', packMade('soft', "export function activate(ctx) { ctx.beforeSend(text => text + '，小心地') }"))
  await page.clickWhen(button('安装并启用'))
  await page.until(`${toastText}.includes('装好了「soft」')`)
  await say(page, '翻过断崖')
  await page.until("document.querySelectorAll('#transcript .msg[data-id]').length === 3")
  const said = Object.values((await one.app.store.getChat(chat.id)).nodes).find(node => node.role === 'user' && node.parent)
  assert.match(said.text, /翻过断崖，小心地/)
  assert.equal(said.check?.stat, '灵巧')
})

test('one that loads the page again and again: after a few, without it; one installed meanwhile waits', options, async t => {
  const one = await start(t)
  const page = await one.open()
  await one.ready(page)
  await installed(page, 'again.cicaext', packMade('again', 'export function activate() { location.reload() }', { name: '重来' }))
  await page.clickWhen(button('安装并启用'))
  await page.until("document.querySelector('.extensions-bar')")
  assert.match(await page.evaluate("document.querySelector('.extensions-bar').textContent"), /页面接连自己重新打开，这次先没带扩展。/)
  await one.ready(page)
  await shoot(page, 'reloads')
  await installed(page, 'calm.cicaext', packMade('calm', 'export function activate() { window.calm = true }', { name: '安静的' }))
  await page.clickWhen(button('安装并启用'))
  await page.until(`${toastText}.includes('装好了「安静的」，下次带上扩展时运行')`)
  await page.clickWhen(button('管理扩展'))
  await page.until("document.querySelector('.extensions-dialog[open] .extension-warning')")
  await page.evaluate(`document.querySelector('.extensions-dialog .switch[aria-label="重来"]').click()`)
  await page.until(`${toastText}.includes('已停用「重来」')`)
  await page.clickWhen(button('照下面的开关带上'))
  await page.until('window.calm')
  await page.until("!document.querySelector('.extensions-bar')")
})

test('the app moved on to a new major version: off, said once, on again by the player; the line in 视觉小说 too', options, async t => {
  const one = await start(t)
  const device = 'pc'
  const old = async () => {
    await one.send('/api/extensions', { data: packMade('older', 'export function activate() { window.older = true }', { name: '老扩展', app: { tested: '3.2' } }), device, snapshot: false })
    const file = path.join(one.root, 'extensions-devices.json')
    const devices = JSON.parse(await readFile(file, 'utf8'))
    devices[device].on.older = 3
    await writeFile(file, JSON.stringify(devices))
  }
  await old()
  const page = await one.open({ search: '&extensions=off' })
  await page.evaluate("localStorage.setItem('cicatavern.extensions.device', 'pc')")
  const again = () => page.cdp('Page.navigate', { url: `${one.base}/?mute` })
  await again()
  await page.until("document.querySelector('.extensions-bar')")
  assert.match(await page.evaluate("document.querySelector('.extensions-bar').textContent"), /作者还没在这一版上测过「老扩展」，先停用了/)
  assert.equal(await page.evaluate('Boolean(window.older)'), false)
  await shoot(page, 'outdated')
  await again()
  await one.ready(page)
  await new Promise(resolve => setTimeout(resolve, 1500))
  assert.equal(await page.evaluate("Boolean(document.querySelector('.extensions-bar'))"), false, 'once')
  await old()
  await again()
  await page.clickWhen(button('照样启用'))
  await page.until('window.older')
  await manage(page)
  assert.match(await page.evaluate("document.querySelector('.extension').textContent"), /没在这一版测过/)
  await page.evaluate("document.querySelector('.extensions-dialog').close(); document.querySelector('#settings-dialog').close()")
  // A chat read as a visual novel: the line is above it, not behind.
  await one.send('/api/extensions', { data: packMade('older', 'export function activate() { for (;;) {} }', { name: '老扩展', release: '2.0.0' }), device, snapshot: false })
  await page.click('#vn-toggle')
  await page.until("document.querySelector('.stage.vn-on')")
  void page.cdp('Page.navigate', { url: `${one.base}/?mute` })
  await new Promise(resolve => setTimeout(resolve, 6000))
  const next = await one.open({ search: '&extensions=off' })
  await next.evaluate("localStorage.setItem('cicatavern.extensions.device', 'pc')")
  // Pressed before the chat is there, it turns nothing on.
  await one.ready(next)
  await next.click('#vn-toggle')
  await next.until("document.querySelector('.stage.vn-on')")
  await next.resize(390, 844)
  await next.cdp('Page.navigate', { url: `${one.base}/?mute` })
  await next.until("document.querySelector('.extensions-bar') && document.querySelector('.stage.vn-on')")
  // The app's own question about the card, asked in this mode, is not what this looks at.
  await new Promise(resolve => setTimeout(resolve, 1000))
  await next.evaluate("for (const box of document.querySelectorAll('dialog[open]')) box.close()")
  await shoot(next, 'stopped-vn')
  assert.equal(await next.evaluate("(() => { const one = document.querySelector('.extensions-bar button'); const box = one.getBoundingClientRect(); return one.contains(document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)) })()"), true)
})

test('going back from the window, the page loaded again, and undoing it', options, async t => {
  const one = await start(t)
  const page = await one.open()
  await one.ready(page)
  await installed(page, 'quiet.cicaext', packMade('quiet', 'export function activate() {}', { name: '安静的扩展' }))
  await page.clickWhen(button('安装并启用'))
  await page.until(`${toastText}.includes('装好了')`)
  await say(page, '写一句')
  await page.until("document.querySelectorAll('#transcript .msg[data-id]').length === 3 && !document.querySelector('.msg.streaming')")
  await manage(page)
  await page.clickWhen(button('退回…'))
  await page.until("document.querySelector('.extension-back[open]')")
  assert.match(await page.evaluate("document.querySelector('.extension-back').textContent"), /那之后写的剧情会丢掉/)
  await shoot(page, 'back')
  await page.evaluate("document.querySelector('.extension-back section button').click()")
  await page.until(`${toastText}.includes('已经退回了')`)
  await page.until("document.querySelectorAll('#transcript .msg[data-id]').length === 1")
  await manage(page)
  assert.equal(await page.evaluate("document.querySelector('.extensions-dialog .switch').checked"), false)
  await page.clickWhen(button('退回…'))
  await page.until("document.querySelectorAll('.extension-back section').length === 2")
  await shoot(page, 'back-undo')
  await page.evaluate("document.querySelectorAll('.extension-back section button')[1].click()")
  await page.until(`${toastText}.includes('已经回到退回之前的样子')`)
  await page.until("document.querySelectorAll('#transcript .msg[data-id]').length === 3")
})

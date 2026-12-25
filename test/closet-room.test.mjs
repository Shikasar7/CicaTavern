// 换装间 (web/closet.js, plans/85) in a real browser (skipped where there is no Chrome or Edge): looking changes nothing and
// 穿上 changes the chat; 补表情 says its count, draws the outfit before its faces, and a failure is said there; what is typed
// stays while pictures come in; outfits and moods added, changed and taken away; without a chat, without a cast, on a phone.
import assert from 'node:assert/strict'
import test from 'node:test'
import { createServer } from 'node:http'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import zlib from 'node:zlib'
import { createApp } from '../server/http.mjs'
import { cleanMedia } from '../server/media.mjs'
import { normalizeProvider } from '../server/providers.mjs'
import { crcOf } from '../server/update/zip.mjs'
import { browserPath, openPage } from './browser-page.mjs'

const inBrowser = { skip: !browserPath() && 'no Chrome or Edge here', timeout: 180000 }

/** Somebody on white, in one colour: a head on a body, cut out as a 立绘 is. */
function figure([r, g, b], width = 160, height = 240) {
  const rows = Buffer.alloc((width * 3 + 1) * height, 255)
  for (let y = 0; y < height; y++) {
    rows[y * (width * 3 + 1)] = 0
    for (let x = 0; x < width; x++) {
      const head = Math.hypot(x - 80, y - 55) < 32
      const body = y > 84 && Math.abs(x - 80) < 26 + (y - 84) / 6
      if (head || body) rows.set(head ? [240, 200, 180] : [r, g, b], y * (width * 3 + 1) + 1 + x * 3)
    }
  }
  const chunk = (type, data) => {
    const named = Buffer.concat([Buffer.from(type), data])
    const out = Buffer.alloc(named.length + 8)
    out.writeUInt32BE(data.length, 0)
    named.copy(out, 4)
    out.writeUInt32BE(crcOf(named) >>> 0, named.length + 4)
    return out
  }
  const head = Buffer.from([0, 0, 0, 0, 0, 0, 0, 0, 8, 2, 0, 0, 0])
  head.writeUInt32BE(width, 0)
  head.writeUInt32BE(height, 4)
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(rows)), chunk('IEND', Buffer.alloc(0))])
}
const url = colour => `data:image/png;base64,${figure(colour).toString('base64')}`

const ROSTER = [
  { id: 'nian01', name: '念念', looks: 'long black hair', outfit: 'grey cardigan', wardrobe: [{ id: 'school1', name: '校服', tags: 'sailor shirt', when: '上学' }, { id: 'swim01', name: '泳装', tags: 'swimsuit' }] },
  { id: 'zhou01', name: '老周', kind: 'boy', looks: 'grey beard', outfit: 'work clothes' },
  { id: 'player1', name: '主角', player: true, kind: 'boy' },
]

/** The app with a card whose cast has a 衣柜, a chat of it, and a local image API and helper (`story`: what it replies in a chat). */
async function setup(t, { roster = ROSTER, opening = '欢迎光临。' } = {}) {
  const fake = { drawn: [], asked: [], hold: null, helperHold: null, fail: '', story: '' }
  const models = createServer(async (req, res) => {
    let raw = ''
    for await (const chunk of req) raw += chunk
    const json = JSON.parse(raw || '{}')
    if (req.url === '/v1/chat/completions') {
      fake.asked.push(json.messages.map(message => message.content).join('\n'))
      const content = fake.story || 'green dress, white apron'
      await fake.helperHold
      if (json.stream) {
        res.writeHead(200, { 'content-type': 'text/event-stream' })
        return res.end(`data: ${JSON.stringify({ choices: [{ delta: { content }, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`)
      }
      res.writeHead(200, { 'content-type': 'application/json' })
      return res.end(JSON.stringify({ model: 'helper', choices: [{ message: { content } }], usage: {} }))
    }
    fake.drawn.push(json.prompt)
    await fake.hold
    res.writeHead(fake.fail ? 400 : 200, { 'content-type': 'application/json' })
    res.end(JSON.stringify(fake.fail ? { error: { message: fake.fail } } : { data: [{ b64_json: figure([60, 140, 90]).toString('base64') }] }))
  })
  await new Promise(resolve => models.listen(0, '127.0.0.1', resolve))
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'tavern-closet-room-'))
  const app = createApp({ dataRoot, proxy: 'off', edition: 'release' })
  const server = await app.listen({ port: 0 })
  t.after(async () => {
    models.closeAllConnections?.()
    models.close()
    app.network.stop()
    server.closeAllConnections?.()
    server.close()
    await rm(dataRoot, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  })
  const provider = normalizeProvider({ name: '本机', api: 'openai-completions', baseURL: `http://127.0.0.1:${models.address().port}/v1`, apiKey: 'sk-room', models: ['helper'] })
  await app.store.saveProviders([provider])
  await app.store.saveSettings({ privacyNotice: 1, model: `${provider.id}/helper`, media: cleanMedia({ helperModel: `${provider.id}/helper`, imageProvider: provider.id, imageModel: 'img' }) })
  const base = `http://127.0.0.1:${server.address().port}`
  const call = async (pathname, { method = 'GET', body } = {}) => {
    const res = await fetch(`${base}${pathname}`, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: body ? JSON.stringify(body) : undefined })
    const answer = await res.json()
    assert.ok(res.ok, `${method} ${pathname}: ${answer.error}`)
    return answer
  }
  const card = await call('/api/cards/import', { method: 'POST', body: { filename: 'card.json', data: Buffer.from(JSON.stringify({ spec: 'chara_card_v2', data: { name: '雨宿', description: '茶馆的女儿', first_mes: opening } })).toString('base64') } })
  const at = `/api/cards/${card.id}`
  if (roster.length) {
    await call(`${at}/media`, { method: 'PUT', body: { roster } })
    await call(`${at}/sprites/nian01`, { method: 'PUT', body: { image: url([140, 150, 170]) } })
    await call(`${at}/sprites/nian01/outfits/school1`, { method: 'PUT', body: { image: url([40, 60, 120]) } })
    await call(`${at}/sprites/nian01/expressions/smile`, { method: 'PUT', body: { image: url([140, 150, 175]) } })
  }
  const chat = await call('/api/chats', { method: 'POST', body: { cardId: card.id } })
  const wears = async id => (await call(`/api/chats/${chat.id}/wear?all=1`)).people.find(person => person.id === id).now.name
  const view = () => call(`${at}/sprites`)
  const cast = async id => (await call(`${at}/media`)).roster.find(entry => entry.id === id)
  return { fake, app, base, call, card, at, chat, wears, view, cast }
}

/** The app's page with the chat open; what it asks (confirm) kept in window.asked and answered with window.answer. */
async function openChat(t, ctx, size) {
  const page = await openPage(`${ctx.base}/?mute`, size)
  t.after(() => page.close())
  if (size) await page.resize(size.width, size.height)
  await page.evaluate(`window.asked = []; window.answer = true; window.confirm = text => (window.asked.push(text), window.answer); window.wrong = []; addEventListener('error', event => wrong.push(event.message)); addEventListener('unhandledrejection', event => wrong.push(String(event.reason))); 0`)
  await page.clickWhen(`[...document.querySelectorAll('li')].find(li => li.textContent.includes('雨宿'))`)
  await page.until(`document.querySelector('#transcript .msg.latest')`)
  return page
}
const menuEntry = `[...document.querySelectorAll('[role=menuitem]')].find(one => one.textContent.includes('换装间'))`
const openedEntry = `(() => {
  const entry = () => ${menuEntry}
  if (!entry()) document.querySelector('.msg.latest .act-caret')?.click()
  return entry()
})()`
async function openRoom(page) {
  // The reply may be drawn once more just after the chat opens, and its menu goes with it: opened again then.
  await page.clickWhen(openedEntry)
  await page.until(`document.querySelector('dialog.closet[open] .closet-figure img.show')`)
}
const shown = `document.querySelector('.closet-now h3').textContent`
const button = text => `[...document.querySelectorAll('dialog.closet[open] button')].find(one => one.textContent.trim() === ${JSON.stringify(text)} && !one.disabled && !one.closest('[hidden]'))`
const outfit = name => `[...document.querySelectorAll('.closet-card')].find(one => one.querySelector('.closet-card-name').textContent === ${JSON.stringify(name)})`
const face = name => `[...document.querySelectorAll('.closet-face')].find(one => one.textContent === ${JSON.stringify(name)})`
/** The field under a label, typed into as a player would. */
const typeIn = (page, label, text) => page.evaluate(`(() => {
  const input = [...document.querySelectorAll('.closet-form label')].find(one => one.textContent.startsWith(${JSON.stringify(label)})).querySelector('input, textarea, select')
  input.value = ${JSON.stringify(text)}
  input.dispatchEvent(new Event(input.localName === 'select' ? 'change' : 'input', { bubbles: true }))
})()`)
/** A key pressed as a keyboard does it, what it does in the page included. */
const press = async (page, key, code = key) => {
  const extra = { key, code, windowsVirtualKeyCode: { Enter: 13, Escape: 27, Tab: 9 }[key], ...(key === 'Enter' ? { text: '\r' } : {}) }
  await page.cdp('Input.dispatchKeyEvent', { type: 'keyDown', ...extra })
  await page.cdp('Input.dispatchKeyEvent', { type: 'keyUp', ...extra })
}
/** The next file asked for is this one: pressed on `found`. */
const pickFile = (page, found, colour) => page.clickWhen(`(() => {
  const one = ${found}
  if (!one) return null
  const click = HTMLInputElement.prototype.click
  HTMLInputElement.prototype.click = function () {
    if (this.type !== 'file') return click.call(this)
    HTMLInputElement.prototype.click = click
    const files = new DataTransfer()
    files.items.add(new File([Uint8Array.from(atob(${JSON.stringify(figure(colour).toString('base64'))}), c => c.charCodeAt(0))], 'one.png', { type: 'image/png' }))
    this.files = files.files
    this.dispatchEvent(new Event('change'))
  }
  return one
})()`)
/** Something waited for until it is let go: { let() }. */
const held = (fake, what) => {
  let let_
  fake[what] = new Promise(resolve => { let_ = resolve })
  return () => {
    fake[what] = null
    let_()
  }
}
const said = `document.getElementById('toast').textContent`
const status = `document.querySelector('.closet-status').textContent`
const allWell = async page => assert.deepEqual(await page.evaluate('window.wrong'), [])

test('looking changes nothing, 穿上 changes the chat; faces and poses are tried on the outfit looked at', inBrowser, async t => {
  const ctx = await setup(t)
  const page = await openChat(t, ctx)
  await openRoom(page)
  assert.equal(await page.evaluate(shown), '平时')
  assert.equal(await page.evaluate(`${outfit('平时')}.querySelector('.closet-worn').textContent`), '身上这套')
  // Looked at: the figure is the outfit's, the chat as it was.
  const figure = () => page.evaluate(`document.querySelector('.closet-figure').dataset.wanted`)
  const before = await figure()
  await page.clickWhen(outfit('校服'))
  await page.until(`${shown} === '校服'`)
  assert.notEqual(await figure(), before)
  assert.equal(await ctx.wears('nian01'), '平时')
  // A face this outfit has no picture of: dimmed, the outfit's own shown and said so.
  await page.clickWhen(face('微笑'))
  assert.match(await page.once(`!document.querySelector('.closet-note').hidden`, `document.querySelector('.closet-note').textContent`), /这一套的「微笑」还没画/)
  assert.ok(await page.evaluate(`${face('微笑')}.classList.contains('none') && !${face('平静')}.classList.contains('none')`))
  // An outfit nobody has drawn can be chosen all the same, the usual one standing in with the usual smile.
  await page.clickWhen(outfit('泳装'))
  assert.match(await page.once(`${shown} === '泳装'`, `document.querySelector('.closet-note').textContent`), /「泳装」还没画，先用平时的图/)
  assert.equal(await figure(), `nian01 /api/sprites/${ctx.card.id}/${(await ctx.view()).expressions.nian01.smile.file}`)

  await page.clickWhen(outfit('校服'))
  await page.clickWhen(button('穿上'))
  await page.until(`${outfit('校服')}.querySelector('.closet-worn')`)
  assert.equal(await ctx.wears('nian01'), '校服')
  assert.equal(await page.evaluate(`document.querySelector('.closet-wear').disabled`), true)
  // Somebody with the usual clothes only is there too, and the player.
  assert.deepEqual(await page.evaluate(`[...document.querySelectorAll('.closet-person')].map(one => one.lastElementChild.textContent)`), ['念念', '老周', '你'])
  await page.clickWhen(`document.querySelectorAll('.closet-person')[1]`)
  await page.until(`${shown} === '平时' && document.querySelectorAll('.closet-card').length === 2`)

  // Escape closes; opened again it starts from what is worn.
  await page.cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
  await page.until(`!document.querySelector('dialog.closet[open]')`)
  await openRoom(page)
  assert.equal(await page.evaluate(shown), '校服')
  await allWell(page)
})

test('补表情: the count is said first, the outfit is drawn before its faces; a failure is said there and tried again', inBrowser, async t => {
  const ctx = await setup(t)
  const page = await openChat(t, ctx)
  await openRoom(page)
  await page.clickWhen(outfit('泳装'))
  await page.clickWhen(button('补表情…'))
  const ticked = `[...document.querySelectorAll('.closet-ticks label')].filter(one => one.querySelector('input').checked).map(one => one.textContent)`
  assert.deepEqual(await page.once(`document.querySelector('.closet-ticks')`, ticked), ['微笑', '生气', '难过'])
  assert.match(await page.evaluate(`document.querySelector('.closet-count').textContent`), /一共画 4 张：先画这一套的立绘，再照着它画 3 张表情/)
  await page.evaluate(`[...document.querySelectorAll('.closet-ticks label')].find(one => one.textContent === '难过').querySelector('input').click()`)
  let go
  ctx.fake.hold = new Promise(resolve => { go = resolve })
  await page.clickWhen(button('画 3 张'))
  await page.until(`document.querySelector('.closet-status')?.textContent.includes('正在画「念念·泳装」')`)
  // Meanwhile anything else can be done: typed text is still there when the pictures come in.
  await page.click('.closet-card.add')
  await typeIn(page, '叫什么', '围裙装')
  go()
  ctx.fake.hold = null
  await page.until(`document.querySelector('.closet-status').hidden`)
  assert.equal(await page.evaluate(`document.querySelector('.closet-form input').value`), '围裙装')
  assert.deepEqual(Object.keys((await ctx.view()).closet.dressed.nian01.swim01).sort(), ['angry', 'smile'])
  assert.equal(ctx.fake.drawn.length, 3)
  assert.match(ctx.fake.drawn[0], /change only the clothes, to: swimsuit/)
  assert.match(ctx.fake.drawn[1], /change only the facial expression/)
  // Left half-way: asked first.
  await page.evaluate('window.answer = false')
  await page.clickWhen(button('取消'))
  assert.equal((await page.evaluate('window.asked')).at(-1), '写了一半，不要了？')
  assert.ok(await page.evaluate(`document.querySelector('.closet-form')`), 'kept')
  await page.evaluate('window.answer = true')
  await page.clickWhen(button('取消'))
  // Those there are not offered again.
  await page.clickWhen(button('补表情…'))
  assert.deepEqual(await page.once(`document.querySelector('.closet-ticks')`, ticked), ['难过'])
  await page.clickWhen(button('取消'))

  ctx.fake.fail = 'nothing left on this key'
  await page.clickWhen(face('难过'))
  await page.clickWhen(button('画'))
  await page.until(`document.querySelector('.closet-status .bad')?.textContent.includes('「念念·泳装·难过」没画成')`)
  ctx.fake.fail = ''
  await page.clickWhen(button('重试'))
  await page.until(`document.querySelector('.closet-status').hidden && !${face('难过')}.classList.contains('none')`)
  assert.ok((await ctx.view()).closet.dressed.nian01.swim01.sad)
  await allWell(page)
})

test('an outfit and a 动作 added, worn from the first line of new chats, changed, put in order and taken away', inBrowser, async t => {
  const ctx = await setup(t)
  const page = await openChat(t, ctx)
  await openRoom(page)
  await page.click('.closet-card.add')
  await typeIn(page, '叫什么', '围裙装')
  await typeIn(page, '衣服什么样', '绿裙子，白围裙')
  await page.evaluate(`[...document.querySelectorAll('.closet-form .check-row')].find(one => one.textContent === '新对话默认穿这套').querySelector('input').click()`)
  // Not turned into English by hand: written on the way.
  await page.clickWhen(button('加进衣柜并画一张'))
  await page.until(`${shown} === '围裙装' && document.querySelector('.closet-status').hidden && !${outfit('围裙装')}.classList.contains('none')`)
  let nian = await ctx.cast('nian01')
  const made = nian.wardrobe.at(-1)
  assert.deepEqual([made.name, made.tags, nian.wearStart], ['围裙装', 'green dress, white apron', made.id])
  assert.match(ctx.fake.asked[0], /绿裙子，白围裙/)
  const fresh = await ctx.call('/api/chats', { method: 'POST', body: { cardId: ctx.card.id } })
  assert.equal((await ctx.call(`/api/chats/${fresh.id}/wear`)).people.find(person => person.id === 'nian01').now.name, '围裙装')

  // From a common one, and from one of theirs, its picture coming along.
  await page.click('.closet-card.add')
  await typeIn(page, '从哪开始', 'common:4')
  assert.deepEqual(await page.evaluate(`[document.querySelector('.closet-form input').value, document.querySelectorAll('.closet-form textarea')[1].value.length > 0]`), ['睡衣', true])
  await typeIn(page, '从哪开始', 'copy:school1')
  assert.equal(await page.evaluate(`document.querySelector('.closet-form input').value`), '校服 2')
  await page.clickWhen(button('加进衣柜'))
  await page.until(`${shown} === '校服 2'`)
  assert.ok((await ctx.view()).outfits.nian01[(await ctx.cast('nian01')).wardrobe.at(-1).id])

  await page.clickWhen(button('改这一套'))
  await typeIn(page, '叫什么', '冬季校服')
  await page.clickWhen(button('挪到最前'))
  await page.until(`document.querySelector('.closet-order .hint').textContent === '排在第 1 个，共 4 个'`)
  assert.equal(await page.evaluate(`Boolean(${button('挪到最前')} || ${button('往前挪')})`), false)
  for (const place of [2, 3]) {
    await page.clickWhen(button('往后挪'))
    await page.until(`document.querySelector('.closet-order .hint').textContent === '排在第 ${place} 个，共 4 个'`)
  }
  assert.equal(await page.evaluate(`document.querySelector('.closet-form input').value`), '冬季校服', 'what was typed stays')
  await page.clickWhen(button('保存'))
  await page.until(`${shown} === '冬季校服'`)
  assert.deepEqual((await ctx.cast('nian01')).wardrobe.map(item => item.name), ['校服', '泳装', '冬季校服', '围裙装'])
  await page.clickWhen(button('改这一套'))
  await page.clickWhen(button('删掉这一套'))
  await page.until(`!${outfit('冬季校服')}`)
  assert.match((await page.evaluate('window.asked')).at(-1), /删掉「冬季校服」这一套？/)
  assert.equal((await ctx.cast('nian01')).wardrobe.length, 3)

  // 动作, given to 老周 as well.
  await page.clickWhen(outfit('平时'))
  await page.click('.closet-face.add')
  await typeIn(page, '叫什么', '抱臂')
  await page.clickWhen(button('动作'))
  await page.evaluate(`[...document.querySelectorAll('.closet-to label')].find(one => one.textContent === '老周').querySelector('input').click()`)
  await page.clickWhen(button('加上并画一张'))
  await page.until(`${face('抱臂')} && !${face('抱臂')}.classList.contains('none')`)
  const { closet } = await ctx.view()
  assert.deepEqual([closet.moods.nian01[0].kind, closet.moods.zhou01[0].name], ['pose', '抱臂'])
  assert.ok(closet.own.nian01[closet.moods.nian01[0].id])
  await page.clickWhen(`document.querySelector('.closet-shot [data-key="mood-edit"]')`)
  await page.clickWhen(button('删掉「抱臂」'))
  await page.until(`!${face('抱臂')}`)

  // 角色名册 saved from its form afterwards: what new chats start in is not lost, and the 衣柜 is as it was left here.
  await page.clickWhen(button('关闭'))
  await openRosterForm(page)
  await page.evaluate(`(() => { const input = document.querySelector('.roster-entry [data-field="looks"]'); input.value += ', dimples'; input.dispatchEvent(new Event('input', { bubbles: true })) })()`)
  // Not while something is unsaved there: the room would be undone by it.
  await page.click('.roster-entry .outfits-room')
  await page.until(`document.getElementById('toast').textContent.includes('先点「保存」')`)
  await page.clickWhen(`document.querySelector('#media-form .menu-foot .btn.primary')`)
  await until(async () => /dimples/.test((await ctx.cast('nian01')).looks))
  nian = await ctx.cast('nian01')
  assert.deepEqual([nian.wearStart, nian.wardrobe.map(item => item.name)], [made.id, ['校服', '泳装', '围裙装']])
  await allWell(page)
})

/** 配图与朗读 on its 角色名册, from the card's ⋯, with the first of the cast open. */
async function openRosterForm(page, name = '雨宿') {
  await page.clickWhen(`document.querySelector('.item-more[aria-label^="「${name}」"]')`)
  await page.clickWhen(`[...document.querySelectorAll('[role=menuitem]')].find(one => one.textContent.startsWith('角色名册'))`)
  await page.until(`document.querySelector('#media-dialog[open] .roster-entry')`)
  await page.evaluate(`document.querySelector('.roster-entry').open = true`)
}
async function until(check) {
  for (let i = 0; i < 100; i++) {
    if (await check()) return
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  assert.fail(String(check))
}

test('clothes the story made up are a card too, and go into the 衣柜', inBrowser, async t => {
  const ctx = await setup(t)
  const row = (mes, user) => ({ name: user ? '小舟' : '雨宿', is_user: user, is_system: false, send_date: 'August 4, 2026 4:35am', mes, extra: {} })
  const rows = [{ user_name: '小舟', character_name: '雨宿', create_date: '2026-08-04@04h35m41s', chat_metadata: {} }, row('欢迎光临。', false), row('下雨了。', true), row('她披上了雨衣。\n【换装|念念|雨衣】\n「走吧。」', false)]
  const chat = await ctx.call('/api/chats/import-sillytavern', { method: 'POST', body: { cardId: ctx.card.id, filename: '雨夜行.jsonl', text: rows.map(one => JSON.stringify(one)).join('\n') } })
  const page = await openChat(t, ctx)
  await page.clickWhen(`[...document.querySelectorAll('li')].find(li => li.textContent.includes('雨夜行'))`)
  await page.until(`document.querySelector('#transcript .msg.latest')?.textContent.includes('走吧')`)
  await openRoom(page)
  assert.equal(await page.evaluate(shown), '雨衣')
  assert.equal(await page.evaluate(`Boolean(${button('画')}) || Boolean(${button('上传')})`), false, 'nowhere to keep a picture of it yet')
  await page.clickWhen(button('收进衣柜'))
  await page.until(`${button('改这一套')} && ${shown} === '雨衣'`)
  assert.equal(await page.evaluate(`document.querySelectorAll('.closet-card').length`), 5, 'once, not twice')
  assert.equal(await page.evaluate(`Boolean(${outfit('雨衣')}.querySelector('.closet-worn'))`), true, 'still worn')
  assert.equal((await ctx.cast('nian01')).wardrobe.at(-1).name, '雨衣')
  assert.equal((await ctx.call(`/api/chats/${chat.id}/wear`)).people[0].now.name, '雨衣')
  // Another name for it: the reply's mark still means this one.
  await page.clickWhen(button('改这一套'))
  await typeIn(page, '叫什么', '透明雨衣')
  await page.clickWhen(button('保存'))
  await page.until(`${shown} === '透明雨衣' && ${outfit('透明雨衣')}.querySelector('.closet-worn')`)
  assert.equal(await page.evaluate(`document.querySelectorAll('.closet-card').length`), 5)
  await allWell(page)
})

test('补表情 stays with the card it was asked on; a failed outfit lets its faces go, and brings them when tried again', inBrowser, async t => {
  const ctx = await setup(t)
  // The same cast, ids and all, as a new version of a card has it.
  const other = await ctx.call('/api/cards/import', { method: 'POST', body: { filename: 'card.json', data: Buffer.from(JSON.stringify({ spec: 'chara_card_v2', data: { name: '灯塔', description: '守塔人', first_mes: '灯亮着。' } })).toString('base64') } })
  await ctx.call(`/api/cards/${other.id}/media`, { method: 'PUT', body: { roster: ROSTER } })
  const page = await openChat(t, ctx)
  await openRoom(page)
  await page.clickWhen(outfit('泳装'))
  const ask = async () => {
    await page.clickWhen(button('补表情…'))
    await page.clickWhen(button('画 4 张'))
    await page.until(`${status}.includes('正在画「念念·泳装」') && ${status}.includes('还有 3 张排着')`)
  }

  // The outfit refused: one failure, and nothing asked for its faces.
  // (Held until the page has said what waits: refused at once, that is there for a moment only.)
  ctx.fake.fail = 'nothing left on this key'
  let go = held(ctx.fake, 'hold')
  await ask()
  go()
  await page.until(`document.querySelector('.closet-status .bad') && !document.querySelector('.closet-spin')`)
  assert.match(await page.evaluate(status), /「念念·泳装」没画成/)
  // Asked again by itself, perhaps, but for nothing else than the clothes.
  const facesAsked = () => ctx.fake.drawn.filter(prompt => /change only the facial expression/.test(prompt)).length
  assert.ok(ctx.fake.drawn.length)
  assert.equal(facesAsked(), 0)
  assert.equal(await page.evaluate(`document.querySelectorAll('.closet-face.busy').length`), 0)

  // Again, all four; 全部取消 takes back the ones that wait too.
  ctx.fake.fail = ''
  go = held(ctx.fake, 'hold')
  await page.clickWhen(button('重试'))
  await page.until(`${status}.includes('还有 3 张排着') && document.querySelectorAll('.closet-face.busy').length === 4`)
  await page.clickWhen(button('全部取消'))
  await page.until(`document.querySelector('.closet-status').hidden`)
  go()
  assert.equal(facesAsked(), 0)
  assert.equal((await ctx.view()).outfits.nian01.swim01, undefined)

  // The window closed over an ordinary chat: how many are left is said, and the other card's room is opened meanwhile.
  go = held(ctx.fake, 'hold')
  await ask()
  await page.clickWhen(button('关闭'))
  assert.match(await page.once(`!document.querySelector('dialog.closet[open]')`, said), /还有 4 张在画/)
  await openRosterForm(page, '灯塔')
  await page.click('.roster-entry .outfits-room')
  await page.until(`document.querySelector('dialog.closet[open] .closet-nobody.show')`)
  assert.equal(await page.evaluate(`document.querySelector('.closet-status').hidden`), true)
  go()
  // The last of them said once, where nothing else shows it.
  await page.until(`${said}.includes('「念念·泳装·难过」画好了')`)
  assert.deepEqual(Object.keys((await ctx.view()).closet.dressed.nian01.swim01).sort(), ['angry', 'sad', 'smile'])
  const theirs = await ctx.call(`/api/cards/${other.id}/sprites`)
  assert.deepEqual([theirs.outfits, theirs.closet.dressed], [{}, {}])
  assert.equal(await page.evaluate(`document.querySelector('.closet-status').hidden`), true)
  await page.clickWhen(button('关闭'))

  // One that fails with the window closed is told as well.
  await openRoom(page)
  await page.clickWhen(outfit('泳装'))
  await page.until(`${shown} === '泳装'`)
  go = held(ctx.fake, 'hold')
  await page.clickWhen(button('重画'))
  await page.until(`document.querySelector('.closet-spin')`)
  await page.clickWhen(button('关闭'))
  ctx.fake.fail = 'nothing left on this key'
  go()
  await page.until(`${said}.includes('「念念·泳装」没画成')`)
  await allWell(page)
})

test('取消 while the helper writes: nothing is added or drawn, and the form open by then is left alone', inBrowser, async t => {
  const ctx = await setup(t)
  const page = await openChat(t, ctx)
  await openRoom(page)
  const before = JSON.stringify((await ctx.cast('nian01')).wardrobe)

  for (const leave of ['取消', '关闭']) {
    const go = held(ctx.fake, 'helperHold')
    await page.click('.closet-card.add')
    await typeIn(page, '叫什么', '围裙装')
    await typeIn(page, '衣服什么样', '绿裙子，白围裙')
    await page.clickWhen(button('加进衣柜并画一张'))
    await page.until(`document.querySelector('.closet-write').textContent.includes('辅助模型在写')`)
    await page.clickWhen(button(leave))
    if (leave === '关闭') await page.until(`!document.querySelector('dialog.closet[open]')`)
    else {
      // Somebody else's form by the time it answers.
      await page.clickWhen(`document.querySelectorAll('.closet-person')[1]`)
      await page.click('.closet-card.add')
      await typeIn(page, '叫什么', '长衫')
    }
    go()
    await new Promise(resolve => setTimeout(resolve, 600))
    if (leave === '取消') {
      assert.equal(await page.evaluate(`document.querySelector('.closet-form input').value`), '长衫')
      await page.clickWhen(button('取消'))
      await page.clickWhen(`document.querySelectorAll('.closet-person')[0]`)
    }
  }
  assert.equal(JSON.stringify((await ctx.cast('nian01')).wardrobe), before)

  // A 动作 the same way, and what one of theirs looked like.
  await openRoom(page)
  for (const mood of [true, false]) {
    const go = held(ctx.fake, 'helperHold')
    if (mood) {
      await page.click('.closet-face.add')
      await typeIn(page, '叫什么', '抱臂')
      await typeIn(page, '画成什么样', '双手抱在胸前')
      await page.clickWhen(button('加上并画一张'))
    } else {
      await page.clickWhen(outfit('校服'))
      await page.clickWhen(button('改这一套'))
      await typeIn(page, '衣服什么样', '黑色水手服')
      await page.clickWhen(button('保存'))
    }
    await page.until(`document.querySelector('.closet-write').textContent.includes('辅助模型在写')`)
    await page.clickWhen(button('取消'))
    go()
    await new Promise(resolve => setTimeout(resolve, 600))
  }
  assert.deepEqual((await ctx.view()).closet.moods, {})
  assert.equal(JSON.stringify((await ctx.cast('nian01')).wardrobe), before)
  assert.equal(ctx.fake.drawn.length, 0)
  await allWell(page)
})

test('what is typed in Chinese is what is drawn, over a common outfit\'s English and an old one\'s; Enter in a name draws nothing', inBrowser, async t => {
  const ctx = await setup(t)
  const page = await openChat(t, ctx)
  await openRoom(page)
  await page.click('.closet-card.add')
  // A habit after a name: on to the next field.
  await page.evaluate(`[...document.querySelectorAll('.closet-form label')].find(one => one.textContent.startsWith('叫什么')).querySelector('input').focus()`)
  await page.cdp('Input.insertText', { text: '熊猫睡衣' })
  await press(page, 'Enter')
  await press(page, 'Enter')
  assert.equal(await page.evaluate(`document.activeElement === document.querySelector('.closet-form textarea')`), true)
  await typeIn(page, '从哪开始', 'common:4')
  await typeIn(page, '衣服什么样', '粉色的熊猫连体睡衣')
  assert.match(await page.evaluate(`document.querySelector('.closet-write').textContent`), /保存时英文会跟着重写/)
  await page.clickWhen(button('加进衣柜并画一张'))
  await page.until(`${shown} === '熊猫睡衣' && document.querySelector('.closet-status').hidden && !${outfit('熊猫睡衣')}.classList.contains('none')`)
  assert.equal(ctx.fake.drawn.length, 1)
  assert.match(ctx.fake.asked.join(), /粉色的熊猫连体睡衣/)
  assert.match(ctx.fake.drawn[0], /green dress, white apron/)

  await page.clickWhen(outfit('校服'))
  await page.clickWhen(button('改这一套'))
  await typeIn(page, '衣服什么样', '黑色水手服')
  await page.clickWhen(button('保存'))
  await until(async () => (await ctx.cast('nian01')).wardrobe[0].tags === 'green dress, white apron')
  await page.until(`!document.querySelector('.closet-form')`)
  // English put right by hand stands for the Chinese beside it.
  await page.clickWhen(button('改这一套'))
  assert.equal(await page.evaluate(`document.querySelector('.closet-form textarea').value`), '黑色水手服')
  await typeIn(page, '衣服什么样', '黑色水手服，白领巾')
  await typeIn(page, '画图用的英文', 'black sailor shirt, white neckerchief')
  await page.clickWhen(button('保存'))
  await until(async () => (await ctx.cast('nian01')).wardrobe[0].tags === 'black sailor shirt, white neckerchief')
  await page.until(`!document.querySelector('.closet-form')`)
  assert.equal(ctx.fake.asked.length, 2)

  // Only a change said of an outfit the app has no Chinese for: the helper is given what it is now, to keep the rest.
  await page.clickWhen(outfit('平时'))
  await page.clickWhen(button('改这一套'))
  const usual = (await ctx.cast('nian01')).outfit
  assert.ok(usual)
  await typeIn(page, '衣服什么样', '加一条红围巾')
  await page.clickWhen(button('保存'))
  await until(() => ctx.fake.asked.length === 3)
  assert.ok(ctx.fake.asked[2].includes(`Its tags now: ${usual}`), ctx.fake.asked[2])
  await page.until(`!document.querySelector('.closet-form')`)

  // Chinese first and a common outfit after it: both count. More typed while the helper writes: written again on saving.
  await page.click('.closet-card.add')
  await typeIn(page, '叫什么', '绿裙')
  await typeIn(page, '衣服什么样', '绿裙子')
  await typeIn(page, '从哪开始', 'common:4')
  assert.match(await page.evaluate(`document.querySelector('.closet-write').textContent`), /保存时英文会跟着重写/)
  const go = held(ctx.fake, 'helperHold')
  await page.clickWhen(button('重新写成英文'))
  await until(() => ctx.fake.asked.length === 4)
  assert.match(ctx.fake.asked[3], /Its tags now: [^\n]*pajama[\s\S]*绿裙子/)
  await typeIn(page, '衣服什么样', '绿裙子，戴红帽子')
  // Added while it writes still: it is waited for, then asked once more for the red hat.
  await page.clickWhen(button('只加进衣柜'))
  await new Promise(resolve => setTimeout(resolve, 200))
  assert.equal(ctx.fake.asked.length, 4)
  go()
  await until(() => ctx.fake.asked.length === 5)
  assert.match(ctx.fake.asked[4], /绿裙子，戴红帽子/)
  assert.doesNotMatch(ctx.fake.asked[4], /Its tags now/, 'all of it is in the Chinese by then')
  await allWell(page)
})

test('a reply that changes their clothes shows in the room open over it; the keyboard keeps its place; a 动作 is shown whole', inBrowser, async t => {
  const ctx = await setup(t)
  const { moodId } = await ctx.call(`${ctx.at}/closet/nian01/moods`, { method: 'POST', body: { name: '抱臂', kind: 'pose', tags: 'crossed arms', image: url([90, 60, 60]) } })
  const page = await openChat(t, ctx)
  const go = held(ctx.fake, 'helperHold')
  ctx.fake.story = '她换好了衣服。\n【换装|念念|校服】\n「走吧。」'
  await page.evaluate(`(() => { const input = document.getElementById('input'); input.value = '下雨了。'; input.dispatchEvent(new Event('input', { bubbles: true })) })()`)
  await page.clickWhen(`document.querySelector('#send:not(:disabled)')`)
  await page.until(`document.getElementById('transcript').textContent.includes('下雨了')`)
  await page.clickWhen(`[...document.querySelectorAll('#transcript .msg .act-caret')].at(-1)`)
  await page.clickWhen(menuEntry)
  await page.until(`${outfit('平时')}?.querySelector('.closet-worn')`)
  go()
  await page.until(`${outfit('校服')}.querySelector('.closet-worn') && !${outfit('平时')}.querySelector('.closet-worn')`)
  assert.equal(await page.evaluate(shown), '平时', 'what is looked at stays')

  const focused = `document.activeElement.dataset.key ?? document.activeElement.id`
  // Back to the button a form was opened with, by 取消 and by 保存.
  for (const leave of ['Escape', '保存']) {
    await page.evaluate(`${button('改这一套')}.focus()`)
    await press(page, 'Enter')
    await page.until(`document.querySelector('.closet-form')`)
    if (leave === 'Escape') await press(page, 'Escape')
    else {
      await page.evaluate(`${button('保存')}.focus()`)
      await press(page, 'Enter')
    }
    await page.until(`!document.querySelector('.closet-form')`)
    assert.equal(await page.evaluate(focused), 'edit', leave)
  }
  // 穿上 and 重画 cannot be pressed twice: the next thing there.
  await page.evaluate(`document.querySelector('.closet-wear').focus()`)
  await press(page, 'Enter')
  await page.until(`document.querySelector('.closet-wear').disabled`)
  assert.equal(await page.evaluate(focused), 'fill')
  const wait = held(ctx.fake, 'hold')
  await page.evaluate(`${button('重画')}.focus()`)
  await press(page, 'Enter')
  await page.until(`document.querySelector('.closet-spin')`)
  assert.equal(await page.evaluate(focused), 'upload')
  await page.evaluate(`document.querySelector('[data-key="cancel"]').focus()`)
  await press(page, 'Enter')
  await page.until(`document.querySelector('.closet-status').hidden`)
  assert.equal(await page.evaluate(focused), 'closet-title')
  wait()

  // The whole figure in the tile, in the clothes it was drawn in; elsewhere the picture standing in is a head as any.
  const tile = `document.querySelector('.closet-face[data-pick="${moodId}"]')`
  const tall = `(() => { const image = ${tile}.querySelector('img'); return image.offsetHeight <= image.parentElement.offsetHeight })()`
  await page.until(`${tile}.classList.contains('pose') && ${tile}.querySelector('img').complete`)
  assert.equal(await page.evaluate(tall), true)
  await page.clickWhen(outfit('校服'))
  await page.until(`${tile}.classList.contains('none')`)
  assert.equal(await page.evaluate(tall), false)
  await allWell(page)
})

test('an ordinary chat behind it: a 立绘 changed there shows in the 群聊 bubbles', inBrowser, async t => {
  const ctx = await setup(t, { opening: '雨下了一夜。\n\n【念念|微笑】「欢迎光临。」' })
  await ctx.call(`/api/chats/${ctx.chat.id}`, { method: 'PUT', body: { group: true } })
  const page = await openChat(t, ctx)
  const bubble = `document.querySelector('#transcript .say-face.pic')?.style.cssText`
  const before = await page.until(bubble)
  await openRoom(page)
  await pickFile(page, button('上传'), [200, 40, 40])
  await until(async () => !before.includes((await ctx.view()).sprites.nian01.file))
  const { file } = (await ctx.view()).sprites.nian01
  await page.until(`${bubble}?.includes('${file}')`)
  await allWell(page)
})

test('another card\'s room out of its 角色名册, with no chat: everything but 穿上; a card without a cast says where to begin', inBrowser, async t => {
  const ctx = await setup(t, { roster: [] })
  const other = await ctx.call('/api/cards/import', { method: 'POST', body: { filename: 'card.json', data: Buffer.from(JSON.stringify({ spec: 'chara_card_v2', data: { name: '灯塔', description: '守塔人', first_mes: '灯亮着。' } })).toString('base64') } })
  await ctx.call(`/api/cards/${other.id}/media`, { method: 'PUT', body: { roster: ROSTER } })
  const page = await openChat(t, ctx)
  // Nobody to dress in the open chat: the menu says nothing of it.
  const there = await page.once(`(() => {
    if (!document.querySelector('[role=menuitem]')) document.querySelector('.msg.latest .act-caret')?.click()
    return document.querySelector('[role=menuitem]')
  })()`, `Boolean(${menuEntry})`)
  assert.equal(there, false)
  await openRosterForm(page, '灯塔')
  await page.click('.roster-entry .outfits-room')
  await page.until(`document.querySelector('dialog.closet[open] .closet-nobody.show')`)
  assert.equal(await page.evaluate(`document.querySelector('#media-dialog').open`), false)
  assert.equal(await page.evaluate(`Boolean(document.querySelector('.closet-wear') || document.querySelector('.closet-worn'))`), false)
  await page.clickWhen(outfit('校服'))
  await page.until(`${shown} === '校服' && !${button('补表情…')}?.disabled`)
  await page.clickWhen(button('关闭'))
  // The cast gone meanwhile (another window): the window says so, with the way to the 名册 of this very card.
  await openRosterForm(page, '灯塔')
  await ctx.call(`/api/cards/${other.id}/media`, { method: 'PUT', body: { roster: [] } })
  await page.click('.roster-entry .outfits-room')
  await page.until(`document.querySelector('.closet-blank')?.textContent.includes('还没有角色名册')`)
  await page.clickWhen(button('打开角色名册'))
  await page.until(`document.querySelector('#media-dialog[open]')?.textContent.includes('灯塔')`)
  await allWell(page)
})

test('a phone on its side, or a low window: every face and ＋ can be reached', inBrowser, async t => {
  const ctx = await setup(t)
  for (let i = 0; i < 6; i++) await ctx.call(`${ctx.at}/closet/nian01/moods`, { method: 'POST', body: { name: `样子${i}`, kind: 'face', tags: 'smirk' } })
  const page = await openChat(t, ctx, { width: 844, height: 390 })
  await openRoom(page)
  for (const [width, height] of [[844, 390], [800, 360], [932, 430], [1280, 560], [740, 360]]) {
    await page.resize(width, height)
    const seen = await page.evaluate(`(() => {
      const add = document.querySelector('.closet-face.add')
      add.scrollIntoView({ block: 'nearest', inline: 'nearest' })
      const box = add.getBoundingClientRect()
      const strip = document.querySelector('.closet-strip').getBoundingClientRect()
      const frame = document.querySelector('dialog.closet').getBoundingClientRect()
      return [box.bottom <= Math.min(frame.bottom, innerHeight) + 1 && box.top >= frame.top, box.right <= strip.right + 1, document.elementFromPoint(box.left + box.width / 2, box.top + 20)?.closest('.closet-face') === add]
    })()`)
    assert.deepEqual(seen, [true, true, true], `${width}×${height}`)
  }
  await allWell(page)
})

test('on a phone: everything fits its width, and what is pressed is big enough for a finger', inBrowser, async t => {
  const ctx = await setup(t)
  const page = await openChat(t, ctx, { width: 360, height: 740 })
  await openRoom(page)
  const small = `[...document.querySelectorAll('dialog.closet button')].filter(one => one.checkVisibility() && (one.offsetHeight < 40 || one.offsetWidth < 40)).map(one => one.textContent || one.title)`
  const wide = `(() => { const box = document.querySelector('dialog.closet'); const body = document.querySelector('.closet-body'); return [document.documentElement.scrollWidth > innerWidth, box.getBoundingClientRect().right > innerWidth, body.scrollWidth > body.clientWidth] })()`
  assert.deepEqual(await page.evaluate(small), [])
  assert.deepEqual(await page.evaluate(wide), [false, false, false])
  for (const add of ['.closet-card.add', '.closet-face.add']) {
    await page.click(add)
    await page.until(`document.querySelector('.closet-form')`)
    assert.deepEqual(await page.evaluate(small), [], add)
    assert.deepEqual(await page.evaluate(wide), [false, false, false], add)
    await page.clickWhen(button('取消'))
  }
  await allWell(page)
})

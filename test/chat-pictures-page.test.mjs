// 聊天发图 (plans/73 第二版), the page (web/chat-pictures.js) in a real browser: choosing, pasting and dropping, what goes
// with the message, the marks on the ones the model no longer sees, a refusal and 编辑重发 (skipped where there is no
// Chrome or Edge). What the server makes of them is chat-pictures-request.test.mjs's.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { normalizeCard } from '../server/cards.mjs'
import { jpegSize } from '../server/chat-pictures.mjs'
import { pictureSize } from '../web/shared/chat-pictures.js'
import { browserPath, openPage } from './browser-page.mjs'

const skip = browserPath() ? false : 'no Chrome or Edge here'

test('the size sent: at most 1.85 million pixels and 2576 on the long side, never larger than it was', () => {
  assert.deepEqual(pictureSize(800, 600), { w: 800, h: 600 })
  const photo = pictureSize(4032, 3024)
  assert.ok(photo.w * photo.h <= 1_850_000 && photo.w > 1560 && photo.h > 1170, JSON.stringify(photo))
  const tall = pictureSize(1080, 12000)
  assert.ok(tall.h <= 2576 && tall.w >= 1, JSON.stringify(tall))
  assert.deepEqual(pictureSize(1, 1), { w: 1, h: 1 })
})

/** The app with a card, two models (m2 turns pictures down), and a page on a chat of the card's. */
async function appPage(t, { direct = false, size = {} } = {}) {
  const seen = []
  const model = createServer(async (req, res) => {
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    seen.push(body)
    if (body.model === 'm2' && JSON.stringify(body).includes('image_url')) {
      res.writeHead(400, { 'content-type': 'application/json' })
      return res.end(JSON.stringify({ error: { message: 'This model does not support images.' } }))
    }
    // 等一等: no answer until the page gives up.
    if (JSON.stringify(body.messages.at(-1)).includes('等一等')) return
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    res.end(`data: ${JSON.stringify({ choices: [{ delta: { content: '我看到了。' }, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`)
  })
  await new Promise(resolve => model.listen(0, '127.0.0.1', resolve))
  const root = await mkdtemp(path.join(tmpdir(), 'tavern-pictures-page-'))
  const app = createApp({ dataRoot: root, proxy: 'off', edition: 'release' })
  const server = await app.listen({ port: 0 })
  let page = null
  t.after(async () => {
    await page?.close()
    app.network.stop()
    for (const one of [server, model]) {
      one.closeAllConnections?.()
      one.close()
    }
    await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  })
  const base = `http://127.0.0.1:${server.address().port}`
  const call = async (pathname, method = 'GET', body) => (await fetch(`${base}${pathname}`, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: body ? JSON.stringify(body) : undefined })).json()
  const added = await call('/api/providers', 'POST', { name: 'Fake', api: 'openai-completions', baseURL: `http://127.0.0.1:${model.address().port}/v1`, apiKey: 'sk-test', models: ['m1', 'm2'] })
  const provider = added.id ?? added.providers.at(-1).id
  await call('/api/settings', 'PUT', { model: `${provider}/m1` })
  await app.store.saveSettings({ privacyNotice: 1, autoFillChoices: false, autoFillUpdate: false })
  let chat = null
  if (!direct) {
    const card = normalizeCard({ spec: 'chara_card_v2', data: { name: '白芷', first_mes: '你好，旅人。' } })
    await app.store.saveCard(card)
    chat = await call('/api/chats', 'POST', { cardId: card.id })
  }
  page = await openPage(base, size)
  if (!direct) await page.until(`document.querySelector('#transcript .msg.assistant')`)
  // Pictures to choose, made in the page: a block of one colour with its number.
  await page.evaluate(`window.pictureFile = (name, color, { w = 400, h = 300, type = 'image/png' } = {}) => new Promise(resolve => {
    const canvas = Object.assign(document.createElement('canvas'), { width: w, height: h })
    const context = canvas.getContext('2d')
    if (color) { context.fillStyle = color; context.fillRect(0, 0, w, h) }
    context.fillStyle = '#111'; context.font = Math.round(h / 2) + 'px sans-serif'; context.fillText(name, w / 8, h * 0.65)
    canvas.toBlob(blob => resolve(new File([blob], name + '.png', { type })), 'image/png')
  })
  window.transferOf = files => { const data = new DataTransfer(); for (const file of files) data.items.add(file); return data }
  window.choose = async (...files) => { const pick = document.getElementById('picture-file'); pick.files = transferOf(await Promise.all(files)).files; pick.dispatchEvent(new Event('change')) }
  0`)
  const drafts = n => page.until(`document.querySelectorAll('#picture-tray .picture-draft').length === ${n} && !document.querySelector('.picture-draft.making') || (${n} === 0 && document.getElementById('picture-tray').hidden)`, 15000)
  const send = async (words, replies) => {
    await page.evaluate(`document.getElementById('input').value = ${JSON.stringify(words)}; document.getElementById('send').click(); 0`)
    if (replies) await page.until(`document.querySelectorAll('#transcript .msg.assistant:not(.streaming)').length === ${replies} && !document.querySelector('.msg.streaming')`, 20000)
  }
  // The story requests' pictures, one list a player's message.
  const sentIn = body => body.messages.filter(message => message.role === 'user').map(message => (Array.isArray(message.content) ? message.content.filter(part => part.type === 'image_url').map(part => part.image_url.url) : []))
  const shot = async name => {
    if (!process.env.SCREENSHOTS) return
    await mkdir(process.env.SCREENSHOTS, { recursive: true })
    await writeFile(path.join(process.env.SCREENSHOTS, `${name}.png`), await page.screenshot())
  }
  return { app, call, chat, page, provider, seen, drafts, send, sentIn, shot }
}

test('chosen, pasted and dropped pictures wait above the box, go with the message and show on it', { skip }, async t => {
  const { page, seen, drafts, send, sentIn, shot, app, chat } = await appPage(t)
  await page.until(`!document.getElementById('picture-add').hidden`)
  await page.evaluate(`choose(pictureFile('1', '#d33', { w: 4000, h: 3000 }), pictureFile('2', ''))`)
  await drafts(2)
  // Pasted: a screenshot is a picture; cells of a table (words, with a picture of them) stay words.
  const paste = words => page.evaluate(`(async () => {
    const data = transferOf([await pictureFile('3', '#3a3')])
    if (${JSON.stringify(words)}) data.setData('text/plain', ${JSON.stringify(words)})
    const event = new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true })
    document.getElementById('input').dispatchEvent(event)
    return event.defaultPrevented
  })()`)
  assert.equal(await paste('甲\t乙'), false)
  assert.equal(await paste(''), true)
  await drafts(3)
  // Dropped on the composer, two of them: one more fits.
  await page.evaluate(`(async () => {
    const dataTransfer = transferOf([await pictureFile('4', '#36c', { w: 300, h: 500 }), await pictureFile('5', '#cc3')])
    document.getElementById('input').dispatchEvent(new DragEvent('drop', { dataTransfer, bubbles: true, cancelable: true }))
  })()`)
  await drafts(4)
  assert.match(await page.evaluate(`document.getElementById('toast')?.textContent ?? document.body.innerText`), /最多带 4 张/)
  await shot('1-tray')
  await page.click('#picture-tray .picture-draft:nth-child(4) .picture-draft-remove')
  await drafts(3)
  await page.click('#picture-tray .picture-draft-open')
  await page.until(`document.querySelector('.picture-view img')?.complete`)
  await shot('2-large')
  await page.click('.picture-view-close')
  // Without words.
  await send('', 2)
  await drafts(0)
  const pictures = sentIn(seen[0]).at(-1)
  assert.equal(pictures.length, 3)
  const size = jpegSize(Buffer.from(pictures[0].split(',')[1], 'base64'))
  assert.ok(size.w > 1500 && size.w * size.h <= 1_850_000, JSON.stringify(size))
  // On the message, from the server; a see-through one has white behind it.
  assert.equal(await page.evaluate(`document.querySelectorAll('.msg.user .msg-picture').length`), 3)
  await page.until(`[...document.querySelectorAll('.msg.user .msg-picture img')].every(img => img.complete && img.naturalWidth)`)
  assert.deepEqual(await page.evaluate(`(() => { const img = document.querySelectorAll('.msg.user .msg-picture img')[1]; const c = document.createElement('canvas'); c.width = c.height = 1; const x = c.getContext('2d'); x.drawImage(img, 0, 0, 4, 4, 0, 0, 1, 1); return [...x.getImageData(0, 0, 1, 1).data].map(v => v > 245) })()`), [true, true, true, true])
  assert.equal(await page.evaluate(`document.querySelectorAll('.msg-picture.unseen').length`), 0)
  await shot('3-sent')

  // Two more: the oldest are past the four that go, and say so though their message is not drawn again.
  await page.evaluate(`choose(pictureFile('6', '#939'), pictureFile('7', '#399'))`)
  await drafts(2)
  await send('再看这两张', 3)
  assert.deepEqual(sentIn(seen[1]).map(list => list.length), [2, 2])
  assert.deepEqual(await page.evaluate(`[...document.querySelectorAll('.msg-picture')].map(one => one.querySelector('.msg-picture-unseen').textContent)`), ['模型已看不到', '', '', '', ''])
  await shot('4-unseen')

  // 以后不发给模型: from the picture looked at; the one pushed out comes back in its place.
  await page.clickWhen(`document.querySelectorAll('.msg-picture')[4]`)
  await page.until(`document.querySelector('.picture-view-foot .btn')`)
  await shot('5-foot')
  await page.click('.picture-view-foot .btn')
  await page.until(`document.querySelectorAll('.msg-picture')[4].classList.contains('unseen')`)
  assert.deepEqual(await page.evaluate(`[...document.querySelectorAll('.msg-picture')].map(one => one.querySelector('.msg-picture-unseen').textContent)`), ['', '', '', '', '不发给模型'])
  assert.equal((await app.store.getChat(chat.id)).nodes[await page.evaluate(`document.querySelectorAll('.msg.user')[1].dataset.id`)].pictures[1].off, true)

  // 编辑重发 brings the words and the pictures still sent.
  await page.evaluate(`(() => { const article = document.querySelectorAll('.msg.user')[1]; article.scrollIntoView(); article.dispatchEvent(new PointerEvent('pointerenter')); article.dispatchEvent(new MouseEvent('mouseover', { bubbles: true })) })()`)
  await page.clickWhen(`document.querySelectorAll('.msg.user')[1].querySelector('.act.resend, [data-act="resend"], button[aria-label="编辑重发"], button[title*="编辑重发"]')`)
  await drafts(1)
  assert.equal(await page.evaluate(`document.getElementById('input').value`), '再看这两张')
  await send('换个问法', 0)
  await page.until(`document.querySelectorAll('.msg.user').length === 2 && [...document.querySelectorAll('.msg.user')].at(-1).textContent.includes('换个问法') && !document.querySelector('.msg.streaming')`, 20000)
  assert.deepEqual(sentIn(seen[2]).map(list => list.length), [3, 1])
})

test('a model that turns pictures down: both are back in the box, and the button says so from then on', { skip }, async t => {
  const { page, seen, drafts, send, sentIn, call, chat, provider, shot } = await appPage(t, { size: { width: 500, height: 800 } })
  await page.resize(375, 720)
  await page.until(`!document.getElementById('picture-add').hidden`)
  await call(`/api/chats/${chat.id}`, 'PUT', { model: `${provider}/m2` })
  await page.evaluate(`choose(pictureFile('1', '#d33'))`)
  await drafts(1)
  await shot('6-phone')
  await send('这是什么？', 0)
  await drafts(1)
  assert.equal(await page.evaluate(`document.getElementById('input').value`), '这是什么？')
  await page.until(`document.getElementById('picture-add').classList.contains('unavailable') && document.querySelector('.picture-tray-note')`)
  await shot('7-phone-blind')
  assert.equal(await page.evaluate(`document.querySelectorAll('.msg.user').length`), 0)
  // The player knows better: 能看图 in the provider's settings.
  const before = await call('/api/providers')
  const own = (before.providers ?? before).find(one => one.id === provider)
  assert.deepEqual(own.models.map(model => model.pictures), [undefined, undefined])
  await page.evaluate(`document.getElementById('picture-add').click()`)
  await page.clickWhen(`[...document.querySelectorAll('button')].find(one => one.textContent === '模型供应商' && one.closest('#toast, .toast'))`)
  await page.until(`document.querySelector('.model-sees')`)
  await page.evaluate(`document.querySelector('.model-sees').open = true`)
  await page.until(`document.querySelectorAll('.model-sees-row select').length === 2`)
  assert.deepEqual(await page.evaluate(`[...document.querySelectorAll('.model-sees-row select')].map(one => one.selectedOptions[0].textContent)`), ['自动', '自动（看不了图）'])
  await shot('8-provider')
  await page.evaluate(`(() => { const pick = document.querySelectorAll('.model-sees-row select')[1]; pick.value = 'yes'; pick.dispatchEvent(new Event('change')); pick.closest('form').requestSubmit() })()`)
  await page.until(`!document.getElementById('picture-add').classList.contains('unavailable')`)
  const after = await call('/api/providers')
  assert.deepEqual((after.providers ?? after).find(one => one.id === provider).models.map(model => model.pictures), [undefined, true])
  assert.equal(sentIn(seen[0]).at(-1).length, 1)
})

test('stopped before a word came: the pictures are back with the words, and sent again there is one message', { skip }, async t => {
  const { page, seen, drafts, send, sentIn, app, chat } = await appPage(t)
  await page.evaluate(`choose(pictureFile('1', '#d33'), pictureFile('2', '#36c'))`)
  await drafts(2)
  await send('等一等', 0)
  await page.until(`document.querySelectorAll('.msg.user .msg-picture').length === 2 && !document.getElementById('stop').hidden`)
  while (!seen.length) await new Promise(resolve => setTimeout(resolve, 50))
  await page.click('#stop')
  await drafts(2)
  assert.equal(await page.evaluate(`document.getElementById('input').value`), '等一等')
  await send('好了', 2)
  await drafts(0)
  assert.equal(sentIn(seen.at(-1)).at(-1).length, 2)
  assert.equal(Object.values((await app.store.getChat(chat.id)).nodes).filter(node => node.role === 'user').length, 1)
})

test('直连对话 with no chat yet: pictures chosen first go with the message that makes it', { skip }, async t => {
  const { page, seen, drafts, send, sentIn, shot } = await appPage(t, { direct: true })
  await page.until(`!document.getElementById('picture-add').hidden && !document.getElementById('input').disabled`)
  await page.evaluate(`choose(pictureFile('1', '#d33'))`)
  await drafts(1)
  await send('这是几？', 1)
  await drafts(0)
  assert.equal(sentIn(seen[0]).at(-1).length, 1)
  await shot('9-direct')
})

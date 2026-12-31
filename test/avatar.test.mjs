// 我的头像 (server/avatars.mjs, web/avatar.js): a persona's picture and a chat's own, kept, backed up, brought over by a
// sync, and changed in the app itself: cut from 图库 or a file, for every chat or this one, and taken back.
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { activePath } from '../server/chats.mjs'
import { normalizeProvider } from '../server/providers.mjs'
import { cleanAvatar, cleanPersona, personasInFile } from '../web/shared/personas.js'
import { browserPath, openPage } from './browser-page.mjs'
import { card, chat, instance, nodes, pairedPair, PNG } from './sync-helpers.mjs'

const image = `data:image/png;base64,${PNG.toString('base64')}`
const put = (side, url, body) => side.ok(url, { method: 'PUT', body })
const post = (side, url, body) => side.ok(url, { method: 'POST', body })

test('what may be named as a picture, and what goes out in a file', () => {
  const file = 'avatar-0123456789abcdef.webp'
  assert.equal(cleanPersona({ name: '沈观', avatar: file }).avatar, file)
  // With none the item is as it always was.
  assert.deepEqual(Object.keys(cleanPersona({ name: '沈观', avatar: '../settings.json' })), ['id', 'name', 'title', 'description'])
  assert.deepEqual([file, 'none', '', '../x.png', 'https://x/y.png', null].map(cleanAvatar), [file, 'none', '', '', '', ''])
  // A picture is this device's: a file from somewhere else does not name one.
  assert.equal(personasInFile([{ name: '甲', description: '乙', avatar: file }])[0].avatar, undefined)
})

test('kept once by what it is; a persona and a chat name theirs; nothing the model reads changes', async t => {
  const side = await instance(t)
  await side.put('cards/c1/card.json', card('c1', '掌柜'))
  await side.put('chats/h1.json', chat('h1', 'c1', nodes('你好', '客官请坐')))
  const { file } = await post(side, '/api/avatars', { image })
  assert.match(file, /^avatar-[a-f0-9]{16}\.png$/)
  assert.equal((await post(side, '/api/avatars', { image })).file, file)
  assert.deepEqual((await side.ok('/api/avatars')).pictures, [file])
  const shown = await fetch(`${side.base}/api/avatars/${file}`)
  assert.deepEqual([shown.status, shown.headers.get('content-type'), Buffer.from(await shown.arrayBuffer()).equals(PNG)], [200, 'image/png', true])
  for (const bad of ['data:image/svg+xml;base64,PHN2Zz4=', 'data:image/png;base64,aGVsbG8=', '']) assert.equal((await side.call('/api/avatars', { method: 'POST', body: { image: bad } })).status, 400)
  assert.equal((await side.call('/api/avatars/settings.json', { method: 'DELETE' })).status, 404)

  const before = await side.app.store.getChat('h1')
  assert.equal((await put(side, '/api/personas/default', { avatar: file })).item.avatar, file)
  // A name changed by itself leaves the picture, a copy has it too.
  assert.equal((await put(side, '/api/personas/default', { name: '沈观' })).item.avatar, file)
  assert.equal((await post(side, '/api/personas/default/copy', {})).item.avatar, file)
  assert.equal((await put(side, '/api/chats/h1', { avatar: 'none' })).avatar, 'none')
  assert.equal((await put(side, '/api/chats/h1', { avatar: '../../x' })).avatar, null)
  assert.equal((await put(side, '/api/chats/h1', { avatar: file })).avatar, file)
  const after = await side.app.store.getChat('h1')
  assert.deepEqual([after.systemPrompt, after.names, after.nodes], [before.systemPrompt, before.names, before.nodes])

  // In a backup with the personas, and out of it into an empty install.
  const made = await post(side, '/api/backup/export', { include: ['lists', 'chats', 'cards'] })
  const zip = Buffer.from(await (await fetch(side.base + made.path)).arrayBuffer())
  const other = await instance(t)
  const sent = await (await fetch(`${other.base}/api/backup/upload`, { method: 'POST', headers: { 'content-type': 'application/zip', 'x-agent-tavern': '1' }, body: zip })).json()
  await post(other, '/api/backup/import', { upload: sent.upload, include: ['lists', 'chats', 'cards'], conflict: 'keep' })
  for (let i = 0; i < 100 && (await other.ok('/api/backup/import')).state !== 'done'; i++) await new Promise(done => setTimeout(done, 50))
  assert.equal(await other.has(`ui/${file}`), true)
  assert.equal((await other.ok('/api/personas')).items.find(item => item.id === 'default').avatar, file)
  assert.equal((await other.ok('/api/chats/h1')).avatar, file)
})

test('a sync brings the picture with the persona', async t => {
  const { a, b, idOfA } = await pairedPair(t)
  const { file } = await post(a, '/api/avatars', { image })
  await put(a, '/api/personas/default', { avatar: file })
  await post(b, `/api/sync/peers/${idOfA}/now`)
  assert.equal(await b.has(`ui/${file}`), true)
  assert.equal((await b.ok('/api/personas')).items[0].avatar, file)
})

test('a device still on 4.0.0, which drops the picture when it saves a persona, does not take it from the others', async t => {
  const { a, b, idOfA } = await pairedPair(t)
  const { file } = await post(a, '/api/avatars', { image })
  await put(a, '/api/personas/default', { avatar: file })
  const now = () => post(b, `/api/sync/peers/${idOfA}/now`)
  await now()
  // As 4.0.0 writes the list: the fields it knows, nothing of the picture.
  const list = await b.read('personas.json')
  await b.put('personas.json', { ...list, items: list.items.map(({ avatar: _avatar, ...item }) => ({ ...item, description: '旅人，爱喝茶' })) })
  await now()
  const kept = side => side.ok('/api/personas').then(({ items }) => [items[0].description, items[0].avatar])
  assert.deepEqual(await kept(a), ['旅人，爱喝茶', file])
  await now()
  assert.deepEqual(await kept(b), ['旅人，爱喝茶', file])
  // Taken off on purpose, it goes everywhere.
  await put(a, '/api/personas/default', { avatar: '' })
  await now()
  assert.deepEqual([(await kept(a))[1], (await kept(b))[1]], ['', ''])
})

test('a backup of the chats alone brings the pictures they have of their own; a file from 4.0.0 leaves a persona its own', async t => {
  const side = await instance(t)
  await side.put('cards/c1/card.json', card('c1', '掌柜'))
  await side.put('chats/h1.json', chat('h1', 'c1', nodes('你好', '客官请坐')))
  const { file } = await post(side, '/api/avatars', { image })
  await put(side, '/api/chats/h1', { avatar: file })
  const move = async (other, include, conflict = 'keep') => {
    const made = await post(side, '/api/backup/export', { include })
    const zip = Buffer.from(await (await fetch(side.base + made.path)).arrayBuffer())
    const sent = await (await fetch(`${other.base}/api/backup/upload`, { method: 'POST', headers: { 'content-type': 'application/zip', 'x-agent-tavern': '1' }, body: zip })).json()
    await post(other, '/api/backup/import', { upload: sent.upload, include, conflict })
    for (let i = 0; i < 100 && (await other.ok('/api/backup/import')).state !== 'done'; i++) await new Promise(done => setTimeout(done, 50))
    return sent
  }
  const other = await instance(t)
  const sent = await move(other, ['cards', 'chats'])
  assert.ok(!JSON.stringify(sent).includes('"lists"'), 'no kind the export did not have')
  assert.deepEqual([await other.has(`ui/${file}`), (await other.ok('/api/chats/h1')).avatar], [true, file])
  // With both kinds the one picture is in the file once.
  await put(side, '/api/personas/default', { avatar: file })
  const third = await instance(t)
  await move(third, ['cards', 'chats', 'lists'])
  assert.equal((await third.ok('/api/personas')).items[0].avatar, file)
  // 用文件里的, from a file that says nothing of a picture.
  const list = await side.read('personas.json')
  await side.put('personas.json', { ...list, items: list.items.map(({ avatar: _avatar, ...item }) => ({ ...item, description: '旧' })) })
  await move(third, ['lists'], 'replace')
  assert.deepEqual((await third.ok('/api/personas')).items.map(item => [item.description, item.avatar])[0], ['旧', file])
})

test('in the app: from 图库 or a file, for every chat or this one, kept, put back and deleted', { skip: browserPath() ? false : 'no Chrome or Edge on this machine' }, async t => {
  const side = await instance(t)
  const { store } = side.app
  const provider = normalizeProvider({ name: '某家', api: 'openai-completions', baseURL: 'http://127.0.0.1:9/v1', apiKey: 'sk-test', models: [{ id: 'main', label: '大模型' }] })
  await store.saveProviders([provider])
  await store.saveSettings({ privacyNotice: 1, model: `${provider.id}/main`, subscription: 'off' })
  const made = await post(side, '/api/cards/import', { filename: 'x.json', data: Buffer.from(JSON.stringify({ spec: 'chara_card_v2', data: { name: '掌柜', first_mes: '雨下得正紧。', extensions: {} } })).toString('base64') })
  const start = async (title, reply, user) => {
    const { id } = await post(side, '/api/chats', { cardId: made.id })
    const story = await store.getChat(id)
    const first = activePath(story)[0]
    story.title = title
    if (user) story.names.user = user
    story.nodes.u = { id: 'u', parent: first.id, role: 'user', text: '收了伞，在门边坐下。', sel: 'a', createdAt: '2026-12-24T00:00:00.000Z' }
    story.nodes.a = { id: 'a', parent: 'u', role: 'assistant', text: reply, display: reply, sel: null, state: {}, model: `${provider.id}/main`, createdAt: '2026-12-24T00:00:01.000Z' }
    first.sel = 'u'
    await store.saveChat(story)
    return id
  }
  await start('另一段', '“客官请坐。”')
  const chatId = await start('这一段', '【掌柜|微笑】「客官请坐。」\n\n【沈观|微笑】「多谢。」', '沈观')

  const page = await openPage(`${side.base}/?mute`, { width: 1280, height: 860 })
  t.after(() => page.close())
  await page.resize(1280, 860)
  const shot = async name => { if (process.env.AVATAR_SHOTS) { await mkdir(process.env.AVATAR_SHOTS, { recursive: true }); await writeFile(path.join(process.env.AVATAR_SHOTS, `${name}.png`), await page.screenshot()) } }
  const json = async expression => JSON.parse(await page.evaluate(`JSON.stringify(${expression})`))
  const openChat = async title => {
    await page.clickWhen(`[...document.querySelectorAll('#chat-list li')].find(one => one.querySelector('.item-title').textContent === ${JSON.stringify(title)})`)
    await page.until(`document.querySelector('#chat-list li.active .item-title')?.textContent === ${JSON.stringify(title)} && !!document.querySelector('#transcript .msg.user[data-id="u"]')`)
  }
  // The picture a file or 图库 gives: a tall one, a head at its top.
  await page.evaluate(`window.drawn = (color, w = 300, h = 600) => { const canvas = Object.assign(document.createElement('canvas'), { width: w, height: h }); const c = canvas.getContext('2d'); c.fillStyle = color; c.beginPath(); c.arc(w / 2, 70, 55, 0, 7); c.fill(); c.fillRect(w / 2 - 80, 125, 160, h - 125); return canvas }
    HTMLInputElement.prototype.click = function () { if (this.type !== 'file') return HTMLElement.prototype.click.call(this); drawn(window.color).toBlob(blob => { const data = new DataTransfer(); data.items.add(new File([blob], 'me.png', { type: 'image/png' })); this.files = data.files; this.dispatchEvent(new Event('change')) }) }; 0`)
  const reply = await json(`drawn('#2f6f8f').toDataURL('image/png')`)
  await mkdir(side.file(`media/${chatId}`), { recursive: true })
  await writeFile(side.file(`media/${chatId}/a1.png`), Buffer.from(reply.split(',')[1], 'base64'))
  const story = await store.getChat(chatId)
  story.nodes.a.media = { images: [{ file: 'a1.png', prompt: 'rain', at: '2026-12-24T00:00:02.000Z' }] }
  await store.saveChat(story)

  const face = `document.querySelector('#transcript .msg.user[data-id="u"] .msg-head')`
  const src = () => page.evaluate(`${face}.querySelector('img.face')?.getAttribute('src') ?? ''`)
  // The default 你 has no letter: the name is what is pressed.
  await openChat('另一段')
  assert.equal(await page.evaluate(`!${face}.querySelector('.face') && ${face}.querySelector('button.name').textContent`), '你')
  await page.evaluate(`${face}.querySelector('button.name').click(); 0`)
  await page.until("!!document.querySelector('.avatar-dialog[open]')")
  await page.evaluate("document.querySelector('.avatar-dialog').close(); 0")
  await openChat('这一段')
  assert.equal(await page.evaluate(`${face}.querySelector('.face').textContent`), '沈')
  await page.evaluate(`${face}.querySelector('.face-button').click(); 0`)
  await page.until("!!document.querySelector('.avatar-dialog[open]')")
  assert.deepEqual(await json("[...document.querySelectorAll('.avatar-scope > span')].map(one => one.firstChild.textContent)"), ['用在所有对话', '只用在这个对话'])

  // A file of the player's: the frame starts at the head, and nothing is kept before 保存.
  const press = text => page.clickWhen(`[...document.querySelectorAll('.avatar-dialog[open] button')].find(one => one.textContent === ${JSON.stringify(text)} && !one.hidden)`)
  const crop = async name => {
    await page.until("!!document.querySelector('.crop-dialog[open] .crop-round')")
    const at = (await page.evaluate("document.querySelector('.crop-stage').dataset.rect")).split(',').map(Number)
    await shot(name)
    await page.click('.crop-dialog .crop-ok')
    await page.until("!document.querySelector('.crop-dialog') && document.querySelector('.avatar-ways p').textContent === '还没保存'")
    return at
  }
  await page.evaluate("window.color = '#b5563a'; 0")
  await press('上传图片…')
  const [, top, wide] = await crop('1-crop')
  assert.ok(top < 90 && wide <= 300, `the frame starts at the head: ${top}, ${wide}`)
  assert.equal(await src(), '')
  await shot('2-window')
  await press('保存')
  await page.until("!document.querySelector('.avatar-dialog')")
  const first = await src()
  assert.match(first, /^\/api\/avatars\/avatar-/)
  assert.equal(await page.evaluate(`${face}.querySelector('img.face').offsetWidth`), 34)
  assert.equal((await side.ok('/api/personas')).items[0].avatar, first.split('/').pop())
  assert.equal(await page.until(`${face}.querySelector('img.face').naturalWidth > 0`), true)
  await page.evaluate(`${face}.scrollIntoView(); 0`)
  await shot('3-chat')

  // From 图库, for this chat alone; the other keeps the persona's.
  await page.evaluate(`${face}.querySelector('.face-button').click(); 0`)
  await page.until("!!document.querySelector('.avatar-dialog[open] .avatar-pick[aria-pressed=true]')")
  await press('从图库选…')
  await page.click('dialog.gallery.picking[open] .gallery-item')
  await page.clickWhen("[...document.querySelectorAll('dialog.gallery[open] .btn.primary')].find(one => !one.disabled)")
  await crop('4-gallery-crop')
  await page.click('.avatar-scope input[value="chat"]')
  await shot('5-this-chat')
  await press('保存')
  await page.until("!document.querySelector('.avatar-dialog')")
  const second = await src()
  assert.notEqual(second, first)
  assert.equal((await side.ok(`/api/chats/${chatId}`)).avatar, second.split('/').pop())
  await openChat('另一段')
  await page.until(`${face}.querySelector('img.face')?.getAttribute('src') === ${JSON.stringify(first)}`)
  await openChat('这一段')
  await page.until(`${face}.querySelector('img.face')?.getAttribute('src') === ${JSON.stringify(second)}`)

  // 群聊: the player's own line has it too.
  await page.click('#chat-group')
  await page.until("document.querySelector('#transcript .say.me .say-face')?.getAttribute('style')?.includes('avatar-')")
  await page.evaluate(`${face}.scrollIntoView(); 0`)
  await shot('6-group')
  await page.click('#chat-group')
  await page.until("!document.querySelector('#transcript .say.me')")
  if (process.env.AVATAR_SHOTS) {
    await page.evaluate(`document.documentElement.dataset.style = 'glass'; ${face}.scrollIntoView(); 0`)
    await shot('6-glass')
    await page.evaluate("document.documentElement.removeAttribute('data-style'); 0")
  }

  // Chosen for every chat from a chat with its own: seen here at once, both put back by 撤销.
  await page.evaluate(`${face}.querySelector('.face-button').click(); 0`)
  await page.until("!!document.querySelector('.avatar-dialog[open]')")
  assert.equal(await page.evaluate("document.querySelector('.avatar-scope input[value=chat]').checked"), true)
  await page.click('.avatar-scope input[value="persona"]')
  await press('保存')
  await page.until("!document.querySelector('.avatar-dialog')")
  assert.deepEqual([await src(), (await side.ok(`/api/chats/${chatId}`)).avatar, (await side.ok('/api/personas')).items[0].avatar], [second, null, second.split('/').pop()])
  await page.clickWhen("[...document.querySelectorAll('.toast-link')].find(one => one.textContent === '撤销')")
  await page.until("document.body.textContent.includes('头像已换回来')")
  assert.deepEqual([await src(), (await side.ok(`/api/chats/${chatId}`)).avatar, (await side.ok('/api/personas')).items[0].avatar], [second, second.split('/').pop(), first.split('/').pop()])

  // Back to the persona's; then the picture itself deleted: a name of more letters shows its first.
  await page.evaluate(`${face}.querySelector('.face-button').click(); 0`)
  await page.until("!!document.querySelector('.avatar-dialog[open]')")
  await press('不再单独设，和其他对话一样')
  await page.until(`${face}.querySelector('img.face')?.getAttribute('src') === ${JSON.stringify(first)}`)
  await page.until("!document.querySelector('.avatar-dialog')")

  // 你的角色: the second persona has none and does not borrow the first's; the window there has no choice of where.
  await post(side, '/api/personas', { name: '夜行人' })
  await page.click('#open-settings')
  await page.until("document.querySelector('#settings-dialog').open")
  await page.clickWhen("[...document.querySelectorAll('#settings-dialog button, #settings-dialog [role=button], #settings-dialog .set-row')].find(one => one.textContent.trim().startsWith('写作'))")
  await page.clickWhen("[...document.querySelectorAll('#settings-dialog button, #settings-dialog .set-row')].find(one => one.offsetParent && one.textContent.trim().startsWith('你的角色'))")
  await page.until("document.querySelector('#persona-dialog').open && !!document.querySelector('#persona-face img.face')")
  await shot('7-personas')
  await page.clickWhen("[...document.querySelectorAll('#persona-list li')].find(one => one.textContent.includes('夜行人'))")
  await page.until("document.querySelector('#persona-face .face')?.textContent === '夜'")
  await page.click('#persona-face .btn')
  await page.until("!!document.querySelector('.avatar-dialog[open]')")
  assert.equal(await page.evaluate("document.querySelectorAll('.avatar-scope').length"), 0)
  await page.click('.avatar-dialog .avatar-pick')
  await press('保存')
  await page.until("!!document.querySelector('#persona-face img.face') && !document.querySelector('.avatar-dialog')")
  assert.ok((await side.ok('/api/personas')).items[1].avatar)

  // A phone: the window fits.
  await page.evaluate("for (const one of document.querySelectorAll('dialog[open]')) one.close(); 0")
  await page.resize(375, 760)
  await page.evaluate(`${face}.querySelector('.face-button').click(); 0`)
  await page.until("!!document.querySelector('.avatar-dialog[open]')")
  assert.equal(await page.evaluate("document.querySelector('.avatar-scope > span').firstChild.textContent"), '用在「你」的所有对话')
  const box = await json("(b => [b.left, b.right, b.top, b.bottom])(document.querySelector('.avatar-dialog').getBoundingClientRect())")
  assert.ok(box[0] >= 0 && box[1] <= 375 && box[2] >= 0 && box[3] <= 760, `it fits: ${box}`)
  assert.equal(await page.evaluate("document.querySelector('.avatar-dialog').scrollWidth <= document.querySelector('.avatar-dialog').clientWidth"), true)
  await shot('8-phone')
})

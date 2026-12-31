// 普通阅读 (server/novel-vn.mjs, web/novel-reader.js, web/novel-list.js): a book read as plain text, the visual novel off.
// A chapter far on opened alone, the chapters in the book's order whichever is opened first, nothing asked of a model by
// reading, the paragraph kept, the text searched; and in a real browser (skipped where there is none) the bar, 目录, the
// place found again after a reload, and the same chapter in the visual novel.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { cleanMedia } from '../server/media.mjs'
import { putIn } from '../server/novel-vn.mjs'
import { normalizeProvider } from '../server/providers.mjs'
import { browserPath, openPage } from './browser-page.mjs'

const NO_BROWSER = !browserPath() && 'no Chrome or Edge here'
const LINES = 40
const novel = chapters => Array.from({ length: chapters }, (_, i) => `第${i + 1}章 雨夜之${i + 1}\n${Array.from({ length: LINES }, (_, k) => (k === 0 ? '林小雨推开门：“你来了。”' : `记得第${i + 1}夜第${k + 1}句，沈观没说话，看着窗外的雨，檐角的水线到天亮也没有断。`)).join('\n')}`).join('\n')
const MARKS = JSON.stringify({ lines: [[1, '林小雨/微笑']], places: [[1, '老街·茶馆', '深夜']], cast: [{ name: '林小雨', aliases: '', kind: 'girl', looks: '1girl', outfit: '', about: '', voice: '', pick: '' }], cg: [2, '雨'] })

/** The app on a folder of its own, a model of our own counting what it is asked, and a novel of `chapters` read plainly. */
async function book(t, { chapters = 300, voices = false } = {}) {
  const seen = []
  const model = createServer(async (req, res) => {
    let raw = ''
    for await (const part of req) raw += part
    seen.push(req.url)
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ choices: [{ message: { content: MARKS }, finish_reason: 'stop' }], usage: { prompt_tokens: 100, completion_tokens: 40 } }))
  })
  await new Promise(resolve => model.listen(0, '127.0.0.1', resolve))
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'novel-reader-'))
  const app = createApp({ dataRoot, proxy: 'off', edition: 'release' })
  const server = await app.listen({ port: 0 })
  t.after(async () => {
    app.network.stop()
    model.closeAllConnections?.()
    model.close()
    server.closeAllConnections?.()
    server.close()
    await rm(dataRoot, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  })
  const root = `http://127.0.0.1:${server.address().port}`
  const call = async (pathname, method = 'GET', body = undefined) => {
    const res = await fetch(`${root}${pathname}`, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: body === undefined ? undefined : JSON.stringify(body) })
    const value = await res.json()
    if (!res.ok) throw Object.assign(new Error(`${method} ${pathname}: ${JSON.stringify(value)}`), { status: res.status })
    return value
  }
  const provider = normalizeProvider({ name: '本机', api: 'openai-completions', baseURL: `http://127.0.0.1:${model.address().port}/v1`, apiKey: 'sk-local', models: ['reader'] })
  await app.store.saveProviders([provider])
  await app.store.saveSettings({ privacyNotice: 1, model: `${provider.id}/reader`, webFonts: false, ...(voices ? { media: cleanMedia({ ttsProvider: provider.id, ttsVoices: 'nova', defaultVoice: `openai:${provider.id}:nova` }) } : {}) })
  const { cardId, chatId } = await call('/api/novel-vn', 'POST', { name: '雨夜.txt', text: novel(chapters), reading: true })
  const api = `/api/novel-vn/${cardId}`
  const read = async chapter => (await call(`${api}/open`, 'POST', { chapter, reading: true })).reading
  const chat = () => call(`/api/chats/${chatId}`)
  const settled = async () => {
    for (let i = 0; i < 400; i++) {
      const view = (await call(api)).book
      if (!view.job) return view
      await new Promise(resolve => setTimeout(resolve, 10))
    }
    throw new Error('the tidying never ended')
  }
  return { app, root, call, api, read, chat, settled, seen, cardId, chatId }
}

const chaptersIn = view => view.path.filter(node => node.chapter != null).map(node => node.chapter)

test('a chapter far on is opened alone; the chapters stand in the book\'s order whichever came first; nothing is asked of a model', async t => {
  const { app, read, chat, seen, chatId, call, api } = await book(t)
  let reading = await read(250)
  assert.deepEqual([reading.at, reading.total, reading.title, reading.before.title, reading.next.title], [250, 300, '第251章 雨夜之251', '第250章 雨夜之250', '第252章 雨夜之252'])
  let view = await chat()
  assert.deepEqual(chaptersIn(view), [0, 250])
  assert.equal(view.path.at(-1).id, reading.nodeId)
  assert.equal(view.book.at, reading.nodeId)
  // Between the two, before the last, and the first again.
  for (const n of [100, 249, 251, 0]) reading = await read(n)
  assert.deepEqual(chaptersIn(await chat()), [0], 'the chapters after the one being read are out of sight')
  await read(251)
  view = await chat()
  assert.deepEqual(chaptersIn(view), [0, 100, 249, 250, 251])
  // In the chat itself: one round a chapter, a chain in order.
  const kept = await app.store.getChat(chatId)
  assert.equal(Object.values(kept.nodes).filter(node => node.chapter != null).length, 5)
  // The text of the chapter being read and of the one right before it; the others keep their place.
  assert.deepEqual(view.path.filter(node => node.chapter != null).map(node => Boolean(node.raw)), [false, false, false, true, true])
  assert.ok(view.path.every(node => node.siblingCount === 1), 'chapters are no versions of one another')
  assert.equal((await call(api)).book.at, 251)
  assert.equal((await call(api)).book.chapters.filter(chapter => chapter.read).length, 5)
  assert.deepEqual(seen, [])
  // The end of the book.
  reading = await read(9999)
  assert.deepEqual([reading.at, reading.next], [299, null])
})

test('a long book read far in sends the page little, its pictures all there', async t => {
  const { app, read, chat, chatId } = await book(t, { chapters: 120 })
  const first = await read(0)
  await app.store.withChat(chatId, async () => {
    const kept = await app.store.getChat(chatId)
    kept.nodes[first.nodeId].media = { images: [{ file: 'a.png', prompt: 'rain' }] }
    await app.store.saveChat(kept)
  })
  const small = JSON.stringify(await chat()).length
  for (let n = 1; n < 60; n++) await read(n)
  const view = await chat()
  assert.ok(JSON.stringify(view).length < small + 60 * 1200, `${JSON.stringify(view).length} characters for 60 chapters`)
  assert.equal(view.path.find(node => node.id === first.nodeId).media.images[0].file, 'a.png')
  // Turned back to: the chapter whole again, with its picture.
  await read(0)
  const back = (await chat()).path.at(-1)
  assert.match(back.raw, /你来了/)
  assert.equal(back.media.images[0].file, 'a.png')
})

test('putIn: a chapter goes between the ones beside it; one put in ahead waits off the path, unless one comes after it', () => {
  const chat = { nodes: { root: { id: 'root', parent: null, role: 'assistant', sel: null } } }
  const nodes = {}
  const put = (n, ahead) => { nodes[n] = putIn(chat, nodes, n, { title: String(n), text: `t${n}`, ahead }).id }
  const chain = () => {
    const out = []
    for (let node = chat.nodes.root; node; node = chat.nodes[node.sel]) if (node.chapter != null) out.push(node.chapter)
    return out
  }
  put(5)
  put(9, true)
  assert.deepEqual(chain(), [5])
  put(2)
  put(7)
  assert.deepEqual(chain().slice(0, 3), [2, 5, 7])
  assert.equal(chat.nodes[chat.nodes[nodes[9]].parent].parent, nodes[7], 'the one ahead hangs from the latest before it')
  assert.equal(Object.values(chat.nodes).length, 9)
})

test('a chat from 4.0.0 with every chapter in, one rolled back or taken out, is read on as it is', async t => {
  const { app, read, chat, chatId, call, api, settled } = await book(t, { chapters: 6 })
  for (let n = 1; n < 5; n++) await read(n)
  await app.store.withChat(chatId, async () => {
    const kept = await app.store.getChat(chatId)
    const at = n => Object.values(kept.nodes).find(node => node.chapter === n)
    at(1).cut = true
    at(3).deleted = true
    await app.store.saveChat(kept)
  })
  await read(3)
  const view = await chat()
  assert.deepEqual(chaptersIn(view), [0, 1, 2, 3])
  assert.match(view.path.at(-1).raw, /第4夜第2句/)
  // The visual novel's way of opening one is the same chapter, and has it tidied.
  await call(`${api}/open`, 'POST', { chapter: 3 })
  assert.equal((await chat()).book.at, view.book.at)
  assert.deepEqual((await settled()).chapters.map(chapter => chapter.state), ['none', 'none', 'none', 'done', 'done', 'none'])
})

test('a save of an earlier chapter loaded: that chapter is the one being read, on the bar and in the chat', async t => {
  const { call, read, chat, cardId, chatId } = await book(t, { chapters: 12 })
  const third = await read(2)
  const [save] = (await call(`/api/cards/${cardId}/saves/slot/1`, 'PUT', { chatId, nodeId: third.nodeId, line: 0 })).saves
  await read(10)
  const loaded = await call(`/api/cards/${cardId}/saves/${save.id}/load`, 'POST')
  assert.equal(loaded.chat.path.at(-1).id, third.nodeId)
  assert.equal((await call(`/api/novel-vn/${cardId}/reading`)).reading.at, 2)
  assert.equal((await chat()).book.at, third.nodeId)
  // On to the next, and the later ones are still there.
  await read(3)
  await read(10)
  assert.deepEqual(chaptersIn(await chat()), [0, 2, 3, 10])
})

test('a chapter whose title was deleted has it back when it is opened', async t => {
  const { app, read, chat, chatId } = await book(t, { chapters: 6 })
  const second = await read(1)
  await app.store.withChat(chatId, async () => {
    const kept = await app.store.getChat(chatId)
    kept.nodes[kept.nodes[second.nodeId].parent].deleted = true
    await app.store.saveChat(kept)
  })
  await read(1)
  assert.deepEqual((await chat()).path.slice(-2).map(node => node.role), ['user', 'assistant'])
})

test('a book is known as read plainly until the visual novel opens a chapter of it', async t => {
  const { call, api, read, settled } = await book(t, { chapters: 4 })
  assert.equal((await call(api)).book.plain, true)
  await call(`${api}/open`, 'POST', { chapter: 1 })
  await settled()
  assert.equal((await call(api)).book.plain, false)
  await read(2)
  assert.equal((await call(api)).book.plain, true)
})

test('a book\'s chat that cannot be read just now is not given up for a new one; one deleted is made anew', async t => {
  const { app, call, api, read, chatId } = await book(t, { chapters: 4 })
  await read(1)
  const reading = t.mock.method(app.store, 'getChat', async () => { throw Object.assign(new Error('busy'), { status: 500 }) })
  await assert.rejects(call(`${api}/open`, 'POST', { chapter: 2, reading: true }))
  reading.mock.restore()
  assert.equal((await read(2)).chatId, chatId)
  await call(`/api/chats/${chatId}`, 'DELETE')
  const anew = await read(2)
  assert.notEqual(anew.chatId, chatId)
  assert.deepEqual(chaptersIn(await call(`/api/chats/${anew.chatId}`)), [2])
})

test('the paragraph is kept for the chapter it is of; a book gone is not written back', async t => {
  const { call, api, read, cardId } = await book(t, { chapters: 5 })
  await read(2)
  await call(`${api}/spot`, 'PUT', { chapter: 2, line: 17, words: '记得第3夜第18句，沈观没说话' })
  assert.deepEqual((await call(`${api}/reading`)).reading.place, { line: 17, words: '记得第3夜第18句，沈观没说话' })
  await read(3)
  assert.equal((await call(`${api}/reading`)).reading.place, null)
  assert.equal((await read(2)).place.line, 17)
  await call(`/api/cards/${cardId}`, 'DELETE')
  await assert.rejects(call(`${api}/spot`, 'PUT', { chapter: 2, line: 1 }), { status: 404 })
  await assert.rejects(call(`${api}/reading`), { status: 404 })
})

test('搜正文: where it is said, by chapter and paragraph; a heading is not the text; what is typed is only words', async t => {
  const { call, api } = await book(t, { chapters: 30 })
  const search = async q => call(`${api}/search?q=${encodeURIComponent(q)}`)
  let found = await search('第12夜第3句')
  assert.deepEqual(found.hits.map(hit => [hit.chapter, hit.line, hit.hit]), [[11, 2, '第12夜第3句']])
  assert.ok(found.hits[0].words.startsWith('记得第12夜第3句，沈观没说话'))
  found = await search('你来了')
  assert.equal(found.hits.length, 30)
  assert.equal(found.hits[4].before, '林小雨推开门：“')
  assert.equal((await search('沈观')).more, true)
  assert.deepEqual((await search('雨夜之12')).hits, [])
  assert.deepEqual((await search('.*(')).hits, [])
  assert.deepEqual((await search('')).hits, [])
})

test('朗读 offers to tidy a chapter only where that gives voices, and says what it takes; the reader\'s answer is kept', async t => {
  const plain = await book(t, { chapters: 3 })
  assert.equal((await plain.call(`${plain.api}/aloud/1`)).offer, false, 'no voice to give anyone')
  const { call, api, read, settled, seen, chat, chatId } = await book(t, { chapters: 5, voices: true })
  await read(1)
  const offer = await call(`${api}/aloud/1`)
  assert.equal(offer.offer, true)
  assert.equal(offer.choice, 'ask')
  assert.ok(offer.estimate.input > 0 && offer.estimate.model)
  await call(api, 'PUT', { aloud: 'plain' })
  assert.deepEqual(await call(`${api}/aloud/1`), { offer: false, choice: 'plain' })
  await call(api, 'PUT', { aloud: 'cast' })
  assert.deepEqual(seen, [])
  // Words the reader changed stay as the marks come in.
  const { path: before } = await chat()
  await call(`/api/chats/${chatId}/messages/${before.at(-1).id}`, 'PUT', { text: before.at(-1).raw.replace('你来了', '你可来了') })
  await call(`${api}/mark`, 'POST', { from: 2, to: 2 })
  const view = await settled()
  assert.deepEqual(view.chapters.map(chapter => chapter.state), ['none', 'done', 'none', 'none', 'none'], 'that chapter alone')
  assert.equal(seen.length, 1)
  assert.equal((await call(`${api}/aloud/1`)).offer, false)
  assert.match((await chat()).path.at(-1).raw, /【林小雨\|微笑】“你可来了。”/)
})

// ─── In the page ─────────────────────────────────────────────────────

const shownChapter = `(document.querySelector('.stage.book-reading #transcript .msg.user .msg-body')?.textContent ?? '').trim()`
// The bar's count comes with a request of its own, after the chapter's text: waited for before the bar is read.
const chapterCount = `document.querySelector('#book-bar .book-where span').textContent`
const topLine = `(() => { const box = document.getElementById('transcript'); const top = box.getBoundingClientRect().top; return [...box.querySelectorAll('.msg.assistant .story p')].findIndex(p => p.getBoundingClientRect().bottom > top + 4) })()`

test('a book read plainly: a chapter alone on the page, turned from the bar and the keys, picked and found in 目录; the place is there again', { skip: NO_BROWSER, timeout: 120000 }, async t => {
  const { root, call, api, seen } = await book(t, { chapters: 1500 })
  const page = await openPage(`${root}/?mute`, { width: 1200, height: 800 })
  t.after(() => page.close())
  const at = title => page.until(`${shownChapter} === '${title}'`)
  const press = key => page.evaluate(`document.body.dispatchEvent(new KeyboardEvent('keydown', { key: '${key}', bubbles: true, cancelable: true }))`)
  await at('第1章 雨夜之1')
  await page.until(`${chapterCount} === '1 / 1500'`)
  assert.equal(await page.evaluate(`document.querySelector('#book-bar .book-back').disabled`), true)
  // Nothing to write in, no opening, no name over the text.
  assert.equal(await page.evaluate(`[...document.querySelectorAll('#transcript .msg')].length`), 2)
  assert.equal(await page.evaluate(`document.getElementById('input').getClientRects().length + document.getElementById('chat-model').getClientRects().length`), 0)
  await page.click('#book-bar .book-next')
  await at('第2章 雨夜之2')
  await press('ArrowRight')
  await at('第3章 雨夜之3')
  // Pressed faster than chapters open: it ends where the last press meant.
  await page.evaluate(`for (let i = 0; i < 4; i++) document.querySelector('#book-bar .book-next').click()`)
  await at('第7章 雨夜之7')
  await press('ArrowLeft')
  await at('第6章 雨夜之6')
  assert.equal(await page.evaluate(`document.getElementById('transcript').scrollTop`), 0)
  // 目录 (Ctrl+K opens it too): only the rows in sight are there, the chapter being read among them.
  await page.evaluate(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true, cancelable: true }))`)
  await page.until(`document.querySelector('.novel-vn-chapter.current')?.textContent.includes('第6章')`)
  assert.ok(await page.evaluate(`document.querySelectorAll('.novel-vn-chapter').length`) < 60)
  const find = words => page.evaluate(`{ const box = document.querySelector('.novel-find'); box.value = ${JSON.stringify(words)}; box.dispatchEvent(new Event('input')) }`)
  await find('1400')
  await page.clickWhen(`[...document.querySelectorAll('.novel-vn-open')].find(row => row.textContent.includes('第1400章'))`)
  await at('第1400章 雨夜之1400')
  assert.equal(await page.evaluate(`Boolean(document.querySelector('dialog[open]'))`), false)
  // Scrolled down the long list, the rows drawn are the ones there.
  await page.click('#book-bar .book-contents')
  await page.until(`document.querySelector('.novel-vn-chapter.current')?.textContent.includes('第1400章')`)
  await page.evaluate(`document.querySelector('.novel-vn-chapters').scrollTop = 0`)
  await page.until(`[...document.querySelectorAll('.novel-vn-title')].some(row => row.textContent === '第2章 雨夜之2')`)
  // What is said in the text: opened at that paragraph.
  await find('第900夜第30句')
  await page.clickWhen(`document.querySelector('.novel-hit .novel-vn-open')`)
  await at('第900章 雨夜之900')
  await page.until(`${topLine} === 29`)
  // Read on a little, and the page made anew: the same chapter, the same paragraph.
  // By hand (the wheel): until then the page keeps the place it was opened at.
  await page.evaluate(`document.getElementById('transcript').dispatchEvent(new WheelEvent('wheel')); document.querySelectorAll('.msg.assistant .story p')[20].scrollIntoView()`)
  let kept = null
  for (let i = 0; i < 100 && kept?.line !== 20; i++) {
    kept = (await call(`${api}/reading`)).reading.place
    await new Promise(resolve => setTimeout(resolve, 50))
  }
  assert.equal(kept.line, 20)
  await page.evaluate('window.__before = true; location.reload()')
  await page.until(`!window.__before && ${shownChapter} === '第900章 雨夜之900' && ${topLine} === 20`)
  assert.deepEqual(seen, [], 'nothing asked of a model')
})

test('the visual novel and back stay at the chapter; it is tidied only there; 朗读 asks once, then tidies the chapter first', { skip: NO_BROWSER, timeout: 120000 }, async t => {
  const { root, call, api, read, seen, settled, cardId } = await book(t, { chapters: 20, voices: true })
  await call(api, 'PUT', { ahead: 0, cg: false })
  await read(4)
  const page = await openPage(`${root}/?mute`, { width: 390, height: 800 })
  t.after(() => page.close())
  await page.cdp('Page.addScriptToEvaluateOnNewDocument', { source: `if (window === top) {
    localStorage.setItem('cicatavern.vnPrefs', JSON.stringify({ newScene: 'off', newSprite: 'off', image: false, read: false }))
    window.__voices = []
    const ask = window.fetch
    window.fetch = (url, options) => (String(url).endsWith('/api/tts') ? (__voices.push(JSON.parse(options.body)), new Promise(() => {})) : ask(url, options))
  }` })
  await page.evaluate('window.__before = true; location.reload()')
  await page.until(`!window.__before && ${shownChapter} === '第5章 雨夜之5'`)
  // 朗读: asked what to do with a chapter not tidied; put off, nothing is read.
  await page.click('#book-bar .book-listen')
  await page.until(`document.querySelector('.book-voices[open]')`)
  assert.match(await page.evaluate(`document.querySelector('.book-voices').textContent`), /本机.*reader|reader/)
  await page.evaluate(`document.querySelector('.book-voices').dispatchEvent(new Event('cancel', { cancelable: true }))`)
  assert.equal(await page.evaluate(`__voices.length`), 0)
  assert.deepEqual(seen, [])
  await page.click('#book-bar .book-listen')
  await page.click('.book-voices .btn.primary')
  await page.until(`__voices.length > 0`)
  assert.equal(seen.length, 1)
  assert.equal(await page.evaluate(`document.querySelector('#book-bar .book-listen').classList.contains('on')`), true)
  await page.click('#book-bar .book-listen')
  await page.until(`!document.querySelector('#book-bar .book-listen').classList.contains('on')`)
  // The next chapter: not asked again.
  await page.click('#book-bar .book-next')
  await page.until(`${shownChapter} === '第6章 雨夜之6'`)
  assert.equal(seen.length, 1, 'turning a chapter asks nothing')
  await page.evaluate(`__voices.length = 0`)
  await page.click('#book-bar .book-listen')
  await page.until(`__voices.length > 0`)
  assert.equal(seen.length, 2)
  await page.click('#book-bar .book-listen')
  // Into the visual novel at the seventh: there it is tidied as it opens.
  await page.click('#book-bar .book-next')
  await page.until(`${shownChapter} === '第7章 雨夜之7'`)
  // Told what it takes before anything is sent; 取消 leaves the book as it was.
  await page.click('#vn-toggle')
  await page.until(`document.querySelector('.book-voices[open]')`)
  assert.match(await page.evaluate(`document.querySelector('.book-voices').textContent`), /剩下 18 章.*token/)
  await page.clickWhen(`[...document.querySelectorAll('.book-voices[open] button')].find(one => one.textContent === '取消')`)
  await page.until(`!document.querySelector('.book-voices')`)
  assert.deepEqual([await page.evaluate(`!!document.querySelector('.stage.vn-on')`), seen.length, (await call(api)).book.vnAsked], [false, 2, false])
  await page.click('#vn-toggle')
  await page.click('.book-voices[open] .btn.primary')
  await page.until(`document.querySelector('.stage.vn-on') && document.querySelector('.vn-text')?.textContent.trim()`)
  assert.equal((await call(api)).book.vnAsked, true)
  for (let i = 0; i < 100 && seen.length < 3; i++) await new Promise(resolve => setTimeout(resolve, 50))
  assert.equal((await settled()).chapters[6].state, 'done')
  assert.equal(await page.evaluate(`document.getElementById('book-bar').getClientRects().length`), 0)
  // A chapter further on there, and back: the same one.
  await call(`${api}/open`, 'POST', { chapter: 8 })
  await settled()
  await page.evaluate(`localStorage.setItem('cicatavern.vnMode', JSON.stringify([])); window.__before = true; location.reload()`)
  await page.until(`!window.__before && ${shownChapter} === '第9章 雨夜之9'`)
  await page.until(`${chapterCount} === '9 / 20'`)
  assert.ok(cardId)
})

test('朗读 stops at the end of a chapter; asked to, it reads so many more, each tidied before it is reached; 停止 ends that', { skip: NO_BROWSER, timeout: 120000 }, async t => {
  const { root, call, api, read, seen } = await book(t, { chapters: 12, voices: true })
  await call(api, 'PUT', { cg: false })
  await read(2)
  const page = await openPage(`${root}/?mute`, { width: 1100, height: 800 })
  t.after(() => page.close())
  // Every block is there once the test lets it through (__let), and over at once: a browser plays no sound nobody pressed for.
  await page.cdp('Page.addScriptToEvaluateOnNewDocument', { source: `if (window === top) {
    window.Audio = class { play() { setTimeout(() => this.onended && this.onended(), 20); return Promise.resolve() } pause() {} }
    window.__asked = 0
    const waiting = []
    window.__let = () => { let next = waiting.shift(); while (next && next.signal.aborted) next = waiting.shift(); if (next) next.go(); return Boolean(next) }
    const ask = window.fetch
    window.fetch = (url, options) => {
      if (!String(url).endsWith('/api/tts')) return ask(url, options)
      __asked++
      return new Promise(resolve => waiting.push({ signal: options.signal, go: () => resolve(new Response(new Uint8Array(8), { headers: { 'content-type': 'audio/wav' } })) }))
    }
  }` })
  await page.evaluate('window.__before = true; location.reload()')
  const at = n => page.until(`!window.__before && ${shownChapter} === '第${n}章 雨夜之${n}' && ${chapterCount} === '${n} / 12'`)
  const more = `document.querySelector('.player-more')`
  const quiet = `document.getElementById('player').hidden && !document.querySelector('.book-listen').matches('.on, .busy')`
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
  const listen = async () => {
    await page.click('#book-bar .book-listen')
    await page.until(`!${more}.hidden`)
  }
  const choose = value => page.evaluate(`{ ${more}.value = '${value}'; ${more}.dispatchEvent(new Event('change', { bubbles: true })) }`)
  await at(3)
  await page.click('#book-bar .book-listen')
  await page.click('.book-voices .btn:not(.primary)')
  await page.until(`!${more}.hidden`)
  // Off to begin with: the chapter ends, and nothing follows.
  assert.equal(await page.evaluate(`${more}.value`), '0')
  await page.until('__let()')
  await page.until(quiet)
  await wait(400)
  await at(3)
  assert.equal(await page.evaluate('__asked'), 1)
  assert.deepEqual(seen, [], 'read as it is: nothing asked')
  // One more: the next chapter is opened and read, and that is the end of it.
  await listen()
  await choose(1)
  await page.until('__let()')
  await at(4)
  await page.until(`document.querySelector('.book-listen.on') && ${more}.value === '0'`)
  await page.until('__let()')
  await page.until(quiet)
  await wait(400)
  await at(4)
  assert.equal((await call(api)).book.at, 3)
  assert.equal(await page.evaluate('__asked'), 3)
  // Each in their own voice: the next chapter is tidied while this one is still read, and only that one.
  await call(api, 'PUT', { aloud: 'cast' })
  await listen()
  assert.equal(seen.length, 1)
  await choose('Infinity')
  for (let i = 0; i < 100 && (await call(api)).book.chapters[4].state !== 'done'; i++) await wait(50)
  assert.equal(seen.length, 2)
  await page.until('__let()')
  await at(5)
  await page.until(`document.querySelector('.book-listen.on')`)
  // Stopped: it goes no further, and the next listening starts off again.
  await page.click('#player-stop')
  await page.until(quiet)
  await wait(400)
  await at(5)
  await listen()
  assert.equal(await page.evaluate(`${more}.value`), '0')
  // The page turned by hand meanwhile: the reader is not pulled back.
  await choose(5)
  await page.click('#book-bar .book-next')
  await at(6)
  await page.click('#book-bar .book-next')
  await at(7)
  await page.until('__let()')
  await page.until(quiet)
  await wait(400)
  await at(7)
  // Turned far off, then asked to go on: the chapter after the one read is not tidied, it will not be read.
  await listen()
  await page.click('#book-bar .book-next')
  await at(8)
  await page.click('#book-bar .book-next')
  await at(9)
  const before = seen.length
  await choose(3)
  await wait(400)
  assert.equal(seen.length, before)
  // 朗读 on the chapter shown while the other is still read, which ends while this one is tidied: this one is read all the same.
  await call(api, 'PUT', { aloud: 'ask' })
  await page.click('#book-bar .book-listen')
  await page.until(`document.querySelector('.book-voices[open]')`)
  await page.until('__let()')
  await page.until(`document.getElementById('player').hidden`)
  const spoken = await page.evaluate('__asked')
  await page.click('.book-voices .btn.primary')
  await page.until(`__asked > ${spoken} && document.querySelector('.book-listen.on')`)
  assert.equal(seen.length, before + 1)
  await at(9)
})

test('读完接着读 asks about the voices as it is set, not when a chapter ends; the last chapter is the end', { skip: NO_BROWSER, timeout: 120000 }, async t => {
  const { root, call, api, read, settled, seen } = await book(t, { chapters: 4, voices: true })
  await call(api, 'PUT', { cg: false })
  // The third is tidied already, so 朗读 there asks nothing; the fourth is not.
  await call(`${api}/mark`, 'POST', { from: 3, to: 3 })
  await settled()
  await read(2)
  const page = await openPage(`${root}/?mute`, { width: 390, height: 800 })
  t.after(() => page.close())
  await page.until(`${shownChapter} === '第3章 雨夜之3'`)
  await page.until(`${chapterCount} === '3 / 4'`)
  await page.evaluate(`{ const ask = window.fetch; window.fetch = (url, options) => (String(url).endsWith('/api/tts') ? new Promise(() => {}) : ask(url, options)) }`)
  await page.click('#book-bar .book-listen')
  await page.until(`!document.querySelector('.player-more').hidden`)
  const choose = value => page.evaluate(`{ const s = document.querySelector('.player-more'); s.value = '${value}'; s.dispatchEvent(new Event('change', { bubbles: true })) }`)
  await choose(3)
  await page.until(`document.querySelector('.book-voices[open]')`)
  await page.evaluate(`document.querySelector('.book-voices').dispatchEvent(new Event('cancel', { cancelable: true }))`)
  await page.until(`document.querySelector('.player-more').value === '0'`)
  assert.equal(seen.length, 1)
  await choose(3)
  await page.click('.book-voices .btn.primary')
  for (let i = 0; i < 100 && (await call(api)).book.chapters[3].state !== 'done'; i++) await new Promise(resolve => setTimeout(resolve, 50))
  assert.equal(seen.length, 2)
  assert.equal((await call(api)).book.aloud, 'cast')
  // On the last chapter there is nothing to go on to: nothing is asked for past it.
  await page.click('#player-stop')
  await read(3)
  await page.evaluate('window.__before = true; location.reload()')
  await page.until(`!window.__before && ${shownChapter} === '第4章 雨夜之4'`)
  await page.until(`${chapterCount} === '4 / 4'`)
  assert.equal(await page.evaluate(`document.querySelector('.book-next').disabled`), true)
  assert.equal(seen.length, 2)
})

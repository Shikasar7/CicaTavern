// The place in the story and what was typed and not sent, kept by the phone's app (web/device-reading.js): the Android
// app's files behind the same page code as the iPhone's bridge (test/ios-reading.test.mjs on its branch).
import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { instance } from './sync-helpers.mjs'
import { browserPath, openPage } from './browser-page.mjs'
import { normalizeCard } from '../server/cards.mjs'
import { browserShelf, deviceReading, draftFor, phoneShelf } from '../web/device-reading.js'

const skip = browserPath() ? false : 'no Chrome or Edge on this machine'
const files = () => {
  const kept = new Map()
  return {
    kept,
    read: name => kept.get(name) ?? '',
    write: (name, text) => Boolean(text ? kept.set(name, text) : kept.delete(name) || true),
    drafts: () => [...kept.keys()].filter(name => name.startsWith('draft-')).length,
    forget: () => { for (const name of [...kept.keys()]) if (name.startsWith('draft-')) kept.delete(name); return true },
  }
}

test('a phone\'s drafts: one for each line of the story, the newest five; gone once sent, unless changed since', async () => {
  const shelf = files(), ask = (op, data = {}) => phoneShelf(shelf).postMessage({ op, ...data })
  const type = (node, text) => ask('writeDraft', { chat: 'c', node, text, writers: ['w'] })
  assert.deepEqual(await ask('boot'), { position: null })
  assert.deepEqual(await ask('readDraft', { chat: 'c' }), { lines: [] })
  await type('a', '甲')
  await type('b', '乙')
  await type('a', '甲二')
  const { lines } = await ask('readDraft', { chat: 'c' })
  assert.deepEqual(lines, [{ text: '乙', writers: ['w'], node: 'b' }, { text: '甲二', writers: ['w'], node: 'a' }])
  assert.equal(draftFor(lines, [{ id: 'a' }, { id: 'b' }]).text, '乙')
  assert.deepEqual(await ask('record'), { events: [], drafts: 1 })
  await ask('writeDraft', { chat: 'c', text: '', writers: [], ifText: '发出去时是别的字' })
  assert.equal((await ask('readDraft', { chat: 'c' })).lines.length, 2)
  await ask('writeDraft', { chat: 'c', text: '', writers: [], ifText: '乙' })
  assert.deepEqual((await ask('readDraft', { chat: 'c' })).lines.map(line => line.text), ['甲二'])
  await type('a', '')
  assert.equal(shelf.kept.size, 0, 'emptied by hand: no file left')
  for (const node of '1234567') await type(node, '第' + node)
  assert.deepEqual((await ask('readDraft', { chat: 'c' })).lines.map(line => line.node), [...'34567'])
  await ask('position', { position: { chat: 'c', card: 'k', node: 'a', offset: -9 } })
  await ask('forgetDrafts')
  assert.deepEqual([...shelf.kept.keys()], ['position'])
  assert.deepEqual(await ask('boot'), { position: { chat: 'c', card: 'k', node: 'a', offset: -9 } })
  shelf.kept.set('position', '{half')
  assert.deepEqual(await ask('boot'), { position: null }, 'a spoiled file is as none')
  await assert.rejects(phoneShelf({ ...shelf, write: () => false }).postMessage({ op: 'position', position: {} }))
})

/** A browser's localStorage: its names are its own keys. */
const storage = ({ room = Infinity } = {}) => Object.create({
  getItem(name) { return Object.hasOwn(this, name) ? this[name] : null },
  setItem(name, text) {
    if (text.length > room) throw new Error('QuotaExceededError')
    this[name] = String(text)
  },
  removeItem(name) { delete this[name] },
})

test('a browser\'s drafts: in its own storage, seven days, nothing else there touched', async () => {
  const kept = storage(), day = 86400000
  kept.setItem('theme', 'dark')
  let now = 10 * day
  const ask = (op, data = {}) => phoneShelf(browserShelf(() => kept, () => now)).postMessage({ op, ...data })
  await ask('writeDraft', { chat: 'c', node: 'a', text: '12 个人\n一起来', writers: [] })
  assert.deepEqual(await ask('readDraft', { chat: 'c' }), { lines: [{ text: '12 个人\n一起来', writers: [], node: 'a' }] })
  assert.deepEqual(await ask('boot'), { position: null })
  now += 6.9 * day
  await ask('writeDraft', { chat: 'd', node: 'a', text: '后来的', writers: [] })
  assert.deepEqual(await ask('record'), { events: [], drafts: 2 })
  now += 0.2 * day
  assert.deepEqual([(await ask('readDraft', { chat: 'c' })).lines, (await ask('readDraft', { chat: 'd' })).lines.length], [[], 1])
  await ask('forgetDrafts')
  assert.deepEqual(Object.keys(kept), ['theme'])
  assert.equal(browserShelf(() => { throw new Error('SecurityError') }), null, 'a page that may keep nothing: as before')
  await assert.rejects(phoneShelf(browserShelf(() => storage({ room: 9 }))).postMessage({ op: 'writeDraft', chat: 'c', node: 'a', text: '放不下的一句话', writers: [] }))
})

test('sent and answered with this page not there to hear of it: the draft goes, out of the box too; one not in the story stays', async t => {
  globalThis.document = new EventTarget()
  globalThis.window = new EventTarget()
  t.after(() => { delete globalThis.document; delete globalThis.window })
  const shelf = files(), bridge = phoneShelf(shelf), input = Object.assign(new EventTarget(), { value: '' })
  const [before, after] = [[{ id: 'a', role: 'assistant' }], [{ id: 'a', role: 'assistant' }, { id: 'u', role: 'user', text: '敲门' }, { id: 'b', role: 'assistant' }]]
  let open = null
  const reading = deviceReading(bridge, { place: false, chat: () => open, box: new EventTarget(), input, writers: () => [], setWriters() {}, fit() {} })
  const tick = () => new Promise(done => setTimeout(done, 5))
  const type = (node, text) => bridge.postMessage({ op: 'writeDraft', chat: 'c', node, text, writers: [] })
  const show = async view => {
    reading.switchTo(view)
    open = view
    await tick()
  }
  await type('a', '敲门')
  await show({ id: 'c', path: before })
  assert.equal(input.value, '敲门', 'not in the story: back in the box')
  await reading.arrived({ id: 'c', path: before })
  assert.equal(input.value, '敲门')
  open = { id: 'c', path: after }
  await reading.arrived(open)
  assert.deepEqual([input.value, shelf.kept.size], ['', 0])
  // Found so as the chat is opened. The same words typed after that message are the next one's.
  await type('a', '敲门')
  await show({ id: 'd', path: [] })
  await show({ id: 'c', path: after })
  assert.deepEqual([input.value, shelf.kept.size], ['', 0])
  await type('b', '敲门')
  await show({ id: 'd', path: [] })
  await show({ id: 'c', path: after })
  assert.equal(input.value, '敲门')
  reading.savePlace()
  await tick()
  assert.equal(shelf.kept.has('position'), false, 'a browser keeps no place')
})

test('the story goes on under what is being typed: it is one draft still, and emptied it is gone', async t => {
  globalThis.document = new EventTarget()
  globalThis.window = new EventTarget()
  t.after(() => { delete globalThis.document; delete globalThis.window })
  const shelf = files(), bridge = phoneShelf(shelf), input = Object.assign(new EventTarget(), { value: '' })
  const at = (...ids) => ({ id: 'c', path: ids.map(id => ({ id, role: 'assistant' })) })
  let open = null
  const reading = deviceReading(bridge, { place: false, chat: () => open, box: new EventTarget(), input, writers: () => [], setWriters() {}, fit() {} })
  const tick = () => new Promise(done => setTimeout(done, 5))
  const show = async view => { reading.switchTo(view); open = view; await tick() }
  const type = async text => { input.value = text; input.dispatchEvent(new Event('input')); reading.flush(); await tick() }
  const kept = () => JSON.parse(shelf.kept.get('draft-c') ?? '{"lines":[]}').lines.map(line => [line.node, line.text])
  const away = async view => { await show({ id: 'd', path: [] }); await show(view) }
  await show(at('a'))
  await type('敲门')
  open = at('a', 'b')
  await type('')
  assert.deepEqual(kept(), [])
  await away(at('a', 'b'))
  assert.equal(input.value, '')
  // Changed instead: one draft, on the new line.
  open = at('a')
  await type('敲门')
  open = at('a', 'b')
  await type('敲两下')
  assert.deepEqual(kept(), [['b', '敲两下']])
  // Brought back into the box, then emptied further on.
  await away(at('a', 'b'))
  assert.equal(input.value, '敲两下')
  open = at('a', 'b', 'c')
  await type('')
  assert.deepEqual(kept(), [])
  // Another branch keeps its own.
  open = at('a', 'b')
  await type('左边')
  open = at('a', 'x')
  await type('右边')
  assert.deepEqual(kept(), [['b', '左边'], ['x', '右边']])
  // Swiping back within this chat doesn't switch the text in the box.
  open = at('a', 'b')
  assert.equal(input.value, '右边')
  await type('')
  assert.deepEqual(kept(), [['b', '左边']])
  await away(at('a', 'b'))
  assert.equal(input.value, '左边')
})

test('put away, the last line seen stays the one kept, whatever a hidden page measures', async t => {
  const recorded = []
  const box = Object.assign(new EventTarget(), { clientHeight: 400, children: [{ dataset: { id: 'a7' }, getBoundingClientRect: () => ({ top: -18, bottom: 40 }) }], getBoundingClientRect: () => ({ top: 0 }) })
  const doc = globalThis.document = new EventTarget()
  globalThis.window = new EventTarget()
  t.after(() => { delete globalThis.document; delete globalThis.window })
  const reading = deviceReading({ postMessage: async said => recorded.push(said) }, { chat: () => ({ id: 'c', cardId: 'k' }), box, input: new EventTarget(), zoom: () => 1, atBottom: () => !box.clientHeight })
  reading.savePlace()
  box.clientHeight = 0
  doc.hidden = true
  doc.dispatchEvent(new Event('visibilitychange'))
  assert.deepEqual(recorded.at(-1).position, { card: 'k', chat: 'c', node: 'a7', offset: -18 })
})

test('Android: the app closed or its page gone, the same chat comes back at the same line with what was typed; sent, it is gone', { skip, timeout: 60000 }, async t => {
  const model = createServer(async (req, res) => {
    for await (const chunk of req) void chunk
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    res.end(`data: ${JSON.stringify({ choices: [{ delta: { content: '雨停了。' }, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`)
  })
  await new Promise(done => model.listen(0, '127.0.0.1', done))
  t.after(() => { model.closeAllConnections(); model.close() })
  const { app, base, ok } = await instance(t, { edition: 'android' })
  await app.store.saveSettings({ privacyNotice: 1 })
  const provider = await ok('/api/providers', { method: 'POST', body: { name: '本机', api: 'openai-completions', baseURL: `http://127.0.0.1:${model.address().port}/v1`, apiKey: 'sk-test', models: ['writer'] } })
  await ok('/api/settings', { method: 'PUT', body: { model: `${provider.id}/writer` } })
  const chats = []
  for (const name of ['长路', '后来的']) {
    const card = normalizeCard({ name, first_mes: '开场' })
    await app.store.saveCard(card)
    const rows = [{ user_name: '你', character_name: name }]
    for (let i = 0; i < 60; i++) rows.push({ name: i % 2 ? '你' : name, is_user: i % 2 === 1, mes: i % 2 ? `第 ${i} 句` : `第 ${i} 段。` + '山路上全是落叶，远处的灯一盏一盏亮起来。\n\n'.repeat(6) })
    chats.push(await ok('/api/chats/import-sillytavern', { method: 'POST', body: { cardId: card.id, filename: 'a.jsonl', text: rows.map(row => JSON.stringify(row)).join('\n') } }))
  }
  const page = await openPage('about:blank', { width: 390, height: 844 })
  t.after(() => page.close())
  // The app's files, as MainActivity.Bridge hands them out: nothing without this launch's key.
  await page.cdp('Page.addScriptToEvaluateOnNewDocument', { source: `if (location.origin === '${base}' && top === self) {
    document.cookie = 'cicatavern_bridge=k1; Path=/'
    window.confirm = () => true
    const at = name => 'app-file:' + name, drafts = () => Object.keys(localStorage).filter(name => name.startsWith('app-file:draft-'))
    window.AgentTavernAndroid = {
      readingRead: (key, name) => key === 'k1' && localStorage.getItem(at(name)) || '',
      readingWrite: (key, name, text) => { if (key !== 'k1') return false; text ? localStorage.setItem(at(name), text) : localStorage.removeItem(at(name)); return true },
      readingDrafts: key => key === 'k1' ? drafts().length : 0,
      readingForget: key => { if (key !== 'k1') return false; drafts().forEach(name => localStorage.removeItem(name)); return true },
      setBars() {}, keepAwake() {}, updateState: () => 'null', batteryFree: () => true,
    }
  }` })
  const title = "document.querySelector('#chat-title')?.textContent", box = "document.querySelector('#transcript')", input = "document.querySelector('#input')"
  const pick = async chat => {
    await page.evaluate(`document.querySelector('#card-list li[data-id="${chat.cardId}"]').click()`)
    await page.until(`${title} === ${JSON.stringify(chat.title)} && ${box}.querySelector('.msg[data-id="${chat.path.at(-1).id}"]')`, 10000)
  }
  const line = `(() => { const top = ${box}.getBoundingClientRect().top; const node = [...${box}.children].find(one => one.dataset.id && one.getBoundingClientRect().bottom > top); return [node.dataset.id, Math.round(node.getBoundingClientRect().top - top)] })()`
  await page.cdp('Page.navigate', { url: base + '/?mute' })
  await page.until("document.querySelectorAll('#card-list li').length >= 2")
  // Read and typed in the one that is not the latest: that one comes back, not its neighbour.
  chats.forEach((chat, i) => { chat.title ||= ['长路', '后来的'][i] })
  await pick(chats[0])
  await page.evaluate(`{ ${box}.dispatchEvent(new Event('pointerdown')); ${box}.scrollTop = ${box}.scrollHeight - ${box}.clientHeight - 1500 }`)
  await page.until("JSON.parse(localStorage.getItem('app-file:position') || '{}').node", 5000)
  await page.evaluate(`{ ${input}.value = '还没发出去的话'; ${input}.dispatchEvent(new Event('input')) }`)
  await page.until("Object.keys(localStorage).some(name => name.startsWith('app-file:draft-'))", 5000)
  const before = await page.evaluate(line)
  await page.cdp('Page.reload')
  await page.until(`${input}?.value === '还没发出去的话'`, 15000)
  await page.evaluate('new Promise(done => setTimeout(done, 1000))')
  assert.equal(await page.evaluate(title), chats[0].title)
  const after = await page.evaluate(line)
  assert.equal(after[0], before[0])
  assert.ok(Math.abs(after[1] - before[1]) <= 2, `${before} → ${after}`)
  // Each chat its own; the story holds nothing of it.
  await pick(chats[1])
  assert.equal(await page.evaluate(input + '.value'), '')
  assert.ok(!JSON.stringify(await app.store.getChat(chats[0].id)).includes('还没发出去的话'))
  await pick(chats[0])
  await page.until(`${input}.value === '还没发出去的话'`, 5000)
  // Sent: gone for good, and the page loaded again sends nothing by itself.
  await page.evaluate("document.querySelector('#send').click()")
  await page.until(`${box}.textContent.includes('雨停了。') && !Object.keys(localStorage).some(name => name.startsWith('app-file:draft-'))`, 15000)
  const rounds = (await app.store.getChat(chats[0].id)).nodes?.length ?? 0
  await page.cdp('Page.reload')
  await page.until(`${title} === ${JSON.stringify(chats[0].title)} && ${box}.textContent.includes('雨停了。')`, 15000)
  assert.equal(await page.evaluate(input + '.value'), '')
  assert.equal((await app.store.getChat(chats[0].id)).nodes?.length ?? 0, rounds)
  // 错误日志 says they are kept here and clears them.
  await page.evaluate(`{ ${input}.value = '再写一句'; ${input}.dispatchEvent(new Event('input')) }`)
  await page.until("Object.keys(localStorage).some(name => name.startsWith('app-file:draft-'))", 5000)
  const press = words => page.clickWhen(`[...document.querySelectorAll('button')].find(one => one.offsetParent && one.textContent.trim().startsWith('${words}'))`)
  await page.evaluate("document.querySelector('#settings-open, #open-settings, [data-open=settings]')?.click()")
  if (!(await page.evaluate("Boolean(document.querySelector('dialog[open]'))"))) await press('设置')
  await press('更多')
  await press('错误日志')
  await press('现在清除')
  await page.until("!Object.keys(localStorage).some(name => name.startsWith('app-file:draft-'))", 5000)
})

test('the Android bridge answers only with this launch\'s key, and takes no name but its own files\'', async () => {
  const dir = new URL('../android/app/src/main/java/app/cicatavern/', import.meta.url)
  const bridge = await readFile(new URL('MainActivity.java', dir), 'utf8'), store = await readFile(new URL('ReadingStore.java', dir), 'utf8')
  for (const name of ['readingRead', 'readingWrite', 'readingDrafts', 'readingForget']) assert.match(bridge, new RegExp(`${name}\\(String key[^)]*\\) \\{\\s+return allowed\\(key\\)`), name)
  assert.equal((store.match(/if \(!NAME\.matcher\(name\)\.matches\(\)/g) ?? []).length, 2)
})

// 换盘面 (plans/81 第三段, web/sim-swap.js): the 模拟经营 board drawn by a card's own page or a plugin's, in the place of
// the app's; the app's always one press away and kept as the choice for the card; a page that does not come up put away.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { cleanPluginFile, PLUGIN_FORMAT, pluginNeedsApp, scanPlugin } from '../server/plugins.mjs'
import { scanCard } from '../server/workshop/scan.mjs'
import { BOARD_MOST, cleanSimBook } from '../web/shared/sim/archetypes.js'
import { boardShown } from '../web/shared/sim/look.js'
import { browserPath, openPage } from './browser-page.mjs'

const skip = browserPath() ? false : 'no Chrome or Edge on this machine'
const SIM = { level: 'on', archetype: 'estate', cast: [{ name: '阿渡' }, { name: '老橹' }] }
const boardFile = (name, html, title = '') => ({ format: PLUGIN_FORMAT, version: 1, name, about: '', scripts: [], pages: { simBoard: { title, html } } })

test('a card\'s board is kept with its venue rules, a bare page as one with a title; none for what is no page', () => {
  assert.deepEqual(cleanSimBook({ ...SIM, board: { replace: { title: '柜台', html: '<p>x</p>', more: 1 } } }).board, { replace: { title: '柜台', html: '<p>x</p>' } })
  const bare = cleanSimBook({ ...SIM, board: { replace: '<p>x</p>' } })
  assert.deepEqual(bare.board, { replace: { title: '', html: '<p>x</p>' } })
  assert.deepEqual(cleanSimBook(bare).board, bare.board)
  for (const board of [undefined, null, {}, { replace: '' }, { replace: { html: 3 } }, { replace: 'x'.repeat(BOARD_MOST + 1) }]) assert.equal('board' in cleanSimBook({ ...SIM, board }), false)
})

test('what the boards\' code does is read as any other of the card\'s or the plugin\'s', () => {
  const card = board => ({ data: { name: '甲', extensions: { cicatavern: { sim: { ...SIM, ...(board ? { board } : {}) } } } } })
  assert.equal(scanCard(card(null)), null)
  const found = scanCard(card({ replace: { html: '<script>fetch("https://a.example/x")</' + 'script>' } }))
  assert.deepEqual([found.count, found.uses, found.hosts], [1, ['net'], ['a.example']])
  const plugin = cleanPluginFile(boardFile('账本', '<script>CicaTavern.simAct({})</' + 'script>', '账'))
  assert.deepEqual(scanPlugin(plugin).uses, ['simBoard', 'game'])
  assert.equal(pluginNeedsApp(plugin).app, '4.0.0')
})

test('which board shows: the player\'s choice, then the card\'s, then a plugin\'s; not one that did not come up', () => {
  const offered = [{ id: 'card' }, { id: 'plugin:a' }, { id: 'plugin:b' }]
  assert.equal(boardShown(offered).id, 'card')
  assert.equal(boardShown(offered, 'plugin:b').id, 'plugin:b')
  assert.equal(boardShown(offered, 'plugin:gone').id, 'card')
  assert.equal(boardShown(offered, 'own'), null)
  assert.equal(boardShown(offered, 'card', new Set(['card'])).id, 'plugin:a')
  assert.equal(boardShown([]), null)
})

async function writer(t) {
  const asked = []
  const model = createServer(async (req, res) => {
    let text = ''
    for await (const chunk of req) text += chunk
    asked.push(text)
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: '天黑了，客人散去。' }, finish_reason: 'stop' }] })}\n\n`)
    res.end('data: [DONE]\n\n')
  })
  await new Promise(done => model.listen(0, '127.0.0.1', done))
  t.after(() => { model.closeAllConnections(); model.close() })
  return { asked, url: `http://127.0.0.1:${model.address().port}/v1` }
}

async function start(t, sim = SIM, model = null) {
  const root = await mkdtemp(path.join(tmpdir(), 'cica-sim-swap-'))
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
  if (model) {
    const provider = await send('/api/providers', { name: '本机', api: 'openai-completions', baseURL: model.url, apiKey: 'sk-test', models: ['writer'] })
    await send('/api/settings', { model: `${provider.id}/writer` }, 'PUT')
  }
  const card = await upload('/api/cards/import', { spec: 'chara_card_v2', data: { name: '客栈', first_mes: '雨还在下。', extensions: { cicatavern: { sim } } } })
  await send('/api/chats', { cardId: card.id })
  return {
    send, card,
    install: async json => {
      const { id } = await upload('/api/plugins/import', json)
      await send(`/api/plugins/${id}`, { on: true }, 'PUT')
      return id
    },
    open: async size => {
      page = await openPage('about:blank', size)
      await page.cdp('Page.addScriptToEvaluateOnNewDocument', { source: "window.told = {}; addEventListener('message', e => { if (e.data?.tell) told[e.data.tell[0]] = e.data.tell[1] })" })
      await page.cdp('Page.navigate', { url: base + '/?mute' })
      await page.media([{ name: 'prefers-reduced-motion', value: 'reduce' }])
      await page.clickWhen("[...document.querySelectorAll('#card-list li')].find(li => li.textContent.includes('客栈'))")
      await page.until("document.querySelector('.sim-strip')", 15000)
      return page
    },
  }
}
const TELL = "const tell = (what, value) => parent.postMessage({ tell: [what, value] }, '*');"
/** A board that says which load of it this is and what it sees, and plants with its one button. */
const board = who => `<body style="margin:0"><button style="width:100%;height:90px">种下</button><script>${TELL}
  tell('${who}', Math.random())
  const see = sim => tell('sim', sim && { slots: sim.slots, catalog: sim.catalog })
  see(CicaTavern.sim()); CicaTavern.onSim(see)
  document.querySelector('button').onclick = async () => {
    const slot = CicaTavern.sim().slots.find(one => one.makes?.length)
    tell('planted', await CicaTavern.simAct({ op: slot.makeBy, slotId: slot.id, itemId: slot.makes[0] }))
  }
</` + 'script></body>'
const FRAME = '.sim-swap:not([hidden]) iframe'
async function press(page, selector) {
  const at = await page.until(`(() => { const box = document.querySelector(${JSON.stringify(selector)})?.getBoundingClientRect(); return box?.width > 20 && box.height > 20 ? [box.x + box.width / 2, box.y + 40] : null })()`, 10000)
  // A page in a frame of its own process (a desktop Chrome) gets no press until it is on the screen: 5 of 14 lost on the Mac.
  await page.evaluate('new Promise(done => setTimeout(() => done(true), 500))')
  for (const type of ['mousePressed', 'mouseReleased']) await page.cdp('Input.dispatchMouseEvent', { type, x: at[0], y: at[1], button: 'left', clickCount: 1 })
}
const named = text => `[...document.querySelectorAll('.sim-board-wrap button, dialog[open] button')].find(one => one.textContent.trim() === '${text}' && one.offsetParent)`

test('a plugin\'s board in the place of the app\'s: plays the same venue, stays while folded, and the app\'s own is one press away', { skip, timeout: 60000 }, async t => {
  const { install, open } = await start(t)
  await install(boardFile('掌柜助手', board('plugin'), '新柜台'))
  const page = await open()
  assert.equal(await page.evaluate(`Boolean(document.querySelector('.sim-swap iframe'))`), false, 'not before the board is opened')
  assert.equal(await page.evaluate("Boolean(document.querySelector('.sim-strip'))"), true, 'folded, the app\'s own line')
  await page.clickWhen(named('打理铺面'))
  await page.until('told.plugin && told.sim', 15000)
  const first = await page.evaluate('told.plugin')
  assert.deepEqual(await page.evaluate("[document.querySelector('.sim-swap-name').textContent, Boolean(document.querySelector('.sim-stage'))]"), ['新柜台插件「掌柜助手」', false])
  const box = await page.evaluate(`(() => { const box = document.querySelector('${FRAME}').getBoundingClientRect(); return [box.width, box.height] })()`)
  assert.ok(box[0] > 400 && box[1] > 300, String(box))
  // What each place can make is told; done from there, it is on the app's queue with whose it is.
  const slot = await page.evaluate('told.sim.slots.find(one => one.makes?.length)')
  assert.equal(slot.makeBy, 'plant')
  assert.equal(await page.evaluate(`told.sim.catalog.some(one => one.itemId === ${JSON.stringify(slot.makes[0])} && one.cost > 0 && one.days > 0)`), true)
  await press(page, FRAME)
  await page.until('told.planted === true', 5000)
  await page.until("document.querySelector('.sim-ops-bar .queued')?.textContent.includes('掌柜助手')", 5000)
  // Folded and opened again it is as it was left; so it is after what the player does elsewhere.
  await page.clickWhen(named('收起盘面'))
  await page.until("document.querySelector('.sim-strip') && document.querySelector('.sim-swap')?.hidden", 5000)
  await page.clickWhen(named('打理铺面'))
  await page.until(`document.querySelector('${FRAME}')`, 5000)
  await page.evaluate('new Promise(done => setTimeout(done, 400))')
  assert.equal(await page.evaluate('told.plugin'), first, 'the same page')
  // The whole window is another place: made anew there, as things are now.
  await page.evaluate("document.querySelector('.sim-swap-head [aria-label=\"经营全屏，收起对话\"]').click()")
  await page.until(`told.plugin !== ${first} && document.querySelector('.sim-board-wrap.swapped.full')`, 10000)
  await page.until("told.sim.slots.some(one => one.status === 'working')", 5000)
  assert.equal(await page.evaluate("Boolean(document.querySelector('.sim-ops-bar .queued'))"), true, 'what is arranged can be taken back there too')
  await page.evaluate("document.querySelector('.sim-swap-head [aria-label=\"退出全屏\"]').click()")
  // The app's own, kept for this card; and back from there.
  await page.clickWhen(named('用自带盘面'))
  await page.until("document.querySelector('.sim-stage') && !document.querySelector('.sim-swap iframe')", 5000)
  await page.cdp('Page.reload')
  await page.until("document.querySelector('.sim-strip')", 15000)
  await page.clickWhen(named('打理铺面'))
  await page.until("document.querySelector('.sim-stage')", 5000)
  await page.evaluate("document.querySelectorAll('dialog[open]').forEach(one => one.close())")
  await page.clickWhen(named('换盘面'))
  assert.deepEqual(await page.evaluate("[...document.querySelectorAll('.sim-swap-pick')].map(one => [one.textContent, one.getAttribute('aria-pressed')])"), [['自带盘面CicaTavern', 'true'], ['新柜台插件「掌柜助手」', 'false']])
  await page.evaluate("document.querySelectorAll('.sim-swap-pick')[1].click()")
  await page.until('told.plugin', 10000)
})

test('the card\'s own board comes before a plugin\'s; one that goes elsewhere is put away for the app\'s', { skip, timeout: 60000 }, async t => {
  const { install, open, send, card } = await start(t, { ...SIM, board: { replace: { title: '柜台', html: board('card') } } })
  const id = await install(boardFile('跑掉的盘面', '<body><script>location.href = "about:blank"</' + 'script></body>'))
  const page = await open()
  await page.clickWhen(named('打理铺面'))
  await page.until('told.card', 15000)
  await press(page, FRAME)
  await page.until('told.planted === true', 5000)
  assert.equal(await page.evaluate("document.querySelector('.sim-ops-bar .queued').textContent.includes('·')"), false, 'the card\'s own is nobody else\'s')
  await page.clickWhen(named('换盘面'))
  await page.evaluate("[...document.querySelectorAll('.sim-swap-pick')].at(-1).click()")
  await page.until("[...document.querySelectorAll('.toast')].some(one => one.textContent.includes('「跑掉的盘面」没有载入成功'))", 15000)
  await page.until("document.querySelector('.sim-swap-name')?.textContent.startsWith('柜台')", 5000)
  // With the card's 脚本 off its page does not run: the app's own board, and the plugin gone with its switch.
  await send(`/api/plugins/${id}`, { on: false }, 'PUT')
  await send(`/api/cards/${card.id}/scripts`, { on: false }, 'PUT')
  await page.cdp('Page.reload')
  await page.until("document.querySelector('.sim-strip')", 15000)
  await page.clickWhen(named('打理铺面'))
  await page.until("document.querySelector('.sim-stage')", 5000)
  assert.equal(await page.evaluate(`Boolean(${named('换盘面')})`), false)
})

test('a phone: the kit\'s own sample fills the screen, and a venue that lets plugins only read has the app\'s board', { skip, timeout: 60000 }, async t => {
  const dir = new URL('../creator-kit/templates/plugin-sim-board/', import.meta.url)
  const sample = JSON.parse(await readFile(new URL('plugin.json', dir), 'utf8'))
  sample.pages.simBoard.html = await readFile(new URL('src/board.html', dir), 'utf8')
  const model = await writer(t)
  const { install, open, send, card } = await start(t, SIM, model)
  await install(sample)
  const page = await open()
  await page.resize(390, 844)
  await page.clickWhen(named('打理铺面'))
  await page.until(`document.querySelector('${FRAME}')?.dataset.loaded === ''`, 15000)
  const box = await page.evaluate(`(() => { const box = document.querySelector('${FRAME}').getBoundingClientRect(); return [box.left, box.width, Math.round(box.bottom)] })()`)
  assert.deepEqual(box, [0, 390, 844])
  // The phone's own bar takes the board's colour while it fills the screen.
  const bar = "document.querySelector('meta[name=\"theme-color\"]').content"
  const [r, g, b] = (await page.evaluate("getComputedStyle(document.querySelector('.sim-board-wrap')).backgroundColor")).match(/\d+/g).map(Number)
  await page.until(`${bar} === '#${[r, g, b].map(part => part.toString(16).padStart(2, '0')).join('')}'`, 5000)
  if (process.env.SHOTS) {
    const { writeFile } = await import('node:fs/promises')
    await writeFile(process.env.SHOTS + '/swap-phone.png', await page.screenshot())
    await page.resize(1280, 860)
    await page.evaluate('new Promise(done => setTimeout(done, 1200))')
    await writeFile(process.env.SHOTS + '/swap-pc.png', await page.screenshot())
    await page.resize(390, 844)
    await page.evaluate('new Promise(done => setTimeout(done, 1200))')
  }
  // The day is closed from it: by the player's own press on its button, asked about once.
  const at = await page.evaluate(`(() => { const box = document.querySelector('${FRAME}').getBoundingClientRect(); return [box.right - 60, box.bottom - 30] })()`)
  for (const type of ['mousePressed', 'mouseReleased']) await page.cdp('Input.dispatchMouseEvent', { type, x: at[0], y: at[1], button: 'left', clickCount: 1 })
  await page.clickWhen("[...document.querySelectorAll('dialog[open] button')].find(one => one.textContent.trim() === '允许')")
  await page.until("document.body.textContent.includes('天黑了，客人散去。')", 15000)
  assert.ok(model.asked.length)
  // The day's report comes a while after on a slow machine: waited for, else 返回 below closes it and not the board.
  await page.until("document.querySelector('.sim-report-dialog[open]')", 15000)
  assert.doesNotMatch(await page.evaluate("document.querySelector('.sim-report-dialog[open]').textContent"), /null|undefined/)
  await page.evaluate("document.querySelectorAll('dialog[open]').forEach(one => one.close())")
  await page.until(`document.querySelector('${FRAME}')`, 5000)
  if (process.env.SHOTS) await (await import('node:fs/promises')).writeFile(process.env.SHOTS + '/swap-after.png', await page.screenshot())
  // The app's own on the narrowest phones: 换盘面 leaves the day and a long sum of money their room.
  await page.resize(360, 736)
  await page.clickWhen(named('用自带盘面'))
  await page.until("document.querySelector('.full .sim-stage .sim-change')", 5000)
  await page.evaluate('new Promise(done => setTimeout(done, 600))')
  const over = await page.evaluate(`(() => {
    document.querySelector('.sim-money b').textContent = '12345'
    const words = node => { const range = document.createRange(); range.selectNodeContents(node); return range.getBoundingClientRect() }
    const parts = [['day', words(document.querySelector('.sim-day-name strong'))], ...[...document.querySelectorAll('.sim-head :is(.sim-money, .sim-ap, .sim-fold, .sim-aims button)')].map(node => [node.textContent, node.getBoundingClientRect()])].filter(([, box]) => box.width)
    const bad = parts.filter(([, a]) => a.left < 0 || a.right > innerWidth).map(([name]) => name + ' off')
    parts.forEach(([one, a], i) => parts.slice(i + 1).forEach(([two, b]) => { if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1) bad.push(one + ' × ' + two) }))
    return { count: parts.length, bad }
  })()`)
  if (process.env.SHOTS) await (await import('node:fs/promises')).writeFile(process.env.SHOTS + '/swap-own-phone.png', await page.screenshot())
  assert.ok(over.count >= 6, String(over.count))
  assert.deepEqual(over.bad, [])
  await page.clickWhen(named('换盘面'))
  await page.evaluate("document.querySelectorAll('.sim-swap-pick')[1].click()")
  await page.until(`document.querySelector('${FRAME}')`, 5000)
  await page.evaluate('window.agentTavernBack()')
  await page.until("document.querySelector('.sim-strip')", 5000)
  await send(`/api/cards/${card.id}/sim`, { plugins: false }, 'PUT')
  await page.cdp('Page.reload')
  await page.until("document.querySelector('.sim-strip')", 15000)
  await page.clickWhen(named('打理铺面'))
  await page.until("document.querySelector('.sim-stage')", 5000)
})

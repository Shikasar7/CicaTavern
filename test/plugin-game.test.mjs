// Plugins on a card's game and venue (plans/81): read by any, acted on by one that declares `game`, each operation queued
// with whose it is; what cannot be taken back only on the player's own press, asked about once; a card that lets plugins
// only read; and the same from an overlay.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { cleanPluginFile, PLUGIN_FORMAT, pluginNeedsApp, scanPlugin } from '../server/plugins.mjs'
import { sparRefused } from '../web/shared/game/encounter.js'
import { cleanRulebook } from '../web/shared/game/sheet.js'
import { cleanSimBook } from '../web/shared/sim/archetypes.js'
import { resolveSimBook, simStateOf } from '../web/shared/sim/engine.js'
import { cleanEntry, decideEntry, entryDecision } from '../web/shared/frame-permissions.js'
import { browserPath, openPage } from './browser-page.mjs'

const skip = browserPath() ? false : 'no Chrome or Edge on this machine'
const GAME = {
  level: 'full', start: { skills: ['破风剑'] }, skills: { 破风剑: 'strike' }, foes: { 白缨: { looks: '', moves: [] } },
  bindings: { life: '主角.生命', heroes: '群像.成员', hero: '群像.当前' },
}
const SIM = { level: 'on', archetype: 'estate', cast: [{ name: '阿渡' }, { name: '老橹' }] }
const VARS = { 主角: { 生命: 90 }, 群像: { 当前: '林青', 成员: { 苏晚: { 生命: 70 } } } }
const file = (name, { script, pages = {} } = {}) => ({
  format: PLUGIN_FORMAT, version: 1, name, about: '',
  scripts: script ? [{ type: 'script', enabled: true, name: '主程序', id: 's', content: script, info: '', button: { enabled: true, buttons: [] }, data: {} }] : [],
  pages: Object.fromEntries(Object.entries(pages).map(([which, html]) => [which, { title: which, html }])),
})
const TELL = "const tell = (name, value) => parent.postMessage({ tell: [name, value] }, '*');"
const uses = script => scanPlugin(cleanPluginFile(file('甲', { script }))).uses

test('what a plugin declares: nothing to read, game to act, and send too for a 切磋 of the story', () => {
  assert.deepEqual(uses('CicaTavern.sheet(); CicaTavern.onSheet(f); CicaTavern.sim(); CicaTavern.onSim(f)'), [])
  for (const name of ['simAct', 'switchHero', 'openSlab']) assert.deepEqual(uses(`CicaTavern.${name}(x)`), ['game'], name)
  assert.deepEqual(uses("CicaTavern.spar('白缨')").sort(), ['game', 'send'])
  assert.deepEqual(uses("CicaTavern?.spar?.('白缨', { tier: 'boss' })").sort(), ['game', 'send'])
  assert.deepEqual(uses("CicaTavern.spar('白缨', { practice: true })"), ['game'])
  assert.equal(pluginNeedsApp(cleanPluginFile(file('甲', { script: 'CicaTavern.simAct(x)' }))).app, '4.0.0')
  const overlay = code => pluginNeedsApp(cleanPluginFile(file('乙', { pages: { overlay: `<script>${code}</` + 'script>' } }))).app
  assert.equal(overlay('CicaTavern.sim()'), '4.0.0', 'an overlay has had none of it before')
})

test('plugins: false is kept in either rulebook, and keeps a plugin from a 切磋', () => {
  assert.equal(cleanRulebook({ ...GAME, plugins: false }).plugins, false)
  assert.equal(cleanSimBook({ ...SIM, plugins: false }).plugins, false)
  assert.equal('plugins' in cleanRulebook({ ...GAME, plugins: true }), false)
  assert.equal('plugins' in cleanSimBook(SIM), false)
  const closed = cleanRulebook({ ...GAME, plugins: false })
  assert.equal(sparRefused(closed, '白缨', { plugin: true }), 'closed')
  assert.equal(sparRefused(closed, '白缨'), '')
  assert.equal(sparRefused(cleanRulebook(GAME), '白缨', { plugin: true }), '')
})

test('the word given for what cannot be taken back is kept per card', () => {
  const kept = decideEntry(decideEntry({ send: 'allow' }, 'play', 'allow', 'card-1'), 'play', 'deny', 'card-2')
  assert.deepEqual(cleanEntry(kept), { send: 'allow', play: { 'card-1': 'allow', 'card-2': 'deny' } })
  assert.equal(entryDecision(kept, 'play', 'card-1'), 'allow')
  assert.equal(entryDecision(kept, 'play', 'card-3'), undefined)
  assert.deepEqual(decideEntry(decideEntry(kept, 'play', null, 'card-1'), 'play', null, 'card-2'), { send: 'allow' })
})

/** A model that answers every turn the same. */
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

async function start(t, { game = GAME, sim = SIM, firstMes = '雨还在下。', model = null } = {}) {
  const root = await mkdtemp(path.join(tmpdir(), 'cica-plugin-game-'))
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
  const card = await upload('/api/cards/import', { spec: 'chara_card_v2', data: {
    name: '客栈', first_mes: firstMes, extensions: { cicatavern: { game, sim } },
    character_book: { entries: [{ keys: [], content: JSON.stringify(VARS), comment: '[initvar]', enabled: false, insertion_order: 1, extensions: {} }] },
  } })
  const { id: chatId } = await send('/api/chats', { cardId: card.id })
  return {
    chatId,
    app, card, base,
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
      await page.until("[...document.querySelectorAll('#card-list li')].some(li => li.textContent.includes('客栈'))", 15000)
      await page.evaluate("[...document.querySelectorAll('#card-list li')].find(li => li.textContent.includes('客栈')).click()")
      return page
    },
  }
}
// Everything it may do, from its script; what each comes to is told.
const ACTS = `${TELL}
  (async () => {
    for (let i = 0; i < 100 && !(CicaTavern.sheet() && CicaTavern.sim()); i++) await new Promise(done => setTimeout(done, 100))
    CicaTavern.onSheet(sheet => tell('heard', sheet.hero))
    CicaTavern.onSim(sim => tell('heardSim', Boolean(sim)))
    tell('hero', CicaTavern.sheet().hero); tell('day', CicaTavern.sim().day)
    tell('nobody', await CicaTavern.switchHero('没有这个人'))
    tell('switched', await CicaTavern.switchHero('苏晚'))
    tell('note', await CicaTavern.simAct({ op: 'note', text: '记得进货', by: '冒名' }))
    tell('closing', await CicaTavern.simAct({ op: 'open_day' }))
    tell('slab', await CicaTavern.openSlab())
    tell('spar', await CicaTavern.spar('白缨', { practice: true }))
    tell('done', true)
  })()`

test('a plugin\'s script reads the game and the venue, and queues what can be taken back, under its name', { skip, timeout: 90000 }, async t => {
  const { install, open } = await start(t)
  await install(file('掌柜助手', { script: ACTS }))
  const page = await open()
  await page.until('told.done', 25000)
  await page.until("told.heard === '苏晚'", 5000)
  const told = await page.evaluate('told')
  assert.equal(told.hero, '林青')
  assert.equal(typeof told.day, 'number')
  assert.equal(told.nobody, false)
  assert.equal(told.switched, true)
  assert.equal(told.note, true)
  assert.equal(told.closing, false, 'the day is the player\'s to end')
  assert.equal(told.slab, false, 'not pressed')
  assert.equal(told.spar.ok, false)
  const chip = "[...document.querySelectorAll('#game-queue .queued')].find(one => one.textContent.includes('苏晚'))"
  assert.match(await page.evaluate(`${chip}.textContent`), /切换到 苏晚 · 掌柜助手 ×/)
  const simChip = "[...document.querySelectorAll('#sim-board-wrap .queued')].find(one => one.textContent.includes('掌柜助手'))"
  await page.clickWhen("document.querySelector('#sim-board-wrap .sim-slim, #sim-board-wrap .sim-strip-main')")
  await page.until(`${simChip} ? true : (document.querySelector('#sim-board-wrap .sim-arranged[aria-expanded="false"], #sim-board-wrap .sim-queued')?.click(), false)`, 8000)
  assert.doesNotMatch(await page.evaluate(`${simChip}.textContent`), /冒名/)
  // Taken back like any other.
  await page.evaluate(`${chip}.click()`)
  await page.until("told.heard === '林青'", 5000)
  assert.equal(await page.evaluate(`Boolean(${chip})`), false)
})

test('a card whose rules say plugins: false is read and not acted on', { skip, timeout: 90000 }, async t => {
  const { install, open, card, base } = await start(t, { game: { ...GAME, plugins: false }, sim: { ...SIM, plugins: false } })
  assert.equal((await (await fetch(`${base}/api/cards/${card.id}/game`)).json()).plugins, false)
  await install(file('掌柜助手', { script: ACTS }))
  const page = await open()
  await page.until('told.done', 25000)
  const told = await page.evaluate('told')
  assert.equal(told.hero, '林青')
  assert.deepEqual([told.switched, told.note, told.slab], [false, false, false])
  assert.match(told.spar.error, /不让插件操作/)
  assert.equal(await page.evaluate("document.querySelectorAll('#game-queue .queued').length"), 0)
})

for (const [where, size] of [['a computer', undefined], ['a phone', { width: 390, height: 844, mobile: true }]]) {
  test(`an overlay has the same on ${where}: told at each opening, and out of the way of the 试招 it starts`, { skip, timeout: 90000 }, async t => {
    const { install, open } = await start(t)
    await install(file('浮窗助手', { pages: { overlay: `<body style="margin:0"><button style="width:100%;height:200px">试招</button><script>${TELL}
      const up = (name, value) => parent.postMessage({ tell: [name, value] }, '*')
      CicaTavern.onSheet(sheet => up('heard', sheet && sheet.hero))
      // The venue is loaded a little after the chat: told when it comes.
      CicaTavern.onSim(sim => up('venue', Boolean(sim)))
      CicaTavern.overlay.onOpen(async () => {
        up('hero', CicaTavern.sheet()?.hero ?? null); if (CicaTavern.sim()) up('venue', true)
        up('switched', await CicaTavern.switchHero('苏晚'))
        document.querySelector('button').focus()
        up('ready', true)
      })
      document.querySelector('button').onclick = async () => up('spar', await CicaTavern.spar('白缨', { practice: true }))
    </` + 'script></body>' } }))
    const page = await open(size)
    await page.until("document.querySelector('#transcript').textContent.includes('雨还在下')", 15000)
    await page.until("document.querySelector('.plugin-overlay[open]') ? true : (document.querySelector('.plugin-orb:not([hidden])')?.click(), false)", 15000)
    await page.until("told.ready && told.venue && told.heard === '苏晚'", 10000)
    const told = await page.evaluate('told')
    assert.deepEqual([told.hero, told.venue, told.switched], ['林青', true, true])
    // Pressed by the keyboard, as a real press in its frame.
    for (const type of ['keyDown', 'keyUp']) await page.cdp('Input.dispatchKeyEvent', { type, key: ' ', code: 'Space', windowsVirtualKeyCode: 32, text: type === 'keyDown' ? ' ' : undefined })
    await page.until('told.spar', 15000)
    assert.deepEqual(await page.evaluate('told.spar'), { ok: true })
    assert.equal(await page.evaluate("Boolean(document.querySelector('.plugin-overlay[open]'))"), false, 'put away under the fight')
  })
}

const HIRING = { ...SIM, startFunds: 5000, recruits: [{ name: '老赵', star: 1, role: '烧火', lean: 'craft' }, { name: '阿福', star: 1 }] }
/** The board's first 怎么玩, put away. */
async function skipTour(page) {
  await page.clickWhen("[...document.querySelectorAll('dialog[open] button')].find(one => one.textContent === '跳过')")
  await page.until("!document.querySelector('dialog[open]')", 5000)
  // Drawn without it, before anything is pressed where it was.
  await page.evaluate('new Promise(done => requestAnimationFrame(() => setTimeout(done, 300)))')
}
/** A real press in the middle of a frame. */
async function press(page, selector) {
  const at = await page.until(`(() => { const box = document.querySelector(${JSON.stringify(selector)})?.getBoundingClientRect(); return box?.width > 20 && box.height > 20 ? [box.x + box.width / 2, box.y + box.height / 2] : null })()`, 10000)
  // A page in a frame of its own process (a desktop Chrome) gets no press until it is on the screen: 5 of 14 lost on the Mac.
  await page.evaluate('new Promise(done => setTimeout(() => done(true), 500))')
  for (const type of ['mousePressed', 'mouseReleased']) await page.cdp('Input.dispatchMouseEvent', { type, x: at[0], y: at[1], button: 'left', clickCount: 1 })
}

test('what cannot be taken back: the player\'s own press only, one for each, and a plugin asks once for the card', { skip, timeout: 90000 }, async t => {
  const model = await writer(t)
  const { install, open } = await start(t, { sim: HIRING, model })
  await install(file('掌柜助手', { pages: { panel: `<body style="margin:0"><button style="width:100%;height:120px">买</button><script>${TELL}
    let next = { op: 'buy_token', count: 1 }, times = 0
    CicaTavern.onSim(sim => tell('sim', { day: sim.day, tokens: sim.tokens }))
    ;(async () => {
      while (!CicaTavern.sim()) await new Promise(done => setTimeout(done, 100))
      tell('sim', { day: CicaTavern.sim().day, tokens: CicaTavern.sim().tokens })
      tell('alone', await CicaTavern.simAct(next))
    })()
    document.querySelector('button').onclick = async () => {
      const op = times === 3 ? { op: 'open_day' } : next
      const first = await CicaTavern.simAct(op)
      tell('pressed' + ++times, [first, times < 4 ? await CicaTavern.simAct(next) : null])
    }
  </` + 'script></body>' } }))
  const page = await open()
  const panel = '.plugin-panel iframe', ask = "document.querySelector('.play-ask[open]')"
  await page.until("'alone' in told", 25000)
  const before = await page.evaluate('told')
  assert.equal(before.alone, false, 'by itself: no')
  assert.equal(await page.evaluate(`Boolean(${ask})`), false, 'and nothing asked')
  await skipTour(page)
  // Not this once: nothing done, and asked again at the next press.
  await press(page, panel)
  await page.until(ask, 20000)
  assert.match(await page.evaluate(`${ask}.textContent`), /让「掌柜助手」替你做撤不回来的事.*这一次是：买 1 张招贤帖.*在「客栈」里不再问/)
  await page.evaluate(`[...${ask}.querySelectorAll('button')].at(-1).click()`)
  await page.until('told.pressed1', 5000)
  assert.deepEqual(await page.evaluate('told.pressed1'), [false, false])
  // The window gone from the screen too, else a slow machine gives it the press.
  await page.until(`!${ask}`, 5000)
  await page.evaluate('new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done(true))))')
  await press(page, panel)
  await page.until(ask, 20000)
  await page.evaluate(`${ask}.querySelector('button').click()`)
  await page.until('told.pressed2', 5000)
  assert.deepEqual(await page.evaluate('told.pressed2'), [true, false], 'one thing for one press')
  await page.until(`told.sim.tokens === ${before.sim.tokens + 1}`, 5000)
  // Allowed for this card: not asked again.
  await press(page, panel)
  await page.until('told.pressed3', 5000)
  assert.deepEqual(await page.evaluate('told.pressed3'), [true, false])
  assert.equal(await page.evaluate(`Boolean(${ask})`), false)
  // Closing the day sends the turn.
  await press(page, panel)
  await page.until(`told.sim.day === ${before.sim.day + 1}`, 15000)
  await page.until("document.querySelector('#transcript').textContent.includes('天黑了，客人散去')", 15000)
  assert.equal(model.asked.filter(one => JSON.parse(one).messages.at(-1).content.includes('花 22 银两买了 1 张招贤帖')).length, 1)
  // Taken away again where the plugin's other permissions are.
  await page.clickWhen("document.querySelector('#open-settings')")
  await page.clickWhen("[...document.querySelectorAll('[data-panel=\"more\"] button')].find(one => one.textContent.trim().startsWith('插件'))")
  await page.clickWhen("[...document.querySelectorAll('.plugins-dialog[open] button')].find(one => /^权限/.test(one.textContent))")
  await page.until("[...document.querySelectorAll('.card-permissions[open] .cp-row')].some(one => one.textContent.startsWith('客栈') && one.querySelector('select').value === 'allow')", 5000)
})

test('a card\'s own page: the player\'s press is enough, a call by itself is not', { skip, timeout: 60000 }, async t => {
  const html = `<!doctype html><html><body style="margin:0"><button style="width:100%;height:120px">招人</button><script>${TELL}
    (async () => { while (!CicaTavern.sim()) await new Promise(done => setTimeout(done, 100)); tell('alone', await CicaTavern.simAct({ op: 'buy_token', count: 2 })) })()
    document.querySelector('button').onclick = async () => tell('pressed', await CicaTavern.simAct({ op: 'buy_token', count: 2 }))
  </` + 'script></body></html>'
  const { open } = await start(t, { sim: HIRING, firstMes: '```html\n' + html + '\n```' })
  const page = await open()
  await page.until("'alone' in told", 20000)
  assert.equal(await page.evaluate('told.alone'), false)
  await skipTour(page)
  await press(page, '#transcript iframe.card-frame')
  await page.until("'pressed' in told", 5000)
  assert.equal(await page.evaluate('told.pressed'), true)
  assert.equal(await page.evaluate("Boolean(document.querySelector('.play-ask'))"), false)
})

test('the last day closed from an overlay: whom to say it to is asked first, over the overlay', { skip, timeout: 60000 }, async t => {
  const model = await writer(t)
  const sim = { ...SIM, length: 14, cast: [{ name: '阿渡', initialBond: 90 }], endings: [
    { id: 'kept', name: '店还在', when: {} }, { id: 'pair', name: '同去', kind: 'bond', who: '阿渡', when: { bond: { 阿渡: 80 } } },
  ] }
  const { app, chatId, install, open } = await start(t, { sim, model })
  const chat = await app.store.getChat(chatId)
  const book = resolveSimBook(sim)
  Object.values(chat.nodes).find(node => node.role === 'assistant').sim = { ...simStateOf(book, null, null, { seedBase: chatId }), day: 14, guests: [], cast: { 阿渡: { bond: 90, energy: 3 } } }
  await app.store.saveChat(chat)
  await install(file('浮窗助手', { pages: { overlay: `<body><button style="width:100%;height:200px">打烊</button><script>${TELL}
    CicaTavern.onSim(sim => { if (sim) tell('sim', { day: sim.day, hearts: sim.hearts, ending: sim.ending }) })
    CicaTavern.overlay.onOpen(() => { document.querySelector('button').focus(); tell('ready', true) })
    // A dialog of the app's gives the focus back to the frame, not to what had it in there.
    addEventListener('focus', () => document.querySelector('button').focus())
    let times = 0
    document.querySelector('button').onclick = async () => tell('closed' + ++times, await CicaTavern.simAct({ op: 'open_day' }))
  </` + 'script></body>' } }))
  const page = await open()
  await skipTour(page)
  await page.until("document.querySelector('.plugin-overlay[open]') ? true : (document.querySelector('.plugin-orb:not([hidden])')?.click(), false)", 15000)
  await page.until('told.ready && told.sim', 10000)
  assert.deepEqual(await page.evaluate('told.sim'), { day: 14, hearts: [{ id: 'heart-pair', who: '阿渡' }], ending: null })
  const space = async () => { for (const type of ['keyDown', 'keyUp']) await page.cdp('Input.dispatchKeyEvent', { type, key: ' ', code: 'Space', windowsVirtualKeyCode: 32, text: type === 'keyDown' ? ' ' : undefined }) }
  await space()
  await page.clickWhen("document.querySelector('.play-ask[open] button')")
  const heart = "document.querySelector('.sim-ask-heart[open]')"
  await page.until(heart, 5000)
  assert.deepEqual(await page.evaluate(`[...${heart}.querySelectorAll('button')].map(one => one.textContent)`), ['向阿渡表白并进入结局', '不表白，独自进入结局', '返回经营'])
  assert.equal(await page.evaluate(`(() => { const box = ${heart}.getBoundingClientRect(); return ${heart}.contains(document.elementFromPoint(box.x + box.width / 2, box.y + 20)) })()`), true, 'over the overlay')
  await page.evaluate(`[...${heart}.querySelectorAll('button')].at(-1).click()`)
  await page.until("'closed1' in told", 5000)
  assert.equal(await page.evaluate('told.closed1'), false, 'gone back: the day goes on')
  assert.equal(model.asked.length, 0)
  await space()
  await page.until(heart, 5000)
  await page.evaluate(`${heart}.querySelector('button').click()`)
  await page.until('told.closed2', 5000)
  await page.until("told.sim.ending?.with === '阿渡'", 15000)
})

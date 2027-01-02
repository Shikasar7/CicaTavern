// A card's script says how its own window shows (CicaTavern.scriptWindow, plans/97): beside the story, which goes on being
// read and written; a window of its own, apart from the card's other scripts', started only at its button
// (`// @cica-on-demand`). The player has the last word on it. The real app in a browser; skipped where there is none.
import test from 'node:test'
import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import path from 'node:path'
import { windowMarks } from '../web/shared/th-api.js'
import { browserPath, openPage } from './browser-page.mjs'
import { instance } from './sync-helpers.mjs'

const skip = browserPath() ? false : 'no Chrome or Edge on this machine'
const script = (name, content, buttons = []) => ({ type: 'script', enabled: true, name, id: name, content, info: '', button: { enabled: true, buttons: buttons.map(one => ({ name: one, visible: true })) }, data: {} })

const STAGE = `// 三维舞台
// @cica-on-demand
const { scriptWindow } = CicaTavern
const tell = said => parent.postMessage({ told: said }, '*')
tell({ up: 1 })
scriptWindow.onChange(({ mode, by }) => tell({ mode, by }))
addEventListener('resize', () => tell({ size: [innerWidth, innerHeight] }))
const open = async size => tell({ answer: await scriptWindow.open({ size }) })
eventOn(getButtonEvent('见面'), () => {
  if (!document.querySelector('#stage')) document.body.insertAdjacentHTML('beforeend', '<div id="stage" style="position:fixed;inset:0;background:#402030;color:#fff">舞台</div>')
  open('split')
})
addEventListener('message', ({ data }) => {
  if (data?.ask === 'open') open(data.size)
  if (data?.ask === 'half') {
    document.querySelector('#stage').style.bottom = '50%'
    setTimeout(() => tell({ half: true }), 400)
  }
  if (data?.ask === 'close') scriptWindow.close().then(answer => tell({ answer }))
})`
// Another script of the same card, as cards have them: a ball that is there from the start.
const PHONE = "document.body.insertAdjacentHTML('beforeend', '<button style=\"position:fixed;right:8px;bottom:8px;width:60px;height:60px\">手机</button>'); parent.postMessage({ phone: 1 }, '*')"

test('what a script asks of its window is read in the comments it begins with, nowhere else', () => {
  const read = code => { const { own, onDemand } = windowMarks(code); return [own, onDemand] }
  assert.deepEqual(read('// @cica-window\nlet a'), [true, false])
  assert.deepEqual(read('\n// 名字\r\n//@cica-on-demand  \r\nlet a'), [true, true])
  for (const code of ['let a\n// @cica-window', '// @cica-windows', '// 写 @cica-window 就有自己的窗口', '/* @cica-window */', '', undefined]) assert.deepEqual(read(code), [false, false], code)
})

/** The app with the card's chat open, and in the page: told (what the scripts said), stage(ask), apart(). */
async function start(t, scripts, size = { width: 1440, height: 900 }) {
  const app = await instance(t)
  await app.ok('/api/settings', { method: 'PUT', body: { privacyNotice: 1 } })
  const card = await app.ok('/api/cards/import', { method: 'POST', body: { filename: 'x.json', data: Buffer.from(JSON.stringify({ spec: 'chara_card_v2', data: { name: '铃兰', first_mes: '灯亮着。\n\n'.repeat(60), extensions: { tavern_helper: { scripts } } } })).toString('base64') } })
  const chat = await app.ok('/api/chats', { method: 'POST', body: { cardId: card.id } })
  const page = await openPage('about:blank', { ...size, network: true })
  t.after(() => page.close())
  const { until } = page
  page.until = (expression, ms = 10000) => until(expression, ms)
  await page.cdp('Page.addScriptToEvaluateOnNewDocument', { source: `if (window === top) {
    window.told = []
    addEventListener('message', ({ data }) => { if (data?.told) told.push(data.told); if (data?.phone) window.phone = (window.phone ?? 0) + 1 })
    window.last = key => told.filter(one => key in one).at(-1)?.[key]
    window.frameOf = name => [...document.querySelectorAll('iframe.script-frame')].find(one => one.dataset.scripts.includes(name))
    window.ask = message => { document.activeElement?.blur?.(); frameOf('舞台').contentWindow.postMessage(message, '*') }
    // Neither over the other, both with room.
    window.apart = () => {
      const [a, b] = [document.querySelector('.script-layer.split')?.getBoundingClientRect(), document.querySelector('#transcript').getBoundingClientRect()]
      return !a || a.width < 200 || a.height < 120 || b.width < 200 || b.height < 100 ? '' : a.right <= b.left + 1 ? 'left' : a.bottom <= b.top + 1 ? 'above' : ''
    }
  }` })
  await page.cdp('Page.navigate', { url: app.base + '/?mute' })
  await page.until("document.querySelector('button.script-btn') && document.querySelector('#transcript .msg')", 15000)
  return { app, card, chat, page }
}
const press = (page, text, where = '') => page.clickWhen(`[...document.querySelectorAll('${where} button')].find(one => one.textContent.trim() === '${text}' && one.getClientRects().length && getComputedStyle(one).visibility === 'visible')`)

test('beside the story, started at its button, apart from the card\'s other script; folded by the player it stays so till they ask', { skip, timeout: 90000 }, async t => {
  const { card, page } = await start(t, [script('手机', PHONE), script('舞台', STAGE, ['见面'])])
  await page.until('window.phone === 1', 10000)
  assert.equal(await page.evaluate("Boolean(frameOf('舞台'))"), false, 'not started with the chat')
  const asked = part => page.requests.filter(one => one.url.includes(`/api/cards/${card.id}/${part}`)).length
  assert.deepEqual([asked('script-buttons'), asked('script-code')], [1, 0])
  await page.evaluate("document.querySelector('#input').focus(), document.querySelector('#input').value = '半句', document.querySelector('#transcript').scrollTop = 200, 0")
  const reading = () => page.evaluate("(() => { const box = document.querySelector('#transcript'); return box.scrollTop })()")
  const was = await reading()
  await press(page, '见面')
  await page.until("last('mode') === 'split' && apart() === 'left'", 10000)
  assert.deepEqual([asked('script-buttons'), asked('script-code')], [1, 1])
  assert.equal(await page.evaluate("told.find(one => one.mode === 'split').by"), 'script')
  assert.equal(await page.evaluate('document.activeElement.id + document.activeElement.value'), 'input半句', 'the line half written goes on')
  assert.ok(Math.abs(await reading() - was) < 400, 'the story where it was')
  // The other script goes on in its own window, where it was.
  assert.equal(await page.evaluate("document.querySelectorAll('iframe.script-frame').length"), 2)
  assert.equal(await page.evaluate("document.querySelector('.script-layer.open.docked .script-window-title').textContent"), '手机')

  // Full by the player and back beside the story, not into the corner.
  await press(page, '全屏')
  await page.until("last('mode') === 'full'")
  assert.equal(await page.evaluate("document.querySelector('.reader').classList.contains('split')"), false)
  await press(page, '缩小')
  await page.until("last('mode') === 'split' && apart() === 'left'")
  // The visual novel has no story to be beside.
  await page.evaluate("document.querySelector('.stage').classList.add('vn-on')")
  await page.until("last('mode') === 'docked'")
  await page.evaluate("document.querySelector('.stage').classList.remove('vn-on')")
  await page.until("last('mode') === 'split' && apart() === 'left'")

  // Put away: laid out as it was (no larger canvas for nobody), and not back by itself.
  const size = "[frameOf('舞台').clientWidth, frameOf('舞台').clientHeight].join()"
  const before = await page.evaluate(size)
  await page.evaluate("told.length = 0")
  await press(page, '收起', '.script-layer.split')
  await page.until("last('mode') === 'away'")
  await new Promise(resolve => setTimeout(resolve, 600))
  assert.deepEqual([await page.evaluate(size), await page.evaluate("told.filter(one => one.size).length")], [before, 0])
  await page.evaluate("ask({ ask: 'open', size: 'split' })")
  await page.until("last('answer')")
  assert.deepEqual(await page.evaluate("last('answer')"), { ok: false, mode: 'away', reason: 'dismissed' })
  await press(page, '见面')
  await page.until("last('mode') === 'split' && apart() === 'left'")
  // Put away by itself is not the player's: it may come back by itself.
  await page.evaluate("told.length = 0, ask({ ask: 'close' })")
  await page.until("last('mode') === 'away' && last('answer')")
  await page.evaluate("ask({ ask: 'open', size: 'split' })")
  await page.until("last('mode') === 'split'")
  assert.deepEqual(await page.evaluate("told.filter(one => one.mode).map(one => one.mode + '/' + one.by)"), ['away/script', 'split/script'])

  // Another chat of the card: gone with the old one, the story whole again, and not started anew.
  await page.evaluate("document.querySelector('#new-chat').click()")
  await page.until("!frameOf('舞台') && !document.querySelector('.reader.split') && document.querySelector('button.script-btn')", 10000)
  assert.equal(await page.evaluate("document.querySelector('#transcript').style.length"), 0)
})

// A small window there from the start, as a status panel is, that says how it shows.
const PANEL = `document.body.insertAdjacentHTML('beforeend', '<button id="pat" style="display:block;width:100%;height:160px;border:0;background:#e9dcc3">状态</button>')
const say = said => parent.postMessage({ told: said }, '*')
say({ panelUp: 1 })
CicaTavern.scriptWindow.onChange(({ mode, by }) => say({ panel: mode, panelBy: by }))
document.querySelector('#pat').onclick = () => say({ patted: 1 })
addEventListener('message', ({ data }) => {
  if (data?.cover) document.body.insertAdjacentHTML('beforeend', '<div id="cover" style="position:fixed;inset:0;background:#345">铺满</div>')
  if (data?.cover === false) document.querySelector('#cover').remove()
})`
// What shows now, as 'split:舞台 docked:面板', and what a press in the middle of each would reach: itself, or what lies over it.
const SHOWN = `[...document.querySelectorAll('.script-layer.open')].map(one => [['split', 'docked', 'full'].find(name => one.classList.contains(name)) ?? 'big', one.querySelector('.script-window-title').textContent].join(':')).sort().reverse().join(' ')`
const REACHED = `[...document.querySelectorAll('.script-layer.open iframe')].every(one => { const { left, top, width, height } = one.getBoundingClientRect(); return document.elementFromPoint(left + width / 2, top + height / 2) === one })`
const CHIPS = "(document.querySelector('.script-chips').hidden ? '' : [...document.querySelectorAll('.script-chip')].map(one => one.textContent).join())"
const TAB = "(tab => { const { left, top, width, height } = tab.getBoundingClientRect(); return tab.contains(document.elementFromPoint(left + width / 2, top + height / 2)) && tab })(document.querySelector('.script-chips-tab'))"
const shoot = async (page, name) => process.env.SCREENSHOTS && writeFile(path.join(process.env.SCREENSHOTS, `${name}.png`), await page.screenshot())

test('two at once: one beside the story, one over the page, each put away, made full and brought back without the other loading anew', { skip, timeout: 60000 }, async t => {
  const { page } = await start(t, [script('面板', PANEL), script('舞台', STAGE, ['见面'])])
  await page.until(`${SHOWN} === 'docked:面板' && last('panelUp')`, 10000)
  await press(page, '见面')
  await page.until(`${SHOWN} === 'split:舞台 docked:面板' && apart() === 'left'`, 10000)
  assert.equal(await page.evaluate(REACHED), true)
  await shoot(page, 'two-windows')
  const middle = await page.evaluate("(({ left, top, width }) => [left + width / 2, top + 80])(frameOf('面板').getBoundingClientRect())")
  for (const type of ['mousePressed', 'mouseReleased']) await page.cdp('Input.dispatchMouseEvent', { type, x: middle[0], y: middle[1], button: 'left', clickCount: 1 })
  await page.until("last('patted')")
  assert.equal(await page.evaluate("told.some(one => one.panel && one.panel !== 'docked')"), false, 'nothing happened to it')

  // The stage over everything and back: the panel gone meanwhile, by nobody's word, and back with it.
  await press(page, '全屏', '.script-layer.split')
  await page.until(`${SHOWN} === 'full:舞台' && last('panel') === 'away' && last('panelBy') === 'app'`)
  await press(page, '缩小', '.script-layer.full')
  await page.until(`${SHOWN} === 'split:舞台 docked:面板' && last('mode') === 'split' && last('panel') === 'docked'`)
  // The panel big: the stage goes on beside the story under it. Put away, a chip brings it back.
  await press(page, '放大', '.script-layer.docked')
  await page.until(`${SHOWN} === 'split:舞台 big:面板' && last('panel') === 'big'`)
  assert.equal(await page.evaluate("last('mode')"), 'split')
  await press(page, '收起', '.script-layer.open:not(.split)')
  await page.until(`${SHOWN} === 'split:舞台' && ${CHIPS} === '面板' && last('panelBy') === 'player'`)
  await page.clickWhen("document.querySelector('.script-chips.out .script-chip')")
  await page.until(`${SHOWN} === 'split:舞台 docked:面板' && ${CHIPS} === ''`)

  // The stage put away while the panel is there: its chip can be seen and pressed beside the panel.
  await press(page, '收起', '.script-layer.split')
  await page.until(`${SHOWN} === 'docked:面板' && ${CHIPS} === '舞台' && !document.querySelector('.reader.split')`)
  // Though the windows say their size again meanwhile, which draws the chips anew (on a Mac always: they stayed out).
  await page.evaluate("ask({ ask: 'half' })")
  await page.until("last('half')")
  assert.equal(await page.evaluate("Boolean(document.querySelector('.script-chips.out'))"), true, 'seen where it went')
  await page.until("!document.querySelector('.script-chips.out')", 5000)
  await shoot(page, 'two-windows-chip')
  await page.clickWhen(TAB)
  await page.clickWhen("document.querySelector('.script-chips.out .script-chip')")
  await page.until(`${SHOWN} === 'split:舞台 docked:面板' && apart() === 'left'`)

  // The visual novel has one place: the stage has it, the panel waits; after it, both again.
  await page.evaluate("document.querySelector('.stage').classList.add('vn-on')")
  await page.until(`${SHOWN} === 'docked:舞台' && last('panel') === 'away'`)
  await page.evaluate("document.querySelector('.stage').classList.remove('vn-on')")
  await page.until(`${SHOWN} === 'split:舞台 docked:面板' && last('mode') === 'split' && last('panel') === 'docked'`)
  // A narrower window puts the stage above the story, with no room for the panel; a wide one has it again.
  await page.resize(600, 900)
  await page.until(`apart() === 'above' && ${SHOWN} === 'split:舞台' && ${CHIPS} === '面板' && last('panelBy') === 'app'`)
  await page.resize(1440, 900)
  await page.until(`apart() === 'left' && ${SHOWN} === 'split:舞台 docked:面板'`)
  assert.deepEqual(await page.evaluate("[told.filter(one => one.up).length, told.filter(one => one.panelUp).length]"), [1, 1], 'neither made anew')
})

test('two at once on a phone: the small one waits, a press away, where only the lower half is left to read', { skip, timeout: 60000 }, async t => {
  const { page } = await start(t, [script('面板', PANEL), script('舞台', STAGE, ['见面'])], { width: 390, height: 840 })
  await page.until(`${SHOWN} === 'docked:面板'`, 10000)
  await press(page, '见面')
  await page.until(`${SHOWN} === 'split:舞台' && apart() === 'above' && ${CHIPS} === '面板'`, 10000)
  // Asked for, it is there over the story, and the stage goes on above.
  await page.clickWhen(TAB)
  await page.clickWhen("document.querySelector('.script-chips.out .script-chip')")
  await page.until(`${SHOWN} === 'split:舞台 docked:面板' && last('panel') === 'docked'`)
  assert.equal(await page.evaluate("last('mode')"), 'split')
  await new Promise(resolve => setTimeout(resolve, 300))
  await shoot(page, 'two-windows-phone')
  await page.resize(390, 800)
  await new Promise(resolve => setTimeout(resolve, 300))
  assert.equal(await page.evaluate(SHOWN), 'split:舞台 docked:面板', 'there till it is put away')
  // Over the whole app for a while by its own layer: the stage need not draw meanwhile, and both are as they were after.
  await page.evaluate("frameOf('面板').contentWindow.postMessage({ cover: true }, '*')")
  await page.until(`${SHOWN} === 'split:舞台 full:面板' && last('mode') === 'away'`)
  await page.evaluate("frameOf('面板').contentWindow.postMessage({ cover: false }, '*')")
  await page.until(`${SHOWN} === 'split:舞台 docked:面板' && last('mode') === 'split'`)
  await press(page, '收起', '.script-layer.docked')
  await page.until(`${SHOWN} === 'split:舞台' && ${CHIPS} === '面板'`)
  await page.clickWhen("document.querySelector('.script-chips.out .script-chip')")
  await page.until(`${SHOWN} === 'split:舞台 docked:面板'`)
  await press(page, '收起', '.script-layer.split')
  await page.until(`${SHOWN} === 'docked:面板' && ${CHIPS} === '舞台'`)
})

test('two that would be beside the story: the later one is, the other a press away and back when that one is put away', { skip, timeout: 60000 }, async t => {
  const { page } = await start(t, [script('舞台', STAGE, ['见面']), script('地图', STAGE.replace("'见面'", "'看地图'").replace(/tell\(\{/g, 'tell({ map: 1, '), ['看地图'])])
  await press(page, '见面')
  await page.until(`${SHOWN} === 'split:舞台'`, 10000)
  await press(page, '看地图')
  await page.until(`${SHOWN} === 'split:地图' && ${CHIPS} === '舞台' && apart() === 'left' && ${REACHED}`, 10000)
  // Its button was pressed a moment ago, and it draws something else now: no reason to take the place back.
  const draws = async name => {
    await page.evaluate(`frameOf('${name}').contentWindow.postMessage({ ask: 'half' }, '*')`)
    await new Promise(resolve => setTimeout(resolve, 700))
    return page.evaluate(SHOWN)
  }
  assert.equal(await draws('舞台'), 'split:地图')
  await press(page, '收起', '.script-layer.split')
  await page.until(`${SHOWN} === 'split:舞台' && ${CHIPS} === '地图' && apart() === 'left' && ${REACHED}`)
  assert.equal(await draws('地图'), 'split:舞台', 'put away by the player, it stays away')
  assert.equal(await page.evaluate("document.querySelectorAll('.split-grip').length"), 1)
})

test('on a phone it is above the story, and in its room again as that changes', { skip, timeout: 60000 }, async t => {
  const { page } = await start(t, [script('舞台', STAGE, ['见面'])], { width: 390, height: 840 })
  await press(page, '见面')
  await page.until("last('mode') === 'split' && apart() === 'above'", 10000)
  const bottom = () => page.evaluate("Math.round(document.querySelector('.script-layer').getBoundingClientRect().height)")
  const tall = await bottom()
  await page.resize(390, 560)
  await page.until(`apart() === 'above' && Math.round(document.querySelector('.script-layer').getBoundingClientRect().height) < ${tall}`)
  assert.ok(await page.evaluate("document.querySelector('#transcript').getBoundingClientRect().height >= 100"))
  // On its side: beside it.
  await page.resize(840, 390)
  await page.until("apart() === 'left'")
})

test('the line between the two is dragged, each way by itself, kept on this device, and put back by a double click', { skip, timeout: 60000 }, async t => {
  const { app, page } = await start(t, [script('舞台', STAGE, ['见面'])])
  // Exactly as wide as it is made again below: a whole Chrome's window has a frame, and its page is 16 px narrower.
  await page.resize(1440, 900)
  await press(page, '见面')
  await page.until("last('mode') === 'split' && apart() === 'left'", 10000)
  const box = () => page.evaluate("(({ width, height }) => [width, height].map(Math.round))(document.querySelector('.script-layer').getBoundingClientRect())")
  const line = () => page.evaluate("(({ left, top, width, height }) => [left + width / 2, top + height / 2])(document.querySelector('.split-grip').getBoundingClientRect())")
  // Where it stands once the page is laid out: pressed on its way there (the window just resized), it is missed.
  const still = async () => {
    for (let before = await line(); ;) {
      await new Promise(resolve => setTimeout(resolve, 120))
      const now = await line()
      if (now.join() === before.join()) return now
      before = now
    }
  }
  const drag = async (by, touch = false) => {
    const [x, y] = await still()
    const to = [x + by[0], y + by[1]]
    if (touch) {
      await page.cdp('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] })
      await page.cdp('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: to[0], y: to[1] }] })
      await new Promise(resolve => setTimeout(resolve, 100))
      const held = await box()
      await page.cdp('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
      return held
    }
    await page.cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 })
    await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: to[0], y: to[1], button: 'left', buttons: 1 })
    await new Promise(resolve => setTimeout(resolve, 100))
    const held = await box()
    await page.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: to[0], y: to[1], button: 'left', clickCount: 1 })
    return held
  }
  const [wide, tall] = await box()
  assert.deepEqual(await drag([120, 0]), [wide + 120, tall], 'with the mouse, as it goes')
  assert.deepEqual(await box(), [wide + 120, tall])
  assert.equal(await page.evaluate('apart()'), 'left')
  // Never so far that either has no room.
  await drag([-2000, 0])
  assert.equal((await box())[0], 240)
  await drag([2000, 0])
  assert.ok(await page.evaluate("document.querySelector('#transcript').getBoundingClientRect().width >= 280"))
  await page.evaluate("document.querySelector('.split-grip').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))")
  assert.equal((await box())[0], wide)
  await page.evaluate("(grip => { grip.focus(); for (const key of ['ArrowRight', 'ArrowRight', 'ArrowUp']) grip.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })) })(document.querySelector('.split-grip'))")
  assert.equal((await box())[0], wide + 48)
  // One above the other: its own share, and a finger moves the line first.
  await page.resize(390, 840)
  await page.cdp('Emulation.setTouchEmulationEnabled', { enabled: true })
  await page.until("apart() === 'above'")
  const [, high] = await box()
  assert.equal((await drag([0, -60], true))[1], high, 'the line alone while the finger is down')
  await page.until(`Math.round(document.querySelector('.script-layer').getBoundingClientRect().height) === ${high - 60}`)
  // Kept: the page loaded again, and the other way round.
  await page.cdp('Page.navigate', { url: app.base + '/?mute&again' })
  await page.until("document.querySelector('button.script-btn')", 15000)
  await press(page, '见面')
  await page.until("last('mode') === 'split' && apart() === 'above'", 10000)
  assert.equal((await box())[1], high - 60)
  await page.resize(1440, 900)
  await page.until("apart() === 'left'")
  assert.equal((await box())[0], wide + 48)
})

test('what was done in the picture is seen over the input box: taken off there, the picture is told; sent, it is on the message; sent anew, it is there to take off again', { skip, timeout: 60000 }, async t => {
  const replies = []
  let letGo = () => {}
  const model = createServer(async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    const said = JSON.parse(body).messages.at(-1).content
    if (said.includes('慢慢想')) await new Promise(resolve => (letGo = resolve))
    replies.push(said)
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ choices: [{ message: { content: `回复${replies.length}` }, finish_reason: 'stop' }], usage: { prompt_tokens: 1, completion_tokens: 1 } }))
  })
  await new Promise(resolve => model.listen(0, '127.0.0.1', resolve))
  t.after(() => { model.closeAllConnections(); model.close() })
  const DOES = `${STAGE}
addEventListener('message', ({ data }) => { if (data?.act) injectPrompts([{ id: data.act, label: data.label, content: '（画面里：' + data.act + '）' }], { once: true, withMessage: true }) })
CicaTavern.events.on('injection.removed', ({ ids }) => tell({ removed: ids.join() }))`
  const { app, page, chat } = await start(t, [script('舞台', DOES, ['见面'])])
  const provider = await app.ok('/api/providers', { method: 'POST', body: { name: '本机', api: 'openai-completions', baseURL: `http://127.0.0.1:${model.address().port}/v1`, apiKey: 'sk-test', models: ['writer'] } })
  await app.ok('/api/settings', { method: 'PUT', body: { model: `${provider.id}/writer`, autoFillChoices: false } })
  const chips = "[...document.querySelectorAll('#acts-note:not([hidden]) .act-chip span')].map(one => one.textContent).join()"
  await press(page, '见面')
  await page.until("last('mode') === 'split'", 10000)
  await app.ok(`/api/chats/${chat.id}/injections`, { method: 'POST', body: { prompts: [{ id: '旧动作', content: '旧动作' }], withMessage: true } })
  await page.evaluate("ask({ act: '拆信', label: '拆了信' }), ask({ act: '点灯' })")
  await page.until(`${chips} === '旧动作,拆了信,画面里：点灯'`)
  await page.clickWhen("document.querySelector('.act-chip')")
  await page.until(`${chips} === '拆了信,画面里：点灯'`)
  await page.clickWhen("[...document.querySelectorAll('.act-chip')].find(one => one.textContent.includes('点灯'))")
  await page.until(`${chips} === '拆了信' && last('removed') === '点灯'`)
  assert.deepEqual(await page.evaluate('told.filter(one => one.removed).map(one => one.removed)'), ['点灯'])
  const send = async words => {
    const before = replies.length
    await page.evaluate(`(box => { box.value = ${JSON.stringify(words)}; box.dispatchEvent(new Event('input', { bubbles: true })) })(document.querySelector('#input'))`)
    await page.clickWhen("document.querySelector('#send:not([disabled])')")
    await page.until(`document.querySelectorAll('#transcript .msg.assistant').length && document.querySelector('#transcript').textContent.includes('回复${before + 1}') && !document.querySelector('#stop:not([hidden])')`, 15000)
    return replies.at(-1)
  }
  assert.match(await send('信里写了什么？'), /画面里：拆信/)
  assert.equal(await page.evaluate(chips), '')
  await page.until("[...document.querySelectorAll('#transcript .msg.user')].at(-1).innerHTML.includes('画面里做了 1 件事')")
  const again = "[...[...document.querySelectorAll('#transcript .msg.user')].at(-1).querySelectorAll('button')].find(one => `${one.title} ${one.getAttribute('aria-label')} ${one.textContent}`.includes('编辑重发'))"
  await page.clickWhen(again)
  await page.until(`${chips} === '拆了信'`)
  await page.clickWhen("document.querySelector('.act-chip')")
  await page.until(`${chips} === ''`)
  assert.doesNotMatch(await send('信呢？'), /拆信/)
  // Going with a message whose reply is still being written: not in the other chat of this card, where the same was done.
  await page.evaluate("ask({ act: '拆信', label: '拆了信' })")
  await page.until(`${chips} === '拆了信'`)
  await page.evaluate("(box => { box.value = '慢慢想。'; box.dispatchEvent(new Event('input', { bubbles: true })) })(document.querySelector('#input'))")
  await page.clickWhen("document.querySelector('#send:not([disabled])')")
  await page.until(`${chips} === ''`)
  await page.evaluate("told.length = 0")
  await page.clickWhen("document.querySelector('#new-chat')")
  await page.until("!document.querySelector('#transcript').textContent.includes('慢慢想')", 10000)
  await press(page, '见面')
  await page.until("last('mode') === 'split'", 10000)
  await page.evaluate("ask({ act: '拆信', label: '拆了信' })")
  await page.until(`${chips} === '拆了信'`)
  letGo()
})

test('a script that asks for nothing shares the card\'s window and starts with the chat, as ever; a button\'s event from the story starts one that waits', { skip, timeout: 60000 }, async t => {
  const page = "```html\n<!doctype html><html><body><button id=\"in\" style=\"width:200px;height:60px\" onclick=\"eventEmit(getButtonEvent('见面'))\">走进大厅</button></body></html>\n```"
  const app = await instance(t)
  await app.ok('/api/settings', { method: 'PUT', body: { privacyNotice: 1 } })
  const variable = STAGE.replace("eventOn(getButtonEvent('见面')", "const button = '见面'\neventOn(getButtonEvent(button)")
  const plain = name => script(name, `parent.postMessage({ told: { up: '${name}', open: typeof CicaTavern.scriptWindow.open } }, '*')`)
  const card = await app.ok('/api/cards/import', { method: 'POST', body: { filename: 'x.json', data: Buffer.from(JSON.stringify({ spec: 'chara_card_v2', data: { name: '铃兰', first_mes: page, extensions: { tavern_helper: { scripts: [plain('一'), plain('二'), script('舞台', variable, ['见面'])] } } } })).toString('base64') } })
  await app.ok('/api/chats', { method: 'POST', body: { cardId: card.id } })
  const view = await openPage('about:blank', { width: 1440, height: 900 })
  t.after(() => view.close())
  await view.cdp('Page.addScriptToEvaluateOnNewDocument', { source: "if (window === top) { window.told = []; addEventListener('message', ({ data }) => { if (data?.told) told.push(data.told) }) }" })
  await view.cdp('Page.navigate', { url: app.base + '/?mute' })
  await view.until('told.length === 2', 15000)
  assert.deepEqual(await view.evaluate("document.querySelectorAll('iframe.script-frame').length"), 1)
  await view.until("document.querySelector('#transcript iframe')?.getBoundingClientRect().height > 40")
  await new Promise(resolve => setTimeout(resolve, 500))
  const { x, y } = await view.evaluate("(({ x, y }) => ({ x, y }))(document.querySelector('#transcript iframe').getBoundingClientRect())")
  for (const type of ['mousePressed', 'mouseReleased']) await view.cdp('Input.dispatchMouseEvent', { type, x: x + 60, y: y + 30, button: 'left', clickCount: 1 })
  await view.until("told.some(one => one.mode === 'split')", 10000)
  assert.equal(await view.evaluate("document.querySelectorAll('iframe.script-frame').length"), 2)
})

test('a split stage put away stays away when its drawing fills the window later', { skip, timeout: 60000 }, async t => {
  const stage = STAGE.replace('inset:0;', 'inset:0 0 50%;').replace("ask === 'half'", "ask === 'fill'").replace("style.bottom = '50%'", "style.bottom = '0'")
  const { page } = await start(t, [script('舞台', stage, ['见面'])])
  await press(page, '见面')
  await page.until("last('mode') === 'split'")
  await press(page, '收起', '.script-layer.split')
  await page.until("last('mode') === 'away'")
  await page.evaluate("addEventListener('message', e => { if (e.data?.op === 'scriptView' && e.data.args.full) window.filled = true }), ask({ ask: 'fill' })")
  await page.until('window.filled')
  assert.equal(await page.evaluate(SHOWN), '')
  await press(page, '见面')
  await page.until("last('mode') === 'split'")
})

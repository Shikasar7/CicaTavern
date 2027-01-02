// A card's stage (plans/92 第二版 第八节): a layer a script lays between SillyTavern's bar and its input box goes over the
// whole app as one over everything does, and leaves the app's own input box free. Only for a script that looks for them.
import test from 'node:test'
import assert from 'node:assert/strict'
import { browserPath, openPage } from './browser-page.mjs'
import { instance } from './sync-helpers.mjs'

const skip = browserPath() ? false : 'no Chrome or Edge on this machine'
const script = (name, content) => ({ type: 'script', enabled: true, name, id: name, content, info: '', button: { enabled: true, buttons: [] }, data: {} })
const LAYER = 'position:fixed;left:0;right:0;background:#123;color:#fff;'

/** The app with a card whose script this is, its chat open. */
async function open(t, content, { width = 1280, height = 860 } = {}) {
  const app = await instance(t)
  await app.ok('/api/settings', { method: 'PUT', body: { privacyNotice: 1 } })
  const card = await app.ok('/api/cards/import', { method: 'POST', body: { filename: 'x.json', data: Buffer.from(JSON.stringify({ spec: 'chara_card_v2', data: { name: '阿青', first_mes: '雨停了。', extensions: { tavern_helper: { scripts: [script('舞台', content)] } } } })).toString('base64') } })
  await app.ok('/api/chats', { method: 'POST', body: { cardId: card.id } })
  const page = await openPage('about:blank', { width, height })
  t.after(() => page.close())
  if (width < 500) await page.resize(width, height)
  await page.cdp('Page.addScriptToEvaluateOnNewDocument', { source: "if (window === top) { window.told = {}; addEventListener('message', ({ data }) => { if (data?.told) Object.assign(told, data.told) }) }" })
  await page.cdp('Page.navigate', { url: app.base + '/' })
  await page.until("document.querySelector('#transcript .msg')")
  const mode = "[...document.querySelector('.script-layer').classList].filter(name => name !== 'script-layer').sort().join()"
  const tell = code => page.evaluate(`document.querySelector('iframe.script-frame').contentWindow.postMessage({ run: ${JSON.stringify(code)} }, '*')`)
  return { ...app, page, mode, tell }
}
// The script measures as 生活模拟器 does, and again on resize; what it finds is told. It runs what the test sends.
const STAGE = more => `
  const doc = parent.document
  const stage = document.createElement('div')
  stage.id = 'stage'
  stage.textContent = '舞台'
  const lay = () => {
    const top = doc.getElementById('top-bar').getBoundingClientRect(), form = doc.getElementById('form_sheld').getBoundingClientRect()
    stage.style.cssText = '${LAYER}top:' + top.bottom + 'px;bottom:0;padding-bottom:' + (parent.innerHeight - form.top) + 'px'
    parent.postMessage({ told: { bars: { top: top.bottom, form: Math.round(form.top), left: Math.round(form.left), width: Math.round(form.width), inner: parent.innerHeight } } }, '*')
  }
  addEventListener('resize', lay)
  addEventListener('message', ({ data }) => data && data.run && (0, eval)(data.run))
  document.body.append(stage)
  lay()
  ${more ?? ''}`
const INPUT_ON_TOP = "(() => { const box = document.getElementById('input').getBoundingClientRect(); return document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)?.id === 'input' })()"

for (const [where, size] of [['on a computer', {}], ['on a phone', { width: 390, height: 800 }]]) {
  test(`a stage goes over the app and leaves the input box free, to type and send in (${where})`, { skip, timeout: 60000 }, async t => {
    const { page, mode, tell } = await open(t, STAGE("document.head.insertAdjacentHTML('beforeend', '<style>#form_sheld{position:fixed!important;height:auto!important;left:0!important;bottom:0!important}</style>')"), size)
    await page.until(`${mode} === 'full,open,stage'`)
    await page.until(INPUT_ON_TOP)
    const box = "(() => { const box = document.getElementById('composer').getBoundingClientRect(); return { top: 42, form: Math.round(box.top), left: Math.round(box.left), width: Math.round(box.width), inner: innerHeight } })()"
    const near = `(() => { const a = told.bars, b = ${box}; return a && Object.keys(b).every(name => Math.abs(a[name] - b[name]) <= 1) })()`
    await page.until(near)
    // Everything else is under the stage.
    assert.equal(await page.evaluate("document.elementFromPoint(innerWidth / 2, innerHeight / 3).className.includes('script-frame')"), true)
    // A box as wide as the window is cut off by a plain rectangle: any other shape made Chrome on an Android phone leave pieces out.
    assert.match(await page.evaluate("document.querySelector('.script-layer').style.clipPath"), size.width ? /^inset\(/ : /^polygon\(/)
    // The box grows as it is written in: the stage makes room.
    const before = await page.evaluate('told.bars.form')
    await page.evaluate("(() => { const box = document.getElementById('input'); box.focus(); box.value = '一\\n二\\n三\\n四\\n五'; box.dispatchEvent(new Event('input', { bubbles: true })) })()")
    await page.until(`told.bars.form < ${before} - 30 && ${near}`)
    // A layer of its own over everything takes the input box's place, and gives it back.
    await tell("const menu = document.createElement('div'); menu.id = 'menu'; menu.style.cssText = 'position:fixed;inset:0;background:#321;z-index:9'; document.body.append(menu)")
    await page.until(`${mode} === 'full,open' && !${INPUT_ON_TOP}`)
    await tell("document.getElementById('menu').remove()")
    await page.until(`${mode} === 'full,open,stage' && ${INPUT_ON_TOP}`)
    // Shrunk by the player it stays small; the input box is whole again when it goes.
    await page.clickWhen("[...document.querySelectorAll('.script-full-bar button')].find(one => one.textContent === '缩小')")
    await page.until(`${mode} === 'docked,open'`)
    await new Promise(resolve => setTimeout(resolve, 1300))
    assert.equal(await page.evaluate(mode), 'docked,open')
    assert.equal(await page.evaluate("document.querySelector('.script-layer').style.clipPath"), '')
  })
}

test('a stage that comes up while the player is typing leaves them their box', { skip, timeout: 60000 }, async t => {
  const { page, mode } = await open(t, `setTimeout(() => {${STAGE()}}, 1500)`)
  await page.until("document.querySelector('iframe.script-frame[data-loaded]')")
  await page.evaluate("document.getElementById('input').focus()")
  const words = '今晚外面下着雨你在等谁呢我给你带了伞'
  for (const letter of words) {
    await page.cdp('Input.insertText', { text: letter })
    await new Promise(resolve => setTimeout(resolve, 130))
  }
  await page.until(`${mode} === 'full,open,stage'`)
  for (const letter of '还有点心') await page.cdp('Input.insertText', { text: letter })
  assert.equal(await page.evaluate("document.getElementById('input').value"), words + '还有点心')
  assert.equal(await page.evaluate('document.activeElement.id'), 'input')
})

test('the same layer of a script that does not look for them stays in the small window, as ever', { skip, timeout: 60000 }, async t => {
  const { page, mode } = await open(t, `const stage = document.createElement('div'); stage.textContent = '面板'; stage.style.cssText = '${LAYER}top:42px;bottom:68px'; document.body.append(stage); parent.postMessage({ told: { bars: [Boolean(parent.document.getElementById('top-bar')), document.querySelectorAll('#form_sheld, #send_form').length] } }, '*')`.replaceAll('#form_sheld, #send_form', '#form' + '_\' + \'sheld').replaceAll("'top-bar'", "'top' + '-bar'"))
  await page.until(`${mode} === 'docked,open'`)
  await new Promise(resolve => setTimeout(resolve, 1500))
  assert.equal(await page.evaluate(mode), 'docked,open')
  assert.deepEqual(await page.evaluate('told.bars'), [false, 0])
})

test("a frame over the whole page cut to its button does not cover the app", { skip, timeout: 60000 }, async t => {
  const { page, mode, tell } = await open(t, `const phone = document.createElement('iframe'); phone.srcdoc = '<body style="background:#264">手机<script>parent.x</' + 'script>'; phone.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;border:0;clip-path:inset(60% 8px 20% 80%)'; document.body.append(phone); addEventListener('message', ({ data }) => data && data.run && (0, eval)(data.run))`)
  await page.until(`${mode} === 'docked,open'`)
  await new Promise(resolve => setTimeout(resolve, 1500))
  assert.equal(await page.evaluate(mode), 'docked,open')
  // Opened over all of it, it does.
  await tell("document.querySelector('iframe').style.clipPath = 'inset(0)'")
  await page.until(`${mode} === 'full,open'`)
})

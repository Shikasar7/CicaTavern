// A card's scripts' window taken away for good leaves nothing of itself on the page (2027-01-01: each visit to a card with
// a 3D stage kept its megabytes of code, 60 MB a time); one made while it is put away knows it from its first moment;
// and of two readings of the scripts under way, the later one counts.
import test from 'node:test'
import assert from 'node:assert/strict'
import { browserPath, openPage } from './browser-page.mjs'
import { instance } from './sync-helpers.mjs'

const skip = browserPath() ? false : 'no Chrome or Edge on this machine'
const script = content => ({ type: 'script', enabled: true, name: '舞台', id: 'stage', content, info: '', button: { enabled: true, buttons: [{ name: '见面', visible: true }] }, data: {} })

async function open(t, content) {
  const app = await instance(t)
  await app.ok('/api/settings', { method: 'PUT', body: { privacyNotice: 1 } })
  const add = async (name, scripts) => {
    const card = await app.ok('/api/cards/import', { method: 'POST', body: { filename: 'x.json', data: Buffer.from(JSON.stringify({ spec: 'chara_card_v2', data: { name, first_mes: `${name}的灯亮着。`, extensions: scripts ? { tavern_helper: { scripts } } : {} } })).toString('base64') } })
    return { id: card.id, chat: await app.ok('/api/chats', { method: 'POST', body: { cardId: card.id } }) }
  }
  await add('茶馆')
  const stage = await add('戏台', [script(content)])
  const page = await openPage('about:blank', { width: 1280, height: 860 })
  t.after(() => page.close())
  await page.cdp('Page.addScriptToEvaluateOnNewDocument', { source: "if (window === top) { window.told = []; addEventListener('message', ({ data }) => { if (data?.told) told.push(data.told) }) }" })
  await page.cdp('Page.navigate', { url: app.base + '/?mute' })
  await page.until("document.querySelector('#transcript .msg')")
  const pick = async name => {
    await page.clickWhen(`[...document.querySelectorAll('#card-list li')].find(li => li.textContent.includes('${name}'))`)
    await page.until(`document.querySelector('#transcript .msg')?.textContent.includes('${name}的灯亮着')`)
  }
  return { app, page, pick, stage }
}

test('a window gone with its chat is let go of: its frame, its page and its code', { skip, timeout: 60000 }, async t => {
  // It listens to the reply as it is written, which kept it till one was.
  const { page, pick } = await open(t, "CicaTavern.events.on('generation.stream', () => {}); parent.postMessage({ told: 'up' }, '*')\n//" + 'x'.repeat(200_000))
  await page.evaluate('window.gone = []')
  for (let visit = 0; visit < 3; visit++) {
    await pick('戏台')
    await page.until(`told.length === ${visit + 1} && document.querySelector('iframe.script-frame[data-loaded]')`)
    await page.evaluate("gone.push(new WeakRef(document.querySelector('iframe.script-frame'))), 0")
    await pick('茶馆')
    await page.until("!document.querySelector('iframe.script-frame')")
  }
  for (let look = 0; look < 20; look++) {
    await page.cdp('HeapProfiler.collectGarbage')
    if (!(await page.evaluate('gone.filter(one => one.deref()).length'))) return
    await new Promise(resolve => setTimeout(resolve, 200))
  }
  assert.fail(`${await page.evaluate('gone.filter(one => one.deref()).length')} of 3 windows are still held`)
})

test('a window made while it is put away is told so as its page loads', { skip, timeout: 60000 }, async t => {
  const { page, pick } = await open(t, `addEventListener('message', ({ data }) => { if (data?.agentTavernMode) parent.postMessage({ told: data.agentTavernMode }, '*') })
    const panel = document.createElement('div'); panel.textContent = '一块面板'; document.body.append(panel)`)
  await pick('戏台')
  await page.until("told.at(-1) === 'docked'")
  await page.clickWhen("[...document.querySelectorAll('.script-layer button')].find(one => one.textContent.trim() === '收起' && one.offsetParent)")
  await page.until("told.at(-1) === 'away'")
  await pick('茶馆')
  await page.evaluate('told.length = 0')
  await pick('戏台')
  await page.until("document.querySelector('iframe.script-frame[data-loaded]') && told.length")
  await new Promise(resolve => setTimeout(resolve, 1200))
  assert.equal(await page.evaluate("[...new Set(told)].join()"), 'away')
})

test('two readings of the scripts under way: the later answer counts, whichever comes first, and starts them once', { skip, timeout: 60000 }, async t => {
  const app = await instance(t)
  const page = await openPage(app.base + '/?mute')
  t.after(() => page.close())
  await page.until("document.querySelector('#input')")
  const seen = await page.evaluate(`(async () => {
    const { initCardScripts } = await import('/card-scripts.js')
    const { el } = await import('/dom.js').catch(() => ({}))
    const make = el ?? ((tag, props = {}, kids = []) => {
      const node = document.createElement(tag)
      for (const [key, value] of Object.entries(props)) key === 'class' ? node.className = value : key === 'text' ? node.textContent = value : key.startsWith('on') ? node[key] = value : value != null && node.setAttribute(key, value)
      node.append(...[kids].flat().filter(Boolean))
      return node
    })
    const list = name => ({ page: [{ name, id: name, buttons: [name], events: [], content: '' }], server: [] })
    const out = []
    for (const [first, second] of [[0, 1], [1, 0]]) {
      const answers = [], starts = []
      let chat = { id: 'one', cardId: 'card', path: [] }
      const windows = initCardScripts({ api: () => new Promise(resolve => answers.push(resolve)), el: make, getChat: () => chat, toast: () => {}, frameContext: () => { starts.push(chat.id); throw new Error('enough') } })
      const shown = [windows.show(chat, { card: true })]
      chat = { id: 'two', cardId: 'card', path: [] } // another chat of the same card, before the first answer
      shown.push(windows.show(chat, { card: true }))
      for (const at of [first, second]) { answers[at](list(at ? '后读的' : '先读的')); await shown[at] }
      await new Promise(resolve => setTimeout(resolve, 2500))
      out.push({ bar: [...document.querySelectorAll('.script-btn')].at(-1)?.textContent, starts })
    }
    return out
  })()`)
  assert.deepEqual(seen, [{ bar: '后读的', starts: ['two'] }, { bar: '后读的', starts: ['two'] }])
})

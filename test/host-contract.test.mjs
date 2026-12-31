// What SillyTavern's page is to a card's code, kept the same wherever that code runs (plans/92): one piece of checks, run
// in a reply's frame, in the card's scripts' window and in a page the reply's page makes. A stand-in added later has its line here first.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import vm from 'node:vm'
import { PRELUDE } from '../server/card-scripts.mjs'
import { browserPath, openPage } from './browser-page.mjs'
import { frame } from './frame-vm.mjs'
import { instance } from './sync-helpers.mjs'

const skip = browserPath() ? false : 'no Chrome or Edge on this machine'
const END = '</' + 'script>'
const upload = (json, filename = 'x.json') => ({ method: 'POST', body: { filename, data: Buffer.from(JSON.stringify(json)).toString('base64') } })
const script = (name, content) => ({ type: 'script', enabled: true, name, id: name, content, info: '', button: { enabled: true, buttons: [] }, data: {} })

// The checks: `said` name → what it found. Strict, as a module is (a value that cannot be set throws).
const CHECKS = `'use strict'
const said = {}
const check = (name, run) => { try { said[name] = run() } catch (error) { said[name] = 'THROWN ' + error } }
const st = parent.SillyTavern.getContext()
check('a class of the host window keeps what is on it', () => typeof parent.URL.createObjectURL === 'function' && parent.URL === parent.URL && new parent.Blob(['x']).size === 1)
check('and makes and lets go of an address', () => { const at = parent.URL.createObjectURL(new parent.Blob(['x'])); parent.URL.revokeObjectURL(at); return at.startsWith('blob:') })
check('a function of the browser is called on its window', () => typeof parent.setTimeout(() => {}, 0) === 'number' && typeof parent.getComputedStyle(document.documentElement).color === 'string')
check('characterId is a place in characters', () => [st.characterId, Number.isInteger(Number(st.characterId)), st.characters[st.characterId].name, st.characters[Number(st.characterId)].name])
check('the card among the cards, by the name Tavern Helper has for it', () => parent.TavernHelper.getCharacterIds().includes(parent.TavernHelper.getCurrentCharacterId()))
check('the card by it', () => typeof st.writeExtensionField === 'function' && typeof parent.TavernHelper.getCharacter(st.characterId).then === 'function')
check('a floor has its variables, by swipe', () => { const floor = st.chat[0]; return [Array.isArray(floor.variables), floor.variables[floor.swipe_id].stat_data] })
check('not among what is listed of it', () => Object.keys(st.chat[0]).includes('variables') || 'variables' in JSON.parse(JSON.stringify(st.chat[0])))
check('the same as getVariables gives', () => JSON.stringify(st.chat[0].variables[0]) === JSON.stringify(parent.TavernHelper.getVariables({ type: 'message', message_id: 0 })))
check('one just written is read back', () => { parent.TavernHelper.insertOrAssignVariables({ stat_data: { 金: 5 } }, { type: 'message', message_id: 0 }); return st.chat[0].variables[0].stat_data.金 })
check('written on the floor, getVariables has it', () => { st.chat[0].variables = [{ stat_data: { 金: 6 } }]; st.chat[0].variables[0] = { stat_data: { 金: 7 } }; return parent.TavernHelper.getVariables({ type: 'message', message_id: 0 }).stat_data.金 })
`
const EXPECTED = {
  'a class of the host window keeps what is on it': true,
  'and makes and lets go of an address': true,
  'a function of the browser is called on its window': true,
  'characterId is a place in characters': ['0', true, '阿青', '阿青'],
  'the card among the cards, by the name Tavern Helper has for it': true,
  'the card by it': true,
  'a floor has its variables, by swipe': [true, { 金: 1 }],
  'not among what is listed of it': false,
  'the same as getVariables gives': true,
  'one just written is read back': 5,
  'written on the floor, getVariables has it': 7,
}
// Told the test's page (setup listens), under the place's name; the state is put back for the next place.
const tell = name => `parent.postMessage({ told: { ${JSON.stringify(name)}: said } }, '*')`
const wait = '(async () => { for (let i = 0; i < 100 && !(window.parent.SillyTavern && window.parent.TavernHelper); i++) await new Promise(r => setTimeout(r, 50))\n'
const checks = name => `;${wait}${CHECKS}\n${tell(name)} })()`

/** The app with a card, its chat open; `told`: what its frames said. `model`: a fake one, → what it was asked. */
async function setup(t, { html = '', scripts = [], model = false, failing = 0 } = {}) {
  const app = await instance(t)
  const { ok } = app
  await ok('/api/settings', { method: 'PUT', body: { privacyNotice: 1 } })
  const asked = []
  if (model) {
    const server = createServer(async (request, response) => {
      let body = ''
      for await (const piece of request) body += piece
      asked.push(JSON.parse(body))
      // The first of them turned down, for good (not one the app asks again by itself).
      if (asked.length <= failing) return response.writeHead(400, { 'content-type': 'application/json' }).end('{"error":{"message":"不行"}}')
      response.setHeader('content-type', 'text/event-stream')
      response.end(`data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: '第一幕。' } }] })}\n\ndata: ${JSON.stringify({ choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`)
    })
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
    t.after(() => { server.closeAllConnections?.(); server.close() })
    const made = await ok('/api/providers', { method: 'POST', body: { name: 'fake', api: 'openai-completions', baseURL: `http://127.0.0.1:${server.address().port}/v1`, apiKey: 'test', models: ['m'] } })
    await ok('/api/settings', { method: 'PUT', body: { model: `${(made.provider ?? made).id}/m` } })
  }
  const card = await ok('/api/cards/import', upload({ spec: 'chara_card_v2', data: { name: '阿青', description: '剑客', first_mes: `雨停了。\n<UpdateVariable>\n_.set('金', 0, 1)\n</UpdateVariable>\n\`\`\`html\n<!doctype html><html><body><p>状态</p>${html}</body></html>\n\`\`\``, character_book: { entries: [{ keys: [], comment: '[InitVar]', content: '{"金":1}', enabled: false, insertion_order: 1, extensions: {} }] }, extensions: { tavern_helper: { scripts } } } }))
  const chat = await ok('/api/chats', { method: 'POST', body: { cardId: card.id } })
  const page = await openPage('about:blank', { width: 1280, height: 860 })
  t.after(() => page.close())
  await page.cdp('Page.addScriptToEvaluateOnNewDocument', { source: "window.told = {}; window.confirm = () => true; addEventListener('message', ({ data }) => { if (data?.told) Object.assign(told, data.told) })" })
  await page.cdp('Page.navigate', { url: app.base + '/' })
  await page.clickWhen("[...document.querySelectorAll('#card-list li')].find(li => li.textContent.includes('阿青'))")
  await page.until("document.querySelector('#transcript .msg')")
  return { ...app, page, card, chat, asked, told: name => page.until(`told[${JSON.stringify(name)}]`, 20000) }
}

test("a reply's frame has the host's contract", { skip, timeout: 90000 }, async t => {
  const { told } = await setup(t, { html: `<script>${checks('reply')}${END}` })
  assert.deepEqual(await told('reply'), EXPECTED)
})

test("the card's scripts' window has the same", { skip, timeout: 90000 }, async t => {
  const { told } = await setup(t, { scripts: [script('约定', checks('script'))] })
  assert.deepEqual(await told('script'), EXPECTED)
})

test("a page the reply's page makes has the same", { skip, timeout: 90000 }, async t => {
  const page = `<!doctype html><html><body><script>${checks('inner').replace('parent.postMessage(', 'parent.parent.postMessage(')}${END}</body></html>`
  const { told } = await setup(t, { html: `<script>const frame = document.createElement('iframe'); frame.srcdoc = ${JSON.stringify(page).replaceAll('</', '<\\/')}; document.body.append(frame)${END}` })
  assert.deepEqual(await told('inner'), EXPECTED)
})

test('on the server too, the card is among the cards', async () => {
  const context = vm.createContext({ __host: () => 'null', __hostAsync: async () => 'null' })
  vm.runInContext(PRELUDE, context)
  assert.equal(vm.runInContext('getCharacterIds().includes(getCurrentCharacterId())', context), true)
})

test('characterId: what a card kept by its id stays found; one place for every card, a number of each one\'s own', () => {
  const id = '9747f148f41140a6'
  const number = more => JSON.parse(frame({ cardId: id, ...more }).eval('(() => { const st = SillyTavern.getContext(); return JSON.stringify([st.characterId, st.characters[st.characterId] === st.characters[0], st.characters.length]) })()'))
  assert.deepEqual(number({}), ['0', true, 1])
  assert.deepEqual(number({ storage: { 图: `http://127.0.0.1/api/cards/${id}/avatar`, 码: encodeURIComponent(`/api/cards/${id}/avatar`) }, vars: { latest: {}, scripts: { [`${id}/甲`]: { a: 1 } } } }), ['0', true, 1], "an address of the app's, a key of its own")
  assert.deepEqual(number({ storage: { [`存档_${id}`]: '1' } }), [id, true, 1])
  assert.deepEqual(number({ vars: { latest: { 局: `${id}:chat` } } }), [id, true, 1])
  const [own, there] = number({ owner: 'global:甲' })
  assert.ok(there && Number.isSafeInteger(Number(own)) && own !== '0')
  assert.notEqual(own, JSON.parse(frame({ cardId: 'ef704d3af8b6410a', owner: 'global:甲' }).eval('JSON.stringify(SillyTavern.characterId)')))
})

// As 真实世界模拟器 and 生活模拟器 start: the player's message added, the input box emptied (it may have held a draft), /trigger.
const start = after => `;(async () => {
  await createChatMessages([{ role: 'user', message: '【开局】我叫沈舟' }], { refresh: 'none' })
  const box = parent.document.querySelector('#send_textarea')
  const before = box.value
  ${after}
  parent.postMessage({ told: { sent: { before, box: box.value, floor: SillyTavern.getContext().chat.at(-1).mes, last: getLastMessageId() } } }, '*')
})()`

test("a message a card added goes at its /trigger whatever it then does with the input box", { skip, timeout: 90000 }, async t => {
  const { told, page, asked } = await setup(t, { model: true, scripts: [script('开局', start("box.value = ''; box.value = '下一句'; await triggerSlash('/trigger')"))] })
  assert.deepEqual((await told('sent')).before, '', 'the box and the message are two things')
  await page.until("document.querySelector('#transcript').textContent.includes('第一幕。')")
  assert.match(JSON.stringify(asked[0].messages.at(-1)), /【开局】我叫沈舟/)
  assert.doesNotMatch(JSON.stringify(asked[0].messages), /下一句/)
  assert.equal(await page.evaluate("document.getElementById('input').value"), '下一句', 'what the card put in the box stays there')
})

test('one waiting is seen in the input box; the player\'s own words there go instead', { skip, timeout: 90000 }, async t => {
  const { told, page, asked } = await setup(t, { model: true, scripts: [script('开局', start("box.value = ''"))] })
  const said = await told('sent')
  assert.deepEqual([said.floor, said.last], ['【开局】我叫沈舟', 1])
  assert.equal(await page.evaluate("document.getElementById('input').value"), '【开局】我叫沈舟', 'emptied by the card, still there to be sent')
  await page.evaluate("(() => { const box = document.getElementById('input'); box.value = '我不说名字'; box.dispatchEvent(new Event('input', { bubbles: true })) })()")
  await page.click('#send')
  await page.until("document.querySelector('#transcript').textContent.includes('第一幕。')")
  assert.match(JSON.stringify(asked[0].messages.at(-1)), /我不说名字/)
  assert.doesNotMatch(JSON.stringify(asked[0].messages), /沈舟/)
})

const box = "document.getElementById('input').value"
const SAID = '【开局】我叫沈舟'

test('one waiting is a draft as any other: there after another chat, and after the page is loaded again; sent once', { skip, timeout: 90000 }, async t => {
  const { ok, told, page, asked, card, chat, base } = await setup(t, { model: true, scripts: [script('开局', `if (SillyTavern.chatId && !localStorage.getItem('写过')) { localStorage.setItem('写过', '1'); ${start("box.value = ''")} }`)] })
  await told('sent')
  assert.equal(await page.evaluate(box), SAID)
  await ok('/api/chats', { method: 'POST', body: { cardId: card.id } })
  await page.cdp('Page.navigate', { url: base + '/?again' })
  await page.until("location.search === '?again' && document.querySelectorAll('#chat-list li').length === 2 && document.querySelector('#chat-list li.active') && document.querySelector('#transcript .msg')")
  // Whichever is open now, to the other and back: the words are in their own chat's box only.
  const there = async () => (await page.evaluate(box)) === SAID
  const go = () => page.clickWhen("document.querySelector('#chat-list li:not(.active) .item-title')").then(() => new Promise(resolve => setTimeout(resolve, 900)))
  await new Promise(resolve => setTimeout(resolve, 900))
  const seen = [await there()]
  for (let i = 0; i < 3; i++) { await go(); seen.push(await there()) }
  assert.deepEqual(seen, seen[0] ? [true, false, true, false] : [false, true, false, true])
  if (!(await there())) await go()
  assert.equal(await there(), true)
  await page.click('#send')
  await page.until("document.querySelector('#transcript').textContent.includes('第一幕。')")
  assert.equal(await page.evaluate(box), '')
  const view = await ok(`/api/chats/${chat.id}`)
  assert.deepEqual(view.path.filter(node => node.role === 'user').map(node => node.text), [SAID])
  // (The app asks for the choices of a reply that has none by itself.)
  assert.equal(asked.filter(one => JSON.stringify(one.messages.at(-1)).includes('沈舟')).length, 1)
})

test('a turn that fails gives the words back, and they are sent once', { skip, timeout: 90000 }, async t => {
  const { ok, told, page, asked, chat } = await setup(t, { model: true, scripts: [script('开局', start("box.value = ''; await triggerSlash('/trigger').catch(() => {})"))] , failing: 1 })
  await page.until(`${box} === ${JSON.stringify(SAID)} && !document.querySelector('#send').disabled && document.querySelector('.toast:not([hidden])')`, 30000)
  await told('sent')
  await page.click('#send')
  await page.until("document.querySelector('#transcript').textContent.includes('第一幕。')", 30000)
  const view = await ok(`/api/chats/${chat.id}`)
  assert.deepEqual(view.path.filter(node => node.role === 'user').map(node => node.text), [SAID])
  assert.equal(await page.evaluate(box), '')
  assert.ok(asked.length >= 2)
})

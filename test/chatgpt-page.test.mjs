// ChatGPT 会员 in the page (web/chatgpt.js), in a real browser against the made-up OpenAI (chatgpt-fake.mjs): the entry
// in the provider window, signing in with the window waiting, the notice, the switches and the line by the composer.
import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { tmpdir } from 'node:os'
import { mkdtemp, rm } from 'node:fs/promises'
import { normalizeCard } from '../server/cards.mjs'
import { createApp } from '../server/http.mjs'
import { browserPath, openPage } from './browser-page.mjs'
import { startFakeChatgpt } from './chatgpt-fake.mjs'

test('signing in to ChatGPT from the provider window', { skip: !browserPath(), timeout: 120000 }, async t => {
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'chatgpt-page-'))
  const fake = await startFakeChatgpt({ words: 0 })
  const app = createApp({ dataRoot, edition: 'release', proxy: 'off', chatgpt: { endpoints: fake.endpoints } })
  const server = await app.listen({ port: 0 })
  let page = null
  t.after(async () => {
    await page?.close()
    app.network.stop()
    server.closeAllConnections()
    await new Promise(resolve => server.close(resolve))
    await fake.close()
    await rm(dataRoot, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  })
  const base = `http://127.0.0.1:${server.address().port}`
  await app.store.saveSettings({ privacyNotice: 1 })
  const card = normalizeCard({ spec: 'chara_card_v2', data: { name: '登录演练', first_mes: '第一页' } })
  await app.store.saveCard(card)
  await fetch(`${base}/api/chats`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: JSON.stringify({ cardId: card.id }) })
  const plan = async () => (await fetch(`${base}/api/chatgpt`)).json()

  page = await openPage(`${base}/?mute`)
  await page.until("document.querySelector('#transcript').textContent.includes('第一页')")
  await page.evaluate('window.opened = []; window.open = (...args) => { opened.push(args); return null }; window.confirm = () => true')
  await page.evaluate("(() => { const pick = document.querySelector('#chat-model'); pick.value = '__providers'; pick.dispatchEvent(new Event('change')) })()")
  await page.until("document.querySelector('#provider-dialog').open")
  // With no provider yet the window still starts at a new one.
  assert.match(await page.evaluate("document.querySelector('#provider-list .active').textContent"), /新供应商/)
  await page.clickWhen("[...document.querySelectorAll('#provider-list li')].find(row => row.textContent.includes('ChatGPT 会员'))")
  await page.click('[data-oai-siwc-button]')

  const address = await page.until("document.querySelector('.chatgpt-pane a[href*=\"/authorize\"]')?.href")
  assert.deepEqual(await page.evaluate('opened'), [[address, '_blank', 'noopener']])
  assert.match(await page.evaluate("document.querySelector('#provider-list .active').textContent"), /等待登录/)
  // The player agrees in the browser (the made-up OpenAI does not ask).
  await fetch(address)

  await page.until("document.querySelector('.chatgpt-notice')?.open")
  const state = new URL(address).searchParams.get('state')
  assert.equal(await page.evaluate(`document.documentElement.outerHTML.includes(${JSON.stringify(state)})`), false, 'the address is gone from the page')
  await page.click('.chatgpt-notice .check-row input')
  await page.click('.chatgpt-notice .btn.primary')
  await page.until("!document.querySelector('.chatgpt-notice')")
  const told = await plan()
  assert.deepEqual([told.state, told.noticed, told.background, told.others, told.scripts], ['ready', true, true, false, false])
  await page.until(`document.querySelector('.chatgpt-facts')?.textContent.includes('${told.models.length} 个')`)

  // The switches: 自动做的小活, 其他设备, 卡片和脚本.
  assert.deepEqual(await page.evaluate("[...document.querySelectorAll('.chatgpt-switch input')].map(box => box.checked)"), [true, false, false])
  await page.evaluate("document.querySelectorAll('.chatgpt-switch input')[2].click()")
  for (let n = 0; n < 100 && !(await plan()).scripts; n++) await new Promise(resolve => setTimeout(resolve, 50))
  assert.equal((await plan()).scripts, true)

  // A phone's width: nothing past the edge.
  await page.resize(375, 760)
  assert.deepEqual(await page.evaluate("[...document.querySelectorAll('#provider-dialog *')].filter(one => one.offsetParent && one.getBoundingClientRect().right > 376).map(one => one.className)"), [])

  // The chat on one of its models: the line by the composer; signed out, it goes.
  await page.evaluate("document.querySelector('#provider-dialog').close()")
  assert.equal(await page.evaluate("document.querySelector('#plan-note').hidden"), true)
  await page.until("[...document.querySelectorAll('#chat-model option')].some(one => one.value.startsWith('chatgpt-plan/'))")
  await page.evaluate("(() => { const pick = document.querySelector('#chat-model'); pick.value = [...pick.options].find(one => one.value.startsWith('chatgpt-plan/')).value; pick.dispatchEvent(new Event('change')) })()")
  await page.until("!document.querySelector('#plan-note').hidden && document.querySelector('#plan-note a').href === 'https://chatgpt.com/settings/usage'")
  await page.evaluate("(() => { const pick = document.querySelector('#chat-model'); pick.value = '__providers'; pick.dispatchEvent(new Event('change')) })()")
  await page.until("document.querySelector('#provider-dialog').open")
  await page.clickWhen("[...document.querySelectorAll('#provider-list li')].find(row => row.textContent.includes('ChatGPT 会员'))")
  await page.clickWhen("[...document.querySelectorAll('.chatgpt-pane .btn')].find(one => one.textContent === '退出登录')")
  await page.until("document.querySelector('[data-oai-siwc-button]') && document.querySelector('#plan-note').hidden")
  assert.equal((await plan()).state, 'out')

  // Loaded while a sign-in was under way, which ended since: the window brings the models to the pickers all the same.
  const again = await (await fetch(`${base}/api/chatgpt/login`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: '{}' })).json()
  await page.evaluate('location.reload()')
  await page.until("document.querySelector('#transcript')?.textContent.includes('第一页') && !document.querySelector('#provider-dialog').open")
  const listed = "[...document.querySelectorAll('#chat-model option')].filter(one => one.value.startsWith('chatgpt-plan/') && !one.textContent.includes('不可用')).length"
  await fetch(again.url)
  for (let n = 0; n < 100 && (await plan()).state !== 'ready'; n++) await new Promise(resolve => setTimeout(resolve, 50))
  assert.equal(await page.evaluate(listed), 0)
  await page.evaluate("(() => { const pick = document.querySelector('#chat-model'); pick.value = '__providers'; pick.dispatchEvent(new Event('change')) })()")
  await page.until(`${listed} === 2`)
})

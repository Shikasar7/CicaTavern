// A phone whose browser says it has a mouse (web/finger.js), and what was hard to reach on a phone: deleting one message
// after another, and sending again once the latest reply is gone.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { normalizeCard } from '../server/cards.mjs'
import { createApp } from '../server/http.mjs'
import { asTouch, misreports } from '../web/finger.js'
import { browserPath, openPage } from './browser-page.mjs'

const ONEPLUS = 'Mozilla/5.0 (Linux; Android 15; PJA110) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36'

test('a query as a touch screen answers it; any-pointer and widths are left as they are', () => {
  const [yes, no] = ['(min-width: 0px)', '(max-width: 0px)']
  assert.equal(asTouch('(hover: none) and (pointer: coarse)'), `${yes} and ${yes}`)
  assert.equal(asTouch('(hover: hover) and (pointer: fine)'), `${no} and ${no}`)
  assert.equal(asTouch('(max-width: 1024px) and (any-pointer: coarse)'), '(max-width: 1024px) and (any-pointer: coarse)')
})

test('only a phone or a tablet that does not say it is one is put right', () => {
  assert.equal(misreports(ONEPLUS, false), true)
  assert.equal(misreports(ONEPLUS, true), false)
  assert.equal(misreports('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0.0.0 Safari/537.36', false), false)
})

/** A chat of two rounds on the page. `kind`: 'phone', 'wrong' (a phone that says it has a mouse) or 'computer'. */
async function setup(t, kind) {
  let n = 0
  const model = createServer(async (req, res) => {
    for await (const _ of req);
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: `第${++n}次回答。` }, finish_reason: null }] })}\n\n`)
    res.write(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 10, completion_tokens: 2 } })}\n\n`)
    res.end('data: [DONE]\n\n')
  })
  await new Promise(resolve => model.listen(0, '127.0.0.1', resolve))
  const root = await mkdtemp(path.join(tmpdir(), 'tavern-touch-'))
  const app = createApp({ dataRoot: root, proxy: 'off', edition: 'release' })
  const server = await app.listen({ port: 0 })
  t.after(async () => {
    app.network.stop()
    server.closeAllConnections?.()
    server.close()
    model.closeAllConnections?.()
    model.close()
    await rm(root, { recursive: true, force: true })
  })
  const base = `http://127.0.0.1:${server.address().port}`
  const headers = { 'content-type': 'application/json', 'x-agent-tavern': '1' }
  const call = async (pathname, method = 'GET', body) => (await fetch(`${base}${pathname}`, { method, headers, body: body ? JSON.stringify(body) : undefined })).json()
  const turn = async (id, body) => (await (await fetch(`${base}/api/chats/${id}/turn`, { method: 'POST', headers, body: JSON.stringify(body) })).text()).trim().split('\n').filter(line => line.startsWith('data: ')).map(line => JSON.parse(line.slice(6))).at(-1)
  const added = await call('/api/providers', 'POST', { name: 'Fake', api: 'openai-completions', baseURL: `http://127.0.0.1:${model.address().port}/v1`, apiKey: 'sk-test', models: ['m1'] })
  await call('/api/settings', 'PUT', { model: `${added.id ?? added.providers.at(-1).id}/m1` })
  await app.store.saveSettings({ privacyNotice: 1 })
  const card = normalizeCard({ spec: 'chara_card_v2', data: { name: '白芷', first_mes: '你好，旅人。' } })
  await app.store.saveCard(card)
  const chat = await call('/api/chats', 'POST', { cardId: card.id })
  let end = await turn(chat.id, { parentId: chat.path.at(-1).id, input: '今晚住哪里？' })
  end = await turn(chat.id, { parentId: end.nodeId, input: '那就去客栈吧。' })

  const phone = kind !== 'computer'
  const page = await openPage(`${base}/?mute`, phone ? { width: 390, height: 844 } : {})
  t.after(() => page.close())
  if (phone) {
    await page.cdp('Emulation.setUserAgentOverride', { userAgent: ONEPLUS })
    await page.cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: kind === 'phone' })
    if (kind === 'phone') await page.cdp('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 })
    await page.evaluate('window.before = true')
    await page.cdp('Page.reload')
    await page.until(`!window.before && document.querySelector('#card-list li')`)
  }
  await page.until(`document.querySelectorAll('#transcript .msg').length >= 5 || ([...document.querySelectorAll('#card-list li')].find(li => li.textContent.includes('白芷'))?.click(), false)`)
  assert.equal(await page.evaluate(`matchMedia('(hover: none)').matches`), kind === 'phone', 'what the browser says')
  const mouse = (type, x, y, more = {}) => page.cdp('Input.dispatchMouseEvent', { type, x, y, ...more })
  // A press where the element is, by a finger or the mouse: what lies over it takes it.
  const press = async found => {
    await page.until(`(() => { const one = ${found}; if (!one) return false; one.scrollIntoView({ block: 'nearest' }); return true })()`)
    let was = ''
    const at = JSON.parse(await (async () => {
      for (;;) {
        const now = await page.evaluate(`(() => { const r = ${found}?.getBoundingClientRect(); return r?.width ? JSON.stringify({ x: r.left + r.width / 2, y: r.top + r.height / 2 }) : '' })()`)
        if (now && now === was) return now
        was = now
        await new Promise(resolve => setTimeout(resolve, 120))
      }
    })())
    if (phone) {
      await page.cdp('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [at] })
      await page.cdp('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    } else {
      await mouse('mousePressed', at.x, at.y, { button: 'left', clickCount: 1 })
      await mouse('mouseReleased', at.x, at.y, { button: 'left', clickCount: 1 })
    }
  }
  const path_ = async () => (await call(`/api/chats/${chat.id}`)).path
  const shot = async name => {
    if (!process.env.SHOTS) return
    await new Promise(resolve => setTimeout(resolve, 500)) // what slides or fades in is there
    await writeFile(path.join(process.env.SHOTS, `${kind}-${name}.png`), await page.screenshot())
  }
  return { page, press, mouse, call, id: chat.id, path: path_, shot }
}

const MINE = `[...document.querySelectorAll('#transcript .msg.user')].at(-1)`
const LAST = `[...document.querySelectorAll('#transcript .msg')].at(-1)`
const entry = words => `[...document.querySelectorAll('[role=menu] button')].find(one => one.textContent.includes('${words}'))`
const opacity = of => `getComputedStyle(${of}.querySelector(':scope > .msg-tools')).opacity`

test('a phone that says it has a mouse has the phone\'s buttons, sheet and Enter, until a mouse moves', { skip: !browserPath() }, async t => {
  const { page, press, mouse, shot } = await setup(t, 'wrong')
  assert.equal(await page.evaluate(opacity(MINE)), '1', 'there without a touch')
  await shot('buttons')
  await press(`${MINE}.querySelector('.msg-more')`)
  await page.until(`document.querySelector('.action-sheet[open]')`)
  assert.ok(await page.evaluate(`Boolean(${entry('编辑重发')})`))
  await shot('sheet')
  await press(entry('编辑重发'))
  await page.until(`document.querySelector('#input').value === '那就去客栈吧。'`)
  assert.equal(await page.evaluate(`getComputedStyle(document.querySelector('#composer-hint')).display`), 'none')
  assert.equal(await page.evaluate(`(() => { const key = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }); document.querySelector('#input').dispatchEvent(key); return key.defaultPrevented })()`), false, 'Enter is a new line')
  // A mouse there is after all.
  await mouse('mouseMoved', 200, 300)
  await mouse('mouseMoved', 210, 310)
  await page.until(`getComputedStyle(document.querySelector('#composer-hint')).display !== 'none'`)
  await mouse('mouseMoved', 5, 5)
  await page.until(`${opacity(MINE)} === '0'`)
})

test('on a computer the buttons wait for the mouse, and stay after a finger', { skip: !browserPath() }, async t => {
  const { page, mouse } = await setup(t, 'computer')
  assert.equal(await page.evaluate(`document.documentElement.hasAttribute('data-touched')`), false)
  assert.equal(await page.evaluate(opacity(MINE)), '0')
  await page.cdp('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 600, y: 200 }] })
  await page.cdp('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await page.until(`${opacity(MINE)} === '1'`)
  await mouse('mouseMoved', 700, 5)
  await mouse('mouseMoved', 710, 5)
  await page.until(`${opacity(MINE)} === '0'`)
})

test('deleting one message after another: the notice is not over the sheet, and a version left is told of', { skip: !browserPath() }, async t => {
  const { page, press, call, id, path: nodes, shot } = await setup(t, 'phone')
  const mine = (await nodes()).at(-2)
  await (await fetch(`${await page.evaluate('location.origin')}/api/chats/${id}/regenerate`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: JSON.stringify({ userNodeId: mine.id }) })).text()
  await page.evaluate('location.reload()').catch(() => {})
  await page.until(`${LAST}?.querySelector('.swipe')?.textContent === '2 / 2'`)
  const remove = async of => {
    await press(`${of}.querySelector('.msg-more')`)
    await page.until(`document.querySelector('.action-sheet[open]')`)
    await press(entry('删除这一条'))
  }
  await remove(LAST)
  await page.until(`document.querySelector('#toast').textContent.includes('已删除这一版，换成了另一版（还有 1 版）')`)
  await shot('version-left')
  await remove(LAST)
  await page.until(`document.querySelector('#toast').textContent.includes('模型之后不再看到这一条')`)
  await page.until(`${LAST}.classList.contains('user')`)
  await press(`${LAST}.querySelector('.msg-more')`)
  await page.until(`document.querySelector('.action-sheet[open]')`)
  await new Promise(resolve => setTimeout(resolve, 500))
  await shot('notice-over-sheet')
  const [notice, sheet] = JSON.parse(await page.evaluate(`JSON.stringify(['#toast', '.action-sheet'].map(one => { const { top, bottom } = document.querySelector(one).getBoundingClientRect(); return { top, bottom } }))`))
  assert.ok(notice.bottom > 0 && notice.bottom <= sheet.top, `${notice.bottom} over ${sheet.top}`)
  await press(entry('删除这一条'))
  for (let i = 0; i < 50 && (await nodes()).length > 3; i++) await new Promise(resolve => setTimeout(resolve, 100))
  assert.deepEqual((await nodes()).map(node => node.text ?? node.display).slice(0, 2), ['你好，旅人。', '今晚住哪里？'])
  assert.equal((await nodes()).length, 3, 'the one tap took it')
  assert.ok(await call(`/api/chats/${id}`))
})

test('the latest reply deleted: 重新生成 is under the player\'s words, not under the reply before', { skip: !browserPath() }, async t => {
  const { page, press, call, id, path: nodes, shot } = await setup(t, 'phone')
  const reply = (await nodes()).at(-1)
  await call(`/api/chats/${id}/delete-message`, 'POST', { nodeId: reply.id })
  await page.evaluate('location.reload()').catch(() => {})
  const row = `${LAST}?.querySelector('.msg-fixes')`
  await page.until(`${LAST}?.classList.contains('user') && ${row}`)
  assert.equal(await page.evaluate(`[...${row}.querySelectorAll('.btn')].map(one => one.textContent).join()`), '重新生成,编辑重发')
  assert.equal(await page.evaluate(`document.querySelectorAll('#transcript .act.lead').length`), 0, 'not for the reply before')
  await shot('no-reply')
  await press(`${row}.querySelector('.btn')`)
  await page.until(`${LAST}?.classList.contains('assistant') && !document.querySelector('.msg.streaming') && !${row}?.textContent.includes('这句还没有回复')`)
  for (let i = 0; i < 50 && (await nodes()).length < 5; i++) await new Promise(resolve => setTimeout(resolve, 100))
  const now = await nodes()
  assert.deepEqual([now.length, now.at(-2).text], [5, '那就去客栈吧。'])
  assert.notEqual(now.at(-1).id, reply.id)
  assert.equal(now[2].siblingCount, 1, 'the reply before is as it was')
})

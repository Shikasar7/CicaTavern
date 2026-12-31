// 插件挑记忆 (plans/91) on the page: 想起 says which plugin chose, 最近运行 has its call, and 每轮最多想起多少字 can be
// changed with 长期记忆 off while such a plugin is on. 检查这张卡 says what the call is in a card.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { activePath } from '../server/chats.mjs'
import { browserPath, openPage } from './browser-page.mjs'

const skip = browserPath() ? false : 'no Chrome or Edge on this machine'

test('想起 names the plugin that chose; the number it goes by can be set with 长期记忆 off', { skip, timeout: 90000 }, async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'cica-recall-'))
  const model = createServer((req, res) => {
    req.resume()
    req.on('end', () => {
      res.writeHead(200, { 'content-type': 'text/event-stream' })
      res.end(`data: ${JSON.stringify({ choices: [{ delta: { content: '雪停了。' }, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`)
    })
  })
  await new Promise(resolve => model.listen(0, '127.0.0.1', resolve))
  const app = createApp({ dataRoot: root, proxy: 'off', edition: 'release' })
  const server = await app.listen({ port: 0 })
  const base = `http://127.0.0.1:${server.address().port}`
  let page
  t.after(async () => {
    await page?.close()
    app.network?.stop()
    for (const one of [server, model]) {
      one.closeAllConnections?.()
      await new Promise(done => one.close(done))
    }
    await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  })
  const send = async (url, body, method = 'POST') => {
    const answer = await fetch(base + url, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: JSON.stringify(body) })
    const text = await answer.text()
    assert.ok(answer.ok, `${url}: ${text}`)
    return text.startsWith('{') ? JSON.parse(text) : text
  }
  const upload = (url, json) => send(url, { filename: 'x.json', data: Buffer.from(JSON.stringify(json)).toString('base64') })
  const provider = await send('/api/providers', { name: '本机', api: 'openai-completions', baseURL: `http://127.0.0.1:${model.address().port}/v1`, apiKey: 'sk-test', models: ['writer'] })
  await send('/api/settings', { model: `${provider.id}/writer`, privacyNotice: 1 }, 'PUT')
  const card = await upload('/api/cards/import', { spec: 'chara_card_v2', data: { name: '茶馆', first_mes: '雨还在下。', extensions: { tavern_helper: { scripts: [{ type: 'script', enabled: true, name: '卡里的', id: 's1', content: 'CicaTavern.memory.provideRecall(() => [])', info: '', button: { enabled: false, buttons: [] }, data: {} }] } } } })
  const { id: chatId } = await send('/api/chats', { cardId: card.id })
  const code = "CicaTavern.memory.provideRecall(ctx => ctx.turn === 1 ? [{ title: '归还之约', text: '三天后还伞。' }] : null)"
  const plugin = await upload('/api/plugins/import', { format: 'cicatavern-plugin', version: 1, name: '剧情手记', scripts: [{ name: '挑', content: code }] })
  await send(`/api/plugins/${plugin.id}`, { on: true }, 'PUT')
  await send(`/api/chats/${chatId}/turn`, { parentId: activePath(await app.store.getChat(chatId)).at(-1).id, input: '走吧' })

  page = await openPage(base + '/?mute')
  await page.media([{ name: 'prefers-reduced-motion', value: 'reduce' }])
  await page.clickWhen("[...document.querySelectorAll('#card-list li')].find(li => li.textContent.includes('茶馆'))")
  await page.until("document.querySelector('.recall-line')")
  assert.equal(await page.evaluate("[...document.querySelector('.recall-line').children].map(one => one.textContent).join('|')"), '✦|想起|由「剧情手记」挑选|归还之约')
  assert.match(await page.evaluate("document.querySelector('.recall-line').title"), /插件挑的/)

  await page.click('#open-settings')
  await page.until("document.querySelector('[name=memoryBudget]') && !document.querySelector('#memory-recall-hint').hidden")
  assert.deepEqual(await page.evaluate("[document.querySelector('[name=memoryOn]').checked, document.querySelector('[name=memoryTidy]').disabled, document.querySelector('[name=memoryBudget]').disabled, document.querySelector('[name=memoryBudget]').max]"), [false, true, false, '20000'])
  const run = await page.evaluate(`Promise.all([import('/plugin-times.js'), fetch('/api/plugins/${plugin.id}/last-run').then(res => res.json())]).then(([{ runLines }, { run }]) => runLines(run).filter(([label]) => label === '挑记忆').map(([, text]) => text))`)
  assert.equal(run.length, 1)
  assert.match(run[0], /改了内容/)

  // Turned off, there is nobody to go by it: greyed out again.
  await send(`/api/plugins/${plugin.id}`, { on: false }, 'PUT')
  await page.cdp('Page.reload', {})
  await page.until("document.querySelector('#open-settings') && document.querySelector('#card-list li')")
  await page.click('#open-settings')
  await page.until("document.querySelector('[name=memoryBudget]')?.disabled === true")
  assert.equal(await page.evaluate("document.querySelector('#memory-recall-hint').hidden"), true)

  // The same call in a card's script runs nowhere, and 检查这张卡 says so.
  await page.evaluate("document.querySelector('dialog[open]')?.close()")
  await page.click('#card-list li[data-id] .item-more')
  await page.clickWhen("[...document.querySelectorAll('.pop-menu button')].find(b => b.textContent.includes('检查这张卡'))")
  await page.until("document.querySelector('#card-check-dialog[open] .cc-helper .hint')")
  assert.equal(await page.evaluate("document.querySelector('#card-check-dialog .cc-helper .hint').textContent"), '替应用挑每轮想起哪些记忆：只有插件里的才运行，这里不运行')
})

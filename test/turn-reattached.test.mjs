// A turn whose connection went before its end was heard (a phone locked, plans: 手机访问): the page that sent it tells the
// frames of the reply once, when it has it and is in front. A turn another device sent is nobody's reply on this page.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { PLUGIN_FORMAT } from '../server/plugins.mjs'
import { browserPath, openPage } from './browser-page.mjs'

const KINDS = ['GENERATION_STARTED', 'GENERATION_ENDED', 'MESSAGE_RECEIVED', 'CHARACTER_MESSAGE_RENDERED']
const WHOLE = reply => [['GENERATION_STARTED'], ['GENERATION_ENDED', reply], ['MESSAGE_RECEIVED', reply], ['CHARACTER_MESSAGE_RENDERED', reply]]

// Before the app's own scripts: turns that can be cut off, reads that can be held back or refused.
const NET = `(() => {
  if (window !== top) return
  window.heard = []
  addEventListener('message', event => { if (event.data?.heard) heard.push(event.data.heard) })
  const real = window.fetch
  window.net = { offline: false, hold: null, cut: () => {} }
  window.fetch = async (url, options = {}) => {
    if (net.offline) throw new TypeError('Failed to fetch')
    if (/\\/(turn|regenerate|continue)$/.test(url)) {
      const cutter = new AbortController()
      net.cut = () => cutter.abort()
      return real(url, { ...options, signal: cutter.signal })
    }
    if (net.hold && /^\\/api\\/chats\\/[\\w-]+$/.test(url)) await net.hold
    return real(url, options)
  }
  window.setHidden = hidden => {
    if (hidden) Object.defineProperty(document, 'hidden', { configurable: true, get: () => true })
    else delete document.hidden
    document.dispatchEvent(new Event('visibilitychange'))
  }
})()`

test('a turn cut off from its page is told of once; one from another device is not', { skip: browserPath() ? false : 'no Chrome or Edge on this machine', timeout: 150000 }, async t => {
  // 「慢」 waits to be let go, 「坏」 then fails.
  let release = () => {}
  const model = createServer(async (req, res) => {
    let text = ''
    for await (const chunk of req) text += chunk
    const said = JSON.stringify(JSON.parse(text).messages.at(-1))
    if (said.includes('坏')) {
      await new Promise(resolve => { release = resolve })
      res.writeHead(400, { 'content-type': 'application/json' })
      return res.end('{"error":{"message":"no"}}')
    }
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    const part = (content, stop = null) => res.write(`data: ${JSON.stringify({ choices: [{ delta: content ? { content } : {}, finish_reason: stop }] })}\n\n`)
    part('第一段。')
    if (said.includes('慢')) await new Promise(resolve => { release = resolve })
    part('第二段。')
    part('', 'stop')
    res.end('data: [DONE]\n\n')
  })
  await new Promise(resolve => model.listen(0, '127.0.0.1', resolve))
  const root = await mkdtemp(path.join(tmpdir(), 'cica-reattached-'))
  const app = createApp({ dataRoot: root, proxy: 'off', edition: 'release' })
  const server = await app.listen({ port: 0 })
  const base = `http://127.0.0.1:${server.address().port}`
  let page
  t.after(async () => {
    release()
    await page?.close()
    model.closeAllConnections()
    model.close()
    app.network?.stop()
    server.closeAllConnections?.()
    await new Promise(done => server.close(done))
    await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  })
  await app.store.saveSettings({ privacyNotice: 1 })
  const ask = (url, body, method = 'POST') => fetch(base + url, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: JSON.stringify(body) })
  const send = async (url, body, method) => {
    const answer = await ask(url, body, method)
    const json = await answer.json()
    assert.ok(answer.ok, `${url}: ${json.error}`)
    return json
  }
  const upload = (url, json) => send(url, { filename: 'x.json', data: Buffer.from(JSON.stringify(json)).toString('base64') })
  const provider = await send('/api/providers', { name: '本机', api: 'openai-completions', baseURL: `http://127.0.0.1:${model.address().port}/v1`, apiKey: 'sk-test', models: ['writer'] })
  await send('/api/settings', { model: `${provider.id}/writer` }, 'PUT')
  const card = await upload('/api/cards/import', { spec: 'chara_card_v2', data: { name: '断线卡', first_mes: '你好', extensions: {} } })
  const chat = await send('/api/chats', { cardId: card.id })
  const plugin = await upload('/api/plugins/import', {
    format: PLUGIN_FORMAT, version: 1, name: '听众', about: '',
    scripts: [{ type: 'script', enabled: true, name: '听', id: 's', info: '', button: { enabled: true, buttons: [] }, data: {}, content: `
      for (const kind of ${JSON.stringify(KINDS)}) eventOn(tavern_events[kind], at => parent.postMessage({ heard: Number.isInteger(at) ? [kind, at] : [kind] }, '*'))
      CicaTavern.events.on('message.added', one => parent.postMessage({ heard: ['added', one.messageId] }, '*'))` }],
  })
  await send(`/api/plugins/${plugin.id}`, { on: true }, 'PUT')

  page = await openPage('about:blank')
  await page.cdp('Page.addScriptToEvaluateOnNewDocument', { source: NET })
  await page.cdp('Page.navigate', { url: base + '/?mute' })
  await page.clickWhen("[...document.querySelectorAll('#card-list li')].find(li => li.textContent.includes('断线卡'))")
  await page.until("document.querySelector('#transcript').textContent.includes('你好')")
  await page.until("document.querySelectorAll('iframe[data-card^=\"plugin:\"][data-loaded]').length === 1")
  const say = text => page.evaluate(`(() => { document.querySelector('#input').value = ${JSON.stringify(text)}; document.querySelector('#composer').requestSubmit() })()`)
  const slow = async text => {
    await page.evaluate('heard.length = 0')
    await say(text)
    await page.until("document.querySelector('#transcript .msg.streaming')?.textContent.includes('第一段')", 15000)
  }
  const told = async () => JSON.parse(await page.evaluate('JSON.stringify(heard)')).filter(([kind]) => kind !== 'added')
  const until = kind => page.until(`heard.some(one => one[0] === '${kind}')`, 20000)
  const added = at => page.until(`heard.some(one => one[0] === 'added' && one[1] === ${at})`, 20000)
  // Long enough for whatever would come a second time: the page's read-back after a change is 700 ms later.
  const settled = () => new Promise(resolve => setTimeout(resolve, 1800))
  const floors = async () => (await (await fetch(`${base}/api/chats/${chat.id}`)).json()).path.length
  const written = async count => { while (await floors() < count) await new Promise(resolve => setTimeout(resolve, 100)) }

  await say('走吧')
  await until('CHARACTER_MESSAGE_RENDERED')
  await settled()
  assert.deepEqual(await told(), WHOLE(2), 'heard to its end, as ever')

  await slow('慢，断线')
  await page.evaluate('net.cut()')
  await page.until("!document.querySelector('#transcript .msg.streaming')?.textContent.includes('第一段')")
  release()
  await until('CHARACTER_MESSAGE_RENDERED')
  await settled()
  assert.deepEqual(await told(), WHOLE(4), 'followed to its end, then told once')

  await slow('慢，锁屏')
  await page.evaluate('setHidden(true); net.cut()')
  release()
  await added(6)
  await settled()
  assert.deepEqual(await told(), WHOLE(6).slice(0, 2), 'behind another app: not yet')
  await page.evaluate('setHidden(false)')
  await until('CHARACTER_MESSAGE_RENDERED')
  await settled()
  assert.deepEqual(await told(), WHOLE(6), 'back in front: once')

  await slow('慢，读回来时已写完')
  await page.evaluate('net.hold = new Promise(resolve => { net.letGo = resolve }); net.cut()')
  release()
  await written(9)
  await page.evaluate('net.hold = null; net.letGo()')
  await until('CHARACTER_MESSAGE_RENDERED')
  await settled()
  assert.deepEqual(await told(), WHOLE(8), 'written before the page looked')

  await slow('慢，一时没网')
  await page.evaluate('net.offline = true; net.cut()')
  await until('GENERATION_ENDED')
  release()
  await written(11)
  assert.equal((await told()).some(([kind]) => kind === 'MESSAGE_RECEIVED'), false)
  await page.evaluate("net.offline = false; document.querySelector('#input').value = ''; setHidden(true); setHidden(false)")
  await until('CHARACTER_MESSAGE_RENDERED')
  await settled()
  assert.deepEqual((await told()).slice(-2), WHOLE(10).slice(-2), 'told when the page could read again')
  assert.equal((await told()).filter(([kind]) => kind === 'MESSAGE_RECEIVED').length, 1)

  // Another device's turn, in the same chat, shown here as it comes.
  await page.evaluate('heard.length = 0')
  await (await ask(`/api/chats/${chat.id}/turn`, { parentId: (await app.store.getChat(chat.id)).tipId ?? (await (await fetch(`${base}/api/chats/${chat.id}`)).json()).path.at(-1).id, input: '另一台设备' })).text()
  await added(12)
  await settled()
  assert.equal((await told()).some(([kind]) => kind === 'MESSAGE_RECEIVED'), false, 'not a reply this page received')

  // Cut off, and then nothing was written: over, with no reply told of, then or with the next one from elsewhere.
  await page.evaluate('heard.length = 0')
  await say('坏')
  await page.until("document.querySelector('#transcript .msg.streaming')", 15000)
  await new Promise(resolve => setTimeout(resolve, 500))
  await page.evaluate('net.cut()')
  await new Promise(resolve => setTimeout(resolve, 500))
  release()
  await page.until("!document.querySelector('#transcript .msg.streaming')", 20000)
  await (await ask(`/api/chats/${chat.id}/turn`, { parentId: (await (await fetch(`${base}/api/chats/${chat.id}`)).json()).path.at(-1).id, input: '又是另一台' })).text()
  await added(14)
  await settled()
  assert.equal((await told()).some(([kind]) => kind === 'MESSAGE_RECEIVED'), false)
})

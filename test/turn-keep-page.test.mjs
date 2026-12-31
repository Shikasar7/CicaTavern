// 写到一半应用没了 (plans/91), on the page of a computer: the server killed while its page watches the reply, started
// again, and the page opened anew. And what was typed and not sent, kept by the browser (web/device-reading.js browserShelf).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { normalizeCard } from '../server/cards.mjs'
import { createChat } from '../server/chats.mjs'
import { normalizeProvider } from '../server/providers.mjs'
import { createStore } from '../server/store.mjs'
import { browserPath, openPage } from './browser-page.mjs'

const SERVER = fileURLToPath(new URL('turn-keep-server.mjs', import.meta.url))
const chunk = (delta, finish = null) => `data: ${JSON.stringify({ model: 'm1', choices: [{ delta, finish_reason: finish }] })}\n\n`

test('the app closed in the middle of a reply: opened again, the reply says so and goes on; what was not answered is in the box', { skip: browserPath() ? false : 'no Chrome or Edge on this machine', timeout: 180000 }, async t => {
  // null: nothing is written at all.
  const answers = [['雨停了，', '她推开门，手里还'], null]
  const model = createServer(async (req, res) => {
    for await (const part of req) void part
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    res.flushHeaders()
    if (!answers.length) return res.end(chunk({ content: '提着灯笼。' }, 'stop') + 'data: [DONE]\n\n')
    for (const piece of answers.shift() ?? []) res.write(chunk({ content: piece }))
  })
  await new Promise(done => model.listen(0, '127.0.0.1', done))
  const root = await mkdtemp(path.join(tmpdir(), 'cica-keep-page-'))
  let child, page
  const kill = async () => {
    const gone = new Promise(done => child.once('exit', done))
    child.kill('SIGKILL')
    await gone
  }
  t.after(async () => {
    await page?.close()
    if (child?.exitCode === null && child.signalCode === null) await kill()
    model.closeAllConnections()
    model.close()
    await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  })
  const store = createStore(root)
  await store.init()
  const provider = normalizeProvider({ name: '某家', api: 'openai-completions', baseURL: `http://127.0.0.1:${model.address().port}/v1`, apiKey: 'sk-test', models: [{ id: 'm1' }] })
  await store.saveProviders([provider])
  await store.saveSettings({ privacyNotice: 1, model: `${provider.id}/m1`, subscription: 'off', autoContinue: false })
  const card = normalizeCard({ name: '茶馆', first_mes: '雨还在下。' })
  await store.saveCard(card)
  const other = await createChat(store, card.id)
  const chat = await createChat(store, card.id)
  await store.saveChat({ ...chat, title: '这一段' })
  await store.saveChat({ ...other, title: '另一段' }, { keepTime: true })
  // The same port each time: what the browser keeps is by the address.
  let port = 0
  const start = async () => {
    child = spawn(process.execPath, [SERVER, root, '', String(port)], { stdio: ['ignore', 'pipe', 'inherit'] })
    let out = ''
    port = await new Promise((resolve, reject) => {
      child.once('exit', () => reject(new Error('the server went: ' + out)))
      child.stdout.on('data', part => {
        out += part
        const line = out.split('\n').find(one => one.startsWith('{"port"'))
        if (line && out.includes('\n')) resolve(JSON.parse(line).port)
      })
    })
  }
  const words = () => readFile(path.join(root, 'turns', `${chat.id}.txt`), 'utf8').catch(() => '')
  const [box, input] = ["document.querySelector('#transcript')", "document.querySelector('#input')"]
  const type = text => page.evaluate(`{ ${input}.value = ${JSON.stringify(text)}; ${input}.dispatchEvent(new Event('input')) }`)
  const kept = "Object.keys(localStorage).filter(name => name.startsWith('cicatavern.device.')).length"
  const open = async title => {
    await page.evaluate(`[...document.querySelectorAll('#chat-list li')].find(row => row.textContent.includes(${JSON.stringify(title)})).querySelector('button, .item-main, .title')?.click()`)
    await page.until(`document.querySelector('#chat-title')?.textContent.includes(${JSON.stringify(title)})`, 10000)
  }
  const shot = async (name, width = 1280, height = 850) => {
    if (!process.env.KEEP_SHOTS) return
    await page.resize(width, height)
    await page.evaluate('new Promise(done => setTimeout(done, 500))')
    const { data } = await page.cdp('Page.captureScreenshot', { format: 'png' })
    await writeFile(path.join(process.env.KEEP_SHOTS, `${name}.png`), Buffer.from(data, 'base64'))
    await page.resize(1280, 850)
  }

  await start()
  page = await openPage(`http://127.0.0.1:${port}/?mute`, { width: 1280, height: 850 })
  await page.evaluate('window.confirm = () => true')
  await page.until(`${box}.textContent.includes('雨还在下')`)
  // Typed, and the page loaded again; each chat its own.
  await open('这一段')
  await type('敲门')
  await page.until(`${kept} === 1`, 5000)
  await page.cdp('Page.reload')
  await page.until(`${input}?.value === '敲门'`, 20000)
  await open('另一段')
  assert.equal(await page.evaluate(`${input}.value`), '')
  await open('这一段')
  await page.until(`${input}.value === '敲门'`, 5000)

  await page.evaluate("document.querySelector('#send').click()")
  for (const end = Date.now() + 15000; !(await words()).includes('手里还');) {
    if (Date.now() > end) assert.fail('not on disk')
    await new Promise(done => setTimeout(done, 50))
  }
  await kill()
  await start()
  await page.cdp('Page.navigate', { url: `http://127.0.0.1:${port}/?mute` })
  await page.until(`${box}?.textContent.includes('应用中途关掉了，没写完')`, 30000)
  assert.ok(await page.evaluate(`${box}.textContent.includes('她推开门，手里还') && ${box}.textContent.includes('敲门')`))
  await page.until(`${kept} === 0`, 5000)
  assert.equal(await page.evaluate(`${input}.value`), '', 'sent: it is in the story, not in the box again')
  await shot('closed-desktop')
  await shot('closed-phone', 390, 844)

  // Nothing written of the next: the words come back into the box.
  await type('进去看看')
  await page.evaluate("document.querySelector('#send').click()")
  for (const end = Date.now() + 15000; answers.length;) {
    if (Date.now() > end) assert.fail('not asked')
    await new Promise(done => setTimeout(done, 50))
  }
  await kill()
  await start()
  await page.cdp('Page.navigate', { url: `http://127.0.0.1:${port}/?mute` })
  await page.until(`${input}?.value === '进去看看'`, 30000)
  await type('')
  await page.until(`${kept} === 0`, 5000)
  // 继续生成 from the one cut off.
  await page.clickWhen(`[...${box}.querySelectorAll('button')].find(one => one.offsetParent && one.textContent.trim() === '继续生成')`)
  await page.until(`${box}.textContent.includes('手里还提着灯笼。') && !${box}.textContent.includes('应用中途关掉了')`, 20000)

  // The page left open while the app goes and comes back: the words were back in the box, and are in the story now.
  await page.until("document.querySelector('#stop').hidden", 10000)
  answers.push(['灯笼晃了晃，', '影子'])
  await type('跟上她')
  await page.evaluate("document.querySelector('#send').click()")
  for (const end = Date.now() + 15000; !(await words()).includes('影子');) {
    if (Date.now() > end) assert.fail('not on disk')
    await new Promise(done => setTimeout(done, 50))
  }
  await kill()
  await page.until(`${input}.value === '跟上她'`, 15000)
  await start()
  await page.until(`${box}.textContent.includes('应用中途关掉了，没写完')`, 40000)
  await page.until(`${input}.value === '' && ${kept} === 0`, 5000)
})

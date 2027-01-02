// The creator kit's sample of a card with a stage (creator-kit/templates/card-stage): packed by the kit's own command,
// imported, and played as its README says. Beside the story, its attached files read; what is done in the picture seen at
// once, over the input box and by the model; typed instead, it counts too; stopped while it cannot be seen.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { execFile } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { buildTool } from '../scripts/creator-kit.mjs'
import { zipEntries } from '../web/shared/zip.js'
import { browserPath, openPage } from './browser-page.mjs'
import { instance } from './sync-helpers.mjs'

const skip = browserPath() ? false : 'no Chrome or Edge on this machine'
const FOLDER = fileURLToPath(new URL('../creator-kit/templates/card-stage', import.meta.url))

test('packed with its files, played beside the story by hand and by words', { skip, timeout: 60000 }, async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 'kit-stage-'))
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5 }))
  const { file: tool } = await buildTool({ out: path.join(dir, 'cica-workshop.mjs') })
  const { stdout } = await promisify(execFile)(process.execPath, [tool, 'pack', FOLDER, '--out', path.join(dir, 'stage.cicapack'), '--json'])
  assert.deepEqual(JSON.parse(stdout).findings.filter(found => found.level !== 'info').map(found => found.code), ['pack-files'])
  const packed = await readFile(path.join(dir, 'stage.cicapack'))
  const names = zipEntries(packed).map(one => one.name)
  assert.deepEqual(names.filter(name => name.startsWith('files/')).sort(), ['files/bell.wav', 'files/scene.json'])
  assert.ok(!names.includes('stage.js') && !names.includes('README.md'))
  const sent = []
  const model = createServer(async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    sent.push(JSON.parse(body).messages.at(-1).content)
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ choices: [{ message: { content: `风更大了。${sent.length}` }, finish_reason: 'stop' }], usage: { prompt_tokens: 1, completion_tokens: 1 } }))
  })
  await new Promise(resolve => model.listen(0, '127.0.0.1', resolve))
  t.after(() => { model.closeAllConnections(); model.close() })
  const app = await instance(t)
  const provider = await app.ok('/api/providers', { method: 'POST', body: { name: '本机', api: 'openai-completions', baseURL: `http://127.0.0.1:${model.address().port}/v1`, apiKey: 'sk-test', models: ['writer'] } })
  await app.ok('/api/settings', { method: 'PUT', body: { privacyNotice: 1, model: `${provider.id}/writer`, autoFillChoices: false } })
  const pack = await (await fetch(`${app.base}/api/card-packs`, { method: 'POST', headers: { 'content-type': 'application/zip', 'x-agent-tavern': '1' }, body: packed })).json()
  const card = await app.ok('/api/cards/import', { method: 'POST', body: { pack: pack.pack } })
  assert.equal(card.arrived.files, 2)
  await app.ok('/api/chats', { method: 'POST', body: { cardId: card.id } })
  const page = await openPage('about:blank', { width: 1280, height: 820, network: true, oneProcess: true })
  t.after(() => page.close())
  // How often it draws, and what its window says: asked of the frame itself.
  await page.cdp('Page.addScriptToEvaluateOnNewDocument', { source: `if (window !== top) {
    let frames = 0
    const raf = requestAnimationFrame
    window.requestAnimationFrame = fn => raf(time => { frames++; fn(time) })
    addEventListener('message', ({ data }) => { if (data?.look) parent.postMessage({ looked: { frames, words: document.querySelector('.tower p')?.textContent ?? '', off: [...document.querySelectorAll('.tower button')].filter(one => one.disabled).map(one => one.textContent).join() } }, '*') })
  } else addEventListener('message', ({ data }) => { if (data?.looked) window.looked = data.looked })` })
  await page.cdp('Page.navigate', { url: `${app.base}/?mute` })
  await page.clickWhen("[...document.querySelectorAll('button.script-btn')].find(one => one.textContent === '上灯塔')", 15000)
  const look = async () => {
    await page.evaluate("window.looked = null, document.querySelector('iframe.script-frame').contentWindow.postMessage({ look: 1 }, '*')")
    return page.once('window.looked', 'window.looked', 5000)
  }
  const until = async right => {
    let seen
    for (let i = 0; i < 80; i++) {
      seen = await look()
      if (right(seen)) return seen
      await new Promise(resolve => setTimeout(resolve, 100))
    }
    assert.fail(JSON.stringify(seen))
  }
  await page.until("document.querySelector('.script-layer.split iframe.shown')", 10000)
  await until(seen => seen.words.includes('没拆的信') && seen.frames > 3)
  // The letter, where the scene says it lies.
  const box = await page.evaluate("(({ left, top, width, height }) => ({ left, top, width, height }))(document.querySelector('iframe.script-frame').getBoundingClientRect())")
  for (const type of ['mousePressed', 'mouseReleased']) await page.cdp('Input.dispatchMouseEvent', { type, x: box.left + box.width * 0.3, y: box.top + (box.height - 100) * 0.83, button: 'left', clickCount: 1 })
  await until(seen => seen.off === '拆信' && seen.words.includes('今晚别等我'))
  await page.until("document.querySelector('.act-chip span')?.textContent === '拆了信'", 5000)
  if (process.env.SCREENSHOTS) await writeFile(path.join(process.env.SCREENSHOTS, 'card-stage.png'), await page.screenshot())
  const send = async words => {
    const n = sent.length + 1
    await page.evaluate(`(box => { box.value = ${JSON.stringify(words)}; box.dispatchEvent(new Event('input', { bubbles: true })) })(document.querySelector('#input'))`)
    await page.clickWhen("document.querySelector('#send:not([disabled])')", 8000)
    await page.until(`document.querySelector('#transcript').textContent.includes('风更大了。${n}')`, 10000)
  }
  await send('是谁写的？')
  assert.match(sent[0], /拆开了桌上那封信/)
  // By words alone.
  await send('点灯。')
  await until(seen => seen.off === '拆信,点灯')
  assert.ok(page.requests.some(one => /card-files\/.*\.json/.test(one.url)))
  // Put away: not drawn.
  await page.clickWhen("[...document.querySelectorAll('.script-window-tools button')].find(one => one.textContent === '收起')")
  await new Promise(resolve => setTimeout(resolve, 300))
  const { frames } = await look()
  await new Promise(resolve => setTimeout(resolve, 600))
  assert.ok((await look()).frames - frames <= 1)
  assert.deepEqual(page.errors ?? [], [])
})

// 提前合成 in the visual novel (web/vn.js, web/media.js, web/voice-ahead.js): while a line is read the next ones are
// synthesised, in the voices they are read in, each asked for once; what is not used is given up. In a real browser
// (skipped where there is no Chrome or Edge); /api/tts is answered in the page, when the test says so.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { cleanMedia } from '../server/media.mjs'
import { normalizeProvider } from '../server/providers.mjs'
import { browserPath, openPage } from './browser-page.mjs'

const options = { skip: !browserPath() && 'no Chrome or Edge here', timeout: 180000 }

const SILENCE = (() => {
  const head = Buffer.alloc(44)
  head.write('RIFF', 0)
  head.writeUInt32LE(36 + 800, 4)
  head.write('WAVEfmt ', 8)
  for (const [at, size, value] of [[16, 4, 16], [20, 2, 1], [22, 2, 1], [24, 4, 8000], [28, 4, 8000], [32, 2, 1], [34, 2, 8]]) head.writeUIntLE(value, at, size)
  head.write('data', 36)
  head.writeUInt32LE(800, 40)
  return Buffer.concat([head, Buffer.alloc(800, 128)]).toString('base64')
})()

// 路人 is nobody in the cast, whose lines are not read (名册外的人: 不读).
// Long enough that no more lines are made ahead than asked for (AHEAD_SECONDS); the test goes by each one's first words.
const REST = '桥下的船一只接一只摇过去，灯影在水里晃了又晃。'
const STORY = [`【江离|平静】“第一句。${REST}”`, `【裴昭|平静】“第二句。${REST}”`, `【路人|平静】“让一让。”`, `【江离|平静】“第三句。${REST}”`, `【裴昭|平静】“第四句。${REST}”`, `【江离|平静】“第五句。${REST}”`, `【裴昭|平静】“第六句。${REST}”`].join('\n\n')

/** The page on that story's first line, 朗读 off. `reply`: what the model writes next, its second half once `hold` is over. */
async function stage(t, { prefs = {}, defaultVoice = null, reply = null, hold = null, story = STORY } = {}) {
  const model = createServer(async (req, res) => {
    for await (const part of req) void part
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    const say = (content, end = null) => res.write(`data: ${JSON.stringify({ choices: [{ index: 0, delta: content ? { content } : {}, finish_reason: end }] })}\n\n`)
    say(reply[0])
    await hold
    say(reply[1])
    say('', 'stop')
    res.end('data: [DONE]\n\n')
  })
  await new Promise(resolve => model.listen(0, '127.0.0.1', resolve))
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'vn-read-ahead-'))
  const app = createApp({ dataRoot, proxy: 'off', edition: 'release' })
  const listening = await app.listen({ port: 0 })
  t.after(async () => {
    app.network.stop()
    for (const server of [listening, model]) {
      server.closeAllConnections?.()
      server.close()
    }
    await rm(dataRoot, { recursive: true, force: true, maxRetries: 5 })
  })
  const root = `http://127.0.0.1:${listening.address().port}`
  const call = async (pathname, method, body) => {
    const res = await fetch(`${root}${pathname}`, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: JSON.stringify(body) })
    const value = await res.json()
    assert.ok(res.ok, `${method} ${pathname}: ${JSON.stringify(value)}`)
    return value
  }
  const provider = normalizeProvider({ name: '本机', api: 'openai-completions', baseURL: `http://127.0.0.1:${model.address().port}/v1`, apiKey: 'sk-local', models: ['writer'] })
  await app.store.saveProviders([provider])
  const voice = name => `openai:${provider.id}:${name}`
  await app.store.saveSettings({ privacyNotice: 1, model: `${provider.id}/writer`, webFonts: false, media: cleanMedia({ ttsProvider: provider.id, ttsVoices: 'nova\nalloy\necho', defaultVoice: defaultVoice ?? voice('nova') }) })
  const data = { name: '断桥', description: '两个人在桥上重逢。', personality: '', scenario: '', mes_example: '', tags: [], creator: '', creator_notes: '', first_mes: story }
  const card = await call('/api/cards/import', 'POST', { filename: 'x.json', data: Buffer.from(JSON.stringify({ spec: 'chara_card_v2', spec_version: '2.0', data })).toString('base64') })
  await call(`/api/cards/${card.id}/media`, 'PUT', { otherVoice: '-', roster: [{ name: '江离', kind: 'girl', looks: 'black hair' }, { name: '裴昭', kind: 'boy', looks: 'black hair', ...(defaultVoice ? {} : { voice: voice('alloy') }) }] })
  // Two chats: the one made last opens.
  for (let i = 0; i < 2; i++) await call('/api/chats', 'POST', { cardId: card.id })
  const page = await openPage(`${root}/?mute`, { width: 1100, height: 760 })
  t.after(() => page.close())
  const kept = { vnMode: [card.id], vnRulesOffer: { never: true }, vnPresetOffer: 'never', vnTried: true, look: { look: 'glass' }, vnPrefs: { speed: 'instant', newScene: 'off', newSprite: 'off', image: false, read: false, ...prefs } }
  await page.cdp('Page.addScriptToEvaluateOnNewDocument', { source: `if (window === top) {
    if (!sessionStorage.getItem('seeded')) {
      sessionStorage.setItem('seeded', 'yes')
      for (const [k, v] of Object.entries(${JSON.stringify(kept)})) localStorage.setItem('cicatavern.' + k, JSON.stringify(v))
    }
    window.__asks = []; window.__hold = false; window.__fail = []; window.__urls = new Set(); window.__here = []
    const { createObjectURL, revokeObjectURL } = URL
    URL.createObjectURL = blob => { const url = createObjectURL.call(URL, blob); if (blob.type === 'audio/wav') __urls.add(url); return url }
    URL.revokeObjectURL = url => { __urls.delete(url); revokeObjectURL.call(URL, url) }
    const ask = window.fetch
    window.fetch = (url, options) => {
      if (!String(url).endsWith('/api/tts')) return ask(url, options)
      const { text: whole, voice, fresh } = JSON.parse(options.body)
      const text = whole.split('。')[0] + '。'
      const one = { text, voice: voice.split(':').at(-1), fresh, state: 'open' }
      __asks.push(one)
      return new Promise((resolve, reject) => {
        options.signal.addEventListener('abort', () => { if (one.state === 'open') one.state = 'aborted'; reject(new DOMException('', 'AbortError')) })
        one.go = () => {
          if (one.state !== 'open') return
          const failing = __fail.indexOf(text)
          if (failing >= 0) { __fail.splice(failing, 1); one.state = 'failed'; return resolve(new Response('{"error":"音色坏了"}', { status: 502 })) }
          one.state = 'done'
          resolve(new Response(Uint8Array.from(atob('${SILENCE}'), c => c.charCodeAt(0)), { headers: { 'content-type': 'audio/wav' } }))
        }
        if (!__hold) one.go()
      })
    }
  }` })
  await page.evaluate('window.__before = true; location.reload()')
  await page.clickWhen(`!window.__before && document.documentElement.dataset.edition && [...document.querySelectorAll('#card-list li')].find(li => li.textContent.includes('断桥'))`)
  await page.until(`document.querySelector('.stage.vn-on') && document.querySelector('.vn-text:not(.vn-ruler) p')`)
  const key = k => page.evaluate(`document.body.dispatchEvent(new KeyboardEvent('keydown', { key: '${k}', bubbles: true, cancelable: true }))`)
  const says = words => page.until(`document.querySelector('.vn-text:not(.vn-ruler)').textContent.includes('${words}')`)
  /** On to the line that says it. */
  const next = async words => {
    await key('ArrowRight')
    await says(words)
  }
  const asks = () => page.evaluate(`__asks.map(one => one.text + ' ' + one.voice + ' ' + one.state)`)
  /** What has been asked for once the page has nothing more to do. */
  const quiet = async () => {
    await new Promise(resolve => setTimeout(resolve, 400))
    return asks()
  }
  const go = () => page.evaluate(`__asks.filter(one => one.state === 'open').forEach(one => one.go())`)
  const reset = (hold = false) => page.evaluate(`__asks.length = 0; __hold = ${hold}`)
  const readSwitch = on => page.clickWhen(`document.querySelector('button[title^="逐句朗读"][aria-pressed="${!on}"]')`)
  for (let i = 0; i < 8; i++) await key('ArrowLeft')
  await says(story === STORY ? '第一句' : '走了')
  // A page nobody has touched may not play a sound.
  await page.cdp('Runtime.evaluate', { expression: 'true', userGesture: true })
  return { page, key, says, next, asks, quiet, go, reset, readSwitch }
}

const player = `document.querySelector('#player').dataset.state`

test('the next line is synthesised while one is read, asked for once, and a failure is told only when its line comes', options, async t => {
  const { page, next, asks, quiet, go, reset, readSwitch, key, says } = await stage(t)
  await page.evaluate('__hold = true')
  await readSwitch(true)
  assert.deepEqual(await quiet(), ['第一句。 nova open'], 'the line on screen first')
  await go()
  await page.until('__asks.length === 2')
  assert.deepEqual(await quiet(), ['第一句。 nova done', '第二句。 alloy open'], 'one ahead, in its own speaker’s voice')
  // It comes to be read while still being made: the same request.
  await next('第二句')
  assert.equal(await page.evaluate(player), 'loading')
  assert.deepEqual(await quiet(), ['第一句。 nova done', '第二句。 alloy open'])
  await go()
  // 不读 between them does not count as a line.
  await page.until('__asks.length === 3')
  assert.deepEqual(await quiet(), ['第一句。 nova done', '第二句。 alloy done', '第三句。 nova open'])
  await go()
  await page.until(`${player} === ''`)
  await next('让一让')
  await next('第三句')
  await page.until(`__asks.length === 4 && ${player} === ''`)
  assert.equal((await asks()).filter(one => one.startsWith('第三句')).length, 1)

  // Failing ahead: nothing said; tried again when the line comes, and that works.
  await reset()
  await key('ArrowLeft')
  await says('让一让')
  await page.evaluate(`__fail = ['第四句。']`)
  await next('第三句')
  await page.until(`__asks.some(one => one.state === 'failed') && ${player} === ''`)
  assert.equal(await page.evaluate(`document.getElementById('toast').hidden || !document.getElementById('toast').textContent.includes('音色坏了')`), true)
  await next('第四句')
  await page.until(`__asks.filter(one => one.text === '第四句。').map(one => one.state).join() === 'failed,done'`)
  // Failing both times: then it is said.
  await page.until(`__asks.some(one => one.text === '第五句。' && one.state === 'done') && ${player} === ''`)
  await page.evaluate(`__fail = ['第六句。', '第六句。']`)
  await next('第五句')
  await page.until(`__asks.some(one => one.text === '第六句。' && one.state === 'failed')`)
  await next('第六句')
  await page.until(`document.getElementById('toast').textContent.includes('音色坏了')`)
  assert.equal((await quiet()).filter(one => one.startsWith('第六句')).length, 2)
})

test('three ahead: a line passed over costs none of the others; 关 asks for nothing; 重新合成 only the line read', options, async t => {
  const { page, next, asks, quiet, reset, readSwitch, key } = await stage(t, { prefs: { readAhead: '3' } })
  const texts = async () => (await asks()).map(one => one.split(' ')[0])
  await readSwitch(true)
  await page.until('__asks.length === 4')
  assert.deepEqual((await quiet()).map(one => one.split(' ')[0]), ['第一句。', '第二句。', '第三句。', '第四句。'])
  for (const words of ['第二句', '让一让', '第三句']) await next(words)
  await page.until(`__asks.length === 6 && ${player} === ''`)
  assert.deepEqual(await texts(), ['第一句。', '第二句。', '第三句。', '第四句。', '第五句。', '第六句。'], 'each once')

  // 重新合成 while it is read (held there, its sound never over): that line anew, the ones ahead kept.
  await page.evaluate(`window.__play = HTMLMediaElement.prototype.play; HTMLMediaElement.prototype.play = () => new Promise(() => {}); 0`)
  await key('ArrowLeft')
  await key('ArrowLeft')
  await page.until(`${player} === 'playing' && document.querySelector('.vn-text:not(.vn-ruler)').textContent.includes('第二句')`)
  await quiet()
  await reset()
  await page.evaluate(`document.getElementById('player-redo').click()`)
  await page.until(`__asks.length > 0 && ${player} === 'playing'`)
  assert.deepEqual(await quiet(), ['第二句。 alloy done'])
  assert.equal(await page.evaluate('__asks[0].fresh'), true)
  await page.evaluate(`HTMLMediaElement.prototype.play = __play; document.getElementById('player-stop').click()`)

  // 关, in the menu beside 朗读.
  await page.clickWhen(`document.querySelector('.vn-more[title^="朗读设置"]')`)
  await page.clickWhen(`[...document.querySelectorAll('.vn-pop-own .seg button')].find(b => b.textContent === '关')`)
  assert.equal(await page.evaluate(`JSON.parse(localStorage.getItem('cicatavern.vnPrefs')).readAhead`), '0')
  assert.match(await page.evaluate(`document.querySelector('.vn-pop-own').textContent`), /没听到的句子也会计费/)
  await page.until(`${player} === ''`)
  assert.equal(await page.evaluate('__urls.size'), 0, 'what was ready is let go of')
  await reset()
  await next('让一让')
  await next('第三句')
  await page.until(`__asks.length === 1 && ${player} === ''`)
  assert.deepEqual(await quiet(), ['第三句。 nova done'])
})

test('朗读 off, another voice, 快进, another chat, leaving: what was not used is given up, nothing kept', options, async t => {
  const { page, next, asks, quiet, go, reset, readSwitch, key, says } = await stage(t)
  /** On the first line, read, the second under way. */
  const underWay = async () => {
    await reset(true)
    await readSwitch(true)
    await page.until('__asks.length === 1')
    await go()
    await page.until('__asks.length === 2')
    assert.deepEqual(await asks(), ['第一句。 nova done', '第二句。 alloy open'])
  }
  const givenUp = async why => {
    await page.until(`__asks[1].state === 'aborted' && ${player} === '' && __urls.size === 0`).catch(error => assert.fail(`${why}: ${error.message}`))
    assert.equal((await quiet()).length, 2, why)
  }
  await underWay()
  await readSwitch(false)
  await givenUp('朗读 off')

  // Finished and never heard: its address goes.
  await reset()
  await readSwitch(true)
  await page.until(`__asks.length === 2 && __asks[1].state === 'done' && ${player} === '' && __urls.size === 1`)
  await readSwitch(false)
  await page.until('__urls.size === 0')

  // 裴昭 in another voice, picked in the menu while his line is under way.
  await underWay()
  await page.clickWhen(`document.querySelector('.vn-more[title^="朗读设置"]')`)
  await page.until(`document.querySelector('.vn-pop-shared select')`)
  await page.until(`(() => { const select = [...document.querySelectorAll('.vn-pop-shared select')].find(one => one.value.endsWith(':alloy')); if (!select) return false; select.value = [...select.options].find(one => one.value.endsWith(':echo')).value; select.dispatchEvent(new Event('change', { bubbles: true })); return true })()`)
  await page.until('__asks.length === 3')
  assert.deepEqual(await quiet(), ['第一句。 nova done', '第二句。 alloy aborted', '第二句。 echo open'])
  await key('Escape')
  await readSwitch(false)
  await page.until(`__asks[2].state === 'aborted' && __urls.size === 0`)

  // 快进 over what was read: nothing ahead meanwhile, the line it stops at is read again.
  await reset()
  for (const words of ['第二句', '让一让', '第三句', '第四句']) await next(words)
  for (let i = 0; i < 4; i++) await key('ArrowLeft')
  await says('第一句')
  await readSwitch(true)
  await page.until(`__asks.length === 2 && ${player} === ''`)
  await reset(true)
  await page.clickWhen(`document.querySelector('.vn-fast')`)
  await says('第四句')
  await page.until('__asks.length > 0')
  assert.deepEqual(await quiet(), ['第四句。 echo open'])
  await go()
  await page.until('__asks.length === 2')
  assert.deepEqual(await asks(), ['第四句。 echo done', '第五句。 nova open'])

  // Another chat of the card, then out of the mode.
  await page.until(`${player} === ''`)
  await page.click('#chat-list > li:not(.active)')
  await page.until(`__asks[1].state === 'aborted' && __asks.length === 3`)
  await says('第一句')
  await go()
  await page.until('__asks.length === 4')
  assert.deepEqual((await asks()).slice(2), ['第一句。 nova done', '第二句。 echo open'])
  await page.until(`${player} === ''`)
  await page.evaluate(`document.getElementById('vn-toggle').click()`)
  await page.until(`!document.querySelector('.stage.vn-on') && __asks[3].state === 'aborted' && __urls.size === 0`)
  assert.equal((await quiet()).length, 4)
})

test('a reply being written: only lines written to their end are made ahead; another reply drops the old one’s', options, async t => {
  let release
  const hold = new Promise(resolve => { release = resolve })
  const { page, go, reset, readSwitch, quiet, key, says } = await stage(t, { prefs: { readAhead: '3' }, hold, reply: ['【江离|平静】“新一句。”\n\n【裴昭|平静】“新两句。”\n\n【江离|平静】“新三句，还没有', '写完。”\n\n【裴昭|平静】“新四句。”'] })
  t.after(() => release())
  await reset(true)
  await readSwitch(true)
  await go()
  await page.until('__asks.length === 2')
  await page.until(`(() => { const box = document.getElementById('input'); if (box.disabled || document.getElementById('send').disabled) return false; box.value = '走吧。'; box.dispatchEvent(new Event('input', { bubbles: true })); document.getElementById('send').click(); return true })()`)
  await page.until(`__asks[1].state === 'aborted'`)
  await says('新一句')
  await page.evaluate(`__hold = false`)
  await go()
  await page.until(`__asks.some(one => one.text === '新两句。' && one.state === 'done')`)
  const texts = list => list.map(one => one.split(' ')[0]).filter(text => text.startsWith('新'))
  assert.deepEqual(texts(await quiet()), ['新一句。', '新两句。'], 'the third is still being written')
  release()
  await page.until(`__asks.some(one => one.text === '新四句。' && one.state === 'done')`)
  assert.deepEqual(texts(await quiet()), ['新一句。', '新两句。', '新三句，还没有写完。', '新四句。'])
  await key('ArrowRight')
  await says('新两句')
  assert.equal(texts(await quiet()).length, 4)
})

test('同时合成: off at first; on, the next lines go along with the one being read, each still once', options, async t => {
  const { page, next, quiet, go, readSwitch } = await stage(t, { prefs: { readAhead: '3' } })
  await page.evaluate('__hold = true')
  await readSwitch(true)
  assert.deepEqual(await quiet(), ['第一句。 nova open'], 'off: one at a time')
  await page.clickWhen(`document.querySelector('.vn-more[title^="朗读设置"]')`)
  const row = `[...document.querySelectorAll('.vn-pop-own .vn-library-mode')].find(one => one.textContent.startsWith('同时合成'))`
  assert.equal(await page.until(`${row}?.querySelector('[aria-pressed="true"]').textContent`), '关')
  await page.clickWhen(`[...${row}.querySelectorAll('button')].find(b => b.textContent === '3 句')`)
  await page.until('__asks.length === 3')
  assert.deepEqual(await quiet(), ['第一句。 nova open', '第二句。 alloy open', '第三句。 nova open'], 'three with the one being read')
  await go()
  await page.until('__asks.length === 4')
  await next('第二句')
  await go()
  await page.until(`__asks.some(one => one.text === '第五句。')`)
  await go()
  const texts = (await quiet()).map(one => one.split(' ')[0])
  assert.equal(new Set(texts).size, texts.length, 'each once')
  if (process.env.SCREENSHOTS) {
    await page.resize(375, 780)
    await quiet()
    await writeFile(path.join(process.env.SCREENSHOTS, 'read-ahead.png'), await page.screenshot())
  }
})

test('short lines: more of them made ahead, until there is something to listen to', options, async t => {
  const { page, quiet, readSwitch } = await stage(t, { story: ['走了。', '嗯。', '好。', '走吧。', `那就过桥。${REST}`, '等等。'].map((text, i) => `【${i % 2 ? '裴昭' : '江离'}|平静】“${text}”`).join('\n\n') })
  await readSwitch(true)
  await page.until('__asks.length === 5')
  assert.deepEqual((await quiet()).map(one => one.split(' ')[0]), ['走了。', '嗯。', '好。', '走吧。', '那就过桥。'], 'not the one after the long one')
})

test('the browser’s own voices: nothing to make ahead', options, async t => {
  const { page, next, quiet, readSwitch } = await stage(t, { defaultVoice: 'browser:自带', prefs: { readAhead: '3' } })
  await page.evaluate(`speechSynthesis.speak = utterance => { __here.push(utterance.text); setTimeout(() => utterance.onend?.(), 20) }; speechSynthesis.cancel = () => {}`)
  await readSwitch(true)
  await next('第二句')
  await page.until('__here.length === 2')
  assert.deepEqual(await quiet(), [])
})

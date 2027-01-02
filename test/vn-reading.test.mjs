// Reading in the visual novel (plans/43): the HUD in pages (web/vn-hud.js), the text box filled line after line
// (接着写), and a whole reply on one page (全文, web/vn-page.js), in a real browser (skipped where there is no Chrome or
// Edge). What is read is a line whichever way the box shows it: the same voices, faces, saves and places to go back to.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { deflateSync } from 'node:zlib'
import { createApp } from '../server/http.mjs'
import { cleanMedia } from '../server/media.mjs'
import { normalizeProvider } from '../server/providers.mjs'
import { browserPath, openPage } from './browser-page.mjs'

const NO_BROWSER = !browserPath() && 'no Chrome or Edge here'

// A figure on white, its body in a colour of its own: cut out, the colour says which of the pictures stands there.
function figure(colour, width = 160, height = 320) {
  const crc = bytes => {
    let c = 0xffffffff
    for (const byte of bytes) {
      c ^= byte
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    }
    return (c ^ 0xffffffff) >>> 0
  }
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
    const [size, tail] = [Buffer.alloc(4), Buffer.alloc(4)]
    size.writeUInt32BE(data.length)
    tail.writeUInt32BE(crc(body))
    return Buffer.concat([size, body, tail])
  }
  const rows = Buffer.alloc((width * 3 + 1) * height, 255)
  for (let y = 0; y < height; y++) {
    rows[y * (width * 3 + 1)] = 0
    for (let x = 0; x < width; x++) {
      const head = Math.hypot(x - width / 2, y - height * 0.2) < width * 0.16
      const body = y > height * 0.32 && Math.abs(x - width / 2) < width * 0.26
      if (head || body) colour.forEach((value, i) => { rows[y * (width * 3 + 1) + 1 + x * 3 + i] = value })
    }
  }
  const size = Buffer.alloc(13)
  size.writeUInt32BE(width, 0)
  size.writeUInt32BE(height, 4)
  size.set([8, 2, 0, 0, 0], 8)
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', size), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))])
  return `data:image/png;base64,${png.toString('base64')}`
}

// A breath of nothing, as a WAV: what every line is read as here.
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

// The card's own page: it tells the page each time it starts, and that it is still running.
const WIDGET = `<html><body><p id="o">小窗</p><script>
const me = Math.random().toString(36).slice(2);
parent.postMessage({ probe: 'start', me }, '*');
setInterval(() => parent.postMessage({ probe: 'beat', me }, '*'), 60);
</script></body></html>`
const STORY = `<time_box>八月初十 戌时｜临川·廊桥｜雨后</time_box>
她接过信，指腹在火漆上停了一下，没有立刻拆。

桥下有船摇过去，橹声一下一下，把河面的灯影搅成碎金。江离等船过了桥洞，才挑开火漆，抽出里面薄薄一页纸。

【江离|微笑】“这字迹……”她把信纸对着灯笼照了照。

【江离|生气】“写信的人，三年前就该死了。”

茶楼里忽然静了一瞬。说书先生的醒木落下来，满堂又哄笑起来，没有人往廊桥这边看。

\`\`\`html
${WIDGET}
\`\`\`

她从袖中取出那枚白子，轻轻按在信封的火漆上。大小、缺口，分毫不差。

【江离|微笑】“别回头。”她把信塞进你手里，指尖冰凉。

<UpdateVariable>
_.set('江离.好感', 64, 69);//信任
_.set('主角.体力', 72, 66);
</UpdateVariable>

<choices>
A. 跟她从后门走
B. 翻过栏杆【检定|灵巧|DC12】
C. 拔刀迎上去【战斗|黑衣人:杂兵】
D. 问她沈观是谁
</choices>`

const meter = (p, label) => ({ path: p, label, show: 'meter', min: 0, max: 100 })
const CARD = { spec: 'chara_card_v2', spec_version: '2.0', data: {
  name: '江离', description: '棋馆旧主。', personality: '', scenario: '', mes_example: '', tags: [], creator: '', creator_notes: '', first_mes: '雨刚停。\n\n【江离|平静】“你来晚了。”',
  character_book: { entries: [{ id: 0, comment: '[InitVar]', keys: [], constant: true, enabled: false, insertion_order: 100, content: '江离:\n  好感: 64\n  信任: 38\n  戒心: 55\n  心情: 警觉，又有一点压不住的好奇，像在等一个迟到了三年的答案\n主角:\n  体力: 72\n  内力: 40\n  铜钱: 120\n  声望: 18\n  线索: 2\n世界:\n  时间: 戌时\n  天气: 雨后\n  追兵: 12' }] },
  extensions: { cicatavern: { status_bar: { title: '江离', fields: [
    meter('江离.好感', '好感'), meter('江离.信任', '信任'), meter('江离.戒心', '戒心'), { path: '江离.心情', label: '心情', show: 'text' },
    meter('主角.体力', '体力'), meter('主角.内力', '内力'), { path: '主角.铜钱', label: '铜钱', show: 'number' }, { path: '主角.声望', label: '声望', show: 'number' }, { path: '主角.线索', label: '线索', show: 'number' },
    { path: '世界.时间', label: '时间', show: 'text' }, { path: '世界.天气', label: '天气', show: 'text' }, meter('世界.追兵', '追兵'),
  ] } } },
} }
const PATHS = CARD.data.extensions.cicatavern.status_bar.fields.map(field => field.path)

/** The app with that card, its two faces and one round written by a model of our own; the page on it, in the visual novel. */
async function reading(t, { prefs = {}, hud = null, level = 'off', width = 1280, height = 860, look = 'glass', paced = null, story = STORY, regex = [] } = {}) {
  const fake = createServer(async (req, res) => {
    let raw = ''
    for await (const part of req) raw += part
    if (!JSON.parse(raw || '{}').stream) {
      res.writeHead(200, { 'content-type': 'application/json' })
      return res.end(JSON.stringify({ model: 'm', choices: [{ message: { content: story }, finish_reason: 'stop' }], usage: { prompt_tokens: 1, completion_tokens: 1 } }))
    }
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    const say = (content, end = null) => res.write(`data: ${JSON.stringify({ choices: [{ index: 0, delta: content ? { content } : {}, finish_reason: end }], ...(end ? { usage: { prompt_tokens: 1, completion_tokens: 1 } } : {}) })}\n\n`)
    // Held halfway while the test looks at a reply being written.
    if (paced) {
      say(story.slice(0, 190))
      await paced.hold
    }
    // A few characters at a time, as a model writes.
    if (paced?.pieces) for (let i = 190; i < story.length; i += 6) {
      say(story.slice(i, i + 6))
      await new Promise(resolve => setTimeout(resolve, 12))
    } else say(paced ? story.slice(190) : story)
    say('', 'stop')
    res.end('data: [DONE]\n\n')
  })
  await new Promise(resolve => fake.listen(0, '127.0.0.1', resolve))
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'vn-reading-'))
  const app = createApp({ dataRoot, proxy: 'off', edition: 'release' })
  const listening = await app.listen({ port: 0 })
  t.after(async () => {
    app.network.stop()
    listening.closeAllConnections?.()
    listening.close()
    fake.closeAllConnections?.()
    fake.close()
    await rm(dataRoot, { recursive: true, force: true, maxRetries: 5 })
  })
  const root = `http://127.0.0.1:${listening.address().port}`
  const call = async (pathname, { method = 'GET', body } = {}) => {
    const res = await fetch(`${root}${pathname}`, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: body ? JSON.stringify(body) : undefined })
    const value = await res.json()
    if (!res.ok) throw new Error(`${method} ${pathname}: ${JSON.stringify(value)}`)
    return value
  }
  const provider = normalizeProvider({ name: '本机', api: 'openai-completions', baseURL: `http://127.0.0.1:${fake.address().port}/v1`, apiKey: 'sk-local', models: ['writer'] })
  await app.store.saveProviders([provider])
  await app.store.saveSettings({ privacyNotice: 1, model: `${provider.id}/writer`, webFonts: false, media: cleanMedia({ ttsProvider: provider.id, ttsVoices: 'nova', defaultVoice: `openai:${provider.id}:nova` }) })
  const card = await call('/api/cards/import', { method: 'POST', body: { filename: 'x.json', data: Buffer.from(JSON.stringify(regex.length ? { ...CARD, data: { ...CARD.data, extensions: { ...CARD.data.extensions, regex_scripts: regex } } } : CARD)).toString('base64') } })
  await call(`/api/cards/${card.id}/media`, { method: 'PUT', body: { roster: [{ id: 'jiangli01', name: '江离', kind: 'girl', looks: 'black hair' }] } })
  const who = (await call(`/api/cards/${card.id}/media`)).roster[0].id
  await call(`/api/cards/${card.id}/sprites/${who}`, { method: 'PUT', body: { image: figure([40, 90, 200]) } })
  await call(`/api/cards/${card.id}/sprites/${who}/expressions/smile`, { method: 'PUT', body: { image: figure([30, 170, 60]) } })
  await call(`/api/cards/${card.id}/sprites/${who}/expressions/angry`, { method: 'PUT', body: { image: figure([200, 40, 40]) } })
  if (level !== 'off') await call(`/api/cards/${card.id}/game`, { method: 'PUT', body: { level } })
  const chat = await call('/api/chats', { method: 'POST', body: { cardId: card.id } })
  const page = await openPage(`${root}/?mute`, { width, height })
  t.after(() => page.close())
  const kept = { vnMode: [card.id], vnRulesOffer: { never: true }, vnPresetOffer: 'never', vnTried: true, look: { look }, vnPrefs: { speed: 'instant', newScene: 'off', newSprite: 'off', image: false, read: false, ...prefs }, ...(hud ? { vnHud: { [card.id]: hud } } : {}) }
  await page.cdp('Page.addScriptToEvaluateOnNewDocument', { source: `if (window === top) {
    if (!sessionStorage.getItem('seeded')) {
      sessionStorage.setItem('seeded', 'yes')
      for (const [k, v] of Object.entries(${JSON.stringify(kept)})) localStorage.setItem('cicatavern.' + k, JSON.stringify(v))
    }
    window.__spoken = []; window.__starts = []; window.__beats = []
    const ask = window.fetch
    window.fetch = (url, options) => {
      if (String(url).endsWith('/api/tts')) { __spoken.push(JSON.parse(options.body).text); return Promise.resolve(new Response(Uint8Array.from(atob('${SILENCE}'), c => c.charCodeAt(0)), { headers: { 'content-type': 'audio/wav' } })) }
      return ask(url, options)
    }
    addEventListener('message', event => { if (event.data?.probe === 'start') __starts.push(event.data.me); if (event.data?.probe === 'beat') __beats.push(event.data.me) })
  }` })
  // Set as the next page begins: the one before keeps its settings as it read them, and may still write them back.
  await page.evaluate('window.__before = true; location.reload()')
  await page.clickWhen(`!window.__before && document.documentElement.dataset.edition && [...document.querySelectorAll('#card-list li')].find(li => li.textContent.includes('江离'))`)
  await page.until(`document.querySelector('.stage.vn-on') && document.querySelector('.vn-text:not(.vn-ruler) p')`)
  const key = (k, more = {}) => page.evaluate(`document.body.dispatchEvent(new KeyboardEvent('keydown', ${JSON.stringify({ key: k, bubbles: true, cancelable: true, ...more })}))`)
  const write = text => page.until(`(() => { const box = document.getElementById('input'); if (box.disabled || document.getElementById('send').disabled) return false; box.value = ${JSON.stringify(text)}; box.dispatchEvent(new Event('input', { bubbles: true })); document.getElementById('send').click(); return true })()`)
  const line = () => page.evaluate(`(() => { const box = document.querySelector('.vn-text:not(.vn-ruler)'); const now = box.querySelector('.vn-line:last-child') ?? box; const name = now.querySelector('.vn-line-name')?.textContent ?? ''; return now.textContent.slice(name.length) })()`)
  const firstLine = async () => {
    for (let i = 0; i < 40 && !(await line()).startsWith('她接过信'); i++) await key('ArrowLeft')
    assert.match(await line(), /^她接过信/)
  }
  /** One round, read to nothing yet. */
  const round = async (text = '把信递过去。') => {
    const before = await page.evaluate(`document.querySelectorAll('#transcript .msg.assistant').length`)
    await write(text)
    await page.until(`!document.querySelector('#transcript .msg.streaming') && document.querySelectorAll('#transcript .msg.assistant').length > ${before} && document.querySelector('#transcript .msg.assistant.latest .choices')`)
  }
  return { page, call, card, chat, key, write, line, firstLine, round, root }
}

for (const [weather, kind, key] of [['雷阵雨', 'storm', 'rain'], ['小雪', 'snow', 'snow'], ['薄雾', 'fog', 'fog'], ['多云', 'cloudy', 'cloudy']]) {
  test(`演出细节: ${weather} can be hidden independently, immediately and across the master switch`, { skip: NO_BROWSER, timeout: 120000 }, async t => {
    const story = STORY.replace('雨后', weather).replace('她接过信，', '她接过信，想起了小时候，')
    const legacyOff = kind === 'fog'
    const { page, firstLine, round } = await reading(t, { story, prefs: legacyOff ? { effects: false } : {} })
    if (kind === 'storm') await page.resize(390, 844)
    await round()
    await firstLine()
    const stage = 'document.querySelector("#vn")'
    const current = () => page.evaluate(`[${stage}.dataset.weather, ${stage}.classList.contains('memory')]`)
    const animation = () => page.evaluate(`getComputedStyle(document.querySelector('.vn-tint'), '::after').animationName`)
    const master = '.vn-library[open] .vn-pop-switch:has(+ .vn-effects) input'
    const part = name => `.vn-library[open] .vn-effects [data-effect="${name}"]`
    assert.deepEqual(await current(), legacyOff ? ['', false] : [kind, true])
    await page.clickWhen(`[...document.querySelectorAll('button')].find(b => (b.title || b.getAttribute('aria-label') || '').startsWith('配图设置：'))`)
    await page.clickWhen(`[...document.querySelectorAll('.vn-pop-page')].find(b => b.textContent.includes('角色说话时显示的立绘'))`)
    await page.click('.vn-library[open] .vn-effects summary')
    await page.until(`document.querySelector('.vn-effects[open]')`)
    assert.equal(await page.evaluate(`document.querySelectorAll('.vn-effects input:checked').length`), 9)
    assert.ok(await page.evaluate(`[...document.querySelectorAll('.vn-effects fieldset')].every(f => f.scrollWidth <= f.clientWidth + 1)`))
    if (legacyOff) await page.click(master)
    assert.deepEqual(await current(), [kind, true])
    if (key === 'rain' || key === 'snow') {
      assert.equal(await animation(), 'vn-' + key)
      await page.media([{ name: 'prefers-reduced-motion', value: 'reduce' }])
      assert.equal(await animation(), 'none')
      await page.media([])
    }
    await page.click(part(key))
    assert.deepEqual(await current(), ['', true])
    assert.equal(await animation(), 'none')
    assert.ok((await page.evaluate(`document.querySelector('.vn-sign').textContent`)).includes(weather))
    await page.click(master)
    assert.deepEqual(await current(), ['', false])
    assert.equal(await page.evaluate(`document.querySelectorAll('.vn-effects input:disabled').length`), 9)
    await page.click(master)
    assert.deepEqual(await current(), ['', true])
    await page.click(part('memory'))
    await page.click(part(key))
    assert.deepEqual(await current(), [kind, false])
    assert.deepEqual(await page.evaluate(`JSON.parse(localStorage.getItem('cicatavern.vnPrefs')).effectParts`), { [key]: true, memory: false })
  })
}

test('演出细节: a screen effect and a sprite action on the same line can be switched off separately', { skip: NO_BROWSER, timeout: 120000 }, async t => {
  const story = STORY.replace('【江离|微笑】“这字迹', '【效果|闪白|跳动】\n【江离|微笑】“这字迹')
    .replace('【江离|生气】“写信', '【效果|震屏|发抖】\n【江离|生气】“写信')
  const { page, firstLine, round, key, line } = await reading(t, { story, prefs: { effectParts: { flash: false, tremble: false } } })
  await round()
  await firstLine()
  await page.media([])
  // Record the animation starts rather than trying to catch short-lived classes on a slow machine.
  await page.evaluate(`window.__effects = []; document.addEventListener('animationstart', e => {
    if (/^vn-(jump|tremble|shake|flash)$/.test(e.animationName)) __effects.push(e.animationName)
  })`)
  await key('ArrowRight')
  await key('ArrowRight')
  assert.match(await line(), /字迹/)
  await page.until(`__effects.includes('vn-jump')`)
  await key('ArrowRight')
  assert.match(await line(), /写信/)
  await page.until(`__effects.includes('vn-shake')`)
  assert.deepEqual(await page.evaluate('[...new Set(__effects)]'), ['vn-jump', 'vn-shake'])
})

const LINES = 8 // of STORY, the card's page among them

test('接着写 reads a line at a time all the same: voices, faces, saves and the way back are those of 一句', { skip: NO_BROWSER, timeout: 300000 }, async t => {
  const told = {}
  for (const boxFlow of ['line', 'flow']) {
    const { page, key, line, firstLine, round } = await reading(t, { prefs: { boxFlow, read: true, boxHeight: 45 } })
    await round()
    await firstLine()
    const face = `(() => { const shown = document.querySelector('.vn-actor.show > .show'); const image = shown?.still ?? shown; if (!image?.naturalWidth && !image?.width) return ''; const c = document.createElement('canvas'); c.width = c.height = 1; c.getContext('2d').drawImage(image, (image.naturalWidth || image.width) * .5, (image.naturalHeight || image.height) * .6, 1, 1, 0, 0, 1, 1); const [r, g, b] = c.getContext('2d').getImageData(0, 0, 1, 1).data; return r > 150 ? 'angry' : g > 140 ? 'smile' : b > 150 ? 'still' : '' })()`
    const log = []
    for (let i = 0; i < LINES; i++) {
      const words = await line()
      // The picture of this line's speaker, once it is cut out and up.
      const wanted = /字迹|别回头|塞进/.test(words) ? 'smile' : /死了/.test(words) ? 'angry' : ''
      if (wanted) await page.until(`${face} === '${wanted}'`)
      log.push([words, wanted && (await page.evaluate(face))])
      if (i < LINES - 1) await key('ArrowRight')
    }
    await page.until(`!document.querySelector('.vn-menu').hidden`)
    const back = []
    for (let i = 1; i < LINES; i++) {
      await key('ArrowLeft')
      back.push(await line())
    }
    told[boxFlow] = { log, back, spoken: [...new Set(await page.evaluate('__spoken'))] }
    if (boxFlow === 'line') assert.equal(await page.evaluate(`document.querySelectorAll('.vn-line').length`), 0, 'as it always was')
    if (boxFlow === 'flow') {
      // Filled, and begun again: more than one line to a box, and no box the words do not fit.
      await firstLine()
      const boxes = []
      for (let i = 0; i < LINES; i++) {
        boxes.push(await page.evaluate(`(() => { const box = document.querySelector('.vn-text:not(.vn-ruler)'); return [box.querySelectorAll('.vn-line').length, box.scrollHeight - box.clientHeight <= 1 || !document.querySelector('.vn-menu').hidden, document.querySelector('.vn-name').hidden] })()`))
        if (i < LINES - 1) await key('ArrowRight')
      }
      assert.ok(Math.max(...boxes.map(([n]) => n)) >= 3, JSON.stringify(boxes))
      assert.ok(boxes.some(([n], i) => i && n === 1 && boxes[i - 1][0] > 1), `a new box: ${JSON.stringify(boxes)}`)
      assert.ok(boxes.every(([, fits, unnamed]) => fits && unnamed), JSON.stringify(boxes))
      // A save keeps the line, and takes the player back to it; so does a line of 回看.
      await firstLine()
      for (let i = 0; i < 3; i++) await key('ArrowRight')
      const here = await line()
      await key('F5')
      await page.until(`document.querySelector('.toast, #toast')?.textContent.includes('存档')`)
      await key('ArrowRight')
      await key('ArrowRight')
      assert.notEqual(await line(), here)
      await key('F9')
      await page.until(`document.querySelector('.vn-line:last-child')?.textContent.includes(${JSON.stringify(here.slice(0, 8))})`)
      await key('l')
      await page.clickWhen(`[...document.querySelectorAll('.vn-log-current')].find(row => row.textContent.includes('桥下有船'))`)
      assert.match(await line(), /^桥下有船/)
    }
    await page.close()
  }
  assert.equal(new Set(told.line.log.map(([words]) => words)).size, LINES)
  assert.deepEqual(told.flow.log, told.line.log)
  assert.deepEqual(told.flow.back, told.line.back)
  assert.ok(told.line.spoken.length >= 3, JSON.stringify(told.line.spoken))
  assert.deepEqual(told.flow.spoken, told.line.spoken)
})

test('全文: the reply as the transcript draws it, its page not run twice, back to any line, the rounds before it', { skip: NO_BROWSER, timeout: 240000 }, async t => {
  const { page, key, line, firstLine, round } = await reading(t)
  await round()
  await firstLine()
  await key('ArrowRight')
  const alive = async () => {
    await page.evaluate('__beats.length = 0')
    await page.until('__beats.length > 3')
    return page.evaluate('[...new Set(__beats)]')
  }
  const [only, ...others] = await alive()
  assert.deepEqual(others, [])
  const starts = await page.evaluate('__starts.length')
  const drawn = root => `[...document.querySelectorAll('${root} .msg-body > .story')].map(story => story.innerHTML)`
  const latest = await page.evaluate(drawn('#transcript .msg.assistant.latest'))
  await key('r')
  await page.until(`!document.querySelector('.vn-page').hidden`)
  assert.deepEqual(await page.evaluate(drawn('.vn-page')), latest, 'the same drawing, word for word and tag for tag')
  assert.deepEqual(await page.evaluate(`['.status-bar, .status-phone, [class*=status]', '.choices', '.game-changes', '.vn-log-action', '.time-box'].map(s => Boolean(document.querySelector('.vn-page-text ' + s)))`), [true, true, true, true, true])
  assert.equal(await page.evaluate(`document.querySelectorAll('.vn-page .msg-tools, .vn-page .msg-head').length`), 0)
  assert.match(await page.evaluate(`document.querySelector('.vn-page .game-changes').textContent`), /好感 \+5.*体力 −6/)
  // The card's page: the one that was running, and no other.
  assert.deepEqual(await alive(), [only])
  assert.equal(await page.evaluate(`document.querySelectorAll('iframe.card-frame').length`), 1)
  // Drawn again under it, still the one.
  await page.evaluate(`window.dispatchEvent(new Event('cardmotion'))`)
  assert.deepEqual(await alive(), [only])
  // Looking moves nothing; a paragraph pressed offers the way back to it.
  assert.equal(await page.evaluate(`document.querySelector('.vn-page-mark').hidden`), false)
  await page.evaluate(`(() => { const p = [...document.querySelectorAll('.vn-page .story p')].find(p => p.textContent.includes('死了')); p.scrollIntoView({ block: 'center' }); p.click() })()`)
  await page.until(`!document.querySelector('.vn-page-from').hidden`)
  await page.click('.vn-page-from')
  assert.equal(await page.evaluate(`document.querySelector('.vn-page').hidden`), true)
  assert.match(await line(), /死了/)
  assert.deepEqual(await alive(), [only], 'put back in the transcript as it was')
  assert.equal(await page.evaluate(`document.querySelectorAll('#transcript .frame-lent').length`), 0)
  assert.equal(await page.evaluate('__starts.length'), starts, 'never started again')
  // 回看 and 全文 from one to the other; the round before has no way back into the story.
  await key('l')
  await page.clickWhen(`[...document.querySelectorAll('.vn-log .vn-page-tabs button')].find(b => b.textContent === '全文')`)
  assert.deepEqual(await page.evaluate(`[document.querySelector('.vn-log').hidden, document.querySelector('.vn-page').hidden]`), [true, false])
  await key('ArrowLeft')
  await page.until(`document.querySelector('.vn-page-round').textContent === '开场'`)
  await page.evaluate(`document.querySelector('.vn-page .story p').click()`)
  assert.equal(await page.evaluate(`document.querySelector('.vn-page-from').hidden && document.querySelector('.vn-page-mark').hidden`), true)
  // The keyboard goes round the page, never to the transcript's buttons behind the picture.
  const tab = async modifiers => { for (const type of ['rawKeyDown', 'keyUp']) await page.cdp('Input.dispatchKeyEvent', { type, key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9, modifiers }) }
  for (const modifiers of [0, 8]) for (let i = 0; i < 12; i++) {
    await tab(modifiers)
    assert.equal(await page.evaluate(`Boolean(document.activeElement.closest('.vn-page'))`), true, `${modifiers ? 'Shift+' : ''}Tab ${i + 1}`)
  }
  await key('Escape')
  assert.match(await line(), /死了/, 'Esc: where the player was')
  // The panel of the line that is the card's page shows the same one too, and 全文 over it.
  await firstLine()
  for (let i = 0; i < 5; i++) await key('ArrowRight')
  await page.until(`!document.querySelector('.vn-panel').hidden && document.querySelector('.vn-panel iframe')`)
  assert.deepEqual(await alive(), [only])
  await key('r')
  assert.deepEqual(await alive(), [only])
  await key('Escape')
  assert.equal(await page.evaluate(`Boolean(document.querySelector('.vn-panel iframe'))`), true)
  assert.deepEqual(await alive(), [only])
  // A browser that cannot move a frame as it is: it starts again, the only one.
  await page.evaluate(`['Element', 'Document', 'DocumentFragment'].forEach(name => delete window[name].prototype.moveBefore)`)
  await key('r')
  assert.equal((await alive()).length, 1)
  await key('Escape')
  assert.equal((await alive()).length, 1)
})

// A card's or a preset's self-check before the story: hidden by a regex that needs its closing tag, or in a comment.
const SELF_CHECK = Array.from({ length: 9 }, (_, i) => `0${i + 1}: 通过。本轮为正常的探查行动，没有替玩家说话，也没有多写。`).join('\n\n')
for (const [what, open, close, regex] of [
  ['a tag a regex hides', '<审查>', '</审查>', [{ id: 'c', scriptName: '隐藏审查', findRegex: '/<审查>[\\s\\S]*?<\\/审查>/g', replaceString: '', trimStrings: [], placement: [2], disabled: false, markdownOnly: true, promptOnly: false, runOnEdit: true, substituteRegex: 0, minDepth: null, maxDepth: null }]],
  ['an HTML comment', '<!--', '-->', []],
]) {
  test(`a self-check that is hidden never shows, the reply half written or whole: ${what}`, { skip: NO_BROWSER, timeout: 180000 }, async t => {
    let go = () => {}
    const paced = { hold: new Promise(resolve => { go = resolve }), pieces: true }
    const { page, key, write, line } = await reading(t, { paced, regex, story: `${open}\n${SELF_CHECK}\n${close}\n\n${STORY}` })
    await page.evaluate(`(() => {
      window.__shown = new Set()
      const box = document.querySelector('.vn-text:not(.vn-ruler)')
      new MutationObserver(() => __shown.add(box.textContent)).observe(box, { childList: true, subtree: true, characterData: true })
    })()`)
    await write('把信递过去。')
    // Five of its lines are in, and the reply stands still there.
    await page.until(`document.querySelector('#transcript .msg.streaming')`)
    await new Promise(resolve => setTimeout(resolve, 900))
    for (let i = 0; i < 3; i++) await key('ArrowRight')
    assert.equal(await line(), '把信递过去。', 'still waiting')
    go()
    // The story is read as it comes, before the reply is whole.
    await page.until(`[...__shown].some(text => text.includes('她接过信'))`)
    assert.ok(await page.evaluate(`Boolean(document.querySelector('#transcript .msg.streaming'))`), 'while it is written')
    await page.until(`!document.querySelector('#transcript .msg.streaming')`)
    for (let i = 0; i < 30; i++) await key('ArrowLeft')
    assert.match(await line(), /^她接过信/)
    for (let i = 0; i < 12; i++) await key('ArrowRight')
    assert.deepEqual(await page.evaluate(`[...__shown].filter(text => /通过|审查|<!--|-->/.test(text))`), [])
  })
}

test('全文 while the reply is written: it grows, and stays where the player looks once they have scrolled', { skip: NO_BROWSER, timeout: 180000 }, async t => {
  let go = () => {}
  const paced = { hold: new Promise(resolve => { go = resolve }) }
  const { page, key, write } = await reading(t, { paced, height: 420 })
  await write('把信递过去。')
  await page.until(`document.querySelector('.vn-text:not(.vn-ruler)').textContent.includes('她接过信')`)
  await key('r')
  await page.until(`document.querySelector('.vn-page .msg.streaming')?.textContent.includes('她接过信')`)
  const some = await page.evaluate(`document.querySelector('.vn-page .msg-body').textContent.length`)
  await page.evaluate(`(() => { const body = document.querySelector('.vn-page-body'); body.dispatchEvent(new WheelEvent('wheel', { bubbles: true })); body.scrollTop = 0 })()`)
  await page.until(`document.querySelector('.vn-page-body').scrollTop === 0`)
  go()
  await page.until(`document.querySelector('.vn-page .choices') && !document.querySelector('.vn-page .msg.streaming')`)
  const { more, top } = await page.evaluate(`({ more: document.querySelector('.vn-page .msg-body').textContent.length, top: document.querySelector('.vn-page-body').scrollTop })`)
  assert.ok(more > some)
  assert.equal(top, 0)
})

test("全文's choices are the picture's: one sends, a roll is rolled, a fight is fought", { skip: NO_BROWSER, timeout: 300000 }, async t => {
  const story = STORY.replace(/^([A-C]\. )(.+)$/gm, '$1<option>$2</option>')
  const { page, key, round, call, chat } = await reading(t, { level: 'full', story })
  const pick = async words => {
    await key('r')
    await page.clickWhen(`[...document.querySelectorAll('.vn-page .choice-fill')].find(b => !b.disabled && b.textContent.includes('${words}'))`)
    assert.equal(await page.evaluate(`document.querySelector('.vn-page').hidden`), true)
  }
  const settled = n => page.until(`!document.querySelector('#transcript .msg.streaming') && document.querySelectorAll('#transcript .msg.assistant').length === ${n} && document.querySelector('#transcript .msg.assistant.latest .choices')`, 60000)
  const last = async () => (await call(`/api/chats/${chat.id}`)).path.findLast(node => node.role === 'user')
  await round()
  assert.doesNotMatch(await page.evaluate(`document.querySelector('#transcript .msg.assistant.latest .choices').textContent`), /<\/?option>/i)
  await pick('跟她从后门走')
  await settled(3)
  assert.equal((await last()).text, '跟她从后门走')
  await pick('翻过栏杆')
  await page.until(`document.querySelector('.roll-layer')`)
  await settled(4)
  const rolled = await last()
  assert.equal(rolled.text, '翻过栏杆')
  assert.ok(rolled.check, 'with what the die came to')
  await pick('拔刀迎上去')
  // The way a fight picked on the picture goes: what stands against the player, to take on or not.
  await page.until(`document.querySelector('.battle') || [...document.querySelectorAll('.vn-menu .vn-choice')].some(b => b.textContent.includes('开始战斗'))`)
  assert.equal(await page.evaluate(`document.querySelector('.vn-page').hidden`), true)
})

test('the HUD in pages: 自动, dots, the order and the breaks the player gives, kept; long words whole; put away', { skip: NO_BROWSER, timeout: 240000 }, async t => {
  // As an older version kept it: no pages in it.
  const { page, round, firstLine } = await reading(t, { hud: { paths: PATHS.slice(0, 7), looks: {} } })
  await round()
  await firstLine()
  const pages = () => page.evaluate(`[...document.querySelectorAll('.vn-hud-page')].map(p => p.children.length)`)
  const now = () => page.evaluate(`[...document.querySelectorAll('.vn-hud-dot')].findIndex(dot => dot.getAttribute('aria-current'))`)
  assert.deepEqual(await pages(), [7], 'what stood on one page still does')
  assert.equal(await page.evaluate(`document.querySelector('.vn-hud-foot').hidden`), true)
  assert.match(await page.evaluate(`document.querySelector('.vn-hud-row').textContent`), /江离·好感/)

  // Every variable, three lines to a page.
  const keep = (hud, prefs) => page.evaluate(`(() => { window.__before = true; const all = JSON.parse(localStorage.getItem('cicatavern.vnHud')); const id = Object.keys(all)[0]; localStorage.setItem('cicatavern.vnHud', JSON.stringify({ [id]: ${JSON.stringify(hud)} })); localStorage.setItem('cicatavern.vnPrefs', JSON.stringify({ ...JSON.parse(localStorage.getItem('cicatavern.vnPrefs')), ...${JSON.stringify(prefs)} })); location.reload() })()`)
  const ready = () => page.until(`!window.__before && document.documentElement.dataset.edition && document.querySelectorAll('.vn-hud-dot').length > 1`)
  await keep({ paths: PATHS, looks: {} }, { hudLines: 3 })
  await ready()
  assert.deepEqual(await pages(), [3, 3, 3, 3])
  // A page of one's own variables says whose once.
  assert.deepEqual(await page.evaluate(`[document.querySelector('.vn-hud-whose').textContent, document.querySelector('.vn-hud-label').textContent]`), ['江离', '好感'])
  // Under the name about what is left of it, in every look: it does not sit on the edge.
  const room = look => page.evaluate(`(() => { const root = document.documentElement, was = root.dataset.look; root.dataset.look = '${look}'; const hud = document.querySelector('.vn-hud'), [r, w, s] = [hud.getBoundingClientRect(), document.querySelector('.vn-hud-whose').getBoundingClientRect(), getComputedStyle(hud)]; const out = { under: r.bottom - parseFloat(s.borderBottomWidth) - w.bottom, left: w.left + 6 - r.left - parseFloat(s.borderLeftWidth) }; if (was) root.dataset.look = was; else delete root.dataset.look; return out })()`)
  for (const look of ['plain', 'ink', 'console', 'bold', 'glass']) {
    const { under, left } = await room(look)
    assert.ok(under >= left * 0.6 && under <= left * 1.25, `${look}: ${under} under, ${left} left`)
  }
  await page.evaluate(`document.querySelectorAll('.vn-hud-dot')[2].click()`)
  assert.equal(await now(), 2)
  assert.equal(await page.evaluate(`document.querySelector('.vn-pop').hidden`), true, 'a dot opens no settings')

  // The settings: the second down a place, a page begun at the third, as the list says and the picture shows.
  await page.click('.vn-hud')
  await page.evaluate(`document.querySelector('.vn-hud-picks').scrollIntoView()`)
  const row = n => `document.querySelectorAll('.vn-hud-pick.kept')[${n}]`
  await page.clickWhen(`${row(1)}.querySelector('[aria-label^="下移"]')`)
  assert.match(await page.evaluate(`${row(2)}.textContent`), /信任/)
  await page.clickWhen(`${row(2)}.querySelector('[aria-label^="从「"]')`)
  assert.deepEqual(await pages(), [2, 3, 3, 3, 1])
  assert.equal(await page.evaluate(`document.querySelectorAll('.vn-hud-cut').length`), 5)
  // Dragged by its grip past the line into the page before.
  await page.until(`document.querySelector('.vn-hud-picks.can-sort')`)
  await page.evaluate(`(async () => {
    const row = document.querySelectorAll('.vn-hud-pick.kept')[3]
    const first = () => [...document.querySelectorAll('.vn-hud-pick.kept')].find(one => one !== row).getBoundingClientRect().y
    const grip = row.querySelector('.vn-hud-grip').getBoundingClientRect()
    const fire = (target, type, y) => target.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 7, button: 0, clientX: grip.x + 4, clientY: y }))
    fire(row.querySelector('.vn-hud-grip'), 'pointerdown', grip.y + 6)
    let y = grip.y
    for (let i = 0; i < 200 && document.querySelector('.vn-hud-pick.kept') !== row; i++) { y = Math.max(first() + 2, y - 8); fire(window, 'pointermove', y); await new Promise(requestAnimationFrame) }
    fire(window, 'pointerup', y)
  })()`)
  await page.until(`${row(0)}.textContent.includes('心情')`)
  await page.evaluate(`document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`)
  const before = [await pages(), await now()]
  assert.deepEqual(before[0], [3, 3, 3, 3])
  await page.evaluate('window.__before = true; location.reload()')
  await ready()
  assert.deepEqual([await pages(), await now()], before, 'as it was left')

  // Words too long for their line: all of them, in place; another press and they are short again.
  await page.evaluate(`document.querySelectorAll('.vn-hud-dot')[0].click()`)
  const mood = `[...document.querySelectorAll('.vn-hud-row')].find(row => row.textContent.includes('警觉'))`
  await page.evaluate(`${mood}.click()`)
  assert.match(await page.evaluate(`${mood}.textContent`), /迟到了三年的答案$/)
  assert.equal(await page.evaluate(`document.querySelector('.vn-pop').hidden`), true)
  await page.evaluate(`${mood}.click()`)
  assert.match(await page.evaluate(`${mood}.textContent`), /…$/)
  // Put away, and back.
  await page.evaluate(`document.querySelector('.vn-hud-fold').click()`)
  assert.deepEqual(await page.evaluate(`[document.querySelector('.vn-hud').hidden, document.querySelector('.vn-hud-open').hidden]`), [true, false])
  await page.evaluate(`document.querySelector('.vn-hud-open').click()`)
  assert.equal(await page.evaluate(`document.querySelector('.vn-hud').hidden`), false)
})

test('a phone: the HUD under a finger, 全文 by a pull up the box and at the end of a turn, nothing too small to press', { skip: NO_BROWSER, timeout: 240000 }, async t => {
  const { page, round, firstLine, key } = await reading(t, { hud: { paths: PATHS, looks: {} } })
  await page.cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true })
  await page.cdp('Emulation.setTouchEmulationEnabled', { enabled: true })
  await page.media([{ name: 'hover', value: 'none' }, { name: 'pointer', value: 'coarse' }, { name: 'prefers-reduced-motion', value: 'reduce' }])
  await round()
  await firstLine()
  await page.until(`document.querySelectorAll('.vn-hud-dot').length > 1`)
  const share = await page.evaluate(`document.querySelector('.vn-hud').getBoundingClientRect().height / document.getElementById('vn').clientHeight`)
  assert.ok(share <= 0.25, `a quarter of the picture at most: ${share}`)
  const rect = selector => page.evaluate(`(() => { const r = document.querySelector('${selector}').getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height } })()`)
  const touch = async (x, y, dx, dy) => {
    const at = (type, i) => page.cdp('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: x + (dx * i) / 8, y: y + (dy * i) / 8 }] })
    await at('touchStart', 0)
    for (let i = 1; i <= 8; i++) await at('touchMove', i)
    await at('touchEnd')
  }
  const hud = await rect('.vn-hud')
  await touch(hud.x + hud.w - 20, hud.y + 24, -80, 3)
  await page.until(`document.querySelectorAll('.vn-hud-dot')[1].getAttribute('aria-current')`)
  assert.equal(await page.evaluate(`document.querySelector('.vn-pop').hidden`), true, 'a swipe opens no settings')
  await page.evaluate(`document.getElementById('toast').style.display = 'none'`)
  const box = await rect('.vn-box')
  await touch(box.x + box.w / 2, box.y + box.h - 30, 4, -110)
  await page.until(`!document.querySelector('.vn-page').hidden`)
  const small = `[...document.querySelectorAll('.vn-page-head button, .vn-page-head select')].filter(n => n.getBoundingClientRect().height < 44 || n.getBoundingClientRect().width < 44).map(n => n.textContent)`
  assert.deepEqual(await page.evaluate(small), [])
  // The phone's back key.
  assert.equal(await page.evaluate('window.agentTavernBack()'), true)
  assert.deepEqual(await page.evaluate(`[document.querySelector('.vn-page').hidden, window.agentTavernBack()]`), [true, false])
  await page.evaluate(`document.querySelector('.vn-btn[data-op="skip"]').click()`)
  await page.clickWhen(`document.querySelector('.vn-end-page')?.offsetParent && document.querySelector('.vn-end-page')`)
  await page.until(`!document.querySelector('.vn-page').hidden`)
  await key('Escape')
})

test('a phone on its side: the box across the foot and whoever speaks in the middle; to the side only if chosen, or while choosing', { skip: NO_BROWSER, timeout: 240000 }, async t => {
  const { page, round, firstLine, key } = await reading(t, { hud: { paths: PATHS, looks: {} } })
  await page.cdp('Emulation.setDeviceMetricsOverride', { width: 844, height: 390, deviceScaleFactor: 1, mobile: true })
  await page.media([{ name: 'hover', value: 'none' }, { name: 'pointer', value: 'coarse' }, { name: 'prefers-reduced-motion', value: 'reduce' }])
  await round()
  await firstLine()
  await key('ArrowRight')
  await key('ArrowRight')
  await page.until(`document.querySelector('.vn-actor.show > .show')?.getBoundingClientRect().width > 20`)
  await page.until(`document.querySelectorAll('.vn-hud-dot').length > 1`)
  const rects = () => page.evaluate(`(() => { const at = s => { const r = document.querySelector(s).getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, middle: (r.left + r.right) / 2 } }; return { hud: at('.vn-hud'), box: at('.vn-box'), who: at('.vn-actor.show > .show'), controls: at('.vn-controls'), all: at('#vn') } })()`)
  const centred = await rects()
  assert.ok(Math.abs(centred.who.middle - centred.all.middle) < 40 && Math.abs(centred.box.middle - centred.all.middle) < 4, JSON.stringify(centred))
  assert.ok(centred.box.right - centred.box.left > (centred.all.right - centred.all.left) * 0.85, JSON.stringify(centred))
  assert.ok(centred.hud.bottom <= centred.box.top && centred.hud.right <= centred.controls.left, JSON.stringify(centred))
  // 对话框 → 手机横屏 → 人物在左, and back.
  const choose = async words => {
    await page.evaluate(`[...document.querySelectorAll('.vn-menu-btn')][1].click()`)
    await page.clickWhen(`[...document.querySelectorAll('.vn-more-grid button')].find(b => b.textContent === '对话框')`)
    await page.clickWhen(`[...document.querySelectorAll('.vn-pop .seg button')].find(b => b.textContent === '${words}')`)
    assert.equal(await page.evaluate(`[...document.querySelectorAll('.vn-pop .seg button')].find(b => b.textContent === '${words}').getAttribute('aria-pressed')`), 'true')
    await key('Escape')
  }
  await choose('人物在左')
  const aside = await rects()
  assert.ok(aside.who.middle < aside.box.left && aside.who.right > aside.all.left + 40 && aside.hud.bottom <= aside.box.top, JSON.stringify(aside))
  await choose('居中')
  await page.until(`(() => { const r = document.querySelector('.vn-actor.show > .show').getBoundingClientRect(); return Math.abs((r.left + r.right) / 2 - innerWidth / 2) < 40 })()`)
  const seen = `getComputedStyle(document.querySelector('.vn-hud-page.now .vn-hud-row')).visibility`
  assert.equal(await page.evaluate(seen), 'visible')
  await page.evaluate(`document.querySelector('.vn-btn[data-op="skip"]').click()`)
  await page.until(`!document.querySelector('.vn-menu').hidden`)
  // Not between the choices.
  await page.until(`${seen} === 'hidden'`, 5000)
  const choosing = await page.evaluate(`(() => { const at = s => document.querySelector(s).getBoundingClientRect(); return { menu: at('.vn-menu').left, who: at('.vn-actor.show > .show').right, tall: at('.vn-actor.show > .show').height / innerHeight } })()`)
  assert.ok(choosing.who <= choosing.menu + 30 && choosing.tall > 0.8, `beside them, not shrunk: ${JSON.stringify(choosing)}`)
})

test('老用户: nothing chosen, the box is as the look has it; a taller one steps back for the choices', { skip: NO_BROWSER, timeout: 240000 }, async t => {
  const { page, round, firstLine, key } = await reading(t)
  await round()
  await firstLine()
  assert.equal(await page.evaluate(`['vn-tall', 'vn-wide', 'vn-flowing'].some(name => document.getElementById('vn').classList.contains(name)) || ['--vn-box-h', '--vn-box-w', '--vn-type'].some(name => document.getElementById('vn').style.getPropertyValue(name))`), false)
  const tall = () => page.evaluate(`document.querySelector('.vn-box').offsetHeight / document.getElementById('vn').clientHeight`)
  const usual = await tall()
  // The upper edge, dragged: it follows, is kept, and a double click puts it back.
  const pull = `(async () => { const grip = document.querySelector('.vn-box-grip'); const r = grip.getBoundingClientRect(); const fire = (type, y) => grip.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 1, button: 0, clientX: r.x + r.width / 2, clientY: y })); grip.setPointerCapture = () => {}; fire('pointerdown', r.y + 8); for (let i = 1; i <= 10; i++) fire('pointermove', r.y + 8 - i * 30); fire('pointerup', r.y + 8 - 300) })()`
  await page.evaluate(pull)
  const pulled = await tall()
  assert.ok(pulled > usual + 0.25 && pulled <= 0.71, `${usual} → ${pulled}`)
  assert.equal(Math.round(pulled * 100), await page.evaluate(`JSON.parse(localStorage.getItem('cicatavern.vnPrefs')).boxHeight`))
  for (let i = 0; i < LINES; i++) await key('ArrowRight')
  await page.until(`!document.querySelector('.vn-menu').hidden`)
  assert.ok(await tall() < 0.48, 'out of the way of the choices')
  await key('ArrowLeft')
  assert.ok(Math.abs(await tall() - pulled) < 0.01, 'and back')
  await page.evaluate(`document.querySelector('.vn-box-grip').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))`)
  assert.ok(Math.abs(await tall() - usual) < 0.02)
})

// Exercise the reader's event handlers with stream timing under the test's control.
const readerSource = () => readFile(new URL('../web/vn.js', import.meta.url), 'utf8').then(text => text.replaceAll('\r\n', '\n'))

test('从这里读 cancels both a pending step and following the stream', async () => {
  const src = await readerSource()
  const go = src.match(/go: (index => \{[^]*?\n    \}),/)[1]
  const catchUp = src.match(/function catchUp\(\) \{[^]*?\n  }/)[0]
  for (const follow of [true, false]) {
    const state = { index: 3, pending: true, follow, streaming: true, available: 5 }
    new Function('state', 'showStep', `${catchUp}; (${go})(0); catchUp()`)(state, () => {})
    assert.deepEqual([state.index, state.pending, state.follow], [0, false, false])
  }
})

test('Ctrl+K switches from 全文 to 回看 without leaving a sheet over it', async () => {
  const src = await readerSource()
  const listener = src.slice(src.indexOf("  document.addEventListener('keydown', event => {\n    if (!state.on"), src.indexOf('  const letGo ='))
  let open = true
  const page = { isOpen: () => open, close: () => { open = false } }
  const logBox = { hidden: true }
  const document = { addEventListener: (_, handler) => handler({ key: 'k', ctrlKey: true, preventDefault() {}, stopImmediatePropagation() {} }) }
  new Function('document', 'page', 'logBox', 'openLog', 'const state = { on: true }, root = {}; ' + listener)(document, page, logBox, () => { logBox.hidden = false })
  assert.deepEqual([open, logBox.hidden], [false, false])
})

test('with an unanswered message, the novel writes that one again and leaves the earlier choices alone', async () => {
  const show = (await readerSource()).match(/function showEnd\(\) \{[^]*?\n  }/)[0]
  const node = { id: 'a', parent: 'u', role: 'assistant' }
  const chat = { asksChoices: true, path: [{ id: 'u', role: 'user' }, node] }
  const buttons = new Function('chat', 'state', `
    const menuNote = {}, deps = { pendingGate() {}, queueChips: () => [] }
    const getChat = () => chat, setSkipping = () => {}, drawFast = setSkipping, isGenerating = setSkipping, showMenu = setSkipping
    const el = setSkipping, t = String.raw, endPage = el, pencil = el, plotWays = () => [], regenerate = id => id
    const display = () => ({ raw: '<choices>' }), currentChoices = () => []
    const endRow = { replaceChildren() {} }, tools = {}
    const control = (label, hint, run) => tools[label] = { run }
    ${show}
    showEnd()
    return tools
  `)
  const before = buttons(chat, { node })
  assert.equal(before['重新生成'].run(), 'u')
  assert.ok(before['换一组选项'])
  chat.path.push({ id: 'waiting', role: 'user', parent: 'a' })
  const after = buttons(chat, { node })
  assert.equal(after['重新生成'].run(), 'waiting')
  assert.ok(!after['换一组选项'] && !after['补写选项'])
})

test('a turn without a menu leaves no previous menu note', async () => {
  const src = await readerSource()
  const show = src.match(/function showEnd\(\) \{[^]*?\n  }/)[0]
  const note = { textContent: '检定 · 灵巧' }
  const end = { replaceChildren(...items) { this.items = items } }
  new Function('menuNote', 'endRow', `
    const state = {}, menu = { hidden: true }, deps = { pendingGate() {}, queueChips: () => [] }
    const getChat = () => null, setSkipping = getChat, drawFast = getChat, isGenerating = getChat, showMenu = getChat
    const el = getChat, t = getChat, endPage = getChat, pencil = getChat, control = getChat, plotWays = () => []
    ${show}
    showEnd()
  `)(note, end)
  assert.equal(end.items.includes(note), false)
})

test('the side layout is only for a short landscape screen, even while choosing', async () => {
  const src = await readerSource()
  const side = src.match(/  const placeSide = [^]*?\n\r?\n/)[0]
  const stage = { classList: { toggle: (_, on) => on } }
  const place = new Function('stage', 'matchMedia', 'zoomedQuery', 'prefs', 'root', side + 'return placeSide()')
  for (const matches of [false, true]) {
    for (const boxSide of [false, true]) {
      assert.equal(place(stage, () => ({ matches }), q => q, { boxSide }, { classList: { contains: () => true } }), matches)
    }
  }
})

test('全文 stops following even one line up, resumes at the bottom', async () => {
  const src = await readFile(new URL('../web/vn-page.js', import.meta.url), 'utf8')
  const code = src.slice(src.indexOf('  const held ='), src.indexOf('  // ─── 从这里读'))
  const handlers = {}
  const body = { scrollTop: 180, clientHeight: 200, scrollHeight: 400, addEventListener(type, fn) { handlers[type] = fn } }
  const follow = new Function('body', `
    const box = body, text = { querySelector: () => ({}) }, NEAR_END = 60
    let settling = true, shown = { at: 0, list: [{}], round: { live: true } }
    const isOpen = () => true, rounds = () => [{ live: true }], story = () => ({ html: () => { body.scrollHeight += 100 } })
    const findLines = () => {}, placeFrom = findLines, ResizeObserver = class { observe() {} }
    ${code}
    return follow
  `)(body)
  handlers.wheel({ deltaY: -20 })
  handlers.scroll?.()
  follow()
  assert.equal(body.scrollTop, 180)
  body.scrollTop = 300
  handlers.scroll?.()
  follow()
  assert.ok(body.scrollTop >= 400)
})

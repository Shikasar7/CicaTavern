// 口型 on the visual novel's stage (web/shared/lip-sync.js, web/vn.js, web/media.js): the one who speaks moves their
// mouth with the voice, the narration moves nobody's, 说话时动嘴 turns it off, and only a card that came with a
// 口型图 has the switch. In a real browser (skipped where there is no Chrome or Edge); what is measured is what the
// page tells its shader, line by line.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { crc32, deflateSync } from 'node:zlib'
import { createApp } from '../server/http.mjs'
import { cleanMedia } from '../server/media.mjs'
import { normalizeProvider } from '../server/providers.mjs'
import { browserPath, openPage } from './browser-page.mjs'

function png(width, height, paint) {
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
    const [size, tail] = [Buffer.alloc(4), Buffer.alloc(4)]
    size.writeUInt32BE(data.length)
    tail.writeUInt32BE(crc32(body) >>> 0)
    return Buffer.concat([size, body, tail])
  }
  const rows = Buffer.alloc((width * 3 + 1) * height)
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) Buffer.from(paint(x, y)).copy(rows, y * (width * 3 + 1) + 1 + x * 3)
  const head = Buffer.alloc(13)
  head.writeUInt32BE(width, 0)
  head.writeUInt32BE(height, 4)
  head.set([8, 2, 0, 0, 0], 8)
  const data = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', head), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))])
  return `data:image/png;base64,${data.toString('base64')}`
}
const figure = colour => png(160, 320, (x, y) => (Math.hypot(x - 80, y - 64) < 26 || (y > 102 && Math.abs(x - 80) < 42) ? colour : [255, 255, 255]))
// Three mouths side by side, where the 立绘 has its own: 32×16 of its pixels each.
const ATLAS = png(96, 16, (x, y) => (Math.hypot((x % 32) - 16, (y - 8) * 2) < 9 ? [120, 20, 30] : [40, 90, 200]))
const BOX = [64 / 160, 70 / 320, 96 / 160, 86 / 320]

// What every line is read as: a voice for most of a second and a half, then quiet.
const VOICE = (() => {
  const rate = 16000
  const count = rate * 1.6
  const wav = Buffer.alloc(44 + count * 2)
  wav.write('RIFF', 0)
  wav.writeUInt32LE(36 + count * 2, 4)
  wav.write('WAVEfmt ', 8)
  for (const [at, size, value] of [[16, 4, 16], [20, 2, 1], [22, 2, 1], [24, 4, rate], [28, 4, rate * 2], [32, 2, 2], [34, 2, 16]]) wav.writeUIntLE(value, at, size)
  wav.write('data', 36)
  wav.writeUInt32LE(count * 2, 40)
  for (let i = 0; i < count; i++) wav.writeInt16LE(i < rate * 1.3 ? Math.round(12000 * Math.sin((2 * Math.PI * 500 * i) / rate)) : 0, 44 + i * 2)
  return wav.toString('base64')
})()

const STORY = '【江离|平静】“你来晚了，桥都要拆了。”\n\n雨刚停，桥下有船摇过去，橹声一下一下。\n\n【裴昭|平静】“路上有事，耽搁了半个时辰。”'

/** The page on that story in the visual novel, 朗读 on; 江离 has a 口型图 unless `mouth` is false, 裴昭 never. */
async function stage(t, { mouth = true, prefs = {}, story = STORY } = {}) {
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'vn-mouth-'))
  const app = createApp({ dataRoot, proxy: 'off', edition: 'release' })
  const listening = await app.listen({ port: 0 })
  t.after(async () => {
    app.network.stop()
    listening.closeAllConnections?.()
    listening.close()
    await rm(dataRoot, { recursive: true, force: true, maxRetries: 5 })
  })
  const root = `http://127.0.0.1:${listening.address().port}`
  const call = async (pathname, method, body) => {
    const res = await fetch(`${root}${pathname}`, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: JSON.stringify(body) })
    const value = await res.json()
    assert.ok(res.ok, `${method} ${pathname}: ${JSON.stringify(value)}`)
    return value
  }
  const provider = normalizeProvider({ name: '本机', api: 'openai-completions', baseURL: 'http://127.0.0.1:9/v1', apiKey: 'sk-local', models: ['writer'] })
  await app.store.saveProviders([provider])
  const voice = `openai:${provider.id}:nova`
  await app.store.saveSettings({ privacyNotice: 1, model: `${provider.id}/writer`, webFonts: false, media: cleanMedia({ ttsProvider: provider.id, ttsVoices: 'nova', defaultVoice: voice }) })
  const data = { name: '断桥', description: '两个人在桥上重逢。', personality: '', scenario: '', mes_example: '', tags: [], creator: '', creator_notes: '', first_mes: story }
  const card = await call('/api/cards/import', 'POST', { filename: 'x.json', data: Buffer.from(JSON.stringify({ spec: 'chara_card_v2', spec_version: '2.0', data })).toString('base64') })
  const { roster } = await call(`/api/cards/${card.id}/media`, 'PUT', { narratorVoice: voice, roster: [{ name: '江离', kind: 'girl', looks: 'black hair' }, { name: '裴昭', kind: 'boy', looks: 'black hair' }] })
  for (const [i, colour] of [[40, 90, 200], [200, 60, 40]].entries()) await call(`/api/cards/${card.id}/sprites/${roster[i].id}`, 'PUT', { image: figure(colour) })
  if (mouth) {
    const refused = await fetch(`${root}/api/cards/${card.id}/sprites/${roster[0].id}/live`, { method: 'PUT', headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: JSON.stringify({ mouth: ATLAS }) })
    assert.equal(refused.status, 400, 'a 口型图 without where the mouth is')
    await call(`/api/cards/${card.id}/sprites/${roster[0].id}/live`, 'PUT', { mouth: ATLAS, mouthBox: BOX })
  }
  await call('/api/chats', 'POST', { cardId: card.id })
  const page = await openPage(`${root}/?mute`, { width: 1100, height: 760, gpu: true })
  t.after(() => page.close())
  const kept = { vnMode: [card.id], vnRulesOffer: { never: true }, vnPresetOffer: 'never', vnTried: true, look: { look: 'glass' }, vnPrefs: { speed: 'instant', newScene: 'off', newSprite: 'off', image: false, read: false, ...prefs } }
  await page.cdp('Page.addScriptToEvaluateOnNewDocument', { source: `if (window === top) {
    if (!sessionStorage.getItem('seeded')) {
      sessionStorage.setItem('seeded', 'yes')
      for (const [k, v] of Object.entries(${JSON.stringify(kept)})) localStorage.setItem('cicatavern.' + k, JSON.stringify(v))
    }
    window.__spoken = []; window.__mouth = []; window.__frames = 0
    const names = new Map()
    const gl = WebGLRenderingContext.prototype
    const { getUniformLocation, uniform3f } = gl
    gl.getUniformLocation = function (program, name) { const at = getUniformLocation.call(this, program, name); if (at) names.set(at, name); return at }
    gl.uniform3f = function (at, x, y, z) { if (names.get(at) === 'u_mouth') { __frames++; if (x + y + z > 0.05) __mouth.push(x + y + z) } return uniform3f.call(this, at, x, y, z) }
    // Not drawn: a machine without a graphics card is too slow at it, and the page would go over to breathing only.
    gl.drawArrays = () => {}
    const ask = window.fetch
    window.fetch = (url, options) => {
      if (!String(url).endsWith('/api/tts')) return ask(url, options)
      __spoken.push(JSON.parse(options.body).text)
      return Promise.resolve(new Response(Uint8Array.from(atob('${VOICE}'), c => c.charCodeAt(0)), { headers: { 'content-type': 'audio/wav' } }))
    }
  }` })
  await page.evaluate('window.__before = true; location.reload()')
  await page.clickWhen(`!window.__before && document.documentElement.dataset.edition && [...document.querySelectorAll('#card-list li')].find(li => li.textContent.includes('断桥'))`)
  await page.until(`document.querySelector('.stage.vn-on') && document.querySelector('.vn-text:not(.vn-ruler) p')`)
  const key = k => page.evaluate(`document.body.dispatchEvent(new KeyboardEvent('keydown', { key: '${k}', bubbles: true, cancelable: true }))`)
  const says = words => page.until(`document.querySelector('.vn-text:not(.vn-ruler)').textContent.includes('${words}')`)
  for (let i = 0; i < 5; i++) await key('ArrowLeft')
  await says(story === STORY ? '你来晚了' : '桥下有船')
  // A page nobody has touched may not play a sound.
  await page.cdp('Runtime.evaluate', { expression: 'true', userGesture: true })
  return { page, key, says }
}

const reading = `document.querySelector('#player').dataset.state`
const read = page => page.clickWhen(`document.querySelector('button[title^="逐句朗读"][aria-pressed="false"]')`)

test('the one who speaks moves their mouth with the voice; the narration and one without a 口型图 do not', { skip: !browserPath() && 'no Chrome or Edge here', timeout: 180000 }, async t => {
  const { page, key, says } = await stage(t)
  await page.until('window.__frames > 3')
  assert.equal(await page.evaluate('__mouth.length'), 0, 'nobody speaks yet')
  await read(page)
  await page.until('__mouth.length > 5', 20000)
  // The voice falls silent before its audio ends: shut again.
  await page.until(`${reading} === ''`)
  await page.evaluate('__mouth.length = 0; __frames = 0')
  await page.until('__frames > 3')
  assert.equal(await page.evaluate('__mouth.length'), 0)
  for (const words of ['桥下有船', '路上有事']) {
    await key('ArrowRight')
    await says(words)
    await page.until(`__spoken.some(text => text.includes('${words}')) && ${reading} === ''`)
    assert.equal(await page.evaluate('__mouth.length'), 0, words)
  }
})

test('说话时动嘴 off: read aloud all the same, the mouth stays shut', { skip: !browserPath() && 'no Chrome or Edge here', timeout: 180000 }, async t => {
  const { page } = await stage(t, { prefs: { mouth: false } })
  await page.until('window.__frames > 3')
  await read(page)
  await page.until(`__spoken.length > 0 && ${reading} === 'playing'`, 20000)
  await page.until(`${reading} === ''`)
  assert.equal(await page.evaluate('__mouth.length'), 0)
})

test('a line made ahead while the one before is read (提前合成) moves the mouth all the same', { skip: !browserPath() && 'no Chrome or Edge here', timeout: 180000 }, async t => {
  const { page, key, says } = await stage(t, { story: STORY.split('\n\n').slice(1).concat(STORY.split('\n\n')[0]).filter(line => !line.includes('裴昭')).join('\n\n') })
  await read(page)
  await page.until(`__spoken.length === 2 && ${reading} === ''`, 20000)
  await key('ArrowRight')
  await says('你来晚了')
  await page.until('__mouth.length > 5', 20000)
  assert.equal(await page.evaluate('__spoken.length'), 2, 'asked for once')
})

// 台上取景 (名册's `whole`): how much of someone is drawn and stands on the stage. The server's part (the choice saved, kept
// by the 名册 form and by a newer version of the card; what each picture is asked for), and in a real browser (skipped where
// there is no Chrome or Edge) the stage beside the windows, which show the whole picture always.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { crc32, deflateSync } from 'node:zlib'
import { createApp } from '../server/http.mjs'
import { cleanMedia } from '../server/media.mjs'
import { normalizeProvider } from '../server/providers.mjs'
import { cleanRoster, keptBeside } from '../server/roster.mjs'
import { browserPath, openPage } from './browser-page.mjs'

const HEIGHT = 400
/** A figure 400 high on white, `head` of that wide at the head, red above the thighs and blue below. */
function figure(head) {
  const [width, height] = [200, HEIGHT + 20]
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
    const [size, tail] = [Buffer.alloc(4), Buffer.alloc(4)]
    size.writeUInt32BE(data.length)
    tail.writeUInt32BE(crc32(body) >>> 0)
    return Buffer.concat([size, body, tail])
  }
  const rows = Buffer.alloc((width * 3 + 1) * height, 255)
  for (let y = 0; y < height; y++) {
    rows[y * (width * 3 + 1)] = 0
    const half = y < 20 ? 0 : y < 80 ? (head * HEIGHT) / 2 : 45
    for (let x = 0; x < width; x++) if (Math.abs(x + 0.5 - width / 2) < half) Buffer.from(y < 20 + HEIGHT * 0.6 ? [200, 40, 60] : [40, 60, 200]).copy(rows, y * (width * 3 + 1) + 1 + x * 3)
  }
  const top = Buffer.alloc(13)
  top.writeUInt32BE(width, 0)
  top.writeUInt32BE(height, 4)
  top.set([8, 2, 0, 0, 0], 8)
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', top), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))])
}
const url = head => `data:image/png;base64,${figure(head).toString('base64')}`

const ROSTER = [
  { id: 'nian01', name: '沈念念', kind: 'girl', looks: 'long black hair', outfit: 'white shirt, black pantyhose, high heels', wardrobe: [{ id: 'gown01', name: '礼服', tags: 'red gown, red stockings, glass slippers' }] },
  { id: 'gu0001', name: '顾清', kind: 'girl', looks: 'brown hair', outfit: 'grey dress, boots' },
]

async function tavern(t, { story = '【沈念念|平静】「一」', promptStyle = 'tags' } = {}) {
  const drawn = []
  const fake = createServer(async (req, res) => {
    let raw = ''
    for await (const piece of req) raw += piece
    drawn.push(JSON.parse(raw).prompt)
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ data: [{ b64_json: figure(0.12).toString('base64') }] }))
  })
  await new Promise(resolve => fake.listen(0, '127.0.0.1', resolve))
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'sprite-framing-'))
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
  const call = async (pathname, method = 'GET', body) => {
    const res = await fetch(`${root}${pathname}`, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: body ? JSON.stringify(body) : undefined })
    const value = await res.json()
    assert.ok(res.ok, `${method} ${pathname}: ${JSON.stringify(value)}`)
    return value
  }
  const provider = normalizeProvider({ name: '本机', api: 'openai-completions', baseURL: `http://127.0.0.1:${fake.address().port}/v1`, apiKey: 'sk-local', models: ['helper'] })
  await app.store.saveProviders([provider])
  await app.store.saveSettings({ privacyNotice: 1, webFonts: false, media: cleanMedia({ imageProvider: provider.id, imageModel: 'img', promptStyle }) })
  const data = { name: '雨巷', description: '一条巷子。', first_mes: story }
  const card = await call('/api/cards/import', 'POST', { filename: 'x.json', data: Buffer.from(JSON.stringify({ spec: 'chara_card_v2', spec_version: '2.0', data })).toString('base64') })
  const at = `/api/cards/${card.id}`
  await call(`${at}/media`, 'PUT', { roster: ROSTER })
  return { root, call, card, at, drawn, frame: (ids, whole) => call(`${at}/framing`, 'PUT', { ids, whole }) }
}

test('the choice: three ways, kept by a form that says nothing of it, taken back by null', async t => {
  assert.deepEqual(cleanRoster([true, false, null, 'yes', undefined].map((whole, i) => ({ name: `人${i}`, whole }))).map(entry => entry.whole), [true, false, undefined, undefined, undefined])
  assert.equal(keptBeside({ id: 'a', name: '人' }, { id: 'a', name: '人', whole: false }).whole, false)
  assert.equal(keptBeside({ id: 'a', name: '人', whole: null }, { id: 'a', name: '人', whole: false }).whole, null)

  const { call, at, frame } = await tavern(t)
  const seen = view => view.roster.map(entry => entry.whole)
  assert.deepEqual(seen(await frame(['nian01'], true)), [true, undefined])
  assert.deepEqual(seen(await frame(['nian01', 'gu0001', 'nobody'], false)), [false, false])
  const { roster } = await call(`${at}/media`)
  assert.deepEqual(seen(await call(`${at}/media`, 'PUT', { roster: roster.map(({ whole: _whole, ...entry }) => entry) })), [false, false])
  assert.deepEqual(seen(await frame(['gu0001'], null)), [false, undefined])
  // What else the 换装间 changes leaves it.
  assert.deepEqual(seen(await call(`${at}/closet/nian01/start`, 'PUT', { outfit: 'gown01' })), [false, undefined])
})

for (const promptStyle of ['tags', 'natural']) {
  test(`what is drawn (${promptStyle}): a whole figure with its shoes and stockings once chosen, else from the thighs up without`, async t => {
    const { call, at, drawn, frame } = await tavern(t, { promptStyle })
    const all = async () => {
      drawn.length = 0
      await call(`${at}/sprites/nian01/draw`, 'POST', {})
      await call(`${at}/sprites/nian01/outfits/gown01/draw`, 'POST', {})
      return drawn.slice()
    }
    for (const whole of [null, false]) {
      await frame(['nian01'], whole)
      const [usual, gown] = await all()
      assert.match(usual, /cowboy shot/)
      assert.doesNotMatch(usual + gown, /full body|heels|slippers/)
    }
    await frame(['nian01'], true)
    const [usual, gown] = await all()
    assert.match(usual, /full body[\s\S]*black pantyhose, high heels/)
    assert.doesNotMatch(usual + gown, /cowboy shot|thighs up/)
    assert.match(gown, /red stockings, glass slippers/)
  })
}

const skip = !browserPath() && 'no Chrome or Edge here'
test('on the stage as chosen, whole in the windows; one person\'s whole figures alike without a choice', { skip, timeout: 120000 }, async t => {
  const { root, call, card, at } = await tavern(t, { story: ['【沈念念|平静】「一」', '【换装|沈念念|礼服】', '【沈念念|平静】「二」', '【顾清|平静】「三」'].join('\n\n') })
  const put = (where, head) => call(`${at}/sprites/${where}`, 'PUT', { image: url(head) })
  await put('nian01', 0.12)
  // By itself this one would stand whole: it goes with the usual one.
  await put('nian01/outfits/gown01', 0.155)
  await put('gu0001', 0.2)
  await call('/api/chats', 'POST', { cardId: card.id })
  const page = await openPage(`${root}/?mute`, { width: 1200, height: 860 })
  t.after(() => page.close())
  const kept = { vnMode: [card.id], vnRulesOffer: { never: true }, vnPresetOffer: 'never', vnTried: true, vnPrefs: { speed: 'instant', newScene: 'off', newSprite: 'off', image: false, read: false } }
  await page.evaluate(`for (const [k, v] of Object.entries(${JSON.stringify(kept)})) localStorage.setItem('cicatavern.' + k, JSON.stringify(v)); window.__before = true; location.reload()`)
  await page.clickWhen(`!window.__before && document.documentElement.dataset.edition && [...document.querySelectorAll('#card-list li')].find(li => li.textContent.includes('雨巷'))`)
  await page.until(`document.querySelector('.stage.vn-on') && document.querySelector('.vn-text:not(.vn-ruler) p')`)
  const key = name => page.evaluate(`document.body.dispatchEvent(new KeyboardEvent('keydown', { key: '${name}', bubbles: true, cancelable: true }))`)
  for (let i = 0; i < 6; i++) await key('ArrowLeft')
  /** The line `words` on screen, `who` there in a picture about `height` high. */
  const stands = (words, who, height) => page.until(`document.querySelector('.vn-text:not(.vn-ruler)').textContent.includes('${words}') && [...document.querySelectorAll('.vn-actor.show')].some(actor => actor.dataset.who === '${who}' && [...actor.querySelectorAll(':scope > img.show')].some(image => Math.abs(image.naturalHeight - ${height}) < 5))`)
  const THIGH = HEIGHT * 0.58
  await stands('一', '沈念念', THIGH)
  await key('ArrowRight')
  await stands('二', '沈念念', THIGH)
  await key('ArrowRight')
  await stands('三', '顾清', HEIGHT)

  // 配图 → 立绘: every picture whole, however they stand.
  await page.clickWhen(`[...document.querySelectorAll('button')].find(b => (b.title || b.getAttribute('aria-label') || '').startsWith('配图设置：'))`)
  await page.clickWhen(`[...document.querySelectorAll('.vn-pop-page')].find(b => b.textContent.includes('角色说话时显示的立绘'))`)
  const group = label => `[...document.querySelectorAll('.vn-library[open] [role=group]')].find(row => row.getAttribute('aria-label') === '${label}')`
  const heights = `[...document.querySelectorAll('.vn-library[open] .vn-library-sprite img')].map(image => Math.round(image.naturalHeight / 10) * 10)`
  await page.until(`${heights}.length === 2 && ${heights}.every(height => height === ${HEIGHT})`)
  const pressed = where => page.evaluate(`[...${where}.querySelectorAll('[aria-pressed=true]')].map(b => b.textContent).join()`)
  assert.equal(await pressed(group('沈念念在台上的取景')), '自动')

  // 全身 for her: the stage follows at once, in every outfit.
  await page.clickWhen(`[...${group('沈念念在台上的取景')}.querySelectorAll('button')].find(b => b.textContent === '全身')`)
  await page.until(`${group('沈念念在台上的取景')}?.querySelector('[aria-pressed=true]')?.textContent === '全身'`)
  // By the keyboard: the window drawn again leaves the focus on the button pressed.
  await page.evaluate(`{ const b = [...${group('沈念念在台上的取景')}.querySelectorAll('button')].find(b => b.textContent === '半身'); b.focus(); b.click() } 0`)
  await page.until(`document.activeElement?.textContent === '半身' && document.activeElement.getAttribute('aria-pressed') === 'true'`)
  await page.evaluate(`{ const b = [...${group('沈念念在台上的取景')}.querySelectorAll('button')].find(b => b.textContent === '全身'); b.focus(); b.click() } 0`)
  await page.until(`document.activeElement?.textContent === '全身' && document.activeElement.getAttribute('aria-pressed') === 'true'`)
  await stands('三', '沈念念', HEIGHT)
  assert.equal((await call(`${at}/media`)).roster[0].whole, true)
  // Everyone at once: 半身, which leaves one drawn so as she is.
  const all = `[...document.querySelectorAll('.vn-library[open] .vn-library-mode')].find(row => row.textContent.startsWith('所有人的台上取景'))`
  assert.equal(await pressed(all), '', 'not all alike')
  await page.clickWhen(`[...${all}.querySelectorAll('button')].find(b => b.textContent === '半身')`)
  await page.until(`${all}?.querySelector('[aria-pressed=true]')?.textContent === '半身'`)
  await stands('三', '沈念念', THIGH)
  await stands('三', '顾清', HEIGHT)
  assert.deepEqual((await call(`${at}/media`)).roster.map(entry => entry.whole), [false, false])
})

// 立绘 page of the visual novel (web/vn.js renderLibrary) with many cast members: a picture finished, the list drawn
// again stays where it was scrolled to and the one just drawn lights up, on a computer and a phone. And 立绘微动's
// 眨眼 with a 画图方式 that cannot edit a picture (web/live-maker.js): 做眨眼 can still be pressed, says why there will
// be no blinking and the two ways to have it, and the player's own closed-eye picture is taken (one of another shape
// turned down). In a real browser (skipped where there is no Chrome or Edge), drawing with a fake images API.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { deflateSync } from 'node:zlib'
import { createApp } from '../server/http.mjs'
import { writeCardPng } from '../server/cards.mjs'
import { cleanMedia } from '../server/media.mjs'
import { normalizeProvider } from '../server/providers.mjs'
import { browserPath, openPage } from './browser-page.mjs'

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
const crc = bytes => {
  let c = 0xffffffff
  for (const b of bytes) c = crcTable[(c ^ b) & 255] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}
const chunk = (type, data) => {
  const length = Buffer.alloc(4)
  length.writeUInt32BE(data.length)
  const body = Buffer.concat([Buffer.from(type), data])
  const sum = Buffer.alloc(4)
  sum.writeUInt32BE(crc(body))
  return Buffer.concat([length, body, sum])
}
/** An RGB PNG of w × h, each pixel from pixel(x, y). */
function png(w, h, pixel) {
  const raw = Buffer.alloc((w * 3 + 1) * h)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * (w * 3 + 1) + 1 + x * 3
      ;[raw[i], raw[i + 1], raw[i + 2]] = pixel(x, y)
    }
  }
  const head = Buffer.alloc(13)
  head.writeUInt32BE(w, 0)
  head.writeUInt32BE(h, 4)
  head[8] = 8
  head[9] = 2
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))])
}
// A 立绘 on plain white: a round head with two eyes, a body below.
const FIGURE = png(300, 400, (x, y) => {
  const head = (x - 150) ** 2 + (y - 110) ** 2 < 55 ** 2
  const body = y > 160 && y < 390 && Math.abs(x - 150) < 40 + (y - 160) * 0.35
  const eye = (Math.abs(x - 130) < 6 || Math.abs(x - 170) < 6) && Math.abs(y - 105) < 5
  return eye ? [20, 20, 20] : head ? [250, 220, 200] : body ? [200, 40, 90] : [255, 255, 255]
})
const NAMES = ['林一', '周二', '张三', '李四', '王五', '赵六', '孙七', '钱八', '吴九', '郑十', '冯十一', '陈十二']

async function tavern(t, { player = false } = {}) {
  const fake = createServer(async (req, res) => {
    for await (const _ of req);
    res.writeHead(200, { 'content-type': 'application/json' })
    if (req.url.endsWith('/chat/completions')) return res.end(JSON.stringify({ model: 'helper', choices: [{ message: { content: 'ok' } }], usage: { prompt_tokens: 1, completion_tokens: 1 } }))
    // Long enough for the page to show it being drawn.
    await new Promise(resolve => setTimeout(resolve, 600))
    res.end(JSON.stringify({ data: [{ b64_json: FIGURE.toString('base64') }] }))
  })
  await new Promise(resolve => fake.listen(0, '127.0.0.1', resolve))
  // Closed whatever got started: one that fails to start (ENOBUFS on a busy Windows machine) must not leave the fake
  // open, which keeps the file's process alive after its tests.
  let dataRoot = null
  let app = null
  let listening = null
  t.after(async () => {
    app?.network.stop()
    listening?.closeAllConnections?.()
    listening?.close()
    fake.close()
    if (dataRoot) await rm(dataRoot, { recursive: true, force: true, maxRetries: 5 })
  })
  dataRoot = await mkdtemp(path.join(tmpdir(), 'library-stay-'))
  app = createApp({ dataRoot, proxy: 'off', edition: 'release' })
  listening = await app.listen({ port: 0 })
  const root = `http://127.0.0.1:${listening.address().port}`
  const call = async (pathname, { method = 'GET', body } = {}) => {
    const res = await fetch(`${root}${pathname}`, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: body ? JSON.stringify(body) : undefined })
    return res.json()
  }
  const provider = normalizeProvider({ name: '本机', api: 'openai-completions', baseURL: `http://127.0.0.1:${fake.address().port}/v1`, apiKey: 'sk-library', models: ['helper'] })
  await app.store.saveProviders([provider])
  // An images model that draws but cannot edit a picture (no blinking from it).
  await app.store.saveSettings({ privacyNotice: 1, media: cleanMedia({ helperModel: `${provider.id}/helper`, imageProvider: provider.id, imageModel: 'moss-image' }) })
  const card = await call('/api/cards/import', { method: 'POST', body: { filename: 'x.png', data: writeCardPng(FIGURE, { spec: 'chara_card_v2', spec_version: '2.0', data: { name: '十二楼', description: '一座楼', first_mes: '“你来了。”林一说。', extensions: {} } }).toString('base64') } })
  const { roster } = await call(`/api/cards/${card.id}/media`, { method: 'PUT', body: { roster: [...NAMES.map(name => ({ name, kind: 'girl', looks: 'black hair, white dress' })), ...(player ? [{ name: '主角', player: true, looks: 'short brown hair, coat' }] : [])] } })
  const row = (mes, user) => ({ name: user ? '小舟' : '十二楼', is_user: user, is_system: false, send_date: 'August 4, 2026 4:35am', mes, extra: {} })
  const rows = [{ user_name: '小舟', character_name: '十二楼', create_date: '2026-08-04@04h35m41s', chat_metadata: {} }, row('“你来了。”林一说。', false), row('我点点头。', true), row('“陈十二在楼上。”林一笑了笑。', false)]
  await call('/api/chats/import-sillytavern', { method: 'POST', body: { cardId: card.id, filename: '十二楼夜话.jsonl', text: rows.map(one => JSON.stringify(one)).join('\n') } })
  return { root, call, card, roster }
}

/** The chat open in the visual novel, its 立绘 page open. */
async function openLibrary(page) {
  await page.clickWhen(`[...document.querySelectorAll('li')].find(li => li.textContent.includes('十二楼夜话'))`)
  await page.clickWhen(`[...document.querySelectorAll('button')].find(b => (b.title || '').startsWith('视觉小说模式：'))`)
  // 开启游戏规则? asked the first time a card is read so.
  await page.clickWhen(`[...document.querySelectorAll('button')].find(b => b.textContent.trim() === '先不开' && b.offsetParent)`, 8000).catch(() => {})
  await page.clickWhen(`[...document.querySelectorAll('button')].find(b => (b.title || b.getAttribute('aria-label') || '').startsWith('配图设置：'))`)
  await page.clickWhen(`[...document.querySelectorAll('.vn-pop-page')].find(b => b.textContent.includes('角色说话时显示的立绘'))`)
  await page.until(`document.querySelectorAll('.vn-library[open] .vn-library-grid > figure').length >= ${NAMES.length}`)
}

// The figure of someone in the list, as an expression.
const figureOf = name => `([...document.querySelectorAll('.vn-library .vn-library-grid > figure')].find(f => f.querySelector('figcaption b')?.textContent === ${JSON.stringify(name)}))`

for (const [label, size] of [['a computer', { width: 1200, height: 900 }], ['a phone', { width: 390, height: 844 }]]) {
  test(`立绘 page: a picture drawn far down the list keeps the list where it was and lights the one drawn, on ${label} (in a browser)`, { skip: !browserPath() && 'no Chrome or Edge here', timeout: 180000 }, async t => {
    const { root } = await tavern(t)
    const page = await openPage(`${root}/?mute`, size)
    t.after(() => page.close())
    await openLibrary(page)
    // Scrolled to the last but one, its 画立绘 pressed.
    const before = await page.evaluate(`(async () => {
      const grid = document.querySelector('.vn-library'); // the window scrolls, not the list in it
      ${figureOf('冯十一')}.scrollIntoView({ block: 'center' })
      await new Promise(resolve => setTimeout(resolve, 200))
      return { grid: grid.scrollTop, top: ${figureOf('冯十一')}.getBoundingClientRect().top }
    })()`)
    assert.ok(before.grid > 500, `scrolled well down the list (${before.grid})`)
    await page.clickWhen(`[...${figureOf('冯十一')}.querySelectorAll('button')].find(b => b.textContent === '画立绘')`)
    // (林一, who speaks in the opening, may be drawn by itself first: 没有立绘的角色说话时 自动画.)
    const after = await page.once(`${figureOf('冯十一')}?.classList.contains('vn-just-drawn')`, `({ drawn: ${figureOf('冯十一')}.querySelector('figcaption b')?.textContent, grid: document.querySelector('.vn-library').scrollTop, top: ${figureOf('冯十一')}.getBoundingClientRect().top, label: ${figureOf('冯十一')}.textContent.includes('画的立绘') })`)
    assert.equal(after.drawn, '冯十一', 'the one drawn lights up')
    assert.ok(after.label, 'shown as drawn')
    assert.ok(Math.abs(after.top - before.top) < 40, `where it was on the screen (${before.top} → ${after.top})`)
    // The light goes off by itself.
    await page.until(`!document.querySelector('.vn-library .vn-just-drawn')`, 8000)

    // One of its expressions (drawn from the 立绘 now there): the list stays, its cell lights up.
    const grid = await page.evaluate(`(async () => {
      ${figureOf('冯十一')}.querySelector('.vn-faces').scrollIntoView({ block: 'center' })
      await new Promise(resolve => setTimeout(resolve, 200))
      return [...${figureOf('冯十一')}.querySelectorAll('.vn-face')].find(c => c.textContent.includes('害羞')).getBoundingClientRect().top
    })()`)
    await page.clickWhen(`[...${figureOf('冯十一')}.querySelectorAll('.vn-face')].find(c => c.textContent.includes('害羞'))?.querySelector('button')`)
    const face = await page.once(`document.querySelector('.vn-library .vn-face.vn-just-drawn')`, `({ text: document.querySelector('.vn-library .vn-just-drawn').textContent, grid: document.querySelector('.vn-library .vn-just-drawn').getBoundingClientRect().top })`)
    assert.match(face.text, /害羞/)
    assert.ok(Math.abs(face.grid - grid) < 40, `where it was on the screen (${grid} → ${face.grid})`)
    // Another tab and back: from its top, as before.
    await page.clickWhen(`[...document.querySelectorAll('.vn-library-tabs button')].find(b => b.textContent === '场景')`)
    await page.until(`document.querySelector('.vn-library h2')?.textContent === '场景'`)
    await page.clickWhen(`[...document.querySelectorAll('.vn-library-tabs button')].find(b => b.textContent === '立绘')`)
    assert.equal(await page.once(`document.querySelector('.vn-library h2')?.textContent === '立绘' && document.querySelector('.vn-library .vn-library-grid')`, `document.querySelector('.vn-library').scrollTop`), 0)
  })
}

test('微动 with a 画图方式 that cannot edit: 做眨眼 pressable, why and what to do said, the player\'s closed eyes taken (in a browser, on a phone)', { skip: !browserPath() && 'no Chrome or Edge here', timeout: 180000 }, async t => {
  const { root, call, card, roster } = await tavern(t)
  const who = roster.find(entry => entry.name === '冯十一')
  // A 立绘 there already (uploaded), 微动 opened on it.
  await call(`/api/cards/${card.id}/sprites/${who.id}`, { method: 'PUT', body: { image: `data:image/png;base64,${FIGURE.toString('base64')}` } })
  const page = await openPage(`${root}/?mute`, { width: 390, height: 844 })
  t.after(() => page.close())
  // Remembered as 不眨眼 last time on this device: the note waits until 做眨眼 is pressed.
  await page.evaluate(`localStorage.setItem('cicatavern.liveStill', '1')`)
  await openLibrary(page)
  await page.clickWhen(`[...${figureOf('冯十一')}.querySelectorAll('button')].find(b => b.textContent.startsWith('微动'))`)
  const seg = `[...document.querySelectorAll('dialog.live-maker .lm-blink-seg button')]`
  await page.until(`document.querySelector('dialog.live-maker .lm-backend')?.textContent.includes('moss-image')`)
  const still = await page.evaluate(`({ disabled: ${seg}.map(b => b.disabled), note: document.querySelector('dialog.live-maker .lm-edit-note').hidden })`)
  assert.deepEqual(still.disabled, [false, false], 'neither choice greyed out')
  assert.equal(still.note, true)
  await page.clickWhen(`${seg}.find(b => b.textContent === '做眨眼')`)
  // The three eyes are drawn once the 立绘 is decoded (drawEyes), which a busy machine may not have done when the note shows.
  const blink = await page.once(`!document.querySelector('dialog.live-maker .lm-edit-note').hidden && document.querySelectorAll('dialog.live-maker .lm-eye-up').length === 2`, `({
    note: document.querySelector('dialog.live-maker .lm-edit-note').textContent,
    pressed: ${seg}.map(b => b.getAttribute('aria-pressed')),
    change: [...document.querySelectorAll('dialog.live-maker .lm-edit-note button')].map(b => b.textContent),
    uploads: [...document.querySelectorAll('dialog.live-maker .lm-eye-up')].map(b => b.textContent),
    make: document.querySelector('dialog.live-maker .lm-actions .btn.primary').textContent,
    again: document.querySelector('dialog.live-maker .lm-actions .btn:not(.primary)').disabled,
  })`)
  assert.match(blink.note, /OpenAI · moss-image）不能照着图改眼睛/)
  assert.match(blink.note, /自己上传/)
  assert.deepEqual(blink.pressed, ['true', 'false'])
  assert.deepEqual(blink.change, ['换一种画图方式…'])
  assert.deepEqual(blink.uploads, ['上传', '上传'])
  assert.equal(blink.make, '生成（不眨眼）')
  assert.equal(blink.again, true, '只重做眨眼 still needs a 画图方式 that edits')
  assert.equal(await page.evaluate(`localStorage.getItem('cicatavern.liveStill')`), '0')

  // The player's own pictures, given to the file input the upload opens.
  const upload = (which, width, height) => page.evaluate(`(async () => {
    const view = await (await fetch(${JSON.stringify(`/api/cards/${card.id}/sprites`)}, { headers: { 'x-agent-tavern': '1' } })).json()
    const source = await createImageBitmap(await (await fetch(${JSON.stringify(`/api/sprites/${card.id}/`)} + view.sprites[${JSON.stringify(who.id)}].file)).blob())
    const canvas = Object.assign(document.createElement('canvas'), { width: ${width}, height: ${height} })
    const context = canvas.getContext('2d')
    context.fillStyle = '#fff'
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.drawImage(source, 0, 0, 300, 400)
    // Eyes shut: the skin over them, a line where they were.
    context.fillStyle = 'rgb(250,220,200)'
    context.fillRect(122, 98, 56, 14)
    context.fillStyle = 'rgb(30,30,30)'
    context.fillRect(124, 105, 12, 2)
    context.fillRect(164, 105, 12, 2)
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'))
    const click = HTMLInputElement.prototype.click
    HTMLInputElement.prototype.click = function () {
      if (this.type !== 'file') return click.call(this)
      HTMLInputElement.prototype.click = click
      const files = new DataTransfer()
      files.items.add(new File([blob], 'eyes.png', { type: 'image/png' }))
      this.files = files.files
      this.dispatchEvent(new Event('change'))
    }
    document.querySelectorAll('dialog.live-maker .lm-eye-up')[${which}].click()
  })()`)
  // Not before the 立绘 is read (its small copy with the head box is there then): pressed earlier, 上传 says to wait.
  await page.until(`document.querySelector('dialog.live-maker .lm-thumb')`, 30000)
  // Another shape: turned down, nothing kept.
  await upload(1, 400, 400)
  await page.until(`[...document.querySelectorAll('.toast, [role=status], [role=alert]')].some(n => n.textContent.includes('长宽比例不一样'))`)
  assert.equal((await call(`/api/cards/${card.id}/sprites`)).sprites[who.id].live?.blink, undefined)
  // The same 立绘, eyes shut: kept as its closed eyes.
  await upload(1, 300, 400)
  await page.until(`document.querySelector('dialog.live-maker .lm-has')?.textContent.includes('闭眼')`)
  assert.match((await call(`/api/cards/${card.id}/sprites`)).sprites[who.id].live?.blink ?? '', /\.(webp|png)$/)
  assert.deepEqual(await page.once(`[...document.querySelectorAll('dialog.live-maker .lm-eye-cell > span')].map(s => s.textContent).join() === '睁开,半闭（没有）,闭上'`, `[...document.querySelectorAll('dialog.live-maker .lm-eye-up')].map(b => b.textContent)`), ['上传', '换一张'])
})

test('立绘 page: the player (名册 主角) has expressions too, drawn from their 立绘 like anyone else (in a browser)', { skip: !browserPath() && 'no Chrome or Edge here', timeout: 180000 }, async t => {
  const { root, call, card, roster } = await tavern(t, { player: true })
  const me = roster.find(entry => entry.player)
  await call(`/api/cards/${card.id}/sprites/${me.id}`, { method: 'PUT', body: { image: `data:image/png;base64,${FIGURE.toString('base64')}` } })
  const page = await openPage(`${root}/?mute`, { width: 1200, height: 900 })
  t.after(() => page.close())
  await openLibrary(page)
  // Named as the chat's player, last in the list.
  const mine = `([...document.querySelectorAll('.vn-library .vn-library-grid > figure')].find(f => f.querySelector('figcaption b')?.textContent.endsWith('（玩家）')))`
  const row = await page.once(`${mine}?.querySelector('.vn-faces-head')`, `({ count: ${mine}.querySelector('.vn-faces-head span').textContent, tools: [...${mine}.querySelectorAll('.vn-faces-head button')].map(b => [b.textContent, b.disabled]), cells: ${mine}.querySelectorAll('.vn-face').length })`)
  assert.equal(row.count, '表情 0/7')
  assert.deepEqual(row.tools, [['导入表情包', false], ['画一套表情', false]])
  assert.equal(row.cells, 7)
  await page.evaluate(`${mine}.querySelector('.vn-faces').scrollIntoView({ block: 'center' })`)
  await page.clickWhen(`[...${mine}.querySelectorAll('.vn-face')].find(c => c.textContent.includes('微笑'))?.querySelector('button')`)
  assert.match(await page.once(`${mine}?.querySelector('.vn-face.vn-just-drawn')`, `${mine}.querySelector('.vn-face.vn-just-drawn').textContent`), /微笑/)
  assert.equal(await page.evaluate(`${mine}.querySelector('.vn-faces-head span').textContent`), '表情 1/7')
  assert.ok((await call(`/api/cards/${card.id}/sprites`)).expressions[me.id]?.smile?.file, 'kept as the player 微笑')
})

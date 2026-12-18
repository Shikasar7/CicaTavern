// The visual novel's stage (web/vn.js spriteSources): the card's own picture stands in for its character only when it
// is one. A see-through cover that is a title's lettering used to be taken for a 立绘 already cut out, and floated
// over the story on every line the card's name was taken to say (2026-12-16, seen on a phone). In a real browser.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { crc32, deflateSync } from 'node:zlib'
import { createApp } from '../server/http.mjs'
import { writeCardPng } from '../server/cards.mjs'
import { browserPath, openPage } from './browser-page.mjs'

/** An RGBA PNG of w × h, each pixel from pixel(x, y). */
function png(w, h, pixel) {
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data])
    const [length, sum] = [Buffer.alloc(4), Buffer.alloc(4)]
    length.writeUInt32BE(data.length)
    sum.writeUInt32BE(crc32(body) >>> 0)
    return Buffer.concat([length, body, sum])
  }
  const raw = Buffer.alloc((w * 4 + 1) * h)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) raw.set(pixel(x, y), y * (w * 4 + 1) + 1 + x * 4)
  const head = Buffer.alloc(13)
  head.writeUInt32BE(w, 0)
  head.writeUInt32BE(h, 4)
  head[8] = 8
  head[9] = 6
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))])
}
const NOTHING = [0, 0, 0, 0]
const LETTERS = png(400, 600, (x, y) => { const u = (x + y * 0.3) % 70; const v = (y + x * 0.2) % 90; return (u > 10 && u < 50 && v > 15 && v < 28) || (u > 24 && u < 36 && v > 15 && v < 75) ? [10, 10, 10, 255] : NOTHING })
const GIRL = png(300, 500, (x, y) => ((x - 150) ** 2 + (y - 90) ** 2 < 60 ** 2 ? [250, 220, 200, 255] : y > 140 && Math.abs(x - 150) < 60 + (y - 140) * 0.15 ? [90, 180, 170, 255] : NOTHING))
// The first line is nobody's by name: the card's own, as cards are read.
const STORY = '「等一下！」\n\n【秀妍|微笑】「要一起走吗？」\n\n走出便利店时，天色已经暗了下来。'

test('a see-through cover of lettering stays off the stage; one of a person still stands there (in a browser)', { skip: !browserPath() && 'no Chrome or Edge here', timeout: 180000 }, async t => {
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'cover-not-sprite-'))
  const app = createApp({ dataRoot, proxy: 'off', edition: 'release' })
  const listening = await app.listen({ port: 0 })
  t.after(async () => {
    listening.close()
    await rm(dataRoot, { recursive: true, force: true, maxRetries: 5 })
  })
  await app.store.saveSettings({ privacyNotice: 1 })
  const root = `http://127.0.0.1:${listening.address().port}`
  const call = async (pathname, method, body) => (await fetch(`${root}${pathname}`, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: JSON.stringify(body) })).json()
  for (const [name, cover, onStage] of [['练习生日记', LETTERS, ['秀妍']], ['林青禾', GIRL, ['林青禾', '秀妍']]]) {
    const card = await call('/api/cards/import', 'POST', { filename: 'x.png', data: writeCardPng(cover, { spec: 'chara_card_v2', spec_version: '2.0', data: { name, description: '街角的故事', first_mes: STORY, extensions: {} } }).toString('base64') })
    const { roster } = await call(`/api/cards/${card.id}/media`, 'PUT', { roster: [{ name: '秀妍', kind: 'girl', looks: 'long hair' }] })
    await call(`/api/cards/${card.id}/sprites/${roster[0].id}`, 'PUT', { image: `data:image/png;base64,${GIRL.toString('base64')}` })
    const row = (mes, user) => ({ name: user ? '我' : name, is_user: user, is_system: false, send_date: 'August 4, 2026 4:35am', mes, extra: {} })
    const rows = [{ user_name: '我', character_name: name, create_date: '2026-08-04@04h35m41s', chat_metadata: {} }, row('开始。', false), row('走吧', true), row(STORY, false)]
    await call('/api/chats/import-sillytavern', 'POST', { cardId: card.id, filename: `${name}的夜晚.jsonl`, text: rows.map(one => JSON.stringify(one)).join('\n') })
    const page = await openPage(`${root}/?mute`, { width: 390, height: 844 })
    t.after(() => page.close())
    await page.clickWhen(`[...document.querySelectorAll('li')].find(li => li.textContent.includes('${name}的夜晚'))`)
    await page.click('#vn-toggle:not([hidden])')
    // What it offers the first time (游戏规则, the visual novel's preset) is put away.
    for (const answer of ['先不开', '这次不用']) await page.clickWhen(`[...document.querySelectorAll('button')].find(b => b.textContent.trim() === '${answer}' && b.offsetParent)`, 6000).catch(() => {})
    await page.until(`document.querySelector('.vn-text')?.textContent.includes('等一下')`)
    // On to the line after 秀妍's, whoever is there by then.
    for (const words of ['要一起走吗', '天色已经']) await page.until(`(() => { if (document.querySelector('.vn-text')?.textContent.includes('${words}')) return true; document.querySelector('.vn-box')?.click(); return false })()`)
    await page.until(`[...document.querySelectorAll('.vn-actor.show')].some(one => one.dataset.who === '秀妍')`)
    assert.deepEqual(await page.evaluate(`[...document.querySelectorAll('.vn-actor.show')].map(one => one.dataset.who)`), onStage, name)
    if (process.env.SHOTS) await (await import('node:fs/promises')).writeFile(path.join(process.env.SHOTS, `cover-${onStage.length}.png`), await page.screenshot())
    await page.close()
  }
})

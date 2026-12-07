// 工坊: what the 3.0.0 screenshots found (the release session, 2026-12-07), run for real in a browser against a source
// and a backend on this machine: 我的发布's 自我介绍 filled in; 已安装 saying of a 正则集 what the chat does with it; a
// card's 世界书 put on it when it is installed; the tabs not left lit on the publish page.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { writeCardPng } from '../server/cards.mjs'
import { newKeyPair, OFFICIAL } from '../server/workshop/format.mjs'
import { buildSource } from '../scripts/workshop-source.mjs'
import { browserPath, openPage } from './browser-page.mjs'

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64')
const KEYS = newKeyPair()
// The card's opening shows a page with 城门 in it; 城门高亮 colours the word (styles only), 对白上色 colours what is
// said in 「」 (styles only, and no 「」 in the page).
const CARD = { meta: { id: 'me.yanhuiguan', type: 'card', name: '雁回关', version: '1.0.0', rating: 'all', fileName: 'me.yanhuiguan-1.0.0.png', requires: { items: [{ id: 'me.north', version: '>=1.0.0' }] }, scripts: { read: true } }, bytes: writeCardPng(PNG, { spec: 'chara_card_v2', spec_version: '2.0', data: { name: '雁回关', description: '边关。', first_mes: '「到了。」\n```html\n<div id="gate">城门开着</div>\n```', extensions: {} } }) }
const BOOK = { meta: { id: 'me.north', type: 'worldbook', name: '北境设定集', version: '1.0.0', rating: 'all', fileName: 'me.north-1.0.0.json' }, bytes: Buffer.from(JSON.stringify({ name: '北境设定集', entries: { 0: { uid: 0, key: ['北境'], content: '北境很冷。', comment: '地点' } } })) }
const regexSet = (id, name, find, replace) => ({ meta: { id, type: 'regex', name, version: '1.0.0', rating: 'all', fileName: `${id}-1.0.0.json` }, bytes: Buffer.from(JSON.stringify([{ id: 'r1', scriptName: name, findRegex: find, replaceString: replace, placement: [2] }])) })
const GATE = regexSet('me.gate', '城门高亮', '/城门/g', '<span style="color:#c33">城门</span>')
const SPEECH = regexSet('me.speech', '对白上色', '/「([^」]*)」/g', '<span style="color:#36c">「$1」</span>')

async function serve(t, handler) {
  const server = http.createServer(handler)
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => { server.closeAllConnections?.(); server.close() })
  return `http://127.0.0.1:${server.address().port}`
}

async function world(t) {
  const files = buildSource({ items: [CARD, BOOK, GATE, SPEECH], privateKeyPem: KEYS.privateKeyPem })
  const source = await serve(t, (req, res) => {
    const found = files.get(decodeURIComponent(new URL(req.url, 'http://x').pathname.slice(1)))
    res.writeHead(found ? 200 : 404)
    res.end(found ?? undefined)
  })
  // A backend as it was before /me gave `about`: the introduction only on the author page.
  const backend = await serve(t, (req, res) => {
    const url = new URL(req.url, 'http://x')
    const json = value => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(value)) }
    if (url.pathname === '/v1/me') return json({ identity: { uid: 'u1', handle: 'me', name: '雨夜写卡人', avatar: null, role: 'user', since: '2026-11-01' }, notices: 0 })
    if (url.pathname === '/v1/authors/me') return json({ handle: 'me', name: '雨夜写卡人', about: '写边关的故事。', since: '2026-11-01', keys: [], followers: 0, avatar: null })
    if (url.pathname === '/v1/stats') return json({ at: '2026-12-07', items: {} })
    if (url.pathname === '/v1/last-comments') return json({ items: {} })
    if (url.pathname.endsWith('/comments')) return json({ comments: [], count: 0 })
    if (url.pathname === '/v1/me/submissions') return json({ submissions: [] })
    res.writeHead(404, { 'content-type': 'application/json' })
    res.end('{"error":"not-found"}')
  })
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'tavern-shots-'))
  await mkdir(path.join(dataRoot, 'workshop'), { recursive: true })
  await writeFile(path.join(dataRoot, 'workshop', 'session.json'), JSON.stringify({ token: 't', identity: { uid: 'u1', handle: 'me', name: '雨夜写卡人', role: 'user' } }))
  const app = createApp({ dataRoot, proxy: 'off', edition: 'release', workshop: { sources: [{ ...OFFICIAL, keys: [KEYS.publicKey], addresses: [{ name: 'a', base: source }] }], backend: [`${backend}/v1`] } })
  const listening = await app.listen({ port: 0 })
  t.after(async () => {
    app.network.stop()
    listening.closeAllConnections?.()
    listening.close()
    await rm(dataRoot, { recursive: true, force: true, maxRetries: 5 })
  })
  const root = `http://127.0.0.1:${listening.address().port}`
  const call = async (pathname, { method = 'GET', body } = {}) => {
    const res = await fetch(`${root}${pathname}`, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: body ? JSON.stringify(body) : undefined })
    return { status: res.status, body: await res.json().catch(() => null) }
  }
  await app.store.saveSettings({ privacyNotice: 1 })
  await call('/api/workshop/agree', { method: 'POST', body: {} })
  await call('/api/workshop/refresh', { method: 'POST' })
  return { root, call, dataRoot }
}

test('the 3.0.0 screenshots: a card\'s 世界书 goes on it at install; 我的发布 shows the 自我介绍; the publish page lights no tab; 已安装 says of a 正则集 what the chat does (in a browser)', { skip: !browserPath() && 'no Chrome or Edge here' }, async t => {
  const { root, call } = await world(t)
  const page = await openPage(`${root}/?mute`)
  t.after(() => page.close())
  const until = async (expression, ms = 45000) => { // GitHub's builders are slow
    const end = Date.now() + ms
    for (;;) {
      const value = await page.evaluate(expression).catch(() => null)
      if (value) return value
      if (Date.now() > end) throw new Error(`timed out: ${expression}`)
      await new Promise(resolve => setTimeout(resolve, 200))
    }
  }
  await new Promise(resolve => setTimeout(resolve, 2500))
  await page.evaluate("document.querySelectorAll('dialog[open]').forEach(d => d.close()); document.getElementById('workshop-open').click()")
  await until("[...document.querySelectorAll('.workshop-dialog .ws-tile')].some(tile => tile.textContent.includes('雁回关'))")

  // 3: the preview says the 世界书 goes on the card, ticked; installed, it is on it.
  await page.evaluate("[...document.querySelectorAll('.workshop-dialog .ws-tile')].find(tile => tile.textContent.includes('雁回关')).click()")
  await until("[...document.querySelectorAll('.workshop-dialog button')].some(b => b.textContent === '安装…')")
  await page.evaluate("[...document.querySelectorAll('.workshop-dialog button')].find(b => b.textContent === '安装…').click()")
  const preview = await until("document.querySelector('.workshop-dialog .ws-preview')?.textContent")
  assert.match(preview, /世界书列表里加一本「北境设定集」，会挂到「雁回关」上/)
  assert.match(preview, /世界书「北境设定集」会挂到「雁回关」上/)
  assert.equal(await page.evaluate("document.querySelector('.workshop-dialog [data-attach=\"worldbook|me.north\"]').checked"), true, 'ticked, and can be unticked')
  // The reviewer's 3-b on e1f3ca7: unticked, both lines say it is put on no card; ticked again, on the card.
  const box = "document.querySelector('.workshop-dialog [data-attach=\"worldbook|me.north\"]')"
  await page.evaluate(`${box}.click()`)
  const off = await page.evaluate("document.querySelector('.workshop-dialog .ws-preview').textContent")
  assert.match(off, /世界书列表里加一本「北境设定集」，不挂到任何卡上/)
  assert.match(off, /世界书「北境设定集」不挂到「雁回关」上/)
  await page.evaluate(`${box}.click()`)
  assert.match(await page.evaluate("document.querySelector('.workshop-dialog .ws-preview').textContent"), /世界书列表里加一本「北境设定集」，会挂到「雁回关」上/)
  await page.evaluate("[...document.querySelectorAll('.workshop-dialog .ws-preview button')].find(b => b.textContent === '安装').click()")
  const installed = await (async () => {
    for (let i = 0; i < 75; i++) {
      const { body } = await call('/api/workshop/installed')
      const card = body?.items?.find(item => item.id === 'me.yanhuiguan')
      const book = body?.items?.find(item => item.id === 'me.north')
      if (card && book) {
        const cards = (await call('/api/cards')).body
        if (cards.find(one => one.id === card.localId)?.worldbookIds?.includes(book.localId)) return { card, book }
      }
      await new Promise(resolve => setTimeout(resolve, 200))
    }
    return null
  })()
  assert.ok(installed, '北境设定集 is on 雁回关')

  // 4: the publish page (from 已安装) lights no tab; back, 已安装 is lit again.
  await page.evaluate("[...document.querySelectorAll('.workshop-dialog .ws-tabs [role=tab]')].find(b => b.textContent === '已安装').click()")
  await until("document.querySelector('.workshop-dialog .ws-tabs .active')?.textContent === '已安装'")
  await page.evaluate("document.querySelector('.workshop-dialog .ws-publish-open').click()")
  await until("document.querySelector('.workshop-dialog .ws-publish-pick')")
  assert.equal(await page.evaluate("document.querySelectorAll('.workshop-dialog .ws-tabs .active, .workshop-dialog .ws-tabs [aria-selected=\"true\"]').length"), 0, 'no tab lit on the publish page')
  await page.evaluate("document.querySelector('.workshop-dialog .ws-back').click()")
  await until("document.querySelector('.workshop-dialog .ws-tabs .active')?.textContent === '已安装'")

  // 1: 我的发布's 自我介绍, from the author page when /me does not give it.
  await page.evaluate("[...document.querySelectorAll('.workshop-dialog .ws-tabs [role=tab]')].find(b => b.textContent === '我的发布').click()")
  assert.equal(await until("document.querySelector('.workshop-dialog .ws-profile textarea')?.value"), '写边关的故事。')

  // 2: 城门高亮 (styles only) changes the card's page, so the chat holds that page until it is trusted; 已安装 says the
  // same and offers to trust it, never 「不用信任」. 对白上色 (styles only) changes no page here.
  for (const id of ['me.gate', 'me.speech']) assert.equal((await call(`/api/workshop/items/${id}/install`, { method: 'POST', body: {} })).status, 200)
  const items = (await call('/api/workshop/installed')).body.items
  for (const id of ['me.gate', 'me.speech']) {
    const set = items.find(item => item.id === id)
    assert.equal((await call(`/api/regex/sets/${set.localId}/cards`, { method: 'PUT', body: { ids: [installed.card.localId] } })).status, 200)
  }
  await call('/api/chats', { method: 'POST', body: { cardId: installed.card.localId } })
  await page.evaluate('location.reload()')
  await new Promise(resolve => setTimeout(resolve, 2500))
  // The opening's one page (a held frame's content is put in after it loads, so it is found by where it is).
  const held = await until("(() => { const frame = document.querySelector('#transcript iframe[data-frame]'); return frame ? ('scriptsOff' in frame.dataset ? 'off' : 'on') : '' })()")
  assert.equal(held, 'off', 'the chat holds the page 城门高亮 changed')
  assert.match(await until("[...document.querySelectorAll('#transcript *')].map(n => n.textContent).find(text => /信任这个正则集/.test(text) && /城门高亮/.test(text)) || ''"), /城门高亮/)
  await page.evaluate("document.querySelectorAll('dialog[open]').forEach(d => d.close()); document.getElementById('workshop-open').click()")
  await until("document.querySelector('.workshop-dialog .ws-tabs')")
  await page.evaluate("[...document.querySelectorAll('.workshop-dialog .ws-tabs [role=tab]')].find(b => b.textContent === '已安装').click()")
  const rows = await until(`(() => {
    const rows = [...document.querySelectorAll('.workshop-dialog .workshop-trust')]
    if (rows.length < 2) return null
    return rows.map(row => ({ text: row.textContent, button: [...row.querySelectorAll('button')].some(b => b.textContent === '信任这个正则集') }))
  })()`)
  assert.ok(rows.every(row => !/不用信任/.test(row.text)), JSON.stringify(rows))
  assert.ok(rows.every(row => row.button), 'each can be trusted, as the chat asks')
})

test('the reviewer\'s 3-a on e1f3ca7: a 世界书 of the same id here already from another source is offered unticked, saying whose it is', async t => {
  const { call, dataRoot } = await world(t)
  // A world book here, recorded as installed under the same id, from a third-party source.
  const book = (await call('/api/worldbooks', { method: 'POST', body: { name: '别处的北境' } })).body
  assert.ok(book?.id, JSON.stringify(book))
  const record = source => ({ undo: null, items: { 'me.north': { id: 'me.north', source, type: 'worldbook', name: '北境设定集', label: '别处的北境', version: '1.0.0', serial: 1, localId: book.id, fileSha256: 'a'.repeat(64), fileName: 'me.north-1.0.0.json', installedAt: '2026-12-07T00:00:00.000Z', history: [] } } })
  await writeFile(path.join(dataRoot, 'workshop', 'installed.json'), JSON.stringify(record('tp-0123456789abcdef')))
  const preview = (await call('/api/workshop/items/me.yanhuiguan/preview')).body
  const north = preview.attach.find(one => one.id === 'me.north')
  assert.equal(north.ticked, false, 'not the copy the card was made with: unticked')
  assert.equal(north.localId, book.id)
  assert.match(north.fromName, /tp-0123456789abcdef/)
  // From this card's source: ticked, nothing to say.
  await writeFile(path.join(dataRoot, 'workshop', 'installed.json'), JSON.stringify(record('official')))
  const same = (await call('/api/workshop/items/me.yanhuiguan/preview')).body.attach.find(one => one.id === 'me.north')
  assert.equal(same.ticked, true)
  assert.equal(same.fromName, undefined)
})

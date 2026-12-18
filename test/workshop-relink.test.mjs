// 接上以前的发布 (the user, 2026-12-10): a card published from here (online or as a file), then deleted and imported again
// under a new id, started over as a new work on the 发布 page — an empty form, 1.0.0, the 条目名 to type again. Now a
// record whose item is gone (an orphan) can be taken over by the item that replaces it: the 发布 page asks at once (same
// name, or the only orphan), the 条目名 typed finds it too, and 我的发布 says 原来的卡不在了 with 选一个接着发…
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import http from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { writeCardPng } from '../server/cards.mjs'
import { newKeyPair, OFFICIAL } from '../server/workshop/format.mjs'
import { buildSource } from '../scripts/workshop-source.mjs'
import { browserPath, openPage } from './browser-page.mjs'

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64')
const THUMB = `data:image/png;base64,${PNG.toString('base64')}`
const OFFICIAL_KEYS = newKeyPair()
const cardPng = name => writeCardPng(PNG, { spec: 'chara_card_v2', spec_version: '2.0', data: { name, description: `${name}的设定`, first_mes: '你好。', extensions: {} } })
const INFO = { slug: 'frank', name: '星纹录', summary: '魔纹与契约。', description: '一座学院城。', version: '1.5.1', rating: '15', zone: 'sfw', ratingWhy: ['暴力'], tags: ['奇幻'], terms: { repost: false, remix: true, credit: true, source: '原创' } }

async function host(t, routes) {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x')
    req.resume().on('end', () => {
      const route = routes?.[`${req.method} ${url.pathname}`]
      res.writeHead(route ? 200 : 404, { 'content-type': 'application/json' })
      res.end(route ? JSON.stringify(route()) : '{}')
    })
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => { server.closeAllConnections?.(); server.close() })
  return `http://127.0.0.1:${server.address().port}`
}

/** Logged in as `tester` at a backend with no 投稿 (they were handed in as files), an empty official source. */
async function world(t) {
  const files = buildSource({ items: [], privateKeyPem: OFFICIAL_KEYS.privateKeyPem })
  const source = http.createServer((req, res) => {
    const body = files.get(decodeURIComponent(new URL(req.url, 'http://x').pathname.slice(1)))
    res.writeHead(body ? 200 : 404)
    res.end(body ?? undefined)
  })
  await new Promise(resolve => source.listen(0, '127.0.0.1', resolve))
  t.after(() => { source.closeAllConnections?.(); source.close() })
  const identity = { uid: 'u1', handle: 'tester', name: 'Tester', avatar: null, role: 'user', since: '2026-12-05', about: '', keys: [] }
  const backend = await host(t, {
    'GET /v1/stats': () => ({ at: '2026-12-10', items: {} }),
    'GET /v1/me': () => ({ identity, notices: 0 }),
    'GET /v1/submissions': () => ({ submissions: [] }),
    'GET /v1/notices': () => ({ notices: [] }),
    'GET /v1/me/creator': () => ({ level: null, score: 0, next: null, title: null, titles: [], achievements: [], discord: {} }),
  })
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'tavern-relink-'))
  await mkdir(path.join(dataRoot, 'workshop'), { recursive: true })
  await writeFile(path.join(dataRoot, 'workshop', 'session.json'), JSON.stringify({ token: 't', identity }))
  const app = createApp({ dataRoot, proxy: 'off', edition: 'release', workshop: { sources: [{ ...OFFICIAL, keys: [OFFICIAL_KEYS.publicKey], addresses: [{ name: 'a', base: `http://127.0.0.1:${source.address().port}` }] }], backend: [`${backend}/v1`] } })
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
    return { status: res.status, body: await res.json() }
  }
  await call('/api/settings', { method: 'PUT', body: { privacyNotice: 1 } })
  await call('/api/workshop/agree', { method: 'POST', body: {} })
  const importCard = async (name, file = 'x.png') => (await call('/api/cards/import', { method: 'POST', body: { filename: file, data: cardPng(name).toString('base64') } })).body
  // 只导出文件, with a thumbnail: the record, its form and its pictures kept here.
  const exported = async (localId, info = INFO) => {
    const made = await call('/api/workshop/publish/export', { method: 'POST', body: { type: 'card', localId, info, thumb: THUMB, pledge: { ownWork: true }, handle: 'tester' } })
    assert.equal(made.status, 200, JSON.stringify(made.body))
  }
  const prepare = async (localId, type = 'card') => (await call('/api/workshop/publish/prepare', { method: 'POST', body: { type, localId } })).body
  const relink = (localId, itemId, extra = {}) => call('/api/workshop/publish/relink', { method: 'POST', body: { type: 'card', localId, itemId, ...extra } })
  const mine = async () => Object.fromEntries((await call('/api/workshop/published?remote=0')).body.local.map(one => [one.itemId, one]))
  return { root, call, importCard, exported, prepare, relink, mine }
}

test('a card deleted and imported again: its record is an orphan, offered to the new card by name; 接上 makes the next 发布 its next version with its form and pictures', async t => {
  const { call, importCard, exported, prepare, relink, mine } = await world(t)
  const old = await importCard('星纹录')
  await exported(old.id)
  assert.equal((await mine())['tester.frank'].missing, false)
  await call(`/api/cards/${old.id}`, { method: 'DELETE' })
  assert.equal((await mine())['tester.frank'].missing, true, '我的发布 knows its card is gone')

  const again = await importCard('星纹录', 'frank.png')
  assert.notEqual(again.id, old.id)
  let prep = await prepare(again.id)
  assert.equal(prep.before, null)
  assert.equal(prep.nextVersion, '1.0.0')
  assert.deepEqual(prep.relink, [{ itemId: 'tester.frank', name: '星纹录', version: '1.5.1' }])
  assert.deepEqual(prep.others, [{ itemId: 'tester.frank', name: '星纹录', version: '1.5.1', orphan: true, owner: null }])

  // Publishing over the id without 接上 is refused (it would have taken the record silently).
  const over = await call('/api/workshop/publish/export', { method: 'POST', body: { type: 'card', localId: again.id, info: { ...INFO, version: '1.0.0' }, pledge: { ownWork: true }, handle: 'tester' } })
  assert.equal(over.status, 409)
  assert.match(over.body.error, /已经发布过「星纹录」/)

  const linked = await relink(again.id, 'tester.frank')
  assert.equal(linked.status, 200, JSON.stringify(linked.body))
  prep = await prepare(again.id)
  assert.equal(prep.before.itemId, 'tester.frank')
  assert.equal(prep.before.info.summary, '魔纹与契约。')
  assert.equal(prep.nextVersion, '1.5.2')
  assert.equal(prep.lastPictures.thumb, THUMB)
  assert.deepEqual(prep.relink, [])
  assert.equal((await mine())['tester.frank'].missing, false)
  // And it publishes as that: the same id, the next version.
  await exported(again.id, { ...INFO, version: '1.5.2' })
  assert.equal((await mine())['tester.frank'].version, '1.5.2')
})

test('接上 only takes an orphan of the same type onto an item with no record of its own; a record whose card is still here moves only when asked (move)', async t => {
  const { call, importCard, exported, prepare, relink, mine } = await world(t)
  const a = await importCard('雁回关')
  const b = await importCard('夜宴')
  await exported(a.id, { ...INFO, slug: 'yanhuiguan', name: '雁回关', version: '1.0.0' })
  // Not an orphan: listed with whose it is, not offered; taken only with move.
  let prep = await prepare(b.id)
  assert.deepEqual(prep.relink, [])
  assert.deepEqual(prep.others, [{ itemId: 'tester.yanhuiguan', name: '雁回关', version: '1.0.0', orphan: false, owner: '雁回关' }])
  const taken = await relink(b.id, 'tester.yanhuiguan')
  assert.equal(taken.status, 409)
  assert.match(taken.body.error, /原来的东西还在/)
  assert.equal((await mine())['tester.yanhuiguan'].localId, a.id, 'not taken')
  // Another type: never.
  const set = (await call('/api/regex/sets', { method: 'POST', body: { name: '雁回关', scripts: [] } })).body
  const wrongType = await call('/api/workshop/publish/relink', { method: 'POST', body: { type: 'regex', localId: set.id, itemId: 'tester.yanhuiguan' } })
  assert.equal(wrongType.status, 400)
  const setPrep = await prepare(set.id, 'regex')
  assert.deepEqual([setPrep.others, setPrep.relink], [[], []], 'a card\'s record is not offered to a 正则集')
  // An item with a record of its own takes no other.
  await exported(b.id, { ...INFO, slug: 'night', name: '夜宴', version: '1.0.0' })
  await call(`/api/cards/${a.id}`, { method: 'DELETE' })
  const hasOwn = await relink(b.id, 'tester.yanhuiguan')
  assert.equal(hasOwn.status, 409)
  assert.match(hasOwn.body.error, /已经有自己的发布记录/)
  // Moved when asked: a card still here gives its record up.
  const c = await importCard('别的卡')
  const d = await importCard('又一张')
  await exported(c.id, { ...INFO, slug: 'other', name: '别的卡', version: '2.0.0' })
  const moved = await relink(d.id, 'tester.other', { move: true })
  assert.equal(moved.status, 200, JSON.stringify(moved.body))
  assert.equal((await mine())['tester.other'].localId, d.id)
  assert.equal((await prepare(c.id)).before, null, 'the card it was on is a new work now')
  assert.equal((await prepare(d.id)).nextVersion, '2.0.1')
})

test('which orphans are asked about: those named as the item; else the only one; two by other names, none (the 条目名 still finds them)', async t => {
  const { call, importCard, exported, prepare } = await world(t)
  const first = await importCard('旧名字')
  await exported(first.id, { ...INFO, slug: 'old', name: '旧名字', version: '1.0.0' })
  await call(`/api/cards/${first.id}`, { method: 'DELETE' })
  const renamed = await importCard('新名字')
  assert.deepEqual((await prepare(renamed.id)).relink.map(one => one.itemId), ['tester.old'], 'the only orphan, by another name')
  const second = await importCard('另一个')
  await exported(second.id, { ...INFO, slug: 'another', name: '另一个', version: '1.0.0' })
  await call(`/api/cards/${second.id}`, { method: 'DELETE' })
  const prep = await prepare(renamed.id)
  assert.deepEqual(prep.relink, [], 'two orphans, neither named so')
  assert.deepEqual(prep.others.map(one => [one.itemId, one.orphan]).sort(), [['tester.another', true], ['tester.old', true]])
  const named = await importCard('另一个')
  assert.deepEqual((await prepare(named.id)).relink.map(one => one.itemId), ['tester.another'], 'the one named as it is')
})

/** The app in a browser; what is on screen on a failure. */
async function browser(t, root) {
  const page = await openPage(`${root}/?mute`)
  t.after(() => page.close())
  const seen = () => page.evaluate(`JSON.stringify({ dialogs: [...document.querySelectorAll('dialog[open]')].map(d => d.className), headings: [...document.querySelectorAll('dialog[open] h2, dialog[open] h3')].map(h => h.textContent).slice(0, 12), toasts: [...document.querySelectorAll('.toast')].map(n => n.textContent.trim()).filter(Boolean).slice(0, 5) })`).catch(() => '')
  const explain = promise => promise.catch(async error => { throw new Error(`${error.message}\n${await seen()}`) })
  const stepIs = title => `[...document.querySelectorAll('dialog.ws-publish[open] h2')].some(h => h.textContent === ${JSON.stringify(title)})`
  return {
    page,
    until: (expression, ms) => explain(page.until(expression, ms)),
    clickWhen: found => explain(page.clickWhen(found)),
    clickText: (scope, text) => explain(page.clickWhen(`[...document.querySelectorAll(${JSON.stringify(`${scope} button`)})].find(b => b.textContent.trim() === ${JSON.stringify(text)} && !b.disabled)`)),
    stepIs,
    next: async title => {
      await explain(page.click('.ws-publish .ws-actions .btn.primary:not(:disabled)'))
      await explain(page.until(stepIs(title)))
    },
    // 填信息 as the page has it: the inputs by their labels.
    form: () => page.evaluate(`JSON.stringify(Object.fromEntries([...document.querySelectorAll('dialog.ws-publish[open] .ws-field')].map(field => [field.querySelector('span').textContent, (one => one ? { value: one.value, disabled: one.disabled } : null)(field.querySelector('input, textarea'))])))`).then(JSON.parse),
  }
}

test('the 发布 page of a card imported again asks at the top whether it is the published one\'s new version; 是 fills the form in, version +1, 条目名 fixed, the last pictures kept; 不是 leaves it a new work, and the 条目名 typed asks again (in a browser)', { skip: !browserPath() && 'no Chrome or Edge here', timeout: 180000 }, async t => {
  const { root, call, importCard, exported } = await world(t)
  const old = await importCard('星纹录')
  await exported(old.id)
  await call(`/api/cards/${old.id}`, { method: 'DELETE' })
  const again = await importCard('星纹录', 'frank.png')
  const b = await browser(t, root)
  const openPublish = async () => {
    await b.page.evaluate("document.querySelectorAll('dialog[open]').forEach(d => d.close())")
    await b.clickWhen("document.querySelector('#workshop-open')")
    // Once what the window reads on opening is in (it draws itself again then: a click before it may be lost).
    await b.until("document.querySelector('.workshop-dialog[open] .ws-refresh') && !document.querySelector('.workshop-dialog[open] .ws-refresh').disabled")
    await b.clickWhen("document.querySelector('.workshop-dialog[open] .ws-publish-open')")
    await b.clickWhen(`[...document.querySelectorAll('.workshop-dialog[open] .ws-pick')].find(li => li.textContent.includes('星纹录'))?.querySelector('.btn')`)
    await b.until(b.stepIs('检查'))
  }

  await openPublish()
  const asked = await b.page.once("document.querySelector('dialog.ws-publish[open] .ws-relink')", "(box => ({ first: box === box.parentElement.firstElementChild, question: box.querySelector('.ws-relink-q').textContent, buttons: [...box.querySelectorAll('button')].map(one => one.textContent) }))(document.querySelector('dialog.ws-publish[open] .ws-relink'))")
  assert.deepEqual(asked, { first: true, question: '这是不是投过的「星纹录」（tester.frank 1.5.1）的新版本？', buttons: ['是，接着发新版本', '不是，当新作品'] })

  // 不是: gone; a new work at 1.0.0. The 条目名 typed as the published one's asks again, under the field.
  await b.clickText('dialog.ws-publish[open] .ws-relink', '不是，当新作品')
  await b.until("!document.querySelector('dialog.ws-publish[open] .ws-relink')")
  await b.next('填信息')
  assert.equal((await b.form())['版本'].value, '1.0.0')
  await b.page.evaluate(`(() => { const input = [...document.querySelectorAll('.ws-publish .ws-field')].find(one => one.querySelector('span').textContent === '条目名').querySelector('input'); input.value = 'frank'; input.dispatchEvent(new Event('input', { bubbles: true })) })()`)
  const note = await b.page.once("document.querySelector('dialog.ws-publish[open] .ws-slug-taken')", "document.querySelector('dialog.ws-publish[open] .ws-slug-taken').textContent")
  assert.match(note, /这个编号是投过的「星纹录」（tester\.frank 1\.5\.1）的.*是，接着发新版本/)
  assert.equal((await call('/api/workshop/published?remote=0')).body.local[0].localId, old.id, 'nothing changed yet')

  // Opened again, 是 at the top: the page opens again as the next version.
  await openPublish()
  await b.clickText('dialog.ws-publish[open] .ws-relink', '是，接着发新版本')
  await b.until("document.querySelector('dialog.ws-publish[open] .ws-update-versions')?.textContent === '上一版 1.5.1→这次1.5.2'")
  assert.equal(await b.page.evaluate("Boolean(document.querySelector('dialog.ws-publish[open] .ws-relink'))"), false)
  // All of the last 信息 is there: 发布更新, one page, its 改一改… to the steps.
  await b.clickWhen("document.querySelector('dialog.ws-publish[open] .ws-update-edit')")
  await b.until(b.stepIs('填信息'))
  const form = await b.form()
  assert.deepEqual(form['条目名'], { value: 'frank', disabled: true })
  assert.equal(form['版本'].value, '1.5.2')
  assert.equal(form['名字'].value, '星纹录')
  assert.equal(form['一句话简介'].value, '魔纹与契约。')
  assert.equal(form['详细介绍'].value, '一座学院城。')
  assert.equal(await b.page.evaluate("Boolean(document.querySelector('dialog.ws-publish[open] .ws-reused'))"), true, 'the thumbnail is the last version\'s')
  assert.equal((await call('/api/workshop/published?remote=0')).body.local[0].localId, again.id)
})

test('我的发布: a published card no longer here says 原来的卡不在了 with 选一个接着发…; the one picked takes the record over and its 发布 page opens as the next version (in a browser)', { skip: !browserPath() && 'no Chrome or Edge here', timeout: 180000 }, async t => {
  const { root, call, importCard, exported } = await world(t)
  const old = await importCard('星纹录')
  await exported(old.id)
  await call(`/api/cards/${old.id}`, { method: 'DELETE' })
  const again = await importCard('星纹 重制')
  const b = await browser(t, root)
  await b.clickWhen("document.querySelector('#workshop-open')")
  await b.clickWhen("document.querySelector('.workshop-dialog[open] .ws-tabs [data-tab=mine]')")
  const row = "[...document.querySelectorAll('.workshop-dialog[open] .ws-submissions li')].find(li => li.textContent.includes('tester.frank'))"
  const seen = await b.page.once(`!document.querySelector('.workshop-dialog[open] .ws-submissions .ws-loading') && ${row}?.querySelector('.ws-gone')`, `(li => ({ gone: li.querySelector('.ws-gone').textContent, buttons: [...li.querySelectorAll('button')].map(one => one.textContent) }))(${row})`)
  assert.deepEqual(seen, { gone: '原来的卡不在了', buttons: ['选一个接着发…', '选文件更新…'] })

  await b.clickWhen(`${row}?.querySelector('.ws-relink-pick')`)
  const offered = await b.page.once("document.querySelector('dialog.ws-relink-dialog[open] li')", "[...document.querySelectorAll('dialog.ws-relink-dialog[open] li')].map(li => li.textContent)")
  assert.deepEqual(offered, ['星纹 重制接着发这个'])
  await b.clickText('dialog.ws-relink-dialog[open]', '接着发这个')
  await b.until("!document.querySelector('dialog.ws-relink-dialog[open]')")
  await b.until("document.querySelector('dialog.ws-publish[open] .ws-update-versions')?.textContent === '上一版 1.5.1→这次1.5.2'")
  assert.equal((await call('/api/workshop/published?remote=0')).body.local[0].localId, again.id)
  // Behind it, the row is an ordinary one again.
  await b.until(`${row} && !${row}.querySelector('.ws-gone') && [...${row}.querySelectorAll('button')].some(one => one.textContent === '发布新版本')`)
})

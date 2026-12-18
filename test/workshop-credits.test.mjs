// 贡献者 (the user, 2026-12-11: 「现在插件可以有共同作者/contributor嘛」「加」): an item lists 0–10 people who helped,
// { name, role, handle }. Filled on the publishing page (the last version's to start from), signed into the 投稿单, shown
// to the reviewer, written into the listing, and shown on the details as 「贡献者：名字（做了什么）」, a name with a handle
// linking to that author's page. Never on the helpers' own pages.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import http from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createApp } from '../server/http.mjs'
import { writeCardPng } from '../server/cards.mjs'
import { PLUGIN_FORMAT } from '../server/plugins.mjs'
import { cleanCredits, cleanItem, newKeyPair, OFFICIAL } from '../server/workshop/format.mjs'
import { creditsOf } from '../server/workshop/publish.mjs'
import { FIELDS, schemaOf } from '../server/workshop/fields.mjs'
import { existsSync } from 'node:fs'
import { buildSource } from '../scripts/workshop-source.mjs'
import { browserPath, openPage } from './browser-page.mjs'

// Only two end-to-end cases need the private moderation tool. The five
// format, creator and browser tests must still run in the public source tree.
const review = existsSync(new URL('../scripts/workshop-review.mjs', import.meta.url)) ? await import('../scripts/workshop-review.mjs') : null
const noReview = !review && 'scripts/workshop-review.mjs is not in the public repository'

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64')
const KEYS = newKeyPair()
const CREDITS = [{ name: '小林', role: '牌堆扩充', handle: 'kobayashi' }, { name: '阿青', role: '', handle: '' }]
const INFO = { slug: 'deck', name: '随机事件', summary: '抽一张事件。', description: '', version: '1.0.0', rating: 'all', zone: 'sfw', ratingWhy: [], tags: ['工具'], language: 'zh', terms: { repost: false, remix: true, credit: true, source: '原创' }, credits: CREDITS }
const PLUGIN = { format: PLUGIN_FORMAT, version: 1, name: '随机事件', about: '', scripts: [{ type: 'script', enabled: true, name: 'deck', id: 'deck', content: '1', info: '', button: { enabled: true, buttons: [] }, data: {} }], pages: {} }

async function scratch(t) {
  const dir = await mkdtemp(path.join(tmpdir(), 'tavern-credits-'))
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5 }))
  return dir
}

async function tavern(t, sources = []) {
  const app = createApp({ dataRoot: await scratch(t), proxy: 'off', edition: 'release', workshop: { sources } })
  const server = await app.listen({ port: 0 })
  t.after(() => {
    app.network.stop()
    server.closeAllConnections?.()
    server.close()
  })
  const root = `http://127.0.0.1:${server.address().port}`
  const call = async (pathname, { method = 'GET', body } = {}) => {
    const res = await fetch(`${root}${pathname}`, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: body ? JSON.stringify(body) : undefined })
    return { status: res.status, body: res.headers.get('content-type')?.includes('json') ? await res.json() : null }
  }
  return { root, call }
}

const serve = async (t, files) => {
  const server = http.createServer((req, res) => {
    const body = files(decodeURIComponent(new URL(req.url, 'http://x').pathname.slice(1)))
    Promise.resolve(body).then(bytes => { res.writeHead(bytes ? 200 : 404); res.end(bytes ?? undefined) })
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => { server.closeAllConnections?.(); server.close() })
  return `http://127.0.0.1:${server.address().port}`
}

function publishWith(args, answer) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(ROOT, 'scripts', 'workshop-review.mjs'), 'publish', ...args], { stdio: ['pipe', 'pipe', 'pipe'] })
    let out = ''
    child.stdout.on('data', chunk => (out += chunk))
    child.stderr.on('data', chunk => (out += chunk))
    child.on('error', reject)
    child.on('exit', code => resolve({ code, out }))
    child.stdin.end(`${answer}\n`)
  })
}

test('cleanCredits: name required (spaces folded, 30 at most), role 30 at most, handle only a workshop handle, 10 at most', () => {
  assert.deepEqual(cleanCredits([
    { name: '  小 林 ', role: ' 牌堆\n扩充 ', handle: 'kobayashi' },
    { name: '', role: '没名字的不算', handle: 'x' },
    null, 'text', { name: '坏短名', handle: 'Bad Handle' },
    { name: '长'.repeat(40), role: '做'.repeat(40) },
  ]), [
    { name: '小 林', role: '牌堆 扩充', handle: 'kobayashi' },
    { name: '坏短名', role: '', handle: '' },
    { name: '长'.repeat(30), role: '做'.repeat(30), handle: '' },
  ])
  assert.equal(cleanCredits(Array.from({ length: 14 }, (_, i) => ({ name: `人${i}` }))).length, 10)
  assert.deepEqual(cleanCredits(undefined), [])
  assert.deepEqual(cleanCredits({ name: '不是列表' }), [])
})

test('an item read from a source carries its 贡献者, cleaned; one without has none', () => {
  const base = { id: 'someone.deck', type: 'plugin', name: '随机事件', version: '1.0.0', rating: 'all', file: { tag: 'v1', name: 'someone.deck-1.0.0.json', size: 10, sha256: 'a'.repeat(64) } }
  assert.deepEqual(cleanItem({ ...base, credits: [...CREDITS, { role: '无名' }] }).credits, CREDITS)
  assert.deepEqual(cleanItem(base).credits, [])
})

test('the publishing page\'s rows: empty ones dropped, @ taken off a handle; a row without a name, too long, a wrong handle or 11 people refused in words', () => {
  assert.deepEqual(creditsOf([{ name: '小林', role: '牌堆扩充', handle: '@kobayashi' }, { name: '', role: '', handle: '' }, { name: '阿青' }]), [
    { name: '小林', role: '牌堆扩充', handle: 'kobayashi' }, { name: '阿青', role: '', handle: '' },
  ])
  assert.deepEqual(creditsOf(undefined), [])
  assert.throws(() => creditsOf([{ name: '小林' }, { role: '画图' }]), /第 2 位贡献者没写名字/)
  assert.throws(() => creditsOf([{ name: '名'.repeat(31) }]), /第 1 位贡献者的名字最多 30 个字/)
  assert.throws(() => creditsOf([{ name: '小林', role: '做'.repeat(31) }]), /做了什么最多写 30 个字/)
  assert.throws(() => creditsOf([{ name: '小林', handle: 'Ko Bayashi' }]), /工坊短名只能用小写字母、数字和连字符/)
  assert.throws(() => creditsOf(Array.from({ length: 11 }, (_, i) => ({ name: `人${i}` }))), /贡献者最多 10 位/)
})

test('the creator kit\'s 投稿信息 lists credits[] with name required and the limits', () => {
  const schema = schemaOf(FIELDS.item.root)
  assert.equal(schema.properties.credits.maxItems, 10)
  assert.deepEqual(schema.properties.credits.items.required, ['name'])
  assert.equal(schema.properties.credits.items.properties.name.maxLength, 30)
  assert.equal(schema.properties.credits.items.properties.role.maxLength, 30)
})

test('from the 投稿 file to a player\'s app: signed in, listed for the reviewer, written into the listing, on the details and in the next version\'s info', { skip: noReview }, async t => {
  const { add, check, decide } = review
  const dir = await scratch(t)
  const maker = await tavern(t)
  const plugin = (await maker.call('/api/plugins/import', { method: 'POST', body: { filename: 'deck.json', data: Buffer.from(JSON.stringify(PLUGIN)).toString('base64') } })).body
  // A row the page cannot take is refused before anything is made.
  const bad = await maker.call('/api/workshop/publish/export', { method: 'POST', body: { type: 'plugin', localId: plugin.id, info: { ...INFO, credits: [{ role: '画图' }] }, pledge: { ownWork: true }, handle: 'someone' } })
  assert.equal(bad.status, 400)
  assert.match(bad.body.error, /第 1 位贡献者没写名字/)
  const made = (await maker.call('/api/workshop/publish/export', { method: 'POST', body: { type: 'plugin', localId: plugin.id, info: { ...INFO, credits: [{ ...CREDITS[0], handle: '@kobayashi' }, CREDITS[1]] }, pledge: { ownWork: true }, handle: 'someone' } })).body
  const file = path.join(dir, made.name)
  await writeFile(file, Buffer.from(await (await fetch(`${maker.root}${made.path}`)).arrayBuffer()))
  // The next version starts from them.
  const prep = (await maker.call('/api/workshop/publish/prepare', { method: 'POST', body: { type: 'plugin', localId: plugin.id } })).body
  assert.deepEqual(prep.before.info.credits.map(one => one.name), ['小林', '阿青'])

  const workspace = path.join(dir, 'workspace')
  await add(workspace, file)
  await check(workspace, {})
  const [report] = JSON.parse(await readFile(path.join(workspace, 'review', 'report.json'), 'utf8'))
  assert.deepEqual(report.item.credits, CREDITS, 'signed into the 投稿单 as cleaned')
  assert.ok(report.flags.some(flag => flag.level === 'look' && flag.text === '贡献者（作者自己写的，没问过本人）：小林（牌堆扩充，@kobayashi）、阿青'), JSON.stringify(report.flags))
  assert.deepEqual(report.flags.filter(flag => flag.level === 'return'), [])
  assert.match(await readFile(path.join(workspace, 'review', 'index.html'), 'utf8'), /<p>贡献者：小林（牌堆扩充，@kobayashi）、阿青<\/p>/)
  await decide(workspace, report.id, 'pass', {})
  const items = JSON.parse(await readFile(path.join(workspace, 'items.json'), 'utf8'))
  assert.deepEqual(Object.values(items)[0].credits, CREDITS)

  await writeFile(path.join(dir, 'key.pem'), KEYS.privateKeyPem)
  const out = path.join(dir, 'out')
  const yes = await publishWith([workspace, '--key', path.join(dir, 'key.pem'), '--out', out], 'y')
  assert.equal(yes.code, 0, yes.out)
  const base = await serve(t, rel => (rel.includes('..') ? null : readFile(path.join(out, rel)).catch(() => null)))
  const player = await tavern(t, [{ ...OFFICIAL, keys: [KEYS.publicKey], addresses: [{ name: 'a', base }] }])
  await player.call('/api/settings', { method: 'PUT', body: { privacyNotice: 1 } })
  await player.call('/api/workshop/agree', { method: 'POST', body: {} })
  await player.call('/api/workshop/refresh', { method: 'POST' })
  const detail = (await player.call('/api/workshop/items/someone.deck')).body
  assert.deepEqual(detail.credits, CREDITS)
})

test('a file without 贡献者 written: the review says nothing of them and the listing has none', { skip: noReview }, async t => {
  const { add, check, decide } = review
  const dir = await scratch(t)
  const maker = await tavern(t)
  const plugin = (await maker.call('/api/plugins/import', { method: 'POST', body: { filename: 'deck.json', data: Buffer.from(JSON.stringify(PLUGIN)).toString('base64') } })).body
  const { credits: _none, ...info } = INFO
  const made = (await maker.call('/api/workshop/publish/export', { method: 'POST', body: { type: 'plugin', localId: plugin.id, info, pledge: { ownWork: true }, handle: 'someone' } })).body
  const file = path.join(dir, made.name)
  await writeFile(file, Buffer.from(await (await fetch(`${maker.root}${made.path}`)).arrayBuffer()))
  const workspace = path.join(dir, 'workspace')
  await add(workspace, file)
  await check(workspace, {})
  const [report] = JSON.parse(await readFile(path.join(workspace, 'review', 'report.json'), 'utf8'))
  assert.ok(!report.flags.some(flag => /贡献者/.test(flag.text)))
  await decide(workspace, report.id, 'pass', {})
  assert.equal('credits' in Object.values(JSON.parse(await readFile(path.join(workspace, 'items.json'), 'utf8')))[0], false)
})

test('the details say 贡献者：小林（牌堆扩充）、阿青, 小林 a link to her author page; the publishing page starts from the last version\'s and sends what is changed (in a browser)', { skip: !browserPath() && 'no Chrome or Edge here', timeout: 240000 }, async t => {
  const files = buildSource({ items: [{ meta: { id: 'someone.deck', type: 'plugin', name: '随机事件', version: '1.0.0', rating: 'all', fileName: 'someone.deck-1.0.0.json', credits: CREDITS }, bytes: Buffer.from(JSON.stringify(PLUGIN)) }], privateKeyPem: KEYS.privateKeyPem })
  const base = await serve(t, rel => files.get(rel) ?? null)
  const { root, call } = await tavern(t, [{ ...OFFICIAL, keys: [KEYS.publicKey], addresses: [{ name: 'a', base }] }])
  await call('/api/settings', { method: 'PUT', body: { privacyNotice: 1 } })
  await call('/api/workshop/agree', { method: 'POST', body: {} })
  await call('/api/workshop/refresh', { method: 'POST' })
  const page = await openPage(`${root}/?mute`)
  t.after(() => page.close())
  await page.click('#workshop-open')
  await page.clickWhen("[...document.querySelectorAll('.workshop-dialog[open] .ws-tile')].find(tile => tile.textContent.includes('随机事件'))")
  const line = await page.once(
    "[...document.querySelectorAll('.workshop-dialog[open] .ws-facts dt')].find(dt => dt.textContent === '贡献者')",
    "(() => { const dd = [...document.querySelectorAll('.workshop-dialog[open] .ws-facts dt')].find(dt => dt.textContent === '贡献者').nextElementSibling; return { text: dd.textContent, links: [...dd.querySelectorAll('button')].map(b => [b.textContent, b.title]) } })()",
  )
  assert.deepEqual(line, { text: '小林（牌堆扩充）、阿青', links: [['小林', '作者主页：@kobayashi']] })
  await page.clickWhen("[...document.querySelectorAll('.workshop-dialog[open] .ws-credits-line button')].find(b => b.textContent === '小林')")
  // Her page is asked for by her handle (no backend here: it says so, but it is hers that is asked for).
  await page.until("!document.querySelector('.workshop-dialog[open] .ws-credits-line')")

  // The publishing page: a plugin of mine, published with 贡献者, its next version starts from them.
  const mine = (await call('/api/plugins/import', { method: 'POST', body: { filename: 'mine.json', data: Buffer.from(JSON.stringify({ ...PLUGIN, name: '我的牌堆' })).toString('base64') } })).body
  const made = await call('/api/workshop/publish/export', { method: 'POST', body: { type: 'plugin', localId: mine.id, info: { ...INFO, slug: 'mine', name: '我的牌堆' }, pledge: { ownWork: true }, handle: 'me' } })
  assert.equal(made.status, 200, JSON.stringify(made.body))
  const next = await openPage(`${root}/?mute`)
  t.after(() => next.close())
  await next.click('#workshop-open')
  await next.click('.workshop-dialog[open] .ws-tabs [data-tab=mine]')
  await next.clickWhen("[...document.querySelectorAll('.workshop-dialog[open] .ws-submissions li[data-item=\"me.mine\"] button')].find(b => b.textContent === '发布新版本')")
  // Published before: 发布更新, one page; 改一改… opens the steps at 填信息.
  await next.click('dialog.ws-publish[open] .ws-update-edit')
  await next.until("[...document.querySelectorAll('dialog.ws-publish[open] h2')].some(h => h.textContent === '填信息')")
  const rows = () => next.evaluate("JSON.stringify([...document.querySelectorAll('dialog.ws-publish[open] .ws-credit')].map(row => [...row.querySelectorAll('input')].map(input => input.value)))").then(JSON.parse)
  assert.deepEqual(await rows(), [['小林', '牌堆扩充', 'kobayashi'], ['阿青', '', '']])
  // 阿青 taken away, 小月 added, what 小林 did changed.
  await next.evaluate(`(() => {
    const d = document.querySelector('dialog.ws-publish[open]')
    const type = (input, value) => { input.value = value; input.dispatchEvent(new Event('input', { bubbles: true })) }
    type(d.querySelectorAll('.ws-credit')[0].querySelectorAll('input')[1], '牌堆扩充和校对')
    d.querySelectorAll('.ws-credit')[1].querySelector('button').click()
    ;[...d.querySelectorAll('button')].find(b => b.textContent === '加一位').click()
    const last = d.querySelectorAll('.ws-credit')[1].querySelectorAll('input')
    type(last[0], '小月'); type(last[1], '画缩略图'); type(last[2], 'xiaoyue')
  })()`)
  assert.deepEqual(await rows(), [['小林', '牌堆扩充和校对', 'kobayashi'], ['小月', '画缩略图', 'xiaoyue']])
  // Back to 发布更新 with what was changed, the 声明 ticked there.
  await next.click('dialog.ws-publish[open] .ws-back-update')
  await next.until(`(() => {
    const d = document.querySelector('dialog.ws-publish[open]')
    if (!d.querySelector('.ws-update')) return false
    d.querySelectorAll('.ws-pledge input').forEach(box => { if (!box.checked) box.click() })
    const changes = d.querySelector('.ws-update-changes')
    changes.value = '改了几处'
    changes.dispatchEvent(new Event('input', { bubbles: true }))
    return true
  })()`)
  await next.evaluate(`(() => {
    const real = window.fetch
    window.fetch = (url, options) => { if (String(url).includes('/api/workshop/publish/export')) window.__exportBody = JSON.parse(options.body); return real(url, options) }
    const handle = [...document.querySelectorAll('dialog.ws-publish[open] input')].find(one => one.placeholder === '作者短名')
    if (handle && !handle.value) { handle.value = 'me'; handle.dispatchEvent(new Event('input', { bubbles: true })) }
  })()`)
  await next.click('dialog.ws-publish[open] .ws-export-file')
  const sent = await next.until('window.__exportBody && JSON.stringify(window.__exportBody.info.credits)').then(JSON.parse)
  assert.deepEqual(sent, [{ name: '小林', role: '牌堆扩充和校对', handle: 'kobayashi' }, { name: '小月', role: '画缩略图', handle: 'xiaoyue' }])
  // Kept as the next version's start once the export is made.
  let names = []
  for (let tries = 0; tries < 100; tries += 1) {
    names = (await call('/api/workshop/publish/prepare', { method: 'POST', body: { type: 'plugin', localId: mine.id } })).body.before.info.credits.map(one => one.name)
    if (names.includes('小月')) break
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  assert.deepEqual(names, ['小林', '小月'])
})

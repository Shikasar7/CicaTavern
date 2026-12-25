// 发布更新 (plans/44 第二节 3、4、6): a work published before is handed in again from one page: the version and the 素材 of
// the last one taken up, what the new one can do more said; a new version while the last waits for review takes its
// place, and what came of it is said as it is when that stops half-way; a new version put in beside the old one is asked
// about and takes its record over; a file picked for a published work goes over the thing here (kept aside) or joins the
// record. Against the real backend run here where its repository is, never the one online.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import http from 'node:http'
import { existsSync } from 'node:fs'
import { readdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { inflateRawSync } from 'node:zlib'
import { writeCardPng } from '../server/cards.mjs'
import { PLUGIN_FORMAT } from '../server/plugins.mjs'
import { ADULT_PLEDGE } from '../server/workshop/publish.mjs'
import { PALETTE_KEYS } from '../web/shared/appearance.js'
import { compareReleases } from '../web/shared/whatsnew.js'
import { zipData, zipEntries } from '../web/shared/zip.js'
import { compareVersions as serverOrder } from '../server/update/release.mjs'
import { browserPath, openPage } from './browser-page.mjs'
import { BACKEND_REPO, OWNER_TOKEN, login, realBackend, scratch, tavern } from './support/workshop-backend.mjs'

const noBackend = !BACKEND_REPO && 'the workshop backend repository is not here'
const noBrowser = !browserPath() && 'no Chrome or Edge here'
const REVIEW = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'scripts', 'workshop-review.mjs')
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64')
const cardPng = (name, description = '一个人。') => writeCardPng(PNG, { spec: 'chara_card_v2', spec_version: '2.0', data: { name, description, first_mes: '你好。', extensions: {} } })
const plugin = (name, content = 'let n = 0', html = '<main>面板</main>') => ({ format: PLUGIN_FORMAT, version: 1, name, about: '', scripts: [{ type: 'script', enabled: true, name: 's', id: 's', content, info: '', button: { enabled: true, buttons: [] }, data: {} }], pages: { panel: { title: '', html } } })
const INFO = { slug: 'bag', name: '背包面板', summary: '看背包。', description: '', version: '0.40.0', rating: 'all', zone: 'sfw', ratingWhy: [], tags: ['工具'], language: 'zh', terms: { repost: false, remix: true, credit: true, source: '原创' }, credits: [], scriptsWhy: {}, changes: '' }
const b64 = value => (Buffer.isBuffer(value) ? value : Buffer.from(typeof value === 'string' ? value : JSON.stringify(value))).toString('base64')

const importPlugin = (app, json, more = {}) => app.ok('/api/plugins/import', { method: 'POST', body: { filename: 'p.json', data: b64(json), ...more } })
const prepare = (app, type, localId) => app.ok('/api/workshop/publish/prepare', { method: 'POST', body: { type, localId } })
const exported = (app, type, localId, info = {}, more = {}) => app.ok('/api/workshop/publish/export', { method: 'POST', body: { type, localId, info: { ...INFO, ...info }, pledge: { ownWork: true }, handle: 'writer', ...more } })
const submit = (app, localId, info, more = {}) => app.call('/api/workshop/publish/submit', { method: 'POST', body: { type: 'plugin', localId, info: { ...INFO, ...info }, pledge: { ownWork: true }, ...more } })
const submissions = async app => (await app.ok('/api/workshop/submissions')).submissions.map(one => [one.version, one.status])
// An app with no backend to speak of: what needs none.
const alone = t => tavern(t, { backendUrl: 'http://127.0.0.1:9/v1' })

test('the next version: the one its file or name says when it is above the last, else one more; what it can do more than the last', async t => {
  const app = await alone(t)
  const mine = await importPlugin(app, plugin('背包面板 0.40'))
  await exported(app, 'plugin', mine.id)
  let prep = await prepare(app, 'plugin', mine.id)
  assert.deepEqual([prep.before.version, prep.nextVersion, prep.more], ['0.40.0', '0.40.1', { uses: [], hosts: [], code: false }], 'the name says the same version: one more')
  await importPlugin(app, plugin('背包面板 0.41', "fetch('https://bag.example/x')"), { replace: mine.id })
  prep = await prepare(app, 'plugin', mine.id)
  assert.deepEqual([prep.nextVersion, prep.more], ['0.41.0', { uses: ['net'], hosts: ['bag.example'], code: false }])
  // The file's name says it when the plugin's does not; a lower one is not taken.
  await importPlugin(app, plugin('背包面板'), { replace: mine.id, filename: '背包面板 v0.50.json' })
  assert.equal((await prepare(app, 'plugin', mine.id)).nextVersion, '0.50.0')
  await importPlugin(app, plugin('背包面板 0.39'), { replace: mine.id })
  assert.equal((await prepare(app, 'plugin', mine.id)).nextVersion, '0.40.1')
})

test('the page orders versions as the server does: a release after its pre-releases (1.0.0 after 1.0.0-beta, 1.0.0-rc.1)', () => {
  const pairs = [['1.0.0', '1.0.0-beta'], ['1.0.0', '1.0.0-rc.1'], ['1.0.0-rc.2', '1.0.0-rc.1'], ['1.0.1', '1.0.0'], ['1.10.0', '1.9.9'], ['1.0.0', '1.0.0'], ['v1.2.0', '1.1.9'], ['1.0', '0.9.0'], ['x', '1.0.0']]
  for (const [a, b] of pairs) {
    assert.equal(Math.sign(compareReleases(a, b)), serverOrder(a, b), `${a} : ${b}`)
    assert.equal(Math.sign(compareReleases(b, a)), serverOrder(b, a), `${b} : ${a}`)
  }
  assert.ok(compareReleases('1.0.0', '1.0.0-rc.1') > 0, 'the release is the newer one')
})

test('a card\'s 素材: what went with the last version is kept on its record; a record from before says it does not know', async t => {
  const app = await alone(t)
  const card = await app.ok('/api/cards/import', { method: 'POST', body: { filename: 'c.png', data: b64(cardPng('雁回关')) } })
  const set = await app.ok('/api/regex/sets', { method: 'POST', body: { name: '美化', scripts: [{ scriptName: '去括号', findRegex: '/（.*?）/g', replaceString: '' }] } })
  await app.ok(`/api/regex/sets/${set.id}/cards`, { method: 'PUT', body: { ids: [card.id] } })
  await exported(app, 'card', card.id, { slug: 'pass', name: '雁回关' }, { parts: ['regex'] })
  assert.deepEqual((await prepare(app, 'card', card.id)).before.parts, ['regex'])
  await exported(app, 'card', card.id, { slug: 'pass', name: '雁回关', version: '0.40.1' }, { parts: [] })
  assert.deepEqual((await prepare(app, 'card', card.id)).before.parts, [], 'none, and known to be none')
  const file = path.join(app.dataRoot, 'workshop', 'published.json')
  const kept = JSON.parse(await readFile(file, 'utf8'))
  delete kept.items['writer.pass'].parts
  await writeFile(file, JSON.stringify(kept))
  assert.equal((await prepare(app, 'card', card.id)).before.parts, null)
})

test('a new version put in beside the old one: asked whether it is that work; yes takes the record over, no is remembered; cards by their own rule', async t => {
  const app = await alone(t)
  const old = await importPlugin(app, plugin('背包面板 0.40'))
  await exported(app, 'plugin', old.id)
  const next = await importPlugin(app, plugin('背包面板 0.41'))
  const other = await importPlugin(app, plugin('骰子'))
  let prep = await prepare(app, 'plugin', next.id)
  assert.equal(prep.before, null)
  assert.deepEqual(prep.same, [{ itemId: 'writer.bag', name: '背包面板', version: '0.40.0', owner: '背包面板 0.40', localId: old.id }])
  assert.deepEqual((await prepare(app, 'plugin', other.id)).same, [], 'another plugin is not asked about')
  // 「不是，当新作品」: not asked again; the 条目名 it had is still someone's.
  await app.ok('/api/workshop/publish/not-same', { method: 'POST', body: { type: 'plugin', localId: next.id, itemIds: ['writer.bag'] } })
  prep = await prepare(app, 'plugin', next.id)
  assert.deepEqual([prep.same, prep.others.length], [[], 1])
  const third = await importPlugin(app, plugin('背包面板（新版）'))
  assert.equal((await prepare(app, 'plugin', third.id)).same.length, 1)
  await app.ok('/api/workshop/publish/relink', { method: 'POST', body: { type: 'plugin', localId: third.id, itemId: 'writer.bag', move: true } })
  prep = await prepare(app, 'plugin', third.id)
  assert.deepEqual([prep.before.itemId, prep.nextVersion, prep.same], ['writer.bag', '0.40.1', []])
  assert.equal((await prepare(app, 'plugin', old.id)).before, null)

  const card = name => app.ok('/api/cards/import', { method: 'POST', body: { filename: 'c.png', data: b64(cardPng(name)) } })
  const first = await card('雁回关-v1.0')
  await exported(app, 'card', first.id, { slug: 'pass', name: '雁回关' })
  assert.deepEqual((await prepare(app, 'card', (await card('雁回关-v1.1')).id)).same.map(one => one.itemId), ['writer.pass'])
})

test('选文件更新: over the thing here, kept aside; another kind refused and nothing touched; not here, put in and joined to the record; a kind that comes in as a new thing keeps its record', async t => {
  const app = await alone(t)
  const fromFile = (itemId, filename, value, more = {}) => app.call('/api/workshop/publish/from-file', { method: 'POST', body: { itemId, filename, data: b64(value), ...more } })
  const mine = await importPlugin(app, plugin('背包面板 0.40'))
  await app.ok(`/api/plugins/${mine.id}`, { method: 'PUT', body: { on: true } })
  await exported(app, 'plugin', mine.id)
  const wrong = await fromFile('writer.bag', '卡.json', { name: '某人', description: 'x' })
  assert.deepEqual([wrong.status, wrong.body.error], [400, '「卡.json」是角色卡，「背包面板」是插件：没有动'])
  assert.equal((await fromFile('writer.bag', '钥匙.json', { format: 'cicatavern-author-key', data: 'SECRET' })).status, 400)
  const check = (await fromFile('writer.bag', '新.json', plugin('行囊 0.42', "fetch('https://bag.example/x')"), { check: true })).body
  assert.deepEqual(check, { type: 'plugin', here: { label: '背包面板 0.40' }, name: '行囊 0.42', more: { uses: ['net'], hosts: ['bag.example'], code: false } })
  assert.deepEqual((await app.ok('/api/plugins')).map(one => [one.name, one.on]), [['背包面板 0.40', true]], 'asked only')
  // My own file, not someone else's code: it stays on.
  const done = (await fromFile('writer.bag', '新.json', plugin('行囊 0.42', 'let n = 1'))).body
  assert.deepEqual([done.localId, done.label, (await prepare(app, 'plugin', mine.id)).nextVersion], [mine.id, '行囊 0.42', '0.42.0'])
  assert.deepEqual((await app.ok('/api/plugins')).map(one => [one.name, one.on, one.published?.version]), [['行囊 0.42', true, '0.40.0']])
  const backups = path.join(app.dataRoot, 'workshop', 'update-backups', 'writer.bag')
  assert.equal(JSON.parse(await readFile(path.join(backups, (await readdir(backups))[0]), 'utf8')).name, '背包面板 0.40')
  for (let i = 0; i < 4; i++) await fromFile('writer.bag', '新.json', plugin(`行囊 0.5${i}`))
  assert.equal((await readdir(backups)).length, 3)

  // Gone from here: put in, and its next 发布 is that work's.
  await app.ok(`/api/plugins/${mine.id}`, { method: 'DELETE' })
  assert.equal((await fromFile('writer.bag', '新.json', plugin('背包面板 0.60'), { check: true })).body.here, null)
  const back = (await fromFile('writer.bag', '新.json', plugin('背包面板 0.60'))).body
  assert.notEqual(back.localId, mine.id)
  const again = await prepare(app, 'plugin', back.localId)
  assert.deepEqual([again.before.itemId, again.nextVersion], ['writer.bag', '0.60.0'])

  // A card: the same card (its chats with it), its file kept aside.
  const card = await app.ok('/api/cards/import', { method: 'POST', body: { filename: 'c.png', data: b64(cardPng('雁回关')) } })
  const chat = await app.ok('/api/chats', { method: 'POST', body: { cardId: card.id } })
  await exported(app, 'card', card.id, { slug: 'pass', name: '雁回关' })
  const newer = (await fromFile('writer.pass', '雁回关-v1.2.png', cardPng('雁回关', '换了一个人。'))).body
  assert.deepEqual([newer.localId, newer.version], [card.id, '1.2.0'])
  assert.equal((await app.ok(`/api/chats/${chat.id}`)).cardId, card.id)
  assert.equal((await readdir(path.join(app.dataRoot, 'workshop', 'update-backups', 'writer.pass')))[0].slice(-4), '.png')

  // A palette comes in as a new one, the old one gone (local.mjs): its record goes along.
  const colours = Object.fromEntries(PALETTE_KEYS.map(key => [key, '#335577']))
  const made = await app.ok('/api/palettes', { method: 'POST', body: { name: '海', light: colours, dark: colours } })
  const file = await app.ok(`/api/palettes/${made.id}/file`)
  await exported(app, 'palette', made.id, { slug: 'sea', name: '海' })
  const sea = (await fromFile('writer.sea', '海.json', { ...file, name: '深海' })).body
  assert.notEqual(sea.localId, made.id)
  assert.equal((await prepare(app, 'palette', sea.localId)).before?.itemId, 'writer.sea')
})

test('选文件更新 with a 文件包 over a card: what the pack may write over is kept with the card, as a zip 导入 reads', async t => {
  const app = await alone(t)
  const card = await app.ok('/api/cards/import', { method: 'POST', body: { filename: 'c.png', data: b64(cardPng('雁回关')) } })
  const set = await app.ok('/api/regex/sets', { method: 'POST', body: { name: '美化', scripts: [{ scriptName: '去括号', findRegex: '/（.*?）/g', replaceString: '' }] } })
  await app.ok(`/api/regex/sets/${set.id}/cards`, { method: 'PUT', body: { ids: [card.id] } })
  await exported(app, 'card', card.id, { slug: 'pass', name: '雁回关' }, { parts: ['regex'] })
  // The new version, a pack of the card with its 正则集 (as 导出 makes it), uploaded as the page does.
  const made = await app.ok(`/api/cards/${card.id}/pack`, { method: 'POST', body: { include: ['regex'] } })
  const zip = Buffer.from(await (await fetch(`${app.root}${made.path}`)).arrayBuffer())
  const upload = async () => (await (await fetch(`${app.root}/api/card-packs`, { method: 'POST', headers: { 'content-type': 'application/octet-stream', 'x-agent-tavern': '1' }, body: zip })).json()).pack
  const fromPack = async check => app.ok('/api/workshop/publish/from-file', { method: 'POST', body: { itemId: 'writer.pass', filename: '雁回关-v1.1.zip', pack: await upload(), ...(check ? { check } : {}) } })
  assert.equal((await fromPack(true)).here.label, '雁回关')
  assert.equal((await fromPack()).localId, card.id)
  const dir = path.join(app.dataRoot, 'workshop', 'update-backups', 'writer.pass')
  const [kept] = await readdir(dir)
  assert.equal(path.extname(kept), '.zip')
  const bytes = await readFile(path.join(dir, kept))
  const entries = zipEntries(bytes)
  const manifest = JSON.parse(Buffer.from(await zipData(bytes, entries.find(entry => entry.name === 'cicatavern-pack.json'), inflateRawSync)).toString('utf8'))
  assert.deepEqual([manifest.name, manifest.parts], ['雁回关', ['regex']])
  assert.ok(entries.some(entry => /^card\.(png|json)$/.test(entry.name)), 'the card in it too')
})

test('handed in again while the last waits: refused until said, then the new one is up before the old is taken back; stopped half-way it says what is so, and goes through pressed again', { skip: noBackend, timeout: 120_000 }, async t => {
  const backend = await realBackend(t)
  const app = await tavern(t, { backendUrl: backend.url })
  await login(app, backend.env, 'author@example.test', 'writer')
  // Not the account's first day (2 投稿 then, 5 after).
  backend.env.DB.prepare('UPDATE identities SET since = since - ?').bind(5 * 86_400_000).run()
  const mine = await importPlugin(app, plugin('背包面板 0.40'))
  assert.equal((await submit(app, mine.id, {})).status, 200)

  // Not said yet: asked, before anything is uploaded; the old one as it was.
  backend.seen.length = 0
  const asked = await submit(app, mine.id, { version: '0.41.0' })
  assert.equal(asked.status, 409)
  const [waiting] = (await app.ok('/api/workshop/submissions')).submissions
  assert.deepEqual([asked.body.needsConfirm, asked.body.more.replaceQueued], [true, { id: waiting.id, version: '0.40.0' }])
  assert.ok(!backend.seen.some(one => one.includes('/uploads')), backend.seen.join(' '))
  // Said of another one than waits: asked again.
  assert.equal((await submit(app, mine.id, { version: '0.41.0' }, { replaceQueued: 'sub_other' })).status, 409)

  // Said: up first, then out with the old, in with the new.
  backend.seen.length = 0
  assert.equal((await submit(app, mine.id, { version: '0.41.0' }, { replaceQueued: waiting.id })).status, 200)
  const order = backend.seen.filter(one => /done$|DELETE|POST \/v1\/submissions$/.test(one)).map(one => one.replace(/\/(up|sub)_\w+/, ''))
  assert.deepEqual(order, ['POST /v1/uploads/done', 'POST /v1/submissions', 'DELETE /v1/submissions', 'POST /v1/submissions'])
  assert.deepEqual(await submissions(app), [['0.41.0', 'queued'], ['0.40.0', 'withdrawn']])

  // The new one refused after the old is gone: said so, and pressed again it goes in.
  const second = (await app.ok('/api/workshop/submissions')).submissions[0]
  let handed = 0
  backend.on = ({ method, path: at }) => (method === 'POST' && at === '/v1/submissions' && ++handed === 2 ? { status: 503, body: { error: 'queue-full', message: '待审核队列已满，请稍后再试' } } : null)
  const half = await submit(app, mine.id, { version: '0.42.0' }, { replaceQueued: second.id })
  assert.deepEqual([half.status >= 500, half.body.withdrawn], [true, '0.41.0'])
  assert.match(half.body.error, /^0\.41\.0 已经撤下，新的没交上去：/)
  assert.deepEqual((await submissions(app))[0], ['0.41.0', 'withdrawn'])
  backend.on = null
  assert.equal((await submit(app, mine.id, { version: '0.42.0' })).status, 200)

  // The old one could not be taken back: still waiting, and said to be.
  const third = (await app.ok('/api/workshop/submissions')).submissions[0]
  backend.on = ({ method }) => (method === 'DELETE' ? { status: 500, body: { error: 'internal', message: '后端出错' } } : null)
  const stuck = await submit(app, mine.id, { version: '0.43.0' }, { replaceQueued: third.id })
  assert.match(stuck.body.error, /0\.42\.0 还在审核，没有动/)
  assert.equal(stuck.body.withdrawn, undefined)
  assert.deepEqual((await submissions(app))[0], ['0.42.0', 'queued'])

  // The answers lost on the way, both done: it knows they were, and no second one is handed in.
  handed = 0
  backend.on = ({ method, path: at }) => (method === 'DELETE' || (method === 'POST' && at === '/v1/submissions' && ++handed === 2) ? 'lose' : null)
  const lost = await submit(app, mine.id, { version: '0.43.0' }, { replaceQueued: third.id })
  assert.equal(lost.status, 200, JSON.stringify(lost.body))
  backend.on = null
  assert.deepEqual((await submissions(app)).slice(0, 2), [['0.43.0', 'queued'], ['0.42.0', 'withdrawn']])

  // The day's fourth is in; the fifth still goes, then none is left: the waiting one is not taken back for nothing.
  const fourth = (await app.ok('/api/workshop/submissions')).submissions[0]
  assert.equal((await submit(app, mine.id, { version: '0.44.0' }, { replaceQueued: fourth.id })).status, 200)
  const fifth = (await app.ok('/api/workshop/submissions')).submissions[0]
  const over = await submit(app, mine.id, { version: '0.45.0' }, { replaceQueued: fifth.id })
  assert.equal(over.status, 429)
  assert.match(over.body.error, /所以没有动/)
  assert.deepEqual((await submissions(app))[0], ['0.44.0', 'queued'])
})

const drop = (selector, files) => `(() => {
  const at = document.querySelector(${JSON.stringify(selector)})
  if (!at) return false
  const transfer = new DataTransfer()
  for (const [name, text] of ${JSON.stringify(files)}) transfer.items.add(new File([text], name, { type: 'application/json' }))
  for (const type of ['dragenter', 'dragover', 'drop']) at.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: transfer }))
  return true
})()`
const UPDATE = "document.querySelector('dialog.ws-publish[open] .ws-update')"
const button = (scope, text) => `[...document.querySelectorAll(${JSON.stringify(scope)} + ' button')].find(b => (b.querySelector('b') ?? b).textContent === ${JSON.stringify(text)})`
const typeIn = (selector, value) => `(input => { if (!input) return false; input.value = ${JSON.stringify(value)}; input.dispatchEvent(new Event('input', { bubbles: true })); return true })(document.querySelector('dialog.ws-publish[open] ${selector}'))`
const review = (args, cwd) => new Promise((resolve, reject) => {
  const child = spawn(process.execPath, [REVIEW, ...args], { cwd, stdio: ['ignore', 'pipe', 'pipe'] })
  let out = ''
  child.stdout.on('data', chunk => (out += chunk))
  child.stderr.on('data', chunk => (out += chunk))
  child.on('error', reject)
  child.on('exit', code => resolve({ code, out }))
})

test('the whole way: dropped on the window, 替换, 发布更新…, one line of what changed, 提交; the review reads the new version (in a browser)', { skip: noBackend || noBrowser, timeout: 240_000 }, async t => {
  const backend = await realBackend(t)
  const app = await tavern(t, { backendUrl: backend.url })
  await login(app, backend.env, 'author@example.test', 'writer')
  const mine = await importPlugin(app, plugin('背包面板 0.40'))
  assert.equal((await submit(app, mine.id, {})).status, 200)
  const page = await openPage(`${app.root}/?mute`)
  t.after(() => page.close())
  await page.until(drop('.app', [['背包面板 0.41.json', JSON.stringify(plugin('背包面板 0.41', "fetch('https://bag.example/x')"))]]))
  await page.clickWhen(button('.plugin-replace[open]', '替换，名字改成「背包面板 0.41」'))
  await page.clickWhen(button('#toast', '发布更新…'))
  const shown = await page.once(`${UPDATE}?.querySelector('.ws-queued-note')`, `({ versions: ${UPDATE}.querySelector('.ws-update-versions').textContent, version: ${UPDATE}.querySelector('.ws-update-version').value, summary: ${UPDATE}.querySelector('.ws-update-summary').textContent, more: ${UPDATE}.querySelector('.ws-update-more')?.textContent, note: ${UPDATE}.querySelector('.ws-queued-note').textContent, submit: ${UPDATE}.querySelector('.ws-submit').textContent, steps: document.querySelectorAll('dialog.ws-publish[open] .ws-step').length })`)
  assert.equal(shown.versions, '上一版 0.40.0→这次0.41.0')
  assert.equal(shown.version, '0.41.0')
  assert.match(shown.summary, /全年龄 · 一般向 · 标签：工具 · 不能转载、可以改编、要署名/)
  assert.match(shown.more, /连接网络.*bag\.example/)
  assert.match(shown.note, /^0\.40\.0 还在审核，提交后会换成这一份/)
  assert.deepEqual([shown.submit, shown.steps], ['换成这一版提交', 0])

  // Not ready: the reason the new ability needs first, then what changed is asked for once, then the 声明.
  const PROBLEM = `${UPDATE}.querySelector('.ws-update-problem').textContent`
  await page.clickWhen(`${UPDATE}.querySelector('.ws-submit')`)
  await page.until(`${PROBLEM}.includes('「连接网络」要写一句为什么需要')`)
  await page.evaluate(typeIn('.ws-why input', '同步背包'))
  await page.clickWhen(`${UPDATE}.querySelector('.ws-submit')`)
  await page.until(`${PROBLEM}.includes('还没写这次改了什么')`)
  // Into the steps and back: nothing typed is lost.
  await page.evaluate(typeIn('.ws-update-changes', '修了翻页'))
  await page.clickWhen(`${UPDATE}.querySelector('.ws-update-edit')`)
  await page.until(typeIn('.ws-field input[maxlength="200"]', '看背包，能翻页。'))
  await page.click('dialog.ws-publish[open] .ws-back-update')
  assert.deepEqual(await page.once(UPDATE, `[${UPDATE}.querySelector('.ws-update-changes').value, ${UPDATE}.querySelector('.ws-why input').value]`), ['修了翻页', '同步背包'])
  await page.clickWhen(`${UPDATE}.querySelector('.ws-submit')`)
  await page.until("document.getElementById('toast').textContent.includes('先勾选同意')")
  await page.clickWhen(`${UPDATE}.querySelector('.ws-pledge input')`)
  await page.clickWhen(`${UPDATE}.querySelector('.ws-submit')`)
  await page.until(`${UPDATE}.textContent.includes('已经交上去了：writer.bag 0.41.0')`)
  assert.deepEqual(await submissions(app), [['0.41.0', 'queued'], ['0.40.0', 'withdrawn']])
  assert.equal((await app.ok('/api/plugins'))[0].published.version, '0.41.0')

  // The owner's side reads it: the new version alone, its form as filled in.
  if (!existsSync(REVIEW)) return
  const dir = await scratch(t)
  await writeFile(path.join(dir, 'token.txt'), OWNER_TOKEN)
  const owner = ['--backend', backend.url, '--owner-token-file', path.join(dir, 'token.txt')]
  const workspace = path.join(dir, 'workspace')
  assert.equal((await review(['pull', workspace, ...owner], dir)).code, 0)
  const checked = await review(['check', workspace, ...owner], dir)
  assert.equal(checked.code, 0, checked.out)
  const report = JSON.parse(await readFile(path.join(workspace, 'review', 'report.json'), 'utf8'))
  assert.deepEqual(report.map(one => [one.item.id, one.item.version, one.item.summary, one.item.changes, one.item.scriptsWhy]), [['writer.bag', '0.41.0', '看背包，能翻页。', '修了翻页', { net: '同步背包' }]])
})

test('18+: every line of the 成人投稿说明 is ticked again for an update; a card whose record does not say its 素材 is asked (in a browser)', { skip: noBackend || noBrowser, timeout: 240_000 }, async t => {
  const backend = await realBackend(t)
  const app = await tavern(t, { backendUrl: backend.url })
  await login(app, backend.env, 'author@example.test', 'writer')
  const card = await app.ok('/api/cards/import', { method: 'POST', body: { filename: 'c.png', data: b64(cardPng('雁回关')) } })
  const set = await app.ok('/api/regex/sets', { method: 'POST', body: { name: '美化', scripts: [{ scriptName: '去括号', findRegex: '/（.*?）/g', replaceString: '' }] } })
  await app.ok(`/api/regex/sets/${set.id}/cards`, { method: 'PUT', body: { ids: [card.id] } })
  await exported(app, 'card', card.id, { slug: 'pass', name: '雁回关', rating: '18', zone: 'nsfw-all' }, { parts: ['regex'], pledge: { ownWork: true, adult: ADULT_PLEDGE } })
  const page = await openPage(`${app.root}/?mute`)
  t.after(() => page.close())
  const openUpdate = async () => {
    await page.evaluate("document.querySelector('dialog.ws-publish[open]')?.close()")
    await page.evaluate(`dispatchEvent(new CustomEvent('cicatavern:publish', { detail: { type: 'card', localId: ${JSON.stringify(card.id)} } }))`)
    await page.until(UPDATE)
  }
  await openUpdate()
  const lines = await page.evaluate(`[...${UPDATE}.querySelectorAll('.ws-pledge-adult input')].map(input => input.checked)`)
  assert.ok(lines.length >= 7 && lines.every(on => !on), 'none ticked for being an update')
  assert.deepEqual(await page.evaluate(`[...${UPDATE}.querySelectorAll('.ws-update-parts input[type=checkbox]')].filter(input => input.checked).length`), 1, 'the last version\'s 素材 ticked')
  await page.evaluate(typeIn('.ws-update-changes', '改了开场'))
  await page.evaluate(`${UPDATE}.querySelector('.ws-pledge input').click()`)
  await page.evaluate(`[...${UPDATE}.querySelectorAll('.ws-pledge-adult input')].slice(1).forEach(input => input.click())`)
  // Into the steps and back: what was ticked stays ticked, and only that.
  const TICKS = `[...${UPDATE}.querySelectorAll('.ws-pledge-adult input')].map(input => input.checked)`
  const editAnd = async change => {
    await page.clickWhen(`${UPDATE}.querySelector('.ws-update-edit')`)
    await page.until("[...document.querySelectorAll('dialog.ws-publish[open] h2')].some(h => h.textContent === '填信息')")
    if (change) await page.evaluate(change)
    await page.click('dialog.ws-publish[open] .ws-back-update')
    await page.until(UPDATE)
  }
  await editAnd()
  assert.deepEqual(await page.evaluate(TICKS), lines.map((_, i) => i > 0))
  // Another 分区, even put back after: ticked again from the start.
  const zone = value => `document.querySelector('dialog.ws-publish[open] input[name=zone][value=${value}]').click()`
  await editAnd(`${zone('nsfw-m')}; ${zone('nsfw-all')}`)
  assert.ok((await page.evaluate(TICKS)).every(on => !on))
  await page.evaluate(`[...${UPDATE}.querySelectorAll('.ws-pledge-adult input')].forEach(input => input.click())`)
  await editAnd("document.querySelector('dialog.ws-publish[open] input[name=rating][value=all]').click(); document.querySelector('dialog.ws-publish[open] input[name=rating][value=\"18\"]').click(); " + zone('nsfw-all'))
  assert.ok((await page.evaluate(TICKS)).every(on => !on), 'another 分级, the same')
  await page.evaluate(`[...${UPDATE}.querySelectorAll('.ws-pledge-adult input')].slice(1).forEach(input => input.click())`)
  await page.clickWhen(`${UPDATE}.querySelector('.ws-submit')`)
  await page.until("document.getElementById('toast').textContent.includes('成人投稿说明要逐条勾选')")
  assert.deepEqual((await app.ok('/api/workshop/submissions')).submissions, [])
  await page.evaluate(`${UPDATE}.querySelector('.ws-pledge-adult input').click()`)
  await page.clickWhen(`${UPDATE}.querySelector('.ws-submit')`)
  await page.until(`${UPDATE}.textContent.includes('已经交上去了：writer.pass 0.40.1')`)
  const sent = backend.env.DB.prepare('SELECT files, rating FROM submissions').first()
  assert.match(JSON.stringify(await sent), /\.cicapack/, 'the 素材 went along')

  // A record from before the 素材 were kept: neither way taken for granted.
  const file = path.join(app.dataRoot, 'workshop', 'published.json')
  const kept = JSON.parse(await readFile(file, 'utf8'))
  delete kept.items['writer.pass'].parts
  await writeFile(file, JSON.stringify(kept))
  await openUpdate()
  assert.ok((await page.evaluate(TICKS)).every(on => !on), 'opened again: from none')
  assert.deepEqual(await page.evaluate(`[...${UPDATE}.querySelectorAll('.ws-update-parts input[type=radio]')].map(input => input.checked)`), [false, false])
  await page.evaluate(typeIn('.ws-update-changes', '又改了'))
  await page.clickWhen(`${UPDATE}.querySelector('.ws-submit')`)
  await page.until(`${UPDATE}.querySelector('.ws-update-problem').textContent === '先选这次带不带素材'`)
})

test('handed in from 发布更新: said so and kept so through 改一改… and back; the last one is no longer said to wait (in a browser)', { skip: noBackend || noBrowser, timeout: 240_000 }, async t => {
  const backend = await realBackend(t)
  const app = await tavern(t, { backendUrl: backend.url })
  await login(app, backend.env, 'author@example.test', 'writer')
  const mine = await importPlugin(app, plugin('背包面板 0.40'))
  assert.equal((await submit(app, mine.id, {})).status, 200)
  await importPlugin(app, plugin('背包面板 0.41'), { replace: mine.id })
  const page = await openPage(`${app.root}/?mute`)
  t.after(() => page.close())
  await page.evaluate(`dispatchEvent(new CustomEvent('cicatavern:publish', { detail: { type: 'plugin', localId: ${JSON.stringify(mine.id)} } }))`)
  await page.until(`${UPDATE}?.querySelector('.ws-queued-note')`)
  await page.evaluate(typeIn('.ws-update-changes', '修了翻页'))
  await page.clickWhen(`${UPDATE}.querySelector('.ws-pledge input')`)
  await page.clickWhen(`${UPDATE}.querySelector('.ws-submit')`)
  await page.until(`${UPDATE}.textContent.includes('已经交上去了：writer.bag 0.41.0')`)
  const SHOWN = `({ waiting: Boolean(${UPDATE}.querySelector('.ws-queued-note')), submit: [${UPDATE}.querySelector('.ws-submit').textContent, ${UPDATE}.querySelector('.ws-submit').disabled], done: Boolean(${UPDATE}.querySelector('.ws-done')) })`
  assert.deepEqual(await page.evaluate(SHOWN), { waiting: false, submit: ['已提交', true], done: true })
  // Into the steps and back: still handed in, nothing to hand in twice.
  await page.clickWhen(`${UPDATE}.querySelector('.ws-update-edit')`)
  await page.clickWhen("document.querySelector('dialog.ws-publish[open] .ws-back-update')")
  await page.until(UPDATE)
  assert.deepEqual(await page.evaluate(SHOWN), { waiting: false, submit: ['已提交', true], done: true })
  assert.deepEqual(await submissions(app), [['0.41.0', 'queued'], ['0.40.0', 'withdrawn']])
})

test('a card\'s 素材 not read: said, nothing handed in without them, read again; a record that does not say them is asked in the steps too (in a browser)', { skip: noBrowser, timeout: 240_000 }, async t => {
  const app = await alone(t)
  const card = await app.ok('/api/cards/import', { method: 'POST', body: { filename: 'c.png', data: b64(cardPng('雁回关')) } })
  const set = await app.ok('/api/regex/sets', { method: 'POST', body: { name: '美化', scripts: [{ scriptName: '去括号', findRegex: '/（.*?）/g', replaceString: '' }] } })
  await app.ok(`/api/regex/sets/${set.id}/cards`, { method: 'PUT', body: { ids: [card.id] } })
  await exported(app, 'card', card.id, { slug: 'pass', name: '雁回关' }, { parts: ['regex'] })
  // Logged in as far as this device knows; the backend is not there.
  await writeFile(path.join(app.dataRoot, 'workshop', 'session.json'), JSON.stringify({ token: 't', identity: { uid: 'u1', handle: 'writer', name: '作者', role: 'user', since: '2026-12-01' } }))
  const page = await openPage(`${app.root}/?mute`)
  t.after(() => page.close())
  const openUpdate = async () => {
    await page.evaluate("document.querySelector('dialog.ws-publish[open]')?.close()")
    await page.evaluate(`dispatchEvent(new CustomEvent('cicatavern:publish', { detail: { type: 'card', localId: ${JSON.stringify(card.id)} } }))`)
    await page.until(UPDATE)
  }
  const TICKED = `[...${UPDATE}.querySelectorAll('.ws-update-parts input[type=checkbox]')].filter(input => input.checked).length`
  // The list of 素材 not read this once.
  await page.evaluate("window.realFetch = window.fetch; window.fetch = (url, options) => (/\\/pack$/.test(String(url)) && (options?.method ?? 'GET') === 'GET' ? Promise.resolve(new Response(JSON.stringify({ error: '读不出来' }), { status: 500, headers: { 'content-type': 'application/json' } })) : window.realFetch(url, options))")
  await openUpdate()
  assert.match(await page.evaluate(`${UPDATE}.querySelector('.ws-parts-failed').textContent`), /读不到这张卡的素材（读不出来）/)
  await page.evaluate(typeIn('.ws-update-changes', '改了开场'))
  await page.evaluate(`${UPDATE}.querySelector('.ws-pledge input').click()`)
  await page.clickWhen(`${UPDATE}.querySelector('.ws-submit')`)
  await page.until(`${UPDATE}.querySelector('.ws-update-problem').textContent === '读不到这张卡的素材：点「重新读取」再试'`)
  await page.evaluate('window.fetch = window.realFetch')
  await page.clickWhen(`${UPDATE}.querySelector('.ws-parts-retry')`)
  await page.until(`${UPDATE}?.querySelector('.ws-update-parts input[type=checkbox]')`)
  assert.equal(await page.evaluate(TICKED), 1, 'the last version\'s 素材 ticked again')
  assert.equal(await page.evaluate(`${UPDATE}.querySelector('.ws-update-changes').value`), '改了开场', 'what was typed stays')

  // A record from before the 素材 were kept: asked in the steps too, not passed by.
  const file = path.join(app.dataRoot, 'workshop', 'published.json')
  const kept = JSON.parse(await readFile(file, 'utf8'))
  delete kept.items['writer.pass'].parts
  await writeFile(file, JSON.stringify(kept))
  await openUpdate()
  await page.clickWhen(`${UPDATE}.querySelector('.ws-update-edit')`)
  const PICK = "[...document.querySelectorAll('dialog.ws-publish[open] .ws-info-parts input[type=radio]')]"
  assert.deepEqual(await page.once(`${PICK}.length`, `${PICK}.map(input => input.checked)`), [false, false])
  const next = button('dialog.ws-publish[open] .ws-actions', '下一步')
  await page.clickWhen(next)
  await page.until("document.getElementById('toast').textContent.includes('先选这次带不带素材')")
  assert.ok(await page.evaluate("[...document.querySelectorAll('dialog.ws-publish[open] h2')].some(h => h.textContent === '填信息')"), 'still on the step')
  await page.evaluate(`${PICK}[0].click()`)
  await page.clickWhen(next)
  await page.until("[...document.querySelectorAll('dialog.ws-publish[open] h2')].some(h => h.textContent === '声明')")
  await page.clickWhen("document.querySelector('dialog.ws-publish[open] .ws-back-update')")
  await page.until(UPDATE)
  assert.deepEqual(await page.evaluate(`[...${UPDATE}.querySelectorAll('.ws-update-parts input[type=radio]')].map(input => input.checked)`), [true, false], 'the choice made there')
})

test('two copies already here: 发布 asks first, the record comes over and the old copy is switched off; a new file dropped on a published row goes over the thing here and on to 发布更新 (in a browser, a phone)', { skip: noBrowser, timeout: 240_000 }, async t => {
  const app = await alone(t)
  const old = await importPlugin(app, plugin('背包面板 0.40'))
  await app.ok(`/api/plugins/${old.id}`, { method: 'PUT', body: { on: true } })
  await exported(app, 'plugin', old.id)
  const next = await importPlugin(app, plugin('背包面板 0.41'))
  // Logged in as far as this device knows (发布 asks for a login); the backend is not there.
  await writeFile(path.join(app.dataRoot, 'workshop', 'session.json'), JSON.stringify({ token: 't', identity: { uid: 'u1', handle: 'writer', name: '作者', role: 'user', since: '2026-12-01' } }))
  const page = await openPage(`${app.root}/?mute`, { width: 390, height: 844 })
  t.after(() => page.close())
  await page.evaluate(`dispatchEvent(new CustomEvent('cicatavern:publish', { detail: { type: 'plugin', localId: ${JSON.stringify(next.id)} } }))`)
  const asked = await page.once("document.querySelector('dialog.ws-publish[open] .ws-same')", "({ q: document.querySelector('.ws-same .ws-relink-q').textContent, old: [...document.querySelectorAll('.ws-same-old input')].map(input => [input.value, input.checked]) })")
  assert.deepEqual(asked, { q: '这是「背包面板」（投过 0.40.0，本机叫「背包面板 0.40」）的新版本吗？', old: [['off', true], ['remove', false], ['keep', false]] })
  await page.clickWhen(button('.ws-same', '是，发布更新'))
  await page.until(`${UPDATE}?.querySelector('.ws-update-versions').textContent === '上一版 0.40.0→这次0.41.0'`)
  assert.deepEqual((await app.ok('/api/plugins')).map(one => [one.name, one.on, one.published?.itemId ?? null]), [['背包面板 0.40', false, null], ['背包面板 0.41', false, 'writer.bag']])
  await page.evaluate("document.querySelector('dialog.ws-publish[open]').close()")

  // 发布作品: the published one's row takes a file; another kind is said and changes nothing.
  await page.click('#workshop-open')
  await page.clickWhen("[...document.querySelectorAll('.workshop-dialog[open] button')].find(b => b.textContent.trim() === '发布')")
  await page.clickWhen("[...document.querySelectorAll('.workshop-dialog[open] .ws-publish-pick .ws-choice')].find(b => b.textContent.startsWith('插件'))")
  const ROW = "[...document.querySelectorAll('.workshop-dialog[open] .ws-pick')].find(li => li.textContent.includes('背包面板 0.41'))"
  assert.deepEqual(await page.once(ROW, `[...${ROW}.querySelectorAll('button')].map(b => b.textContent)`), ['选文件更新…', '发布新版本…'])
  await page.evaluate(`${ROW}.classList.add('test-row')`)
  await page.until(drop('.test-row', [['卡.json', '{"name":"某人","description":"x"}']]))
  await page.until("document.getElementById('toast').textContent.includes('「卡.json」是角色卡，「背包面板」是插件：没有动')")
  await page.until(drop('.test-row', [['新.json', JSON.stringify(plugin('背包面板 0.42'))]]))
  await page.clickWhen(button('dialog.ws-ask-update[open]', '换掉，接着发布更新'))
  await page.until(`${UPDATE}?.querySelector('.ws-update-version').value === '0.42.0'`)
  assert.deepEqual((await app.ok('/api/plugins')).map(one => one.name), ['背包面板 0.40', '背包面板 0.42'])
  // Nothing runs off a phone's side.
  assert.ok(await page.evaluate(`document.querySelector('dialog.ws-publish[open]').scrollWidth <= document.querySelector('dialog.ws-publish[open]').clientWidth + 1 && ${UPDATE}.getBoundingClientRect().right <= innerWidth`))
})

test('a plugin file\'s release (optional): the old copy told by its id whatever it is called, the 发布 page filled in, an export of a published one carries it; written wrong it is passed over and said; it opens nothing by itself', async t => {
  const app = await alone(t)
  const released = (name, release, content) => ({ ...plugin(name, content), release })
  const check = (json, more = {}) => app.ok('/api/plugins/import', { method: 'POST', body: { filename: 'p.json', data: b64(json), check: true, ...more } })
  const mine = await importPlugin(app, plugin('背包面板 0.40'))
  await importPlugin(app, plugin('行囊'))
  await app.ok(`/api/plugins/${mine.id}`, { method: 'PUT', body: { on: true } })
  assert.equal((await app.ok(`/api/plugins/${mine.id}/file`)).release, undefined, 'not published, nothing said: none')
  await exported(app, 'plugin', mine.id)
  const file = await app.ok(`/api/plugins/${mine.id}/file`)
  assert.deepEqual(file.release, { id: 'bag', version: '0.40.0' })
  // The kit's address first (plans/55 第四节), then the file as it was.
  assert.deepEqual(Object.keys(file).slice(0, 7), ['$schema', '$comment', 'format', 'version', 'name', 'about', 'release'])

  // By its id first, though another plugin here has the very name. Asked all the same: nothing is put in.
  const next = released('行囊', { id: 'bag', version: '0.41.0', changes: '修了翻页' }, "fetch('https://bag.example/x')")
  const seen = await check(next)
  assert.deepEqual(seen.matches.map(one => [one.id, one.by]), [[mine.id, 'release']])
  assert.equal((await app.ok('/api/plugins')).find(one => one.id === mine.id).name, '背包面板 0.40')
  const replaced = await importPlugin(app, next, { replace: mine.id })
  assert.deepEqual([replaced.name, replaced.on, replaced.added], ['行囊 (2)', true, ['net']], 'an update leaves its switch, and says what is new')
  const prep = await prepare(app, 'plugin', mine.id)
  assert.deepEqual([prep.nextVersion, prep.changes], ['0.41.0', '修了翻页'])
  // Its export: what it is now, above what is published.
  assert.deepEqual((await app.ok(`/api/plugins/${mine.id}/file`)).release, { id: 'bag', version: '0.41.0' })
  // Published as that: the same words are not offered for the one after.
  await exported(app, 'plugin', mine.id, { version: '0.41.0', changes: '修了翻页', scriptsWhy: { net: '同步' } })
  assert.deepEqual([(await prepare(app, 'plugin', mine.id)).nextVersion, (await prepare(app, 'plugin', mine.id)).changes], ['0.41.1', ''])

  // Wrong parts: passed over one by one, said, the plugin in all the same.
  const odd = released('骰子', { id: 'Writer.Bag', version: 41, changes: 'x'.repeat(601), other: 1 })
  assert.equal((await check(odd)).problems.length, 3)
  const taken = await importPlugin(app, odd)
  assert.deepEqual([taken.name, taken.release, taken.problems.length], ['骰子', undefined, 3])
  assert.equal((await importPlugin(app, released('骰子二', 'bag'))).problems.length, 1)
  const { checkItemFile } = await import('../server/workshop/checks.mjs')
  const codes = async json => (await checkItemFile({ type: 'plugin', name: 'plugin.json', data: Buffer.from(JSON.stringify(json)) })).findings.filter(one => one.code === 'plugin-release').map(one => one.level)
  assert.deepEqual(await codes(odd), ['warn', 'warn', 'warn'])
  assert.deepEqual(await codes(next), [])
})

test('while it goes up: how much, how fast and how long still by the button, and gone once it is in (in a browser)', { skip: noBackend || noBrowser, timeout: 240_000 }, async t => {
  const backend = await realBackend(t)
  // The backend behind a slow line: each piece is read a little at a time.
  const line = http.createServer(async (req, res) => {
    const parts = []
    for await (const part of req) {
      parts.push(part)
      if (req.method === 'PUT') await new Promise(resolve => setTimeout(resolve, 60))
    }
    const { host, connection, ...headers } = req.headers
    const answer = await fetch(new URL(req.url, backend.url), { method: req.method, headers, ...(parts.length ? { body: Buffer.concat(parts) } : {}) })
    res.writeHead(answer.status, { 'content-type': answer.headers.get('content-type') ?? 'application/json' })
    res.end(Buffer.from(await answer.arrayBuffer()))
  })
  await new Promise(resolve => line.listen(0, '127.0.0.1', resolve))
  t.after(() => { line.closeAllConnections(); line.close() })
  const app = await tavern(t, { backendUrl: `http://127.0.0.1:${line.address().port}/v1` })
  await login(app, backend.env, 'author@example.test', 'writer')
  const mine = await importPlugin(app, plugin('背包面板 0.40'))
  await exported(app, 'plugin', mine.id)
  await importPlugin(app, plugin('背包面板 0.41', 'let n = 0', `<main>${'面板'.repeat(900_000)}</main>`), { replace: mine.id })
  const page = await openPage(`${app.root}/?mute`)
  t.after(() => page.close())
  await page.evaluate(`dispatchEvent(new CustomEvent('cicatavern:publish', { detail: { type: 'plugin', localId: ${JSON.stringify(mine.id)} } }))`)
  await page.until(`${UPDATE}?.querySelector('.ws-submit')`)
  await page.evaluate(typeIn('.ws-update-changes', '修了翻页'))
  await page.clickWhen(`${UPDATE}.querySelector('.ws-pledge input')`)
  await page.clickWhen(`${UPDATE}.querySelector('.ws-submit')`)
  const LINE = `${UPDATE}.querySelector('.ws-uploading:not([hidden]) p')?.textContent`
  await page.until(`/ MB \\/ .* MB · .*\\/s · 还要约/.test(${LINE} ?? '')`)
  const shown = await page.evaluate(`({ line: ${LINE}, button: ${UPDATE}.querySelector('.ws-submit').textContent, share: Number(${UPDATE}.querySelector('.ws-uploading [role=progressbar]').getAttribute('aria-valuenow')) })`)
  assert.equal(shown.button, `正在上传 ${shown.share}%`)
  assert.ok(shown.share > 0 && shown.share < 100, JSON.stringify(shown))
  if (process.env.SHOTS) {
    await page.evaluate(`${UPDATE}.querySelector('.ws-submit').scrollIntoView({ block: 'center' })`)
    await writeFile(path.join(process.env.SHOTS, 'uploading.png'), await page.screenshot())
    console.log(shown)
  }
  await page.until(`${UPDATE}.textContent.includes('已经交上去了：writer.bag 0.41.0')`)
  assert.equal(await page.evaluate(`${UPDATE}.querySelector('.ws-uploading').hidden`), true)
})

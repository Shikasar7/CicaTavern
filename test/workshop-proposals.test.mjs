// 共同更新 (plans/19 第五节) from end to end, against the real workshop backend (its Worker run here, its own test
// database and storage) and the real review script: an author publishes a plugin naming a helper among its 贡献者; the
// owner reviews and publishes it (the helpers' handles registered); the helper hands in an update from another app; the
// author reads what changed, tries it beside their own (unreviewed, switched off), adopts it (theirs replaced, a backup
// kept) and publishes it, signed with their own key; the review says who handed it in; once up it is 已采纳.
// The backend is its own repository and the review script the owner's: where either is missing, skipped.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import http from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { deflateSync } from 'node:zlib'
import { createApp } from '../server/http.mjs'
import { pngChunk, writeCardPng } from '../server/cards.mjs'
import { PLUGIN_FORMAT } from '../server/plugins.mjs'
import { newKeyPair, OFFICIAL } from '../server/workshop/format.mjs'
import { contentDiff } from '../server/workshop/diff.mjs'

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const BACKEND_REPO = [process.env.CICATAVERN_BACKEND_REPO, path.resolve(ROOT, '..', 'cicatavern-workshop-backend'), path.resolve(ROOT, '..', '..', 'cicatavern-workshop-backend')]
  .find(dir => dir && existsSync(path.join(dir, 'src', 'proposals.js')))
const REVIEW = path.join(ROOT, 'scripts', 'workshop-review.mjs')
const OWNER_TOKEN = 'owner-token-for-proposals-test'

const plugin = (content, html = '<main>面板</main>') => ({ format: PLUGIN_FORMAT, version: 1, name: '骰子', about: '', scripts: [{ type: 'script', enabled: true, name: 'roll', id: 'roll', content, info: '', button: { enabled: true, buttons: [] }, data: {} }], pages: { panel: { title: '骰子', html } } })
const INFO = { slug: 'dice', name: '骰子', summary: '掷骰子。', description: '', version: '1.0.0', rating: 'all', zone: 'sfw', ratingWhy: [], tags: ['工具'], language: 'zh', terms: { repost: false, remix: true, credit: true, source: '原创' }, credits: [{ name: '小林', role: '改面板', handle: 'helper' }] }

async function scratch(t) {
  const dir = await mkdtemp(path.join(tmpdir(), 'tavern-proposals-'))
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5 }))
  return dir
}

/** The backend's Worker behind a local HTTP server, with its own test database, storage and mail. */
async function backend(t) {
  const load = rel => import(pathToFileURL(path.join(BACKEND_REPO, rel)).href)
  const [{ default: worker }, { createD1 }, { createR2 }, { createFakeMail }] = await Promise.all([load('src/index.js'), load('test/support/d1.js'), load('test/support/r2.js'), load('test/support/mail.js')])
  const env = { DB: createD1(), FILES: createR2(), MAIL: createFakeMail(), OWNER_TOKEN, SECRET: 'proposals-test-secret', PUBLIC_URL: 'http://127.0.0.1' }
  t.after(() => env.DB.close())
  const server = http.createServer(async (req, res) => {
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    const headers = new Headers({ 'cf-connecting-ip': '198.51.100.7' })
    for (const name of ['authorization', 'content-type', 'user-agent']) if (req.headers[name]) headers.set(name, req.headers[name])
    const request = new Request(new URL(req.url, 'http://127.0.0.1'), { method: req.method, headers, body: ['GET', 'HEAD'].includes(req.method) ? undefined : Buffer.concat(chunks) })
    const response = await worker.fetch(request, env, { waitUntil() {} })
    res.writeHead(response.status, Object.fromEntries(response.headers))
    res.end(Buffer.from(await response.arrayBuffer()))
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => { server.closeAllConnections?.(); server.close() })
  return { env, url: `http://127.0.0.1:${server.address().port}/v1` }
}

async function tavern(t, { sources, backendUrl }) {
  const dataRoot = await scratch(t)
  const app = createApp({ dataRoot, proxy: 'off', edition: 'release', workshop: { sources, backend: [backendUrl] } })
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
  const ok = async (pathname, options) => {
    const answer = await call(pathname, options)
    assert.ok(answer.status >= 200 && answer.status < 300, `${pathname} → ${answer.status} ${JSON.stringify(answer.body)}`)
    return answer.body
  }
  await ok('/api/settings', { method: 'PUT', body: { privacyNotice: 1 } })
  await ok('/api/workshop/agree', { method: 'POST', body: {} })
  return { dataRoot, call, ok }
}

async function login(app, env, email, handle) {
  const { ticket } = await app.ok('/api/workshop/login/email', { method: 'POST', body: { email } })
  const code = /验证码 (\d{6})/.exec(env.MAIL.messages.at(-1).text)[1]
  await app.ok('/api/workshop/login/verify', { method: 'POST', body: { ticket, code } })
  await app.ok('/api/workshop/me', { method: 'PUT', body: { handle } })
}

function review(args, answer = '') {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [REVIEW, ...args], { stdio: ['pipe', 'pipe', 'pipe'] })
    let out = ''
    child.stdout.on('data', chunk => (out += chunk))
    child.stderr.on('data', chunk => (out += chunk))
    child.on('error', reject)
    child.on('exit', code => resolve({ code, out }))
    child.stdin.end(answer ? `${answer}\n` : '')
  })
}

test('contentDiff: a plugin by its scripts and pages; JSON line by line; the same file says so', async () => {
  const before = { name: 'a.json', data: Buffer.from(JSON.stringify(plugin('roll(6)'))) }
  const after = { name: 'b.json', data: Buffer.from(JSON.stringify(plugin('roll(20)', '<main>新面板</main>'))) }
  const diff = await contentDiff(before, after)
  assert.equal(diff.same, false)
  assert.deepEqual(diff.sections.map(one => [one.label, one.added, one.removed]), [['脚本「roll」', 1, 1], ['面板页面', 1, 1]])
  assert.deepEqual(diff.sections[0].rows.filter(row => row.kind !== 'same').map(row => `${row.kind} ${row.text}`), ['del roll(6)', 'add roll(20)'])
  assert.equal((await contentDiff(before, before)).same, true)
  // The same plugin written with its keys in another order: no difference.
  const reordered = { name: 'c.json', data: Buffer.from(JSON.stringify(Object.fromEntries(Object.entries(plugin('roll(6)')).reverse().map(([k, v]) => [k, Array.isArray(v) ? v.map(one => Object.fromEntries(Object.entries(one).reverse())) : v])))) }
  assert.equal((await contentDiff(before, reordered)).same, true)
  const book = await contentDiff({ name: 'x.json', data: Buffer.from('{"a":1,"b":2}') }, { name: 'y.json', data: Buffer.from('{"a":1,"b":3}') })
  assert.deepEqual(book.sections[0].rows.filter(row => row.kind !== 'same').map(row => row.kind + row.text), ['del "b": 2', 'add "b": 3'])
  assert.match((await contentDiff({ name: 'x.bin', data: Buffer.from('1') }, { name: 'y.bin', data: Buffer.from('2') })).note, /不能逐行对照/)
})

test('contentDiff: a card whose picture alone changed is not the same; written again with the same picture, it is', async () => {
  // Two 1×1 grey PNGs, one pixel apart.
  const pixel = value => {
    const ihdr = Buffer.alloc(13)
    ihdr.writeUInt32BE(1, 0)
    ihdr.writeUInt32BE(1, 4)
    ihdr[8] = 8
    return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), pngChunk('IHDR', ihdr), pngChunk('IDAT', deflateSync(Buffer.from([0, value]))), pngChunk('IEND', Buffer.alloc(0))])
  }
  const card = { spec: 'chara_card_v2', spec_version: '2.0', data: { name: '雁回关', description: '一个人。', first_mes: '你好。', extensions: {} } }
  const before = { name: 'a.png', data: writeCardPng(pixel(10), card) }
  const diff = await contentDiff(before, { name: 'b.png', data: writeCardPng(pixel(200), card) })
  assert.deepEqual([diff.same, diff.picture, diff.sections.length], [false, true, 0])
  const again = await contentDiff(before, { name: 'b.png', data: writeCardPng(pixel(10), card) })
  assert.deepEqual([again.same, again.picture], [true, undefined])
})

test('共同更新 end to end: handed in, read, tried unreviewed beside the author\'s own, adopted with a backup, published by the author, marked adopted', { skip: !BACKEND_REPO || !existsSync(REVIEW) ? 'the workshop backend repository or the review script is not here' : false, timeout: 240_000 }, async t => {
  const dir = await scratch(t)
  const { env, url } = await backend(t)
  const keys = newKeyPair()
  const out = path.join(dir, 'out')
  // The listing, served as the official source (signed with a test key both apps trust).
  const sourceServer = http.createServer(async (req, res) => {
    const rel = decodeURIComponent(new URL(req.url, 'http://x').pathname.slice(1))
    const body = rel.includes('..') ? null : await readFile(path.join(out, rel)).catch(() => null)
    res.writeHead(body ? 200 : 404)
    res.end(body)
  })
  await new Promise(resolve => sourceServer.listen(0, '127.0.0.1', resolve))
  t.after(() => { sourceServer.closeAllConnections?.(); sourceServer.close() })
  const sources = [{ ...OFFICIAL, keys: [keys.publicKey], addresses: [{ name: 'a', base: `http://127.0.0.1:${sourceServer.address().port}` }] }]
  const owner = ['--backend', url, '--owner-token-file', path.join(dir, 'token.txt')]
  await writeFile(path.join(dir, 'token.txt'), OWNER_TOKEN)
  await writeFile(path.join(dir, 'key.pem'), keys.privateKeyPem)
  const workspace = path.join(dir, 'workspace')
  /** The owner's round: pull, check, pass each, publish (yes). → the check's report. */
  const ownerRound = async () => {
    assert.equal((await review(['pull', workspace, ...owner])).code, 0)
    const checked = await review(['check', workspace, ...owner])
    assert.equal(checked.code, 0, checked.out)
    const report = JSON.parse(await readFile(path.join(workspace, 'review', 'report.json'), 'utf8'))
    for (const one of report) {
      const decided = await review(['decide', workspace, one.id, 'pass', '--scripts-read', ...owner])
      assert.equal(decided.code, 0, decided.out)
    }
    const published = await review(['publish', workspace, '--key', path.join(dir, 'key.pem'), '--out', out, ...owner], 'y')
    assert.equal(published.code, 0, published.out)
    return { report, out: published.out }
  }

  // The author publishes 1.0.0, naming @helper among its 贡献者.
  const author = await tavern(t, { sources, backendUrl: url })
  await login(author, env, 'author@example.test', 'writer')
  const mine = await author.ok('/api/plugins/import', { method: 'POST', body: { filename: 'dice.json', data: Buffer.from(JSON.stringify(plugin('roll(6)'))).toString('base64') } })
  await author.ok('/api/workshop/publish/submit', { method: 'POST', body: { type: 'plugin', localId: mine.id, info: INFO, pledge: { ownWork: true } } })
  const first = await ownerRound()
  assert.match(first.out, /在后端登记了 1 个条目的贡献者/)

  // The helper, from another app: may hand one in (a stranger may not, in words), and does, from a file.
  const helper = await tavern(t, { sources, backendUrl: url })
  await login(helper, env, 'helper@example.test', 'helper')
  await helper.ok('/api/workshop/refresh', { method: 'POST' })
  const rules = await helper.ok('/api/workshop/items/writer.dice/proposal-rules')
  assert.deepEqual([rules.allowed, rules.version, rules.type], [true, '1.0.0', 'plugin'])
  const stranger = await tavern(t, { sources, backendUrl: url })
  await login(stranger, env, 'stranger@example.test', 'stranger')
  assert.equal((await stranger.ok('/api/workshop/items/writer.dice/proposal-rules')).why, 'not-credited')
  const refused = await stranger.call('/api/workshop/proposals', { method: 'POST', body: { itemId: 'writer.dice', file: { name: 'dice.json', data: 'e30=' }, version: '1.1.0', note: '改' } })
  assert.equal(refused.status, 403)
  assert.equal(refused.body.error, '只有作者在「贡献者」里写了你的工坊短名，你才能提交更新')
  const tooLarge = Buffer.from(JSON.stringify(plugin('roll(20)', 'x'.repeat(2_000_007))))
  const rejected = await helper.call('/api/workshop/proposals', { method: 'POST', body: { itemId: 'writer.dice', file: { name: 'dice.json', data: tooLarge.toString('base64') }, version: '1.1.0', note: '改' } })
  assert.equal(rejected.status, 400)
  assert.match(rejected.body.error, /panel.*超出 7 /)
  const changed = Buffer.from(JSON.stringify(plugin('roll(20)')))
  const sent = await helper.ok('/api/workshop/proposals', { method: 'POST', body: { itemId: 'writer.dice', file: { name: 'dice.json', data: changed.toString('base64') }, version: '1.1.0', note: '改成二十面骰' } })
  assert.equal(sent.proposal.status, 'waiting')
  assert.equal((await helper.ok('/api/workshop/proposals')).sent[0].version, '1.1.0')

  // The author: told, reads what changed, tries it beside their own (theirs untouched), adopts it.
  const notices = (await author.ok('/api/workshop/notices')).notices
  assert.equal(notices[0].kind, 'proposal')
  const list = await author.ok('/api/workshop/proposals')
  const [waiting] = list.received
  assert.deepEqual([waiting.status, waiting.by.handle, waiting.here?.localId], ['waiting', 'helper', mine.id])
  const diff = await author.ok(`/api/workshop/proposals/${waiting.id}/diff`)
  assert.equal(diff.against, '1.0.0')
  assert.deepEqual(diff.sections[0].rows.filter(row => row.kind !== 'same').map(row => `${row.kind} ${row.text}`), ['del roll(6)', 'add roll(20)'])
  const tried = await author.ok(`/api/workshop/proposals/${waiting.id}/try`, { method: 'POST' })
  assert.match(tried.label, /来自 @helper 的提交（未审核）/)
  const plugins = (await author.ok('/api/plugins')).plugins ?? (await author.ok('/api/plugins'))
  const triedOne = plugins.find(one => one.id === tried.localId)
  assert.deepEqual([triedOne.on, triedOne.unreviewed], [false, true], 'tried: switched off and unreviewed')
  assert.equal(plugins.find(one => one.id === mine.id).name, '骰子', 'the author\'s own untouched')
  const adopted = await author.ok(`/api/workshop/proposals/${waiting.id}/adopt`, { method: 'POST' })
  assert.deepEqual([adopted.type, adopted.localId], ['plugin', mine.id])
  assert.equal(JSON.parse(await readFile(adopted.backup, 'utf8')).scripts[0].content, 'roll(6)', 'what it was, kept')
  assert.deepEqual(adopted.adopt.credit, { name: 'helper', role: '更新 1.1.0', handle: 'helper' })
  const after = (await author.ok('/api/plugins')).plugins ?? (await author.ok('/api/plugins'))
  assert.equal(after.find(one => one.id === mine.id).on, false, 'adopted code is someone else\'s: off until looked at')

  // Published by the author, signed with their key, naming the proposal; the review says who handed it in.
  const prep = await author.ok('/api/workshop/publish/prepare', { method: 'POST', body: { type: 'plugin', localId: mine.id } })
  const info = { ...prep.before.info, version: adopted.adopt.version, changes: adopted.adopt.changes, credits: [...prep.before.info.credits] }
  await author.ok('/api/workshop/publish/submit', { method: 'POST', body: { type: 'plugin', localId: mine.id, info, pledge: { ownWork: true }, proposal: { id: adopted.adopt.proposal.id } } })
  const second = await ownerRound()
  const entry = second.report.find(one => one.item.version === '1.1.0')
  assert.ok(entry.flags.some(flag => flag.text === '由 @helper 提交、作者采纳：提交的是 1.1.0（在 1.0.0 上改的），作者投的是 1.1.0'), JSON.stringify(entry.flags))
  const result = (await helper.ok('/api/workshop/proposals')).sent[0]
  assert.equal(result.status, 'adopted')
  assert.equal((await helper.ok('/api/workshop/notices')).notices[0].kind, 'proposal-result')
  assert.ok((await readdir(path.join(author.dataRoot, 'workshop', 'proposal-backups', 'writer.dice'))).length === 1)
})

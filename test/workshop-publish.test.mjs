// 工坊 M3 (plans/19): the author key, 文件包, logging in and 发布到工坊 against a backend on this machine. The backend
// here is a small stand-in that keeps to API.md (the real one is its own repository); nothing leaves the machine.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash, createPublicKey, verify } from 'node:crypto'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import http from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { writeCardPng } from '../server/cards.mjs'
import { createAuthorKey, authorFile } from '../server/workshop/author.mjs'
import { checkCicapack, toCicapack, FILES_LIST } from '../server/workshop/publish.mjs'
import { keyPrint, newKeyPair, OFFICIAL } from '../server/workshop/format.mjs'
import { zipParts, crcOf } from '../server/update/zip.mjs'
import { zipEntries } from '../web/shared/zip.js'
import { buildSource } from '../scripts/workshop-source.mjs'

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64')
const sha = bytes => createHash('sha256').update(bytes).digest('hex')
const zipOf = files => Buffer.concat(zipParts(Object.entries(files).map(([name, data]) => ({ name, data: Buffer.from(data), when: new Date(), crc: crcOf(Buffer.from(data)) }))).parts)

async function scratch(t) {
  const dir = await mkdtemp(path.join(tmpdir(), 'tavern-publish-'))
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5 }))
  return dir
}

test('the author key: made once, signs, travels locked with a passphrase, and a new one keeps the old aside', async t => {
  const root = await scratch(t)
  const author = createAuthorKey(root)
  assert.equal(await author.status(), null)
  const key = await author.ensure()
  assert.equal((await author.ensure()).print, key.print, 'made once')
  assert.equal(key.print, keyPrint(key.publicKey))
  assert.equal('privateKeyPem' in key, false, 'the private half is never handed out')
  const signature = await author.sign(Buffer.from('投稿单'))
  const publicKey = createPublicKey({ key: Buffer.from(key.publicKey, 'base64'), format: 'der', type: 'spki' })
  assert.equal(verify(null, Buffer.from('投稿单'), publicKey, Buffer.from(signature, 'base64')), true)
  // Export, import elsewhere; a wrong passphrase or a short one is refused.
  await assert.rejects(author.exportKey('short'), /8/)
  const file = await author.exportKey('a long passphrase')
  assert.doesNotMatch(file, /PRIVATE KEY/, 'locked, not in the clear')
  const other = createAuthorKey(await scratch(t))
  await assert.rejects(other.importKey(file, 'wrong passphrase'), /口令不对/)
  assert.equal((await other.importKey(file, 'a long passphrase')).print, key.print)
  // 换一把钥匙: a new print, the old one among the former.
  const rotated = await author.rotate()
  assert.notEqual(rotated.print, key.print)
  assert.deepEqual(rotated.formerPrints, [key.print])
  assert.match(authorFile(root), /workshop[\\/]author\.json$/)
})

test('a 文件包 is checked against its files.json before anything in it is used', async t => {
  const pack = await toCicapack(zipOf({ 'card.png': PNG, 'cicatavern-pack.json': '{"format":"cicatavern-card-pack"}', 'scenes/a.png': PNG }))
  assert.equal(await checkCicapack(pack), pack)
  const entries = zipEntries(pack).map(entry => entry.name)
  assert.ok(entries.includes(FILES_LIST))
  // A file the list does not name; a path that goes up; a file changed after the list was made; one missing.
  const listed = name => JSON.stringify({ files: [{ path: 'card.png', size: PNG.length, sha256: sha(PNG) }, ...(name ? [{ path: name, size: 1, sha256: sha(Buffer.from('x')) }] : [])] })
  await assert.rejects(checkCicapack(zipOf({ 'card.png': PNG, 'extra.png': PNG, [FILES_LIST]: listed() })), /清单没写/)
  await assert.rejects(checkCicapack(zipOf({ 'card.png': PNG, '../evil.js': 'x', [FILES_LIST]: listed('../evil.js') })), /不安全/)
  await assert.rejects(checkCicapack(zipOf({ 'card.png': Buffer.concat([PNG, Buffer.from('!')]), [FILES_LIST]: listed() })), /对不上/)
  await assert.rejects(checkCicapack(zipOf({ [FILES_LIST]: listed() })), /少了/)
  await assert.rejects(checkCicapack(zipOf({ 'card.png': PNG })), /没有文件清单/)
})

/** A backend on this machine keeping to API.md, as far as logging in and 投稿 go. */
async function fakeBackend(t) {
  const state = { codes: new Map(), identity: null, token: null, keys: [], uploads: new Map(), submissions: [], mails: [] }
  const server = http.createServer(async (req, res) => {
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    const raw = Buffer.concat(chunks)
    const url = new URL(req.url, 'http://x')
    const route = url.pathname.replace(/^\/v1/, '')
    const json = (status, body) => {
      res.writeHead(status, { 'content-type': 'application/json' })
      res.end(JSON.stringify(body))
    }
    const body = raw.length && !route.startsWith('/uploads/') ? JSON.parse(raw.toString('utf8')) : {}
    const authed = req.headers.authorization === `Bearer ${state.token}` && state.token
    if (route === '/login/email') {
      const ticket = `t${state.codes.size}`
      state.codes.set(ticket, '123456')
      state.mails.push(body.email)
      return json(200, { ticket })
    }
    if (route === '/login/email/verify') {
      if (state.codes.get(body.ticket) !== body.code) return json(400, { error: 'code', message: '验证码不对' })
      state.token = `tok-${Date.now()}`
      const created = !state.identity
      state.identity ??= { uid: 'u_1', handle: '', name: '新作者', since: '2026-12-04', keys: [], role: 'user' }
      return json(200, { token: state.token, identity: state.identity, created })
    }
    if (!authed) return json(401, { error: 'login', message: '先登录' })
    if (route === '/me' && req.method === 'GET') return json(200, { identity: state.identity, notices: 0 })
    if (route === '/me' && req.method === 'PUT') {
      if (body.handle) state.identity.handle = body.handle
      return json(200, { identity: state.identity })
    }
    if (route === '/keys') {
      const print = keyPrint(body.publicKey)
      state.keys.unshift(body.publicKey)
      state.identity.keys = [print, ...state.identity.keys.filter(one => one !== print)]
      return json(200, { identity: state.identity })
    }
    if (route === '/uploads') {
      const id = `up${state.uploads.size}`
      state.uploads.set(id, { ...body, chunks: [] })
      return json(200, { upload: id, chunkSize: 1024, chunks: Math.ceil(body.size / 1024) })
    }
    const piece = /^\/uploads\/([\w]+)\/(\d+)$/.exec(route)
    if (piece) {
      state.uploads.get(piece[1]).chunks[Number(piece[2])] = raw
      return json(200, { received: [] })
    }
    const done = /^\/uploads\/([\w]+)\/done$/.exec(route)
    if (done) {
      const upload = state.uploads.get(done[1])
      upload.bytes = Buffer.concat(upload.chunks)
      if (sha(upload.bytes) !== upload.sha256) return json(400, { error: 'hash', message: '对不上' })
      return json(200, { upload: done[1], size: upload.bytes.length, sha256: upload.sha256 })
    }
    if (route === '/submissions' && req.method === 'POST') {
      const form = JSON.parse(body.form)
      const key = createPublicKey({ key: Buffer.from(state.keys[0], 'base64'), format: 'der', type: 'spki' })
      if (form.author.publicKey !== state.keys[0] || !verify(null, Buffer.from(body.form), key, Buffer.from(body.signature, 'base64'))) return json(400, { error: 'signature', message: '签名不对' })
      if (!form.item.id.startsWith(`${state.identity.handle}.`)) return json(400, { error: 'id', message: '编号不对' })
      for (const file of form.files) if (state.uploads.get(body.uploads[file.name])?.bytes?.length !== file.size || sha(state.uploads.get(body.uploads[file.name]).bytes) !== file.sha256) return json(400, { error: 'files', message: '文件不对' })
      const submission = { id: `s${state.submissions.length + 1}`, itemId: form.item.id, version: form.item.version, name: form.item.name, status: 'queued', at: new Date().toISOString(), form, contact: body.contact }
      state.submissions.push(submission)
      return json(200, { submission: { id: submission.id, itemId: submission.itemId, version: submission.version, status: 'queued', at: submission.at } })
    }
    if (route === '/submissions' && req.method === 'GET') return json(200, { submissions: state.submissions.map(({ form, contact, ...rest }) => rest) })
    if (route === '/withdrawals') return json(200, { withdrawal: { id: 'w1', itemId: JSON.parse(body.statement).itemId, at: new Date().toISOString() } })
    if (route === '/notices') return json(200, { notices: [] })
    if (route === '/logout') return json(200, { ok: true })
    return json(404, { error: 'route', message: route })
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  state.url = `http://127.0.0.1:${server.address().port}/v1`
  return state
}

async function tavern(t, { backend, sources = [] } = {}) {
  const dataRoot = await scratch(t)
  const app = createApp({ dataRoot, proxy: 'off', edition: 'release', workshop: { sources, ...(backend ? { backend: [backend] } : {}) } })
  const server = await app.listen({ port: 0 })
  t.after(() => {
    app.network.stop()
    server.closeAllConnections?.()
    server.close()
  })
  const base = `http://127.0.0.1:${server.address().port}`
  const call = async (pathname, { method = 'GET', body } = {}) => {
    const res = await fetch(`${base}${pathname}`, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: body ? JSON.stringify(body) : undefined })
    return { status: res.status, body: await res.json().catch(() => null), res }
  }
  return { app, call, base, dataRoot }
}

const INFO = { slug: 'yanhuiguan', name: '雁回关', summary: '边关武侠。', version: '1.0.0', rating: '15', zone: 'sfw', ratingWhy: ['暴力'], tags: ['武侠'], terms: { repost: false, remix: true, credit: true, source: '原创' } }

test('logging in, the 作者短名, and 发布到工坊: the 投稿单 is signed with the key registered, the files are sent in pieces and hold', async t => {
  const backend = await fakeBackend(t)
  const { call, dataRoot } = await tavern(t, { backend: backend.url })
  const card = (await call('/api/cards/import', { method: 'POST', body: { filename: 'x.png', data: writeCardPng(PNG, { spec: 'chara_card_v2', spec_version: '2.0', data: { name: '雁回关', description: '边关', first_mes: '你好。', extensions: {} } }).toString('base64') } })).body
  assert.equal((await call('/api/workshop/account')).body.loggedIn, false)
  // Not logged in: submitting is refused; preparing says so.
  const prep = (await call('/api/workshop/publish/prepare', { method: 'POST', body: { type: 'card', localId: card.id } })).body
  assert.equal(prep.loggedIn, false)
  assert.equal(prep.nextVersion, '1.0.0')
  const { ticket } = (await call('/api/workshop/login/email', { method: 'POST', body: { email: 'a@example.com' } })).body
  assert.equal((await call('/api/workshop/login/verify', { method: 'POST', body: { ticket, code: '000000' } })).status, 400)
  const login = (await call('/api/workshop/login/verify', { method: 'POST', body: { ticket, code: '123456' } })).body
  assert.equal(login.created, true)
  // The token is kept on this device, never shown to the page.
  assert.doesNotMatch(JSON.stringify((await call('/api/workshop/account')).body), /tok-/)
  assert.match(await readFile(path.join(dataRoot, 'workshop', 'session.json'), 'utf8'), /tok-/)
  await call('/api/workshop/me', { method: 'PUT', body: { handle: 'someone' } })
  // Missing the declaration, a rating or the license: refused in words.
  const refused = await call('/api/workshop/publish/submit', { method: 'POST', body: { type: 'card', localId: card.id, info: { ...INFO, rating: '' }, pledge: { ownWork: true } } })
  assert.match(refused.body.error, /分级/)
  assert.match((await call('/api/workshop/publish/submit', { method: 'POST', body: { type: 'card', localId: card.id, info: INFO, pledge: {} } })).body.error, /声明/)
  const done = (await call('/api/workshop/publish/submit', { method: 'POST', body: { type: 'card', localId: card.id, info: INFO, pledge: { ownWork: true }, contact: 'qq 123' } })).body
  assert.equal(done.item.id, 'someone.yanhuiguan')
  assert.equal(backend.submissions.length, 1)
  const form = backend.submissions[0].form
  assert.equal(form.format, 'cicatavern-submission')
  assert.equal(form.item.rating, '15')
  assert.equal(form.item.zone, 'sfw')
  assert.deepEqual(form.files.map(file => file.role), ['main'])
  assert.equal(form.author.publicKey, backend.keys[0], 'the key here was registered first')
  assert.equal(backend.submissions[0].contact, 'qq 123')
  // 我的发布 lists it; the next 发布 of the same card is its next version, under the same id.
  const mine = (await call('/api/workshop/published')).body
  assert.equal(mine.submissions[0].status, 'queued')
  const again = (await call('/api/workshop/publish/prepare', { method: 'POST', body: { type: 'card', localId: card.id } })).body
  assert.equal(again.nextVersion, '1.0.1')
  assert.equal(again.before.itemId, 'someone.yanhuiguan')
  assert.match((await call('/api/workshop/publish/submit', { method: 'POST', body: { type: 'card', localId: card.id, info: { ...INFO, slug: 'other' , version: '1.0.1' }, pledge: { ownWork: true } } })).body.error, /同一个条目编号/)
  assert.match((await call('/api/workshop/publish/submit', { method: 'POST', body: { type: 'card', localId: card.id, info: INFO, pledge: { ownWork: true } } })).body.error, /版本号要比/)
  // 撤回 goes as a statement signed with the key.
  assert.equal((await call('/api/workshop/withdraw', { method: 'POST', body: { itemId: 'someone.yanhuiguan' } })).body.withdrawal.itemId, 'someone.yanhuiguan')
})

test('只导出文件 without logging in: one file with the 投稿单, its signature and the card; 18+ needs the adult pledge', async t => {
  const { call } = await tavern(t)
  const card = (await call('/api/cards/import', { method: 'POST', body: { filename: 'x.png', data: writeCardPng(PNG, { spec: 'chara_card_v2', spec_version: '2.0', data: { name: '夜', description: 'x', first_mes: '你好。', extensions: {} } }).toString('base64') } })).body
  assert.match((await call('/api/workshop/publish/export', { method: 'POST', body: { type: 'card', localId: card.id, info: { ...INFO, rating: '18', zone: 'nsfw-all' }, pledge: { ownWork: true }, handle: 'someone' } })).body.error, /成人投稿说明/)
  // Ticked before the 2026-12-07 lines (无码、真人、缩略图和预览图不能有裸露): those are not what is asked now.
  assert.match((await call('/api/workshop/publish/export', { method: 'POST', body: { type: 'card', localId: card.id, info: { ...INFO, rating: '18', zone: 'nsfw-all' }, pledge: { ownWork: true, adult: '2026-12-1' }, handle: 'someone' } })).body.error, /成人投稿说明/)
  const made = (await call('/api/workshop/publish/export', { method: 'POST', body: { type: 'card', localId: card.id, info: INFO, pledge: { ownWork: true }, handle: 'someone' } })).body
  assert.match(made.name, /^someone\.yanhuiguan-1\.0\.0\.cicasubmit$/)
  const zip = Buffer.from(await (await fetch(`${(await tavernBase(call))}${made.path}`)).arrayBuffer())
  const names = zipEntries(zip).map(entry => entry.name).sort()
  assert.deepEqual(names, ['files/someone.yanhuiguan-1.0.0.png', 'form.json', 'form.sig'])
  // A pack with code is not published.
  const set = (await call('/api/regex/sets', { method: 'POST', body: { name: '会运行的', scripts: [{ scriptName: 'x', findRegex: '/a/g', replaceString: '<img src=x onerror=alert(1)>' }] } })).body
  assert.match((await call('/api/workshop/publish/prepare', { method: 'POST', body: { type: 'regex', localId: set.id } })).body.error, /带脚本的内容包/)
})

// The base address of the app a `call` talks to.
async function tavernBase(call) {
  const { res } = await call('/api/health')
  return new URL(res.url).origin
}

test('a 文件包 from the workshop installs the card with what it brought (here: its 正则集)', async t => {
  const keys = newKeyPair()
  const maker = await tavern(t)
  // Its own regex claims a print (someone else's, trusted maybe): a file read in says nothing about that (第七次复核 U2).
  const forged = 'f'.repeat(64)
  const card = (await maker.call('/api/cards/import', { method: 'POST', body: { filename: 'x.png', data: writeCardPng(PNG, { spec: 'chara_card_v2', spec_version: '2.0', data: { name: '机关城', description: 'x', first_mes: '你好。', extensions: { regex_scripts: [{ id: 'own-bar', scriptName: '卡的状态栏', findRegex: '/x/', replaceString: '【状态】', placement: [2], workshopPrint: forged }] } } }).toString('base64') } })).body
  // The page cannot mark one either: what it sends is saved without (第八次复核 V2).
  const set = (await maker.call('/api/regex/sets', { method: 'POST', body: { name: '去星号', scripts: [{ scriptName: '去星号', findRegex: '/\\*/g', replaceString: '', workshopPrint: forged }] } })).body
  assert.ok(set.scripts.every(script => !('workshopPrint' in script)))
  await maker.call(`/api/regex/sets/${set.id}/cards`, { method: 'PUT', body: { ids: [card.id] } })
  // The maker's 只导出文件 with the 正则集 ticked: its main file is the 文件包.
  const made = (await maker.call('/api/workshop/publish/export', { method: 'POST', body: { type: 'card', localId: card.id, info: { ...INFO, slug: 'machine-city', name: '机关城', rating: 'all' }, parts: ['regex'], pledge: { ownWork: true }, handle: 'qi' } })).body
  const zip = Buffer.from(await (await fetch(`${await tavernBase(maker.call)}${made.path}`)).arrayBuffer())
  const entry = zipEntries(zip).find(one => one.name.endsWith('.cicapack'))
  const pack = zip.subarray(entry.offset + 30 + zip.readUInt16LE(entry.offset + 26) + zip.readUInt16LE(entry.offset + 28)).subarray(0, entry.compressed)
  await checkCicapack(pack)
  // Served from a source, installed by another player.
  const files = buildSource({ items: [{ meta: { id: 'qi.machine-city', type: 'card', name: '机关城', version: '1.0.0', rating: 'all', fileName: 'qi.machine-city-1.0.0.cicapack' }, bytes: pack }], privateKeyPem: keys.privateKeyPem })
  const server = http.createServer((req, res) => {
    const body = files.get(decodeURIComponent(new URL(req.url, 'http://x').pathname.slice(1)))
    res.writeHead(body ? 200 : 404)
    res.end(body)
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  const player = await tavern(t, { sources: [{ ...OFFICIAL, keys: [keys.publicKey], addresses: [{ name: 'a', base: `http://127.0.0.1:${server.address().port}` }] }] })
  await player.call('/api/settings', { method: 'PUT', body: { privacyNotice: 1 } })
  await player.call('/api/workshop/agree', { method: 'POST', body: {} })
  const item = (await player.call('/api/workshop/refresh', { method: 'POST' })).body.items[0]
  assert.equal(item.installable, true)
  const installed = await player.call('/api/workshop/items/qi.machine-city/install', { method: 'POST', body: {} })
  assert.equal(installed.status, 200, JSON.stringify(installed.body))
  const [cardThere] = (await player.call('/api/cards')).body
  assert.equal(cardThere.name, '机关城')
  const sets = (await player.call('/api/regex')).body.sets
  assert.equal(sets.length, 1)
  assert.deepEqual(sets[0].cardIds, [cardThere.id], 'the pack attaches its set to the card again')
  // 第七次复核 U2, U3 (the player's choice): its 正则集 are that workshop file's, whatever the file said; the card's own
  // regex says nothing where it is, and is that file's once it leaves the card.
  const print = createHash('sha256').update(pack).digest('hex')
  assert.ok(sets[0].scripts.length && sets[0].scripts.every(script => script.workshopPrint === print), JSON.stringify(sets[0].scripts))
  const own = (await player.call(`/api/cards/${cardThere.id}`)).body.regexScriptList
  assert.ok(own.length && own.every(script => !('workshopPrint' in script)))
  const out = (await player.call('/api/regex/transfer', { method: 'POST', body: { from: `card-${cardThere.id}`, to: 'global', ids: [own[0].id] } })).body
  assert.equal(out.to.scripts.at(-1).workshopPrint, print)
  // Exported again, none of it carries a mark (U6).
  await player.call('/api/regex/transfer', { method: 'POST', body: { from: 'global', to: `card-${cardThere.id}`, ids: [out.to.scripts.at(-1).id] } })
  const exported = (await player.call(`/api/cards/${cardThere.id}/export`)).body
  assert.ok(!JSON.stringify(exported).includes('workshopPrint'))
})

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { createServer } from 'node:http'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createAssetCache } from '../server/asset-cache.mjs'
import { createApp } from '../server/http.mjs'
import { cleanMedia } from '../server/media.mjs'
import { normalizeProvider } from '../server/providers.mjs'
import { normalizeCard, sillyTavernCard } from '../server/cards.mjs'
import { scanCard, loadsRemoteCode } from '../server/workshop/scan.mjs'
import { checkItemFile } from '../server/workshop/checks.mjs'
import { frameAssets } from '../web/shared/frame-assets.js'
import { browserPath, openPage } from './browser-page.mjs'
import { frame } from './frame-vm.mjs'

test('sandboxed page with no external network loads all six core libraries before its first script', { skip: !browserPath() }, async t => {
  const root = await temp(t)
  const app = createApp({ dataRoot: root, proxy: 'off', edition: 'release' })
  const server = await app.listen({ port: 0 })
  t.after(() => { app.network.stop(); server.closeAllConnections?.(); server.close() })
  await app.store.saveSettings({ privacyNotice: 1 })
  const page = await openPage('http://127.0.0.1:' + server.address().port + '/?mute')
  t.after(() => page.close())
  const body = `<script>
    function openPage(url) { $('body').load(url) }
    try {
      parent.postMessage({ result: [typeof $, typeof _, typeof Vue.createApp, typeof VueRouter.createRouter,
        z.z.string().parse("ok"), YAML.parse("a: 12").a] }, '*')
    } catch (err) { parent.postMessage({ result: String(err) }, '*') }
  </script>`
  await page.evaluate(`(async () => {
    const { htmlFrame } = await import('/render.js')
    const { allowLibraries } = await import('/compat.js')
    allowLibraries(true)
    addEventListener('message', e => { if (e.data?.result) window.__localResult = e.data.result })
    const frame = htmlFrame(${JSON.stringify(body)}, { hosts: [], cardId: 'sample', names: { user:'a', char:'b' }, vars:{ latest:{} }, viewport:{ height:800, width:900 } })
    document.body.append(frame)
  })()`)
  await page.until('window.__localResult')
  assert.deepEqual(await page.evaluate('window.__localResult'), ['function','function','function','function','ok',12])
})

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64')
const file = (name, format, bytes) => ({ name, format, url: 'https://assets.example/' + name, sha256: createHash('sha256').update(bytes).digest('hex'), size: bytes.length })
const map = file('map', 'png', png)
const wav = Buffer.from('RIFF0000WAVE')
const music = file('music', 'wav', wav)
const raw = files => ({ spec: 'chara_card_v2', data: { name: '远行', first_mes: '【封面】', alternate_greetings: ['【开局】'], extensions: { cicatavern: { asset_pack: { version: '1', files } } } } })
async function temp(t) {
  const dir = await mkdtemp(path.join(tmpdir(), 'cica-assets-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  return dir
}

test('official checks distinguish dynamic HTML loaders from assets and ordinary data', async () => {
  assert.equal(loadsRemoteCode('player.load("https://assets.example/music.mp3")'), false)
  const card = raw([map])
  assert.equal(scanCard(card)?.remote ?? false, false)
  assert.equal(loadsRemoteCode('fetch("/items.json").then(r=>r.json())'), false)
  card.data.extensions.regex_scripts = [{ scriptName: '首页', findRegex: '【封面】', placement: [2], replaceString: '<body><script>$("body").load(found.root + "/frontend/home/index.html")</script></body>' }]
  assert.equal(scanCard(card).remote, true)
  const check = obj => checkItemFile({ type: 'card', name: 'card.json', data: Buffer.from(JSON.stringify(obj)) })
  assert.ok((await check(card)).findings.some(f => f.code === 'remote-code'))
  for (const files of [[map, map], [{ ...map, format: 'html' }], [{ ...map, size: -1 }], [{ ...map, url: 'http://assets.example/a' }]]) {
    assert.throws(() => normalizeCard(raw(files)))
    assert.ok((await check(raw(files))).findings.some(f => f.code === 'card-unreadable'))
  }
})

test('cache validates before commit, reuses completed files, repairs corruption and rejects stale confirmation', async t => {
  const root = await temp(t)
  const card = normalizeCard(raw([map, music]))
  assert.deepEqual(normalizeCard(sillyTavernCard(card)).assetPack, card.assetPack)
  const requests = []
  let broken = true
  const cache = createAssetCache(root, async f => {
    requests.push(f.name)
    return f.name === 'map' ? png : broken ? Buffer.from('not an image') : wav
  })
  const { revision } = await cache.status(card)
  await assert.rejects(cache.update(card, 'stale'), { status: 409 })
  await assert.rejects(cache.update(card, revision), { status: 422 })
  assert.equal((await cache.status(card)).missing, 1)
  broken = false
  await cache.update(card, revision)
  await cache.update(card, revision)
  assert.deepEqual(requests, ['map', 'music', 'music'])
  const restarted = createAssetCache(root)
  const [image, audio] = await restarted.index(card)
  assert.deepEqual((await restarted.read(card, audio.file)).bytes, wav)
  await writeFile(path.join(root, 'asset-cache', card.id, image.file), Buffer.alloc(png.length))
  await assert.rejects(restarted.read(card, image.file), { status: 404 })
  await cache.update(card, revision)
  assert.equal(requests.at(-1), 'map')
  await cache.update(card, 'clear')
  assert.equal((await cache.index(card)).length, 0)
  const html = Buffer.from('<html>not media</html>')
  const bad = normalizeCard(raw([file('map', 'png', html)]))
  await assert.rejects(createAssetCache(root, async () => html).update(bad, (await cache.status(bad)).revision), { status: 422 })
  const local = normalizeCard(raw([{ ...map, url: 'https://127.0.0.1/map' }]))
  await assert.rejects(restarted.update(local, (await cache.status(local)).revision), { status: 403 })
})

test('LAN: core libraries work without cookies; assets require the card key; cover sees the second opening', async t => {
  const root = await temp(t)
  const key = 'a'.repeat(32)
  const app = createApp({ dataRoot: root, proxy: 'off', edition: 'release', accessToken: key })
  const server = await app.listen({ port: 0, listen: 'lan', host: '127.0.0.1' })
  t.after(() => { app.network.stop(); server.closeAllConnections?.(); server.close() })
  const base = 'http://127.0.0.1:' + server.address().port
  const call = async (url, body) => {
    const res = await fetch(base + url, { method: body ? 'POST' : 'GET', headers: { cookie: 'tavern_key=' + key, 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: JSON.stringify(body) })
    assert.equal(res.status, 200, await res.clone().text())
    return res.json()
  }
  for (const f of ['jquery.min', 'vue.global.prod', 'vue-router.global.prod', 'lodash.min', 'zod', 'yaml']) {
    const res = await fetch(base + '/frame-libs/' + f + '.js')
    assert.equal(res.status, 200)
    assert.ok((await res.text()).length > 10000)
  }
  const remote = await call('/api/cards/import', { filename: 'remote.json', data: Buffer.from(JSON.stringify(remoteCard())).toString('base64') })
  const remotePath = '/api/cards/' + remote.id + '/asset-pack'
  assert.deepEqual(await call(remotePath), { manifestUrl })
  assert.deepEqual(await call(remotePath, { revision: 'clear' }), { cleared: true })
  const card = await call('/api/cards/import', { filename: 'a.json', data: Buffer.from(JSON.stringify(raw([map]))).toString('base64') })
  const pack = '/api/cards/' + card.id + '/asset-pack'
  const status = await call(pack)
  assert.equal(status.bytes, png.length)
  assert.equal((await call('/api/cards')).find(c => c.id === card.id).hasAssetPack, true)
  await createAssetCache(root, async () => png).update(await app.store.getCard(card.id), status.revision)
  const chat = await call('/api/chats', { cardId: card.id })
  const info = await call('/api/chats/' + chat.id + '/frame-info')
  const vm = frame({ openingTexts: info.openingTexts, lastId: 0, openings: 2 })
  assert.equal(vm.eval('getChatMessages("0",{include_swipe:true})[0].swipes[1]'), '【开局】')
  const assets = frameAssets(info.assets, { origin: base, cardId: card.id, key: info.avatarKey }, {})
  const url = assets.assetUrl({ asset: 'map' })
  assert.equal(assets.assetIndex().cached[0].url, url)
  assert.equal((await fetch(url.split('?')[0])).status, 401)
  const res = await fetch(url)
  assert.equal(res.headers.get('content-type'), 'image/png')
  assert.deepEqual(Buffer.from(await res.arrayBuffer()), png)
  await call(pack, { revision: 'clear' })
  assert.equal((await fetch(url)).status, 404)
})

const manifestUrl = 'https://assets.example/story/manifest.json'
function remoteCard(url = manifestUrl) {
  const obj = raw([])
  obj.data.extensions.cicatavern = { asset_manifest_url: url }
  return obj
}

test('large packs enforce count, per-file and total limits, with one manifest source', () => {
  const list = Array.from({ length: 4096 }, (_, i) => ({ ...map, name: String(i), size: 1024 ** 2 }))
  assert.equal(normalizeCard(raw(list)).assetPack.files.length, 4096)
  assert.throws(() => normalizeCard(raw([...list, music])))
  assert.throws(() => normalizeCard(raw([...list.slice(1), { ...map, size: 1024 ** 2 + 1 }])))
  assert.throws(() => normalizeCard(raw([{ ...map, size: 64 * 1024 ** 2 + 1 }])))
  assert.throws(() => normalizeCard(remoteCard('http://assets.example/data')))
  const both = raw([map])
  both.data.extensions.cicatavern.asset_manifest_url = manifestUrl
  assert.throws(() => normalizeCard(both))
})

test('mobile manifests accept a UTF-8 BOM and reject malformed text without ICU', async t => {
  const card = normalizeCard(remoteCard())
  const bytes = Buffer.from('\uFEFF' + JSON.stringify({ version: '1', files: [{ ...map, name: '地图' }] }))
  const cache = createAssetCache(await temp(t), async () => bytes)
  assert.equal((await cache.status(card, manifestUrl)).count, 1)
  bytes[bytes.indexOf('地图')] = 0xff
  await assert.rejects(cache.status(card, manifestUrl), { status: 422 })
})

test('remote packs check on request, pin confirmation, keep offline version on interruption and apply metadata-only changes', async t => {
  const root = await temp(t)
  const card = normalizeCard(remoteCard())
  assert.deepEqual(normalizeCard(sillyTavernCard(card)).assetPack, { manifestUrl })
  const calls = []
  let pack = { version: '1', files: [map] }
  let broken = false
  const cache = createAssetCache(root, async f => {
    calls.push(f.url)
    if (f.url === manifestUrl) return Buffer.from(JSON.stringify(pack))
    if (broken) throw new Error('offline')
    return f.format === 'png' ? png : wav
  })
  const check = () => cache.status(card, manifestUrl)
  assert.deepEqual(await cache.status(card), { manifestUrl })
  assert.deepEqual(await cache.index(card), [])
  await assert.rejects(cache.status(card, 'https://other.example'), { status: 409 })
  assert.equal(calls.length, 0)
  const first = await check()
  pack.version = '2'
  await assert.rejects(cache.update(card, first.revision), { status: 409 })
  await cache.update(card, (await check()).revision)
  assert.equal((await check()).changed, false)
  pack.files = [music]
  broken = true
  await assert.rejects(cache.update(card, (await check()).revision), { status: 502 })
  const offline = createAssetCache(root, async () => assert.fail('offline'))
  const [old] = await offline.index(card)
  assert.equal(old.name, 'map')
  assert.deepEqual((await offline.read(card, old.file)).bytes, png)
  pack.files = [{ ...map, name: 'renamed' }]
  const renamed = await check()
  assert.equal(renamed.missing, 0)
  assert.equal(renamed.changed, true)
  await cache.update(card, renamed.revision)
  assert.equal((await offline.index(card))[0].name, 'renamed')
  broken = false
  pack.files = [music]
  await cache.update(card, (await check()).revision)
  assert.equal((await offline.index(card))[0].name, 'music')
  await assert.rejects(offline.read(card, old.file), { status: 404 })
  pack.files = [{ ...map, url: 'https://other.example/m' }]
  await assert.rejects(check(), { status: 400 })
  pack = null
  await assert.rejects(check(), { status: 400 })
  await offline.update(card, 'clear')
  assert.deepEqual(await cache.index(card), [])
})

test('PNG native views use installed media only, preserve overrides and stream CG ranges', async t => {
  const root = await temp(t)
  const key = 'b'.repeat(32)
  const app = createApp({ dataRoot: root, proxy: 'off', edition: 'release', accessToken: key })
  const server = await app.listen({port:0,listen:'lan',host:'127.0.0.1'})
  t.after(()=>{app.network.stop();server.closeAllConnections?.();server.close()})
  const base = 'http://127.0.0.1:'+server.address().port
  const headers = {cookie:'tavern_key='+key,'content-type':'application/json','x-agent-tavern':'1'}
  async function json(url,body,method=body?'POST':'GET') {
    const res = await fetch(base+url,{method,headers,body:JSON.stringify(body)})
    assert.equal(res.status,200,await res.clone().text())
    return res.json()
  }
  const raw = remoteCard()
  const ct = raw.data.extensions.cicatavern
  ct.asset_bindings = {version:1,roster:[{id:'keeper',name:'掌柜'}],sprites:{keeper:{file:'a.png', live:{depth:'b.png',mouth:'b.png',mouthBox:[0.4,0.2,0.5,0.25]}}},
    images:{地图:'map.png'},scenes:[{id:'inn',name:'大堂',file:'inn.png'}],cgs:[{name:'结局',pictures:['end.mp4','end.png']}],
    skills:{劈砍:'a.png'}}
  const clip = Buffer.from('0000ftypisom')
  const files = ['sprites/a.png','sprites/b.png','images/map.png','scenes/inn.png','cgs/end.png','skills/a.png'].map(n=>file(n,'png',png))
  const videoFiles = [file('cgs/end.mp4','mp4',clip)]
  const doc = Buffer.from(JSON.stringify({version:'2',files,videoFiles}))
  const result = await json('/api/cards/import',{filename:'remote.json',data:Buffer.from(JSON.stringify(raw)).toString('base64')})
  assert.equal(result.assetVideo,true)
  const card = await app.store.getCard(result.id)
  const path = '/api/cards/'+card.id
  const cache = createAssetCache(root,async f=>f.format==='mp4'?clip:f.format?png:doc)
  assert.equal((await json(path+'/cgs')).groups.length,0)
  const still = await cache.status(card,manifestUrl)
  await cache.update(card,still.revision)
  assert.equal((await json(path+'/cgs')).groups[0].pictures.length,1)
  const scene = (await json(path+'/scenes')).scenes[0]
  assert.equal(scene.name,'大堂')
  const { live } = (await json(path+'/sprites')).sprites.keeper
  assert.ok(live.depth)
  assert.deepEqual([live.mouth,live.mouthBox],[live.depth,[0.4,0.2,0.5,0.25]])
  assert.ok((await json(path+'/game')).skillPictures.劈砍)
  const image = (await json(path+'/images')).images.地图
  const url = base+'/api/images/'+card.id+'/'+image
  assert.equal((await fetch(url)).status,401)
  assert.equal((await fetch(url,{headers})).status,200)
  await json(path+'/images',{name:'地图',image:'data:image/png;base64,'+png.toString('base64')},'PUT')
  const full = await cache.status(card,manifestUrl,true)
  assert.equal(full.missing,1)
  await assert.rejects(cache.update(card,full.revision,false),{status:409})
  await cache.update(card,full.revision,true)
  const group = (await json(path+'/cgs')).groups[0]
  const part = await fetch(base+'/api/cgs/'+card.id+'/'+group.pictures[0].file,{headers:{...headers,range:'bytes=4-7'}})
  assert.equal(part.status,206)
  assert.equal(await part.text(),'ftyp')
  const cached = base+'/api/cached-assets/'+card.id+'/'+group.pictures[0].file
  assert.equal((await fetch(cached)).status,401)
  const probe = await fetch(cached,{headers:{...headers,range:'bytes=0-1'}})
  assert.equal(probe.status,206)
  assert.equal(probe.headers.get('content-range'),'bytes 0-1/'+clip.length)
  assert.equal(probe.headers.get('cache-control'),'private, no-store')
  assert.match(probe.headers.get('content-security-policy'),/sandbox/)
  assert.equal((await probe.arrayBuffer()).byteLength,2)
  assert.equal((await fetch(cached,{headers:{...headers,range:'bytes=999999-'}})).status,416)
  const local = (await json(path+'/images')).images.地图
  assert.notEqual(local,image)
  await json(path+'/asset-pack',{revision:'clear'})
  assert.equal((await json(path+'/images')).images.地图,local)
  assert.equal((await json(path+'/cgs')).groups.length,0)
  assert.equal((await fetch(url,{headers})).status,404)
})

test('native ZIP migrated in place uses existing bytes, changes author images only, and can return to local files', async t => {
  const { mkdir, readdir, readFile } = await import('node:fs/promises')
  const { nativeViews } = await import('../server/native-assets.mjs')
  const root = await temp(t)
  const card = normalizeCard(remoteCard())
  const old = file('images/first.png','png',png)
  const newer = Buffer.concat([png,Buffer.from('new')])
  const replacement = file('images/second.png','png',newer)
  const custom = Buffer.concat([png,Buffer.from('mine')])
  card.assetBindings = {version:1, images:{door:'second.png', other:'second.png'},originals:{'images/second.png':[replacement.sha256,old.sha256]}}
  const dir = path.join(root,'cards',card.id,'images')
  await mkdir(dir,{recursive:true})
  await writeFile(path.join(dir,'old.png'),png)
  await writeFile(path.join(dir,'player.png'),custom)
  let fetches=0
  const doc={version:'1',files:[{...old,name:'images/second.png'}]}
  const cache=createAssetCache(root,async f=>{
    if(!f.format) return Buffer.from(JSON.stringify(doc))
    fetches++
    return newer
  })
  const views=nativeViews({onChange(){},getCard:async()=>card},cache)
  const images=views.images(async()=>({door:'old.png',other:'player.png'}))
  let s=await cache.status(card,manifestUrl)
  assert.deepEqual([s.reused,s.missing,s.bytes],[1,0,0])
  await cache.update(card,s.revision)
  assert.equal(fetches,0)
  assert.deepEqual(await readdir(path.join(root,'asset-cache',card.id)),['installed.json'])
  assert.equal((await cache.status(card,manifestUrl)).changed,false)
  assert.deepEqual((await cache.read(card,(await images(card.id)).door)).bytes,png)
  doc.files=[replacement]
  s=await cache.status(card,manifestUrl)
  await cache.update(card,s.revision)
  assert.equal(fetches,1)
  assert.deepEqual(await images(card.id),{door:replacement.sha256+'.png',other:'player.png'})
  await cache.update(card,'clear')
  assert.deepEqual(await images(card.id),{door:'old.png',other:'player.png'})
  assert.deepEqual(await readFile(path.join(dir,'player.png')),custom)
  await cache.update(card,(await cache.status(card,manifestUrl)).revision)
  assert.equal((await images(card.id)).door,replacement.sha256+'.png')
})

test('换装间 on a card with online pictures: every change answers with them, faces are drawn from them, and a copy takes them along', async t => {
  const root = await temp(t)
  const drawn = []
  const fake = createServer(async (req, res) => {
    let raw = ''
    for await (const chunk of req) raw += chunk
    drawn.push(JSON.parse(raw).image?.url ?? '')
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ data: [{ b64_json: png.toString('base64') }] }))
  })
  await new Promise(resolve => fake.listen(0, '127.0.0.1', resolve))
  const app = createApp({ dataRoot: root, proxy: 'off', edition: 'release' })
  const server = await app.listen({ port: 0 })
  t.after(() => { app.network.stop(); for (const one of [server, fake]) { one.closeAllConnections?.(); one.close() } })
  const base = 'http://127.0.0.1:' + server.address().port
  const call = async (url, method = 'GET', body) => {
    const res = await fetch(base + url, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: body && JSON.stringify(body) })
    assert.equal(res.status, 200, await res.clone().text())
    return res.json()
  }
  const provider = normalizeProvider({ name: '本机', api: 'openai-completions', baseURL: 'http://127.0.0.1:' + fake.address().port + '/v1', apiKey: 'sk-x', models: ['m'] })
  await app.store.saveProviders([provider])
  await app.store.saveSettings({ media: cleanMedia({ imageProvider: provider.id, imageModel: 'img' }) })
  const obj = remoteCard()
  obj.data.extensions.cicatavern.asset_bindings = { version: 1, roster: [{ id: 'nian01', name: '念念', looks: 'black hair', wardrobe: [{ id: 'sleep1', name: '睡衣', tags: 'pajamas' }] }],
    sprites: { nian01: { file: 'a.png' } }, outfits: { nian01: { sleep1: { file: 'b.png', live: { depth: 'c.png' } } } } }
  const bytes = Object.fromEntries(['a', 'b', 'c'].map(name => [name, Buffer.concat([png, Buffer.from(name)])]))
  const files = Object.keys(bytes).map(name => file('sprites/' + name + '.png', 'png', bytes[name]))
  const { id } = await call('/api/cards/import', 'POST', { filename: 'remote.json', data: Buffer.from(JSON.stringify(obj)).toString('base64') })
  const card = await app.store.getCard(id)
  const cache = createAssetCache(root, async f => (f.format ? bytes[f.name.split('/')[1][0]] : Buffer.from(JSON.stringify({ version: '1', files }))))
  await cache.update(card, (await cache.status(card, manifestUrl)).revision)
  const at = '/api/cards/' + id
  const [usual, sleep] = [files[0].sha256 + '.png', files[1].sha256 + '.png']
  const there = view => assert.deepEqual([view.sprites.nian01?.file, view.outfits.nian01?.sleep1?.file], [usual, sleep])
  there(await call(at + '/sprites'))
  there(await call(at + '/closet/nian01/outfits/sleep1', 'PUT', { name: '睡袍' }))
  const { moodId, ...added } = await call(at + '/closet/nian01/moods', 'POST', { name: '坏笑', tags: 'smirk' })
  there(added)
  there(await call(at + '/closet/nian01/order', 'PUT', { moods: [moodId] }))
  const dressed = await call(at + '/sprites/nian01/outfits/sleep1/expressions/smile/draw', 'POST', {})
  there(dressed)
  assert.ok(dressed.closet.dressed.nian01.sleep1.smile)
  there(await call(at + '/sprites/nian01/expressions/' + moodId + '/draw', 'POST', {}))
  const asUrl = name => 'data:image/png;base64,' + bytes[name].toString('base64')
  assert.deepEqual(drawn, [asUrl('b'), asUrl('a')])
  const copy = await call(at + '/closet/nian01/outfits', 'POST', { name: '睡袍 2', copyOf: 'sleep1' })
  there(copy)
  const copied = copy.outfits.nian01[copy.outfitId]
  const read = async name => Buffer.from(await (await fetch(base + '/api/sprites/' + id + '/' + name)).arrayBuffer())
  assert.deepEqual([await read(copied.file), await read(copied.live.depth)], [bytes.b, bytes.c])
  // Never a name of the pack's in the card's own files.
  const kept = await readFile(path.join(root, 'cards', id, 'sprites.json'), 'utf8')
  assert.doesNotMatch(kept, new RegExp(files.map(f => f.sha256).join('|')))
})

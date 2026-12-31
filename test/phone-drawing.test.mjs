// 本机生图 (server/phone-drawing.mjs): pictures from another app on the same phone.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { normalizeCard } from '../server/cards.mjs'
import { featuresOf } from '../server/edition.mjs'
import { createApp } from '../server/http.mjs'
import { createMedia } from '../server/media.mjs'
import { createPhoneDrawing } from '../server/phone-drawing.mjs'
import { createStore } from '../server/store.mjs'
import { drawChoices } from '../web/shared/draw.js'
import { fakeLocalDream, fakeMetheus, fakeNightmare } from './phone-drawing-helpers.mjs'

const PNG = Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000', 'hex')
const SIZE = '832x1216'

/** A port nobody listens on. */
const freePort = () => new Promise(resolve => {
  const server = createServer().listen(0, '127.0.0.1', () => {
    const { port } = server.address()
    server.close(() => resolve(port))
  })
})

async function setup(t, { metheus, nightmare, times, hosts } = {}) {
  const root = await mkdtemp(path.join(tmpdir(), 'tavern-phone-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const store = createStore(root)
  await store.init()
  const apps = {
    metheus: metheus ? await fakeMetheus({ png: PNG, ...metheus }) : null,
    nightmare: nightmare ? await fakeNightmare({ png: PNG, ...nightmare }) : null,
  }
  for (const app of Object.values(apps)) if (app) t.after(app.close)
  const phone = createPhoneDrawing({ store, hosts, nightmarePort: apps.nightmare?.port ?? (await freePort()), times: { look: 400, poll: 10, silence: 300, busy: 2000, run: 2000, ...times } })
  await phone.save('metheusPort', String(apps.metheus?.port ?? (await freePort())))
  return { root, store, phone, ...apps }
}
const drawings = app => app.seen.filter(req => req.url === '/sdapi/v1/txt2img').map(req => req.body)

test('only the phone app has it', () => {
  assert.deepEqual(['personal', 'release', 'android'].map(e => featuresOf(e).phoneDrawing), [false, false, true])
})

test('Metheus: drawn with what is on its screen; steps, CFG and sampler are never sent', async t => {
  const { phone, metheus } = await setup(t, { metheus: {} })
  const view = await phone.status()
  assert.deepEqual([view.ready, view.need, view.model, view.models.map(m => m.label)], [true, '', 'metheus', ['Metheus · 它界面上选的模型（Anima Turbo）']])
  const drawn = await phone.draw({ prompt: '1girl, rain', negative: 'text', size: SIZE })
  assert.deepEqual([drawn.buffer.equals(PNG), drawn.label], [true, 'Metheus · Anima Turbo'])
  assert.deepEqual(drawings(metheus), [{ prompt: '1girl, rain', width: 832, height: 1216 }])
})

test('Nightmare: the token asked for, its drawing models listed by name, the picked one drawn with', async t => {
  const { root, phone, nightmare } = await setup(t, { nightmare: {} })
  assert.deepEqual([(await phone.status()).ready, (await phone.status()).need], [false, '没填 Nightmare 的令牌'])
  await assert.rejects(phone.draw({ prompt: 'x', size: SIZE }), /复制令牌/)
  await phone.save('nightmareToken', 'wrong-token-wrong')
  assert.equal((await phone.status()).need, 'Nightmare 的令牌不对')
  await phone.save('nightmareToken', `Bearer ${nightmare.token}\n`)
  await phone.save('nightmareToken', '')
  const view = await phone.status()
  assert.equal(view.ready, true)
  assert.deepEqual(view.models.map(m => m.label), ['Nightmare · 它里面选的模型', 'Nightmare · Anima Turbo', 'Nightmare · My Model (v2)'], 'no video model')
  assert.ok(!JSON.stringify(view).includes(nightmare.token), 'the page never has the token')
  assert.match(view.fields[0].hint, /…e5f6/)
  assert.equal(JSON.parse(await readFile(path.join(root, 'phone-drawing.json'), 'utf8')).nightmareToken, nightmare.token)

  const own = view.models[2].id
  assert.match(own, /^[\w.:/-]+$/, 'a name the settings take')
  const drawn = await phone.draw({ prompt: '1girl', negative: 'text', size: SIZE, model: own })
  assert.equal(drawn.label, 'Nightmare · My Model (v2)')
  await phone.draw({ prompt: '1girl', size: SIZE, model: 'nightmare' })
  assert.deepEqual(drawings(nightmare), [
    { prompt: '1girl', width: 832, height: 1216, negative_prompt: 'text', override_settings: { sd_model_checkpoint: 'My Model (v2)' } },
    { prompt: '1girl', width: 832, height: 1216 },
  ])
})

test('what is missing is said: nobody there, another app on the port, a model whose app is closed', async t => {
  const { phone } = await setup(t)
  assert.deepEqual([(await phone.status()).ready, (await phone.status()).need, (await phone.status()).models], [false, '没连上画图的应用', []])
  await assert.rejects(phone.draw({ prompt: 'x', size: SIZE }), /先打开 Metheus 或 Nightmare Mobile/)
  const closed = await phone.status({ model: 'nightmare/anima_turbo' })
  assert.deepEqual([closed.need, closed.model, closed.models], ['没连上 Nightmare Mobile', 'nightmare/anima_turbo', [{ id: 'nightmare/anima_turbo', label: 'Nightmare Mobile · anima_turbo（没连上）' }]], 'the saved pick stays')
  await assert.rejects(phone.draw({ prompt: 'x', size: SIZE, model: 'metheus' }), error => error.status === 502 && /打开「本地图片 API」/.test(error.message))

  const other = await fakeLocalDream()
  t.after(other.close)
  await phone.save('metheusPort', String(other.port))
  assert.match((await phone.status({ model: 'metheus' })).need, /端口上是别的应用/)
  await assert.rejects(phone.draw({ prompt: 'x', size: SIZE, model: 'metheus' }), /Local Dream/)
})

test('an app frozen in the background, which takes the connection and never answers, is not waited for', async t => {
  const { phone } = await setup(t)
  const sockets = []
  const frozen = createServer(socket => sockets.push(socket))
  await new Promise(resolve => frozen.listen(0, '127.0.0.1', resolve))
  t.after(() => (sockets.forEach(socket => socket.destroy()), frozen.close()))
  await phone.save('metheusPort', String(frozen.address().port))
  const started = Date.now()
  await assert.rejects(phone.draw({ prompt: 'x', size: SIZE, model: 'metheus' }), /Metheus 没有回应：.*允许它在后台运行/)
  assert.ok(Date.now() - started < 1500)
  assert.equal((await phone.status()).need, 'Metheus 在后台被系统冻住了')
})

test('frozen while it draws: given up on once it has been silent, not after twenty minutes', async t => {
  const { phone, metheus } = await setup(t, { metheus: { slow: 300 }, times: { look: 60, watch: 40, silence: 500, run: 20000 } })
  assert.ok((await phone.draw({ prompt: 'a', size: SIZE })).buffer.equals(PNG), 'looked at on the way, and left alone')
  // Frozen by the heat for a while, before the picture and then in the middle of one: both are drawn.
  const freeze = (after, ms) => (setTimeout(() => { metheus.frozen = true }, after), setTimeout(() => { metheus.frozen = false }, after + ms))
  freeze(0, 200)
  await new Promise(resolve => setTimeout(resolve, 20))
  assert.ok((await phone.draw({ prompt: 'a2', size: SIZE })).buffer.equals(PNG), 'it drew a moment ago: waited for')
  freeze(50, 200)
  assert.ok((await phone.draw({ prompt: 'a3', size: SIZE })).buffer.equals(PNG))
  metheus.slow = 5000
  setTimeout(() => { metheus.frozen = true }, 100)
  const started = Date.now()
  await assert.rejects(phone.draw({ prompt: 'b', size: SIZE }), error => error.status === 504 && /Metheus 没有回应/.test(error.message))
  assert.ok(Date.now() - started < 7000)
})

// On the phone Metheus is on ::1 and not on 127.0.0.1. Here 127.0.0.2 is the address it is not on: a PC's proxy may keep ::1 shut.
// A Mac has no 127.0.0.2 of its own.
test('Metheus on the second loopback address alone, as on a real phone, with Local Dream on the first at the same port', { skip: process.platform === 'darwin' }, async t => {
  const { phone, metheus } = await setup(t, { metheus: {}, hosts: ['127.0.0.2', '127.0.0.1'] })
  assert.equal((await phone.status()).ready, true)
  const other = await fakeLocalDream(metheus.port, '127.0.0.2')
  t.after(other.close)
  assert.equal((await phone.status()).ready, true)
  assert.equal((await phone.draw({ prompt: 'x', size: SIZE })).label, 'Metheus · Anima Turbo')
  assert.equal(drawings(metheus).length, 1)
})

test('one at a time over both apps; a busy one is waited for, not for ever', async t => {
  const { phone, metheus } = await setup(t, { metheus: { slow: 60 } })
  await Promise.all(['a', 'b', 'c'].map(prompt => phone.draw({ prompt, size: SIZE })))
  assert.deepEqual([metheus.most, drawings(metheus).map(b => b.prompt)], [1, ['a', 'b', 'c']])
  metheus.busy = 3
  await phone.draw({ prompt: 'd', size: SIZE })
  assert.equal(drawings(metheus).length, 7, 'asked again until it was free')

  const hurried = await setup(t, { nightmare: { busy: 1000 }, times: { busy: 60 } })
  await hurried.phone.save('nightmareToken', hurried.nightmare.token)
  await assert.rejects(hurried.phone.draw({ prompt: 'x', size: SIZE }), error => error.status === 503 && /一直在画别的图/.test(error.message))
})

test('stopped: the app is told, and the next picture is drawn', async t => {
  const { phone, metheus } = await setup(t, { metheus: { slow: 1500 } })
  const controller = new AbortController()
  setTimeout(() => controller.abort(), 100)
  await assert.rejects(phone.draw({ prompt: 'x', size: SIZE, signal: controller.signal }), error => error.name === 'AbortError')
  assert.equal(metheus.stopped, 1)
  metheus.slow = 0
  assert.ok((await phone.draw({ prompt: 'y', size: SIZE })).buffer.equals(PNG))
})

test('its refusals in words that say what to do', async t => {
  const { phone, metheus } = await setup(t, { metheus: {}, times: { run: 150 } })
  const draw = () => phone.draw({ prompt: 'x', size: SIZE, model: 'metheus' })
  for (const [error, words] of [
    ["no picture (filtered, or an error: see Metheus's screen)", /内容过滤.*显示成人内容/],
    ['no model on this phone yet', /先在它里面下载一个/],
    ["the model on Metheus's screen (YuE2) does not draw pictures: choose a picture model there", /换一个画图模型/],
    ['Metheus is not open: open the app (it can stay in the background)', /没连上 Metheus/],
    ['LoRA not found for anima: x', /Metheus 没有画出图：LoRA not found for anima: x/],
  ]) {
    metheus.says = { status: 500, error }
    await assert.rejects(draw(), words)
  }
  metheus.says = null
  metheus.drops = true
  await assert.rejects(draw(), /内存不够/)
  metheus.drops = false
  metheus.slow = 1000
  await assert.rejects(draw(), error => error.status === 504 && /二十分钟还没画完/.test(error.message))
  assert.equal(metheus.stopped, 1, 'given up on, so stopped there too')
})

test('its settings are checked', async t => {
  const { phone } = await setup(t)
  for (const port of ['80', '70000', '8o81', '-1']) await assert.rejects(phone.save('metheusPort', port), /1024 到 65535/)
  await assert.rejects(phone.save('nightmareToken', '令牌'), /复制令牌/)
  await phone.save('metheusPort', '')
  assert.equal((await phone.status()).fields.find(f => f.name === 'metheusPort').value, '8081')
})

test('as the 画图方式: the card\'s 画风 and what to keep out go in, no reference picture does', async t => {
  const { store, phone, nightmare } = await setup(t, { nightmare: {} })
  await phone.save('nightmareToken', nightmare.token)
  const media = createMedia(store, { ownBackends: [phone] })
  const model = (await phone.status()).models[2].id
  await store.saveSettings({ media: media.cleanSettings({ imageBackend: 'phone', localModels: { phone: model } }, await media.settings()) })
  assert.equal((await media.settings()).localModels.phone, model)
  const now = await media.settings()
  assert.deepEqual([await media.drawsFromPicture(now), await media.editsPicture(now), await media.sendsPicture(now)], [false, false, false])
  const card = normalizeCard({ name: '林青禾', description: 'x', first_mes: '你好。' })
  card.media = { style: 'watercolor', styleNegative: 'photo', roster: [{ id: 'aa11bb22cc', name: '林青禾', kind: 'girl', looks: 'long black hair' }] }
  await store.saveCard(card, PNG)
  await media.saveRosterRef(card.id, 'aa11bb22cc', `data:image/png;base64,${PNG.toString('base64')}`)
  const drawn = await media.drawAvatar(card.id, undefined, {})
  assert.equal(drawn.backend, 'Nightmare · My Model (v2)')
  const [body] = drawings(nightmare)
  assert.match(body.prompt, /^watercolor, /)
  assert.equal(body.prompt.match(/watercolor/g).length, 1)
  assert.match(body.negative_prompt, /^photo, /)
  assert.deepEqual([body.width, body.height], [1024, 1024])
  const listed = drawChoices({ media: now, own: await media.ownBackends() }).at(-1)
  assert.deepEqual([listed.id, listed.ready, listed.labels[model]], ['phone', true, 'Nightmare · My Model (v2)'])
})

test('over HTTP on the phone app: its fields saved with the rest, a wrong one said', async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'tavern-phone-http-'))
  const metheus = await fakeMetheus({ png: PNG })
  const app = createApp({ dataRoot: root, proxy: 'off', edition: 'android' })
  const server = await app.listen({ port: 0 })
  t.after(async () => {
    app.network.stop()
    server.closeAllConnections()
    server.close()
    await metheus.close()
    await rm(root, { recursive: true, force: true })
  })
  const call = async (method = 'GET', body) => (await fetch(`http://127.0.0.1:${server.address().port}/api/media/settings`, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: body && JSON.stringify(body) })).json()
  const saved = await call('PUT', { partial: true, imageBackend: 'phone', own: { phone: { metheusPort: String(metheus.port), nightmareToken: '' } } })
  assert.equal(saved.media.imageBackend, 'phone')
  assert.deepEqual(saved.ownBackends.map(own => [own.id, own.ready]), [['phone', true]])
  const wrong = await call('PUT', { partial: true, imageShape: 'landscape', own: { phone: { metheusPort: '12' } } })
  assert.deepEqual([wrong.refused.map(r => r.field), wrong.media.imageShape], [['own:phone:metheusPort'], 'landscape'])
})

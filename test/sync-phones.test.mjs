// 多端同步 between two phones (plans/89): the phone app listens for it, finds another device by asking each address, and
// does not keep the player waiting for a phone that is not open.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createSocket } from 'node:dgram'
import { createServer } from 'node:net'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { featuresOf } from '../server/edition.mjs'
import { discover, localNetworks, networksFrom, startResponder, sweepOf } from '../server/sync/channel.mjs'
import { createSync } from '../server/sync/index.mjs'
import { browserPath, openPage } from './browser-page.mjs'
import { card, chat, instance, nodes, PNG } from './sync-helpers.mjs'

// Below 49152: Windows keeps stretches of the ports above it for itself, and nobody would answer there.
const anyPort = () => 41000 + Math.floor(Math.random() * 8000)
/** A UDP port that can be listened on: Windows keeps some for itself, one in fifteen of those above on some computers. */
const openPort = () => new Promise((resolve, reject) => {
  const socket = createSocket('udp4')
  socket.once('error', reject)
  socket.bind(0, () => {
    const { port } = socket.address()
    socket.close(() => resolve(port))
  })
})
const phone = (t, options = {}) => instance(t, { edition: 'android', discoveryPort: anyPort(), ...options })
const listen = x => x.ok('/api/sync/device', { method: 'PUT', body: { serve: true } })
const pairUp = async (hub, client, code) => {
  code ??= (await hub.ok('/api/sync/pairing', { method: 'POST' })).code
  return client.call('/api/sync/pair', { method: 'POST', body: { host: '127.0.0.1', port: hub.app.sync.serverPort(), code } })
}
const only = async x => (await x.ok('/api/sync')).peers[0]
const fill = async x => {
  await x.put('cards/k1/card.json', card('k1', 'K1'))
  await x.put('cards/k1/avatar.png', PNG)
  await x.put('chats/c1.json', chat('c1', 'k1', nodes('hi', 'hello')))
}

test('the networks a device is on, and the addresses asked one by one', async () => {
  const v4 = (address, netmask = '255.255.255.0', internal = false) => ({ family: 'IPv4', address, netmask, internal })
  const networks = await localNetworks(() => ({
    lo: [v4('127.0.0.1', '255.0.0.0', true)], en0: [v4('192.168.1.20'), { family: 'IPv6', address: 'fd00::1' }],
    pdp_ip0: [v4('10.20.30.40')], utun3: [v4('172.19.0.1')], 'vEthernet (WSL)': [v4('172.20.0.1')], wlan1: [v4('8.8.4.4')],
  }))
  assert.deepEqual(networks, [{ address: '192.168.1.20', netmask: '255.255.255.0' }])
  const hosts = sweepOf(networks)
  assert.equal(hosts.length, 253)
  assert.ok(hosts.includes('192.168.1.1') && hosts.includes('192.168.1.254') && !hosts.includes('192.168.1.20') && !hosts.includes('192.168.1.255'))
  // A bigger network: the 254 around this device; a smaller one (an iPhone's hotspot): all of it.
  assert.equal(sweepOf([{ address: '10.0.5.7', netmask: '255.255.0.0' }]).length, 253)
  assert.deepEqual(sweepOf([{ address: '172.20.10.2', netmask: '255.255.255.240' }]), Array.from({ length: 14 }, (_, i) => `172.20.10.${i + 1}`).filter(one => one !== '172.20.10.2'))
  assert.deepEqual(sweepOf([]), [])
  // Android refuses the list: whatever the answer then, no error.
  assert.ok(Array.isArray(await localNetworks(() => { throw new Error('EACCES') })))
})

test('a phone may listen for 多端同步 on a port of its own, and its pages stay its own', async t => {
  assert.equal(featuresOf('android').lan, false)
  const a = await phone(t, { extra: { port: undefined } })
  assert.equal((await a.ok('/api/sync')).device.canServe, true)
  assert.equal(a.app.sync.serverPort(), null)
  await listen(a)
  assert.ok(a.app.sync.serverPort() >= 8797 && a.app.sync.serverPort() < 8807)
  const res = await fetch(`http://127.0.0.1:${a.app.sync.serverPort()}/api/sync`)
  assert.equal(res.status, 404)
})

test('two phones paired: both listen, either starts a sync', async t => {
  const a = await phone(t)
  const b = await phone(t)
  await fill(a)
  await listen(a)
  // A wrong code leaves the other as it was: not listening.
  const { code } = await a.ok('/api/sync/pairing', { method: 'POST' })
  assert.equal((await pairUp(a, b, String((Number(code) + 1) % 1e6).padStart(6, '0'))).status, 403)
  assert.equal((await b.ok('/api/sync')).device.serve, false)
  assert.equal(b.app.sync.serverPort(), null)

  assert.equal((await pairUp(a, b)).status, 200)
  const [ofA, ofB] = [await only(a), await only(b)]
  assert.equal((await b.ok('/api/sync')).device.serve, true)
  assert.ok(ofA.serves && ofA.phone && ofB.serves && ofB.phone)
  assert.equal((await b.ok(`/api/sync/peers/${ofB.id}/now`, { method: 'POST' })).pulled, 2)
  const doc = await a.read('chats/c1.json')
  doc.nodes.n1.text = 'changed on A'
  await a.put('chats/c1.json', doc)
  assert.equal((await a.ok(`/api/sync/peers/${ofA.id}/now`, { method: 'POST' })).pushed, 1)
  assert.equal((await b.read('chats/c1.json')).nodes.n1.text, 'changed on A')
})

test('a computer is not told where a phone listens, whichever of them it was before', async t => {
  const pc = await instance(t, { discoveryPort: anyPort() })
  const a = await phone(t)
  await listen(pc)
  await listen(a)
  assert.equal((await pairUp(pc, a)).status, 200)
  const seen = await only(pc)
  assert.equal(seen.serves, false)
  assert.equal(seen.phone, true)
  assert.equal((await only(a)).phone, undefined)
})

test('found by asking each address, with no broadcast: in the list, and after it moved to another port', async t => {
  const discoveryPort = await openPort()
  const looking = { discoveryTargets: [], networks: async () => [{ address: '127.0.0.9', netmask: '255.0.0.0' }] }
  const a = await phone(t, { discoveryPort })
  const b = await phone(t, { discoveryPort, extra: looking })
  await listen(a)
  await a.ok('/api/sync/pairing', { method: 'POST' })
  const found = await b.ok('/api/sync/find', { method: 'POST' })
  assert.deepEqual(found.map(({ port, pairing, phone, paired }) => ({ port, pairing, phone, paired })), [{ port: a.app.sync.serverPort(), pairing: true, phone: true, paired: false }])
  assert.equal((await pairUp(a, b)).status, 200)
  // Its own responder would answer on the same port here.
  await b.ok('/api/sync/device', { method: 'PUT', body: { serve: false } })
  const before = a.app.sync.serverPort()
  await a.ok('/api/sync/device', { method: 'PUT', body: { serve: false } })
  await listen(a)
  assert.notEqual(a.app.sync.serverPort(), before)
  const ofB = await only(b)
  assert.deepEqual((await b.ok(`/api/sync/peers/${ofB.id}/now`, { method: 'POST' })).errors, [])
})

test('one device looked for: done as soon as it answers, not after the whole wait', async () => {
  const port = await openPort()
  const answering = startResponder(async () => ({ deviceId: 'wanted-device', name: 'A', port: 1, proto: 2 }), { port })
  try {
    const from = performance.now()
    const found = await discover({ port, targets: [], sweep: ['127.0.0.1'], until: 'wanted-device', wait: 60 * 1000 })
    assert.equal(found[0].deviceId, 'wanted-device')
    assert.ok(performance.now() - from < 30 * 1000)
  } finally {
    answering.close()
  }
})

test('the other phone not open: no error, and a chat opens without waiting for it', async t => {
  let ahead = 0
  const extra = { clock: () => Date.now() + ahead, openWait: 4000 }
  const a = await phone(t)
  const b = await phone(t, { extra })
  await fill(a)
  await listen(a)
  assert.equal((await pairUp(a, b)).status, 200)
  const { id } = await only(b)
  await b.ok(`/api/sync/peers/${id}/now`, { method: 'POST' })
  // There a moment ago: what it has newer comes first.
  const doc = await a.read('chats/c1.json')
  doc.nodes.n1.text = 'newer on A'
  await a.put('chats/c1.json', doc)
  assert.deepEqual(await b.ok('/api/sync/chat-opened', { method: 'POST', body: { chatId: 'c1' } }), { updated: true })
  assert.equal((await b.read('chats/c1.json')).nodes.n1.text, 'newer on A')

  await a.app.sync.stop()
  ahead = 3 * 60 * 1000
  const from = performance.now()
  assert.deepEqual(await b.ok('/api/sync/chat-opened', { method: 'POST', body: { chatId: 'c1' } }), { updated: false })
  assert.ok(performance.now() - from < 700)
  assert.notEqual((await b.call(`/api/sync/peers/${id}/now`, { method: 'POST' })).status, 200)
  const seen = await only(b)
  assert.equal(seen.lastError, null)
  assert.equal(seen.away, true)
})

test('a partner syncing with this device at this moment is not synced with from here too', async t => {
  let ahead = 0
  const a = await phone(t, { extra: { clock: () => Date.now() + ahead } })
  const b = await phone(t)
  await fill(b)
  await listen(a)
  assert.equal((await pairUp(a, b)).status, 200)
  await b.ok(`/api/sync/peers/${(await only(b)).id}/now`, { method: 'POST' })
  await fill(a)
  const runs = []
  a.app.sync.onEvent(event => { if (event.what === 'start') runs.push(event) })
  await a.app.sync.syncAll('poll')
  assert.equal(runs.length, 0)
  ahead = 60 * 1000
  await a.app.sync.syncAll('poll')
  assert.equal(runs.length, 1)
})

test('the networks the phone app writes down for the server: its Wi-Fi and hotspot, not the carrier or a VPN', async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 'networks-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const file = path.join(dir, 'networks.json')
  const one = (address, netmask = '255.255.255.0') => [{ family: 'IPv4', address, netmask, internal: false }]
  // As LocalNetworks.java writes it.
  await writeFile(file, JSON.stringify({ wlan0: one('10.0.8.21', '255.255.248.0'), swlan0: one('192.168.43.1'), rmnet_data1: one('10.90.1.2'), tun0: one('172.19.0.1'), 'v4-rmnet_data1': one('192.0.0.4') }))
  assert.deepEqual(await networksFrom(file), [{ address: '10.0.8.21', netmask: '255.255.248.0' }, { address: '192.168.43.1', netmask: '255.255.255.0' }])
  // No Wi-Fi: none, with no guess from where the packets would go.
  await writeFile(file, JSON.stringify({ rmnet_data1: one('10.90.1.2'), tun0: one('172.19.0.1') }))
  assert.deepEqual(await networksFrom(file), [])
  assert.ok(Array.isArray(await networksFrom(path.join(dir, 'none.json'))))
  // The hotspot of many phones: ap0. On a Mac that name is none of its networks.
  await writeFile(file, JSON.stringify({ ap0: one('192.168.246.7') }))
  assert.deepEqual(await networksFrom(file), [{ address: '192.168.246.7', netmask: '255.255.255.0' }])
  // Half written: as good as none.
  await writeFile(file, '{"wlan0":[{"family":"IPv4","addr')
  assert.ok(Array.isArray(await networksFrom(file)))
})

test('a phone listens while its code is on screen, and after that only for a partner that connects to it', async t => {
  const networks = async () => [{ address: '192.168.1.20', netmask: '255.255.255.0' }]
  const a = await phone(t, { extra: { networks } })
  const b = await phone(t)
  const pc = await instance(t, { discoveryPort: anyPort() })
  const listening = async x => (await x.ok('/api/sync')).device.serve && x.app.sync.serverPort() !== null
  const leave = x => x.ok('/api/sync/pairing', { method: 'DELETE' })
  await a.ok('/api/sync/pairing', { method: 'POST' })
  assert.equal(await listening(a), true)
  assert.deepEqual((await a.ok('/api/sync')).device.addresses, [`192.168.1.20:${a.app.sync.serverPort()}`])
  await leave(a)
  assert.equal(await listening(a), false)
  // Paired with a computer it connects to: nobody connects here.
  await listen(pc)
  assert.equal((await pairUp(pc, a)).status, 200)
  await a.ok('/api/sync/pairing', { method: 'POST' })
  await leave(a)
  assert.equal(await listening(a), false)
  // Another phone: both listen, until they part.
  assert.equal((await pairUp(a, b)).status, 200)
  await leave(a)
  assert.equal(await listening(a), true)
  assert.equal(await listening(b), true)
  const ofB = await only(b)
  await b.ok(`/api/sync/peers/${ofB.id}`, { method: 'DELETE' })
  assert.equal(await listening(b), false)
  for (let i = 0; i < 50 && await listening(a); i++) await new Promise(resolve => setTimeout(resolve, 100))
  assert.equal(await listening(a), false)
  assert.equal((await a.ok('/api/sync')).peers.length, 1)
})

test('a code page left and opened again at once: listening with the last code, or not at all', async t => {
  const a = await phone(t)
  const reach = port => fetch(`http://127.0.0.1:${port}/sync/v1/hello`).then(res => res.json(), () => null)
  const { openPairing: open, closePairing: leave } = a.app.sync
  const ports = new Set()
  for (let i = 0; i < 6; i++) {
    const [first, , last] = await Promise.all([open(), leave(), open()])
    assert.ok(first.code)
    const seen = await a.ok('/api/sync')
    ports.add(a.app.sync.serverPort())
    assert.equal(seen.device.serve, true)
    assert.equal(seen.pairing.code, last.code)
    assert.equal((await reach(a.app.sync.serverPort())).pairing, true)
    await Promise.all([open(), leave()])
    assert.equal((await a.ok('/api/sync')).device.serve, false)
    assert.equal(a.app.sync.serverPort(), null)
  }
  // None left behind that nobody knows of.
  for (const port of ports) assert.equal(await reach(port), null)
})

test('no port to listen on: said, and the partner that needs this phone listening is not given up', async t => {
  const a = await phone(t)
  const pc = await instance(t, { discoveryPort: anyPort() })
  assert.equal((await pairUp(a, pc)).status, 200)
  await a.app.sync.stop()
  // Started where every port is taken: another program answers there.
  const takes = []
  const first = 42000 + Math.floor(Math.random() * 5000)
  for (let port = first; port < first + 10; port++) {
    const one = createServer(socket => socket.destroy())
    await new Promise((resolve, reject) => one.once('error', reject).listen(port, '0.0.0.0', resolve))
    takes.push(one)
  }
  t.after(() => takes.forEach(one => one.close()))
  const again = createSync(a.app.store, { features: featuresOf('android'), timers: false, port: first, discoveryPort: anyPort(), discoveryTargets: [] })
  t.after(() => again.stop())
  await again.start(0)
  assert.equal(again.serverPort(), null)
  await assert.rejects(again.openPairing())
  assert.equal((await again.view()).device.serve, true)
  await Promise.all(takes.map(one => new Promise(resolve => one.close(resolve))))
  await again.openPairing()
  assert.ok(again.serverPort())
})

test('a computer that paired from its side: the phone goes on listening for it', async t => {
  const a = await phone(t)
  const pc = await instance(t, { discoveryPort: anyPort() })
  assert.equal((await pairUp(a, pc)).status, 200)
  await a.ok('/api/sync/pairing', { method: 'DELETE' })
  assert.equal((await a.ok('/api/sync')).device.serve, true)
  await fill(a)
  assert.equal((await pc.ok(`/api/sync/peers/${(await only(pc)).id}/now`, { method: 'POST' })).pulled, 2)
})

test('how far a sync is, on the phone that runs it and on the one it is with', async t => {
  const a = await phone(t)
  const b = await phone(t)
  await fill(a)
  assert.equal((await pairUp(a, b)).status, 200)
  const [heardA, heardB] = [[], []]
  a.app.sync.onEvent(event => heardA.push(event))
  let seen
  b.app.sync.onEvent(event => {
    heardB.push(event)
    if (event.what === 'progress') seen ??= Promise.all([a.app.sync.view(), b.app.sync.view()])
  })
  await b.ok(`/api/sync/peers/${(await only(b)).id}/now`, { method: 'POST' })
  const first = heardB.find(event => event.what === 'progress')
  assert.equal(first.at, 1)
  assert.ok(first.total >= 2)
  const [viewA, viewB] = await seen
  assert.equal(viewA.peers[0].calling, true)
  assert.equal(viewB.peers[0].syncing, true)
  assert.equal(viewB.peers[0].progress.total, first.total)
  assert.deepEqual(heardA.filter(event => event.what === 'calling').map(event => event.on), [true, false])
  assert.equal((await only(a)).calling, false)
  assert.equal((await only(b)).progress, null)
})

test('a partner busy with its own things for long in the middle of a sync: still said to be syncing once it goes on', async t => {
  const a = await phone(t)
  const b = await phone(t)
  await fill(a)
  assert.equal((await pairUp(a, b)).status, 200)
  const heard = []
  a.app.sync.onEvent(event => { if (event.what === 'calling') heard.push(event.on) })
  t.mock.timers.enable({ apis: ['setTimeout'] })
  // Eleven seconds of reading its own pictures between two calls.
  b.app.sync.onEvent(event => { if (event.what === 'progress') t.mock.timers.tick(11_000) })
  const done = b.app.sync.syncNow((await b.app.sync.view()).peers[0].id)
  await done
  t.mock.timers.reset()
  assert.deepEqual(heard.slice(0, 3), [true, false, true])
  assert.equal(heard.at(-1), false)
  assert.equal((await only(a)).calling, false)
})

test('what went wrong with this side\'s own last sync is out of date once the other side\'s went through', async t => {
  const a = await instance(t, { discoveryPort: anyPort() })
  const b = await instance(t, { discoveryPort: anyPort() })
  await listen(a)
  await listen(b)
  assert.equal((await pairUp(a, b)).status, 200)
  const [ofA, ofB] = [await only(a), await only(b)]
  await b.app.sync.stop()
  assert.notEqual((await a.call(`/api/sync/peers/${ofA.id}/now`, { method: 'POST' })).status, 200)
  assert.ok((await only(a)).lastError)
  await b.ok(`/api/sync/peers/${ofB.id}/now`, { method: 'POST' })
  assert.equal((await only(a)).lastError, null)
})

test('the phone app out of sight sends what it has not sent yet; back in sight it asks, not twice in a minute', async t => {
  let ahead = 0
  const a = await phone(t)
  const b = await phone(t, { extra: { clock: () => Date.now() + ahead } })
  await fill(a)
  assert.equal((await pairUp(a, b)).status, 200)
  await b.ok(`/api/sync/peers/${(await only(b)).id}/now`, { method: 'POST' })
  const seen = visible => b.app.sync.seen(visible)
  const runs = []
  b.app.sync.onEvent(event => { if (event.what === 'done') runs.push(event.summary) })
  await seen(false)
  assert.equal(runs.length, 0)
  const doc = await b.app.store.getChat('c1')
  doc.nodes.n1.text = 'written on B'
  await b.app.store.saveChat(doc)
  await new Promise(resolve => setTimeout(resolve, 50))
  await seen(false)
  assert.equal(runs.length, 1)
  assert.equal((await a.read('chats/c1.json')).nodes.n1.text, 'written on B')
  await seen(true)
  assert.equal(runs.length, 1)
  ahead = 61 * 1000
  await seen(true)
  assert.equal(runs.length, 2)
})

test('the phone\'s screen kept on while a sync runs, and let go though the news of its end never came (in a browser)', { skip: !browserPath() }, async t => {
  const a = await phone(t)
  const b = await phone(t)
  assert.equal((await pairUp(a, b)).status, 200)
  await b.app.store.saveSettings({ privacyNotice: 1 })
  const page = await openPage('about:blank', { width: 375, height: 800 })
  t.after(() => page.close())
  // The app's bridge; every end of a sync is lost on its way to the page; and the page's look every 3 s comes sooner.
  await page.cdp('Page.addScriptToEvaluateOnNewDocument', { source: `
    window.screens = []
    window.AgentTavernAndroid = new Proxy({ keepScreen: (key, on) => screens.push(on) }, { get: (own, name) => own[name], has: (own, name) => name in own })
    document.cookie = 'cicatavern_bridge=k'
    const { set } = Object.getOwnPropertyDescriptor(EventSource.prototype, 'onmessage')
    Object.defineProperty(EventSource.prototype, 'onmessage', { set(handler) {
      if (new URL(this.url).pathname === '/api/presence') window.syncStream = this
      set.call(this, handler && (event => { if (!/"what":"done"/.test(event.data)) handler(event); else window.lost = true }))
    } })
    const every = window.setInterval
    window.setInterval = (work, ms, ...rest) => every(work, ms === 3000 ? 20 : ms, ...rest)` })
  await page.cdp('Page.navigate', { url: `http://127.0.0.1:${b.app.bound().port}/?mute` })
  // An already loaded document can still be waiting for presence. Only the end of this run should be lost.
  await page.until('document.documentElement.dataset.edition && window.syncStream?.readyState === EventSource.OPEN')
  await b.ok(`/api/sync/peers/${(await only(b)).id}/now`, { method: 'POST' })
  await page.until('window.lost')
  await page.until('screens.includes(true) && screens[screens.length - 1] === false')
})

test('the two pages on phones 375 wide: a code at once, the other found by itself, and one not open is no error', { skip: !browserPath() }, async t => {
  const discoveryPort = await openPort()
  const a = await phone(t, { discoveryPort })
  const b = await phone(t, { discoveryPort, extra: { discoveryTargets: ['127.0.0.1'] } })
  await fill(a)
  await a.ok('/api/sync/device', { method: 'PUT', body: { name: 'Tablet' } })
  await b.ok('/api/sync/device', { method: 'PUT', body: { name: 'Phone' } })
  const open = async x => {
    await x.app.store.saveSettings({ privacyNotice: 1 })
    const page = await openPage(`http://127.0.0.1:${x.app.bound().port}/?mute`, { width: 375, height: 800 })
    t.after(() => page.close())
    await page.resize(375, 800)
    await page.click('#open-settings')
    await page.clickWhen("[...document.querySelectorAll('[data-panel=more] button')].find(b=>b.textContent.trim().startsWith('多端同步'))", 10000)
    return { page, press: text => page.clickWhen(`[...document.querySelectorAll('dialog.sync button')].find(b=>b.textContent.startsWith('${text}')&&!b.disabled)`, 10000), says: text => page.until(`document.querySelector('dialog.sync')?.textContent.includes(${JSON.stringify(text)})`, 15000), fits: () => page.evaluate("(()=>{const d=document.querySelector('dialog.sync');return d.scrollWidth<=d.clientWidth&&d.getBoundingClientRect().right<=innerWidth})()") }
  }
  const [one, two] = await Promise.all([open(a), open(b)])
  // Nobody waits yet: said, and the address by hand is there.
  await two.press('连到另一台')
  await two.says('没找到')
  assert.equal(await two.page.evaluate("document.querySelector('dialog.sync details.sync-more').open"), true)
  assert.ok(await two.fits())
  await one.press('让别的设备连过来')
  const code = await one.page.until("document.querySelector('.sync-code')?.textContent", 10000)
  assert.match(code, /^\d{3} \d{3}$/)
  assert.ok(await one.fits())
  await two.press('再找一次')
  await two.says('找到「Tablet」')
  assert.equal(await two.page.evaluate("document.querySelector('dialog.sync details.sync-more').open"), false)
  await two.page.evaluate(`document.querySelector('.sync-pin').value=${JSON.stringify(code)}`)
  await two.press('配对')
  await two.says('刚刚同步过')
  await one.says('刚刚同步过')
  assert.equal((await b.ok('/api/cards')).some(one => one.id === 'k1'), true)
  assert.ok(await one.fits() && await two.fits())
  await a.app.sync.stop()
  await two.press('立即同步')
  await two.says('那台没开着，下次一起开着时再同步')
  assert.equal(await two.page.evaluate("!!document.querySelector('.sync-status.bad')"), false)
})

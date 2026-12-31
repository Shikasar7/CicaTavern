// A plugin's fetch in its background task (server/background-fetch.mjs): only hosts it declared, only public
// addresses, with nobody at the page to ask. Nothing here leaves this computer: names are looked up as the test
// says, and a connection to the public address that was checked is led to a server here (dial).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { networkInterfaces } from 'node:os'
import { brotliCompressSync, deflateSync, gzipSync } from 'node:zlib'
import { backgroundFetch } from '../server/background-fetch.mjs'
import { relayTarget } from '../server/relay.mjs'

const PUBLIC = { address: '93.184.216.34', family: 4 }
const MB = 1024 * 1024
const code = expected => error => {
  assert.equal(error.code, expected, error.message)
  return true
}

/** An HTTP server here; `seen` has what reached it. */
async function serve(t, answer) {
  const seen = []
  const server = createServer(async (req, res) => {
    let body = ''
    for await (const piece of req) body += piece
    seen.push({ method: req.method, url: req.url, headers: req.headers, body })
    answer(req, res, body)
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => {
    server.closeAllConnections?.()
    server.close()
  })
  return { port: server.address().port, seen, server }
}

/** backgroundFetch with every name public, connections led here; `dialled` has the addresses connected to. */
function caller(options = {}) {
  const dialled = []
  const dial = addresses => {
    dialled.push(addresses.map(one => one.address))
    return (_host, opts, done) => (opts.all ? done(null, [{ address: '127.0.0.1', family: 4 }]) : done(null, '127.0.0.1', 4))
  }
  const call = (ask, more = {}) => backgroundFetch(typeof ask === 'string' ? { url: ask } : ask, { hosts: ['api.example.test'], resolve: async () => [PUBLIC], publicResolve: async () => { throw new Error('not asked') }, dial, ...options, ...more })
  return { call, dialled }
}

test('a background call: the plugin\'s method, headers and body, nothing of the app\'s; the answer as text, without cookies', async t => {
  const api = await serve(t, (_req, res) => {
    res.writeHead(201, 'Made', { 'content-type': 'application/json', 'set-cookie': 'session=abc', 'x-api': 'yes' })
    res.end('\uFEFF{"name":"唐三"}')
  })
  const { call, dialled } = caller()
  const url = `http://api.example.test:${api.port}/v1/x?a=1`
  const answer = await call({ url, method: 'post', headers: [['Content-Type', 'application/json'], ['Authorization', 'Bearer sk-x'], ['cookie', 'mine=1'], ['x-agent-tavern', '1'], ['origin', 'null'], ['host', 'other.test']], body: '{"q":"剑"}' })
  assert.deepEqual({ ...answer, headers: null }, { status: 201, statusText: 'Made', url, redirected: false, headers: null, body: '{"name":"唐三"}' })
  assert.deepEqual(answer.headers.filter(([name]) => name === 'x-api'), [['x-api', 'yes']])
  assert.ok(!answer.headers.some(([name]) => name === 'set-cookie'))
  const [got] = api.seen
  assert.deepEqual([got.method, got.url, got.body], ['POST', '/v1/x?a=1', '{"q":"剑"}'])
  assert.equal(got.headers.host, `api.example.test:${api.port}`)
  assert.equal(got.headers.authorization, 'Bearer sk-x')
  assert.equal(got.headers['user-agent'], 'CicaTavern')
  for (const name of ['cookie', 'x-agent-tavern', 'origin']) assert.equal(got.headers[name], undefined, name)
  assert.deepEqual(dialled, [[PUBLIC.address]])

  await call({ url, headers: [['User-Agent', 'mine']] })
  assert.equal(api.seen[1].headers['user-agent'], 'mine')
  assert.equal(api.seen[1].method, 'GET')
})

test('only declared hosts, not an origin the player refused, only http(s): nothing is looked up for the others', async () => {
  const { call } = caller({ resolve: () => assert.fail('looked up') })
  await assert.rejects(call('https://other.example.test/x'), code('undeclared'))
  await assert.rejects(call('https://sub.api.example.test/x'), code('undeclared'))
  await assert.rejects(call('https://api.example.test/x', { hosts: [] }), code('undeclared'), '联网 turned off: no hosts')
  await assert.rejects(call('https://api.example.test/x', { denied: ['https://api.example.test'] }), code('not-allowed'))
  for (const url of ['ftp://api.example.test/x', 'file:///etc/passwd', 'not a url']) await assert.rejects(call(url), code('invalid'), url)
  await assert.rejects(call({ url: 'https://api.example.test/x', method: 'TRACE' }), code('invalid'))
})

const PRIVATE = ['127.0.0.1', '0.0.0.0', '10.1.2.3', '172.16.0.1', '172.31.255.1', '192.168.1.1', '169.254.169.254', '100.64.1.1', '224.0.0.1', '::1', '::', 'fc00::1', 'fd12::1', 'fe80::1', 'ff02::1', '::ffff:192.168.1.1', '64:ff9b::c0a8:101', '64:ff9b::7f00:1', '2002:c0a8:101::1', '2002:7f00:1::']

test('an address on this computer or the local network is refused, written out or behind a name, with a proxy or without', async () => {
  const mine = Object.values(networkInterfaces()).flat().map(one => one.address.split('%')[0])
  for (const ip of [...PRIVATE, ...mine]) {
    const v6 = ip.includes(':')
    const url = new URL(`http://${v6 ? `[${ip}]` : ip}:8000/x`)
    // The proxy is never reached (nothing listens on port 9): refused before.
    for (const proxy of [null, 'http://127.0.0.1:9']) {
      const { call, dialled } = caller({ proxy, hosts: [url.hostname, 'api.example.test'] })
      await assert.rejects(call(url.href), code('private-address'), `${ip} ${proxy}`)
      await assert.rejects(call('https://api.example.test/x', { resolve: async () => [PUBLIC, { address: ip, family: v6 ? 6 : 4 }] }), code('private-address'), `a name with a public address and ${ip}, ${proxy}`)
      assert.deepEqual(dialled, [])
    }
  }
})

test('a public address inside a NAT64 or 6to4 one is public: every host is such a one on an IPv6-only network', async t => {
  const api = await serve(t, (_req, res) => res.end('ok'))
  for (const address of ['64:ff9b::5db8:d822', '2002:5db8:d822::1', '2606:4700::6810:5ca6']) {
    const { call, dialled } = caller({ resolve: async () => [{ address, family: 6 }] })
    assert.equal((await call(`http://api.example.test:${api.port}/`)).body, 'ok', address)
    assert.deepEqual(dialled, [[address]])
  }
})

test('the page\'s relay sees through them too: asked about as an address of the local network', async () => {
  for (const ip of ['64:ff9b::c0a8:101', '2002:c0a8:101::1']) {
    await assert.rejects(relayTarget(`http://[${ip}]:8000/x`), error => error.local === true && !error.unverified, ip)
    assert.equal((await relayTarget(`http://[${ip}]:8000/x`, { local: true })).local, true)
  }
  await assert.rejects(relayTarget('http://[64:ff9b::7f00:1]:8790/x', { local: true }), /CicaTavern 自己/)
  assert.equal((await relayTarget('http://[64:ff9b::5db8:d822]/x')).local, false)
})

test('the name is looked up once: an answer that changes afterwards is never connected to', async t => {
  const api = await serve(t, (_req, res) => res.end('ok'))
  let asked = 0
  const { call, dialled } = caller({ resolve: async () => (asked++ ? [{ address: '192.168.1.1', family: 4 }] : [PUBLIC]) })
  assert.equal((await call(`http://api.example.test:${api.port}/`)).body, 'ok')
  assert.equal(asked, 1)
  assert.deepEqual(dialled, [[PUBLIC.address]])
})

test('behind fake-IP DNS the real address is looked up; none found is refused', async t => {
  const api = await serve(t, (_req, res) => res.end('ok'))
  const resolve = async () => [{ address: '198.18.0.7', family: 4 }]
  const { call, dialled } = caller({ resolve, publicResolve: async host => (assert.equal(host, 'api.example.test'), [PUBLIC]) })
  assert.equal((await call(`http://api.example.test:${api.port}/`)).body, 'ok')
  assert.deepEqual(dialled, [[PUBLIC.address]])
  await assert.rejects(call('https://api.example.test/x', { publicResolve: async () => { throw new Error('down') } }), code('private-address'))
})

test('redirects: within the declared hosts, each checked again; another host\'s comes back as it is', async t => {
  const api = await serve(t, (req, res, body) => {
    const go = (status, location) => res.writeHead(status, { location }).end('moved')
    const at = host => `http://${host}:${api.port}/final`
    if (req.url === '/same') return go(302, '/final')
    if (req.url === '/keep') return go(307, '/final')
    if (req.url === '/second') return go(302, at('second.example.test'))
    if (req.url === '/away') return go(302, at('other.example.test'))
    if (req.url === '/lan') return go(302, at('lan.example.test'))
    if (req.url === '/refused') return go(302, 'http://denied.example.test/final')
    if (req.url === '/loop') return go(302, '/loop')
    res.end(`${req.method} ${body}`)
  })
  const { call, dialled } = caller({
    hosts: ['api.example.test', 'second.example.test', 'lan.example.test', 'denied.example.test'],
    denied: ['http://denied.example.test'],
    resolve: async host => [host === 'lan.example.test' ? { address: '192.168.1.1', family: 4 } : PUBLIC],
  })
  const base = `http://api.example.test:${api.port}`
  const post = pathname => call({ url: base + pathname, method: 'POST', headers: [['authorization', 'Bearer sk-x'], ['x-kept', '1']], body: 'a=1' })

  const same = await post('/same')
  assert.deepEqual([same.status, same.body, same.url, same.redirected], [200, 'GET ', `${base}/final`, true])
  assert.equal(api.seen.at(-1).headers.authorization, 'Bearer sk-x', 'the same host')
  assert.equal((await post('/keep')).body, 'POST a=1')

  const second = await post('/second')
  assert.deepEqual([second.status, second.url], [200, `http://second.example.test:${api.port}/final`])
  assert.equal(api.seen.at(-1).headers.authorization, undefined, 'another host: the key does not go with it')
  assert.equal(api.seen.at(-1).headers['x-kept'], '1')

  const away = await call(`${base}/away`)
  assert.deepEqual([away.status, away.body, away.url, away.redirected], [302, 'moved', `${base}/away`, false])
  assert.deepEqual(away.headers.find(([name]) => name === 'location'), ['location', `http://other.example.test:${api.port}/final`])

  const before = dialled.length
  await assert.rejects(call(`${base}/lan`), code('private-address'))
  await assert.rejects(call(`${base}/refused`), code('not-allowed'))
  assert.equal(dialled.length, before + 2, 'only the first hop of each')

  const loop = await call(`${base}/loop`)
  assert.equal(loop.status, 302)
  assert.equal(api.seen.filter(one => one.url === '/loop').length, 6)
})

test('through a proxy the name goes to the proxy, http and https; one only the proxy knows too', async t => {
  const proxy = await serve(t, (_req, res) => res.end('through'))
  const tunnels = []
  proxy.server.on('connect', (req, socket) => {
    tunnels.push(req.url)
    socket.end('HTTP/1.1 502 Bad Gateway\r\n\r\n')
  })
  const { call, dialled } = caller({ proxy: `http://127.0.0.1:${proxy.port}` })
  assert.equal((await call('http://api.example.test/a')).body, 'through')
  assert.equal(proxy.seen[0].url, 'http://api.example.test/a')
  await assert.rejects(call('https://api.example.test/a'), code('network'))
  assert.deepEqual(tunnels, ['api.example.test:443'])

  const unknown = async () => { throw Object.assign(new Error('getaddrinfo ENOTFOUND'), { code: 'ENOTFOUND' }) }
  assert.equal((await call('http://api.example.test/b', { resolve: unknown })).body, 'through')
  assert.equal((await call('http://api.example.test/c', { resolve: async () => [{ address: '198.18.0.7', family: 4 }] })).body, 'through', 'a fake-IP answer')
  // A fake-IP address written out is no name for the proxy to look up.
  for (const host of ['198.18.0.7', '[64:ff9b::c612:7]']) await assert.rejects(call(`http://${host}/`, { hosts: [host] }), code('private-address'), host)
  assert.equal(proxy.seen.length, 3)
  assert.deepEqual(dialled, [], 'never connected to directly')
})

test('4 MB of answer, counted after unpacking; what the server compressed is undone', async t => {
  const full = Buffer.alloc(4 * MB, 'a')
  const over = Buffer.alloc(4 * MB + 1, 'a')
  const packed = { gzip: gzipSync, deflate: deflateSync, br: brotliCompressSync }
  const api = await serve(t, (req, res) => {
    const [, how, size] = req.url.split('/')
    const bytes = size === 'over' ? over : size === 'full' ? full : Buffer.from('唐三')
    if (how === 'plain') return res.end(bytes)
    res.writeHead(size === 'none' ? 204 : 200, { 'content-encoding': how })
    res.end(size === 'none' ? undefined : packed[how]?.(bytes) ?? bytes)
  })
  const { call } = caller()
  const at = pathname => call(`http://api.example.test:${api.port}/${pathname}`)
  for (const how of ['plain', ...Object.keys(packed)]) {
    assert.equal((await at(`${how}/small`)).body, '唐三', how)
    assert.equal((await at(`${how}/full`)).body.length, 4 * MB, how)
    await assert.rejects(at(`${how}/over`), code('too-large'), how)
  }
  const none = await at('gzip/none')
  assert.deepEqual([none.status, none.body], [204, ''])
  assert.equal((await call({ url: `http://api.example.test:${api.port}/gzip/small`, method: 'HEAD' })).body, '')
  await assert.rejects(at('compress/small'), code('network'))
})

test('stopped, or out of time, in any stage: looking up, connecting, reading; the connection is closed', async t => {
  let closed = 0
  const api = await serve(t, (req, res) => {
    res.on('close', () => closed++)
    if (req.url === '/read') res.write('half')
  })
  const stages = {
    'looking up': [{ resolve: () => new Promise(() => {}) }, '/'],
    connecting: [{}, '/silent'],
    reading: [{}, '/read'],
  }
  for (const [stage, [options, pathname]] of Object.entries(stages)) {
    const { call } = caller(options)
    const url = `http://api.example.test:${api.port}${pathname}`
    await assert.rejects(call(url, { timeoutMs: 150 }), code('timeout'), stage)
    const controller = new AbortController()
    setTimeout(() => controller.abort(), 150)
    await assert.rejects(call(url, { signal: controller.signal }), code('stopped'), stage)
  }
  for (let i = 0; i < 100 && closed < 4; i++) await new Promise(resolve => setTimeout(resolve, 20))
  assert.equal(closed, 4)
  await assert.rejects(caller().call(`http://api.example.test:${api.port}/`, { signal: AbortSignal.abort() }), code('stopped'))
  assert.equal(api.seen.length, 4, 'stopped before it began: not sent')
})

test('a host that cannot be reached, or breaks off, says why; half an answer is never given', async t => {
  const api = await serve(t, (_req, res) => {
    res.writeHead(200, { 'content-length': '100' })
    res.write('half')
    setTimeout(() => res.destroy(), 20)
  })
  const { call } = caller()
  await assert.rejects(call(`http://api.example.test:${api.port}/`), code('network'))
  const gone = async () => { throw Object.assign(new Error('getaddrinfo ENOTFOUND api.example.test'), { code: 'ENOTFOUND' }) }
  await assert.rejects(call('https://api.example.test/', { resolve: gone }), error => error.code === 'network' && error.message === '后台任务连接 api.example.test 没有连上：getaddrinfo ENOTFOUND api.example.test')
  // Port 9: nothing listens there.
  await assert.rejects(call('http://api.example.test:9/'), error => error.code === 'network' && /ECONNREFUSED/.test(error.message))
})

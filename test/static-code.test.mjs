import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { readdir, readFile } from 'node:fs/promises'
import { instance } from './sync-helpers.mjs'
import { sendStaticCode } from '../server/static-code.mjs'

test('static JS and CSS revalidate by content; HTML and JSON are not code', async t => {
  const { base } = await instance(t)
  for (const [route,file] of [['/app.js','app.js'], ['/style.css','style.css'], ['/script.js','st-script.js']]) {
    const get = (encoding, more = {}) => fetch(base+route,{ headers:{ 'accept-encoding':encoding, ...more } })
    const plain = await get('gzip;q=0, *;q=1')
    const expected = await readFile(new URL('../web/'+file,import.meta.url),'utf8')
    assert.equal(plain.headers.get('content-encoding'), null)
    assert.equal(plain.headers.get('cache-control'),'no-cache')
    assert.equal(plain.headers.get('vary'),'Accept-Encoding')
    assert.ok(await plain.text() === expected)
    const local = await get('gzip, deflate')
    assert.equal(local.headers.get('content-encoding'),null)
    await local.arrayBuffer()
    const tag = plain.headers.get('etag')
    assert.ok(tag)
    const gz = await get('br, GZip; q=1, identity;q=0',{'if-none-match':tag})
    assert.equal(gz.status,200)
    assert.equal(gz.headers.get('content-encoding'),'gzip')
    assert.ok(Number(gz.headers.get('content-length')) < Buffer.byteLength(expected))
    assert.ok(await gz.text() === expected)
    const gzipTag = gz.headers.get('etag')
    assert.notEqual(gzipTag,tag)
    for (const [encoding,etag] of [['identity',tag],['gzip, identity;q=0',gzipTag]]) {
      const again = await get(encoding,{'if-none-match':'"old", ' + etag.replace(/^W\//,'')})
      assert.equal(again.status,304)
      assert.equal(again.headers.get('etag'),etag)
      assert.equal(again.headers.get('vary'),'Accept-Encoding')
      assert.equal(again.headers.get('access-control-allow-origin'),route === '/script.js' ? '*' : null)
      assert.equal(await again.text(),'')
    }
  }
  for (const route of ['/','/api/chats']) {
    const res = await fetch(base+route,{ headers:{'accept-encoding':'gzip','if-none-match':'*'} })
    assert.equal(res.status,200)
    assert.equal(res.headers.get('etag'),null)
    assert.equal(res.headers.get('content-encoding'),null)
    await res.text()
  }
})

test('the page is read by old WebViews (Chrome 80): no ??=, ||= or &&= in its files, where one would keep the whole app from starting', async () => {
  const web = new URL('../web/', import.meta.url)
  const files = (await readdir(web, { recursive: true })).filter(name => name.endsWith('.js'))
  assert.ok(files.length > 100)
  for (const name of files) {
    const code = (await readFile(new URL(name.replace(/\\/g, '/'), web), 'utf8')).replace(/^\s*(\/\/|\*|\/\*).*$/gm, '')
    assert.equal(/.{0,40}(\?\?|\|\||&&)=[^=].{0,20}/.exec(code)?.[0], undefined, name)
  }
})

test('a replacement at the same URL with the same size is sent, not revalidated as old', async t => {
  let data = Buffer.from('const build = 1;')
  const server = createServer((req,res) => sendStaticCode(req,res,data,'text/javascript'))
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve))
  t.after(() => {server.closeAllConnections();server.close()})
  const url = 'http://127.0.0.1:'+server.address().port+'/replace.js'
  const first = await fetch(url)
  assert.equal(first.headers.get('content-encoding'),null)
  await first.text()
  data = Buffer.from('const build = 2;')
  const res = await fetch(url,{headers:{'if-none-match':first.headers.get('etag')}})
  assert.equal(res.status,200)
  assert.notEqual(res.headers.get('etag'),first.headers.get('etag'))
  assert.equal(await res.text(),data.toString())
})

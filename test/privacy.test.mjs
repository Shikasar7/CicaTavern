// 隐私与网络: the public builds make no connection nobody configured (web font,
// update check) before the notice is confirmed, and each one has a switch.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import http from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { featuresOf } from '../server/edition.mjs'
import { createApp } from '../server/http.mjs'

async function fakeFeed(t) {
  const hits = { latest: 0 }
  const server = http.createServer((req, res) => {
    hits.latest++
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ tag_name: 'v9.9.9', body: '', assets: [] }))
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  return { feed: `http://127.0.0.1:${server.address().port}/repos/Shikasar7/CicaTavern`, hits }
}

async function tavern(t, edition, feed) {
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'tavern-privacy-'))
  const root = await mkdtemp(path.join(tmpdir(), 'tavern-privacy-app-'))
  const app = createApp({ dataRoot, proxy: 'off', edition, update: { root, feed } })
  const server = await app.listen({ port: 0 })
  t.after(async () => {
    app.network.stop()
    server.closeAllConnections?.()
    server.close()
    await rm(dataRoot, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
    await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  })
  const base = `http://127.0.0.1:${server.address().port}`
  const page = async () => (await fetch(`${base}/`)).text()
  const call = async (pathname, { method = 'GET', body } = {}) => {
    const res = await fetch(`${base}${pathname}`, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: body ? JSON.stringify(body) : undefined })
    return res.json()
  }
  return { app, page, call, base }
}

test('the public builds ask first; this machine\'s own install does not', () => {
  assert.deepEqual(['personal', 'release', 'android'].map(e => featuresOf(e).privacyNotice), [false, true, true])
})

test('release, first start: no update check until the notice is confirmed; the body font is always this device\'s own', async t => {
  const { feed, hits } = await fakeFeed(t)
  const { page, call } = await tavern(t, 'release', feed)
  const status = await call('/api/status')
  assert.equal(status.privacyNoticeVersion, 1)
  assert.equal(typeof status.launcher, 'boolean')
  assert.equal((await call('/api/settings')).privacyNotice, 0)
  assert.doesNotMatch(await page(), /fonts\.(googleapis|gstatic)\.com/)
  assert.match(await page(), /href="\/fonts\/notoserifsc\.css"/)
  await call('/api/update?auto=1')
  assert.equal(hits.latest, 0, 'the daily check waits for the notice')

  await call('/api/settings', { method: 'PUT', body: { privacyNotice: 1, cdnLibraries: true } })
  assert.doesNotMatch(await page(), /fonts\.(googleapis|gstatic)\.com/, 'Google Fonts is not asked once the notice is seen either')
  await call('/api/update?auto=1')
  assert.equal(hits.latest, 1)

  // 网络字体 is gone: a settings file that still has it loses it at the next save.
  const saved = await call('/api/settings', { method: 'PUT', body: { webFonts: false, cdnLibraries: false } })
  assert.deepEqual([saved.webFonts, saved.cdnLibraries, saved.privacyNotice], [undefined, false, 1])
})

test('the body font: its stylesheet and files are served, each character in one file only', async t => {
  const { call, base } = await tavern(t, 'personal')
  const css = await (await fetch(`${base}/fonts/notoserifsc.css`)).text()
  const files = [...css.matchAll(/url\((\/fonts\/notoserifsc-\d\.woff2)\)/g)].map(match => match[1])
  assert.deepEqual(files, ['/fonts/notoserifsc-1.woff2', '/fonts/notoserifsc-2.woff2', '/fonts/notoserifsc-3.woff2'])
  for (const file of files) {
    const res = await fetch(`${base}${file}`)
    assert.equal(res.headers.get('content-type'), 'font/woff2')
    assert.equal(Buffer.from(await res.arrayBuffer()).subarray(0, 4).toString('latin1'), 'wOF2')
  }
  // Overlapping ranges would make the browser fetch a file it has no need of.
  const seen = new Set()
  const codes = text => text.split(',').flatMap(part => {
    const [from, to = from] = part.trim().replace(/^U\+/, '').split('-').map(hex => parseInt(hex, 16))
    return Array.from({ length: to - from + 1 }, (_, i) => from + i)
  })
  const ranges = [...css.matchAll(/unicode-range: ([^;]+);/g)].map(match => codes(match[1]))
  for (const range of ranges) for (const code of range) {
    assert.ok(!seen.has(code), `U+${code.toString(16)} in two files`)
    seen.add(code)
  }
  for (const char of '的，。“”你好A') assert.ok(ranges[0].includes(char.codePointAt(0)), `${char} in the first file`)
  assert.ok(ranges[2].includes('東'.codePointAt(0)), 'a traditional character in the third')
  assert.ok(await call('/api/settings'))
})

test('检查更新 is the user asking: it works before the notice too', async t => {
  const { feed, hits } = await fakeFeed(t)
  const { call } = await tavern(t, 'release', feed)
  await call('/api/update/check', { method: 'POST', body: {} })
  assert.equal(hits.latest, 1)
})

test('personal install: the font is the same local one; settings keep their defaults', async t => {
  const { page, call } = await tavern(t, 'personal')
  assert.match(await page(), /href="\/fonts\/notoserifsc\.css"/)
  assert.doesNotMatch(await page(), /fonts\.(googleapis|gstatic)\.com/)
  const settings = await call('/api/settings')
  assert.deepEqual([settings.webFonts, settings.cdnLibraries], [undefined, true])
  const saved = await call('/api/settings', { method: 'PUT', body: { cdnLibraries: 'no', privacyNotice: 'x' } })
  assert.deepEqual([saved.cdnLibraries, saved.privacyNotice], [true, 0], 'only false turns a switch off')
})

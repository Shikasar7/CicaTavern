// The 发布 page's way to the 创作者工具包 (plans/35 第二节「应用里的入口」): a block on top with 开发教程 and 让你的
// agent 来做 (GitHub's links, cnb.cool's in small type), a link in 我的发布's 发布作品; and nothing at all while the kit
// has no place, so a release made before the repository exists carries no link to nothing.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { CREATOR_KIT, creatorKitLinks } from '../server/workshop/format.mjs'
import { browserPath, openPage } from './browser-page.mjs'

test('the kit links: none while its place is empty; GitHub, and cnb.cool when named; nothing odd taken', () => {
  // The built-in place: the public repository (2026-12-07) and its mirror.
  assert.deepEqual(CREATOR_KIT, { github: 'CicaTavern-Workshop/creator-kit', mirror: 'cicatavern/workshop/creator-kit' })
  assert.equal(creatorKitLinks(CREATOR_KIT).tutorial, 'https://github.com/CicaTavern-Workshop/creator-kit')
  assert.equal(creatorKitLinks({ github: '', mirror: '' }), null, 'no place: no links')
  assert.equal(creatorKitLinks({ github: '', mirror: 'a/b' }), null)
  assert.equal(creatorKitLinks({ github: 'https://evil.example/x' }), null)
  const links = creatorKitLinks({ github: 'CicaTavern-Workshop/creator-kit', mirror: 'cicatavern/workshop/creator-kit' })
  assert.equal(links.tutorial, 'https://github.com/CicaTavern-Workshop/creator-kit')
  assert.match(links.agent, /^https:\/\/github\.com\/CicaTavern-Workshop\/creator-kit\/blob\/main\/tutorial\/11-/)
  assert.equal(decodeURI(links.agent).split('/').pop(), '11-让你的 agent 来做.md')
  assert.equal(links.mirror.tutorial, 'https://cnb.cool/cicatavern/workshop/creator-kit')
  assert.match(links.mirror.agent, /^https:\/\/cnb\.cool\/cicatavern\/workshop\/creator-kit\/-\/blob\/main\/tutorial\/11-/)
  assert.equal(creatorKitLinks({ github: 'a/b' }).mirror, null)
})

// Logged in (发布 asks for it), against a backend on this machine that has nothing to say.
async function app(t, creatorKit) {
  const server = http.createServer((req, res) => {
    const p = new URL(req.url, 'http://x').pathname
    const json = value => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(value)) }
    if (p === '/v1/me') return json({ identity: { uid: 'u1', handle: 'me', name: '雨夜写卡人', avatar: null, role: 'user', since: '2026-12-05', about: '' }, notices: 0 })
    if (p === '/v1/submissions') return json({ submissions: [] })
    if (p === '/v1/notices') return json({ notices: [] })
    if (p === '/v1/me/creator') return json({ level: null, score: 0, next: null, title: null, titles: [], achievements: [], discord: {} })
    res.writeHead(404, { 'content-type': 'application/json' })
    res.end('{"error":"not-found"}')
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => { server.closeAllConnections?.(); server.close() })
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'tavern-kit-'))
  await mkdir(path.join(dataRoot, 'workshop'), { recursive: true })
  await writeFile(path.join(dataRoot, 'workshop', 'session.json'), JSON.stringify({ token: 't', identity: { uid: 'u1', handle: 'me', name: '雨夜写卡人', role: 'user', since: '2026-12-05' } }))
  const made = createApp({ dataRoot, proxy: 'off', edition: 'release', workshop: { sources: [], backend: [`http://127.0.0.1:${server.address().port}/v1`], ...(creatorKit === undefined ? {} : { creatorKit }) } })
  const listening = await made.listen({ port: 0 })
  t.after(async () => {
    made.network.stop()
    listening.closeAllConnections?.()
    listening.close()
    await rm(dataRoot, { recursive: true, force: true, maxRetries: 5 })
  })
  const root = `http://127.0.0.1:${listening.address().port}`
  const call = (pathname, method = 'GET') => fetch(`${root}${pathname}`, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: method === 'POST' ? '{}' : undefined })
  await made.store.saveSettings({ privacyNotice: 1 })
  await call('/api/workshop/agree', 'POST')
  return { root, call }
}

async function publishPage(t, root, size) {
  const page = await openPage(`${root}/?mute`, size)
  t.after(() => page.close())
  const until = async (expression, ms = 45000) => { // GitHub's builders are slow
    const end = Date.now() + ms
    for (;;) {
      const value = await page.evaluate(expression).catch(() => null)
      if (value) return value
      if (Date.now() > end) throw new Error(`timed out: ${expression}`)
      await new Promise(resolve => setTimeout(resolve, 150))
    }
  }
  await new Promise(resolve => setTimeout(resolve, 2000))
  await page.evaluate("document.querySelectorAll('dialog[open]').forEach(d => d.close()); document.getElementById('workshop-open').click()")
  await until("document.querySelector('.workshop-dialog .ws-tabs [data-tab=mine]')")
  return { page, until }
}

test('no place for the kit: the 发布 page and 我的发布 show no way to it (in a browser)', { skip: !browserPath() && 'no Chrome or Edge here' }, async t => {
  const { root, call } = await app(t, { github: '', mirror: '' })
  assert.equal((await (await call('/api/workshop')).json()).creatorKit, null)
  const { page, until } = await publishPage(t, root, { width: 1200, height: 900 })
  await page.evaluate("document.querySelector('.workshop-dialog .ws-tabs [data-tab=mine]').click()")
  await until("document.querySelector('.workshop-dialog .ws-publish-cta')")
  assert.equal(await page.evaluate("document.querySelector('.workshop-dialog .ws-kit-link')"), null)
  await page.evaluate("document.querySelector('.workshop-dialog .ws-publish-cta .btn').click()")
  await until("document.querySelector('.workshop-dialog .ws-publish-pick')")
  assert.equal(await page.evaluate("document.querySelector('.workshop-dialog .ws-kit')"), null)
})

test('the kit has a place: 开发教程 and 让你的 agent 来做 on top of the 发布 page, the mirror in small type, a link in 我的发布; on a phone too (in a browser)', { skip: !browserPath() && 'no Chrome or Edge here' }, async t => {
  // The address built in (format.mjs CREATOR_KIT): what a release shows.
  const { root } = await app(t)
  for (const size of [{ width: 1200, height: 900 }, { width: 390, height: 844 }]) {
    const { page, until } = await publishPage(t, root, size)
    await page.evaluate("document.querySelector('.workshop-dialog .ws-tabs [data-tab=mine]').click()")
    await until("document.querySelector('.workshop-dialog .ws-kit-link a')")
    assert.equal(await page.evaluate("document.querySelector('.workshop-dialog .ws-kit-link a').href"), 'https://github.com/CicaTavern-Workshop/creator-kit')
    await page.evaluate("document.querySelector('.workshop-dialog .ws-publish-cta .btn').click()")
    await until("document.querySelector('.workshop-dialog .ws-publish-pick .ws-kit')")
    // The block comes first on the page, under its title.
    assert.equal(await page.evaluate("document.querySelector('.workshop-dialog .ws-page-title').nextElementSibling.classList.contains('ws-kit')"), true)
    const buttons = await page.evaluate("[...document.querySelectorAll('.workshop-dialog .ws-kit-actions a')].map(a => [a.textContent, a.href, a.target, a.rel])")
    assert.deepEqual(buttons.map(b => b[0]), ['开发教程', '让你的 agent 来做'])
    assert.equal(buttons[0][1], 'https://github.com/CicaTavern-Workshop/creator-kit')
    assert.match(decodeURI(buttons[1][1]), /^https:\/\/github\.com\/CicaTavern-Workshop\/creator-kit\/blob\/main\/tutorial\/11-让你的 agent 来做\.md$/)
    assert.ok(buttons.every(b => b[2] === '_blank' && /noopener/.test(b[3])))
    const mirror = await page.evaluate("[...document.querySelectorAll('.workshop-dialog .ws-kit-mirror a')].map(a => a.href)")
    assert.equal(mirror.length, 2)
    assert.ok(mirror.every(href => href.startsWith('https://cnb.cool/cicatavern/workshop/creator-kit')))
    // Both buttons on the screen, side by side on a phone, nothing wider than the window.
    const box = await page.evaluate("(() => { const r = [...document.querySelectorAll('.workshop-dialog .ws-kit-actions a')].map(a => a.getBoundingClientRect()); return { top: r.map(x => Math.round(x.top)), right: Math.max(...r.map(x => x.right)), width: innerWidth } })()")
    assert.ok(box.right <= box.width, JSON.stringify(box))
    if (size.width < 600) assert.equal(box.top[0], box.top[1], 'side by side on a phone')

  }
})

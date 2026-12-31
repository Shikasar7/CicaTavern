// After a card file is imported whose pictures are on its author's site (one PNG, asset_manifest_url): the page asks once
// whether to get them now. Nothing is asked of the site before the player says yes; a plain card and a card pack are not
// asked about. In a real browser (skipped where there is no Chrome or Edge), the asset routes answered by the test.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { browserPath, openPage } from './browser-page.mjs'

const manifestUrl = 'https://assets.example/story/manifest.json'
const cardFile = (name, cicatavern) => JSON.stringify({ spec: 'chara_card_v2', spec_version: '2.0', data: { name, first_mes: '开始。', ...(cicatavern ? { extensions: { cicatavern } } : {}) } })
const withVideo = { asset_manifest_url: manifestUrl, asset_bindings: { version: 1, cgs: [{ name: '雪夜', pictures: ['a.webp', 'a.mp4'] }] } }

test('importing one card file asks once about its pictures, and reaches the site only on a yes', { skip: !browserPath() }, async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'cica-offer-'))
  const app = createApp({ dataRoot: root, proxy: 'off', edition: 'release' })
  const server = await app.listen({ port: 0 })
  t.after(async () => { app.network.stop(); server.closeAllConnections?.(); server.close(); await rm(root, { recursive: true, force: true }) })
  await app.store.saveSettings({ privacyNotice: 1 })
  const page = await openPage(`http://127.0.0.1:${server.address().port}/?mute`)
  t.after(() => page.close())
  await page.until("document.querySelector('#import-input')")
  await page.evaluate(`(() => {
    const real = window.fetch.bind(window)
    window.posts = []
    window.fetch = (url, options) => {
      if (/\\/asset-pack$/.test(String(url)) && options?.method === 'POST') {
        const body = JSON.parse(options.body)
        window.posts.push(body)
        const found = () => Response.json({ version: '1', count: 3, hosts: ['assets.example'], bytes: 2097152, missing: 3, requests: 1, revision: 'r1', changed: true })
        if (body.checkUrl) return window.slow ? new Promise(done => { window.answer = () => done(found()) }) : Promise.resolve(found())
      }
      if (/\\/asset-pack\\/progress$/.test(String(url)) && window.slow) {
        return Promise.resolve(Response.json({ phase: 'reading', received: 40960 }))
      }
      return real(url, options)
    }
    window.bring = (name, text) => {
      const box = document.querySelector('#import-input'), list = new DataTransfer()
      list.items.add(new File([text], name, { type: 'application/json' }))
      box.files = list.files
      box.dispatchEvent(new Event('change', { bubbles: true }))
    }
  })()`)
  const bring = (name, extra) => page.evaluate(`bring(${JSON.stringify(name + '.json')}, ${JSON.stringify(cardFile(name, extra))})`)
  const box = "document.querySelector('dialog.ws-assets-dialog[open]')"
  // A notification can follow the top dialog. Its dismiss button is not one of the download choices.
  const choices = `[...${box}.querySelectorAll('footer button')]`
  const labels = () => page.evaluate(`${choices}.map(b => b.textContent)`)
  const press = label => page.evaluate(`${choices}.find(b => b.textContent === ${JSON.stringify(label)}).click()`)
  const imported = name => page.until(`fetch('/api/cards').then(r => r.json()).then(all => all.some(c => c.name === ${JSON.stringify(name)}))`)

  // A plain card: no question.
  await bring('普通卡')
  await imported('普通卡')
  await page.evaluate('new Promise(done => setTimeout(done, 1200))')
  assert.equal(await page.evaluate(`Boolean(${box})`), false)

  // Later: the site was never reached.
  await bring('雪夜客栈', withVideo)
  await page.until(box)
  assert.deepEqual(await labels(), ['以后再说', '含动态 CG', '下载静图'])
  await page.evaluate(`${box}.querySelector('#toast .toast-close')?.click()`)
  assert.deepEqual(await labels(), ['以后再说', '含动态 CG', '下载静图'])
  assert.deepEqual(await page.evaluate('posts'), [])
  assert.match(await page.evaluate(`${box}.textContent`), /assets\.example/)
  await press('以后再说')
  await page.until(`!${box}`)
  assert.deepEqual(await page.evaluate('posts'), [])

  // A yes with the videos: the list is checked at once, then the size is agreed to as before.
  await bring('第二家', withVideo)
  await page.until(box)
  await press('含动态 CG')
  await page.until(`${box}?.textContent.includes('2.0 MiB')`)
  assert.match(await page.evaluate(`${box}.textContent`), /3 份.*只要下 1 个文件/s, 'how many downloads it really is')
  assert.deepEqual(await page.evaluate('posts'), [{ checkUrl: manifestUrl, video: true }])
  assert.deepEqual(await labels(), ['取消', '后台下载'])
  await press('取消')
  await page.until(`!${box}`)

  // A slow site: the page says what it waits for, and giving up leaves nothing behind when the answer comes after all.
  await page.evaluate('window.slow = true')
  await bring('慢的', withVideo)
  await page.until(box)
  await press('下载静图')
  await page.until(`${box}?.textContent.includes('正在连接 assets.example')`)
  await page.until(`${box}?.textContent.includes('已读 40 KB')`)
  assert.deepEqual(await labels(), ['取消'])
  await press('取消')
  await page.until(`!${box}`)
  await page.evaluate('answer(); window.slow = false; new Promise(done => setTimeout(done, 700))')
  assert.equal(await page.evaluate(`Boolean(${box})`), false)

  // No video in it: one kind to download.
  await bring('只有静图', { asset_manifest_url: manifestUrl })
  await page.until(box)
  assert.deepEqual(await labels(), ['以后再说', '下载'])
})

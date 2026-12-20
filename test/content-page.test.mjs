import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { tmpdir } from 'node:os'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { normalizeCard } from '../server/cards.mjs'
import { createApp } from '../server/http.mjs'
import { browserPath, openPage } from './browser-page.mjs'
import { png } from './content-fixture.mjs'
import { localFeed, prepare } from './content-feed.mjs'

test('a real memory editor stays on the current snapshot, applies at launch and restores defaults', { skip: !browserPath(), timeout: 120000 }, async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 'content-page-'))
  const feed = await localFeed('3.2.1-win-x64-local')
  const dataRoot = path.join(dir, 'data')
  const config = feed.config(path.join(dir, 'patch'))
  let app, server, page, base, chat
  async function close() {
    await page?.close()
    page = null
    if (!server) return
    app.network.stop()
    server.closeAllConnections()
    await new Promise(resolve => server.close(resolve))
    await app.closeContent()
    server = null
  }
  t.after(async () => {
    await close()
    await feed.close()
    await rm(dir, { recursive: true, force: true, maxRetries: 5 })
  })
  const headers = { 'content-type': 'application/json', 'x-agent-tavern': '1' }
  const status = async () => (await (await fetch(base + '/api/content-update')).json()).status
  async function start() {
    app = createApp({ dataRoot, edition: 'release', proxy: 'off', update: { feed: feed.origin }, contentUpdates: config })
    server = await app.listen({ port: 0 })
    base = 'http://127.0.0.1:' + server.address().port
    if (!chat) {
      await app.store.saveSettings({ privacyNotice: 1 })
      const card = normalizeCard({ spec: 'chara_card_v2', data: { name: '间距演练', first_mes: '第一页' } })
      await app.store.saveCard(card)
      chat = await (await fetch(base + '/api/chats', { method: 'POST', headers, body: JSON.stringify({ cardId: card.id }) })).json()
    }
    page = await openPage(base + '/?mute', { width: 390, height: 844, network: true })
    await page.resize(390, 844)
    await page.until("document.querySelector('#transcript').textContent.includes('第一页')")
    await page.until("document.querySelector('[data-fix=check]:enabled')")
  }
  async function settings() {
    await page.click('#open-settings')
    await page.clickWhen("[...document.querySelectorAll('#settings-dialog .menu-entry')].find(b => b.querySelector('.menu-entry-title').textContent === '更新')")
    await page.until("document.querySelector('#small-fixes').offsetHeight && getComputedStyle(document.querySelector('#settings-dialog')).transform === 'none' && getComputedStyle(document.querySelector('[data-section=update]')).opacity === '1'")
    await page.evaluate("document.querySelector('#small-fixes').scrollIntoView({block:'center'})")
  }
  async function editor(expected, label) {
    await page.click('#memory-book')
    await page.until("document.querySelector('#memory-dialog').open")
    await page.click('#memory-add')
    await page.click('.memory-story summary')
    await page.until("document.querySelector('.memory-story[open] input').offsetHeight > 0 && getComputedStyle(document.querySelector('#memory-dialog')).transform === 'none'")
    await page.evaluate("document.querySelector('#memory-form .memory-list').scrollTop = document.querySelector('#memory-form .memory-list').scrollHeight")
    const gap = () => page.evaluate("getComputedStyle(document.querySelector('.memory-story-grid')).rowGap")
    assert.equal(await gap(), expected + 'px')
    assert.ok(await page.evaluate("document.querySelector('#memory-dialog').getBoundingClientRect().right <= innerWidth"))
    if (process.env.SCREENSHOTS) await writeFile(path.join(process.env.SCREENSHOTS, label + '.png'), await page.screenshot())
    await page.resize(1280, 900)
    assert.equal(await gap(), '10px')
    await page.resize(390, 844)
    assert.equal(await gap(), expected + 'px')
  }

  const pack = prepare([
    { key: 'layout/memory.story.rowGapPx', value: 12 },
    { key: 'images/help.patch.preview', value: png().toString('base64') },
    { key: 'text/zh-Hans/help.patch.nextBoot', value: '完整退出后下次启动生效。' },
  ])
  feed.publish(pack, 1, '调整手机剧情标注的行距')
  await start()
  await page.until("document.querySelector('[data-fix=pause]')")
  assert.equal((await status()).pending, 1)
  await editor(8, 'before')
  await close()
  await start()
  assert.equal((await status()).revision, 1)
  assert.equal((await status()).trial, false)
  await editor(12, 'after')
  await page.evaluate("document.querySelector('#memory-dialog').close()")
  await page.evaluate("document.querySelector('#input').value = '还没发出的草稿'")
  await settings()
  assert.equal(await page.evaluate("document.querySelector('#small-fixes img').naturalWidth"), 1)
  await page.click('[data-fix=auto]')
  await page.until("document.querySelector('[data-fix=auto]:enabled:not(:checked)')")
  assert.equal((await status()).auto, false)
  await page.click('[data-fix=auto]')
  await page.until("document.querySelector('[data-fix=auto]:enabled:checked')")
  assert.equal((await status()).auto, true)
  assert.ok(await page.evaluate("document.querySelector('#small-fixes').textContent.includes('完整退出后下次启动生效。')"))
  if (process.env.SCREENSHOTS) await writeFile(path.join(process.env.SCREENSHOTS, 'settings.png'), await page.screenshot())
  feed.revoke(1)
  await page.click('[data-fix=check]')
  await page.until("document.querySelector('#small-fixes').textContent.includes('下次启动回退')")
  assert.equal((await status()).revision, 1)
  assert.equal(await page.evaluate("document.querySelector('#input').value"), '还没发出的草稿')
  await close()
  await start()
  await editor(8, 'restored')
  assert.equal((await status()).revision, 0)
  assert.equal((await app.store.getChat(chat.id)).id, chat.id)
  const rescue = await openPage(base + '/content-recovery')
  try {
    await rescue.click('button')
    await rescue.until("document.querySelector('[role=status]').textContent.includes('已保存')")
    assert.equal((await status()).safe, true)
  } finally {
    await rescue.close()
  }
})

test('the stock app has no patch source; on Android a configured source waits for consent and Wi-Fi', async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 'patch-settings-'))
  const feed = await localFeed('3.2.1-android-arm64-test')
  feed.publish(prepare([{ key: 'layout/memory.story.rowGapPx', value: 14 }]), 1, '小屏行距')
  t.after(async () => {
    await feed.close()
    await rm(dir, { recursive: true, force: true, maxRetries: 5 })
  })
  for (const enabled of [false, true]) {
    const app = createApp({
      edition: 'android', dataRoot: path.join(dir, 'data'), proxy: 'off', update: { feed: feed.origin },
      contentUpdates: enabled ? feed.config(path.join(dir, 'state')) : null,
    })
    const server = await app.listen({ port: 0 })
    try {
      const base = 'http://127.0.0.1:' + server.address().port
      const endpoint = base + '/api/content-update'
      const features = (await (await fetch(base + '/api/status')).json()).features
      const first = await fetch(endpoint)
      if (!enabled) {
        assert.equal(first.status, 404)
        assert.equal(features.contentUpdates, undefined)
        assert.equal((await fetch(base + '/content-recovery')).status, 404)
        continue
      }
      const { snapshot, status } = await first.json()
      assert.equal(status.wifiOnly, true)
      const action = async (name, wifi = false) => {
        const response = await fetch(endpoint, {
          method: 'POST', headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' },
          body: JSON.stringify({ action: name, bootId: snapshot.bootId, wifi }),
        })
        assert.ok(response.ok)
        return response.json()
      }
      await action('ready')
      await action('auto', true)
      assert.deepEqual(feed.requests, [])
      await app.store.saveSettings({ privacyNotice: 1 })
      await app.updater.settings({ autoCheck: false })
      await action('auto', true)
      assert.deepEqual(feed.requests, [])
      await app.updater.settings({ autoCheck: true })
      await action('auto')
      assert.deepEqual(feed.requests, ['/index.json'])
      assert.equal((await action('check')).pending, 1)
    } finally {
      app.network.stop()
      server.closeAllConnections()
      await new Promise(resolve => server.close(resolve))
      await app.closeContent()
    }
  }
})

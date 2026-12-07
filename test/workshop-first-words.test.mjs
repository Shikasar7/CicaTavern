// The first things a player reads (the player's words, 2026-12-07): 开始之前 says in a few short lines what CicaTavern
// connects to, the two switches without addresses in brackets; the workshop's first page has no switch for the install
// count (it is on; 设置 → 创意工坊 turns it off), says 15+ in the one way, and agreeing leaves the count on.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { newKeyPair, OFFICIAL } from '../server/workshop/format.mjs'
import { browserPath, openPage } from './browser-page.mjs'

test('开始之前 in short lines; the workshop\'s first page without the install-count switch, agreeing keeps it on (in a browser)', { skip: !browserPath() && 'no Chrome or Edge here' }, async t => {
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'tavern-first-words-'))
  // A source nobody answers for: the first page is all this needs.
  const app = createApp({ dataRoot, proxy: 'off', edition: 'release', workshop: { sources: [{ ...OFFICIAL, keys: [newKeyPair().publicKey], addresses: [{ name: 'a', base: 'http://127.0.0.1:9' }] }], backend: ['http://127.0.0.1:9/v1'] } })
  const listening = await app.listen({ port: 0 })
  t.after(async () => {
    app.network.stop()
    listening.closeAllConnections?.()
    listening.close()
    await rm(dataRoot, { recursive: true, force: true, maxRetries: 5 })
  })
  const root = `http://127.0.0.1:${listening.address().port}`
  const page = await openPage(`${root}/?mute`)
  t.after(() => page.close())
  const until = async (expression, ms = 45000) => { // GitHub's builders are slow
    const end = Date.now() + ms
    for (;;) {
      const value = await page.evaluate(expression).catch(() => null)
      if (value) return value
      if (Date.now() > end) throw new Error(`timed out: ${expression}`)
      await new Promise(resolve => setTimeout(resolve, 200))
    }
  }

  // 开始之前.
  await until("document.querySelector('dialog.privacy-notice[open]')")
  const notice = await page.evaluate("({ lines: [...document.querySelectorAll('dialog.privacy-notice .privacy-list li')].map(li => li.textContent), boxes: [...document.querySelectorAll('dialog.privacy-notice label.check-row')].map(l => l.textContent.trim()) })")
  assert.deepEqual(notice.lines, [
    '模型、画图和朗读：只连你自己添加的服务，内容只发给你填的那家。',
    '检查更新：每天最多一次，问 GitHub 或国内镜像 cnb.cool，只发版本号。',
    '酒馆助手脚本库：有些卡片界面要从 jsDelivr 等公共 CDN 加载组件。',
    '创意工坊：打开并同意后才连。登录、评论、投稿会连工坊的服务器。',
    '卡片里的网页内容可能从作者写的网址加载图片或字体。',
    '不收集使用数据，数据只存在你的设备上。',
    '本应用无任何商业推广，模型推荐用各家官方渠道。',
  ])
  assert.deepEqual(notice.boxes, ['每天检查一次更新', '加载酒馆助手脚本库'])
  assert.ok(await page.evaluate("[...document.querySelectorAll('dialog.privacy-notice .hint')].some(p => p.textContent === '以后在 设置 → 更多 →「隐私与网络」里随时能改。')"))
  await page.evaluate("[...document.querySelectorAll('dialog.privacy-notice button')].find(b => b.textContent === '好的，开始用').click()")
  await until("!document.querySelector('dialog.privacy-notice')")

  // The workshop's first page: one switch (15+), its words; agreeing does not turn the install count off.
  await page.evaluate("document.getElementById('workshop-open').click()")
  await until("document.querySelector('.workshop-dialog .ws-intro')")
  const intro = await page.evaluate("({ toggles: [...document.querySelectorAll('.workshop-dialog .ws-intro-settings .ws-toggle')].map(l => l.textContent), net: [...document.querySelectorAll('.workshop-dialog .ws-intro-point')].find(li => li.textContent.startsWith('会连哪里')).querySelector('p').textContent })")
  assert.deepEqual(intro.toggles, ['显示 15+ 内容有部分轻微暴力、恐怖等描写，但不露骨。'])
  assert.equal(intro.net, '同意之后才联网，走你设好的网络代理。浏览和安装不用登录；装好作品后会匿名记一次安装次数。')
  await page.evaluate("[...document.querySelectorAll('.workshop-dialog .ws-intro-actions button')].find(b => b.textContent === '同意，打开工坊').click()")
  const status = await until(`fetch('/api/workshop', { headers: { 'x-agent-tavern': '1' } }).then(r => r.json()).then(s => s.agreed ? s : null)`)
  assert.equal(status.report, true, 'the install count stays on')
})

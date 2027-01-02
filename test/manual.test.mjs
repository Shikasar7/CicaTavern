// 使用指南 in the app (server/manual.mjs, web/manual.js, web/shared/manual.js) and 三步开始 (web/start.js).
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { cp, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createServer } from 'node:http'
import { appHelp } from '../server/help.mjs'
import { translationsOf, withLanguage } from '../server/i18n.mjs'
import { lettersOf, manualChapter, manualContents, manualError, manualSection, searchManual } from '../server/manual.mjs'
import { DISCORD, SETTINGS_PANELS, SETTINGS_PATH, settingsPlace } from '../web/shared/manual.js'
import { settingsMenu } from '../scripts/guide-check.mjs'
import { writeHantGuide } from '../scripts/i18n-zh-hant.mjs'
import { browserPath, openPage } from './browser-page.mjs'
import { instance } from './sync-helpers.mjs'

const root = path.join(import.meta.dirname, '..')

test('contents: every chapter with what is in it; 出了问题 has the questions and the errors', async () => {
  const { parts } = await manualContents()
  const chapters = parts.flatMap(part => part.chapters)
  assert.ok(chapters.every(chapter => chapter.title && chapter.summary && chapter.groups.every(group => group.sections.length)))
  assert.deepEqual(chapters.find(chapter => chapter.id === 'trouble').groups.map(group => group.kind), ['question', 'error'])
  assert.ok(chapters.find(chapter => chapter.id === 'model').groups[0].sections.some(section => section.id === 'provider-add'))
  assert.equal(await manualChapter('no-such'), null)
})

test('a section: its fields, its chapter, and a picture the page can ask for', async () => {
  const added = await manualSection('provider-add')
  assert.equal(added.chapter, 'model')
  assert.equal(added.picture.src, '/guide/img/provider-templates.webp')
  assert.ok(added.fields['在哪'].length && added.body)
  // Its own, or one of a past announcement.
  assert.match((await manualSection('roster-wardrobe')).picture.src, /^\/guide\/img\//)
  assert.match((await manualSection('plugin-overlay')).picture.src, /^\/whatsnew\//)
  assert.equal((await manualSection('err-port-in-use')).chapter, 'trouble')
  assert.equal(await manualSection('no-such'), null)
})

test('search: a word finds the feature, an error pasted whole comes first', async () => {
  const proxy = await searchManual('网络代理')
  assert.equal(proxy.sections[0].id, 'proxy-settings')
  const pasted = await searchManual('连不上 DeepSeek：检查 Base URL、网络和代理设置（请求超时）')
  assert.equal(pasted.quoted, true)
  assert.equal(pasted.sections[0].kind, 'error')
  assert.match(pasted.sections[0].id, /unreachable|timeout/)
  assert.deepEqual(await searchManual('zzzqqq'), { quoted: false, chapters: [], sections: [] })
})

test('every path into the settings the help writes leads to a row that is there', () => {
  const menu = settingsMenu(root)
  assert.deepEqual([...menu.keys()].sort(), [...SETTINGS_PANELS].sort())
  const rows = [...menu].flatMap(([panel, titles]) => titles.map(title => ({ panel, title })))
  const lost = ['features', 'errors', 'faq', 'overview'].flatMap(name =>
    (readFileSync(path.join(root, 'docs', 'help', `${name}.md`), 'utf8').match(new RegExp(SETTINGS_PATH, 'g')) ?? []).filter(found => !settingsPlace(found, rows)))
  assert.deepEqual([...new Set(lost)], [])
  assert.deepEqual(settingsPlace('设置 → 更多 → 多端同步的最上面', rows).row.title, '多端同步')
  assert.deepEqual(settingsPlace('设置 → 模型 → 模型供应商 → 添加', rows).rest, ['添加'])
  // A category by the name it had: notes of that time still lead there.
  assert.equal(settingsPlace('设置 → 配图与朗读 → 朗读', rows).row.panel, '配图与声音')
  assert.match('设置 → 配图与朗读 → 朗读', new RegExp(`^${SETTINGS_PATH}$`))
  // On an English page the rows are English, the path as the docs write it.
  const english = { 连接: 'Connection', 网络代理: 'Proxy' }
  assert.ok(settingsPlace('设置 → 连接 → 网络代理', [{ panel: 'Connection', title: 'Proxy' }], text => english[text] ?? text))
})

test('in English the chapters are English; in 繁體中文 all of it is, in a package', async t => {
  const model = ({ parts }) => parts.flatMap(part => part.chapters).find(chapter => chapter.id === 'model')
  await withLanguage('en', async () => {
    assert.equal(model(await manualContents()).title, 'Connect a model')
    assert.match((await manualChapter('model')).text, /^CicaTavern doesn't come with a model/)
    assert.equal((await searchManual('which provider to choose')).chapters[0].id, 'model')
    assert.equal((await searchManual('proxy')).quoted, false, 'a word is not an error pasted')
  })
  await withLanguage('zh', async () => assert.equal(model(await manualContents()).title, '接上模型'))

  const packed = await mkdtemp(path.join(tmpdir(), 'tavern-manual-'))
  t.after(() => rm(packed, { recursive: true, force: true, maxRetries: 5 }))
  for (const folder of ['guide', 'help']) await cp(path.join(root, 'docs', folder), path.join(packed, 'docs', folder), { recursive: true })
  await writeHantGuide(packed)
  await withLanguage('zh-Hant', async () => {
    assert.equal(model(await manualContents(packed)).title, '接上模型')
    assert.match((await manualChapter('model', packed)).text, /\*\*設定 → 模型 → 模型供應商\*\*[^]*\]\(reference\/errors\.md#err-provider-404\)/)
    assert.equal((await searchManual('網路代理', packed)).sections[0].id, 'proxy-settings')
    // Known by its words in any language, named in the page's.
    assert.match((await manualError('示例 拒绝了请求：API Key 无效或没有权限。（示例）', packed)).title, /[無權]/)
    // Not in a checkout: Simplified.
    assert.match((await manualChapter('model')).text, /设置 → 模型/)
  })
})

test('in the page: the three steps, the guide searched, and a path followed into the settings', { skip: !browserPath() && 'no browser' }, async t => {
  const { app, base } = await instance(t)
  await app.store.saveSettings({ privacyNotice: 1 })
  const page = await openPage(base)
  t.after(() => page.close())
  await page.until(`document.querySelectorAll('.start li').length === 3 && !document.querySelector('.start li.done')`)
  // NEW on the button until the guide has been opened, from wherever that was.
  assert.deepEqual(await page.evaluate(`(() => { const b = document.getElementById('open-manual'); return [Boolean(b.querySelector('.new-ink svg')), b.getAttribute('aria-label'), b.textContent] })()`), [true, '指南，新功能', '指南'])
  // Where to read about it, from the first step.
  await page.click('.start li .manual-link')
  await page.until(`document.querySelector('dialog.manual[open] .manual-page h1')?.textContent === '接上模型'`)
  await page.evaluate(`(() => { const box = document.querySelector('.manual-head input'); box.value = '网络代理'; box.dispatchEvent(new Event('input')) })()`)
  await page.click('.manual-hit[data-section="proxy-settings"]')
  await page.click('.manual-page .manual-go[data-path^="设置 → 连接 → 网络代理"]')
  await page.until(`!document.querySelector('dialog.manual[open]') && document.querySelector('#settings-dialog[open] [data-section="network"]:not([hidden])')`)
  const marked = `Boolean(document.querySelector('#open-manual .new-ink') ?? document.getElementById('open-manual').getAttribute('aria-label'))`
  assert.equal(await page.evaluate(marked), false)
  assert.notEqual(await page.evaluate(`localStorage.getItem('cicatavern.manualPlace')`), null, 'kept: no NEW at the next start')
  // Opened again: where it was left.
  await page.evaluate(`document.getElementById('settings-dialog').close()`)
  await page.click('#open-manual')
  await page.until(`document.querySelector('dialog.manual[open] .manual-page h1')?.textContent === '网络代理'`)
  // An error pasted whole comes before the chapters that share its words.
  await page.evaluate(`(() => { const box = document.querySelector('.manual-head input'); box.value = '连不上 DeepSeek：检查 Base URL、网络和代理设置'; box.dispatchEvent(new Event('input')) })()`)
  await page.until(`document.querySelector('.manual-page h2 + .manual-hit')?.dataset.section?.startsWith('err-')`)
  await page.click('.manual-home')
  await page.until(`document.querySelector('.manual-star a')?.href === 'https://github.com/Shikasar7/CicaTavern'`)
  assert.equal(await page.evaluate(`document.querySelector('.manual-star .manual-discord a').href`), DISCORD)
  // And where a problem is sent from.
  await page.evaluate(`document.querySelector('dialog.manual').close()`)
  await page.click('#open-settings')
  await page.clickWhen(`[...document.querySelectorAll('#settings-dialog[open] button')].find(one => one.textContent.trim().startsWith('错误日志'))`)
  await page.until(`document.querySelector('dialog.diagnostics[open] .diag-discord a')?.href === '${DISCORD}'`)
})

test('on a phone: the contents scroll to the last chapter, and the back key goes one level up before it closes a window', { skip: !browserPath() && 'no browser' }, async t => {
  const { app, base } = await instance(t)
  await app.store.saveSettings({ privacyNotice: 1 })
  const page = await openPage(base, { width: 393, height: 851 })
  t.after(() => page.close())
  const shown = () => page.evaluate(`document.querySelector('dialog.manual[open] .manual-page h1')?.textContent ?? null`)
  const back = () => page.evaluate('window.agentTavernBack()')
  await page.click('#open-manual')
  await page.until(`document.querySelector('dialog.manual[open] .manual-page h1')`)
  // (The user, 2026-12-25: only the first part's chapters could be reached.)
  const [top, bottom, foot] = await page.evaluate(`(() => {
    const body = document.querySelector('.manual-body')
    body.scrollTop = body.scrollHeight
    const last = [...document.querySelectorAll('.manual-toc button')].pop().getBoundingClientRect()
    return [last.top, last.bottom, body.getBoundingClientRect().bottom]
  })()`)
  assert.ok(top > 0 && bottom <= foot, JSON.stringify({ top, bottom, foot }))
  const home = await shown()

  await page.click('.manual-toc [data-chapter="model"]')
  await page.until(`document.querySelector('.manual-page h1').textContent === '接上模型'`)
  await page.evaluate(`(() => { const box = document.querySelector('.manual-head input'); box.value = '网络代理'; box.dispatchEvent(new Event('input')) })()`)
  await page.click('.manual-hit[data-section="proxy-settings"]')
  await page.until(`document.querySelector('.manual-page h1').textContent === '网络代理'`)
  for (const words of ['搜索「网络代理」', '接上模型', home]) {
    assert.equal(await back(), true)
    await page.until(`document.querySelector('.manual-page h1').textContent === ${JSON.stringify(words)}`)
  }
  assert.equal(await back(), true)
  assert.equal(await shown(), null, 'from the contents it closes')

  // 设置: a page, the menu, closed.
  await page.click('#open-settings')
  const inPage = `Boolean(document.querySelector('#settings-dialog[open] .menu-back:not([hidden])'))`
  await page.until(`document.querySelector('#settings-dialog[open] .menu-panel')`)
  await page.until(`(() => { if (${inPage}) return true; for (const button of document.querySelectorAll('#settings-dialog .menu-panel button')) if (button.getClientRects().length) { button.click(); if (${inPage}) return true } return false })()`)
  await back()
  assert.deepEqual([await page.evaluate(`document.querySelector('#settings-dialog').open`), await page.evaluate(inPage)], [true, false])
  await back()
  assert.equal(await page.evaluate(`document.querySelector('#settings-dialog').open`), false)

  // With nothing open it is the app's to take.
  assert.equal(await back(), false)
})

test('in the page: every English chapter is drawn whole, and its paths lead into the settings', { skip: !browserPath() && 'no browser' }, async t => {
  const { app, base } = await instance(t)
  await app.store.saveSettings({ privacyNotice: 1, uiLanguage: 'en' })
  const page = await openPage(base)
  t.after(() => page.close())
  const texts = await withLanguage('en', async () => {
    const chapters = (await manualContents()).parts.flatMap(part => part.chapters.map(({ id }) => id))
    return Promise.all(chapters.map(async id => (await manualChapter(id)).text))
  })
  const drawn = await page.evaluate(`import('/manual.js').then(({ manualHtml }) => {
    const pages = ${JSON.stringify(texts)}.map(text => new DOMParser().parseFromString(manualHtml(text), 'text/html'))
    return {
      left: pages.flatMap(page => page.body.textContent.match(/!?\\[[^\\]]*\\]\\([^)]*\\)/g) ?? []),
      plain: pages.flatMap(page => [...page.querySelectorAll('strong')].map(node => node.textContent)).filter(text => text.startsWith('Settings → ')),
      paths: pages.reduce((sum, page) => sum + page.querySelectorAll('.manual-go').length, 0),
    }
  })`)
  assert.deepEqual([drawn.left, drawn.plain], [[], []])
  assert.ok(drawn.paths > 60)
  await page.click('#open-manual')
  await page.click('.manual-toc [data-chapter="model"]')
  await page.click('.manual-page .manual-go[data-path="Settings → Connection → Network proxy"]')
  await page.until(`!document.querySelector('dialog.manual[open]') && document.querySelector('#settings-dialog[open] [data-section="network"]:not([hidden])')`)
})

test('三步开始: a step is ticked by what there is, and a direct chat with a model needs none', { skip: !browserPath() && 'no browser' }, async t => {
  const { app, base, ok } = await instance(t)
  await app.store.saveSettings({ privacyNotice: 1 })
  assert.equal((await fetch(`${base}/api/providers`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: JSON.stringify({ name: '本机', api: 'openai-completions', baseURL: 'http://127.0.0.1:9/v1', apiKey: 'sk-test', models: ['m1'] }) })).ok, true)
  const page = await openPage(base)
  t.after(() => page.close())
  await page.until(`document.querySelectorAll('.start li').length === 3 && document.querySelectorAll('.start li.done').length === 1 && document.querySelector('.start li').classList.contains('done')`)
  await page.click('#open-manual')
  await page.until(`document.querySelector('dialog.manual[open] .manual-head input')`)
  await page.evaluate(`(() => { const box = document.querySelector('.manual-head input'); box.value = '怎么换头像'; box.dispatchEvent(new Event('input')) })()`)
  await page.click('.manual-ask .btn')
  // Typed in, not sent; and with a direct chat open the steps are gone.
  await page.until(`document.getElementById('input').value === '怎么换头像' && !document.querySelector('.start') && document.getElementById('empty')`)
  const chats = await ok('/api/chats')
  assert.equal(chats.length, 1)
  assert.equal((await ok(`/api/chats/${chats[0].id}`)).path.some(node => node.role === 'user'), false)
})

test('三步开始 is not seen before the last chat at a start; with no chat it comes once that is known', { skip: !browserPath() && 'no browser' }, async t => {
  const { app, base } = await instance(t)
  await app.store.saveSettings({ privacyNotice: 1 })
  const page = await openPage('about:blank', { width: 393, height: 851 })
  t.after(() => page.close())
  // Everything the empty page or the title said, from the page's first moment.
  await page.cdp('Page.addScriptToEvaluateOnNewDocument', { source: `window.seen = []; new MutationObserver(() => {
    const shown = node => node && node.getClientRects().length ? node.textContent.trim().slice(0, 12) : ''
    for (const words of [shown(document.querySelector('#transcript .start')), shown(document.querySelector('#transcript #empty')), shown(document.querySelector('#chat-title'))]) if (words && seen.at(-1) !== words) seen.push(words)
  }).observe(document, { childList: true, subtree: true, characterData: true, attributes: true })` })
  await page.cdp('Page.navigate', { url: base + '/?mute' })
  await page.until(`document.querySelectorAll('.start li').length === 3`)

  const send = (url, body) => fetch(base + url, { method: 'POST', headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: JSON.stringify(body) }).then(res => res.json())
  const card = await send('/api/cards/import', { filename: 'x.json', data: Buffer.from(JSON.stringify({ spec: 'chara_card_v2', data: { name: '灯塔', first_mes: '灯亮着。' } })).toString('base64') })
  const chat = await send('/api/chats', { cardId: card.id })
  await page.cdp('Page.navigate', { url: base + '/?mute&again' })
  await page.until(`location.search.includes('again') && document.querySelector('.msg')?.textContent.includes('灯亮着')`)
  assert.deepEqual(await page.evaluate('seen'), [chat.title.slice(0, 12)])
})

test('an error is known by its own words, in every language; other messages are not taken for one', async () => {
  const id = async message => (await manualError(message))?.id ?? null
  assert.equal(await id('「林雪 · 12-22」：示例 拒绝了请求：API Key 无效或没有权限。（示例）'), 'err-provider-key-rejected')
  assert.equal(await id('已保存到「下载」文件夹。'), null)
  assert.equal(await id('生成失败'), null)
  // Every text of an error leads to an error: its own, or one that says the same.
  const { sections } = await appHelp()
  const lines = sections.filter(section => section.file === 'errors.md').flatMap(section => section.fields['原文'] ?? [])
  const lost = []
  for (const line of lines) for (const said of [line, ...translationsOf(line)]) if (lettersOf(said.replace(/\{\d+\}/g, '')) >= 5 && !(await id(said.replace(/\{\d+\}/g, 'x1')))) lost.push(said)
  assert.deepEqual(lost, [])
})

test('in the page: a wrong key is one press from its answer, and the ? opens the chapter', { skip: !browserPath() && 'no browser' }, async t => {
  const upstream = createServer((req, res) => { res.writeHead(401, { 'content-type': 'application/json' }); res.end('{"error":{"message":"invalid api key"}}') })
  await new Promise(resolve => upstream.listen(0, '127.0.0.1', resolve))
  t.after(() => upstream.close())
  const { app, base, call } = await instance(t)
  const { body: provider } = await call('/api/providers', { method: 'POST', body: { name: '示例', api: 'openai-completions', baseURL: `http://127.0.0.1:${upstream.address().port}/v1`, apiKey: 'sk-wrong', models: ['m1'] } })
  await app.store.saveSettings({ privacyNotice: 1, model: `${provider.id}/m1`, subscription: 'off' })
  await call('/api/chats', { method: 'POST', body: { cardId: 'direct' } })
  const page = await openPage(base)
  t.after(() => page.close())
  await page.until(`!document.getElementById('input').disabled`)
  // Every chapter is drawn whole: no link and no picture of it is left as Markdown.
  const chapters = (await manualContents()).parts.flatMap(part => part.chapters.map(({ id }) => id))
  const texts = await Promise.all(chapters.map(async id => (await manualChapter(id)).text))
  assert.ok(texts.every(Boolean), 'every chapter is written')
  assert.deepEqual(await page.evaluate(`import('/manual.js').then(({ manualHtml }) => ${JSON.stringify(texts)}.flatMap(text => manualHtml(text).match(/!?\\[[^\\]]*\\]\\([^)]*\\)/g) ?? []))`), [])
  await page.evaluate(`(() => { const input = document.getElementById('input'); input.value = '你好'; input.dispatchEvent(new Event('input', { bubbles: true })); document.getElementById('send').click() })()`)
  await page.until(`[...document.querySelectorAll('.toast .toast-link')].some(link => { if (link.textContent !== '怎么解决') return false; link.click(); return true })`)
  await page.until(`document.querySelector('dialog.manual[open] .manual-page h1')?.textContent.includes('Key')`)
  await page.evaluate(`document.querySelector('dialog.manual').close()`)
  await page.click('#open-presets')
  await page.click('dialog[open] [data-guide="writing"] .manual-mark')
  await page.until(`document.querySelector('dialog.manual[open] .manual-toc [data-chapter="writing"][aria-current]')`)
})

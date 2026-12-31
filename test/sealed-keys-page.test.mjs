// The passphrase for the keys, on the page in a real browser: 备份与换设备's two windows (web/backup.js), on a computer and
// on a phone. Filled in or not on the way out; empty, wrong, forgotten and right on the way in. And the provider file's
// (web/providers.js), asked for with prompt().
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { browserPath, openPage } from './browser-page.mjs'
import { instance } from './sync-helpers.mjs'
import { normalizeCard } from '../server/cards.mjs'
import { createChat } from '../server/chats.mjs'

const PASS = '雨夜 便利店-42'
const KEY = 'sk-test-0123456789'
const relay = { id: 'relay', name: '中转', api: 'openai-completions', baseURL: 'https://relay.example.com/v1', apiKey: KEY, headers: { Authorization: 'Bearer abcdef123456' }, models: ['m1'] }

/** SCREENSHOTS=<folder>: what the windows look like, to be looked at. */
const shot = async (page, name) => {
  if (!process.env.SCREENSHOTS) return
  await mkdir(process.env.SCREENSHOTS, { recursive: true })
  await writeFile(path.join(process.env.SCREENSHOTS, `sealed-${name}.png`), await page.screenshot())
}

async function device(t, size, prepare = async () => {}) {
  const app = await instance(t)
  await app.ok('/api/settings', { method: 'PUT', body: { privacyNotice: 1 } })
  await prepare(app)
  const page = await openPage(app.base, size)
  t.after(() => page.close())
  if (size.width < 500) await page.resize(size.width, size.height)
  return { ...app, page }
}
const withKeys = async app => {
  await app.put('providers.json', { providers: [relay] })
  await app.put('voice-keys.json', { fish: 'fish-test-key-0123456789' })
}
const B = 'document.querySelector("dialog.backup")'
const shown = found => `((one => Boolean(one && one.offsetParent !== null))(${found}))`
const button = text => `[...${B}.querySelectorAll('button')].find(one => one.textContent === ${JSON.stringify(text)} && !one.disabled)`
const row = name => `[...${B}.querySelectorAll('.card-pack-row')].find(one => one.querySelector('b').textContent === ${JSON.stringify(name)})`
const title = text => `${B}?.querySelector('h2')?.textContent === ${JSON.stringify(text)}`
const PASSPHRASE = `${B}.querySelector('.backup-passphrase')`
/** Typed as a person does, one text at a time. */
const type = async (page, text) => {
  await page.evaluate(`(${PASSPHRASE}.focus(), ${PASSPHRASE}.select())`)
  await page.cdp('Input.insertText', { text })
}
const enter = page => page.cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' })
const openWindow = async page => {
  await page.click('#open-settings')
  await page.clickWhen("[...document.querySelectorAll('#settings-dialog button, #settings-dialog summary')].find(one => /^更多/.test(one.textContent.trim()) && one.offsetParent)")
  await page.clickWhen("[...document.querySelectorAll('#settings-dialog .menu-entry')].find(one => one.querySelector('.menu-entry-title')?.textContent === '备份与换设备')")
  await page.until(title('备份与换设备'))
}
/** The zip at `from`'s `path` picked in the page's own file input. */
const pick = (page, bytes) => page.evaluate(`(() => {
  const input = ${B}.querySelector('input[type=file]')
  const box = new DataTransfer()
  box.items.add(new File([Uint8Array.from(atob(${JSON.stringify(bytes.toString('base64'))}), c => c.charCodeAt(0))], 'b.zip', { type: 'application/zip' }))
  input.files = box.files
  input.dispatchEvent(new Event('change'))
})()`)
/** Nothing in the window wider than it. */
const fits = async page => assert.ok(await page.evaluate(`${B}.scrollWidth <= ${B}.clientWidth + 1 && document.documentElement.scrollWidth <= innerWidth + 1`), 'nothing sticks out sideways')

for (const [name, size] of [['desktop', { width: 1280, height: 860 }], ['phone', { width: 390, height: 844 }]]) {
  test(`${name}: the passphrase on the way out and on the way in`, { skip: !browserPath() }, async t => {
    const from = await device(t, size, withKeys)
    const { page } = from
    await openWindow(page)
    await page.clickWhen(button('导出备份…'))
    await page.until(title('导出备份'))
    assert.equal(await page.evaluate(shown(PASSPHRASE)), false, 'not asked for till 密钥 is ticked')
    await page.clickWhen(row('密钥'))
    await page.until(shown(PASSPHRASE))
    await page.evaluate(`${PASSPHRASE}.scrollIntoView({ block: 'center' })`)
    const warned = `[...${B}.querySelectorAll('.warn')].some(one => one.offsetParent !== null && one.textContent.includes('拿到这个文件的人能用你的额度'))`
    assert.equal(await page.evaluate(warned), true)
    await fits(page)
    await shot(page, `${name}-export-empty`)
    await type(page, PASS)
    assert.equal(await page.evaluate(warned), false)
    await shot(page, `${name}-export-filled`)
    // What is asked of the server, and the file it makes of it.
    await page.evaluate(`(() => { const real = window.fetch; window.sent = []; window.fetch = async (url, options) => { const answer = await real(url, options); if (String(url) === '/api/backup/export') window.sent.push({ body: JSON.parse(options.body), made: await answer.clone().json() }); return answer } })()`)
    await enter(page)
    const [{ body, made }] = JSON.parse(await page.until('window.sent.length && JSON.stringify(window.sent)'))
    assert.equal(body.passphrase, PASS)
    assert.ok(body.include.includes('keys'))
    assert.ok(!made.path.includes(encodeURIComponent(PASS)))
    await page.until("(document.querySelector('.toast:not([hidden])')?.textContent ?? '').includes('密钥加了口令')")
    assert.equal(await page.evaluate(`${B}.open`), false)
    const zip = Buffer.from(await (await fetch(from.base + made.path)).arrayBuffer())
    assert.ok(!zip.includes(KEY))
    await page.close()

    const to = await device(t, size)
    const there = to.page
    await openWindow(there)
    await pick(there, zip)
    await there.until(title('压缩包里有这些'))
    assert.match(await there.evaluate(`${row('密钥')}.textContent`), /加了口令；含：中转、voice-keys\.json/)
    assert.equal(await there.evaluate(`${row('密钥')}.querySelector('input').checked`), false)
    assert.equal(await there.evaluate(shown(PASSPHRASE)), false)
    await there.clickWhen(row('密钥'))
    await there.until(shown(PASSPHRASE))

    // Empty, then wrong: said under the box, the ticks and the file as they were.
    const alert = `${B}.querySelector('[role=alert]')`
    const refused = async why => {
      await there.until(`${shown(alert)} && ${alert}.textContent.includes(${JSON.stringify(why)})`)
      assert.equal(await there.evaluate(`document.activeElement === ${PASSPHRASE} && ${row('密钥')}.querySelector('input').checked`), true)
      assert.match(await there.evaluate(`${alert}.textContent`), /去掉「密钥」/)
      await fits(there)
    }
    await there.clickWhen(button('导入'))
    await refused('要先填口令')
    await shot(there, `${name}-import-empty`)
    await type(there, '不是这个')
    assert.equal(await there.evaluate(shown(alert)), false)
    await enter(there)
    await refused('口令不对，或者文件坏了')
    await shot(there, `${name}-import-wrong`)
    assert.equal(await to.has('voice-keys.json'), false)

    // Forgotten: 密钥 let go of, the rest comes in.
    await there.clickWhen(row('密钥'))
    assert.equal(await there.evaluate(shown(PASSPHRASE)), false)
    await there.clickWhen(button('导入'))
    await there.until(title('导入完成'))
    assert.equal((await to.read('providers.json')).providers[0].apiKey, '')
    assert.equal(await to.has('voice-keys.json'), false)

    // Remembered: the same file again, 密钥 with it. What is here stays and gets its key.
    await there.clickWhen(button('重新载入页面'))
    await there.until(`!${B} && document.readyState === 'complete' && Boolean(document.documentElement.dataset.edition)`)
    await openWindow(there)
    await pick(there, zip)
    await there.until(title('压缩包里有这些'))
    await there.clickWhen(row('密钥'))
    await type(there, `${PASS} `)
    await there.clickWhen(button('导入'))
    await there.until(title('导入完成'))
    assert.match(await there.evaluate(`${B}.textContent`), /新加的：.*密钥 2/)
    await shot(there, `${name}-import-done`)
    assert.equal((await to.read('providers.json')).providers[0].apiKey, KEY)
    assert.equal(await to.has('voice-keys.json'), true)
  })
}

test('the provider file: a passphrase asked for on the way out and in, again when it is wrong, none for no keys', { skip: !browserPath() }, async t => {
  const size = { width: 1280, height: 860 }
  const from = await device(t, size, withKeys)
  const to = await device(t, size)
  // What prompt() is answered with, what it asked, and the files saved.
  const listen = page => page.evaluate(`(() => {
    window.asked = []
    window.answers = []
    window.saved = []
    window.prompt = question => { asked.push(question); return answers.shift() }
    const real = URL.createObjectURL
    URL.createObjectURL = blob => { blob.text().then(text => saved.push(text)); return real.call(URL, blob) }
  })()`)
  const answer = (page, ...answers) => page.evaluate(`(window.asked = [], window.answers = ${JSON.stringify(answers)}, 0)`)
  const asked = async page => JSON.parse(await page.evaluate('JSON.stringify(asked)'))
  const said = (page, text) => page.until(`(document.querySelector('.toast:not([hidden])')?.textContent ?? '').includes(${JSON.stringify(text)})`)
  await listen(from.page)
  await listen(to.page)

  assert.match(await from.page.evaluate("document.querySelector('#provider-export').closest('nav').querySelector('.preset-nav-note').textContent"), /没设口令的话，文件里是明文/)
  await answer(from.page, null)
  await from.page.click('#provider-export')
  assert.equal((await asked(from.page)).length, 1)
  await answer(from.page, PASS)
  await from.page.click('#provider-export')
  await said(from.page, 'API Key 加了口令')
  const files = JSON.parse(await from.page.until('saved.length && JSON.stringify(saved)'))
  assert.equal(files.length, 1, 'given up: no file')
  assert.ok(!files[0].includes(KEY))
  await answer(from.page, '')
  await from.page.click('#provider-export')
  assert.ok((await from.page.until('saved[1]')).includes(KEY), 'left empty: as it always was')

  const give = text => to.page.evaluate(`(() => {
    const input = document.querySelector('#provider-import-input')
    const box = new DataTransfer()
    box.items.add(new File([${JSON.stringify(text)}], 'p.json', { type: 'application/json' }))
    input.files = box.files
    input.dispatchEvent(new Event('change'))
  })()`)
  const key = async () => (await to.read('providers.json')).providers[0].apiKey
  await answer(to.page, '不是这个', '')
  await give(files[0])
  await said(to.page, '没有带进来')
  const questions = await asked(to.page)
  assert.equal(questions.length, 2)
  assert.match(questions[1], /口令不对/)
  assert.equal(await key(), '')
  // Locked by a later app: another try is not what helps.
  const later = JSON.parse(files[0])
  await answer(to.page, PASS, null)
  await give(JSON.stringify({ ...later, sealed: { ...later.sealed, version: 2 } }))
  await to.page.until('asked.length === 2')
  assert.match((await asked(to.page))[1], /先更新 CicaTavern。留空就不带 Key 导入。$/)
  await answer(to.page, PASS)
  await give(files[0])
  await said(to.page, '更新 1 个。')
  assert.equal(await key(), KEY)
})

test('phone: what a backup was made without is said again where it is read in, and an export that stops says why', { skip: !browserPath() }, async t => {
  const chats = []
  const from = await device(t, { width: 390, height: 844 }, async ({ app }) => {
    const card = normalizeCard({ name: 'Lin', first_mes: '雨' })
    await app.store.saveCard(card)
    for (let i = 0; i < 2; i++) chats.push((await createChat(app.store, card.id)).id)
  })
  const broken = `chats/${chats[1]}.json`
  const { page } = from
  // A headless browser turns downloads down before it asks for them.
  await page.cdp('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: from.dataRoot })
  // The page's answer to its check is held back till the chat is spoiled.
  await page.evaluate(`{ const real = fetch; window.fetch = async (...asked) => { const got = await real(...asked); if (String(asked[0]).endsWith('/api/backup/export')) { window.checked = true; await new Promise(go => { window.goOn = go }) } return got } }`)
  await openWindow(page)
  await page.clickWhen(button('导出备份…'))
  await page.until(title('导出备份'))
  await page.clickWhen(button('导出'))
  await page.until('window.checked')
  await from.put(broken, '{')
  await page.evaluate('window.goOn()')
  await page.until("document.body.textContent.includes('备份没有导出：对话在备份时有变动')", 15000)

  const made = await from.ok('/api/backup/export', { method: 'POST', body: { include: ['cards', 'chats'] } })
  const zip = Buffer.from(await (await fetch(from.base + made.path)).arrayBuffer())
  const to = await device(t, { width: 390, height: 844 })
  await openWindow(to.page)
  await pick(to.page, zip)
  await to.page.until(title('压缩包里有这些'))
  const said = `${B}.querySelector('.backup-left')?.textContent ?? ''`
  assert.match(await to.page.evaluate(said), new RegExp('少了这几段.*' + chats[1]))
  await fits(to.page)
  await to.page.evaluate(`${B}.querySelector('.backup-left').scrollIntoView({ block: 'center' })`)
  await shot(to.page, 'phone-left-out')
  await to.page.clickWhen(button('导入'))
  await to.page.until(title('导入完成'), 15000)
  assert.match(await to.page.evaluate(said), new RegExp('少了这几段.*' + chats[1]))
  await fits(to.page)
  await shot(to.page, 'phone-left-out-done')
})

test('phone: a missing guide on replacement is reported separately and the local copy is intact', { skip: !browserPath() }, async t => {
  const from = await instance(t)
  const card = normalizeCard({ name: 'Lin', first_mes: '雨' })
  await from.app.store.saveCard(card)
  const chat = await createChat(from.app.store, card.id)
  const guide = `guides/${chat.id}.json`
  await from.put(guide, '{')
  const made = await from.ok('/api/backup/export', { method: 'POST', body: { include: ['chats'] } })
  const zip = Buffer.from(await (await fetch(from.base + made.path)).arrayBuffer())
  const local = { chatId: chat.id, turns: [{ note: 'local' }] }
  const to = await device(t, { width: 390, height: 844 }, async ({ app, put }) => {
    await app.store.saveCard(card)
    await app.store.saveChat({ ...await from.app.store.getChat(chat.id), title: '保留这边' })
    await put(guide, local)
  })
  await openWindow(to.page)
  await pick(to.page, zip)
  await to.page.until(title('压缩包里有这些'))
  await to.page.click('dialog.backup input[value="replace"]')
  await to.page.clickWhen(button('导入'))
  await to.page.until(title('导入完成'), 15000)
  const text = await to.page.evaluate(`${B}.textContent`)
  assert.match(text, /备份里缺少剧情向导记录.*保留了本机的版本/)
  assert.doesNotMatch(text, /角色卡不在这边/)
  assert.equal((await to.app.store.getChat(chat.id)).title, '保留这边')
  assert.deepEqual(await to.read(guide), local)
  await fits(to.page)
  await shot(to.page, 'phone-guide-kept')
})

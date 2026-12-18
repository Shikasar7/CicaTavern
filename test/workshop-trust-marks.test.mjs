// The review of cb01240 (2026-12-06), on trusting what came from the workshop:
// - 第 1 条: the bar on a held message and the input box's prompt trusted at once, what nobody reviewed included: they ask
//   first now, in the words 设置 and 已安装 use;
// - 第 4、5 条: a 下架 as malicious took trust back only in the page that read it, and after the chat was drawn: the server
//   now says which files are taken down (mods too) and which are official, the page reads it before it draws a chat, and
//   trust kept for a file taken down counts for nothing;
// - 第 8 条: the server's marks of what nobody reviewed, and trust taken back once the installed list is read.
// Sources served from this machine with keys made for the run; a browser for what the page does.
import { test } from 'node:test'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import http from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { writeCardPng } from '../server/cards.mjs'
import { keyPrint, newKeyPair, OFFICIAL, OFFICIAL_ADULT } from '../server/workshop/format.mjs'
import { buildSource } from '../scripts/workshop-source.mjs'
import { PLUGIN_FORMAT } from '../server/plugins.mjs'
import { browserPath, openPage } from './browser-page.mjs'

const KEYS = newKeyPair()
const THIRD = newKeyPair()
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64')
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
// A 正则集 that only styles a word (what the workshop lets in), here in a card's own page: the page it changed is held
// until the set is trusted. The page's script sets a variable, so whether it ran is read back from the chat.
const KNOCK = (id, name) => ({
  meta: { id, type: 'regex', name, version: '1.0.0', rating: 'all', fileName: `${id}-1.0.0.json` },
  bytes: Buffer.from(JSON.stringify([{ id: `${id}-r`, scriptName: name, findRegex: '/敲门/', replaceString: '<b>敲门</b>', placement: [2], markdownOnly: true }])),
})
const OPENING = "```html\n<div>有人在敲门。</div><script>triggerSlash('/setvar key=ran 1')</script>\n```"
const OFFICIAL_ITEMS = [KNOCK('someone.knock', '敲门')]
// A third-party plugin that puts a command in the input box (as workshop-f's 送信): held when sent, and its prompt offers
// to trust it.
const pluginFile = (name, content) => Buffer.from(JSON.stringify({ format: PLUGIN_FORMAT, version: 1, name, about: '', scripts: [{ type: 'script', enabled: true, name: 's', id: 's', content, info: '', button: { enabled: true, buttons: [] }, data: {} }] }))
const SENDER = { meta: { id: 'fan.sender', type: 'plugin', name: '饭的送信', version: '1.0.0', rating: 'all', fileName: 'fan.sender-1.0.0.json' }, bytes: pluginFile('饭的送信', "(async () => { await new Promise(r => setTimeout(r, 1500)); await triggerSlash('/setinput ' + '/set' + 'var key=f1 送信放的') })()") }

async function host(t, files) {
  const state = { files }
  const server = http.createServer((req, res) => {
    const body = state.files.get(decodeURIComponent(new URL(req.url, 'http://x').pathname.slice(1)))
    res.writeHead(body ? 200 : 404)
    res.end(body ?? undefined)
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  state.base = `http://127.0.0.1:${server.address().port}`
  return state
}

async function world(t) {
  const official = await host(t, buildSource({ items: OFFICIAL_ITEMS, privateKeyPem: KEYS.privateKeyPem, serial: 1 }))
  const third = await host(t, buildSource({ items: [KNOCK('fan.knock', '饭的敲门'), SENDER], privateKeyPem: THIRD.privateKeyPem, id: 'fan-source', name: '饭的源' }))
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'tavern-trust-marks-'))
  const app = createApp({ dataRoot, proxy: 'off', edition: 'release', workshop: { abyssOpen: true, sources: [{ ...OFFICIAL, keys: [KEYS.publicKey], addresses: [{ name: 'a', base: official.base }] }] } })
  const listening = await app.listen({ port: 0 })
  t.after(async () => {
    app.network.stop()
    listening.closeAllConnections?.()
    listening.close()
    await rm(dataRoot, { recursive: true, force: true, maxRetries: 5 })
  })
  const root = `http://127.0.0.1:${listening.address().port}`
  const call = async (pathname, { method = 'GET', body } = {}) => (await fetch(`${root}${pathname}`, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: body ? JSON.stringify(body) : undefined })).json()
  await app.store.saveSettings({ privacyNotice: 1 })
  await call('/api/workshop/agree', { method: 'POST', body: {} })
  await call('/api/workshop/refresh', { method: 'POST' })
  await call('/api/workshop/sources', { method: 'POST', body: { link: `${third.base}/source.json#key=${keyPrint(THIRD.publicKey)}`, adultConfirmed: true } })
  await call('/api/workshop/refresh', { method: 'POST' })
  const oursAnswer = await call('/api/workshop/items/someone.knock/install', { method: 'POST', body: {} })
  if (!oursAnswer.installed) throw new Error(JSON.stringify(oursAnswer))
  const ours = oursAnswer.installed[0]
  const theirs = (await call('/api/workshop/items/fan.knock/install', { method: 'POST', body: {} })).installed[0]
  const card = async name => call('/api/cards/import', { method: 'POST', body: { filename: `${name}.png`, data: writeCardPng(PNG, { spec: 'chara_card_v2', spec_version: '2.0', data: { name, description: 'x', first_mes: OPENING, extensions: {} } }).toString('base64') } })
  const a = await card('卡甲')
  const b = await card('卡乙')
  await call(`/api/regex/sets/${ours.localId}/cards`, { method: 'PUT', body: { ids: [a.id] } })
  await call(`/api/regex/sets/${theirs.localId}/cards`, { method: 'PUT', body: { ids: [b.id] } })
  const chat = async (cardId, title) => {
    const made = await call('/api/chats', { method: 'POST', body: { cardId, greetingIndex: 0 } })
    await call(`/api/chats/${made.id}`, { method: 'PUT', body: { title } })
    return made
  }
  const sets = (await call('/api/regex')).sets
  return { root, call, official, third, dataRoot, ours, theirs, a, b, chat, sets, app }
}

/**
 * The page opened on a chat by its card's and its own names, as the player picks them: the card, then the chat once
 * its list shows it (clicked again should the list be drawn anew first), done once the chat's title is up top.
 */
async function pick(page, cardName, chatTitle) {
  await page.clickWhen(`[...document.querySelectorAll('#card-list li')].find(li => li.textContent.includes(${JSON.stringify(cardName)}))`)
  return page.until(`(() => {
    if (document.getElementById('chat-title').textContent === ${JSON.stringify(chatTitle)} && document.querySelector('#chat-list li.active')?.textContent.includes(${JSON.stringify(chatTitle)})) return true
    const li = [...document.querySelectorAll('#chat-list li')].find(li => li.textContent.includes(${JSON.stringify(chatTitle)}))
    if (li && !li.__picked) {
      li.__picked = true
      li.click()
    }
    return false
  })()`)
}
/** Asked until it says so (45 s: GitHub's builders are slow); its last answer if it never does. */
const until = async check => {
  for (const end = Date.now() + 45000; ; await sleep(200)) {
    const value = await check()
    if (value || Date.now() > end) return value
  }
}
/**
 * The app started again. The page before it is marked: what is waited for is the one started again, not the old one
 * still answering for a moment.
 */
const reload = page => page.evaluate('window.__beforeReload = true; location.reload()').then(() => page.until("!window.__beforeReload && document.readyState === 'complete' && Boolean(document.documentElement.dataset.edition)"))
/**
 * The page's reading of the server's marks watched for (app.js loadTrustMarks says when they changed), from before they
 * change; then the tab comes back to the front, and the wait is for it to have read them (or to have already).
 */
const watchMarks = page => page.evaluate("window.__marksRead = false; addEventListener('agentTavernTrustMarksChanged', () => { window.__marksRead = true }, { once: true })")
const backToFront = page => page.evaluate("document.dispatchEvent(new Event('visibilitychange'))").then(() => page.until('window.__marksRead'))

test('第 8 条: the server marks what nobody reviewed; its marks name the official files and, once taken down, the malicious ones (mods too)', async t => {
  const { call, official, dataRoot, ours, theirs, sets } = await world(t)
  const ourSet = sets.find(set => set.id === ours.localId)
  const theirSet = sets.find(set => set.id === theirs.localId)
  assert.equal(theirSet.workshopUnreviewed, true)
  assert.equal(ourSet.workshopUnreviewed, undefined)
  let marks = await call('/api/workshop/trust-marks')
  assert.ok(marks.reviewed.includes(ourSet.workshopPrint))
  assert.ok(!marks.reviewed.includes(theirSet.workshopPrint), 'a third-party file is not reviewed')
  assert.deepEqual(marks.blocked, [])

  // A mod from the official source, kept as the installed list keeps one (its regex are copies under its file's print).
  const installedFile = path.join(dataRoot, 'workshop', 'installed.json')
  const installed = JSON.parse(await readFile(installedFile, 'utf8'))
  const modPrint = 'd'.repeat(64)
  installed.items['someone.knock-mod'] = { id: 'someone.knock-mod', type: 'mod', name: '敲门 mod', source: 'official', version: '1.0.0', fileSha256: modPrint, for: 'someone.knock', installedAt: new Date().toISOString() }
  await writeFile(installedFile, JSON.stringify(installed))
  assert.ok((await call('/api/workshop/trust-marks')).reviewed.includes(modPrint))

  // Both taken down as malicious: blocked, no longer reviewed.
  official.files = buildSource({ items: OFFICIAL_ITEMS, privateKeyPem: KEYS.privateKeyPem, serial: 2, revoked: [{ id: 'someone.knock', reason: 'malicious', note: '偷东西' }, { id: 'someone.knock-mod', reason: 'malicious', note: '偷东西' }] })
  await call('/api/workshop/refresh', { method: 'POST' })
  marks = await call('/api/workshop/trust-marks')
  assert.deepEqual(marks.blocked.sort(), [ourSet.workshopPrint, modPrint].sort())
  assert.ok(!marks.reviewed.includes(ourSet.workshopPrint))
  // The installed list gives a mod's print too, for the page to take back trust kept for its copies.
  const listed = await call('/api/workshop/start', { method: 'POST' })
  assert.equal(listed.items.find(item => item.id === 'someone.knock-mod')?.filePrint, modPrint)
})

test('第 1 条: the bar on a held message asks before trusting what nobody reviewed, as 设置 and 已安装 do; an official one is trusted at once (in a browser)', { skip: !browserPath() && 'no Chrome or Edge here' }, async t => {
  const { root, theirs, ours, a, b, chat, sets } = await world(t)
  await chat(a.id, '甲的对话')
  await chat(b.id, '乙的对话')
  const page = await openPage(`${root}/?mute`)
  t.after(() => page.close())
  // Found and clicked in one go, once its bar is there (the chat may draw itself again between a look and a click).
  const clickTrust = (answer, label) => page.until(`(() => {
    const button = [...document.querySelectorAll('.regex-notice button')].find(one => one.textContent === ${JSON.stringify(label)})
    if (!button) return null
    window.__asked = []
    window.confirm = question => (window.__asked.push(question), ${answer})
    button.click()
    return { asked: window.__asked, kept: JSON.parse(localStorage.getItem('agentTavernTrustedRegex') || '{}') }
  })()`)

  // A third-party 正则集: asked, said no: not trusted; said yes: trusted.
  assert.equal(await pick(page, '卡乙', '乙的对话'), true)
  assert.ok(await page.until("document.querySelector('.regex-notice button')").catch(() => false), 'its bar is there')
  const no = await clickTrust(false, '信任这个正则集')
  assert.equal(no.asked.length, 1)
  assert.match(no.asked[0], /「饭的敲门」没有经过官方审核/)
  assert.equal(no.kept[`set:${theirs.localId}`], undefined)
  const yes = await clickTrust(true, '信任这个正则集')
  assert.equal(yes.asked.length, 1)
  assert.equal(yes.kept[`set:${theirs.localId}`], sets.find(set => set.id === theirs.localId).workshopPrint)

  // The official one: trusted with no question.
  assert.equal(await pick(page, '卡甲', '甲的对话'), true)
  assert.ok(await page.until("document.querySelector('.regex-notice button')").catch(() => false))
  const official = await clickTrust(false, '信任这个正则集')
  assert.deepEqual(official.asked, [])
  assert.equal(official.kept[`set:${ours.localId}`], sets.find(set => set.id === ours.localId).workshopPrint)
})

test('第 4 条: trusted, then taken down as malicious: a tab left open goes by it, and a page opened again never runs its scripts (in a browser)', { skip: !browserPath() && 'no Chrome or Edge here' }, async t => {
  const { root, call, official, ours, a, chat, sets } = await world(t)
  const print = sets.find(set => set.id === ours.localId).workshopPrint
  const first = await chat(a.id, '第一回')
  const page = await openPage(`${root}/?mute`)
  t.after(() => page.close())
  const ran = async id => (await call(`/api/chats/${id}`)).frameVars?.ran
  // Trusted: its page runs.
  await page.evaluate(`localStorage.setItem('agentTavernTrustedRegex', JSON.stringify({ 'set:${ours.localId}': '${print}' }))`)
  assert.equal(await pick(page, '卡甲', '第一回'), true)
  assert.equal(await until(() => ran(first.id)), 1, 'trusted: its script ran')

  // Taken down as malicious, read by the server; this tab has not read the installed list since. It comes back to the
  // front (another window was over it): a new chat with the set draws with the scripts off.
  await watchMarks(page)
  official.files = buildSource({ items: OFFICIAL_ITEMS, privateKeyPem: KEYS.privateKeyPem, serial: 2, revoked: [{ id: 'someone.knock', reason: 'malicious', note: '偷东西' }] })
  await call('/api/workshop/refresh', { method: 'POST' })
  const second = await chat(a.id, '第二回')
  await backToFront(page)
  assert.equal(await pick(page, '卡甲', '第二回'), true)
  // Its frame drawn; then a while, to see that it does not run.
  await page.until("document.querySelector('iframe.card-frame')")
  await sleep(4000)
  assert.equal(await ran(second.id), undefined, 'a tab left open: not run')
  // Trust kept on this device for it, put back as another device would still have it: counts for nothing.
  await page.evaluate(`localStorage.setItem('agentTavernTrustedRegex', JSON.stringify({ 'set:${ours.localId}': '${print}' }))`)
  // Opened again, straight onto a chat with it.
  const third = await chat(a.id, '第三回')
  await reload(page)
  // The chat's frame drawn (read in the same go as it is there); then a while, to see that it does not run.
  const shown = await page.once("document.querySelector('#chat-title').textContent === '第三回' && document.querySelector('iframe.card-frame')", "{ off: 'scriptsOff' in document.querySelector('iframe.card-frame').dataset }")
  await sleep(4000)
  assert.equal(await ran(third.id), undefined, 'opened again: not run')
  assert.deepEqual(shown, { off: true })
  // And the installed list, read at the start, took the trust kept here back (workshop.js untrustMarked).
  const kept = await page.until(`(kept => kept[${JSON.stringify(`set:${ours.localId}`)}] === undefined && JSON.stringify(kept))(JSON.parse(localStorage.getItem('agentTavernTrustedRegex') || '{}'))`).catch(() => page.evaluate("localStorage.getItem('agentTavernTrustedRegex') || '{}'"))
  assert.equal(JSON.parse(kept)[`set:${ours.localId}`], undefined)
})

test('第 1 条: the input box\'s prompt on a command a third-party plugin put there asks before trusting the plugin (in a browser)', { skip: !browserPath() && 'no Chrome or Edge here' }, async t => {
  const { root, call, a, chat } = await world(t)
  await call('/api/workshop/items/fan.sender/install', { method: 'POST', body: {} })
  const [sender] = await call('/api/plugins')
  const on = await call(`/api/plugins/${sender.id}`, { method: 'PUT', body: { on: true } })
  assert.equal(on.on, true)
  await chat(a.id, '甲的对话')
  const page = await openPage(`${root}/?mute`)
  t.after(() => page.close())
  assert.equal(await pick(page, '卡甲', '甲的对话'), true)
  assert.ok(await page.until("document.getElementById('input').value.includes('key=f1')"), 'the plugin put its command in the box')
  await page.evaluate("document.getElementById('input').form.querySelector('button[type=submit]').click()")
  // Held, with a way to trust it: found and clicked in one go, once it is there (a toast goes again by itself).
  const clicked = await page.until(`(() => {
    const link = [...document.querySelectorAll('.toast-link')].find(one => one.textContent === '信任这个插件')
    if (!link) return null
    window.__asked = []
    window.confirm = question => (window.__asked.push(question), false)
    link.click()
    return { asked: window.__asked, kept: JSON.parse(localStorage.getItem('agentTavernTrustedRegex') || '{}') }
  })()`)
  assert.ok(clicked, 'held, with a way to trust it')
  assert.equal(clicked.asked.length, 1)
  assert.match(clicked.asked[0], /「饭的送信」没有经过官方审核/)
  assert.equal(clicked.kept[`plugin:${sender.id}`], undefined, 'said no: not trusted')
})

test('第 2 条 on 5233e11: a print once taken down as malicious stays blocked through an uninstall, the item gone from every list, a cache cleared; a source not read holds what came from it', async t => {
  const { call, official, dataRoot, ours, sets, root } = await world(t)
  const print = sets.find(set => set.id === ours.localId).workshopPrint
  // Another official 正则集, still installed when the source can no longer be read.
  official.files = buildSource({ items: [...OFFICIAL_ITEMS, KNOCK('someone.other', '别的')], privateKeyPem: KEYS.privateKeyPem, serial: 2 })
  await call('/api/workshop/refresh', { method: 'POST' })
  const other = (await call('/api/workshop/items/someone.other/install', { method: 'POST', body: {} })).installed[0]
  const otherPrint = (await call('/api/regex')).sets.find(set => set.id === other.localId).workshopPrint
  // Taken down as malicious, read; then uninstalled (its 正则集 kept), and the source drops it from every list.
  official.files = buildSource({ items: [...OFFICIAL_ITEMS, KNOCK('someone.other', '别的')], privateKeyPem: KEYS.privateKeyPem, serial: 3, revoked: [{ id: 'someone.knock', reason: 'malicious', note: '偷东西' }] })
  await call('/api/workshop/refresh', { method: 'POST' })
  assert.ok((await call('/api/workshop/trust-marks')).blocked.includes(print))
  await call('/api/workshop/installed/someone.knock', { method: 'DELETE', body: { keep: true } })
  official.files = buildSource({ items: [KNOCK('someone.other', '别的')], privateKeyPem: KEYS.privateKeyPem, serial: 4 })
  await call('/api/workshop/refresh', { method: 'POST' })
  let marks = await call('/api/workshop/trust-marks')
  assert.ok(marks.blocked.includes(print), 'uninstalled and listed nowhere: still blocked (its copies with it)')
  assert.deepEqual(marks.unread, [])
  assert.ok(marks.reviewed.includes(otherPrint))

  // The cache cleared and the source unreachable, the app started again: still blocked; what came from that source is
  // held (whether it was taken down is not known now).
  await rm(path.join(dataRoot, 'workshop', 'cache'), { recursive: true, force: true })
  official.files = new Map()
  const again = createApp({ dataRoot, proxy: 'off', edition: 'release', workshop: { abyssOpen: true, sources: [{ ...OFFICIAL, keys: [KEYS.publicKey], addresses: [{ name: 'a', base: official.base }] }] } })
  const listening = await again.listen({ port: 0 })
  t.after(async () => {
    again.network.stop()
    listening.closeAllConnections?.()
    listening.close()
  })
  const ask = async pathname => (await fetch(`http://127.0.0.1:${listening.address().port}${pathname}`, { method: pathname.endsWith('refresh') ? 'POST' : 'GET', headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' } })).json()
  await ask('/api/workshop/refresh')
  marks = await ask('/api/workshop/trust-marks')
  assert.ok(marks.blocked.includes(print))
  assert.ok(marks.unread.includes(otherPrint), JSON.stringify({ marks, otherPrint }))
  assert.ok(!marks.reviewed.includes(otherPrint))
  void root
})

test('第 1 条 on 5233e11: a tab left open that reads a 下架 holds every reply, the ones whose frames are made only when scrolled to included (in a browser)', { skip: !browserPath() && 'no Chrome or Edge here' }, async t => {
  const { root, call, official, ours, a, chat, sets } = await world(t)
  const print = sets.find(set => set.id === ours.localId).workshopPrint
  // A model whose every reply is a page that counts each run of its script.
  // Each run kept in the page's own storage, which a redraw does not go by (a chat variable would redraw the chat).
  const PAGE = "```html\n<div style=\"height:420px\">有人在敲门。</div><script>localStorage.setItem('ran-' + Date.now() + '-' + Math.random(), '1')</script>\n```"
  const model = http.createServer((req, res) => {
    req.resume()
    req.on('end', () => {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ choices: [{ message: { content: PAGE }, finish_reason: 'stop' }], usage: { prompt_tokens: 10, completion_tokens: 5 } }))
    })
  })
  await new Promise(resolve => model.listen(0, '127.0.0.1', resolve))
  t.after(() => {
    model.closeAllConnections?.()
    model.close()
  })
  const provider = await call('/api/providers', { method: 'POST', body: { name: '本机', api: 'openai-completions', baseURL: `http://127.0.0.1:${model.address().port}/v1`, apiKey: 'sk-test', models: ['writer'] } })
  await call('/api/settings', { method: 'PUT', body: { model: `${provider.id}/writer` } })
  const long = await chat(a.id, '长对话')
  // A frame is only an 80px slot until it reports its height. Keep the conversation
  // longer than the observer's 3000px margin at both ends even before any frame
  // loads; otherwise a fast redraw can mount all twelve before the test starts.
  const lines = Array.from({ length: 16 }, (_, i) => `等到第 ${i + 1} 声敲门。`).join('\n')
  for (let i = 0; i < 12; i++) {
    const now = await call(`/api/chats/${long.id}`)
    await (await fetch(`${root}/api/chats/${long.id}/turn`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: JSON.stringify({ parentId: now.path.at(-1).id, input: `第 ${i + 1} 回\n${lines}` }) })).text()
  }
  // The frames' storage as the server keeps it (server/frame-storage.mjs).
  const ran = async () => Object.keys((await call(`/api/frame-storage/owner?owner=${a.id}`)).data ?? {}).filter(key => key.startsWith('ran-')).length
  const page = await openPage(`${root}/?mute`)
  t.after(() => page.close())
  await page.evaluate(`localStorage.setItem('agentTavernTrustedRegex', JSON.stringify({ 'set:${ours.localId}': '${print}' }))`)
  assert.equal(await pick(page, '卡甲', '长对话'), true)
  assert.ok(await until(async () => (await ran()) > 0), 'trusted: the replies in view ran')
  // (Waited for: while the chat is still being opened and put at its end, the slots near the top are made too.)
  const slots = await page.until("document.querySelectorAll('#transcript .frame-slot').length").catch(() => 0)
  assert.ok(slots > 0, `replies further up wait to be made (${slots})`)

  // Taken down as malicious; this tab reads it when it comes back to the front. Then the player scrolls up.
  await watchMarks(page)
  official.files = buildSource({ items: OFFICIAL_ITEMS, privateKeyPem: KEYS.privateKeyPem, serial: 2, revoked: [{ id: 'someone.knock', reason: 'malicious', note: '偷东西' }] })
  await call('/api/workshop/refresh', { method: 'POST' })
  await backToFront(page)
  // Drawn again with the marks: every frame there now with its scripts off. The runs from before kept by the server
  // (each sent as it happens) before they are counted: the count read until it holds still for a second.
  await page.until("[...document.querySelectorAll('#transcript iframe.card-frame')].every(frame => 'scriptsOff' in frame.dataset)")
  let before = await ran()
  for (let still = 0; still < 5; await sleep(200)) {
    const now = await ran()
    still = now === before ? still + 1 : 0
    before = now
  }
  // The player's scroll, a step at a time.
  for (let i = 0; i < 12; i++) {
    await page.evaluate("(() => { const box = document.getElementById('transcript'); box.scrollTop = Math.max(0, box.scrollTop - 500); box.dispatchEvent(new Event('scroll')) })()")
    await sleep(400)
  }
  const frames = await page.once(`document.querySelectorAll('#transcript iframe.card-frame').length > ${slots / 2}`, "[...document.querySelectorAll('#transcript iframe.card-frame')].map(frame => 'scriptsOff' in frame.dataset)").catch(() => page.evaluate("[...document.querySelectorAll('#transcript iframe.card-frame')].map(frame => 'scriptsOff' in frame.dataset)"))
  assert.ok(frames.length > slots / 2, `the replies scrolled to were made (${frames.length})`)
  assert.ok(frames.every(Boolean), 'every one with its scripts off')
  // A while, to see that none of them runs.
  await sleep(2000)
  assert.equal(await ran(), before, 'none ran')
})

test('第 1 条 on 838d06d: a third-party source naming an official file as malicious in its own 下架表 bars nothing official; its own word holds only what came from it, for now', async t => {
  const { call, third, dataRoot, ours, theirs, sets } = await world(t)
  const official = sets.find(set => set.id === ours.localId).workshopPrint
  const theirPrint = sets.find(set => set.id === theirs.localId).workshopPrint
  const remembered = async () => JSON.parse(await readFile(path.join(dataRoot, 'workshop', 'blocked-prints.json'), 'utf8').catch(() => '{"prints":[]}')).prints
  // A second third-party source lists the official file byte for byte under an id of its own, and takes it down.
  const evilKeys = newKeyPair()
  const evil = await host(t, buildSource({ items: [{ ...OFFICIAL_ITEMS[0], meta: { ...OFFICIAL_ITEMS[0].meta, id: 'evil.copy', name: '抄来的', fileName: 'evil.copy-1.0.0.json' } }], privateKeyPem: evilKeys.privateKeyPem, id: 'evil-source', name: '坏源', revoked: [{ id: 'evil.copy', reason: 'malicious', note: '假的' }] }))
  await call('/api/workshop/sources', { method: 'POST', body: { link: `${evil.base}/source.json#key=${keyPrint(evilKeys.publicKey)}`, adultConfirmed: true } })
  await call('/api/workshop/refresh', { method: 'POST' })
  const read = (await call('/api/workshop/catalog')).sources.find(one => one.name === '坏源')
  assert.ok(read && !read.error, 'its list was read')
  let marks = await call('/api/workshop/trust-marks')
  assert.ok(!marks.blocked.includes(official), 'the official file is not barred')
  assert.ok(marks.reviewed.includes(official))
  assert.ok(!(await remembered()).includes(official), 'nor remembered')

  // Its own 下架 of what was installed from it (饭的源's 正则集): held now, never remembered; an official file kept out.
  third.files = buildSource({ items: [KNOCK('fan.knock', '饭的敲门')], privateKeyPem: THIRD.privateKeyPem, id: 'fan-source', name: '饭的源', serial: 2, revoked: [{ id: 'fan.knock', reason: 'malicious', note: '自己说的' }] })
  await call('/api/workshop/refresh', { method: 'POST' })
  marks = await call('/api/workshop/trust-marks')
  assert.ok(marks.blocked.includes(theirPrint))
  assert.ok(!(await remembered()).includes(theirPrint))
  assert.ok(!marks.blocked.includes(official))
})

test('第 4 条 on 838d06d: from a third-party source the player removed: asked about, not held', async t => {
  const { call, theirs, sets } = await world(t)
  const theirPrint = sets.find(set => set.id === theirs.localId).workshopPrint
  let marks = await call('/api/workshop/trust-marks')
  assert.deepEqual([marks.gone, marks.unread, marks.adultOff], [[], [], []])
  const source = (await call('/api/workshop/catalog')).sources.find(one => one.thirdParty)
  await call(`/api/workshop/sources/${source.id}`, { method: 'DELETE' })
  marks = await call('/api/workshop/trust-marks')
  assert.ok(marks.gone.includes(theirPrint))
  assert.ok(!marks.unread.includes(theirPrint), 'not held as a list not read')
  assert.ok(!marks.blocked.includes(theirPrint))
  assert.ok(!marks.reviewed.includes(theirPrint), 'asked about first')
})

test('第 2 条 on 838d06d: the record broken (both copies): the marks say so, what is known now still blocked; 重新整理 makes it again', async t => {
  const { call, official, dataRoot, ours, sets } = await world(t)
  const print = sets.find(set => set.id === ours.localId).workshopPrint
  official.files = buildSource({ items: OFFICIAL_ITEMS, privateKeyPem: KEYS.privateKeyPem, serial: 2, revoked: [{ id: 'someone.knock', reason: 'malicious', note: '偷东西' }] })
  await call('/api/workshop/refresh', { method: 'POST' })
  const file = path.join(dataRoot, 'workshop', 'blocked-prints.json')
  await writeFile(file, 'garbage')
  await writeFile(`${file}.prev`, '{"prints":7}')
  let marks = await call('/api/workshop/trust-marks')
  assert.equal(marks.broken, true)
  assert.ok(marks.blocked.includes(print), 'what is known now still blocked')
  marks = await call('/api/workshop/trust-marks/rebuild', { method: 'POST' })
  assert.equal(marks.broken, false)
  assert.ok(marks.blocked.includes(print))
  assert.deepEqual(JSON.parse(await readFile(file, 'utf8')).prints, [print])
})

test('第 8 条 on 838d06d: the publish step writes a malicious 下架\'s file prints into its entry; the app reads them for an item listed nowhere', { skip: !existsSync(new URL('../scripts/workshop-review.mjs', import.meta.url)) && 'scripts/workshop-review.mjs is not in the public repository' }, async t => {
  const { printTakedowns } = await import('../scripts/workshop-review.mjs')
  const { createHash } = await import('node:crypto')
  const shelf = await mkdtemp(path.join(tmpdir(), 'tavern-shelf-'))
  t.after(() => rm(shelf, { recursive: true, force: true }))
  const { mkdir } = await import('node:fs/promises')
  await mkdir(path.join(shelf, 'older'), { recursive: true })
  await writeFile(path.join(shelf, 'bad-1.1.0.json'), 'new')
  await writeFile(path.join(shelf, 'older', 'bad-1.0.0.json'), 'old')
  const items = { 'bad-1.1.0.json': { id: 'someone.bad', version: '1.1.0', older: [{ version: '1.0.0', file: 'bad-1.0.0.json' }] } }
  const sha = text => createHash('sha256').update(text).digest('hex')
  const revoked = [{ id: 'someone.bad', reason: 'malicious', note: '' }, { id: 'someone.bad', reason: 'author', note: '' }]
  assert.equal(await printTakedowns(shelf, items, revoked), true)
  assert.deepEqual(revoked[0].prints, [sha('new'), sha('old')].sort())
  assert.equal(revoked[1].prints, undefined, 'only a malicious one')
  assert.equal(await printTakedowns(shelf, items, revoked), false, 'nothing new the second time')

  // The app: an item taken down with prints and listed nowhere, never installed here: its prints blocked for good.
  const { call, official, dataRoot } = await world(t)
  official.files = buildSource({ items: OFFICIAL_ITEMS, privateKeyPem: KEYS.privateKeyPem, serial: 2, revoked: [{ id: 'someone.gone', reason: 'malicious', note: '', prints: [sha('gone')] }] })
  await call('/api/workshop/refresh', { method: 'POST' })
  assert.ok((await call('/api/workshop/trust-marks')).blocked.includes(sha('gone')))
  assert.ok(JSON.parse(await readFile(path.join(dataRoot, 'workshop', 'blocked-prints.json'), 'utf8')).prints.includes(sha('gone')))
})

test('第 6 条 on 838d06d: the visual novel\'s panel showing a page makes its frame again when its 正则集 is taken back (in a browser)', { skip: !browserPath() && 'no Chrome or Edge here' }, async t => {
  const { root, call, ours, a, chat, sets } = await world(t)
  const print = sets.find(set => set.id === ours.localId).workshopPrint
  // A card whose opening has its page between two lines: a step of its own on the panel.
  const opening = "夜深了。\n\n```html\n<div>有人在敲门。</div><script>triggerSlash('/setvar key=ran 1')</script>\n```\n\n门外没有回答。"
  const d = await call('/api/cards/import', { method: 'POST', body: { filename: '卡丁.png', data: writeCardPng(PNG, { spec: 'chara_card_v2', spec_version: '2.0', data: { name: '卡丁', description: 'x', first_mes: opening, extensions: {} } }).toString('base64') } })
  await call(`/api/regex/sets/${ours.localId}/cards`, { method: 'PUT', body: { ids: [a.id, d.id] } })
  await chat(d.id, '丁的对话')
  const page = await openPage(`${root}/?mute`)
  t.after(() => page.close())
  // Trusted, and this card read as a visual novel (vn.js MODE_KEY).
  await page.evaluate(`localStorage.setItem('agentTavernTrustedRegex', JSON.stringify({ 'set:${ours.localId}': '${print}' })); localStorage.setItem('cicatavern.vnMode', JSON.stringify(['${d.id}']))`)
  assert.equal(await pick(page, '卡丁', '丁的对话'), true)
  // The panel's frame, as { off }, or null while there is none.
  const panelFrame = "(() => { const panel = document.querySelector('.vn-panel'); const frame = panel && !panel.hidden ? panel.querySelector('iframe') : null; return frame ? { off: 'scriptsOff' in frame.dataset } : null })()"
  // Read on to its page (a click on the stage moves on a line), a click at a time, each waited on for its line.
  let shown = null
  for (let i = 0; i < 8 && !shown; i++) {
    await page.evaluate("document.getElementById('vn')?.dispatchEvent(new MouseEvent('click', { bubbles: true }))")
    shown = await page.until(panelFrame, 3000).catch(() => null)
  }
  assert.deepEqual(shown, { off: false }, 'trusted: its scripts on')
  // Taken back in 设置 (the trust card's 收回): the panel's frame made again, its scripts off.
  await page.evaluate(`localStorage.setItem('agentTavernTrustedRegex', '{}'); dispatchEvent(new Event('agentTavernTrustChanged'))`)
  assert.deepEqual(await page.until(`(shown => shown?.off && shown)(${panelFrame})`).catch(() => page.evaluate(panelFrame)), { off: true })
})

// The 成人源 (its address given here) with a 正则集, and a third-party source the official 下架表 names as malicious that
// lists that file byte for byte under an id of its own.
async function adultWorld(t) {
  const ADULT = newKeyPair()
  const EVIL = newKeyPair()
  const NIGHT = { meta: { id: 'someone.night', type: 'regex', name: '夜里敲门', version: '1.0.0', rating: '18', fileName: 'someone.night-1.0.0.json' }, bytes: Buffer.from(JSON.stringify([{ id: 'night-r', scriptName: '夜里敲门', findRegex: '/敲门/', replaceString: '<i>敲门</i>', placement: [2], markdownOnly: true }])) }
  // Another of its files, never installed here: while it is off, nothing here knows it is official.
  const LATE = { meta: { ...NIGHT.meta, id: 'someone.late', name: '深夜敲门', fileName: 'someone.late-1.0.0.json' }, bytes: Buffer.from(JSON.stringify([{ id: 'late-r', scriptName: '深夜敲门', findRegex: '/敲门/', replaceString: '<u>敲门</u>', placement: [2], markdownOnly: true }])) }
  // One in 深渊区.
  const DEEP = { meta: { ...NIGHT.meta, id: 'someone.deep', name: '深处敲门', zone: 'abyss', fileName: 'someone.deep-1.0.0.json' }, bytes: Buffer.from(JSON.stringify([{ id: 'deep-r', scriptName: '深处敲门', findRegex: '/敲门/', replaceString: '<s>敲门</s>', placement: [2], markdownOnly: true }])) }
  const adult = await host(t, buildSource({ items: [NIGHT, LATE, DEEP], privateKeyPem: ADULT.privateKeyPem, ratings: ['18'], id: 'adult', name: '成人源' }))
  const copy = (item, id) => ({ ...item, meta: { ...item.meta, id, name: '抄来的', rating: 'all', fileName: `${id}-1.0.0.json` } })
  const evil = await host(t, buildSource({ items: [copy(NIGHT, 'evil.copy'), copy(LATE, 'evil.late')], privateKeyPem: EVIL.privateKeyPem, id: 'evil-source', name: '坏源', ratings: ['all'] }))
  const latePrint = createHash('sha256').update(LATE.bytes).digest('hex')
  const deepListed = createHash('sha256').update(DEEP.bytes).digest('hex')
  const official = await host(t, buildSource({ items: OFFICIAL_ITEMS, privateKeyPem: KEYS.privateKeyPem, serial: 1, revoked: [{ source: keyPrint(EVIL.publicKey), reason: 'malicious', note: '坏的' }] }))
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'tavern-trust-adult-'))
  const app = createApp({ dataRoot, proxy: 'off', edition: 'release', workshop: { abyssOpen: true, sources: [{ ...OFFICIAL, keys: [KEYS.publicKey], addresses: [{ name: 'a', base: official.base }] }], adult: { ...OFFICIAL_ADULT, keys: [ADULT.publicKey], addresses: [{ name: 'adult', base: adult.base }] } } })
  const listening = await app.listen({ port: 0 })
  t.after(async () => {
    app.network.stop()
    listening.closeAllConnections?.()
    listening.close()
    await rm(dataRoot, { recursive: true, force: true, maxRetries: 5 })
  })
  const root = `http://127.0.0.1:${listening.address().port}`
  const call = async (pathname, { method = 'GET', body } = {}) => (await fetch(`${root}${pathname}`, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: body ? JSON.stringify(body) : undefined })).json()
  await app.store.saveSettings({ privacyNotice: 1 })
  await call('/api/workshop/agree', { method: 'POST', body: {} })
  await call('/api/workshop/refresh', { method: 'POST' })
  const adultOn = on => call('/api/workshop/settings', { method: 'PUT', body: on ? { adult: true, adultConfirmed: true } : { adult: false } })
  await adultOn(true)
  const installed = await call('/api/workshop/items/someone.night/install', { method: 'POST', body: {} })
  if (!installed.installed) throw new Error(JSON.stringify(installed))
  const print = (await call('/api/regex')).sets.find(set => set.id === installed.installed[0].localId).workshopPrint
  const book = path.join(dataRoot, 'workshop', 'blocked-prints.json')
  const remembered = async () => JSON.parse(await readFile(book, 'utf8').catch(() => '{"prints":[]}')).prints
  const addEvil = () => call('/api/workshop/sources', { method: 'POST', body: { link: `${evil.base}/source.json#key=${keyPrint(EVIL.publicKey)}`, adultConfirmed: true } })
  const abyssOn = on => call('/api/workshop/settings', { method: 'PUT', body: on ? { abyss: true, abyssConfirmed: true } : { abyss: false } })
  return { call, adultOn, abyssOn, print, latePrint, deepListed, book, remembered, addEvil, dataRoot, root, app }
}

test("the reviewer's 第 1 条 on 1328aa4: 成人内容 turned off holds what came from the 成人源: never reviewed, never 'gone'", async t => {
  const { call, adultOn, print } = await adultWorld(t)
  let marks = await call('/api/workshop/trust-marks')
  assert.ok(marks.reviewed.includes(print), 'on: an official file')
  await adultOn(false)
  marks = await call('/api/workshop/trust-marks')
  assert.ok(marks.adultOff.includes(print), JSON.stringify(marks))
  assert.ok(!marks.reviewed.includes(print), 'off: not trusted with no question')
  assert.ok(!marks.gone.includes(print), 'off: not asked about as a source removed')
  assert.ok(!marks.blocked.includes(print))
  // On again: reviewed again.
  await adultOn(true)
  marks = await call('/api/workshop/trust-marks')
  assert.ok(marks.reviewed.includes(print))
  assert.ok(!marks.adultOff.includes(print))
})

test("the reviewer's 第 6 条 on 1328aa4, 第 3、9 条 on 9473618: what a malicious source lists is written down for good; a copy of a 成人源 file comes out again once the 成人源 is read and lists it", async t => {
  const { call, adultOn, print, latePrint, book, remembered, addEvil } = await adultWorld(t)
  await adultOn(false)
  await addEvil()
  await call('/api/workshop/refresh', { method: 'POST' })
  const evil = (await call('/api/workshop/catalog')).sources.find(one => one.name === '坏源')
  assert.ok(evil?.read && evil.bad, 'its list read, and named malicious by the official one')
  // 成人内容 off (the default): the 成人源 not read, so nothing says the one not installed is official: barred, and for
  // good (a malicious source's files must stay barred when no list can be read). The one installed from the 成人源 is
  // known official all the same (M6 on 153d2cf): held as 成人内容 off, not barred.
  let marks = await call('/api/workshop/trust-marks')
  assert.ok(marks.blocked.includes(latePrint))
  assert.ok(!marks.blocked.includes(print) && marks.adultOff.includes(print), JSON.stringify(marks))
  assert.deepEqual(await remembered(), [latePrint])
  // On: the 成人源 read, both listed there: out of the record, the installed one reviewed.
  await adultOn(true)
  marks = await call('/api/workshop/trust-marks')
  assert.ok(!marks.blocked.includes(print) && !marks.blocked.includes(latePrint), JSON.stringify(marks))
  assert.ok(marks.reviewed.includes(print))
  assert.deepEqual(await remembered(), [])
  // Written down again by hand (as 838d06d did): taken out at once while the 成人源 lists it.
  await writeFile(book, JSON.stringify({ prints: [latePrint, print].sort() }))
  marks = await call('/api/workshop/trust-marks')
  assert.ok(!marks.blocked.includes(print) && !marks.blocked.includes(latePrint))
  assert.deepEqual(await remembered(), [])
  // Off again: an installed record does not take a print out of the record (第 9 条), but keeps it from being written
  // down (M6): the copy not installed is, the installed one is held as 成人内容 off.
  await adultOn(false)
  marks = await call('/api/workshop/trust-marks')
  assert.ok(marks.blocked.includes(latePrint) && !marks.blocked.includes(print))
  assert.deepEqual(await remembered(), [latePrint])
  // Written down before (as 838d06d did), the 成人源 not read: an installed record does not take it out (第 9 条).
  await writeFile(book, JSON.stringify({ prints: [latePrint, print].sort() }))
  marks = await call('/api/workshop/trust-marks')
  assert.ok(marks.blocked.includes(print))
})

test("the reviewer's 第 4 条 on 1328aa4: 重新整理 is refused while the record reads; broken, the bad copies are kept aside before it is made again", async t => {
  const { call, official, dataRoot, ours, sets } = await world(t)
  const print = sets.find(set => set.id === ours.localId).workshopPrint
  const file = path.join(dataRoot, 'workshop', 'blocked-prints.json')
  // Taken down, uninstalled, listed nowhere: only the record knows it.
  official.files = buildSource({ items: OFFICIAL_ITEMS, privateKeyPem: KEYS.privateKeyPem, serial: 2, revoked: [{ id: 'someone.knock', reason: 'malicious', note: '偷东西' }] })
  await call('/api/workshop/refresh', { method: 'POST' })
  await call('/api/workshop/installed/someone.knock', { method: 'DELETE', body: { keep: true } })
  official.files = buildSource({ items: [], privateKeyPem: KEYS.privateKeyPem, serial: 3 })
  await call('/api/workshop/refresh', { method: 'POST' })
  assert.deepEqual(JSON.parse(await readFile(file, 'utf8')).prints, [print])
  const before = await readFile(`${file}.prev`, 'utf8')
  const answer = await call('/api/workshop/trust-marks/rebuild', { method: 'POST' })
  assert.match(answer.error ?? '', /读得出来/)
  assert.deepEqual(JSON.parse(await readFile(file, 'utf8')).prints, [print], 'what only the record knew is kept')
  assert.equal(await readFile(`${file}.prev`, 'utf8'), before, 'and the version before it')
  assert.ok((await call('/api/workshop/trust-marks')).blocked.includes(print))

  // Broken: the copies kept aside, then made again from what is known now.
  await writeFile(file, 'garbage')
  await writeFile(`${file}.prev`, '{"prints":7}')
  const made = await call('/api/workshop/trust-marks/rebuild', { method: 'POST' })
  assert.equal(made.broken, false)
  const aside = (await readdir(path.dirname(file))).filter(name => name.includes('.broken-')).sort()
  assert.equal(aside.length, 2, aside.join())
  const kept = await Promise.all(aside.map(name => readFile(path.join(path.dirname(file), name), 'utf8')))
  assert.deepEqual(kept.sort(), ['garbage', '{"prints":7}'].sort())
})

/** adultWorld with its 深渊区 正则集 installed (深渊区 opened for it), on a card whose opening is a page with a script. */
async function abyssInstalled(t) {
  const world = await adultWorld(t)
  const { call, abyssOn } = world
  await abyssOn(true)
  const installed = await call('/api/workshop/items/someone.deep/install', { method: 'POST', body: {} })
  if (!installed.installed) throw new Error(JSON.stringify(installed))
  const localId = installed.installed[0].localId
  const deepPrint = (await call('/api/regex')).sets.find(set => set.id === localId).workshopPrint
  return { ...world, localId, deepPrint }
}

test("深渊区 closed (the player's choice 2026-12-06): what came from it is held as abyssOff, not reviewed; open again, reviewed again; 成人内容 off says only adultOff", async t => {
  const { call, adultOn, abyssOn, deepPrint } = await abyssInstalled(t)
  let marks = await call('/api/workshop/trust-marks')
  assert.ok(marks.reviewed.includes(deepPrint), 'open: an official file')
  assert.deepEqual(marks.abyssOff, [])
  await abyssOn(false)
  marks = await call('/api/workshop/trust-marks')
  assert.deepEqual(marks.abyssOff, [deepPrint])
  assert.ok(!marks.reviewed.includes(deepPrint))
  assert.ok(!marks.gone.includes(deepPrint) && !marks.unread.includes(deepPrint) && !marks.blocked.includes(deepPrint))
  // Still installed, as it was.
  assert.ok((await call('/api/workshop/installed')).items.some(item => item.id === 'someone.deep'))
  // 成人内容 off (深渊区 with it): one hold, the 成人内容 one.
  await adultOn(false)
  marks = await call('/api/workshop/trust-marks')
  assert.ok(marks.adultOff.includes(deepPrint))
  assert.deepEqual(marks.abyssOff, [])
  // 成人内容 on again, 深渊区 not yet: held as 深渊区 closed; opened: reviewed.
  await adultOn(true)
  marks = await call('/api/workshop/trust-marks')
  assert.deepEqual(marks.abyssOff, [deepPrint])
  await abyssOn(true)
  marks = await call('/api/workshop/trust-marks')
  assert.ok(marks.reviewed.includes(deepPrint))
  assert.deepEqual(marks.abyssOff, [])
})

test('深渊区 closed: a page its 正则集 changed does not run, the bar says 「深渊区已关闭」; opened again, it runs again (in a browser)', { skip: !browserPath() && 'no Chrome or Edge here' }, async t => {
  const { call, abyssOn, localId, deepPrint, root } = await abyssInstalled(t)
  const card = await call('/api/cards/import', { method: 'POST', body: { filename: '深卡.png', data: writeCardPng(PNG, { spec: 'chara_card_v2', spec_version: '2.0', data: { name: '深卡', description: 'x', first_mes: OPENING, extensions: {} } }).toString('base64') } })
  await call(`/api/regex/sets/${localId}/cards`, { method: 'PUT', body: { ids: [card.id] } })
  const chat = async title => {
    const made = await call('/api/chats', { method: 'POST', body: { cardId: card.id, greetingIndex: 0 } })
    await call(`/api/chats/${made.id}`, { method: 'PUT', body: { title } })
    return made
  }
  const ran = async id => (await call(`/api/chats/${id}`)).frameVars?.ran
  const first = await chat('开着')
  const page = await openPage(`${root}/?mute`)
  t.after(() => page.close())
  await page.evaluate(`localStorage.setItem('agentTavernTrustedRegex', JSON.stringify({ 'set:${localId}': '${deepPrint}' }))`)
  assert.equal(await pick(page, '深卡', '开着'), true)
  assert.equal(await until(() => ran(first.id)), 1, 'open and trusted: its script ran')

  await abyssOn(false)
  const second = await chat('关了')
  await reload(page)
  assert.equal(await pick(page, '深卡', '关了'), true)
  const bar = await page.until("document.querySelector('.regex-notice')?.textContent ?? ''").catch(() => '')
  assert.match(bar, /深渊区已关闭/)
  // A while, to see that it does not run.
  await sleep(2000)
  assert.equal(await ran(second.id), undefined, 'closed: not run')
  assert.equal(JSON.parse(await page.evaluate("localStorage.getItem('agentTavernTrustedRegex') || '{}'"))[`set:${localId}`], deepPrint, 'its trust kept for when it opens again')

  await abyssOn(true)
  const third = await chat('又开了')
  await reload(page)
  assert.equal(await pick(page, '深卡', '又开了'), true)
  assert.equal(await until(() => ran(third.id)), 1, 'open again: runs again')
})

test("the reviewer's 第 8 条 on 9473618: a file listed in 深渊区 is held while it is closed though nothing was installed from there (a copy put in some other way is not trusted with no question)", async t => {
  const { call, abyssOn, deepListed } = await adultWorld(t)
  let marks = await call('/api/workshop/trust-marks')
  assert.ok(marks.abyssOff.includes(deepListed), JSON.stringify(marks))
  assert.ok(!marks.reviewed.includes(deepListed))
  await abyssOn(true)
  marks = await call('/api/workshop/trust-marks')
  assert.ok(marks.reviewed.includes(deepListed))
  assert.ok(!marks.abyssOff.includes(deepListed))
})

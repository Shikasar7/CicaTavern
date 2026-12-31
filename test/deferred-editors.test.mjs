import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { normalizeCard } from '../server/cards.mjs'
import { createChat } from '../server/chats.mjs'
import { browserPath, openPage } from './browser-page.mjs'

const browser = { skip: !browserPath() && 'no Chrome or Edge here' }

async function fixture(t, intercept, { early = false } = {}) {
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'tavern-deferred-'))
  const app = createApp({ dataRoot, proxy: 'off', edition: 'release' })
  const server = await app.listen({ port: 0 })
  let page
  t.after(async () => {
    await page?.close()
    app.network.stop()
    server.closeAllConnections()
    server.close()
    await rm(dataRoot, { recursive: true, force: true, maxRetries: 5 })
  })
  await app.store.saveSettings({ privacyNotice: 1 })
  const ids = []
  for (const name of ['Alpha', 'Beta']) {
    const card = normalizeCard({ spec: 'chara_card_v2', data: { name, description: 'fixture', first_mes: 'Hello' } })
    card.hasAvatar = true
    await app.store.saveCard(card, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64'))
    await createChat(app.store, card.id)
    ids.push(card.id)
  }
  const [serve] = server.listeners('request')
  server.off('request', serve)
  server.on('request', (req, res) => intercept(req, res, () => serve.call(server, req, res)))
  page = await openPage(`http://127.0.0.1:${server.address().port}/?mute`)
  if (!early) await page.until("document.querySelector('#input:enabled') && document.querySelector('#card-list .active')")
  return { page, ids }
}

const publish = id => `dispatchEvent(new CustomEvent('cicatavern:publish', {detail:{type:'card',localId:'${id}'}}))`
const loading = "document.querySelector('#toast:not([hidden]) button')?.textContent === '取消'"
const switching = "document.querySelector('#toast:not([hidden])')?.textContent.includes('正在切换角色卡')"

test('发布: lazy import retries a rejected URL; cancellation, switching and rapid clicks keep only the last target', browser, async t => {
  const imports = [], targets = []
  let resume
  const { page, ids } = await fixture(t, (req, res, next) => {
    if (req.url.startsWith('/workshop-publish.js')) {
      imports.push(req.url)
      if (imports.length === 1) return res.writeHead(503).end()
      resume = next
      return
    }
    const pack = /^\/api\/cards\/([^/]+)\/pack$/.exec(req.url)
    if (pack) targets.push(pack[1])
    next()
  })
  const active = await page.evaluate("document.querySelector('#card-list .active').dataset.id")
  assert.deepEqual(imports, [])
  await page.evaluate(publish(ids[0]))
  await page.until("document.querySelector('#toast button')?.textContent === '再试一次'")
  await page.click('#toast button')
  await page.until(loading)
  await page.click('#toast button')
  await page.evaluate(publish(ids[1]))
  await page.until(loading)
  const other = ids.find(id => id !== active)
  await page.click(`#card-list li[data-id="${other}"]`)
  await page.until(`document.querySelector('#card-list li.active[data-id="${other}"]')`)
  // The loading notice gives way to the reason no window came.
  await page.until(switching + " && !document.querySelector('#toast .toast-link')")
  await page.evaluate(publish(ids[1]) + ';' + publish(ids[0]))
  await page.until(loading)
  assert.equal(imports.length, 2)
  assert.notEqual(imports[0], imports[1])
  resume()
  await page.until("document.querySelector('.ws-publish[open] .ws-preview')")
  assert.deepEqual(targets, [ids[0]])
})

test('发布: Escape during import never opens a window later, and does not poison the next open', browser, async t => {
  let resume
  const { page, ids } = await fixture(t, (req, res, next) => {
    if (req.url === '/workshop-publish.js') resume = next
    else next()
  })
  await page.evaluate(publish(ids[0]))
  await page.until(loading)
  await page.evaluate("dispatchEvent(new KeyboardEvent('keydown',{ key:'Escape' }))")
  await page.until("document.querySelector('#toast').hidden")
  resume()
  await page.evaluate("import('/workshop-publish.js').then(() => new Promise(resolve => requestAnimationFrame(() => resolve(true))))")
  assert.equal(await page.evaluate("!!document.querySelector('.ws-publish[open]')"), false)
  await page.evaluate(publish(ids[1]))
  await page.until("document.querySelector('.ws-publish[open] .ws-preview')")
})

const menu = async (page, id, title) => {
  await page.click(`#card-list li[data-id="${id}"] .item-more`)
  await page.clickWhen(`[...document.querySelectorAll('.pop-menu button')].find(b => b.textContent.includes('${title}'))`)
}

test('普通对话: no editor imports, even with a background job; each editor loads separately', browser, async t => {
  const editors = []
  let polls = 0
  const { page, ids } = await fixture(t, (req, res, next) => {
    if (/^\/(card-edit|forge|media-roster|workshop-publish|gallery)\.js/.test(req.url)) editors.push(req.url)
    if (req.url === '/api/forge' && req.method === 'GET' && ++polls <= 2) {
      const job = { id: 'fixture', title: 'Writing', busy: polls === 1 }
      return res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify([job]))
    }
    next()
  })
  await page.until("document.querySelector('.forge-chip:not([hidden]) .forge-chip-text')?.textContent.includes('Writing')")
  await page.until("document.querySelector('.forge-chip.done:not([hidden])')", 8000)
  assert.deepEqual(editors, [])
  await menu(page, ids[0], '修改角色卡')
  await page.until("document.querySelector('#card-edit-dialog[open] button')")
  assert.deepEqual(editors, ['/card-edit.js'])
  await page.evaluate("document.querySelector('#card-edit-dialog').close()")
  await menu(page, ids[1], '角色名册')
  await page.until("document.querySelector('#media-dialog[open] .roster-tools')")
  assert.deepEqual(editors, ['/card-edit.js', '/media-roster.js'])
  await page.evaluate("document.querySelector('#media-dialog').close()")
  await page.click('#forge-open')
  await page.until("document.querySelector('#forge-dialog[open] button')")
  assert.deepEqual(editors, ['/card-edit.js', '/media-roster.js', '/forge.js'])
  await page.evaluate("document.querySelector('#forge-dialog').close()")
  await page.click('#open-gallery')
  await page.until("document.querySelector('.gallery[open] button')")
  assert.deepEqual(editors, ['/card-edit.js', '/media-roster.js', '/forge.js', '/gallery.js'])
})

test('发布: a custom event before startup selection retains its own target', { ...browser, timeout: 60000 }, async t => {
  let release, held = false
  const cards = new Promise(resolve => { release = resolve })
  const targets = []
  const { page, ids } = await fixture(t, (req, res, next) => {
    if (req.url === '/api/cards' && !held) {
      held = true
      release(next)
      return
    }
    const pack = /^\/api\/cards\/([^/]+)\/pack$/.exec(req.url)
    if (pack) targets.push(pack[1])
    next()
  }, { early: true })
  await page.evaluate(publish(ids[0]))
  const resume = await cards
  resume()
  await page.until("document.querySelector('.ws-publish[open] .ws-preview')")
  assert.deepEqual(targets, [ids[0]])
})

// Hold one request in the local test server. Wait for the browser to finish
// reading it and reach another paint before checking that no old dialog opened.
async function heldEditors(t) {
  let gate
  const fixtureData = await fixture(t, (req, res, next) => {
    if (gate?.method === req.method && req.url === gate.path && !gate.next) {
      gate.next = next
      gate.hit()
    } else next()
  })
  const { page } = fixtureData
  async function hold(path, method = 'GET') {
    const count = `performance.getEntriesByName(location.origin + '${path}').length`
    const before = await page.evaluate(count)
    let hit
    const arrived = new Promise(resolve => { hit = resolve })
    gate = { path, method, hit }
    return { arrived, async release() {
      const { next } = gate
      gate = null
      next()
      await page.until(`${count} > ${before}`)
      await page.evaluate('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))')
    } }
  }
  return { ...fixtureData, hold }
}

test('edit reads: switching away and back, opening another editor or cancelling cannot revive a stale window', { ...browser, timeout: 60000 }, async t => {
  const { page, ids, hold } = await heldEditors(t)
  const current = await page.evaluate("document.querySelector('#card-list .active').dataset.id")
  const target = ids.find(id => id !== current)
  const edit = async () => {
    const gate = await hold(`/api/cards/${target}/edit`)
    await menu(page, target, '修改角色卡')
    await gate.arrived
    return gate
  }
  const pick = async id => {
    await page.click(`#card-list li[data-id="${id}"]`)
    await page.until(`document.querySelector('#card-list li.active[data-id="${id}"]') && document.querySelector('#transcript[aria-busy=false]')`)
  }
  const isOpen = () => page.evaluate("document.querySelector('#card-edit-dialog').open")
  const first = await edit()
  await pick(target)
  await pick(current)
  await first.release()
  assert.equal(await isOpen(), false)

  const second = await edit()
  await menu(page, current, '角色名册')
  await page.until("document.querySelector('#media-dialog[open] .roster-tools')")
  await second.release()
  assert.equal(await isOpen(), false)
  await page.evaluate("document.querySelector('#media-dialog').close()")

  const third = await edit()
  await page.until(loading)
  await page.click('#toast button')
  await third.release()
  assert.equal(await isOpen(), false)
  await menu(page, target, '修改角色卡')
  await page.until("document.querySelector('#card-edit-dialog[open] .ce-name')")
  assert.equal(await page.evaluate("document.querySelector('.ce-name').value"), ids.indexOf(target) === 0 ? 'Alpha' : 'Beta')
})

test('media: a pending save keeps its original roster and does not clean the next card’s form', { ...browser, timeout: 60000 }, async t => {
  const { page, ids, hold } = await heldEditors(t)
  const roster = async (id, name) => {
    await menu(page, id, '角色名册')
    await page.clickWhen("[...document.querySelectorAll('#media-dialog[open] button')].find(b => b.textContent === '添加角色')")
    await page.evaluate(`(() => {
      const form = document.querySelector('#media-form')
      const input = [...form.querySelectorAll('.roster-entry [data-field=name]')].at(-1)
      input.value = '${name}'
      input.dispatchEvent(new Event('input', { bubbles: true }))
      form.elements.style.value = '${name}'
      form.elements.style.dispatchEvent(new Event('input', { bubbles: true }))
    })()`)
  }
  await roster(ids[0], 'RosterA')
  const save = await hold('/api/media/settings', 'PUT')
  await page.click('#media-dialog .menu-foot .primary')
  await save.arrived
  await page.evaluate("document.querySelector('#media-dialog').close()")
  await roster(ids[1], 'RosterB')
  const dirty = "!!document.querySelector('#media-dialog .menu-foot .primary.pending')"
  await page.until(dirty)
  await save.release()
  await page.until(`fetch('/api/cards/${ids[0]}/media').then(r => r.json()).then(m => m.roster.length > 0)`)
  const read = id => page.evaluate(`fetch('/api/cards/${id}/media').then(r => r.json()).then(m => m.roster.map(x => x.name))`)
  assert.deepEqual(await read(ids[0]), ['RosterA'])
  assert.deepEqual(await read(ids[1]), [])
  assert.equal(await page.evaluate(dirty), true)
})

test('roster dirty state: ignore search, track add, field edits, wardrobe and edits during save', { ...browser, timeout: 60000 }, async t => {
  const { page, ids, hold } = await heldEditors(t)
  const dirty = () => page.evaluate("!!document.querySelector('#media-dialog .menu-foot .primary.pending')")
  const button = label => page.clickWhen(`[...document.querySelectorAll('#media-dialog[open] button')].find(b => b.textContent === '${label}')`)
  const input = (selector, text) => page.evaluate(`(() => {
    const field = document.querySelector('#media-form ' + '${selector}')
    field.value = '${text}'
    field.dispatchEvent(new Event('input', { bubbles: true }))
  })()`)
  const openRoster = async () => {
    await menu(page, ids[0], '角色名册')
    await page.until("document.querySelector('#media-dialog[open] .roster-tools input')")
    assert.equal(await dirty(), false)
  }
  const save = async () => {
    await page.click('#media-dialog .menu-foot .primary')
    await page.until("!document.querySelector('#media-dialog .menu-foot .primary.pending')")
  }
  await openRoster()
  await input('.roster-tools input', 'search')
  await input('.roster-tools input', '')
  assert.equal(await dirty(), false)
  await button('添加角色')
  assert.equal(await dirty(), true)
  await input('.roster-entry [data-field=name]', 'First')
  await save()
  await input('.roster-entry [data-field=name]', 'Second')
  assert.equal(await dirty(), true)
  const delayed = await hold('/api/media/settings', 'PUT')
  await page.click('#media-dialog .menu-foot .primary')
  await delayed.arrived
  await input('.roster-entry [data-field=name]', 'Third')
  await delayed.release()
  await page.until(`fetch('/api/cards/${ids[0]}/media').then(r => r.json()).then(m => m.roster[0]?.name === 'Second')`)
  await page.evaluate('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))')
  assert.equal(await dirty(), true)
  await save()
  await button('＋ 新增一套')
  assert.equal(await dirty(), true)
  await input('[data-outfit=name]', 'Formal')
  await save()
  await page.evaluate("document.querySelector('#media-dialog').close()")
  await openRoster()
  await page.click('#media-form .outfit-row button')
  assert.equal(await dirty(), true)
  await save()
  await button('移除')
  assert.equal(await dirty(), true)
})

test('加载中 waits about 400ms, so an editor that loads quickly opens without a flash', browser, async t => {
  let resume
  const { page, ids } = await fixture(t, (req, res, next) => {
    if (req.url === '/workshop-publish.js') resume = next
    else next()
  })
  const waited = await page.evaluate(`new Promise(resolve => {
    const box = document.querySelector('#toast')
    const start = performance.now()
    new MutationObserver(() => { if (box.textContent.includes('加载中')) resolve(performance.now() - start) }).observe(box, { childList: true, characterData: true, subtree: true })
    ${publish(ids[0])}
  })`)
  assert.ok(waited >= 390, 'shown after ' + waited + 'ms')
  resume()
  await page.until("document.querySelector('.ws-publish[open] .ws-preview')")
})

test('a card switch says why no editor opened: one picked while the editor loads, and an editor asked for while the card loads', { ...browser, timeout: 90000 }, async t => {
  const { page, ids, hold } = await heldEditors(t)
  const current = await page.evaluate("document.querySelector('#card-list .active').dataset.id")
  const target = ids.find(id => id !== current)
  const settled = id => page.until(`document.querySelector('#card-list li.active[data-id="${id}"]') && document.querySelector('#transcript[aria-busy=false]')`)
  const isOpen = () => page.evaluate("document.querySelector('#card-edit-dialog').open")

  const edit = await hold(`/api/cards/${target}/edit`)
  await menu(page, target, '修改角色卡')
  await edit.arrived
  await page.click(`#card-list li[data-id="${target}"]`)
  await page.until(switching, 5000)
  await settled(target)
  await edit.release()
  assert.equal(await isOpen(), false)

  await page.evaluate("document.querySelector('#toast').textContent = ''")
  const [chat] = await page.evaluate(`fetch('/api/chats?cardId=${current}').then(r => r.json())`)
  const open = await hold(`/api/chats/${chat.id}?frameInfo=1`)
  await page.click(`#card-list li[data-id="${current}"]`)
  await open.arrived
  await menu(page, target, '修改角色卡')
  await page.until(switching, 5000)
  assert.equal(await isOpen(), false)
  await open.release()
  await settled(current)
  assert.equal(await isOpen(), false)
  await menu(page, current, '修改角色卡')
  await page.until("document.querySelector('#card-edit-dialog[open] .ce-name')")
})

// 使用空间 → 接过去: the chats of a deleted card go under another one (server/transfer.mjs reattachChat, web/storage.js).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { normalizeCard } from '../server/cards.mjs'
import { chatSummary, createChat, mountChange } from '../server/chats.mjs'
import { createStorage } from '../server/storage.mjs'
import { reattachChat } from '../server/transfer.mjs'
import { browserPath, openPage } from './browser-page.mjs'

const cardNamed = (name, book = false) => normalizeCard({ spec: 'chara_card_v2', data: { name, first_mes: '你好，旅人。', ...(book ? { character_book: { name: '设定', entries: [{ keys: [], content: '常驻设定', constant: true, enabled: true, extensions: {} }] } } : {}) } })

async function running(t) {
  const root = await mkdtemp(path.join(tmpdir(), 'cica-reattach-'))
  const app = createApp({ dataRoot: root, proxy: 'off' })
  const server = await app.listen({ port: 0, listen: 'local' })
  t.after(async () => {
    app.network.stop()
    await new Promise(done => { server.close(done); server.closeAllConnections() })
    await rm(root, { recursive: true, force: true, maxRetries: 5 })
  })
  return { root, store: app.store, url: `http://127.0.0.1:${server.address().port}` }
}

test('a chat whose card is gone goes on under another card; one whose card is there, or cannot be read, stays', async t => {
  const { store, url } = await running(t)
  const old = cardNamed('白芷', true)
  const other = cardNamed('别人')
  await store.saveCard(old)
  await store.saveCard(other)
  const made = await createChat(store, old.id)
  const post = (id, cardId) => fetch(`${url}/api/chats/${id}/reattach`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: JSON.stringify({ cardId }) })
  assert.equal((await post(made.id, other.id)).status, 409, 'its card is still here')

  await store.deleteCard(old.id)
  const usage = () => createStorage(store, { summarize: chatSummary }).usage()
  const gone = (await usage()).cards.find(card => card.gone)
  assert.deepEqual([gone.name, gone.chats.map(chat => chat.id)], ['白芷', [made.id]])

  assert.equal((await post(made.id, 'nothere')).status, 404)
  assert.equal((await post(made.id, 'direct')).status, 400, '直连对话 is no card to play')
  const again = cardNamed('白芷', true)
  await store.saveCard(again)
  const before = await store.getChat(made.id)
  const res = await post(made.id, again.id)
  assert.deepEqual([res.status, await res.json()], [200, { id: made.id, cardId: again.id, cardName: '白芷' }])
  const after = await store.getChat(made.id)
  assert.deepEqual(after, { ...before, cardId: again.id, bookIds: before.bookIds.map(id => id.replace(old.id, again.id)), loreStamp: Object.fromEntries(Object.entries(before.loreStamp).map(([key, hash]) => [key.replace(old.id, again.id), hash])) }, 'nothing else changed, its time included')
  assert.equal(await mountChange(store, after, again), null, "the card's own book is not told as newly mounted")
  assert.equal((await usage()).cards.some(card => card.gone), false)
  assert.equal((await post(made.id, other.id)).status, 409, 'not moved on from a card that has it')

  // A card whose file is damaged is not a deleted one: mended, it has its chats again.
  await writeFile(path.join(store.dirs.cards, again.id, 'card.json'), '{"name": nonsense')
  await assert.rejects(reattachChat(store, made.id, other.id), error => error.status === 500)
  assert.equal((await store.getChat(made.id)).cardId, again.id)
})

test('使用空间: a deleted card shows by name with its chats, the same-named card picked; moved, they open and are listed', { skip: !browserPath() }, async t => {
  for (const [width, height] of [[1200, 900], [390, 800]]) {
    const { store, url } = await running(t)
    const old = cardNamed('白芷')
    await store.saveCard(old)
    for (const title of ['雨夜', '药铺', '重逢']) {
      const chat = await createChat(store, old.id)
      await store.saveChat({ ...chat, title })
    }
    await store.saveCard(cardNamed('别人'))
    const page = await openPage(url, { width, height })
    t.after(() => page.close())
    await page.resize(width, height)
    // Resizing closes the card menu. Let the viewport change and initial navigation
    // finish before opening it, even on a browser that starts at the requested size.
    await page.until("document.getElementById('chat-title')?.textContent === '重逢' && innerWidth === " + width)
    await page.evaluate('new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done(true))))')
    const button = text => `[...document.querySelectorAll('button, [role=menuitem]')].find(one => one.textContent.trim().startsWith('${text}'))`
    await page.evaluate(`window.asked = []; window.confirm = text => { window.asked.push(text); return true }`)
    // Deleted from its ⋯ menu: nothing is asked; what is said tells of its chats and where it is brought back.
    await page.clickWhen(`[...document.querySelectorAll('#card-list li')].find(one => one.textContent.includes('白芷'))?.querySelector('.item-more')`)
    await page.clickWhen(button('删除角色卡'))
    await page.until(`!document.querySelector('#card-list').textContent.includes('白芷')`)
    await page.until(`document.querySelector('.toast:not([hidden])')?.textContent.includes('已删除「白芷」')`)
    const said = await page.evaluate(`document.querySelector('.toast').textContent`)
    for (const part of ['对话先收起来', '改动和回收站', '撤销']) assert.ok(said.includes(part), part)
    assert.deepEqual(await page.evaluate(`window.asked`), [])
    const again = cardNamed('白芷')
    await store.saveCard(again)
    await page.click('#open-settings')
    for (const title of ['更多', '使用空间']) await page.clickWhen(`[...document.querySelectorAll('#settings-dialog[open] button')].find(one => one.checkVisibility() && one.textContent.trim().startsWith('${title}'))`)
    const gone = `[...document.querySelectorAll('.storage-card')].find(one => one.textContent.includes('已删除的卡'))`
    await page.until(gone)
    await page.evaluate(`${gone}.open = true`)
    assert.equal(await page.evaluate(`${gone}.querySelector('.storage-name').textContent`), '白芷（已删除的卡）')
    assert.equal(await page.evaluate(`${gone}.querySelector('select').value`), again.id)
    assert.equal(await page.evaluate(`document.querySelector('.storage-body').scrollWidth > document.querySelector('.storage-body').clientWidth`), false)
    if (process.env.SHOTS) await writeFile(path.join(process.env.SHOTS, `gone-${width}.png`), await page.screenshot())

    // One of them, then the rest.
    await page.clickWhen(`[...${gone}.querySelectorAll('.storage-chat')].find(one => one.textContent.includes('药铺')).querySelector('button')`)
    await page.until(`${gone}?.querySelectorAll('.storage-chat').length === 2`)
    assert.equal((await store.listChats(again.id)).length, 1)
    assert.equal(await page.evaluate(`${gone}.open`), true, 'still open for the next one')
    await page.clickWhen(`${gone}.querySelector('.storage-reattach button')`)
    await page.until(`document.querySelector('.storage-card') && !(${gone})`)
    assert.equal((await store.listChats(again.id)).length, 3)
    assert.deepEqual(await page.evaluate(`window.asked`), [], 'the same name: nothing to ask')
    if (process.env.SHOTS) await writeFile(path.join(process.env.SHOTS, `moved-${width}.png`), await page.screenshot())

    // Opened from there, and in the chat list.
    await page.clickWhen(`[...document.querySelectorAll('.storage-card[open] .storage-chat')].find(one => one.textContent.includes('雨夜')).querySelector('button')`)
    await page.until(`document.querySelector('#transcript').textContent.includes('你好，旅人')`)
    await page.until(`['雨夜', '药铺', '重逢'].every(title => document.querySelector('#chat-list').textContent.includes(title))`)
    await page.close()
  }
})

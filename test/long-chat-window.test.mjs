// A long chat drawn from its latest rounds (plans/66, web/app.js windowStart): the rest comes as the reader goes up, or
// when 回看历史 goes to a round; the list of rounds and its search have them all. In a real browser (skipped where there
// is no Chrome or Edge).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { writeCardPng } from '../server/cards.mjs'
import { browserPath, openPage } from './browser-page.mjs'

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64')

/** The app on a port of its own with a chat of `rounds` rounds brought in from SillyTavern. */
async function appWithChat(t, rounds) {
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'tavern-long-window-'))
  const app = createApp({ dataRoot, proxy: 'off', edition: 'release' })
  const listening = await app.listen({ port: 0 })
  t.after(async () => {
    app.network.stop()
    listening.closeAllConnections?.()
    listening.close()
    await rm(dataRoot, { recursive: true, force: true, maxRetries: 5 })
  })
  const root = `http://127.0.0.1:${listening.address().port}`
  const call = async (pathname, { method = 'GET', body } = {}) => {
    const res = await fetch(`${root}${pathname}`, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: body ? JSON.stringify(body) : undefined })
    return res.json()
  }
  await app.store.saveSettings({ privacyNotice: 1 })
  const card = await call('/api/cards/import', { method: 'POST', body: { filename: 'x.png', data: writeCardPng(PNG, { spec: 'chara_card_v2', spec_version: '2.0', data: { name: '沈念念', description: 'x', first_mes: '雪下了一整夜。', extensions: {} } }).toString('base64') } })
  const row = (mes, user) => ({ name: user ? '小舟' : '沈念念', is_user: user, is_system: false, send_date: 'August 4, 2026 4:35am', mes, extra: {} })
  const rows = [{ user_name: '小舟', character_name: '沈念念', create_date: '2026-08-04@04h35m41s', chat_metadata: {} }, row('雪下了一整夜。', false)]
  for (let n = 1; n <= rounds; n++) rows.push(row(`第${n}句话。`, true), row(`第${n}条回复。`, false))
  const chat = await call('/api/chats/import-sillytavern', { method: 'POST', body: { cardId: card.id, filename: '雪夜.jsonl', text: rows.map(one => JSON.stringify(one)).join('\n') } })
  return { root, call, card, chat, app }
}

// The round of the first message at the top of the transcript, and how far it is from the top.
const atTop = `(() => {
  const box = document.getElementById('transcript')
  const top = box.getBoundingClientRect().top
  const message = [...box.querySelectorAll('.msg[data-id]')].find(node => node.getBoundingClientRect().bottom > top + 1)
  return { id: message?.dataset.id, offset: Math.round(message.getBoundingClientRect().top - top) }
})()`
const shown = `document.querySelectorAll('#transcript .msg[data-id]').length`
const tags = `[...document.querySelectorAll('#transcript .round-tag')].map(tag => tag.textContent)`

test('a long chat opens on its latest 40 rounds; going up brings 20 more in place; 回看历史 has every round (in a browser)', { skip: !browserPath() && 'no Chrome or Edge here', timeout: 180000 }, async t => {
  const { root, call } = await appWithChat(t, 120)
  const page = await openPage(`${root}/?mute`, { width: 412, height: 915 })
  t.after(() => page.close())
  await page.clickWhen(`[...document.querySelectorAll('li')].find(li => li.textContent.includes('雪夜'))`)
  await page.until(`!document.querySelector('#send').disabled && ${shown} >= 80`)

  // The latest 40 rounds, a player's line and a reply each; the opening's page is not drawn, the bar says what is above.
  assert.equal(await page.evaluate(shown), 80)
  assert.deepEqual((await page.evaluate(tags)).slice(0, 2), ['第 81 轮', '第 82 轮'])
  assert.equal(await page.evaluate(`document.querySelector('.earlier-text')?.textContent`), '前面还有 80 轮没显示')
  assert.equal(await page.evaluate(`document.querySelector('.earlier-more')?.textContent`), '往前显示 20 轮')

  // 回看历史 lists and finds the rounds not drawn, numbered as they are.
  await page.evaluate(`document.getElementById('history-open').click()`)
  await page.until(`!document.getElementById('history').hidden`)
  assert.equal(await page.evaluate(`document.getElementById('history-count').textContent`), '共 120 轮')
  await page.evaluate(`(() => { const q = document.getElementById('history-query'); q.value = '第3句话'; q.dispatchEvent(new Event('input', { bubbles: true })) })()`)
  assert.equal(await page.evaluate(`document.getElementById('history-count').textContent`), '1 轮提到')
  assert.match(await page.evaluate(`document.querySelector('#history-list .hrow').textContent`), /^3第3句话。第3条回复。/)
  await page.evaluate(`document.getElementById('history-close').click()`)

  // Up to the top: 20 rounds more above, and what was at the top of the screen stays where it was.
  await page.evaluate(`(() => { const box = document.getElementById('transcript'); box.dispatchEvent(new WheelEvent('wheel', { deltaY: -300 })); box.scrollTop = 100 })()`)
  await page.until(`${shown} === 120`)
  const before = await page.evaluate(atTop)
  await new Promise(resolve => setTimeout(resolve, 500))
  const after = await page.evaluate(atTop)
  assert.equal(after.id, before.id)
  assert.ok(Math.abs(after.offset - before.offset) <= 2, `${before.offset} → ${after.offset}`)
  assert.equal((await page.evaluate(tags))[0], '第 61 轮')
  assert.equal(await page.evaluate(`document.querySelector('.earlier-text')?.textContent`), '前面还有 60 轮没显示')

  // 回看历史 → 1, Enter: drawn down to round 1 (from its start, the opening with it), and there.
  await page.evaluate(`document.getElementById('history-open').click()`)
  await page.until(`!document.getElementById('history').hidden`)
  await page.evaluate(`(() => { const q = document.getElementById('history-query'); q.value = '1'; q.dispatchEvent(new Event('input', { bubbles: true })); q.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })) })()`)
  await page.until(`${shown} === 241 && !document.querySelector('.earlier-bar')?.isConnected`)
  await page.until(`(() => { const box = document.getElementById('transcript'); const tag = [...box.querySelectorAll('.round-tag')].find(one => one.textContent === '第 1 轮'); const r = tag?.closest('.msg').getBoundingClientRect(); return r && r.top >= box.getBoundingClientRect().top - 20 && r.top < box.getBoundingClientRect().top + 200 })()`)

  // Another chat and back: the latest 40 rounds again.
  const chats = await call('/api/chats')
  assert.equal(chats.length, 1)
  await page.clickWhen(`document.getElementById('new-chat')`)
  await page.until(`${shown} <= 2`)
  await page.clickWhen(`[...document.querySelectorAll('li')].find(li => li.textContent.includes('雪夜'))`)
  await page.until(`${shown} === 80`)
})

test('jumping into 500 rounds keeps the live tail and search, expands in either direction and collapses on return', { skip: !browserPath(), timeout: 120000 }, async t => {
  const { root, app, chat } = await appWithChat(t, 500)
  const saved = await app.store.getChat(chat.id)
  const last = Object.values(saved.nodes).find(n => n.text === '第500条回复。')
  last.memory = { turns: 500, by: 'tidy', at: new Date().toISOString(), entries: [
    { id: 'early', kind: 'event', title: '起点', text: '首轮', keys: [], from: 1, to: 1 },
  ] }
  await app.store.saveChat(saved)
  const page = await openPage(`${root}/?mute`, { width: 390, height: 844 })
  t.after(() => page.close())
  await page.resize(390, 844)
  await page.clickWhen(`[...document.querySelectorAll('li')].find(li => li.textContent.includes('雪夜'))`)
  await page.until(`!document.querySelector('#send').disabled && ${shown} === 80`)
  await page.click('#memory-book')
  await page.click('#memory-list button[title*=跳到]')
  await page.until(`document.querySelector('.middle-bar') && document.querySelector('.msg.found')?.textContent.includes('第1句话')`, 8000)
  assert.equal(await page.evaluate(shown), 121)
  assert.deepEqual((await page.evaluate(tags)).slice(19, 22), ['第 20 轮', '第 461 轮', '第 462 轮'])
  assert.ok(await page.evaluate("document.querySelector('.middle-bar').scrollWidth <= document.querySelector('.middle-bar').clientWidth"))
  // After the browser has replaced estimated message heights the indicator
  // must follow the actual reading line, even with no further scroll event.
  await page.evaluate(`(() => {
    document.getElementById('transcript').dispatchEvent(new WheelEvent('wheel', { deltaY: 500 }))
    document.querySelector('.middle-bar').scrollIntoView({ block: 'center', behavior: 'instant' })
  })()`)
  await page.until(`(() => {
    const box = document.getElementById('transcript')
    const line = box.getBoundingClientRect().top + box.clientHeight * 0.33
    const label = [...box.querySelectorAll('.round-tag')].filter(n => n.closest('.msg').getBoundingClientRect().top <= line).at(-1)
    return label?.textContent === '第 20 轮' && document.getElementById('where-round').textContent === label.textContent
  })()`, 8000)
  await page.click('.middle-bar button[data-expand=next]')
  assert.equal(await page.evaluate(shown), 161)
  await page.click('.middle-bar button[data-expand=previous]')
  assert.deepEqual((await page.evaluate(tags)).slice(39, 41), ['第 40 轮', '第 441 轮'])
  await page.click('#history-open')
  await page.until("!document.querySelector('#history').hidden")
  assert.equal(await page.evaluate("document.querySelector('#history-count').textContent"), '共 500 轮')
  await page.evaluate(`(() => {
    const q = document.querySelector('#history-query')
    q.value = '第210句话'
    q.dispatchEvent(new Event('input', { bubbles: true }))
    q.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
  })()`)
  await page.until(`[...document.querySelectorAll('.msg.found')].some(node => node.textContent.includes('第210句话'))`, 9000)
  assert.ok(await page.evaluate(shown) <= 200, 'jumps must not draw every intervening response')
  assert.ok((await page.evaluate(tags)).includes('第 500 轮'))
  assert.ok(!(await page.evaluate(tags)).includes('第 1 轮'), 'a distant jump replaces the earlier reading window')
  await page.click('#where-latest')
  await page.until(`${shown} === 80 && !document.querySelector('.middle-bar')`, 8000)
  assert.equal((await page.evaluate(tags))[0], '第 461 轮')
  await page.click('#memory-book')
  await page.click('#memory-list button[title*=跳到]')
  await page.click('.middle-bar button[data-expand=all]')
  await page.until(`${shown} === 1001 && !document.querySelector('.middle-bar')`, 8000)
})

test('a chat of 50 rounds or fewer is drawn whole (in a browser)', { skip: !browserPath() && 'no Chrome or Edge here', timeout: 120000 }, async t => {
  const { root } = await appWithChat(t, 50)
  const page = await openPage(`${root}/?mute`, { width: 412, height: 915 })
  t.after(() => page.close())
  await page.clickWhen(`[...document.querySelectorAll('li')].find(li => li.textContent.includes('雪夜'))`)
  await page.until(`!document.querySelector('#send').disabled && ${shown} >= 101`)
  assert.equal(await page.evaluate(`Boolean(document.querySelector('.earlier-bar')?.isConnected)`), false)
})

test('history search keeps every match, scrolls between distant results, and releases the closed list', { skip: !browserPath(), timeout: 90000 }, async t => {
  const { root } = await appWithChat(t, 500)
  const page = await openPage(root + '/?mute')
  t.after(() => page.close())
  await page.resize(390, 844)
  await page.until(shown + ' === 80')
  await page.click('#history-open')
  await page.until("document.querySelector('#history-count').textContent === '共 500 轮'")
  const rows = "document.querySelectorAll('#history-list .hrow').length"
  const query = value => page.evaluate(`(() => {
    const q = document.getElementById('history-query')
    q.value = ${JSON.stringify(value)}
    q.dispatchEvent(new Event('input', { bubbles: true }))
  })()`)
  const active = `(() => {
    const id = document.querySelector('#history-query').getAttribute('aria-activedescendant')
    const row = document.getElementById(id)
    return row && [row.dataset.index, row.ariaSelected, row.getAttribute('aria-posinset'), row.getAttribute('aria-setsize'), row.querySelector('.hrow-n').textContent]
  })()`
  assert.ok((await page.evaluate(rows)) < 160)
  // Reaching a page where no item was visible must materialize the target before scrolling.
  await page.clickWhen("[...document.querySelectorAll('#history-pages button')].find(b => b.textContent.startsWith('201–'))")
  assert.deepEqual(await page.evaluate(active), ['201', 'true', '202', '501', '201'])
  await page.until("Math.abs(document.getElementById('hrow-201').getBoundingClientRect().top - document.getElementById('history-list').getBoundingClientRect().top) < 12")
  await query('第')
  assert.equal(await page.evaluate("document.getElementById('history-count').textContent"), '500 轮提到')
  const press = (key, times = 1) => page.evaluate(`(() => {
    const q = document.querySelector('#history-query')
    for (let i = 0; i < ${times}; i++) q.dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(key)}, bubbles: true }))
  })()`)
  await press('PageDown', 14)
  await press('ArrowUp')
  assert.deepEqual(await page.evaluate(active), ['111', 'true', '112', '500', '112'])
  const scroll = top => page.evaluate(`(() => {
    const list = document.getElementById('history-list')
    list.scrollTop = list.scrollHeight * ${top}
  })()`)
  await scroll(1)
  await page.until("document.querySelector('#hrow-499 mark')?.textContent === '第'")
  assert.ok((await page.evaluate(rows)) < 160)
  assert.deepEqual(await page.evaluate(active), ['111', 'true', '112', '500', '112'])
  await page.resize(900, 610)
  await scroll(0)
  await page.until("document.getElementById('hrow-0')?.textContent.includes('第1句话')")
  assert.ok((await page.evaluate(rows)) < 160)
  await query('第208句话 208条回复')
  assert.equal(await page.evaluate(rows), 1)
  await page.click('#history .seg button[data-scope="input"]')
  assert.equal(await page.evaluate(rows), 0)
  assert.equal(await page.evaluate(active), null)
  await page.click('#history .seg button[data-scope="all"]')
  assert.equal(await page.evaluate(rows), 1)
  await press('Escape')
  await press('Escape')
  assert.equal(await page.evaluate(rows), 0)
  assert.equal(await page.evaluate(active), null)
  await page.click('#history-open')
  await query('第499条回复')
  await page.click('#history-list .hrow')
  await page.until("document.querySelector('.msg.found')?.textContent.includes('第499句话')")
  assert.equal(await page.evaluate(rows), 0)
})

test('the memory book and search jump across a long story while its live tail stays usable', { skip: !browserPath(), timeout: 90000 }, async t => {
  const { app, root, chat } = await appWithChat(t, 500)
  const saved = await app.store.getChat(chat.id)
  const last = Object.values(saved.nodes).find(n => n.text === '第500条回复。')
  last.memory = { by: 'tidy', turns: 500, at: new Date().toISOString(), entries: [
    { id: 'start', title: '雪夜', kind: 'event', text: '雪下了一整夜', keys: [], from: 1, to: 1 },
  ] }
  await app.store.saveChat(saved)
  const page = await openPage(root + '/?mute')
  t.after(() => page.close())
  await page.resize(390, 844)
  await page.until(shown + ' === 80')
  const jump = async n => {
    await page.click('#history-open')
    // Reopening the panel preserves the last search. Clear it explicitly
    // before checking that all the rounds in the gap are still indexed.
    if (n === 1) {
      assert.equal(await page.evaluate("document.getElementById('history-query').value"), '第210句话')
      await page.evaluate("document.getElementById('history-query').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))")
    }
    assert.equal(await page.evaluate("document.getElementById('history-count').textContent"), '共 500 轮')
    await page.evaluate(`(() => {
      const q = document.getElementById('history-query')
      q.value = '第${n}句话'
      q.dispatchEvent(new Event('input', { bubbles: true }))
      q.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    })()`)
    await page.until(`[...document.querySelectorAll('#transcript .msg.found')].some(el => el.textContent.includes('第${n}句话'))`, 8000)
  }

  await page.click('#memory-book')
  await page.click('#memory-list button[title*=跳到]')
  await page.until("document.querySelector('.msg.found')?.textContent.includes('第1句话')", 8000)
  assert.equal(await page.evaluate(shown), 121)
  assert.deepEqual((await page.evaluate(tags)).slice(19, 22), ['第 20 轮', '第 461 轮', '第 462 轮'])
  assert.ok(await page.evaluate("document.querySelector('.middle-bar').scrollWidth <= document.querySelector('.middle-bar').clientWidth"))
  await page.evaluate(`(() => {
    document.getElementById('transcript').dispatchEvent(new WheelEvent('wheel', { deltaY: 500 }))
    document.querySelector('.middle-bar').scrollIntoView({ block: 'center', behavior: 'instant' })
  })()`)
  await page.until(`(() => {
    const box = document.getElementById('transcript')
    const line = box.getBoundingClientRect().top + box.clientHeight / 3
    const label = [...box.querySelectorAll('.round-tag')].filter(tag => tag.closest('.msg').getBoundingClientRect().top <= line).at(-1)
    return label?.textContent === '第 20 轮' && document.getElementById('where-round').textContent === label.textContent
  })()`, 8000)
  await page.click('.middle-bar [data-expand=next]')
  assert.equal(await page.evaluate(shown), 161)
  await page.click('.middle-bar [data-expand=previous]')
  assert.deepEqual((await page.evaluate(tags)).slice(39, 41), ['第 40 轮', '第 441 轮'])
  await jump(210)
  const middle = await page.evaluate(tags)
  assert.ok(!middle.includes('第 1 轮'))
  assert.ok(middle.includes('第 210 轮'))
  assert.ok(middle.includes('第 500 轮'))
  assert.ok(await page.evaluate(shown) <= 200)
  assert.equal(await page.evaluate("document.querySelector('#input').disabled"), false)
  await page.click('#where-latest')
  await page.until(shown + " === 80 && !document.querySelector('.middle-bar')", 8000)
  assert.equal((await page.evaluate(tags))[0], '第 461 轮')
  await jump(1)
  await page.click('.middle-bar [data-expand=all]')
  assert.equal(await page.evaluate(shown), 1001)
  assert.equal(await page.evaluate("!!document.querySelector('.middle-bar')"), false)
  assert.deepEqual((await app.store.getChat(chat.id)).nodes, saved.nodes)
})

test('a memory jump unfolds its hidden reading range without changing the save or losing an empty player action', { skip: !browserPath(), timeout: 90000 }, async t => {
  const { app, root, chat } = await appWithChat(t, 250)
  const saved = await app.store.getChat(chat.id)
  const find = text => Object.values(saved.nodes).find(node => node.text === text)
  find('第2句话。').text = ''
  for (const i of [49,50,51]) find(`第${i}条回复。`).hidden = true
  find('第250条回复。').memory = { by: 'tidy', turns: 250, at: new Date().toISOString(), entries: [
    { id: 'hidden', title: '远处', kind: 'event', text: '记住', keys: [], from: 50, to: 50 },
  ] }
  await app.store.saveChat(saved)
  const page = await openPage(root + '/?mute')
  t.after(() => page.close())
  await page.resize(320, 750)
  await page.until(shown + ' === 80')
  assert.equal((await page.evaluate(tags)).at(-1), '第 250 轮')
  await page.click('#memory-book')
  await page.click('#memory-list button[title*=跳到]')
  await page.until("document.querySelector('.msg.found')?.textContent.includes('第50句话')", 8000)
  const revealed = await page.evaluate(`(() => {
    const article = document.querySelector('.msg.found')
    return [article.classList.contains('fold-away'), article.getBoundingClientRect().height > 0,
      article.querySelector('.round-tag')?.textContent, document.querySelector('.middle-bar').scrollWidth <= document.querySelector('.middle-bar').clientWidth]
  })()`)
  assert.deepEqual(revealed, [false, true, '第 50 轮', true])
  assert.deepEqual((await app.store.getChat(chat.id)).nodes, saved.nodes)
})

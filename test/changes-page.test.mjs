// 改动和回收站 on the page (web/changes.js), in a real browser: deleting asks nothing and says 撤销; a script's change is said
// with whose it is; both texts of a place changed twice, side by side; the window's two lists, on a phone too.
import test from 'node:test'
import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import path from 'node:path'
import { browserPath, openPage } from './browser-page.mjs'
import { PNG, instance } from './sync-helpers.mjs'

const presetFile = name => ({
  name,
  prompts: [
    { identifier: 'main', name: '主提示', role: 'system', content: '你是叙述者。' },
    { identifier: 'chatHistory', name: 'Chat History', marker: true },
    { identifier: 'style', name: '文风', role: 'system', content: '写得简短，多用白描。' },
  ],
  prompt_order: [{ character_id: 100001, order: [{ identifier: 'main', enabled: true }, { identifier: 'style', enabled: true }, { identifier: 'chatHistory', enabled: true }] }],
})
const upload = (json, filename) => ({ method: 'POST', body: { filename, data: Buffer.from(JSON.stringify(json)).toString('base64') } })
const PLUGIN = { kind: 'plugin', id: 'p1', name: '人设管家' }

/** SHOTS=<folder>: what each window looks like is kept there, to be looked at. */
const shot = async (page, name) => {
  if (process.env.SHOTS) await writeFile(path.join(process.env.SHOTS, `41-undo-${name}.png`), await page.screenshot())
}

async function setup(t, size) {
  const app = await instance(t)
  const { ok } = app
  await ok('/api/settings', { method: 'PUT', body: { privacyNotice: 1 } })
  const card = await ok('/api/cards/import', upload({ spec: 'chara_card_v2', data: { name: '阿青', first_mes: '雨停了。', description: '剑客' } }, 'c.json'))
  await ok(`/api/cards/${card.id}/avatar`, { method: 'PUT', body: { image: `data:image/png;base64,${PNG.toString('base64')}` } })
  const preset = await ok('/api/presets/import', upload(presetFile('细写'), 'p.json'))
  const book = await ok('/api/worldbooks/import', upload({ name: '江湖', entries: { 0: { uid: 0, key: ['灯'], content: '灯会', constant: true } } }, 'w.json'))
  await ok(`/api/cards/${card.id}/worldbooks`, { method: 'PUT', body: { ids: [book.id] } })
  await ok('/api/settings', { method: 'PUT', body: { presetId: preset.id } })
  const chat = await ok('/api/chats', { method: 'POST', body: { cardId: card.id } })
  const { item: persona } = await ok('/api/personas', { method: 'POST', body: { name: '阿青', title: '剑客', description: '佩剑' } })
  const page = await openPage(app.base, size)
  t.after(() => page.close())
  await page.until("document.querySelector('#card-list li')")
  return { ...app, page, card, preset, book, chat, persona }
}
const toast = "(document.querySelector('.toast:not([hidden])')?.textContent ?? '')"
const entry = title => `[...document.querySelectorAll('#settings-dialog .menu-entry')].find(one => one.querySelector('.menu-entry-title')?.textContent === '${title}')`
const OPEN_BIN = entry('改动和回收站')
const press = (page, selector, text) => page.clickWhen(`[...document.querySelectorAll(${JSON.stringify(selector)})].find(one => one.textContent.trim() === ${JSON.stringify(text)} && one.offsetParent !== null)`)

test('the window: what a plugin did, undone, the places changed twice, the bin', { skip: !browserPath() }, async t => {
  const { ok, page, app, persona, preset, book, card } = await setup(t, { width: 1280, height: 860 })
  const { changes } = app
  await changes.run({ by: PLUGIN }, op => op.edit(`persona:${persona.id}`, item => ({ ...item, description: '佩刀，不爱说话' })))
  await changes.run({ by: { kind: 'card', id: card.id, name: '阿青' } }, op => op.edit(`preset:${preset.id}`, doc => { doc.preset.prompts.find(p => p.id === 'style').content = '写得很长，层层铺垫。' }))
  await changes.run({ by: PLUGIN }, op => op.edit(`book:${book.id}`, doc => { doc.entries[0].content = '插件写的灯会' }))
  await ok(`/api/presets/${preset.id}`, { method: 'PUT', body: { prompts: [{ id: 'style', content: '我自己写的：短句，留白。' }] } })

  await page.click('#open-settings')
  await page.clickWhen("[...document.querySelectorAll('#settings-dialog button, #settings-dialog summary')].find(one => /^更多/.test(one.textContent.trim()) && one.offsetParent)")
  await page.until(`(${OPEN_BIN}?.scrollIntoView({ block: 'center' }), ${OPEN_BIN}?.offsetParent)`)
  await shot(page, 'settings')
  await page.clickWhen(OPEN_BIN)
  await page.until("document.querySelectorAll('dialog.changes .change-row').length === 3")
  const rows = JSON.parse(await page.evaluate("JSON.stringify([...document.querySelectorAll('dialog.changes .change-what')].map(one => one.innerText.split('\\n')))"))
  assert.deepEqual(rows.map(([what]) => what), ['改了世界书「江湖」', '改了预设「细写」', '改了人设「阿青（剑客）」'])
  assert.match(rows[1][1], /角色卡「阿青」的脚本/)
  await shot(page, 'list')
  await page.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] })
  await page.evaluate("document.documentElement.dataset.theme = 'dark'")
  await shot(page, 'list-dark')
  await page.evaluate("document.documentElement.dataset.theme = 'light'")

  // The preset's 文风 was rewritten by the player since: asked, nothing done by itself.
  await page.clickWhen("[...document.querySelectorAll('dialog.changes .change-row')][1].querySelector('button')")
  await page.until("document.querySelector('dialog.change-choice[open]')")
  const texts = JSON.parse(await page.evaluate("JSON.stringify([...document.querySelectorAll('dialog.change-choice :is(h3, pre)')].map(one => one.textContent))"))
  assert.deepEqual(texts, ['预设「细写」 · 条目「文风」', '我自己写的：短句，留白。', '写得简短，多用白描。'])
  await shot(page, 'conflict')
  await press(page, 'dialog.change-choice button', '留我的，其余撤掉')
  await page.until(`${toast}.includes('已撤销')`)
  assert.equal((await ok(`/api/presets/${preset.id}`)).prompts.find(p => p.id === 'style').content, '我自己写的：短句，留白。')

  // All of the plugin's.
  await page.evaluate("(() => { const select = document.querySelector('dialog.changes select'); select.value = 'plugin:p1'; select.dispatchEvent(new Event('change')) })()")
  await press(page, 'dialog.changes button', '全部撤销')
  await page.until(`${toast}.includes('撤销了 2 次改动')`)
  assert.equal((await ok('/api/personas')).items.find(one => one.id === persona.id).description, '佩剑')
  await shot(page, 'plugin')

  // The bin.
  await ok(`/api/cards/${card.id}`, { method: 'DELETE' })
  await changes.run({ by: PLUGIN }, op => op.remove(`book:${book.id}`))
  await press(page, 'dialog.changes .changes-tabs button', '回收站')
  await page.until("document.querySelectorAll('dialog.changes .change-row').length === 2 && document.querySelector('.change-picture')?.naturalWidth > 0")
  await shot(page, 'bin')
  await page.clickWhen("[...document.querySelectorAll('dialog.changes .change-row')].find(one => one.textContent.includes('阿青')).querySelector('button')")
  await page.until("document.querySelectorAll('dialog.changes .change-row').length === 1")
  assert.equal((await ok('/api/cards')).some(one => one.id === card.id), true)
})

test('全部撤销 with a card in it: 重做 in the list for all of it, 还原 in the bin for the card alone', { skip: !browserPath() }, async t => {
  const { ok, page, app, persona, card } = await setup(t, { width: 1280, height: 860 })
  const { changes } = app
  await changes.run({ by: PLUGIN }, op => op.create('persona:made', { name: '小满', title: '', description: '' }))
  await changes.run({ by: PLUGIN }, op => op.edit(`persona:${persona.id}`, item => ({ ...item, description: '佩刀' })))
  await ok('/api/changes/undo-all', { method: 'POST', body: { by: 'plugin:p1' } })
  await ok(`/api/cards/${card.id}`, { method: 'DELETE' })
  await page.click('#open-settings')
  await page.clickWhen("[...document.querySelectorAll('#settings-dialog button, #settings-dialog summary')].find(one => /^更多/.test(one.textContent.trim()) && one.offsetParent)")
  await page.clickWhen(OPEN_BIN)
  const rows = "JSON.stringify([...document.querySelectorAll('dialog.changes .change-row:not(.done)')].map(one => [one.querySelector('b').textContent, one.querySelector('button').textContent]))"
  await page.until("document.querySelectorAll('dialog.changes .change-row').length === 4")
  assert.deepEqual(JSON.parse(await page.evaluate(rows)), [['删除了角色卡「阿青」', '还原'], ['改回了人设「阿青（剑客）」、收回了人设「小满」', '重做']])
  await press(page, 'dialog.changes .changes-tabs button', '回收站')
  await page.clickWhen("[...document.querySelectorAll('dialog.changes .change-row')].find(one => one.textContent.includes('小满') && one.textContent.includes('彻底删除'))?.querySelector('button')")
  await page.until(`${toast}.includes('已还原人设「小满」')`)
  assert.deepEqual((await ok('/api/personas')).items.filter(one => ['小满', '阿青'].includes(one.name)).map(one => [one.name, one.description]).sort(), [['小满', ''], ['阿青', '佩剑']].sort())
  await press(page, 'dialog.changes .changes-tabs button', '改动')
  await page.until("document.querySelectorAll('dialog.changes .change-row').length === 5")
  assert.deepEqual(JSON.parse(await page.evaluate(rows)).at(-1), ['改回了人设「阿青（剑客）」', '重做'])
})

test('deleting asks nothing: said with 撤销, which brings it back; a script\'s change is said the same way', { skip: !browserPath() }, async t => {
  const { ok, page, preset, card, chat } = await setup(t, { width: 1280, height: 860 })
  await page.evaluate("document.documentElement.dataset.theme = 'light'")
  // A question would stop the page here.
  await page.evaluate("window.confirm = text => { throw new Error('asked: ' + text) }")
  await page.evaluate("document.querySelector('#open-presets').click()")
  await page.until("document.querySelector('#preset-dialog').open")
  await page.clickWhen("[...document.querySelectorAll('#preset-dialog button')].find(one => one.textContent.includes('细写'))")
  await press(page, '#preset-dialog button.danger', '删除')
  await page.until(`${toast}.includes('已删除预设「细写」')`)
  assert.equal((await ok('/api/presets')).length, 0)
  await shot(page, 'deleted')
  await press(page, '.toast button', '撤销')
  await page.until("[...document.querySelectorAll('#preset-dialog button')].some(one => one.textContent.includes('细写'))")
  assert.deepEqual([(await ok('/api/presets')).length, (await ok('/api/settings')).presetId], [1, preset.id])
  await page.evaluate("document.querySelector('#preset-dialog').close()")

  // The card, open with its chat.
  await page.evaluate(`document.querySelector('[data-card-id="${card.id}"], [data-id="${card.id}"]')?.click()`)
  await ok(`/api/presets/${preset.id}`, { method: 'DELETE' })
  await page.evaluate('location.reload()')
  await page.until("document.querySelector('#transcript .msg')")
  await page.until(`${toast}.includes('在回收站里')`)
  await shot(page, 'gone-preset')
  // Above the input box on a computer too: what is written and 发送 stay in reach.
  // (It slides up into its place.)
  await page.until("document.querySelector('.toast:not([hidden])').getBoundingClientRect().bottom <= document.querySelector('#composer').getBoundingClientRect().top")
  await press(page, '.toast button', '还原')
  await page.until(`${toast}.includes('已还原')`)
  assert.equal((await ok('/api/presets')).length, 1)
  assert.equal((await ok(`/api/chats/${chat.id}`)).presetId, preset.id)
})

test('a script writes to the preset: said with whose it is, 撤销 in the notice; and the script takes back its own', { skip: !browserPath() }, async t => {
  const { ok, page, preset } = await setup(t, { width: 1280, height: 860 })
  const styleOf = async () => (await ok(`/api/presets/${preset.id}`)).prompts.find(p => p.id === 'style').content
  // What the page tells it: write, or take back the last.
  const code = `$(() => {
    addEventListener('message', async ({ data }) => {
      if (data.press === 'write') await updatePresetWith('in_use', one => { one.prompts.find(p => p.id === 'style').content += '再短些。'; return one })
      if (data.press !== 'undo') return
      const [last] = await CicaTavern.changes.list()
      const undone = await CicaTavern.changes.undo(last.id)
      parent.postMessage({ told: [last.items, undone.left, await CicaTavern.changes.undo(last.id).catch(error => error.code)] }, '*')
    })
    toastr.info('好了')
  })`
  const made = await ok('/api/cards/import', upload({ spec: 'chara_card_v2', data: { name: '改稿人', first_mes: '开场。', extensions: { tavern_helper: { scripts: [{ type: 'script', enabled: true, name: '面板', id: 's', content: code, info: '', button: { enabled: true, buttons: [] } }], variables: {} } } } }, 'c2.json'))
  await ok('/api/chats', { method: 'POST', body: { cardId: made.id } })
  await page.evaluate('location.reload()')
  await page.clickWhen("[...document.querySelectorAll('#card-list li')].find(li => li.textContent.includes('改稿人'))")
  await page.evaluate("addEventListener('message', ({ data }) => { if (data?.told) window.told = data.told })")
  await page.until(`${toast}.includes('好了')`)
  await page.click('#toast .toast-close')
  assert.equal(await page.evaluate(toast), '')
  const pressed = what => page.evaluate(`document.querySelectorAll('iframe.script-frame').forEach(frame => frame.contentWindow.postMessage({ press: '${what}' }, '*'))`)
  await pressed('write')
  await page.until(`${toast}.includes('角色卡「改稿人」的脚本改了预设「细写」')`)
  await shot(page, 'script')
  assert.equal(await styleOf(), '写得简短，多用白描。再短些。')
  await page.clickWhen("[...document.querySelectorAll('.toast button')].find(one => one.textContent === '撤销')")
  await page.until(`${toast}.includes('已撤销')`)
  assert.equal(await styleOf(), '写得简短，多用白描。')
  await pressed('write')
  await page.until(`fetch('/api/presets/${preset.id}').then(res => res.json()).then(one => one.prompts.find(p => p.id === 'style').content.endsWith('再短些。'))`)
  await pressed('undo')
  await page.until('window.told')
  assert.deepEqual(await page.evaluate('window.told'), [[{ kind: 'preset', id: preset.id, name: '细写', op: 'edit' }], [], 'gone'])
  assert.equal(await styleOf(), '写得简短，多用白描。')
})

test('a double click on 删除 takes one lorebook, not the next one too; on 撤销 it does not do it again', { skip: !browserPath() }, async t => {
  const { ok, page, app, persona } = await setup(t, { width: 1280, height: 860 })
  await ok('/api/worldbooks/import', upload({ name: '第二本', entries: {} }, 'w2.json'))
  const doubleClick = async (selector, text) => {
    const button = `[...document.querySelectorAll('${selector}')].find(one => one.textContent.trim() === '${text}' && one.offsetParent)`
    await page.until(button)
    const { x, y } = JSON.parse(await page.evaluate(`JSON.stringify((({ x, y, width, height }) => ({ x: x + width / 2, y: y + height / 2 }))(${button}.getBoundingClientRect()))`))
    for (const clickCount of [1, 2]) {
      for (const type of ['mousePressed', 'mouseReleased']) await page.cdp('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount })
      await new Promise(resolve => setTimeout(resolve, 80))
    }
    await new Promise(resolve => setTimeout(resolve, 800))
  }
  await page.evaluate("document.querySelector('#open-books').click()")
  await doubleClick('#book-dialog button', '删除')
  assert.equal((await ok('/api/worldbooks')).length, 1)
  assert.match(await page.evaluate(toast), /已删除.*撤销/)
  await page.evaluate("document.querySelector('#book-dialog').close()")

  await app.changes.run({ by: PLUGIN }, op => op.edit(`persona:${persona.id}`, item => ({ ...item, description: '佩刀' })))
  await page.evaluate("document.querySelector('#open-settings').click()")
  await page.until(`(${OPEN_BIN}?.click(), document.querySelector("dialog.changes[open]"))`)
  await doubleClick('dialog.changes .change-row button', '撤销')
  assert.equal((await ok('/api/personas')).items.find(one => one.id === persona.id).description, '佩剑')
  assert.match(await page.evaluate(toast), /已撤销/)
})

test('a preset changed elsewhere while a message is being edited: what is typed stays', { skip: !browserPath() }, async t => {
  const { page, app, preset, card, chat } = await setup(t, { width: 1280, height: 860 })
  const { store, changes } = app
  const kept = await store.getChat(chat.id)
  const createdAt = new Date().toISOString()
  kept.nodes.root.sel = 'u1'
  kept.nodes.u1 = { id: 'u1', parent: 'root', role: 'user', text: '你好', sel: 'a1', createdAt }
  kept.nodes.a1 = { id: 'a1', parent: 'u1', role: 'assistant', text: '她点头。', sel: null, createdAt }
  await store.saveChat(kept)
  await page.evaluate('location.reload()')
  await page.clickWhen("[...document.querySelectorAll('#card-list li')].find(li => li.textContent.includes('阿青'))")
  // Drawn again as the chat's rules come: pressed until it opens.
  await page.until("([...document.querySelectorAll('#transcript .msg:not(.editing) button')].find(one => one.title.startsWith('直接改这条消息'))?.click(), document.querySelector('#transcript .msg.editing textarea'))")
  await page.evaluate("document.querySelector('#transcript .msg.editing textarea').value = '我写了一大段'")
  await page.evaluate("(() => { const { fetch } = window; window.asked = []; window.fetch = (...args) => (window.asked.push(String(args[0])), fetch(...args)) })()")
  await changes.run({ by: PLUGIN }, async op => {
    await op.edit(`preset:${preset.id}`, doc => { doc.preset.prompts[0].content = '插件写的' })
    await op.edit(`card:${card.id}`, doc => { doc.card.description = '插件写的' })
  })
  await new Promise(resolve => setTimeout(resolve, 1500))
  assert.equal(await page.evaluate("document.querySelector('#transcript .msg.editing textarea')?.value"), '我写了一大段')
  // Read again once it is closed.
  await press(page, '#transcript .msg.editing button', '取消')
  await page.until(`window.asked.some(url => url.includes('/api/presets/${preset.id}'))`)
})

test('a plugin\'s row leads to what it changed; a card deleted from its ⋯ on a phone comes back with its chat open', { skip: !browserPath() }, async t => {
  const { ok, page, app, persona, card } = await setup(t, { width: 390, height: 844 })
  await page.cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true })
  const plugin = await ok('/api/plugins/import', upload({ format: 'cicatavern-plugin', version: 1, name: '人设管家', about: '帮你改人设', scripts: [{ type: 'script', enabled: true, name: '主', id: 's', content: 'console.log(1)', info: '', button: { enabled: true, buttons: [] } }] }, 'x.cicaplugin.json'))
  await app.changes.run({ by: { kind: 'plugin', id: plugin.id, name: plugin.name } }, op => op.edit(`persona:${persona.id}`, item => ({ ...item, description: '佩刀' })))
  await app.changes.run({ by: PLUGIN }, op => op.edit('picks', picks => ({ ...picks, presetId: '' })))
  await page.evaluate("document.querySelector('#open-settings').click()")
  await page.clickWhen(entry('插件'))
  await page.clickWhen("document.querySelector('.plugins-dialog .plugin-fold-toggle')")
  await press(page, '.plugins-dialog button', '改动记录')
  await page.until("document.querySelectorAll('dialog.changes .change-row').length === 1")
  assert.equal(await page.evaluate("document.querySelector('dialog.changes select').value"), `plugin:${plugin.id}`)
  await shot(page, 'phone-plugin')
  await page.evaluate("document.querySelectorAll('dialog[open]').forEach(one => one.close())")

  await page.evaluate("window.confirm = text => { throw new Error('asked: ' + text) }")
  await page.clickWhen("[...document.querySelectorAll('#card-list li')].find(one => one.textContent.includes('阿青')).querySelector('.item-more')")
  await page.clickWhen("[...document.querySelectorAll('button, [role=menuitem]')].find(one => one.textContent.trim().startsWith('删除角色卡'))")
  await page.until(`${toast}.includes('已删除「阿青」')`)
  await shot(page, 'phone-deleted')
  await press(page, '.toast button', '撤销')
  await page.until("[...document.querySelectorAll('#card-list li')].some(one => one.textContent.includes('阿青'))")
  await page.until("document.querySelector('#transcript')?.textContent.includes('雨停了')")
  assert.equal((await ok('/api/cards')).some(one => one.id === card.id), true)
})

test('on a phone: the window and the two texts fit, the buttons are a finger wide', { skip: !browserPath() }, async t => {
  const { ok, page, app, preset, card, persona, book } = await setup(t, { width: 390, height: 844 })
  await page.cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true })
  await page.cdp('Emulation.setTouchEmulationEnabled', { enabled: true })
  const { changeId } = await app.changes.run({ by: PLUGIN }, op => op.edit(`preset:${preset.id}`, doc => { doc.preset.prompts.find(p => p.id === 'style').content = '插件写的'.repeat(40) }))
  await app.changes.run({ by: PLUGIN }, op => op.edit(`persona:${persona.id}`, item => ({ ...item, description: '佩刀' })))
  await ok(`/api/presets/${preset.id}`, { method: 'PUT', body: { prompts: [{ id: 'style', content: '我自己写的：短句，留白。'.repeat(20) }] } })
  await ok(`/api/cards/${card.id}`, { method: 'DELETE' })
  await ok(`/api/worldbooks/${book.id}`, { method: 'DELETE' })
  await page.evaluate("document.querySelector('#open-settings').click()")
  await page.clickWhen(OPEN_BIN)
  await page.until("document.querySelectorAll('dialog.changes .change-row').length === 4")
  await shot(page, 'phone-list')
  const fits = "(() => { const box = document.querySelector('dialog.changes'); return [box.scrollWidth <= box.clientWidth + 1, Math.min(...[...box.querySelectorAll('.change-row .btn')].map(one => one.getBoundingClientRect().height)) >= 39] })()"
  assert.deepEqual(await page.evaluate(fits), [true, true])
  await press(page, 'dialog.changes .changes-tabs button', '回收站')
  await page.until("document.querySelectorAll('.change-buttons').length === 2")
  await shot(page, 'phone-bin')
  assert.deepEqual(await page.evaluate(fits), [true, true])
  await press(page, 'dialog.changes .changes-tabs button', '改动')
  await page.clickWhen("[...document.querySelectorAll('dialog.changes .change-row')].find(one => one.textContent.includes('细写')).querySelector('button')")
  await page.until("document.querySelector('dialog.change-choice[open]')")
  await shot(page, 'phone-conflict')
  await page.evaluate("document.documentElement.dataset.theme = 'dark'")
  await shot(page, 'phone-conflict-dark')
  await press(page, 'dialog.change-choice button', '全部恢复成原来的')
  await page.until(`${toast}.includes('已撤销')`)
  assert.equal((await ok(`/api/presets/${preset.id}`)).prompts.find(p => p.id === 'style').content, '写得简短，多用白描。')
  assert.equal((await ok('/api/changes')).find(one => one.id === changeId).undone !== null, true)
})

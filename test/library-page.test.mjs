// The player's presets, personas, cards and lorebooks written by code in a frame, on the page in a real browser
// (web/library-api.js; the server's half: library-writes.test.mjs): the kit's sample plugin (creator-kit/templates/
// plugin-library) made, renamed, taken back; a card's script as it was written for SillyTavern; what a script reads at once
// afterwards; who may not; and a window editing the same thing meanwhile.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import path from 'node:path'
import { PLUGIN_FORMAT } from '../server/plugins.mjs'
import { browserPath, openPage } from './browser-page.mjs'
import { PNG, instance } from './sync-helpers.mjs'

const skip = !browserPath()
const DESKTOP = { width: 1280, height: 860 }
const PHONE = { width: 390, height: 844 }
const presetFile = name => ({
  name,
  prompts: [
    { identifier: 'main', name: '主提示', role: 'system', content: '你是叙述者。' },
    { identifier: 'chatHistory', name: 'Chat History', marker: true },
    { identifier: 'style', name: '文风', role: 'system', content: '写得简短，多用白描。' },
  ],
  prompt_order: [{ character_id: 100001, order: [{ identifier: 'main', enabled: true }, { identifier: 'style', enabled: true }, { identifier: 'chatHistory', enabled: true }] }],
})
const upload = (json, filename = 'x.json') => ({ method: 'POST', body: { filename, data: Buffer.from(JSON.stringify(json)).toString('base64') } })
const script = (name, content) => ({ type: 'script', enabled: true, name, id: name, content, info: '', button: { enabled: true, buttons: [] }, data: {} })
/** SHOTS=<folder>: what it looks like is kept there, to be looked at. */
const shot = async (page, name) => {
  if (process.env.SHOTS) await writeFile(path.join(process.env.SHOTS, `41b-${name}.png`), await page.screenshot())
}
const bothThemes = async (page, name) => {
  for (const theme of ['light', 'dark']) {
    await page.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: theme }] })
    await page.evaluate(`document.documentElement.dataset.theme = '${theme}'`)
    await new Promise(resolve => setTimeout(resolve, 250))
    await shot(page, `${name}-${theme}`)
  }
  await page.evaluate("document.documentElement.dataset.theme = 'light'")
}
const toast = "(document.querySelector('.toast:not([hidden])')?.textContent ?? '')"
const press = (page, selector, text) => page.clickWhen(`[...document.querySelectorAll(${JSON.stringify(selector)})].find(one => one.textContent.trim() === ${JSON.stringify(text)} && one.offsetParent !== null)`)
const names = async ok => ({
  cards: (await ok('/api/cards')).map(one => one.name).sort(), books: (await ok('/api/worldbooks')).map(one => one.name).sort(),
  personas: (await ok('/api/personas')).items.map(one => one.name).sort(), presets: (await ok('/api/presets')).map(one => one.name).sort(),
})

/** An app with a card (its `scripts` on the page, its opening `html`), a preset in use, a chat open on it. */
async function setup(t, { size = DESKTOP, scripts = [], plugin = null, html = '', workshop = false, book = null } = {}) {
  const app = await instance(t)
  const { ok } = app
  await ok('/api/settings', { method: 'PUT', body: { privacyNotice: 1 } })
  const preset = await ok('/api/presets/import', upload(presetFile('细写')))
  await ok('/api/settings', { method: 'PUT', body: { presetId: preset.id } })
  const card = await ok('/api/cards/import', upload({ spec: 'chara_card_v2', data: { name: '阿青', first_mes: html ? `雨停了。\n\`\`\`html\n${html}\n\`\`\`` : '雨停了。', description: '剑客', extensions: { tavern_helper: { scripts } } } }))
  if (book) book = await ok('/api/worldbooks/import', upload(book))
  if (plugin) {
    const made = await ok('/api/plugins/import', upload(plugin))
    await ok(`/api/plugins/${made.id}`, { method: 'PUT', body: { on: true } })
    plugin = made
  }
  const chat = await ok('/api/chats', { method: 'POST', body: { cardId: card.id } })
  if (workshop) await app.app.store.saveCard({ ...await app.app.store.getCard(card.id), workshop: { id: 'w', version: '1.0.0' } })
  const page = await openPage('about:blank', size)
  t.after(() => page.close())
  if (size === PHONE) await page.resize(PHONE.width, PHONE.height)
  await page.cdp('Page.addScriptToEvaluateOnNewDocument', { source: "window.told = {}; window.confirm = text => { throw new Error('asked: ' + text) }; addEventListener('message', ({ data }) => { if (data?.told) Object.assign(told, data.told) })" })
  await page.cdp('Page.navigate', { url: app.base + '/' })
  await page.clickWhen("[...document.querySelectorAll('#card-list li')].find(li => li.textContent.includes('阿青'))")
  await page.until("document.querySelector('#transcript .msg')")
  const told = name => page.until(`told[${JSON.stringify(name)}]`, 20000)
  /** Runs `code` (an async function's body) in the frames that listen (LISTENS), → what it gave, or { error, code }. */
  let runs = 0
  const inFrame = async (selector, code) => {
    const name = `run${++runs}`
    await page.until(`(document.querySelector(${JSON.stringify(selector)})?.contentWindow.postMessage(${JSON.stringify({ run: code, name })}, '*'), told.${name})`, 20000)
    const { value, error, code: which } = await page.evaluate(`told.${name}`)
    return error === undefined ? value : { error, code: which }
  }
  return { ...app, page, card, preset, chat, plugin, book, told, inFrame }
}
// A frame that runs what the test tells it, once each.
const LISTENS = `const done = new Set()
addEventListener('message', async ({ data }) => {
  if (!data?.run || done.has(data.name)) return
  done.add(data.name)
  let said
  try { said = { value: (await (0, eval)('(async () => {' + data.run + '})')()) ?? null } } catch (error) { said = { error: String(error && error.message || error), code: error && error.code } }
  parent.postMessage({ told: { [data.name]: said } }, '*')
})`
const SCRIPT = 'iframe.script-frame'
const listener = script('听话', `${LISTENS}\n$(() => { document.body.innerHTML = '<p>在</p>' })\n// getPreset( loads the presets into this window`)

async function samplePlugin() {
  const dir = new URL('../creator-kit/templates/plugin-library/', import.meta.url)
  const plugin = JSON.parse(await readFile(new URL('plugin.json', dir), 'utf8'))
  const html = await readFile(new URL('src/panel.html', dir), 'utf8')
  // Its buttons pressed as the test says.
  plugin.pages.panel.html = html.replace('</body>', `<script>addEventListener('message', ({ data }) => { if (data?.shop) document.getElementById('shop').value = data.shop; if (data?.press) document.querySelector(data.press).click(); if (data?.ask) parent.postMessage({ told: { panel: document.body.innerText, busy: Boolean(document.querySelector('button:disabled')) } }, '*') })</` + 'script></body>')
  return plugin
}

for (const [where, size] of [['desktop', DESKTOP], ['phone', PHONE]]) {
  test(`the sample plugin: a card with its lorebook, a persona and a preset made, used, renamed, and taken back (${where})`, { skip, timeout: 120000 }, async t => {
    const { ok, page, plugin, chat } = await setup(t, { size, plugin: await samplePlugin() })
    assert.deepEqual((await ok('/api/global-scripts')).plugins.find(one => one.id === plugin.id).uses, ['panel', 'presets', 'personas', 'characters', 'books'], 'found in its code')
    const before = await names(ok)
    if (size === PHONE) {
      // The chat's opening closes the drawers, a moment after the chat shows.
      await new Promise(resolve => setTimeout(resolve, 1000))
      await page.click('#plugin-panels-open')
    }
    await page.until("document.querySelector('.plugin-panel iframe')")
    const inSight = "(() => { const box = document.querySelector('.plugin-panel iframe').getBoundingClientRect(); return box.width > 100 && box.left >= 0 && box.right <= innerWidth + 1 })()"
    await page.until(inSight)
    const tell = message => page.evaluate(`document.querySelector('.plugin-panel iframe').contentWindow.postMessage(${JSON.stringify(message)}, '*')`)
    const panel = async words => page.until(`(document.querySelector('.plugin-panel iframe').contentWindow.postMessage({ ask: 1 }, '*'), !told.busy && told.panel?.includes(${JSON.stringify(words)}))`, 20000)
    await panel('装上这一套')
    await tell({ press: '#install' })
    await panel('装好了')
    assert.deepEqual(await names(ok), {
      cards: [...before.cards, '林雨'].sort(), books: [...before.books, '雨夜书店'].sort(), personas: [...before.personas, '沈舟'].sort(), presets: [...before.presets, '雨夜书店（细写）'].sort(),
    })
    const made = (await ok('/api/cards')).find(one => one.name === '林雨')
    const [book] = await ok('/api/worldbooks')
    assert.deepEqual(made.worldbookIds, [book.id])
    // Four within three seconds are one notice, which opens the list.
    await page.until(`/插件「雨夜书店」改了 \\d+ 处/.test(${toast})`)
    assert.equal(await page.evaluate(inSight), true, 'the panel stays where the player has it')
    await bothThemes(page, `${where}-made`)

    await tell({ press: '#use' })
    await panel('用上了它的预设和人设')
    const used = await ok(`/api/chats/${chat.id}`)
    assert.deepEqual([used.presetName, used.names.user], ['雨夜书店（细写）', '沈舟'])
    await page.until(`${toast}.includes('「雨夜书店」让你在这段对话里改用「沈舟」')`)
    assert.match(await page.evaluate("document.querySelector('#chat-preset').textContent"), /雨夜书店（细写）/)

    await new Promise(resolve => setTimeout(resolve, 3200))
    await tell({ shop: '半山书局', press: '#rename button' })
    await panel('店名改成了「半山书局」')
    assert.match((await ok(`/api/cards/${made.id}/edit`)).description, /半山书局/)
    assert.match((await ok(`/api/worldbooks/${book.id}`)).entries[0].content, /半山书局/)

    // Edits of what it made a moment ago are the same records, told already. The player takes one back from 改动和回收站.
    await page.evaluate("document.querySelector('#open-settings').click()")
    await page.until("([...document.querySelectorAll('#settings-dialog .menu-entry')].find(one => one.querySelector('.menu-entry-title')?.textContent === '改动和回收站')?.click(), document.querySelector('dialog.changes[open]'))")
    await page.until("document.querySelectorAll('dialog.changes .change-row').length >= 4")
    await bothThemes(page, `${where}-changes`)
    const row = "[...document.querySelectorAll('dialog.changes .change-row')].find(one => one.textContent.includes('人设「沈舟'))"
    await page.clickWhen(`${row}.querySelector('button')`)
    await page.until(`${toast}.includes('已撤销')`)
    assert.ok(!(await names(ok)).personas.includes('沈舟'))
    assert.notEqual((await ok(`/api/chats/${chat.id}`)).names.user, '沈舟', 'the chat is not left on one that is gone')
    await page.evaluate("document.querySelector('dialog.changes').close(), document.querySelector('#settings-dialog').close()")

    // The rest by the plugin itself: one taken back already is passed over.
    await tell({ press: '#takeBack' })
    await panel('收回了')
    assert.deepEqual(await names(ok), before)
    assert.equal((await ok(`/api/chats/${chat.id}`)).presetName, '细写', 'back on the preset it had')
    await shot(page, `${where}-taken-back`)
  })
}

test('a card\'s script written for SillyTavern: a lorebook, a card with it, made global; persona, preset and avatar as Tavern Helper has them', { skip, timeout: 120000 }, async t => {
  const own = script('建卡', `$(async () => {
    const told = {}
    told.before = [getCharacterNames(), getPersonaNames(), getPresetNames(), getLoadedPresetName()]
    // The pattern cards use: a book, then a card on it, then the book for every chat.
    told.book = await createWorldbook('江湖规矩', [{ name: '规矩', content: '见面先抱拳。' }, { name: '客栈', content: '客栈在渡口。', strategy: { type: 'selective', keys: ['客栈'] } }])
    const blob = await (await fetch('data:image/png;base64,${PNG.toString('base64')}')).blob()
    told.card = await createCharacter('小二', { description: '跑堂的', first_messages: ['客官里边请。', '打烊了。'], worldbook: '江湖规矩', avatar: blob })
    told.twice = await createCharacter('小二', {})
    told.read = await getCharacter('小二')
    await rebindGlobalWorldbooks(['江湖规矩'])
    told.after = [getCharacterNames(), getGlobalWorldbookNames(), getCharWorldbookNames('current')]
    await rebindCharWorldbooks('current', { primary: '江湖规矩', additional: [] })
    told.bound = getCharWorldbookNames('current')
    // At once, as there, without waiting.
    const me = getPersona('current')
    told.me = [me.name, typeof (await me).avatar_id]
    told.persona = [await createPersona('沈舟', { title: '夜里', description: '忘了带伞' }), await createPersona('沈舟'), getPersonaNames()]
    told.renamed = (await updatePersonaWith('沈舟', one => ({ ...one, name: '沈周' }))).name
    told.preset = [await createPreset('抄本', getPreset('in_use')), getPresetNames(), loadPreset('没有'), loadPreset('抄本')]
    // Not the old preset's content into the new one.
    told.loaded = (await updatePresetWith('in_use', one => { one.prompts.find(p => p.id === 'style').content = '长句。'; return one })).prompts.find(p => p.id === 'style').content
    told.now = getLoadedPresetName()
    told.other = (await setPreset('细写', { settings: { temperature: 0.4 } })).settings.temperature
    told.gone = [await deletePreset('没有'), await deletePersona('沈周'), await deleteCharacter('没有')]
    told.failed = await replaceCharacter('没有这张', {}).catch(error => error.code)
    const answer = await importRawCharacter('掌柜', new Blob([JSON.stringify({ spec: 'chara_card_v2', data: { name: '掌柜', first_mes: '住店？' } })]))
    told.imported = [answer.ok, Boolean((await answer.json()).file_name), await importRawWorldbook('渡口志', JSON.stringify({ entries: { 0: { uid: 0, key: ['渡口'], content: '渡口三更不开船。' } } }))]
    parent.postMessage({ told: { story: told } }, '*')
  })`)
  const { app, ok, page, card, preset, chat, told } = await setup(t, { scripts: [own] })
  await told('story')
  const story = await page.evaluate('told.story')
  assert.deepEqual(story.before, [['阿青'], ['你'], ['细写'], '细写'])
  assert.deepEqual([story.book, story.card, story.twice], [true, true, false])
  assert.deepEqual([story.read.description, story.read.first_messages, story.read.worldbook], ['跑堂的', ['客官里边请。', '打烊了。'], '江湖规矩'])
  assert.deepEqual(story.after, [['阿青', '小二'], ['江湖规矩'], { primary: null, additional: [] }])
  assert.deepEqual(story.bound, { primary: '江湖规矩', additional: [] })
  assert.deepEqual(story.me, ['你', 'string'])
  assert.deepEqual(story.persona, [true, false, ['你', '沈舟']])
  assert.equal(story.renamed, '沈周')
  assert.deepEqual([story.preset[0], [...story.preset[1]].sort(), story.preset[2], story.preset[3]], [true, ['抄本', '细写'], false, true])
  assert.deepEqual([story.loaded, story.now, story.other], ['长句。', '抄本', 0.4])
  assert.deepEqual([story.gone, story.failed, story.imported], [[false, true, false], 'not-found', [true, true, true]])

  const made = (await ok('/api/cards')).find(one => one.name === '小二')
  assert.equal(made.hasAvatar, true, 'the Blob became its picture')
  const books = (await ok('/api/worldbooks')).sort((a, b) => b.constant - a.constant)
  assert.deepEqual(books.map(one => [one.name, one.global, one.constant]), [['江湖规矩', true, 1], ['渡口志', false, 0]], 'an entry with no type and no keywords is always there')
  assert.deepEqual(made.worldbookIds, [books[0].id])
  const now = await ok(`/api/chats/${chat.id}`)
  assert.equal(now.presetName, '抄本')
  assert.equal((await app.store.getChat(chat.id)).systemPrompt.split('见面先抱拳').length, 2, 'read once in the prefix')
  const styleOf = async id => (await ok(`/api/presets/${id}`)).prompts.find(p => p.id === 'style').content
  assert.equal(await styleOf(preset.id), '写得简短，多用白描。')
  assert.equal(await styleOf(now.presetId), '长句。')
  await page.until("[...document.querySelectorAll('#card-list li')].some(li => li.textContent.includes('小二')) && [...document.querySelectorAll('#card-list li')].some(li => li.textContent.includes('掌柜'))")
  assert.equal((await ok(`/api/cards/${card.id}/edit`)).worldbookIds.length, 1)
  await shot(page, 'card-script')
  await page.until(`/角色卡「阿青」的脚本改了 \\d+ 处/.test(${toast})`)
})

test('a card\'s script written for SillyTavern\'s own interface: a preset\'s entry, a lorebook and the card\'s own field read, changed, saved and read back; the player takes it back', { skip, timeout: 120000 }, async t => {
  // As such scripts are: getContext(), the manager by its API's name, everything read at once.
  const own = script('预设小助手', `$(async () => {
    const told = {}
    const ctx = SillyTavern.getContext()
    const { eventSource, event_types, loadWorldInfo, saveWorldInfo, getWorldInfoNames, writeExtensionField, characterId } = ctx
    const manager = ctx.getPresetManager('openai')
    if (!manager) return parent.postMessage({ told: { st: { other: true } } }, '*')
    const name = manager.getSelectedPresetName()
    const preset = structuredClone(manager.getCompletionPresetByName(name))
    told.before = [name, manager.getAllPresets(), preset.prompts.length]
    const style = preset.prompts.find(p => p.name === '文风')
    style.content = '多写雨声。'
    preset.prompts.push({ identifier: 'helper_note', name: '小助手', role: 'system', content: '不要总结。', system_prompt: false, marker: false, injection_position: 0, injection_depth: 4, forbid_overrides: false })
    const { order } = preset.prompt_order.find(one => one.character_id === 100001) ?? preset.prompt_order[0]
    order.unshift({ identifier: 'helper_note', enabled: true })
    preset.extensions = { ...preset.extensions, helper: { version: 2 } }
    await manager.savePreset(name, preset)
    const again = manager.getCompletionPresetByName(name)
    told.after = [again.prompts.find(p => p.name === '文风').content, again.prompt_order[0].order[0].identifier, manager.readPresetExtensionField({ path: 'helper.version' })]
    // Another preset: made, not switched to; read with a wait; switched to by its value.
    await manager.savePreset('雨天', { ...again, temperature: 0.6 }, { skipUpdate: true })
    told.other = [manager.getSelectedPresetName(), (await manager.getCompletionPresetByName('雨天')).temperature, manager.getAllPresets().includes('雨天')]
    try { manager.getCompletionPresetByName('雨天').prompts } catch (error) { told.early = error.message }
    try { await manager.savePreset('基础预设', again) } catch (error) { told.stock = error.message }

    const world = await loadWorldInfo('江湖')
    world.entries[0].content = '渡口改在城南。'
    world.entries[1] = { ...world.entries[0], uid: 1, key: ['灯'], comment: '新的', content: '灯是红的。' }
    await saveWorldInfo('江湖', world, true)
    await saveWorldInfo('新志', { entries: { 0: { uid: 0, key: ['桥'], keysecondary: [], comment: '桥', content: '桥断了。', order: 100, position: 0, disable: false } } })
    told.books = [getWorldInfoNames(), Object.values((await loadWorldInfo('江湖')).entries).map(one => one.content)]

    await writeExtensionField(characterId, 'helper', { 次数: 1, avatar: 'data:text/plain,x' })
    told.field = ctx.characters[characterId].data.extensions.helper
    manager.selectPreset(manager.findPreset('雨天'))
    parent.postMessage({ told: { st: told } }, '*')
  })`)
  const { ok, page, card, preset, chat, book, told } = await setup(t, { scripts: [own], book: { name: '江湖', entries: { 0: { uid: 0, key: ['渡口'], content: '渡口在城东。', sticky: 2 } } } })
  await told('st')
  const said = await page.evaluate('told.st')
  assert.deepEqual(said.before, ['细写', ['细写'], 3])
  assert.deepEqual(said.after, ['多写雨声。', 'helper_note', 2])
  assert.deepEqual(said.other, ['细写', 0.6, true])
  assert.match(said.early, /「雨天」.*await/)
  assert.match(said.stock, /应用自带的预设/)
  // In the order of the computer's own language: which of the two is first is not the same everywhere.
  assert.deepEqual([said.books[0].toSorted(), said.books[1]], [['江湖', '新志'].toSorted(), ['渡口改在城南。', '灯是红的。']])
  assert.deepEqual(said.field, { 次数: 1, avatar: 'data:text/plain,x' })
  await page.until(`fetch('/api/chats/${chat.id}').then(answer => answer.json()).then(one => one.presetName === '雨天')`)
  const kept = await ok(`/api/presets/${preset.id}`)
  assert.deepEqual([kept.prompts[0].id, kept.prompts.find(p => p.id === 'style').content], ['helper_note', '多写雨声。'])
  assert.deepEqual((await ok(`/api/worldbooks/${book.id}/export`)).entries[0].sticky, 2, 'what the app does not use is still there')
  assert.deepEqual((await ok(`/api/cards/${card.id}/extensions`)).helper, { 次数: 1, avatar: 'data:text/plain,x' }, 'a picture of its own is not made the card\'s')
  // Told, and taken back by the player from 改动和回收站.
  await page.until(`${toast}.includes('让这段对话改用预设「雨天」')`)
  await page.evaluate("document.querySelector('#open-settings').click()")
  await page.until("([...document.querySelectorAll('#settings-dialog .menu-entry')].find(one => one.querySelector('.menu-entry-title')?.textContent === '改动和回收站')?.click(), document.querySelector('dialog.changes[open]'))")
  await page.until("document.querySelectorAll('dialog.changes .change-row').length >= 5")
  await shot(page, 'st-script-changes')
  await page.clickWhen("[...document.querySelectorAll('dialog.changes .change-row')].find(one => one.textContent.includes('预设「细写」'))?.querySelector('button')")
  await page.until(`${toast}.includes('已撤销')`)
  const back = await ok(`/api/presets/${preset.id}`)
  assert.deepEqual([back.prompts.length, back.prompts.find(p => p.id === 'style').content], [3, '写得简短，多用白描。'])
})

test('a reply\'s own page goes on after its change; one asked on the card\'s behalf 不允许 before stays so; a plugin only with what it declared and is on', { skip, timeout: 120000 }, async t => {
  const page1 = `<!doctype html><html><body><p>状态</p><script>window.born = Math.random()\n${LISTENS}</` + 'script></body></html>'
  const plugin = {
    format: PLUGIN_FORMAT, version: 1, name: '只看人设', about: '', scripts: [],
    // `personas` is found by its call; the rest only by names put together as it runs.
    pages: { panel: { title: '面板', html: `<p>面板</p><script>window.mine = () => CicaTavern.personas.list()\n${LISTENS}</` + 'script>' } },
  }
  const { ok, page, card, plugin: made, inFrame, chat } = await setup(t, { html: page1, plugin, workshop: true })
  const REPLY = '#transcript iframe.card-frame'
  const PANEL = '.plugin-panel iframe'
  await page.until(`document.querySelector('${PANEL}') && document.querySelector('${REPLY}')`)
  // The chat opened at the start may be shown once more for the card clicked, its frame made anew: read once it stays.
  let born = null
  for (let last; born === null; last = await inFrame(REPLY, 'return window.born')) {
    if (last !== undefined && last === await inFrame(REPLY, 'return window.born')) born = last
    else await new Promise(resolve => setTimeout(resolve, 700))
  }
  // Nothing a message shows is another: its frame stays, and what comes after the wait runs. No question.
  assert.equal(await inFrame(REPLY, "await updatePersonaWith('current', one => ({ ...one, description: '佩剑' })); await updateCharacterWith('current', one => ({ ...one, creator_notes: '改过' })); await updatePresetWith('in_use', one => { one.prompts.find(p => p.id === 'style').enabled = false; return one }); return window.born"), born)
  await new Promise(resolve => setTimeout(resolve, 1500))
  assert.equal(await inFrame(REPLY, 'return window.born'), born)
  await new Promise(resolve => setTimeout(resolve, 1700))
  assert.equal((await ok('/api/personas')).items[0].description, '佩剑')
  // Another preset than the chat's, by a card from the workshop: done, said.
  assert.equal(await inFrame(REPLY, "return await createPreset('新的')"), true)
  await page.until(`${toast}.includes('角色卡「阿青」的脚本新建了预设「新的」')`)
  assert.equal((await inFrame(REPLY, "return await updatePresetWith('新的', one => ({ ...one, prompts: [...one.prompts, { id: 'x', name: '加的', enabled: true, role: 'system', content: '一句。', position: { type: 'relative' } }] }))")).prompts.some(one => one.content === '一句。'), true)
  // SillyTavern's own ways, in a reply's page: awaited, as it has only the presets' names.
  assert.deepEqual(await inFrame(REPLY, `const { getPresetManager, loadWorldInfo, saveWorldInfo } = SillyTavern.getContext()
    const manager = getPresetManager()
    const preset = await manager.getCompletionPresetByName(manager.getSelectedPresetName())
    preset.prompts.find(p => p.identifier === 'main').content = '你来讲。'
    await manager.savePreset(manager.getSelectedPresetName(), preset)
    await saveWorldInfo('小记', { entries: { 0: { uid: 0, key: ['伞'], content: '伞是蓝的。' } } })
    return [(await manager.getCompletionPresetByName('细写')).prompts.find(p => p.identifier === 'main').content, (await loadWorldInfo('小记')).entries[0].content]`), ['你来讲。', '伞是蓝的。'])
  // And a plugin's page, with what it declared.
  for (const code of ["await SillyTavern.getPresetManager().savePreset('x', { prompts: [{ identifier: 'a', content: 'b' }] })", "await SillyTavern.loadWorldInfo('小记')", "await SillyTavern.writeExtensionField(SillyTavern.characterId, 'a', 1)"]) assert.equal((await inFrame(PANEL, code)).code, 'undeclared', code)
  // Its 不允许 from before, as this browser kept it.
  await page.evaluate(`localStorage.setItem('agent-tavern:frame-permissions', ${JSON.stringify(JSON.stringify({ [card.id]: { preset: 'deny' } }))})`)
  await page.evaluate('location.reload()')
  await page.until(`document.querySelector('${PANEL}') && document.querySelector('${REPLY}')`)
  const denied = await inFrame(REPLY, "return await createPreset('再来一个')")
  assert.deepEqual([denied.code, (await ok('/api/presets')).length], ['not-allowed', 2])
  assert.match(denied.error, /你没有允许「阿青」改预设/)
  // Taken off where it is kept: the row is there only for such an answer.
  await page.clickWhen("[...document.querySelectorAll('#card-list li')].find(li => li.textContent.includes('阿青')).querySelector('.item-more, .item-edit')")
  await page.clickWhen("[...document.querySelectorAll('button, [role=menuitem]')].find(one => one.textContent.includes('卡片界面权限…') && one.offsetParent)")
  await page.until("document.querySelector('.card-permissions[open]')?.textContent.includes('改预设')")
  await shot(page, 'permissions-denied')
  await press(page, '.card-permissions button', '允许')
  await page.until("!document.querySelector('.card-permissions[open]').textContent.includes('改预设')")
  await page.evaluate("document.querySelector('.card-permissions').close()")
  assert.equal(await inFrame(REPLY, "return await createPreset('再来一个')"), true)

  assert.deepEqual((await inFrame(PANEL, 'return await CicaTavern.personas.list()')).map(one => one.current), [true])
  assert.equal((await inFrame(PANEL, "return await CicaTavern['pre' + 'sets'].list()")).code, 'undeclared')
  assert.equal((await inFrame(PANEL, "return await window['create' + 'Character']('甲')")).code, 'undeclared')
  // What it is not given: the names of the player's other cards.
  assert.deepEqual(await inFrame(PANEL, 'return getCharacterNames()'), ['阿青'])
  // Made, and deleted: each is one notice, and the player's 撤销 there takes it back.
  const has = async name => (await ok('/api/personas')).items.some(one => one.name === name)
  for (const [code, said, before, after] of [
    ["return (window.id = (await CicaTavern.personas.create({ name: '沈舟' })).id)", '插件「只看人设」新建了人设「沈舟」', true, false],
    ["await CicaTavern.personas.create({ name: '老周' }).then(one => (window.id = one.id)); return 1", '插件「只看人设」新建了人设「老周」', true, null],
    ['await CicaTavern.personas.remove(window.id); return 1', '插件「只看人设」删除了人设「老周」', false, true],
  ]) {
    await new Promise(resolve => setTimeout(resolve, 3200))
    await inFrame(PANEL, code)
    await page.until(`${toast}.includes('${said}')`)
    const name = /「([^」]+)」$/.exec(said)[1]
    assert.equal(await has(name), before)
    if (after === null) continue
    await press(page, '.toast button', '撤销')
    await page.until(`/已撤销|已还原人设/.test(${toast})`)
    assert.equal(await has(name), after)
  }
  await ok(`/api/plugins/${made.id}/abilities`, { method: 'PUT', body: { code: 'personas', on: false } })
  const off = await (async () => {
    for (let i = 0; i < 40; i++) {
      const said = await inFrame(PANEL, 'return await CicaTavern.personas.list()')
      if (said.code) return said
      await new Promise(resolve => setTimeout(resolve, 150))
    }
  })()
  assert.equal(off?.code, 'not-allowed')
  assert.equal(await inFrame(PANEL, "return CicaTavern.has('personas.list')"), true)
  assert.ok(card.id && chat.id)
})

// ─── A window editing the same thing meanwhile (web/edit-elsewhere.js) ───
const BY = { kind: 'plugin', id: 'p1', name: '管家' }
/** Writes `text` in the field `find` gives, as the player does: in it, not saved. */
const write = (page, find, text) => page.until(`(() => { const field = ${find}; if (!field) return false; field.focus(); field.value = ${JSON.stringify(text)}; field.dispatchEvent(new Event('input', { bubbles: true })); return document.activeElement === field })()`)
const leave = page => page.evaluate("(() => { const at = document.activeElement; at.dispatchEvent(new Event('change', { bubbles: true })); at.blur() })()")
const NOTE = "document.querySelector('dialog[open] .elsewhere')?.textContent ?? ''"

for (const [where, size] of [['desktop', DESKTOP], ['phone', PHONE]]) {
  test(`a preset, a persona, a card and a lorebook open to be edited while a plugin changes them: shown anew, but for what the player is writing (${where})`, { skip, timeout: 120000 }, async t => {
    const { app, ok, page, card, preset } = await setup(t, { size })
    const { changes } = app
    const { item: persona } = await ok('/api/personas', { method: 'POST', body: { name: '沈舟', title: '夜里', description: '忘了带伞' } })
    const book = await ok('/api/worldbooks/import', upload({ name: '江湖', entries: { 0: { uid: 0, comment: '灯会', key: ['灯'], content: '灯会在初七。' }, 1: { uid: 1, comment: '渡口', key: ['渡口'], content: '渡口三更不开船。' } } }))
    await page.evaluate('location.reload()')
    await page.until("document.querySelector('#transcript .msg')")
    const edit = (key, fn) => changes.run({ by: BY }, op => op.edit(key, fn))

    // The preset: nothing written, so it is as it is now; the entry stays open.
    await page.evaluate("document.querySelector('#open-presets').click()")
    await page.clickWhen("[...document.querySelectorAll('#preset-list li')].find(li => li.textContent.includes('细写'))")
    // Read again as it is picked.
    const picked = () => new Promise(resolve => setTimeout(resolve, 600))
    await picked()
    const row = "document.querySelector('#prompt-list [data-id=\"style\"]')"
    await page.clickWhen(`${row}?.querySelector('.prow-name')`)
    await page.until(`${row}.querySelector('textarea')`)
    await edit(`preset:${preset.id}`, doc => { doc.preset.prompts.find(p => p.id === 'style').content = '插件改的文风。' })
    await page.until(`${row}.querySelector('textarea')?.value === '插件改的文风。' && ${row}.classList.contains('open')`)
    // Being written in: kept, said beside it; the rest once it is saved.
    await write(page, `${row}.querySelector('textarea')`, '我写到一半的文风')
    await edit(`preset:${preset.id}`, doc => { doc.preset.prompts.find(p => p.id === 'style').content = '插件又改了。'; doc.preset.prompts.find(p => p.id === 'main').name = '主提示二' })
    await page.until(`(${NOTE}).includes('你正在写的这一格不动')`)
    assert.equal(await page.evaluate(`${row}.querySelector('textarea').value`), '我写到一半的文风')
    await bothThemes(page, `${where}-elsewhere-preset`)
    await write(page, `${row}.querySelector('textarea')`, '我写完的文风')
    await leave(page)
    await page.until("document.querySelector('#prompt-list [data-id=\"main\"]').textContent.includes('主提示二') && !document.querySelector('dialog[open] .elsewhere')")
    assert.equal((await ok(`/api/presets/${preset.id}`)).prompts.find(p => p.id === 'style').content, '我写完的文风')
    // Deleted while it is open: the window goes to another.
    await changes.run({ by: BY }, op => op.remove(`preset:${preset.id}`))
    await page.until("!document.querySelector('#preset-list').textContent.includes('细写') && document.querySelector('#preset-main').textContent.includes('基础预设')")
    await page.evaluate("document.querySelector('#preset-dialog').close()")

    // The persona: one field being written, another changed: both stay.
    await page.evaluate("document.querySelector('#open-settings').click()")
    await page.evaluate(`import('/personas.js').then(() => 1)`)
    await page.clickWhen("[...document.querySelectorAll('#settings-dialog button, #settings-dialog summary')].find(one => /^写作/.test(one.textContent.trim()) && one.offsetParent)")
    await page.clickWhen("[...document.querySelectorAll('#settings-dialog .menu-entry')].find(one => one.querySelector('.menu-entry-title')?.textContent === '你的角色')")
    await page.until("document.querySelector('#persona-dialog').open || ([...document.querySelectorAll('#settings-dialog button')].find(one => /管理|编辑/.test(one.textContent) && one.offsetParent)?.click(), false)")
    await page.clickWhen("[...document.querySelectorAll('#persona-list li')].find(li => li.textContent.includes('沈舟'))")
    const field = label => `document.querySelector('#persona-main [aria-label="${label}"]')`
    await page.until(`${field('名字')}?.value === '沈舟'`)
    await write(page, field('名字'), '沈周')
    await edit(`persona:${persona.id}`, item => ({ ...item, description: '插件写的设定' }))
    await page.until(`(${NOTE}).includes('你正在写的这一格不动')`)
    await shot(page, `${where}-elsewhere-persona`)
    await leave(page)
    await page.until(`${field('角色设定')}?.value === '插件写的设定' && ${field('名字')}.value === '沈周'`)
    const saved = (await ok('/api/personas')).items.find(one => one.id === persona.id)
    assert.deepEqual([saved.name, saved.description], ['沈周', '插件写的设定'], 'neither over the other')
    // Deleted under what is being written: the words stay to be copied.
    await write(page, field('角色设定'), '写了很多字')
    await changes.run({ by: BY }, op => op.remove(`persona:${persona.id}`))
    await page.until(`(${NOTE}).includes('在别处被删掉了')`)
    assert.equal(await page.evaluate(`${field('角色设定')}.value`), '写了很多字')
    await shot(page, `${where}-elsewhere-gone`)
    await page.evaluate("for (const one of document.querySelectorAll('dialog[open]')) one.close()")

    // The lorebook.
    await page.evaluate("document.querySelector('#open-books').click()")
    await page.clickWhen("[...document.querySelectorAll('#book-list li')].find(li => li.textContent.includes('江湖'))")
    await picked()
    const entry = uid => `document.querySelector('#book-entries [data-uid="${uid}"]')`
    await page.clickWhen(`${entry(0)}?.querySelector('.prow-name')`)
    await write(page, `${entry(0)}?.querySelector('textarea')`, '灯会在十五。')
    await edit(`book:${book.id}`, doc => { doc.entries[1].comment = '渡口（改）' })
    await page.until(`(${NOTE}).includes('你正在写的这一格不动')`)
    await leave(page)
    await page.until(`${entry(1)}.textContent.includes('渡口（改）')`)
    assert.deepEqual((await ok(`/api/worldbooks/${book.id}`)).entries.map(one => [one.comment, one.content]), [['灯会', '灯会在十五。'], ['渡口（改）', '渡口三更不开船。']])
    await page.evaluate("document.querySelector('#book-dialog').close()")

    // The card, two openings saved together: the one the plugin wrote is not put back as it was.
    await ok(`/api/cards/${card.id}/edit`, { method: 'PUT', body: { greetings: ['雨停了。', '天亮了。'] } })
    if (size === PHONE) await page.evaluate("document.querySelector('#toggle-left')?.click()")
    await page.clickWhen("[...document.querySelectorAll('#card-list li')].find(li => li.textContent.includes('阿青')).querySelector('.item-more, .item-edit')")
    await page.clickWhen("[...document.querySelectorAll('button, [role=menuitem]')].find(one => one.textContent.includes('修改角色卡') && one.offsetParent)")
    const opening = n => `document.querySelector('#card-edit-dialog [aria-label="开场白 ${n}"]')`
    await page.until(`${opening(2)}?.value === '天亮了。'`)
    await write(page, opening(1), '雨还没停。')
    await edit(`card:${card.id}`, doc => { doc.card.alternateGreetings = ['插件写的第二条。', '插件加的第三条。']; doc.card.description = '插件写的描述' })
    await page.until(`(${NOTE}).includes('你正在写的这一格不动')`)
    await shot(page, `${where}-elsewhere-card`)
    await leave(page)
    await page.until(`${opening(3)}?.value === '插件加的第三条。'`)
    const now = await ok(`/api/cards/${card.id}/edit`)
    assert.deepEqual([now.greetings, now.description], [['雨还没停。', '插件写的第二条。', '插件加的第三条。'], '插件写的描述'])
    await changes.run({ by: BY }, op => op.remove(`card:${card.id}`))
    await page.until("!document.querySelector('#card-edit-dialog').open")
  })
}

const openCard = (page, name) => page.clickWhen(`[...document.querySelectorAll('#card-list li')].find(li => li.textContent.includes('${name}'))`)
const wait = ms => new Promise(resolve => setTimeout(resolve, ms))

test('asked in one chat and done after another was opened: it is still the first one\'s card and preset', { skip, timeout: 120000 }, async t => {
  const { ok, page, card, chat, inFrame, preset } = await setup(t, { scripts: [listener] })
  const other = await ok('/api/cards/import', upload({ spec: 'chara_card_v2', data: { name: '白芷', first_mes: '你来了。', description: '药师' } }))
  const { id: otherChat } = await ok('/api/chats', { method: 'POST', body: { cardId: other.id } })
  await ok('/api/presets/import', upload(presetFile('粗写')))
  await page.evaluate('location.reload()')
  await openCard(page, '阿青')
  await inFrame(SCRIPT, 'return 1')
  // Held until the other chat is open: a call ahead of these that takes its time.
  await page.evaluate("(() => { const real = window.fetch; window.held = new Promise(resolve => (window.letGo = resolve)); window.fetch = async (...args) => { if (String(args[0]).includes('library-writes')) await held; return real(...args) } })()")
  await inFrame(SCRIPT, "createPersona('路人'); replaceCharacter('current', { description: '阿青的新设定' }); loadPreset('粗写'); return 1")
  await openCard(page, '白芷')
  await page.until("document.querySelector('#transcript').textContent.includes('你来了')")
  await page.evaluate('letGo()')
  await page.until(`fetch('/api/chats/${chat.id}').then(res => res.json()).then(one => (window.now = one.presetName)), window.now === '粗写'`, 10000)
  const about = async id => (await ok(`/api/cards/${id}/edit`)).description
  assert.deepEqual([await about(card.id), await about(other.id)], ['阿青的新设定', '药师'])
  assert.equal((await ok(`/api/chats/${otherChat}`)).presetId, preset.id)
  await wait(500)
  assert.ok(await page.evaluate("document.querySelector('#transcript').textContent.includes('你来了')"), 'the chat on the page stays')
})

test('设置 open while a script mounts a lorebook, 正则 while one adds a regex: shown, and a save there takes neither away', { skip, timeout: 120000 }, async t => {
  const { app, ok, page, card, preset, inFrame } = await setup(t, { scripts: [listener] })
  const [river, lamp] = await Promise.all(['江湖', '灯谱'].map(name => ok('/api/worldbooks/import', upload({ name, entries: { 0: { uid: 0, key: ['灯'], content: name } } }))))
  await ok(`/api/presets/${preset.id}/regex`, { method: 'PUT', body: { scripts: [{ id: 'r1', scriptName: '玩家的正则', findRegex: '/a/g', replaceString: 'b', placement: [2], disabled: false }] } })
  await page.evaluate('location.reload()')
  await openCard(page, '阿青')
  await inFrame(SCRIPT, 'return 1')
  await page.evaluate("document.querySelector('#open-settings').click()")
  await page.until("document.querySelector('#settings-dialog').open")
  const box = id => `document.querySelector('#book-options input[value="${id}"]')`
  const mounts = async () => (await app.store.getCard(card.id)).worldbookIds
  const save = async () => {
    await page.evaluate("for (const one of document.querySelectorAll('.toast')) one.textContent = ''; [...document.querySelectorAll('#settings-dialog button')].find(one => one.textContent.trim() === '保存').click()")
    await page.until(`[...document.querySelectorAll('.toast')].some(one => one.textContent.includes('设置已保存'))`)
  }
  await inFrame(SCRIPT, "await rebindCharWorldbooks('current', { primary: '江湖' })")
  await page.until(`${box(river.id)}?.checked`)
  await save()
  assert.deepEqual(await mounts(), [river.id])
  // Turned by the player, while a script takes another off that this page has not heard of: both hold.
  await page.evaluate(`${box(lamp.id)}.click()`)
  await app.store.changeCards(one => ({ id: one.id }), row => row.id === card.id, one => { one.worldbookIds = [] })
  await save()
  assert.deepEqual(await mounts(), [lamp.id])

  await page.clickWhen("[...document.querySelectorAll('#settings-dialog button, #settings-dialog summary')].find(one => /^写作/.test(one.textContent.trim()) && one.offsetParent)")
  await page.clickWhen("[...document.querySelectorAll('#settings-dialog .menu-entry')].find(one => one.querySelector('.menu-entry-title')?.textContent === '正则')")
  await page.until("document.querySelector('#regex-dialog').open")
  await page.clickWhen("[...document.querySelectorAll('#regex-list li')].find(li => li.textContent.includes('细写'))")
  const row = id => `document.querySelector('#regex-scripts [data-id="${id}"]')`
  const add = (id, name) => inFrame(SCRIPT, `await updatePresetWith('in_use', one => { one.extensions.regex_scripts.push({ ...one.extensions.regex_scripts[0], id: '${id}', script_name: '${name}', find_regex: '/x/g' }); return one }); return 1`)
  await add('mine', '脚本加的')
  await page.until(`${row('mine')}?.textContent.includes('脚本加的')`)
  await page.clickWhen(`${row('r1')}.querySelector('.switch')`)
  await page.until(`${toast}.includes('已保存')`)
  const kept = async () => (await app.store.getPreset(preset.id)).regexScripts.map(one => [one.scriptName, one.disabled])
  assert.deepEqual(await kept(), [['玩家的正则', true], ['脚本加的', false]])
  // Being written in: the words stay, what else is new shows; one taken away meanwhile is left as a new one.
  const name = id => `${row(id)}?.querySelector('.regex-form input')`
  await page.clickWhen(`${row('r1')}.querySelector('.prow-edit')`)
  await write(page, name('r1'), '写到一半')
  await add('more', '又加的')
  await page.until(row('more'))
  assert.deepEqual([await page.evaluate(`${name('r1')}.value`), await page.evaluate(`document.activeElement === ${name('r1')}`)], ['写到一半', true])
  await inFrame(SCRIPT, "await updatePresetWith('in_use', one => { one.extensions.regex_scripts.find(one => one.id === 'r1').find_regex = '/c/g'; return one }); return 1")
  await page.until(`${row('r1')}.querySelector('.elsewhere')?.textContent.includes('你写的还在')`)
  await bothThemes(page, 'elsewhere-regex-kept')
  await inFrame(SCRIPT, "await updatePresetWith('in_use', one => { one.extensions.regex_scripts = one.extensions.regex_scripts.filter(one => one.id !== 'r1'); return one }); return 1")
  await page.until(`!${row('r1')} && ${name('draft')}?.value === '写到一半'`)
  await page.until(`${row('draft')}.querySelector('.elsewhere')?.textContent.includes('留成了一条新的')`)
  await shot(page, 'elsewhere-regex')
  assert.deepEqual((await kept()).map(one => one[0]), ['脚本加的', '又加的'])
})

test('a preset switched to is what comes next goes by; back to the one before at once; the whole of it read in a script window', { skip, timeout: 120000 }, async t => {
  const sent = []
  const model = createServer(async (req, res) => {
    let text = ''
    for await (const chunk of req) text += chunk
    sent.push(text)
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ choices: [{ message: { content: '她点头。' }, finish_reason: 'stop' }], usage: { prompt_tokens: 1, completion_tokens: 1 } }))
  })
  await new Promise(resolve => model.listen(0, '127.0.0.1', resolve))
  t.after(() => (model.closeAllConnections(), model.close()))
  const { ok, page, chat, inFrame, preset } = await setup(t, { scripts: [listener] })
  const provider = await ok('/api/providers', { method: 'POST', body: { name: '本机', api: 'openai-completions', baseURL: `http://127.0.0.1:${model.address().port}/v1`, apiKey: 'sk', models: ['w'] } })
  await ok('/api/settings', { method: 'PUT', body: { model: `${provider.id}/w` } })
  await page.evaluate('location.reload()')
  await openCard(page, '阿青')
  await page.evaluate('window.confirm = () => true')
  assert.equal(await inFrame(SCRIPT, "await createPreset('总结', { ...getPreset('in_use'), prompts: getPreset('in_use').prompts.map(one => one.id === 'main' ? { ...one, content: '你是写总结的。' } : one) }); return getPresetNames().length"), 2)
  assert.deepEqual(await inFrame(SCRIPT, "const old = getLoadedPresetName(); loadPreset('总结'); const text = await generate({ user_input: '写一段' }); loadPreset(old); return [old, text]"), ['细写', '她点头。'])
  assert.match(sent.at(-1), /你是写总结的/)
  // To another and straight back, and a write by name meanwhile goes to the one named.
  await page.until(`fetch('/api/chats/${chat.id}').then(res => res.json()).then(one => (window.now = one.presetName)), window.now === '细写'`)
  const said = await inFrame(SCRIPT, "await new Promise(done => setTimeout(done, 300)); const answers = [loadPreset('总结'), loadPreset('总结')]; const wrote = replacePreset('细写', { ...await CicaTavern.presets.get('" + preset.id + "'), settings: { temperature: 0.3 } }).catch(error => error.message); answers.push(loadPreset('细写'), await wrote ?? null); await updatePresetWith('in_use', one => one); return [...answers, getLoadedPresetName()]")
  assert.deepEqual(said, [true, true, true, null, '细写'])
  assert.equal((await ok(`/api/chats/${chat.id}`)).presetId, preset.id)
  assert.equal((await ok(`/api/presets/${preset.id}`)).params.temperature, 0.3)

  assert.deepEqual(await inFrame(SCRIPT, "await updatePresetWith('in_use', one => { one.extensions.tavern_helper.scripts.push({ type: 'script', id: 'p1', name: '预设面板', content: '1', enabled: true, info: '', button: { enabled: true, buttons: [] }, data: {} }); return one }); await createPreset('副本', getPreset('in_use')); return (await CicaTavern.presets.get((await CicaTavern.presets.list()).find(one => one.name === '副本').id)).extensions.tavern_helper.scripts.map(one => one.name)"), ['预设面板'])
  // A keyword given as a RegExp.
  assert.deepEqual(await inFrame(SCRIPT, "const { id } = await CicaTavern.books.create('暗号', [{ name: '一', content: '话', strategy: { type: 'selective', keys: [/foo/i, 'bar'] } }]); await createWorldbook('口令', [{ name: '一', content: '话', strategy: { type: 'selective', keys: [/天.*虎/] } }]); return [(await CicaTavern.books.get(id)).entries[0].strategy.keys, (await getWorldbook('口令'))[0].strategy.keys]"), [['/foo/i', 'bar'], ['/天.*虎/']])
})

test('快捷开关 switched by the player: a script that changes another entry of the preset leaves it so; each change is read by its window once', { skip, timeout: 120000 }, async t => {
  const { ok, page, inFrame, preset } = await setup(t, { scripts: [listener] })
  await ok(`/api/presets/${preset.id}`, { method: 'PUT', body: { quick: ['style'] } })
  await page.evaluate('location.reload()')
  await openCard(page, '阿青')
  assert.equal(await inFrame(SCRIPT, "return getPreset('in_use').prompts.find(one => one.id === 'style').enabled"), true)
  await page.clickWhen("document.querySelector('#quick-open:not([hidden]):not([disabled])')")
  await page.clickWhen("document.querySelector('#quick-list input')")
  await page.clickWhen("document.querySelector('#quick-apply:not([disabled])')")
  await page.until("!document.querySelector('#quick-dialog').open")
  const entries = async () => (await ok(`/api/presets/${preset.id}`)).prompts.filter(one => ['main', 'style'].includes(one.id)).map(one => [one.enabled, one.content])
  assert.equal((await entries())[1][0], false)
  // Its window is told, for a script that reads at once.
  await page.until("(document.querySelector('iframe.script-frame').contentWindow.postMessage({ run: \"return getPreset('in_use').prompts.find(one => one.id === 'style').enabled\", name: 'told' + Math.floor(Date.now() / 200) }, '*'), Object.keys(told).some(key => key.startsWith('told') && told[key].value === false))")
  await wait(1500)
  const reads = "performance.getEntriesByType('resource').filter(one => one.name.includes('/th-preset')).length"
  const before = await page.evaluate(reads)
  await inFrame(SCRIPT, "await updatePresetWith('in_use', one => { one.prompts.find(p => p.id === 'main').content = '脚本写的'; return one })")
  assert.deepEqual(await entries(), [[true, '脚本写的'], [false, '写得简短，多用白描。']])
  assert.equal(await inFrame(SCRIPT, "return getPreset('in_use').prompts.find(one => one.id === 'main').content"), '脚本写的')
  await wait(1500)
  assert.equal(await page.evaluate(reads), before + 1)
})

test('直连对话: a plugin that declares nothing still reads the card and the player there, as it always could', { skip, timeout: 120000 }, async t => {
  const plugin = { format: PLUGIN_FORMAT, version: 1, name: '老插件', about: '', scripts: [], pages: { panel: { title: '面板', html: `<p>面板</p><script>${LISTENS}</` + 'script>' } } }
  const { ok, page, inFrame } = await setup(t, { plugin })
  const PANEL = '.plugin-panel iframe'
  const READ = "return [(await getCharacter()).name, (await getCharacter('current')).avatar, (await getPersona('user')).name]"
  const me = (await ok('/api/personas')).items[0].name
  assert.deepEqual((await inFrame(PANEL, READ)).filter((_, i) => i !== 1), ['阿青', me])
  const { id } = await ok('/api/chats', { method: 'POST', body: { cardId: 'direct' } })
  await page.evaluate(`location.hash = '#chat=${id}'; location.reload()`)
  await openCard(page, '直连对话').catch(() => {})
  await page.until("document.querySelector('.plugin-panel iframe')")
  assert.deepEqual(await inFrame(PANEL, READ), ['助手', '', me])
  assert.equal((await inFrame(PANEL, "return await getCharacter('阿青')")).code, 'undeclared')
})

test('a card that names the player itself: the persona is still called by its own name, and only by that is it written', { skip, timeout: 120000 }, async t => {
  const { ok, page, inFrame } = await setup(t, { scripts: [listener] })
  await ok('/api/personas/default', { method: 'PUT', body: { name: '阿远', description: '玩家自己写了很久的设定' } })
  const card = await ok('/api/cards/import', upload({ spec: 'chara_card_v2', data: { name: '师姐', first_mes: '早。', description: '{{user}}的师姐', extensions: { cicatavern: { user_name: '沈姑娘' }, tavern_helper: { scripts: [listener] } } } }))
  const { id } = await ok('/api/chats', { method: 'POST', body: { cardId: card.id } })
  await page.evaluate('location.reload()')
  await openCard(page, '师姐')
  assert.deepEqual(await inFrame(SCRIPT, "const now = getPersona(getCurrentPersonaName()); return [getPersonaNames(), getCurrentPersonaName(), now.name, now.description, (await now).name, (await getPersona('current')).name]"), [['阿远'], '沈姑娘', '阿远', '玩家自己写了很久的设定', '阿远', '阿远'])
  assert.equal((await inFrame(SCRIPT, "return await replacePersona('沈姑娘', { description: '写错人' })")).code, 'not-found')
  assert.equal(await inFrame(SCRIPT, "return await deletePersona('沈姑娘')"), false)
  assert.equal(await inFrame(SCRIPT, "return await createOrReplacePersona('沈姑娘', { description: '卡作者写的沈姑娘' })"), true)
  await inFrame(SCRIPT, "await updatePersonaWith('current', one => ({ ...one, title: '夜里' }))")
  assert.deepEqual((await ok('/api/personas')).items.map(one => [one.name, one.title, one.description]), [['阿远', '夜里', '玩家自己写了很久的设定'], ['沈姑娘', '', '卡作者写的沈姑娘']])
  assert.equal((await ok(`/api/chats/${id}`)).names.user, '沈姑娘')
})

test('a card\'s scripts written anew start in the open chat; the others go on', { skip, timeout: 120000 }, async t => {
  const says = n => script('报版本', `parent.postMessage({ told: { version: ${n} } }, '*')`)
  const plugin = { format: PLUGIN_FORMAT, version: 1, name: '改卡', about: '', scripts: [], pages: { panel: { title: '面板', html: `<p>面板</p><script>window.use = () => CicaTavern.characters\n${LISTENS}</` + 'script>' } } }
  const { page, card, inFrame, told } = await setup(t, { scripts: [says(1)], plugin })
  const PANEL = '.plugin-panel iframe'
  await told('version')
  await inFrame(PANEL, `await CicaTavern.characters.update('${card.id}', { extensions: { tavern_helper: { scripts: ${JSON.stringify([says(2)])} } } })`)
  await page.until('told.version === 2', 15000)
  await page.evaluate("document.querySelector('.script-frame').dataset.same = '1'")
  await wait(1000)
  await inFrame(PANEL, `await CicaTavern.characters.update('${card.id}', { creator: '别人' })`)
  await wait(2500)
  assert.equal(await page.evaluate("document.querySelector('.script-frame').dataset.same"), '1', 'nothing of its scripts changed')
})

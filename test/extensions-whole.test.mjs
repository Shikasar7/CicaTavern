// The parts of plans/86 together: an extension's 退回 beside 改动和回收站, and an extension's commands and beforeSend beside
// a card's and a plugin's.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import path from 'node:path'
import { PLUGIN_FORMAT } from '../server/plugins.mjs'
import { browserPath, openPage } from './browser-page.mjs'
import { SAMPLES, packMade, packOf } from './extension-fixtures.mjs'
import { PNG, instance } from './sync-helpers.mjs'

const upload = json => ({ method: 'POST', body: { filename: 'x.json', data: Buffer.from(JSON.stringify(json)).toString('base64') } })
const script = (name, content) => ({ type: 'script', enabled: true, name, id: name, content, info: '', button: { enabled: true, buttons: [] }, data: {} })
const PLUGIN = { kind: 'plugin', id: 'p1', name: '管家' }

test('退回: what was deleted since comes out of the bin whole, never as a second one; earlier deletions stay in it, and undoing still works', async t => {
  const { ok, app, dataRoot } = await instance(t)
  const { id } = await ok('/api/cards/import', upload({ spec: 'chara_card_v2', data: { name: '阿青', first_mes: '雨停了。' } }))
  await ok(`/api/cards/${id}/avatar`, { method: 'PUT', body: { image: `data:image/png;base64,${PNG.toString('base64')}` } })
  const book = await ok('/api/worldbooks/import', upload({ name: '江湖', entries: { 0: { uid: 0, key: ['灯'], content: '灯会' } } }))
  await ok(`/api/cards/${id}/worldbooks`, { method: 'PUT', body: { ids: [book.id] } })
  const older = await ok('/api/worldbooks/import', upload({ name: '旧书', entries: {} }))
  const persona = async name => (await ok('/api/personas', { method: 'POST', body: { name, description: '佩剑' } })).item.id
  const [kept, gone] = [await persona('小二'), await persona('掌柜')]
  await ok(`/api/worldbooks/${older.id}`, { method: 'DELETE' })
  const { item } = await ok('/api/extensions', { method: 'POST', body: { data: await packOf(SAMPLES.dice), device: 'pc' } })

  const { changeId } = await app.changes.run({ by: PLUGIN }, op => op.edit(`persona:${kept}`, one => ({ ...one, description: '佩刀' })))
  for (const url of [`/api/cards/${id}`, `/api/worldbooks/${book.id}`, `/api/personas/${gone}`]) await ok(url, { method: 'DELETE' })
  await ok(`/api/extensions/${item}/back`, { method: 'POST', body: { device: 'pc' } })

  const cards = await ok('/api/cards')
  assert.deepEqual(cards.filter(card => card.name === '阿青').map(card => [card.id, card.hasAvatar]), [[id, true]])
  assert.ok((await readdir(path.join(dataRoot, 'cards', id))).includes('avatar.png'))
  assert.deepEqual((await app.store.getCard(id)).worldbookIds, [book.id])
  assert.deepEqual((await ok('/api/worldbooks')).map(one => one.name), ['江湖'])
  assert.deepEqual((await ok('/api/personas')).items.filter(one => one.name).map(one => [one.name, one.description]).slice(-2), [['小二', '佩剑'], ['掌柜', '佩剑']])
  assert.deepEqual((await ok('/api/trash')).map(entry => entry.items[0].label), ['旧书'])
  // The list says how they came back, and each is still there to be taken back.
  assert.deepEqual((await ok('/api/changes')).filter(one => one.what === 'back').map(one => one.items[0].label).sort(), ['掌柜', '江湖', '阿青'])
  await ok(`/api/changes/${changeId}/undo`, { method: 'POST', body: {} })
  assert.equal((await ok('/api/personas')).items.find(one => one.id === kept).description, '佩剑')
  // Undone: nothing is lost by it.
  await ok(`/api/extensions/${item}/back`, { method: 'POST', body: { device: 'pc', undo: true } })
  assert.equal((await ok('/api/personas')).items.find(one => one.id === kept).description, '佩刀')
  assert.equal((await ok('/api/cards')).find(card => card.id === id).hasAvatar, true)
})

test('a card\'s, a plugin\'s and an extension\'s commands at once; a name another has leaves the extension running; beforeSend is not asked about a command', { skip: browserPath() ? false : 'no browser on this machine', timeout: 120000 }, async t => {
  const { ok, base, dataRoot } = await instance(t)
  const register = (name, said) => `CicaTavern.commands.register({ name: '${name}', run: ({ text }) => { parent.postMessage({ tell: ['${name}', text] }, '*'); return '${said}' } }).then(() => parent.postMessage({ tell: ['up-${name}'] }, '*'))`
  await ok('/api/settings', { method: 'PUT', body: { privacyNotice: 1 } })
  const card = await ok('/api/cards/import', upload({ spec: 'chara_card_v2', data: { name: '客栈', first_mes: '灯亮着。', extensions: { tavern_helper: { scripts: [script('房', register('room', '三间'))] } } } }))
  await ok('/api/chats', { method: 'POST', body: { cardId: card.id } })
  const plugin = await ok('/api/plugins/import', upload({ format: PLUGIN_FORMAT, version: 1, name: '天气', about: '', scripts: [script('天气', register('weather', '小雨'))], pages: {} }))
  await ok(`/api/plugins/${plugin.id}`, { method: 'PUT', body: { on: true } })
  const page = await openPage('about:blank', { width: 1280, height: 860 })
  t.after(() => page.close())
  await page.cdp('Page.addScriptToEvaluateOnNewDocument', { source: "window.told = []; addEventListener('message', event => { if (event.data?.tell) told.push(event.data.tell) })" })
  await page.cdp('Page.navigate', { url: `${base}/?mute` })
  await page.until('document.documentElement.dataset.edition')
  await page.clickWhen("[...document.querySelectorAll('#card-list li')].find(one => one.textContent.includes('客栈'))")
  await page.until("['up-room', 'up-weather'].every(name => told.some(one => one[0] === name))")
  const data = packMade('night', `export function activate(ctx) {
    ctx.command({ name: 'room', run: () => told.push(['wrong']) })
    ctx.command({ name: 'night', aliases: ['weather', 'dark'], run: ({ text }) => { told.push(['night', text]); return '夜' } })
    ctx.beforeSend(text => { told.push(['before', text]); return false })
    ctx.ui.menu({ label: '调暗', run() {} })
    told.push(['up-night'])
  }`, { name: '夜灯' })
  await page.evaluate(`(() => { const bytes = Uint8Array.from(atob(${JSON.stringify(data)}), one => one.charCodeAt(0)); const files = new DataTransfer(); files.items.add(new File([bytes], 'night.cicaext')); for (const type of ['dragenter', 'dragover', 'drop']) document.body.dispatchEvent(new DragEvent(type, { dataTransfer: files, bubbles: true, cancelable: true })) })()`)
  await page.clickWhen("[...document.querySelectorAll('dialog.extension-install button')].find(one => one.textContent === '安装并启用')")
  await page.until("told.some(one => one[0] === 'up-night') && !document.querySelector('dialog.extension-install')")
  const enter = async text => {
    await page.evaluate(`(() => { const box = document.querySelector('#input'); box.value = ${JSON.stringify(text)}; box.dispatchEvent(new Event('input', { bubbles: true })); document.querySelector('#send').click() })()`)
  }
  await enter('/room | /night')
  await page.until("told.some(one => one[0] === 'night')")
  await enter('/weather 江南')
  await page.until("told.some(one => one[0] === 'weather')")
  await enter('/dark 三更')
  await page.until("told.filter(one => one[0] === 'night').length === 2")
  await enter('上楼')
  await page.until("told.some(one => one[0] === 'before')")
  const told = JSON.parse(await page.evaluate("JSON.stringify(told.filter(one => !one[0].startsWith('up-')))"))
  assert.deepEqual(told, [['room', ''], ['night', '三间'], ['weather', '江南'], ['night', '三更'], ['before', '上楼']])
  // By the input box, under its name as a plugin's is.
  await page.click('#frame-menu')
  await page.until("document.querySelector('.pop-menu .pop-head')?.textContent === '夜灯'")
  // The command it could not have is in the error log, with whose the name is.
  const log = () => readFile(path.join(dataRoot, 'logs', 'errors.jsonl'), 'utf8').catch(() => '')
  for (let i = 0; i < 50 && !(await log()); i++) await new Promise(resolve => setTimeout(resolve, 100))
  assert.match(await log(), /扩展「夜灯」：\/room 已经是「客栈」的命令了/)
})

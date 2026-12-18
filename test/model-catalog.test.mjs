import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { normalizeProvider } from '../server/providers.mjs'
import { normalizeCard } from '../server/cards.mjs'
import { emptyBrief } from '../server/forge/prompts.mjs'
import { createChat } from '../server/chats.mjs'
import { browserPath, openPage } from './browser-page.mjs'

async function setup(t) {
  const root = await mkdtemp(path.join(tmpdir(), 'cica-models-'))
  const app = createApp({ dataRoot: root, proxy: 'off', edition: 'release' })
  const server = await app.listen({ port: 0, listen: 'local' })
  let page
  t.after(async () => {
    await page?.close()
    app.network.stop()
    await new Promise(done => { server.close(done); server.closeAllConnections() })
    await rm(root, { recursive: true, force: true, maxRetries: 5 })
  })
  const provider = normalizeProvider({ name: 'magpie', api: 'openai-completions', baseURL: 'http://127.0.0.1:1/v1', apiKey: 'test', models: ['keep', { id: 'token/old', label: 'Twin' }] })
  await app.store.saveProviders([provider])
  await app.store.saveSettings({ model: provider.id + '/keep', subscription: 'off', privacyNotice: 1 })
  const card = normalizeCard({ spec: 'chara_card_v2', data: { name: 'Test', first_mes: 'hello', description: 'Test' } })
  await app.store.saveCard(card)
  const chat = await createChat(app.store, card.id)
  await app.store.saveChat(chat)
  page = await openPage('http://127.0.0.1:' + server.address().port + '/?mute')
  await page.until("document.querySelector('#chat-model option[value$=\"/token/old\"]')")
  return { page, provider, app }
}

const forge = '#forge-dialog[open] .forge-tools select'
const options = selector => `[...document.querySelector('${selector}').options].map(o => o.value)`
const pick = (page, selector, value) => page.evaluate(`(() => {
  const s = document.querySelector('${selector}')
  s.value = '${value}'
  if (s.value !== '${value}') throw Error('option missing: ${value}')
  s.dispatchEvent(new Event('change', { bubbles: true }))
})()`)
async function saveList(page, text) {
  await page.until("document.querySelector('#provider-dialog[open] textarea[name=models]')")
  await page.evaluate(`document.querySelector('#provider-main textarea[name=models]').value = ${JSON.stringify(text)}`)
  await page.click('#provider-main button[type=submit]')
}

test('provider save updates a live forge, including same-label ID changes and removal of the selected model', { skip: !browserPath() }, async t => {
  const { page, provider } = await setup(t)
  const old = provider.id + '/token/old'
  const added = provider.id + '/token/new'
  await page.click('#forge-open')
  await page.until(`${options(forge)}.includes('${old}') && document.querySelector('#forge-dialog .forge-idea')`)
  await page.evaluate("document.querySelector('#forge-dialog .forge-idea').value='keep unsent text'")
  await pick(page, forge, '__manage_providers__')
  await saveList(page, 'keep\ntoken/new = Twin')
  await page.until(`${options(forge)}.includes('${added}') && ${options('#chat-model')}.includes('${added}')`)
  assert.equal(await page.evaluate(`${options(forge)}.includes('${old}')`), false)
  await page.click('#provider-dialog .preset-close button')
  await pick(page, forge, added)
  await pick(page, forge, '__manage_providers__')
  await saveList(page, 'keep = Renamed')
  await page.until(`document.querySelector('${forge}').selectedOptions[0]?.disabled`)
  assert.deepEqual(await page.evaluate(`[document.querySelector('${forge}').value,document.querySelector('${forge}').selectedOptions[0].text,document.querySelector('#forge-dialog .forge-idea').value]`),
    [added, added + '（不可用）', 'keep unsent text'])
  assert.equal(await page.evaluate(`${options('#chat-model')}.includes('${added}')`), false)
  await saveList(page, 'keep\ntoken/new = Back')
  await page.until(`document.querySelector('${forge}').selectedOptions[0]?.text === 'magpie · Back'`)
  assert.equal(await page.evaluate(`${options(forge)}.filter(id => id === '${added}').length`), 1)
  await saveList(page, 'keep')
  await page.until(`document.querySelector('${forge}').selectedOptions[0]?.disabled`)
  await page.click('#provider-dialog .preset-close button')
  await pick(page, forge, provider.id + '/keep')
  assert.equal(await page.evaluate(`${options(forge)}.includes('${added}')`), false)
})

test('editing, checking and trial pickers update in place when returning from providers', { skip: !browserPath() }, async t => {
  const { page, provider } = await setup(t)
  for (const [name, id] of [['修改角色卡', 'card-edit'], ['检查这张卡', 'card-check'], ['试玩体检', 'trial']]) {
    await page.click('#card-list li[data-id] .item-more')
    // 试玩体检 is a button in 检查这张卡's window (the card's ⋯ has one row for the two).
    await page.clickWhen(`[...document.querySelectorAll('.pop-menu button')].find(b => b.textContent.includes('${id === 'trial' ? '检查这张卡' : name}'))`)
    if (id === 'trial') await page.clickWhen("[...document.querySelectorAll('#card-check-dialog[open] .forge-tools button')].find(b => b.textContent.includes('试玩体检'))")
    const selector = '#' + id + '-dialog[open] select[data-model-picker]'
    await page.until(`${options(selector)}.includes('__manage__')`)
    await pick(page, selector, '__manage__')
    await saveList(page, 'keep\n' + id)
    await page.until(`${options(selector)}.includes('${provider.id}/${id}')`)
    assert.deepEqual(await page.evaluate(`${options(selector)}.filter(x=>x.includes('/'))`), [provider.id + '/keep', provider.id + '/' + id])
    await page.click('#provider-dialog .preset-close button')
    await page.evaluate("document.getElementById('" + id + "-dialog').close()")
  }
})

test('unsaved choices in settings, memory and image helper survive live model edits', { skip: !browserPath() }, async t => {
  const { page, provider, app } = await setup(t)
  const old = provider.id + '/token/old'
  const helper = '#media-form select[name=helperModel]'
  const memory = '#settings-form select[name=memoryModel]'
  await page.click('#open-settings')
  await page.until("document.querySelector('#settings-dialog[open] .menu-entry')")
  await pick(page, '#settings-model', old)
  await pick(page, memory, old)
  await page.clickWhen("[...document.querySelectorAll('#settings-dialog .menu-entry-title')].find(n => n.textContent === '配图')?.closest('button')")
  await page.until(`${options(helper)}.includes('${old}')`)
  await pick(page, helper, old)
  await page.clickWhen("[...document.querySelectorAll('#media-dialog button')].find(n => n.textContent === '管理供应商')")
  await saveList(page, 'keep\nextra')
  for (const selector of ['#settings-model', memory, helper]) {
    await page.until(`${options(selector)}.includes('${provider.id}/extra')`)
    assert.equal(await page.evaluate(`document.querySelector('${selector}').value`), old)
    assert.match(await page.evaluate(`document.querySelector('${selector}').selectedOptions[0].text`), /不可用|已不在模型列表里/)
  }
  assert.equal((await app.store.getSettings()).model, provider.id + '/keep')
})

test('deleting a provider empties the guide, reader and main list without resetting an explicit pick', { skip: !browserPath() }, async t => {
  const { page, provider } = await setup(t)
  const old = provider.id + '/token/old'
  await page.click('#guide-open')
  await page.until(`${options('.guide-model')}.includes('${old}')`)
  await page.click('#forge-open')
  await page.clickWhen("[...document.querySelectorAll('#forge-dialog .forge-source')].find(n => n.textContent.includes('从小说开始'))")
  await page.until(`${options('.read-model select')}.includes('${old}')`)
  await pick(page, forge, old)
  await pick(page, forge, '__manage_providers__')
  await page.evaluate('window.confirm = () => true')
  await page.click('#provider-dialog[open] .provider-actions .danger')
  await page.until(`document.querySelector('${forge}').selectedOptions[0]?.disabled`)
  for (const selector of ['.guide-model', '.read-model select', '#chat-model']) {
    assert.deepEqual(await page.evaluate(`${options(selector)}.filter(id => id.includes('/') && !document.querySelector('${selector} option:disabled[value="'+id+'"]'))`), [])
  }
  assert.equal(await page.evaluate(`document.querySelector('${forge}').value`), old)
})

test('late reads cannot undo a save, and a failed refresh does not leave stale options', { skip: !browserPath() }, async t => {
  const { page } = await setup(t)
  const result = await page.evaluate(`(async () => {
    const m = await import('/model-catalog.js')
    const make = id => ({ choices: [{ id, group: 'test', label: 'Twin' }], defaultModel: id })
    let finish
    const late = m.loadCatalog(() => new Promise(resolve => { finish = resolve }), true)
    const shared = m.loadCatalog(() => { throw Error('duplicate request') }) === late
    await m.loadCatalog(async () => make('demo/new'), true)
    finish(make('demo/old'))
    await late
    const latest = m.catalog.defaultModel
    const fail = async () => { throw Error('offline') }
    await m.loadCatalog(fail)
    const retained = m.catalog.defaultModel
    const failure = await m.loadCatalog(fail, true).catch(e => e.message)
    return [shared, latest, retained, failure, m.catalog.choices.length]
  })()`)
  assert.deepEqual(result, [true, 'demo/new', 'demo/new', 'offline', 0])
})

test('saved draft keeps its missing reference on disk, retry choices follow edits, and only a manual pick writes', { skip: !browserPath() }, async t => {
  const { page, provider, app } = await setup(t)
  const old = provider.id + '/token/old'
  const keep = provider.id + '/keep'
  const dir = path.join(app.store.dirs.root, 'forge')
  await mkdir(dir, { recursive: true })
  const file = path.join(dir, 'old-draft.json')
  const at = new Date().toISOString()
  const saved = JSON.stringify({
    id: 'old-draft', createdAt: at, updatedAt: at, stage: 'discuss', model: old, brief: emptyBrief(),
    rounds: [{ user: { text: 'Unfinished', picks: [], at }, assistant: null }], plan: null, card: null,
    error: { kind: 'discuss', model: old, message: 'offline' },
  })
  await writeFile(file, saved)
  await page.click('#forge-open')
  await page.click('#forge-dialog .forge-drafts li')
  const retry = '#forge-dialog .forge-other select'
  await page.until(`${options(retry)}.includes('${keep}')`)
  await pick(page, forge, '__manage_providers__')
  await saveList(page, 'keep\nreplacement')
  await page.until(`document.querySelector('${forge}').selectedOptions[0]?.disabled && ${options(retry)}.includes('${provider.id}/replacement')`)
  assert.equal(await readFile(file, 'utf8'), saved)
  await page.click('#provider-dialog .preset-close button')
  await pick(page, forge, keep)
  await page.until(`!${options(forge)}.includes('${old}')`)
  assert.equal(JSON.parse(await readFile(file, 'utf8')).model, keep)
})

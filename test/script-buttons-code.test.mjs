// 脚本按钮 from the code (the player's ask, 2026-12-06: two test plugins showed no buttons). Many SillyTavern scripts put
// their buttons up only from their code, replaceScriptButtons([...]) / appendInexistentScriptButtons([...]), which do
// nothing here: the names written out in those calls are read as the script's buttons, after the ones in its settings,
// each once. A name kept in a variable or put together is not read. A plugin's show only when it declared buttons.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { register } from 'node:module'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { cleanHelperList, codeButtons, helperSummary } from '../server/helper-scripts.mjs'
import { PLUGIN_FORMAT } from '../server/plugins.mjs'
import { buttonLabel } from '../web/shared/th-api.js'

// The page's bar (web/card-scripts.js barButtons), run here with just enough of what that file imports.
const cardScripts = new URL('../web/card-scripts.js', import.meta.url)
register(`data:text/javascript,${encodeURIComponent(`
  export function resolve(specifier, context, next) {
    if (context.parentURL === ${JSON.stringify(cardScripts.href)}) {
      if (specifier === '/i18n.js') return { shortCircuit: true, url: 'data:text/javascript,export const t = (parts, ...values) => parts.reduce((all, part, i) => all + part + (i < values.length ? values[i] : ""), "")' }
      if (specifier === '/render.js') return { shortCircuit: true, url: 'data:text/javascript,export const htmlFrame = () => null; export const releaseScriptFrame = () => {}' }
      if (specifier === '/compat.js') return { shortCircuit: true, url: 'data:text/javascript,export const frameListens = () => false; export const librariesOn = () => false; export const storedScriptVariables = () => ({}); export const moveScriptVariables = () => {}' }
      if (specifier === '/split-pane.js') return { shortCircuit: true, url: 'data:text/javascript,export const splitPane = () => ({ set() {}, possible: () => false, above: () => false })' }
      if (specifier === '/shared/th-api.js') return { shortCircuit: true, url: ${JSON.stringify(new URL('../web/shared/th-api.js', import.meta.url).href)} }
      if (specifier === '/shared/plugin-state.js') return { shortCircuit: true, url: ${JSON.stringify(new URL('../web/shared/plugin-state.js', import.meta.url).href)} }
    }
    return next(specifier, context)
  }
`)}`)
const { barButtons, buttonTitle } = await import(cardScripts.href)

const script = (name, content, buttons = []) => ({ type: 'script', enabled: true, name, id: name, content, info: '', button: { enabled: true, buttons: buttons.map(b => ({ name: b, visible: true })) }, data: {} })
const cardJson = (name, scripts) => ({ spec: 'chara_card_v2', data: { name, first_mes: '蝉鸣。', extensions: { tavern_helper: { scripts } } } })
const presetJson = (name, scripts) => ({
  name,
  prompts: [{ identifier: 'main', name: '主提示', role: 'system', content: '你是叙述者。' }, { identifier: 'chatHistory', name: 'Chat History', marker: true }],
  prompt_order: [{ character_id: 100001, order: [{ identifier: 'main', enabled: true }, { identifier: 'chatHistory', enabled: true }] }],
  extensions: { tavern_helper: { scripts, variables: {} } },
})
// Page scripts that put their buttons up only from their code, as many in SillyTavern do.
const ON_PAGE = `$(() => {
  replaceScriptButtons([{ name: '掷骰', visible: true }, { name: '藏着的', visible: false }])
  appendInexistentScriptButtons(getScriptId(), [{ name: '查看状态', visible: true }])
  eventOn(getButtonEvent('掷骰'), () => {})
})`
const NAMED_LATER = `$(() => {
  const label = '运行时'
  replaceScriptButtons([{ name: label, visible: true }, { name: '前缀' + label }, { name: \`拼\${label}\` }])
  const kept = [{ name: '变量里的' }]
  appendInexistentScriptButtons(kept)
  // replaceScriptButtons([{ name: '注释里的' }])
})`
// One run on the server (it follows MVU's events) that also puts up a button from its code.
const ON_SERVER = `eventOn(Mvu.events.VARIABLE_UPDATE_ENDED, () => {})
replaceScriptButtons([{ name: '重算', visible: true }])
eventOn('重算', () => {})`

async function setup(t) {
  const root = await mkdtemp(path.join(tmpdir(), 'tavern-code-buttons-'))
  const app = createApp({ dataRoot: root, proxy: 'off', edition: 'release' })
  const server = await app.listen({ port: 0 })
  t.after(async () => {
    app.network?.stop()
    server.closeAllConnections?.()
    await new Promise(resolve => server.close(resolve))
    await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  })
  const base = `http://127.0.0.1:${server.address().port}`
  const send = async (p, body, method = 'POST') => (await fetch(base + p, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: body === undefined ? undefined : JSON.stringify(body) })).json()
  const get = async p => (await fetch(base + p, { headers: { 'x-agent-tavern': '1' } })).json()
  const upload = (p, json, filename = 'x.json') => send(p, { filename, data: Buffer.from(JSON.stringify(json)).toString('base64') })
  return { send, get, upload }
}

test('the names written out in the code are read; one in a variable, put together, hidden or in a comment is not', () => {
  assert.deepEqual(codeButtons(ON_PAGE), ['掷骰', '查看状态'])
  assert.deepEqual(codeButtons(NAMED_LATER), [])
  assert.deepEqual(codeButtons(`replaceScriptButtons([{ 'name': "双引号" }, { name: \`反引号\` }]); const s = "replaceScriptButtons([{ name: '字符串里' }])"`), ['双引号', '反引号'])
  assert.deepEqual(codeButtons(''), [])
})

test("a card's, a preset's and the global scripts' buttons from the code show; the settings' first, each once", async t => {
  const { send, get, upload } = await setup(t)

  // A card: from the code only, and beside the settings' (设置 first, 掷骰 not twice).
  const card = await upload('/api/cards/import', cardJson('骰子卡', [script('骰子', ON_PAGE), script('面板', ON_PAGE, ['设置', '掷骰']), script('算出来的', NAMED_LATER)]), 'c.json')
  const fromCard = await get(`/api/cards/${card.id}/script-buttons`)
  assert.deepEqual(fromCard.page.map(s => [s.name, s.buttons]), [['骰子', ['掷骰', '查看状态']], ['面板', ['设置', '掷骰', '查看状态']], ['算出来的', []]])
  // One run on the server: its button is pressed as its event.
  const rules = await upload('/api/cards/import', cardJson('规则卡', [script('规则', ON_SERVER)]), 'c.json')
  assert.deepEqual((await get(`/api/cards/${rules.id}/script-buttons`)).server, [{ script: '规则', name: '重算' }])

  // A preset.
  const preset = await upload('/api/presets/import', presetJson('骰子预设', [script('骰子', ON_PAGE)]))
  assert.deepEqual((await get(`/api/presets/${preset.id}/script-buttons`)).page.map(s => [s.name, s.buttons]), [['骰子', ['掷骰', '查看状态']]])

  // The global scripts, once switched on.
  await upload('/api/global-scripts', { type: 'folder', name: '一组', scripts: [script('全局骰子', ON_PAGE)] })
  await send('/api/global-scripts', { helpers: [{ index: 0, on: true }] }, 'PUT')
  assert.deepEqual((await get('/api/global-scripts/script-buttons')).page.map(s => [s.name, s.buttons]), [['全局骰子', ['掷骰', '查看状态']]])
})

test("a plugin's buttons from its code show, and say whose they are: the page shows them only when it declared buttons", async t => {
  const { send, get, upload } = await setup(t)
  const plugin = await upload('/api/plugins/import', { format: PLUGIN_FORMAT, version: 1, name: '骰子插件', about: '掷骰子', scripts: [script('掷', ON_PAGE), script('算', ON_SERVER)], pages: {} })
  // Its code calls replaceScriptButtons: it declares buttons (plugins.mjs scanPlugin), so nothing more than it may do.
  assert.ok((await get('/api/plugins')).find(one => one.id === plugin.id).uses.includes('buttons'))
  await send(`/api/plugins/${plugin.id}`, { on: true }, 'PUT')
  const listed = await get('/api/global-scripts/script-buttons')
  assert.deepEqual(listed.page.map(s => [s.buttons, s.plugin]), [[['掷骰', '查看状态'], plugin.id]])
  // The one run on the server says its plugin too (it said nothing before, and so was shown whatever its plugin declared).
  assert.deepEqual(listed.server.map(item => [item.name, item.plugin]), [['重算', plugin.id]])

  // The page's bar, run on that list: with buttons declared, both; without (abilities set elsewhere, a source's list
  // say), neither, the one run on the server too (it once showed whatever its plugin declared).
  const shown = abilities => barButtons(listed, id => (id === plugin.id ? { uses: abilities } : null)).map(one => one.name)
  assert.deepEqual(shown(['buttons']), ['重算', '掷骰', '查看状态'])
  assert.deepEqual(shown(['vars']), [])
  assert.deepEqual(barButtons(listed, () => null).map(one => one.name), [], 'a plugin no longer there shows none')
  // Not a plugin's: shown as before.
  assert.deepEqual(barButtons({ server: [{ script: '规则', name: '重算' }], page: [{ name: '卡的', buttons: ['掷骰'] }] }, () => null).map(one => one.name), ['重算', '掷骰'])
})

test('reading the code stays fast on a hostile script: about 1 MB of unclosed, nested or bracket-only calls in well under a second', () => {
  const big = [
    'replaceScriptButtons('.repeat(50_000),
    'replaceScriptButtons('.repeat(20_000) + ')'.repeat(20_000),
    'replaceScriptButtons([' + '['.repeat(500_000),
    "replaceScriptButtons([{ name: 'a' }]);".repeat(30_000),
    "replaceScriptButtons([{ name: '" + 'x'.repeat(1_000_000),
  ]
  const started = performance.now()
  for (const code of big) codeButtons(code)
  helperSummary(big.map((content, i) => ({ name: `s${i}`, content })))
  assert.ok(performance.now() - started < 1000, `took ${Math.round(performance.now() - started)} ms`)
})

test('a { visible: false } inside a button is not the button\'s; direction marks are taken out of every button name shown', () => {
  assert.deepEqual(codeButtons("replaceScriptButtons([{ name: '外层', style: { visible: false } }, { name: '藏', visible: false }])"), ['外层'])
  const [info] = helperSummary([{ name: 'x', content: "$(() => replaceScriptButtons([{ name: '‮反转‬' }]))", button: { buttons: [{ name: '设⁦置⁩', visible: true }] } }])
  // Kept as written, for a press is the event under that name (第十三条, 2026-12-06); shown without them.
  assert.deepEqual(info.buttons, ['设⁦置⁩', '‮反转‬'])
  assert.deepEqual(info.buttons.map(name => buttonLabel(name)), ['设置', '反转'])
  assert.deepEqual(cleanHelperList([{ ...info, buttons: ['‏右‎'] }])[0].buttons.map(name => buttonLabel(name)), ['右'])
})

test('the reviewer\'s 3 on the release-p0 merge: a plugin\'s button says it is the plugin\'s, by its name; the player\'s own and a preset\'s as before', () => {
  const pluginOf = id => (id === 'p1' ? { name: '计分板', uses: ['buttons'] } : null)
  assert.equal(buttonTitle({ owner: 'global', plugin: 'p1', script: '计分板/s' }, pluginOf), '插件「计分板」的按钮')
  assert.equal(buttonTitle({ owner: 'global', script: '我的' }, pluginOf), '全局脚本「我的」的按钮')
  assert.equal(buttonTitle({ owner: 'preset', ownerName: '预设甲', script: '规则' }, pluginOf), '预设「预设甲」的「规则」脚本的按钮')
  assert.equal(buttonTitle({ owner: 'card', script: '卡的' }, pluginOf), '「卡的」脚本的按钮')
})

// The CicaTavern object as a contract with authors (plans/75 第 6 节; docs/plugin-guide.md「接口版本和弃用」): what a
// released app has stays, by its name, for whom it was; and every member is called here for real, from a card's page or a
// plugin's, in the app itself with nothing of the host stood in for. A member with no entry below fails the test, so a
// new one comes with its own. What each does in full is in its feature's tests; here is what a caller may count on.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import vm from 'node:vm'
import { createApp } from '../server/http.mjs'
import { PRELUDE as SCRIPTS } from '../server/card-scripts.mjs'
import { PRELUDE as TRANSPORT } from '../server/transport.mjs'
import { PRELUDE as BACKGROUND } from '../server/background.mjs'
import { PLUGIN_FORMAT } from '../server/plugins.mjs'
import { apiLines } from '../web/shared/api-lines.js'
import { FRAME_EVENT_KINDS } from '../web/shared/frame-events.js'
import { API_VERSION, hasMember } from '../web/shared/plugin-api.js'
import { browserPath, openPage } from './browser-page.mjs'

const RELEASED = JSON.parse(await readFile(new URL('./fixtures/plugin-api-released.json', import.meta.url), 'utf8'))
const API = apiLines(await readFile(new URL('../web/compat.js', import.meta.url), 'utf8'))
const skip = browserPath() ? false : 'no Chrome or Edge on this machine'
const keys = value => Object.keys(value ?? {}).sort()
const isStop = value => assert.equal(value, '[function]')
const isTheme = value => {
  assert.equal(typeof value.dark, 'boolean')
  assert.ok(value.lang && value.colors['--accent'] && value.fonts.ui && value.fonts.story && value.radius.control && value.radius.card)
}
const refused = pattern => (_value, error) => assert.match(error ?? '', pattern)

// name → [what the frame runs, what comes back (value, error)]. Run one after another, in this order, in a plain card's
// chat: no 游戏规则, no 模拟经营, 长期记忆 off, no voice set, nothing clicked.
const BOTH = {
  help: ['CicaTavern.help()', value => {
    assert.deepEqual(keys(value), ['abilities', 'apiVersion', 'apis', 'app', 'docs', 'version'])
    assert.equal(value.app, 'CicaTavern')
    assert.equal(value.apiVersion, API_VERSION)
    assert.deepEqual(value.apis.map(one => one.name), API.map(one => one.name))
    assert.ok(value.abilities.length && value.docs.github && value.docs.mirror)
  }],
  has: [`${JSON.stringify([...API.map(one => one.name), 'scriptWindow.none', 'none', '', 'constructor', 'help.name', '__proto__.toString'])}.map(name => CicaTavern.has(name)).concat(CicaTavern.has(), CicaTavern.has(null))`,
    value => assert.deepEqual(value, [...API.map(() => true), ...Array(8).fill(false)])],
  apiVersion: ['CicaTavern.apiVersion', value => assert.equal(value, API_VERSION)],
  compat: ['CicaTavern.compat', value => {
    assert.equal(typeof value.app, 'string')
    assert.match(value.target, /Tavern Helper/)
    assert.ok(value.functions.includes('getVariables'))
  }],
  'events.kinds': ['CicaTavern.events.kinds', value => assert.deepEqual(value, FRAME_EVENT_KINDS)],
  // Heard for real in frame-theme.test.mjs.
  'ui.theme': ['CicaTavern.ui.theme()', isTheme],
  'ui.onThemeChange': ['CicaTavern.ui.onThemeChange(() => {})', isStop],
  // Seen and pressed for real in frame-ui.test.mjs.
  'ui.menu.add': ["CicaTavern.ui.menu.add({ id: 'a', label: '记一笔', where: 'message' }, () => {})", isStop],
  'ui.message.set': ["Promise.all([CicaTavern.ui.message.set(-1, { badge: '新' }), CicaTavern.ui.message.set(-1, null), CicaTavern.ui.message.set(99, { badge: '新' })])", value => assert.deepEqual(value, [true, true, false])],
  'ui.input.set': ["CicaTavern.ui.input.set('走', { at: 'end' })", value => assert.match(value, /走$/)],
  'ui.input.get': ['CicaTavern.ui.input.get()', value => assert.equal(typeof value, 'string')],
  'ui.dialog': ['CicaTavern.ui.dialog({})', refused(/标题/)],
  'ui.toast': ["CicaTavern.ui.toast('好了')", value => assert.equal(value, null)],
  'ui.scrollTo': ['CicaTavern.ui.scrollTo(99)', value => assert.equal(value, false)],
  // Heard for real in frame-events.test.mjs; here, that one comes at all: the page made to say it is out of sight.
  'events.on': ["new Promise(done => { const stop = CicaTavern.events.on('app.hidden', event => { stop(); done(event) }); parent.postMessage({ hideApp: 1 }, '*') })", value => {
    assert.equal(value.kind, 'app.hidden')
    assert.ok(Number.isInteger(value.seq) && typeof value.missed === 'boolean' && value.chatId)
  }],
  // Typed, run and answered for real in slash-commands.test.mjs.
  'commands.register': ["Promise.all([CicaTavern.commands.register({ name: 'c' + Math.random().toString(36).slice(2), run: () => '好' }), CicaTavern.commands.register({ name: 'send', run() {} }).catch(error => error.code), CicaTavern.commands.register({}).catch(error => error.code)]).then(([remove, ...codes]) => (remove(), [typeof remove, ...codes]))", value => {
    assert.deepEqual(value, ['function', 'taken', 'invalid'])
  }],
  'commands.list': ['CicaTavern.commands.list()', value => {
    const hide = value.find(one => one.name === 'hide')
    assert.deepEqual(keys(hide), ['aliases', 'builtIn', 'from', 'help', 'name'])
    assert.equal(hide.builtIn, true)
  }],
  // Asked, streamed, swapped and stopped for real in plugin-model-chat.test.mjs; here there is no provider.
  'model.quota': ['CicaTavern.model.quota()', value => {
    assert.equal(typeof value.queueSupported, 'boolean')
    assert.deepEqual([value.limit, value.windowMs, value.concurrency], [10, 60000, 2])
  }],
  'model.budget': ["CicaTavern.model.budget().catch(error => error.code)", value => assert.equal(value, 'no-model')],
  'model.list': ['CicaTavern.model.list()', value => {
    assert.deepEqual(value.map(one => one.id).filter(id => id !== 'own'), ['chat', 'helper'])
    assert.ok(value.every(one => one.ready === false && one.label === ''))
  }],
  'model.generate': ["CicaTavern.model.generate({ prompt: '', model: 'none' }).catch(error => error.code)", value => assert.ok(['invalid', 'not-allowed'].includes(value), value)],
  'model.stop': ['CicaTavern.model.stop()', value => assert.equal(value, 0)],
  'chat.info': ['CicaTavern.chat.info()', value => {
    assert.deepEqual(keys(value), ['card', 'cardId', 'id', 'messages', 'model', 'preset', 'style', 'title', 'turns', 'user'])
    assert.deepEqual(keys(value.style), ['name', 'text'])
  }],
  'chat.messages': ['CicaTavern.chat.messages({ limit: 1 })', value => {
    assert.deepEqual([value.total, value.from, value.next], [1, 0, null])
    assert.deepEqual(keys(value.messages[0]), ['hidden', 'messageId', 'nodeId', 'role', 'text', 'version', 'versions'])
  }],
  // Put in, sent, sent anew and read for real in message-injections.test.mjs.
  'chat.injections': ['CicaTavern.chat.injections()', value => assert.deepEqual(value, { waiting: [], sent: [] })],
  'chat.addVersion': ["CicaTavern.chat.addVersion('换一版').catch(error => error.code)", value => assert.equal(value, 'no-reply')],
  'chat.showVersion': ["CicaTavern.chat.showVersion('没有').catch(error => error.code)", value => assert.equal(value, 'no-reply')],
  sim: ['CicaTavern.sim()', value => assert.equal(value, null)],
  // Written, listed and taken back for real in changes-page.test.mjs; here nobody wrote anything.
  'changes.list': ['CicaTavern.changes.list()', value => assert.deepEqual(value, [])],
  'changes.undo': ["CicaTavern.changes.undo('x').catch(error => error.code)", value => assert.equal(value, 'not-found')],
  onSim: ['CicaTavern.onSim(() => {})', isStop],
  // Done for real in plugin-game.test.mjs (a plugin's) and game-card-hooks.test.mjs (a card's).
  openSlab: ['CicaTavern.openSlab()', value => assert.equal(value, false)],
  spar: ["CicaTavern.spar('没有这个人')", value => { assert.equal(value.ok, false); assert.equal(typeof value.error, 'string') }],
  sheet: ['CicaTavern.sheet()', value => assert.equal(value, null)],
  onSheet: ['CicaTavern.onSheet(() => {})', isStop],
  simAct: ["CicaTavern.simAct({ op: 'none' })", value => assert.equal(value, false)],
  switchHero: ["CicaTavern.switchHero('没有')", value => assert.equal(value, false)],
}
// The player's library: one of each made, read, changed, used and taken away again. In full in library-page.test.mjs, and on
// the server in library-writes.test.mjs. A card's page and a plugin's run at once: each has names of its own.
const mine = "'契约' + (window.own = window.own || Math.random().toString(36).slice(2))"
const written = (more = []) => value => assert.deepEqual([keys(value), typeof value.changeId], [['changeId', 'id', ...more].sort(), 'string'])
const LIBRARY = {
  'presets.list': ['CicaTavern.presets.list()', value => {
    assert.deepEqual(value.slice(0, 2).map(one => [one.id, one.builtin]), [['basic', true], ['vn', true]])
    assert.deepEqual(keys(value[0]), ['builtin', 'id', 'inUse', 'name'])
  }],
  'presets.create': [`CicaTavern.presets.create(${mine}).then(one => (window.presetId = one.id, one))`, written(['name'])],
  'presets.get': ['CicaTavern.presets.get(presetId)', value => {
    assert.deepEqual(keys(value), ['extensions', 'id', 'name', 'prompts', 'prompts_unused', 'settings'])
    assert.ok(value.prompts.some(one => one.id === 'chat_history' || one.id === 'chatHistory'))
  }],
  'presets.update': ['CicaTavern.presets.update(presetId, { settings: { temperature: 0.5 } })', written(['name'])],
  'presets.rename': [`CicaTavern.presets.rename(presetId, ${mine} + '二')`, written(['name'])],
  'presets.use': ["CicaTavern.presets.use('没有').catch(error => error.code)", value => assert.ok(['not-found', 'invalid'].includes(value), value)],
  'presets.remove': ['CicaTavern.presets.remove(presetId)', written()],
  'personas.list': ['CicaTavern.personas.list()', value => {
    assert.deepEqual(keys(value[0]), ['current', 'id', 'isDefault', 'name', 'title'])
    assert.equal(value.filter(one => one.current).length, 1)
  }],
  'personas.create': [`CicaTavern.personas.create({ name: ${mine} }).then(one => (window.personaId = one.id, one))`, written(['name'])],
  'personas.get': ['CicaTavern.personas.get(personaId)', value => assert.deepEqual(keys(value), ['cardIds', 'current', 'description', 'id', 'isDefault', 'name', 'title'])],
  'personas.update': ["CicaTavern.personas.update(personaId, { description: '一句' })", written(['name'])],
  'personas.use': ["CicaTavern.personas.use('没有').catch(error => error.code)", value => assert.equal(value, 'not-found')],
  'personas.setDefault': ["CicaTavern.personas.setDefault('没有').catch(error => error.code)", value => assert.equal(value, 'not-found')],
  'personas.remove': ['CicaTavern.personas.remove(personaId)', written()],
  'books.list': ['CicaTavern.books.list()', value => assert.ok(Array.isArray(value))],
  'books.create': [`CicaTavern.books.create(${mine}, [{ name: '一', content: '二' }]).then(one => (window.bookId = one.id, one))`, written(['name'])],
  'books.get': ['CicaTavern.books.get(bookId)', value => {
    assert.deepEqual(keys(value), ['description', 'entries', 'id', 'name', 'scanDepth'])
    assert.deepEqual([value.entries[0].name, value.entries[0].strategy.type], ['一', 'constant'])
  }],
  'books.replace': ['CicaTavern.books.replace(bookId, [])', written(['name'])],
  'characters.list': ['CicaTavern.characters.list()', value => assert.ok(value.some(one => one.name === '契约卡' && one.current === true))],
  'characters.create': [`CicaTavern.characters.create({ name: ${mine}, worldbook: ${mine} }).then(one => (window.madeCard = one.id, one))`, written(['name'])],
  'characters.get': ['CicaTavern.characters.get(madeCard)', value => {
    for (const key of ['id', 'name', 'description', 'first_messages', 'worldbook', 'worldbook_ids', 'extensions', 'tags']) assert.ok(key in value, key)
    assert.equal(value.worldbook_ids.length, 1)
  }],
  'characters.update': ["CicaTavern.characters.update(madeCard, { description: '一句' })", written(['name'])],
  'books.setCard': ['CicaTavern.books.setCard(madeCard, [])', value => assert.deepEqual([keys(value), value.ids], [['cardId', 'changeId', 'ids'], []])],
  'books.setGlobal': ["CicaTavern.books.setGlobal(['没有这本']).catch(error => error.code)", value => assert.ok(['not-found', 'invalid'].includes(value), value)],
  'characters.remove': ['CicaTavern.characters.remove(madeCard)', written()],
  'books.remove': ['CicaTavern.books.remove(bookId)', written()],
}
Object.assign(BOTH, LIBRARY)
// The plugin's window from its panel, and from a page inside a message, which has none (a script's own: script-window-split.test.mjs).
const WINDOW = {
  'scriptWindow.onChange': ['CicaTavern.scriptWindow.onChange(() => {})', isStop],
  'scriptWindow.open': ["CicaTavern.scriptWindow.open({ size: 'docked' })", value => assert.deepEqual(value, { ok: true, mode: 'docked' })],
  'scriptWindow.mode': ['CicaTavern.scriptWindow.mode()', value => assert.equal(value, 'docked')],
  'scriptWindow.close': ['CicaTavern.scriptWindow.close()', value => assert.deepEqual(value, { ok: true, mode: 'away' })],
}
// After its script runs (plugin.onMessage), before its whole page is over the app.
const fromPlugin = () => Object.fromEntries(Object.entries({ ...BOTH, ...PLUGIN }).flatMap(one => (one[0] === 'page.onChange' ? [...Object.entries(WINDOW), one] : [one])))
const NO_WINDOW = {
  ...WINDOW,
  'scriptWindow.open': [WINDOW['scriptWindow.open'][0], value => assert.deepEqual(value, { ok: false, mode: 'away', reason: 'no-script' })],
  'scriptWindow.mode': [WINDOW['scriptWindow.mode'][0], value => assert.equal(value, 'away')],
}
const CARD = {
  assetUrl: ["CicaTavern.assetUrl({ scene: '没有' })", value => assert.equal(value, '')],
  assetIndex: ['CicaTavern.assetIndex()', value => { for (const key of ['characters', 'scenes', 'cgs', 'images']) assert.ok(Array.isArray(value[key]), key) }],
  frameUi: ['CicaTavern.frameUi', value => assert.equal(value, false)],
}
const PLUGIN = {
  'sendPipeline.register': ["CicaTavern.sendPipeline.register({ id:'contract', prepare:()=>null })", isStop],
  'plugin.storage.write': ["CicaTavern.plugin.storage.write([['a/1', '一'], ['b', '二']])", value => assert.ok(value.used > 0 && value.revision !== undefined)],
  'plugin.storage.read': ["CicaTavern.plugin.storage.read({ prefix: 'a/' })", value => {
    assert.deepEqual(value.entries, [['a/1', '一']])
    assert.ok('next' in value && 'revision' in value)
  }],
  'plugin.storage.usage': ['CicaTavern.plugin.storage.usage()', value => assert.ok(value.used > 0 && value.limit > value.used)],
  'plugin.storage.remove': ["CicaTavern.plugin.storage.remove(['a/1', 'b']).then(() => CicaTavern.plugin.storage.read())", value => assert.deepEqual(value.entries, [])],
  'plugin.onMessage': ['new Promise(done => { const asking = setInterval(() => CicaTavern.plugin.post({ ask: 1 }), 100); const stop = CicaTavern.plugin.onMessage(data => { clearInterval(asking); stop(); done(data) }) })', value => assert.deepEqual(value, { answer: 1 })],
  'plugin.post': ["CicaTavern.plugin.post({ note: '一' }).then(() => 'sent')", value => assert.equal(value, 'sent')],
  'panel.close': ["CicaTavern.panel.close().then(() => 'done')", value => assert.equal(value, 'done')],
  'panel.open': ["CicaTavern.panel.open().then(() => 'done')", value => assert.equal(value, 'done')],
  'panel.setTitle': ["CicaTavern.panel.setTitle('长'.repeat(40)).then(() => 'done')", value => assert.equal(value, 'done')],
  // Asked, written, refused and stopped for real in plugin-compaction-page.test.mjs; here there is nothing to compact yet.
  'compaction.provide': ["Promise.all([CicaTavern.compaction.provide(() => null).then(remove => typeof remove), CicaTavern.compaction.provide().catch(error => error.code)])", value => assert.deepEqual(value, ['function', 'invalid'])],
  'compaction.run': ['CicaTavern.compaction.run().catch(error => error.code)', value => assert.ok(['too-few', 'busy'].includes(value), value)],
  'context.usage': ['CicaTavern.context.usage()', value => {
    assert.deepEqual(keys(value), ['auto', 'source', 'threshold', 'used', 'window'])
    assert.equal(value.used, 0)
  }],
  'context.archive': ['CicaTavern.context.archive()', value => assert.equal(value, null)],
  'context.onCompaction': ['CicaTavern.context.onCompaction(() => {})', isStop],
  'memory.list': ['CicaTavern.memory.list()', value => assert.deepEqual(value, [])],
  'memory.lineage': ['CicaTavern.memory.lineage()', value => {
    for (const key of ['path', 'floors', 'nativeTurns']) assert.deepEqual(value[key], [], key)
    assert.equal(value.native, false)
  }],
  'memory.turns': ["CicaTavern.memory.turns({ from: 1, to: 1, anchor: 'x' })", refused(/./)],
  // Written and undone for real in plugin-model-chat.test.mjs; here 长期记忆 is off.
  'memory.add': ["CicaTavern.memory.add({ kind: 'event', title: '一', text: '二' }).catch(error => error.code)", value => assert.equal(value, 'off')],
  'memory.update': ["CicaTavern.memory.update('x', {}).catch(error => error.code)", value => assert.equal(value, 'off')],
  'memory.remove': ["CicaTavern.memory.remove('x').catch(error => error.code)", value => assert.equal(value, 'off')],
  'model.pick': ['CicaTavern.model.pick().catch(error => error.code)', value => assert.equal(value, 'need-gesture')],
  'memory.recalled': ['CicaTavern.memory.recalled()', value => assert.deepEqual(value, [])],
  'memory.onChange': ['CicaTavern.memory.onChange(() => {})', isStop],
  'vn.state': ['CicaTavern.vn.state()', value => {
    assert.deepEqual(keys(value), ['line', 'lines', 'on', 'scene', 'sprites'])
    assert.equal(value.on, false)
  }],
  'vn.onChange': ['CicaTavern.vn.onChange(() => {})', isStop],
  'voice.speak': ["CicaTavern.voice.speak('字'.repeat(501))", refused(/500/)],
  'voice.stop': ["CicaTavern.voice.stop().then(() => 'done')", value => assert.equal(value, 'done')],
  'voice.onSpeak': ['CicaTavern.voice.onSpeak(() => {})', isStop],
  // Seen, kept and closed for real in frame-ui.test.mjs.
  'page.onChange': ['CicaTavern.page.onChange(() => {})', isStop],
  'page.open': ['CicaTavern.page.open()', value => assert.deepEqual(value, { ok: true })],
  'page.close': ['CicaTavern.page.close()', value => assert.deepEqual(value, { ok: true })],
  // Asked of the player in full in plugin-reach.test.mjs; here the switches are given.
  'navigation.cards': ['CicaTavern.navigation.cards()', value => assert.ok(value.some(one => one.name === '契约卡' && one.favorite === false && one.group === ''))],
  'navigation.chats': ['CicaTavern.navigation.chats()', value => assert.deepEqual(keys(value[0]), ['cardId', 'id', 'title', 'turns', 'updatedAt'])],
  'navigation.recent': ['CicaTavern.navigation.recent({ limit: 1 })', value => assert.equal(value.length, 1)],
  'navigation.avatar': ["CicaTavern.navigation.avatar('没有')", value => assert.equal(value, null)],
  'navigation.current': ['CicaTavern.navigation.current()', value => assert.ok(value.cardId && value.chatId)],
  'navigation.onChange': ['CicaTavern.navigation.onChange(() => {})', isStop],
  'navigation.openChat': ["CicaTavern.navigation.openChat('没有').catch(error => error.code)", value => assert.equal(value, 'NEED_GESTURE')],
  'navigation.openCard': ["CicaTavern.navigation.openCard('没有').catch(error => error.code)", value => assert.equal(value, 'NEED_GESTURE')],
  'library.updateCard': ["CicaTavern.library.updateCard('没有', {}).catch(error => error.code)", value => assert.equal(value, 'NEED_GESTURE')],
  'library.renameChat': ["CicaTavern.library.renameChat('没有', 'x').catch(error => error.code)", value => assert.equal(value, 'NEED_GESTURE')],
  'ui.open': ["CicaTavern.ui.open('settings').catch(error => error.code)", value => assert.equal(value, 'NEED_GESTURE')],
  // Between two plugins for real in plugin-interop.test.mjs.
  'plugins.list': ['CicaTavern.plugins.list()', value => assert.deepEqual(value, [])],
  'plugins.on': ["CicaTavern.plugins.on('contract.news', () => {})", isStop],
  'plugins.handle': ["CicaTavern.plugins.handle('contract.ask', () => 1)", isStop],
  'plugins.emit': ["CicaTavern.plugins.emit('contract.news', { a: 1 })", value => assert.equal(value, null)],
  'plugins.request': ["CicaTavern.plugins.request('nobody', 'contract.ask').catch(error => error.code)", value => assert.equal(value, 'unavailable')],
  // Not from the settings page itself: it has no draft to keep here.
  'settingsPage.setDirty': ['CicaTavern.settingsPage.setDirty(true)', value => assert.equal(value, false)],
  'settingsPage.open': ["CicaTavern.settingsPage.open().then(() => 'done')", value => assert.equal(value, 'done')],
}

/** A page of the author's that runs each entry and says what came back. */
const runner = (who, entries) => `<script>
const plain = value => (typeof value === 'function' ? '[function]' : value === undefined ? null : value)
const runs = [${Object.entries(entries).map(([name, [code]]) => `[${JSON.stringify(name)}, () => ${code}]`).join(',\n')}]
;(async () => {
  for (const [name, run] of runs) {
    let said = {}
    try { said.value = plain(await Promise.race([run(), new Promise((_done, fail) => setTimeout(() => fail(new Error('no answer in 5 s')), 5000))])) } catch (error) { said.error = String(error && error.message || error) }
    parent.postMessage({ contract: ${JSON.stringify(who)}, name, ...said }, '*')
  }
})()
</` + 'script>'

const base64 = value => Buffer.from(JSON.stringify(value)).toString('base64')
async function start(t) {
  const root = await mkdtemp(path.join(tmpdir(), 'cica-api-contract-'))
  const app = createApp({ dataRoot: root, proxy: 'off', edition: 'release' })
  const server = await app.listen({ port: 0 })
  const base = `http://127.0.0.1:${server.address().port}`
  let page
  t.after(async () => {
    await page?.close()
    app.network?.stop()
    server.closeAllConnections?.()
    await new Promise(done => server.close(done))
    await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  })
  await app.store.saveSettings({ privacyNotice: 1 })
  const send = async (url, body, method = 'POST') => {
    const answer = await fetch(base + url, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: JSON.stringify(body) })
    const json = await answer.json()
    assert.ok(answer.ok, `${url}: ${json.error}`)
    return json
  }
  return {
    send,
    upload: (url, json) => send(url, { filename: 'x.json', data: base64(json) }),
    // The page, hearing what the frames say from its first line on.
    show: async () => {
      page = await openPage('about:blank')
      await page.cdp('Page.addScriptToEvaluateOnNewDocument', { source: `
        window.contract = {}
        addEventListener('message', event => {
          const said = event.data
          if (said?.hideApp) {
            Object.defineProperty(document, 'hidden', { configurable: true, get: () => true })
            document.dispatchEvent(new Event('visibilitychange'))
            delete document.hidden
          }
          if (said?.contract) (contract[said.contract] ??= {})[said.name] = { value: said.value, error: said.error }
        })` })
      await page.cdp('Page.navigate', { url: base + '/?mute' })
      return page
    },
  }
}

/** Each entry's answer, checked, all the wrong ones said together. */
function check(who, entries, answers) {
  const wrong = []
  for (const [name, [, right]] of Object.entries(entries)) {
    const said = answers?.[name]
    try {
      assert.ok(said, 'no answer')
      if (!/^\(_value, error\)/.test(right.toString())) assert.equal(said.error, undefined)
      right(said.value, said.error)
    } catch (error) {
      wrong.push(`${who} ${name}: ${error.message}\n  ${JSON.stringify(said)?.slice(0, 300)}`)
    }
  }
  assert.deepEqual(wrong, [])
}

test('what a released app has stays: each member by its name, for whom it was, from when it was', () => {
  for (const [name, who, since] of RELEASED.frames) {
    const now = API.find(one => one.name === name)
    assert.ok(now, `${name} was in ${RELEASED.release}: deprecate it first (docs/plugin-guide.md「接口版本和弃用」)`)
    assert.ok(now.who === who || now.who === '都可以', `${name}: was for ${who}, now ${now.who}`)
    assert.equal(now.meta.since, since, name)
  }
  assert.ok(Number.isInteger(API_VERSION) && API_VERSION >= 1)
})

test('each @api member has its entry here, run where its line says it may be', () => {
  const named = who => API.filter(one => one.who === who).map(one => one.name).sort()
  assert.deepEqual(keys({ ...BOTH, ...WINDOW }), named('都可以'))
  assert.deepEqual(keys(CARD), named('卡'))
  assert.deepEqual(keys(PLUGIN), named('插件'))
})

test('hasMember: own members by path only, whatever is asked, and never a throw', () => {
  const api = { a: { b: () => {}, off: false, none: null }, on: true }
  for (const name of ['a', 'a.b', 'a.off', 'a.none', 'on']) assert.equal(hasMember(api, name), true, name)
  for (const name of ['a.c', 'a.b.name', 'a.none.x', 'on.x', 'toString', '__proto__', 'a.', '.a', '', null, undefined, 1, {}, ['a']]) assert.equal(hasMember(api, name), false, String(name))
})

test('the server\'s sandboxes: the same has and apiVersion, of what each of them has', () => {
  const run = (prelude, code) => {
    const context = vm.createContext({})
    vm.runInContext(prelude, context)
    return JSON.parse(vm.runInContext(`JSON.stringify(${code})`, context))
  }
  for (const [prelude, members, others] of [
    [SCRIPTS, RELEASED.scripts, ['panel.open', 'transport.register', 'scriptWindow.open', 'events.on', 'ui.theme']],
    [TRANSPORT, RELEASED.transport, ['context.usage', 'panel.open']],
    [BACKGROUND, RELEASED.background, ['panel.open', 'transport.register', 'model.stop', 'plugin.onMessage']],
  ]) {
    assert.equal(run(prelude, 'CicaTavern.apiVersion'), API_VERSION)
    const has = names => run(prelude, `${JSON.stringify(names)}.map(name => CicaTavern.has(name))`)
    assert.ok(has(['has', 'apiVersion', ...members]).every(Boolean))
    assert.ok(!has([...others, 'constructor', '']).some(Boolean))
  }
  for (const prelude of [TRANSPORT, BACKGROUND]) assert.equal(run(prelude, 'Object.isFrozen(CicaTavern)'), true)
})

test('every member called for real from a card\'s page and from a plugin\'s', { skip, timeout: 90000 }, async t => {
  const { send, upload, show } = await start(t)
  const card = await upload('/api/cards/import', { spec: 'chara_card_v2', data: { name: '契约卡', first_mes: '```html\n<!doctype html><html><body><p>卡的界面</p>' + runner('card', { ...BOTH, ...NO_WINDOW, ...CARD }) + '</body></html>\n```', extensions: {} } })
  await send('/api/chats', { cardId: card.id })
  // Its script draws something (a window to open) and answers the panel, which asks till it runs.
  const script = "document.body.innerHTML = '<div style=\"width:200px;height:80px\">工作台</div>'; CicaTavern.plugin.onMessage(data => { if (data.ask) CicaTavern.plugin.post({ answer: data.ask }) })"
  const plugin = await upload('/api/plugins/import', {
    format: PLUGIN_FORMAT, version: 1, name: '契约插件', about: '', provides: [{ type: 'contract.news', about: '' }, { type: 'contract.ask', about: '' }],
    scripts: [{ type: 'script', enabled: true, name: '工作台', id: 's', content: script, info: '', button: { enabled: true, buttons: [] }, data: {} }],
    pages: { panel: { title: '面板', html: runner('plugin', fromPlugin()) }, settings: { title: '设置页', html: '<p>设置</p>' }, page: { title: '整页', html: '<p>整页</p>' } },
  })
  await send(`/api/plugins/${plugin.id}`, { on: true }, 'PUT')
  const page = await show()
  await page.clickWhen("[...document.querySelectorAll('#card-list li')].find(li => li.textContent.includes('契约卡'))")
  const last = entries => Object.keys(entries).at(-1)
  await page.until(`contract.card?.[${JSON.stringify(last(CARD))}] && contract.plugin?.[${JSON.stringify(last(PLUGIN))}]`, 40000).catch(() => {})
  const said = await page.evaluate('contract')
  check('card', { ...BOTH, ...NO_WINDOW, ...CARD }, said.card)
  check('plugin', fromPlugin(), said.plugin)
  // What those calls did to the app's own page.
  assert.equal(await page.evaluate("document.querySelector('.plugin-panel .panel-head span').textContent"), '长'.repeat(30), 'the panel\'s title, cut at 30')
  await page.until("document.querySelector('dialog.plugin-page[open]')", 5000)
})

// A plugin's overlay: its own document and its own members, opened by the player, each ability on as it was installed. What
// takes a click says so without one; with one: plugin-overlay-actions.test.mjs.
const needsClick = refused(/^NEED_GESTURE$/)
const OVERLAY = {
  has: [`${JSON.stringify([...RELEASED.overlay, 'has', 'apiVersion', 'panel.open', 'context.usage', 'plugins.handle', 'constructor'])}.map(name => CicaTavern.has(name))`, value => assert.deepEqual(value, [...RELEASED.overlay.map(() => true), true, true, true, true, false, false])],
  // Every member it has has its entry here.
  '(members)': [`(() => { const walk = (at, path) => Object.entries(at).flatMap(([key, value]) => value && typeof value === 'object' && !Array.isArray(value) ? walk(value, path + key + '.') : [path + key]); return walk(CicaTavern, '') })()`, value => assert.deepEqual([...value].sort(), [...keys(OVERLAY).filter(name => !name.startsWith('(')), 'overlay.minimize'].sort())],
  apiVersion: ['CicaTavern.apiVersion', value => assert.equal(value, API_VERSION)],
  'overlay.onOpen': ['new Promise(done => CicaTavern.overlay.onOpen(() => done(1)))', value => assert.equal(value, 1)],
  'overlay.onClose': ["CicaTavern.overlay.onClose(() => parent.postMessage({ contract: 'overlay', name: 'closed', value: 1 }, '*'))", isStop],
  'overlay.preferences.set': ["CicaTavern.overlay.preferences.set({ order: 'name' }).then(() => 'done')", value => assert.equal(value, 'done')],
  'overlay.preferences.get': ['CicaTavern.overlay.preferences.get()', value => assert.deepEqual(value, { order: 'name' })],
  'ui.theme': ['CicaTavern.ui.theme()', isTheme],
  'ui.onThemeChange': ['CicaTavern.ui.onThemeChange(() => {})', isStop],
  'navigation.cards': ['CicaTavern.navigation.cards()', value => assert.ok(value.some(one => one.id && one.name === '契约卡'))],
  'navigation.chats': ['CicaTavern.navigation.chats()', value => assert.deepEqual(keys(value[0]), ['cardId', 'id', 'title', 'turns', 'updatedAt'])],
  'navigation.recent': ['CicaTavern.navigation.recent({ limit: 1 })', value => assert.equal(value.length, 1)],
  'navigation.current': ['CicaTavern.navigation.current()', value => assert.ok(value.cardId && value.chatId)],
  'navigation.avatar': ['CicaTavern.navigation.cards().then(cards => CicaTavern.navigation.avatar(cards[0].id))', value => assert.equal(value, null)],
  'navigation.onChange': ['CicaTavern.navigation.onChange(() => {})', isStop],
  'navigation.openChat': ["CicaTavern.navigation.openChat('x')", needsClick],
  'navigation.openCard': ["CicaTavern.navigation.openCard('x')", needsClick],
  'ui.toast': ["CicaTavern.ui.toast('好')", value => assert.equal(value, true)],
  'ui.dialog': ["CicaTavern.ui.dialog({ title: '一', text: '二', buttons: ['好'] })", needsClick],
  'ui.open': ["CicaTavern.ui.open('settings')", needsClick],
  'library.updateCard': ["CicaTavern.library.updateCard('x', { pinned: true })", needsClick],
  'library.renameChat': ["CicaTavern.library.renameChat('x', '新')", needsClick],
  // As the plugin's other frames have them; asked and heard for real in plugin-reach.test.mjs.
  ...Object.fromEntries(['plugin.storage.write', 'plugin.storage.read', 'plugin.storage.usage', 'plugin.storage.remove', 'plugin.post', 'context.usage', 'context.archive', 'context.onCompaction', 'memory.list', 'memory.lineage', 'memory.turns', 'memory.recalled', 'memory.onChange', 'vn.state', 'vn.onChange', 'voice.speak', 'voice.stop', 'voice.onSpeak', 'plugins.list', 'plugins.on', 'plugins.request'].map(name => [name, PLUGIN[name]])),
  ...Object.fromEntries(Object.entries({ ...BOTH, ...PLUGIN }).filter(([name]) => /^(?:model|chat|changes|presets|personas|characters|books)\.|^memory\.(?:add|update|remove)$/.test(name))),
  'plugin.onMessage': ['CicaTavern.plugin.onMessage(() => {})', isStop],
  'plugins.emit': ["CicaTavern.plugins.emit('contract.news').catch(error => error.code)", value => assert.equal(value, 'not-provided')],
  // Done for real in plugin-game.test.mjs.
  sheet: ['CicaTavern.sheet()', value => assert.equal(value, null)],
  onSheet: ['CicaTavern.onSheet(() => {})', isStop],
  sim: ['CicaTavern.sim()', value => assert.equal(value, null)],
  onSim: ['CicaTavern.onSim(() => {})', isStop],
  simAct: ["CicaTavern.simAct({ op: 'none' })", value => assert.equal(value, false)],
  switchHero: ["CicaTavern.switchHero('没有')", value => assert.equal(value, false)],
  openSlab: ['CicaTavern.openSlab()', value => assert.equal(value, false)],
  spar: ["CicaTavern.spar('没有这个人')", value => { assert.equal(value.ok, false); assert.equal(typeof value.error, 'string') }],
  'events.on': ["CicaTavern.events.on('*', () => {})", isStop],
  'events.kinds': ['CicaTavern.events.kinds', value => assert.deepEqual(value, FRAME_EVENT_KINDS.filter(kind => kind !== 'generation.stream'))],
  // It has none of these pages nor a script: opening one is refused and the overlay stays; closing one does nothing.
  'panel.open': ['CicaTavern.panel.open()', refused(/^NO_PAGE$/)],
  'panel.close': ["CicaTavern.panel.close().then(() => 'done')", value => assert.equal(value, 'done')],
  'panel.setTitle': ["CicaTavern.panel.setTitle('一').then(() => 'done')", value => assert.equal(value, 'done')],
  'page.open': ['CicaTavern.page.open()', refused(/^NO_PAGE$/)],
  'page.close': ['CicaTavern.page.close()', value => assert.deepEqual(value, { ok: true })],
  'settingsPage.open': ['CicaTavern.settingsPage.open()', refused(/^NO_PAGE$/)],
  'scriptWindow.open': ['CicaTavern.scriptWindow.open()', value => assert.equal(value.ok, false)],
  'scriptWindow.close': ['CicaTavern.scriptWindow.close()', value => assert.equal(typeof value.ok, 'boolean')],
  '(overlay quota only)': ["CicaTavern.model.quota().then(q => q.queueSupported)", value => assert.equal(value, false)],
  '(no overlay queue)': ["CicaTavern.model.generate({prompt:'test',queue:true}).catch(e => e.code)", value => assert.equal(value, 'unavailable')],
  '(a regular expression for a keyword)': ["CicaTavern.books.create('正则书', [{ name: '一', content: '二', strategy: { type: 'selective', keys: [/foo/i] } }]).then(made => CicaTavern.books.get(made.id)).then(book => book.entries[0].strategy.keys.map(String))", value => assert.deepEqual(value, ['/foo/i'])],
  // Ends every call still waiting, its own among them.
  'overlay.close': ["CicaTavern.overlay.close().then(() => 'gone', () => 'gone')", value => assert.equal(value, 'gone')],
}

test('every member of an overlay called for real from it', { skip, timeout: 90000 }, async t => {
  const entries = Object.keys(OVERLAY)
  assert.deepEqual(RELEASED.overlay.filter(name => !entries.includes(name)), ['overlay.minimize'], 'an entry each; minimize at the end of the test')
  const { send, upload, show } = await start(t)
  const card = await upload('/api/cards/import', { spec: 'chara_card_v2', data: { name: '契约卡', first_mes: '你好', extensions: {} } })
  await send('/api/chats', { cardId: card.id })
  const again = "<script>let opened = 0; CicaTavern.overlay.onOpen(() => { if (++opened === 2) CicaTavern.overlay.minimize().catch(() => {}) })</" + 'script>'
  const plugin = await upload('/api/plugins/import', { format: PLUGIN_FORMAT, version: 1, name: '契约悬浮', about: '', scripts: [], pages: { overlay: { title: '悬浮', html: again + runner('overlay', OVERLAY) } } })
  await send(`/api/plugins/${plugin.id}`, { on: true }, 'PUT')
  const page = await show()
  await page.media([{ name: 'prefers-reduced-motion', value: 'reduce' }])
  await page.clickWhen("[...document.querySelectorAll('#card-list li')].find(li => li.textContent.includes('契约卡'))")
  await page.until("document.querySelector('#transcript').textContent.includes('你好')")
  // A click while the chat is still being switched to is passed over: again till it opens.
  await page.until("document.querySelector('.plugin-overlay[open]') || contract.overlay ? true : (document.querySelector('.plugin-orb:not([hidden])')?.click(), false)", 10000)
  await page.until(`contract.overlay?.['overlay.close'] && contract.overlay.closed`, 20000).catch(() => {})
  check('overlay', OVERLAY, await page.evaluate('contract.overlay'))
  await page.until("!document.querySelector('.plugin-overlay[open]')", 5000)
  // Opened again: the page puts itself away this time, its orb with it, and hears it.
  await page.evaluate('delete contract.overlay.closed')
  await page.click('.plugin-orb:not([hidden])')
  await page.until('contract.overlay.closed', 5000)
  await page.until("!document.querySelector('.plugin-overlay[open]')", 5000)
  await page.until("document.querySelector('.plugin-orb').hidden", 5000)
})

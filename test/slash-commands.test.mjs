// Registered slash commands (web/slash-commands.js, web/slash-list.js; plans/86 第 5 节) in the app itself: a card's and a
// plugin's, typed, from 快捷回复 and from triggerSlash; SillyTavern's own way of registering, as scripts written for it do;
// a chat opened meanwhile; whose rights a command has; the list over the input box, by keyboard and by finger.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { PLUGIN_FORMAT } from '../server/plugins.mjs'
import { browserPath, openPage } from './browser-page.mjs'

const options = { skip: browserPath() ? false : 'no Chrome or Edge on this machine', timeout: 120000 }
const script = (name, content) => ({ type: 'script', enabled: true, name, id: name, content, info: '', button: { enabled: true, buttons: [] }, data: {} })
const plugin = (name, content, more = {}) => ({ format: PLUGIN_FORMAT, version: 1, name, about: '', scripts: [script(name, content)], pages: {}, ...more })
const cardOf = (name, scripts, more = {}) => ({ spec: 'chara_card_v2', data: { name, first_mes: `雨还在下，${name}的灯亮着。`, extensions: { tavern_helper: { scripts } }, ...more } })
const TELL = "const tell = (...said) => parent.postMessage({ tell: said }, '*');"

async function start(t, { width = 1280, height = 860, mobile = false } = {}) {
  // A model that answers, and says what it was sent.
  const sent = []
  const world = { reply: '她点头。' }
  const model = createServer((req, res) => {
    let body = ''
    req.on('data', chunk => (body += chunk))
    req.on('end', () => {
      sent.push(body)
      if (world.fail) return res.writeHead(400, { 'content-type': 'application/json' }).end('{"error":{"message":"no"}}')
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ choices: [{ message: { content: world.reply }, finish_reason: 'stop' }], usage: { prompt_tokens: 10, completion_tokens: 5 } }))
    })
  })
  await new Promise(resolve => model.listen(0, '127.0.0.1', resolve))
  const root = await mkdtemp(path.join(tmpdir(), 'cica-slash-'))
  const app = createApp({ dataRoot: root, proxy: 'off', edition: 'release' })
  const server = await app.listen({ port: 0 })
  const base = `http://127.0.0.1:${server.address().port}`
  let page
  t.after(async () => {
    await page?.close()
    model.closeAllConnections?.()
    model.close()
    app.network?.stop()
    server.closeAllConnections?.()
    await new Promise(done => server.close(done))
    await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  })
  await app.store.saveSettings({ privacyNotice: 1 })
  const send = async (url, body, method = 'POST') => {
    const answer = await fetch(base + url, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, ...(method === 'GET' ? {} : { body: JSON.stringify(body) }) })
    const json = await answer.json()
    assert.ok(answer.ok, `${url}: ${json.error}`)
    return json
  }
  const provider = await send('/api/providers', { name: '本机', api: 'openai-completions', baseURL: `http://127.0.0.1:${model.address().port}/v1`, apiKey: 'sk-test', models: ['writer'] })
  await send('/api/settings', { model: `${provider.id}/writer` }, 'PUT')
  const upload = (url, json) => send(url, { filename: 'x.json', data: Buffer.from(JSON.stringify(json)).toString('base64') })
  Object.assign(world, {
    app, send, sent, root,
    /** A card with a chat of its own. */
    card: async json => {
      const card = await upload('/api/cards/import', json)
      return { ...card, chat: await send('/api/chats', { cardId: card.id }) }
    },
    install: async json => {
      const { id } = await upload('/api/plugins/import', json)
      await send(`/api/plugins/${id}`, { on: true }, 'PUT')
      return id
    },
    open: async () => {
      page = await openPage('about:blank')
      await page.cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile })
      if (mobile) await page.cdp('Emulation.setTouchEmulationEnabled', { enabled: true })
      await world.light(true)
      // Every question of the browser's own is answered no, and counted.
      await page.cdp('Page.addScriptToEvaluateOnNewDocument', { source: "window.told = []; window.questions = []; if (window === top) window.confirm = text => (questions.push(text), false); addEventListener('message', e => { if (e.data?.tell) told.push(e.data.tell) })" })
      await page.cdp('Page.navigate', { url: base + '/?mute' })
      await page.until('document.documentElement.dataset.edition')
      return page
    },
    light: on => page.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: on ? 'light' : 'dark' }, ...(mobile ? [{ name: 'hover', value: 'none' }, { name: 'pointer', value: 'coarse' }] : [])] }),
    pick: async (name, said = `${name}的灯亮着`) => {
      if (mobile) await page.clickWhen("document.querySelector('#toggle-left')")
      await page.clickWhen(`[...document.querySelectorAll('#card-list li')].find(li => li.textContent.includes(${JSON.stringify(name)}))`)
      await page.until(`(document.querySelector('.msg')?.textContent.includes(${JSON.stringify(said)}) || document.querySelector('.msg iframe')) && !document.querySelector('#input').disabled`)
    },
    /** Into the box as if typed, the caret after it. */
    type: text => page.evaluate(`(() => { const box = document.querySelector('#input'); box.focus(); box.value = ${JSON.stringify(text)}; box.setSelectionRange(box.value.length, box.value.length); box.dispatchEvent(new Event('input', { bubbles: true })) })()`),
    key: (key, code = key, more = {}) => page.cdp('Input.dispatchKeyEvent', { type: 'keyDown', key, code, ...more }).then(() => page.cdp('Input.dispatchKeyEvent', { type: 'keyUp', key, code, ...more })),
    told: name => page.evaluate('JSON.stringify(told)').then(text => JSON.parse(text).filter(one => one[0] === name).map(one => one.slice(1))),
    box: () => page.evaluate("document.querySelector('#input').value"),
    rows: () => page.evaluate("[...document.querySelectorAll('#slash-list:not([hidden]) .slash-row')].map(row => row.querySelector('.slash-name').textContent)"),
    shot: async name => {
      if (!process.env.SCREENSHOTS) return
      await mkdir(process.env.SCREENSHOTS, { recursive: true })
      await writeFile(path.join(process.env.SCREENSHOTS, `41-commands-${name}.png`), Buffer.from((await page.cdp('Page.captureScreenshot')).data, 'base64'))
    },
  })
  world.enter = async text => {
    await world.type(text)
    await world.key('Enter', 'Enter', { windowsVirtualKeyCode: 13 })
  }
  world.toast = text => page.until(`[...document.querySelectorAll('.toast')].find(one => one.textContent.includes(${JSON.stringify(text)}))?.textContent`, 15000)
  /** A command is there to run: looked for as a player does, in the list. */
  world.upNow = name => page.until(`(() => { const box = document.querySelector('#input'); box.focus(); box.value = ${JSON.stringify(`/${name}`)}; box.setSelectionRange(box.value.length, box.value.length); box.dispatchEvent(new Event('input', { bubbles: true })); const up = [...document.querySelectorAll('#slash-list .slash-row .slash-name')].some(one => one.textContent === ${JSON.stringify(`/${name}`)}); box.value = ''; box.dispatchEvent(new Event('input', { bubbles: true })); return up })()`)
  return world
}

test('a plugin\'s and a card\'s commands: typed, in 快捷回复, from triggerSlash and in a pipe; names that are taken', options, async t => {
  const w = await start(t)
  await w.card(cardOf('茶馆', [script('掷骰', `${TELL}
    CicaTavern.commands.register({ name: '掷骰', aliases: ['roll'], help: '掷几个骰子，点数交给下一个命令', args: [{ name: '面', about: '几面的骰子' }, { about: '几个' }],
      run: async ({ args, text, chatId, by }) => { tell('roll', args, text, by, Boolean(chatId)); await new Promise(r => setTimeout(r, 50)); return { n: Number(text) } } }).then(() => tell('up', '掷骰'))
    document.body.innerHTML = ''`)]))
  await w.send('/api/settings', { quickReplies: { show: true, items: [{ id: 'a', label: '掷三个', text: '/roll 3 | /setinput {{pipe}}', fill: false }] } }, 'PUT')
  const helper = await w.install(plugin('记账本', `${TELL}
    const code = promise => promise.then(() => 'ok', error => error.code)
    ;(async () => {
      const remove = await CicaTavern.commands.register({ name: 'own', help: '记一笔', args: [{ name: 'maxCount', about: '最多几笔' }], run: ({ args, text, by }) => { tell('own', args, text, by); if (text === '坏') throw new Error('账本撕了'); return text + '！' } })
      tell('codes', await code(CicaTavern.commands.register({ name: 'hide', run() {} })), await code(CicaTavern.commands.register({ name: '两 个', run() {} })), await code(CicaTavern.commands.register({ name: 'x' })), await code(CicaTavern.commands.register({ name: '#x', run() {} })), await code(CicaTavern.commands.register({ name: 'theme', run: ({ text }) => '换成' + text })))
      const gone = await CicaTavern.commands.register({ name: 'once', run: () => '1' })
      gone()
      tell('list', (await CicaTavern.commands.list()).filter(one => !one.builtIn), (await CicaTavern.commands.list()).find(one => one.name === 'hide').builtIn)
      tell('pipe', await triggerSlash('/own maxCount=3 maxCount=4 一碗茶 | /echo {{pipe}}'), await triggerSlash('/theme 深色'))
      tell('failed', await triggerSlash('/own 坏 | /setvar key=after 1').catch(error => error.message), await triggerSlash('/getvar after'))
      tell('done')
    })()`))
  const second = await w.install(plugin('另一本账', `${TELL}
    const again = () => CicaTavern.commands.register({ name: 'own', run: () => '我的' }).then(() => tell('second', 'ok'), error => (tell('second', error.code), setTimeout(again, 300)))
    setTimeout(again, 1500)`))
  const page = await w.open()
  await w.pick('茶馆')
  await page.until("told.some(one => one[0] === 'done') && told.some(one => one[0] === 'up') && told.some(one => one[0] === 'second')")
  assert.deepEqual(await w.told('codes'), [['taken', 'invalid', 'invalid', 'invalid', 'ok']])
  const [[listed, builtIn]] = await w.told('list')
  assert.equal(builtIn, true)
  assert.deepEqual(listed.filter(one => one.name === 'own'), [{ name: 'own', aliases: [], help: '记一笔', from: '记账本', builtIn: false }])
  assert.ok(!listed.some(one => one.name === 'once'), 'taken away again')
  assert.deepEqual(await w.told('pipe'), [['一碗茶！', '换成深色']])
  assert.deepEqual((await w.told('own'))[0], [{ maxCount: '4' }, '一碗茶', 'script'])
  assert.match((await w.told('failed'))[0][0], /「记账本」的 \/own 出错了：账本撕了/)
  assert.equal((await w.told('failed'))[0][1], '', 'the rest of a script that failed is not run')
  assert.equal((await w.told('second'))[0][0], 'taken')

  // Typed: by the alias, its named argument in Chinese, the answer on through the pipe; the box empty after.
  await w.enter('/ROLL 面=6 2 | /own {{pipe}} 点')
  await page.until("told.filter(one => one[0] === 'own').length === 3")
  assert.deepEqual(await w.told('roll'), [[{ 面: '6' }, '2', 'player', true]])
  assert.deepEqual((await w.told('own'))[2], [{}, '{"n":2} 点', 'player'])
  assert.equal(await w.box(), '')
  // One that fails says why, and what was typed is back in the box.
  await w.enter('/own 坏')
  await w.toast('「记账本」的 /own 出错了：账本撕了')
  await page.until("document.querySelector('#input').value === '/own 坏'")
  await w.type('')
  // 快捷回复.
  await page.clickWhen("[...document.querySelectorAll('#qr-bar button')].find(one => one.textContent.includes('掷三个'))")
  await page.until("document.querySelector('#input').value === '{\"n\":3}'")
  await w.type('')

  // Its plugin off: the other's from then on. Off too: held back once, and sent as words the second time.
  await w.send(`/api/plugins/${helper}`, { on: false }, 'PUT')
  await page.evaluate(`document.querySelectorAll('iframe[data-card="plugin:${helper}"]').forEach(one => one.remove())`)
  await page.until("told.some(one => one[0] === 'second' && one[1] === 'ok')")
  await w.send(`/api/plugins/${second}`, { on: false }, 'PUT')
  await page.evaluate(`document.querySelectorAll('iframe[data-card="plugin:${second}"]').forEach(one => one.remove())`)
  const before = w.sent.length
  await w.enter('/own 三碗')
  await w.toast('/own 是「另一本账」的命令，它现在没在运行')
  assert.equal(await w.box(), '/own 三碗')
  await w.key('Enter', 'Enter', { windowsVirtualKeyCode: 13 })
  await page.until("document.querySelectorAll('.msg').length === 3 && document.querySelector('#stop').hidden")
  assert.ok(w.sent.length > before && w.sent.some(body => body.includes('/own 三碗')))
  // A word after a slash that never was a command.
  await w.enter('/me 挥手')
  await page.until("document.querySelectorAll('.msg').length === 5 && document.querySelector('#stop').hidden")
  assert.ok(w.sent.some(body => body.includes('/me 挥手')))
})

// Written as scripts for SillyTavern are: its st-context.js's names, its classes, its callback's two arguments.
const ST_SCRIPT = `${TELL}
  const { SlashCommandParser, SlashCommand, SlashCommandArgument, SlashCommandNamedArgument, SlashCommandEnumValue, ARGUMENT_TYPE, registerSlashCommand, executeSlashCommandsWithOptions } = SillyTavern.getContext()
  SlashCommandParser.addCommandObject(SlashCommand.fromProps({
    name: 'weather',
    aliases: ['tianqi', 'hide'],
    callback: async (args, value) => {
      const ran = args.then ? (await args.then.execute()).pipe : ''
      tell('weather', { ...args, then: args.then?.rawText }, value, ran)
      return '<' + value + '>'
    },
    returns: '天气',
    namedArgumentList: [
      SlashCommandNamedArgument.fromProps({ name: 'dayCount', description: '几天', typeList: [ARGUMENT_TYPE.NUMBER], defaultValue: '1', aliasList: ['days'] }),
      SlashCommandNamedArgument.fromProps({ name: 'tag', description: '标签', typeList: [ARGUMENT_TYPE.STRING], acceptsMultiple: true, enumList: [new SlashCommandEnumValue('rain', '下雨'), 'snow'] }),
      SlashCommandNamedArgument.fromProps({ name: 'then', description: '接着做', typeList: [ARGUMENT_TYPE.CLOSURE] }),
    ],
    unnamedArgumentList: [new SlashCommandArgument('地方', [ARGUMENT_TYPE.STRING], true)],
    helpString: '<div>查一个地方的天气。<br><b>例：</b><pre><code>/weather 京城</code></pre></div>',
  }))
  SlashCommandParser.addCommandObject(SlashCommand.fromProps({ name: 'split', callback: (_, words) => { tell('split', words); return words.length }, splitUnnamedArgument: true, splitUnnamedArgumentCount: 2 }))
  registerSlashCommand('oldway', (args, text) => { tell('oldway', args, text); return text.toUpperCase() }, ['ow'], '<i>旧写法</i>', true, true)
  SlashCommandParser.addCommandObject(SlashCommand.fromProps({ name: 'gen', callback: () => '抢' }))
  try { registerSlashCommand('/bad', () => {}) } catch (error) { tell('illegal', error.message) }
  registerSlashCommand('removed', () => '')
  setTimeout(async () => {
    delete SlashCommandParser.commands.removed
    const result = await executeSlashCommandsWithOptions('/weather days=3 tag=rain tag=snow then={: /oldway ab | /echo {{pipe}} :} 京城')
    tell('result', result.pipe, result.isError, result.isAborted)
    tell('error', (await executeSlashCommandsWithOptions('/del x', { handleExecutionErrors: true })).isError)
    tell('kinds', Object.keys(SlashCommandParser.commands).includes('tianqi'), ARGUMENT_TYPE.VARIABLE_NAME)
    tell('list', (await CicaTavern.commands.list()).filter(one => !one.builtIn))
    tell('done')
  }, 500)`

test('SillyTavern\'s own way of registering: fromProps, named and unnamed arguments, aliases, HTML help, closures, the older call; one that also follows MVU runs on the page for it', options, async t => {
  const w = await start(t)
  // Listens to MVU only and leaves the page alone: before, a script for the server's sandbox.
  await w.card(cardOf('酒馆卡', [script('天气', `eventOn(Mvu.events.VARIABLE_UPDATE_ENDED, () => {});\n${ST_SCRIPT}`)]))
  const page = await w.open()
  await w.pick('酒馆卡')
  await page.until("told.some(one => one[0] === 'done')").catch(async error => {
    throw new Error(`${error.message} ${await page.evaluate('JSON.stringify(told)')}`)
  })
  assert.deepEqual(await w.told('weather'), [[{ dayCount: '3', days: '3', tag: ['rain', 'snow'], then: '/oldway ab | /echo {{pipe}}' }, '京城', 'AB']])
  assert.deepEqual(await w.told('oldway'), [[{}, 'ab']])
  assert.deepEqual(await w.told('result'), [['<京城>', false, false]])
  assert.match((await w.told('illegal'))[0][0], /Illegal Name/)
  assert.deepEqual(await w.told('kinds'), [[true, 'varname']])
  const [[listed]] = await w.told('list')
  assert.deepEqual(listed.map(one => one.name).sort(), ['oldway', 'split', 'weather'], 'not /gen, the app\'s own; not the one deleted')
  assert.deepEqual(listed.find(one => one.name === 'weather'), { name: 'weather', aliases: ['tianqi'], help: '查一个地方的天气。例：/weather 京城', from: '酒馆卡', builtIn: false })
  await w.enter('/split 甲 乙 丙 | /ow n{{pipe}}')
  await page.until("told.filter(one => one[0] === 'oldway').length === 2")
  assert.deepEqual([await w.told('split'), (await w.told('oldway'))[1]], [[[['甲', '乙', '丙']]], [{}, 'n3']])
  // What could not be registered is in 错误日志.
  const log = JSON.stringify(await w.send('/api/diagnostics/report', {}))
  assert.ok(log.includes('/gen 是应用自带的命令') && log.includes('/hide 是应用自带的命令'), 'a command and an alias')
})

test('another chat opened while a command runs: nothing is written there, no command is left over', options, async t => {
  const w = await start(t)
  await w.card(cardOf('甲卡', [script('慢', `${TELL}
    CicaTavern.commands.register({ name: 'slow', run: () => new Promise(done => { window.finish = done; tell('slow'); setTimeout(() => done('写好了'), 2500) }) }).then(() => tell('up'))
    document.body.innerHTML = ''`)]))
  const other = await w.card(cardOf('乙卡', []))
  const plugged = await w.install(plugin('慢插件', `${TELL}
    CicaTavern.commands.register({ name: 'late', run: () => new Promise(done => { tell('late'); setTimeout(() => done('也写好了'), 2500) }) })`))
  assert.ok(plugged)
  const page = await w.open()
  await w.pick('甲卡')
  await page.until("told.some(one => one[0] === 'up')")
  await w.upNow('late')
  await w.enter('/slow | /sendas name=甲 {{pipe}} | /setvar key=leak 1 | /send {{pipe}}')
  await page.until("told.some(one => one[0] === 'slow')")
  await w.pick('乙卡')
  await page.until("document.querySelector('#input').value === ''")
  await new Promise(done => setTimeout(done, 3000))
  await w.upNow('late')
  await w.enter('/late | /send {{pipe}}')
  await page.until("told.some(one => one[0] === 'late')")
  await w.pick('甲卡')
  await new Promise(done => setTimeout(done, 3000))
  assert.equal(await w.box(), '', 'a /send left over is not put in the other chat\'s box, nor what was typed')
  await w.pick('乙卡')
  await w.type('/slow')
  assert.deepEqual(await w.rows(), [], 'the first card\'s command is not offered here')
  for (const chat of await w.send(`/api/chats?cardId=${other.id}`, null, 'GET')) {
    const view = await w.send(`/api/chats/${chat.id}`, null, 'GET')
    assert.equal(view.path.length, 1)
    assert.equal(view.frameVars?.leak, undefined)
  }
  assert.equal(await page.evaluate("[...document.querySelectorAll('.toast')].filter(one => /没做完/.test(one.textContent)).length"), 0)
})

test('whose rights: typed, a command\'s /trigger is the player\'s press; called by another plugin it is asked about as its own', options, async t => {
  const w = await start(t)
  await w.card(cardOf('茶馆', []))
  await w.install(plugin('代发', `${TELL}
    CicaTavern.commands.register({ name: 'go', run: async ({ text }) => { try { await triggerSlash('/send ' + text + ' | /trigger'); tell('go', 'sent') } catch (error) { tell('go', error.message) } return '' } }).then(() => tell('up'))`))
  await w.install(plugin('借用', `${TELL}
    CicaTavern.commands.register({ name: 'borrow', run: async () => { tell('borrow'); await triggerSlash('/go 替我说') } })`))
  const page = await w.open()
  await w.pick('茶馆')
  await w.upNow('go')
  await w.upNow('borrow')
  await w.enter('/go 出发')
  await page.until("told.some(one => one[0] === 'go') && document.querySelectorAll('.msg').length === 3 && document.querySelector('#stop').hidden")
  assert.deepEqual([await w.told('go'), await page.evaluate('questions')], [[['sent']], []])
  await new Promise(done => setTimeout(done, 5200)) // the press is spent, and one turn every few seconds
  // The player pressed 借用, not 代发: 代发 is asked about under its own name, and here told no.
  await w.enter('/borrow')
  await page.until("told.filter(one => one[0] === 'go').length === 2")
  const questions = await page.evaluate('questions')
  assert.equal(questions.length, 1)
  assert.match(questions[0], /代发/)
  assert.match((await w.told('go'))[1][0], /没有允许这个插件自己发送/)
})

test('a card hears that the input box is empty once its words are sent, a command\'s too; the words of a turn that failed are back in it', options, async t => {
  const w = await start(t)
  await w.card(cardOf('茶馆', [script('账房', `${TELL}
    CicaTavern.commands.register({ name: 'go', run: () => '' }).then(() => tell('up'))
    addEventListener('message', ({ data }) => data?.ask && tell('box', CicaTavern.ui.input.get()))`)]))
  const page = await w.open()
  await w.pick('茶馆')
  await w.upNow('go')
  const heard = async () => {
    const before = (await w.told('box')).length
    await page.evaluate("document.querySelector('iframe.script-frame').contentWindow.postMessage({ ask: 1 }, '*')")
    await page.until(`told.filter(one => one[0] === 'box').length > ${before}`)
    return (await w.told('box')).at(-1)[0]
  }
  await w.type('晚饭吃什么？')
  assert.equal(await heard(), '晚饭吃什么？')
  await w.enter('晚饭吃什么？')
  await page.until("document.querySelectorAll('.msg').length === 3 && document.querySelector('#stop').hidden")
  assert.equal(await heard(), '')
  await w.enter('/go 出发')
  await page.until("document.querySelector('#input').value === ''")
  assert.equal(await heard(), '')
  w.fail = true
  await w.enter('再来一碗')
  await page.until("document.querySelector('#input').value === '再来一碗'")
  assert.equal(await heard(), '再来一碗')
})

test('a command registered by the page in each reply: the newest answers, and one floor gone leaves it', options, async t => {
  const w = await start(t)
  const html = '```html\n<!doctype html><html><body><p>卡面</p><script>' + `${TELL}\nCicaTavern.commands.register({ name: 'face', run: () => { tell('face', getCurrentMessageId()); return '' } }).then(() => tell('up'))` + '</' + 'script></body></html>\n```'
  await w.card(cardOf('卡面卡', [], { first_mes: html }))
  w.reply = html
  const page = await w.open()
  await w.pick('卡面卡')
  await page.until("told.some(one => one[0] === 'up')")
  // Its page may be up before the chat is quite open, when nothing is sent yet.
  for (let i = 0; i < 40 && await page.evaluate("document.querySelectorAll('.msg').length === 1"); i++) {
    await w.enter('走进去')
    await new Promise(done => setTimeout(done, 250))
  }
  await page.until("document.querySelectorAll('.msg').length === 3 && document.querySelector('#stop').hidden")
  const face = async (n, floor) => {
    await page.until(`document.querySelectorAll('.msg iframe').length === ${n}`)
    // Until the newest one's page has registered, the one before it answers.
    for (let i = 0; i < 40 && (await w.told('face')).at(-1)?.[0] !== floor; i++) {
      await w.enter('/face')
      await new Promise(done => setTimeout(done, 250))
    }
    assert.deepEqual((await w.told('face')).at(-1), [floor])
  }
  await face(2, 2)
  await page.evaluate("[...document.querySelectorAll('.msg iframe')].at(-1).remove()")
  await face(1, 0)
  await page.evaluate("document.querySelector('.msg iframe').remove()")
  await w.type('')
  await w.enter('/face')
  await w.toast('/face 是「卡面卡」的命令')
})

test('a command whose page in the reply is drawn anew by what it sent is no failure; an answer that cannot be sent is none', options, async t => {
  const w = await start(t)
  const html = '```html\n<!doctype html><html><body><p>卡面</p><script>' + `${TELL}\nCicaTavern.commands.register({ name: 'go', run: async ({ text }) => { await triggerSlash('/send ' + text + ' | /trigger'); return '' } }).then(() => tell('up'))` + '</' + 'script></body></html>\n```'
  await w.card(cardOf('卡面卡', [script('怪', `${TELL}
    CicaTavern.commands.register({ name: 'odd', run: ({ text }) => { tell('odd', text); if (text === 'fn') return () => 1; const round = {}; return (round.self = round) } }).then(() => tell('odd up'))`)], { first_mes: html }))
  w.reply = html
  const page = await w.open()
  await w.pick('卡面卡')
  await page.until("told.some(one => one[0] === 'up') && told.some(one => one[0] === 'odd up')")
  await page.evaluate("window.failed = []; new MutationObserver(() => { for (const one of document.querySelectorAll('.toast')) if (/没做完|出错/.test(one.textContent)) failed.push(one.textContent) }).observe(document.body, { childList: true, subtree: true, characterData: true })")
  await w.enter('/go 走进去')
  await page.until("document.querySelectorAll('.msg').length === 3 && document.querySelector('#stop').hidden")
  await new Promise(done => setTimeout(done, 1000))
  assert.ok(w.sent.some(body => body.includes('走进去')))
  await w.enter('/odd fn | /odd {{pipe}}! | /setinput 好[{{pipe}}]')
  await page.until("document.querySelector('#input').value === '好[]'")
  assert.deepEqual(await w.told('odd'), [['fn'], ['!']])
  assert.deepEqual(await page.evaluate('failed'), [])
})

test('words that are another card\'s command go to the model; ones of a plugin turned off are held back once, not each time', options, async t => {
  const w = await start(t)
  await w.card(cardOf('甲卡', [script('动作', "CicaTavern.commands.register({ name: 'me', run: () => '' })")]))
  await w.card(cardOf('乙卡', []))
  const off = await w.install(plugin('记账本', "CicaTavern.commands.register({ name: 'own', run: () => '' }); CicaTavern.commands.register({ name: 'bill', run: () => '' })"))
  const page = await w.open()
  await w.pick('甲卡')
  await w.upNow('me')
  await w.pick('乙卡')
  await w.upNow('own')
  await w.upNow('bill')
  const said = async (text, floors) => {
    await w.enter(text)
    await page.until(`document.querySelectorAll('.msg').length === ${floors} && document.querySelector('#stop').hidden`)
    assert.ok(w.sent.some(body => body.includes(text)))
  }
  await said('/me 挥手', 3)
  await w.send(`/api/plugins/${off}`, { on: false }, 'PUT')
  await page.evaluate(`document.querySelectorAll('iframe[data-card="plugin:${off}"]').forEach(one => one.remove())`)
  await w.enter('/own 一碗')
  await w.toast('/own 是「记账本」的命令')
  await said('/own 一碗', 5)
  await said('/own 两碗', 7)
  // Uninstalled, there is nothing to turn on again: words at once.
  await w.send(`/api/plugins/${off}`, undefined, 'DELETE')
  await page.until("fetch('/api/global-scripts').then(answer => answer.json()).then(view => !view.plugins.length)")
  await new Promise(done => setTimeout(done, 1500))
  await said('/bill 三碗', 9)
})

test('chats left behind do not stay in memory for the commands their cards registered', options, async t => {
  const w = await start(t)
  for (const name of ['甲卡', '乙卡']) await w.card(cardOf(name, [script('动作', `${TELL}\nCicaTavern.commands.register({ name: 'me', run: () => '' }).then(() => tell('up'))`)]))
  const page = await w.open()
  await page.cdp('Performance.enable')
  const frames = async () => {
    await page.cdp('HeapProfiler.collectGarbage')
    return (await page.cdp('Performance.getMetrics')).metrics.find(one => one.name === 'Frames').value
  }
  const visit = async (name, n) => {
    await w.pick(name)
    await page.until(`told.filter(one => one[0] === 'up').length === ${n}`)
  }
  await visit('甲卡', 1)
  await visit('乙卡', 2)
  const before = await frames()
  for (let n = 3; n <= 10; n++) await visit(n % 2 ? '甲卡' : '乙卡', n)
  const after = await frames()
  assert.ok(after <= before + 2, `${before} frames, then ${after}`)
})

test('the list over the input box: whose each is, by keyboard, and Enter as ever with nothing chosen', options, async t => {
  const w = await start(t)
  await w.card(cardOf('茶馆', [script('掷骰', `${TELL}
    for (const [name, help] of [['掷骰', '掷几个骰子，点数交给下一个命令'], ['天气', '看今天的天气'], ['theme', '换一套界面']]) CicaTavern.commands.register({ name, help, args: name === '掷骰' ? [{ name: '面', about: '几面的' }, { about: '几个' }] : [], run: ({ text }) => { tell(name, text); return '' } }).then(() => tell('up'))`)]))
  await w.install(plugin('记账本', "CicaTavern.commands.register({ name: 'hire', aliases: ['雇人'], help: '雇一个伙计，工钱记在账上', run: () => '' })"))
  const page = await w.open()
  await w.pick('茶馆')
  await page.until("told.filter(one => one[0] === 'up').length === 3")
  await w.upNow('hire')
  await w.type('/')
  let rows = await w.rows()
  assert.deepEqual(rows.slice(0, 5), ['/掷骰', '/天气', '/theme', '/hire', '/hideold'])
  assert.deepEqual(await page.evaluate("[...document.querySelectorAll('.slash-head')].map(one => one.textContent)"), ['茶馆', '记账本', '应用自带'])
  assert.equal(await page.evaluate("document.querySelector('.slash-row[aria-selected=true]')"), null)
  const place = await page.evaluate("(() => { const list = document.querySelector('#slash-list').getBoundingClientRect(); const box = document.querySelector('.composer-box').getBoundingClientRect(); return { above: list.bottom <= box.top, top: list.top, seen: document.elementFromPoint(list.left + 60, list.top + 40)?.closest('#slash-list') !== null } })()")
  assert.ok(place.above && place.top >= 0 && place.seen, JSON.stringify(place))
  await w.shot('desktop-list')
  // Two down, one up; Tab puts it in the box; then how it is used.
  await w.key('ArrowDown')
  await w.key('ArrowDown')
  await w.key('ArrowUp')
  assert.equal(await page.evaluate("document.querySelector('.slash-row[aria-selected=true] .slash-name').textContent"), '/掷骰')
  await w.shot('desktop-chosen')
  await w.key('Tab')
  assert.equal(await w.box(), '/掷骰 ')
  assert.equal(await page.evaluate("document.querySelector('.slash-usage').innerText.replace(/\\s+/g, ' ')"), '/掷骰 面=几面的 几个 掷几个骰子，点数交给下一个命令 茶馆')
  await w.shot('desktop-usage')
  // Narrowed as it is typed: names first, else what it does.
  await w.type('/hi')
  assert.deepEqual(await w.rows(), ['/hire', '/hideold', '/hide', '/unhide', '/while'])
  await w.type('/雇')
  assert.deepEqual(await w.rows(), ['/hire'])
  await w.type('/隐藏')
  assert.ok((await w.rows()).includes('/unhide'))
  await w.type('/me')
  assert.ok(!(await w.rows()).includes('/me'))
  await w.type('你好 /')
  assert.deepEqual(await w.rows(), [])
  // Esc puts it away till another command is begun.
  await w.type('/hi')
  await w.key('Escape', 'Escape', { windowsVirtualKeyCode: 27 })
  await w.type('/hid')
  assert.deepEqual(await w.rows(), [])
  await w.type('')
  await w.type('/hid')
  assert.equal((await w.rows()).length, 3)
  // Put away and sent: it is there for the next one.
  await w.key('Escape', 'Escape', { windowsVirtualKeyCode: 27 })
  await w.enter('/天气 一')
  await page.until("document.querySelector('#input').value === ''")
  await page.cdp('Input.dispatchKeyEvent', { type: 'char', text: '/' })
  assert.ok((await w.rows()).length > 10)
  // An Android keyboard composes plain letters too: the list follows them, and stays where they are none of its.
  await page.cdp('Input.imeSetComposition', { text: 'hir', selectionStart: 3, selectionEnd: 3 })
  assert.deepEqual([await w.box(), await w.rows()], ['/hir', ['/hire']])
  await page.cdp('Input.imeSetComposition', { text: 'hiqq', selectionStart: 4, selectionEnd: 4 })
  assert.deepEqual([await w.box(), await w.rows()], ['/hiqq', ['/hire']])
  await page.cdp('Input.insertText', { text: 'hid' })
  assert.deepEqual([await w.box(), (await w.rows()).length], ['/hid', 3])
  // A Chinese word being composed keeps its arrow keys and its Enter.
  assert.equal(await page.evaluate("(() => { const event = new KeyboardEvent('keydown', { key: 'ArrowDown', isComposing: true, bubbles: true, cancelable: true }); document.querySelector('#input').dispatchEvent(event); return event.defaultPrevented || Boolean(document.querySelector('.slash-row[aria-selected=true]')) })()"), false)
  // Enter with nothing chosen runs what was typed; on a row it only fills it in. A click too.
  await w.enter('/天气')
  await page.until("told.filter(one => one[0] === '天气').length === 2")
  assert.deepEqual([await w.box(), await w.rows()], ['', []])
  await w.type('/天')
  await w.key('ArrowDown')
  await w.key('Enter', 'Enter', { windowsVirtualKeyCode: 13 })
  assert.equal(await w.box(), '/天气 ')
  assert.equal((await w.told('天气')).length, 2)
  await w.type('/th')
  const at = await page.evaluate("(() => { const r = [...document.querySelectorAll('.slash-row')].find(one => one.textContent.includes('theme')).getBoundingClientRect(); return { x: r.left + 40, y: r.top + r.height / 2 } })()")
  for (const type of ['mousePressed', 'mouseReleased']) await page.cdp('Input.dispatchMouseEvent', { type, ...at, button: 'left', clickCount: 1 })
  assert.deepEqual([await w.box(), await page.evaluate("document.activeElement.id")], ['/theme ', 'input'])
  await w.type('')
  await w.light(false)
  await w.type('/')
  await w.key('ArrowDown')
  await w.shot('desktop-dark')
})

test('the list in the visual novel: over its own box, and Esc puts away the list before the box', options, async t => {
  const w = await start(t)
  await w.card(cardOf('茶馆', [script('掷骰', "CicaTavern.commands.register({ name: 'roll', help: '掷几个骰子', run: () => '' })")]))
  const page = await w.open()
  await w.pick('茶馆')
  await w.upNow('roll')
  await page.click('#vn-toggle')
  await page.until("document.querySelector('.stage.vn-on')")
  // The mode's two offers the first time.
  for (const no of ['这次不用', '先不开']) await page.clickWhen(`[...document.querySelectorAll('dialog[open] button')].find(one => one.textContent === '${no}')`)
  await page.clickWhen("[...document.querySelectorAll('.vn button')].find(one => one.textContent.includes('行动') && one.getClientRects().length)")
  await page.until("document.querySelector('.stage.vn-compose')")
  await w.type('/')
  assert.equal((await w.rows())[0], '/roll')
  const place = await page.evaluate("(() => { const list = document.querySelector('#slash-list').getBoundingClientRect(); const box = document.querySelector('.composer-box').getBoundingClientRect(); return { above: list.bottom <= box.top, top: list.top, seen: document.elementFromPoint(list.left + 60, list.top + 40)?.closest('#slash-list') !== null } })()")
  assert.ok(place.above && place.top >= 0 && place.seen, JSON.stringify(place))
  await new Promise(done => setTimeout(done, 600))
  await w.shot('novel')
  await w.key('Escape', 'Escape', { windowsVirtualKeyCode: 27 })
  assert.deepEqual(await w.rows(), [])
  assert.equal(await page.evaluate("document.querySelector('.stage').classList.contains('vn-compose')"), true)
})

test('the list on a phone: rows a finger can hit, all of it in sight, the box keeps the focus', options, async t => {
  const w = await start(t, { width: 390, height: 844, mobile: true })
  await w.card(cardOf('茶馆', [script('掷骰', "CicaTavern.commands.register({ name: 'roll', aliases: ['掷骰'], help: '掷几个骰子，点数交给下一个命令，写上几面的就按几面的掷', args: [{ about: '几个' }], run: () => '' })")]))
  const page = await w.open()
  await w.pick('茶馆')
  await w.upNow('roll')
  await w.type('/')
  const sizes = await page.evaluate("(() => { const list = document.querySelector('#slash-list').getBoundingClientRect(); return { least: Math.min(...[...document.querySelectorAll('.slash-row')].map(one => one.getBoundingClientRect().height)), top: list.top, left: list.left, right: list.right, wide: document.documentElement.scrollWidth } })()")
  assert.ok(sizes.least >= 44, JSON.stringify(sizes))
  assert.ok(sizes.top >= 0 && sizes.left >= 0 && sizes.right <= 390 && sizes.wide <= 390, JSON.stringify(sizes))
  await w.shot('phone-list')
  const at = await page.evaluate("(() => { const r = document.querySelector('.slash-row').getBoundingClientRect(); return { x: r.left + 60, y: r.top + r.height / 2 } })()")
  await page.cdp('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [at] })
  await page.cdp('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await page.until("document.querySelector('#input').value === '/roll '")
  assert.equal(await page.evaluate('document.activeElement.id'), 'input')
  await w.shot('phone-usage')
  // A keyboard takes half the screen: the list stays under the top of what is left.
  await page.cdp('Emulation.setDeviceMetricsOverride', { width: 375, height: 420, deviceScaleFactor: 1, mobile: true })
  await w.type('/')
  await page.until("innerHeight === 420 && (() => { const list = document.querySelector('#slash-list').getBoundingClientRect(); return list.height > 0 && list.top >= 0 && list.bottom <= innerHeight })()", 15000)
  await w.shot('phone-keyboard')
  await w.light(false)
  await w.shot('phone-dark')
})

test('a script that follows the variables and registers a command: the reply\'s values are held on the server, the command runs here, no event is heard twice', options, async t => {
  const w = await start(t)
  const card = await w.card(cardOf('守血卡', [script('守血', `
    const tell = (...said) => { try { parent.postMessage({ tell: said }, '*') } catch {} }
    eventOn(Mvu.events.VARIABLE_UPDATE_ENDED, data => { tell('heard'); data.stat_data.hp = Math.min(data.stat_data.hp, 5) });
    eventOn('own', () => tell('own'));
    CicaTavern.commands.register({ name: 'hp', run: async () => { await eventEmit('own'); tell('hp'); return '' } }).then(() => tell('up'))`)],
  { first_mes: '守血卡的灯亮着。', character_book: { entries: [{ keys: [], comment: '[initvar]', content: '{"hp": 3}', enabled: false }] } }))
  w.reply = '她伸手。\n<UpdateVariable>\n_.set("hp", 3, 9);\n</UpdateVariable>'
  const page = await w.open()
  await w.pick('守血卡')
  await page.until("told.some(one => one[0] === 'up')")
  await w.enter('往前走')
  await page.until("[...document.querySelectorAll('.msg')].some(one => one.textContent.includes('她伸手')) && !document.querySelector('#input').disabled")
  await w.upNow('hp')
  await w.enter('/hp')
  await page.until("told.some(one => one[0] === 'hp')")
  assert.deepEqual([await w.told('heard'), await w.told('own')], [[], []])
  const chat = await w.app.store.getChat(card.chat.id)
  const last = Object.values(chat.nodes).filter(node => node.role === 'assistant').at(-1)
  assert.equal((last.state?.stat_data ?? last.state)?.hp, 5, JSON.stringify(last.state))
})

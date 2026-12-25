// The app's theme in the frames (web/frame-theme.js): the --cica-* variables and CicaTavern.ui.theme(), in a
// message's page, a plugin's script window and panel, and a page with its scripts off; and what they become when the
// player changes the theme, also while a frame is still loading.
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { PLUGIN_FORMAT } from '../server/plugins.mjs'
import { THEME_COLORS, themeSheet, themeVars } from '../web/frame-theme.js'
import { browserPath, openPage } from './browser-page.mjs'

const THEME = { dark: false, lang: 'zh-CN', colors: { '--ink': 'rgb(1, 2, 3)', '--accent-soft': 'rgba(1, 2, 3, 0.1)' }, fonts: { ui: 'A, sans-serif', story: '"B C", serif' }, radius: { control: '10px', card: '16px' } }

test('a theme as variables and as a style sheet', () => {
  assert.deepEqual(themeVars(THEME), {
    '--cica-ink': 'rgb(1, 2, 3)', '--cica-accent-soft': 'rgba(1, 2, 3, 0.1)',
    '--cica-font': 'A, sans-serif', '--cica-font-story': '"B C", serif',
    '--cica-radius-control': '10px', '--cica-radius-card': '16px',
  })
  assert.equal(themeSheet({ ...THEME, colors: { '--ink': 'rgb(1, 2, 3)' } }), ':root{--cica-ink:rgb(1, 2, 3);--cica-font:A, sans-serif;--cica-font-story:"B C", serif;--cica-radius-control:10px;--cica-radius-card:16px}')
})

test('in the app: every frame has the theme, and hears it change', { skip: browserPath() ? false : 'no Chrome or Edge', timeout: 90000 }, async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'cica-frame-theme-'))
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
  const upload = (url, json) => send(url, { filename: 'x.json', data: Buffer.from(JSON.stringify(json)).toString('base64') })
  // Each frame tells what it has at first and after each change; its page gives one variable a value of its own.
  const own = '<style>:root{--cica-lamp:rgb(9, 9, 9)}</style>'
  const report = who => `(() => {
    const vars = () => Object.fromEntries(${JSON.stringify([...THEME_COLORS, 'font', 'font-story', 'radius-control', 'radius-card'])}.map(name => [name, getComputedStyle(document.documentElement).getPropertyValue('--cica-' + name)]))
    const tell = (theme, heard) => parent.postMessage({ who: '${who}', heard, theme, vars: vars(), ink: getComputedStyle(document.body).color }, '*')
    CicaTavern.ui.theme().then(theme => tell(theme, 0))
    let heard = 0
    CicaTavern.ui.onThemeChange(theme => tell(theme, ++heard))
  })()`
  const pageOf = who => `${own}<p>${who}</p><script>addEventListener('load', () => ${report(who)})</` + 'script>'
  const card = await upload('/api/cards/import', { spec: 'chara_card_v2', data: { name: '主题卡', first_mes: '你好\n```html\n<html><head></head><body>' + pageOf('card') + '</body></html>\n```', extensions: {} } })
  for (let i = 0; i < 2; i++) await send('/api/chats', { cardId: card.id })
  const plugin = await upload('/api/plugins/import', {
    format: PLUGIN_FORMAT, version: 1, name: '看主题', about: '',
    scripts: [{ type: 'script', enabled: true, name: '看', id: 's', content: report('script'), info: '', button: { enabled: true, buttons: [] }, data: {} }],
    pages: { panel: { title: '面板', html: pageOf('panel') } },
  })
  await send(`/api/plugins/${plugin.id}`, { on: true }, 'PUT')

  page = await openPage('about:blank')
  await page.cdp('Page.addScriptToEvaluateOnNewDocument', { source: "window.told = {}; addEventListener('message', e => { if (e.data?.who) told[e.data.who] = e.data })" })
  await page.cdp('Page.navigate', { url: base + '/?mute' })
  await page.until("document.documentElement && document.querySelector('#card-list li')")
  await page.evaluate("document.documentElement.dataset.theme = 'light'")
  await page.clickWhen("[...document.querySelectorAll('#card-list li')].find(li => li.textContent.includes('主题卡'))")
  await page.until('told.card && told.script && told.panel', 20000)
  const look = async () => JSON.parse(await page.evaluate('JSON.stringify(told)'))
  const first = await look()
  for (const who of ['card', 'script', 'panel']) {
    const { theme, vars } = first[who]
    assert.equal(theme.dark, false, who)
    assert.deepEqual(Object.keys(theme.colors), THEME_COLORS.map(name => '--' + name), who)
    assert.deepEqual(theme, first.card.theme, 'the same for all')
    for (const [name, value] of Object.entries(themeVars(theme))) {
      if (name !== '--cica-lamp') assert.equal(vars[name.slice(7)], value, `${who} ${name}`)
    }
    assert.equal(first[who].ink, theme.colors['--ink'], who)
  }
  assert.equal(first.card.vars.lamp, 'rgb(9, 9, 9)', "a card's page: its own word first")
  assert.equal(first.panel.vars.lamp, first.panel.theme.colors['--lamp'], "a plugin's: the app's, as before")
  assert.match(first.card.theme.fonts.story, /serif/)

  // A page with its scripts off has the variables too.
  await page.evaluate(`import('/render.js').then(({ htmlFrame }) => {
    window.off = htmlFrame('<p style="color:var(--cica-accent)">x</p>', null)
    off.removeAttribute('loading')
    document.body.append(off)
  })`)
  const offColor = "(() => { const p = off.contentDocument?.querySelector('p'); return p ? off.contentWindow.getComputedStyle(p).color : '' })()"
  await page.until(`${offColor} === ${JSON.stringify(first.card.theme.colors['--accent'])}`)
  await page.evaluate(`(() => {
    document.documentElement.dataset.theme = 'dark'
    document.documentElement.style.setProperty('--story-font', '"霞鹜文楷", serif')
    document.documentElement.style.setProperty('--accent', '#a33920')
  })()`)
  await page.until("['card', 'script', 'panel'].every(who => told[who]?.theme.colors['--accent'] === 'rgb(163, 57, 32)')", 15000)
  await page.until(`${offColor} === 'rgb(163, 57, 32)'`)
  const after = await look()
  for (const who of ['card', 'script', 'panel']) {
    const { theme, vars, ink, heard } = after[who]
    assert.equal(theme.dark, true, who)
    assert.equal(theme.fonts.story, '"霞鹜文楷", serif', who)
    assert.deepEqual([vars.accent, vars['font-story'], ink], ['rgb(163, 57, 32)', '"霞鹜文楷", serif', theme.colors['--ink']], who)
    assert.equal(heard, first[who].heard + 1, `${who}: one change, told once`)
  }
  // Nothing of the theme changed: nothing told.
  await page.evaluate("document.documentElement.style.setProperty('--kb', '3px')")
  await page.evaluate('new Promise(done => setTimeout(done, 300))')
  assert.equal((await look()).card.heard, after.card.heard)

  // The other look's corners.
  await page.evaluate("document.documentElement.dataset.style = 'glass'")
  await page.until("told.card.theme.radius.control === '999px'", 5000)
  assert.equal(await page.evaluate("getComputedStyle(document.querySelector('.btn')).borderRadius"), '999px')

  // Changed while the frames of a chat just opened are still loading: they have the new one.
  await page.evaluate(`(() => {
    window.told = {}
    new MutationObserver((_, watch) => {
      const made = document.querySelector('#transcript iframe.card-frame:not([data-loaded])')
      if (!made) return
      watch.disconnect()
      window.wasLoading = true
      document.documentElement.style.setProperty('--accent', '#0000ff')
    }).observe(document.body, { childList: true, subtree: true })
  })()`)
  await page.clickWhen("document.querySelector('#chat-list li:not(.active) .item-title')")
  await page.until("window.wasLoading && ['card', 'script', 'panel'].every(who => told[who]?.vars.accent === 'rgb(0, 0, 255)' && told[who].theme.colors['--accent'] === 'rgb(0, 0, 255)')", 15000)
})

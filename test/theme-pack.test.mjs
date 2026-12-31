// 我的主题 (plans/42; web/shared/theme-pack.js, server/themes.mjs): a theme is values only, what it says reads over anything,
// it is kept, worn, changed and taken off without leaving a trace, and an old page or a worn look is left as it was.
// Nothing leaves the machine.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { checkItemFile } from '../server/workshop/checks.mjs'
import { cleanItem } from '../server/workshop/format.mjs'
import { cleanAppearance, contrast } from '../web/shared/appearance.js'
import { LOOKS } from '../web/shared/look.js'
import { PART_NUMBERS, THEME_PARTS, UI_NUMBERS, blend, cleanTheme, inkOn, solidFor, themeCss, themePictures, uiMarks, vnCss, vnMarks } from '../web/shared/theme-pack.js'
import { browserPath, openPage } from './browser-page.mjs'

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII='
const half = (bg, ink, accent, muted, on) => ({ bg, pane: bg, surface: bg, raised: bg, line: '#888888', 'line-soft': '#999999', ink, muted, faint: '#999999', accent, 'accent-ink': on, lamp: accent })
const LIGHT = half('#f6f1e7', '#2b2520', '#a0522d', '#666666', '#ffffff')
const DARK = half('#1c1a17', '#ece4d6', '#d08a5a', '#b0a090', '#1c1a17')
const part = (fill, ink, more = {}) => ({ fill, ink, accent: '#d08a5a', edge: '#888888', ...more })
const THEME = {
  format: 'cicatavern-theme', version: 1, name: '落霞',
  ui: { light: LIGHT, dark: DARK, float: true, solid: 60, blur: 20, round: 150, wall: { light: 'sea', opacity: 80 } },
  vn: { base: 'ink', palette: 'qing', box: part('#241a16', '#f7ecdc', { solid: 40, frame: { picture: 'gold', slice: 20, size: 20 } }), motion: 'soft' },
  pictures: { sea: PNG, gold: PNG, spare: PNG },
}
const any = name => (typeof name === 'string' ? name : '')
const urlOf = name => `/x/${name}`

async function app(t) {
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'tavern-themes-'))
  const tavern = createApp({ dataRoot, proxy: 'off', edition: 'release', workshop: { sources: [] } })
  const server = await tavern.listen({ port: 0 })
  t.after(async () => {
    tavern.network.stop()
    server.closeAllConnections?.()
    server.close()
    await rm(dataRoot, { recursive: true, force: true, maxRetries: 5 })
  })
  const base = `http://127.0.0.1:${server.address().port}`
  const call = async (pathname, { method = 'GET', body } = {}) => {
    const res = await fetch(`${base}${pathname}`, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: body ? JSON.stringify(body) : undefined })
    return { status: res.status, body: await res.json().catch(() => null) }
  }
  const pictures = async () => (await readdir(path.join(dataRoot, 'ui')).catch(() => [])).filter(name => name.startsWith('theme-'))
  return { call, base, dataRoot, pictures }
}

// ─── What a theme is ────────────────────────────────────────────────

test('a theme is numbers, colours and named pictures: whatever else a file says never reaches the CSS', () => {
  const evil = 'red; } body { display: none } @import url(https://x.invalid/a.css); /* " \' </style>'
  const ui = { light: { ...LIGHT, line: evil }, dark: DARK }
  assert.equal(cleanTheme({ ui }, any), null, 'a colour that is none: the half is not whole')
  const theme = cleanTheme({
    ui: { light: LIGHT, dark: DARK, solid: evil, blur: 1e9, round: -5, font: evil, story: 'kai', wall: { light: evil, opacity: evil } },
    vn: { base: 'plain', palette: evil, nameAt: evil, quote: evil, font: evil, motion: evil, css: evil, box: { fill: '#111111', ink: '#eeeeee', edge: evil, line: evil, blur: evil, frame: { picture: evil, repeat: evil, size: evil } } },
  }, () => '')
  assert.deepEqual([theme.ui.solid, theme.ui.blur, theme.ui.round, theme.ui.font, theme.ui.wall.light], [UI_NUMBERS.solid[2], UI_NUMBERS.blur[1], UI_NUMBERS.round[0], '', ''])
  const css = `${themeCss(theme.ui, { urlOf, opacity: 1 })}\n${vnCss(theme.vn, { urlOf })}`
  for (const bad of ['import', 'x.invalid', 'display', 'style', 'undefined', 'NaN']) assert.equal(css.replaceAll('data-style', '').includes(bad), false, bad)
  assert.equal(cleanTheme({ ui: null, vn: { base: 'sea' } }, any), null, 'a look there is none of')
  for (const value of [null, 'x', 3, [], {}]) assert.equal(cleanTheme(value, any), null)
})

test('a theme cleaned twice is the same, and one that changes nothing marks nothing but itself', () => {
  const once = cleanTheme(THEME, any)
  assert.deepEqual(cleanTheme(once, any), once)
  assert.deepEqual(themePictures(once).map(one => [one.name, one.kind]), [['sea', 'wall'], ['gold', 'frame']], 'what it does not use is not its own')
  const plain = cleanTheme({ ui: { light: LIGHT, dark: DARK }, vn: { base: 'bold' } }, any)
  assert.equal(uiMarks(plain.ui, false), '')
  assert.equal(vnMarks(plain.vn), '')
  assert.equal(vnCss(plain.vn, { urlOf }), '', 'a look alone: drawn as it always is')
  assert.equal(plain.vn.palette, 'gold', "the look's own first palette")
})

test('words on a see-through sheet read over white and over black, however thin it was asked', () => {
  for (const [sheet, ink] of [['#17181d', '#f5f2ea'], ['#fbf3e2', '#3a2416'], ['#7a2a1e', '#ffeecb'], ['#808080', '#000000']]) {
    const solid = solidFor(sheet, [[ink, 4.5]], 0)
    for (const under of ['#ffffff', '#000000']) assert.ok(contrast(ink, blend(sheet, under, solid / 100)) >= 4.5, `${ink} on ${sheet} at ${solid} over ${under}`)
    assert.equal(solidFor(sheet, [[ink, 4.5]], 100), 100)
  }
  assert.equal(solidFor('#17181d', [['#f5f2ea', 4.5]], 95), 95, 'enough already: as asked')
  // Words the sheet's own colour: no thickness helps, so they are black or white.
  for (const sheet of ['#eeeeee', '#222222', '#777777', '#c04040']) assert.ok(contrast(inkOn(sheet, sheet), sheet) >= 4.4, sheet)
  const theme = cleanTheme({ vn: { base: 'plain', box: part('#ffffff', '#eeeeee', { solid: 0 }) } }, any)
  const drawn = vnCss(theme.vn, { urlOf })
  assert.match(drawn, /--v-box-ink: #111111/)
  assert.ok(Number(/--v-box-fill: rgb\(255 255 255 \/ ([\d.]+)\)/.exec(drawn)[1]) >= 0.4)
})

test("the CSS names every variable the sheet's rules read, for every part, framed or not", async () => {
  const sheet = (await readFile(new URL('../web/theme-pack.css', import.meta.url), 'utf8'))
  const read = new Set([...sheet.matchAll(/var\(--([tv]-[\w-]+)/g)].map(match => match[1]))
  const dress = frame => Object.fromEntries(THEME_PARTS.map(name => [name, part('#17181d', '#f5f2ea', frame ? { frame: { picture: 'gold' } } : {})]))
  const vn = cleanTheme({ vn: { base: 'glass', font: 'kai', ...dress(true) } }, any).vn
  const css = `${themeCss(cleanTheme(THEME, any).ui, { urlOf, opacity: 0.8 })}${vnCss(vn, { urlOf })}`
  assert.deepEqual([...read].filter(name => !css.includes(`--${name}:`)), [])
  assert.equal(vnCss(cleanTheme({ vn: { base: 'plain', ...dress(false) } }, any).vn, { urlOf }).includes('url('), false)
  // What the app has to say for the player's safety is named nowhere in a theme's rules.
  for (const name of ['draft-writers', 'card-permissions', 'workshop-trust', 'update-', 'confirm']) assert.equal(sheet.includes(name), false, name)
  assert.equal(sheet.includes('!important'), false)
})

test('an appearance keeps a 主题 only while it is worn and whole; any other style is as it was', () => {
  const { ui } = cleanTheme(THEME, () => 'theme-abcdef012345.png')
  const worn = cleanAppearance({ style: 'theme', theme: { id: 'a1', name: '落霞', ui } })
  assert.deepEqual([worn.style, worn.theme.id, worn.theme.ui.wall.light], ['theme', 'a1', 'theme-abcdef012345.png'])
  assert.equal(cleanAppearance({ style: 'theme', theme: { id: 'a1', ui: { ...ui, wall: { light: '../../settings.json' } } } }).theme.ui.wall.light, '')
  for (const theme of [null, { id: '../x', ui }, { id: 'a1', ui: { light: LIGHT } }]) assert.deepEqual([cleanAppearance({ style: 'theme', theme }).style, 'theme' in cleanAppearance({ style: 'theme', theme })], ['lamp', false])
  assert.equal('theme' in cleanAppearance({ style: 'paper', theme: { id: 'a1', ui } }), false)
})

// ─── Kept on this machine ───────────────────────────────────────────

test('我的主题: read from a file, worn, changed in its place, written out again, removed; its pictures come and go with it', async t => {
  const { call, pictures, base } = await app(t)
  const before = (await call('/api/settings')).body.appearance
  const one = (await call('/api/themes', { method: 'POST', body: { json: THEME } })).body
  assert.equal(one.name, '落霞')
  assert.match(one.ui.wall.light, /^theme-[a-f0-9]{12}\.png$/)
  assert.equal((await pictures()).length, 2, 'the one it does not use is not kept')
  assert.deepEqual((await call('/api/settings')).body.appearance, before, 'kept is not worn')
  assert.equal((await fetch(`${base}/api/themes/pictures/${one.ui.wall.light}`)).headers.get('content-type'), 'image/png')

  const file = (await call(`/api/themes/${one.id}/file`)).body
  assert.deepEqual(Object.keys(file.pictures), ['wall-1', 'frame-2'])
  assert.deepEqual([file.ui.wall.light, file.vn.box.frame.picture], ['wall-1', 'frame-2'])
  assert.equal(/""|null/.test(JSON.stringify(file)), false, 'what was left as it comes is left out, as the format says')
  const twin = (await call('/api/themes', { method: 'POST', body: { json: file } })).body
  assert.deepEqual((await call(`/api/themes/${twin.id}/file`)).body, file, 'out and in and out: the same file')
  await call(`/api/themes/${twin.id}`, { method: 'DELETE' })
  assert.equal((await pictures()).length, 2, "another's pictures stay")

  const worn = (await call(`/api/themes/${one.id}/use`, { method: 'POST' })).body.appearance
  assert.deepEqual([worn.style, worn.theme.id, worn.theme.ui.solid], ['theme', one.id, 60])
  const changed = (await call(`/api/themes/${one.id}`, { method: 'PUT', body: { json: { ...file, name: '晚霞', ui: { ...file.ui, solid: 90, wall: {} }, pictures: { 'frame-2': PNG } } } })).body
  assert.deepEqual([changed.id, changed.name, changed.stamp === one.stamp], [one.id, '晚霞', false])
  const after = (await call('/api/settings')).body.appearance
  assert.deepEqual([after.theme.name, after.theme.ui.solid, after.theme.ui.wall.light], ['晚霞', 90, ''], 'who wears it goes along')
  assert.equal((await pictures()).length, 1)

  await call(`/api/themes/${one.id}`, { method: 'DELETE' })
  const left = (await call('/api/settings')).body.appearance
  assert.deepEqual([left.style, 'theme' in left], ['lamp', false])
  assert.deepEqual(await pictures(), [])
  assert.deepEqual((await call('/api/themes')).body, [])
})

test('a file that is no theme, a picture that is none, or too many of them: refused in words, nothing left behind', async t => {
  const { call, pictures } = await app(t)
  const heavy = `data:image/png;base64,${Buffer.concat([Buffer.from(PNG.split(',')[1], 'base64'), Buffer.alloc(1100 * 1024)]).toString('base64')}`
  for (const json of [null, { format: 'cicatavern-palette', light: LIGHT, dark: DARK }, { format: 'cicatavern-theme', version: 1, name: '空' }, { ...THEME, pictures: { ...THEME.pictures, sea: 'https://x.invalid/a.png' } }, { ...THEME, pictures: { ...THEME.pictures, gold: heavy } }]) {
    const { status, body } = await call('/api/themes', { method: 'POST', body: { json } })
    assert.equal(status, 400)
    assert.ok(body.error)
  }
  assert.equal((await call('/api/themes/nope/use', { method: 'POST' })).status, 404)
  assert.equal((await fetch((await app(t)).base + '/api/themes/pictures/theme-..%2F..%2Fsettings.json')).status, 404)
  assert.deepEqual([(await call('/api/themes')).body, await pictures()], [[], []])
  const vnOnly = (await call('/api/themes', { method: 'POST', body: { json: { format: 'cicatavern-theme', version: 1, name: '只有小说', vn: { base: 'bold' } } } })).body
  assert.equal((await call(`/api/themes/${vnOnly.id}/use`, { method: 'POST' })).status, 400, 'nothing for the page in it')
})

// ─── 工坊 ───────────────────────────────────────────────────────────

test("the workshop's checks say what is wrong with a theme, and a source's item says which parts it dresses", async () => {
  const codes = async json => (await checkItemFile({ type: 'theme', name: 'theme.json', data: Buffer.from(JSON.stringify(json)) })).findings.map(one => one.code).sort()
  assert.deepEqual(await codes({ ...THEME, pictures: { sea: PNG, gold: PNG } }), ['theme-pictures'])
  assert.deepEqual(await codes(THEME), ['theme-pictures', 'theme-unused'])
  assert.deepEqual(await codes({ format: 'cicatavern-theme', version: 1, vn: { base: 'plain', hud: part('#ffffff', '#eeeeee') } }), ['theme-contrast'])
  assert.deepEqual(await codes({ format: 'cicatavern-theme', version: 1, vn: { base: 'sea' } }), ['theme-invalid'])
  const item = theme => cleanItem({ id: 'fan.dusk', type: 'theme', name: '落霞', version: '1.0.0', rating: 'all', file: { tag: 'v1', name: 'fan.dusk-1.0.0.json', size: 9, sha256: 'a'.repeat(64) }, theme })?.theme
  const three = ['#111111', '#eeeeee', '#d08a5a']
  assert.deepEqual(item({ light: three, dark: three, vn: [], base: 'ink' }), { ui: { light: three, dark: three }, vn: { base: 'ink', colors: null } })
  assert.deepEqual(item({ light: ['red;}', '#eeeeee', '#d08a5a'], dark: three, base: 'sea' }), { ui: null, vn: null })
})

// ─── In a browser ───────────────────────────────────────────────────

test('worn in the app: there before the page is, the visual novel with it, a look picked takes it off, 不用了 puts all back', { skip: !browserPath(), timeout: 180000 }, async t => {
  let page = null
  const { call, base } = await app(t)
  t.after(() => page?.close())
  await call('/api/settings', { method: 'PUT', body: { privacyNotice: 1 } })
  const one = (await call('/api/themes', { method: 'POST', body: { json: THEME } })).body
  page = await openPage(`${base}/`)
  await page.evaluate("localStorage.setItem('cicatavern.look', JSON.stringify({ look: 'console' }))")
  const root = expression => page.evaluate(`JSON.stringify((d => ${expression})(document.documentElement.dataset))`).then(JSON.parse)
  const press = text => page.clickWhen(`[...document.querySelectorAll('.theme-own-list button')].find(b => b.textContent === ${JSON.stringify(text)})`)
  const open = () => page.click('#toggle-theme')
  await page.until("typeof document.getElementById('toggle-theme').onclick !== 'undefined' && document.getElementById('toggle-theme').title")
  await open()
  await press('用上')
  await page.until("document.documentElement.dataset.style === 'theme' && document.documentElement.dataset.look === 'ink'")
  assert.deepEqual(await root('[d.t, d.v, d.lookPalette]'), ['float wall sheet glass round', 'box box-frame motion-soft', 'qing'])

  // The next start: on the page before any module has run, light or dark as chosen.
  await page.evaluate("localStorage.setItem('theme', 'dark')")
  await page.cdp('Page.addScriptToEvaluateOnNewDocument', { source: "document.addEventListener('readystatechange', () => { if (document.readyState === 'interactive') window.__first = JSON.stringify([document.documentElement.dataset.style, document.documentElement.dataset.t, document.documentElement.dataset.theme, getComputedStyle(document.documentElement).getPropertyValue('--bg').trim()]) })" })
  await page.evaluate('location.reload()')
  assert.deepEqual(JSON.parse(await page.until('window.__first')), ['theme', 'float wall sheet glass round', 'dark', DARK.bg])

  // Changed elsewhere meanwhile: this device's visual novel goes along at its next start.
  const file = (await call(`/api/themes/${one.id}/file`)).body
  await call(`/api/themes/${one.id}`, { method: 'PUT', body: { json: { ...file, vn: { ...file.vn, base: 'bold' } } } })
  await page.evaluate('location.reload()')
  await page.until("document.documentElement.dataset.look === 'bold' && document.getElementById('toggle-theme').title")

  // A look picked: the theme's half is off, the page's stays.
  await open()
  assert.deepEqual(await page.evaluate("[...document.querySelectorAll('.theme-kinds button')].map(b => b.getAttribute('aria-pressed'))"), ['false', 'false'], 'neither 默认 nor 琉璃 while an own theme is worn')
  await page.evaluate("(select => { select.value = 'glass'; select.dispatchEvent(new Event('change')) })([...document.querySelectorAll('.theme-dialog select')].find(s => [...s.options].some(o => o.value === 'glass')))")
  await page.until("document.documentElement.dataset.look === 'glass'")
  assert.deepEqual(await root("[d.v ?? null, d.style, localStorage.getItem('cicatavern.vnTheme')]"), [null, 'theme', null])
  await press('不用了')
  await page.until('!document.documentElement.dataset.style')
  assert.deepEqual(await root("[d.t ?? null, document.getElementById('theme-css'), document.documentElement.style.getPropertyValue('--backdrop-image')]"), [null, null, ''])
})

test('every look carries every dressed part: the words on them read, the sheet stays in the picture, and 工坊 gets its pictures', { skip: !browserPath(), timeout: 180000 }, async t => {
  let page = null
  const { base } = await app(t)
  t.after(() => page?.close())
  page = await openPage(`${base}/theme-preview.html`, { width: 390, height: 780 })
  await page.until('window.themePreview')
  const dress = { box: part('#241a16', '#f7ecdc'), name: part('#7a2a1e', '#ffeecb', { solid: 100 }), choice: part('#fbf3e2', '#3a2416', { accent: '#a8462f' }), hud: part('#241a16', '#f7ecdc') }
  for (const look of LOOKS) {
    const theme = cleanTheme({ vn: { base: look, bar: look === 'plain', ...dress } }, any)
    const seen = JSON.parse(await page.evaluate(`(async () => {
      await window.themePreview.show(${JSON.stringify(theme)}, name => name, { part: 'choices', dark: false })
      // What was drawn before goes over into this in a moment (the looks' own transitions).
      await new Promise(done => setTimeout(done, 700))
      const of = (selector, key) => getComputedStyle(document.querySelector(selector))[key]
      const box = document.querySelector('.vn-box').getBoundingClientRect()
      return JSON.stringify({ box: [of('.vn-box', 'backgroundColor'), of('.vn-text', 'color')], name: [of('.vn-name', 'backgroundColor'), of('.vn-name', 'color')], choice: [of('.vn-choice', 'backgroundColor'), of('.vn-choice', 'color')], hud: [of('.vn-hud', 'backgroundColor'), of('.vn-hud', 'color')], across: [box.left >= 0, box.right <= innerWidth, box.bottom <= innerHeight], wide: [box.width, innerWidth] })
    })()`))
    for (const name of THEME_PARTS) {
      const rgb = text => text.match(/[\d.]+/g).map(Number)
      const hex = text => `#${rgb(text).slice(0, 3).map(c => Math.round(c).toString(16).padStart(2, '0')).join('')}`
      const [ground, ink] = seen[name]
      assert.equal(hex(ground), dress[name].fill, `${look}: ${name}`)
      for (const under of ['#ffffff', '#000000']) assert.ok(contrast(hex(ink), blend(hex(ground), under, rgb(ground)[3] ?? 1)) >= 4.5, `${look}: ${name} over ${under}`)
    }
    assert.deepEqual(seen.across, [true, true, true], look)
    if (look === 'plain') assert.equal(seen.wide[0], seen.wide[1], '贴底铺满')
  }
  const shot = await page.evaluate("window.themePreview.capture().then(url => new Promise(done => { const image = new Image(); image.onload = () => { const c = document.createElement('canvas'); c.width = image.width; c.height = image.height; const g = c.getContext('2d'); g.drawImage(image, 0, 0); const b = document.querySelector('.vn-box').getBoundingClientRect(); done(JSON.stringify([image.width - innerWidth, image.height - innerHeight, ...g.getImageData(b.left + b.width / 2, b.bottom - 4, 1, 1).data])) }; image.src = url }))")
  const [width, height, r, g, b] = JSON.parse(shot)
  assert.deepEqual([width, height], [0, 0])
  assert.ok(r < 90 && g < 80 && b < 80, `the dark box is in the picture: ${r} ${g} ${b}`)
})

test('做一套主题: made, seen and kept from the window; a slider moved shows in the sample at once', { skip: !browserPath(), timeout: 180000 }, async t => {
  let page = null
  const { call, base } = await app(t)
  t.after(() => page?.close())
  await call('/api/settings', { method: 'PUT', body: { privacyNotice: 1 } })
  page = await openPage(`${base}/`)
  await page.until("document.getElementById('toggle-theme').title")
  await page.click('#toggle-theme')
  await page.clickWhen("[...document.querySelectorAll('.theme-dialog button')].find(b => b.textContent.includes('做一套主题'))")
  const inside = "document.querySelector('.tm-stage iframe').contentDocument.documentElement"
  await page.until(`${inside}.dataset.style === 'theme'`)
  await page.evaluate("(range => { range.value = 0; range.dispatchEvent(new Event('input')) })(document.querySelector('.tm-side input[aria-label=\"圆角\"]'))")
  await page.until(`${inside}.dataset.t === 'round'`)
  // 视觉小说 ticked: it is what is looked at, its text box dressed.
  await page.clickWhen("document.querySelector('.tm-side input[aria-label=\"视觉小说\"]')")
  await page.until(`${inside}.dataset.v === 'box' && !document.querySelector('.tm-stage iframe').contentDocument.querySelector('.vn').hidden`)
  await page.evaluate("(name => { name.value = '圆规'; name.dispatchEvent(new Event('input')) })(document.querySelector('.tm-head input'))")
  await page.clickWhen("[...document.querySelectorAll('.tm-foot button')].at(-1)")
  await page.until("!document.querySelector('.theme-maker') && document.querySelector('.theme-own-list')")
  const [saved] = (await call('/api/themes')).body
  assert.deepEqual([saved.name, saved.ui.round, saved.vn.base, saved.vn.box.solid, saved.vn.name], ['圆规', 0, 'plain', PART_NUMBERS.solid[2], null])
  assert.equal((await call('/api/settings')).body.appearance.style, 'lamp', 'saving does not wear it')
})

test('mixed theme: a broken part rejects the file and leaves the worn copy and pictures intact', async t => {
  const { call, pictures } = await app(t)
  const one = (await call('/api/themes', { method: 'POST', body: { json: THEME } })).body
  const at = '/api/themes/' + one.id
  const worn = (await call(at + '/use', { method: 'POST' })).body.appearance
  const files = await pictures()
  for (const [bad, reason] of [
    [{ ui: { ...THEME.ui, light: { ...LIGHT, ink: undefined } } }, /ui/],
    [{ ui: null }, /ui/],
    [{ vn: null }, /vn.base/],
    [{ vn: { base: 'unknown' } }, /vn.base/],
    [{ vn: { base: 'ink', choice: { fill: '#ffffff' } } }, /vn.choice/],
  ]) {
    const body = { json: { ...THEME, ...bad } }
    for (const [url, method] of [['/api/themes', 'POST'], [at, 'PUT']]) {
      const result = await call(url, { method, body })
      assert.equal(result.status, 400)
      assert.match(result.body.error, reason)
    }
  }
  assert.deepEqual((await call('/api/themes')).body, [one])
  assert.deepEqual(await pictures(), files)
  assert.deepEqual((await call('/api/settings')).body.appearance, worn)
})

test('floating custom panes give back their width when folded', { skip: !browserPath() }, async t => {
  const { base } = await app(t)
  const page = await openPage(base + '/theme-preview.html', { width: 1440 })
  t.after(() => page.close())
  await page.until('window.themePreview')
  await page.evaluate(`window.themePreview.show(${JSON.stringify(cleanTheme(THEME))}, () => '', { part: 'ui' })`)
  assert.deepEqual(await page.evaluate(`(() => {
    Object.assign(document.documentElement.dataset, { foldLeft: '', foldRight: '' })
    return ['left', 'right'].map(side => {
      const pane = document.querySelector('.pane.' + side)
      pane.style.transition = 'none'
      return pane.offsetWidth + parseFloat(getComputedStyle(pane)['margin-' + side])
    })
  })()`), [0, 0])
})

test('floating panes give back their width when folded, as the built-in glass does', async () => {
  const pack = await readFile(new URL('../web/theme-pack.css', import.meta.url), 'utf8')
  for (const side of ['left', 'right']) {
    assert.ok(pack.includes(`[data-t~="float"][data-fold-${side}] .pane.${side} { margin-${side}: calc(-1 * var(--${side}-w))`))
  }
})

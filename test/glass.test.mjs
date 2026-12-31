// 琉璃 (主题 → 配色 → 琉璃, and the visual novel's look of the same name): its choices cleaned and kept, the visual novel
// going along only for whoever never picked a look, the words readable on every plain sheet, and the old looks left alone.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { GLASS_ACCENTS, GLASS_DEFAULTS, GLASS_WALLS, STYLES, THEME_NEWS, cleanAppearance, cleanGlass, contrast, themeNews } from '../web/shared/appearance.js'
import { LOOKS, NAME_PLACES, STRENGTH, cleanLook, lookFor } from '../web/shared/look.js'
import { browserPath, openPage } from './browser-page.mjs'

const css = async name => (await readFile(new URL(`../web/${name}`, import.meta.url), 'utf8')).replace(/\r\n/g, '\n')
/** The custom properties a rule sets, by the rule's exact selector: the first such rule's. */
function varsOf(text, selector) {
  const at = text.indexOf(`${selector} {`)
  assert.ok(at >= 0, selector)
  const body = text.slice(text.indexOf('{', at) + 1, text.indexOf('}', at))
  return Object.fromEntries([...body.matchAll(/--([\w-]+):\s*([^;]+);/g)].map(([, name, value]) => [name, value.trim()]))
}

test("琉璃's choices: unknown ones fall back, the two sliders are whole percents in range", () => {
  assert.ok(STYLES.includes('glass') && LOOKS.includes('glass'))
  assert.deepEqual(cleanGlass(null), { ...GLASS_DEFAULTS })
  assert.deepEqual(cleanGlass({ accent: 'pink', wall: 'sea', glow: '80', liquid: NaN, quotes: 'yes' }), { ...GLASS_DEFAULTS })
  assert.deepEqual(cleanGlass({ accent: 'rose', wall: 'scene', glow: 33.4, liquid: 140, quotes: true }), { accent: 'rose', wall: 'scene', glow: 33, liquid: 100, quotes: true })
  assert.deepEqual([cleanGlass({ glow: -5 }).glow, cleanGlass({ glow: 0 }).glow], [0, 0], '0 is a choice, not a missing one')
})

test('an appearance saved before 琉璃 stays as it was, and its choices outlive a change of style', () => {
  assert.equal('glass' in cleanAppearance({ style: 'paper' }), false)
  assert.deepEqual(cleanAppearance({ style: 'glass', glass: {} }).glass, { ...GLASS_DEFAULTS })
  assert.equal(cleanAppearance({ style: 'lamp', glass: { accent: 'green' } }).glass.accent, 'green')
  assert.equal(cleanAppearance(null).style, 'lamp', 'the default style does not change')
})

test('the visual novel follows 琉璃 only while no look was picked; where the name stands is kept only when moved', () => {
  assert.deepEqual([lookFor('glass'), lookFor('lamp'), lookFor('')], ['glass', 'plain', 'plain'])
  assert.deepEqual(cleanLook(null, 'glass'), { look: 'glass', palette: '', strength: STRENGTH })
  assert.equal(cleanLook({ look: 'plain' }, 'glass').look, 'plain', 'picked, whichever it is: left alone')
  assert.equal(cleanLook({ look: 'ink' }, 'glass').look, 'ink')
  assert.equal(cleanLook({ cutIns: false }, 'glass').look, 'glass', 'another setting kept is no pick')
  assert.equal(cleanLook({ look: 'glass' }, 'lamp').look, 'glass', 'and 琉璃 picked there needs no 琉璃 here')
  assert.deepEqual(NAME_PLACES.map(nameAt => cleanLook({ look: 'glass', nameAt }).nameAt), NAME_PLACES)
  for (const nameAt of [undefined, 'in', 'under']) assert.equal('nameAt' in cleanLook({ nameAt }), false)
})

test('新主题: a dot till the window is opened once, NEW till it is worn once or for 30 days, and both again for the next one', () => {
  const day = 24 * 3600 * 1000
  const now = 1_800_000_000_000
  const marks = (saved, style) => { const { dot, fresh } = themeNews(saved, style, now); return { dot, fresh } }
  assert.ok(STYLES.includes(THEME_NEWS))
  for (const saved of [null, 'x', {}, { id: 'an older theme', since: now - 90 * day, worn: true }]) assert.deepEqual(marks(saved, 'lamp'), { dot: true, fresh: true })
  assert.deepEqual(marks({ id: THEME_NEWS, since: now - 29 * day }, 'lamp'), { dot: false, fresh: true }, 'opened: the dot is gone, NEW stays')
  assert.deepEqual(marks({ id: THEME_NEWS, since: now - 30 * day }, 'lamp'), { dot: false, fresh: false })
  assert.deepEqual(marks(null, THEME_NEWS), { dot: false, fresh: false }, 'worn already: nothing to tell')
  assert.equal(themeNews(null, THEME_NEWS, now).kept.worn, true)
  assert.deepEqual(marks({ id: THEME_NEWS, since: null, worn: true }, 'lamp'), { dot: false, fresh: false }, 'worn once, and another since')
})

test("琉璃's words on its plain sheets, light and dark, and every accent: 4.5 or more", async () => {
  const sheet = await css('style.css')
  const light = varsOf(sheet, ':root[data-style="glass"]')
  const dark = varsOf(sheet, ':root[data-style="glass"][data-theme="dark"]')
  // The system's dark is the chosen dark, word for word.
  assert.deepEqual(varsOf(sheet, ':root[data-style="glass"]:not([data-theme="light"])'), dark)
  const low = []
  const check = (what, a, b) => {
    const ratio = contrast(a, b)
    if (!(ratio >= 4.5)) low.push(`${what} ${a} on ${b}: ${ratio}`)
  }
  for (const [mode, vars] of [['light', light], ['dark', dark]]) {
    for (const on of ['bg', 'pane', 'surface', 'raised']) for (const ink of ['ink', 'body', 'muted', 'faint', 'lamp', 'ok', 'warn', 'bad', 'quote']) check(`${mode} ${ink}/${on}`, vars[ink], vars[on])
    for (const name of GLASS_ACCENTS) {
      const accent = varsOf(sheet, `:root[data-glass-accent="${name}"]`)
      const [tone, fill] = mode === 'light' ? [accent['glass-accent-l'], accent['glass-accent-l']] : [accent['glass-accent-d'], accent['glass-fill-d']]
      for (const on of ['bg', 'surface', 'raised']) check(`${mode} ${name}/${on}`, tone, vars[on])
      check(`${mode} ${name}: words on it`, vars['accent-ink'], tone)
      check(`${mode} ${name}: words on a button`, mode === 'dark' && name === 'ink' ? '#0e0e10' : vars['accent-on-fill'], fill)
    }
  }
  assert.deepEqual(low, [])
})

test('every choice has its drawing, and windows are no frame for what they hold', async () => {
  const sheet = await css('style.css')
  for (const wall of GLASS_WALLS.filter(one => one !== 'plain')) assert.match(sheet, new RegExp(`:root\\[data-style="glass"\\]\\[data-glass-wall="${wall}"\\] \\{ --wall`))
  // No browser here can be made one that cannot blur: that rule says what the one for less transparency does (its effect is measured below).
  for (const text of [sheet, await css('look.css')]) {
    const solid = /@media \(prefers-reduced-transparency: reduce\), \(prefers-contrast: more\) \{([^}]+\})/.exec(text)?.[1].replace(/\s+/g, ' ')
    const noBlur = /@supports not \(\(backdrop-filter: blur\(1px\)\) or \(-webkit-backdrop-filter: blur\(1px\)\)\) \{([^}]+\})/.exec(text)?.[1].replace(/\s+/g, ' ')
    assert.ok(solid)
    assert.equal(noBlur, solid)
  }
  // A backdrop-filter on a window makes it what its position: fixed children are placed in.
  const windows = sheet.slice(sheet.indexOf(':where(:root[data-style="glass"]) .dialog {')).split('}')[0]
  assert.ok(windows && !windows.includes('backdrop-filter'), windows)
})

test("the visual novel's glass: thick enough for small words as it comes, next to clear at 100%", async () => {
  const [, most, thins] = /--v-a: calc\(([.\d]+) - ([.\d]+) \* var\(--v-clear\)\)/.exec(await css('look.css'))
  const alpha = liquid => Number(most) - Number(thins) * liquid ** 4
  assert.ok(alpha(GLASS_DEFAULTS.liquid / 100) >= 0.74, String(alpha(GLASS_DEFAULTS.liquid / 100)))
  assert.ok(alpha(1) <= 0.12, String(alpha(1)))
})

test('a wall of colours or a picture: the sheet under the story has no corners where it fills a phone, and folded panes take no room', async () => {
  const sheet = await css('style.css')
  assert.match(sheet, /:root\[data-style="glass"\]\[data-glass-wall\] \.stage::before \{ inset: 0; border-radius: 0/)
  for (const side of ['left', 'right']) assert.match(sheet, new RegExp(`:root\\[data-style="glass"\\]\\[data-fold-${side}\\] \\.pane\\.${side} \\{ margin-${side}: calc\\(-1`))
})

test('琉璃 in the app: put on, tuned, the visual novel with it; picked once, the look stays', { skip: browserPath() ? false : 'no browser', timeout: 180000 }, async t => {
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'tavern-glass-'))
  const app = createApp({ dataRoot, proxy: 'off', edition: 'release' })
  const server = await app.listen({ port: 0 })
  let page
  // The page first: open, it may still have the app write to the folder being removed; and that failing, the browser
  // was never closed and kept the run from ending.
  t.after(async () => {
    await page?.close()
    app.network.stop()
    server.closeAllConnections?.()
    server.close()
    await rm(dataRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  })
  const base = `http://127.0.0.1:${server.address().port}`
  await fetch(`${base}/api/settings`, { method: 'PUT', headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: JSON.stringify({ privacyNotice: 1, webFonts: false }) })
  page = await openPage(`${base}/`)
  const root = 'document.documentElement'
  const button = text => `[...document.querySelectorAll('.theme-dialog button')].find(b => b.textContent.trim() === ${JSON.stringify(text)})`
  const set = async (name, value) => {
    await page.until(`document.querySelector('.theme-dialog input[aria-label="${name}"]')`).catch(() => {})
    return page.evaluate(`(() => { const r = document.querySelector('.theme-dialog input[aria-label="${name}"]'); r.value = ${value}; r.dispatchEvent(new Event('input')); r.dispatchEvent(new Event('change')) })()`)
  }
  const saved = async () => (await (await fetch(`${base}/api/settings`)).json()).appearance

  assert.deepEqual(await page.evaluate(`[${root}.dataset.style ?? '', ${root}.dataset.look]`), ['', 'plain'], 'nothing changes for who never asked')
  // 新主题: told by a dot and in words; opening the window is enough for the dot, and NEW stays on the swatch.
  const news = `(() => { const b = document.getElementById('toggle-theme'); return [b.classList.contains('new-theme'), /有新主题/.test(b.getAttribute('aria-label') ?? ''), document.querySelectorAll('.theme-dialog .theme-new svg path').length > 0] })()`
  await page.until(`document.getElementById('toggle-theme').classList.contains('new-theme')`)
  assert.deepEqual(await page.evaluate(news), [true, true, false])
  await page.click('#toggle-theme')
  assert.deepEqual(await page.evaluate(news), [false, false, true])
  assert.equal(await page.evaluate(`Boolean(document.querySelector('.glass-walls'))`), false, 'its rows only while it is worn')
  await page.clickWhen(button('琉璃'))
  await page.until(`document.querySelector('.glass-walls') && ${root}.dataset.look === 'glass'`)
  assert.deepEqual(await page.evaluate(`[${root}.dataset.glassWall, ${root}.style.getPropertyValue('--liquid'), localStorage.getItem('cicatavern.look')]`), ['soft', '0.6', null], 'followed, not picked')
  await set('液态感', 85)
  await set('柔光', 20)
  for (const end = Date.now() + 10000; Date.now() < end && (await saved()).glass?.glow !== 20;) await new Promise(resolve => setTimeout(resolve, 100))
  assert.deepEqual((await saved()).glass, { accent: 'blue', wall: 'soft', glow: 20, liquid: 85, quotes: false }, 'the second slider keeps what the first saved')
  // 场景色 with no scene to show is the plain wall.
  await page.click('.glass-wall[data-wall="scene"]')
  await page.until(`${root}.dataset.glassWall === 'plain' && document.querySelector('.glass-wall[data-wall="scene"][aria-pressed="true"]')`)
  // Another setting of the look is no pick: back on another style, the look goes back too.
  await page.evaluate(`document.querySelector('.theme-dialog input[aria-label="技能特写"]').click()`)
  // 琉璃 is a theme beside 默认, not one of its colours: those and the player's own are not offered under it.
  assert.deepEqual(await page.evaluate(`[${button('樱粉')}, ${button('细调颜色')}].map(Boolean)`), [false, false])
  await page.clickWhen(button('默认'))
  await page.until(`!${root}.dataset.style && ${root}.dataset.look === 'plain' && !${root}.hasAttribute('data-glass-wall')`)
  await page.until(`${button('灯下')}?.getAttribute('aria-pressed') === 'true'`)
  assert.deepEqual(await page.evaluate(news), [false, false, false], 'worn once: no longer new')
  // 默认 comes back in the colours it had.
  assert.equal(await page.evaluate(`Boolean(${button('默认')}.getAttribute('aria-pressed') === 'true' && ${button('樱粉')})`), true)
  await page.clickWhen(button('樱粉'))
  await page.until(`${root}.dataset.style === 'sakura'`)
  await page.clickWhen(button('琉璃'))
  await page.until(`${root}.dataset.style === 'glass' && document.querySelector('.glass-walls')`)
  await page.clickWhen(button('默认'))
  await page.until(`${root}.dataset.style === 'sakura' && ${button('樱粉')}?.getAttribute('aria-pressed') === 'true'`)
  // Picked: it stays, and 琉璃's rows say so and offer the change.
  await page.evaluate(`(() => { const s = document.querySelector('.theme-dialog select[aria-label="视觉小说、战斗和掷骰的样子"]'); s.value = 'ink'; s.dispatchEvent(new Event('change')) })()`)
  await page.clickWhen(button('琉璃'))
  await page.until(`document.querySelector('.glass-vn')`)
  assert.equal(await page.evaluate(`${root}.dataset.look`), 'ink')
  assert.match(await page.evaluate(`document.querySelector('.glass-vn').textContent`), /古风/)
  await page.clickWhen(button('也换成琉璃'))
  await page.until(`${root}.dataset.look === 'glass' && !document.querySelector('.glass-vn')`)
  // Drawn before the page appears at the next start.
  await page.evaluate('location.reload()')
  await page.until(`${root}.dataset.edition && ${root}.dataset.style === 'glass' && ${root}.style.getPropertyValue('--liquid') === '0.85' && ${root}.dataset.look === 'glass'`)
})

test('asked for less transparency or more contrast, every sheet of glass is solid, whatever is behind it', { skip: browserPath() ? false : 'no browser', timeout: 180000 }, async t => {
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'tavern-solid-'))
  const app = createApp({ dataRoot, proxy: 'off', edition: 'release' })
  const server = await app.listen({ port: 0 })
  let page
  // The page first: open, it may still have the app write to the folder being removed; and that failing, the browser
  // was never closed and kept the run from ending.
  t.after(async () => {
    await page?.close()
    app.network.stop()
    server.closeAllConnections?.()
    server.close()
    await rm(dataRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  })
  const base = `http://127.0.0.1:${server.address().port}`
  await fetch(`${base}/api/settings`, { method: 'PUT', headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: JSON.stringify({ privacyNotice: 1, webFonts: false, appearance: { style: 'glass', glass: { liquid: 100 } } }) })
  page = await openPage(`${base}/`)
  await page.until(`document.documentElement.dataset.style === 'glass' && document.documentElement.dataset.look === 'glass'`)
  // What each sheet is drawn with once all is worked out, over the five walls in light and dark, at the most liquid. Those the
  // page has only now and then are put on it: a menu, a choice, the fight's panes, a die, a QTE, a skill's picture.
  const measure = `(() => {
    const root = document.documentElement
    const holder = document.createElement('div')
    holder.innerHTML = '<div class="pop-menu"></div><div class="status-bar"></div><div class="roll-layer"></div><div class="battle"><div class="foe-plate"></div><div class="battle-self"></div><div class="battle-panel choose"></div><div class="battle-panel skill"></div><button class="battle-top-button"></button><div class="battle-end-card"></div><div class="qte"><div class="qte-panel"></div></div><div class="look-cutin"><div class="look-cutin-band"></div></div></div>'
    document.body.append(holder)
    const vn = document.createElement('div')
    vn.className = 'vn'
    vn.innerHTML = '<div class="vn-menu"><button class="vn-choice"></button><button class="vn-choice-edit"></button><button class="vn-menu-own"></button><div class="vn-menu-foot"><button class="vn-btn"></button></div></div><div class="vn-box"></div><div class="vn-hud"></div><div class="vn-controls"></div><div class="vn-wait"></div><div class="vn-note"></div><div class="vn-cg-row"><button class="vn-btn"></button></div>'
    const stage = document.querySelector('.stage')
    stage.append(vn)
    // Hidden while no chat is open.
    document.getElementById('topbar-row').hidden = false
    const plain = ['.pane.left', '.pane.right', '.composer-box', '.topbar-row', '.vn-switch', '.whereabouts', '.pop-menu', '.status-bar', '.vn-box', '.vn-hud', '.vn-controls', '.vn-choice', '.vn-choice-edit', '.vn-menu-own', '.vn-menu-foot .vn-btn', '.vn-wait', '.vn-note', '.vn-cg-row .vn-btn', '.roll-layer', '.foe-plate', '.battle-self', '.battle-panel.choose', '.battle-panel.skill', '.battle-top-button', '.battle-end-card', '.qte-panel', '.look-cutin-band']
    const alphaOf = color => { const parts = color.match(/[\\d.]+/g) ?? []; return color === 'transparent' ? 0 : parts.length > 3 ? Number(parts[3]) : 1 }
    const seen = []
    const look = (where, style) => {
      if (alphaOf(style.backgroundColor) < 1) seen.push(where + ' see-through: ' + style.backgroundColor)
      if (![undefined, '', 'none'].includes(style.backdropFilter)) seen.push(where + ' blurs: ' + style.backdropFilter)
    }
    // The composer's own box lies on the composer's while an action is written: that one is looked at then.
    for (const mode of ['light', 'dark']) for (const wall of ['plain', 'soft', 'flow', 'scene', 'image']) {
      root.dataset.theme = mode
      root.dataset.glassWall = wall
      for (const selector of plain) look(mode + ' ' + wall + ' ' + selector, getComputedStyle([...document.querySelectorAll(selector)].at(-1)))
      if (['flow', 'scene', 'image'].includes(wall)) look(mode + ' ' + wall + ' the sheet under the story', getComputedStyle(stage, '::before'))
      stage.classList.add('vn-on', 'vn-compose')
      look(mode + ' ' + wall + ' the input over the picture', getComputedStyle(document.getElementById('composer')))
      stage.classList.remove('vn-on', 'vn-compose')
    }
    holder.remove()
    vn.remove()
    return seen
  })()`
  assert.ok((await page.evaluate(measure)).length > 100, 'glass as usual: see-through and blurred, so the measure can tell')
  for (const [name, value] of [['prefers-reduced-transparency', 'reduce'], ['prefers-contrast', 'more']]) {
    await page.media([{ name, value }])
    assert.equal(await page.evaluate(`matchMedia('(${name}: ${value})').matches`), true, name)
    assert.deepEqual(await page.evaluate(measure), [], name)
  }
})

test('under 琉璃 a button that is picked, ready or open still looks so, pointed at or not', { skip: browserPath() ? false : 'no browser', timeout: 180000 }, async t => {
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'tavern-pressed-'))
  const app = createApp({ dataRoot, proxy: 'off', edition: 'release' })
  const server = await app.listen({ port: 0 })
  let page
  // The page first: open, it may still have the app write to the folder being removed; and that failing, the browser
  // was never closed and kept the run from ending.
  t.after(async () => {
    await page?.close()
    app.network.stop()
    server.closeAllConnections?.()
    server.close()
    await rm(dataRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  })
  const base = `http://127.0.0.1:${server.address().port}`
  await fetch(`${base}/api/settings`, { method: 'PUT', headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: JSON.stringify({ privacyNotice: 1, webFonts: false, appearance: { style: 'glass' } }) })
  page = await openPage(`${base}/`)
  await page.until(`document.documentElement.dataset.style === 'glass'`)
  // Each pair side by side where the app draws it: the same button on and off.
  await page.evaluate(`(() => {
    const holder = document.createElement('dialog')
    holder.className = 'dialog'
    holder.id = 'pairs'
    const pair = (name, around, cls, on, off) => '<div class="' + around + '" data-pair="' + name + '"><button type="button" class="' + cls + on + '>a</button><button type="button" class="' + cls + off + '>a</button></div>'
    const pressed = ['" aria-pressed="true"', '" aria-pressed="false"']
    holder.innerHTML = '<style>#pairs button { transition: none }</style>' +
      pair('map', 'map-editor', 'btn small', ...pressed) + pair('strengths', 'guide-strengths', 'btn small', ...pressed) + pair('plot', 'plot-seg', 'btn small', ...pressed) +
      pair('like', 'workshop-dialog', 'btn ws-like', ' on" aria-pressed="true"', '" aria-pressed="false"') +
      pair('ready', 'forge', 'btn', ' ready"', '"') + pair('guide', '', 'btn ghost small guide-open', '" aria-expanded="true"', '" aria-expanded="false"') +
      pair('push', 'plot-points', 'btn small ghost plot-point-push', ' on"', '"') +
      pair('subtle', '', 'btn small', ' subtle"', '"') +
      pair('primary', 'plot-seg', 'btn primary', ...pressed) + pair('danger', '', 'btn danger', ...pressed)
    document.body.append(holder)
    holder.showModal()
  })()`)
  const spot = (name, at) => page.evaluate(`(() => { const b = document.querySelectorAll('#pairs [data-pair="${name}"] button')[${at}]; b.scrollIntoView({ block: 'center' }); const r = b.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2] })()`)
  const style = async (name, at, hover) => {
    const [x, y] = hover ? await spot(name, at) : [1, 1]
    await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y })
    return page.evaluate(`(() => { const b = document.querySelectorAll('#pairs [data-pair="${name}"] button')[${at}]; const s = getComputedStyle(b); return { over: b.matches(':hover'), fill: s.backgroundColor, edge: s.borderTopColor, ink: s.color, weight: s.fontWeight } })()`)
  }
  const alphaOf = color => Number(color.match(/[\d.]+/g)?.[3] ?? 1)
  for (const mode of ['light', 'dark']) {
    await page.evaluate(`document.documentElement.dataset.theme = '${mode}'`)
    for (const hover of [false, true]) {
      const both = async name => {
        const [on, off] = [await style(name, 0, hover), await style(name, 1, hover)]
        assert.deepEqual([on.over, off.over], [hover, hover])
        return { on, off, what: `${mode}${hover ? ', pointed at' : ''}: ${name} ${JSON.stringify([on, off])}` }
      }
      for (const name of ['map', 'strengths', 'plot', 'guide', 'push']) {
        const { on, off, what } = await both(name)
        assert.ok(alphaOf(on.fill) >= alphaOf(off.fill) * 1.9, what)
        assert.ok(Number(on.weight) > Number(off.weight), what)
        if (name !== 'guide' && name !== 'push') assert.equal(on.ink, off.ink, what)
      }
      const ready = await both('ready')
      assert.notEqual(ready.on.edge, ready.off.edge, ready.what)
      const like = await both('like')
      assert.notEqual(like.on.ink, like.off.ink, like.what)
      const subtle = await both('subtle')
      assert.ok(alphaOf(subtle.on.fill) < alphaOf(subtle.off.fill), subtle.what)
      for (const name of ['primary', 'danger']) {
        const { on, off, what } = await both(name)
        assert.deepEqual([on.fill, on.ink], [off.fill, off.ink], what)
      }
    }
  }
})

test('phone glass: the roll, fight and fork explanation stays above the choices even in tight space', async () => {
  const css = await readFile(new URL('../web/look.css', import.meta.url), 'utf8')
  const vn = await readFile(new URL('../web/vn.js', import.meta.url), 'utf8')
  const mobile = css.split('@media (max-width: 560px), (max-height: 520px) and (orientation: landscape)').at(-1).split('\n}')[0]
  assert.ok(/\.vn-menu-head\.vn-menu-info\s*\{[^}]*display: flex;[^}]*clip-path: none/.test(mobile))
  assert.ok(vn.includes('vn-menu-info'))
})

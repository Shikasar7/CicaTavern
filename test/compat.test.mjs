import { test } from 'node:test'
import assert from 'node:assert/strict'
import { allowLibraries, FRAME_STATE_CHARS, floorsWithState, frameShim, libraryTags, replaceViewportHeight } from '../web/compat.js'
import { librariesUsed } from '../web/shared/frame-libraries.js'
import { editPreset } from '../server/presets.mjs'

test('dynamic page loaders share the same dependencies in messages and separately stored frame UI', () => {
  for (const code of [
    "const root = 'https://cdn.example/{version}'; await host.fetch(url, {method:'HEAD'}); $('body').load(found.root + '/frontend/home/index.html')",
    '$("#app").load(pageUrl)',
    'jQuery(document.body).load (url)',
    'const entry = "frontend/custom_start/index.htm"; await fetch(root + entry)',
    'fetch(new URL("status.HTML?v=2", base))',
    '$.get(root + "/ui.html#app")',
    'const res = await fetch(url); document.body.innerHTML = await res.text()',
  ]) {
    const direct = libraryTags(code)
    for (const lib of [/jquery\.min\.js/g, /lodash\.min\.js/g, /vue\.global/g, /vue-router\.global/g, /zod\.js/g]) assert.equal(direct.match(lib)?.length, 1, code)
    assert.equal(libraryTags('', false, librariesUsed(code)), direct)
  }
  for (const code of ['audio.load()', 'model.load("file.json")', 'fetch(root + "/data.json")', 'fetch(url).then(r => r.text())', '$("video").get(0).load()', '$(window).load(function () {})']) {
    assert.doesNotMatch(libraryTags(code), /lodash|vue\.global/, code)
  }
  try {
    allowLibraries(false)
    assert.equal(libraryTags('$("body").load(url)', false, librariesUsed('$("body").load(url)')), '')
  } finally {
    allowLibraries(true)
  }
})

test('frames load only the libraries their code uses', () => {
  assert.equal(libraryTags('<div>plain</div>'), '')
  assert.match(libraryTags('<script>$(".a").hide()</script>'), /jquery\.min\.js/)
  assert.doesNotMatch(libraryTags('<script>$(".a").hide()</script>'), /lodash|vue/)
  assert.match(libraryTags('<script>_.get(a, "b")</script>'), /lodash/)
  assert.match(libraryTags('<i class="fa-solid fa-heart"></i>'), /fontawesome/)
  assert.match(libraryTags('<div class="flex items-center gap-2"></div>'), /tailwind/)
})

test('a frame that loads its page from elsewhere gets what Tavern Helper always has: the shared runtime', () => {
  const tags = libraryTags(`<body><script>$('body').load('https://raw.githubusercontent.com/a/b/main/dist/ui/index.html')</script></body>`)
  assert.match(tags, /jquery\.min\.js/)
  assert.match(tags, /lodash/)
  assert.match(tags, /vue\.global/)
  assert.doesNotMatch(tags, /tailwind|fontawesome/, 'no unrelated styles')
  assert.match(libraryTags(`<script>fetch('https://cdn.jsdelivr.net/gh/a/b/ui.html').then(r => r.text())</script>`), /lodash/)
  // The addresses in a list, fetched in turn (a status bar that tries two CDNs): its page uses $ too.
  const listed = '<script type="module">const VERSION = \'v7.5.3\'; const URLS = [`https://gcore.jsdelivr.net/gh/a/b@${VERSION}/statusbar/index.html`]; for (const url of URLS) { const res = await fetch(url) }</script>'
  for (const lib of [/jquery\.min\.js/, /lodash/, /vue\.global/]) assert.match(libraryTags(listed), lib)
  assert.doesNotMatch(libraryTags('<script>fetch("/api/x").then(r => r.json())</script>'), /jquery/, 'fetching no page')
})

test("a script's own frame has jQuery and lodash, and the globals a bundled script takes: Vue, z, YAML", () => {
  // Tavern Helper's template bundles name them only as globals (`module.exports = Vue`, `z.z.object`).
  const bundled = 'var a={1(e){e.exports=Vue}};const s=z.object({});'
  assert.doesNotMatch(libraryTags('<script>1</script>'), /jquery/, 'a message frame: only what it uses')
  const tags = libraryTags(`<script type="module">${bundled}</script>`, true)
  assert.match(tags, /jquery\.min\.js/)
  assert.match(tags, /lodash/)
  assert.match(tags, /vue\.global/)
  assert.match(tags, /frame-libs\/zod\.js/)
  assert.doesNotMatch(tags, /https?:/)
  assert.match(libraryTags('<script>YAML.parse(t)</script>'), /frame-libs\/yaml\.js/)
})

test("a card's program that imports MVU's schema registrar gets one that does nothing here, the network library off too", async () => {
  const A = 'https://testingcf.jsdelivr.net/gh/StageDog/tavern_resource@a796a5d/dist/util/mvu_zod.js'
  const B = 'https://cdn.jsdelivr.net/gh/StageDog/tavern_resource@a796a5d/dist/util/mvu_zod.js'
  const code = `<script type="module">const URLS = ['${A}', '${B}', '${A}']; for (const url of URLS) await import(url)</script>`
  const map = /<script type="importmap">(.*?)<\/script>/.exec(libraryTags(code, true))
  assert.ok(map, 'an import map')
  assert.ok(libraryTags(code, true).startsWith(map[0]), 'before any module of the frame')
  const { imports } = JSON.parse(map[1])
  assert.deepEqual(Object.keys(imports), [A, B])
  const registrar = await import(imports[A])
  assert.equal(registrar.registerMvuSchema({}), undefined)
  assert.equal(libraryTags('<script>1</script>', true).includes('importmap'), false)
  allowLibraries(false)
  try {
    assert.equal(libraryTags(code, true), map[0])
  } finally {
    allowLibraries(true)
  }
})

test('min-height in vh is pinned to the page viewport, other vh is left alone', () => {
  assert.equal(replaceViewportHeight('.a{min-height:100vh}'), '.a{min-height:var(--TH-viewport-height)}')
  assert.equal(replaceViewportHeight('<div style="min-height: 50vh">'), '<div style="min-height: calc(var(--TH-viewport-height) * 0.5)">')
  assert.equal(replaceViewportHeight('.a{height:100vh}'), '.a{height:100vh}')
})

test('the frame shim cannot be closed early by story text', () => {
  const tag = frameShim({ names: { user: '你', char: 'x' }, note: '</script><img src=x onerror=alert(1)>' })
  assert.equal(tag.match(/<\/script>/g).length, 1)
  assert.ok(tag.endsWith('</script>'))
})

test('presets keep a quick-switch list of real, non-marker entries', () => {
  const preset = { prompts: [{ id: 'a' }, { id: 'b' }, { id: 'chatHistory', marker: true }] }
  editPreset(preset, { quick: ['b', 'a', 'b', 'chatHistory', 'gone'] })
  assert.deepEqual(preset.quick, ['b', 'a'])
})

test('a frame gets the variables of its own and the latest floors always, of floors further back only while they fit', () => {
  const big = n => ({ 版图: 'x'.repeat(200_000), n })
  const path = Array.from({ length: 30 }, (_, i) => ({ id: `n${i}`, state: big(i) }))
  const chat = { path }
  const floors = Array.from({ length: 30 }, (_, i) => i)
  const kept = floorsWithState(chat, floors, [0, 28, 29])
  assert.ok(kept.has(0) && kept.has(28) && kept.has(29), 'the near floors, whatever their size')
  assert.ok(kept.size < 6, `a few floors of a 200 KB state, not all thirty (${kept.size})`)
  assert.ok(![...kept].some(i => i > 0 && i < 20), 'the newest first')
  assert.ok(FRAME_STATE_CHARS >= 400_000)
  // A small state: every floor, as before.
  const small = { path: path.map((node, i) => ({ ...node, state: { n: i } })) }
  assert.equal(floorsWithState(small, floors, [0, 28, 29]).size, 30)
  // Only floors the frame gets: a near floor not among them is not added.
  assert.deepEqual([...floorsWithState(small, [3, 4], [0, 4])].sort(), [3, 4])
})

test("a script's own window has Vue and VueRouter even when it only imports its program from a CDN (性斗学园)", () => {
  const tags = libraryTags(`import 'https://cdn.jsdelivr.net/gh/a/b@main/dist/x/index.js'`, true)
  assert.match(tags, /vue\.global/)
  assert.match(tags, /vue-router\.global/)
  assert.ok(tags.indexOf('vue.global') < tags.indexOf('vue-router.global'))
  assert.doesNotMatch(libraryTags('<script>1</script>'), /vue/, 'a message frame: only what it uses')
})

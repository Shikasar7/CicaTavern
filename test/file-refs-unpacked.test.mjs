// A work made with the creator kit and never packed still says "@file src/script.js" where its script should be
// (随手记 1.0.0 handed in so, 2026-12-08): refused where it comes in (a plugin, a card or 文件包, a mod) and where it
// goes out (the workshop's checks, so 发布 and the review), saying how to pack it; once packed it goes.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { PLUGIN_FORMAT } from '../server/plugins.mjs'
import { unpackedFileRefs } from '../server/file-refs.mjs'
import { checkItemFile } from '../server/workshop/checks.mjs'
import { readModFile } from '../server/workshop/mods.mjs'
import { toCicapack } from '../server/workshop/publish.mjs'
import { crcOf, zipParts } from '../server/update/zip.mjs'

const HINT = /先用创作者工具包打包（node tools\/cica-workshop\.mjs pack <文件夹>），再导入打包出来的/
const plugin = (script, page) => ({ format: PLUGIN_FORMAT, version: 1, name: '随手记', about: '', scripts: [{ type: 'script', enabled: true, name: 'diary', id: 'diary', content: script, info: '', button: { enabled: true, buttons: [] }, data: {} }], pages: { panel: { title: '日记', html: page } } })
const card = description => ({ spec: 'chara_card_v2', spec_version: '2.0', data: { name: '雁回关', description, first_mes: '你好。', extensions: {} } })
const zipOf = files => Buffer.concat(zipParts(Object.entries(files).map(([name, data]) => ({ name, data: Buffer.from(data), when: new Date(), crc: crcOf(Buffer.from(data)) }))).parts)

test('found anywhere a string is "@file <path>", and only there', () => {
  assert.deepEqual(unpackedFileRefs(plugin('@file src/script.js', '@file  pages/panel.html')), ['src/script.js', 'pages/panel.html'])
  assert.deepEqual(unpackedFileRefs(plugin('console.log("@file src/x.js")', '<p>写 @file 的说明</p>')), [], 'words that only mention it')
  assert.deepEqual(unpackedFileRefs({ a: [{ b: '@file a.md' }] }), ['a.md'])
})

test('a plugin imported: refused with how to pack it; packed, it goes in', async t => {
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'tavern-fileref-'))
  const app = createApp({ dataRoot, proxy: 'off', edition: 'release' })
  const listening = await app.listen({ port: 0 })
  t.after(async () => {
    listening.closeAllConnections?.()
    listening.close()
    await rm(dataRoot, { recursive: true, force: true, maxRetries: 5 })
  })
  const root = `http://127.0.0.1:${listening.address().port}`
  const post = async (pathname, body) => {
    const res = await fetch(`${root}${pathname}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: JSON.stringify(body) })
    return { status: res.status, body: await res.json() }
  }
  const upload = (filename, json) => ({ filename, data: Buffer.from(JSON.stringify(json)).toString('base64') })

  const refused = await post('/api/plugins/import', upload('diary.json', plugin('@file src/script.js', '@file pages/panel.html')))
  assert.equal(refused.status, 400)
  assert.match(refused.body.error, /里面还有没展开的「@file src\/script\.js」/)
  assert.match(refused.body.error, HINT)
  assert.match(refused.body.error, /\.json$/)
  assert.equal((await post('/api/plugins/import', upload('diary.json', plugin('console.log(1)', '<p>日记</p>')))).status, 200)

  // A card the same: its JSON (or the card in a 文件包).
  const card400 = await post('/api/cards/import', upload('card.json', card('@file description.md')))
  assert.equal(card400.status, 400)
  assert.match(card400.body.error, /「@file description\.md」.*\.cicapack$/)
  assert.equal((await post('/api/cards/import', upload('card.json', card('边关')))).status, 200)
})

test('a mod read (installed from a file, or checked): refused with how to pack it', async () => {
  const mod = async description => toCicapack(zipOf({ 'mod.json': JSON.stringify({ format: 'cicatavern-mod', version: 1, for: 'someone.yanhuiguan', fields: { description: { append: description } } }) }))
  await assert.rejects(readModFile(await mod('@file more.md')), error => /「@file more\.md」/.test(error.message) && HINT.test(error.message) && /\.cicamod$/.test(error.message))
  assert.equal((await readModFile(await mod('关外来了商队。'))).mod.for, 'someone.yanhuiguan')
})

test('the workshop\'s checks (发布, the review): an error for a plugin, a card, a 正则集 with "@file" left in', async () => {
  const unpacked = async (type, name, json) => (await checkItemFile({ type, name, data: Buffer.from(JSON.stringify(json)) })).findings.find(one => one.code === 'file-ref-unpacked')
  const found = await unpacked('plugin', 'diary.json', plugin('@file src/script.js', '<p>日记</p>'))
  assert.equal(found?.level, 'error')
  assert.match(found.message, /src\/script\.js/)
  assert.equal(await unpacked('plugin', 'diary.json', plugin('console.log(1)', '<p>日记</p>')), undefined)
  assert.equal((await unpacked('card', 'card.json', card('@file description.md')))?.level, 'error')
  assert.equal((await unpacked('regex', 'r.json', { name: '正则', regex_scripts: [{ scriptName: 'a', findRegex: '@file find.txt', replaceString: 'x' }] }))?.level, 'error')
})

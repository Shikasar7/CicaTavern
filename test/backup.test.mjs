// 备份与换设备 (server/backup.mjs, server/backup-zip.mjs): the data folder by kind into one zip, written as it goes,
// and that zip merged into another device's folder. What stays on this device never travels; keys only when ticked;
// what the other device has already is kept or replaced as asked; a chat still finds its card, book and preset or
// lets go of them; one broken card does not stop the rest; zip64 reads back.
import assert from 'node:assert/strict'
import test from 'node:test'
import { once } from 'node:events'
import { createHash } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createZipWriter, openZipFile } from '../server/backup-zip.mjs'
import { BACKUP_MANIFEST, cleanInclude } from '../server/backup.mjs'
import { createApp } from '../server/http.mjs'
import { seal, unseal } from '../server/sealed.mjs'

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64')
const json = value => JSON.stringify(value, null, 1)
const put = async (root, rel, data) => {
  const file = path.join(root, ...rel.split('/'))
  await mkdir(path.dirname(file), { recursive: true })
  await writeFile(file, typeof data === 'string' || Buffer.isBuffer(data) ? data : json(data))
}
const read = async (root, rel) => JSON.parse(await readFile(path.join(root, ...rel.split('/')), 'utf8'))
const has = async (root, rel) => Boolean(await readFile(path.join(root, ...rel.split('/'))).catch(() => null))

async function start(t, prepare) {
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'backup-'))
  await prepare?.(dataRoot)
  const app = createApp({ dataRoot, proxy: 'off', edition: 'release' })
  const server = await app.listen({ port: 0 })
  t.after(async () => {
    app.network.stop()
    server.closeAllConnections?.()
    server.close()
    await rm(dataRoot, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  })
  const base = `http://127.0.0.1:${server.address().port}`
  const call = async (pathname, { method = 'GET', body } = {}) => {
    const res = await fetch(`${base}${pathname}`, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: body ? JSON.stringify(body) : undefined })
    return { status: res.status, body: await res.json() }
  }
  const exported = async (include, passphrase) => {
    const made = await call('/api/backup/export', { method: 'POST', body: { include, passphrase } })
    assert.equal(made.status, 200, JSON.stringify(made.body))
    assert.match(made.body.name, /^CicaTavern-backup-\d{8}-\d{4}\.zip$/)
    const res = await fetch(`${base}${made.body.path}`)
    assert.equal(res.status, 200)
    return Buffer.from(await res.arrayBuffer())
  }
  const upload = async zip => {
    const res = await fetch(`${base}/api/backup/upload`, { method: 'POST', headers: { 'content-type': 'application/zip', 'x-agent-tavern': '1' }, body: zip })
    return { status: res.status, body: await res.json() }
  }
  const ended = async () => {
    for (let i = 0; i < 200; i++) {
      const { body } = await call('/api/backup/import')
      if (body.state === 'done') return body.report
      if (body.state === 'failed') throw new Error(body.error)
      await new Promise(resolve => setTimeout(resolve, 25))
    }
    throw new Error('import never ended')
  }
  const imported = async (zip, include, conflict = 'keep', passphrase = undefined) => {
    const sent = await upload(zip)
    assert.equal(sent.status, 200, JSON.stringify(sent.body))
    const started = await call('/api/backup/import', { method: 'POST', body: { upload: sent.body.upload, include, conflict, passphrase } })
    assert.equal(started.status, 200, JSON.stringify(started.body))
    return { seen: sent.body, report: await ended() }
  }
  return { dataRoot, call, exported, upload, imported, ended }
}

/** Every entry of a zip, unpacked, as one text: what a key search must not find. */
async function everything(file) {
  const zip = await openZipFile(file)
  const texts = []
  for (const entry of zip.entries) texts.push((await zip.read(entry)).toString('utf8'))
  await zip.close()
  return texts.join(' ')
}

const CARD = id => ({ id, name: '雨宿', importedAt: '2026-11-01T00:00:00.000Z', description: '雨夜便利店', creatorNotes: '', firstMes: '雨下起来了。', alternateGreetings: [], worldbookIds: ['bk1', 'gone'] })

/** A device with a bit of everything, and things that must stay on it. */
async function filled(root) {
  await put(root, 'cards/card1/card.json', CARD('card1'))
  await put(root, 'cards/card1/avatar.png', PNG)
  await put(root, 'cards/card1/scenes/s1.png', PNG)
  await put(root, 'cards/card1/history.json', { slots: { avatar: [{ file: 'h1.png' }] } })
  await put(root, 'cards/card1/history/h1.png', PNG)
  await put(root, 'cards/card1/card.json.bak-options', 'old')
  await put(root, 'card-order.json', { ids: ['card1'] })
  await put(root, 'chats/chat1.json', {
    id: 'chat1', cardId: 'card1', title: '第一夜', presetId: 'p1', bookIds: ['bk1', 'gone', 'card-card1'], createdAt: '2026-11-01T00:00:00.000Z', updatedAt: '2026-11-02T00:00:00.000Z',
    nodes: { root: { id: 'root', parent: null, role: 'system' }, n1: { id: 'n1', parent: 'root', role: 'assistant', text: '雨', media: { images: [{ file: 'a.png', history: [{ file: 'old.png' }] }] } } },
  })
  await put(root, 'media/chat1/a.png', PNG)
  await put(root, 'guides/chat1.json', { chatId: 'chat1', model: 'chat', turns: [{ user: { text: '她怎么了？' }, assistant: { text: '在等你。', plans: [] } }] })
  await put(root, 'guides/orphan.json', { chatId: 'orphan', model: 'chat', turns: [] })
  await put(root, 'media/chat1/old.png', PNG)
  await put(root, 'chats/orphan.json', { id: 'orphan', cardId: 'nocard', title: '没有卡', nodes: { root: { id: 'root' } }, updatedAt: '2026-11-02T00:00:00.000Z' })
  await put(root, 'media/tts/cache.mp3', 'tts')
  await put(root, 'media/codex-work/x.txt', 'work')
  await put(root, 'worldbooks/bk1.json', { id: 'bk1', name: '雨夜设定', entries: [] })
  await put(root, 'presets/p1.json', { id: 'p1', name: '预设甲', importedAt: '2026-11-01T00:00:00.000Z' })
  await put(root, 'preset-scripts/p1.json', { scripts: [{ id: 's', name: '脚本' }] })
  await put(root, 'global-scripts.json', { helperList: [{ name: '全局', on: true, kind: 'custom' }], helperReadAt: '', scriptPermissions: { generate: 'allow' } })
  await put(root, 'global-scripts-text.json', { scripts: [{ id: 'g', name: '全局', content: 'toastr.info(1)' }] })
  await put(root, 'personas.json', { defaultId: 'me', items: [{ id: 'me', name: '阿青', description: '' }, { id: 'p2', name: '阿白', description: '' }], cards: { card1: 'p2' } })
  await put(root, 'regex.json', { scripts: [{ id: 'r1', scriptName: '去括号', findRegex: '/（.*?）/g', replaceString: '' }] })
  await put(root, 'providers.json', { providers: [
    { id: 'relay', name: '中转', api: 'openai-completions', baseURL: 'https://relay.example.com/v1', apiKey: 'sk-test-0123456789', headers: { Authorization: 'Bearer abcdef123456', 'X-Title': 'cica' }, models: ['m1'] },
    { id: 'local', name: '本机', api: 'openai-completions', baseURL: 'http://127.0.0.1:3000/v1', apiKey: 'sk-local-0123456789', models: ['m2'] },
  ] })
  await put(root, 'voice-keys.json', { fish: 'fish-test-key-0123456789' })
  await put(root, 'settings.json', { replyLength: 777, listen: 'lan', proxy: 'http://127.0.0.1:7890', model: 'relay/m1', globalBookIds: ['bk1', 'gone'], media: { comfyUrl: 'http://192.168.1.5:8188', comfySteps: 30 } })
  await put(root, 'usage.jsonl', '{"a":1}\n{"a":2}\n')
  await put(root, 'access.json', { token: 'f'.repeat(36) })
  await put(root, 'logs/errors.jsonl', '{}\n')
  await put(root, 'forge/draft1.json', { id: 'draft1', card: {} })
  await put(root, 'forge/draft1.history/avatar-1.png', PNG)
}

test('ticking 密钥 brings 供应商; unknown kinds are dropped', () => {
  assert.deepEqual([...cleanInclude(['keys', 'nope', 'cards'])].sort(), ['cards', 'keys', 'providers'])
})

test('the survey lists each kind with its size; the export leaves this device\'s own things, keys and old pictures behind', async t => {
  const from = await start(t, filled)
  const { body: survey } = await from.call('/api/backup')
  const kinds = Object.fromEntries(survey.kinds.map(kind => [kind.key, kind]))
  assert.equal(kinds.cards.count, 1)
  assert.equal(kinds.chats.count, 2)
  assert.ok(kinds.history.bytes > 0)
  assert.deepEqual(survey.skippedProviders, ['本机'])
  assert.deepEqual(survey.defaultOff.sort(), ['history', 'keys'])

  const zip = await from.exported(['cards', 'chats', 'books', 'presets', 'lists', 'settings', 'providers', 'usage'])
  const file = path.join(from.dataRoot, 'out.zip')
  await writeFile(file, zip)
  const opened = await openZipFile(file)
  const names = opened.entries.map(entry => entry.name)
  const text = async name => (await opened.read(opened.entries.find(entry => entry.name === name))).toString('utf8')
  const manifest = JSON.parse(await text(BACKUP_MANIFEST))
  const providers = JSON.parse(await text('data/providers.json'))
  const settings = JSON.parse(await text('data/settings.json'))
  const chat = JSON.parse(await text('data/chats/chat1.json'))
  await opened.close()
  assert.equal(manifest.format, 'cicatavern-backup')
  assert.equal(manifest.keys, false)
  assert.ok(names.includes('data/cards/card1/scenes/s1.png'))
  assert.ok(names.includes('data/media/chat1/a.png'))
  assert.ok(names.includes('data/forge/draft1.json'))
  for (const gone of ['data/cards/card1/history.json', 'data/cards/card1/history/h1.png', 'data/media/chat1/old.png', 'data/forge/draft1.history/avatar-1.png', 'data/cards/card1/card.json.bak-options', 'data/access.json', 'data/logs/errors.jsonl', 'data/media/tts/cache.mp3', 'data/media/codex-work/x.txt', 'data/voice-keys.json']) {
    assert.ok(!names.includes(gone), gone)
  }
  assert.equal(chat.nodes.n1.media.images[0].history, undefined)
  assert.deepEqual(providers.providers.map(p => p.id), ['relay'])
  assert.equal(providers.providers[0].apiKey, '')
  assert.deepEqual(providers.providers[0].headers, { 'X-Title': 'cica' })
  assert.equal(settings.listen, undefined)
  assert.equal(settings.proxy, undefined)
  assert.equal(settings.replyLength, 777)
  assert.equal(settings.media.comfyUrl, undefined)
  assert.equal(settings.media.comfySteps, 30)
  assert.ok(!(await everything(file)).includes('sk-test-0123456789'))
  assert.ok(!(await everything(file)).includes('abcdef123456'))

  const keyFile = path.join(from.dataRoot, 'keys.zip')
  await writeFile(keyFile, await from.exported(['keys', 'history', 'cards', 'chats']))
  assert.ok((await everything(keyFile)).includes('sk-test-0123456789'))
  const again = await openZipFile(keyFile)
  const all = again.entries.map(entry => entry.name)
  await again.close()
  assert.ok(all.includes('data/voice-keys.json'))
  assert.ok(all.includes('data/cards/card1/history/h1.png'))
  assert.ok(all.includes('data/media/chat1/old.png'))
})

test('a fresh device takes everything; references to what did not come are let go of', async t => {
  const from = await start(t, filled)
  const to = await start(t)
  const zip = await from.exported(['cards', 'chats', 'history', 'books', 'presets', 'lists', 'settings', 'providers', 'keys', 'usage'])
  const { seen, report } = await to.imported(zip, ['cards', 'chats', 'history', 'lists', 'settings', 'providers', 'keys', 'usage'])
  const kinds = Object.fromEntries(seen.kinds.map(kind => [kind.key, kind]))
  assert.equal(kinds.cards.here, 0)
  assert.deepEqual(seen.keys.providers, ['中转'])
  assert.deepEqual(seen.keys.files, ['voice-keys.json'])

  assert.equal(report.added.cards, 1)
  assert.equal(report.added.chats, 1)
  assert.deepEqual(report.failed, [])
  assert.deepEqual(report.skipped.map(item => item.reason), ['no-card'])
  const root = to.dataRoot
  assert.ok(await has(root, 'cards/card1/scenes/s1.png'))
  assert.ok(await has(root, 'cards/card1/history/h1.png'))
  assert.ok(await has(root, 'media/chat1/old.png'))
  // 剧情向导's talk goes with its chat; the one of a chat left out stays behind.
  assert.equal((await read(root, 'guides/chat1.json')).turns[0].assistant.text, '在等你。')
  assert.ok(!(await has(root, 'guides/orphan.json')))
  assert.ok(await has(root, 'forge/draft1.history/avatar-1.png'))
  // Books and presets were not ticked: the card and chat let go of them.
  assert.deepEqual((await read(root, 'cards/card1/card.json')).worldbookIds, [])
  const chat = await read(root, 'chats/chat1.json')
  assert.equal(chat.presetId, null)
  assert.deepEqual(chat.bookIds, ['card-card1'], "the card's own book is in the card")
  assert.equal(chat.updatedAt, '2026-11-02T00:00:00.000Z')
  const settings = await read(root, 'settings.json')
  assert.equal(settings.replyLength, 777)
  assert.equal(settings.listen, 'local')
  assert.equal(settings.model, 'relay/m1')
  assert.deepEqual(settings.globalBookIds, [])
  assert.equal(settings.media.comfySteps, 30)
  assert.notEqual(settings.media.comfyUrl, 'http://192.168.1.5:8188')
  const providers = (await read(root, 'providers.json')).providers
  assert.equal(providers.length, 1)
  assert.equal(providers[0].apiKey, 'sk-test-0123456789')
  assert.ok(await has(root, 'voice-keys.json'))
  assert.equal((await read(root, 'personas.json')).cards.card1, 'p2')
  assert.equal(await readFile(path.join(root, 'usage.jsonl'), 'utf8'), '{"a":1}\n{"a":2}\n')
  assert.ok(!(await has(root, 'access.json')) || (await read(root, 'access.json')).token !== 'f'.repeat(36))
  // The card list and the chat list read them.
  const cards = (await to.call('/api/cards')).body
  assert.ok((Array.isArray(cards) ? cards : cards.cards).some(card => card.id === 'card1'))
  assert.equal((await readdir(root)).includes('backup-upload') ? (await readdir(path.join(root, 'backup-upload'))).length : 0, 0)
})

test('keys stay behind unless ticked on import too, and books brought keep the chat\'s references', async t => {
  const from = await start(t, filled)
  const to = await start(t)
  const zip = await from.exported(['cards', 'chats', 'books', 'presets', 'providers', 'keys'])
  const { report } = await to.imported(zip, ['cards', 'chats', 'books', 'presets', 'providers'])
  assert.equal(report.added.books, 1)
  const providers = (await read(to.dataRoot, 'providers.json')).providers
  assert.equal(providers[0].apiKey, '')
  assert.ok(!(await has(to.dataRoot, 'voice-keys.json')))
  const chat = await read(to.dataRoot, 'chats/chat1.json')
  assert.equal(chat.presetId, 'p1')
  assert.deepEqual(chat.bookIds, ['bk1', 'card-card1'])
  assert.ok(await has(to.dataRoot, 'preset-scripts/p1.json'))
  // The global scripts go with the presets' (what they may do too: the player's own).
  assert.deepEqual((await read(to.dataRoot, 'global-scripts.json')).scriptPermissions, { generate: 'allow' })
  assert.equal((await read(to.dataRoot, 'global-scripts-text.json')).scripts[0].content, 'toastr.info(1)')
  // No 抽图历史 ticked: the chat's old picture neither in its file nor its folder.
  assert.equal(chat.nodes.n1.media.images[0].history, undefined)
  assert.ok(!(await has(to.dataRoot, 'media/chat1/old.png')))
})

test('what the device has already is kept, or replaced when asked; its own settings stay unless replaced', async t => {
  const from = await start(t, filled)
  const mine = async root => {
    await put(root, 'cards/card1/card.json', { ...CARD('card1'), name: '这边的雨宿' })
    await put(root, 'cards/card1/mine.png', PNG)
    await put(root, 'settings.json', { replyLength: 300 })
  }
  const keep = await start(t, mine)
  const zip = await from.exported(['cards', 'settings'])
  const seen = (await keep.upload(zip)).body
  assert.equal(seen.kinds.find(kind => kind.key === 'cards').here, 1)
  assert.equal(seen.kinds.find(kind => kind.key === 'settings').here, 1)
  const kept = await keep.imported(zip, ['cards', 'settings'], 'keep')
  assert.equal(kept.report.kept.cards, 1)
  assert.equal((await read(keep.dataRoot, 'cards/card1/card.json')).name, '这边的雨宿')
  assert.equal((await read(keep.dataRoot, 'settings.json')).replyLength, 300)

  const replace = await start(t, mine)
  const replaced = await replace.imported(zip, ['cards', 'settings'], 'replace')
  assert.equal(replaced.report.replaced.cards, 1)
  assert.equal((await read(replace.dataRoot, 'cards/card1/card.json')).name, '雨宿')
  assert.ok(!(await has(replace.dataRoot, 'cards/card1/mine.png')))
  assert.equal((await read(replace.dataRoot, 'settings.json')).replyLength, 777)
})

test('a zip that is no backup, names paths outside its folders or brings broken cards is refused, passed over or reported', async t => {
  const to = await start(t)
  const notZip = await to.upload(Buffer.from('hello'))
  assert.equal(notZip.status, 400)
  const file = path.join(to.dataRoot, 'evil.zip')
  const out = createWriteStream(file)
  const zip = createZipWriter(async buffer => {
    if (!out.write(buffer)) await once(out, 'drain')
  })
  await zip.addBuffer(BACKUP_MANIFEST, Buffer.from(JSON.stringify({ format: 'cicatavern-backup', version: 1, include: ['cards'], items: { cards: [] } })))
  await zip.addBuffer('data/cards/x/../../../evil.txt', Buffer.from('no'))
  await zip.addBuffer('data/cards/ok/card.json', Buffer.from(JSON.stringify({ id: 'ok', name: '好卡', importedAt: '2026-01-01T00:00:00.000Z' })))
  // One card cut off, one that would break the card list: each reported, the rest still in.
  await zip.addBuffer('data/cards/broken/card.json', Buffer.from('{ not json'))
  await zip.addBuffer('data/cards/odd/card.json', Buffer.from(JSON.stringify({ id: 'odd', name: '没有时间' })))
  await zip.finish()
  out.end()
  await once(out, 'finish')
  const { seen, report } = await to.imported(await readFile(file), ['cards'])
  assert.equal(seen.unknown, 1)
  assert.equal(report.added.cards, 1)
  assert.deepEqual(report.failed.map(item => item.what).sort(), ['broken', 'odd'])
  assert.ok(!(await has(path.dirname(to.dataRoot), 'evil.txt')))
  assert.equal((await to.call('/api/cards')).status, 200)
})

test('zip64 throughout reads back, here and in its sizes', async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 'zip64-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const file = path.join(dir, 'z.zip')
  const out = createWriteStream(file)
  const zip = createZipWriter(async buffer => {
    if (!out.write(buffer)) await once(out, 'drain')
  }, { always64: true })
  await zip.addBuffer('a.json', Buffer.from(JSON.stringify({ text: '雨'.repeat(4000) })))
  await zip.addBuffer('b.png', PNG)
  await zip.addBuffer('empty.txt', Buffer.alloc(0))
  await zip.finish()
  out.end()
  await once(out, 'finish')
  const opened = await openZipFile(file)
  assert.deepEqual(opened.entries.map(entry => entry.name), ['a.json', 'b.png', 'empty.txt'])
  assert.equal(JSON.parse((await opened.read(opened.entries[0])).toString('utf8')).text.length, 4000)
  await opened.copyTo(opened.entries[1], path.join(dir, 'b.png'))
  assert.deepEqual(await readFile(path.join(dir, 'b.png')), PNG)
  await opened.copyTo(opened.entries[2], path.join(dir, 'e.txt'))
  assert.equal((await readFile(path.join(dir, 'e.txt'))).length, 0)
  await opened.close()
})

test('3.0.0\'s own data goes and comes back: the frames\' saves, 我的配色 with its picture, 外观库 with its folders, 我的题材包 (the release check on 7dbcef5)', async t => {
  const frameFile = 'a'.repeat(40) + '.json'
  const { createFrameStorage } = await import('../server/frame-storage.mjs')
  const from = await start(t, async root => {
    const frames = createFrameStorage(path.join(root, 'frame-storage'))
    await frames.plugin('p', null, { op: 'grant', expanded: true }, { admin: true })
    await frames.plugin('p', 'chat', { op: 'write', entries: [['k', 'value']] })
    // The chat those rows are of (a plugin's batches come back only for chats that are there: the test below).
    await put(root, 'cards/card1/card.json', CARD('card1'))
    await put(root, 'chats/chat.json', { id: 'chat', cardId: 'card1', title: '第一夜', updatedAt: '2026-11-02T00:00:00.000Z', nodes: { root: { id: 'root', parent: null, role: 'system' } } })
    await put(root, 'frame-storage/' + frameFile, { owner: 'card1', data: { save: '第三关' } })
    await put(root, 'palettes.json', [{ id: 'pal1', name: '旧书店', light: {}, dark: {}, backdrop: 'palette-abc123.png', backdropOpacity: 0.5, createdAt: '2026-12-01T00:00:00.000Z' }])
    await mkdir(path.join(root, 'ui'), { recursive: true })
    await writeFile(path.join(root, 'ui', 'palette-abc123.png'), Buffer.from('png'))
    await put(root, 'themes.json', [{ id: 'th1', name: '落霞', vn: { base: 'ink', box: { fill: '#241a16', ink: '#f7ecdc', frame: { picture: 'theme-abc123def456.png' } } }, stamp: 's', createdAt: '2026-12-01T00:00:00.000Z' }])
    await writeFile(path.join(root, 'ui', 'theme-abc123def456.png'), Buffer.from('png'))
    await put(root, 'looks.json', [{ id: 'look1', name: '借书卡', skin: { css: '' }, decor: {}, previews: [], createdAt: '2026-12-01T00:00:00.000Z' }])
    await mkdir(path.join(root, 'looks', 'look1'), { recursive: true })
    await writeFile(path.join(root, 'looks', 'look1', 'decor-corner.png'), Buffer.from('decor'))
    await put(root, 'genre-packs.json', [{ id: 'gp1', name: '修仙', pack: { energyName: '灵力' } }])
  })
  // A device of its own palettes and looks: the zip's are added beside them, by id.
  const to = await start(t, async root => {
    await put(root, 'palettes.json', [{ id: 'mine', name: '我的', light: {}, dark: {}, backdrop: '', createdAt: '2026-12-02T00:00:00.000Z' }])
  })
  const zip = await from.exported(['cards', 'chats', 'lists', 'settings'])
  const { report } = await to.imported(zip, ['cards', 'chats', 'lists', 'settings'])
  assert.deepEqual(report.failed, [])
  const root = to.dataRoot
  const restored = createFrameStorage(path.join(root, 'frame-storage'))
  assert.deepEqual((await restored.plugin('p', 'chat', { op: 'read' })).entries, [['k', 'value']])
  assert.equal((await restored.plugin('p', 'chat', { op: 'usage' })).expanded, false)
  assert.deepEqual((await read(root, 'frame-storage/' + frameFile)).data, { save: '第三关' })
  assert.deepEqual((await read(root, 'palettes.json')).map(one => one.id).sort(), ['mine', 'pal1'])
  assert.ok(await has(root, 'ui/palette-abc123.png'))
  assert.deepEqual((await read(root, 'themes.json')).map(one => one.id), ['th1'])
  assert.ok(await has(root, 'ui/theme-abc123def456.png'))
  assert.deepEqual((await read(root, 'looks.json')).map(one => one.id), ['look1'])
  assert.ok(await has(root, 'looks/look1/decor-corner.png'))
  assert.deepEqual((await read(root, 'genre-packs.json')).map(one => one.name), ['修仙'])
  assert.deepEqual([report.added.frameStorage, report.added.palettes, report.added.themes, report.added.looks, report.added.genrePacks], [2, 1, 1, 1, 1])
  // Again, keeping what is here: nothing doubled.
  const again = (await to.imported(zip, ['cards', 'chats', 'lists', 'settings'])).report
  assert.deepEqual([again.kept.frameStorage, again.kept.palettes, again.kept.themes, again.kept.looks, again.kept.genrePacks], [2, 1, 1, 1, 1])
  assert.equal((await read(root, 'palettes.json')).length, 2)
})

// The review of b33e044 (2026-12-14): a plugin's batches came back whole, rows of chats that did not come (their card
// on neither side, 对话 not ticked) with them: counted against the plugin's room for good, with no chat to delete to let
// go of them. Only the rows of chats the device has once the import is done are kept.
test('a plugin\'s batches come back only for the chats that are there after the import', async t => {
  const { createFrameStorage } = await import('../server/frame-storage.mjs')
  const rowsOf = async root => (await createFrameStorage(path.join(root, 'frame-storage')).plugin('p', null, { op: 'export' }, { admin: true })).rows
  const CHAT = (id, cardId) => ({ id, cardId, title: id, updatedAt: '2026-11-02T00:00:00.000Z', nodes: { root: { id: 'root', parent: null, role: 'system' } } })
  const from = await start(t, async root => {
    await put(root, 'cards/card1/card.json', CARD('card1'))
    await put(root, 'chats/chat1.json', CHAT('chat1', 'card1'))
    // Its card is on neither side: the chat is left out, and its rows with it.
    await put(root, 'chats/orphan.json', CHAT('orphan', 'nocard'))
    const frames = createFrameStorage(path.join(root, 'frame-storage'))
    // 'ghost': a chat that is not on the first device either. 'local1': one only the second device has. '*': what the
    // plugin keeps across chats (scope: 'plugin'), which goes wherever it does.
    for (const chat of ['chat1', 'orphan', 'ghost', 'local1', '*']) await frames.plugin('p', chat, { op: 'write', entries: [['k', chat]] })
  })
  const zip = await from.exported(['cards', 'chats'])
  // The chats come in the same import as the batches: theirs are kept.
  const fresh = await start(t)
  const first = (await fresh.imported(zip, ['cards', 'chats'])).report
  assert.deepEqual(first.failed, [])
  assert.deepEqual(await rowsOf(fresh.dataRoot), [['chat1', 'k', 'chat1'], ['*', 'k', '*']])
  assert.equal(first.added.frameStorage, 1)
  // 对话 not ticked: only the rows of chats the device has itself.
  const own = await start(t, async root => {
    await put(root, 'cards/card9/card.json', CARD('card9'))
    await put(root, 'chats/local1.json', CHAT('local1', 'card9'))
  })
  assert.deepEqual((await own.imported(zip, ['cards'])).report.failed, [])
  assert.deepEqual(await rowsOf(own.dataRoot), [['local1', 'k', 'local1'], ['*', 'k', '*']])
  // Replacing: the plugin's batches here are replaced by the zip's, again only for chats that are there.
  await createFrameStorage(path.join(own.dataRoot, 'frame-storage')).plugin('p', 'local1', { op: 'write', entries: [['mine', '1']] })
  assert.deepEqual((await own.imported(zip, ['cards', 'chats'], 'replace')).report.failed, [])
  assert.deepEqual((await rowsOf(own.dataRoot)).sort(), [['*', 'k', '*'], ['chat1', 'k', 'chat1'], ['local1', 'k', 'local1']])
})

// 插件文件的最低应用版本 (plans/55 第二节): a plugin's requires.app goes with the backup and comes back with it.
test('a plugin\'s requires.app goes with a backup and comes back', async t => {
  const plugin = { format: 'cicatavern-plugin', version: 1, name: '天气', about: '', requires: { app: '3.1.0' }, scripts: [{ type: 'script', enabled: true, name: '报天气', id: 'a', content: "toastr.info('晴')", info: '', button: { enabled: true, buttons: [] }, data: {} }] }
  const from = await start(t)
  const sent = await from.call('/api/plugins/import', { method: 'POST', body: { filename: 'weather.json', data: Buffer.from(JSON.stringify(plugin)).toString('base64') } })
  assert.equal(sent.status, 200, JSON.stringify(sent.body))
  const to = await start(t)
  const { report } = await to.imported(await from.exported(['presets']), ['presets'])
  assert.deepEqual(report.failed, [])
  const [back] = (await to.call('/api/plugins')).body
  assert.deepEqual(back.requires, { app: '3.1.0' })
  assert.deepEqual((await to.call(`/api/plugins/${back.id}/file`)).body.requires, { app: '3.1.0' })
})

test('a failed multi-chunk extraction cannot close the ZIP handle borrowed by other entries', async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 'zip-shared-reader-'))
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5 }))
  const parts = []
  const out = createZipWriter(async part => parts.push(part))
  await out.addBuffer('large.png', Buffer.alloc(3 * 1024 * 1024 + 17, 7))
  await out.addBuffer('next.txt', Buffer.from('still available'))
  const deflated = Buffer.from('雨落北门。'.repeat(90000))
  await out.addBuffer('long.txt', deflated)
  await out.finish()
  const archive = path.join(dir, 'input.zip')
  const exists = path.join(dir, 'exists.png')
  await writeFile(archive, Buffer.concat(parts))
  await writeFile(exists, 'keep')
  const zip = await openZipFile(archive)
  try {
    await assert.rejects(zip.copyTo(zip.entries[0], exists, { exclusive: true }), { code: 'EEXIST' })
    assert.equal(String(await zip.read(zip.entries[1])), 'still available')
    const [, digest] = await Promise.all([
      zip.copyTo(zip.entries[1], path.join(dir, 'next.txt')),
      zip.hash(zip.entries[2]),
    ])
    assert.equal(digest, createHash('sha256').update(deflated).digest('hex'))
    assert.equal(await readFile(path.join(dir, 'next.txt'), 'utf8'), 'still available')
    assert.equal(await readFile(exists, 'utf8'), 'keep')
  } finally {
    await zip.close()
  }
})

test('the pictures a player sent come back with the chat, whether or not old drawings are taken', async t => {
  const pictures = [{ file: 'u-0123456789abcdef01234567.jpg', w: 8, h: 6, bytes: 5 }]
  const from = await start(t, async root => {
    await put(root, 'cards/k/card.json', CARD('k'))
    await put(root, 'chats/c.json', { id: 'c', cardId: 'k', title: '一', systemPrompt: '', updatedAt: '2026-12-22T00:00:00.000Z', names: { user: '你', char: '白芷' }, nodes: { root: { id: 'root', role: 'assistant', text: '开场', createdAt: '1' }, u: { id: 'u', parent: 'root', role: 'user', text: '看', pictures, createdAt: '2' } } })
    await put(root, `media/c/${pictures[0].file}`, PNG)
  })
  for (const include of [['cards', 'chats'], ['cards', 'chats', 'history']]) {
    const zip = await from.exported(include)
    const to = await start(t)
    await to.imported(zip, include)
    const opened = await to.call('/api/chats/c')
    assert.equal(opened.status, 200, JSON.stringify(opened.body))
    assert.deepEqual(opened.body.path.at(-1).pictures, [{ file: pictures[0].file, w: 8, h: 6 }])
    assert.deepEqual(await readFile(path.join(to.dataRoot, 'media', 'c', pictures[0].file)), PNG)
  }
})

// ─── Keys locked with a passphrase (server/sealed.mjs) ──────────────────

const PASS = '雨夜 便利店-42'
const FAKE_KEYS = ['sk-test-0123456789', 'Bearer abcdef123456', 'fish-test-key-0123456789']
const SEALED = 'data/sealed/keys.json'

/** The zip `data` with its entries as `change(name, buffer)` has them (null: left out). */
async function rewritten(root, data, change) {
  const file = path.join(root, 'rewrite.zip')
  await writeFile(file, data)
  const zip = await openZipFile(file)
  const parts = []
  const out = createZipWriter(async buffer => { parts.push(Buffer.from(buffer)) })
  for (const entry of zip.entries) {
    const buffer = await change(entry.name, await zip.read(entry))
    if (buffer) await out.addBuffer(entry.name, buffer)
  }
  await out.finish()
  await zip.close()
  return Buffer.concat(parts)
}
async function entriesOf(root, data) {
  const files = new Map()
  await rewritten(root, data, (name, buffer) => {
    files.set(name, buffer)
    return buffer
  })
  return files
}

test('a box opens with its passphrase only, whatever spaces and forms a keyboard gave it', async () => {
  const box = await seal({ a: 1 }, ' é雨 ', { providers: ['中转'] })
  assert.deepEqual(await unseal(box, 'e\u0301雨'), { a: 1 })
  assert.deepEqual(box.names, { providers: ['中转'] })
  const code = async (value, passphrase) => (await unseal(value, passphrase).then(() => null, error => error))?.apiCode
  assert.equal(await code(box, '雨'), 'passphrase')
  assert.equal(await code(box, '  '), 'passphrase')
  assert.equal(await code({ ...box, data: box.data.slice(8) }, 'é雨'), 'passphrase')
  assert.equal(await code({ ...box, N: 1 << 30 }, 'é雨'), 'passphrase')
  assert.equal(await code({ ...box, version: 2 }, 'é雨'), 'newer')
  assert.equal(await code(null, 'é雨'), 'broken')
  assert.equal(await code({ format: 'other' }, 'é雨'), 'broken')
})

test('a backup with a passphrase has no key anyone can read, and says nothing an older app would trip over', async t => {
  const from = await start(t, filled)
  const zip = await from.exported(['settings', 'keys'], PASS)
  const file = path.join(from.dataRoot, 'locked.zip')
  await writeFile(file, zip)
  const text = await everything(file)
  for (const key of [...FAKE_KEYS, PASS]) assert.ok(!text.includes(key), key)
  assert.ok(text.includes('X-Title'), 'a header that is no key stays')
  const files = await entriesOf(from.dataRoot, zip)
  assert.ok(files.has(SEALED))
  assert.ok(!files.has('data/voice-keys.json'))
  const manifest = JSON.parse(files.get(BACKUP_MANIFEST))
  assert.deepEqual([manifest.version, manifest.keys, manifest.include.includes('keys'), manifest.include.includes('providers')], [1, false, false, true])

  // Without a passphrase (or with spaces for one) it is as it always was.
  for (const none of [undefined, '', '   ']) {
    const plain = await entriesOf(from.dataRoot, await from.exported(['settings', 'keys'], none))
    assert.deepEqual([...plain.keys()].sort(), [BACKUP_MANIFEST, 'data/providers.json', 'data/settings.json', 'data/voice-keys.json'].sort())
    assert.equal(JSON.parse(plain.get(BACKUP_MANIFEST)).keys, true)
    assert.equal(JSON.parse(plain.get('data/providers.json')).providers[0].apiKey, FAKE_KEYS[0])
  }
  // A passphrase without 密钥 ticked locks nothing.
  assert.ok(!(await entriesOf(from.dataRoot, await from.exported(['settings', 'providers'], PASS))).has(SEALED))
})

test('the right passphrase brings every key; a wrong one changes nothing and the same file can be tried again', async t => {
  const from = await start(t, filled)
  const to = await start(t)
  const zip = await from.exported(['cards', 'keys'], PASS)
  const sent = (await to.upload(zip)).body
  assert.deepEqual(sent.keys, { providers: ['中转'], files: ['voice-keys.json'], locked: true })
  const row = sent.kinds.find(kind => kind.key === 'keys')
  assert.deepEqual([row.count, row.here], [2, 0])
  assert.equal(sent.unknown, 0)

  const ask = passphrase => to.call('/api/backup/import', { method: 'POST', body: { upload: sent.upload, include: ['cards', 'keys'], conflict: 'keep', passphrase } })
  for (const wrong of ['不是这个', '', undefined]) {
    const answer = await ask(wrong)
    assert.deepEqual([answer.status, answer.body.code], [400, 'passphrase'])
  }
  assert.ok(!(await has(to.dataRoot, 'cards/card1/card.json')))
  assert.ok(!(await has(to.dataRoot, 'voice-keys.json')))
  assert.equal((await to.call('/api/backup/import')).body.state, 'idle')

  const started = await ask(`  ${PASS} `)
  assert.equal(started.status, 200, JSON.stringify(started.body))
  const report = await to.ended()
  assert.deepEqual([report.added.providers, report.added.keys, report.failed], [1, 1, []])
  const [relay] = (await read(to.dataRoot, 'providers.json')).providers
  assert.equal(relay.apiKey, FAKE_KEYS[0])
  assert.deepEqual(relay.headers, { Authorization: FAKE_KEYS[1], 'X-Title': 'cica' })
  assert.deepEqual(await read(to.dataRoot, 'voice-keys.json'), { fish: FAKE_KEYS[2] })

  // The passphrase is told nowhere: neither the state asked for, nor the logs.
  const said = JSON.stringify([started.body, (await to.call('/api/backup/import')).body])
  const logs = await Promise.all([from, to].map(async device => {
    const dir = path.join(device.dataRoot, 'logs')
    return (await Promise.all((await readdir(dir).catch(() => [])).map(name => readFile(path.join(dir, name), 'utf8').catch(() => '')))).join('')
  }))
  for (const secret of [PASS, '不是这个', ...FAKE_KEYS]) assert.ok(!said.includes(secret) && !logs.join('').includes(secret), secret)
  assert.ok(!logs[1].includes('口令不对'), 'a passphrase typed wrong is no error of the app')
})

test('the passphrase forgotten: everything but the keys comes in without it, and the keys can follow later', async t => {
  const from = await start(t, filled)
  const zip = await from.exported(['cards', 'chats', 'keys'], PASS)
  const to = await start(t)
  const { report } = await to.imported(zip, ['cards', 'chats', 'providers'])
  assert.deepEqual([report.added.cards, report.added.chats, report.added.providers, report.failed], [1, 1, 1, []])
  assert.equal((await read(to.dataRoot, 'providers.json')).providers[0].apiKey, '')

  // Named otherwise here meanwhile; 保留这边的 fills in the key alone.
  const [mine] = (await read(to.dataRoot, 'providers.json')).providers
  assert.equal((await to.call('/api/providers/relay', { method: 'PUT', body: { ...mine, name: '我的中转' } })).status, 200)
  const again = await to.imported(zip, ['keys'], 'keep', PASS)
  assert.deepEqual([again.report.added.keys, again.report.kept.providers, again.report.failed], [2, 1, []])
  const [filledIn] = (await read(to.dataRoot, 'providers.json')).providers
  assert.deepEqual([filledIn.name, filledIn.apiKey, filledIn.headers], ['我的中转', FAKE_KEYS[0], { 'X-Title': 'cica', Authorization: FAKE_KEYS[1] }])

  // One with a key of its own (typed, or in a header), at another
  // address, or reading its key from the environment stays as it is. A plain backup does the same.
  const plain = await from.exported(['keys'])
  for (const [file, passphrase] of [[zip, PASS], [plain, undefined]]) {
    for (const own of [{ apiKey: 'sk-mine-000000' }, { apiKey: '', baseURL: 'https://other.example.com/v1' }, { apiKey: '', apiKeyEnv: 'MY_KEY' }, { apiKey: '', headers: { Authorization: 'Bearer mine-000000' } }]) {
      const device = await start(t, root => put(root, 'providers.json', { providers: [{ id: 'relay', name: '这边', api: 'openai-completions', baseURL: 'https://relay.example.com/v1', models: ['m1'], ...own }] }))
      const kept = await device.imported(file, ['keys'], 'keep', passphrase)
      const [here] = (await read(device.dataRoot, 'providers.json')).providers
      assert.deepEqual([here.name, here.apiKey, here.headers ?? {}], ['这边', own.apiKey, own.headers ?? {}])
      assert.equal(kept.report.added.keys, 1, 'voice-keys.json alone')
    }
  }
})

test('a guide left behind by an export does not discard the receiving device’s guide, or stop another chat', async t => {
  const from = await start(t, filled)
  await put(from.dataRoot, 'guides/chat1.json', '{')
  const copy = await read(from.dataRoot, 'chats/chat1.json')
  await put(from.dataRoot, 'chats/other.json', { ...copy, id: 'other', title: '另一天' })
  const zip = await from.exported(['chats'])
  const to = await start(t, filled)
  const before = await read(to.dataRoot, 'guides/chat1.json')
  const { seen, report } = await to.imported(zip, ['chats'], 'replace')
  assert.equal(seen.left[0].kind, 'guides')
  assert.deepEqual(report.skipped.map(item => item.reason).sort(), ['missing-guide', 'no-card'])
  assert.equal(report.added.chats, 1)
  assert.deepEqual(await read(to.dataRoot, 'guides/chat1.json'), before)
  assert.equal((await read(to.dataRoot, 'chats/other.json')).title, '另一天')
})

test('without keys: plain and older backups cannot bring their own credentials or displace the local ones', async t => {
  const make = side => ({ id: 'relay', name: side, api: 'openai-completions', baseURL: 'https://relay.example.com/v1', models: ['m1'],
    apiKey: side + '-main', headers: { 'X-Credential': side, 'X-Api-Key': side, 'X-Title': side },
    extraBody: { api_key: side, metadata: { auth: side, mode: side } } })
  const from = await start(t, root => put(root, 'providers.json', { providers: [make('source')] }))
  const plain = await from.exported(['keys'])
  const old = await rewritten(from.dataRoot, plain, (name, bytes) => {
    if (name === BACKUP_MANIFEST) return Buffer.from(json({ ...JSON.parse(bytes), keys: false, include: ['providers'] }))
    if (name !== 'data/providers.json') return bytes
    const file = JSON.parse(bytes)
    file.providers[0].apiKey = ''
    delete file.providers[0].headers['X-Api-Key']
    return Buffer.from(json(file))
  })
  for (const zip of [plain, old]) {
    const fresh = await start(t)
    const { seen } = await fresh.imported(zip, ['providers'])
    assert.ok(seen.kinds.some(k => k.key === 'keys' && k.count === 1))
    const [bare] = (await read(fresh.dataRoot, 'providers.json')).providers
    assert.deepEqual([bare.apiKey, bare.headers, bare.extraBody], ['', { 'X-Title': 'source' }, { metadata: { mode: 'source' } }])
    const to = await start(t, root => put(root, 'providers.json', { providers: [make('local')] }))
    await to.imported(zip, ['providers'], 'replace')
    const [saved] = (await read(to.dataRoot, 'providers.json')).providers
    assert.deepEqual([saved.name, saved.apiKey, saved.headers, saved.extraBody], ['source', 'local-main',
      { 'X-Title': 'source', 'X-Credential': 'local', 'X-Api-Key': 'local' }, { api_key: 'local', metadata: { auth: 'local', mode: 'source' } }])
  }
})

test('replacing from a file read without its keys keeps the keys here, those in the headers too', async t => {
  const from = await start(t, filled)
  const zip = await from.exported(['keys'], PASS)
  const to = await start(t, root => put(root, 'providers.json', { providers: [{ id: 'relay', name: '这边', api: 'openai-completions', baseURL: 'https://relay.example.com/v1', apiKey: 'sk-mine-000000', headers: { 'X-Api-Key': 'mine-header-000' }, models: ['m1'] }] }))
  await to.imported(zip, ['providers'], 'replace')
  const [relay] = (await read(to.dataRoot, 'providers.json')).providers
  assert.deepEqual([relay.name, relay.apiKey, relay.headers], ['中转', 'sk-mine-000000', { 'X-Api-Key': 'mine-header-000', 'X-Title': 'cica' }])
})

test('keys locked by a later app, or cut off: said why, and the rest comes in', async t => {
  const from = await start(t, filled)
  const zip = await from.exported(['cards', 'keys'], PASS)
  const altered = change => rewritten(from.dataRoot, zip, (name, buffer) => (name === SEALED ? change(buffer) : buffer))
  const cases = [
    ['newer', /更新版本加密的/, await altered(buffer => Buffer.from(JSON.stringify({ ...JSON.parse(buffer), version: 2 })))],
    ['broken', /坏了/, await altered(buffer => buffer.subarray(0, 100))],
  ]
  for (const [code, why, file] of cases) {
    const to = await start(t)
    const sent = (await to.upload(file)).body
    assert.equal(sent.keys.locked, true)
    assert.ok(sent.kinds.some(kind => kind.key === 'keys'))
    const refused = await to.call('/api/backup/import', { method: 'POST', body: { upload: sent.upload, include: ['cards', 'keys'], passphrase: PASS } })
    assert.deepEqual([refused.status, refused.body.code], [400, code])
    assert.match(refused.body.error, why)
    const rest = await to.call('/api/backup/import', { method: 'POST', body: { upload: sent.upload, include: ['cards', 'providers'] } })
    assert.equal(rest.status, 200, JSON.stringify(rest.body))
    const report = await to.ended()
    assert.deepEqual([report.added.cards, report.added.providers, report.failed], [1, 1, []])
  }
})

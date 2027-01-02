// 音乐与音效 (web/page-sound.js, web/game-sound.js, web/sound-window.js, server/music.mjs): music without the 游戏规则 or
// the visual novel, tracks for every card kept, backed up and synced, and the page itself playing them: silent till
// asked, on into the visual novel and the next card from where it was, out of the way of a voice and the card's own music.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { switched, cleanSound, tracksFor } from '../web/shared/game/sound.js'
import { browserPath, openPage } from './browser-page.mjs'
import { card, chat, instance, legacyHub, nodes, pairedPair } from './sync-helpers.mjs'

const post = (side, url, body) => side.ok(url, { method: 'POST', body })
/** A quiet tone of `seconds`, as a WAV file. */
function wav(seconds, pitch) {
  const rate = 8000
  const data = Buffer.alloc(rate * seconds)
  for (let i = 0; i < data.length; i++) data[i] = 128 + Math.round(20 * Math.sin((2 * Math.PI * pitch * i) / rate))
  const head = Buffer.alloc(44)
  head.write('RIFF', 0)
  head.writeUInt32LE(36 + data.length, 4)
  head.write('WAVEfmt ', 8)
  head.writeUInt32LE(16, 16)
  head.writeUInt16LE(1, 20)
  head.writeUInt16LE(1, 22)
  head.writeUInt32LE(rate, 24)
  head.writeUInt32LE(rate, 28)
  head.writeUInt16LE(1, 32)
  head.writeUInt16LE(8, 34)
  head.write('data', 36)
  head.writeUInt32LE(data.length, 40)
  return Buffer.concat([head, data])
}
const song = (name, pitch, use = 'story') => ({ name, use, data: `data:audio/wav;base64,${wav(60, pitch).toString('base64')}` })

test('a successful music window retry restores missing player tracks only once', async () => {
  const source = await readFile(new URL('../web/sound-window.js', import.meta.url), 'utf8')
  const load = source.match(/function load\(\) \{[^]*?\n  }/)[0]
  let reads = 0, reloads = 0
  const api = async () => {
    if (!reads++) throw Error('offline')
    return { shared: [{ id: 'song' }] }
  }
  const open = new Function('api', 'hasTracks', 'onTracks', `
    let kept, failed
    const card = { id: 'c' }, dialog = { open: false }, draw = () => {}, t = String.raw
    ${load}
    return load
  `)(api, () => reloads > 0, () => reloads++)
  for (const expected of [0, 1, 1]) {
    open()
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(reloads, expected)
  }
})

test('for each use the card\'s own tracks come before those for every card', () => {
  const tracks = [{ id: 'own', use: 'story' }, { id: 'all', use: 'story', shared: true }, { id: 'fight', use: 'battle', shared: true }, { id: 'tea', use: '茶馆' }]
  const ids = options => tracksFor(tracks, options).map(track => track.id)
  assert.deepEqual(ids({}), ['own'])
  assert.deepEqual(ids({ place: '茶馆' }), ['tea'])
  assert.deepEqual(ids({ fighting: true }), ['fight'])
  assert.deepEqual(tracksFor(tracks.slice(1), {}).map(track => track.id), ['all'])
})

test('a layer\'s switch: on is heard, off keeps its volume', () => {
  const fresh = cleanSound(null)
  assert.deepEqual(switched(fresh, 'music', true), { on: true, off: [], music: 0.6 })
  assert.deepEqual(switched({ ...fresh, music: 0.3, off: ['music'] }, 'music', true), { on: true, off: [] })
  assert.deepEqual(switched({ ...fresh, music: 0.3 }, 'music', false), { off: ['music'] })
})

test('tracks for every card: kept once, used for the story or the fights, read in pieces, gone with the delete', async t => {
  const side = await instance(t)
  await side.put('cards/c1/card.json', card('c1', '掌柜'))
  assert.deepEqual(await side.ok('/api/music'), { shared: [] })
  const track = await post(side, '/api/music', song(' 雨夜 ', 220, '茶馆'))
  assert.deepEqual([track.name, track.use], ['雨夜', 'story'], 'a place is a card\'s')
  assert.match(track.file, /^music-[0-9a-f]{16}\.wav$/)
  assert.equal((await post(side, '/api/music', song('又一遍', 220))).id, track.id, 'the same song is the one that is there')
  assert.deepEqual(await side.ok('/api/cards/c1/music'), { tracks: [], shared: [track] })
  const piece = await fetch(`${side.base}/api/music/shared/${track.file}`, { headers: { range: 'bytes=0-3' } })
  assert.deepEqual([piece.status, piece.headers.get('content-type'), await piece.text()], [206, 'audio/wav', 'RIFF'])
  assert.equal((await fetch(`${side.base}/api/music/shared/avatar-0123456789abcdef.png`)).status, 404)
  assert.equal((await side.ok(`/api/music/${track.id}`, { method: 'PUT', body: { use: 'battle' } })).use, 'battle')
  assert.equal((await side.call('/api/music', { method: 'POST', body: { name: 'x', data: 'data:text/plain;base64,aGk=' } })).status, 400)
  assert.equal((await side.call('/api/music/nope', { method: 'PUT', body: { use: 'story' } })).status, 404)
  // 使用空间 names it.
  assert.ok((await side.ok('/api/storage')).others.find(item => item.part === 'music').bytes >= 480000)
  await side.ok(`/api/music/${track.id}`, { method: 'DELETE' })
  assert.deepEqual([await side.ok('/api/music'), await side.has(`ui/${track.file}`)], [{ shared: [] }, false])
})

test('they go in a backup with the rest of the settings, and come out of it beside what is there', async t => {
  const side = await instance(t)
  const track = await post(side, '/api/music', song('雨夜', 220))
  const made = await post(side, '/api/backup/export', { include: ['settings'] })
  const zip = Buffer.from(await (await fetch(side.base + made.path)).arrayBuffer())
  const other = await instance(t)
  const mine = await post(other, '/api/music', song('山路', 330))
  const sent = await (await fetch(`${other.base}/api/backup/upload`, { method: 'POST', headers: { 'content-type': 'application/zip', 'x-agent-tavern': '1' }, body: zip })).json()
  await post(other, '/api/backup/import', { upload: sent.upload, include: ['settings'], conflict: 'keep' })
  let report
  for (let i = 0; i < 100 && (report = await other.ok('/api/backup/import')).state !== 'done'; i++) await new Promise(done => setTimeout(done, 50))
  assert.deepEqual((await other.ok('/api/music')).shared, [mine, track])
  assert.equal(await other.has(`ui/${track.file}`), true)
})

test('a sync brings them over and takes a deletion along', async t => {
  const { a, b, idOfA } = await pairedPair(t)
  const track = await post(a, '/api/music', song('雨夜', 220))
  const now = () => post(b, `/api/sync/peers/${idOfA}/now`)
  await now()
  assert.deepEqual([(await b.ok('/api/music')).shared, await b.has(`ui/${track.file}`)], [[track], true])
  await b.ok(`/api/music/${track.id}`, { method: 'DELETE' })
  await now()
  assert.deepEqual([(await a.ok('/api/music')).shared, await a.has(`ui/${track.file}`)], [[], false])
})

test('a version that does not know them is offered none, without an error, and takes none away', async t => {
  const a = await instance(t)
  await a.ok('/api/sync/device', { method: 'PUT', body: { name: 'A', serve: true } })
  const hub = await legacyHub(t, a)
  const b = await instance(t)
  await b.ok('/api/sync/device', { method: 'PUT', body: { name: 'B' } })
  const { code } = await a.ok('/api/sync/pairing', { method: 'POST' })
  const { id } = await post(b, '/api/sync/pair', { host: '127.0.0.1', port: hub.port, code })
  const track = await post(b, '/api/music', song('雨夜', 220))
  for (let i = 0; i < 2; i++) {
    const summary = await post(b, `/api/sync/peers/${id}/now`)
    assert.deepEqual(summary.errors ?? [], [])
  }
  assert.deepEqual([(await b.ok('/api/music')).shared, (await a.ok('/api/music')).shared], [[track], []])
})

const at = (place, weather, said) => `时间：傍晚 ｜ 地点：${place} ｜ 天气：${weather}\n\n${said}`

test('on the page: silent till asked; then on through the visual novel and the next card, out of the way of a voice and the card\'s music', { skip: browserPath() ? false : 'no Chrome or Edge here', timeout: 150_000 }, async t => {
  const side = await instance(t)
  await side.app.store.saveSettings({ privacyNotice: 1 })
  await side.put('cards/c1/card.json', card('c1', '掌柜'))
  await side.put('cards/c2/card.json', card('c2', '船家'))
  await side.put('chats/h1.json', chat('h1', 'c1', nodes('你好', at('后院', '雨', '「客官请坐。」她倒了一杯茶。')), { title: '茶馆这段' }))
  await side.put('chats/h2.json', chat('h2', 'c2', nodes('开船', '「坐稳了。」船家撑起篙。'), { title: '渡口这段' }))
  const page = await openPage(side.base, { network: true })
  t.after(() => page.close())
  const json = async expression => JSON.parse(await page.evaluate(`JSON.stringify(${expression})`))
  // The page's player and its volumes, from outside: the one Audio it makes, and the gains of its three layers.
  await page.evaluate(`window.made = []; { const Real = Audio; window.Audio = function (...given) { const one = new Real(...given); made.push(one); return one } }
    window.gains = []; { const real = AudioContext.prototype.createGain; AudioContext.prototype.createGain = function () { const one = real.call(this); gains.push(one); return one } }
    window.playing = () => made.filter(one => !one.paused).map(one => one.src.split('/').pop())
    window.told = name => document.dispatchEvent(new CustomEvent('cicatavern:reading', { detail: { state: name, nodeId: 'a', line: false, left: 0 } })); 0`)
  const openCard = name => page.clickWhen(`[...document.querySelectorAll('#card-list li')].find(li => li.textContent.includes(${JSON.stringify(name)}))`)
  /** A real tap, which is what lets a browser play anything. */
  const tap = async (x = 600, y = 450) => { for (const type of ['mousePressed', 'mouseReleased']) await page.cdp('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 }) }
  const asked = part => page.requests.filter(one => one.url.includes(part)).length

  await openCard('掌柜')
  await page.until("document.querySelector('#transcript')?.textContent.includes('客官请坐')")
  await tap()
  await page.click('#vn-toggle:not([hidden])')
  await page.until("document.querySelector('.stage').classList.contains('vn-on')")
  await tap(600, 200)
  await page.click('#vn-toggle')
  await page.until("!document.querySelector('.stage').classList.contains('vn-on')")
  assert.deepEqual([asked('/game-sound.js'), asked('/music'), asked('/sounds/'), await page.evaluate('made.length + gains.length')], [0, 0, 0, 0], 'who reads in quiet loads none of it, rain in the visual novel or not')

  // 设置 → 配图与声音 → 音乐与音效, a file put in there.
  await page.evaluate(`window.pickWav = ${JSON.stringify(song('雨夜', 220).data)}; { const real = HTMLInputElement.prototype.click; HTMLInputElement.prototype.click = function () { if (this.type !== 'file') return real.call(this); fetch(pickWav).then(res => res.blob()).then(blob => { const data = new DataTransfer(); data.items.add(new File([blob], '雨夜.wav', { type: 'audio/wav' })); this.files = data.files; this.dispatchEvent(new Event('change')) }) } } 0`)
  await page.click('#open-settings')
  await page.clickWhen("[...document.querySelectorAll('#settings-dialog .menu-entry')].find(one => one.textContent.includes('音乐与音效'))")
  await page.until("document.querySelectorAll('.sound-window[open] h3').length === 2")
  const press = (text, n = 0) => page.clickWhen(`[...document.querySelectorAll('.sound-window button')].filter(one => one.textContent === ${JSON.stringify(text)})[${n}]`)
  const line = () => page.evaluate("document.querySelector('.sound-now-line').textContent")
  const turn = label => page.click(`.sound-window input[type=checkbox][aria-label="${label}"]`)
  await press('上传音乐', 1)
  await page.until("document.querySelectorAll('.sound-track').length === 1")
  const [{ file }] = (await side.ok('/api/music')).shared
  assert.match(await line(), /普通聊天里没打开音乐/)
  assert.deepEqual(await json('playing()'), [], 'a plain chat stays quiet till its own switch is on')
  if (process.env.SCREENSHOTS) await (await import('node:fs/promises')).writeFile(`${process.env.SCREENSHOTS}/sound-window.png`, await page.screenshot())
  await turn('普通聊天也放音乐')
  await tap()
  await page.until(`playing().join() === ${JSON.stringify(file)}`)
  assert.equal(await page.until("document.querySelector('.sound-now-line.on')?.textContent"), '正在放：雨夜')
  await page.evaluate("document.querySelector('.sound-window').close(); document.querySelector('#settings-dialog').close(); 0")
  await page.until("document.querySelector('#chat-sound:not([hidden]):not(.unset)')?.title.includes('雨夜')")
  assert.equal(asked('/sounds/'), 0, 'music alone loads no effects')

  // A voice: the music steps back. The card's own music: it stops, and goes on after.
  const music = () => page.evaluate('gains[3].gain.value')
  await page.until('Math.abs(gains[3].gain.value - 0.6) < 0.01')
  await page.evaluate("told('playing'); 0")
  await page.until('Math.abs(gains[3].gain.value - 0.21) < 0.01')
  await page.evaluate("told(''); 0")
  await page.until('gains[3].gain.value > 0.58')
  assert.ok(await music() > 0.5)
  await page.evaluate("import('/compat.js').then(({ cardAudio }) => { window.cardMusic = given => cardAudio({ type: 'bgm', ...given }, 'c1'); cardMusic({ action: 'play', audio: { url: pickWav, title: '卡的' } }) }); 0")
  await page.until('made.length === 2 && !made[1].paused && made[0].paused')
  await page.evaluate("cardMusic({ action: 'pause' }); 0")
  await page.until('made[1].paused && !made[0].paused')

  // Into the visual novel and out, and to the other card: the same song, on from where it was.
  const time = () => page.evaluate('made[0].currentTime')
  const went = await time()
  await page.click('#vn-toggle')
  await page.until("document.querySelector('.stage').classList.contains('vn-on')")
  assert.ok(await page.evaluate("document.querySelector('#chat-sound').hidden"))
  await page.click('#vn-toggle')
  await page.until("!document.querySelector('.stage').classList.contains('vn-on') && !document.querySelector('#chat-sound').hidden")
  await openCard('船家')
  await page.until("document.querySelector('#transcript')?.textContent.includes('坐稳了')")
  assert.deepEqual(await json('playing()'), [file])
  const later = await time()
  assert.ok(later > went && later < 55, `${went} → ${later}`)

  // A track of the card's own for a place, its story's for the rest; back at the other card the common one goes on.
  const own = await post(side, '/api/cards/c1/music', song('茶香', 330, '后院'))
  await openCard('掌柜')
  await page.until(`playing().join() === ${JSON.stringify(own.file)}`)
  await openCard('船家')
  await page.until(`playing().join() === ${JSON.stringify(file)} && made[0].currentTime >= ${later}`)

  // A media key's pause holds, whatever card is opened then, until the player has it go on.
  await page.evaluate('made[0].pause(); 0')
  await openCard('掌柜')
  await page.until("document.querySelector('#transcript')?.textContent.includes('客官请坐')")
  await new Promise(done => setTimeout(done, 600))
  assert.deepEqual(await json('playing()'), [])
  await openCard('船家')
  await page.until("document.querySelector('#transcript')?.textContent.includes('坐稳了')")
  await page.click('#chat-sound:not([hidden])')
  await page.until("!!document.querySelector('.sound-window[open] .sound-track')")
  await press('接着放')
  await page.until(`playing().join() === ${JSON.stringify(file)}`)
  await page.evaluate("document.querySelector('.sound-window').close(); 0")

  // 直连对话 has no card: those for every card play there too.
  await openCard('直连对话')
  await page.until("document.querySelector('#card-list li.active')?.textContent.includes('直连对话')")
  await page.until(`playing().join() === ${JSON.stringify(file)}`)
  await openCard('船家')
  await page.until("document.querySelector('#transcript')?.textContent.includes('坐稳了')")

  // A phone put away: still, and on again when it is back. A computer's window behind another plays on.
  const away = hidden => page.evaluate(`Object.defineProperty(document, 'hidden', { configurable: true, get: () => ${hidden} }); document.dispatchEvent(new Event('visibilitychange')); 0`)
  await away(true)
  assert.deepEqual(await json('playing()'), [file])
  await away(false)
  const edition = await page.evaluate('document.documentElement.dataset.edition')
  await page.evaluate("document.documentElement.dataset.edition = 'android'; 0")
  await away(true)
  await page.until('playing().length === 0')
  await away(false)
  await page.until('playing().length === 1')
  await page.evaluate(`document.documentElement.dataset.edition = ${JSON.stringify(edition)}; 0`)

  // The page opened anew: the tap that opens the chat is enough.
  await page.cdp('Page.reload')
  await page.until("document.readyState === 'complete' && !window.made && !!document.querySelector('#card-list li')")
  const box = JSON.parse(await page.until("(() => { const li = [...document.querySelectorAll('#card-list li')].find(one => one.textContent.includes('船家')); const b = li?.getBoundingClientRect(); return b?.width ? JSON.stringify([b.x + b.width / 2, b.y + b.height / 2]) : '' })()"))
  await tap(...box)
  await page.until("document.querySelector('#chat-sound:not([hidden]):not(.unset)')?.title.includes('雨夜')")
  await page.evaluate(`window.playing = () => (document.querySelector('#chat-sound:not([hidden]):not(.unset)') ? ['on'] : []); 0`)

  // From the top bar's button: 暂停, and on again; a media key's pause holds too, a reply more or a place later.
  await page.click('#chat-sound')
  await page.until("!!document.querySelector('.sound-window[open] .sound-track')")
  await press('暂停')
  await page.until('playing().length === 0')
  assert.equal(await line(), '「雨夜」停着。')
  await press('接着放')
  await page.until('playing().length === 1')
  await turn('普通聊天也放音乐')
  await page.until("playing().length === 0 && document.querySelector('#chat-sound').hidden")
})

test('on the page: a card without the rules has its rain in the visual novel once asked for; the menu says what needs the rules', { skip: browserPath() ? false : 'no Chrome or Edge here', timeout: 120_000 }, async t => {
  const side = await instance(t)
  await side.app.store.saveSettings({ privacyNotice: 1 })
  await side.put('cards/c1/card.json', card('c1', '掌柜'))
  await side.put('chats/h1.json', chat('h1', 'c1', nodes('你好', at('后院', '大雨', '「客官请坐。」她倒了一杯茶。')), { title: '茶馆这段' }))
  const page = await openPage(side.base, { network: true })
  t.after(() => page.close())
  const asked = part => page.requests.filter(one => one.url.includes(part)).length
  await page.clickWhen("[...document.querySelectorAll('#card-list li')].find(li => li.textContent.includes('掌柜'))")
  await page.click('#vn-toggle:not([hidden])')
  await page.until("document.querySelector('.stage').classList.contains('vn-on')")
  await page.clickWhen("[...document.querySelectorAll('.vn-btn')].find(one => one.textContent === '声音')")
  const tick = name => `document.querySelector('.vn-sound input[type=checkbox][aria-label="${name}"]')`
  await page.until(`${tick('音乐')} && !${tick('音乐')}.disabled`)
  assert.deepEqual(JSON.parse(await page.evaluate(`JSON.stringify(['音乐', '音效', '环境音'].map(name => { const one = document.querySelector('.vn-sound input[type=checkbox][aria-label="' + name + '"]'); return [one.checked, one.disabled] }))`)), [[false, false], [false, true], [false, false]])
  for (const type of ['mousePressed', 'mouseReleased']) await page.cdp('Input.dispatchMouseEvent', { type, x: 600, y: 120, button: 'left', clickCount: 1 })
  assert.equal(asked('/sounds/'), 0)
  if (!(await page.evaluate(`Boolean(${tick('环境音')})`))) await page.clickWhen("[...document.querySelectorAll('.vn-btn')].find(one => one.textContent === '声音')")
  await page.until(`${tick('环境音')} && !${tick('环境音')}.disabled`)
  await page.evaluate(`${tick('环境音')}.click(); 0`)
  for (let i = 0; i < 100 && !asked('/sounds/amb-rain'); i++) await new Promise(done => setTimeout(done, 100))
  assert.ok(asked('/sounds/') > 0, 'the rain is loaded once it is wanted')
  assert.deepEqual(JSON.parse(await page.evaluate("localStorage.getItem('cicatavern.sound')")).plainAmbience, true)
})

test('on the page: with the rules on the rain and the effects are there as ever; the player goes back to where a track was, starts a fight\'s anew and passes over a file that is gone', { skip: browserPath() ? false : 'no Chrome or Edge here', timeout: 120_000 }, async t => {
  const side = await instance(t)
  await side.app.store.saveSettings({ privacyNotice: 1 })
  await side.put('cards/c1/card.json', card('c1', '掌柜'))
  await side.ok('/api/cards/c1/game', { method: 'PUT', body: { level: 'light' } })
  await side.put('chats/h1.json', chat('h1', 'c1', nodes('你好', at('后院', '大雨', '「客官请坐。」她倒了一杯茶。')), { title: '茶馆这段' }))
  const page = await openPage(side.base, { network: true })
  t.after(() => page.close())
  const asked = part => page.requests.filter(one => one.url.includes(part)).length
  await page.clickWhen("[...document.querySelectorAll('#card-list li')].find(li => li.textContent.includes('掌柜'))")
  await page.click('#vn-toggle:not([hidden])')
  await page.until("document.querySelector('.stage').classList.contains('vn-on')")
  for (const type of ['mousePressed', 'mouseReleased']) await page.cdp('Input.dispatchMouseEvent', { type, x: 600, y: 120, button: 'left', clickCount: 1 })
  for (let i = 0; i < 100 && !(asked('/sounds/amb-rain') && asked('/sounds/index.json')); i++) await new Promise(done => setTimeout(done, 100))
  assert.ok(asked('/sounds/amb-rain') > 0)

  // The player by itself, its tracks from the page's own memory.
  await page.evaluate(`import('/game-sound.js').then(({ createSound }) => {
    const url = pitch => { const bytes = Uint8Array.from(atob(${JSON.stringify(song('x', 220).data.split(',')[1])}), c => c.charCodeAt(0)); bytes[50] = pitch; return URL.createObjectURL(new Blob([bytes], { type: 'audio/wav' })) }
    window.sound = createSound()
    sound.setPrefs({ on: true, off: [], music: 0.5, musicMode: 'all' })
    sound.setTracks([{ id: 'a', name: 'a', use: 'story', url: url(1) }, { id: 'gone', name: 'gone', use: 'story', url: '/api/music/c1/no.wav' }, { id: 'b', name: 'b', use: 'story', url: url(2) }, { id: 'f', name: 'f', use: 'battle', url: url(3) }, { id: 'p', name: 'p', use: '后院', url: url(4) }])
    window.at = () => { const { track, at, paused } = sound.state(); return JSON.stringify([track, paused, Math.round(at * 10) / 10]) }
  }); 0`)
  const state = async () => JSON.parse(await page.evaluate('at()'))
  const until = (track, least = 0) => page.until(`(([id, paused, time]) => id === ${JSON.stringify(track)} && !paused && time >= ${least})(JSON.parse(at()))`)
  await page.until('window.sound')
  assert.deepEqual((await state())[0], null)
  await page.evaluate("sound.setStage('', ''); 0")
  await until('a', 1)
  await page.evaluate('sound.setFighting(true); 0')
  await until('f', 0.6)
  await page.evaluate('sound.setFighting(false); 0')
  await until('a', 1)
  await page.evaluate("sound.setStage('', '后院'); 0")
  await until('p')
  await page.evaluate('sound.setFighting(true); 0')
  await until('f')
  assert.ok((await state())[2] < 0.5, 'a fight\'s music from its beginning')
  await page.evaluate("sound.setFighting(false); sound.setStage('', ''); 0")
  await until('a', 1)
  // The next one's file is not there: the one after it.
  await page.evaluate('sound.skip(); 0')
  await until('b')
  // Out of the visual novel, and in again.
  const left = (await state())[2]
  await page.evaluate('sound.leaveStage(); 0')
  await page.until('JSON.parse(at())[1]')
  await page.evaluate("sound.setStage('', ''); 0")
  await until('b', left)
  // None of them can be played: it gives up, and does not go round for ever.
  await page.evaluate("sound.setTracks([1, 2, 3].map(id => ({ id: 'x' + id, name: 'x', use: 'story', url: '/api/music/c1/no' + id + '.wav' }))); 0")
  await new Promise(done => setTimeout(done, 1500))
  assert.ok(asked('/api/music/c1/no1.wav') <= 2 && asked('/api/music/c1/no3.wav') <= 2)
})

// 配图与朗读's 保存 (PUT /api/media/settings with `partial`): one setting written wrong is said and left as it was, and
// the rest is saved. Before, a user name the browser had put in 配图's address box, out of sight, kept 朗读's settings
// from being saved (2026-12-16). And the window: it goes to the wrong one, says why under it, and takes it once right.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { normalizeProvider } from '../server/providers.mjs'
import { plainAddress, plainText, speaksByName } from '../web/shared/voice-models.js'
import { browserPath, openPage } from './browser-page.mjs'

async function tavern(t) {
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'media-partial-'))
  const app = createApp({ dataRoot, proxy: 'off', edition: 'release' })
  const listening = await app.listen({ port: 0 })
  t.after(async () => {
    listening.close()
    await rm(dataRoot, { recursive: true, force: true, maxRetries: 5 })
  })
  const root = `http://127.0.0.1:${listening.address().port}`
  await app.store.saveSettings({ privacyNotice: 1 })
  await app.store.saveProviders([normalizeProvider({ id: 'ali', name: '通义千问', api: 'openai-completions', baseURL: 'https://dashscope.aliyuncs.com/compatible-mode/v1', apiKey: 'sk-ali-00000000', models: ['qwen-plus'] })])
  const put = async body => {
    const res = await fetch(`${root}/api/media/settings`, { method: 'PUT', headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: JSON.stringify(body) })
    return { status: res.status, body: await res.json() }
  }
  return { root, app, put }
}

test('what is pasted is put right where its meaning is plain', () => {
  assert.equal(plainText('\u200b“ＭＯＳＳ－TTS”\ufeff '), 'MOSS-TTS')
  assert.equal(plainAddress('api.mosi.cn/v1'), 'https://api.mosi.cn/v1')
  assert.equal(plainAddress('127.0.0.1:8188'), 'http://127.0.0.1:8188')
  assert.equal(plainAddress('localhost:9000/x'), 'http://localhost:9000/x')
  assert.equal(plainAddress('https://a.example/v1'), 'https://a.example/v1')
  for (const name of ['admin', '小明', 'me@example.com']) assert.equal(plainAddress(name), name, 'a user name is no address')
  assert.deepEqual(['qwen3-tts-flash', 'speech-2.8-hd', 'FunAudioLLM/CosyVoice2-0.5B', 'qwen3-tts-flash-realtime', 'whisper-1', 'gpt-5'].map(speaksByName), [true, true, true, false, false, false])
})

test('one setting written wrong is said and left as it was, the rest is saved', async t => {
  const { put } = await tavern(t)
  await put({ imageUrl: 'https://old.example/v1', ttsModel: 'tts-1' })
  // Without `partial`, as before: nothing is saved.
  assert.equal((await put({ imageUrl: 'admin', ttsModel: 'tts-1-hd' })).status, 400)
  const { status, body } = await put({ partial: true, imageUrl: 'admin', imageKey: 'sk-image-00000', ttsModel: 'tts-1-hd', naiToken: 'short', minimaxKey: 'mm-key-000000', fishKey: '1', ttsVoices: 'coral 温柔\n坏<id>\nnova' })
  assert.equal(status, 200)
  assert.deepEqual(body.refused.map(item => item.field).sort(), ['fishKey', 'imageUrl', 'naiToken', 'ttsVoices'])
  assert.match(body.refused.find(item => item.field === 'imageUrl').error, /生图接口地址/)
  assert.equal(body.media.imageUrl, 'https://old.example/v1')
  assert.equal(body.imageKey?.hasKey ?? false, false, "a key typed for an address not taken is not kept for the one before it")
  assert.equal(body.media.ttsModel, 'tts-1-hd')
  assert.deepEqual(body.media.ttsVoices.map(voice => voice.id), ['coral', 'nova'])
  assert.deepEqual([body.voiceKeys.minimax.hasKey, body.voiceKeys.fish.hasKey, body.novelai.hasToken], [true, false, false])
  assert.equal((await put({ partial: true, ttsModel: 'tts-1' })).body.refused, undefined)
})

for (const [label, size] of [['a computer', { width: 1200, height: 900 }], ['a phone', { width: 390, height: 844 }]]) {
  test(`the settings window on ${label}: a box out of sight stops nothing, a wrong one is shown and the rest saved (in a browser)`, { skip: !browserPath() && 'no Chrome or Edge here', timeout: 180000 }, async t => {
    const { root, app } = await tavern(t)
    const page = await openPage(`${root}/?mute`, size)
    t.after(() => page.close())
    const saved = async () => (await app.store.getSettings()).media
    const type = (name, value) => page.evaluate(`(() => { const box = document.getElementById('media-form').elements[${JSON.stringify(name)}]; box.value = ${JSON.stringify(value)}; box.dispatchEvent(new Event('input', { bubbles: true })) })()`)
    const press = () => page.clickWhen(`document.querySelector('#media-form .menu-foot .btn.primary')`)
    await page.evaluate(`document.getElementById('open-settings').click()`)
    // Pressed again while its window is not there yet: the settings may be drawn anew under the first press.
    for (let tries = 0; tries < 10; tries++) {
      await page.clickWhen(`[...document.querySelectorAll('dialog[open] button')].find(b => b.textContent.trim().startsWith('朗读'))`)
      if (await page.until(`document.getElementById('media-dialog').open && Boolean(document.getElementById('media-form').elements.mossModel)`, 4000).catch(() => false)) break
    }
    // No key's box is one a browser fills in by itself.
    assert.deepEqual(await page.evaluate(`[...new Set([...document.querySelectorAll('#media-form input[type=password]')].map(box => box.autocomplete))]`), ['new-password'])
    // What a browser fills in as the window opens, in boxes the player has not been in: taken out, no change of theirs.
    const filled = await page.evaluate(`(() => {
      const boxes = document.getElementById('media-form').elements
      const fill = (box, value) => { const own = box.matches.bind(box); box.matches = state => /autofill/.test(state) || own(state); box.value = value; for (const type of ['input', 'change']) box.dispatchEvent(new Event(type, { bubbles: true })) }
      fill(boxes.imageUrl, 'admin')
      fill(boxes.naiToken, 'a-saved-password-0001')
      fill(boxes.fishKey, 'a-saved-password-0001')
      return [boxes.imageUrl.value, boxes.naiToken.value, boxes.fishKey.value, document.querySelector('#media-form .menu-dirty').hidden]
    })()`)
    assert.deepEqual(filled, ['', '', '', true])
    await page.evaluate(`(() => { for (const name of ['imageUrl', 'naiToken', 'fishKey']) delete document.getElementById('media-form').elements[name].matches })()`)
    assert.equal((await (await fetch(`${root}/api/media/settings`)).json()).voiceKeys.fish.hasKey, false, 'and no key saved by leaving its box')
    // As the user had it: a user name in 配图's address box, put away, and a model typed that no list has.
    await type('imageUrl', 'admin')
    await type('mossModel', 'MOSS-TTS-3.0-Pro')
    await type('qwenTtsProvider', 'ali')
    await press()
    await page.until(`document.getElementById('toast').textContent.includes('已保存')`)
    const first = await saved()
    assert.deepEqual([first.mossModel, first.qwenTtsProvider, first.imageUrl ?? ''], ['moss-tts-3.0-pro', 'ali', ''])
    // A source was set up: the window is drawn again, and 默认对白音色 may be asked about over it.
    await page.evaluate(`new Promise(resolve => setTimeout(resolve, 1500))`)
    await page.evaluate(`for (const box of document.querySelectorAll('dialog[open]')) if (box.id !== 'media-dialog' && document.getElementById('media-dialog').compareDocumentPosition(box) & Node.DOCUMENT_POSITION_FOLLOWING) box.close()`)
    await page.until(`document.getElementById('media-form').elements.mossModel?.value === 'moss-tts-3.0-pro'`)
    // One in sight written wrong: the rest is saved, and the window goes to it.
    await type('ttsModel', 'MOSS 朗读')
    await type('minimaxModel', 'speech-02-turbo')
    await press()
    await page.until(`document.querySelector('#media-form .field-error')`)
    const told = await page.evaluate(`(() => { const box = document.getElementById('media-form').elements.ttsModel; const r = box.getBoundingClientRect(); return { toast: document.getElementById('toast').textContent, note: box.closest('label').querySelector('.field-error').textContent, marked: box.getAttribute('aria-invalid'), typed: box.value, seen: r.height > 0 && r.top >= 0 && r.bottom <= innerHeight, unsaved: !document.querySelector('#media-form .menu-dirty').hidden } })()`)
    assert.match(told.toast, /其他设置都存好了/)
    assert.match(told.note, /朗读模型名不对/)
    assert.deepEqual([told.marked, told.typed, told.seen, told.unsaved], ['true', 'MOSS 朗读', true, true])
    assert.equal((await saved()).minimaxModel, 'speech-02-turbo')
    if (process.env.SHOTS) await (await import('node:fs/promises')).writeFile(path.join(process.env.SHOTS, `partial-${size.width}.png`), await page.screenshot())
    const model = '熊猫-ais-1-gemini-3.8-flash-tts'
    await type('ttsModel', model)
    await type('ttsVoices', 'coral 温柔')
    assert.equal(await page.evaluate(`document.querySelectorAll('#media-form .field-error, #media-form [aria-invalid]').length`), 0)
    await press()
    await page.until(`document.querySelector('#media-form .menu-dirty').hidden`)
    assert.equal((await saved()).ttsModel, model)
    assert.deepEqual((await saved()).ttsVoices, [{ id: 'coral', name: '温柔' }])
  })
}

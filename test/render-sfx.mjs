// 音效试听：在真浏览器里用页面自己的配方和混音（game-sound.js、shared/game/sfx.js）离线渲染一场战斗的音效串，存成 mp3。
//   node test/render-sfx.mjs [http://127.0.0.1:8921] [out.mp3] [--synth]
// --synth：同一串用原来的合成音再渲染一遍，好对比。要一个开着的实例（随便哪个端口），不碰它的数据。
import { writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const args = process.argv.slice(2)
const synth = args.includes('--synth')
const [base = 'http://127.0.0.1:8921', out = path.join(os.tmpdir(), synth ? 'sfx-demo-synth.mp3' : 'sfx-demo.mp3')] = args.filter(arg => !arg.startsWith('--'))

// 一场战斗：何时、什么声音。
export const SCRIPT = [
  [0.2, 'tap'], [0.6, 'dice'],
  [2.0, 'hit'], [3.0, 'hurt'], [3.9, 'hit'], [4.7, 'crit'],
  [6.0, 'charge'], [7.6, 'guard'], [8.3, 'hurtCrit'], [9.3, 'block'],
  [10.2, 'skill'], [10.6, 'crit'], [11.8, 'dodge'], [12.5, 'potion'], [13.0, 'heal'],
  [14.0, 'buff'], [14.9, 'debuff'], [15.7, 'poison'],
  [16.8, 'hold'], [17.6, 'qteTick'], [17.8, 'qteTick'], [18.0, 'qteTick'], [18.2, 'qteTick'], [18.4, 'qteTick'], [18.7, 'qteFail'],
  [19.6, 'hold'], [20.4, 'qteTick'], [20.6, 'qteTick'], [20.8, 'qteTick'], [21.0, 'qteTick'], [21.3, 'qteGood'], [21.6, 'free'],
  [22.8, 'holding'], [23.5, 'qtePerfect'], [24.3, 'holding'], [25.0, 'qteGood'], [25.8, 'subdue'],
  [27.0, 'hit'], [27.6, 'hit'], [28.2, 'crit'], [29.0, 'down'], [30.0, 'win'],
  [33.5, 'hurtCrit'], [34.3, 'fall'], [37.0, 'lose'],
]
const SECONDS = 41

// playwright-core installed somewhere: PW_CORE names its index.mjs, otherwise the package as Node finds it.
const PW = process.env.PW_CORE
const { windowsTestShell } = await import('./browser-page.mjs')
const CHROME = windowsTestShell() || (process.env.PW_CHROME ?? path.join(os.homedir(), 'AppData/Local/ms-playwright/chromium-1217/chrome-win64/chrome.exe'))
const { chromium } = await import(PW ? pathToFileURL(PW).href : 'playwright-core')
const browser = await chromium.launch({ executablePath: CHROME })
const page = await browser.newPage()
await page.goto(base + '/sounds/index.json')
const wav = await page.evaluate(async ({ script, seconds, synth }) => {
  const { RECIPES, SYNTH_FALLBACK, cleanIndex, layersFor } = await import('/shared/game/sfx.js')
  const sound = await import('/game-sound.js')
  const rate = 44100
  const ctx = new OfflineAudioContext(2, rate * seconds, rate)
  const have = cleanIndex(await (await fetch('/sounds/index.json')).json())
  const buffers = new Map()
  for (const file of new Set(Object.values(have).flat())) buffers.set(file, await ctx.decodeAudioData(await (await fetch('/sounds/' + file)).arrayBuffer()))
  const master = ctx.createGain()
  master.gain.value = 0.7
  master.connect(ctx.destination)
  const bus = sound.effectsBus(ctx, master)
  const last = {}
  for (const [at, name] of script) {
    const parts = synth ? [] : layersFor(name, have, last)
    if (parts.length) sound.playLayers(ctx, bus, at, parts, buffers)
    else sound.EFFECTS[SYNTH_FALLBACK[name] ?? name]?.(ctx, bus, at)
  }
  const rendered = await ctx.startRendering()
  // 16-bit WAV, as base64.
  const frames = rendered.length
  const data = new DataView(new ArrayBuffer(44 + frames * 4))
  const text = (at, s) => [...s].forEach((c, i) => data.setUint8(at + i, c.charCodeAt(0)))
  text(0, 'RIFF'); data.setUint32(4, 36 + frames * 4, true); text(8, 'WAVEfmt '); data.setUint32(16, 16, true); data.setUint16(20, 1, true); data.setUint16(22, 2, true)
  data.setUint32(24, rate, true); data.setUint32(28, rate * 4, true); data.setUint16(32, 4, true); data.setUint16(34, 16, true); text(36, 'data'); data.setUint32(40, frames * 4, true)
  const l = rendered.getChannelData(0); const r = rendered.getChannelData(1)
  let peak = 0
  for (let i = 0; i < frames; i++) {
    peak = Math.max(peak, Math.abs(l[i]), Math.abs(r[i]))
    data.setInt16(44 + i * 4, Math.max(-1, Math.min(1, l[i])) * 32767, true)
    data.setInt16(46 + i * 4, Math.max(-1, Math.min(1, r[i])) * 32767, true)
  }
  let bin = ''
  const bytes = new Uint8Array(data.buffer)
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return { b64: btoa(bin), peak, missing: Object.keys(RECIPES).filter(name => !layersFor(name, have, {}).length) }
}, { script: SCRIPT, seconds: SECONDS, synth })
await browser.close()
const tmp = out.replace(/\.mp3$/, '.wav')
writeFileSync(tmp, Buffer.from(wav.b64, 'base64'))
execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', tmp, '-c:a', 'libmp3lame', '-q:a', '2', out])
console.log(`${out}（峰值 ${wav.peak.toFixed(2)}）${wav.missing.length ? `；没有素材：${wav.missing.join('、')}` : ''}`)

// A real browser for the tests that need one (a page drawn, a frame run): Chrome or Edge on this machine, driven over
// its debugging socket. CHROME_PATH says where it is, else the usual places; a test skips itself where there is none.
// In Chinese whatever the machine's language (GitHub's builders are English): the tests read the page's Chinese words.
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

// 更新了什么 (web/whatsnew.js) seen, in the app's own page only (a sandboxed frame may not touch storage).
const SEEN = `try { if (window === window.top && !localStorage.getItem('cicatavern.seenVersion')) localStorage.setItem('cicatavern.seenVersion', JSON.stringify('999.0.0')) } catch {}`

// Full Chrome/Edge with a new Windows profile can probe the local account on
// every start. A machine that opts into the standalone test shell must never
// silently fall back to a desktop browser if that installation is incomplete.
export function windowsTestShell() {
  if (process.platform !== 'win32' || !process.env.LOCALAPPDATA) return ''
  const base = path.join(process.env.LOCALAPPDATA, 'ChromeForTesting')
  const shell = path.join(base, 'chrome-headless-shell-win64', 'chrome-headless-shell.exe')
  if (existsSync(shell)) return shell
  if (existsSync(path.join(base, 'headless-shell.required.json'))) {
    throw new Error('Missing Chrome Headless Shell for Windows tests: ' + shell)
  }
  return ''
}

export function browserPath() {
  const shell = windowsTestShell()
  if (shell) return shell
  const env = process.env
  const places = [
    env.CHROME_PATH,
    env.PROGRAMFILES && path.join(env.PROGRAMFILES, 'Google/Chrome/Application/chrome.exe'),
    env['PROGRAMFILES(X86)'] && path.join(env['PROGRAMFILES(X86)'], 'Google/Chrome/Application/chrome.exe'),
    env.LOCALAPPDATA && path.join(env.LOCALAPPDATA, 'Google/Chrome/Application/chrome.exe'),
    env['PROGRAMFILES(X86)'] && path.join(env['PROGRAMFILES(X86)'], 'Microsoft/Edge/Application/msedge.exe'),
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ]
  return places.find(place => place && existsSync(place)) ?? ''
}

/**
 * A page of the browser to ask things of: { evaluate(expression), until, clickWhen, click, once, screenshot, media, cdp, close(), requests };
 * `gpu`: for a page that draws with WebGL, which Chrome on a Mac has none of without its graphics card.
 * `oneProcess`: for a script put into every new document that is to reach a card's frame too: the whole Chrome (a Mac's
 * tests) has a sandboxed frame in a process of its own, where it does not come.
 * `width`/`height`: the window (a phone's, say). `network`: every request the page makes, from its first, kept in
 * `requests` ({ url, type }). `whatsNew`: let the app show this version's 更新了什么 at start; off, it counts as seen
 * before the page's first script runs (shown a moment after the start, it covered what a test opened and took its
 * clicks: the release check's full runs failed now and then).
 *
 * The waits, each for what it waits on and never for a set time (GitHub's builders are slow, and a window may draw
 * itself again at any moment):
 * - `until(expression, ms)`: its value once truthy; thrown after `ms` (45 s).
 * - `clickWhen(expression)`: the element the expression finds, clicked in the same go as it is found (between a look
 *   and a click the window may draw itself anew, and the click go to an element no longer there).
 * - `click(selector)`: clickWhen(document.querySelector(selector)).
 * - `once(condition, read)`: `read` (an expression, its value as JSON) in the same go as `condition` holds (drawn again
 *   in between, what was waited for is empty for a moment).
 */
export async function openPage(url, { width = 1200, height = 900, network = false, whatsNew = false, gpu = false, oneProcess = false } = {}) {
  // The profile is a folder of the same name inside a new one each time: on Windows Chrome registers its profile's last
  // folder name in a table all programs share and never takes it out. With a new name each start, tests had filled it by
  // 2026-12-26 (15,595 of its 16,384 places), and Windows' own permission window crashed.
  const folder = await mkdtemp(path.join(tmpdir(), 'browser-page-'))
  const profile = path.join(folder, 'browser-page')
  // What Chrome puts in the temporary folder goes with it too: killed, it left the installer of its default apps there
  // each time (24,000 files, 6 GB, by 2026-12-26), which --disable-default-apps keeps it from fetching at all. Windows'
  // names only: TMPDIR this deep makes the path of Chrome's socket too long for a Mac.
  const temp = path.join(folder, 'temp')
  await mkdir(temp)
  // Downloads go to the profile's own folder from the browser's first moment: set over the debugging socket only, one
  // begun before that took hold, or cut off by the browser killed mid-way, was left in the user's 下载 as a <GUID>.tmp.
  const downloads = path.join(profile, 'downloads')
  await mkdir(path.join(profile, 'Default'), { recursive: true })
  await mkdir(downloads, { recursive: true })
  await writeFile(path.join(profile, 'Default', 'Preferences'), JSON.stringify({ download: { default_directory: downloads, prompt_for_download: false }, savefile: { default_directory: downloads } }))
  // MacAppCodeSignClone off: on a Mac each start of Chrome makes a copy of the whole app in the temporary folder, and
  // one that is killed leaves it there (4,366 of them, 7 GB, on the build Mac by 2026-12-22).
  const child = spawn(browserPath(), ['--headless=new', `--disable-features=MacAppCodeSignClone${oneProcess ? ',IsolateSandboxedIframes' : ''}`, '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--disable-default-apps', '--no-default-browser-check', ...(gpu && process.platform === 'darwin' ? [] : ['--disable-gpu']), '--mute-audio', '--lang=zh-CN', '--accept-lang=zh-CN', `--window-size=${width},${height}`, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'], env: { ...process.env, TEMP: temp, TMP: temp } })
  // Once only: a page closed by its test and again by t.after waited for an exit that had come already (killed, the
  // child's exitCode stays null: signalCode says it), so the test hung until its timeout.
  let closing = null
  const close = () => (closing ??= (async () => {
    const gone = new Promise(resolve => (child.exitCode !== null || child.signalCode !== null ? resolve() : child.once('exit', resolve)))
    child.kill()
    await gone
    await rm(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {})
  })())
  try {
    const endpoint = await new Promise((resolve, reject) => {
      let text = ''
      const timer = setTimeout(() => reject(new Error('the browser did not say where to reach it')), 30000)
      child.stderr.on('data', chunk => {
        text += chunk
        const found = /DevTools listening on (ws:\/\/\S+)/.exec(text)
        if (found) {
          clearTimeout(timer)
          resolve(found[1])
        }
      })
      child.once('exit', () => reject(new Error('the browser closed before it could be reached')))
    })
    const socket = new WebSocket(endpoint)
    await new Promise((resolve, reject) => {
      socket.addEventListener('open', resolve, { once: true })
      socket.addEventListener('error', () => reject(new Error('no connection to the browser')), { once: true })
    })
    let last = 0
    const waiting = new Map()
    const requests = []
    socket.addEventListener('message', event => {
      const message = JSON.parse(event.data)
      if (message.method === 'Network.requestWillBeSent') requests.push({ url: message.params.request.url, type: message.params.type })
      const asked = waiting.get(message.id)
      if (!asked) return
      waiting.delete(message.id)
      if (message.error) asked.reject(new Error(message.error.message))
      else asked.resolve(message.result)
    })
    const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
      last += 1
      waiting.set(last, { resolve, reject })
      socket.send(JSON.stringify({ id: last, method, params, ...(sessionId ? { sessionId } : {}) }))
    })
    // The page opens blank and goes to `url` once all is set: its requests listened to, 更新了什么 seen.
    const { targetId } = await send('Target.createTarget', { url: 'about:blank' })
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true })
    // With motion whatever the machine's setting (GitHub's Windows has animations off: what a test sees drawn in or lit
    // for a moment was over at once), and what a page downloads into this browser's own folder, gone with it.
    const MOVING = { name: 'prefers-reduced-motion', value: 'no-preference' }
    await send('Emulation.setEmulatedMedia', { features: [MOVING] }, sessionId)
    await send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: downloads })
    if (network) await send('Network.enable', {}, sessionId)
    await send('Page.enable', {}, sessionId)
    if (!whatsNew) {
      await send('Page.addScriptToEvaluateOnNewDocument', { source: SEEN }, sessionId)
    }
    if (url !== 'about:blank') await send('Page.navigate', { url }, sessionId)
    const evaluate = async expression => {
      const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, sessionId)
      if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text)
      return result.value
    }
    // Given once the page asked for is there, not the blank one it opens on (a slow machine is still on that); the app's
    // page once it has started (its buttons bound: app.js sets data-edition after that), not after a guess of how long
    // that takes (GitHub's builders are slow).
    for (const end = Date.now() + 60000; Date.now() < end; await new Promise(resolve => setTimeout(resolve, 100))) {
      // Each ask bounded: one sent while the page is still being swapped in may never be answered.
      const asked = evaluate(`(${url === 'about:blank'} || location.href !== 'about:blank') && document.readyState === 'complete' && (!document.getElementById('workshop-open') || Boolean(document.documentElement.dataset.edition))`).catch(() => false)
      const ready = await Promise.race([asked, new Promise(resolve => setTimeout(() => resolve(false), 3000))])
      if (ready) break
    }
    const until = async (expression, ms = 45000) => {
      const end = Date.now() + ms
      for (;;) {
        const value = await evaluate(expression).catch(() => null)
        if (value) return value
        if (Date.now() > end) throw new Error(`timed out: ${expression}`)
        await new Promise(resolve => setTimeout(resolve, 100))
      }
    }
    const clickWhen = (found, ms) => until(`(() => { const one = ${found}; if (one) one.click(); return Boolean(one) })()`, ms)
    const click = (selector, ms) => clickWhen(`document.querySelector(${JSON.stringify(selector)})`, ms)
    const once = (condition, read, ms) => until(`(() => { if (!(${condition})) return null; return JSON.stringify({ value: ${read} }) })()`, ms).then(text => JSON.parse(text).value)
    // What the page looks like now, as PNG bytes (a test saves it where SCREENSHOTS says, to be looked at).
    const screenshot = async () => Buffer.from((await send('Page.captureScreenshot', { format: 'png' }, sessionId)).data, 'base64')
    // The media features the page sees, e.g. [{ name: 'prefers-reduced-motion', value: 'reduce' }] ([] for with motion).
    const media = features => send('Emulation.setEmulatedMedia', { features: features.some(one => one.name === MOVING.name) ? features : [MOVING, ...features] }, sessionId)
    // The page at exactly this size: a window cannot be made narrower than about 500, so a phone's width needs this.
    const resize = (w, h) => send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false }, sessionId)
    // The DevTools protocol itself, for what the helpers above do not do (fingers on a touch screen: Input.dispatchTouchEvent).
    const cdp = (method, params = {}, target = sessionId) => send(method, params, target)
    return { evaluate, until, clickWhen, click, once, screenshot, media, resize, cdp, requests, close: async () => { socket.close(); await close() } }
  } catch (error) {
    await close()
    throw error
  }
}

// A real browser for the tests that need one (a page drawn, a frame run): Chrome or Edge on this machine, driven over
// its debugging socket. CHROME_PATH says where it is, else the usual places; a test skips itself where there is none.
// In Chinese whatever the machine's language (GitHub's builders are English): the tests read the page's Chinese words.
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

export function browserPath() {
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

/** A page of the browser to ask things of: { evaluate(expression), close() }; `width`/`height`: the window (a phone's, say). */
export async function openPage(url, { width = 1200, height = 900 } = {}) {
  const profile = await mkdtemp(path.join(tmpdir(), 'browser-page-'))
  const child = spawn(browserPath(), ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--mute-audio', '--lang=zh-CN', '--accept-lang=zh-CN', `--window-size=${width},${height}`, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] })
  const close = async () => {
    child.kill()
    await new Promise(resolve => (child.exitCode === null ? child.once('exit', resolve) : resolve()))
    await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {})
  }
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
    socket.addEventListener('message', event => {
      const message = JSON.parse(event.data)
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
    const { targetId } = await send('Target.createTarget', { url })
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true })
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
    return { evaluate, close: async () => { socket.close(); await close() } }
  } catch (error) {
    await close()
    throw error
  }
}

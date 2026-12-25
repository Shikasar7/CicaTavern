// What a card script's window tells the page about what it draws (web/compat.js, the script frame's own part): whether
// there is anything at all, and whether it covers the whole window and takes the clicks (a galgame overlay, a modal
// popup), which the page shows full over the app (web/card-scripts.js). And what it says of an Escape: whether the
// script did something with it. Run in a real browser; skipped where there is no Chrome or Edge.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { frameShim } from '../web/compat.js'
import { browserPath, openPage } from './browser-page.mjs'

const context = extra => ({ names: { user: '你', char: '青' }, frame: 'f1', messageId: 0, lastId: 0, vars: { latest: {}, message: {} }, viewport: { height: 800, width: 1200 }, messages: [{ message_id: 0, name: '青', role: 'assistant', message: '开场' }], scriptFrame: '面板', ...extra })
// The shim runs in the page itself here: what it posts to "the page" comes back to this window.
const LISTEN = `<script>window.views = []; window.keys = []; addEventListener('message', event => { const d = event.data; if (d && d.op === 'scriptView') views.push((d.args.visible ? 'V' : '-') + (d.args.full ? 'F' : '-')); if (d && d.op === 'scriptKey') keys.push(d.args.handled) })</script>`
const page = ctx => `<!doctype html><html><head><meta charset="utf-8"></head><body>${LISTEN}${frameShim(ctx)}<script>window.ready = true</script></body></html>`
const PAGES = { '/script.html': page(context()), '/stub.html': page(context({ stubChat: true })) }

const skip = browserPath() ? false : 'no Chrome or Edge on this machine'

async function withPage(path, run) {
  const server = createServer((request, response) => {
    const body = PAGES[new URL(request.url, 'http://x').pathname]
    if (!body) return response.writeHead(404).end()
    response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(body)
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const view = await openPage(`http://127.0.0.1:${server.address().port}${path}`)
  try {
    await view.until('window.ready === true', 30000)
    // Code run in the page, with `wait(ms)` and `until(() => cond)` (polls up to 15 s); returns what the code returns.
    const inPage = code => view.evaluate(`(async () => {
      const wait = ms => new Promise(r => setTimeout(r, ms))
      const until = async test => { for (let i = 0; i < 300 && !test(); i++) await wait(50); return test() }
      const last = () => views.at(-1) ?? '--'
      ${code}
    })()`)
    await run(inPage)
  } finally {
    await view.close()
    server.close()
  }
}

test("a galgame's overlay in a shadow root: nothing shown while it is hidden, full while it is open (drawn in a browser)", { skip, timeout: 120000 }, async () => {
  await withPage('/script.html', async inPage => {
    const result = await inPage(`
      // As a card's galgame_ui: a host over the whole page that lets clicks through, an overlay in its shadow root.
      const host = document.createElement('div')
      host.style.cssText = 'position: fixed; inset: 0; z-index: 9800; pointer-events: none'
      document.body.append(host)
      const root = host.attachShadow({ mode: 'open' })
      root.innerHTML = '<style>.o { position: fixed; inset: 0; pointer-events: auto; background: #111 } [hidden] { display: none !important }</style><div class="o" hidden><p>对白</p></div>'
      await wait(600)
      const closed = [...views]
      root.querySelector('.o').hidden = false
      await until(() => last() === 'VF')
      const open = last()
      // A scene swapped: gone a moment, back again. The window stays full meanwhile.
      root.querySelector('.o').hidden = true
      await wait(100)
      root.querySelector('.o').hidden = false
      await wait(600)
      const flicker = views.slice(views.indexOf('VF'))
      root.querySelector('.o').hidden = true
      await until(() => last() === '--')
      return { closed, open, flicker, after: last() }
    `)
    assert.ok(!result.closed.some(v => v.startsWith('V')), `a host with nothing drawn in it is nothing: ${result.closed}`)
    assert.equal(result.open, 'VF')
    assert.deepEqual(result.flicker, ['VF'], 'a moment away is not a close')
    assert.equal(result.after, '--', 'closed, the window has nothing again')
  })
})

test('a layer over the whole window that lets clicks through is something shown, not full; a closed shadow root, a class rule, a modal popup are full (drawn in a browser)', { skip, timeout: 120000 }, async () => {
  await withPage('/script.html', async inPage => {
    const result = await inPage(`
      // A frame for floating things over the page, as many scripts make: the page under it stays usable.
      const frame = document.createElement('div')
      frame.style.cssText = 'position: fixed; inset: 0; pointer-events: none'
      frame.innerHTML = '<div style="position: absolute; right: 10px; bottom: 10px; width: 40px; height: 40px; border-radius: 50%; background: #c33; pointer-events: auto"></div>'
      document.body.append(frame)
      await until(() => last() !== '--')
      await wait(400)
      const ball = last()
      frame.remove()
      await until(() => last() === '--')
      // A panel that leaves a margin around itself (a phone a little inside the window): a panel in it, not a layer over it.
      const phone = document.createElement('div')
      phone.style.cssText = 'position: fixed; inset: 3%; background: #eee'
      document.body.append(phone)
      await until(() => last() !== '--')
      await wait(500)
      const inset = last()
      phone.remove()
      await until(() => last() === '--')
      // A closed shadow root (its host cannot be looked into from outside).
      const host = document.createElement('div')
      document.body.append(host)
      const root = host.attachShadow({ mode: 'closed' })
      root.innerHTML = '<div style="position: fixed; inset: 0; background: rgba(0,0,0,.6)"></div>'
      await until(() => last() === 'VF')
      const closedRoot = last()
      host.remove()
      await until(() => last() === '--')
      // Shown by a class its style sheet keys on.
      const style = document.createElement('style')
      style.textContent = '.layer { display: none; position: fixed; inset: 0; background: #222 } .on .layer { display: block }'
      document.head.append(style)
      const box = document.createElement('div')
      box.innerHTML = '<div class="layer">层</div>'
      document.body.append(box)
      await wait(500)
      const before = last()
      box.className = 'on'
      await until(() => last() === 'VF')
      const byClass = last()
      box.remove()
      await until(() => last() === '--')
      // SillyTavern's popup as the stand-in draws it: a modal dialog.
      const asked = SillyTavern.callGenericPopup('确定吗？', SillyTavern.POPUP_TYPE.CONFIRM)
      await until(() => last() === 'VF')
      const popup = last()
      document.querySelector('dialog button:last-child').click()
      await asked
      await until(() => last() === '--')
      return { ball, inset, closedRoot, before, byClass, popup, end: last() }
    `)
    assert.equal(result.ball, 'V-', 'a floating ball shows, the window stays small')
    assert.equal(result.inset, 'V-', 'a panel with a margin around it is not over the whole window')
    assert.equal(result.closedRoot, 'VF')
    assert.equal(result.before, '--', 'not shown while its rule hides it')
    assert.equal(result.byClass, 'VF')
    assert.equal(result.popup, 'VF', 'a modal popup covers the page in SillyTavern too')
    assert.equal(result.end, '--')
  })
})

test('a modal panel a script opens by itself stays in the small window; opened by a press, or over the whole window, it is full (drawn in a browser)', { skip, timeout: 120000 }, async () => {
  await withPage('/script.html', async inPage => {
    const result = await inPage(`
      // As 我即浪潮's status panel, opened each time its chat opens.
      const panel = style => {
        const dialog = document.createElement('dialog')
        dialog.style.cssText = style
        dialog.textContent = '状态面板'
        document.body.append(dialog)
        dialog.showModal()
        return dialog
      }
      const small = panel('width: min(560px, calc(100vw - 20px)); max-height: calc(100dvh - 20px)')
      await until(() => last() !== '--')
      await wait(900)
      const byItself = [...views]
      // The player presses the script's button while it is open.
      postMessage({ agentTavernButton: '状态', args: [] }, '*')
      await until(() => last() === 'VF')
      const pressed = last()
      small.remove()
      await until(() => last() === '--')
      // Opened by that press, a moment after it.
      const next = panel('width: 300px')
      await until(() => last() === 'VF')
      const afterPress = last()
      next.remove()
      await until(() => last() === '--')
      return { byItself, pressed, afterPress }
    `)
    assert.equal(result.byItself.at(-1), 'V-', 'seen')
    assert.ok(!result.byItself.includes('VF'), `never full: ${result.byItself}`)
    assert.equal(result.pressed, 'VF')
    assert.equal(result.afterPress, 'VF')
  })
  await withPage('/script.html', async inPage => {
    const whole = await inPage(`
      const dialog = document.createElement('dialog')
      dialog.style.cssText = 'box-sizing: border-box; width: 100vw; height: 100vh; max-width: none; max-height: none; margin: 0; background: #111'
      document.body.append(dialog)
      dialog.showModal()
      await until(() => last() === 'VF')
      return last()
    `)
    assert.equal(whole, 'VF', 'a game that fills the window with a dialog is a layer over all of it')
  })
})

test('a layer of a fixed size that covered the small window only goes back once the window is full, and is not taken again (drawn in a browser)', { skip, timeout: 120000 }, async () => {
  await withPage('/script.html', async inPage => {
    const result = await inPage(`
      // Sized to the window as it is now, in pixels: it covers it.
      const fixed = document.createElement('div')
      fixed.style.cssText = 'position: fixed; left: 0; top: 0; background: #345; width: ' + innerWidth + 'px; height: ' + innerHeight + 'px'
      document.body.append(fixed)
      await until(() => last() === 'VF')
      const first = last()
      // The page shows the window full, and it grows around the layer (here: the layer shrinks inside the same window).
      // Measured in the full window, it does not cover it: let go.
      postMessage({ agentTavernMode: 'full' }, '*')
      fixed.style.width = Math.round(innerWidth / 2) + 'px'
      await until(() => last() === 'V-')
      const misfit = last()
      // Covering again (the window small again), it is not taken for a full one: it was a misfit.
      postMessage({ agentTavernMode: 'docked' }, '*')
      fixed.style.width = innerWidth + 'px'
      await wait(700)
      return { first, misfit, again: last() }
    `)
    assert.equal(result.first, 'VF')
    assert.equal(result.misfit, 'V-')
    assert.equal(result.again, 'V-')
  })
})

test('a layer that made itself small (a floating ball) or slid off the page is over nothing any more; opened again it is full again (drawn in a browser)', { skip, timeout: 120000 }, async () => {
  await withPage('/script.html', async inPage => {
    const result = await inPage(`
      // A phone's screen over the whole page, the same element its floating ball when put away.
      const phone = document.createElement('div')
      phone.style.cssText = 'position: fixed; inset: 0; background: #223'
      document.body.append(phone)
      await until(() => last() === 'VF')
      postMessage({ agentTavernMode: 'full' }, '*')
      await wait(600)
      const open = last()
      phone.style.cssText = 'position: fixed; right: 10px; bottom: 10px; width: 48px; height: 48px; border-radius: 50%; background: #223'
      await until(() => last() === 'V-')
      const ball = last()
      postMessage({ agentTavernMode: 'docked' }, '*')
      phone.style.cssText = 'position: fixed; inset: 0; background: #223'
      await until(() => last() === 'VF')
      const again = last()
      // Slid away by a transform, still there and still taking clicks where it is.
      phone.style.transform = 'translateX(100%)'
      await until(() => last() !== 'VF')
      return { open, ball, again, slid: last() }
    `)
    assert.equal(result.open, 'VF', 'full, and still full once measured in the full window')
    assert.equal(result.ball, 'V-', 'a ball is something shown, not a layer over the window')
    assert.equal(result.again, 'VF', 'it was no misfit: full again when it covers again')
    assert.notEqual(result.slid, 'VF', 'off the page, it covers nothing')
  })
})

test('a closed shadow root made before its host is on the page, and one whose host is taken off and put back, are still looked into (drawn in a browser)', { skip, timeout: 120000 }, async () => {
  await withPage('/script.html', async inPage => {
    const result = await inPage(`
      // Built first, put on the page when its styles have come (later than the window's next look at itself).
      const host = document.createElement('div')
      const root = host.attachShadow({ mode: 'closed' })
      root.innerHTML = '<div style="position: fixed; inset: 0; background: #111">界面</div>'
      await wait(1500)
      document.body.append(host)
      await until(() => last() === 'VF')
      const late = last()
      // Closed by taking the host off, opened by putting the same one back.
      host.remove()
      await until(() => last() === '--')
      await wait(1300)
      document.body.append(host)
      await until(() => last() === 'VF')
      return { late, back: last() }
    `)
    assert.equal(result.late, 'VF')
    assert.equal(result.back, 'VF')
  })
})

test('what is in a box of display: contents on <html> is shown, and a full layer in one is full (drawn in a browser)', { skip, timeout: 120000 }, async () => {
  await withPage('/script.html', async inPage => {
    const result = await inPage(`
      // As one card's scheme: its phone in a display: contents box put on <html>, a round button in a corner.
      const root = document.createElement('div')
      root.style.display = 'contents'
      root.innerHTML = '<div style="position: fixed; left: 16px; bottom: 16px; width: 54px; height: 54px; border-radius: 50%; background: #5a1838">📱</div>'
      document.documentElement.append(root)
      await until(() => last() === 'V-')
      const button = last()
      // Its drawer opened over the whole window.
      root.insertAdjacentHTML('beforeend', '<div style="position: fixed; inset: 0; background: #111">手机</div>')
      await until(() => last() === 'VF')
      const drawer = last()
      root.remove()
      await until(() => last() === '--')
      return { button, drawer, gone: last() }
    `)
    assert.equal(result.button, 'V-')
    assert.equal(result.drawer, 'VF')
    assert.equal(result.gone, '--')
  })
})

test('an Escape is the script\'s first: the page hears whether it did something with it, the player\'s key or the page\'s own (drawn in a browser)', { skip, timeout: 120000 }, async () => {
  await withPage('/script.html', async inPage => {
    const result = await inPage(`
      const layer = document.createElement('div')
      layer.style.cssText = 'position: fixed; inset: 0; background: #111'
      layer.innerHTML = '<div class="menu" style="width: 100px; height: 50px; background: #eee">菜单</div>'
      document.body.append(layer)
      await until(() => last() === 'VF')
      const press = () => document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
      // No listener: nothing happens to it.
      press()
      await until(() => keys.length === 1)
      // A script that closes its menu on Escape.
      addEventListener('keydown', event => { if (event.key === 'Escape') layer.querySelector('.menu')?.remove() })
      press()
      await until(() => keys.length === 2)
      // Nothing left to close: the page's own Escape (its key, the back key) goes in, and nothing happens.
      postMessage({ agentTavernKey: 'Escape' }, '*')
      await until(() => keys.length === 3)
      // One that only prevents the default (a sound, say) counts as done with it.
      addEventListener('keydown', event => event.preventDefault())
      press()
      await until(() => keys.length === 4)
      return keys
    `)
    assert.deepEqual(result, [false, true, false, true])
  })
})

test("the stand-in chat alone is nothing shown (drawn in a browser)", { skip, timeout: 120000 }, async () => {
  await withPage('/stub.html', async inPage => {
    const result = await inPage(`
      await wait(800)
      const before = [...views]
      document.querySelector('#chat .last_mes .mes_text').insertAdjacentHTML('beforeend', '<div class="bar">状态栏</div>')
      await until(() => last() === 'V-')
      return { before, after: last() }
    `)
    assert.ok(!result.before.some(v => v.startsWith('V')), `${result.before}`)
    assert.equal(result.after, 'V-', 'a status bar is not a layer over the window, though the stand-in chat is one')
  })
})

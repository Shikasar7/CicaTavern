// 官方附加包 in a real page (web/addons-window.js): a file brought in says what comes with it and waits for a yes; then its
// models are in the list, its switch and 卸载 work, and a phone's size holds it.
import assert from 'node:assert/strict'
import test from 'node:test'
import { generateKeyPairSync } from 'node:crypto'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { ADDON_API, packAddon } from '../server/addon-format.mjs'
import { createApp } from '../server/http.mjs'
import { browserPath, openPage } from './browser-page.mjs'

const options = { skip: browserPath() ? false : 'no browser on this machine', timeout: 60000 }
const { publicKey, privateKey } = generateKeyPairSync('ed25519')
const about = '用这台电脑上的一个程序写剧情，用的是你自己账号的额度。要先自己装好它并登录。它只写对话正文，别的要另选模型。'
const notice = ['对话会发给它的公司：包括角色卡、世界书和你写的话。不想让人看到的内容，不要用它写。', '它的条款没说清能不能这样用，万一被认定违规，你的账号可能被停用。', 'CicaTavern 只启动它，不读取你的登录信息。']
const pack = release => packAddon({
  schema: 1, id: 'echo-back', provider: 'echo', release, api: ADDON_API, platforms: [process.platform], main: 'index.mjs',
  words: { zh: { name: '回声', about, notice }, en: { name: 'Echo', about: 'Echoes.', notice: ['Look first.'] } },
  files: { 'index.mjs': `let n = 0
export const createBackend = () => ({ api: 'echo', complete: async () => ({}), refresh() {}, forgetAll: async () => 2, status: () => (n++ < 2 ? { ok: false, working: true, text: '正在要模型列表…' } : { ok: true, working: false, text: '可以用了，有 1 个模型。' }),
  providers: () => [{ id: 'echo', name: '回声', api: 'echo', headers: {}, models: [{ id: 'one', label: '一号' }] }] })` },
}, privateKey.export({ type: 'pkcs8', format: 'pem' })).toString('base64')

async function start(t) {
  const root = await mkdtemp(path.join(tmpdir(), 'addons-page-'))
  const app = createApp({ dataRoot: root, proxy: 'off', edition: 'release', addons: { publicKey: publicKey.export({ type: 'spki', format: 'der' }).toString('base64') } })
  const server = await app.listen({ port: 0 })
  await app.store.saveSettings({ privacyNotice: 1 })
  const pages = []
  t.after(async () => {
    for (const page of pages) await page.close()
    app.network?.stop()
    server.closeAllConnections?.()
    await new Promise(done => server.close(done))
    await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  })
  const open = async (width, height) => {
    const page = await openPage(`http://127.0.0.1:${server.address().port}/?mute`, { width, height, network: true })
    pages.push(page)
    if (width < 600) await page.resize(width, height)
    await page.until("document.querySelector('#import-input') && document.querySelector('#toggle-theme')")
    return page
  }
  return { app, open }
}
// As the 导入 button's file box gives them.
const bring = (page, name, data) => page.evaluate(`(() => {
  const files = new DataTransfer()
  files.items.add(new File([Uint8Array.from(atob(${JSON.stringify(data)}), c => c.charCodeAt(0))], ${JSON.stringify(name)}))
  const box = document.querySelector('#import-input')
  box.files = files.files
  box.dispatchEvent(new Event('change', { bubbles: true }))
})()`)
const shoot = async (page, name) => { if (process.env.SCREENSHOTS) await writeFile(path.join(process.env.SCREENSHOTS, `addons-${name}.png`), await page.screenshot()) }
const text = (page, selector) => page.evaluate(`document.querySelector(${JSON.stringify(selector)})?.innerText ?? ''`)

for (const [size, width, height] of [['computer', 1280, 860], ['phone', 390, 780]]) {
  test(`installed, switched off, taken out (${size})`, options, async t => {
    const one = await start(t)
    const page = await one.open(width, height)
    await bring(page, 'echo.cicaaddon', pack('1.0.0'))
    await page.until("document.querySelector('.addon-install[open]')")
    const said = await text(page, '.addon-install')
    for (const line of [about, ...notice, '版本 1.0.0']) assert.ok(said.includes(line), line)
    await shoot(page, `install-${size}`)
    // Nothing before the yes; all of it can be reached and nothing sticks out.
    assert.equal(await page.evaluate("document.querySelector('.addon-install .primary').disabled"), true)
    assert.equal(await page.evaluate("(() => { const box = document.querySelector('.addon-install'); return box.scrollWidth <= box.clientWidth && box.getBoundingClientRect().height <= innerHeight })()"), true)
    await page.evaluate("document.querySelector('.addon-install [type=checkbox]').click(), document.querySelector('.addon-install .primary').click()")
    await page.until("document.querySelector('.addons-dialog[open] [data-addon]')")
    assert.ok(!(await page.evaluate("Boolean(document.querySelector('.addon-install'))")))
    // It looks by itself till the add-on is ready.
    await page.until("document.querySelector('.addons-dialog').innerText.includes('可以用了')")
    await shoot(page, `list-${size}`)
    assert.equal(await page.evaluate("(() => { const box = document.querySelector('.addons-dialog'); return box.scrollWidth <= box.clientWidth })()"), true)
    await page.until("fetch('/api/models').then(r => r.json()).then(d => d.choices.some(one => one.id === 'echo/one'))")

    await page.evaluate("document.querySelector('.addons-dialog .switch').click()")
    await page.until("document.querySelector('.addons-dialog [data-addon]:not(.on)')")
    assert.ok(!(await text(page, '.addons-dialog')).includes('可以用了'))
    await page.evaluate("document.querySelector('.addons-dialog .switch').click()")
    await page.until("document.querySelector('.addons-dialog [data-addon].on')")

    // Another version, over the open window.
    await bring(page, 'echo.cicaaddon', pack('1.1.0'))
    await page.until("document.querySelector('.addon-install[open]')")
    assert.match(await text(page, '.addon-install'), /更新附加包「回声」[\s\S]*现在装着的是 1\.0\.0/)
    await page.evaluate("document.querySelector('.addon-install [type=checkbox]').click(), document.querySelector('.addon-install .primary').click()")
    await page.until("document.querySelector('.addons-dialog').innerText.includes('1.1.0')")

    await page.evaluate("window.confirm = () => true, [...document.querySelectorAll('.addons-dialog .plugin-tools button')].at(-1).click()")
    await page.until("document.querySelector('.addons-dialog .extension-empty')")
    assert.match(await text(page, '#toast'), /卸载了附加包「回声」.*2.*会话/)
    await page.evaluate("document.querySelector('.addons-dialog').close()")
    // One that is not ours is refused in words, with nothing opened.
    const outer = JSON.parse(Buffer.from(pack('1.0.0'), 'base64'))
    await bring(page, 'bad.cicaaddon', Buffer.from(JSON.stringify({ ...outer, signature: outer.signature.replace(/^./, c => (c === 'A' ? 'B' : 'A')) })).toString('base64'))
    await page.until("document.body.innerText.includes('不是 CicaTavern 官方发布的')")
    assert.ok(!(await page.evaluate("Boolean(document.querySelector('.addon-install'))")))
  })
}

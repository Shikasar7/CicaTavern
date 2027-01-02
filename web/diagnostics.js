// @ts-check
// 错误日志 (设置 → 更多 → 错误日志, or 错误日志 on an error's toast): the report
// server/diagnostics.mjs writes, shown whole before it goes anywhere, to copy or
// save and send to the developer by hand. The open chat's last turn only when
// ticked. web/app.js loads this file when the window is first opened, so a
// server started before the file existed still serves the page.
import { t } from '/i18n.js'
import { waysOfFrames } from '/render.js'
import { frameWorld } from '/frame-world.js'
import { DISCORD } from '/shared/manual.js'

let dialog = null

/** What the page knows about where it runs, for the report's head. */
function pageInfo() {
  const standalone = matchMedia('(display-mode: standalone)').matches || matchMedia('(display-mode: window-controls-overlay)').matches
  return {
    userAgent: navigator.userAgent,
    screen: `${screen.width}×${screen.height} @${Math.round(devicePixelRatio * 100) / 100}x · ${innerWidth}×${innerHeight}`,
    standalone: standalone || Boolean(window.AgentTavernAndroid),
    // How the cards' frames on the page are loaded, and why (frame-world.js): { world, need, broke } each; and whether
    // the way for those that need it is on here ('' yes, 'untried', else why not).
    frames: { why: frameWorld.why, ways: waysOfFrames().slice(0, 200) },
  }
}

/** Copies through the clipboard API, or (a phone on the LAN: no secure page) the old way. */
async function copy(text, area) {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    area.focus()
    area.select()
    return document.execCommand('copy')
  }
}

const RELOADS = () => ({
  coldStart: t`打开应用`, foreground: t`回到前台时页面不完整`, processEnded: t`页面进程被系统结束`,
  navigationFailed: t`载入失败`, checkTimeout: t`页面没有回应`, incomplete: t`页面不完整`,
  startStopped: t`启动到一半被切走，没有接着读`,
})
/** The iPhone's record as lines of the report: no names, no text, only times and reasons. */
export function reloadLines(events, words = RELOADS()) {
  const time = at => new Date(at * 1000).toLocaleString()
  return (events ?? []).map(one => [
    time(one.time), words[one.reason] ?? one.reason,
    one.attempt ? t`第 ${one.attempt} 次重试` : '',
    one.ready ? t`${Math.max(0, Math.round((one.ready - one.time) * 10) / 10)} 秒后可用` : t`没有确认可用`,
    one.crashes ? t`在前台连续崩溃 ${one.crashes} 次` : '',
    one.memoryWarning ? t`内存警告 ${time(one.memoryWarning)}` : '',
  ].filter(Boolean).join(' · '))
}

/**
 * @param deps - { api, el, toast, saveFile(name, text, message), getChat() → the open chat or null,
 *   device }: `device` is what a phone's app keeps (device-reading.js): the drafts, and on an iPhone when the page
 *   had to be loaded again and why. In a browser, the drafts.
 */
export function openDiagnostics({ api, el, toast, saveFile, getChat, device = null }) {
  dialog = dialog ?? (document.body.appendChild(el('dialog', { class: 'dialog diagnostics', 'aria-label': t`错误日志` })))
  const chat = getChat()
  let text = ''
  const area = el('textarea', { class: 'diag-text', readonly: true, rows: 16, spellcheck: 'false', 'aria-label': t`要发出去的内容`, text: t`正在整理……` })
  const count = el('span', { class: 'hint diag-count' })
  const withTurn = el('input', { type: 'checkbox', disabled: !chat })
  const buttons = []
  const button = (label, onclick, primary = false) => {
    const node = el('button', { type: 'button', class: `btn${primary ? ' primary' : ' ghost'}`, text: label, onclick })
    buttons.push(node)
    return node
  }

  // Only the latest report is shown: ticking 附带… on and off again quickly must not leave the story in it.
  let loads = 0
  async function load() {
    const mine = ++loads
    for (const node of buttons) node.disabled = true
    try {
      const report = await api('/api/diagnostics/report', { method: 'POST', body: { page: pageInfo(), chatId: chat?.id ?? '', lastTurn: withTurn.checked } })
      const own = await device?.record()
      if (mine !== loads) return
      drafts.hidden = !own?.drafts
      text = own?.events?.length ? `${report.text}\n\n${t`页面载入记录（只在这台手机上）`}\n${reloadLines(own.events).join('\n')}\n` : report.text
      area.value = text
      count.textContent = report.count ? t`记录了 ${report.count} 条错误` : t`还没有记录到错误`
      for (const node of buttons) node.disabled = false
    } catch (error) {
      if (mine !== loads) return
      text = ''
      // A server started before the log existed has no such route.
      area.value = error.status === 404 ? t`要重启后台服务后才能用：关掉所有窗口等一分钟，再从桌面图标打开。` : error.message
      buttons.at(-1).disabled = false
    }
  }
  withTurn.addEventListener('change', load)
  const drafts = el('p', { class: 'hint', hidden: true }, [
    device?.keepsPlace ? t`没发出的草稿存在这台手机上，7 天后自己删掉。` : t`没发出的草稿存在这个浏览器里，7 天后自己删掉。`, ' ',
    el('button', { type: 'button', class: 'btn ghost small', text: t`现在清除`, onclick: async () => {
      if (!confirm(device.keepsPlace ? t`清除这台手机上所有没发出的草稿？清除后找不回来。` : t`清除这个浏览器里所有没发出的草稿？清除后找不回来。`)) return
      await device.forgetDrafts()
      drafts.hidden = true
      toast(t`草稿已清除`)
    } }),
  ])

  // A way back for a card that goes wrong as its frames are loaded since 4.1 (plans/92): here, not among the settings.
  const apart = el('input', { type: 'checkbox', checked: frameWorld.apart, onchange: () => {
    frameWorld.setApart(apart.checked)
    toast(t`重新打开应用后生效，在浏览器里刷新页面就行`)
  } })

  // The file's name says when, in local time as the report does: 2026-10-25 2103.
  const now = new Date()
  const pad = n => String(n).padStart(2, '0')
  const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}${pad(now.getMinutes())}`
  dialog.replaceChildren(
    el('h2', { text: t`错误日志` }),
    el('p', { class: 'hint', text: t`出了问题时，把下面这份日志发给开发者（Discord、QQ 群、GitHub 或私信），能更快找到原因。日志只存在这台设备上，应用不会自己发出去；下面就是要发的全部内容，可以先看一遍。里面有最近的错误和操作记录（改了哪些设置、点了哪些操作，不记内容），没有对话和角色卡的内容，密钥、令牌和电脑的用户名已经去掉。` }),
    el('label', { class: 'check-row' }, [withTurn, el('span', { text: chat ? t`附带当前对话的最后一轮（你的输入和模型的原始输出）：回复的格式、视觉小说里认错人这类问题用得上` : t`附带当前对话的最后一轮（先打开一个对话）` })]),
    area,
    drafts,
    el('label', { class: 'check-row' }, [apart, el('span', { text: t`卡片界面都用旧的方式载入：4.0.1 以前能用的卡，现在界面打不开或者点了没反应时试试` })]),
    el('p', { class: 'hint diag-discord' }, [t`Discord 服务器：`, el('a', { href: DISCORD, target: '_blank', rel: 'noopener noreferrer', text: t`CicaTavern 小酒馆` })]),
    el('div', { class: 'row end diag-actions' }, [
      button(t`清空记录`, async () => {
        if (!confirm(t`清空这台设备上记录的错误和操作？清空后，之前的记录就导不出来了。`)) return
        await api('/api/diagnostics', { method: 'DELETE' }).catch(error => toast(error.message))
        load()
      }),
      count,
      el('span', { class: 'grow' }),
      button(t`复制`, async () => toast((await copy(text, area)) ? t`已复制，可以直接粘贴发送` : t`没能复制：在上面的框里全选后手动复制`)),
      button(t`保存为文件`, () => saveFile(t`CicaTavern 错误日志 ${stamp}.txt`, text, t`已保存，把这个文件发给开发者就行`)),
      button(t`关闭`, () => dialog.close(), true),
    ]),
  )
  dialog.showModal()
  load()
}

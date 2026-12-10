// 插件 (plans/19 第八节 5; server/plugins.mjs): small programs others wrote, made of global Tavern Helper scripts and,
// if they have them, a panel in the right column and a page of their own here (设置 → 更多 → 插件). This window lists
// them with what each may do, switches them, opens their settings page and their permissions, takes one out, reads one
// in from a file and passes one on. The panels are drawn here too, while a chat is open, each in a frame of its plugin
// (its owner `plugin:<id>`, held to the hosts it declared: render.js framePolicy; the rest by app.js pluginGate).
// app.js loads this file when there is a plugin with a panel, or when the window is first opened.
import { t } from '/i18n.js'
import { htmlFrame } from '/render.js'
import { forgetScriptVariables } from '/compat.js'
import { pluginRunnable } from '/shared/plugin-state.js'
import { workshopTrustRow } from '/regex.js'

const ICON_CLOSE = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="m5 5 10 10M15 5 5 15"/></svg>'
// The panels the player folded, by plugin id, on this device.
const FOLDED_KEY = 'agentTavernPluginPanelsFolded'

/** What a plugin may do, as the window lists it (server/workshop/scan.mjs ABILITIES). */
export const PLUGIN_USES = () => ({
  vars: t`读写这段故事的状态数值`, messages: t`读和修改最近的几条消息`, book: t`修改这段故事用的设定和正则（不影响别的对话）`,
  inject: t`给模型加额外的指示`, audio: t`播放声音`, buttons: t`在输入框上方加按钮`,
  send: t`自己替你发送消息`, model: t`自己调用模型（每次都计费）`, net: t`连接网络`, remote: t`从网上加载代码运行`,
  panel: t`在右栏放一块面板`, settings: t`在 设置 → 更多 → 插件 里放自己的设置页`,
})

/**
 * A plugin switched on or off: its card here and its row in 工坊 → 已安装 both do it this way (the player's ask,
 * 2026-12-06), on the one state the server keeps. One marked malicious goes on only knowingly; one nobody reviewed only
 * after the question. `ask(text)` → yes or no. → whether it was switched (false: the player said no).
 */
export async function switchPlugin(api, plugin, on, ask = text => confirm(text)) {
  let knowingly = false
  if (on && plugin.locked) {
    knowingly = ask(t`「${plugin.name}」被工坊标为恶意内容，已经关掉。确定要自己打开它吗？只有你清楚它是什么、信得过它时才这样做。`)
    if (!knowingly) return false
  } else if (on && plugin.unreviewed && !ask(t`「${plugin.name}」没有经过官方审核。它只能做它写明的那些事，但没有人替你读过它的代码。确定打开吗？`)) return false
  await api(`/api/plugins/${plugin.id}`, { method: 'PUT', body: { on, knowingly } })
  return true
}

const base64Of = file => new Promise((resolve, reject) => {
  const reader = new FileReader()
  reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '')
  reader.onerror = () => reject(reader.error)
  reader.readAsDataURL(file)
})

/**
 * @param deps - { api, el, toast, guard, getPlugins() (the list as the global scripts' view has it), getChat(),
 *   frameContext(owner): what a frame of the plugin's has, onChanged(view): the global scripts changed (app.js),
 *   openPermissions(plugin), openWorkshop(), publish(id), saveFile(name, text, message) }
 */
export function initPlugins({ api, el, toast, guard, getPlugins, getChat, frameContext, onChanged, openPermissions, openWorkshop, publish, saveFile, forgetData = async () => {} }) {
  // Its frames' owner: its id (the reviewer's 6 on 51e5c05), never its name.
  const ownerOf = plugin => `plugin:${plugin.id}`
  const changed = async () => onChanged(await api('/api/global-scripts'))

  // ─── the window ───────────────────────────────────────────────────────
  let dialog = null
  let list = null

  const picker = el('input', { type: 'file', accept: '.json,application/json', hidden: true })
  picker.addEventListener('change', guard(async () => {
    const file = picker.files?.[0]
    picker.value = ''
    if (!file) return
    const upload = { filename: file.name, data: await base64Of(file) }
    // One of its name read in from a file before: replace it (its settings kept) or put in another copy.
    const { same } = await api('/api/plugins/import', { method: 'POST', body: { ...upload, check: true } })
    const choice = same ? await askReplace(same.name) : 'copy'
    if (!choice) return
    const saved = await api('/api/plugins/import', { method: 'POST', body: { ...upload, ...(choice === 'replace' ? { replace: same.id } : {}) } })
    await changed()
    await renderList()
    toast(choice !== 'replace' ? t`装上了插件「${saved.name}」：先关着，看过它能做什么再打开`
      : saved.turnedOff ? t`已替换「${saved.name}」，设置都留着；新版本能做的事变多了，先关着，看过再打开`
        : t`已替换「${saved.name}」，设置和开关都留着`, 6000)
  }))

  /** Read in again: → 'replace', 'copy', or null (closed). */
  function askReplace(name) {
    return new Promise(resolve => {
      let answer = null
      const box = el('dialog', { class: 'dialog plugin-replace' })
      const pick = value => () => {
        answer = value
        box.close()
      }
      box.append(
        el('h2', { text: t`已经装过「${name}」` }),
        el('p', { class: 'hint', text: t`这个文件和一个从文件装的插件同名。替换会保留它的设置、开关和权限；另装一份会多出一个新插件，设置从头开始。` }),
        el('div', { class: 'row' }, [
          el('button', { type: 'button', class: 'btn ghost', text: t`取消`, onclick: pick(null) }),
          el('button', { type: 'button', class: 'btn', text: t`另装一份`, onclick: pick('copy') }),
          el('button', { type: 'button', class: 'btn primary', text: t`替换旧的（保留设置）`, onclick: pick('replace') }),
        ]),
      )
      box.addEventListener('close', () => {
        box.remove()
        resolve(answer)
      })
      document.body.append(box)
      box.showModal()
    })
  }

  async function open() {
    if (!dialog) {
      dialog = document.body.appendChild(el('dialog', { class: 'dialog plugins-dialog', 'aria-label': t`插件` }))
      list = el('ul', { class: 'plugin-list' })
      dialog.append(
        el('form', { method: 'dialog', class: 'preset-close' }, [el('button', { class: 'btn ghost icon', 'aria-label': t`关闭`, html: ICON_CLOSE })]),
        el('h2', { text: t`插件` }),
        el('p', { class: 'hint', text: t`插件是别人写的小程序：在所有对话里运行，可以在输入框上方加按钮、在右栏放一块面板、在这里放自己的设置页。每个插件都写明了它能做什么，应用只让它做写明的事，别的一律拦下。装上后先关着：看过它能做什么、信得过再打开。` }),
        el('div', { class: 'row' }, [
          el('button', { type: 'button', class: 'btn small primary', text: t`到工坊找插件`, onclick: () => { dialog.close(); openWorkshop() } }),
          el('button', { type: 'button', class: 'btn small', text: t`从文件安装…`, title: t`别人发给你的插件文件（.json）。从文件装的插件没有经过审核`, onclick: () => picker.click() }),
          picker,
        ]),
        list,
        el('p', { class: 'hint', text: t`「未审核」：没有经过官方源的人工读代码，比如从第三方源或文件装的。它能做的事照样只限写明的那些，但写明的事它会怎么用，没有人替你看过。` }),
      )
    }
    await renderList()
    if (!dialog.open) dialog.showModal()
  }

  // The rows fold to their head (switch, name, badges) by default (the player's ask, 2026-12-08: long descriptions folded,
  // only the name shown); which are open is kept while the page is open, not saved.
  const openRows = new Set()

  /** One plugin's row: its switch, name and badges on its head; what it says, may do and its buttons folded under it. */
  function row(plugin) {
    const uses = PLUGIN_USES()
    const box = el('input', { type: 'checkbox', class: 'switch', checked: pluginRunnable(plugin), 'aria-label': plugin.name })
    box.addEventListener('change', guard(async () => {
      const on = box.checked
      try {
        if (!(await switchPlugin(api, plugin, on))) return (box.checked = false)
      } catch (error) {
        box.checked = !on
        throw error
      }
      await changed()
      await renderList()
      toast(on ? t`已打开「${plugin.name}」：在所有对话里运行` : t`已关掉「${plugin.name}」`)
    }))
    const badges = [
      plugin.locked ? el('span', { class: 'chip warn', text: t`被标为恶意内容` }) : null,
      plugin.unreviewed ? el('span', { class: 'chip quiet', title: t`没有经过官方源的人工读代码`, text: t`未审核` }) : el('span', { class: 'chip quiet', title: t`工坊的人工读过这一版的代码`, text: t`已审核` }),
      el('span', { class: 'chip quiet', text: plugin.from === 'workshop' ? t`来自工坊` : t`来自文件` }),
    ].filter(Boolean)
    const may = (plugin.uses ?? []).filter(code => code !== 'remote')
    const open = openRows.has(plugin.id)
    const bodyId = `plugin-fold-${plugin.id}`
    const toggle = el('button', { type: 'button', class: 'plugin-fold-toggle', 'aria-expanded': open ? 'true' : 'false', 'aria-controls': bodyId }, [el('span', { class: 'pscript-name', text: plugin.name }), ...badges])
    const item = el('li', { class: `plugin plugin-fold${pluginRunnable(plugin) ? ' on' : ''}${open ? ' open' : ''}` })
    const flip = () => {
      const now = !item.classList.contains('open')
      item.classList.toggle('open', now)
      toggle.setAttribute('aria-expanded', now ? 'true' : 'false')
      fold.inert = !now
      if (now) openRows.add(plugin.id)
      else openRows.delete(plugin.id)
    }
    // Its switch does only its own thing; anywhere else on the head opens or folds it.
    const head = el('div', { class: 'plugin-head', onclick: event => { if (!event.target.closest?.('.switch')) flip() } }, [
      box, toggle,
      el('span', { class: 'plugin-fold-chevron', 'aria-hidden': 'true', html: '<svg viewBox="0 0 20 20"><path d="m6 8 4 4 4-4"/></svg>' }),
    ])
    const fold = el('div', { class: 'plugin-fold-body', id: bodyId }, [el('div', { class: 'plugin-fold-inner' }, [
      plugin.about ? el('p', { class: 'hint plugin-about', text: plugin.about }) : null,
      // From the workshop: what it writes into a chat is held until trusted, for this file (专门复核 W1).
      plugin.workshopPrint ? workshopTrustRow(el, `plugin:${plugin.id}`, plugin.workshopPrint, undefined, { plugin: true, unreviewed: plugin.unreviewed === true, name: plugin.name }) : null,
      el('div', { class: 'plugin-uses' }, [
        el('span', { class: 'small', text: t`能做的事：` }),
        may.length ? el('ul', {}, may.map(code => el('li', { text: uses[code] ?? code }))) : el('span', { class: 'small', text: t`只读对话、显示提示，不改任何东西` }),
        plugin.hosts?.length ? el('p', { class: 'small', text: t`会连接：${plugin.hosts.join(t`、`)}` }) : null,
        // 第九次复核 X6: what it tells the model, or the settings it changes, may lead the model to write a page with a script.
        may.includes('inject') || may.includes('book') ? el('p', { class: 'small', text: t`它能给模型加指示或改设定：模型可能照着写出带脚本的界面，这是已知限制。` }) : null,
      ].filter(Boolean)),
      el('div', { class: 'row plugin-tools' }, [
        plugin.pages?.settings ? el('button', { type: 'button', class: 'btn small', text: t`设置页`, disabled: !pluginRunnable(plugin), title: pluginRunnable(plugin) ? '' : t`打开插件后才能用`, onclick: guard(() => openPage(plugin.id)) }) : null,
        el('button', { type: 'button', class: 'btn small ghost', text: t`权限…`, title: t`这个插件能不能自己发送、调用模型、经 CicaTavern 联网：第一次用到时问一次，在这里改`, onclick: () => openPermissions(plugin) }),
        el('button', { type: 'button', class: 'btn small ghost', text: t`导出`, onclick: guard(async () => {
          const file = await api(`/api/plugins/${plugin.id}/file`)
          saveFile(`${plugin.name}.cicaplugin.json`, JSON.stringify(file, null, 2), t`已导出插件「${plugin.name}」`)
        }) }),
        plugin.from === 'file' ? el('button', { type: 'button', class: 'btn small ghost', text: t`发布到工坊…`, onclick: () => { dialog.close(); publish(plugin.id) } }) : null,
        el('button', { type: 'button', class: 'btn small ghost', text: t`卸载`, onclick: guard(async () => {
          if (!confirm(t`卸载插件「${plugin.name}」？它的脚本、面板、设置页和你给它的权限一起删掉。`)) return
          const gone = await api(`/api/plugins/${plugin.id}`, { method: 'DELETE' })
          // Its own, and what it kept under its name before, when the server let that go too.
          for (const owner of new Set([ownerOf(plugin), ...(Array.isArray(gone?.forgot) ? gone.forgot : [])])) await forgetData(owner).catch(() => {})
          // Its scripts' variables in this browser, by their key and by the one they had before (the reviewer's 2 on the
          // release-p0 merge). The server drops what they kept on chats the next time a chat's scripts run.
          // Its scripts are named 「<its name>/…」; a script of the player's under that name (one from before it could
          // not have it) keeps its own, as on the server (the reviewer's L3-c on e1f3ca7).
          forgetScriptVariables([`plugin/${plugin.id}/`, `global/${plugin.name}/`], (Array.isArray(gone?.keepScripts) ? gone.keepScripts : []).map(name => `global/${name}`))
          await changed()
          await renderList()
          toast(t`已卸载「${plugin.name}」`)
        }) }),
      ].filter(Boolean)),
    ].filter(Boolean))])
    fold.inert = !open
    item.append(head, fold)
    return item
  }

  async function renderList() {
    if (!list) return
    const [plugins, settings] = await Promise.all([api('/api/plugins'), api('/api/settings').catch(() => ({}))])
    list.replaceChildren(...(plugins.length ? plugins.map(row) : [el('li', { class: 'hint', text: t`还没有装插件。` })]), ...globalWriters(plugins, settings.pluginWriters ?? {}))
  }

  /**
   * The plugins from the workshop that wrote the app's global variables (第九次复核 X2, X3): every chat's pages are held
   * until each is trusted. Said here with a way to forget it (an uninstalled one too, which has no row of its own).
   */
  function globalWriters(plugins, writers) {
    const named = Object.entries(writers).filter(([, one]) => one.globals)
    if (!named.length) return []
    const nameOf = by => {
      const plugin = plugins.find(one => `plugin:${one.id}` === by)
      return plugin ? t`插件「${plugin.name}」` : by === 'plugin:unknown' || by === 'plugin:unknown-globals' ? t`一个认不出来的插件` : t`一个已卸载的插件`
    }
    // One line each, and 清除 forgets only that one, over the record as it is now (第十次复核 Y8).
    return [
      el('li', { class: 'hint plugin-globals', text: t`这些从工坊装的插件写过全局变量，所有对话的卡界面会先关脚本，直到你信任它们：` }),
      ...named.map(([by]) => el('li', { class: 'hint plugin-globals' }, [
        el('span', { text: nameOf(by) }),
        el('button', { type: 'button', class: 'btn small ghost', text: t`清除这条记录`, title: t`清除后不再因为它写过全局变量而关脚本；它以后再写会重新记下`, onclick: guard(async () => {
          const saved = await api('/api/settings', { method: 'PUT', body: { forgetPluginWriter: by } })
          dispatchEvent(new CustomEvent('agentTavernPluginWriters', { detail: { writers: saved?.pluginWriters ?? {}, stamp: saved?.pluginWritersStamp } }))
          await renderList()
        }) }),
      ])),
    ]
  }

  // ─── its frames ───────────────────────────────────────────────────────
  // A page's HTML, by plugin and when it was last put in (a new version, a new page).
  const htmlKept = new Map()
  async function pageHtml(plugin, which) {
    const key = `${plugin.id}|${which}|${plugin.updatedAt ?? plugin.installedAt}`
    if (!htmlKept.has(key)) htmlKept.set(key, (await api(`/api/plugins/${plugin.id}/pages/${which}`)).html)
    return htmlKept.get(key)
  }
  /** A frame of the plugin's own, its page in it, held to what it declared. */
  function frameOf(plugin, html) {
    // Its storage under plugin:<id> (from its record, not its name: a global script of the same name keeps its own).
    // Its own state, not the open card's: a card with 脚本 off or held by the workshop does not stop a plugin (the
    // reviewer's 1 on the release-p0 merge). Off or locked, it runs nothing.
    const frame = htmlFrame(html, { ...frameContext(ownerOf(plugin)), plugin: true, hosts: plugin.hosts ?? [], scriptsOff: !pluginRunnable(plugin) })
    frame.classList.add('plugin-frame')
    // Made at once, not when it comes near the screen: a folded panel's code keeps running as a script's does.
    frame.removeAttribute('loading')
    return frame
  }

  // ─── the settings page ────────────────────────────────────────────────
  let pageDialog = null
  async function openPage(id) {
    const plugin = getPlugins().find(one => one.id === id)
    if (!plugin?.pages?.settings) throw new Error(t`这个插件没有设置页`)
    if (!pluginRunnable(plugin)) throw new Error(t`「${plugin.name}」关着：打开后才能用它的设置页`)
    const html = await pageHtml(plugin, 'settings')
    pageDialog = pageDialog ?? document.body.appendChild(el('dialog', { class: 'dialog plugin-page' }))
    pageDialog.replaceChildren(
      el('form', { method: 'dialog', class: 'preset-close' }, [el('button', { class: 'btn ghost icon', 'aria-label': t`关闭`, html: ICON_CLOSE })]),
      el('h2', { text: plugin.pages.settings.title || t`「${plugin.name}」的设置` }),
      el('p', { class: 'hint', text: t`这一页是插件「${plugin.name}」自己的：它存的设置只在它自己那里，不会改应用的设置。` }),
      el('div', { class: 'plugin-page-body' }, [frameOf(plugin, html)]),
    )
    // Closed, its frame goes: what it saved is in its own storage.
    pageDialog.onclose = () => pageDialog.querySelector('.plugin-page-body')?.replaceChildren()
    if (!pageDialog.open) pageDialog.showModal()
  }

  // ─── the panels in the right column ───────────────────────────────────
  const folded = new Set((() => {
    try {
      const kept = JSON.parse(localStorage.getItem(FOLDED_KEY) || '[]')
      return Array.isArray(kept) ? kept.filter(id => typeof id === 'string') : []
    } catch {
      return []
    }
  })())
  const keepFolded = () => {
    try {
      localStorage.setItem(FOLDED_KEY, JSON.stringify([...folded].slice(-100)))
    } catch {}
  }
  // id → { section, body, head, title (set by the plugin), sign }
  const panels = new Map()
  const area = () => {
    let box = document.getElementById('plugin-panels')
    if (!box) {
      box = el('div', { id: 'plugin-panels', class: 'plugin-panels' })
      const right = document.getElementById('right')
      // Under 状态, above 上一轮.
      const first = right?.querySelector('section.panel')
      if (first) first.after(box)
      else right?.append(box)
    }
    return box
  }
  function setFolded(id, on) {
    const panel = panels.get(id)
    if (on) folded.add(id)
    else folded.delete(id)
    keepFolded()
    if (!panel) return
    panel.body.hidden = on
    panel.fold.textContent = on ? t`展开` : t`收起`
    panel.fold.setAttribute('aria-expanded', String(!on))
  }

  let drawing = 0
  /** The panels for `chat`: one for each plugin on that has one; none without a chat. */
  async function refresh(chat) {
    const run = ++drawing
    const wanted = chat ? getPlugins().filter(plugin => pluginRunnable(plugin) && plugin.pages?.panel) : []
    for (const [id, panel] of panels) {
      if (wanted.some(plugin => plugin.id === id)) continue
      panel.section.remove()
      panels.delete(id)
    }
    for (const plugin of wanted) {
      // Made again for another chat, or a new version, or what it may do changed.
      const sign = JSON.stringify([chat.id, plugin.updatedAt ?? plugin.installedAt, plugin.uses, plugin.hosts])
      if (panels.get(plugin.id)?.sign === sign) continue
      const html = await pageHtml(plugin, 'panel').catch(() => '')
      if (run !== drawing) return
      panels.get(plugin.id)?.section.remove()
      const title = el('span', { text: plugin.pages.panel.title || plugin.name, title: t`插件「${plugin.name}」的面板` })
      const fold = el('button', { type: 'button', class: 'btn small ghost', onclick: () => setFolded(plugin.id, !folded.has(plugin.id)) })
      const body = el('div', { class: 'plugin-panel-body' }, [frameOf(plugin, html)])
      const section = el('section', { class: 'panel plugin-panel', 'data-plugin': plugin.id }, [
        el('div', { class: 'panel-head' }, [title, el('span', { class: 'panel-tools' }, [fold])]),
        body,
      ])
      area().append(section)
      panels.set(plugin.id, { section, body, fold, title, sign })
      setFolded(plugin.id, folded.has(plugin.id))
    }
    document.getElementById('plugin-panels')?.toggleAttribute('hidden', !panels.size)
  }

  /** CicaTavern.panel from one of the plugin's frames: open (unfolded), close (folded), or its title. */
  function panel(id, action, text) {
    const shown = panels.get(id)
    if (!shown) return false
    if (action === 'open') {
      setFolded(id, false)
      shown.section.scrollIntoView({ block: 'nearest' })
    } else if (action === 'close') setFolded(id, true)
    else if (action === 'title') shown.title.textContent = String(text ?? '').slice(0, 30) || (getPlugins().find(one => one.id === id)?.name ?? '')
    return true
  }

  return { open, refresh, panel, openPage: guard(openPage) }
}

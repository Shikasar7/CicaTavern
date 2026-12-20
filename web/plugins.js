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
import { dropFile, moreLines } from '/workshop.js'
import { fileKind, IMPORTED_HERE, kindNames, notHere } from '/shared/file-kind.js'
import { ABILITIES, abilityWords, wordsOf } from '/shared/abilities.js'
import { pluginNoteForAi } from '/shared/kit-links.js'

const ICON_CLOSE = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="m5 5 10 10M15 5 5 15"/></svg>'
// The panels the player folded, by plugin id, on this device.
const FOLDED_KEY = 'agentTavernPluginPanelsFolded'

/** What a plugin may do, as the window lists it (shared/abilities.js): { code: words }. */
export const PLUGIN_USES = () => {
  const all = abilityWords({ t })
  return Object.fromEntries(ABILITIES.map(code => [code, wordsOf(code, all).words]))
}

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

// Said to the player as it is, not an error of the app's (guard writes those down).
const plain = message => Object.assign(new Error(message), { status: 400 })

const base64Of = file => new Promise((resolve, reject) => {
  const reader = new FileReader()
  reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '')
  reader.onerror = () => reject(reader.error)
  reader.readAsDataURL(file)
})

/**
 * @param deps - { api, el, toast, guard, getPlugins() (the list as the global scripts' view has it), getChat(),
 *   frameContext(owner): what a frame of the plugin's has, onChanged(view): the global scripts changed (app.js),
 *   openPermissions(plugin), openWorkshop(), publish(id), saveFile(name, text, message), copyText(text), appVersion() }
 */
export function initPlugins({ api, el, toast, guard, overlayAccess, getPlugins, getChat, frameContext, onChanged, openPermissions, openWorkshop, publish, saveFile, forgetData = async () => {}, copyText = text => navigator.clipboard.writeText(String(text)), appVersion = () => '' }) {
  // Its frames' owner: its id (the reviewer's 6 on 51e5c05), never its name.
  const ownerOf = plugin => `plugin:${plugin.id}`
  const changed = async () => onChanged(await api('/api/global-scripts'))

  // ─── the window ───────────────────────────────────────────────────────
  let dialog = null
  let list = null

  const picker = el('input', { type: 'file', accept: '.json,application/json', hidden: true })
  // Whose 从文件更新… it was opened by; null for 从文件安装….
  let pickFor = null
  const pickFile = (plugin = null) => {
    pickFor = plugin
    picker.click()
  }
  picker.addEventListener('change', guard(async () => {
    const file = picker.files?.[0]
    picker.value = ''
    if (file) await takeFile(file, { target: pickFor })
  }))

  /**
   * A plugin file read in (从文件安装…, 从文件更新…, dropped on a row, the window or 导入: all of them here). One it may be
   * a new version of is asked about first, never replaced by itself; `target`: the plugin it is to replace, whatever it
   * is called, asked about too. → null (nothing done), or { name, line, actions }: what was done in words, and what can
   * follow (撤销, 发布更新…), as it was said in a toast unless `quiet` (several files dropped at once: app.js says it all).
   */
  async function takeFile(file, { target = null, quiet = false } = {}) {
    let json = null
    try {
      json = JSON.parse(await file.text())
    } catch {}
    const kind = fileKind(json)
    if (kind !== 'plugin') {
      const what = kindNames({ t })[kind]
      if (target) throw plain(what ? t`「${file.name}」是${what}，不是插件。「${target.name}」没有动` : t`「${file.name}」不是插件文件。「${target.name}」没有动`)
      throw plain(IMPORTED_HERE.includes(kind) ? t`「${file.name}」是${what}，不是插件：把它拖进窗口，或点左上角的「导入」` : notHere({ t, kind, name: file.name }))
    }
    const upload = { filename: file.name, data: await base64Of(file) }
    const { matches, capacity, name, problems } = await api('/api/plugins/import', { method: 'POST', body: { ...upload, check: true, capacity: true, ...(target ? { replace: target.id } : {}) } })
    // Asked first only where its size is worth a look: more than older versions take (extended), or close to a limit
    // (near). A small plugin goes straight in (it comes in switched off anyway).
    const size = [capacity?.extended || capacity?.near ? capacity.text : '', ...(problems ?? [])].filter(Boolean).join('\n')
    const large = capacity?.extended || capacity?.near
    if (!matches.length && large && !confirm(`${size}\n\n${t`安装这个插件？`}`)) return null
    const choice = matches.length ? await askReplace({ name, matches, size, target }) : 'copy'
    if (choice === null) return null
    const replace = choice === 'copy' ? '' : choice
    const saved = await api('/api/plugins/import', { method: 'POST', body: { ...upload, ...(replace ? { replace } : {}) } })
    await changed()
    await renderList()
    const renamed = replace && saved.was !== saved.name
    let line = !replace ? t`装上了插件「${saved.name}」：先关着，看过它能做什么再打开`
      : saved.turnedOff ? (renamed ? t`「${saved.was}」换成了「${saved.name}」，设置和数据都留着；新版能做的事变多了，先关着，看过再打开` : t`已替换「${saved.name}」，设置和数据都留着；新版能做的事变多了，先关着，看过再打开`)
        : renamed ? t`「${saved.was}」换成了「${saved.name}」，设置、开关和数据都留着` : t`已替换「${saved.name}」，设置、开关和数据都留着`
    const actions = replace ? [
      ...(saved.backup ? [{ text: t`撤销`, run: guard(() => undoReplace(saved)) }] : []),
      ...(saved.published ? [{ text: t`发布更新…`, run: () => { dialog?.close(); publish(saved.id) } }] : []),
    ] : []
    // A part of its `release` written wrong: passed over, and said.
    if (saved.problems?.length) line = [line, ...saved.problems].join('\n')
    if (!quiet) toast(line, actions.length ? 15000 : 6000, { actions })
    return { name: saved.name, line, actions }
  }

  /** 撤销 a replacement: the version before it back, with its name, switch and permissions. */
  async function undoReplace({ id, backup }) {
    const back = await api(`/api/plugins/${id}/undo`, { method: 'POST', body: { backup } })
    await changed()
    await renderList()
    toast(back.on ? t`已换回「${back.name}」，开着` : t`已换回「${back.name}」，关着`)
  }

  /**
   * A new version of a plugin here: → the id it replaces, 'copy' (another one beside it), or null (closed). As a card's
   * is asked about (app.js askReplace). `target`: picked by the player (从文件更新…), so there is no copy to offer.
   */
  function askReplace({ name, matches, size, target }) {
    return new Promise(resolve => {
      let answer = null
      const box = el('dialog', { class: 'dialog ask-replace plugin-replace', 'aria-labelledby': 'plugin-replace-title' })
      const pick = value => () => {
        answer = value
        box.close()
      }
      const [first] = matches
      const several = matches.length > 1
      const same = !several && first.name === name
      const kept = one => {
        const more = moreLines(one.more)
        return [
          el('span', { text: more.length ? t`设置和存的数据都留着。新版能做的事多了下面几样，换上后先关着，允许过的权限也会重新问：` : one.on ? t`设置、权限和存的数据都留着，照旧开着。` : t`设置、权限和存的数据都留着，照旧关着。` }),
          more.length ? el('ul', { class: 'ask-replace-more' }, more.map(text => el('li', { text }))) : null,
        ].filter(Boolean)
      }
      const choice = (label, notes, value, primary) => el('button', { type: 'button', class: `ask-replace-choice${primary ? ' primary' : ''}`, onclick: pick(value) }, [el('b', { text: label }), ...notes])
      box.append(...[
        el('h2', { id: 'plugin-replace-title', text: several ? t`「${name}」是哪一个的新版？` : same ? t`已经装过「${name}」` : t`用「${name}」换掉「${first.name}」？` }),
        size ? el('pre', { class: 'hint', style: 'white-space:pre-wrap', text: size }) : null,
        el('div', { class: 'ask-replace-choices' }, [
          ...matches.map((one, i) => choice(several ? t`替换「${one.name}」` : same ? t`替换旧的` : t`替换，名字改成「${name}」`, kept(one), one.id, !i)),
          target ? null : choice(t`另装一份`, [el('span', { text: t`多出一个新插件，设置从头开始，旧的不动。` })], 'copy'),
        ].filter(Boolean)),
        el('div', { class: 'row end' }, [el('button', { type: 'button', class: 'btn small', text: t`取消`, onclick: pick(null) })]),
      ].filter(Boolean))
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
          el('button', { type: 'button', class: 'btn small', text: t`从文件安装…`, title: t`别人发给你的插件文件（.json）。从文件装的插件没有经过审核`, onclick: () => pickFile() }),
          picker,
        ]),
        list,
        el('p', { class: 'hint', text: t`「未审核」：没有经过官方源的人工读代码，比如从第三方源或文件装的。它能做的事照样只限写明的那些，但写明的事它会怎么用，没有人替你看过。` }),
      )
    }
    await renderList()
    if (!dialog.open) dialog.showModal()
  }

  async function manageStorage(plugin) {
    const request = (op, options = {}) => api(`/api/plugins/${plugin.id}/storage-manage`, { method: 'POST', body: { op, ...options } })
    const box = el('dialog', { class: 'dialog plugin-replace' })
    const button = (text, run) => el('button', { class: 'btn small', type: 'button', text, onclick: guard(run) })
    const show = ({ used, limit, local, batch, readOnly, expanded, revision }) => {
      box.replaceChildren(
        el('h2', { text: t`插件数据：${plugin.name}` }),
        el('p', { text: t`共 ${used} / ${limit} 个 UTF-16 单位。localStorage：${local}（最多 50 万），所有对话分批数据：${batch}。` }),
        el('p', { class: 'hint', text: readOnly ? t`已超出当前额度。分批数据仍可读取、导出或删除，降到限额内再写。` : t`导出包含所有对话的插件数据，可能有隐私信息，请妥善保管。` }),
        el('div', { class: 'row' }, [
          button(expanded ? t`撤销扩容` : t`扩到 500 万`, async () => {
            if (!confirm(expanded ? t`恢复 50 万总额度？不会删除已有数据，超额时分批存储只读，可导出和删除。` : t`允许这个插件在本机合计保存 500 万个 UTF-16 单位？localStorage 上限不变。`)) return
            show(await request('grant', { expanded: !expanded, revision }))
          }),
          button(t`导出数据`, async () => {
            const data = await request('export')
            saveFile(`${plugin.name}.storage.json`, JSON.stringify({ format: 'cicatavern-plugin-storage', version: 1, plugin: plugin.id, ...data }), t`已导出插件数据`)
          }),
          button(t`清空分批数据`, async () => {
            if (confirm(t`删除这个插件在所有对话的分批数据？不能撤销。localStorage 不受影响。`)) show(await request('clear', { revision }))
          }),
          button(t`关闭`, () => box.close()),
        ]),
      )
    }
    // Its batch file damaged (the server's `damaged`): nothing to count or export, and the way out is here. 清空 keeps
    // the damaged file aside under another name (server/frame-storage.mjs) and the plugin starts with no batches.
    const showDamaged = message => box.replaceChildren(
      el('h2', { text: t`插件数据：${plugin.name}` }),
      el('p', { text: message }),
      el('div', { class: 'row' }, [
        button(t`清空分批数据`, async () => {
          if (confirm(t`清空这个插件的分批数据？坏文件会改名留在数据文件夹的 frame-storage 里，localStorage 不受影响。`)) show(await request('clear'))
        }),
        button(t`关闭`, () => box.close()),
      ]),
    )
    await request('usage').then(show, error => {
      if (error.code !== 'damaged') throw error
      showDamaged(error.message)
    })
    box.addEventListener('close', () => box.remove(), { once: true })
    document.body.append(box)
    box.showModal()
  }

  // The rows fold to their head (switch, name, badges) by default (the player's ask, 2026-12-08: long descriptions folded,
  // only the name shown); which are open is kept while the page is open, not saved.
  const openRows = new Set()

  /** 卸载, asked first. → whether it went. */
  async function uninstall(plugin) {
    if (!confirm(t`卸载插件「${plugin.name}」？脚本、页面、权限、localStorage 和所有对话的分批数据都会删除，请先导出需要的数据。`)) return false
    const gone = await api(`/api/plugins/${plugin.id}`, { method: 'DELETE' })
    // Its own, and what it kept under its name before, when the server let that go too.
    for (const owner of new Set([ownerOf(plugin), ...(Array.isArray(gone?.forgot) ? gone.forgot : [])])) await forgetData(owner).catch(() => {})
    // Its scripts' variables in this browser, by their key and by the one they had before (the reviewer's 2 on the
    // release-p0 merge). The server drops what they kept on chats the next time a chat's scripts run.
    // Its scripts are named 「<its name>/…」; a script of the player's under that name (one from before it could
    // not have it) keeps its own, as on the server (the reviewer's L3-c on e1f3ca7).
    forgetScriptVariables([`plugin/${plugin.id}/`, `global/${gone?.firstName || plugin.name}/`], (Array.isArray(gone?.keepScripts) ? gone.keepScripts : []).map(name => `global/${name}`))
    await changed()
    await renderList()
    toast(t`已卸载「${plugin.name}」`)
    return true
  }

  /**
   * The old copy of a plugin whose record its new version took over (发布页): switched off ('off') or uninstalled ('remove').
   */
  async function setAside(id, how) {
    const plugin = (await api('/api/plugins')).find(one => one.id === id)
    if (!plugin) return
    if (how === 'remove') return void await uninstall(plugin)
    if (plugin.on) await switchPlugin(api, plugin, false)
    await changed()
    await renderList()
  }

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
      plugin.published ? el('span', { class: 'chip quiet', title: plugin.published.itemId, text: t`投过 ${plugin.published.version}` }) : null,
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
        // 插件请求钩子 (plans/53): answered on this device only; the next turn goes by the new answer.
        may.includes('transport') ? el('p', { class: 'small row' }, [
          el('span', { text: plugin.transportGrant === 'allow' ? t`改写请求和回复：这台酒馆上允许了` : plugin.transportGrant === 'deny' ? t`改写请求和回复：这台酒馆上没有允许` : t`改写请求和回复：还没问过（下次发送时问）` }),
          el('button', { type: 'button', class: 'btn small ghost', text: plugin.transportGrant === 'allow' ? t`不允许` : t`允许`, onclick: guard(async () => {
            await api(`/api/plugins/${plugin.id}/transport`, { method: 'PUT', body: { decision: plugin.transportGrant === 'allow' ? 'deny' : 'allow' } })
            await renderList()
          }) }),
        ]) : null,
      ].filter(Boolean)),
      el('div', { class: 'row plugin-tools' }, [
        plugin.pages?.overlay ? el('button', { type: 'button', class: 'btn small', text: t`悬浮窗权限`, disabled: !pluginRunnable(plugin), onclick: () => overlayAccess?.(plugin.id) }) : null,
        plugin.pages?.settings ? el('button', { type: 'button', class: 'btn small', text: t`设置页`, disabled: !pluginRunnable(plugin), title: pluginRunnable(plugin) ? '' : t`打开插件后才能用`, onclick: guard(() => openPage(plugin.id)) }) : null,
        plugin.from === 'file' ? el('button', { type: 'button', class: 'btn small ghost', text: t`从文件更新…`, title: t`用一个新版的插件文件换掉这一个，设置和数据都留着。也可以把文件拖到这一行上`, onclick: () => pickFile(plugin) }) : null,
        el('button', { type: 'button', class: 'btn small ghost', text: t`数据与容量`, onclick: guard(() => manageStorage(plugin)) }),
        el('button', { type: 'button', class: 'btn small ghost', text: t`权限…`, title: t`这个插件能不能自己发送、调用模型、经 CicaTavern 联网：第一次用到时问一次，在这里改`, onclick: () => openPermissions(plugin) }),
        // For the author's agent (plans/55 第四节): what it is and where the kit is; nothing of the player's.
        el('button', { type: 'button', class: 'btn small ghost', text: t`复制给 AI 的说明`, title: t`复制一小段说明（插件名、应用版本、能力、最低版本、创作者工具包的地址），粘贴给你的编程助手。不含你的对话、Key 和数据`, onclick: guard(async () => {
          await copyText(pluginNoteForAi({ t }, plugin, appVersion(), uses))
          toast(t`已复制：粘贴给你的编程助手`)
        }) }),
        el('button', { type: 'button', class: 'btn small ghost', text: t`导出`, onclick: guard(async () => {
          const file = await api(`/api/plugins/${plugin.id}/file`)
          saveFile(`${plugin.name}.cicaplugin.json`, JSON.stringify(file, null, 2), t`已导出插件「${plugin.name}」`)
        }) }),
        plugin.from === 'file' ? el('button', { type: 'button', class: 'btn small ghost', text: plugin.published ? t`发布更新…` : t`发布到工坊…`, onclick: () => { dialog.close(); publish(plugin.id) } }) : null,
        el('button', { type: 'button', class: 'btn small ghost', text: t`卸载`, onclick: guard(() => uninstall(plugin)) }),
      ].filter(Boolean)),
    ].filter(Boolean))])
    fold.inert = !open
    item.append(head, fold)
    if (plugin.from === 'file') dropFile(item, guard(file => takeFile(file, { target: plugin })))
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
    const frame = htmlFrame(html, { ...frameContext(ownerOf(plugin)), plugin: true, pluginPalette: html.includes('--cica-'), hosts: plugin.hosts ?? [], scriptsOff: !pluginRunnable(plugin) })
    frame.classList.add('plugin-frame')
    // Made at once, not when it comes near the screen: a folded panel's code keeps running as a script's does.
    frame.removeAttribute('loading')
    return frame
  }

  // ─── the settings page ────────────────────────────────────────────────
  let pageDialog = null
  let unsaved = false
  function setDirty(id, frame, dirty) {
    const open = pageDialog?.querySelector('.plugin-page-body iframe')
    if (!pageDialog?.open || !open || open.dataset.frame !== frame || open.dataset.card !== 'plugin:' + id) return false
    unsaved = dirty === true
    return true
  }
  const mayClosePage = () => !unsaved || confirm(t`插件里有未保存的修改。放弃修改并关闭吗？`)
  async function openPage(id) {
    const plugin = getPlugins().find(one => one.id === id)
    if (!plugin?.pages?.settings) throw new Error(t`这个插件没有设置页`)
    if (!pluginRunnable(plugin)) throw new Error(t`「${plugin.name}」关着：打开后才能用它的设置页`)
    const html = await pageHtml(plugin, 'settings')
    pageDialog = pageDialog ?? document.body.appendChild(el('dialog', { class: 'dialog plugin-page' }))
    if (pageDialog.open && !mayClosePage()) return
    unsaved = false
    const memoryPage = ['system', 'transport', 'messages'].every(code => plugin.uses?.includes(code))
    pageDialog.replaceChildren(
      el('form', { method: 'dialog', class: 'preset-close' }, [el('button', { class: 'btn ghost icon', 'aria-label': t`关闭`, html: ICON_CLOSE })]),
      el('h2', { text: memoryPage ? plugin.name : plugin.pages.settings.title || t`「${plugin.name}」的设置` }),
      ...(memoryPage ? [] : [el('p', { class: 'hint', text: t`这一页是插件「${plugin.name}」自己的：它存的设置只在它自己那里，不会改应用的设置。` })]),
      el('div', { class: 'plugin-page-body' }, [frameOf(plugin, html)]),
    )
    // Closed, its frame goes: what it saved is in its own storage.
    pageDialog.oncancel = pageDialog.onsubmit = event => {
      if (!mayClosePage()) event.preventDefault()
    }
    pageDialog.onclose = () => {
      if (pageDialog.open) return
      unsaved = false
      pageDialog.querySelector('.plugin-page-body')?.replaceChildren()
    }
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

  return { open, refresh, panel, takeFile, setAside, setDirty, openPage: guard(openPage) }
}

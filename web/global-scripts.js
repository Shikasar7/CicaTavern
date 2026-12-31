// @ts-check
// 酒馆助手脚本 (设置 → 写作): the player's own Tavern Helper scripts, what Tavern Helper keeps in its 全局脚本库
// (server/global-scripts.mjs). A script file exported from Tavern Helper is imported here, one script or a folder of
// them; each comes in switched off, as Tavern Helper imports them, and once switched on runs in every chat, before
// the preset's and the card's scripts (web/card-scripts.js, server/card-scripts.mjs). Each can be read before it is
// switched on, and taken out. web/app.js loads this file when the window is first opened.
import { t } from '/i18n.js'
import { scriptWhere } from '/presets.js'
import { runsOnPage } from '/shared/th-api.js'

const ICON_CLOSE = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="m5 5 10 10M15 5 5 15"/></svg>'
// A script's text shown at most (a bundled one is megabytes).
const SHOWN_CHARS = 200_000

let dialog = null

const base64Of = file => new Promise((resolve, reject) => {
  const reader = new FileReader()
  reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '')
  reader.onerror = () => reject(reader.error)
  reader.readAsDataURL(file)
})

/**
 * @param deps - { api, el, toast, guard, onChanged(view) after a change (the open chat starts them anew),
 *   openPermissions(name) (one global script's 权限), forgetData(owner) (what its frames kept in this browser) }
 */
export async function openGlobalScripts({ api, el, toast, guard, onChanged, openPermissions, forgetData = /** @type {(owner: string) => Promise<void>} */ (async () => {}) }) {
  dialog = dialog ?? (document.body.appendChild(el('dialog', { class: 'dialog blockwords global-scripts', 'aria-label': t`酒馆助手脚本` })))
  let view = await api('/api/global-scripts')
  const list = el('ul', { class: 'pscript-list' })

  const changed = next => {
    view = next
    onChanged(next)
    renderList()
  }

  const picker = el('input', { type: 'file', accept: '.json,application/json', multiple: true, hidden: true })
  picker.addEventListener('change', guard(async () => {
    const files = [...(picker.files ?? [])]
    picker.value = ''
    let added = 0
    let replaced = 0
    const renamed = []
    for (const file of files) {
      try {
        const answer = await api('/api/global-scripts', { method: 'POST', body: { filename: file.name, data: await base64Of(file) } })
        added += answer.added
        replaced += answer.replaced
        renamed.push(...(Array.isArray(answer.renamed) ? answer.renamed : []))
        view = answer
      } catch (error) {
        toast(t`「${file.name}」没有导入：${error.message}`, 8000)
      }
    }
    if (!added && !replaced) return
    changed(view)
    toast(replaced
      ? t`导入了 ${added + replaced} 个脚本，其中 ${replaced} 个替换了同名的旧版；替换的和新加的都先关着，看过代码再勾上才运行`
      : t`导入了 ${added} 个脚本：和酒馆助手一样先关着，看过没问题再勾上`, 6000)
    // One named as a plugin (or one of its scripts) is: put in under a name of its own.
    if (renamed.length) toast(t`和插件重名，改了名字导入：${renamed.map(one => t`「${one.from}」→「${one.to}」`).join(t`；`)}`, 9000)
  }))

  /** One script's text, read when its row is opened. */
  function codeView(index, name) {
    const pre = el('pre', { class: 'gs-code', text: t`正在读取…` })
    const box = el('details', { class: 'gs-code-box' }, [el('summary', { text: t`查看代码` }), pre])
    box.addEventListener('toggle', guard(async () => {
      if (!box.open || box.dataset.read) return
      box.dataset.read = '1'
      const script = await api(`/api/global-scripts/${index}?name=${encodeURIComponent(name)}`)
      const text = script.content.length > SHOWN_CHARS ? `${script.content.slice(0, SHOWN_CHARS)}\n…` : script.content
      pre.textContent = text || t`（空的）`
    }))
    return box
  }

  function renderList() {
    const items = view.helperList ?? []
    list.replaceChildren(...(items.length ? items.map((item, index) => {
      const runs = item.kind === 'hooks' || runsOnPage(item)
      const name = item.name || t`（没有名字）`
      // A plugin's script (web/plugins.js) is switched, asked and taken out with its plugin, not here.
      const ofPlugin = Boolean(item.plugin)
      const box = el('input', { type: 'checkbox', class: 'switch', checked: item.on, disabled: !runs || ofPlugin, 'aria-label': name })
      // The row already shows it: the list is not drawn again (a code view open stays open).
      box.addEventListener('change', guard(async () => {
        view = await api('/api/global-scripts', { method: 'PUT', body: { helpers: [{ index, name: item.name ?? '', on: box.checked }] } })
        onChanged(view)
      }))
      const remove = el('button', {
        type: 'button', class: 'btn small ghost', text: t`删除`,
        onclick: guard(async () => {
          if (!confirm(t`删除全局脚本「${name}」？`)) return
          changed(await api('/api/global-scripts', { method: 'PUT', body: { remove: index, name: item.name ?? '' } }))
          // What its frames kept in this browser goes too (the server's copy went with it).
          await forgetData(`global:${item.name ?? ''}`).catch(() => {})
        }),
      })
      return el('li', { class: 'pscript' }, [
        el('div', { class: 'gs-head' }, [
          el('label', { class: 'pscript-head' }, [box, el('span', { class: 'pscript-name', text: name })]),
          // What this one may do (自己发送、调用模型、联网): each script its own.
          ofPlugin ? null : el('button', { type: 'button', class: 'btn small ghost', text: t`权限…`, title: t`这个脚本能不能自己发送、调用模型、经 CicaTavern 联网：第一次用到时问一次，在这里改`, onclick: () => openPermissions(item.name ?? '') }),
          ofPlugin ? null : remove,
        ].filter(Boolean)),
        ofPlugin ? el('div', { class: 'hint', text: t`插件的脚本：在 设置 → 更多 → 插件 里开关、改权限和卸载` }) : null,
        el('div', { class: 'hint', text: scriptWhere(item) }),
        item.about ? el('div', { class: 'hint gs-about', text: t`作者说明：${item.about}` }) : null,
        codeView(index, item.name ?? ''),
      ].filter(Boolean))
    }) : [el('li', { class: 'hint', text: t`还没有导入脚本。` })]))
  }

  dialog.replaceChildren(
    el('form', { method: 'dialog', class: 'preset-close' }, [el('button', { class: 'btn ghost icon', 'aria-label': t`关闭`, html: ICON_CLOSE })]),
    el('h2', { text: t`酒馆助手脚本` }),
    el('p', { class: 'hint', text: t`酒馆助手「脚本库」里的全局脚本：从酒馆助手导出的脚本文件（一个脚本，或一个文件夹）在这里导入，开着的在所有对话里运行，先于预设和角色卡自己的脚本。和酒馆助手一样，导入后先关着：看过是什么、信得过再勾上。` }),
    el('div', { class: 'row' }, [
      el('button', { type: 'button', class: 'btn small primary', text: t`导入脚本文件…`, onclick: () => picker.click() }),
      picker,
    ]),
    list,
    el('p', { class: 'hint', text: t`预设和角色卡里带的脚本不用在这里导入：它们跟着预设、角色卡一起进来，在「预设」和「检查这张卡」里开关。同名的脚本再导入一次，替换成新版。` }),
    el('p', { class: 'hint', text: t`脚本在各自隔离的框架里运行，能用的和预设、角色卡的脚本一样：改 SillyTavern 自己页面、直接调 SillyTavern 后台接口的部分用不了；新建、切换、删除预设的函数这里也没有，靠它们更新预设的脚本用不了，要更新预设，下载新版预设文件重新导入就行。从网址加载的脚本，要在 设置 → 更多 → 隐私与网络 里开着「加载酒馆助手脚本库」才运行。` }),
  )
  renderList()
  if (!dialog.open) dialog.showModal()
}

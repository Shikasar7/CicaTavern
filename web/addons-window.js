// @ts-check
// 设置 → 更多 → 官方附加包 (server/addons.mjs): what is installed, its switch, what it says of itself, taking it out; and
// the window that installs one from a .cicaaddon file, which says first what the player should know of it. An extension
// (扩展) is anybody's code in this page; an add-on is the app's own makers', runs on the computer, and is the same for
// every page that is open to it.
import { t } from '/i18n.js'

const ICON_CLOSE = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="m5 5 10 10M15 5 5 15"/></svg>'
const RELEASES = 'https://github.com/Shikasar7/CicaTavern/releases'
// While one is still finding out what it has (its models, right after it was installed).
const LOOK_MS = 1500

/** @param {Blob} file @returns {Promise<string>} */
const base64Of = file => new Promise((resolve, reject) => {
  const reader = new FileReader()
  reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '')
  reader.onerror = () => reject(reader.error)
  reader.readAsDataURL(file)
})

/** @param {any} deps - { api, el, toast, guard, modelsChanged(): the model lists read again } */
export function initAddonsWindow({ api, el, toast, guard, modelsChanged }) {
  /** @type {any} */
  let dialog = null
  /** @type {any} */
  let body = null
  /** @type {any} */
  let timer = null
  // Which drawing of the list is the latest: an answer asked for before it is of how things were.
  let drawn = 0
  const picker = el('input', { type: 'file', accept: '.cicaaddon', hidden: true })
  picker.addEventListener('change', guard(async () => {
    const [file] = picker.files
    picker.value = ''
    if (file) await installFile(file)
  }))

  /** `work` with the window's buttons off meanwhile. @param {any} box @param {() => Promise<any>} work */
  async function held(box, work) {
    const buttons = [...box.querySelectorAll('button, input')].filter(one => !one.disabled)
    for (const one of buttons) one.disabled = true
    try {
      return await work()
    } finally {
      for (const one of buttons) one.disabled = false
    }
  }

  // ─── Installing ─────────────────────────────────────────────────────

  /** A .cicaaddon read in: what it is and what comes with using it, then one button. @param {File} file */
  async function installFile(file) {
    const data = await base64Of(file)
    const found = await api('/api/addons/inspect', { method: 'POST', body: { data } })
    const { here } = found
    const box = el('dialog', { class: 'dialog extension-dialog addon-install', 'aria-label': found.name })
    let working = false
    box.addEventListener('cancel', (/** @type {Event} */ event) => { if (working) event.preventDefault() })
    box.addEventListener('close', () => box.remove())
    const agree = el('input', { type: 'checkbox' })
    const go = el('button', { type: 'button', class: 'btn small primary', disabled: true, text: here ? t`更新` : t`安装` })
    agree.addEventListener('change', () => { go.disabled = !agree.checked })
    go.addEventListener('click', guard(async () => {
      working = true
      let view
      try {
        view = await held(box, () => api('/api/addons', { method: 'POST', body: { data } }))
      } finally {
        working = false
      }
      box.close()
      modelsChanged()
      const made = view.items.find((/** @type {any} */ item) => item.id === view.item)
      if (!made.failed) toast(view.updated ? t`附加包「${made.name}」更新到了 ${made.release}` : t`装好了附加包「${made.name}」`)
      await open(view)
    }))
    box.append(...[
      el('h2', { text: here ? t`更新附加包「${found.name}」` : t`安装附加包「${found.name}」` }),
      el('p', { class: 'extension-from', text: t`CicaTavern 官方发布，签名核对过。版本 ${found.release}` }),
      here ? el('p', { class: 'hint', text: here.same ? t`装着的就是这一版，会重新装一次。` : t`现在装着的是 ${here.release}。` }) : null,
      el('p', { class: 'extension-about', text: found.about }),
      el('h3', { text: t`用之前要知道` }),
      el('ul', { class: 'extension-uses' }, found.notice.map((/** @type {string} */ text) => el('li', { text }))),
      el('label', { class: 'check-row' }, [agree, el('span', { text: t`我看过了，知道会这样` })]),
      el('div', { class: 'row end' }, [el('button', { type: 'button', class: 'btn small', text: t`取消`, onclick: () => box.close() }), go]),
    ].filter(Boolean))
    document.body.append(box)
    box.showModal()
  }

  // ─── The list ───────────────────────────────────────────────────────

  /** @param {any} item @param {boolean} local - this page is on the computer that runs them. */
  function row(item, local) {
    const flip = el('input', { type: 'checkbox', class: 'switch', checked: item.on, disabled: !local, 'aria-label': item.name })
    flip.addEventListener('change', guard(async () => {
      const on = flip.checked
      let view
      try {
        view = await held(dialog, () => api(`/api/addons/${item.id}`, { method: 'PUT', body: { on } }))
      } catch (error) {
        flip.checked = !on
        throw error
      }
      modelsChanged()
      render(view)
    }))
    const notes = el('details', {}, [el('summary', { text: t`用之前要知道的` }), el('ul', { class: 'extension-uses' }, item.notice.map((/** @type {string} */ text) => el('li', { text })))])
    const said = item.failed ? t`没能启动：${item.failed}` : item.status?.text ?? ''
    return el('li', { class: `plugin extension${item.on ? ' on' : ''}`, 'data-addon': item.id }, [
      el('label', { class: 'extension-head' }, [flip, el('span', { class: 'pscript-name', text: item.name }), item.release ? el('span', { class: 'chip quiet', text: item.release }) : null].filter(Boolean)),
      item.about ? el('p', { class: 'hint plugin-about', text: item.about }) : null,
      said ? el('p', { class: item.failed || !(item.status.ok || item.status.working) ? 'extension-note' : 'hint', role: 'status', text: said }) : null,
      item.notice.length ? notes : null,
      local ? el('div', { class: 'row plugin-tools' }, [
        item.on && (item.canCheck || item.failed) ? el('button', { type: 'button', class: 'btn small', text: t`重新检查`, onclick: guard(async () => {
          const view = await held(dialog, () => api(`/api/addons/${item.id}/check`, { method: 'POST' }))
          modelsChanged()
          render(view)
        }) }) : null,
        el('button', { type: 'button', class: 'btn small ghost', text: t`卸载`, onclick: guard(async () => {
          if (!confirm(t`卸载附加包「${item.name}」？它存的东西一起删掉。你的对话都在，用它写的对话要换一个模型才能接着写。`)) return
          const view = await held(dialog, () => api(`/api/addons/${item.id}`, { method: 'DELETE' }))
          modelsChanged()
          if (view.left) toast(t`卸载了附加包「${item.name}」，但它用的程序里还有 ${view.left} 个会话没能删除。`, 8000)
          else toast(t`卸载了附加包「${item.name}」`)
          render(view)
        }) }),
      ].filter(Boolean)) : null,
    ].filter(Boolean))
  }

  /** @param {any} view */
  function render(view) {
    const { items, local } = view
    drawn++
    dialog.querySelector('.addons-get').hidden = !local
    dialog.querySelector('.addons-there').hidden = local
    // What was unfolded stays so.
    const unfolded = new Set([...body.querySelectorAll('[data-addon]')].filter(one => one.querySelector('details')?.open).map(one => one.dataset.addon))
    body.replaceChildren(items.length ? el('ul', { class: 'plugin-list' }, items.map((/** @type {any} */ item) => row(item, local))) : el('p', { class: 'extension-empty', text: t`还没有装附加包。` }))
    for (const one of body.querySelectorAll('[data-addon]')) if (unfolded.has(one.dataset.addon) && one.querySelector('details')) one.querySelector('details').open = true
    clearTimeout(timer)
    if (items.some((/** @type {any} */ item) => item.status?.working)) timer = setTimeout(follow, LOOK_MS)
  }
  /** The open window as things are now. */
  async function follow() {
    clearTimeout(timer)
    if (!dialog?.open) return
    const before = drawn
    const view = await api('/api/addons').catch(() => null)
    if (drawn !== before) return
    // Asked again where there was no answer.
    if (!view && dialog.open) timer = setTimeout(follow, LOOK_MS * 4)
    // Not under a button being pressed: the answer to that draws it.
    if (view && dialog.open && !dialog.querySelector('.plugin-tools button:disabled')) render(view)
  }

  /** @param {any} [view] */
  async function open(view = null) {
    if (!dialog) {
      dialog = document.body.appendChild(el('dialog', { class: 'dialog plugins-dialog extensions-dialog addons-dialog', 'aria-label': t`官方附加包` }))
      dialog.addEventListener('close', () => clearTimeout(timer))
      body = el('div', { class: 'extensions-list' })
      dialog.append(
        el('form', { method: 'dialog', class: 'preset-close' }, [el('button', { class: 'btn ghost icon', 'aria-label': t`关闭`, html: ICON_CLOSE })]),
        el('h2', { text: t`官方附加包` }),
        el('p', { class: 'hint', text: t`CicaTavern 官方另外发布的功能，不是每个人都用得上，所以不放在应用里。只能装官方签过名的文件。装在运行 CicaTavern 的这台电脑上，更新应用后还在；不进备份，也不随多端同步。` }),
        el('p', { class: 'extension-note addons-there', text: t`这台设备只能看。安装、开关和卸载要在运行 CicaTavern 的那台电脑上做。` }),
        el('div', { class: 'row addons-get' }, [
          el('button', { type: 'button', class: 'btn small primary', text: t`从文件安装…`, title: t`附加包文件的后缀是 .cicaaddon，也可以直接拖进窗口`, onclick: () => picker.click() }),
          el('a', { class: 'btn small', href: RELEASES, target: '_blank', rel: 'noopener noreferrer', text: t`去发布页找 ↗` }),
          picker,
        ]),
        body,
      )
    }
    render(view ?? (await api('/api/addons')))
    if (!dialog.open) dialog.showModal()
  }

  return { open, installFile, follow }
}

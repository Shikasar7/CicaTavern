// @ts-check
// 隐私与网络: the connections nobody configured, and their switches. The public
// builds (features.privacyNotice) list them once at the first start, before
// any of them is made: until then the page loads no card library and the update
// check waits (server/http.mjs). Settings → 更多 →「隐私与网络」 changes them
// later. The body font is on this device (web/fonts), no connection.
import { t } from '/i18n.js'

/** What CicaTavern connects to, for the notice and the settings page. */
export function connectionList(el, { updates, sources }) {
  return el('ul', { class: 'privacy-list' }, [
    el('li', { text: t`模型、画图和朗读：只连你自己添加的服务，内容只发给你填的那家。` }),
    sources?.length ? el('li', { text: t`小修复：从 ${sources.join(', ')} 下载展示资源，可在更新设置关闭。` }) : null,
    updates ? el('li', { text: t`检查更新：最多 6 小时一次，问 GitHub 或国内镜像 cnb.cool，只发版本号。` }) : null,
    el('li', { text: t`酒馆助手脚本库：有些卡片界面要从 jsDelivr 等公共 CDN 加载组件。` }),
    el('li', { text: t`创意工坊：打开并同意后才连。登录、评论、投稿会连工坊的服务器。` }),
    el('li', { text: t`卡片里的网页内容可能从作者写的网址加载图片或字体。` }),
    el('li', { text: t`不收集使用数据，数据只存在你的设备上。` }),
    el('li', { text: t`本应用无任何商业推广，模型推荐用各家官方渠道。` }),
  ])
}

/**
 * The notice: shown once, before the first connection. → resolves when confirmed.
 * @param save - ({ cdnLibraries, autoCheck }) → stores them and marks the notice seen.
 */
export function showPrivacyNotice({ el, features, settings, autoCheck, contentAuto, save }) {
  return new Promise(resolve => {
    const box = (label, checked) => {
      const input = el('input', { type: 'checkbox', checked })
      return { input, row: el('label', { class: 'check-row' }, [input, label]) }
    }
    const updates = features.updates ? box(t`自动检查更新`, autoCheck !== false) : null
    const fixes = typeof contentAuto === 'boolean' ? box(t`自动接收小修复`, contentAuto && autoCheck !== false) : null
    const libraries = box(t`加载酒馆助手脚本库`, settings.cdnLibraries !== false)
    const dialog = el('dialog', { class: 'dialog privacy-notice' })
    const ok = el('button', { type: 'button', class: 'btn primary', text: t`好的，开始用` })
    dialog.append(
      el('h2', { text: t`开始之前：CicaTavern 会连哪些地方` }),
      connectionList(el, { updates: Boolean(features.updates), sources: features.contentUpdates }),
      el('p', { class: 'hint', text: t`不用配置也会连的这几项，可以现在关掉：` }),
      ...[updates, fixes, libraries].filter(Boolean).map(b => b.row),
      el('p', { class: 'hint', text: t`以后在 设置 → 更多 →「隐私与网络」里随时能改。` }),
      el('div', { class: 'row privacy-actions' }, [ok]),
    )
    // Esc does not skip it: the choice has to be made once. Closed any other way (the phone's Back closes the top
    // dialog, a second Esc in Chrome cannot be stopped), it opens again: the app waits for this answer to start.
    let confirmed = false
    dialog.addEventListener('cancel', event => event.preventDefault())
    dialog.addEventListener('close', () => {
      if (!confirmed) dialog.showModal()
    })
    ok.addEventListener('click', async () => {
      ok.disabled = true
      try {
        await save({ ...(fixes ? { contentAuto: fixes.input.checked } : {}), cdnLibraries: libraries.input.checked, autoCheck: updates ? updates.input.checked : undefined })
        confirmed = true
        dialog.close()
        dialog.remove()
        resolve()
      } catch (error) {
        ok.disabled = false
        ok.textContent = t`没保存成功：${error.message}，再点一次`
      }
    })
    document.body.append(dialog)
    dialog.showModal()
  })
}

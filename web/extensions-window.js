// @ts-check
// 设置 → 更多 → 扩展: what is installed, its switch on this device, its own settings, updating, going back to before it,
// deleting; and the window that installs one, read from a .cicaext file (dropped on the window, or picked) or from the
// workshop (web/workshop.js). What runs them is web/extensions.js.
import { t } from '/i18n.js'
import { sizeText } from '/backup.js'
import { sayNextTime } from '/extensions.js'
import { usesList } from '/extension-uses.js'

const ICON_CLOSE = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="m5 5 10 10M15 5 5 15"/></svg>'

const base64Of = file => new Promise((resolve, reject) => {
  const reader = new FileReader()
  reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '')
  reader.onerror = () => reject(reader.error)
  reader.readAsDataURL(file)
})
const whenText = at => new Date(at).toLocaleString([], { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })

/**
 * @param deps - { api, el, toast, guard, host (initExtensions()), openManual(place), openWorkshop(), openItem(id): the workshop,
 *   a page of it; changed(): after one was installed, deleted or brought back here, for the workshop's lists; busy(): whether a reply is being written here }
 */
export function initExtensionsWindow({ api, el, toast, guard, host, openManual, openWorkshop = () => {}, openItem = /** @type {(id: string) => unknown} */ (() => {}), changed = () => {} }) {
  let dialog = null
  let body = null
  let updating = null // the id 更新… was pressed on
  const query = `?device=${encodeURIComponent(host.device)}`
  const picker = el('input', { type: 'file', accept: '.cicaext,.zip', hidden: true })
  picker.addEventListener('change', guard(async () => {
    const [file] = picker.files
    picker.value = ''
    if (file) await installFile(file, updating)
  }))
  const pick = (id = null) => {
    updating = id
    picker.click()
  }

  const DOING = { install: () => t`正在存下现在的样子`, keep: () => t`正在存下现在的样子`, back: () => t`正在退回` }
  /** `work` with a line in `line` saying how far the server is with it. */
  async function withProgress(line, work) {
    const say = doing => {
      line.textContent = doing ? `${DOING[doing.what]?.() ?? ''}…${doing.total ? ` ${doing.done} / ${doing.total}` : ''}` : t`请稍等…`
    }
    say(null)
    let over = false
    const asking = (async () => {
      while (!over) {
        await new Promise(resolve => setTimeout(resolve, 400))
        if (!over) say(await api(`/api/extensions${query}`).then(view => view.doing).catch(() => null))
      }
    })()
    try {
      return await work()
    } finally {
      over = true
      line.textContent = ''
      asking.catch(() => {})
    }
  }

  /** A window that cannot be left while the server works. → { box, line, lock(on), close() } */
  function makeDialog(label, className = '') {
    const box = el('dialog', { class: `dialog extension-dialog ${className}`, 'aria-label': label })
    let locked = false
    box.addEventListener('cancel', event => { if (locked) event.preventDefault() })
    box.addEventListener('close', () => box.remove())
    document.body.append(box)
    return {
      box,
      lock(on) {
        locked = on
        for (const button of box.querySelectorAll('button')) button.disabled = on
      },
      close: () => box.close(),
    }
  }

  // ─── Installing ─────────────────────────────────────────────────────

  /**
   * The window that installs one: what it is, where from, what it uses, what it can do, one button.
   * @param found - { id, name, about, release, app, tested (tried on this version), access, hosts, facts: [text], here: the one
   *   installed ({ release, same }) or null, notes: [text] }
   * @param reviewed - from the workshop, where a person has read its code; else a file.
   * @param install - ({ snapshot }) → does it: → the list as it is after ({ items }), or null when the player stopped it.
   */
  function openInstall(found, { reviewed = false, install: put }) {
    const { box, lock, close } = makeDialog(found.name, 'extension-install')
    const line = el('p', { class: 'hint', role: 'status' })
    const { here } = found
    const go = el('button', { type: 'button', class: 'btn small primary', text: here ? t`更新并启用` : t`安装并启用` })
    const anyway = el('button', { type: 'button', class: 'btn small', text: t`仍然安装`, hidden: true })
    const install = async snapshot => {
      lock(true)
      let made
      try {
        made = await withProgress(line, () => put({ snapshot }))
      } catch (error) {
        lock(false)
        if (error.code !== 'snapshot-failed') throw error
        line.textContent = t`${error.message}。仍然安装的话，以后就不能退回到装它之前。`
        anyway.hidden = false
        return
      }
      if (!made) return lock(false)
      close()
      // In at once, unless this page was opened without them.
      if (!host.leftOut()) await host.start(made.items.find(item => item.id === found.id))
      if (dialog?.open) await render(made)
      if (host.leftOut()) toast(t`装好了「${found.name}」，这次页面没带扩展，下次打开时启用`)
      else if (made.stopped) toast(t`装好了「${found.name}」，下次带上扩展时运行`)
      else if (host.running(found.id)) toast(here ? t`「${found.name}」更新到 ${found.release} 了` : t`装好了「${found.name}」，已经启用`, 6000, { action: { text: t`管理扩展`, run: () => open() } })
    }
    go.addEventListener('click', guard(() => install(true)))
    anyway.addEventListener('click', guard(() => install(false)))
    box.append(...[
      el('h2', { text: here ? t`更新扩展「${found.name}」` : t`安装扩展「${found.name}」` }),
      found.about ? el('p', { class: 'extension-about', text: found.about }) : null,
      el('p', { class: 'hint', text: [
        here ? (here.same ? t`版本 ${found.release}，和现在装的一样` : t`版本 ${here.release} → ${found.release}`) : t`版本 ${found.release}`,
        ...found.facts,
        found.app.tested ? t`作者在 CicaTavern ${found.app.tested} 上测过` : t`作者没写在哪一版上测过`,
      ].join(t`；`) }),
      el('p', { class: 'extension-from', text: reviewed ? t`来自工坊，代码有人读过` : t`本地文件，没经过工坊审核` }),
      found.tested ? null : el('p', { class: 'extension-note', text: t`它没在这一版上测过，可能有些地方不对。` }),
      ...found.notes.map(text => el('p', { class: 'extension-note', text })),
      ...(found.access ? [el('h3', { text: reviewed ? t`它会用到什么` : t`它会用到什么（作者自己写的）` }), usesList(el, found)] : []),
      el('div', { class: 'extension-warning' }, [
        el('p', { text: t`它能做你在这个应用里能做的一切，包括读你的所有聊天、用掉和拿走你的 API 密钥。只装你信得过的人写的。` }),
      ]),
      el('p', { class: 'hint', text: t`装之前会先存下现在的对话、角色卡文字、世界书、预设和设置，出了问题可以退回。只在这台设备上启用，别的设备要各自打开。` }),
      line,
      el('div', { class: 'row end' }, [el('button', { type: 'button', class: 'btn small', text: t`取消`, onclick: close }), anyway, go]),
    ].filter(Boolean))
    box.showModal()
  }

  /** A .cicaext read in. `target`: the installed one it is to update. */
  async function installFile(file, target = null) {
    const data = await base64Of(file)
    const found = await api('/api/extensions/inspect', { method: 'POST', body: { data } })
    if (target && found.id !== target) throw Object.assign(new Error(t`「${file.name}」是另一个扩展「${found.name}」，不是它的新版本`), { status: 400 })
    openInstall({
      ...found, facts: [t`${found.files} 个文件，${sizeText(found.bytes)}`],
      notes: found.here?.workshop && !found.here.same ? [t`现在装的这一份来自工坊。换成这个文件以后，它不再跟着工坊更新。`] : [],
    }, {
      async install({ snapshot }) {
        const made = await api('/api/extensions', { method: 'POST', body: { data, device: host.device, snapshot } })
        changed()
        return made
      },
    })
  }

  /**
   * One of the workshop's. `item`: its page's; `replaces`: the one of its id here from elsewhere ({ name, release,
   * workshop }), or undefined; `also`: what comes in with it, in words; `put`: ({ device, snapshot }) → the workshop
   * installs it, null when stopped.
   */
  function installItem({ item, replaces, also = [], size }, put) {
    openInstall({
      id: item.extension.id, name: item.name, about: item.summary, release: item.version, app: { tested: item.extension.tested }, tested: true,
      access: item.access, hosts: item.hosts, facts: [size], here: null,
      notes: [
        ...(replaces ? [replaces.workshop ? t`会替换你装的「${replaces.name}」${replaces.release}，它们的编号相同。设置保留。` : t`会替换你从文件装的「${replaces.name}」${replaces.release}，设置保留。`] : []),
        ...also,
      ],
    }, {
      reviewed: true,
      install: async ({ snapshot }) => (await put({ device: host.device, snapshot }) ? api(`/api/extensions${query}`) : null),
    })
  }

  // ─── Going back ─────────────────────────────────────────────────────

  function openBack(item) {
    const { box, lock, close } = makeDialog(t`退回`, 'extension-back')
    const line = el('p', { class: 'hint', role: 'status' })
    const missed = snapshot => (snapshot.skipped.length ? el('p', { class: 'extension-note', text: t`当时有 ${snapshot.skipped.length} 样没能存下，退回时不会动它们：${snapshot.skipped.slice(0, 5).map(one => one.title || one.id).join(t`、`)}` }) : null)
    const go = async (undo, snapshot = true) => {
      lock(true)
      let answer
      try {
        answer = await withProgress(line, () => api(`/api/extensions/${item.id}/back`, { method: 'POST', body: { undo, snapshot, device: host.device } }))
      } catch (error) {
        lock(false)
        if (error.code !== 'snapshot-failed') throw error
        line.replaceChildren(t`${error.message}。`, el('button', { type: 'button', class: 'btn small', text: t`仍然退回（之后不能撤销）`, onclick: guard(() => go(undo, false)) }))
        return
      }
      const { failed, skipped, keyless } = answer.report
      const lines = [
        failed.length ? t`${failed.length} 样没能退回，还是现在的样子：${failed.slice(0, 5).map(one => t`${one.what}（${one.error}）`).join(t`、`)}` : '',
        skipped.length ? t`${skipped.length} 段对话的角色卡已经不在了，没有放回来：${skipped.slice(0, 5).map(one => one.what).join(t`、`)}` : '',
        keyless.length ? t`这些供应商的地址变过或者删过，密钥要重新填：${keyless.join(t`、`)}` : '',
      ].filter(Boolean)
      const words = undo ? t`已经回到退回之前的样子` : t`已经退回了。想撤销，到 设置 → 更多 → 扩展 里点「退回…」`
      if (lines.length) await host.openDialog({ title: words, body: el('ul', { class: 'extension-report' }, lines.map(text => el('li', { text }))) })
      else sayNextTime(words)
      // Everything this page holds is from before.
      location.reload()
    }
    const { before, undo } = item
    box.append(...[
      el('h2', { text: t`退回` }),
      before ? el('section', {}, [
        el('h3', { text: before.first ? t`退回到装「${item.name}」之前` : t`退回到更新「${item.name}」之前（${before.release}）` }),
        el('p', { text: before.first
          ? t`对话、角色卡文字、世界书、预设、设置都回到 ${whenText(before.at)} 的样子，那之后写的剧情会丢掉。扩展停用，留在列表里。`
          : t`对话、角色卡文字、世界书、预设、设置和这个扩展都回到 ${whenText(before.at)} 的样子，那之后写的剧情会丢掉。` }),
        el('p', { class: 'hint', text: t`图片、音乐和密钥不动；那之后新建的角色卡、对话会留下，删掉的会回来。退回前会先存下现在的样子，所以退回也能撤销。` }),
        missed(before),
        el('button', { type: 'button', class: 'btn small primary', text: t`退回到 ${whenText(before.at)}`, onclick: guard(() => go(false)) }),
      ]) : null,
      undo ? el('section', {}, [
        el('h3', { text: t`撤销上一次退回` }),
        el('p', { text: t`回到 ${whenText(undo.at)} 退回之前的样子。现在的样子也会先存下。` }),
        missed(undo),
        el('button', { type: 'button', class: 'btn small', text: t`回到 ${whenText(undo.at)}`, onclick: guard(() => go(true)) }),
      ]) : null,
      line,
      el('div', { class: 'row end' }, [el('button', { type: 'button', class: 'btn small', text: t`取消`, onclick: close })]),
    ].filter(Boolean))
    box.showModal()
  }

  // ─── The list ───────────────────────────────────────────────────────

  /** One deleted since the server started, back with all it kept, 退回 too. */
  const bringBack = guard(async id => {
    const view = await api(`/api/extensions/${id}/undo`, { method: 'POST', body: { device: host.device } })
    changed()
    if (!host.leftOut()) await host.start(view.items.find(one => one.id === id))
    if (dialog?.open) await render()
  })

  /** One's switch on this device, here or in the workshop's 已安装. `stopped`: a start without any still waits for the player. */
  function switchOf(item, { stopped = null, after = render } = {}) {
    const box = el('input', { type: 'checkbox', class: 'switch', checked: item.on, disabled: Boolean(item.locked), 'aria-label': item.name })
    box.addEventListener('change', guard(async () => {
      const on = box.checked
      let view
      try {
        view = await api('/api/extensions/device', { method: 'PUT', body: { device: host.device, set: { [item.id]: on } } })
      } catch (error) {
        box.checked = !on
        throw error
      }
      if (!on) {
        const ran = host.stop(item.id)
        toast(ran ? t`已停用「${item.name}」。刷新页面就彻底干净了` : t`已停用「${item.name}」`, 8000, ran ? { action: { text: t`刷新页面`, run: () => location.reload() } } : {})
      } else if (host.leftOut() || (stopped ?? view.stopped)) toast(t`已启用「${item.name}」，下次带上扩展时运行`)
      else {
        await host.start(view.items.find(one => one.id === item.id))
        if (host.running(item.id)) toast(t`已启用「${item.name}」`)
      }
      await after()
    }))
    return box
  }
  /** Deleted, said with a way back. */
  function sayDeleted(id, name) {
    toast(t`删掉了扩展「${name}」`, 8000, { action: { text: t`撤销`, run: () => bringBack(id) } })
  }

  function row(item, stopped) {
    const wrong = host.errorOf(item.id)
    const tool = (text, run, more = {}) => el('button', { type: 'button', class: 'btn small ghost', text, onclick: guard(run), ...more })
    return el('li', { class: `plugin extension${item.on ? ' on' : ''}` }, [
      el('label', { class: 'extension-head' }, [
        switchOf(item, { stopped }),
        el('span', { class: 'pscript-name', text: item.name }),
        el('span', { class: 'chip quiet', text: item.release }),
        item.locked ? el('span', { class: 'chip warn', text: t`被标为恶意` }) : null,
        item.tested ? null : el('span', { class: 'chip warn', title: item.app.tested ? t`作者在 CicaTavern ${item.app.tested} 上测过` : t`作者没写在哪一版上测过`, text: t`没在这一版测过` }),
      ].filter(Boolean)),
      item.about ? el('p', { class: 'hint plugin-about', text: item.about }) : null,
      item.locked ? el('p', { class: 'extension-note', text: `${t`工坊把它标为恶意，已在每台设备上停用，不能再打开。`}${item.locked.note ? t`原因：${item.locked.note}。` : ''}${t`它可能已经读到你的密钥，建议到供应商网站换掉。`}` }) : null,
      item.held ? el('p', { class: 'extension-note', text: item.held === 'abyss' ? t`深渊区关着，它先不运行。` : t`成人内容关着，它先不运行。` }) : null,
      wrong ? el('p', { class: 'extension-note', text: t`${whenText(wrong.at)} 出错：${wrong.message}` }) : null,
      el('div', { class: 'row plugin-tools' }, [
        host.hasSettings(item.id) ? el('button', { type: 'button', class: 'btn small', text: t`设置页`, onclick: guard(() => host.openSettings(item.id)) }) : null,
        tool(t`更新…`, () => pick(item.id), { title: t`选这个扩展的新版本文件。更新前会先存下现在的样子` }),
        item.before || item.undo ? tool(t`退回…`, () => openBack(item), { title: t`把对话、卡和设置退回到装它或更新它之前` }) : null,
        item.workshop ? tool(t`工坊`, () => { dialog.close(); return openItem(item.workshop.item) }, { title: t`从工坊装的：看它的详情页` }) : null,
        tool(t`删除`, async () => {
          await api(`/api/extensions/${item.id}${query}`, { method: 'DELETE' })
          host.stop(item.id)
          changed()
          await render()
          sayDeleted(item.id, item.name)
        }),
      ].filter(Boolean)),
    ].filter(Boolean))
  }

  async function render(view = null) {
    if (!body) return
    const { items, removed, stopped, app } = view ?? (await api(`/api/extensions${query}`))
    const again = (without = '') => guard(async () => {
      await host.tryAgain(without)
      await render()
    })
    body.replaceChildren(...[
      stopped && !host.leftOut() ? el('div', { class: 'extension-warning' }, [
        el('p', { text: { restarts: t`两分钟里打开了三次，现在都没带。先关掉可能有问题的，再带上其余的。`, reloads: t`页面接连自己重新打开，现在都没带。先关掉可能有问题的，再带上其余的。` }[stopped.why] ?? t`上次带扩展启动没成功，现在都没带。先关掉可能有问题的，再带上其余的。` }),
        el('div', { class: 'row' }, [
          el('button', { type: 'button', class: 'btn small primary', text: t`照下面的开关带上`, onclick: again() }),
          stopped.latest ? el('button', { type: 'button', class: 'btn small', text: t`只停用「${stopped.latest.name}」`, onclick: again(stopped.latest.id) }) : null,
        ].filter(Boolean)),
      ]) : null,
      host.leftOut() ? el('p', { class: 'extension-note', text: t`这个页面打开时没带扩展。下面的开关下次打开时生效。` }) : null,
      items.length
        ? el('ul', { class: 'plugin-list' }, items.map(item => row(item, stopped)))
        : el('p', { class: 'extension-empty', text: t`还没有装扩展。` }),
      items.length ? el('p', { class: 'hint', text: t`应用版本 ${app}。开关只管这台设备。` }) : null,
      removed.length ? el('section', { class: 'extensions-removed' }, [
        el('p', { class: 'hint', text: t`刚删掉的。下次启动后台服务之前还能拿回来，之后连同它存的东西和「退回」一起清掉：` }),
        el('ul', { class: 'plugin-list' }, removed.map(item => el('li', { class: 'plugin' }, [
          el('div', { class: 'row' }, [
            el('span', { class: 'pscript-name', text: item.name }),
            el('span', { class: 'chip quiet', text: item.release }),
            el('button', { type: 'button', class: 'btn small', text: t`撤销删除`, onclick: () => bringBack(item.id) }),
          ]),
        ]))),
      ]) : null,
    ].filter(Boolean))
  }

  async function open() {
    if (!dialog) {
      dialog = document.body.appendChild(el('dialog', { class: 'dialog plugins-dialog extensions-dialog', 'aria-label': t`扩展` }))
      body = el('div', { class: 'extensions-list' })
      dialog.append(
        el('form', { method: 'dialog', class: 'preset-close' }, [el('button', { class: 'btn ghost icon', 'aria-label': t`关闭`, html: ICON_CLOSE })]),
        el('h2', { text: t`扩展` }),
        el('p', { class: 'hint', text: t`扩展直接在应用的页面里运行，能换界面、改消息的样子、接管发送，插件做不到的它都能做，也没有插件那样的隔离：它能读你的所有聊天和密钥。只装你信得过的人写的。` }),
        el('div', { class: 'row' }, [
          el('button', { type: 'button', class: 'btn small primary', text: t`从文件安装…`, title: t`扩展文件的后缀是 .cicaext，也可以直接拖进窗口`, onclick: () => pick() }),
          el('button', { type: 'button', class: 'btn small', text: t`到工坊里找`, title: t`工坊里的扩展都有人读过代码`, onclick: () => { dialog.close(); openWorkshop() } }),
          el('button', { type: 'button', class: 'btn small ghost', text: t`使用说明`, onclick: () => { dialog.close(); openManual({ chapter: 'extensions' }) } }),
          picker,
        ]),
        body,
      )
    }
    await render()
    if (!dialog.open) dialog.showModal()
  }

  return {
    open, installFile, installItem, switchOf, sayDeleted,
    /** One's 退回 window, from what is there now. */
    async back(id) {
      const item = (await api(`/api/extensions${query}`)).items.find(one => one.id === id)
      if (item?.before || item?.undo) openBack(item)
      else toast(t`没有可以退回的记录`)
    },
    /** The list as it is on this device; the window's own drawn again when it is open. */
    async read() {
      const view = await api(`/api/extensions${query}`)
      if (dialog?.open) await render(view)
      return view
    },
    follow: () => host.follow(),
  }
}

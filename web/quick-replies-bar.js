// @ts-check
// 快捷回复 over the input box: the buttons, folded or not, and what a press does. The window they are edited in is quick-replies.js.
// settingsMenu: read through a function each time: they change, or are made after this.
import { t } from '/i18n.js'

export function createQuickRepliesBar({ guard, api, el, toast, ui, submitting, settingsMenu, $, atBottom, openHideFloors, runPlayerSlash, draftWriters, setDraft, send }) {
  /** 设置 → 写作 → 快捷回复, and the ⚙ at the end of their row (web/quick-replies.js, loaded when first opened). */
  const openQuickReplies = guard(async () => {
    const { openQuickReplies: open } = await import('/quick-replies.js').catch(() => {
      throw Object.assign(new Error(t`快捷回复要重启后台服务后才能用：关掉所有窗口等一分钟，再从桌面图标打开。`), { status: 404 })
    })
    await open({ api, el, toast, guard, onSaved: settings => { ui.settings = settings; settingsMenu()?.refresh(); renderQuickReplies() } })
  })

  /**
   * 快捷回复: the player's buttons over the input box, in every chat. A command runs here (runPlayerSlash); other words
   * go as the player's message, or into the box to edit (`fill`).
   */
  function renderQuickReplies() {
    const bar = $('qr-bar')
    const set = ui.settings?.quickReplies
    bar.hidden = !ui.chat || !set?.show || !set.items.length
    if (bar.hidden) return bar.replaceChildren()
    const key = JSON.stringify(set.items)
    if (bar.dataset.key !== key) {
      bar.dataset.key = key
      bar.replaceChildren(
        ...set.items.map(item => el('button', { type: 'button', class: 'qr-btn', text: item.label, title: item.text, onclick: () => quickReply(item) })),
        el('button', { type: 'button', class: 'qr-btn qr-edit-open', title: t`编辑快捷回复`, 'aria-label': t`编辑快捷回复`, text: '⚙', onclick: openQuickReplies }),
      )
    }
    for (const button of bar.querySelectorAll('.qr-btn:not(.qr-edit-open)')) button.disabled = ui.generating
  }

  /**
   * The buttons over the input box (快捷回复 and the card's or plugins' script buttons) fold away together behind one small
   * handle at their right end (the player's ask, 2026-12-08). Folded or not is kept on this device; open by default. The
   * chat read to its bottom stays at its bottom while they fold or open.
   */
  const QUICK_FOLD_KEY = 'agentTavernQuickFolded'
  const quickArea = (() => {
    const area = $('quick-area')
    const inner = $('quick-area-inner')
    let folded = false
    try { folded = localStorage.getItem(QUICK_FOLD_KEY) === '1' } catch {}
    const count = el('span', { class: 'quick-area-count' })
    const toggle = el('button', { type: 'button', class: 'quick-area-toggle', 'aria-controls': 'quick-area-body' }, [
      count,
      el('span', { class: 'quick-area-chevron', 'aria-hidden': 'true', html: '<svg viewBox="0 0 20 20"><path d="M6 12l4-4 4 4" /></svg>' }),
    ])
    area.append(toggle)
    const buttons = () => [...inner.querySelectorAll('.qr-bar:not([hidden]) button, .script-bar:not([hidden]) button')].filter(button => !button.classList.contains('qr-edit-open'))
    function draw() {
      const shown = [...inner.children].some(bar => !bar.hidden)
      area.hidden = !shown
      area.classList.toggle('folded', folded)
      const label = folded ? t`展开快捷按钮` : t`收起快捷按钮`
      toggle.setAttribute('aria-expanded', folded ? 'false' : 'true')
      toggle.setAttribute('aria-label', label)
      toggle.title = label
      count.textContent = folded ? t`快捷按钮 · ${buttons().length}` : ''
      $('quick-area-body').inert = folded
    }
    toggle.addEventListener('click', () => {
      const box = $('transcript')
      const stay = atBottom(box)
      folded = !folded
      try { localStorage.setItem(QUICK_FOLD_KEY, folded ? '1' : '0') } catch {}
      draw()
      // While the area changes height, the list above shrinks or grows: kept at its bottom when it was there.
      if (!stay) return
      const until = performance.now() + 400
      const hold = () => {
        box.scrollTop = box.scrollHeight
        if (performance.now() < until) requestAnimationFrame(hold)
      }
      hold()
    })
    // The bars are filled by whoever has buttons for them (renderQuickReplies, card-scripts.js): followed as they change.
    new MutationObserver(draw).observe(inner, { subtree: true, childList: true, attributes: true, attributeFilter: ['hidden'] })
    draw()
    return { draw }
  })()

  // 快捷回复 that ask with /input how many floors to keep and pass it to /hideold (「隐藏旧楼层」 as the defaults had it
  // before, kept in a player's settings, or one of their own): the 隐藏楼层 window instead, on the number used last.
  const ASKS_HIDEOLD = /^\/input\b[^|]*\|\s*\/hideold\s+\{\{pipe\}\}\s*$/i

  const quickReply = guard(async item => {
    if (!ui.chat || ui.generating) return
    if (submitting.has(ui.chat.id)) return toast(t`正在生成，稍后再试`)
    if (ASKS_HIDEOLD.test(item.text.trim())) return openHideFloors()
    if (item.text.startsWith('/')) return runPlayerSlash(item.text)
    // The whole box becomes the player's own 快捷回复: who wrote there before goes with what they wrote (第十四次复核 F4).
    draftWriters.clear()
    if (item.fill) return setDraft(item.text)
    setDraft(item.text, false)
    await send()
  })

  return { renderQuickReplies, openQuickReplies }
}

// @ts-check
// The right pane: the state, the quota, what is changed there by hand.
// subscriptionPage, cardArt: read through a function each time: they change, or are made after this.
import { t } from '/i18n.js'
import { autoStatusSpec } from '/shared/status.js'
import { statusBar } from '/status.js'

export function createSidePane({ statusSpecFor, ui, cardArt, rules, el, previousState, ownArt, $, fmt, labelOf, subscriptionPage, navigation, guard, api, setChat, toast }) {
  // 状态 in the right pane shows the variables as they are, or (状态栏) laid out as a status bar: the card's own bar
  // with its look, pictures and motion, else one laid out from the variables. Which, is kept on this device.
  const SIDE_STATE = 'sideState'
  const sideAsBar = () => {
    try {
      return localStorage.getItem(SIDE_STATE) === 'bar'
    } catch {
      return false
    }
  }
  // 回复下面不再重复显示状态栏: with the bar in the right pane, the one under each reply is put away (style.css, by
  // data-bar-side on the page). Only where the pane is there to see it: open beside the story, or a drawer a tap away.
  const SIDE_ONLY = 'sideBarOnly'
  const sideOnly = () => {
    try {
      return localStorage.getItem(SIDE_ONLY) === '1'
    } catch {
      return false
    }
  }

  /** The latest state as a bar for the right pane, or null when there is nothing to lay out. */
  function sideBar(chat) {
    const node = [...chat.path].reverse().find(n => n.role === 'assistant')
    if (!node) return null
    const shown = { ...node, state: chat.state ?? node.state ?? {} }
    const laid = statusSpecFor(chat, shown) ?? autoStatusSpec(shown.state)
    if (!laid) return null
    // No 动效 here: the bar under the reply has it, and two layers at once are twice the work for nothing more to see.
    const { effect: _, ...spec } = laid
    const card = ui.cardDetails.get(chat.cardId)
    const art = card?.id ? cardArt().barArt(card, spec, chat, node, rules.cardId === chat.cardId ? rules.book : null) : null
    return statusBar(el, spec, shown.state, { previous: previousState(chat, node), art: ownArt(chat, node, art), collapsible: false, seen: `side:${chat.id}:${node.id}` })
  }

  /**
   * 这一轮的状态: an earlier reply's variables as they were when it was written (each reply keeps its own), read only.
   * Laid out as the bar the side pane shows, with this round's changes; 变量 shows them as they are.
   */
  function showFloorState(chat, node) {
    const state = node.state ?? {}
    const laid = statusSpecFor(chat, node) ?? autoStatusSpec(state)
    const { effect: _, ...spec } = laid ?? {}
    const card = ui.cardDetails.get(chat.cardId)
    const art = laid && card?.id ? cardArt().barArt(card, spec, chat, node, rules.cardId === chat.cardId ? rules.book : null) : null
    const bar = laid ? statusBar(el, spec, state, { previous: previousState(chat, node), art: ownArt(chat, node, art), collapsible: false, seen: `floor:${chat.id}:${node.id}` }) : null
    const raw = el('pre', { class: 'state floor-state-raw', text: JSON.stringify(state, null, 2) })
    const round = chat.path.slice(0, chat.path.findIndex(n => n.id === node.id) + 1).filter(n => n.role === 'user').length
    const box = el('dialog', { class: 'dialog floor-state' })
    const close = () => box.close()
    box.addEventListener('close', () => box.remove())
    let asBar = Boolean(bar)
    const view = el('div', { class: 'floor-state-view' })
    const mode = el('button', { type: 'button', class: 'btn small', hidden: !bar })
    const show = () => {
      view.replaceChildren(asBar ? bar : raw)
      mode.textContent = asBar ? t`变量` : t`状态栏`
    }
    mode.onclick = () => {
      asBar = !asBar
      show()
    }
    show()
    box.append(
      el('h2', { text: round ? t`第 ${round} 轮的状态` : t`开场时的状态` }),
      el('p', { class: 'hint', text: t`这条回复写完时的变量，只看不改。要从这里接着玩，用这条回复下面的「回滚到这里」或「从这里分支」。` }),
      view,
      el('div', { class: 'row end' }, [mode, el('button', { type: 'button', class: 'btn small', text: t`关闭`, onclick: close })]),
    )
    document.body.append(box)
    box.showModal()
  }

  function renderSide() {
    const chat = ui.chat
    const state = chat?.state ?? {}
    const has = Boolean(chat) && Object.keys(state).length > 0
    const raw = chat ? (has ? JSON.stringify(state, null, 2) : t`（这张卡没有状态变量）`) : '—'
    if ($('state-view').textContent !== raw) $('state-view').textContent = raw
    $('state-editor').hidden = true
    const asBar = has && sideAsBar()
    const bar = asBar ? sideBar(chat) : null
    $('state-bar').replaceChildren(...(asBar ? [bar ?? el('p', { class: 'hint', text: t`这些变量排不成状态栏，点「变量」看原样。` })] : []))
    $('state-bar').hidden = !asBar
    $('state-view').hidden = asBar
    // Only a bar the app draws goes (a card's own page under a reply stays): there is one in the pane to stand for it.
    $('state-only').hidden = !bar
    $('state-only-check').checked = sideOnly()
    document.documentElement.toggleAttribute('data-bar-side', Boolean(bar) && sideOnly())
    const mode = $('state-mode')
    mode.hidden = !has
    mode.textContent = asBar ? t`变量` : t`状态栏`
    mode.title = asBar ? t`换回变量原样` : t`排成状态栏来看：卡自己的状态栏带着它的外观，别的卡按变量排一个`
    const last = chat ? [...chat.path].reverse().find(n => n.role === 'assistant' && n.usage) : null
    const dl = $('usage')
    if (!last) {
      dl.replaceChildren(el('dt', { text: '—' }))
      return
    }
    const u = last.usage
    const prompt = u.input + u.cacheRead + u.cacheWrite
    const hit = prompt ? Math.round((u.cacheRead / prompt) * 100) : 0
    const rows = [
      [t`缓存命中`, el('span', { class: `hit ${hit >= 80 ? 'good' : 'mid'}`, text: `${hit}%` })],
      [t`缓存读取`, fmt(u.cacheRead)],
      [t`缓存写入`, fmt(u.cacheWrite)],
      [t`未缓存输入`, fmt(u.input)],
      [t`输出`, fmt(u.output)],
      [t`首字`, last.timing?.firstTokenMs ? t`${(last.timing.firstTokenMs / 1000).toFixed(1)} 秒` : '—'],
      [t`总耗时`, last.timing ? t`${(last.timing.totalMs / 1000).toFixed(1)} 秒` : '—'],
      [t`方式`, last.timing?.api ? t`API（按对话记录重发）` : last.timing?.forked ? t`分支（fork）` : t`续接（resume）`],
      [t`模型`, last.model ? labelOf(last.model) : '—'],
    ]
    // A relay that moves the same model to another upstream answers with another name, and that
    // upstream has none of the cache: say so, or a cache miss looks like the tavern's fault.
    if (last.served) {
      const provider = ref => String(ref ?? '').split('/')[0]
      const before = chat.path.slice(0, chat.path.indexOf(last)).reverse().find(n => n.role === 'assistant' && n.served && provider(n.model) === provider(last.model))
      const switched = before && before.served !== last.served
      rows.push([t`返回的模型`, el('span', { class: switched ? 'hit mid' : '', text: last.served })])
      if (switched && hit < 80) {
        rows.push([t`提示`, t`供应商这轮换了上游（${before.served} → ${last.served}），缓存在新上游上没有，这不是酒馆的历史变了。中转一直这样的话，可以在供应商设置里换一个分组 / 线路，或问问中转方。`])
      }
    }
    dl.replaceChildren(...rows.flatMap(([k, v]) => [el('dt', { text: k }), el('dd', {}, typeof v === 'string' ? document.createTextNode(v) : v)]))
  }

  /** The subscription's quota line in the top bar (hidden without one). */
  function renderQuota(info) {
    if (subscriptionPage()) subscriptionPage().renderQuota($('quota'), info)
    else $('quota').hidden = true
  }

  function editState() {
    if (navigation.pending) return
    $('state-input').value = JSON.stringify(ui.chat?.state ?? {}, null, 2)
    $('state-view').hidden = true
    $('state-bar').hidden = true
    $('state-only').hidden = true
    $('state-editor').hidden = false
  }

  const saveState = guard(async () => {
    let state
    try {
      state = JSON.parse($('state-input').value || '{}')
    } catch {
      throw new Error(t`状态不是合法的 JSON`)
    }
    const view = await api(`/api/chats/${ui.chat.id}/state`, { method: 'PUT', body: { state } })
    setChat(view)
    if (view.lost?.length) toast(t`已保存。这张卡的变量规则里没有 ${view.lost.join(t`、`)}，下一条回复后会被去掉`, 9000)
    else toast(t`已保存，下一轮会把完整状态发给模型`)
  })

  return { renderSide, showFloorState, renderQuota, editState, SIDE_STATE, sideAsBar, SIDE_ONLY, saveState }
}

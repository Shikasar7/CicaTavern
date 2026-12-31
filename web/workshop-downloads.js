// @ts-check
// 下载列表 (the user, 2026-12-19: 「最好有一个下载列表 能看到下载中的内容、进度、状态。像浏览器一样」): every install and update
// asked for since the app started, as the server keeps them (/api/workshop/downloads), so leaving the page, closing the
// workshop or loading the app again loses none: a button in the toolbar with how many are under way, its panel, and
// wherever an item under way is shown, how far it is in place of 安装 / 更新.
import { t } from '/i18n.js'

const ACTIVE = ['waiting', 'checking', 'downloading', 'working']
const EVERY_MS = 800
export const taskActive = task => ACTIVE.includes(task?.state)

/** Bytes a second → what is left of the download, in words ('' while it is not known). */
export function leftWords(left, rate) {
  if (!(rate > 0) || !(left > 0)) return ''
  const seconds = Math.ceil(left / rate)
  return seconds < 60 ? t`还要约 ${seconds} 秒` : seconds < 3600 ? t`还要约 ${Math.ceil(seconds / 60)} 分钟` : t`还要 1 小时以上`
}

/** How much of the file being fetched now has come, 0 to 100; null when it is not known. */
export const taskShare = task => (task.state === 'downloading' && task.part?.total ? Math.min(100, Math.floor((task.part.received / task.part.total) * 100)) : null)

/** A task in a word or two, for a button or a card. */
export function taskShort(task) {
  if (task.state === 'checking') return t`正在检查本地素材…`
  const share = taskShare(task)
  if (task.state === 'waiting') return t`排队中…`
  if (task.state === 'working') return task.kind === 'install' ? t`正在安装…` : t`正在更新…`
  return share === null ? t`下载中…` : t`下载中 ${share}%`
}

/** A task's line in the list. */
export function taskLine(task, { size, rate = 0 }) {
  const part = task.part
  if (task.kind === 'assets') {
    if (task.state === 'checking') return t`正在检查本地素材…`
    if (task.state === 'working') return t`正在应用素材…`
    if (task.state === 'done') return t`素材已缓存。重新打开对话后生效。`
    if (task.state === 'paused') return t`已暂停，已完成的文件会保留`
    if (task.state === 'failed') return t`素材下载失败：${task.error}`
  }
  if (task.state === 'waiting') return t`排队中，等前一个完成`
  // An extension's: what may be gone back to is saved first, which takes a while with many chats.
  if (task.state === 'working' && task.snapshot) return `${t`正在存下现在的样子`}…${task.snapshot.total ? ` ${task.snapshot.done} / ${task.snapshot.total}` : ''}`
  if (task.state === 'working') return task.kind === 'install' ? t`正在核对和安装…` : t`正在核对和更新…`
  if (task.state === 'failed') return t`没装上：${task.error}`
  if (task.state === 'cancelled') return t`已取消`
  // An update that took only what had changed: how little that was.
  if (task.state === 'done' && task.partial) return t`已更新，只下了变了的 ${size(task.partial.fetched)}（整包 ${size(task.partial.whole)}）`
  if (task.state === 'done') return task.kind === 'install' ? t`已安装` : task.kind === 'rollback' ? t`已退回` : t`已更新`
  if (!part) return t`下载中…`
  return [
    task.kind === 'assets' && part.count ? t`${part.done} / ${part.count} 份素材` : null,
    part.itemId !== task.itemId && part.name ? t`先下载它要用的「${part.name}」` : null,
    part.total ? `${size(part.received)} / ${size(part.total)}` : t`已下 ${size(part.received)}`,
    part.whole ? t`只下变了的，整包 ${size(part.whole)}` : null,
    rate > 0 ? `${size(rate)}/s` : null,
    part.total ? leftWords(part.total - part.received, rate) || null : null,
  ].filter(Boolean).join(' · ')
}

/**
 * @param itemOf - id → the item as listed or installed here, or null (its name, its picture).
 * @param picture - item → its small picture.
 * @param openItem - id → its page.
 * @param retry - task → asks for it again.
 * @param onTurn - (ended: the tasks that ended since the last look, began: whether one began): the pages drawn again.
 * @param onShare - ({ active, share }) at each look, for the workshop's own button outside.
 */
export function initDownloads({ api, el, toast, guard, icon, size, dialog, itemOf, picture, openItem, retry, onTurn = /** @type {(ended: any[]) => void} */ (() => {}), onShare = /** @type {(now: { active: number, share: number | null, words: string }) => void} */ (() => {}) }) {
  let answer = { downloads: [], tasks: [] }
  let read = 0
  let reading = null
  let timer = null
  let standalone = null
  // Asked for a moment ago: looked for until the server has it.
  let expecting = 0
  const rates = new Map()
  let was = null

  const tasks = () => answer.tasks ?? []
  const activeOf = id => tasks().findLast?.(task => task.itemId === id && taskActive(task)) ?? [...tasks()].reverse().find(task => task.itemId === id && taskActive(task)) ?? null
  const rateOf = task => rates.get(task.ticket)?.rate ?? 0

  /** How fast each is coming, evened out over the looks (one look alone jumps about). */
  function measure(at) {
    const seen = new Set()
    for (const task of tasks()) {
      if (task.state !== 'downloading' || !task.part) continue
      seen.add(task.ticket)
      const before = rates.get(task.ticket)
      if (!before || before.part !== task.part.id || task.part.received < before.received) {
        rates.set(task.ticket, { part: task.part.id, received: task.part.received, at, rate: 0 })
        continue
      }
      const seconds = (at - before.at) / 1000
      if (seconds < 0.3) continue
      const now = (task.part.received - before.received) / seconds
      rates.set(task.ticket, { part: task.part.id, received: task.part.received, at, rate: before.rate ? before.rate * 0.7 + now * 0.3 : now })
    }
    for (const ticket of rates.keys()) if (!seen.has(ticket)) rates.delete(ticket)
  }

  function took(next) {
    answer = { downloads: next?.downloads ?? [], tasks: next?.tasks ?? [] }
    read = Date.now()
    measure(read)
    const now = new Map(tasks().map(task => [task.ticket, task]))
    // The first look only learns what is there.
    const ended = was ? tasks().filter(task => !taskActive(task) && taskActive(was.get(task.ticket))) : []
    const began = was ? tasks().some(task => taskActive(task) && !taskActive(was.get(task.ticket))) : false
    // One that asked the player something is gone from the list without having ended.
    const gone = was ? [...was.values()].some(task => taskActive(task) && !now.has(task.ticket)) : false
    was = now
    draw()
    if (ended.length || began || gone) onTurn(ended)
    return answer
  }

  /** What the server has now; asked again only when the last answer is older than `fresh` ms. */
  function look(fresh = 0) {
    if (reading) return reading
    if (fresh && Date.now() - read < fresh) return Promise.resolve(answer)
    reading = api('/api/workshop/downloads').then(took, () => answer).finally(() => { reading = null })
    return reading
  }

  function follow() {
    clearTimeout(timer)
    timer = setTimeout(async () => {
      timer = null
      await look(EVERY_MS / 2)
      if (tasks().some(taskActive) || Date.now() < expecting) follow()
    }, EVERY_MS)
  }
  /** Something was just asked for: looked at from now until nothing is under way. */
  const started = () => {
    expecting = Date.now() + 3000
    if (!timer) follow()
  }
  /** Looked at once (the app's start, the workshop opened): followed when something is under way. */
  const watch = async () => {
    await look()
    if (!timer && tasks().some(taskActive)) follow()
  }

  // ── shown ──

  const openButton = () => dialog.querySelector('.ws-downloads-open')
  const panel = () => dialog.querySelector('.ws-downloads-pop')

  /** In place of an item's 安装 / 更新 while it is under way: how far it is; pressed, the list. */
  const taskButton = (task, cls = '') => {
    const button = el('button', { type: 'button', class: `btn ws-task-btn${cls}`, 'data-task-item': task.itemId, title: t`看下载列表`, onclick: () => openPanel() })
    dress(button, task)
    return button
  }
  /** The same, as a small label on a card. */
  const taskChip = task => {
    const chip = el('span', { class: 'ws-chip ws-task-chip', 'data-task-item': task.itemId })
    dress(chip, task)
    return chip
  }
  function dress(node, task) {
    const words = taskShort(task)
    if (node.textContent !== words) node.textContent = words
    node.style.setProperty('--share', `${taskShare(task) ?? (task.state === 'working' ? 100 : 0)}%`)
  }

  function draw() {
    const under = tasks().filter(taskActive)
    const now = under.find(task => task.state === 'downloading') ?? under[0] ?? null
    onShare({ active: under.length, share: now ? taskShare(now) : null, words: now ? taskShort(now) : '' })
    const button = openButton()
    if (button) {
      const badge = button.querySelector('.ws-count-dot')
      badge.textContent = String(under.length)
      badge.hidden = !under.length
      button.setAttribute('aria-label', under.length ? t`下载（${under.length} 个进行中）` : t`下载`)
    }
    for (const node of dialog.querySelectorAll('[data-task-item]')) {
      const task = activeOf(node.dataset.taskItem)
      if (task) dress(node, task)
    }
    if (panel()) fill(panel())
    if (standalone) fill(standalone)
  }

  const nameOf = task => task.kind === 'assets' ? t`${task.name} · 素材包` : itemOf(task.itemId)?.name || task.name || task.itemId

  /** One row; its parts changed in place at each look, so a button under a finger stays the same button. */
  function row(task) {
    const item = itemOf(task.itemId)
    const line = el('p', { class: 'ws-task-line' })
    const bar = el('div', { class: 'ws-task-bar', role: 'progressbar', 'aria-label': nameOf(task), 'aria-valuemin': '0', 'aria-valuemax': '100' }, [el('span')])
    const act = el('div', { class: 'ws-task-act' })
    const node = el('li', { class: 'ws-task', 'data-ticket': task.ticket }, [
      item ? picture(item) : el('span', { class: 'ws-thumb small' }, [el('span', { class: 'ws-thumb-letter', text: nameOf(task).slice(0, 1) })]),
      el('div', { class: 'ws-task-main' }, [
        task.kind === 'assets' ? el('strong', { class: 'ws-task-name', text: nameOf(task) }) :
        el('button', { type: 'button', class: 'ws-task-name', text: nameOf(task), title: t`打开它的页面`, onclick: () => { closePanel(); openItem(task.itemId) } }),
        line, bar,
      ]),
      act,
    ])
    node.change = next => {
      node.dataset.state = next.state
      line.textContent = taskLine(next, { size, rate: rateOf(next) })
      const share = next.state === 'paused' ? taskShare({ ...next, state:'downloading' }) : taskShare(next)
      bar.hidden = !taskActive(next) && !(next.state === 'paused' && next.part?.total)
      bar.classList.toggle('unsure', share === null)
      bar.firstChild.style.width = share === null ? '' : `${share}%`
      if (share === null) bar.removeAttribute('aria-valuenow')
      else bar.setAttribute('aria-valuenow', String(share))
      if (next.kind === 'assets') {
        const action = next.pausable ? 'pause' : ['paused', 'failed'].includes(next.state) ? 'resume' : ''
        if (act.dataset.can === action) return
        act.dataset.can = action
        act.replaceChildren()
        if (action) act.append(el('button', {
          type: 'button', class: 'btn small', text: action === 'pause' ? t`暂停` : next.state === 'failed' ? t`重试` : t`继续下载`,
          onclick: guard(async event => {
            const button = event.currentTarget
            button.disabled = true
            try {
              await api(`/api/workshop/downloads/assets/${next.ticket}/${action}`, { method:'POST' })
              started()
              await look()
            } finally { button.disabled = false }
          }),
        }))
        return
      }
      const can = next.cancellable ? 'cancel' : ['failed', 'cancelled'].includes(next.state) ? 'retry' : next.state === 'done' ? 'open' : ''
      if (act.dataset.can === can) return
      act.dataset.can = can
      act.replaceChildren(...(can === 'cancel' ? [el('button', { type: 'button', class: 'btn small ghost', text: t`取消`, onclick: event => {
        event.currentTarget.disabled = true
        api(`/api/workshop/downloads/tasks/${next.ticket}/cancel`, { method: 'POST' }).catch(error => toast(error.message)).finally(() => look())
      } })]
        : can === 'retry' ? [el('button', { type: 'button', class: 'btn small', text: t`重试`, onclick: guard(async () => {
          await clear(next.ticket)
          closePanel()
          retry(next)
        }) })]
          : can === 'open' ? [el('button', { type: 'button', class: 'btn small ghost', text: t`查看`, onclick: () => { closePanel(); openItem(next.itemId) } })] : []))
    }
    node.change(task)
    return node
  }

  async function clear(ticket = null) {
    took(await api('/api/workshop/downloads/clear', { method: 'POST', body: ticket ? { ticket } : {} }))
  }

  function fill(pop) {
    const list = tasks().filter(task => pop !== standalone || task.kind === 'assets').reverse()
    pop.querySelector('.ws-downloads-clear').hidden = !list.some(task => !taskActive(task) && task.state !== 'paused')
    pop.querySelector('.ws-empty-line').hidden = list.length > 0
    const ul = pop.querySelector('.ws-tasks')
    const rows = new Map([...ul.children].map(node => [node.dataset.ticket, node]))
    const wanted = list.map(task => {
      const had = rows.get(task.ticket)
      if (!had) return row(task)
      had.change(task)
      return had
    })
    if (wanted.length !== ul.children.length || wanted.some((node, i) => ul.children[i] !== node)) ul.replaceChildren(...wanted)
  }

  // The card menu also works when the workshop has never been enabled.
  async function openAssets() {
    if (standalone) return
    const box = el('dialog', { class: 'workshop-dialog ws-assets-dialog', 'aria-label': t`素材下载` }, [
      el('div', { class: 'ws-notices-head' }, [
        el('h3', { text: t`素材下载` }),
        el('button', { type:'button', class:'btn small ghost ws-downloads-clear', text:t`清除已结束的`,
          onclick:guard(async () => took(await api('/api/workshop/downloads/clear', { method:'POST', body:{ assetsOnly:true } }))) }),
        el('button', { type:'button', class:'btn small', text:t`关闭`, onclick:() => box.close() }),
      ]),
      el('p', { class:'ws-empty-line', text:t`还没有素材下载任务。` }),
      el('ul', { class:'ws-tasks' }),
      el('p', { class:'ws-task-line', text:t`关闭此窗口后会继续下载。退出服务后，可从卡片菜单重新检查并补齐。` }),
    ])
    standalone = box
    box.onclose = () => { standalone = null; box.remove() }
    document.body.append(box)
    fill(box)
    box.showModal()
    await watch()
  }

  function place(pop) {
    const button = openButton()
    if (!button) return
    const at = button.getBoundingClientRect()
    const box = dialog.getBoundingClientRect()
    pop.style.top = `${Math.round(at.bottom - box.top + 6)}px`
    pop.style.right = `${Math.max(8, Math.round(box.right - at.right))}px`
    button.setAttribute('aria-expanded', 'true')
  }
  function openPanel() {
    if (panel()) return
    const pop = el('div', { class: 'ws-pop ws-downloads-pop', role: 'dialog', 'aria-label': t`下载`, tabindex: '-1' }, [
      el('div', { class: 'ws-notices-head' }, [
        el('h3', { text: t`下载` }),
        el('button', { type: 'button', class: 'btn small ghost ws-downloads-clear', text: t`清除已结束的`, onclick: guard(() => clear()) }),
      ]),
      el('p', { class: 'ws-empty-line', text: t`还没有下载。安装和更新作品时，进度会出现在这里；离开这一页也会继续。` }),
      el('ul', { class: 'ws-tasks' }),
    ])
    fill(pop)
    dialog.append(el('div', { class: 'ws-pop-backdrop ws-downloads-backdrop', 'aria-hidden': 'true' }), pop)
    place(pop)
    pop.focus({ preventScroll: true })
    watch()
  }
  function closePanel() {
    dialog.querySelector('.ws-downloads-backdrop')?.remove()
    panel()?.remove()
    openButton()?.setAttribute('aria-expanded', 'false')
  }

  /** The toolbar's button. */
  const toolbarButton = toolIcon => el('button', {
    type: 'button', class: 'btn small ghost ws-downloads-open', title: t`下载`, 'aria-label': t`下载`, 'aria-haspopup': 'dialog', 'aria-expanded': 'false',
    onclick: () => (panel() ? closePanel() : openPanel()),
  }, [toolIcon('download'), el('span', { class: 'ws-tool-text', text: t`下载` }), el('span', { class: 'ws-count-dot', hidden: true, 'aria-hidden': 'true' })])

  /** The window drawn again: the panel open over it is taken before and put back after. */
  const keep = () => {
    const kept = [dialog.querySelector('.ws-downloads-backdrop'), panel()]
    return () => {
      if (kept[1]) {
        dialog.append(...kept.filter(Boolean))
        place(kept[1])
      }
      draw()
    }
  }

  return { look, started, watch, openAssets, activeOf, taskButton, taskChip, toolbarButton, openPanel, closePanel, panel, keep, find: ticket => tasks().find(task => task.ticket === ticket) ?? null }
}

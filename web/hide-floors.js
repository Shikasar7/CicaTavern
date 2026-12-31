// @ts-check
// 隐藏楼层: one window for hiding many rounds at once (the 快捷回复 「隐藏旧楼层」, `/hideold` typed alone, a message's
// ⋯ → 隐藏这之前的). Three ways: 只留最近 N 层 (the number this chat used last, else the last used anywhere), a span of
// floors, or every hidden round back. A strip of the chat's floors shows what goes, dragged to change it; the number
// moves with − +, ↑ ↓ (Shift: ten), the wheel; Enter does it. The rounds are worked out in web/shared/hide-floors.js;
// the hiding is the chat's (POST /api/chats/:id/hide, with `keep` remembered there and in the settings).
// web/app.js loads this file when the window is first opened, so a server started before the file existed still
// serves the page.
import { t } from '/i18n.js'
import { floorsIn, keepRange, keepToOffer, roundCount, roundsOf, spanRange } from '/shared/hide-floors.js'

const ICON_CLOSE = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="m5 5 10 10M15 5 5 15"/></svg>'
// The strip: one cell a floor up to this many, else floors put together in this many cells.
const CELLS = 120
// Shift (or PageUp/PageDown) moves the number this far.
const BIG_STEP = 10

let dialog = null

/**
 * @param deps - { el, chat, lastKeep, mode ('keep' | 'span' | 'show'), keep, span ([from, to]),
 *   apply({ nodeIds, hidden, keep }) → Promise (the chat's new view is the caller's to take), done(text), failed(error) }
 */
export function openHideFloors({ el, chat, lastKeep, mode = 'keep', keep, span, apply, done, failed }) {
  const path = chat.path
  const last = path.length - 1
  const compactedAt = path.findLastIndex(node => node.compaction)
  const roundOf = floor => path.slice(0, floor + 1).filter(node => node.role === 'user').length
  const state = {
    mode,
    keep: Math.min(keep ?? keepToOffer(chat.hideKeep, lastKeep), last),
    alsoShow: false,
    from: span?.[0] ?? 1,
    to: span?.[1] ?? Math.max(1, last - keepToOffer(chat.hideKeep, lastKeep)),
  }

  dialog?.remove()
  const box = el('dialog', { class: 'dialog hide-floors', 'aria-label': t`隐藏楼层` })
  dialog = box
  document.body.append(box)

  // ── The number(s), each with − + and the keys.
  const stepper = (label, get, set, hint) => {
    const field = el('input', { type: 'text', inputmode: 'numeric', class: 'hf-number', 'aria-label': hint, autocomplete: 'off' })
    const move = by => {
      set(get() + by)
      draw()
    }
    field.addEventListener('input', () => {
      const n = Number(field.value.replace(/[^\d]/g, ''))
      if (field.value.trim() !== '' && Number.isFinite(n)) {
        set(n)
        draw({ typing: true })
      }
    })
    field.addEventListener('keydown', event => {
      const step = { ArrowUp: 1, ArrowDown: -1, PageUp: BIG_STEP, PageDown: -BIG_STEP }[event.key]
      if (step) {
        event.preventDefault()
        move(event.shiftKey && Math.abs(step) === 1 ? step * BIG_STEP : step)
      } else if (event.key === 'Enter' && !event.isComposing) {
        event.preventDefault()
        go()
      }
    })
    field.addEventListener('wheel', event => {
      if (document.activeElement !== field) return
      event.preventDefault()
      move(event.deltaY < 0 ? 1 : -1)
    }, { passive: false })
    field.addEventListener('blur', () => draw())
    const wrap = el('span', { class: 'hf-stepper' }, [
      el('button', { type: 'button', class: 'btn hf-step', text: '−', 'aria-label': t`减一`, onclick: () => move(-1) }),
      field,
      el('button', { type: 'button', class: 'btn hf-step', text: '+', 'aria-label': t`加一`, onclick: () => move(1) }),
    ])
    return { box: wrap, field, label, show: () => { field.value = String(get()) } }
  }
  const clamp = n => Math.min(Math.max(0, Math.floor(Number(n) || 0)), last)
  const keepStep = stepper(t`只留最近`, () => state.keep, n => { state.keep = clamp(n) }, t`只留最近几层`)
  const fromStep = stepper(t`从`, () => state.from, n => { state.from = Math.max(1, clamp(n)) }, t`从第几层`)
  const toStep = stepper(t`到`, () => state.to, n => { state.to = Math.max(1, clamp(n)) }, t`到第几层`)

  const modes = [
    ['keep', t`只留最近`],
    ['span', t`隐藏一段`],
    ['show', t`全部取消隐藏`],
  ]
  const modeRow = el('div', { class: 'hf-modes', role: 'group', 'aria-label': t`怎么隐藏` }, modes.map(([id, text]) => el('button', {
    type: 'button', text, 'data-mode': id,
    onclick: () => {
      state.mode = id
      draw()
      ;(id === 'keep' ? keepStep : id === 'span' ? toStep : null)?.field.focus()
    },
  })))
  const keepRow = el('div', { class: 'hf-row' }, [el('span', { class: 'hf-label', text: t`只留最近` }), keepStep.box, el('span', { class: 'hf-label', text: t`层` })])
  const spanRow = el('div', { class: 'hf-row' }, [el('span', { class: 'hf-label', text: t`从 #` }), fromStep.box, el('span', { class: 'hf-label', text: t`到 #` }), toStep.box])
  const remembered = el('span', { class: 'hf-remembered' })

  // ── The strip: a cell for each floor (or a few together), what goes striped, what is hidden already grey.
  const cells = Math.min(CELLS, last + 1)
  const floorAt = cell => Math.round((cell * (last + 1)) / cells)
  const strip = el('div', { class: 'hf-strip', role: 'presentation' }, Array.from({ length: cells }, () => el('i')))
  const axis = el('div', { class: 'hf-axis' }, [el('span', { text: path[0]?.compaction ? t`#0 前情` : t`#0 开场` }), el('span', { class: 'hf-axis-mid', text: t`在条上拖动来改范围` }), el('span', { text: `#${last}` })])
  const pointFloor = event => {
    const rect = strip.getBoundingClientRect()
    return clamp(Math.round(((event.clientX - rect.left) / Math.max(rect.width, 1)) * (last + 1) - 0.5))
  }
  let dragFrom = null
  const dragTo = floor => {
    if (state.mode === 'keep') state.keep = clamp(last - Math.max(floor, 0))
    else if (state.mode === 'span') {
      state.from = Math.max(1, Math.min(dragFrom, floor))
      state.to = Math.max(1, Math.max(dragFrom, floor))
    }
    draw()
  }
  strip.addEventListener('pointerdown', event => {
    if (state.mode === 'show') return
    event.preventDefault()
    strip.setPointerCapture(event.pointerId)
    dragFrom = pointFloor(event)
    dragTo(dragFrom)
  })
  strip.addEventListener('pointermove', event => {
    if (dragFrom !== null) dragTo(pointFloor(event))
  })
  const stop = () => { dragFrom = null }
  strip.addEventListener('pointerup', stop)
  strip.addEventListener('pointercancel', stop)

  // 只留最近 with rounds hidden in what stays: they stay hidden unless this is ticked (a round hidden on its own, for
  // the model's content checks, is not put back by a number).
  const alsoBox = el('input', { type: 'checkbox', onchange: () => { state.alsoShow = alsoBox.checked; draw() } })
  const alsoText = el('span')
  const alsoRow = el('label', { class: 'check-row hf-also' }, [alsoBox, alsoText])
  const preview = el('p', { class: 'hf-preview', 'aria-live': 'polite' })
  const note = el('p', { class: 'hf-note' })
  const keys = el('p', { class: 'hf-keys', text: t`↑ ↓ 加减一层，按住 Shift 一次十层；回车确定，Esc 取消` })
  const goButton = el('button', { type: 'button', class: 'btn primary' })

  // A range ending on a player's line takes its round whole: what stays starts after that round's reply.
  const keptFromOf = range => (range ? Math.max(range[1], path[range[1]]?.role === 'user' && path[range[1] + 1]?.role === 'assistant' ? range[1] + 1 : range[1]) + 1 : 1)

  /**
   * What the window would do now: { range, hidden, plan (roundsOf), keptFrom, back }. 只留最近: `back` the rounds hidden
   * in what stays (hidden before, or on their own), put back only when asked (`state.alsoShow`).
   */
  const plan = () => {
    if (state.mode === 'show') return { range: [0, last], hidden: false, plan: roundsOf(path, floorsIn([0, last]), false), keptFrom: last + 1, back: null }
    const range = state.mode === 'keep' ? keepRange(path, state.keep) : spanRange(path, state.from, state.to)
    const keptFrom = keptFromOf(range)
    const back = state.mode === 'keep' && keptFrom <= last ? roundsOf(path, floorsIn([keptFrom, last]), false) : null
    return { range, hidden: true, plan: roundsOf(path, floorsIn(range), true), keptFrom, back }
  }

  function draw({ typing = false } = {}) {
    for (const button of modeRow.children) button.setAttribute('aria-pressed', String(button.dataset.mode === state.mode))
    keepRow.hidden = state.mode !== 'keep'
    spanRow.hidden = state.mode !== 'span'
    remembered.hidden = state.mode !== 'keep'
    if (!typing) for (const step of [keepStep, fromStep, toStep]) step.show()
    const { range, hidden, plan: rounds, keptFrom, back } = plan()
    const backCount = back?.replies.length ?? 0
    const putBack = backCount > 0 && state.alsoShow
    alsoRow.hidden = !backCount
    alsoText.textContent = t`留下的层里隐藏着的 ${backCount} 轮也放回去，重新发给模型`
    alsoBox.checked = state.alsoShow
    const floorsOfReplies = ids => {
      const floors = new Set()
      for (const id of ids) {
        const at = path.findIndex(node => node.id === id)
        floors.add(at)
        if (path[at - 1]?.role === 'user') floors.add(at - 1)
      }
      return floors
    }
    const changing = floorsOfReplies(rounds.replies)
    const comingBack = putBack ? floorsOfReplies(back.replies) : new Set()
    strip.classList.toggle('still', state.mode === 'show')
    ;[...strip.children].forEach((cell, i) => {
      const floors = floorsIn([floorAt(i), Math.max(floorAt(i), floorAt(i + 1) - 1)]).filter(floor => floor <= last)
      const any = test => floors.some(test)
      cell.className = [
        any(floor => changing.has(floor)) ? (hidden ? 'will' : 'back') : any(floor => comingBack.has(floor)) ? 'back' : '',
        any(floor => path[floor]?.hidden) ? 'was' : '',
        floors.every(floor => floor < compactedAt) ? 'archived' : '',
        floors.includes(0) ? 'opening' : '',
        path[floors[0]]?.role === 'user' ? 'user' : '',
      ].filter(Boolean).join(' ')
      cell.title = floors.length > 1 ? `#${floors[0]}–#${floors.at(-1)}` : `#${floors[0]}`
    })
    // In words: what goes (or comes back), what stays, what is left alone and why.
    const count = rounds.replies.length
    const spanText = (/** @type {{ floors: number[] }} */ { floors: [a, b] }) => t`#${a}–#${b}（第 ${Math.max(roundOf(a), 1)}–${roundOf(b)} 轮）`
    const where = rounds.floors ? spanText(rounds) : ''
    const sentences = []
    if (state.mode === 'show') sentences.push(count ? t`取消隐藏 ${count} 轮：${where}，之后照常发给模型。` : t`没有隐藏着的回合。`)
    else if (!range) sentences.push(t`楼层还不够多：留下最近 ${state.keep} 层，就没有要隐藏的了。`)
    else if (!count) sentences.push(rounds.already ? t`#${range[0]}–#${range[1]} 已经都隐藏了。` : t`#${range[0]}–#${range[1]} 里没有能隐藏的回合。`)
    else {
      const kept = state.mode === 'keep' && keptFrom <= last ? t`，留下 #${keptFrom}–#${last} 发给模型` : ''
      sentences.push(t`隐藏 ${count} 轮：${where}${kept}。开场白 #0 不动。`)
    }
    if (putBack) sentences.push(t`放回 ${backCount} 轮：${spanText(back)}。`)
    preview.textContent = sentences.join('')
    const notes = []
    if (rounds.already && count) notes.push(t`其中 ${rounds.already} 轮已经隐藏着。`)
    if (rounds.skipped) notes.push(t`${rounds.skipped} 轮在上次压缩之前，模型只读剧情存档，不动它们。`)
    note.textContent = notes.join(' ')
    note.hidden = !notes.length
    const backNow = putBack ? backCount : 0
    goButton.textContent = count && backNow ? t`隐藏 ${count} 轮，放回 ${backNow} 轮` : count ? (hidden ? t`隐藏 ${count} 轮` : t`取消隐藏 ${count} 轮`) : backNow ? t`取消隐藏 ${backNow} 轮` : t`好`
    goButton.classList.toggle('primary', count + backNow > 0)
  }

  let going = false
  const go = async () => {
    if (going) return
    const { hidden, plan: rounds, back } = plan()
    const keep = state.mode === 'keep' ? state.keep : undefined
    const backIds = state.alsoShow ? back?.replies ?? [] : []
    // Nothing to change and nothing to remember: the window just closes.
    if (!rounds.replies.length && !backIds.length && keep === undefined) return box.close()
    going = true
    goButton.disabled = true
    try {
      if (backIds.length) await apply({ nodeIds: backIds, hidden: false })
      await apply({ nodeIds: rounds.replies, hidden, keep })
      box.close()
      const said = [
        rounds.replies.length ? (hidden ? t`隐藏了 ${rounds.replies.length} 轮，之后不再发给模型` : t`取消隐藏了 ${rounds.replies.length} 轮`) : '',
        backIds.length ? t`取消隐藏了 ${backIds.length} 轮` : '',
      ].filter(Boolean)
      if (said.length) done?.(said.join(t`；`))
    } catch (error) {
      // Being written on another device, the service gone: said, the window still there to try again.
      failed?.(error)
    } finally {
      going = false
      goButton.disabled = false
    }
  }
  goButton.addEventListener('click', go)

  const lastUsed = keepToOffer(chat.hideKeep, lastKeep)
  remembered.textContent = chat.hideKeep !== null && chat.hideKeep !== undefined ? t`这个对话上次用的：${lastUsed}` : lastKeep !== null && lastKeep !== undefined ? t`上次用的：${lastUsed}` : ''

  box.replaceChildren(
    el('form', { method: 'dialog', class: 'preset-close' }, [el('button', { class: 'btn ghost icon', 'aria-label': t`关闭`, html: ICON_CLOSE })]),
    el('div', { class: 'hf-head' }, [
      el('h2', { text: t`隐藏楼层` }),
      el('span', { class: 'hf-latest', text: t`最新一层 #${last} · 共 ${roundCount(path)} 轮` }),
    ]),
    el('p', { class: 'hint', text: t`隐藏的回合留在对话里，但不再发给模型（比如自己写了总结之后）。随时能取消。` }),
    modeRow,
    el('div', { class: 'hf-numbers' }, [keepRow, spanRow, remembered]),
    strip,
    axis,
    preview,
    note,
    alsoRow,
    keys,
    el('div', { class: 'row end' }, [
      el('button', { type: 'button', class: 'btn ghost', text: t`取消`, onclick: () => box.close() }),
      goButton,
    ]),
  )
  box.addEventListener('close', () => box.remove())
  draw()
  box.showModal()
  ;(state.mode === 'keep' ? keepStep : state.mode === 'span' ? toStep : null)?.field.select()
}

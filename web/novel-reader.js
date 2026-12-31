// @ts-check
// 普通阅读: a book (读小说, web/novel-vn.js) read as plain text, the visual novel off. The transcript shows the chapter
// being read and nothing else; in the place of the box to write in there is a bar with 目录, the chapters before and
// after, and 朗读. The chapter is the book's own (the visual novel opens the same one); the paragraph it was left at is
// kept beside it (server/novel-vn.mjs keepPlace). Nothing here asks a model for anything but 朗读, and that asks first.
//
// 读完接着读: off each time 朗读 is pressed, and set on the player's own bar while a chapter is read: so many chapters
// more, or on and on. `state.run` is one listening, from the press to the stop: what was waiting to be read (a chapter
// opening, being tidied) is read only while its run is still the one going on.
import { t } from '/i18n.js'
import { ACTION_ICONS } from '/menu.js'

const KEEP_AFTER_MS = 700 // the paragraph is kept once the page has stood still this long
const POLL_MS = 2000
const MORE = [0, 1, 3, 5, Infinity] // 读完接着读: how many chapters more
const READY_AT = 8 // blocks left in a chapter when the next one is tidied, so that it can be read without a wait

/** Which of a book's messages the transcript leaves out: all but the last round, the chapter being read (server/chats.mjs readTo). */
export const chapterWindow = chat => ({ starts: [], first: 0, gap: -1, tail: -1, split: -1, middle: 0, omitted: index => index < chat.path.length - 2 })

// A paragraph in the page and in the book differ in what only marks it up (emphasis, quotes drawn, spaces).
const bare = text => String(text == null ? '' : text).replace(/[\s*_~`#>|\\“”"「」『』]/g, '')

/** Which of `texts` (the paragraphs in the page) is the one kept as { line, words }: the nearest that begins so, else the line itself. */
export function paragraphAt(texts, { line = 0, words = '' } = {}) {
  const start = bare(words)
  let best = -1
  if (start) {
    texts.forEach((text, i) => {
      if (bare(text).startsWith(start) && (best < 0 || Math.abs(i - line) < Math.abs(best - line))) best = i
    })
  }
  return best >= 0 ? best : Math.max(0, Math.min(texts.length - 1, line))
}

/**
 * @param deps - { api, el, toast, guard, getChat(), isVn(cardId), showBook(cardId, chatId), openContents(), scrollTo(place),
 *   touched(), readNode(node), stopReading(), tookBook(book), castChanged(cardId), zoom() }
 */
export function initNovelReader(deps) {
  const { api, el, toast, guard, getChat } = deps
  const stage = document.querySelector('.stage')
  const box = document.getElementById('transcript')
  const bar = document.getElementById('book-bar')
  // `info`: what the bar shows (server reading()), of the chapter whose reply is `at`. `target`: where the chapter being
  // opened is to be shown from. `turning`: the chapter asked for while one is still opening.
  const state = { info: null, at: '', target: null, busy: false, wanted: null, reading: '', preparing: '', timer: 0, kept: '', run: null, more: 0, turning: false, left: 0, readied: -1 }

  const icon = path => `<svg viewBox="0 0 20 20" aria-hidden="true">${path}</svg>`
  const button = (cls, svg, label, title, onclick) => el('button', { type: 'button', class: `book-btn ${cls}`, title, 'aria-label': title, onclick }, [el('span', { class: 'book-icon', html: svg }), label ? el('span', { class: 'book-label', text: label }) : null].filter(Boolean))
  const contents = button('book-contents', icon('<path d="M7.5 5h9M7.5 10h9M7.5 15h9M3.6 5h.01M3.6 10h.01M3.6 15h.01"/>'), t`目录`, t`目录：选一章读，也能搜`, () => deps.openContents())
  const back = button('book-back', icon('<path d="m12 4.5-5.5 5.5 5.5 5.5"/>'), t`上一章`, t`上一章（←）`, () => turn(-1))
  const onward = button('book-next', icon('<path d="m8 4.5 5.5 5.5-5.5 5.5"/>'), t`下一章`, t`下一章（→）`, () => turn(1))
  const titleLine = el('b')
  const countLine = el('span')
  const where = el('button', { type: 'button', class: 'book-where', title: t`目录：选一章读，也能搜`, onclick: () => deps.openContents() }, [titleLine, countLine])
  const listen = button('book-listen', ACTION_ICONS.voice, '', t`朗读这一章`, () => press())
  bar.append(contents, back, where, onward, listen)
  const moreWords = n => (n === Infinity ? t`一直读下去` : n ? t`再读 ${n} 章` : t`读完停下`)
  const more = el('select', { class: 'player-more', hidden: true, title: t`读完这一章以后。用云端音色时按字数收费，接着读的也算`, 'aria-label': t`读完这一章以后`, onchange: event => setMore(Number(event.target.value)) })
  document.getElementById('player-redo').before(more)

  const isOn = chat => Boolean(chat && chat.book && chat.book.at) && !deps.isVn(chat.cardId)
  const chapterNode = chat => chat.path[chat.path.length - 1]
  const paragraphs = () => {
    const chat = getChat()
    const article = isOn(chat) && box.querySelector(`.msg[data-id="${CSS.escape(chapterNode(chat).id)}"]`)
    return article ? [...article.querySelectorAll('.msg-body .story p')] : []
  }

  // ─── The place ───────────────────────────────────────────────────────

  /** Scrolls the transcript to the paragraph kept, or to the chapter's title. */
  function goTo(spot) {
    if (!spot || !(spot.line > 0)) return void (box.scrollTop = 0)
    // Asked every frame until the page stands still: looked for once in each drawing.
    if (!found.p || !found.p.isConnected || found.spot !== spot) {
      const lines = paragraphs()
      Object.assign(found, { spot, p: lines[paragraphAt(lines.map(p => p.textContent), spot)] || null })
    }
    if (found.p) box.scrollTop += (found.p.getBoundingClientRect().top - box.getBoundingClientRect().top) / deps.zoom() - 12
  }
  const found = { spot: null, p: null }

  /** The first paragraph in sight: { line, words }. */
  function placeNow() {
    const lines = paragraphs()
    const top = box.getBoundingClientRect().top
    let line = lines.findIndex(p => p.getBoundingClientRect().bottom > top + 4)
    if (line < 0) line = Math.max(0, lines.length - 1)
    return { line, words: lines[line] ? lines[line].textContent.trim().slice(0, 24) : '' }
  }

  function keepPlace() {
    clearTimeout(state.timer)
    state.timer = 0
    const chat = getChat()
    if (!isOn(chat) || state.busy || !state.info || state.at !== chat.book.at || !box.clientHeight) return
    const spot = { chapter: state.info.at, ...placeNow() }
    const key = JSON.stringify([chat.cardId, spot])
    if (key === state.kept) return
    state.kept = key
    api(`/api/novel-vn/${chat.cardId}/spot`, { method: 'PUT', body: spot }).catch(() => { state.kept = '' })
  }

  /** For app.js drawChat: where a book's chat drawn anew is shown from, kept until the reader moves. */
  function placeFor(chat) {
    const spot = state.target && state.target.at === chat.book.at ? state.target.spot : null
    return { chatId: chat.id, nodeId: chat.path[chat.path.length - 2].id, chapter: chat.book.at, moved: false, place: () => goTo(spot) }
  }

  // ─── Turning ─────────────────────────────────────────────────────────

  /** Opens chapter n, shown from `spot` or its start. Asked for again before it is there: the last one asked for is where it ends. */
  const openAt = guard(async (n, spot = null) => {
    const chat = getChat()
    if (!chat || !chat.book) return
    const { cardId } = chat.book
    state.wanted = { n, spot }
    if (state.busy) return paint()
    keepPlace()
    state.busy = true
    try {
      while (state.wanted) {
        const now = state.wanted
        paint()
        const { reading } = await api(`/api/novel-vn/${cardId}/open`, { method: 'POST', body: { chapter: now.n, reading: true } })
        if (state.wanted === now) state.wanted = null
        if (state.wanted) continue
        state.info = reading
        state.target = { at: reading.nodeId, spot: now.spot }
        const shown = getChat()
        // Left for another chat meanwhile: the book is at the chapter the next time it is opened.
        if (!shown || shown.id !== reading.chatId && shown.cardId !== cardId) break
        await deps.showBook(cardId, reading.chatId)
      }
    } finally {
      state.busy = false
      state.wanted = null
      paint()
    }
    scheduleKeep()
  })

  function turn(step) {
    if (!state.info) return
    const from = state.wanted ? state.wanted.n : state.info.at
    const n = from + step
    if (n < 0 || n >= state.info.total) return
    openAt(n)
  }

  // ─── The bar ─────────────────────────────────────────────────────────

  function paint() {
    const { info } = state
    const n = state.wanted ? state.wanted.n : info ? info.at : 0
    titleLine.textContent = !info ? '' : n === info.at ? info.title : t`第 ${n + 1} 章…`
    countLine.textContent = info ? `${n + 1} / ${info.total}` : ''
    back.disabled = !info || n <= 0
    onward.disabled = !info || n >= info.total - 1
    const named = (label, beside) => (beside && n === info.at ? t`${label}：${beside.title}` : label)
    back.title = named(t`上一章（←）`, info && info.before)
    onward.title = named(t`下一章（→）`, info && info.next)
    const chat = getChat()
    const node = isOn(chat) ? chapterNode(chat) : null
    const reading = Boolean(node) && state.reading === node.id
    const preparing = Boolean(node) && (state.turning || state.preparing === node.id)
    listen.classList.toggle('on', reading)
    listen.classList.toggle('busy', preparing)
    listen.querySelector('.book-icon').innerHTML = reading ? ACTION_ICONS.stop : ACTION_ICONS.voice
    const said = state.turning && !state.preparing ? t`马上读下一章，点一下不读了` : preparing ? t`正在整理这一章，好了就开始读；点一下不读了` : reading ? t`停止朗读` : t`朗读这一章`
    listen.title = said
    listen.setAttribute('aria-label', said)
    drawMore(Boolean(state.reading) && Boolean(state.run))
  }

  function drawMore(shown) {
    more.hidden = !shown
    if (!shown || more.dataset.now === String(state.more)) return
    more.dataset.now = String(state.more)
    const counts = MORE.includes(state.more) ? MORE : [...MORE, state.more].sort((a, b) => a - b)
    more.replaceChildren(...counts.map(n => el('option', { value: String(n), text: moreWords(n), selected: n === state.more })))
  }

  /** After the transcript is drawn, and as the visual novel goes on or off. */
  function render(chat) {
    const on = isOn(chat)
    const came = on && bar.hidden
    stage.classList.toggle('book-reading', on)
    bar.hidden = !on
    if (!on) {
      state.at = ''
      return
    }
    // What a chapter is found by is its list, not 回看历史.
    document.getElementById('history-open').hidden = true
    if (state.at === chat.book.at && !came) return paint()
    state.at = chat.book.at
    if (state.info && state.info.cardId !== chat.cardId) state.info = null
    paint()
    if (state.busy) return
    const at = state.at
    api(`/api/novel-vn/${chat.cardId}/reading`).then(({ reading }) => {
      const now = getChat()
      if (!isOn(now) || now.book.at !== at || state.busy) return
      state.info = reading
      paint()
      // Back at the paragraph it was left at, unless the reader has moved already.
      if (reading.place) {
        state.target = { at, spot: reading.place }
        if (!deps.touched()) deps.scrollTo(placeFor(now))
      }
    }).catch(error => toast(error.message))
  }

  // ─── 朗读 ─────────────────────────────────────────────────────────────

  function press() {
    const chat = getChat()
    if (!isOn(chat)) return
    const node = chapterNode(chat)
    if (state.reading === node.id) return deps.stopReading()
    if (state.turning || state.preparing === node.id) return readingStopped()
    deps.readNode(node)
  }

  /** The listening is over: stopped, failed, replaced by another reading, or nothing more to read. `node`: the chapter whose reading ended, no word on a listening gone on to another. */
  function readingStopped(node = null) {
    if (node && state.run && state.run.nodeId !== node.id) return
    Object.assign(state, { run: null, more: 0, turning: false, preparing: '', readied: -1 })
    if (!bar.hidden) paint()
  }

  /** 读完接着读 chosen. Whether each speaker has their own voice is asked now, not when the chapter ends and nobody may be there. */
  const setMore = guard(async n => {
    const chat = getChat()
    const { run } = state
    if (!run || !state.info || !isOn(chat)) return
    // Said once in a listening: a phone shows no title to hold the pointer over.
    if (n && !run.told) {
      run.told = true
      toast(t`读完会自动翻到下一章接着读。用云端音色时按字数收费。`, 5000)
    }
    state.more = n
    paint()
    if (!n) return
    const next = chapterOf(state.reading) + 1
    if (next < state.info.total) {
      const offer = await api(`/api/novel-vn/${chat.cardId}/aloud/${next}`)
      if (offer.offer && offer.choice === 'ask') {
        const choice = await askVoices(offer)
        if (state.run !== run) return
        if (!choice) state.more = 0
        else await api(`/api/novel-vn/${chat.cardId}`, { method: 'PUT', body: { aloud: choice } })
      }
    }
    paint()
    readyNext()
  })

  const chapterOf = nodeId => {
    const node = getChat() && getChat().path.find(item => item.id === nodeId)
    return node && node.chapter != null ? node.chapter : -1
  }

  /** The chapter after the one being read, tidied near this one's end when it is to be read next, each speaker in their own voice. */
  async function readyNext() {
    const chat = getChat()
    const next = chapterOf(state.reading) + 1
    if (!state.more || !next || !state.info || next >= state.info.total || state.left > READY_AT || state.readied === next) return
    // The page turned elsewhere: the reading ends with this chapter (readOn), so the next is not paid for.
    const shown = isOn(chat) ? chapterNode(chat).chapter : -1
    if (shown !== next - 1 && shown !== next) return
    state.readied = next
    const { run } = state
    const offer = await api(`/api/novel-vn/${chat.cardId}/aloud/${next}`).catch(() => ({ offer: false }))
    if (!offer.offer || offer.choice !== 'cast' || state.run !== run || !state.more) return
    // Not come through: it is asked for again as the chapter opens (prepare), and what went wrong is said there.
    await api(`/api/novel-vn/${chat.cardId}/mark`, { method: 'POST', body: { from: next + 1, to: next + 1 } }).catch(() => {})
  }

  /**
   * A chapter read to its end (web/media.js): on to the next one, when that was asked for. The listener may have turned
   * the page themselves: to the next chapter, it is read; anywhere else, they are reading and are not pulled away.
   */
  async function readOn(node) {
    const { run, info } = state
    const chat = getChat()
    // 朗读 pressed on another chapter while this one was still being read: that listening is the one going on.
    if (run && run.nodeId !== node.id) return
    if (!run || !isOn(chat) || node.chapter == null) return readingStopped()
    const next = node.chapter + 1
    const shown = chapterNode(chat).chapter
    if (!state.more || !info || next >= info.total || (shown !== node.chapter && shown !== next)) {
      if (state.more && info && next >= info.total) toast(t`读到最后一章了`)
      return readingStopped()
    }
    state.more -= 1
    state.turning = true
    paint()
    try {
      if (shown !== next) await openAt(next)
      if (state.readied === next) await deps.castChanged(chat.cardId)
      const now = getChat()
      if (state.run !== run) return
      if (!isOn(now) || now.cardId !== chat.cardId || chapterNode(now).chapter !== next) return readingStopped()
      if (!await deps.readNode(chapterNode(now)) && state.run === run) readingStopped()
    } catch (error) {
      if (state.run !== run) return
      toast(error.message)
      readingStopped()
    } finally {
      if (state.run === run) state.turning = false
      paint()
    }
  }

  /** What tidying the chapter for its voices would take, said once for each book: 'plain', 'cast', or '' (neither now). */
  function askVoices({ estimate }) {
    return new Promise(resolve => {
      const window = el('dialog', { class: 'dialog book-voices' })
      const done = answer => {
        window.close()
        window.remove()
        resolve(answer)
      }
      const price = estimate.cost == null ? '' : t`，大约 $${estimate.cost.toFixed(3)}–$${(estimate.costMost == null ? estimate.cost : estimate.costMost).toFixed(3)}`
      window.append(
        el('h2', { text: t`每个人用自己的声音读？` }),
        el('p', { text: t`这一章还不知道每句话是谁说的。先整理一次，就能给每个人配上各自的音色；直接读，所有对白用同一个声音。` }),
        el('p', { class: 'hint', text: t`整理会把这一章发给 ${estimate.model}：${Number(estimate.input).toLocaleString()} 输入 token${price}。只整理要朗读的章节，原文不改。选过就记住，在「目录 → 整理设置」里能改。` }),
        el('div', { class: 'row end' }, [
          el('button', { type: 'button', class: 'btn', text: t`直接读`, onclick: () => done('plain') }),
          el('button', { type: 'button', class: 'btn primary', text: t`整理后分角色读`, onclick: () => done('cast') }),
        ]),
      )
      window.addEventListener('cancel', event => {
        event.preventDefault()
        done('')
      })
      document.body.append(window)
      window.showModal()
    })
  }

  /**
   * Before 朗读 reads a chapter (web/media.js): the message to read, tidied first where the player wants each speaker's
   * own voice; null when it is not to be read after all. undefined, at once, for anything but a chapter read here.
   */
  function beforeReading(node) {
    const chat = getChat()
    if (!isOn(chat) || node.chapter == null) return undefined
    // A press of its own begins a listening; the next chapter of one goes on with it.
    if (state.preparing === node.id) return Promise.resolve(null)
    if (!state.turning) Object.assign(state, { run: {}, more: 0, readied: -1 })
    const { run } = state
    run.nodeId = node.id
    return prepare(chat, node, run).then(ready => (state.run === run ? ready : null))
  }

  async function prepare(chat, node, run) {
    const { cardId } = chat.book
    const offer = await api(`/api/novel-vn/${cardId}/aloud/${node.chapter}`).catch(() => ({ offer: false }))
    if (!offer.offer) return node
    let { choice } = offer
    // Nobody may be there to answer once the chapters go on by themselves (setMore asked): read as it is.
    if (choice === 'ask' && state.turning) return node
    if (choice === 'ask') {
      choice = await askVoices(offer)
      if (!choice) return null
      await api(`/api/novel-vn/${cardId}`, { method: 'PUT', body: { aloud: choice } })
    }
    if (choice !== 'cast') return node
    state.preparing = node.id
    paint()
    try {
      const n = node.chapter
      let { book } = await api(`/api/novel-vn/${cardId}/mark`, { method: 'POST', body: { from: n + 1, to: n + 1 } })
      while (book.chapters[n].state === 'busy' || book.chapters[n].state === 'queued') {
        await new Promise(resolve => setTimeout(resolve, POLL_MS))
        book = (await api(`/api/novel-vn/${cardId}`)).book
      }
      const there = () => state.run === run && isOn(getChat()) && chapterNode(getChat()).id === node.id
      // Turned to another chapter meanwhile: this one is tidied, and is not started over the other.
      if (!there()) return null
      if (book.chapters[n].state !== 'done') toast(t`这一章没整理成，先用同一个声音读：${book.chapters[n].error || ''}`, 7000)
      else {
        deps.tookBook(book)
        await deps.castChanged(cardId)
        await deps.showBook(cardId, book.chatId)
        if (!there()) return null
      }
      return chapterNode(getChat())
    } catch (error) {
      toast(error.message)
      return null
    } finally {
      if (state.run === run) state.preparing = ''
      paint()
    }
  }

  // ─── Hearing of it ───────────────────────────────────────────────────

  function scheduleKeep() {
    clearTimeout(state.timer)
    state.timer = setTimeout(keepPlace, KEEP_AFTER_MS)
  }
  box.addEventListener('scroll', () => bar.hidden || scheduleKeep(), { passive: true })
  document.addEventListener('visibilitychange', () => document.hidden && state.timer && keepPlace())
  document.addEventListener('cicatavern:reading', event => {
    const { state: how, nodeId, line, left } = /** @type {CustomEvent} */ (event).detail
    state.reading = how && !line ? nodeId : ''
    state.left = left
    if (bar.hidden) more.hidden = true
    else {
      paint()
      readyNext()
    }
  })
  document.addEventListener('keydown', event => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key]
    if (!step || bar.hidden || event.defaultPrevented || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return
    // Keys that are someone else's: a field, a menu, a slider, a message's row of buttons, a window over the page.
    if (/** @type {Element} */ (event.target).closest && /** @type {Element} */ (event.target).closest('input, textarea, select, [contenteditable], .msg-tools, [role="menu"], [role="listbox"], [role="separator"]')) return
    if (document.querySelector('dialog[open], .pop-menu')) return
    event.preventDefault()
    turn(step)
  })

  return { isOn, render, placeFor, openAt, beforeReading, readOn, readingStopped, turn }
}

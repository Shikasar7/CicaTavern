// @ts-check
// 读小说 in the page (server/novel-vn.mjs): a novel imported as a card and a chat, read a chapter at a time, in the visual
// novel mode or as plain text (web/novel-reader.js). Here: the window a file is picked in (what it cuts into and what
// tidying it comes to), the book's 目录 for both (a chapter to open, how far tidying is, what it is tidied with), and what
// the visual novel asks of a book: the chapter after this one, and the CG of the chapter just opened.
import { t } from '/i18n.js'
import { inputQuery } from '/finger.js'
import { decodeTextFile } from '/shared/card-edit.js'
import { readEpub } from '/shared/epub.js'
import { chapterList } from '/novel-list.js'
import { readModelContext, readModelPicker, rememberReadModel } from '/novel-read.js'

const count = n => Number(n ?? 0).toLocaleString()
const POLL_MS = 2500
const HOW_KEY = 'cicatavern.novelHow' // 怎么读, as picked last: 'vn' or 'plain'
const inflateRaw = async data => new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer())

/** A picked file as the server takes it: { name, text }, or an epub's { name, chapters }. */
export async function bookFile(file) {
  const bytes = new Uint8Array(await file.arrayBuffer())
  if (/\.epub$/i.test(file.name)) {
    try {
      const book = await readEpub(bytes, inflateRaw)
      return { name: book.title || file.name, chapters: book.chapters }
    } catch {
      throw new Error(t`读不出这个 epub（加了密的电子书读不了）：可以先转成 txt 再导入`)
    }
  }
  const text = decodeTextFile(bytes.buffer)
  if (text == null) throw new Error(t`读不出这个文件的文字：选 txt、md 或 epub`)
  return { name: file.name, text }
}

/** What tidying comes to, in words: tokens in and out, and the price where the model's is known. */
function costWords(estimate) {
  const price = estimate.cost == null ? '' : t`，大约 $${estimate.cost.toFixed(2)}–$${(estimate.costMost ?? estimate.cost).toFixed(2)}`
  return t`${count(estimate.input)} 输入、${count(estimate.output)}–${count(estimate.outputMost)} 输出 token${price}`
}

const STATE_WORDS = { done: t`已整理`, busy: t`整理中`, queued: t`排队`, failed: t`没整理成`, none: '' }

/**
 * @param deps - { api, el, toast, guard, getChat, showBook(cardId, chatId), drawMoment(node, moment, at), castChanged(cardId),
 *   pictureWork(chatId), pictureFailure(nodeId), artIdle(cardId), chapterArt(cardId, need, options), artAuto(cardId),
 *   openArtProgress(cardId) }
 */
const ICON_CLOSE = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="m5 5 10 10M15 5 5 15"/></svg>'

export function initNovelVn(deps) {
  const { api, el, toast, guard } = deps
  // The book of the chat open, as last read: { cardId, view, castAt, cgAsked: Set(nodeId), timer }.
  const now = { cardId: '', view: null, castAt: 0, cgAsked: new Set(), timer: 0, done: new Set(), ahead: new Set() }
  // 提前画 asked of chapters not tidied yet: drawn once they are ({ cardId, chapter }).
  const afterMarking = new Map()
  // 用哪个模型整理 (web/novel-read.js readModelPicker): the 辅助模型, the default and the one picked last up front. A
  // book with none picked is tidied with the 辅助模型, else the default (server/novel-vn.mjs modelRef).
  let pick = null
  const loadModels = async () => {
    pick = await readModelContext(api)
    return pick
  }
  const howLast = () => {
    try { return localStorage.getItem(HOW_KEY) === 'plain' ? 'plain' : 'vn' } catch { return 'vn' }
  }
  const fallbackModel = () => (pick?.helper?.includes('/') ? pick.helper : pick?.main ?? '')

  // ─── 导入 ───────────────────────────────────────────────────────────

  /** The window a novel is imported from; `file`: one picked or dropped already. */
  async function openImport(file = null) {
    await loadModels()
    const box = el('dialog', { class: 'dialog novel-vn-dialog' })
    const body = el('div', { class: 'novel-vn-body' })
    const close = () => {
      box.close()
      box.remove()
    }
    box.addEventListener('close', () => box.remove())
    const picker = el('input', { type: 'file', accept: '.txt,.md,.text,.epub,text/plain,text/markdown,application/epub+zip', hidden: true, onchange: guard(async event => {
      const [picked] = event.target.files
      event.target.value = ''
      if (picked) await read(picked)
    }) })
    const pickButton = el('label', { class: 'btn primary small' }, [t`选文件…`, picker])
    const intro = () => body.replaceChildren(
      el('p', { text: t`导入一部小说，一章一章地读。可以只看文字，也可以放成视觉小说：说话的人有名字、立绘和配音，到了新地方换背景，每章最要紧的一幕画成 CG。文字是原文，一个字不改。` }),
      el('p', { class: 'hint', text: t`选一个 txt、md 或 epub（UTF-8 和 GBK 都认，最多 1000 万字）。选了只是切好章节、估出用量，什么都不发送。` }),
      pickButton,
    )
    const picked = { file: null, sent: null, inspect: null }
    async function read(chosen) {
      body.replaceChildren(el('p', { class: 'hint', text: t`正在读「${chosen.name}」…` }))
      try {
        picked.sent = await bookFile(chosen)
        picked.inspect = await api('/api/novel-vn/inspect', { method: 'POST', body: picked.sent })
      } catch (error) {
        intro()
        body.append(el('p', { class: 'ce-outcome warn', text: error.message }))
        return
      }
      settings()
    }
    function settings() {
      const { inspect, sent } = picked
      const name = el('input', { type: 'text', value: String(sent.name).replace(/\.(txt|md|text|epub)$/i, ''), maxlength: 60, 'aria-label': t`书名` })
      // The model picked last for reading a novel (here or in 从小说抽取) to begin with.
      const chosen = { model: pick?.last ?? '', marking: 'auto', cg: true, how: howLast() }
      const modelRow = el('div', { class: 'novel-vn-model' })
      const drawModel = () => modelRow.replaceChildren(...[readModelPicker(el, pick, chosen.model, ref => {
        chosen.model = ref
        rememberReadModel(api, pick, ref)
        drawModel()
        drawEstimate()
      }, { fallback: fallbackModel, note: t`每章整理一次请求，挑个便宜快的就行；读的时候在目录里也能换。` })].filter(Boolean))
      const style = el('input', { type: 'text', maxlength: 300, placeholder: t`可以不填：比如 厚涂、国风、柔和的光`, 'aria-label': t`画风` })
      const estimateLine = el('p', { class: 'hint' })
      // The book (up to tens of MB) sent again only for a model not priced yet: switching back and forth asks nothing.
      const priced = new Map([['', inspect]])
      const drawEstimate = guard(async () => {
        if (!priced.has(chosen.model)) priced.set(chosen.model, await api('/api/novel-vn/inspect', { method: 'POST', body: { ...sent, model: chosen.model } }))
        const fresh = priced.get(chosen.model)
        const { estimate, first } = fresh
        estimateLine.textContent = !estimate.model
          ? t`还没有能整理章节的模型：先在「设置 → 模型」里添加供应商，或在「配图与声音」里选辅助模型。不整理也能读，只是说话人靠程序认。`
          : chosen.marking === 'off'
            ? t`不整理：不发给模型，说话人和地点靠程序从原文里认，认不准的地方多一些。`
            : first.chapters < estimate.chapters
              ? t`边读边整理：打开哪一章才整理哪一章（顺手把下一章也整理好），发给 ${estimate.model}。前 ${first.chapters} 章大约 ${costWords(first)}；整本 ${estimate.chapters} 章都读完大约 ${costWords(estimate)}。输出多少看模型想得多不多。`
              : t`边读边整理：打开哪一章才整理哪一章（顺手把下一章也整理好），发给 ${estimate.model}。整本 ${estimate.chapters} 章都读完大约 ${costWords(estimate)}。输出多少看模型想得多不多。`
      })
      const plainNote = el('p', { class: 'hint', text: t`不发给模型，导入就能读。每章照样能配图、能朗读；以后随时可以切到视觉小说，切之前会先说要用多少。` })
      // What is only the visual novel's (tidying, CG, the style they are drawn in) shows when it is read as one.
      const drawHow = () => {
        plainNote.hidden = chosen.how !== 'plain'
        for (let row = plainNote.nextElementSibling; row && !row.matches('.row.end'); row = row.nextElementSibling) row.hidden = chosen.how === 'plain'
      }
      const chapters = inspect.chapters
      const list = el('ol', { class: 'novel-vn-peek' }, [
        ...chapters.slice(0, 6).map(chapter => el('li', {}, [el('span', { text: chapter.title }), el('span', { class: 'hint', text: t`${count(chapter.chars)} 字` })])),
        chapters.length > 6 ? el('li', { class: 'hint', text: t`…还有 ${chapters.length - 6} 章` }) : null,
      ].filter(Boolean))
      const start = el('button', { type: 'button', class: 'btn primary', text: t`导入并开始读` })
      start.addEventListener('click', guard(async () => {
        start.disabled = true
        start.textContent = t`正在导入…`
        try {
          const plain = chosen.how === 'plain'
          const made = await api('/api/novel-vn', { method: 'POST', body: { ...sent, name: name.value.trim() || sent.name, model: chosen.model, marking: chosen.marking, cg: chosen.cg, style: style.value.trim(), reading: plain } })
          close()
          try { localStorage.setItem(HOW_KEY, chosen.how) } catch { /* private mode */ }
          toast(plain ? t`导入好了：目录和翻章在底部。想看立绘和配音，点顶栏的「视觉小说」，会先说要用多少。` : t`导入好了：第一章正在整理，先按原文显示，整理好说话人和立绘就跟上。目录在右下角。`, 7000)
          await deps.showBook(made.cardId, made.chatId, { vn: !plain })
        } finally {
          start.disabled = false
          start.textContent = t`导入并开始读`
        }
      }))
      body.replaceChildren(...[
        el('p', {}, [el('b', { text: sent.name }), el('span', { class: 'hint', text: t` · ${count(inspect.chars)} 字 · ${chapters.length} 章` })]),
        list,
        chapters.length < 2 ? el('p', { class: 'ce-outcome warn', text: t`没找到章节标题（「第一章」「Chapter 1」这样单独一行的），按长度切成了几节。` }) : null,
        el('label', { class: 'novel-vn-row' }, [el('span', { text: t`书名` }), name]),
        el('div', { class: 'novel-vn-how', role: 'radiogroup', 'aria-label': t`怎么读` }, [
          ['plain', t`普通阅读`, t`只看文字，一屏一章。不调用模型，不花钱`],
          ['vn', t`视觉小说`, t`立绘、背景、配音，一句一句地读。边读边调用模型，会计费`],
        ].map(([value, label, hint]) => el('label', {}, [
          el('input', { type: 'radio', name: 'novel-how', value, checked: chosen.how === value, onchange: () => { chosen.how = value; drawHow() } }),
          el('span', {}, [el('b', { text: label }), el('small', { text: hint })]),
        ]))),
        plainNote,
        el('label', { class: 'novel-vn-row' }, [el('span', { text: t`整理` }), el('select', { 'aria-label': t`整理`, onchange: event => { chosen.marking = event.target.value; drawEstimate() } }, [
          el('option', { value: 'auto', text: t`边读边整理（推荐）：模型标出谁在说话、表情、地点和新出场的人` }),
          el('option', { value: 'off', text: t`不整理：不花钱，说话人靠程序认` }),
        ])]),
        modelRow,
        el('label', { class: 'novel-vn-row check' }, [el('input', { type: 'checkbox', checked: true, onchange: event => { chosen.cg = event.target.checked } }), el('span', { text: t`每章挑一幕画成 CG（读到那一句时显示，用「配图与声音」里的画图方式）` })]),
        el('label', { class: 'novel-vn-row' }, [el('span', { text: t`画风` }), style]),
        estimateLine,
        el('p', { class: 'hint', text: t`立绘在人物第一次说话时画，背景到了新地点时画，都用「配图与声音」里设好的画图方式，一张一张来。配音用「朗读」里设好的音色，整理时会给每个人挑一个。` }),
        el('div', { class: 'row end' }, [el('button', { type: 'button', class: 'btn', text: t`换一个文件`, onclick: intro }), el('span', { class: 'grow' }), el('button', { type: 'button', class: 'btn', text: t`取消`, onclick: close }), start]),
      ].filter(Boolean))
      drawModel()
      drawEstimate()
      drawHow()
    }
    // Closed from any step (before a file is picked there is no other way out but Esc).
    box.append(el('div', { class: 'preset-close' }, [el('button', { type: 'button', class: 'btn ghost icon', 'aria-label': t`关闭`, title: t`关闭`, html: ICON_CLOSE, onclick: close })]), el('h2', { text: t`读小说` }), body)
    document.body.append(box)
    box.showModal()
    if (file) await read(file)
    else intro()
  }

  // ─── 目录 ───────────────────────────────────────────────────────────

  const viewOf = cardId => api(`/api/novel-vn/${cardId}`).then(answer => answer.book)

  /** The book's 目录: its chapters to open, how far tidying is, what it is tidied with. */
  async function openBook() {
    const chat = deps.getChat()
    const cardId = chat?.book?.cardId
    if (!cardId) return
    await loadModels()
    const vn = deps.isVn(cardId)
    // Itself what the focus goes to as it opens: in the search field, a phone's keyboard would come up over the list.
    const box = el('dialog', { class: `dialog novel-vn-dialog contents${vn ? '' : ' plain'}`, tabindex: '-1' })
    const body = el('div', { class: 'novel-vn-body' })
    let timer = 0
    // Kept across the redraws while chapters are tidied: what was typed into the range, whether 整理设置 is open.
    const typed = { from: '', to: '' }
    let moreOpen = null
    const close = () => box.close()
    box.addEventListener('close', () => {
      clearTimeout(timer)
      box.remove()
    })
    const call = (path, options) => guard(async () => {
      const answer = await api(`/api/novel-vn/${cardId}${path}`, options)
      took(answer.book)
      draw(answer.book)
    })()
    const openAt = guard(async (n, spot) => {
      close()
      await (vn ? openChapter(cardId, n) : deps.readAt(n, spot))
    })
    // 画图: the chapter's pictures; a chapter tidied first shows it here.
    const drawAt = async n => {
      await drawChapter(cardId, n)
      const fresh = await viewOf(cardId).catch(() => null)
      if (fresh && box.open) {
        took(fresh)
        draw(fresh)
      }
    }
    const tools = (chapter, i) => {
      // Read plainly, a chapter is only opened: what tidying and drawing are for is the visual novel's.
      if (!vn) return []
      const word = STATE_WORDS[chapter.state] ?? ''
      const busy = Boolean(shown.job)
      return [
        el('span', { class: 'hint', text: t`${count(chapter.chars)} 字` }),
        word ? el('span', { class: `novel-vn-state ${chapter.state}`, text: word, title: chapter.error ?? '' }) : null,
        chapter.state === 'failed' || chapter.state === 'done'
          ? el('button', { type: 'button', class: 'btn ghost small', text: chapter.state === 'failed' ? t`再试` : t`重新整理`, disabled: busy && chapter.state === 'done', title: chapter.state === 'done' ? t`说话人认错得多时用：重新整理这一章，原来的标注换掉（多花一次）` : chapter.error ?? '', onclick: () => call('/mark', { method: 'POST', body: { from: i + 1, to: i + 1, again: true } }) })
          : null,
        el('button', { type: 'button', class: 'btn ghost small', text: t`画图`, title: t`提前画这一章要用的背景、立绘和 CG（没整理的先整理）`, disabled: shown.marking === 'off' && chapter.state !== 'done', onclick: () => drawAt(i) }),
      ]
    }
    const list = chapterList({ el, tools, onOpen: openAt, find: query => api(`/api/novel-vn/${cardId}/search?q=${encodeURIComponent(query)}`) })
    // The list and its search stay as they are while the rest is drawn again (chapters being tidied): typing goes on.
    const head = el('div')
    const foot = el('div')
    let shown = null
    function draw(book) {
      shown = book
      const busy = Boolean(book.job)
      const from = el('input', { type: 'number', min: 1, max: book.chapters.length, value: typed.from || Math.min(book.chapters.length, book.at + 2), 'aria-label': t`从第几章`, oninput: event => { typed.from = event.target.value } })
      const to = el('input', { type: 'number', min: 1, max: book.chapters.length, value: typed.to || Math.min(book.chapters.length, book.at + 11), 'aria-label': t`到第几章`, oninput: event => { typed.to = event.target.value } })
      // The field being typed in, as it was before this redraw.
      const focused = foot.contains(document.activeElement) ? document.activeElement.getAttribute('aria-label') ?? '' : ''
      const status = book.job
        ? book.job.retry
          ? t`第 ${book.job.retry.chapter + 1} 章出错了：${book.job.retry.message}。一会儿自动再试。`
          : t`正在整理第 ${book.job.running.map(n => n + 1).join(t`、`)} 章${book.job.queued ? t`，还有 ${book.job.queued} 章排着` : ''}…`
        : ''
      const left = book.chapters.filter(chapter => chapter.state !== 'done').length
      const model = book.marking === 'off' ? null : readModelPicker(el, pick, book.model, ref => {
        rememberReadModel(api, pick, ref)
        call('', { method: 'PUT', body: { model: ref } })
      }, { fallback: fallbackModel, note: t`整理到的下一章起用新选的模型。` })
      head.replaceChildren(...[
        el('p', {}, [el('b', { text: book.name }), el('span', { class: 'hint', text: t` · ${count(book.chars)} 字 · ${book.chapters.length} 章${t` · 读到第 ${book.at + 1} 章`}` })]),
        // Up top, not in 整理设置: what the reading costs most is the model it is tidied with. Read plainly it costs nothing.
        vn ? model : null,
      ].filter(Boolean))
      list.update(book)
      foot.replaceChildren(...[
        el('details', { class: 'novel-vn-more', open: (moreOpen ?? (busy && vn)) || undefined, ontoggle: event => { moreOpen = event.target.open } }, [
          el('summary', { text: t`整理设置` }),
          vn ? null : el('p', { class: 'hint', text: t`整理是让模型标出每句话是谁说的。普通阅读只在你点了朗读、又选了分角色读时才整理那一章；切到视觉小说后边读边整理。` }),
          vn ? null : model,
          el('label', { class: 'novel-vn-row' }, [el('span', { text: t`朗读` }), el('select', { 'aria-label': t`普通阅读时点朗读`, onchange: event => call('', { method: 'PUT', body: { aloud: event.target.value } }) }, [
            el('option', { value: 'ask', text: t`没整理的章：先问我`, selected: book.aloud === 'ask' }),
            el('option', { value: 'plain', text: t`没整理的章：直接读，对白一个声音`, selected: book.aloud === 'plain' }),
            el('option', { value: 'cast', text: t`没整理的章：先整理，再分角色读`, selected: book.aloud === 'cast' }),
          ])]),
          el('label', { class: 'novel-vn-row' }, [el('span', { text: t`整理` }), el('select', { 'aria-label': t`整理`, onchange: event => call('', { method: 'PUT', body: { marking: event.target.value } }) }, [
            el('option', { value: 'auto', text: t`边读边整理`, selected: book.marking !== 'off' }),
            el('option', { value: 'off', text: t`不整理（说话人靠程序认）`, selected: book.marking === 'off' }),
          ])]),
          el('label', { class: 'novel-vn-row' }, [el('span', { text: t`提前整理` }), el('select', { 'aria-label': t`提前整理几章`, onchange: event => call('', { method: 'PUT', body: { ahead: Number(event.target.value) } }) }, [0, 1, 2, 3].map(n => el('option', { value: n, text: n ? t`后面 ${n} 章` : t`不提前`, selected: book.ahead === n })))]),
          el('label', { class: 'novel-vn-row check' }, [el('input', { type: 'checkbox', checked: book.cg, onchange: event => call('', { method: 'PUT', body: { cg: event.target.checked } }) }), el('span', { text: t`每章挑一幕画成 CG` })]),
          el('div', { class: 'novel-vn-row' }, [
            el('span', { text: t`一次整理第` }), from, el('span', { text: '–' }), to,
            el('select', { 'aria-label': t`同时整理几章`, onchange: event => call('', { method: 'PUT', body: { parallel: Number(event.target.value) } }) }, [1, 2, 3, 4].map(n => el('option', { value: n, text: t`同时 ${n} 章`, selected: book.parallel === n }))),
            el('button', { type: 'button', class: 'btn small', text: t`整理`, onclick: () => call('/mark', { method: 'POST', body: { from: Number(from.value), to: Number(to.value) } }) }),
          ]),
          left && book.estimate.model ? el('p', { class: 'hint', text: t`还有 ${left} 章没整理：全整理完大约 ${costWords(book.estimate)}。` }) : null,
          book.people.length
            ? el('div', { class: 'novel-vn-people' }, [
                el('p', { class: 'hint', text: t`认识的人（长相写进了「角色名册」，在那里改）：` }),
                el('ul', {}, book.people.map(person => el('li', {}, [el('b', { text: person.name }), el('span', { class: 'hint', text: [person.about, person.voice].filter(Boolean).join(t` · `) })]))),
              ])
            : null,
        ].filter(Boolean)),
        status ? el('p', { class: 'hint novel-vn-status' }, [el('span', { class: 'dots' }), el('span', { text: status })]) : null,
        el('div', { class: 'row end' }, [
          busy ? el('button', { type: 'button', class: 'btn', text: t`停下`, title: t`整理好的章节都留着`, onclick: () => call('/stop', { method: 'POST' }) }) : null,
          vn ? el('button', { type: 'button', class: 'btn', text: t`画图进度`, title: t`正在画的、排着的、画好的和没画成的背景、立绘和 CG`, onclick: () => deps.openArtProgress(cardId) }) : null,
          el('span', { class: 'grow' }),
          el('button', { type: 'button', class: 'btn primary', text: t`关闭`, onclick: close }),
        ].filter(Boolean)),
      ].filter(Boolean))
      if (!list.node.parentNode) body.replaceChildren(head, list.node, foot)
      if (focused) foot.querySelector(`input[aria-label="${CSS.escape(focused)}"]`)?.focus()
      clearTimeout(timer)
      if (busy) timer = setTimeout(async () => {
        const fresh = await viewOf(cardId).catch(() => null)
        if (fresh && box.open) {
          took(fresh)
          draw(fresh)
        }
      }, POLL_MS)
    }
    box.append(el('h2', { text: t`目录` }), body)
    document.body.append(box)
    box.showModal()
    const book = await viewOf(cardId).catch(error => {
      toast(error.message)
      return null
    })
    if (!book) return close()
    took(book)
    draw(book)
    if (inputQuery('(hover: hover) and (pointer: fine)').matches) list.focus()
  }

  /**
   * On the way into the visual novel with a book read plainly till now: what tidying it as it is read takes, asked once a
   * book. → false: it stays as it was.
   */
  async function beforeVn(chat) {
    const { cardId } = chat.book
    const book = await viewOf(cardId).catch(() => null)
    if (!book || book.vnAsked || !book.plain || book.marking === 'off' || !book.estimate.model || book.chapters.every(chapter => chapter.state === 'done')) return true
    const left = book.chapters.filter(chapter => chapter.state !== 'done').length
    const choice = await new Promise(resolve => {
      const box = el('dialog', { class: 'dialog book-voices' })
      const done = answer => {
        box.close()
        box.remove()
        resolve(answer)
      }
      box.append(
        el('h2', { text: t`放成视觉小说，要边读边整理吗？` }),
        el('p', { text: t`整理是让模型标出每句话是谁说的、什么表情、在哪里，立绘、背景和配音才跟得上。不整理也能看，说话的人靠程序认，会有认错的。` }),
        el('p', { class: 'hint', text: t`打开哪一章才整理哪一章（顺手把下一章也整理好），发给 ${book.estimate.model}。剩下 ${left} 章都读完大约 ${costWords(book.estimate)}。立绘、背景和 CG 用「配图与声音」里的画图方式画，付费接口另外计费。` }),
        el('div', { class: 'row end' }, [
          el('button', { type: 'button', class: 'btn', text: t`取消`, onclick: () => done('') }),
          el('button', { type: 'button', class: 'btn', text: t`不整理，直接看`, onclick: () => done('off') }),
          el('button', { type: 'button', class: 'btn primary', text: t`边读边整理`, onclick: () => done('auto') }),
        ]),
      )
      box.addEventListener('cancel', event => {
        event.preventDefault()
        done('')
      })
      document.body.append(box)
      box.showModal()
    })
    if (!choice) return false
    await api(`/api/novel-vn/${cardId}`, { method: 'PUT', body: { vnAsked: true, marking: choice } })
    return true
  }

  /** 打开第 n 章 in the visual novel: the server puts it in the chat, and has it tidied. */
  async function openChapter(cardId, n) {
    const answer = await api(`/api/novel-vn/${cardId}/open`, { method: 'POST', body: { chapter: n } })
    took(answer.book)
    await deps.showBook(cardId, answer.book.chatId)
    watch(cardId)
  }

  // ─── While a book is read ──────────────────────────────────────────

  /** A view of the book of the chat open, newly read: its cast told when it grew, the CG of a chapter newly tidied. */
  function took(book) {
    if (!book || book.cardId !== deps.getChat()?.book?.cardId) return
    const first = now.cardId !== book.cardId
    if (first) Object.assign(now, { cardId: book.cardId, castAt: book.castAt, cgAsked: new Set(), done: new Set() })
    now.view = book
    if (!first && book.castAt !== now.castAt) {
      now.castAt = book.castAt
      deps.castChanged(book.cardId)
    }
    // A chapter whose tidying came in while it was read: its CG now.
    // The rest is what the visual novel draws by itself: nothing is while the book is read plainly.
    if (!deps.isVn(book.cardId)) return
    const chat = deps.getChat()
    const node = chat?.path.find(item => item.id === chat.book.at)
    const state = node?.chapter != null ? book.chapters[node.chapter]?.state : null
    if (state === 'done' && !now.done.has(node.chapter)) {
      now.done.add(node.chapter)
      askCg(chat, node)
    }
    if (node?.chapter != null) drawAhead(book, node.chapter)
    for (const [key, asked] of afterMarking) {
      if (asked.cardId !== book.cardId) continue
      const chapterState = book.chapters[asked.chapter]?.state
      if (chapterState === 'done') {
        afterMarking.delete(key)
        drawChapter(book.cardId, asked.chapter, { asked: true })
      } else if (chapterState === 'failed' || chapterState === 'none') afterMarking.delete(key)
    }
  }

  /**
   * 自动画 ahead of the reading (场景 / 立绘 set to 自动画): the pictures the chapter being read needs further on and the
   * next one's, once each is tidied; the visual novel draws them nearest the reading first.
   */
  const drawAhead = guard(async (book, at) => {
    const auto = deps.artAuto?.(book.cardId)
    if (!auto || (!auto.scenes && !auto.sprites)) return
    for (const n of [at, at + 1]) {
      if (n >= book.chapters.length || book.chapters[n]?.state !== 'done' || now.ahead.has(n)) continue
      now.ahead.add(n)
      const need = await api(`/api/novel-vn/${book.cardId}/needs/${n}`)
      await deps.chapterArt(book.cardId, need, { scenes: auto.scenes, sprites: auto.sprites })
    }
  })

  /** Read again every little while as long as chapters are being tidied (their text, the cast and the CG follow). */
  function watch(cardId) {
    clearTimeout(now.timer)
    now.timer = setTimeout(async () => {
      if (deps.getChat()?.book?.cardId !== cardId) return
      const book = await viewOf(cardId).catch(() => null)
      if (!book) return
      took(book)
      if (book.job) watch(cardId)
    }, POLL_MS)
  }

  /** 这一章的 CG: drawn once, for a chapter tidied whose moment was picked, when it has no picture yet. */
  const askCg = guard(async (chat, node) => {
    if (!now.view?.cg || now.cgAsked.has(node.id) || node.media?.images?.length) return
    if (now.view.chapters[node.chapter]?.state !== 'done') return
    now.cgAsked.add(node.id)
    queueCg(chat.book.cardId, node.chapter, now.view.chapters[node.chapter]?.title ?? '', true)
  })

  // ─── CG, one at a time (画图进度 lists them) ─────────────────────────
  // { cardId, chapter, title, state: waiting | drawing | done | failed, message }; a chapter not opened yet is put in
  // the chat ahead (server placeAhead) for its picture to go with it.
  const cgs = []
  let cgRunning = false
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms))

  // byItself: drawn as the chapter opened, not asked for just now (told to the server).
  function queueCg(cardId, chapter, title, byItself = false) {
    const there = cgs.find(item => item.cardId === cardId && item.chapter === chapter)
    if (there && !byItself) there.byItself = false
    if (there && there.state !== 'failed') return false
    if (there) cgs.splice(cgs.indexOf(there), 1)
    cgs.push({ cardId, chapter, title, byItself, state: 'waiting' })
    runCgs()
    return true
  }

  async function runCgs() {
    if (cgRunning) return
    cgRunning = true
    try {
      // Taken while it waits for the other pictures: shown as waiting (and can still be dropped) until it is drawn.
      const nextCg = () => cgs.find(one => one.state === 'waiting' && !one.taken)
      for (let item = nextCg(); item; item = nextCg()) {
        item.taken = true
        try {
          if (await drawCg(item)) item.state = 'done'
        } catch (error) {
          item.state = 'failed'
          item.message = error.message
        }
        item.taken = false
      }
    } finally {
      cgRunning = false
    }
  }

  async function drawCg(item) {
    const chat = deps.getChat()
    if (chat?.book?.cardId !== item.cardId) throw new Error(t`打开这本书再画`)
    const { cg } = await api(`/api/novel-vn/${item.cardId}/cg/${item.chapter}`)
    if (!cg) throw new Error(t`这一章没挑出要画的一幕（或者「每章挑一幕画成 CG」关着）`)
    const { nodeId, drawn } = await api(`/api/novel-vn/${item.cardId}/place`, { method: 'POST', body: { chapter: item.chapter } })
    if (drawn) return true
    // One picture at a time: after the backgrounds and 立绘 the visual novel is drawing (they come first: they are on screen now).
    for (let waited = 0; !deps.artIdle(item.cardId) && waited < 600; waited++) await wait(2000)
    for (let waited = 0; deps.pictureWork(chat.id).jobs.length && waited < 600; waited++) await wait(1500)
    // Dropped from the list while it waited.
    if (!cgs.includes(item)) return false
    item.state = 'drawing'
    if (!deps.drawMoment({ id: nodeId }, cg.moment, cg.anchor, item.byItself)) throw new Error(t`这一章的图还在画`)
    await wait(500)
    for (let waited = 0; deps.pictureWork(chat.id).jobs.some(job => job.nodeId === nodeId) && waited < 1200; waited++) await wait(1000)
    const failure = deps.pictureFailure?.(nodeId)
    if (failure) throw new Error(failure)
    // Stopped (取消) leaves no reason behind: what the chat has says.
    const after = await api(`/api/novel-vn/${item.cardId}/place`, { method: 'POST', body: { chapter: item.chapter } })
    if (!after.drawn) throw new Error(t`没画成（取消了，或者画到一半断了）`)
    return true
  }

  /** For 画图进度: this card's CG, newest asked last. */
  function bookPictures(cardId) {
    const chatId = deps.getChat()?.id
    return cgs.filter(item => item.cardId === cardId).map(item => ({
      ...item,
      cancel: item.state === 'drawing' ? () => deps.pictureWork(chatId).jobs.forEach(job => job.cancel()) : null,
      remove: item.state === 'waiting' ? () => cgs.splice(cgs.indexOf(item), 1) : null,
      retry: item.state === 'failed' ? () => queueCg(item.cardId, item.chapter, item.title) : null,
    }))
  }

  /**
   * 提前画第 n 章: its backgrounds, 立绘 and CG, asked for (before the rest). A chapter not tidied yet is tidied first and
   * drawn once it is (`asked`: that, the player said yes before).
   */
  const drawChapter = guard(async (cardId, n, { asked = false } = {}) => {
    const book = now.view?.cardId === cardId ? now.view : await viewOf(cardId)
    if (deps.getChat()?.book?.cardId !== cardId) return toast(t`打开这本书再画`)
    const need = await api(`/api/novel-vn/${cardId}/needs/${n}`)
    if (!need.marked) {
      if (book.marking === 'off') return toast(t`这一章没整理，不知道要画什么：在「整理设置」里改成「边读边整理」再画`, 6000)
      if (!confirm(t`第 ${n + 1} 章还没整理：先整理（多花一次整理），整理好后画这一章要用的背景、立绘和 CG。用设置里的画图方式，排在别的图前面，一张一张来；用付费接口时每张都会计费。继续？`)) return
      afterMarking.set(`${cardId}:${n}`, { cardId, chapter: n })
      const answer = await api(`/api/novel-vn/${cardId}/mark`, { method: 'POST', body: { from: n + 1, to: n + 1 } })
      took(answer.book)
      watch(cardId)
      return toast(t`先整理第 ${n + 1} 章，整理好就开始画`, 6000)
    }
    const plan = await deps.chapterArt(cardId, need, { urgent: true, dry: true })
    const cg = need.cg && !cgs.some(item => item.cardId === cardId && item.chapter === n && item.state !== 'failed')
    const scenes = plan.filter(item => item.kind === 'scene').length
    const sprites = plan.length - scenes
    const words = [scenes ? t`${scenes} 张背景` : '', sprites ? t`${sprites} 张立绘` : '', cg ? t`1 张 CG` : ''].filter(Boolean).join(t`、`)
    if (!words) return toast(t`第 ${n + 1} 章要用的背景和立绘都有了${need.cg ? '' : t`，这一章没有要画的 CG`}`)
    if (!asked && !confirm(t`提前画第 ${n + 1} 章要用的 ${words}？用设置里的画图方式，排在别的图前面，一张一张来；进度在「画图进度」里看，可以随时取消。用付费接口时每张都会计费。`)) return
    await deps.chapterArt(cardId, need, { urgent: true })
    if (cg) queueCg(cardId, n, need.title ?? book.chapters[n]?.title ?? '')
    toast(t`第 ${n + 1} 章的 ${words} 排上了：在「画图进度」里看`, 5000)
  })

  return {
    bookPictures,
    beforeVn,
    openImport: guard(openImport),
    openBook: guard(openBook),
    /** A book's card: the book opened at the chapter it was left at (its chat made again when it was deleted), as it is read on this device. */
    resumeBook: guard(async cardId => {
      const { reading } = await api(`/api/novel-vn/${cardId}/reading`)
      if (deps.isVn(cardId)) return openChapter(cardId, reading.at)
      const opened = await api(`/api/novel-vn/${cardId}/open`, { method: 'POST', body: { chapter: reading.at, reading: true } })
      await deps.showBook(cardId, opened.reading.chatId)
    }),
    took,
    /** The visual novel opened a chapter: the book read again (and watched while it is tidied), its CG asked for. */
    bookOpened(chat, node) {
      const cardId = chat.book.cardId
      viewOf(cardId).then(async book => {
        // Opened while the book was read plainly: tidied now that it is the visual novel's. Not one whose tidying was stopped.
        if (book.plain && book.marking !== 'off' && book.chapters[node.chapter]?.state === 'none') {
          book = (await api(`/api/novel-vn/${cardId}/open`, { method: 'POST', body: { chapter: node.chapter } })).book
        }
        took(book)
        if (book.job) watch(cardId)
        const state = book.chapters[node.chapter]?.state
        if (state === 'done') {
          now.done.add(node.chapter)
          askCg(chat, node)
        } else if (book.marking !== 'off' && (state === 'busy' || state === 'queued')) toast(t`这一章还在整理，先按原文显示；整理好后说话人、立绘和背景会跟上。`, 5000)
      }).catch(() => {})
    },
    /** The chapter after the one read, for the end of a chapter: { title, open() } or null. */
    bookNext(chat, node) {
      const cardId = chat?.book?.cardId
      const book = now.view?.cardId === cardId ? now.view : null
      const n = node?.chapter
      if (!book || n == null || n + 1 >= book.chapters.length) return null
      return { title: book.chapters[n + 1].title, open: () => openChapter(cardId, n + 1).catch(error => toast(error.message)) }
    },
  }
}

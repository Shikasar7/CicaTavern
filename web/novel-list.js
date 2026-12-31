// @ts-check
// The chapters of a book as a list to pick from (目录, web/novel-vn.js): found by title, by number or by what is said in
// them, and only the rows in sight are in the page (a book can have thousands). Every row is as high as the next one
// (style.css .novel-row), which is what a place in the list is reckoned by.
import { t } from '/i18n.js'

const SPARE = 8 // rows drawn above and below the ones in sight
const FIND_AFTER_MS = 250 // the text is searched once the typing pauses this long
const FIND_FROM = 2 // characters: fewer are in every chapter

/** The chapters `query` finds by title or number, the one with that number first. */
export function findChapters(chapters, query) {
  const wanted = query.trim().toLowerCase()
  if (!wanted) return []
  const number = /^\d+$/.test(wanted) ? Number(wanted) - 1 : -1
  const found = []
  chapters.forEach((chapter, i) => {
    if (i !== number && chapter.title.toLowerCase().includes(wanted)) found.push(i)
  })
  return chapters[number] ? [number, ...found] : found
}

/**
 * @param options - { el, onOpen(chapter, spot), find(query) → { hits, more } (server/novel-vn.mjs search), tools(chapter, i) → what a
 *   row has after its title }
 * @returns {{ node: HTMLElement, update: (book: any) => void, showCurrent: () => void, focus: () => void }}
 */
export function chapterList({ el, onOpen, find, tools }) {
  let book = null
  /** @type {{ chapter?: number, hit?: any, note?: string }[]} */
  let rows = [] // { chapter } | { hit } | { note }
  let query = ''
  let said = null // the answer for `query`: { hits, more }, null while there is none
  let timer = 0
  let asked = 0
  let drawn = ''

  const input = el('input', { type: 'search', class: 'novel-find', placeholder: t`搜章名、第几章，或正文里的话`, 'aria-label': t`搜章名、第几章，或正文里的话`, autocomplete: 'off', spellcheck: 'false', enterkeyhint: 'search' })
  const here = el('button', { type: 'button', class: 'btn small novel-here', text: t`正在读的`, title: t`回到正在读的那一章`, onclick: () => showCurrent() })
  const above = el('li', { class: 'novel-space', 'aria-hidden': 'true' })
  const below = el('li', { class: 'novel-space', 'aria-hidden': 'true' })
  const list = el('ol', { class: 'novel-vn-chapters' }, [above, below])
  const node = el('div', { class: 'novel-list' }, [el('div', { class: 'novel-list-head' }, [input, here]), list])

  const rowHeight = () => parseFloat(getComputedStyle(list).getPropertyValue('--row')) || 42

  function rowOf(row) {
    if (row.note !== undefined) return el('li', { class: 'novel-row novel-note' }, [el('span', { class: 'hint', text: row.note })])
    if (row.hit) {
      const { hit } = row
      return el('li', { class: 'novel-row novel-vn-chapter novel-hit' }, [
        el('button', { type: 'button', class: 'novel-vn-open', title: hit.title, onclick: () => onOpen(hit.chapter, { line: hit.line, words: hit.words }) }, [
          el('span', { class: 'novel-vn-n', text: String(hit.chapter + 1) }),
          el('span', { class: 'novel-vn-title' }, [hit.before, el('mark', { text: hit.hit }), hit.after]),
        ]),
      ])
    }
    const i = row.chapter
    const chapter = book.chapters[i]
    return el('li', { class: `novel-row novel-vn-chapter${i === book.at ? ' current' : ''}${chapter.read ? ' read' : ''}` }, [
      el('button', { type: 'button', class: 'novel-vn-open', title: chapter.title, ...(i === book.at ? { 'aria-current': 'true' } : {}), onclick: () => onOpen(i, null) }, [
        el('span', { class: 'novel-vn-n', text: String(i + 1) }),
        el('span', { class: 'novel-vn-title', text: chapter.title }),
      ]),
      ...tools(chapter, i).filter(Boolean),
    ])
  }

  /** What the list holds now: every chapter, or what the search found. */
  function gather() {
    if (!query) {
      rows = book.chapters.map((_, i) => ({ chapter: i }))
      return
    }
    rows = findChapters(book.chapters, query).map(chapter => ({ chapter }))
    if (query.length < FIND_FROM) {
      if (!rows.length) rows = [{ note: t`没有这样的章名` }]
    } else if (!said) rows.push({ note: t`正在找正文…` })
    else if (said.error) rows.push({ note: said.error })
    else if (said.hits.length) rows.push({ note: said.more ? t`正文里（前 ${said.hits.length} 处）` : t`正文里（${said.hits.length} 处）` }, ...said.hits.map(hit => ({ hit })))
    else rows.push({ note: rows.length ? t`正文里没有` : t`章名和正文里都没有` })
  }

  function draw(force = false) {
    if (!book) return
    const high = rowHeight()
    const first = Math.max(0, Math.floor(list.scrollTop / high) - SPARE)
    const last = Math.min(rows.length, Math.ceil((list.scrollTop + (list.clientHeight || 400)) / high) + SPARE)
    const key = `${first}-${last}`
    if (!force && key === drawn) return
    drawn = key
    above.style.height = `${first * high}px`
    below.style.height = `${(rows.length - last) * high}px`
    list.replaceChildren(above, ...rows.slice(first, last).map(rowOf), below)
  }

  function toTop(row) {
    list.scrollTop = Math.max(0, row * rowHeight() - (list.clientHeight - rowHeight()) / 2)
    draw(true)
  }

  function showCurrent() {
    if (query) {
      input.value = ''
      search()
    }
    // The spacers first: the list must be as long as it is before it can be scrolled there.
    draw(true)
    toTop(book.at)
  }

  function search() {
    const next = input.value.trim()
    if (next === query) return
    query = next
    said = null
    const mine = ++asked
    clearTimeout(timer)
    if (query.length >= FIND_FROM) {
      timer = setTimeout(async () => {
        const answer = await find(query).catch(error => ({ error: error.message }))
        if (mine !== asked) return
        said = answer
        gather()
        draw(true)
      }, FIND_AFTER_MS)
    }
    gather()
    list.scrollTop = 0
    draw(true)
  }

  input.addEventListener('input', search)
  input.addEventListener('keydown', event => {
    // Enter while a word is being composed picks the word.
    if (event.key !== 'Enter' || event.isComposing) return
    event.preventDefault()
    const row = rows.find(item => item.note === undefined)
    if (!query || !row) return
    if (row.hit) onOpen(row.hit.chapter, { line: row.hit.line, words: row.hit.words })
    else onOpen(row.chapter, null)
  })
  list.addEventListener('scroll', () => draw(), { passive: true })

  return {
    node,
    /** The book as it is now: the rows drawn anew where the list stands. */
    update(next) {
      const first = !book
      const moved = book && book.at !== next.at
      book = next
      here.hidden = book.chapters.length < 12
      gather()
      draw(true)
      if (first || (moved && !query)) requestAnimationFrame(() => showCurrent())
    },
    showCurrent,
    focus: () => input.focus(),
  }
}

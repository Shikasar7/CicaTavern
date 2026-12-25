// 世界书 (the card list's 世界书; 设置 → 世界书与状态 → 挂载的世界书 → 查看条目):
// every imported book as a whole — its name, a note, how far back its keywords
// are looked for, the cards that use it, an export for SillyTavern, a copy —
// and the entries of a book (from the settings, a card's own one too), each with
// its switch and an editor in the preset window's layout, or many at once. A
// chat renders its constant entries into the frozen prefix when it starts, so an
// edit that reaches them leaves the open chat on the old text until the prefix
// is applied again (the bar the preset window shows too); keyword entries and
// templated ones are read every turn.
import { t } from '/i18n.js'
import { countedApi, watchElsewhere } from '/edit-elsewhere.js'
import { NOVEL_TYPES, novelDigest, novelFile, novelPick, novelTiers, novelTop, readModelContext, readModelPicker, rememberReadModel } from '/novel-read.js'

// SillyTavern positions; 2–4 all go to the end of the context here (server/worldbook.mjs isLate).
// 位置 (server/worldbook.mjs depthOf), by SillyTavern's numbers: a constant entry before or after the character data in
// the frozen prefix, or in the chat at a depth; a keyword one with the turn's message (随这一轮), or at a depth.
const AT_DEPTH = 4
const POSITIONS = [[0, t`角色定义前`], [1, t`角色定义后`], [AT_DEPTH, t`聊天中（按深度）`]]
const KEYWORD_POSITIONS = [['turn', t`随这一轮（默认）`], [AT_DEPTH, t`聊天中（按深度）`]]
const DEPTH_TIP = t`深度：从最新一条消息往前数，你说的话和 AI 的回复各算一层。0 是紧挨着回复（你这一轮的话后面），1 是你这一轮的话前面，2 是上一条回复前面，以此类推；9999 是所有聊天消息之前。和酒馆一样，每轮都在这个位置重发，旧的拿掉。深度越大，每轮重新写入缓存的消息越多，花费略高；订阅模型没法改历史，会随这一轮一起发。`

/** { entries, enabled, constant } as the settings count a book. */
export function countEntries(entries) {
  const enabled = entries.filter(e => e.enabled !== false)
  return { entries: entries.length, enabled: enabled.length, constant: enabled.filter(e => e.constant).length }
}

/** "27 条（启用 26，其中常驻 19）" */
export function countText({ entries, enabled, constant }) {
  return t`${entries} 条（启用 ${enabled}，其中常驻 ${constant}）`
}

/** A search box's words, lower-cased: a match has every one of them (the card list, the books, a book's entries). */
export const searchTerms = query => String(query ?? '').toLowerCase().split(/\s+/).filter(Boolean)
export const matchesTerms = (text, terms) => {
  const hay = String(text ?? '').toLowerCase()
  return terms.every(term => hay.includes(term))
}

/** A search box above a list, with the magnifier the history panel has. */
export function searchBox(el, { placeholder, label, onInput }) {
  const input = el('input', { type: 'search', placeholder, 'aria-label': label, autocomplete: 'off', spellcheck: 'false', enterkeyhint: 'search' })
  input.addEventListener('input', () => onInput(input.value))
  const box = el('label', { class: 'list-search' }, [
    el('span', { class: 'list-search-icon', 'aria-hidden': 'true', html: '<svg viewBox="0 0 20 20"><circle cx="9" cy="9" r="5.5" /><path d="m13.2 13.2 3.3 3.3" /></svg>' }),
    input,
  ])
  return { box, input }
}

const titleOf = e => e.comment || e.content.replace(/\s+/g, ' ').trim().slice(0, 24) || t`未命名条目`
// What a book's entry search looks through.
const entryText = e => `${e.comment ?? ''}\n${e.keys?.join('\n') ?? ''}\n${e.content ?? ''}`
const splitKeys = text => text.split(/[,，]/).map(key => key.trim()).filter(Boolean)
// Entries a chat freezes into its prefix (server/worldbook.mjs inPrefix).
const inPrefix = e => e.enabled && e.constant && !e.initvar && !e.dynamic

/** The tag beside an entry's name: what makes it reach the model. */
function kindOf(e) {
  if (e.initvar) return [t`初始变量`, 'off', t`不发给模型：开新对话时读出来当初始状态`]
  if (e.constant) return [t`常驻`, 'on', e.dynamic ? t`每轮按当前状态渲染后随消息发送` : t`写进对话开局时的固定前缀`]
  return [t`关键词`, 'key', t`最近的对话提到关键词时随消息发送`]
}

/** What changing an entry does, under its fields. */
function noteOf(e) {
  if (e.initvar) return t`初始变量（MVU）：不发给模型，开新对话时读出来当初始状态。改了对之后新开的对话生效。`
  if (e.constant && e.dynamic) return t`常驻，含模板或变量宏：每轮按当前状态渲染后随消息发送，改了下一轮就生效。`
  if (e.constant && e.depth != null) return t`常驻，聊天中深度 ${e.depth}：每轮都放在聊天记录里这个位置，关键词不起作用。改了下一轮就生效；这个功能之前开的对话，要先「应用到当前对话」。`
  if (e.constant) return t`常驻：写进对话开局时的固定前缀，关键词不起作用。改了之后，进行中的对话要「应用到当前对话」才会用上。`
  if (e.depth != null) return t`关键词，聊天中深度 ${e.depth}：最近的对话里提到任意一个时，每轮都放在聊天记录里这个位置，改了下一轮就生效。顺序小的排在前面。`
  return t`关键词：最近的对话里提到任意一个时，这一轮随消息发送，改了下一轮就生效。顺序小的排在前面。`
}

/**
 * @param deps - { api, el, toast, guard, saveFile, getChat, getCards, getScanDepth, isGenerating, onChatChanged(chatView), onChanged({ mounts }) }
 *   onChanged runs after every save, so the settings page and the card list
 *   count again; `mounts` names the books whose cards changed here.
 */
/**
 * @param deps - { …, openTalk(options) (talk-dialog.js: 对话修改 on the book shown) }
 */
export function initBooks({ api, el, toast, guard, saveFile, getChat, getCards, getScanDepth, isGenerating, onChatChanged, onChanged, openTalk, onDeleted }) {
  const $ = id => document.getElementById(id)
  const dialog = $('book-dialog')
  const saves = countedApi(api)
  api = saves.api
  const state = {
    card: null, // the card the settings page is for; null from the card list's 世界书
    books: [], // nav: [{ id, name, own, counts }]; a card's own book is card-<card id>, as chats know it
    mounted: new Set(), // imported books ticked for the card in the settings page
    selected: null,
    detail: null, // { id, name, description, scanDepth, complete, entries }
    query: '',
    open: new Set(), // expanded entry uids
    panels: new Set(), // open sections above the entries: 'settings', 'cards'
    picking: false, // 多选
    picked: new Set(), // entry uids ticked in 多选
    target: null, // the book picked to copy or move them to ('' a new one), kept while ticking more
    stale: new Set(), // book ids edited in the prefix since the open chat applied them
    remounted: new Set(), // of those, books the open chat's card took on or let go of here
    find: '', // the search above the books: names, notes, and every book's entries
    everything: new Map(), // book id → its entries, read once for that search; dropped when the books change
    reading: null, // while they are read
  }
  const urlOf = id => (id.startsWith('card-') ? `/api/cards/${id.slice(5)}/book` : `/api/worldbooks/${id}`)
  const navOf = id => state.books.find(b => b.id === id)
  const usedBy = id => getCards().filter(c => (c.worldbookIds ?? []).includes(id))

  /** Whether the open chat has this book in its prefix: its card's own, or one its card has mounted. */
  function chatUses(chat, id) {
    if (!chat) return false
    if (id === `card-${chat.cardId}` || navOf(id)?.global) return true
    return (getCards().find(c => c.id === chat.cardId)?.worldbookIds ?? []).includes(id)
  }
  // The open chat's prefix is behind this book: edited, or taken on or let go of by its card.
  const staleInChat = id => state.stale.has(id) && (chatUses(getChat(), id) || (Boolean(getChat()) && state.remounted.has(id)))

  /**
   * The nav from the imported books (GET /api/worldbooks); the card's own book keeps its place and counts. With a card,
   * what it uses comes first: its own book, then the ones it mounts and the global ones, then the rest.
   */
  function setBooks(list) {
    const card = state.card
    const own = state.books.find(b => b.own)
    const imported = list.map(b => ({ id: b.id, name: b.name, description: b.description ?? '', own: false, global: Boolean(b.global), counts: { entries: b.entries, enabled: b.enabled, constant: b.constant } }))
    const inUse = b => b.global || state.mounted.has(b.id)
    state.books = [
      ...(card && (card.bookEntries || own) ? [own ?? { id: `card-${card.id}`, name: t`卡里自带（${card.name}）`, own: true, counts: { entries: card.bookEntries, enabled: card.bookEnabled, constant: card.bookConstant } }] : []),
      ...(card ? [...imported.filter(inUse), ...imported.filter(b => !inUse(b))] : imported),
    ]
  }

  /** What a book is to the card the window is for (or, with none, to the cards): its tag in the nav. */
  function navTag(b) {
    if (b.own) return t`自带 · 在用`
    if (state.card) return b.global ? t`全局 · 在用` : state.mounted.has(b.id) ? t`在用` : ''
    const users = usedBy(b.id).length
    return b.global ? t`全局` : users ? t`${users} 张卡在用` : ''
  }

  // Searching the books: a name or note matches at once; entries match once every book has been read.
  const finder = searchBox(el, {
    placeholder: t`搜索书名、备注或条目`,
    label: t`搜索世界书`,
    onInput: value => {
      state.find = value
      renderNav()
      if (searchTerms(value).length) guard(readEverything)()
    },
  })
  $('book-list').before(finder.box)

  /** Every book's entries, for the search: the shown book's as they are now, the others read once. */
  async function readEverything() {
    const missing = state.books.filter(b => !state.everything.has(b.id) && b.id !== state.detail?.id)
    if (!missing.length || state.reading) return
    state.reading = Promise.all(missing.map(b => api(urlOf(b.id)).then(book => state.everything.set(b.id, book.entries))))
    try {
      await state.reading
    } finally {
      state.reading = null
      renderNav()
    }
  }

  /** How many of a book's entries the search finds; null while they are being read. */
  function hitsIn(b, terms) {
    const entries = b.id === state.detail?.id ? state.detail.entries : state.everything.get(b.id)
    return entries ? entries.filter(e => matchesTerms(entryText(e), terms)).length : null
  }

  /**
   * @param card - the card the settings page is for; none from the card list.
   * @param books - imported books (GET /api/worldbooks); fetched when not given.
   * @param mounted - ids of the books ticked for the card.
   * @param select - the book to show: card-<id> or an imported one's id.
   */
  async function open({ card = null, books, mounted = [], select: wanted } = {}) {
    state.card = card
    state.mounted = new Set(mounted)
    state.books = []
    state.find = ''
    finder.input.value = ''
    state.everything.clear()
    setBooks(books ?? await api('/api/worldbooks'))
    await select(navOf(wanted) ? wanted : state.books[0]?.id ?? null)
    if (!dialog.open) dialog.showModal()
    // On a phone, straight to the book that was picked (style.css .show-main).
    dialog.querySelector('.preset-layout').classList.toggle('show-main', Boolean(wanted && navOf(wanted)))
  }

  /** @param query - the entry search to open the book with (from the search above the books). */
  async function select(id, query = '') {
    // The book left keeps its entries as edited here, for the search across books.
    if (state.detail) state.everything.set(state.detail.id, state.detail.entries)
    state.novelOpen = false
    state.selected = id
    state.query = query
    state.open.clear()
    state.picking = false
    state.picked.clear()
    state.detail = id ? await api(urlOf(id)) : null
    renderNav()
    renderMain()
  }

  async function refreshBooks() {
    setBooks(await api('/api/worldbooks'))
    // Entries may have gone to another book: read them again when searched.
    state.everything.clear()
    renderNav()
    if (searchTerms(state.find).length) await readEverything()
  }

  function renderNav() {
    const terms = searchTerms(state.find)
    const rows = []
    for (const b of state.books) {
      const hits = terms.length ? hitsIn(b, terms) : 0
      if (terms.length && !hits && !matchesTerms(`${b.name}\n${b.description ?? ''}`, terms)) continue
      const tag = navTag(b)
      const using = Boolean(state.card) && (b.own || b.global || state.mounted.has(b.id))
      // Opened from the search, a book shows the entries it found.
      rows.push(el('li', { class: state.selected === b.id ? 'active' : '', onclick: () => guard(select)(b.id, hits ? state.find.trim() : '') }, [
        el('div', { class: 'item-title' }, [el('span', { class: 'item-main', text: b.name }), tag ? el('span', { class: `tag${using ? ' on' : ''}`, text: tag }) : null]),
        el('div', { class: 'item-sub' }, [hits ? el('span', { class: 'book-hits', text: t`${hits} 条匹配` }) : null, hits ? ' · ' : null, countText(b.counts)]),
      ]))
    }
    if (terms.length && !rows.length) rows.push(el('li', { class: 'list-none', text: state.reading ? t`正在搜索…` : t`没有找到「${state.find.trim()}」` }))
    else if (terms.length && state.reading) rows.push(el('li', { class: 'list-none', text: t`正在搜索条目…` }))
    $('book-list').replaceChildren(...rows)
  }

  // ─── Main column ──────────────────────────────────────────────────────
  /** Title, what the book is to the card (or to the cards), its actions, and the apply bar. */
  function headParts() {
    const detail = state.detail
    const own = navOf(detail.id)?.own
    const card = state.card
    const users = own ? [] : usedBy(detail.id)
    const where = own
      ? t`「${card.name}」卡里自带，这张卡的每个对话都用。重新导入这张卡来更新时，会换成文件里的版本，这里的修改不保留。`
      : navOf(detail.id)?.global
        ? t`全局世界书：每张卡的对话都用，不用挂到卡上。`
        : card
        ? state.mounted.has(detail.id)
          ? t`挂在「${card.name}」上。挂着这本的每张卡都会用到这里的修改。`
          : t`没挂在「${card.name}」上：在下面「用到它的卡」里勾上，才对这张卡生效。`
        : users.length
          ? t`${users.length} 张卡在用，它们的对话都会用到这里的修改。`
          : t`还没有卡用它：在下面「用到它的卡」里勾上才生效。`
    return [
      el('header', { class: 'preset-head' }, [
        el('h3', { class: 'preset-title', text: own ? t`卡里自带的世界书` : detail.name }),
        el('div', { class: 'preset-meta', text: [countText(countEntries(detail.entries)), where].join(t`。`) }),
        el('div', { class: 'preset-actions' }, own ? [
          talkButton(),
          el('button', { class: 'btn small', type: 'button', text: t`导出`, title: t`存成 SillyTavern 的世界书 JSON：可以在 SillyTavern 里导入，也可以搬到另一台设备`, onclick: guard(exportOwn) }),
          el('button', { class: 'btn small', type: 'button', text: t`抽出为单独的世界书`, title: t`复制成一本单独的世界书，可以挂到别的卡上，或者设成全局；这张卡还用它自带的这份`, onclick: guard(extractOwn) }),
        ] : [
          talkButton(),
          el('button', { class: 'btn small', type: 'button', text: t`导出`, title: t`存成 SillyTavern 的世界书 JSON：可以在 SillyTavern 里导入，也可以搬到另一台设备`, onclick: guard(exportBook) }),
          el('button', { class: 'btn small', type: 'button', text: t`复制一份`, title: t`复制出一本一样的，改它不影响原来这本；新的一本先不挂到卡上`, onclick: guard(copyBook) }),
          // Not asked about, so a double click must not take the one that comes in its place too.
          el('button', { class: 'btn small danger', type: 'button', text: t`删除`, onclick: guard(event => event.detail < 2 && removeBook()) }),
        ]),
      ]),
      staleInChat(detail.id) ? el('div', { class: 'preset-apply' }, [
        el('span', { text: t`当前对话的固定前缀还是改动前的版本。应用后，下一轮会重新写入一次缓存。` }),
        el('button', { class: 'btn small primary', type: 'button', disabled: isGenerating(), text: t`应用到当前对话`, onclick: guard(applyToChat) }),
      ]) : null,
    ]
  }

  function renderHead() {
    $('book-headwrap')?.replaceChildren(...headParts().filter(Boolean))
  }

  // ─── 从小说抽取 ─────────────────────────────────────────────────────────
  // A novel, or any long text, read a stretch at a time into entries (server/forge/novel.mjs). Nothing is sent till
  // 开始抽取; it goes on in the background, is stopped and taken up again, and ends as a list to pick a new book from.
  async function openNovel() {
    state.novelOpen = true
    state.selected = null
    state.detail = null
    state.novel = await api('/api/novel').catch(() => null)
    // The models it can be read with (换模型接着读), the 辅助模型, the default and the one picked last.
    state.readPick = await readModelContext(api)
    state.novelPicked = null
    state.novelSeen = null
    state.novelName = undefined
    // The ticks come back all on: the tier that picked them does too.
    state.novelTier = 'full'
    renderNav()
    renderMain()
    dialog.querySelector('.preset-layout').classList.add('show-main')
    pollNovel()
  }

  function pollNovel() {
    clearTimeout(state.novelPoll)
    if (!state.novelOpen || !state.novel?.novel?.job || !dialog.open) return
    state.novelPoll = setTimeout(async () => {
      const data = await api('/api/novel').catch(() => null)
      if (data && state.novelOpen) {
        state.novel = data
        renderMain()
      }
      pollNovel()
    }, 2000)
  }

  const novelCall = (path, options) => guard(async () => {
    state.novel = await api(`/api/novel${path}`, options)
    renderMain()
    pollNovel()
  })()

  async function pickNovel(file) {
    if (!file) return
    state.novelPicked = null
    state.novelSeen = null
    state.novelName = undefined
    state.novelTier = 'full'
    await novelCall('', { method: 'POST', body: await novelFile(file) })
  }

  function renderNovel() {
    const novel = state.novel?.novel
    const head = el('header', { class: 'preset-head' }, [el('div', { class: 'preset-title' }, [el('h3', { text: t`从小说抽取世界书` })])])
    if (!state.novel) {
      $('book-main').replaceChildren(head, el('div', { class: 'preset-empty' }, [el('p', { text: t`这个功能要重启一次 CicaTavern 才能用。` })]))
      return
    }
    if (!novel) {
      $('book-main').replaceChildren(head, el('div', { class: 'book-novel' }, [
        el('p', { text: t`把一部小说、一份很长的设定整本读完，抽成一本世界书：人物、地点、势力、物品、设定和发生过的大事，一样一条，对话里提到名字时才发给模型。` }),
        el('p', { class: 'hint', text: t`选一个文本文件（txt、md，UTF-8 和 GBK 都认，最多 1000 万字）。选了只是切好段、估出用量，点「开始抽取」才发送。Word 和 PDF 先另存成 txt。` }),
        readModelPicker(el, state.readPick, state.readPick?.last, ref => {
          rememberReadModel(api, state.readPick, ref)
          renderMain()
        }, { fallback: () => state.readPick?.main, note: t`读书的请求多，挑个便宜快的就行。选了文件后照它估用量，读的时候也能换。` }),
        novelPick(el, guard, pickNovel),
      ]))
      return
    }
    const { job, stage } = novel
    const busy = Boolean(job)
    const top = novelTop(el, novel, {
      limit: n => novelCall('', { method: 'PUT', body: { limit: n } }),
      parallel: n => novelCall('', { method: 'PUT', body: { parallel: n } }),
      model: ref => {
        rememberReadModel(api, state.readPick, ref)
        return novelCall('', { method: 'PUT', body: { model: ref } })
      },
      auto: on => novelCall('', { method: 'PUT', body: { auto: on } }),
      run: () => novelCall('/run', { method: 'POST' }),
      redo: list => novelCall('/run', { method: 'POST', body: { redo: list } }),
      runAll: guard(async () => {
        await api('/api/novel', { method: 'PUT', body: { limit: 0 } })
        await novelCall('/run', { method: 'POST' })
      }),
      stop: guard(async () => {
        await api('/api/novel/stop', { method: 'POST' })
        state.novel = await api('/api/novel')
        renderMain()
        pollNovel()
      }),
      drop: () => novelCall('', { method: 'DELETE' }),
    }, { pick: state.readPick })
    // 梗概: written on asking, and then an entry of the book that is always there.
    const digest = novelDigest(el, novel, {
      write: () => novelCall('/digest', { method: 'POST' }),
      keep: value => novelCall('', { method: 'PUT', body: { digest: value } }),
    }, t`写成世界书时放在最前面，作为一条常驻条目，让模型一直知道全书的大概。不想要就留空`)
    if (!novel.entries.length) {
      $('book-main').replaceChildren(head, top)
      return
    }
    // What was noted, a kind at a time: all of it picked till the user unpicks.
    state.novelPicked = state.novelPicked ?? (new Set(novel.entries.map(entry => entry.name)))
    for (const entry of novel.entries) if (!state.novelSeen?.has(entry.name)) state.novelPicked.add(entry.name)
    state.novelSeen = new Set(novel.entries.map(entry => entry.name))
    const picked = state.novelPicked
    // 带多少: 详细 (all, whole) till another is picked; picking one picks its entries over again.
    const tier = state.novelTier ?? 'full'
    const tiers = novelTiers(el, novel, tier, {
      tier: each => {
        state.novelTier = each
        const names = novel.tiers?.[each]?.names
        state.novelPicked = new Set(names ?? novel.entries.map(entry => entry.name))
        renderMain()
      },
      shorter: each => novelCall('', { method: 'PUT', body: { shorten: each } }),
    })
    const name = el('input', { type: 'text', maxlength: 100, 'aria-label': t`世界书的名字`, placeholder: t`世界书的名字`, oninput: () => { state.novelName = name.value } })
    name.value = state.novelName ?? novel.name
    const save = el('button', { type: 'button', class: 'btn primary small', disabled: busy, text: t`把勾上的 ${[...picked].filter(item => state.novelSeen.has(item)).length} 条写成一本世界书`, onclick: guard(async () => {
      const book = await api('/api/novel/save', { method: 'POST', body: { name: name.value, picked: [...picked], tier } })
      await refreshBooks()
      onChanged?.()
      toast(t`已写成世界书「${book.name}」${book.entries} 条。小说和笔记还留着，不用了点「不要了」。` + (book.off ? t`其中 ${book.off} 条的名字只有一个字，先关着：一个字的关键词到处都会触发。要用就给它加个长一点的关键词再打开。` : ''), book.off ? 10000 : undefined)
      await select(book.id)
    }) })
    const groups = Object.keys(NOVEL_TYPES).flatMap(type => {
      const list = novel.entries.filter(entry => entry.type === type)
      if (!list.length) return []
      return [el('details', { class: 'book-novel-group', open: type === Object.keys(NOVEL_TYPES)[0] }, [
        el('summary', { text: t`${NOVEL_TYPES[type]} · ${list.length}` }),
        el('ul', { class: 'book-novel-list' }, list.map(entry => el('li', {}, [
          el('label', { class: 'check-row' }, [
            el('input', { type: 'checkbox', checked: picked.has(entry.name), onchange: event => { if (event.target.checked) picked.add(entry.name); else picked.delete(entry.name); save.textContent = t`把勾上的 ${[...picked].filter(item => state.novelSeen.has(item)).length} 条写成一本世界书` } }),
            el('b', { text: entry.name }),
            entry.aliases.length ? el('span', { class: 'hint', text: entry.aliases.join(t`、`) }) : null,
            entry.parts > 1 ? el('span', { class: 'hint', text: stage === 'ready' ? t`${entry.parts} 处合成` : t`${entry.parts} 处，还没合并` }) : null,
          ]),
          el('p', { class: 'book-novel-text', text: entry.content }),
        ]))),
      ])]
    })
    $('book-main').replaceChildren(...[head, top, digest, el('div', { class: 'book-novel' }, [
      stage === 'ready'
        ? el('p', { class: 'hint', text: t`读完了。不要的条目去掉勾，写成世界书后每一条还能再改；它是一本单独的世界书，挂到卡上才生效。` })
        : el('p', { class: 'hint', text: t`还没读完，下面是到现在记下的。现在就写成世界书也可以，同名的几段笔记会原样接在一起。` }),
      tiers,
      el('div', { class: 'row book-novel-save' }, [name, save]),
      ...groups,
    ])].filter(Boolean))
  }

  function renderMain() {
    if (state.novelOpen) return renderNovel()
    const detail = state.detail
    if (!detail) {
      $('book-main').replaceChildren(el('div', { class: 'preset-empty' }, [
        el('p', { text: t`还没有导入的世界书。` }),
        el('p', { class: 'small', text: t`点左上角「导入」选 SillyTavern 的世界书 JSON（也可以直接拖进窗口），或者「新建」一本空的。` }),
      ]))
      return
    }
    const own = navOf(detail.id)?.own
    const search = el('input', { type: 'search', placeholder: t`搜索条目名称、关键词或内容`, value: state.query })
    search.addEventListener('input', () => { state.query = search.value.trim(); filterRows() })
    $('book-main').replaceChildren(...[
      el('div', { id: 'book-headwrap' }, headParts().filter(Boolean)),
      own ? null : el('div', { class: 'book-panels' }, [settingsPanel(), cardsPanel()]),
      el('div', { class: 'preset-tools' }, [
        search,
        detail.entries.length ? el('button', { type: 'button', class: `btn small${state.picking ? ' primary' : ''}`, text: state.picking ? t`完成` : t`多选`, title: t`勾选几条，一起启用、停用、复制、移动或删除`, onclick: togglePicking }) : null,
        el('button', { type: 'button', class: 'btn small', text: t`＋ 新增条目`, onclick: guard(addEntry) }),
      ]),
      state.picking ? bulkBar() : null,
      detail.entries.length
        ? sortable(el('ul', { class: `prompt-list book-entries${state.picking ? ' picking' : ''}`, id: 'book-entries' }, detail.entries.map(entryRow)))
        : el('div', { class: 'preset-empty' }, [
            el('p', { text: t`这本世界书还没有条目。` }),
            el('p', { class: 'small', text: t`可以一条条新增，也可以说说这本书写什么，让向导写出来。` }),
            el('button', { type: 'button', class: 'btn small primary', text: t`用对话来写`, onclick: () => talkAbout() }),
          ]),
    ].filter(Boolean))
    filterRows()
  }

  /** A section above the entries that stays open or closed as the player left it. */
  function panel(key, summary, body) {
    const box = el('details', { class: 'book-panel', 'data-panel': key }, [el('summary', {}, summary), el('div', { class: 'book-panel-body' }, body)])
    box.open = state.panels.has(key)
    box.addEventListener('toggle', () => (box.open ? state.panels.add(key) : state.panels.delete(key)))
    return box
  }

  /** What 书的设置 says when closed. */
  function settingsSummary() {
    const d = state.detail
    return [
      navOf(d.id)?.global ? t`全局` : '',
      d.scanDepth ? t`扫描最近 ${d.scanDepth} 条` : t`扫描深度跟随设置（${getScanDepth()} 条）`,
      d.description.trim() ? t`有备注` : '',
    ].filter(Boolean).join(' · ')
  }

  /** Name, note, scan depth, and the keyword matching of every entry at once. */
  function settingsPanel() {
    const d = state.detail
    const name = el('input', { value: d.name, maxlength: '100', 'aria-label': t`名称` })
    name.addEventListener('change', guard(async () => {
      if (!name.value.trim()) {
        name.value = d.name
        throw new Error(t`名字不能空着`)
      }
      if (name.value.trim() !== d.name) await saveInfo({ name: name.value }, t`已改名`)
      name.value = d.name
    }))
    const depth = el('input', { type: 'number', min: '1', max: '100', step: '1', value: d.scanDepth ?? '', placeholder: t`跟随设置（${getScanDepth()}）`, 'aria-label': t`扫描深度` })
    depth.addEventListener('change', guard(async () => {
      await saveInfo({ scanDepth: depth.value === '' ? null : Number(depth.value) }, t`已保存，下一轮生效`)
      depth.value = d.scanDepth ?? ''
    }))
    const note = el('textarea', { rows: '3', maxlength: '4000', placeholder: t`只给自己看，不发给模型`, 'aria-label': t`备注` })
    note.value = d.description
    note.addEventListener('change', guard(async () => {
      if (note.value !== d.description) await saveInfo({ description: note.value }, t`已保存`)
    }))
    const global = el('input', { type: 'checkbox', class: 'switch', checked: Boolean(navOf(d.id)?.global) })
    global.addEventListener('change', guard(async () => {
      try {
        await saveGlobal(global.checked)
      } catch (error) {
        global.checked = !global.checked
        throw error
      }
    }))
    return panel('settings', [el('span', { text: t`书的设置` }), el('span', { class: 'book-panel-sub', id: 'book-settings-sub', text: settingsSummary() })], [
      el('label', { class: 'check-row book-check book-global' }, [global, el('span', { text: t`全局：所有对话都用` })]),
      el('p', { class: 'prompt-note', text: t`打开后，每张卡的对话都用这本，不用一张张挂；和挂在卡上的同时开着也只算一次。常驻条目写在对话开局时的固定前缀里，进行中的对话要「应用到当前对话」才会用上。` }),
      el('div', { class: 'prompt-fields book-fields' }, [
        field(t`名称`, name),
        field(t`扫描深度`, depth),
      ]),
      el('p', { class: 'prompt-note', text: t`扫描深度：在最近几条消息里找这本书的关键词，空着跟随「设置 → 世界书与状态 → 扫描与状态」。只影响这本的关键词条目，下一轮就生效。` }),
      field(t`备注`, note, 'wide'),
      el('div', { class: 'book-match' }, [
        el('span', { class: 'book-match-label', text: t`整本的关键词` }),
        matchAll('caseSensitive', t`区分大小写`),
        matchAll('wholeWords', t`整词匹配`),
      ]),
      el('p', { class: 'prompt-note', text: t`勾上或取消，就套用到这本的每个条目；单个条目在它的编辑里改。整词匹配只对英文这类用空格分词的关键词起作用。` }),
    ])
  }

  /** A box for one matching rule over the whole book: ticked when all have it, half when some do. */
  function matchAll(key, label) {
    const entries = state.detail.entries
    const on = entries.filter(e => e[key]).length
    const box = el('input', { type: 'checkbox', checked: entries.length > 0 && on === entries.length, disabled: !entries.length })
    box.indeterminate = on > 0 && on < entries.length
    box.addEventListener('change', guard(async () => {
      const value = box.checked
      await save({ entries: entries.map(e => ({ uid: e.uid, [key]: value })) }, { quiet: true })
      toast(value ? t`这本的 ${entries.length} 个条目都开了「${label}」` : t`这本的 ${entries.length} 个条目都关了「${label}」`)
      redraw()
    }))
    return el('label', { class: 'check-row book-check' }, [box, el('span', { text: label }), el('span', { class: 'book-panel-sub', text: `${on}/${entries.length}` })])
  }

  /** Every card, ticked when it uses this book; a tick saves at once. */
  function cardsPanel() {
    const id = state.detail.id
    const cards = getCards()
    const using = new Set(usedBy(id).map(c => c.id))
    const list = el('div', { class: 'book-cards' }, cards.map(c => {
      const box = el('input', { type: 'checkbox', value: c.id, checked: using.has(c.id) })
      box.addEventListener('change', guard(async () => {
        try {
          await saveCards(list, c, box.checked)
        } catch (error) {
          box.checked = !box.checked
          throw error
        }
      }))
      return el('label', { class: 'check-row book-check' }, [
        box,
        el('span', { class: 'book-card-name', text: c.name }),
        c.group ? el('span', { class: 'book-panel-sub', text: c.group }) : null,
        c.archived ? el('span', { class: 'book-panel-sub', text: t`已归档` }) : null,
      ])
    }))
    const global = navOf(id)?.global
    return panel('cards', [el('span', { text: t`用到它的卡` }), el('span', { class: 'book-panel-sub', text: global ? t`全局：每张卡都用` : using.size ? t`${using.size} 张` : t`还没有` })], [
      global ? el('p', { class: 'book-global-note', text: t`这本是全局的，每张卡的对话都用，不用在这里勾。这里勾上的卡在取消全局后照旧挂着。` }) : null,
      cards.length ? list : el('p', { class: 'prompt-note', text: t`还没有角色卡。` }),
      el('p', { class: 'prompt-note', text: t`勾上的卡，它的每个对话都用这本：关键词条目下一轮就生效；常驻条目写在对话开局时的固定前缀里，进行中的对话要「应用到当前对话」或重建前缀。` }),
    ])
  }

  /** 全局 on or off: every chat takes the book on or lets it go, the open one's prefix included. */
  async function saveGlobal(on) {
    const id = state.detail.id
    const { prefix } = await api(`/api/worldbooks/${id}/global`, { method: 'PUT', body: { global: on } })
    const nav = navOf(id)
    if (nav) nav.global = on
    if (prefix && getChat()) {
      state.stale.add(id)
      state.remounted.add(id)
    }
    await onChanged?.({ globals: true })
    renderNav()
    redraw()
    toast(on ? t`已设为全局：每张卡的对话都用这本` : t`不再是全局：只有挂着它的卡用`)
  }

  async function saveCards(list, card, ticked) {
    const id = state.detail.id
    const ids = [...list.querySelectorAll('input:checked')].map(box => box.value)
    const { changed } = await api(`/api/worldbooks/${id}/cards`, { method: 'PUT', body: { ids } })
    // The settings page's tick for its card follows.
    if (state.card?.id === card.id && changed.includes(card.id)) {
      if (ticked) state.mounted.add(id)
      else state.mounted.delete(id)
    }
    // The open chat's card took it on or let it go: its prefix is behind if the book has constant entries.
    const chat = getChat()
    if (chat && changed.includes(chat.cardId) && state.detail.entries.some(inPrefix)) {
      state.stale.add(id)
      state.remounted.add(id)
    }
    await onChanged?.({ mounts: [id] })
    renderNav()
    redraw()
    toast(ticked ? t`「${card.name}」挂上了这本` : t`「${card.name}」不再挂这本`)
  }

  /** The cards whose own book ticked entries can go into (one without a book gets one): the window's card first. */
  function ownTargets(from) {
    const here = state.card?.id
    const cards = getCards().filter(c => `card-${c.id}` !== from && (!c.archived || c.id === here))
    return [...cards.filter(c => c.id === here), ...cards.filter(c => c.id !== here)]
  }

  /** The bar over the entries in 多选. */
  function bulkBar() {
    const d = state.detail
    const n = state.picked.size
    const others = state.books.filter(b => !b.own && b.id !== d.id)
    const cards = ownTargets(d.id)
    const target = el('select', { 'aria-label': t`复制或移动到` }, [
      ...others.map(b => el('option', { value: b.id, text: b.name, selected: b.id === state.target })),
      el('option', { value: '', text: t`新建一本…`, selected: state.target === '' }),
      cards.length ? el('optgroup', { label: t`卡里自带的世界书` }, cards.map(c => el('option', { value: `card-${c.id}`, text: t`${c.name}（卡里自带）`, selected: `card-${c.id}` === state.target }))) : null,
    ])
    target.addEventListener('change', () => (state.target = target.value))
    const none = !n
    return el('div', { class: 'book-bulk', id: 'book-bulk' }, [
      el('span', { class: 'book-bulk-count', text: t`已选 ${n} 条` }),
      el('button', { type: 'button', class: 'btn small ghost', text: t`全选`, title: t`选中搜索出来的全部条目`, onclick: pickAll }),
      el('button', { type: 'button', class: 'btn small ghost', text: t`全不选`, disabled: none, onclick: () => { state.picked.clear(); redraw() } }),
      el('span', { class: 'book-bulk-gap' }),
      el('button', { type: 'button', class: 'btn small', text: t`启用`, disabled: none, onclick: guard(() => switchPicked(true)) }),
      el('button', { type: 'button', class: 'btn small', text: t`停用`, disabled: none, onclick: guard(() => switchPicked(false)) }),
      el('span', { class: 'book-bulk-to' }, [
        target,
        el('button', { type: 'button', class: 'btn small', text: t`复制`, disabled: none, onclick: guard(() => transfer(target.value, false)) }),
        el('button', { type: 'button', class: 'btn small', text: t`移动`, disabled: none, onclick: guard(() => transfer(target.value, true)) }),
      ]),
      el('button', { type: 'button', class: 'btn small danger', text: t`删除`, disabled: none, onclick: guard(removePicked) }),
    ])
  }

  function togglePicking() {
    state.picking = !state.picking
    state.picked.clear()
    redraw()
  }

  function pickAll() {
    for (const row of document.querySelectorAll('#book-entries .prow')) if (!row.hidden) state.picked.add(row.dataset.uid)
    redraw()
  }

  function entryRow(e) {
    const more = el('div', { class: 'prow-more' }, el('div'))
    const row = el('li', { class: `prow${e.enabled ? '' : ' off'}${state.open.has(e.uid) ? ' open' : ''}${state.picked.has(e.uid) ? ' picked' : ''}`, 'data-uid': e.uid }, [line(), more])
    if (state.open.has(e.uid)) fillEditor(more, e, row)

    /** Switch, name, keys, tag and size: built again after each save. */
    function line() {
      const pick = el('input', { type: 'checkbox', class: 'book-pick', checked: state.picked.has(e.uid), 'aria-label': t`选中「${titleOf(e)}」` })
      pick.addEventListener('change', () => setPicked(pick.checked))
      const toggle = el('input', { type: 'checkbox', class: 'switch', checked: e.enabled, 'aria-label': t`启用「${titleOf(e)}」` })
      toggle.addEventListener('change', guard(async () => {
        const enabled = toggle.checked
        row.classList.toggle('off', !enabled)
        try {
          await save({ entries: [{ uid: e.uid, enabled }] }, { quiet: true })
        } catch (error) {
          toggle.checked = !enabled
          row.classList.toggle('off', enabled)
          throw error
        }
      }))
      const [label, cls, tip] = kindOf(e)
      const opened = state.open.has(e.uid)
      const name = el('button', { type: 'button', class: 'prow-name', text: titleOf(e), title: state.picking ? t`选中或取消` : t`展开编辑`, 'aria-expanded': String(opened), onclick: expand })
      // In 多选 the whole line ticks the entry, apart from its own controls.
      const tick = event => {
        if (state.picking && !event.target.closest('input, button')) setPicked(!state.picked.has(e.uid))
      }
      return el('div', { class: 'prow-line', onclick: tick }, [
        el('span', { class: 'drag-handle', title: t`拖动调整在列表里的位置（发给模型的先后看「顺序」）`, 'aria-hidden': 'true', text: '⋮⋮' }),
        pick,
        toggle,
        name,
        e.keys.length ? el('span', { class: 'book-keys', title: e.keys.join(', '), text: e.keys.join(t`、`) }) : null,
        el('span', { class: `strategy ${cls}`, title: tip, text: label }),
        // 聊天中（按深度）, as the preset's list shows its own.
        e.depth != null && !e.initvar ? el('span', { class: 'badge role', title: t`聊天中，深度 ${e.depth}`, text: `@${e.depth}` }) : null,
        el('span', { class: 'prow-size', text: t`${e.content.length.toLocaleString()} 字` }),
        el('button', { type: 'button', class: 'prow-edit', title: t`编辑名称、关键词、位置和内容`, 'aria-label': t`编辑「${titleOf(e)}」`, text: '✎', onclick: () => expand(true) }),
      ])
    }
    /** In 多选 a click on the name ticks the entry; the pen still opens it. */
    function expand(edit = false) {
      if (state.picking && edit !== true) {
        setPicked(!state.picked.has(e.uid))
        return
      }
      const opening = !row.classList.contains('open')
      if (opening) {
        fillEditor(more, e, row)
        state.open.add(e.uid)
        // Next frame, so the grid-row transition runs from 0fr.
        requestAnimationFrame(() => row.classList.add('open'))
      } else {
        state.open.delete(e.uid)
        row.classList.remove('open')
      }
      row.querySelector('.prow-name')?.setAttribute('aria-expanded', String(opening))
    }
    function setPicked(on) {
      if (on) state.picked.add(e.uid)
      else state.picked.delete(e.uid)
      row.classList.toggle('picked', on)
      const box = row.querySelector('.book-pick')
      if (box) box.checked = on
      $('book-bulk')?.replaceWith(bulkBar())
    }
    row.refresh = () => {
      row.querySelector('.prow-line').replaceWith(line())
      row.classList.toggle('off', !e.enabled)
      const note = row.querySelector('.prompt-note')
      if (note) note.textContent = noteOf(e)
    }
    return row
  }

  // 拖动调整顺序 (web/sort-rows.js): where an entry sits in the list; its 顺序 number decides where it goes in the prompt.
  function sortable(list) {
    import('/sort-rows.js')
      .then(({ sortRows }) => sortRows(list, {
        rows: '.prow[data-uid]',
        handle: '.drag-handle',
        key: 'uid',
        onMove: guard(async uids => {
          try {
            await save({ arrange: uids }, { quiet: true })
          } catch (error) {
            renderMain()
            throw error
          }
        }),
      }))
      .catch(() => {})
    return list
  }

  /** Name, trigger, position, order, keys, matching and the text; each saves when it changes. */
  function fillEditor(more, e, row) {
    const holder = more.firstChild
    if (holder.firstChild) return
    const name = el('input', { value: e.comment, maxlength: '200', placeholder: t`没有名称`, 'aria-label': t`名称` })
    const kind = el('select', { 'aria-label': t`触发方式` }, [
      el('option', { value: 'constant', text: t`常驻`, selected: e.constant }),
      el('option', { value: 'keyword', text: t`关键词`, selected: !e.constant }),
    ])
    // 位置, by the trigger: its choices are drawn again when that changes. 聊天中（按深度） shows the depth beside it.
    const position = el('select', { 'aria-label': t`位置`, title: t`随这一轮：和你这一轮的话一起发，留在历史里，之后几轮提到也不重复发（省钱，缓存稳）。聊天中（按深度）：和酒馆的「@深度」一样，每轮都插在聊天记录里指定的位置。` })
    const fillPosition = () => {
      const choices = e.constant ? POSITIONS : KEYWORD_POSITIONS
      const now = e.depth != null ? AT_DEPTH : e.constant ? e.position : 'turn'
      // A keyword entry before or after the character data goes with the turn's message all the same.
      const known = choices.some(([value]) => value === now) || (!e.constant && e.position <= 1)
      position.replaceChildren(...[
        ...choices.map(([value, text]) => el('option', { value: String(value), text, selected: value === now })),
        // Positions this app treats like one of the above keep their SillyTavern number until changed.
        known ? null : el('option', { value: String(e.position), text: t`保持原样（SillyTavern 位置 ${e.position}）`, selected: true }),
      ].filter(Boolean))
    }
    fillPosition()
    const depth = el('input', { type: 'number', min: '0', max: '9999', step: '1', value: String(e.depth ?? 4), 'aria-label': t`深度`, title: DEPTH_TIP })
    const depthField = field(t`深度`, depth)
    const showDepth = () => (depthField.hidden = e.depth == null)
    showDepth()
    const order = el('input', { type: 'number', step: '1', value: String(e.order), 'aria-label': t`顺序` })
    const keys = el('input', { value: e.keys.join(', '), placeholder: t`用逗号分开，例如：雪, 小雪`, spellcheck: 'false', 'aria-label': t`关键词` })
    const secondary = e.secondaryKeys?.length ? el('input', { value: e.secondaryKeys.join(', '), spellcheck: 'false', 'aria-label': t`次要关键词` }) : null
    const area = el('textarea', { spellcheck: 'false', 'aria-label': t`内容` })
    area.value = e.content

    const edit = (control, change, after) => control.addEventListener('change', guard(async () => {
      await save({ entries: [{ uid: e.uid, ...change() }] })
      row.refresh()
      after?.()
    }))
    name.addEventListener('change', guard(async () => {
      if (name.value.trim() === e.comment) return
      await save({ entries: [{ uid: e.uid, comment: name.value }] })
      row.refresh()
    }))
    edit(kind, () => ({ constant: kind.value === 'constant' }), () => {
      fillPosition()
      showDepth()
      fillRecursion()
    })
    // 随这一轮 is where a keyword entry before or after the character data goes: 0, as SillyTavern's own default.
    edit(position, () => ({ position: position.value === 'turn' ? 0 : Number(position.value) }), () => {
      showDepth()
      depth.value = String(e.depth ?? 4)
    })
    edit(depth, () => ({ position: AT_DEPTH, depth: Math.max(0, Math.min(9999, Math.trunc(Number(depth.value) || 0))) }), () => (depth.value = String(e.depth ?? 0)))
    edit(order, () => ({ order: Number(order.value) }))
    // Keys come back cleaned, written the way the field shows them.
    edit(keys, () => ({ keys: splitKeys(keys.value) }), () => (keys.value = e.keys.join(', ')))
    if (secondary) edit(secondary, () => ({ secondaryKeys: splitKeys(secondary.value) }), () => (secondary.value = e.secondaryKeys.join(', ')))
    area.addEventListener('change', guard(async () => {
      if (area.value === e.content) return
      await save({ entries: [{ uid: e.uid, content: area.value }] })
      row.refresh()
    }))
    const match = (key, label, tip) => {
      const box = el('input', { type: 'checkbox', checked: e[key] })
      box.addEventListener('change', guard(async () => {
        try {
          await save({ entries: [{ uid: e.uid, [key]: box.checked }] })
        } catch (error) {
          box.checked = !box.checked
          throw error
        }
      }))
      return el('label', { class: 'check-row book-check', title: tip }, [box, el('span', { text: label })])
    }
    // 递归 (server/worldbook.mjs recursionFlags): SillyTavern's three switches, kept in the entry's extra.
    const recursion = (key, label, tip) => {
      const box = el('input', { type: 'checkbox', checked: Boolean(e.extra?.[key]) })
      box.addEventListener('change', guard(async () => {
        try {
          await save({ entries: [{ uid: e.uid, [key]: box.checked }] })
        } catch (error) {
          box.checked = !box.checked
          throw error
        }
      }))
      return el('label', { class: 'check-row book-check', title: tip }, [box, el('span', { text: label })])
    }

    // 递归 (drawn for the trigger, again when it changes): a constant entry goes every turn whatever names it, so only
    // whether it brings others along is its to say; a variables entry is not sent at all.
    const keywordOnly = [
      recursion('excludeRecursion', t`不被别的条目触发`, t`只有对话里提到关键词才发；别的条目内容里提到不算`),
      recursion('delayUntilRecursion', t`只能被别的条目触发`, t`对话里直接提到关键词不发；要先触发一条内容里提到它的条目，才一起发`),
    ]
    const prevent = recursion('preventRecursion', t`不触发别的条目`, '')
    const recursionRow = el('div', { class: 'prompt-field wide book-match book-recursion', hidden: e.initvar }, [
      el('span', { class: 'book-recursion-label', text: t`递归` }),
      keywordOnly[0],
      prevent,
      keywordOnly[1],
    ])
    const fillRecursion = () => {
      for (const box of keywordOnly) box.hidden = e.constant
      prevent.title = e.constant
        ? t`这一条的内容里提到别的条目的关键词，不会每轮把它们带出来。设置里「世界书递归触发」选「开，常驻条目也算」时才用得上`
        : t`这一条的内容里提到别的条目的关键词，不会把它们带出来`
    }
    fillRecursion()
    holder.append(el('div', { class: 'prompt-editor' }, [
      el('div', { class: 'prompt-fields' }, [
        field(t`名称`, name),
        field(t`触发方式`, kind),
        field(t`位置`, position),
        depthField,
        field(t`顺序`, order),
        field(t`关键词`, keys, 'wide'),
        secondary ? field(t`次要关键词`, secondary, 'wide') : null,
        el('div', { class: 'prompt-field wide book-match' }, [
          match('caseSensitive', t`区分大小写`, t`关键词的大小写要和对话里一致才算提到`),
          match('wholeWords', t`整词匹配`, t`英文关键词要作为完整的词出现，lamp 不算提到 lamps`),
        ]),
        recursionRow,
      ]),
      el('p', { class: 'prompt-note', text: noteOf(e) }),
      area,
      el('div', { class: 'prompt-actions' }, [
        el('button', { type: 'button', class: 'btn small ghost', text: t`按意见改`, title: t`在「对话修改」里说说这一条想怎么改`, onclick: () => talkAbout({ id: `entry:${e.uid}`, label: titleOf(e) }) }),
        el('button', { type: 'button', class: 'btn small danger', text: t`删除条目`, onclick: guard(() => removeEntry(e)) }),
      ]),
    ]))
  }

  function field(label, control, extra = '') {
    return el('label', { class: `prompt-field${extra ? ` ${extra}` : ''}` }, [el('span', { text: label }), control])
  }

  function filterRows() {
    const terms = searchTerms(state.query)
    for (const row of document.querySelectorAll('#book-entries .prow')) {
      const e = state.detail.entries.find(x => x.uid === row.dataset.uid)
      row.hidden = terms.length > 0 && !(e && matchesTerms(entryText(e), terms))
    }
  }

  /** The book's entries arrived again (a save, a move): kept objects stay bound to open editors. */
  function takeEntries(entries) {
    const byUid = new Map(state.detail.entries.map(e => [e.uid, e]))
    state.detail.entries = entries.map(fresh => {
      const kept = byUid.get(fresh.uid) ?? {}
      // A switch turned off can take the last of the entry's extra with it.
      if (!('extra' in fresh)) delete kept.extra
      return Object.assign(kept, fresh)
    })
    const nav = navOf(state.detail.id)
    if (nav) nav.counts = countEntries(state.detail.entries)
    const kept = new Set(entries.map(e => e.uid))
    for (const uid of [...state.picked]) if (!kept.has(uid)) state.picked.delete(uid)
  }

  /** What a save that reached the prefix says. */
  function prefixNote(id) {
    return chatUses(getChat(), id) ? t`已保存。当前对话还在用改动前的固定前缀，点「应用到当前对话」后生效。` : t`已保存。常驻条目写在对话开局时的固定前缀里：新对话直接用新的，进行中的对话要在「设置 → 更多」里重建前缀。`
  }

  /**
   * Save a patch (server/worldbook.mjs editBook). Entries keep their objects,
   * so open editors stay bound to them. A switch flipped says nothing unless
   * it reached the prefix.
   */
  async function save(patch, { quiet = false } = {}) {
    const id = state.selected
    const result = await api(urlOf(id), { method: 'PUT', body: patch })
    takeEntries(result.entries)
    if (result.prefix) state.stale.add(id)
    renderNav()
    renderHead()
    onChanged?.()
    if (result.prefix) toast(prefixNote(id), 6000)
    else if (!quiet) toast(t`已保存，下一轮生效`)
    return result
  }

  /** The book's own fields (server/worldbook.mjs editBookInfo); none of them is in a prefix. */
  async function saveInfo(change, said) {
    const result = await api(urlOf(state.selected), { method: 'PUT', body: change })
    Object.assign(state.detail, { name: result.name, description: result.description, scanDepth: result.scanDepth })
    const nav = navOf(state.selected)
    if (nav) nav.name = result.name
    renderNav()
    renderHead()
    const sub = $('book-settings-sub')
    if (sub) sub.textContent = settingsSummary()
    onChanged?.()
    toast(said)
  }

  /** The entries drawn again where they were (the window scrolls as one page). */
  function redraw() {
    const main = $('book-main')
    const scroll = main.scrollTop
    renderMain()
    main.scrollTop = scroll
  }

  /** A save that adds or removes rows: the list is drawn again where it was. */
  async function restructure(patch) {
    const result = await save(patch, { quiet: true })
    redraw()
    return result
  }

  async function addEntry() {
    const { added } = await restructure({ add: { comment: t`新条目` } })
    if (!added) return
    state.open.add(added)
    redraw()
    const row = document.querySelector(`#book-entries .prow[data-uid="${CSS.escape(added)}"]`)
    row?.classList.add('open')
    row?.scrollIntoView({ block: 'center' })
    row?.querySelector('.prompt-field input')?.select()
  }

  async function removeEntry(e) {
    if (!confirm(t`删除条目「${titleOf(e)}」？`)) return
    state.open.delete(e.uid)
    await restructure({ remove: [e.uid] })
    toast(t`已删除「${titleOf(e)}」`)
  }

  // ─── Many entries at once ─────────────────────────────────────────────
  async function switchPicked(enabled) {
    const uids = [...state.picked]
    const { prefix } = await save({ entries: uids.map(uid => ({ uid, enabled })) }, { quiet: true })
    redraw()
    // One that reached the prefix has said so already.
    if (!prefix) toast(enabled ? t`已启用 ${uids.length} 条` : t`已停用 ${uids.length} 条`)
  }

  async function removePicked() {
    const uids = [...state.picked]
    if (!confirm(t`删除选中的 ${uids.length} 个条目？`)) return
    for (const uid of uids) state.open.delete(uid)
    await restructure({ remove: uids })
    toast(t`已删除 ${uids.length} 条`)
  }

  /** Copies (or moves) the ticked entries to another imported book, a card's own (card-<id>), or a new one (`to` empty). */
  async function transfer(to, move) {
    const uids = [...state.picked]
    let name = ''
    if (!to) {
      const own = navOf(state.selected)?.own
      name = prompt(t`新世界书的名字`, t`${own ? state.card?.name ?? '' : state.detail.name}（摘录）`)?.trim() ?? ''
      if (!name) return
    }
    const from = state.selected
    const result = await api('/api/worldbooks/transfer', { method: 'POST', body: { from, to, uids, move, name } })
    if (move) {
      takeEntries(result.from.entries)
      for (const uid of uids) state.open.delete(uid)
      if (result.from.prefix) state.stale.add(from)
    }
    if (result.to.prefix) state.stale.add(result.to.id)
    const owner = result.to.card
    if (owner) {
      const nav = navOf(result.to.id)
      if (nav) nav.counts = { entries: result.to.entries, enabled: result.to.enabled, constant: result.to.constant }
      // The window's card may have had no book till now: it is listed from here on.
      if (state.card?.id === owner.id) state.card = { ...state.card, bookEntries: owner.bookEntries, bookEnabled: owner.bookEnabled, bookConstant: owner.bookConstant }
    }
    const into = owner ? t`卡里自带（${owner.name}）` : result.to.name
    // A new book is where the next ones go too.
    state.target = result.to.id
    state.picked.clear()
    await refreshBooks()
    redraw()
    await onChanged?.()
    const said = move ? t`已把 ${uids.length} 条移到「${into}」` : t`已把 ${uids.length} 条复制到「${into}」`
    // Constant entries left or arrived in a book the open chat uses.
    const behind = (move && result.from.prefix && chatUses(getChat(), from)) || (result.to.prefix && chatUses(getChat(), result.to.id))
    toast(behind ? [said, t`当前对话的固定前缀还是改动前的版本，要「应用到当前对话」才会跟着变。`].join(t`。`) : said, behind ? 6000 : 3000)
  }

  // ─── 对话修改 (talk-dialog.js) ─────────────────────────────────────────
  function talkButton() {
    return el('button', { class: 'btn small', type: 'button', text: t`对话修改`, title: t`说说想怎么改，向导把要改的条目整条写出来，勾上的才会改进书里`, onclick: () => talkAbout() })
  }

  /** The talk on the book shown; `aim` keeps the first request to one entry. */
  function talkAbout(aim = null) {
    const id = state.selected
    const own = navOf(id)?.own
    const empty = () => !state.detail?.entries.length
    openTalk?.({
      url: `/api/talk/book/${id}`,
      title: t`对话修改世界书`,
      name: own ? t`「${state.card?.name ?? ''}」卡里自带` : state.detail.name,
      aim,
      intro: () => (empty()
        ? t`说说这本世界书写什么：世界的规则、人物、地点、组织……向导一条条写出来，勾上的才会写进书里，写完还能接着说怎么改。`
        : t`说说想怎么改这本世界书：向导把要改的条目整条写出来，改前改后对照着给你看，勾上的才会改进书里。也可以只是问问，比如哪些设定互相矛盾。`),
      ideas: () => (empty()
        ? [t`修仙世界：三个宗门、两座城，灵气正在枯竭`, t`现代都市：深夜才营业的花店和它的常客`]
        : [t`给人物条目补全关键词`, t`查查有没有互相矛盾的设定`, t`太长的条目拆成几条`]),
      placeholder: target => (target ? t`「${target.label}」想怎么改，比如：写短一点，加上她的口头禅` : empty() ? t`说说这本书写什么，比如：一座雨夜才开门的旧城` : t`说说想怎么改，比如：给每个人物补上外号当关键词`),
      busy: job => (job.step === 'pick' ? t`书比较长，先看目录挑要读的条目…` : job.chars ? t`正在写，已经写了 ${job.chars.toLocaleString()} 字…` : t`正在读这本世界书…`),
      changeTitle: change => {
        if (change.kind === 'bookInfo') return t`书名和简介`
        if (change.kind === 'newEntry') return t`新条目 · ${change.name}`
        if (change.kind === 'removeEntry') return t`删除条目 · ${change.title || t`未命名条目`}`
        return t`条目 · ${change.title || t`未命名条目`}`
      },
      changeWhere: change => {
        if (change.kind === 'bookInfo') return [t`不发给模型`, 'off', t`给玩家看的`]
        if (change.enabled === false) return [t`停用`, 'off', t`不再发给模型`]
        const constant = change.mode ? change.mode === 'constant' : change.constant
        return constant ? [t`常驻`, 'on', t`写进对话开局时的固定前缀`] : [t`关键词`, 'key', t`最近的对话提到关键词时随消息发送`]
      },
      changeNotes: change => {
        const notes = []
        if (change.kind === 'bookInfo' && change.name) notes.push(t`书名：${change.beforeName} → ${change.name}`)
        if (change.kind === 'entry' && change.name) notes.push(t`名称：${change.title || t`未命名条目`} → ${change.name}`)
        if (change.kind === 'newEntry' || change.keys) notes.push(t`关键词：${(change.keys ?? []).join(t`、`) || t`（无）`}`)
        if (change.mode) notes.push(change.mode === 'constant' ? t`改成常驻：写进对话开局时的固定前缀` : t`改成关键词触发`)
        if (change.kind === 'newEntry' && change.constant) notes.push(t`常驻：写进对话开局时的固定前缀`)
        if (change.enabled !== undefined) notes.push(change.enabled ? t`启用` : t`停用`)
        return notes
      },
      targetLabel: target => (target === 'book' ? t`书名和简介` : t`条目 ${target.slice(6)}`),
      onApplied: result => talked(id, result, t`已改进书里：${result.applied} 处`),
      onUndone: result => talked(id, result, t`已撤销这次修改`),
    })
  }

  /** What the talk applied or undid: the book drawn again, the prefix bar if it reached it. */
  async function talked(id, result, said) {
    if (result.prefix) state.stale.add(id)
    if (state.selected === id) {
      state.detail = { ...state.detail, ...result.book, entries: state.detail.entries }
      takeEntries(result.book.entries)
      redraw()
    }
    await refreshBooks()
    await onChanged?.()
    // Constant entries changed in a book the open chat uses.
    const behind = result.prefix && chatUses(getChat(), id)
    toast(behind ? [said, t`当前对话的固定前缀还是改动前的版本，要「应用到当前对话」才会跟着变。`].join(t`。`) : said, behind ? 6000 : 3000)
  }

  // ─── Whole books ──────────────────────────────────────────────────────
  async function exportBook() {
    const file = await api(`/api/worldbooks/${state.selected}/export`)
    saveFile(t`世界书-${file.name}.json`, JSON.stringify(file, null, 2), state.detail.complete
      ? t`可以在 SillyTavern 的「世界信息」里导入，也可以导入另一台设备的 CicaTavern。`
      : t`这本导入得早，没留下 SillyTavern 里另外的字段（深度、分组等），导出的是这里记得的部分。可以在 SillyTavern 的「世界信息」里导入。`)
  }

  /** The card's own book as SillyTavern's world file, with the fields its card file has (server/worldbook.mjs standaloneBook). */
  async function exportOwn() {
    const file = await api(`/api/cards/${state.selected.slice(5)}/book/export`)
    saveFile(t`世界书-${file.name}.json`, JSON.stringify(file, null, 2), t`可以在 SillyTavern 的「世界信息」里导入，也可以导入另一台设备的 CicaTavern。`)
  }

  /** The card's own book copied out as a book of its own, shown with its settings open (全局 is there). */
  async function extractOwn() {
    const cardName = state.card?.name ?? ''
    const name = prompt(t`新世界书的名字`, state.detail.name)?.trim()
    if (!name) return
    const book = await api(`/api/cards/${state.selected.slice(5)}/book/extract`, { method: 'POST', body: { name } })
    await refreshBooks()
    state.panels.add('settings')
    await select(book.id)
    onChanged?.()
    toast(t`已抽出为「${book.name}」。要每张卡都用，在「书的设置」里勾上「全局」；要给别的卡用，在「用到它的卡」里勾上。「${cardName}」还用它自带的那份，设成全局后它的对话里会有两份。`, 9000)
  }

  async function copyBook() {
    const copy = await api(`/api/worldbooks/${state.selected}/copy`, { method: 'POST', body: {} })
    await refreshBooks()
    await select(copy.id)
    onChanged?.()
    toast(t`已复制为「${copy.name}」`)
  }

  async function removeBook() {
    const { id, name } = state.detail
    const { detached, changeId } = await api(`/api/worldbooks/${id}`, { method: 'DELETE' })
    state.mounted.delete(id)
    await onChanged?.({ mounts: [id] })
    await refreshBooks()
    await select(state.books[0]?.id ?? null)
    // It can be taken back, so it is not asked about (web/changes.js).
    onDeleted({
      text: detached.length ? t`已删除「${name}」，并从 ${detached.length} 张卡上摘下。进行中的对话里，它的常驻条目要重建前缀后才去掉` : t`已删除「${name}」`, changeId,
      then: async () => {
        await onChanged?.({ mounts: [id] })
        if (!dialog.open) return
        await refreshBooks()
        await select(id)
      },
    })
  }

  async function newBook() {
    const book = await api('/api/worldbooks', { method: 'POST', body: {} })
    await refreshBooks()
    state.panels.add('settings')
    await select(book.id)
    dialog.querySelector('.preset-layout').classList.add('show-main')
    onChanged?.()
    dialog.querySelector('.book-panel[data-panel="settings"] input')?.select()
  }

  async function applyToChat() {
    const chat = getChat()
    if (!chat) return
    const view = await api(`/api/chats/${chat.id}/preset`, { method: 'POST', body: {} })
    for (const id of [...state.stale]) {
      if (!chatUses(view, id) && !state.remounted.has(id)) continue
      state.stale.delete(id)
      state.remounted.delete(id)
    }
    onChatChanged(view)
    renderHead()
    toast(t`已重建固定前缀，下一轮生效`)
  }

  // ─── The book shown changed by a plugin, a script, an undo (edit-elsewhere.js) ───
  const seen = book => JSON.stringify([book.name, book.description ?? '', book.scanDepth ?? null, book.entries])
  const elsewhere = watchElsewhere({
    el, dialog, settled: saves.settled,
    read: () => api(urlOf(state.selected)).catch(error => {
      if (error.status !== 404) throw error
      return null
    }),
    same: fresh => seen(fresh) === seen(state.detail),
    show(fresh) {
      state.detail = fresh
      const nav = navOf(fresh.id)
      if (nav) nav.counts = countEntries(fresh.entries)
      renderNav()
      redraw()
    },
    gone: () => select(state.books[0]?.id ?? null),
  })
  async function changedElsewhere(ids) {
    if (!ids.length || !dialog.open) return
    await refreshBooks()
    if (state.detail && ids.includes(state.selected)) await elsewhere.changed()
  }

  $('book-new').addEventListener('click', guard(newBook))
  // A page from before this button (the server not restarted, the page cached) has none.
  $('book-novel')?.addEventListener('click', guard(openNovel))
  $('book-import').addEventListener('change', guard(async event => {
    const files = [...event.target.files]
    event.target.value = ''
    let last = null
    for (const file of files) {
      const data = await new Promise((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '')
        reader.onerror = () => reject(reader.error)
        reader.readAsDataURL(file)
      })
      last = await api('/api/worldbooks/import', { method: 'POST', body: { filename: file.name, data } })
    }
    if (!last) return
    await refreshBooks()
    await select(last.id)
    dialog.querySelector('.preset-layout').classList.add('show-main')
    onChanged?.()
    toast(t`已导入世界书「${last.name}」${last.entries} 条`)
  }))

  return { open: guard(open), changedElsewhere: guard(changedElsewhere) }
}

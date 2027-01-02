// @ts-check
// 使用指南: the user guide in a window of the app (server/manual.mjs; what it reads is docs/guide and docs/help). The table
// of contents, a chapter with its features, one feature or error whole, and a search over all of them. No model and no
// network. The chapters come in the page's language; what each feature does and each error means is in Chinese.
// web/app.js loads this file when the window is first opened.
import { lang, t } from '/i18n.js'
import { markdownHtml } from '/render.js'
import { markedParts } from '/settings-search.js'
import { DISCORD, MANUAL_PLACE, settingsPath } from '/shared/manual.js'

const REPOSITORY = 'https://github.com/Shikasar7/CicaTavern'
const SEARCH_WAIT = 180
const ICON_BACK = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="m12 5-5 5 5 5"/></svg>'

// In the text: a picture or a link (to a section, to a chapter), or a path into the settings. An English name has spaces in
// it, so a path of the English chapters is known by being bold, as the chapters write every path.
const PATHS = lang === 'en' ? `<strong>(${t`设置`} → [^<]+)</strong>|${settingsPath()}` : `()${settingsPath(name => t(name))}`
const LIVE = new RegExp(`(!?)\\[([^\\]]+)\\]\\(([^)\\s]+)\\)|${PATHS}`, 'g')

/** The guide's Markdown as HTML, its links between sections and its paths into the settings made buttons. */
export function manualHtml(text) {
  return markdownHtml(text).replace(LIVE, (whole, picture, words, to, bold) => {
    const place = bold || whole
    if (!to) return `<button type="button" class="manual-go" data-path="${place}">${place}</button>`
    if (picture) {
      // The guide's own pictures, and those of the past announcements (web/whatsnew/).
      const [, folder, name] = /^(?:\.\.\/)*(img|web\/whatsnew)\/([\w.-]+\.webp)$/.exec(to) ?? []
      return name ? `<img src="/${folder === 'img' ? 'guide/img' : 'whatsnew'}/${name}" alt="${words}" loading="lazy">` : whole
    }
    const [, file, section] = /^(?:[\w./-]*?([\w-]+)\.md)?(?:#([\w-]+))?$/.exec(to) ?? []
    if (section) return `<button type="button" class="manual-link" data-section="${section}">${words}</button>`
    return file ? `<button type="button" class="manual-link" data-chapter="${file}">${words}</button>` : whole
  })
}

const GROUP = { feature: () => t`这一章的功能`, question: () => t`常见问题`, error: () => t`报错` }

/**
 * @param {object} deps
 * @param {any} deps.api
 * @param {any} deps.el
 * @param {any} deps.guard
 * @param {(path: string) => unknown} deps.goSetting - (path) opens the settings at 设置 → … .
 * @param {() => unknown} deps.openNotes - opens 更新了什么.
 * @param {((question: string) => unknown) | null} deps.ask - (question) a new 直连对话 with it typed in, not sent; null where there is none.
 */
export function createManual({ api, el, guard, goSetting, openNotes, ask }) {
  let contents = null
  let chapters = []
  // Where the player has been in the window: 返回 goes back along it. { home } | { chapter } | { section } | { query }
  let trail = [{ home: true }]
  // How long the trail was as the window opened at a place asked for (a ? beside a window's title): the phone's back key
  // closes there, back to where the ? was.
  let entry = 1
  let asked = 0
  let timer = 0

  const back = el('button', { type: 'button', class: 'btn ghost icon manual-back', 'aria-label': t`返回`, title: t`返回`, html: ICON_BACK, onclick: () => goBack() })
  const box = el('input', { type: 'search', placeholder: t`搜功能，或粘贴报错原文`, 'aria-label': t`搜索使用指南`, autocomplete: 'off', spellcheck: 'false', enterkeyhint: 'search' })
  const toc = el('nav', { class: 'manual-toc', 'aria-label': t`目录` })
  const page = el('article', { class: 'manual-page direct-text', tabindex: '-1' })
  const dialog = document.body.appendChild(el('dialog', { class: 'dialog manual', 'aria-label': t`使用指南` }, [
    el('header', { class: 'manual-head' }, [
      back,
      el('h2', {}, [el('button', { type: 'button', class: 'manual-home', text: t`使用指南`, title: t`回到目录`, onclick: () => go({ home: true }) })]),
      box,
      el('button', { type: 'button', class: 'btn ghost icon', 'aria-label': t`关闭`, text: '✕', onclick: () => dialog.close() }),
    ]),
    el('div', { class: 'manual-body' }, [toc, page]),
  ]))
  const body = dialog.querySelector('.manual-body')
  const here = () => trail.at(-1)

  dialog.addEventListener('click', guard(async event => {
    if (event.target === dialog) return dialog.close()
    const button = event.target.closest('[data-path], [data-section], [data-chapter]')
    if (!button) return
    const { path, section, chapter } = button.dataset
    if (section) return go({ section })
    if (chapter) return go({ chapter })
    dialog.close()
    await goSetting(path)
  }))
  box.addEventListener('input', () => {
    clearTimeout(timer)
    timer = setTimeout(() => {
      const query = box.value.trim()
      if (query) go({ query })
      else if (here().query) goBack()
    }, SEARCH_WAIT)
  })
  // Its first Esc empties the box, the next closes the window.
  box.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || !box.value) return
    event.preventDefault()
    box.value = ''
    box.dispatchEvent(new Event('input'))
  })

  /** To a place. The words typed one after another are one search. */
  const go = guard(async place => {
    clearTimeout(timer)
    // On a phone the table of contents and the page scroll as one.
    here().scroll = page.scrollTop || body.scrollTop
    trail = place.home ? [place] : [...(place.query && here().query ? trail.slice(0, -1) : trail), place]
    await draw()
  })
  const goBack = guard(async () => {
    clearTimeout(timer)
    if (trail.length > 1) trail = trail.slice(0, -1)
    await draw()
  })

  /** The page for where the player is now; what comes back late, for a place already left, is dropped. `show`: the window opens with it, not empty before it. */
  async function draw({ show = false } = {}) {
    const place = here()
    const request = ++asked
    // Before the page is asked for: what is typed meanwhile stays.
    if (!place.query) box.value = ''
    else if (box !== document.activeElement) box.value = place.query
    const nodes = await pageOf(place)
    if (request !== asked) return
    page.replaceChildren(...nodes.filter(Boolean))
    if (show && !dialog.open) dialog.showModal()
    dialog.dataset.view = place.home ? 'home' : 'page'
    back.hidden = trail.length < 2
    // The phone's back key presses it (web/app.js agentTavernBack), and closes the window where there is none.
    back.toggleAttribute('data-back', trail.length > entry)
    const at = place.chapter ?? place.of
    for (const row of toc.querySelectorAll('[data-chapter]')) {
      if (row.dataset.chapter === at) row.setAttribute('aria-current', 'page')
      else row.removeAttribute('aria-current')
    }
    page.scrollTop = body.scrollTop = place.scroll ?? 0
    if (box !== document.activeElement) page.focus({ preventScroll: true })
    if (place.query) return
    try {
      localStorage.setItem(MANUAL_PLACE, JSON.stringify(place.chapter ? { chapter: place.chapter } : place.section ? { section: place.section } : {}))
    } catch {
      // Private mode: the window opens on the table of contents.
    }
  }

  async function pageOf(place) {
    if (place.query) return foundPage(place.query)
    if (place.section) {
      const section = await api(`/api/manual/section?id=${encodeURIComponent(place.section)}`)
      place.of = section.chapter
      const chapter = chapters.find(item => item.id === section.chapter)
      return [
        chapter && el('button', { type: 'button', class: 'manual-link manual-crumb', 'data-chapter': chapter.id, text: chapter.title }),
        el('h1', { text: section.title }), ...sectionBody(section),
      ]
    }
    if (place.chapter) return chapterPage(place.chapter)
    return homePage()
  }

  function homePage() {
    return [
      el('h1', { text: t`CicaTavern 使用指南` }),
      el('p', { class: 'manual-lead', text: t`按你想做的事分章。报错了，把提示里的字粘到上面搜。不联网也能看，不花模型额度。` }),
      lang === 'en' && el('p', { class: 'manual-lead', text: t`每一章有英文，章后面的功能详解、报错和图里的界面是中文。` }),
      el('div', { class: 'manual-star' }, [
        el('p', {}, [t`GitHub 仓库：`, el('a', { href: REPOSITORY, target: '_blank', rel: 'noopener noreferrer', text: 'Shikasar7/CicaTavern' })]),
        el('p', { text: t`如果觉得好用，请在 GitHub 上帮忙点一个 Star，你的喜欢就是作者持续更新的动力。` }),
        el('p', { class: 'manual-discord' }, [t`Discord 服务器：`, el('a', { href: DISCORD, target: '_blank', rel: 'noopener noreferrer', text: t`CicaTavern 小酒馆` })]),
        el('p', { text: t`求助、提意见、找卡、聊做卡，都可以来这里。` }),
      ]),
      el('button', { type: 'button', class: 'btn', text: t`历次更新公告`, onclick: () => openNotes() }),
      el('div', { class: 'manual-tour' }, contents.parts.flatMap(part => [
        el('h2', { text: part.title }),
        el('div', { class: 'manual-cards' }, part.chapters.map(chapter => el('button', { type: 'button', 'data-chapter': chapter.id }, [el('b', { text: chapter.title }), el('span', { text: chapter.summary })]))),
      ])),
    ]
  }

  async function chapterPage(id) {
    const at = chapters.findIndex(chapter => chapter.id === id)
    const { text } = await api(`/api/manual/chapter?id=${encodeURIComponent(id)}`)
    const chapter = chapters[at]
    const turn = (to, words) => (to ? el('button', { type: 'button', class: 'manual-link', 'data-chapter': to.id, text: words(to.title) }) : el('span'))
    return [
      el('h1', { text: chapter.title }),
      text ? el('div', { html: manualHtml(text) }) : el('p', { class: 'manual-lead', text: chapter.summary }),
      ...chapter.groups.flatMap(group => [el('h2', { text: GROUP[group.kind]() }), el('div', { class: 'manual-more' }, group.sections.map(folded))]),
      el('div', { class: 'manual-turn' }, [turn(chapters[at - 1], title => `← ${title}`), turn(chapters[at + 1], title => `${title} →`)]),
    ]
  }

  /** A section under its title, read when it is first opened. */
  function folded({ id, title }) {
    const body = el('div', { class: 'manual-folded' })
    const read = guard(async () => {
      if (body.children.length) return
      body.replaceChildren(...sectionBody(await api(`/api/manual/section?id=${encodeURIComponent(id)}`)))
    })
    return el('details', { ontoggle: event => event.target.open && read() }, [el('summary', { text: title }), body])
  }

  function sectionBody({ fields, body, picture }) {
    // The names of the help docs' own fields.
    const line = (name, words) => fields[name] && el('div', { class: 'manual-fact' }, [el('b', { text: words }), el('div', { html: fields[name].map(manualHtml).join('') })])
    return [
      ...(fields['原文'] ?? []).map(text => el('p', { class: 'manual-quoted', text })), // i18n-ignore
      ...(lang === 'en' ? fields['英文'] ?? [] : []).map(text => el('p', { class: 'manual-quoted', text })), // i18n-ignore
      line('在哪', t`在哪`), line('平台', t`平台`), line('版本', t`版本`), // i18n-ignore
      line('出现在', t`什么时候出现`), line('原因', t`原因`), line('解决', t`解决`), // i18n-ignore
      picture && el('img', { src: picture.src, alt: picture.alt, title: picture.alt }),
      el('div', { html: manualHtml(body) }),
    ].filter(Boolean)
  }

  async function foundPage(query) {
    const found = await api(`/api/manual/search?q=${encodeURIComponent(query)}`)
    const marked = text => markedParts(text, query).map(part => (part.hit ? el('mark', { text: part.text }) : part.text))
    const row = (item, target) => el('button', { type: 'button', class: 'manual-hit', ...target }, [el('b', {}, marked(item.title)), el('span', {}, marked(item.brief))])
    const group = (title, rows) => (rows.length ? [el('h2', { text: title }), ...rows] : [])
    const of = kind => found.sections.filter(item => item.kind === kind).map(item => row(item, { 'data-section': item.id }))
    // An error pasted whole comes before the chapters and features that share its words.
    const kinds = [...new Set(found.sections.map(item => item.kind))]
    const title = { feature: t`功能详解`, error: t`报错`, question: t`常见问题` }
    const inGuide = group(t`指南`, found.chapters.map(item => row(item, { 'data-chapter': item.id })))
    const inHelp = kinds.map(kind => group(title[kind], of(kind)))
    const groups = (found.quoted ? [inHelp[0], inGuide, ...inHelp.slice(1)] : [inGuide, ...inHelp]).flat()
    return [
      el('h1', { text: t`搜索「${query.length > 40 ? `${query.slice(0, 40)}…` : query}」` }),
      ...(groups.length ? groups : [el('p', { class: 'manual-lead', text: t`没有找到。换个说法，或者粘贴报错原文。` })]),
      ask && el('div', { class: 'manual-ask' }, [
        el('span', { text: t`没有想找的？问助手：打开一个新的直连对话，把这句话填进输入框，等你自己发送。会用你的模型额度。` }),
        el('button', { type: 'button', class: 'btn', text: t`问助手`, onclick: guard(async () => {
          dialog.close()
          await ask(query)
        }) }),
      ]),
    ]
  }

  /** Opens the window at { chapter } or { section }, else where the player left it, else on the table of contents. */
  async function open(place = null) {
    if (!contents) {
      contents = await api('/api/manual')
      chapters = contents.parts.flatMap(part => part.chapters)
      toc.replaceChildren(...contents.parts.flatMap(part => [el('h3', { text: part.title }), ...part.chapters.map(chapter => el('button', { type: 'button', 'data-chapter': chapter.id, text: chapter.title }))]))
      try {
        const left = JSON.parse(localStorage.getItem(MANUAL_PLACE)) ?? {}
        // A chapter renamed since is left behind.
        if (left.section || chapters.some(chapter => chapter.id === left.chapter)) trail.push(left)
      } catch {
        // Nothing kept, or not readable: the table of contents.
      }
    }
    if (place) trail = [{ home: true }, place]
    entry = place ? trail.length : 1
    await draw({ show: true })
  }

  return { open }
}

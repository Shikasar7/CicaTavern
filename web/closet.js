// 换装间 (plans/85): the one window where a cast member is dressed, as a game lets you choose a skin. Their figure large on
// the stage's backdrop, a card per outfit of their 衣柜, and under the figure the 表情 and 动作 that outfit has. A click only
// looks; 「穿上」 changes the chat, from its newest message on (server/wear.mjs). What is missing is drawn or uploaded where
// it is missed, outfits and moods are added and changed beside it (server/scenes.mjs), and drawing goes through the visual
// novel's queue (web/vn.js enqueue), so the window stays usable meanwhile. Loaded when first opened (vn.js openCloset).
import { t } from '/i18n.js'
import { inputQuery } from '/finger.js'
import { showHead } from '/game-look.js'
import { ACTION_ICONS } from '/menu.js'
import { OUTFITS } from '/media-roster.js'
import { EXPRESSIONS } from '/shared/stage.js'
import { baseStyle, styleName, stylesOf } from '/shared/art-styles.js'
import { MOODS_MAX, MOOD_ID, MOOD_NAME_MAX, MOOD_TAGS_MAX, WARDROBE_MAX, pictureOf, picturesOf } from '/shared/closet.js'

const USUAL = 'usual' // the usual outfit's id for the server; here it is '' (shared/closet.js pictureOf)
const FACES = EXPRESSIONS.filter(name => name !== 'neutral')
// Ticked at first in 补表情: the three a story asks for most, so an outfit costs three pictures and not seven.
const FIRST_FACES = ['smile', 'angry', 'sad']
const OUTFIT_NAME_MAX = 20
const WHEN_MAX = 40
const TAGS_MAX = 400

/**
 * @param host - what the visual novel lends (web/vn.js openCloset): { api, el, toast, guard, view(cardId) (the sprites
 *   view), take(cardId, view), rosterOf(cardId), takeRoster(cardId, roster), changed(cardId), enqueue(cardId, job),
 *   jobOf(cardId), queue(cardId) (the card's waiting jobs, in order), dropQueue(cardId), watching(cardId) (whether what is
 *   drawn for the card is said elsewhere on screen), faceLabel, cutPicture(url), styleOf(cardId, entryId), inStyle(record, style),
 *   pickPicture(), asPng(file), live() (立绘微动's button), pickDraw(options), openMedia(section, { cardId }),
 *   onWear(chatId), viewPicture(src, caption, meta, options) }
 * @returns {{ open({ cardId, entryId, chat }), refresh(cardId), chatShown(chat) }}
 */
export function initCloset(host) {
  const { api, el, toast, guard } = host
  // Who and what is looked at. outfit: '' the usual one, an outfit's id, or ':套名' for one the story made up in this chat.
  const at = { cardId: '', chat: null, entryId: '', outfit: '', face: 'neutral', ticket: 0, ready: false }
  let dialog = null
  let parts = null
  let panel = null // the form open beside the figure: { touched, busy, from (the button it was opened with, by data-key) }
  let clock = null
  let seen = '' // the jobs as last drawn (jobsNow)
  const arts = new Map() // cardId → the card's styles (卡的画风), null for a card without
  const wear = new Map() // entry id → what they can wear and wear now in this chat (server/wear.mjs wearView)
  const cuts = new Map() // a picture's address → its cut-out (null: it cannot be), known at once when drawn again
  const written = new Map() // `${cardId}:${entry}:${id}` → { text: the Chinese typed for it, from: the one its English stands for }, while the page is open
  const failures = new Map() // `${cardId} ${key}` → a picture asked for here that failed: { label, message, again }

  const icon = name => el('span', { class: 'act-icon', html: ACTION_ICONS[name] })
  const button = (text, run, { icon: mark = '', key = '', kind = '', title = '', label = '', disabled = false } = {}) => el('button', {
    type: 'button', class: `btn${kind ? ` ${kind}` : ''}${mark && !text ? ' icon' : ''}`, 'data-key': key || null, title: title || label || null, 'aria-label': label || null, disabled,
    onclick: guard(async () => run()),
  }, [mark ? icon(mark) : null, text ? el('span', { text }) : null])

  // ─── What is there ─────────────────────────────────────────────────

  const cast = () => host.rosterOf(at.cardId)
  const entryNow = () => cast().find(entry => entry.id === at.entryId) ?? null
  const nameOf = entry => wear.get(entry.id)?.name || entry.name || (entry.player ? t`主角` : t`未命名`)
  const art = () => arts.get(at.cardId) ?? null
  const styleNow = entry => host.styleOf(at.cardId, entry.id) || ''
  /** The style their pictures are put in and taken from: '' the card's own (as the library's 立绘 page). */
  const slotOf = entry => {
    const style = styleNow(entry)
    return style && style !== baseStyle(art()) ? style : ''
  }

  /** Everything they can put on: the usual first, then the 衣柜, then what the story made up in this chat. */
  function outfitsOf(entry) {
    const own = entry.wardrobe ?? []
    const said = (wear.get(entry.id)?.outfits ?? []).filter(item => item.temp && !own.some(other => other.name === item.name))
    return [
      { id: '', name: t`平时`, tags: entry.outfit ?? '', when: '' },
      ...own,
      ...said.map(item => ({ id: `:${item.name}`, name: item.name, tags: item.tags ?? '', when: '', temp: true })),
    ]
  }
  const outfitNow = entry => outfitsOf(entry).find(item => item.id === at.outfit) ?? outfitsOf(entry)[0]
  /** What they wear at the chat's newest message; null without a chat. */
  function wornBy(entry) {
    const now = wear.get(entry.id)?.now
    if (!now) return at.chat ? '' : null
    if (now.id) return now.id === USUAL ? '' : now.id
    return (entry.wardrobe ?? []).find(item => item.name === now.name)?.id ?? `:${now.name}`
  }

  const has = entry => picturesOf(host.view(at.cardId), entry.id)
  const faceWord = (entry, key) => host.faceLabel[key] ?? has(entry).moods.find(mood => mood.id === key)?.name ?? ''

  /**
   * How someone looks in an outfit with a face: the picture the stage would show (`url`), whether it is this very one
   * (`exact`) and, in another of the card's styles, whether that style has one of its own (`own`).
   */
  function lookAt(entry, outfit, face) {
    const found = pictureOf(has(entry), { outfit, face })
    if (!found) return { url: entry.ref ? `/api/cards/${at.cardId}/roster/${entry.id}/ref` : '', kind: entry.ref ? 'ref' : '', exact: false, own: false, shown: '' }
    const slot = slotOf(entry)
    const exact = found.outfit === outfit && (found.key || 'neutral') === face
    const record = host.inStyle(found.record, slot)
    return { url: `/api/sprites/${at.cardId}/${record.file}`, kind: found.kind, exact, own: exact && (!slot || Boolean(stylesOf(found.record)[slot])), outfit: found.outfit, shown: found.key || 'neutral' }
  }

  /** Where a picture is kept: its address, its job's key, how it is named while drawn, and as 立绘微动 knows it. */
  function placeOf(entry, outfit, face) {
    const sprite = `/api/cards/${at.cardId}/sprites/${entry.id}`
    const who = nameOf(entry)
    const what = outfit ? outfitsOf(entry).find(item => item.id === outfit)?.name ?? '' : ''
    const how = face === 'neutral' ? '' : faceWord(entry, face)
    if (outfit && how) return { url: `${sprite}/outfits/${outfit}/expressions/${face}`, key: `dressed:${entry.id}:${outfit}:${face}`, label: `${who}·${what}·${how}`, live: { kind: 'dressed', key: `${outfit}:${face}`, label: `${what}·${how}` } }
    if (outfit) return { url: `${sprite}/outfits/${outfit}`, key: `outfit:${entry.id}:${outfit}`, label: `${who}·${what}`, live: { kind: 'outfit', key: outfit, label: what } }
    if (how) return { url: `${sprite}/expressions/${face}`, key: `face:${entry.id}:${face}`, label: `${who}·${how}`, live: { kind: 'face', key: face, label: how } }
    return { url: sprite, key: `sprite:${entry.id}`, label: t`${who}的立绘`, live: { kind: 'sprite', key: '' } }
  }

  /** Why this picture cannot be drawn now, '' when it can. */
  function whyNot(entry, outfit, face) {
    const pictures = has(entry)
    const slot = slotOf(entry)
    if (outfit.startsWith(':')) return t`这套是剧情里提到的，先收进衣柜再画`
    if (slot) return t`现在显示的是「${styleName(art(), slot)}」画风。应用只画默认画风的图，这里可以上传`
    if (outfit && face !== 'neutral') return pictures.outfits[outfit] ? '' : t`先画这一套的立绘，再画它的表情`
    if (pictures.sprite || (entry.ref && (outfit || face !== 'neutral'))) return ''
    if (face !== 'neutral') return t`先画或上传立绘（或在名单里放人设图）`
    return entry.looks ? '' : t`先在「角色名册」里写长相`
  }

  // ─── Drawing: jobs of the visual novel's queue ─────────────────────

  const idOf = (cardId, key) => `${cardId} ${key}`
  const waiting = key => host.jobOf(at.cardId)?.key === key || host.queue(at.cardId).some(job => job.key === key)
  const jobsNow = () => [host.jobOf(at.cardId)?.key ?? '', host.jobOf(at.cardId)?.step ?? '', ...host.queue(at.cardId).map(job => job.key)].join('|')
  /** Whether what happens to this card's pictures is on screen: in this window, or where the visual novel says it. */
  const seenBy = cardId => Boolean(dialog?.open && at.cardId === cardId) || host.watching(cardId)

  /**
   * One picture queued, for the card it was asked for on: this window may show another by the time its turn comes. It
   * asks the server itself (`run`), so what went wrong can be said in this window too.
   * @param options.ready - whether what it is drawn from is there, asked as its turn comes: an outfit's faces wait behind
   *   the outfit, and are let go without a word when that was not drawn.
   * @param options.again - what 重试 does, when that is more than this one picture.
   */
  function draw(place, { cardId = at.cardId, choice = {}, ready = null, again = null } = {}) {
    const id = idOf(cardId, place.key)
    if (!again) again = () => draw(place, { cardId, choice, ready })
    failures.delete(id)
    host.enqueue(cardId, {
      key: place.key,
      label: place.label,
      url: `${place.url}/draw`,
      body: choice,
      again,
      run: async signal => {
        if (ready && !ready()) {
          const job = host.jobOf(cardId)
          // As if never asked for: neither a failure nor a cancelled one.
          job.dropped = true
          job.controller.abort()
        }
        try {
          const res = await fetch(`${place.url}/draw`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: JSON.stringify(choice), signal })
          const data = await res.json().catch(() => ({}))
          if (!res.ok) throw Object.assign(new Error(data.error || t`请求失败（${res.status}）`), { code: data.code })
          return data
        } catch (error) {
          if (!signal.aborted) {
            failures.set(id, { label: place.label, message: error.message, again })
            if (!seenBy(cardId)) toast(t`「${place.label}」没画成：${error.message}`, 7000)
          }
          throw error
        }
      },
      done: data => {
        host.take(cardId, data)
        host.changed(cardId)
        // Tags the server wrote from the name on the way: the 衣柜 on this page has none yet.
        if (place.blank) freshRoster(cardId).catch(() => {})
        // Once, at the end of them: with the window closed over an ordinary chat nothing else says so.
        if (!seenBy(cardId) && !host.queue(cardId).length) toast(t`「${place.label}」画好了`)
      },
    })
    render()
  }

  /** The card's cast read again, and told to whoever shows it. */
  async function freshRoster(cardId) {
    const media = await api(`/api/cards/${cardId}/media`)
    host.takeRoster(cardId, media.roster)
    render()
  }

  /** placeOf for a picture to be drawn; `blank`: the server writes the outfit's tags on the way. */
  const drawnAt = (entry, outfit, face) => ({ ...placeOf(entry, outfit, face), blank: Boolean(outfit && !outfitsOf(entry).find(one => one.id === outfit)?.tags) })
  const drawPicture = (entry, outfit, face) => draw(drawnAt(entry, outfit, face))

  // ─── Changes ───────────────────────────────────────────────────────

  /** A view from the server becomes what every window shows. */
  function took(view, cardId = at.cardId) {
    host.take(cardId, view)
    if (view.roster) host.takeRoster(cardId, view.roster)
    host.changed(cardId)
  }

  async function loadWear() {
    const { chat } = at
    if (!chat) return
    const { people } = await api(`/api/chats/${chat.id}/wear?all=1`)
    if (at.chat !== chat) return
    wear.clear()
    for (const person of people) wear.set(person.id, person)
  }

  async function upload(entry, outfit, face) {
    const { cardId } = at
    const place = placeOf(entry, outfit, face)
    const slot = slotOf(entry)
    const file = await host.pickPicture()
    if (!file) return
    took(await api(place.url, { method: 'PUT', body: { image: await host.asPng(file), ...(slot ? { style: slot } : {}) } }), cardId)
    settled(cardId, place.key)
    render()
  }
  /** No longer missing, or seen: not told again here, nor by the visual novel's corner. */
  function settled(cardId, key) {
    failures.delete(idOf(cardId, key))
    host.settled(cardId, key)
  }

  async function removePicture(entry, outfit, face) {
    const { cardId } = at
    const slot = slotOf(entry)
    const place = placeOf(entry, outfit, face)
    const record = pictureOf(has(entry), { outfit, face })?.record
    const others = !slot && Object.keys(stylesOf(record)).length
    if (!confirm(others ? t`删除「${place.label}」这张图？别的画风的这张也一起删。` : t`删除「${place.label}」这张图？`)) return
    took(await api(`${place.url}${slot ? `?style=${encodeURIComponent(slot)}` : ''}`, { method: 'DELETE' }), cardId)
    render()
  }

  async function putOn(entry, outfit) {
    const { chat } = at
    const { people } = await api(`/api/chats/${chat.id}/wear`, { method: 'PUT', body: { wear: { [entry.id]: outfit.temp ? { name: outfit.name } : { id: outfit.id || USUAL } } } })
    if (at.chat === chat) for (const person of people) wear.set(person.id, person)
    await host.onWear?.(chat.id)
    render()
    toast(t`${nameOf(entry)}换上了「${outfit.name}」`)
  }

  /** An outfit the story made up becomes one of the 衣柜, and can be drawn. */
  async function keep(entry, outfit) {
    const { cardId } = at
    const view = await api(`/api/cards/${cardId}/closet/${entry.id}/outfits`, { method: 'POST', body: { name: outfit.name, tags: outfit.tags } })
    took(view, cardId)
    await loadWear()
    if (at.cardId === cardId && at.entryId === entry.id) at.outfit = view.outfitId
    render()
    toast(t`「${outfit.name}」收进了 ${nameOf(entry)} 的衣柜`)
  }

  /**
   * Where an outfit or a mood stands among theirs, and a step nearer the start or the end (in its form): kept at once, and
   * the place said, for the list itself may be out of sight.
   * @param what - 'outfits' or 'moods', as the server's order takes them.
   */
  function orderRow(entry, what, id) {
    const { cardId } = at
    const ids = () => (what === 'moods' ? has(entry).moods : cast().find(one => one.id === entry.id)?.wardrobe ?? []).map(item => item.id)
    const place = el('span', { class: 'hint', role: 'status' })
    const move = async where => {
      const list = ids()
      const to = where(list.indexOf(id))
      if (to < 0 || to >= list.length) return
      const next = list.filter(other => other !== id)
      next.splice(to, 0, id)
      took(await api(`/api/cards/${cardId}/closet/${entry.id}/order`, { method: 'PUT', body: { [what]: next } }), cardId)
      render()
      sync()
    }
    const first = button(t`挪到最前`, () => move(() => 0), { kind: 'small' })
    const before = button(t`往前挪`, () => move(i => i - 1), { kind: 'small', icon: 'left' })
    const after = button(t`往后挪`, () => move(i => i + 1), { kind: 'small', icon: 'right' })
    const sync = () => {
      const list = ids()
      const i = list.indexOf(id)
      place.textContent = t`排在第 ${i + 1} 个，共 ${list.length} 个`
      first.disabled = before.disabled = i <= 0
      after.disabled = i >= list.length - 1
    }
    sync()
    return ids().length > 1 ? el('div', { class: 'closet-order' }, [first, before, after, place]) : null
  }

  // ─── The window ────────────────────────────────────────────────────

  function build() {
    parts = {
      people: el('div', { class: 'closet-people', role: 'group', 'aria-label': t`给谁换` }),
      status: el('div', { class: 'closet-status', hidden: true, role: 'status' }),
      blank: el('div', { class: 'closet-blank', hidden: true }),
      figure: el('button', { type: 'button', class: 'closet-figure' }),
      note: el('p', { class: 'closet-note', hidden: true }),
      shot: el('div', { class: 'closet-shot' }),
      strip: el('div', { class: 'closet-strip', role: 'group', 'aria-label': t`表情和动作` }),
      now: el('div', { class: 'closet-now' }),
      cards: el('div', { class: 'closet-cards', role: 'group', 'aria-label': t`衣柜` }),
      panel: el('div', { class: 'closet-panel', hidden: true }),
    }
    parts.figure.addEventListener('click', () => {
      const image = parts.figure.querySelector('img.show')
      if (image) host.viewPicture?.(image.src, parts.figure.dataset.caption ?? '', '', { cutout: true })
    })
    // A mouse has no way sideways but the bar: its wheel moves the faces along.
    parts.strip.addEventListener('wheel', event => {
      if (event.deltaX || !event.deltaY || parts.strip.scrollWidth <= parts.strip.clientWidth) return
      event.preventDefault()
      parts.strip.scrollLeft += event.deltaY
    }, { passive: false })
    parts.list = el('div', { class: 'closet-list' }, [parts.now, parts.cards])
    parts.body = el('div', { class: 'closet-body' }, [
      el('section', { class: 'closet-stage', 'aria-label': t`预览` }, [el('div', { class: 'closet-floor' }, [parts.figure, parts.note]), parts.shot, parts.strip]),
      el('section', { class: 'closet-side', 'aria-label': t`衣服` }, [parts.list, parts.panel]),
    ])
    dialog = el('dialog', { class: 'dialog closet', 'aria-labelledby': 'closet-title' }, [
      el('header', { class: 'closet-head' }, [
        // Focused first, as the window opens: its name is read out, and no button is lit.
        el('h2', { id: 'closet-title', tabindex: '-1', autofocus: true, text: t`换装间` }),
        parts.people,
        el('button', { type: 'button', class: 'btn small closet-close', text: t`关闭`, onclick: () => shut() }),
      ]),
      parts.status,
      parts.blank,
      parts.body,
    ])
    // Caught as a key first: a second Esc in a row is a close request the page cannot refuse (web/menu.js).
    dialog.addEventListener('keydown', event => {
      if (event.key !== 'Escape' || event.isComposing || event.target.closest?.('dialog') !== dialog) return
      event.preventDefault()
      back()
    })
    dialog.addEventListener('cancel', event => {
      if (event.target !== dialog) return
      event.preventDefault()
      back()
    })
    dialog.addEventListener('close', () => {
      clearInterval(clock)
      clock = null
      endPanel()
    })
    document.body.append(dialog)
  }

  const back = () => (panel ? leavePanel() : shut())
  function shut() {
    if (!leavePanel()) return
    dialog.close()
    const { cardId } = at
    const left = host.queue(cardId).length + (host.jobOf(cardId) ? 1 : 0)
    if (left && !host.watching(cardId)) toast(t`还有 ${left} 张在画，关了也会接着画；打开换装间能看进度、能取消`, 6000)
  }

  /**
   * Its children replaced, with where it was scrolled to and which button had the keyboard's focus kept: gone or not to
   * be pressed any more, the focus goes to the chosen one there, else the first that can be, else the window's name.
   */
  function fill(box, nodes) {
    const held = box.contains(document.activeElement) ? document.activeElement.dataset.key ?? '' : null
    const { scrollTop, scrollLeft } = box
    box.replaceChildren(...nodes.filter(Boolean))
    box.scrollTop = scrollTop
    box.scrollLeft = scrollLeft
    if (held === null) return
    const next = (held && box.querySelector(`[data-key="${CSS.escape(held)}"]:not(:disabled)`)) || box.querySelector('[aria-pressed="true"]') || box.querySelector('button:not(:disabled)')
    ;(next ?? dialog.querySelector('#closet-title')).focus({ preventScroll: true })
  }

  /** One of a list brought wholly into sight, sideways or down, as the list goes. */
  const bring = (box, id) => [...box.children].find(node => node.dataset.pick === id)?.scrollIntoView({ block: 'nearest', inline: 'nearest' })

  /** A picture's cut-out put in `box` once it is known (at once when it is); one that cannot be cut out as it is. */
  function cutInto(box, url, put) {
    if (!url) return
    if (cuts.has(url)) return put(cuts.get(url) ?? url, cuts.get(url) !== null)
    host.cutPicture(url).then(src => {
      // A 人设图 keeps its address when replaced: asked again each time.
      if (url.startsWith('/api/sprites/')) cuts.set(url, src ?? null)
      put(src ?? url, Boolean(src))
    })
  }
  const picture = (url, { head = false } = {}) => {
    const image = el('img', { alt: '', draggable: 'false' })
    cutInto(image, url, src => {
      image.src = src
      if (head) showHead(image, src)
    })
    return image
  }

  function render() {
    if (!dialog?.open || !at.ready) return
    seen = jobsNow()
    drawStatus()
    const people = cast()
    parts.blank.hidden = people.length > 0
    parts.body.hidden = !people.length
    if (!people.length) {
      parts.people.replaceChildren()
      return parts.blank.replaceChildren(
        el('p', { text: t`这张卡还没有角色名册。先在名册里写上有谁、长什么样，就能在这里给他们换衣服、加表情。` }),
        button(t`打开角色名册`, () => {
          const { cardId, chat } = at
          shut()
          host.openMedia?.('roster', chat ? {} : { cardId })
        }, { kind: 'primary' }),
      )
    }
    if (!entryNow()) at.entryId = (people.find(entry => !entry.player) ?? people[0]).id
    const entry = entryNow()
    if (!outfitsOf(entry).some(item => item.id === at.outfit)) at.outfit = wornBy(entry) ?? ''
    if (!outfitsOf(entry).some(item => item.id === at.outfit)) at.outfit = ''
    if (at.face !== 'neutral' && !FACES.includes(at.face) && !has(entry).moods.some(mood => mood.id === at.face)) at.face = 'neutral'
    drawPeople(people)
    drawFigure(entry)
    drawShot(entry)
    drawStrip(entry)
    drawAbout(entry)
    drawCards(entry)
  }

  function choosePerson(entry) {
    if (entry.id === at.entryId || !leavePanel()) return
    Object.assign(at, { entryId: entry.id, outfit: wornBy(entry) ?? '', face: 'neutral' })
    parts.strip.scrollLeft = 0
    parts.cards.scrollTop = 0
    parts.cards.scrollLeft = 0
    render()
  }

  const drawPeople = people => fill(parts.people, people.length < 2 ? [] : people.map(entry => {
    const { url } = lookAt(entry, wornBy(entry) ?? '', 'neutral')
    const name = nameOf(entry)
    return el('button', { type: 'button', class: 'closet-person', 'data-key': `person-${entry.id}`, 'aria-pressed': String(entry.id === at.entryId), onclick: () => choosePerson(entry) }, [
      el('span', { class: 'closet-person-face', 'aria-hidden': 'true' }, url ? [picture(url, { head: true })] : [el('span', { text: Array.from(name)[0] })]),
      // A player with no name of their own is 你 already.
      el('span', { text: entry.player && name !== t`你` ? t`${name}（你）` : name }),
    ])
  }))

  /** The large figure: the new picture fades in over the last; it stays as it is when nothing about it changed. */
  function drawFigure(entry) {
    const outfit = outfitNow(entry)
    const look = lookAt(entry, outfit.id, at.face)
    const face = faceWord(entry, at.face)
    const caption = `${nameOf(entry)} · ${outfit.name}${at.face === 'neutral' ? '' : ` · ${face}`}`
    parts.figure.dataset.caption = caption
    parts.figure.disabled = !look.url
    parts.figure.setAttribute('aria-label', look.url ? t`放大看：${caption}` : t`${nameOf(entry)}还没有立绘`)
    parts.figure.title = look.url ? t`点击放大` : ''
    const say = extra => {
      const words = [figureNote(entry, outfit, face, look), extra].filter(Boolean).join(' ')
      parts.note.textContent = words
      parts.note.hidden = !words
    }
    say('')
    const wanted = `${entry.id} ${look.url}`
    const uncut = () => t`这张图的背景抠不掉，故事里不会用它：重画一张，或者上传白底的图。`
    if (parts.figure.dataset.wanted === wanted) {
      if (look.kind !== 'ref' && cuts.get(look.url) === null) say(uncut())
      return
    }
    const swapped = parts.figure.dataset.wanted?.split(' ')[0] !== entry.id
    parts.figure.dataset.wanted = wanted
    const clear = () => {
      for (const old of parts.figure.querySelectorAll('.show')) {
        old.classList.remove('show')
        setTimeout(() => old.remove(), 240)
      }
    }
    // Somebody else, or nobody drawn: the last one does not stand in for them while theirs loads.
    if (swapped || !look.url) clear()
    if (!look.url) return parts.figure.append(el('span', { class: 'closet-nobody show' }, [icon('wear'), el('span', { text: t`还没有立绘` })]))
    cutInto(parts.figure, look.url, (src, cut) => {
      if (parts.figure.dataset.wanted !== wanted) return
      const image = el('img', { alt: '', draggable: 'false' })
      image.onload = () => {
        if (parts.figure.dataset.wanted !== wanted) return
        clear()
        parts.figure.append(image)
        void image.offsetWidth
        image.classList.add('show')
      }
      image.src = src
      if (!cut && look.kind !== 'ref') say(uncut())
    })
  }

  /** What the figure shows in place of what was asked for, '' when it is the very one. */
  function figureNote(entry, outfit, face, look) {
    const slot = slotOf(entry)
    if (look.exact) return look.own ? '' : t`没有「${styleName(art(), slot)}」画风的这张，先用默认画风的。`
    if (!look.url) return ''
    if (look.kind === 'ref') return t`还没画，先用人设图。`
    if (outfit.id && look.outfit !== outfit.id) return t`「${outfit.name}」还没画，先用平时的图。`
    const instead = look.shown === 'neutral' ? '' : faceWord(entry, look.shown)
    return instead ? t`「${face}」还没画，先用「${instead}」的。` : outfit.id ? t`这一套的「${face}」还没画，先用这一套的立绘。` : t`「${face}」还没画，先用立绘。`
  }

  /** What can be done with the picture looked at: drawn, uploaded, made to move, taken away; a mood of theirs changed. */
  function drawShot(entry) {
    const outfit = outfitNow(entry)
    const place = placeOf(entry, outfit.id, at.face)
    const look = lookAt(entry, outfit.id, at.face)
    const reason = whyNot(entry, outfit.id, at.face)
    const busy = waiting(place.key)
    const slot = slotOf(entry)
    const pictures = has(entry)
    const mood = pictures.moods.find(item => item.id === at.face)
    const noUpload = outfit.temp ? t`这套是剧情里提到的，先收进衣柜再放图` : slot && !look.exact ? t`先要有默认画风的这张图` : ''
    fill(parts.shot, [
      el('span', { class: 'closet-shot-name' }, [
        el('b', { text: at.face === 'neutral' ? t`这张立绘` : faceWord(entry, at.face) }),
        mood ? el('small', { text: mood.kind === 'pose' ? t`动作` : t`自己加的表情` }) : null,
      ]),
      el('span', { class: 'closet-shot-tools' }, [
        button(busy ? t`排着…` : look.exact && !slot ? t`重画` : t`画`, () => drawPicture(entry, outfit.id, at.face), { key: 'draw', icon: 'picture', kind: 'small', title: reason, disabled: Boolean(reason) || busy }),
        button(t`上传`, () => upload(entry, outfit.id, at.face), { key: 'upload', icon: 'upload', kind: 'small', title: noUpload, disabled: Boolean(noUpload) }),
        look.exact && !slot ? host.live?.().button({ cardId: at.cardId, entryId: entry.id, name: nameOf(entry), ...place.live }, { small: true }) : null,
        mood ? button('', () => openMood(entry, mood), { icon: 'edit', key: 'mood-edit', kind: 'ghost', label: t`改「${mood.name}」` }) : null,
        look.own ? button('', () => removePicture(entry, outfit.id, at.face), { icon: 'remove', key: 'remove', kind: 'ghost', label: t`删掉这张图` }) : null,
      ]),
      reason && !look.exact ? el('p', { class: 'closet-why', text: reason }) : null,
    ])
  }

  const drawStrip = entry => {
    const outfit = outfitNow(entry)
    const { moods } = has(entry)
    fill(parts.strip, [
      ...['neutral', ...FACES, ...moods.map(mood => mood.id)].map(key => {
        const look = lookAt(entry, outfit.id, key)
        const word = faceWord(entry, key)
        const busy = waiting(placeOf(entry, outfit.id, key).key)
        // A 动作 is told by its whole figure (as in the 立绘 page), not by the head alone.
        const pose = look.exact && moods.find(mood => mood.id === key)?.kind === 'pose'
        const state = busy ? t`排着，还没画好` : look.exact ? '' : t`还没画`
        return el('button', {
          type: 'button', class: `closet-face${look.exact ? '' : ' none'}${pose ? ' pose' : ''}${busy ? ' busy' : ''}`, 'data-key': `face-${key}`, 'data-pick': key, 'aria-pressed': String(key === at.face), 'aria-label': state ? t`${word}（${state}）` : word, title: state,
          onclick: () => {
            at.face = key
            render()
            bring(parts.strip, key)
          },
        }, [el('span', { class: 'closet-face-pic' }, look.url ? [picture(look.url, { head: !pose })] : []), el('span', { class: 'closet-face-name', text: word })])
      }),
      el('button', { type: 'button', class: 'closet-face add', 'data-key': 'face-add', 'aria-label': t`加一个表情或动作`, title: t`加一个表情或动作`, onclick: () => openMood(entry) }, [el('span', { class: 'closet-face-pic', 'aria-hidden': 'true', text: '+' }), el('span', { class: 'closet-face-name', text: t`加一个` })]),
    ])
  }

  /** The outfit looked at: its name, whether it is on, and what can be done with it. */
  function drawAbout(entry) {
    const outfit = outfitNow(entry)
    const worn = wornBy(entry)
    const on = worn === outfit.id
    const starts = (entry.wearStart && (entry.wardrobe ?? []).some(item => item.id === entry.wearStart) ? entry.wearStart : '') === outfit.id
    const ids = (entry.wardrobe ?? []).map(item => item.id)
    const missing = missingFaces(entry, outfit)
    const stuck = outfit.temp ? t`这套是剧情里提到的，先收进衣柜再画` : missing.length ? fillTrouble(entry, outfit) : t`表情和动作都有图了`
    const about = [outfit.when, starts && outfit.id ? t`新对话默认穿这套` : '', outfit.temp ? t`剧情里提到的，只在这个对话里` : ''].filter(Boolean).join(' · ')
    const hint = !at.chat || on ? '' : t`现在只是看看。穿上以后从最新一条起生效，剧情里再换衣服时会跟着变。`
    fill(parts.now, [
      el('h3', { text: outfit.name }),
      about ? el('p', { class: 'closet-about', text: about }) : null,
      el('div', { class: 'closet-acts' }, [
        at.chat ? button(on ? t`正穿着` : t`穿上`, () => putOn(entry, outfit), { key: 'wear', kind: `closet-wear${on ? '' : ' primary'}`, disabled: on }) : null,
        outfit.temp ? button(t`收进衣柜`, () => keep(entry, outfit), { key: 'keep' }) : button(t`补表情…`, () => openFill(entry, outfit), { key: 'fill', title: stuck, disabled: Boolean(stuck) }),
        outfit.temp ? null : button(t`改这一套`, () => openOutfit(entry, outfit), { key: 'edit', kind: 'ghost', icon: 'edit' }),
      ]),
      hint ? el('p', { class: 'closet-about', text: hint }) : null,
      hint && entry.wearPath ? el('p', { class: 'closet-about', text: t`${nameOf(entry)}的衣服还跟着变量「${entry.wearPath}」走。` }) : null,
    ])
  }

  const drawCards = entry => {
    const worn = wornBy(entry)
    const pictures = has(entry)
    fill(parts.cards, [
      ...outfitsOf(entry).map(outfit => {
        const key = placeOf(entry, outfit.id, 'neutral').key
        const busy = !outfit.temp && waiting(key)
        const look = lookAt(entry, outfit.id, 'neutral')
        const there = look.exact || (!outfit.id && look.kind === 'ref')
        const faces = outfit.id ? Object.keys(pictures.dressed[outfit.id] ?? {}).length : Object.keys(pictures.faces).length + Object.keys(pictures.own).length
        const sub = busy ? host.jobOf(at.cardId)?.key === key ? t`正在画` : t`排着` : outfit.temp ? t`剧情里提到的` : !there ? t`还没画` : faces ? t`${faces} 个表情` : ''
        return el('button', {
          type: 'button', class: `closet-card${there ? '' : ' none'}`, 'data-key': `outfit-${outfit.id}`, 'data-pick': outfit.id, 'aria-pressed': String(outfit.id === at.outfit), title: outfit.when || null,
          onclick: () => {
            at.outfit = outfit.id
            render()
            bring(parts.cards, outfit.id)
          },
        }, [
          el('span', { class: 'closet-card-pic' }, [there ? picture(look.url) : icon('wear'), outfit.id === worn ? el('span', { class: 'closet-worn', text: t`身上这套` }) : null]),
          el('span', { class: 'closet-card-name', text: outfit.name }),
          el('small', { text: sub || '\u00a0' }),
        ])
      }),
      el('button', { type: 'button', class: 'closet-card add', 'data-key': 'outfit-add', onclick: () => openOutfit(entry) }, [
        el('span', { class: 'closet-card-pic', 'aria-hidden': 'true', text: '+' }),
        el('span', { class: 'closet-card-name', text: t`新的一套` }),
        el('small', { text: t`${(entry.wardrobe ?? []).length}/${WARDROBE_MAX}` }),
      ]),
    ])
  }

  // ─── What is being drawn, and what failed ──────────────────────────

  function drawStatus() {
    const { cardId } = at
    const job = host.jobOf(cardId)
    const more = host.queue(cardId)
    const lost = [...failures].filter(([id]) => id.startsWith(`${at.cardId} `)).at(-1)
    const drop = id => {
      settled(cardId, id.slice(cardId.length + 1))
      render()
    }
    fill(parts.status, [
      job ? el('span', { class: 'closet-spin', 'aria-hidden': 'true' }) : null,
      job ? el('span', { class: 'closet-status-text' }, [t`正在画「${job.label}」`, el('span', { class: 'closet-seconds', 'aria-hidden': 'true' }), more.length ? t`，还有 ${more.length} 张排着` : null, job.step ? ` · ${job.step}` : null].filter(Boolean)) : null,
      job ? button(t`取消`, () => job.controller?.abort(), { key: 'cancel', kind: 'small', label: t`取消正在画的这张` }) : null,
      job && more.length ? button(t`全部取消`, () => {
        host.dropQueue(cardId)
        job.controller?.abort()
        render()
      }, { key: 'cancel-all', kind: 'small ghost' }) : null,
      lost ? el('span', { class: 'bad closet-status-text', text: t`「${lost[1].label}」没画成：${lost[1].message}` }) : null,
      lost ? button(t`重试`, () => lost[1].again(), { key: 'again', kind: 'small' }) : null,
      lost ? button(t`关掉`, () => drop(lost[0]), { key: 'drop', kind: 'small ghost' }) : null,
    ])
    parts.status.hidden = !job && !lost
    tick()
  }

  /** The seconds a picture has taken. The next one of the queue starts by itself, after refresh: noticed here. */
  function tick() {
    const job = host.jobOf(at.cardId)
    const seconds = parts.status.querySelector('.closet-seconds')
    if (job && seconds) seconds.textContent = t` · ${Math.max(0, Math.round((Date.now() - job.started) / 1000))} 秒`
  }

  // ─── Forms, beside the figure ──────────────────────────────────────

  function endPanel() {
    const from = panel?.from
    panel = null
    if (!parts) return
    const held = parts.panel.contains(document.activeElement)
    parts.panel.replaceChildren()
    parts.panel.hidden = true
    parts.list.hidden = false
    parts.body.classList.remove('editing')
    // Back to the button it was opened with: the focus would be lost with the form.
    if (held && from) parts.body.querySelector(`[data-key="${CSS.escape(from)}"]`)?.focus({ preventScroll: true })
  }
  /** The form put away; asked first when something was typed. → whether it is gone. */
  function leavePanel() {
    if (panel?.touched && !confirm(t`写了一半，不要了？`)) return false
    endPanel()
    return true
  }

  /**
   * A form in place of the outfits.
   * @param build - ({ run, say, touch, still }) → { fields, acts, submit, draws }: `run(fn)` does one thing at a time, its
   *   error said in the form and everything typed kept; `still()`: the form is still open (取消 while something is waited
   *   for: nothing more is saved, drawn or closed); `draws`: its first button draws, so Enter in a field goes on to the next.
   */
  function openPanel(title, build) {
    const from = document.activeElement?.dataset?.key ?? ''
    if (!leavePanel()) return
    const mine = { touched: false, from: from || (document.activeElement?.dataset?.key ?? '') }
    const error = el('p', { class: 'closet-error', role: 'alert', hidden: true })
    const say = words => {
      error.textContent = words
      error.hidden = !words
    }
    const run = async fn => {
      if (mine.busy) return
      mine.busy = true
      form.classList.add('busy')
      say('')
      try {
        await fn()
      } catch (problem) {
        say(problem.message)
      } finally {
        mine.busy = false
        form.classList.remove('busy')
      }
    }
    const { fields, acts, submit, draws = false } = build({ run, say, touch: () => { mine.touched = true }, still: () => panel === mine })
    const form = el('form', { class: 'closet-form', novalidate: true }, [
      el('h3', { text: title }),
      ...fields,
      error,
      el('div', { class: 'closet-form-acts' }, [...acts, button(t`取消`, () => leavePanel(), { kind: 'ghost' })]),
    ].filter(Boolean))
    form.addEventListener('submit', event => {
      event.preventDefault()
      run(submit)
    })
    form.addEventListener('input', () => { mine.touched = true })
    if (draws) form.addEventListener('keydown', event => {
      if (event.key !== 'Enter' || event.isComposing || event.target.localName !== 'input') return
      event.preventDefault()
      if (event.target.type !== 'text') return
      const next = [...form.querySelectorAll('input[type="text"], textarea')]
      next[next.indexOf(event.target) + 1]?.focus()
    })
    panel = mine
    parts.panel.replaceChildren(form)
    parts.panel.hidden = false
    parts.list.hidden = true
    parts.body.classList.add('editing')
    parts.panel.scrollTop = 0
    // A phone's keyboard would cover the form before it is seen.
    if (inputQuery('(hover: hover) and (pointer: fine)').matches) form.querySelector('input[type="text"], textarea')?.focus({ preventScroll: true })
  }

  const field = (text, input, hint = '') => el('label', {}, [el('span', { text }), input, hint ? el('span', { class: 'hint', text: hint }) : null])

  /**
   * What something looks like, in Chinese, and the English it is drawn with: written by the helper (closet/words), shown
   * and free to be changed, or left empty (the server writes it from the name when it draws).
   * @param options.kind - () => 'outfit' | 'face' | 'pose'; `name`: () => what it is called; `draft`: what was
   *   typed before (its draft()).
   */
  function wordsField(entry, { kind, name, tags = '', draft = null, max, ask, example = '', english: sample = '' }, { touch }) {
    const text = el('textarea', { rows: 3, maxlength: 1000, placeholder: example })
    text.value = draft?.text ?? ''
    const english = el('textarea', { rows: 2, maxlength: max, spellcheck: 'false', placeholder: sample })
    english.value = tags
    const said = el('span', { class: 'hint', 'aria-live': 'polite' })
    let from = draft?.from ?? '' // the Chinese the English stands for: changed since, it is written again as it is saved
    // Whether the English came from this Chinese: all of it is in the box then. Else (a preset, a copy, the card's own)
    // the box may tell only a change (加一条红围巾), and the helper needs what is there.
    let made = Boolean(from)
    const idle = () => {
      write.firstElementChild.textContent = english.value.trim() ? t`重新写成英文` : t`写成英文`
      write.disabled = !text.value.trim()
      if (english.value.trim() && text.value.trim() && text.value.trim() !== from.trim()) said.textContent = t`中文改过了，保存时英文会跟着重写。`
      else if (!said.dataset.model) said.textContent = ''
    }
    let writing = null // the helper at it now: adding or saving meanwhile waits for it, and asks again only if it must
    const turn = () => (writing = askHelper().finally(() => { writing = null }))
    async function askHelper() {
      write.disabled = true
      said.textContent = t`辅助模型在写…`
      const sent = text.value.trim()
      const now = made ? '' : english.value.trim()
      try {
        const answer = await api(`/api/cards/${at.cardId}/closet/words`, { method: 'POST', body: { entry: entry.id, kind: kind(), name: name(), text: sent, ...(now ? { tags: now } : {}) } })
        english.value = answer.tags
        from = sent
        made = true
        said.dataset.model = answer.model
        said.textContent = t`${answer.model} 写的，可以改。`
        touch()
        // More was typed while it wrote.
        if (text.value.trim() !== sent) idle()
      } catch (error) {
        said.textContent = ''
        throw error
      } finally {
        write.firstElementChild.textContent = english.value.trim() ? t`重新写成英文` : t`写成英文`
        write.disabled = !text.value.trim()
      }
    }
    const write = el('button', { type: 'button', class: 'btn small', onclick: () => turn().catch(error => { said.textContent = error.message }) }, [el('span', { text: t`写成英文` })])
    text.addEventListener('input', () => {
      delete said.dataset.model
      idle()
    })
    // English put in by hand stands for the Chinese as it is.
    english.addEventListener('input', () => {
      from = text.value
      made = false
      idle()
    })
    idle()
    return {
      fields: [
        field(ask, text),
        el('div', { class: 'closet-write' }, [write, said]),
        field(t`画图用的英文（可以改，也可以空着）`, english),
      ],
      english,
      /** Other examples to go by, in Chinese and in English. */
      example: (chinese, tags) => {
        text.placeholder = chinese
        english.placeholder = tags
      },
      text: () => text.value.trim(),
      tags: () => english.value.trim(),
      /** The English was taken from a common one or a copy: what is said in Chinese is still to be put to it. */
      reset: () => {
        from = ''
        made = false
        idle()
      },
      draft: () => ({ text: text.value.trim(), from: from.trim() }),
      /** Chinese with no English yet, or changed since the English was written: written now. → what went wrong, '' when nothing did. */
      settle: async () => {
        if (writing) await writing.catch(() => {})
        return text.value.trim() && (!english.value.trim() || text.value.trim() !== from.trim()) ? turn().then(() => '', error => error.message) : ''
      },
    }
  }

  /** A picture to go with something new: picked now, sent when it is added. */
  function pictureField(ask, hint, changed) {
    let image = ''
    const box = el('div', { class: 'closet-upload' })
    const sync = () => {
      box.replaceChildren(...[
        image ? el('img', { src: image, alt: t`选好的图` }) : null,
        el('div', {}, [
          el('div', { class: 'row' }, [
            button(image ? t`换一张` : t`传一张图`, async () => {
              const file = await host.pickPicture()
              if (!file) return
              image = await host.asPng(file)
              sync()
              changed()
            }, { kind: 'small', icon: 'upload' }),
            image ? button(t`不要这张`, () => {
              image = ''
              sync()
              changed()
            }, { kind: 'small ghost' }) : null,
          ]),
          el('span', { class: 'hint', text: hint }),
        ]),
      ].filter(Boolean))
    }
    sync()
    return { node: el('div', { class: 'closet-field' }, [el('span', { text: ask }), box]), image: () => image }
  }

  const tickRow = (text, checked = false, extra = {}) => {
    const input = el('input', { type: 'checkbox', checked, ...extra })
    return { input, row: el('label', { class: 'check-row' }, [input, el('span', { text })]) }
  }
  const mustName = input => {
    const name = input.value.trim()
    if (name) return name
    input.focus()
    throw new Error(t`先起个名字`)
  }

  /**
   * ＋ 新的一套, or an outfit changed (the usual one: only what it looks like).
   * @param copy - one of theirs the new one starts from.
   */
  function openOutfit(entry, outfit = null, copy = null) {
    if (!outfit && (entry.wardrobe ?? []).length >= WARDROBE_MAX) return toast(t`除平时外最多 ${WARDROBE_MAX} 套`)
    const usual = outfit?.id === ''
    const { cardId } = at
    const closet = `/api/cards/${cardId}/closet/${entry.id}`
    openPanel(outfit ? t`改「${outfit.name}」` : t`给${nameOf(entry)}加一套衣服`, ({ run, touch, still }) => {
      const name = el('input', { type: 'text', maxlength: OUTFIT_NAME_MAX, value: outfit?.name ?? '', placeholder: t`校服` })
      const when = el('input', { type: 'text', maxlength: WHEN_MAX, value: outfit?.when ?? '', placeholder: t`上学的时候` })
      const words = wordsField(entry, {
        kind: () => 'outfit', name: () => name.value.trim(), tags: outfit?.tags, draft: outfit ? written.get(`${cardId}:${entry.id}:${outfit.id}`) : null, max: TAGS_MAX,
        ask: t`衣服什么样（用中文写就行）`, example: t`白色水手服，藏青色百褶裙，红领巾，黑色及膝袜`, english: 'white sailor shirt, navy pleated skirt, red neckerchief',
      }, { touch })
      const startNow = (entry.wearStart && (entry.wardrobe ?? []).some(item => item.id === entry.wearStart) ? entry.wearStart : '') === (outfit?.id ?? null)
      const start = tickRow(t`新对话默认穿这套`, startNow, { disabled: usual && startNow })
      const setStart = async id => {
        if (start.input.checked === startNow) return
        took(await api(`${closet}/start`, { method: 'PUT', body: { outfit: start.input.checked ? id || USUAL : USUAL } }), cardId)
      }
      if (outfit) {
        return {
          fields: [
            usual ? null : field(t`叫什么`, name),
            usual ? null : field(t`什么时候穿（可以空着）`, when),
            ...words.fields,
            el('p', { class: 'hint', text: usual ? t`这是角色名册里「平时的衣着」。改了以后，重画立绘才会变样。` : t`改了以后，重画这一套图才会变样；剧情配图从下一张起按新的画。` }),
            start.row,
            usual ? null : orderRow(entry, 'outfits', outfit.id),
            usual ? null : el('div', { class: 'closet-more' }, [
              button(t`照着它再做一套`, () => {
                if (leavePanel()) openOutfit(entryNow(), null, outfit)
              }, { kind: 'small', icon: 'copy' }),
              button(t`删掉这一套`, () => run(async () => {
                if (!confirm(t`删掉「${outfit.name}」这一套？它的立绘和表情图也一起删。`)) return
                took(await api(`${closet}/outfits/${outfit.id}`, { method: 'DELETE' }), cardId)
                await loadWear()
                if (still()) endPanel()
                render()
              }), { kind: 'small danger', icon: 'remove' }),
            ]),
          ],
          acts: [el('button', { type: 'submit', class: 'btn primary', text: t`保存` })],
          submit: async () => {
            const called = usual ? '' : mustName(name)
            const trouble = await words.settle()
            if (!still()) return
            took(await api(`${closet}/outfits/${outfit.id || USUAL}`, { method: 'PUT', body: { ...(usual ? {} : { name: called, when: when.value.trim() }), tags: words.tags() } }), cardId)
            written.set(`${cardId}:${entry.id}:${outfit.id}`, words.draft())
            await setStart(outfit.id)
            await loadWear()
            if (still()) endPanel()
            render()
            if (trouble) toast(t`存好了，英文没写成：${trouble}`, 7000)
          },
        }
      }

      // A new one: from nothing, from the common ones, or from one of theirs.
      let copyOf = null
      let given = '' // the name put in by the list below: typed over, it stays the player's
      const from = el('select', {}, [
        el('option', { value: '', text: t`从头写` }),
        el('optgroup', { label: t`照着已有的改` }, outfitsOf(entry).filter(item => !item.temp).map(item => el('option', { value: `copy:${item.id}`, text: item.name }))),
        el('optgroup', { label: t`常用服装` }, OUTFITS.map(([label], i) => el('option', { value: `common:${i}`, text: label }))),
      ])
      const fromHint = el('span', { class: 'hint', hidden: true, text: t`它的图也一起复制，表情不复制。改完样子点「重画」。` })
      from.addEventListener('change', () => {
        const [kind, ...rest] = from.value.split(':')
        const id = rest.join(':')
        const common = kind === 'common' ? OUTFITS[Number(id)] : null
        const source = kind === 'copy' ? outfitsOf(entry).find(item => item.id === id) : null
        copyOf = source ? source.id || USUAL : null
        const suggest = common?.[0] ?? (source ? nextName(entry, source.name) : '')
        if (!name.value.trim() || name.value === given) name.value = given = suggest
        words.english.value = common?.[1] ?? source?.tags ?? ''
        words.reset()
        fromHint.hidden = !source
        sync()
      })
      const upload = pictureField(t`有现成的图（可以不传）`, t`传了就不用画。最好是白底的半身或全身。`, () => sync())
      const nudge = el('p', { class: 'hint', hidden: true, text: t`没写衣服的样子：换装能用，画剧情配图时会画不准这套衣服。` })
      const both = el('button', { type: 'submit', class: 'btn primary', text: t`加进衣柜并画一张` })
      const only = el('button', { type: 'button', class: 'btn', text: t`只加进衣柜`, onclick: () => run(() => add(false)) })
      // With a picture coming along, or nothing to draw it from, there is one thing to do.
      const canDraw = () => !upload.image() && !(copyOf && lookAt(entry, copyOf === USUAL ? '' : copyOf, 'neutral').exact) && !slotOf(entry) && Boolean(has(entry).sprite || entry.ref || entry.looks)
      function sync() {
        both.textContent = canDraw() ? t`加进衣柜并画一张` : t`加进衣柜`
        only.hidden = !canDraw()
        nudge.hidden = !upload.image() || Boolean(words.tags() || words.text())
      }
      async function add(drawIt) {
        const called = mustName(name)
        const wantsDraw = drawIt && canDraw()
        const trouble = await words.settle()
        if (!still()) return
        const view = await api(`${closet}/outfits`, { method: 'POST', body: { name: called, when: when.value.trim(), tags: words.tags(), ...(upload.image() ? { image: upload.image() } : {}), ...(copyOf ? { copyOf } : {}) } })
        took(view, cardId)
        written.set(`${cardId}:${entry.id}:${view.outfitId}`, words.draft())
        await setStart(view.outfitId)
        await loadWear()
        // Left as it was being kept: it stays in the 衣柜, and nothing is drawn or moved for it.
        if (!still()) return render()
        endPanel()
        Object.assign(at, { outfit: view.outfitId, face: 'neutral' })
        render()
        bring(parts.cards, view.outfitId)
        if (trouble) return toast(t`加进衣柜了，英文没写成：${trouble}`, 7000)
        if (wantsDraw) drawPicture(entryNow(), view.outfitId, 'neutral')
      }
      for (const node of words.fields) node.addEventListener('input', sync)
      if (copy) {
        from.value = `copy:${copy.id}`
        from.dispatchEvent(new Event('change'))
      }
      sync()
      return {
        fields: [field(t`从哪开始`, from), fromHint, field(t`叫什么`, name), field(t`什么时候穿（可以空着）`, when), ...words.fields, upload.node, nudge, start.row],
        acts: [both, only],
        submit: () => add(true),
        draws: true,
      }
    })
  }
  /** 校服 → 校服 2, the first not taken. */
  function nextName(entry, name) {
    const taken = outfitsOf(entry).map(item => item.name)
    let n = 2
    while (taken.includes(`${name} ${n}`)) n++
    return `${name} ${n}`
  }

  /** ＋ 加一个 表情 or 动作, or one of theirs changed. */
  function openMood(entry, mood = null) {
    const { cardId } = at
    const { moods } = has(entry)
    if (!mood && moods.length >= MOODS_MAX) return toast(t`自己加的表情和动作最多 ${MOODS_MAX} 个，先删掉一些`)
    const closet = `/api/cards/${cardId}/closet/${entry.id}/moods`
    openPanel(mood ? t`改「${mood.name}」` : t`给${nameOf(entry)}加一个表情或动作`, ({ run, touch, still }) => {
      let kind = mood?.kind ?? 'face'
      const name = el('input', { type: 'text', maxlength: MOOD_NAME_MAX, value: mood?.name ?? '', placeholder: t`坏笑、抱臂、拔剑` })
      const kindHint = el('span', { class: 'hint' })
      const kinds = el('div', { class: 'seg', role: 'group', 'aria-label': t`是哪一种` }, [['face', t`表情`], ['pose', t`动作`]].map(([value, text]) => el('button', {
        type: 'button', 'data-kind': value, text,
        onclick: () => {
          kind = value
          touch()
          syncKind()
        },
      })))
      const syncKind = () => {
        for (const one of kinds.children) one.setAttribute('aria-pressed', String(one.dataset.kind === kind))
        kindHint.textContent = kind === 'pose' ? t`连姿势一起变，衣服不变。` : t`只有脸变，姿势和衣服不变。`
        if (kind === 'pose') words.example(t`双手抱在胸前，头微微偏着，一脸得意`, 'crossed arms, tilted head, smug')
        else words.example(t`嘴角歪着笑，眯起眼睛，一副要使坏的样子`, 'smirk, half-closed eyes, raised eyebrow')
      }
      const words = wordsField(entry, {
        kind: () => kind, name: () => name.value.trim(), tags: mood?.tags, draft: mood ? written.get(`${cardId}:${entry.id}:${mood.id}`) : null, max: MOOD_TAGS_MAX,
        ask: t`画成什么样（用中文写就行）`,
      }, { touch })
      syncKind()
      const kindField = el('div', { class: 'closet-field' }, [el('span', { text: t`是哪一种` }), kinds, kindHint])
      const nameField = field(t`叫什么`, name, t`故事里写到这个词，就换成这张图。`)
      if (mood) {
        return {
          fields: [
            nameField, kindField, ...words.fields,
            el('p', { class: 'hint', text: t`改了样子以后，重画图才会变。` }),
            orderRow(entry, 'moods', mood.id),
            el('div', { class: 'closet-more' }, [button(t`删掉「${mood.name}」`, () => run(async () => {
              if (!confirm(t`删掉「${mood.name}」？每套衣服里它的图也一起删。`)) return
              took(await api(`${closet}/${mood.id}`, { method: 'DELETE' }), cardId)
              if (still()) endPanel()
              render()
            }), { kind: 'small danger', icon: 'remove' })]),
          ],
          acts: [el('button', { type: 'submit', class: 'btn primary', text: t`保存` })],
          submit: async () => {
            const called = mustName(name)
            const trouble = await words.settle()
            if (!still()) return
            took(await api(`${closet}/${mood.id}`, { method: 'PUT', body: { name: called, kind, tags: words.tags() } }), cardId)
            written.set(`${cardId}:${entry.id}:${mood.id}`, words.draft())
            if (still()) endPanel()
            render()
            if (trouble) toast(t`存好了，英文没写成：${trouble}`, 7000)
          },
        }
      }

      const upload = pictureField(t`有现成的图（可以不传）`, t`传了就不用画，放在现在看的这套衣服上。`, () => sync())
      const others = cast().filter(other => other.id !== entry.id).map(other => ({ id: other.id, ...tickRow(nameOf(other)) }))
      const both = el('button', { type: 'submit', class: 'btn primary', text: t`加上并画一张` })
      const only = el('button', { type: 'button', class: 'btn', text: t`只加上`, onclick: () => run(() => add(false)) })
      const canDraw = () => !upload.image() && !whyNot(entry, outfitNow(entry).id, 'smile')
      function sync() {
        both.textContent = canDraw() ? t`加上并画一张` : t`加上`
        only.hidden = !canDraw()
      }
      async function add(drawIt) {
        const called = mustName(name)
        const wantsDraw = drawIt && canDraw()
        // The picture goes on what is looked at: an outfit's own (one of the story's has no place for it: the usual clothes).
        const outfit = outfitNow(entry).temp ? '' : outfitNow(entry).id
        const trouble = await words.settle()
        if (!still()) return
        const image = upload.image()
        const view = await api(closet, { method: 'POST', body: { name: called, kind, tags: words.tags(), to: others.filter(other => other.input.checked).map(other => other.id), ...(image && !outfit ? { image } : {}) } })
        took(view, cardId)
        if (image && outfit) took(await api(`/api/cards/${cardId}/sprites/${entry.id}/outfits/${outfit}/expressions/${view.moodId}`, { method: 'PUT', body: { image } }), cardId)
        written.set(`${cardId}:${entry.id}:${view.moodId}`, words.draft())
        if (!still()) return render()
        endPanel()
        at.face = view.moodId
        render()
        bring(parts.strip, view.moodId)
        if (trouble) return toast(t`加上了，英文没写成：${trouble}`, 7000)
        if (wantsDraw) drawPicture(entryNow(), outfit, view.moodId)
      }
      sync()
      return {
        fields: [
          nameField, kindField, ...words.fields, upload.node,
          others.length ? el('fieldset', { class: 'closet-to' }, [el('legend', { text: t`也加给` }), ...others.map(other => other.row), el('span', { class: 'hint', text: t`他们的图各画各的。` })]) : null,
        ],
        acts: [both, only],
        submit: () => add(true),
        draws: true,
      }
    })
  }

  // ─── 补表情: the faces and poses an outfit has no picture of ─────────

  const missingFaces = (entry, outfit) => [...FACES, ...has(entry).moods.map(mood => mood.id)].filter(key => !lookAt(entry, outfit.id, key).exact && !waiting(placeOf(entry, outfit.id, key).key))
  /** Whether what their faces in an outfit are drawn from is there: the outfit's picture; for the usual one the 立绘 or 人设图. */
  const hasBase = (entry, outfit) => Boolean(outfit.id ? has(entry).outfits[outfit.id] : has(entry).sprite || entry.ref)
  /** Whether the outfit itself (the 立绘) has to be drawn before its faces can be. */
  const needsBase = (entry, outfit) => !hasBase(entry, outfit) && !waiting(placeOf(entry, outfit.id, 'neutral').key)
  const fillTrouble = (entry, outfit) => (needsBase(entry, outfit) ? whyNot(entry, outfit.id, 'neutral') : slotOf(entry) ? whyNot(entry, outfit.id, 'smile') : '')

  function openFill(entry, outfit) {
    const keys = missingFaces(entry, outfit)
    const first = needsBase(entry, outfit)
    openPanel(t`给「${outfit.name}」补表情`, ({ still }) => {
      const rows = keys.map(key => ({ key, ...tickRow(faceWord(entry, key), FIRST_FACES.includes(key)) }))
      const count = el('p', { class: 'closet-count', role: 'status' })
      const go = el('button', { type: 'submit', class: 'btn primary' })
      const other = button(t`换个画法…`, async () => {
        const picked = await host.pickDraw?.({ title: t`给「${outfit.name}」补表情`, note: t`一共画 ${total()} 张。`, batch: true })
        if (picked && still()) start(picked.body)
      }, { title: t`只这一次用别的画图方式或模型` })
      const chosen = () => rows.filter(row => row.input.checked).map(row => row.key)
      const total = () => chosen().length + (first && chosen().length ? 1 : 0)
      const sync = () => {
        const n = chosen().length
        count.textContent = !n ? t`还没选。` : first ? t`一共画 ${n + 1} 张：先画这一套的立绘，再照着它画 ${n} 张表情。` : t`一共画 ${n} 张，一张一张画，画的时候可以做别的。`
        go.textContent = n ? t`画 ${total()} 张` : t`画`
        go.disabled = other.disabled = !n
      }
      const all = checked => {
        for (const row of rows) row.input.checked = checked
        sync()
      }
      const start = choice => {
        const { cardId } = at
        const who = entryNow()
        // Queued at once and in order, all of this card: by the time the outfit is drawn the window may show another.
        const base = drawnAt(who, outfit.id, 'neutral')
        const faces = chosen().map(key => drawnAt(who, outfit.id, key))
        const ready = hasBase(who, outfit) ? null : () => Boolean(outfit.id ? host.view(cardId).outfits[who.id]?.[outfit.id] : host.view(cardId).sprites[who.id])
        const all = () => {
          // The outfit tried again brings its faces, let go when it failed.
          if (first && !ready?.()) draw(base, { cardId, choice, again: all })
          for (const face of faces) draw(face, { cardId, choice, ready })
        }
        endPanel()
        all()
      }
      const grid = el('div', { class: 'closet-ticks' }, rows.map(row => row.row))
      grid.addEventListener('change', sync)
      // Nothing typed here: leaving loses only a few ticks, so it is not asked about.
      grid.addEventListener('input', event => event.stopPropagation())
      sync()
      return {
        fields: [
          el('p', { class: 'hint', text: outfit.id ? t`照着这一套的立绘画，衣服不变。已经有图的没列出来。` : t`照着平时的立绘画。已经有图的没列出来。` }),
          grid,
          el('div', { class: 'row' }, [button(t`全选`, () => all(true), { kind: 'small ghost' }), button(t`全不选`, () => all(false), { kind: 'small ghost' })]),
          count,
        ],
        acts: [go, other],
        submit: async () => {
          if (chosen().length) start({})
        },
        draws: true,
      }
    })
  }

  // ─── In and out ────────────────────────────────────────────────────

  async function open({ cardId, entryId = '', chat = null }) {
    if (!dialog) build()
    const ticket = ++at.ticket
    endPanel()
    Object.assign(at, { cardId, chat, entryId, outfit: '', face: 'neutral', ready: false })
    wear.clear()
    delete parts.figure.dataset.wanted
    parts.figure.replaceChildren()
    parts.status.hidden = true
    parts.people.replaceChildren()
    parts.body.hidden = true
    parts.blank.hidden = false
    parts.blank.replaceChildren(el('p', { text: t`正在打开…` }))
    if (!dialog.open) dialog.showModal()
    try {
      // The cast and the pictures as they are now: another window or another device may have changed them.
      const [media, view] = await Promise.all([api(`/api/cards/${cardId}/media`), api(`/api/cards/${cardId}/sprites`), loadWear()])
      if (ticket !== at.ticket || !dialog.open) return
      arts.set(cardId, view.artStyles ?? null)
      host.take(cardId, view)
      // As 配图与声音 tells of a saved cast (web/media.js): with 这张卡本身是谁, which takeRoster would leave as it was.
      document.dispatchEvent(new CustomEvent('cicatavern:card-media', { detail: { cardId, media } }))
    } catch (error) {
      if (ticket === at.ticket && dialog.open) dialog.close()
      throw error
    }
    at.ready = true
    const entry = entryNow()
    if (entry) at.outfit = wornBy(entry) ?? ''
    else {
      const first = cast().find(one => !one.player) ?? cast()[0]
      if (first) Object.assign(at, { entryId: first.id, outfit: wornBy(first) ?? '' })
    }
    render()
    bring(parts.cards, at.outfit)
    clearInterval(clock)
    clock = setInterval(() => (jobsNow() === seen ? tick() : render()), 1000)
  }

  return {
    open,
    /** A picture was drawn or failed for this card, or its pictures changed elsewhere. After the caller has started the next. */
    refresh(cardId) {
      if (dialog?.open && at.cardId === cardId) setTimeout(render, 0)
    },
    /** The chat was drawn again (a reply finished, another one chosen): the story may have changed somebody's clothes. */
    chatShown(chat) {
      if (dialog?.open && at.ready && at.chat && at.chat.id === chat?.id) loadWear().then(render).catch(() => {})
    },
  }
}

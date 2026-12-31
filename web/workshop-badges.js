// @ts-check
// 工坊成就徽章 (the user, 2026-12-10: 「让成就有自己的图标 漂亮一些 可以像徽章一样在主页编辑展示」): each achievement's badge,
// drawn here as SVG (no picture is fetched), the shelf of up to six on an author's page, one looked at closely, and the
// window the author chooses and orders theirs in. A level is no badge. An achievement this app does not know (a newer
// backend's) has a plain badge of its own and the backend's name.
import { t } from '/i18n.js'

export const MAX_BADGES = 6
// The rim: bronze for a start, silver for what adds up, gold for what is rare or an honour.
const TIERS = ['gold', 'silver', 'bronze']
const C = '#fff4dc'
const G = '#ffd27a'
const ART = {
  opening: { tier: 'bronze', bg: ['#b8432f', '#7c2419'], art: `
    <path d="M48 23v7" stroke="${G}" stroke-width="2.5"/><rect x="40" y="29" width="16" height="4" rx="1.5" fill="${G}"/>
    <path d="M40 33h16c9 4 9 22 0 26H40c-9-4-9-22 0-26z" fill="#f26a4b"/><path d="M48 33c-7 6-7 20 0 26 7-6 7-20 0-26z" fill="#ffb27d"/>
    <path d="M41 33c-5 7-5 19 0 26M55 33c5 7 5 19 0 26" stroke="#b8432f" stroke-width="1.4" fill="none"/>
    <rect x="40" y="59" width="16" height="4" rx="1.5" fill="${G}"/><path d="M44 63v8M48 63v11M52 63v8" stroke="${G}" stroke-width="2"/>` },
  understood: { tier: 'bronze', bg: ['#b9577a', '#74304b'], art: `
    <path d="M27 31h32a5 5 0 0 1 5 5v17a5 5 0 0 1-5 5H42l-9 8v-8h-6a5 5 0 0 1-5-5V36a5 5 0 0 1 5-5z" fill="${C}"/>
    <path d="M43 54c-8-6-11-9-11-13a5.5 5.5 0 0 1 11-2 5.5 5.5 0 0 1 11 2c0 4-3 7-11 13z" fill="#e2557c"/>
    <path d="M68 44h2a4 4 0 0 1 4 4v12a4 4 0 0 1-4 4h-2v6l-7-6h-9" stroke="${G}" stroke-width="2.5" fill="none" stroke-linejoin="round" stroke-linecap="round"/>` },
  responsive: { tier: 'silver', bg: ['#3d78a8', '#1f456b'], art: `
    <circle cx="48" cy="27" r="3.5" fill="none" stroke="${G}" stroke-width="2.5"/>
    <path d="M48 30c-11 0-15 9-15 18 0 8-3 11-6 14h42c-3-3-6-6-6-14 0-9-4-18-15-18z" fill="${G}"/><path d="M40 37c-3 4-3 12-4 18" stroke="${C}" stroke-width="3" stroke-linecap="round" fill="none"/>
    <path d="M42 65a6 6 0 0 0 12 0z" fill="${C}"/><path d="M25 37c-3 4-4 8-3 13M71 37c3 4 4 8 3 13" stroke="${C}" stroke-width="2.5" stroke-linecap="round" fill="none"/>` },
  fresh: { tier: 'silver', bg: ['#4d9a6a', '#235a3c'], art: `
    <path d="M69 42a22 22 0 1 0 1 11" stroke="${G}" stroke-width="3" fill="none" stroke-linecap="round"/><path d="M71 32v11H60z" fill="${G}"/>
    <path d="M48 64V46" stroke="${C}" stroke-width="3" stroke-linecap="round"/><path d="M48 49c-1-9-7-12-15-12 0 9 6 13 15 12z" fill="${C}"/><path d="M48 45c0-8 5-12 13-12 1 8-4 13-13 12z" fill="#c9f0c4"/>
    <path d="M40 65h16" stroke="${C}" stroke-width="3" stroke-linecap="round"/>` },
  craft: { tier: 'silver', bg: ['#a06a3a', '#5d3719'], art: `
    <g transform="rotate(-42 48 48)"><rect x="45" y="36" width="6" height="36" rx="2.5" fill="#e2a868"/><path d="M34 25h24l6 5v4l-6 4H34z" fill="${C}"/><path d="M34 25h5v13h-5z" fill="#d7cbb4"/></g>
    <g transform="rotate(42 48 48)"><rect x="45.5" y="48" width="5" height="24" rx="2.5" fill="${G}"/><path d="M44 24h8v21l-2 3h-4l-2-3z" fill="#dbe4ea"/><path d="M44 24h8l-8 8z" fill="#fff"/></g>` },
  versatile: { tier: 'silver', bg: ['#7d62ad', '#432f6d'], art: `
    <path d="M48 27c-14 0-24 9-24 21s9 21 21 21c5 0 6-3 5-6-2-5 1-8 6-8h7c6 0 9-4 9-9 0-11-10-19-24-19z" fill="${C}"/>
    <circle cx="35" cy="45" r="4" fill="#e2557c"/><circle cx="43" cy="36" r="4" fill="#f0a93b"/><circle cx="55" cy="36" r="4" fill="#4d9a6a"/><circle cx="63" cy="45" r="4" fill="#3d8fc4"/><circle cx="37" cy="57" r="3.5" fill="#7d62ad"/>` },
  'installs-100': { tier: 'silver', bg: ['#38598c', '#182b50'], art: `
    <path d="M48 27 24 47h6v21h36V47h6z" fill="${C}"/><path d="M48 27 24 47h48z" fill="#d77a4d"/><rect x="58" y="30" width="5" height="10" fill="#b65f36"/>
    <rect x="35" y="51" width="10" height="10" rx="1" fill="#ffc145"/><path d="M40 51v10M35 56h10" stroke="#b97a1e" stroke-width="1.3"/><path d="M52 68V54a5 5 0 0 1 10 0v14z" fill="#8a4c2b"/><circle cx="59.5" cy="60" r="1" fill="${G}"/>` },
  branches: { tier: 'gold', bg: ['#3f8a7a', '#174a42'], art: `
    <path d="M48 70V45M48 57l-11-9M48 54l11-10" stroke="#e2a868" stroke-width="4" stroke-linecap="round"/><path d="M39 71h18" stroke="#e2a868" stroke-width="3" stroke-linecap="round"/>
    <circle cx="48" cy="34" r="10" fill="#b9e6a0"/><circle cx="33" cy="43" r="8.5" fill="#8fd088"/><circle cx="63" cy="41" r="8.5" fill="#d8f0a8"/><circle cx="45" cy="32" r="2" fill="#fff"/><circle cx="31" cy="42" r="2" fill="${G}"/><circle cx="65" cy="40" r="2" fill="#f2845c"/>` },
  'installs-1000': { tier: 'gold', bg: ['#4a4a9a', '#191a4a'], art: `
    <path d="M63 24a9 9 0 1 0 8 13 8 8 0 0 1-8-13z" fill="${G}"/><circle cx="30" cy="31" r="1.3" fill="#fff"/><circle cx="41" cy="26" r="1" fill="#fff"/><circle cx="50" cy="33" r="1.3" fill="#fff"/>
    <path d="M22 68V51l8-7 8 7v17z" fill="#8086d0"/><path d="M58 68V50l8-7 8 7v18z" fill="#8086d0"/><path d="M34 70V49l14-11 14 11v21z" fill="${C}"/><path d="M48 38 31 51h34z" fill="#d77a4d"/>
    <g fill="#ffc145"><rect x="27" y="53" width="6" height="6"/><rect x="64" y="53" width="6" height="6"/><rect x="39" y="54" width="6" height="6"/><rect x="51" y="54" width="6" height="6"/><rect x="45" y="63" width="6" height="7"/></g>` },
  pioneer: { tier: 'gold', bg: ['#f2b25a', '#b5622a'], art: `
    <path d="M20 68 38 43l9 11 8-13 21 27z" fill="#56341f"/><path d="m38 43 6 8-5 3-4-3-4 2zM55 41l8 10-5 2-4-3-4 1z" fill="${C}"/>
    <path d="M55 42V22" stroke="${C}" stroke-width="2.5" stroke-linecap="round"/><path d="M55 22c6-3 9 3 16 0v12c-7 3-10-3-16 0z" fill="#e5523c"/>` },
  monthly: { tier: 'gold', bg: ['#b23a4e', '#651627'], art: `
    <path d="m48 25 6.5 13.5 14.5 2-10.5 10.3 2.5 14.700L48 58.5 35 65.500l2.5-14.700L27 40.500l14.5-2z" fill="${G}"/><path d="m48 25 6.5 13.500L48 48zM69 40.5 58.5 50.8 48 48zM61 65.5 48 58.500V48zM35 65.500l2.5-14.700L48 48zM27 40.500l14.5-2L48 48z" fill="#f3a93a"/>
    <path d="M26 54c1 8 6 14 13 17M70 54c-1 8-6 14-13 17" stroke="${C}" stroke-width="2.5" fill="none" stroke-linecap="round"/>` },
  helper: { tier: 'gold', bg: ['#2f7f8c', '#123f49'], art: `
    <path d="M58 41h6a6 6 0 0 1 6 6v8a6 6 0 0 1-6 6h-6" fill="none" stroke="${C}" stroke-width="4.5"/><path d="M31 37h28v29a4 4 0 0 1-4 4H35a4 4 0 0 1-4-4z" fill="#eba43a"/>
    <path d="M38 45v18M45 45v18M52 45v18" stroke="#b86f17" stroke-width="2.5" stroke-linecap="round"/><path d="M28 38c-2-6 4-9 7-7 2-6 10-6 12-2 4-4 11-1 10 4 5 0 6 6 2 7-2 1-3 0-4-1-1 4-6 4-7 0-2 3-6 3-7 0-3 4-11 4-13-1z" fill="#fff"/>` },
}
// One this app has no drawing for: a ribbon and a plain star.
const PLAIN = { tier: 'silver', bg: ['#6f7f8c', '#36434e'], art: `
    <path d="M38 52 32 73l9-4 5 7 4-19zM58 52l6 21-9-4-5 7-4-19z" fill="#c9d4dc"/><circle cx="48" cy="43" r="18" fill="${C}"/>
    <path d="m48 31 3.6 7.6 8.400 1-6.200 5.700 1.600 8.200L48 49.500l-7.400 4 1.600-8.200-6.200-5.700 8.400-1z" fill="${G}"/>` }
const WORDS = () => ({
  opening: [t`开张大吉`, t`第一个条目审核通过`],
  understood: [t`有人懂我`, t`第一次收到别人的评论`],
  responsive: [t`有求必应`, t`回复自己条目下的评论 30 条`],
  fresh: [t`常来常新`, t`一个条目更新过 5 次`],
  craft: [t`一门手艺`, t`同一种类发了 5 个`],
  versatile: [t`样样都会`, t`发过 3 个种类`],
  'installs-100': [t`百家灯火`, t`一个条目装过 100 次`],
  branches: [t`开枝散叶`, t`别人给你的卡做了 mod，或注明改编自你的条目`],
  'installs-1000': [t`万家灯火`, t`一个条目装过 1000 次`],
  pioneer: [t`开荒者`, t`开门第一个月里发布的`],
  monthly: [t`本月推荐`, t`站长推荐`],
  helper: [t`酒馆帮手`, t`帮忙审核和管理`],
})
const METAL = { bronze: ['#f0b98a', '#a8623a', '#6e3a1f'], silver: ['#ffffff', '#a9b4bf', '#66727e'], gold: ['#fff0b0', '#d9a02f', '#8a5a10'] }
const GREY = ['#d9d9d4', '#b4b4ae', '#8e8e88']

export const isBadge = code => typeof code === 'string' && !code.startsWith('level:')
const artOf = code => (Object.prototype.hasOwnProperty.call(ART, code) ? ART[code] : PLAIN)
/** An achievement's name and how it is got, in the interface's language; one not known here, as the backend says. */
export function badgeWords(code, one = null) {
  const words = WORDS()
  const [name, about] = Object.prototype.hasOwnProperty.call(words, code) ? words[code] : [one?.name || t`成就`, one?.about || '']
  return { name, about }
}

// Every drawing has gradients of its own name: two on a page with one name would share the first one's colours, and lose
// them when that one goes.
let drawn = 0
/** A badge as SVG text: nothing from outside goes into it, and no line breaks (they would count as words beside it). */
export function badgeSvg(code, { locked = false } = {}) {
  const { tier, bg, art } = artOf(code)
  const id = `ws-medal-${++drawn}`
  const [light, middle, dark] = locked ? GREY : METAL[tier]
  const petals = tier === 'gold' ? { n: 12, at: 37, r: 10 } : { n: 8, at: 34, r: 13 }
  const round = i => {
    const angle = (i * 2 * Math.PI) / petals.n - Math.PI / 2
    return `<circle cx="${(48 + petals.at * Math.cos(angle)).toFixed(2)}" cy="${(48 + petals.at * Math.sin(angle)).toFixed(2)}" r="${petals.r}"/>`
  }
  const rim = tier === 'bronze' ? `<circle cx="48" cy="48" r="43" fill="url(#${id}m)"/>` : `<g fill="url(#${id}m)">${Array.from({ length: petals.n }, (_, i) => round(i)).join('')}<circle cx="48" cy="48" r="39"/></g>`
  return `<svg viewBox="0 0 96 96" aria-hidden="true" focusable="false"><defs><linearGradient id="${id}m" x1="10" y1="4" x2="86" y2="92" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="${light}"/><stop offset=".5" stop-color="${middle}"/><stop offset="1" stop-color="${dark}"/></linearGradient><radialGradient id="${id}e" cx=".38" cy=".28" r=".85"><stop offset="0" stop-color="${bg[0]}"/><stop offset="1" stop-color="${bg[1]}"/></radialGradient></defs>${rim}<circle cx="48" cy="48" r="36.5" fill="${dark}"/><circle cx="48" cy="48" r="35" fill="url(#${id}e)"/><circle cx="48" cy="48" r="32.5" fill="none" stroke="${light}" stroke-opacity=".35" stroke-width="1"/><g transform="translate(48 48) scale(.92) translate(-48 -48)">${art.replace(/>\s+</g, '><').trim()}</g><path d="M19 38a31 31 0 0 1 35-21" stroke="#fff" stroke-opacity=".35" stroke-width="3" fill="none" stroke-linecap="round"/></svg>`
}

/**
 * With none chosen: the rarest, then the newest, six (the backend's rule, src/creator.js badges; here for a backend that
 * does not say them yet, and for 恢复默认). `achievements`: newest first.
 */
export function usualBadges(achievements) {
  const known = achievements.filter(one => Object.prototype.hasOwnProperty.call(ART, one.code))
  return TIERS.flatMap(tier => known.filter(one => ART[one.code].tier === tier)).slice(0, MAX_BADGES).map(one => one.code)
}
/** The badges to show of `who` (an author's page, or mine), in order: each still among their achievements. */
export function shownBadges(who) {
  const achievements = Array.isArray(who?.achievements) ? who.achievements : []
  const codes = Array.isArray(who?.badges) ? who.badges : usualBadges(achievements)
  return codes.filter(code => isBadge(code) && achievements.some(one => one.code === code)).slice(0, MAX_BADGES)
}

/** @typedef {{ itemOf?: (achievement: any) => { text: string, id: string | null } | null, openItem?: (id: string) => void }} BadgePlaces */
/**
 * @param el, toast, guard - the page's. Where an achievement names an item: `itemOf(achievement)` → { text, id } or null
 *   (workshop-community.js achievementItem; no id: named, not opened), `openItem(id)` shows it.
 */
export function initBadges({ el, toast, guard }) {
  /** One badge: a picture with a name for the ear (`quiet`: its name is written beside it). */
  const medal = (code, { locked = false, quiet = false, cls = '' } = {}) => el('span', {
    class: `ws-medal${locked ? ' locked' : ''}${cls ? ` ${cls}` : ''}`, html: badgeSvg(code, { locked }),
    ...(quiet ? { 'aria-hidden': 'true' } : { role: 'img', 'aria-label': badgeWords(code).name }),
  })
  const dayOf = one => (one.at ? String(one.at).slice(0, 10) : '')

  function show(box) {
    box.addEventListener('close', () => box.remove())
    document.body.append(box)
    box.showModal()
    return box
  }

  /**
   * One looked at closely: its name, how it is got, when, and the item it is about when that may be named.
   * @param one
   * @param {{ item?: { text: string, id: string | null } | null, openItem?: (id: string) => void }} [about]
   */
  function look(one, { item = null, openItem = () => {} } = {}) {
    const { name, about } = badgeWords(one.code, one)
    const box = el('dialog', { class: 'dialog ws-choice ws-medal-card', 'aria-label': name })
    box.append(...[
      medal(one.code, { quiet: true }),
      el('h2', { text: name }),
      about ? el('p', { text: about }) : null,
      item ? el('p', { class: 'ws-medal-item' }, [item.id
        ? el('button', { type: 'button', class: 'btn-link', text: t`「${item.text}」`, onclick: () => { box.close(); openItem(item.id) } })
        : el('span', { text: item.text })]) : null,
      dayOf(one) ? el('p', { class: 'muted small', text: t`${dayOf(one)} 获得` }) : null,
      el('div', { class: 'ws-actions' }, [el('button', { type: 'button', class: 'btn', text: t`关闭`, onclick: () => box.close() })]),
    ].filter(Boolean))
    show(box)
  }

  /**
   * The shelf: up to six in one row, each opening its card. Nothing when there are none to show.
   * @param who
   * @param {BadgePlaces} [places]
   */
  function shelf(who, { itemOf = () => null, openItem } = {}) {
    const codes = shownBadges(who)
    if (!codes.length) return null
    return el('ul', { class: 'ws-medals', 'aria-label': t`展示的成就` }, codes.map(code => {
      const one = who.achievements.find(entry => entry.code === code)
      const { name } = badgeWords(code, one)
      return el('li', {}, [el('button', { type: 'button', class: 'ws-medal-button', 'data-code': code, title: name, 'aria-label': name, onclick: () => look(one, { item: itemOf(one), openItem }) }, [medal(code, { quiet: true })])])
    }))
  }

  /**
   * Every achievement, one a line: its badge, name, item and date; a level only its words, as ever.
   * @param {any[]} achievements
   * @param {BadgePlaces} [places]
   */
  function list(achievements, { itemOf = () => null, openItem } = {}) {
    return el('ul', { class: 'ws-achievement-list' }, achievements.map(one => {
      const item = itemOf(one)
      if (!isBadge(one.code)) return el('li', { class: 'ws-achievement level' }, [el('strong', { text: one.name }), dayOf(one) ? el('span', { class: 'muted small', text: ` · ${dayOf(one)}` }) : null])
      const { name, about } = badgeWords(one.code, one)
      return el('li', { class: 'ws-achievement' }, [el('button', { type: 'button', class: 'ws-achievement-open', 'data-code': one.code, onclick: () => look(one, { item, openItem }) }, [
        medal(one.code, { quiet: true, cls: 'small' }),
        el('span', { class: 'ws-achievement-words' }, [el('strong', { text: name }), el('span', { class: 'muted small', text: [item?.text ? (item.id ? t`「${item.text}」` : item.text) : about, dayOf(one)].filter(Boolean).join(' · ') })]),
      ])])
    }))
  }

  /**
   * 编辑展示: which are on the page and in what order. The six places on top: one dragged (a mouse or a finger), moved by
   * the buttons under them or by the arrow keys, or taken off; under them every badge there is, those not got yet grey
   * with how to get them. Saved only with 保存: `save(codes)`, or save(null) for 恢复默认 left as it is.
   * @param data - mine: { achievements, badges, badgesPicked }.
   */
  function edit(data, save) {
    const got = new Map(data.achievements.filter(one => isBadge(one.code)).map(one => [one.code, one]))
    const nameOf = code => badgeWords(code, got.get(code)).name
    let order = shownBadges(data)
    let usual = data.badgesPicked !== true
    let chosen = null
    const places = el('ol', { class: 'ws-medal-places', 'aria-label': t`展示的成就` })
    const tools = el('div', { class: 'ws-medal-tools' })
    const pool = el('ul', { class: 'ws-medal-pool' })
    const state = el('p', { class: 'hint ws-medal-state' })
    const said = el('p', { class: 'ws-sr', role: 'status' })
    // `focus`: what has the focus after, the first of them there is (what had it is drawn anew, or can no longer be used).
    const change = (next, ...focus) => {
      order = next
      usual = false
      if (!order.includes(chosen)) chosen = null
      draw()
      focus.map(selector => box.querySelector(selector)).find(Boolean)?.focus({ preventScroll: true })
    }
    const placeOf = code => `.ws-medal-place[data-code="${CSS.escape(code)}"]`
    const move = (code, by, ...focus) => {
      const from = order.indexOf(code)
      const to = from + by
      if (from < 0 || to < 0 || to >= order.length) return
      const next = order.filter(one => one !== code)
      next.splice(to, 0, code)
      change(next, ...focus)
      said.textContent = t`「${nameOf(code)}」在第 ${to + 1} 个`
    }
    const takeOff = code => {
      const at = order.indexOf(code)
      const next = order.filter(one => one !== code)
      const after = next[Math.min(at, next.length - 1)]
      change(next, after ? placeOf(after) : `.ws-medal-pool [data-code="${CSS.escape(code)}"]`)
      said.textContent = t`取下了「${nameOf(code)}」`
    }

    // Dragged: the badge goes to the place under the pointer as it moves (its own node moved, nothing drawn anew until it is
    // let go: a finger's press ends with the node it began on); a press that does not move is a click.
    function drag(event, code) {
      if (event.button > 0) return
      const start = { x: event.clientX, y: event.clientY }
      const pointer = event.pointerId
      let moving = false
      const follow = moved => {
        if (moved.pointerId !== pointer) return
        if (!moving && Math.hypot(moved.clientX - start.x, moved.clientY - start.y) < 6) return
        moving = true
        moved.preventDefault()
        const nodes = [...places.querySelectorAll('.ws-medal-place')]
        const middle = nodes.map(node => { const r = node.getBoundingClientRect(); return r.left + r.width / 2 })
        let to = 0
        middle.forEach((x, i) => { if (Math.abs(moved.clientX - x) < Math.abs(moved.clientX - middle[to])) to = i })
        const row = places.querySelector(placeOf(code)).parentElement
        row.firstElementChild.classList.add('dragging')
        const from = order.indexOf(code)
        if (to === from) return
        order = order.filter(one => one !== code)
        order.splice(to, 0, code)
        const there = places.children[to]
        if (to > from) there.after(row)
        else there.before(row)
      }
      const end = ended => {
        if (ended.pointerId !== pointer) return
        removeEventListener('pointermove', follow, true)
        removeEventListener('pointerup', end, true)
        removeEventListener('pointercancel', end, true)
        if (!moving) return
        chosen = code
        change(order, placeOf(code))
        said.textContent = t`「${nameOf(code)}」在第 ${order.indexOf(code) + 1} 个`
      }
      addEventListener('pointermove', follow, true)
      addEventListener('pointerup', end, true)
      addEventListener('pointercancel', end, true)
    }

    function draw() {
      places.replaceChildren(...Array.from({ length: MAX_BADGES }, (_, i) => {
        const code = order[i]
        if (!code) return el('li', { class: 'ws-medal-empty', 'aria-hidden': 'true' })
        return el('li', {}, [el('button', {
          type: 'button', class: 'ws-medal-place', 'data-code': code, title: nameOf(code), 'aria-pressed': chosen === code ? 'true' : 'false', 'aria-label': t`第 ${i + 1} 个：${nameOf(code)}`,
          onclick: () => { chosen = code; draw(); box.querySelector(placeOf(code))?.focus({ preventScroll: true }) },
          onpointerdown: event => drag(event, code),
          onkeydown: event => {
            const by = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[event.key]
            if (!by && event.key !== 'Delete' && event.key !== 'Backspace') return
            event.preventDefault()
            if (by) move(code, by, placeOf(code))
            else takeOff(code)
          },
        }, [medal(code, { quiet: true })])])
      }))
      const at = order.indexOf(chosen)
      const tool = (cls, text, disabled, onclick) => el('button', { type: 'button', class: `btn small ${cls}`, text, disabled, onclick })
      tools.replaceChildren(...(at < 0
        ? [el('p', { class: 'hint', text: order.length ? t`直接拖动换顺序，或者点一枚再用按钮换。` : t`从下面挑要展示的。一枚都不放，主页上就不展示。` })]
        : [
          el('strong', { text: nameOf(chosen) }),
          tool('ws-medal-back', t`← 往前`, at === 0, () => move(chosen, -1, '.ws-medal-back:not(:disabled)', '.ws-medal-on')),
          tool('ws-medal-on', t`往后 →`, at === order.length - 1, () => move(chosen, 1, '.ws-medal-on:not(:disabled)', '.ws-medal-back')),
          tool('ghost ws-medal-off', t`取下`, false, () => takeOff(chosen)),
        ]))
      // What there is, the drawn ones first, then any got that this app does not know.
      const all = [...Object.keys(ART), ...[...got.keys()].filter(code => !Object.prototype.hasOwnProperty.call(ART, code))]
      pool.replaceChildren(...all.map(code => {
        const { name, about } = badgeWords(code, got.get(code))
        const locked = !got.has(code)
        const place = order.indexOf(code)
        const words = [medal(code, { quiet: true, locked }), el('strong', { text: name }), el('span', { class: 'muted small', text: about })]
        if (locked) return el('li', { class: 'ws-medal-locked', 'data-code': code }, [...words, el('span', { class: 'ws-sr', text: t`还没获得` })])
        return el('li', {}, [el('button', {
          type: 'button', class: 'ws-medal-pick', 'data-code': code, 'aria-pressed': place >= 0 ? 'true' : 'false',
          onclick: () => {
            if (place >= 0) return change(order.filter(one => one !== code), `.ws-medal-pool [data-code="${CSS.escape(code)}"]`)
            if (order.length >= MAX_BADGES) return toast(t`最多展示 ${MAX_BADGES} 枚：先取下一枚`)
            change([...order, code], `.ws-medal-pool [data-code="${CSS.escape(code)}"]`)
          },
        }, [...words, place >= 0 ? el('span', { class: 'ws-medal-number', 'aria-hidden': 'true', text: String(place + 1) }) : null])])
      }))
      state.textContent = usual ? t`现在是默认的：先金、再银、再铜，同样的新获得的在前。以后拿到新的会自动换上。` : order.length ? t`按你排的顺序展示，拿到新的不会自动加上。` : t`一枚都不展示。「全部成就」里仍然看得到。`
      back.disabled = usual
    }

    const back = el('button', { type: 'button', class: 'btn ghost ws-medal-usual', text: t`恢复默认`, onclick: () => { order = usualBadges([...got.values()]); usual = true; chosen = null; draw(); keep.focus() } })
    const keep = el('button', {
      type: 'button', class: 'btn primary ws-medal-save', text: t`保存`, onclick: guard(async () => {
        keep.disabled = true
        try {
          await save(usual ? null : order)
          box.close()
        } finally {
          keep.disabled = false
        }
      }),
    })
    const box = el('dialog', { class: 'dialog ws-choice ws-medal-edit', 'aria-label': t`编辑展示的成就` }, [
      // Opened on its title: no badge looks picked before one is.
      el('h2', { text: t`编辑展示的成就`, tabindex: '-1', autofocus: true }),
      el('p', { class: 'hint', text: t`最多 ${MAX_BADGES} 枚，放在你的作者主页上，谁都看得到。` }),
      places, tools, state, said,
      el('h3', { text: t`挑选（灰色的还没获得）` }),
      pool,
      el('div', { class: 'ws-actions ws-medal-actions' }, [back, el('button', { type: 'button', class: 'btn ghost', text: t`取消`, onclick: () => box.close() }), keep]),
    ])
    draw()
    show(box)
  }

  return { medal, shelf, list, look, edit }
}

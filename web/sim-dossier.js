// @ts-check
// 档案: one person told a piece at a time, on their page (sim-person.js): who they are, what others say of them, what
// they have been through, the 信物 they gave. A piece opens as their 好感 comes to it, and is marked until it is read.
// Here too: the shelf of presents, each with the 好感 it would really bring (web/shared/sim/dossier.js).
import { birthdayBy, canReceive, dossierOf, giftWorth, givenToday, likedBy, likesOf } from '/shared/sim/dossier.js'

/** A multiplier as it reads: 1.5, 2. */
const timesOf = n => String(Math.round(n * 100) / 100)
/** How much more a liked gift is, in words: 多一半, 翻一倍, or 乘 n. */
const moreBy = n => (n === 1.5 ? t`多一半` : n === 2 ? t`翻一倍` : t`乘 ${timesOf(n)}`)
import { bondTiersOf, moneyShown, nextBondTier } from '/shared/sim/effects.js'
import { SIM_STATS, bondLift, inCrew } from '/shared/sim/crew.js'
import { keepsakeOf } from '/shared/sim/gear.js'
import { bondCapOf, bondOf } from '/shared/sim/factions.js'
import { t } from '/i18n.js'

/** Presents to a page of the shelf. */
const A_PAGE = 8

/** The pieces read so far on this device, by card: { <who>: [keys] }. */
const readKey = card => `cica-sim-read:${card || 'card'}`
function readOf(card) {
  try { return JSON.parse(localStorage.getItem(readKey(card))) ?? {} } catch { return {} }
}
function markRead(card, who, key) {
  const all = readOf(card)
  if (all[who]?.includes(key)) return
  all[who] = [...(all[who] ?? []), key]
  try { localStorage.setItem(readKey(card), JSON.stringify(all)) } catch { /* a full or closed store: it stays marked */ }
}

/** The pieces of someone's 档案: { key, title, at, open, fresh, … }, in the order they are told. */
export function piecesOf(book, preview, who, card) {
  const file = dossierOf(book, who)
  if (!file) return []
  const bond = bondOf(preview, who) ?? 0
  const read = readOf(card)[who] ?? []
  const pieces = [
    ...(file.facts.length ? [{ key: 'facts', title: t`底细`, at: 0, facts: file.facts }] : []),
    ...(file.words.length ? [{ key: 'words', title: t`旁人眼里`, at: file.wordsAt, words: file.words }] : []),
    ...file.stories.map((story, i) => ({ key: `story-${i + 1}`, title: story.title, at: story.at, text: story.text, story: true })),
  ]
  // What was read stays open, whatever comes between them after.
  return pieces.map(piece => {
    const open = bond >= piece.at || read.includes(piece.key)
    return { ...piece, open, fresh: open && !read.includes(piece.key) }
  })
}
export const freshIn = (book, preview, who, card) => piecesOf(book, preview, who, card).some(piece => piece.fresh)

/** 好感 in numbers: how much, what it is called, how far to the next. */
export function bondLine({ el, book, preview, who, label }) {
  const bond = bondOf(preview, who) ?? 0
  const next = nextBondTier(bond, book)
  const full = bond < 100 && bond >= bondCapOf(preview, book, who)
  return el('p', { class: 'sim-bond-line' }, [
    el('span', { text: t`好感` }), el('b', { text: String(bond) }), el('span', { class: 'muted', text: '/100' }), el('em', { text: label }),
    el('small', { class: 'muted', text: full ? t`两家不对付，眼下涨不上去了` : next ? t`再 ${next.at - bond} 点到「${next.name || next.at}」` : t`已经到头了` }),
  ])
}

/** The board as it would be with someone of the house at that 好感. */
const staged = (preview, who, bond) => ({ ...preview, staff: { ...preview.staff, [who]: preview.staff?.[who] ?? { stats: {} } }, cast: { ...preview.cast, [who]: { ...preview.cast?.[who], bond } } })

/**
 * What their 好感 is good for, by where it comes: [{ at, text }]. Read off the rules and what the card wrote for them.
 * `full`: the card has a picture for the day it is full.
 */
export function bondGives(book, preview, who, { label, full = false }) {
  const tiers = bondTiersOf(book)
  const partner = (book.cast ?? []).find(one => one.name === who)
  const events = (book.events ?? []).filter(event => event.when?.bond?.[who] && !event.builtin)
  const keepsake = keepsakeOf(book, who)
  const ties = events.filter(event => event.when.flags?.length && event.options.some(option => option.win.some(effect => effect.id === 'next')))
  const tells = events.filter(event => !ties.includes(event))
  const out = []
  const add = (at, text) => { if (Number.isFinite(at) && text) out.push({ at, text }) }
  add(tiers[1]?.at, t`能约日子见面，生辰写上黄历`)
  add(tiers[1]?.at, partner ? '' : t`往后每到一档，来得更勤`)
  if (partner) for (const [i, key] of [[1, 'tier2Effect'], [2, 'tier3Effect'], [3, 'tier4Effect']]) add(partner[key] ? tiers[i]?.at : NaN, t`给店里多添一样加成`)
  add(Math.min(...tells.map(event => event.when.bond[who])), tells.length ? t`肯跟你说心里的事` : '')
  add(tiers[2]?.at, t`会自己来约你`)
  add(tiers[2]?.at, t`肯下苦功，能升星了`)
  // What the stage adds to what they can do (crew.js bondLift).
  for (const tier of tiers.slice(1)) {
    const best = Math.max(...SIM_STATS.map(id => bondLift(staged(preview, who, tier.at), book, who, id))), rest = Math.min(...SIM_STATS.map(id => bondLift(staged(preview, who, tier.at), book, who, id)))
    add(tier.at, rest ? t`拿手的本事共 +${best}，别的 +${rest}` : t`拿手的本事 +${best}`)
  }
  add(tiers[2]?.at, (book.recruits ?? []).some(one => one.name === who && one.canJoin) && !inCrew(preview, book, who) ? t`会想留下来做事` : '')
  add(50, inCrew(preview, book, who) ? t`考核的钱凑不齐时，拿自己的积蓄帮你垫` : '')
  add(Math.min(...ties.map(event => event.when.bond[who])), ties.length ? (keepsake ? t`解开心结，把信物交给你，人也升一星` : t`解开心结`) : '')
  for (const ending of (book.endings ?? []).filter(one => one.kind === 'bond' && one.who === who)) add(ending.when?.bond?.[who] ?? tiers.at(-1)?.at, t`能走到两个人的结局`)
  add(tiers.at(-1)?.at, full ? t`看到你们俩的那一幕` : '')
  add(tiers.at(-1)?.at, partner?.tier5Relic ? t`店里多一件能挂的招牌` : '')
  const file = dossierOf(book, who)
  for (const at of new Set([...(file?.words.length ? [file.wordsAt] : []), ...(file?.stories ?? []).map(story => story.at)])) add(at, t`档案解开一段`)
  const name = at => tiers.find(tier => tier.at === at)
  const steps = [...new Set(out.map(one => one.at))].sort((a, b) => a - b)
  return steps.map(at => ({ at, name: name(at) ? label(name(at)) : '', texts: [...new Set(out.filter(one => one.at === at).map(one => one.text))] }))
}

export function givesList({ el, gives, bond, shelf }) {
  if (!gives.length) return null
  return el('details', { class: 'sim-gives', ...(shelf.gives ? { open: '' } : {}), ontoggle: event => { shelf.gives = event.currentTarget.open } }, [
    el('summary', { text: t`好感有什么用` }),
    el('ul', {}, gives.map(step => el('li', { class: bond >= step.at ? 'past' : '' }, [el('b', { text: `${step.at}${step.name ? ` ${step.name}` : ''}` }), el('span', { text: step.texts.join(t`；`) })]))),
  ])
}

/** The 档案 itself. `state`: { piece } kept by the page between drawings; `keepsake`: the 信物 as the page shows it, or null. */
export function dossierView({ el, book, preview, who, card, state, keepsake, owned, faceOf, draw }) {
  const pieces = [...piecesOf(book, preview, who, card), ...(keepsake ? [{ key: 'keepsake', title: t`信物`, open: true, owned }] : [])]
  let now = pieces.find(piece => piece.key === state.piece && piece.open) ?? pieces.find(piece => piece.open)
  const pick = piece => { state.piece = piece.key; draw() }
  const slip = piece => el('button', {
    type: 'button', class: `sim-slip${piece === now ? ' on' : ''}${piece.open ? '' : ' shut'}`, disabled: !piece.open, 'aria-pressed': String(piece === now), onclick: () => pick(piece),
  }, [
    el('span', { text: piece.open || !piece.story ? piece.title : t`未解锁` }),
    piece.open ? piece.fresh && piece !== now ? el('i', { class: 'sim-fresh', 'aria-label': t`没读过` }) : null : el('small', { text: t`好感 ${piece.at}` }),
  ].filter(Boolean))
  const about = pieces.filter(piece => !piece.story && piece.key !== 'keepsake'), stories = pieces.filter(piece => piece.story), last = pieces.filter(piece => piece.key === 'keepsake')
  const group = (title, list) => (list.length ? [el('h5', { text: title }), ...list.map(slip)] : [])
  if (now?.fresh) markRead(card, who, now.key)
  const page = () => {
    if (now.key === 'keepsake') return [keepsake]
    if (now.facts) return [el('dl', { class: 'sim-facts' }, now.facts.flatMap(fact => [el('dt', { text: fact.name }), el('dd', { text: fact.text })]))]
    if (now.words) return now.words.map(one => el('figure', { class: 'sim-saying' }, [faceOf(one.by, 'sim-saying-face'), el('blockquote', {}, [el('p', { text: one.text }), el('figcaption', { text: one.by })])]))
    return now.text.split(/\n+/).filter(Boolean).map(text => el('p', { text }))
  }
  return el('div', { class: 'sim-file' }, [
    el('nav', { class: 'sim-slips', 'aria-label': t`档案` }, [...group(t`其人`, about), ...group(t`经历`, stories), ...group(t`珍重之物`, last)]),
    now ? el('article', { class: `sim-scroll${now.story ? ' tale' : ''}`, 'data-piece': now.key }, [el('h4', { text: now.title }), ...page()]) : null,
  ].filter(Boolean))
}

/** 送礼: what can be given them now, what each would bring, what it costs. → { nodes, more (the pages, for the heading) }; null: nothing to give, or not there. */
export function presentsFor({ el, book, preview, who, push, goodOf, goods = [], shelf, draw }) {
  if (!canReceive(preview, book, who) || (!book.gifts?.length && !goods.length)) return null
  const done = givenToday(preview, who)
  if ((bondOf(preview, who) ?? 0) >= 100) return { nodes: [el('p', { class: 'small muted', text: t`好感已经满了，不用送礼，多坐一会儿就好。` })] }
  const likes = likesOf(book, who)
  const tile = (item, title, cost, op, shut) => {
    const { liked, birthday, gain } = giftWorth(preview, book, who, item)
    return el('button', { type: 'button', class: `sim-present${liked ? ' liked' : ''}`, disabled: shut, title: item.note ?? '', onclick: () => push(op, 'qteGood') }, [
      goodOf(item.name),
      el('span', {}, [el('b', { text: title }), el('small', { text: cost })]),
      el('span', { class: 'sim-present-gain' }, [el('b', { text: t`好感 +${gain}` }), liked || birthday ? el('small', { text: [liked ? t`喜欢 ×${timesOf(likedBy(book))}` : '', birthday ? t`生辰 ×${timesOf(birthdayBy(book))}` : ''].filter(Boolean).join(' ') }) : null].filter(Boolean)),
    ])
  }
  const worth = item => giftWorth(preview, book, who, item)
  // What they like comes first, the dearest of it on top; so many to a page, and the page never changes its size.
  const all = [
    ...(book.gifts ?? []).map(item => ({ ...worth(item), cost: item.cost, node: () => tile(item, item.name, `${moneyShown(book, item.cost)} ${book.words?.money || t`金`}`, { op: 'gift', who, gift: item.id }, done || preview.funds < item.cost) })),
    ...goods.map(item => ({ ...worth(item), cost: 0, node: () => tile(item, `${'★'.repeat(item.star)}${item.name}`, t`库房 ${item.count ?? 1} 份`, { op: 'gift', who, itemId: item.itemId, star: item.star }, done) })),
  ].sort((a, b) => Number(b.liked) - Number(a.liked) || b.gain - a.gain || a.cost - b.cost)
  const pages = Math.max(1, Math.ceil(all.length / A_PAGE))
  shelf.page = Math.max(0, Math.min(pages - 1, shelf.page ?? 0))
  const turn = by => { const to = shelf.page + by; if (to >= 0 && to < pages) { shelf.page = to; draw() } }
  const arrow = (by, text, label) => el('button', { type: 'button', class: 'sim-page-turn', disabled: shelf.page + by < 0 || shelf.page + by >= pages, 'aria-label': label, text, onclick: () => turn(by) })
  let from = null
  return {
    nodes: [
      el('p', { class: 'small muted', text: [likes.length ? t`喜欢：${likes.join(t`、`)}。送对了，好感${moreBy(likedBy(book))}。` : '', book.gifts?.length ? done ? t`今天送过礼了，明天再来。` : t`礼物每人每天收一件，库房里的东西不限。` : ''].filter(Boolean).join('') }),
      el('div', {
        class: `sim-presents${pages > 1 ? ' paged' : ''}`,
        // A finger drawn across turns the page too.
        ontouchstart: event => { from = { x: event.touches[0].clientX, y: event.touches[0].clientY } },
        ontouchend: event => {
          const end = event.changedTouches[0], dx = from ? end.clientX - from.x : 0, dy = from ? end.clientY - from.y : 0
          from = null
          if (Math.abs(dx) > 48 && Math.abs(dx) > 2 * Math.abs(dy)) turn(dx < 0 ? 1 : -1)
        },
      }, all.slice(shelf.page * A_PAGE, (shelf.page + 1) * A_PAGE).map(one => one.node())),
    ],
    more: pages > 1 ? el('span', { class: 'sim-pages' }, [arrow(-1, '‹', t`上一页`), el('small', { 'aria-live': 'polite', text: `${shelf.page + 1}/${pages}` }), arrow(1, '›', t`下一页`)]) : null,
  }
}

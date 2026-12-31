// @ts-check
// 外出 on the 模拟经营 board (web/shared/sim/trek.js): a sheet that asks where, with whom and how much to eat, and then walks the
// road a stop at a time: what is there, two ways to go at it, what came of it. The whole walk is one operation, put in the
// queue when it is over; shut on the way, it is over there.
import { t } from '/i18n.js'
import { canWork, crewOf, statOf } from '/shared/sim/crew.js'
import { beastDef } from '/shared/sim/beasts.js'
import { wallNow } from '/shared/sim/bouts.js'
import { thingOf } from '/shared/sim/stuff.js'
import { TREK, WAYS, areasNow, areasOn, bossHere, carried, foodAt, salvesAt, trekDoor, walkRoad, wayChance, wentOut } from '/shared/sim/trek.js'
import { gradeName } from '/shared/sim/renown.js'

const WAY_WORDS = () => ({ gather: [t`采一把`, t`稳当，拿一样这儿的东西`], search: [t`四处探探`, t`成了有好东西，不成要撞上人`], fight: [t`迎上去`, t`赢了拿材料`], rest: [t`坐下歇脚`, t`去的人缓一口气`] })

/** The button that opens it, or null while there is nowhere to go or the day's going out is done. */
export function trekButton({ el }, sim, book, open) {
  if (!areasOn(book) || wentOut(sim)) return null
  const why = trekDoor(sim, book)
  if (why === 'none') return null
  const ap = book.words?.ap || t`行动点`
  return el('button', { type: 'button', class: 'sim-quick-btn', disabled: why === 'ap', title: why === 'ap' ? t`出门要 ${TREK.ap} ${ap}` : t`带几个人出去探路，花 ${TREK.ap} ${ap}`, text: t`出门`, onclick: open })
}

/** @param tools - { el, push, goodOf, faceOf, pictureFor, statLabel, sound }; `after()`: what is done once it is all over */
export function openTrek(tools, sim, book, seedBase, { theme, look, icon, after }) {
  const { el, push, goodOf, faceOf, pictureFor, statLabel, sound } = tools
  const apWord = book.words?.ap || t`行动点`
  const all = areasNow(sim, book)
  const onlyStroll = sim.ap < TREK.ap
  const state = { area: all.find(one => !one.why && (!onlyStroll || bossHere(sim, book, one.area.id)))?.area.id ?? '', crew: [], food: 0, salves: 0, picks: [], walking: false, stroll: onlyStroll, over: false }
  const areaOf = () => all.find(one => one.area.id === state.area)?.area
  const able = crewOf(sim, book).filter(person => canWork(sim, book, person.name))
  const most = () => Math.min(foodAt(sim, book), Math.max(0, areaOf().stops + 1 - carried(sim, book)))
  const enough = () => { state.food = Math.min(most(), areaOf().stops - 1); state.salves = Math.min(1, salvesAt(sim, book)) }
  enough()
  const plan = () => ({ area: state.area, crew: state.crew, food: state.food, salves: state.salves, picks: state.picks })
  const body = el('div', { class: 'sim-trek' })
  const nameOf = item => thingOf(book, item)?.name ?? item
  let sent = false
  /** The walk as it stands goes into the queue. */
  const settle = () => {
    if (sent || (!state.stroll && !state.picks.length)) return
    sent = true
    push({ op: 'trek', ...(state.stroll ? { area: state.area, crew: state.crew, stroll: true } : plan()) }, 'qtePerfect')
    after?.()
  }
  const banner = area => { const src = pictureFor(`去处·${area.name}`); return el('div', { class: 'sim-trek-view' }, [src ? el('img', { src, alt: '' }) : null, el('b', { text: area.name })].filter(Boolean)) } // i18n-ignore: a key of the card's pictures
  const stepper = (label, value, top, set) => el('div', { class: 'sim-trek-step' }, [
    el('span', { text: label }),
    el('button', { type: 'button', class: 'sim-mini-btn', disabled: value <= 0, 'aria-label': t`少带一份`, text: '−', onclick: () => { set(value - 1); draw() } }),
    el('b', { text: String(value) }),
    el('button', { type: 'button', class: 'sim-mini-btn', disabled: value >= top, 'aria-label': t`多带一份`, text: '+', onclick: () => { set(value + 1); draw() } }),
    el('small', { class: 'muted', text: t`最多 ${top}` }),
  ])

  function choosing() {
    const area = areaOf(), won = bossHere(sim, book, area.id), more = carried(sim, book)
    if (!won) state.stroll = false
    const seats = state.stroll ? 1 : TREK.most
    const fed = () => (state.stroll ? foodAt(sim, book) > 0 : state.food + more > 0)
    return [
      el('div', { class: 'sim-trek-places' }, all.map(({ area: one, why, deed }) => {
        const src = pictureFor(`去处·${one.name}`) // i18n-ignore: a key of the card's pictures
        return el('button', { type: 'button', class: `sim-trek-place${one.id === state.area ? ' on' : ''}`, disabled: Boolean(why) || (onlyStroll && !bossHere(sim, book, one.id)), 'aria-pressed': String(one.id === state.area), onclick: () => { state.area = one.id; enough(); draw() } }, [
          src ? el('img', { src, alt: '' }) : null, el('b', { text: one.name }),
          el('small', { text: why === 'deed' ? t`赎回「${deed.name}」以后能去` : why === 'grade' ? t`店升到「${gradeName(book, one.grade)}」以后能去` : one.note ?? '' }),
        ].filter(Boolean))
      })),
      won ? el('div', { class: 'sim-chip-wrap' }, [[false, t`探路`], [true, t`只是走走`]].map(([stroll, text]) => el('button', { type: 'button', class: `sim-mini-btn${state.stroll === stroll ? ' primary' : ''}`, disabled: onlyStroll && !stroll, 'aria-pressed': String(state.stroll === stroll), text, onclick: () => { state.stroll = stroll; if (stroll) state.crew = state.crew.slice(0, 1); draw() } }))) : null,
      el('p', { class: 'small muted', text: state.stroll ? t`挑一个人，花 1 ${apWord}和一份吃食，什么正事也不办。好感涨一截，今晚的故事里有你们两个的一段。` : t`采得到：${area.finds.map(one => nameOf(one.item)).join(t`、`)}。走 ${area.stops} 处，最里头${won ? t`有好东西` : t`有人把着`}。` }),
      el('div', { class: 'sim-mini-label', text: state.stroll ? t`和谁去` : t`带谁去（最多 ${TREK.most} 人，今天不在岗）` }),
      el('div', { class: 'sim-trek-crew' }, able.map(person => {
        const on = state.crew.includes(person.name)
        return el('button', { type: 'button', class: on ? 'on' : '', 'aria-pressed': String(on), disabled: !on && !state.stroll && state.crew.length >= seats, onclick: () => { state.crew = on ? state.crew.filter(name => name !== person.name) : state.stroll ? [person.name] : [...state.crew, person.name]; sound?.()?.play?.('tap'); draw() } }, [
          faceOf(person.name, 'sim-bout-face'), el('b', { text: person.name }), el('small', { text: `${statLabel(book, 'wits')} ${statOf(sim, book, person.name, 'wits')} · ${statLabel(book, 'arms')} ${statOf(sim, book, person.name, 'arms')}` }),
        ])
      })),
      state.stroll ? null : stepper(t`吃食（一处一份${more ? t`，牲口另驮 ${more} 份` : ''}）`, state.food, most(), n => { state.food = n }),
      !fed() ? el('p', { class: 'small sim-weak', text: t`库房里没有能带的吃食。先把熟了的收进来，再出门。` }) : null,
      state.stroll || !book.provisions.salve ? null : stepper(t`${nameOf(book.provisions.salve)}（吃了亏抵一回）`, state.salves, Math.min(6, salvesAt(sim, book)), n => { state.salves = n }),
      el('div', { class: 'row sim-report-foot' }, [
        el('button', { type: 'button', class: 'btn ghost', text: t`再想想`, onclick: () => dialog.close() }),
        el('button', {
          type: 'button', class: 'btn primary', disabled: !state.crew.length || !fed() || (onlyStroll && !state.stroll), text: t`出门（${apWord} ${state.stroll ? TREK.stroll : TREK.ap}）`,
          onclick: () => { if (state.stroll) { settle(); dialog.close() } else { state.walking = true; sound?.()?.play?.('qteGood'); draw() } },
        }),
      ]),
    ]
  }

  /** What came of a stop, in a line. */
  function told(step, i) {
    const got = step.got.map(one => `${nameOf(one.item)} ×${one.count}`).join(t`、`)
    const who = step.by || t`掌柜`
    const lines = {
      gather: () => t`采到${got}`,
      rest: () => t`歇了一会儿，大家缓过来一点`,
      prize: () => t`走到最里头，带走了${got}`,
      lair: () => t`最里头有人把着。摸清了路，回去贴告示`,
      fight: () => (step.ok ? t`${who}打退了${step.foe}，拿到${got}` : t`没打过${step.foe}${step.salved ? t`，用掉一份药` : step.hurt ? t`，${step.hurt}累着了` : ''}`),
      search: () => (step.ok ? (step.beast ? t`${who}发现草丛里有双眼睛：一只${beastDef(book, step.beast)?.name ?? ''}，远远地跟着你们` : step.tale !== undefined ? t`听来一件旧事，还拣到${got}` : t`${who}找着了好东西：${got}`) : step.found ? t`撞上了${step.foe}，${who}把人打退了，拿到${got}` : t`撞上了${step.foe}，吃了亏${step.salved ? t`，用掉一份药` : step.hurt ? t`，${step.hurt}累着了` : ''}`),
    }
    const good = step.ok !== false || step.found
    return el('li', { class: good ? 'ok' : 'bad' }, [
      el('i', { text: String(i + 1) }),
      el('span', {}, [el('b', { text: lines[step.way]() }), step.tale !== undefined ? el('small', { text: areaOf().tales[step.tale] }) : null].filter(Boolean)),
      ...step.got.map(one => goodOf(nameOf(one.item))),
    ])
  }

  function walking() {
    const area = areaOf(), road = walkRoad(sim, book, plan(), seedBase), { next } = road
    const ways = WAY_WORDS()
    if (!next) state.over = true
    const boss = road.end === 'lair' ? (book.bounties ?? []).find(one => one.area === area.id) : null
    const met = road.steps.find(step => step.beast)?.beast
    return [
      banner(area),
      el('div', { class: 'sim-trek-bag' }, [el('span', { text: t`第 ${Math.min(area.stops, road.steps.length + (next ? 1 : 0))}/${area.stops} 处` }), el('span', { text: t`吃食还有 ${road.food} 份` }), book.provisions.salve ? el('span', { text: t`药 ${road.salves} 份` }) : null].filter(Boolean)),
      el('ol', { class: 'sim-trek-log' }, road.steps.map(told)),
      next ? el('p', { class: 'sim-trek-sight', text: next.sight }) : null,
      next ? el('div', { class: 'sim-trek-ways' }, next.ways.map((way, i) => el('button', { type: 'button', disabled: !next.able[i], onclick: () => { state.picks = [...state.picks, i]; const last = walkRoad(sim, book, plan(), seedBase).steps.at(state.picks.length - 1); sound?.()?.play?.(last?.ok === false && !last.found ? 'qteFail' : last?.beast ? 'qtePerfect' : 'item'); draw() } }, [
        el('b', { text: ways[way][0] }), el('span', { text: ways[way][1] }),
        el('small', { text: [t`吃食 ${WAYS[way].food} 份`, way === 'search' || way === 'fight' ? t`${statLabel(book, way === 'search' ? 'wits' : 'arms')}，成 ${wayChance(sim, book, area.id, state.crew, way)}%` : ''].filter(Boolean).join(' · ') }),
      ]))) : el('p', { class: 'sim-trek-sight', text: road.end === 'home' ? t`吃食见了底，该回头了。` : boss && !wallNow(sim, book).some(up => up.bounty.id === boss.id) ? t`「${boss.title}」的告示会贴上墙，去「委托」里揭。` : met ? t`它跟到了店门口。去「伙计」页拿口吃的哄哄它，过了今天它就走了。` : t`天快黑了，回店。` }),
      el('div', { class: 'row sim-report-foot' }, [
        next ? el('button', { type: 'button', class: 'btn ghost', text: state.picks.length ? t`就走到这儿，回店` : t`不去了`, onclick: () => dialog.close() }) : el('button', { type: 'button', class: 'btn primary', text: t`回店`, onclick: () => dialog.close() }),
      ]),
    ]
  }

  function draw() {
    const top = body.scrollTop
    body.replaceChildren(...(state.walking ? walking() : choosing()).filter(Boolean))
    body.scrollTop = state.walking ? body.scrollHeight : top
  }
  const dialog = el('dialog', { class: `dialog sim-report-dialog sim-trek-dialog ${theme}`, 'data-look': look, 'aria-label': t`出门` }, [
    el('div', { class: 'sim-dialog-head' }, [el('h3', { text: t`出门` }), el('button', { type: 'button', class: 'btn ghost icon', 'aria-label': t`关闭`, html: icon, onclick: () => dialog.close() })]),
    body,
  ])
  dialog.addEventListener('close', () => { if (state.walking) settle(); dialog.remove() })
  document.body.append(dialog)
  dialog.showModal()
  draw()
}

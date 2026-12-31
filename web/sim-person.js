// @ts-check
// 人物页: one person of the venue on a page of their own. Their whole picture on the left; on the right what they are like
// and everything that can be done with them: points to place, what they carry (web/shared/sim/gear.js), where they work,
// talk, gifts, a day to meet; below, the pictures of theirs the player has come to see. '' is the keeper.
import { GEAR_SLOTS, bearerOf, gearById, keepsakeOf, ownsGear } from '/shared/sim/gear.js'
import { ART_EVERY, KEEPER_ARTS, KEEPER_TOP, artsOpen, keeperLook, keeperNeeds, keeperOf, POST_STAT, SIM_STATS, bareStat, bondLift, crewAt, dieOf, guardLeaves, hostMult, INTEL_AT, inCrew, makeBonus, mostOf, PEAK_STAR, personOf, statOf, STEEP, wornBy } from '/shared/sim/crew.js'
import { bondTierOf, bondTiersOf } from '/shared/sim/effects.js'
import { bondOf, factionOf } from '/shared/sim/factions.js'
import { MAX_RANK, canLearn, expToNext, grownOf, levelCapOf } from '/shared/sim/staff.js'
import { canMeet, dateWith } from '/shared/sim/calendar.js'
import { dossierOf } from '/shared/sim/dossier.js'
import { asMade } from '/shared/sim/forge.js'
import { TOP_STAR, peakNeeds, riseGives, riseOf } from '/shared/sim/rise.js'
import { bondGives, bondLine, dossierView, givesList, freshIn, presentsFor } from '/sim-dossier.js'
import { t } from '/i18n.js'

const SLOT_WORDS = () => ({ tool: t`家伙`, charm: t`饰物` })
const GRADE_WORDS = () => [t`粗`, t`好`, t`精`, t`绝`]

/** What a thing does, in a few words: 武艺 +3, 走运 2. */
export function gearText(item, book, statLabel) {
  const charm = { ease: t`省力`, quick: t`手快`, fine: t`细活`, greet: t`会招呼`, luck: t`走运`, ward: t`护身`, learn: t`长进`, dear: t`讨喜`, face: t`面子`, fresh: t`冰凉` }[item.effect]
  return [...SIM_STATS.filter(id => item.stats[id]).map(id => `${statLabel(book, id)} +${item.stats[id]}`), charm ? `${charm} ${['Ⅰ', 'Ⅱ', 'Ⅲ'][item.level - 1]}` : ''].filter(Boolean).join(' · ')
}
/** What an effect means, said out. */
export function charmNote(item) {
  const n = item.level - 1
  return {
    ease: () => t`在岗每 ${[4, 3, 2][n]} 天有一天不累`,
    quick: () => t`在的工坊、菜畦每 ${[4, 3, 2][n]} 天早一天出活`,
    fine: () => t`在的地方出高星多 ${[8, 15, 25][n]}%`,
    greet: () => t`在的营业处进账多 ${[8, 15, 25][n]}%`,
    luck: () => t`派去做事，骰子 +${n + 1}`,
    ward: () => t`受伤少歇 ${n + 1} 天`,
    learn: () => t`经验多 ${[25, 50, 100][n]}%`,
    dear: () => t`好感涨得多 ${[20, 40, 60][n]}%`,
    face: () => t`在岗每 ${[3, 2, 1][n]} 天，本家声望 +1`,
    fresh: () => t`在岗时，库房里的菜多放 ${n + 1} 天`,
  }[item.effect]?.() ?? ''
}
/** What a 信物 does while its owner is at work. */
export function powerNote(item) {
  return {
    crowd: () => t`在岗时，每天有三成机会多来一位客人`,
    shield: () => t`在岗时，找上门的麻烦先挡一次，七天一次`,
    watch: () => t`在岗时，找上门的麻烦再少两成`,
    safe: () => t`在岗时，店里谁受了伤都少歇两天`,
    heal: () => t`在岗时，休养最久的人每天多恢复一天`,
    mend: () => t`在岗时，每七天自动修好一处受损场地`,
    steady: () => t`在岗时，本家声望下跌减半`,
    temper: () => t`在岗时，各家声望下跌少四分之一`,
    reroll: () => t`派去做事失手了，能再来一次`,
    grace: () => t`在岗时，来客上菜、说话的好感多三成`,
    ears: () => t`在岗时，告示早三天知道，藏着的后续也听得见`,
    haul: () => t`在岗时，培育和加工的本钱少一成半`,
    spare: () => t`在岗时，每三天全店免劳累一天`,
    fame: () => t`在岗时，口碑每天多涨 1`,
    price: () => (item.tag ? t`在岗时，「${item.tag}」卖得贵两成` : t`在岗时，展售的东西卖得贵两成`),
    calm: () => t`在岗时，工钱没发齐也没人记恨`,
    tireless: () => t`在岗两天才累一次`,
    duty: () => t`在岗时，考核交的钱少一成`,
    forage: () => t`在岗时，每五天带回一份货`,
    swift: () => t`派去做事不费精力`,
    lore: () => t`在岗时，大家的经验多两成`,
  }[item.power]?.() ?? ''
}
export const gradeWord = item => GRADE_WORDS()[item.grade - 1]

/**
 * Opens it for `name`. `context()` → { book, preview } as the board shows them now, asked for again after every
 * operation. `tools`: what the board draws with: { push, looked, faceOf, goodOf, statLabel, postPicker, growth, gifts,
 * frame() → where the board is on the page, or null, portrait(name) → Promise of { node, release } (their whole picture, moving a little) or null, face(name) → an address, scene() → the venue's picture, momentCg, playCg, pictureFor, endingsSeen,
 * eventTitle, bondLabel, openCalendar, apWord, card (its id: what was read of the 档案 is kept by it) }. `view`: 'file' opens on the 档案.
 */
export function openPersonPage({ el, icon, name: opened, context, tools, view = 'day' }) {
  let name = opened
  const first = context()
  if (!first) return null
  const { theme, look } = tools.looked(first.book)
  let choosing = ''
  let seen = {}
  let figure = null
  let standing = null
  let who = name || t`掌柜`
  const file = { piece: '' }
  const shelf = { page: 0 }
  const dialog = el('dialog', { class: `dialog sim-report-dialog sim-person ${theme}`, 'data-look': look, 'aria-label': who })
  const stand = el('div', { class: `sim-person-stand${name ? '' : ' house'}`, style: `--scene:url("${String(tools.scene()).replace(/["\\\n]/g, '')}")` }, [name ? null : el('strong', { class: 'sim-plaque', text: tools.standing(first.preview, first.book) })].filter(Boolean))
  // The picture has a room of its own beside the faces, so neither is ever over the other.
  const room = el('div', { class: 'sim-person-figure' })
  stand.prepend(room)
  // On a phone the page is mostly words: a tap on the picture gives it the whole sheet, and another gives it back.
  const whole = el('button', { type: 'button', class: 'sim-stand-whole', 'aria-pressed': 'false', text: t`看全身`, onclick: () => showWhole(!dialog.classList.contains('whole')) })
  room.addEventListener('click', () => { if (whole.offsetParent) whole.click() })
  stand.append(whole)
  function showWhole(on) {
    const picture = room.querySelector('.sim-person-picture')
    const was = picture?.getBoundingClientRect()
    dialog.classList.toggle('whole', on)
    // Laid out at once, then moved there from where it was: only the picture moves, so nothing behind it is drawn again
    // at every step (a phone cannot keep up with the blurred scene, and shows a flat colour in its place).
    const now = picture?.getBoundingClientRect()
    if (was?.height && now?.height && picture.animate && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const scale = was.height / now.height
      const x = was.left + was.width / 2 - (now.left + now.width / 2), y = was.top - now.top
      picture.animate([{ transformOrigin: '50% 0', transform: `translate(-50%, 0) translate(${x}px, ${y}px) scale(${scale})` }, { transformOrigin: '50% 0', transform: 'translate(-50%, 0)' }], { duration: 300, easing: 'cubic-bezier(.2, .8, .2, 1)' })
    }
    whole.setAttribute('aria-pressed', String(on))
    whole.textContent = on ? t`收起` : t`看全身`
    body.inert = on
  }
  const body = el('div', { class: 'sim-person-body' })
  const push = op => { tools.push(op); draw() }

  const part = (title, nodes, more = null) => el('section', { class: 'sim-person-part' }, [el('h4', {}, [el('span', { text: title }), more].filter(Boolean)), ...nodes.filter(Boolean)])

  function stats(book, preview) {
    const record = name ? preview.staff?.[name] : null
    const points = name ? record?.points ?? 0 : keeperOf(preview).points
    const most = mostOf(preview, name), grown = grownOf(record)
    const rows = SIM_STATS.map(id => {
      const own = bareStat(preview, book, name, id), all = statOf(preview, book, name, id)
      const notes = statNotes(book, preview, id, all)
      return el('div', { class: `sim-grow${notes.used ? ' used' : ''}` }, [
        el('span', { text: tools.statLabel(book, id) }),
        el('i', { style: `--w:${Math.min(100, (own / most) * 100)}%; --g:${Math.min(100, (all / most) * 100)}%; --most:${(grown / most) * 100}%` }),
        el('b', {}, [String(all), all > own ? el('small', { text: `+${all - own}` }) : null].filter(Boolean)),
        points ? el('button', { type: 'button', class: 'sim-plus', disabled: own >= grown, 'aria-label': t`${tools.statLabel(book, id)}加 1 点`, text: '+', onclick: () => push({ op: 'raise', ...(name ? { who: name } : {}), stat: id, count: 1 }) }) : null,
        el('p', {}, notes.lines.map(([what, worth, on]) => el('span', { class: on ? 'on' : '' }, [`${what} `, el('b', { text: worth })]))),
      ].filter(Boolean))
    })
    const more = points ? el('span', { class: 'sim-points' }, [el('b', { text: t`还有 ${points} 点` }), name ? el('button', { type: 'button', class: 'sim-mini-btn', text: t`替我分`, title: t`按 TA 的长处分完`, onclick: () => push({ op: 'raise', who: name }) }) : null].filter(Boolean)) : null
    return part(t`本事`, [...rows, el('p', { class: 'small muted', text: t`每项自己最高练到 ${grown}，带上家伙最高 ${most}。过了 ${STEEP}，每一点涨得慢些。` })], more)
  }

  /** What a stat is worth as it stands: where it is used and how much it adds there, the place they are at marked. */
  function statNotes(book, preview, id, value) {
    const kinds = Object.keys(POST_STAT).filter(kind => POST_STAT[kind] === id)
    const at = name ? book.slots.find(def => preview.slots.some(slot => slot.id === def.id && crewAt(slot).includes(name)))?.kind : ''
    const places = kind => book.slots.filter(def => def.kind === kind).map(def => def.name).slice(0, 4).join(t`、`)
    const percent = share => `${share >= 0 ? '+' : '−'}${Math.abs(Math.round(share * 100))}%`
    const worth = {
      craft: () => [t`出好货`, percent(makeBonus(value))],
      grow: () => [t`收好货`, percent(makeBonus(value))],
      service: () => [t`进账`, percent(hostMult(value) - 1)],
      guard: () => [t`找上门的麻烦`, percent(guardLeaves(value) - 1)],
      intel: () => [t`打听到`, value >= INTEL_AT.options ? t`明天的事和选项` : value >= INTEL_AT.title ? t`明天有什么事` : t`明天来几位客人`],
      // 铁匠炉 (forge.js fineChance): each point past 10 a 2% better chance of a piece coming out +1.
      forge: () => [t`打出来就带 +1`, percent(Math.max(0, (value - 10) * 0.02))],
    }
    const roll = dieOf(value)
    return {
      used: kinds.includes(at),
      lines: [
        ...(name ? kinds.filter(kind => worth[kind] && places(kind)).map(kind => { const [what, much] = worth[kind](); return [t`${places(kind)}：${what}`, much, kind === at] }) : []),
        [name ? t`派去办事，骰子` : t`自己出面，骰子`, `${roll >= 0 ? '+' : '−'}${Math.abs(roll)}`, false],
        ...(name ? [[t`交情`, `+${bondLift(preview, book, name, id)}`, false]].filter(([, worth]) => worth !== '+0') : []),
        ...(book.ventures && name && (id === 'arms' || id === 'wits') ? [[t`夜里的事`, t`用得上`, false]] : []),
      ],
    }
  }

  /** 升星: what the next step takes and gives, and the button for it (rise.js). */
  /** 动手: what they are like in a fight beside the player (the card's 同伴): their 特性, and what they can do, their own first. */
  function fights(who) {
    const fighter = tools.fighterOf?.(who)
    if (!fighter) return null
    return part(t`身手`, [
      fighter.trait ? el('p', { class: 'sim-fighter trait' }, [el('b', { text: t`特性·${fighter.trait.name}` }), el('span', { text: fighter.trait.text }), fighter.trait.note ? el('small', { text: fighter.trait.note }) : null].filter(Boolean)) : null,
      ...fighter.skills.map(skill => el('p', { class: `sim-fighter${skill.special ? ' special' : ''}` }, [el('b', { text: skill.special ? t`绝技·${skill.name}` : skill.name }), el('span', { text: skill.text })])),
    ])
  }

  function rising(book, preview) {
    const record = preview.staff?.[name]
    const step = riseOf(preview, book, name)
    if (!record) return null
    const dust = book.words?.dust || t`星辉`
    const stars = el('span', { class: 'sim-stars', role: 'img', 'aria-label': t`${record.star} 星，突破 ${record.rank} 段` }, [el('b', { text: '★'.repeat(record.star) }), el('span', { text: '☆'.repeat(Math.max(0, PEAK_STAR - record.star)) }), record.star === TOP_STAR ? el('small', { text: t`突破 ${record.rank}/${MAX_RANK}` }) : null].filter(Boolean))
    if (!step) return part(t`升星`, [el('p', { class: 'small muted', text: t`五星，到顶了。只要 TA 在岗，全店进账 ×1.2，自己也不会累。` })], stars)
    const rise = () => { push({ op: 'ascend', who: name }); dialog.classList.remove('risen'); void dialog.offsetWidth; dialog.classList.add('risen') }
    const { stats, levels, points, extra } = riseGives(book, name, record)
    const all = SIM_STATS.every(id => stats[id] === 1)
    const gives = [all ? t`四项本事各 +1` : SIM_STATS.map(id => `${tools.statLabel(book, id)} +${stats[id]}`).join(' '), t`等级上限 +${levels}`, extra > 0 ? t`往后每级多给 ${extra} 点本事，补发 ${points} 点` : ''].filter(Boolean)
    const knot = record.star < TOP_STAR && keepsakeOf(book, name) && !ownsGear(preview, keepsakeOf(book, name).id)
    return part(t`升星`, [
      step.to === 'peak' ? null : el('div', { class: 'sim-rise' }, [
        tools.goodOf(dust),
        el('span', {}, [
          el('b', { text: step.to === 'star' ? t`升到 ${'★'.repeat(record.star + 1)}` : t`突破第 ${record.rank + 1} 段` }),
          el('small', { text: gives.join(t`，`) }),
          el('small', { class: step.have >= step.cost ? 'met' : '', text: t`${dust} ${step.have}/${step.cost}` }),
          el('small', { class: step.close ? 'met' : '', text: t`好感 ${bondOf(preview, name) ?? 0}/${step.closeAt}` }),
        ]),
        el('button', { type: 'button', class: 'sim-mini-btn primary', disabled: !step.able, text: step.to === 'star' ? t`升星` : t`突破`, onclick: rise }),
      ]),
      record.star === TOP_STAR ? peak(book, preview, record, step, rise) : null,
      step.to === 'peak' ? null : el('p', { class: 'small muted', text: `${t`${dust}很少见：拍卖会上有时有一份，季末大考过了给一份，个别奇遇里也能得着。`}${knot ? t`解开 TA 的心结，不用${dust}也能升一回。` : ''}` }),
    ], stars)
  }

  /** 五星: what it asks, each ticked as it is done, and what it would give. Shown from four stars on. */
  function peak(book, preview, record, step, rise) {
    const core = book.words?.core || t`星核`
    const lines = {
      rank: need => t`突破满 ${need.need} 段（${need.have}/${need.need}）`,
      bond: need => t`好感满 ${need.need}（${need.have}/${need.need}）`,
      knot: () => t`解开心结，拿到信物`,
      core: need => t`${core} ${need.have}/${need.need}`,
    }
    const { stats, levels, points, extra } = riseGives(book, name, { ...record, rank: MAX_RANK })
    return el('div', { class: 'sim-peak' }, [
      el('div', { class: 'sim-peak-head' }, [
        tools.goodOf(core),
        el('span', {}, [
          el('b', { text: t`升到 ${'★'.repeat(PEAK_STAR)}` }),
          el('small', { text: SIM_STATS.map(id => `${tools.statLabel(book, id)} +${stats[id]}`).join(' ') }),
          el('small', { text: [t`每项本事能练到 ${grownOf({ star: PEAK_STAR })}`, t`等级上限 +${levels}`, extra > 0 ? t`往后每级多给 ${extra} 点本事，补发 ${points} 点` : ''].filter(Boolean).join(' · ') }),
          el('small', { text: t`在岗不会累，全店进账 ×1.2` }),
        ]),
        step.to === 'peak' ? el('button', { type: 'button', class: 'sim-mini-btn primary', disabled: !step.able, text: t`升五星`, onclick: rise }) : null,
      ].filter(Boolean)),
      el('ul', {}, peakNeeds(preview, book, name).map(need => el('li', { class: need.done ? 'met' : '' }, [el('i', { 'aria-hidden': 'true', text: need.done ? '✓' : '·' }), el('span', { text: lines[need.id](need) })]))),
      el('p', { class: 'small muted', text: t`${core}极为稀少：后半年每场拍卖会上有一颗，价格很高；守住关键事件可得；进入后续阶段后，每次季末考核通过也会给一颗。` }),
    ])
  }

  /** 掌柜的样子: the looks the card draws for the player, one of them picked (crew.js keepers). */
  function looks(book, preview) {
    if (!book.keepers?.length) return null
    const now = keeperLook(preview, book)
    return part(t`样子`, [
      now ? null : el('p', { class: 'small muted', text: t`还没挑。挑好以后，盘面上和故事里都是这个样子，随时能换。` }),
      el('div', { class: 'sim-looks' }, book.keepers.map(look => el('button', { type: 'button', class: look === now ? 'on' : '', 'aria-pressed': String(look === now), onclick: () => { if (look !== now) { push({ op: 'look', id: look.id }); showStand() } } }, [tools.faceOf(look.who, 'sim-look-face'), el('span', { text: look.name })]))),
    ])
  }

  /** 掌柜的本事: one of four at every fifth level. */
  function arts(book, preview) {
    const keeper = keeperOf(preview)
    const open = artsOpen(preview)
    const ap = book.words?.ap || t`行动点`
    const words = { talk: [t`会说话`, t`自己出面办的事，四项本事都多算 2 点`], early: [t`起得早`, t`每天多 1 ${ap}`], eye: [t`好眼力`, t`每天能白看一件来路不明的东西`], thrift: [t`会过日子`, t`工钱少一成半`] }
    return part(t`掌柜的本事`, [
      el('p', { class: 'small muted', text: open ? t`能挑 ${open} 样，挑定就不改了。` : keeper.arts.length >= KEEPER_ARTS.length ? t`四样都会了。` : t`到 ${(keeper.arts.length + 1) * ART_EVERY} 级能挑一样。` }),
      el('div', { class: 'sim-arts' }, KEEPER_ARTS.map(art => el('button', { type: 'button', class: keeper.arts.includes(art) ? 'on' : '', disabled: !keeper.arts.includes(art) && !open, 'aria-pressed': String(keeper.arts.includes(art)), onclick: () => { if (!keeper.arts.includes(art)) push({ op: 'art', art }) } }, [el('b', { text: words[art][0] }), el('small', { text: words[art][1] })]))),
    ])
  }

  function gear(book, preview) {
    if (!book.gear?.length) return null
    const on = wornBy(preview, name)
    const places = GEAR_SLOTS.map(slot => {
      const item = asMade(preview, gearById(book, on[slot]))
      return el('button', { type: 'button', class: `sim-place${item ? ` grade-${item.grade}` : ' vacant'}`, 'aria-expanded': String(choosing === slot), onclick: () => { choosing = choosing === slot ? '' : slot; draw() } }, [
        item ? tools.goodOf(item.plain ?? item.name) : el('span', { class: 'sim-good fallback', 'aria-hidden': 'true', text: SLOT_WORDS()[slot].slice(0, 1) }),
        el('span', {}, [el('b', { text: item?.name ?? SLOT_WORDS()[slot] }), el('small', { text: item ? gearText(item, book, tools.statLabel) : t`空着，点开换上` })]),
      ])
    })
    let list = null
    if (choosing) {
      const things = preview.gear.own.map(id => asMade(preview, gearById(book, id))).filter(item => item?.slot === choosing).sort((a, b) => b.grade - a.grade)
      list = el('div', { class: 'sim-things' }, [
        on[choosing] ? el('button', { type: 'button', class: 'sim-mini-btn', text: t`取下来`, onclick: () => { push({ op: 'wear', who: name, slot: choosing }) } }) : null,
        ...things.filter(item => item.id !== on[choosing]).map(item => {
          const bearer = bearerOf(preview, item.id)
          const was = asMade(preview, gearById(book, on[choosing]))
          const change = SIM_STATS.map(id => /** @type {[string, number]} */ ([id, (item.stats[id] ?? 0) - (was?.stats[id] ?? 0)])).filter(([, n]) => n).map(([id, n]) => `${tools.statLabel(book, id)} ${n > 0 ? '+' : '−'}${Math.abs(n)}`).join(' ')
          return el('button', { type: 'button', class: `sim-thing grade-${item.grade}`, onclick: () => { const slot = choosing; choosing = ''; push({ op: 'wear', who: name, slot, gear: item.id }) } }, [
            tools.goodOf(item.plain ?? item.name),
            el('span', {}, [el('b', { text: item.name }), el('small', { text: [gradeWord(item), gearText(item, book, tools.statLabel), charmNote(item)].filter(Boolean).join(' · ') }), item.note ? el('small', { class: 'muted', text: item.note }) : null].filter(Boolean)),
            el('span', { class: 'sim-thing-more' }, [change ? el('b', { text: change }) : null, bearer !== null ? el('small', { text: t`${bearer || t`掌柜`}带着` }) : null].filter(Boolean)),
          ])
        }),
        things.length ? null : el('p', { class: 'muted small', text: t`还没有${SLOT_WORDS()[choosing]}。铺子里、云游商人那儿有卖，有的事也会带来。` }),
      ].filter(Boolean))
    }
    return part(t`身上`, [el('div', { class: 'sim-places' }, places), list, keepsake(book, preview)])
  }

  const ownsKeepsake = (book, preview) => Boolean(name && keepsakeOf(book, name) && ownsGear(preview, keepsakeOf(book, name).id))

  /** Everyone with a 档案, down the side of the picture: a face to turn to them. */
  function drawRoster(book, preview) {
    const people = name ? (book.dossiers ?? []).map(one => one.who) : []
    const before = stand.querySelector('.sim-roster')
    stand.classList.toggle('railed', people.length > 1)
    if (people.length < 2) return before?.remove()
    const top = before?.scrollTop ?? 0, left = before?.scrollLeft ?? 0
    const roster = el('nav', { class: 'sim-roster', 'aria-label': t`换一个人看` }, people.map(one => el('button', { type: 'button', class: one === name ? 'on' : '', title: one, 'aria-label': one, 'aria-current': String(one === name), onclick: () => turnTo(one) }, [tools.faceOf(one, 'sim-roster-face'), freshIn(book, preview, one, tools.card) ? el('i', { class: 'sim-fresh', 'aria-hidden': 'true' }) : null].filter(Boolean))))
    if (before) before.replaceWith(roster)
    else stand.append(roster)
    Object.assign(roster, { scrollTop: top, scrollLeft: left })
    if (!before) roster.querySelector('.on')?.scrollIntoView({ block: 'center', inline: 'center' })
  }

  function turnTo(next) {
    if (next === name) return
    name = who = next
    choosing = ''
    shelf.page = 0
    file.piece = ''
    dialog.setAttribute('aria-label', who)
    body.scrollTop = 0
    draw()
    showStand()
  }

  /** 信物: theirs alone. Given, what it does; not yet, what is still wanting (and no name for it). */
  function keepsake(book, preview) {
    const item = name ? keepsakeOf(book, name) : null
    if (!item) return null
    if (ownsGear(preview, item.id)) {
      return el('div', { class: 'sim-keepsake' }, [tools.goodOf(item.name), el('span', {}, [
        el('b', { text: item.name }), el('small', { text: `${t`信物`} · ${gearText(item, book, tools.statLabel)}` }), el('small', { text: powerNote(item) }), item.note ? el('small', { class: 'muted', text: item.note }) : null,
      ].filter(Boolean))])
    }
    // What the event that brings it asks for, in the player's words.
    const giving = (book.events ?? []).filter(event => event.options.some(option => [...option.win, ...(option.lose ?? [])].some(effect => effect.id === 'gear' && effect.gear === item.id)))
    const leads = (book.events ?? []).find(event => event.when?.bond?.[name] && event.options.some(option => option.win.some(effect => effect.id === 'next' && giving.some(one => one.id === effect.event)))) ?? giving.find(event => event.when?.bond?.[name])
    const at = leads?.when.bond[name] ?? 0
    const told = (leads?.when.flags ?? []).every(flag => (preview.flags ?? []).includes(flag))
    const wants = [!told ? t`先听 TA 说说心里那件事` : '', (bondOf(preview, name) ?? 0) < at ? t`好感到「${tools.bondLabel(bondTierOf(at, book))}」` : ''].filter(Boolean)
    return el('div', { class: 'sim-keepsake wanting' }, [el('span', { class: 'sim-good fallback', 'aria-hidden': 'true', text: t`信` }), el('span', {}, [el('b', { text: t`信物` }), el('small', { text: wants.length ? t`还差：${wants.join(t`、`)}` : t`快了，等那一天到来` })])])
  }

  /** The pictures of theirs: the bond come full, the endings with them, what happened with them at the venue. */
  function pictures(book, preview) { // the story as it stands, not what is queued: a gift may still be taken back
    if (!name) return []
    const tiles = []
    const tile = (cg, title, shown) => {
      if (!cg) return
      const still = cg.still || (cg.video ? '' : cg.urls[0])
      tiles.push(shown
        ? el('button', { type: 'button', class: 'sim-moment', title, 'aria-label': t`再看一遍：${title}`, onclick: () => tools.playCg(cg, { title, line: cg.note, pan: true }) }, [still ? el('img', { src: still, alt: '', loading: 'lazy' }) : el('video', { src: `${cg.video}#t=0.1`, muted: true, preload: 'metadata', playsinline: true }), el('small', { text: title })])
        : el('span', { class: 'sim-moment shut' }, [el('small', { text: t`还没到` })]))
    }
    const full = bondTierOf(bondOf(preview, name) ?? 0, book).tier >= 5 || seen[`bond:${name}`]
    tile(tools.momentCg('bond', name), t`满好感`, full)
    for (const ending of (book.endings ?? []).filter(one => one.who === name)) tile(tools.momentCg('ending', ending.name), seen[ending.id] ? ending.name : t`两个人的结局`, Boolean(seen[ending.id]))
    const events = (book.events ?? []).filter(event => event.who === name)
    const met = events.filter(event => preview.eventLog?.[event.id])
    return [
      tiles.length ? part(t`留影回廊`, [el('div', { class: 'sim-person-cgs' }, tiles)]) : null,
      events.length ? part(t`与你走过的日子`, [met.length ? el('div', { class: 'sim-person-events' }, met.map(event => {
        const src = tools.pictureFor(`事件·${event.title}`) || tools.pictureFor(`event·${event.title}`) // i18n-ignore: names of a card's pictures
        return el('figure', {}, [src ? el('img', { src, alt: '', loading: 'lazy' }) : el('span', { class: 'sim-good fallback', 'aria-hidden': 'true', text: '事' }), el('figcaption', { text: tools.eventTitle(event) })]) // i18n-ignore: a mark in place of a picture
      })) : el('p', { class: 'small muted', text: t`还是空的。日子还长，慢慢来。` })], el('small', { class: 'sim-part-count', text: `${met.length}/${events.length}` })) : null,
    ]
  }

  function draw() {
    const ctx = context()
    if (!ctx) return dialog.close()
    const { book, preview } = ctx
    const working = name && inCrew(preview, book, name)
    const person = name ? personOf(book, name) : null
    const record = preview.staff?.[name]
    const st = preview.cast?.[name]
    const bond = name ? bondOf(preview, name) ?? 0 : 0
    const tier = bondTierOf(bond, book)
    const top = body.scrollTop
    const cap = record ? levelCapOf(record, book) : 0
    const full = record && record.level >= cap
    const held = name ? dateWith(preview, name) : null
    const keeper = name ? null : keeperOf(preview)
    const shownView = name && dossierOf(book, name) ? view : 'day'
    const presents = name ? presentsFor({ el, book, preview, who: name, push, goodOf: tools.goodOf, goods: working ? preview.stock : [], shelf, draw }) : null
    body.replaceChildren(...[
      el('header', { class: 'sim-person-head' }, [
        el('h3', {}, [who, record ? el('span', { class: 'sim-draw-stars', text: '★'.repeat(record.star) }) : null].filter(Boolean)),
        el('p', { class: 'small muted', text: [person?.role || person?.specialty, name ? factionOf(book, name)?.name : '', working ? tools.state(name, preview, book) : name ? t`不在店里做事` : ''].filter(Boolean).join(' · ') }),
        person?.note ? el('p', { class: 'small', text: person.note }) : null,
        name && dossierOf(book, name) ? el('div', { class: 'sim-views', role: 'tablist' }, [['day', t`日常`], ['file', t`档案`]].map(([id, text]) => el('button', { type: 'button', role: 'tab', 'aria-selected': String(shownView === id), onclick: () => { view = id; body.scrollTop = 0; draw() } }, [text, id === 'file' && shownView !== 'file' && freshIn(book, preview, name, tools.card) ? el('i', { class: 'sim-fresh', 'aria-label': t`没读过` }) : null].filter(Boolean)))) : null,
      ].filter(Boolean)),
      name ? el('div', { class: 'sim-bond-block' }, [
        bondLine({ el, book, preview, who: name, label: tools.bondLabel(tier) }),
        el('div', { class: 'sim-thread', role: 'img', 'aria-label': t`好感 ${bond}：${tools.bondLabel(tier)}`, style: `--w:${Math.min(100, bond)}%` }, bondTiersOf(book).map(step => el('span', { class: bond >= step.at ? 'past' : '', style: `left:${step.at}%`, text: tools.bondLabel(step) }))),
        givesList({ el, gives: bondGives(book, preview, name, { label: tools.bondLabel, full: Boolean(tools.momentCg('bond', name)) }), bond, shelf }),
      ].filter(Boolean)) : null,
      ...(shownView === 'file' ? [dossierView({ el, book, preview, who: name, card: tools.card, state: file, keepsake: keepsake(book, preview), owned: ownsKeepsake(book, preview), faceOf: tools.faceOf, draw })] : [
      record ? el('div', { class: 'sim-exp-row small muted' }, [
        el('span', { text: `${t`${record.level} 级 / 上限 ${cap}`}${record.rank ? ` · +${record.rank}/${MAX_RANK}` : ''}` }),
        el('span', { class: 'sim-bond-bar sim-exp-bar' }, [el('i', { style: `width:${full ? 100 : Math.round((record.exp / expToNext(record.level, book)) * 100)}%` })]),
        el('span', { text: full ? (record.rank < MAX_RANK ? t`突破后再长` : t`已到顶`) : `${record.exp}/${expToNext(record.level, book)}` }),
      ]) : null,
      keeper ? el('div', { class: 'sim-exp-row small muted' }, [
        el('span', { text: t`${keeper.level} 级 / 上限 ${KEEPER_TOP}` }),
        el('span', { class: 'sim-bond-bar sim-exp-bar' }, [el('i', { style: `width:${keeper.level >= KEEPER_TOP ? 100 : Math.round((keeper.exp / keeperNeeds(keeper.level, book)) * 100)}%` })]),
        el('span', { text: keeper.level >= KEEPER_TOP ? t`已到顶` : `${keeper.exp}/${keeperNeeds(keeper.level, book)}` }),
      ]) : null,
      keeper ? el('p', { class: 'small muted', text: t`需要你亲自去办的事看这几项。推进天数、做决定、过考核都会涨经验。` }) : null,
      working || !name ? stats(book, preview) : null,
      keeper ? looks(book, preview) : null,
      keeper ? arts(book, preview) : null,
      working || !name ? gear(book, preview) : null,
      ...(name && tools.beasts ? tools.beasts(name, preview, book) : []),
      working ? rising(book, preview) : null,
      name ? fights(name) : null,
      working ? part(t`安排`, [
        ...tools.growth(person, record, book, push, canLearn(record)),
        el('div', { class: 'sim-chip-wrap' }, [tools.postPicker(person, preview, book, push), ...tools.deeds(person, preview, book, push)]),
      ]) : null,
      presents ? part(t`送礼`, presents.nodes, presents.more) : null,
      name && book && (held || canMeet(preview, book, name)) ? el('div', { class: 'sim-chip-wrap' }, [el('button', { type: 'button', class: 'sim-mini-btn', text: held && held.by !== 'them' ? t`约在第 ${held.day} 天` : t`约个日子`, onclick: () => { dialog.close(); tools.openCalendar() } })]) : null,
      ...pictures(book, ctx.base ?? preview),
      ]),
    ].filter(Boolean))
    drawRoster(book, preview)
    body.scrollTop = top
    if (st) dialog.classList.toggle('glad', Boolean(st.inspired))
  }

  /** Within the board's window where that is room enough (a phone has it as a sheet, style.css). */
  function fit() {
    const board = tools.frame?.()
    // In the middle of the board both ways, a little in from its edges, and no wider than the picture and the
    // words want: a board taller than the page had it hung from the top; a narrow one was filled edge to edge.
    const pad = 24
    const from = Math.max(8, (board?.top ?? 0) + pad)
    const room = Math.min(innerHeight - 8, (board?.bottom ?? 0) - pad) - from
    const framed = Boolean(board) && room >= 420 && innerWidth > 720
    dialog.classList.toggle('framed', framed)
    if (!framed) return
    const tall = Math.min(780, room)
    const wide = Math.min(1140, board.width - pad * 2, tall * 1.55)
    for (const [key, value] of Object.entries({ top: from + (room - tall) / 2, tall, wide, left: board.left + (board.width - wide) / 2 })) dialog.style.setProperty(`--${key}`, `${Math.round(value)}px`)
  }

  /** Their picture on the left; asked for again when the keeper's look is changed. */
  function showStand() {
    const mine = {}
    standing = mine
    Promise.resolve(tools.portrait(name)).then(found => {
      // Closed, or another asked for, before it was ready: given back at once.
      if (!dialog.isConnected || standing !== mine) return found?.release()
      figure?.release()
      figure = found
      stand.querySelector('.sim-person-picture')?.remove()
      const shown = found ? '' : tools.face(name)
      const node = found?.node ?? (shown ? el('img', { src: shown, alt: '' }) : null)
      stand.classList.toggle('house', !node)
      if (!node) return
      node.classList.add('sim-person-picture')
      if (!found) node.classList.add('head')
      room.append(node)
    }, () => {})
  }

  dialog.append(stand, body, el('button', { type: 'button', class: 'btn ghost icon sim-person-close', 'aria-label': t`关闭`, html: icon, onclick: () => dialog.close() }))
  dialog.addEventListener('close', () => {
    removeEventListener('resize', fit)
    figure?.release()
    dialog.remove()
  })
  draw()
  document.body.append(dialog)
  dialog.showModal()
  fit()
  addEventListener('resize', fit)
  showStand()
  Promise.resolve(tools.endingsSeen?.() ?? {}).then(result => {
    seen = result ?? {}
    if (dialog.isConnected) draw()
  }, () => {})
  return dialog
}

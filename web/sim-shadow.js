// @ts-check
// 暗账: the page of the venue's books that is not shown to anyone (web/shared/sim/shadow.js works it all out). An eye at
// the top that opens as talk grows, who is out on the road or held, the loads to be carried, the places to be broken
// into with who goes and how likely it is, and whoever wants a bed and no questions. Also the words for all of it.
import { HAULS, HEAT_AT, HELD, HUSH, JOBS_A_SEASON, LODGER_HEAT, MOST_CREW, MOST_RUNS, MOST_SCOUTS, ableTonight, comingFor, coolingOf, heatOf, hushCost, jobPay, jobTerms, jobWait, jobsThisSeason, lodgerNow, lodgerOffer, lodgerPay, mayHush, pleaders, ransomOf, repPoints, runTerms, shadowOf } from '/shared/sim/shadow.js'
import { moneyShown } from '/shared/sim/effects.js'
import { factionById, repOf, repTierOf } from '/shared/sim/factions.js'
import { statOf } from '/shared/sim/crew.js'
import { t } from '/i18n.js'

export const shadowName = book => book?.ventures?.name || t`暗账`
export const heatName = book => book?.ventures?.heat || t`风声`
const COMING = () => ({ search: t`官府要来搜店`, raid: t`有人要趁夜上门`, seize: t`官府要来拿人` })
export const comingWord = what => COMING()[what] ?? ''
const whenWord = days => (days <= 0 ? t`今天` : days === 1 ? t`明天` : days === 2 ? t`后天` : t`${days} 天后`)

/** What people are saying, by how loud it is. */
function heatWord(heat) {
  return heat >= HEAT_AT.seize ? t`拿人的文书，已经写好了` : heat >= HEAT_AT.raid ? t`夜里有人盯着这扇门` : heat >= HEAT_AT.search ? t`官府迟早要来搜店` : heat >= HEAT_AT.ask ? t`有人在打听你` : heat ? t`没有人留意` : t`一点声响都没有`
}

/** An eye that opens as 风声 grows: shut at nothing, wide at a hundred. */
export function eyeSvg(heat) {
  const open = Math.max(0.04, Math.min(1, heat / 92))
  const up = (20 - 36 * open).toFixed(1), down = (20 + 27 * open).toFixed(1)
  const lid = `M4 20Q32 ${up} 60 20Q32 ${down} 4 20Z`
  const lashes = open < 0.3 ? '<path class="sim-eye-lash" d="M14 24l-3 5M24 26.500l-1.500 5.500M40 26.500l1.500 5.500M50 24l3 5"/>' : ''
  return `<svg viewBox="0 0 64 40" aria-hidden="true"><clipPath id="sim-eye-${Math.round(heat)}"><path d="${lid}"/></clipPath><path class="sim-eye-white" d="${lid}"/><g clip-path="url(#sim-eye-${Math.round(heat)})"><circle class="sim-eye-iris" cx="32" cy="19" r="10"/><ellipse class="sim-eye-slit" cx="32" cy="19" rx="${(1.4 + 2.6 * open).toFixed(1)}" ry="8"/></g><path class="sim-eye-lid" d="${lid}"/>${lashes}</svg>`
}

/** The sides a load or a job moves: 镇天司 −5, and where that takes them if it is a step down. */
function repNodes(el, item, kind, preview, book) {
  return item.rep.map(one => {
    const side = factionById(book, one.faction)
    if (!side) return null
    const by = repPoints(one, kind), now = repOf(preview, book, side.id)
    const was = repTierOf(now, book), then = repTierOf(now + by, book)
    return el('span', { class: by < 0 ? `foe${then.rank < was.rank ? ' step' : ''}` : 'friend', text: `${side.name} ${by > 0 ? '+' : '−'}${Math.abs(by)}${then.rank !== was.rank ? t`，到「${then.name}」` : ''}` })
  }).filter(Boolean)
}

/**
 * The page. `tools`: what the board draws with: { push(op, sound), faceOf, goodOf, pictureFor, statLabel, redraw(), picked }
 * (`picked`: whom the player has chosen for each thing, kept by the board between drawings).
 */
export function shadowPage({ el, book, preview, moneyBase, seedBase, tools }) {
  const { push, faceOf, goodOf, pictureFor, statLabel, picked, redraw } = tools
  const { ventures } = book
  const shadow = shadowOf(preview)
  const heat = heatOf(preview)
  const money = book.words?.money || t`金币`
  const apWord = book.words?.ap || t`行动点`
  const cash = amount => `${moneyShown(book, amount)} ${money}`
  const able = ableTonight(preview, book).filter(name => !shadow.tonight?.crew.includes(name))
  const label = text => el('div', { class: 'sim-mini-label', text })
  // One thing is open at a time: its terms are read on its line, the rest once it is picked up.
  const opened = key => picked.open === key
  const toggle = key => () => { picked.open = opened(key) ? '' : key; tools.tap?.(); redraw() }
  const out = []

  // ─── 风声 ───
  const cooling = coolingOf(preview, book).reduce((sum, one) => sum + one.by, 0)
  const lodger = lodgerNow(preview, book)
  const coming = comingFor(preview)
  const cost = hushCost(moneyBase)
  const daily = (lodger ? LODGER_HEAT : 0) - Math.max(0, cooling)
  out.push(el('section', { class: 'sim-heat' }, [
    el('span', { class: 'sim-eye', html: eyeSvg(heat) }),
    el('div', { class: 'sim-heat-words' }, [
      el('strong', {}, [`${heatName(book)} `, el('b', { text: String(heat) })]),
      el('span', { text: heatWord(heat) }),
      el('small', { text: !heat && daily <= 0 ? t`做了见不得光的买卖，它就会涨。` : daily <= 0 ? t`每天自己落 ${-daily}` : t`每天还在涨 ${daily}` }),
    ]),
    el('div', { class: 'sim-heat-track', role: 'img', 'aria-label': `${heatName(book)} ${heat}/100` }, [
      el('i', { style: `width:${heat}%` }),
      ...[['ask', t`打听`], ['search', t`搜店`], ['raid', t`夜袭`], ['seize', t`拿人`]].map(([id, text]) => el('span', { class: heat >= HEAT_AT[id] ? 'past' : '', style: `left:${HEAT_AT[id]}%`, text })),
    ]),
    coming ? el('p', { class: 'sim-heat-coming', text: t`${whenWord(coming.day - preview.day)}，${comingWord(coming.what)}。在那之前把${heatName(book)}压下去，就不会来了。` }) : null,
    heat ? el('button', {
      type: 'button', class: 'sim-mini-btn', disabled: !mayHush(preview) || preview.ap < 1 || preview.funds < cost,
      text: mayHush(preview) ? t`四处打点：${heatName(book)} −${HUSH.heat}（${apWord} 1、${cash(cost)}）` : t`刚打点过，${HUSH.days - (preview.day - shadow.hushed)} 天后再去`,
      onclick: () => push({ op: 'hush' }, 'qteGood'),
    }) : null,
  ].filter(Boolean)))

  // ─── 不在店里的人 ───
  if (shadow.runs.length || shadow.held.length || shadow.tonight) {
    out.push(label(t`不在灯下的人`))
    for (const run of shadow.runs) {
      const load = ventures.goods.find(item => item.id === run.id)
      out.push(el('div', { class: 'sim-away' }, [faceOf(run.who, 'sim-guest-face'), el('span', {}, [el('b', { text: run.who }), el('small', { text: t`押着${load?.name ?? ''}在路上，${whenWord(run.day - preview.day)}回来` })]), el('em', { text: `+${moneyShown(book, run.pay)}` })]))
    }
    if (shadow.tonight) {
      const { rescue, id, crew } = shadow.tonight
      out.push(el('div', { class: 'sim-away tonight' }, [el('span', { class: 'sim-faces' }, crew.map(name => faceOf(name, 'sim-dot'))), el('span', {}, [el('b', { text: rescue ? t`今夜去接${rescue}` : t`今夜去「${ventures.jobs.find(job => job.id === id)?.name ?? ''}」` }), el('small', { text: t`${crew.join(t`、`)} · 打烊后见分晓` })]), el('button', { type: 'button', class: 'sim-mini-btn ghost', text: t`不去了`, onclick: () => push({ op: 'unplan' }, 'tap') })]))
    }
    for (const one of shadow.held) {
      const price = ransomOf(preview, one.who, moneyBase)
      const sides = pleaders(preview, book)
      const key = `rescue:${one.who}`
      const days = HELD.days - (preview.day - one.day)
      out.push(el('div', { class: 'sim-away held' }, [
        el('span', { class: 'sim-barred' }, [faceOf(one.who, 'sim-guest-face')]),
        el('span', {}, [el('b', { text: one.who }), el('small', { text: t`被扣着。再有 ${days} 天没人管，TA 就得自己想办法了，心也凉了。` })]),
        el('div', { class: 'sim-chip-wrap' }, [
          el('button', { type: 'button', class: 'sim-mini-btn primary', disabled: preview.funds < price, text: t`赎回来（${cash(price)}，一天比一天贵）`, onclick: () => push({ op: 'ransom', who: one.who }, 'item') }),
          ...sides.slice(0, 4).map(side => el('button', { type: 'button', class: 'sim-mini-btn', disabled: preview.ap < 1, text: t`托${side.name}说句话（声望 −${HELD.rep}）`, onclick: () => push({ op: 'plead', who: one.who, side: side.id }, 'qteGood') })),
        ]),
        shadow.tonight ? null : opened(key) ? crewPicker(key, { rescue: one.who }, crew => push({ op: 'rescue', who: one.who, crew }, 'qteGood'), t`今夜去接人`) : el('div', { class: 'sim-chip-wrap' }, [el('button', { type: 'button', class: 'sim-mini-btn', text: t`夜里去把人接出来…`, onclick: toggle(key) })]),
      ].filter(Boolean)))
    }
  }

  // ─── 夹带 ───
  if (ventures.goods.length) {
    const full = shadow.runs.length >= MOST_RUNS
    out.push(label(full ? t`夹带：路上已经有 ${MOST_RUNS} 单，等人回来再说` : t`夹带：花本钱备货，派一个人押着走几天（${apWord} 1，同时最多 ${MOST_RUNS} 单）`))
    for (const load of ventures.goods) {
      const key = `run:${load.id}`
      const people = [...able].sort((a, b) => runTerms(preview, book, load.id, a, moneyBase).risk - runTerms(preview, book, load.id, b, moneyBase).risk)
      if (!people.includes(picked[key])) picked[key] = people[0] ?? ''
      const who = picked[key]
      const terms = runTerms(preview, book, load.id, who, moneyBase)
      const select = el('select', { class: 'sim-event-select', 'aria-label': t`谁押着走`, onchange: e => { picked[key] = e.target.value; redraw() } }, people.map(name => el('option', { value: name, text: t`${name}（被截 ${runTerms(preview, book, load.id, name, moneyBase).risk}%）` })))
      select.value = who
      const open = opened(key)
      out.push(el('div', { class: `sim-load${open ? ' open' : ''}` }, [
        el('button', { type: 'button', class: 'sim-load-head', 'aria-expanded': String(open), onclick: toggle(key) }, [
          goodOf(load.name),
          el('span', { class: 'sim-load-words' }, [
            el('b', { text: load.name }),
            el('span', { class: 'sim-terms' }, [
              el('span', {}, [t`本钱`, el('b', { text: String(moneyShown(book, terms.cost)) })]),
              el('span', { class: 'gold' }, [t`到手`, el('b', { text: String(moneyShown(book, terms.pay)) })]),
              el('span', {}, [t`来回`, el('b', { text: t`${terms.days} 天` })]),
              el('span', {}, [heatName(book), el('b', { text: `+${terms.heat}` })]),
            ]),
          ]),
        ]),
        ...(open ? [
          load.note ? el('small', { class: 'sim-told', text: load.note }) : null,
          el('div', { class: 'sim-takes' }, repNodes(el, load, 'runs', preview, book)),
          terms.glut >= 2 ? el('small', { class: 'foe', text: t`这条路走得太勤，价钱压低了。歇七天就好。` }) : null,
          el('div', { class: 'sim-chip-wrap' }, people.length ? [
            select,
            el('button', { type: 'button', class: 'sim-mini-btn primary', disabled: full || preview.ap < 1 || preview.funds < terms.cost, text: t`上路`, onclick: () => { delete picked[key]; picked.open = ''; push({ op: 'run', id: load.id, who }, 'qteGood') } }),
          ] : [el('span', { class: 'small muted', text: t`没有能派的人（都累了或在歇着）` })]),
        ] : []).filter(Boolean),
      ]))
    }
  }

  // ─── 动手 ───
  if (ventures.jobs.length) {
    const left = JOBS_A_SEASON - jobsThisSeason(preview, book)
    out.push(label(shadow.tonight ? t`动手：今夜的事已经定了` : left > 0 ? t`动手：当夜见分晓，这一季还能去 ${left} 处` : t`动手：这一季去过 ${JOBS_A_SEASON} 处了，等风头过去`))
    for (const job of ventures.jobs) {
      const key = `job:${job.id}`
      const wait = jobWait(preview, job.id)
      const scouted = shadow.scouted[job.id] ?? 0
      const picture = pictureFor(`暗账·${job.name}`) // i18n-ignore: a name of a card's pictures
      const loot = [t`约 ${cash(jobPay(preview, job, moneyBase))}`, { store: job.item ? t`一批${job.item}` : '', debt: book.debt && preview.debt ? t`欠债少一成` : '', arms: book.gear?.length ? t`两件好家伙` : '', coin: '' }[job.take]].filter(Boolean).join(t`、`)
      const open = opened(key)
      const closed = wait || left <= 0 || Boolean(shadow.tonight)
      out.push(el('div', { class: `sim-job${picture ? ' drawn' : ''}${open ? ' open' : ''}${closed ? ' closed' : ''}` }, [
        el('button', { type: 'button', class: 'sim-job-head', 'aria-expanded': String(open), onclick: toggle(key) }, [
          picture ? el('img', { class: 'sim-job-picture', src: picture, alt: '', loading: 'lazy' }) : null,
          el('span', { class: 'sim-job-words' }, [
            el('b', { text: job.name }),
            el('span', { class: 'sim-terms' }, [
              el('span', { class: 'gold' }, [t`到手`, el('b', { text: loot })]),
              el('span', {}, [heatName(book), el('b', { text: `+${HAULS[job.take].heat}` })]),
            ]),
          ]),
        ].filter(Boolean)),
        ...(open ? [
          job.note ? el('small', { class: 'sim-told', text: job.note }) : null,
          el('div', { class: 'sim-takes' }, repNodes(el, job, 'jobs', preview, book)),
          scouted ? el('ul', { class: 'sim-intel' }, job.intel.slice(0, scouted).map(line => el('li', { text: line }))) : null,
          wait ? el('small', { class: 'sim-told', text: t`刚去过，${wait} 天内不能再去。` }) : null,
          closed ? null : el('small', { class: 'sim-told', text: t`这里看${job.stats.map(id => statLabel(book, id)).join(t`和`)}，各取去的人里最高的。` }),
          closed ? null : crewPicker(key, job, crew => push({ op: 'job', id: job.id, crew }, 'qteGood'), t`今夜动手`, scouted < MOST_SCOUTS ? el('button', {
            type: 'button', class: 'sim-mini-btn', disabled: preview.ap < 1 || shadow.scoutDay === preview.day, title: t`一天看一次，最多 ${MOST_SCOUTS} 次`,
            text: shadow.scoutDay === preview.day ? t`今天看过了` : t`先去探路（${apWord} 1，成算 +8%）`, onclick: () => push({ op: 'scout', id: job.id }, 'tap'),
          }) : null),
        ] : []).filter(Boolean),
      ]))
    }
  }

  // ─── 借住 ───
  const offer = lodger ? null : lodgerOffer(preview, book, seedBase)
  if (lodger || offer) {
    const one = lodger ?? offer
    const pay = lodgerPay(preview, moneyBase)
    out.push(label(t`借住：不留名字的客人`), el('div', { class: 'sim-load open lodger' }, [el('div', { class: 'sim-load-head' }, [
      el('span', { class: 'sim-good fallback', 'aria-hidden': 'true', text: '？' }), // i18n-ignore: a mark in place of a picture
      el('div', { class: 'sim-load-words' }, [
        el('b', { text: one.name }),
        one.note ? el('small', { text: one.note }) : null,
        el('div', { class: 'sim-terms' }, [el('span', { class: 'gold' }, [t`一晚`, el('b', { text: String(moneyShown(book, pay)) })]), el('span', {}, [heatName(book), el('b', { text: t`每天 +${LODGER_HEAT}` })])]),
      ].filter(Boolean))]),
      el('div', { class: 'sim-chip-wrap' }, [lodger
        ? el('button', { type: 'button', class: 'sim-mini-btn ghost', text: t`请 TA 另找住处`, onclick: () => push({ op: 'unlodge' }, 'tap') })
        : el('button', { type: 'button', class: 'sim-mini-btn primary', text: t`不问，给间房`, onclick: () => push({ op: 'lodge', id: one.id }, 'qteGood') })]),
    ]))
  }
  return out

  /** Who goes: faces to pick from, at most MOST_CREW; how likely it is with them; the button that settles it. */
  function crewPicker(key, job, go, word, before = null) {
    const people = [...able].sort((a, b) => jobTerms(preview, book, job, [b]).value - jobTerms(preview, book, job, [a]).value)
    const chosen = (picked[key] ?? []).filter(name => people.includes(name))
    const terms = jobTerms(preview, book, job, chosen)
    return el('div', { class: 'sim-crewing' }, [
      el('div', { class: 'sim-pick' }, people.slice(0, 12).map(name => el('button', {
        type: 'button', 'aria-pressed': String(chosen.includes(name)), title: terms.stats.map(id => `${statLabel(book, id)} ${statOf(preview, book, name, id)}`).join(' · '),
        disabled: !chosen.includes(name) && chosen.length >= MOST_CREW,
        onclick: () => { picked[key] = chosen.includes(name) ? chosen.filter(one => one !== name) : [...chosen, name]; redraw() },
      }, [faceOf(name, 'sim-dot'), el('span', { text: name }), el('small', { text: terms.stats.map(id => statOf(preview, book, name, id)).join('/') })]))),
      el('div', { class: 'sim-chip-wrap' }, [
        before,
        el('button', { type: 'button', class: 'sim-mini-btn primary', disabled: !chosen.length || preview.ap < 1, text: chosen.length ? t`${word} · 成算 ${terms.chance}%` : t`点上面的人，最多 ${MOST_CREW} 个`, onclick: () => { delete picked[key]; picked.open = ''; go(chosen) } }),
        chosen.length > 1 ? el('small', { class: 'muted', text: t`${heatName(book)}共 +${terms.heat}` }) : null,
      ].filter(Boolean)),
    ])
  }
}

/** What the night and the road came to, as the lines of the closing sheet: [{ good, text }]. */
export function shadowReport(report, book) {
  const money = book.words?.money || t`金币`
  const cash = amount => `${moneyShown(book, amount)} ${money}`
  return (report?.shadow ?? []).map(item => {
    const more = [...(item.rep ?? []).map(side => `${side.name} ${side.amount > 0 ? '+' : ''}${side.amount}`), ...(item.bonds ?? []).map(one => `${one.who} ♥ ${one.amount > 0 ? '+' : ''}${one.amount}`)].join(t`、`)
    const tail = more ? `（${more}）` : '' // i18n-ignore: brackets
    const hurt = item.hurt ? t`，${item.hurt.who}受了伤，歇 ${item.hurt.days} 天` : ''
    if (item.kind === 'run') return item.ok ? { good: true, text: t`${item.who}押着${item.name}回来了：+${cash(item.money)}${tail}` } : { good: false, text: item.held ? t`${item.name}在路上被截了，${item.who}被扣下${tail}` : t`${item.name}在路上被截了，${item.who}脱身回来${tail}` }
    if (item.kind === 'job') {
      const got = [item.money ? cash(item.money) : '', item.item ? `${item.item.name} ×${item.item.count}` : '', item.debt ? t`${book.debt?.name ?? ''} −${cash(item.debt)}` : '', ...(item.gear ?? []).map(one => `「${one}」`)].filter(Boolean).join(t`、`) // i18n-ignore: brackets
      return item.tier === 'fail' ? { good: false, text: t`「${item.name}」失手了，${item.held}没能回来${tail}` } : { good: item.tier === 'win', text: item.tier === 'win' ? t`「${item.name}」得手：${got}${tail}` : t`「${item.name}」只得手一半：${got}${hurt}${tail}` }
    }
    if (item.kind === 'rescue') return item.tier === 'fail' ? { good: false, text: t`没能把${item.who}接出来${hurt}` } : { good: true, text: t`把${item.who}接回来了${hurt}` }
    if (item.kind === 'off') return { good: false, text: t`夜里的事没去成，人凑不齐` }
    if (item.kind === 'lodger') return { good: true, text: t`${item.name}的房钱：+${cash(item.money)}` }
    if (item.kind === 'back') return { good: false, text: t`${item.who}自己想办法回来了，心凉了半截` }
    if (item.kind === 'left') return { good: false, text: t`${item.who}脱了身，没有再回来` }
    if (item.kind === 'due') return { good: false, text: t`${heatName(book)}太大了：第 ${item.day} 天，${comingWord(item.what)}` }
    if (item.kind === 'calm') return { good: true, text: t`要上门的人没有来，${heatName(book)}过去了` }
    return null
  }).filter(Boolean)
}

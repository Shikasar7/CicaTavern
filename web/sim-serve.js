// 上客: the day's guests across the counter, shown the moment the day is closed, while the story of it is still being
// written. The page reckons the closing itself with the rules the server has (shared/sim/patrons.js), so what it shows is
// what will be; when the server's comes it is held against it, and the server's stands. What only the server knows (what
// a choice came to, a night's work, an auction) lies sealed at the foot till then. Afterwards the same card is the day's
// 结算单. web/sim-board.js opens it and tells it when the story has come.
import { t } from '/i18n.js'
import { moneyShown } from '/shared/sim/effects.js'
import { daySum, showPlan, unlike } from '/shared/sim/serve.js'

const calm = () => Boolean(globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
/** How many lines of it stand at once. */
const KEPT = 7

/**
 * @param job - () → what is being written now, as web/sim-wait.js has it, or null.
 * @param extras - (report) → the rest of the 结算单 (wages, what went up, tomorrow), nodes.
 * @param onStop, onStory, onClose - the writing stopped; the story asked for; the card put away.
 */
export function createServe({ el, icon, sound, job, extras, onStop, onStory, onClose }) {
  let now = null

  /** Shows a closing. `waits`: the story is being written; else it is one gone by, seen again. `sealed`: [{ id, text }]. */
  function open({ report, book, theme, look, waits = false, sealed = [], skip = false, day = report.day, chat = '' }) {
    shut()
    const money = book.words?.money || t`金币`
    const kindName = id => book.patrons?.kinds.find(kind => kind.id === id)?.name ?? ''
    const total = el('div', { class: 'sim-report-total-num', text: '0' })
    const said = el('div', { class: 'sim-report-sub', text: t`今天的进账` })
    const heads = el('span', { class: 'sim-serve-heads' })
    const line = el('ol', { class: 'sim-serve-line', 'aria-hidden': 'true' })
    const tools = el('div', { class: 'sim-serve-tools' })
    const show = el('div', { class: 'sim-serve-show' }, [line, tools])
    const sum = el('div', { class: 'sim-serve-sum', hidden: true })
    const seals = el('div', { class: 'sim-serve-seals' })
    const wait = el('div', { class: 'sim-serve-wait', role: 'status' })
    const foot = el('div', { class: 'row sim-report-foot' })
    const dialog = el('dialog', { class: `dialog sim-report-dialog sim-serve ${theme}`, 'data-look': look, 'aria-label': t`第 ${day} 日打烊` }, [
      el('div', { class: 'sim-dialog-head' }, [el('h3', { text: t`第 ${day} 日 · 掌灯上客` }), heads, el('button', { type: 'button', class: 'btn ghost icon', 'aria-label': t`关闭`, html: icon, onclick: () => dialog.close() })]),
      el('div', { class: 'sim-report-hero' }, [said, total]),
      show, sum, seals, el('div', { class: 'sim-serve-bar' }, [wait, foot]),
    ])
    dialog.tabIndex = -1
    const me = now = { dialog, day, chat, report, book, waits, came: !waits, sealed, timer: 0, clock: 0, left: false }
    const say = n => { total.textContent = `+${moneyShown(book, n)} ${money}` }

    // ─── One after another ─────────────────────────────────────────────────
    const { list, length, came } = showPlan(report)
    let next = 0, spent = 0, rate = 1, was = performance.now(), run = 0, served = 0, pops = 0
    const pop = () => { if (!calm()) total.animate?.([{ transform: 'scale(1.08)' }, { transform: 'none' }], { duration: 220 }) }
    function put(step) {
      const { tick, out } = step
      const cls = out ? 'out' : tick.missed ? 'missed' : `${tick.big ? 'big' : ''}${tick.stale ? ' stale' : ''}`
      const row = el('li', { class: cls }, out ? [el('b', { text: out }), el('em', { text: t`售罄` })] : tick.missed ? [el('span', { text: kindName(tick.kind) }), el('b', { text: t`没吃上，喝碗茶走了` })] : [
        el('span', { text: tick.big ? t`大主顾` : tick.also ? t`又添一样` : kindName(tick.kind) }),
        el('b', { text: `${tick.item}${tick.count ? ` ×${tick.count}` : ''}` }),
        el('i', { text: '★'.repeat(tick.star) }),
        el('em', { text: `+${moneyShown(book, tick.sale + tick.tip)}` }),
      ])
      line.append(row)
      while (line.childNodes.length > KEPT) line.firstChild.remove()
      if (tick && !tick.also && !tick.big) served += 1
      heads.textContent = t`${Math.min(served, came)} / ${came} 位`
      say(step.sum)
      if (out || (tick && tick.missed)) { if (out) sound?.play?.('tap') } else {
        pop()
        // So many an instant is a rattle: at the quick pace only every third is heard.
        if (tick.big) sound?.play?.('qtePerfect')
        else if (pops++ % (rate > 1 || list.length > 40 ? 3 : 1) === 0) sound?.play?.('item', 0.9 + Math.min(0.5, pops / Math.max(20, list.length) * 0.6))
      }
    }
    function step(at) {
      if (now !== me) return
      spent += Math.min(120, at - was) * rate
      was = at
      while (next < list.length && list[next].at <= spent) put(list[next++])
      if (next >= list.length && spent >= length) return settle()
      run = requestAnimationFrame(step)
    }
    /** The last guest has gone: the day in a few lines. */
    function settle() {
      cancelAnimationFrame(run)
      if (now !== me || me.left) return
      me.left = true
      show.remove()
      heads.remove()
      dialog.querySelector('h3').textContent = t`第 ${day} 日 · 打烊结算单`
      tell(me.report)
      if (!skip) sound?.play?.('win')
    }
    me.settle = settle

    function tell(of) {
      const { came: heads, served: fed, missed, turned, left, lost, sold, best } = daySum(of)
      const cell = (name, value, cls = '') => el('div', { class: cls }, [el('b', { text: String(value) }), el('small', { text: name })])
      say(of.earned)
      sum.hidden = false
      sum.replaceChildren(
        el('div', { class: 'sim-serve-cells' }, [cell(t`来了`, t`${heads} 位`), cell(t`吃上了`, t`${fed} 位`), cell(t`没吃上`, t`${missed} 位`, missed ? 'short' : ''), cell(t`卖出`, t`${sold} 份`)]),
        el('div', { class: 'sim-serve-words' }, [
          of.streak >= (book.patrons?.streak?.from ?? 99) ? el('p', { class: 'sim-serve-record', text: book.patrons.streak.more === 0.1 ? t`连庄第 ${of.streak} 天：明天多来一成客人` : t`连庄第 ${of.streak} 天：明天多来 ${Math.round(book.patrons.streak.more * 100)}% 的客人` }) : null,
          of.feast ? el('p', { class: 'sim-serve-record', text: of.feast.came === 'all' ? t`「${of.feast.name}」大成！` : of.feast.came === 'most' ? t`「${of.feast.name}」办成了` : t`「${of.feast.name}」没办起来，来年再说` }) : null,
          of.pledged ? el('p', { class: 'sim-serve-record', text: t`「${of.pledged.name}」成了！` }) : null,
          ...(of.records ?? []).map(id => el('p', { class: 'sim-serve-record', text: ({ earned: t`破纪录：一天挣得最多的一回`, patrons: t`破纪录：一天来人最多的一回`, piece: t`破纪录：一份卖得最贵的一回` })[id] ?? '' })),
          best ? el('p', { text: t`最值钱的一单：${best.big ? t`大主顾` : kindName(best.kind)}要的${'★'.repeat(best.star)}${best.item}${best.count ? ` ×${best.count}` : ''}，${moneyShown(book, best.sale + best.tip)} ${money}` }) : null,
          missed && lost ? el('p', { class: 'short', text: t`没吃上的少挣约 ${moneyShown(book, lost)} ${money}` }) : null,
          left ? el('p', { class: 'short', text: t`想来 ${heads + left + turned} 位，货只够招呼 ${heads} 位，${left} 位见没货，走了` }) : null,
          turned ? el('p', { class: 'short', text: t`还有 ${turned} 位没座位，没进来` }) : null,
          of.soldOut?.length ? el('p', { text: t`卖断了：${of.soldOut.map(item => item.name).join(t`、`)}` }) : null,
          of.lot ? el('p', { text: t`走货 ${of.lot.count} 份，得 ${moneyShown(book, of.lot.cash)} ${money}` }) : null,
          of.spoiled?.length ? el('p', { class: 'short', text: t`放得不新鲜了：${of.spoiled.map(item => `${item.name} ×${item.count}`).join(t`、`)}，往后只能贱卖` }) : null,
        ].filter(Boolean)),
        ...extras(of),
      )
      seal()
      waiting()
    }
    me.tell = tell

    /** What the server alone knows, each a letter not opened yet. */
    function seal() {
      seals.replaceChildren(...me.sealed.map(one => (me.came && one.show
        ? el('button', { type: 'button', class: 'sim-serve-seal ready', onclick: event => { sound?.play?.('qteGood'); one.show(event.currentTarget) } }, [el('b', { text: one.text }), el('em', { text: t`拆开` })])
        : el('div', { class: `sim-serve-seal${me.came ? ' none' : ''}` }, [el('b', { text: one.text }), el('em', { text: me.came ? t`没有下文` : t`等故事写完` })]))))
    }
    me.seal = seal

    function waiting() {
      const left = [el('button', { type: 'button', class: 'btn ghost', text: waits && !me.came ? t`边写边看` : t`稍后再看`, onclick: () => dialog.close() })]
      if (!waits || me.came) {
        wait.replaceChildren()
        if (waits) wait.append(el('b', { text: t`故事写好了` }))
        foot.replaceChildren(...left, el('button', { type: 'button', class: 'btn primary', text: waits ? t`看今天的故事` : t`筹备新一天`, onclick: () => { dialog.close(); onStory?.(waits) } }))
        return
      }
      const doing = job()
      const seconds = Math.max(0, Math.floor((Date.now() - (doing?.startedAt ?? me.since)) / 1000))
      wait.replaceChildren(
        el('b', { text: doing?.text ? t`故事正在落笔…` : doing?.reasoning ? t`模型正在思考…` : t`等模型回话…` }),
        el('span', { text: [t`${seconds} 秒`, doing?.text ? t`已经写了 ${doing.text.length} 字` : ''].filter(Boolean).join(' · ') }),
      )
      if (me.foot !== 'waits') {
        me.foot = 'waits'
        foot.replaceChildren(...left, el('button', { type: 'button', class: 'btn ghost', text: t`停下`, onclick: onStop }))
      }
    }
    me.since = Date.now()
    me.waiting = waiting
    if (waits) me.clock = setInterval(() => { if (me.left || me.came) waiting() }, 1000)

    tools.append(
      el('button', { type: 'button', class: 'sim-mini-btn', text: t`快一点`, onclick: event => { rate = rate > 1 ? 1 : 3; event.currentTarget.classList.toggle('active', rate > 1) } }),
      el('button', { type: 'button', class: 'sim-mini-btn', text: t`跳过`, onclick: settle }),
    )
    dialog.addEventListener('close', () => {
      const mine = now === me
      shut()
      if (mine) onClose?.(me)
    })
    document.body.append(dialog)
    dialog.showModal()
    // Nothing to press yet: the cross is not what the eye should go to.
    dialog.focus({ preventScroll: true })
    if (skip || calm() || !list.length) settle()
    else run = requestAnimationFrame(at => { was = at; step(at) })
  }

  function shut() {
    if (!now) return
    const { dialog, clock } = now
    now = null
    clearInterval(clock)
    if (dialog.open) dialog.close()
    dialog.remove()
  }

  return {
    open,
    shut,
    /** The closing on show, if any: { day, chat, waits, came }. */
    get now() { return now },
    /** The turn is written: the server's closing in place of the page's, the letters ready to open. `sealed`: the same, each with what it `show`s. */
    arrived(report, sealed = null) {
      if (!now || now.came) return
      const off = unlike(now.report, report)
      if (off.length) console.warn('经营：本地先算的账和服务器的对不上', off) // i18n-ignore: for whoever looks in the console
      now.came = true
      now.report = report
      if (sealed) now.sealed = sealed
      if (now.left) now.tell(report)
    },
  }
}

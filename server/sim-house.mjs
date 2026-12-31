// @ts-check
// 经营纪要 of a venue that makes by the batch and sells by the guest (web/shared/sim/yield.js, patrons.js, deeds.js): what the
// model is told of such a day, and how such a house goes about its work. Facts the program has reckoned, in words; never
// the guests one by one. server/sim.mjs puts them where they go.
import { moneyShown } from '../web/shared/sim/effects.js'
import { deedsLeft, deedsOn } from '../web/shared/sim/deeds.js'
import { mixForDay, patronsOn, sharesOf } from '../web/shared/sim/patrons.js'
import { beastDef, beastsOf, formOf } from '../web/shared/sim/beasts.js'
import { batchOn } from '../web/shared/sim/yield.js'

export const houseOn = book => batchOn(book) && patronsOn(book)

const cash = (book, n) => `${moneyShown(book, n)} ${book.words?.money || '金'}`
const list = (items, most = 4) => `${items.slice(0, most).join('、')}${items.length > most ? '等' : ''}`

/** How such a house works, for the rules: else the model writes of a keeper who grows two heads of cabbage by hand. */
export const houseRules = book => [
  `- 这家店是成批干活的：一块地分好多格，一口锅一次做一批，派了人就照单子天天做，掌柜不用样样亲手来。纪要里写了「掌柜亲手」「掌柜亲自照看」的，才是掌柜自己动的手。`,
  `- 钱是客人一位一位给的：每天来多少人、哪类人多、卖了什么、卖断了什么，纪要里写着，照着写成眼前的热闹或冷清就好，不要一笔笔报账，也不要自己添「又卖出几坛」这样的数。`,
  ...(deedsOn(book) ? [`- 店面押出去了，分成 ${book.deeds.length} 张地契一张张往回赎；没赎回的地方还不是自己的，不要写成已经能用。`] : []),
]

/** What sort of day it is: its name, its note, and whom it brings most. */
export function dayWords(book, sim, seedBase) {
  const mix = mixForDay(book, sim.day, seedBase), [most] = sharesOf(sim, book, mix)
  return `${mix.name}${mix.note ? `：${mix.note}` : ''}${most ? `；${most.kind.name}最多` : ''}`
}

/** The day across the counter: who came, what went and what ran out, what went off; then what is out of the ordinary. → lines */
export function houseLines(book, report) {
  const { came = 0, served = 0, missed = 0, turned = 0, left = 0, byKind = {} } = report.patrons ?? {}
  const nameOf = id => book.patrons.kinds.find(kind => kind.id === id)?.name ?? ''
  const sold = new Map()
  for (const item of report.soldItems ?? []) sold.set(item.name, (sold.get(item.name) ?? 0) + item.count)
  const count = [...sold.values()].reduce((sum, n) => sum + n, 0)
  const unserved = Object.entries(byKind).filter(([, one]) => one.came > one.served).sort((a, b) => (b[1].came - b[1].served) - (a[1].came - a[1].served))[0]
  const mood = !came ? '今天没有开门做生意。' : missed > came * 0.5 ? '一多半客人没等到想要的，喝碗茶就走了。' : missed ? `${missed} 位没吃上想要的${unserved ? `，多半是${nameOf(unserved[0])}` : ''}。` : '人人都吃上了，走的时候脸上带笑。'
  const big = (report.ticks ?? []).find(tick => tick.big)
  const best = (report.soldItems ?? []).filter(item => item.star >= 4).map(item => item.name)
  const last = { earned: '一天挣得最多的一回', patrons: '来人最多的一回', piece: '一份卖得最贵的一回' }
  return [
    came ? `生意：来了 ${came} 位客人，${served} 位吃上了。${mood}${left ? `还有 ${left} 位进门一看没什么可吃的，走了。` : ''}${turned ? `还有 ${turned} 位没座位，在门口望了望，走了。` : ''}` : mood,
    ...(count ? [`卖出 ${count} 份：${list([...sold].sort((a, b) => b[1] - a[1]).map(([name, n]) => `${name} ${n} 份`))}。`] : []),
    ...(report.soldOut?.length && missed ? [`没到打烊就卖断了：${list(report.soldOut.map(item => item.name), 3)}。`] : []),
    ...(big ? [`来了位大主顾，一口气要了${big.item} ${big.count ?? 1} 份，这一桌就给了 ${cash(book, big.sale + big.tip)}。是什么人由你来写，别给名字响亮的来历。`] : []),
    ...(best.length ? [`端出去的【${best[0]}】里有一份极品，吃的人当场停了筷子。`] : []),
    ...(report.lot ? [`打烊前把快放坏的 ${report.lot.count} 份（${list(report.lot.items.map(item => item.name), 3)}）批给了行商，得 ${cash(book, report.lot.cash)}。`] : []),
    ...(report.spoiled?.length ? [`放得不新鲜了：${list(report.spoiled.map(item => `${item.name} ${item.count} 份`), 3)}，往后只能便宜卖。`] : []),
    ...((report.records ?? []).length ? [`这是开店以来${report.records.map(id => last[id]).filter(Boolean).join('、')}。`] : []),
    ...(report.feast?.came === 'all' ? [`今晚办「${report.feast.name}」，一桌都齐了（${report.feast.names.join('、')}）。这是一季里头最热闹的一晚，请当成今天的重头戏来写：谁来了，谁喝多了，谁说了一句平时不肯说的话。`] : report.feast?.came === 'most' ? [`今晚办「${report.feast.name}」，桌上有${report.feast.names.join('、')}，差了一样，谁也没说破。请好好写这一桌。`] : report.feast ? [`今天本来要办「${report.feast.name}」，东西没备齐，没办起来，提一句就好。`] : []),
    ...(report.streak >= (book.patrons.streak?.from ?? 99) ? [`这样的好日子已经连着 ${report.streak} 天了，街面上都在说。`] : []),
    ...(report.pledged ? [`掌柜这几天给自己定的盼头「${report.pledged.name}」，今天做成了。`] : []),
    ...(report.goalResult?.mild ? [`「${report.goalResult.label}」没交上，街面上已经有人在说了；明天衙门的人会上门。今天先别写他们来。`] : []),
  ]
}

/** 活物 (web/shared/sim/beasts.js): who of them lives here, as they are now; none, nothing. → lines */
export function beastLines(book, sim) {
  const all = beastsOf(sim).map(one => {
    const def = beastDef(book, one.id), form = formOf(book, one)
    return `${form.name}${form.name === def.name ? '' : `（${def.name}）`}${def.with ? `，跟着${def.with}住` : ''}${form.note ? `：${form.note}` : ''}`
  })
  return all.length ? [`店里养着：${all.join('；')}。它们不会说人话，顺手带一笔就好，不用每回都写。`] : []
}

/** What of the debt is left, in 地契. */
export function deedWords(book, sim) {
  const left = deedsLeft(sim, book)
  return `${book.debt.name}：地契赎回了 ${book.deeds.length - left.length} 张，还有 ${left.length} 张押在${book.debt.to ?? '外头'}（${left.map(deed => deed.name).join('、')}），${sim.day <= book.debt.due ? `第 ${book.debt.due} 天以前要赎完` : '已经过期'}。`
}

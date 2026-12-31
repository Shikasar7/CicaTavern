// @ts-check
// While a turn is being written the board is shut (what is done on it then would belong to no day): a curtain over it
// that says what the model is doing, for how long, and how much there is of it, so nobody takes it for a page that hangs.
import { t } from '/i18n.js'

/** Things worth knowing, one after another while the player waits. */
const TIPS = () => [
  t`同一个人一天里聊得越多，好感涨得越少。换个人说说话。`,
  t`两个人在一处做久了会有默契，那儿的进账也跟着好。`,
  t`事件里写着成功率。派对了人，能差出一大截。`,
  t`送礼挑 TA 喜欢的，好感多一半。生辰那天再翻一倍。`,
  t`好感每到一档，拿手的本事也会长一点。`,
  t`拍卖会上有时会出升星的材料，提前攒点钱。`,
  t`有人守着，找上门的麻烦会少很多。`,
]

const LANTERN = '<svg viewBox="0 0 64 96" aria-hidden="true"><path d="M32 2v10" stroke="currentColor" stroke-width="2"/><path d="M20 14h24l3 6H17z" fill="#b98a3e"/><path d="M17 20h30c10 12 10 30 0 42H17C7 50 7 32 17 20z" fill="#cf4a3a"/><path d="M32 20v42M22 20c-6 12-6 30 0 42M42 20c6 12 6 30 0 42" stroke="#8f2c22" stroke-width="1.4" fill="none" opacity=".6"/><ellipse class="glow" cx="32" cy="41" rx="13" ry="17" fill="#ffd98a" opacity=".55"/><path d="M17 62h30l-3 6H20z" fill="#b98a3e"/><path d="M32 68v8M28 76h8l-1 16h-6z" stroke="#cf4a3a" stroke-width="1.4" fill="#cf4a3a"/></svg>'

/** @param job - () → what is being written now ({ text, reasoning, note, noteBefore, tail, startedAt }) or null. onFold: put the board away; onStop: stop it. */
export function createWait({ el, job, onFold, onStop }) {
  const words = el('b')
  const clock = el('span', { class: 'sim-wait-clock' })
  const why = el('small', { class: 'sim-wait-why' })
  const tip = el('p', { class: 'sim-wait-tip' })
  const node = el('div', { class: 'sim-wait', role: 'status' }, [
    el('div', { class: 'sim-wait-card' }, [
      el('i', { class: 'sim-wait-lamp', html: LANTERN }),
      words,
      clock,
      why,
      el('span', { class: 'sim-wait-line', 'aria-hidden': 'true' }),
      tip,
      el('div', { class: 'sim-wait-foot' }, [
        el('button', { type: 'button', class: 'sim-mini-btn', text: t`边写边看`, onclick: onFold }),
        el('button', { type: 'button', class: 'sim-mini-btn', text: t`停下`, onclick: onStop }),
      ]),
    ]),
  ])
  let timer = 0
  let first = 0
  function tick() {
    const now = job()
    if (!now || !node.isConnected) return stop()
    const seconds = Math.max(0, Math.floor((Date.now() - (now.startedAt ?? Date.now())) / 1000))
    words.textContent = now.noteBefore != null ? now.note : now.text ? t`故事正在落笔…` : now.reasoning ? t`模型正在思考…` : t`等模型回话…`
    // The page's own words for what holds it up (app.js tailText), once it has been a while.
    why.textContent = seconds > 12 && !now.text ? now.tail || '' : ''
    clock.textContent = [t`${seconds} 秒`, now.text ? t`已经写了 ${now.text.length} 字` : ''].filter(Boolean).join(' · ')
    const tips = TIPS()
    const line = tips[(first + Math.floor(seconds / 9)) % tips.length]
    if (tip.textContent !== line) tip.textContent = line
  }
  function stop() {
    clearInterval(timer)
    timer = 0
  }
  return {
    node,
    start() {
      if (timer) return tick()
      first = Math.floor(Math.random() * TIPS().length)
      timer = setInterval(tick, 1000)
      tick()
    },
    stop,
  }
}

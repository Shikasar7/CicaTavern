// @ts-check
// 缠斗的 QTE (plans/29): one 层 of a 缠斗, played over the fight. What it comes to is handed back as the action the
// fight takes next ({ ok, perfect?, give?, auto? }); the rules (battle.js qteOf) say how hard it is, this file only
// turns that into time, presses and targets. Four kinds: 挣脱 (press again and again), 定神 (press as the ring closes),
// 破绽 (press the points in turn), 心魔 (choose the true one of two). A finger, the mouse and the keys all play them.
import { t } from '/i18n.js'

const LAYER_WORDS = () => ['', t`第一层`, t`第二层`, t`第三层`]
const TITLE = () => ({ struggle: t`挣脱`, focus: t`定神`, points: t`破绽`, heart: t`心魔` })
const HOW = () => ({
  struggle: t`连按空格（或连点按钮），把条推满`,
  focus: t`光圈收到正中时按空格（或点一下）`,
  points: t`照顺序点出穴位（或按数字键）`,
  heart: t`选出真心的那一句（← → 或 1 2）`,
})
const HOLDING_HOW = () => ({
  struggle: t`连按空格，压住不让她挣开`,
  focus: t`光圈收到正中时按下，扣死她的脉门`,
  points: t`照顺序点下她的穴位`,
  heart: t`选出能让她松口的那一句`,
})
// 心魔: the lure and the truth, each a pair; adult words and plain ones. Which is which is shuffled.
const HEARTS = () => [
  [t`就这样吧，别再挣扎了……`, t`我还有要去的地方。`],
  [t`她说得对，留下来也没什么不好。`, t`这不是我想要的。`],
  [t`再靠近一点也无妨。`, t`守住心神，一念都不能松。`],
  [t`反正也逃不掉，不如享受。`, t`痛也好，清醒着才是我自己。`],
  [t`她的声音好温柔……`, t`温柔是刀，我认得。`],
]
const PLAIN_HEARTS = () => [
  [t`认输吧，你赢不了的。`, t`我还有要去的地方。`],
  [t`她说得对，放下剑也没什么不好。`, t`这不是我想要的。`],
  [t`歇一歇，就一会儿。`, t`守住心神，一念都不能松。`],
  [t`反正也逃不掉了。`, t`痛也好，清醒着才是我自己。`],
]
const HOLDING_HEARTS = () => [
  [t`不说就再加三分力。`, t`说出来，我就放你走。`],
  [t`你早就输了。`, t`你我都不必再流血。`],
  [t`求我。`, t`我不想伤你。`],
]
// The time each kind gives at an even 难度 (0.5), in seconds; 放慢 gives this much more, and judges more widely.
const SLOW = 1.5
const PERFECT_SHARE = 0.55
const random = () => Math.random()

/**
 * Play one QTE over `into` (the fight's dialog). → a promise of { ok, perfect?, give? } (or { auto: true } with the
 * setting so). The returned `key(event)` takes the keys while it is on (the fight's own key handler hands them on).
 * @param qte - battle.js qteOf: { type, side, name, kind, depth, foe, level, chance }.
 * @param options - { el, into, mode ('', 'slow', 'auto'), say (what this 层 looks like), picture ({ url, video? } or null),
 *   placeholder (the CG group's name to show when there is none), plain, sound, still (reduced motion), canGive }
 */
export function playQte(qte, { el, into, mode = '', say = '', picture = null, placeholder = '', plain = false, sound = null, still = false, canGive = true }) {
  const slow = mode === 'slow' ? SLOW : 1
  const level = qte.level
  const holding = qte.side === 'holding'
  let finish
  const done = new Promise(resolve => { finish = resolve })
  let over = false
  let frame = 0
  const timer = el('i', { class: 'qte-time' })
  const play = el('div', { class: 'qte-play' })
  const line = el('p', { class: 'qte-line', role: 'status' })
  const stage = el('div', { class: `qte-cg${picture ? '' : ' qte-bare'}`, 'aria-hidden': 'true' }, [cgOf(el, picture, plain ? '' : placeholder, qte.depth)])
  const give = canGive && !holding ? el('button', { type: 'button', class: 'qte-give', text: t`放弃挣扎`, title: t`主动迎合：这一层算失败，故事会记下你是自己放弃的`, onclick: () => end({ ok: false, give: true }) }) : null
  const box = el('div', { class: `qte qte-${qte.type}${holding ? ' holding' : ''}`, role: 'dialog', 'aria-label': qte.pin ? t`压制：${qte.name}，${LAYER_WORDS()[qte.depth]}` : t`缠斗：${qte.name}，${LAYER_WORDS()[qte.depth]}` }, [
    stage,
    el('div', { class: 'qte-panel' }, [
      el('div', { class: 'qte-head' }, [
        el('b', { class: 'qte-name', text: qte.name }),
        el('span', { class: 'qte-layer', text: LAYER_WORDS()[qte.depth] }),
        el('span', { class: 'qte-kind', text: TITLE()[qte.type] }),
        // 压制 (plans/38): laying it on, or keeping it on against its 回气.
        qte.pin ? el('span', { class: 'qte-kind qte-pin', text: qte.pin === 'enter' ? t`压制入手` : t`回气 ${Math.round((qte.gauge ?? 0) * 100)}%` }) : null,
        qte.rescues ? el('span', { class: 'qte-kind', text: t`解围 ×${qte.rescues}` }) : null,
        el('span', { class: 'qte-odds', text: t`胜算 ${qte.chance}%` }),
      ]),
      say ? el('p', { class: 'qte-say', text: say }) : null,
      el('p', { class: 'qte-how', text: (holding ? HOLDING_HOW() : HOW())[qte.type] }),
      play,
      el('div', { class: 'qte-timer' }, timer),
      line,
      el('div', { class: 'qte-foot' }, [
        el('span', { class: 'qte-pips', 'aria-hidden': 'true' }, [1, 2, 3].map(n => el('i', { class: n < qte.depth ? 'past' : n === qte.depth ? 'now' : '' }))),
        give,
        el('button', { type: 'button', class: 'qte-auto', text: t`这次自动`, title: t`按胜算掷骰决定这一层`, onclick: () => end({ auto: true }) }),
      ]),
    ]),
  ])
  into.append(box)
  requestAnimationFrame(() => box.classList.add('on'))

  function end(result) {
    if (over) return
    over = true
    cancelAnimationFrame(frame)
    box.classList.add(result.auto ? 'rolled' : result.ok ? 'won' : 'lost')
    if (!result.auto) sound?.play(result.ok ? (result.perfect ? 'qtePerfect' : 'qteGood') : 'qteFail')
    line.textContent = result.auto ? t`交给天意……` : result.give ? t`你放弃了挣扎` : result.ok ? (result.perfect ? t`漂亮！` : holding ? t`压住了` : t`挣开了`) : t`没能撑住`
    setTimeout(() => {
      box.classList.remove('on')
      setTimeout(() => box.remove(), still ? 0 : 260)
      finish(result)
    }, still ? 200 : 650)
  }

  /** The time left as a bar, and the end when it runs out. */
  function clock(seconds, onTick, onOut) {
    const start = performance.now()
    const total = seconds * 1000 * slow
    const tick = now => {
      if (over) return
      const left = Math.max(0, 1 - (now - start) / total)
      timer.style.transform = `scaleX(${left})`
      onTick?.(left, now - start)
      if (left <= 0) return onOut()
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => (performance.now() - start) / total
  }

  // ── 挣脱: so many presses before the time is out; the bar slips back a little all the while.
  function struggle() {
    const need = Math.round(9 + 14 * level)
    let fill = 0
    const bar = el('i', { class: 'qte-fill' })
    const button = el('button', { type: 'button', class: 'qte-mash', text: holding ? t`压！` : t`挣！`, onpointerdown: event => { event.preventDefault(); press() } })
    play.replaceChildren(el('div', { class: 'qte-meter' }, bar), button)
    let used = () => 0
    const press = () => {
      if (over) return
      fill = Math.min(1, fill + 1 / need)
      sound?.play('qteTick')
      button.classList.remove('pressed')
      void button.offsetWidth
      button.classList.add('pressed')
      bar.style.transform = `scaleX(${fill})`
      if (fill >= 1) end({ ok: true, ...(used() < PERFECT_SHARE ? { perfect: true } : {}) })
    }
    let last = 0
    used = clock(4, (left, at) => {
      fill = Math.max(0, fill - ((at - last) / 1000) * (0.04 + 0.12 * level) / slow)
      last = at
      bar.style.transform = `scaleX(${fill})`
    }, () => end({ ok: false }))
    return event => {
      if (event.key === ' ' || event.key === 'Enter' || /^[a-z]$/i.test(event.key)) {
        if (!event.repeat) press()
        return true
      }
      return false
    }
  }

  // ── 定神: a ring closes on the centre and past it; press while it is within the band.
  function focus() {
    const band = (0.3 - 0.22 * level) * (mode === 'slow' ? 1.35 : 1)
    const ring = el('i', { class: 'qte-ring' })
    const core = el('i', { class: 'qte-core', style: `--band: ${band}` })
    const target = el('button', { type: 'button', class: 'qte-target', 'aria-label': t`按下`, onpointerdown: event => { event.preventDefault(); press() } }, [core, ring])
    play.replaceChildren(target)
    // From three times the core's size to half of it.
    const seconds = 1.7 - 0.6 * level
    let size = 3
    const press = () => {
      if (over) return
      const off = Math.abs(size - 1)
      if (off <= band) end({ ok: true, ...(off <= band / 3 ? { perfect: true } : {}) })
      else end({ ok: false })
    }
    clock(seconds, left => {
      size = 0.5 + 2.5 * left
      ring.style.transform = `translate(-50%, -50%) scale(${size})`
      ring.classList.toggle('near', Math.abs(size - 1) <= band)
    }, () => end({ ok: false }))
    return event => {
      if (event.key === ' ' || event.key === 'Enter') {
        if (!event.repeat) press()
        return true
      }
      return false
    }
  }

  // ── 破绽: so many points about the picture, each to be pressed in its turn.
  function points() {
    const count = 3 + Math.round(2 * level)
    let next = 1
    const spots = placed(count).map(([x, y], i) => el('button', { type: 'button', class: 'qte-point', style: `left: ${x}%; top: ${y}%; --i: ${i}`, text: String(i + 1), 'aria-label': t`穴位 ${i + 1}`, onpointerdown: event => { event.preventDefault(); hit(i + 1) } }))
    play.replaceChildren(el('div', { class: 'qte-field' }, spots))
    const hit = n => {
      if (over) return
      if (n !== next) {
        spots[n - 1]?.classList.add('wrong')
        return end({ ok: false })
      }
      spots[n - 1].classList.add('hit')
      sound?.play('qteTick')
      next += 1
      if (next > count) end({ ok: true, ...(used() < PERFECT_SHARE ? { perfect: true } : {}) })
    }
    const used = clock((2.2 + 0.85 * count) * (1.15 - 0.45 * level), null, () => end({ ok: false }))
    return event => {
      if (/^[1-9]$/.test(event.key)) {
        if (!event.repeat) hit(Number(event.key))
        return true
      }
      return false
    }
  }

  // ── 心魔: two lines, one of them the lure; choose the other before the time is out.
  function heart() {
    const pool = holding ? HOLDING_HEARTS() : plain ? PLAIN_HEARTS() : HEARTS()
    const [lure, truth] = pool[Math.floor(random() * pool.length)]
    const swap = random() < 0.5
    const options = swap ? [truth, lure] : [lure, truth]
    const choose = at => {
      if (over) return
      buttons[at].classList.add('chosen')
      end(options[at] === truth ? { ok: true, ...(used() < 0.4 ? { perfect: true } : {}) } : { ok: false })
    }
    const buttons = options.map((text, at) => el('button', { type: 'button', class: 'qte-choice', onclick: () => choose(at) }, [el('kbd', { text: String(at + 1) }), el('span', { text })]))
    play.replaceChildren(el('div', { class: 'qte-choices' }, buttons))
    const used = clock(6.5 - 3.5 * level, null, () => end({ ok: false }))
    return event => {
      const at = event.key === 'ArrowLeft' || event.key === '1' ? 0 : event.key === 'ArrowRight' || event.key === '2' ? 1 : -1
      if (at < 0) return false
      if (!event.repeat) choose(at)
      return true
    }
  }

  /** @type {(event: KeyboardEvent) => boolean} */
  let onKey = () => false
  if (mode === 'auto') {
    play.replaceChildren(el('p', { class: 'qte-how', text: t`自动判定（设置里可以改）` }))
    setTimeout(() => end({ auto: true }), still ? 150 : 900)
  } else {
    // A breath to see it before the clock runs.
    const begin = () => { if (!over) onKey = { struggle, focus, points, heart }[qte.type]?.() ?? struggle() }
    setTimeout(begin, still ? 0 : 450)
  }
  return {
    done,
    /** The fight's key handler hands its keys here first: true when they were this QTE's. */
    key(event) {
      if (over) return true
      if (event.key === 'Escape') return true
      return onKey(event)
    },
  }
}

/** Where the points go: about the middle of the field, none too near another. */
function placed(count) {
  const out = []
  for (let tries = 0; out.length < count && tries < 400; tries++) {
    const spot = [10 + random() * 80, 18 + random() * 64]
    // The field is about two and a half times as wide as it is tall: apart by what the eye sees, a button and more.
    if (out.every(([x, y]) => Math.hypot((x - spot[0]) * 2.5, y - spot[1]) > 34)) out.push(spot)
  }
  while (out.length < count) out.push([15 + out.length * 15, 50])
  return out
}

const VIDEO = /\.(mp4|webm)(?:[?#]|$)/i
/** Whether a CG's file is a short video. */
export const isVideo = url => VIDEO.test(String(url ?? ''))

/**
 * A CG for the 缠斗: a picture, or a short video looped without sound; where the video cannot play, the still that
 * goes with it (`still`) pushed in slowly; with nothing, a placeholder that says the group's name (and nothing when
 * there is no name to say: without adult content a group added to the card would not be shown either).
 */
export function cgOf(el, picture, placeholder = '', depth = 1) {
  if (!picture?.url) {
    return el('div', { class: 'qte-placeholder', 'data-depth': String(depth) }, placeholder ? [
      el('b', { text: placeholder }),
      el('span', { text: t`（占位：在卡的 CG 里加这一组就会换成图或视频）` }),
    ] : [])
  }
  if (!isVideo(picture.url)) return el('img', { class: 'qte-picture cg-moving cg-push-left', src: picture.url, alt: '' })
  const video = el('video', { class: 'qte-picture', src: picture.url, autoplay: '', loop: '', playsinline: '', 'aria-hidden': 'true' })
  video.muted = true
  const fallBack = () => {
    if (!picture.still) return video.replaceWith(cgOf(el, null, placeholder, depth))
    video.replaceWith(el('img', { class: 'qte-picture cg-moving cg-push-left', src: picture.still, alt: '' }))
  }
  video.addEventListener('error', fallBack, { once: true })
  if (typeof video.canPlayType === 'function' && !video.canPlayType(/\.webm/i.test(picture.url) ? 'video/webm' : 'video/mp4')) queueMicrotask(fallBack)
  video.play?.()?.catch?.(() => {})
  return video
}

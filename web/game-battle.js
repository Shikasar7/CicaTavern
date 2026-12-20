// 战斗画面: a fight on the whole screen, over the chat or the visual novel alike. All the rules are in shared/game/battle.js;
// this only asks what the player does and shows what comes of it, one event at a time. Timers, not animation frames: a
// page out of sight still has to finish a round.
import { t } from '/i18n.js'
import { CUT_IN_MS, ailName, banner, countWord, currentLook, cutIn, cutInsOn, enterFight, fitFigure, headIn, heroNow, letters, loadCutIn, lookFields, playCg, slideSlab, sweep } from '/game-look.js'
import { fightResult } from '/shared/game/encounter.js'
import { KIND_NOTES, foeAddsLine, skillLine } from '/game-growth.js'
import { showRoll } from '/game-play.js'
import { caughtPanel } from '/game-raise.js'
import { offeredPair } from '/shared/game/resonance-round.js'
import { linkStrike, resonanceArt } from '/game-resonance.js'
import { canChase, ruleOf, EDGE, LURES, aliveFoes, alivePartyOf, attemptSetup, autoCommands, canPay, canRally, edgeOf, foesOf, needsFriend, needsTarget, partyOf, pinnable, playerOf, qteOf, refusal, replay as replayFight, roundRefusal, shiftCost, skillPreview, skillsOf, startBattle, step, tameTry } from '/shared/game/battle.js'
import { GUARDS, forceEdge, pinShown } from '/shared/game/guard.js'
import { playQte } from '/game-qte.js'
import { cutOut } from '/shared/cutout.js'

const SPEED_KEY = 'cicatavern.battleSpeed'
const EVENT_MS = 480
const STILL_MS = 140
const AUTO_MS = 260

const remembered = () => {
  try {
    return localStorage.getItem(SPEED_KEY) === '2' ? 2 : 1
  } catch {
    return 1
  }
}

// How far use has brought a skill (shared/game/growth.js): the fight is told with each one.
const STAGE_WORDS = () => ['', '', t`二阶`, t`三阶`, t`四阶`, t`五阶`]
// What a skill leaves on someone, on their tag and in the line that says so.
const FOE_TAGS = () => ({ weak: t`削弱`, open: t`破绽`, slow: t`迟缓`, seal: t`封印` })
// 护体 (plans/38): each of the four by its colour; a card's own kind is plain.
const GUARD_CLASS = { 罡气: 'gang', 真气: 'zhen', 灵光: 'ling', 心防: 'xin' }
const guardClass = type => `guard-${GUARD_CLASS[type] ?? 'other'}`
const VULNERABLE_WORDS = ['', '+20%', '+40%', '+70%']
const FORCE_WORDS = () => ({ crack: t`克`, blunt: t`被克`, true: t`真劲` })
const STOP_WORDS = () => ({ broken: t`护体被打破`, stun: t`被打晕`, interrupt: t`被打断`, sealed: t`被封了穴` })
const STATUS_LINES = () => ({ weaken: name => t`${name}被削弱了`, expose: name => t`${name}露出了破绽`, slow: name => t`${name}的动作慢了下来`, interrupt: name => t`${name}的蓄力被打断了`, seal: name => t`${name}被封印了` })
// What one's own skill left on them (自由技能, plans/26): `whose` is '' for the player.
const SELF_LINES = () => ({
  block: (whose, event) => (whose ? t`${whose}摆出格挡，能挡 ${event.amount} 点伤害` : t`你摆出格挡，能挡 ${event.amount} 点伤害`),
  phase: (whose, event) => (whose ? t`${whose}的身体变得虚幻，接下来 ${event.amount} 次攻击打不中` : t`你的身体变得虚幻，接下来 ${event.amount} 次攻击打不中`),
  counter: whose => (whose ? t`${whose}摆好了反击的架势` : t`你摆好了反击的架势`),
  thorns: whose => (whose ? t`${whose}身上长出了荆棘` : t`你身上长出了荆棘`),
  might: (whose, event) => (whose ? t`${whose}的力量提高了，伤害 +${Math.round(event.amount * 100)}%` : t`你的力量提高了，伤害 +${Math.round(event.amount * 100)}%`),
  windup: whose => (whose ? t`${whose}开始蓄力，下回合打出去` : t`你开始蓄力，下回合打出去`),
  first: whose => (whose ? t`${whose}抢到了下回合的先手` : t`你抢到了下回合的先手`),
})
// How one a skill has left something on looks: none of these has a picture of its own yet.
const STATUS_LOOKS = { weaken: 'stun', expose: 'stun', slow: 'stun', interrupt: 'stun', seal: 'stun', ward: 'boost', rally: 'boost', taunt: 'boost', block: 'boost', phase: 'boost', counter: 'boost', thorns: 'boost', might: 'boost', windup: 'boost', first: 'boost' }
const THING_WORDS = (energy = '') => ({ heal: t`回复生命`, energy: energy ? t`回复${energy}` : t`回复气力`, damage: t`打一个敌人`, cure: t`解除异常`, boost: t`提高攻击力，3 回合` })
// What the card calls a boss, when it has its own word for one.
// 压制技 (plans/38): what each does, in a few words under its button.
const PIN_EFFECT_WORDS = () => ({ weaken: t`卸力`, disarm: t`缴械`, bind: t`缠缚`, sealMoves: t`封穴`, drain: t`采补`, turn: t`倒戈`, counter: t`剑架`, mirror: t`以彼之道` })
const PIN_LAYERS = () => ['', t`一层`, t`二层`, t`三层`]
const REFUSALS = (words = {}) => ({ boss: words.boss ? t`${words.boss}面前跑不掉` : t`首领面前跑不掉` })
// The mark on a foe's plate for the two that are more than one of many.
const RANKS = (words = {}) => ({ elite: words.elite || t`精英`, boss: words.boss || t`首领` })
const RESULT_WORDS = () => ({ won: t`胜利`, lost: t`战败`, fled: t`逃脱` })
const RESULT_SEALS = () => ({ won: t`捷`, lost: t`败`, fled: t`遁` })
const PICTURE_SIDE = 480
const OUT_OF_REACH = 3
// How long an effect plays at normal speed. What each blow looks like, by the kind of skill or thing behind it.
const EFFECT_MS = 620
const BLOWS = { attack: 'slash', strike: 'strike', sweep: 'cut', flurry: 'flurry', poison: 'slash', stun: 'strike', damage: 'burst' }
const SPARKS = { heal: 22, energy: 22, boost: 24, poison: 7, stun: 3, down: 8 }
// How wide sparks spread: over the player's side they have the whole width of the screen to fill.
const SPREAD = { heal: 560, energy: 560, boost: 560 }
const CLAWS = 3
// How long a skill's name holds the screen before its blow, where a look writes it out; and how long it stays, in effects.
const SKILL_MS = { ink: 820 }
// 技能特写 with 减少动态效果: the picture held still, long enough to see.
const CUT_IN_STILL_MS = 900
const NAME_STAYS = 2.7
const BLOWS_LANDED = new Set(['slash', 'strike', 'cut', 'flurry', 'burst'])
// Pictures cut out of their white on this page: address → a promise of the cut one, or of null.
const cuts = new Map()

/**
 * A foe's picture without its plain background; null when it has none to lose, and the picture is shown as it is. Null
 * too when cutting fails (a phone's canvas out of memory throws): the picture is shown uncut, and the next fight tries
 * again.
 */
export function cutPicture(url) {
  if (!cuts.has(url)) {
    cuts.set(url, (async () => {
      const blob = await fetch(url).then(res => (res.ok ? res.blob() : null), () => null)
      const bitmap = blob ? await createImageBitmap(blob).catch(() => null) : null
      if (!bitmap) return null
      const scale = Math.min(1, PICTURE_SIDE / bitmap.height)
      const canvas = Object.assign(document.createElement('canvas'), { width: Math.round(bitmap.width * scale), height: Math.round(bitmap.height * scale) })
      const context = canvas.getContext('2d', { willReadFrequently: true })
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
      bitmap.close()
      const image = context.getImageData(0, 0, canvas.width, canvas.height)
      const result = cutOut(image, { gaps: true })
      if (!result.ok) return null
      context.putImageData(image, 0, 0)
      // The whole figure: no spriteFrame here, which keeps a whole 立绘 of the visual novel from the thighs up.
      const { x, y, width, height } = result.box
      const out = Object.assign(document.createElement('canvas'), { width, height })
      out.getContext('2d').drawImage(canvas, x, y, width, height, 0, 0, width, height)
      const png = await new Promise(resolve => out.toBlob(resolve, 'image/png'))
      return png ? URL.createObjectURL(png) : null
    })().catch(error => {
      console.warn('cut-out failed, picture shown as it is', error)
      cuts.delete(url)
      return null
    }))
  }
  return cuts.get(url)
}

/**
 * @param deps - { el, setup (battle.js battleSetup), resume ({ attempt, actions }: a fight to pick up), onProgress ({ attempt, actions }),
 *   onEnd ({ over: 'won'|'lost'|'fled'|'story', attempt, actions }), sound (web/game-sound.js),
 *   fightCg ({ over, down, standing }) → the card's 战斗立绘 to show as it ends: [{ name, motion, urls }] (shared/vn.js
 *   fightCgsFor; down: the names knocked down, standing: the foes still up when it was lost),
 *   foeShown (name → { moves, picture }), background (the scene's picture), forced (the story left no way round it),
 *   faceFor (name → a companion's picture, or ''), skillPicture (a skill's name → its 技能特写 picture, or ''),
 *   itemPicture (an item's name → the card's 界面图 of that very name, or ''),
 *   holdCg ({ side, names, depth }) → the 缠斗's CG at a 层: { url, still? } or null (shared/vn.js holdCgFor) }
 */
export function openBattle({ el, settled = null, setup, resume = null, onProgress, onEnd, sound = null, foeShown = () => ({ moves: [], picture: '' }), background = '', energyName = '', forced = false, hero = heroNow(), faceFor = () => '', skillPicture = () => '', itemPicture = () => '', words = {}, fightCg = null, holdCg = null }) {
  const energyWord = energyName || t`气力`
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches
  let attempt = resume?.attempt ?? 0
  let actions = resume?.actions ? [...resume.actions] : []
  if (resume && setup.resonance) {
    // A pre-feature battle has no frozen pairs. Do not introduce any mid-fight.
    setup = { ...setup, resonance: resume.resonance ?? (actions.flat().some(c => c.kind === 'resonance') ? setup.resonance : null) }
  }
  const tell = () => onProgress?.({ attempt, actions, ...(setup.resonance ? { resonance: setup.resonance } : {}), ...(again ? { again } : {}), ...(spent ? { spent } : {}) })
  let state
  try {
    state = replayFight(attemptSetup(setup, attempt), actions)
  } catch {
    // What was played before no longer plays (the opening changed under it: a skill gone): the fight starts over.
    actions = []
    state = replayFight(attemptSetup(setup, attempt), actions)
    queueMicrotask(tell)
  }
  let speed = remembered()
  let auto = false
  // 收服: whom the player tried for when the fight was won, if anyone.
  let tamed = ''
  // 收服道具 the next try is made with; the one a go before this came to nothing with; whether there was one.
  let lure = ''
  // 收服进店 (shared/sim/house.js): the one tamed stays and works at the venue, and does not join the party.
  let house = false
  let spent = resume?.spent ?? ''
  let again = resume?.again === true
  let busy = false
  let mode = 'choose'
  let pending = null
  let aimed = 0
  let blowing = ''
  // 缠斗 (plans/29): the QTE being played, which takes the keys while it is.
  let qteOn = null
  const bold = currentLook().look === 'bold'
  // 形态: one of the party goes by the form they are in, or have taken for this fight.
  const shownOf = unit => unit?.shifted ?? unit?.shown ?? unit?.name ?? ''
  const nameOf = id => (id === 'player' ? t`你` : shownOf(state.units.find(unit => unit.id === id)))
  // 队伍: with others beside the player, each of them is told what to do in turn, and the round is played when all are.
  const party = partyOf(state).length > 1
  let queue = []
  /** Whose command is being chosen. */
  // 解围 (plans/38): in a round of a 缠斗 the player is held, and only the others are told what to do.
  const commanded = () => alivePartyOf(state).filter(unit => !(state.hold?.wait === 'round' && unit.id === 'player'))
  const acting = () => (party ? commanded()[queue.length] ?? playerOf(state) : playerOf(state))
  // The player's figure is whoever the story shows on the player's side: when that is a companion fighting beside them,
  // the player has no picture of their own here, so their row and banner are not that companion's face twice over.
  const companionFaces = new Set(partyOf(state).filter(unit => unit.id !== 'player').map(unit => faceFor(unit.name)).filter(Boolean))
  const playerFace = companionFaces.has(hero) ? '' : hero
  /** A picture for one of the party: the player's figure, or the companion's own. */
  // 形态: the face of the form they are in, where the cast has one by that name; else their own.
  const pictureOf = unit => (unit.id === 'player' ? playerFace : faceFor(shownOf(unit)) || faceFor(unit.name)) || ''
  // 技能特写: the pictures of the skills the party has, loaded now so that the first one used does not wait.
  const cutInOf = name => (cutInsOn() && skillPicture(name)) || ''
  for (const pair of Object.values(state.resonance?.pairs ?? {})) if (cutInOf(pair.name)) loadCutIn(cutInOf(pair.name))
  for (const unit of partyOf(state)) for (const skill of skillsOf(state, unit)) if (cutInOf(skill.name)) loadCutIn(cutInOf(skill.name))

  const round = el('span', { class: 'battle-round' })
  const speedButton = el('button', { type: 'button', class: 'battle-top-button', onclick: () => setSpeed(speed === 1 ? 2 : 1) })
  const autoButton = el('button', { type: 'button', class: 'battle-top-button', text: t`自动`, onclick: () => setAuto(!auto) })
  const storyButton = el('button', { type: 'button', class: 'battle-top-button', text: t`交给剧情`, title: t`不打了，让故事自己写这一段`, onclick: () => finish('story') })
  const foeRow = el('div', { class: 'battle-foes' })
  const line = el('div', { class: 'battle-line', role: 'status' })
  const lifeBar = el('i')
  const lifeLag = el('i', { class: 'lag' })
  const energyBar = el('i')
  const lifeText = el('b')
  const energyText = el('b')
  // What holds for the player alone (防御, 强化, 护盾, 挑衅): the party has these on each one's row.
  const selfTag = el('span', { class: 'self-tag' })
  const selfBox = party ? el('div', { class: 'battle-party' }, partyOf(state).map(memberRow)) : el('div', { class: 'battle-self' }, [
    el('div', { class: 'battle-meter' }, [el('span', { text: words.life || t`生命` }), el('span', { class: 'battle-bar life' }, [lifeLag, lifeBar]), lifeText]),
    el('div', { class: 'battle-meter' }, [el('span', { text: energyWord }), el('span', { class: 'battle-bar energy' }, energyBar), energyText]),
    selfTag,
  ])
  const order = party ? el('div', { class: 'battle-order', 'aria-hidden': 'true' }) : null
  const panel = el('div', { class: 'battle-panel' })
  const endBox = el('div', { class: 'battle-end', hidden: true })
  const flash = el('div', { class: 'battle-flash', 'aria-hidden': 'true' })
  const hurt = el('div', { class: 'battle-hurt', 'aria-hidden': 'true' })
  const effects = el('div', { class: 'battle-fx', 'aria-hidden': 'true' })
  const heroBox = hero ? el('img', { class: 'look-figure battle-hero', src: hero, alt: '' }) : null
  if (heroBox) fitFigure(heroBox, hero)
  const dialog = el('dialog', { class: `battle${background ? ' scene' : ''}`, 'aria-label': t`战斗`, ...(background ? { style: `--battle-scene: url("${background}"); --vn-picture: url("${background}")` } : {}) }, [
    lookFields(el),
    flash,
    hurt,
    heroBox,
    el('div', { class: 'battle-top' }, [round, order, el('span', { class: 'battle-gap' }), speedButton, autoButton, forced ? null : storyButton]),
    el('div', { class: 'battle-field' }, [foeRow, line]),
    el('div', { class: 'battle-bottom' }, [selfBox, panel]),
    effects,
    endBox,
    el('div', { class: 'battle-veil', 'aria-hidden': 'true' }),
  ])

  const wait = ms => new Promise(resolve => setTimeout(resolve, still ? STILL_MS : ms / speed))

  function setSpeed(next) {
    speed = next
    try {
      localStorage.setItem(SPEED_KEY, String(next))
    } catch {
      // Private mode: for this fight only.
    }
    speedButton.textContent = next === 2 ? t`两倍速` : t`一倍速`
    dialog.style.setProperty('--fx', `${EFFECT_MS / next}ms`)
  }

  function setAuto(on) {
    auto = on
    autoButton.classList.toggle('on', on)
    if (on && !busy && !state.over) {
      if (queue.some(c => c.kind === 'resonance')) {
        const defaults = autoCommands(state)
        if (Array.isArray(defaults)) return commitRound([...queue, ...defaults.slice(queue.length)])
        setAuto(false)
        return
      }
      // 自动 tells the whole party, whatever was chosen so far.
      queue = []
      play(autoCommands(state))
    }
    // Turned off while a 缠斗 waits for 自动 to play its QTE: the QTE is the player's now.
    else if (!on && !busy && !state.over && qteOf(state)) runHold()
  }

  function drawFoes() {
    foeRow.classList.toggle('four', foesOf(state).length === 4)
    foeRow.dataset.count = String(foesOf(state).length)
    foeRow.replaceChildren(...foesOf(state).map((foe, i) => el('button', { type: 'button', class: `battle-foe tier-${foe.tier}`, style: `--i: ${i}`, 'data-id': foe.id, onclick: event => { event.stopPropagation(); aimAt(foe.id) } }, [
      foePicture(foe),
      // Its plate: how strong (精英, 首领, as the card calls them), who and of what type, how much life, what is on it.
      el('span', { class: 'foe-plate' }, [
        // 类型克制: over its plate, how what is about to strike it stands to its type (markEdges).
        foe.type ? el('i', { class: 'foe-edge', hidden: true }) : null,
        el('span', { class: 'foe-head' }, [
          RANKS(words)[foe.tier] ? el('b', { class: 'foe-rank', text: RANKS(words)[foe.tier] }) : null,
          el('span', { class: 'foe-name', text: foe.name }),
          foe.type ? el('i', { class: 'foe-type', text: foe.type }) : null,
          // 养成: each has a level of its own.
          setup.foes[i]?.level ? el('i', { class: 'foe-type foe-level', text: `Lv.${setup.foes[i].level}` }) : null,
        ]),
        el('span', { class: 'battle-bar foe' }, [el('i', { class: 'lag' }), el('i')]),
        // 护体 (plans/38): its bar under the life, coloured by its kind; a 回气 bar while it is held.
        foe.layers?.length ? el('span', { class: `foe-guard ${guardClass(foe.layers[0].type)}` }, [el('b', { class: 'foe-guard-word' }), el('span', { class: 'battle-bar guard' }, el('i'))]) : null,
        el('span', { class: 'foe-tag' }),
      ]),
    ])))
  }

  /** A foe's picture on its mark, once there is one. */
  function paint(box, name) {
    const { picture } = foeShown(name)
    if (!picture || box.classList.contains('drawn')) return
    cutPicture(picture).then(cut => {
      box.replaceChildren(el('img', { src: cut ?? picture, alt: '' }))
      box.classList.add('drawn')
    })
  }

  /** A foe's head in a round frame (收服): the cut-out drawn so its face fills it, or its top when no face is found. */
  function paintHead(box, name) {
    const { picture } = foeShown(name)
    if (!picture) return
    cutPicture(picture).then(async cut => {
      const src = cut ?? picture
      const crop = await headIn(src)
      box.textContent = ''
      box.classList.add('drawn')
      box.style.backgroundImage = `url("${src}")`
      if (crop) {
        box.style.backgroundSize = `${crop.size}% auto`
        box.style.backgroundPosition = `${crop.x}% ${crop.y}%`
      }
    })
  }

  /** The foe's mark at once, its picture over it when that is ready: a fight never waits for one. */
  function foePicture(foe) {
    const box = el('span', { class: 'foe-face', 'aria-hidden': 'true', text: foe.name.slice(0, 1) })
    paint(box, foe.name)
    return box
  }

  const foeNode = id => foeRow.querySelector(`[data-id="${id}"]`)
  const faceOf = id => foeNode(id)?.querySelector('.foe-face')

  /** A picture finished while the fight goes on: it takes its place. */
  const showPictures = () => foesOf(state).forEach(foe => {
    const box = faceOf(foe.id)
    if (box) paint(box, foe.name)
  })

  /** An effect played over part of the screen, gone by itself. Places are shares of the screen: the page may be zoomed. */
  function effect(kind, node, { crit = false, text = '' } = {}) {
    if (still || !node) return
    const screen = dialog.getBoundingClientRect()
    const at = node.getBoundingClientRect()
    const sparks = Array.from({ length: kind === 'claw' ? CLAWS : SPARKS[kind] ?? 0 }, (_, i) => el('i', { style: `--n: ${i}; --x: ${Math.round((Math.random() - 0.5) * (SPREAD[kind] ?? 150))}px; --lift: ${70 + Math.round(Math.random() * 70)}px; --late: ${Math.round(Math.random() * 180)}ms` }))
    if (currentLook().look === 'bold' && BLOWS_LANDED.has(kind)) {
      sparks.push(el('i', { class: 'bold-burst' }), ...Array.from({ length: crit ? 22 : 14 }, (_, i) => {
        const angle = (i / (crit ? 22 : 14)) * Math.PI * 2 + Math.random() * 0.3
        const reach = 170 + Math.random() * 330
        return el('i', { class: 'bold-shard', style: `--dx: ${Math.round(Math.sin(angle) * reach)}px; --dy: ${Math.round(-Math.cos(angle) * reach)}px; --r: ${Math.round((angle * 180) / Math.PI)}deg` })
      }))
    }
    if (currentLook().look === 'ink' && BLOWS_LANDED.has(kind)) sparks.push(...Array.from({ length: crit ? 30 : 16 }, () => {
      const angle = Math.random() * Math.PI * 2
      const reach = 60 + Math.random() * Math.random() * 340
      return el('i', { class: 'ink-drop', style: `--s: ${Math.round(3 + Math.random() * Math.random() * 26)}px; --dx: ${Math.round(Math.cos(angle) * reach)}px; --dy: ${Math.round(Math.sin(angle) * reach * 0.7)}px; --r: ${Math.round(Math.random() * 180)}deg` })
    }))
    const mark = el('span', { class: `fx fx-${kind}${crit ? ' crit' : ''}`, style: `left: ${((at.left + at.width / 2 - screen.left) / screen.width) * 100}%; top: ${((at.top + at.height / 2 - screen.top) / screen.height) * 100}%` }, text ? [text] : sparks)
    effects.append(mark)
    setTimeout(() => mark.remove(), (EFFECT_MS * (kind === 'name' ? NAME_STAYS : 1.6)) / speed)
  }

  function replay(node, name) {
    if (still) return
    node.classList.remove(name)
    void node.offsetWidth
    node.classList.add(name)
  }

  function drawFoe(foe, life = foe.life) {
    const node = foeNode(foe.id)
    for (const bar of node.querySelectorAll('.battle-bar i')) bar.style.width = `${(life / foe.maxLife) * 100}%`
    node.classList.toggle('down', life <= 0)
    node.disabled = life <= 0
    drawGuard(foe)
    const pin = state.pin?.to === foe.id && state.pin.depth ? state.pin : null
    const tags = [foe.tell ? t`⚠ 起手：${foe.tell.name}` : '', foe.charging ? t`⚠ 正在蓄力` : '', foe.reel > 0 && !pin ? t`踉跄` : '', pin ? t`压制·${PIN_LAYERS()[pin.depth]} 易伤${VULNERABLE_WORDS[pin.depth]}` : '', foe.sealedMoves ? t`封穴` : '', foe.stun > 0 ? (foe.late ? t`措手不及` : t`眩晕`) : '', foe.poison > 0 ? t`中毒` : '', ...Object.entries(FOE_TAGS()).map(([held, word]) => (foe[held] > 0 ? word : ''))].filter(Boolean)
    // With nothing on it, what its blows leave behind (招式效果), so the player knows before it lands.
    node.querySelector('.foe-tag').textContent = life > 0 ? tags.join(' ') || foeAddsLine(foe.adds) : t`倒下`
    node.classList.toggle('charging', (foe.charging || Boolean(foe.tell)) && life > 0)
  }

  /**
   * 护体 (plans/38): the 层 in front, how much is left, and which; broken, 破防; held, the 回气 rising toward its
   * end. `left`: what an event says is left, while a blow is being shown.
   */
  function drawGuard(foe, left = null) {
    const box = foeNode(foe.id)?.querySelector('.foe-guard')
    if (!box) return
    const pin = state.pin?.to === foe.id && state.pin.depth ? state.pin : null
    const front = foe.layers.find(layer => layer.left > 0)
    const broken = foe.layers.find(layer => layer.down > 0)
    const layer = pin ? foe.layers[state.pin.layer] : front ?? broken ?? foe.layers[0]
    box.className = `foe-guard ${guardClass(layer.type)}${pin ? ' gauge' : !front ? ' broken' : ''}`
    box.hidden = foe.life <= 0
    const share = pin ? pin.gauge : (left ?? (front ? front.left : 0)) / layer.max
    box.querySelector('i').style.width = `${Math.max(0, Math.min(1, share)) * 100}%`
    const outer = foe.layers.length > 1 ? (layer === foe.layers[0] ? t`外层` : t`内层`) : ''
    box.querySelector('.foe-guard-word').textContent = pin ? t`回气 ${Math.round(pin.gauge * 100)}%` : front || left ? `${outer}${layer.type}` : t`破防`
    box.title = pin ? t`回气满了就挣开压制；打它能把回气压下去` : t`${layer.type}：${guardHint(layer.type)}`
  }

  /** What cracks a 护体 and what it turns, in words. */
  const guardHint = type => {
    const rule = setup.guard?.table?.[type] ?? GUARDS[type]
    return rule ? t`怕${rule.weak.join(t`、`) || t`无`}，挡${rule.strong.join(t`、`) || t`无`}` : ''
  }

  /** One of the party in the status window: who, how much life, how much energy. A button, for when a heal is being given. */
  function memberRow(unit) {
    const picture = pictureOf(unit)
    const face = el('span', { class: 'member-face', text: picture ? '' : (unit.id === 'player' ? t`你` : shownOf(unit)).slice(0, 1) })
    if (picture && !bold) face.style.backgroundImage = `url("${picture}")`
    // Keep the whole cut-out in the party slot. A guessed face can be a fang or a wing.
    if (picture && bold) face.append(el('img', { src: picture, alt: '', draggable: 'false' }))
    return el('button', { type: 'button', class: `battle-member${unit.commander ? ' commander' : ''}`, 'data-id': unit.id, disabled: true, onclick: event => { event.stopPropagation(); giveTo(unit.id) } }, [
      face,
      el('span', { class: 'member-name', text: unit.commander ? t`你（指挥）` : unit.id === 'player' ? (unit.type ? t`你·${unit.type}` : t`你`) : unit.type ? `${shownOf(unit)}·${unit.type}` : shownOf(unit) }),
      // Each bar says what it counts and how much is left, so two bars are never one number.
      el('i', { class: 'member-word life', text: words.life || t`生命` }),
      el('span', { class: 'battle-bar life' }, [el('i', { class: 'lag' }), el('i')]),
      el('b', { class: 'member-life' }),
      el('i', { class: 'member-word energy', text: energyWord }),
      el('span', { class: 'battle-bar energy' }, el('i')),
      el('b', { class: 'member-energy', title: energyWord }),
      el('span', { class: 'member-tag' }),
    ])
  }

  const rowOf = id => (party ? selfBox.querySelector(`[data-id="${id}"]`) : selfBox) ?? selfBox

  function drawMember(unit, { life = unit.life, energy = unit.energy } = {}) {
    const row = rowOf(unit.id)
    const [lag, bar] = row.querySelectorAll('.battle-bar.life i')
    for (const node of [lag, bar]) node.style.width = `${(life / unit.maxLife) * 100}%`
    row.querySelector('.battle-bar.energy i').style.width = `${unit.maxEnergy ? (energy / unit.maxEnergy) * 100 : 0}%`
    row.querySelector('.member-life').replaceChildren(String(life), el('small', { text: `/${unit.maxLife}` }))
    row.querySelector('.member-energy').replaceChildren(...(unit.maxEnergy ? [String(energy), el('small', { text: `/${unit.maxEnergy}` })] : []))
    row.classList.toggle('no-energy', !unit.maxEnergy)
    row.classList.toggle('down', life <= 0)
    row.querySelector('.member-tag').textContent = life <= 0 ? t`倒下` : tagsOf(unit)
  }

  /** What holds for one of the party now, in a few words. `ward`: what the shield can still take, when a blow is being shown. */
  const tagsOf = (unit, ward = unit.ward) => [unit.guarding ? t`防御` : '', unit.boost > 0 ? t`强化` : '', ward > 0 ? t`护盾 ${ward}` : '', unit.block > 0 ? t`格挡 ${unit.block}` : '', unit.phase > 0 ? t`虚化 ${unit.phase}` : '', unit.counter > 0 ? t`反击` : '', unit.thorns > 0 ? t`荆棘` : '', unit.might > 0 ? t`力量 +${Math.round(unit.might * 100)}%` : '', unit.windup ? t`蓄力中` : '', unit.quick > 0 ? t`先手` : '', unit.taunt > 0 ? t`挑衅` : '', unit.stun > 0 ? (unit.late ? t`措手不及` : t`眩晕`) : '', unit.poison > 0 ? t`掉血` : '', unit.weak > 0 ? t`削弱` : '', unit.open > 0 ? t`破绽` : ''].filter(Boolean).join(' ')

  /** The same for the player alone, who has no row. */
  function drawSelfTag(ward) {
    if (!party) selfTag.textContent = tagsOf(playerOf(state), ward)
  }

  /** Who is choosing now, and who may be given something. */
  function drawParty() {
    if (!party) return
    const now = !busy && !state.over && mode !== 'friend' ? acting().id : ''
    for (const unit of partyOf(state)) {
      const row = rowOf(unit.id)
      row.classList.toggle('acting', unit.id === now)
      row.classList.toggle('told', queue.some(command => command.who === unit.id))
      row.disabled = mode !== 'friend' || (unit.life <= 0 && !revives(pending))
    }
  }

  /** Whether what is being given brings back one who fell. */
  const revives = action => {
    if (!action) return false
    if (action.kind === 'skill') return skillsOf(state, unitOf(action.who)).find(item => item.name === action.name)?.kind === 'heal'
    return state.things.find(item => item.name === action.name)?.effect.type === 'heal'
  }
  const unitOf = id => state.units.find(unit => unit.id === (id ?? 'player'))

  function drawLife(life = playerOf(state).life) {
    if (party) return drawMember(playerOf(state), { life })
    const { maxLife } = playerOf(state)
    for (const bar of [lifeBar, lifeLag]) bar.style.width = `${(life / maxLife) * 100}%`
    lifeText.replaceChildren(String(life), el('small', { text: `/${maxLife}` }))
  }

  function drawEnergy(energy = playerOf(state).energy) {
    if (party) return drawMember(playerOf(state), { energy })
    const { maxEnergy } = playerOf(state)
    energyBar.style.width = `${maxEnergy ? (energy / maxEnergy) * 100 : 0}%`
    energyText.replaceChildren(String(energy), el('small', { text: `/${maxEnergy}` }))
  }

  function drawAll() {
    round.replaceChildren(el('span', {}, letters(el, t`第${countWord(state.round)}回合`)))
    foesOf(state).forEach(foe => drawFoe(foe))
    if (party) partyOf(state).forEach(unit => drawMember(unit))
    else {
      drawLife()
      drawEnergy()
      drawSelfTag()
    }
    drawPanel()
  }

  // ─── What the player can do ──────────────────────────────────────
  // `note`: what it costs, small beside the words, so a long name does not make the whole foot of the page taller.
  const actionButton = (label, onclick, key, reason = null, note = '') => el('button', { type: 'button', class: `battle-action${note ? ' long' : ''}`, disabled: busy || Boolean(reason), title: reason ?? '', onclick }, [el('span', { class: 'battle-key', text: key }), el('span', {}, [label, note ? el('small', { text: note }) : null])])

  // ─── 类型克制 ───────────────────────────────────────────────────
  const EDGE_WORDS = () => ({ strong: t`克制 ×${EDGE.strong}`, weak: t`抵抗 ×${EDGE.weak}` })

  /** What the one about to act strikes as: the skill being aimed (its own type, else theirs), or a plain attack. '' for nothing that strikes. */
  function strikingType() {
    if (busy || state.over || state.hold) return ''
    const who = acting()
    if (mode === 'target' && pending) {
      if (pending.kind === 'skill') {
        const skill = skillsOf(state, who).find(one => one.name === pending.name)
        // The player's own 擒技 lands no blow (playerHolds): no type does anything to it.
        if (skill && who.id === 'player' && ruleOf(skill).hold) return ''
        return skill?.type ?? who.type ?? ''
      }
      return pending.kind === 'attack' ? who.type ?? '' : ''
    }
    // Choosing: a foe clicked on is attacked at once (aimAt).
    return mode === 'choose' && !who.windup && !who.commander ? who.type ?? '' : ''
  }

  /** Over each foe still up, how what is about to strike it stands to its type: 克制 or 抵抗, with what it does to the blow. */
  function markEdges() {
    const type = strikingType()
    for (const foe of foesOf(state)) {
      const badge = foeNode(foe.id)?.querySelector('.foe-edge')
      if (!badge) continue
      const edge = foe.life > 0 ? edgeOf(state, type, foe.type) : ''
      badge.hidden = !edge
      badge.className = `foe-edge ${edge}`
      badge.textContent = edge ? EDGE_WORDS()[edge] : ''
    }
  }

  /** A skill's type against the foes still up: a mark for those it beats and for those that stand up to it, by name when not all. */
  function edgeMarks(type) {
    const foes = aliveFoes(state)
    const by = { strong: [], weak: [] }
    for (const foe of foes) {
      const edge = edgeOf(state, type, foe.type)
      if (edge) by[edge].push(foe)
    }
    return ['strong', 'weak'].filter(edge => by[edge].length).map(edge => {
      const names = [...new Set(by[edge].map(foe => foe.name))].join(t`、`)
      const word = EDGE_WORDS()[edge]
      return el('i', { class: `battle-edge ${edge}`, title: names, text: by[edge].length === foes.length ? word : t`${word}·${names}` })
    })
  }

  function drawPanel() {
    dialog.classList.toggle('aiming', mode === 'target')
    dialog.classList.toggle('giving', mode === 'friend')
    drawParty()
    // A list stands over the foot of the page: the foot keeps its height, and the foes their place.
    const foot = panel.parentElement
    if (mode === 'choose') foot.style.minHeight = ''
    else if (!foot.style.minHeight) foot.style.minHeight = `${foot.offsetHeight}px`
    panel.className = `battle-panel ${mode}`
    foeRow.querySelectorAll('.aimed').forEach(node => node.classList.remove('aimed'))
    markEdges()
    if (mode === 'target') {
      const foes = aliveFoes(state)
      foeNode(foes[aimed % foes.length].id).classList.add('aimed')
      return panel.replaceChildren(el('p', { class: 'battle-hint', text: t`选一个目标` }), backButton())
    }
    if (mode === 'friend') return panel.replaceChildren(el('p', { class: 'battle-hint', text: t`给谁用：点队伍里的人` }), backButton())
    if (state.hold && state.hold.wait !== 'round' && !state.over) return panel.replaceChildren(el('p', { class: 'battle-hint', text: state.hold.to === 'player' ? t`被缠住了：挣脱它` : t`擒住了：别让她挣开` }))
    if (!state.hold && state.pin?.check && !state.over) return panel.replaceChildren(el('p', { class: 'battle-hint', text: t`压制中：别让它回过气来` }))
    if (mode === 'confirm') {
      const chosen = queue.find(c => c.kind === 'resonance')
      const pair = state.resonance.pairs[chosen.who]
      const target = chosen.target ?? (pair.effect === 'chase' ? queue[0].target ?? playerOf(state).windup?.target : null)
      const who = nameOf(chosen.who)
      panel.classList.add('skill')
      return panel.replaceChildren(el('section', { class: 'resonance-confirm' }, [
        el('strong', { text: pair.name + ' · ' + pair.partner + ' × ' + who + (target ? ' → ' + nameOf(target) : '') }),
        el('p', { text: pair.detail }),
        el('p', { text: t`${who}本回合放弃独立行动，全队每场仅一次。` }),
        el('footer', {}, [
          el('button', { class: 'btn primary', text: t`确认回合`, onclick: () => commitRound(queue) }),
          el('button', { class: 'battle-back', text: t`重新选择`, onclick: unsay }),
        ]),
      ]))
    }
    if (mode === 'skill') return panel.replaceChildren(listOf(skillsOf(state, acting()).map(skillRow), t`还没有技能`), backButton())
    if (mode === 'item') return panel.replaceChildren(listOf(state.things.filter(thing => left(thing) > 0).map(thingRow), t`没有能用的东西`), backButton())
    const who = acting()
    const pair = !busy && !queue.some(c => c.kind === 'resonance') && offeredPair(state, who)
    const needAttack = pair?.effect === 'chase' && !canChase(state, queue[0])
    const fleeReason = REFUSALS(words)[refusal(state, { kind: 'flee' })] ?? null
    // 蓄力: what was made ready is all there is to do; 指挥: one who leads from behind heartens, hands things out, waits, or calls the retreat.
    const actions = who.windup ? el('div', { class: 'battle-actions' }, [
      actionButton(t`释放：${who.windup.name}`, () => choose({ kind: 'release' }), '1'),
    ]) : who.commander ? el('div', { class: 'battle-actions' }, [
      actionButton(t`鼓劲`, () => choose({ kind: 'cheer' }), '1'),
      actionButton(t`道具`, () => show('item'), '2'),
      actionButton(t`观望`, () => choose({ kind: 'guard' }), '3'),
      actionButton(t`撤退`, () => choose({ kind: 'flee' }), '4', fleeReason),
    ]) : el('div', { class: 'battle-actions' }, [
      actionButton(t`攻击`, () => choose({ kind: 'attack' }), '1', null, attackNote(who)),
      // 解围 (plans/38): one beside the player strikes the one holding them.
      state.hold?.wait === 'round' ? actionButton(t`解围`, () => take({ who: who.id, kind: 'rescue', target: state.hold.by }), '7', null, t`下一层 QTE 难度 −0.1`) : null,
      // 降服: at the third 层 of a 压制.
      who.id === 'player' && state.pin?.depth === 3 && !state.pin.check ? actionButton(t`降服`, () => take({ ...(party ? { who: 'player' } : {}), kind: 'subdue', target: state.pin.to }), '8', null, subdueNote()) : null,
      actionButton(words.skill || t`技能`, () => show('skill'), '2'),
      actionButton(t`道具`, () => show('item'), '3'),
      actionButton(t`防御`, () => choose({ kind: 'guard' }), '4'),
      pair ? actionButton(t`共鸣`, () => choose({ kind: 'resonance' }), '6', needAttack ? t`需要主角单体攻击` : null, needAttack ? t`需单攻` : pair.name) : null,
      // Only the player can take the party away.
      who.id === 'player' ? actionButton(t`逃跑`, () => choose({ kind: 'flee' }), '5', fleeReason) : null,
      // 临时进化: the next 形态 for this fight, for one whose card lets it.
      who.shift ? actionButton(t`${words.evolve || t`进化`}：${who.shift.name}`, () => choose({ kind: 'shift' }), who.id === 'player' ? '6' : '5', refusal(state, { who: who.id, kind: 'shift' }) === 'energy' ? t`${energyWord}不够` : null, `${energyWord} ${shiftCost(who)}`) : null,
    ])
    const head = party && !busy && !state.over ? el('div', { class: 'battle-who' }, [
      el('span', { text: who.id === 'player' ? t`你的行动` : t`${shownOf(who)}的行动` }),
      queue.length ? el('button', { type: 'button', class: 'battle-back', text: t`上一个`, onclick: () => unsay() }) : null,
    ]) : null
    // 眩晕: whatever is chosen, this one's action is lost this round.
    const dazed = who.stun > 0 && !busy && !state.over ? el('p', { class: 'battle-hint dazed', text: who.late ? (who.id === 'player' ? t`你被打了个措手不及，这一回合出不了手` : t`${who.name}被打了个措手不及，这一回合出不了手`) : who.id === 'player' ? t`你被打晕了，这一回合出不了手` : t`${who.name}被打晕了，这一回合出不了手` }) : null
    panel.replaceChildren(...[head, dazed, heldNote(), pinRow(), actions].filter(Boolean))
    slideSlab(el, actions, '.battle-action')
  }

  /** 解围 (plans/38): the player is held, and those beside them act this round. */
  const heldNote = () => (state.hold?.wait === 'round' && !busy && !state.over ? el('p', { class: 'battle-hint dazed', text: t`你被「${state.hold.name}」缠着（第 ${state.hold.depth} 层）：同伴可以「解围」，这一回合过后再挣脱` }) : null)

  /** The 劲路 of the plain attack against the foe it would most likely strike, under the button. */
  function attackNote(who) {
    if (!state.guard || who.commander) return ''
    const force = who.attackAs ?? '外劲' // i18n-ignore: the rules' own word, looked up in the table
    const word = who.attackAs ?? t`外劲`
    const foe = aliveFoes(state).find(one => one.id === state.pin?.to) ?? aliveFoes(state).find(one => one.layers?.some(layer => layer.left > 0))
    const type = foe ? (state.pin?.to === foe.id ? foe.layers[state.pin.layer]?.type : foe.layers?.find(layer => layer.left > 0)?.type) : ''
    const edge = type ? forceEdge(state.guard.table, force, type) : ''
    return edge && edge !== 'true' ? `${word}·${FORCE_WORDS()[edge]}` : word
  }

  /** 降服: whether it would give in now, or take a heavy blow. */
  function subdueNote() {
    const foe = state.units.find(unit => unit.id === state.pin.to)
    const line = foe.tier === 'boss' ? 0.3 : 0.5
    return foe.life <= foe.maxLife * line ? t`它撑不住了` : t`血还多：只能重击一下`
  }

  /**
   * 压制 (plans/38): a foe's 护体 broken, the two 压制技 the player carries, each laid on at once (no round taken), its
   * QTE straight after. Shown to whoever is choosing: it is the player's, between commands.
   */
  function pinRow() {
    if (busy || state.over || mode !== 'choose') return null
    const open = pinnable(state)
    if (!open.length) return null
    const foe = open[0]
    return el('div', { class: 'battle-pins' }, [
      el('b', { class: 'battle-pins-word', text: t`${foe.name}破防了：压制它` }),
      ...state.pins.map(pin => el('button', { type: 'button', class: 'battle-pin', title: t`不占回合，接着是 QTE`, onclick: () => layPin(pin.name, foe.id) }, [el('b', { text: pinShown(pin, setup.plain) }), el('small', { text: PIN_EFFECT_WORDS()[pin.effect] ?? '' })])),
    ])
  }

  /** A 压制技 laid on: an action of its own, between the round's commands. */
  function layPin(name, target) {
    if (busy || state.over) return
    sound?.play('tap')
    play({ kind: 'pin', name, target })
  }

  /** How many of a thing are left to be reached for this round: some of the party may have been told to use it already. */
  const left = thing => thing.count - queue.filter(command => command.kind === 'item' && command.name === thing.name).length

  /** Back to the one before, to tell them something else. */
  function unsay() {
    if (busy || !queue.length) return
    sound?.play('tap')
    queue = queue.slice(0, -1)
    pending = null
    mode = 'choose'
    drawPanel()
  }

  const listOf = (rows, empty) => el('div', { class: 'battle-list' }, rows.length ? rows : [el('p', { class: 'battle-hint', text: empty })])
  const backButton = () => el('button', { type: 'button', class: 'battle-back', text: t`返回`, onclick: () => goBack() })

  /**
   * A skill to pick: what it does, with the numbers it comes to now (how hard against the foe it would most likely
   * strike, how much it heals or holds), and what it costs. One with 倍率 has a button for each.
   */
  function skillRow(skill) {
    const who = acting()
    // 以血代蓝: what it is paid in.
    const payWord = skill.tune?.pay === 'life' ? words.life || t`生命` : energyWord
    const lacking = level => (canPay(state, skill, who, level) ? null : t`${payWord}不够`)
    // 类型克制: the numbers are for a foe it beats, when there is one, and say so.
    const type = skill.type ?? who.type ?? ''
    // 劲路 (plans/38): against the foe held, else the first whose 护体 stands.
    const guardTarget = state.guard ? (aliveFoes(state).find(foe => foe.id === state.pin?.to) ?? aliveFoes(state).find(foe => foe.layers?.some(layer => layer.left > 0)))?.id ?? null : null
    const target = aliveFoes(state).find(foe => edgeOf(state, type, foe.type) === 'strong')?.id ?? guardTarget
    const preview = skillPreview(state, skill, { who: who.id, target })
    const detail = [skill.type ? t`${skill.type}系` : '', preview.as ?? '', skillLine(skill, preview, energyName) || KIND_NOTES()[skill.kind]].filter(Boolean).join(t`；`)
    const name = el('b', { text: skill.stage > 1 ? `${skill.name}·${STAGE_WORDS()[skill.stage]}` : skill.name })
    // Its own line under the rest, across the whole row.
    const found = [...(preview.low !== undefined ? edgeMarks(type) : []), ...(preview.force ? [el('i', { class: `battle-force ${preview.force}`, text: FORCE_WORDS()[preview.force] })] : [])]
    const marks = found.length ? el('span', { class: 'battle-edges' }, found) : null
    const levels = skill.tune?.levels
    if (!levels) {
      const reason = lacking(0)
      return el('button', { type: 'button', class: 'battle-row', disabled: busy || Boolean(reason), onclick: () => choose({ kind: 'skill', name: skill.name }) }, [
        name,
        el('span', { class: 'battle-detail', text: detail }),
        el('span', { class: 'battle-cost', text: reason ?? `${payWord} ${preview.cost}` }),
        marks,
      ])
    }
    // 倍率: the line says what the first does; each button what it comes to and costs.
    return el('div', { class: 'battle-row levelled' }, [
      name,
      el('span', { class: 'battle-detail', text: detail }),
      marks,
      el('span', { class: 'battle-levels' }, levels.map((level, at) => {
        const shown = skillPreview(state, skill, { who: who.id, level: at, target })
        const reason = lacking(at)
        const size = shown.low !== undefined ? (shown.low === shown.high ? String(shown.low) : `${shown.low}–${shown.high}`) : shown.heal ?? shown.ward ?? shown.block
        const edge = shown.edge ? EDGE_WORDS()[shown.edge] : ''
        return el('button', { type: 'button', class: `battle-level${shown.edge ? ` edge-${shown.edge}` : ''}`, disabled: busy || Boolean(reason), title: reason ?? skillLine(skill, shown, energyName), 'aria-label': t`${skill.name} ×${level.x}，${payWord} ${shown.cost}` + (edge ? t`，${edge}` : ''), onclick: () => choose({ kind: 'skill', name: skill.name, ...(at ? { level: at } : {}) }) }, [
          // 类型克制: what the type does to it, over the button.
          edge ? el('em', { class: 'battle-level-edge', text: edge }) : null,
          el('b', { text: `×${level.x}` }),
          size === undefined ? null : el('small', { text: shown.hits > 1 ? `${size} ×${shown.hits}` : String(size) }),
          el('small', { class: 'battle-cost', text: reason ?? `${payWord} ${shown.cost}` }),
        ])
      })),
    ])
  }

  function thingRow(thing) {
    const reason = refusal(state, { kind: 'item', name: thing.name }) === 'nothing' ? t`现在没有要解除的状态` : null
    return el('button', { type: 'button', class: 'battle-row', disabled: busy || Boolean(reason), onclick: () => choose({ kind: 'item', name: thing.name }) }, [
      el('b', {}, [itemPicture(thing.name) ? el('img', { class: 'battle-icon', src: itemPicture(thing.name), alt: '', decoding: 'async' }) : null, left(thing) > 1 ? `${thing.name} ×${left(thing)}` : thing.name]),
      el('span', { text: reason ?? THING_WORDS(energyName)[thing.effect.type] }),
    ])
  }

  function show(next) {
    sound?.play('tap')
    mode = next
    drawPanel()
  }

  function goBack() {
    if (mode === 'confirm') return unsay()
    const from = pending?.kind
    pending = null
    show((mode === 'target' || mode === 'friend') && (from === 'skill' || from === 'item') ? from : 'choose')
  }

  /** An action chosen: on one foe at once, else the foes light up to be picked; a heal or a draught, given to whom. */
  function choose(chosen) {
    const action = party ? { ...chosen, who: acting().id } : chosen
    if (needsFriend(state, action)) {
      pending = action
      return show('friend')
    }
    if (!needsTarget(state, action)) return take(action)
    const foes = aliveFoes(state)
    if (foes.length === 1) return take({ ...action, target: foes[0].id })
    pending = action
    aimed = 0
    show('target')
  }

  function aimAt(id) {
    if (mode === 'target') take({ ...pending, target: id })
    else if (mode === 'choose' && !busy) choose({ kind: 'attack', target: id })
  }

  /** Given to one of the party: to oneself, nobody needs naming. */
  function giveTo(id) {
    if (mode !== 'friend' || !pending) return
    // 鼓劲 is for one who fights.
    if (pending.kind === 'cheer' && unitOf(id)?.commander) return
    take(id === (pending.who ?? 'player') ? pending : { ...pending, target: id })
  }

  // ─── What comes of it ────────────────────────────────────────────
  /** A number over what took it, above whatever else is going off there. */
  // `edge` (类型克制): a blow the better or the worse for its type says so over the number; `taken`, on one of the party.
  function float(node, text, kind, edge = '', taken = false) {
    if (still) return
    const screen = dialog.getBoundingClientRect()
    const at = node.getBoundingClientRect()
    const said = [kind === 'crit' ? t`暴击` : '', edge === 'strong' ? (taken ? t`被克制！` : t`克制！`) : edge === 'weak' ? t`抵抗` : ''].filter(Boolean).join('·')
    const mark = el('span', { class: `battle-float ${kind}${edge ? ` edge-${edge}` : ''}`, style: `left: ${((at.left + at.width / 2 - screen.left) / screen.width) * 100}%; top: ${((at.top + 4 - screen.top) / screen.height) * 100}%` }, [said ? el('em', { text: said }) : null, text])
    effects.append(mark)
    setTimeout(() => mark.remove(), 1000)
  }

  const shake = node => replay(node, 'struck')

  /** What a foe does, by name when the bestiary has one for it: the same one each round of a fight, as a fight replays. */
  function moveOf(id) {
    const { moves } = foeShown(nameOf(id))
    return moves.length ? moves[(state.round + Number(id.slice(4))) % moves.length] : ''
  }

  const crit = event => (event.crit ? t`暴击！` : '')
  /** A 压制技 by its name on the screen: with adult content off, its plain words. */
  const pinWord = name => pinShown(state.pins?.find(pin => pin.name === name) ?? { name }, setup.plain)

  /** @param cut - the skill was just shown in a 技能特写: its name needs no writing out over the fight again. */
  function playEvent(event, cut = false) {
    // 类型克制: a blow that was the better or the worse for its type says so.
    const edged = event.edge === 'strong' ? t`，效果拔群` : event.edge === 'weak' ? t`，效果不好` : ''
    const say = text => {
      line.textContent = text + edged
    }
    if (event.type === 'hit') {
      const foe = state.units.find(unit => unit.id === event.target)
      drawFoe(foe, event.life)
      if (event.guardLeft !== undefined) drawGuard(foe, event.guardLeft)
      effect(BLOWS[blowing] ?? 'slash', faceOf(event.target), { crit: event.crit })
      shake(foeNode(event.target))
      float(foeNode(event.target), String(event.amount), event.crit ? 'crit' : 'hurt', event.edge)
      sound?.play(event.crit ? 'crit' : 'hit')
      if (event.crit) replay(flash, 'on')
      // 护体 (plans/38): what it took, and how the 劲路 stood to it.
      const force = event.force ? t`（${FORCE_WORDS()[event.force]}）` : ''
      say(event.guard ? t`${crit(event)}${foe.name}受到 ${event.amount} 点伤害，护体 −${event.guard}${force}` : event.pinned ? t`${crit(event)}${foe.name}被压着打，受到 ${event.amount} 点伤害${force}` : event.reel ? t`${crit(event)}趁${foe.name}踉跄，${event.amount} 点伤害` : t`${crit(event)}${foe.name}受到 ${event.amount} 点伤害`)
    } else if (event.type === 'guardBreak') {
      const foe = unitOf(event.target)
      replay(dialog, 'quake')
      replay(flash, 'on')
      effect('stun', faceOf(event.target))
      float(foeNode(event.target), t`破防！`, 'crit')
      sound?.play('crit')
      say(t`${foe.name}的${event.guard}被打破了，踉跄了一下`)
    } else if (event.type === 'guardBack') say(t`${nameOf(event.target)}的${event.guard}重新凝起来了`)
    else if (event.type === 'shatter') say(t`你挣脱的那一下震散了${nameOf(event.target)} ${event.amount} 点护体`)
    else if (event.type === 'tell') {
      effect('stun', faceOf(event.by))
      sound?.play('charge')
      say(t`${nameOf(event.by)}${event.line || t`摆出了架势`}——「${event.name}」！`)
    } else if (event.type === 'tellStopped') say(t`${nameOf(event.by)}的「${event.name}」${STOP_WORDS()[event.why] ?? t`被打断`}，没出成`)
    else if (event.type === 'reeling') say(t`${nameOf(event.by)}踉跄着，出不了手`)
    else if (event.type === 'bound') say(t`${nameOf(event.by)}被缠缚着，动弹不得`)
    else if (event.type === 'grips') say(t`${nameOf(event.by)}死死缠着你`)
    else if (event.type === 'turned') {
      drawFoe(unitOf(event.target), event.life)
      shake(foeNode(event.target))
      float(foeNode(event.target), String(event.amount), 'hurt')
      say(t`${nameOf(event.by)}失了心神，打到了${nameOf(event.target)}身上，${event.amount} 点伤害`)
    } else if (event.type === 'pinTry') say(t`你用「${pinWord(event.name)}」去压${nameOf(event.target)}`)
    else if (event.type === 'pinned') {
      effect('stun', faceOf(event.target))
      sound?.play('holding')
      drawFoe(unitOf(event.target))
      say(event.depth === 1 ? t`你用「${pinWord(event.name)}」压住了${nameOf(event.target)}` : t`压制加深到第 ${event.depth} 层`)
    } else if (event.type === 'pinFail') {
      sound?.play('free')
      say(t`${nameOf(event.target)}挣开了，没压住`)
    } else if (event.type === 'pinStrain') say(t`${nameOf(event.target)}在挣扎，回气涨到 ${Math.round(event.gauge * 100)}%`)
    else if (event.type === 'pinFree') {
      if (event.why === 'heavy') return false
      sound?.play('free')
      say(t`${nameOf(event.target)}回过气来，挣开了压制`)
    } else if (event.type === 'subdueFail') say(t`${nameOf(event.target)}血还多，降服不成——你改成一记重击`)
    else if (event.type === 'rescue') say(t`${nameOf(event.by)}来解围，打向${nameOf(event.target)}`)
    else if (event.type === 'rescued') {
      sound?.play('free')
      say(t`${nameOf(event.by)}护体被破，松开了你`)
    } else if (event.type === 'holdForm') say(event.crit ? t`${nameOf(event.by)}贴得更紧了：下一击必定暴击` : event.attack ? t`${nameOf(event.by)}出手更狠了` : t`${nameOf(event.by)}的护体重新凝聚`)
    else if (event.type === 'struck') {
      const struck = rowOf(event.target ?? 'player')
      if (party) drawMember(unitOf(event.target), { life: event.life })
      else drawLife(event.life)
      if (event.amount && (!party || event.target === 'player')) replay(hurt, 'on')
      effect('claw', foeRow, { crit: event.crit || event.charged })
      if (event.amount) shake(struck)
      if (event.amount) float(struck, String(event.amount), event.crit ? 'crit' : 'hurt', event.edge, true)
      sound?.play(!event.amount ? 'block' : event.crit || event.charged ? 'hurtCrit' : 'hurt')
      if (event.charged) replay(dialog, 'quake')
      const move = event.move ?? moveOf(event.by)
      const whom = party && event.target !== 'player' ? nameOf(event.target) : ''
      // A shield that took the whole blow: nothing got through.
      if (!event.amount && event.blocked) say(whom ? t`${nameOf(event.by)}的攻击被${whom}的格挡全挡下了` : t`${nameOf(event.by)}的攻击被格挡全挡下了`)
      else if (!event.amount) say(whom ? t`${nameOf(event.by)}的攻击被${whom}的护盾全挡下了` : t`${nameOf(event.by)}的攻击被护盾全挡下了`)
      else if (whom) say(event.charged ? t`${crit(event)}${nameOf(event.by)}蓄力一击，${whom}受到 ${event.amount} 点伤害` : move ? t`${crit(event)}${nameOf(event.by)}使出${move}，${whom}受到 ${event.amount} 点伤害` : t`${crit(event)}${nameOf(event.by)}打中了${whom}，${event.amount} 点伤害`)
      else say(event.charged ? t`${crit(event)}${nameOf(event.by)}蓄力一击，你受到 ${event.amount} 点伤害` : move ? t`${crit(event)}${nameOf(event.by)}使出${move}，${event.amount} 点伤害` : t`${crit(event)}${nameOf(event.by)}打中了你，${event.amount} 点伤害`)
    } else if (event.type === 'heal') {
      const row = rowOf(event.target ?? 'player')
      if (party) drawMember(unitOf(event.target), { life: event.life })
      else drawLife(event.life)
      effect('heal', row)
      float(row, `+${event.amount}`, 'heal')
      sound?.play('heal')
      say(party && event.target !== 'player' ? t`${nameOf(event.target)}回复 ${event.amount} 点生命` : t`回复 ${event.amount} 点生命`)
    } else if (event.type === 'revive') {
      const row = rowOf(event.target)
      drawMember(unitOf(event.target), { life: event.life })
      effect('heal', row)
      sound?.play('buff')
      say(t`${nameOf(event.target)}重新站了起来`)
    } else if (event.type === 'fallen') {
      drawMember(unitOf(event.target), { life: 0 })
      effect('down', rowOf(event.target))
      sound?.play('down')
      say(event.target === 'player' ? t`你倒下了` : t`${nameOf(event.target)}倒下了`)
    } else if (event.type === 'fizzle') say(event.reason === 'item' ? t`${nameOf(event.by)}伸手去拿，东西已经用完了` : event.reason === 'life' ? t`${nameOf(event.by)}${words.life || t`生命`}不够，招式没能使出` : t`${nameOf(event.by)}${energyWord}不够，招式没能使出`)
    else if (event.type === 'cue') {
      // 时机: a companion's 特性 came of itself; what it did follows, but for 全队回气, told here in one.
      for (const [id, energy] of event.energies ?? []) drawMember(unitOf(id), { energy })
      if (event.energies) sound?.play('buff')
      say(event.energies ? t`${nameOf(event.by)}「${event.name ?? ''}」：全队回了一点${energyWord}` : t`${nameOf(event.by)}「${event.name ?? ''}」`)
    } else if (event.type === 'energy') {
      if (party) drawMember(unitOf(event.target), { energy: event.energy })
      else drawEnergy(event.energy)
      if (event.amount) {
        effect('energy', rowOf(event.target ?? 'player'))
        sound?.play('buff')
        say(party && event.target !== 'player' ? t`${nameOf(event.target)}回复 ${event.amount} 点${energyWord}` : t`回复 ${event.amount} 点${energyWord}`)
      }
    } else if (event.type === 'shift') {
      const unit = unitOf(event.by)
      if (party) {
        drawMember(unit, { life: event.life, energy: event.energy })
        const label = rowOf(event.by).querySelector('.member-name')
        if (label && event.by !== 'player') label.textContent = event.name
      } else {
        drawLife(event.life)
        drawEnergy(event.energy)
      }
      effect('boost', rowOf(event.by ?? 'player'))
      effect('name', foeRow, { text: event.name })
      sound?.play('buff')
      const healed = event.heal ? t`，回复 ${event.heal} 点生命` : ''
      say(event.by === 'player' ? t`你${words.evolve || t`进化`}成了${event.name}${healed}` : t`${unit?.name ?? ''}${words.evolve || t`进化`}成了${event.name}${healed}`)
    } else if (event.type === 'guard') {
      effect('guard', rowOf(event.by ?? 'player'))
      sound?.play('guard')
      say(party && event.by !== 'player' ? t`${nameOf(event.by)}摆好了防御姿势` : t`你摆好了防御姿势`)
    } else if (event.type === 'skill') {
      // 以血代蓝: what it took is life.
      if (party) drawMember(unitOf(event.by), event.paid ? { life: event.life } : { energy: event.energy })
      else if (event.paid) drawLife(event.life)
      else drawEnergy(event.energy)
      if (!cut) effect('name', foeRow, { text: event.x ? `${event.name} ×${event.x}` : event.name })
      if (blowing === 'sweep') effect('sweep', foeRow)
      const named = event.x ? t`${event.name}（×${event.x}）` : event.name
      say(party && event.by !== 'player' ? t`${nameOf(event.by)}使出${named}` : t`你使出${named}`)
    } else if (event.type === 'release') {
      effect('name', foeRow, { text: event.name })
      say(party && event.by !== 'player' ? t`${nameOf(event.by)}打出了蓄好的${event.name}` : t`你打出了蓄好的${event.name}`)
    } else if (event.type === 'unwound') say(event.by === 'player' ? t`你被打断，蓄的力散掉了` : t`${nameOf(event.by)}被打断，蓄的力散掉了`)
    else if (event.type === 'phased') {
      // 虚化: the blow went through; at less than a sure chance it was dodged.
      const whom = event.target ?? 'player'
      const row = rowOf(whom)
      if (party) drawMember(unitOf(whom))
      else drawSelfTag()
      effect('guard', row)
      sound?.play('dodge')
      const sure = !event.dodge
      float(row, sure ? t`虚化` : t`闪避`, 'heal')
      say(whom === 'player' ? (sure ? t`${nameOf(event.by)}的攻击穿过了你的身体` : t`你闪开了${nameOf(event.by)}的攻击`) : sure ? t`${nameOf(event.by)}的攻击穿过了${nameOf(whom)}的身体` : t`${nameOf(whom)}闪开了${nameOf(event.by)}的攻击`)
    } else if (event.type === 'blocked') {
      if (party) drawMember(unitOf(event.target))
      else drawSelfTag()
      sound?.play('block')
      say(party && event.target !== 'player' ? t`${nameOf(event.target)}的格挡挡下了 ${event.amount} 点伤害` : t`格挡挡下了 ${event.amount} 点伤害`)
    } else if (event.type === 'thorns') {
      const foe = unitOf(event.target)
      drawFoe(foe, event.life)
      effect('poison', faceOf(event.target))
      float(foeNode(event.target), String(event.amount), 'hurt')
      sound?.play('hit')
      say(t`${foe.name}被荆棘扎伤，${event.amount} 点伤害`)
    } else if (event.type === 'counter') say(event.by === 'player' ? t`你还手反击` : t`${nameOf(event.by)}还手反击`)
    else if (event.type === 'execute') {
      drawFoe(unitOf(event.target), 0)
      effect('down', faceOf(event.target))
      sound?.play('crit')
      say(party && event.by && event.by !== 'player' ? t`${nameOf(event.by)}一击处决了${nameOf(event.target)}` : t`你一击处决了${nameOf(event.target)}`)
    } else if (event.type === 'item') {
      sound?.play(['heal', 'energy'].includes(state.things.find(item => item.name === event.name)?.effect?.type) ? 'potion' : 'item')
      say(party && event.by !== 'player' ? t`${nameOf(event.by)}用了${event.name}` : t`你用了${event.name}`)
    } else if (event.type === 'cure') {
      effect('heal', selfBox)
      sound?.play('heal')
      say(t`${ailName(event.name)}好了`)
    } else if (event.type === 'charge') {
      effect('charge', faceOf(event.by))
      sound?.play('charge')
      foeNode(event.by).classList.add('charging')
      foeNode(event.by).querySelector('.foe-tag').textContent = t`⚠ 正在蓄力`
      say(t`${nameOf(event.by)}在蓄力，下回合会打得很重`)
    } else if (event.type === 'stunned') say(event.late ? (event.by === 'player' ? t`你还没回过神` : t`${nameOf(event.by)}还没反应过来`) : event.by === 'player' ? t`你动弹不得` : t`${nameOf(event.by)}动弹不得`)
    else if (event.type === 'afflict') {
      // 招式效果: what a foe's blow left on one of the party.
      effect(event.status === 'stun' ? 'stun' : 'poison', rowOf(event.target))
      sound?.play(event.status === 'poison' ? 'poison' : event.status === 'stun' ? 'stun' : 'debuff')
      const name = nameOf(event.target)
      if (event.target === 'player') say(event.status === 'poison' ? t`你开始持续掉血` : event.status === 'stun' ? t`你被打晕了` : event.status === 'weaken' ? t`你被削弱了` : t`你露出了破绽`)
      else say(event.status === 'poison' ? t`${name}开始持续掉血` : event.status === 'stun' ? t`${name}被打晕了` : event.status === 'weaken' ? t`${name}被削弱了` : t`${name}露出了破绽`)
    } else if (event.type === 'upkeep') {
      // 能量耗尽: a form that feeds on energy takes its share; said only in the party's rows, not in words each round.
      if (party) drawMember(unitOf(event.target), { energy: event.energy })
      else drawEnergy(event.energy)
      return false
    } else if (event.type === 'revert') {
      const unit = unitOf(event.by)
      if (party) {
        drawMember(unit, {})
        const label = rowOf(event.by).querySelector('.member-name')
        if (label && event.by !== 'player') label.textContent = unit.type ? `${unit.shown ?? unit.name}·${unit.type}` : unit.shown ?? unit.name
      }
      say(event.by === 'player' ? t`${energyWord}耗尽，你从${event.name}变回了原样` : t`${energyWord}耗尽，${unit?.name ?? ''}从${event.name}变回了原样`)
    } else if (event.type === 'sap') {
      if (party) drawMember(unitOf(event.target), { life: event.life })
      else drawLife(event.life)
      float(rowOf(event.target), String(event.amount), 'hurt')
      say(event.target === 'player' ? t`你持续掉血，${event.amount} 点伤害` : t`${nameOf(event.target)}持续掉血，${event.amount} 点伤害`)
    } else if (event.type === 'drain') {
      drawFoe(unitOf(event.by), event.life)
      effect('heal', faceOf(event.by))
      say(t`${nameOf(event.by)}吸取了 ${event.amount} 点生命`)
    } else if (event.type === 'cleansed') say(event.target === 'player' ? t`你身上的异常解除了` : t`${nameOf(event.target)}身上的异常解除了`)
    else if (event.type === 'slowed') say(t`${nameOf(event.by)}动作迟缓，错过了出手`)
    else if (event.type === 'recoil') {
      if (party) drawMember(unitOf(event.target), { life: event.life })
      else drawLife(event.life)
      say(party && event.target !== 'player' ? t`${nameOf(event.target)}被招式反噬，失去 ${event.amount} 点生命` : t`招式反噬，你失去 ${event.amount} 点生命`)
    } else if (event.type === 'warded') {
      if (party) drawMember(unitOf(event.target))
      else drawSelfTag(event.left)
      say(party && event.target !== 'player' ? t`${nameOf(event.target)}的护盾挡下了 ${event.amount} 点伤害` : t`护盾挡下了 ${event.amount} 点伤害`)
    } else if (event.type === 'status' && event.status === 'cheer') {
      effect('boost', rowOf(event.target))
      for (const unit of partyOf(state)) drawMember(unit)
      say(t`你给${nameOf(event.target)}鼓劲，它的攻击力提高了`)
    } else if (event.type === 'status' && STATUS_LOOKS[event.status]) {
      const friendly = STATUS_LOOKS[event.status] === 'boost'
      effect(STATUS_LOOKS[event.status], friendly ? rowOf(event.target) : faceOf(event.target))
      sound?.play(friendly ? 'buff' : 'debuff')
      if (friendly && party) for (const unit of partyOf(state)) drawMember(unit)
      // Alone, the shield shows as soon as it is up; the rest of what holds is drawn when the round is over.
      if (!party && event.status === 'ward') drawSelfTag(event.amount)
      if (!friendly) drawFoe(unitOf(event.target))
      const whose = party && event.target !== 'player' ? nameOf(event.target) : ''
      if (!party && friendly) drawSelfTag()
      say(event.status === 'ward' ? (whose ? t`${whose}有了护盾，能挡 ${event.amount} 点伤害` : t`你有了护盾，能挡 ${event.amount} 点伤害`) : event.status === 'rally' ? t`全队的攻击力提高了` : event.status === 'taunt' ? (whose ? t`${whose}把敌人引向了自己` : t`你把敌人引向了自己`) : SELF_LINES()[event.status] ? SELF_LINES()[event.status](whose, event) : STATUS_LINES()[event.status](nameOf(event.target)))
    } else if (event.type === 'status') {
      effect(event.status, event.status === 'boost' ? rowOf(event.target) : faceOf(event.target))
      sound?.play(event.status === 'boost' ? 'buff' : event.status === 'poison' ? 'poison' : 'stun')
      say(event.status === 'poison' ? t`${nameOf(event.target)}中毒了` : event.status === 'stun' ? t`${nameOf(event.target)}被打晕了` : party && event.target !== 'player' ? t`${nameOf(event.target)}的攻击力提高了` : t`你的攻击力提高了`)
    } else if (event.type === 'poison') {
      const foe = state.units.find(unit => unit.id === event.target)
      drawFoe(foe, event.life)
      effect('poison', faceOf(event.target))
      sound?.play('poison')
      say(t`${foe.name}毒发，${event.amount} 点伤害`)
    } else if (event.type === 'down') {
      effect('down', faceOf(event.target))
      sound?.play('down')
      say(t`${nameOf(event.target)}倒下了`)
    } else if (event.type === 'cover') say(event.target === 'player' ? t`${nameOf(event.by)}替你挡下了这一击` : event.by === 'player' ? t`你替${nameOf(event.target)}挡下了这一击` : t`${nameOf(event.by)}替${nameOf(event.target)}挡下了这一击`)
    else if (event.type === 'stand') say(event.target === 'player' ? t`你咬牙撑住了，没有倒下` : t`${nameOf(event.target)}咬牙撑住了，没有倒下`)
    else if (event.type === 'hold') {
      // 缠斗: a foe's 擒技 landed, or went a 层 deeper.
      if (party) drawMember(unitOf('player'), { life: event.left })
      else {
        drawLife(event.left)
        drawEnergy(Math.max(0, playerOf(state).energy - (event.energy ?? 0)))
      }
      replay(hurt, 'on')
      effect('stun', rowOf('player'))
      sound?.play('hold')
      const cost = [event.energy ? t`${energyWord} −${event.energy}` : '', event.life ? t`${words.life || t`生命`} −${event.life}` : ''].filter(Boolean).join(t`，`)
      say(event.depth === 1 ? t`${nameOf(event.by)}使出「${event.name}」，缠住了你` : t`缠斗加深到第 ${event.depth} 层${cost ? t`：${cost}` : ''}`)
    } else if (event.type === 'holdMiss') {
      sound?.play('holdMiss')
      say(event.by === 'player' ? t`你的${event.name}没能擒住${nameOf(event.target)}` : t`${nameOf(event.by)}的「${event.name}」落空了`)
    } else if (event.type === 'holding') {
      effect('stun', faceOf(event.target))
      sound?.play('holding')
      drawFoe(unitOf(event.target))
      say(event.depth === 1 ? t`你用${event.name}擒住了${nameOf(event.target)}` : t`你把${nameOf(event.target)}压得更死了（第 ${event.depth} 层）`)
    } else if (event.type === 'qte') return false
    else if (event.type === 'free') {
      sound?.play('free')
      say(event.by ? t`你挣脱了${nameOf(event.by)}的「${event.name}」` : t`${nameOf(event.target)}挣脱了你的${event.name}`)
    } else if (event.type === 'fall') {
      replay(dialog, 'quake')
      sound?.play('fall')
      say(t`你在「${event.name}」里沦陷了`)
    } else if (event.type === 'subdue') {
      drawFoe(unitOf(event.target), 0)
      effect('down', faceOf(event.target))
      sound?.play('subdue')
      say(t`${nameOf(event.target)}被你降服了`)
    } else if (event.type === 'flee') {
      if (event.tier !== 'fail') sound?.play('flee')
      say(event.tier === 'fail' ? t`没跑掉（掷出 ${event.total}，需要 ${event.dc}）` : t`你跑掉了（掷出 ${event.total}，需要 ${event.dc}）`)
    } else return false
    return true
  }

  /** The kind of blow an action lands, for how it looks. */
  const blowOf = action => (action.kind === 'release' ? 'strike' : action.kind === 'skill' ? skillsOf(state, unitOf(action.who)).find(item => item.name === action.name)?.kind : action.kind === 'item' ? state.things.find(item => item.name === action.name)?.effect.type : action.kind)

  /** What a skill took, for its banner: so much 气力 (or life, for one paid in blood), at the 倍率 it was used at. */
  const costWord = (skill, who, action) => `${skill.tune?.pay === 'life' ? words.life || t`生命` : energyWord} -${skillPreview(state, skill, { who: who.id, level: action.level ?? 0 }).cost}`

  /** 撞色: the skill's banner over a stopped picture, the face of whoever uses it. */
  async function bannerFor(name, action) {
    const who = unitOf(action.who)
    const skill = skillsOf(state, who).find(item => item.name === action.name)
    dialog.classList.add('frozen')
    await banner(el, dialog, { text: name, small: skill ? costWord(skill, who, action) : '', picture: pictureOf(who), ms: 1250 / speed })
    dialog.classList.remove('frozen')
  }

  /** 技能特写: the skill's own picture over the whole screen, then back to the fight. → false when it would not load. */
  async function cutInFor(name, action) {
    const who = unitOf(action.who)
    const skill = skillsOf(state, who).find(item => item.name === action.name)
    const cost = skill ? costWord(skill, who, action) : ''
    const small = [party && who?.id !== 'player' ? nameOf(who.id) : '', cost].filter(Boolean).join(' · ')
    if (!still) sound?.play('skill')
    dialog.classList.add('frozen')
    const shown = await cutIn(el, dialog, { picture: cutInOf(name), text: name, small, ms: (still ? CUT_IN_STILL_MS : CUT_IN_MS) / speed, still })
    dialog.classList.remove('frozen')
    return shown
  }

  /** The round's order across the top, as it comes out: who acts now stands out. */
  function drawOrder(events, now) {
    if (!order) return
    const ids = events.filter(event => event.type === 'turn').map(event => event.who)
    order.replaceChildren(...ids.map((id, i) => {
      const unit = unitOf(id)
      const name = id === 'player' ? t`你` : unit?.name ?? ''
      return el('span', { class: `order-chip ${unit?.side === 'foe' ? 'foe' : 'friend'}${i === now ? ' now' : ''}${i < now ? ' gone' : ''}`, title: name, text: name.slice(0, 1) })
    }))
  }

  /** 撞色: back to where the figure stands. */
  function stepBack() {
    dialog.classList.remove('dashing')
    for (const place of ['--hx', '--hy', '--hs']) heroBox?.style.removeProperty(place)
  }

  /** 撞色: across the screen in a blink; a big one turns the colours over as it lands. */
  async function dash(target, big) {
    const node = faceOf(target)
    if (heroBox && node) {
      // As shares of the screen: the page may be zoomed. The head lands beside the foe's.
      const screen = dialog.getBoundingClientRect()
      const to = node.getBoundingClientRect()
      const across = (to.left - screen.left) / screen.width - heroBox.offsetLeft / dialog.offsetWidth
      const down = (to.top + to.height * 0.1 - screen.top) / screen.height - heroBox.offsetTop / dialog.offsetHeight
      dialog.classList.add('dashing')
      heroBox.style.setProperty('--hx', `calc(${across * 100}vw / var(--page-zoom, 1))`)
      heroBox.style.setProperty('--hy', `calc(${down * 100}vh / var(--page-zoom, 1))`)
      heroBox.style.setProperty('--hs', '.72')
      await wait(150)
    }
    if (big) {
      replay(dialog, 'bold-invert')
      await wait(90)
    }
    replay(dialog, 'quake')
  }

  /** 撞色: the one that strikes comes at the screen first. */
  async function lunge(by) {
    const node = foeNode(by)
    if (node) replay(node, 'lunge')
    await wait(360)
    if (heroBox) replay(heroBox, 'ow')
  }

  /** One told what to do: the round is played once all of the party are. */
  function take(action) {
    if (busy || state.over || refusal(state, action)) return
    if (!party) return play(action)
    queue = [...queue, action]
    pending = null
    mode = 'choose'
    if (queue.length < commanded().length) return drawPanel()
    if (queue.some(c => c.kind === 'resonance')) return show('confirm')
    commitRound(queue)
  }

  function commitRound(round) {
    if (roundRefusal(state, round)) {
      setAuto(false)
      line.textContent = t`指令有冲突，请重新选择`
      return unsay()
    }
    queue = []
    play(round)
  }

  async function play(commands) {
    if (busy || state.over || (party ? roundRefusal(state, commands) : refusal(state, commands))) return
    busy = true
    pending = null
    mode = 'choose'
    const told = new Map((Array.isArray(commands) ? commands : [commands]).map(command => [command.who ?? 'player', command]))
    let action = told.get('player') ?? [...told.values()][0]
    blowing = blowOf(action)
    drawPanel()
    const { state: next, events } = step(state, commands)
    actions.push(commands)
    tell()
    let dashed = false
    let turn = -1
    for (const event of events) {
      if (event.type === 'turn') {
        turn += 1
        drawOrder(events, turn)
        if (told.has(event.who)) {
          action = told.get(event.who)
          blowing = blowOf(action)
          dashed = false
          const unit = unitOf(event.who)
          if (heroBox && bold) {
            // A companion with no picture of their own does not borrow the player's figure.
            const face = pictureOf(unit)
            heroBox.classList.toggle('away', !face)
            if (face && heroBox.getAttribute('src') !== face) {
              heroBox.src = face
              fitFigure(heroBox, face)
            }
          }
          rowOf(event.who).classList.add('acting')
        }
        partyOf(state).forEach(unit => unit.id !== event.who && rowOf(unit.id).classList.remove('acting'))
        continue
      }
      if (event.type === 'resonance') {
        rowOf(event.by).classList.add('resonating')
        line.textContent = event.partner + ' × ' + nameOf(event.by) + ' · ' + event.name
        sound?.play('skill')
        const shown = await resonanceArt(el, dialog, { pair: event, picture: cutInOf(event.name), still, speed })
        if (!shown) await wait(EVENT_MS)
        continue
      }
      if (event.type === 'linked') {
        if (!still) linkStrike(el, dialog, rowOf(event.other), rowOf(event.by))
        line.textContent = t`连续命中 · ${nameOf(event.target)}`
        await wait(EVENT_MS)
        continue
      }
      if (event.type === 'resonanceResult' || event.type === 'absorb') {
        line.textContent = event.text ?? t`共鸣抵挡 ${event.amount} 点伤害`
        await wait(EVENT_MS * 2)
        continue
      }
      // 技能特写: a skill with a picture of its own cuts to it, in every look; 撞色's banner is for those without.
      const cut = event.type === 'skill' && cutInOf(event.name) ? await cutInFor(event.name, action) : false
      if (bold && !still) {
        if (event.type === 'skill' && !cut) await bannerFor(event.name, action)
        if (event.type === 'hit' && !dashed) {
          dashed = true
          await dash(event.target, action.kind === 'skill' || event.crit)
        }
        if (event.type === 'struck') {
          stepBack()
          await lunge(event.by)
        }
      }
      if (playEvent(event, cut)) await wait(event.type === 'skill' && !cut ? SKILL_MS[currentLook().look] ?? EVENT_MS : EVENT_MS)
    }
    stepBack()
    if (heroBox && heroBox.getAttribute('src') !== hero) {
      heroBox.src = hero
      fitFigure(heroBox, hero)
    }
    heroBox?.classList.remove('away')
    order?.querySelectorAll('.now, .gone').forEach(chip => chip.classList.remove('now', 'gone'))
    dialog.querySelector('.resonating')?.classList.remove('resonating')
    state = next
    busy = false
    drawAll()
    if (state.over) return showEnd()
    // 缠斗: its QTE, unless 自动 plays it on the dice.
    if (qteOf(state) && !auto) return runHold()
    if (auto) setTimeout(() => auto && !busy && !state.over && play(autoCommands(state)), still ? 0 : AUTO_MS / speed)
  }

  // ─── 缠斗 (plans/29) ──────────────────────────────────────────────
  const LAYERS = () => ['', t`一层`, t`二层`, t`三层`]
  /** One 层 of the 缠斗 going on: its CG and its QTE over the fight; what comes of it is the next action. */
  async function runHold() {
    const qte = qteOf(state)
    if (!qte || qteOn) return
    busy = true
    drawPanel()
    // 压制 (plans/38): its QTE is played as the player's own 擒技's were.
    const hold = state.hold && state.hold.wait !== 'round' ? state.hold : state.pin
    const held = qte.side === 'held'
    const foe = unitOf(held ? hold.by : hold.to)
    const own = held ? foe.holds?.find(item => item.name === hold.name) : null
    const names = held ? [own?.cg, hold.name, foe.name].filter(Boolean) : [foe.name]
    // Without adult content the 缠斗's own pictures are not shown.
    const picture = setup.plain || !holdCg ? null : await Promise.resolve(holdCg({ side: qte.side, names, depth: qte.depth })).catch(() => null)
    qteOn = playQte(qte.pin ? { ...qte, name: pinWord(qte.name) } : qte, {
      el,
      into: dialog,
      mode: currentLook().qte ?? '',
      // The card writes the player as {{user}}: here that is you.
      say: (own?.stages?.[qte.depth - 1] ?? '').replace(/\{\{user\}\}/gi, t`你`),
      picture,
      placeholder: `${held ? t`缠斗` : t`压制`}·${names[0]}·${LAYERS()[qte.depth]}`,
      plain: Boolean(setup.plain),
      sound,
      still,
    })
    const result = await qteOn.done
    qteOn = null
    busy = false
    play({ kind: 'qte', ...result })
  }

  /** Up from a lost fight, once, for what it will cost afterwards. */
  function getUp() {
    const { state: next } = step(state, { kind: 'rally' })
    actions.push({ kind: 'rally' })
    tell()
    state = next
    endBox.hidden = true
    dialog.classList.remove('ended')
    busy = false
    mode = 'choose'
    sound?.play('heal')
    drawAll()
    effect('heal', rowOf('player'))
    line.textContent = t`你咬牙站了起来`
    queue = []
    if (state.over) return showEnd()
    if (auto) play(autoCommands(state))
  }

  function showEnd() {
    const player = playerOf(state)
    sound?.play(state.over === 'lost' ? 'lose' : 'win')
    // A fight that was won is not to be handed to the story by a slip of the hand: that would throw the win away.
    storyButton.hidden = state.over === 'won'
    line.textContent = ''
    const { op } = fightResult(setup, { over: state.over, attempt, actions })
    // 养成: what each of them came to by it, worked out as the turn will.
    const after = settled?.(op) ?? null
    const redo = el('button', { type: 'button', class: 'battle-action', text: t`重打这场`, onclick: () => retry() })
    const row = (kind, label, value) => el('div', { class: `battle-tally ${kind}` }, [el('span', { class: 'battle-tally-name', text: label }), value])
    const things = Object.entries(op.used).map(([name, count]) => el('span', { class: 'battle-thing' }, [el('b', { text: name }), count > 1 ? el('i', { text: `×${count}` }) : null]))
    // 沦陷: a 处境 in place of 重伤, and the 印记 a fight lost to a foe with a 擒技 leaves.
    // 切磋 and 试招 (encounter.js sparResult): what stays of them instead, which is nothing.
    const friendly = setup.practice ? [t`试招：什么都不会保存`] : setup.spar ? [t`切磋：点到为止，不留伤势和后果`, ...(setup.spar.day && !setup.spar.first ? [t`今天已经切磋过，这一场不长经验`] : [])] : null
    const price = friendly ?? [state.over === 'lost' && !player.commander && !op.fell ? t`重伤：所有属性 −2，3 天` : '', op.fell ? t`处境：${op.fell.name}` : '', op.brand ? t`印记「${op.brand.name}」深了一层` : '', op.rallied ? t`透支：所有属性 −3，7 天` : '', op.shock ? t`理智 −${op.shock}` : ''].filter(Boolean)
    // Nothing to get up for in a bout between friends.
    const rally = !setup.spar && canRally(state)
    // 收服: one of those brought down may be tried for, once, a card to each: its face, how strong, the odds. The die
    // is thrown like any check's, landing on the rules' own roll; then the card says how it went.
    tamed = ''
    lure = ''
    house = false
    const tameable = state.over === 'won' ? foesOf(state).filter((foe, i, all) => all.findIndex(other => other.name === foe.name) === i && tameTry(setup, foe)) : []
    const charm = words.charm || t`魅力`
    const tameBox = el('div', { class: 'battle-tame' })
    const tameCard = (foe, tried = null, i = 0) => {
      const { chance } = tameTry(setup, foe, { lure, attempt })
      const face = el('span', { class: 'tame-face', 'aria-hidden': 'true', text: foe.name.slice(0, 1) })
      paintHead(face, foe.name)
      const attrs = tried ? { class: `tame-card tried ${tried.ok ? 'ok' : 'fail'}`, role: 'status' } : { type: 'button', class: 'tame-card', onclick: () => tryTame(foe) }
      return el(tried ? 'div' : 'button', { ...attrs, style: `--chance: ${chance}%; --i: ${i}` }, [
        face,
        el('span', { class: 'tame-info' }, [
          el('span', { class: 'tame-head' }, [
            RANKS(words)[foe.tier] ? el('b', { class: 'tame-rank', text: RANKS(words)[foe.tier] }) : null,
            el('span', { class: 'tame-name', text: foe.name }),
            foe.type ? el('i', { class: 'tame-type', text: foe.type }) : null,
          ]),
          tried
            // The numbers break only between one and the next, never inside 需要 10.
            ? el('span', { class: 'tame-roll' }, (tried.ok ? t`${foe.name}愿意跟你走了` : t`掷出 ${tried.roll} · 合计 ${tried.total} · 需要 ${tried.dc}`).split(' · ').flatMap((part, i) => [i ? ' · ' : null, el('span', { text: part })]))
            : el('span', { class: 'tame-odds' }, [el('span', { text: charm }), el('span', { class: 'tame-meter' }, el('i')), el('b', { text: `${chance}%` })]),
        ]),
        tried ? el('b', { class: 'tame-stamp', text: tried.ok ? t`收服成功` : t`没能收服` }) : el('span', { class: 'tame-go', text: t`试着收服` }),
      ])
    }
    const tryTame = async foe => {
      const tried = tameTry(setup, foe, { lure, attempt })
      tamed = foe.name
      lureBox.hidden = true
      tameBox.querySelectorAll('button').forEach(button => { button.disabled = true })
      await showRoll(el, { ...tried, stat: charm }, sound, null, { into: dialog, hint: tried.ok ? t`${foe.name}愿意跟你走了` : t`没能收服${foe.name}` })
      tameNote.hidden = true
      // 养成: what it turned out to be.
      const joined = tried.ok ? settled?.(fightResult(setup, { over: 'won', attempt, actions, tame: foe.name, ...(lure ? { lure } : {}), ...(spent ? { spent } : {}) }).op) : null
      tameBox.replaceChildren(tameCard(foe, tried), ...(joined?.caught ? [caughtPanel(el, joined.caught)] : []))
      // Not caught: the fight once more, and another try at the end of it. Once.
      if (!tried.ok && !again) {
        tameNote.hidden = false
        tameNote.textContent = t`没能收服${foe.name}。可以从头再打一场，赢了再试一次；这一场不算数，用掉的收服道具不退。只有这一次机会。`
        rematch.hidden = false
      }
      if (tried.ok) drawHouse(foe)
      tameBox.lastElementChild?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
      endBox.querySelector('.primary')?.focus()
    }
    // Where the one tamed goes: beside the player, or to the venue; with the party full, only there.
    const drawHouse = foe => {
      const person = setup.tame.house?.names?.[foe.name]
      if (!person) return
      const venue = setup.tame.house.venue || t`店里`
      const known = person === foe.name ? '' : t`（${person}）`
      const box = el('div', { class: 'tame-lures', role: 'group', 'aria-label': t`去哪里` })
      const draw = () => box.replaceChildren(...[[false, t`编入队伍`], [true, t`留在${venue}做事`]].map(([stays, label]) => el('button', {
        type: 'button', class: 'tame-lure', 'aria-pressed': String(house === stays),
        onclick: () => { house = stays; draw() },
      }, el('b', { text: label }))))
      tameNote.hidden = false
      if (setup.tame.crowded) {
        house = true
        tameNote.textContent = t`队伍满了，${foe.name}${known}留在${venue}做事。`
        return
      }
      tameNote.textContent = t`${foe.name}${known}跟你走，还是留在${venue}做事？`
      draw()
      tameBox.append(box)
    }
    const tameCards = () => tameBox.replaceChildren(...tameable.map((foe, i) => tameCard(foe, null, i)))
    tameCards()
    const tameNote = el('p', { class: 'battle-end-note', text: again ? t`再试着收服一个，看你的${charm}。` : t`可以试着收服一个，看你的${charm}。` })
    // 收服道具: one may be used on the try, spent whether it comes off or not.
    const lures = tameable.length ? (setup.tame.lures ?? []).map(thing => ({ ...thing, count: thing.count - (thing.name === spent ? 1 : 0) })).filter(thing => thing.count > 0) : []
    const lureBox = el('div', { class: 'tame-lures', role: 'group', 'aria-label': t`收服道具`, hidden: !lures.length })
    const drawLures = () => lureBox.replaceChildren(...[null, ...lures].map(thing => el('button', {
      type: 'button', class: 'tame-lure', 'aria-pressed': String(lure === (thing?.name ?? '')),
      onclick: () => { lure = thing?.name ?? ''; drawLures(); tameCards() },
    }, thing ? [el('b', { text: thing.name }), el('i', { text: `×${thing.count}` }), el('span', { text: LURES[thing.size] === Infinity ? t`必定成功` : `+${LURES[thing.size]}` })] : [el('b', { text: t`不用道具` })])))
    drawLures()
    const rematch = el('button', { type: 'button', class: 'battle-action', hidden: true, text: t`再战一次`, onclick: () => { again = true; spent = lure; retry() } })
    // 战斗立绘: whoever was knocked down, her 「战败·…」; lost, the foes still standing, their 「胜利·…」 (game-look.js playCg).
    const down = [...(state.over === 'won' ? foesOf(state) : []), ...partyOf(state).filter(unit => unit.id !== 'player' && unit.life <= 0)].map(unit => unit.name)
    const standing = state.over === 'lost' ? aliveFoes(state).map(unit => unit.name) : []
    // 缠斗: a 沦陷 or a 降服 has its own group, shown first (none without adult content).
    const fell = state.fell && !setup.plain ? { names: [foesOf(state).find(foe => foe.name === state.fell.by)?.holds?.find(hold => hold.name === state.fell.name)?.cg, state.fell.name, state.fell.by].filter(Boolean) } : null
    const subdued = setup.plain ? [] : foesOf(state).filter(foe => foe.subdued).map(foe => foe.name)
    const fightPictures = fightCg && (down.length || standing.length || fell) ? Promise.resolve(fightCg({ over: state.over, down, standing, ...(fell ? { fell } : {}), ...(subdued.length ? { subdued } : {}) })).catch(() => []) : Promise.resolve([])
    const playPictures = async () => {
      for (const group of await fightPictures) await playCg(group, { into: dialog })
      endBox.querySelector('.primary')?.focus()
    }
    const cgButton = el('button', { type: 'button', class: 'battle-action', hidden: true, text: t`战斗 CG`, title: t`再看一遍这场战斗的 CG`, onclick: () => playPictures() })
    endBox.replaceChildren(el('div', { class: `battle-end-card ${state.over}` }, [
      el('div', { class: 'battle-end-word' }, [el('h2', {}, letters(el, RESULT_WORDS()[state.over])), el('i', { class: 'battle-end-seal', text: RESULT_SEALS()[state.over] })]),
      // The names' column is as wide as the longest name here, so a companion's name stays on one line.
      el('div', { class: 'battle-ledger', style: `--tally-name: ${Math.min(9, Math.max(3.6, ...[words.life || t`生命`, ...(op.party ?? []).map(member => member.name)].map(name => [...name].reduce((sum, char) => sum + (char.charCodeAt(0) > 255 ? 1.2 : 0.7), 0))))}em` }, [
        row('rounds', t`回合`, el('b', { text: String(state.round) })),
        row('life', words.life || t`生命`, el('span', { class: 'battle-tally-life' }, [
          el('span', { class: 'battle-bar life' }, el('i', { style: `width: ${(player.life / player.maxLife) * 100}%` })),
          el('b', {}, [String(player.life), el('small', { text: `/${player.maxLife}` })]),
        ])),
        op.experience ? row('gain', words.experience || t`经验`, el('b', { text: `+${op.experience}` })) : null,
        after?.rows?.length ? row('things', t`升级`, el('span', { class: 'battle-things' }, after.rows.map(text => el('span', { class: 'battle-thing' }, el('b', { text }))))) : null,
        state.resonanceReport ? row('things', t`共鸣`, el('span', { class: 'battle-things', text: state.resonanceReport })) : null,
        things.length ? row('things', t`用掉`, el('span', { class: 'battle-things' }, things)) : null,
        // 缠斗: who was 降服, and the 处境 that beating its foe eased.
        foesOf(state).some(foe => foe.subdued) ? row('things', t`降服`, el('span', { class: 'battle-things' }, foesOf(state).filter(foe => foe.subdued).map(foe => el('span', { class: 'battle-thing' }, el('b', { text: foe.name }))))) : null,
        op.eased?.length ? row('things', t`处境减轻`, el('span', { class: 'battle-things' }, op.eased.map(name => el('span', { class: 'battle-thing' }, el('b', { text: t`${name}留下的处境 −1 层` }))))) : null,
        price.length ? row(friendly ? 'things' : 'cost', friendly ? (setup.practice ? t`试招` : t`切磋`) : t`代价`, el('span', { class: 'battle-things' }, price.map(text => el('b', { text })))) : null,
        ...(op.party ?? []).map(member => {
          const unit = partyOf(state).find(item => item.name === member.name)
          const most = unit?.maxLife ?? member.life
          return row('life', member.name, el('span', { class: 'battle-tally-life' }, [
            el('span', { class: 'battle-bar life' }, el('i', { style: `width: ${(member.life / most) * 100}%` })),
            el('b', {}, [String(member.life), el('small', { text: `/${most}` })]),
          ]))
        }),
      ]),
      tameable.length ? tameNote : null,
      lures.length ? lureBox : null,
      tameable.length ? tameBox : null,
      rally ? el('p', { class: 'battle-end-note', text: t`拼命再战：${words.life || t`生命`}回到四成、${energyWord}回满，再打一次。之后 7 天所有属性 −3。` }) : null,
      el('div', { class: 'battle-end-actions' }, [
        state.over === 'lost' ? redo : null,
        cgButton,
        rematch,
        rally ? el('button', { type: 'button', class: 'battle-action', text: t`拼命再战`, onclick: () => getUp() }) : null,
        el('button', { type: 'button', class: 'battle-action primary', text: state.over === 'lost' ? t`接受战败` : t`继续`, onclick: () => finish(state.over) }),
      ]),
    ]))
    // Nothing more to press, while the end comes on.
    busy = true
    drawPanel()
    const shown = () => {
      dialog.classList.add('ended')
      endBox.hidden = false
      endBox.querySelector('.primary').focus()
      // Shown once by themselves as the end comes on; the button for another look.
      fightPictures.then(list => {
        if (!list?.length || endBox.hidden) return
        cgButton.hidden = false
        playPictures()
      })
    }
    if (bold && !still) sweep(dialog, shown)
    else shown()
  }

  /** The same fight again from the start: nothing was settled yet, and the dice are new. */
  function retry() {
    attempt += 1
    state = startBattle(attemptSetup(setup, attempt))
    actions = []
    queue = []
    tell()
    auto = false
    autoButton.classList.remove('on')
    endBox.hidden = true
    busy = false
    dialog.classList.remove('ended')
    line.textContent = ''
    mode = 'choose'
    drawFoes()
    if (party) selfBox.replaceChildren(...partyOf(state).map(memberRow))
    drawAll()
  }

  function finish(over) {
    auto = false
    close()
    onEnd?.({ over, attempt, actions, ...(over === 'won' && tamed ? { tame: tamed, ...(lure ? { lure } : {}), ...(house ? { house } : {}) } : {}), ...(spent ? { spent } : {}) })
  }

  // ─── Keys ────────────────────────────────────────────────────────
  // Before anything else on the page (vn.js listens on the document): nothing gets through to what is underneath,
  // and F5 does not reload the page in the middle of a fight.
  function onKey(event) {
    const { key } = event
    // 战斗立绘 shown over the fight (game-look.js playCg): its keys are its own.
    if (event.target?.closest?.('.cg-player')) return
    // 缠斗: the QTE takes them, and nothing gets past it.
    if (qteOn) {
      event.stopImmediatePropagation()
      if (qteOn.key(event) || key === ' ' || key === 'Enter' || key === 'F5') event.preventDefault()
      return
    }
    const pressed = /^[1-8]$/.test(key) || key === 'Escape' || key === 'Enter' || key === ' ' || key === 'ArrowLeft' || key === 'ArrowRight'
    event.stopImmediatePropagation()
    if (pressed || key === 'F5' || key === 'F9' || (key.toLowerCase() === 'k' && (event.ctrlKey || event.metaKey))) event.preventDefault()
    if (!endBox.hidden) {
      if (key === 'Enter' || key === ' ') document.activeElement?.click()
      return
    }
    if (busy) return
    if (mode === 'confirm' && (key === 'Enter' || key === ' ')) return commitRound(queue)
    if (key === 'Escape' && mode !== 'choose') return goBack()
    if (key === 'Escape' && queue.length) return unsay()
    if (mode === 'friend') {
      if (key === 'Enter' || key === ' ') giveTo(pending?.who ?? 'player')
      return
    }
    if (mode === 'target') {
      const foes = aliveFoes(state)
      if (key === 'ArrowLeft' || key === 'ArrowRight') {
        aimed = (aimed + (key === 'ArrowRight' ? 1 : foes.length - 1)) % foes.length
        return drawPanel()
      }
      if (key === 'Enter' || key === ' ') take({ ...pending, target: foes[aimed % foes.length].id })
      return
    }
    // By the number on the button: 解围 and 降服 come and go among them.
    if (mode === 'choose' && /^[1-8]$/.test(key)) [...panel.querySelectorAll('.battle-action')].find(button => button.querySelector('.battle-key')?.textContent === key)?.click()
  }

  /** What the player goes in with: how far above them this foe is, what holds them back. */
  function openingWords() {
    const held = (setup.player.ails ?? []).map(ail => ailName(ail.name))
    const out = Math.max(...foesOf(state).map(foe => foe.gap ?? 0)) >= OUT_OF_REACH
    // One there is no running from: the way out is the story's, where the fight leaves that open.
    const stuck = Boolean(refusal(state, { kind: 'flee' }))
    const warned = !out ? '' : !stuck ? t`对手强得不像话，打不过就逃` : forced ? t`对手强得不像话，也逃不掉` : t`对手强得不像话，也逃不掉：撑不住就点上方的「交给剧情」`
    // 开局: what the way in gave or cost, said once before the first blow.
    const opening = setup.opening ?? {}
    const cut = opening.life || Object.keys(opening.lives ?? {}).length
    const won = [opening.first ? t`你抢到了先手` : '', opening.caught ? t`你被打了个措手不及` : '', opening.open ? t`对手露着破绽` : '', opening.boost ? t`你们蓄好了势` : '', cut ? t`对手已经带伤` : '']
    return [warned, ...won, held.length ? t`你带着${held.join(t`、`)}上阵` : ''].filter(Boolean).join(t`。`)
  }

  function close() {
    window.removeEventListener('keydown', onKey, true)
    dialog.close()
    dialog.remove()
  }

  dialog.addEventListener('cancel', event => event.preventDefault())
  dialog.addEventListener('click', event => {
    if (mode === 'target' && event.target.closest('.battle-field') && !event.target.closest('.battle-foe')) goBack()
  })
  window.addEventListener('keydown', onKey, true)
  setSpeed(speed)
  busy = true
  drawFoes()
  drawAll()
  document.body.append(dialog)
  dialog.showModal()
  // Not on the first button: the keys and the buttons both work from here.
  dialog.tabIndex = -1
  dialog.focus()
  enterFight(dialog).then(() => {
    busy = false
    drawPanel()
    if (!actions.length) line.textContent = openingWords()
    if (state.over) showEnd()
    // A 缠斗's QTE, or a 压制's (plans/38), the page was left on.
    else if (qteOf(state)) runHold()
    else if (auto) play(autoCommands(state))
  })
  return { close, showPictures }
}

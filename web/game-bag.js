// @ts-check
// 游戏菜单 (游戏规则, called 行囊 before 2.7.0): the player's side of the sheet: who they are, what they carry, what they are after. Nothing here
// changes the story at once. What is done goes into the turn's operations, shown by the input box, and is settled
// with the next turn (app.js), so a rollback or a branch takes it back like everything else.
import { t } from '/i18n.js'
import { raisedPower, raisesOn, refinedWords, showEvolved, shownName, talentWord } from '/game-raise.js'
import { guardOn, pinnedOf, pinsOf } from '/shared/game/sheet.js'
import { INSIGHT_NEEDS, MAX_PINNED, cleanInsight, pinShown } from '/shared/game/guard.js'

const TABS = () => [['self', t`角色`], ['party', t`队伍`], ['growth', t`成长`], ['bag', t`背包`], ['quests', t`任务`], ['map', t`地图`], ['deeds', t`成就`], ['sound', t`声音`]]
const LAYER_WORDS = () => [['effects', t`音效`], ['ambience', t`环境音`], ['music', t`音乐`]]
const MODE_WORDS = () => [['all', t`列表循环`], ['shuffle', t`随机播放`], ['one', t`单曲循环`]]
const MAX_TRACK = 28 * 1024 * 1024
const EFFECT_WORDS = (energy = '') => ({ heal: t`回血`, energy: energy ? t`回${energy}` : t`回气力`, calm: t`回复理智`, damage: t`攻击`, cure: t`解除异常`, boost: t`增益`, tame: t`收服道具`, gear: t`装备`, teach: t`学会技能（秘籍）`, talent: t`提升资质`, none: t`只有剧情用途` })
const SIZE_WORDS = () => ({ small: t`小`, medium: t`中等`, large: t`大` })
const LURE_WORDS = () => ({ small: '+3', medium: '+6', large: t`必定成功` })
// Things the helper has been asked about on this page: once each.
const asked = new Set()

/**
 * @param deps - { el, api, toast, chat, tab (the page to open on), book, play (web/game-play.js), sound (web/game-sound.js), queue () → the turn's
 *   operations, addOp (op), fill (text), onBook (book), onMusic () (the tracks changed), onClose (), itemPicture (an
 *   item's name → the card's 界面图 of that very name, or '') }
 */
export function openBag({ el, api, toast, chat: firstChat, tab: firstTab = 'self', book: firstBook, play, sound, queue, addOp, fill, onBook, onMusic, onClose, onChat = null, faceFor = null, slab = null, itemPicture = /** @type {(name: string) => string} */ (() => ''), partyBar = () => null, venue = '', localScenes = null, present = null }) {
  let book = firstBook
  let chat = firstChat
  let tab = firstTab
  const body = el('div', { class: 'bag-body' })
  const tabs = el('div', { class: 'bag-tabs', role: 'tablist' })
  const said = (key, fallback) => book.words?.[key] || fallback
  const dialog = el('dialog', { class: 'dialog game-bag', 'aria-label': t`游戏菜单` }, [
    el('button', { type: 'button', class: 'btn small dialog-x', text: t`关闭`, onclick: () => dialog.close() }),
    el('div', { class: 'bag-head' }, [el('h2', { text: t`游戏菜单` }), tabs]),
    body,
    el('p', { class: 'hint bag-foot', text: t`这里做的改动随下一轮一起生效，输入框上方可以取消。` }),
  ])
  const sheet = () => play.sheetFor(chat, book, queue())
  const bound = field => Boolean(book.bindings[field])
  const brokenNote = field => (sheet().broken.includes(field) ? el('p', { class: 'hint warn', text: t`绑定的变量读不出来，显示的是上次的值。` }) : null)
  const act = op => {
    // 进化: what one was, for the page to show beside what it has become.
    const was = op.op === 'form' && op.who && raisesOn(book) ? sheet().party?.find(member => member.name === op.who) : null
    addOp(op)
    render()
    const now = was ? sheet().party?.find(member => member.name === op.who) : null
    if (now && now.form !== was.form) showEvolved(el, { before: was, after: now, book, face: faceFor, word: said('evolve', t`进化`), sound })
  }
  const { growth } = play
  const grows = () => growth.growsOn(book)
  // A 天赋 taken, with its name as the player reads it for the chip by the input box.
  const take = op => act(op.key ? { ...op, label: growth.perkShown(book, op.key)?.name ?? op.key } : op)

  function meter(label, field, most) {
    const value = sheet()[field]
    const input = el('input', { type: 'number', min: 0, max: most, value, 'aria-label': label, class: 'bag-number' })
    input.addEventListener('change', () => act({ op: field, value: Number(input.value) }))
    return el('div', { class: 'bag-row' }, [
      el('div', { class: 'bag-main' }, [
        el('span', { class: 'bag-name', text: label }),
        el('span', { class: 'bag-bar' }, el('i', { style: `width: ${most ? Math.round((value / most) * 100) : 0}%` })),
        bound(field) ? el('span', { class: 'hint', text: t`来自变量 ${book.bindings[field]}` }) : null,
      ]),
      input,
      el('span', { class: 'bag-of', text: `/ ${most}` }),
    ])
  }

  /** What holds the player back: it wears off with the days, and the player can say it is over when the story forgot. */
  function ailRows() {
    const ails = play.ailsOf(sheet())
    return ails.length ? [el('h3', { text: t`状态` }), ...ails.map(ail => el('div', { class: 'bag-thing' }, [
      el('div', { class: 'bag-main' }, [el('span', { class: 'bag-name', text: ail.stacks ? t`${ail.shown} · 第 ${ail.stacks} 层` : ail.shown }), el('span', { class: 'hint', text: ail.by ? t`${ail.effect}，最多还有 ${ail.days} 天；${ail.by}留下的，它的擒技更容易得手，打赢它减一层` : t`${ail.effect}，最多还有 ${ail.days} 天或 ${ail.turns} 轮` })]),
      el('div', { class: 'bag-actions' }, [el('button', { type: 'button', class: 'btn small', text: t`已经好了`, title: t`故事里已经好了，这里解除`, onclick: () => act({ op: 'mend', name: ail.name }) })]),
    ]))] : []
  }

  /** 印记 (plans/29): they do not wear off; how close each is to its bad end. */
  function brandRows() {
    const brands = play.brandsOf(sheet()).filter(item => item.layers || item.falls)
    if (!brands.length) return []
    const meter = (value, most) => el('span', { class: 'bag-bar' }, el('i', { style: `width: ${Math.min(100, Math.round((value / most) * 100))}%` }))
    return [el('h3', { text: t`印记` }), ...brands.map(item => el('div', { class: `bag-thing bag-brand${item.doom ? ' doomed' : ''}` }, [
      el('div', { class: 'bag-main' }, [
        el('span', { class: 'bag-name', text: item.doom ? t`${item.name} · 已入魔` : item.name }),
        el('span', { class: 'bag-brand-row' }, [el('span', { text: t`深 ${item.layers}/${item.most.layers} 层` }), meter(item.layers, item.most.layers)]),
        el('span', { class: 'bag-brand-row' }, [el('span', { text: t`沉沦 ${item.falls}/${item.most.falls} 次` }), meter(item.falls, item.most.falls)]),
        el('span', { class: 'hint', text: item.doom ? t`坏结局的条件已经满足了。` : t`不会随时间消退。输给${item.by.join(t`、`) || t`带擒技的敌人`}会加深；自己放弃挣扎、主动迎合算沉沦。两样都满了就走向坏结局。` }),
      ]),
    ]))]
  }

  /**
   * 压制技 (plans/38): the two carried into a fight, picked from those known; and how far each 擒技 is learned (领悟),
   * at ten it is the player's to turn back (以彼之道). A change goes with the next turn, like everything here.
   */
  function pinRows(now) {
    if (!guardOn(book)) return []
    const known = pinsOf(now, book)
    const carried = pinnedOf(now, book).map(pin => pin.name)
    const plain = book.adult === false
    const EFFECTS = { weaken: t`卸力：它的攻击变弱`, disarm: t`缴械：不能蓄力、没有招式效果`, bind: t`缠缚：隔回合才能动，三层动不了`, sealMoves: t`封穴：封它的擒技、蓄力、招式效果，打完才解`, drain: t`采补：每回合回你的${book.energyName || t`气力`}`, turn: t`倒戈：它可能打到自己人`, counter: t`剑架：它打你时被反震`, mirror: t`以彼之道：用学来的擒技反制` }
    const toggle = name => {
      const next = carried.includes(name) ? carried.filter(item => item !== name) : [...carried, name].slice(-MAX_PINNED)
      act({ op: 'pins', names: next })
    }
    const insight = Object.entries(cleanInsight(now.insight))
    const meter = (value, most) => el('span', { class: 'bag-bar' }, el('i', { style: `width: ${Math.min(100, Math.round((value / most) * 100))}%` }))
    return [
      el('h3', { text: t`压制技（带 ${MAX_PINNED} 个进战斗）` }),
      el('p', { class: 'hint', text: t`敌人护体被打破时，从带着的两个里选一个压制它。` }),
      ...known.map(pin => el('div', { class: `bag-thing bag-pin${carried.includes(pin.name) ? ' on' : ''}` }, [
        el('div', { class: 'bag-main' }, [el('span', { class: 'bag-name', text: pinShown(pin, plain) }), el('span', { class: 'hint', text: EFFECTS[pin.effect] ?? '' })]),
        known.length > MAX_PINNED ? el('div', { class: 'bag-actions' }, [el('button', { type: 'button', class: `btn small${carried.includes(pin.name) ? '' : ' primary'}`, text: carried.includes(pin.name) ? t`卸下` : t`带上`, 'aria-pressed': String(carried.includes(pin.name)), onclick: () => toggle(pin.name) })]) : el('span', { class: 'hint', text: t`带着` }),
      ])),
      ...(insight.length ? [el('h3', { text: t`领悟` }), ...insight.map(([name, points]) => el('div', { class: 'bag-thing bag-insight' }, [
        el('div', { class: 'bag-main' }, [
          el('span', { class: 'bag-name', text: points >= INSIGHT_NEEDS ? t`${name} · 已学会以彼之道` : name }),
          el('span', { class: 'bag-brand-row' }, [el('span', { text: `${points}/${INSIGHT_NEEDS}` }), meter(points, INSIGHT_NEEDS)]),
        ]),
      ]))] : []),
    ]
  }

  // 按角色定开局: a call to the helper on its way.
  let reading = ''
  async function setStart(action) {
    reading = action
    render()
    try {
      const view = await api(`/api/chats/${chat.id}/game/start`, { method: 'POST', body: { action } })
      chat = onChat?.(view) ?? view
      const held = sheet().startPick
      toast(held ? t`开局：${play.START_TIERS()[held.tier]}` : t`开局改回卡上的了`)
    } catch (error) {
      toast(error.message)
    } finally {
      reading = ''
      render()
    }
  }

  /** 按角色定开局: how strong the player starts, and the way to have it read or rolled again while there has been no fight. */
  function startRows(now) {
    const held = now.startPick
    const fought = Boolean(chat.fought) || Object.values(chat.path ?? []).some(node => node.battle)
    if (fought && !held) return []
    // An imported save carries its own progress: no start to change.
    if (chat.path?.[0]?.game && !chat.path[0].game.startPick) return []
    const button = (action, text, title) => el('button', { type: 'button', class: 'btn small', text: reading === action ? t`正在处理…` : text, title, disabled: Boolean(reading), onclick: () => setStart(action) })
    const said = held ? [play.START_TIERS()[held.tier], held.rank].filter(Boolean).join(' · ') : ''
    return [
      el('h3', { text: t`开局` }),
      held ? el('p', { class: 'bag-start' }, [el('b', { text: said }), held.reason ? el('span', { class: 'hint', text: t`：${held.reason}` }) : null]) : el('p', { class: 'hint', text: t`现在用的是卡上的开局。可以让辅助模型读你的角色设定，按你的强弱定等级、属性和技能。` }),
      fought ? el('p', { class: 'hint', text: t`打过仗了，开局不能再改。` }) : el('div', { class: 'bag-actions bag-start-actions' }, held ? [
        button('roll', t`再掷一次`, t`强弱和长短不变，重新掷属性点`),
        button('read', t`重新读角色`, t`辅助模型再读一遍你的角色设定`),
        button('card', t`改回卡上的`, t`用这张卡规则里设的开局`),
      ] : [button('read', t`按我的角色定`, t`辅助模型读你的角色设定和这张卡，定强弱、属性长短和技能，数值由程序掷骰`)]),
      !fought && chat.path.length > 1 ? el('p', { class: 'hint', text: t`故事已经开始了：改开局后，之后加的点、升的级和学会的技能都留着。` }) : null,
    ]
  }

  /**
   * 群像 (plans/30): the story's heroes, the one played first. A switch goes with the next turn, like everything here;
   * the page shows the one switched to at once.
   */
  function heroRows(now) {
    const roster = play.rosterOf(now)
    if (!roster.length) return []
    const where = name => (name === now.hero ? t`正在扮演` : (now.party ?? []).some(member => member.hero && member.name === name) ? t`同行` : t`不在一处`)
    return [
      el('h3', { text: t`主角` }),
      el('div', { class: 'bag-heroes' }, roster.map(name => {
        const who = play.heroSheet(now, book, name)
        return el('div', { class: `bag-hero${name === now.hero ? ' on' : ''}` }, [
          el('b', { class: 'bag-name', text: name }),
          el('span', { class: 'hint', text: [where(name), t`${who.level ?? 1} 级`, play.rankNow(who, book), `${said('life', t`生命`)} ${who.life}/${who.maxLife}`].filter(Boolean).join(' · ') }),
          name === now.hero ? null : el('button', { type: 'button', class: 'btn small', text: t`切换`, title: t`下一轮起扮演${name}`, onclick: () => act({ op: 'hero', name }) }),
        ])
      })),
      el('p', { class: 'hint', text: t`下面是${now.hero}的面板。切换随下一轮生效：那一轮起写${now.hero}这条线。` }),
    ]
  }

  function selfPage() {
    const now = sheet()
    return [
      ...heroRows(now),
      meter(said('life', t`生命`), 'life', now.maxLife),
      brokenNote('life'),
      now.sanity === undefined ? null : meter(t`理智`, 'sanity', now.maxSanity),
      brokenNote('sanity'),
      ...play.strainOf(now).map(text => el('p', { class: 'hint', text })),
      bound('energy') || book.level === 'full' ? meter(book.energyName || t`气力`, 'energy', now.maxEnergy) : null,
      brokenNote('energy'),
      // Money is the card's own: one kind, or two (银两 and 灵石), each by the card's name for it.
      ...['money', 'money2'].map(field => (bound(field) ? el('div', { class: 'bag-row bag-money' }, [el('span', { class: 'bag-name', text: said(field, field === 'money' ? t`金钱` : t`第二种钱`) }), el('b', { text: String(now[field] ?? 0) }), el('span', { class: 'hint', text: t`来自变量 ${book.bindings[field]}` })]) : null)),
      brokenNote('money'),
      brokenNote('money2'),
      book.level === 'full' ? el('div', { class: 'bag-row' }, [
        el('span', { class: 'bag-name', text: [t`等级 ${now.level}`, play.rankNow(now, book)].filter(Boolean).join(' · ') }),
        bound('rank') || bound('level') ? el('span', { class: 'hint', text: t`来自变量 ${book.bindings.rank ?? book.bindings.level}` }) : el('span', { class: 'hint', text: `${said('experience', t`经验`)} ${now.experience ?? 0} / ${play.levelNeeds(now.level, book)}` }),
      ]) : null,
      growth.levelLine(now, book) ? el('p', { class: 'hint', text: growth.levelLine(now, book) }) : null,
      brokenNote('rank'),
      ...ailRows(),
      ...brandRows(),
      ...pinRows(now),
      el('h3', { text: now.points ? t`属性（还有 ${now.points} 点可加）` : t`属性` }),
      el('div', { class: 'bag-stats' }, play.attributesOf(now).map(item => el('div', { class: 'bag-stat' }, [
        el('span', { text: item.name }),
        el('b', { text: String(item.value) }),
        el('span', { class: 'hint', text: item.modifier < 0 ? `−${-item.modifier}` : `+${item.modifier}` }),
        now.points ? el('button', { type: 'button', class: 'btn small', text: '+', 'aria-label': t`加到${item.name}`, onclick: () => act({ op: 'point', id: item.id }) }) : null,
      ]))),
      ...(grows() ? growth.practiceRows(now, book).map(item => el('p', { class: 'hint', text: t`${item.name}历练 ${item.held}/${item.needs}：检定成功会涨，攒满 +1` })) : []),
      grows() && book.growth?.power ? el('div', { class: 'bag-row' }, [el('span', { class: 'bag-name', text: t`战力` }), el('b', { text: String(raisesOn(book) ? raisedPower(now, book) : growth.powerOf(now, book)) })]) : null,
      now.skills.length ? el('h3', { text: said('skill', t`技能`) }) : null,
      ...(now.skills.length && grows() ? growth.skillRows(el, now, play.withOwn(book, now)) : [now.skills.length ? el('p', { text: now.skills.join(t`、`) }) : null]),
      ...(localScenes ? [] : startRows(now)),
      ...growth.perkSection({ el, who: now, book, seed: chat.id, word: said('perk', t`天赋`), act: take }),
      ...growth.formSection({ el, who: now, sheet: now, book, act, face: faceFor }),
      ...(present ? [] : growth.gearSection({ el, who: now, sheet: now, book, act })),
    ]
  }

  /**
   * 队伍: who fights beside the player (出战, three at most, in this order) and who travels with them but sits a fight
   * out (待命). Changes go with the next turn like everything else here, and the next fight is fought by them already.
   */
  function partyPage() {
    const now = sheet()
    const party = now.party ?? []
    const fielded = play.fieldedOf(now)
    const resting = party.filter(member => !fielded.includes(member))
    // Where the card keeps a table of the party, who has not joined is who is in it and not here; a companion the story
    // never came to (the starters not picked) is nobody to bring in.
    const missing = play.leftOut(now, book, chat.path.findLast(node => node.role === 'assistant')?.state)
    const known = missing ?? Object.keys(book.companions ?? {}).filter(name => ![...party, ...(now.box ?? [])].some(member => member.name === name))
    const full = fielded.length >= play.MAX_FIELDED
    // 入队 on a card with a venue: only whom the venue lets (shared/sim/house.js partyBar), and the turn on the server goes by the same.
    const bar = partyBar()
    const place = venue || t`店里`
    const barWords = (why, name) => (why === 'left' ? t`${name}已经被你请走了，要先在经营里请回来`
      : why === 'run' ? t`${name}押货在外，回来以后才能上场`
      : why === 'held' ? t`${name}被扣着，救回来以后才能上场`
      : why === 'beast' ? t`${name}是${place}养的，不进队伍：开打前在「带谁去」里挑上 TA`
      : t`${name}不是${place}的伙计，进不了队伍：先在经营里把 TA 招进来`)
    /** Tried on the sheet as it stands first: a name can be another the card has for someone. */
    const join = name => {
      const op = { op: 'party', act: 'join', name }
      const stop = bar ? play.applyOps(now, book, [op], { bar }).barred[0] : null
      if (stop) toast(barWords(stop.why, stop.name))
      else act(op)
    }
    const benched = member => (bar && !member.hero && ['left', 'run', 'held'].includes(bar(member.name)) ? bar(member.name) : '')
    const memberCard = (member, fighting) => {
      const stats = play.attributesOf({ ...member, named: now.named })
      const at = fielded.indexOf(member)
      return el('div', { class: `bag-member${member.hurt ? ' hurt' : ''}` }, [
        el('div', { class: 'bag-member-head' }, [
          el('b', { class: 'bag-name', text: member.name }),
          el('span', { class: 'hint', text: [member.hero ? t`主角` : '', t`${member.level} 级`, `${said('life', t`生命`)} ${member.life}/${member.maxLife}`, member.hurt ? t`负伤` : '', benched(member) === 'run' ? t`押货在外` : benched(member) === 'held' ? t`被扣着` : benched(member) === 'left' ? t`已经请走` : ''].filter(Boolean).join(' · ') }),
          el('span', { class: 'bag-actions' }, [
            fighting && at > 0 ? el('button', { type: 'button', class: 'btn small', text: t`前移`, onclick: () => act({ op: 'party', act: 'up', name: member.name }) }) : null,
            fighting ? el('button', { type: 'button', class: 'btn small', text: t`待命`, onclick: () => act({ op: 'party', act: 'bench', name: member.name }) }) : null,
            !fighting && member.bench && !member.hurt ? el('button', { type: 'button', class: 'btn small', text: t`出战`, disabled: full || Boolean(benched(member)), title: benched(member) ? barWords(benched(member), member.name) : full ? t`出战最多 ${play.MAX_FIELDED} 人，先让一个人待命` : '', onclick: () => act({ op: 'party', act: 'field', name: member.name }) }) : null,
            member.hurt ? el('button', { type: 'button', class: 'btn small', text: t`已经好了`, title: t`故事里伤已经好了，让${member.name}能上场`, onclick: () => act({ op: 'party', act: 'back', name: member.name }) }) : null,
            member.hero ? el('button', { type: 'button', class: 'btn small', text: t`切换`, title: t`下一轮起扮演${member.name}`, onclick: () => act({ op: 'hero', name: member.name }) }) : null,
            el('button', { type: 'button', class: 'btn small', text: member.hero ? t`分开` : t`离队`, title: member.hero ? t`${member.name}离开队伍，走自己那条线` : '', onclick: () => act({ op: 'party', act: 'leave', name: member.name }) }),
          ]),
        ]),
        el('div', { class: 'bag-stats' }, stats.map(item => el('div', { class: 'bag-stat' }, [
          el('span', { text: item.name }),
          el('b', { text: String(item.value) }),
          el('span', { class: 'hint', text: item.modifier < 0 ? `−${-item.modifier}` : `+${item.modifier}` }),
          member.points ? el('button', { type: 'button', class: 'btn small', text: '+', 'aria-label': t`给${member.name}加到${item.name}`, onclick: () => act({ op: 'point', id: item.id, who: member.name }) }) : null,
        ]))),
        el('p', { class: 'hint', text: [member.skills.length ? t`${said('skill', t`技能`)}：${member.skills.map(name => (grows() ? growth.skillShown(name, member.mastery?.[name]) : name)).join(t`、`)}` : '', member.points ? t`还有 ${member.points} 点可加` : '', `${said('experience', t`经验`)} ${member.experience ?? 0} / ${play.levelNeeds(member.level, book)}`].filter(Boolean).join(' · ') }),
        ...(traitOf => (traitOf ? [el('p', { class: 'hint', title: traitOf.note, text: t`特性「${traitOf.name}」：${traitOf.text}` })] : []))(growth.fighterShown(book, member.name)?.trait),
        growth.bondLine(member, book) ? el('p', { class: 'hint', text: growth.bondLine(member, book) }) : null,
        ...growth.formSection({ el, who: member, sheet: sheet(), book, act, name: member.name, face: faceFor }),
        ...growth.gearSection({ el, who: member, sheet: sheet(), book, act, name: member.name }),
        // Their 天赋: chosen for them unless the card leaves it to the player, who then chooses here.
        ...(growth.perksOn(book) && ((member.perks ?? []).length || growth.perksOwed(member, book) || growth.bigsOwed(member, book)) ? growth.perkSection({ el, who: member, book, seed: chat.id, word: said('perk', t`天赋`), act: take, name: member.name }) : []),
      ])
    }
    // 群像: the other heroes, elsewhere: met up with in the story, they join with all they have.
    const apart = Object.keys(now.heroes ?? {})
    const joining = [
      apart.length ? el('h3', { text: t`其他主角` }) : null,
      ...apart.map(name => el('div', { class: 'bag-row' }, [
        el('span', { class: 'bag-name', text: name }),
        el('span', { class: 'hint', text: t`不在一处。故事里汇合时会自动入队（带着自己的等级、本事和行囊），也可以现在就汇合` }),
        el('button', { type: 'button', class: 'btn small', text: t`汇合`, onclick: () => act({ op: 'party', act: 'join', name }) }),
      ])),
      known.length ? el('h3', { text: t`还没入队` }) : null,
      ...known.map(name => el('div', { class: 'bag-row' }, [
        el('span', { class: 'bag-name', text: name }),
        el('span', { class: 'hint', text: bar?.(name) ? barWords(bar(name), name) : missing ? t`卡的变量里有，队伍里没有：多半是回复漏写了` : t`故事里加入时会自动入队，也可以现在就加` }),
        el('button', { type: 'button', class: 'btn small', text: t`入队`, disabled: Boolean(bar?.(name)), onclick: () => join(name) }),
      ])),
    ]
    // 养成: they are looked after in the 随身册, which has room for them all.
    if (raisesOn(book) && book.level === 'full') {
      const name = book.growth.slabName || t`随身册`
      return [
        el('p', { class: 'hint', text: t`每一只都有自己的等级和经验：出战的得全部，待命的得一半，被打倒的减半；等级比你低的学得快。` }),
        el('div', { class: 'raise-row' }, party.map(member => el('div', { class: 'raise-chip', title: `${shownName(member, book)} Lv.${member.level}` }, [faceFor?.(shownName(member, book)) || faceFor?.(member.name) ? el('img', { src: faceFor(shownName(member, book)) || faceFor(member.name), alt: '' }) : null, el('b', { text: shownName(member, book) }), el('small', { text: `Lv.${member.level}` }), el('button', { type: 'button', class: 'btn small', text: t`离队`, 'aria-label': t`让${shownName(member, book)}离队`, onclick: () => { dialog.close(); slab?.()?.release(member.name) } })]))),
        el('p', {}, el('button', { type: 'button', class: 'btn primary', text: t`打开${name}`, onclick: () => { dialog.close(); slab?.()?.open() } })),
        el('p', { class: 'hint', text: t`${name}管出战、寄养、${said('evolve', t`进化`)}和图鉴。正文边上的圆印也能打开它；右键圆印收起来，点这里会再放出来。` }),
        ...joining,
        // Only those the card knows: one it does not would be a name with nothing to it.
        missing ? el('p', { class: 'hint', text: t`故事里收服、过户的会自动入队。` }) : adder(t`名字`, t`让谁入队`, who => (play.knowsOf(book, who) ? join(who) : toast(t`同伴和敌人图鉴里没有「${who}」`))),
      ]
    }
    return [
      el('p', { class: 'hint', text: t`出战的人和你一起上场，最多 ${play.MAX_FIELDED} 人，按这里的顺序排。待命的人跟着走，但不上场。` }),
      book.level === 'full' ? null : el('p', { class: 'hint warn', text: t`这张卡的规则没开「完整」，没有战斗，这一页暂时用不上。` }),
      el('h3', { text: t`出战（${fielded.length}/${play.MAX_FIELDED}）` }),
      ...(fielded.length ? fielded.map(member => memberCard(member, true)) : [el('p', { class: 'hint', text: t`现在只有你一个人上场。` })]),
      resting.length ? el('h3', { text: t`待命` }) : null,
      ...resting.map(member => memberCard(member, false)),
      ...joining,
      party.length || known.length ? null : el('p', { class: 'hint', text: t`这张卡还没有同伴。可以在角色卡的「游戏规则」里加；故事里有人入队时，也会自动加进来。` }),
      bar ? el('p', { class: 'hint', text: t`这张卡开着模拟经营：只有${place}的伙计能入队，被请走的、押货在外的、被扣着的不行。` }) : null,
      adder(t`名字`, t`让谁入队`, join),
    ]
  }

  async function saveEffect(name, effect) {
    const items = { ...book.items }
    if (effect) items[name] = effect
    else delete items[name]
    book = await api(`/api/cards/${chat.cardId}/game`, { method: 'PUT', body: { items } })
    onBook(book)
    render()
  }

  function effectPicker(thing) {
    const set = book.items[thing.name] ?? null
    const guessed = play.effectOf(book, thing.name)
    const { tame, talent, ...plain } = EFFECT_WORDS(book.energyName)
    const words = { ...plain, ...(book.tame || set?.type === 'tame' ? { tame } : {}), ...(raisesOn(book) || set?.type === play.TALENT ? { talent } : {}) }
    const kind = el('select', { 'aria-label': t`${thing.name}的效果` }, [
      el('option', { value: '', text: guessed && !set ? t`按名字猜：${words[guessed.type]}` : t`未设定效果`, selected: !set }),
      ...Object.entries(words).map(([value, text]) => el('option', { value, text, selected: value === set?.type })),
    ])
    const size = el('select', { 'aria-label': t`${thing.name}的强度`, hidden: !set?.size }, Object.entries(set?.type === 'tame' ? LURE_WORDS() : SIZE_WORDS()).map(([value, text]) => el('option', { value, text, selected: value === (set?.size ?? 'medium') })))
    // 秘籍: the skill it teaches, and what that skill does in a fight (as the name says, unless picked).
    const teaches = set?.type === play.TEACH
    const skill = el('input', { type: 'text', maxlength: 40, value: teaches ? set.skill : '', placeholder: t`学会的技能`, 'aria-label': t`${thing.name}教会的技能`, hidden: !teaches })
    const skillKind = el('select', { 'aria-label': t`${thing.name}教会的技能的效果`, hidden: !teaches }, [
      el('option', { value: '', text: t`效果按名字猜`, selected: !set?.kind }),
      ...Object.entries(growth.KIND_NAMES()).map(([value, text]) => el('option', { value, text, selected: value === set?.kind })),
    ])
    const taught = () => ({ type: play.TEACH, skill: skill.value.trim() || play.teachGuess(thing.name) || thing.name, ...(skillKind.value ? { kind: skillKind.value } : {}) })
    const change = () => saveEffect(thing.name, kind.value === 'gear' ? { type: 'gear', ...(set?.type === 'gear' ? set : {}) } : kind.value === play.TEACH ? taught() : kind.value ? { type: kind.value, size: size.value } : null).catch(error => toast(error.message))
    kind.addEventListener('change', change)
    size.addEventListener('change', change)
    skill.addEventListener('change', change)
    skillKind.addEventListener('change', change)
    return el('span', { class: 'bag-effect' }, [kind, size, skill, skillKind])
  }

  /** 装备: where a thing is worn, how rare it is and what it does, for one set to be gear. */
  function gearPicker(thing) {
    const set = book.items[thing.name]
    const put = change => saveEffect(thing.name, { ...set, ...change }).catch(error => toast(error.message))
    return el('span', { class: 'bag-effect bag-gear' }, growth.gearPickers({ el, name: thing.name, set, book, put }))
  }

  /** 装备 / 卸下 the player's own, from the bag: as the 「角色」 page would, without going there. */
  function wearButton(thing) {
    const move = growth.wearMove(sheet(), book, thing.name)
    if (!move) return null
    if (move.op === 'unequip') return el('button', { type: 'button', class: 'btn small', text: t`卸下`, title: t`从${growth.PLACE_WORDS(book)[move.slot]}卸下来`, onclick: () => act({ op: 'unequip', slot: move.slot }) })
    const title = !move.spare ? t`都在同伴身上，先在「队伍」页卸下来` : move.replaces ? t`换下「${move.replaces}」` : t`装到${growth.PLACE_WORDS(book)[move.slot]}`
    return el('button', { type: 'button', class: 'btn small primary', text: t`装备`, disabled: !move.spare, title, onclick: () => act({ op: 'equip', name: thing.name, slot: move.slot }) })
  }

  // Who was picked last for each 资质道具: the page is drawn anew after a use, and the next is most likely for the same one.
  const refining = new Map()
  /** 资质道具: who it is used on, of those it would do something for, and the button that does. */
  function refineActions(thing) {
    const who = play.refinable(sheet(), book)
    const pick = el('select', { 'aria-label': t`${thing.name}给谁用`, disabled: !who.length }, who.length ? who.map(member => el('option', { value: member.name, text: t`${shownName(member, book)}（${talentWord(member.talent)}）`, selected: member.name === refining.get(thing.name) })) : [el('option', { value: '', text: t`没有能提升的` })])
    pick.addEventListener('change', () => refining.set(thing.name, pick.value))
    const use = () => {
      const was = who.find(member => member.name === pick.value)
      if (!was) return
      act({ op: 'use', name: thing.name, who: was.name, label: shownName(was, book) })
      const now = [...(sheet().party ?? []), ...(sheet().box ?? [])].find(member => member.name === was.name)
      if (now && now.talent !== was.talent) toast(refinedWords(was, now, book))
    }
    return [pick, el('button', { type: 'button', class: 'btn small primary', text: t`使用`, disabled: !who.length, onclick: use })]
  }

  function thingRow(thing) {
    const effect = play.effectOf(book, thing.name)
    const usable = play.usableNow(effect)
    const full = usable && play.nothingToRestore(effect, sheet())
    // 界面图: the card's picture of this very item, beside its name; none, the row as ever.
    const picture = itemPicture(thing.name)
    const name = el('span', { class: 'bag-name', text: thing.count > 1 ? `${thing.name} ×${thing.count}` : thing.name })
    return el('div', { class: effect?.type === 'gear' ? 'bag-thing gear' : 'bag-thing' }, [
      el('div', { class: 'bag-main' }, [
        picture ? el('span', { class: 'bag-titled' }, [el('img', { class: 'bag-icon', src: picture, alt: '', loading: 'lazy', decoding: 'async' }), name]) : name,
        thing.note ? el('span', { class: 'hint', text: thing.note }) : null,
        localScenes ? null : effectPicker(thing),
        effect?.type === 'tame' ? el('span', { class: 'hint', text: t`打赢以后收服时用，成不成都会用掉` }) : null,
        effect?.type === play.TEACH ? el('span', { class: 'hint', text: t`用了就学会${said('skill', t`技能`)}「${effect.skill}」，${thing.name}用掉` }) : null,
        effect?.type === play.TALENT ? el('span', { class: 'hint', text: raisesOn(book) ? t`给一只同伴用，资质提升一档，最高绝世，${thing.name}用掉` : t`这张卡的「养成」关着，用不了` }) : null,
        !localScenes && effect?.type === 'gear' ? gearPicker(thing) : null,
        effect?.type === 'gear' ? el('span', { class: 'hint', text: grows() ? t`${growth.gearText(book, thing.name)}。给同伴装上在「队伍」页。` : t`${growth.gearText(book, thing.name)}。这张卡的「成长」关着，装备不起作用。` }) : null,
      ]),
      el('div', { class: 'bag-actions' }, [
        wearButton(thing),
        ...(effect?.type === play.TALENT && raisesOn(book) ? refineActions(thing) : []),
        usable ? el('button', { type: 'button', class: 'btn small primary', text: t`使用`, disabled: full, title: full ? (effect.type === 'cure' ? t`现在没有要解除的状态` : effect.type === play.TEACH ? t`已经会「${effect.skill}」了` : t`已经是满的，用了也是浪费`) : '', onclick: () => act({ op: 'use', name: thing.name }) }) : null,
        el('button', { type: 'button', class: 'btn small', text: t`写进行动`, title: t`把它填进输入框，让故事里用上`, onclick: () => { dialog.close(); fill(t`使用${thing.name}`) } }),
        el('button', { type: 'button', class: 'btn small', text: '−', title: t`从背包里减一个`, 'aria-label': t`减少${thing.name}`, onclick: () => act({ op: 'lose', name: thing.name, count: 1 }) }),
      ]),
    ])
  }

  function adder(placeholder, label, add) {
    const input = el('input', { type: 'text', placeholder, 'aria-label': placeholder, maxlength: 40 })
    const go = () => {
      const name = input.value.trim()
      if (name) add(name)
    }
    input.addEventListener('keydown', event => {
      if (event.key === 'Enter') go()
    })
    return el('div', { class: 'bag-add' }, [input, el('button', { type: 'button', class: 'btn small', text: label, onclick: go })])
  }

  function bagPage() {
    const { things } = sheet()
    return [
      brokenNote('things'),
      bound('things') ? el('p', { class: 'hint', text: t`来自变量 ${book.bindings.things}` }) : null,
      things.length ? null : el('p', { class: 'hint', text: t`背包是空的。` }),
      ...things.map(thingRow),
      adder(t`漏记的东西`, t`添加`, name => act({ op: 'gain', name, count: 1 })),
    ]
  }

  function questRow(item) {
    const open = item.status === 'new' && !bound('quests')
    return el('div', { class: `bag-thing quest-${item.status}` }, [
      el('div', { class: 'bag-main' }, [el('span', { class: 'bag-name', text: item.title }), item.note ? el('span', { class: 'hint', text: item.note }) : null]),
      open ? el('div', { class: 'bag-actions' }, [
        el('button', { type: 'button', class: 'btn small', text: t`完成`, onclick: () => act({ op: 'quest', name: item.title, status: 'done' }) }),
        el('button', { type: 'button', class: 'btn small', text: t`失败`, onclick: () => act({ op: 'quest', name: item.title, status: 'failed' }) }),
      ]) : null,
    ])
  }

  function questsPage() {
    const { quests } = sheet()
    const active = quests.filter(item => item.status === 'new')
    const done = quests.filter(item => item.status === 'done')
    const failed = quests.filter(item => item.status === 'failed')
    const fold = (title, list) => (list.length ? el('details', { class: 'bag-quest-fold' }, [
      el('summary', { text: `${title} (${list.length})` }),
      el('div', { class: 'bag-quest-list' }, list.map(questRow)),
    ]) : null)
    return [
      brokenNote('quests'),
      bound('quests') ? el('p', { class: 'hint', text: t`这张卡自己记任务（变量 ${book.bindings.quests}），这里只看。` }) : null,
      quests.length ? null : el('p', { class: 'hint', text: t`还没有任务。` }),
      ...(active.length ? [el('h3', { text: t`进行中` }), ...active.map(questRow)] : quests.length ? [el('p', { class: 'hint', text: t`暂无进行中的任务。` })] : []),
      fold(t`已完成`, done),
      fold(t`已失败`, failed),
      bound('quests') ? null : adder(t`漏记的任务`, t`添加`, name => act({ op: 'quest', name, status: 'new' })),
    ]
  }

  // A card's scenes, for the pictures: read when the map is first opened.
  let scenes = localScenes

  function placeCard(place, here) {
    const picture = localScenes && place.scene?.src ? el('img', { src: place.scene.src, alt: '', loading: 'lazy' }) : place.scene?.file ? el('img', { src: `/api/scenes/${chat.cardId}/${place.scene.file}`, alt: '', loading: 'lazy' }) : el('span', { class: 'map-blank', 'aria-hidden': 'true', text: place.name.slice(0, 1) })
    const go = () => {
      dialog.close()
      fill(t`前往${place.name}`)
    }
    return el('button', { type: 'button', class: `map-place${here ? ' here' : ''}`, disabled: here, title: here ? t`你在这里` : t`把「前往${place.name}」填进输入框`, onclick: go }, [
      picture,
      el('span', { class: 'map-name', text: place.name }),
      el('span', { class: 'hint', text: here ? t`你在这里` : place.visits > 1 ? t`来过 ${place.visits} 次` : '' }),
    ])
  }

  function mapPage() {
    if (!scenes) {
      api(`/api/cards/${chat.cardId}/scenes`).then(view => view.scenes, () => []).then(list => {
        scenes = list
        if (dialog.open && tab === 'map') render()
      })
      return []
    }
    const { places, here } = play.visitedPlaces(chat.path, scenes)
    if (!places.length) return [el('p', { class: 'hint', text: t`还没有记下去过的地方。回复写明地点后，这里就会有。` })]
    return [el('div', { class: 'map-grid' }, places.map(place => placeCard(place, place.key === here)))]
  }

  function deedsPage() {
    const tally = play.tallyOf(chat.path)
    const words = play.achievementWords()
    const row = item => {
      const reached = tally[item.counts] >= item.need
      const [name, how] = words[item.id]
      return el('div', { class: `bag-row deed${reached ? ' reached' : ''}` }, [
        el('span', { class: 'deed-mark', 'aria-hidden': 'true', text: reached ? '★' : '☆' }),
        el('div', { class: 'bag-main' }, [el('span', { class: 'bag-name', text: name }), el('span', { class: 'hint', text: how })]),
        el('span', { class: 'hint', text: reached ? t`已达成` : item.need > 1 ? `${tally[item.counts]} / ${item.need}` : '' }),
      ])
    }
    return [
      el('p', { class: 'hint', text: t`这条故事线上做到的事：${play.reachedBy(tally).length} / ${play.ACHIEVEMENTS.length}。回退或走另一条分支时跟着变。` }),
      ...play.ACHIEVEMENTS.map(row),
    ]
  }

  // The player's tracks: read when the page is first opened.
  let tracks = null

  function useChoices(value) {
    const places = play.visitedPlaces(chat.path, []).places.map(place => place.name)
    const list = [['story', t`故事`], ['battle', t`战斗`], ...places.map(name => [name, name])]
    if (value && !list.some(([key]) => key === value)) list.push([value, value])
    return list.map(([key, text]) => el('option', { value: key, text, selected: key === value }))
  }

  function trackRow(track) {
    const use = el('select', { 'aria-label': t`${track.name}用在哪里` }, useChoices(track.use))
    use.addEventListener('change', () => api(`/api/cards/${chat.cardId}/music/${track.id}`, { method: 'PUT', body: { use: use.value } }).then(next => {
      Object.assign(track, next)
      onMusic()
    }, error => toast(error.message)))
    const remove = () => api(`/api/cards/${chat.cardId}/music/${track.id}`, { method: 'DELETE' }).then(() => {
      tracks = tracks.filter(item => item !== track)
      onMusic()
      render()
    }, error => toast(error.message))
    return el('div', { class: 'bag-thing' }, [
      el('div', { class: 'bag-main' }, [el('span', { class: 'bag-name', text: track.name }), use]),
      el('button', { type: 'button', class: 'btn small', text: t`删除`, onclick: remove }),
    ])
  }

  function pickTrack(input) {
    const file = input.files[0]
    input.value = ''
    if (!file) return
    if (file.size > MAX_TRACK) return toast(t`文件太大，音乐不能超过 28 MB`)
    const reader = new FileReader()
    reader.onload = () => api(`/api/cards/${chat.cardId}/music`, { method: 'POST', body: { name: file.name.replace(/\.[^.]+$/, ''), use: 'story', data: reader.result } }).then(track => {
      tracks = [...tracks, track]
      // Music is off until there is some: the player has just asked for it.
      if (!sound.prefs().music) sound.setPrefs({ music: 0.6 })
      onMusic()
      render()
    }, error => toast(error.message))
    reader.readAsDataURL(file)
  }

  function soundPage() {
    if (!sound) return [el('p', { class: 'hint', text: t`这个页面放不了声音。` })]
    if (!tracks) {
      api(`/api/cards/${chat.cardId}/music`).then(view => view.tracks, () => []).then(list => {
        tracks = list
        if (dialog.open && tab === 'sound') render()
      })
      return []
    }
    const prefs = sound.prefs()
    const master = el('input', { type: 'checkbox', checked: prefs.on, 'aria-label': t`声音` })
    master.addEventListener('change', () => {
      sound.setPrefs({ on: master.checked })
      render()
    })
    const slider = ([layer, label]) => {
      const input = el('input', { type: 'range', min: 0, max: 100, value: Math.round(prefs[layer] * 100), 'aria-label': label, disabled: !prefs.on })
      input.addEventListener('input', () => sound.setPrefs({ [layer]: Number(input.value) / 100 }))
      if (layer === 'effects') input.addEventListener('change', () => sound.play('hit'))
      return el('div', { class: 'bag-row' }, [el('span', { class: 'bag-name', text: label }), input])
    }
    const file = el('input', { type: 'file', accept: 'audio/*', hidden: true })
    file.addEventListener('change', () => pickTrack(file))
    const mode = el('select', { 'aria-label': t`播放方式` }, MODE_WORDS().map(([key, text]) => el('option', { value: key, text, selected: key === prefs.musicMode })))
    mode.addEventListener('change', () => sound.setPrefs({ musicMode: mode.value }))
    const skip = el('button', { type: 'button', class: 'btn small', text: t`下一首`, onclick: () => sound.skip() })
    return [
      el('label', { class: 'bag-row' }, [master, el('span', { class: 'bag-name', text: t`打开声音` })]),
      ...LAYER_WORDS().map(slider),
      el('p', { class: 'hint', text: t`环境音和音乐只在视觉小说里响，朗读时自动压低。` }),
      el('h3', { text: t`背景音乐` }),
      el('p', { class: 'hint', text: t`用你自己的音乐文件，只存在这张卡下面，不随卡导出。` }),
      ...tracks.map(trackRow),
      tracks.length > 1 && el('div', { class: 'bag-row' }, [el('span', { class: 'bag-name', text: t`播放方式` }), mode, skip]),
      tracks.length > 1 && el('p', { class: 'hint', text: t`用在同一处的几首排成一个歌单，按这里选的方式接着放。` }),
      file,
      el('button', { type: 'button', class: 'btn small', text: t`上传音乐`, onclick: () => file.click() }),
    ]
  }

  function render() {
    // 成长 has a page of its own only where the card counts it.
    if (tab === 'growth' && !grows()) tab = 'self'
    const pages = TABS().filter(([key]) => !localScenes || key !== 'sound').filter(([key]) => key !== 'growth' || grows())
    // The embedded menu can give the player's existing equipment controls their own page.
    const now = present ? sheet() : null
    const equipment = present ? growth.gearSection({ el, who: now, sheet: now, book, act }) : []
    if (equipment.length) pages.splice(1, 0, ['gear', t`装备`])
    else if (tab === 'gear') tab = 'self'
    tabs.replaceChildren(...pages.map(([key, label]) => el('button', {
      type: 'button', role: 'tab', 'aria-selected': String(key === tab), class: key === tab ? 'on' : '',
      text: key === 'party' ? said('party', label) : key === 'bag' ? said('bag', label) : label,
      onclick: () => { tab = key; render() },
    })))
    const growthPage = () => growth.growthPage({ el, sheet: sheet(), book, path: chat.path, go: next => { tab = next; render() } })
    const page = { self: selfPage, gear: () => equipment, party: partyPage, growth: growthPage, bag: bagPage, quests: questsPage, map: mapPage, deeds: deedsPage, sound: soundPage }[tab]
    body.replaceChildren(...page().filter(Boolean))
    present?.({ dialog, body, tabs, tab, keys: pages.map(([key]) => key), now })
    if (!localScenes && tab === 'bag') sortThings()
  }

  /** Things nobody has said anything about: the helper looks at them once, in one go. A failure only leaves the names to go by. */
  function sortThings() {
    const unknown = sheet().things.filter(thing => !book.items[thing.name] && !asked.has(`${chat.cardId}:${thing.name}`))
    if (!unknown.length) return
    unknown.forEach(thing => asked.add(`${chat.cardId}:${thing.name}`))
    api(`/api/chats/${chat.id}/game/things`, { method: 'POST', body: { things: unknown.map(({ name, note }) => ({ name, note })) } }).then(next => {
      book = next
      onBook(next)
      if (dialog.open) render()
    }).catch(error => {
      // Kept from the ChatGPT plan by its switch: asked again once it may be.
      if (error.code === 'chatgpt_not_allowed') unknown.forEach(thing => asked.delete(`${chat.cardId}:${thing.name}`))
    })
  }

  dialog.addEventListener('close', () => {
    dialog.remove()
    onClose()
  })
  document.body.append(dialog)
  render()
  dialog.showModal()
  // The chat's variables changed while it is open (a card's own page, a script): drawn again from them as they are now.
  return {
    refresh(next) {
      if (!dialog.open) return
      if (next?.id === chat.id) chat = next
      render()
    },
  }
}

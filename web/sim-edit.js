// 经营编辑器 (docs/2026-12-15_模拟经营重设计 第 8.5 节): everything a card's venue has, a page to each kind (场地、物品、伙计、
// 阵营、事件、结局), each a list to add to, change and take from, with a model to write a page on request; and 模拟检查,
// which plays the venue through two hundred times here on the page. 创作角色卡's plan and a card's 模拟经营 window open the
// same one. What is edited is the caller's own copy of the book: nothing is kept until it is handed back (`onSave`).
// Runs on old WebViews too: no ??=, no \p{}.
import { t, zh } from '/i18n.js'
import { ITEM_TIERS, SLOT_KINDS, cleanSimBook } from '/shared/sim/archetypes.js'
import { MAX_KEEPERS, SIM_STATS } from '/shared/sim/crew.js'
import { SEASONS, SIM_EFFECT_IDS, SIM_SIZES, moneyShown } from '/shared/sim/effects.js'
import { ENDING_KINDS, PLAIN_ENDING } from '/shared/sim/endings.js'
import { simulateEconomy } from '/shared/sim/engine.js'
import { CALENDAR_KINDS } from '/shared/sim/calendar.js'
import { CHARM_IDS } from '/shared/sim/gear.js'
import { EVENT_DCS, EVENT_EFFECTS, EVENT_KINDS, EVENT_RISKS } from '/shared/sim/events.js'
import { tierNames } from '/sim-tastes.js'
import { HAULS, LOADS } from '/shared/sim/shadow.js'
import { GIVES, STANDS } from '/shared/sim/sides.js'
import { TRIAL_RUNS, simProblems, tally, trialGames } from '/shared/sim/trial.js'

const ICON_CLOSE = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="m5 5 10 10M15 5 5 15" stroke="currentColor" stroke-width="1.8" fill="none" stroke-linecap="round"/></svg>'

const SIZE_WORDS = () => ({ small: t`小`, medium: t`中`, large: t`大` })
const STAT_WORDS = () => ({ craft: t`手艺`, host: t`待客`, arms: t`武艺`, wits: t`机灵` })
const SLOT_WORDS = () => ({ grow: t`培育`, craft: t`工坊`, service: t`营业`, guard: t`护院`, intel: t`打探`, train: t`练功`, store: t`存放`, forge: t`打造`, pen: t`养活物` })
const TIER_WORDS = () => ({ cheap: t`便宜`, normal: t`普通`, fine: t`上等`, rare: t`珍贵` })
const ITEM_WORDS = () => ({ crop: t`原料`, product: t`成品`, pawn: t`当品` })
const RISK_WORDS = () => ({ safe: t`稳妥`, risky: t`有风险`, gamble: t`豪赌` })
const DC_WORDS = () => ({ easy: t`容易`, normal: t`普通`, hard: t`难` })
const EVENT_WORDS = () => ({ daily: t`日常`, guest: t`来客`, faction: t`阵营`, crisis: t`麻烦`, story: t`一条线上的` })
const ENDING_WORDS = () => ({ venue: t`店的结局`, hidden: t`隐藏结局`, bad: t`坏结局`, bond: t`两个人的结局` })
const SEASON_WORDS = () => ({ spring: t`春`, summer: t`夏`, autumn: t`秋`, winter: t`冬` })
const BONUS_WORDS = () => ({
  add_base: t`基础收益`, mult_tag: t`某类东西卖得贵`, mult_all: t`全店收入`, grow_speed: t`培育快`, quality_up: t`容易出高星`,
  appraise_free: t`免费鉴定`, haggle_edge: t`议价`, ap_bonus: t`多行动点`, mood_care: t`省精力`, keep_fresh: t`菜放得久`,
})
const EFFECT_WORDS = () => ({
  money: t`钱`, fame: t`口碑`, bond: t`某人好感`, rep: t`阵营态度`, item: t`得到东西`, token: t`招贤帖`, exp: t`长经验`, dust: t`升星材料`, core: t`五星材料`,
  rest: t`有人歇几天`, damage: t`设施坏几天`, flag: t`记下标记`, next: t`接着发生`, gear: t`得到装备`, join: t`留下来做事`, ending: t`直接到结局`, heat: t`风声`, held: t`有人被扣下`,
})
const DAY_WORDS = () => ({ festival: t`节日`, auction: t`拍卖会`, peddler: t`云游商人`, lockdown: t`封锁`, notice: t`告示` })
const CHARM_WORDS = () => ({ ease: t`省力`, quick: t`手快`, fine: t`细活`, greet: t`会招呼`, luck: t`走运`, ward: t`护身`, learn: t`长进`, dear: t`讨喜`, face: t`面子` })
const PROBLEM_WORDS = () => ({ who: t`人`, faction: t`阵营`, tier: t`档名`, flag: t`标记`, ending: t`结局`, slot: t`场地`, gear: t`装备`, venture: t`暗账里的一条` })

const listOfWords = text => String(text ?? '').split(/[、,，\n]/).map(part => part.trim()).filter(Boolean)
const pick = words => Object.entries(words)

// ─── Fields ───────────────────────────────────────────────────────────────

/** One labelled control over `item[key]`; `changed` after each edit. A value left empty is taken off the item. */
function control(el, item, field, changed) {
  const set = value => {
    if (value === '' || value === undefined || value === null || (Array.isArray(value) && !value.length && !field.keep)) delete item[field.key]
    else item[field.key] = value
    changed()
  }
  const now = item[field.key]
  if (field.type === 'check') {
    const box = el('input', { type: 'checkbox', checked: field.invert ? now === false : now === true, onchange: () => set(field.invert ? (box.checked ? false : undefined) : box.checked || undefined) })
    return el('label', { class: 'sim-field check' }, [box, el('span', { text: field.label })])
  }
  let input
  if (field.type === 'select') {
    const named = field.words()
    // What a card wrote by hand (a place of its own: takings:hall) stays in the list.
    input = el('select', { onchange: () => set(input.value) }, [...(field.empty ? [['', field.empty]] : []), ...pick(named), ...(now && !named[now] ? [[now, now]] : [])].map(([value, text]) => el('option', { value, text })))
    input.value = now ?? (field.empty ? '' : Object.keys(field.words())[0])
    if (field.number) input.onchange = () => set(Number(input.value))
  } else if (field.type === 'area') {
    input = el('textarea', { rows: field.rows ?? 2, maxlength: field.max, onchange: () => set(input.value.trim()) })
    input.value = now ?? ''
  } else if (field.type === 'lines') {
    input = el('textarea', { rows: 3, onchange: () => set(input.value.split('\n').map(line => line.trim().slice(0, field.max)).filter(Boolean)) })
    input.value = (now ?? []).join('\n')
  } else if (field.type === 'num') {
    input = el('input', { type: 'number', value: now ?? '', min: field.min, max: field.most, onchange: () => set(input.value === '' ? undefined : Number(input.value)) })
  } else if (field.type === 'words') {
    input = el('input', { type: 'text', value: (now ?? []).join(t`、`), placeholder: field.hint ?? t`用顿号分开`, onchange: () => set(listOfWords(input.value)) })
  } else if (field.type === 'pairs') {
    // 人名=30、阵营>=友善: a condition on several, one after another.
    input = el('input', {
      type: 'text', placeholder: field.hint,
      value: Object.entries(now ?? {}).map(([name, want]) => (typeof want === 'string' && /^[<>]=/.test(want) ? `${name}${want}` : `${name}=${want}`)).join(t`、`),
      onchange: () => {
        const out = {}
        for (const part of listOfWords(input.value)) {
          const m = /^(.+?)(>=|<=|=|：|:)\s*(.+)$/.exec(part)
          if (!m) continue
          const value = m[3].trim()
          out[m[1].trim()] = field.number ? Number(value) || 0 : Number.isFinite(Number(value)) ? Number(value) : `${m[2] === '<=' ? '<=' : '>='}${value}`
        }
        set(Object.keys(out).length ? out : undefined)
      },
    })
  } else input = el('input', { type: 'text', value: now ?? '', maxlength: field.max ?? 40, placeholder: field.hint ?? '', onchange: () => set(input.value.trim()) })
  return el('label', { class: `sim-field${field.wide ? ' wide' : ''}` }, [el('span', { text: field.label }), input])
}

const fieldGrid = (el, item, fields, changed) => el('div', { class: 'sim-field-grid' }, fields.map(field => control(el, item, field, changed)))

/** 阵营 (sides.js): what a side gives or takes, in the order they are picked from. */
const GIVE_WORDS = () => ({ takings: t`各处进账`, quality: t`好成色的机会`, costs: t`原料和工费`, tax: t`考核要交的钱`, reward: t`委托赏金`, train: t`练功一天教几人`, trouble: t`找上门的麻烦`, fame: t`每天的口碑`, warm: t`来客好感`, token: t`隔几天送招贤帖` })
const giveWords = stand => {
  const i = STANDS.indexOf(stand)
  return Object.fromEntries(Object.entries(GIVES).filter(([, give]) => give.amounts[i]).map(([id, give]) => [id, `${GIVE_WORDS()[id]} ${id === 'token' ? t`每 ${give.amounts[i]} 天 1 张` : `${give.amounts[i] > 0 ? '+' : '−'}${Math.abs(give.amounts[i]) < 1 ? `${Math.round(Math.abs(give.amounts[i]) * 100)}%` : Math.abs(give.amounts[i])}`}`]))
}

/** What an option or leaving it alone comes to: each an effect, its size, whose or which. */
function effectsEditor(el, owner, key, label, changed, only = '') {
  const box = el('div', { class: 'sim-effects' })
  const draw = () => {
    const list = owner[key] ?? []
    box.replaceChildren(
      el('span', { class: 'sim-effects-label', text: label }),
      ...list.map((effect, i) => {
        const def = EVENT_EFFECTS[effect.id] ?? {}
        const edit = () => { changed(); draw() }
        const kind = el('select', { 'aria-label': t`效果`, onchange: () => { list[i] = { id: kind.value, ...(EVENT_EFFECTS[kind.value]?.values ? { size: effect.size ?? 'small' } : {}) }; edit() } }, pick(EFFECT_WORDS()).filter(([value]) => !only || value === only).map(([value, text]) => el('option', { value, text })))
        kind.value = effect.id
        const size = def.values ? el('select', { 'aria-label': t`多少`, onchange: () => { effect.size = size.value; edit() } }, pick(SIZE_WORDS()).map(([value, text]) => el('option', { value, text }))) : null
        if (size) size.value = effect.size ?? 'small'
        const way = def.sign || effect.id === 'flag' ? el('select', { 'aria-label': t`好坏`, onchange: () => { if (way.value) effect.minus = true; else delete effect.minus; edit() } }, [['', effect.id === 'flag' ? t`记下` : t`涨`], ['-', effect.id === 'flag' ? t`抹掉` : t`跌`]].map(([value, text]) => el('option', { value, text }))) : null
        if (way) way.value = effect.minus ? '-' : ''
        // Whose, which side, which thing: one more word for those that need it.
        const of = { bond: ['who', t`谁（空着是这件事的人）`], exp: ['who', t`谁（空着是派去的人）`], join: ['who', t`谁`], held: ['who', t`谁（空着是派去的人）`], rest: ['who', t`谁（空着是派去的人）`], rep: ['faction', t`哪个阵营`], item: ['name', t`什么东西`], gear: ['gear', t`装备 id`], flag: ['name', t`标记名`], damage: ['slot', t`场地 id（空着随机）`], next: ['event', t`事件 id`], ending: ['ending', t`结局 id`] }[effect.id]
        const word = of ? el('input', { type: 'text', value: effect[of[0]] ?? '', placeholder: of[1], 'aria-label': of[1], onchange: () => { if (word.value.trim()) effect[of[0]] = word.value.trim(); else delete effect[of[0]]; changed() } }) : null
        const days = effect.id === 'next' ? el('input', { type: 'number', min: 1, max: 14, value: effect.days ?? 1, 'aria-label': t`几天后`, onchange: () => { effect.days = Number(days.value) || 1; changed() } }) : null
        return el('span', { class: 'sim-effect' }, [kind, way, size, word, days, el('button', { type: 'button', class: 'sim-x', 'aria-label': t`去掉`, text: '×', onclick: () => { list.splice(i, 1); edit() } })].filter(Boolean))
      }),
      el('button', { type: 'button', class: 'sim-mini-btn', text: t`＋效果`, onclick: () => { owner[key] = [...list, { id: only || 'fame', size: 'small' }]; changed(); draw() } }),
    )
  }
  draw()
  return box
}

/** One 特长 or 招牌 effect: what it helps with, how much, for which kind of goods. */
function bonusEditor(el, owner, get, put, changed) {
  const now = get() ?? { id: 'add_base', size: 'small' }
  const id = el('select', { onchange: () => { put({ ...get(), id: id.value }); changed() } }, SIM_EFFECT_IDS.map(value => el('option', { value, text: BONUS_WORDS()[value] ?? value })))
  id.value = now.id
  const size = el('select', { 'aria-label': t`多少`, onchange: () => { put({ ...get(), size: size.value }); changed() } }, SIM_SIZES.map(value => el('option', { value, text: SIZE_WORDS()[value] })))
  size.value = now.size ?? 'small'
  const tag = el('input', { type: 'text', value: now.tag ?? '', placeholder: t`哪类物品（标签）`, onchange: () => { const { tag: _, ...rest } = get() ?? now; put(tag.value.trim() ? { ...rest, tag: tag.value.trim() } : rest); changed() } })
  return el('span', { class: 'sim-effect' }, [id, size, tag])
}

// ─── The pages ────────────────────────────────────────────────────────────

const PAGES = () => [
  {
    id: 'slots', key: 'slots', label: t`场地`, add: () => ({ id: `slot-${Date.now() % 100000}`, name: t`新场地`, kind: 'service', unlocked: false, unlockCost: 260 }), most: 14,
    title: slot => `${slot.icon ?? ''} ${slot.name}`, sub: slot => `${SLOT_WORDS()[slot.kind] ?? ''}${slot.unlocked === false ? t` · 待扩建` : ''}`,
    fields: [
      { key: 'name', label: t`名字`, max: 20 }, { key: 'id', label: t`id（事件里引用）`, max: 24 }, { key: 'icon', label: t`图标`, max: 4 },
      { key: 'kind', label: t`种类`, type: 'select', words: () => Object.fromEntries(SLOT_KINDS.map(kind => [kind, SLOT_WORDS()[kind]])) },
      { key: 'baseIncome', label: t`营业底薪（营业才有）`, type: 'num', min: 15, most: 180 }, { key: 'unlockCost', label: t`扩建要花（待扩建才有）`, type: 'num', min: 80, most: 2000 },
      { key: 'unlocked', label: t`要扩建才能用`, type: 'check', invert: true },
    ],
  },
  {
    id: 'catalog', key: 'catalog', label: t`物品`, add: () => ({ id: `item-${Date.now() % 100000}`, name: t`新物品`, kind: 'crop', tier: 'normal', days: 1, tags: [] }), most: 28,
    title: item => item.name, sub: item => [ITEM_WORDS()[item.kind], TIER_WORDS()[item.tier], (item.tags ?? []).join('/')].filter(Boolean).join(' · '),
    fields: [
      { key: 'name', label: t`名字`, max: 24 }, { key: 'id', label: t`id（成品的原料写它）`, max: 24 }, { key: 'kind', label: t`种类`, type: 'select', words: ITEM_WORDS },
      { key: 'tier', label: t`档次（定价格）`, type: 'select', words: () => Object.fromEntries(ITEM_TIERS.map(tier => [tier, TIER_WORDS()[tier]])) },
      { key: 'days', label: t`几天做好`, type: 'num', min: 1, most: 5 }, { key: 'from', label: t`原料的 id（成品才写）`, max: 24 }, { key: 'tags', label: t`标签`, type: 'words' },
      { key: 'note', label: t`一句话`, max: 60, wide: true }, { key: 'bag', label: t`能带在身上（战斗里用）`, type: 'check' },
    ],
  },
  {
    id: 'recruits', key: 'recruits', label: t`伙计`, batch: 'people', add: () => ({ name: t`新伙计`, star: 1, role: t`跑堂`, lean: 'host' }), most: 60,
    title: one => `${'★'.repeat(one.star ?? 1)} ${one.name}`, sub: one => [one.role, one.foe ? t`收服「${one.foe}」后才有` : '', one.canJoin ? t`可入伙` : '', one.free ? t`不看那家的好感` : ''].filter(Boolean).join(' · '),
    fields: [
      { key: 'name', label: t`名字`, max: 24 }, { key: 'star', label: t`星级（1 到 4）`, type: 'num', min: 1, most: 4 }, { key: 'role', label: t`在店里做什么`, max: 16 },
      { key: 'lean', label: t`长于`, type: 'select', words: () => Object.fromEntries(SIM_STATS.map(id => [id, STAT_WORDS()[id]])) },
      { key: 'season', label: t`哪一季常来`, type: 'select', empty: t`不分季节`, words: () => Object.fromEntries(SEASONS.map(id => [id, SEASON_WORDS()[id]])) },
      { key: 'foe', label: t`是哪种敌人（收服才来，不进招募）`, max: 40 }, { key: 'note', label: t`一句话`, max: 60, wide: true }, { key: 'canJoin', label: t`处熟了会自己想留下`, type: 'check' }, { key: 'free', label: t`招募不看所属那家的好感`, type: 'check' },
    ],
    more: (el, one, changed) => el('div', { class: 'sim-field wide' }, [
      el('span', { text: t`特长` }),
      el('span', { class: 'sim-effect' }, [(() => {
        const name = el('input', { type: 'text', value: one.trait?.name ?? '', maxlength: 10, placeholder: t`特长名`, onchange: () => { one.trait = { ...(one.trait ?? { effect: { id: 'add_base', size: 'small' } }), name: name.value.trim() }; changed() } })
        return name
      })(), bonusEditor(el, one, () => one.trait?.effect, effect => { one.trait = { name: one.trait?.name ?? '', effect } }, changed)]),
    ]),
  },
  {
    id: 'factions', key: 'factions', label: t`阵营`, batch: 'people', add: () => ({ name: t`新阵营`, members: [], likes: [], allies: [], rivals: [] }), most: 24,
    title: side => side.name, sub: side => (side.members ?? []).join(t`、`),
    fields: [
      { key: 'name', label: t`名字`, max: 16 }, { key: 'stance', label: t`立场（一两个字）`, max: 8 }, { key: 'rep', label: t`开局的态度（-100 到 100）`, type: 'num', min: -100, most: 100 },
      { key: 'members', label: t`会上门的人`, type: 'words', wide: true }, { key: 'likes', label: t`爱吃、爱买哪类（标签）`, type: 'words' },
      { key: 'allies', label: t`和谁结盟`, type: 'words' }, { key: 'rivals', label: t`和谁不对付`, type: 'words' }, { key: 'note', label: t`一句话`, max: 80, wide: true },
      { key: 'friend', label: t`友善时给店里什么`, type: 'select', empty: t`没有`, words: () => giveWords('friend') }, { key: 'sworn', label: t`成了至交再给什么`, type: 'select', empty: t`没有`, words: () => giveWords('sworn') },
      { key: 'hostile', label: t`得罪了怎么为难店里`, type: 'select', empty: t`没有`, words: () => giveWords('hostile') }, { key: 'feud', label: t`结了死仇，怎么上门寻仇（写到人站在门口为止，空着就不来）`, type: 'area', max: 120, wide: true },
    ],
  },
  {
    id: 'events', key: 'events', label: t`事件`, batch: 'events', add: () => ({ id: `event-${Date.now() % 100000}`, title: t`新事件`, kind: 'daily', text: '', options: [{ label: t`答应`, win: [] }, { label: t`不答应`, win: [] }], ignore: [] }), most: 60,
    title: event => event.title, sub: event => [EVENT_WORDS()[event.kind], event.who, event.id].filter(Boolean).join(' · '),
    fields: [
      { key: 'title', label: t`标题`, max: 24 }, { key: 'id', label: t`id（别的事件接着它时用）`, max: 24 }, { key: 'kind', label: t`种类`, type: 'select', words: () => Object.fromEntries(EVENT_KINDS.map(kind => [kind, EVENT_WORDS()[kind]])) },
      { key: 'who', label: t`谁的事（这人在店里才来）`, max: 24 }, { key: 'weight', label: t`多常见（1 到 5）`, type: 'num', min: 1, most: 5 }, { key: 'text', label: t`写到事情摆在掌柜面前为止`, type: 'area', max: 160, wide: true },
    ],
    when: [
      { key: 'day', label: t`就在第几天`, type: 'num', min: 1 }, { key: 'minDay', label: t`第几天以后`, type: 'num', min: 1 }, { key: 'fame', label: t`口碑几级以上`, type: 'num', min: 1, most: 10 }, { key: 'grade', label: t`店升到第几品以上（1 到 5）`, type: 'num', min: 1, most: 5 },
      { key: 'season', label: t`哪一季`, type: 'select', empty: t`不分季节`, words: () => Object.fromEntries(SEASONS.map(id => [id, SEASON_WORDS()[id]])) },
      { key: 'bond', label: t`谁的好感到多少`, type: 'pairs', number: true, hint: t`人名=30` }, { key: 'rep', label: t`哪家的态度`, type: 'pairs', hint: t`阵营>=友善` },
      { key: 'flags', label: t`有这些标记`, type: 'words' }, { key: 'notFlags', label: t`没有这些标记`, type: 'words' }, { key: 'did', label: t`暗账做成几回`, type: 'pairs', number: true, hint: t`货或地方的 id=2、runs=3、jobs=1` }, { key: 'heat', label: t`风声多少以上`, type: 'num', min: 1, most: 100 }, { key: 'once', label: t`一局只来一次`, type: 'check' },
    ],
    more: optionsEditor,
  },
  {
    id: 'gear', key: 'gear', label: t`装备`, add: () => ({ id: `gear-${Date.now() % 100000}`, name: t`新装备`, slot: 'tool', grade: 1, stat: ['host'] }), most: 80,
    title: item => item.name, sub: item => [item.slot === 'charm' ? CHARM_WORDS()[item.effect] ?? t`饰物` : (item.stat ?? []).map(id => STAT_WORDS()[id]).join('/'), [t`粗`, t`好`, t`精`, t`绝`][(item.grade ?? 1) - 1]].filter(Boolean).join(' · '),
    fields: [
      { key: 'name', label: t`名字`, max: 16 }, { key: 'id', label: t`id（事件里引用）`, max: 24 }, { key: 'slot', label: t`种类`, type: 'select', words: () => ({ tool: t`家伙（加本事）`, charm: t`饰物（带效果）` }) },
      { key: 'grade', label: t`档次（1 粗 2 好 3 精 4 绝，绝的不卖）`, type: 'num', min: 1, most: 4 },
      { key: 'effect', label: t`效果（饰物才有）`, type: 'select', empty: t`没有`, words: () => Object.fromEntries(CHARM_IDS.map(id => [id, CHARM_WORDS()[id]])) },
      { key: 'note', label: t`一句话`, max: 60, wide: true }, { key: 'start', label: t`开局就有`, type: 'check' },
    ],
    more: (el, item, changed) => statsPicker(el, item, 'stat', t`加哪样本事（最多两样）`, changed),
  },
  {
    id: 'keepers', key: 'keepers', label: t`掌柜的样子`, most: MAX_KEEPERS, add: () => ({ id: `keeper-${Date.now() % 100000}`, name: t`新样子`, who: '', say: '' }),
    title: item => item.name, sub: item => item.who || t`用同名的图`,
    fields: [
      { key: 'name', label: t`名字（开场页上给玩家挑，两个以上才出现）`, max: 12 }, { key: 'who', label: t`用谁的图：角色名册里的名字（立绘），头像是「头像·名字」`, max: 24 },
      { key: 'say', label: t`告诉模型的长相`, type: 'area', max: 160, wide: true },
    ],
  },
  {
    id: 'calendar', key: 'calendar', label: t`日子`, add: () => ({ id: `day-${Date.now() % 100000}`, name: t`新日子`, kind: 'festival', day: 7 }), most: 40,
    title: item => t`第 ${item.day} 天 · ${item.name}`, sub: item => DAY_WORDS()[item.kind] ?? '',
    fields: [
      { key: 'name', label: t`名字`, max: 16 }, { key: 'kind', label: t`种类`, type: 'select', words: () => Object.fromEntries(CALENDAR_KINDS.map(id => [id, DAY_WORDS()[id]])) },
      { key: 'day', label: t`第几天`, type: 'num', min: 1, most: 999 }, { key: 'to', label: t`到第几天（最多七天，空着就一天）`, type: 'num', min: 1, most: 999 },
      { key: 'tag', label: t`节日里哪类东西卖得好（标签，空着全店）`, max: 10 }, { key: 'note', label: t`一句话`, max: 60, wide: true },
    ],
  },
  {
    id: 'endings', key: 'endings', label: t`结局`, batch: 'endings', add: () => ({ id: `ending-${Date.now() % 100000}`, name: t`新结局`, kind: 'venue', text: '', priority: 10, when: {} }), most: 40,
    title: ending => ending.name, sub: ending => [ENDING_WORDS()[ending.kind], ending.who].filter(Boolean).join(' · '),
    fields: [
      { key: 'name', label: t`名字`, max: 20 }, { key: 'kind', label: t`种类`, type: 'select', words: () => Object.fromEntries(ENDING_KINDS.map(kind => [kind, ENDING_WORDS()[kind]])) }, { key: 'who', label: t`和谁（两个人的结局才写）`, max: 24 },
      { key: 'priority', label: t`先后（大的先算）`, type: 'num', min: 0, most: 99 }, { key: 'text', label: t`给玩家看的收场`, type: 'area', max: 200, wide: true, rows: 3 },
      { key: 'epilogue', label: t`给写终章的模型：写什么画面`, type: 'area', max: 300, wide: true }, { key: 'hint', label: t`没见过时的提示`, max: 60, wide: true }, { key: 'early', label: t`条件一到就结束，不等最后一天`, type: 'check' },
    ],
    when: [
      { key: 'debt', label: t`欠债`, type: 'select', empty: t`不管`, words: () => ({ paid: t`还清了`, owed: t`还欠着` }) }, { key: 'minDay', label: t`第几天以后`, type: 'num', min: 1 }, { key: 'fame', label: t`口碑几级以上`, type: 'num', min: 1, most: 10 }, { key: 'grade', label: t`店升到第几品以上（1 到 5）`, type: 'num', min: 1, most: 5 },
      { key: 'bond', label: t`谁的好感到多少`, type: 'pairs', number: true, hint: t`人名=75` }, { key: 'rep', label: t`哪家的态度`, type: 'pairs', hint: t`阵营>=友善` }, { key: 'noneBelow', label: t`没有一家在这一档以下`, max: 8 }, { key: 'hated', label: t`至少几家结了死仇`, type: 'num', min: 1, most: 24 },
      { key: 'flags', label: t`有这些标记`, type: 'words' }, { key: 'notFlags', label: t`没有这些标记`, type: 'words' }, { key: 'staff', label: t`谁在店里做事`, type: 'words' },
      { key: 'crew', label: t`店里至少几个人`, type: 'num', min: 1, most: 24 }, { key: 'missed', label: t`连着几期考核没过`, type: 'num', min: 1, most: 9 }, { key: 'did', label: t`暗账做成几回`, type: 'pairs', number: true, hint: t`runs=10、jobs=2` }, { key: 'heatBelow', label: t`风声不超过`, type: 'num', min: 1, most: 100 }, { key: 'caught', label: t`掌柜被带走几回`, type: 'num', min: 1, most: 9 },
    ],
    more: (el, ending, changed) => {
      const sides = { ...(ending.when?.sides ?? {}) }
      const put = () => { ending.when = { ...(ending.when ?? {}) }; if (sides.tier) ending.when.sides = { tier: sides.tier, count: Number(sides.count) || 1 }; else delete ending.when.sides; changed() }
      return fieldGrid(el, sides, [{ key: 'count', label: t`至少几家`, type: 'num', min: 1, most: 24 }, { key: 'tier', label: t`到哪一档`, max: 8 }], put)
    },
    head: endingsHead,
  },
]

/** 暗账 (shadow.js): its three lists and whose mind it weighs on, each a small list of the page's own kind. */
const loadWords = () => Object.fromEntries(LOADS.map((load, i) => [i + 1, t`${[t`稳一点`, t`快一点`, t`大一点`, t`最险的`][i]}：本钱 ${load.cost} 份，到手 ${load.pay} 份，${load.days} 天，被截 ${load.risk}%，风声 +${load.heat}`]))
const haulWords = () => Object.fromEntries(Object.entries(HAULS).map(([id, haul]) => [id, t`${{ store: t`粮仓一类：钱和一批货`, debt: t`当铺一类：钱，欠债减一成`, coin: t`银车一类：钱最多`, arms: t`军械库一类：钱和两件好装备` }[id]}（难度 ${haul.dc}，${haul.pay} 份，风声 +${haul.heat}）`]))
const repEditor = (el, item, changed) => {
  // The same little rows an event's effects have, kept to the one kind.
  const owner = { rep: (item.rep ?? []).map(one => ({ id: 'rep', ...one })) }
  return effectsEditor(el, owner, 'rep', t`谁高兴、谁翻脸`, () => { item.rep = owner.rep.filter(one => one.id === 'rep' && one.faction).map(({ id: _, ...one }) => one); changed() }, 'rep')
}
const SHADOW_LISTS = () => [
  {
    key: 'goods', label: t`夹带的货`, most: 8, add: () => ({ id: `load-${Date.now() % 100000}`, name: t`新货`, grade: 1, rep: [] }), title: one => one.name, sub: one => t`第 ${one.grade ?? 1} 等`,
    fields: [{ key: 'name', label: t`名字`, max: 16 }, { key: 'id', label: t`id（事件和结局里引用）`, max: 24 }, { key: 'grade', label: t`哪一等（一份约是一天的进账）`, type: 'select', number: true, words: loadWords, wide: true }, { key: 'note', label: t`一句话`, max: 80, wide: true }],
    more: repEditor,
  },
  {
    key: 'jobs', label: t`动手的地方`, most: 8, add: () => ({ id: `job-${Date.now() % 100000}`, name: t`新地方`, take: 'coin', stats: ['arms'], rep: [], intel: [] }), title: one => one.name, sub: one => (one.stats ?? []).map(id => STAT_WORDS()[id]).join('/'),
    fields: [{ key: 'name', label: t`名字`, max: 16 }, { key: 'id', label: t`id（事件和结局里引用）`, max: 24 }, { key: 'take', label: t`拿什么`, type: 'select', words: haulWords, wide: true }, { key: 'item', label: t`顺带搬走哪样货（粮仓一类才写）`, max: 24 }, { key: 'note', label: t`一句话`, max: 80, wide: true }, { key: 'intel', label: t`探路探到的，最多三条`, type: 'lines', max: 60, wide: true }],
    more: (el, one, changed) => el('div', {}, [statsPicker(el, one, 'stats', t`看哪样本事（最多两样）`, changed), repEditor(el, one, changed)]),
  },
  {
    key: 'lodgers', label: t`借住的人`, most: 8, add: () => ({ id: `lodger-${Date.now() % 100000}`, name: t`不留名字的人`, event: '' }), title: one => one.name, sub: one => one.event || t`还没写是哪件事`,
    fields: [{ key: 'name', label: t`怎么称呼`, max: 16 }, { key: 'event', label: t`住到第四天来哪件事（事件的 id）`, max: 24 }, { key: 'note', label: t`一句话`, max: 80, wide: true }],
  },
  {
    key: 'minds', label: t`店里的人怎么看`, most: 60, add: () => ({ who: '', on: 'runs', size: 'small', minus: true }), title: one => one.who || t`谁`, sub: one => [one.on, one.size ? `${one.minus ? '−' : '+'}${SIZE_WORDS()[one.size]}` : '', one.helps ? t`肯帮手` : ''].filter(Boolean).join(' · '),
    fields: [{ key: 'who', label: t`谁`, max: 24 }, { key: 'on', label: t`对哪一样（id，或 runs 全部夹带、jobs 全部动手）`, max: 24 }, { key: 'size', label: t`好感动多少`, type: 'select', empty: t`不动`, words: SIZE_WORDS }, { key: 'minus', label: t`不高兴（好感往下掉）`, type: 'check' }, { key: 'helps', label: t`派 TA 去更稳`, type: 'check' }],
  },
]
/** Up to two of the four stats, ticked. */
function statsPicker(el, item, key, label, changed) {
  const list = [item[key]].flat().filter(Boolean)
  return el('div', { class: 'sim-field wide' }, [el('span', { text: label }), el('span', { class: 'sim-effect' }, SIM_STATS.map(id => {
    const box = el('input', { type: 'checkbox', checked: list.includes(id), onchange: () => {
      if (box.checked && list.length >= 2) { box.checked = false; return }
      if (box.checked) list.push(id); else list.splice(list.indexOf(id), 1)
      item[key] = [...list]
      changed()
    } })
    return el('label', {}, [box, STAT_WORDS()[id]])
  }))])
}

/** An event's choices, each with its risk, its cost, its roll and what comes of it. */
function optionsEditor(el, event, changed) {
  const box = el('div', { class: 'sim-options' })
  const draw = () => {
    box.replaceChildren(...[
      el('h5', { text: t`选项（2 到 4 个）` }),
      ...event.options.map((option, i) => {
        const redo = () => { changed(); draw() }
        const label = el('input', { type: 'text', value: option.label, maxlength: 40, 'aria-label': t`选项`, onchange: () => { option.label = label.value.trim(); changed() } })
        const choose = (value, words, put, name) => {
          const select = el('select', { 'aria-label': name, onchange: () => { put(select.value); redo() } }, words.map(([key, text]) => el('option', { value: key, text })))
          select.value = value
          return select
        }
        return el('div', { class: 'sim-option-edit' }, [
          el('div', { class: 'row' }, [label, event.options.length > 2 ? el('button', { type: 'button', class: 'sim-x', 'aria-label': t`去掉这个选项`, text: '×', onclick: () => { event.options.splice(i, 1); redo() } }) : null].filter(Boolean)),
          el('div', { class: 'row' }, [
            choose(option.risk ?? 'safe', EVENT_RISKS.map(id => [id, RISK_WORDS()[id]]), value => { option.risk = value }, t`风险`),
            choose(option.check?.stat ?? '', [['', t`不用检定`], ...SIM_STATS.map(id => [id, t`检定${STAT_WORDS()[id]}`])], value => { if (value) option.check = { by: 'player', dc: 'normal', ...(option.check ?? {}), stat: value }; else { delete option.check; delete option.lose } }, t`检定`),
            option.check ? choose(option.check.by, [['player', t`掌柜亲自`], ['staff', t`派人去`]], value => { option.check.by = value }, t`谁去`) : null,
            option.check ? choose(option.check.dc, Object.keys(EVENT_DCS).map(id => [id, DC_WORDS()[id]]), value => { option.check.dc = value }, t`难度`) : null,
            choose(option.cost?.money ?? '', [['', t`不花钱`], ...SIM_SIZES.map(id => [id, t`花钱：${SIZE_WORDS()[id]}`])], value => { option.cost = { ...(option.cost ?? {}) }; if (value) option.cost.money = value; else delete option.cost.money; if (!Object.keys(option.cost).length) delete option.cost }, t`花费`),
          ].filter(Boolean)),
          effectsEditor(el, option, 'win', option.check ? t`成了` : t`结果`, changed),
          option.check ? effectsEditor(el, option, 'lose', t`砸了`, changed) : null,
        ].filter(Boolean))
      }),
      event.options.length < 4 ? el('button', { type: 'button', class: 'sim-mini-btn', text: t`＋选项`, onclick: () => { event.options.push({ label: t`新选项`, win: [] }); changed(); draw() } }) : null,
      effectsEditor(el, event, 'ignore', t`不理会的话`, changed),
    ].filter(Boolean))
  }
  draw()
  return box
}

/** Above the endings: how long a game is, and the debt. */
function endingsHead(el, book, changed) {
  const debt = { ...(book.debt ?? {}) }
  const put = () => { if (debt.name && debt.total) book.debt = { ...debt }; else delete book.debt; changed() }
  return el('div', {}, [
    fieldGrid(el, book, [{ key: 'length', label: t`一局多少天（14 到 112）`, type: 'num', min: 14, most: 112 }], changed),
    fieldGrid(el, debt, [
      { key: 'name', label: t`欠债叫什么（空着就没有）`, max: 16 }, { key: 'to', label: t`欠谁的`, max: 16 },
      { key: 'total', label: t`多少（经营里的数，等于 ${moneyShown(book, debt.total ?? 0)} ${book.words?.money ?? ''}）`, type: 'num', min: 100 }, { key: 'due', label: t`第几天到期`, type: 'num', min: 7, most: 112 },
    ], put),
  ])
}

// ─── The window ───────────────────────────────────────────────────────────

/**
 * @param book - the venue as it is; a copy is edited.
 * @param writePart - ({ batch, note, book }) → Promise of the book with that part written by a model, or null for none.
 * @param onSave - (book) → Promise; the window closes once it is done.
 */
export function openSimEditor({ el, toast, book: given, title = '', writePart = null, onSave }) {
  let book = structuredClone(cleanSimBook({ ...given, level: 'on' }))
  let page = 'slots'
  let open = null
  let writing = ''
  let dirty = false
  let trial = { games: [], result: null, running: false }
  const notes = {}
  const dialog = el('dialog', { class: 'dialog sim-edit-dialog', 'aria-label': t`经营内容` })
  const nav = el('div', { class: 'sim-side-tabs' })
  const body = el('div', { class: 'sim-edit-body' })
  const changed = () => { dirty = true; trial.result = null }

  function drawNav() {
    const tabs = [...PAGES().map(one => [one.id, `${one.label} (${(book[one.key] ?? []).length})`]), ['shadow', t`暗账 (${(book.ventures?.goods?.length ?? 0) + (book.ventures?.jobs?.length ?? 0)})`], ['trial', t`模拟检查`]]
    nav.replaceChildren(...tabs.map(([id, label]) => el('button', { type: 'button', class: `sim-side-tab${page === id ? ' active' : ''}`, text: label, onclick: () => { page = id; open = null; draw() } })))
  }

  function problemLines() {
    const found = simProblems(cleanSimBook({ ...book, level: 'on' }))
    if (!found.length) return []
    return [el('div', { class: 'plan-warn' }, [
      el('b', { text: t`有 ${found.length} 处指向不存在的东西，那一条永远不会发生或不起作用` }),
      el('ul', { class: 'plan-list' }, found.slice(0, 12).map(one => el('li', { text: t`「${one.title}」里的${PROBLEM_WORDS()[one.kind]}：${one.name}` }))),
    ])]
  }

  async function write(def) {
    const batch = def.batch === 'events' && (book.events ?? []).length ? notes.more ? 'events-more' : 'events' : def.batch
    if (batch !== 'events-more' && (book[def.key] ?? []).length && !confirm(def.batch === 'people' ? t`重写会换掉现在的伙计和阵营，确定吗？` : t`重写会换掉这一页现在的内容，确定吗？`)) return
    writing = def.batch
    draw()
    try {
      const next = await writePart({ batch, note: notes[def.batch] ?? '', book: cleanSimBook({ ...book, level: 'on' }) })
      book = structuredClone(next)
      changed()
      toast(t`写好了，看一眼再保存`)
    } catch (error) {
      toast(error.message || t`没写成，再试一次`)
    } finally {
      writing = ''
      if (dialog.open) draw()
    }
  }

  function drawPage(def) {
    const list = book[def.key] ?? (book[def.key] = [])
    const tools = []
    if (writePart && def.batch) {
      const note = el('input', { type: 'text', maxlength: 600, value: notes[def.batch] ?? '', placeholder: t`想要什么样的？可以不写`, oninput: () => { notes[def.batch] = note.value } })
      tools.push(el('div', { class: 'row sim-write-row' }, [
        note,
        def.id === 'events' && list.length ? el('button', { type: 'button', class: 'btn small', disabled: Boolean(writing), text: t`再写一批`, onclick: () => { notes.more = true; write(def) } }) : null,
        el('button', { type: 'button', class: 'btn small', disabled: Boolean(writing), text: writing === def.batch ? t`正在写…` : list.length ? t`让模型重写` : t`让模型写`, onclick: () => { notes.more = false; write(def) } }),
      ].filter(Boolean)))
      if (def.batch === 'people') tools.push(el('p', { class: 'hint', text: t`伙计和阵营是一起写的：重写其中一页，两页都会换。` }))
    }
    const tiers = def.id === 'factions' || def.id === 'endings' ? el('p', { class: 'hint', text: t`态度的档从低到高：${tierNames(book).join(t`、`)}` }) : null
    const rows = itemRows(def, list)
    body.replaceChildren(...[
      ...tools, tiers, def.head ? def.head(el, book, changed) : null, ...(def.id === 'events' || def.id === 'endings' ? problemLines() : []), ...rows,
      el('button', { type: 'button', class: 'btn small', disabled: list.length >= def.most, text: t`＋加一个`, onclick: () => { list.push(def.add()); open = list.length - 1; changed(); draw() } }),
    ].filter(Boolean))
  }

  /** A list's things, the one picked open to be changed. `at`: what tells them from another list's on the same page. */
  function itemRows(def, list, at = '') {
    return list.map((item, i) => {
      const key = at ? `${at}:${i}` : i
      const shown = open === key
      return el('div', { class: `sim-edit-item${shown ? ' open' : ''}` }, [
        el('div', { class: 'sim-edit-head' }, [
          el('button', { type: 'button', class: 'sim-edit-title', 'aria-expanded': String(shown), onclick: () => { open = shown ? null : key; draw() } }, [el('b', { text: def.title(item) }), el('span', { class: 'small muted', text: def.sub(item) })]),
          el('button', { type: 'button', class: 'btn ghost small', text: t`删掉`, onclick: () => { list.splice(i, 1); open = null; changed(); draw() } }),
        ]),
        ...(shown ? [
          fieldGrid(el, item, def.fields, changed),
          def.when ? el('h5', { text: t`什么条件下（空着就是不管）` }) : null,
          def.when ? fieldGrid(el, item.when ?? (item.when = {}), def.when, changed) : null,
          def.more ? def.more(el, item, changed) : null,
        ].filter(Boolean) : []),
      ])
    })
  }

  /** 暗账: what it is called and opens with, what is done when talk grows loud, and its lists. Nothing in it, the card has none. */
  function drawShadow() {
    const ventures = book.ventures ?? (book.ventures = { goods: [], jobs: [], lodgers: [], minds: [] })
    const places = () => Object.fromEntries((book.slots ?? []).map(slot => [slot.id, slot.name]))
    const sides = () => Object.fromEntries((book.factions ?? []).map(side => [side.name, side.name]))
    const come = (key, label) => {
      const words = { ...(ventures[key] ?? {}) }
      return el('div', {}, [el('h5', { text: label }), fieldGrid(el, words, [{ key: 'title', label: t`标题（空着用应用的）`, max: 24 }, { key: 'text', label: t`写到人站在门口为止`, type: 'area', max: 160, wide: true }], () => { if (words.title || words.text) ventures[key] = { ...words }; else delete ventures[key]; changed() })])
    }
    body.replaceChildren(
      el('p', { class: 'hint', text: t`见不得光的买卖：夹带、夜里动手、留不说名字的人住下。都会涨「风声」，高了官府和同行就找上门。没有货也没有地方，就没有这一页。` }),
      fieldGrid(el, ventures, [
        { key: 'name', label: t`这一页叫什么（空着叫「暗账」）`, max: 6 }, { key: 'heat', label: t`风声叫什么`, max: 6 },
        { key: 'place', label: t`哪处场地扩建了才有`, type: 'select', empty: t`一开始就有`, words: places }, { key: 'law', label: t`哪家是官面上的`, type: 'select', empty: t`没有`, words: sides },
      ], changed),
      ...SHADOW_LISTS().flatMap(def => {
        const list = ventures[def.key] ?? (ventures[def.key] = [])
        return [
          el('h5', { text: `${def.label} (${list.length})` }), ...itemRows(def, list, def.key),
          el('button', { type: 'button', class: 'btn small', disabled: list.length >= def.most, text: t`＋加一个`, onclick: () => { list.push(def.add()); open = `${def.key}:${list.length - 1}`; changed(); draw() } }),
        ]
      }),
      come('search', t`风声到 50：官府来搜店`), come('raid', t`风声到 70：夜里有人上门`), come('seize', t`风声到 90：官府来拿人`),
      el('h5', { text: t`床位` }),
      fieldGrid(el, book, [{ key: 'beds', label: t`伙计住哪处场地（按它的等级住 8、11、14、18、22 人；空着最多 24 人）`, type: 'select', empty: t`不限`, words: places, wide: true }], changed),
    )
  }

  // ─── 模拟检查 ───
  async function runTrial() {
    const games = []
    trial = { games, result: null, running: true }
    draw()
    const iterator = trialGames(book)
    let last = performance.now()
    for (;;) {
      if (!trial.running || trial.games !== games || !dialog.open) return
      const { value, done } = iterator.next()
      if (done) break
      games.push(value)
      // A breath for the page every few games, so it can be read and stopped.
      if (performance.now() - last > 60) {
        if (page === 'trial') drawTrial()
        await new Promise(resolve => setTimeout(resolve))
        last = performance.now()
      }
    }
    trial = { games, result: tally(book, games), running: false }
    if (page === 'trial') drawTrial()
  }

  function drawTrial() {
    const { result, running, games } = trial
    const share = count => `${Math.round((count / result.runs) * 100)}%`
    const advice = result ? [
      ...result.never.map(id => {
        const ending = result.endings.find(one => one.id === id)
        return t`结局「${ending.name}」一次都没到：条件太难，或者条件里的事碰不上。`
      }),
      result.endings.length && result.lost > result.runs * 0.6 ? t`六成以上的局坏结局收场：考核或欠债太重了。` : '',
      result.endings.length && !result.lost ? t`一局坏结局都没有：考核或欠债也许太轻了。` : '',
      result.unseen.length ? t`这些事件一次都没来过：${result.unseen.map(id => book.events.find(event => event.id === id)?.title ?? id).join(t`、`)}` : '',
      book.recruits?.length && result.four.games < result.runs * 0.2 ? t`大多数局里招不到四星：至少留一两个不属于任何阵营的四星。` : '',
    ].filter(Boolean) : []
    body.replaceChildren(...[
      el('p', { class: 'hint', text: t`在这里把这家店从头到尾自动玩 ${TRIAL_RUNS} 局：有的认真，有的随手，有的冲着某个结局去。不发给模型，不花钱。真人会玩得更好一些，所以这里偶尔能到的结局，真人多半到得了。` }),
      el('div', { class: 'row' }, [
        running
          ? el('button', { type: 'button', class: 'btn small', text: t`停下`, onclick: () => { trial.running = false; drawTrial() } })
          : el('button', { type: 'button', class: 'btn primary small', text: result ? t`再跑一遍` : t`跑 ${TRIAL_RUNS} 局`, onclick: runTrial }),
        running ? el('span', { class: 'hint', text: t`已经玩了 ${games.length} / ${TRIAL_RUNS} 局` }) : null,
        !running && book.endings?.length ? el('button', { type: 'button', class: 'btn small', title: t`按会玩的人每一季能挣多少，重新定四季的考核`, text: t`重新定考核`, onclick: () => {
          const { seasons: _, ...goals } = book.goals
          book = structuredClone(simulateEconomy({ ...book, goals }, { days: 30, calibrate: true }).book)
          changed()
          toast(t`四季考核改成了 ${book.goals.seasons.map(value => moneyShown(book, value)).join(' / ')} ${book.words.money}`)
          drawTrial()
        } }) : null,
      ].filter(Boolean)),
      running ? el('div', { class: 'forge-progress running' }, el('i', { style: `width:${Math.round((games.length / TRIAL_RUNS) * 100)}%` })) : null,
      ...(result ? [
        advice.length ? el('div', { class: 'plan-warn' }, [el('b', { text: t`值得看一眼` }), el('ul', { class: 'plan-list' }, advice.map(text => el('li', { text })))]) : el('p', { class: 'hint', text: t`没看出问题。` }),
        result.endings.length ? el('div', { class: 'sim-trial-list' }, [...result.endings].sort((a, b) => b.count - a.count).map(ending => el('div', { class: 'sim-rep-row' }, [
          el('span', { class: 'sim-rep-name', title: ENDING_WORDS()[ending.kind], text: ending.id === PLAIN_ENDING.id ? t`日子照旧` : ending.name }),
          el('span', { class: 'sim-bond-bar' }, [el('i', { style: `width:${Math.round((ending.count / result.runs) * 100)}%` })]),
          el('span', { class: 'small muted', text: share(ending.count) }),
        ]))) : null,
        el('ul', { class: 'plan-list' }, [
          result.short.games ? t`${share(result.short.games)}的局里有过钱不够的时候，平均在第 ${result.short.day} 天。` : t`没有一局钱不够。`,
          book.recruits?.length ? t`平均每周招 ${result.drawsPerWeek} 次人。` : '',
          book.recruits?.length && result.four.games ? t`${share(result.four.games)}的局招到了四星，平均在第 ${result.four.day} 天。` : '',
        ].filter(Boolean).map(text => el('li', { text }))),
      ] : []),
    ].filter(Boolean))
  }

  function draw() {
    const top = body.scrollTop
    drawNav()
    if (page === 'trial') drawTrial()
    else if (page === 'shadow') drawShadow()
    else drawPage(PAGES().find(one => one.id === page))
    body.scrollTop = top
  }

  const saveButton = el('button', { type: 'button', class: 'btn primary', text: t`保存`, onclick: async () => {
    saveButton.disabled = true
    try {
      await onSave(cleanSimBook({ ...book, level: 'on' }))
      dirty = false
      dialog.close()
    } catch (error) {
      toast(error.message || t`没存上，再试一次`)
    } finally {
      saveButton.disabled = false
    }
  } })
  const leave = () => {
    if (writing && !confirm(t`模型还在写，现在关掉就不要了，确定吗？`)) return
    if (dirty && !confirm(t`改动还没保存，确定关掉吗？`)) return
    dialog.close()
  }
  dialog.append(
    el('div', { class: 'sim-dialog-head' }, [
      el('h2', { text: title ? t`经营内容 · ${title}` : t`经营内容` }),
      el('button', { type: 'button', class: 'btn ghost icon', 'aria-label': t`关闭`, html: ICON_CLOSE, onclick: leave }),
    ]),
    nav,
    body,
    el('div', { class: 'row sim-report-foot' }, [el('button', { type: 'button', class: 'btn ghost', text: t`取消`, onclick: leave }), saveButton]),
  )
  dialog.addEventListener('cancel', event => { event.preventDefault(); leave() })
  dialog.addEventListener('close', () => { trial.running = false; dialog.remove() })
  document.body.append(dialog)
  draw()
  dialog.showModal()
  return dialog
}

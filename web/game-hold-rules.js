// @ts-check
// 擒技 in the rules window (plans/29): a foe's in the 敌人图鉴, the kind of one a skill of the player's is, and the
// words both share with the fight. Kept apart from game-rules.js, which only places what is made here.
import { t } from '/i18n.js'
import { HOLD_DEPTH, HOLD_KIND_IDS, HOLD_KINDS, QTE_TYPES, cleanHolds, holdWords } from '/shared/game/battle.js'
import { FORCES, GUARDS, GUARD_SIZE, KIND_EFFECT, PIN_EFFECTS, TRUE_FORCE, cleanGuard, forceOf } from '/shared/game/guard.js'

/** What each kind is called on the page; with adult content off, the plain words. */
export const HOLD_KIND_NAMES = (plain = false) => (plain
  ? { charm: t`惑心`, bind: t`缠缚`, pin: t`压制`, drain: t`吸功`, seal: t`封穴` }
  : { charm: t`魅惑`, bind: t`缠缚`, pin: t`压制`, drain: t`采补`, seal: t`封穴` })
export const QTE_NAMES = () => ({ struggle: t`挣脱（连按）`, focus: t`定神（看准时机）`, points: t`破绽（按顺序点）`, heart: t`心魔（二选一）` })
const LAYER_WORDS = () => [t`第一层`, t`第二层`, t`第三层`]

/** A foe's 擒技 in a line: 销魂引（魅惑·心魔）. */
export const holdsText = (holds, plain = false) => (holds ?? []).map(hold => t`${hold.name}（${HOLD_KIND_NAMES(plain)[hold.kind]}·${QTE_NAMES()[hold.qte].replace(/（.*$/, '')}）`).join(t`、`)

/**
 * The 擒技 of a foe of the bestiary, to edit: two at most (a 普通 or 精英 uses the first, a 首领 both).
 * `put(holds)` keeps them (a promise).
 */
export function holdsEditor({ el, name, foe, plain = false, guarded = false, put }) {
  const holds = cleanHolds(foe.holds)
  const box = el('div', { class: 'game-holds' })
  const keep = next => put(cleanHolds(next.filter(Boolean)))
  const field = (label, value, max, change, placeholder = '') => {
    const input = el('input', { type: 'text', maxlength: max, value: value ?? '', 'aria-label': label, placeholder })
    input.addEventListener('change', () => change(input.value.trim()))
    return input
  }
  const pick = (label, value, options, change) => {
    const select = el('select', { 'aria-label': label }, options.map(([key, text]) => el('option', { value: key, text, selected: key === value })))
    select.addEventListener('change', () => change(select.value))
    return select
  }
  const check = (label, on, change) => {
    const input = el('input', { type: 'checkbox', checked: Boolean(on) })
    input.addEventListener('change', () => change(input.checked))
    return el('label', { class: 'game-hold-check' }, [input, el('span', { text: label })])
  }
  /** 缠斗各层 (plans/38): what the foe becomes at a 层: a sure 暴击 next, more to its blows, its 护体 back, its moves. */
  const layerForm = (hold, layer, change) => {
    const form = hold.layers?.[layer] ?? null
    const put = patch => {
      const next = Array.from({ length: HOLD_DEPTH }, (_, i) => hold.layers?.[i] ?? null)
      const merged = { ...(form ?? {}), ...patch, foe: { ...(form?.foe ?? {}), ...(patch.foe ?? {}) } }
      for (const key of Object.keys(merged.foe)) if (merged.foe[key] === undefined) delete merged.foe[key]
      if (!Object.keys(merged.foe).length) delete merged.foe
      if (!merged.moves?.length) delete merged.moves
      next[layer] = Object.keys(merged).length ? merged : null
      change({ layers: next })
    }
    const percent = (label, value, key) => {
      const input = el('input', { type: 'number', min: 0, max: 100, step: 5, value: value ? Math.round(value * 100) : '', 'aria-label': label, placeholder: '0', class: 'game-hold-percent' })
      input.addEventListener('change', () => put({ foe: { [key]: Number(input.value) > 0 ? Math.min(100, Number(input.value)) / 100 : undefined } }))
      return el('label', { class: 'game-hold-check' }, [el('span', { text: label }), input, el('span', { text: '%' })])
    }
    return el('div', { class: 'game-hold-form' }, [
      check(t`下一击必暴击`, form?.foe?.crit, value => put({ foe: { crit: value || undefined } })),
      percent(t`伤害 +`, form?.foe?.attack, 'attack'),
      percent(t`护体回到`, form?.foe?.guard, 'guard'),
      field(t`${hold.name}${LAYER_WORDS()[layer]}出的招`, (form?.moves ?? []).join(t`、`), 40, value => put({ moves: value.split(/[、，,\s]+/).filter(Boolean).slice(0, 3) }), t`这一层的招（群战里打队友用）`),
    ])
  }
  const card = (hold, at) => {
    const change = patch => keep(holds.map((item, i) => (i === at ? { ...item, ...patch } : item)))
    const words = holdWords(hold.kind, plain)
    return el('div', { class: 'game-hold' }, [
      el('div', { class: 'game-hold-head' }, [
        field(t`${name}的擒技 ${at + 1} 的名字`, hold.name, 12, value => change({ name: value })),
        pick(t`${name}的擒技 ${at + 1} 的类型`, hold.kind, HOLD_KIND_IDS.map(id => [id, HOLD_KIND_NAMES(plain)[id]]), kind => change({ kind, qte: HOLDS_QTE(kind, hold) })),
        pick(t`${name}的擒技 ${at + 1} 的 QTE`, hold.qte, QTE_TYPES.map(id => [id, QTE_NAMES()[id]]), qte => change({ qte })),
        el('button', { type: 'button', class: 'btn small danger', text: t`删掉`, 'aria-label': t`删掉${name}的擒技「${hold.name}」`, onclick: () => keep(holds.filter((_, i) => i !== at)) }),
      ]),
      // 起手 (plans/38): the line shown the round before it comes; a 快擒技 has none; one kept for the story is not learned in a fight.
      guarded ? el('div', { class: 'game-hold-left' }, [
        field(t`${hold.name}的起手`, hold.tell, 24, value => change({ tell: value }), t`起手一句：摆出了架势`),
        check(t`快擒技（不起手，挣脱容易一点）`, hold.quick, value => change({ quick: value || undefined })),
        check(t`只能剧情学（领悟攒不出来）`, hold.learn === 'story', value => change({ learn: value ? 'story' : undefined })),
      ]) : null,
      ...Array.from({ length: HOLD_DEPTH }, (_, layer) => el('div', { class: 'game-hold-layer' }, [
        field(t`${hold.name}${LAYER_WORDS()[layer]}的样子`, hold.stages?.[layer], 80, value => change({ stages: Array.from({ length: HOLD_DEPTH }, (_, i) => (i === layer ? value : hold.stages?.[i] ?? '')) }), t`${LAYER_WORDS()[layer]}什么样（给模型照着写，可不填）`),
        guarded ? layerForm(hold, layer, change) : null,
      ])),
      el('div', { class: 'game-hold-left' }, [
        field(t`${hold.name}留下的处境`, hold.after, 12, value => change({ after: value }), t`处境：${words.after}`),
        field(t`${hold.name}的印记`, hold.brand, 12, value => change({ brand: value }), t`印记：${words.brand}`),
        field(t`${hold.name}的 CG 组名`, hold.cg, 40, value => change({ cg: value }), t`CG 名：${hold.name}`),
      ]),
    ])
  }
  box.replaceChildren(
    ...holds.map(card),
    ...(holds.length < 2 ? [el('button', { type: 'button', class: 'btn small', text: t`加一个擒技`, onclick: () => keep([...holds, { name: '', kind: 'charm' }]) })] : []),
  )
  return box
}

// A kind changed: its QTE follows, unless one was picked for it that is not the old kind's own.
const HOLDS_QTE = (kind, hold) => (hold.qte === HOLD_KINDS[hold.kind]?.qte ? HOLD_KINDS[kind].qte : hold.qte)

/** What kind of 擒技 a skill of the player's is (its kind `hold`): two pickers. `put(value)` keeps it. */
export function skillHoldPicker({ el, name, value, plain = false, put }) {
  const hold = { kind: value?.kind ?? 'pin', qte: value?.qte ?? HOLD_KINDS[value?.kind ?? 'pin'].qte }
  const kind = el('select', { 'aria-label': t`${name}是哪种擒技` }, HOLD_KIND_IDS.map(id => el('option', { value: id, text: HOLD_KIND_NAMES(plain)[id], selected: id === hold.kind })))
  const qte = el('select', { 'aria-label': t`${name}的 QTE` }, QTE_TYPES.map(id => el('option', { value: id, text: QTE_NAMES()[id], selected: id === hold.qte })))
  kind.addEventListener('change', () => put({ kind: kind.value, qte: HOLDS_QTE(kind.value, hold) }))
  qte.addEventListener('change', () => put({ kind: hold.kind, qte: qte.value }))
  return el('span', { class: 'game-adds' }, [kind, qte])
}

// ─── 护体、劲路、压制技 (plans/38) ──────────────────────────────────────
export const GUARD_WORDS = () => ({ 罡气: t`罡气（怕内劲，挡外劲）`, 真气: t`真气（怕点穴，挡内劲）`, 灵光: t`灵光（怕破法，挡点穴）`, 心防: t`心防（怕心法，挡外劲）` })
export const PIN_EFFECT_NAMES = () => ({ weaken: t`卸力：它的攻击 −10%/−20%/−30%`, disarm: t`缴械：不能蓄力、没招式效果、攻击 −30%`, bind: t`缠缚：二层隔回合才动，三层动不了`, sealMoves: t`封穴：封擒技、蓄力、招式效果，打完才解`, drain: t`采补：每回合回你 8%/12%/16% 气力`, turn: t`倒戈：它 15%/30%/45% 打到自己人`, counter: t`剑架：它打你时被反震`, mirror: t`以彼之道（学来的，不用选）` })
const TIER_GUARD = () => t`不写：按档位给（普通、精英一层，首领两层，喽啰没有；种类按擒技猜）`

/** A foe's 护体 in a line: 真气 / 外层罡气、内层真气 / 没有 / 按档位. */
export function guardText(guard) {
  if (guard === false) return t`没有护体`
  if (!Array.isArray(guard) || !guard.length) return ''
  return guard.length > 1 ? t`外层${guard[0].type}、内层${guard[1].type}` : guard[0].type
}

/**
 * A foe's 护体, to edit: its kind (or none, or the tier's own), a second 层 for a 首领, and how big (a share of its
 * life). `table`: the card's own 护体 beside the four. `put(guard)` keeps it: [{ type, size? }], false, or null.
 */
export function guardEditor({ el, name, guard, table = {}, put }) {
  const layers = Array.isArray(guard) ? guard : []
  const kinds = [...Object.keys(GUARDS), ...Object.keys(table).filter(type => !GUARDS[type])]
  const words = GUARD_WORDS()
  const select = (label, value, options, change) => {
    const box = el('select', { 'aria-label': label }, options.map(([key, text]) => el('option', { value: key, text, selected: key === value })))
    box.addEventListener('change', () => change(box.value))
    return box
  }
  const outer = select(t`${name}的护体`, guard === false ? 'none' : layers[0]?.type ?? '', [['', t`按档位`], ...kinds.map(type => [type, words[type] ?? type]), ['none', t`没有护体`]], value => put(value === 'none' ? false : value ? cleanGuard([{ ...(layers[0] ?? {}), type: value }, ...layers.slice(1)]) : null))
  const inner = layers.length ? select(t`${name}的内层护体（首领才有）`, layers[1]?.type ?? '', [['', t`没有内层`], ...kinds.map(type => [type, t`内层：${type}`])], value => put(cleanGuard(value ? [layers[0], { ...(layers[1] ?? {}), type: value }] : [layers[0]]))) : null
  const size = layers.length ? el('input', { type: 'number', min: 5, max: 100, step: 5, value: layers[0].size ? Math.round(layers[0].size * 100) : '', placeholder: String(Math.round(GUARD_SIZE.elite * 100)), 'aria-label': t`${name}的护体有多厚（占气血的百分之几）`, class: 'game-hold-percent' }) : null
  size?.addEventListener('change', () => put(cleanGuard(layers.map(layer => ({ type: layer.type, ...(Number(size.value) > 0 ? { size: Number(size.value) / 100 } : {}) })))))
  return el('span', { class: 'game-adds' }, [outer, inner, size ? el('label', { class: 'game-hold-check' }, [el('span', { text: t`厚` }), size, el('span', { text: t`% 气血` })]) : null, layers.length ? null : el('span', { class: 'hint', text: guard === false ? '' : TIER_GUARD() })])
}

/** A skill's 劲路 (what it strikes a 护体 as): as set, or as its name says. `put(force)` keeps it ('' to guess again). */
export function forcePicker({ el, name, value, put }) {
  const box = el('select', { 'aria-label': t`${name}的劲路` }, [
    el('option', { value: '', text: t`按名字猜：${forceOf(name)}`, selected: !value }),
    ...FORCES.map(force => el('option', { value: force, text: force === TRUE_FORCE ? t`真劲（无视护体，不削护体）` : force, selected: force === value })),
  ])
  box.addEventListener('change', () => put(box.value))
  return box
}

/** What a 压制技 does (a skill of the kind `hold`, in a fight with 护体). `put(effect)` keeps it. */
export function pinEffectPicker({ el, name, value, kind = 'pin', put }) {
  const box = el('select', { 'aria-label': t`${name}压制时的效果` }, PIN_EFFECTS.filter(effect => effect !== 'mirror').map(effect => el('option', { value: effect, text: PIN_EFFECT_NAMES()[effect], selected: effect === (value ?? KIND_EFFECT[kind]) })))
  box.addEventListener('change', () => put(box.value))
  return box
}

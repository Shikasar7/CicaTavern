// 擒技 in the rules window (plans/29): a foe's in the 敌人图鉴, the kind of one a skill of the player's is, and the
// words both share with the fight. Kept apart from game-rules.js, which only places what is made here.
import { t } from '/i18n.js'
import { HOLD_DEPTH, HOLD_KIND_IDS, HOLD_KINDS, QTE_TYPES, cleanHolds, holdWords } from '/shared/game/battle.js'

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
export function holdsEditor({ el, name, foe, plain = false, put }) {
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
      ...Array.from({ length: HOLD_DEPTH }, (_, layer) => field(t`${hold.name}${LAYER_WORDS()[layer]}的样子`, hold.stages?.[layer], 80, value => change({ stages: Array.from({ length: HOLD_DEPTH }, (_, i) => (i === layer ? value : hold.stages?.[i] ?? '')) }), t`${LAYER_WORDS()[layer]}什么样（给模型照着写，可不填）`)),
      el('div', { class: 'game-hold-left' }, [
        field(t`${hold.name}留下的处境`, hold.after, 12, value => change({ after: value }), t`处境：${words.after}`),
        field(t`${hold.name}的印记`, hold.brand, 12, value => change({ brand: value }), t`印记：${words.brand}`),
        field(t`${hold.name}的 CG 组名`, hold.cg, 40, value => change({ cg: value }), t`CG 名：${hold.name}`),
      ]),
    ])
  }
  box.replaceChildren(
    ...holds.map(card),
    holds.length < 2 ? el('button', { type: 'button', class: 'btn small', text: t`加一个擒技`, onclick: () => keep([...holds, { name: '', kind: 'charm' }]) }) : null,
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

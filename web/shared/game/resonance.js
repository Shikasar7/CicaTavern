// @ts-check
// Rulebook and save side of contract resonance. The fight receives no dialogue or variable paths.
import { getPath, unwrap } from '../vars.js'
import { bondOf, formAt } from './growth.js'
import { raisesOn } from './raise.js'

const effects = {
  chase: { power: 0.75, exposed: 1.75 },
  armour: { absorb: 0.20, power: 0.75 },
  echo: { heal: 0.12 },
  dive: { power: 1.25 },
}
const word = (value, n = 40) => typeof value === 'string' ? value.trim().slice(0, n) : ''

export function cleanResonances(rows, forms, enabled) {
  const out = {}
  for (const [who, row] of Object.entries(rows ?? {})) {
    const effect = row?.effect
    const name = word(row?.name)
    if (!forms[who]?.[1] || !name || !Object.hasOwn(effects, effect) || !Array.isArray(row.lesson)) continue
    const partner = word(row.partner)
    const path = word(row.path, 120)
    if (effect === 'dive' && (!partner || !path)) continue
    const lesson = row.lesson.slice(0, 4).map(step => ({
      prompt: word(step?.prompt, 350), choices: Array.isArray(step?.choices) ? step.choices.slice(0, 4).map(s => word(s, 80)) : [],
      answer: step?.answer, miss: word(step?.miss, 200), success: word(step?.success, 350),
    }))
    if (!lesson.length || lesson.some(s => !s.prompt || s.choices.length < 2 || !Number.isInteger(s.answer) || !s.choices[s.answer])) continue
    out[who] = { name, effect, detail: word(row.detail, 250), lesson, ...(partner && path ? { partner, path } : {}) }
  }
  return Object.keys(out).length ? { resonances: out, resonanceEnabled: enabled === true } : {}
}

// Keep the author's definitions and branch progress when a card switches the feature off.
function hasPet(book, name) {
  return name !== '@player' && !!book.forms?.[name]?.[1] &&
    (Object.hasOwn(book.companions ?? {}, name) || (book.tame === true && Object.hasOwn(book.foes ?? {}, name)))
}
export const canResonate = book => raisesOn(book) && Object.keys(book.resonances ?? {}).some(name => hasPet(book, name))
export const resonanceOn = book => book.resonanceEnabled === true && canResonate(book)
export const resonanceFor = (book, name) => book.resonanceEnabled === true && raisesOn(book) && hasPet(book, name) ? book.resonances?.[name] : undefined
export function albumOf(sheet, book) {
  if (!sheet.resonanceAlbum?.length || !resonanceOn(book)) return []
  return Object.entries(book.resonances).filter(([name, r]) => hasPet(book, name) && sheet.resonanceAlbum.includes(r.name)).map(([, r]) => r)
}

// Only an exact row and an explicit flag count. Old rows need a player's confirmation.
export function readPartners(book, state) {
  return Object.fromEntries(Object.entries(book.resonances ?? {}).filter(([who, r]) => r.partner && resonanceFor(book, who)).map(([who, r]) => {
    const row = unwrap(getPath(state ?? {}, r.path))
    const flag = unwrap(row?.同行)
    return [who, !row || typeof row !== 'object' ? 'absent' : flag === '是' ? 'here' : flag === '否' ? 'away' : 'unknown']
  }))
}

export function lessonBlock(sheet, book, member) {
  const r = resonanceFor(book, member.name)
  if (!r) return '无共鸣'
  if (r.partner && sheet.partners?.[member.name] !== 'here') {
    const status = sheet.partners?.[member.name]
    if (status === 'unknown') return '待确认' + r.partner + '是否同行'
    return r.partner + (status === 'away' ? '已离队' : '尚未缔结契约')
  }
  if (formAt(member, book) < 1) return '先进化到' + book.forms[member.name][1].name
  if (!bondOf(member)) return '羁绊升至一档后开放练习'
  if (member.hurt || member.life <= 0) return '先恢复到可出战状态'
  if (member.bench || !sheet.party?.some(m => m.name === member.name)) return '先安排出战'
  return ''
}

export function learnResonance(sheet, book, op) {
  const r = resonanceFor(book, op.name)
  const member = sheet.party?.find(m => m.name === op.name)
  if (!r || !member) return null
  if (op.op === 'partner') {
    if (!r.partner || sheet.partners?.[op.name] !== 'unknown') return null
    return { sheet: { ...sheet, partners: { ...sheet.partners, [op.name]: 'here' } }, line: '确认' + r.partner + '正在同行' }
  }
  if (member.resonance === r.effect || lessonBlock(sheet, book, member)) return null
  if (op.answers?.length !== r.lesson.length || r.lesson.some((s, i) => op.answers[i] !== s.answer)) return null
  const party = sheet.party.map(m => m === member ? { ...m, resonance: r.effect, ...(r.partner ? { recovered: true } : {}) } : m)
  const line = (r.partner ? r.partner + '与' + op.name + '完成复健与试飞，左翼旧伤已愈，' : op.name) + '习得共鸣「' + r.name + '」'
  return { sheet: collectResonances({ ...sheet, party }, book), line }
}

// Collection belongs to the branch. Learning belongs to the individual, including while boarded.
export function collectResonances(sheet, book) {
  if (!resonanceOn(book)) return sheet
  const album = new Set(sheet.resonanceAlbum)
  for (const member of [...(sheet.party ?? []), ...(sheet.box ?? [])]) {
    const r = resonanceFor(book, member.name)
    if (r && member.resonance === r.effect && bondOf(member) >= 2) album.add(r.name)
  }
  return album.size ? { ...sheet, resonanceAlbum: [...album] } : sheet
}

export function resonanceSetup(sheet, book, allies) {
  if (!allies.length || !resonanceOn(book)) return {}
  const pairs = {}
  allies.forEach((member, i) => {
    const r = resonanceFor(book, member.name)
    if (!r || member.resonance !== r.effect || lessonBlock(sheet, book, member) || (r.partner && !member.recovered)) return
    pairs['ally-' + i] = { name: r.name, effect: r.effect, partner: r.partner || '主角', detail: r.detail, ...effects[r.effect] }
  })
  return Object.keys(pairs).length ? { resonance: { version: 1, pairs } } : {}
}

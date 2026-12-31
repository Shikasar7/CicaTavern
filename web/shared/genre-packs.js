// @ts-check
import { SKILLS } from './game/battle.js'
import { GROWTH_LEVELS, cleanForms, cleanGrowth } from './game/growth.js'
import { LEVELS, cleanRulebook, cleanTypes } from './game/sheet.js'
import { LOOKS } from './look.js'

export const GENRE_FORMAT = 'cicatavern-genre'
export const GENRE_NAME_MAX = 80
export const GENRE_ABOUT_MAX = 600

const record = value => value && typeof value === 'object' && !Array.isArray(value)
const text = (value, max) => typeof value === 'string' ? value.trim().slice(0, max) : ''
const namedEntries = value => Object.entries(record(value) ? value : {}).filter(([name]) => name.trim() && !Object.hasOwn(Object.prototype, name.trim()))

export function cleanGenrePack(json) {
  if (!record(json) || json.format !== GENRE_FORMAT || json.version !== 1 || !record(json.pack)) return null
  const name = text(json.name, GENRE_NAME_MAX)
  if (!name) return null

  const raw = json.pack
  const pack = {}
  const starting = Object.fromEntries(namedEntries(raw.skills).filter(([, kind]) => typeof kind === 'string' && Object.hasOwn(SKILLS, kind)).map(([skill, kind]) => [skill.trim(), kind]))
  const book = cleanRulebook({ level: raw.level, energyName: raw.energyName, words: raw.words, skills: starting, start: { skills: Object.keys(starting) } })
  const skills = Object.fromEntries(book.start.skills.filter(skill => Object.hasOwn(book.skills, skill)).map(skill => [skill, book.skills[skill]]))
  const types = cleanTypes(Object.fromEntries(namedEntries(raw.types)))
  const forms = cleanForms(Object.fromEntries(namedEntries(raw.forms)))
  if (raw.energyName === '' || book.energyName) pack.energyName = book.energyName
  if (Object.keys(book.words).length || (record(raw.words) && !Object.keys(raw.words).length)) pack.words = book.words
  if (Object.keys(skills).length) pack.skills = skills
  if (LOOKS.includes(raw.look)) pack.look = raw.look
  if (raw.lead === 'self' || raw.lead === 'command') pack.lead = raw.lead
  if (typeof raw.tame === 'boolean') pack.tame = raw.tame
  if (Object.keys(types).length) pack.types = types
  if (Object.keys(forms).length) pack.forms = forms
  if (record(raw.growth)) {
    if (raw.growth.level === 'off') pack.growth = { level: 'off' }
    else {
      const { level, ...lean } = cleanGrowth({ ...raw.growth, level: raw.growth.level ?? 'standard' }) ?? {}
      if (GROWTH_LEVELS.includes(raw.growth.level) && level) pack.growth = { level, ...lean }
      else if (Object.keys(lean).length) pack.growth = lean
    }
  }
  if (LEVELS.includes(raw.level)) pack.level = book.level
  if (typeof raw.sanity === 'boolean') pack.sanity = raw.sanity
  return Object.keys(pack).length ? { format: GENRE_FORMAT, version: 1, name, about: text(json.about, GENRE_ABOUT_MAX), pack } : null
}

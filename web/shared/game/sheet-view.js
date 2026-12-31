// @ts-check
// CicaTavern.sheet() (web/compat.js): the player's sheet as a card's own page reads it, for a status bar that shows
// 战力, a 江湖榜 that ranks the player among the card's people, a page of the party. Only what there is to show, in
// the card's own words for it, as plain data: the page cannot change anything through it.
import { ATTRIBUTES, attributeNames, levelNeeds, rankNow, skillKindIn, wordFor } from './sheet.js'
import { formOf, growsOn, perkOf, powerOf, stageOf } from './growth.js'
import { raisedPower, raisesOn } from './raise.js'
import { modifierOf } from './dice.js'
import { DOOM } from './plight.js'
import { heroSheet, rosterOf } from './heroes.js'
import { sparOf } from './encounter.js'

/** The shape's version: a page can tell what it is reading. */
export const SHEET_VIEW = 1
const MONEY = ['money', 'money2']

const attributesOf = (who, named) => ATTRIBUTES.map(({ id, name }) => ({ id, name: named[id] || name, value: who.attributes?.[id] ?? 10, modifier: modifierOf(who.attributes?.[id] ?? 10) }))

/** One of the party, or the player: what they are, as a page shows it. */
function personOf(who, book, named, grows) {
  const form = formOf(who, book)
  return {
    level: who.level ?? 1,
    life: who.life,
    maxLife: who.maxLife,
    energy: who.energy,
    maxEnergy: who.maxEnergy,
    attributes: attributesOf(who, named),
    points: who.points ?? 0,
    skills: (who.skills ?? []).map(name => ({ name, kind: skillKindIn(book, name), ...(grows ? { stage: stageOf(who.mastery?.[name]) } : {}) })),
    gear: { ...(who.gear ?? {}) },
    perks: (who.perks ?? []).map(key => perkOf(book, key)?.name).filter(Boolean),
    form: form?.name ?? '',
    power: raisesOn(book) ? raisedPower(who, book) : powerOf(who, book),
  }
}

/**
 * The sheet `sheetOf` reads (with the turn's operations done, as the 游戏菜单 shows it), as a page reads it. Null with
 * no sheet. `nextLevel`: the experience the level takes, null where the card keeps the level itself. `day`: the story's
 * day (encounter.js sparDayOf), for `spar.xpToday`: whether the day's first 切磋, worth experience, is still to be had
 * (false where the day is not known, as the server then gives none).
 */
export function frameSheet(sheet, book, { day = null } = {}) {
  if (!sheet || !book) return null
  const named = attributeNames(book)
  const grows = growsOn(book)
  const bound = book.bindings ?? {}
  return {
    v: SHEET_VIEW,
    ...personOf(sheet, book, named, grows),
    rank: rankNow(sheet, book) ?? '',
    experience: sheet.experience ?? 0,
    nextLevel: bound.level || bound.rank ? null : levelNeeds(sheet.level ?? 1, book),
    energyName: book.energyName || '气力',
    ...(sheet.sanity === undefined ? {} : { sanity: sheet.sanity, maxSanity: sheet.maxSanity }),
    // Each kind of money the card keeps, by its name for it.
    money: MONEY.filter(field => bound[field]).map(field => ({ id: field, name: wordFor(book, field), value: sheet[field] ?? 0 })),
    // 处境 (plans/29) come with their 层 and who left them; 印记 with how deep, how often given in to, and whether
    // they have come to their bad end (DOOM: so many 层 and falls).
    conditions: (sheet.conditions ?? []).map(({ name, days, turns, stacks, by }) => ({ name, days, turns, ...(stacks ? { stacks } : {}), ...(by ? { by } : {}) })),
    brands: (sheet.brands ?? []).map(({ name, layers, falls, doom }) => ({ name, layers, falls, doom: doom === true })),
    brandsDoom: { ...DOOM },
    things: (sheet.things ?? []).map(({ name, count }) => ({ name, count, ...(book.items?.[name]?.type ? { type: book.items[name].type } : {}) })),
    quests: (sheet.quests ?? []).map(({ title, status }) => ({ title, status })),
    party: (sheet.party ?? []).map(member => ({ name: member.name, ...personOf(member, book, named, grows), fielded: member.bench !== true, hurt: member.hurt === true, ...(member.hero ? { hero: true } : {}) })),
    // 群像 (plans/30): who is played, and each of the others (`together`: in the party). Only in a story of more than one.
    ...(sheet.hero ? { hero: sheet.hero, heroes: rosterOf(sheet).slice(1).map(name => ({ name, together: (sheet.party ?? []).some(member => member.hero && member.name === name), ...personOf(heroSheet(sheet, book, name), book, named, grows), rank: rankNow(heroSheet(sheet, book, name), book) ?? '' })) } : {}),
    spar: { xpToday: sparOf(sheet, day).first },
    words: { skill: wordFor(book, 'skill'), party: wordFor(book, 'party'), perk: wordFor(book, 'perk'), weapon: wordFor(book, 'weapon'), armour: wordFor(book, 'armour'), trinket: wordFor(book, 'trinket') },
  }
}

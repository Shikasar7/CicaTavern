// The creator kit's sample of a card with variables (creator-kit/templates/card-mvu): what its README says it does, it
// does here. Creators' agents copy it (a trial, 2026-12-15: an agent with the kit alone had to put all of it together
// from six pages), so a change in how entries, EJS or the variable rules run that breaks it is seen.
import { before, test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { normalizeCard, greetingsOf } from '../server/cards.mjs'
import { greetingState } from '../server/chats.mjs'
import { checkCard } from '../server/forge/check.mjs'
import { keepToSchema, helperScriptsOf } from '../server/schema.mjs'
import { applyStateUpdates } from '../server/state.mjs'
import { initTemplates, templateSession } from '../server/template.mjs'
import { initialState } from '../server/worldbook.mjs'
import { renderEntry } from '../server/prompt.mjs'
import { checkItemFile } from '../server/workshop/checks.mjs'

before(() => initTemplates())

const read = () => readFile(new URL('../creator-kit/templates/card-mvu/card.json', import.meta.url), 'utf8')
const names = { char: '林小满', user: '你' }

test('the sample card with variables: nothing to mend, two openings with values of their own', async () => {
  const raw = JSON.parse(await read())
  const card = normalizeCard(raw)
  assert.deepEqual(checkCard(card, { helpers: helperScriptsOf(raw.data.extensions) }).map(item => item.id), [])
  const { findings } = await checkItemFile({ type: 'card', name: 'card.json', data: Buffer.from(JSON.stringify(raw)) })
  assert.deepEqual(findings.filter(found => found.level !== 'info'), [])
  const start = initialState([card.book])
  const [one, two] = greetingsOf(card).map(text => greetingState(start, text))
  assert.deepEqual(one, start, 'the first opening has the card\'s own values, written whole')
  assert.deepEqual(Object.keys(two), Object.keys(start))
  assert.equal(two.好感, 55)
  assert.equal(Object.keys(two.借出).length, 2)
})

test('every sample card names its world book for SillyTavern (extensions.world): without it nothing in the book works there', async () => {
  for (const name of ['card-basic', 'card-frame-ui', 'card-stage', 'card-game-rules', 'card-mvu']) {
    const { data } = JSON.parse(await readFile(new URL(`../creator-kit/templates/${name}/card.json`, import.meta.url), 'utf8'))
    assert.equal(data.extensions.world, data.character_book.name, name)
  }
})

test('the sample card with variables: one stage at a time, a due book said, its rules hold the values', async () => {
  const card = normalizeCard(JSON.parse(await read()))
  const entry = title => card.book.entries.find(item => item.comment === title)
  const of = (title, state) => {
    const session = templateSession({ state, local: {}, global: {}, names })
    try {
      const out = renderEntry(entry(title), { state, names, session })
      assert.equal(out.error ?? null, null, title)
      return out.text
    } finally {
      session.dispose()
    }
  }
  const stages = [0, 29, 30, 69, 70, 100].map(好感 => of('店员对老板的态度', { 好感 }))
  assert.equal(new Set(stages).size, 3)
  assert.deepEqual([stages[0] === stages[1], stages[2] === stages[3], stages[4] === stages[5]], [true, true, true])
  const due = (日期, 归还) => of('快到期的书', { 日期, 借出: { '《甲》': { 借给: '老周', 归还 } } })
  assert.deepEqual([due(1, 5), due(4, 5), due(5, 5), due(7, 5), due(3, 0)].map(text => /(明天到期|今天到期|过期 \d+ 天)/.exec(text)?.[1] ?? text), ['', '明天到期', '今天到期', '过期 2 天', ''])
  const guests = Array.from({ length: 200 }, () => of('门铃响了', {}))
  const came = guests.filter(Boolean).length
  assert.ok(came > 20 && came < 85, `one time in four: ${came} of 200`)

  const before = { 好感: 20, 现金: 120, 日期: 1, 时段: '傍晚', 借出: {} }
  const { state } = applyStateUpdates(before, '<UpdateVariable>\n<JSONPatch>[{"op":"replace","path":"/好感","value":140},{"op":"replace","path":"/现金","value":-5},{"op":"replace","path":"/日期","value":"2"},{"op":"replace","path":"/时段","value":"半夜"},{"op":"add","path":"/借出/《盐》","value":{"借给":"船长"}}]</JSONPatch>\n</UpdateVariable>')
  assert.deepEqual(keepToSchema(card.mvuSchema, state).state, { 好感: 100, 现金: 0, 日期: 2, 时段: '半夜', 借出: { '《盐》': { 借给: '船长', 归还: 0 } } }, 'a word of its own and a key left out do not stop the rules')
})

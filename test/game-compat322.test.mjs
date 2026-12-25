import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { normalizeCard } from '../server/cards.mjs'
import { createRulebooks } from '../server/game.mjs'
import { createStore } from '../server/store.mjs'

// The 3.2.2 limit belongs to disk data, not just the current editor. A
// previous rulebook saved by another device can contain all six tables.
test('a rules edit preserves all 384 skills, resonance, boss and independent party settings from 3.2.2', async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 'game-322-'))
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5 }))
  const store = createStore(dir)
  await store.init()
  await store.saveCard({ ...normalizeCard({ name: 'test', first_mes: 'hello' }), id: 'card' })
  const file = path.join(store.dirs.cards, 'card', 'game.json')
  const table = v => Object.fromEntries(Array.from({ length: 384 }, (_, i) => ['招' + i, v]))
  const tables = {
    skills: table('strike'), skillTypes: table('水'), skillAs: table('真劲'), skillTune: table({ cost: 3 }),
    skillAdds: table([{ id: 'expose', size: 'small' }]), skillPictures: table('cast.webp'),
  }
  const original = {
    ...tables, level: 'full', types: { 水: ['火'], 火: ['水'] }, growth: { level: 'rich', raise: true },
    tame: true, bindings: { party: '队伍' }, companions: { 狼: {} },
    foes: { 守将: { tameBoss: true, syncParty: false, moves: ['拔刀'] } },
    forms: { 狼: [{ name: '狼' }, { name: '白狼', at: { level: 2 } }] },
    resonances: { 狼: { effect: 'echo', name: '长歌', lesson: [{ prompt: '听', choices: ['甲', '乙'], answer: 0 }] } },
    resonanceEnabled: true,
  }
  await writeFile(file, JSON.stringify(original))
  await createRulebooks(store).change('card', { energyName: '灵力' })
  const saved = JSON.parse(await readFile(file, 'utf8'))
  for (const [name, entries] of Object.entries(tables)) {
    assert.equal(Object.keys(saved[name] ?? {}).length, 384, name)
    assert.deepEqual(saved[name], entries)
  }
  assert.equal(saved.energyName, '灵力')
  assert.equal(saved.foes.守将.tameBoss, true)
  assert.equal(saved.foes.守将.syncParty, false)
  assert.equal(saved.resonanceEnabled, true)
  assert.equal(saved.resonances.狼.name, '长歌')
})

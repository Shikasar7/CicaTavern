import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createStore } from '../server/store.mjs'
import { applyTurnGlobals, macroJournal } from '../server/turn-globals.mjs'
import { diffWrites, initTemplates, templateSession } from '../server/template.mjs'
import { objectVariables, writeVariableMacros } from '../web/shared/vars.js'

function render(before, text) {
  const journal = macroJournal('worldbook')
  const global = structuredClone(before)
  const vars = objectVariables({ local: {}, global })
  const write = vars.write
  vars.write = (scope, name, value, delta) => {
    write(scope, name, value)
    if (scope === 'global') journal.record(name, delta)
  }
  writeVariableMacros(text, vars)
  return journal.annotate(before, diffWrites(before, global))
}

test('a global counter is rebased on the latest value; order and independent fields survive', () => {
  const before = { score: '4', detail: { n: 7 } }
  const changes = render(before, '{{addglobalvar::score::3}}{{decglobalvar::score}}{{incglobalvar::detail.n}}')
  assert.deepEqual(changes[0].arithmetic, { source: 'worldbook', amounts: [3, -1], existed: true })
  const latest = { score: '6', detail: { n: 8, keep: true }, other: 9 }
  assert.deepEqual(applyTurnGlobals(latest, changes), { score: 8, detail: { n: 9, keep: true }, other: 9 })
  assert.equal(latest.score, '6')
  assert.deepEqual(applyTurnGlobals({ n: 1 }, render({}, '{{incglobalvar::n}}')), { n: 2 })
})

test('set/delete and list/text changes are not inferred deltas, even when the result looks numeric', () => {
  const before = { n: 4, list: ['x'], label:'AB', gone:1 }
  const writes = render(before, '{{setglobalvar::n::8}}{{incglobalvar::n}}{{addglobalvar::list::y}}{{addglobalvar::label::2}}{{deleteglobalvar::gone}}')
  assert.ok(writes.every(w => !w.arithmetic))
  assert.deepEqual(applyTurnGlobals({ ...before, n:10 }, writes), { n:9, list:['x','y'], label:'AB2' })
  const explicit = render({ n: 4 }, '{{incglobalvar::n}}{{setglobalvar::n::7}}')
  assert.deepEqual(applyTurnGlobals({ n: 8 }, explicit), { n:'7' })
  const direct = macroJournal('worldbook')
  assert.deepEqual(direct.annotate({n:1}, diffWrites({n:1},{n:2})), [{op:'replace',path:'/n',value:2}])
})

test('a counter whose value or parent changed kind or was deleted is left as it is, with no overwrite; the others are added', () => {
  const writes = render({ n:4, stats:{score:1} }, '{{incglobalvar::n}}{{incglobalvar::stats.score}}')
  for (const current of [{n:6}, {n:6,stats:{}}, {n:6,stats:'text'}, {n:6,stats:{score:[]}}, {n:6,stats:{score:'error'}}]) {
    const before = structuredClone(current)
    const conflicts = []
    assert.deepEqual(applyTurnGlobals(current, writes, conflicts), { ...before, n: 7 })
    assert.deepEqual(conflicts, ['/stats/score'])
    assert.deepEqual(current, before)
  }
})

test('one counter in conflict does not take the turn\'s other writes with it: a set, a delete and a list are made', () => {
  const before = { n: 5, mode: 'easy', gone: 1, list: ['x'], other: 1 }
  const writes = render(before, '{{incglobalvar::n}}{{setglobalvar::mode::hard}}{{deleteglobalvar::gone}}{{addglobalvar::list::y}}')
  // Another chat deleted n while this turn's reply was being written.
  const latest = { mode: 'easy', gone: 1, list: ['x'], other: 2 }
  const conflicts = []
  assert.deepEqual(applyTurnGlobals(latest, writes, conflicts), { mode: 'hard', list: ['x', 'y'], other: 2 })
  assert.deepEqual(conflicts, ['/n'])
  // Every counter in conflict: nothing changes, and the caller's object is not the one returned.
  const alone = render({ n: 5 }, '{{incglobalvar::n}}')
  const kept = { n: 'text' }
  const result = applyTurnGlobals(kept, alone, conflicts)
  assert.deepEqual(result, { n: 'text' })
  assert.notEqual(result, kept)
  assert.deepEqual(conflicts, ['/n', '/n'])
})

test('preset names containing a period remain literal, and consecutive sources add once each', () => {
  const preset = macroJournal('preset')
  preset.record('a.b', {before:4, amount:1})
  const writes = preset.annotate({'a.b':4}, diffWrites({'a.b':4},{'a.b':5}))
  assert.deepEqual(applyTurnGlobals({'a.b':7},writes), {'a.b':8})
  const a = render({n:1}, '{{incglobalvar::n}}')
  const b = render({n:2}, '{{incglobalvar::n}}')
  assert.deepEqual(applyTurnGlobals({n:20}, [...a,...b]), {n:22})
})

test('duplicate delivery of one saved result, including after restart, cannot increment twice', async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'cica-receipt-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const store = createStore(root)
  await store.init()
  await store.saveSettings({ globalVars: { n: 4 } })
  const patch = render({ n: 4 }, '{{incglobalvar::n}}')
  let attempts = 0
  const commit = (s, id) => s.updateSettings(current => {
    attempts++
    return { globalVars: applyTurnGlobals(current.globalVars, patch) }
  }, { globalTurnId: id })
  await Promise.all([commit(store, 'turn1'), commit(store, 'turn1')])
  await store.saveSettings({ autoContinue: true })
  const disk = JSON.parse(await readFile(path.join(root, 'settings.json'), 'utf8'))
  assert.deepEqual(disk._globalTurnIds, ['turn1'])
  assert.equal(disk.globalVars.n, 5)
  const reopened = createStore(root)
  await commit(reopened, 'turn1')
  assert.equal(attempts, 1)
  const settings = await reopened.getSettings()
  assert.equal(settings.globalVars.n, 5)
  assert.equal('_globalTurnIds' in settings, false)
  assert.equal('_globalTurnIds' in reopened.settingsFrom(disk), false)
  await reopened.saveSettings({ _globalTurnIds: ['foreign'] })
  assert.deepEqual(JSON.parse(await readFile(path.join(root, 'settings.json'), 'utf8'))._globalTurnIds, ['turn1'])
  await commit(reopened, 'turn2')
  assert.equal((await reopened.getSettings()).globalVars.n, 6)
})

// templateSession's diff collapses a newly created parent into one object write.
// Separate prompts can both have seen that parent missing before either commits.
test('nested increments create missing parents once, without replacing a concurrent sibling', async t => {
  await initTemplates()
  function prepare() {
    const journal = macroJournal('worldbook')
    const session = templateSession({ global: {}, onGlobalMacro: journal.record })
    try {
      assert.equal(session.variableMacros('{{incglobalvar::detail.n}}{{incglobalvar::detail.deep.x}}'), '11')
      return journal.annotate({}, session.writes().global)
    } finally {
      session.dispose()
    }
  }
  const first = prepare(), second = prepare()
  const root = await mkdtemp(path.join(tmpdir(), 'cica-new-parent-'))
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 5 }))
  const store = createStore(root)
  await store.init()
  const commit = (patch, globalTurnId) => store.updateSettings(current => ({
    globalVars: applyTurnGlobals(current.globalVars, patch),
  }), { globalTurnId })
  await Promise.all([commit(first, 'one'), commit(second, 'two')])
  await commit(second, 'two')
  assert.deepEqual((await createStore(root).getSettings()).globalVars, { detail: { n: 2, deep: { x: 2 } } })
  const latest = { detail: { keep: 8, deep: { other: true, x: 4 } } }
  assert.deepEqual(applyTurnGlobals(latest, first), { detail: { keep: 8, n: 1, deep: { other: true, x: 5 } } })
  assert.deepEqual(latest, { detail: { keep: 8, deep: { other: true, x: 4 } } })
})

test('a missing branch is not permission to replace a deleted ancestor or an incompatible concurrent parent', () => {
  const patch = render({ stats: {} }, '{{incglobalvar::stats.detail.n}}')
  assert.deepEqual(applyTurnGlobals({ stats: {} }, patch), { stats: { detail: { n: 1 } } })
  for (const latest of [{}, { stats: { detail: 'x' } }, { stats: { detail: null } }, { stats: { detail: [] } }]) {
    const before = structuredClone(latest)
    const conflicts = []
    assert.deepEqual(applyTurnGlobals(latest, patch, conflicts), before)
    assert.deepEqual(conflicts, ['/stats/detail/n'])
    assert.deepEqual(latest, before)
  }
})

test('a whole object, mixed assignment or array is not inferred to be a group of counters', () => {
  const journal = macroJournal('worldbook')
  journal.record('detail.n', { before: undefined, amount: 1 })
  for (const value of [{ n: 1, other: 7 }, { n: 3 }, { n: 1, empty: {} }, [1]]) {
    const raw = diffWrites({}, { detail: value })
    assert.deepEqual(journal.annotate({}, raw), raw)
  }
  const writes = render({}, '{{setglobalvar::detail.n::4}}{{incglobalvar::detail.n}}')
  assert.deepEqual(applyTurnGlobals({ detail: { n: 8 } }, writes), { detail: { n: 5 } })
  assert.deepEqual(render({ x: [4] }, '{{incglobalvar::x[0]}}'), [{ op: 'replace', path: '/x', value: [5] }])
})

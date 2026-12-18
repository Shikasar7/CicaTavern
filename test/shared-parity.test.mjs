// Same inputs, same public modules, two runtimes. Expected values also catch
// accidental rule changes that would otherwise agree on both sides.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { browserPath, openPage } from './browser-page.mjs'

const cases = [
  ['game/dice', 'seedOf', ['对话', 'a', 3], 622098299],
  ['game/dice', 'rollD20', [622098299], 15],
  ['game/dice', 'judge', [1, 19, 10], { roll: 1, modifier: 19, dc: 10, total: 20, tier: 'fail' }],
  ['game/dice', 'judge', [11, 2, 15], { roll: 11, modifier: 2, dc: 15, total: 13, tier: 'close' }],
  ['vars', 'rebased', [{ hero: { hp: 9, xp: 0 } }, { hero: { hp: 8, xp: 0 } }, { hero: { hp: 9, xp: 5 } }], { hero: { hp: 8, xp: 5 } }],
  ['vars', 'patchVars', [{ a: 1, b: 2 }, { unset: ['b'], set: { c: 3 } }], { a: 1, c: 3 }],
  ['hide-floors', 'roundsOf', [[
    { id: 'root', role: 'assistant' }, { id: 'old', role: 'assistant' },
    { id: 'summary', role: 'assistant', compaction: true }, { id: 'u', role: 'user' },
    { id: 'a', role: 'assistant' }, { id: 'b', role: 'assistant', hidden: true },
  ], [0, 1, 2, 3, 4, 5], true], { replies: ['a'], floors: [3, 4], already: 1, skipped: 1 }],
]

test('shared rules: Node evaluates the fixtures without mutating their inputs', async () => {
  for (const [file, name, args, expected] of cases) {
    const rules = await import(`../web/shared/${file}.js`)
    const input = structuredClone(args)
    assert.deepEqual(rules[name](...input), expected, name)
    assert.deepEqual(input, args, name)
  }
})

test('shared rules: browser imports the same fixtures through the actual static routes', { skip: !browserPath() && 'no Chrome or Edge here' }, async t => {
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'tavern-parity-'))
  const app = createApp({ dataRoot, proxy: 'off', edition: 'release' })
  const server = await app.listen({ port: 0, listen: 'local' })
  t.after(async () => {
    app.network.stop()
    server.closeAllConnections()
    server.close()
    await rm(dataRoot, { recursive: true, force: true, maxRetries: 5 })
  })
  await app.store.saveSettings({ privacyNotice: 1 })
  const page = await openPage(`http://127.0.0.1:${server.address().port}/?mute`)
  try {
    for (const [file, name, args, expected] of cases) {
      const actual = await page.evaluate(`import('/shared/${file}.js').then(rules => {
        const input = ${JSON.stringify(args)}
        return { value: rules.${name}(...input), input }
      })`)
      assert.deepEqual(actual, { value: expected, input: args }, name)
    }
  } finally {
    await page.close()
  }
})

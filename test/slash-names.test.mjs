// The app's own slash commands by name (web/shared/slash-names.js): what no card, plugin or extension may take, held to the
// code that runs them, so a command added there cannot be left out here.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { TYPED_COMMANDS, commandHelp, isBuiltInCommand } from '../web/shared/slash-names.js'
import { COSMETIC } from '../web/stscript.js'

const source = name => readFileSync(new URL(`../${name}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const cases = text => [...text.matchAll(/^\s*case '([^']+)':/gm)].map(match => match[1])

test('every command the app runs has its name here, and may not be taken', () => {
  const runner = source('web/stscript.js')
  const app = source('web/app.js')
  const page = app.slice(app.indexOf('async function runFrameSlash('), app.indexOf('async function hideFloors('))
  const sandbox = source('server/card-scripts.mjs')
  const server = sandbox.slice(sandbox.indexOf('const slashHost = {'), sandbox.indexOf('g.triggerSlash ='))
  const own = [...cases(runner.slice(runner.indexOf('switch (name)'))), ...cases(page), ...[...server.matchAll(/name === '([a-z]+)'/g)].map(match => match[1]), 'continue', '继续']
  assert.ok(own.length > 80, String(own.length))
  assert.deepEqual(own.filter(name => !isBuiltInCommand(name)), [])
  assert.deepEqual(TYPED_COMMANDS.filter(name => !own.includes(name)), [], 'and none is listed that nothing runs')
})

test('the names that do nothing here may be taken', () => {
  assert.deepEqual([...COSMETIC].filter(isBuiltInCommand), [])
})

test('each command the player can type says what it does', () => {
  const words = commandHelp({ t: String.raw })
  assert.deepEqual(Object.keys(words).sort(), [...TYPED_COMMANDS].sort())
  for (const name of TYPED_COMMANDS) assert.ok(words[name].help && typeof words[name].args === 'string', name)
})

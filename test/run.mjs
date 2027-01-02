// Runs tests with a temporary folder that goes away afterwards (test/temp-run.mjs), from the repository root:
//   node test/run.mjs --all                                  every test (npm test)
//   node test/run.mjs test/chats.test.mjs [more, options]    these; the options are node --test's own, written --name=value
// Never everything by accident: node --test without a file runs each script below test/, and a list that came out empty
// started twelve whole SillyTaverns at once (2026-12-29).
import { spawnSync } from 'node:child_process'
import { existsSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { tempRun } from './temp-run.mjs'

const args = process.argv.slice(2)
const root = fileURLToPath(new URL('../', import.meta.url))
const options = args.filter(arg => arg.startsWith('-') && arg !== '--all')
let files = args.filter(arg => !arg.startsWith('-'))
const wrong = files.filter(file => !file.endsWith('.test.mjs') || !existsSync(file))
if (args.includes('--all')) files = readdirSync(path.join(root, 'test')).filter(name => name.endsWith('.test.mjs')).sort().map(name => path.join(root, 'test', name))
if (wrong.length || !files.length) {
  console.error(wrong.length ? `No such test: ${wrong.join(', ')}` : 'No test named: give the files, or --all for every one.')
  process.exit(2)
}
const temp = tempRun()
const { status, error } = spawnSync(process.execPath, ['--test', ...options, ...files], { stdio: 'inherit', windowsHide: true })
temp.done(status === 0)
if (error) throw error
process.exitCode = status ?? 1

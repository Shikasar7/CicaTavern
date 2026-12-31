#!/usr/bin/env node
// @ts-check
// For adding types to the old files, one at a time (types/README.md):
//   node scripts/types.mjs check <file…>    the errors these files would have, checked already or not
//   node scripts/types.mjs left             the files not checked yet, with how many errors each has
//   node scripts/types.mjs same [commit]    whether the code itself is as it was at that commit (HEAD when not said):
//                                           every changed .js/.mjs file read without its comments, what differs printed
//   node scripts/types.mjs settle           takes the files that start with // @ts-check out of the unchecked.txt lists
import { execFile, execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const PROJECTS = ['server', 'shared', 'page']
const [command, ...rest] = process.argv.slice(2)
/** @param {string} file */
const read = file => readFileSync(path.join(ROOT, file), 'utf8')
/** @param {string} file */
const named = file => path.relative(ROOT, path.resolve(file)).split(path.sep).join('/')

/** Every error as if each file were checked: file → its lines, each once. */
async function errors() {
  const tsc = createRequire(import.meta.url).resolve('typescript/bin/tsc')
  const said = await Promise.all(PROJECTS.map(project => new Promise(resolve => {
    execFile(process.execPath, [tsc, '-p', path.join(ROOT, 'types', `tsconfig.${project}.json`), '--checkJs', '--pretty', 'false'], { cwd: ROOT, maxBuffer: 1 << 27 }, (_, stdout) => resolve({ project, text: stdout }))
  })))
  /** @type {Map<string, string[]>} */
  const found = new Map()
  for (const { project, text } of said) {
    let file = ''
    for (const line of text.split(/\r?\n/)) {
      const at = /^(\S.*?)\((\d+,\d+)\): (error .*)$/.exec(line)
      if (at) file = at[1].replace(/\\/g, '/')
      if (!file || !line) continue
      const list = found.get(file) ?? []
      found.set(file, list)
      list.push(at ? `[${project}] ${line}` : line)
    }
  }
  return found
}

const lists = ['types/unchecked.txt', ...readdirSync(path.join(ROOT, 'server')).map(name => `server/${name}/unchecked.txt`)].filter(file => existsSync(path.join(ROOT, file)))
/** @param {string} line */
const isFile = line => Boolean(line.trim()) && !line.startsWith('#')

if (command === 'check' && rest.length) {
  const found = await errors()
  let count = 0
  for (const file of rest.map(named)) {
    const lines = found.get(file) ?? []
    count += lines.length
    console.log(lines.length ? lines.join('\n') : `${file}: no errors`)
  }
  process.exitCode = count ? 1 : 0
} else if (command === 'left') {
  const found = await errors()
  const left = lists.flatMap(file => read(file).split(/\r?\n/).filter(isFile)).map(file => ({ file, count: (found.get(file) ?? []).filter(line => line.startsWith('[')).length }))
  for (const { file, count } of left.sort((a, b) => a.count - b.count)) console.log(String(count).padStart(5), file)
  console.log(`${left.length} files`)
} else if (command === 'same') {
  const esbuild = createRequire(import.meta.url)('esbuild')
  const base = rest[0] ?? 'HEAD'
  /** @param {string[]} args */
  const git = args => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 28 })
  // Printed from what the code means: comments, spaces and brackets that change nothing are gone (written tight first,
  // since only then every comment goes), then a statement a line.
  /** @param {string} code @returns {string[]} */
  const bare = code => {
    const print = (/** @type {string} */ text, /** @type {object} */ how) => esbuild.transformSync(text, { loader: 'js', legalComments: 'none', charset: 'utf8', ...how }).code
    return print(print(code, { minifyWhitespace: true }), {}).split('\n')
  }
  const changed = git(['diff', '--name-only', '--diff-filter=M', base]).split('\n').filter(file => /\.m?js$/.test(file))
  let differ = 0
  for (const file of changed) {
    const [was, now] = [bare(git(['show', `${base}:${file}`])), bare(read(file))]
    if (was.join('\n') === now.join('\n')) continue
    differ++
    console.log(`--- ${file}`)
    const [had, has] = [new Set(was), new Set(now)]
    for (const line of was) if (!has.has(line)) console.log(`- ${line}`)
    for (const line of now) if (!had.has(line)) console.log(`+ ${line}`)
  }
  console.log(`${changed.length} changed files, ${differ} with other code`)
  process.exitCode = differ ? 1 : 0
} else if (command === 'settle') {
  for (const list of lists) {
    const text = read(list)
    const kept = text.split('\n').filter(line => !isFile(line) || !/^\/\/ @ts-check\r?\n/.test(read(line.trim())))
    const gone = text.split('\n').length - kept.length
    if (gone) writeFileSync(path.join(ROOT, list), kept.join('\n'))
    console.log(`${list}: ${gone} taken out, ${kept.filter(isFile).length} left`)
  }
} else {
  console.log('node scripts/types.mjs check <file…> | left | same [commit] | settle')
  process.exitCode = 1
}

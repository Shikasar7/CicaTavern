// web/shared runs in both the browser and the server (including Android Node).
// Parse as ESM, without executing a candidate module or loading its imports.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import { posix } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const root = new URL('../web/shared/', import.meta.url)
const hosts = [
  'require', 'process', 'global', 'globalThis', 'Buffer', 'module', '__dirname', '__filename',
  'document', 'window', 'self', 'navigator', 'location', 'localStorage', 'sessionStorage',
  'indexedDB', 'customElements', 'HTMLElement', 'addEventListener', 'postMessage',
  'fetch', 'XMLHttpRequest', 'WebSocket', 'AgentTavernAndroid', 'cicatavernNative', 'webkit',
]
// esbuild's define only rewrites unbound identifiers, not comments, object keys,
// string literals or injected arguments. Keep unused functions for this check.
const define = Object.fromEntries(hosts.map(name => [name, '__cicaHost.' + name]))

async function check(file, contents, files) {
  const result = await build({
    absWorkingDir: fileURLToPath(root),
    stdin: { contents, sourcefile: file }, bundle: true, write: false, format: 'esm',
    treeShaking: false, external: ['*'], metafile: true, define, logLevel: 'silent',
    logOverride: { 'unsupported-dynamic-import': 'error' },
  })
  for (const { path, kind } of Object.values(result.metafile.inputs).flatMap(input => input.imports)) {
    const target = posix.join(posix.dirname(file), path)
    assert.ok(kind === 'import-statement' && /^\.\.?\//.test(path) && files.has(target),
      `${file}: only static relative imports within web/shared are allowed: ${path}`)
  }
  const host = result.outputFiles[0].text.match(/\b__cicaHost\.(\w+)/)
  assert.ok(!host, `${file}: inject data or a callback instead of using ${host?.[1]}`)
}

async function list(dir = '') {
  const files = []
  for (const entry of await readdir(new URL(dir, root), { withFileTypes: true })) {
    const name = dir + entry.name
    if (entry.isDirectory()) files.push(...await list(name + '/'))
    else if (/\.m?js$/.test(name)) files.push(name)
  }
  return files
}

test('shared: every module depends only on other shared modules and portable APIs', async t => {
  const files = new Set(await list())
  assert.ok(files.has('game/dice.js'))
  for (const file of files) await check(file, await readFile(new URL(file, root), 'utf8'), files)
  t.diagnostic(`checked ${files.size} shared modules`)
})

test('shared: reject host dependencies without treating prose, keys or injected parameters as globals', async () => {
  const files = new Set(['game/tool.js', 'vars.js'])
  const inspect = code => check('game/tool.js', code, files)
  await inspect(`import { patchVars } from '../vars.js'
    // document.body and require('fs') are just examples.
    export const fields = { fetch: 'window.AgentTavernAndroid' }
    export function read(localStorage) { return localStorage.getItem('a') }`)
  for (const code of [
    "import 'node:fs'", "export * from 'fs/promises'", "import '../../app.js'",
    "import './missing.js'", "const read = () => require('fs')",
    "export const later = () => import('node:fs')", "export const later = name => import(name)",
    "export const later = id => import('./' + id + '.js')",
    "document.addEventListener('load', init)", "window.webkit.messageHandlers.quit.postMessage(true)",
    "export const bridge = () => AgentTavernAndroid", "globalThis.cicatavernNative?.quit()",
  ]) await assert.rejects(inspect(code), /only static|inject data|import.*not be bundled/, code)
})

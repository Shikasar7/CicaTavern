#!/usr/bin/env node
// 创作者工具包 (plans/35): the parts of creator-kit/ made from the app's code. The hand-written parts (README, AGENTS.md,
// RULES.md, tutorial/, templates/) are edited in creator-kit/ itself.
//
//   node scripts/creator-kit.mjs build [--out <folder>]
//       tools/cica-workshop.mjs   the check and pack command: scripts/creator-kit-cli.mjs and the app's checks
//                                 (server/workshop/checks.mjs) bundled by esbuild into one file for Node 18
//       spec/, api/, skills/      written by scripts/creator-kit-spec.mjs
//
// The bundle carries no store, no author key and no backend client: the app's store and language modules are
// replaced by small stand-ins (scripts/creator-kit-shims/), QuickJS is left out (used when installed beside the tool),
// and test/workshop-kit.test.mjs lists the bundle's modules.
//
// The tool is never kept in git (.gitignore: /creator-kit/tools/): it is built from the public tree, so what it
// carries is exactly the public code (after neutral.py). Shipping the kit goes: the release exports the public
// repository → in that public checkout, node scripts/creator-kit.mjs build → creator-kit/ is pushed to the kit's
// repository. spec/, api/ and skills/ are text and are kept in git here (their changes are worth reading). Built in
// this private checkout (server/subscription/ is here), the tool is for trying out only, and the build says so.
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { runAsCommand } from './run-as-command.mjs'

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
export const KIT_FORMAT = 1
// The tool's license: the app's own (package.json), as it is the app's code (the user's choice, 2026-12-07).
export const LICENSE_ID = 'AGPL-3.0-only'
const SOURCE_REPO = 'https://github.com/Shikasar7/CicaTavern'
// What must never be in the tool (plans/35 第六节「打包带出不该公开的代码」): the app's data, the author key, the backend.
export const FORBIDDEN = [/^server\/store\.mjs$/, /^server\/workshop\/author\.mjs$/, /^server\/workshop\/backend\.mjs$/, /^server\/workshop\/agents\.mjs$/, /^server\/workshop\/index\.mjs$/, /^server\/http\.mjs$/, /^server\/chats\.mjs$/, /^server\/i18n\.mjs$/, /^web\/i18n\//, /quickjs-emscripten/]
const SHIMS = {
  [path.join(ROOT, 'server', 'store.mjs')]: path.join(ROOT, 'scripts', 'creator-kit-shims', 'store.mjs'),
  [path.join(ROOT, 'server', 'i18n.mjs')]: path.join(ROOT, 'scripts', 'creator-kit-shims', 'i18n.mjs'),
  [path.join(ROOT, 'web', 'i18n', 'en.js')]: path.join(ROOT, 'scripts', 'creator-kit-shims', 'en.mjs'),
  [path.join(ROOT, 'server', 'chats.mjs')]: path.join(ROOT, 'scripts', 'creator-kit-shims', 'chats.mjs'),
}

/** Every file of a folder, by its path inside (forward slashes) → base64; hidden files left out. */
async function folderFiles(dir, base = dir, out = {}) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) await folderFiles(full, base, out)
    else out[path.relative(base, full).split(path.sep).join('/')] = (await readFile(full)).toString('base64')
  }
  return out
}

/**
 * The templates `new` copies: creator-kit/templates/<name>/ (written with the tutorials); until those are in this
 * checkout, the smallest ones the tests use (test/fixtures/kit-templates/).
 */
export async function templates(root = ROOT) {
  const kit = path.join(root, 'creator-kit', 'templates')
  const dir = existsSync(kit) && (await readdir(kit)).length ? kit : path.join(root, 'test', 'fixtures', 'kit-templates')
  const out = {}
  for (const entry of await readdir(dir, { withFileTypes: true })) if (entry.isDirectory()) out[entry.name] = await folderFiles(path.join(dir, entry.name))
  return { from: path.relative(root, dir).split(path.sep).join('/'), templates: out }
}

async function appVersion() {
  return JSON.parse(await readFile(path.join(ROOT, 'package.json'), 'utf8')).version
}

/** The single-file tool. → { file, inputs (the bundle's modules, relative), bytes } */
async function renderTool() {
  const { build } = await import('esbuild')
  const { schemas } = await import(pathToFileURL(path.join(ROOT, 'scripts', 'creator-kit-spec.mjs')).href)
  const made = await templates()
  const embedded = `export const APP_VERSION = ${JSON.stringify(await appVersion())}
export const KIT_FORMAT = ${KIT_FORMAT}
export const SCHEMAS = ${JSON.stringify(schemas())}
export const TEMPLATES = ${JSON.stringify(made.templates)}
`
  const kitPlugin = {
    name: 'creator-kit',
    setup(build) {
      build.onResolve({ filter: /^kit:embedded$/ }, () => ({ path: 'kit:embedded', namespace: 'kit' }))
      build.onLoad({ filter: /.*/, namespace: 'kit' }, () => ({ contents: embedded, loader: 'js', resolveDir: ROOT }))
      build.onResolve({ filter: /^quickjs-emscripten$/ }, () => ({ path: path.join(ROOT, 'scripts', 'creator-kit-shims', 'quickjs.mjs') }))
      // The app's store and language modules → the stand-ins, wherever they are imported from.
      build.onResolve({ filter: /(^|\/)(store\.mjs|i18n\.mjs|chats\.mjs|en\.js)$/ }, args => {
        const full = path.resolve(args.resolveDir, args.path)
        return SHIMS[full] ? { path: SHIMS[full] } : undefined
      })
    },
  }
  const result = await build({
    absWorkingDir: ROOT,
    write: false,
    entryPoints: [path.join(ROOT, 'scripts', 'creator-kit-cli.mjs')],
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node18',
    outfile: 'cica-workshop.mjs',
    metafile: true,
    legalComments: 'none',
    logLevel: 'silent',
    plugins: [kitPlugin],
    banner: { js: `#!/usr/bin/env node\n// SPDX-License-Identifier: ${LICENSE_ID}\n// CicaTavern 创作者工具包的检查和打包命令（${await appVersion()}）。由 scripts/creator-kit.mjs build 从应用代码生成，不要手改。\n// 授权：AGPL-3.0-only（全文在同一文件夹的 LICENSE）。源代码：${SOURCE_REPO} 的 scripts/creator-kit-cli.mjs、scripts/creator-kit.mjs 和 server/。\n// 用法：node cica-workshop.mjs check <文件或文件夹> [--json]；node cica-workshop.mjs 看全部命令。\nimport { createRequire as __kitRequire } from 'node:module'\nconst require = __kitRequire(import.meta.url)` },
  })
  const inputs = Object.keys(result.metafile.inputs).map(name => name.replace(/\\/g, '/'))
  const bad = inputs.filter(name => FORBIDDEN.some(re => re.test(name)))
  if (bad.length) throw new Error(`the tool would carry what it must not: ${bad.join(', ')}`)
  return { text: result.outputFiles[0].text, inputs, templatesFrom: made.from }
}

export async function buildTool({ out = path.join(ROOT, 'creator-kit', 'tools', 'cica-workshop.mjs') } = {}) {
  const { text, inputs, templatesFrom } = await renderTool()
  await mkdir(path.dirname(out), { recursive: true })
  await writeFile(out, text)
  await writeFile(path.join(path.dirname(out), 'LICENSE'), await readFile(path.join(ROOT, 'LICENSE')))
  return { file: out, inputs, bytes: Buffer.byteLength(text), templatesFrom }
}

// Rebuild in memory. A version string alone misses changed checks, templates
// and permission rules between releases. Never execute a stale CLI to verify it.
export async function staleKitFiles(root = path.join(ROOT, 'creator-kit')) {
  const { specFiles } = await import('./creator-kit-spec.mjs')
  const expected = {
    ...await specFiles(),
    'tools/LICENSE': await readFile(path.join(ROOT, 'LICENSE'), 'utf8'),
    'tools/cica-workshop.mjs': (await renderTool()).text,
  }
  const stale = []
  for (const [name, text] of Object.entries(expected)) {
    const actual = await readFile(path.join(root, name), 'utf8').catch(error => {
      if (error.code === 'ENOENT') return null
      throw error
    })
    if (actual?.replace(/\r\n/g, '\n') !== text.replace(/\r\n/g, '\n')) stale.push(name)
  }
  return stale
}

/** Whether this is the private checkout (the subscription backend is here; the public tree has none of it). */
export const privateCheckout = (root = ROOT) => existsSync(path.join(root, 'server', 'subscription'))

export async function main(args) {
  const [command] = args
  const outAt = args.indexOf('--out')
  if (outAt >= 0 && !args[outAt + 1]) throw new Error('--out needs a folder')
  const root = outAt >= 0 ? path.resolve(args[outAt + 1]) : path.join(ROOT, 'creator-kit')
  if (command === 'build') {
    if (privateCheckout()) console.warn('注意：这是私有检出。这里打出的 tools/cica-workshop.mjs 只给自己试用，不进 git；发给创作者的工具包要在公开导出的检出里重新 build。')
    const tool = await buildTool({ out: path.join(root, 'tools', 'cica-workshop.mjs') })
    console.log(`tools/cica-workshop.mjs: ${Math.round(tool.bytes / 1024)} KB, ${tool.inputs.length} modules; templates from ${tool.templatesFrom}`)
    const { writeSpec } = await import(pathToFileURL(path.join(ROOT, 'scripts', 'creator-kit-spec.mjs')).href)
    const written = await writeSpec(root)
    console.log(`spec, api, skills: ${written.length} files`)
    return 0
  }
  if (command === 'verify') {
    const stale = await staleKitFiles(root)
    if (stale.length) {
      console.error('生成物缺失或过期，请用同一份源码重新 build：\n' + stale.join('\n'))
      return 1
    }
    console.log('创作者工具包生成物与当前源码一致')
    return 0
  }
  console.log('node scripts/creator-kit.mjs build | verify [--out <folder>]')
  return command ? 2 : 0
}

if (runAsCommand(import.meta.url)) process.exitCode = await main(process.argv.slice(2))

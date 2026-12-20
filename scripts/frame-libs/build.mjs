// npm ci --ignore-scripts --prefix scripts/frame-libs && node scripts/frame-libs/build.mjs
import { build } from 'esbuild'
import { readFile, mkdir, writeFile, rename } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const dir = fileURLToPath(new URL('.', import.meta.url))
const out = path.resolve(dir, '../../web/frame-libs')
const read = file => readFile(path.join(dir, file), 'utf8')
const deps = JSON.parse(await read('package.json')).dependencies
await mkdir(out, { recursive: true })
async function emit(file, text) {
  const dest = path.join(out, file)
  await writeFile(dest + '.tmp', text)
  await rename(dest + '.tmp', dest)
}
let notices = ''
for (const [name, version] of Object.entries(deps)) {
  const root = 'node_modules/' + name + '/'
  if (JSON.parse(await read(root + 'package.json')).version !== version) throw Error('Run npm ci: ' + name)
  const license = await read(root + (name === 'jquery' ? 'LICENSE.txt' : 'LICENSE'))
  notices += name + ' ' + version + '\n' + license + '\n\n'
  const dist = { jquery: 'dist/jquery.min.js', lodash: 'lodash.min.js', vue: 'dist/vue.global.prod.js', 'vue-router': 'dist/vue-router.global.prod.js' }[name]
  if (dist) {
    await emit(path.basename(dist), await read(root + dist))
  } else {
    const result = await build({ absWorkingDir: dir, stdin: { contents: 'export * from "' + name + '"', resolveDir: dir }, bundle: true, platform: 'browser', format: 'iife', globalName: name === 'zod' ? 'z' : 'YAML', minify: true, write: false })
    // Zod 4.3.6 embeds indented blank lines in its object parser templates.
    // Preserve those spaces at runtime without trailing whitespace in the bundle.
    const text = result.outputFiles[0].text
    await emit(name + '.js', name === 'zod' ? text.replace(/^ +$/gm, spaces => '\\x20'.repeat(spaces.length)) : text)
  }
}
await emit('NOTICES.txt', notices.trimEnd() + '\n')

// Extensions for the tests, from the creator kit's own examples: a folder packed as the kit's `pack` does it.
import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { zipEntries } from '../server/update/zip.mjs'

const KIT = fileURLToPath(new URL('../creator-kit/', import.meta.url))
export const SAMPLES = { bubbles: 'templates/extension-bubbles', tidy: 'templates/extension-tidy-send', dice: 'templates/extension-dice' }
export const BROKEN = { throws: 'examples/extension-broken/throws', loop: 'examples/extension-broken/loop', empties: 'examples/extension-broken/empties' }

/** A .cicaext of one of them as base64; `more` over its manifest, `files` over its files ({ name: text }). */
export async function packOf(folder, more = {}, files = {}) {
  const dir = path.join(KIT, folder)
  const all = new Map()
  for (const name of await readdir(dir)) if (!/\.md$/.test(name)) all.set(name, await readFile(path.join(dir, name)))
  for (const [name, text] of Object.entries(files)) all.set(name, Buffer.from(text))
  all.set('manifest.json', Buffer.from(JSON.stringify({ ...JSON.parse(all.get('manifest.json')), ...more })))
  return zipEntries([...all].map(([name, data]) => ({ name, data }))).toString('base64')
}
/** One made here: { 'index.js': … } with a manifest of its own. */
export const packMade = (id, code, more = {}) => zipEntries([
  ['manifest.json', JSON.stringify({ format: 'cicatavern-extension', version: 1, id, name: id, release: '1.0.0', main: 'index.js', app: { min: '4.0', tested: '4.0' }, ...more })], ['index.js', code],
].map(([name, text]) => ({ name, data: Buffer.from(text) }))).toString('base64')

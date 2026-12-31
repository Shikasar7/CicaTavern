// @ts-check
import { createHash } from 'node:crypto'
import path from 'node:path'
import { lstat, readdir, readFile } from 'node:fs/promises'

const groups = ['images', 'sprites', 'scenes', 'cgs', 'skills', 'foes']
const valid = name => /^[\w-]{1,100}\.(png|webp|jpg|mp4)$/.test(name)
const stamp = s => [s.ino, s.size, s.mtimeNs, s.ctimeNs].join(':')
const info = file => lstat(file, { bigint: true }).catch(error => {
  if (error.code !== 'ENOENT') throw error
  return null
})

// Never take paths from a remote manifest. Only the card's native media trees
// participate, including files renamed by the original ZIP importer.
export async function localMedia(root, card, pack, previous, signal) {
  if (!card.assetBindings || !card.assetPack?.manifestUrl) return null
  const dir = path.join(root, 'cards', card.id)
  if (!(await info(dir))?.isDirectory()) return null
  const paths = ['cover.jpg']
  for (const group of groups) {
    const folder = path.join(dir, group)
    if (!(await info(folder))?.isDirectory()) continue
    for (const entry of await readdir(folder, {withFileTypes:true})) {
      if (entry.isFile() && valid(entry.name)) paths.push(group+'/'+entry.name)
    }
  }
  const matches = {}, sources = {}, originals = {}
  const wanted = new Set(pack.files.map(f => f.sha256))
  const verified = new Set()
  for (const rel of paths) {
    signal?.throwIfAborted()
    const file = path.join(dir,rel)
    const meta = await info(file)
    if (!meta?.isFile() || meta.size > 64n*1024n*1024n) continue
    const key = stamp(meta)
    const old = previous?.matches?.[rel]
    // New files written after the initial migration are player choices, even
    // if the player picked a byte-identical copy of an existing illustration.
    if (previous && old?.stamp !== key) continue
    let digest = old?.stamp === key ? old.digest : null
    if (!digest) {
      const data = await readFile(file).catch(error => {
        if (error.code !== 'ENOENT') throw error
      })
      if (!data) continue
      digest = createHash('sha256').update(data).digest('hex')
    }
    matches[rel] = { digest, stamp:key }
    verified.add(digest)
    if (wanted.has(digest)) sources[digest] ??= rel
  }
  if (!verified.size) return { matches, sources, originals }
  for (const f of pack.files) {
    if (!f.name.includes('/') && f.name !== 'cover.jpg') continue
    const baseline = card.assetBindings.originals?.[f.name]
    const hashes = [f.sha256, ...[baseline].flat(), ...(previous?.originals?.[f.name] ?? [])]
    originals[f.name] = [...new Set(hashes.filter(h => verified.has(h)))]
  }
  return { matches, sources, originals, coverArt:card.coverArt }
}

export async function localPath(root, id, migration, digest) {
  const rel = migration?.sources?.[digest]
  if (!rel) return null
  const parts = rel.split('/')
  if (rel !== 'cover.jpg' && (parts.length !== 2 || !groups.includes(parts[0]) || !valid(parts[1]))) return null
  const file = path.join(root, 'cards', id, rel)
  const meta = await info(file)
  return meta?.isFile() && stamp(meta) === migration.matches[rel]?.stamp ? file : null
}

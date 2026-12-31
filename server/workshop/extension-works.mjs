// @ts-check
// What the player may publish as 扩展 (plans/90 第 3.3 节): one installed here from a file of their own, as it is installed,
// or a .cicaext picked in the 发布 window, which need not be installed at all. A picked one is kept in
// workshop/extension-works/<manifest id>.cicaext, so its next version starts from the same record: the manifest's id is
// what a published extension is known by here, installed or not.
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { ID, readPackage } from '../extension-format.mjs'
import { httpError } from '../store.mjs'
import { msg } from '../i18n.mjs'
import { compareVersions } from '../update/release.mjs'
import { crcOf, zipParts } from '../update/zip.mjs'
import { sameAccess } from '../../web/shared/extension-access.js'
import { withListing } from './extension-checks.mjs'
import { maxFileOf } from './format.mjs'

const zipOf = (files, when) => Buffer.concat(zipParts(files.map(({ name, data }) => ({ name, data, when, crc: crcOf(data) }))).parts)

/** @param extensions - extensions.mjs's, or null where there are none: then nothing can be published as one either. */
export function createExtensionWorks({ root, extensions }) {
  const dir = path.join(root, 'workshop', 'extension-works')
  const fileOf = id => path.join(dir, `${id}.cicaext`)
  const picked = async id => (ID.test(String(id)) ? readFile(fileOf(id)).catch(() => null) : null)
  const installed = async id => (await extensions?.records() ?? []).find(record => record.id === id) ?? null

  /** The one of them to publish: the newer by its release; picked, when they are the same. → { bytes, when } or { files, when } */
  async function newest(id) {
    const bytes = await picked(id)
    const record = await installed(id)
    if (bytes) {
      const pack = await readPackage(bytes)
      if (!record || compareVersions(record.release, pack.manifest.release) <= 0) return { ...pack, bytes }
    }
    if (!record) throw httpError(404, msg`没有这个扩展，可能已经删掉了`)
    return { bytes: null, manifest: record, files: await extensions.filesOf(id) }
  }

  return {
    /** Those there are: [{ id, name, release, installed }], none that came from the workshop. */
    async list() {
      if (!extensions) return []
      const records = await extensions.records()
      const out = records.filter(record => !record.workshop).map(({ id, name, release }) => ({ id, name, release, installed: true }))
      for (const name of await readdir(dir).catch(() => [])) {
        const id = name.replace(/\.cicaext$/, '')
        if (out.some(one => one.id === id)) continue
        const pack = await picked(id).then(bytes => bytes && readPackage(bytes)).catch(() => null)
        if (pack) out.push({ id, name: pack.manifest.name, release: pack.manifest.release, installed: false })
      }
      return out
    },
    /** A .cicaext picked, kept to be published. `id`: the work it is a new version of, whose id it must have. → { localId, label } */
    async pick(bytes, id = null) {
      if (!extensions) throw httpError(400, msg`这个版本的应用不能装扩展`)
      const max = maxFileOf('x.cicaext', true)
      if (bytes.length > max) throw httpError(413, msg`文件太大（${Math.round(bytes.length / 1048576)} MB）`)
      const { manifest } = await readPackage(bytes)
      if (id && manifest.id !== id) throw httpError(400, msg`这个文件的编号是「${manifest.id}」，发布过的是「${id}」：更新时编号不能变`)
      await mkdir(dir, { recursive: true })
      await writeFile(fileOf(manifest.id), bytes)
      return { localId: manifest.id, label: manifest.name }
    },
    /** The one installed is what to publish, whatever was picked before. → { localId, label } */
    async useInstalled(id) {
      const record = await installed(id)
      if (!record) throw httpError(404, msg`没有这个扩展，可能已经删掉了`)
      await rm(fileOf(id), { force: true })
      return { localId: id, label: record.name }
    },
    exists: async id => Boolean(await installed(id) || await picked(id)),
    async label(id) {
      const bytes = (await installed(id)) ? null : await picked(id)
      const name = bytes ? (await readPackage(bytes)).manifest.name : (await installed(id))?.name
      if (!name) throw httpError(404, msg`没有这个扩展，可能已经删掉了`)
      return name
    },
    release: async id => (await newest(id)).manifest.release,
    /**
     * The file to hand in → { name, data, release }. `listing`: { access, hosts } as the 发布 window has them: another than the
     * file's own are written into its manifest.json, so that what the review reads and what players install say the same.
     */
    async fileOf(id, listing = null) {
      const { bytes, manifest, files } = await newest(id)
      const same = !listing || sameAccess(manifest, listing)
      if (bytes && same) return { name: 'extension.cicaext', data: bytes, release: manifest.release }
      return { name: 'extension.cicaext', data: zipOf(same ? files : withListing(files, listing), new Date()), release: manifest.release }
    },
  }
}

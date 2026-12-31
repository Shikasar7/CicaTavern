// @ts-check
// 选文件更新 (plans/44 第二节 6): a file put over the thing here a work was published from, what it was kept, so its next
// 发布 is one page away; or, when that thing is not on this device, put in and joined to the work's record. And the one
// way a thing here is replaced by a file with its old self kept, for this and for 采纳 (proposals.mjs).
import { mkdir, readdir, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { httpError } from '../store.mjs'
import { msg } from '../i18n.mjs'
import { fileKind, versionIn } from '../../web/shared/file-kind.js'

const ITEM_ID = /^[a-z0-9][a-z0-9-]{1,31}\.[a-z0-9-]{1,48}$/
// How many earlier selves of a work are kept here (a card with its pictures is large).
const KEPT = 3

/** What a kind is called in a refusal. */
const named = kind => ({
  card: msg`角色卡`, preset: msg`预设`, style: msg`文风`, worldbook: msg`世界书`, regex: msg`正则集`, palette: msg`界面配色`, theme: msg`主题`, look: msg`状态栏外观`, genre: msg`题材包`, plugin: msg`插件`, mod: msg`mod`, extension: msg`扩展`,
  bundle: msg`整合包`, 'author-key': msg`作者钥匙`, providers: msg`供应商文件`, backup: msg`备份`, scripts: msg`酒馆助手脚本`, story: msg`剧情存档`, submission: msg`投稿文件`, plot: msg`剧本`,
}[kind] ?? null)

/**
 * A thing here replaced by a file, its old self written beside first. A kind that comes in as a new thing (a palette, a
 * look, a genre pack: local.mjs) keeps its published record: it is moved onto the new one.
 * @param backupOf - (type, localId, file) → { name, data } (`file`: what goes over it); put - (type, file, replace) → { localId, label, … }.
 * @param keep - how many backups stay in `dir` (0: all).
 * → what `put` says, with `backup` (its path).
 */
export async function replaceLocal({ type, record, file, dir, stamp, keep = 0, backupOf, put, publisher }) {
  const before = await backupOf(type, record.localId, file)
  await mkdir(dir, { recursive: true })
  const backup = path.join(dir, `${stamp}${path.extname(before.name)}`)
  await writeFile(backup, before.data)
  const done = await put(type, file, record.localId)
  if (done.localId !== record.localId) await publisher.relink({ type, localId: done.localId, itemId: record.itemId, move: true })
  if (keep) for (const old of (await readdir(dir).catch(() => [])).sort().slice(0, -keep)) await rm(path.join(dir, old), { force: true })
  return { ...done, backup }
}

/**
 * @param put - (type, { filename, data (base64) } | { pack }, replace) → { localId, label, … } (http.mjs putFile).
 * @param look - (type, file, replace) → what is asked about first: { name, more? } (nothing put in).
 */
export function createFileUpdates({ root, publisher, existsOf, labelOf, backupOf, put, look, now = () => Date.now() }) {
  /** What kind of work a file is: a card's picture or pack by its ending, the rest by what is in it. */
  function kindOf(file, want) {
    if (file.pack) return 'card'
    const name = String(file.filename ?? '')
    if (/\.png$/i.test(name)) return 'card'
    if (/\.cicaext$/i.test(name)) return 'extension'
    const text = Buffer.from(String(file.data ?? ''), 'base64').toString('utf8').replace(/^\uFEFF/, '')
    let json
    try {
      json = JSON.parse(text)
    } catch {
      // A 文风 may be plain text.
      return want === 'style' && /\.(txt|md)$/i.test(name) && text.trim() ? 'style' : 'unknown'
    }
    return fileKind(typeof json?.kind === 'string' && json.raw && typeof json.raw === 'object' ? json.raw : json)
  }

  /**
   * `check`: what would be done ({ type, name, here: { label } | null, more? }), nothing changed. Else done: → { type,
   * localId, label, version } for the 发布 page to open with (`version`: the one its name or the file's says, or ''; a
   * plugin's is kept with the plugin, its `release` first: publish.mjs prepare).
   */
  return async function fromFile({ itemId, file, check = false }) {
    if (!ITEM_ID.test(itemId)) throw httpError(400, msg`作品编号不对`)
    const record = await publisher.recordFor(itemId)
    if (!record) throw httpError(404, msg`这台设备上没有「${itemId}」的发布记录`)
    const { type } = record
    if (type === 'mod') throw httpError(400, msg`mod 是从卡上的改动做出来的，不能选文件更新：改好那张卡，再发布新版本`)
    const filename = String(file.filename ?? '').slice(0, 160)
    const kind = kindOf(file, type)
    if (kind !== type) throw httpError(400, named(kind) ? msg`「${filename}」是${named(kind)}，「${record.name}」是${named(type)}：没有动` : msg`「${filename}」不是${named(type)}的文件：「${record.name}」没有动`)
    const here = record.localId && (await existsOf(type, record.localId)) ? { id: record.localId, label: await labelOf(type, record.localId) } : null
    const seen = await look(type, file, here?.id ?? null)
    if (check) return { type, here: here ? { label: here.label } : null, ...seen }
    const stamp = new Date(now()).toISOString().replace(/[:.]/g, '-')
    const done = here
      ? await replaceLocal({ type, record, file, stamp, keep: KEPT, dir: path.join(root, 'workshop', 'update-backups', itemId), backupOf, put, publisher })
      : await put(type, file, null)
    if (!here) await publisher.relink({ type, localId: done.localId, itemId })
    return { type, localId: done.localId, label: done.label, ...(seen.problems ? { problems: seen.problems } : {}), version: ['plugin', 'extension'].includes(type) ? '' : versionIn(seen.name) || versionIn(filename) }
  }
}

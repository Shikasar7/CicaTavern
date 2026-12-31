#!/usr/bin/env node
// 工坊: makes a signed source from a folder of cards and content packs (plans/19). For the app's tests and a
// local test instance now; the start of the official publishing script and of the tool for people who
// run a source of their own later. It never prints a private key.
//
//   node scripts/workshop-source.mjs keys <folder>
//       a new Ed25519 pair: <folder>/workshop-public.txt (what the app holds) and
//       <folder>/workshop-private.pem (stays with you; keep it out of any repository)
//   node scripts/workshop-source.mjs build <input> <output> --key <private.pem> --id <official | adult | yours> [--serial N] [--days 14] [--ratings 18] [--hashed-names]
//       --id: the source's id; a 文件包 or mod may weigh 500 MB in the official and adult ones, 100 MB in any other
//       <input>: the items' files (*.png cards, *.cicapack cards with pictures, *.json packs, *.cicamod mods, *.cicaext extensions), an items.json describing them
//       ({ "<file name>": { id, type, name, version, rating, summary, tags, … } }: plans/19 第五节),
//       optionally authors.json (作者表: { "<handle>": { name, publicKey, privateKey? } }), revoked.json (下架表), thumbs/ (pictures named in items.json) and older/ (files of
//       versions kept for rolling back, listed under an item's "older": [{ version, file }]).
//       <output>: source.json, source.json.sig, shards/, revoked.json, files/<tag>/, thumbs/ — upload as it is.
//       --hashed-names: the shards, 下架表, 作者表 and pictures are named by what they hold (cards-0001-<12 hex>.json),
//       so a name never holds two contents and a CDN may keep them for good (the 成人源: scripts/workshop-adult-publish.mjs).
import { createPublicKey } from 'node:crypto'
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { parseCardFile } from '../server/cards.mjs'
import { estimateTokens } from '../server/context.mjs'
import { cleanPluginFile, abilityPlan, newestVersion, pluginCapacity, needsPluginMemory } from '../server/plugins.mjs'
import { scanCard, scanPromptCode } from '../server/workshop/scan.mjs'
import { cardFileOfPack, packCodeRaw } from '../server/workshop/publish.mjs'
import { modAsCard, modOfZip, modSummary } from '../server/workshop/mods.mjs'
import { authorSigned, defaultZone, FORMAT, FORMAT_VERSION, isOfficial, keyPrint, maxFileOf, newKeyPair, scriptSigns, sha256, signHeader, VALID_DAYS, zoneMatchesRating } from '../server/workshop/format.mjs'
import { cleanThemeFile } from '../server/themes.mjs'
import { readPackageSync, whole } from '../server/extension-format.mjs'
import { EXTENSION_SINCE } from '../server/workshop/extension-checks.mjs'
import { scanExtension } from '../server/workshop/extension-scan.mjs'
import { themeSwatch } from '../web/shared/theme-pack.js'
import { msg } from '../server/i18n.mjs'
import { runAsCommand } from './run-as-command.mjs'

const SHARD_SIZE = 400

/** What a card's file holds, counted by the tool (第五节: never taken from what the author says). */
function surveyCard(bytes, name, pack = null) {
  // A 文件包's code is its card's and its 正则集' (publish.mjs packCodeRaw), read as the app's install reads it.
  const raw = pack ? packCodeRaw(pack) : parseCardFile(name, bytes).raw
  const data = raw.data ?? raw
  const book = Array.isArray(data.character_book?.entries) ? data.character_book.entries : []
  const greetings = [data.first_mes, ...(data.alternate_greetings ?? [])].filter(text => typeof text === 'string' && text)
  const regex = Array.isArray(data.extensions?.regex_scripts) ? data.extensions.regex_scripts.length : 0
  const constant = book.filter(entry => entry.constant && entry.enabled !== false).reduce((sum, entry) => sum + estimateTokens(entry.content), 0)
  const always = ['description', 'personality', 'scenario', 'system_prompt'].reduce((sum, key) => sum + estimateTokens(data[key]), 0)
  const total = always + book.reduce((sum, entry) => sum + estimateTokens(entry.content), 0) + estimateTokens(greetings[0])
  const signs = scriptSigns('card', raw)
  const scanned = scanCard(raw)
  const features = {}
  if (book.some(entry => /\[initvar\]|@@initial_variables/i.test(`${entry.comment ?? ''} ${entry.content ?? ''}`))) features.mvu = 'required'
  if (signs.helper) features.scripts = 'required'
  if (signs.html) features.frames = 'required'
  if (book.some(entry => /<%[\s\S]*%>/.test(entry.content ?? ''))) features.template = 'required'
  const own = data.extensions?.cicatavern ?? {}
  if (own.status_bar) features.statusBar = 'optional'
  if (own.cover) features.cover = 'optional'
  if (own.game) features.game = 'optional'
  return {
    contains: { entries: book.length, greetings: greetings.length, regex },
    tokens: { constant: constant + always, total },
    features,
    // What its code can do, read from the code (scan.mjs); whether a person read it is the reviewer's to say (meta.scripts.read).
    scripts: scanned ? { ...scanned, why: {}, read: false } : null,
    // Text that may lead the model to write a page with a script (专门复核 W3).
    promptCode: scanPromptCode('card', raw),
  }
}

function surveyPack(type, bytes) {
  const json = JSON.parse(bytes.toString('utf8').replace(/^﻿/, ''))
  const signs = scriptSigns(type, json)
  const contains = {}
  if (type === 'worldbook') contains.entries = Object.keys(json.entries ?? {}).length
  if (type === 'regex') contains.regex = Array.isArray(json) ? json.length : 1
  if (type === 'preset') contains.prompts = Array.isArray(json.prompts) ? json.prompts.length : 0
  // A 配色: a few colours to show in the list, and whether it brings a picture.
  if (type === 'palette' && json.backdrop) contains.pictures = 1
  if (type === 'theme' && Object.keys(json.pictures ?? {}).length) contains.pictures = Object.keys(json.pictures).length
  if (type === 'look') contains.pictures = Object.keys(json.pictures ?? {}).length
  const swatch = type === 'palette' ? Object.fromEntries(['light', 'dark'].map(mode => [mode, Object.fromEntries(['bg', 'surface', 'ink', 'muted', 'accent', 'lamp'].map(key => [key, json[mode]?.[key]]))])) : null
  const text = type === 'worldbook' ? Object.values(json.entries ?? {}).map(entry => entry.content ?? '').join('\n') : type === 'style' ? json.content ?? json.text ?? '' : ''
  return {
    contains,
    ...(swatch ? { swatch } : {}),
    // A 主题: which parts it dresses and a few of its colours.
    ...(type === 'theme' ? { theme: themeSwatch(cleanThemeFile(json)) } : {}),
    tokens: { constant: 0, total: estimateTokens(text) },
    features: {},
    scripts: signs.helper + signs.html ? { count: signs.helper + signs.html, server: 0, page: signs.helper + signs.html, uses: [], hosts: [], remote: false, sha256: '', read: false } : null,
    promptCode: ['preset', 'worldbook', 'style'].includes(type) ? scanPromptCode(type, json) : null,
  }
}

export function readPluginFile(bytes) {
  let json
  try {
    json = JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/, ''))
  } catch {
    throw new Error('插件文件不是有效的 JSON')
  }
  const plugin = cleanPluginFile(json)
  if (!plugin) throw new Error('不是有效的插件文件')
  return plugin
}

export function surveyPlugin(bytes) {
  const plugin = readPluginFile(bytes)
  const { scripts: scanned, needsApp } = abilityPlan(plugin)
  return {
    contains: {},
    tokens: { constant: 0, total: 0 },
    features: {
      ...(pluginCapacity(plugin).extended ? { pluginCapacityV2: 'required' } : {}),
      ...(needsPluginMemory(plugin) ? { pluginMemoryV1: 'required' } : {}),
      ...(plugin.pages.overlay ? { pluginOverlayV1: 'required' } : {}),
    },
    scripts: scanned ? { ...scanned, why: {}, read: false } : null,
    // The oldest app it works in: its file's requires.app and what its abilities need (plans/55 第二节).
    app: needsApp.app,
  }
}

/** What an extension's manifest says it is, uses and connects to (plans/90): never what the 投稿 says of it. */
export function surveyExtension(bytes) {
  const { manifest, files, print } = readPackageSync(bytes)
  const scan = scanExtension({ manifest, files })
  return {
    contains: {},
    tokens: { constant: 0, total: 0 },
    features: {},
    manifest,
    // How much of its own code there is to read; whether a person has is the reviewer's to say (meta.scripts.read).
    scripts: { count: Math.max(1, scan.files), server: 0, page: Math.max(1, scan.files), uses: [], hosts: [], remote: scan.remote.length > 0, sha256: sha256(Buffer.from(print)), why: {}, read: false },
    extension: { extension: { id: manifest.id, tested: manifest.app.tested, source: manifest.source }, access: manifest.access ?? {}, hosts: manifest.hosts },
    app: newestVersion([whole(manifest.app.min), EXTENSION_SINCE]),
  }
}

/** What a mod (.cicamod) changes and what its code can do, read from its mod.json (第八节 3). */
function surveyMod(bytes) {
  const mod = modOfZip(bytes)
  const scanned = scanCard(modAsCard(mod))
  const features = {}
  if (mod.scripts.add.length) features.scripts = 'required'
  if (scanned && scanned.page) features.frames = 'required'
  if (mod.statusBar) features.statusBar = 'optional'
  return {
    mod,
    contains: { entries: mod.entries.add.length + mod.entries.replace.length, greetings: mod.openings.add.length, regex: mod.regex.add.length },
    tokens: { constant: 0, total: mod.entries.add.reduce((sum, entry) => sum + estimateTokens(entry.content), 0) },
    features,
    scripts: scanned ? { ...scanned, why: {}, read: false } : null,
  }
}

/**
 * Items (each { meta, bytes, thumb?: { name, bytes }, previews?: [{ name, bytes }], older?: [{ version, bytes, name }] }) → the files of a
 * signed source, as a Map of relative path → bytes. Pure: the CLI below and the tests write it out.
 * @param tag - the month folder the files go under (第四节: release tags like p-2026-12).
 * @param hashedNames - name the shards, 下架表, 作者表 and pictures by a part of their SHA-256 (`shards/cards-0001-
 *   <12 hex>.json`): a new build never reuses a name for other bytes, so they may be cached for good and a client still
 *   holding the last header finds the files it names (the 成人源 behind a CDN). The header names them, so the app reads
 *   either.
 * @param authors - { [handle]: { name, publicKey, privateKeyPem?, formerKeys? } }: written as authors.json; each item
 *   names its author's key, and is signed by the author when their private key is given (tests; later the author's
 *   signature comes with the submission).
 */
export function buildSource({ items, revoked = [], privateKeyPem, serial = 1, id = 'official', name = 'CicaTavern 工坊', about = '', ratings = ['all', '15'], now = new Date(), days = VALID_DAYS, minApp = '', featured = [], notices = [], tag = `p-${now.toISOString().slice(0, 7)}`, override = {}, authors = null, hashedNames = false }) {
  const out = new Map()
  // `thumbs/a.png` → `thumbs/a-<12 hex>.png` when hashedNames.
  const named = (file, bytes) => (hashedNames ? byContent(file, bytes) : file)
  const byContent = (file, bytes) => {
    const dot = file.lastIndexOf('.')
    const at = dot > file.lastIndexOf('/') ? dot : file.length
    return `${file.slice(0, at)}-${sha256(bytes).slice(0, 12)}${file.slice(at)}`
  }
  const listed = []
  const extensionIds = new Map()
  for (const { meta, bytes, thumb, older = [], previews = [] } of items) {
    const zone = meta.zone === undefined ? defaultZone(meta.rating) : meta.zone
    if (!zoneMatchesRating(zone, meta.rating)) throw new Error(msg`条目 ${meta.id} 的分区与分级不匹配`)
    const type = meta.type ?? (/\.png$/i.test(meta.fileName) ? 'card' : 'worldbook')
    const fileName = meta.fileName ?? `${meta.id}-${meta.version}.${type === 'card' ? 'png' : type === 'mod' ? 'cicamod' : type === 'extension' ? 'cicaext' : 'json'}`
    // No more than the app takes from a source like this one (500 MB for a 文件包 or mod from an official source).
    for (const one of [{ name: fileName, bytes }, ...older.map(old => ({ name: old.name, bytes: old.bytes }))]) {
      if (one.bytes.length > maxFileOf(one.name, isOfficial(id))) throw new Error(`${one.name} 太大了（${Math.round(one.bytes.length / 1048576)} MB），应用不会从这个源下载它`)
    }
    // A 文件包's card is the card inside it.
    const cardFile = type === 'card' && /.cicapack$/i.test(meta.fileName ?? '') ? cardFileOfPack(bytes) : null
    const survey = type === 'card' ? surveyCard(cardFile?.data ?? bytes, cardFile?.name ?? meta.fileName, cardFile ? bytes : null)
      : type === 'mod' ? surveyMod(bytes)
      : type === 'plugin' ? surveyPlugin(bytes)
      : type === 'extension' ? surveyExtension(bytes)
      : surveyPack(type, bytes)
    if (type === 'extension') {
      // One manifest id, one item: two would take each other's place on a player's device.
      const { id: extensionId, release } = survey.manifest
      if (extensionIds.has(extensionId)) throw new Error(`扩展编号「${extensionId}」同时属于 ${extensionIds.get(extensionId)} 和 ${meta.id}：一个编号只能属于一个条目`)
      extensionIds.set(extensionId, meta.id)
      if (release !== meta.version) throw new Error(`${meta.id} 的版本是 ${meta.version}，文件里 manifest.json 的 release 是 ${release}：两个要一样`)
    }
    out.set(`files/${tag}/${fileName}`, bytes)
    const file = { tag, name: fileName, size: bytes.length, sha256: sha256(bytes) }
    const thumbPath = thumb ? named(`thumbs/${thumb.name}`, thumb.bytes) : ''
    if (thumb) out.set(thumbPath, thumb.bytes)
    // Always by content: the app keeps a picture by its path, and the next version's `<id>-1.webp` is another picture.
    const previewPaths = previews.map(preview => byContent(`previews/${preview.name}`, preview.bytes))
    previews.forEach((preview, i) => out.set(previewPaths[i], preview.bytes))
    const olderFiles = older.map(one => {
      out.set(`files/${one.tag ?? tag}/${one.name}`, one.bytes)
      return { version: one.version, changes: one.changes ?? '', file: { tag: one.tag ?? tag, name: one.name, size: one.bytes.length, sha256: sha256(one.bytes) } }
    })
    const { fileName: _drop, older: _older, ...rest } = meta
    const author = authors?.[meta.id.split('.')[0]]
    const signedBy = author ? { author: { key: keyPrint(author.publicKey), name: author.name } } : {}
    listed.push({
      author: { key: '', name: meta.id.split('.')[0] },
      tags: [],
      language: 'zh',
      createdAt: now.toISOString(),
      // When this version was passed (decide writes it), not when the listing was signed: signed again, every item had
      // the same time and 最近更新 sorted nothing (the 5th listing, 2026-12-08). An items.json from before: its createdAt.
      updatedAt: meta.updatedAt ?? meta.createdAt ?? now.toISOString(),
      serial: 1,
      ...rest,
      type,
      zone,
      thumb: thumbPath,
      previews: previewPaths,
      file,
      older: olderFiles,
      contains: survey.contains,
      ...(survey.swatch ? { swatch: survey.swatch } : {}),
      ...(survey.theme ? { theme: survey.theme } : {}),
      ...(survey.extension ?? {}),
      tokens: survey.tokens,
      // The newest of what the author listed and what the file needs: a lower one never covers a higher (plans/55).
      requires: {
        app: newestVersion([meta.requires?.app ?? '', survey.app ?? '']),
        // A plugin's detected requirements are mandatory. List them first
        // (the reader caps the list) and never let metadata downgrade them.
        features: { ...survey.features, ...meta.requires?.features, ...(type === 'plugin' ? survey.features : {}) },
        items: meta.requires?.items ?? [],
      },
      scripts: survey.scripts ? { ...survey.scripts, ...(meta.scripts ?? {}) } : null,
      review: { at: now.toISOString(), fileSha256: file.sha256 },
      ...signedBy,
      // A mod: the card it is for is the one its mod.json names; the versions are the author's to say.
      ...(type === 'mod' ? { for: { id: survey.mod.for, version: meta.for?.version ?? '' }, modChanges: modSummary(survey.mod) } : {}),
    })
    const last = listed[listed.length - 1]
    if (author?.privateKeyPem && !meta.authorSig) last.authorSig = signHeader(authorSigned(last), author.privateKeyPem)
  }
  let authorsHeader = {}
  if (authors) {
    const table = Object.fromEntries(Object.entries(authors).map(([handle, a]) => [keyPrint(a.publicKey), { handle, name: a.name, publicKey: a.publicKey, since: now.toISOString().slice(0, 10), formerKeys: a.formerKeys ?? [] }]))
    const authorsBytes = Buffer.from(JSON.stringify(table, null, 1))
    const authorsFile = named('authors.json', authorsBytes)
    out.set(authorsFile, authorsBytes)
    authorsHeader = { authors: authorsFile, authorsSha256: sha256(authorsBytes) }
  }
  const cards = listed.filter(item => item.type === 'card')
  const packs = listed.filter(item => item.type !== 'card')
  const shards = []
  for (const [kind, list] of [['cards', cards], ['packs', packs]]) {
    for (let i = 0; i < list.length; i += SHARD_SIZE) {
      const bytes = Buffer.from(JSON.stringify(list.slice(i, i + SHARD_SIZE), null, 1))
      const file = named(`shards/${kind}-${String(i / SHARD_SIZE + 1).padStart(4, '0')}.json`, bytes)
      out.set(file, bytes)
      shards.push({ file, sha256: sha256(bytes), count: Math.min(SHARD_SIZE, list.length - i) })
    }
  }
  const revokedBytes = Buffer.from(JSON.stringify(revoked, null, 1))
  const revokedFile = named('revoked.json', revokedBytes)
  out.set(revokedFile, revokedBytes)
  const header = {
    format: FORMAT,
    version: FORMAT_VERSION,
    id,
    name,
    maintainer: '',
    about,
    ratings,
    serial,
    updatedAt: now.toISOString(),
    expiresAt: new Date(now.getTime() + days * 24 * 3600 * 1000).toISOString(),
    minApp,
    shards,
    featured,
    revoked: revokedFile,
    revokedSha256: sha256(revokedBytes),
    ...authorsHeader,
    backend: [],
    notices,
    // The key that signs it: a third-party source is added by it (plans/19 第九节), checked against the link's fingerprint.
    publicKey: createPublicKey(privateKeyPem).export({ type: 'spki', format: 'der' }).toString('base64'),
    ...override,
  }
  const headerBytes = Buffer.from(JSON.stringify(header, null, 1))
  out.set('source.json', headerBytes)
  out.set('source.json.sig', Buffer.from(signHeader(headerBytes, privateKeyPem)))
  return out
}

/** Writes buildSource's files under `folder`. */
export async function writeSource(folder, files) {
  for (const [relative, bytes] of files) {
    const target = path.join(folder, ...relative.split('/'))
    await mkdir(path.dirname(target), { recursive: true })
    await writeFile(target, bytes)
  }
}

async function main(args) {
  const [command, ...rest] = args
  const option = (name, fallback) => {
    const at = rest.indexOf(`--${name}`)
    return at >= 0 ? rest[at + 1] : fallback
  }
  const FLAGS = ['--hashed-names']
  const plain = rest.filter((arg, i) => !arg.startsWith('--') && !(rest[i - 1]?.startsWith('--') && !FLAGS.includes(rest[i - 1])))
  if (command === 'keys') {
    const folder = path.resolve(plain[0] ?? '.')
    const publicFile = path.join(folder, 'workshop-public.txt')
    const privateFile = path.join(folder, 'workshop-private.pem')
    if (existsSync(privateFile)) throw new Error(`${privateFile} 已经有了，不覆盖`)
    const pair = newKeyPair()
    await mkdir(folder, { recursive: true })
    await writeFile(publicFile, `${pair.publicKey}\n`)
    await writeFile(privateFile, pair.privateKeyPem, { mode: 0o600 })
    console.log(`公钥写在 ${publicFile}（指纹 ${keyPrint(pair.publicKey)}），私钥写在 ${privateFile}。私钥不要放进任何仓库。`)
    return
  }
  if (command === 'build') {
    const [input, output] = plain.map(p => path.resolve(p))
    // --id says whose source it is, and so how big a file it may carry (500 MB official / adult, else 100 MB): not
    // taken for official unless said.
    if (!input || !output || !option('key') || !option('id')) throw new Error('用法：build <input> <output> --key <private.pem> --id <official | adult | 你自己的源的编号> [--serial N] [--days 14] [--ratings 18] [--hashed-names]')
    const privateKeyPem = await readFile(path.resolve(option('key')), 'utf8')
    const metaAll = JSON.parse(await readFile(path.join(input, 'items.json'), 'utf8'))
    const items = []
    for (const fileName of (await readdir(input)).filter(name => /\.(png|json|cicapack|cicamod|cicaext)$/i.test(name) && !['items.json', 'revoked.json', 'authors.json', 'state.json'].includes(name))) {
      const meta = metaAll[fileName]
      if (!meta) {
        console.warn(`跳过 ${fileName}：items.json 里没有它`)
        continue
      }
      const thumb = meta.thumb && existsSync(path.join(input, 'thumbs', meta.thumb)) ? { name: meta.thumb, bytes: await readFile(path.join(input, 'thumbs', meta.thumb)) } : null
      const older = []
      for (const one of meta.older ?? []) older.push({ version: one.version, changes: one.changes, name: one.file, bytes: await readFile(path.join(input, 'older', one.file)) })
      const { thumb: _thumb, ...rest } = meta
      items.push({ meta: { ...rest, fileName: meta.fileName ?? fileName }, bytes: await readFile(path.join(input, fileName)), thumb, older })
    }
    const revoked = existsSync(path.join(input, 'revoked.json')) ? JSON.parse(await readFile(path.join(input, 'revoked.json'), 'utf8')) : []
    // authors.json: { "<handle>": { "name", "publicKey", "privateKey"?: a PEM file beside it, to sign as the author } }.
    let authors = null
    if (existsSync(path.join(input, 'authors.json'))) {
      authors = JSON.parse(await readFile(path.join(input, 'authors.json'), 'utf8'))
      for (const author of Object.values(authors)) if (author.privateKey) author.privateKeyPem = await readFile(path.resolve(input, author.privateKey), 'utf8')
    }
    const files = buildSource({
      items,
      revoked,
      authors,
      privateKeyPem,
      serial: Number(option('serial', 1)),
      days: Number(option('days', VALID_DAYS)),
      name: option('name', 'CicaTavern 工坊'),
      id: option('id'),
      ratings: option('ratings', 'all,15').split(',').map(one => one.trim()).filter(Boolean),
      hashedNames: rest.includes('--hashed-names'),
    })
    await writeSource(output, files)
    console.log(`写好了 ${files.size} 个文件到 ${output}，${items.length} 个条目。`)
    return
  }
  console.log('用法：keys <folder> | build <input> <output> --key <private.pem> [--serial N]')
}

if (runAsCommand(import.meta.url)) {
  main(process.argv.slice(2)).catch(error => {
    console.error(error.message)
    process.exitCode = 1
  })
}

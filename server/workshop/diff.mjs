// @ts-check
// What an update changes (共同更新, plans/19 第五节 4): a proposal's file against the version up now, for its author to
// read before trying or adopting it. JSON (a 内容包, a card's data) line by line as pretty-printed; a plugin by its
// scripts and pages, each a section of code; a 文件包 or mod: its files added, gone and changed, and the card's data.
import { parseCardFile, pictureMark } from '../cards.mjs'
import { diffLines } from '../tools/text.mjs'
import { msg } from '../i18n.mjs'
import { zipSource } from './zip-source.mjs'

// A section's rows past this are cut (the rest counted); a file's text past this many lines is not compared.
const MAX_ROWS = 300
const MAX_LINES = 40_000
// Keys in one order (files written by different tools list them differently): only what differs shows. Lists keep theirs.
const sorted = value => (Array.isArray(value) ? value.map(sorted)
  : value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map(key => [key, sorted(value[key])])) : value)
const json = value => JSON.stringify(sorted(value), null, 1)
const isPlugin = value => value?.format === 'cicatavern-plugin'

/** A plugin as named pieces: each script's code, each page's HTML, and the rest of the file as JSON. */
function pluginPieces(plugin) {
  const pieces = new Map()
  const seen = new Map()
  for (const one of Array.isArray(plugin.scripts) ? plugin.scripts : []) {
    const name = String(one?.name ?? '')
    const n = (seen.get(name) ?? 0) + 1
    seen.set(name, n)
    pieces.set(`script:${n}:${name}`, { label: n > 1 ? msg`脚本「${name}」（第 ${n} 段）` : msg`脚本「${name}」`, text: String(one?.content ?? '') })
  }
  for (const [which, page] of Object.entries(plugin.pages ?? {})) {
    pieces.set(`page:${which}`, { label: which === 'panel' ? msg`面板页面` : which === 'settings' ? msg`设置页面` : which === 'page' ? msg`整页` : which === 'simBoard' ? msg`经营盘面` : msg`页面「${which}」`, text: String(page?.html ?? '') })
  }
  const rest = {
    ...plugin,
    scripts: (Array.isArray(plugin.scripts) ? plugin.scripts : []).map(({ content, ...more }) => more),
    pages: Object.fromEntries(Object.entries(plugin.pages ?? {}).map(([key, { html, ...more } = {}]) => [key, more])),
  }
  pieces.set('rest', { label: msg`其他设置`, text: json(rest) })
  return pieces
}

async function readFile(file) {
  const lower = String(file.name).toLowerCase()
  if (lower.endsWith('.json')) {
    const value = JSON.parse(Buffer.from(file.data).toString('utf8').replace(/^﻿/, ''))
    return isPlugin(value) ? { pieces: pluginPieces(value) } : { pieces: new Map([['all', { label: msg`内容`, text: json(value) }]]) }
  }
  // A card's picture too, apart from the card text in it (a new picture with the same card is a change).
  if (lower.endsWith('.png')) return { pieces: new Map([['card', { label: msg`卡的设定`, text: json(parseCardFile(file.name, Buffer.from(file.data)).raw) }]]), picture: pictureMark(Buffer.from(file.data)) }
  if (/\.(cicapack|cicamod)$/.test(lower)) {
    const zip = await zipSource(file.data)
    try {
      const files = new Map()
      for (const entry of zip.entries) files.set(entry.name, await zip.sha256(entry))
      const pieces = new Map()
      const inner = zip.entries.find(entry => /^card\.(png|json)$/i.test(entry.name)) ?? zip.entries.find(entry => /^mod\.json$/i.test(entry.name))
      if (inner && inner.size < 20 * 1024 * 1024) {
        const data = await zip.read(inner, 20 * 1024 * 1024)
        const text = /\.png$/i.test(inner.name) ? json(parseCardFile(inner.name, data).raw) : json(JSON.parse(data.toString('utf8')))
        pieces.set('card', { label: /^mod/i.test(inner.name) ? msg`mod 的内容` : msg`卡的设定`, text })
      }
      return { pieces, files }
    } finally {
      await zip.close?.()
    }
  }
  return null
}

/**
 * before, after: { name, data } (data a Buffer, or a DiskFile for a big 文件包) →
 * { same, sections: [{ label, added, removed, rows: [{ kind: 'same' | 'add' | 'del' | 'gap', text, lines? }], clipped, tooLong? }],
 *   files?: { added: [name], removed: [name], changed: [name] }, picture?: true (a card's picture changed), note? }
 */
export async function contentDiff(before, after) {
  let old, now
  try {
    old = await readFile(before)
    now = await readFile(after)
  } catch {
    return { same: false, sections: [], note: msg`读不出其中一个文件，不能逐行对照：装到本机看看` }
  }
  if (!old || !now) return { same: false, sections: [], note: msg`这种文件不能逐行对照：装到本机看看` }
  const sections = []
  for (const key of new Set([...old.pieces.keys(), ...now.pieces.keys()])) {
    const a = old.pieces.get(key)?.text ?? ''
    const b = now.pieces.get(key)?.text ?? ''
    if (a === b) continue
    const label = (now.pieces.get(key) ?? old.pieces.get(key)).label
    if (a.split('\n', MAX_LINES + 1).length > MAX_LINES || b.split('\n', MAX_LINES + 1).length > MAX_LINES) {
      sections.push({ label, added: 0, removed: 0, rows: [], clipped: 0, tooLong: true })
      continue
    }
    const { added, removed, rows, clipped } = diffLines(a, b, { context: 2, max: MAX_ROWS })
    sections.push({ label, added, removed, rows, clipped })
  }
  let files = null
  if (old.files && now.files) {
    files = {
      added: [...now.files.keys()].filter(name => !old.files.has(name)),
      removed: [...old.files.keys()].filter(name => !now.files.has(name)),
      changed: [...now.files.keys()].filter(name => old.files.has(name) && old.files.get(name) !== now.files.get(name)),
    }
  }
  const picture = Boolean(old.picture && now.picture && old.picture !== now.picture)
  const same = !sections.length && !picture && (!files || (!files.added.length && !files.removed.length && !files.changed.length))
  return { same, sections, ...(files ? { files } : {}), ...(picture ? { picture } : {}) }
}

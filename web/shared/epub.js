// @ts-check
// 读小说: an .epub as its chapters, read in the page. An epub is a zip of XHTML pages listed in reading order by its
// package file (the .opf its container names); each page is a chapter here, its first heading the title. Pure but for
// inflating, which the caller passes (DecompressionStream in the page, zlib in the tests).
import { zipData, zipEntries } from './zip.js'

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', hellip: '…', mdash: '—', ndash: '–', ldquo: '“', rdquo: '”', lsquo: '‘', rsquo: '’', middot: '·' }

/** Entities as characters: named ones above, and numbered ones. */
export function decodeEntities(text) {
  return String(text ?? '').replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, name) => {
    if (name[0] === '#') {
      const code = name[1] === 'x' || name[1] === 'X' ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10)
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : ''
    }
    return ENTITIES[name.toLowerCase()] ?? whole
  })
}

const BLOCK = /<\/?(?:p|div|br|h[1-6]|li|tr|blockquote|section|article|header|footer|hr|pre|dd|dt)\b[^>]*>/gi

/** An XHTML page as { title, text }: its paragraphs one a line, its first heading (or <title>) the title. */
export function pageText(xhtml) {
  const source = String(xhtml ?? '')
  const body = /<body\b[^>]*>([\s\S]*)<\/body>/i.exec(source)?.[1] ?? source
  const heading = /<h[1-3]\b[^>]*>([\s\S]*?)<\/h[1-3]>/i.exec(body)?.[1] ?? /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(source)?.[1] ?? ''
  const title = decodeEntities(heading.replace(/<[^>]*>/g, '')).replace(/\s+/g, ' ').trim().slice(0, 60)
  const text = decodeEntities(body
    .replace(/<(script|style|rt|rp)\b[\s\S]*?<\/\1>/gi, '')
    .replace(BLOCK, '\n')
    .replace(/<[^>]*>/g, ''))
    .split('\n')
    .map(line => line.replace(/[ \t 　]+/g, ' ').trim())
    .filter(Boolean)
    .join('\n')
  return { title, text }
}

/** A path inside the zip from `base`'s folder: ../ and ./ worked out, %-escapes undone. */
function joined(base, href) {
  const parts = base.split('/').slice(0, -1)
  for (const part of decodeURIComponent(href.split('#')[0]).split('/')) {
    if (part === '..') parts.pop()
    else if (part && part !== '.') parts.push(part)
  }
  return parts.join('/')
}

const attr = (tag, name) => new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, 'i').exec(tag)?.slice(2).find(value => value != null) ?? ''

/**
 * An epub's bytes → { title, chapters: [{ title, text }] } in reading order; pages with no text (covers, the contents)
 * are left out. Throws when it is no epub this can read.
 * @param inflateRaw - (Uint8Array) → Promise<Uint8Array>
 */
export async function readEpub(bytes, inflateRaw) {
  const entries = zipEntries(bytes)
  const byName = new Map(entries.map(entry => [entry.name, entry]))
  const read = async name => {
    const entry = byName.get(name)
    if (!entry) return ''
    return new TextDecoder().decode(await zipData(bytes, entry, inflateRaw))
  }
  const container = await read('META-INF/container.xml')
  const opfPath = attr(/<rootfile\b[^>]*>/i.exec(container)?.[0] ?? '', 'full-path') || entries.find(entry => entry.name.endsWith('.opf'))?.name
  if (!opfPath) throw new Error('no package')
  const opf = await read(opfPath)
  const manifest = new Map()
  for (const [tag] of opf.matchAll(/<item\b[^>]*>/gi)) manifest.set(attr(tag, 'id'), { href: attr(tag, 'href'), type: attr(tag, 'media-type') })
  const order = [...opf.matchAll(/<itemref\b[^>]*>/gi)].map(([tag]) => manifest.get(attr(tag, 'idref'))).filter(item => item?.href && /x?html/i.test(item.type || item.href))
  const title = decodeEntities(/<dc:title\b[^>]*>([\s\S]*?)<\/dc:title>/i.exec(opf)?.[1] ?? '').trim()
  const chapters = []
  for (const item of order) {
    const page = pageText(await read(joined(opfPath, item.href)))
    if (page.text.replace(/\s/g, '').length < 20) continue
    chapters.push(page)
  }
  if (!chapters.length) throw new Error('no text')
  return { title, chapters }
}

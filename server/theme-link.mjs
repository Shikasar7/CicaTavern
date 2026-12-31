// @ts-check
// 让 agent 来改 (plans/42): the theme open in 做一套主题 (web/theme-maker.js), lent to an agent of the player's own (Claude Code,
// Codex…) while they leave it on. The agent reads and changes that one draft and asks for pictures of it; the page shows each
// change as it comes, and only the player's 保存 keeps anything.
//
// Two sides, one link at a time, in memory only:
// - the page: open() gives the link and its token; next() is a held request that brings what the agent did; edit() what the
//   player did meanwhile; shot() a picture asked for; close(). A page not heard of for a while has gone: so has the link.
// - the agent: answer() for /api/theme-agent…, from this computer only, with the token. Its requests go by that path alone:
//   no other of the app's is named to it.
import { randomBytes } from 'node:crypto'
import { paletteIssues } from '../web/shared/appearance.js'
import { THEME_FORMAT, THEME_LIMITS, THEME_PARTS, cleanTheme, themeVnIssues } from '../web/shared/theme-pack.js'
import { imageKind } from './appearance.mjs'
import { httpError } from './store.mjs'
import { msg } from './i18n.mjs'

/**
 * The theme lent: `draft` as last taken in; `pictures` its pictures and `known` those the page has, name → data URL;
 * `messages` what waits for the page, `shots` the pictures asked of it.
 * @typedef {{
 *   id: string, token: string, draft: any, pictures: Map<string, string>, known: Map<string, string>, rev: number, n: number,
 *   messages: any[], shots: Map<string, { resolve: (image: Buffer) => void, reject: (error: Error) => void }>, count: number,
 *   called: number, seen: number, holding: boolean, wake: (value?: any) => void, watch?: NodeJS.Timeout
 * }} Link
 */

const TYPES = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' }
const MB = 1024 * 1024
const HELD_MS = 20_000
const GONE_MS = 90_000
const SHOT_MS = 30_000
const MAX_PICTURES = 16
const PICTURE_NAME = /^[\w一-鿿-]{1,40}$/
const VIEWS = { part: ['ui', 'vn', 'choices'], mode: ['light', 'dark'], size: ['wide', 'phone'] }
const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value)

/** RFC 7396: what `patch` names is put over `target`; null takes away. */
function merged(target, patch) {
  if (!isRecord(patch)) return patch
  const out = isRecord(target) ? { ...target } : {}
  for (const [key, value] of Object.entries(patch)) {
    if (['__proto__', 'constructor', 'prototype'].includes(key)) continue
    if (value === null) delete out[key]
    else out[key] = merged(out[key], value)
  }
  return out
}

/** What was asked and did not come out as asked: [{ where, asked, now }]. `now` null: there is no such thing to set. */
function notAsAsked(asked, got, where = '') {
  return Object.entries(asked).flatMap(([key, value]) => {
    const at = where ? `${where}.${key}` : key
    if (value === null) return []
    if (isRecord(value)) return isRecord(got?.[key]) ? notAsAsked(value, got[key], at) : [{ where: at, asked: '{…}', now: null }]
    const now = got?.[key]
    return now === value || (typeof value === 'string' && typeof now === 'string' && value.toLowerCase() === now.toLowerCase()) ? [] : [{ where: at, asked: String(value).slice(0, 80), now: now ?? null }]
  })
}

function unreadable({ ui, vn }) {
  return [
    ...(ui ? ['light', 'dark'].flatMap(mode => paletteIssues(ui[mode]).map(({ key, on, ratio, need }) => ({ where: `ui.${mode}.${key}`, on, ratio, need }))) : []),
    ...themeVnIssues(vn).map(({ part, ratio }) => ({ where: `vn.${part}.ink`, on: 'fill', ratio, need: 4.5 })),
  ]
}

/** @param guide - () → the text an agent reads first (theme-guide.mjs). */
export function createThemeLink({ guide, now = Date.now, heldMs = HELD_MS, goneMs = GONE_MS, shotMs = SHOT_MS }) {
  let link = null

  function drop() {
    if (!link) return
    for (const shot of link.shots.values()) shot.reject(httpError(410, msg`连接已经断开`))
    link.wake()
    clearInterval(link.watch)
    link = null
  }
  const mine = id => {
    if (link?.id !== id) throw httpError(410, msg`连接已经断开`)
    link.seen = now()
    return link
  }
  function tell(message) {
    link.messages.push({ n: ++link.n, ...message })
    link.wake()
  }

  /** A data URL → itself, or throws in words. */
  function pictureUrl(name, buffer) {
    if (!PICTURE_NAME.test(name)) throw httpError(400, msg`图片名只能用字母、数字、汉字、_ 和 -，最多 40 个字`)
    const kind = buffer ? imageKind(buffer) : ''
    if (!kind) throw httpError(400, msg`主题里的图「${name}」读不出来：要是 PNG、JPG 或 WebP`)
    if (buffer.length > THEME_LIMITS.wall) throw httpError(400, msg`主题里的图「${name}」太大（最多 ${THEME_LIMITS.wall / MB} MB）`)
    return `data:${TYPES[kind]};base64,${buffer.toString('base64')}`
  }
  const bufferOf = url => {
    const match = /^data:image\/(?:png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(String(url ?? ''))
    return match ? Buffer.from(match[1], 'base64') : null
  }

  /** The draft with `pictures` names it may use → both parts cleaned. */
  const cleaned = (draft, pictures) => cleanTheme(draft, name => (pictures.has(String(name)) ? name : ''))

  /** Takes a whole draft in (the page's, or the agent's after its patch). Nothing changes when it throws. */
  function take(draft, pictures) {
    const theme = cleaned(draft, pictures)
    // A part asked for and not whole would be gone without a word: refused instead.
    if (draft.ui && !theme?.ui) throw httpError(400, msg`「ui」要有 light 和 dark，各 12 个颜色，都写成 #rrggbb`)
    if (draft.vn && !theme?.vn) throw httpError(400, msg`「vn.base」要是 plain、ink、console、bold、glass 之一`)
    for (const part of THEME_PARTS) if (draft.vn?.[part] && !(/** @type {{ vn: Record<string, unknown> }} */ (theme)).vn[part]) throw httpError(400, msg`「vn.${part}」要有 fill 和 ink，写成 #rrggbb`)
    if (!theme) throw httpError(400, msg`主题至少要有「ui」和「vn」里的一样`)
    let total = 0
    for (const url of pictures.values()) total += url.length * 0.75
    if (pictures.size > MAX_PICTURES) throw httpError(400, msg`主题里的图太多（最多 ${MAX_PICTURES} 张）`)
    if (total > THEME_LIMITS.total) throw httpError(400, msg`主题里的图加起来太大（最多 ${THEME_LIMITS.total / MB} MB）`)
    link.draft = { name: String(draft.name ?? '').trim().slice(0, THEME_LIMITS.name), ...theme }
    link.pictures = pictures
    link.rev++
  }

  /** The draft for the page: a picture it has already is said by `true`. */
  function forPage() {
    const pictures = Object.fromEntries([...link.pictures].map(([name, url]) => [name, link.known.get(name) === url ? true : url]))
    link.known = new Map(link.pictures)
    return { rev: link.rev, draft: link.draft, pictures }
  }
  /** The draft for the agent: its pictures by name, kind and weight; their bytes would only fill its head. */
  const forAgent = () => ({
    format: THEME_FORMAT, version: 1, ...link.draft,
    pictures: Object.fromEntries([...link.pictures].map(([name, url]) => [name, { type: url.slice(5, url.indexOf(';')), kb: Math.round(url.length * 0.75 / 1024) }])),
  })

  /** The agent changed something: counted, and the page told. */
  function byAgent(extra = {}) {
    link.count++
    tell({ type: 'draft', ...forPage() })
    return { ok: true, rev: link.rev, ...extra, unreadable: unreadable(link.draft) }
  }

  function shoot(view) {
    if (!link.holding && now() - link.seen > heldMs + 5000) throw httpError(503, msg`主题编辑器的窗口没有回应：请玩家看看窗口是不是还开着`)
    const id = randomBytes(6).toString('hex')
    const { shots } = link
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        shots.delete(id)
        reject(httpError(503, msg`截图没有等到：请玩家把主题编辑器的窗口切到前面，再试一次`))
      }, shotMs)
      const done = end => value => {
        clearTimeout(timer)
        shots.delete(id)
        end(value)
      }
      shots.set(id, { resolve: done(resolve), reject: done(reject) })
      tell({ type: 'shot', id, view })
    })
  }

  return {
    // ─── The page's side ───────────────────────────────────────────
    /** @param json - the draft as it stands ({ name, ui?, vn?, pictures }). → { id, token, rev } */
    open(json) {
      drop()
      link = /** @type {Link} */ ({ id: randomBytes(8).toString('hex'), token: randomBytes(24).toString('base64url'), draft: null, pictures: new Map(), known: new Map(), rev: 0, n: 0, messages: [], shots: new Map(), count: 0, called: 0, seen: now(), holding: false, wake: () => {} })
      const made = link
      try {
        take(json ?? {}, picturesOf(json?.pictures))
      } catch (error) {
        link = null
        throw error
      }
      link.known = new Map(link.pictures)
      link.watch = setInterval(() => { if (link === made && !made.holding && now() - made.seen > goneMs) drop() }, Math.min(goneMs, 15_000))
      link.watch.unref?.()
      return { id: link.id, token: link.token, rev: link.rev }
    },

    /** What came since message `after`, at once or when it comes; empty after a while, to be asked again. */
    async next(id, after, gone = new Promise(() => {})) {
      const held = mine(id)
      held.messages = held.messages.filter(message => message.n > after)
      if (!held.messages.length) {
        held.holding = true
        let timer
        await Promise.race([new Promise(resolve => { held.wake = resolve }), new Promise(resolve => { timer = setTimeout(resolve, heldMs) }), gone])
        clearTimeout(timer)
        held.holding = false
        held.seen = now()
      }
      mine(id)
      // Several drafts waiting: the last says it all, with whatever picture the others brought.
      const drafts = held.messages.filter(message => message.type === 'draft')
      const last = drafts.at(-1)
      if (last) for (const { pictures } of drafts) for (const [name, url] of Object.entries(pictures)) if (last.pictures[name] === true && url !== true) last.pictures[name] = url
      return { messages: held.messages.filter(message => message.type !== 'draft' || message === last), count: held.count, called: held.called }
    },

    /** The player changed the draft in the window. Too late (the agent changed it since `rev`): not taken, the page has that coming. */
    edit(id, { rev, json }) {
      const held = mine(id)
      if (rev !== held.rev) return { rev: held.rev, late: true }
      const pictures = picturesOf(json?.pictures, held.pictures)
      take(json ?? {}, pictures)
      held.known = new Map(pictures)
      return { rev: held.rev }
    },

    shot(id, { shot, image, error }) {
      const waiting = mine(id).shots.get(String(shot))
      const match = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(String(image ?? ''))
      if (match) waiting?.resolve(Buffer.from(match[1], 'base64'))
      else waiting?.reject(httpError(500, msg`没能截图：${String(error ?? '').slice(0, 200)}`))
      return { ok: true }
    },

    close(id) {
      if (link?.id === id) drop()
      return { ok: true }
    },

    // ─── The agent's side ──────────────────────────────────────────
    /** Whether a token is the one given out. */
    knows: token => Boolean(link) && token.length === link.token.length && token === link.token,

    /**
     * @param path - after /api/theme-agent; @param query - URLSearchParams; @param read - () → the request's body, a Buffer.
     * → { json } | { text } | { jpeg }
     */
    async answer(method, path, query, read) {
      link.called = now()
      const json = async () => {
        try {
          return JSON.parse((await read()).toString('utf8'))
        } catch (error) {
          if (error.status) throw error
          throw httpError(400, msg`内容不是有效的 JSON`)
        }
      }
      if (method === 'GET' && path === '') return { text: await guide() }
      if (method === 'GET' && path === '/draft') return { json: { rev: link.rev, theme: forAgent(), unreadable: unreadable(link.draft) } }
      if (method === 'PATCH' && path === '/draft') {
        const held = link
        const { pictures: _pictures, format: _format, version: _version, rev, ...patch } = (await json()) ?? {}
        if (link !== held) throw httpError(410, msg`连接已经断开`)
        if (rev !== undefined && rev !== link.rev) throw httpError(409, msg`草稿已经变了（现在是第 ${link.rev} 版）：先重新读一次再改`)
        if (!Object.keys(patch).length) throw httpError(400, msg`没有要改的内容`)
        take(merged(link.draft, patch), link.pictures)
        return { json: byAgent({ ignored: notAsAsked(patch, link.draft) }) }
      }
      const picture = /^\/pictures\/([^/]+)$/.exec(path)
      if (picture && ['PUT', 'DELETE'].includes(method)) {
        const held = link
        let name
        try {
          name = decodeURIComponent(picture[1])
        } catch {
          throw httpError(400, msg`地址不对`)
        }
        const url = method === 'PUT' ? pictureUrl(name, await read()) : null
        if (link !== held) throw httpError(410, msg`连接已经断开`)
        const pictures = new Map(link.pictures)
        if (url) pictures.set(name, url)
        else if (!pictures.delete(name)) throw httpError(404, msg`没有叫「${name}」的图`)
        take(link.draft, pictures)
        return { json: byAgent() }
      }
      if (method === 'GET' && path === '/shot') {
        const view = Object.fromEntries(Object.entries(VIEWS).map(([key, options]) => [key, query.get(key) ?? (key === 'part' && !link.draft.ui ? 'vn' : options[0])]))
        for (const [key, options] of Object.entries(VIEWS)) if (!options.includes(view[key])) throw httpError(400, msg`${key} 要是 ${options.join('、')} 之一`)
        return { jpeg: await shoot(view) }
      }
      throw httpError(404, msg`没有这个接口`)
    },
  }

  /** The page's pictures: { name: data URL, or true for one sent before }. */
  function picturesOf(given, before = new Map()) {
    const out = new Map()
    for (const [name, url] of Object.entries(isRecord(given) ? given : {})) {
      if (url === true && before.has(name)) out.set(name, before.get(name))
      else out.set(name, pictureUrl(name, bufferOf(url)))
    }
    return out
  }
}

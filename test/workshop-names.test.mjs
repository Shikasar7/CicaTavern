// 工坊 names and times (the player's test, 2026-12-06: their own comment was signed 「新作者」, the backend's default
// for everyone who never chose a nickname, and its time read 「12/6/2026, 06:34 AM」 in a Chinese interface). Who
// someone is: the nickname they chose, else @handle, else 「未起名的用户」; someone with neither names themselves before
// a comment goes. Times follow the interface's language. The page's code is run here with the interface in English.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { register } from 'node:module'

const community = new URL('../web/workshop-community.js', import.meta.url)
register(`data:text/javascript,${encodeURIComponent(`
  export function resolve(specifier, context, next) {
    if (context.parentURL === ${JSON.stringify(community.href)} && specifier === '/i18n.js') {
      return { shortCircuit: true, url: 'data:text/javascript,export const locale = "en-US"; export const t = (parts, ...values) => parts.reduce((all, part, i) => all + part + (i < values.length ? values[i] : ""), "")' }
    }
    if (specifier === '/workshop-badges.js') return { shortCircuit: true, url: 'data:text/javascript,export const initBadges = () => ({}); export const isBadge = () => true' }
    return next(specifier, context)
  }
`)}`)
const { authorName, nameFirst, needsName, when } = await import(community.href)

test('a name: the nickname chosen, else @handle, else 未起名的用户', () => {
  assert.equal(authorName('读书人', 'reader'), '读书人')
  assert.equal(authorName('', 'plain'), '@plain', 'no nickname: the handle')
  assert.equal(authorName('   ', 'plain'), '@plain')
  assert.equal(authorName(undefined, 'plain'), '@plain')
  assert.equal(authorName('', ''), '未起名的用户')
  assert.equal(authorName(null, null), '未起名的用户')
})

test('someone with neither a nickname nor a handle names themselves before a comment goes', async () => {
  assert.equal(needsName({ loggedIn: true, identity: { name: '', handle: '' } }), true)
  assert.equal(needsName({ loggedIn: true, identity: { name: '', handle: 'plain' } }), false, 'the handle shows')
  assert.equal(needsName({ loggedIn: true, identity: { name: '读书人', handle: '' } }), false)
  assert.equal(needsName({ loggedIn: false, identity: null }), false, 'not logged in: the login comes first')

  // What runs before a comment goes, with the backend and the window stood in for.
  const run = async ({ live, kept = { loggedIn: true, identity: { name: '新作者', handle: '' } }, answer = '' }) => {
    const calls = []
    const told = []
    let asked = 0
    const api = async (pathname, options = {}) => {
      calls.push([options.method ?? 'GET', pathname, options.body ?? null])
      if (live === 'down') throw new Error('offline')
      return { identity: live }
    }
    const go = await nameFirst({ api, cached: async () => kept, askName: async () => (asked++, answer), toast: text => told.push(text) })
    return { go, asked, told, saved: calls.filter(call => call[0] === 'PUT').map(call => call[2]) }
  }
  // The identity kept at login still says 「新作者」, the backend says no name: asked (not let through on the old copy).
  const closed = await run({ live: { name: '', handle: '' } })
  assert.deepEqual([closed.go, closed.asked, closed.saved], [false, 1, []], 'closed: nothing goes')
  assert.match(closed.told[0], /评论没有发出去：先起个昵称/)
  const named = await run({ live: { name: '', handle: '' }, answer: '路人' })
  assert.deepEqual([named.go, named.asked, named.saved], [true, 1, [{ name: '路人' }]], 'named, then it goes')
  // A handle or a nickname: nothing asked.
  assert.deepEqual((await run({ live: { name: '', handle: 'plain' } })).asked, 0)
  assert.deepEqual((await run({ live: { name: '读书人', handle: '' } })).asked, 0)
  // The backend cannot be asked: the kept identity decides.
  assert.deepEqual((await run({ live: 'down', kept: { loggedIn: true, identity: { name: '', handle: '' } } })).asked, 1)

  // Nowhere does a missing name fall back to a bare handle.
  const page = readFileSync(community, 'utf8')
  assert.doesNotMatch(page, /comment\.author\.name \|\| comment\.author\.handle/)
  const shell = readFileSync(new URL('../web/workshop.js', import.meta.url), 'utf8')
  assert.doesNotMatch(shell, /identity\.name \|\| identity\.handle \|\| t`还没有昵称`/)
  assert.match(shell, /placeholder: t`还没起昵称：作品和评论上先显示你的短名`/)
})

test('times follow the interface language, not the system\'s', () => {
  const at = new Date(2026, 11, 6, 6, 34).toISOString()
  assert.equal(when(at), '12/6/2026, 06:34', 'the interface here is English')
  assert.equal(when(at, 'zh-CN'), '2026/12/6 06:34')
  assert.equal(when('not a time'), '')
  // No time or date in the workshop pages is written in the system's language.
  for (const file of ['../web/workshop.js', '../web/workshop-community.js', '../web/workshop-publish.js']) {
    const code = readFileSync(new URL(file, import.meta.url), 'utf8')
    assert.doesNotMatch(code, /toLocale(?:Date|Time)?String\((?:undefined)?\s*[,)]/, file)
  }
})

// 作者短名 (2026-12-06, the player's test instance: one try came back only 「格式不正确或为保留名」): the page says which
// part is wrong before asking the backend, and the backend's own refusals are worded with the rule in full.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { mkdtemp, rm } from 'node:fs/promises'
import { register } from 'node:module'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createBackend } from '../server/workshop/backend.mjs'

const workshop = new URL('../web/workshop.js', import.meta.url)
register(`data:text/javascript,${encodeURIComponent(`
  export function resolve(specifier, context, next) {
    if (context.parentURL === ${JSON.stringify(workshop.href)}) {
      if (specifier === '/i18n.js') return { shortCircuit: true, url: 'data:text/javascript,export const locale = "zh"; export const t = (parts, ...values) => parts.reduce((all, part, i) => all + part + (i < values.length ? values[i] : ""), "")' }
      if (specifier === '/workshop-community.js') return { shortCircuit: true, url: 'data:text/javascript,export const initCommunity = () => {}; export const avatarEl = () => null; export const authorName = (n, h) => n || h; export const when = x => x' }
      if (specifier === '/workshop-uninstall.js') return { shortCircuit: true, url: 'data:text/javascript,export const BINNED = []; export const initUninstall = () => () => {}' }
      if (specifier === '/workshop-downloads.js') return { shortCircuit: true, url: 'data:text/javascript,export const initDownloads = () => ({ activeOf: () => null, keep: () => () => {}, panel: () => null, closePanel: () => {}, watch: async () => {}, started: () => {}, look: async () => ({ downloads: [] }), toolbarButton: () => null })' }
      if (specifier === '/workshop-proposals.js') return { shortCircuit: true, url: 'data:text/javascript,export const initProposals = () => ({ readCount: async () => null, detailBlock: () => null, minePanel: async () => null })' }
      if (specifier === '/workshop-badges.js') return { shortCircuit: true, url: 'data:text/javascript,export const initBadges = () => ({}); export const isBadge = code => !String(code).startsWith(%22level:%22); export const badgeWords = (code, one) => ({ name: one?.name, about: one?.about })' }
      if (specifier === '/shared/basic.js') return { shortCircuit: true, url: ${JSON.stringify(new URL('../web/shared/basic.js', import.meta.url).href)} }
      if (specifier === '/shared/plugin-state.js') return { shortCircuit: true, url: ${JSON.stringify(new URL('../web/shared/plugin-state.js', import.meta.url).href)} }
      if (specifier === '/shared/whatsnew.js') return { shortCircuit: true, url: ${JSON.stringify(new URL('../web/shared/whatsnew.js', import.meta.url).href)} }
      if (specifier === '/shared/file-kind.js') return { shortCircuit: true, url: ${JSON.stringify(new URL('../web/shared/file-kind.js', import.meta.url).href)} }
      if (specifier === '/shared/abilities.js') return { shortCircuit: true, url: ${JSON.stringify(new URL('../web/shared/abilities.js', import.meta.url).href)} }
      if (specifier === '/shared/manual.js') return { shortCircuit: true, url: ${JSON.stringify(new URL('../web/shared/manual.js', import.meta.url).href)} }
    }
    return next(specifier, context)
  }
`)}`)
const { handleOf, handleProblem } = await import(workshop.href)

test('作者短名: what is wrong is said before it is sent', () => {
  assert.equal(handleOf('  @Tester '), 'tester', 'spaces, upper case and a leading @ are forgiven')
  assert.equal(handleProblem('tester'), null)
  assert.equal(handleProblem('a-1'), null)
  assert.match(handleProblem(''), /先填/)
  assert.match(handleProblem('知更鸟'), /不能有「知 更 鸟」/)
  assert.match(handleProblem('my_name'), /不能有「_」/)
  assert.match(handleProblem('my.name'), /不能有「\.」/)
  assert.match(handleProblem('a'), /至少要 2 个/)
  assert.match(handleProblem('a'.repeat(33)), /最多 32 个/)
  assert.match(handleProblem('-abc'), /不能以连字符/)
  assert.match(handleProblem('admin'), /保留名/)
  assert.match(handleProblem('cicatavern'), /保留名/)
})

test('作者短名: the backend\'s refusals are worded with the rule', async t => {
  const server = http.createServer((req, res) => {
    let body = ''
    req.on('data', chunk => (body += chunk)).on('end', () => {
      const handle = JSON.parse(body).handle
      res.writeHead(handle === 'taken' ? 409 : 400, { 'content-type': 'application/json' })
      res.end(JSON.stringify(handle === 'taken' ? { error: 'handle-taken', message: '作者短名已被占用' } : { error: 'handle', message: '作者短名格式不正确或为保留名' }))
    })
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const root = await mkdtemp(path.join(tmpdir(), 'tavern-handle-'))
  t.after(async () => {
    server.close()
    await rm(root, { recursive: true, force: true })
  })
  const backend = createBackend({ root, addresses: async () => [`http://127.0.0.1:${server.address().port}/v1`] })
  await assert.rejects(backend.setMe({ handle: 'x' }), error => error.status === 400 && /2 到 32 个字符，只能用小写字母、数字和连字符/.test(error.message))
  await assert.rejects(backend.setMe({ handle: 'taken' }), error => error.status === 409 && /已经有人用了/.test(error.message))
})

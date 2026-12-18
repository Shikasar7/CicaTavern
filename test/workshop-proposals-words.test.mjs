// 共同更新: why an update cannot be handed in, said the same on the item's page (web) and by the server, each code in
// words that say what to do; 「unknown」 says to wait for the author's next version. And the version suggested.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { register } from 'node:module'
import { whyText } from '../server/workshop/proposals.mjs'

const web = new URL('../web/', import.meta.url)
const T = 'data:text/javascript,export const locale = "zh"; export const t = (parts, ...values) => parts.reduce((all, part, i) => all + part + (i < values.length ? values[i] : ""), "")'
register(`data:text/javascript,${encodeURIComponent(`
  const web = ${JSON.stringify(web.href)}
  export function resolve(specifier, context, next) {
    if (context.parentURL?.startsWith(web) && specifier === '/i18n.js') return { shortCircuit: true, url: ${JSON.stringify(T)} }
    return next(specifier, context)
  }
`)}`)
const { nextVersion, ruleWords, PROPOSAL_TYPES } = await import(new URL('workshop-proposals.js', web).href)
const { PROPOSAL_TYPES: SERVER_TYPES } = await import('../server/workshop/proposals.mjs')

test('each reason in words, the page\'s and the server\'s the same; unknown waits for the next version', () => {
  const codes = ['not-listed', 'closed', 'handle', 'banned', 'unknown', 'not-credited', 'limit']
  for (const code of codes) assert.equal(ruleWords(code).replace(/。$/, ''), whyText(code), code)
  assert.match(ruleWords('unknown'), /等作者发布下一版之后才能提交/)
  assert.match(ruleWords('own'), /我的发布/)
  assert.equal(ruleWords('something-new'), '现在不能提交更新。')
  assert.deepEqual(PROPOSAL_TYPES, [...SERVER_TYPES])
})

test('nextVersion: the last number one more; anything else nothing', () => {
  assert.equal(nextVersion('1.2.9'), '1.2.10')
  assert.equal(nextVersion('3'), '4')
  assert.equal(nextVersion('1.0-beta'), '')
  assert.equal(nextVersion(undefined), '')
})

test('采纳并发布: what shows the thing here is read again before its publish page opens; 装到本机看看 reads its list again', async () => {
  // A page of plain objects: enough for the 我的发布 panel and its question.
  const el = (tag, attrs = {}, children = []) => {
    const node = { tag, attrs, children: [...children].filter(Boolean), append: (...more) => node.children.push(...more.filter(Boolean)), replaceChildren: (...more) => { node.children = more.filter(Boolean) }, addEventListener() {}, showModal() {}, close() {}, remove() {} }
    return node
  }
  const find = (node, text) => (node?.attrs?.text === text ? node : (node?.children ?? []).reduce((got, child) => got ?? (typeof child === 'object' ? find(child, text) : null), null))
  const shown = []
  globalThis.document = { body: { append: node => shown.push(node) } }
  const said = []
  const one = { id: `p_${'a'.repeat(48)}`, itemId: 'writer.pass', type: 'card', version: '1.1.0', baseVersion: '1.0.0', status: 'waiting', note: '改了开场', by: { handle: 'helper' }, at: '2026-12-18T00:00:00Z' }
  const answers = {
    '/api/workshop/proposals': { loggedIn: true, received: [one], sent: [], closed: [] },
    [`/api/workshop/proposals/${one.id}/adopt`]: { type: 'card', localId: 'c1', backup: 'x.zip', adopt: { proposal: { id: one.id, by: 'helper' } } },
    [`/api/workshop/proposals/${one.id}/try`]: { type: 'card', localId: 'c2', label: '雁回关 · 来自 @helper 的提交（未审核）' },
  }
  const { initProposals } = await import(new URL('workshop-proposals.js', web).href)
  const { minePanel } = initProposals({
    api: async url => answers[url], el, toast: () => {}, guard: fn => fn,
    onReplaced: (type, id) => said.push(`replaced ${type} ${id}`),
    onInstalled: async types => {
      await new Promise(resolve => setTimeout(resolve, 10))
      said.push(`read ${types.join()}`)
    },
    openPublish: options => said.push(`publish ${options.localId}`),
  })
  const panel = await minePanel()
  const adopting = find(panel, '采纳并发布…').attrs.onclick()
  find(shown.at(-1), '换上并去发布').attrs.onclick()
  await adopting
  assert.deepEqual(said, ['replaced card c1', 'read card', 'publish c1'])
  said.length = 0
  const trying = find(panel, '装到本机看看').attrs.onclick()
  find(shown.at(-1), '装到本机').attrs.onclick()
  await trying
  assert.deepEqual(said, ['read card'])
  delete globalThis.document
})

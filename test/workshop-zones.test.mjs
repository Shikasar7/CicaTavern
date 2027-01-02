import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { register } from 'node:module'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { writeCardPng } from '../server/cards.mjs'
import { cleanItem, newKeyPair, TYPES } from '../server/workshop/format.mjs'
import { ADULT_PLEDGE } from '../server/workshop/publish.mjs'
import { buildSource } from '../scripts/workshop-source.mjs'
import { zipData, zipEntries } from '../web/shared/zip.js'

const workshop = new URL('../web/workshop.js', import.meta.url)
register(`data:text/javascript,${encodeURIComponent(`
  export function resolve(specifier, context, next) {
    if (context.parentURL === ${JSON.stringify(workshop.href)}) {
      if (specifier === '/i18n.js') return { shortCircuit: true, url: 'data:text/javascript,export const locale = "zh"; export const t = parts => parts[0]' }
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
const { filterWorkshopItems, cycleWorkshopFilter, readWorkshopFilters } = await import(workshop.href)

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64')
const cardPng = writeCardPng(PNG, { spec: 'chara_card_v2', spec_version: '2.0', data: { name: '雁回关', description: '边关武侠。', first_mes: '起风了。', extensions: {} } })
const baseItem = { id: 'a.b', type: 'card', name: '雁回关', version: '1.0.0', file: { tag: 'test', name: 'a.b.png', size: 1, sha256: 'a'.repeat(64) } }

test('cleanItem defaults old zones and rejects recognized zones with incompatible ratings', () => {
  for (const rating of ['all', '15', '18']) {
    assert.equal(cleanItem({ ...baseItem, rating }).zone, rating === '18' ? 'nsfw-all' : 'sfw')
  }
  assert.equal(cleanItem({ ...baseItem, rating: 'all', zone: 'nsfw-f' }), null)
  assert.equal(cleanItem({ ...baseItem, rating: '15', zone: 'abyss' }), null)
  assert.equal(cleanItem({ ...baseItem, rating: '18', zone: 'sfw' }), null)
  assert.equal(cleanItem({ ...baseItem, rating: '18', zone: 'nsfw-f' }).zone, 'nsfw-f')
})

test('cleanItem treats unknown zones as adult-only before checking the source rating cap', () => {
  const item = { ...baseItem, rating: 'all', zone: 'future' }
  assert.equal(cleanItem(item, ['all', '15']), null)
  const adult = cleanItem(item, ['18'])
  assert.deepEqual([adult.rating, adult.zone], ['18', 'nsfw-all'])
})

test('workshop export requires a compatible zone and includes it in the signed form', async t => {
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'tavern-zones-'))
  const app = createApp({ dataRoot, proxy: 'off', edition: 'release', workshop: { abyssOpen: true, sources: [] } })
  const server = await app.listen({ port: 0 })
  t.after(async () => {
    app.network.stop()
    server.closeAllConnections?.()
    await new Promise(resolve => server.close(resolve))
    await rm(dataRoot, { recursive: true, force: true, maxRetries: 5 })
  })
  const base = `http://127.0.0.1:${server.address().port}`
  const post = (url, body) => fetch(`${base}${url}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: JSON.stringify(body) })
  const imported = await post('/api/cards/import', { filename: 'card.png', data: cardPng.toString('base64') })
  assert.equal(imported.status, 200)
  const card = await imported.json()
  const info = { slug: 'pass', name: '雁回关', summary: '边关武侠。', version: '1.0.0', rating: 'all', terms: { repost: false, remix: true, credit: true, source: '原创' } }
  const publish = extras => post('/api/workshop/publish/export', { type: 'card', localId: card.id, handle: 'someone', pledge: { ownWork: true, adult: ADULT_PLEDGE }, info: { ...info, ...extras } })
  for (const [extras, message] of [[{}, /分区必须选一个/], [{ zone: 'future' }, /分区必须选一个/], [{ zone: 'nsfw-f' }, /分区与分级不匹配/]]) {
    const refused = await publish(extras)
    assert.equal(refused.status, 400)
    assert.match((await refused.json()).error, message)
  }
  const accepted = await publish({ rating: '18', zone: 'nsfw-f' })
  const result = await accepted.json()
  assert.equal(accepted.status, 200, result.error)
  assert.equal(result.item.zone, 'nsfw-f')
  const archive = Buffer.from(await (await fetch(`${base}${result.path}`)).arrayBuffer())
  const formEntry = zipEntries(archive).find(entry => entry.name === 'form.json')
  assert.ok(formEntry)
  const form = JSON.parse(Buffer.from(await zipData(archive, formEntry)).toString('utf8'))
  assert.deepEqual([form.item.rating, form.item.zone], ['18', 'nsfw-f'])
})

test('buildSource fills legacy zones and refuses incompatible metadata', () => {
  const { privateKeyPem } = newKeyPair()
  const build = extra => buildSource({ privateKeyPem, items: [{ meta: { id: baseItem.id, type: 'card', name: baseItem.name, version: baseItem.version, rating: 'all', fileName: 'a.b.png', ...extra }, bytes: cardPng }] })
  assert.throws(() => build({ zone: 'nsfw-f' }), /分区与分级不匹配/)
  assert.throws(() => build({ zone: 'future' }), /分区与分级不匹配/)
  for (const [rating, zone] of [['all', 'sfw'], ['15', 'sfw'], ['18', 'nsfw-all']]) {
    assert.equal(JSON.parse(build({ rating }).get('shards/cards-0001.json'))[0].zone, zone)
  }
})

test('browse choices cycle, combine, intersect and reset independently', () => {
  const items = [{ type: 'card', zone: 'sfw' }, { type: 'mod', zone: 'sfw' }, { type: 'plugin', zone: 'sfw' }, { type: 'card', zone: 'nsfw-f' }]
  let kinds = cycleWorkshopFilter({}, 'card')
  kinds = cycleWorkshopFilter(kinds, 'mod')
  const match = (kinds, zones = {}) => filterWorkshopItems(items, { kinds, zones })
  assert.deepEqual(match(kinds), [items[0], items[1], items[3]])
  assert.deepEqual(match({ plugin: 'hide' }), [items[0], items[1], items[3]])
  kinds = cycleWorkshopFilter(kinds, 'mod')
  assert.deepEqual(kinds, { card: 'only', mod: 'hide' })
  assert.deepEqual(match(kinds, { sfw: 'only' }), [items[0]])
  assert.deepEqual(match(kinds, { sfw: 'hide' }), [items[3]])
  assert.deepEqual(cycleWorkshopFilter(kinds, 'mod'), { card: 'only' })
  assert.deepEqual(match(cycleWorkshopFilter(kinds, ''), { sfw: 'only' }), items.slice(0, 3))
  assert.deepEqual(match(cycleWorkshopFilter(kinds, ''), cycleWorkshopFilter({ sfw: 'only' }, '')), items)
})

test('browse choices read only known storage values and survive invalid storage', () => {
  const read = value => readWorkshopFilters({ getItem: key => {
    assert.equal(key, 'agentTavernWorkshopKinds')
    return value
  } })
  for (const value of ['{broken', 'null', '[]', '42', null]) {
    assert.deepEqual(read(value), { kinds: {}, zones: {} })
  }
  assert.deepEqual(readWorkshopFilters({ getItem() { throw new Error('storage is blocked') } }), { kinds: {}, zones: {} })
  // Every known 分区 kept (offeredChoices sets aside the ones not offered now); an unknown one not.
  assert.deepEqual(read('{"kinds":{"card":"only","plugin":"hide","mod":true,"future":"only"},"zones":{"sfw":"hide","nsfw-f":"only","future":"hide"}}'), { kinds: { card: 'only', plugin: 'hide' }, zones: { sfw: 'hide', 'nsfw-f': 'only' } })
  const all = read(JSON.stringify({ kinds: Object.fromEntries(TYPES.map(kind => [kind, 'only'])) }))
  assert.deepEqual(Object.keys(all.kinds), ['card', 'mod', 'plugin', 'extension', 'preset', 'regex', 'style', 'worldbook', 'theme', 'palette', 'look', 'genre'])
})

test('分区 offered: 一般向; the three NSFW ones with 成人内容; 深渊区 only with it open too; kept choices of zones not offered set aside; 深渊区 pictures always blurred', async () => {
  const { browseKinds, browseZones, offeredChoices, thumbBlurred, isSealed } = await import(workshop.href)
  // 扩展 only where the app can install them (none on an iPhone): the choice, and one kept from elsewhere.
  assert.ok(browseKinds({ extensions: true }).includes('extension') && !browseKinds({}).includes('extension'))
  assert.deepEqual([offeredChoices({ kinds: { extension: 'only', card: 'hide' } }, {}).kinds, offeredChoices({ kinds: { extension: 'only' } }, { extensions: true }).kinds], [{ card: 'hide' }, { extension: 'only' }])
  assert.deepEqual(browseZones({ adult: false, abyss: false }), ['sfw'])
  assert.deepEqual(browseZones({ adult: false, abyss: true }), ['sfw'], '深渊区 never without 成人内容')
  assert.deepEqual(browseZones({ adult: true, abyss: false }), ['sfw', 'nsfw-all', 'nsfw-m', 'nsfw-f'])
  assert.deepEqual(browseZones({ adult: true, abyss: true }), ['sfw', 'nsfw-all', 'nsfw-m', 'nsfw-f', 'abyss'])
  // 只看 NSFW 女性向 kept while 成人内容 is off would show nothing: set aside until it is on again.
  const kept = { kinds: { card: 'only' }, zones: { 'nsfw-f': 'only', abyss: 'hide' } }
  assert.deepEqual(offeredChoices(kept, { adult: false }), { kinds: { card: 'only' }, zones: {} })
  assert.deepEqual(offeredChoices(kept, { adult: true, abyss: false }).zones, { 'nsfw-f': 'only' })
  assert.deepEqual(offeredChoices(kept, { adult: true, abyss: true }).zones, kept.zones)
  // 18+ follows the 打码 switch; 深渊区 is blurred whatever it says, until tapped.
  const night = { id: 'n', rating: '18', zone: 'nsfw-m' }
  const deep = { id: 'd', rating: '18', zone: 'abyss' }
  assert.equal(thumbBlurred(night, { blur18: false }), false)
  assert.equal(thumbBlurred(night, { blur18: true }), true)
  assert.equal(thumbBlurred(deep, { blur18: false }), true)
  assert.equal(thumbBlurred(deep, { blur18: false }, new Set(['d'])), false, 'tapped')
  assert.equal(thumbBlurred({ id: 's', rating: 'all', zone: 'sfw' }, { blur18: true }), false)
  assert.equal(isSealed({ id: 'd', sealed: 'abyss' }), true)
})

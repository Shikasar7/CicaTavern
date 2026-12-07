import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { createGenrePacks, genreRoutes } from '../server/genre-packs.mjs'
import { createStore, readJsonFile } from '../server/store.mjs'
import { GENRE_ABOUT_MAX, GENRE_FORMAT, GENRE_NAME_MAX, cleanGenrePack } from '../web/shared/genre-packs.js'
import { BOND_POINTS_MOST, MAX_FORMS, MAX_FORM_OWNERS } from '../web/shared/game/growth.js'
import { cleanRulebook } from '../web/shared/game/sheet.js'

const genre = (pack, extra = {}) => ({ format: GENRE_FORMAT, version: 1, name: '远征', pack, ...extra })

test('genre packs keep only rulebook settings, with the rulebook limits', () => {
  const longSkill = '剑'.repeat(50)
  const skills = { [longSkill]: 'strike', bad: 'not-a-kind', inherited: 'constructor', ...Object.fromEntries(Array.from({ length: 60 }, (_, index) => [`技能${index}`, 'heal'])) }
  const typeNames = ['火'.repeat(10), '水', ...Array.from({ length: 8 }, (_, index) => `类${index}`)]
  const types = Object.fromEntries(typeNames.map(type => [type, [type, '水', '无效']]))
  const chain = Array.from({ length: MAX_FORMS + 2 }, (_, index) => ({ name: `${index}${'形'.repeat(30)}`, at: { level: 150, extra: 1 }, note: '不是形态字段' }))
  const forms = { 玩家: chain, ...Object.fromEntries(Array.from({ length: MAX_FORM_OWNERS }, (_, index) => [`同伴${index}`, chain])) }
  const growth = { level: 'rich', bondPoints: 999, raise: true, slabName: '册'.repeat(12), points: false, extra: true }
  const raw = { energyName: '  ' + '能'.repeat(10), words: { bag: '包'.repeat(10), unknown: '忽略' }, skills, types, forms, growth, look: 'ink', lead: 'command', tame: true, level: 'full', sanity: true, private: true }
  const clean = cleanGenrePack(genre(raw, { name: '  ' + '远'.repeat(100), about: '  ' + '征'.repeat(700), author: '忽略' }))
  assert.deepEqual(Object.keys(clean), ['format', 'version', 'name', 'about', 'pack'])
  assert.equal(clean.name.length, GENRE_NAME_MAX)
  assert.equal(clean.about.length, GENRE_ABOUT_MAX)
  const book = cleanRulebook(raw)
  const { pack } = clean
  assert.equal(pack.energyName, book.energyName)
  assert.deepEqual(pack.words, book.words)
  assert.equal(Object.keys(pack.skills).length, 40)
  assert.equal(pack.skills[longSkill.slice(0, 40)], 'strike')
  assert.equal(pack.skills.bad, undefined)
  assert.equal(pack.skills.inherited, undefined)
  assert.deepEqual(pack.types, book.types)
  assert.equal(Object.keys(pack.types).length, 8)
  assert.deepEqual(pack.forms, book.forms)
  assert.equal(Object.keys(pack.forms).length, MAX_FORM_OWNERS)
  assert.equal(pack.forms['@player'].length, MAX_FORMS)
  assert.deepEqual(pack.forms['@player'][1].at, { level: 99 })
  assert.deepEqual(pack.growth, { level: 'rich', points: false, raise: true, slabName: '册'.repeat(8), bondPoints: BOND_POINTS_MOST })
  assert.deepEqual([pack.look, pack.lead, pack.tame, pack.level, pack.sanity], ['ink', 'command', true, 'full', true])
  assert.equal(pack.private, undefined)
  assert.deepEqual(cleanGenrePack(clean), clean)
})

test('empty or unrecognized packs are rejected, but explicit off settings are usable', () => {
  assert.equal(cleanGenrePack(null), null)
  assert.equal(cleanGenrePack(genre({}, { about: '只有说明' })), null)
  assert.equal(cleanGenrePack(genre({ energyName: '  ' })), null)
  assert.equal(cleanGenrePack(genre({ level: 'custom', look: 'other', lead: 'other', sanity: 1, tame: 'true', types: { 火: [] }, forms: { 玩家: [{ name: '一个' }] }, skills: { 某招: 'toString' }, words: { other: '忽略' }, growth: { other: true } })), null)
  assert.equal(cleanGenrePack(genre({ sanity: true }, { version: 2 })), null)
  assert.equal(cleanGenrePack(genre({ sanity: true }, { format: 'other' })), null)
  assert.equal(cleanGenrePack(genre({ sanity: true }, { name: ' ' })), null)
  const off = { energyName: '', words: {}, lead: 'self', tame: false, growth: { level: 'off' }, level: 'off', sanity: false }
  assert.deepEqual(cleanGenrePack(genre(off)).pack, off)
  assert.deepEqual(cleanGenrePack(genre({ growth: { rankSkills: true } })).pack.growth, { rankSkills: true })
})

async function setup(context) {
  const root = await mkdtemp(path.join(tmpdir(), 'cicatavern-genre-'))
  context.after(() => rm(root, { recursive: true, force: true }))
  const store = createStore(root)
  return { root, store, packs: createGenrePacks(store) }
}

test('save, list, rename, export, import, and delete persist across instances', async context => {
  const { root, store, packs } = await setup(context)
  assert.deepEqual(await packs.list(), [])
  await assert.rejects(packs.save({ name: '空题材包', pack: {} }), { status: 400 })
  const saved = await packs.save({ name: ' 舰桥 ', about: ' 组队远征 ', pack: { level: 'full', lead: 'command', about: '忽略' } })
  assert.equal(saved.name, '舰桥')
  assert.equal(saved.about, '组队远征')
  assert.ok(Number.isFinite(Date.parse(saved.createdAt)))
  assert.equal(cleanRulebook({ theme: `user:${saved.id}` }).theme, `user:${saved.id}`)
  assert.deepEqual(await readJsonFile(path.join(root, 'genre-packs.json'), null), [saved])
  assert.deepEqual(await createGenrePacks(store).list(), [saved])

  await assert.rejects(packs.rename(saved.id, ' '), { status: 400 })
  const renamed = await packs.rename(saved.id, ' 月球基地 ')
  assert.deepEqual(renamed, { ...saved, name: '月球基地' })
  assert.deepEqual(await packs.get(saved.id), renamed)
  const file = await packs.fileOf(saved.id)
  assert.deepEqual(file, genre({ level: 'full', lead: 'command' }, { name: '月球基地', about: saved.about }))
  const imported = await packs.importJson(`\uFEFF${JSON.stringify(file)}`)
  assert.notEqual(imported.id, saved.id)
  assert.deepEqual(await packs.fileOf(imported.id), file)
  assert.equal((await packs.importJson(file, '副本')).name, '副本')
  await assert.rejects(packs.importJson('{'), { status: 400 })
  await assert.rejects(packs.importJson({ ...file, version: 2 }), { status: 400 })

  await packs.remove(saved.id)
  assert.deepEqual((await packs.list()).map(item => item.name), ['月球基地', '副本'])
  await assert.rejects(packs.get(saved.id), { status: 404 })
  await assert.rejects(packs.remove(saved.id), { status: 404 })
  await assert.rejects(packs.fileOf(saved.id), { status: 404 })
})

test('the 200-pack limit holds for concurrent saves and imports', async context => {
  const { packs } = await setup(context)
  const file = genre({ sanity: false })
  const results = await Promise.allSettled(Array.from({ length: 202 }, (_, index) => index % 2 ? packs.importJson(file) : packs.save(file)))
  const kept = await packs.list()
  assert.equal(kept.length, 200)
  assert.equal(new Set(kept.map(item => item.id)).size, 200)
  assert.deepEqual(results.filter(result => result.status === 'rejected').map(result => result.reason.status), [409, 409])
  await packs.remove(kept[0].id)
  await packs.importJson(file)
  assert.equal((await packs.list()).length, 200)
})

test('genre routes use the http route table contract', async context => {
  const { packs } = await setup(context)
  const routes = genreRoutes(packs)
  const call = async (method, url, body) => {
    for (const [verb, pattern, handler] of routes) {
      const match = pattern.exec(url)
      if (verb === method && match) return handler(match.slice(1), body)
    }
    assert.fail(`${method} ${url} did not match`)
  }
  const base = '/api/genre-packs'
  const file = genre({ look: 'ink' }, { about: '' })
  const saved = await call('POST', base, file)
  assert.deepEqual(await call('GET', `${base}/${saved.id}/file`), file)
  assert.equal((await call('PUT', `${base}/${saved.id}`, { name: '新版' })).name, '新版')
  await call('POST', `${base}/import`, { json: file })
  await call('DELETE', `${base}/${saved.id}`)
  assert.deepEqual((await call('GET', base)).map(item => item.name), [file.name])
})

// 变量规则: a card's MVU schema run in a sandbox of its own, only for cards that have one.
import { test, before, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { initTemplates } from '../server/template.mjs'
import { closeSchema, helperScriptsOf, keepToSchema, onSchemaProblem, schemaSandboxOpen, schemaScript } from '../server/schema.mjs'

const IMPORT = "import { registerMvuSchema } from 'https://testingcf.jsdelivr.net/gh/StageDog/tavern_resource/dist/util/mvu_zod.js';"
const SCHEMA = `${IMPORT}
export const Schema = z.object({
  世界: z.object({ 冷却: z.coerce.number().catch(0).transform(v => _.clamp(v, 0, 15)).prefault(0) }).prefault({}),
  主角: z.object({
    生命: z.coerce.number().transform(v => (isNaN(v) ? 100 : _.clamp(v, 0, 100))).prefault(100),
    背包: z.record(z.string(), z.object({ 数量: z.coerce.number().prefault(1) })).prefault({}).transform(data => _.pickBy(data, ({ 数量 }) => 数量 > 0)),
  }).prefault({}),
  记录: z.record(z.string(), z.string()).prefault({}).transform(data => _(data).entries().takeRight(2).fromPairs().value()),
});
$(() => { registerMvuSchema(Schema); });`

let problems = []
before(async () => {
  await initTemplates()
  onSchemaProblem(message => problems.push(message))
})
afterEach(() => {
  closeSchema()
  problems = []
})

test('the shapes cards carry their helper scripts in', () => {
  const script = { name: 'Zod', content: SCHEMA, enabled: true }
  assert.deepEqual(helperScriptsOf({ tavern_helper: { scripts: [script] } }), [script])
  assert.deepEqual(helperScriptsOf({ tavern_helper: [['scripts', [script]], ['variables', {}]] }), [script])
  assert.deepEqual(helperScriptsOf({ TavernHelper_scripts: [{ type: 'script', value: script }] }), [script])
  assert.deepEqual(helperScriptsOf({}), [])
  assert.deepEqual(helperScriptsOf(null), [])
  // In a folder, as Tavern Helper keeps them: the scripts come out of it; a folder switched off switches them off.
  const other = { type: 'script', name: '悬浮球', content: 'x', enabled: true }
  assert.deepEqual(helperScriptsOf({ tavern_helper: { scripts: [{ type: 'folder', name: '工具', scripts: [script, other] }] } }), [script, other])
  assert.deepEqual(helperScriptsOf({ tavern_helper: { scripts: [{ type: 'folder', name: '工具', enabled: false, scripts: [other] }, script] } }), [{ ...other, enabled: false }, script])
  assert.equal(schemaScript({ tavern_helper: { scripts: [{ type: 'folder', name: 'MVU', scripts: [script] }] } }), SCHEMA, 'a schema in a folder is kept to')
})

test('the schema script is the enabled one that registers a schema', () => {
  const other = { name: 'MVU', content: "import 'https://example.test/mvu.js'", enabled: true }
  assert.equal(schemaScript({ tavern_helper: { scripts: [other, { name: 'Zod', content: SCHEMA, enabled: true }] } }), SCHEMA)
  assert.equal(schemaScript({ tavern_helper: { scripts: [other, { name: 'Zod', content: SCHEMA, enabled: false }] } }), '')
  assert.equal(schemaScript({ tavern_helper: { scripts: [other] } }), '')
})

// A card's whole program with its schema inside (魂穿古代当神豪): it listens for the page going and waits for MVU first,
// imports the registrar from where it lives, and goes on to the page after registering (which fails here).
const PROGRAM = `
window.addEventListener('pagehide', () => {}, { once: true })
const REGISTER = 'https://testingcf.jsdelivr.net/gh/StageDog/tavern_resource@a796a5d/dist/util/mvu_zod.js'
async function start() {
  if (typeof waitGlobalInitialized !== 'function' || typeof z !== 'object') throw new Error('not ready')
  await waitGlobalInitialized('Mvu')
  const provider = await import(REGISTER)
  provider.registerMvuSchema(z.object({
    钱: z.discriminatedUnion('kind', [z.object({ kind: z.literal('cash'), 文: z.number().prefault(0) }), z.object({ kind: z.literal('note') })]).prefault({ kind: 'cash' }),
    坐标: z.tuple([z.number(), z.number()]).catch([0, 0]),
  }))
  parent.document.querySelector('#chat').append('界面')
}
start().catch(() => {})
`

test("a schema inside a card's whole program is read: what it does on the page before it registers passes", () => {
  assert.equal(schemaScript({ tavern_helper: { scripts: [{ name: '运行与界面', content: PROGRAM, enabled: true }] } }), PROGRAM)
  const { state, problem } = keepToSchema(PROGRAM, { 坐标: [1] })
  assert.equal(problem, undefined)
  assert.deepEqual(state, { 钱: { kind: 'cash', 文: 0 }, 坐标: [0, 0] })
  assert.deepEqual(problems, [])
})

test('a card without a schema loads nothing and gets its state back as it was', () => {
  const state = { 生命: 999 }
  assert.deepEqual(keepToSchema('', state), { state })
  assert.equal(schemaSandboxOpen(), false)
})

test('numbers are held to their range, bad ones replaced, missing fields filled, lists trimmed, unknown keys inside dropped', () => {
  const { state: out, problem } = keepToSchema(SCHEMA, {
    主角: { 生命: 180, 背包: { 灵石: { 数量: 0 }, 丹药: { 数量: 2 } } },
    记录: { a: '1', b: '2', c: '3' },
    世界: { 冷却: 99, 多余: 1 },
  })
  assert.equal(problem, undefined)
  assert.deepEqual(out, { 世界: { 冷却: 15 }, 主角: { 生命: 100, 背包: { 丹药: { 数量: 2 } } }, 记录: { b: '2', c: '3' } })
  assert.deepEqual(keepToSchema(SCHEMA, {}).state, { 世界: { 冷却: 0 }, 主角: { 生命: 100, 背包: {} }, 记录: {} })
  assert.deepEqual(problems, [])
  assert.deepEqual(keepToSchema(SCHEMA, out).state, out, 'running it twice changes nothing')
})

test('variables at the top the rules do not name go round them as they are when kept: a lorebook attached beside the card', () => {
  const extra = { 金手指: { 等级: 3, 技能: ['看破'] }, 积分: 120 }
  const keep = Object.keys(extra)
  // One the model got wrong (主角信息) is not kept: the rules drop it, as in SillyTavern.
  const { state: out, problem } = keepToSchema(SCHEMA, { 主角: { 生命: 180 }, 主角信息: { 生命: 5 }, ...extra }, keep)
  assert.equal(problem, undefined)
  assert.deepEqual(out, { 世界: { 冷却: 0 }, 主角: { 生命: 100, 背包: {} }, 记录: {}, ...extra })
  assert.deepEqual(keepToSchema(SCHEMA, { ...extra }).state, { 世界: { 冷却: 0 }, 主角: { 生命: 100, 背包: {} }, 记录: {} }, 'none kept unless asked')
  // Strict rules, and rules wrapped at the top (prefault, a transform): the same.
  for (const top of ['z.object({ 名字: z.string() }).strict()', "z.object({ 名字: z.string().prefault('无名') }).prefault({}).transform(v => ({ ...v, 名字: v.名字.trim() }))"]) {
    closeSchema()
    const source = `${IMPORT}
export const Schema = ${top};
$(() => { registerMvuSchema(Schema); });`
    const kept = keepToSchema(source, { 名字: ' 阿青 ', ...extra }, keep)
    assert.equal(kept.problem, undefined, top)
    assert.deepEqual(kept.state, { 名字: top.includes('trim') ? '阿青' : ' 阿青 ', ...extra }, top)
  }
  // What the rules write at the top themselves stays theirs, though the chat had it from the turn before.
  closeSchema()
  const totals = `${IMPORT}
export const Schema = z.object({ 物品: z.array(z.string()).prefault([]) }).transform(data => ({ ...data, 数: data.物品.length }));
$(() => { registerMvuSchema(Schema); });`
  assert.deepEqual(keepToSchema(totals, { 物品: ['剑', '盾'], 数: 1 }, ['数']).state, { 物品: ['剑', '盾'], 数: 2 })
  // Rules that keep what they do not name anyway (passthrough) are left to do so.
  closeSchema()
  const loose = `${IMPORT}
export const Schema = z.object({ 名字: z.string() }).passthrough();
$(() => { registerMvuSchema(Schema); });`
  assert.deepEqual(keepToSchema(loose, { 名字: 'a', ...extra }, keep).state, { 名字: 'a', ...extra })
  assert.deepEqual(problems, [])
})

test('a state the schema rejects stays as it was, and says so', () => {
  const strict = `${IMPORT}\nexport const Schema = z.object({ 名字: z.string() });\n$(() => { registerMvuSchema(Schema); });`
  const state = { 名字: 3 }
  const kept = keepToSchema(strict, state)
  assert.equal(kept.state, state)
  assert.match(kept.problem, /名字/)
  assert.equal(problems.length, 1)
})

test('a script that cannot run leaves the state alone: an unknown import, a page it reaches for, none registered', () => {
  const state = { a: 1 }
  for (const source of [
    `import x from 'https://example.test/other.js';\n${SCHEMA}`,
    `${IMPORT}\ndocument.body.remove();\nregisterMvuSchema(z.object({}));`,
    `${IMPORT}\nconst Schema = z.object({});`,
  ]) {
    problems = []
    assert.deepEqual(keepToSchema(source, state), { state }, 'the card\'s fault, not this turn\'s')
    assert.equal(problems.length, 1)
    closeSchema()
  }
})

test('the script has no way out of the sandbox', () => {
  const probe = `${IMPORT}
export const Schema = z.object({ seen: z.string().prefault('') }).transform(() => ({ seen: [typeof fetch, typeof process, typeof require, typeof XMLHttpRequest].join() }));
$(() => { registerMvuSchema(Schema); });`
  assert.equal(keepToSchema(probe, {}).state.seen, 'undefined,undefined,undefined,undefined')
})

test('a schema that never ends is cut off, and the state stays', () => {
  const stuck = `${IMPORT}\nexport const Schema = z.object({}).transform(() => { for (;;); });\n$(() => { registerMvuSchema(Schema); });`
  const state = { a: 1 }
  const kept = keepToSchema(stuck, state)
  assert.equal(kept.state, state)
  assert.ok(kept.problem)
  assert.equal(problems.length, 1)
  assert.equal(schemaSandboxOpen(), false, 'a sandbox stopped midway does not stay')
})

test('the sandbox is kept for the card in play and replaced for another', () => {
  keepToSchema(SCHEMA, {})
  assert.equal(schemaSandboxOpen(), true)
  const other = `${IMPORT}\nexport const Schema = z.object({ b: z.number().prefault(2) });\n$(() => { registerMvuSchema(Schema); });`
  assert.deepEqual(keepToSchema(other, {}).state, { b: 2 })
  closeSchema()
  assert.equal(schemaSandboxOpen(), false)
})

test("a schema finds the lodash card scripts get (a transform's _.cloneDeep)", () => {
  const cloning = `${IMPORT}\nexport const Schema = z.object({ 物品: z.array(z.string()).prefault([]) }).transform(data => _.cloneDeep({ ...data, 数: _.sumBy([{ n: 1 }, { n: 2 }], 'n') }));\n$(() => { registerMvuSchema(Schema); });`
  assert.deepEqual(keepToSchema(cloning, { 物品: ['剑'] }).state, { 物品: ['剑'], 数: 3 })
  assert.deepEqual(problems, [])
})

test("a schema finds the browser's structuredClone: a deep copy, its Dates, Maps, Sets and loops kept (魂穿古代当神豪)", () => {
  const cloning = `${IMPORT}
const clone = value => structuredClone(value);
export const Schema = z.object({ 人物: z.record(z.string(), z.object({ 在场: z.boolean().prefault(false) })).prefault({}) }).transform(data => {
  const copy = clone(data);
  copy.人物.林婉清 = { ...copy.人物.林婉清, 在场: true };
  const odd = { when: new Date(0), map: new Map([['a', [1]]]), set: new Set([2]) };
  odd.self = odd;
  const again = structuredClone(odd);
  let fn = 'copied';
  try { structuredClone({ f() {} }) } catch { fn = 'refused' }
  return { ...copy, 原样: data.人物.林婉清.在场, 查: [again.when.getTime(), again.map.get('a')[0], again.set.has(2), again.self === again, again.map.get('a') !== odd.map.get('a'), fn].join() };
});
$(() => { registerMvuSchema(Schema); });`
  assert.deepEqual(keepToSchema(cloning, { 人物: { 林婉清: {} } }).state, { 人物: { 林婉清: { 在场: true } }, 原样: false, 查: '0,1,true,true,true,refused' })
  assert.deepEqual(problems, [])
})

test('a schema pasted as its TypeScript source runs with the types taken out (沈念念 v1.0)', () => {
  const typed = `${IMPORT}
const 数值 = (min: number, max: number, init: number) =>
  z.coerce.number().transform(value => _.clamp(value, min, max)).prefault(init);
interface Unused { a: string }
export const Schema = z.object({ 好感: 数值(0, 100, 10) as any });
$(() => { registerMvuSchema(Schema); });`
  assert.deepEqual(keepToSchema(typed, { 好感: 250 }).state, { 好感: 100 })
  assert.deepEqual(problems, [])
})

test('a schema that keeps throwing is left alone for the run; one that only rejects a state is not', () => {
  const throwing = `${IMPORT}\nexport const Schema = z.object({}).transform(() => { throw new Error('坏了') });\n$(() => { registerMvuSchema(Schema); });`
  for (let i = 0; i < 3; i++) assert.equal(keepToSchema(throwing, { a: i }).problem, '坏了')
  assert.match(problems.at(-1), /连续 3 次/)
  const state = { a: 9 }
  assert.deepEqual(keepToSchema(throwing, state), { state }, 'not run again: no problem said, the state as it was')
  assert.equal(problems.length, 3)
  // Rejecting states is the schema doing its job, however often.
  const strict = `${IMPORT}\nexport const Schema = z.object({ n: z.number() });\n$(() => { registerMvuSchema(Schema); });`
  for (let i = 0; i < 4; i++) assert.ok(keepToSchema(strict, { n: 'x' }).problem)
  assert.deepEqual(keepToSchema(strict, { n: 1 }).state, { n: 1 })
})

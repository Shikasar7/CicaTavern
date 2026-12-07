// What a card's code finds of a browser in the server's sandboxes (sandbox-web.mjs): in QuickJS by itself, and in the
// templates and the 变量规则 that put it in.
import { test, before, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { shouldInterruptAfterDeadline } from 'quickjs-emscripten'
import { initTemplates, sandboxEngine, templateSession } from '../server/template.mjs'
import { closeSchema, keepToSchema } from '../server/schema.mjs'
import { browserBasics } from '../server/sandbox-web.mjs'

before(() => initTemplates())
afterEach(() => closeSchema())

/** `code`'s value (JSON-able) in a fresh QuickJS context with the browser basics in; its pending jobs run first. */
function inSandbox(code) {
  const runtime = sandboxEngine().newRuntime()
  runtime.setInterruptHandler(shouldInterruptAfterDeadline(Date.now() + 5000))
  const vm = runtime.newContext()
  try {
    const setup = vm.evalCode(`;(${browserBasics})(); globalThis.__out = undefined;`)
    if (setup.error) throw new Error(JSON.stringify(vm.dump(setup.error)))
    setup.value.dispose()
    const result = vm.evalCode(`(async () => { ${code} })().then(v => { globalThis.__out = JSON.stringify(v) }, e => { globalThis.__out = JSON.stringify({ threw: e.name + ': ' + e.message }) })`)
    if (result.error) throw new Error(JSON.stringify(vm.dump(result.error)))
    result.value.dispose()
    for (let i = 0; i < 1000 && runtime.hasPendingJob(); i++) runtime.executePendingJobs()
    const out = vm.getProp(vm.global, '__out')
    const text = vm.dump(out)
    out.dispose()
    return text === undefined ? undefined : JSON.parse(text)
  } finally {
    vm.dispose()
    runtime.dispose()
  }
}

test('structuredClone: a deep copy that keeps Dates, Maps, Sets, typed arrays and loops, and refuses a function', () => {
  assert.deepEqual(inSandbox(`
    const odd = { when: new Date(5), map: new Map([['a', [1]]]), set: new Set([2]), bytes: new Uint8Array([7, 8]), list: [{ n: 1 }] };
    odd.self = odd;
    const copy = structuredClone(odd);
    let refused = '';
    try { structuredClone({ f() {} }) } catch (e) { refused = e.name }
    return [copy.when.getTime(), copy.when !== odd.when, copy.map.get('a')[0], copy.map.get('a') !== odd.map.get('a'), copy.set.has(2), copy.bytes[1], copy.bytes !== odd.bytes, copy.self === copy, copy.list[0] !== odd.list[0], refused]`),
  [5, true, 1, true, true, 8, true, true, true, 'DataCloneError'])
})

test('timers run once the code in hand is done, sooner first; a timer that keeps setting itself again stops', () => {
  assert.deepEqual(inSandbox(`
    const seen = [];
    setTimeout(() => seen.push('late'), 50);
    setTimeout(() => seen.push('soon'), 0);
    const gone = setTimeout(() => seen.push('cleared'), 10);
    clearTimeout(gone);
    queueMicrotask(() => seen.push('micro'));
    seen.push('now');
    await new Promise(resolve => setTimeout(resolve, 100));
    let polls = 0;
    const poll = () => { polls += 1; setTimeout(poll, 0) };
    poll();
    await new Promise(resolve => setTimeout(resolve, 0));
    return [seen.join(','), typeof setInterval(() => {}, 10), typeof performance.now()]`),
  ['now,micro,soon,late', 'number', 'number'])
  // The poll above did not run the sandbox out of time: inSandbox came back.
  assert.ok(inSandbox(`let n = 0; const again = () => { n += 1; setTimeout(again, 100) }; again(); await null; return true`))
})

test('base64 and UTF-8 as a browser has them', () => {
  assert.deepEqual(inSandbox(`
    const bytes = new TextEncoder().encode('神豪€a');
    let bad = '';
    try { btoa('神') } catch (e) { bad = e.name }
    return [btoa('hello'), atob('aGVsbG8='), atob(btoa('\\xff\\x00')).length, bad, Array.from(bytes).length, new TextDecoder().decode(bytes), new TextDecoder().decode(new Uint8Array([0xff, 0x41]))]`),
  ['aGVsbG8=', 'hello', 2, 'InvalidCharacterError', 10, '神豪€a', '�A'])
})

test('crypto, URL and URLSearchParams: ids and addresses worked out, nothing fetched', () => {
  const [uuid, ...rest] = inSandbox(`
    const url = new URL('https://user@Example.com:443/a/b/../c?x=1&y=two%20words#top');
    url.searchParams.append('z', '3');
    const rel = new URL('../d?q=1', 'https://cdn.example.com/gh/x/y/z.js');
    const params = new URLSearchParams({ a: '1', b: 'x y' });
    return [crypto.randomUUID(), crypto.getRandomValues(new Uint8Array(4)).length, url.hostname, url.pathname, url.searchParams.get('y'), url.href, url.origin, rel.href, params.toString(), URL.canParse('nope')]`)
  assert.match(uuid, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
  assert.deepEqual(rest, [4, 'example.com', '/a/c', 'two words', 'https://user@example.com/a/c?x=1&y=two+words&z=3#top', 'https://example.com', 'https://cdn.example.com/gh/x/d?q=1', 'a=1&b=x+y', false])
})

test('numbers and dates written the way a browser in Chinese writes them; Intl as far as cards use it', () => {
  assert.deepEqual(inSandbox(`
    const d = new Date(2026, 11, 4, 8, 5, 9);
    return [(1234567.891).toLocaleString(), (1234567.891).toLocaleString('zh-CN', { maximumFractionDigits: 1 }), (0.256).toLocaleString('zh-CN', { style: 'percent' }), (-1200).toLocaleString('zh-CN', { minimumFractionDigits: 2 }),
      new Intl.NumberFormat('zh-CN', { style: 'currency', currency: 'CNY' }).format(1234.5), d.toLocaleDateString('zh-CN'), d.toLocaleTimeString('zh-CN'), d.toLocaleString('zh-CN'),
      new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: 'long', day: 'numeric' }).format(d), new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit' }).format(d),
      ['10', '9', '2'].sort(new Intl.Collator('zh', { numeric: true }).compare).join(), new Intl.RelativeTimeFormat('zh').format(-3, 'day')]`),
  ['1,234,567.891', '1,234,567.9', '26%', '-1,200.00', '¥1,234.50', '2026/12/4', '08:05:09', '2026/12/4 08:05:09', '2026年12月4日', '08:05', '2,9,10', '3天前'])
})

test('a template finds them (an EJS entry that formats money with toLocaleString)', () => {
  const session = templateSession({ names: { char: '小雪', user: '阿明' }, state: { 银两: 1234567 } })
  const out = session.render('<%= getvar("银两").toLocaleString() %>/<%= structuredClone({ a: [1] }).a[0] %>/<%= btoa("ok") %>')
  assert.ok(!out.error, out.error)
  assert.equal(out.text, '1,234,567/1/b2s=')
})

test('a schema finds them (a transform that copies with structuredClone and writes with Intl)', () => {
  const schema = `import { registerMvuSchema } from 'https://testingcf.jsdelivr.net/gh/StageDog/tavern_resource/dist/util/mvu_zod.js';
export const Schema = z.object({ 钱: z.coerce.number().prefault(0) }).transform(data => ({ ...structuredClone(data), 显示: new Intl.NumberFormat('zh-CN').format(data.钱), 编号: new URL('https://x.cn/p?id=7').searchParams.get('id') }));
$(() => { registerMvuSchema(Schema); });`
  const kept = keepToSchema(schema, { 钱: '98765' })
  assert.equal(kept.problem, undefined)
  assert.deepEqual(kept.state, { 钱: 98765, 显示: '98,765', 编号: '7' })
})

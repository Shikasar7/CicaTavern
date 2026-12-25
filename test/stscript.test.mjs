// STscript (web/stscript.js): what card interfaces send through triggerSlash.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Closure, parseScript, runScript, splitWords } from '../web/stscript.js'

/** A host that keeps chat and global variables, and notes what it was asked for. */
function host(known = {}) {
  const vars = new Map()
  const globals = new Map()
  const calls = []
  const skipped = []
  const toasts = []
  return {
    vars,
    globals,
    calls,
    skipped,
    toasts,
    getVar: key => vars.get(key),
    setVar: (key, value) => void vars.set(key, value),
    deleteVar: key => void vars.delete(key),
    getGlobal: key => globals.get(key),
    setGlobal: (key, value) => void globals.set(key, value),
    deleteGlobal: key => void globals.delete(key),
    macro: name => ({ user: '你', char: '林雪' })[name],
    toast: text => toasts.push(text),
    sleep: async () => {},
    unknown: name => skipped.push(name),
    command: async (name, args) => {
      if (!(name in known)) return undefined
      calls.push([name, args.text, args.named])
      return known[name](args)
    },
  }
}

test('stscript: commands, named arguments, quotes and the lenient pipe', () => {
  assert.deepEqual(parseScript('/send 你好|/trigger').map(c => [c.name, c.unnamed]), [['send', '你好'], ['trigger', null]])
  assert.deepEqual(parseScript('/setinput A|B 两个选项').map(c => [c.name, c.unnamed]), [['setinput', 'A|B 两个选项']], 'a | not before a command stays in the text')
  const [echo] = parseScript('/echo severity=warning title="提 示" 注意')
  assert.deepEqual([echo.named, echo.unnamed], [{ severity: 'warning', title: '提 示' }, '注意'])
  assert.deepEqual(parseScript('/sys [仙缘已定]\n**道号**: 测试 | /cut 0 | /trigger').map(c => [c.name, c.unnamed]), [
    ['sys', '[仙缘已定]\n**道号**: 测试'],
    ['cut', '0'],
    ['trigger', null],
  ])
  assert.equal(parseScript('/echo a \\| /b')[0].unnamed, 'a | /b', 'an escaped | is text')
  assert.deepEqual(parseScript('// 注释 | /echo hi').map(c => c.name), ['echo'], 'a comment is left out')
})

test('stscript: the pipe carries a result on, {{pipe}} and the unnamed argument it fills', async () => {
  const h = host()
  assert.equal(await runScript('/add 2 3 | /mul {{pipe}} 4', h), '20')
  assert.equal(await runScript('/pass 7 | /setvar key=n', h), '7')
  assert.equal(h.vars.get('n'), 7, 'a number stays one')
  assert.equal(await runScript('/getvar n | /add 1', h), '1', '/add 1 has its own argument: the pipe is not added')
  assert.equal(await runScript('/getvar n | /incvar n | /getvar n', h), '8')
})

test('stscript: chat and global variables, their macros, lists and objects', async () => {
  const h = host()
  await runScript('/setvar key=hp 100 | /addvar key=hp -30 | /setglobalvar key=round 3', h)
  assert.equal(h.vars.get('hp'), 70)
  assert.equal(h.globals.get('round'), 3)
  assert.equal(await runScript('/echo 生命 {{getvar::hp}}，第 {{getglobalvar::round}} 轮，{{user}} 与 {{char}}', h), '生命 70，第 3 轮，你 与 林雪')
  await runScript('/setvar key=bag ["剑"] | /addvar key=bag 丹药 | /setvar key=info index=名字 小雪', h)
  assert.deepEqual(h.vars.get('bag'), ['剑', '丹药'])
  assert.deepEqual(h.vars.get('info'), { 名字: '小雪' })
  assert.equal(await runScript('/getvar key=bag index=1', h), '丹药')
  assert.equal(await runScript('/len {{getvar::bag}}', h), '2')
  await runScript('/flushvar hp', h)
  assert.equal(h.vars.has('hp'), false)
  assert.equal(await runScript('/echo {{unknownmacro}}', h), '{{unknownmacro}}', 'a macro no one knows stays as written')
})

test('stscript: /if with else, rules and variable names; /while with its guard; /times with its index', async () => {
  const h = host()
  h.vars.set('gold', 50)
  assert.equal(await runScript('/if left=gold rule=gte right=30 {: /pass 买得起 :} else={: /pass 太贵 :}', h), '买得起')
  assert.equal(await runScript('/if left=gold rule=lt right=30 {: /pass 买得起 :} else={: /pass 太贵 :}', h), '太贵')
  assert.equal(await runScript('/if left={{getvar::gold}} right=50 {: /echo 正好 :}', h), '正好')
  assert.equal(await runScript('/if left=剑 rule=in right=铁剑与盾 {: /pass yes :}', h), 'yes')
  await runScript('/setvar key=i 0 | /while left=i rule=lt right=5 {: /incvar i :}', h)
  assert.equal(h.vars.get('i'), 5)
  await runScript('/setvar key=j 0 | /while left=1 right=1 {: /incvar j :}', h)
  assert.equal(h.vars.get('j'), 100, 'a loop that would not end stops at 100')
  assert.equal(await runScript('/setvar key=log 第 | /times 3 {: /addvar key=log {{timesIndex}} :} | /getvar log', h), '第012')
  assert.equal(await runScript('/times 5 {: /if left={{timesIndex}} right=2 {: /break 停在 2 :} :}', h), '停在 2')
})

test('stscript: scoped variables, closures in them, /run with arguments, /return and /abort', async () => {
  const h = host()
  assert.equal(await runScript('/let x 5 | /var x', h), '5')
  assert.equal(await runScript('/let greet {: /pass 你好，{{var::who}} :} | /run who=小雪 greet', h), '你好，小雪')
  assert.equal(await runScript('/let greet {: /pass 你好，{{var::who}} :} | /run greet who=阿青', h), '你好，阿青', 'the arguments after the name too')
  assert.equal(await runScript('/let f {: /return 早退 | /pass 不到这里 :} | /run f', h), '早退')
  assert.equal(await runScript('/echo 前 | /abort | /echo 后', h), '')
  assert.deepEqual(h.toasts, ['前'], '/abort stops the rest')
})

test('stscript: what the host knows goes to it; SillyTavern-only window commands are quiet; unknown ones are skipped and the rest runs', async () => {
  const h = host({ sys: () => '', trigger: () => '', cut: () => '' })
  const out = await runScript('/bg forest.jpg | /qr-set 我的按钮 | /sys 开局 | /cut 0 | /trigger | /echo done', h)
  assert.equal(out, 'done')
  assert.deepEqual(h.calls.map(c => [c[0], c[1]]), [['sys', '开局'], ['cut', '0'], ['trigger', '']])
  assert.deepEqual(h.skipped, ['qr-set'], '/bg is a window command, /qr-set unknown: neither stops the script')
})

/** The host with commands registered (web/slash-commands.js): name → { shape?, run(asked) }. */
function withRegistered(own, known) {
  const h = host(known)
  h.asked = []
  h.registered = name => (own[name] ? { args: [], split: false, count: 0, quotes: false, ...own[name].shape } : null)
  h.call = async (name, asked) => {
    h.asked.push([name, asked.given, asked.unnamed])
    return own[name].run?.(asked)
  }
  return h
}

test('stscript: a registered command gets its arguments as written, once each, and its answer is the pipe', async () => {
  const h = withRegistered({ own: { run: ({ given, unnamed }) => `${given.length}:${unnamed}` }, count: { run: () => 7 }, none: {} })
  assert.equal(await runScript('/pass 前 | /own maxCount=3 maxCount=4 Name="小 雪" 你好 {{pipe}} | /echo {{pipe}}', h), '3:你好 前')
  assert.deepEqual(h.asked, [['own', [['maxCount', '3'], ['maxCount', '4'], ['Name', '小 雪']], '你好 前']])
  assert.deepEqual(h.toasts, ['3:你好 前'])
  assert.equal(await runScript('/count | /add {{pipe}} 1', h), '8', 'a number is the pipe too')
  assert.equal(await runScript('/pass 前 | /none | /own', h), '0:', 'nothing answered is an empty pipe')
  // Its own unnamed argument, or the pipe where it has none; each macro is filled once.
  h.vars.set('n', 1)
  h.asked.length = 0
  await runScript('/own {{incvar::n}} "{{getvar::n}}"', h)
  assert.deepEqual([h.asked[0][2], h.vars.get('n')], ['2 "2"', 2])
})

test('stscript: a registered command gets a closure as its text, an argument in Chinese where it says so, and words where it wants them', async () => {
  const h = withRegistered({ own: { shape: { args: ['名字'] } }, words: { shape: { split: true } }, two: { shape: { split: true, count: 2 } }, raw: { shape: { quotes: true } } })
  await runScript('/own 名字=小雪 数量=3 then={: /echo {{pipe}} | /pass 1 :} {: /send 好 | /trigger :}', h)
  const [, given, unnamed] = h.asked[0]
  assert.deepEqual(given, [['名字', '小雪']], 'one it does not say it takes stays in the words, and those after it')
  assert.ok(Array.isArray(unnamed) && unnamed[0].startsWith('数量=3 then=') && unnamed[1] instanceof Closure)
  await runScript('/own then={: /echo {{pipe}} | /pass 1 :} {: /send 好 | /trigger :}', h)
  assert.equal(h.asked[1][1][0][1].source, '/echo {{pipe}} | /pass 1')
  assert.equal(h.asked[1][2].source, '/send 好 | /trigger')
  await runScript('/words 甲 "乙 丙" 丁\\"戊 | /two 甲 乙  丙 丁 | /raw "甲 乙" 丙', h)
  assert.deepEqual(h.asked.slice(2).map(one => one[2]), [['甲', '乙 丙', '丁"戊'], ['甲', '乙', '丙 丁'], '"甲 乙" 丙'])
  await runScript('/words 甲 "乙 丙" {: /pass 1 :}', h)
  assert.deepEqual(h.asked[5][2].map(one => one.source ?? one), ['甲', '乙 丙', '/pass 1'], 'the words before a closure too')
  assert.deepEqual(parseScript('/echo 名字=小雪')[0].unnamed, '名字=小雪')
  assert.deepEqual([splitWords(''), splitWords('  a  b '), splitWords('"未完')], [[], ['a', 'b'], ['未完']])
  // As SillyTavern counts: that many words, then the rest; with nothing written, one empty text.
  assert.deepEqual([splitWords('x this is a value', 1), splitWords('x "a value"', 1), splitWords('x', 1)], [['x', 'this is a value'], ['x', 'a value'], ['x']])
  h.asked.length = 0
  await runScript('/words | /pass 前 | /two', h)
  assert.deepEqual(h.asked.map(one => one[2]), [[''], ['前']])
})

test('stscript: after || a command is not given the result before it', async () => {
  const h = withRegistered({ own: { run: ({ unnamed }) => `<${unnamed}>` } })
  assert.equal(await runScript('/own 京城 || /own', h), '<>')
  assert.equal(await runScript('/own 京城||/own {{pipe}} | /own', h), '<<<京城>>>', '{{pipe}} still has it, and the next | hands on again')
  await runScript('/setvar key=a 1 || /pass', h)
  assert.equal(h.vars.get('a'), 1)
  assert.equal(await runScript('/own then={: /own 甲 || /# 注释 :} 乙 | /own', h), '<<乙>>')
  assert.equal(await runScript('/own 甲 || /# 注释 | /own', h), '<>', 'a comment between them is no command')
  assert.equal(await runScript('/pass A||B', h), 'A||B', 'not before a command, it is text')
})

test('stscript: a registered name goes before a window command that does nothing, inside a closure too', async () => {
  const h = withRegistered({ theme: { run: ({ unnamed }) => `换成${unnamed}` } })
  assert.equal(await runScript('/theme 深色', h), '换成深色')
  assert.equal(await runScript('/times 2 {: /theme {{timesIndex}} :}', h), '换成1')
  assert.equal(await runScript('/bg 雨夜', h), '')
})

test('stscript: another chat opened ends the script before its next command', async () => {
  let open = true
  const h = host({ gen: () => { open = false; return '写好了' }, sendas: () => '' })
  h.stopped = () => !open
  assert.equal(await runScript('/gen 写一段 | /setvar key=out | /sendas name=甲 {{pipe}}', h), '')
  assert.deepEqual([h.calls.map(call => call[0]), h.vars.size], [['gen'], 0])
})

test('stscript: math, random, text', async () => {
  const h = host()
  assert.equal(await runScript('/sub 10 3 2', h), '5')
  assert.equal(await runScript('/div 7 2', h), '3.5')
  assert.equal(await runScript('/div 1 0', h), '0')
  assert.equal(await runScript('/max 3 9 4', h), '9')
  assert.equal(await runScript('/round 2.6', h), '3')
  const roll = Number(await runScript('/rand from=1 to=6 round=round', h))
  assert.ok(Number.isInteger(roll) && roll >= 1 && roll <= 6)
  assert.equal(await runScript('/replace mode=literal pattern=猫 replacer=狗 我的猫', h), '我的狗')
  assert.equal(await runScript('/upper abc | /substr start=1', h), 'BC')
})

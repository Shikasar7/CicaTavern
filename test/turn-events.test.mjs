// Check the real producer literals and consumer fields; unrelated legacy JS is not opted in.
import ts from 'typescript'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { emitTurn } from '../server/turn-events.mjs'

const root = fileURLToPath(new URL('../',import.meta.url))
const inputs = ['server/turn-events.mjs','server/engine.mjs','server/http.mjs','web/app.js']
function walk(node, visit) {
  visit(node)
  ts.forEachChild(node,child=>walk(child,visit))
}

// Only the actual sink may be passed, in the documented argument slot. A member
// name such as cardScripts.emit is unrelated, but emit.call / emit.bind is not.
const slots = new Map([
  ['emitTurn', 0], ['engine.runTurn', 2], ['compactBeforeTurn', 3],
  ['quietWatch', 0], ['autoFill', 3], ['autoChoices', 3], ['turnCompactor', 1],
])
function checkSink(body, sink, file) {
  walk(body, n => {
    if (!ts.isIdentifier(n) || n.text !== sink) return
    const p = n.parent
    if (ts.isPropertyAccessExpression(p) && p.name === n) return
    if (ts.isVariableDeclaration(p) && p.name === n) return
    assert.ok(ts.isCallExpression(p) && p.arguments[slots.get(p.expression.getText(file))] === n,
      'bypassed stream: ' + p.getText(file).slice(0,100))
  })
}

function checkField(n, checker, file, parameter) {
  if (!ts.isPropertyAccessExpression(n) && !ts.isElementAccessExpression(n)) return
  // Follow simple const aliases too (const comp = event.compacted). Never
  // assume that an unrelated local named 'event' is the callback parameter.
  let base = n
  const visited = new Set()
  for (;;) {
    while (ts.isPropertyAccessExpression(base) || ts.isElementAccessExpression(base) ||
           ts.isNonNullExpression(base) || ts.isParenthesizedExpression(base)) base = base.expression
    if (!ts.isIdentifier(base)) return
    const symbol = checker.getSymbolAtLocation(base)
    if (symbol === checker.getSymbolAtLocation(parameter)) break
    const binding = symbol?.valueDeclaration
    if (!binding || visited.has(binding) || !ts.isVariableDeclaration(binding) ||
        !(binding.parent.flags & ts.NodeFlags.Const) || !binding.initializer) return
    visited.add(binding)
    base = binding.initializer
  }
  const type = checker.getNonNullableType(checker.getTypeAtLocation(n.expression))
  if (ts.isElementAccessExpression(n) && ts.isNumericLiteral(n.argumentExpression)) {
    assert.ok(type.getNumberIndexType(), 'invalid index ' + n.getText(file))
    return
  }
  const key = ts.isPropertyAccessExpression(n) ? n.name.text : n.argumentExpression.text
  assert.ok(key && type.getProperty(key), 'invalid field ' + n.getText(file) + ' on ' + checker.typeToString(type))
}

test('negative cases: indirect sends and invalid nested or scalar event fields', () => {
  for (const source of ['emit.call(null, {})','send.bind(null)','const alias = emit','quietWatch(0, emit)']) {
    const file = ts.createSourceFile('fixture.js',source,ts.ScriptTarget.Latest,true)
    assert.throws(() => checkSink(file, source.startsWith('send') ? 'send' : 'emit', file), /bypassed stream/)
  }
  const options = {target:ts.ScriptTarget.ES2022,strict:true,types:[],noEmit:true}
  const host = ts.createCompilerHost(options)
  const load = host.getSourceFile.bind(host)
  const source = 'function consume(event: {text:string,compacted?:{removedChars:number}}) { event.text.toFixed(); event.compacted?.removedChrzzz; event.compacted?.removedChars; const comp=event.compacted; comp?.removedChrzzz; }'
  host.getSourceFile = (file,...args) => file === 'fixture.ts' ? ts.createSourceFile(file,source,options.target,true) : load(file,...args)
  const program = ts.createProgram(['fixture.ts'], options, host)
  const file = program.getSourceFile('fixture.ts')
  const fn = file.statements[0]
  const verify = node => walk(node,n => checkField(n,program.getTypeChecker(),file,fn.parameters[0].name))
  assert.throws(() => verify(fn.body.statements[0]),/invalid field/)
  assert.throws(() => verify(fn.body.statements[1]),/invalid field/)
  verify(fn.body.statements[2])
  assert.throws(() => verify(fn.body.statements[4]), /invalid field/)
})

test('the story stream has one typed exit and every variant reaches the page', () => {
  const program = ts.createProgram(inputs.map(f=>root+f), {
    allowJs:true,checkJs:true,noEmit:true,noResolve:true,skipLibCheck:true,types:[],
    target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext,moduleResolution:ts.ModuleResolutionKind.Bundler,
  })
  const checker = program.getTypeChecker()
  const [boundary,engine,http,app] = inputs.map(f=>program.getSourceFile(root+f))
  const event = boundary.statements.find(s=>s.name?.text==='emitTurn').parameters[1]
  const variants = checker.getTypeAtLocation(event).types
  const names = variants.map(v=>checker.getTypeOfSymbolAtLocation(v.getProperty('type'),event).value).sort()
  assert.equal(names.length,24)
  const recorded = readFileSync(new URL('./fixtures/turn-shapes.txt',import.meta.url),'utf8').trim().split(/\r?\n/)
  assert.deepEqual([...new Set(recorded.map(line=>line.split(' ')[0]))].sort(),names)
  for (const line of recorded) {
    const [name, fields] = line.split(' ')
    const shape = variants.find(v=>checker.getTypeOfSymbolAtLocation(v.getProperty('type'),event).value===name)
    const keys = fields.split(',')
    for (const k of keys) assert.ok(shape.getProperty(k),line)
    for (const p of shape.getProperties()) if (!(p.flags & ts.SymbolFlags.Optional)) assert.ok(keys.includes(p.name),line)
  }
  const sent = new Set(), heard = new Set()
  for (const file of [engine,http,app]) {
    const checked = []
    walk(file, node=>{
      if (ts.isFunctionDeclaration(node) && ['streamTurn','autoFill','autoChoices','runTurn','quietWatch','compactBeforeTurn','turnCompactor'].includes(node.name?.text)) {
        const sink = file===engine?'emit':'send'
        checkSink(node.body, sink, file)
      }
      if (ts.isCallExpression(node) && node.expression.getText(file)==='emitTurn') {
        const literal=node.arguments[1]
        assert.ok(ts.isObjectLiteralExpression(literal))
        const kind=literal.properties.find(p=>p.name?.text==='type')?.initializer?.text
        assert.ok(names.includes(kind),kind)
        const variant=variants.find(v=>checker.getTypeOfSymbolAtLocation(v.getProperty('type'),event).value===kind)
        const keys=new Set(literal.properties.map(p=>p.name?.text))
        for(const field of variant.getProperties()) {
          if(field.flags & ts.SymbolFlags.Optional) continue
          if ((kind==='retrying' && ['attempt','of','wait'].includes(field.name)) || (kind==='lookup' && ['op','target'].includes(field.name))) {
            assert.ok(literal.properties.some(p=>ts.isSpreadAssignment(p) && p.expression.getText(file)===(kind==='retrying'?'info':'label')))
          } else assert.ok(keys.has(field.name),kind+'.'+field.name)
        }
        for(const k of keys) if(k) assert.ok(variant.getProperty(k),kind+'.'+k)
        sent.add(kind)
        checked.push(literal)
      }
      if(file===app && ts.isCallExpression(node) && node.expression.getText(file)==='stream') {
        const fn=node.arguments[2]
        assert.equal(checker.getTypeAtLocation(fn.parameters[0]).types?.length,24)
        walk(fn.body,n=>{
          if(ts.isBinaryExpression(n) && n.left.getText(file)==='event.type') heard.add(n.right.text)
          checkField(n, checker, file, fn.parameters[0].name)
        })
      }
    })
    if(checked.length) {
      const issues = program.getSemanticDiagnostics(file).filter(d=>checked.some(n=>d.start>=n.getStart(file) && d.start<n.end) && [2322,2345,2353,2741].includes(d.code))
      assert.deepEqual(issues.map(d=>ts.flattenDiagnosticMessageText(d.messageText,' ')),[])
    }
  }
  assert.deepEqual([...sent].sort(),names)
  assert.deepEqual([...heard].sort(),names)
})

test('the boundary preserves each event and repeated restarts in order', () => {
  const {events} = JSON.parse(readFileSync(new URL('./golden/plain.json',import.meta.url)))
  const replay = [...events,{type:'restart'},{type:'delta',text:'a'},{type:'restart'},{type:'delta',text:'b'}]
  const received=[]
  for(const e of replay) emitTurn(value=>received.push(value),e)
  assert.deepEqual(received,replay)
})

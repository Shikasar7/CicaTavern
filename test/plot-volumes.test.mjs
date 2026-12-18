// 卷 (2026-12-17): a plot split into volumes, each with as many scenes as a plot held before. What is kept, what a turn
// tells the model (the scene now and a line for each volume before it: not the book), what the guide is shown (one
// volume at a time), the map of one volume, and a plot never split staying as it was.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { changePlot, chatPlot } from '../server/plot.mjs'
import { cleanDraftInput, draftRequest, readDraft, scopeOf } from '../server/plot-draft.mjs'
import { applyMark, cleanPlot, linkScenes, MAX_SCENES, MAX_VOLUMES, mergeVolume, plotBlock, plotProblems, progressOn, sceneOf, scenesIn, startProgress, volumeEnd, volumeOf, volumePart, volumesOf, volumeStart } from '../web/shared/plot.js'
import { plotFromPassages } from '../web/shared/plot-import.js'
import { foldVolumes, layoutMap } from '../web/shared/plot-map.js'

/** A book of `volumes` volumes, `each` scenes in each, one after another; the last scene of the last is the ending. */
function book(volumes, each, { summaries = true } = {}) {
  const scenes = []
  for (let v = 1; v <= volumes; v++) {
    for (let n = 1; n <= each; n++) {
      const last = v === volumes && n === each
      const next = n < each ? `v${v}s${n + 1}` : `v${v + 1}s1`
      scenes.push({ id: `v${v}s${n}`, volume: `v${v}`, title: `第${v}卷第${n}幕`, what: `第${v}卷第${n}幕要发生的事。`.repeat(4), points: ['甲', '乙'], done: '说完了', minTurns: 1, exits: last ? [] : [{ to: next }], ending: last ? { kind: 'good', text: '收场' } : null })
    }
  }
  return cleanPlot({ id: 'long', name: '长篇', summary: '一路走到京城', scenes, volumes: Array.from({ length: volumes }, (_, i) => ({ id: `v${i + 1}`, name: `卷${i + 1}`, summary: summaries ? `卷${i + 1}的梗概。`.repeat(30) : '' })) })
}

test('a plot never split is kept as it was: no volumes, no volume on its scenes, 120 scenes at most', () => {
  const raw = { id: 'old', name: '旧剧本', scenes: Array.from({ length: 130 }, (_, i) => ({ id: `s${i + 1}`, title: `幕${i + 1}`, exits: i < 129 ? [{ to: `s${i + 2}` }] : [], ending: i === 129 ? { kind: 'good' } : null })) }
  const plot = cleanPlot(raw)
  assert.equal(plot.scenes.length, MAX_SCENES)
  assert.equal('volumes' in plot, false)
  assert.ok(plot.scenes.every(scene => !('volume' in scene)))
  assert.deepEqual(volumesOf(plot), [{ id: '', name: '', summary: '' }])
  assert.equal(volumeOf(plot, 's5'), '')
  assert.equal(scenesIn(plot, '').length, MAX_SCENES)
  // Cleaned again, the same.
  assert.deepEqual(cleanPlot(plot), plot)
  // And nothing of volumes in what the turn is told.
  assert.doesNotMatch(plotBlock(plot, startProgress(plot)).text, /卷/)
})

test('volumes: each holds as many scenes as a plot did, eight at most; scenes go by volume, strays to the first', () => {
  const plot = book(3, MAX_SCENES)
  assert.equal(plot.scenes.length, 3 * MAX_SCENES)
  assert.deepEqual(plot.volumes.map(volume => volume.id), ['v1', 'v2', 'v3'])
  assert.equal(scenesIn(plot, 'v2').length, MAX_SCENES)
  assert.equal(plotProblems(plot).blocking.length, 0)
  // One more than a volume holds is dropped from that volume alone.
  const over = cleanPlot({ ...plot, scenes: [...plot.scenes, { id: 'extra', volume: 'v2', title: '多的' }, { id: 'stray', volume: 'nowhere', title: '没卷的' }] })
  assert.equal(sceneOf(over, 'extra'), null)
  assert.equal(scenesIn(over, 'v2').length, MAX_SCENES)
  assert.equal(sceneOf(over, 'stray'), null, 'the first volume is full too')
  // Scenes out of order are kept together by volume; one that names no volume is the first one's.
  const mixed = cleanPlot({ volumes: [{ id: 'a', name: '上' }, { id: 'b', name: '下' }], scenes: [{ id: 'b1', volume: 'b', ending: {} }, { id: 'a1', exits: [{ to: 'b1' }] }] })
  assert.deepEqual(mixed.scenes.map(scene => [scene.id, scene.volume]), [['a1', 'a'], ['b1', 'b']])
  assert.equal(mixed.start, 'a1')
  // No more than MAX_VOLUMES; a volume with no scene goes; a lone one that says nothing is no volume at all.
  const many = cleanPlot({ volumes: Array.from({ length: 12 }, (_, i) => ({ id: `v${i}` })), scenes: Array.from({ length: 12 }, (_, i) => ({ id: `s${i}`, volume: `v${i}` })) })
  assert.equal(many.volumes.length, MAX_VOLUMES)
  assert.equal(many.volumes[1].name, '第 2 卷')
  assert.equal(cleanPlot({ volumes: [{ id: 'a' }, { id: 'b' }], scenes: [{ id: 's1', volume: 'a' }] }).volumes, undefined)
  assert.equal(cleanPlot({ volumes: [{ id: 'a', summary: '有梗概' }], scenes: [{ id: 's1' }] }).volumes.length, 1)
})

test('what a turn tells the model does not grow with the book: the scene now and a line for each volume before it', () => {
  const one = book(1, 40)
  const eight = book(MAX_VOLUMES, MAX_SCENES)
  assert.equal(eight.scenes.length, MAX_VOLUMES * MAX_SCENES)
  // In the last volume, everything before it walked.
  const at = `v${MAX_VOLUMES}s60`
  const progress = { of: eight.id, at, ticks: [], turns: 1, seen: eight.scenes.slice(0, eight.scenes.findIndex(scene => scene.id === at)).map(scene => scene.id), astray: 0 }
  const block = plotBlock(eight, progress).text
  const small = plotBlock(one, { of: one.id, at: 'v1s30', ticks: [], turns: 1, seen: one.scenes.slice(0, 29).map(scene => scene.id), astray: 0 }).text
  assert.match(block, /这本剧本分 8 卷，现在是第 8 卷「卷8」/)
  assert.match(block, /第 7 卷「卷7」：(卷7的梗概。){30}\n/, 'the volume just left, whole')
  assert.match(block, /第 1 卷「卷1」：.{100}…\n/, 'those further back cut short')
  assert.doesNotMatch(block, /第1卷第5幕|第7卷第3幕/, 'no scene of the volumes before')
  assert.ok(block.length - small.length < 1500, `${block.length} against ${small.length}`)
  assert.ok(block.length < 3500, String(block.length))
  // The first volume of eight is told nothing of those ahead.
  const first = plotBlock(eight, startProgress(eight)).text
  assert.match(first, /现在是第 1 卷/)
  assert.doesNotMatch(first, /卷2|前面各卷/)
  // A volume with no summary: the scenes of it the story walked, the last few.
  const bare = book(2, 10, { summaries: false })
  const told = plotBlock(bare, { of: bare.id, at: 'v2s2', ticks: [], turns: 0, seen: bare.scenes.slice(0, 11).map(scene => scene.id), astray: 0 }).text
  assert.match(told, /第 1 卷「卷1」：走过 第1卷第5幕 → .*第1卷第10幕/)
  assert.ok(plotProblems(bare).hints.some(item => item.kind === 'noVolumeSummary' && item.title === '卷1'))
  assert.equal(plotProblems(bare).hints.filter(item => item.kind === 'noVolumeSummary').length, 1, 'not the last volume')
})

test('the story goes from one volume into the next by an ordinary way on; its progress is the same list of scenes', () => {
  const plot = book(2, 3)
  let progress = startProgress(plot)
  for (let n = 0; n < 5; n++) {
    const { sent } = plotBlock(plot, progress)
    progress = applyMark(plot, progress, { points: [1], done: true, exit: '', astray: false }, sent)
  }
  assert.equal(progress.at, 'v2s3')
  assert.deepEqual(progress.seen, ['v1s1', 'v1s2', 'v1s3', 'v2s1', 'v2s2'])
  assert.equal(volumeOf(plot, progress.at), 'v2')
  // Replies of a chat played before the plot was split read the same.
  const flat = cleanPlot({ ...plot, volumes: undefined, scenes: plot.scenes.map(({ volume: _volume, ...scene }) => scene) })
  const path = [{ id: 'a', role: 'assistant', plot: { of: 'long', at: 'v1s3', ticks: [], turns: 2, seen: ['v1s1', 'v1s2'], astray: 0 } }]
  assert.deepEqual(progressOn(plot, path), progressOn(flat, path))
})

test('a volume as a plot of its own for the guide, and its answer back into the book', () => {
  const plot = book(3, 4)
  const { part, outside } = volumePart(plot, 'v2')
  assert.deepEqual(part.scenes.map(scene => scene.id), ['v2s1', 'v2s2', 'v2s3', 'v2s4'])
  assert.equal(part.start, 'v2s1')
  assert.deepEqual(outside.map(scene => scene.id).sort(), ['v1s1', 'v3s1'])
  assert.equal(volumeStart(plot, 'v3'), 'v3s1')
  assert.equal(volumeEnd(plot, 'v3'), 'v3s4')
  // The guide's answer: a scene changed, one added under an id another volume has, one dropped.
  const answer = {
    volume: { name: '改过的卷', summary: '新的梗概' },
    scenes: [
      { id: 'v2s1', title: '改过', exits: [{ to: 'v1s2' }] },
      { id: 'v1s2', title: '重名的新幕', exits: [{ to: 'v2s4' }] },
      { id: 'v2s4', title: '第2卷第4幕', exits: [{ to: 'v3s1' }] },
    ],
  }
  const merged = mergeVolume(plot, 'v2', answer)
  assert.equal(scenesIn(merged, 'v1').length, 4, 'the other volumes as they were')
  assert.equal(sceneOf(merged, 'v1s2').title, '第1卷第2幕')
  const own = scenesIn(merged, 'v2')
  assert.equal(own.length, 3)
  const renamed = own.find(scene => scene.title === '重名的新幕')
  assert.notEqual(renamed.id, 'v1s2')
  assert.equal(sceneOf(merged, 'v2s1').exits[0].to, renamed.id, 'its own way follows the new id')
  assert.equal(sceneOf(merged, 'v2s4').exits[0].to, 'v3s1', 'a way into another volume kept')
  assert.equal(sceneOf(merged, 'v1s4').exits[0].to, 'v2s1')
  assert.deepEqual(merged.volumes[1], { id: 'v2', name: '改过的卷', summary: '新的梗概' })
  assert.equal(plotProblems(merged).blocking.length, 0)
})

test('the guide is shown one volume, not the book: its requests stay the size of a volume', () => {
  const small = book(2, 30)
  const large = book(MAX_VOLUMES, 30)
  const edit = plot => draftRequest('edit', cleanDraftInput('edit', { plot, text: '加一场误会', volume: 'v2' }), { material: '卡' }).messages[0].content
  assert.equal(scopeOf('edit', { plot: large, volume: 'v2' }), 'v2')
  assert.equal(scopeOf('edit', { plot: book(1, 5) }), '')
  assert.match(edit(large), /这本剧本分 8 卷。下面只给你第 2 卷的幕/)
  assert.match(edit(large), /"id": "v2s7"/)
  assert.doesNotMatch(edit(large), /"id": "v5s7"|"id": "v1s2"/)
  assert.ok(edit(large).length - edit(small).length < 1500, `${edit(large).length} against ${edit(small).length}`)
  // 帮我写 for one scene, and for a volume's summary.
  const field = draftRequest('field', cleanDraftInput('field', { plot: large, scene: 'v3s2', field: 'what' })).messages[0].content
  assert.match(field, /"id": "v3s2"/)
  assert.doesNotMatch(field, /"id": "v4s2"/)
  const summary = draftRequest('field', cleanDraftInput('field', { plot: large, field: 'volume', volume: 'v4' })).messages[0].content
  assert.match(summary, /只替第 4 卷写这一卷的梗概/)
  assert.deepEqual(readDraft('field', '```json\n{ "value": "到了京城，旧案翻了出来。" }\n```', { field: 'volume' }), { value: '到了京城，旧案翻了出来。', notes: '' })
  // 从哪一幕开始 on a long book: the titles alone.
  const where = draftRequest('where', cleanDraftInput('where', { plot: large })).messages[0].content
  assert.match(where, /v6s3「第6卷第3幕」（第 6 卷）\n/)
  // An answer about a volume goes back into the book.
  const answer = `\`\`\`json\n${JSON.stringify({ volume: { name: '卷2', summary: '改了' }, scenes: [...scenesIn(small, 'v2').map(scene => ({ ...scene, points: scene.points.map(point => point.text) })), { id: 'new1', title: '误会', exits: [{ to: 'v2s30' }] }] })}\n\`\`\`\n加了一场误会。`
  const read = readDraft('edit', answer, { plot: small, volume: 'v2' })
  assert.equal(read.plot.scenes.length, 61)
  assert.equal(volumeOf(read.plot, 'new1'), 'v2')
  assert.equal(scenesIn(read.plot, 'v1').length, 30)
  assert.equal(sceneOf(read.plot, 'v2s3').points[0].id, sceneOf(small, 'v2s3').points[0].id, 'points kept keep their ids')
})

test('让向导写下一卷: asked with the volumes before in a line each and the last one’s scenes; its answer is a new volume the last leads into', () => {
  const flat = cleanPlot({ id: 'p', name: '看海', summary: '相识到看海', scenes: [{ id: 's1', title: '初遇', what: '在邮局遇见。', exits: [{ to: 's2' }, { to: 's3' }] }, { id: 's2', title: '看海', ending: { kind: 'good', text: '在海边把话说开' } }, { id: 's3', title: '寄信', ending: { kind: 'sad' } }] })
  const input = cleanDraftInput('volume', { plot: flat, text: '到了京城', scenes: 12, endings: 2 })
  const request = draftRequest('volume', input, { material: '卡' })
  const asked = request.messages[0].content
  assert.match(asked, /接着写这本剧本的第 2 卷。上一卷从「看海」（id s2）（在海边把话说开）接过来/)
  assert.match(asked, /s3「寄信」（遗憾结局）/)
  assert.match(asked, /id 用 v2s1、v2s2/)
  assert.match(asked, /上一卷还没有梗概：另外加一项 "before"/)
  assert.match(asked, /大约 12 幕/)
  assert.ok(request.maxTokens >= 16000)
  const answer = '```json\n' + JSON.stringify({ name: '京城', summary: '两人进京，翻出旧案。', before: '两人在邮局相识，一起去看了海。', start: 'v2s1', scenes: [{ id: 'v2s1', title: '进城', what: '进城。', exits: [{ to: 'v2s2' }] }, { id: 'v2s2', title: '结案', ending: { kind: 'good', text: '真相大白' } }] }) + '\n```'
  const read = readDraft('volume', answer, input)
  assert.deepEqual(read.plot.volumes.map(volume => [volume.name, volume.summary]), [['第 1 卷', '两人在邮局相识，一起去看了海。'], ['京城', '两人进京，翻出旧案。']])
  assert.equal(read.volume, read.plot.volumes[1].id)
  assert.equal(scenesIn(read.plot, read.volume).length, 2)
  // The ending it follows from is a scene now, leading in; the other ending stays one.
  assert.equal(sceneOf(read.plot, 's2').ending, null)
  assert.equal(sceneOf(read.plot, 's2').done, '在海边把话说开')
  assert.deepEqual(sceneOf(read.plot, 's2').exits.map(exit => exit.to), ['v2s1'])
  assert.equal(sceneOf(read.plot, 's3').ending.kind, 'sad')
  assert.equal(plotProblems(read.plot).blocking.length, 0)
  assert.equal(read.plot.id, 'p')
  // The third: the first volume's scenes are not sent, only its summary; the scene picked is the one followed from.
  const third = draftRequest('volume', cleanDraftInput('volume', { plot: read.plot, from: 'v2s2' }), {}).messages[0].content
  assert.match(third, /<前面各卷>\n第 1 卷「第 1 卷」：两人在邮局相识/)
  assert.doesNotMatch(third, /「初遇」|上一卷还没有梗概/)
  assert.match(third, /接着写这本剧本的第 3 卷。上一卷从「结案」/)
  // Full: no ninth volume.
  assert.throws(() => cleanDraftInput('volume', { plot: book(MAX_VOLUMES, 2) }), /最多 8 卷/)
  // linkScenes: a scene with room gets a way on; one with none does not.
  const room = cleanPlot({ scenes: [{ id: 'a', exits: [{ to: 'b' }] }, { id: 'b', ending: {} }, { id: 'c', ending: {} }] })
  assert.equal(linkScenes(room, 'a', 'c'), true)
  assert.deepEqual(sceneOf(room, 'a').exits.map(exit => exit.to), ['b', 'c'])
})

test('就这样走 while playing: the new scene is in the volume the story is in, which holds 120 like a plot did', () => {
  const plot = book(2, 3)
  const tip = { id: 'n1', role: 'assistant', parent: null, plot: { of: 'long', at: 'v2s2', ticks: [], turns: 1, seen: ['v1s1', 'v1s2', 'v1s3', 'v2s1'], astray: 1 } }
  const chat = { id: 'c', plot: chatPlot(plot), nodes: { n1: tip } }
  changePlot(chat, { action: 'detour', scene: { title: '岔出去的事', what: '绕了一段。' }, back: 'v2s3' }, tip)
  const added = chat.plot.copy.scenes.find(scene => scene.title === '岔出去的事')
  assert.equal(added.volume, 'v2')
  assert.equal(scenesIn(chat.plot.copy, 'v1').length, 3)
  assert.deepEqual(scenesIn(chat.plot.copy, 'v2').map(scene => scene.title), ['第2卷第1幕', '第2卷第2幕', '岔出去的事', '第2卷第3幕'])
  assert.equal(chat.plot.pending.set.at, added.id)
  // A volume already full takes no more; another volume's room does not count.
  const full = cleanPlot({ ...plot, volumes: plot.volumes, scenes: [...plot.scenes, ...Array.from({ length: MAX_SCENES - 3 }, (_, i) => ({ id: `fill${i}`, volume: 'v2', title: `填${i}`, exits: [{ to: 'v2s3' }] }))] })
  const busy = { id: 'c2', plot: chatPlot({ ...full, scenes: full.scenes.map(scene => (scene.id === 'v2s2' ? { ...scene, exits: [...scene.exits, { to: 'fill0' }] } : scene.id.startsWith('fill') && scene.id !== `fill${MAX_SCENES - 4}` ? { ...scene, exits: [{ to: `fill${Number(scene.id.slice(4)) + 1}` }] } : scene)) }), nodes: { n1: tip } }
  assert.equal(scenesIn(busy.plot.copy, 'v2').length, MAX_SCENES)
  assert.throws(() => changePlot(busy, { action: 'detour', scene: { title: '再加一幕' }, back: 'v2s3' }, tip), /这一卷已经有 120 幕了/)
})

test('the route map of one volume: its scenes, the other volumes a point each', () => {
  const plot = book(3, 5)
  const view = foldVolumes(plot, 'v2')
  assert.deepEqual(view.scenes.map(scene => scene.id), ['volume:v1', 'v2s1', 'v2s2', 'v2s3', 'v2s4', 'v2s5', 'volume:v3'])
  assert.equal(view.start, 'volume:v1')
  assert.deepEqual(sceneOf(view, 'volume:v1').exits.map(exit => exit.to), ['v2s1'])
  assert.equal(sceneOf(view, 'volume:v1').members.length, 5)
  assert.equal(sceneOf(view, 'v2s5').exits[0].to, 'volume:v3')
  const map = layoutMap(view)
  assert.equal(map.nodes.length, 7)
  assert.ok(map.nodes.every(node => !node.lost))
  // A plot of one volume is drawn as before.
  const flat = cleanPlot({ scenes: [{ id: 'a', exits: [{ to: 'b' }] }, { id: 'b', ending: {} }] })
  assert.equal(foldVolumes(flat, ''), flat)
  // The whole of a long book laid out a volume at a time stays small.
  const large = book(MAX_VOLUMES, MAX_SCENES)
  assert.equal(layoutMap(foldVolumes(large, 'v4')).nodes.length, MAX_SCENES + MAX_VOLUMES - 1)
})

test('a long story from Twine or Ink comes in as volumes instead of being cut at 120', () => {
  const passages = Array.from({ length: 300 }, (_, i) => ({ name: `p${i + 1}`, text: `第 ${i + 1} 段`, links: i < 299 ? [{ to: `p${i + 2}`, label: '' }] : [] }))
  const plot = plotFromPassages(passages, { name: '长故事' })
  assert.equal(plot.scenes.length, 300)
  assert.deepEqual(plot.volumes.map(volume => scenesIn(plot, volume.id).length), [120, 120, 60])
  assert.equal(plotProblems(plot).blocking.length, 0)
  const short = plotFromPassages(passages.slice(0, 50).map((passage, i) => (i === 49 ? { ...passage, links: [] } : passage)))
  assert.equal(short.volumes, undefined)
})

test('a plot file exported with volumes comes back whole; one from before volumes comes back as one volume', () => {
  const plot = book(2, 5)
  const file = JSON.parse(JSON.stringify({ format: 'cicatavern-plot', version: 1, plot }))
  assert.deepEqual(cleanPlot(file.plot), plot)
  const old = JSON.parse('{"format":"cicatavern-plot","version":1,"plot":{"id":"plot1","name":"旧的","scenes":[{"id":"s1","title":"开场","exits":[{"to":"s2"}]},{"id":"s2","title":"结局","ending":{"kind":"good","text":""}}]}}')
  const back = cleanPlot(old.plot)
  assert.equal(back.scenes.length, 2)
  assert.equal(volumesOf(back).length, 1)
  assert.equal(back.volumes, undefined)
})

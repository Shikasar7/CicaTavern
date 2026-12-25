import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mouthTrack, mouthAt, mouthPlayer } from '../web/shared/lip-sync.js'
import { cleanLive, liveFiles, liveOf, liveUrls, mouthColumns, mouthFrame, validMouthBox } from '../web/shared/sprite-live.js'

function syllables(rate) {
  return Float32Array.from({ length: rate * 2 }, (_, i) => {
    const t = i / rate
    return t >= 0.2 && t < 0.45 || t >= 1.2 && t < 1.46 ? 0.4 * Math.sin(2 * Math.PI * 350 * t) : 0
  })
}

test('mouth: silence, bad samples and the quiet between two syllables', () => {
  assert.equal(mouthTrack(new Float32Array(44100), 44100), null)
  assert.equal(mouthTrack(new Float32Array(10), 0), null)
  for (const rate of [16000, 24000, 44100, 48000]) {
    const track = mouthTrack(syllables(rate), rate)
    for (const t of [-1, NaN, 0, 0.8, 1.9, 2, 200]) assert.equal(mouthAt(track, t), null)
    for (const t of [0.28, 1.28]) assert.ok(mouthAt(track, t))
    for (let i = 0; i < 2000; i++) {
      const pose = mouthAt(track, i / 1000)
      if (pose) {
        assert.ok([pose.open, pose.small, pose.round].every(v => v >= 0 && v <= 1))
        assert.ok(pose.width >= 0.74 && pose.width <= 1.36)
        assert.ok(pose.height >= 0.25 && pose.height <= 1.10)
        assert.ok(pose.small + pose.open + pose.round <= 1.00001)
      }
    }
  }
})

test('short replies with silence on either side ease in, keep quiet gaps and do not suppress a long clause', () => {
  const rate = 24000
  const pcm = Float32Array.from({ length: 3 * rate }, (_, i) => {
    const t = i / rate
    const voiced = (t >= 0.4 && t < 0.58) || (t >= 1.2 && t < 2.6)
    return voiced ? 0.4 * Math.sin(2 * Math.PI * 760 * t) : 0
  })
  const mixed = mouthTrack(pcm, rate)
  const long = mouthTrack(pcm.slice(rate), rate)
  for (const style of ['subtle', 'natural', 'expressive']) {
    const height = t => {
      const p = mouthAt(mixed, t, style)
      return p ? p.height * (p.small + p.open + p.round) : 0
    }
    const peak = height(0.49)
    assert.ok(peak > 0.25 && peak < 0.8 * height(1.75), style)
    for (let i = 0; i < 48; i++) {
      const t = i / 60
      assert.ok(Math.abs(height(t) - height(t + 1 / 60)) < 0.24, style)
    }
    for (const t of [0, 0.3, 0.68, 1.05, 2.8]) assert.equal(mouthAt(mixed, t, style), null)
    assert.deepEqual(mouthAt(mixed, 1.75, style), mouthAt(long, 0.75, style))
  }
})

test('short consonant gaps do not split a long phrase into isolated words', () => {
  const rate = 24000
  const pcm = Float32Array.from({ length: 2 * rate }, (_, i) =>
    (i % 6000) < 4500 ? 0.4 * Math.sin(2 * Math.PI * 760 * i / rate) : 0)
  const track = mouthTrack(pcm, rate)
  assert.equal(track.brief.some(Boolean), false)
})

test('one sustained sound is not forced into the round pose; a leading interjection only biases its onset', () => {
  const pcm = Float32Array.from({ length: 24000 }, (_, i) => 0.3 * Math.sin(i * 2 * Math.PI * 350 / 24000))
  const base = mouthTrack(pcm, 24000)
  const oh = mouthTrack(pcm, 24000, { text: '哦？' })
  const hum = mouthTrack(pcm, 24000, { text: '嗯。' })
  assert.ok(mouthAt(base, 0.1).round < 0.1)
  assert.ok(mouthAt(oh, 0.1).round > 0.5)
  assert.equal(mouthAt(hum, 0.1)?.open ?? 0, 0)
  assert.deepEqual(mouthAt(oh, 0.7), mouthAt(base, 0.7))
})

test('same audio follows character, delivery and expression without changing its clock', () => {
  const pcm = syllables(24000)
  const base = mouthTrack(pcm, 24000)
  const soft = mouthTrack(pcm, 24000, { text: '[whisper] 等等！' })
  const loud = mouthTrack(pcm, 24000, { text: '等等！' })
  const pose = mouthAt(base, 0.31)
  assert.ok(mouthAt(soft, 0.31).height < pose.height)
  assert.ok(mouthAt(loud, 0.31).height > pose.height)
  assert.ok(mouthAt(base, 0.31, 'expressive').height > mouthAt(base, 0.31, 'subtle').height)
  assert.ok(mouthAt(base, 0.31, 'natural', 'smile').width > pose.width)
  assert.ok(mouthAt(base, 0.31, 'natural', 'sad').height < pose.height)
  assert.equal(mouthAt(loud, 0.7, 'expressive', 'angry'), null)
  assert.deepEqual(mouthAt(base, 0.31), pose)
})

test('a continuous change of vowel colour moves the jaw and width independently of the volume', () => {
  const pcm = Float32Array.from({ length: 24000 }, (_, i) => {
    const t = i / 24000
    return 0.4 * Math.sin(2 * Math.PI * t * (470 + 1200 * t))
  })
  const track = mouthTrack(pcm, 24000)
  const samples = Array.from({ length: 50 }, (_, i) => mouthAt(track, 0.1 + i / 65))
  for (const axis of ['width', 'height']) {
    assert.ok(new Set(samples.map(p => p[axis].toFixed(3))).size > 10)
  }
})

test('mouth: audio clock, pause, buffering, end, error and a stale release', () => {
  const stage = mouthPlayer()
  const audio = { currentTime: 0.3, readyState: 4, paused: false, ended: false, error: null }
  const track = mouthTrack(syllables(24000), 24000)
  const stop = stage.bind('甲', audio, track)
  assert.ok(stage.pose('甲'))
  assert.equal(stage.pose('乙'), null)
  assert.equal(stage.pose(null), null)
  for (const patch of [{ paused: true }, { error: {} }, { ended: true }, { readyState: 1 }, { currentTime: 0.8 }]) {
    const resume = { ...audio }
    Object.assign(audio, patch)
    assert.equal(stage.pose('甲'), null)
    Object.assign(audio, resume)
    assert.ok(stage.pose('甲'))
  }
  const stopNext = stage.bind('乙', audio, track)
  stop()
  assert.equal(stage.pose('甲'), null)
  assert.ok(stage.pose('乙'))
  stopNext()
  assert.equal(stage.pose('乙'), null)
})

test('ink atlas: same frame for seven transparent mouth poses plus skin and for the three legacy poses', () => {
  const frame = { width: 832, height: 1280 }
  const box = [389 / 832, 327 / 1280, 453 / 832, 363 / 1280]
  assert.equal(mouthColumns(192, 36, box, frame), 3)
  assert.equal(mouthColumns(1536, 108, box, frame), 8)
  assert.equal(mouthColumns(1344, 108, box, frame), 0)
  assert.equal(mouthColumns(1535, 108, box, frame), 0)
  assert.equal(mouthColumns(6144, 432, box, frame), 0)
  assert.equal(mouthColumns(1536, 108, null, frame), 0)
})

test('ink articulation responds to high-frequency frication, leaves room for rounded vowels and stays bounded', () => {
  const rate = 24000
  const pure = hz => Float32Array.from({ length: rate }, (_, i) => Math.sin(2 * Math.PI * hz * i / rate) * 0.35)
  const hiss = mouthTrack(pure(4850), rate)
  const tone = mouthTrack(pure(440), rate)
  assert.ok(mouthAt(hiss, 0.4).dental > 0.7)
  assert.ok(mouthAt(tone, 0.4).dental < 0.1)
  const voiced = mouthTrack(pure(760), rate, { text: '哦！' })
  const first = mouthAt(voiced, 0.1)
  assert.ok(first.round > 0.6)
  assert.ok(first.dental + first.wide + first.stretch + first.parted < 0.4)
  const mixed = mouthTrack(Float32Array.from(pure(340), (v, i) => v + 0.4 * Math.sin(2 * Math.PI * (450 + 2250 * i / rate) * i / rate)), rate)
  for (const style of ['subtle', 'natural', 'expressive']) {
    for (let i = 0; i < rate; i += 97) {
      const p = mouthAt(mixed, i / rate, style, 'smile')
      if (!p) continue
      const detail = [p.dental, p.stretch, p.wide, p.parted]
      assert.ok(detail.every(v => v >= 0 && v <= 1))
      assert.ok(detail.reduce((a, b) => a + b) <= 1.000001)
    }
  }
})

test('atlas metadata stays with its file, never borrowed or treated as a file', () => {
  const mouthBox = [0.35, 0.2, 0.45, 0.24]
  const live = { mouth: 'm.png', mouthBox, depth: 'd.png' }
  assert.deepEqual(cleanLive(live), live)
  assert.deepEqual(liveFiles({ live }), ['d.png', 'm.png'])
  assert.deepEqual(liveUrls('card', live), { mouth: '/api/sprites/card/m.png', depth: '/api/sprites/card/d.png', mouthBox })
  assert.deepEqual(liveOf('face', {}, { live }), { depth: 'd.png' })
  assert.equal(liveOf('outfit', {}, { live }), null)
  assert.equal(cleanLive({ mouth: '../m.png', mouthBox }), null)
  for (const box of [null, [0, 0], [-1, 0, 0, 0], [0, 0, 1, 1], [0.9, 0.1, 1.02, 0.2], [0.1, 0, 0.1, 0.1], [0, 0, 0.1, NaN], [0, 0, '0.1', 0.1]]) {
    assert.equal(validMouthBox(box), false)
    assert.equal(cleanLive({ mouth: 'm.png', mouthBox: box }), null)
  }
  const frame = { width: 800, height: 1000, x: 200, y: 100, w: 400, h: 800 }
  assert.deepEqual(mouthFrame(mouthBox, frame), { x0: 0.2, x1: 0.4, y0: 0.125, y1: 0.175 })
  assert.equal(mouthFrame([0, 0, 0.1, 0.1], frame), null)
})

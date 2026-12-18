// Small pictures of large ones (web/crisp.js, web/shared/crisp.js): the size of the copy, and the halves on the way.
import assert from 'node:assert/strict'
import test from 'node:test'
import { crispSize, halvings } from '../web/shared/crisp.js'

test('a copy covers the box it is shown in, and none is made of a picture near that size already', () => {
  assert.deepEqual(crispSize({ width: 1248, height: 1920 }, { width: 220, height: 275 }, 1), { width: 220, height: 338 })
  assert.deepEqual(crispSize({ width: 720, height: 720 }, { width: 60, height: 60 }, 1.5), { width: 90, height: 90 })
  assert.deepEqual(crispSize({ width: 720, height: 720 }, { width: 60, height: 60 }, 3), { width: 180, height: 180 }, 'as dense as a phone')
  assert.deepEqual(crispSize({ width: 720, height: 720 }, { width: 60, height: 60 }, 4), { width: 180, height: 180 }, 'at most three to one')
  assert.equal(crispSize({ width: 300, height: 300 }, { width: 200, height: 200 }, 1), null)
  assert.equal(crispSize({ width: 0, height: 0 }, { width: 200, height: 200 }, 1), null)
})

test('it is made by halves, never less than half at once, down to the size asked for', () => {
  const steps = halvings(1248, 1920, { width: 220, height: 338 })
  assert.deepEqual(steps.at(-1), { width: 220, height: 338 })
  let width = 1248
  for (const step of steps) {
    assert.ok(step.width >= width / 2 - 1 && step.width <= width, `${width} → ${step.width}`)
    width = step.width
  }
})

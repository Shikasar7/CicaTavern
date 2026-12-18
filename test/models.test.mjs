// The API-equivalent cost of a turn (server/models.mjs estimateCost) at Anthropic's listed prices:
// platform.claude.com/docs/en/about-claude/pricing, 2026-12-18.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { estimateCost } from '../server/models.mjs'

const M = 1_000_000
const near = (actual, expected, label) => assert.ok(Math.abs(actual - expected) < 1e-9, `${label}: ${actual} ≠ ${expected}`)

test('cache reads cost what the pricing page lists: Fable 0.025x input, Opus 5.5 and Sonnet 5.5 0.05x, the rest 0.1x', () => {
  for (const [model, read] of [
    ['claude-fable-5-2', 0.2],
    ['claude-fable-5-1', 0.25],
    ['claude-opus-5-5', 0.2],
    ['claude-sonnet-5-5', 0.1],
    ['claude-haiku-5-5', 0.01],
    ['claude-opus-5', 0.5],
    ['claude-sonnet-5', 0.2],
    ['claude-haiku-4-5', 0.1],
  ]) near(estimateCost(model, { cacheRead: 50_000 }), (50_000 * read) / M, model) // under Haiku 5.5's 100K line
})

test('Fable 5.2: input, output and both cache writes at the listed prices', () => {
  near(estimateCost('claude-fable-5-2', { input: M }), 8, 'input')
  near(estimateCost('claude-fable-5-2', { output: M }), 40, 'output')
  near(estimateCost('claude-fable-5-2', { cacheWrite5m: M, cacheWrite1h: 0 }), 10, '5 min write')
  near(estimateCost('claude-fable-5-2', { cacheWrite1h: M }), 16, '1 h write')
  near(estimateCost('claude-fable-5-2-20261109', { cacheRead: M }), 0.2, 'a dated id')
})

test('Haiku 5.5 over 100K tokens of prompt: the long rates, its cache reads 0.1x of them', () => {
  near(estimateCost('claude-haiku-5-5', { input: 1, cacheRead: 200_000 }), (1 * 0.5 + 200_000 * 0.05) / M, 'long prompt')
})

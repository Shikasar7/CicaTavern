// @ts-check
// 查看提示词's 分项大小: what a request holds, part by part, in characters and estimated tokens: the fixed prefix,
// the preset's messages ahead of the history, the players' messages block by block (<开场>, <世界书>, <动态设定>…:
// each turn's message is made of tagged blocks, prompt.mjs buildTurnPrompt), and the replies. So a card whose
// context grows fast shows where it goes (an opening carrying a whole page of HTML, lore that rides along each turn).
import { estimateTokens } from './context.mjs'

// A block opens at the start of a line: `<标签>` or `<标签 属性…>`, closed by `</标签>` further on.
const OPEN = /(?:^|\n)<([^\s<>/]+)[^<>\n]*>/g

/** A player's message as its blocks ({ tag, text }) and what is left outside them (tag null). */
export function splitBlocks(text) {
  const source = String(text ?? '')
  const blocks = []
  // Tags with no closing after some point: none later has one either, so they are not looked for again (linear).
  const unclosed = new Map()
  let rest = ''
  let at = 0
  OPEN.lastIndex = 0
  for (let match = OPEN.exec(source); match; match = OPEN.exec(source)) {
    const tag = match[1]
    const start = match.index + (source[match.index] === '\n' ? 1 : 0)
    const closing = `</${tag}>`
    const end = (unclosed.get(tag) ?? Infinity) <= start ? -1 : source.indexOf(closing, match.index + match[0].length)
    if (end < 0) {
      if (!unclosed.has(tag)) unclosed.set(tag, start)
      continue
    }
    rest += source.slice(at, start)
    blocks.push({ tag, text: source.slice(start, end + closing.length) })
    at = end + closing.length
    OPEN.lastIndex = at
  }
  rest += source.slice(at)
  if (rest.trim()) blocks.push({ tag: null, text: rest })
  return blocks
}

/**
 * The parts of a request, biggest first: [{ key, label, chars, tokens, count }]; `count` is how many messages have
 * that part. `label` is a key for the page to word (system, lead, replies, other) or a block's tag.
 * @param {{ system?: string, lead?: string[], messages?: { role: string, content: unknown, pictures?: { w?: number, h?: number }[] }[] }} [options]
 *   system - the fixed prefix; lead - the preset's messages before the history; messages - [{ role, content, pictures? }] (pictures: [{ w, h }], 聊天发图).
 */
export function promptParts({ system = '', lead = [], messages = [] } = {}) {
  const parts = new Map()
  /** @type {(key: string, text: unknown, options?: { tag?: string | null, count?: boolean }) => void} */
  const add = (key, text, { tag = null, count = true } = {}) => {
    const body = String(text ?? '')
    if (!body.trim()) return
    const part = parts.get(key) ?? { key, tag, chars: 0, tokens: 0, count: 0 }
    part.chars += body.length
    part.tokens += estimateTokens(body)
    if (count) part.count++
    parts.set(key, part)
  }
  add('system', system)
  for (const text of lead) add('lead', text)
  for (const message of messages) {
    for (const { w = 0, h = 0 } of message.pictures ?? []) {
      const part = parts.get('pictures') ?? { key: 'pictures', tag: null, chars: 0, tokens: 0, count: 0 }
      // As Anthropic counts one; the others count their own ways, mostly less.
      part.tokens += Math.ceil((w * h) / 750)
      part.count++
      parts.set('pictures', part)
    }
    const content = typeof message.content === 'string' ? message.content : JSON.stringify(message.content ?? '')
    if (message.role === 'assistant') {
      add('replies', content)
      continue
    }
    if (message.role !== 'user') {
      add('other', content)
      continue
    }
    const seen = new Set()
    for (const block of splitBlocks(content)) {
      const key = block.tag ? `block:${block.tag}` : 'other'
      add(key, block.text, { tag: block.tag, count: !seen.has(key) })
      seen.add(key)
    }
  }
  const list = [...parts.values()].sort((a, b) => b.tokens - a.tokens)
  return {
    parts: list,
    chars: list.reduce((sum, part) => sum + part.chars, 0),
    tokens: list.reduce((sum, part) => sum + part.tokens, 0),
    turns: messages.filter(message => message.role === 'user').length,
  }
}

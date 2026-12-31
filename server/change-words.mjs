// @ts-check
// What a recorded change touched, in words (changes.mjs): each part's name as its own window calls it, and its two texts
// where it was changed again since, for the player to choose between.
import { msg } from './i18n.mjs'

const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const clip = (text, max) => (text.length > max ? `${text.slice(0, max)}…` : text)

const FIELDS = {
  preset: () => ({ name: msg`名字`, quick: msg`常用开关`, uses: msg`条目的用途`, options: msg`选项`, effort: msg`努力程度`, helperList: msg`脚本的开关` }),
  card: () => ({
    name: msg`名字`, description: msg`角色描述`, personality: msg`性格`, scenario: msg`场景`, firstMes: msg`开场白`, alternateGreetings: msg`其他开场白`, mesExample: msg`对话示例`,
    systemPrompt: msg`系统提示词`, postHistoryInstructions: msg`历史后指令`, depthPrompt: msg`角色备注`, creatorNotes: msg`作者的话`, creator: msg`作者`, tags: msg`标签`,
    worldbookIds: msg`挂载的世界书`, book: msg`自带的世界书`, regexScripts: msg`正则`, plots: msg`剧本`, statusBar: msg`状态栏`, cover: msg`开场页`, group: msg`分组`,
    pinned: msg`置顶`, favorite: msg`收藏`, archived: msg`归档`,
  }),
  book: () => ({ name: msg`名字`, description: msg`说明`, scanDepth: msg`扫描深度`, entries: msg`条目` }),
  persona: () => ({ name: msg`名字`, title: msg`备注`, description: msg`描述` }),
  style: () => ({ name: msg`名字`, text: msg`正文` }),
  picks: () => ({
    globalBookIds: msg`全局世界书`, presetId: msg`新对话默认的预设`, cardPresets: msg`这张卡的新对话用的预设`, personaDefault: msg`默认的角色`, personaCards: msg`卡指定的角色`,
    styleDefault: msg`默认的文风`, styleCards: msg`卡指定的文风`, regexCards: msg`正则集勾选的卡`,
  }),
}
const PICTURES = () => ({ 'avatar.png': msg`头像`, 'cover.jpg': msg`开场页的图`, 'game.json': msg`游戏规则`, 'sim.json': msg`模拟经营` })
const ENTRY_FIELDS = () => ({ content: msg`内容`, text: msg`内容`, name: msg`名字`, comment: msg`名字`, scriptName: msg`名字`, enabled: msg`启用`, keys: msg`关键词`, role: msg`身份`, depth: msg`深度`, constant: msg`常驻`, order: msg`顺序`, position: msg`位置` })

/** What an entry, a regex or a script is called. */
export const nameOf = value => clip(String((isRecord(value) && (value.name || value.comment || value.scriptName || (Array.isArray(value.keys) && value.keys.join(', ')) || value.id || value.uid)) || value || ''), 60)

/**
 * A changed part's name: 「描述」, 「条目「文风」」.
 * @param type - the item's ('preset', 'card', 'book', 'persona', 'style', 'picks')
 * @param key - the part's (sync/parts.mjs), or a picture's file name
 * @param value - what it is or was, where its own name is read
 */
export function partName(type, key, value) {
  if (!key.startsWith('[')) return PICTURES()[key] ?? key
  const steps = JSON.parse(key)
  const marker = steps.at(-1) === '#'
  if (marker) steps.pop()
  const words = FIELDS[type]?.() ?? {}
  let path = steps
  if ((type === 'preset' && steps[0] === 'k:preset') || (type === 'card' && steps[0] === 'k:card')) path = steps.slice(1)
  else if (type === 'card' && steps[0] === 'k:raw') return msg`卡文件里的其他内容（${steps.slice(1).filter(step => step.startsWith('k:') && !['k:data', 'k:extensions'].includes(step)).map(step => step.slice(2)).join('.') || 'data'}）`
  const list = path.filter(step => step.startsWith('k:')).at(-1)?.slice(2) ?? ''
  if (marker) return msg`${({ prompts: msg`条目`, entries: msg`世界书条目`, regexScripts: msg`正则`, scripts: msg`脚本` })[list] ?? words[list] ?? list}的顺序`
  const last = path.at(-1) ?? ''
  if (last.startsWith('e:')) {
    const name = nameOf(value) || last.slice(2)
    return list === 'regexScripts' ? msg`正则「${name}」` : list === 'scripts' ? msg`脚本「${name}」` : list === 'plots' ? msg`剧本「${name}」` : msg`条目「${name}」`
  }
  if (last.startsWith('s:')) return words[list] ?? list
  if (path[0] === 'k:params') return msg`参数 ${list}`
  if (type === 'card' && path[0] === 'k:book' && path.length > 1) return msg`自带的世界书的${FIELDS.book()[list] ?? list}`
  return words[path[0]?.slice(2)] ?? words[list] ?? path.map(step => step.slice(2)).join('.')
}

const text = value => (value === undefined || value === null ? '' : typeof value === 'string' ? value : typeof value === 'boolean' ? (value ? msg`是` : msg`否`) : JSON.stringify(value, null, 1))

/** The two sides of a part changed twice, as text to read beside each other; null for one that is not there. */
export function bothTexts(now, before) {
  const show = value => (value === undefined ? null : clip(text(value), 20_000))
  if (!isRecord(now) && !isRecord(before)) return { now: show(now), before: show(before) }
  // Entries: only what differs, each line named, or one field's text alone.
  const words = ENTRY_FIELDS()
  const both = isRecord(now) && isRecord(before)
  // Read below only when both are there.
  const fields = /** @type {string[]} */ (both ? [...new Set([...Object.keys(before), ...Object.keys(now)])].filter(field => JSON.stringify(now[field]) !== JSON.stringify(before[field])) : null)
  const side = value => {
    if (!isRecord(value)) return show(value)
    const own = value.content ?? value.text ?? value.replaceString
    if (!both) return clip(typeof own === 'string' ? own : text(value), 20_000)
    if (fields.length === 1) return clip(text(value[fields[0]]), 20_000)
    return clip(fields.map(field => msg`${words[field] ?? field}：${text(value[field])}`).join('\n'), 20_000)
  }
  return { now: side(now), before: side(before) }
}

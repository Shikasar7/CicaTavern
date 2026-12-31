// What a card's Tavern Helper scripts are, read from their text. MVU is built in and schema.mjs keeps to a schema among
// them; a script that only follows the story's variables runs in a sandbox on the server (card-scripts.mjs, kind
// 'hooks'), and every other one on the page while the chat is open (web/card-scripts.js, kind 'custom'). 检查这张卡
// says what of each one does not work here (the Tavern Helper functions it calls that the stand-in lacks, SillyTavern's
// own page), and 修改角色卡's talk can make up for one with the things it can write. A script loaded from an address is
// never fetched here: its name, its address and what its author wrote about it are all there is to go on.
import { buttonName, missingCalls, runsOnPage } from '../web/shared/th-api.js'

const MAX_LIST = 40
const NAME_CHARS = 60
const ABOUT_CHARS = 160
const SHOWN_BUTTONS = 6
const SHOWN_MISSING = 12
// A script this long with an address in it is a loader, however many mirrors it tries.
const LOADER_CHARS = 1500
// What the talk reads of the scripts asked about.
const CODE_CHARS = 6000
const ALL_CODE_CHARS = 16000

const clip = (value, max) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max)
const KINDS = new Set(['mvu', 'schema', 'schema-remote', 'upkeep', 'updater', 'hooks', 'transport', 'recall', 'background', 'custom'])
// MVU's events: what a script that follows the story's variables listens to.
// And what the app says of a story to a plugin's server scripts (plans/56): an archive or the 记忆簿 saved.
const HOOKS = /\bMvu\.events\b|\bmag_(?:variable_|command_parsed|before_message_update)|\beventOn\s*\(\s*['"`](?:compacted|memoryChanged)['"`]/
// SillyTavern's own page: what no sandbox on the server has. Reading its chat (SillyTavern.chat, getContext().chat) is not this.
const HOST_PAGE = /\b(?:parent|top)\.document\b|\bwindow\.(?:parent|top)\b(?!\s*\.\s*(?:SillyTavern|TavernHelper|Mvu)\b)|\bdocument\s*\.\s*(?:querySelector|getElementBy|getElementsBy|createElement|body|head|documentElement|addEventListener)|\.showModal\s*\(|\$\(\s*['"`]|\bjQuery\s*\(\s*['"`]/

/**
 * Whether a script runs in the server's sandbox: it follows MVU's events and leaves SillyTavern's page alone, or registers
 * request hooks or background tasks, or picks the memories. One that registers a slash command too also runs on the page, where the input box is, for that alone
 * (shared/th-api.js runsOnPage).
 */
export function runsOnServer(code) {
  const text = String(code ?? '')
  return (HOOKS.test(text) && !HOST_PAGE.test(text)) || registersTransport(text) || registersRecall(text) || registersBackground(text)
}

// 插件请求钩子 (plans/53 第 2 节, server/transport.mjs): a call of CicaTavern.transport.register, the whole name, with or
// without optional chaining, a name in brackets read as one. Not the word `transport` alone, nor the call where it is
// only written about (a comment) or quoted (a string, a regular expression); one in a template literal's `${…}` is one.
const TRANSPORT_CALL = /\bCicaTavern\s*(?:\?\.|\.)\s*transport\s*(?:\?\.|\.)\s*register\s*(?:\?\.\s*)?\(/
// 插件挑记忆 (plans/91): a call of CicaTavern.memory.provideRecall, read the same way. It runs in the same sandbox.
const RECALL_CALL = /\bCicaTavern\s*(?:\?\.|\.)\s*memory\s*(?:\?\.|\.)\s*provideRecall\s*(?:\?\.\s*)?\(/
// 插件的后台任务 (plans/91): a call of CicaTavern.background.register, read the same way. It runs in server/background.mjs.
const BACKGROUND_CALL = /\bCicaTavern\s*(?:\?\.|\.)\s*background\s*(?:\?\.|\.)\s*register\s*(?:\?\.\s*)?\(/
// A name in brackets, read as a name: `['register']`, `?.['register']` (its `?.` with it).
const BRACKET_WORD = /(?:\?\.\s*)?\[\s*(['"`])([A-Za-z_$][\w$]*)\1\s*\]/g
const MAX_READ = 2_000_000
// What comes before a `/` that starts a regular expression, not a division: a mark an expression starts after, or one
// of these words (`return /x/`). Read on the last few characters of the code before it.
const BEFORE_PATTERN = /(?:[(,=:[!&|?{};+\-*%<>~^]|\b(?:return|typeof|instanceof|in|of|new|delete|void|throw|case|do|else|yield|await))$/

/** What a `/` follows: the last characters of the code before it, white space at the end left out. */
function lastBit(tail) {
  let end = tail.length - 1
  while (end >= 0 && /\s/.test(tail[end])) end--
  return tail.slice(Math.max(0, end - 11), end + 1)
}

/**
 * The code without its comments and the insides of its strings and regular expressions; a template literal's `${…}` is
 * code and stays. From `start`; `inExpression`: inside a `${`, to its `}`. → [code, where it stopped].
 * Only the last few characters of what it made are read back (`tail`): reading the whole of it would flatten it each time.
 */
function strip(text, start = 0, inExpression = false) {
  let out = ''
  let tail = ''
  const put = piece => {
    out += piece
    tail = (tail + piece).slice(-32)
  }
  let depth = 0
  let i = start
  for (; i < text.length; i++) {
    const c = text[i]
    if (inExpression && c === '{') depth++
    if (inExpression && c === '}') {
      if (!depth) return [out, i]
      depth--
    }
    if (c === '/' && text[i + 1] === '/') {
      const end = text.indexOf('\n', i)
      i = end < 0 ? text.length : end - 1
      continue
    }
    if (c === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2)
      i = end < 0 ? text.length : end + 1
      put(' ')
      continue
    }
    if (c === '"' || c === "'") {
      for (i++; i < text.length && text[i] !== c && text[i] !== '\n'; i++) if (text[i] === '\\') i++
      put('""')
      continue
    }
    if (c === '`') {
      put('`')
      for (i++; i < text.length && text[i] !== '`'; i++) {
        if (text[i] === '\\') i++
        else if (text[i] === '$' && text[i + 1] === '{') {
          const [inner, end] = strip(text, i + 2, true)
          put(` ${inner} `)
          i = end
        }
      }
      put('`')
      continue
    }
    if (c === '/') {
      const before = lastBit(tail)
      if (!before || BEFORE_PATTERN.test(before)) {
        let inClass = false
        for (i++; i < text.length && text[i] !== '\n'; i++) {
          const d = text[i]
          if (d === '\\') i++
          else if (inClass) inClass = d !== ']'
          else if (d === '[') inClass = true
          else if (d === '/') break
        }
        while (/[A-Za-z]/.test(text[i + 1] ?? '')) i++
        put('/r/')
        continue
      }
    }
    put(c)
  }
  return [out, i]
}

/** The code without its comments and the insides of its strings and regular expressions (strip). */
const codeOnly = text => strip(text)[0]

/** Whether code registers request hooks (CicaTavern.transport.register(...)): what a plugin needs `transport` for. */
export function registersTransport(code) {
  const text = String(code ?? '').slice(0, MAX_READ)
  if (!/transport/.test(text)) return false
  return TRANSPORT_CALL.test(codeOnly(text.replace(BRACKET_WORD, '.$2')))
}
/** Whether code picks the memories of a turn (CicaTavern.memory.provideRecall(...)): what a plugin needs `recall` for. */
export function registersRecall(code) {
  const text = String(code ?? '').slice(0, MAX_READ)
  if (!/provideRecall/.test(text)) return false
  return RECALL_CALL.test(codeOnly(text.replace(BRACKET_WORD, '.$2')))
}
/** Whether code registers background tasks (CicaTavern.background.register(...)): what a plugin needs `background` for. */
export function registersBackground(code) {
  const text = String(code ?? '').slice(0, MAX_READ)
  if (!/background/.test(text)) return false
  return BACKGROUND_CALL.test(codeOnly(text.replace(BRACKET_WORD, '.$2')))
}
// Slash commands (web/slash-commands.js), by every way in: CicaTavern.commands, SillyTavern's SlashCommandParser and its
// older registerSlashCommand. Read as the hooks above are: not where they are only written about.
const COMMANDS = /\bCicaTavern\s*(?:\?\.|\.)\s*commands\b|\{[^{}]*\bcommands\b[^{}]*\}\s*=\s*(?:window\s*\.\s*)?CicaTavern\b|\baddCommandObject(?:Unsafe)?\s*(?:\?\.\s*)?\(|\bSlashCommandParser\s*(?:\?\.|\.)\s*addCommand\s*\(|\bregisterSlashCommand\s*(?:\?\.\s*)?\(/
/** Whether code registers slash commands. */
export function registersCommands(code) {
  const text = String(code ?? '').slice(0, MAX_READ)
  if (!/addCommand|registerSlashCommand|\bcommands\b/.test(text)) return false
  return COMMANDS.test(codeOnly(text.replace(BRACKET_WORD, '.$2')))
}
// Writing the story archive (web/plugin-compaction.js), which only the page asks for: read the same way.
const COMPACTION = /\bCicaTavern\s*(?:\?\.|\.)\s*compaction\b|\{[^{}]*\bcompaction\b[^{}]*\}\s*=\s*(?:window\s*\.\s*)?CicaTavern\b/
/** Whether code writes the story archive, or asks for a compaction (CicaTavern.compaction). */
export const usesCompaction = code => /\bcompaction\b/.test(code) && COMPACTION.test(codeOnly(code.slice(0, MAX_READ).replace(BRACKET_WORD, '.$2')))
// SillyTavern's own page, by the parts of it a script reaches for (its message list, its menus and panels): a card
// frame has its own page instead, with only the input box standing in for SillyTavern's.
const ST_PAGE = /['"`](?:#chat\b|\.mes(?:_text|_block)?\b|#sheld\b|#form_sheld|#send_form|#leftSendForm|#rightSendForm|#extensionsMenu|#extensions_settings2?\b|#top-settings-holder|#top-bar|#movingDivs|#options\b|#character_popup|#WorldInfo|#rm_[a-z_]+|#left-nav-panel|#right-nav-panel)/
// How SillyTavern builds and sends the model's request, by the parts a script reaches into: its live preset settings,
// its tool calls, the events around the request, the request itself. Here the server builds and sends it.
const ST_REQUEST = /\bchatCompletionSettings\b|\bregisterFunctionTool\b|\bToolManager\b|\bCHAT_COMPLETION_(?:SETTINGS|PROMPT)_READY\b|\bchat_completion_(?:settings|prompt)_ready\b|\bGENERATE_(?:AFTER|BEFORE)_(?:DATA|COMBINE_PROMPTS)\b|\bgenerate_(?:after|before)_(?:data|combine_prompts)\b|\/api\/backends\/chat-completions/

const USES = [
  ['buttons', /replaceScriptButtons|appendInexistentScriptButtons|getButtonEvent/],
  ['events', /\beventOn\b|\btavern_events\b/],
  ['book', /getWorldbook|replaceWorldbook|updateWorldbookWith|createWorldbook|getOrCreateChat(?:Lorebook|Worldbook)/],
  ['model', /\bgenerate(?:Raw)?\(/],
  ['vars', /insertOrAssignVariables|updateVariablesWith|replaceVariables/],
  ['messages', /setChatMessages?\b|createChatMessages|deleteChatMessages/],
  ['page', /\$\(\s*['"`]|\bcreateApp\b|\bdocument\.|\bparent\.document\b/],
  ['commands', { test: registersCommands }],
  ['compaction', { test: usesCompaction }],
  // registerMacroLike with a function (plans/58 第 1.5 节): a script on the page puts it in only while the page is open.
  ['fnMacro', /\bregisterMacroLike\s*\(\s*(?:\/|new\s+RegExp\b)/],
]

function addresses(code) {
  return [...code.matchAll(/https?:\/\/[^\s'"`)\\]+/g)].map(match => {
    try {
      return decodeURI(match[0])
    } catch {
      return match[0]
    }
  })
}

const hostOf = url => /^https?:\/\/([^/?#]+)/.exec(url)?.[1] ?? ''

function kindOf(name, code, urls, remote, buttons) {
  // A copy of MVU kept at another address still has its buttons.
  if (urls.some(url => /MagVarUpdate/i.test(url)) || (remote && buttons.includes('重新处理变量'))) return 'mvu'
  if (code.includes('registerMvuSchema')) return 'schema'
  if (remote && [name, ...urls].some(text => /zod|schema|变量结构/i.test(text))) return 'schema-remote'
  if (remote && urls.some(url => /自动更新(?:角色卡|世界书)/.test(url))) return 'updater'
  if (remote && urls.some(url => /世界书强制|自动开启角色卡局部正则|删除角色卡时删除绑定/.test(url))) return 'upkeep'
  // A plugin's request hooks run in a sandbox of their own (transport.mjs), nowhere else; a card's or a preset's nowhere.
  if (!remote && registersTransport(code)) return 'transport'
  if (!remote && registersRecall(code)) return 'recall'
  // Its background tasks too, in another (background.mjs); beside request hooks in one script they are not registered.
  if (!remote && registersBackground(code)) return 'background'
  if (!remote && runsOnServer(code)) return 'hooks'
  return 'custom'
}

// A button's name as its script listens for it, kept as written (shared/th-api.js buttonName); the bar shows it cleaned
// and cut short (buttonLabel).

/** The buttons it shows: none when its author switched them off (Tavern Helper's button.enabled); its code listens all the same. */
const shownButtons = script => (script.button?.enabled === false ? [] : buttonsOf(script))

/**
 * Its own buttons, in either shape cards keep them, then the ones its code puts up by names written out (codeButtons);
 * the ones it hides are left out, each name once.
 */
function buttonsOf(script) {
  const list = Array.isArray(script.button?.buttons) ? script.button.buttons : Array.isArray(script.buttons) ? script.buttons : []
  const set = list.filter(button => button?.visible !== false).map(button => buttonName(button?.name)).filter(Boolean)
  return [...new Set([...set, ...codeButtons(script.content).map(name => buttonName(name)).filter(Boolean)])].slice(0, SHOWN_BUTTONS)
}

// ─── 脚本按钮 from the code (the player's ask, 2026-12-06) ─────────────────────
// Many scripts in SillyTavern put their buttons up only from their code: replaceScriptButtons([{ name: '掷骰', visible:
// true }]) or appendInexistentScriptButtons([...]), with or without the script's id first. Those calls do nothing here
// (the page runs no button bar of a script's own), so the names are read from the code as written: a name in quotes,
// whole. A name kept in a variable or put together while it runs is not read; one with visible: false is left out.
// This runs on the server whenever a card, preset, script or plugin comes in, so it reads the text once, front to back
// (the review of 2026-12-06: a script of nothing but unclosed calls once took minutes): the first MAX_SCAN characters,
// at most MAX_CALLS calls, none inside another one, and nothing after a call that never closes.
// Sticky: tried only where the walk below stands.
const BUTTON_CALL = /(?:replaceScriptButtons|appendInexistentScriptButtons)\s*\(/y
const OPEN = { '(': ')', '[': ']', '{': '}' }
const MAX_SCAN = 400_000
const MAX_CALLS = 50

/** The string or comment starting at `i`: the index of its last character; -1 when it never ends; null when none starts there. */
function quotedEnd(text, i) {
  const c = text[i]
  if (c === '"' || c === "'" || c === '`') {
    for (i++; i < text.length && text[i] !== c; i++) if (text[i] === '\\') i++
    return i < text.length ? i : -1
  }
  if (c === '/' && text[i + 1] === '/') {
    const end = text.indexOf('\n', i)
    return end < 0 ? text.length - 1 : end - 1
  }
  if (c === '/' && text[i + 1] === '*') {
    const end = text.indexOf('*/', i + 2)
    return end < 0 ? -1 : end + 1
  }
  return null
}

/**
 * `text` at its own level, read once: `flat` is it with what is inside each bracket and each comment blanked out (its
 * strings kept), `found` each bracket opening with `open` ({ at, close }). null when something never closes.
 */
function level(text, open) {
  const found = []
  const flat = []
  const stack = []
  let start = -1
  for (let i = 0; i < text.length; i++) {
    const end = quotedEnd(text, i)
    if (end === -1) return null
    if (end !== null) {
      if (!stack.length) flat.push(text[i] === '/' ? ' '.repeat(end - i + 1) : text.slice(i, end + 1))
      i = end
      continue
    }
    const c = text[i]
    if (OPEN[c]) {
      if (!stack.length) start = i
      stack.push(OPEN[c])
    } else if (c === ')' || c === ']' || c === '}') {
      if (stack.pop() !== c) return null
      if (!stack.length) {
        if (text[start] === open) found.push({ at: start, close: i })
        flat.push(text[start] + ' '.repeat(i - start - 1) + c)
      }
    } else if (!stack.length) flat.push(c)
  }
  return stack.length ? null : { found, flat: flat.join('') }
}

/** The index of the bracket closing the one at `from`, past strings and comments; -1 when it never closes. */
function closeOf(text, from) {
  const stack = []
  for (let i = from; i < text.length; i++) {
    const end = quotedEnd(text, i)
    if (end === -1) return -1
    if (end !== null) {
      i = end
      continue
    }
    const c = text[i]
    if (OPEN[c]) stack.push(OPEN[c])
    else if (c === ')' || c === ']' || c === '}') {
      if (stack.pop() !== c) return -1
      if (!stack.length) return i
    }
  }
  return -1
}

// A property's value as a whole string literal: 'x', "x", or `x` with nothing put in.
const NAME_PROP = /(?:^|[\s,])['"]?name['"]?\s*:\s*(?:'((?:\\.|[^'\\\n])*)'|"((?:\\.|[^"\\\n])*)"|`((?:\\.|[^`\\$])*)`)\s*(?:,|$)/
const HIDDEN_PROP = /(?:^|[\s,])['"]?visible['"]?\s*:\s*false\b/

/** The button names a script's code puts up, written out in full (see above), in the order written. */
export function codeButtons(code) {
  const text = String(code ?? '').slice(0, MAX_SCAN)
  if (!text.includes('ScriptButtons')) return []
  const names = []
  let calls = 0
  // One walk over the code: strings and comments stepped over (a call in them puts up nothing), each call read where
  // it is and the walk going on after it.
  for (let i = 0; i < text.length && calls < MAX_CALLS; i++) {
    const end = quotedEnd(text, i)
    if (end === -1) break
    if (end !== null) {
      i = end
      continue
    }
    if (text[i] !== 'r' && text[i] !== 'a') continue
    BUTTON_CALL.lastIndex = i
    const call = BUTTON_CALL.exec(text)
    // A name of its own (TavernHelper.replaceScriptButtons too), not the end of a longer one.
    if (!call || /[\w$]/.test(text[i - 1] ?? '')) continue
    calls++
    const open = i + call[0].length - 1
    const close = closeOf(text, open)
    // Never closed: nothing after it can be told apart from it.
    if (close < 0) break
    const args = text.slice(open + 1, close)
    // The list is the call's own argument (after the script's id, when it gives one), not one kept in a variable.
    for (const list of level(args, '[')?.found ?? []) {
      const items = args.slice(list.at + 1, list.close)
      for (const item of level(items, '{')?.found ?? []) {
        // Only its own properties: a { visible: false } inside it belongs to something else.
        const own = level(items.slice(item.at + 1, item.close), null)
        if (!own || HIDDEN_PROP.test(own.flat)) continue
        const named = NAME_PROP.exec(own.flat)
        const name = named ? (named[1] ?? named[2] ?? named[3]).replace(/\\(.)/g, '$1').trim() : ''
        if (name) names.push(name)
      }
    }
    i = close
  }
  return [...new Set(names)]
}

/**
 * One script as a page and a model can be told about it.
 * @returns {{ name, on, kind, remote, hosts: string[], buttons: string[], uses: string[], missing: string[], stPage: boolean,
 *   stRequest: boolean, about, effect: 'none'|'some'|'lost' }}
 *   missing: the Tavern Helper functions it calls that are not where it runs (web/shared/th-api.js MISSING).
 *   stPage: it reaches for SillyTavern's own page (its message list, its menus), which a card frame does not have.
 *   stRequest: it changes how SillyTavern builds or sends the request (its live preset settings, tool calls, the request
 *   itself), which the server does here.
 *   effect: what is lost of it here. Something the author left off, or that this app does itself, is none.
 */
/** A script's name as a list has it (cleaned, cut). */
export const listedName = name => clip(name, NAME_CHARS)

function describe(script) {
  const name = listedName(script.name)
  const code = String(script.content ?? '')
  const urls = addresses(code)
  const remote = code.length <= LOADER_CHARS && urls.some(url => /\.m?js(?:$|[?#])/.test(url))
  const buttons = buttonsOf(script)
  const kind = kindOf(name, code, urls, remote, buttons)
  const on = script.enabled !== false
  const uses = remote ? [] : USES.filter(([, pattern]) => pattern.test(code)).map(([use]) => use)
  // A schema that is the card's whole program too also runs on the page, as any of the card's own.
  const page = !remote && runsOnPage({ kind, remote, uses })
  const runs = kind === 'hooks' || page
  const missing = runs ? missingCalls(code, kind === 'hooks' ? 'server' : 'page').slice(0, SHOWN_MISSING) : []
  const stPage = page && ST_PAGE.test(code)
  const stRequest = runs && ST_REQUEST.test(code)
  // A script that runs here loses what the stand-in lacks; one loaded from an address runs too (with the network
  // library switch on), but what it does cannot be told.
  const effect = !on || ['mvu', 'upkeep'].includes(kind) || (kind === 'schema' && !page) ? 'none'
    : runs ? (missing.length || stPage || stRequest ? 'some' : 'none')
    : 'some'
  return {
    name,
    on,
    kind,
    remote,
    hosts: [...new Set(urls.map(hostOf).filter(Boolean))].slice(0, 3),
    buttons: runs || kind === 'custom' ? shownButtons(script) : [],
    uses,
    missing,
    stPage,
    stRequest,
    // The tools everyone knows come with a whole readme: what they are is said here already.
    about: runs || kind === 'custom' ? clip(String(script.info ?? '').replace(/[#*]/g, ' '), ABOUT_CHARS) : '',
    effect,
  }
}

/** The scripts in a card's file (helperScriptsOf) → what each one is. */
/** What a script is, as the app runs it (kindOf): 'hooks' runs on the server; the workshop's scan counts by it too. */
export const scriptKind = (name, content) => describe({ name, content }).kind

export function helperSummary(scripts) {
  return (scripts ?? []).slice(0, MAX_LIST).map(describe)
}

/** A list kept on a card: it came through a file, so only its shape is taken on trust. */
export function cleanHelperList(list) {
  if (!Array.isArray(list)) return null
  const strings = (value, max) => (Array.isArray(value) ? value.map(item => clip(item, max)).filter(Boolean) : [])
  return list.slice(0, MAX_LIST).filter(item => item && KINDS.has(item.kind)).map(item => ({
    name: clip(item.name, NAME_CHARS),
    on: item.on !== false,
    kind: item.kind,
    remote: item.remote === true,
    hosts: strings(item.hosts, 80).slice(0, 3),
    buttons: (Array.isArray(item.buttons) ? item.buttons : []).map(name => buttonName(name)).filter(Boolean).slice(0, SHOWN_BUTTONS),
    uses: strings(item.uses, 20).filter(use => USES.some(([known]) => known === use)),
    missing: strings(item.missing, 40).filter(name => /^[A-Za-z]+$/.test(name)).slice(0, SHOWN_MISSING),
    stPage: item.stPage === true,
    stRequest: item.stRequest === true,
    about: clip(item.about, ABOUT_CHARS),
    effect: ['none', 'some', 'lost'].includes(item.effect) ? item.effect : 'lost',
  }))
}

const USE_WORDS = { buttons: '脚本按钮', events: '跟着对话事件自动运行', book: '读写世界书', model: '自己调用模型', vars: '改变量', messages: '改聊天消息', page: '在页面上加界面', commands: '登记斜杠命令', fnMacro: '用函数注册宏（这种宏只在页面开着时才展开）' }
const KIND_WORDS = {
  mvu: 'MVU 框架，这个应用已内置',
  schema: '变量规则，这个应用已读进来照着用',
  'schema-remote': '变量规则，放在网上读不到：变量照常更新，范围和默认值不生效',
  upkeep: '管 SillyTavern 设置的小工具，这里用不上',
  updater: '检查作者更新的工具，这里不会自动更新',
  hooks: '跟着变量更新执行的脚本，这个应用在服务器的沙盒里照样运行',
  transport: '插件的请求钩子（改写发给模型的请求和收到的回复），只在插件里、玩家允许后运行；卡和预设里的不运行',
  recall: '替应用挑每一轮想起哪些记忆的脚本，只在插件里运行；卡和预设里的不运行',
  background: '页面关着时也自己运行的后台任务，只在插件里运行；卡和预设里的不运行',
  custom: '打开对话时在页面上运行，和同一张卡（或同一个预设）的其他页面脚本在同一个隔离框架里',
}

function scriptLine(item) {
  const what = !item.on ? '作者关着，没在用'
    : item.kind === 'schema' && runsOnPage(item) ? `${KIND_WORDS.schema}；它也是这张卡的程序，${KIND_WORDS.custom}${item.stPage ? '；改 SillyTavern 自己页面（消息列表、菜单）的部分不起作用' : ''}`
    : item.kind !== 'custom' && item.kind !== 'hooks' ? KIND_WORDS[item.kind]
    : item.kind === 'hooks' ? `${KIND_WORDS.hooks}${item.uses.includes('model') ? '（自己调用模型要玩家允许）' : ''}${runsOnPage(item) ? '；它登记的斜杠命令在页面上运行' : ''}`
    : item.remote ? `从网址加载（${item.hosts.join('、')}），内容不在卡里；联网时在页面上运行`
    : `${KIND_WORDS.custom}${item.uses.length ? `，会${item.uses.map(use => USE_WORDS[use]).join('、')}` : ''}${item.stPage ? '；改 SillyTavern 自己页面（消息列表、菜单）的部分不起作用' : ''}`
  const lacking = item.missing?.length ? `；这些函数这里没有：${item.missing.join('、')}` : ''
  return `- 「${item.name}」：${what}${lacking}${item.buttons.length ? `；按钮：${item.buttons.join('、')}` : ''}${item.about ? `；作者说明：${item.about}` : ''}`
}

/**
 * 对话修改's view of them, when the request is about them: what each is, and the text of the ones it can read (those named,
 * or every one when none is), so what they do can be written another way. Nothing when the request has nothing to do with them.
 * @param helpers - { list: helperSummary(), scripts: the same scripts with their text, or null when only the list was kept }
 */
export function helperBlock(helpers, text) {
  const list = helpers?.list ?? []
  if (!list.length) return ''
  const asked = String(text ?? '')
  const named = list.filter(item => item.name && asked.includes(item.name))
  if (!named.length && !/脚本|script|酒馆助手|悬浮|按钮/i.test(asked)) return ''
  const wanted = named.length ? named : list
  let room = ALL_CODE_CHARS
  const code = []
  wanted.forEach(item => {
    const script = helpers.scripts?.[list.indexOf(item)]
    if (!script || !item.on || item.kind !== 'custom' || item.remote || room <= 0) return
    const body = String(script.content ?? '').slice(0, Math.min(CODE_CHARS, room))
    room -= body.length
    code.push(`<helper_code name="${item.name.replace(/"/g, '')}">\n${body}\n</helper_code>`)
  })
  return [
    '<helper_scripts>',
    '这张卡带的酒馆助手脚本，每条后面说了它在这个应用里怎么运行、缺什么。脚本本身不能改，也不要输出脚本。用户想要的效果是脚本在这里缺的那部分时，读懂它做什么，用你能写的东西（世界书条目、初始变量和更新规则、开场白、卡的字段）做出尽量接近的效果，在 <reply> 里说清哪些做到了、哪些差一点。',
    '你也做不到的（改 SillyTavern 自己的页面、装扩展、换预设）不要假装做到，在 <reply> 里直说。给回复换显示效果可以提正则的「对话修改」，常用开关可以提「快捷开关」，检定、战斗和数值规则可以提「游戏规则」。内容不在卡里的，只能按名字和作者说明猜，猜的要说明。',
    ...list.map(scriptLine),
    ...code,
    '</helper_scripts>',
  ].join('\n')
}

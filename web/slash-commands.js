// Slash commands that a card, a preset, a plugin or an extension registers (plans/86 第 5 节): the player types them in the
// input box, and triggerSlash and 快捷回复 run them as they run the app's own. One registry on this page, nothing kept: a
// command lives as long as the frame that registered it and is there again once that frame has loaded and registers.
//
// A frame's command runs in that frame (asked by message, its answer the pipe), an extension's is a function called here.
// It acts with the rights of whoever registered it, never those of whoever calls it: what the frame asks of the page while
// it runs is asked in its own name. Typed by the player, it counts as pressed in that frame (compat.js pressedFor).
import { frameKeys, frameListens } from '/compat.js'
import { t } from '/i18n.js'
import { TYPED_COMMANDS, commandHelp, isBuiltInCommand } from '/shared/slash-names.js'

const refuse = (message, code, more) => Object.assign(new Error(message), { code }, more)
const oneLine = (value, most) => {
  const chars = Array.from(String(value ?? '').replace(/\s+/g, ' ').trim())
  return chars.length > most ? chars.slice(0, most - 1).join('') + '…' : chars.join('')
}
// What SillyTavern takes for something else at a command's start, and what ends a name in a script.
const NOT_A_NAME = /^(?:[/#:]|parser-flag|breakpoint)|[\s|]|:}$/
const nameOfCommand = value => String(value ?? '').trim().toLowerCase()
/** An argument as text: a closure's is what is written in it (`triggerSlash(text)` runs it). */
const textOf = value => (Array.isArray(value) ? value.map(textOf).join(' ') : value && typeof value === 'object' ? String(value.source ?? '') : String(value ?? ''))
/** The same for a frame, which tells a closure from text (SillyTavern's callbacks get one to execute). */
const forFrame = value => (Array.isArray(value) ? value.map(forFrame) : value && typeof value === 'object' ? { closure: String(value.source ?? '') } : String(value ?? ''))

/**
 * @param options.nameOf - an owner (a card's id, preset:<id>, plugin:<id>…) as the player knows it.
 * @param options.orderOf - where an owner stands in the list (a card's before the plugins').
 * @param options.belongs - (owner): whether its commands are ones of the open chat (its card's, its preset's, a plugin's).
 * @param options.pressed - (owner): the player typed a command of its, as a press in its frame.
 * @param options.log - (message): a line in 错误日志, for a registration that had no way to fail before its writer's eyes.
 */
export function initSlashCommands({ nameOf, orderOf, belongs, pressed, log }) {
  // name or alias → its registrations, the newest last: { owner, name, aliases, help, args, split, count, quotes, from, run, frame, alive }
  const commands = new Map()
  // Every name there was since the page opened → its registration: one that is not up now is told from words that are none.
  const known = new Map()
  const listeners = new Set()
  const told = new Set()
  const changed = () => { for (const fn of [...listeners]) fn() }

  const liveOf = name => {
    const all = commands.get(name)
    if (!all) return []
    const live = all.filter(one => one.alive())
    if (!live.length) commands.delete(name)
    else if (live.length < all.length) commands.set(name, live)
    return live
  }
  /** Of two pages in replies, whether `one`'s is above `other`'s: they load in any order, and the later reply's answers. */
  const above = (one, other) => Boolean(one.frame?.closest('.msg') && other.frame?.closest('.msg') && one.frame.compareDocumentPosition(other.frame) & Node.DOCUMENT_POSITION_FOLLOWING)
  const newest = name => liveOf(nameOfCommand(name)).reduce((last, one) => (last && above(one, last) ? last : one), null)
  const fromOf = entry => entry.from || nameOf(entry.owner)
  const drop = entry => {
    let gone = false
    for (const name of [entry.name, ...entry.aliases]) {
      const left = (commands.get(name) ?? []).filter(one => one !== entry)
      gone = gone || left.length < (commands.get(name)?.length ?? 0)
      if (left.length) commands.set(name, left)
      else commands.delete(name)
    }
    return gone
  }

  /** Throws when `owner` may not have the name: one of the app's own, or another's while that one is up. */
  function mustBeFree(name, owner) {
    if (isBuiltInCommand(name)) throw refuse(t`/${name} 是应用自带的命令，换一个名字`, 'taken')
    const holder = liveOf(name).find(one => one.owner !== owner)
    if (holder) throw refuse(t`/${name} 已经是「${fromOf(holder)}」的命令了，换一个名字`, 'taken')
  }

  /**
   * One command → a function that takes it away. Throws { code: 'invalid' | 'taken' }.
   * @param entry.owner - whose it is: `ext:<id>` for an extension's.
   * @param entry.from - its name as the player reads it, where `nameOf` does not know the owner.
   * @param entry.args - [{ name, about }] for the list; one with no name is about the words after the command.
   * @param entry.run - ({ args, text, chatId, by: 'player' | 'script' }) → the pipe (or a promise of it).
   * @param entry.alive - whether what registered it is still there.
   * Registered again by the same owner, the newest answers (a card's page in each reply registers the same command).
   */
  function register({ owner, name, aliases = [], help = '', args = [], run, alive = () => true, from = '', loose = false, ...more }) {
    const own = nameOfCommand(name)
    if (typeof run !== 'function') throw refuse(t`登记命令要写 name 和 run`, 'invalid')
    const others = [...new Set((Array.isArray(aliases) ? aliases : []).map(nameOfCommand))].filter(one => one && one !== own)
    for (const one of [own, ...others]) if (!one || NOT_A_NAME.test(one)) throw refuse(t`命令名不能是空的，不能有空格和 |，也不能用 / # : 开头：${one}`, 'invalid')
    mustBeFree(own, owner)
    const entry = {
      owner, name: own, from: oneLine(from, 60), help: oneLine(help, 200), run, alive,
      args: (Array.isArray(args) ? args : []).slice(0, 20).map(one => ({ name: String(one?.name ?? '').trim(), about: oneLine(one?.about, 80) })).filter(one => one.name || one.about),
      split: more.split === true, count: Number.isInteger(more.count) ? more.count : 0, quotes: more.quotes === true, frame: more.frame ?? null,
      // SillyTavern's way in cannot be told of a refusal: there a command keeps its name without the alias another has.
      aliases: others.filter(one => {
        try {
          mustBeFree(one, owner)
          return true
        } catch (error) {
          if (!loose) throw error
          tell(owner, from, error.message)
          return false
        }
      }),
    }
    // Once from the same place: its code ran again, or changed its mind.
    for (const old of liveOf(own).filter(one => one.name === own && one.frame === entry.frame)) drop(old)
    for (const one of [own, ...entry.aliases]) {
      commands.set(one, [...liveOf(one), entry])
      known.set(one, entry)
    }
    changed()
    return () => {
      if (!drop(entry)) return
      // Taken away by its own code: a word like any other again.
      for (const one of [own, ...entry.aliases]) if (!commands.has(one)) known.delete(one)
      changed()
    }
  }
  function tell(owner, from, message) {
    const line = `${from || nameOf(owner)}: ${message}`
    if (told.has(line)) return
    told.add(line)
    log(line)
  }

  // Each frame's own: the id it gave a command → its remove.
  const ofFrame = new WeakMap()
  // A frame's window → a mark for it. A command keeps the mark, never the window: that would keep the whole page of a
  // frame taken away in memory (render.js holds on to the elements).
  const marks = new WeakMap()
  const markOf = window => {
    if (!marks.has(window)) marks.set(window, {})
    return marks.get(window)
  }

  // ─── A frame's command: asked by message, answered by commandAnswer ───
  const asked = new Map() // run id → { entry, resolve, reject }
  let last = 0
  let timer = 0
  const settle = (id, error, value) => {
    const one = asked.get(id)
    if (!one) return
    asked.delete(id)
    if (!asked.size) timer = clearInterval(timer) ?? 0
    error ? one.reject(error) : one.resolve(value)
  }
  // No time limit: a command may wait for the player or a model. It ends with the frame.
  const sweep = () => {
    for (const [id, { entry }] of [...asked]) if (!entry.alive()) settle(id, refuse(t`「${fromOf(entry)}」的 /${entry.name} 没做完：它所在的界面关掉或重新加载了`, 'gone', { inReply: Boolean(entry.frame) && !entry.frame.dataset.script }))
  }
  const askFrame = (entry, id, said) => new Promise((resolve, reject) => {
    const run = ++last
    asked.set(run, { entry, resolve, reject })
    if (!timer) timer = setInterval(sweep, 250)
    entry.frame.contentWindow.postMessage({ agentTavernCommand: { run, id, ...said } }, '*')
  })

  /** Run a registered command: `call` is { given: [[key, value]…], unnamed, chatId, by } as web/stscript.js has them. */
  async function run(name, { given = [], unnamed = '', chatId = '', by = 'script' }) {
    const entry = newest(name)
    if (!entry) return ''
    if (by === 'player') pressed(entry.owner)
    const said = { args: Object.fromEntries(given.map(([key, value]) => [key, textOf(value)])), text: textOf(unnamed), chatId, by }
    return entry.run(entry.frame ? { ...said, given: given.map(([key, value]) => [key, forFrame(value)]), unnamed: forFrame(unnamed) } : said)
  }

  const usageOf = args => args.map(({ name, about }) => (name ? `${name}=${about}` : about)).join(' ')
  /** What is up now, each command once: a card's, the plugins', then the app's own that can be typed. `usage`: what goes after the name. */
  function list() {
    const own = [...commands.keys()].map(name => newest(name)).filter(Boolean)
    const found = [...new Set(own)].sort((a, b) => orderOf(a.owner) - orderOf(b.owner))
    const words = commandHelp({ t })
    return [
      ...found.map(entry => ({ name: entry.name, aliases: entry.aliases.filter(one => newest(one)?.owner === entry.owner), help: entry.help, usage: usageOf(entry.args), from: fromOf(entry), builtIn: false })),
      ...TYPED_COMMANDS.map(name => ({ name, aliases: [], help: words[name].help, usage: words[name].args, from: '', builtIn: true })),
    ]
  }

  return {
    register, run, list,
    has: name => Boolean(newest(name)),
    /** How the runner reads its arguments (web/stscript.js `registered`), or null for a name that is none. */
    shape: name => {
      const entry = newest(name)
      return entry && { args: entry.args.map(one => one.name).filter(Boolean), split: entry.split, count: entry.count, quotes: entry.quotes }
    },
    /** Whose command this was, when it was one of this chat's since the page opened and is not up now; else ''. */
    wasHere: name => {
      const own = nameOfCommand(name)
      return known.has(own) && belongs(known.get(own).owner) && !newest(own) ? fromOf(known.get(own)) || t`脚本` : ''
    },
    /** The player sent it as words: a word like any other, till it is registered again. */
    forget: name => known.delete(nameOfCommand(name)),
    onChange: fn => {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
    // What the frames ask (compat.js installFrameBridge).
    handlers: {
      commandSet({ id, off, name, aliases, help, args, split, count, quotes, loose }, { card, frame: frameId, window }) {
        const frame = document.querySelector(`iframe[data-frame="${CSS.escape(frameId)}"]`)
        if (!frame) return null
        const own = ofFrame.get(frame) ?? new Map()
        ofFrame.set(frame, own)
        if (off) {
          own.get(id)?.()
          own.delete(id)
          return null
        }
        const key = frameKeys.get(frame)
        const mark = markOf(window)
        const entry = {
          owner: card, name, aliases, help, args, split, count, quotes, loose: loose === true, frame,
          alive: () => frameListens(frame) && frameKeys.get(frame) === key && marks.get(frame.contentWindow) === mark,
          run: said => askFrame(entry, id, said),
        }
        try {
          own.set(id, register(entry))
          return null
        } catch (error) {
          if (!entry.loose) throw error
          tell(card, '', error.message)
          return { refused: error.message, code: error.code }
        }
      },
      commandsList: () => list().map(({ usage: _usage, ...one }) => one),
      /** Only from the frame that was asked. */
      commandAnswer({ run: id, none, error, value }, { window }) {
        const one = asked.get(id)
        if (!one || one.entry.frame.contentWindow !== window) return
        if (none) settle(id, null, '')
        else if (typeof error === 'string') settle(id, refuse(t`「${fromOf(one.entry)}」的 /${one.entry.name} 出错了：${error.slice(0, 500)}`, 'failed'))
        else settle(id, null, value)
      },
    },
  }
}

// @ts-check
// The slash commands the app itself has (web/stscript.js, web/app.js runFrameSlash): their names, which no card, plugin or
// extension may take (web/slash-commands.js), and what the list over the input box says of those the player can type
// (web/slash-list.js). The names that do nothing here (stscript.js COSMETIC: /theme, /bg…) are not among them: those may
// be taken. test/slash-names.test.mjs holds this to the code that runs them.

/** Run as commands when the player types them; any other word after a slash is a command only once registered. In the list's order. */
export const TYPED_COMMANDS = Object.freeze([
  'hideold', 'hide', 'unhide', 'cut', 'del', 'regenerate', 'continue', 'stop',
  'setinput', 'send', 'sys', 'narrator', 'trigger', 'sendas', 'comment',
  'echo', 'popup', 'input', 'buttons', 'gen', 'genraw', 'messages', 'message', 'getchatname',
  'setvar', 'getvar', 'addvar', 'incvar', 'decvar', 'flushvar', 'setglobalvar', 'getglobalvar', 'addglobalvar', 'incglobalvar', 'decglobalvar', 'flushglobalvar',
  'let', 'var', 'if', 'while', 'times', 'run', 'add', 'sub', 'mul', 'div', 'mod', 'max', 'min',
])

/** The rest: known in a script, not when typed first. */
const SCRIPT_COMMANDS = [
  'pass', 'return', 'abort', 'break', 'pow', 'abs', 'sqrt', 'round', 'floor', 'ceil', 'sin', 'cos', 'log', 'rand',
  'len', 'length', 'trim', 'upper', 'lower', 'substr', 'replace', 'delay', 'wait',
  'setentryfield', 'getentryfield', 'findentry',
  // The server's scripts have these (server/card-scripts.mjs).
  'inject', 'flushinject', 'flushinjects',
  // What /continue is in Chinese (app.js CONTINUE_COMMAND).
  '继续', // i18n-ignore: a command
]

const BUILT_IN = new Set([...TYPED_COMMANDS, ...SCRIPT_COMMANDS])
export const isBuiltInCommand = name => BUILT_IN.has(String(name).toLowerCase())

/** What each typed command does: name → { args, help }. @param t - the page's t */
export const commandHelp = ({ t }) => ({
  hideold: { args: '10', help: t`只留最近几层，更早的都隐藏；不写数字就打开窗口` },
  hide: { args: '1-20', help: t`隐藏这几层，不再发给模型` },
  unhide: { args: '1-20', help: t`取消隐藏这几层` },
  cut: { args: '3-5', help: t`删掉这几层` },
  del: { args: '2', help: t`删掉最后几层` },
  regenerate: { args: '', help: t`重新生成最新的回复` },
  continue: { args: '', help: t`接着最新的回复往下写` },
  stop: { args: '', help: t`停止生成` },
  setinput: { args: t`文字`, help: t`把文字放进输入框` },
  send: { args: t`文字`, help: t`把文字放进输入框，后面接 | /trigger 就发出去` },
  sys: { args: t`文字`, help: t`旁白，和 /send 一样放进输入框` },
  narrator: { args: t`文字`, help: t`同 /sys` },
  trigger: { args: '', help: t`把输入框里的话发出去` },
  sendas: { args: t`name=名字 文字`, help: t`替角色加一条消息` },
  comment: { args: t`文字`, help: t`弹一行字，不进对话` },
  echo: { args: t`文字`, help: t`弹一行提示` },
  popup: { args: t`文字`, help: t`弹一个窗口显示文字` },
  input: { args: t`问题`, help: t`弹窗问你一句，答案交给下一个命令` },
  buttons: { args: t`labels=["甲","乙"] 问题`, help: t`弹出几个按钮，点了哪个交给下一个命令` },
  gen: { args: t`要求`, help: t`带着剧情问一次模型，回答交给下一个命令` },
  genraw: { args: t`要求`, help: t`不带剧情问一次模型，回答交给下一个命令` },
  messages: { args: '1-5', help: t`取这几层的文字，交给下一个命令` },
  message: { args: '3', help: t`同 /messages` },
  getchatname: { args: '', help: t`取这段对话的标题` },
  setvar: { args: t`key=名字 值`, help: t`设一个对话变量` },
  getvar: { args: t`名字`, help: t`取一个对话变量` },
  addvar: { args: t`key=名字 值`, help: t`对话变量加上一个数，或接上一段字` },
  incvar: { args: t`名字`, help: t`对话变量加一` },
  decvar: { args: t`名字`, help: t`对话变量减一` },
  flushvar: { args: t`名字`, help: t`删掉一个对话变量` },
  setglobalvar: { args: t`key=名字 值`, help: t`设一个全局变量，所有对话共用` },
  getglobalvar: { args: t`名字`, help: t`取一个全局变量` },
  addglobalvar: { args: t`key=名字 值`, help: t`全局变量加上一个数，或接上一段字` },
  incglobalvar: { args: t`名字`, help: t`全局变量加一` },
  decglobalvar: { args: t`名字`, help: t`全局变量减一` },
  flushglobalvar: { args: t`名字`, help: t`删掉一个全局变量` },
  let: { args: t`名字 值`, help: t`设一个只在这串命令里用的变量` },
  var: { args: t`名字 值`, help: t`读或改 /let 设的变量` },
  if: { args: t`left=甲 rule=eq right=乙 {: 命令 :}`, help: t`条件成立才执行` },
  while: { args: t`left=甲 rule=lt right=乙 {: 命令 :}`, help: t`条件成立就反复执行` },
  times: { args: t`3 {: 命令 :}`, help: t`执行几遍` },
  run: { args: t`名字`, help: t`执行 /let 存下的一串命令` },
  add: { args: '1 2 3', help: t`相加` },
  sub: { args: '5 2', help: t`相减` },
  mul: { args: '2 3', help: t`相乘` },
  div: { args: '6 2', help: t`相除` },
  mod: { args: '7 3', help: t`取余数` },
  max: { args: '1 5 3', help: t`取最大的` },
  min: { args: '1 5 3', help: t`取最小的` },
})

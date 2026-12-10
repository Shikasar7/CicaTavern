// 创作者工具包 (plans/35 第二节「Schema 和接口参考」「技能包」): what scripts/creator-kit.mjs build writes besides the
// tool, all of it from the app's code, so the kit says what this version of the app does:
//   spec/<kind>.md, spec/schema/<kind>.schema.json   from the field tables (server/workshop/fields.mjs)
//   spec/checks.md                                   the codes the checks give (server/workshop/checks.mjs CHECK_CODES)
//   api/tavern-helper.md                             Tavern Helper as the app has it (web/shared/th-api.js)
//   api/cicatavern.md                                the CicaTavern object (the @api lines in web/compat.js)
//   skills/claude-code/cicatavern-workshop/SKILL.md, skills/codex/AGENTS.snippet.md
// Every page says it is generated and from what; the hand-written pages (README, AGENTS.md, tutorial/) link to them.
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { FIELDS, LIMITS, rowsOf, schemaOf, WORKSHOP_SINCE } from '../server/workshop/fields.mjs'
import { CHECK_CODES } from '../server/workshop/checks.mjs'
import { ABILITIES } from '../server/workshop/scan.mjs'
import { FRAME_OP_NEEDS, IFRAME_EVENTS, MISSING, MVU_EVENTS, SANDBOX_NEEDS, SLASH_INPUT, SLASH_NEEDS, SLASH_SENDS, TAVERN_EVENTS, TH_FUNCTIONS } from '../web/shared/th-api.js'

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const SCHEMA_BASE = 'https://cicatavern.com/creator-kit/schema'
const MB = 1024 * 1024

// What each ability means to a player (web/workshop.js USES says the same in the app; test/workshop-kit-spec.test.mjs
// keeps every ABILITIES code here).
export const ABILITY_WORDS = Object.freeze({
  vars: '读写这段故事的状态数值（变量）',
  messages: '读和修改最近的几条消息',
  book: '修改这段故事用的设定和正则（不影响别的对话）',
  preset: '改预设',
  inject: '给模型加额外的指示',
  audio: '播放声音',
  buttons: '添加快捷按钮',
  send: '自己替玩家发送消息（投稿时要写理由）',
  model: '自己调用模型，每次都计费（投稿时要写理由）',
  net: '连接网络（投稿时要写理由）',
  remote: '从网上加载代码运行（官方的工坊不收）',
  panel: '在右栏放一块面板（插件）',
  settings: '在设置里放自己的一页（插件）',
})

// Which codes each kind's check may give (the spec page lists them with how to fix).
const CODES_OF = {
  card: ['file-too-big', 'card-unreadable', 'pack-manifest', 'card-check-error', 'remote-code', 'scripts-why-missing', 'scripts-present', 'prompt-code', 'schema-skipped', 'file-ref-unpacked'],
  cicapack: ['file-too-big', 'card-unreadable', 'pack-manifest', 'card-check-error', 'remote-code', 'scripts-present', 'kit-outdated', 'file-ref-unpacked'],
  mod: ['file-too-big', 'mod-unreadable', 'mod-for-mismatch', 'remote-code', 'scripts-why-missing', 'scripts-present', 'urls-inside', 'kit-outdated'],
  plugin: ['file-too-big', 'plugin-unreadable', 'remote-code', 'scripts-why-missing', 'plugin-code', 'kit-outdated', 'file-ref-unpacked'],
  palette: ['json-unreadable', 'palette-invalid', 'palette-contrast', 'palette-picture', 'kit-outdated'],
  look: ['json-unreadable', 'look-invalid', 'look-trimmed', 'look-pictures', 'kit-outdated'],
  genre: ['json-unreadable', 'genre-invalid', 'genre-summary', 'kit-outdated'],
  preset: ['json-unreadable', 'preset-invalid', 'preset-empty', 'pack-runs-code', 'prompt-read', 'prompt-code', 'urls-inside', 'file-ref-unpacked'],
  regex: ['json-unreadable', 'regex-none', 'regex-too-many', 'regex-too-long', 'regex-invalid', 'regex-slow', 'regex-no-placement', 'pack-runs-code', 'prompt-read', 'urls-inside', 'file-ref-unpacked'],
  worldbook: ['json-unreadable', 'worldbook-invalid', 'worldbook-empty', 'worldbook-never', 'worldbook-template', 'pack-runs-code', 'prompt-code', 'urls-inside', 'file-ref-unpacked'],
  style: ['style-none', 'style-empty', 'pack-runs-code', 'prompt-read'],
  item: [],
}

// Says which code made it (the version building the kit), apart from what it is for (适用: the kind's oldest version).
const generated = (from, version) => `<!-- 由 scripts/creator-kit.mjs build 按 CicaTavern ${version} 的代码生成（${from}），不要手改：改应用代码再生成。 -->\n`
const cell = text => String(text ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' ')
const table = (head, rows) => [`| ${head.join(' | ')} |`, `| ${head.map(() => '---').join(' | ')} |`, ...rows.map(row => `| ${row.map(cell).join(' | ')} |`)].join('\n')

/** Each kind's JSON Schema, by kind. */
export function schemas() {
  return Object.fromEntries(Object.entries(FIELDS).map(([kind, spec]) => [kind, {
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    $id: `${SCHEMA_BASE}/${kind}.schema.json`,
    title: `CicaTavern ${spec.title}`,
    ...schemaOf(spec.root),
  }]))
}

function kindPage(kind, spec, version) {
  const codes = CODES_OF[kind] ?? []
  return [
    generated('server/workshop/fields.mjs、checks.mjs', version),
    `# ${spec.title}（${kind}）`,
    '',
    `适用：CicaTavern ${spec.since} 起。${spec.about}`,
    '',
    `- 文件：${spec.file}`,
    kind === 'item' ? '' : `- Schema：[schema/${kind}.schema.json](schema/${kind}.schema.json)（\`node tools/cica-workshop.mjs schema ${kind}\` 也能打印）`,
    kind === 'item' ? '' : `- 检查：\`node tools/cica-workshop.mjs check <文件或文件夹> --json\``,
    '',
    '## 字段',
    '',
    '「必填」的缺了检查会报错；有上限的超了会被截掉或报错。没列出的字段原样保留、应用不读。',
    '',
    table(['字段', '类型', '必填', '限制', '说明'], rowsOf(spec.root)),
    '',
    ...(spec.notes.length ? ['## 要注意', '', ...spec.notes.map(note => `- ${note}`), ''] : []),
    ...(codes.length ? ['## 检查会报的', '', `全部代码见 [checks.md](checks.md)。`, '', table(['代码', '级别', '怎么改'], codes.map(code => [`\`${code}\``, LEVELS[CHECK_CODES[code].level], CHECK_CODES[code].fix])), ''] : []),
  ].filter(line => line !== null).join('\n').replace(/\n{3,}/g, '\n\n')
}

const LEVELS = { error: 'error（投不了稿）', warn: 'warn（多半有问题）', info: 'info（审核时人会看）' }

function checksPage(version) {
  return [
    generated('server/workshop/checks.mjs CHECK_CODES', version),
    '# 检查代码',
    '',
    `适用：CicaTavern ${WORKSHOP_SINCE} 起。\`node tools/cica-workshop.mjs check <路径> --json\` 输出的每一条是 \`{ code, level, where, message, fix }\`：`,
    '',
    '- `code`：下表的代码，一旦发布就不改含义；',
    '- `level`：`error` 投不了稿，必须改；`warn` 多半有问题，看一下；`info` 是审核时人会看的地方，不用改；',
    '- `where`：在文件的哪里（字段、条目、文件名）；',
    '- `message`：中文的说明；',
    '- `fix`：一句话说怎么改（「检查这张卡」的那几条给的是它自己的修改建议）。',
    '',
    '有 error 时命令的退出码是 1，没有是 0，命令本身出错是 2。应用投稿前和工坊审核用的是同一套检查，所以 check 没有 error，投稿前的程序检查也会过；但审核时人还会看图片、分级、真人、搬运和代码的用途。',
    '',
    table(['代码', '级别', '怎么改'], Object.entries(CHECK_CODES).map(([code, one]) => [`\`${code}\``, LEVELS[one.level], one.fix])),
    '',
  ].join('\n')
}

function indexPage(version) {
  return [
    generated('server/workshop/fields.mjs', version),
    '# 格式说明',
    '',
    `适用：CicaTavern ${WORKSHOP_SINCE} 起（工坊和所有种类的作品都是 3.0.0 起）。每种作品的文件说明。每页有字段表、上限和检查会报的代码；同名的 \`schema/*.schema.json\` 是 JSON Schema。`,
    '',
    table(['种类', '页面', '文件'], Object.entries(FIELDS).map(([kind, spec]) => [spec.title, `[${kind}.md](${kind}.md)`, spec.file])),
    '',
    `共同的上限：单个文件 ${LIMITS.file / MB} MB；文件包和 mod 投到官方工坊 ${LIMITS.uploadPack / MB} MB（在线提交和「只导出文件」一样；第三方源 ${LIMITS.pack / MB} MB）；缩略图和预览图每张 ${LIMITS.picture / MB} MB、最多 ${LIMITS.previews} 张。`,
    '',
    '检查代码：[checks.md](checks.md)。预设、正则集、世界书、文风这四种也合在 [json-packs.md](json-packs.md) 里列出。',
    '',
  ].join('\n')
}

function jsonPacksPage(version) {
  return [
    generated('server/workshop/fields.mjs', version),
    '# 预设、正则集、世界书、文风',
    '',
    '这四种都是 SillyTavern 导出的 JSON，CicaTavern 按导入时的方式读。都不能带会运行的脚本（`pack-runs-code`）。',
    '',
    ...['preset', 'regex', 'worldbook', 'style'].map(kind => `- [${FIELDS[kind].title}](${kind}.md)：${FIELDS[kind].about}`),
    '',
  ].join('\n')
}

function tavernHelperPage(version) {
  const missingPage = new Set(MISSING.page)
  const missingServer = new Set(MISSING.server)
  const needOf = {}
  // What a call needs a plugin to have declared, by the frame op it makes (FRAME_OP_NEEDS) where the name says it.
  const rows = Object.entries(TH_FUNCTIONS).flatMap(([module, names]) => names.map(name => [`\`${name}\``, module, missingPage.has(name) ? '不支持' : '支持', missingServer.has(name) ? '不支持' : '支持', needOf[name] ?? '']))
  return [
    generated('web/shared/th-api.js', version),
    '# 酒馆助手兼容（Tavern Helper 4.x）',
    '',
    `适用：CicaTavern ${WORKSHOP_SINCE} 起（插件要 3.0.0 起）。CicaTavern 有酒馆助手 4.8 的一部分函数。卡的脚本有两个地方运行：`,
    '',
    '- **页面**：卡片界面、卡脚本、插件的框架里（大部分脚本）；',
    '- **服务器**：跟着变量走的脚本（MVU 的变量规则等），在应用的沙盒里运行，没有页面。',
    '',
    '只用下表里「支持」的函数，不要自己编；调用「不支持」的会失败（未定义或报「不支持」）。`check` 会把卡里调用的不支持函数列出来。',
    '',
    table(['函数', '模块', '页面', '服务器', '备注'], rows),
    '',
    '## 需要声明的能力',
    '',
    '卡和插件的代码能做什么，应用都会读出来写给玩家看；插件只能做声明过的事。投稿时「自己发送」「调用模型」「联网」各要写一句理由。',
    '',
    table(['能力', '说明'], ABILITIES.map(code => [`\`${code}\``, ABILITY_WORDS[code]])),
    '',
    '框架里的请求要什么能力：',
    '',
    table(['请求', '能力'], Object.entries(FRAME_OP_NEEDS).map(([op, need]) => [`\`${op}\``, need === 'card' ? '只有卡自己能用（插件不行）' : `\`${need}\``])),
    '',
    '斜杠命令（`triggerSlash`）要什么能力：',
    '',
    table(['命令', '能力'], [...Object.entries(SLASH_NEEDS).map(([command, need]) => [`/${command}`, `\`${need}\``]), ...SLASH_SENDS.map(command => [`/${command}`, '开始一轮对话：`send`']), ...SLASH_INPUT.map(command => [`/${command}`, '写进输入框：`messages` 或 `send`'])]),
    '',
    '服务器沙盒里的请求：',
    '',
    table(['请求', '能力'], Object.entries(SANDBOX_NEEDS).map(([op, need]) => [`\`${op}\``, `\`${need}\``])),
    '',
    '## 事件',
    '',
    '`eventOn(名字, fn)` 能听的事件：SillyTavern 的（`tavern_events`）、酒馆助手的（`iframe_events`）和 MVU 的。卡自己起的事件名不要和它们重名。',
    '',
    table(['常量', '事件名'], [...Object.entries(TAVERN_EVENTS).map(([key, value]) => [`tavern_events.${key}`, value]), ...Object.entries(IFRAME_EVENTS).map(([key, value]) => [`iframe_events.${key}`, value]), ...Object.entries(MVU_EVENTS).map(([key, value]) => [`Mvu.events.${key}`, value])]),
    '',
  ].join('\n')
}

/** The @api lines of web/compat.js → [{ name, signature, who, about }]. */
export async function cicaTavernApi(root = ROOT) {
  const text = await readFile(path.join(root, 'web', 'compat.js'), 'utf8')
  return [...text.matchAll(/^\s*\/\/ @api (.+)$/gm)].map(match => {
    const [name, signature, who, about] = match[1].split(' | ').map(part => part.trim())
    return { name, signature, who, about }
  })
}

function cicaTavernPage(version, api) {
  return [
    generated('web/compat.js 的 @api 注释', version),
    '# CicaTavern 对象',
    '',
    `适用：CicaTavern ${WORKSHOP_SINCE} 起（插件的 plugin、panel、settingsPage 要 3.0.0 起；卡用的 frameUi、assetUrl、assetIndex 2.9.1 起就有）。卡片界面、卡脚本和插件的框架里有一个全局的 \`CicaTavern\`，是 CicaTavern 自己的功能（酒馆助手的函数见 [tavern-helper.md](tavern-helper.md)）。在 SillyTavern 里没有它：写成 \`window.CicaTavern?.sheet?.()\` 这样，两边都能用。`,
    '',
    '「谁能用」：卡 = 卡自己的框架（卡片界面、卡脚本）；插件 = 插件的框架；别处调用会失败。',
    '',
    table(['名字', '写法', '谁能用', '做什么'], api.map(one => [`\`${one.name}\``, `\`${one.signature}\``, one.who, one.about])),
    '',
  ].join('\n')
}

const SKILL = `---
name: cicatavern-workshop
description: 为 CicaTavern 创意工坊做作品时用：角色卡（含卡片界面、状态栏、游戏规则、带素材的文件包）、插件、mod、预设、正则集、世界书、文风、界面配色、状态栏外观、题材包。用户说「给 CicaTavern 做一张卡」「做个工坊插件」「给这张卡做 mod」「检查能不能投工坊」时用。
---

# CicaTavern 创意工坊

先读创作者工具包的 \`AGENTS.md\`，照里面的工作流做：先问作者，从 \`templates/\` 复制样板，照 \`spec/\` 改，用 \`node tools/cica-workshop.mjs check <路径> --json\` 查到没有 error，再用 \`pack\` 打包，最后交给作者在 CicaTavern 里试玩、由作者本人投稿。

规矩、格式和接口都以工具包里的文件为准，这里不重复。工具包不在手边时，先下载它：\`git clone https://github.com/CicaTavern-Workshop/creator-kit.git\`（国内镜像 \`git clone https://cnb.cool/cicatavern/workshop/creator-kit.git\`）。
`

const CODEX = `<!-- 贴进项目的 AGENTS.md：让 Codex 为 CicaTavern 创意工坊做作品。 -->
## CicaTavern 创意工坊

为 CicaTavern 创意工坊做作品（角色卡、插件、mod、预设、正则集、世界书、文风、界面配色、状态栏外观、题材包）时，先读创作者工具包（https://github.com/CicaTavern-Workshop/creator-kit，国内镜像 https://cnb.cool/cicatavern/workshop/creator-kit）的 \`AGENTS.md\`，照里面的工作流做：从 \`templates/\` 复制样板，照 \`spec/\` 改，用 \`node tools/cica-workshop.mjs check <路径> --json\` 查到没有 error，再 \`pack\`，最后交给作者在 CicaTavern 里试玩、由作者本人投稿。不要替作者投稿，不要生成或读取作者钥匙。
`

/** Every generated file → its text, by its path inside the kit. */
export async function specFiles(root = ROOT) {
  const version = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8')).version
  const out = {}
  for (const [kind, schema] of Object.entries(schemas())) out[`spec/schema/${kind}.schema.json`] = `${JSON.stringify(schema, null, 2)}\n`
  for (const [kind, spec] of Object.entries(FIELDS)) out[`spec/${kind}.md`] = kindPage(kind, spec, version)
  out['spec/checks.md'] = checksPage(version)
  out['spec/README.md'] = indexPage(version)
  out['spec/json-packs.md'] = jsonPacksPage(version)
  out['api/tavern-helper.md'] = tavernHelperPage(version)
  out['api/cicatavern.md'] = cicaTavernPage(version, await cicaTavernApi(root))
  out['skills/claude-code/cicatavern-workshop/SKILL.md'] = SKILL
  out['skills/codex/AGENTS.snippet.md'] = CODEX
  return out
}

/** Writes them under the kit's folder. → the paths written. */
export async function writeSpec(kit = path.join(ROOT, 'creator-kit')) {
  const files = await specFiles()
  for (const [name, text] of Object.entries(files)) {
    const to = path.join(kit, ...name.split('/'))
    await mkdir(path.dirname(to), { recursive: true })
    await writeFile(to, text)
  }
  return Object.keys(files)
}

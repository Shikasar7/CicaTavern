// 创作者工具包 (plans/35 第二节「Schema 和接口参考」「技能包」): what scripts/creator-kit.mjs build writes besides the
// tool, all of it from the app's code, so the kit says what this version of the app does:
//   spec/<kind>.md, spec/schema/<kind>.schema.json   from the field tables (server/workshop/fields.mjs)
//   spec/checks.md                                   the codes the checks give (server/workshop/checks.mjs CHECK_CODES)
//   api/tavern-helper.md                             Tavern Helper as the app has it (web/shared/th-api.js)
//   api/cicatavern.md                                the CicaTavern object (the @api lines in web/compat.js)
//   api/cicatavern.d.ts                              the same object as TypeScript declarations (types/plugin-api.d.ts)
//   api/ejs.md                                       what an EJS template can call (server/template.mjs's sandbox)
//   knowledge/README.md                              the knowledge pages' table of contents (scripts/creator-kit-kb.mjs)
//   skills/claude-code/cicatavern-workshop/SKILL.md, skills/codex/AGENTS.snippet.md
// Every page says it is generated and from what; the hand-written pages (README, AGENTS.md, tutorial/) link to them.
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { FIELDS, LIMITS, rowsOf, schemaOf, WORKSHOP_SINCE } from '../server/workshop/fields.mjs'
import { CHECK_CODES } from '../server/workshop/checks.mjs'
import { ABILITY_TABLE, REASONED } from '../web/shared/abilities.js'
import { apiLines } from '../web/shared/api-lines.js'
import { FRAME_EVENTS } from '../web/shared/frame-events.js'
import { SCHEMA_BASE } from '../web/shared/kit-links.js'
import { initTemplates, MEMORY_LIMIT, MESSAGE_CHARS, renderTemplate, TIME_LIMIT_MS } from '../server/template.mjs'
import { indexPage as knowledgeIndex, readPages } from './creator-kit-kb.mjs'
import { apiTypes } from './creator-kit-types.mjs'
import { PRICE_SPAN, TUNE } from '../web/shared/sim/tune.js'
import { EVENT_FIRES, FRAME_OP_NEEDS, IFRAME_EVENTS, MISSING, NEW_IN_4, NEW_IN_401, NOT_FIRED, MVU_EVENTS, SANDBOX_NEEDS, SLASH_INPUT, SLASH_NEEDS, SLASH_SENDS, STANDS_FOR, TAVERN_EVENTS, TH_FUNCTIONS } from '../web/shared/th-api.js'

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const MB = 1024 * 1024

// What each ability means to a creator: the kit's own longer words (web/shared/abilities.js has the rest of each row, and
// the player's words; test/abilities.test.mjs keeps a word here for every code there).
export const ABILITY_WORDS = Object.freeze({
  vars: '读写这段故事的状态数值（变量）',
  messages: '读和修改最近的几条消息',
  book: '修改这段故事用的设定和正则（不影响别的对话）',
  preset: '卡改预设（4.0.0 起不问玩家，改完给一条能撤销的提示）',
  inject: '给模型加额外的指示',
  audio: '播放声音',
  buttons: '添加快捷按钮',
  send: '自己替玩家发送消息',
  model: '自己调用模型，每次都计费',
  net: '连接网络',
  prepare: '玩家发送前读取输入和最近可见消息（默认 12 条，最多 50 条），补充本轮参考资料（自动调用模型还要 model）',
  transport: '改写发给模型的请求和收到的回复（玩家在每台酒馆，就是运行它的电脑或手机上，第一次用时同意）',
  request: '用 SillyTavern 的事件在发送前读到并改写请求（CHAT_COMPLETION_PROMPT_READY、GENERATE_AFTER_DATA、CHAT_COMPLETION_SETTINGS_READY；玩家第一次用时同意）。插件用 transport',
  system: '读应用为这段故事记下的东西：上下文用量、剧情存档、记忆簿、视觉小说的状态，收它们变了的通知（只读）',
  recall: '读这段对话和记忆簿，决定每轮想起哪些（CicaTavern.memory.provideRecall，在服务器的沙盒里跑）；不问玩家',
  background: '页面关着时也自己运行：每几轮，或空闲时（CicaTavern.background.register，在服务器的沙盒里跑）；不问玩家',
  compact: '代替应用写剧情存档：会读到要压缩的剧情（CicaTavern.compaction.provide、run）；不问玩家',
  remote: '从网上加载代码运行（官方的工坊不收）',
  panel: '在右栏放一块面板',
  settings: '在设置里放自己的一页',
  page: '有自己的整页，打开时占满应用（pages.page）',
  simBoard: '换掉模拟经营的盘面（pages.simBoard）；在上面操作另要 game',
  plugins: '和别的插件互相发消息、要数据（CicaTavern.plugins，或文件里写了 provides）',
  game: '操作这张卡的游戏和经营（CicaTavern.simAct、switchHero、openSlab、spar）；只读不用',
  history: '读这段对话的全部内容（CicaTavern.chat.messages）；最近几楼用 messages 就够',
  memoryWrite: '往记忆簿里加、改、删条目（CicaTavern.memory.add、update、remove）；玩家改过和固定的不能动',
  presets: '新建、修改、切换和删除预设（CicaTavern.presets，和酒馆助手的 createPreset、replacePreset 这类）',
  personas: '新建、修改、切换和删除玩家的人设（CicaTavern.personas，和 createPersona、replacePersona 这类；读别的人设也算）',
  characters: '新建、修改和删除角色卡，不删对话（CicaTavern.characters，和 createCharacter、updateCharacterWith 这类；读别的卡也算）',
  books: '新建、修改和删除世界书，改哪些书在用（CicaTavern.books，和 deleteWorldbook、rebindGlobalWorldbooks 这类）；只改这段对话的用 book',
  overlay: '在宿主管理的浮窗里展示独立页面（仅 pages.overlay）',
  navigationRead: '读角色卡名字、头像和对话列表，不含消息正文（CicaTavern.navigation）',
  navigationSwitch: '玩家点过插件后切换卡片或对话（CicaTavern.navigation.openCard、openChat）',
  appUi: '在悬浮页显示应用的提示和选择框；玩家点过后打开应用的功能页（CicaTavern.ui.open）',
  libraryEdit: '改卡的收藏、置顶、分组，或重命名对话；每次由应用问玩家（CicaTavern.library）',
})

const yes = flag => (flag ? '是' : '')
/** The abilities table of api/tavern-helper.md: one row each, from the shared table (`table` for a test's own). */
export function abilityRows(table = ABILITY_TABLE) {
  return table.map(row => [
    `\`${row.code}\``,
    ABILITY_WORDS[row.code] ?? row.code,
    row.pluginOnly ? '只限插件' : row.cardOnly ? '只限卡' : '',
    [row.page ? '页面' : '', row.server ? '服务器' : ''].filter(Boolean).join('、'),
    yes(row.asked),
    yes(row.reason),
    row.since,
  ])
}
export const ABILITY_HEAD = Object.freeze(['能力', '说明', '只限', '在哪能用', '第一次用时问玩家', '投稿要写理由', '从哪版起'])

// Which codes each kind's check may give (the spec page lists them with how to fix).
const CODES_OF = {
  card: ['file-too-big', 'card-unreadable', 'pack-manifest', 'card-check-error', 'remote-code', 'scripts-why-missing', 'scripts-present', 'prompt-code', 'schema-skipped', 'file-ref-unpacked'],
  cicapack: ['file-too-big', 'card-unreadable', 'pack-manifest', 'card-check-error', 'remote-code', 'scripts-present', 'kit-outdated', 'file-ref-unpacked'],
  mod: ['file-too-big', 'mod-unreadable', 'mod-for-mismatch', 'remote-code', 'scripts-why-missing', 'scripts-present', 'urls-inside', 'kit-outdated'],
  plugin: ['file-too-big', 'plugin-unreadable', 'plugin-release', 'plugin-requires', 'plugin-provides', 'remote-code', 'scripts-why-missing', 'plugin-code', 'kit-outdated', 'file-ref-unpacked'],
  palette: ['json-unreadable', 'palette-invalid', 'palette-contrast', 'palette-picture', 'kit-outdated'],
  theme: ['json-unreadable', 'theme-invalid', 'theme-contrast', 'theme-pictures', 'theme-unused', 'kit-outdated'],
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
    ...(kind === 'card' ? ['', '## 可选：远程素材包', '',
      '两种方式选一种。工坊与 Discord 可以发布同一张 PNG。旧客户端可能不支持素材包，请保留无图模式。', '',
      '- 独立更新时，在 `data.extensions.cicatavern.asset_manifest_url` 填固定地址，例如 `https://assets.example/story/manifest.json`。服务器放下面的 UTF-8 JSON（最多 4 MiB），素材必须与清单同源。先上传带版本或内容摘要的素材文件，保留旧文件，再替换清单并刷新清单缓存。保持素材名称不变即可换图，无需重发卡。更换清单地址仍须更新卡。',
      '- 随卡更新时，把下面的对象直接写进 `data.extensions.cicatavern.asset_pack`。素材变动后重新发卡。', '',
      '双端单 PNG 可在同层加 `asset_bindings`（version 为 1），按卡包原有的 roster、sprites、expressions、outfits、scenes、cgs、images、skills、foes、cover 建立配图关系。图片的 name 写包内完整路径，含扩展名，例如 images/port.webp。选用动态 CG 时在远端 JSON 另列 videoFiles，用相同字段，格式 mp4、名称 cgs/文件名.mp4，组内同时保留静图。总容量和文件数合并计算。旧客户端忽略视频。换内容保持文件名不变，改映射须重发 PNG。', '',
      '示例中的大小和摘要必须替换成文件的实际值：', '',
      '```json',
      '{"version":"1.0","files":[{"name":"港口","url":"https://assets.example/port.webp","format":"webp","size":12345,"sha256":"填原文件的64位小写十六进制摘要"}]}',
      '```', '',
      '版本用 1–48 个英文字母、数字、点、下划线或短横线。名称唯一、首尾无空格、最长 96 字符。格式 png、jpg、webp、wav、ogg 或 mp3；size 按字节。最多 4096 份、单份 64 MiB、合计 4 GiB。卡内清单最多 8 个公网 HTTPS 主机，默认端口，无重定向，不带密钥。用 `node -e "const b=require(\'fs\').readFileSync(\'port.webp\');console.log(b.length,require(\'crypto\').createHash(\'sha256\').update(b).digest(\'hex\'))"` 计算大小和摘要。',
      '玩家在卡菜单选「下载或更新素材包」，重新打开对话后用 `window.CicaTavern?.assetUrl?.({asset:"港口"}) || ""` 获取本地地址（没有时返回空串）；`CicaTavern.assetIndex().cached` 是已下载列表，可能不存在。不保存本地地址。玩家主动检查后确认更新，只下载缺失或损坏的文件。服务器清单更新中断时仍可使用上次安装的版本。不会授权卡脚本联网，官方工坊不收远程执行的代码。', ''] : []),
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
    '`--json` 的整份结果还有这几项（`check` 和 `pack` 一样）：',
    '',
    '- `findings`：上面那样的一条条结果；`errors`、`warnings`：error 和 warn 各几条；',
    '- `uses`：代码能做的事（能力代号，见 [api/tavern-helper.md](../api/tavern-helper.md) 的「需要声明的能力」），没有代码是空数组；`hosts`：代码里连接的地址；',
    '- `requires`：插件才有，`{ app, file, abilities }`：`app` 是算出来最低要哪一版应用（没有要求是 null），`file` 是插件文件自己写的 `requires.app`（没写是 null），`abilities` 是用到的能力里要的版本最高的那些 `{ version, codes }`（都是老能力是 null）；别的种类是 null；',
    '- `requiredReasons`：带 `--item <投稿信息.json>`（照 [item.md](item.md) 写的投稿信息）查时，是用到了、要写理由、`scriptsWhy` 里却没写的能力；不带是 null。',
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

/** 模拟经营的数值表 (web/shared/sim/tune.js): every number a card may set in `sim.tune`. */
function simTunePage(version) {
  const shown = value => (Array.isArray(value) ? value.join(' / ') : String(value))
  const groups = [...new Set(Object.keys(TUNE).map(name => name.split('.')[0]))]
  return [
    generated('web/shared/sim/tune.js', version),
    '# 模拟经营的数值表（sim.tune）',
    '',
    '经营配置里写 `tune`，只写想改的几项，没写的照下表的默认算。可以分组写（`{ "favour": { "liked": 2 } }`），也可以写点分的全名（`{ "favour.liked": 2 }`）。超出范围的按最近的上下限算，认不出的项照默认算，`check` 都会报出来（`card-check-warn`）。',
    '',
    '一串数的项（比如按星级的）要写成一串；写短了，后面的照默认；写长了，多的不算。',
    '',
    `货自己的价钱：\`catalog\` 里每样货可以写 \`price\`、\`cost\`，在它的档次本来价钱的 ${PRICE_SPAN[0]}–${PRICE_SPAN[1]} 倍之间；不写照档次算。`,
    '',
    '改了以后，下一轮起按新数值算，已经发生的不改；存档里不存这张表。',
    '',
    ...groups.flatMap(group => [
      `## ${group}`,
      '',
      table(['项', '默认', '范围', '说明'], Object.entries(TUNE).filter(([name]) => name.split('.')[0] === group).map(([name, [plain, least, most, note]]) => [`\`${name}\``, shown(plain), `${least}–${most}`, note])),
      '',
    ]),
  ].join('\n')
}

function tavernHelperPage(version) {
  const missingPage = new Set(MISSING.page)
  const missingServer = new Set(MISSING.server)
  // Where a function came in 4.0.0 or 4.0.1, when it is not in every app the page is for.
  const newer = name => [[NEW_IN_4, '4.0.0'], [NEW_IN_401, '4.0.1']].flatMap(([added, since]) => {
    const [page, server] = [added.page.includes(name), added.server.includes(name)]
    if (!page && !server) return []
    if (page && (server || missingServer.has(name))) return [`${since} 起`]
    return [`${page ? '页面' : '服务器'} ${since} 起`]
  }).join('，')
  const rows = Object.entries(TH_FUNCTIONS).flatMap(([module, names]) => names.map(name => [`\`${name}\``, module, missingPage.has(name) ? '不支持' : '支持', missingServer.has(name) ? '不支持' : '支持', newer(name)]))
  return [
    generated('web/shared/th-api.js', version),
    '# 酒馆助手兼容（Tavern Helper 4.x）',
    '',
    `适用：CicaTavern ${WORKSHOP_SINCE} 起，「备注」写着「4.0.0 起」「4.0.1 起」的除外：更早的版本里没有这些函数，脚本调用到那一步会失败。CicaTavern 有酒馆助手 ${STANDS_FOR.helper} 的大部分函数，\`getTavernHelperVersion()\` 报的也是这个版本（4.0.0 报 4.8.0）。卡的脚本有两个地方运行：`,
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
    `卡和插件的代码能做什么，应用都会读出来写给玩家看；插件只能做声明过的事。投稿时${REASONED.map(code => `\`${code}\``).join('、')}各要写一句理由（\`scriptsWhy\`）。「从哪版起」之前的应用不认得这项能力：插件用到了，就在插件文件里写 \`requires.app\`（见 spec/plugin.md）。`,
    '',
    table(ABILITY_HEAD, abilityRows()),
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
    '「会触发」是「否」的只是个名字：在这里听它，代码能加载，但它永远不会来。「能改什么」是听的代码在这一刻能影响这一轮的：页面上的事件只是通知，改不了正在进行的那一轮；服务器沙盒里的（跟着变量走的脚本）能改。',
    '',
    table(['常量', '事件名', '会触发', '什么时候', '参数', '能改什么', '页面', '服务器'], eventRows()),
    '',
  ].join('\n')
}

// What each name an EJS template sees does (server/template.mjs's prelude, under ST-Prompt-Template's names), by group.
// test/workshop-kit-spec.test.mjs keeps it to the names the sandbox really has: a name added there fails until it is here.
export const EJS_WORDS = Object.freeze({
  变量: {
    variables: '这一刻能读到的全部变量（全局、初始、对话、这一楼和这次运行写过的合在一起），只读着用。',
    stat_data: '和 `variables` 是同一份：MVU 卡的数值在最上层，也在 `stat_data` 下面。',
    getvar: '`getvar(路径, 选项)` 读变量。路径写 `\'好感度\'` 或 `\'角色.林.好感\'`；选项 `{ defaults: 默认值, scope: \'local\' | \'global\' | \'message\' | \'initial\', index }`。没有时返回 `defaults`（不给就是 `undefined`）。',
    setvar: '`setvar(路径, 值, 选项)` 写变量，默认写这一楼（`message`）；`scope: \'local\'` 写这段对话，`\'global\'` 写全局。`flags: \'nx\'` 只在没有时写，`\'xx\'` 只在有时写；`merge: true` 合并对象和数组。',
    incvar: '`incvar(路径, 加多少 = 1, 选项)` 加上一个数，可给 `min`、`max` 钳住。',
    decvar: '`decvar(路径, 减多少 = 1, 选项)` 减去一个数。',
    delvar: '`delvar(路径)` 删掉变量；`delvar(路径, 元素)` 从数组、对象或字符串里删掉一项。',
    insvar: '`insvar(路径, 值, 位置)` 往数组里插一项（不给位置就加在最后），或往对象里加一个键、往字符串里插字。',
    getLocalVar: '只读这段对话的变量（`getvar` 加 `scope: \'local\'`）。', getGlobalVar: '只读全局变量。', getMessageVar: '只读这一楼的变量。',
    getChatVariable: '同 `getLocalVar`。', getGlobalVariable: '同 `getGlobalVar`。', getMessageVariable: '同 `getMessageVar`。',
    setLocalVar: '写这段对话的变量。', setGlobalVar: '写全局变量。', setMessageVar: '写这一楼的变量。',
    setChatVariable: '同 `setLocalVar`。', setGlobalVariable: '同 `setGlobalVar`。', setMessageVariable: '同 `setMessageVar`。',
    incLocalVar: '给对话变量加数。', incGlobalVar: '给全局变量加数。', incMessageVar: '给这一楼的变量加数。',
    decLocalVar: '给对话变量减数。', decGlobalVar: '给全局变量减数。', decMessageVar: '给这一楼的变量减数。',
    delLocalVar: '删对话变量。', delGlobalVar: '删全局变量。', delMessageVar: '删这一楼的变量。',
    insertLocalVar: '往对话变量里插一项。', insertGlobalVar: '往全局变量里插一项。', insertMessageVar: '往这一楼的变量里插一项。',
    findVariables: '`findVariables(路径)` 返回这一楼的变量（这一楼有这个路径时），否则返回初始变量。',
    patchVariables: '`patchVariables(路径, 补丁)` 用 JSON Patch（RFC 6902）改一个变量；补丁可以是数组，也可以是 JSON 文字。',
    jsonPatch: '`jsonPatch(对象, 补丁)` 对一份拷贝打 JSON Patch，返回结果，不写变量。支持 add、replace、remove、move、copy、test（test 不过时原样返回）。',
    parseJSON: '`parseJSON(文字)` 宽松地读 JSON：注释、单引号、不带引号的键、多余的逗号、True/False/None、代码块包着的都能读。',
  },
  模板: {
    define: '`define(名字, 值, merge)` 定义一个全局名字（常是函数），这一轮后面的模板都能用。函数里的 `this` 是模板的全局（`this.getvar`、`this._`）。',
    evalTemplate: '`await evalTemplate(文字, 数据)` 把一段文字当模板渲染，`数据` 里的键成为模板里的名字。',
    _: 'lodash 的常用部分（`_.get`、`_.set`、`_.sum`、`_.sample`、`_.random`、`_.clamp`、`_.sortBy`、`_.groupBy`……）。`_.random(1, 4)` 是 1 到 4 的整数，两头都包含；`_.sample(列表)` 取一个。不是完整的 lodash，没写到的函数不要用。',
  },
  世界书: {
    getwi: '`await getwi(条目名)` 或 `await getwi(世界书名, 条目名)` 读一个条目的内容（内容里的模板也会渲染），没找到返回空字符串。条目名先精确匹配标题或编号，再当成文字或正则去匹配标题。',
    getWorldInfo: '同 `getwi`。',
    activewi: '`await activewi(条目名, force)` 让一个条目这一轮也发出去（像被关键词触发一样）；`force` 为 `true` 时连 `@@dont_activate` 的条目也发。',
    activateWorldInfo: '同 `activewi`。',
    activateWorldInfoByKeywords: '`await activateWorldInfoByKeywords(关键词或数组)` 用这些词去匹配关键词，匹配上的条目这一轮发出去。',
  },
  注入: {
    injectPrompt: '`injectPrompt(键, 文字, 顺序 = 100)` 把一段文字记在一个键下面，按顺序排；放到用了 `getPromptsInjected(键)` 的地方。',
    getPromptsInjected: '`getPromptsInjected(键)` 在这里放下那个键下的全部文字（等这一轮所有模板渲染完再填进来）。',
    hasPromptsInjected: '`hasPromptsInjected(键)` 这一轮有没有往那个键下放过文字。',
  },
  '卡和预设': {
    getchar: '`await getchar(名字, 模板)` 按 SillyTavern 提示词模板的默认格式写出卡的设定（名字、性格、描述、示例），可以给自己的模板。只认当前这张卡。',
    getChara: '同 `getchar`。', getchr: '同 `getchar`。',
    getCharData: '`getCharData()` 当前这张卡的字段（SillyTavern 的格式：`name`、`description`、`data.creator_notes`……）的拷贝。',
    getCharaData: '同 `getCharData`。',
    getpreset: '`await getpreset(条目名)` 渲染并返回当前预设里一个条目的内容，没有返回空字符串。',
    getPresetPrompt: '同 `getpreset`。', getprp: '同 `getpreset`。',
  },
  聊天记录: {
    getChatMessages: `\`getChatMessages(n)\` 几楼的文字：n 为负取最后 n 楼（\`getChatMessages(-3)\`），为正取最前面 n 楼，不给取全部；\`getChatMessages(条数, 'user' | 'assistant')\` 只要一方的；\`getChatMessages(起, 止, 角色)\` 取一段。每楼最多给前 ${MESSAGE_CHARS} 字。开场白是第 0 楼。`,
    getChatMessage: '`getChatMessage(第几条, 角色)` 一楼的文字，负数从后数。',
    matchChatMessages: '`matchChatMessages(文字或正则, { start: -2, end, role, and })` 最近几楼里有没有出现；给数组时默认出现任一个就算，`and: true` 要全部出现。',
    lastMessageId: '最后一楼的编号。', lastUserMessageId: '玩家最后一条消息的编号（没有是 -1）。', lastCharMessageId: '角色最后一条回复的编号（没有是 -1）。',
    lastUserMessage: '玩家最后一条消息的文字。', lastCharMessage: '角色最后一条回复的文字。',
  },
  名字和场合: {
    char: '角色的名字。', user: '玩家的名字。', charName: '同 `char`。', assistantName: '同 `char`。', userName: '同 `user`。',
    generateType: '这里总是 `\'normal\'`（重新生成、继续写也是）。',
    runType: '这次在哪儿渲染：`\'generate\'` 拼这一轮要发的内容；`\'preparation\'` 建固定前缀；`\'render_permanent\'` 开场白、回复写完时渲染一次并存下；`\'render\'` 只为显示（显示正则里的模板）。',
  },
  '留着不做事（兼容用）': {
    getqr: '快速回复：返回空字符串。', getQuickReply: '同 `getqr`。', execute: '斜杠命令：不执行，返回空字符串。',
    activateRegex: '开关正则：不做事。', setVariableSchema: '不做事。', toastr: '弹提示：不显示。',
  },
})
// Names in the sandbox that are its own workings, not for templates.
export const EJS_INTERNAL = Object.freeze(['splitDecorators', 'compileEjs'])

// What each @@ line at the top of a worldbook entry does here (server/worldbook.mjs, engine.mjs, template.mjs). The test
// keeps every '@@…' the server's code names in this list.
export const EJS_DECORATORS = Object.freeze({
  '@@if 条件': '条件为真时这条才有内容（整条包进 `if`）。条件是 JS 表达式，比如 `@@if getvar(\'好感度\') >= 60`。几行 `@@if` 要全部为真。关键词条目的 `@@if` 不成立时，这条不算发过。',
  '@@activate': '每轮都发，像常驻条目（不看关键词）。',
  '@@dont_activate': '永远不自己发出去；`getwi` 还能读它，`activewi(名, true)` 能让它发。',
  '@@preprocessing': '先渲染这条的内容和关键词，再做关键词匹配：关键词可以写成模板。标题里写 `[Preprocessing]` 也一样。',
  '@@preload': '每轮先运行这条（输出丢掉），让它 `define()` 的函数这一轮其余模板都能用；条目要开着。',
  '@@only_preload': '同 `@@preload`，条目关着也运行，而且它自己从不作为条目发出去。',
  '@@dont_preload': '不预先运行。',
  '@@initial_variables': '这条是初始变量（YAML 或 JSON），不发给模型。标题里写 `[InitialVariables]` 也一样，见 MVU 变量。',
  '@@@': '以 `@@@` 开头的行结束装饰行，自己少一个 `@` 留在正文里（正文第一行真要以 `@@` 开头时用）。',
})

/** The names an EJS template sees, as the sandbox has them now (QuickJS, so this one is async). */
export async function ejsGlobals() {
  await initTemplates()
  const { text, error } = await renderTemplate('<%= Object.keys(globalThis).filter(k => !k.startsWith("__")).join(",") %>', {})
  if (error) throw new Error(`EJS sandbox: ${error}`)
  return text.split(',').filter(Boolean)
}

function ejsPage(version) {
  const rows = Object.entries(EJS_WORDS).flatMap(([group, words]) => Object.entries(words).map(([name, about]) => [`\`${name}\``, group, about]))
  return [
    generated('server/template.mjs 的沙箱', version),
    '# EJS 模板能用的函数',
    '',
    '适用：CicaTavern 1.0.0 起（装饰行 1.9.3 起补齐）。卡、世界书、预设里写在 `<% %>` 里的模板，照 SillyTavern「提示词模板」扩展（ST-Prompt-Template）的写法运行。怎么用、在哪里会执行、常见的坑见 [../knowledge/ejs.md](../knowledge/ejs.md)。',
    '',
    '## 写法',
    '',
    table(['标签', '做什么'], [
      ['`<% 代码 %>`', '运行代码，不输出'],
      ['`<%= 值 %>`、`<%- 值 %>`', '输出值。两种都不转义（输出的是给模型的文字，不是网页）。数组用逗号接起来，对象输出成 JSON，`undefined` 和 `null` 输出空'],
      ['`<%# 注释 %>`', '什么都不做'],
      ['`<%_`、`_%>`、`-%>`', '去掉标签前面的空白、后面的空白或换行'],
      ['`<%%`', '输出 `<%` 本身'],
      ['`print(…)`', '在代码里输出'],
    ]),
    '',
    '模板在一个异步函数里运行，可以直接 `await`。',
    '',
    '## 限制',
    '',
    '- 在隔离的沙箱（QuickJS）里运行：没有文件、网络和 `fetch`，也碰不到应用和页面。`setTimeout`、`structuredClone`、`btoa`、`URL`、`TextEncoder` 这类常用的有。',
    `- 每段模板一次运行最多约 ${TIME_LIMIT_MS} 毫秒，整个沙箱最多 ${MEMORY_LIMIT / 1024 / 1024} MB 内存。超了这段模板算出错。`,
    `- \`getChatMessages\` 这类读聊天记录的，每楼最多给前 ${MESSAGE_CHARS} 字。`,
    '- 一轮里的模板共用一个沙箱：`define()` 定义的、写过的变量，后面的模板读得到；`let`、`const` 只在自己那段里。',
    '',
    '## 函数和名字',
    '',
    table(['名字', '类', '做什么'], rows),
    '',
    '## 世界书条目开头的装饰行',
    '',
    '写在条目内容最前面、以 `@@` 开头的行。别的 `@@` 开头的行（比如 `@@private`）从内容里去掉，不起作用。',
    '',
    table(['写法', '做什么'], Object.entries(EJS_DECORATORS).map(([name, about]) => [`\`${name}\``, about])),
    '',
  ].join('\n')
}

/** The events table of api/tavern-helper.md: every event name, what it is here (web/shared/th-api.js EVENT_FIRES). */
export function eventRows() {
  const all = [...Object.entries(TAVERN_EVENTS).map(([key, value]) => [`tavern_events.${key}`, value]), ...Object.entries(IFRAME_EVENTS).map(([key, value]) => [`iframe_events.${key}`, value]), ...Object.entries(MVU_EVENTS).map(([key, value]) => [`Mvu.events.${key}`, value])]
  return all.map(([constant, name]) => {
    const fires = EVENT_FIRES[name]
    if (!fires) return [`\`${constant}\``, `\`${name}\``, '否', NOT_FIRED[name] ?? '', '', '', '', '']
    return [`\`${constant}\``, `\`${name}\``, '是', fires.when, `\`${fires.args}\``, fires.change || '不能', fires.page ? '发' : '', fires.server ? '发' : '']
  })
}

/**
 * The @api lines of web/compat.js → [{ name, signature, who, about, meta }] (web/shared/api-lines.js reads them: an
 * `@api-meta <name> {JSON}` line after one says { since, needs: [ability…] (any one will do), click, errors, deprecated:
 * { since, use } }; a `|` in
 * a signature is written &#124; there and put back, and the table's cell() writes it \\| again).
 */
export async function cicaTavernApi(root = ROOT) {
  try {
    return apiLines(await readFile(path.join(root, 'web', 'compat.js'), 'utf8'))
  } catch (error) {
    throw new Error(`web/compat.js 的 ${error.message}`)
  }
}

/** The namespace an API is under ('' for CicaTavern's own top level). */
const namespaceOf = name => (name.includes('.') ? name.split('.')[0] : '')
export const apiRow = one => [
  `\`${one.name}\``, `\`${one.signature}\``, one.who,
  (one.meta.needs ?? []).map(code => `\`${code}\``).join(one.name === 'memory.turns' ? ' 和 ' : ' 或 '),
  one.meta.since ?? '', one.meta.click ?? '', one.meta.errors ?? '',
  one.meta.deprecated ? `**已弃用（${one.meta.deprecated.since} 起），改用 ${one.meta.deprecated.use}。** ${one.about}` : one.about,
]
/** The API tables, a section a namespace, each with its anchor. */
function apiSections(api) {
  const spaces = [...new Set(api.map(one => namespaceOf(one.name)))]
  return spaces.flatMap(space => [
    `<a id="${space || 'top'}"></a>`,
    `### ${space ? `CicaTavern.${space}` : 'CicaTavern（顶层）'}`,
    '',
    table(['名字', '写法', '谁能用', '要声明的能力', '从哪版起', '要玩家刚点过', '失败时', '做什么'], api.filter(one => namespaceOf(one.name) === space).map(apiRow)),
    '',
  ])
}

// The overlay is a separate document, not part of compat.js's regular frame API.
function overlayReference() {
  const version = ABILITY_TABLE.find(row => row.code === 'overlay').since
  return [
    '<a id="overlay"></a>',
    '## 独立悬浮页：浮窗、导航、应用界面与整理',
    '',
    '仅在插件的 `pages.overlay.html` 里提供。插件写 `requires.app` 为 `' + version + '` 或更高；工坊还要求应用支持 `pluginOverlayV1`。可以只提供悬浮页，不写独立脚本。见[可运行示例](../tutorial/05-插件.md#overlay)。',
    '',
    '浮球和展开动作由应用管理，只有玩家能打开。悬浮页不能联网，不注入消息正文和酒馆助手；4.0.0 起有[一部分普通框架接口](#overlay-shared)，其余的用 `CicaTavern.plugin.post` 请自己的脚本去做。读列表、切换、调用宿主界面、整理资料是四项独立授权；代码中直接写完整方法名，以便应用识别。页面关闭后不能继续读取；换卡或换对话后不要使用上一次请求留下的旧结果。',
    '',
    '所有 `on…(fn)` 同步返回取消监听函数，`has` 和 `apiVersion` 直接给出结果；其余方法都返回 Promise。请处理玩家拒绝、关闭页面或目标已经删除等情况；不要在异常后自动重试切换。',
    '',
    '<a id="navigation"></a>',
    table(['调用', '要声明的能力', '结果或用途'], [
      ['CicaTavern.has(name)', 'overlay', '悬浮页里有没有某个接口，如 `\'navigation.cards\'`；规则同普通框架的 [`has`](#top)（4.0.0 起）'],
      ['CicaTavern.apiVersion', 'overlay', '接口版本，整数（4.0.0 起）'],
      ['CicaTavern.overlay.close()', 'overlay', '关闭悬浮页'],
      ['CicaTavern.overlay.minimize()', 'overlay', '收起悬浮页'],
      ['CicaTavern.overlay.onOpen(fn)', 'overlay', '监听打开；返回取消函数'],
      ['CicaTavern.overlay.onClose(fn)', 'overlay', '监听关闭；返回取消函数'],
      ['CicaTavern.overlay.preferences.get()', 'overlay', '获取此插件在本机的悬浮页偏好'],
      ['CicaTavern.overlay.preferences.set(object)', 'overlay', '保存 JSON 对象，上限 16 KiB，适合记住排序和布局'],
      ['CicaTavern.ui.theme()', 'overlay', '应用的主题 `{ dark, lang, colors, fonts, radius }`，同普通框架的[主题](#theme)（3.2 只有 `lang` 和 6 个颜色）'],
      ['CicaTavern.ui.onThemeChange(fn)', 'overlay', '主题变化时调用 `fn(theme)`；返回取消函数'],
      ['CicaTavern.navigation.cards()', 'navigationRead', '角色卡数组，每项有 `id`、`name`，还可能有 `favorite`、`pinned`、`group`'],
      ['CicaTavern.navigation.chats({ cardId } = {})', 'navigationRead', '对话摘要数组，不设条数上限；可指定角色卡'],
      ['CicaTavern.navigation.recent({ limit } = {})', 'navigationRead', '最近对话摘要数组，默认 64 条，最多 512 条'],
      ['CicaTavern.navigation.avatar(cardId)', 'navigationRead', '头像的 data URL 或 `null`'],
      ['CicaTavern.navigation.current()', 'navigationRead', '`{ cardId, chatId }`'],
      ['CicaTavern.navigation.onChange(fn)', 'navigationRead', '监听切换；返回取消函数'],
      ['CicaTavern.navigation.openChat(id)', 'navigationSwitch', '由玩家点击后打开指定对话'],
      ['CicaTavern.navigation.openCard(id)', 'navigationSwitch', '由玩家点击后打开指定角色卡'],
      ['CicaTavern.ui.toast(text)', 'appUi', '显示纯文本提示'],
      ['CicaTavern.ui.dialog({ title, text, buttons })', 'appUi', '`buttons` 为字符串数组；返回所选按钮的索引，取消为 `-1`'],
      ['CicaTavern.ui.open(name)', 'appUi', '仅限 `settings`、`presets`、`worldbooks`、`gallery`、`memory`、`plugins`'],
      ['CicaTavern.library.updateCard(id, { favorite?, pinned?, group? })', 'libraryEdit', '经宿主确认后调整指定卡的收藏、置顶或分组'],
      ['CicaTavern.library.renameChat(id, title)', 'libraryEdit', '经宿主确认后修改对话标题，不更改消息正文'],
    ].map(([call, code, note]) => ['`' + call + '`', '`' + code + '`', note])),
    '',
    '<a id="overlay-shared"></a>',
    '### 悬浮页里的普通框架接口（4.0.0 起）',
    '',
    '写法、结果和要声明的能力都和[普通框架接口](#top)相同：`plugin.post`、`plugin.onMessage`、`plugin.storage.*`、`plugins.list`、`plugins.emit`、`plugins.on`、`plugins.request`、`sheet`、`onSheet`、`sim`、`onSim`、`simAct`、`switchHero`、`openSlab`、`spar`、`events.on`、`events.kinds`（没有 `generation.stream`）、`panel.*`、`page.open`、`page.close`、`settingsPage.open`、`scriptWindow.open`、`scriptWindow.close`、`context.*`、`memory.*`、`vn.*`、`voice.*`。',
    '',
    '- 在 `overlay.onOpen` 之后才能调用，之前是 `OVERLAY_NOT_READY`；关着时收不到通知，打开后第一个事件的 `missed` 会说漏没漏。',
    '- 打开面板、整页、设置页、脚本窗、随身册或试招时，悬浮页自己收起让开；没打开成就回来。没有那一页时 `error.code` 是 `NO_PAGE`。',
    '- 没有 `plugins.handle`：悬浮页关着就答不了，放在脚本里回应。',
    '- `ui.dialog` 写了 `input` 或对象形式的按钮时，按普通框架的格式返回对象。',
    '',
    '反过来，`navigation.*`、`library.*` 和 `ui.open` 从 4.0.0 起在脚本、面板、设置页和整页里也能用，见上面的表；权限和悬浮页共用一份。',
    '',
    '主题、主题通知和偏好只需基础悬浮页能力。偏好不是聊天存档，也不是普通插件分批存储。整理操作需玩家手势和宿主确认，不能用插件自己的选择框代替；不支持删除卡片或对话。',
    '',
    '每条对话摘要为 `{ id, cardId, title, updatedAt, turns }`。名称或标题可能相同，请用编号切换，用 `textContent` 显示名称和标题。',
    '',
  ]
}

function cicaTavernPage(version, api) {
  return [
    generated('web/compat.js 的 @api 注释、独立悬浮页接口', version),
    '# CicaTavern 对象',
    '',
    `适用：CicaTavern ${WORKSHOP_SINCE} 起（插件的 plugin、panel、settingsPage 要 3.0.0 起；卡用的 frameUi、assetUrl、assetIndex 2.9.1 起就有）。卡片界面、卡脚本和插件的框架里有一个全局的 \`CicaTavern\`，是 CicaTavern 自己的功能（酒馆助手的函数见 [tavern-helper.md](tavern-helper.md)）。在 SillyTavern 里没有它：写成 \`window.CicaTavern?.sheet?.()\` 这样，两边都能用。`,
    '',
    '要知道这个应用有没有某个接口，用 `CicaTavern.has?.(\'scriptWindow.open\')`（4.0.0 起；更旧的应用得到 `undefined`，当没有）。卡、插件、悬浮页和服务器沙盒里都有它和 `CicaTavern.apiVersion`，各说各处有的接口。弃用的接口会在「做什么」里标明从哪版起、改用什么，并至少再留一个小版本。',
    '',
    '「谁能用」：卡 = 卡自己的框架（卡片界面、卡脚本）；插件 = 插件的框架；别处调用会失败。「要声明的能力」：插件没声明就被拦下（卡不用声明）。「从哪版起」：比它旧的应用里没有这个接口，插件用到了就写 `requires.app`。「要玩家刚点过」：只在玩家刚在这个框架里点过之后有效。',
    '',
    '悬浮页另有自己的接口，下面的只有一部分，见[独立悬浮页接口](#overlay)。',
    '',
    '在编辑器里写代码时，用 [cicatavern.d.ts](cicatavern.d.ts) 可以有补全和提示，每个参数和返回值的字段也写在里面；用法见[教程](../tutorial/05-插件.md#types)。',
    '',
    '## 普通框架接口',
    '',
    ...apiSections(api),
    '<a id="theme"></a>',
    '### 主题（`--cica-*` 变量和 `CicaTavern.ui`，4.0.0 起）',
    '',
    '每个框架里都有下面这些 CSS 变量，玩家换主题时当场跟着变，不用写代码。`CicaTavern.ui.theme()` 给出同一份，多了深浅（`dark`）和语言（`lang`）。应用旧时没有它们，写上备用值：`var(--cica-ink, #222)`。',
    '',
    table(['CSS 变量', '`ui.theme()` 里', '是什么'], [
      ...Object.entries({ surface: '普通块的底色', raised: '浮起来的块的底色（卡片、弹层）', pane: '侧栏的底色', line: '边框', 'line-soft': '更淡的边框', ink: '正文颜色', muted: '次要文字', accent: '强调色（主按钮、选中）', 'accent-ink': '强调色上面的文字', 'accent-soft': '很淡的强调色，做底色用', lamp: '第二种强调色，偏暖', ok: '成功', warn: '提醒', bad: '出错、危险' })
        .map(([name, what]) => [`\`--cica-${name}\``, `\`colors['--${name}']\``, what]),
      ['`--cica-font`', '`fonts.ui`', '界面的字体'],
      ['`--cica-font-story`', '`fonts.story`', '正文的字体，玩家在设置里选的那种'],
      ['`--cica-radius-control`', '`radius.control`', '按钮、输入框的圆角，如 `10px`；有的外观是 `999px`（两头圆）'],
      ['`--cica-radius-card`', '`radius.card`', '卡片的圆角，如 `16px`'],
    ]),
    '',
    '```css',
    '.card { background: var(--cica-raised, #fff); color: var(--cica-ink, #222); border: 1px solid var(--cica-line, #ccc); border-radius: var(--cica-radius-card, 16px); font-family: var(--cica-font, sans-serif); }',
    '.card button { background: var(--cica-accent, #2b5869); color: var(--cica-accent-ink, #fff); border-radius: var(--cica-radius-control, 10px); }',
    '```',
    '',
    '颜色都能直接写进 CSS，写法不固定（`rgb(…)`、`#rrggbb` 都可能），不要拿字符串去拼。判断深浅用 `(await CicaTavern.ui.theme()).dark`，不要用 `prefers-color-scheme`：它跟的是系统。卡的页面自己给 `--cica-*` 写了值时，用卡自己的；插件的页面里总是应用的。关了脚本的框架也有这些变量。独立悬浮页里两样都有。',
    '',
    '<a id="event-kinds"></a>',
    '### 事件（`CicaTavern.events`，4.0.0 起）',
    '',
    '每个事件都有 `kind`、`seq`、`missed` 和 `chatId`，下表是另外带的。只给编号和楼层，不给内容：收到以后用 `getChatMessages(messageId)` 这类函数读。酒馆助手的 `eventOn(tavern_events.…)` 照常可用，两套互不影响。',
    '',
    table(['名字', '什么时候', '另外带什么'], Object.entries(FRAME_EVENTS).map(([name, { when, args }]) => [`\`${name}\``, when, args])),
    '',
    '```js',
    "const stop = CicaTavern.events?.on(['message.added', 'message.edited', 'message.removed', 'chat.branch'], event => {",
    '  // 漏过事件，或者整段换了：全部重读；否则只看这一楼',
    "  if (event.missed || event.kind === 'chat.branch') rebuild()",
    '  else update(event.messageId)',
    '})',
    '```',
    '',
    '换到别的对话时，卡和插件的框架都会重新载入，所以没有「换了对话」这种事件：脚本从头跑一遍就是。',
    '',
    '`seq` 是每个框架各自的编号，不要拿去和别的框架比。只订阅几种时，收到的 `seq` 中间有空是正常的，漏没漏看 `missed`。',
    '',
    '### 本地模型额度与排队（4.1.0 起）',
    '',
    '先用 `CicaTavern.has?.("model.quota")` 检测方法，再查 `(await CicaTavern.model.quota()).queueSupported`。普通页面显式用 `model.generate({prompt, queue:true, signal})` 等待本页、本调用方的本地空位，等待时没有发送提示词。不会自动重试失败的调用。默认不等，旧 generateRaw 不变。独立悬浮页只能查；后台任务不支持查询或排队。见[分批调用与迁移](../tutorial/05-插件.md#model-queue)。',
    '',
    '### 使用记忆簿单独选择的整理模型（开发版 3.2.2 起）',
    '',
    '只有已启用、声明 system、messages 和 model 并获得调用授权的插件，在内置长期记忆关闭时可使用。先调用 CicaTavern.memory.lineage()，用 memoryModelLabel 告诉玩家所选整理模型及调用可能消耗 Token，确认后调用 generateRaw({memoryModel:true, memoryModelRef, max_chat_history:0, ordered_prompts:[{role:"system",content:"整理说明"},{role:"user",content:"已选择的资料"}]})。模型由玩家在记忆簿底部「整理用」选择；memoryModelRef 只能原样传回，不可自行指定模型。未选择、已移除、所选模型变化或未获授权时不会自动切换或重试。旧版须检测字段，不能直接调用，否则旧版可能按普通调用计费。没有 memoryModel 选项的普通调用不受影响。',
    '',
    '普通卡片和插件调用 generate 或 generateRaw 默认最多输出 32000 Token（4.0.x 是 8192），思考也算在里面，不能自行提高；玩家在供应商里填的「最大输出 token」更大时按玩家的，更小时也按玩家的。记忆插件应先检查 lineage 结果的 memoryOptionsV1 === true；相同版本号的早期预览版也可能不支持，缺失时不要发起请求。只有上述具备授权的插件能在 generateRaw 中使用 memoryMaxTokens（1–65536 的整数；不写时和普通调用一样默认 32000，4.0.x 是 8192）和 memoryThinking（off 尽量关闭、on 尽量开启、inherit 沿用，默认 off）。跟随对话模型时传这两个参数，不传 memoryModel 和 memoryModelRef；用整理模型时再同时传 memoryModel:true 和 memoryModelRef。限明确填写 system / user 文本，末条为 user，不附带额外历史。实际输出受供应商配置和已知模型上限影响，思考开关取决于协议支持。缺少权限、内置开启、空回复、思考耗尽或截断会报错，不自动换模型、不重试。只有一种例外：模型不收这么大的上限时，会用小一点的上限重发（模型说了能写多少就用那个数，没说的先 32000 再 8192）；被拒的那次没有生成内容。4.0.x 不会重发，直接报错。',
    '',
    '### 分支记忆和发送反馈（开发版 3.2.2 起，工坊能力 pluginMemoryV1）',
    '',
    '记忆插件需要在页面或常驻脚本里明确调用 CicaTavern.memory.lineage()，并声明 system。读最近问答还要 messages；用 memory.turns({from,to,anchor:path[to-1]})，从 first 起，最多 10 对。最近约 30 万字符以外、隐藏或已删除的消息、没有配对的单条均不可补录。nativeTurns 和 path 一一对应，不要把问答序号当内置轮次。变更前后复核标记。',
    '',
    '需要 transport 且经玩家授权，只有 API 对话才调用 beforeRequest。声明 system 后 ctx.memoryLineage 给出请求父分支的 path、floors、first、nativeTurns、native、carried（已有内置召回）、userIndex（本轮玩家输入下标，-1 表示无法确定）。原生开关打开、已有内置召回、分支对不上时不要添加。预期一次插入：返回 {messages, memoryCount:条数}，无匹配返回 {memoryCount:0}，停用返回 null。应用复核本轮插入是否保留，反馈条数由插件统计；不证明模型使用了内容。重新生成不引用被替代的回答。只有提交成功的当前末轮有反馈。',
    '',
    '### 决定每轮想起哪些记忆：CicaTavern.memory.provideRecall（4.0.1 起，能力 recall）',
    '',
    '只在插件的脚本里用，和请求钩子跑在同一个服务器沙盒里：没有页面、网络和酒馆助手的函数。页面上没有这个成员，不能在页面里用 has 判断，插件文件里写 "requires": { "app": "4.0.1" }。不问玩家，投稿不用写理由。',
    '',
    '```js',
    'CicaTavern.memory.provideRecall(ctx => {',
    "  const open = ctx.getEntries().filter(one => one.story?.state === 'open' && ctx.input.includes(one.title))",
    '  return [...open.map(one => one.id), ...ctx.picked]',
    '}, { priority: 100 })',
    '```',
    '',
    table(['ctx', '内容'], [
      ['`chatId`、`turn`、`compactedTurns`', '对话编号；这是故事的第几轮（和条目的 from、to 同一种数法）；已经压缩掉几轮'],
      ['`enabled`、`budget`、`input`', '玩家开没开长期记忆；每轮最多想起多少字；玩家这一轮说的话'],
      ['`picked`', '到现在为止的名单：条目编号，或 `{ title, text }`。第一个插件看到的是应用挑的'],
      ['`getEntries()`', '整本记忆簿的副本，另有 `sent`（上次压缩以后带过）、`inContext`（说的是还没压缩掉的剧情）。仅留档的不给；长期记忆关着时是空数组'],
      ['`getMessages(limit = 20)`', '模型还看得到原文的最近几条 `{ role, text }`，不含这一轮'],
      ['`getLineage()`', '`{ native, path, floors, first, nativeTurns }`，核对分支用'],
      ['`getStorage(key)`、`getChatStorage(key)`', '插件的 localStorage、这段对话的分批存储，只读'],
    ]),
    '',
    '返回 null 不改；返回数组就是这一轮的名单，每一项是条目编号或 `{ title, text }`（插件自己的记忆），前面的优先，空数组是什么都不带；返回 `{ entries, viewers }` 可以说明这一轮谁在说话，填了知情人的条目只有 viewers 全在知情人里才带。应用从头往后装，不截断，装不下的跳过，合计不超过玩家设的字数。只在新的一轮跑一次；结果跟着玩家的消息存下，重新生成照用。每次最多 1500 毫秒，和请求钩子合计每轮 3000 毫秒；出错、超时、格式不对就用前面那份名单。带进去的字留在上下文里直到下次压缩，看 `sent` 避免反复带。',
    '',
    '### 后台任务：CicaTavern.background.register（4.0.1 起，能力 background）',
    '',
    '只在插件的脚本里用，单独写一段：它在服务器上插件自己的沙盒里跑，没有页面、import 和酒馆助手的函数。每几轮（回复存好以后）或玩家停下来几分钟后跑一次，页面关着也跑，应用要开着。页面上没有这个成员，不能在页面里用 has 判断，插件文件里写 "requires": { "app": "4.0.1" }。运行不问玩家，投稿不用写理由；里面调用模型、联网照各自的规矩。',
    '',
    '```js',
    'CicaTavern.background?.register({',
    "  id: 'digest', title: '整理摘要', everyTurns: 5, idleMinutes: 3,",
    '  async run(ctx) {',
    '    const { messages } = await CicaTavern.chat.messages({ from: -10 })',
    "    await CicaTavern.plugin.storage.write([['last', messages[messages.length - 1].nodeId]])",
    "    await CicaTavern.plugin.post({ type: 'done' })",
    '  },',
    '})',
    '```',
    '',
    'id 必填：英文字母开头，字母、数字、_、-，最多 40 个字符，同一个插件里不能重复。title 可选，40 字以内。everyTurns（1–1000）和 idleMinutes（1–120）是整数，至少写一个。一个插件最多 20 个任务。写错了这段脚本不加载，原因在错误日志里。',
    '',
    table(['ctx', '内容'], [
      ['`task`、`reason`', '任务的 id；`turns`、`idle` 或 `manual`（玩家点了「现在跑一次」）'],
      ['`chatId`、`nodeId`、`turn`', '哪段对话；开始时最新的那条回复；第几轮'],
      ['`lastTurn`', '这条分支上，上次做完时是第几轮，没有是 0。只记在这台设备上'],
      ['`getStorage(key)`', '插件 localStorage 的快照，只读，没有是 null'],
    ]),
    '',
    table(['能用的', '能力'], [
      ['`plugin.storage.*`、`plugin.post`、`has`、`apiVersion`', '无'],
      ['`chat.messages`', '`history`'],
      ['`chat.info`、`context.usage`、`context.archive`、`memory.list`、`memory.recalled`', '`system`'],
      ['`chat.addVersion`', '`messages`'],
      ['`memory.add`、`memory.update`、`memory.remove`', '`memoryWrite`'],
      ['`model.list`、`model.generate`（没有 onText、quota；queue:true 抛 unavailable）', '`model`，而且玩家选了允许；没允许抛 `not-allowed`'],
      ['`fetch(url, { method, headers, body })`', '`net`；只连代码里写了完整地址的公网主机'],
      ['`setTimeout`、`clearTimeout`、`URL`、`TextEncoder`、`atob`', '无'],
    ]),
    '',
    '每次运行是新的沙盒，变量不留。异步调用都要 await：run 返回后没等的请求停下。连续计算最多 3 秒，一次运行最多 10 分钟，模型同时 2 次、每分钟 10 次。fetch 的 body 只收字符串（最多 2 MB），回答是文字（最多 4 MB），一次 30 秒；连不上才抛错，error.code 有 undeclared、not-allowed、private-address、timeout、too-large、network、stopped。写记忆簿和加版本会等正在写的回复写完；玩家已经换了分支就抛 changed，不写。出错不会马上重试，等下一次。plugin.post 只有正开着这段对话的页面收得到，一次最多 100 KB：内容要存进 plugin.storage。样板 templates/plugin-background。',
    '',
    '### 替应用写剧情存档：CicaTavern.compaction（4.0.1 起，能力 compact）',
    '',
    '在页面上跑（脚本、面板、整页），不问玩家，投稿不用写理由。脚本里同时有 transport.register、memory.provideRecall 或 background.register 的，整段只在服务器上跑，登记不上：分成两段。玩家点「压缩上下文」时由插件写，写不成可以换回应用。上下文快满时的自动压缩也先问插件（task.by 是 auto）：玩家的那句话在等，最多 180 秒，没写成就由应用写。玩家能在设置里指定由谁写。',
    '',
    '```js',
    'await CicaTavern.compaction?.provide(async task => {',
    '  const { text, cut } = await CicaTavern.model.generate({ prompt: task.instruction, maxTokens: 16000 })',
    "  if (cut) throw new Error('存档没写完')",
    '  return text',
    '})',
    '```',
    '',
    'task.turns 只有上次压缩以后的，更早的在 task.archive.summary 里，新的存档要把它也写进去。写到上限（cut）的不要交：缺的是最新的剧情。写的时候 memory.add 会报 busy，要写记忆就在返回里带 memory，或者把模型的原话整段返回（instruction 里已经要了记忆条目）；没声明 memoryWrite 的，交了也不读。写的时候剧情变了，这份不写入。',
    '',
    ...overlayReference(),
    '## 插件分批存储（可选，需要新版）',
    '',
    '只在插件的页面或脚本框架、插件开启且有当前对话时使用。先检查 `window.CicaTavern?.plugin?.storage`；旧版没有这个接口，不要自动把大数据改存 localStorage。宿主只允许读写本插件当前对话；切换后重新读取，忽略旧请求返回的结果。权限、用量和 revision 按插件共享。',
    '',
    '硬限制：每批 1–100 对，按 JSON.stringify(entries).length 最多 64000 个 UTF-16 单位；键长 1–128，同批不重复，值为字符串。read 按键升序，prefix 是前缀，after 不含本键。usage 返回 {local,batch,used,limit,remaining,expanded,readOnly,revision}。local 是原 localStorage 对象的 JSON 长度（空对象为 2），上限仍为 50 万；batch 是所有 [对话ID,键,值] 行组成的数组的 JSON 长度，空为 0。默认合计 500 万，玩家可在插件管理 → 数据与容量主动扩到 1000 万（4.0.x 是 50 万和 500 万，以 usage 返回的 limit 为准）。撤权后超额仍可读、导出和删除，不能写入。每批独立原子保存，不是跨批事务。',
    '',
    '失败时 Promise 以 Error 拒绝：`error.message` 是给玩家看的文字，随界面语言变化，不要拿来判断；`error.code` 是固定的代码，按它分支：',
    '',
    table(['code', '什么时候', '怎么办'], [
      ['`conflict`', '传了 revision，但数据已被别处改过（别的窗口，或多端同步刚写进来）', '重新读取，核对后再决定要不要写'],
      ['`quota`', '写入后会超过合计上限，或已经超额（只读）', '删掉不要的数据，或请玩家在「数据与容量」扩容；整批没有写入'],
      ['`unavailable`', '插件被关掉、停用或已卸载', '停止读写，不要重试'],
      ['`chat-gone`', '这个对话已经不存在（被删除）', '丢掉这个对话的待写数据'],
      ['`chat-changed`', '玩家已切到别的对话，这是旧对话发出的请求', '按新对话重新读取，忽略这次结果'],
      ['`damaged`', '本机这个插件的分批数据文件坏了', '停止读写分批数据，提示玩家到「数据与容量」清空分批数据（坏文件会改名留底）；localStorage 不受影响'],
      ['`invalid`', '参数不合上面的硬限制', '改代码，重试没有用'],
      ['`failed`', '其它：网络断了、存盘失败等', '稍后重新读取确认，勿盲重试'],
    ]),
    '',
    '没有 `code` 的旧版只有 `message`；以后可能增加新的代码，不认识的按 `failed` 处理。',
    '',
    '记忆插件示例（可选）：同一楼层重复生成时复用稳定键，避免重复追加。用 revision 检查并发修改；冲突、切换、超额或存盘失败时停止，重新读取确认，勿盲重试。',
    '',
    '```js',
    'async function saveMemory(floorKey, summary) {',
    '  const db = window.CicaTavern?.plugin?.storage',
    '  if (!db) return false',
    '  const { revision } = await db.usage()',
    '  await db.write([[`memory/${floorKey}`, JSON.stringify(summary)]], revision)',
    '  return true',
    '}',
    'async function readMemories(db, consume) {',
    '  const { revision } = await db.usage()',
    '  let after',
    '  do {',
    '    const page = await db.read({ prefix: "memory/", after, revision })',
    '    await consume(page.entries)',
    '    after = page.next',
    '  } while (after)',
    '}',
    '```',
    '',
    '迁移先导出备份，确认旧记录所属对话后分批复制、回读核对，再删旧键；不要在每个对话重复搬同一份旧数据。测试重复生成、两窗同时改、写满、撤权、切换对话和重启。删除对话回收对应行，卸载会删除全部数据。玩家可在「数据与容量」导出含 localStorage 的所有对话快照（非插件文件）；整机备份勾选角色卡保存这些文件，恢复后需重新扩容；恢复时只留下恢复后本机还有的对话的行。',
    '',
    '4.0.1 起分批数据随多端同步走（两台都装了这个插件、都是 4.0.1 或更新；更早的版本里只在本机），不用声明。两台都改过时按键合：不同的键都留，同一个键用较新的，不通知插件，所以一条数据一个键，不要把整个名册塞进一个键；localStorage 改的键有重叠时整份用较新的一边。同步写入后 revision 会变，带旧的写得到 conflict，重读即可。键要两台算出来一样。降级到没有这个接口的旧版时，这部分数据不会被读取，也不会被删除，升回来还在。',
    '',
  ].join('\n')
}

const SKILL = `---
name: cicatavern-workshop
description: 为 CicaTavern 写卡、做创意工坊作品时用：角色卡（世界书、MVU 变量、EJS 模板、正则、状态栏、卡片界面、游戏规则、酒馆助手脚本、带素材的文件包，也包括接着改创作向导做的卡）、插件、mod、预设、正则集、世界书、文风、界面配色、主题、状态栏外观、题材包。用户说「给 CicaTavern 做一张卡」「改这张卡」「做个工坊插件」「给这张卡做 mod」「检查能不能投工坊」时用。
---

# CicaTavern 创意工坊

先读创作者工具包的 \`AGENTS.md\`，照里面的工作流做：先问作者，先定这件作品自己的设计，再从 \`templates/\` 复制样板（样板只教格式，不要照搬它的设计），照 \`spec/\` 改，用 \`node tools/cica-workshop.mjs check <路径> --json\` 查到没有 error，再用 \`pack\` 打包，最后交给作者在 CicaTavern 里试玩、由作者本人投稿。

写卡要的知识（内容怎么拼给模型、世界书、宏、MVU 变量、EJS、正则、状态栏、脚本、向导做的卡、和 SillyTavern 的差别）在 \`knowledge/\`：先看 \`knowledge/README.md\` 的目录，读和这次有关的几篇。

规矩、格式和接口都以工具包里的文件为准，这里不重复。工具包不在手边时，先下载它：\`git clone https://github.com/CicaTavern-Workshop/creator-kit.git\`（国内镜像 \`git clone https://cnb.cool/cicatavern/workshop/creator-kit.git\`）。
`

const CODEX = `<!-- 贴进项目的 AGENTS.md：让 Codex 为 CicaTavern 创意工坊做作品。 -->
## CicaTavern 创意工坊

为 CicaTavern 创意工坊做作品（角色卡、插件、mod、预设、正则集、世界书、文风、界面配色、主题、状态栏外观、题材包）时，先读创作者工具包（https://github.com/CicaTavern-Workshop/creator-kit，国内镜像 https://cnb.cool/cicatavern/workshop/creator-kit）的 \`AGENTS.md\`，写卡要的知识查 \`knowledge/README.md\` 的目录，照工作流做：从 \`templates/\` 复制样板，照 \`spec/\` 改，用 \`node tools/cica-workshop.mjs check <路径> --json\` 查到没有 error，再 \`pack\`，最后交给作者在 CicaTavern 里试玩、由作者本人投稿。不要替作者投稿，不要生成或读取作者钥匙。
`

// The generated pages the knowledge pages lean on, listed in knowledge/README.md.
const KNOWLEDGE_GENERATED = [
  { file: 'api/ejs.md', about: 'EJS 模板能用的每个函数、装饰行和沙箱的限制' },
  { file: 'api/tavern-helper.md', about: '酒馆助手的函数在页面和服务器上各支持哪些、要什么能力、事件名' },
  { file: 'api/cicatavern.md', about: 'CicaTavern 对象（卡片界面、卡脚本、插件里能用的）' },
  { file: 'api/cicatavern.d.ts', about: '同一个对象的类型声明，编辑器用来补全和提示；要看某个接口收什么、返回什么，这里最细' },
  { file: 'spec/card.md', about: '角色卡的每个字段和上限' },
  { file: 'spec/checks.md', about: 'check 会报的每个结果代码和怎么改' },
  { file: 'spec/sim-tune.md', about: '模拟经营的数值表：卡在 sim.tune 里能改的每个数、默认和范围' },
]

/** Every generated file → its text, by its path inside the kit. */
export async function specFiles(root = ROOT) {
  const version = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8')).version
  const out = {}
  for (const [kind, schema] of Object.entries(schemas())) out[`spec/schema/${kind}.schema.json`] = `${JSON.stringify(schema, null, 2)}\n`
  for (const [kind, spec] of Object.entries(FIELDS)) out[`spec/${kind}.md`] = kindPage(kind, spec, version)
  out['spec/checks.md'] = checksPage(version)
  out['spec/README.md'] = indexPage(version)
  out['spec/json-packs.md'] = jsonPacksPage(version)
  out['spec/sim-tune.md'] = simTunePage(version)
  out['api/tavern-helper.md'] = tavernHelperPage(version)
  const api = await cicaTavernApi(root)
  out['api/cicatavern.md'] = cicaTavernPage(version, api)
  out['api/cicatavern.d.ts'] = apiTypes(await readFile(path.join(root, 'types', 'plugin-api.d.ts'), 'utf8'), api, version)
  out['api/ejs.md'] = ejsPage(version)
  out['knowledge/README.md'] = knowledgeIndex(await readPages(root), KNOWLEDGE_GENERATED)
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

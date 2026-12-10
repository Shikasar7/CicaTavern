// 字段表 (plans/35 第二节「Schema 和接口参考」): what each kind of work's file holds, for the 创作者工具包's spec/*.md and
// spec/schema/*.schema.json (scripts/creator-kit-spec.mjs writes both from here). The limits are the code's own
// constants, imported from where the cleaning functions keep to them, so a number is written once. `required` is what
// the checks stop on when it is missing (test/workshop-kit-spec.test.mjs takes each away from each template and sees
// both the schema and the checks say no).
//
// A field: { type, about, required?, max?, min?, const?, enum?, pattern?, props?, items?, values? }
//   max: the most characters (string), items (array) or the largest number; values: what an object's every value is.
import { PALETTE_KEYS } from '../../web/shared/appearance.js'
import { GENRE_ABOUT_MAX, GENRE_FORMAT, GENRE_NAME_MAX } from '../../web/shared/genre-packs.js'
import { PLUGIN_LIMITS, PLUGIN_FORMAT } from '../plugins.mjs'
import { LOOK_FORMAT, LOOK_PICTURE_MAX } from '../looks.mjs'
import { PALETTE_FORMAT, PALETTE_PICTURE_MAX } from '../palettes.mjs'
import { MOD_FIELDS, MOD_FORMAT, MOD_LIMITS, MOD_PARTS } from './mods.mjs'
import { FILES_LIST, ITEM_LIMITS, MAX_PREVIEWS } from './publish.mjs'
import { PACK_FORMAT, PACK_MANIFEST, PARTS } from '../card-pack.mjs'
import { MAX_STYLES, MAX_STYLE_SAMPLES, STYLE_ID, STYLE_NAME_MAX, STYLE_NOTE_MAX, STYLE_VAR_MAX } from '../../web/shared/art-styles.js'
import { MAX_FILE, MAX_PACK_FILE, MAX_PICTURE, OFFICIAL_MAX_PACK_FILE, RATINGS, TYPES, UPLOAD_MAX_PACK_FILE, ZONES } from './format.mjs'

const MB = 1024 * 1024
const str = (about, more = {}) => ({ type: 'string', about, ...more })
const bool = (about, more = {}) => ({ type: 'boolean', about, ...more })
const int = (about, more = {}) => ({ type: 'integer', about, ...more })
const obj = (about, props, more = {}) => ({ type: 'object', about, props, ...more })
const list = (about, items, more = {}) => ({ type: 'array', about, items, ...more })
const need = field => ({ ...field, required: true })
const DATA_URL = '^data:image/(png|jpeg|webp);base64,'
// 卡的画风 (plans/37): the styles a pack (or a 画风包 mod) declares, and what picks one.
const artStyle = obj('一种画风', {
  id: need(str('画风的 id：小写字母或数字开头，字母、数字、_、-，最多 24 个', { pattern: STYLE_ID.source })),
  name: str('给玩家看的名字（换画风、立绘页的开关上显示）', { max: STYLE_NAME_MAX }),
  note: str('一句说明', { max: STYLE_NOTE_MAX }),
  samples: list('例图：界面图（images）的名字，换画风时和 CicaTavern.assetIndex().styles 里给出地址', str('界面图名'), { max: MAX_STYLE_SAMPLES }),
})
const styleFields = {
  styleVar: str('选画风的变量路径，比如「设定.画风」：值写画风的 id 或名字，变了就整张卡换过去（应用按变量取图，不进提示词）', { max: STYLE_VAR_MAX }),
  styles: list('卡有哪几种画风（带了 sprites、cgs 或 images 时一起带上）；第一种是默认画风，它的图就是原来的位置（写在 file、pictures，别再写进 styles），其余画风的图挂在每张图的 styles 里', artStyle, { max: MAX_STYLES }),
}
const ITEM_ID = '^[a-z0-9][a-z0-9-]{1,31}\\.[a-z0-9-]{1,48}$'

// The oldest CicaTavern each kind works with in the workshop (what a spec page says it is for; the kit's tool and pages
// are made from whatever version builds them, which is not this). Every kind goes through the workshop, 3.0.0 on.
export const WORKSHOP_SINCE = '3.0.0'

/** The limits every spec page states (sizes in bytes). */
export const LIMITS = Object.freeze({
  file: MAX_FILE,
  pack: MAX_PACK_FILE,
  officialPack: OFFICIAL_MAX_PACK_FILE,
  uploadPack: UPLOAD_MAX_PACK_FILE,
  picture: MAX_PICTURE,
  previews: MAX_PREVIEWS,
  packFiles: 4000,
  packPicture: 12 * MB,
})

const regexScript = obj('一条正则（SillyTavern 的格式）', {
  id: str('编号，同一个正则集里不重复'),
  scriptName: str('名字，显示在正则列表里'),
  findRegex: need(str('查找的表达式，写成 /表达式/标志；能编译才算数')),
  replaceString: str('换成什么；$1 是第一个括号里的内容'),
  placement: list('作用在哪里：1 玩家的消息，2 回复', int('位置')),
  markdownOnly: bool('只改显示，不改发给模型的文字'),
  promptOnly: bool('只改发给模型的文字，不改显示'),
  disabled: bool('先关着'),
  minDepth: int('最浅作用到第几层（空：不限）'),
  maxDepth: int('最深作用到第几层（空：不限）'),
})

const bookEntry = obj('一个条目（SillyTavern 的格式）', {
  uid: int('编号，同一本书里不重复'),
  key: list('关键词：对话里出现任意一个就用上这条', str('关键词')),
  keysecondary: list('次要关键词（和 selective 一起用）', str('关键词')),
  content: str('条目的内容，用上时放进提示词'),
  comment: str('标题，只给人看'),
  constant: bool('常驻：不看关键词，一直用上'),
  disable: bool('先关着'),
  order: int('排在第几（小的在前）'),
  position: int('放在提示词的哪里（SillyTavern 的位置编号）'),
  depth: int('插入的深度（position 为 4 时）'),
})

/** Each kind's file: what the spec page and the schema say of it. */
export const FIELDS = Object.freeze({
  card: {
    title: '角色卡',
    since: WORKSHOP_SINCE,
    file: `.png（卡的数据写在 PNG 里，最大 ${MAX_FILE / MB} MB）或 card.json；带素材时打成 .cicapack（见 cicapack）`,
    about: 'SillyTavern 的 chara_card_v2 格式，CicaTavern 自己的设置放在 data.extensions.cicatavern 里。下表是应用会读的字段；没列出的字段原样保留。',
    root: obj('角色卡', {
      spec: str('写 chara_card_v2', { const: 'chara_card_v2' }),
      spec_version: str('写 2.0'),
      data: need(obj('卡的内容', {
        name: need(str('角色名')),
        description: str('角色描述'),
        personality: str('性格'),
        scenario: str('场景'),
        first_mes: str('第一条开场白'),
        alternate_greetings: list('其他开场白，玩家开新对话时可以选', str('开场白')),
        mes_example: str('对话示例'),
        system_prompt: str('系统提示（覆盖预设里的）'),
        post_history_instructions: str('历史后指令'),
        creator_notes: str('给玩家看的说明'),
        tags: list('标签', str('标签')),
        creator: str('作者'),
        character_version: str('卡的版本'),
        character_book: obj('卡里的世界书', { name: str('书名'), entries: list('条目', bookEntry) }),
        extensions: obj('扩展数据', {
          regex_scripts: list('卡自带的正则', regexScript),
          tavern_helper: obj('酒馆助手脚本（scripts 列表；能调用的函数见 api/tavern-helper.md）', {}),
          cicatavern: obj('CicaTavern 自己的设置', {
            status_bar: obj('状态栏：显示哪些变量、怎么显示（spec 里没展开，用应用里的状态栏编辑器做好再导出最稳）', {}),
            cover: obj('开场页', {}),
            user_name: str('建议玩家用的名字', { max: 24 }),
            read_only: list('只读的部分', str('部分')),
            plots: list('剧本', obj('一个剧本', {})),
            default_plot: str('默认的剧本'),
            game: obj('游戏规则（规则书）', {}),
          }),
        }),
      })),
    }),
    notes: [
      '卡片界面（回复里的网页界面）的代码放在世界书里标题以 @frame-ui 开头的条目里；能调用的函数见 api/cicatavern.md 和 api/tavern-helper.md。',
      '立绘、场景图、CG、表情包、规则书的图是文件包的一部分，不在卡里：见 cicapack。',
      '脚本不从网上加载代码；用到发消息、调模型、联网时，投稿时要写理由。',
    ],
  },
  cicapack: {
    title: '文件包（带素材的卡）',
    since: WORKSHOP_SINCE,
    file: `.cicapack：一个 zip。投到官方工坊最大 ${UPLOAD_MAX_PACK_FILE / MB} MB（在线提交和「只导出文件」一样），第三方源最大 ${MAX_PACK_FILE / MB} MB；最多 ${LIMITS.packFiles} 个文件，单张图最大 ${LIMITS.packPicture / MB} MB`,
    about: `zip 里有：card.png 或 card.json（卡本身）、${PACK_MANIFEST}（清单：带了哪些部分）、${FILES_LIST}（每个文件的大小和 SHA-256），以及各部分的图（roster/、sprites/、scenes/、cgs/、stickers/、foes/、skills/、look/、images/）。${FILES_LIST} 由 pack 命令计算，不要手写。`,
    root: obj(PACK_MANIFEST, {
      format: need(str(`写 ${PACK_FORMAT}`, { const: PACK_FORMAT })),
      version: int('格式版本，写 1', { const: 1 }),
      name: str('卡名'),
      card: str('卡的文件：card.png 或 card.json', { enum: ['card.png', 'card.json'] }),
      parts: list('带了哪些部分', str('部分', { enum: [...PARTS] })),
      sprites: obj('立绘和表情（parts 里有 sprites 时）；每张图的记录可以有 styles：{ 画风id: { file, live? } }，是同一张图的别的画风', {}),
      scenes: list('场景图（parts 里有 scenes 时）', obj('一张场景图', {})),
      cgs: list('CG 分组（parts 里有 cgs 时）；一组可以有 styles：{ 画风id: [文件名…] }，是这组的别的画风', obj('一组 CG', {
        when: obj('出现条件（3.1.0 起）：满足时才把这组列给模型。写法同剧本出口的 needs', {
          vars: list('变量条件，全部满足才算（最多 4 条）', obj('一条变量条件', {
            path: str('变量路径，如 主角.出身'),
            op: str('比较', { enum: ['>=', '>', '<=', '<', '=', '!='] }),
            value: str('比较的值（数字或文字）'),
          })),
          plot: str('这个剧本（剧本的 id）正在跑时才列；seen、unseen 说的是这个剧本里的幕'),
          seen: str('剧本里走过这一幕（幕的 id）之后才列'),
          unseen: str('剧本走到这一幕（幕的 id）之前才列'),
        }),
        keys: list('关键词（3.1.0 起，最多 12 个）：最近两轮或玩家这一轮的话里提到其中一个才列，并排在前面', str('一个词，最多 20 字')),
      })),
      images: obj('界面图：名字 → 文件名（parts 里有 images 时）；卡片界面用 CicaTavern.assetUrl({ image }) 取', {}),
      ...styleFields,
    }),
    notes: [
      '最方便的做法：在 CicaTavern 里把卡做好，用「导出角色卡 → 带上图片和设置」导出，再照这个清单改。',
      'files.json 列出包里每个文件；多一个、少一个或者指纹对不上，都装不上。',
      '几种画风（plans/37）：sprites.<人物id> 写 { file, styles: { aurora: { file } } }，outfits、expressions 里的每张图也一样；cgs 里一组写 { name, pictures: [...], styles: { aurora: [...] } }。某种画风没有的图，玩家看到的是默认画风那张。立绘页每人一个画风开关，聊天页 ⋯ 里有「换画风…」。',
      '只带别的画风的图（画风包）：立绘记录不写 file、只写 styles，CG 组不写 pictures、只写 styles，就只给卡里已有的那张图、那组 CG 补上这种画风；卡里没有的跳过。原卡没声明过 styles 的，应用在前面补一种「原来的画风」（id 是 default），就是卡原来的图；想自己给它起名，就把它写在 styles 的第一个，比如 [{ id: "ink", name: "水墨" }, { id: "aurora", name: "极光" }]。以后原卡更新时声明了自己的画风，就换成原卡写的。',
    ],
  },
  mod: {
    title: 'mod',
    since: WORKSHOP_SINCE,
    file: `.cicamod：一个 zip，里面有 mod.json、${FILES_LIST}，带图时按文件包的布局放图`,
    about: '给工坊里一张卡做的扩展：加条目、加开场、加正则和脚本，替换或关掉原卡的内容。装上后玩家随时能关掉，卡会回到原来的样子。',
    root: obj('mod.json', {
      format: need(str(`写 ${MOD_FORMAT}`, { const: MOD_FORMAT })),
      version: need(int('格式版本，写 1', { const: 1 })),
      for: need(str('给哪张卡：工坊里的条目编号「作者短名.条目名」', { pattern: ITEM_ID })),
      id: str('这个 mod 自己在工坊的编号「作者短名.条目名」（可选）：写了的话，「从文件装 mod」试装的和以后从工坊装的认作同一个，后装的替换前一个', { pattern: ITEM_ID }),
      forVersion: str('适用原卡的哪些版本，比如 >=1.0.0（可选）：从文件试装时只提示、不拦；投稿时在应用里再填'),
      entries: obj('世界书条目', {
        add: list('加的条目（SillyTavern 的格式）', bookEntry, { max: MOD_LIMITS.list }),
        replace: list('替换的条目', obj('一条替换', { uid: need(str('原卡条目的 uid')), title: str('原卡条目的标题（对得上才换）'), entry: need(bookEntry) }), { max: MOD_LIMITS.list }),
        off: list('关掉的条目', obj('一条', { uid: need(str('原卡条目的 uid')), title: str('原卡条目的标题') }), { max: MOD_LIMITS.list }),
      }),
      regex: obj('正则', { add: list('加的正则', regexScript, { max: MOD_LIMITS.regex }), off: list('关掉的正则：{ id } 或 { name }', obj('一条', { id: str('编号'), name: str('名字') }), { max: MOD_LIMITS.regex }) }),
      scripts: obj('酒馆助手脚本', { add: list('加的脚本', obj('一段脚本', {}), { max: MOD_LIMITS.scripts }), off: list('关掉的脚本：{ id } 或 { name }', obj('一段', { id: str('编号'), name: str('名字') }), { max: MOD_LIMITS.scripts }) }),
      openings: obj('开场', { add: list('加的开场白', str('开场白'), { max: MOD_LIMITS.openings }) }),
      fields: obj(`改几段文字：${Object.keys(MOD_FIELDS).join('、')}，每段 { append } 或 { replace }`, Object.fromEntries(Object.keys(MOD_FIELDS).map(name => [name, obj(name, { append: str('接在后面', { max: MOD_LIMITS.field }), replace: str('整段换掉', { max: MOD_LIMITS.field }) })]))),
      statusBar: obj('换掉卡的状态栏（整个）', {}),
      pack: obj('带的图和规则（文件包清单的格式）', { parts: list('带了哪些部分', str('部分', { enum: [...MOD_PARTS] })), ...styleFields }),
    }),
    notes: ['要替换、关掉的条目按 uid 找，标题也写上：对不上的会跳过，不会猜。', '做 mod 要原卡的许可允许改编，且原作者没有关掉「接受 mod」。', '在本机试：pack 打成 .cicamod，在 CicaTavern 的「创意工坊 → 已安装 → 从文件装 mod…」装到它写的那张卡上；装上的标「本地 · 未审核」，再装一次就替换。',
      '只能试装到**从工坊装过的**那张卡上（手动导入、和工坊审核版一模一样的卡也算）；作者自己导入、和审核版不一样的卡装不了（在本机改过的工坊卡可以，装的时候会先问要不要覆盖改动）。没有那张卡时，先请作者从工坊装上原卡。',
      'agent 自己试不了的时候（没有工坊源、没有那张卡），只跑 check 和 pack，把 .cicamod 交给作者去试。',
      '画风包 mod：pack 的 parts 写 sprites 或 cgs，styles 声明这种画风，图只写在 styles 里（见 cicapack 的说明）。原卡已经有几种画风的，只声明新加的那种就行；原卡没声明过的，应用把卡原来的图列成第一种「原来的画风」，也可以自己在 styles 的第一个写上它的 id 和名字；关掉 mod 时这种画风和它的图一起拿掉。'],
  },
  plugin: {
    title: '插件',
    since: WORKSHOP_SINCE,
    file: `plugin.json（最大 ${MAX_FILE / MB} MB）`,
    about: '在所有对话里运行的小程序：可以加按钮、右栏面板和自己的设置页。装上后默认关着，玩家看过能做什么再打开。至少要有一段脚本或一个页面。',
    root: obj('plugin.json', {
      format: need(str(`写 ${PLUGIN_FORMAT}`, { const: PLUGIN_FORMAT })),
      version: int('格式版本，写 1', { const: 1 }),
      name: str('插件名', { max: PLUGIN_LIMITS.name }),
      about: str('一段说明', { max: PLUGIN_LIMITS.about }),
      scripts: list('脚本（酒馆助手脚本的格式：name、content）', obj('一段脚本', { name: str('名字'), content: str('代码') }), { max: PLUGIN_LIMITS.scripts }),
      pages: obj('页面', {
        panel: obj('右栏的面板', { title: str('标题', { max: PLUGIN_LIMITS.title }), html: need(str('整页的 HTML（脚本写在里面）', { max: PLUGIN_LIMITS.page })) }),
        settings: obj('设置页', { title: str('标题', { max: PLUGIN_LIMITS.title }), html: need(str('整页的 HTML', { max: PLUGIN_LIMITS.page })) }),
      }),
    }),
    notes: ['插件能调用的 CicaTavern.plugin、panel、settingsPage 见 api/cicatavern.md；每种能力（发消息、联网……）都会写在插件的说明里给玩家看。'],
  },
  palette: {
    title: '界面配色',
    since: WORKSHOP_SINCE,
    file: 'palette.json',
    about: `应用界面的一套颜色：浅色、深色各 ${PALETTE_KEYS.length} 个，都要有。字要看得清：审核会量对比度。`,
    root: obj('palette.json', {
      format: str(`写 ${PALETTE_FORMAT}`, { const: PALETTE_FORMAT }),
      version: int('格式版本，写 1', { const: 1 }),
      name: str('配色名'),
      light: need(obj('浅色', Object.fromEntries(PALETTE_KEYS.map(key => [key, need(str(`颜色 ${key}，写成 #rrggbb`, { pattern: '^#[0-9a-fA-F]{6}$' }))])))),
      dark: need(obj('深色', Object.fromEntries(PALETTE_KEYS.map(key => [key, need(str(`颜色 ${key}，写成 #rrggbb`, { pattern: '^#[0-9a-fA-F]{6}$' }))])))),
      backdrop: str(`背景图，data URL（最大 ${PALETTE_PICTURE_MAX / MB} MB）`, { pattern: DATA_URL }),
      backdropOpacity: { type: 'number', about: '背景图的不透明度，0 到 1', min: 0, max: 1 },
    }),
    notes: [`${PALETTE_KEYS.join('、')}：bg 是底色，ink 是正文，muted、faint 是次要的字，accent 是强调色，accent-ink 是强调色上的字。`],
  },
  look: {
    title: '状态栏外观',
    since: WORKSHOP_SINCE,
    file: 'look.json',
    about: '状态栏的样式（CSS）和装饰图。网上的图和字体、固定定位、状态栏以外的选择器都会被去掉。',
    root: obj('look.json', {
      format: str(`写 ${LOOK_FORMAT}`, { const: LOOK_FORMAT }),
      version: int('格式版本，写 1', { const: 1 }),
      name: str('外观名'),
      skin: need(obj('样式', { name: str('样式名'), css: need(str('只写状态栏里的样式；装饰图用 var(--pic-…) 引用')) })),
      palette: obj('状态栏的配色', {}),
      pictures: obj(`装饰图：名字写成 --pic-decor-…，值是 data URL（每张最大 ${LOOK_PICTURE_MAX / MB} MB）`, {}, { values: str('data URL', { pattern: DATA_URL }) }),
    }),
    notes: ['装饰图按全年龄的标准审核。'],
  },
  genre: {
    title: '题材包',
    since: WORKSHOP_SINCE,
    file: 'genre.json',
    about: '换掉游戏规则里的叫法和设置，让武侠以外的题材（修仙、科幻、养成……）读起来顺。',
    root: obj('genre.json', {
      format: need(str(`写 ${GENRE_FORMAT}`, { const: GENRE_FORMAT })),
      version: need(int('格式版本，写 1', { const: 1 })),
      name: need(str('题材包的名字', { max: GENRE_NAME_MAX })),
      about: str('说明', { max: GENRE_ABOUT_MAX }),
      pack: need(obj('改哪些设置（至少一个有效的）', {
        energyName: str('「内力」改叫什么'),
        words: obj('其他叫法：原来的说法 → 新的说法', {}),
        skills: obj('开局的技能：技能名 → 种类', {}),
        types: obj('属性克制', {}),
        forms: obj('形态', {}),
        growth: obj('养成', {}),
        look: str('外观风格'),
        lead: str('谁带队：self 或 command', { enum: ['self', 'command'] }),
        tame: bool('能不能收服'),
        level: str('规则的完整程度'),
      })),
    }),
    notes: [],
  },
  preset: {
    title: '预设',
    since: WORKSHOP_SINCE,
    file: 'preset.json（SillyTavern 导出的预设，或 CicaTavern 导出的预设文件）',
    about: '发给模型的提示词怎么排。至少要有一段有内容的提示词；不能带脚本。',
    root: obj('preset.json（SillyTavern 格式）', {
      prompts: need(list('提示词', obj('一段提示词', { identifier: need(str('编号')), name: str('名字'), role: str('system、user 或 assistant', { enum: ['system', 'user', 'assistant'] }), content: str('内容') }))),
      prompt_order: list('顺序和开关', obj('一组顺序', { character_id: int('100001 是 SillyTavern 通用的那组'), order: list('顺序', obj('一项', { identifier: str('编号'), enabled: bool('开着') })) })),
    }),
    notes: ['提示词里不要让模型写 <script>、onclick 或整页网页：审核时人会读。'],
  },
  regex: {
    title: '正则集',
    since: WORKSHOP_SINCE,
    file: 'regex.json（SillyTavern 导出的正则，一条或一组）',
    about: `改显示或发给模型的文字。一个正则集最多 200 条；查找的表达式要能编译，不要写会回溯很久的嵌套重复。`,
    root: list('regex.json', regexScript, { max: 200 }),
    notes: ['替换成 HTML 时只做样式；会运行的代码（<script>、事件）不收。'],
  },
  worldbook: {
    title: '世界书',
    since: WORKSHOP_SINCE,
    file: 'worldbook.json（SillyTavern 导出的世界书）',
    about: '设定条目：对话里出现关键词时放进提示词。每个条目要有关键词或者设成常驻，不然永远用不上。',
    root: obj('worldbook.json', {
      name: str('书名'),
      entries: need(obj('条目：编号 → 条目', {}, { values: bookEntry })),
    }),
    notes: [],
  },
  style: {
    title: '文风',
    since: WORKSHOP_SINCE,
    file: 'style.json（或一段纯文字的 .txt）',
    about: '一段写作要求，玩家选上后放进提示词。',
    root: obj('style.json', {
      name: str('文风名'),
      content: need(str('写作要求的正文（也可以叫 text）')),
    }),
    notes: [],
  },
  item: {
    title: '投稿时填的信息',
    since: WORKSHOP_SINCE,
    file: '在 CicaTavern 的「发布」里填，不在作品文件里',
    about: '作者在应用里投稿时填写；工具包不做投稿。这里列出来，是让 agent 提前把介绍、标签、分级理由准备好交给作者。',
    root: obj('投稿信息', {
      slug: need(str('条目名：小写字母、数字和连字符；编号是「作者短名.条目名」，定了不改', { max: ITEM_LIMITS.slug, pattern: '^[a-z0-9][a-z0-9-]*$' })),
      name: need(str('名字', { max: ITEM_LIMITS.name })),
      summary: need(str('一句话简介', { max: ITEM_LIMITS.summary })),
      description: str('详细介绍', { max: ITEM_LIMITS.description }),
      version: need(str('版本号，写成 1.0.0；更新时要比上一版大', { pattern: '^\\d+\\.\\d+\\.\\d+' })),
      rating: need(str('分级', { enum: [...RATINGS] })),
      zone: need(str('分区：全年龄和 15+ 只能是 sfw；18+ 在 nsfw-all、nsfw-m、nsfw-f 里选一个。abyss（深渊区）暂未开放，选了会报 abyss-closed', { enum: [...ZONES] })),
      ratingWhy: list('分级理由', str('理由', { max: ITEM_LIMITS.ratingWhyLength }), { max: ITEM_LIMITS.ratingWhy }),
      tags: list('标签', str('标签', { max: ITEM_LIMITS.tagLength }), { max: ITEM_LIMITS.tags }),
      terms: need(obj('许可', { repost: need(bool('允许转载')), remix: need(bool('允许改编（别人做 mod 要这一项）')), credit: need(bool('转载、改编要署名')), source: need(str('来源：原创、同人（原作名）或获授权转载', { max: ITEM_LIMITS.source })), basedOn: str('改编自哪个工坊条目') })),
      scriptsWhy: obj('代码用到的能力各写一句为什么：send（自己发送）、model（调模型）、net（联网）', {}, { values: str('理由', { max: ITEM_LIMITS.scriptsWhy }) }),
      changes: str('这次改了什么（更新时）', { max: ITEM_LIMITS.changes }),
    }),
    notes: [`缩略图和预览图：每张最大 ${MAX_PICTURE / MB} MB，最多 ${MAX_PREVIEWS} 张预览图，一律不能有裸露。`, `种类：${TYPES.join('、')}。`],
  },
})

/** A field tree as JSON Schema (2020-12). */
export function schemaOf(field) {
  const out = {}
  if (field.about) out.description = field.about
  if (field.type) out.type = field.type
  if (field.const !== undefined) out.const = field.const
  if (field.enum) out.enum = field.enum
  if (field.pattern) out.pattern = field.pattern
  if (field.type === 'string' && field.max !== undefined) out.maxLength = field.max
  if (field.type === 'array' && field.max !== undefined) out.maxItems = field.max
  if (['number', 'integer'].includes(field.type) && field.max !== undefined) out.maximum = field.max
  if (['number', 'integer'].includes(field.type) && field.min !== undefined) out.minimum = field.min
  if (field.type === 'object') {
    const props = Object.entries(field.props ?? {})
    if (props.length) out.properties = Object.fromEntries(props.map(([name, one]) => [name, schemaOf(one)]))
    const required = props.filter(([, one]) => one.required).map(([name]) => name)
    if (required.length) out.required = required
    if (field.values) out.additionalProperties = schemaOf(field.values)
  }
  if (field.type === 'array' && field.items) out.items = schemaOf(field.items)
  return out
}

/** A field tree as rows for a table: [path, type, required, limit, about]. */
export function rowsOf(field, at = '', out = []) {
  const limit = [
    field.const !== undefined ? `固定为 ${JSON.stringify(field.const)}` : '',
    field.enum ? `之一：${field.enum.join('、')}` : '',
    field.max !== undefined ? (field.type === 'string' ? `最多 ${field.max} 字` : field.type === 'array' ? `最多 ${field.max} 项` : `最大 ${field.max}`) : '',
    field.min !== undefined ? `最小 ${field.min}` : '',
    field.pattern ? `格式 \`${field.pattern}\`` : '',
  ].filter(Boolean).join('；')
  if (at) out.push([at, field.type ?? '', field.required ? '必填' : '', limit, field.about ?? ''])
  if (field.type === 'object') {
    for (const [name, one] of Object.entries(field.props ?? {})) rowsOf(one, at ? `${at}.${name}` : name, out)
    if (field.values) rowsOf(field.values, at ? `${at}.*` : '*', out)
  }
  if (field.type === 'array' && field.items) rowsOf(field.items, `${at || ''}[]`, out)
  return out
}

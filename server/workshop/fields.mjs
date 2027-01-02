// @ts-check
// 字段表 (plans/35 第二节「Schema 和接口参考」): what each kind of work's file holds, for the 创作者工具包's spec/*.md and
// spec/schema/*.schema.json (scripts/creator-kit-spec.mjs writes both from here). The limits are the code's own
// constants, imported from where the cleaning functions keep to them, so a number is written once. `required` is what
// the checks stop on when it is missing (test/workshop-kit-spec.test.mjs takes each away from each template and sees
// both the schema and the checks say no).
//
// A field: { type, about, required?, max?, min?, const?, enum?, pattern?, props?, items?, values? }
//   max: the most characters (string), items (array) or the largest number; values: what an object's every value is.
import { PALETTE_KEYS } from '../../web/shared/appearance.js'
import { LOOKS, NAME_PLACES, PALETTES } from '../../web/shared/look.js'
import { FRAME_NUMBERS, PART_NUMBERS, THEME_FONTS, THEME_FORMAT, THEME_LIMITS, THEME_MOTIONS, UI_NUMBERS } from '../../web/shared/theme-pack.js'
import { GENRE_ABOUT_MAX, GENRE_FORMAT, GENRE_NAME_MAX } from '../../web/shared/genre-packs.js'
import { PLUGIN_LIMITS, PLUGIN_FORMAT, PROVIDES, RELEASE } from '../plugins.mjs'
import { LOOK_FORMAT, LOOK_PICTURE_MAX } from '../looks.mjs'
import { PALETTE_FORMAT, PALETTE_PICTURE_MAX } from '../palettes.mjs'
import { MOD_FIELDS, MOD_FORMAT, MOD_LIMITS, MOD_PARTS } from './mods.mjs'
import { FILES_LIST, ITEM_LIMITS } from './publish.mjs'
import { PACK_FORMAT, PACK_MANIFEST, PARTS } from '../card-pack.mjs'
import { abilityOf, abilityWords, REASONED, wordsOf } from '../../web/shared/abilities.js'
import { createTag } from '../../web/shared/i18n.js'
import { MOODS_MAX, MOOD_ID, MOOD_KINDS, MOOD_NAME_MAX, MOOD_TAGS_MAX } from '../../web/shared/closet.js'
import { MAX_STYLES, MAX_STYLE_SAMPLES, STYLE_ID, STYLE_NAME_MAX, STYLE_NOTE_MAX, STYLE_VAR_MAX } from '../../web/shared/art-styles.js'
import { EXTENSION_FORMAT } from '../extension-format.mjs'
import { ACCESS, ACCESS_HOSTS, ACCESS_REASON, accessWords } from '../../web/shared/extension-access.js'
import { EXTENSION_CODES, EXTENSION_SINCE } from './extension-checks.mjs'
import { MAX_FILE, MAX_PACK_FILE, MAX_PICTURE, MAX_PREVIEWS, OFFICIAL_MAX_PACK_FILE, RATINGS, TYPES, UPLOAD_MAX_PACK_FILE, ZONES } from './format.mjs'

/** One the table has: every code asked for here is in it. @typedef {NonNullable<ReturnType<typeof abilityOf>>} Ability */

const MB = 1024 * 1024
// The abilities an author writes why for (web/shared/abilities.js), as the field's about says them: in Chinese.
const reasonedAbout = () => REASONED.map(code => `${code}（${wordsOf(code, abilityWords({ t: createTag(null) })).short}${/** @type {Ability} */ (abilityOf(code)).pluginOnly ? '，只限插件' : ''}）`).join('、')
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
// 换装间 (plans/85): a 表情 or 动作 of a cast member's own, as closet.json has it (web/shared/closet.js).
const mood = obj('一个表情或动作', {
  id: str('编号：x 加 9 个小写字母，自己编，同一个人不重复；没有编号的这一项会被跳过', { pattern: MOOD_ID.source }),
  name: str('名字，剧情里写【人名|名字】时用这张图；没有名字的这一项会被跳过', { max: MOOD_NAME_MAX }),
  kind: str('face 只改脸，pose 连姿势一起改', { enum: [...MOOD_KINDS] }),
  tags: str('画成什么样，英文 tag；可以不写', { max: MOOD_TAGS_MAX }),
})
const styleFields = {
  styleVar: str('选画风的变量路径，比如「设定.画风」：值写画风的 id 或名字，变了就整张卡换过去（应用按变量取图，不进提示词）', { max: STYLE_VAR_MAX }),
  styles: list('卡有哪几种画风（带了 sprites、cgs 或 images 时一起带上）；第一种是默认画风，它的图就是原来的位置（写在 file、pictures，别再写进 styles），其余画风的图挂在每张图的 styles 里', artStyle, { max: MAX_STYLES }),
}
// 主题 (plans/42): the twelve colours of one mode; its numbers, with the limits the app holds them to; one dressed part.
const COLOR = '^#[0-9a-fA-F]{6}$'
// What each of the twelve paints.
const COLOR_OF = { bg: '页面底色', pane: '两侧的栏', surface: '卡片和状态栏', raised: '窗口、菜单和输入框', line: '分隔线', 'line-soft': '更淡的分隔线', ink: '正文文字', muted: '次要文字', faint: '提示文字', accent: '强调色：按钮、链接、选中', 'accent-ink': '写在强调色上的字', lamp: '正文里的对白' }
const colors = about => obj(`${about}的 ${PALETTE_KEYS.length} 个颜色`, Object.fromEntries(PALETTE_KEYS.map(key => [key, need(str(`${COLOR_OF[key]}，写成 #rrggbb`, { pattern: COLOR }))])))
const themeNumbers = (ranges, abouts) => Object.fromEntries(Object.entries(ranges).map(([key, [min, max, usual]]) => [key, int(`${abouts[key]}（不写是 ${usual}）`, { min, max })]))
const themePart = about => obj(`${about}（不写就照底子）`, {
  fill: need(str('底色，写成 #rrggbb', { pattern: COLOR })),
  ink: need(str('字的颜色', { pattern: COLOR })),
  accent: str('强调色：选中、数值条、小标记', { pattern: COLOR }),
  edge: str('边线的颜色', { pattern: COLOR }),
  ...themeNumbers(PART_NUMBERS, { solid: '底色的不透明度，百分比。后面是什么图都要看得清字，不够时应用会自动加厚', blur: '背后的模糊，像素', round: '圆角，像素', line: '边线粗细，像素', shadow: '阴影，百分比' }),
  frame: obj('边框图，按九宫格切', {
    picture: need(str('图片名：pictures 里的一个')),
    ...themeNumbers(FRAME_NUMBERS, { slice: '从图的四边各切进去百分之几当边框', size: '边框画多宽，像素', under: '底色伸进边框底下多深，边框宽度的百分之几' }),
    repeat: str('四边怎么铺：stretch 拉伸，round 重复', { enum: ['stretch', 'round'] }),
  }),
})
const ITEM_ID = '^[a-z0-9][a-z0-9-]{1,31}\\.[a-z0-9-]{1,48}$'

// The oldest CicaTavern each kind works with in the workshop (what a spec page says it is for; the kit's tool and pages
// are made from whatever version builds them, which is not this). Every kind goes through the workshop, 3.0.0 on.
export const WORKSHOP_SINCE = '3.0.0'
/** 主题 (plans/42) came later: an older app does not list them. */
export const THEME_SINCE = '3.2.0'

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
  comment: str('标题；也会写成【标题】跟着内容发给模型，要写得模型看得懂'),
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
    about: 'SillyTavern 的角色卡格式（V2、V3 都认，data 里的字段一样；样板用 V3），CicaTavern 自己的设置放在 data.extensions.cicatavern 里。下表是应用会读的字段；没列出的字段原样保留。',
    root: obj('角色卡', {
      spec: str('chara_card_v3（spec_version 写 3.0）或 chara_card_v2（写 2.0）', { enum: ['chara_card_v3', 'chara_card_v2'] }),
      spec_version: str('3.0 或 2.0，和 spec 对上'),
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
        character_book: obj('卡里的世界书。条目的字段两套名字都认：下面这套（世界书文件的），和角色卡格式的 keys、secondary_keys、enabled、insertion_order、position 写 before_char / after_char（样板用的这套）', { name: str('书名'), entries: list('条目', bookEntry) }),
        extensions: obj('扩展数据', {
          regex_scripts: list('卡自带的正则', regexScript),
          tavern_helper: obj('酒馆助手脚本（scripts 列表；能调用的函数见 api/tavern-helper.md）', {}),
          cicatavern: obj('CicaTavern 自己的设置', {
            status_bar: obj('状态栏：显示哪些变量、怎么显示（spec 里没展开，用应用里的状态栏编辑器做好再导出最稳）', {}),
            cover: obj('开场页', {}),
            user_name: str('建议玩家用的名字', { max: 24 }),
            read_only: list('只读的变量：变量路径的列表（如「角色.林.身份」），模型写的改动不生效；每项最多 60 字，最多 200 项', str('变量路径')),
            plots: list('剧本', obj('一个剧本', {})),
            default_plot: str('默认的剧本'),
            game: obj('游戏规则（规则书）', {}),
            sim: obj('模拟经营（经营配置，写法见 tutorial/04a-模拟经营.md）', {}),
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
      closet: obj('换装间里的东西（4.0.0 起，parts 里有 sprites 时）：自己加的表情和动作，每套衣服自己的表情。更旧的应用跳过这一项，别的照装', {
        moods: obj('人物 id → 这个人自己加的表情和动作', {}, { values: list('按显示的顺序', mood, { max: MOODS_MAX }) }),
        own: obj('人物 id → { 编号: 图 }：穿平时衣服的图，记录和 expressions 里的一样', {}),
        dressed: obj('人物 id → { 衣柜里这套的 id: { 表情: 图 } }：这套衣服的表情图；表情写 smile 这类英文名，或者上面的编号', {}),
      }),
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
      files: obj('附带文件（4.1.0 起，parts 里有 files 时）：名字 → files/ 里的文件名，什么格式都行，每个最多 64 MB，合计 256 MB、200 个。卡的脚本用 CicaTavern.assetUrl({ file }) 取。更旧的应用跳过这一项，别的照装', {}),
      ...styleFields,
    }),
    notes: [
      '最方便的做法：在 CicaTavern 里把卡做好，用「导出角色卡 → 带上图片和设置」导出，再照这个清单改。',
      'files.json 列出包里每个文件；多一个、少一个或者指纹对不上，都装不上。',
      '带附带文件（files）的包暂时不能投到官方工坊，可以把文件包直接发给别人。写法见 tutorial/03a-三维和游戏画面.md。',
      '自己加的表情和动作：closet.moods.<人物id> 写 [{ id: "xabcdefghi", name: "坏笑", kind: "face", tags: "smirk" }]，图写在 closet.own.<人物id>.xabcdefghi，文件放在 sprites/。装到已有的卡上时，同一个人同名的算同一个，换成包里的图。衣柜里有、包里没有的那几套衣服会留着。',
      '口型图（4.0.0 起）：立绘记录里写 live: { mouth: "文件名", mouthBox: [左, 上, 右, 下] }，文件放在 sprites/。mouthBox 是在原图上的比例（0 到 1），宽不超过 0.2、高不超过 0.1。口型图横排三格、每格一样宽，从左到右是微张、张开、圆唇；每格的宽高比和框在原图上的实际像素一致，总宽能被 3 整除，整张不超过 3072×1024。框的上面三分之一不会变，嘴要画在下面。格式不对时嘴不动，也不报错。',
      '几种画风：sprites.<人物id> 写 { file, styles: { aurora: { file } } }，outfits、expressions 里的每张图也一样；cgs 里一组写 { name, pictures: [...], styles: { aurora: [...] } }。某种画风没有的图，玩家看到的是默认画风那张。立绘页每人一个画风开关，聊天页 ⋯ 里有「换画风…」。',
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
      sim: obj('模拟经营', { tune: obj('经营数值表：只写要改的几项，盖在原卡的数值上（项和范围见 sim-tune.md）', {}) }),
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
    file: `plugin.json（最大 ${MAX_FILE / MB} MiB）`,
    about: '在所有对话里运行的小程序：可以加按钮、右栏面板、自己的设置页、占满应用的整页和跨对话的悬浮页。装上后默认关着，玩家看过能做什么再打开。至少要有一段脚本或一个页面。',
    root: obj('plugin.json', {
      $schema: str('这份文件的 schema 地址（可以不写）。应用导出、投稿和工具包 pack 时都会重写在最前面，装的时候不看'),
      $comment: str('给编程助手的一句话：这是 CicaTavern 插件，改之前先读工具包的 AGENTS.md（可以不写，导出和 pack 时重写，装的时候不看）'),
      format: need(str(`写 ${PLUGIN_FORMAT}`, { const: PLUGIN_FORMAT })),
      version: int('格式版本，写 1', { const: 1 }),
      name: str('插件名', { max: PLUGIN_LIMITS.name }),
      about: str('一段说明', { max: PLUGIN_LIMITS.about }),
      release: obj('发布信息（可以不写）：导入新版时用来认出旧的那份，发布更新时预填。写错的一项会被忽略并提醒，旧版应用不看它', {
        id: str('条目名，和投稿时填的一样，不带作者短名。小写字母、数字和连字符', { pattern: RELEASE.id }),
        version: str('作品的版本，比如 0.41.0（上面的 version 是格式版本，不要改）', { pattern: RELEASE.version }),
        changes: str('这一版改了什么，发布更新时填进「这次改了什么」', { max: RELEASE.changes }),
      }),
      requires: obj('最低要哪一版应用（可以不写）。和 release.version（作品版本）、version（格式版本）是三回事', {
        app: str('CicaTavern 的版本，比如 3.2.0：比它旧的应用不装这个插件，从工坊装时也照它挡。3.2.0 以前的应用不认得这个字段，从文件装挡不住，只有工坊能挡', { pattern: '^\\d{1,9}\\.\\d{1,9}\\.\\d{1,9}(-[0-9A-Za-z.-]{1,20})?$' }),
      }),
      provides: list(`告诉别的插件、或能回应它们的事（可以不写，${/** @type {Ability} */ (abilityOf('plugins')).since} 起）：CicaTavern.plugins 的 emit 和 handle 只能用这里写了的 type`, obj('一种', {
        type: need(str('短名字，比如 contacts.list', { pattern: PROVIDES.type })),
        about: str('给玩家看的一句话，比如「联系人」', { max: PROVIDES.about }),
      }), { max: PROVIDES.most }),
      scripts: list('脚本（酒馆助手脚本的格式：name、content）', obj('一段脚本', { name: str('名字'), content: str('代码') }), { max: PLUGIN_LIMITS.scripts }),
      pages: obj('页面', {
        panel: obj('右栏的面板', { title: str('标题', { max: PLUGIN_LIMITS.title }), html: need(str('整页的 HTML（脚本写在里面）', { max: PLUGIN_LIMITS.page })) }),
        page: obj(`整页，打开时占满应用（${/** @type {Ability} */ (abilityOf('page')).since} 起）`, { title: str('标题', { max: PLUGIN_LIMITS.title }), html: need(str('整页的 HTML（脚本写在里面）', { max: PLUGIN_LIMITS.page })) }),
        simBoard: obj(`模拟经营的盘面，代替应用自带的那块（${/** @type {Ability} */ (abilityOf('simBoard')).since} 起）`, { title: str('标题', { max: PLUGIN_LIMITS.title }), html: need(str('整页的 HTML（脚本写在里面）', { max: PLUGIN_LIMITS.page })) }),
        overlay: obj(`悬浮页（跨对话保留，${/** @type {Ability} */ (abilityOf('overlay')).since} 起）`, { title: str('标题', { max: PLUGIN_LIMITS.title }), html: need(str('整页的 HTML（脚本写在里面）', { max: PLUGIN_LIMITS.page })) }),
        settings: obj('设置页', { title: str('标题', { max: PLUGIN_LIMITS.title }), html: need(str('整页的 HTML', { max: PLUGIN_LIMITS.page })) }),
      }),
    }),
    notes: ['用到某个能力从哪版起才有（api/tavern-helper.md「需要声明的能力」的「从哪版起」），就把 requires.app 写到那一版：check 发现用了新能力却没写（或写低了）会提醒。工坊取条目写的、插件文件写的、能力要的三者里最高的一个。', 'release 只用来认旧版和预填，不当作身份：替换前照样会问，投稿照样用作者钥匙签名。发布过的插件，在应用里「导出」会自动带上 id 和版本。', `页面各 ${PLUGIN_LIMITS.page}、独立脚本正文合计 ${PLUGIN_LIMITS.scriptChars}，按 UTF-16 单位计；脚本最多 ${PLUGIN_LIMITS.scripts} 段。超限整件拒绝。页面超过 500000 或脚本超过 10 段需支持 pluginCapacityV2 的应用。`, '带悬浮页的插件还需要 pluginOverlayV1。用到 memory.lineage、memory.turns 或 memoryLineage 的插件需要声明 requires.app 至少 3.2.2，工坊还要求 pluginMemoryV1。插件能调用的 CicaTavern.plugin、panel、settingsPage、overlay、navigation、ui、library 见 api/cicatavern.md；每种能力（发消息、联网……）都会写在插件的说明里给玩家看。',
      '分批存储（CicaTavern.plugin.storage，按对话存大量数据）的用法、上限和失败时的 error.code（conflict、quota、unavailable、chat-gone、chat-changed、damaged、invalid、failed）见 api/cicatavern.md。分批数据只在本机：有意不随多端同步走；降级到没有这个接口的旧版时，这部分数据不会被读取，也不会被删除。'],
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
      light: need(obj('浅色', Object.fromEntries(PALETTE_KEYS.map(key => [key, need(str(`${COLOR_OF[key]}，写成 #rrggbb`, { pattern: COLOR }))])))),
      dark: need(obj('深色', Object.fromEntries(PALETTE_KEYS.map(key => [key, need(str(`${COLOR_OF[key]}，写成 #rrggbb`, { pattern: COLOR }))])))),
      backdrop: str(`背景图，data URL（最大 ${PALETTE_PICTURE_MAX / MB} MB）`, { pattern: DATA_URL }),
      backdropOpacity: { type: 'number', about: '背景图的不透明度，0 到 1', min: 0, max: 1 },
    }),
    notes: [`${PALETTE_KEYS.join('、')}：bg 是底色，ink 是正文，muted、faint 是次要的字，accent 是强调色，accent-ink 是强调色上的字。`],
  },
  theme: {
    title: '主题',
    since: THEME_SINCE,
    file: 'theme.json',
    about: '一整套样子，分「界面」（ui）和「视觉小说」（vn）两部分，可以只做一部分。只有数值、颜色和图片，没有 CSS，也没有代码。',
    root: obj('theme.json', {
      format: need(str(`写 ${THEME_FORMAT}`, { const: THEME_FORMAT })),
      version: need(int('格式版本，写 1', { const: 1 })),
      name: str('主题名', { max: THEME_LIMITS.name }),
      ui: obj('界面（不做就不写）', {
        light: need(colors('浅色')),
        dark: need(colors('深色')),
        float: bool('两侧的栏做成浮起来的卡片，离窗口边一点距离'),
        ...themeNumbers(UI_NUMBERS, { solid: '面板的不透明度，百分比。太透、字看不清时应用会自动加厚', blur: '面板背后的模糊，像素', round: '圆角，原来大小的百分之几；0 是直角', line: '边线粗细，像素', shadow: '阴影深浅，原来的百分之几', gloss: '面板上沿的高光，百分比' }),
        font: str('界面的字体，不写就是应用原来的', { enum: THEME_FONTS }),
        story: str('正文的字体；玩家在自己设备上选过字体的，以玩家选的为准', { enum: THEME_FONTS }),
        wall: obj('背景图，浅色、深色各一张，可以只放一张或不放', { light: str('图片名：pictures 里的一个'), dark: str('图片名：pictures 里的一个'), opacity: int('背景图的不透明度，百分比', { min: 5, max: 100 }) }),
      }),
      vn: obj('视觉小说（不做就不写）', {
        base: need(str('底子：排法、字体和战斗界面照它来', { enum: LOOKS })),
        palette: str(`底子自己的配色：${Object.entries(PALETTES).filter(([, list]) => list.length).map(([look, list]) => `${look} 有 ${list.join('、')}`).join('；')}`),
        nameAt: str('底子是 glass 时，角色名放在哪：side 左边一栏，out 框外，不写是框内上方', { enum: NAME_PLACES }),
        bar: bool('对话框贴着底边，从左铺到右'),
        quote: str('对白的颜色，写成 #rrggbb；不写用对话框的强调色', { pattern: COLOR }),
        font: str('对话框正文的字体', { enum: THEME_FONTS }),
        motion: str('选项出现的动效：none 没有，soft 柔和，spring 回弹；不写照底子', { enum: THEME_MOTIONS }),
        box: themePart('对话框'),
        name: themePart('名牌'),
        choice: themePart('行动选项'),
        hud: themePart('数值卡、时间和右上角的按钮'),
      }),
      pictures: obj(`图片：名字自己起，值是 data URL。背景图每张最大 ${THEME_LIMITS.wall / MB} MB，边框图每张最大 ${THEME_LIMITS.frame / MB} MB，加起来最大 ${THEME_LIMITS.total / MB} MB`, {}, { values: str('data URL', { pattern: DATA_URL }) }),
    }),
    notes: ['ui 和 vn 至少要有一个。视觉小说不分浅色深色。', '边框图（frame）按九宫格切：四角不变形，四边拉伸或重复，中间不画，垫的是这一块自己的底色，所以字总在检查过的颜色上。', '图片按全年龄的标准审核。'],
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
      uses: obj('条目的用途（可以不写，CicaTavern 3.2.0 起认，SillyTavern 不看）：标了的条目不进每一轮的提示，只在压缩时用', {
        compact: list('写剧情存档时照着做的条目编号（identifier），最多 10 个', str('编号'), { max: 10 }),
        memory: list('写记忆条目时照着做的条目编号，最多 10 个', str('编号'), { max: 10 }),
        replace: obj('true：用这些条目代替应用讲「写什么」的那段说明（输出格式照旧）；不写是追加在后面', { compact: bool('压缩要求是替换'), memory: bool('记忆要求是替换') }),
      }),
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
  extension: {
    title: '扩展',
    since: EXTENSION_SINCE,
    file: `.cicaext（一个 zip，最大 ${MAX_FILE / MB} MB，解开后最大 100 MB、5000 个文件），最外面是 manifest.json`,
    about: '直接在应用页面里运行的代码。没有隔离，所以工坊里的每一版都有人读完代码才上架。怎么写、收什么、不收什么见 tutorial/12-扩展.md。只发文件给别人用时，access、hosts、source 可以不写；投稿必须写 access。应用 4.0.0 能装这种文件，工坊里的扩展要 4.0.1 起。',
    root: obj('manifest.json', {
      format: need(str(`写 ${EXTENSION_FORMAT}`, { const: EXTENSION_FORMAT })),
      version: need(int('格式版本，写 1', { const: 1 })),
      id: need(str('更新、存的设置都靠它认，定了别改。工坊里一个 id 只属于一个条目', { pattern: '^[a-z0-9][a-z0-9-]{1,63}$' })),
      name: need(str('名字', { max: 60 })),
      about: str('安装窗口里的说明：做什么、会改哪里', { max: 2000 }),
      release: str('你的版本号，写成 1.0.0 这样；投稿时和条目的版本要一样', { max: 30 }),
      main: str('入口，标准的 ES 模块，不写是 index.js'),
      style: str('一张样式表，启用时加上，停用时拿掉'),
      app: obj('应用的版本', { min: str('最低要哪一版'), tested: str('在哪一版上测过') }),
      access: obj('用到什么，各写一句为什么。玩家装之前看得到，审核时对着代码核实', Object.fromEntries(ACCESS.map(code => [code, str(accessWords({ t: createTag(null) })[code], { max: ACCESS_REASON })]))),
      hosts: list('连接哪些地址，写成 example.com 这样，*.example.com 表示它下面的所有名字。写了 access.net 就要写它', str('地址'), { max: ACCESS_HOSTS }),
      source: str('源代码在哪，https 开头', { max: 300 }),
    }),
    notes: [
      '`access` 只列出会用到什么，应用不靠它限制扩展：页面上写的是「审核时确认它会用到这些」。',
      '更新时 `access` 或 `hosts` 多了东西，玩家要先看过才更新。',
    ],
    codes: Object.keys(EXTENSION_CODES),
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
      credits: list('贡献者：帮过忙的人，详情页上写「贡献者：名字（做了什么）」；不会出现在他们自己的作者主页上', obj('一位贡献者', {
        name: need(str('名字', { max: ITEM_LIMITS.creditName })),
        role: str('做了什么，比如「牌堆扩充」', { max: ITEM_LIMITS.creditRole }),
        handle: str('他在工坊的作者短名（填了，名字能点到他的作者主页，他也能给这个作品提交更新，由作者确认后发布）', { pattern: '^[a-z0-9][a-z0-9-]*$', max: 32 }),
      }), { max: ITEM_LIMITS.credits }),
      scriptsWhy: obj(`代码用到的能力各写一句为什么：${reasonedAbout()}`, {}, { values: str('理由', { max: ITEM_LIMITS.scriptsWhy }) }),
      accessNote: str('扩展才有：给审核的人的说明，比如检查工具标出来的地方为什么要那样写。只有审核时看得到', { max: ITEM_LIMITS.accessNote }),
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

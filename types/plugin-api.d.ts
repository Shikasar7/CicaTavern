// The CicaTavern object as the authors of plugins and cards see it (plans/93): written by hand, each member held against
// web/compat.js and the page's or the server's handler behind it. The kit's creator-kit/api/cicatavern.d.ts is made
// from it (scripts/creator-kit-types.mjs): a `// @api <name>` line stands where that puts the text of the member's @api
// line in web/compat.js; a member without one keeps the comment it has here (transport, background and overlay are not
// in a page's object; creator-kit/api/cicatavern.md has them under headings of their own).
// Never narrower than the code: what works must not be marked wrong. test/plugin-types.test.mjs holds the two together.
declare namespace Cica {
  interface Api {
    // @api help
    help(): Promise<HelpInfo>
    // @api has
    has(name: string): boolean
    // @api apiVersion
    apiVersion: number
    // @api compat
    compat: Compat
    // @api openSlab
    openSlab(): Promise<boolean>
    // @api spar
    spar(name: string, options?: SparOptions | null): Promise<SparResult>
    // @api assetUrl
    assetUrl(ask?: string | AssetAsk | null): string
    // @api assetIndex
    assetIndex(): AssetIndex
    // @api frameUi
    frameUi: boolean
    // @api sheet
    sheet(): Sheet | null
    // @api onSheet
    onSheet(fn: (sheet: Sheet | null) => void): Stop
    // @api sim
    sim(): Sim | null
    // @api simAct
    simAct(op: SimOp): Promise<boolean>
    // @api onSim
    onSim(fn: (sim: Sim | null) => void): Stop
    // @api switchHero
    switchHero(name: string): Promise<boolean>
    ui: Ui
    commands: Commands
    panel: Panel
    settingsPage: SettingsPage
    scriptWindow: ScriptWindow
    page: Page
    vn: Vn
    voice: Voice
    sendPipeline: SendPipeline
    model: Model
    chat: Chat
    memory: Memory
    context: Context
    compaction: Compaction
    events: Events
    plugin: Plugin
    plugins: Plugins
    changes: Changes
    presets: Presets
    personas: Personas
    characters: Characters
    books: Books
    navigation: Navigation
    library: Library
    /** 请求钩子（3.2.0 起，要声明 `transport`）。只在插件的脚本里有：那段脚本在服务器上插件自己的沙盒里跑，页面上没有这个成员 */
    transport: Transport
    /** 后台任务（4.0.1 起，要声明 `background`）。只在插件的脚本里有，页面上没有这个成员 */
    background: Background
    /** 悬浮页自己的开关和偏好（3.2.1 起，要声明 `overlay`）。只在插件的 pages.overlay 里有 */
    overlay: Overlay
  }

  /** 各个 on…() 返回的函数：调用一次就不再听 */
  type Stop = () => void

  /** 接口拒绝时的错误：按 code 判断，message 是给玩家看的话，会随界面语言变 */
  interface ApiError extends Error {
    code: string
  }

  interface Ui {
    // @api ui.theme
    theme(): Promise<Theme>
    // @api ui.onThemeChange
    onThemeChange(fn: (theme: Theme) => void): Stop
    menu: UiMenu
    message: UiMessage
    input: UiInput
    // @api ui.dialog
    dialog(options: DialogOptions): Promise<DialogAnswer>
    // @api ui.toast
    toast(text: string | number): void
    // @api ui.scrollTo
    scrollTo(messageId: number | string): Promise<boolean>
    // @api ui.open
    open(name: AppWindow): Promise<true>
  }

  interface UiMenu {
    // @api ui.menu.add
    add<Where extends MenuPlace>(item: MenuItem<Where>, onClick: (pressed: MenuPress<Where>) => void): Stop
  }

  interface UiMessage {
    // @api ui.message.set
    set(messageId: number | string, note?: MessageNote | null): Promise<boolean>
  }

  interface UiInput {
    // @api ui.input.get
    get(): string
    // @api ui.input.set
    set(text: string | number, options?: InputSetOptions | null): Promise<string>
  }

  interface Commands {
    // @api commands.register
    register(command: CommandSpec): Promise<Stop>
    // @api commands.list
    list(): Promise<CommandInfo[]>
  }

  interface Panel {
    // @api panel.open
    open(): Promise<PanelDone>
    // @api panel.close
    close(): Promise<PanelDone>
    // @api panel.setTitle
    setTitle(text: string | number): Promise<PanelDone>
  }

  interface SettingsPage {
    // @api settingsPage.setDirty
    setDirty(dirty: boolean): Promise<boolean>
    // @api settingsPage.open
    open(): Promise<void | false>
  }

  interface ScriptWindow {
    // @api scriptWindow.open
    open(options?: ScriptWindowOptions | null): Promise<ScriptWindowResult>
    // @api scriptWindow.close
    close(): Promise<ScriptWindowResult>
    // @api scriptWindow.mode
    mode(): ScriptWindowMode
    // @api scriptWindow.onChange
    onChange(fn: (change: ScriptWindowChange) => void): Stop
  }

  interface Page {
    // @api page.open
    open(): Promise<PageOpenResult>
    // @api page.close
    close(): Promise<{ ok: boolean }>
    // @api page.onChange
    onChange(fn: (change: PageChange) => void): Stop
  }

  interface Vn {
    // @api vn.state
    state(): Promise<VnState>
    // @api vn.onChange
    onChange(fn: (notice: VnNotice) => void): Stop
  }

  interface Voice {
    // @api voice.speak
    speak(text: string | number, options?: SpeakOptions | null): Promise<boolean>
    // @api voice.stop
    stop(): Promise<void>
    // @api voice.onSpeak
    onSpeak(fn: (notice: SpeakNotice) => void): Stop
  }

  // ─── help、compat ───

  interface HelpInfo {
    app: string
    /** 应用版本，如 '4.0.1' */
    version: string
    apiVersion: number
    /** CicaTavern 对象的每个接口；没读到说明时是空的 */
    apis: HelpApi[]
    abilities: HelpAbility[]
    /** 创作者工具包的地址 */
    docs: { github: string; /** 国内镜像 */ mirror: string }
  }

  interface HelpApi {
    /** 不带 CicaTavern.，如 'ui.toast' */
    name: string
    /** 写法 */
    signature: string
    /** 谁能用 */
    who: '卡' | '插件' | '都可以' | (string & {})
    /** 做什么 */
    about: string
    /** 从哪版应用起有 */
    since?: string
    /** 要声明的能力，有其中一项就行；没有这一项就是不用声明 */
    needs?: string[]
    /** 要不要玩家刚点过，中文说明；没有这一项就是不用 */
    click?: string
    /** 失败时会怎样，中文说明 */
    errors?: string
    /** 弃用的接口才有：从哪版起、改用什么 */
    deprecated?: { since: string; use: string }
  }

  interface HelpAbility {
    /** 代号，写在插件的 uses 里 */
    code: string
    /** 给玩家看的说法，跟界面语言 */
    words: string
    /** 第一次用时要不要问玩家 */
    asked: boolean
    /** 投稿时要不要写理由 */
    reason: boolean
    pluginOnly: boolean
    cardOnly: boolean
    /** cardOnly 的能力，预设里的脚本也能用 */
    inPresets?: boolean
    /** 页面上的代码能用 */
    page: boolean
    /** 服务器沙盒里的代码能用 */
    server: boolean
    /** 从哪版应用起有 */
    since: string
  }

  interface Compat {
    app: string
    /** 兼容哪种酒馆助手，一句英文 */
    target: string
    /** 这里有的酒馆助手函数名 */
    functions: string[]
  }

  // ─── 切磋 ───

  interface SparOptions {
    /** true 是试招：马上打，不记结果 */
    practice?: boolean
    /** 对手的强弱，默认 'elite'；只对试招有用，剧情里的切磋总是 'elite' */
    tier?: 'normal' | 'elite' | 'boss'
  }

  interface SparResult {
    ok: boolean
    /** 没成时才有：给玩家看的原因 */
    error?: string
  }

  // ─── 卡的图 ───

  /** 卡的一张图。写了好几种时只认一种，先后是 asset、file、avatar、sprite、scene、cg、image、foe、skill、name */
  interface AssetAsk {
    /** true 是卡的头像 */
    avatar?: boolean
    /** 名册里一个人的名字、别名或编号；写 '玩家' 或 '{{user}}' 是玩家 */
    sprite?: string | null
    /** 和 sprite 一起用：应用的表情（smile 或 微笑 都行），或自己加的表情、动作的名字；没有这张就给立绘 */
    expression?: string | null
    /** 和 sprite 一起用：一套衣服的名字或编号；没有这套就给平时的 */
    outfit?: string | null
    /** 一个地点 */
    scene?: string | null
    /** 一组 CG 的名字 */
    cg?: string | null
    /** 这组 CG 的第几张，从 0 数，默认 0 */
    index?: number | string
    /** 一张界面图的名字，要完全一样 */
    image?: string | null
    /** 游戏规则里一个敌人、魔宠或形态的名字 */
    foe?: string | null
    /** 游戏规则里一个技能的名字（技能特写） */
    skill?: string | null
    /** 一个附带文件的名字，要完全一样：assetIndex().files 里的 name（4.1.0 起） */
    file?: string | null
    /** 素材包里一个文件的名字，要下载到本机了才有：assetIndex().cached 里的 name */
    asset?: string | null
    /** 和 sprite 一样，两个都写时用 sprite */
    character?: string | null
    /** 不知道是人还是地方时用：先找人物的立绘，再找场景，和只给一个字符串一样 */
    name?: string | null
  }

  /** 卡的全部图和附带文件；图的地址都能直接放进 img 的 src，文件用 fetch 读 */
  interface AssetIndex {
    /** 没有头像是空字符串 */
    avatar: string
    /** 这条消息上整体用的画风的 id；卡没有几种画风时是空字符串 */
    style: string
    /** 卡的画风，第一种是卡本来的；没有几种画风时是空的 */
    styles: AssetStyle[]
    characters: AssetCharacter[]
    scenes: AssetScene[]
    cgs: AssetCg[]
    /** 界面图 */
    images: AssetPicture[]
    /** 文件包里的附带文件；没有时没有这一项（4.1.0 起） */
    files?: (AssetFile & { size: number })[]
    /** 卡的素材包里下载到本机的文件；没有时没有这一项 */
    cached?: AssetFile[]
    /** 游戏规则里的敌人、魔宠和形态的图 */
    foes: AssetPicture[]
    /** 技能特写 */
    skills: AssetPicture[]
  }

  interface AssetStyle {
    id: string
    name: string
    note: string
    /** 例图的地址 */
    samples: string[]
  }

  interface AssetCharacter {
    id: string
    name: string
    /** 别名 */
    aliases: string[]
    /** 是不是玩家 */
    player: boolean
    /** 这个人用的画风的 id；卡有几种画风时才有 */
    style?: string
    /** 立绘的地址，没有是空字符串 */
    sprite: string
    /** 表情 → 地址，如 smile、happy、shy；只有画过的 */
    expressions: Record<string, string>
    outfits: AssetOutfit[]
    /** 自己加的表情和动作，有才有（4.0.0 起） */
    moods?: AssetMood[]
  }

  interface AssetOutfit {
    id: string
    name: string
    url: string
    /** 穿这套衣服的表情 → 地址，画过才有（4.0.0 起） */
    expressions?: Record<string, string>
    /** 穿这套衣服的、自己加的表情和动作，画过才有（4.0.0 起） */
    moods?: AssetMood[]
  }

  interface AssetMood {
    id: string
    name: string
    /** 'face' 是表情，'pose' 是动作 */
    kind: 'face' | 'pose' | (string & {})
    url: string
  }

  interface AssetScene {
    id: string
    name: string
    /** 别名 */
    aliases: string[]
    url: string
  }

  interface AssetCg {
    id: string
    name: string
    /** 别名 */
    aliases: string[]
    note: string
    /** 每张的地址 */
    pictures: string[]
  }

  interface AssetPicture {
    name: string
    url: string
  }

  interface AssetFile {
    name: string
    /** 文件类型，如 'image/webp'、'audio/mpeg'、'video/mp4' */
    type: string
    url: string
  }

  // ─── 角色表 ───

  type AttributeId = 'body' | 'grace' | 'mind' | 'charm'

  /** 玩家和队里每个人都有的 */
  interface SheetPerson {
    /** 从 1 起 */
    level: number
    life: number
    maxLife: number
    energy: number
    maxEnergy: number
    attributes: SheetAttribute[]
    /** 还没分的属性点 */
    points: number
    skills: SheetSkill[]
    /** 位置 → 装备名；空着的位置没有这一项 */
    gear: { weapon?: string; armour?: string; charm?: string; charm2?: string; [slot: string]: string | undefined }
    /** 天赋的名字 */
    perks: string[]
    /** 现在的形态，没有是空字符串 */
    form: string
    /** 战力 */
    power: number
  }

  interface SheetAttribute {
    id: AttributeId
    /** 卡自己的叫法，没有就是 体魄、灵巧、心智、魅力 */
    name: string
    value: number
    /** 检定时加几点，可以是负数 */
    modifier: number
  }

  interface SheetSkill {
    name: string
    /** 技能的种类，如 'strike'、'heal' */
    kind: string
    /** 熟练到第几层，从 1 起；卡开了成长才有 */
    stage?: number
  }

  interface Sheet extends SheetPerson {
    /** 这份数据的版本，现在是 1 */
    v: number
    /** 境界、称号之类，没有是空字符串 */
    rank: string
    experience: number
    /** 升下一级要多少经验；等级由卡的变量管时是 null */
    nextLevel: number | null
    /** 气力在这张卡里叫什么 */
    energyName: string
    /** 理智，卡开了才有 */
    sanity?: number
    maxSanity?: number
    /** 卡绑定了钱的变量才有，没绑是空的 */
    money: SheetMoney[]
    /** 处境，如中毒、受伤 */
    conditions: SheetCondition[]
    /** 印记 */
    brands: SheetBrand[]
    /** 印记到几层、屈服几次算坏结局 */
    brandsDoom: { layers: number; falls: number }
    /** 背包 */
    things: SheetThing[]
    quests: SheetQuest[]
    party: SheetMember[]
    /** 群像卡：现在扮演谁；不是群像没有这一项 */
    hero?: string
    /** 群像卡：其余的主角 */
    heroes?: SheetHero[]
    /** 切磋：xpToday 是今天头一次的经验还在不在，不知道今天是哪天时是 false */
    spar: { xpToday: boolean }
    /** 这张卡对这些东西的叫法 */
    words: { skill: string; party: string; perk: string; weapon: string; armour: string; trinket: string }
  }

  interface SheetMoney {
    id: 'money' | 'money2'
    /** 卡自己的叫法 */
    name: string
    value: number
  }

  interface SheetCondition {
    name: string
    /** 还剩几天；days 和 turns 哪个先到 0 就好了 */
    days?: number
    /** 还剩几轮 */
    turns?: number
    /** 几层，有层数的才有 */
    stacks?: number
    /** 谁留下的 */
    by?: string
  }

  interface SheetBrand {
    name: string
    layers: number
    /** 屈服过几次 */
    falls: number
    /** 已经到了坏结局 */
    doom: boolean
  }

  interface SheetThing {
    name: string
    count: number
    /** 用了有什么效果，卡写了才有；gear 是装备 */
    type?: 'heal' | 'energy' | 'calm' | 'damage' | 'cure' | 'boost' | 'tame' | 'none' | 'gear' | (string & {})
  }

  interface SheetQuest {
    title: string
    /** new 进行中，done 完成，failed 失败 */
    status: 'new' | 'done' | 'failed' | (string & {})
  }

  interface SheetMember extends SheetPerson {
    name: string
    /** 上场的；false 是在队里歇着 */
    fielded: boolean
    /** 受了伤，不能上场 */
    hurt: boolean
    /** 群像卡：也是一位主角 */
    hero?: true
  }

  interface SheetHero extends SheetPerson {
    name: string
    /** 在不在队里 */
    together: boolean
    rank: string
  }

  // ─── 模拟经营 ───

  /** 盘面的只读拷贝；钱都按卡显示的数给 */
  interface Sim {
    /** 这份数据的版本，现在是 1 */
    v: number
    /** 哪种店：estate、farm、pawn、bistro 等 */
    archetype: string
    /** 卡对盘面上各种东西的叫法，如 money、ap；卡没写的可能没有 */
    words: Record<string, string>
    /** 第几天，从 1 起 */
    day: number
    season: 'spring' | 'summer' | 'autumn' | 'winter'
    weather: SimWeather | null
    /** 今天和明天来的是哪类客人；按客人卖的卡才有 */
    market?: { today: string; tomorrow: string }
    /** 今天估计来几位、留不住几位；按客人卖的卡才有 */
    patrons?: { expected: number; missed: number }
    /** 地契，own 是买下了没有；有地契的卡才有 */
    deeds?: { id: string; name: string; own: boolean }[]
    funds: number
    /** 口碑 */
    fame: number
    fameLevel: number
    /** 还剩几点行动点 */
    ap: number
    maxAp: number
    /** 今天大约能进多少 */
    estimatedRevenue: number
    /** 一局多少天，没有结局的卡是 0 */
    length: number
    /** 到了的结局，还没到是 null */
    ending: SimEnding | null
    /** 欠的债；卡没有欠债时没有这一项 */
    debt?: { name: string; /** 还欠多少 */ left: number; /** 第几天到期 */ due: number }
    /** 每天的工钱 */
    wages: number
    /** 等玩家拿主意的事件，没有是 null */
    pending: SimPending | null
    /** 今天上门的客人 */
    guests: SimGuest[]
    /** 各方对店里的态度 */
    factions: SimFaction[]
    /** 现在能向谁表白：{ op: 'confess', eventId: id } */
    hearts: { id: string; who: string }[]
    /** 上一件事的结果，还没有是 null */
    lastEvent: SimEventResult | null
    /** 现在会做的货，4.0.0 起 */
    catalog: SimItem[]
    slots: SimSlot[]
    /** 库房 */
    stock: SimStock[]
    /** 店里每个做事的人，卡自己的搭档也在内 */
    staff: SimWorker[]
    /** 手里的招贤帖 */
    tokens: number
    /** 床位：用了几张、一共几张 */
    beds: { used: number; all: number }
    /** 暗账；卡没有、或还没开时是 null */
    shadow: SimShadow | null
    /** 卡自己的搭档 */
    cast: SimPartner[]
  }

  interface SimWeather {
    id?: string
    name: string
    note?: string
    /** 今天卖得好的一类货，空是都一样 */
    tag?: string
    /** 收益乘几 */
    mult?: number
    /** 作物今天长得快 */
    rainBoost?: boolean
    [more: string]: any
  }

  interface SimEnding {
    id: string
    name: string
    kind: 'venue' | 'hidden' | 'bad' | 'bond' | (string & {})
    /** 第几天到的 */
    day: number
    /** 和谁在一起，没有是空字符串 */
    with: string
    /** 玩家选了接着开店 */
    goesOn: boolean
  }

  interface SimPending {
    id: string
    title: string
    text: string
    /** 是谁的事，没有是空字符串 */
    who: string
    /** 已经选了，等这一轮结算 */
    chosen: boolean
    /** 选第几个：{ op: 'choose', eventId: id, option: 从 0 数 } */
    options: SimOption[]
  }

  interface SimOption {
    label: string
    /** safe 稳妥，risky 有风险，gamble 赌一把 */
    risk: 'safe' | 'risky' | 'gamble' | (string & {})
    /** 要掷骰时才有：看哪项本事 */
    stat?: string
    /** 要掷骰时才有：谁来掷，'staff' 时要在操作里写 who */
    by?: 'player' | 'staff' | (string & {})
  }

  interface SimGuest {
    name: string
    /** 哪一方的，没有是空字符串 */
    faction: string
    bond: number
    /** 今天上过菜了 */
    served: boolean
    /** 今天聊过了 */
    chatted: boolean
  }

  interface SimFaction {
    id: string
    name: string
    /** 声望，可以是负数 */
    rep: number
    /** 这个声望叫什么 */
    tier: string
  }

  interface SimEventResult {
    title: string
    /** 选的那一项；没理会的是空字符串 */
    label: string
    /** crit 大成功，success 成了，close 险胜，fail 没成，ignored 没理会 */
    tier: 'crit' | 'success' | 'close' | 'fail' | 'ignored' | (string & {})
    ok: boolean
    /** 没理会，自己过去了 */
    ignored: boolean
    /** 第几天的事 */
    day: number
  }

  interface SimItem {
    itemId: string
    name: string
    /** crop 是种出来的，product 是做出来的 */
    kind: 'crop' | 'product'
    /** 本钱 */
    cost: number
    /** 售价 */
    price: number
    /** 要几天 */
    days: number
    /** 用哪样货做的：卡里写的，可能是它的 itemId，也可能是名字；没有是空字符串 */
    from: string
  }

  interface SimSlot {
    id: string
    name: string
    kind: 'grow' | 'craft' | 'service' | 'guard' | 'intel' | 'train' | 'store' | 'forge' | 'pen' | (string & {})
    unlocked: boolean
    /** 从 1 起 */
    level: number
    /** idle 空着，working 在做，ready 可以收了 */
    status: 'idle' | 'working' | 'ready'
    /** 在做什么，空着是空字符串 */
    itemName: string
    /** 还要几天 */
    daysLeft: number
    /** 谁在守，没人是空字符串；守着好几个人时只有领头的，全部的人看 staff 里 post 是这里的 */
    staff: string
    /** 这里能做的货的 itemId；开了的、能种能做的位置才有，4.0.0 起 */
    makes?: string[]
    /** 做这些货用哪个操作，和 makes 一起有 */
    makeBy?: 'plant' | 'craft' | 'order'
    /** 按批生产时订下的货的 itemId，没有是空字符串；和 makes 一起有 */
    order?: string
    /** 菜单上的货的 itemId；有菜单的位置才有 */
    menu?: string[]
  }

  interface SimStock {
    itemId: string
    name: string
    /** 几星，1 到 4 */
    star: number
    count: number
    price: number
    tags: string[]
  }

  interface SimWorker {
    name: string
    /** 做什么的，没写是空字符串 */
    role: string
    /** 哪一方的，没有是空字符串 */
    faction: string
    /** 几星 */
    star: number
    /** 突破到几段，从 0 起 */
    rank: number
    level: number
    /** 四项本事：手艺、待客、武艺、心思 */
    stats: { craft: number; host: number; arms: number; wits: number }
    /** 精力 */
    energy: number
    /** 还要歇几天，0 是没在歇 */
    rest: number
    /** 不在店里的原因：out 跟着出门，hurt 受伤，run 跑货，held 被扣下；在店里是空字符串 */
    away: '' | 'out' | 'hurt' | 'run' | 'held' | (string & {})
    /** 守着的位置的 id，没有是空字符串 */
    post: string
  }

  interface SimShadow {
    /** 风声，0 到 100 */
    heat: number
    /** 在路上的货：谁、什么货、第几天回来 */
    runs: { who: string; name: string; day: number }[]
    /** 被扣下的人 */
    held: string[]
  }

  interface SimPartner {
    name: string
    /** 擅长哪类货 */
    specialty: string
    /** 好感，0 到 100 */
    bond: number
    /** 好感到第几档，1 到 5 */
    tier: number
    /** 精力 */
    energy: number
  }

  /** 盘面上的一件事。不同的 op 要写的字段不同，多写的不管，少写或做不了时 simAct 返回 false */
  interface SimOp {
    /** open_day、continue、draw、buy_token、dismiss、job、rescue、confess 要玩家刚点过 */
    op:
      | 'plant' | 'craft' | 'harvest' | 'harvest_all' | 'order' | 'tend' | 'stock_service' | 'menu' | 'menu_same' | 'sell_stock' | 'alms' | 'keep_over'
      | 'assign' | 'fill_posts' | 'unlock_slot' | 'upgrade_slot' | 'path' | 'signature' | 'amends' | 'redeem' | 'buy_recipe'
      | 'serve' | 'treat' | 'chat' | 'appraise' | 'haggle' | 'fulfill_order' | 'gift' | 'talk_cast' | 'agree' | 'postpone' | 'meet'
      | 'buy_relic' | 'equip_relic' | 'unequip_relic' | 'wear' | 'buy_gear' | 'sell_gear' | 'to_bag' | 'from_bag' | 'forge' | 'temper'
      | 'choose' | 'confess' | 'hunt' | 'bout' | 'probe' | 'trade' | 'note' | 'unnote' | 'pledge' | 'lay'
      | 'buy_token' | 'draw' | 'train' | 'study' | 'learn' | 'raise' | 'ascend' | 'link' | 'art' | 'look' | 'dismiss' | 'house' | 'recall'
      | 'run' | 'scout' | 'job' | 'rescue' | 'ransom' | 'plead' | 'hush' | 'lodge' | 'unlodge' | 'unplan'
      | 'feed' | 'pet' | 'evolve' | 'post_beast' | 'trek' | 'tame'
      | 'repay' | 'continue' | 'open_day'
      | (string & {})
    /** 哪个位置：sim().slots 的 id */
    slotId?: string
    /** 哪样货：sim().catalog 或 stock 的 itemId */
    itemId?: string
    /** 哪一级的货，1 到 4 星 */
    star?: number | string
    /** 谁：名字；assign 写空字符串是把那里的人都撤下来，只撤一个就写名字再加 off: true */
    who?: string
    /** 几个、几次 */
    count?: number | string
    /** 哪件事：sim().pending 或 hearts 的 id */
    eventId?: string
    /** 第几个选项，从 0 数 */
    option?: number | string
    /** 哪一天，agree、postpone、note 用 */
    day?: number | string
    /** 记的事，note 用，最多 40 字 */
    text?: string
    /** 其余 op 自己的字段 */
    [field: string]: any
  }

  // ─── 应用的界面 ───

  interface Theme {
    dark: boolean
    /** 界面语言，如 'zh-CN' */
    lang: string
    /** 颜色，名字带 --，如 colors['--accent']；在 CSS 里是 --cica-accent */
    colors: Record<string, string>
    /** CSS 的 font-family */
    fonts: { ui: string; /** 正文的字体 */ story: string }
    /** 圆角，如 '10px' */
    radius: { /** 按钮、输入框 */ control: string; card: string }
  }

  type MenuPlace = 'message' | 'chat'

  interface MenuItem<Where extends MenuPlace = MenuPlace> {
    /** 自己起的名字，同一处同一个 id 再加就换掉旧的 */
    id: string | number
    /** 最多 24 字 */
    label: string | number
    /** message 是每条消息的「⋯」，chat 是输入框旁的插件按钮 */
    where: Where
    /** 下面一行小字，最多 60 字 */
    hint?: string | number | null
    /** 只在哪一方的消息上出现，不写两方都有；where 是 message 时才有用 */
    role?: 'user' | 'assistant' | '' | null
  }

  /** 点了菜单项时给的：message 的带是哪条消息，chat 的是空对象 */
  type MenuPress<Where extends MenuPlace = MenuPlace> = Where extends 'message' ? MessageMenuPress : {}

  interface MessageMenuPress {
    /** 楼层，从 0 起 */
    messageId: number
    /** 这一版回复的编号 */
    nodeId: string
    role: 'user' | 'assistant'
    /** 玩家在这条消息里选中的字，没选是空字符串 */
    text: string
  }

  /** 挂在消息下面的一行；badge、note、buttons 都没有就是去掉 */
  interface MessageNote {
    /** 短标签，最多 24 字 */
    badge?: string | number | null
    /** 标签的颜色，默认 'info' */
    tone?: 'info' | 'good' | 'warn' | (string & {}) | null
    /** 说明，最多 300 字 */
    note?: string | number | null
    /** 最多 3 个 */
    buttons?: readonly (MessageNoteButton | null | undefined | false)[] | null
  }

  interface MessageNoteButton {
    /** 最多 16 字 */
    label: string | number
    onClick?: ((pressed: MessageNotePress) => void) | null
  }

  interface MessageNotePress {
    /** 楼层，从 0 起 */
    messageId: number
    /** 这一版回复的编号 */
    nodeId: string
  }

  interface InputSetOptions {
    /** replace 整个换掉（默认），end 接在后面，cursor 插在光标处 */
    at?: 'replace' | 'end' | 'cursor'
  }

  /** title 和 text 至少写一个 */
  interface DialogOptions {
    /** 最多 60 字 */
    title?: string | number | null
    /** 纯文本，最多 2000 字 */
    text?: string | number | null
    /** 最多 3 个，第一个最显眼；不写就只有「知道了」，有输入框时是「确定」 */
    buttons?: readonly (string | number | DialogButton | null | undefined)[] | null
    /** 写了就多一个输入框 */
    input?: DialogInput | boolean | null
  }

  interface DialogButton {
    /** 最多 24 字 */
    label: string | number
    /** 画成危险的颜色 */
    danger?: boolean
  }

  interface DialogInput {
    /** 先填好的字，最多 20000 字 */
    value?: string | number | null
    /** 没填时的提示，最多 60 字 */
    placeholder?: string | number | null
    /** true 是多行 */
    long?: boolean
  }

  /**
   * 悬浮页里不同：按钮全是文字、又没有输入框时，得到的是数字，点了第几个（从 0 数），关掉是 -1；那时标题、内容和按钮都要写，
   * 按钮 1 到 5 个。这里写的是其他框架里的，悬浮页里写 { label } 的按钮就和这里一样
   */
  type DialogAnswer = DialogPicked | DialogClosed

  interface DialogPicked {
    /** 点了第几个按钮，从 0 数 */
    button: number
    /** 填的字；有输入框才有 */
    text?: string
    closed?: undefined
  }

  interface DialogClosed {
    /** 玩家没点按钮就关掉了 */
    closed: true
    button?: undefined
    text?: undefined
  }

  /** ui.open 能打开的窗口；memory 要先开着对话 */
  type AppWindow = 'settings' | 'presets' | 'worldbooks' | 'gallery' | 'memory' | 'plugins' | (string & {})

  // ─── 斜杠命令 ───

  interface CommandSpec {
    /** 不带 /；不能有空格和 |，也不能用 / # : 开头 */
    name: string
    /** 列表里的说明，最多 200 字 */
    help?: string | null
    /** 别的叫法 */
    aliases?: readonly string[] | null
    /** 只用来提示用法，最多 20 条 */
    args?: readonly CommandArg[] | null
    /** 返回的交给下一个命令；抛错就停下，把错误告诉玩家 */
    run(call: CommandCall): any
  }

  interface CommandArg {
    /** key=值 里的 key；不写就是说明其余的字 */
    name?: string
    /** 最多 80 字 */
    about?: string
  }

  interface CommandCall {
    /** 写成 key=值 的参数，值都是文字；没写的没有 */
    args: Record<string, string>
    /** 其余的字，没有是空字符串 */
    text: string
    chatId: string
    /** player 是玩家打的，算刚点过；script 是脚本调的 */
    by: 'player' | 'script'
  }

  interface CommandInfo {
    name: string
    aliases: string[]
    help: string
    /** 谁登记的；应用自带的是空字符串 */
    from: string
    builtIn: boolean
  }

  // ─── 插件自己的面板、设置页、脚本窗和整页 ───

  /** true 是做了；没有这个面板（比如没打开对话）是 false，应用还没载入面板时是 undefined */
  type PanelDone = boolean | undefined

  interface ScriptWindowOptions {
    /** big 大窗口（默认），docked 右下角小窗，split 和正文并排（4.1.0 起），full 盖住整个应用 */
    size?: 'big' | 'docked' | 'split' | 'full'
  }

  /** away 是收着；split 是和正文并排，4.1.0 起 */
  type ScriptWindowMode = 'away' | 'docked' | 'big' | 'split' | 'full'

  interface ScriptWindowResult {
    ok: boolean
    mode: ScriptWindowMode
    /** 没成时才有：dismissed 玩家收起过又没点过，no-chat 没有打开的对话，no-script 没有在页面上跑的脚本 */
    reason?: 'dismissed' | 'no-chat' | 'no-script' | (string & {})
  }

  interface ScriptWindowChange {
    mode: ScriptWindowMode
    /** 谁改的：plugin 是插件自己，script 是卡、预设、全局脚本自己（4.1.0 起） */
    by: 'player' | 'plugin' | 'script' | 'app'
  }

  interface PageOpenResult {
    ok: boolean
    /** 没打开时才有：dismissed 玩家关掉过又没点过，busy 正开着别的对话框 */
    reason?: 'dismissed' | 'busy' | (string & {})
  }

  interface PageChange {
    open: boolean
    /** 谁开关的；app 是插件被关掉 */
    by: 'player' | 'plugin' | 'app'
  }

  // ─── 视觉小说、朗读 ───

  interface VnState {
    /** 这段对话开没开视觉小说；没开时下面都是空的 */
    on: boolean
    /** 当前地点，没有是 null；drawn 是画好了场景图没有 */
    scene: { place: string; drawn: boolean } | null
    /** 台上的人 */
    sprites: VnSprite[]
    /** 正在读第几句，从 0 数 */
    line: number
    /** 这一轮一共几句 */
    lines: number
  }

  interface VnSprite {
    name: string
    /** 应用的表情是英文名，自己加的表情和动作是它的名字，没有是空字符串 */
    expression: 'neutral' | 'smile' | 'happy' | 'shy' | 'angry' | 'sad' | 'surprised' | 'thinking' | (string & {})
  }

  interface VnNotice {
    chatId: string
    /** 说的是哪一版回复，不是某一条的事时是 null */
    nodeId: string | null
    /** 对话存盘的时间，ISO 8601；null 是没有存盘 */
    revision: string | null
    /** 每条通知一个，不重复 */
    eventId: string
    /** vn 换了地点、人或句子，reload 整段都要重读 */
    kind: 'vn' | 'reload' | (string & {})
  }

  interface SpeakOptions {
    /** 名册里一个人的名字，用他的音色；不写用对白音色 */
    voice?: string | null
  }

  interface SpeakNotice {
    chatId: string
    /** 正在读哪条消息，现在总是 null */
    nodeId: string | null
    /** 现在总是 null */
    revision: string | null
    /** 每条通知一个，不重复 */
    eventId: string
    kind: 'speakStart' | 'speakEnd' | (string & {})
  }

  // ─── 调模型 ───

  interface SendPipeline {
    // @api sendPipeline.register
    register(options: {
      id: string
      /** 默认 0，小的先执行 */
      priority?: number
      /** 1–120000 毫秒，默认 30000 */
      timeoutMs?: number
      /** 最近可见消息条数，0–50，默认 12 */
      historyLimit?: number
      prepare(turn: Preparation): ReferenceData | null | Promise<ReferenceData | null>
    }): Stop
  }

  interface Preparation {
    readonly chatId: string
    readonly turnId: string
    readonly input: string
    /** 目标分支的最近可见消息（默认 12 条），不含本次输入 */
    readonly messages: readonly { readonly role: 'user' | 'assistant'; readonly text: string }[]
    readonly signal: AbortSignal
    reportProgress(current: number, total: number): void
    reportProgress(progress: { current: number; total: number }): void
  }

  interface ReferenceData { context: string }

  interface Model {
    // @api model.quota
    quota(): Promise<ModelQuota>
    // @api model.budget
    budget(options?: { model?: ModelId; maxTokens?: number }): Promise<{ model: ModelId; maxTokens: number; upstreamMaxTokens: null }>
    // @api model.list
    list(): Promise<ModelInfo[]>
    // @api model.pick
    pick(): Promise<PickedModel | null>
    // @api model.generate
    generate(options: GenerateOptions): Promise<GenerateResult>
    // @api model.stop
    stop(id?: string | number): Promise<number>
  }

  /** chat 是这段对话的模型，helper 是玩家选的辅助模型，own 是玩家给这个插件单独选的 */
  type ModelId = 'chat' | 'helper' | 'own' | (string & {})

  interface ModelInfo {
    id: ModelId
    /** 模型的名字；没选时是空的 */
    label: string
    /** false 是没选，或者选的用不了 */
    ready: boolean
  }

  interface PickedModel {
    /** 模型的名字 */
    label: string
  }

  interface ModelQuota {
    limit: number
    windowMs: number
    remaining: number
    concurrency: number
    inFlight: number
    queued: number
    resetInMs: number
    nextInMs: number | null
    queueSupported: boolean
  }

  interface GenerateOptions {
    /** 不能是空的 */
    prompt: string
    /** context 是 chat 时接在 prompt 前面一起发 */
    system?: string | null
    /** chat（默认）带角色卡、世界书和剧情；none 只发 system 和 prompt */
    context?: 'chat' | 'none'
    /** 默认 chat；选的那个没有时报 no-model，不会换成别的 */
    model?: ModelId
    /** 4.1.0 普通框架：等本地空位，不重试。默认 false。先查 quota().queueSupported。 */
    queue?: boolean
    /** 普通框架 4.1.0 起支持取消；准备阶段请传入该轮 signal */
    signal?: AbortSignal
    /** 最多写多少 Token，4.1.0 起 1 到 65536，4.0.x 最多 32768、默认 8192 */
    maxTokens?: number
    /** 边写边调用，text 是到目前为止的全文；悬浮页和后台任务里不调用 */
    onText?: ((text: string) => void) | null
    /** 自己起的编号，给 model.stop 用；不能和正在写的重复 */
    id?: string | number | null
  }

  interface GenerateResult {
    text: string
    /** 用的模型的名字 */
    model: string
    /** 写到上限被截断了 */
    cut: boolean
    /** 用了多少 Token；供应商没说时是 0 */
    usage: { input: number; output: number }
  }

  // ─── 这段对话 ───

  interface Chat {
    // @api chat.info
    info(): Promise<ChatInfo>
    // @api chat.messages
    messages(options?: MessagesOptions): Promise<MessagesPage>
    // @api chat.injections
    injections(): Promise<OwnInjections>
    // @api chat.addVersion
    addVersion(text: string, options?: AddVersionOptions): Promise<AddedVersion>
    // @api chat.showVersion
    showVersion(nodeId: string): Promise<ShownVersion>
  }

  interface ChatInfo {
    id: string
    title: string
    /** 卡的编号；直连对话是 direct */
    cardId: string
    /** 卡名 */
    card: string
    /** 玩家在这段对话里的名字 */
    user: string
    /** 当前分支的楼层数，开场也算 */
    messages: number
    /** 玩家说了几次话 */
    turns: number
    /** 预设名；没有时是空的 */
    preset: string
    /** 正在用的文风；没有时两项都是空的 */
    style: { name: string; text: string }
    /** 模型名；这段对话的模型借不出来时是空的 */
    model: string
  }

  interface MessagesOptions {
    /** 从第几楼读起，默认 0；负数从末尾数 */
    from?: number
    /** 最多读几楼，默认 100，写得更大也按 100 */
    limit?: number
  }

  interface MessagesPage {
    /** 当前分支一共几楼 */
    total: number
    /** 这一页从第几楼开始 */
    from: number
    /** 下一页的 from；null 是读完了 */
    next: number | null
    messages: Message[]
  }

  interface Message {
    /** 第几楼，从 0 数；前面的楼删掉以后会变 */
    messageId: number
    /** 这一楼这一版的编号，不会变 */
    nodeId: string
    role: 'user' | 'assistant'
    /** 写下来的原文，没经过正则 */
    text: string
    /** 隐藏了，不发给模型 */
    hidden: boolean
    /** 现在是第几版，从 0 数 */
    version: number
    /** 一共几版 */
    versions: number
    /** 玩家这一楼做过的检定，已经存下的结果；没做过时没有这一项（4.1.0 起） */
    check?: {
      /** 骰面 */
      roll: number
      stat: string
      modifier: number
      total: number
      dc: number
      /** crit 大成功，success 成功，close 付出代价，fail 失败 */
      tier: 'crit' | 'success' | 'close' | 'fail'
    }
  }

  /** 自己用 injectPrompts 放进这段对话的提示词 */
  interface OwnInjections {
    /** 还没发的；once 只跟下一轮，withMessage 算玩家下一条消息的一部分 */
    waiting: { id: string; once: boolean; withMessage: boolean }[]
    /** 当前分支上算作玩家消息的一部分发出去过的，从早到晚；nodeId 是玩家那一楼 */
    sent: { nodeId: string; id: string }[]
  }

  interface AddVersionOptions {
    /** 开始时最新回复的编号；它不再是最新一楼、或玩家翻走了就报 changed */
    nodeId?: string | null
  }

  interface AddedVersion {
    /** 新版本的编号 */
    nodeId: string
    /** 加完以后一共几版 */
    versions: number
  }

  interface ShownVersion {
    nodeId: string
  }

  // ─── 记忆簿 ───

  interface Memory {
    // @api memory.add
    add(entry: MemoryInput): Promise<MemoryEntry>
    // @api memory.update
    update(id: string, entry: MemoryPatch): Promise<MemoryEntry>
    // @api memory.remove
    remove(id: string): Promise<null>
    // @api memory.list
    list(options?: MemoryListOptions | null): Promise<MemoryEntry[]>
    // @api memory.lineage
    lineage(): Promise<MemoryLineage>
    // @api memory.turns
    turns(options: MemoryTurnsOptions): Promise<MemoryTurn[]>
    // @api memory.recalled
    recalled(): Promise<string[]>
    // @api memory.onChange
    onChange(fn: (notice: MemoryNotice) => void): Stop
    /** true：玩家开关长期记忆时 onChange 也会通知，不用隔一会儿查一次；旧版应用没有这一项，只有页面上有 */
    readonly notifiesSwitch?: boolean
    /**
     * 决定每轮想起哪些记忆（4.0.1 起，只有插件能用，要声明 `recall`）。只在脚本里写：那段脚本在服务器上插件自己的沙盒里跑，
     * 页面上没有这个函数。几个插件都登记时一个接一个跑，priority 小的先，默认 100；出错、超时就用前面那份名单
     */
    provideRecall(fn: (ctx: RecallContext) => RecallAnswer | Promise<RecallAnswer>, options?: { priority?: number } | null): void
  }

  /** person 人物，event 事件，thing 物品与地点，promise 约定与伏笔 */
  type MemoryKind = 'person' | 'event' | 'thing' | 'promise'

  interface MemoryInput {
    kind: MemoryKind
    /** 1 到 40 字 */
    title: string
    /** 1 到 600 字 */
    text: string
    /** 关键词，最多 12 个，多的不要；和标题一样的会去掉 */
    keys?: readonly string[] | null
  }

  /** 没写的和 null 的照旧 */
  interface MemoryPatch {
    kind?: MemoryKind | null
    /** 1 到 40 字 */
    title?: string | null
    /** 1 到 600 字 */
    text?: string | null
    /** 整个换掉，不是往后加；最多 12 个 */
    keys?: readonly string[] | null
  }

  interface MemoryEntry {
    id: string
    kind: MemoryKind
    title: string
    /** 关键词；可能是空数组 */
    keys: string[]
    text: string
    /** 从第几轮起；玩家自己写的没有 */
    from?: number
    /** 到第几轮；玩家自己写的没有 */
    to?: number
    /** 玩家固定了，插件不能动 */
    pinned?: boolean
    /** 玩家写的或改过，插件不能动 */
    edited?: boolean
    /** 剧情标注；没有标注、旧版写的都没有这一项 */
    story?: MemoryStory
    /** 最后是谁写的：edit 玩家，plugin 插件，compaction 和 tidy 是应用整理的，merge 合并条目；旧版写的没有 */
    source?: 'edit' | 'plugin' | 'compaction' | 'tidy' | 'merge' | (string & {})
    /** 最后改动的时间，ISO 8601；旧版写的没有 */
    at?: string
  }

  interface MemoryStory {
    /** 故事里的时间，如「第三夜」 */
    when?: string
    /** 涉及的人物；涉及不等于知情 */
    people?: string[]
    /** 只有这些人知情；空数组是待核实，不能当作公开；没有这一项是没标注 */
    knownBy?: string[]
    /** 事实、传闻、推测 */
    basis?: 'fact' | 'rumor' | 'guess'
    /** 待履行、已履行、已取消、已过时 */
    state?: 'open' | 'done' | 'cancelled' | 'past'
    /** 只留档，不用来想起 */
    muted?: boolean
  }

  interface MemoryListOptions {
    /** 只要这一类 */
    kind?: MemoryKind | null
    /** 只要到这一轮还有效的，整数 */
    since?: number | null
  }

  /** path、floors、nativeTurns 一一对应，每一对是玩家一句和它的回复；第几对从 1 数 */
  interface MemoryLineage {
    /** 应用自带的长期记忆开着 */
    native: boolean
    /** 每一对的指纹；它和它前面的剧情有改动就会变 */
    path: string[]
    /** 每一对的楼层号：玩家的、回复的 */
    floors: [user: number, assistant: number][]
    /** memory.turns 能读到的第一对 */
    first: number
    /** 每一对是第几轮，和 memory.list 的 from、to 同一种数法 */
    nativeTurns: number[]
    /** 这段对话用的是 API 模型，请求钩子会运行 */
    api: boolean
    /** 玩家让不让这个插件改写请求；null 是还没选，或没声明 transport */
    grant: 'allow' | 'deny' | null
    /** 最新一轮里，这个插件的记忆带上了没有；null 是没有记录 */
    receipt: MemoryReceipt | null
    /** true 才能在 generateRaw 里写 memoryMaxTokens 和 memoryThinking；3.2.2 的早期预览版没有 */
    memoryOptionsV1?: boolean
    /** 玩家选的整理模型的名字；用不了时是空的 */
    memoryModelLabel?: string
    /** 原样传给 generateRaw 的标记；用不了时是空的 */
    memoryModelRef?: string
  }

  interface MemoryReceipt {
    /** 带上了、这次没有要带的、超时、出错 */
    status: 'included' | 'none' | 'timeout' | 'failed'
    /** 带了几条，插件自己报的数 */
    count: number
    /** 是第几对 */
    n: number
  }

  interface MemoryTurnsOptions {
    /** 从第几对起，不小于 memory.lineage 的 first */
    from: number
    /** 到第几对，含这一对；一次最多 10 对 */
    to: number
    /** path[to - 1]，用来核对剧情没变 */
    anchor: string
  }

  interface MemoryTurn {
    /** 第几对，从 1 数 */
    n: number
    /** 玩家说的 */
    user: string
    /** 回复，不含思考 */
    assistant: string
  }

  /** memory.provideRecall 的函数收到的 */
  interface RecallContext {
    chatId: string
    /** 这是故事的第几轮，和条目的 from、to 同一种数法 */
    turn: number
    /** 已经压缩掉几轮 */
    compactedTurns: number
    /** 玩家开没开长期记忆 */
    enabled: boolean
    /** 每轮最多想起多少字，玩家设的 */
    budget: number
    /** 玩家这一轮说的话 */
    input: string
    /** 到现在为止的名单：条目的编号，或插件自己的记忆；第一个插件看到的是应用挑的 */
    picked: (string | RecallWords)[]
    /** 整本记忆簿，不含只留档的；长期记忆关着时是空数组 */
    getEntries(): RecallEntry[]
    /** 模型还看得到原文的最近几条，默认 20 条，不含这一轮 */
    getMessages(limit?: number): { role: 'user' | 'assistant'; text: string }[]
    getLineage(): Pick<MemoryLineage, 'native' | 'path' | 'floors' | 'first' | 'nativeTurns'>
    /** 插件的 localStorage，只读；没有这个键是 null */
    getStorage(key: string): string | null
    /** 这段对话的 plugin.storage，只读；没有这个键是 null */
    getChatStorage(key: string): string | null
  }

  interface RecallEntry extends MemoryEntry {
    /** 上次压缩以后带过；没带过就没有这一项 */
    sent?: boolean
    /** 说的是还没压缩掉的剧情，原文还在；不是就没有这一项 */
    inContext?: boolean
  }

  /** 插件自己的记忆，不在记忆簿里 */
  interface RecallWords {
    /** 超过 40 字会截短 */
    title: string
    text: string
  }

  type RecallList = readonly (string | RecallWords)[]

  /**
   * 这一轮的名单：条目的编号或自己的记忆，前面的优先，装不下的跳过；空数组是什么都不带，null 或什么都不返回是不改。
   * viewers 是这一轮谁在说话：填了知情人的条目，viewers 全在知情人里才带
   */
  type RecallAnswer = RecallList | { entries: RecallList; viewers?: readonly string[] | null } | null | undefined | void

  // ─── 上下文和剧情存档 ───

  interface Context {
    // @api context.usage
    usage(): Promise<ContextUsage>
    // @api context.archive
    archive(): Promise<StoryArchive | null>
    // @api context.onCompaction
    onCompaction(fn: (notice: CompactionNotice) => void): Stop
  }

  interface ContextUsage {
    /** 用了多少 Token；还没有回复、刚压缩完是 0 */
    used: number
    /** 模型的上限，Token */
    window: number
    /** 到多少 Token 自动压缩 */
    threshold: number
    /** 开着自动压缩 */
    auto: boolean
    /** 上限从哪来：玩家设的、供应商说的、应用自带的表、估的 */
    source: 'set' | 'learned' | 'table' | 'guess' | (string & {})
  }

  interface StoryArchive {
    /** 存档正文 */
    summary: string
    /** 压缩到第几轮 */
    turns: number
    /** 时间，ISO 8601 */
    at: string | null
    /** 写它的模型；插件写的、只留原文的是 null */
    model: string | null
    /** 不用模型、只留原文时留了几轮；其余是 null */
    kept: number | null
    /** 写它的插件的名字，4.0.1 起；应用写的是 null */
    by?: string | null
  }

  /** 只说有变化，内容要自己重读 */
  interface Notice {
    chatId: string
    /** 在哪一楼；null 是不针对某一楼 */
    nodeId: string | null
    /** 对话存盘的时间，ISO 8601，变了就是又存过；null 是没有存盘 */
    revision: string | null
    /** 这一次通知的编号，不会重复 */
    eventId: string
    kind: string
  }

  interface CompactionNotice extends Notice {
    /** 开始压缩、压缩完、没压成、玩家改了存档、撤销了存档、整段要重读 */
    kind: 'compactionStarted' | 'compaction' | 'compactionFailed' | 'compactionEdited' | 'compactionDropped' | 'reload' | (string & {})
  }

  interface MemoryNotice extends Notice {
    /** memory 是记忆簿变了，或长期记忆开了、关了；reload 是整段要重读 */
    kind: 'memory' | 'reload' | (string & {})
  }

  // ─── 写剧情存档 ───

  /** 悬浮页里没有这一组 */
  interface Compaction {
    // @api compaction.provide
    provide(fn: (task: CompactionTask) => CompactionAnswer | Promise<CompactionAnswer>): Promise<Stop>
    // @api compaction.run
    run(): Promise<CompactionResult>
  }

  interface CompactionTask {
    /** 谁发起的；auto 是自动压缩，玩家刚发的话在等，最多 180 秒 */
    by: 'player' | 'plugin' | 'auto' | (string & {})
    /** 玩家和角色的名字 */
    names: { user: string; char: string }
    /** 直连对话，不是故事 */
    direct: boolean
    /** 开场；已经有存档，或开场隐藏、删除了时是空的 */
    opening: string
    /** 上次压缩以后的每一轮，不含隐藏的、删除的和思考；之前的存档没写进去、只留了原文的几轮也在里面 */
    turns: CompactionTurn[]
    /** 之前的存档，新的要把它也写进去；null 是第一次压缩 */
    archive: { summary: string; turns: number } | null
    /** 应用自己会发给模型的完整说明 */
    instruction: string
    /** 现在的记忆条目；null 是这次不写记忆（没声明 memoryWrite，或长期记忆没开） */
    memory: { entries: MemoryEntry[] } | null
    /** 玩家停下、换了对话或等得太久时触发 */
    signal: AbortSignal
  }

  interface CompactionTurn {
    /** 第几轮，从 1 数 */
    turn: number
    /** 玩家说的；删掉了是空的 */
    user: string
    /** 回复；删掉了或没有是空的 */
    reply: string
  }

  /** 存档的文字，或连记忆一起；null 或什么都不返回是这次不接，由应用写 */
  type CompactionAnswer = string | CompactionWritten | null | undefined | void

  interface CompactionWritten {
    /** 至少 200 字（直连对话 30 字），最多 6 万字；模型的原话就行，标签由应用去掉 */
    summary: string
    /** 自己整理好的记忆；没有这一项时应用从 summary 里找 */
    memory?: CompactionMemory | readonly CompactionNote[] | null
  }

  interface CompactionMemory {
    entries?: readonly CompactionNote[] | null
    /** 要去掉的条目的标题 */
    removed?: readonly string[] | null
  }

  interface CompactionNote {
    /** 不认识的按 event 算 */
    kind?: MemoryKind | (string & {})
    /** 超过 40 字会截短 */
    title: string
    /** 超过 600 字会截短 */
    text: string
    /** 关键词，最多 12 个；写成一串文字也行，用逗号或顿号隔开 */
    keys?: readonly string[] | string | null
  }

  interface CompactionResult {
    /** 压缩到第几轮 */
    turns: number
    /** 存档的字数 */
    chars: number
    /** 写它的插件的名字；应用写的是 null */
    by: string | null
  }

  // ─── 事件 ───

  interface Events {
    // @api events.on
    on<K extends EventKind>(kind: K | readonly K[], fn: (event: AnyOf<EventOf<K>>) => void): Stop
    // @api events.kinds
    kinds: string[]
  }

  /** '*' 是除了 generation.stream 的全部 */
  type EventKind = keyof EventMap | '*' | (string & {})

  /** 订阅 K 时收到的事件 */
  type EventOf<K extends EventKind> =
    K extends keyof EventMap ? EventMap[K]
      : K extends '*' ? EventMap[Exclude<keyof EventMap, 'generation.stream'>]
        : OtherEvent

  /** 听几种时，只有其中一种才有的字段也能直接读，别的种类里是 undefined；按 kind 判断以后就是那一种 */
  type AnyOf<E extends EventBase, Field extends PropertyKey = E extends OtherEvent ? keyof E : never> =
    E extends EventBase
      ? [Exclude<Field, keyof E>] extends [never] ? E : E & { [K in Exclude<Field, keyof E>]?: undefined }
      : never

  interface EventMap {
    'generation.start': GenerationStartEvent
    'generation.stream': GenerationStreamEvent
    'generation.end': GenerationEndEvent
    'chat.branch': ChatBranchEvent
    'injection.removed': InjectionRemovedEvent
    'message.added': MessageAddedEvent
    'message.edited': MessageEditedEvent
    'message.removed': MessageRemovedEvent
    'panel.change': PanelChangeEvent
    'page.change': PageChangeEvent
    'app.hidden': AppHiddenEvent
    'app.visible': AppVisibleEvent
  }

  interface EventBase {
    kind: string
    /** 这个框架收到的第几个，从 1 起逐个加一 */
    seq: number
    /** 上次收到以后漏过事件，要用的该重读一遍 */
    missed: boolean
    /** 哪段对话；null 是没有打开的对话 */
    chatId: string | null
  }

  /** 这份说明里还没有的种类 */
  interface OtherEvent extends EventBase {
    [field: string]: any
  }

  interface GenerationStartEvent extends EventBase {
    kind: 'generation.start'
    chatId: string
    /** 框架载入时已经在写了，这是补发的 */
    resumed: boolean
  }

  interface GenerationStreamEvent extends EventBase {
    kind: 'generation.stream'
    chatId: string
    /** 到目前为止的全文，没经过正则，不是增量 */
    text: string
  }

  interface GenerationEndEvent extends EventBase {
    kind: 'generation.end'
    chatId: string
    /** 写完了、没写完但留下了、玩家停了、出错了 */
    reason: 'done' | 'cut' | 'stopped' | 'error' | (string & {})
    /** 留下的回复；null 是没有留下 */
    nodeId: string | null
    /** 留下的回复是第几楼；null 是没有留下 */
    messageId: number | null
  }

  interface ChatBranchEvent extends EventBase {
    kind: 'chat.branch'
    chatId: string
    /** 从第几楼起换了，后面的都要重读 */
    from: number
  }

  /** 一楼的事件 */
  interface FloorEvent extends EventBase {
    chatId: string
    nodeId: string
    /** 第几楼；message.removed 是它原来的楼层 */
    messageId: number
    role: 'user' | 'assistant'
  }

  interface MessageAddedEvent extends FloorEvent {
    kind: 'message.added'
  }

  interface MessageEditedEvent extends FloorEvent {
    kind: 'message.edited'
  }

  interface MessageRemovedEvent extends FloorEvent {
    kind: 'message.removed'
  }

  /** 玩家在输入框上方点掉了你放的、还没发的动作；只发给放它的那张卡或插件（4.1.0 起） */
  interface InjectionRemovedEvent extends EventBase {
    kind: 'injection.removed'
    chatId: string
    ids: string[]
  }

  interface PanelChangeEvent extends EventBase {
    kind: 'panel.change'
    /** 现在是展开的 */
    open: boolean
    by: 'player' | 'plugin' | (string & {})
  }

  interface PageChangeEvent extends EventBase {
    kind: 'page.change'
    /** 现在是打开的 */
    open: boolean
    /** app 是插件被关掉 */
    by: 'player' | 'plugin' | 'app' | (string & {})
  }

  interface AppHiddenEvent extends EventBase {
    kind: 'app.hidden'
  }

  interface AppVisibleEvent extends EventBase {
    kind: 'app.visible'
  }

  // ─── 插件自己的框架之间 ───

  interface Plugin {
    storage: PluginStorage
    // @api plugin.post
    post(data?: any): Promise<void>
    // @api plugin.onMessage
    onMessage(fn: (data: any) => void): Stop
  }

  interface PluginStorage {
    // @api plugin.storage.usage
    usage(): Promise<StorageUsage>
    // @api plugin.storage.read
    read(options?: StorageReadOptions): Promise<StoragePage>
    // @api plugin.storage.write
    write(entries: readonly StoragePair[] | readonly (readonly string[])[], revision?: string, options?: StorageOptions): Promise<StorageUsage>
    // @api plugin.storage.remove
    remove(keys: readonly string[], revision?: string, options?: StorageOptions): Promise<StorageUsage>
  }

  /** 键 1 到 128 个字符；值只能是文字，别的先用 JSON.stringify。一次最多写 100 条、约 6.4 万字符，键不能重复 */
  type StoragePair = [key: string, value: string]

  interface StorageOptions {
    /** chat（默认）只属于当前对话；plugin 是所有对话共用，4.0.0 起，更早的版本会存进当前对话 */
    scope?: 'chat' | 'plugin' | (string & {})
  }

  interface StorageReadOptions extends StorageOptions {
    /** 只要这样开头的键 */
    prefix?: string
    /** 从这个键后面接着读，写上一页的 next；next 是 null 就是读完了，不要再传 */
    after?: string
    /** 上次拿到的版本；数据已经变了就报 conflict */
    revision?: string
  }

  interface StoragePage {
    /** 按键排好，一页最多 100 条、约 6.4 万字符 */
    entries: StoragePair[]
    /** 下一页的 after；null 是读完了 */
    next: string | null
    revision: string
  }

  interface StorageUsage {
    /** 数据的版本，每写一次就变；写的时候带上它，中间变过就报 conflict */
    revision: string
    /** 玩家放宽过容量 */
    expanded: boolean
    /** localStorage 占的字符数 */
    local: number
    /** 分批存储占的字符数，所有对话合计 */
    batch: number
    /** 上面两项合计 */
    used: number
    /** 上限，默认 500000，放宽后 5000000 */
    limit: number
    /** 还剩多少，不小于 0 */
    remaining: number
    /** 超限了，只能读和删 */
    readOnly: boolean
  }

  // ─── 和别的插件互通 ───

  /** 悬浮页里没有 handle，回应别的插件要写在脚本里 */
  interface Plugins {
    // @api plugins.list
    list(): Promise<OtherPlugin[]>
    // @api plugins.emit
    emit(type: string, data?: any): Promise<void>
    // @api plugins.on
    on(type: string, fn: (message: PluginMessage) => void): Stop
    // @api plugins.request
    request(to: string, type: string, data?: any, options?: PluginRequestOptions | null): Promise<any>
    // @api plugins.handle
    handle(type: string, fn: (message: PluginMessage) => any): Stop
  }

  interface PluginSender {
    /** 安装时随机给的，每台设备不同 */
    id: string
    name: string
    /** 条目编号：工坊装的是 作者.条目名，文件装的是它自己写的 release.id；没写是空的 */
    item: string
  }

  interface OtherPlugin extends PluginSender {
    /** 没写版本时是空的 */
    version: string
    provides: PluginProvides[]
  }

  interface PluginProvides {
    type: string
    /** 对方写的说明；没写是空的 */
    about: string
  }

  interface PluginMessage {
    type: string
    /** 对方给的；没给是 null */
    data: any
    /** 谁发来的，由应用填 */
    from: PluginSender
  }

  interface PluginRequestOptions {
    /** 等多少毫秒，默认 10000，最多 600000 */
    timeout?: number | string
  }

  // ─── 改动记录 ───

  interface Changes {
    // @api changes.list
    list(): Promise<Change[]>
    // @api changes.undo
    undo(id: string, options?: UndoOptions): Promise<UndoResult>
  }

  /** 改了哪一类东西；picks 是默认选用的那些（全局世界书、默认人设等） */
  type ChangeKind = 'preset' | 'persona' | 'card' | 'book' | 'style' | 'picks' | (string & {})

  interface ChangedThing {
    kind: ChangeKind
    /** 那样东西的编号；kind 是 picks 时是空的 */
    id: string
    /** 改动时的名字 */
    name: string
  }

  interface ChangeItem extends ChangedThing {
    op: 'edit' | 'create' | 'delete'
  }

  interface Change {
    /** 就是写入时返回的 changeId */
    id: string
    /** 时间，ISO 8601 */
    at: string
    /** 已经撤销过 */
    undone: boolean
    /** 这一次动到的每样东西 */
    items: ChangeItem[]
  }

  interface UndoOptions {
    /** 玩家后来改过同一处时：ask（默认）什么都不动，报 changed；mine 留玩家的，撤掉其余的 */
    conflicts?: 'ask' | 'mine' | (string & {}) | null
  }

  interface UndoLeft extends ChangedThing {
    /** 哪一处没动，给玩家看的说法，如「描述」；空的是整样东西 */
    part: string
    /** changed 是后来又改过，gone 是已经不在了 */
    why: 'changed' | 'gone' | (string & {})
  }

  interface UndoResult {
    /** 这次撤销自己的编号，拿它能再撤回来；null 是没有东西要改 */
    changeId: string | null
    /** 没有动的那几处，没有就是空数组 */
    left: UndoLeft[]
  }

  // ─── 每次写的返回值 ───

  interface LibraryCreated {
    id: string
    name: string
    /** 交给 changes.undo 就能撤销 */
    changeId: string
  }

  interface LibraryUpdated {
    id: string
    name: string
    /** 交给 changes.undo 就能撤销；null 是写的和原来一样，没有改动 */
    changeId: string | null
  }

  interface LibraryRemoved {
    id: string
    /** 交给 changes.undo 就能还原 */
    changeId: string
  }

  interface LibraryUsed {
    id: string
    /** 换用不算改动，一直是 null */
    changeId: null
  }

  // ─── 预设 ───

  /** 读出来的列表：可以直接加进只写了一部分的新内容，再整个写回去 */
  interface EditList<Item, Input> extends Array<Item> {
    push(...items: (Item | Input)[]): number
    unshift(...items: (Item | Input)[]): number
  }

  interface Presets {
    // @api presets.list
    list(): Promise<PresetRow[]>
    // @api presets.get
    get(id: PresetId): Promise<Preset>
    // @api presets.create
    create(name: string, preset?: PresetInput | null): Promise<LibraryCreated>
    // @api presets.update
    update(id: string, preset: PresetPatch): Promise<LibraryUpdated>
    // @api presets.rename
    rename(id: string, name: string): Promise<LibraryUpdated>
    // @api presets.remove
    remove(id: string): Promise<LibraryRemoved>
    // @api presets.use
    use(id: PresetId): Promise<LibraryUsed>
  }

  /** 预设的编号；basic 是基础预设，vn 是视觉小说预设 */
  type PresetId = 'basic' | 'vn' | (string & {})

  interface PresetRow {
    id: PresetId
    name: string
    /** 应用自带的，或它的快照：能用，内容改不了 */
    builtin: boolean
    /** 这段对话在用；没开对话时都是 false */
    inUse: boolean
  }

  interface Preset {
    id: PresetId
    name: string
    settings: PresetSettings
    /** 条目，按发送的顺序 */
    prompts: EditList<PresetPrompt, PresetPromptInput>
    /** 一直是空数组：没在用的条目也在 prompts 里，enabled 是 false */
    prompts_unused: PresetPrompt[]
    extensions: PresetExtensions
    /** 条目另外的用途，没设过就没有这一项 */
    uses?: PresetUses
  }

  /** 前六项是预设自己的，其余是固定值，为了和酒馆助手的写法一样 */
  interface PresetSettings {
    /** 上下文长度（token），预设没写时是 200000 */
    max_context: number
    /** 回复长度（token），预设没写时是 8192 */
    max_completion_tokens: number
    /** 预设没写时是 1 */
    temperature: number
    /** 预设没写时是 1 */
    top_p: number
    /** 努力程度；auto 是预设没写，跟玩家的设置走 */
    reasoning_effort: 'auto' | 'low' | 'medium' | 'high' | 'xhigh' | 'max' | (string & {})
    /** 预设要求显示思考 */
    request_thoughts: boolean
    reply_count: number
    should_stream: boolean
    frequency_penalty: number
    presence_penalty: number
    repetition_penalty: number
    min_p: number
    top_k: number
    top_a: number
    seed: number
    squash_system_messages: boolean
    request_images: boolean
    enable_function_calling: boolean
    enable_web_search: boolean
    allow_sending_images: string
    allow_compressing_images: boolean
    character_name_prefix: string
    wrap_user_messages_in_quotes: boolean
  }

  /** 只有列出的六项起作用，别的写了也不报错 */
  interface PresetSettingsInput {
    /** 上下文长度（token） */
    max_context?: number | string | null
    /** 回复长度（token） */
    max_completion_tokens?: number | string | null
    temperature?: number | string | null
    top_p?: number | string | null
    /** 努力程度；写 auto 就跟玩家的设置走 */
    reasoning_effort?: 'auto' | 'low' | 'medium' | 'high' | 'xhigh' | 'max' | (string & {})
    /** 要不要显示思考 */
    request_thoughts?: boolean
    [key: string]: any
  }

  /** 条目的编号；列出的是放角色卡、世界书、聊天记录这些内容的位置 */
  type PresetPromptId =
    | 'world_info_before' | 'persona_description' | 'char_description' | 'char_personality' | 'scenario'
    | 'world_info_after' | 'dialogue_examples' | 'chat_history' | 'enhance_definitions' | (string & {})

  interface PresetPrompt {
    id: PresetPromptId
    name: string
    enabled: boolean
    /** relative 按条目的顺序；in_chat 插在聊天里，depth 从最新一条往前数，order 一直是 100 */
    position: { type: 'relative'; depth?: undefined; order?: undefined } | { type: 'in_chat'; depth: number; order: number }
    /** 只是一个位置的条目没有这一项 */
    role?: 'system' | 'user' | 'assistant'
    /** 只是一个位置的条目没有这一项 */
    content?: string
    /** 脚本自己存在条目上的数据，没存过就没有 */
    extra?: any
  }

  /** 改已有的条目时，没写的照旧 */
  interface PresetPromptInput {
    /** 没有这个编号就新加一条；同一个编号写第二次也是新加一条 */
    id: PresetPromptId
    /** 最多 80 字 */
    name?: string
    enabled?: boolean
    /** 新条目不写就是 system */
    role?: 'system' | 'user' | 'assistant' | (string & {})
    /** 新条目要写；只是一个位置的不用 */
    content?: string
    /** 新条目不写就是 relative */
    position?: {
      type?: 'relative' | 'in_chat' | (string & {})
      /** in_chat 才用，0 到 999 */
      depth?: number | string
      /** 写了不起作用 */
      order?: number | string
    }
    /** 脚本自己的数据，要写成对象 */
    extra?: any
  }

  interface PresetExtensions {
    regex_scripts: EditList<RegexScript, RegexScriptInput>
    tavern_helper: {
      scripts: EditList<HelperScript, HelperScriptInput>
      /** 预设变量 */
      variables: any
      [key: string]: any
    }
    /** 别的脚本存在这里的数据 */
    [key: string]: any
  }

  /** 没写的那几项照旧 */
  interface PresetExtensionsInput {
    /** 整个换掉：没列进去的就删了 */
    regex_scripts?: readonly RegexScriptInput[]
    tavern_helper?: {
      /** 整个换掉：没列进去的就删了 */
      scripts?: readonly HelperScriptInput[]
      /** 预设变量，整个换掉 */
      variables?: any
      [key: string]: any
    }
    [key: string]: any
  }

  /** 哪些条目专门用来写剧情存档、整理记忆；给了用途的条目平时不发 */
  interface PresetUses {
    /** 写剧情存档时用的条目编号 */
    compact: string[]
    /** 整理记忆时用的条目编号 */
    memory: string[]
    /** true 是代替应用自己的写法，没有就是加在后面 */
    replace: { compact?: true; memory?: true }
  }

  interface PresetPatch {
    settings?: PresetSettingsInput
    /** 按发送的顺序写；没列进去的条目留着，排在后面 */
    prompts?: readonly PresetPromptInput[]
    /** 列在这里的条目会关掉 */
    prompts_unused?: readonly PresetPromptInput[]
    extensions?: PresetExtensionsInput
  }

  interface PresetInput extends PresetPatch {
    /** 只有新建时能写，update 里写了不起作用 */
    uses?: {
      compact?: readonly string[]
      memory?: readonly string[]
      replace?: { compact?: boolean; memory?: boolean }
    }
  }

  /** 一条正则，写法和酒馆助手的一样 */
  interface RegexScript {
    id: string
    script_name: string
    enabled: boolean
    /** 如 /foo/gi，也可以是不带斜杠的文字 */
    find_regex: string
    replace_string: string
    /** 替换前从匹配到的内容里去掉的文字 */
    trim_strings: string[]
    /** 对哪些内容起作用 */
    source: RegexSource
    /** display 是显示时替换，prompt 是发给模型时替换 */
    destination: { display: boolean; prompt: boolean }
    /** 只为导出时留着，应用不用 */
    run_on_edit: boolean
    /** 最新一条是 0；null 是不限 */
    min_depth: number | null
    /** 最新一条是 0；null 是不限 */
    max_depth: number | null
  }

  interface RegexSource {
    user_input: boolean
    ai_output: boolean
    slash_command: boolean
    world_info: boolean
    reasoning: boolean
  }

  /** 编号对得上的只改写了的部分；酒馆正则文件的写法（findRegex 等）也认 */
  interface RegexScriptInput {
    id?: string | number
    script_name?: string
    enabled?: boolean
    /** 新的一条必须写。写成正则对象在悬浮页里传不过来，那里写文字 */
    find_regex?: string | RegExp
    replace_string?: string
    trim_strings?: readonly string[]
    /** 整个换掉：没写的来源就是不处理 */
    source?: Partial<RegexSource>
    destination?: { display?: boolean; prompt?: boolean }
    /** 应用不用它，只留着给导出；4.0.1 起写得进去 */
    run_on_edit?: boolean
    min_depth?: number | null
    max_depth?: number | null
    [key: string]: any
  }

  /** 一个酒馆助手脚本 */
  interface HelperScript {
    id: string
    name: string
    /** 代码 */
    content: string
    /** 玩家现在开着没有 */
    enabled: boolean
    /** 作者写的说明 */
    info: string
    button?: { enabled: boolean; buttons: { name: string; visible: boolean }[] }
    /** 脚本变量 */
    data?: any
  }

  interface HelperScriptInput {
    id?: string
    name?: string
    /** 代码；没有这一项的不收，除非是文件夹（type 写 'folder'，脚本放在 scripts 里） */
    content?: string
    /** 不写就是开着 */
    enabled?: boolean
    info?: string
    button?: { enabled?: boolean; buttons?: readonly { name: string; visible?: boolean }[] }
    /** 脚本变量 */
    data?: any
    [key: string]: any
  }

  // ─── 人设 ───

  interface Personas {
    // @api personas.list
    list(): Promise<PersonaRow[]>
    // @api personas.get
    get(id: string): Promise<Persona>
    // @api personas.create
    create(persona: PersonaInput): Promise<LibraryCreated>
    // @api personas.update
    update(id: string, patch: PersonaPatch): Promise<LibraryUpdated>
    // @api personas.remove
    remove(id: string): Promise<LibraryRemoved>
    // @api personas.use
    use(id: string): Promise<LibraryUsed>
    // @api personas.setDefault
    setDefault(id: string): Promise<DefaultSet>
  }

  interface PersonaRow {
    id: string
    /** 玩家在故事里的名字 */
    name: string
    /** 只给玩家看的备注，没写是空的 */
    title: string
    isDefault: boolean
    /** 这段对话在用；没开对话时是默认的那个 */
    current: boolean
  }

  interface Persona extends PersonaRow {
    description: string
    /** 指定用它的卡的编号 */
    cardIds: string[]
  }

  interface PersonaPatch {
    /** 最多 80 字；空的不算写了 */
    name?: string
    /** 只给玩家看的备注，最多 80 字 */
    title?: string
    /** 最多 10 万字 */
    description?: string
  }

  interface PersonaInput extends PersonaPatch {
    /** 最多 80 字，不能空 */
    name: string
  }

  interface DefaultSet {
    id: string
    /** 交给 changes.undo 就能撤销；null 是本来就是它 */
    changeId: string | null
  }

  // ─── 角色卡 ───

  interface Characters {
    // @api characters.list
    list(): Promise<CharacterRow[]>
    // @api characters.get
    get(id: string): Promise<Character>
    // @api characters.create
    create(character: CharacterInput): Promise<LibraryCreated>
    // @api characters.update
    update(id: string, patch: CharacterPatch): Promise<LibraryUpdated>
    // @api characters.remove
    remove(id: string): Promise<LibraryRemoved>
  }

  interface CharacterRow {
    id: string
    name: string
    /** 是这段对话的卡 */
    current: boolean
  }

  interface Character {
    id: string
    name: string
    /** 卡的编号，不是图片 */
    avatar: string
    /** 卡的版本号，没写是空的 */
    version: string
    creator: string
    creator_notes: string
    description: string
    personality: string
    scenario: string
    /** 对话示例 */
    mes_example: string
    system_prompt: string
    /** 历史后指令 */
    post_history_instructions: string
    /** 开场白，至少一项，第一项是默认的 */
    first_messages: string[]
    tags: string[]
    /** 主世界书的名字：卡里自带的，没有就是挂着的第一本；null 是都没有 */
    worldbook: string | null
    /** 挂着的独立世界书的编号，不含卡里自带的；要改用 books.setCard */
    worldbook_ids: string[]
    extensions: CharacterExtensions
  }

  interface CharacterExtensions {
    regex_scripts: EditList<RegexScript, RegexScriptInput>
    tavern_helper: {
      /** 卡文件里的原样，每项的字段可能不全，也可能是装着脚本的文件夹 */
      scripts: any[]
      /** 角色变量 */
      variables: any
      [key: string]: any
    }
    /** CicaTavern 自己的扩展（状态栏、剧本等），没有就没有这一项 */
    cicatavern?: any
    /** 卡文件里的其他扩展；depth_prompt、talkativeness 这些酒馆自己的不列出来，改卡时写了也不起作用 */
    [key: string]: any
  }

  interface CharacterExtensionsInput {
    /** 整个换掉：没列进去的就删了 */
    regex_scripts?: readonly RegexScriptInput[]
    /** 可以只写 scripts 或 variables，写了的那一项整个换掉 */
    tavern_helper?: { scripts?: readonly HelperScriptInput[]; variables?: any; [key: string]: any }
    cicatavern?: any
    [key: string]: any
  }

  interface CharacterPatch {
    /** 写了就是改名；空的不算写了 */
    name?: string
    /** 图片，15 MB 以内；写 data: 地址也行，别的文字不算换图 */
    avatar?: Blob | string | null
    version?: string
    creator?: string
    creator_notes?: string
    description?: string
    personality?: string
    scenario?: string
    /** 对话示例 */
    mes_example?: string
    system_prompt?: string
    /** 历史后指令 */
    post_history_instructions?: string
    /** 开场白，第一项是默认的，整个换掉 */
    first_messages?: readonly string[]
    /** 整个换掉，最多 20 个 */
    tags?: readonly string[]
    /** 世界书的名字，会挂到卡上；null 或空的是摘下挂着的那本 */
    worldbook?: string | null
    /** 写了的那几项各自整个换掉，没写的照旧 */
    extensions?: CharacterExtensionsInput
  }

  interface CharacterInput extends CharacterPatch {
    /** 不能空，可以和别的卡重名 */
    name: string
  }

  // ─── 世界书 ───

  interface Books {
    // @api books.list
    list(): Promise<BookRow[]>
    // @api books.get
    get(id: string): Promise<Book>
    // @api books.create
    create(name: string, entries?: readonly WorldEntryInput[] | null): Promise<LibraryCreated>
    // @api books.replace
    replace(id: string, entries: readonly WorldEntryInput[]): Promise<LibraryUpdated>
    // @api books.remove
    remove(id: string): Promise<LibraryRemoved>
    // @api books.setGlobal
    setGlobal(ids: readonly string[] | string | null): Promise<GlobalBooksSet>
    // @api books.setCard
    setCard(cardId: string, ids: readonly string[] | string | null): Promise<CardBooksSet>
  }

  interface BookRow {
    id: string
    name: string
    /** 说明，没写是空的 */
    description: string
    /** 关键词往前看几条消息；null 是跟玩家的设置走 */
    scanDepth: number | null
    /** 条目总数 */
    entries: number
    /** 开着的条数 */
    enabled: number
    /** 开着的里面，常驻的条数 */
    constant: number
    /** 是全局的，每段对话都用 */
    global: boolean
  }

  interface Book {
    /** 卡里自带的是 'card-' + 卡的编号 */
    id: string
    name: string
    /** 说明，没写是空的 */
    description: string
    /** 关键词往前看几条消息；null 是跟玩家的设置走 */
    scanDepth: number | null
    entries: EditList<WorldEntry, WorldEntryInput>
  }

  type WorldEntryPosition =
    | 'before_character_definition' | 'after_character_definition' | 'before_author_note' | 'after_author_note'
    | 'at_depth' | 'before_example_messages' | 'after_example_messages' | 'outlet'

  /** 次要关键词怎么算：任一、不全、全无、全有 */
  type WorldEntryLogic = 'and_any' | 'not_all' | 'not_any' | 'and_all'

  /** 世界书的一条，写法和酒馆助手的一样 */
  interface WorldEntry {
    /** 在这本书里的编号 */
    uid: number
    name: string
    enabled: boolean
    strategy: {
      /** constant 是常驻，selective 是关键词触发 */
      type: 'constant' | 'selective'
      /** 关键词；正则是 /foo/i 这样的文字 */
      keys: string[]
      keys_secondary: { logic: WorldEntryLogic; keys: string[] }
      /** 只保存，应用不用：往前看几条消息跟这本书或玩家的设置走 */
      scan_depth: number | 'same_as_global'
    }
    position: {
      type: WorldEntryPosition
      /** 只保存，应用不用 */
      role: 'system' | 'user' | 'assistant'
      /** at_depth 才用，从最新一条往前数 */
      depth: number
      /** 小的在前 */
      order: number
    }
    content: string
    /** 触发的概率，0 到 100 */
    probability: number
    recursion: {
      /** 不会被别的条目带出来 */
      prevent_incoming: boolean
      /** 不会再带出别的条目 */
      prevent_outgoing: boolean
      /** 只由别的条目带出来，数字是从第几层起；null 是不限 */
      delay_until: number | true | null
    }
    /** 只保存，应用不用 */
    effect: { sticky: number | null; cooldown: number | null; delay: number | null }
  }

  /** 编号对得上的只改写了的部分，没写的照旧 */
  interface WorldEntryInput {
    /** 不写就是新的一条，自动编号 */
    uid?: number | string | null
    name?: string
    /** 新的一条不写就是开着 */
    enabled?: boolean
    strategy?: {
      /** 新的一条不写时，有关键词就是 selective，没有就是 constant */
      type?: 'constant' | 'selective' | (string & {})
      /** 关键词。写成正则对象在悬浮页里传不过来，那里写 '/foo/i' */
      keys?: readonly (string | number | RegExp)[]
      keys_secondary?: { logic?: WorldEntryLogic | (string & {}); keys?: readonly (string | number | RegExp)[] }
      /** 只保存，应用不用：往前看几条消息跟这本书或玩家的设置走 */
      scan_depth?: number | 'same_as_global' | (string & {}) | null
    }
    position?: {
      /** 新的一条不写就是 before_character_definition */
      type?: WorldEntryPosition | (string & {})
      /** 只保存，应用不用 */
      role?: 'system' | 'user' | 'assistant' | (string & {})
      /** at_depth 才用，从最新一条往前数，默认 4 */
      depth?: number | string
      /** 小的在前，默认 100 */
      order?: number | string
    }
    content?: string
    /** 触发的概率，0 到 100，默认 100 */
    probability?: number | string
    recursion?: {
      /** 不会被别的条目带出来 */
      prevent_incoming?: boolean
      /** 不会再带出别的条目 */
      prevent_outgoing?: boolean
      /** 只由别的条目带出来，数字是从第几层起，最多 10 */
      delay_until?: number | boolean | null
    }
    /** 只保存，应用不用 */
    effect?: { sticky?: number | null; cooldown?: number | null; delay?: number | null }
  }

  interface GlobalBooksSet {
    /** 现在全局的那几本 */
    ids: string[]
    /** 交给 changes.undo 就能撤销；null 是和原来一样 */
    changeId: string | null
  }

  interface CardBooksSet {
    cardId: string
    /** 现在挂着的那几本 */
    ids: string[]
    /** 交给 changes.undo 就能撤销；null 是和原来一样 */
    changeId: string | null
  }

  // ─── 跨卡片、跨对话 ───

  interface Navigation {
    // @api navigation.cards
    cards(): Promise<CardRow[]>
    // @api navigation.chats
    chats(options?: ChatsOptions | null): Promise<ChatRow[]>
    // @api navigation.recent
    recent(options?: RecentOptions | null): Promise<ChatRow[]>
    // @api navigation.avatar
    avatar(cardId: string): Promise<string | null>
    // @api navigation.current
    current(): Promise<Place>
    // @api navigation.onChange
    onChange(fn: (place: Place) => void): Stop
    // @api navigation.openChat
    openChat(chatId: string): Promise<true>
    // @api navigation.openCard
    openCard(cardId: string): Promise<true>
  }

  interface CardRow {
    /** 列表最后有一项 'direct'，是「直连对话」，不是角色卡 */
    id: string
    name: string
    /** 分组的名字，没有分组是空的 */
    group: string
    favorite: boolean
    pinned: boolean
  }

  interface ChatRow {
    id: string
    /** 直连对话的是 'direct' */
    cardId: string
    title: string
    /** 时间，ISO 8601 */
    updatedAt: string
    /** 轮数 */
    turns: number
  }

  interface ChatsOptions {
    /** 只要这张卡的；不写或 null 是全部 */
    cardId?: string | null
  }

  interface RecentOptions {
    /** 最多几条，要写整数，默认 64，最多 512 */
    limit?: number
  }

  /** 现在开着哪里 */
  interface Place {
    /** 直连对话的是 'direct'；null 是还没选卡 */
    cardId: string | null
    /** null 是没开对话 */
    chatId: string | null
  }

  interface Library {
    // @api library.updateCard
    updateCard(cardId: string, change: CardChange): Promise<boolean>
    // @api library.renameChat
    renameChat(chatId: string, title: string): Promise<boolean>
  }

  /** 至少写一项，写了别的会报 INVALID_CHANGE */
  interface CardChange {
    favorite?: boolean
    pinned?: boolean
    /** 分组的名字，只留前 30 字，超过 40 字会报 INVALID_CHANGE；空的是移出分组 */
    group?: string
  }

  // ─── 请求钩子 ───

  interface Transport {
    /** 登记钩子。每个钩子每次最多 1500 毫秒，一轮里所有插件合计最多 3000 毫秒；抛错、超时、返回的格式不对，这一次就跳过 */
    register(hooks: TransportHooks): void
  }

  interface TransportHooks {
    /** 小的先跑，默认 100 */
    priority?: number
    /** 发给模型之前。返回要改的部分，不写的不变；null 是不改。只改这一次发出去的那一份 */
    beforeRequest?(ctx: RequestContext): RequestChange | null | void | Promise<RequestChange | null | void>
    /** 整轮写完、存进对话之前。返回新的整段正文，null 是保持原样 */
    afterResponse?(ctx: ResponseContext): string | null | void | Promise<string | null | void>
    /** 回复断了、停在半句、是空的或出错时。每轮最多补救 2 次，每次都照常计费 */
    onInterrupted?(ctx: InterruptedContext): Rescue | null | void | Promise<Rescue | null | void>
  }

  interface HookMeta {
    chatId: string
    /** continue 是接着写的那几次 */
    turnKind: 'story' | 'continue'
    /** 第几次请求，从 0 数；每补救一次加 1 */
    attempt: number
    /** 接口的格式，如 openai-completions、anthropic-messages */
    providerApi: string
    modelId: string
    stream: boolean
    /** 这一轮有应用自带的工具，插件给的 tools 用不上 */
    hasExternalTools: boolean
    /** 继续生成：正文里带着前面原有的那段 */
    isContinue: boolean
    /** 上一次补救时你给的值，没有是 null */
    rescueContext: any
  }

  /** 每个钩子的 ctx 上都有的两个只读函数 */
  interface HookReads {
    /** 这个插件的 localStorage，每轮开始时读一次；没有是 null */
    getStorage(key: string): string | null
    /** 这段对话的分批存储；没有是 null */
    getChatStorage(key: string): string | null
  }

  interface RequestContext extends HookReads {
    meta: HookMeta
    system: string
    messages: RequestMessage[]
    options: { stream: boolean; maxTokens: number | null; thinkingOff: boolean; effort: string | null }
    /** 声明了 system 才有。userIndex 是玩家这一轮的话在 messages 里的下标，-1 是无法确定 */
    memoryLineage?: { native: boolean; path: string[]; floors: [user: number, assistant: number][]; first: number; nativeTurns: number[]; userIndex: number; [key: string]: any }
  }

  interface RequestMessage {
    role: 'system' | 'user' | 'assistant' | 'tool'
    /** 文字，或者内容片段。tool 消息没有，带 calls 的 assistant 可以没有 */
    content?: any
    /** 模型叫的工具，只有 assistant 有 */
    calls?: { id: string; name: string; input: any }[]
    /** 工具的结果，只有 tool 有 */
    results?: { id: string; text: string; ok?: boolean }[]
    /** 玩家发的图（4.0.0 起），没有图就没有这一项；id 只在这一次请求里有效，写 [] 是去掉图 */
    pictures?: { id: string }[]
  }

  interface RequestChange {
    system?: string
    /** 要过检查：角色合法，总长不超过原来的 2 倍加 200,000 字；不合格就当没改 */
    messages?: readonly { role: string; content?: any; calls?: readonly any[]; results?: readonly any[]; pictures?: readonly { id: string }[] }[]
    /** 插件自己的工具，结果从 afterResponse 的 calls 里拿 */
    tools?: readonly { name: string; description?: string; parameters?: any }[]
    toolChoice?: 'auto' | 'none' | 'required' | { name: string } | (string & {})
    options?: { stream?: boolean; thinkingOff?: boolean; effort?: string; [key: string]: any }
    /** 回复里的字面替换 [[从, 到], …]，不是正则；最多 1000 条 */
    streamReplaceRules?: readonly (readonly string[])[]
    /** 这些标签里面不替换 */
    preserveTags?: readonly string[]
    /** 往玩家那条消息里加了几条自己的记忆，0 是没有；声明了 system 才有用 */
    memoryCount?: number
  }

  interface ResponseContext extends HookReads {
    meta: HookMeta
    /** 要存下的整段正文；模型只写了思考时是空字符串（4.0.1 起） */
    text: string
    /** 最后一段请求里，模型叫的插件工具 */
    calls: { id: string; name: string; input: any }[]
    reasoning: string
    stopReason: string | null
  }

  interface InterruptedContext extends HookReads {
    meta: HookMeta
    /** dropped 流断了，halfway 停在半句，empty 空回复，error 出错 */
    kind: 'dropped' | 'halfway' | 'empty' | 'error' | (string & {})
    stopReason: string | null
    /** 已经写出来的部分 */
    partialText: string
    /** 没出错是 null */
    errorType: 'empty' | 'timeout' | 'server' | 'network' | null
    /** 应用自己写的一句说明，不是供应商的原话 */
    errorMessage: string
    providerStatus: number | null
  }

  interface Rescue {
    /** none 照旧，continue 接着 partialText 写，retry 清掉半截重发 */
    action: 'none' | 'continue' | 'retry' | (string & {})
    /** 给模型的续写说明，只用在 continue；不写就用应用自己的 */
    nudge?: string
    /** 下一次 beforeRequest 从 meta.rescueContext 读到，转成 JSON 最多 16 KB */
    rescueContext?: any
  }

  // ─── 后台任务 ───

  interface Background {
    /**
     * 登记一个任务：在服务器上插件自己的沙盒里跑，页面关着也跑，应用要开着。everyTurns 和 idleMinutes 至少写一个。
     * 写错了会抛 TypeError，这段脚本不加载
     */
    register(task: BackgroundTask): void
  }

  interface BackgroundTask {
    /** 英文字母开头，字母、数字、_、-，最多 40 个字符；同一个插件里不能重复 */
    id: string
    /** 给玩家看的名字，40 字以内 */
    title?: string
    /** 每几轮跑一次，1 到 1000 的整数 */
    everyTurns?: number
    /** 玩家停下来几分钟后跑，1 到 120 的整数 */
    idleMinutes?: number
    /** 异步调用都要 await：返回以后没等的请求会停下。一次运行最多 10 分钟 */
    run(ctx: BackgroundContext): any
  }

  interface BackgroundContext {
    /** 任务的 id */
    task: string
    /** manual 是玩家点了「现在跑一次」 */
    reason: 'turns' | 'idle' | 'manual' | (string & {})
    chatId: string
    /** 开始时最新的那条回复 */
    nodeId: string
    /** 这是故事的第几轮 */
    turn: number
    /** 这条分支上，上次做完时是第几轮；没有是 0 */
    lastTurn: number
    /** 这个插件的 localStorage，只读；没有是 null */
    getStorage(key: string): string | null
  }

  // ─── 悬浮页 ───

  interface Overlay {
    /** 每次打开时调用 */
    onOpen(fn: () => void): Stop
    onClose(fn: () => void): Stop
    close(): Promise<any>
    /** 收起成侧边的小标签 */
    minimize(): Promise<any>
    preferences: {
      /** 这个插件在本机的悬浮页偏好，没存过是空对象 */
      get(): Promise<any>
      /** 整个换掉，转成 JSON 最多 16 KiB */
      set(preferences: object): Promise<any>
    }
  }
}

/** CicaTavern 自己的接口。在 SillyTavern 里没有它：写成 window.CicaTavern?.sheet?.() 这样，两边都能用 */
declare const CicaTavern: Cica.Api

interface Window {
  /** 在 SillyTavern 里没有 */
  CicaTavern?: Cica.Api
}

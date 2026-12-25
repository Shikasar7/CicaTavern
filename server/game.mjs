// 游戏规则: a card's rule book, cards/<id>/game.json. How far the rules go and how the player starts
// (web/shared/game/sheet.js); every chat with the card shares it. Off until the player turns it on.
// And what a turn tells the model of them: never the frozen prefix, so turning them on or off costs no
// cache. Each turn's message stays in the history as sent, so the rules go only when the turns the
// model will read no longer hold a copy, and the sheet only when it has changed.
import { randomBytes } from 'node:crypto'
import { copyFile, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { imageKind } from './appearance.mjs'
import { replyMarks, sparMark } from '../web/shared/game/marks.js'
import { AID_BONUS, ATTRIBUTES, ATTRIBUTE_POINTS, AVERAGE, DEFAULT_WORDS, EFFECTS, STRENGTHS, WORD_KEYS, applyOps, attributeNames, cleanKit, cleanRulebook, fieldedOf, joinedByTable, keptSheet, kitBook, rulesOn, sanityWord, settleReply, sheetOf, sheetOnPath, untouchedMarks, wordFor, wornOnArrival } from '../web/shared/game/sheet.js'
import { cleanGear, foeAddsAsk, formsAsk, gearAsk, gearSortAsk, modulesAsk, perksAsk, skillsAsk } from '../web/shared/game/growth.js'
import { natureOf, talentOf } from '../web/shared/game/raise.js'
import { cleanFoeAdds, holdWords } from '../web/shared/game/battle.js'
import { INSIGHT_NEEDS } from '../web/shared/game/guard.js'
import { BINDABLE, fitsField } from '../web/shared/game/bindings.js'
import { holdsAsk } from '../web/shared/game/plight.js'
import { heroesOn, swapWrites, switchedTo } from '../web/shared/game/heroes.js'
import { randomFrom, seedOf } from '../web/shared/game/dice.js'
import { TIER_TABLE, cleanPick } from '../web/shared/game/start.js'
import { stateTime, storyDay } from '../web/shared/vn.js'
import { httpError, readJsonFile, writeJson } from './store.mjs'
import { msg } from './i18n.mjs'

const RULES_EVERY = 8
// What the helper may bind when it sets a card up: whose the party's table is, is the author's to say (a table of people is easily taken for one).
// 群像's two are the card's own layout, nothing to guess at.
const SUGGESTED = BINDABLE.filter(field => !['party', 'heroes', 'hero'].includes(field))
// Turns without a fight before the next set of choices must offer one, by the card's 战斗频率.
const FIGHT_EVERY = { rare: 8, normal: 4, often: 2 }
const FIGHT_REMINDER = {
  rare: '只在剧情确实需要时放行尾带 【战斗|…】 的选项；',
  normal: '有敌人或冲突时放一个行尾带 【战斗|…】 的选项；',
  often: '这个故事打斗多，多制造冲突，放一个行尾带 【战斗|…】 的选项；',
}
const MAX_FOES_TOLD = 12
const CARD_READ = 6000
const LORE_READ = 2000
const THEMES = ['plain', 'wuxia', 'xianxia', 'fantasy', 'modern', 'scifi', 'horror', 'monster', 'netgame', 'hero', 'apocalypse', 'daily']
// What each is, for the helper: it picks the nearest, and the card's own words go in `words`.
const THEME_WORDS = '通用、武侠、修仙、西幻或奇幻、现代、科幻、克苏鲁或恐怖、怪兽养成（宠物、契约兽、电子伙伴这类伙伴替你打、会进化）、网游或系统流、变身或机甲（hero：平时是普通人，打斗时变身、合体、驾驶机体）、末日求生、日常（几乎不打架）'
const FOE_PICTURE = /^[\w-]{1,64}\.(png|jpg|webp)$/
const PICTURE_TYPES = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' }
const MAX_PICTURE = 12 * 1024 * 1024
const RULES_OPEN = '<游戏规则>'
const SHEET_LINE = /<游戏状态>[\s\S]*?<\/游戏状态>/g
const FIGHT_WORDS = /战斗|开战|开打|打起来|动手|迎战|应战|决一死战/
// Words that may be a blow and may be something else: the model is asked to tell which. No 砍 or 劈 alone: firewood.
const BLOW_WORDS = /[杀斩捅揍宰]|一[剑刀拳掌脚枪箭]|[砍劈刺砸撞轰]向|[砍劈刺砸撞轰]过去|[砍劈刺]了|轰[它他她]|打死|打倒|打晕|打爆|攻击|袭击|偷袭|出手|拔刀|拔剑|拔枪|开枪|开火|了一枪|扣动扳机|扣下扳机|射击|射杀|放箭|射箭|施放|施法|咏唱|念咒|挥动|挥舞|冲上去|冲向|挑战|挑衅|单挑|决斗/
// The rule that says so: a copy from before it was there has to be sent again.
const OWN_ACTIONS = '自己写的行动'
// How life reads in the story, from the most to the least of it.
const LIFE_WORDS = [[0.8, '状态好'], [0.5, '带伤'], [0.25, '伤得不轻'], [0, '快撑不住了']]
// Where a card's lore says how strong people are: read first, it may be far down the book.
const RANK_LORE = /境界|等级|段位|军衔|阶位|位阶/
const MID_RANK = 0.5
const TIER_RESULT = {
  crit: '大成功，超出预期',
  success: '成功',
  close: '险胜：做到了，但付出代价',
  fail: '失败：没做到，局面变了',
}
const TIER_PAYOFF = {
  crit: '这是玩家冒险换来的，给一个远超预期的好处，得到东西就记下来。',
  success: '这是玩家冒险换来的，给一个稳妥做法拿不到的实际好处（线索、物品、先手、信任），得到东西就记下来。',
  close: '写出实实在在的代价。',
  fail: '写出实际的损失：受伤、丢东西，或者局面变糟。伤到会拖累后面的行动就写 【异常】。',
}
const FIGHTS_TOLD = '战斗选项'
// What the model is told of the party, and how a copy of the rules from before there was one is told apart.
const PARTY_TOLD = '【同伴|加入|'
// 【恢复】 for the party: a copy of the rules from before it is told apart by its words.
const PARTY_LIFE_TOLD = '|名字|气力】'
// 入队 on a card whose venue takes people on (shared/sim/house.js partyBar): only its staff, said before and after.
const VENUE_PARTY_TOLD = '的伙计才能入队'
const venuePartyRule = venue => `- 这个故事里只有${venue}${VENUE_PARTY_TOLD}，应用会按${venue}的名单核对。来客、路人、还没留下做事的人想同行，就写成临时搭伴走一程，不写 【同伴|加入】；被请走的、押货在外的、被扣着的也不写。谁留下做事由经营那边定，不由这个标记定。`
const TURNED_WHY = { stranger: venue => `不是${venue}的伙计`, beast: venue => `是${venue}养的活物，不算队伍里的人`, left: () => '已经被请走了', run: () => '押货在外还没回来', held: () => '还被扣着' }
/** What the model is told of those its last reply said joined and the venue would not have (sheet.js joinsTurnedAway). */
export function turnedAwayLine(turned, venue) {
  if (!turned.length) return ''
  const place = venue || '店里'
  return `上一条回复写了 ${turned.map(one => `【同伴|加入|${one.name}】`).join('')}，但${turned.map(one => `${one.name}${(TURNED_WHY[one.why] ?? TURNED_WHY.stranger)(place)}`).join('，')}，没有入队：队伍以游戏状态为准，后文按 TA 只是同行或在场来写，别当成队伍里的人`
}
const PARTY_RULE = `- 和玩家同行、会一起打架的角色组成队伍。有人入队写 ${PARTY_TOLD}名字】，离队写 【同伴|离开|名字】，在故事里受了重伤暂时不能上场写 【同伴|负伤|名字】，养好了写 【同伴|归队|名字】；同伴学到新本事写 【学会|名字|同伴名】。战斗时队伍里的人跟玩家一起上场，由应用决定，不用写谁上场。`
// The party's life outside a fight: what the story does to it is only counted by these marks.
const PARTY_LIFE_RULE = `- 同伴的生命和气力只有标记才算数：故事里同伴受了伤或被治好（医生、灵药、治疗的本事），在标记后面加名字，比如 【受伤|中|名字】 【恢复|重|名字】；只回了气力（这个世界叫魔力、法力的也一样）写 【恢复|中${PARTY_LIFE_TOLD}；完全治好写 【恢复|满|名字】，生命和气力一起回满，玩家和同伴都被治好写 【恢复|满|全队】。只写真被治到的那几个，轻重照治得多彻底来；歇一会儿不算，过夜应用自己会回。正文里写「都回满了」而不写标记，数值不会变。`
const FIGHT_RULES = [
  '- 战斗有两种进入方式，都写 【战斗|敌人×数量:档位】，比如 【战斗|灰狼×2:杂兵|狼王:精英】，敌人写真实的名字，一个的不写数量。档位：杂兵、普通、精英、首领，最多四个敌人。怎么打、谁赢由应用决定，不要写打斗的结果。',
  '  1. 选项：有敌人、对峙、拦路，或者气氛紧张到能动手时，在行动选项里放一个战斗选项，行尾加这个标记，比如 C. 拔刀迎战【战斗|灰狼×2:杂兵】。这种不用结束回复，玩家选了才开打。',
  '  2. 强制：敌人先动手、玩家躲不掉，或者玩家这一轮明确要动手时，先写一两句开打的场面，再写这个标记，然后结束回复，标记后面什么都不写。',
]
// 开局: what the way into a fight gives or costs. Told with the fights; a copy of the rules from before it is told apart by it.
const OPENING_TOLD = '|开局:'
const OPENING_RULE = `- 战斗标记最后可以加一段开局，写玩家这样动手占到的便宜或吃的亏，比如 C. 趁它低头喝水摸到背后【战斗|狼王:精英${OPENING_TOLD}先手、狼王血70】。能写的：先手（敌人第一回合出不了手）、破绽（敌人开场更容易受伤）、强化（我方开场攻击提高）、被偷袭（我方第一回合出不了手）、敌血70（所有敌人开场只剩七成）、名字血60（只是那一个）。有利的最多写两项，血量不低于 25；血量只在敌人开打前已经带伤、中毒或被削弱时写，光是没发现你不算。只在这句行动或眼前的局面确实带来这些时才写：正面硬打不写；同一场战斗的几个选项打法不同，开局也应该不同。`
const AS_THE_STORY_HAS_IT = '按它在故事里的实力写，不要为了让玩家打得过就压低：打不过的敌人也可以出现，玩家可以逃或者想别的办法。'

/** How a foe's strength is written: by the card's ranks, or a word beside the player. */
function strengthRule(ranks, grows) {
  // 成长: a foe met again is as strong as it was, so it has to come back under the name it had.
  const again = grows ? '同一个敌人再次出现时用原来的名字；它比上次明显变强了，才写比上次更强的词。' : ''
  if (ranks.length) return `- 这个世界的等级从低到高是：${ranks.join('、')}。敌人的等级写在档位后面，比如 【战斗|黑衣头目:精英:${ranks[Math.floor(ranks.length * MID_RANK)]}】。${AS_THE_STORY_HAS_IT}`
  return `- 敌人明显比玩家强或弱时，在档位后面写强弱，比如 【战斗|黑衣头目:精英:远强】，从远弱、稍弱、相当、稍强、强、远强里选，不写算相当。${again}${AS_THE_STORY_HAS_IT}`
}

/** What a story that counts 理智 asks: the marks, unless the card keeps it in a variable of its own. */
function sanityRule(bound) {
  const marks = bound.includes('sanity') ? '' : '玩家目睹超出常理的恐怖、读到禁忌的知识、直面不可名状之物时写 【理智|轻】（轻、中、重），真正平复下来写 【理智|回复|轻】。'
  return `- 这个故事有理智。${marks}理智动摇时把幻觉和不可靠的感知写进故事；玩家有「疯狂」异常时写他失控的言行。`
}

/** The attributes as this card calls them, in a line: what the rules tell the model, and how a copy of them from before a rename is told apart. */
const attributesLine = words => `属性：${ATTRIBUTES.map(item => wordFor({ words }, item.id)).join('、')}`

// 形态: told to a story whose party has some. The opening words are how a copy of the rules is known to have them.
const FORMS_TOLD = '队伍里有人会变'
const formsRule = (forms, words) => `- ${FORMS_TOLD}成别的${wordFor({ words }, 'form')}（${forms.chains.join('；')}）。剧情里有人确实${wordFor({ words }, 'evolve')}了、或者变回去了，写 【进化|谁|${wordFor({ words }, 'form')}名】，玩家自己的写 【进化|${wordFor({ words }, 'form')}名】，名字只能用上面列出的。这是大事，不要随便给；条件到了的玩家会自己在游戏菜单里${wordFor({ words }, 'evolve')}，那时 <本轮操作> 会告诉你，不用再写标记。${forms.story?.length ? `${forms.story.join('、')}没有条件可达，只能由你在故事里给：到了真正的转折点（生死关头挺身而出、长久相处后的觉醒、关键的约定达成）就写标记给出去，不要一直拖着。` : ''}叙述里按各人现在的${wordFor({ words }, 'form')}来写外貌和本事。`

// 指挥 and 收服: told to a story whose card has them.
const LEAD_TOLD = '玩家自己不上场'
const leadRule = words => `- ${LEAD_TOLD}：打起来是${wordFor({ words }, 'party')}里的同伴在打，玩家在后面指挥、递东西、喊撤。叙述战斗前后时照这个写，不要写玩家亲自动手；同伴都倒下才算输，玩家本人不会在战斗里受伤。`
const TAME_TOLD = '打赢以后可以收服'
const TAME_RULE = `- ${TAME_TOLD}：玩家在战斗结束时可以试着把打倒的敌人（首领仅限卡片明确允许的对象，切磋不可收服）收为同伴，成不成由应用掷骰决定，<战斗结果> 会告诉你。收服成功的已经入队，不用再写 【同伴|加入】；你也不要自己写谁被收服了。`

// 群像 (plans/30): told to a story with more than one hero. The words are how a copy of the rules is known to have it.
const HEROES_TOLD = '群像故事'
const HEROES_RULE = `- 这是${HEROES_TOLD}：玩家轮流扮演几位主角，游戏状态里的「视角」写着现在扮的是谁，这些规则里的「玩家」就是这一位，数值和背包也是这一位的。不在一处的主角这一轮不出场，不要替他们行动。一条线告一段落、该换到另一位时，可以在正文最后写 【视角|切换|名号】，一般由玩家自己切换，切过以后 <本轮操作> 会告诉你。两位主角走到一处、决定同行时写 【同伴|加入|名号】，分开各走各的写 【同伴|离开|名号】。`

function rulesBlock(pausing, bound, fights, foes, ranks, sanity, party, words = {}, grows = false, forms = null, lead = false, tame = false, heroes = false, venueParty = '') {
  const grace = wordFor({ words }, 'grace')
  const mind = wordFor({ words }, 'mind')
  const stop = pausing
    ? ['- 玩家的行动结果不确定、失败有后果时才要检定：写到 【检定|属性|DC数字】 就结束回复，标记后面什么都不写，包括状态和选项；这一条的变量更新留到下一条一起写。']
    : []
  return [
    RULES_OPEN,
    '这个故事带规则，数值由应用计算，你只写故事。',
    ...stop,
    ...(fights ? [...FIGHT_RULES, OPENING_RULE, strengthRule(ranks, grows)] : []),
    ...(fights && foes.length ? [`- 这个世界常见的敌人：${foes.slice(0, MAX_FOES_TOLD).join('、')}。写到其中的哪一种就照抄这个名字，几个一起上写数量（${foes[0]}×2），不要改叫法或给名字加编号。`] : []),
    ...(fights && party ? [PARTY_RULE, PARTY_LIFE_RULE, ...(venueParty ? [venuePartyRule(venueParty)] : [])] : []),
    `- 行动选项：每组挑 1 到 2 个有风险的，在那一行末尾加 【检定|属性|DC数字】，比如 B. 翻过断崖【检定|${grace}|DC12】。这种不用结束回复，其余的不加，不要每个都加。`,
    `- 检定可以带上物品，写背包里的名字：帮得上忙的写在后面，比如 B. 用绳索翻过断崖【检定|${grace}|DC12|绳索】，有它加 ${AID_BONUS} 点；非它不可的写需要，比如 【检定|${mind}|DC12|需要:铜钥匙】，没有就做不到。`,
    '- 带检定的选项是冒险：成功要比不带检定的明显拿到更多（线索、物品、先手、信任），失败要付出代价。不带检定的一定做得到，但只推进一小步，没有额外好处。写选项时让这个差别看得出来。',
    `- ${attributesLine(words)}。DC：8 容易，12 一般，16 困难，20 极难。`,
    `- ${OWN_ACTIONS}：玩家可以不选选项，自己写。他用到游戏状态里没有的东西（打火、纸笔这类随身小物不算），或者要做超出本事的事（一句话秒杀强敌、凭空得到宝物、跳过过程直接成功），不要照做：写他摸了个空或者没成，局面照样往前走，再在行动选项里给能走的路。合理的行动照常写。`,
    '- 贵重的东西（稀有的装备、秘传的本事、大笔钱财）不白给：要经过检定、战斗，或者付出代价才能得到。',
    '- 这些规则里的例子只是格式，名字换成这个故事里的东西。',
    '- 游戏状态是写给你看的：故事里不写这些数字，角色也不知道玩家的数值和背包里有什么，除非亲眼看见。玩家伤重时把伤势写进动作里。',
    ...(sanity ? [sanityRule(bound)] : []),
    ...(forms ? [formsRule(forms, words)] : []),
    ...(fights && lead ? [leadRule(words)] : []),
    ...(fights && tame ? [TAME_RULE] : []),
    ...(heroes ? [HEROES_RULE] : []),
    `- ${marksLine(bound, ranks, grace)}。这些标记玩家看不到。`,
    '- 收到 <本轮操作> 时，那些变化已经算过了，不用再写标记。',
    `- 收到 <检定结果>${fights ? ' 或 <战斗结果>' : ''} 时按它写，不要改写成败。失败也要让故事往前走：受伤、暴露、错过机会，不要写成什么都没发生。`,
    '</游戏规则>',
  ].join('\n')
}

/** The marks the model is asked for: a field the card keeps itself has its own rules. */
function marksLine(bound, ranks, grace = wordFor({}, 'grace')) {
  return [
    bound.includes('things') ? '' : '玩家得到或失去东西时写 【获得|物品×数量】 【失去|物品×数量】，玩家自己写了用掉东西时也用 【失去】 记下',
    bound.includes('quests') ? '' : '玩家答应别人的事、接下的委托都算任务，用 【任务|新|标题|一句话】 【任务|完成|标题】 【任务|失败|标题】',
    bound.includes('life') ? '' : '故事里受伤或恢复用 【受伤|轻】 【恢复|轻】（轻、中、重，完全治好写满）',
    '学到新本事用 【学会|名字】',
    `玩家受了会拖累后面行动的伤或异常时写 【异常|名字|属性|轻】（轻、中、重），比如 【异常|扭伤左脚|${grace}|中】，影响所有行动就不写属性；好了写 【异常|解除|名字】`,
    ranks.length && !bound.includes('level') && !bound.includes('rank') ? '玩家在故事里确实升到更高的等级时写 【晋升|等级】，一次只升一阶，不要随便给' : '',
  ].filter(Boolean).join('；')
}

/** What is holding the player back, for the model, in the card's words: 扭伤左脚（灵巧，还有 3 天）. */
function ailsLine(sheet, words = {}) {
  const statName = id => (ATTRIBUTES.some(item => item.id === id) ? wordFor({ words }, id) : '所有行动')
  return (sheet.conditions ?? []).map(item => `${item.name}（${statName(item.stat)}，${item.stacks ? `第${item.stacks}层，` : ''}还有 ${item.days} 天）`).join('、')
}

/** 印记 (plans/29), for the model: how deep, and the marks that are its to write. */
function brandsLine(sheet) {
  const brands = (sheet.brands ?? []).filter(item => item.layers > 0)
  if (!brands.length) return ''
  return `印记：${brands.map(item => `${item.name} ${item.layers} 层`).join('、')}（不会自己消退。玩家自己主动迎合、求败，或者主动去找留下它的人时写 【印记|沉沦|名字】；剧情里真的净化掉一层时写 【印记|淡去|名字】；被动的不算）`
}

/** 领悟 (plans/38), for the model: how far each 擒技 is learned, and the mark that is its to write. */
function insightLine(sheet) {
  const insight = Object.entries(sheet.insight ?? {}).filter(([, points]) => points > 0)
  if (!insight.length) return ''
  return `领悟：${insight.map(([name, points]) => (points >= INSIGHT_NEEDS ? `${name}（已学会以彼之道）` : `${name} ${points}/${INSIGHT_NEEDS}`)).join('、')}（剧情里有人把擒技教给玩家、玩家看了对方的秘籍时写 【领悟|擒技名|点数】，点数 1–10）`
}

/** The party, for the model: who fights beside the player, and who is with them but not in it. */
function partyLine(sheet, words) {
  const fielded = fieldedOf(sheet)
  // 养成: each has a level of its own, and some may be kept apart from the party.
  const level = member => (member.raised ? `${member.level} 级，` : '')
  const box = (sheet.box ?? []).map(member => member.name)
  return [...(sheet.party ?? []).map(member => {
    if (member.hurt) return `${member.name}（${level(member)}负伤）`
    if (!fielded.includes(member)) return `${member.name}（${level(member)}待命）`
    return `${member.name}（${level(member)}${wordFor({ words }, 'life')} ${member.life}/${member.maxLife}）`
  }), ...(box.length ? [`寄养着、不在身边的：${box.join('、')}`] : [])].join('、')
}

/** 群像: who the player is now, and where the others are: 视角：玩家现在扮演林青；其他主角：苏晚（同行）、顾长安（不在一处：云渡集、云阙）. */
function heroesLine(heroes) {
  if (!heroes) return ''
  const others = heroes.others.map(one => `${one.name}（${one.together ? '同行' : `不在一处${one.where.length ? `：${one.where.join('、')}` : ''}`}）`)
  return `视角：玩家现在扮演${heroes.now}${others.length ? `；其他主角：${others.join('、')}` : ''}`
}

function sheetLine(sheet, rank, words = {}, perks = [], gear = [], forms = null, heroes = null) {
  const things = sheet.things.map(thing => (thing.count > 1 ? `${thing.name}×${thing.count}` : thing.name)).join('、')
  const party = partyLine(sheet, words)
  const quests = sheet.quests.filter(quest => quest.status === 'new').map(quest => quest.title).join('、')
  const ails = ailsLine(sheet, words)
  const parts = [
    heroesLine(heroes),
    `${wordFor({ words }, 'life')} ${sheet.life}/${sheet.maxLife}（${LIFE_WORDS.find(([share]) => sheet.life >= sheet.maxLife * share)[1]}）`,
    sheet.sanity === undefined ? '' : `理智 ${sheet.sanity}/${sheet.maxSanity}（${sanityWord(sheet)}）`,
    rank ? `等级：${rank}` : '',
    ATTRIBUTES.map(item => `${wordFor({ words }, item.id)} ${sheet.attributes[item.id]}`).join('、'),
    ails ? `异常：${ails}` : '',
    brandsLine(sheet),
    insightLine(sheet),
    // 天赋 by name only: what they do is the rules' to count, the story's to show.
    perks.length ? `${wordFor({ words }, 'perk')}：${perks.join('、')}（已经练成的本事，叙述里可以体现）` : '',
    gear.length ? `装备着：${gear.join('、')}` : '',
    forms ? `${wordFor({ words }, 'form')}：${forms.now.join('、')}` : '',
    things ? `物品：${things}` : '',
    party ? `${wordFor({ words }, 'party')}：${party}` : '',
    quests ? `进行中的任务：${quests}` : '',
  ]
  return `<游戏状态>${parts.filter(Boolean).join('；')}</游戏状态>`
}

function checkBlock(result) {
  const sign = result.modifier < 0 ? '−' : '+'
  const bag = result.lacks ? `，缺${result.lacks}，做不到` : result.aid ? `，用上了${result.aid.name}` : ''
  return `<检定结果>\n${result.stat || '这次'}检定（DC${result.dc}）：掷出 ${result.roll}，修正 ${sign}${Math.abs(result.modifier)}，合计 ${result.total}${bag}，${TIER_RESULT[result.tier]}。按这个结果写下去，${TIER_PAYOFF[result.tier]}\n</检定结果>`
}

// What a fight that was won should leave in the story, by how much it took (encounter.js worthOf): a fight is a turn
// of the player's time, and one that changes nothing but the numbers was not worth having.
const SPOILS = {
  small: '这一仗不费力：可以顺手写一件小的战利品，或者一句旁人的反应，没有也行，不要小题大做。',
  fair: '这一仗赢得不轻松，要写出它换来了什么，至少一样：一件用得上的战利品、一条线索或情报、在场的人对玩家态度的变化、一条原先走不通的路。',
  great: '这是一场大胜，要写得有分量：一件像样的战利品，再加至少一样会影响后面故事的东西：关键的情报或真相、传开的名声、欠下的人情或结下的仇、新的去处。在场的同伴和旁人要有反应。',
}
const SPOILS_KEPT = '玩家得到的东西照常记下，不要只在正文里提。'

const BATTLE_ENDS = {
  won: '胜利',
  fled: '玩家逃脱了',
  // 生命 goes in the card's word for it (battleBlock).
  lost: '战败，玩家没有死，生命只剩一点',
}

/** 养成: how one caught stands, in words the story can use. Its rank is said first: that is what a card's own table asks for. */
function caughtWords({ rank, type, level, nature, talent }) {
  if (!level) return ''
  const own = natureOf(nature)?.name
  return `它是${rank ? `${rank}，` : ''}${type ? `${type}系，` : ''}${level} 级${own ? `，性格${own}` : ''}${talentOf(talent) ? `，资质${talentOf(talent).name}` : ''}${rank ? `；变量里记它的阶位和属性照这里写` : ''}。`
}

// 缠斗 (plans/29): how each one ended, in the story's words.
const HOLD_ENDS = { escape: '玩家挣脱了', fall: '玩家沦陷了', subdue: '把对方降服了', broke: '对方挣脱了', down: '对方倒下了，缠斗就此结束', out: '玩家倒下了，对方松了手', rescued: '同伴打破了对方的护体，把玩家救了出来', '': '' }
const LAYERS = ['', '一', '二', '三']
// 护体与压制 (plans/38): a 起手 that came to nothing, how a 压制 ended, and what a 降服 by each 压制技 comes to.
const STOPPED = { broken: '护体被打破、踉跄了一下', stun: '被打晕', interrupt: '被打断', sealed: '被封了穴' }
const PIN_ENDS = { subdue: '把对方降服了', free: '对方回过气来挣开了', heavy: '对方血还多，降服不成，玩家改成一记重击把它打开', broke: '没压住，对方挣开了', down: '对方倒下了', '': '还没分出结果' }
const PIN_SUBDUED = {
  weaken: '卸了力、认输，可以问话套情报',
  disarm: '兵器被缴、认输',
  bind: '被缚住，可以押走交给官府或宗门',
  sealMoves: '穴道被封、武功被废',
  drain: '被吸走了一部分修为（玩家有所进益）',
  turn: '倒戈，临走反手打了它的同伴一下，站到了玩家这边',
  counter: '兵器被震断',
  mirror: '被玩家以彼之道反制住',
}

/** What the 缠斗 of a fight were, for the model to write from: each one, how deep, how it ended, and what it left. */
function holdLines(battle) {
  if (!battle.holds?.length && !battle.pinned?.length) return []
  const kind = item => holdWords(item.kind, battle.plain).name
  return [
    ...(battle.holds ?? []).map(item => (item.end === 'stopped'
      ? `${item.by}起手要出「${item.name}」，${STOPPED[item.why] ?? '被打断'}，没出成。`
      : item.pin
      ? `压制：${item.to}护体被破，玩家用压制技「${item.name}」压住它${item.depth ? `，压到第${LAYERS[item.depth]}层` : ''}，${PIN_ENDS[item.end] ?? PIN_ENDS['']}。`
      : item.to
      ? `缠斗：玩家用「${item.name}」（${kind(item)}）制住了${item.to}，进到第${LAYERS[item.depth]}层，${HOLD_ENDS[item.end] || '还没分出结果'}。`
      : `缠斗：${item.by}用「${item.name}」（${kind(item)}）缠住了玩家，进到第${LAYERS[item.depth]}层，${HOLD_ENDS[item.end] || '还没分出结果'}。${item.say ? `这一层的样子：${item.say.replace(/\{\{user\}\}/gi, '玩家')}` : ''}`)),
    battle.gave ? `其中玩家有 ${battle.gave} 次自己放弃了挣扎，是主动迎合，写出来。` : '',
    // 切磋: it stopped there, and left nothing.
    battle.fell ? (battle.spar ? '玩家在第三层沦陷，这场切磋输了：写出这一幕，但切磋点到为止，事后不留处境、印记或伤势。' : `玩家在第三层沦陷，这一仗输了：写出沉沦的这一幕，之后玩家带着「${battle.fell.after}」（已经记进异常，不用再写标记）。`) : '',
    battle.brand ? `这一败在玩家身上留下的「${battle.brand}」又深了一层（不会自己消退），后文可以让人看出来。` : '',
    battle.subdued?.length ? `被玩家降服的：${battle.subdued.join('、')}。写出对方认输、被制住的样子；问话、收为同伴还是放走，看玩家接下来怎么选。` : '',
    ...(battle.pinned ?? []).map(item => `${item.foe}被「${item.name}」降服：${PIN_SUBDUED[item.effect] ?? '认输'}${item.mirror ? `（用的是从「${item.mirror}」悟来的以彼之道）` : ''}。`),
    battle.insight ? `玩家在这一仗里对${Object.keys(battle.insight).map(name => `「${name}」`).join('、')}有所领悟（进度已经记下，不用写标记）。` : '',
    battle.plain ? '缠斗按不带情色的写法写：压制、点穴、缴械、受制于人，不写身体上的亲密。' : '',
  ]
}

// 切磋 (encounter.js sparResult): how it ended, and what it was worth that day.
const SPAR_ENDS = { won: '玩家赢了', lost: '玩家输了', fled: '玩家先收了手' }
const SPAR_WORTH = {
  first: '这是今天第一场切磋，玩家从中有所长进（经验已经算过）。',
  again: '今天已经切磋过了，这一场不再长经验：可以让对手或旁人提一句今天就到这里。',
  plain: '',
}

/** A 切磋 as the model is told it: a bout between friends that stopped short and left nothing behind. */
function sparBlock(battle) {
  if (battle.over === 'story') return `<战斗结果>\n玩家和${battle.foes}没有切磋下去，这一段由你按剧情写，气氛照旧友好。\n</战斗结果>`
  const used = Object.entries(battle.used).map(([name, count]) => (count > 1 ? `${name} ×${count}` : name)).join('、')
  const lines = [
    `这是一场切磋，点到为止：${SPAR_ENDS[battle.over]}，${battle.rounds} 回合。对手：${battle.foes}。`,
    battle.commanded ? '玩家在后面指挥，没有亲自动手。' : battle.skills.length ? `玩家用过 ${battle.skills.join('、')}。` : '',
    used ? `用掉 ${used}。` : '',
    battle.party?.length ? `一起上场的同伴：${battle.party.map(member => member.name).join('、')}。` : '',
    ...holdLines(battle),
    battle.resonance || '',
    SPAR_WORTH[battle.spar] ?? '',
    '切磋只是过招，收手时双方都没有真的受伤，也没有留下任何后果（伤势、处境、印记都没有），玩家的状态和切磋前一样。写收手的那一刻和之后的气氛：互相点评、看出对方的长短、交情更近一步。不要写战利品，不要写谁被俘、重伤或结下仇怨。',
    '数值已结算，不要改写胜负。从收手这一刻接着写，不用逐回合复述。',
  ]
  return `<战斗结果>\n${lines.filter(Boolean).join('\n')}\n</战斗结果>`
}

function battleBlock(battle, words = {}) {
  if (battle.spar) return sparBlock(battle)
  const life = wordFor({ words }, 'life')
  // One the player could not have won: how they come out of it is the story's, but not as the winner.
  if (battle.over === 'story' && battle.beyond) return `<战斗结果>\n玩家没有硬打（${battle.foes}）。对手比玩家强得多，硬打赢不了：这一段由你按剧情写，玩家是脱身了、被放过了、被擒了，还是付出了什么代价，你来决定，但不要写成玩家打赢了。\n</战斗结果>`
  if (battle.over === 'story') return `<战斗结果>\n玩家不走战斗（${battle.foes}），这一段由你按剧情写，怎么收场你决定。\n</战斗结果>`
  const used = Object.entries(battle.used).map(([name, count]) => (count > 1 ? `${name} ×${count}` : name)).join('、')
  const lines = [
    `${BATTLE_ENDS[battle.over].replace('生命', life)}，${battle.rounds} 回合。敌人：${battle.foes}${battle.downed ? `，击败了 ${battle.downed}` : ''}。`,
    battle.commanded ? `玩家在后面指挥，没有亲自动手，也没有挨打${used ? `；用掉 ${used}` : ''}。` : `玩家：${life} ${battle.life}/${battle.maxLife}${used ? `，用掉 ${used}` : ''}${battle.skills.length ? `，用过 ${battle.skills.join('、')}` : ''}。`,
    battle.party?.length ? `同伴：${battle.party.map(member => `${member.name} ${life} ${member.life}/${member.maxLife}${member.skills.length ? `，用过 ${member.skills.join('、')}` : ''}${member.fell ? '，被打倒过' : ''}`).join('；')}。` : '',
    battle.party?.some(member => member.fell) ? '被打倒过的同伴受了伤，后文要写到。' : '',
    battle.resonance || '',
    battle.rallied ? '玩家被打倒后硬撑着站了起来，透支了身体，接下来几天都虚弱。' : '',
    battle.tame ? (battle.tame.ok ? `玩家${battle.tame.lure ? `用${battle.tame.lure}` : ''}收服了${battle.tame.name}：${battle.tame.housed ? `没有进队伍，留在${battle.tame.venue || '店里'}做事${battle.tame.housed === battle.tame.name ? '' : `，真名叫${battle.tame.housed}`}，不要写 【同伴】 标记。` : '它从此跟着玩家，已经入队，不用再写 【同伴】 标记。'}${caughtWords(battle.tame)}写出它服气、认主或被说动的那一刻。` : `玩家${battle.tame.lure ? `用了${battle.tame.lure}，` : ''}想收服${battle.tame.name}，没有成：它挣脱跑了，或者宁死不从，你来写。不要写成收服成功。`) : '',
    // 形态: a fight worth the name that was won is where the story may give a form that nothing else can bring.
    battle.over === 'won' && battle.worth && battle.worth !== 'small' && battle.story?.length ? `这一仗是个转折点：${battle.story.join('、')}只能由剧情给，如果这一仗里它拼了命、或者和玩家的心意通了，就在这一轮让它成真，并写上 【进化】 标记；觉得还不到时候就不写。` : '',
    battle.shifted?.length ? `这一战里${battle.shifted.map(item => `${item.who ?? '玩家'}临时变成了${item.form}`).join('，')}，打完就变回原样了：写出这一下的变化，但不要写成从此就是那个${wordFor({ words }, 'form')}。` : '',
    // What was cured in the fight is gone from the status line; said here too, or the story goes on limping.
    battle.cured?.length ? `战斗里玩家解除了：${battle.cured.join('、')}。它已经好了，后文不要再写玩家受它影响。` : '',
    battle.shock ? '这样的敌人超出了玩家的理解，理智已经扣过了，不用再写 【理智】。' : '',
    ...holdLines(battle),
    battle.over === 'lost' ? '写战败的后果：受伤、被俘、被救、失去东西都可以，故事接着走，不算结束。' : battle.over === 'won' ? `${SPOILS[battle.worth] ?? SPOILS.small}${battle.worth && battle.worth !== 'small' ? SPOILS_KEPT : ''}` : '玩家脱身了，敌人还在：写这次交手让玩家知道了什么（对方的路数、弱点、来历），或者之后会有什么麻烦找上门。伤已经算过了，不要再给玩家加新的异常。',
    '数值已结算，不要再改这些数值，不要改写胜负。从战斗结束这一刻接着写，不用逐回合复述。',
  ]
  return `<战斗结果>\n${lines.filter(Boolean).join('\n')}\n</战斗结果>`
}

/** How many turns the story has gone without a fight, of those the model will read. */
function turnsSinceFight(turns) {
  const own = turns.filter(node => node.role === 'user')
  const last = own.findLastIndex(node => node.battle)
  return own.length - 1 - last
}

/** A foe for the story to bring on: drawn here, as a model left to itself brings the same one every time. Not the ones it has just fought. */
function foeToBring(foes, turns, spot) {
  const fought = turns.findLast(node => node.battle)?.battle.foes ?? ''
  const fresh = foes.filter(name => !fought.includes(name))
  const list = fresh.length ? fresh : foes
  return list.length ? list[Math.floor(randomFrom(seedOf('foe', spot))() * list.length)] : ''
}

/** What this one turn asks of the model beyond the rules. */
// The mark with what goes in it said, and an example: the format alone (敌人×数量:档位) was copied as it is.
const FIGHT_MARK = '【战斗|对手的名字×人数:档位】（比如 【战斗|楚子苓:普通】、【战斗|灰狼×2:杂兵|狼王:精英】，写真实的名字，一个人不用写×1）'

function turnAsks({ fights, fightRate, foes, wantsFight, mayFight, own, safe, battle, spot, spar }, turns) {
  const asks = []
  // 切磋 asked for from the card's page (CicaTavern.spar): the server puts the mark on if the reply leaves it out.
  if (spar) asks.push(`玩家想找${spar}切磋一场，点到为止：先写一两句双方见礼、摆开架势的场面，再写 ${sparMark(spar)} 结束回复，标记后面什么都不写，不要自己写切磋的过程和结果。`)
  else if (wantsFight) asks.push(`玩家这一轮要动手：先写一两句开打的场面，再写 ${FIGHT_MARK} 结束回复，不要自己写打斗的过程和结果。`)
  else if (mayFight) asks.push(`如果玩家这一轮是在对人动手：先写一两句开打的场面，再写 ${FIGHT_MARK} 结束回复，不要自己写打斗的过程和结果。不是的话这条作废，也不要为此安排敌人。`)
  else if (fights && !battle && turnsSinceFight(turns) >= FIGHT_EVERY[fightRate]) {
    const foe = foeToBring(foes, turns, spot)
    asks.push(`已经好几轮没有打斗了，这一轮的行动选项里放一个战斗选项，行尾加 ${FIGHT_MARK}${foe ? `，敌人可以是${foe}` : ''}。如果现在在室内、安全的地方，或者是亲密、平静的场面，这条作废：不放战斗选项，也不要安排敌人或动静打断。`)
  }
  if (own) asks.push(`这一轮是玩家${OWN_ACTIONS}：他写的是想做什么，结果由你定。手上没有的东西拿不出来（打火、纸笔这类随身小物不算），做不到的事做不到，他写的收获不算数。合理的照常写。`)
  if (safe) asks.push('玩家选了不用掷骰的稳妥做法：顺利做到，但不要给线索、物品这类额外好处，那是冒险才有的。')
  return asks.length ? `<本轮要求>${asks.join('')}</本轮要求>` : ''
}

/** What a model forgets to write down: the questions it answers before it stops. A field the card keeps itself is the card's. */
function lookBack(bound, sheet) {
  const asks = [bound.includes('things') ? '' : '玩家得到或失去了什么', bound.includes('life') ? '' : '受伤没有', sheet.sanity === undefined || bound.includes('sanity') ? '' : '理智受到冲击没有', bound.includes('quests') ? '' : '答应或办成了什么事', sheet.conditions?.length ? '身上的异常好了没有' : ''].filter(Boolean)
  return asks.length ? `写完正文看一眼：${asks.join('、')}。有就在选项前单独一行写标记，比如 【获得|钱袋】。` : ''
}

/**
 * What this turn's message says of the rules. → { text, reminder }
 * @param rules - { sheet, rank, ranks, pausing, fights, fightRate, foes, check, battle, lines, bound, wantsFight, mayFight, own, safe, spot } (engine.mjs gameTurn).
 * @param turns - the turns the model will read: from the latest compaction, hidden ones left out.
 */
export function gamePrompt({ sheet, rank = '', ranks = [], pausing, fights = false, fightRate = 'normal', foes = [], check, battle = null, lines = [], bound = [], wantsFight = false, mayFight = false, own = false, safe = false, spot = '', companions = false, words = {}, perks = [], grows = false, gear = [], forms = null, lead = false, tame = false, plain = false, spar = '', heroes = null, venueParty = '' }, turns) {
  // A party is told of where there are fights for it: the card has companions, or someone has joined.
  const sent = turns.filter(node => node.role === 'user').map(node => node.prompt ?? '')
  // A copy from before fights were on, or before they could be on a choice, says nothing of them.
  const party = fights && (companions || (sheet.party?.length ?? 0) > 0)
  const haveRules = sent.slice(-RULES_EVERY).some(prompt => prompt.includes(RULES_OPEN) && prompt.includes(OWN_ACTIONS) && (!fights || (prompt.includes(FIGHTS_TOLD) && prompt.includes(OPENING_TOLD))) && (!party || (prompt.includes(PARTY_TOLD) && prompt.includes(PARTY_LIFE_TOLD))) && (!forms || prompt.includes(FORMS_TOLD)) && (!(fights && lead) || prompt.includes(LEAD_TOLD)) && (!(fights && tame) || prompt.includes(TAME_TOLD)) && (!heroes || prompt.includes(HEROES_TOLD)) && (!(party && venueParty) || prompt.includes(VENUE_PARTY_TOLD)) && (!Object.keys(attributeNames({ words })).length || prompt.includes(attributesLine(words))))
  const line = sheetLine(sheet, rank, words, perks, gear, forms, heroes)
  const lastLine = sent.flatMap(prompt => prompt.match(SHEET_LINE) ?? []).at(-1)
  const parts = [haveRules ? '' : rulesBlock(pausing, bound, fights, foes, ranks, sheet.sanity !== undefined, party, words, grows, forms, lead, tame, Boolean(heroes), venueParty), lastLine === line ? '' : line, lines.length ? `<本轮操作>${lines.join('；')}</本轮操作>` : '', check ? checkBlock(check) : '', battle ? battleBlock({ ...battle, ...(forms?.story?.length ? { story: forms.story } : {}), ...(plain && battle.holds ? { plain: true } : {}) }, words) : '', turnAsks({ fights, fightRate, foes, wantsFight, mayFight, own, safe, battle, spot, spar }, turns)]
  return {
    text: parts.filter(Boolean).join('\n\n'),
    reminder: !haveRules ? lookBack(bound, sheet) : `${pausing ? `行动结果不确定时写 【检定】 标记并结束回复；${fights ? '躲不掉的打斗写 【战斗】 标记并结束回复；' : ''}` : ''}行动选项里挑 1 到 2 个有风险的，行尾加 【检定|属性|DC数字】，成功的收获要比其余选项多；${fights ? FIGHT_REMINDER[fightRate] : ''}${bound.includes('things') ? '' : '得失写 【获得】【失去】，'}见之前的游戏规则。${lookBack(bound, sheet)}`,
  }
}

/**
 * The sheet a reply leaves the story with: the turn's operations, what the reply settles, a night's rest when it
 * opened a new day, and the card's own variables as they ended up.
 * @param path - the story up to the reply before.
 * @param bar - 入队 on a card with a venue: whom it would not have in the party (sim.mjs settledPartyBar), as the board stands after this turn.
 */
export function settledSheet(book, path, userNode, replyText, state, { bar = null } = {}) {
  const { sheet, spent } = applyOps(sheetOf(book, sheetOnPath(path), path.at(-1).state), book, userNode.gameOps ?? [])
  const told = path.filter(node => node.role === 'assistant').map(node => ({ text: node.text, time: stateTime(node.state) }))
  const before = storyDay(told)
  const newDay = storyDay([{ text: replyText, time: stateTime(state) }], before).day > before.day
  const fought = Boolean(userNode.battle) && userNode.battle.over !== 'story'
  const marks = replyMarks(replyText)
  // 处境 and 印记 the reply's own update left as the turn began are as the reply settled them (one worn off, a
  // 【印记|沉沦】), not read back from the variable: engine.mjs writes them there (marksWrites).
  const replied = settleReply(sheet, marks, { bound: Object.keys(book.bindings), spent, newDay, fought, ranks: book.ranks, book, seed: userNode.id, bar })
  // 群像: a reply that turned to another of the heroes (heroMarkWrites moved the variables) is weighed against how that
  // one began the turn: the variables are theirs now.
  const began = sheet.hero && replied.hero && replied.hero !== sheet.hero ? switchedTo(sheet, book, replied.hero) ?? sheet : sheet
  const settled = sheetOf(book, replied, state, { keep: untouchedMarks(book, began, state) })
  // Whom the player or the story sent away this turn stays away, whatever the table came to say.
  const left = [...marks.filter(mark => mark.kind === 'party' && mark.act === 'leave'), ...(userNode.gameOps ?? []).filter(op => op.op === 'party' && op.act === 'leave')].map(one => one.name)
  return keptSheet(joinedByTable(wornOnArrival(sheet, settled, book), book, path.at(-1).state, state, left, userNode.id, bar))
}

/**
 * 群像: a reply that turned the story to another of the heroes (【视角|切换|名号】) has the card's variables moved with
 * it, as a switch from the 游戏菜单 does before the reply: written over what the reply left, before the sheet is read.
 * @param path - the story up to the reply before.
 */
export function heroMarkWrites(book, path, userNode, replyText, state) {
  if (!heroesOn(book)) return []
  const { sheet } = applyOps(sheetOf(book, sheetOnPath(path), path.at(-1).state), book, userNode.gameOps ?? [])
  const settled = settleReply(sheet, replyMarks(replyText).filter(mark => mark.kind === 'view' || mark.kind === 'party'), { book })
  return settled.hero && sheet.hero && settled.hero !== sheet.hero ? swapWrites(book, state, settled.hero) : []
}

/** Whether the player's own words start a fight. */
export const asksForFight = input => FIGHT_WORDS.test(String(input ?? ''))

/** Whether they might: 砍 may be a foe or firewood. */
export const mayAskForFight = input => BLOW_WORDS.test(String(input ?? ''))

/** The helper's question: what each of these things does. */
export function thingsRequest(things, { tame = false } = {}) {
  const list = things.map(thing => `- ${thing.name}${thing.note ? `（${thing.note}）` : ''}`).join('\n')
  const content = `给这些物品归类，只输出一个 JSON 数组，不要别的文字。每项 {"name":名字,"type":类型,"size":强度}。
类型：heal 回复生命，energy 回复气力或法力，calm 安定心神、恢复理智，damage 战斗中用来打敌人，cure 解除中毒之类的异常，boost 暂时变强，${tame ? 'tame 用来收服打倒的敌人（small 帮一点忙，medium 帮大忙，large 必定成功，极少见），' : ''}none 只有剧情用途（钥匙、信件、材料），${gearSortAsk()}
强度：small、medium、large，看物品听起来有多珍贵；none、cure、boost、gear 不用写。

${list}`
  return { system: '你是游戏的物品整理员，只输出 JSON。', messages: [{ role: 'user', content }] }
}

/** What the helper reads of a card to lay out its rules: the card, and the variables it could stand on. */
export function suggestRequest(card, paths) {
  const entries = (card.book?.entries ?? []).filter(entry => entry.enabled !== false)
  const ranksFirst = [...entries.filter(entry => RANK_LORE.test(entry.comment ?? entry.name ?? '')), ...entries.filter(entry => !RANK_LORE.test(entry.comment ?? entry.name ?? ''))]
  const lore = ranksFirst.map(entry => entry.content).join('\n').slice(0, LORE_READ)
  const story = [card.description, card.personality, card.scenario, card.firstMes, lore].filter(Boolean).join('\n\n').slice(0, CARD_READ)
  const variables = paths.map(item => `- ${item.path}（${item.kind === 'number' ? '数字' : '文字或列表'}）`).join('\n')
  const content = `读这张角色卡，给它配上游戏规则。只输出一个 JSON 对象，不要别的文字：
{"theme":"题材","energy":"气力的叫法","words":{"life":"生命的叫法"},"attributes":{"body":12,"grace":10,"mind":11,"charm":10},"skills":[{"name":"技能名","kind":"strike"},{"name":"技能名","kind":"strike","adds":[{"id":"expose","size":"medium"}]}],"things":[{"name":"物品名","count":2,"type":"heal","size":"medium"}],"foes":[{"name":"敌人名","looks":"English tags for its picture","moves":["招数名"]}],"companions":[{"name":"同伴名","keys":["别称"],"attributes":{"body":10,"grace":14,"mind":12,"charm":10},"skills":[{"name":"技能名","kind":"strike"}],"start":true}],"ranks":["等级名"],"rankSpan":"wide","perks":[{"name":"名字","note":"一句话","effects":[{"id":"speed","size":"medium"}]}],"forms":{"同伴名":[{"name":"最初的样子"},{"name":"形态名","at":{"level":5},"effects":[{"id":"attack","size":"medium"}]}]},"bindings":{"life":"变量路径"}}
theme 从 ${THEMES.join('、')} 选最接近的一个（${THEME_WORDS}），不要因为例子就往武侠上靠。energy 是这个世界对气力的叫法，两三个字。
words 是这个世界对这些东西的叫法，和默认一样就不写，每个最多 ${8} 个字：${WORD_KEYS.map(key => `${key}（默认${DEFAULT_WORDS[key]}）`).join('、')}。四个属性只改名字，意思不变：body 管力气、耐力、硬抗，grace 管速度、身手、潜行，mind 管智力、感知、意志，charm 管交涉、说服、羁绊。minion、normal、elite、boss 是四档敌人。比如怪兽养成的卡可以是 {"body":"力量","grace":"速度","mind":"智力","charm":"羁绊","life":"HP","skill":"必杀技","party":"伙伴","minion":"野生"}。
attributes 是${ATTRIBUTES.map(item => `${item.id}（${item.name}）`).join('、')}，常人 ${AVERAGE}，比 ${AVERAGE} 多出来的加起来不超过 ${ATTRIBUTE_POINTS} 点，贴合玩家的身份。
${skillsAsk()}
things 是开局带的 0 到 5 样东西，type 从 ${EFFECTS.join('、')} 选（tame 是收服道具，只在这个世界能收服敌人时写，size 是 large 的必定成功，开局不给），size 是 ${STRENGTHS.join('、')}。${gearAsk()}foes 写这个世界常见的 2 到 6 种敌人。${foeAddsAsk()}${holdsAsk()}
companions 是会和玩家一起打架的固定同伴（宠物、伙伴怪兽也算），从卡里的主要角色选 0 到 3 个，属性同样按常人 ${AVERAGE}、多出来的不超过 ${ATTRIBUTE_POINTS} 点，按人设分（身手快的灵巧高，会治疗的带 heal 技能），技能 1 到 3 个；start 写开局是否已经同行。玩家独自行动的卡写 []。
ranks 是这个世界明确的等级，从低到高，比如炼气、筑基、金丹，铜牌、银牌、金牌，或者成长期、成熟期、完全体，只写大的等级，不写初期中期后期；没有明确等级就写 []。rankSpan：差一级就打不过的写 wide（境界），差几级才打不过的写 narrow（段位、军衔）。
${perksAsk()}
${formsAsk()}
${modulesAsk()}
bindings 把这张卡已有的变量对到规则字段，字段有 ${SUGGESTED.join('、')}（things 背包，quests 任务，rank 是写成文字的等级，money2 是第二种钱、比如修仙卡在银两之外的灵石，其余是数字）。只对玩家自己的变量，没把握就不写。${variables ? `\n\n这张卡的变量：\n${variables}` : '这张卡没有变量，bindings 写 {}。'}

角色卡：
${story}`
  return { system: '你是跑团规则的配置员，只输出 JSON。', messages: [{ role: 'user', content }] }
}

/**
 * 按角色定开局 (plans/27): the helper's question, how strong the player is at the start of a story with this card,
 * from who they are. It says the 档, what stands out, a rank where the card has a ladder, and what they can do; the
 * numbers are the rules' to roll (web/shared/game/start.js).
 * @param player - { name, description }: the persona as the chat uses it (chats.mjs playerOf).
 */
export function startRequest(card, player, book) {
  const entries = (card.book?.entries ?? []).filter(entry => entry.enabled !== false)
  const lore = [...entries.filter(entry => RANK_LORE.test(entry.comment ?? entry.name ?? '')), ...entries.filter(entry => !RANK_LORE.test(entry.comment ?? entry.name ?? ''))].map(entry => entry.content).join('\n').slice(0, LORE_READ)
  const story = [card.description, card.personality, card.scenario, card.firstMes, lore].filter(Boolean).join('\n\n').slice(0, CARD_READ)
  const names = { ...Object.fromEntries(ATTRIBUTES.map(item => [item.id, item.name])), ...attributeNames(book) }
  const tiers = Object.entries(TIER_TABLE).map(([tier, row]) => `${tier}（${TIER_ASKS[tier]}，最多 ${row.skills} 个技能）`).join('、')
  const ladder = book.ranks.length ? `\nrank 是玩家开局所在的等级，从这个世界的等级里选：${book.ranks.join('、')}，可以带初期、中期、后期、圆满，比如「${book.ranks[Math.min(1, book.ranks.length - 1)]}中期」。按设定写，设定没说就按强度档估。` : ''
  const known = book.start.skills.length ? `\n这张卡原本给的开局技能：${book.start.skills.map(name => (book.skills[name] ? `${name}（${book.skills[name]}）` : name)).join('、')}。和玩家设定合得上就留着（名字照抄），合不上就换成玩家自己的。` : ''
  const content = `给这个故事的玩家角色定开局的强度。只输出一个 JSON 对象，不要别的文字：
{"tier":"expert","reason":"一句话理由","strong":["mind"],"weak":["body"],${book.ranks.length ? '"rank":"等级",' : ''}"skills":[{"name":"技能名","kind":"strike"}]}
tier 是玩家在这个世界里有多强，照玩家设定说，不要往高或往低凑；设定里没写本事的就是 common。从这些里选：${tiers}。
strong 是 1 到 2 个最突出的属性，weak 是 0 到 2 个明显的短板，都从 ${ATTRIBUTES.map(item => `${item.id}（${names[item.id]}）`).join('、')} 里选。body 管力气、耐力、硬抗，grace 管身手、闪避、准头，mind 管学识、感知、意志、法术，charm 管说话、交涉、气场。${ladder}
${skillsAsk()}这里技能的个数按强度档来，名字照玩家设定里会的本事起，没写本事就给一两个普通的。${known}
reason 用一句话说为什么是这个强度，不超过 40 个字。

玩家：${player.name || '你'}
${player.description ? `玩家设定：\n${String(player.description).slice(0, CARD_READ)}` : '玩家没写自己的设定：按角色卡里对玩家（{{user}}、你）的描写来定，什么都没写就是 common。'}

角色卡：
${story}`
  return { system: '你是跑团规则的配置员，只输出 JSON。', messages: [{ role: 'user', content }] }
}

// What each 档 means, as the helper is told.
const TIER_ASKS = {
  common: '普通人，没练过，打架靠运气',
  skilled: '好手，练过或有一技之长，能打几个普通人',
  expert: '高手，一方好手，能以一敌多',
  peak: '顶尖，站在这个世界顶端的那一小撮',
  legend: '传说，设定上近乎无敌',
}

/** The helper's answer about the player's opening: the pick as kept, null for one that cannot be read. */
export function parseStart(text, ranks = []) {
  const answer = String(text ?? '').replace(/<think(?:ing)?>[\s\S]*?<\/think(?:ing)?>/gi, '')
  const start = answer.indexOf('{')
  const end = answer.lastIndexOf('}')
  if (start < 0 || end < start) return null
  try {
    return cleanPick(JSON.parse(answer.slice(start, end + 1)), ranks)
  } catch {
    return null
  }
}

/** The helper's layout as rule book fields; null for an answer that cannot be read. A variable it made up goes. */
export function parseSuggestion(text, paths) {
  const answer = String(text ?? '').replace(/<think(?:ing)?>[\s\S]*?<\/think(?:ing)?>/gi, '')
  const start = answer.indexOf('{')
  const end = answer.lastIndexOf('}')
  if (start < 0 || end < start) return null
  let found
  try {
    found = JSON.parse(answer.slice(start, end + 1))
  } catch {
    return null
  }
  const kindOf = new Map(paths.map(item => [item.path, item.kind]))
  const fits = (field, path) => kindOf.has(path) && fitsField(field, kindOf.get(path))
  const bindings = Object.fromEntries(Object.entries(found?.bindings ?? {}).filter(([field, path]) => SUGGESTED.includes(field) && fits(field, path)))
  const { ranks } = cleanRulebook({ ranks: found?.ranks })
  return {
    ...kitBook(cleanKit(found)),
    theme: THEMES.includes(found?.theme) ? found.theme : 'plain',
    ...(found?.theme === 'horror' ? { sanity: true } : {}),
    energyName: typeof found?.energy === 'string' ? found.energy.trim().slice(0, 6) : '',
    // None said is no change: a ladder the player wrote stays.
    ...(ranks.length ? { ranks, rankSpan: found?.rankSpan === 'narrow' ? 'narrow' : 'wide' } : {}),
    bindings,
  }
}

/** The helper's answer for the rule book: { name: { type, size } }; what it did not answer stays unset. */
export function parseThings(text, things) {
  const answer = String(text ?? '').replace(/<think(?:ing)?>[\s\S]*?<\/think(?:ing)?>/gi, '')
  const start = answer.indexOf('[')
  const end = answer.lastIndexOf(']')
  if (start < 0 || end < start) return {}
  let list
  try {
    list = JSON.parse(answer.slice(start, end + 1))
  } catch {
    return {}
  }
  const asked = new Set(things.map(thing => thing.name))
  // A model may give a name back with its note still on it: 寒铁匕首（刃口泛蓝）. That is still the thing asked about.
  const nameOf = said => (asked.has(said) ? said : things.map(thing => thing.name).filter(name => String(said ?? '').startsWith(name) && /^[（(：:\s]/.test(String(said).slice(name.length))).sort((a, b) => b.length - a.length)[0] ?? '')
  const out = {}
  for (const item of Array.isArray(list) ? list : []) {
    const name = nameOf(item?.name)
    if (!name || out[name]) continue
    if (cleanGear(item, name)) out[name] = cleanGear(item, name)
    else if (EFFECTS.includes(item.type)) out[name] = { type: item.type, ...(STRENGTHS.includes(item.size) ? { size: item.size } : {}) }
  }
  return out
}

/** The helper's question: what these foes look like and do, for the story they are in. */
export function foesRequest(names, story, types = []) {
  const typed = types.length ? `\ntype：它的属性，从这些里选一个：${types.join('、')}；看不出来就不写。` : ''
  const content = `这个故事里出现了这些敌人，为每个写外貌和招式，只输出一个 JSON 数组，不要别的文字。每项 {"name":名字,"looks":外貌,"moves":[招式名],"adds":[效果]${types.length ? ',"type":属性' : ''}}。${typed}
looks：用来画图的英文标签，逗号分隔，写清是人还是什么怪物、体型、衣着或皮毛、手里的东西，比如 grey wolf, large, snarling, bared fangs。
moves：两到三个招式名，中文，两到四个字，比如 撕咬、猛扑。
adds：${foeAddsAsk().replace(/^foes 里/, '')}

故事：
${story}

敌人：
${names.map(name => `- ${name}`).join('\n')}`
  return { system: '你是游戏的怪物图鉴编辑，只输出 JSON。', messages: [{ role: 'user', content }] }
}

/** The helper's answer: { name: { looks, moves } }; what it did not answer stays unknown. */
export function parseFoes(text, names, types = []) {
  const answer = String(text ?? '').replace(/<think(?:ing)?>[\s\S]*?<\/think(?:ing)?>/gi, '')
  const start = answer.indexOf('[')
  const end = answer.lastIndexOf(']')
  if (start < 0 || end < start) return {}
  let list
  try {
    list = JSON.parse(answer.slice(start, end + 1))
  } catch {
    return {}
  }
  const out = {}
  for (const item of Array.isArray(list) ? list : []) {
    if (names.includes(item?.name)) out[item.name] = { looks: String(item.looks ?? ''), moves: Array.isArray(item.moves) ? item.moves : [], ...(cleanFoeAdds(item.adds).length ? { adds: cleanFoeAdds(item.adds) } : {}), ...(types.includes(item.type) ? { type: item.type } : {}) }
  }
  return out
}

/** A rule book as it goes with a card: the bestiary's pictures stay behind, like the rest of the card's media. */
function travelling(value) {
  const { skillPictures: _pictures, ...book } = cleanRulebook(value)
  return { ...book, foes: Object.fromEntries(Object.entries(book.foes).map(([name, { file: _left, ...foe }]) => [name, foe])) }
}

export function createRulebooks(store) {
  const file = cardId => path.join(store.dirs.cards, cardId, 'game.json')
  const locks = new Map()

  async function read(cardId) {
    await store.getCard(cardId)
    return cleanRulebook(await readJsonFile(file(cardId), null))
  }

  /**
   * 裁判表 is the model judging by a table; the rules judge in code. Two judges would fight, so the card's table
   * is off while the rules are on (and back when they go off).
   */
  async function judgeTableOn(cardId, enabled) {
    const card = await store.getCard(cardId)
    const tables = (card.book?.entries ?? []).filter(entry => entry.content?.includes('<judge_rules>') && entry.enabled !== enabled)
    if (!tables.length) return
    for (const table of tables) table.enabled = enabled
    await store.saveCard(card)
  }

  /** What is sent replaces those parts (`patch` may be a function of the book); the rest stays. Alone for this card, written whole. */
  function change(cardId, patch) {
    const run = (locks.get(cardId) ?? Promise.resolve()).then(async () => {
      const current = await read(cardId)
      const book = cleanRulebook({ ...current, ...(typeof patch === 'function' ? await patch(current) : patch) })
      await writeJson(file(cardId), book)
      if (rulesOn(book) !== rulesOn(current)) await judgeTableOn(cardId, !rulesOn(book))
      return book
    })
    locks.set(cardId, run.catch(() => {}))
    return run
  }

  const foeDir = cardId => path.join(store.dirs.cards, cardId, 'foes')

  /**
   * What the helper said of foes: what is there already stays, a picture above all. The new ones go last: a bestiary
   * past its limit loses its first ones without a picture (cleanRulebook).
   */
  const learnFoes = (cardId, foes) => change(cardId, book => ({ foes: { ...book.foes, ...Object.fromEntries(Object.entries(foes).filter(([name]) => !Object.hasOwn(book.foes, name))) } }))

  /** A foe's picture, kept for the next time it is met; `buffer` null takes it away. */
  function setFoePicture(cardId, name, buffer) {
    if (buffer && !imageKind(buffer)) throw httpError(400, msg`立绘要是 PNG、JPG 或 WebP`)
    if (buffer && buffer.length > MAX_PICTURE) throw httpError(400, msg`立绘太大（最多 12MB）`)
    return change(cardId, async book => {
      const foe = book.foes[name] ?? { looks: '', moves: [] }
      if (FOE_PICTURE.test(foe.file ?? '')) await rm(path.join(foeDir(cardId), foe.file), { force: true })
      const { file: _gone, ...rest } = foe
      if (!buffer) return { foes: { ...book.foes, [name]: rest } }
      const picture = `foe-${randomBytes(6).toString('hex')}.${imageKind(buffer)}`
      await mkdir(foeDir(cardId), { recursive: true })
      await writeFile(path.join(foeDir(cardId), picture), buffer)
      return { foes: { ...book.foes, [name]: { ...rest, file: picture } } }
    })
  }

  /** A foe taken out of the bestiary, its picture with it; met again, the helper describes it anew. */
  function removeFoe(cardId, name) {
    return change(cardId, async book => {
      const foe = book.foes[name]
      if (!foe) return {}
      if (FOE_PICTURE.test(foe.file ?? '')) await rm(path.join(foeDir(cardId), foe.file), { force: true })
      return { foes: Object.fromEntries(Object.entries(book.foes).filter(([key]) => key !== name)) }
    })
  }

  async function readFoePicture(cardId, picture) {
    if (!FOE_PICTURE.test(picture)) return null
    try {
      return { data: await readFile(path.join(foeDir(cardId), picture)), type: PICTURE_TYPES[picture.split('.').pop()] }
    } catch {
      return null
    }
  }

  /**
   * 图库: the bestiary's pictures, { name, file, looks, at } (at: when the file was written). Read without the card:
   * the gallery asks this of every card.
   */
  async function foePictures(cardId) {
    const book = cleanRulebook(await readJsonFile(file(cardId), null))
    const out = []
    for (const [name, foe] of Object.entries(book.foes)) {
      if (!FOE_PICTURE.test(foe.file ?? '')) continue
      const info = await stat(path.join(foeDir(cardId), foe.file)).catch(() => null)
      if (info) out.push({ name, file: foe.file, looks: String(foe.looks ?? ''), at: info.mtime.toISOString() })
    }
    return out
  }

  const skillDir = cardId => path.join(store.dirs.cards, cardId, 'skills')

  /** 技能特写: a skill's picture, cut in full screen when it is used; `buffer` null takes it away. */
  function setSkillPicture(cardId, name, buffer) {
    const skill = String(name ?? '').trim().slice(0, 40)
    if (!skill) throw httpError(400, msg`没说是哪个技能`)
    if (buffer && !imageKind(buffer)) throw httpError(400, msg`技能图要是 PNG、JPG 或 WebP`)
    if (buffer && buffer.length > MAX_PICTURE) throw httpError(400, msg`技能图太大（最多 12MB）`)
    return change(cardId, async book => {
      const { [skill]: was, ...rest } = book.skillPictures ?? {}
      if (FOE_PICTURE.test(was ?? '')) await rm(path.join(skillDir(cardId), was), { force: true })
      if (!buffer) return { skillPictures: rest }
      const picture = `skill-${randomBytes(6).toString('hex')}.${imageKind(buffer)}`
      await mkdir(skillDir(cardId), { recursive: true })
      await writeFile(path.join(skillDir(cardId), picture), buffer)
      return { skillPictures: { ...rest, [skill]: picture } }
    })
  }

  async function readSkillPicture(cardId, picture) {
    if (!FOE_PICTURE.test(picture)) return null
    try {
      return { data: await readFile(path.join(skillDir(cardId), picture)), type: PICTURE_TYPES[picture.split('.').pop()] }
    } catch {
      return null
    }
  }

  /** A newer version of a card plays by the older one's rules. */
  async function inherit(fromId, toId) {
    const book = await readJsonFile(file(fromId), null)
    if (!book) return
    const kept = cleanRulebook(book)
    await writeJson(file(toId), kept)
    // The pictures the book names go along: the bestiary's and the skills'.
    const files = [...Object.values(kept.foes).map(foe => ['foes', foe.file]), ...Object.values(kept.skillPictures ?? {}).map(picture => ['skills', picture])].filter(([, name]) => name)
    for (const [folder, name] of files) {
      await mkdir(path.join(store.dirs.cards, toId, folder), { recursive: true })
      await copyFile(path.join(store.dirs.cards, fromId, folder, name), path.join(store.dirs.cards, toId, folder, name)).catch(() => {})
    }
  }

  /** The book as it leaves with the card; null for a card that never had one, whose files stay as they were. */
  async function portable(cardId) {
    const book = await readJsonFile(file(cardId), null)
    return book ? travelling(book) : null
  }

  /** A book a card's file brings, as the file `arrive` would make of it. */
  const asFile = book => Buffer.from(JSON.stringify(travelling(book), null, 2))
  /** The book a card's file brought. One the card has already stays: those are the player's settings. */
  async function arrive(cardId, book) {
    if (book && !await readJsonFile(file(cardId), null)) await writeJson(file(cardId), travelling(book))
  }

  return { read, change, inherit, portable, arrive, asFile, learnFoes, setFoePicture, readFoePicture, foePictures, setSkillPicture, readSkillPicture, removeFoe }
}

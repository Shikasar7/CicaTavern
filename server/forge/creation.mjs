// @ts-check
// 建角页: the card opens on a form instead of a story. The player picks, writes or rolls, the page sends it as one message,
// and that message brings in a rule that exists for this one turn: write these into the variables, then open the story.
//
// The form is a display regex over a placeholder in the opening, as the status bar is, so the model never reads it and
// it costs nothing. It works the same in SillyTavern (Tavern Helper's triggerSlash) and here (web/compat.js).
import { barLook, barStyle, regexEntry, statusSpecOf } from './status.mjs'

export const CREATION_TAG = '<CreationPage/>'
const PAGE_SCRIPT = 'cicatavern-creation-page'
const KINDS = ['pick', 'text', 'points']
const MAX_FIELDS = 6
const MAX_OPTIONS = 12
const MAX_TOTAL = 40
const clip = (value, max) => (typeof value === 'string' ? value.trim().slice(0, max) : '')
// What a label or an option may not hold: it goes into a path, and into one line of a slash command.
const name = (value, max) => clip(value, max).replace(/[./\\:：；;|{}$\s]+/g, '')

const WORDS = {
  zh: {
    mark: '【建角】', entry: '[开局]建角', purpose: '玩家填完开局的表时才生效：把表里的值写进变量，再写开场',
    page: '建角页', hide: '建角页不发给模型', check: '开局由玩家在建角页定，之后随故事变',
    roll: '随机', rollAll: '全部随机', start: '开始故事', left: '还有 {n} 点没分', sent: '已经发出去了，等开场…', blank: '没写', copy: '这里发不出去，把下面这段发给模型：',
  },
  en: {
    mark: '[Character sheet] ', entry: '[Opening] Character sheet', purpose: 'only when the player sends the opening form: puts its values in the variables, then opens the story',
    page: 'Character page', hide: 'Keep the character page from the model', check: 'set by the player on the character page, then moves with the story',
    roll: 'Random', rollAll: 'All random', start: 'Start the story', left: '{n} points left', sent: 'Sent. The story is on its way…', blank: 'not written', copy: 'This page cannot send here. Send this to the model:',
  },
}
const wordsOf = english => WORDS[english ? 'en' : 'zh']

// A points option is part of a variable's path; a pick option goes into one line of a slash command.
const optionOf = kind => item => (kind === 'points' ? name(String(item ?? ''), 12) : clip(String(item ?? ''), 24).replace(/[|{}$]/g, ' ').trim())
const optionsOf = (list, kind) => [...new Set((Array.isArray(list) ? list : []).map(optionOf(kind)).filter(Boolean))].slice(0, MAX_OPTIONS)
const totalOf = value => Math.min(MAX_TOTAL, Math.max(1, Math.round(Number(value)) || 10))

export const CREATION_TALK ='这张卡开局先让玩家填一张表或抽一抽，再开始故事。和用户商量开局要定哪几件事、每件事有哪些选项。用户说交给你，就按这张卡定。'

export const creationPlan = root => `方案里多写一个 creation 字段：{"intro": "开局前对玩家说的一句话", "fields": [{"label": "这一项的名字，几个字", "kind": "pick", "options": ["选项"], "note": "一句说明，可以空着", "path": "tracking 里已经有、意思就是这一项的变量 path（比如「出身」对「主角.出身」），意思不同的不要借用，没有就空着，会另建一个"}]}。kind 有三种：pick 从 options 里选一个，text 玩家自己写一小段，points 把 total 点分给 options 里的几项（比如 "total": 10）。fields 2 到 6 个，pick 的 options 3 到 8 个，每个选项写成这个故事里具体的东西，选了会真的改变开局。pick 的选项是看得见的东西（伙伴、宠物、道具、出身地）时，可以再写 "looks": {"选项": "English description of a small picture of it"}，给建角页上的选项配图用；不好画的（信条、性格）不写。不问玩家的名字，名字另有地方填，path 用「${root}.这一项」。`

/** The form as a plan keeps it, or null when the model wrote none. */
export function cleanCreation(raw) {
  if (!raw || typeof raw !== 'object') return null
  const seen = new Set()
  const fields = (Array.isArray(raw.fields) ? raw.fields : [])
    .filter(field => field && typeof field === 'object')
    .map(field => {
      const kind = KINDS.includes(field.kind) ? field.kind : 'pick'
      const options = optionsOf(field.options, kind)
      const path = clip(field.path, 60).replace(/[{}\s]+/g, '')
      return {
        label: name(field.label, 10),
        kind,
        options: kind === 'text' ? [] : options,
        note: clip(field.note, 60),
        ...(kind === 'points' ? { total: totalOf(field.total) } : {}),
        ...(path && kind !== 'points' ? { path } : {}),
        // 建角页的图: how each option looks, for 备齐门面图 to draw.
        ...(kind === 'pick' && looksOf(field.looks, options) ? { looks: looksOf(field.looks, options) } : {}),
      }
    })
    .filter(field => field.label && !seen.has(field.label) && seen.add(field.label) && (field.kind === 'text' || field.options.length >= 2))
    .slice(0, MAX_FIELDS)
  return { intro: clip(raw.intro, 120), fields }
}

function looksOf(raw, options) {
  if (!raw || typeof raw !== 'object') return null
  const kept = Object.fromEntries(options.map(option => [option, clip(raw[option], 300)]).filter(([, looks]) => looks))
  return Object.keys(kept).length ? kept : null
}

export const creationReady = plan => Boolean(plan.creation?.fields.length)

/** Each value the form sets and the variable it goes in. */
function targets(creation, root) {
  return creation.fields.flatMap(field => (field.kind === 'points'
    ? field.options.map(option => ({ label: option, path: `${root}.${option}`, field }))
    : [{ label: field.label, path: field.path || `${root}.${field.label}`, field }]))
}

/** The variables the form needs that the plan does not have yet. */
export function creationVariables(creation, root, have, english) {
  const { check } = wordsOf(english)
  return targets(creation, root)
    .filter(({ path }) => !have.some(variable => variable.path === path))
    .map(({ label, path, field }) => ({
      path, label: clip(label, 12), type: field.kind === 'points' ? 'number' : 'string', initial: field.kind === 'points' ? '0' : '', range: '', check,
      show: field.kind === 'points' ? 'number' : field.kind === 'text' ? 'text' : 'badge',
    }))
}

/** The entry that comes in with the form's message and with nothing else. */
export function creationEntry(plan, english) {
  const words = wordsOf(english)
  return { name: words.entry, type: '状态', part: 'creation', keywords: [words.mark.trim()], purpose: words.purpose }
}

/** Where the story starts once the form is in: the first opening the plan has, its parts apart and the whole closed. */
function startOf(plan, english) {
  const opening = plan.greetings?.[0]
  const parts = [opening?.start, opening?.scene, opening?.situation].map(part => String(part ?? '').trim().replace(/[。.;；，,\s]+$/, '')).filter(Boolean)
  return parts.length ? `${parts.join(english ? '; ' : '；')}${english ? '.' : '。'}` : ''
}

/**
 * Where each value goes, said so a list keeps being one: a pick written over a list (到过的地方) left it a string for
 * the rest of the story.
 */
function targetLine({ label, path }, kinds, english) {
  if (kinds.get(path) !== 'list') return `${label} → ${path}`
  return english ? `${label} → ${path} (a list: add the value to it as one more item, do not replace the list)` : `${label} → ${path}（这是列表：把值加成其中一项，不要把整个列表换掉）`
}

export function creationText(plan, english, root) {
  const { mark } = wordsOf(english)
  const kinds = new Map((plan.tracking?.variables ?? []).map(variable => [variable.path, variable.type]))
  const map = targets(plan.creation, root).map(target => targetLine(target, kinds, english)).join(english ? '; ' : '；')
  const start = startOf(plan, english)
  return english
    ? [
      '<creation_rules>',
      `This holds only when the player's message starts with ${mark.trim()}: that is the form they filled in before the story. At any other time this rule is void.`,
      '- What they chose stands. Do not change it or add to it for them.',
      `- Put the values in the variables: ${map}`,
      `- This turn opens the story.${start ? ` It starts here: ${start}` : ''} Let what they chose show in it.`,
      '- Do not ask them again about what the form settled.',
      '</creation_rules>',
    ].join('\n')
    : [
      '<creation_rules>',
      `这条只在玩家的消息以${mark}开头时有效：那是玩家开局前填好的表，其余时候这条作废。`,
      '- 表里的值是玩家定的，照用，不改，也不替玩家补别的。',
      `- 把这些值写进变量：${map}`,
      `- 这一轮写故事的开场。${start ? `从这里开始：${start}` : ''}玩家选的东西要在开场里看得出来。`,
      '- 表上定了的事不要再问玩家。',
      '</creation_rules>',
    ].join('\n')
}

/** What the card opens on. The written openings stay behind it, as the ones to take without the form. */
export function creationOpening(creation, english) {
  return [creation.intro || (english ? 'A few things to settle before the story starts.' : '开始之前，先定几件事。'), CREATION_TAG].join('\n\n')
}

const PAGE_STYLE = `
.cr-field{margin:12px 0}
.cr-head{display:flex;align-items:baseline;gap:8px;margin-bottom:4px}
.cr-label{font-weight:600}
.cr-note{color:var(--muted);font-size:12px}
.cr-opts{display:flex;flex-wrap:wrap;gap:6px}
.cr-opt,.cr-small,.cr-go{font:inherit;color:var(--ink);background:transparent;border:1px solid var(--line);border-radius:999px;padding:3px 12px;cursor:pointer}
.cr-opt.on,.cr-go{background:var(--accent);border-color:var(--accent);color:var(--bg)}
.cr-small{padding:1px 9px;font-size:12px;color:var(--muted)}
.cr-text{width:100%;box-sizing:border-box;font:inherit;color:var(--ink);background:transparent;border:1px solid var(--line);border-radius:8px;padding:6px 8px;min-height:3em;resize:vertical}
.cr-row{display:flex;align-items:center;gap:8px;min-height:30px}
.cr-row .cr-name{flex:1}
.cr-num{min-width:2em;text-align:center}
.cr-foot{display:flex;align-items:center;gap:10px;margin-top:14px}
.cr-foot .cr-note{flex:1}
.cr-go{padding:6px 18px}
.cr-go:disabled{opacity:.45;cursor:default}
.cr-copy{white-space:pre-wrap;user-select:all;border:1px solid var(--line);border-radius:8px;padding:6px 8px;margin-top:8px}
.cr-opts.pics{display:grid;grid-template-columns:repeat(auto-fill,minmax(96px,1fr));gap:8px}
.cr-opts.pics .cr-opt{display:flex;flex-direction:column;align-items:stretch;gap:4px;padding:4px;border-radius:10px;text-align:center}
.cr-pic{display:block;aspect-ratio:1;border-radius:7px;overflow:hidden;background:var(--line)}
.cr-pic img{width:100%;height:100%;object-fit:cover;display:block}
.cr-pic-none{display:flex;align-items:center;justify-content:center;height:100%;font-size:28px;color:var(--muted)}
.cr-opt-name{font-size:13px;line-height:1.3;padding:0 2px 2px}`

// Plain concatenation and no dollar signs: this goes through a regex replacement, and through a template string here.
const PAGE_SCRIPT_TEXT = `
var box=document.getElementById('bar'),W=SPEC.words,picks={},sent=false,left='';
function h(tag,cls,text){var e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=text;return e}
function one(list){return list[Math.floor(Math.random()*list.length)]}
function spare(f){var v=picks[f.label]||{},n=f.total;f.options.forEach(function(o){n-=v[o]||0});return n}
function roll(f){
  if(f.kind==='pick')picks[f.label]=one(f.options);
  if(f.kind==='points'){var v={};f.options.forEach(function(o){v[o]=0});for(var i=0;i<f.total;i++)v[one(f.options)]++;picks[f.label]=v}
}
function ready(){return SPEC.fields.every(function(f){return f.kind==='pick'?Boolean(picks[f.label]):f.kind==='points'?spare(f)===0:true})}
function line(f){
  var v=picks[f.label];
  if(f.kind==='points')return f.options.map(function(o){return o+'：'+((v&&v[o])||0)}).join('；');
  return f.label+'：'+(String(v||'').trim()||W.blank);
}
function sheet(){return (SPEC.mark+SPEC.fields.map(line).join('；')).replace(/[|]/g,'｜').replace(/[{]/g,'｛').replace(/[}]/g,'｝').replace(/\\s*\\n\\s*/g,' ')}
function picOf(f,o){var p=SPEC.pics&&SPEC.pics[f.label];return p&&p[o]||''}
function pickField(f,body){
  var shown=f.options.some(function(o){return picOf(f,o)}),row=h('div','cr-opts'+(shown?' pics':''));
  f.options.forEach(function(o){
    var b=h('button','cr-opt'+(picks[f.label]===o?' on':''),shown?null:o);b.type='button';b.disabled=sent;b.onclick=function(){picks[f.label]=o;draw()};
    if(shown){var pic=h('span','cr-pic'),src=picOf(f,o);if(src){var img=h('img');img.src=src;img.alt='';pic.append(img)}else pic.append(h('span','cr-pic-none',o.slice(0,1)));b.append(pic,h('span','cr-opt-name',o))}
    row.append(b);
  });
  body.append(row);
}
function textField(f,body){
  var t=h('textarea','cr-text');t.value=picks[f.label]||'';t.disabled=sent;t.oninput=function(){picks[f.label]=t.value};body.append(t);
}
function pointsField(f,body){
  f.options.forEach(function(o){
    var row=h('div','cr-row'),v=picks[f.label]=picks[f.label]||{},n=v[o]||0;
    var less=h('button','cr-small','−'),more=h('button','cr-small','+');
    less.type=more.type='button';less.disabled=sent||n<=0;more.disabled=sent||spare(f)<=0;
    less.onclick=function(){v[o]=n-1;draw()};more.onclick=function(){v[o]=n+1;draw()};
    row.append(h('span','cr-name',o),less,h('span','cr-num',String(n)),more);body.append(row);
  });
}
function draw(){
  box.replaceChildren();
  if(SPEC.title)box.append(h('div','title',SPEC.title));
  SPEC.fields.forEach(function(f){
    var field=h('div','cr-field'),head=h('div','cr-head');
    head.append(h('span','cr-label',f.label));
    if(f.note)head.append(h('span','cr-note',f.note));
    if(f.kind!=='text'){var r=h('button','cr-small',W.roll);r.type='button';r.disabled=sent;r.onclick=function(){roll(f);draw()};head.append(r)}
    field.append(head);
    (f.kind==='pick'?pickField:f.kind==='points'?pointsField:textField)(f,field);
    if(f.kind==='points'&&spare(f)>0)field.append(h('div','cr-note',W.left.replace('{n}',spare(f))));
    box.append(field);
  });
  var foot=h('div','cr-foot'),all=h('button','cr-small',W.rollAll),go=h('button','cr-go',W.start);
  all.type=go.type='button';all.disabled=sent;go.disabled=sent||!ready();
  all.onclick=function(){SPEC.fields.forEach(roll);draw()};go.onclick=send;
  foot.append(all,h('span','cr-note',sent?W.sent:''),go);box.append(foot);
  if(left){box.append(h('div','cr-note',W.copy),h('div','cr-copy',left))}
}
async function send(){
  var text=sheet(),run=null;
  try{run=typeof triggerSlash==='function'?triggerSlash:parent.TavernHelper&&parent.TavernHelper.triggerSlash}catch(e){}
  if(!run){left=text;draw();return}
  sent=true;draw();
  try{await run('/send '+text+' | /trigger')}catch(e){sent=false;left=text;draw()}
}
draw();`

/**
 * The form as one HTML block for a regex replacement.
 * @param {{ fields: any[] }} creation - the plan's.
 * @param {{ title?: string, look?: { theme?: string, style?: string }, english?: boolean }} [options] - `look`: status.mjs barLook.
 */
export function creationHtml(creation, { title = '', look = {}, english = false } = {}) {
  const { mark, roll, rollAll, start, left, sent, blank, copy } = wordsOf(english)
  const spec = { title, mark, fields: creation.fields.map(({ path, looks, ...field }) => field), words: { roll, rollAll, start, left, sent, blank, copy } }
  const data = JSON.stringify(spec).replace(/</g, '\\u003c')
  return ['```html', '<!DOCTYPE html>', '<html><head><meta charset="utf-8">', `<style>${barStyle(look.theme ?? '')}${PAGE_STYLE}</style>`, '</head><body>', `<div class="bar${look.theme ?? ''}" id="bar"${look.style ?? ''}></div>`, `<script>var SPEC=${data};${PAGE_SCRIPT_TEXT}</script>`, '</body></html>', '```'].join('\n')
}

/** The two scripts: the form for the player, nothing for the model. */
export function creationScripts(plan, english) {
  const words = wordsOf(english)
  const status = statusSpecOf(plan)
  const look = barLook(status ?? { theme: plan.status?.theme, palette: plan.status?.palette })
  return [
    regexEntry(`${PAGE_SCRIPT}-hide`, words.hide, CREATION_TAG, '', { promptOnly: true }),
    regexEntry(PAGE_SCRIPT, words.page, CREATION_TAG, creationHtml(plan.creation, { title: plan.tracking?.title ?? '', look, english }), { markdownOnly: true }),
  ]
}

/** The script that shows the form, by the id the code gave it; null without one. */
export const formScript = scripts => (scripts ?? []).find(item => item.id === PAGE_SCRIPT) ?? null

const SPEC_AT = /var SPEC=(\{.*?\});\n/s

/** The form a card carries, from its scripts; null without one. */
export function creationOf(scripts) {
  const found = SPEC_AT.exec(formScript(scripts)?.replaceString ?? '')
  if (!found) return null
  try {
    return JSON.parse(found[1])
  } catch {
    return null
  }
}

/** The page's text with another form in it; the look around it stays. */
export const withCreationSpec = (text, spec) => text.replace(SPEC_AT, () => `var SPEC=${JSON.stringify(spec).replace(/</g, '\\u003c')};\n`)

// 建角页的图: kept in the form itself (SPEC.pics: { label: { option: data URL } }), so the page has them wherever it
// goes (SillyTavern too). Small: the page makes them 192 px WebP before they come.
const PICTURE = /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/
export const MAX_OPTION_PICTURE = 64 * 1024
const MAX_PICTURES = 48
const refused = (message, status) => Object.assign(new Error(message), { status })

/** A card's scripts with a picture on one of its form's options (null: taken off). Throws for what the form has not. */
export function withOptionPicture(scripts, label, option, image) {
  const spec = creationOf(scripts)
  if (!spec) throw refused('no form', 404)
  const field = spec.fields.find(item => item.label === label && item.kind === 'pick')
  if (!field || !field.options.includes(option)) throw refused('no option', 400)
  if (image !== null && (!PICTURE.test(String(image ?? '')) || String(image).length > MAX_OPTION_PICTURE)) throw refused('bad picture', 400)
  const pics = { ...(spec.pics ?? {}) }
  const own = { ...(pics[label] ?? {}) }
  if (image === null) delete own[option]
  else own[option] = image
  if (Object.keys(own).length) pics[label] = own
  else delete pics[label]
  if (Object.values(pics).reduce((n, list) => n + Object.keys(list).length, 0) > MAX_PICTURES) throw refused('too many', 400)
  const { pics: _, ...rest } = spec
  const next = Object.keys(pics).length ? { ...rest, pics } : rest
  return scripts.map(script => (script.id === PAGE_SCRIPT ? { ...script, replaceString: withCreationSpec(script.replaceString, next) } : script))
}

/** A form written anew (创作角色卡 saved again) keeps the pictures the card's form had for the same options. */
export function keepOptionPictures(scripts, before) {
  const old = creationOf(before)?.pics
  const spec = creationOf(scripts)
  if (!old || !spec) return scripts
  const pics = {}
  for (const field of spec.fields) {
    const kept = Object.fromEntries((field.options ?? []).filter(option => old[field.label]?.[option]).map(option => [option, old[field.label][option]]))
    if (Object.keys(kept).length) pics[field.label] = kept
  }
  if (!Object.keys(pics).length) return scripts
  return scripts.map(script => (script.id === PAGE_SCRIPT ? { ...script, replaceString: withCreationSpec(script.replaceString, { ...spec, pics }) } : script))
}

/**
 * A form with what a model wrote over it ({ fields: [{ label, options?, note?, total? }] }), or null when nothing
 * changed. A label and its kind stay: the rule and the variables go by them, and a points option is a variable too.
 */
export function editCreation(spec, written) {
  const asked = (Array.isArray(written?.fields) ? written.fields : []).filter(field => field && typeof field === 'object')
  const fields = spec.fields.map(field => {
    const ask = asked.find(item => name(String(item.label ?? ''), 10) === field.label)
    if (!ask) return field
    const options = field.kind === 'pick' ? optionsOf(ask.options, 'pick') : []
    return {
      ...field,
      ...(options.length >= 2 ? { options } : {}),
      // Shown with textContent, but it goes through a regex replacement first.
      ...(typeof ask.note === 'string' ? { note: clip(ask.note, 60).replace(/[{}$]/g, ' ').trim() } : {}),
      ...(field.kind === 'points' && ask.total !== undefined ? { total: totalOf(ask.total) } : {}),
    }
  })
  return JSON.stringify(fields) === JSON.stringify(spec.fields) ? null : { ...spec, fields }
}

/** The message the form sends, filled in by chance: what 试玩体检 opens with. */
export function randomSheet(spec, random = Math.random) {
  const one = list => list[Math.floor(random() * list.length)]
  const line = field => {
    if (field.kind === 'pick') return `${field.label}：${one(field.options)}`
    if (field.kind === 'text') return `${field.label}：${spec.words.blank}`
    const points = Object.fromEntries(field.options.map(option => [option, 0]))
    for (let i = 0; i < field.total; i++) points[one(field.options)]++
    return field.options.map(option => `${option}：${points[option]}`).join('；')
  }
  return `${spec.mark}${spec.fields.map(line).join('；')}`
}

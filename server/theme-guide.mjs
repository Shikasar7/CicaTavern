// @ts-check
// What an agent reads first when a theme is lent to it (theme-link.mjs, 做一套主题 → 让 agent 来改): what it may call, how to
// work, and every field with its limits, from the same table the 创作者工具包's spec is made from (workshop/fields.mjs).
import { FIELDS } from './workshop/fields.mjs'

const TYPES = { string: '文字', integer: '整数', boolean: 'true / false', object: '对象' }

/** The table's fields, a line each; a part dressed like another is said once. */
function lines(props, at = '') {
  return Object.entries(props).flatMap(([key, field]) => {
    const where = at ? `${at}.${key}` : key
    const limits = [field.enum?.join(' / '), field.min !== undefined ? `${field.min}–${field.max}` : ''].filter(Boolean).join('，')
    const line = `- \`${where}\`（${TYPES[field.type] ?? field.type}${limits ? `：${limits}` : ''}）${field.about}`
    if (where === 'ui.dark') return [`${line}：键和 ui.light 一样`]
    if (['vn.name', 'vn.choice', 'vn.hud'].includes(where)) return [`${line}：字段和 vn.box 一样`]
    return [line, ...(field.props ? lines(field.props, where) : [])]
  })
}

/** @param base - where the app answers, as the agent reaches it (http://127.0.0.1:…/api/theme-agent). */
export function themeGuide(base) {
  const { ui, vn, name } = FIELDS.theme.root.props
  return `# CicaTavern 主题：给 agent 的说明

玩家正开着 CicaTavern 的主题编辑器，把里面这一套主题的草稿借给你改。你改一次，玩家的预览马上跟着变。
草稿只有玩家点「保存」才会存下来：你不用管保存，也存不了。

每个请求都带上玩家给你的口令：\`Authorization: Bearer <口令>\`。地址都在 ${base} 下面。

## 能做的事

| 请求 | 做什么 |
| --- | --- |
| \`GET /draft\` | 读现在的草稿。\`unreadable\` 列出哪些字不好认 |
| \`PATCH /draft\` | 改草稿：只写要改的键（JSON Merge Patch）。写 \`null\` 是去掉这一项 |
| \`PUT /pictures/<名字>\` | 放一张图：请求体直接是 PNG、JPG 或 WebP 文件的内容。然后在 \`ui.wall\` 或某一部分的 \`frame.picture\` 里写这个名字 |
| \`DELETE /pictures/<名字>\` | 拿掉一张图 |
| \`GET /shot?part=ui&mode=light&size=wide\` | 截一张图（JPEG）。\`part\`：ui 应用界面、vn 视觉小说、choices 行动选项；\`mode\`：light、dark；\`size\`：wide 电脑、phone 手机 |

例子：

\`\`\`
curl -s -H "Authorization: Bearer <口令>" ${base}/draft
curl -s -X PATCH -H "Authorization: Bearer <口令>" -H "Content-Type: application/json" --data-binary @change.json ${base}/draft
curl -s -X PUT -H "Authorization: Bearer <口令>" --data-binary @frame.png ${base}/pictures/frame
curl -s -H "Authorization: Bearer <口令>" -o ui-light.jpg "${base}/shot?part=ui&mode=light&size=wide"
\`\`\`

有中文的 JSON 先写成 UTF-8 文件，再用 \`--data-binary @文件\` 发，免得命令行弄乱编码。

## 怎么做

1. 先读草稿，再截图看看现在的样子。玩家没说清要什么感觉，先问一句。
2. 一次改一组有关的值，改完截图，**自己打开图片看**：颜色搭不搭，字清不清楚，边框有没有露缝。
3. 界面看浅色和深色两张，视觉小说看对白和选项两张，最后再看手机的。
4. 回答里的 \`ignored\` 是没照你写的来的：超出范围的会被拉回来，不认识的键会被丢掉（\`now\` 是 null）。\`unreadable\` 尽量改到空。
5. 玩家也可能同时在改。想防止盖掉玩家刚改的，在 PATCH 里带上读到的 \`rev\`：对不上会回 409，重新读一次再改。
6. 做完告诉玩家改了什么，提醒他满意就点「保存」。

## 要守的

- 主题只有颜色、数值和图片。没有 CSS 也没有代码，别的键写了也没用。
- 颜色一律写成 \`#rrggbb\`。正文和底色的对比度至少 4.5。
- 图片要是全年龄的，用你或玩家有权用的图。背景图每张最大 5 MB，边框图每张最大 1 MB。
- 边框图画成方的，四角放花纹，四边是能拉长的线，中间留透明。
- 只用上面这几个请求。应用的其他接口、别的文件不归你管。
- 回 410 是玩家断开了连接，停下来告诉玩家，不要重试。

## 全部字段

- \`name\`（文字）${name.about}，最多 ${name.max} 个字
${lines({ ui, vn }).join('\n')}

${FIELDS.theme.notes.map(note => `- ${note}`).join('\n')}
`
}

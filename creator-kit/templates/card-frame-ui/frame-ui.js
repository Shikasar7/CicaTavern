// 卡片界面代码（@frame-ui）：每条回复里的小壳 <div class="hud"> 都用这一份代码。
// build.mjs 会把这个文件原样放进 card.json 里名字叫「@frame-ui」的世界书条目。
//
// 注意：这段代码在小壳的 HTML 出来之前就运行了，所以要等 DOMContentLoaded 再去找元素。

document.addEventListener('DOMContentLoaded', () => {
  const box = document.querySelector('.hud')
  if (!box) return

  // 小壳上的 data-place、data-mood 是卡里的正则从模型写的 <hud>地点|心情</hud> 换出来的。
  const place = box.dataset.place || '某处'
  const mood = box.dataset.mood || ''

  // 按名字拿这张卡自己的图：先找卡包带来的界面图「横幅」，没有就用卡的头像。
  // 在 SillyTavern 里没有 CicaTavern，这两行都会得到空字符串，界面照样显示文字。
  const app = window.CicaTavern
  const banner = (app && app.assetUrl && (app.assetUrl({ image: '横幅' }) || app.assetUrl({ avatar: true }))) || ''

  const style = document.createElement('style')
  style.textContent = `
    .hud { margin: 4px 0; border-radius: 10px; overflow: hidden; border: 1px solid rgba(127, 127, 127, .35); }
    .hud-banner { display: block; width: 100%; height: 64px; object-fit: cover; }
    .hud-row { display: flex; gap: 12px; padding: 6px 12px; font-size: 13px; }
    .hud-label { opacity: .65; margin-right: 4px; }
  `
  document.head.append(style)

  const row = document.createElement('div')
  row.className = 'hud-row'
  for (const [label, value] of [['地点', place], ['心情', mood]]) {
    if (!value) continue
    const item = document.createElement('span')
    const name = document.createElement('span')
    name.className = 'hud-label'
    name.textContent = label
    item.append(name, value)
    row.append(item)
  }

  box.replaceChildren()
  if (banner) {
    const img = document.createElement('img')
    img.className = 'hud-banner'
    img.src = banner
    img.alt = ''
    box.append(img)
  }
  box.append(row)
})

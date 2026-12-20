import {test} from 'node:test'
import assert from 'node:assert/strict'
import {browserPath, openPage} from './browser-page.mjs'
import {statusBarHtml} from '../server/forge/status.mjs'
import {cleanStatusSpec} from '../web/shared/status.js'
import {writeFile} from 'node:fs/promises'

test('红线 keeps tied portraits and names apart even at the end of the scale', {skip: !browserPath()}, async () => {
  const spec = cleanStatusSpec({ fields: [{ path: '人物', show: 'bonds', key: '情', min: 0, max: 100, steps: [{ name: '相许', at: 75 }] }], skin: { css: '.status-title { color: #123456 }', base: 'seasons' } })
  const html = statusBarHtml(spec).split('\n').slice(1,-1).join('\n').replace('load();</script>', 'window.drawBonds=draw;</script>')
  const p = await openPage('data:text/html;charset=utf-8,'+encodeURIComponent(html))
  try {
    await p.until('typeof window.drawBonds === "function"',5000)
    for (const width of [360, 1100]) {
      await p.resize(width, 500)
      for (const scores of [[100,100,100,100,100], [1,1,1,1,2,3,4,98,99,100],Array(21).fill(100)]) {
        const people = Object.fromEntries(scores.map((情,i)=>[['裴昭','江离','白缨','宁归','谢无咎','阿史那·朵兰'][i] ?? '同伴'+i,{情}]))
        const result = await p.evaluate(`(()=>{
          window.drawBonds({人物:${JSON.stringify(people)}})
          const wrap=document.querySelector('.status-thread-wrap')
          wrap.scrollLeft=wrap.scrollWidth
          const entries=[...document.querySelectorAll('.status-bond-person')]
          const rects=entries.map(e=>e.getBoundingClientRect())
          return [entries.length,rects.every((r,i)=>r.width>0 && r.height>0 && rects.slice(i+1).every(b=>r.right<=b.left || b.right<=r.left || b.bottom<=r.top || r.bottom<=b.top)),rects.every(r=>r.top>=wrap.getBoundingClientRect().top && r.bottom<=wrap.getBoundingClientRect().bottom)]
        })()`)
        assert.deepEqual(result,[scores.length,true,true])
        if(process.env.SCREENSHOTS && scores.length===5)await writeFile(process.env.SCREENSHOTS+'/bonds'+width+'.png',await p.screenshot())
      }
    }
  }finally{await p.close()}
})

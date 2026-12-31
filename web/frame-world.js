// @ts-check
// A card's page and the pages it makes, one world (plans/92). In SillyTavern a card's frame and the frames it makes are
// one origin: an inner page calls the outer one's functions, shares its objects, reads its document. A sandboxed frame has
// an origin of its own at each level, so none of that worked. Here the card's page is loaded from a `data:` address that
// keeps its own origin (sandbox allow-same-origin): one that is nobody's, so it does not reach this app; and what it makes
// inside itself has the same one. The page comes by message, not in the address, so its size does not matter.
// Only a frame that needs it is loaded so (shared/frame-world.js worldNeed): a browser may keep a frame it gives no origin in a process of its
// own, where a page that hangs does not hold up this app, and gives it what only a page from a secure address has. Every
// other frame is as before (render.js htmlFrame, compat.js nestedMain). So are all where this browser does not do it, tried
// at the start (createFrameWorld), and on platforms where it has not been seen to work (PLATFORMS).
// become, frameKin and KIN_PRELUDE run in the frames: they use nothing from outside themselves.

/** Where a page waits a moment as it is read (become puts an address in its place). */
export const PAUSE = '<script src="cica:pause"></' + 'script>'

/**
 * Becomes the page it is given, in the frame's loading page. Ends with the browser's own close: the page's says hello again
 * (render.js frameDocument). PAUSE is a file of nothing: the page is then read on by the browser, not inside this call, and
 * what each of its scripts promised is done before the next one runs, as in any page. `code`,
 * `context`: the stand-in's code and what it is told (compat.js frameCode, frameContext), which the page starts first
 * (START): beside the page, not in it, they need not be read as part of its markup, nor the code anew for each frame.
 */
function become({ page, code, context }) {
  const { close } = document
  const once = (name, run) => Object.defineProperty(window, name, { configurable: true, value: () => delete window[name] && run() })
  if (code) {
    once('__cicaTold', () => JSON.parse(context))
    once('__cicaStart', () => (0, eval)(code))
  }
  const pause = URL.createObjectURL(new Blob([''], { type: 'text/javascript' }))
  document.open()
  document.write(page.replace('cica:pause', pause))
  close.call(document)
}

/**
 * The address a frame loads its page from: a page that asks for the frame's own and becomes it (pageAnswer). It asks once
 * loaded, so that each load of the frame has its own word from here (render.js frameLoads). `key`: only this page's, so that
 * no other page in the frame is given it. Its charset is the page's, and what a file with none of its own is read by. Short:
 * it is the page's address from then on, in every line of an error's stack.
 */
export const loadingAddress = (id, key) => `data:text/html;charset=utf-8,${encodeURIComponent(`<script>onload=()=>parent.postMessage({agentTavernPage:"${id}",agentTavernKey:"${key}"},"*");onmessage=e=>e.source==parent&&e.data.agentTavernRun&&Function("given",e.data.agentTavernRun)(e.data.agentTavernPage)</` + 'script>')}`

/** What a loading page is answered with. */
export const pageAnswer = given => ({ agentTavernPage: given, agentTavernRun: `(${become.toString()})(given)` })

/** Where a page starts its stand-in. */
export const START = '<script>__cicaStart()</' + 'script>'

/** Ahead of a page a card's page makes: the outer page readies its window (frameKin). One held apart by its own sandbox is left as it is. */
export const KIN_PRELUDE = '<script>(()=>{let kin=null;try{kin=parent.__cicaKin}catch(e){}if(kin)kin(window);else window.__cicaHost=from=>from;document.currentScript.remove()})()</' + 'script>'

/**
 * Readies the windows of the pages a card's page makes, and of those they make: what an origin that is nobody's is refused
 * (localStorage, IndexedDB…) is the outer page's, and window.top goes the way it does there (shared/host-window.js).
 * However such a page is made: srcdoc, a file's address, both also in markup, or written into a blank one.
 * @param deps - { outer: the card's window, host() → what stands for SillyTavern's window, reachHtml(html), passTop(win):
 *   code that comes into that window later goes through __cicaHost too, passWrites(win): and what is written into its
 *   document, prelude: KIN_PRELUDE, given: names of the window that are the outer one's, secure(win): what a page from a
 *   secure address has and it lacks, broke(): said when a page made here stays out of reach after all }
 */
export function frameKin({ outer, host, reachHtml, passTop, passWrites, prelude, given, secure, broke }) {
  const blobs = new Map()
  const written = new WeakMap() // frame → the srcdoc it was given, as it was given
  const reached = new WeakSet() // the frames whose window was readied from inside, by the prelude
  const watched = new WeakSet()
  /** The page's HTML with the prelude first: in its head (a script before the doctype would put it in quirks mode). */
  const withPrelude = html => {
    const text = reachHtml(String(html === null || html === undefined ? '' : html))
    for (const tag of [/<head\b[^>]*>/i, /<html\b[^>]*>/i, /<!doctype[^>]*>/i]) {
      const found = tag.exec(text)
      if (found) return text.slice(0, found.index + found[0].length) + prelude + text.slice(found.index + found[0].length)
    }
    return prelude + text
  }
  const has = (win, name) => Object.prototype.hasOwnProperty.call(win, name)
  /** The HTML behind a file's address, read at once: the card may take the address back in its next line. null when it cannot be. */
  const htmlAt = at => {
    try {
      const ask = new Ask()
      ask.open('GET', at, false)
      ask.send()
      return ask.responseText
    } catch {
      return null
    }
  }
  // The window a frame shows now, readied when it is of this world (a blank one a card writes into has no prelude).
  const ready = win => {
    try {
      if (win && win.document && !has(win, '__cicaKin')) kin(win)
      else if (win && win.document) watch(win)
    } catch {}
    return win
  }
  const frames = win => {
    const proto = win.HTMLIFrameElement.prototype
    const own = name => Object.getOwnPropertyDescriptor(proto, name)
    const [srcdoc, src, view, doc] = ['srcdoc', 'src', 'contentWindow', 'contentDocument'].map(own)
    if (!srcdoc || !src || !view || !doc) return
    const put = (name, was, more) => Object.defineProperty(proto, name, { configurable: true, enumerable: true, get() { return was.get.call(this) }, ...more })
    put('srcdoc', srcdoc, {
      get() {
        if (made.has(this)) return ''
        return written.has(this) && this.hasAttribute('srcdoc') ? written.get(this) : srcdoc.get.call(this)
      },
      set(html) {
        made.delete(this)
        written.set(this, String(html))
        srcdoc.set.call(this, withPrelude(html))
        // One that its own sandbox does not hold apart is to be of this world once it has loaded.
        this.addEventListener('load', () => {
          if (reached.has(this) || !this.isConnected || this.hasAttribute('sandbox') || !this.hasAttribute('srcdoc')) return
          let page = null
          try {
            page = doc.get.call(this)
          } catch {}
          if (!page) broke()
        }, { once: true })
      },
    })
    put('src', src, {
      set(value) {
        const blob = blobs.get(String(value))
        if (!blob) {
          leave(this)
          return src.set.call(this, value)
        }
        // Given as HTML: a page opened from a file's address is of an origin apart in a Chrome that isolates sites (on a
        // computer: the Mac's suite on 4.0.1, 2026-12-30; Windows' test shell does not), and reaches nothing out here.
        const html = htmlAt(String(value))
        if (html !== null) {
          made.set(this, String(value))
          written.delete(this)
          return srcdoc.set.call(this, withPrelude(html))
        }
        // The doctype first, as the file's own can no longer be: without one the page would be in quirks mode.
        const at = make(new Blob(['<!doctype html>', prelude, blob], { type: blob.type }))
        this.addEventListener('load', () => drop(at), { once: true })
        made.set(this, String(value))
        src.set.call(this, at)
      },
      get() {
        const now = src.get.call(this)
        return made.has(this) && (/^blob:/.test(now) || this.hasAttribute('srcdoc')) ? made.get(this) : now
      },
    })
    put('contentWindow', view, { get() { return ready(view.get.call(this)) } })
    put('contentDocument', doc, { get() { ready(view.get.call(this)); return doc.get.call(this) } })
    const { setAttribute } = win.Element.prototype
    proto.setAttribute = function (name, value) {
      const attribute = String(name).toLowerCase()
      if (attribute === 'srcdoc' || (attribute === 'src' && blobs.has(String(value)))) this[attribute] = value
      else {
        if (attribute === 'src') leave(this)
        setAttribute.call(this, name, value)
      }
    }
    if (win.URL && win.URL.createObjectURL) {
      win.URL.createObjectURL = function (blob) {
        const at = make(blob)
        if (blob && typeof blob.type === 'string' && /html/i.test(blob.type)) blobs.set(at, blob)
        return at
      }
      win.URL.revokeObjectURL = function (at) {
        blobs.delete(String(at))
        return drop(at)
      }
    }
  }
  const made = new WeakMap() // frame → the file's address it was given
  /** On to an address of another kind: HTML given for a file's would go before it. */
  const leave = frame => {
    if (made.delete(frame) && !written.has(frame)) frame.removeAttribute('srcdoc')
  }
  const Ask = outer.XMLHttpRequest
  const { URL } = outer
  const [make, drop] = [URL.createObjectURL.bind(URL), URL.revokeObjectURL.bind(URL)]
  const Blob = outer.Blob
  /** A frame that comes as markup (innerHTML, the page's own HTML): given again as if by code, before its page has loaded. */
  const again = frame => {
    if (written.has(frame) || made.has(frame)) return
    if (frame.hasAttribute('srcdoc')) frame.srcdoc = frame.getAttribute('srcdoc')
    else if (blobs.has(frame.getAttribute('src') || '')) frame.src = frame.getAttribute('src')
    else ready(frame.contentWindow)
  }
  const watch = win => {
    if (watched.has(win.document)) return
    watched.add(win.document)
    if (win !== outer) passWrites(win)
    new win.MutationObserver(records => {
      for (const record of records) {
        for (const node of record.addedNodes) {
          if (node.nodeType !== 1) continue
          if (node.localName === 'iframe') again(node)
          else if (node.firstElementChild) for (const frame of node.getElementsByTagName('iframe')) again(frame)
        }
      }
    }).observe(win.document, { childList: true, subtree: true })
  }
  /** One window of this world, readied before its page's code runs. */
  function kin(win) {
    try {
      if (win.frameElement) reached.add(win.frameElement)
    } catch {}
    if (!has(win, '__cicaKin')) {
      Object.defineProperty(win, '__cicaKin', { value: kin })
      if (win !== outer) {
        for (const name of given) Object.defineProperty(win, name, { configurable: true, get: () => outer[name] })
        secure(win)
        // Read this way as this very code may go through there too.
        const top = Reflect.get(win, 'top')
        Object.defineProperty(win, '__cicaHost', { value: from => (from === win || from === top ? host() : from) })
        passTop(win)
      }
      frames(win)
    }
    watch(win)
  }
  kin(outer)
}

/** What the trial's page does: see createFrameWorld. Runs in a frame loaded as a card's is. `framed`: a page of this app's. */
function trial(framed) {
  const app = window.parent
  const found = { apart: false, together: false, framed: null }
  try {
    void app.document.title
  } catch {
    found.apart = window.origin === 'null'
  }
  window.shared = one => ((one.seen = true), one)
  window.found = together => {
    found.together = together
    // A page of the app's own in a frame here: it is not to run (server/http.mjs NO_FRAMES). It says so when it does.
    const page = document.createElement('iframe')
    addEventListener('message', event => {
      if (event.source === page.contentWindow) found.framed = true
    })
    const say = () => setTimeout(() => {
      if (found.framed === null) found.framed = false
      app.postMessage({ agentTavernWorld: found }, '*')
    }, 60)
    page.onload = say
    page.onerror = say
    page.src = framed
    document.body.append(page)
  }
  const inner = document.createElement('iframe')
  inner.srcdoc = '<script>let together=false;try{const one={};together=parent.shared(one)===one&&one.seen===true&&frameElement.localName==="iframe"}catch(e){}parent.found(together)</' + 'script>'
  document.body.append(inner)
}

const APART_KEY = 'cicatavern.framesApart'
const FAILED_KEY = 'cicatavern.framesFailed'
/** A page of this app's that only says it runs, for the trial. */
export const FRAMED_PAGE = '/framed.html'

/**
 * Where frames have been seen to work this way (plans/92 第二版 第六节): cards played in Chrome (this computer's address and a
 * LAN one), Safari of an iPhone, and the web views of the iPhone's and the Mac's app, on 2026-12-28; on an Android phone, the
 * app (`about.android`: its page may ask for a computer's) and Chrome, on 2026-12-29. Not yet: the other browsers of an Android
 * phone, which say more than Chrome does, and Firefox. There frames are as before until somebody has: it is not what the
 * browser says it can do, but what nobody has tried a card on.
 */
export function platformSeen(userAgent, about = {}) {
  if (/\bFirefox\//.test(userAgent)) return false
  return about.android || !/\bAndroid\b/.test(userAgent) || /\(KHTML, like Gecko\) Chrome\/[\d.]+( Mobile)? Safari\/[\d.]+$/.test(userAgent)
}

/**
 * Whether a frame that needs it (worldNeed) is loaded this way: { on, why, settled(): Promise, setApart(yes), apart,
 * about({ version, android }), broke() }. Tried when the first such frame is made, which waits for it: no other
 * frame, nor the app's start, does. On a small frame out of sight: an inner page calls its outer one and is given the same
 * object; the outer one does not reach this app; and a page of this app's does not run in one (else a card could run it as
 * the app). All of it, or frames are as before for as long as this page is open.
 * `why` (for 错误日志): '' while it is on; 'untried'; 'chosen' (turned off there); 'platform' (platformSeen); 'failed' (the
 * trial's answer is no); 'unguarded' (the app's page may be framed); 'silent' (no answer); 'broke' (a card's frame did not
 * come up, or an inner page stayed out of reach). The last two are remembered for this browser and version of the app:
 * after 'silent' the next frame is not held up, and it is tried for the time after; after 'broke' it is not tried again.
 */
export function createFrameWorld({ store = () => localStorage, wait = 4000 } = {}) {
  const kept = key => {
    try {
      return store().getItem(key)
    } catch {
      return null
    }
  }
  const keep = (key, value) => {
    try {
      if (value === null) store().removeItem(key)
      else store().setItem(key, value)
    } catch {}
  }
  let about = {}
  const mark = why => `${why} ${about.version ?? ''} ${navigator.userAgent}`
  let settled = null
  const world = {
    on: false,
    why: 'untried',
    get apart() {
      return kept(APART_KEY) === '1'
    },
    setApart: yes => {
      keep(APART_KEY, yes ? '1' : null)
      // The player's own word: what went wrong before is tried anew.
      if (!yes) keep(FAILED_KEY, null)
    },
    about: given => { about = { ...about, ...given } },
    settled: () => (settled = settled ?? start()),
    broke: () => {
      keep(FAILED_KEY, mark('broke'))
      world.on = false
      world.why = 'broke'
    },
  }
  const decide = why => {
    if (world.why !== 'untried') return
    world.why = why
    world.on = !why
  }
  /** Whether the server's word that no page may frame this app's comes through to this browser (a proxy may take it off). */
  const guarded = () => fetch(FRAMED_PAGE, { cache: 'no-store' }).then(async answer => answer.ok && /frame-ancestors 'none'/.test(answer.headers.get('content-security-policy') ?? '') && /agentTavernFramed/.test(await answer.text()), () => false)
  function start() {
    if (world.apart) return Promise.resolve(decide('chosen'))
    if (!platformSeen(navigator.userAgent, about)) return Promise.resolve(decide('platform'))
    if (kept(FAILED_KEY) === mark('broke')) return Promise.resolve(decide('broke'))
    const silent = kept(FAILED_KEY) === mark('silent')
    if (silent) decide('silent')
    return new Promise(resolve => {
      const key = String(Math.random()).slice(2)
      const frame = document.createElement('iframe')
      const header = guarded()
      const done = (why, failed) => {
        clearTimeout(timer)
        removeEventListener('message', hear)
        frame.remove()
        keep(FAILED_KEY, failed ? mark('silent') : null)
        decide(why)
        resolve()
      }
      const timer = setTimeout(() => done('silent', true), wait)
      async function hear({ source, data }) {
        if (source !== frame.contentWindow || !data) return
        if (data.agentTavernPage === 'trial' && data.agentTavernKey === key) source.postMessage(pageAnswer({ page: `<!doctype html><html><head>${PAUSE}</head><body><script>(${trial.toString()})(${JSON.stringify(location.origin + FRAMED_PAGE)})</` + 'script></body></html>' }), '*')
        else if (data.agentTavernWorld && typeof data.agentTavernWorld === 'object') {
          const { apart, together, framed } = data.agentTavernWorld
          let reached = true
          try {
            reached = Boolean(frame.contentDocument)
          } catch {
            reached = false
          }
          const held = (await header) && framed === false
          done(!apart || !together || reached ? 'failed' : held ? '' : 'unguarded', false)
        }
      }
      addEventListener('message', hear)
      frame.setAttribute('sandbox', 'allow-scripts allow-same-origin')
      frame.setAttribute('aria-hidden', 'true')
      frame.tabIndex = -1
      frame.style.cssText = 'position:fixed;width:1px;height:1px;left:-9px;top:0;border:0;visibility:hidden'
      frame.src = loadingAddress('trial', key)
      document.body.append(frame)
      if (silent) resolve()
    })
  }
  return world
}

export const frameWorld = createFrameWorld()

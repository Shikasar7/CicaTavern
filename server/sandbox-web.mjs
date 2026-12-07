// What a card's code finds in a browser and QuickJS has not: put into each of the server's sandboxes (the 变量规则
// schema.mjs, the templates template.mjs, the card scripts card-scripts.mjs), so code that runs in SillyTavern's page
// runs there too. As source text (`(${browserBasics})()`): it uses nothing from outside itself, reaches no host
// object, and sets only what the sandbox has not got already (a sandbox's own, set after, stays its own).
//
// Not a browser: no network (fetch, real URLs fetched), no page (document, Event), no real clock for timers (what is
// put off runs once the code in hand is done, in order of its delay), and crypto's numbers are Math.random's.
export function browserBasics() {
  const g = globalThis
  const missing = name => typeof g[name] === 'undefined'
  const define = (name, value) => {
    if (missing(name)) Object.defineProperty(g, name, { value, writable: true, configurable: true, enumerable: false })
  }

  // ── console: quiet ──
  const quiet = () => {}
  define('console', { log: quiet, info: quiet, debug: quiet, warn: quiet, error: quiet, trace: quiet, table: quiet, dir: quiet, group: quiet, groupCollapsed: quiet, groupEnd: quiet, time: quiet, timeEnd: quiet, assert: quiet, count: quiet })

  // ── structuredClone: a deep copy (Dates, RegExps, Maps, Sets, typed arrays, loops kept; a function refused) ──
  define('structuredClone', value => {
    const made = new Map()
    const copy = at => {
      if (typeof at === 'function' || typeof at === 'symbol') {
        const error = new Error(`${typeof at === 'function' ? 'function' : 'Symbol'} could not be cloned.`)
        error.name = 'DataCloneError'
        throw error
      }
      if (at === null || typeof at !== 'object') return at
      if (made.has(at)) return made.get(at)
      let out
      if (at instanceof Date) out = new Date(at.getTime())
      else if (at instanceof RegExp) out = new RegExp(at.source, at.flags)
      else if (ArrayBuffer.isView(at)) out = new at.constructor(at)
      else if (at instanceof ArrayBuffer) out = at.slice(0)
      else if (at instanceof Error) {
        out = new Error(at.message)
        out.name = at.name
      } else if (at instanceof Map) {
        out = new Map()
        made.set(at, out)
        for (const [key, item] of at) out.set(copy(key), copy(item))
        return out
      } else if (at instanceof Set) {
        out = new Set()
        made.set(at, out)
        for (const item of at) out.add(copy(item))
        return out
      } else {
        out = Array.isArray(at) ? [] : {}
        made.set(at, out)
        for (const key of Object.keys(at)) out[key] = copy(at[key])
        return out
      }
      made.set(at, out)
      return out
    }
    return copy(value)
  })

  // ── Timers: on a clock of their own, run once the code in hand is done (the sandbox's pending jobs), the sooner
  // first. What is put off a little (a debounce, a "next tick") runs; what is put off past a few seconds of that clock,
  // or a timer that keeps setting itself again (polling for a page that is not here), stops: never the time it would
  // take, only a few hundred runs ──
  const LATER_MS = 3000
  const MOST_RUNS = 300
  let nextTimer = 0
  let clock = 0
  let since = 0
  let runs = 0
  let inTimer = false
  const timers = new Map()
  let draining = false
  const drain = () => {
    if (draining) return
    draining = true
    // After what else is waiting to run next (a browser runs its promises' work before any timer): a few turns later.
    const after = (turns, fn) => (turns ? Promise.resolve().then(() => after(turns - 1, fn)) : fn())
    after(8, () => {
      draining = false
      const due = [...timers.entries()].sort((a, b) => a[1].at - b[1].at || a[0] - b[0])[0]
      if (!due) return
      const [id, timer] = due
      if (timer.at - since > LATER_MS || runs >= MOST_RUNS) {
        timers.clear()
        return
      }
      timers.delete(id)
      clock = Math.max(clock, timer.at)
      runs += 1
      inTimer = true
      try {
        timer.fn(...timer.args)
      } finally {
        inTimer = false
        if (timers.size) drain()
      }
    })
  }
  define('queueMicrotask', fn => {
    Promise.resolve().then(fn)
  })
  define('setTimeout', (fn, ms = 0, ...args) => {
    const id = ++nextTimer
    if (typeof fn === 'function') {
      // A new run of timers starts from what was put off while none was waiting (not from a timer of the run).
      if (!timers.size && !draining && !inTimer) {
        since = clock
        runs = 0
      }
      timers.set(id, { fn, args, at: clock + Math.max(0, Number(ms) || 0) })
      drain()
    }
    return id
  })
  define('clearTimeout', id => {
    timers.delete(id)
  })
  // A repeating timer would never let the code finish: it does not run.
  define('setInterval', () => ++nextTimer)
  define('clearInterval', () => {})
  define('requestAnimationFrame', fn => g.setTimeout(() => fn(Date.now()), 16))
  define('cancelAnimationFrame', id => g.clearTimeout(id))
  const started = Date.now()
  define('performance', { now: () => Date.now() - started, timeOrigin: started, mark: quiet, measure: quiet })

  // ── Base64 (atob/btoa: Latin-1, as the browser's) ──
  const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
  const invalid = what => {
    const error = new Error(what)
    error.name = 'InvalidCharacterError'
    return error
  }
  define('btoa', input => {
    const text = String(input)
    let out = ''
    for (let i = 0; i < text.length; i += 3) {
      const a = text.charCodeAt(i)
      const b = text.charCodeAt(i + 1)
      const c = text.charCodeAt(i + 2)
      if (a > 255 || b > 255 || c > 255) throw invalid('The string to be encoded contains characters outside of the Latin1 range.')
      const n = (a << 16) | ((b || 0) << 8) | (c || 0)
      out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63] + (i + 1 < text.length ? B64[(n >> 6) & 63] : '=') + (i + 2 < text.length ? B64[n & 63] : '=')
    }
    return out
  })
  define('atob', input => {
    const text = String(input).replace(/[\t\n\f\r ]+/g, '').replace(/={1,2}$/, '')
    if (text.length % 4 === 1 || /[^A-Za-z0-9+/]/.test(text)) throw invalid('The string to be decoded is not correctly encoded.')
    let out = ''
    let bits = 0
    let value = 0
    for (const ch of text) {
      value = (value << 6) | B64.indexOf(ch)
      bits += 6
      if (bits >= 8) {
        bits -= 8
        out += String.fromCharCode((value >> bits) & 255)
      }
    }
    return out
  })

  // ── UTF-8 (TextEncoder/TextDecoder) ──
  define('TextEncoder', class TextEncoder {
    get encoding() {
      return 'utf-8'
    }
    encode(input = '') {
      const bytes = []
      for (const ch of String(input)) {
        let code = ch.codePointAt(0)
        if (code >= 0xd800 && code <= 0xdfff) code = 0xfffd
        if (code < 0x80) bytes.push(code)
        else if (code < 0x800) bytes.push(0xc0 | (code >> 6), 0x80 | (code & 63))
        else if (code < 0x10000) bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 63), 0x80 | (code & 63))
        else bytes.push(0xf0 | (code >> 18), 0x80 | ((code >> 12) & 63), 0x80 | ((code >> 6) & 63), 0x80 | (code & 63))
      }
      return new Uint8Array(bytes)
    }
  })
  define('TextDecoder', class TextDecoder {
    constructor(label = 'utf-8') {
      if (!/^utf-?8$/i.test(String(label))) throw new RangeError(`The encoding "${label}" is not supported here`)
    }
    get encoding() {
      return 'utf-8'
    }
    decode(input) {
      if (input === undefined) return ''
      const bytes = input instanceof ArrayBuffer ? new Uint8Array(input) : new Uint8Array(input.buffer ?? input, input.byteOffset ?? 0, input.byteLength ?? input.length)
      let out = ''
      for (let i = 0; i < bytes.length; ) {
        const a = bytes[i]
        const need = a < 0x80 ? 0 : a >= 0xf0 && a < 0xf8 ? 3 : a >= 0xe0 ? 2 : a >= 0xc0 ? 1 : -1
        let code = need === 0 ? a : need === 1 ? a & 31 : need === 2 ? a & 15 : a & 7
        let ok = need >= 0 && i + need < bytes.length + (need === 0 ? 1 : 0)
        for (let k = 1; ok && k <= need; k++) {
          const next = bytes[i + k]
          if ((next & 0xc0) !== 0x80) ok = false
          else code = (code << 6) | (next & 63)
        }
        if (!ok) {
          out += '�'
          i += 1
          continue
        }
        out += String.fromCodePoint(code)
        i += need + 1
      }
      return out
    }
  })

  // ── crypto: random numbers and ids (not for secrets) ──
  define('crypto', {
    getRandomValues(array) {
      const size = array.BYTES_PER_ELEMENT * 8
      for (let i = 0; i < array.length; i++) {
        const n = Math.floor(Math.random() * 2 ** Math.min(size, 32))
        array[i] = size === 64 ? BigInt(n) : n
      }
      return array
    },
    randomUUID() {
      const hex = [...Array(32)].map(() => Math.floor(Math.random() * 16).toString(16))
      hex[12] = '4'
      hex[16] = ((parseInt(hex[16], 16) & 3) | 8).toString(16)
      const s = hex.join('')
      return `${s.slice(0, 8)}-${s.slice(8, 12)}-${s.slice(12, 16)}-${s.slice(16, 20)}-${s.slice(20)}`
    },
  })

  // ── URLSearchParams and URL (parsed, never fetched) ──
  const decode = text => {
    try {
      return decodeURIComponent(text.replace(/\+/g, ' '))
    } catch {
      return text
    }
  }
  const encode = text => encodeURIComponent(text).replace(/%20/g, '+').replace(/[!'()~]/g, ch => '%' + ch.charCodeAt(0).toString(16).toUpperCase())
  class URLSearchParams {
    constructor(init = '') {
      this._list = []
      if (init instanceof URLSearchParams) this._list = init._list.map(pair => [...pair])
      else if (Array.isArray(init)) for (const [key, value] of init) this._list.push([String(key), String(value)])
      else if (init && typeof init === 'object') for (const key of Object.keys(init)) this._list.push([key, String(init[key])])
      else
        for (const part of String(init).replace(/^\?/, '').split('&')) {
          if (!part) continue
          const at = part.indexOf('=')
          this._list.push(at < 0 ? [decode(part), ''] : [decode(part.slice(0, at)), decode(part.slice(at + 1))])
        }
    }
    get size() {
      return this._list.length
    }
    append(key, value) {
      this._list.push([String(key), String(value)])
      this._changed?.()
    }
    delete(key) {
      this._list = this._list.filter(([k]) => k !== String(key))
      this._changed?.()
    }
    get(key) {
      const found = this._list.find(([k]) => k === String(key))
      return found ? found[1] : null
    }
    getAll(key) {
      return this._list.filter(([k]) => k === String(key)).map(([, v]) => v)
    }
    has(key) {
      return this._list.some(([k]) => k === String(key))
    }
    set(key, value) {
      const at = this._list.findIndex(([k]) => k === String(key))
      if (at < 0) this._list.push([String(key), String(value)])
      else this._list = this._list.filter(([k], i) => k !== String(key) || i === at).map((pair, i) => (i === at ? [String(key), String(value)] : pair))
      this._changed?.()
    }
    sort() {
      this._list.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
      this._changed?.()
    }
    forEach(fn, self) {
      for (const [key, value] of this._list) fn.call(self, value, key, this)
    }
    keys() {
      return this._list.map(([k]) => k)[Symbol.iterator]()
    }
    values() {
      return this._list.map(([, v]) => v)[Symbol.iterator]()
    }
    entries() {
      return this._list.map(pair => [...pair])[Symbol.iterator]()
    }
    [Symbol.iterator]() {
      return this.entries()
    }
    toString() {
      return this._list.map(([k, v]) => `${encode(k)}=${encode(v)}`).join('&')
    }
  }
  define('URLSearchParams', URLSearchParams)
  const DEFAULT_PORT = { 'http:': '80', 'https:': '443', 'ws:': '80', 'wss:': '443', 'ftp:': '21' }
  const URL_PARTS = /^([a-zA-Z][a-zA-Z0-9+.-]*:)(?:\/\/(?:([^:@/?#]*)(?::([^@/?#]*))?@)?(\[[^\]]*\]|[^:/?#]*)(?::(\d*))?)?([^?#]*)(\?[^#]*)?(#.*)?$/
  class URL {
    constructor(input, base) {
      let text = String(input).trim()
      if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(text)) {
        if (base === undefined) throw new TypeError(`Invalid URL: ${text}`)
        const from = new URL(base)
        if (text.startsWith('//')) text = from.protocol + text
        else if (text.startsWith('/')) text = from.origin + text
        else if (text.startsWith('?')) text = from.origin + from.pathname + text
        else if (text.startsWith('#')) text = from.origin + from.pathname + from.search + text
        else text = from.origin + from.pathname.replace(/[^/]*$/, '') + text
      }
      const m = URL_PARTS.exec(text)
      if (!m) throw new TypeError(`Invalid URL: ${text}`)
      this.protocol = m[1].toLowerCase()
      this.username = m[2] ?? ''
      this.password = m[3] ?? ''
      this.hostname = (m[4] ?? '').toLowerCase()
      this.port = m[5] && m[5] !== DEFAULT_PORT[this.protocol] ? m[5] : ''
      const segments = []
      for (const part of (m[6] || (this.hostname ? '/' : '')).split('/')) {
        if (part === '..') segments.length > 1 && segments.pop()
        else if (part !== '.') segments.push(part)
      }
      this.pathname = segments.join('/') || (this.hostname ? '/' : '')
      this.hash = m[8] && m[8] !== '#' ? m[8] : ''
      this.searchParams = new URLSearchParams(m[7] ?? '')
      this._search = m[7] && m[7] !== '?' ? m[7] : ''
      this.searchParams._changed = () => {
        const s = this.searchParams.toString()
        this._search = s ? `?${s}` : ''
      }
    }
    get search() {
      return this._search
    }
    set search(value) {
      const s = String(value)
      this._search = s && s !== '?' ? (s.startsWith('?') ? s : `?${s}`) : ''
      const own = this.searchParams._changed
      this.searchParams = new URLSearchParams(this._search)
      this.searchParams._changed = own
    }
    get host() {
      return this.hostname + (this.port ? `:${this.port}` : '')
    }
    get origin() {
      return this.hostname ? `${this.protocol}//${this.host}` : 'null'
    }
    get href() {
      const auth = this.username ? `${this.username}${this.password ? `:${this.password}` : ''}@` : ''
      return `${this.protocol}${this.hostname || this.protocol === 'file:' ? '//' : ''}${auth}${this.host}${this.pathname}${this.search}${this.hash}`
    }
    toString() {
      return this.href
    }
    toJSON() {
      return this.href
    }
    static canParse(input, base) {
      try {
        new URL(input, base)
        return true
      } catch {
        return false
      }
    }
  }
  define('URL', URL)

  // ── Intl and toLocale…: numbers grouped by thousands, dates as zh-CN writes them (年/月/日 numbers, 24-hour) ──
  const pad = n => String(n).padStart(2, '0')
  const groupDigits = (value, options = {}) => {
    const n = Number(value)
    if (!Number.isFinite(n)) return Number.isNaN(n) ? 'NaN' : n > 0 ? '∞' : '-∞'
    const style = options.style ?? 'decimal'
    const scaled = style === 'percent' ? n * 100 : n
    const min = options.minimumFractionDigits ?? (style === 'currency' ? 2 : 0)
    const max = Math.max(min, options.maximumFractionDigits ?? (style === 'currency' ? 2 : style === 'percent' ? 0 : 3))
    let text = Math.abs(scaled).toFixed(max)
    if (max > min) text = text.replace(new RegExp(`(\\.\\d{${min}}\\d*?)0+$`), '$1').replace(/\.$/, '')
    let [whole, part] = text.split('.')
    if (options.useGrouping !== false) whole = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
    const body = part ? `${whole}.${part}` : whole
    const sign = scaled < 0 && Number(text) !== 0 ? '-' : ''
    if (style === 'percent') return `${sign}${body}%`
    if (style === 'currency') {
      const symbol = { CNY: '¥', JPY: 'JP¥', USD: 'US$', EUR: '€', GBP: '£' }[String(options.currency ?? '').toUpperCase()] ?? `${options.currency ?? ''} `
      return `${sign}${symbol}${body}`
    }
    return sign + body
  }
  const datePart = (d, options = {}) => {
    const parts = []
    const some = options.year || options.month || options.day || options.weekday
    if (!some && !options.hour && !options.minute) return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`
    if (options.year || options.month || options.day) {
      const y = options.year ? `${d.getFullYear()}年` : ''
      const m = options.month ? `${options.month === '2-digit' ? pad(d.getMonth() + 1) : d.getMonth() + 1}月` : ''
      const day = options.day ? `${options.day === '2-digit' ? pad(d.getDate()) : d.getDate()}日` : ''
      parts.push(options.month === 'numeric' || options.month === '2-digit' ? [options.year ? d.getFullYear() : null, options.month ? (options.month === '2-digit' ? pad(d.getMonth() + 1) : d.getMonth() + 1) : null, options.day ? (options.day === '2-digit' ? pad(d.getDate()) : d.getDate()) : null].filter(x => x !== null).join('/') : y + m + day)
    }
    if (options.weekday) parts.push(`星期${'日一二三四五六'[d.getDay()]}`)
    return parts.join(' ')
  }
  const timePart = (d, options = {}) => {
    if (!options.hour && !options.minute && !options.second) return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
    return [options.hour ? pad(d.getHours()) : null, options.minute ? pad(d.getMinutes()) : null, options.second ? pad(d.getSeconds()) : null].filter(x => x !== null).join(':')
  }
  const formatDate = (d, options = {}) => {
    if (Number.isNaN(d.getTime())) return 'Invalid Date'
    const wantsDate = options.year || options.month || options.day || options.weekday || options.dateStyle
    const wantsTime = options.hour || options.minute || options.second || options.timeStyle
    if (!wantsDate && !wantsTime) return `${datePart(d)} ${timePart(d)}`
    return [wantsDate ? datePart(d, options.dateStyle ? {} : options) : null, wantsTime ? timePart(d, options.timeStyle ? {} : options) : null].filter(Boolean).join(' ')
  }
  Number.prototype.toLocaleString = function (_locales, options) {
    return groupDigits(this, options)
  }
  if (typeof BigInt === 'function') BigInt.prototype.toLocaleString = function () {
    return String(this).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  }
  Date.prototype.toLocaleDateString = function (_locales, options = {}) {
    return Number.isNaN(this.getTime()) ? 'Invalid Date' : datePart(this, options)
  }
  Date.prototype.toLocaleTimeString = function (_locales, options = {}) {
    return Number.isNaN(this.getTime()) ? 'Invalid Date' : timePart(this, options)
  }
  Date.prototype.toLocaleString = function (_locales, options = {}) {
    return formatDate(this, options)
  }
  const resolved = locale => (Array.isArray(locale) ? locale[0] : locale) || 'zh-CN'
  define('Intl', {
    NumberFormat: class NumberFormat {
      constructor(locale, options = {}) {
        this._locale = resolved(locale)
        this._options = { ...options }
        // Bound, as the browser's: handed on as a function by itself (list.map(format.format)).
        this.format = value => groupDigits(value, this._options)
      }
      formatToParts(value) {
        return [{ type: 'literal', value: this.format(value) }]
      }
      resolvedOptions() {
        return { locale: this._locale, numberingSystem: 'latn', style: 'decimal', ...this._options }
      }
      static supportedLocalesOf(locales) {
        return [].concat(locales ?? [])
      }
    },
    DateTimeFormat: class DateTimeFormat {
      constructor(locale, options = {}) {
        this._locale = resolved(locale)
        this._options = { ...options }
        // Bound, as the browser's.
        this.format = (date = Date.now()) => {
          const d = date instanceof Date ? date : new Date(date)
          const o = this._options
          return o.year || o.month || o.day || o.weekday || o.hour || o.minute || o.second || o.dateStyle || o.timeStyle ? formatDate(d, o) : datePart(d)
        }
      }
      formatToParts(date) {
        return [{ type: 'literal', value: this.format(date) }]
      }
      resolvedOptions() {
        return { locale: this._locale, calendar: 'gregory', numberingSystem: 'latn', timeZone: 'Asia/Shanghai', ...this._options }
      }
      static supportedLocalesOf(locales) {
        return [].concat(locales ?? [])
      }
    },
    Collator: class Collator {
      constructor(locale, options = {}) {
        // Bound, as the browser's: list.sort(collator.compare).
        this.compare = (a, b) => {
          const x = String(a)
          const y = String(b)
          if (options.numeric) {
            const nx = Number(x)
            const ny = Number(y)
            if (Number.isFinite(nx) && Number.isFinite(ny)) return nx - ny
          }
          return x < y ? -1 : x > y ? 1 : 0
        }
      }
    },
    PluralRules: class PluralRules {
      select(n) {
        return Number(n) === 1 ? 'one' : 'other'
      }
    },
    RelativeTimeFormat: class RelativeTimeFormat {
      format(value, unit) {
        const n = Number(value)
        const name = { second: '秒', minute: '分钟', hour: '小时', day: '天', week: '周', month: '个月', year: '年' }[String(unit).replace(/s$/, '')] ?? String(unit)
        return n < 0 ? `${-n}${name}前` : `${n}${name}后`
      }
    },
    getCanonicalLocales: locales => [].concat(locales ?? []),
  })
}

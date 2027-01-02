// @ts-check
// What the page reads as it starts, until the chat shows. It waits for each of these, and one that gets no answer kept
// it blank for good (an iPhone 17 Pro Max, 2027-01-02: a phone's app stopped halfway through its start, or the phone's
// server not listening yet as it comes back). So while the page starts they are asked again. Reads only: nothing is
// written twice.

// This device's own records, answered without going online (web/app.js boot, selectCard, prepareSelection).
const READS = /^\/api\/(?:update$|(?:status|health|settings|regex|global-scripts|blockwords|personas|worldbooks|content-update|workshop\/trust-marks|presets\/[\w-]+|cards(?:\/group-order|\/[\w-]+(?:\/game)?)?|chats(?:\/[\w-]+(?:\/frame-info)?)?)(?:\?|$))/
/** Whether the start waits for this address. @param {string} path */
export const isStartRead = path => READS.test(path)

// Without an answer for this long it is either lost or still being worked on. A phone's server does one thing at a time
// and finishes what nobody waits for any more, so asked again while it works it only takes longer. It is asked something
// small first: answered, it has nothing of ours on its hands, and the read is asked once more beside the first (then,
// twice as long after, a third time). The first is never let go for that: it may be on its way after all.
const NO_ANSWER_MS = 8000
const MOST_ASKED = 3
// Not even the small one answered for this long: nothing comes through, most likely as lost ones hold all of the few
// connections a page has. The oldest gives its own back.
const NOTHING_MS = 45_000
// The connection went: the phone's server listens again within two seconds of waking (server/relisten.mjs).
const CUT_OFF_MS = [400, 1200, 3000]

// Asked again past the browser's store: it holds a second request for an address back until the first is done.
const ANEW = Object.freeze({ cache: /** @type {const} */ ('no-store') })

/** @type {Promise<boolean> | null} */
let asking = null
/** Whether the server answers something small now; one question for all who ask meanwhile. */
function answersNow() {
  if (asking) return asking
  const own = new AbortController()
  const timer = setTimeout(() => own.abort(), 3000)
  asking = fetch('/api/health', { cache: 'no-store', signal: own.signal }).then(res => res.ok, () => false).finally(() => {
    clearTimeout(timer)
    asking = null
  })
  return asking
}

/**
 * `ask` until it is answered. → its first good answer, a bad one when no other is on its way; thrown when the connection
 * went each time.
 * @template T
 * @param {(signal: AbortSignal, more?: RequestInit) => Promise<T>} ask
 * @param {{ good?: (answer: T) => boolean, alive?: () => Promise<boolean>, noAnswer?: number, nothing?: number, cutOff?: number[] }} [options]
 * @returns {Promise<T>}
 */
export function askAgain(ask, { good = () => true, alive = answersNow, noAnswer = NO_ANSWER_MS, nothing = NOTHING_MS, cutOff = CUT_OFF_MS } = {}) {
  return new Promise((resolve, reject) => {
    /** @type {AbortController[]} */
    const out = []
    /** @type {ReturnType<typeof setTimeout> | undefined} */
    let timer
    let asked = 0
    let cuts = 0
    let over = false
    /** A bad answer that came while another was on its way. @type {{ answer: T } | null} */
    let bad = null
    let since = Date.now()
    const end = () => {
      over = true
      clearTimeout(timer)
      for (const one of out) one.abort()
    }
    const look = async () => {
      const at = asked
      const answered = await alive()
      if (over || !out.length || asked !== at) return
      if (bad && asked >= MOST_ASKED) {
        end()
        return resolve(bad.answer)
      }
      if (answered && asked < MOST_ASKED) {
        // Between the first and this one.
        if (out.length > 1) out.pop()?.abort()
        return send()
      }
      if (!answered && Date.now() - since >= nothing) {
        out.shift()?.abort()
        since = Date.now()
        return send()
      }
      timer = setTimeout(look, noAnswer)
    }
    const send = () => {
      const own = new AbortController()
      out.push(own)
      asked++
      clearTimeout(timer)
      timer = setTimeout(look, noAnswer * asked)
      /** One that was let go says nothing any more. */
      const mine = () => {
        const at = out.indexOf(own)
        if (over || at < 0) return false
        out.splice(at, 1)
        return true
      }
      ask(own.signal, asked > 1 ? ANEW : undefined).then(answer => {
        if (!mine()) return
        if (!good(answer) && out.length) return void (bad = { answer })
        end()
        resolve(answer)
      }, error => {
        // Another is still on its way.
        if (!mine() || out.length) return
        const pause = cutOff[cuts++]
        clearTimeout(timer)
        if (pause) timer = setTimeout(send, pause)
        else {
          end()
          reject(error)
        }
      })
    }
    send()
  })
}

/**
 * How the start goes, for the page (said once it takes long) and for the iPhone app, which looks at it after the app was
 * away (ios/ MainViewController.lookAtPage): `state` 'reading', 'asking' (the player has a question before them: not
 * stuck) or 'done', and how many `answers` have come.
 * @param {{ placed: () => boolean, slow: () => void, slowAfter?: number }} options - placed(): the chat, or the page without one,
 *   shows; slow(): called once, when it still does not after `slowAfter` ms of waiting
 */
export function createStart({ placed, slow, slowAfter = 25_000 }) {
  let answers = 0
  let asking = false
  let late = false
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let timer
  const watch = () => {
    timer = setTimeout(() => {
      if (placed()) return
      late = true
      slow()
    }, slowAfter)
  }
  watch()
  return {
    get state() { return placed() ? 'done' : asking ? 'asking' : 'reading' },
    get answers() { return answers },
    get late() { return late },
    /** One of the start's reads, asked again as needed. @template T @param {(signal: AbortSignal, more?: RequestInit) => Promise<T>} ask @param {(answer: T) => boolean} [good] */
    async read(ask, good) {
      const answer = await askAgain(ask, { good })
      answers++
      return answer
    },
    /** A question to the player, who takes as long as they like. @template T @param {() => Promise<T>} question */
    async ask(question) {
      clearTimeout(timer)
      asking = true
      try {
        return await question()
      } finally {
        asking = false
        watch()
      }
    },
  }
}

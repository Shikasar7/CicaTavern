// 立绘微动 (plans/31): a 立绘 on the stage drawn by a small WebGL 1 shader that breathes, blinks, sways what its mask
// marks and shifts by depth after the pointer or the phone's tilt. One canvas a picture, standing in for its <img>;
// one animation loop for all of them, running only while one can be seen. Pictures without extra pictures, or a
// device that cannot (or should not), breathe as a whole in CSS instead (.vn-actor img.breathing); see liveMode.
import { blinkWeights, bodyRows, createTracks, eyeBand, liveMode, sameShape, springTo } from '/shared/sprite-live.js'

const VERTEX = `
attribute vec2 a_pos;
varying vec2 v_uv;
void main() {
  v_uv = vec2(a_pos.x * 0.5 + 0.5, 0.5 - a_pos.y * 0.5);
  gl_Position = vec4(a_pos, 0.0, 1.0);
}`

// Offsets are worked out in units of the picture's height (o), then turned into texture units (x / aspect).
// Each pixel takes its colour from where the motion says it came from (an inverse warp), so edges move too.
const FRAGMENT = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform sampler2D u_img;
uniform sampler2D u_depth;
uniform sampler2D u_mask;
uniform sampler2D u_blink;
uniform sampler2D u_half;
uniform float u_breath;
uniform float u_lean;
uniform float u_time;
uniform float u_shut;
uniform float u_halfW;
uniform float u_aspect;
uniform float u_depthRef;
uniform float u_useG;
uniform float u_hasBlink;
uniform vec2 u_ptr;
uniform vec4 u_band;
uniform vec4 u_body;
uniform vec4 u_band2;
varying vec2 v_uv;

// One eye's box, its edges feathered: where the half-shut and shut pictures replace the open eyes.
float eyeArea(vec4 band, vec2 src) {
  vec2 size = band.zw - band.xy;
  if (size.y <= 0.0) return 0.0;
  vec2 soft = size * vec2(0.12, 0.22);
  return smoothstep(band.x, band.x + soft.x, src.x) * (1.0 - smoothstep(band.z - soft.x, band.z, src.x))
    * smoothstep(band.y, band.y + soft.y, src.y) * (1.0 - smoothstep(band.w - soft.y, band.w, src.y));
}

void main() {
  vec2 uv = v_uv;
  float top = u_body.x;
  float shoulder = u_body.y;
  float waist = u_body.z;
  float axis = u_body.w;
  vec4 m = texture2D(u_mask, uv);
  float d = texture2D(u_depth, uv).r;
  vec2 o = vec2(0.0);

  // Breath: still below the waist, rising to whole at the shoulders; the head rides on them. The chest widens a hair.
  float wb = 1.0 - smoothstep(shoulder, waist, uv.y);
  wb = mix(wb, m.g, u_useG);
  float chest = smoothstep(top + (shoulder - top) * 0.5, shoulder, uv.y) * (1.0 - smoothstep(shoulder, waist, uv.y));
  o.y -= u_breath * 0.0030 * wb;
  o.x += u_breath * 0.010 * chest * (uv.x - axis) * u_aspect;

  // The slow lean: nothing at the feet, the most at the head, bending rather than tipping.
  o.x += u_lean * 0.0026 * pow(1.0 - uv.y, 1.6);

  // Sway: what the mask marks, a wave running down it (the tips later and further), two rates so it never ticks.
  float gust = 0.78 + 0.22 * sin(u_time * 0.41);
  float wave = sin(u_time * 1.35 - uv.y * 5.5) + 0.35 * sin(u_time * 2.9 - uv.y * 9.0 + 1.7);
  o.x += m.r * 0.0048 * gust * wave;
  o.y += m.r * 0.0010 * gust * cos(u_time * 1.1 - uv.y * 4.0);

  // Parallax: everything a little, the near more and the far less (white is near).
  float layer = d - u_depthRef;
  o -= u_ptr * vec2(0.0030 + 0.0090 * layer, 0.0018 + 0.0050 * layer);

  vec2 src = uv - vec2(o.x / u_aspect, o.y);
  if (src.x < 0.0 || src.x > 1.0 || src.y < 0.0 || src.y > 1.0) {
    gl_FragColor = vec4(0.0);
    return;
  }
  vec4 col = texture2D(u_img, src);
  if (u_hasBlink > 0.5 && u_shut + u_halfW > 0.001) {
    // A blink: the half-shut, then the shut eyes in place of the open ones, as drawn blinks are.
    float area = max(eyeArea(u_band, src), eyeArea(u_band2, src));
    vec3 halfShut = texture2D(u_half, src).rgb * col.a;
    vec3 shut = texture2D(u_blink, src).rgb * col.a;
    col.rgb = mix(col.rgb, halfShut, u_halfW * area);
    col.rgb = mix(col.rgb, shut, u_shut * area);
  }
  gl_FragColor = col;
}`

const MAX_PREPARED = 12
// Depth and sway are smooth (the maker keeps them at most 640 high): kept at their own size, at most this high, and
// stretched by the texture's linear filtering. Only the eyes' frames are kept as big as the picture.
const MAP_SIDE = 640

/**
 * @param opts.paused - () => true while the stage cannot be seen (the mode off, a picture over it)
 * @param opts.setting - () => the player's 立绘微动 switch (default on)
 * @param opts.changed - called when the mode changes (the stage draws its pictures again: canvases ↔ images)
 */
export function createSpriteLive({ paused = () => false, setting = () => true, changed = () => {} } = {}) {
  const items = new Set()
  const prepared = new Map()
  const env = { webgl: canMakeGl(), lost: 0, slow: false, saveData: Boolean(navigator.connection?.saveData), battery: null, memory: navigator.deviceMemory }
  const reducedQuery = matchMedia('(prefers-reduced-motion: reduce)')
  const fine = matchMedia('(pointer: fine)').matches
  let lastMode = mode()
  let frame = 0
  let last = 0
  let pointer = { x: 0, y: 0, vx: 0, vy: 0 }
  const target = { x: 0, y: 0 }
  const timing = { sum: 0, n: 0, over: 0 }

  function mode() {
    return liveMode({ setting: setting() !== false, reduced: reducedQuery.matches, ...env })
  }
  function recheck() {
    const now = mode()
    if (now !== lastMode) {
      lastMode = now
      changed(now)
    }
    wake()
  }
  reducedQuery.addEventListener?.('change', recheck)
  navigator.getBattery?.().then(battery => {
    const read = () => {
      env.battery = { level: battery.level, charging: battery.charging }
      recheck()
    }
    battery.addEventListener('levelchange', read)
    battery.addEventListener('chargingchange', read)
    read()
  }).catch(() => {})
  document.addEventListener('visibilitychange', wake)

  // ─── The pointer and the phone's tilt ──────────────────────────────
  let listening = false
  let tilt = null
  function listen() {
    if (listening) return
    listening = true
    addEventListener('pointermove', event => {
      if (event.pointerType !== 'mouse') return
      target.x = Math.max(-1, Math.min(1, event.clientX / innerWidth * 2 - 1))
      target.y = Math.max(-1, Math.min(1, event.clientY / innerHeight * 2 - 1))
    }, { passive: true })
    document.documentElement.addEventListener('pointerleave', () => {
      target.x = 0
      target.y = 0
    })
    // Tilt from where the phone was held, the rest point following slowly: it answers moving, not holding at an angle.
    const onTilt = event => {
      if (event.gamma == null || event.beta == null) return
      if (!tilt) tilt = { gamma: event.gamma, beta: event.beta }
      tilt.gamma += (event.gamma - tilt.gamma) * 0.01
      tilt.beta += (event.beta - tilt.beta) * 0.01
      target.x = Math.max(-1, Math.min(1, (event.gamma - tilt.gamma) / 18))
      target.y = Math.max(-1, Math.min(1, (event.beta - tilt.beta) / 18))
    }
    const askTilt = () => {
      const ask = globalThis.DeviceOrientationEvent?.requestPermission
      if (typeof ask === 'function') ask.call(DeviceOrientationEvent).then(answer => answer === 'granted' && addEventListener('deviceorientation', onTilt)).catch(() => {})
    }
    if (!fine && globalThis.DeviceOrientationEvent) {
      if (typeof DeviceOrientationEvent.requestPermission === 'function') addEventListener('pointerdown', askTilt, { once: true })
      else addEventListener('deviceorientation', onTilt)
    }
  }

  // ─── Pictures ─────────────────────────────────────────────────────

  /**
   * A picture's layers, made once and kept for the next time it shows (MAX_PREPARED of them).
   * @param src - the cut-out 立绘 (an object URL), as the stage shows it
   * @param urls - { depth?, blink?, mask? } addresses of its extra pictures
   * @param frame - how the cut-out was made from the file: { width, height } the file scaled, { x, y, w, h } kept of it
   */
  function prepare(src, urls, frame) {
    const key = `${src}|${urls.depth ?? ''}|${urls.blink ?? ''}|${urls.mask ?? ''}`
    if (prepared.has(key)) {
      const kept = prepared.get(key)
      prepared.delete(key)
      prepared.set(key, kept)
      return kept
    }
    const made = (async () => {
      const image = await loadImage(src)
      if (!image) return null
      const width = image.naturalWidth
      const height = image.naturalHeight
      const extra = async (url, map) => {
        if (!url) return null
        const picture = await loadImage(url)
        if (!picture || !sameShape(picture.naturalWidth, picture.naturalHeight, frame.width, frame.height)) return null
        if (!map) return aligned(picture, frame, width, height, 0)
        // A map: the part of it the cut-out keeps, at its own resolution (never above the picture's or MAP_SIDE), the
        // same shape as the picture so the shader's coordinates (0–1 across the whole) line up; blurred in proportion.
        const h = Math.max(1, Math.min(height, MAP_SIDE, Math.round(frame.h * picture.naturalHeight / frame.height)))
        const w = Math.max(1, Math.round(h * width / height))
        return aligned(picture, frame, w, h, Math.max(1, Math.round(Math.max(2, height / 220) * h / height)))
      }
      const [depth, mask, blink, half] = await Promise.all([extra(urls.depth, true), extra(urls.mask, true), extra(urls.blink, false), extra(urls.half, false)])
      if (!depth && !mask && !blink) {
        free(half)
        return null
      }
      // Reading the picture: where the body is (from a small copy, it is only rows), and the eyes' band.
      const small = Math.min(1, 360 / height)
      const sw = Math.max(1, Math.round(width * small))
      const sh = Math.max(1, Math.round(height * small))
      const pixels = drawn(image, sw, sh)
      const alpha = new Uint8Array(sw * sh)
      for (let i = 0; i < alpha.length; i++) alpha[i] = pixels[i * 4 + 3]
      const body = bodyRows(alpha, sw, sh)
      const band = blink ? eyeBand(drawn(image, sw * 2, sh * 2), drawn(blink, sw * 2, sh * 2), sw * 2, sh * 2, body.top) : null
      // Closed eyes the stage cannot find: never drawn, their canvases given back now (not when collected).
      if (!band) free(blink, half)
      return { image, width, height, depth, mask, blink: band ? blink : null, half: band ? half : null, band, body, depthRef: depth ? meanDepth(depth, pixels, sw, sh) : 0.5, useG: mask ? hasGreen(mask) : 0 }
    })().catch(error => {
      console.warn('live sprite failed', error)
      return null
    })
    prepared.set(key, made)
    while (prepared.size > MAX_PREPARED) {
      const [oldest, layers] = prepared.entries().next().value
      prepared.delete(oldest)
      // Its canvases given back: whatever awaited it has made its textures by then (they ran first, in order), and the
      // GL contexts on the stage keep their own copies. Released at once, not whenever collected: iOS Safari counts
      // the canvases' memory against a cap.
      layers.then(kept => kept && free(kept.depth, kept.mask, kept.blink, kept.half))
    }
    return made
  }

  /**
   * A canvas showing `src` alive, or null (the stage shows the <img>): the mode is not 'gl', it has no usable extra
   * pictures, or WebGL failed. `tracks` are the person's clocks (createTracks), shared by their pictures.
   */
  async function picture(src, urls, frame, tracks) {
    if (mode() !== 'gl' || !urls || !frame) return null
    const layers = await prepare(src, urls, frame)
    if (!layers || mode() !== 'gl') return null
    const canvas = document.createElement('canvas')
    canvas.width = layers.width
    canvas.height = layers.height
    canvas.className = 'vn-live'
    const gl = canvas.getContext('webgl', { premultipliedAlpha: true, alpha: true, antialias: false, preserveDrawingBuffer: false })
    if (!gl) {
      env.webgl = false
      recheck()
      return null
    }
    const item = setUp(gl, canvas, layers, tracks)
    if (!item) return null
    // The still picture, for whatever reads the stage as pictures (a snapshot): a WebGL canvas keeps nothing.
    canvas.still = layers.image
    // Lost by the browser (the GPU reset, too many contexts on the page; never our own release): the stage draws its
    // pictures again; a second time, WebGL is not used again this time the page is open.
    canvas.addEventListener('webglcontextlost', event => {
      if (item.released) return
      event.preventDefault()
      items.delete(item)
      item.observer?.disconnect()
      if (++env.lost >= 2) env.webgl = false
      lastMode = ''
      recheck()
    })
    items.add(item)
    item.observer = new IntersectionObserver(entries => {
      item.visible = entries.some(entry => entry.isIntersecting)
      wake()
    })
    item.observer.observe(canvas)
    listen()
    render(item, performance.now())
    wake()
    return canvas
  }

  /** A canvas taken off the stage: its loop entry and its context go at once. */
  function release(canvas) {
    for (const item of items) {
      if (item.canvas !== canvas) continue
      items.delete(item)
      item.observer?.disconnect()
      item.released = true
      item.gl.getExtension('WEBGL_lose_context')?.loseContext()
    }
  }

  function setUp(gl, canvas, layers, tracks) {
    const program = linked(gl)
    if (!program) return null
    gl.useProgram(program)
    const buffer = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW)
    const at = gl.getAttribLocation(program, 'a_pos')
    gl.enableVertexAttribArray(at)
    gl.vertexAttribPointer(at, 2, gl.FLOAT, false, 0, 0)
    const blank = [128, 128, 128, 255]
    texture(gl, 0, layers.image, true)
    texture(gl, 1, layers.depth, false, blank)
    texture(gl, 2, layers.mask, false, [0, 0, 0, 255])
    texture(gl, 3, layers.blink, false, blank)
    texture(gl, 4, layers.half, false, blank)
    const u = name => gl.getUniformLocation(program, name)
    gl.uniform1i(u('u_img'), 0)
    gl.uniform1i(u('u_depth'), 1)
    gl.uniform1i(u('u_mask'), 2)
    gl.uniform1i(u('u_blink'), 3)
    gl.uniform1i(u('u_half'), 4)
    gl.uniform1f(u('u_aspect'), layers.width / layers.height)
    gl.uniform1f(u('u_depthRef'), layers.depthRef)
    gl.uniform1f(u('u_useG'), layers.useG)
    gl.uniform1f(u('u_hasBlink'), layers.band ? 1 : 0)
    const none = { x0: 0, y0: 0, x1: 0, y1: 0 }
    const [first = none, second = none] = layers.band?.eyes ?? []
    gl.uniform4f(u('u_band'), first.x0, first.y0, first.x1, first.y1)
    gl.uniform4f(u('u_band2'), second.x0, second.y0, second.x1, second.y1)
    gl.uniform4f(u('u_body'), layers.body.top, layers.body.shoulder, layers.body.waist, layers.body.axis)
    return {
      canvas, gl, layers, tracks: tracks ?? createTracks(), visible: true, sized: false,
      uniforms: { breath: u('u_breath'), lean: u('u_lean'), time: u('u_time'), shut: u('u_shut'), half: u('u_halfW'), ptr: u('u_ptr') },
    }
  }

  /** Drawing resolution: as shown × the screen's density (at most 1.5), never more than the picture's own. */
  function size(item) {
    const shown = item.canvas.clientHeight
    if (!shown) return
    const height = Math.min(item.layers.height, Math.round(shown * Math.min(1.5, devicePixelRatio || 1)))
    const width = Math.round(height * item.layers.width / item.layers.height)
    if (item.canvas.height !== height) {
      item.canvas.height = height
      item.canvas.width = width
    }
    item.gl.viewport(0, 0, width, height)
    item.sized = true
  }

  function render(item, now) {
    const { gl, uniforms } = item
    if (!item.sized) size(item)
    const state = item.tracks.at(now)
    gl.uniform1f(uniforms.breath, state.breath)
    gl.uniform1f(uniforms.lean, state.lean)
    gl.uniform1f(uniforms.time, state.time)
    const eyes = blinkWeights(state.blink, Boolean(item.layers.half))
    gl.uniform1f(uniforms.shut, eyes.shut)
    gl.uniform1f(uniforms.half, eyes.half)
    gl.uniform2f(uniforms.ptr, pointer.x, pointer.y)
    gl.clearColor(0, 0, 0, 0)
    gl.clear(gl.COLOR_BUFFER_BIT)
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
  }

  // ─── The loop ────────────────────────────────────────────────────

  const running = () => !document.hidden && !paused() && [...items].some(item => item.visible && item.canvas.isConnected)

  function wake() {
    if (frame || !running()) return
    last = 0
    frame = requestAnimationFrame(tick)
  }

  function tick(now) {
    frame = 0
    if (!running()) return
    const interval = fine ? 1000 / 60 : 1000 / 30
    if (last && now - last < interval - 4) {
      frame = requestAnimationFrame(tick)
      return
    }
    const dt = last ? (now - last) / 1000 : 0
    if (last) measure(now - last, interval)
    last = now
    pointer = springTo(pointer, target, dt)
    for (const item of items) {
      if (!item.canvas.isConnected) {
        release(item.canvas)
        continue
      }
      if (item.visible) render(item, now)
    }
    frame = requestAnimationFrame(tick)
  }

  /** Too slow, twice running (~2 s each): the whole-picture breath from now on, this time the page is open. */
  function measure(delta, interval) {
    timing.sum += Math.min(delta, 250)
    timing.n++
    if (timing.sum < 2000) return
    const average = timing.sum / timing.n
    timing.over = average > Math.max(30, interval * 1.8) ? timing.over + 1 : 0
    timing.sum = 0
    timing.n = 0
    if (timing.over >= 2 && !env.slow) {
      env.slow = true
      recheck()
    }
  }

  window.addEventListener('resize', () => {
    for (const item of items) item.sized = false
  })

  return { mode, picture, release, wake, recheck, tracks: () => createTracks() }
}

// ─── Helpers ─────────────────────────────────────────────────────────

function canMakeGl() {
  try {
    const gl = document.createElement('canvas').getContext('webgl')
    if (!gl) return false
    gl.getExtension('WEBGL_lose_context')?.loseContext()
    return true
  } catch {
    return false
  }
}

function loadImage(src) {
  return new Promise(resolve => {
    const image = new Image()
    image.decoding = 'async'
    image.onload = () => resolve(image)
    image.onerror = () => resolve(null)
    image.src = src
  })
}

/** An extra picture scaled to the file's size and cut as the 立绘 was (frame), to width × height; blurred a little. */
function aligned(picture, frame, width, height, blur) {
  const canvas = Object.assign(document.createElement('canvas'), { width, height })
  const context = canvas.getContext('2d')
  if (blur) context.filter = `blur(${blur}px)`
  const sx = picture.naturalWidth / frame.width
  const sy = picture.naturalHeight / frame.height
  context.drawImage(picture, frame.x * sx, frame.y * sy, frame.w * sx, frame.h * sy, 0, 0, width, height)
  return canvas
}

function drawn(source, width, height) {
  const canvas = Object.assign(document.createElement('canvas'), { width, height })
  const context = canvas.getContext('2d', { willReadFrequently: true })
  context.drawImage(source, 0, 0, width, height)
  const { data } = context.getImageData(0, 0, width, height)
  free(canvas)
  return data
}

/** Canvases done with: their memory given back now (a canvas of no size holds none). */
function free(...canvases) {
  for (const canvas of canvases) {
    if (canvas) canvas.width = canvas.height = 0
  }
}

/** The depth the body sits at (its mean where the figure is): what does not move when the view shifts. */
function meanDepth(depth, pixels, width, height) {
  const values = drawn(depth, width, height)
  let sum = 0
  let n = 0
  for (let i = 0; i < width * height; i++) {
    if (pixels[i * 4 + 3] < 128) continue
    sum += values[i * 4]
    n++
  }
  return n ? sum / n / 255 : 0.5
}

/** A mask whose green says where the breath is (else the rows read from the outline): 1 or 0. */
function hasGreen(mask) {
  const values = drawn(mask, 64, 64)
  for (let i = 1; i < values.length; i += 4) if (values[i] > 24) return 1
  return 0
}

function texture(gl, unit, source, premultiply, fallback = [0, 0, 0, 0]) {
  gl.activeTexture(gl.TEXTURE0 + unit)
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture())
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, premultiply)
  if (source) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source)
  else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(fallback))
  // Pictures of any size (WebGL 1): no mipmaps, clamped.
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
}

function linked(gl) {
  const shader = (type, source) => {
    const made = gl.createShader(type)
    gl.shaderSource(made, source)
    gl.compileShader(made)
    if (gl.getShaderParameter(made, gl.COMPILE_STATUS)) return made
    console.warn('live sprite shader', gl.getShaderInfoLog(made))
    return null
  }
  const vertex = shader(gl.VERTEX_SHADER, VERTEX)
  const fragment = shader(gl.FRAGMENT_SHADER, FRAGMENT)
  if (!vertex || !fragment) return null
  const program = gl.createProgram()
  gl.attachShader(program, vertex)
  gl.attachShader(program, fragment)
  gl.linkProgram(program)
  return gl.getProgramParameter(program, gl.LINK_STATUS) ? program : null
}

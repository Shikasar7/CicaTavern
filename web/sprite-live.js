// 立绘微动 (plans/31): a 立绘 on the stage drawn by a small WebGL 1 shader that breathes, blinks, turns its head (toward
// the mouse while it moves, else glancing about; the hair following), sways what its mask
// marks and shifts by depth after the pointer or the phone's tilt. One canvas a picture, standing in for its <img>;
// one animation loop for all of them, running only while one can be seen. Pictures without extra pictures, or a
// device that cannot (or should not), breathe as a whole in CSS instead (.vn-actor img.breathing); see liveMode.
import { inputQuery } from '/finger.js'
import { blinkWeights, bodyByEyes, bodyRows, createTracks, easePull, eyeBand, liveMode, liveStrengths, lookPull, mouthColumns, mouthFrame, sameShape, springTo } from '/shared/sprite-live.js'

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
uniform float u_shoulders;
uniform vec3 u_head;
uniform vec4 u_hair;
uniform vec3 u_headAt;
uniform float u_headRef;
uniform float u_lean;
uniform float u_sway;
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
uniform sampler2D u_mouths;
uniform vec4 u_mouthBox;
uniform vec3 u_mouth;
uniform vec4 u_lipBasis;
uniform vec2 u_lipSize;
uniform bool u_ink;
uniform vec4 u_articulation;
varying vec2 v_uv;

// One eye's box, its edges feathered: where the half-shut and shut pictures replace the open eyes.
float eyeArea(vec4 band, vec2 src) {
  vec2 size = band.zw - band.xy;
  if (size.y <= 0.0) return 0.0;
  vec2 soft = size * vec2(0.12, 0.22);
  return smoothstep(band.x, band.x + soft.x, src.x) * (1.0 - smoothstep(band.z - soft.x, band.z, src.x))
    * smoothstep(band.y, band.y + soft.y, src.y) * (1.0 - smoothstep(band.w - soft.y, band.w, src.y));
}

// Fit each tile to the requested articulation around this drawing's own tilted lip line.
// Only deform the inside of the patch: at the cheeks the original coordinates stay fixed.
vec3 mouthOf(float tile, vec2 p, vec2 scale) {
  vec2 d = p - u_lipBasis.xy;
  d.y -= d.x * u_lipBasis.z;
  float local = 1.0 - smoothstep(0.22, 0.46, length(d));
  vec2 moved = d * (1.0 / scale - 1.0) * local;
  moved.y += moved.x * u_lipBasis.z;
  vec2 uv = clamp(p + moved, 0.005, 0.995);
  return texture2D(u_mouths, vec2((tile + uv.x) / 3.0, uv.y)).rgb;
}

// Isolated premultiplied lips. The lip line is anchored above the moving lower jaw.
// The last tile erases the old stroke only; neither its shadow nor the nose is warped.
vec4 ink(float tile, vec2 p, vec2 scale) {
  vec2 pivot = vec2(0.5, 0.405);
  vec2 uv = clamp((p - pivot) / scale + pivot, 0.01, 0.99);
  return texture2D(u_mouths, vec2((tile + uv.x) / 8.0, uv.y));
}

vec3 speaking(vec3 face, vec2 p, float said) {
  vec4 skin = ink(7.0, p, vec2(1.0));
  vec3 rest = face * (1.0 - skin.a) + skin.rgb;
  float w = clamp(0.47 + u_lipSize.x * 0.51, 0.90, 1.16);
  float h = u_lipSize.y;
  vec4 detail = u_articulation;
  float remaining = max(0.0, 1.0 - dot(detail, vec4(1.0)));
  vec3 base = u_mouth * (remaining / max(said, 0.001));
  vec4 lips = ink(0.0, p, vec2(w, 0.50 + h)) * base.x
            + ink(1.0, p, vec2(w, 0.36 + h * 0.86)) * base.y
            + ink(2.0, p, vec2(0.55 + 0.44 * w, 0.54 + 0.49 * h)) * base.z
            + ink(3.0, p, vec2(w, 0.66 + h * 0.68)) * detail.x
            + ink(4.0, p, vec2(w, 0.80 + h * 0.40)) * detail.y
            + ink(5.0, p, vec2(w, 0.48 + h * 0.79)) * detail.z
            + ink(6.0, p, vec2(w, 0.27 + h * 0.77)) * detail.w;
  return rest * (1.0 - lips.a) + lips.rgb;
}

void main() {
  vec2 uv = v_uv;
  float shoulder = u_body.y;
  float waist = u_body.z;
  float axis = u_body.w;
  vec4 m = texture2D(u_mask, uv);
  float d = texture2D(u_depth, uv).r;
  float layer = d - u_depthRef;
  vec2 o = vec2(0.0);

  // Breath: still below the waist, rising to whole at the shoulders; the head rides on them (or what the mask's
  // green marks). The shoulders rise, their outer ends a little more, as the collarbones lift, a moment after the
  // chest fills, wider across the torso but not out at the arms, and its near part (the depth) swells from its middle.
  float wb = 1.0 - smoothstep(shoulder, waist, uv.y);
  wb = mix(wb, m.g, u_useG);
  float span = max(waist - shoulder, 0.05);
  float chestY = shoulder + span * 0.3;
  float ribs = smoothstep(shoulder - span * 0.35, chestY, uv.y) * (1.0 - smoothstep(chestY, waist, uv.y));
  ribs *= mix(1.0, m.g, u_useG);
  // Never the head's, wherever the shoulders were taken to be: a face that swells with the breath looks wrong at once.
  vec2 hp = vec2((uv.x - u_headAt.x) * u_aspect, uv.y - u_headAt.y);
  float hr = u_headAt.z;
  ribs *= smoothstep(hr * 1.0, hr * 1.6, length(hp));
  float side = (uv.x - axis) * u_aspect;
  float reach = span * 0.9;
  float outer = smoothstep(reach * 0.25, reach * 0.8, abs(side)) * smoothstep(shoulder - span * 0.5, shoulder, uv.y) * wb;
  o.y -= u_shoulders * (0.0065 * wb + 0.0030 * outer);
  o.x += u_breath * 0.050 * ribs * side * exp(-(side * side) / (reach * reach));
  float near = clamp((d - u_depthRef) * 2.0 + 0.5, 0.0, 1.0);
  o.y += u_breath * 0.040 * ribs * near * (uv.y - chestY);

  // The head, as Live2D's angles X, Y and Z: it turns toward where it looks, the near (the face) more than the hair
  // behind, looks up or down, and tilts about the neck; the shoulders stay. Hair hanging from it follows a moment
  // later and swings a little past, the tips later than the roots (u_hair: two springs after the head).
  float wh = (1.0 - smoothstep(hr * 1.15, hr * 2.0, length(hp))) * (1.0 - smoothstep(shoulder - span * 0.25, shoulder + span * 0.05, uv.y));
  // Near and far against the head's own depth (its face is nearer than its hair, though a head is shallower than a body).
  float face = clamp((d - u_headRef) * 4.0 + 0.5, 0.0, 1.5);
  o.x += wh * u_head.x * (0.0045 + 0.0085 * face);
  o.y += wh * u_head.y * (0.0025 + 0.0050 * face);
  o += wh * (u_head.z * 0.035) * vec2(-(uv.y - shoulder), hp.x);
  float hang = m.r * (1.0 - wh) * exp(-(hp.x * hp.x) / (4.0 * hr * hr));
  vec2 hair = mix(u_hair.xy, u_hair.zw, smoothstep(shoulder - span * 0.3, waist, uv.y));
  o.x += hang * (hair.x * 0.0045 + hair.y * 0.0035);

  // The slow lean: nothing at the feet, the most at the head, bending rather than tipping.
  o.x += u_lean * 0.0026 * pow(1.0 - uv.y, 1.6);

  // Sway: what the mask marks, a wave running down it (the tips later and further), two rates so it never ticks.
  float gust = 0.78 + 0.22 * sin(u_time * 0.41);
  float wave = sin(u_time * 1.35 - uv.y * 5.5) + 0.35 * sin(u_time * 2.9 - uv.y * 9.0 + 1.7);
  o.x += m.r * 0.0048 * u_sway * gust * wave;
  o.y += m.r * 0.0010 * u_sway * gust * cos(u_time * 1.1 - uv.y * 4.0);

  // Parallax: everything a little, the near more and the far less (white is near).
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
  float said = u_mouth.x + u_mouth.y + u_mouth.z;
  if (said > 0.001) {
    // Speaking: a little open, open or rounded in place of the mouth as drawn.
    vec2 p = (src - u_mouthBox.xy) / (u_mouthBox.zw - u_mouthBox.xy);
    // The upper third of the box belongs to the philtrum. Keep this in unwarped
    // patch coordinates for both layouts, even when the actor turns or opens wide.
    float area = eyeArea(u_mouthBox, src) * smoothstep(0.33334, u_ink ? 0.345 : 0.383, p.y);
    if (area > 0.0 && u_ink) {
      vec3 face = col.rgb / max(col.a, 0.001);
      col.rgb = mix(col.rgb, speaking(face, p, said) * col.a, area * said);
    } else if (area > 0.0) {
      float w = u_lipSize.x * u_lipBasis.w;
      float h = u_lipSize.y;
      // The small tile starts flatter than the open one. Bring them towards a common
      // height through the cross-fade, instead of superimposing two different lip lines.
      vec3 mouth = mouthOf(0.0, p, vec2(w, clamp(h * 1.92, 0.68, 1.33))) * u_mouth.x
        + mouthOf(1.0, p, vec2(w, max(h, 0.49))) * u_mouth.y
        + mouthOf(2.0, p, vec2(0.65 + 0.39 * w, 0.50 + 0.55 * h)) * u_mouth.z;
      col.rgb = mix(col.rgb, col.rgb * (1.0 - said) + mouth * col.a, area);
    }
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
 * @param opts.parts - () => the player's parts of it (cleanLiveParts: each motion's strength, on or off), read each frame
 */
export function createSpriteLive({ paused = () => false, setting = () => true, changed = () => {}, parts = () => null } = {}) {
  const items = new Set()
  const prepared = new Map()
  const env = { webgl: canMakeGl(), lost: 0, slow: false, saveData: Boolean(navigator.connection?.saveData), battery: null, memory: navigator.deviceMemory }
  const reducedQuery = matchMedia('(prefers-reduced-motion: reduce)')
  const fine = inputQuery('(pointer: fine)').matches
  let lastMode = mode()
  let frame = 0
  let last = 0
  let pointer = { x: 0, y: 0, vx: 0, vy: 0 }
  const target = { x: 0, y: 0 }
  // The player's strengths of each motion (liveStrengths), read again every frame so a slider shows at once.
  let strength = liveStrengths(parts())
  // Where the mouse last was and when (page pixels, ms): the people on the stage look at it while it moves, then
  // go back to glancing about. Never on a touch screen (a finger is not somewhere to look).
  const look = { x: 0, y: 0, at: 0 }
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
      look.x = event.clientX
      look.y = event.clientY
      look.at = performance.now()
    }, { passive: true })
    document.documentElement.addEventListener('pointerleave', () => {
      target.x = 0
      target.y = 0
      look.at = 0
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
    const key = JSON.stringify([src, urls.depth, urls.blink, urls.half, urls.mask, urls.mouth, urls.mouthBox, frame])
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
      // Local mouth tiles, not full-size pictures. A bad atlas must not disable blinking.
      const box = mouthFrame(urls.mouthBox, frame)
      const atlas = box && urls.mouth ? await loadImage(urls.mouth) : null
      const columns = atlas && mouthColumns(atlas.naturalWidth, atlas.naturalHeight, urls.mouthBox, frame)
      const mouth = columns ? {
        atlas: columns === 8 ? inkAtScale(atlas, (box.x1 - box.x0) * frame.w, (box.y1 - box.y0) * frame.h) : atlas,
        box, ink: columns === 8, basis: columns === 3 ? lipBasis(atlas) : null,
      } : null
      if (!depth && !mask && !blink && !mouth) {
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
      const outline = bodyRows(alpha, sw, sh)
      const band = blink ? eyeBand(drawn(image, sw * 2, sh * 2), drawn(blink, sw * 2, sh * 2), sw * 2, sh * 2, outline.top) : null
      const body = bodyByEyes(outline, band, width / height)
      // Closed eyes the stage cannot find: never drawn, their canvases given back now (not when collected).
      if (!band) free(blink, half)
      // The head turns about its middle: between the eyes when they were found, else the middle of its rows.
      const head = { x: band ? (band.x0 + band.x1) / 2 : body.headX, y: body.headY, r: body.headR }
      head.depth = depth ? meanDepth(depth, pixels, sw, sh, head) : 0.5
      return { image, width, height, depth, mask, blink: band ? blink : null, half: band ? half : null, mouth, band, body, head, depthRef: depth ? meanDepth(depth, pixels, sw, sh) : 0.5, useG: mask ? hasGreen(mask) : 0 }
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
   * pictures, or WebGL failed. `tracks` are the person's clocks (createTracks), shared by their pictures. `framed`:
   * they stand in a box of their own on a page (the canvas's parent), and answer the mouse only while it is over it.
   */
  async function picture(src, urls, frame, tracks, { framed = false } = {}) {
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
    const item = setUp(gl, canvas, layers, tracks, framed)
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
    // Shown larger (看全身): drawn anew at that size, or it would only be stretched.
    if (framed && typeof ResizeObserver === 'function') {
      item.grown = new ResizeObserver(() => { item.sized = false; wake() })
      item.grown.observe(canvas)
    }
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
      item.grown?.disconnect()
      item.released = true
      item.gl.getExtension('WEBGL_lose_context')?.loseContext()
    }
  }

  function setUp(gl, canvas, layers, tracks, framed) {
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
    texture(gl, 5, layers.mouth?.atlas, Boolean(layers.mouth?.ink), blank)
    const u = name => gl.getUniformLocation(program, name)
    gl.uniform1i(u('u_img'), 0)
    gl.uniform1i(u('u_depth'), 1)
    gl.uniform1i(u('u_mask'), 2)
    gl.uniform1i(u('u_blink'), 3)
    gl.uniform1i(u('u_half'), 4)
    gl.uniform1i(u('u_mouths'), 5)
    const lips = layers.mouth?.box
    if (lips) {
      gl.uniform4f(u('u_mouthBox'), lips.x0, lips.y0, lips.x1, lips.y1)
      gl.uniform1i(u('u_ink'), layers.mouth.ink ? 1 : 0)
      if (!layers.mouth.ink) gl.uniform4f(u('u_lipBasis'), ...layers.mouth.basis)
    }
    gl.uniform1f(u('u_aspect'), layers.width / layers.height)
    gl.uniform1f(u('u_depthRef'), layers.depthRef)
    gl.uniform1f(u('u_useG'), layers.useG)
    gl.uniform1f(u('u_hasBlink'), layers.band ? 1 : 0)
    const none = { x0: 0, y0: 0, x1: 0, y1: 0 }
    const [first = none, second = none] = layers.band?.eyes ?? []
    gl.uniform4f(u('u_band'), first.x0, first.y0, first.x1, first.y1)
    gl.uniform4f(u('u_band2'), second.x0, second.y0, second.x1, second.y1)
    gl.uniform4f(u('u_body'), layers.body.top, layers.body.shoulder, layers.body.waist, layers.body.axis)
    gl.uniform3f(u('u_headAt'), layers.head.x, layers.head.y, layers.head.r)
    gl.uniform1f(u('u_headRef'), layers.head.depth)
    const still = () => ({ x: 0, y: 0, vx: 0, vy: 0 })
    return {
      canvas, gl, layers, tracks: tracks ?? createTracks(), visible: true, sized: false,
      // The head's springs: where it turns (x, y), its tilt (x), and the hair after it near the head and at the tips.
      head: still(), tilt: still(), near: still(), far: still(), last: 0, rect: null, rectAt: 0,
      // The mouse: since when it counts, how much it holds the look now, where it last was while it counted.
      framed, box: null, posed: false, born: performance.now(), pull: 0, seen: { x: 0, y: 0 },
      uniforms: {
        breath: u('u_breath'), shoulders: u('u_shoulders'), lean: u('u_lean'), time: u('u_time'), shut: u('u_shut'), half: u('u_halfW'), ptr: u('u_ptr'),
        head: u('u_head'), hair: u('u_hair'), sway: u('u_sway'), mouth: u('u_mouth'), lipSize: u('u_lipSize'),
        articulation: u('u_articulation'),
      },
    }
  }

  /**
   * Drawing resolution: as shown × the screen's density, never more than the picture's own. One person on a page of
   * their own is drawn as sharp as the screen is (a phone's is three to one); on the stage, where several stand, less.
   */
  function size(item) {
    const shown = item.canvas.clientHeight
    if (!shown) return
    const height = Math.min(item.layers.height, Math.round(shown * Math.min(item.framed ? 3 : 1.5, devicePixelRatio || 1)))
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
    const dt = item.last ? (now - item.last) / 1000 : 0
    item.last = now
    steer(item, state, now, dt)
    gl.uniform1f(uniforms.breath, state.breath * strength.breath)
    gl.uniform1f(uniforms.shoulders, state.shoulders * strength.breath)
    gl.uniform1f(uniforms.sway, strength.sway)
    gl.uniform3f(uniforms.head, item.head.x, item.head.y, item.tilt.x)
    gl.uniform4f(uniforms.hair, item.near.x, item.near.y, item.far.x, item.far.y)
    gl.uniform1f(uniforms.lean, state.lean * strength.lean)
    gl.uniform1f(uniforms.time, state.time)
    const eyes = blinkWeights(strength.blink ? state.blink : 0, Boolean(item.layers.half))
    gl.uniform1f(uniforms.shut, eyes.shut)
    gl.uniform1f(uniforms.half, eyes.half)
    // In a box of their own the view shifts with the mouse only as far as it holds them (a phone's tilt always does).
    const shift = strength.depth * (item.framed && fine ? item.pull : 1)
    const said = item.layers.mouth ? item.tracks.mouth?.(now) : null
    gl.uniform3f(uniforms.mouth, said?.small ?? 0, said?.open ?? 0, said?.round ?? 0)
    if (said) {
      gl.uniform2f(uniforms.lipSize, said.width, said.height)
      if (item.layers.mouth.ink) gl.uniform4f(uniforms.articulation, said.stretch, said.dental, said.parted, said.wide)
    }
    gl.uniform2f(uniforms.ptr, pointer.x * shift, pointer.y * shift)
    gl.clearColor(0, 0, 0, 0)
    gl.clear(gl.COLOR_BUFFER_BIT)
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
  }

  /**
   * Where the head goes: toward the mouse while it moves (fading back over a few seconds after it stops), else
   * where the person glances (the tracks); eased by a spring, and the hair after it by two that swing a little past.
   * How much the mouse counts comes and goes slowly too (easePull), from nothing for a picture just put up.
   */
  function steer(item, state, now, dt) {
    if (!item.rect || now - item.rectAt > 500) {
      item.rect = item.canvas.getBoundingClientRect()
      item.box = item.framed ? item.canvas.parentElement?.getBoundingClientRect() ?? null : null
      item.rectAt = now
    }
    const { box } = item
    const inside = !item.framed || Boolean(box && look.x >= box.left && look.x <= box.right && look.y >= box.top && look.y <= box.bottom)
    const wanted = strength.look && fine && item.rect.width ? lookPull({ at: look.at, born: item.born, now, inside }) : 0
    // Leaving the box, they go on from where the mouse was inside it, not after where it went.
    if (wanted) item.seen = { x: look.x, y: look.y }
    item.pull = easePull(item.pull, wanted, dt)
    const clamp = value => Math.max(-1, Math.min(1, value))
    const lookX = clamp((item.seen.x - (item.rect.left + item.rect.width * item.layers.head.x)) / (innerWidth * 0.3))
    const lookY = clamp((item.seen.y - (item.rect.top + item.rect.height * item.layers.head.y)) / (innerHeight * 0.45))
    const w = item.pull * 0.85
    const k = strength.head
    const aim = { x: (state.head.x * 0.6 * (1 - w) + lookX * w) * k, y: (state.head.y * 0.5 * (1 - w) + lookY * 0.7 * w) * k }
    if (!item.posed) {
      // Just put up: already as they stand now, their glance under way; from face-on they would swing into it at once.
      const tilt = state.head.tilt * 0.6 * k + aim.x * 0.2
      Object.assign(item, { posed: true, head: { ...aim, vx: 0, vy: 0 }, tilt: { x: tilt, y: 0, vx: 0, vy: 0 }, near: { x: aim.x, y: tilt, vx: 0, vy: 0 }, far: { x: aim.x, y: tilt, vx: 0, vy: 0 } })
      return
    }
    item.head = springTo(item.head, aim, dt, 4.5)
    item.tilt = springTo(item.tilt, { x: state.head.tilt * 0.6 * k + aim.x * 0.2, y: 0 }, dt, 4)
    item.near = springTo(item.near, { x: item.head.x, y: item.tilt.x }, dt, 4.5, 0.45)
    item.far = springTo(item.far, { x: item.head.x, y: item.tilt.x }, dt, 2.8, 0.35)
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
    strength = liveStrengths(parts())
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

// Supersampled transparent strokes alias at character scale if the GPU samples only
// one texel. Downsample once, before upload, always keeping the eight tiles aligned.
function inkAtScale(atlas, w, h) {
  const width = Math.max(1, Math.round(w)) * 8
  const height = Math.max(1, Math.round(h))
  if (width >= atlas.naturalWidth || height >= atlas.naturalHeight) return atlas
  const canvas = Object.assign(document.createElement('canvas'), { width, height })
  const context = canvas.getContext('2d')
  context.imageSmoothingQuality = 'high'
  context.drawImage(atlas, 0, 0, width, height)
  return canvas
}

// Estimate the tilt and anchor from the contrast *between* the flat and open tiles.
// Shadows already present on both sides of the face cancel. Once per atlas, never per frame.
function lipBasis(atlas) {
  const w = 64, h = 48
  const pixels = drawn(atlas, w * 3, h)
  let sum = 0, sx = 0, sy = 0, xx = 0, xy = 0
  for (let j = 10; j < h - 10; j++) {
    for (let i = 12; i < w - 12; i++) {
      const p = 4 * (j * w * 3 + i)
      const q = p + 4 * w
      const v = Math.max(0, pixels[p + 1] - pixels[q + 1] - 24) * pixels[q + 3] / 255
      const x = (i + 0.5) / w
      const y = (j + 0.5) / h
      sum += v
      sx += x * v
      sy += y * v
      xx += x * x * v
      xy += x * y * v
    }
  }
  if (sum < 250) return [0.5, 0.46, 0, 1]
  const x = sx / sum
  const y = sy / sum
  const variance = Math.max(0.001, xx / sum - x * x)
  const slope = (xy / sum - x * y) / variance
  const widen = Math.min(1.12, Math.max(0.94, 1.3 - 3.3 * Math.sqrt(variance)))
  return [Math.min(0.57, Math.max(0.43, x)), Math.min(0.53, Math.max(0.39, y - 0.045)), Math.min(0.65, Math.max(-0.65, slope)), widen]
}

/** Canvases done with: their memory given back now (a canvas of no size holds none). */
function free(...canvases) {
  for (const canvas of canvases) {
    if (canvas) canvas.width = canvas.height = 0
  }
}

/**
 * The depth the body sits at (its mean where the figure is): what does not move when the view shifts. With `within`
 * ({ x, y, r } of the picture, r of its height): the mean inside that circle only (the head's own).
 */
function meanDepth(depth, pixels, width, height, within = null) {
  const values = drawn(depth, width, height)
  let sum = 0
  let n = 0
  for (let i = 0; i < width * height; i++) {
    if (pixels[i * 4 + 3] < 128) continue
    if (within && Math.hypot((i % width) / height - within.x * width / height, Math.floor(i / width) / height - within.y) > within.r) continue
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

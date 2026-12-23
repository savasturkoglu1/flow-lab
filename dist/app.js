// Akış Laboratuvarı — WebGL2 renderer, controls, live stats and the Blood vs JS benchmark.
import { JsSim } from './sim.js'

const $ = id => document.getElementById(id)
const SEED = 0x0123456789abcdefn
const BENCH_STEPS = 120
const BENCH_WARMUP = 12
const BENCH_DT = 1 / 60
const BG = [0.031, 0.031, 0.039]

class BloodEngine {
  constructor(ex) {
    this.ex = ex
    this.ptr = 0
    this.cap = 0
    this.n = 0
    this.xs = this.ys = this.vxs = this.vys = null
  }
  init(n, seed = SEED) {
    const bytes = n * 16
    if (bytes > this.cap) {
      if (this.ptr) this.ex.blood_free(this.ptr, this.cap)
      const p = this.ex.blood_alloc(bytes, 16) >>> 0
      if (!p) throw new Error('blood_alloc başarısız oldu')
      this.ptr = p
      this.cap = bytes
    }
    this.n = n
    this.ex.sim_init(this.ptr, n * 4, n, seed)
    const buf = this.ex.memory.buffer
    this.xs = new Float32Array(buf, this.ptr, n)
    this.ys = new Float32Array(buf, this.ptr + n * 4, n)
    this.vxs = new Float32Array(buf, this.ptr + n * 8, n)
    this.vys = new Float32Array(buf, this.ptr + n * 12, n)
  }
  step(dt, t, mx, my, mouse) {
    this.ex.sim_step(this.ptr, this.n * 4, this.n, dt, t, mx, my, mouse ? 1 : 0)
  }
}

function fail(err) {
  console.error(err)
  const hint = $('hint')
  if (hint) {
    hint.hidden = false
    hint.style.display = 'block'
    hint.classList.add('error')
    hint.textContent = 'Uygulama başlatılamadı: ' + (err?.message ?? String(err))
  }
  const info = $('foot-info')
  if (info) info.textContent = 'Hata'
  document.querySelectorAll('button').forEach(b => { b.disabled = true })
}

async function main() {
  const canvas = $('gl')
  const gl = canvas.getContext('webgl2', {
    alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance',
  })
  if (!gl) throw new Error('Bu tarayıcı WebGL2 desteklemiyor')

  const bytes = await (await fetch('sim.wasm')).arrayBuffer()
  const mod = new WebAssembly.Module(bytes)
  if (WebAssembly.Module.imports(mod).length !== 0) throw new Error('sim.wasm host import içeriyor')
  const ex = new WebAssembly.Instance(mod, {}).exports

  $('foot-info').textContent =
    `Blood 0.0.20 · sim.wasm ${(bytes.byteLength / 1024).toFixed(1)} KB · sıfır host import · SIMD128`

  // ── WebGL2 setup ────────────────────────────────────────────────────────────
  function compile(type, src) {
    const sh = gl.createShader(type)
    gl.shaderSource(sh, src)
    gl.compileShader(sh)
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh) || 'shader hatası')
    return sh
  }
  function link(vsSrc, fsSrc) {
    const p = gl.createProgram()
    gl.attachShader(p, compile(gl.VERTEX_SHADER, vsSrc))
    gl.attachShader(p, compile(gl.FRAGMENT_SHADER, fsSrc))
    gl.linkProgram(p)
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) || 'link hatası')
    return p
  }

  const pointProg = link(`#version 300 es
precision highp float;
layout(location = 0) in float aX;
layout(location = 1) in float aY;
layout(location = 2) in float aVx;
layout(location = 3) in float aVy;
uniform float uPointSize;
out vec3 vColor;
void main() {
  vec2 clip = vec2(aX * 2.0 - 1.0, 1.0 - aY * 2.0);
  gl_Position = vec4(clip, 0.0, 1.0);
  float speed = length(vec2(aVx, aVy));
  float s = clamp(speed / 0.9, 0.0, 1.0);
  gl_PointSize = uPointSize * (0.8 + 1.4 * s);
  vec3 c0 = vec3(0.55, 0.07, 0.10);
  vec3 c1 = vec3(1.00, 0.25, 0.18);
  vec3 c2 = vec3(1.00, 0.74, 0.44);
  vec3 c3 = vec3(1.00, 0.96, 0.92);
  if (s < 0.45) vColor = mix(c0, c1, s / 0.45);
  else if (s < 0.80) vColor = mix(c1, c2, (s - 0.45) / 0.35);
  else vColor = mix(c2, c3, (s - 0.80) / 0.20);
}`, `#version 300 es
precision highp float;
in vec3 vColor;
uniform float uAlpha;
out vec4 outColor;
void main() {
  vec2 q = gl_PointCoord * 2.0 - 1.0;
  float d = dot(q, q);
  if (d > 1.0) discard;
  float a = 1.0 - d;
  a = a * a * uAlpha;
  outColor = vec4(vColor * a, a);
}`)

  const fadeProg = link(`#version 300 es
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`, `#version 300 es
precision highp float;
out vec4 outColor;
void main() {
  outColor = vec4(${BG[0]}, ${BG[1]}, ${BG[2]}, 0.062);
}`)

  const uPointSize = gl.getUniformLocation(pointProg, 'uPointSize')
  const uAlpha = gl.getUniformLocation(pointProg, 'uAlpha')

  const vao = gl.createVertexArray()
  const attrBufs = []
  gl.bindVertexArray(vao)
  for (let i = 0; i < 4; i++) {
    const b = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, b)
    gl.enableVertexAttribArray(i)
    gl.vertexAttribPointer(i, 1, gl.FLOAT, false, 0, 0)
    attrBufs.push(b)
  }
  gl.bindVertexArray(null)
  gl.disable(gl.DEPTH_TEST)
  gl.disable(gl.CULL_FACE)
  gl.enable(gl.BLEND)

  function clearScreen() {
    gl.bindVertexArray(null)
    gl.clearColor(BG[0], BG[1], BG[2], 1)
    gl.clear(gl.COLOR_BUFFER_BIT)
  }

  function upload(eng, full) {
    const arrs = [eng.xs, eng.ys, eng.vxs, eng.vys]
    for (let i = 0; i < 4; i++) {
      gl.bindBuffer(gl.ARRAY_BUFFER, attrBufs[i])
      if (full) gl.bufferData(gl.ARRAY_BUFFER, arrs[i], gl.DYNAMIC_DRAW)
      else gl.bufferSubData(gl.ARRAY_BUFFER, 0, arrs[i])
    }
  }

  function draw(eng) {
    gl.viewport(0, 0, canvas.width, canvas.height)
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA)
    gl.useProgram(fadeProg)
    gl.bindVertexArray(null)
    gl.drawArrays(gl.TRIANGLES, 0, 3)

    gl.blendFunc(gl.ONE, gl.ONE)
    gl.useProgram(pointProg)
    gl.bindVertexArray(vao)
    upload(eng, false)
    const sizeMul = Math.min(1.7, Math.max(0.8, Math.pow(160000 / eng.n, 0.28)))
    const alpha = Math.min(0.56, Math.max(0.28, 0.42 * Math.pow(100000 / eng.n, 0.16)))
    gl.uniform1f(uPointSize, dpr * sizeMul * 1.15)
    gl.uniform1f(uAlpha, alpha)
    gl.drawArrays(gl.POINTS, 0, eng.n)
    gl.bindVertexArray(null)
  }

  // ── Canvas sizing ───────────────────────────────────────────────────────────
  const dprCap = 2
  let dpr = Math.min(window.devicePixelRatio || 1, dprCap)
  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, dprCap)
    const r = canvas.getBoundingClientRect()
    const w = Math.max(1, Math.round(r.width * dpr))
    const h = Math.max(1, Math.round(r.height * dpr))
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w
      canvas.height = h
      gl.viewport(0, 0, w, h)
      clearScreen()
    }
  }

  // ── State ───────────────────────────────────────────────────────────────────
  const blood = new BloodEngine(ex)
  const js = new JsSim()
  const mouse = { x: 0.5, y: 0.5, active: false }
  let engineName = 'blood'
  let count = 100000
  let paused = false
  let benchBusy = false
  let simTime = 0
  let lastNow = performance.now()
  let statT = performance.now()
  let frames = 0
  let rAFCount = 0
  let simAcc = 0
  let drawAcc = 0

  const engine = () => (engineName === 'blood' ? blood : js)

  function setStat(id, text) {
    const el = $(id)
    if (el.textContent !== text) el.textContent = text
  }

  function showStats(fps, simMs, drawMs) {
    setStat('stat-fps', fps)
    setStat('stat-sim', simMs)
    setStat('stat-draw', drawMs)
    setStat('stat-count', count.toLocaleString('tr-TR'))
  }

  function reinit() {
    simTime = 0
    const eng = engine()
    eng.init(count, SEED)
    resize()
    upload(eng, true)
    clearScreen()
    lastNow = performance.now()
    statT = performance.now()
    frames = 0
    rAFCount = 0
    simAcc = 0
    drawAcc = 0
    setStat('stat-count', count.toLocaleString('tr-TR'))
    if (paused) showStats('—', '—', '—')
  }

  // ── Frame loop ──────────────────────────────────────────────────────────────
  function loop(now) {
    requestAnimationFrame(loop)
    if (benchBusy) return
    const rawDt = (now - lastNow) / 1000
    lastNow = now
    rAFCount++
    if (!paused) {
      const dt = Math.min(Math.max(rawDt, 0), 1 / 30)
      if (dt > 0) {
        simTime += dt
        const eng = engine()
        const a = performance.now()
        eng.step(dt, simTime, mouse.x, mouse.y, mouse.active)
        const b = performance.now()
        draw(eng)
        const c = performance.now()
        simAcc += b - a
        drawAcc += c - b
        frames++
      }
    }
    if (now - statT >= 400) {
      const win = now - statT
      if (!paused && frames > 0 && win > 0) {
        showStats(
          (rAFCount * 1000 / win).toFixed(1),
          (simAcc / frames).toFixed(2) + ' ms',
          (drawAcc / frames).toFixed(2) + ' ms',
        )
      } else if (paused) {
        showStats('—', '—', '—')
      }
      statT = now
      frames = 0
      rAFCount = 0
      simAcc = 0
      drawAcc = 0
    }
  }

  // ── Controls ────────────────────────────────────────────────────────────────
  function hideBench() {
    $('bench').hidden = true
  }

  function selectEngine(name) {
    if (benchBusy || name === engineName) return
    engineName = name
    for (const b of $('engine-seg').querySelectorAll('button')) {
      const on = b.dataset.engine === name
      b.classList.toggle('on', on)
      b.setAttribute('aria-pressed', String(on))
    }
    hideBench()
    reinit()
  }

  function selectCount(n) {
    if (benchBusy || n === count) return
    count = n
    for (const b of $('count-seg').querySelectorAll('button')) {
      const on = Number(b.dataset.count) === n
      b.classList.toggle('on', on)
      b.setAttribute('aria-pressed', String(on))
    }
    hideBench()
    reinit()
  }

  function setPaused(next) {
    paused = next
    $('btn-pause').textContent = paused ? 'Devam et' : 'Duraklat'
    $('paused-badge').hidden = !paused
    if (paused) {
      showStats('—', '—', '—')
    } else {
      lastNow = performance.now()
      statT = performance.now()
      frames = 0
      rAFCount = 0
      simAcc = 0
      drawAcc = 0
    }
  }

  $('engine-seg').addEventListener('click', e => {
    const b = e.target.closest('button[data-engine]')
    if (b) selectEngine(b.dataset.engine)
  })
  $('count-seg').addEventListener('click', e => {
    const b = e.target.closest('button[data-count]')
    if (b) selectCount(Number(b.dataset.count))
  })
  $('btn-pause').addEventListener('click', () => setPaused(!paused))
  $('btn-reset').addEventListener('click', () => {
    if (benchBusy) return
    hideBench()
    reinit()
  })
  $('btn-bench').addEventListener('click', () => { runBenchmark().catch(fail) })

  window.addEventListener('keydown', e => {
    if (e.code !== 'Space' || e.repeat) return
    const t = e.target
    if (t && t.closest && t.closest('button, input, select, textarea, a, [contenteditable]')) return
    e.preventDefault()
    if (!benchBusy) setPaused(!paused)
  })

  // ── Pointer interaction ─────────────────────────────────────────────────────
  function setMouse(e) {
    const r = canvas.getBoundingClientRect()
    const x = (e.clientX - r.left) / r.width
    const y = (e.clientY - r.top) / r.height
    if (x < 0 || x > 1 || y < 0 || y > 1) { mouse.active = false; return }
    mouse.x = x
    mouse.y = y
    mouse.active = true
  }
  canvas.addEventListener('pointerenter', e => { setMouse(e); if (e.pointerType !== 'touch') mouse.active = true })
  canvas.addEventListener('pointermove', e => { if (e.pointerType === 'touch' && e.buttons === 0) return; setMouse(e) })
  canvas.addEventListener('pointerdown', e => {
    setMouse(e)
    mouse.active = true
    try { canvas.setPointerCapture(e.pointerId) } catch {}
  })
  canvas.addEventListener('pointerup', e => {
    if (e.pointerType === 'touch') mouse.active = false
    try { canvas.releasePointerCapture(e.pointerId) } catch {}
  })
  canvas.addEventListener('pointercancel', () => { mouse.active = false })
  canvas.addEventListener('pointerleave', () => { mouse.active = false })

  // ── Benchmark ───────────────────────────────────────────────────────────────
  async function runBenchmark() {
    if (benchBusy) return
    benchBusy = true
    const btn = $('btn-bench')
    btn.disabled = true
    btn.textContent = 'Ölçülüyor…'
    const panel = $('bench')
    panel.hidden = false
    $('bench-note').textContent =
      `${count.toLocaleString('tr-TR')} parçacık · ${BENCH_WARMUP} ısınma + ${BENCH_STEPS} adım · ortalama`
    $('bench-verdict').textContent = ''
    for (const id of ['ms-blood', 'ms-js']) $(id).textContent = '…'
    for (const id of ['rate-blood', 'rate-js']) $(id).textContent = ''
    $('bar-blood').style.width = '0%'
    $('bar-js').style.width = '0%'
    await new Promise(r => requestAnimationFrame(() => setTimeout(r, 0)))

    const n = count
    const T0 = 12.345
    let bloodMs = 0
    let jsMs = 1
    const t0For = () => performance.now()

    // Blood (Wasm SIMD)
    blood.init(n, SEED)
    for (let i = 0; i < BENCH_WARMUP; i++) blood.step(BENCH_DT, T0 + i * BENCH_DT, 0.5, 0.5, false)
    blood.init(n, SEED)
    let t0 = t0For()
    for (let i = 0; i < BENCH_STEPS; i++) blood.step(BENCH_DT, T0 + i * BENCH_DT, 0.5, 0.5, false)
    bloodMs = (performance.now() - t0) / BENCH_STEPS

    // JavaScript baseline
    js.init(n, SEED)
    for (let i = 0; i < BENCH_WARMUP; i++) js.step(BENCH_DT, T0 + i * BENCH_DT, 0.5, 0.5, false)
    js.init(n, SEED)
    t0 = t0For()
    for (let i = 0; i < BENCH_STEPS; i++) js.step(BENCH_DT, T0 + i * BENCH_DT, 0.5, 0.5, false)
    jsMs = (performance.now() - t0) / BENCH_STEPS

    const rateBlood = n / (bloodMs / 1000) / 1e6
    const rateJs = n / (jsMs / 1000) / 1e6
    const maxRate = Math.max(rateBlood, rateJs, 1e-9)
    $('ms-blood').textContent = bloodMs.toFixed(2) + ' ms'
    $('ms-js').textContent = jsMs.toFixed(2) + ' ms'
    $('rate-blood').textContent = rateBlood.toFixed(1) + ' Mn/s'
    $('rate-js').textContent = rateJs.toFixed(1) + ' Mn/s'
    const speed = jsMs / bloodMs
    $('bench-verdict').textContent = speed >= 1
      ? `${speed.toFixed(2)}× daha hızlı`
      : `${(1 / speed).toFixed(2)}× JS daha hızlı`
    requestAnimationFrame(() => {
      $('bar-blood').style.width = (rateBlood / maxRate * 100).toFixed(1) + '%'
      $('bar-js').style.width = (rateJs / maxRate * 100).toFixed(1) + '%'
    })

    btn.disabled = false
    btn.textContent = 'Benchmark'
    benchBusy = false
    reinit()
  }

  // ── Start ───────────────────────────────────────────────────────────────────
  new ResizeObserver(() => resize()).observe(canvas)
  window.addEventListener('resize', resize)
  resize()
  reinit()
  requestAnimationFrame(loop)
}

main().catch(fail)

// JavaScript baseline: a scalar, line-for-line mirror of blood/sim.blood.
// Same SoA layout, same vortex centers, same constants, same integration order.

export const SOFT = 0.0008
export const PULL = 0.1
export const MAX_V = 0.9
export const MOUSE_S = 0.14
export const DAMP_K = 0.8
export const VS = [0.09, -0.075, 0.08, -0.085, 0.07, -0.08]
export const VORTICES = 6

const MASK64 = (1n << 64n) - 1n

function nextSeed(x) {
  x = (x ^ ((x << 13n) & MASK64)) & MASK64
  x = (x ^ (x >> 7n)) & MASK64
  x = (x ^ ((x << 17n) & MASK64)) & MASK64
  return x
}

export class JsSim {
  constructor() {
    this.n = 0
    this.xs = null
    this.ys = null
    this.vxs = null
    this.vys = null
    this.ax = new Float32Array(VORTICES)
    this.ay = new Float32Array(VORTICES)
  }

  init(n, seed = 0x0123456789abcdefn) {
    if (this.n !== n) {
      this.n = n
      this.xs = new Float32Array(n)
      this.ys = new Float32Array(n)
      this.vxs = new Float32Array(n)
      this.vys = new Float32Array(n)
    }
    let st = BigInt(seed)
    if (st === 0n) st = 0x9e3779b97f4a7c15n
    const xs = this.xs, ys = this.ys, vxs = this.vxs, vys = this.vys
    for (let i = 0; i < n; i++) {
      st = nextSeed(st)
      xs[i] = Number((st >> 24n) & 0xffffffn) / 16777216
      st = nextSeed(st)
      ys[i] = Number((st >> 24n) & 0xffffffn) / 16777216
      vxs[i] = 0
      vys[i] = 0
    }
  }

  step(dt, t, mx, my, mouse) {
    const n = this.n
    const xs = this.xs, ys = this.ys, vxs = this.vxs, vys = this.vys
    const ax = this.ax, ay = this.ay
    for (let j = 0; j < VORTICES; j++) {
      ax[j] = 0.5 + 0.33 * Math.sin(t * 0.31 + j * 1.13)
      ay[j] = 0.5 + 0.33 * Math.cos(t * 0.27 + j * 1.71)
    }
    const damp = 1 - DAMP_K * dt
    const max2 = MAX_V * MAX_V
    const hasMouse = mouse ? 1 : 0
    for (let i = 0; i < n; i++) {
      const x = xs[i], y = ys[i]
      let fx = 0, fy = 0
      for (let j = 0; j < VORTICES; j++) {
        const dx = ax[j] - x
        const dy = ay[j] - y
        const w = VS[j] / (dx * dx + dy * dy + SOFT)
        fx += (dx * PULL - dy) * w
        fy += (dy * PULL + dx) * w
      }
      if (hasMouse) {
        const dx = mx - x
        const dy = my - y
        const w = MOUSE_S / (dx * dx + dy * dy + SOFT)
        fx += (dx * PULL - dy) * w
        fy += (dy * PULL + dx) * w
      }
      let nvx = (vxs[i] + fx * dt) * damp
      let nvy = (vys[i] + fy * dt) * damp
      const sp2 = nvx * nvx + nvy * nvy
      if (sp2 > max2) {
        const s = MAX_V / Math.sqrt(sp2)
        nvx *= s
        nvy *= s
      }
      let nx = x + nvx * dt
      let ny = y + nvy * dt
      if (nx < 0) nx += 1
      else if (nx >= 1) nx -= 1
      if (ny < 0) ny += 1
      else if (ny >= 1) ny -= 1
      xs[i] = nx
      ys[i] = ny
      vxs[i] = nvx
      vys[i] = nvy
    }
  }
}

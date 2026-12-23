// Browserless smoke test: ABI, zero imports, init parity and step parity (Blood Wasm vs JS baseline).
// Run: bun smoke.mjs   (or: node smoke.mjs)
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { JsSim } from './web/sim.js'

const dir = dirname(fileURLToPath(import.meta.url))
const bytes = readFileSync(join(dir, 'dist/sim.wasm'))
const mod = new WebAssembly.Module(bytes)
assert.deepEqual(WebAssembly.Module.imports(mod), [], 'sim.wasm must have zero host imports')
const ex = new WebAssembly.Instance(mod, {}).exports
for (const name of ['memory', 'blood_alloc', 'sim_init', 'sim_step']) assert.ok(ex[name], `missing export ${name}`)

const SEED = 0x0123456789abcdefn
// n=1003 exercises the SIMD groups and the scalar tail.
const n = 1003
const ptr = ex.blood_alloc(n * 16, 16) >>> 0
assert.ok(ptr > 0, 'blood_alloc failed')
ex.sim_init(ptr, n * 4, n, SEED)
let view = () => new Float32Array(ex.memory.buffer, ptr, n * 4)

const js = new JsSim()
js.init(n, SEED)
let b = view()
for (let i = 0; i < n; i++) {
  assert.equal(b[i], js.xs[i], `init x mismatch at ${i}`)
  assert.equal(b[n + i], js.ys[i], `init y mismatch at ${i}`)
}

for (let step = 0; step < 8; step++) {
  const t = 0.25 + step / 60
  const mouse = step % 2 === 0
  const mx = 0.31, my = 0.62
  ex.sim_step(ptr, n * 4, n, 1 / 60, t, mx, my, mouse ? 1 : 0)
  js.step(1 / 60, t, mx, my, mouse)
}
b = view()
let maxDiff = 0
let moving = 0
for (let i = 0; i < n; i++) {
  const bx = b[i], by = b[n + i], bvx = b[2 * n + i], bvy = b[3 * n + i]
  assert.ok(Number.isFinite(bx) && Number.isFinite(by) && Number.isFinite(bvx) && Number.isFinite(bvy), `non-finite at ${i}`)
  assert.ok(bx >= 0 && bx < 1 && by >= 0 && by < 1, `position out of range at ${i}: ${bx}, ${by}`)
  if (bvx !== 0 || bvy !== 0) moving++
  maxDiff = Math.max(maxDiff, Math.abs(bx - js.xs[i]), Math.abs(by - js.ys[i]), Math.abs(bvx - js.vxs[i]), Math.abs(bvy - js.vys[i]))
}
assert.ok(moving > n * 0.9, `particles should be moving, got ${moving}/${n}`)
assert.ok(maxDiff < 1e-5, `Blood vs JS drift too large: ${maxDiff}`)
console.log(`PASS: zero imports, exact init parity, ${moving}/${n} moving, max step drift ${maxDiff.toExponential(2)}`)

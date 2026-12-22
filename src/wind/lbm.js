// Airflow solver for the wind tunnel: a 3D lattice Boltzmann method (19 directions, regularised collision) with a
// Smagorinsky model for the turbulence smaller than a cell. The loops are in lbm.c (WebAssembly with SIMD); this file
// sets the tunnel up and reads it out. It runs in a worker in the browser and headless in Node, on the processor only.
// Lattice units inside: cell = 1, step = 1, density about 1, speed at the reference height = U.
import { WASM } from "./lbm.wasm.js";
let mod; const kernel = () => (mod ||= new WebAssembly.Module(Uint8Array.from(atob(WASM), (c) => c.charCodeAt(0))));
const CS2 = 0.14 * 0.14; // Smagorinsky constant squared

export class Tunnel {
  /**
   * nx, ny, nz: air cells (nx a multiple of 4). solid: Uint8Array(nx*ny*nz), non-zero = building, x fastest, z up.
   * dir: [ux, uy] unit vector the wind blows towards, in grid axes. profile(k): speed at cell layer k as a share of the speed at the reference height.
   */
  constructor({ nx, ny, nz, solid, dir, profile, U = 0.1, nu = 0.0008 }) {
    if (nx % 4) throw new Error("nx must be a multiple of 4");
    Object.assign(this, { nx, ny, nz, U, tau0: 0.5 + 3 * nu, step: 0, samples: 0 });
    const X = nx + 2, Y = ny + 2, Z = nz + 2, N = X * Y * Z, n = nx * ny * nz; Object.assign(this, { X, Y, Z, N });
    const heap = 65536 + 65536; const size = heap + 4 * (38 * N + 8 * n + X * Y + 2 * Z) + N + 1024, pages = Math.ceil(size / 65536) + 1;
    this.mem = new WebAssembly.Memory({ initial: pages, maximum: 32768 }); this.w = new WebAssembly.Instance(kernel(), { env: { memory: this.mem } }).exports;
    let p = Math.max(heap, this.w.heap()); const take = (bytes) => { p = (p + 15) & ~15; const at = p; p += bytes; return at; }; const f32 = (at, len) => new Float32Array(this.mem.buffer, at, len);
    this.pa = take(76 * N); this.pb = take(76 * N); this.pf = take(N); this.ps = take(4 * X * Y); this.px = take(4 * Z); this.py = take(4 * Z); this.pv = take(12 * n); this.pr = take(4 * n); this.qv = take(12 * n); this.qr = take(4 * n);
    const flag = (this.flag = new Uint8Array(this.mem.buffer, this.pf, N)); // 0 air away from solids, 1 air beside a solid, 2 solid
    for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) if (solid[i + nx * (j + ny * k)]) flag[this.at(i, j, k)] = 2;
    for (let c = 0; c < X * Y; c++) if (flag[c + X * Y] === 2) flag[c] = 2; // the ground under a building
    const near = []; for (let z = -1; z <= 1; z++) for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) if (Math.abs(x) + Math.abs(y) + Math.abs(z) < 3) near.push(x + X * (y + Y * z));
    for (let k = 1; k <= nz; k++) for (let j = 1; j <= ny; j++) for (let i = 1; i <= nx; i++) { const c = i + X * (j + Y * k); if (flag[c] !== 2 && near.some((o) => flag[c + o] === 2)) flag[c] = 1; }
    // approaching wind per layer, and the faces it comes through
    const ux = f32(this.px, Z), uy = f32(this.py, Z); for (let k = 0; k < Z; k++) { const s = U * profile(Math.min(nz - 1, Math.max(0, k - 1))); ux[k] = dir[0] * s; uy[k] = dir[1] * s; }
    const kind = (v) => (v > 0.05 ? 1 : v < -0.05 ? 2 : 0); // v: wind component into the tunnel through that face; 1 inlet, 2 outlet, 0 side
    const F = (this.faces = [kind(dir[0]), kind(-dir[0]), kind(dir[1]), kind(-dir[1])]);
    // extra viscosity in the last cells before an outlet, so eddies leave quietly
    const S = Math.max(4, Math.round(Math.min(nx, ny) * 0.08)), sp = f32(this.ps, X * Y);
    for (let j = 1; j <= ny; j++) for (let i = 1; i <= nx; i++) { const d = Math.min(F[0] === 2 ? i - 1 : S, F[1] === 2 ? nx - i : S, F[2] === 2 ? j - 1 : S, F[3] === 2 ? ny - j : S, S); sp[i + X * j] = 0.3 * (1 - d / S) ** 2; }
    this.w.start(this.pa, this.pf, this.px, this.py, X * Y, N); this.w.start(this.pb, this.pf, this.px, this.py, X * Y, N); this.bounds();
  }
  at(i, j, k) { return i + 1 + this.X * (j + 1 + this.Y * (k + 1)); }
  bounds() { this.w.bounds(this.pa, this.pf, this.px, this.py, this.nx, this.ny, this.nz, this.N, ...this.faces); }
  advance(steps = 1) { for (; steps > 0; steps--) { this.w.collide(this.pa, this.pb, this.pf, this.ps, this.nx, this.ny, this.nz, this.N, this.tau0, CS2); [this.pa, this.pb] = [this.pb, this.pa]; this.step++; this.bounds(); } }
  _view(v, r, k = 1) { const n = this.nx * this.ny * this.nz; const out = (at, len) => { const a = new Float32Array(this.mem.buffer, at, len).slice(); if (k !== 1) for (let i = 0; i < len; i++) a[i] *= k; return a; }; return { vel: out(v, 3 * n), cp: this.toCp(out(r, n)) }; }
  /** The air now: velocity as a share of the reference speed (3 per cell) and pressure coefficient. */
  now() { this.w.read(this.pa, this.pf, this.pv, this.pr, this.nx, this.ny, this.nz, this.N, this.U, 0); return this._view(this.pv, this.pr); }
  /** Add the current state to the running average; mean() reads it. */
  sample() { this.w.read(this.pa, this.pf, this.qv, this.qr, this.nx, this.ny, this.nz, this.N, this.U, this.samples ? 1 : 0); this.samples++; }
  mean() { return this._view(this.qv, this.qr, 1 / this.samples); }
  /** Density difference to pressure coefficient, zero in the undisturbed wind just inside the inlets. */
  toCp(dp) { const { nx, ny, nz, U, faces: F } = this; let s = 0, m = 0; const add = (i, j, k) => { s += dp[i + nx * (j + ny * k)]; m++; };
    for (let k = 0; k < nz; k++) { if (F[0] === 1 || F[1] === 1) for (let j = 0; j < ny; j++) add(F[0] === 1 ? 1 : nx - 2, j, k); if (F[2] === 1 || F[3] === 1) for (let i = 0; i < nx; i++) add(i, F[2] === 1 ? 1 : ny - 2, k); }
    const ref = s / m, q = 1.5 * U * U; for (let i = 0; i < dp.length; i++) dp[i] = (dp[i] - ref) / q; return dp; } // p = density/3, q = U²/2
  /** False once the solution has blown up. */
  sane() { const f = new Float32Array(this.mem.buffer, this.pa, this.N); for (let k = 0; k < 400; k++) { const c = this.at((k * 7) % this.nx, (k * 13) % this.ny, (k * 5) % this.nz); if (this.flag[c] !== 2 && !(Math.abs(f[c]) < 0.2)) return false; } return true; }
}

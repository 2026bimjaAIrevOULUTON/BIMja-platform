// Model triangles to the cells of the wind tunnel. The grid is turned to follow the building's own walls, so straight
// walls stay straight. Surfaces are marked on a finer grid, the outside air is flooded in from the edge, and whatever
// it cannot reach is building: rooms behind closed doors and windows count as solid, open sheds and courtyards do not.
export const AIR = 0, BUILDING = 1, SURROUNDINGS = 2;

/** Direction of most of the wall area, degrees anticlockwise from x, in (-45, 45]. tris: flat xyz, metres, z up. */
export function wallAxis(tris) {
  let s = 0, c = 0; for (let i = 0; i < tris.length; i += 9) { const ax = tris[i + 3] - tris[i], ay = tris[i + 4] - tris[i + 1], az = tris[i + 5] - tris[i + 2], bx = tris[i + 6] - tris[i], by = tris[i + 7] - tris[i + 1], bz = tris[i + 8] - tris[i + 2];
    const nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx, h = Math.hypot(nx, ny), l = Math.hypot(h, nz); if (!(l > 0) || h / l < 0.9) continue; const a = 4 * Math.atan2(ny, nx); s += l * Math.sin(a); c += l * Math.cos(a); }
  if (Math.hypot(s, c) < 1e-9) return 0; const d = (Math.atan2(s, c) / 4) * (180 / Math.PI); return Math.abs(d) < 0.05 ? 0 : d;
}
export function turn(tris, deg) { if (!deg) return tris; const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a), out = new Float32Array(tris.length); for (let i = 0; i < tris.length; i += 3) { out[i] = tris[i] * c - tris[i + 1] * s; out[i + 1] = tris[i] * s + tris[i + 1] * c; out[i + 2] = tris[i + 2]; } return out; }
export function bounds(tris, z0 = -Infinity) { const b = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]; for (let i = 0; i < tris.length; i += 9) { if (Math.max(tris[i + 2], tris[i + 5], tris[i + 8]) <= z0) continue; for (let v = i; v < i + 9; v += 3) for (let a = 0; a < 3; a++) { const p = tris[v + a]; if (p < b[a]) b[a] = p; if (p > b[a + 3]) b[a + 3] = p; } } return b; }

/** Mark solids in out (Uint8Array nx*ny*nz) with label. origin: corner of cell 0,0,0; dx: cell size; the tris are already in grid axes. */
export function voxelise(tris, { nx, ny, nz, dx, origin }, label, out = new Uint8Array(nx * ny * nz)) {
  const b = bounds(tris, origin[2]); if (!(b[3] >= b[0])) return out;
  const lo = [0, 1, 2].map((a) => Math.max(0, Math.floor((b[a] - origin[a]) / dx + 1e-4) - 1)), n = [nx, ny, nz], hi = [0, 1, 2].map((a) => Math.min(n[a], Math.ceil((b[a + 3] - origin[a]) / dx - 1e-4) + 1)); lo[2] = 0; if (hi.some((h, a) => h <= lo[a])) return out;
  const c = hi.map((h, a) => h - lo[a]); const r = c[0] * c[1] * c[2] * 27 < 6e7 ? 3 : 2; const f = dx / r; const [fx, fy, fz] = c.map((v) => v * r).map((v, a) => (a < 2 ? v + 2 : v + 1)); // one fine cell of open air at the sides and on top
  const o = [origin[0] + lo[0] * dx - f, origin[1] + lo[1] * dx - f, origin[2]]; const G = new Uint8Array(fx * fy * fz); const FXY = fx * fy;
  const e = 1e-4 * f; // a surface exactly between two cells goes to the same one every time
  for (let i = 0; i < tris.length; i += 9) {
    const x = (tris[i] - o[0] + e) / f, y = (tris[i + 1] - o[1] + e) / f, z = (tris[i + 2] - o[2] + e) / f, ax = (tris[i + 3] - tris[i]) / f, ay = (tris[i + 4] - tris[i + 1]) / f, az = (tris[i + 5] - tris[i + 2]) / f, bx = (tris[i + 6] - tris[i]) / f, by = (tris[i + 7] - tris[i + 1]) / f, bz = (tris[i + 8] - tris[i + 2]) / f;
    const m = Math.min(4000, Math.max(1, Math.ceil(2 * Math.max(Math.hypot(ax, ay, az), Math.hypot(bx, by, bz), Math.hypot(ax - bx, ay - by, az - bz)))));
    for (let p = 0; p <= m; p++) { const u = p / m; for (let q = 0; q <= m - p; q++) { const v = q / m; const X = Math.floor(x + u * ax + v * bx), Y = Math.floor(y + u * ay + v * by), Z = Math.floor(z + u * az + v * bz); if (X > 0 && Y > 0 && Z >= 0 && X < fx - 1 && Y < fy - 1 && Z < fz - 1) G[X + fx * Y + FXY * Z] = 1; } }
  }
  // outside air from the sides and the top (not from below the ground)
  const st = new Int32Array(G.length); let sp = 0; const push = (k) => { if (G[k] === 0) { G[k] = 2; st[sp++] = k; } };
  for (let Y = 0; Y < fy; Y++) for (let X = 0; X < fx; X++) push(X + fx * Y + FXY * (fz - 1)); for (let Z = 0; Z < fz; Z++) { for (let X = 0; X < fx; X++) { push(X + FXY * Z); push(X + fx * (fy - 1) + FXY * Z); } for (let Y = 0; Y < fy; Y++) { push(fx * Y + FXY * Z); push(fx - 1 + fx * Y + FXY * Z); } }
  while (sp) { const k = st[--sp], X = k % fx, Y = Math.floor(k / fx) % fy, Z = Math.floor(k / FXY); if (X > 0) push(k - 1); if (X < fx - 1) push(k + 1); if (Y > 0) push(k - fx); if (Y < fy - 1) push(k + fx); if (Z > 0) push(k - FXY); if (Z < fz - 1) push(k + FXY); }
  // back to tunnel cells: solid when at least half of it is; a wall or canopy thinner than that still blocks its cell
  const half = new Uint8Array(c[0] * c[1] * c[2]), thin = new Uint8Array(half.length); const at = (i, j, k) => i + c[0] * (j + c[1] * k);
  for (let k = 0; k < c[2]; k++) for (let j = 0; j < c[1]; j++) for (let i = 0; i < c[0]; i++) { let s = 0, px = 0, py = 0, pz = 0;
    for (let w = 0; w < r; w++) for (let v = 0; v < r; v++) for (let u = 0; u < r; u++) if (G[1 + i * r + u + fx * (1 + j * r + v) + FXY * (k * r + w)] !== 2) { s++; px |= 1 << (v + r * w); py |= 1 << (u + r * w); pz |= 1 << (u + r * v); }
    if (2 * s >= r ** 3) half[at(i, j, k)] = 1; else if (s) { const n = (m) => { let q = 0; for (; m; m &= m - 1) q++; return 2 * q > r * r; }; thin[at(i, j, k)] = (n(px) ? 1 : 0) | (n(py) ? 2 : 0) | (n(pz) ? 4 : 0); } }
  const is = (i, j, k) => i >= 0 && j >= 0 && k >= 0 && i < c[0] && j < c[1] && k < c[2] && half[at(i, j, k)];
  for (let k = 0; k < c[2]; k++) for (let j = 0; j < c[1]; j++) for (let i = 0; i < c[0]; i++) { const t = thin[at(i, j, k)]; if (t && (((t & 1) && !is(i - 1, j, k) && !is(i + 1, j, k)) || ((t & 2) && !is(i, j - 1, k) && !is(i, j + 1, k)) || ((t & 4) && !is(i, j, k - 1) && !is(i, j, k + 1)))) half[at(i, j, k)] = 1; }
  for (let k = 0; k < c[2]; k++) for (let j = 0; j < c[1]; j++) for (let i = 0; i < c[0]; i++) if (half[at(i, j, k)]) { const t = i + lo[0] + nx * (j + lo[1] + ny * (k + lo[2])); if (!out[t]) out[t] = label; }
  return out;
}

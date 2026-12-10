// Ornament and fine architectural detail as ordinary BIMja solids: moulding profiles (classical and Mughal), eaves
// with brackets (chhajja), pierced screens (jali), stone inlay (pietra dura / parchin kari) and lofts. Everything is
// generated as sweep, group or loft specs, so it has volume, an IFC class, quantities and drawings like any element.
// Units mm. Profiles are [u, v]: u to the right of the path direction (outward for counter-clockwise outlines), v up,
// origin at the face of the wall at the bottom of the moulding.

const arc = (cx, cy, r, a0, a1, n = 8) => Array.from({ length: n + 1 }, (_, i) => { const a = a0 + ((a1 - a0) * i) / n; return [cx + r * Math.cos(a), cy + r * Math.sin(a)]; });
const P = Math.PI;
const round = (pts) => pts.map(([u, v]) => [Math.round(u * 10) / 10, Math.round(v * 10) / 10]);
// Each profile is drawn for a nominal height H = 100 and scaled; returns a closed polygon in (u, v), CCW.
const BASE = {
  fillet: () => [[0, 0], [12, 0], [12, 100], [0, 100]],
  torus: () => [[0, 0], ...arc(0, 50, 50, -P / 2, P / 2, 12).slice(1, -1), [0, 100]],
  astragal: () => [[0, 0], [10, 0], ...arc(10, 50, 50, -P / 2, P / 2, 12).slice(1, -1), [10, 100], [0, 100]],
  ovolo: () => [[0, 0], [80, 0], ...arc(0, 0, 80, 0, P / 2, 10).slice(1, -1), [0, 80], [0, 100]].map(([u, v]) => [u, Math.min(v, 100)]),
  cavetto: () => [[0, 0], [8, 0], ...arc(88, 0, 80, P, P / 2, 10).slice(1), [88, 100], [0, 100]],
  cyma_recta: () => [[0, 0], [5, 0], ...arc(5, 50, 50, -P / 2, 0, 8).slice(1), ...arc(105, 50, 50, P, P / 2, 8).slice(1), [105, 100], [0, 100]],
  cyma_reversa: () => [[0, 0], [5, 0], ...arc(55, 0, 50, P, P / 2, 8).slice(1), ...arc(55, 100, 50, -P / 2, 0, 8).slice(1), [0, 100]],
  scotia: () => [[0, 0], [70, 0], [70, 10], ...arc(70, 55, 45, -P / 2, -P * 1.5, 12).slice(1).map(([u, v]) => [Math.min(u, 70), v]), [70, 100], [0, 100]],
  bead: () => [[0, 0], ...arc(0, 50, 50, -P / 2, P / 2, 12).slice(1, -1), [0, 100]].map(([u, v]) => [u * 0.6, v]),
  // composite architrave: three fascias stepping out, a cyma reversa and a fillet on top
  architrave: () => [[0, 0], [20, 0], [20, 30], [32, 30], [32, 58], [45, 58], [45, 80], ...arc(57, 80, 12, P, P / 2, 6).slice(1), [65, 92], [65, 100], [0, 100]],
  // classical cornice: bed mould, corona with drip, cyma recta crown
  cornice: () => [[0, 0], [15, 0], ...arc(15, 18, 18, -P / 2, 0, 6).slice(1), [45, 18], [45, 25], [95, 25], [95, 55], [90, 55], [90, 62], ...arc(110, 62, 20, P, P * 1.5, 6).slice(1).map(([u, v]) => [u, 62 + (62 - v)]), [130, 82], [130, 100], [0, 100]],
  plinth: () => [[0, 0], [70, 0], [70, 45], [55, 45], ...arc(55, 70, 25, -P / 2, P / 2, 8).slice(1, -1), [40, 95], [40, 100], [0, 100]],
  dado_rail: () => [[0, 0], [10, 0], ...arc(10, 30, 30, -P / 2, 0, 6).slice(1), [40, 60], [28, 60], ...arc(28, 80, 20, -P / 2, P / 2, 6).slice(1, -1), [10, 100], [0, 100]],
  // wall coping centred on the path: weathered top, throatings both sides (u from -60 to +60 at H = 100)
  coping: () => [[-60, 0], [-48, 0], [-48, 10], [48, 10], [48, 0], [60, 0], [60, 55], [0, 100], [-60, 55]],
  // Mughal: lotus-petal base (padma) and the cushion capital band
  padma: () => BASE.cyma_recta().map(([u, v]) => [u, 100 - v]).reverse(),
  cushion: () => [[0, 0], [25, 0], ...arc(25, 50, 50, -P / 2, P / 2, 14).slice(1, -1).map(([u, v]) => [u * 0.9, v]), [25, 100], [0, 100]],
};
export const PROFILE_NAMES = Object.keys(BASE);
/** A library profile scaled to height h (mm) and projection k (multiplier on depth). */
export function mouldingProfile(name, h = 300, k = 1) {
  const f = BASE[name]; if (!f) throw Object.assign(new Error(`profile must be one of ${PROFILE_NAMES.join(", ")}`), { code: "bad_arg" });
  const s = h / 100; let pts = f().map(([u, v]) => [u * s * k, v * s]);
  pts = pts.filter((p, i) => i === 0 || Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) > 0.5);
  let a = 0; for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length]; a += p[0] * q[1] - q[0] * p[1]; }
  if (a < 0) pts.reverse(); return round(pts);
}

/** Chhajja (sloping stone eave) cross-section: depth D out from the wall, thickness t at the wall, slope, front drip. */
export function chhajjaProfile(D = 900, t = 150, slope_deg = 18, drip = 60) {
  const fall = D * Math.tan((slope_deg * P) / 180);
  return round([[0, -t * 0.4], [D, -fall - drip], [D, -fall + t * 0.55], [D - 40, -fall + t * 0.55], [0, t * 0.6]]).map(([u, v]) => [u, v]);
}
/** Bracket (corbel) side profile under an eave: projects p from the wall, h tall, S-curved underside, top at v = 0. */
export function bracketProfile(p = 650, h = 900) {
  const under = Array.from({ length: 13 }, (_, i) => { const t = i / 12; return [p * (1 - t) * (1 - 0.15 * t) + 0.15 * p * t * 0, -0.15 * h - 0.85 * h * (1 - Math.cos(P * t)) / 2]; });
  const pts = [[0, 0], [0, -h], ...under.reverse().slice(1), [p, 0]];
  return round(pts.filter((q, i) => i === 0 || Math.hypot(q[0] - pts[i - 1][0], q[1] - pts[i - 1][1]) > 0.5));
}

// ---------------------------------------------------------------- 2D patterns in a local (s, t) panel frame
const clipSeg = (a, b, W, H) => { // Liang–Barsky to [0,W]×[0,H]
  let t0 = 0, t1 = 1; const dx = b[0] - a[0], dy = b[1] - a[1];
  for (const [p, q] of [[-dx, a[0]], [dx, W - a[0]], [-dy, a[1]], [dy, H - a[1]]]) { if (p === 0) { if (q < 0) return null; } else { const r = q / p; if (p < 0) { if (r > t1) return null; if (r > t0) t0 = r; } else { if (r < t0) return null; if (r < t1) t1 = r; } } }
  return [[a[0] + t0 * dx, a[1] + t0 * dy], [a[0] + t1 * dx, a[1] + t1 * dy]];
};
const polyline = (pts) => pts.slice(1).map((p, i) => [pts[i], p]);
/** Segments of a screen or inlay pattern inside a W × H panel; cell = module size (mm). */
export function patternSegments(pattern, W, H, cell = 200) {
  const segs = []; const add = (a, b) => { const c = clipSeg(a, b, W, H); if (c && Math.hypot(c[1][0] - c[0][0], c[1][1] - c[0][1]) > 5) segs.push(c); };
  const nx = Math.ceil(W / cell) + 1, ny = Math.ceil(H / cell) + 1;
  if (pattern === "lattice") { for (let k = -ny; k <= nx + ny; k++) { add([k * cell, 0], [k * cell + H, H]); add([k * cell, 0], [k * cell - H, H]); } }
  else if (pattern === "grid") { for (let i = 0; i <= nx; i++) add([i * cell, 0], [i * cell, H]); for (let j = 0; j <= ny; j++) add([0, j * cell], [W, j * cell]); }
  else if (pattern === "star8") { // octagram in every cell: a square and the same square turned 45°, joined to the cell corners
    for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) { const cx = (i + 0.5) * cell, cy = (j + 0.5) * cell, r = cell * 0.36;
      for (const ph of [0, P / 4]) { const q = Array.from({ length: 5 }, (_, k) => [cx + r * Math.cos(ph + (k * P) / 2), cy + r * Math.sin(ph + (k * P) / 2)]); for (const [a, b] of polyline(q)) add(a, b); }
      for (const k of [0, 1, 2, 3]) { const a = P / 4 + (k * P) / 2; add([cx + r * Math.cos(a), cy + r * Math.sin(a)], [cx + cell * 0.5 * Math.SQRT2 * Math.cos(a), cy + cell * 0.5 * Math.SQRT2 * Math.sin(a)]); } } }
  else if (pattern === "hex") { const r = cell / 2, w = Math.sqrt(3) * r;
    for (let j = -1; j <= Math.ceil(H / (1.5 * r)) + 1; j++) for (let i = -1; i <= Math.ceil(W / w) + 1; i++) { const cx = i * w + (j % 2 ? w / 2 : 0), cy = j * 1.5 * r;
      const q = Array.from({ length: 7 }, (_, k) => [cx + r * Math.cos(P / 6 + (k * P) / 3), cy + r * Math.sin(P / 6 + (k * P) / 3)]); for (const [a, b] of polyline(q)) add(a, b); } }
  else if (pattern === "rosette") { // one central eight-petal flower with a ring, for spandrels and dado panels
    const cx = W / 2, cy = H / 2, R = Math.min(W, H) * 0.42;
    for (let k = 0; k < 8; k++) { const a = (k * P) / 4; const tip = [cx + R * Math.cos(a), cy + R * Math.sin(a)]; const l = [cx + R * 0.45 * Math.cos(a - 0.28), cy + R * 0.45 * Math.sin(a - 0.28)], r = [cx + R * 0.45 * Math.cos(a + 0.28), cy + R * 0.45 * Math.sin(a + 0.28)];
      for (const [a1, b1] of polyline([[cx, cy], l, tip, r, [cx, cy]])) add(a1, b1); }
    for (const [a1, b1] of polyline(Array.from({ length: 33 }, (_, k) => [cx + R * 1.08 * Math.cos((k * P) / 16), cy + R * 1.08 * Math.sin((k * P) / 16)]))) add(a1, b1); }
  else if (pattern === "vine") { // running scroll along the panel's long axis with alternating leaves
    const long = W >= H, Lx = long ? W : H, Hy = long ? H : W; const T = ([u, v]) => (long ? [u, v] : [Hy - v, u]); const ad = (a, b) => add(T(a), T(b));
    const amp = Hy * 0.28, n = Math.max(2, Math.round(Lx / cell)); const curve = Array.from({ length: n * 12 + 1 }, (_, k) => { const s = (k / (n * 12)) * Lx; return [s, Hy / 2 + amp * Math.sin((s / Lx) * n * 2 * P)]; });
    for (const [a, b] of polyline(curve)) ad(a, b);
    for (let k = 0; k < n * 2; k++) { const s = ((k + 0.25) / (n * 2)) * Lx; const y = Hy / 2 + amp * Math.sin((s / Lx) * n * 2 * P); const dir = k % 2 ? -1 : 1; const L = Hy * 0.3;
      for (const [a, b] of polyline([[s, y], [s + L * 0.35, y + dir * L * 0.45], [s + L * 0.9, y + dir * L * 0.55], [s + L * 0.45, y + dir * L * 0.1], [s, y]])) ad(a, b); } }
  else if (pattern === "border") { // frame with a chevron band between two lines
    const m = Math.min(W, H) * 0.06; for (const o of [0, m * 2]) for (const [a, b] of polyline([[o, o], [W - o, o], [W - o, H - o], [o, H - o], [o, o]])) add(a, b);
    const step = m * 2; for (let s = 0; s < W; s += step) { add([s, m * 0.4], [s + step / 2, m * 1.6]); add([s + step / 2, m * 1.6], [s + step, m * 0.4]); add([s, H - m * 0.4], [s + step / 2, H - m * 1.6]); add([s + step / 2, H - m * 1.6], [s + step, H - m * 0.4]); } }
  else if (pattern === "solid") { if (W >= H) add([0, H / 2], [W, H / 2]); else add([W / 2, 0], [W / 2, H]); } // one strip as wide as the panel (set line = the short side)
  else if (pattern === "script") { // stylised calligraphy along the band's long axis: tall uprights, baselines, sweeps and dots between two rules.
    // A representation for massing and renders, never a transcription of a real inscription.
    const long = W >= H, L = long ? W : H, B = long ? H : W; const P2 = (u, v) => (long ? [u, v] : [B - v, u]);
    let seed = Math.round(L * 7 + B * 13) % 2147483647 || 1; const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
    const m = B * 0.12, base = B * 0.3, top = B - m; add(P2(0, m * 0.5), P2(L, m * 0.5)); add(P2(0, B - m * 0.5), P2(L, B - m * 0.5));
    for (let u = B * 0.4; u < L - B * 0.4; ) { const g = B * (0.16 + 0.24 * rnd()), k = rnd();
      if (k < 0.3) add(P2(u, base), P2(u, top)); // upright (alif / lam)
      else if (k < 0.6) { add(P2(u, base), P2(u + g, base)); add(P2(u + g, base), P2(u + g, base + (top - base) * 0.45)); } // baseline with a tooth
      else if (k < 0.85) { const pts = Array.from({ length: 6 }, (_, i) => { const a = Math.PI * (i / 5); return P2(u + g / 2 - (g / 2) * Math.cos(a), base - (base - m) * 0.8 * Math.sin(a)); }); for (let i = 0; i + 1 < pts.length; i++) add(pts[i], pts[i + 1]); } // descending bowl
      else { const v = base + (top - base) * (0.6 + 0.25 * rnd()); add(P2(u, v), P2(u + B * 0.08, v)); } // dot
      u += g + B * 0.07; } }
  else throw Object.assign(new Error("pattern must be lattice, grid, star8, hex, rosette, vine, border, solid or script"), { code: "bad_arg" });
  return segs;
}
/** Map a local panel point (s along the wall, t up, n out of the wall) to world mm. */
export const panelToWorld = (at, dir_deg, s, t, n = 0) => { const a = (dir_deg * P) / 180, d = [Math.cos(a), Math.sin(a)], o = [d[1], -d[0]]; return [at[0] + d[0] * s + o[0] * n, at[1] + d[1] * s + o[1] * n, at[2] + t]; };
/** Square-section sweeps for each segment: a jali's ribs or an inlay's strips. */
export function segmentSweeps(segs, at, dir_deg, size, n = 0) {
  const h = size / 2, prof = [[-h, -h], [h, -h], [h, h], [-h, h]];
  return segs.map(([a, b]) => ({ shape: "sweep", profile: prof, path: [panelToWorld(at, dir_deg, a[0], a[1], n), panelToWorld(at, dir_deg, b[0], b[1], n)] }));
}


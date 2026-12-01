// Scan to BIM: find building elements in a point cloud (mm, relative to the cloud origin).
//   voxel thinning -> normals (PCA on neighbours) -> planar regions (region growing) -> floors, ceilings and levels
//   (horizontal planes, which way the room is), slab outlines, walls (paired parallel faces give the thickness),
//   columns (vertical clusters: circle or rectangle fit) and pipes (elongated clusters: circle fit across the axis).
// Every element carries how well it fits its points (RMS mm), the points it rests on, and what was assumed.
// The result is a proposal for people to check: scans see surfaces, not what is inside walls or above ceilings.

const key = (i, j, k) => `${i},${j},${k}`;
function voxel(points, v, max = 250000) {
  const m = new Map(); const n = points.length / 3;
  for (let p = 0; p < n; p++) { const x = points[p * 3], y = points[p * 3 + 1], z = points[p * 3 + 2]; const k = key(Math.floor(x / v), Math.floor(y / v), Math.floor(z / v));
    let c = m.get(k); if (!c) m.set(k, (c = [0, 0, 0, 0])); c[0] += x; c[1] += y; c[2] += z; c[3]++; }
  let cells = [...m.values()]; if (cells.length > max) { const st = cells.length / max; cells = cells.filter((_, i) => Math.floor(i / st) !== Math.floor((i - 1) / st)); }
  const P = new Float64Array(cells.length * 3); cells.forEach((c, i) => { P[i * 3] = c[0] / c[3]; P[i * 3 + 1] = c[1] / c[3]; P[i * 3 + 2] = c[2] / c[3]; }); return P;
}
class Grid { constructor(P, cell) { this.P = P; this.c = cell; this.m = new Map(); for (let i = 0; i < P.length / 3; i++) { const k = this.k(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]); let a = this.m.get(k); if (!a) this.m.set(k, (a = [])); a.push(i); } }
  k(x, y, z) { return key(Math.floor(x / this.c), Math.floor(y / this.c), Math.floor(z / this.c)); }
  near(i, r, out = []) { out.length = 0; const P = this.P, x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2], c = this.c, r2 = r * r; const ci = Math.floor(x / c), cj = Math.floor(y / c), ck = Math.floor(z / c);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let d = -1; d <= 1; d++) { const L = this.m.get(key(ci + a, cj + b, ck + d)); if (!L) continue; for (const j of L) { const dx = P[j * 3] - x, dy = P[j * 3 + 1] - y, dz = P[j * 3 + 2] - z; if (dx * dx + dy * dy + dz * dz <= r2) out.push(j); } }
    return out; } }
// symmetric 3x3 eigen decomposition (Jacobi); returns values ascending and column vectors
export function eig3(A) {
  const a = [[A[0], A[1], A[2]], [A[1], A[3], A[4]], [A[2], A[4], A[5]]]; const V = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  for (let sweep = 0; sweep < 30; sweep++) { const off = Math.abs(a[0][1]) + Math.abs(a[0][2]) + Math.abs(a[1][2]); if (off < 1e-12) break;
    for (const [p, q] of [[0, 1], [0, 2], [1, 2]]) { if (Math.abs(a[p][q]) < 1e-15) continue; const th = (a[q][q] - a[p][p]) / (2 * a[p][q]); const t = Math.sign(th || 1) / (Math.abs(th) + Math.sqrt(th * th + 1)); const c = 1 / Math.sqrt(t * t + 1), s = t * c;
      for (let k = 0; k < 3; k++) { const akp = a[k][p], akq = a[k][q]; a[k][p] = c * akp - s * akq; a[k][q] = s * akp + c * akq; }
      for (let k = 0; k < 3; k++) { const apk = a[p][k], aqk = a[q][k]; a[p][k] = c * apk - s * aqk; a[q][k] = s * apk + c * aqk; }
      for (let k = 0; k < 3; k++) { const vkp = V[k][p], vkq = V[k][q]; V[k][p] = c * vkp - s * vkq; V[k][q] = s * vkp + c * vkq; } } }
  const idx = [0, 1, 2].sort((i, j) => a[i][i] - a[j][j]); return { values: idx.map((i) => a[i][i]), vectors: idx.map((i) => [V[0][i], V[1][i], V[2][i]]) };
}
function pca(P, ids) { let cx = 0, cy = 0, cz = 0; for (const i of ids) { cx += P[i * 3]; cy += P[i * 3 + 1]; cz += P[i * 3 + 2]; } const n = ids.length; cx /= n; cy /= n; cz /= n;
  let xx = 0, xy = 0, xz = 0, yy = 0, yz = 0, zz = 0; for (const i of ids) { const dx = P[i * 3] - cx, dy = P[i * 3 + 1] - cy, dz = P[i * 3 + 2] - cz; xx += dx * dx; xy += dx * dy; xz += dx * dz; yy += dy * dy; yz += dy * dz; zz += dz * dz; }
  const e = eig3([xx / n, xy / n, xz / n, yy / n, yz / n, zz / n]); return { c: [cx, cy, cz], ...e }; }
const pct = (arr, q) => { const a = Float64Array.from(arr).sort(); return a.length ? a[Math.min(a.length - 1, Math.max(0, Math.floor(q * (a.length - 1))))] : 0; };
const r1 = (v) => Math.round(v);

// 2D outline of points (occupancy grid -> close -> largest component -> boundary trace -> simplify)
function outline(xy, cell) {
  let minx = Infinity, miny = Infinity, maxx = -Infinity, maxy = -Infinity; for (let i = 0; i < xy.length; i += 2) { minx = Math.min(minx, xy[i]); miny = Math.min(miny, xy[i + 1]); maxx = Math.max(maxx, xy[i]); maxy = Math.max(maxy, xy[i + 1]); }
  const M = 4; const W = Math.ceil((maxx - minx) / cell) + 2 * M + 1, H = Math.ceil((maxy - miny) / cell) + 2 * M + 1; if (W * H > 4e6) return null;
  let g = new Uint8Array(W * H); for (let i = 0; i < xy.length; i += 2) g[(Math.floor((xy[i + 1] - miny) / cell) + M) * W + Math.floor((xy[i] - minx) / cell) + M] = 1;
  const morph = (src, dil) => { const o = new Uint8Array(W * H); for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { let v = dil ? 0 : 1; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const s = src[(y + dy) * W + x + dx]; if (dil) v |= s; else v &= s; } o[y * W + x] = v; } return o; };
  g = morph(morph(morph(morph(g, true), true), false), false); // close twice: bridge gaps where furniture hid the floor
  // fill holes: flood the outside from the border
  const out = new Uint8Array(W * H); const st = [0]; out[0] = 1; while (st.length) { const p = st.pop(); const x = p % W, y = (p / W) | 0; for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const nx = x + dx, ny = y + dy; if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue; const q = ny * W + nx; if (!out[q] && !g[q]) { out[q] = 1; st.push(q); } } }
  for (let i = 0; i < g.length; i++) g[i] = out[i] ? 0 : 1;
  // largest component
  const lab = new Int32Array(W * H); let best = 0, bestN = 0, L = 0; for (let i = 0; i < g.length; i++) if (g[i] && !lab[i]) { L++; let n = 0; const s = [i]; lab[i] = L; while (s.length) { const p = s.pop(); n++; const x = p % W, y = (p / W) | 0; for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const q = (y + dy) * W + x + dx; if (g[q] && !lab[q]) { lab[q] = L; s.push(q); } } } if (n > bestN) { bestN = n; best = L; } }
  if (!best) return null;
  // trace boundary vertices along cell edges (square tracing on the corner grid)
  const inside = (x, y) => x >= 0 && y >= 0 && x < W && y < H && lab[y * W + x] === best;
  let sx = -1, sy = -1; for (let y = 0; y < H && sx < 0; y++) for (let x = 0; x < W; x++) if (inside(x, y)) { sx = x; sy = y; break; }
  const pts = []; let x = sx, y = sy, dir = 0; const DX = [1, 0, -1, 0], DY = [0, 1, 0, -1]; // walk corners with the region on the left
  for (let guard = 0; guard < 4 * W * H; guard++) { pts.push([x, y]);
    // corner (x,y); cells around: TL(x-1,y-1) TR(x,y-1) BL(x-1,y) BR(x,y) in grid coords (y down = +)
    const right = [[inside(x, y - 1), inside(x, y)], [inside(x, y), inside(x - 1, y)], [inside(x - 1, y), inside(x - 1, y - 1)], [inside(x - 1, y - 1), inside(x, y - 1)]];
    for (const turn of [3, 0, 1, 2]) { const d = (dir + turn) % 4; const [a, b] = right[d]; if (!a && b) { dir = d; break; } }
    x += DX[dir]; y += DY[dir]; if (x === sx && y === sy) break; }
  const poly = pts.map(([gx, gy]) => [minx + (gx - M) * cell, miny + (gy - M) * cell]);
  return dp(poly, cell * 1.2);
}
function dp(pts, tol) { if (pts.length < 4) return pts; const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
  const rec = (a, b) => { let md = 0, mi = -1; const [x1, y1] = pts[a], [x2, y2] = pts[b]; const L = Math.hypot(x2 - x1, y2 - y1) || 1; for (let i = a + 1; i < b; i++) { const d = Math.abs((x2 - x1) * (y1 - pts[i][1]) - (x1 - pts[i][0]) * (y2 - y1)) / L; if (d > md) { md = d; mi = i; } } if (md > tol) { keep[mi] = 1; rec(a, mi); rec(mi, b); } };
  rec(0, pts.length - 1); const o = pts.filter((_, i) => keep[i]); if (o.length > 3 && Math.hypot(o[0][0] - o[o.length - 1][0], o[0][1] - o[o.length - 1][1]) < tol) o.pop(); return o; }
const area = (p) => { let s = 0; for (let i = 0; i < p.length; i++) { const [a, b] = p[i], [c, d] = p[(i + 1) % p.length]; s += a * d - b * c; } return s / 2; };
// algebraic circle fit (Kasa)
function circleFit(xy) { const n = xy.length / 2; let mx = 0, my = 0; for (let i = 0; i < n; i++) { mx += xy[i * 2]; my += xy[i * 2 + 1]; } mx /= n; my /= n;
  let suu = 0, svv = 0, suv = 0, suuu = 0, svvv = 0, suvv = 0, svuu = 0; for (let i = 0; i < n; i++) { const u = xy[i * 2] - mx, v = xy[i * 2 + 1] - my; suu += u * u; svv += v * v; suv += u * v; suuu += u * u * u; svvv += v * v * v; suvv += u * v * v; svuu += v * u * u; }
  const det = suu * svv - suv * suv; if (Math.abs(det) < 1e-9) return null; const b1 = (suuu + suvv) / 2, b2 = (svvv + svuu) / 2; const uc = (b1 * svv - b2 * suv) / det, vc = (suu * b2 - suv * b1) / det;
  const r = Math.sqrt(uc * uc + vc * vc + (suu + svv) / n); let e = 0; for (let i = 0; i < n; i++) { const d = Math.hypot(xy[i * 2] - mx - uc, xy[i * 2 + 1] - my - vc) - r; e += d * d; }
  return { cx: mx + uc, cy: my + vc, r, rms: Math.sqrt(e / n) }; }

export function detect(points, opts = {}) {
  const v = opts.voxel ?? 40; const minArea = opts.min_area ?? 0.6e6; const angTol = Math.cos(((opts.angle_deg ?? 12) * Math.PI) / 180); const distTol = opts.plane_tol ?? Math.max(25, v * 0.8);
  const P = voxel(points, v, opts.max_voxels ?? 250000); const n = P.length / 3; if (n < 50) return { ok: false, error: "too few points after thinning" };
  const R = v * 2.6; const G = new Grid(P, R); const N = new Float64Array(n * 3), curv = new Float64Array(n).fill(1); const nb = [];
  for (let i = 0; i < n; i++) { G.near(i, R, nb); if (nb.length < 6) continue; const e = pca(P, nb); const s = e.values[0] + e.values[1] + e.values[2] || 1; curv[i] = e.values[0] / s; N[i * 3] = e.vectors[0][0]; N[i * 3 + 1] = e.vectors[0][1]; N[i * 3 + 2] = e.vectors[0][2]; }
  // region growing
  const region = new Int32Array(n).fill(-1); const order = [...Array(n).keys()].filter((i) => curv[i] < 0.04).sort((a, b) => curv[a] - curv[b]); const regions = [];
  for (const seed of order) { if (region[seed] >= 0) continue; const id = regions.length; let nx = N[seed * 3], ny = N[seed * 3 + 1], nz = N[seed * 3 + 2]; let px = P[seed * 3], py = P[seed * 3 + 1], pz = P[seed * 3 + 2];
    const mem = [seed]; region[seed] = id; const q = [seed];
    while (q.length) { const i = q.pop(); G.near(i, R, nb);
      for (const j of nb) { if (region[j] >= 0 || curv[j] > 0.12) continue; const dot = Math.abs(N[j * 3] * nx + N[j * 3 + 1] * ny + N[j * 3 + 2] * nz); if (dot < angTol) continue;
        const dd = Math.abs((P[j * 3] - px) * nx + (P[j * 3 + 1] - py) * ny + (P[j * 3 + 2] - pz) * nz); if (dd > distTol) continue; region[j] = id; mem.push(j); q.push(j);
        if (mem.length % 400 === 0) { const e = pca(P, mem); [nx, ny, nz] = e.vectors[0]; [px, py, pz] = e.c; } } }
    regions.push(mem); }
  const minPts = Math.max(30, Math.round(minArea / (v * v)));
  const planes = []; regions.forEach((mem, id) => { if (mem.length < minPts) { for (const i of mem) region[i] = -1; return; } const e = pca(P, mem); const nrm = e.vectors[0];
    let rms = 0; for (const i of mem) { const d = (P[i * 3] - e.c[0]) * nrm[0] + (P[i * 3 + 1] - e.c[1]) * nrm[1] + (P[i * 3 + 2] - e.c[2]) * nrm[2]; rms += d * d; }
    planes.push({ id, mem, c: e.c, n: nrm, rms: Math.sqrt(rms / mem.length), area: mem.length * v * v }); });
  const H = planes.filter((p) => Math.abs(p.n[2]) > 0.93), Vt = planes.filter((p) => Math.abs(p.n[2]) < 0.2);
  // floors vs ceilings: which side of the plane the rest of the building is on
  let zmin = Infinity, zmax = -Infinity; for (let i = 0; i < n; i++) { zmin = Math.min(zmin, P[i * 3 + 2]); zmax = Math.max(zmax, P[i * 3 + 2]); }
  const floors = [], ceilings = [];
  for (const h of H) { const z = h.c[2]; let minx = Infinity, maxx = -Infinity, miny = Infinity, maxy = -Infinity; for (const i of h.mem) { minx = Math.min(minx, P[i * 3]); maxx = Math.max(maxx, P[i * 3]); miny = Math.min(miny, P[i * 3 + 1]); maxy = Math.max(maxy, P[i * 3 + 1]); }
    let above = 0, below = 0; for (let i = 0; i < n; i += 3) { const x = P[i * 3], y = P[i * 3 + 1]; if (x < minx || x > maxx || y < miny || y > maxy) continue; const dz = P[i * 3 + 2] - z; if (dz > 400) above++; else if (dz < -400) below++; }
    h.z = z; h.box = [minx, miny, maxx, maxy]; (above >= below ? floors : ceilings).push(h); }
  // a slab seen from both sides: a ceiling with another "ceiling" 100-700 mm above it over the same area is the
  // underside and top of one slab; the top is the floor of the level above
  const overlap = (a, b) => Math.max(0, Math.min(a.box[2], b.box[2]) - Math.max(a.box[0], b.box[0])) * Math.max(0, Math.min(a.box[3], b.box[3]) - Math.max(a.box[1], b.box[1]));
  for (const hi of [...ceilings]) { const lo = ceilings.find((c) => c !== hi && hi.z - c.z > 100 && hi.z - c.z < 700 && overlap(c, hi) > 0.5 * Math.min((c.box[2] - c.box[0]) * (c.box[3] - c.box[1]), (hi.box[2] - hi.box[0]) * (hi.box[3] - hi.box[1])));
    if (lo) { ceilings.splice(ceilings.indexOf(hi), 1); floors.push(hi); } }
  // levels: floor surfaces grouped by height
  floors.sort((a, b) => a.z - b.z); const levels = [];
  for (const f of floors) { const L = levels.find((l) => Math.abs(l.z - f.z) < 250); if (L) { L.area += f.area; L.planes.push(f); L.z = (L.z * (L.planes.length - 1) + f.z) / L.planes.length; } else levels.push({ z: f.z, area: f.area, planes: [f] }); }
  const lv = levels.filter((l) => l.area >= (opts.min_level_area ?? 4e6)); const levelAt = (z) => { let best = lv[0]; for (const l of lv) if (l.z <= z + 300) best = l; return best; };
  const elements = []; const used = new Set();
  // slabs
  for (const L of lv) { const xy = []; for (const p of L.planes) for (const i of p.mem) xy.push(P[i * 3], P[i * 3 + 1]); const poly = outline(xy, Math.max(150, v * 3)); if (!poly || poly.length < 3 || Math.abs(area(poly)) < 1e6) continue;
    const below = ceilings.filter((c) => c.z < L.z && L.z - c.z < 700 && L.z - c.z > 100).sort((a, b) => b.z - a.z)[0];
    const rms = Math.max(...L.planes.map((p) => p.rms)); L.planes.forEach((p) => used.add(p.id));
    elements.push({ kind: "floor", level_z: r1(L.z), boundary: (area(poly) < 0 ? poly.reverse() : poly).map(([x, y]) => [r1(x), r1(y)]), thickness: below ? r1(L.z - below.z) : null, rms: +rms.toFixed(1), points: L.planes.reduce((s, p) => s + p.mem.length, 0), assumed: below ? [] : ["slab thickness (underside not scanned)"] }); }
  for (const c of ceilings) { used.add(c.id); const L = levelAt(c.z); elements.push({ kind: "ceiling", z: r1(c.z), level_z: L ? r1(L.z) : null, box: c.box.map(r1), rms: +c.rms.toFixed(1), points: c.mem.length, assumed: [] }); }
  // walls from vertical planes
  const vw = Vt.map((p) => { const nx = p.n[0], ny = p.n[1]; const ln = Math.hypot(nx, ny) || 1; const nrm = [nx / ln, ny / ln]; const d = [-nrm[1], nrm[0]];
    const ts = [], zs = []; for (const i of p.mem) { ts.push((P[i * 3] - p.c[0]) * d[0] + (P[i * 3 + 1] - p.c[1]) * d[1]); zs.push(P[i * 3 + 2]); }
    return { p, nrm, d, off: p.c[0] * nrm[0] + p.c[1] * nrm[1], t0: pct(ts, 0.003), t1: pct(ts, 0.997), z0: pct(zs, 0.003), z1: pct(zs, 0.997) }; })
    .filter((w) => w.z1 - w.z0 >= (opts.min_wall_height ?? 1200) && w.t1 - w.t0 >= 500);
  // express each face's extent in a common frame per pair: project the other face's centre
  const paired = new Set(); let cx = 0, cy = 0; for (let i = 0; i < n; i++) { cx += P[i * 3]; cy += P[i * 3 + 1]; } cx /= n; cy /= n;
  const span = (w, d, o) => { const base = (w.p.c[0] - o[0]) * d[0] + (w.p.c[1] - o[1]) * d[1]; return [base + w.t0 * Math.sign(w.d[0] * d[0] + w.d[1] * d[1] || 1), base + w.t1 * Math.sign(w.d[0] * d[0] + w.d[1] * d[1] || 1)].sort((a, b) => a - b); };
  const cands = [];
  for (let a = 0; a < vw.length; a++) for (let b = a + 1; b < vw.length; b++) { const A = vw[a], B = vw[b]; const dot = A.nrm[0] * B.nrm[0] + A.nrm[1] * B.nrm[1]; if (Math.abs(dot) < 0.996) continue;
    const sep = Math.abs((B.p.c[0] - A.p.c[0]) * A.nrm[0] + (B.p.c[1] - A.p.c[1]) * A.nrm[1]); if (sep < (opts.min_thickness ?? 60) || sep > (opts.max_thickness ?? 700)) continue;
    const o = A.p.c, sa = span(A, A.d, o), sb = span(B, A.d, o); const ov = Math.min(sa[1], sb[1]) - Math.max(sa[0], sb[0]); const short = Math.min(sa[1] - sa[0], sb[1] - sb[0]); if (ov < 0.5 * short) continue;
    const zo = Math.min(A.z1, B.z1) - Math.max(A.z0, B.z0); if (zo < 0.5 * Math.min(A.z1 - A.z0, B.z1 - B.z0)) continue;
    cands.push({ a, b, sep, score: ov / Math.max(sa[1] - sa[0], sb[1] - sb[0]) - sep / 5000 }); }
  cands.sort((x, y) => y.score - x.score);
  const wallOf = (faces, thickness, centre, assumed) => { const A = faces[0]; const o = A.p.c; const sp = faces.map((f) => span(f, A.d, o)); const t0 = Math.min(...sp.map((s) => s[0])), t1 = Math.max(...sp.map((s) => s[1]));
    const z0 = Math.min(...faces.map((f) => f.z0)), z1 = Math.max(...faces.map((f) => f.z1)); const L = levelAt(z0) || { z: z0 };
    const pt = (t) => [r1(centre[0] + A.d[0] * t), r1(centre[1] + A.d[1] * t)];
    // centre is a point on the centre plane; move it onto the face's line through o
    const s0 = pt(t0), s1 = pt(t1); faces.forEach((f) => used.add(f.p.id));
    return { kind: "wall", start: s0, end: s1, thickness: r1(thickness), base_z: r1(Math.min(z0, L.z)), level_z: r1(L.z), height: r1(z1 - Math.min(z0, L.z)), rms: +Math.max(...faces.map((f) => f.p.rms)).toFixed(1), points: faces.reduce((s, f) => s + f.p.mem.length, 0), assumed }; };
  for (const c of cands) { if (paired.has(c.a) || paired.has(c.b)) continue; paired.add(c.a); paired.add(c.b); const A = vw[c.a], B = vw[c.b];
    const offB = (B.p.c[0] - A.p.c[0]) * A.nrm[0] + (B.p.c[1] - A.p.c[1]) * A.nrm[1]; const centre = [A.p.c[0] + A.nrm[0] * offB / 2, A.p.c[1] + A.nrm[1] * offB / 2];
    // project centre so that t is measured from A's centre along A.d
    elements.push(wallOf([A, B], c.sep, centre, [])); }
  const defT = opts.default_thickness ?? 150;
  for (let i = 0; i < vw.length; i++) { if (paired.has(i)) continue; const A = vw[i]; const toC = (cx - A.p.c[0]) * A.nrm[0] + (cy - A.p.c[1]) * A.nrm[1]; const s = Math.sign(toC || 1);
    elements.push(wallOf([A], defT, [A.p.c[0] + A.nrm[0] * s * defT / 2, A.p.c[1] + A.nrm[1] * s * defT / 2], [`thickness ${defT} mm (only one face scanned)`, "wall set back from the scanned face toward the building centre"])); }
  // columns and pipes from what is left: points not on a used plane
  const rest = []; for (let i = 0; i < n; i++) if (region[i] < 0 || !used.has(region[i])) rest.push(i);
  const RG = new Grid(P, v * 2.2); const comp = new Int32Array(n).fill(-1); const restSet = new Uint8Array(n); for (const i of rest) restSet[i] = 1; let cid = 0;
  for (const s of rest) { if (comp[s] >= 0) continue; const mem = [s]; comp[s] = cid; const q = [s];
    while (q.length) { const i = q.pop(); RG.near(i, v * 2.2, nb); for (const j of nb) if (restSet[j] && comp[j] < 0) { comp[j] = cid; mem.push(j); q.push(j); } }
    cid++;
    if (mem.length < 25) continue; const e = pca(P, mem); const ax = e.vectors[2]; const l1 = e.values[2], l2 = e.values[1];
    let lo = Infinity, hi = -Infinity; for (const i of mem) { const t = (P[i * 3] - e.c[0]) * ax[0] + (P[i * 3 + 1] - e.c[1]) * ax[1] + (P[i * 3 + 2] - e.c[2]) * ax[2]; lo = Math.min(lo, t); hi = Math.max(hi, t); } const len = hi - lo;
    // cross-section in the plane perpendicular to the axis
    const u = Math.abs(ax[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0]; const b1 = [ax[1] * u[2] - ax[2] * u[1], ax[2] * u[0] - ax[0] * u[2], ax[0] * u[1] - ax[1] * u[0]]; const nb1 = Math.hypot(...b1); b1.forEach((x, k) => (b1[k] = x / nb1));
    const b2 = [ax[1] * b1[2] - ax[2] * b1[1], ax[2] * b1[0] - ax[0] * b1[2], ax[0] * b1[1] - ax[1] * b1[0]];
    const xy = new Float64Array(mem.length * 2); mem.forEach((i, k) => { const dx = P[i * 3] - e.c[0], dy = P[i * 3 + 1] - e.c[1], dz = P[i * 3 + 2] - e.c[2]; xy[k * 2] = dx * b1[0] + dy * b1[1] + dz * b1[2]; xy[k * 2 + 1] = dx * b2[0] + dy * b2[1] + dz * b2[2]; });
    const circ = circleFit(xy);
    const vertical = Math.abs(ax[2]) > 0.95;
    if (vertical && len >= (opts.min_column_height ?? 1500)) {
      const ws = [], ds = []; const hx = [Math.cos(0), Math.sin(0)]; let e2 = null; { const xyh = mem.map((i) => [P[i * 3] - e.c[0], P[i * 3 + 1] - e.c[1]]); let sxx = 0, sxy = 0, syy = 0; for (const [x, y] of xyh) { sxx += x * x; sxy += x * y; syy += y * y; } const ang = 0.5 * Math.atan2(2 * sxy, sxx - syy); e2 = [Math.cos(ang), Math.sin(ang)]; for (const [x, y] of xyh) { ws.push(x * e2[0] + y * e2[1]); ds.push(-x * e2[1] + y * e2[0]); } }
      const W = pct(ws, 0.98) - pct(ws, 0.02), D = pct(ds, 0.98) - pct(ds, 0.02); if (Math.max(W, D) > (opts.max_column ?? 1500) || Math.min(W, D) < (opts.min_column ?? 120)) continue;
      const round = circ && circ.r > 60 && circ.r < 900 && circ.rms < Math.max(6, 0.08 * circ.r) && Math.abs(W - D) < 0.25 * Math.max(W, D);
      const zs = mem.map((i) => P[i * 3 + 2]); const z0 = pct(zs, 0.01), z1 = pct(zs, 0.99); const L = levelAt(z0) || { z: z0 };
      if (round) { const cxw = e.c[0] + circ.cx * b1[0] + circ.cy * b2[0], cyw = e.c[1] + circ.cx * b1[1] + circ.cy * b2[1]; elements.push({ kind: "column", shape: "round", center: [r1(cxw), r1(cyw)], diameter: r1(circ.r * 2), base_z: r1(z0), height: r1(z1 - z0), level_z: r1(L.z), rms: +circ.rms.toFixed(1), points: mem.length, assumed: [] }); }
      else { const c0 = [e.c[0] + e2[0] * (pct(ws, 0.98) + pct(ws, 0.02)) / 2 - e2[1] * (pct(ds, 0.98) + pct(ds, 0.02)) / 2, e.c[1] + e2[1] * (pct(ws, 0.98) + pct(ws, 0.02)) / 2 + e2[0] * (pct(ds, 0.98) + pct(ds, 0.02)) / 2];
        elements.push({ kind: "column", shape: "rect", center: [r1(c0[0]), r1(c0[1])], width: r1(W), depth: r1(D), rotation_deg: +(Math.atan2(e2[1], e2[0]) * 180 / Math.PI).toFixed(1), base_z: r1(z0), height: r1(z1 - z0), level_z: r1(L.z), rms: null, points: mem.length, assumed: W < 150 || D < 150 ? ["section from partial faces"] : [] }); }
      continue;
    }
    if (l1 > 8 * l2 && len >= (opts.min_pipe_length ?? 600) && circ && circ.r >= 10 && circ.r <= 700 && circ.rms < Math.max(5, 0.15 * circ.r)) {
      const cen = [e.c[0] + circ.cx * b1[0] + circ.cy * b2[0], e.c[1] + circ.cx * b1[1] + circ.cy * b2[1], e.c[2] + circ.cx * b1[2] + circ.cy * b2[2]];
      const p0 = cen.map((x, k) => r1(x + ax[k] * lo)), p1 = cen.map((x, k) => r1(x + ax[k] * hi)); const L = levelAt(Math.min(p0[2], p1[2])) || { z: 0 };
      elements.push({ kind: "pipe", start: p0, end: p1, diameter: r1(circ.r * 2), level_z: r1(L.z), rms: +circ.rms.toFixed(1), points: mem.length, assumed: [] }); }
  }
  // walls: join corners (extend or trim both centrelines to their intersection) and run up to the ceiling or slab above
  const W = elements.filter((e) => e.kind === "wall");
  for (let i = 0; i < W.length; i++) for (let j = i + 1; j < W.length; j++) { const A = W[i], B = W[j];
    const da = [A.end[0] - A.start[0], A.end[1] - A.start[1]], db = [B.end[0] - B.start[0], B.end[1] - B.start[1]]; const den = da[0] * db[1] - da[1] * db[0]; const la = Math.hypot(...da), lb = Math.hypot(...db);
    if (Math.abs(den) < 0.5 * la * lb) continue; // not crossing at a reasonable angle
    const t = ((B.start[0] - A.start[0]) * db[1] - (B.start[1] - A.start[1]) * db[0]) / den, u = ((B.start[0] - A.start[0]) * da[1] - (B.start[1] - A.start[1]) * da[0]) / den;
    const X = [r1(A.start[0] + da[0] * t), r1(A.start[1] + da[1] * t)]; const reach = Math.max(A.thickness, B.thickness) * 1.5 + 100;
    const near = (w, s, len) => s < 0 ? -s * len : s > 1 ? (s - 1) * len : Math.min(s, 1 - s) * len;
    if (near(A, t, la) > reach || near(B, u, lb) > reach) continue;
    if (t < 0.5) A.start = X; else A.end = X; if (u < 0.5) B.start = X; else B.end = X; (A.joined ||= 0); A.joined++; (B.joined ||= 0); B.joined++; }
  const over = (box, w) => Math.min(w.start[0], w.end[0]) < box[2] && Math.max(w.start[0], w.end[0]) > box[0] && Math.min(w.start[1], w.end[1]) < box[3] && Math.max(w.start[1], w.end[1]) > box[1];
  for (const w of W) { const top = w.base_z + w.height; const cap = ceilings.filter((c) => c.z > top - 50 && c.z - top < 400 && over(c.box, w)).sort((a, b) => a.z - b.z)[0]; if (cap) { w.height = r1(cap.z - w.base_z); w.to = "ceiling"; } }
  const counts = elements.reduce((o, e) => (o[e.kind] = (o[e.kind] || 0) + 1, o), {});
  return { ok: true, voxel: v, thinned: n, planes: planes.length, levels: lv.map((l) => ({ z: r1(l.z), area_m2: +(l.area / 1e6).toFixed(1) })), counts, elements };
}

// USIBD Level of Accuracy bands (95% confidence), applied to the fit RMS as an indication only
export function loaBand(rms) { if (rms == null) return null; const e = 2 * rms; return e <= 1 ? "LOA50" : e <= 5 ? "LOA40" : e <= 15 ? "LOA30" : e <= 50 ? "LOA20" : "LOA10"; }

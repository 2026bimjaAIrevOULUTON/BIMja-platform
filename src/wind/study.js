// The wind tunnel study: builds the tunnel around the model, runs the air, and turns the pressures into loads.
//   setupTunnel(tris, opts) -> grid        what is in the tunnel and how fine it is
//   runTunnel(grid, hooks)  -> sim         average air speed and pressure coefficients (no wind speed in them yet)
//   windLoads(sim, wind)    -> loads       pressures, forces and storey loads for a design wind, beside the code's own values
// One run serves any wind speed: coefficients do not change with it, so a new speed or factor needs no new run.
import { Tunnel } from "./lbm.js";
import { voxelise, wallAxis, turn, bounds, BUILDING, SURROUNDINGS } from "./voxel.js";
import { profile, designWind, wallCp, TERRAIN } from "./is875.js";

export const QUALITY = { quick: 1.6e5, standard: 4.5e5, fine: 1.2e6 }; // cells
const RAD = Math.PI / 180; const bad = (m) => { throw Object.assign(new Error(m), { code: "bad_arg" }); };
const round = (v, n = 2) => (Number.isFinite(v) ? +v.toFixed(n) : null);
/** Unit vector (model axes) the wind blows towards, from its compass bearing (degrees it comes from, true north). */
export function windVector(from_deg, orient_deg = 0) { const to = (from_deg + 180) * RAD, o = orient_deg * RAD, e = Math.sin(to), n = Math.cos(to); return [e * Math.cos(o) + n * Math.sin(o), -e * Math.sin(o) + n * Math.cos(o)]; }
const POINTS = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"];
export const compass = (deg) => POINTS[Math.round((((deg % 360) + 360) % 360) / 22.5) % 16];
/** True bearing of a direction given in model axes. */
const bearing = (x, y, orient_deg) => { const o = orient_deg * RAD; return ((Math.atan2(x * Math.cos(o) - y * Math.sin(o), x * Math.sin(o) + y * Math.cos(o)) / RAD) + 360) % 360; };

/** target, around: triangles (flat xyz, metres, z up, model axes). ground: level of the ground in the same heights. */
export function setupTunnel({ target, around = null }, { from_deg = 270, orient_deg = 0, terrain = 2, quality = "standard", ground = null, level0 = 0, cells = QUALITY[quality] } = {}) {
  if (!target?.length) bad("there is no building in the model to put in the tunnel"); if (!(cells >= 2e4)) bad("quality: quick, standard or fine"); if (!TERRAIN[terrain]) bad("terrain: category 1, 2, 3 or 4"); if (!Number.isFinite(+from_deg)) bad("from_deg: compass bearing the wind comes from, 0 to 360");
  const all = bounds(target); const g0 = ground ?? (all[2] < level0 && all[5] > level0 && level0 - all[2] < 3 * (all[5] - level0) ? level0 : all[2]); // a model that spans level 0 stands on it: what is below is underground
  const axis = wallAxis(target), T = turn(target, -axis), b = bounds(T, g0); const Lx = b[3] - b[0], Ly = b[4] - b[1], H = b[5] - g0;
  if (!(H > 0.5 && Math.max(Lx, Ly) > 0.5)) bad("the model has nothing that stands above the ground");
  const [mx, my] = windVector(+from_deg, orient_deg), a = -axis * RAD, wx = mx * Math.cos(a) - my * Math.sin(a), wy = mx * Math.sin(a) + my * Math.cos(a);
  const across = Math.abs(wx) * Ly + Math.abs(wy) * Lx, D = Math.sqrt(H * across); // size of what the wind meets
  const pad = (w) => D * (w > 0 ? 2.2 + 0.5 * w : 2.2 - 2.3 * w); // w: wind component into the tunnel at that side; the wake needs the most room
  const P = [pad(wx), pad(-wx), pad(wy), pad(-wy)], top = 2.4 * D; const V = (Lx + P[0] + P[1]) * (Ly + P[2] + P[3]) * (H + top);
  const nh = Math.max(2, Math.round(H / Math.cbrt(V / cells))), dx = H / nh; const lead = [Math.ceil(P[0] / dx), Math.ceil(P[2] / dx)];
  const nx = Math.ceil((lead[0] + (Lx + P[1]) / dx) / 4) * 4, ny = Math.ceil(lead[1] + (Ly + P[3]) / dx), nz = nh + Math.ceil(top / dx);
  if (nx * ny * nz > 4e6) bad("the tunnel would be too large: pick one building instead of the whole site");
  const grid = { nx, ny, nz, dx, origin: [b[0] - lead[0] * dx, b[1] - lead[1] * dx, g0] };
  const solid = voxelise(T, grid, BUILDING); let n = 0; for (const s of solid) n += s === BUILDING; if (!n) bad("the building is too thin for this tunnel: choose a finer one");
  if (around?.length) voxelise(turn(around, -axis), grid, SURROUNDINGS, solid);
  let front = 0; { const u = Math.abs(wx) > Math.abs(wy); for (let k = 0; k < nz; k++) for (let j = 0; j < (u ? ny : nx); j++) for (let i = 0; i < (u ? nx : ny); i++) if (solid[u ? i + nx * (j + ny * k) : j + nx * (i + ny * k)] === BUILDING) { front++; break; } }
  const blockage = (front * dx * dx) / ((Math.abs(wx) > Math.abs(wy) ? ny : nx) * nz * dx * dx);
  return { ...grid, solid, axis, wind: [wx, wy], from_deg: ((+from_deg % 360) + 360) % 360, orient_deg, terrain: +terrain, H, Lx, Ly, D, nh, ground: g0, blockage, has_surroundings: !!around?.length, cells: nx * ny * nz };
}

/** Runs the air. onFrame({ vel, cp, progress, averaging }) is called about every frame_ms; return false to stop. Returns null when stopped. */
export function runTunnel(g, { onFrame = null, frame_ms = 400, warm = 10, average = 14 } = {}) {
  const prof = (k) => profile((k + 0.5) * g.dx, g.terrain, g.H); const U = 0.1 / Math.max(1, prof(g.nz - 1) / 1.25);
  const t = new Tunnel({ nx: g.nx, ny: g.ny, nz: g.nz, solid: g.solid, dir: g.wind, profile: prof, U });
  const T = g.D / g.dx / U, n0 = Math.max(Math.round(warm * T), Math.round((1.2 * Math.hypot(g.nx * g.wind[0], g.ny * g.wind[1])) / U)), n1 = Math.round(average * T), every = Math.max(1, Math.round(T / 40)); let first = null, last = Date.now();
  for (let s = 0; s < n0 + n1; s++) {
    t.advance(); if (s >= n0 && (s - n0) % every === 0) t.sample(); if (s === n0 + (n1 >> 1)) first = t.mean().cp;
    if (s % 20 === 0) { if (!t.sane()) throw new Error("the air flow did not settle in this tunnel; try another quality or direction"); if (onFrame && Date.now() - last > frame_ms) { const avg = t.samples > 3; if (onFrame({ ...(avg ? t.mean() : t.now()), progress: s / (n0 + n1), averaging: avg }) === false) return null; last = Date.now(); } } }
  const { vel, cp } = t.mean(); return { ...g, vel, cp, faces: facesOf(g, cp), settled: drift(g, first, cp), steps: n0 + n1 };
}
/** Building faces of the tunnel cells, with the pressure of the air on them: [i, j, k of the air cell, direction 0..5 = +x -x +y -y +z -z, cp]. */
const DIRS = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
export function facesOf({ nx, ny, nz, solid }, cp) { const out = []; for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) if (solid[i + nx * (j + ny * k)] === BUILDING) DIRS.forEach(([x, y, z], d) => { const a = i + x, b = j + y, c = k + z; if (a < 0 || b < 0 || c < 0 || a >= nx || b >= ny || c >= nz) return; const o = a + nx * (b + ny * c); if (!solid[o]) out.push(a, b, c, d, cp[o]); }); return out; }
/** How much the wall pressures still moved between the first half of the averaging and all of it (share of the wind pressure). */
function drift(g, a, b) { const A = facesOf(g, a), B = facesOf(g, b); let s = 0; for (let i = 4; i < A.length; i += 5) s += Math.abs(A[i] - B[i]); return A.length ? s / (A.length / 5) : 0; }

export function grade(sim) { // what the result may be used for
  const across = Math.min(sim.Lx, sim.Ly) / sim.dx, n = Math.min(sim.nh, across), notes = [];
  const g = n >= 9 && sim.settled < 0.06 ? "good" : n >= 5 && sim.settled < 0.12 ? "fair" : "coarse";
  if (n < 5) notes.push(`The building is only ${Math.floor(n)} cells across at its thinnest: too coarse for loads. Choose a finer tunnel or a single building; the loads below are the code's.`); else if (n < 9) notes.push(`${Math.floor(n)} cells across the building: fair. A finer tunnel resolves edges better.`);
  if (sim.settled >= 0.06) notes.push("The wake was still changing during the averaging, so expect some spread."); if (sim.blockage > 0.08) notes.push("The building fills much of the tunnel, so pressures come out somewhat high.");
  return { grade: g, cells_across: Math.floor(n), cell_m: round(sim.dx), notes };
}

/** Loads for a design wind (see designWind). levels: heights above ground (m) that split the storeys. */
export function windLoads(sim, input, { levels = null } = {}) {
  const w = designWind({ terrain: sim.terrain, ...input }), { dx, H, faces, nx, ny, solid } = sim, A = dx * dx; const q = grade(sim), trust = q.grade !== "coarse";
  // storeys
  let z = (levels || []).filter((v) => v > 0.3 && v < H - 0.3).sort((a, b) => a - b); z = z.filter((v, i) => !i || v - z[i - 1] > 0.5);
  const edges = [0]; for (const v of [...z, H]) { const a = edges.at(-1), n = v - a > 6 ? Math.min(60, Math.round((v - a) / 3.5)) : 1; for (let i = 1; i <= n; i++) edges.push(a + ((v - a) * i) / n); } // a tall gap between levels is split
  const bands = edges.slice(1).map((to, i) => ({ from: edges[i], to, fx: 0, fy: 0 })); const share = (k, f) => { const a = k * dx, b = a + dx; for (const s of bands) { const o = Math.min(b, s.to) - Math.max(a, s.from); if (o > 1e-9) f(s, o / dx); } };
  const side = [0, 1, 2, 3].map(() => ({ area: 0, sum: 0, all: [] })), roof = { area: 0, sum: 0, all: [] }, F = [0, 0, 0], M = [0, 0, 0]; const cx = (sim.bx ??= centre(sim));
  // silhouette the wind sees along each axis, per layer
  const sil = [new Float64Array(sim.nz), new Float64Array(sim.nz)]; for (let k = 0; k < sim.nz; k++) { for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) if (solid[i + nx * (j + ny * k)] === BUILDING) { sil[0][k]++; break; } for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) if (solid[i + nx * (j + ny * k)] === BUILDING) { sil[1][k]++; break; } }
  const ax = Math.abs(sim.wind[0]) >= Math.abs(sim.wind[1]) ? 0 : 1, sgn = Math.sign(sim.wind[ax]), front = [0, 1].map((a) => sil[a].reduce((s, v) => s + v, 0) * A);
  const P = w.pd(H, front[ax]), Pc = w.pd(H, 10); // Pa: frame (area averaged) and cladding
  for (let f = 0; f < faces.length; f += 5) { const [i, j, k, d, c] = faces.slice(f, f + 5), n = DIRS[d], p = -c * P * A; // pressure pushes against the outward normal
    F[0] += p * n[0]; F[1] += p * n[1]; F[2] += p * n[2]; const x = i + 0.5 - n[0] / 2 - cx[0], y = j + 0.5 - n[1] / 2 - cx[1], h = (k + 0.5 - n[2] / 2) * dx; M[0] += p * (n[2] * y * dx - n[1] * h); M[1] += p * (n[0] * h - n[2] * x * dx); M[2] += p * (n[1] * x - n[0] * y) * dx;
    if (d < 4) share(k, (s, o) => { s.fx += p * n[0] * o; s.fy += p * n[1] * o; }); const G = d < 4 ? side[d] : d === 4 ? roof : null; if (G) { G.area += A; G.sum += c; G.all.push(c); } }
  // the code's own values for the box the building fits in, wind square on to the nearer axis
  const plan = [sim.Lx, sim.Ly], cp = wallCp(plan[1 - ax], plan[ax], H); let codeV = 0, codeM = 0; for (const s of bands) s.code = 0;
  for (let k = 0; k < sim.nz; k++) if (sil[ax][k]) share(k, (s, o) => { const v = (cp.windward - cp.leeward) * w.pd(s.to, front[ax]) * sil[ax][k] * A * o; s.code += v; codeV += v; codeM += v * (k + 0.5) * dx; });
  const along = (x, y) => x * sim.wind[0] + y * sim.wind[1]; const simV = Math.hypot(F[0], F[1]); const kN = (v) => round(v / 1000, 1), kPa = (v) => round(v / 1000, 2);
  // walls: which way each faces, and what it carries with the worse inside pressure
  const back = (x, y) => { const a = sim.axis * RAD; return [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)]; }; const pct = (l, p) => l[Math.min(l.length - 1, Math.max(0, Math.round(p * (l.length - 1))))];
  const facade = (name, role, G, code) => { const s = G.all.sort((a, b) => a - b), lo = pct(s, 0.02), hi = pct(s, 0.98), in_ = trust ? Math.max(0, hi + w.cpi) * Pc : 0, out_ = trust ? Math.max(0, w.cpi - lo) * Pc : 0; const cin = code ? Math.max(0, code + w.cpi) * Pc : 0, cout = code ? Math.max(Math.max(0, w.cpi - code) * Pc, (w.cpi - cp.local) * w.pd(H, 10, 1)) : 0;
    return { facade: name, role, area_m2: Math.round(G.area), cp_mean: round(G.sum * A / (G.area || 1)), cp_code: code ?? null, cp_low: round(lo), cp_high: round(hi), push_kpa: kPa(Math.max(in_, cin)), suction_kpa: kPa(Math.max(out_, cout)), suction_middle_kpa: code == null ? null : kPa(Math.max(0, w.cpi - code) * Pc) }; };
  const walls = side.map((G, d) => { if (!G.area) return null; const n = DIRS[d], c = -(n[0] * sim.wind[0] + n[1] * sim.wind[1]), [x, y] = back(n[0], n[1]); const role = c > 0.5 ? "windward" : c < -0.5 ? "leeward" : "side"; return facade(`${compass(bearing(x, y, sim.orient_deg))} walls`, role, G, cp[role]); }).filter(Boolean);
  const order = { windward: 0, side: 1, leeward: 2 }; walls.sort((a, b) => order[a.role] - order[b.role]);
  const slender = H / Math.min(sim.Lx, sim.Ly) > 5; const storeys = bands.map((s, i) => { const f = trust ? Math.hypot(s.fx, s.fy) : 0; return { level: i, from_m: round(s.from), to_m: round(s.to), wind_ms: round(w.speed(s.to), 1), pressure_kpa: kPa(w.pz(s.to)), tunnel_kn: trust ? kN(along(s.fx, s.fy)) : null, code_kn: kN(s.code), design_kn: kN(Math.max(f, s.code)) }; });
  let run = 0, mom = 0; for (const s of [...storeys].reverse()) { mom += run * (s.to_m - s.from_m) + (s.design_kn * (s.to_m - s.from_m)) / 2; run += s.design_kn; s.shear_kn = round(run, 1); s.moment_knm = Math.round(mom); }
  const [ux, uy] = back(F[0], F[1]); // the tunnel's overturning below also counts the uneven pressure on the roof, which the storeys do not carry
  return {
    wind: { from_deg: sim.from_deg, from: compass(sim.from_deg), basic_ms: w.vb, terrain: w.terrain, k1: round(w.k1), k2_top: round(w.speed(H) / (w.vb * w.k1 * w.k3 * w.k4), 3), k3: w.k3, k4: w.k4, kd: w.kd, cpi: w.cpi, design_ms: round(w.speed(H), 1), design_kmh: Math.round(w.speed(H) * 3.6), pz_top_kpa: kPa(w.pz(H)), pd_frame_kpa: kPa(P), pd_cladding_kpa: kPa(Pc) },
    building: { height_m: round(H, 1), plan_m: [round(sim.Lx, 1), round(sim.Ly, 1)], turned_deg: round(sim.axis, 1), frontal_area_m2: Math.round(front[ax]) },
    base: { shear_kn: round(run, 1), moment_knm: Math.round(Math.max(mom, trust ? Math.hypot(M[0], M[1]) / 1000 : 0)), tunnel_shear_kn: trust ? kN(simV) : null, tunnel_along_kn: trust ? kN(along(F[0], F[1])) : null, tunnel_moment_knm: trust ? Math.round(Math.hypot(M[0], M[1]) / 1000) : null, tunnel_direction_deg: trust ? Math.round(bearing(ux, uy, sim.orient_deg)) : null, torsion_knm: trust ? Math.round(M[2] / 1000) : null, roof_uplift_kn: trust ? kN(F[2]) : null, code_shear_kn: kN(codeV), code_moment_knm: Math.round(codeM / 1000), drag_coefficient: trust ? round(along(F[0], F[1]) / (P * front[ax])) : null, code_coefficient: round(cp.windward - cp.leeward) },
    storeys, walls, roof: roof.area ? { ...facade("Roof and ledges", "roof", roof, null), note: "Tunnel only: check roofs against Tables 6 to 9 of the code" } : null, people: people(sim), quality: q,
    warnings: [...q.notes, ...(slender ? [`Height is more than 5 times the least width: clause 9 asks for a dynamic (gust factor) analysis, which this is not.`] : []), ...(cp.in_table ? [] : ["The building is outside the shapes of the code's wall table (h/w under 6, l/w under 4): the nearest row is used."]), ...(H > 300 ? ["Over 300 m: needs a specialist study."] : []), ...(Math.min(Math.abs(sim.wind[0]), Math.abs(sim.wind[1])) > 0.3 ? ["The wind is at an angle to the walls. The code values are for wind square on to the nearer wall."] : [])],
    method: "Lattice Boltzmann large-eddy simulation of steady wind over the terrain profile; average pressures scaled by the gust pressure of IS 875 (Part 3): 2015, beside that standard's wall coefficients (Table 5). Design values take the larger of the two. For early design only: it does not replace a boundary-layer wind tunnel test or the check of a structural engineer.",
  };
}
function centre({ nx, ny, nz, solid }) { let i0 = nx, i1 = 0, j0 = ny, j1 = 0; for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) if (solid[i + nx * (j + ny * k)] === BUILDING) { i0 = Math.min(i0, i); i1 = Math.max(i1, i + 1); j0 = Math.min(j0, j); j1 = Math.max(j1, j + 1); } return [(i0 + i1) / 2, (j0 + j1) / 2]; }

/** Wind where people walk: how much faster than the open wind at the same height, near the building. */
export function people(sim) {
  const { nx, ny, dx, vel, solid, D } = sim, k = Math.floor(1.75 / dx), z = (k + 0.5) * dx, open = profile(z, sim.terrain, sim.H); const c = (sim.bx ??= centre(sim)), R = [sim.Lx / 2 / dx + D / dx, sim.Ly / 2 / dx + D / dx]; let best = 0, at = null, n = 0, fast = 0, calm = 0;
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { if (Math.abs(i + 0.5 - c[0]) > R[0] || Math.abs(j + 0.5 - c[1]) > R[1]) continue; const o = i + nx * (j + ny * k); if (solid[o]) continue; const s = Math.hypot(vel[3 * o], vel[3 * o + 1], vel[3 * o + 2]) / open; n++; if (s > 1.2) fast++; if (s < 0.5) calm++; if (s > best) { best = s; at = toModel(sim, i, j, k); } }
  return { height_m: round(z, 1), strongest: round(best), at: at?.map((v) => round(v, 1)) ?? null, windy_share: round(fast / n), sheltered_share: round(calm / n), open_share_of_top: round(open, 3) };
}
/** Centre of a tunnel cell in model metres. */
export function toModel(sim, i, j, k) { const x = sim.origin[0] + (i + 0.5) * sim.dx, y = sim.origin[1] + (j + 0.5) * sim.dx, a = sim.axis * RAD; return [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a), sim.origin[2] + (k + 0.5) * sim.dx]; }

/** Several directions in one table: the worst base shear, and the worst push and suction. */
export function envelope(list) { const row = (l) => ({ from: l.wind.from, from_deg: l.wind.from_deg, shear_kn: l.base.shear_kn, moment_knm: l.base.moment_knm, push_kpa: Math.max(...l.walls.map((w) => w.push_kpa)), suction_kpa: Math.max(...l.walls.map((w) => w.suction_kpa)), strongest_at_people: l.people?.strongest ?? null }); const rows = list.map(row); return { directions: rows, worst: rows.reduce((a, b) => (b.shear_kn > a.shear_kn ? b : a)) }; }

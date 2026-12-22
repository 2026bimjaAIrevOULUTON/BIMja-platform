// Wind tunnel: the code's factors against published worked examples, the solver against known flows (an empty tunnel
// keeps its wind; a cube and a turned box carry the loads they should), what counts as solid, and the command.
import assert from "node:assert/strict"; import { createHash } from "node:crypto"; import { readFileSync } from "node:fs";
import { designWind, wallCp, k2, cityNear, areaFactor } from "../src/wind/is875.js"; import { Tunnel } from "../src/wind/lbm.js"; import { SOURCE_SHA256 } from "../src/wind/lbm.wasm.js";
import { voxelise, wallAxis, turn, BUILDING } from "../src/wind/voxel.js"; import { setupTunnel, runTunnel, windLoads, windVector } from "../src/wind/study.js"; import { splitScene, siteWind } from "../src/wind/run.js";
import { Bus } from "../src/core/bus.js"; import { installCore } from "../src/core/handlers.js";
const near = (a, b, tol, m) => assert.ok(Math.abs(a - b) <= tol, `${m}: ${a} against ${b} ± ${tol}`);

assert.equal(createHash("sha256").update(readFileSync("src/wind/lbm.c", "utf8").replace(/\r\n/g, "\n")).digest("hex"), SOURCE_SHA256, "lbm.wasm.js is built from lbm.c: run node scripts/build-wind-kernel.mjs");

// Bentley's STAAD.Pro verification problem for IS 875 (Part 3): 2015: Vb 33, k1 1.05, k3 1.15, terrain 2
const w = designWind({ vb: 33, terrain: 2, life: 100, k3: 1.15 }); for (const [z, v, pz] of [[10, 39.85, 952.7], [15, 41.84, 1050.3], [30, 44.63, 1195.1]]) { near(w.speed(z), v, 0.03, `design speed at ${z} m`); near(w.pz(z), pz, 2, `pressure at ${z} m`); }
assert.deepEqual(wallCp(21, 11.5, 30), { windward: 0.7, leeward: -0.4, side: -0.7, local: -1.2, in_table: true }); // the same problem, wind on the long side
assert.deepEqual(wallCp(14, 4, 2.4), { windward: 0.7, leeward: -0.3, side: -0.7, local: -1.1, in_table: true }); assert.equal(wallCp(4, 14, 2.4).leeward, -0.1); // SkyCiv's worked example
assert.equal(areaFactor(25), 0.9); assert.equal(k2(5, 4), 0.8); near(designWind({ vb: 50 }).pd(10, 500) / designWind({ vb: 50 }).pz(10), 0.9 * 0.8, 1e-9, "Kd Ka"); assert.throws(() => designWind({ vb: 5 }), /basic wind speed/);
assert.equal(cityNear({ lat: 28.6, lon: 77.1 }).name, "Delhi"); assert.equal(cityNear({ lat: 51.5, lon: -0.1 }), null);
{ const [x, y] = windVector(270); near(x, 1, 1e-9, "a west wind blows east"); near(y, 0, 1e-9, "a west wind blows east"); }

const box = (x0, y0, z0, x1, y1, z1) => { const v = [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]]; return [[0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4], [1, 2, 6], [1, 6, 5], [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7]].flatMap((t) => t.flatMap((i) => v[i])); }; const F = (a) => Float32Array.from(a);
{ // solids
  const grid = { nx: 20, ny: 20, nz: 12, dx: 1, origin: [-5, -5, 0] }, count = (t) => voxelise(F(t), grid, BUILDING).reduce((s, v) => s + v, 0); assert.equal(count(box(0, 0, 0, 10, 8, 6)), 480, "a box fills its own cells");
  const walls = [...box(0, 0, 0, 10, 0.2, 6), ...box(0, 7.8, 0, 10, 8, 6), ...box(0, 0, 0, 0.2, 8, 6)], roof = box(0, 0, 5.8, 10, 8, 6), end = box(9.8, 0, 0, 10, 8, 6);
  assert.equal(count([...walls, ...end, ...roof]), 480, "closed rooms are solid"); const open = count([...walls, ...roof]); assert.ok(open > 150 && open < 260, `a shed open at one end is not: ${open}`);
  near(wallAxis(turn(F(box(0, 0, 0, 10, 8, 6)), 20)), 20, 0.01, "the grid follows the walls"); const s = splitScene([{ id: "a", cls: "IfcWall", tris: F(box(0, 0, 0, 5, 5, 9)) }, { id: "p", tris: F(box(-90, -90, -0.2, 90, 90, 0)) }, { id: "n", layer: "A-INFILL", tris: F(box(20, 0, 0, 25, 5, 9)) }]); assert.equal(s.target.length, 108, "paving is not the building"); assert.equal(s.around.length, 108, "infill stands around it");
}
{ // an empty tunnel keeps the wind it is given, also at an angle
  const nx = 32, ny = 24, nz = 16, p = (k) => 0.6 + 0.4 * (k / 15), a = Math.SQRT1_2, t = new Tunnel({ nx, ny, nz, solid: new Uint8Array(nx * ny * nz), dir: [a, a], profile: p }); t.advance(500); const { vel, cp } = t.now(); assert.ok(t.sane());
  for (const k of [1, 8, 14]) { const c = 16 + nx * (12 + ny * k); near(Math.hypot(vel[3 * c], vel[3 * c + 1]), p(k), 0.02, `speed at layer ${k}`); near(cp[c], 0, 0.03, `pressure at layer ${k}`); }
}
const run = (tris, o) => runTunnel(setupTunnel({ target: F(tris) }, { cells: 6e4, ...o }));
const cube = run(box(0, 0, 0, 20, 20, 20), { from_deg: 270 }), L = windLoads(cube, { vb: 47 }), wall = (l, r) => l.walls.filter((x) => x.role === r);
// 7 cells across is coarse: the highest single cell reads about 1.1 where 1.0 is the physical limit (0.86 to 0.89 with 10 to 14 cells)
near(L.base.drag_coefficient, 0.95, 0.2, "force on a cube, beside 0.95 in the code"); assert.ok(wall(L, "windward")[0].cp_mean > 0.4 && wall(L, "windward")[0].cp_high > 0.7 && wall(L, "windward")[0].cp_high < 1.15, "stagnation on the windward wall"); for (const r of ["side", "leeward"]) for (const x of wall(L, r)) assert.ok(x.cp_mean < -0.15 && x.cp_mean > -0.9, `${r} wall is in suction: ${x.cp_mean}`); assert.ok(L.roof.cp_mean < -0.3);
near(wall(L, "side")[0].cp_mean, wall(L, "side")[1].cp_mean, 0.06, "both side walls alike"); assert.equal(wall(L, "windward")[0].facade, "W walls"); assert.equal(L.base.tunnel_direction_deg, 90); near(L.storeys.reduce((s, x) => s + x.design_kn, 0), L.base.shear_kn, 0.5, "storey loads add up"); near(L.storeys.reduce((s, x) => s + x.tunnel_kn, 0), L.base.tunnel_along_kn, 0.5, "tunnel storey loads add up");
near(windLoads(cube, { vb: 94 / 1.2 }).base.tunnel_shear_kn / L.base.tunnel_shear_kn, (94 / 1.2 / 47) ** 2, 0.01, "loads go with the square of the speed"); assert.ok(L.people.strongest > 1.1 && L.people.strongest < 2.2); assert.equal(L.storeys.at(-1).shear_kn, L.storeys.at(-1).design_kn);
for (const l of [cube, run(box(0, 0, 0, 30, 12, 15), { from_deg: 310 })].map((s) => windLoads(s, { vb: 47 }).base)) { assert.ok(l.shear_kn >= Math.max(l.tunnel_shear_kn, l.code_shear_kn) - 0.3, "design shear is never below the tunnel or the code"); assert.ok(l.moment_knm >= Math.max(l.tunnel_moment_knm, l.code_moment_knm * 0.97), `design overturning is never below the tunnel or the code: ${JSON.stringify(l)}`); }
{ // the same building and wind, both turned 30 degrees: the same loads, turned
  const r = windLoads(run([...turn(F(box(0, 0, 0, 20, 20, 20)), 30)], { from_deg: 240 }), { vb: 47 }); near(r.base.tunnel_shear_kn, L.base.tunnel_shear_kn, 0.04 * L.base.tunnel_shear_kn, "turned building"); near(r.base.tunnel_direction_deg, 60, 3, "turned force"); }
{ const flat = windLoads(run(box(0, 0, 0, 300, 40, 8), { from_deg: 0 }), { vb: 47 }); assert.equal(flat.quality.grade, "coarse"); assert.equal(flat.base.tunnel_shear_kn, null, "a tunnel too coarse gives no loads of its own"); assert.ok(flat.base.shear_kn > 0 && /too coarse/.test(flat.warnings[0])); }

const bus = installCore(new Bus()), study = async (args) => { const r = bus.execute({ name: "wind_study", args, actor: "agent:test" }); assert.ok(r.ok); return r.data; };
await assert.rejects(study({ quality: "code" }), /no building/); assert.ok(bus.execute({ name: "mass", args: { outline: [[0, 0], [30000, 0], [30000, 20000], [0, 20000]], height: 24000 }, actor: "human" }).ok); const rev = bus.rev;
const c = await study({ quality: "code", from_deg: 0, vb: 50 }); assert.equal(c.base.tunnel_shear_kn, null); assert.equal(c.building.height_m, 24); assert.equal(c.wind.from, "N"); near(c.base.shear_kn, 0.95 * 0.72 * 30 * (0.6 * 50 ** 2 * (10 + 14 * 1.12)) / 1000, 45, "hand check: (0.7 + 0.25) Kd Ka pz A"); assert.ok(c.people === null && c.roof === null); assert.deepEqual(c.walls.map((x) => x.role), ["windward", "side", "side", "leeward"]); for (const x of c.walls) assert.ok(x.area_m2 > 0 && x.cp_mean === null && x.suction_kpa > 0); near(c.walls[0].push_kpa, 0.9 * 0.6 * (50 * 1.12 ** 0.5) ** 2 * 0.9 / 1000, 0.1, "cladding push: (0.7 + 0.2) Kd pz");
const all = await study({ quality: "code", directions: 4 }); assert.equal(all.envelope.directions.length, 4); assert.ok(all.envelope.directions.every((d) => d.push_kpa > 0 && d.suction_kpa > 0), "code-only directions carry cladding pressures"); assert.ok(all.assumed.some((x) => /47 m\/s is assumed/.test(x))); assert.equal(bus.rev, rev, "nothing in the project changes");
{ // north is that of the site, also when only the shared coordinates are turned: walls 30 degrees off grid
  assert.equal(siteWind({ extra: { geo: { anchor: { rotation_deg: 30 } } } }).orient_deg, 30); assert.equal(siteWind({ extra: { geo: { location: { lat: 10, lon: 20, orient_deg: 0, convergence_deg: 0.5 }, anchor: { rotation_deg: 30 } } } }).orient_deg, 29.5); assert.equal(siteWind({ extra: {} }).orient_deg, 0); }
for (const [a, m] of [[{ quality: "best" }, /quality/], [{ directions: 3 }, /directions/], [{ from_deg: 500 }, /from_deg/], [{ vb: 1 }, /basic wind/], [{ ids: ["nope"] }, /no element/]]) await assert.rejects(study(a), m);
console.log(`ok wind: IS 875 worked examples, cube force coefficient ${L.base.drag_coefficient} (code 0.95), turned building, empty tunnel, solids, command`);

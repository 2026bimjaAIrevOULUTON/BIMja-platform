// Linked DWGs (xref style): the drawing is shown at its own coordinates with its layers, colours, blocks and levels; the
// project keeps the reference and never the linework; reload, unload, layers, placement, detach, undo and replay.
// tests/fixtures/linked-*.dwg are BIMja's own invented drawings (v2: one wall 25 m longer and a new layer).
import assert from "node:assert/strict"; import { existsSync, readFileSync } from "node:fs";
import { Bus } from "../src/core/bus.js"; import { installCore } from "../src/core/handlers.js";
import { frameOf } from "../src/site/dwg-read.js"; import { loadDWG, readDWGdb } from "../src/site/dwg.js"; import { loadLinks } from "../src/site/commands.js";
import { buildScene, mtextLines, aci } from "../src/site/dwg-scene.js"; import { glyph } from "../src/site/stroke-font.js"; import { localToMap } from "../src/geo/geo.js";
const near = (a, b, tol = 1e-6, m = "") => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) <= tol, `${m} ${a} is not ${b}`));

// --- what Zoom frames: all of a very small drawing, and a large one without its strays
assert.deepEqual(frameOf([{ segs: [0, 0, 0, 100, 100, 0] }], [0, 0, 100, 100]).view, [0, 0, 100, 100]); assert.deepEqual(frameOf([{ segs: [0, 0, 0, 100, 0, 0, 100, 0, 0, 100, 100, 0] }], [0, 0, 100, 100]).view, [0, 0, 100, 100]);
{ const spot = Array.from({ length: 40 }, () => [5, 5, 0, 5, 5, 0]).flat(); assert.deepEqual(frameOf([{ segs: [...spot, 5, 5, 0, 9, 8, 0] }], [5, 5, 9, 8]).view, [5, 5, 9, 8]); }
{ const grid = Array.from({ length: 100 }, (_, i) => [5000 + i, 5000, 0, 5000 + i, 5100, 0]).flat(), v = frameOf([{ segs: [...grid, 0, 0, 0, 1, 1, 0] }], [0, 0, 5099, 5100]).view; assert.ok(v[0] > 4800 && v[1] > 4800, `${v}`); }

// --- the drawing as drawn, from a hand-made database
{ const Z = { x: 0, y: 0, z: 0 }, up = { x: 0, y: 0, z: 1 }, line = (x0, y0, x1, y1, o = {}) => ({ type: "LINE", layer: "0", colorIndex: 256, startPoint: { x: x0, y: y0, z: 0 }, endPoint: { x: x1, y: y1, z: 0 }, ...o });
  const layer = (name, colorIndex, o = {}) => ({ name, colorIndex, color: 0xffffff, off: false, frozen: false, ...o });
  const ins = (name, x, y, o = {}) => ({ type: "INSERT", name, layer: "WALL", colorIndex: 256, insertionPoint: { x, y, z: 0 }, xScale: 1, yScale: 1, zScale: 1, rotation: 0, rowCount: 1, columnCount: 1, extrusionDirection: up, attribs: [], ...o });
  const scene = (entities, blocks = [], opt) => buildScene({ tables: { LAYER: { entries: [layer("0", 7), layer("WALL", 1), layer("OFF", 3, { off: true }), layer("FROZEN", 3, { frozen: true })] }, BLOCK_RECORD: { entries: [{ name: "*Model_Space", handle: "1F", entities }, { name: "*Model_Space", handle: "2F", entities: [] }, ...blocks] } }, entities: [] }, opt);
  const L = (s, n) => s.layers.find((l) => l.name === n);
  let s = scene([line(482100, 2047280, 482200, 2047280.123, { layer: "WALL" }), line(0, 0, 1, 1, { layer: "OFF" }), line(0, 0, 1, 1, { layer: "WALL", color: 0x123456, colorIndex: 0 })]);
  assert.deepEqual([...L(s, "WALL").segs.slice(0, 6)], [482100, 2047280, 0, 482200, 2047280.123, 0], "coordinates are kept exactly"); assert.deepEqual([...L(s, "WALL").cols], [0xff0000, 0x123456], "by layer, true colour"); assert.equal(L(s, "OFF").on, false);
  // a block turned a quarter, doubled, with a base point: layer 0 and colour "by block" take the insert's
  const B = { name: "MARK", handle: "B1", basePoint: { x: 1, y: 0, z: 0 }, entities: [line(1, 0, 3, 0, { colorIndex: 0 })] };
  s = scene([ins("MARK", 10, 20, { rotation: Math.PI / 2, xScale: 2, yScale: 2, zScale: 2, colorIndex: 5 })], [B]); near([...L(s, "WALL").segs], [10, 20, 0, 10, 24, 0]); assert.equal(L(s, "WALL").cols[0], 0x0000ff); near(s.marks[0].at, [10, 20, 0]);
  s = scene([ins("MARK", 10, 20, { extrusionDirection: { x: 0, y: 0, z: -1 } })], [B]); near([...L(s, "WALL").segs], [-10, 20, 0, -12, 20, 0], 1e-9, "a mirrored (flipped) block");
  s = scene([ins("MARK", 0, 0, { columnCount: 3, columnSpacing: 5 })], [B]); assert.equal(s.segments, 3, "a block array");
  s = scene([ins("MARK", 0, 0, { layer: "FROZEN" })], [{ ...B, entities: [line(0, 0, 1, 0, { layer: "WALL" })] }]); assert.ok(!L(s, "WALL") && !L(s, "FROZEN").on, "everything in a block on a frozen layer is frozen with it");
  s = scene([ins("LOOP", 0, 0)], [{ name: "LOOP", handle: "L", basePoint: Z, entities: [line(0, 0, 1, 0), ins("LOOP", 1, 0)] }]); assert.ok(s.not_shown["blocks nested too deeply"], "a block inside itself ends");
  // a drawing that keeps the whole building inside one block: every line is drawn through nested, turned, scaled and mirrored blocks, and the extents are the building's
  { const room = { name: "ROOM", handle: "R", basePoint: Z, entities: [line(0, 0, 4, 0), line(4, 0, 4, 3), line(4, 3, 0, 3), line(0, 3, 0, 0)] };
    const wing = { name: "WING", handle: "W", basePoint: Z, entities: [ins("ROOM", 0, 0), ins("ROOM", 10, 0, { rotation: Math.PI / 2 }), ins("ROOM", 20, 0, { xScale: -1 })] };
    const tower = { name: "TOWER", handle: "T", basePoint: { x: 100, y: 100, z: 0 }, entities: [ins("WING", 100, 100, { xScale: 1000, yScale: 1000, zScale: 1000 }), line(100, 100, 100, 50100)] };
    s = scene([ins("TOWER", 482100, 2047280, { rotation: Math.PI, xScale: 0.001, yScale: 0.001, zScale: 0.001 })], [room, wing, tower]);
    assert.equal(s.entities, 1); assert.equal(s.segments, 13, "one block in model space, every line inside it"); assert.deepEqual(s.not_shown, {});
    // before the last turn: rooms at x 0..4, 7..10 (turned) and 16..20 (mirrored), y up to 4, and a line up to y 50; half a turn then points them the other way
    near(s.box, [482100 - 20, 2047280 - 50, 482100, 2047280], 1e-6, "extents"); const seen = [...L(s, "WALL").segs].filter((_, i) => i % 3 === 0).map((x) => Math.round(482100 - x)); assert.deepEqual([...new Set(seen)].sort((x, y) => x - y), [0, 4, 7, 10, 16, 20]); }
  // a wide road curve stays within 2 mm of the arc, also when the drawing is in millimetres
  for (const unit of [1, 0.001]) { const r = 500 / unit; s = scene([{ type: "ARC", layer: "WALL", colorIndex: 256, center: Z, radius: r, startAngle: 0, endAngle: 1, extrusionDirection: up }], [], { unit }); const g = L(s, "WALL").segs; for (let i = 0; i < g.length; i += 6) assert.ok((r - Math.hypot((g[i] + g[i + 3]) / 2, (g[i + 1] + g[i + 4]) / 2)) * unit <= 0.002001, "arc too coarse"); }
  s = scene([{ type: "LWPOLYLINE", layer: "WALL", colorIndex: 256, flag: 0, elevation: 7, extrusionDirection: Z, vertices: [{ x: 0, y: 0, bulge: 1 }, { x: 10, y: 0, bulge: 0 }] }]); { const g = L(s, "WALL").segs, low = Math.min(...g.filter((_, i) => i % 3 === 1)); near([low, g[2]], [-5, 7], 0.002, "an anticlockwise half circle below its chord, at its level"); }
  // levels, text, other drawings inside, and what is not drawn
  s = scene([line(0, 0, 9, 0, { layer: "WALL", startPoint: { x: 0, y: 0, z: 212.5 } }), { type: "TEXT", layer: "WALL", colorIndex: 256, text: "CP-02 %%c300", startPoint: { x: 5, y: 5 }, endPoint: Z, textHeight: 2, rotation: 0, xScale: 1, halign: 0, valign: 0, extrusionDirection: up }, ins("existing", 0, 0), { type: "HATCH", layer: "WALL" }], [{ name: "existing", handle: "X", entities: [] }], { xrefs: { EXISTING: "..\\survey\\existing.dwg" }, total: 6 });
  assert.equal(s.zmin, 212.5); assert.deepEqual(s.labels[0], { text: "CP-02 Ø300", layer: "WALL", at: [5, 5, 0] }); assert.deepEqual(s.nested, [{ name: "existing", path: "..\\survey\\existing.dwg" }]); assert.deepEqual(s.not_shown, { "hatch fills (their outlines are drawn)": 1, "kinds the reader does not know": 2 });
  // blocks and points that stand inside other blocks are found where they are drawn, with the block they stand in; dimension arrowheads are not
  { const cp = { name: "CP", handle: "C", basePoint: Z, entities: [line(-1, 0, 1, 0), { type: "POINT", layer: "WALL", position: { x: 0, y: 0, z: 0 } }] }, grid = { name: "GRID", handle: "G", basePoint: Z, entities: [ins("CP", 10, 0, { attribs: [{ text: "CP-17", flags: 1 }] }), ins("CP", 0, 20)] }, all = { name: "ALL", handle: "A", basePoint: Z, entities: [ins("GRID", 100, 100, { rotation: Math.PI / 2 }), { type: "DIMENSION", layer: "WALL", name: "*D1" }] };
    s = scene([ins("ALL", 1000, 2000, { xScale: 2, yScale: 2, zScale: 2 })], [cp, grid, all, { name: "*D1", handle: "D", entities: [ins("CP", 5, 5)] }]); const m = s.marks.filter((k) => k.block === "CP");
    assert.equal(m.length, 2); near(m[0].at, [1000 + 2 * 100, 2000 + 2 * 110, 0], 1e-9, "turned a quarter inside a doubled block"); assert.deepEqual([m[0].in, m[0].values, m[1].in], ["GRID", ["CP-17"], "GRID"]); near(m[1].at, [1000 + 2 * 80, 2000 + 2 * 100, 0], 1e-9);
    assert.deepEqual(s.marks.map((k) => k.block || "point"), ["ALL", "GRID", "CP", "point", "CP", "point"]); near(s.marks[3].at, m[0].at, 1e-9, "a point inside a block"); }
  // hatches: the outline is drawn (polyline with a bulge, lines, arcs both ways, an ellipse), in the hatch's own plane; the fill is counted
  { const H = (boundaryPaths, o = {}) => ({ type: "HATCH", layer: "WALL", colorIndex: 256, extrusionDirection: up, boundaryPaths, ...o }), ext = (t) => { const g = [...L(t, "WALL").segs]; return [0, 1].map((k) => [Math.min(...g.filter((_, i) => i % 3 === k)), Math.max(...g.filter((_, i) => i % 3 === k))]).flat(); };
    s = scene([H([{ boundaryPathTypeFlag: 2, isClosed: true, vertices: [{ x: 0, y: 0, bulge: 0 }, { x: 10, y: 0, bulge: 1 }, { x: 10, y: 10, bulge: 0 }, { x: 0, y: 10, bulge: 0 }] }])]); near(ext(s), [0, 15, 0, 10], 0.002, "a closed outline with a half circle on its right side"); assert.deepEqual(s.box.map(Math.round), [0, 0, 15, 10]);
    s = scene([H([{ boundaryPathTypeFlag: 1, edges: [{ type: 1, start: { x: 0, y: 0 }, end: { x: 10, y: 0 } }, { type: 2, center: { x: 10, y: 5 }, radius: 5, startAngle: -Math.PI / 2, endAngle: Math.PI / 2, isCCW: true }, { type: 1, start: { x: 10, y: 10 }, end: { x: 0, y: 10 } }, { type: 2, center: { x: 0, y: 5 }, radius: 5, startAngle: Math.PI / 2, endAngle: (3 * Math.PI) / 2, isCCW: false }] }])]);
    near(ext(s), [-5, 15, 0, 10], 0.002, "an anticlockwise arc on the right; a clockwise one is stored with mirrored angles (as in DXF) and closes the left"); assert.deepEqual(s.not_shown, { "hatch fills (their outlines are drawn)": 1 });
    s = scene([H([{ boundaryPathTypeFlag: 1, edges: [{ type: 3, center: { x: 0, y: 0 }, end: { x: 8, y: 0 }, lengthOfMinorAxis: 0.5, startAngle: 0, endAngle: Math.PI, isCCW: true }] }], { extrusionDirection: { x: 0, y: 0, z: -1 } })]); near(ext(s), [-8, 8, 0, 4], 0.002, "half an ellipse, in a mirrored plane"); }
  // extents as AutoCAD gives them: frozen layers are left out, layers that are only off are not
  s = scene([line(0, 0, 10, 10, { layer: "WALL" }), line(0, 0, 500, 0, { layer: "FROZEN" }), line(0, 0, 0, 30, { layer: "OFF" })]); assert.deepEqual(s.box, [0, 0, 500, 30]); assert.deepEqual(s.thawed, [0, 0, 10, 30]); assert.equal(L(s, "FROZEN").frozen, true);
  assert.deepEqual(mtextLines("{\\fArial|b1;NOTE} 12\\PE \\H2x;482140.000 \\\\ \\S1^2; \\U+00B1"), ["NOTE 12", "E 482140.000 \\ 1/2 ±"]);
  assert.deepEqual([1, 5, 7, 10, 30, 90, 170, 11, 14].map((i) => aci(i).toString(16).padStart(6, "0")), ["ff0000", "0000ff", "ffffff", "ff0000", "ff7f00".replace("7f", "80"), "00ff00", "0000ff", "ff8080", "800000"]);
  const box = JSON.stringify(glyph("\u0905")); for (let c = 33; c < 127; c++) { const g = glyph(String.fromCharCode(c)); assert.ok(g.length && JSON.stringify(g) !== box && g.flat().every(([x, y]) => x >= 0 && x <= 0.67 && y >= -0.34 && y <= 1.17), `letter ${String.fromCharCode(c)}`); }
}

// --- the commands, on real DWG files
await loadDWG(); await loadLinks(); const file = (n) => readFileSync(new URL(`./fixtures/linked-${n}.dwg`, import.meta.url)).toString("base64");
const bus = installCore(new Bus()), run = (name, args, o = {}) => bus.execute({ name, args, actor: "human", ...o }), ok = (r) => { assert.ok(r.ok, JSON.stringify(r.refusals)); return r.data; };
const v1 = ok(run("dwg_link", { name: "site.dwg", base64: file("v1"), modified: "2026-12-22T09:00:00.000Z" })), id = v1.id;
assert.equal(v1.coords, "map"); assert.equal(v1.units, "metres"); assert.equal(v1.state, "loaded"); assert.ok(v1.warnings.some((w) => /not located/.test(w)) && v1.warnings.some((w) => /not drawn: hatch fills/.test(w)));
const wall = () => { const s = bus.dwgScenes.get(bus.extra.dwgLinks.list[0].file.hash).layers.find((l) => l.name === "A-WALL").segs; return [...s.slice(0, 6)]; };
assert.deepEqual(wall(), [482100, 2047280, 0, 482200, 2047280, 0], "exactly the drawn coordinates");
// the project has the reference, not the linework: not in the state, the log or the saved file
const saved = JSON.stringify(bus.saveProject()); assert.ok(saved.length < 12000 && !saved.includes("segs") && !saved.includes(file("v1").slice(0, 200)), `saved project: ${saved.length} bytes`);
// text and control points can be found with their coordinates, and follow the georeference when it is set
let hit = ok(run("dwg_links", { find: "CP-01" })).found.find((h) => h.kind === "block"); near(hit.map_m, [482130, 2047310, 0]);
ok(run("geolocate", { lat: 18.5204, lon: 73.8567 })); const geo = bus.extra.geo.anchor; geo.easting = 482100; geo.northing = 2047280; geo.rotation_deg = 12;
hit = ok(run("dwg_links", { find: "CP-01" })).found.find((h) => h.kind === "block"); near(localToMap(hit.model_m, geo).slice(0, 2), hit.map_m, 0.002, "model position against map position");
assert.ok(!ok(run("dwg_links", { id })).links[0].warnings.some((w) => /not located/.test(w)));
// a drawing in a local grid, placed by hand: the coordinate as drawn stays readable next to the placed one
{ const b2 = installCore(new Bus()), go = (name, args) => { const r = b2.execute({ name, args, actor: "human" }); assert.ok(r.ok, JSON.stringify(r.refusals)); return r.data; }, d = go("dwg_link", { name: "grid.dwg", base64: file("v1"), coords: "local", scale: 0.5 });
  go("dwg_link_set", { id: d.id, offset: [1000, 2000], rotation: 90 }); const h = go("dwg_links", { find: "CP-01" }).found.find((k) => k.kind === "block");
  near(h.drawing, [482130, 2047310, 0]); near(h.placed_m, [1000 - 2047310 / 2, 2000 + 482130 / 2, 0], 0.001); near(h.model_m, h.placed_m, 0.001); assert.ok(!("drawing_m" in h) && !("saved_extents_m" in d), "a file without saved extents says nothing about them"); }
// --- heights: the whole scene on one level, whatever the drawing carries, and the level in use is said
{ const { placer } = await loadLinks(), ln = (x, z0, z1 = z0) => ({ type: "LINE", layer: "0", colorIndex: 256, startPoint: { x, y: 0, z: z0 }, endPoint: { x: x + 1, y: 1, z: z1 } }), many = (n, z) => Array.from({ length: n }, (_, i) => ln(i, typeof z === "function" ? z(i) : z));
  const open = (entities, { height = 0, args = {} } = {}) => { const b = installCore(new Bus()), sc = buildScene({ tables: { LAYER: { entries: [] }, BLOCK_RECORD: { entries: [{ name: "*Model_Space", handle: "1F", entities }] } }, entities: [] }); (b.dwgScenes = new Map()).set("h", sc);
    const go = (name, a) => { const r = b.execute({ name, args: a, actor: "human" }); assert.ok(r.ok, JSON.stringify(r.refusals)); return r.data; }; if (height) { go("geolocate", { lat: 18.52, lon: 73.85 }); b.extra.geo.anchor.height = height; }
    const d = go("dwg_link", { name: "t.dwg", coords: "local", file: { hash: "h", segments: sc.segments, entities: sc.entities, units: 6, box: sc.box, thawed: sc.thawed, view: sc.box, middle: [0, 0], nested: [], not_shown: {} }, ...args });
    return { d, go, z: (zz) => placer(b, b.extra.dwgLinks.list[0])([5, 5, zz])[2], info: () => go("dwg_links", { id: d.id }).links[0] }; };
  // 1. a survey at real levels, project not at a known height: it rests on the ground with its own low levels at zero
  let t = open(many(100, (i) => 214 + i * 0.05)); assert.equal(t.d.levels.mode, "drawn"); assert.match(t.d.levels.base_from, /rests on the ground/); near([t.d.levels.base_m, t.z(216)], [214.25, 1.75], 0.01); assert.equal(t.z(0), 0, "no level drawn: on the ground");
  //    the project's location has a height near those levels: that height is the zero, so survey, ground and buildings share one level
  t = open(many(100, (i) => 214 + i * 0.05), { height: 215 }); assert.match(t.d.levels.base_from, /project's location/); near([t.d.levels.base_m, t.z(216)], [215, 1], 1e-9);
  //    a project height from another datum (far from the drawn levels) is not used
  t = open(many(100, 214), { height: 12 }); near([t.d.levels.base_m, t.z(214)], [214, 0], 1e-9);
  // 2. a flat drawing at zero
  t = open(many(100, 0), { height: 215 }); assert.equal(t.d.levels.mode, "flat"); assert.equal(t.z(0), 0); assert.ok(!t.d.warnings.some((w) => /flat/.test(w)));
  // 3. a flat drawing with a few stray heights: all on the ground, and it says so with the levels it left out
  t = open([...many(95, 0), ...many(4, 1250), ln(0, 0, 98000)]); assert.equal(t.d.levels.mode, "flat"); assert.equal(t.z(1250), 0); assert.ok(t.d.warnings.some((w) => /drawn flat on the ground, because only 5 % .*1250\.00 to 98000\.00 m/.test(w)), t.d.warnings.join());
  //    real levels with a few far strays: the strays lie on the ground, the rest keeps its levels
  t = open([...many(99, 214), ln(0, 214, 900)]); assert.equal(t.z(900), 0); assert.equal(t.z(214.5), 0.5); assert.ok(t.d.warnings.some((w) => /far from the rest/.test(w)));
  // what real drawings held: numbers of 1e-15 left by a turned block are no level; a few points at -33 m among levels near 220 m do not set the zero; a plan with levels of hundreds of kilometres lies flat
  t = open(many(100, 1e-15), { height: 215 }); assert.equal(t.d.levels.mode, "flat"); assert.equal(t.d.levels.share_with_level, 0); assert.equal(t.z(1e-15), 0); t.go("dwg_link_set", { id: t.d.id, levels: "drawn" }); assert.equal(t.z(1e-15), 0, "also when the drawn levels are asked for");
  t = open([...many(800, (i) => 219 + (i % 50) * 0.04), ln(0, -33), ln(1, -33)]); near([t.d.levels.base_m], [219.08], 0.05); assert.ok(Math.abs(t.z(220) - 0.92) < 0.05 && t.z(-33) === 0, "the survey stays near the ground; its two far points lie on it"); assert.ok(t.d.warnings.some((w) => /far from the rest/.test(w)));
  t = open([...many(90, 0), ...many(5, -248000), ...many(5, 496000)]); assert.equal(t.d.levels.mode, "flat"); assert.equal(t.z(496000), 0); assert.ok(t.d.warnings.some((w) => /span 744\.0 km/.test(w)), t.d.warnings.join());
  // more than half of the ends carry a "level", but most of them span hundreds of metres: not a site, so it lies flat, says why, and the person can still ask for the drawn levels
  t = open([...many(40, 0), ...many(20, -227), ...many(20, 0.6), ...many(18, 197), ln(0, -248836), ln(0, 496410)]); assert.equal(t.d.levels.mode, "flat"); assert.match(t.d.levels.why, /most of its levels span 424 m, more than a site does/); assert.equal(t.z(197), 0); assert.equal(t.z(496410), 0);
  assert.ok(t.d.warnings.some((w) => /drawn flat on the ground, because most of its levels span/.test(w)) && t.d.warnings.some((w) => /cannot be real levels/.test(w))); assert.equal(t.go("dwg_link_set", { id: t.d.id, levels: "drawn" }).levels.mode, "drawn");
  // a drawing with more lines than one drawing may show is cut, and says first of all that it is incomplete
  { const sc = buildScene({ tables: { LAYER: { entries: [] }, BLOCK_RECORD: { entries: [{ name: "*Model_Space", handle: "1F", entities: many(30, 0) }] } }, entities: [] }, { most: 20 }); assert.equal(sc.segments, 20); assert.deepEqual(Object.keys(sc.skip ?? sc.not_shown ?? {}).filter((k) => /beyond/.test(k)), ["linework beyond 0.00002 million lines"]);
    const b = installCore(new Bus()); (b.dwgScenes = new Map()).set("h", sc); const r = b.execute({ name: "dwg_link", actor: "human", args: { name: "cut.dwg", coords: "local", file: { hash: "h", segments: 20, entities: 20, units: 6, box: sc.box, thawed: sc.thawed, view: sc.box, middle: [0, 0], nested: [], not_shown: { "linework beyond 6 million lines": 1 } } } }); assert.ok(r.ok, JSON.stringify(r.refusals));
    assert.equal(r.data.complete, false); assert.match(r.data.warnings[0], /^INCOMPLETE: .*\(6 million lines\)/); assert.equal(t.d.complete, true); }
  // The limit counts what is shown, and every line is counted, kept or not: a cut drawing says how large it is. Lines on layers that are hidden are kept in a drawing that has few of them, so that a layer comes on at once;
  // a large drawing lets them go and reads them from the file when a layer is switched on (the link's own `layers` go to the reader).
  { const on = (n, layer) => many(n, 0).map((e) => ({ ...e, layer })), db = (entities) => ({ tables: { LAYER: { entries: [{ name: "OFF", off: true }, { name: "FROZEN", frozen: true }, { name: "ON" }] }, BLOCK_RECORD: { entries: [{ name: "*Model_Space", handle: "1F", entities }] } }, entities: [] }), rows = (sc) => sc.layers.map((l) => [l.name, l.lines, l.cols.length, l.held !== false]);
    let sc = buildScene(db([...on(4, "OFF"), ...on(3, "FROZEN"), ...on(18, "ON")]), { most: 21 }); assert.deepEqual([sc.segments, sc.lines, sc.lines_on, sc.not_shown], [25, 25, 18, {}], "7 hidden lines and 18 shown ones fit a limit of 21 shown: all kept");
    const big = db([...on(30, "OFF"), ...on(10, "ON"), ...on(2, "FROZEN")]); sc = buildScene(big, { most: 21 }); assert.deepEqual(rows(sc), [["FROZEN", 2, 0, false], ["OFF", 30, 0, false], ["ON", 10, 10, true]], "more hidden lines than are kept: counted, none held"); assert.deepEqual([sc.segments, sc.lines, sc.not_shown], [10, 42, {}]); assert.ok(sc.box, "the extents still count them");
    const b = installCore(new Bus()); (b.dwgScenes = new Map()).set("h", sc); const go = (name, args) => { const r = b.execute({ name, args, actor: "human" }); assert.ok(r.ok, JSON.stringify(r.refusals)); return r.data; };
    let d = go("dwg_link", { name: "off.dwg", coords: "local", file: { hash: "h", segments: sc.segments, lines: sc.lines, lines_on: sc.lines_on, entities: 42, units: 6, box: sc.box, thawed: sc.thawed, view: sc.box, middle: [0, 0], nested: [], not_shown: sc.not_shown } });
    assert.deepEqual([d.complete, d.lines], [true, 42], "what is shown is whole, and the row gives the file's count"); assert.ok(!d.warnings.some((w) => /INCOMPLETE|not read/.test(w)), d.warnings.join());
    d = go("dwg_link_set", { id: d.id, layers: { OFF: true } }); assert.ok(d.warnings.some((w) => /^layer OFF is switched on but not read yet/.test(w)), d.warnings.join()); assert.deepEqual(go("dwg_links").links[0].layers.map((y) => [y.name, y.on, !!y.not_read, y.lines]), [["FROZEN", false, true, 2], ["OFF", true, true, 30], ["ON", true, false, 10]]);
    // read again with what the link shows: that layer is held now, and it counts towards the limit of what is shown
    sc = buildScene(big, { most: 50, layers: { OFF: true } }); assert.deepEqual(rows(sc), [["FROZEN", 2, 2, true], ["OFF", 30, 30, true], ["ON", 10, 10, true]]); b.dwgScenes.set("h", sc); assert.ok(!go("dwg_links").links[0].warnings.some((w) => /not read/.test(w)));
    sc = buildScene(big, { most: 21, layers: { ON: false } }); assert.deepEqual(rows(sc), [["FROZEN", 2, 0, false], ["OFF", 30, 0, false], ["ON", 10, 0, false]], "a layer the link hides is not kept either");
    // a drawing over the limit: the first lines are kept, all are counted
    sc = buildScene(db([...on(30, "ON"), ...on(3, "OFF")]), { most: 21 }); assert.deepEqual(rows(sc), [["OFF", 3, 3, true], ["ON", 30, 21, true]]); assert.deepEqual([sc.lines, sc.lines_on, sc.layers[1].cut, Object.keys(sc.not_shown)], [33, 30, true, ["linework beyond 0.000021 million lines"]]);
    const c = installCore(new Bus()); (c.dwgScenes = new Map()).set("k", sc); const r = c.execute({ name: "dwg_link", actor: "human", args: { name: "cut.dwg", coords: "local", file: { hash: "k", segments: sc.segments, lines: sc.lines, lines_on: sc.lines_on, entities: 33, units: 6, box: sc.box, thawed: sc.thawed, view: sc.box, middle: [0, 0], nested: [], not_shown: { "linework beyond 7 million lines": 1 } } } });
    assert.deepEqual([r.data.complete, r.data.lines, r.data.lines_on_visible_layers], [false, 33, 30]); assert.match(r.data.warnings[0], /^INCOMPLETE: .*\(7 million lines; its visible layers hold 30\)/); }
  // a drawing referred to inside another that is linked as its own entry is not asked for again (whatever the folder or the case of the name); a link that lost its record reads as not loaded, and the others still work
  { const b = installCore(new Bus()), sc = buildScene({ tables: { LAYER: { entries: [] }, BLOCK_RECORD: { entries: [{ name: "*Model_Space", handle: "1F", entities: many(5, 0) }] } }, entities: [] }); (b.dwgScenes = new Map()).set("h", sc);
    const file = (nested = []) => ({ hash: "h", segments: 5, entities: 5, units: 6, box: sc.box, thawed: sc.thawed, view: sc.box, middle: [0, 0], nested, not_shown: {} }), go = (name, args = {}) => { const r = b.execute({ name, args, actor: "human" }); assert.ok(r.ok, JSON.stringify(r.refusals)); return r.data; };
    const host = go("dwg_link", { name: "host.dwg", coords: "local", file: file([{ name: "grid", path: "..\\refs\\Grid.DWG" }, { name: "topo", path: "C:\\x\\topo.dwg" }]) }); assert.ok(host.warnings.some((w) => /2 DWGs referred to inside this one are not opened: link Grid\.DWG, topo\.dwg separately/.test(w)));
    const grid = go("dwg_link", { name: "grid.dwg", coords: "local", file: file() }); let L = go("dwg_links").links; assert.deepEqual(L[0].nested.map((n) => [n.name, n.linked]), [["grid", true], ["topo", false]]); assert.ok(L[0].warnings.some((w) => /1 DWG referred to inside this one is not opened: link topo\.dwg separately/.test(w)));
    go("dwg_link", { name: "TOPO.dwg", coords: "local", file: file() }); assert.ok(!go("dwg_links").links[0].warnings.some((w) => /referred/.test(w)), "both are linked now");
    assert.equal(go("dwg_links").links[0].find, undefined); assert.deepEqual(Object.keys(go("dwg_links")), ["links"], "a plain list does not search");
    go("dwg_link_set", { id: grid.id, loaded: false }); assert.ok(go("dwg_links").links[0].warnings.some((w) => /1 DWG referred to inside this one is not opened: link Grid\.DWG separately/.test(w)), "an unloaded one is not there to see"); go("dwg_link_set", { id: grid.id, loaded: true });
    delete b.extra.dwgLinks.list.find((l) => l.id === grid.id).file; L = go("dwg_links").links; assert.deepEqual(L.map((l) => l.state), ["loaded", "not found", "loaded"]); assert.match(L[1].warnings[0], /lost the record of its drawing/); assert.equal(L[1].lines, 0);
    assert.equal(go("dwg_link_set", { id: grid.id, visible: false }).visible, false); go("dwg_link", { id: grid.id, name: "grid.dwg", file: file() }); assert.equal(go("dwg_links").links[1].state, "loaded", "sent again: it is back"); delete b.extra.dwgLinks.list[1].file; go("dwg_unlink", { id: grid.id }); assert.equal(go("dwg_links").links.length, 2);
    b.extra.dwgLinks.list[0].layers = null; L = go("dwg_links").links; assert.equal(L.length, 2); assert.match(L[0].warnings[0], /this link is damaged/); assert.equal(L[1].state, "loaded", "a link damaged in another way is named, and the rest is listed"); }
  // a point inside a block that is stretched along one axis (a belt drawn one unit long, inserted 1200 times as long) stays a small marker at its place: it is not stretched into a line of hundreds of metres
  { const pt = (x, y) => ({ type: "POINT", layer: "0", colorIndex: 256, position: { x, y, z: 0 } }), belt = { name: "BELT", handle: "2A", entities: [ln(0, 0), pt(0.5, 595), pt(0.5, -595)].map((e, i) => (i ? e : { ...e, endPoint: { x: 1, y: 0, z: 0 } })) };
    const put = (x, y, sx, sy, rotation = 0, extrusionDirection = { x: 0, y: 0, z: 1 }) => ({ type: "INSERT", layer: "BELTS", colorIndex: 256, name: "BELT", insertionPoint: { x, y, z: 0 }, xScale: sx, yScale: sy, zScale: 1, rotation, columnCount: 1, rowCount: 1, columnSpacing: 0, rowSpacing: 0, extrusionDirection });
    const sc = buildScene({ tables: { LAYER: { entries: [{ name: "BELTS" }] }, BLOCK_RECORD: { entries: [{ name: "*Model_Space", handle: "1F", entities: [put(0, 0, 1200, 1), put(9000, 0, -2000, 1, Math.PI / 6), put(0, 9000, 500, 1, 0, { x: 0, y: -0.5, z: Math.sqrt(0.75) })] }, belt] } }, entities: [] }, { unit: 0.001 });
    const g = sc.layers.find((l) => l.name === "BELTS").segs, len = []; for (let i = 0; i < g.length; i += 6) len.push(Math.round(Math.hypot(g[i + 3] - g[i], g[i + 4] - g[i + 1], g[i + 5] - g[i + 2])));
    assert.deepEqual(len, [1200, 300, 300, 300, 300, 2000, 300, 300, 300, 300, 500, 300, 300, 300, 300], "each belt at its length, each point a cross of 0.3 m"); near([g[6], g[7], g[9], g[10]], [600 - 150, 595, 600 + 150, 595], 1e-9); // at 0.5 of the belt's length, 595 to its side
    assert.deepEqual(sc.marks.filter((k) => k.point).map((k) => k.at.map(Math.round)).slice(0, 2), [[600, 595, 0], [600, -595, 0]]); assert.ok(sc.box[2] - sc.box[0] < 12000 && sc.box[3] - sc.box[1] < 11000, `the extents stay with the belts: ${sc.box}`); }
  // Clipped blocks (XCLIP): only what lies inside the boundary of a placed block is drawn. The boundary hangs on the insert: extension dictionary > ACAD_FILTER > SPATIAL.
  { const up = { x: 0, y: 0, z: 1 }, line = (x0, y0, x1, y1, layer = "WALLS") => ({ type: "LINE", layer, colorIndex: 256, startPoint: { x: x0, y: y0, z: 0 }, endPoint: { x: x1, y: y1, z: 0 } }), I12 = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];
    let h = 0x100; const objects = { DICTIONARY: [], SPATIAL_FILTER: [] };
    /** A placed block; `clip` (points, and what the filter says besides) gives it a boundary. */
    const put = (name, x, y, o = {}, clip = null, more = {}) => { const e = { type: "INSERT", layer: "WALLS", colorIndex: 256, name, handle: (h++).toString(16).toUpperCase(), ownerDictionaryHardId: "0", insertionPoint: { x, y, z: 0 }, xScale: 1, yScale: 1, zScale: 1, rotation: 0, columnCount: 1, rowCount: 1, columnSpacing: 0, rowSpacing: 0, extrusionDirection: up, ...o };
      if (clip) { const [x1, f1, f2] = [h++, h++, h++].map((n) => n.toString(16).toUpperCase()); e.ownerDictionaryHardId = more.hidden ? "0" : x1; objects.DICTIONARY.push({ handle: x1, ownerHandle: e.handle, entries: { ACAD_FILTER: f1 } }, { handle: f1, ownerHandle: x1, entries: { SPATIAL: f2 } });
        objects.SPATIAL_FILTER.push({ handle: f2, ownerHandle: f1, vertices: clip.map(([x, y]) => ({ x, y })), numberOfPointsOnClipBoundary: clip.length, origin: { x: 0, y: 0, z: 0 }, extrusionDirection: up, clipBoundaryVisible: true, frontClippingPlaneFlag: false, backClippingPlaneFlag: false, matrix: I12, invertBlockMatrix: I12, ...more.filter }); }
      return e; };
    // a plan of 22 lines, each 100 long, on a grid of 10, with a small block placed at (80, 80); its base point is not its origin
    const plan = { name: "PLAN", handle: "2A", basePoint: { x: 5, y: 5, z: 0 }, entities: [...Array.from({ length: 11 }, (_, i) => [line(i * 10, 0, i * 10, 100), line(0, i * 10, 100, i * 10)]).flat(), put("DOT", 80, 80)] }, dot = { name: "DOT", handle: "2B", entities: [line(0, 0, 1, 0)] };
    const rect = [[25, 25], [65, 45]], inside = 160, whole = 2201, far = 1e4; // inside the rectangle: four lines of 20 and two of 40
    const outer = { name: "OUTER", handle: "2C", entities: [put("PLAN", 10, 0, { rotation: Math.PI / 2 }, rect)] };
    const cases = [
      ["a rectangle (two corners)", put("PLAN", 0, 0, {}, rect), inside],
      ["a polygon, on a block that is turned and stretched", put("PLAN", far, 0, { rotation: Math.PI / 6, xScale: 2, yScale: 0.5 }, [[15, 15], [85, 15], [85, 45], [45, 45], [45, 85], [15, 85]]), 825],
      ["an inverted clip (the hole joined to the outside by a seam, as AutoCAD saves it)", put("PLAN", 2 * far, 0, {}, [[25, 25], [65, 25], [65, 45], [25, 45], [25, 25], [-10, -10], [-10, 110], [110, 110], [110, -10], [-10, -10], [25, 25]]), whole - inside],
      ["a clip that is switched off", put("PLAN", 3 * far, 0, {}, rect, { filter: { clipBoundaryVisible: false } }), whole],
      ["a clipped block inside another block", put("OUTER", 4 * far, 0, { rotation: 0.35, xScale: 3, yScale: 3 }), 3 * inside],
      ["a clipped block inside a clipped block", put("OUTER", 5 * far, 0, { xScale: 3, yScale: 3 }, [[-22, 0], [0, 100]]), 3 * 88],
      // AutoCAD writes the boundary in the coordinates of the day it was drawn, with the block's place of that day: the clip follows the block when it is moved and turned later
      ["a block moved and turned after it was clipped", put("PLAN", 6 * far, 0, { rotation: Math.PI / 2 }, [[525, 25], [565, 45]], { filter: { invertBlockMatrix: [1, 0, 0, -500, 0, 1, 0, 0, 0, 0, 1, 0] } }), inside],
      ["a boundary drawn in a turned coordinate system", put("PLAN", 7 * far, 0, { rotation: Math.PI / 2 }, [[25, -565], [45, -525]], { filter: { invertBlockMatrix: [1, 0, 0, -500, 0, 1, 0, 0, 0, 0, 1, 0], matrix: [0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 1, 0] } }), inside],
      ["a boundary found from its own side (no dictionary on the insert)", put("PLAN", 8 * far, 0, {}, rect, { hidden: true }), inside],
      ["a boundary that cannot be read", put("PLAN", 9 * far, 0, {}, [[25, 25]]), whole],
      ["a row of clipped blocks", put("PLAN", 10 * far, 0, { columnCount: 2, columnSpacing: 200 }, rect), 2 * inside],
      // lines along the boundary of a polygon are shown, as they are along a rectangle: here the grid lines x = 20, x = 40, y = 20, y = 40 lie on it
      ["a polygon whose edges run along lines of the block", put("PLAN", 11 * far, 0, {}, [[20, 20], [40, 20], [40, 40], [20, 40], [20, 30]]), 6 * 20],
    ];
    const sc = buildScene({ tables: { LAYER: { entries: [{ name: "WALLS" }] }, BLOCK_RECORD: { entries: [{ name: "*Model_Space", handle: "1F", entities: cases.map((c) => c[1]) }, plan, dot, outer] } }, objects, entities: [] });
    const s = sc.layers[0].segs, sum = cases.map(() => 0), box = cases.map(() => [Infinity, Infinity, -Infinity, -Infinity]);
    for (let i = 0; i < s.length; i += 6) { const k = Math.round(s[i] / far); sum[k] += Math.hypot(s[i + 3] - s[i], s[i + 4] - s[i + 1]); for (const j of [0, 3]) { const b = box[k], x = s[i + j] - k * far, y = s[i + j + 1]; b[0] = Math.min(b[0], x); b[1] = Math.min(b[1], y); b[2] = Math.max(b[2], x); b[3] = Math.max(b[3], y); } }
    cases.forEach(([what, , want], k) => assert.ok(Math.abs(sum[k] - want) < 1e-6, `${what}: ${sum[k]} of linework, not ${want}`));
    near(box[0], [20, 20, 60, 40], 1e-9, "the rectangle, less the block's base point"); near(box[6], [-40, 20, -20, 60], 1e-9, "the same rectangle on the turned block"); near(box[7], box[6], 1e-9); near(box[10], [20, 20, 260, 40], 1e-9, "both blocks of the row");
    assert.equal(sc.clipped, 12, "clips in force: one for each time a clipped block is placed"); assert.equal(sc.not_shown["clip boundaries that could not be read (those blocks are shown whole)"], 1);
    // a block that the clip leaves out is not found either; the clipped block itself still is
    const dots = sc.marks.filter((k) => k.block === "DOT").map((k) => Math.round(k.at[0] / far)); assert.deepEqual(dots, [2, 3, 9], "the small block shows where the clip lets it through"); assert.equal(sc.marks.filter((k) => k.block === "PLAN").length, 11, "all but the one whose insertion point an outer clip leaves out");
    // without the clip data the same drawing is whole, as before
    assert.equal(buildScene({ tables: { LAYER: { entries: [{ name: "WALLS" }] }, BLOCK_RECORD: { entries: [{ name: "*Model_Space", handle: "1F", entities: [cases[0][1]] }, plan, dot] } }, entities: [] }).segments, 23);
    // A block placed on a frozen layer is gone whole, whatever layers its parts are on. On a layer that is only off, just its parts on layer 0 go with it: AutoCAD keeps the two apart.
    const parts = (state) => { const t = buildScene({ tables: { LAYER: { entries: [{ name: "HOLD", ...state }, { name: "WALLS" }] }, BLOCK_RECORD: { entries: [{ name: "*Model_Space", handle: "1F", entities: [put("P", 0, 0, { layer: "HOLD" })] }, { name: "P", handle: "3A", entities: [line(0, 0, 1, 0), line(0, 1, 1, 1, "0"), put("DOT", 0, 2)] }, dot] } }, entities: [] }); return t.layers.map((l) => [l.name, l.on, l.cols.length]); };
    assert.deepEqual(parts({ frozen: true }), [["HOLD", false, 3]], "frozen: all of it hidden"); assert.deepEqual(parts({ off: true }), [["HOLD", false, 1], ["WALLS", true, 2]], "off: only the part on layer 0 hidden"); assert.deepEqual(parts({}), [["HOLD", true, 1], ["WALLS", true, 2]]); }
  // a large drawing: the levels are sampled evenly, so what was drawn first does not decide where the drawing stands
  t = open([...many(400, -33), ...many(79600, 220)]); near([t.d.levels.base_m, t.z(220)], [220, 0], 1e-9, "0.5 % of the lines at -33 m, drawn first"); assert.equal(t.z(-33), 0);
  // Auto never draws levels it cannot trust. A plan whose usual levels look fine (-0.7 to 1.4 m) but with levels a kilometre apart: flat, not standing 100 m above and below the ground
  t = open([...many(4000, (i) => -0.73 + (i % 100) * 0.021), ...many(150, (i) => -95 + i * 1.3), ln(0, -640), ln(0, 880)]); assert.equal(t.d.levels.mode, "flat"); assert.match(t.d.levels.why, /reach from -640\.0 to 880\.0 m, which cannot be real levels/); assert.equal(t.z(60), 0); assert.ok(t.d.warnings.some((w) => /drawn flat on the ground, because its levels reach/.test(w)));
  //   the same without the two far ones: 3.6 % of the levels are still scattered over 190 m
  t = open([...many(4000, (i) => -0.73 + (i % 100) * 0.021), ...many(150, (i) => -95 + i * 1.3)]); assert.equal(t.d.levels.mode, "flat"); assert.match(t.d.levels.why, /scattered over \d+ m around the usual -0\.7 to 1\.[34] m/);
  //   some levels near zero and some near the project's 220 m: drawn, a part would sink by 220 m. Flat, with a note; a survey on a slope (levels all the way between) is not a mix
  for (const share of [0.1, 0.5, 0.9]) { t = open([...many(Math.round(1000 * share), (i) => 0.2 + (i % 20) * 0.1), ...many(Math.round(1000 * (1 - share)), (i) => 219 + (i % 30) * 0.1)], { height: 220 }); assert.equal(t.d.levels.mode, "flat", `mix ${share}`); assert.match(t.d.levels.why, /a mix of two kinds, some near \d\.\d m and some near 2\d\d\.\d m/); assert.equal(t.z(220), 0); assert.ok(t.d.warnings.some((w) => /drawn flat on the ground, because its levels are a mix/.test(w))); }
  t = open(many(1000, (i) => 180 + i * 0.08), { height: 220 }); assert.equal(t.d.levels.mode, "drawn", "a slope of 80 m is one site"); near([t.z(221)], [1], 1e-9);
  t.go("dwg_link_set", { id: t.d.id, levels: "flat" }); t = open([...many(500, 0.5), ...many(500, 220)], { height: 220, args: { levels: "drawn" } }); assert.equal(t.d.levels.mode, "drawn", "the person can still ask for the drawn levels");
  // the person decides: flat, real, and the level that stands at zero; the answer always says which is in use
  t = open(many(100, 214)); let r = t.go("dwg_link_set", { id: t.d.id, levels: "flat" }); assert.deepEqual([r.levels.mode, r.levels.chosen], ["flat", "set on the link"]); assert.equal(t.z(214), 0);
  r = t.go("dwg_link_set", { id: t.d.id, levels: "drawn", base: 210 }); assert.deepEqual([r.levels.mode, r.levels.base_m, r.levels.base_from], ["drawn", 210, "set on the link"]); assert.equal(t.z(214), 4);
  r = t.go("dwg_link_set", { id: t.d.id, levels: "auto", base: null }); assert.deepEqual([r.levels.chosen, r.levels.base_m], ["by BIMja", 214]); assert.deepEqual(t.info().levels.usual_m, [214, 214, 214]);
  t = open(many(100, 214000), { args: { scale: 0.001 } }); near([t.d.levels.base_m, t.z(214500)], [214, 0.5], 1e-9, "levels in millimetres"); }
assert.equal(typeof bus.prepare.dwg_link, "function"); await bus.prepare.dwg_link({ base64: "x" }); await bus.prepare.site_plan_import({ format: "dwg" });
// reload: same link, new version; layer choices and placement stay; undo goes back
ok(run("dwg_link_set", { id, layers: { "C-ROAD": false }, offset: [0.5, 0] })); const v2 = ok(run("dwg_link", { id, name: "site.dwg", base64: file("v2") }));
assert.ok(v2.reloaded && v2.id === id && bus.extra.dwgLinks.list.length === 1); assert.equal(wall()[3], 482225); const layers = ok(run("dwg_links", {})).links[0].layers; assert.equal(layers.find((l) => l.name === "C-ROAD").on, false); assert.ok(layers.some((l) => l.name === "NEW-LAYER")); assert.deepEqual(v2.offset, [0.5, 0]);
bus.undo(); assert.equal(wall()[3], 482200); bus.redo(); assert.equal(wall()[3], 482225);
// a file that is damaged or half saved never replaces the version on screen
// the layers to show can come with the drawing itself, so that one reading is enough
{ const b2 = installCore(new Bus()), d = b2.execute({ name: "dwg_link", actor: "human", args: { name: "site.dwg", base64: file("v1"), layers: { "A-WALL": false } } }); assert.ok(d.ok, JSON.stringify(d.refusals)); assert.equal(b2.execute({ name: "dwg_links", args: {}, actor: "human" }).data.links[0].layers.find((y) => y.name === "A-WALL").on, false); assert.ok(!b2.execute({ name: "dwg_link", actor: "human", args: { name: "x.dwg", base64: file("v1"), layers: [1] } }).ok); }
const bad = run("dwg_link", { id, name: "site.dwg", base64: Buffer.from("AC1015 not a drawing").toString("base64") }); assert.ok(!bad.ok); assert.equal(wall()[3], 482225); assert.ok(!run("dwg_link", { name: "x.dwg", base64: Buffer.from("hello world").toString("base64") }).ok);
assert.equal(run("dwg_link_set", { id: "nope", loaded: false }).refusals[0].code, "no_such_element"); assert.ok(!run("dwg_link_set", { id, layers: { typo: false } }).ok); assert.ok(!run("dwg_link_set", { id, scale: 0 }).ok);
assert.equal(ok(run("dwg_link_set", { id, loaded: false })).state, "unloaded"); assert.equal(ok(run("dwg_links", { find: "CP-01" })).total, 0); ok(run("dwg_link_set", { id, loaded: true }));
// an agent proposes; the person applies the same drawing
const p = run("dwg_link", { name: "agent.dwg", base64: file("v1") }, { actor: "agent:test" }); assert.ok(p.proposal && bus.extra.dwgLinks.list.length === 1); assert.ok(bus.applyProposal(p.proposal).ok); assert.equal(bus.extra.dwgLinks.list[1].name, "agent.dwg");
// opened on another computer the link is there and says that its file is not; the log replays to the same state
const other = installCore(new Bus()); other.adopt(JSON.parse(JSON.stringify(bus.saveProject()))); assert.equal(other.execute({ name: "dwg_links", args: {} }).data.links[0].state, "not found");
assert.deepEqual(Bus.replay(JSON.parse(JSON.stringify(bus.log)), () => installCore(new Bus())).extra.dwgLinks, bus.extra.dwgLinks);
ok(run("dwg_unlink", { id })); assert.equal(bus.extra.dwgLinks.list.length, 1);

// --- drawings saved by AutoCAD (LibreDWG's public test files, fetched by CI)
const DIR = process.env.BIMJA_DWG_DIR; if (DIR && existsSync(DIR)) for (const f of ["example_r14.dwg", "example_2000.dwg", "example_2018.dwg"]) { const r = readDWGdb(new Uint8Array(readFileSync(`${DIR}/${f}`))), s = buildScene(r.db, { xrefs: r.xrefs, total: r.total }); { const b3 = installCore(new Bus()), d = b3.execute({ name: "dwg_link", args: { name: f, base64: readFileSync(`${DIR}/${f}`).toString("base64") }, actor: "human" }).data, c = d.saved_extents_m, k = d.metres_per_unit; near(c, [-2680430.068 * k, -1672547.18 * k, 860276.022 * k, 1053820.515 * k], 0.01, `${f}: the extents AutoCAD saved`); } assert.ok(s.segments > 50000 && s.labels.some((l) => l.text === "teksto simpla") && s.labels.some((l) => l.text === "1504,68"), `${f}: blocks, text and dimensions`); assert.ok(s.not_shown["hatch fills (their outlines are drawn)"] && !s.not_shown.HATCH && !Object.keys(s.not_shown).some((k) => /could not be read/.test(k)), f); }
console.log(`ok dwg links: linked, reloaded, unloaded, placed, detached; ${DIR && existsSync(DIR) ? "AutoCAD drawings read" : "AutoCAD drawings skipped (set BIMJA_DWG_DIR)"}`);

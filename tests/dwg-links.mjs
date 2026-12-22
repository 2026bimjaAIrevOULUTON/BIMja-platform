// Linked DWGs (xref style): the drawing is shown at its own coordinates with its layers, colours, blocks and levels; the
// project keeps the reference and never the linework; reload, unload, layers, placement, detach, undo and replay.
// tests/fixtures/linked-*.dwg are BIMja's own invented drawings (v2: one wall 25 m longer and a new layer).
import assert from "node:assert/strict"; import { existsSync, readFileSync } from "node:fs";
import { Bus } from "../src/core/bus.js"; import { installCore } from "../src/core/handlers.js";
import { frameOf } from "../src/site/dwg-links.js"; import { loadDWG, readDWGdb } from "../src/site/dwg.js"; import { loadLinks } from "../src/site/commands.js";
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
  assert.equal(s.zmin, 212.5); assert.deepEqual(s.labels[0], { text: "CP-02 Ø300", layer: "WALL", at: [5, 5, 0] }); assert.deepEqual(s.nested, [{ name: "existing", path: "..\\survey\\existing.dwg" }]); assert.deepEqual(s.not_shown, { HATCH: 1, "kinds the reader does not know": 2 });
  assert.deepEqual(mtextLines("{\\fArial|b1;NOTE} 12\\PE \\H2x;482140.000 \\\\ \\S1^2; \\U+00B1"), ["NOTE 12", "E 482140.000 \\ 1/2 ±"]);
  assert.deepEqual([1, 5, 7, 10, 30, 90, 170, 11, 14].map((i) => aci(i).toString(16).padStart(6, "0")), ["ff0000", "0000ff", "ffffff", "ff0000", "ff7f00".replace("7f", "80"), "00ff00", "0000ff", "ff8080", "800000"]);
  const box = JSON.stringify(glyph("\u0905")); for (let c = 33; c < 127; c++) { const g = glyph(String.fromCharCode(c)); assert.ok(g.length && JSON.stringify(g) !== box && g.flat().every(([x, y]) => x >= 0 && x <= 0.67 && y >= -0.34 && y <= 1.17), `letter ${String.fromCharCode(c)}`); }
}

// --- the commands, on real DWG files
await loadDWG(); await loadLinks(); const file = (n) => readFileSync(new URL(`./fixtures/linked-${n}.dwg`, import.meta.url)).toString("base64");
const bus = installCore(new Bus()), run = (name, args, o = {}) => bus.execute({ name, args, actor: "human", ...o }), ok = (r) => { assert.ok(r.ok, JSON.stringify(r.refusals)); return r.data; };
const v1 = ok(run("dwg_link", { name: "site.dwg", base64: file("v1"), modified: "2026-12-22T09:00:00.000Z" })), id = v1.id;
assert.equal(v1.coords, "map"); assert.equal(v1.units, "metres"); assert.equal(v1.state, "loaded"); assert.ok(v1.warnings.some((w) => /not located/.test(w)) && v1.warnings.some((w) => /not drawn: .*HATCH/.test(w)));
const wall = () => { const s = bus.dwgScenes.get(bus.extra.dwgLinks.list[0].file.hash).layers.find((l) => l.name === "A-WALL").segs; return [...s.slice(0, 6)]; };
assert.deepEqual(wall(), [482100, 2047280, 0, 482200, 2047280, 0], "exactly the drawn coordinates");
// the project has the reference, not the linework: not in the state, the log or the saved file
const saved = JSON.stringify(bus.saveProject()); assert.ok(saved.length < 12000 && !saved.includes("segs") && !saved.includes(file("v1").slice(0, 200)), `saved project: ${saved.length} bytes`);
// text and control points can be found with their coordinates, and follow the georeference when it is set
let hit = ok(run("dwg_links", { find: "CP-01" })).found.find((h) => h.kind === "block"); near(hit.map_m, [482130, 2047310, 0]);
ok(run("geolocate", { lat: 18.5204, lon: 73.8567 })); const geo = bus.extra.geo.anchor; geo.easting = 482100; geo.northing = 2047280; geo.rotation_deg = 12;
hit = ok(run("dwg_links", { find: "CP-01" })).found.find((h) => h.kind === "block"); near(localToMap(hit.model_m, geo).slice(0, 2), hit.map_m, 0.002, "model position against map position");
assert.ok(!ok(run("dwg_links", { id })).links[0].warnings.some((w) => /not located/.test(w)));
// reload: same link, new version; layer choices and placement stay; undo goes back
ok(run("dwg_link_set", { id, layers: { "C-ROAD": false }, offset: [0.5, 0] })); const v2 = ok(run("dwg_link", { id, name: "site.dwg", base64: file("v2") }));
assert.ok(v2.reloaded && v2.id === id && bus.extra.dwgLinks.list.length === 1); assert.equal(wall()[3], 482225); const layers = ok(run("dwg_links", {})).links[0].layers; assert.equal(layers.find((l) => l.name === "C-ROAD").on, false); assert.ok(layers.some((l) => l.name === "NEW-LAYER")); assert.deepEqual(v2.offset, [0.5, 0]);
bus.undo(); assert.equal(wall()[3], 482200); bus.redo(); assert.equal(wall()[3], 482225);
// a file that is damaged or half saved never replaces the version on screen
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
const DIR = process.env.BIMJA_DWG_DIR; if (DIR && existsSync(DIR)) for (const f of ["example_r14.dwg", "example_2000.dwg", "example_2018.dwg"]) { const r = readDWGdb(new Uint8Array(readFileSync(`${DIR}/${f}`))), s = buildScene(r.db, { xrefs: r.xrefs, total: r.total }); assert.ok(s.segments > 50000 && s.labels.some((l) => l.text === "teksto simpla") && s.labels.some((l) => l.text === "1504,68"), `${f}: blocks, text and dimensions`); assert.ok(s.not_shown.HATCH && !Object.keys(s.not_shown).some((k) => /could not be read/.test(k)), f); }
console.log(`ok dwg links: linked, reloaded, unloaded, placed, detached; ${DIR && existsSync(DIR) ? "AutoCAD drawings read" : "AutoCAD drawings skipped (set BIMJA_DWG_DIR)"}`);

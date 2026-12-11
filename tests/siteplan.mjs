// Site plan CAD import: a DXF site plan (boundary, setback, road, building, trees, labels) reads by layer, lands on
// the survey's origin, offers context commands per layer, and draws on the site plan sheet with NCS layer names.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Bus } from "../src/core/bus.js";
import { installCore } from "../src/core/handlers.js";
import { SAMPLE_HOUSE } from "../src/app/sample-house.js";
import { dxfEntities, sitePlan, classOf, loadCurves } from "../src/site/siteplan.js";
import { bulgePts } from "../src/site/bulge.js";
import { dwgEntities } from "../src/site/dwg-map.js";
import { loadDWG, readDWG } from "../src/site/dwg.js";
import { existsSync } from "node:fs";
await loadCurves(); // spline, ellipse and attribute maths is a lazy chunk in the app

// --- a small site plan written the way CAD packages write R2000+ ASCII DXF (map coordinates, metres)
const E0 = 482100, N0 = 2047280;
const g = (...kv) => kv.join("\n");
const lw = (layer, pts, closed = true) => g("0", "LWPOLYLINE", "8", layer, "90", pts.length, "70", closed ? 1 : 0, ...pts.flatMap(([x, y]) => ["10", (E0 + x).toFixed(3), "20", (N0 + y).toFixed(3)]));
const text = (layer, x, y, s) => g("0", "TEXT", "8", layer, "10", (E0 + x).toFixed(3), "20", (N0 + y).toFixed(3), "40", "1.5", "1", s);
const circle = (layer, x, y, r) => g("0", "CIRCLE", "8", layer, "10", (E0 + x).toFixed(3), "20", (N0 + y).toFixed(3), "40", r);
const DXF = g("0", "SECTION", "2", "HEADER", "9", "$INSUNITS", "70", "6", "0", "ENDSEC", "0", "SECTION", "2", "ENTITIES",
  lw("C-PROP-BNDY", [[0, 0], [100, 0], [100, 80], [0, 80]]),
  text("C-PROP-BNDY", 50, 82, "LOT 7 BLOCK 2"),
  lw("C-PROP-SETB", [[8, 8], [92, 8], [92, 72], [8, 72]]),
  lw("C-ROAD-EXST", [[-10, -12], [110, -12], [110, -2], [-10, -2]]),
  text("C-ROAD-EXST", 50, -7, "FM 707"),
  lw("V-BLDG", [[70, 55], [85, 55], [85, 68], [70, 68]]),
  lw("V-TOPO-MAJR", [[0, 20], [50, 22], [100, 25]], false),
  circle("V-TREE", 20, 30, 3), circle("V-TREE", 30, 60, 4),
  g("0", "ENDSEC", "0", "EOF"));

// --- parser
const r = dxfEntities(DXF); assert.ok(r.ok, r.error); assert.equal(r.units, 6);
assert.equal(r.entities.length, 9);
assert.equal(classOf("C-PROP-BNDY"), "boundary"); assert.equal(classOf("V-TREE"), "tree"); assert.equal(classOf("V-TOPO-MAJR"), "topo"); assert.equal(classOf("XYZ"), "other");
const p = sitePlan(r.entities, { scale: 1 });
assert.equal(Math.round(p.boundary.area_m2), 8000); assert.equal(Math.round(p.boundary.perimeter_m), 360);
assert.equal(p.counts.tree, 2); assert.equal(p.counts.building, 1); assert.ok(!p.features.some((f) => f.cls === "topo"), "contours stay with the survey, not the plan");
assert.equal(p.features.find((f) => f.cls === "road").label, "FM 707");
assert.equal(dxfEntities("not a dxf").ok, false);

// --- command, after the survey so both share one origin
const b = installCore(new Bus()); const run = (n, a) => b.execute({ name: n, args: a, actor: "agent:surveyor", apply: true });
assert.ok(run("script", { commands: SAMPLE_HOUSE }).ok);
assert.ok(run("survey_import", { format: "csv", name: "sample-site.csv", data: readFileSync("public/survey/sample-site.csv", "utf8") }).ok);
const o = b.extra.site.origin; assert.ok(o, "survey sets the local origin");
const imp = run("site_plan_import", { format: "dxf", name: "Existing site plan", data: DXF });
assert.ok(imp.ok, JSON.stringify(imp.refusals));
const d = imp.data; assert.equal(d.coords, "map"); assert.equal(d.boundary.area_ha, 0.8); assert.equal(d.boundary.vertices, 4);
assert.deepEqual(d.boundary.plot_mm[0], [Math.round((E0 - o[0]) * 1000), Math.round((N0 - o[1]) * 1000)], "boundary on the survey origin");
assert.ok(d.labels.includes("boundary: LOT 7 BLOCK 2"));
const lay = Object.fromEntries(d.layers.map((l) => [l.layer, l]));
assert.equal(lay["C-ROAD-EXST"].count, 1); assert.equal(lay["A-BUILDING-EXST"].count, 1); assert.equal(lay["L-PLNT-EXST"].count, 2);
const log = b.log.at(-1); assert.ok(log.args.plan && log.args.data == null, "the log keeps the parsed plan, not the file");
// the context commands run as offered
for (const l of d.layers) assert.ok(run("script", { commands: l.commands, atomic: true }).ok, l.layer);
// bad input is refused without a change
const rev = b.rev; assert.equal(run("site_plan_import", { format: "dxf", data: "0\nEOF" }).ok, false); assert.equal(b.rev, rev);
assert.equal(run("site_plan_import", { format: "dwg", data: "x" }).ok, false);

// --- sheet: the site plan carries the property line on NCS layers, and the DXF export keeps them
run("drawing_setup", { project_code: "SPI", standard: "us-ncs" }); run("sheets_auto", {});
const sp = b.extra.docs.sheets.find((s) => s.kind === "site"); assert.ok(sp, "site sheet");
const dxf = run("drawing", { sheet: sp.id, format: "dxf" }).data;
const text_ = typeof dxf === "string" ? dxf : dxf.dxf || dxf.text || JSON.stringify(dxf);
for (const L of ["C-PROP-BNDY", "C-PROP-SETB", "C-ROAD-EXST", "L-PLNT-EXST"]) assert.ok(text_.includes(L), `sheet layer ${L}`);
assert.ok(text_.includes("PROPERTY 0.80 ha"), "property area note");

// --- a CAD plan with no survey still gets a site sheet, and a re-import with the same name bumps the plan revision
{ const b2 = installCore(new Bus()); const run2 = (n, a) => b2.execute({ name: n, args: a, actor: "agent:surveyor", apply: true });
  assert.ok(run2("site_plan_import", { format: "dxf", name: "plan.dxf", data: DXF }).ok); const r1 = b2.extra.site.planRev;
  assert.ok(run2("site_plan_import", { format: "dxf", name: "plan.dxf", data: DXF.replace("FM 707", "FM 708") }).ok); assert.ok(b2.extra.site.planRev > r1, "same-name re-import is a new revision");
  run2("drawing_setup", { project_code: "SPO", standard: "us-ncs" }); run2("sheets_auto", {});
  const s2 = b2.extra.docs.sheets.find((s) => s.kind === "site"); assert.ok(s2, "site sheet without a survey");
  const d2 = run2("drawing", { sheet: s2.id, format: "dxf" }); assert.ok(d2.ok, JSON.stringify(d2.refusals)); const t2 = typeof d2.data === "string" ? d2.data : d2.data.dxf || d2.data.text || JSON.stringify(d2.data);
  for (const L of ["C-PROP-BNDY", "C-ROAD-EXST"]) assert.ok(t2.includes(L), `plan-only sheet layer ${L}`); assert.ok(t2.includes("No survey"), "sheet says there is no survey"); }

// --- arcs inside polylines (bulges): a cul-de-sac or a curved boundary must not come in as a straight chord
{ const semi = bulgePts([[0, 0, 0], [10, 0, 0]], [1, 0], false); // bulge 1 = half circle, anticlockwise, centre (5,0) r 5
  assert.ok(semi.length > 10, "arc tessellated"); for (const [x, y] of semi) assert.ok(Math.abs(Math.hypot(x - 5, y) - 5) < 1e-9, "points on the arc");
  assert.ok(semi.slice(1, -1).every(([, y]) => y < 0), "anticlockwise from (0,0) to (10,0) runs below the chord");
  const lw = dxfEntities(["0","SECTION","2","ENTITIES","0","LWPOLYLINE","8","C-PROP","90","2","70","0","10","0","20","0","42","-1","10","10","20","0","0","ENDSEC","0","EOF"].join("\n"));
  assert.ok(lw.ok && lw.entities[0].pts.length > 10 && lw.entities[0].pts.slice(1, -1).every(([, y]) => y > 0), "DXF LWPOLYLINE bulge read, clockwise above the chord"); }

// --- DWG entity mapping, checked against objects shaped like the reader's documented DwgDatabase types
// (@mlightcad/libredwg-web 0.9.11 lib/database/entities/*.d.ts). This checks the mapping only, not the WASM reader itself.
{ const db = { header: { INSUNITS: 6 }, entities: [
    { type: "LINE", layer: "C-ROAD", startPoint: { x: 0, y: 0, z: 0 }, endPoint: { x: 50, y: 0, z: 0 } },
    { type: "LWPOLYLINE", layer: "C-PROP", flag: 1, elevation: 0, vertices: [{ x: 0, y: 0, bulge: 0 }, { x: 100, y: 0, bulge: 0.4142135623730951 }, { x: 100, y: 60, bulge: 0 }, { x: 0, y: 60, bulge: 0 }] },
    { type: "POLYLINE2D", layer: "C-PROP", flag: 64, elevation: 0, vertices: [{ x: 0, y: 0, z: 0, flag: 128 }] },
    { type: "POLYLINE3D", layer: "V-TOPO", flag: 0, vertices: [{ x: 0, y: 0, z: 101 }, { x: 5, y: 5, z: 102 }] },
    { type: "ARC", layer: "C-ROAD", center: { x: 0, y: 0, z: 0 }, radius: 10, startAngle: 0, endAngle: Math.PI / 2 },
    { type: "MTEXT", layer: "C-ANNO", insertionPoint: { x: 1, y: 2, z: 0 }, text: "{\\fArial;PLOT\\P12}", textHeight: 2 },
    { type: "TEXT", layer: "C-ANNO", startPoint: { x: 3, y: 4 }, text: "ROAD", textHeight: 1.5 },
    { type: "INSERT", layer: "L-PLNT", name: "TREE", insertionPoint: { x: 7, y: 8, z: 0 } },
    { type: "POINT", layer: "V-TOPO", position: { x: 9, y: 9, z: 100 } }] };
  const es = dwgEntities(db); const types = es.map((e) => e.type);
  assert.deepEqual(types, ["line", "polyline", "polyline", "polyline", "text", "text", "insert", "point"], "polyface skipped, the rest mapped");
  const bnd = es[1]; assert.ok(bnd.closed && bnd.pts.length > 4, "closed boundary with its arc corner tessellated");
  const arc = es[3]; assert.ok(Math.abs(arc.pts.at(-1)[0]) < 1e-9 && Math.abs(arc.pts.at(-1)[1] - 10) < 1e-9, "ARC angles read as radians");
  assert.equal(es[4].text, "PLOT 12"); assert.equal(es[7].pts[0][2], 100); }
// --- DXF curves: ELLIPSE, SPLINE (control points and fit points) and block ATTRIB read into polylines and labels
{ const pt = (c, x, y) => [c, x, c + 10, y, c + 20, 0];
  const ell = g("0", "ELLIPSE", "8", "C-ROAD", ...pt(10, 0, 0), "11", "20", "21", "0", "31", "0", "40", "0.5", "41", "0", "42", (2 * Math.PI).toFixed(9));
  const spc = g("0", "SPLINE", "8", "V-TOPO", "70", "8", "71", "3", "72", "8", "73", "4", ...[0, 0, 0, 0, 1, 1, 1, 1].flatMap((k) => ["40", k]), ...[[0, 0], [10, 20], [20, 20], [30, 0]].flatMap(([x, y]) => pt(10, x, y)));
  const spf = g("0", "SPLINE", "8", "V-TOPO", "70", "8", "71", "3", "74", "4", ...[[0, 0], [10, 5], [20, 0], [30, 5]].flatMap(([x, y]) => pt(11, x, y)));
  const att = g("0", "ATTRIB", "8", "C-ANNO", ...pt(10, 5, 6), "40", "2", "1", "LOT 9", "2", "LOTNO");
  const c = dxfEntities(g("0", "SECTION", "2", "ENTITIES", ell, spc, spf, att, "0", "ENDSEC", "0", "EOF"));
  assert.ok(c.ok, c.error); assert.deepEqual(c.entities.map((e) => e.type), ["polyline", "polyline", "polyline", "text"]);
  const [e, s1, s2, a] = c.entities;
  assert.ok(e.closed && e.pts.every(([x, y]) => Math.abs((x / 20) ** 2 + (y / 10) ** 2 - 1) < 1e-6), "full ellipse, closed, points on the curve");
  assert.deepEqual(s1.pts[0].slice(0, 2), [0, 0]); assert.deepEqual(s1.pts.at(-1).slice(0, 2), [30, 0]);
  const mid = s1.pts[Math.floor(s1.pts.length / 2)]; assert.ok(Math.abs(mid[0] - 15) < 0.5 && Math.abs(mid[1] - 15) < 0.5, "Bezier midpoint (15, 15)");
  for (const q of [[0, 0], [10, 5], [20, 0], [30, 5]]) assert.ok(s2.pts.some((p) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 1e-6), "fit-point spline passes through " + q);
  assert.equal(a.text, "LOT 9"); assert.deepEqual(a.pts[0].slice(0, 2), [5, 6]); }

// --- real AutoCAD DWG files (LibreDWG's public test drawings, fetched by CI; GPL test data, never committed or shipped)
const DWG_DIR = process.env.BIMJA_DWG_DIR;
if (DWG_DIR && existsSync(DWG_DIR)) {
  await loadDWG();
  for (const f of ["example_r14.dwg", "example_2018.dwg"]) {
    const w = readDWG(new Uint8Array(readFileSync(`${DWG_DIR}/${f}`))); assert.ok(w.ok, `${f}: ${w.error}`);
    assert.ok(w.entities.length > 20, f + " has model space entities");
    assert.ok(w.entities.every((e) => (e.pts || []).every((p) => Number.isFinite(p[0]) && Number.isFinite(p[1]))), f + " points are finite");
    assert.ok(sitePlan(w.entities, { scale: 0.001 }), f + " builds a site plan"); }
  if (existsSync(`${DWG_DIR}/example_2000.dwg`) && existsSync(`${DWG_DIR}/example_2000.dxf`)) {
    const a = readDWG(new Uint8Array(readFileSync(`${DWG_DIR}/example_2000.dwg`))).entities, x = dxfEntities(readFileSync(`${DWG_DIR}/example_2000.dxf`, "utf8")).entities;
    assert.equal(a.length, x.length, "DWG and its DXF twin read the same number of model space entities");
    const same = a.filter((e, i) => e.type === x[i].type && e.layer === x[i].layer && (e.pts || []).slice(0, 2).every((p, j) => Math.hypot(p[0] - x[i].pts[j][0], p[1] - x[i].pts[j][1]) < 1e-3)).length;
    assert.ok(same >= a.length - 1, `DWG matches its DXF twin (${same}/${a.length})`); }
  console.log("siteplan: real DWG files read");
} else console.log("siteplan: real DWG check skipped (set BIMJA_DWG_DIR)");
console.log("siteplan ok:", d.counts, d.layers.map((l) => `${l.layer} ${l.count}`).join(", "));

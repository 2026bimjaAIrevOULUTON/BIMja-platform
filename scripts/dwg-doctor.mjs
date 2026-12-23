#!/usr/bin/env node
// Why does a linked DWG come out wrong? Reads a DWG the way the app does and reports the entities whose lines come out
// longer than a given length in metres (the drawing's units are read as the app reads them; --scale gives metres per unit): their type, the chain of blocks they stand in (scale, rotation, array, extrusion) and the
// raw numbers the reader gave. Names of blocks and layers are replaced by short codes unless --names is given, so the
// report can be passed on without saying what the drawing is.
//   node scripts/dwg-doctor.mjs drawing.dwg [--longer 300] [--layer TEXT] [--scale 0.001] [--names] [--max 12]
import { readFileSync } from "node:fs"; import { createHash } from "node:crypto";
import { loadDWG, readDWGdb } from "../src/site/dwg.js"; import { buildScene } from "../src/site/dwg-scene.js"; import { UNIT_M } from "../src/site/siteplan.js";
const args = process.argv.slice(2), opt = (k, d) => { const i = args.indexOf(`--${k}`); return i < 0 ? d : args[i + 1]; }, file = args.find((a, i) => !a.startsWith("--") && !String(args[i - 1]).match(/^--(longer|layer|max|scale)$/));
if (!file) { console.error("usage: node scripts/dwg-doctor.mjs drawing.dwg [--longer 300 (metres)] [--layer TEXT] [--scale metres per unit] [--names] [--max 12]"); process.exit(2); }
const longer = +opt("longer", 300), only = String(opt("layer", "")).toLowerCase(), names = args.includes("--names"), max = +opt("max", 12);
const code = (s) => (names ? String(s) : `#${createHash("sha256").update(String(s)).digest("hex").slice(0, 6)}`), n = (v) => (typeof v === "number" ? +v.toPrecision(7) : v);
// Without --names, where the drawing is stays out of the report too: large coordinates are given from the first one met ("from_origin").
let origin = null; const xy = (x, y, z = 0) => { if (names || (Math.abs(x) < 10000 && Math.abs(y) < 10000)) return [n(x), n(y), n(z)]; origin ||= [x, y]; return { from_origin: [n(+(x - origin[0]).toFixed(3)), n(+(y - origin[1]).toFixed(3)), n(z)] }; }, v3 = (p) => (p ? xy(+p.x, +p.y, +p.z || 0) : null);
await loadDWG(); const r = readDWGdb(new Uint8Array(readFileSync(file))); if (!r.ok) { console.error(r.error); process.exit(1); }
const unit = +opt("scale", 0) || UNIT_M[r.units] || 1, kinds = new Map(); let hits = 0; // as the app: metres per drawing unit
const brief = (e) => { const t = String(e.type).toUpperCase(), o = { type: t, layer: code(e.layer || "0") };
  if (t === "INSERT") Object.assign(o, { block: code(e.name), anonymous: /^\*/.test(String(e.name)), at: v3(e.insertionPoint), scale: [n(e.xScale), n(e.yScale), n(e.zScale)], rotation: n(e.rotation), rows: e.rowCount, columns: e.columnCount, spacing: [n(e.columnSpacing), n(e.rowSpacing)], extrusion: v3(e.extrusionDirection) });
  else { for (const k of ["startPoint", "endPoint", "center", "majorAxisEndPoint", "extrusionDirection"]) if (e[k]) o[k] = v3(e[k]); for (const k of ["radius", "startAngle", "endAngle", "axisRatio", "elevation", "flag", "constantWidth"]) if (e[k] != null) o[k] = n(e[k]);
    if (e.vertices) { o.vertices = e.vertices.length; o.first = e.vertices.slice(0, 3).map((v) => ({ at: xy(+v.x, +v.y), bulge: n(v.bulge || 0) })); o.largest_bulge = n(Math.max(0, ...e.vertices.map((v) => Math.abs(+v.bulge || 0)))); }
    if (e.boundaryPaths) o.paths = e.boundaryPaths.length; if (e.controlPoints) o.control_points = e.controlPoints.length; if (e.fitPoints) o.fit_points = e.fitPoints.length; }
  return o; };
const sides = [null, null, null, null]; // what sets each side of the extents: the last line that pushed it out
const scene = buildScene(r.db, { xrefs: r.xrefs, unit, total: r.total, watch: { longer: longer / unit, edge(side, trail, p, clips) { sides[side] = { chain: trail.map(brief), clips: clips.map((k) => (k.inverted ? "inverted" : k.rect ? "rectangle" : `polygon of ${k.poly.length}`)) }; }, hit(trail, a, b) {
  if (only && !trail.some((e) => String(e.layer || "").toLowerCase().includes(only))) return; hits++;
  const key = trail.map((e) => (String(e.type).toUpperCase() === "INSERT" ? `INSERT ${code(e.name)}` : String(e.type).toUpperCase())).join(" > "), k = kinds.get(key) || { lines: 0, longest: 0, sample: null }; kinds.set(key, k);
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]) * unit; k.lines++; if (len > k.longest) { k.longest = len; k.sample = { from_minus_to: [n((b[0] - a[0]) * unit), n((b[1] - a[1]) * unit)], chain: trail.map(brief) }; } } } });
console.log(JSON.stringify({ version: r.version, units: r.units, metres_per_unit: unit, lines: scene.lines, lines_kept: scene.segments, clips_applied: scene.clipped, /* each time a clipped block is drawn, so one inside a block placed twice counts twice */ longer_than_m: longer, long_lines: hits, kinds: kinds.size, not_shown: scene.not_shown }));
for (const [key, k] of [...kinds].sort((x, y) => y[1].lines - x[1].lines).slice(0, max)) { console.log(`\n${k.lines} lines, longest ${n(k.longest)} m: ${key}\n  along (m) ${JSON.stringify(k.sample.from_minus_to)}; the numbers below are in drawing units`); for (const e of k.sample.chain) console.log(`  ${JSON.stringify(e)}`); }
console.log(`\nWhat sets the extents (frozen layers left out), ${scene.thawed ? scene.thawed.map((v, i) => n((v - scene.thawed[i % 2]) * unit)).slice(2).join(" by ") : "none"} m:`);
const layerOf = new Map(scene.layers.map((l) => [code(l.name), l])); ["west", "south", "east", "north"].forEach((w, i) => { const k = sides[i]; if (!k) return; const y = layerOf.get(k.chain.at(-1)?.layer); console.log(`  ${w}: ${k.chain.map((e) => (e.type === "INSERT" ? `INSERT ${e.block}` : e.type)).join(" > ")}; layer ${k.chain.at(-1)?.layer}${y ? (y.on ? " (on)" : " (off in the file)") : ""}; clips in force: ${k.clips.length ? k.clips.join(", ") : "none"}`); });

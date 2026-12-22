// A data hall on its drafted sheets: the script builds, the federation splits by discipline, zone sheets crop to their
// part of the hall with every label placed and none overlapping, and as-built data is carried but marked as assumed.
import assert from "node:assert/strict";
import { writeFileSync, mkdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { Bus } from "../src/core/bus.js";
import { installCore } from "../src/core/handlers.js";
import { HALL, HALL_STAGES, hallStages } from "./fixtures/data-hall.js";

await (await import("../src/author/kernel.js")).loadKernel();
const L = installCore(new Bus());
const ex = (name, args) => L.execute({ name, args, actor: "human", apply: true });
const rd = (name, args = {}) => L.execute({ name, args, actor: "human" });

const t0 = performance.now();
const r = ex("script", { commands: HALL.commands.map(({ owner, ...c }) => c) });
assert.ok(r.ok, JSON.stringify(r.refusals));
const els = L.model.elements; const fam = (f) => els.filter((e) => e.family === f).length;
assert.equal(fam("NVL72 rack"), 96, "6 pods × 16 racks"); assert.equal(fam("Coolant distribution unit 2300 kW"), 12, "1 + 1 per pod"); assert.equal(fam("Network rack 14 kW"), 24, "two network racks per row");
assert.equal(fam("Adiabatic dry cooler 1.4 MW"), 8); assert.equal(fam("Air-cooled free-cooling chiller 1500 kW"), 4); assert.equal(fam("Fan wall 450 kW"), 7);
assert.equal(fam("Containerised generator 2500 kVA"), 18, "one generator per line: 12 IT + 6 mechanical"); assert.equal(fam("Transformer 2500 kVA"), 16, "12 IT + 4 mechanical"); assert.equal(fam("UPS 2000 kVA lithium-ion"), 12, "4N/3: 3 blocks × 4 lines");
const famDef = L.model.data.families["NVL72 rack"];
assert.equal(famDef.parameters.Nameplate_kW, 136); assert.equal(famDef.parameters.LOD, 400); assert.match(famDef.parameters.AsBuiltStatus, /not field-verified/);
assert.equal(L.model.data.zones.length, 4, "the hall, its two plan parts and its yard");
const rows = {}; for (const e of els.filter((e) => e.family === "NVL72 rack")) { const k = e.mark.replace(/-\d+$/, ""); rows[k] = (rows[k] || 0) + 1; }
assert.equal(Object.keys(rows).length, 12); assert.ok(Object.values(rows).every((n) => n === 8), "8 racks per row");
assert.equal(els.filter((e) => /busway/.test(e.name || "")).length, 48, "4 busways per row");

// stages: location, cost, programme, drawings, then the asset register
for (const s of hallStages()) { const q = ex(s.name, s.args); assert.ok(q.ok, `${s.name}: ${JSON.stringify(q.refusals)}`); }
for (const a of HALL_STAGES.assets) assert.ok(ex("asset", { ...a, installed: "2028-12-29" }).ok, `asset ${a.tag_prefix}`);
assert.ok(Object.keys(L.extra.assets).length >= 12 + 8 + 18 + 16, "major plant registered as assets");

// federation: one container per discipline, and each discipline IFC holds only its own elements
const fed = rd("federation").data; const codes = fed.map((m) => m.discipline);
for (const d of ["A", "S", "C", "M", "E", "P", "F", "L"]) assert.ok(codes.includes(d), `discipline model ${d}`);
assert.ok(fed.every((m) => /^TDH-BJA-ZZ-ZZ-M3-[ASMEPCLF]-0001$/.test(m.container)));
assert.equal(fed.reduce((t, m) => t + m.elements, 0), els.length, "every element in exactly one discipline model");
const ifcM = rd("export_ifc", { discipline: "M" }).data; const ifcAll = rd("export_ifc").data;
assert.match(ifcM, /Mechanical model/); assert.match(ifcM, /IFCHEATEXCHANGER/); assert.doesNotMatch(ifcM, /IFCELECTRICGENERATOR\(/); assert.match(ifcAll, /IFCELECTRICGENERATOR\(/);
assert.match(ifcAll, /IFCMAPCONVERSION/, "georeferenced"); assert.equal(rd("export_ifc", { discipline: "X" }).ok, false);

// drafted sheets: per hall GA, electrical and mechanical at 1:100 on A0, every label placed, none overlapping
const sheets = L.extra.docs.sheets; const drafted = sheets.filter((s) => ["ga", "elec", "mech", "roof", "fire_plan"].includes(s.kind) && /^HA[12]$/.test(s.zone));
assert.equal(drafted.length, 10, "two parts × GA, E, M, roof, fire");
for (const s of drafted) { const d = rd("drawing", { sheet: s.id, format: "svg" }); assert.ok(d.ok, JSON.stringify(d.refusals));
  assert.equal(d.data.scale, 100, `${s.title} at 1:100`); assert.equal(d.data.paper, "A0");
  assert.equal(d.data.qa.overlaps, 0, `${s.title}: overlapping labels ${JSON.stringify(d.data.qa.overlap_pairs)}`); assert.deepEqual(d.data.qa.missing, [], `${s.title}: labels that found no place`); assert.deepEqual(d.data.qa.small, [], `${s.title}: text under 1.8 mm`);
  assert.match(d.data.number.container, new RegExp(`^TDH-BJA-${s.zone}-${s.kind === "roof" ? "RF" : "00"}-DR-${{ ga: "A", elec: "E", mech: "M", roof: "M", fire_plan: "F" }[s.kind]}-`));
  const svg = d.data.svg; const K = s.zone[1]; const g = s.zone.endsWith("1") ? ["1", "6", "A", "G"] : ["7", "12", "A", "G"]; for (const n of g) assert.match(svg, new RegExp(`>${n}</text>`), `grid bubble ${n}`);
  assert.match(svg, />7300</, "grid dimension chain"); assert.match(svg, />LEGEND</); assert.match(svg, />GENERAL NOTES</); assert.match(svg, />KEY PLAN</); assert.match(svg, new RegExp(`MATCHLINE — SEE HALL ${K} PART [12]`));
  if (s.kind === "elec") { assert.match(svg, new RegExp(`BW-${K}\\d\\d 4×800A BUSWAY`)); assert.match(svg, /4N\/3, LINES A–D/); assert.match(svg, new RegExp(`${K}-UPS-L\\d[A-D]`)); assert.match(svg, /LADDER BOT \+4\.70/); }
  if (s.kind === "mech") { assert.match(svg, new RegExp(`${K}-CDU-P\\d\\d[AB]`)); assert.match(svg, new RegExp(`TCS-${K}P\\d\\d DN200 +CL \\+2\\.[67]0`)); assert.match(svg, new RegExp(`FWS-S-${K} DN\\d{3}`)); assert.doesNotMatch(svg, /CL \+(9|10)\.\d0/, "roof-level runs are not on the ground plan"); }
  if (s.kind === "roof") { assert.match(svg, new RegExp(`${K}-(DC|CH)-\\d\\d`)); assert.match(svg, /CL \+(9\.90|10\.90)/); assert.doesNotMatch(svg, /-CDU-P/, "ground-floor plant stays off the roof plan"); }
  if (s.kind === "fire_plan") { assert.match(svg, /FD120/); assert.match(svg, />EXIT</); assert.match(svg, /SPR-A DN150/); }
  if (s.kind === "ga") { assert.match(svg, /DATA HALL/); assert.match(svg, /LINE ROOM/); assert.match(svg, new RegExp(`${K}-D\\d{3}`), "door marks"); assert.match(svg, new RegExp(`ROW ${K}\\d\\d · 8 × NVL72`)); } }
// the rest of the set: yard plan, sections, site plan (placed labels, no overlaps) and the seven block single lines
for (const s of sheets.filter((s) => s.zone === "HAY" || ["hall_section", "site_plan"].includes(s.kind))) { const d = rd("drawing", { sheet: s.id, format: "svg" }); assert.ok(d.ok, JSON.stringify(d.refusals));
  assert.equal(d.data.qa.overlaps, 0, `${s.title}: ${JSON.stringify(d.data.qa.overlap_pairs)}`); assert.deepEqual(d.data.qa.missing, [], `${s.title}: labels that found no place`);
  if (s.kind === "hall_section") { assert.match(d.data.svg, /SECTION [AB]-[AB]/); assert.match(d.data.svg, /\+0\.00 FFL/); assert.match(d.data.svg, /PLENUM \/ TOP OF CONTAINMENT/); }
  if (s.zone === "HAY") { assert.equal(d.data.scale, 200); assert.match(d.data.svg, /A-GEN-L3D/); assert.match(d.data.svg, /A-TX-L1A/); }
  if (s.kind === "site_plan") { assert.match(d.data.svg, /HA — HALL A/); assert.match(d.data.svg, /200 m/); } }
const slds = sheets.filter((s) => s.kind === "block_sld"); assert.equal(slds.length, 3, "one single line per power block");
{ const d = rd("drawing", { sheet: slds[2].id, format: "svg" }).data; assert.ok(d.nts); assert.match(d.svg, /POWER BLOCK B3/); for (const t of ["A-TX-L3A", "A-GEN-L3D", "A-UPS-L3B", "A-OB-L3C", "ROW A09", "ROW A12"]) assert.match(d.svg, new RegExp(t)); assert.match(d.svg, />1488</, "line load with one line out"); }
const gaA = drafted.find((s) => s.zone === "HA1" && s.kind === "ga"); const dxf = rd("drawing", { sheet: gaA.id, format: "dxf" }).data.dxf; assert.match(dxf, /CENTER/); assert.doesNotMatch(dxf, /BJ-MASK/, "label wipeouts stay out of CAD");
assert.equal(L.model.data.grids.filter((g) => g.zone === "HA").length, 19, "12 numbered + 7 lettered grid lines");
assert.ok(L.model.elements.filter((e) => e.kind === "door").length > 40, "doors to every line room, battery room and exit");
assert.equal(rd("sheet", { kind: "ga", zone: "ZZZ" }).ok, false, "unknown zone refused");
const zs = drafted;
// IfcOpenShell (CI only): the federated discipline files are schema-valid and every element builds
mkdirSync("dist-test", { recursive: true }); const files = ["M", "E"].map((x) => { const f = `dist-test/dc-${x}.ifc`; writeFileSync(f, rd("export_ifc", { discipline: x }).data); return f; });
try { execFileSync("python3", ["ci/validate_ifc.py", ...files], { stdio: "inherit" }); const out = execFileSync("python3", ["ci/geometry_check.py", ...files], { encoding: "utf8" }); process.stdout.write(out); assert.ok(!/failed": [1-9]/.test(out), "every element builds"); }
catch (e) { if (process.env.CI) throw e; console.log("ok data hall IFC check skipped (IfcOpenShell not installed)"); }
console.log(`ok data hall: ${els.length} elements, ${fed.length} discipline models, ${zs.length} drafted sheets (0 overlaps), ${((performance.now() - t0) / 1000).toFixed(1)} s`);

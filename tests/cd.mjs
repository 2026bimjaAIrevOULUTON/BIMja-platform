// Construction documentation: the full set builds from a G+2 frame building, every sheet renders in SVG, PDF and
// DXF, the standards check finds no errors, numbering is unique and well formed, bar bending arithmetic follows
// SP 34, spools are numbered per line with tees found, and submission mode enforces the UP 2026 rules.
import assert from "node:assert/strict";
import { Bus } from "../src/core/bus.js";
import { installCore } from "../src/core/handlers.js";
import { CD_SAMPLE, applyFinishes } from "../src/app/cd-sample.js";
import { SAMPLE_HOUSE } from "../src/app/sample-house.js";
import { bbsRows, unitWt, parseBars, parseLinks, framingRows, schedRows } from "../src/docs/cd/struct.js";
import { spoolList, isoLines, isTee } from "../src/docs/cd/piping.js";
import { spools } from "../src/docs/services.js";
import { checkSheet, REFERENCES, UP2026 } from "../src/docs/cd/standards.js";
import { CD_KINDS } from "../src/docs/cd/index.js";
import { drawSubSite } from "../src/docs/cd/submission.js";

await (await import("../src/author/kernel.js")).loadKernel();
const b = installCore(new Bus()); const ex = (n, a = {}) => b.execute({ name: n, args: a, actor: "human", apply: true }); const rd = (n, a = {}) => b.execute({ name: n, args: a, actor: "human" });
const ok = (r) => { assert.ok(r.ok, JSON.stringify(r.refusals || r).slice(0, 400)); return r.data; };
ok(ex("script", { commands: CD_SAMPLE })); applyFinishes((n, a) => ok(ex(n, a)), b.model);
ok(ex("drawing_setup", { standard: "is-nbc", project_code: "CDS", originator: "BJA", project_name: "CD sample", client: "Client", owner: "Owner", author: "BIMja", checker: "AT", approver: "AT", purpose: "For review", concrete_grade: 25, steel_grade: 500, seismic_zone: "IV" }));
const pack = ok(ex("drawing_pack", { pack: "construction" }));
const kinds = new Set(b.extra.docs.sheets.map((s) => s.kind));
for (const k of ["register", "cover", "general_notes", "ga_plan", "rcp", "ga_elevation", "ga_section", "stair", "door_window", "finishes", "details", "foundation", "framing", "column_schedule", "bbs", "struct_details", "sld", "riser", "line_iso", "spool", "service"]) assert.ok(kinds.has(k), `construction set has ${k}`);

// every sheet renders in every format; numbers unique and well formed
const shown = new Set(), containers = new Set(); const svg = {};
for (const s of b.extra.docs.sheets) {
  for (const format of ["svg", "pdf", "dxf"]) { const d = rd("drawing", { sheet: s.id, format }); assert.ok(d.ok, `${s.kind} ${format}: ${JSON.stringify(d.refusals)}`); if (format === "svg") { svg[s.kind] = (svg[s.kind] || "") + d.data.svg; assert.match(d.data.number.shown, /^[GASMEPF]-\d{4}$/, `${s.kind} number ${d.data.number.shown}`); assert.ok(!shown.has(d.data.number.shown), `duplicate ${d.data.number.shown}`); shown.add(d.data.number.shown); containers.add(d.data.number.container); } if (format === "dxf") assert.match(d.data.dxf, /EOF\s*$/); }
}
assert.equal(containers.size, b.extra.docs.sheets.length, "container names are unique");
// General arrangement plans: QA-gated like the drafted sheets (no label overlaps, nothing left unplaced), grids and tags drawn.
for (const s of b.extra.docs.sheets.filter((x) => ["ga_plan", "ga_elevation", "ga_section"].includes(x.kind))) {
  const d = ok(rd("drawing", { sheet: s.id, format: "svg" })); const q = d.qa;
  assert.ok(q, "ga_plan returns qa"); assert.equal(q.overlaps, 0, `${s.title}: overlaps ${JSON.stringify(q.overlap_pairs)}`); assert.deepEqual(q.missing, [], `${s.title}: unplaced labels`);
  if (s.kind === "ga_plan") { assert.ok(q.tags.grids > 0, "grids on the GA plan"); assert.ok(q.tags.door + q.tags.window > 0, "door and window tags on the GA plan"); }
}
// GA sheets stay registered to the model (sheet_transform / sheet_locate / overlays read their viewports)
for (const s of b.extra.docs.sheets.filter((x) => ["ga_plan", "ga_elevation", "ga_section"].includes(x.kind))) {
  const t = ok(rd("sheet_transform", { sheet: s.id })); assert.ok(t.viewports.length === 1 && t.viewports[0].anchored, `${s.title}: viewport anchored`);
}
// building extents tier measures wall faces, not centre lines: the overall dimension equals the outer face span
{ const lv = b.model.data.levels[0].id; const ws = b.model.elements.filter((e) => e.kind === "wall" && e.level === lv); const xs = ws.flatMap((w) => [w.a[0], w.b[0]]);
  const half = Math.max(...ws.map((w) => b.model.type("wall", w.type).thickness)) / 2; const outer = Math.round(Math.max(...xs) - Math.min(...xs) + 2 * half);
  const g = b.extra.docs.sheets.find((x) => x.kind === "ga_plan" && x.level === lv); const svgTxt = ok(rd("drawing", { sheet: g.id, format: "svg" })).svg;
  const nums = [...svgTxt.matchAll(/>(\d{4,6})</g)].map((m) => +m[1]); // outer faces (columns may stand proud of the walls), never the centre-line span
  assert.ok(nums.some((n) => n >= outer && n <= outer + 600), `overall building dimension at least ${outer} (wall faces) on the GA plan: ${nums}`); }
// beam schedule capacity follows the paper: framing sheet plus continuation pages hold every mark, on A1 and on A3
for (const H of [546, 251]) { const first = framingRows(H), per = schedRows(H); assert.ok(10 + first * 6 + 110 <= H + 10, `framing table fits ${H}`); assert.ok(per / 2 * 6 + 40 <= H, `continuation fits ${H}`);
  for (const N of [first, first + 1, first + 5 * per]) { const pages = Math.ceil(Math.max(0, N - first) / per); assert.ok(first + pages * per >= N && (pages === 0 || first + (pages - 1) * per < N), `pages for ${N} rows`); } }
const chk = ok(rd("standards_check", {}));
assert.equal(chk.errors, 0, JSON.stringify(chk.results.filter((r) => r.errors.length).slice(0, 3)));
assert.ok(chk.sheets === b.extra.docs.sheets.length);

// content: title block fields, schedules carry the model's data, symbols where they belong
assert.match(svg.cover, /Legal owner/); assert.match(svg.general_notes, /IS 962/); assert.match(svg.general_notes, /ISO 128-2/);
assert.match(svg.door_window, /DT-01/); assert.match(svg.door_window, /Set A/); assert.match(svg.door_window, /120 min/);
assert.match(svg.finishes, /Gypsum board false ceiling/); assert.match(svg.rcp, /CH 2\.700 AFL/);
assert.ok(!/Luminaire \(see lighting schedule\) \(none/.test(svg.rcp), "downlights are recognised on the RCP");
assert.match(svg.foundation, /FOOTING SCHEDULE/); assert.match(svg.foundation, /12 @ 150 B\/W/);
assert.match(svg.framing, /BEAM SCHEDULE/); assert.match(svg.column_schedule, /8-16/); assert.match(svg.bbs, /STEEL SUMMARY/);
assert.match(svg.sld, /TX-01/); assert.match(svg.sld, /MLTP-01/); assert.match(svg.sld, /AHU-01/);
assert.match(svg.line_iso, /WELD LIST/); assert.match(svg.line_iso, /TEE/); assert.match(svg.spool, /SPOOL CUT LIST/);
assert.match(svg.stair, /Stair section S-S/i); assert.match(svg.details, /Window head and sill/i);

// bar bending arithmetic (IS 2502 / SP 34)
assert.equal(+unitWt(16).toFixed(3), 1.58); assert.deepEqual(parseBars("2-16 + 1-12"), [{ n: 2, d: 16 }, { n: 1, d: 12 }]); assert.deepEqual(parseLinks("2L-8 @ 100/150"), { legs: 2, d: 8, s: [100, 150] });
const tie = bbsRows(b.model).find((r) => r.member.startsWith("C1") && r.shape === "link"); assert.ok(tie, "C1 ties scheduled");
assert.equal(tie.len, 2 * ((300 - 80) + (450 - 80)) + 8 * 8, "closed link: perimeter + 2×10d hooks − bend deductions = 2(a+b) + 8d");
const mains = bbsRows(b.model).filter((r) => r.member.startsWith("C1") && r.shape === "straight"); assert.ok(mains.every((r) => r.per === 8)); assert.equal(mains.reduce((a, r) => a + r.members, 0), 24, "every C1 column counted once");
assert.equal(new Set(mains.map((r) => r.len)).size, 2, "C1 storeys of different height get their own cutting lengths (C1/1, C1/2)");
{ // members sharing a mark but not size or bars are scheduled separately (Codex P1 on #27)
  const v = installCore(new Bus()); const sq = (x) => [[x, 0], [x + 300, 0], [x + 300, 300], [x, 300]];
  v.execute({ name: "script", args: { commands: [{ name: "mass", args: { outline: sq(0), height: 3000, ifc_class: "IfcColumn", params: { mark: "C1", main: "8-16", ties: "8 @ 150" } } }, { name: "mass", args: { outline: sq(1000), height: 4000, ifc_class: "IfcColumn", params: { mark: "C1", main: "4-20", ties: "8 @ 150" } } }] }, actor: "human", apply: true });
  const rows = bbsRows(v.model).filter((r) => r.shape === "straight"); assert.deepEqual(rows.map((r) => r.d).sort(), [16, 20], "both bar sizes scheduled"); assert.deepEqual(rows.map((r) => r.len).sort((a, c) => a - c), [3000 + 50 * 16, 4000 + 50 * 20]); }

// spools: unique ids per line, pieces still sum to the line; tees found where branches meet their header
const S = spoolList(b.model); assert.equal(S.length, spools(b.model).length); assert.equal(new Set(S.map((s) => s.id)).size, S.length, "spool ids unique");
const cw = isoLines(b.model).find((g) => g.line === "CW-01"); const tees = cw.runs.filter((r) => isTee(cw.runs, r, r.path[0])).length; assert.equal(tees, 3, "three branches tee into the CW riser");

{ // schedules never drop rows on small paper: page count and page capacity agree (Codex P2 on #27)
  const f = installCore(new Bus()); const cmds = [{ name: "walls", args: { points: [[0, 0], [30000, 0], [30000, 12000], [0, 12000]], closed: true } }];
  for (let i = 1; i < 10; i++) cmds.push({ name: "wall", args: { start: [i * 3000, 0], end: [i * 3000, 12000], type: "Interior 115" } }); for (const y of [3000, 6000, 9000]) cmds.push({ name: "wall", args: { start: [0, y], end: [30000, y], type: "Interior 115" } });
  for (let i = 0; i < 10; i++) for (const y of [1500, 4500, 7500, 10500]) cmds.push({ name: "room", args: { name: `R${i}-${y}`, at: [i * 3000 + 1500, y] } });
  assert.ok(f.execute({ name: "script", args: { commands: cmds }, actor: "human", apply: true }).ok); f.execute({ name: "drawing_setup", args: { paper: "A3" }, actor: "human", apply: true });
  const n = CD_KINDS.finishes.pages(f.model); assert.equal(n, 1, "40 rooms fit one page"); let seen = 0;
  for (let p = 1; p <= n; p++) { const sh = f.execute({ name: "sheet", args: { kind: "finishes", page: p }, actor: "human", apply: true }).data.id; const svg = f.execute({ name: "drawing", args: { sheet: sh, format: "svg" }, actor: "human" }).data.svg; seen += (svg.match(/>R\d+-\d+</g) || []).length; }
  assert.equal(seen, 40, "all 40 rooms appear on the A3 sheet (before the fix only 33 did)"); }

// the checker catches real faults
const bad = { w: 841, h: 594, paper: "A1", scale: 75, nts: false, number: { container: "X-Y-ZZ-ZZ-DR-A-0001", shown: "A/5609999999999999" }, items: [{ t: "text", at: [10, 10], text: "tiny", h: 1.2 }, { t: "line", p: [[0, 0], [900, 0]], w: 0.3 }], qa: null };
const r = checkSheet(bad, { register: [], sheets: [] }, b.model, { id: "X", kind: "plan" }); const checks = new Set(r.errors.map((e) => e.check));
for (const c of ["lettering", "bounds", "numbering", "north"]) assert.ok(checks.has(c), `checker reports ${c}`); assert.ok(r.warnings.some((w) => w.check === "scale") && r.warnings.some((w) => w.check === "line_widths"));

// submission: UP 2026 rules are enforced, then met
ok(ex("drawing_pack", { pack: "submission" })); assert.equal(b.extra.docs.submission, "up-2026");
let sub = ok(rd("standards_check", {})); assert.ok(sub.results.some((x) => x.errors.some((e) => e.check === "submission_ltp")), "LTP signature required");
ok(ex("drawing_setup", { ltp: { name: "Ar. Test", reg_no: "CA/2020/00000" }, plot: [[-3000, -6000], [16500, -6000], [16500, 15000], [-3000, 15000]], setbacks: { front: 6000, rear: 3000, side1: 3000, side2: 3000 }, permissible: { far: 2.5, coverage: 60, height: 15 }, road: "18 m road" }));
sub = ok(rd("standards_check", {})); assert.equal(sub.errors, 0, JSON.stringify(sub.results.filter((x) => x.errors.length).slice(0, 2)));
const site = b.extra.docs.sheets.find((s) => s.kind === "sub_site"); const ssvg = ok(rd("drawing", { sheet: site.id, format: "svg" }));
assert.match(ssvg.svg, /stroke="#1b7f3a" stroke-width="1"/, "thick green plot line"); assert.match(ssvg.svg, /AREA STATEMENT/); assert.match(ssvg.svg, /Complies/); assert.ok(ssvg.scale <= UP2026.minScale.site_small);
for (const s of b.extra.docs.sheets.filter((x) => x.kind === "sub_plans")) assert.ok(ok(rd("drawing", { sheet: s.id, format: "svg" })).scale <= 200, "submission plans not smaller than 1:200");
assert.ok(REFERENCES.some((x) => /UP Model Building Regulations 2026/.test(x.code)));

// numbering: IS/NBC numbers never show float noise; US NCS shows discipline-type-sequence
const h = installCore(new Bus()); h.execute({ name: "script", args: { commands: SAMPLE_HOUSE }, actor: "human", apply: true });
h.execute({ name: "drawing_setup", args: { standard: "us-ncs" }, actor: "human", apply: true }); const cov = h.execute({ name: "sheet", args: { kind: "general_notes" }, actor: "human", apply: true });
assert.equal(cov.data.number.shown, "G-001"); assert.equal(CD_KINDS.general_notes.ncs, 0);
{ // US NCS numbers are unique across kinds that share a discipline and sheet-type digit (Codex P2 on #27)
  h.execute({ name: "drawing_pack", args: { pack: "construction" }, actor: "human", apply: true }); const nums = h.extra.docs.sheets.filter((q) => CD_KINDS[q.kind]).map((q) => h.execute({ name: "drawing", args: { sheet: q.id, format: "svg" }, actor: "human" }).data.number.shown);
  assert.equal(new Set(nums).size, nums.length, `NCS numbers unique: ${nums.join(" ")}`); assert.ok(nums.includes("G-001") && nums.includes("G-002")); }
{ // the submission street side follows drawing_setup.front (Codex P2 on #27)
  ok(ex("drawing_setup", { front: "east", setbacks: { front: 6000, rear: 3000, side1: 1500, side2: 1500 } })); const e = ok(rd("drawing", { sheet: site.id, format: "svg" })).svg;
  const items = drawSubSite(b.model, { kind: "sub_site" }, { x0: 30, y0: 22, x1: 640, y1: 572 }, b.extra.docs).items; const inDrawing = (i) => i.p.every((q) => q[0] < 640 - 178); const road = items.filter((i) => i.layer === "G-SUB-STREET" && i.t === "line" && inDrawing(i)), plotL = items.filter((i) => i.layer === "G-SUB-PLOT" && inDrawing(i)); // the side column holds the legend
  const plotX1 = Math.max(...plotL.flatMap((i) => i.p.map((q) => q[0]))); assert.ok(road.length && road.every((i) => Math.abs(i.p[0][0] - i.p[1][0]) < 1e-6 && i.p[0][0] > plotX1), "front east: road runs north-south, east of the plot");
  const front = items.filter((i) => i.t === "text" && /^FRONT /.test(i.text)); assert.ok(front.length && front.every((i) => i.at[0] > plotX1 - 40 && i.at[0] < 640 - 178), "front setback dimension on the east edge"); const sub2 = ok(rd("standards_check", {})); assert.equal(sub2.errors, 0); }
console.log(`cd OK: ${b.extra.docs.sheets.length} sheets (${pack.added.length} construction), ${chk.warnings} warnings, standards check clean; submission set clean`);

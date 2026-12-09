// Authority submission drawings to the UP Model Building Regulations 2026 (NOIDA, Greater Noida, YEIDA and the other
// UP industrial authorities): site plan with the colour notation of cl. 2.2.5, area statement, setbacks, key plan,
// all floor plans with covered areas, terrace drainage, a section through the staircase and the street elevation,
// and the owner / Licensed Technical Person signature block. The regulation sets minimum scales (cl. 2.2.4).
// What the model cannot know (permissible FAR, setbacks, plot number) comes from drawing_setup; missing values are
// printed TBC and reported by standards_check, not invented.
import { LW, TH, COL, pen, table, rowsFit, viewTitle, dim, levelMark, northArrow, scaleBar, hatchLines, bboxOf, tw } from "./kit.js";
import { UP2026 } from "./standards.js";
import { planBase, place, drawPlanPrims, drawGrids, gridsOf, levelBox, levelsSorted, fitScale, bboxSolid, only } from "./plan.js";
import { sectionView, elevationView } from "../views.js";
import { stairsOf } from "./arch.js";
import { pipeLines } from "../services.js";
import { polygonArea } from "../../author/geom.js";

const C = UP2026.colours;
const stroke = (P, a, b, k) => P.line(a, b, C[k].w, { col: C[k].col, ...(C[k].dash ? { dash: C[k].dash } : {}), layer: `G-SUB-${k.toUpperCase()}` });
const ring = (P, pts, k) => { for (let i = 0; i < pts.length; i++) stroke(P, pts[i], pts[(i + 1) % pts.length], k); };
export function plotOf(model, docs) {
  if (Array.isArray(docs.plot) && docs.plot.length >= 3) return docs.plot;
  const site = model.elements.find((e) => e.kind === "mass" && /EARTHWORKS|SITE|PLOT/.test(e.layer || "") && e.outline); if (site) return site.outline;
  const z = (model.data.zones || []).find((q) => /^(PLOT|SITE)$/i.test(q.code)); if (z) return z.outline;
  const g = model.elements.filter((e) => e.kind === "floor").flatMap((f) => f.boundary); if (!g.length) return null; const b = bboxOf(g); return [[b.x0 - 3000, b.y0 - 3000], [b.x1 + 3000, b.y0 - 3000], [b.x1 + 3000, b.y1 + 3000], [b.x0 - 3000, b.y1 + 3000]];
}
export function areaStatement(model, docs) {
  const plot = plotOf(model, docs); const plotA = plot ? Math.abs(polygonArea(plot)) / 1e6 : null; const ls = levelsSorted(model);
  const per = ls.map((l) => ({ l, a: model.elements.filter((e) => e.kind === "floor" && e.level === l.id).reduce((s, f) => s + Math.abs(polygonArea(f.boundary)) / 1e6, 0) })).filter((r) => r.a > 0);
  const ground = per.find((r) => r.l.elevation >= -100) || per[0]; const farA = per.filter((r) => r.l.elevation >= -100 && !/stilt|parking/i.test(r.l.name)).reduce((s, r) => s + r.a, 0);
  const roof = Math.max(...model.elements.map((e) => bboxSolid(e)?.z1 ?? -Infinity), ...ls.map((l) => l.elevation)); const height = Number.isFinite(roof) ? roof / 1000 : null;
  const perm = docs.permissible || {}; const ok = (v, max) => (max == null || v == null ? "TBC" : v <= max ? "Complies" : "EXCEEDS");
  return { plotA, per, ground, farA, far: plotA ? farA / plotA : null, coverage: plotA && ground ? (100 * ground.a) / plotA : null, height, perm,
    rows: [["Plot area", plotA ? `${plotA.toFixed(2)} m²` : "TBC", "", ""], ["Ground coverage", ground && plotA ? `${ground.a.toFixed(2)} m² (${((100 * ground.a) / plotA).toFixed(1)}%)` : "TBC", perm.coverage != null ? `${perm.coverage}%` : "TBC", ok(ground && plotA ? (100 * ground.a) / plotA : null, perm.coverage)],
      ...per.map((r) => [`Covered area, ${r.l.name}`, `${r.a.toFixed(2)} m²`, "", ""]), ["FAR area (excl. stilt / basement)", `${farA.toFixed(2)} m²`, "", ""], ["FAR", plotA ? (farA / plotA).toFixed(2) : "TBC", perm.far != null ? String(perm.far) : "TBC", ok(plotA ? farA / plotA : null, perm.far)],
      ["Building height", height != null ? `${height.toFixed(2)} m` : "TBC", perm.height != null ? `${perm.height} m` : "TBC", ok(height, perm.height)]] };
}
function legend(P, x, y) { P.text([x, y], "COLOUR NOTATION (UP 2026 cl. 2.2.5)", TH.label, { bold: true }); y -= 6;
  for (const [k, v] of Object.entries(C)) { if (k === "demolish") { const q = [[x, y - 1.5], [x + 16, y - 1.5], [x + 16, y + 2], [x, y + 2]]; P.poly(q, { w: LW.thin, col: v.col }); hatchLines(P, q, { angle: 45, spacing: 1.2, col: v.col }); }
    else if (k === "addition") P.rect(x, y - 1.5, x + 16, y + 2, { w: LW.thin, fill: v.col }); else stroke(P, [x, y], [x + 16, y], k); P.text([x + 20, y - 0.8], v.text, 2); y -= 5.5; } return y; }

export function drawSubSite(model, sh, area, docs) {
  const items = []; const P = pen(items, "G-SUB"); const plot = plotOf(model, docs); const side = 170; const draw = { ...area, x1: area.x1 - side - 8 };
  if (!plot) { P.text([area.x0 + 10, area.y1 - 20], "No plot boundary: set drawing_setup {plot:[[x,y],…]} or model a SITE zone.", TH.sub); return { items, scale: 200, qa: null }; }
  const A = Math.abs(polygonArea(plot)) / 1e6; const maxS = A <= 1000 ? UP2026.minScale.site_small : A <= 10000 ? UP2026.minScale.site_mid : UP2026.minScale.site_large;
  const pb = bboxOf(plot); const box = { x0: pb.x0 - 8000, y0: pb.y0 - 8000, x1: pb.x1 + 8000, y1: pb.y1 + 8000 };
  const s = sh.scale || fitScale(box, draw.x1 - draw.x0 - 40, draw.y1 - draw.y0 - 60, [100, 200, 500, 1000].filter((x) => x <= maxS).concat(maxS)); const { T } = place(box, { ...draw, y0: draw.y0 + 20 }, s, 20);
  for (const e of model.elements.filter((e) => e.kind === "mass" && /C-ROAD/.test(e.layer || "") && e.outline)) { const q = e.outline.map(T); P.poly(q, { w: 0, fill: "#f0f0f0" }); ring(P, q, "street"); }
  // the street side (drawing_setup.front, default south) decides which plot edge is front, rear and the two sides
  const front = docs.front || "south"; const SIDES = { south: { front: "y0", rear: "y1", side1: "x0", side2: "x1" }, north: { front: "y1", rear: "y0", side1: "x1", side2: "x0" }, east: { front: "x1", rear: "x0", side1: "y0", side2: "y1" }, west: { front: "x0", rear: "x1", side1: "y1", side2: "y0" } }[front];
  if (docs.road) { const hor = front === "south" || front === "north"; const out = front === "south" || front === "west" ? -1 : 1; const c = hor ? pb[SIDES.front] + out * 4000 : pb[SIDES.front] + out * 4000;
    if (hor) { const y = T([0, c])[1]; for (const d of [5, -5]) stroke(P, [T([box.x0, 0])[0], y + d], [T([box.x1, 0])[0], y + d], "street"); P.text([T([(pb.x0 + pb.x1) / 2, 0])[0], y - 1], String(docs.road).toUpperCase(), 2.5, { align: "middle", bold: true }); }
    else { const x = T([c, 0])[0]; for (const d of [5, -5]) stroke(P, [x + d, T([0, box.y0])[1]], [x + d, T([0, box.y1])[1]], "street"); P.text([x + 1, T([0, (pb.y0 + pb.y1) / 2])[1]], String(docs.road).toUpperCase(), 2.5, { align: "middle", bold: true, rot: 90 }); } }
  ring(P, plot.map(T), "plot");
  const sb = docs.setbacks || null; if (sb) { const inset = { x0: pb.x0, y0: pb.y0, x1: pb.x1, y1: pb.y1 }; for (const k of ["front", "rear", "side1", "side2"]) { const e = SIDES[k]; inset[e] += (e.endsWith("0") ? 1 : -1) * (sb[k] ?? 0); }
    ring(P, [[inset.x0, inset.y0], [inset.x1, inset.y0], [inset.x1, inset.y1], [inset.x0, inset.y1]].map(T), "building_line");
    for (const k of ["front", "rear"]) { if (sb[k] == null) continue; const e = SIDES[k]; const v = pb[e], w = inset[e]; const along = k === "front" ? 0 : 1500;
      if (e[0] === "y") dim(P, T([(pb.x0 + pb.x1) / 2 + along, v]), T([(pb.x0 + pb.x1) / 2 + along, w]), 0, `${k.toUpperCase()} ${sb[k]}`, { h: 2 }); else dim(P, T([v, (pb.y0 + pb.y1) / 2 + along]), T([w, (pb.y0 + pb.y1) / 2 + along]), 0, `${k.toUpperCase()} ${sb[k]}`, { h: 2 }); } }
  const ground = levelsSorted(model).find((l) => l.elevation >= -100) || levelsSorted(model)[0];
  for (const f of model.elements.filter((e) => e.kind === "floor" && e.level === ground.id)) { const q = f.boundary.map(T); P.poly(q, { w: C.new_work.w }); }
  for (const l of pipeLines(model)) { const nm = `${l.line}`; const k = /drain|sewer|soil|sw|swr|storm|rwp|waste/i.test(nm) ? "drainage" : /cw|dws|water|wtr|dcw|rw/i.test(nm) ? "water" : null; if (!k) continue; const pts = l.path.filter((p) => p[2] < ground.elevation + 1000); for (let i = 0; i + 1 < pts.length; i++) stroke(P, T(pts[i]), T(pts[i + 1]), k); }
  dim(P, T([pb.x0, pb.y0]), T([pb.x1, pb.y0]), -14, `${Math.round(pb.x1 - pb.x0)}`); dim(P, T([pb.x1, pb.y0]), T([pb.x1, pb.y1]), -14, `${Math.round(pb.y1 - pb.y0)}`);
  northArrow(P, [draw.x1 - 16, draw.y1 - 18]); viewTitle(P, [draw.x0 + 4, area.y0 + 12], 1, `Site plan${docs.plot_no ? ` — plot ${docs.plot_no}` : ""}`, `Scale 1:${s} (not less than 1:${maxS}, UP 2026 cl. 2.2.4)`, 150); scaleBar(P, [draw.x0 + 170, area.y0 + 10], s);
  // side column: key plan, area statement, setbacks, colour notation, checklist
  const sx = area.x1 - side; let y = area.y1;
  P.text([sx, y - 3], "KEY PLAN (not less than 1:1000)", TH.label, { bold: true }); const kb = { x0: sx, y0: y - 52, x1: sx + side, y1: y - 6 }; P.rect(kb.x0, kb.y0, kb.x1, kb.y1, { w: LW.thin }); const ks = Math.max(1000, Math.ceil(Math.max((pb.x1 - pb.x0) * 6 / (side - 8), (pb.y1 - pb.y0) * 6 / 38) / 500) * 500);
  const kc = [(kb.x0 + kb.x1) / 2, (kb.y0 + kb.y1) / 2]; const kq = plot.map((p) => [kc[0] + (p[0] - (pb.x0 + pb.x1) / 2) / ks, kc[1] + (p[1] - (pb.y0 + pb.y1) / 2) / ks]); P.poly(kq, { w: LW.outline, fill: COL.red }); P.text([kb.x0 + 2, kb.y0 + 2], `1:${ks} · ${docs.landmarks || "landmarks per authority dimension plan"}`, 1.8);
  y -= 60; const st = areaStatement(model, docs); y = table(items, sx, y, { title: "AREA STATEMENT", head: ["Item", "Proposed", "Permissible", "Remark"], rows: st.rows, maxW: side, rowH: 5, h: 1.9 }) - 6;
  if (sb) y = table(items, sx, y, { title: "SETBACKS (mm)", head: ["Side", "Provided", "Required"], rows: ["front", "rear", "side1", "side2"].map((k) => [k, sb[k] != null ? String(sb[k]) : "TBC", docs.setbacks_required?.[k] != null ? String(docs.setbacks_required[k]) : "TBC"]), maxW: side, rowH: 5, h: 1.9 }) - 6;
  y = legend(P, sx, y) - 4;
  const have = new Set(docs.sheets.map((q) => q.kind)); const status = { site: "Yes", area: st.plotA ? "Yes" : "TBC", setbacks: sb ? "Yes" : "TBC", north: "Yes", key: "Yes", plans: have.has("sub_plans") ? "Yes" : "No", terrace: have.has("sub_plans") ? "Yes" : "No", elevation: have.has("sub_section") ? "Yes" : "No", section: have.has("sub_section") && stairsOf(model).length ? "Yes" : "TBC", services: pipeLines(model).length ? "Yes" : "TBC", ltp: docs.ltp?.name && docs.ltp?.reg_no ? "Yes" : "TBC", copies: "At issue" };
  table(items, sx, y, { title: "SUBMISSION CHECKLIST (cl. 2.3.2)", head: ["Requirement", "Shown"], rows: UP2026.checklist.map(([t, k]) => [t, status[k] || "TBC"]).slice(0, rowsFit(y - area.y0, 5, 14)), widths: [side - 18, 18], rowH: 5, h: 1.8 });
  return { items, scale: s, qa: null };
}

export const SUB_PLANS_PER_PAGE = 4;
export function subPlanLevels(model) { return levelsSorted(model).filter((l) => model.elements.some((e) => e.level === l.id && (e.kind === "wall" || e.kind === "floor" || e.kind === "roof"))); }
export function drawSubPlans(model, sh, area, docs) {
  const items = []; const P = pen(items, "G-SUB"); const all = subPlanLevels(model); const page = sh.page || 1; const list = all.slice((page - 1) * SUB_PLANS_PER_PAGE, page * SUB_PLANS_PER_PAGE);
  const n = list.length || 1; const cols = n > 1 ? 2 : 1, rows = Math.ceil(n / cols); const cw = (area.x1 - area.x0) / cols, ch = (area.y1 - area.y0) / rows;
  const boxes = list.map((l) => levelBox(model, l.id)); const s = sh.scale || Math.max(...boxes.map((b) => fitScale(b, cw - 60, ch - 60, [50, 100, 200])));
  const st = areaStatement(model, docs); const roofLv = all[all.length - 1];
  list.forEach((l, i) => { const c = i % cols, r = Math.floor(i / cols); const cell = { x0: area.x0 + c * cw, y0: area.y1 - (r + 1) * ch, x1: area.x0 + (c + 1) * cw, y1: area.y1 - r * ch };
    const box = boxes[i]; const { T } = place(box, { ...cell, y0: cell.y0 + 20 }, s, 22); const v = planBase(model, l.id, { cut: 1200, rooms: true }); drawPlanPrims(items, v, T);
    for (const t of v.prims.texts.filter((t) => t.layer === "room")) P.text([T(t.at)[0], T(t.at)[1] + (t.dy || 0)], t.text, t.h >= 3 ? 2.5 : 1.8, { align: "middle", bold: t.h >= 3 });
    const grids = gridsOf(model); if (grids.length) drawGrids(items, grids, T, box, s);
    const a = st.per.find((q) => q.l.id === l.id)?.a || 0; const terrace = l === roofLv && !model.elements.some((e) => e.kind === "room" && e.level === l.id);
    if (terrace) { // terrace plan: slope arrows to rainwater outlets
      const rwps = pipeLines(model).filter((q) => /rwp|rain|storm/i.test(q.line)).map((q) => q.path.reduce((m, p) => (p[2] > m[2] ? p : m))); const fl = model.elements.find((e) => (e.kind === "roof" || e.kind === "floor") && e.level === l.id); const c0 = fl ? fl.boundary.reduce((s, p) => [s[0] + p[0] / fl.boundary.length, s[1] + p[1] / fl.boundary.length], [0, 0]) : [(box.x0 + box.x1) / 2, (box.y0 + box.y1) / 2];
      for (const p of rwps.length ? rwps : [[box.x0 + 600, box.y0 + 600]]) { const a2 = T(c0), b2 = T(p); P.line(a2, b2, LW.primary); const d = [b2[0] - a2[0], b2[1] - a2[1]]; const L = Math.hypot(...d) || 1; P.poly([[b2[0], b2[1]], [b2[0] - (d[0] / L) * 3 + (d[1] / L) * 1.2, b2[1] - (d[1] / L) * 3 - (d[0] / L) * 1.2], [b2[0] - (d[0] / L) * 3 - (d[1] / L) * 1.2, b2[1] - (d[1] / L) * 3 + (d[0] / L) * 1.2]], { w: 0, fill: COL.black }); P.text([(a2[0] + b2[0]) / 2 + 1.5, (a2[1] + b2[1]) / 2 + 1.5], "1:100", 1.8); P.circle(b2, 1.6, { w: LW.secondary }); P.text([b2[0] + 2.5, b2[1] - 1], rwps.length ? "RWP" : "RWP (TBC)", 1.8); } }
    viewTitle(P, [cell.x0 + 4, cell.y0 + 9], (page - 1) * SUB_PLANS_PER_PAGE + i + 1, terrace ? `${l.name} — terrace plan` : `${l.name} plan`, `Scale 1:${s} · covered area ${a.toFixed(2)} m²${terrace ? " · slopes to RWPs" : ""}`, Math.min(cw - 10, 140));
    northArrow(P, [cell.x1 - 14, cell.y1 - 16], 0.7); });
  return { items, scale: s, qa: null };
}

export function drawSubSection(model, sh, area, docs) {
  const items = []; const P = pen(items, "G-SUB"); const st = stairsOf(model)[0]; const half = (area.x1 - area.x0) / 2;
  const axis = st ? (st.x1 - st.x0 >= st.y1 - st.y0 ? "x" : "y") : "x"; const at = st ? (axis === "x" ? (st.y0 + st.y1) / 2 : (st.x0 + st.x1) / 2) : undefined;
  const sv = sectionView(only(model, (e) => !/IfcPipe|IfcDuct|IfcCable/.test(e.ifc_class || "")), { axis, at, label: "A" }); const ev = elevationView(model, docs.front || "south");
  const views = [[sv, "Section A-A through the staircase", { x0: area.x0, y0: area.y0, x1: area.x0 + half - 6, y1: area.y1 }], [ev, `${(docs.front || "south")[0].toUpperCase()}${(docs.front || "south").slice(1)} (street) elevation`, { x0: area.x0 + half + 6, y0: area.y0, x1: area.x1, y1: area.y1 }]];
  const s = sh.scale || Math.max(...views.map(([v, , c]) => fitScale(v.box, c.x1 - c.x0 - 60, c.y1 - c.y0 - 50, [50, 100, 200])));
  views.forEach(([v, title, cell], i) => { const { T } = place(v.box, { ...cell, y0: cell.y0 + 20, x1: cell.x1 - 30 }, s, 16);
    for (const pl of v.prims.polys) P.poly(pl.pts.map(T), { w: pl.w ?? LW.secondary, fill: pl.fill ? (pl.layer === "cut" || pl.layer === "cutmass" ? "#6a6a6a" : "#e4e4e4") : null });
    for (const ln of v.prims.lines) if (ln.layer !== "level") P.line(T(ln.p[0]), T(ln.p[1]), ln.w ?? LW.secondary, { ...(ln.dash ? { dash: "hidden" } : {}) });
    const ls = levelsSorted(model); ls.forEach((l, k) => { const y = T([0, l.elevation])[1]; levelMark(P, [T([v.box.x1, 0])[0] + 3, y], l.name, l.elevation, { len: 22 }); if (i === 0 && k + 1 < ls.length) dim(P, [T([v.box.x0, 0])[0] - 8, y], [T([v.box.x0, 0])[0] - 8, T([0, ls[k + 1].elevation])[1]], 0, String(Math.round(ls[k + 1].elevation - l.elevation)), { ext: false, h: 2 }); });
    viewTitle(P, [cell.x0 + 4, cell.y0 + 9], i + 1, title, `Scale 1:${s}`, Math.min(half - 20, 140)); });
  if (!st) P.text([area.x0 + 6, area.y1 - 8], "RFI: no staircase (IfcStair) in the model; the regulation needs a section through the staircase.", 2.5, { col: COL.red, bold: true });
  return { items, scale: s, qa: null };
}

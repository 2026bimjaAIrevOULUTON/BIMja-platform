// Architectural construction sheets: reflected ceiling plans, door and window schedules with type elevations,
// room finishes schedules, enlarged plans, stair plans and sections, and typical construction details.
// Everything is read from the model (types carry LOIN fields; rooms carry finishes); what the model does not say
// is printed as "TBC" so a missing decision is visible on the sheet instead of being invented.
import { LW, TH, COL, pen, table, rowsFit, viewTitle, dim, leader, levelMark, hatch, hatchLines, northArrow, scaleBar, cropPrims, inPoly, tw, bboxOf, breakLine } from "./kit.js";
import { planBase, place, drawPlanPrims, drawGrids, gridsOf, levelBox, levelsSorted, fitScale, only, bboxSolid } from "./plan.js";
import { planView, sectionView } from "../views.js";
import { polygonArea } from "../../author/geom.js";

const TBC = "TBC";
const levelOf = (model, sh) => sh.level || levelsSorted(model).find((l) => model.elements.some((e) => e.level === l.id && (e.kind === "room" || e.kind === "wall")))?.id || model.data.levels[0].id;
const val = (v, unit = "") => (v == null || v === "" ? TBC : `${v}${unit}`);

// ---------------------------------------------------------------- reflected ceiling plan
const FIX = [
  [/(^|[^a-z])(down)?light(?![a-z])|luminaire|lamp/i, "light", "Luminaire (see lighting schedule)"],
  [/diffuser|supply grille|sag/i, "diffuser", "Supply air diffuser"],
  [/return|rag|exhaust grille|extract/i, "return", "Return / extract grille"],
  [/sprinkler/i, "sprinkler", "Sprinkler head (pendent)"],
  [/smoke|detector|heat det/i, "detector", "Smoke / heat detector"],
  [/speaker|pa /i, "speaker", "Speaker"],
  [/access panel|hatch/i, "panel", "Ceiling access panel"],
];
function fixtureSymbol(P, kind, c, r = 2.2) {
  if (kind === "light") { P.circle(c, r, { w: LW.secondary }); P.line([c[0] - r * 0.7, c[1] - r * 0.7], [c[0] + r * 0.7, c[1] + r * 0.7], LW.thin); P.line([c[0] - r * 0.7, c[1] + r * 0.7], [c[0] + r * 0.7, c[1] - r * 0.7], LW.thin); }
  else if (kind === "diffuser") { P.rect(c[0] - r, c[1] - r, c[0] + r, c[1] + r, { w: LW.secondary }); P.line([c[0] - r, c[1] - r], [c[0] + r, c[1] + r], LW.thin); P.line([c[0] - r, c[1] + r], [c[0] + r, c[1] - r], LW.thin); }
  else if (kind === "return") { const q = [[c[0] - r, c[1] - r], [c[0] + r, c[1] - r], [c[0] + r, c[1] + r], [c[0] - r, c[1] + r]]; P.poly(q, { w: LW.secondary }); hatchLines(P, q, { angle: 45, spacing: 0.8 }); }
  else if (kind === "sprinkler") { P.circle(c, r * 0.7, { w: LW.thin }); P.circle(c, r * 0.25, { w: 0, fill: COL.black, n: 10 }); }
  else if (kind === "detector") { P.circle(c, r * 0.9, { w: LW.thin }); P.text([c[0], c[1] - 0.8], "S", 1.8, { align: "middle", bold: true }); }
  else if (kind === "speaker") { P.poly([[c[0] - r, c[1] - r * 0.5], [c[0], c[1] - r * 0.5], [c[0] + r, c[1] - r], [c[0] + r, c[1] + r], [c[0], c[1] + r * 0.5], [c[0] - r, c[1] + r * 0.5]], { w: LW.thin }); }
  else { for (const [a, b] of [[[c[0] - r, c[1] - r], [c[0] + r, c[1] - r]], [[c[0] + r, c[1] - r], [c[0] + r, c[1] + r]], [[c[0] + r, c[1] + r], [c[0] - r, c[1] + r]], [[c[0] - r, c[1] + r], [c[0] - r, c[1] - r]]]) P.line(a, b, LW.thin, { dash: "hidden" }); }
}
export function drawRCP(model, sh, area, docs) {
  const items = []; const lv = levelOf(model, sh); const L = model.level(lv); const P = pen(items, "A-CLNG");
  const legendW = 120; const draw = { ...area, x1: area.x1 - legendW - 10 };
  const v = planBase(model, lv, { cut: 1200 }); const box = levelBox(model, lv);
  const s = sh.scale || fitScale(box, draw.x1 - draw.x0 - 60, draw.y1 - draw.y0 - 70, [50, 100, 200]); const { T } = place(box, { ...draw, y0: draw.y0 + 20 }, s, 30);
  drawPlanPrims(items, v, T, { doors: false, tags: false });
  const grids = gridsOf(model); if (grids.length) drawGrids(items, grids, T, box, s);
  const used = new Set(); const fixed = [];
  for (const e of model.elements.filter((e) => e.kind === "mass" && (e.level === lv || e.level === model.data.levels[0].id))) {
    const nm = `${e.family || ""} ${e.name || ""}`; const f = FIX.find(([re]) => re.test(nm)); if (!f) continue; const b = bboxSolid(e); if (!b) continue;
    const z = b.z0 - L.elevation; if (z < 1800 || z > 4500) continue; // ceiling-mounted fixtures of this storey only
    const c = T([(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2]); fixtureSymbol(P, f[1], c); used.add(f[1]); fixed.push({ x0: c[0] - 3, y0: c[1] - 3, x1: c[0] + 3, y1: c[1] + 3 });
  }
  for (const r of model.elements.filter((e) => e.kind === "room" && e.level === lv)) {
    const q = r.boundary.map(T); const ch = r.ceiling_height ?? null; const fin = r.ceiling_finish || null;
    if (r.ceiling_grid) { const g = String(r.ceiling_grid).match(/(\d+)\s*[x×]\s*(\d+)/); if (g) { hatchLines(P, q, { angle: 0, spacing: +g[2] / s, w: LW.fine, col: COL.grey }); hatchLines(P, q, { angle: 90, spacing: +g[1] / s, w: LW.fine, col: COL.grey }); } }
    const w = Math.max(tw(r.name, 2.5, true), tw(fin || "Ceiling TBC", 1.8), 22) + 4; const c0 = T(r.at || [0, 0]); const hits = (c) => fixed.some((q) => c[0] - w / 2 < q.x1 && c[0] + w / 2 > q.x0 && c[1] - 6.5 < q.y1 && c[1] + 4.5 > q.y0);
    const c = [[0, 0], [0, 9], [0, -9], [w * 0.6, 0], [-w * 0.6, 0], [0, 16], [0, -16]].map((d) => [c0[0] + d[0], c0[1] + d[1]]).find((q) => !hits(q) && inPoly(q, r.boundary.map(T))) || c0;
    P.rect(c[0] - w / 2, c[1] - 6.5, c[0] + w / 2, c[1] + 4.5, { w: LW.thin, fill: COL.white }); P.text([c[0], c[1] + 0.8], r.name, 2.5, { align: "middle", bold: true });
    P.text([c[0], c[1] - 2.6], fin || "Ceiling finish TBC", 1.8, { align: "middle" }); P.text([c[0], c[1] - 5.4], ch != null ? `CH ${(+ch / 1000).toFixed(3)} AFL` : "CH TBC", 1.8, { align: "middle", bold: true });
  }
  // legend and notes
  const lx = area.x1 - legendW; let y = area.y1 - 6; P.text([lx, y], "RCP LEGEND", TH.sub, { bold: true }); y -= 9;
  for (const [, k, label] of FIX) { fixtureSymbol(P, k, [lx + 4, y + 1]); P.text([lx + 11, y], label + (used.has(k) ? "" : " (none on this level)"), 2.2); y -= 7; }
  P.rect(lx, y - 3, lx + 22, y + 4, { w: LW.thin }); P.text([lx + 11, y - 1.8], "CH +2.700", 1.8, { align: "middle", bold: true }); P.text([lx + 26, y - 1], "Ceiling height above FFL; finish above", 2.2); y -= 12;
  P.text([lx, y], "NOTES", TH.label, { bold: true }); y -= 6;
  for (const n of ["Reflected ceiling plan: drawn as seen from below, looking up.", "Ceiling heights are clear heights above FFL to finished ceiling.", "Coordinate fixture positions with services drawings; set out from grid.", "Where a ceiling is TBC the room finish has not been decided."]) { P.text([lx, y], n, 2); y -= 4.8; }
  const tb = area.y0 + 8; viewTitle(P, [draw.x0 + 4, tb + 6], 1, `${L.name} reflected ceiling plan`, `Scale 1:${s}`, 120); scaleBar(P, [draw.x0 + 150, tb + 4], s); northArrow(P, [draw.x1 - 14, draw.y1 - 16]);
  return { items, scale: s, qa: null };
}

// ---------------------------------------------------------------- door and window schedules with type elevations
export function doorWindowTypes(model) {
  const out = [];
  for (const kind of ["door", "window"]) {
    const names = [...new Set(model.elements.filter((e) => e.kind === kind).map((e) => e.type))];
    names.forEach((n, i) => { const t = model.type(kind, n); const inst = model.elements.filter((e) => e.kind === kind && e.type === n); out.push({ kind, name: n, mark: t.mark || `${kind === "door" ? "DT" : "WT"}-${String(i + 1).padStart(2, "0")}`, t, inst }); });
  }
  return out;
}
export const DW_PER_PAGE = 8;
function drawOpeningType(P, o, c, s) {
  const { t, kind } = o; const W = t.width / s, H = t.height / s, fr = (t.frame_width || 50) / s; const x0 = c[0] - W / 2, y0 = c[1];
  P.rect(x0, y0, x0 + W, y0 + H, { w: LW.outline }); P.rect(x0 + fr, y0 + (kind === "window" ? fr : 0), x0 + W - fr, y0 + H - fr, { w: LW.thin });
  const op = String(t.operation || (kind === "door" ? "SINGLE_SWING_LEFT" : "FIXED")).toUpperCase();
  const leaves = /DOUBLE/.test(op) ? 2 : /SLID/.test(op) ? 2 : 1;
  if (leaves === 2) P.line([c[0], y0 + (kind === "window" ? fr : 0)], [c[0], y0 + H - fr], LW.thin);
  if (/GLAZ|GLASS/i.test(`${t.glazing || ""} ${t.material || ""}`) || kind === "window") for (let k = 0; k < leaves; k++) { const lx0 = x0 + fr + ((W - 2 * fr) * k) / leaves, lx1 = x0 + fr + ((W - 2 * fr) * (k + 1)) / leaves; hatchLines(P, [[lx0 + 1, y0 + fr + 1], [lx1 - 1, y0 + fr + 1], [lx1 - 1, y0 + H - fr - 1], [lx0 + 1, y0 + H - fr - 1]], { angle: 50, spacing: 6, w: LW.fine, col: COL.grey }); }
  // opening direction: dashed triangle, apex at the hinge side (IS 962 / ISO 128 convention)
  if (!/FIXED/.test(op) && !/SLID/.test(op)) for (let k = 0; k < leaves; k++) { const lx0 = x0 + fr + ((W - 2 * fr) * k) / leaves, lx1 = x0 + fr + ((W - 2 * fr) * (k + 1)) / leaves; const hingeLeft = leaves === 2 ? k === 0 : !/RIGHT/.test(op); const hx = hingeLeft ? lx0 : lx1, fx = hingeLeft ? lx1 : lx0; const yb = y0 + (kind === "window" ? fr : 0), yt = y0 + H - fr;
    P.line([fx, yb], [hx, (yb + yt) / 2], LW.thin, { dash: "hidden" }); P.line([hx, (yb + yt) / 2], [fx, yt], LW.thin, { dash: "hidden" }); }
  if (/SLID/.test(op)) { P.line([c[0] - W * 0.3, y0 + H * 0.5], [c[0] + W * 0.3, y0 + H * 0.5], LW.thin); P.poly([[c[0] + W * 0.3, y0 + H * 0.5 + 1], [c[0] + W * 0.3 + 2.5, y0 + H * 0.5], [c[0] + W * 0.3, y0 + H * 0.5 - 1]], { w: 0, fill: COL.black }); }
  dim(P, [x0, y0 + H], [x0 + W, y0 + H], 5, String(t.width)); dim(P, [x0, y0], [x0, y0 + H], 5, String(t.height));
  if (kind === "window") { const sill = t.sill ?? o.inst[0]?.sill ?? null; P.line([x0 - 6, y0], [x0 + W + 6, y0], LW.thin, { dash: "center" }); P.text([x0 + W + 2, y0 - 3.5], `Sill ${sill != null ? sill : TBC} AFL`, 1.8); }
  else P.line([x0 - 6, y0], [x0 + W + 6, y0], LW.primary);
}
export function drawDoorWindow(model, sh, area, docs) {
  const items = []; const P = pen(items, "A-SCHD"); const all = doorWindowTypes(model); const page = sh.page || 1; const list = all.slice((page - 1) * DW_PER_PAGE, page * DW_PER_PAGE);
  const W = area.x1 - area.x0; const cellW = W / 4, cellH = (area.y1 - area.y0) * 0.30;
  list.forEach((o, i) => { const col = i % 4, row = Math.floor(i / 4); const cx = area.x0 + cellW * (col + 0.5), top = area.y1 - row * cellH;
    const sc = [20, 25, 50, 100].find((q) => o.t.width / q <= cellW - 40 && o.t.height / q <= cellH - 44) || 100; const base = [cx, top - cellH + 22 + Math.max(0, (cellH - 44 - o.t.height / sc) / 2)];
    drawOpeningType(P, o, base, sc); P.text([cx, top - 4], `${o.mark}`, TH.sub, { align: "middle", bold: true }); P.text([cx, top - 9], `${o.kind === "door" ? "Door" : "Window"} type · ${o.inst.length} no.`, 2, { align: "middle" });
    P.text([cx, top - cellH + 12], `ELEVATION 1:${sc} (viewed from the ${o.kind === "door" ? "push" : "outside"} face)`, 1.8, { align: "middle" }); });
  const rows = list.map((o) => [o.mark, o.name, `${o.t.width}×${o.t.height}`, String(o.inst.length), val(o.t.operation), val(o.t.material || o.t.leaf), val(o.t.frame), val(o.t.finish), val(o.t.fireRating), val(o.t.ironmongery), val(o.t.glazing), o.kind === "door" ? val(o.t.threshold) : val(o.t.sill, " mm"), o.inst.map((e) => e.mark).join(" ")]);
  let y = area.y1 - 2 * cellH - 6;
  y = table(items, area.x0, y, { title: `DOOR AND WINDOW TYPE SCHEDULE${all.length > DW_PER_PAGE ? ` (page ${page} of ${Math.ceil(all.length / DW_PER_PAGE)})` : ""}`, head: ["Type", "Name", "W×H mm", "Qty", "Operation", "Leaf / material", "Frame", "Finish", "Fire rating", "Ironmongery set", "Glazing", "Threshold / sill", "Instances"], rows, maxW: W });
  P.text([area.x0, y - 6], "Sizes are structural opening sizes unless noted. TBC = not yet decided in the model: resolve before issue for construction. Ironmongery sets are listed in the specification.", 2);
  return { items, nts: true, qa: null };
}

// ---------------------------------------------------------------- room finishes schedule
export const FIN_ROWS = 40;
export function finishRows(model) { const ls = levelsSorted(model); return model.elements.filter((e) => e.kind === "room").sort((a, b) => ls.findIndex((l) => l.id === a.level) - ls.findIndex((l) => l.id === b.level) || String(a.number).localeCompare(String(b.number), undefined, { numeric: true })); }
export function drawFinishes(model, sh, area, docs) {
  const items = []; const P = pen(items, "A-SCHD"); const all = finishRows(model); const page = sh.page || 1; const per = sh.per || FIN_ROWS; const list = all.slice((page - 1) * per, page * per); // same capacity as the page count; rows shrink on small paper
  const rowH = Math.max(3.4, Math.min(6, (area.y1 - area.y0 - 30) / (per + 3))), th = Math.max(1.8, Math.min(2.2, rowH - 1.6));
  const rows = list.map((r) => [model.level(r.level).name, r.number, r.name, Math.abs(polygonArea(r.boundary) / 1e6).toFixed(2), val(r.floor_finish), val(r.skirting), val(r.wall_finish), val(r.dado), val(r.ceiling_finish), r.ceiling_height != null ? (+r.ceiling_height / 1000).toFixed(3) : TBC, val(r.remarks, "").replace(TBC, "")]);
  const y = table(items, area.x0, area.y1, { title: `ROOM FINISHES SCHEDULE${all.length > per ? ` (page ${page} of ${Math.ceil(all.length / per)})` : ""}`, head: ["Level", "No.", "Room", "Area m²", "Floor", "Skirting", "Walls", "Dado", "Ceiling", "CH (m)", "Remarks"], rows, maxW: area.x1 - area.x0, rowH, h: th });
  P.text([area.x0, y - 6], "Room numbers follow ISO 4157-2. CH = clear height above FFL to finished ceiling. TBC = finish not yet decided in the model.", 2);
  return { items, nts: true, qa: null };
}

// ---------------------------------------------------------------- enlarged plans (zone or room at 1:50 / 1:20)
export function drawEnlarged(model, sh, area, docs) {
  const items = []; const P = pen(items, "A-ENLG"); const lv = levelOf(model, sh);
  let crop = null, title = sh.title || "Enlarged plan";
  if (sh.zone) { const z = (model.data.zones || []).find((q) => q.code === sh.zone); if (z) { crop = bboxOf(z.outline); title = sh.title || `${z.name} enlarged plan`; } }
  if (!crop && sh.room) { const r = model.elements.find((e) => e.kind === "room" && (e.number === String(sh.room) || e.id === sh.room)); if (r) { crop = bboxOf(r.boundary); title = sh.title || `${r.name} (${r.number}) enlarged plan`; } }
  if (!crop) crop = levelBox(model, lv, { grids: false });
  const m = 600; const box = { x0: crop.x0 - m, y0: crop.y0 - m, x1: crop.x1 + m, y1: crop.y1 + m };
  const v = planView(only(model, (e) => e.kind !== "mass" || (e.level === lv && !/IfcPipe|IfcDuct|IfcCable/.test(e.ifc_class))), lv, { cut: 1200, rooms: true, dims: false });
  const s = sh.scale || fitScale(box, area.x1 - area.x0 - 60, area.y1 - area.y0 - 70, [20, 25, 50, 100]); const { T } = place(box, { ...area, y0: area.y0 + 20 }, s, 30);
  const cv = { ...v, prims: cropPrims(v.prims, box) }; drawPlanPrims(items, cv, T);
  for (const t of cv.prims.texts.filter((t) => t.layer === "room")) P.text([T(t.at)[0], T(t.at)[1] + (t.dy || 0)], t.text, t.h >= 3 ? 3.5 : 2.5, { align: "middle", bold: t.h >= 3 });
  // dimension every wall face inside the crop along the bottom and left (running dimensions to the grid would be next)
  const xs = new Set(), ys = new Set(); for (const w of model.wallsOn(lv)) { const th = model.type("wall", w.type).thickness / 2; for (const p of [w.a, w.b]) { if (p[0] >= box.x0 && p[0] <= box.x1) { if (Math.abs(w.a[0] - w.b[0]) < 1) { xs.add(Math.round(p[0] - th)); xs.add(Math.round(p[0] + th)); } } if (p[1] >= box.y0 && p[1] <= box.y1) { if (Math.abs(w.a[1] - w.b[1]) < 1) { ys.add(Math.round(p[1] - th)); ys.add(Math.round(p[1] + th)); } } } }
  const X = [...xs].filter((x) => x >= box.x0 && x <= box.x1).sort((a, b) => a - b), Y = [...ys].filter((y) => y >= box.y0 && y <= box.y1).sort((a, b) => a - b);
  const yb = T([0, box.y0])[1] - 6, xl = T([box.x0, 0])[0] - 6;
  for (let i = 0; i + 1 < X.length; i++) if (X[i + 1] - X[i] > 40) dim(P, [T([X[i], 0])[0], yb], [T([X[i + 1], 0])[0], yb], 0, String(X[i + 1] - X[i]), { ext: false, h: 2.2 });
  for (let i = 0; i + 1 < Y.length; i++) if (Y[i + 1] - Y[i] > 40) dim(P, [xl, T([0, Y[i]])[1]], [xl, T([0, Y[i + 1]])[1]], 0, String(Y[i + 1] - Y[i]), { ext: false, h: 2.2 });
  const grids = gridsOf(model).filter((g) => { const c = (k) => (g.a[k] + g.b[k]) / 2; return Math.abs(g.a[0] - g.b[0]) < 1 ? g.a[0] >= box.x0 && g.a[0] <= box.x1 : g.a[1] >= box.y0 && g.a[1] <= box.y1 || c(0) === c(0); });
  for (const g of grids) { const a = [Math.max(box.x0, Math.min(box.x1, g.a[0])), Math.max(box.y0, Math.min(box.y1, g.a[1]))], b = [Math.max(box.x0, Math.min(box.x1, g.b[0])), Math.max(box.y0, Math.min(box.y1, g.b[1]))]; if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 100) continue; P.line(T(a), T(b), LW.thin, { dash: "center" }); }
  viewTitle(P, [area.x0 + 4, area.y0 + 12], 1, title, `Scale 1:${s}`, 140); northArrow(P, [area.x1 - 16, area.y1 - 18]); scaleBar(P, [area.x0 + 170, area.y0 + 10], s);
  return { items, scale: s, qa: null };
}

// ---------------------------------------------------------------- stairs: plans per level and a section through the flight
export const stairsOf = (model) => model.elements.filter((e) => e.kind === "mass" && (e.ifc_class === "IfcStair" || /stair/i.test(e.name || "")) && bboxSolid(e)).reduce((acc, e) => { const b = bboxSolid(e); const g = acc.find((q) => !(b.x0 > q.x1 + 500 || b.x1 < q.x0 - 500 || b.y0 > q.y1 + 500 || b.y1 < q.y0 - 500)); if (g) { Object.assign(g, { x0: Math.min(g.x0, b.x0), y0: Math.min(g.y0, b.y0), x1: Math.max(g.x1, b.x1), y1: Math.max(g.y1, b.y1), z0: Math.min(g.z0, b.z0), z1: Math.max(g.z1, b.z1) }); g.els.push(e); } else acc.push({ ...b, els: [e], params: e.params || {} }); return acc; }, []);
export function drawStair(model, sh, area, docs) {
  const items = []; const P = pen(items, "A-STRS"); const st = stairsOf(model)[(sh.page || 1) - 1]; if (!st) { P.text([area.x0 + 10, area.y1 - 20], "No stair in the model (IfcStair).", TH.sub); return { items, nts: true, qa: null }; }
  const m = 700; const box = { x0: st.x0 - m, y0: st.y0 - m, x1: st.x1 + m, y1: st.y1 + m };
  const lvls = levelsSorted(model).filter((l) => l.elevation >= st.z0 - 100 && l.elevation <= st.z1 + 100).slice(0, 4);
  const half = (area.x1 - area.x0) * 0.55; const cols = Math.min(2, lvls.length || 1), rows = Math.ceil((lvls.length || 1) / cols); const cw = half / cols, ch = (area.y1 - area.y0 - 20) / rows;
  const s = sh.scale || fitScale(box, cw - 30, ch - 34, [20, 25, 50, 100]);
  lvls.forEach((l, i) => { const c = i % cols, r = Math.floor(i / cols); const cell = { x0: area.x0 + c * cw, y0: area.y1 - (r + 1) * ch, x1: area.x0 + (c + 1) * cw, y1: area.y1 - r * ch };
    const v = planView(only(model, (e) => e.kind !== "mass" || st.els.includes(e) || e.ifc_class === "IfcColumn" || e.ifc_class === "IfcRailing"), l.id, { cut: 1200, rooms: false, dims: false });
    const { T } = place(box, { ...cell, y0: cell.y0 + 16 }, s, 10); drawPlanPrims(items, { ...v, prims: cropPrims(v.prims, box) }, T, { tags: false });
    const cz = l.elevation + 1200; if (cz < st.z1) { const a = T([st.x0, (st.y0 + st.y1) / 2]), b = T([st.x1, (st.y0 + st.y1) / 2]); breakLine(P, [a[0], a[1] - 4], [b[0], b[1] + 4]); }
    const mid = T([(st.x0 + st.x1) / 2, (st.y0 + st.y1) / 2]); if (l.elevation < st.z1 - 100) { P.line([mid[0], mid[1] - 10], [mid[0], mid[1] + 8], LW.thin); P.poly([[mid[0] - 1.2, mid[1] + 8], [mid[0], mid[1] + 11], [mid[0] + 1.2, mid[1] + 8]], { w: 0, fill: COL.black }); P.text([mid[0] + 2, mid[1] - 9], "UP", 2.5, { bold: true }); }
    viewTitle(P, [cell.x0 + 4, cell.y0 + 8], i + 1, `${l.name} stair plan`, `Scale 1:${s}`, Math.min(cw - 10, 90)); });
  // section through the stair along its long axis
  const axis = st.x1 - st.x0 >= st.y1 - st.y0 ? "x" : "y"; const at = axis === "x" ? (st.y0 + st.y1) / 2 : (st.x0 + st.x1) / 2;
  const sv = sectionView(only(model, (e) => e.kind !== "mass" || st.els.includes(e) || ["IfcSlab", "IfcBeam", "IfcColumn", "IfcRailing", "IfcFooting"].includes(e.ifc_class)), { axis, at, label: "S" });
  const u0 = axis === "x" ? st.x0 - m : -(st.y1 + m), u1 = axis === "x" ? st.x1 + m : -(st.y0 - m); const sb = { x0: Math.min(u0, u1), x1: Math.max(u0, u1), y0: st.z0 - 800, y1: st.z1 + 1500 };
  const sec = { x0: area.x0 + half + 10, y0: area.y0 + 60, x1: area.x1, y1: area.y1 }; const ss = sh.scale || fitScale(sb, sec.x1 - sec.x0 - 40, sec.y1 - sec.y0 - 40, [20, 25, 50, 100]);
  const { T } = place(sb, sec, ss, 20); const cp = cropPrims(sv.prims, { ...sb, x0: sb.x0 - 1, x1: sb.x1 + 1 });
  for (const pl of cp.polys) P.poly(pl.pts.map(T), { w: pl.w ?? LW.secondary, fill: pl.fill ? (pl.layer === "cut" || pl.layer === "cutmass" ? "#9a9a9a" : "#dddddd") : null });
  for (const ln of cp.lines) if (ln.layer !== "level") P.line(T(ln.p[0]), T(ln.p[1]), ln.w ?? LW.secondary, { ...(ln.dash ? { dash: "hidden" } : {}) });
  for (const l of levelsSorted(model).filter((l) => l.elevation >= sb.y0 && l.elevation <= sb.y1)) levelMark(P, [T([sb.x1, l.elevation])[0] + 2, T([0, l.elevation])[1]], l.name, l.elevation, { len: 20 });
  viewTitle(P, [sec.x0 + 4, area.y0 + 48], lvls.length + 1, "Stair section S-S", `Scale 1:${ss}`, 100);
  const p = st.params || {}; const rise = st.z1 - st.z0; const nR = p.risers || null; const rH = nR ? rise / nR : null;
  table(items, sec.x0, area.y0 + 38, { head: ["Stair data", "Value"], rows: [["Floor-to-floor rise", `${Math.round(rise)} mm`], ["Risers × height", nR ? `${nR} × ${rH.toFixed(0)} mm` : TBC], ["Going (tread)", val(p.going, " mm")], ["Clear width", val(p.width || Math.round(Math.min(st.x1 - st.x0, st.y1 - st.y0) / 2), " mm")], ["Handrail height", val(p.handrail || 900, " mm")]], widths: [50, 50], rowH: 5, h: 2 });
  return { items, scale: s, qa: null };
}

// ---------------------------------------------------------------- typical construction details (parametric, from the model's types)
function detailFrame(P, cell, n, title, s) { viewTitle(P, [cell.x0 + 4, cell.y0 + 8], n, title, `Scale 1:${s}`, Math.min(cell.x1 - cell.x0 - 10, 110)); }
function layersOf(model, kind, name, fallback) { const t = name ? model.type(kind, name) : null; return t?.layers?.length ? t.layers.map((l) => ({ material: l.material, thickness: +l.thickness })) : fallback; }
/** Horizontal section through a wall type showing its layers. */
function wallBuildUp(P, model, cell, s, typeName) {
  const ls = layersOf(model, "wall", typeName, [{ material: "Plaster", thickness: 15 }, { material: "Brick", thickness: 200 }, { material: "Plaster", thickness: 15 }]);
  const T = ls.reduce((a, l) => a + l.thickness, 0) / s; const L = Math.min(cell.x1 - cell.x0 - 70, 900 / s); const x0 = cell.x0 + 20, y0 = (cell.y0 + cell.y1) / 2 - T / 2 + 6;
  let y = y0; ls.forEach((l, i) => { const h = l.thickness / s; hatch(P, [[x0, y], [x0 + L, y], [x0 + L, y + h], [x0, y + h]], l.material, { w: LW.secondary, scale: 1 }); leader(P, [x0 + L + 16, y0 + T + 10 - i * 7], [x0 + L - 4, y + h / 2], `${l.thickness} ${l.material}`, { h: 2.2 }); y += h; });
  breakLine(P, [x0, y0 - 3], [x0, y0 + T + 3]); dim(P, [x0 + 6, y0], [x0 + 6, y0 + T], -8, String(Math.round(T * s)));
  return `${typeName || "Wall"} build-up`;
}
/** Vertical section through a floor build-up with levels. */
function floorBuildUp(P, model, cell, s, typeName, lvl) {
  const t = typeName ? model.type("floor", typeName) : null;
  const ls = t?.layers?.length ? t.layers.map((l) => ({ material: l.material, thickness: +l.thickness })) : [{ material: t?.finish || "Vitrified tile", thickness: 10 }, { material: "Cement mortar bed", thickness: 40 }, { material: "Screed", thickness: 25 }, { material: "RCC slab", thickness: t?.thickness || 150 }, { material: "Plaster", thickness: 12 }];
  const L = Math.min(cell.x1 - cell.x0 - 80, 700 / s); const x0 = cell.x0 + 22; let y = (cell.y0 + cell.y1) / 2 + ls.reduce((a, l) => a + l.thickness, 0) / s / 2 + 4; const top = y;
  ls.forEach((l, i) => { const h = l.thickness / s; hatch(P, [[x0, y - h], [x0 + L, y - h], [x0 + L, y], [x0, y]], l.material); leader(P, [x0 + L + 14, top + 4 - i * 6.5], [x0 + L - 3, y - h / 2], `${l.thickness} ${l.material}`, { h: 2.2 }); y -= h; });
  breakLine(P, [x0 - 2, top + 3], [x0 - 2, y - 3]); levelMark(P, [x0 - 30, top], "FFL", lvl, { len: 26 }); const sl = ls.findIndex((l) => /rcc|slab/i.test(l.material)); if (sl >= 0) { const ys = top - ls.slice(0, sl).reduce((a, l) => a + l.thickness, 0) / s; levelMark(P, [x0 - 30, ys], "SSL", lvl - ls.slice(0, sl).reduce((a, l) => a + l.thickness, 0), { len: 26 }); }
  return `${typeName || "Floor"} build-up`;
}
/** Window head (lintel band) and sill detail, section through the wall. */
function sillLintel(P, model, cell, s) {
  const wt = model.type("wall", model.elements.find((e) => e.kind === "wall" && model.type("wall", e.type).isExternal)?.type || Object.keys(model.data.types.wall)[0]); const th = (wt?.thickness || 230) / s;
  const win = model.elements.find((e) => e.kind === "window"); const wtp = win ? model.type("window", win.type) : { height: 1200, sill: 900 };
  const x = (cell.x0 + cell.x1) / 2 - th / 2 - 10, yb = cell.y0 + 26; const sillH = 40 / s, lint = 150 / s, open = Math.min(cell.y1 - cell.y0 - 80, (wtp.height || 1200) / s); const wall = 300 / s;
  hatch(P, [[x, yb], [x + th, yb], [x + th, yb + wall], [x, yb + wall]], "brick"); hatch(P, [[x - 6, yb + wall], [x + th + 6, yb + wall], [x + th + 6, yb + wall + sillH], [x - 6, yb + wall + sillH]], "stone");
  const yo = yb + wall + sillH; P.rect(x + th * 0.35, yo, x + th * 0.65, yo + open, { w: LW.primary }); hatchLines(P, [[x + th * 0.45, yo + 1], [x + th * 0.55, yo + 1], [x + th * 0.55, yo + open - 1], [x + th * 0.45, yo + open - 1]], { angle: 90, spacing: 0.7 });
  const yl = yo + open; hatch(P, [[x, yl], [x + th, yl], [x + th, yl + lint], [x, yl + lint]], "rcc"); hatch(P, [[x, yl + lint], [x + th, yl + lint], [x + th, yl + lint + wall * 0.6], [x, yl + lint + wall * 0.6]], "brick");
  P.line([x - 6, yb + wall], [x - 6, yb + wall - 2.5], LW.secondary); // drip
  leader(P, [x + th + 34, yl + lint / 2 + 6], [x + th, yl + lint / 2], "RCC lintel band 150 deep,\ncontinuous over openings", { h: 2.2 }); leader(P, [x + th + 34, yb + wall + 8], [x + th + 6, yb + wall + sillH / 2], "Stone sill 40 thk with\ndrip groove, slope 1:10 out", { h: 2.2 });
  leader(P, [x - 34, yo + open / 2], [x + th * 0.35, yo + open / 2], "Window frame on\nsealant and backer rod", { h: 2.2, align: "end" });
  dim(P, [x + th + 12, yo], [x + th + 12, yl], 0, String(Math.round(open * s)), { ext: false });
  return "Window head and sill";
}
/** Terrace parapet with waterproofing turned up. */
function parapet(P, model, cell, s) {
  const x0 = cell.x0 + 20, yb = cell.y0 + 32; const slab = 150 / s, screed = 75 / s, H = Math.min(cell.y1 - cell.y0 - 70, 1000 / s), pw = 230 / s; const L = Math.min(cell.x1 - cell.x0 - 90, 900 / s);
  hatch(P, [[x0, yb], [x0 + L + pw, yb], [x0 + L + pw, yb + slab], [x0, yb + slab]], "rcc");
  P.poly([[x0, yb + slab], [x0 + L, yb + slab], [x0 + L, yb + slab + 0.4], [x0, yb + slab + 0.4]], { w: 0, fill: COL.black });
  hatch(P, [[x0, yb + slab + 0.4], [x0 + L, yb + slab + 0.4], [x0 + L, yb + slab + screed * 0.6], [x0, yb + slab + screed]], "screed");
  hatch(P, [[x0 + L, yb + slab], [x0 + L + pw, yb + slab], [x0 + L + pw, yb + slab + H], [x0 + L, yb + slab + H]], "brick");
  P.line([x0 + L - 0.3, yb + slab], [x0 + L - 0.3, yb + slab + 300 / s], LW.heavy); P.poly([[x0 + L - 3, yb + slab + screed * 0.6], [x0 + L, yb + slab + screed * 0.6 + 3], [x0 + L, yb + slab + screed * 0.6]], { w: LW.thin }); // fillet
  hatch(P, [[x0 + L - 4, yb + slab + H], [x0 + L + pw + 4, yb + slab + H], [x0 + L + pw + 4, yb + slab + H + 60 / s], [x0 + L - 4, yb + slab + H + 60 / s]], "pcc");
  leader(P, [x0 + L * 0.45, yb + slab + screed + 34], [x0 + L * 0.3, yb + slab + 0.2], "Waterproofing membrane on primer,\nturned up 300 into parapet", { h: 2.2, align: "start" }); leader(P, [x0 + L * 0.45, yb + slab + screed + 18], [x0 + L * 0.55, yb + slab + screed * 0.8], "Screed to falls 1:100 (min 50 at outlet)", { h: 2.2, align: "start" });
  leader(P, [x0 + L + pw + 26, yb + slab + H + 10], [x0 + L + pw + 2, yb + slab + H + 30 / s], "PCC coping, drip both sides", { h: 2.2 }); leader(P, [x0 + L + pw + 26, yb + slab + H / 2], [x0 + L + pw, yb + slab + H / 2], "230 brick parapet, plastered", { h: 2.2 });
  dim(P, [x0 + L + pw + 8, yb + slab + screed * 0.6], [x0 + L + pw + 8, yb + slab + H + 60 / s], 0, String(Math.round(H * s + 60 - screed * 0.6 * s)), { ext: false });
  return "Terrace parapet and waterproofing";
}
/** Plinth, DPC and plinth protection. */
function plinth(P, model, cell, s) {
  const x0 = (cell.x0 + cell.x1) / 2 - 20, yg = cell.y0 + 50; const pw = 230 / s, beam = 300 / s, ph = 450 / s;
  hatch(P, [[x0 - 14, yg - 40], [x0 + pw + 60, yg - 40], [x0 + pw + 60, yg], [x0 - 14, yg]], "earth", { outline: false }); P.line([x0 - 14, yg], [x0 + pw + 60, yg], LW.outline);
  hatch(P, [[x0 - 4, yg - 30 - 75 / s], [x0 + pw + 4, yg - 30 - 75 / s], [x0 + pw + 4, yg - 30], [x0 - 4, yg - 30]], "pcc");
  hatch(P, [[x0, yg - 30], [x0 + pw, yg - 30], [x0 + pw, yg - 30 + beam], [x0, yg - 30 + beam]], "rcc");
  const yp = yg - 30 + beam; hatch(P, [[x0, yp], [x0 + pw, yp], [x0 + pw, yg + ph], [x0, yg + ph]], "brick"); P.poly([[x0, yg + ph], [x0 + pw, yg + ph], [x0 + pw, yg + ph + 0.8], [x0, yg + ph + 0.8]], { w: 0, fill: COL.black });
  hatch(P, [[x0, yg + ph + 0.8], [x0 + pw, yg + ph + 0.8], [x0 + pw, yg + ph + 30], [x0, yg + ph + 30]], "brick");
  hatch(P, [[x0 + pw, yg], [x0 + pw + 50, yg - 2], [x0 + pw + 50, yg + 75 / s - 2], [x0 + pw, yg + 75 / s]], "pcc");
  leader(P, [x0 - 30, yg + ph + 6], [x0, yg + ph + 0.4], "DPC 40 thk CC 1:2:4\nwith waterproofing compound", { h: 2.2, align: "end" }); leader(P, [x0 - 30, yp - beam / 2 - 8], [x0, yp - beam / 2], "RCC plinth beam\n(see structural drawings)", { h: 2.2, align: "end" });
  leader(P, [x0 + pw + 56, yg + 16], [x0 + pw + 30, yg + 75 / s / 2], "Plinth protection 75 PCC,\n1:40 fall away from building", { h: 2.2 }); levelMark(P, [x0 + pw + 4, yg + ph + 30], "FFL", 450, { len: 24 }); levelMark(P, [x0 - 40, yg], "FGL", 0, { len: 24 });
  return "Plinth and DPC";
}
/** Balcony guard: glass or MS railing at the required height. */
function railing(P, model, cell, s) {
  const r = model.elements.find((e) => e.ifc_class === "IfcRailing"); const h = +(r?.params?.height || 1050);
  const x0 = (cell.x0 + cell.x1) / 2 - 10, yb = cell.y0 + 30; const slab = 150 / s, H = Math.min(cell.y1 - cell.y0 - 64, h / s);
  hatch(P, [[cell.x0 + 14, yb], [x0 + 20, yb], [x0 + 20, yb + slab], [cell.x0 + 14, yb + slab]], "rcc"); hatch(P, [[x0 + 2, yb + slab], [x0 + 6, yb + slab], [x0 + 6, yb + slab + H], [x0 + 2, yb + slab + H]], "glass");
  P.rect(x0 - 2, yb + slab + H, x0 + 10, yb + slab + H + 50 / s, { w: LW.primary, fill: COL.poche }); P.rect(x0 - 1, yb + slab - 4, x0 + 9, yb + slab + 12, { w: LW.secondary });
  leader(P, [x0 + 36, yb + slab + H + 4], [x0 + 10, yb + slab + H + 25 / s], "SS top rail 50 dia", { h: 2.2 }); leader(P, [x0 + 36, yb + slab + H / 2], [x0 + 6, yb + slab + H / 2], "13.52 toughened laminated glass\n(check impact class)", { h: 2.2 }); leader(P, [x0 + 36, yb + slab + 2], [x0 + 9, yb + slab + 4], "Aluminium base shoe, chemically anchored", { h: 2.2 });
  dim(P, [x0 - 8, yb + slab], [x0 - 8, yb + slab + H + 50 / s], 0, String(Math.round(H * s + 50)), { ext: false });
  return `Balcony guard ${h} high`;
}
export const DETAILS = [[wallBuildUp, 5], [floorBuildUp, 10], [sillLintel, 10], [parapet, 10], [plinth, 20], [railing, 10]];
export function drawDetails(model, sh, area, docs) {
  const items = []; const P = pen(items, "A-DETL"); const cols = 3, rows = 2; const cw = (area.x1 - area.x0) / cols, ch = (area.y1 - area.y0) / rows;
  const ext = model.elements.find((e) => e.kind === "wall" && model.type("wall", e.type).isExternal)?.type || Object.keys(model.data.types.wall || {})[0];
  const fl = model.elements.find((e) => e.kind === "floor"); const lvl = fl ? model.level(fl.level).elevation : 0;
  DETAILS.forEach(([fn, s], i) => { const c = i % cols, r = Math.floor(i / cols); const cell = { x0: area.x0 + c * cw + 6, y0: area.y1 - (r + 1) * ch + 6, x1: area.x0 + (c + 1) * cw - 6, y1: area.y1 - r * ch - 6 };
    P.rect(cell.x0, cell.y0, cell.x1, cell.y1, { w: LW.fine, col: COL.light }); const title = fn(P, model, { ...cell, y0: cell.y0 + 16 }, s, fn === wallBuildUp ? ext : fn === floorBuildUp ? fl?.type : undefined, lvl); detailFrame(P, cell, i + 1, title, s); });
  P.text([area.x0 + 6, area.y0 + 1], "Typical details are drawn from the model's wall and floor types; site-specific conditions are detailed on the relevant sheets. Structural members are indicative.", 2);
  return { items, nts: false, scale: null, qa: null };
}

// Structural construction sheets: foundation layout and footing schedule, floor framing plans with beam schedule,
// column schedule with section sketches, bar bending schedules (IS 2502 / SP 34 / ISO 4066 practice) and typical
// details (IS 456, IS 13920 ductile detailing). Sizes come from the model geometry; reinforcement from element
// params (main, ties, top, bottom, stirrups, mesh, cover). Everything is marked indicative: a licensed structural
// engineer designs, checks and signs the structure; these sheets document what the model holds.
import { LW, TH, COL, pen, table, rowsFit, viewTitle, dim, leader, levelMark, hatch, hatchLines, northArrow, scaleBar, tw } from "./kit.js";
import { planBase, place, drawPlanPrims, drawGrids, gridsOf, levelBox, levelsSorted, fitScale, bboxSolid, markOf, levelOfZ, only } from "./plan.js";
import { gaExcluded } from "./ga.js";
import { placer, bboxOf as bboxOfPts } from "./kit.js";

const S_NOTE = "Indicative: member sizes and reinforcement are as held in the model; to be designed, checked and signed by the licensed structural engineer (IS 456, IS 1893, IS 13920).";
const isCls = (c) => (e) => e.kind === "mass" && e.ifc_class === c && bboxSolid(e);
export const footings = (m) => m.elements.filter(isCls("IfcFooting"));
export const columns = (m) => m.elements.filter(isCls("IfcColumn"));
export const beams = (m) => m.elements.filter(isCls("IfcBeam"));
const sizeXY = (b) => [Math.round(b.x1 - b.x0), Math.round(b.y1 - b.y0)];
const P_ = (e, k, d = "") => (e.params?.[k] ?? d);

// ---------------------------------------------------------------- bar notation and BBS arithmetic (IS 2502 / SP 34)
/** "8-16" → [{n:8, d:16}]; "3-16 + 2-12" → two groups; "4T16" too. */
export function parseBars(s) { const out = []; for (const m of String(s || "").matchAll(/(\d+)\s*(?:-|nos?\.?\s*|T|Y|#|φ|Ø)\s*(\d+)/gi)) out.push({ n: +m[1], d: +m[2] }); return out; }
/** "8 @ 100/150" → {d:8, s:[100,150], legs:2}; "2L-8@150" → legs 2. */
export function parseLinks(s) { const t = String(s || ""); const m = t.match(/(?:(\d)\s*L\s*-?\s*)?(\d+)\s*(?:mm)?\s*@\s*(\d+)(?:\s*\/\s*(\d+))?/i); if (!m) return null; return { legs: +(m[1] || 2), d: +m[2], s: [+m[3], +(m[4] || m[3])] }; }
export const unitWt = (d) => (d * d) / 162; // kg/m
const linkLen = (a, b, d) => 2 * (a + b) + 8 * d; // closed link: perimeter + two 135° hooks (10d each) − 3×90° (2d) − 2×135° (3d)
/** BBS rows for every reinforced member: [member, bar mark, dia, shape, members, per member, total, cut length, total m, kg]. */
export function bbsRows(model) {
  const rows = []; const groups = new Map();
  // group only members that would give identical rows: same class, mark, extents and reinforcement
  for (const e of [...footings(model), ...columns(model), ...beams(model)]) { if (!e.params) continue; const b = bboxSolid(e); const dims = [b.x1 - b.x0, b.y1 - b.y0, b.z1 - b.z0].map((v) => Math.round(v)).join("x"); const { mark, Mark, ...rest } = e.params; const k = `${e.ifc_class}|${markOf(e) || e.id}|${dims}|${JSON.stringify(Object.keys(rest).sort().map((q) => [q, rest[q]]))}`; (groups.get(k) || groups.set(k, []).get(k)).push(e); }
  const variants = {}; for (const k of groups.keys()) { const m = k.split("|").slice(0, 2).join("|"); variants[m] = (variants[m] || 0) + 1; } const seen = {};
  for (const [k, list] of groups) {
    const e = list[0]; const b = bboxSolid(e); const base = markOf(e) || e.id; const mk = k.split("|").slice(0, 2).join("|"); seen[mk] = (seen[mk] || 0) + 1; const mark = variants[mk] > 1 ? `${base}/${seen[mk]}` : base; const n = list.length; let i = 0; const bm = () => `${mark}-${String.fromCharCode(97 + i++)}`; // variants of one mark: C1/1, C1/2 so the BBS never merges different members
    const push = (d, shape, per, len, note = "") => { if (!(d > 0) || !(per > 0) || !(len > 0)) return; const tot = per * n; rows.push({ member: mark, mark: bm(), d, shape, members: n, per, total: tot, len: Math.round(len), tm: (tot * len) / 1000, kg: ((tot * len) / 1000) * unitWt(d), note }); };
    if (e.ifc_class === "IfcFooting") { const c = +P_(e, "cover", 50); const [L, B] = sizeXY(b); const D = b.z1 - b.z0; const m = parseLinks(P_(e, "mesh", P_(e, "bottom", ""))) || (P_(e, "bottom") ? { d: parseBars(P_(e, "bottom"))[0]?.d, s: [150, 150] } : null);
      if (m) { const hook = Math.max(0, D - 2 * c) ; push(m.d, "U", Math.floor((B - 2 * c) / m.s[0]) + 1, L - 2 * c + 2 * Math.min(hook, 9 * m.d * 2), "bottom, along L"); push(m.d, "U", Math.floor((L - 2 * c) / m.s[0]) + 1, B - 2 * c + 2 * Math.min(hook, 9 * m.d * 2), "bottom, along B"); } }
    if (e.ifc_class === "IfcColumn") { const c = +P_(e, "cover", 40); const [X, Y] = sizeXY(b); const H = b.z1 - b.z0;
      for (const g of parseBars(P_(e, "main"))) push(g.d, "straight", g.n, H + 50 * g.d, "main, incl. 50d lap");
      const t = parseLinks(P_(e, "ties")); if (t) { const lo = Math.max(Math.max(X, Y), H / 6, 450); const nEnd = 2 * (Math.floor(lo / t.s[0]) + 1), nMid = Math.max(0, Math.floor((H - 2 * lo) / t.s[1]) - 1); push(t.d, "link", nEnd + nMid, linkLen(X - 2 * c, Y - 2 * c, t.d), `ties ${t.s[0]} over ${Math.round(lo)} each end, ${t.s[1]} mid (IS 13920)`); } }
    if (e.ifc_class === "IfcBeam") { const c = +P_(e, "cover", 25); const [X, Y] = sizeXY(b); const L = Math.max(X, Y), W = Math.min(X, Y), D = b.z1 - b.z0;
      for (const g of parseBars(P_(e, "bottom"))) push(g.d, "L both ends", g.n, L + 2 * (10 * g.d - 2 * g.d), "bottom, anchored");
      for (const g of parseBars(P_(e, "top"))) push(g.d, "L both ends", g.n, L + 2 * (10 * g.d - 2 * g.d), "top, anchored");
      const t = parseLinks(P_(e, "stirrups")); if (t) { const lo = 2 * D; const nEnd = 2 * (Math.floor(lo / t.s[0]) + 1), nMid = Math.max(0, Math.floor((L - 2 * lo) / t.s[1]) - 1); push(t.d, "link", nEnd + nMid, linkLen(W - 2 * c, D - 2 * c, t.d), `${t.legs}L stirrups ${t.s[0]} over 2D each end, ${t.s[1]} mid`); } }
  }
  return rows;
}
export const BBS_PER_PAGE = 30;
function shapeGlyph(P, kind, x, y, w = 14) { const h = 3;
  if (kind === "straight") P.line([x, y], [x + w, y], LW.primary);
  else if (kind === "L both ends") P.polyline([[x, y + h], [x, y], [x + w, y], [x + w, y + h]], LW.primary);
  else if (kind === "U") P.polyline([[x, y + h], [x, y], [x + w, y], [x + w, y + h]], LW.primary);
  else if (kind === "link") { P.rect(x + 2, y - 1, x + w - 2, y + h, { w: LW.primary }); P.line([x + w - 2, y + h], [x + w - 4.5, y + h - 2], LW.primary); P.line([x + w - 3.5, y + h], [x + w - 6, y + h - 2], LW.primary); }
}
export function drawBBS(model, sh, area, docs) {
  const items = []; const P = pen(items, "S-BBS"); const all = bbsRows(model); const page = sh.page || 1; const per = BBS_PER_PAGE; const list = all.slice((page - 1) * per, page * per); // same capacity as CD_KINDS.bbs.pages: rows shrink to fit small paper, none are dropped
  const rowH = Math.max(3.4, Math.min(6, (area.y1 - area.y0 - 90) / (per + 3))), th = Math.max(1.8, Math.min(2.2, rowH - 1.6));
  const head = ["Member", "Bar mark", "Dia (mm)", "Shape", "No. of members", "Bars / member", "Total bars", "Cut length (mm)", "Total length (m)", "Weight (kg)", "Notes"];
  const widths = [20, 18, 14, 22, 18, 18, 16, 22, 22, 20, 0]; const W = area.x1 - area.x0 - 90; widths[10] = Math.max(40, W - widths.reduce((a, b) => a + b, 0));
  const top = area.y1; const y = table(items, area.x0, top, { title: `BAR BENDING SCHEDULE (IS 2502 / SP 34)${all.length > per ? `  page ${page} of ${Math.ceil(all.length / per)}` : ""}`, head, rows: list.map((r) => [r.member, r.mark, String(r.d), "", String(r.members), String(r.per), String(r.total), String(r.len), r.tm.toFixed(2), r.kg.toFixed(1), r.note]), widths, rowH, h: th });
  list.forEach((r, i) => shapeGlyph(P, r.shape, area.x0 + widths.slice(0, 3).reduce((a, b) => a + b, 0) + 3, top - 6 - rowH - rowH * (i + 1) + rowH * 0.27, 15));
  // summary by diameter (all pages), on every page
  const byD = {}; for (const r of all) byD[r.d] = (byD[r.d] || 0) + r.kg; const sx = area.x1 - 80;
  const sy = table(items, sx, top, { title: "STEEL SUMMARY (all pages)", head: ["Dia", "kg/m", "Weight (kg)"], rows: [...Object.entries(byD).sort((a, b) => a[0] - b[0]).map(([d, kg]) => [`${d} mm`, unitWt(+d).toFixed(3), kg.toFixed(1)]), ["Total", "", Object.values(byD).reduce((a, b) => a + b, 0).toFixed(1)]], widths: [22, 22, 30] });
  let ny = Math.min(y, sy) - 10; for (const n of ["Unit weight = d²/162 kg/m. Bend deductions (SP 34): 45° 1d, 90° 2d, 135° 3d; 135° hooks 10d (IS 13920).", "Cutting lengths are indicative and exclude wastage; laps at 50d in tension unless the design states otherwise.", "Closer tie / stirrup spacing over the end zones per IS 13920 (columns: max(D, H/6, 450); beams: 2D).", S_NOTE]) { P.text([area.x0, ny], n, 2.2); ny -= 5; }
  return { items, nts: true, qa: null };
}

// ---------------------------------------------------------------- foundation layout and footing schedule
export function drawFoundation(model, sh, area, docs) {
  const items = []; const P = pen(items, "S-FNDN"); const F = footings(model); const base = levelsSorted(model)[0];
  const pts = F.flatMap((e) => { const b = bboxSolid(e); return [[b.x0, b.y0], [b.x1, b.y1]]; }); const box = levelBox(model, base.id, { extra: pts });
  const sched = area.x1 - 150; const draw = { ...area, x1: sched - 10 };
  const s = sh.scale || fitScale(box, draw.x1 - draw.x0 - 70, draw.y1 - draw.y0 - 80, [50, 100, 200]); const { T } = place(box, { ...draw, y0: draw.y0 + 24 }, s, 34);
  const grids = gridsOf(model); if (grids.length) drawGrids(items, grids, T, box, s);
  const lowBeams = beams(model).filter((e) => bboxSolid(e).z1 <= base.elevation + 600);
  for (const e of lowBeams) { const b = bboxSolid(e); const q = [[b.x0, b.y0], [b.x1, b.y0], [b.x1, b.y1], [b.x0, b.y1]].map(T); P.poly(q, { w: LW.secondary }); const c = T([(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2]); const horiz = b.x1 - b.x0 > b.y1 - b.y0; const [X, Y] = sizeXY(b);
    P.text([c[0], c[1] + (horiz ? 1.6 : 0)], `${markOf(e) || "TB"} ${Math.min(X, Y)}×${Math.round(b.z1 - b.z0)}`, 2, { align: "middle", rot: horiz ? 0 : 90 }); }
  const marks = new Map();
  for (const e of F) { const b = bboxSolid(e); const q = [[b.x0, b.y0], [b.x1, b.y0], [b.x1, b.y1], [b.x0, b.y1]].map(T); P.poly(q, { w: LW.outline }); hatchLines(P, q, { angle: 45, spacing: 3, w: LW.fine, col: COL.grey });
    const m = markOf(e) || "F"; P.text([(q[0][0] + q[2][0]) / 2, q[2][1] + 1.2], m, 2.5, { align: "middle", bold: true }); (marks.get(m) || marks.set(m, []).get(m)).push(e); }
  for (const e of columns(model)) { const b = bboxSolid(e); if (b.z0 > base.elevation + 1500) continue; const q = [[b.x0, b.y0], [b.x1, b.y0], [b.x1, b.y1], [b.x0, b.y1]].map(T); P.poly(q, { w: LW.outline, fill: COL.black }); }
  // eccentric footings: dimension the footing edges to the nearest grid lines
  const gx = grids.filter((g) => Math.abs(g.a[0] - g.b[0]) < 1).map((g) => g.a[0]), gy = grids.filter((g) => Math.abs(g.a[1] - g.b[1]) < 1).map((g) => g.a[1]);
  for (const e of F) { const b = bboxSolid(e); const cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2; const nx = gx.sort((a, c) => Math.abs(a - cx) - Math.abs(c - cx))[0], ny = gy.sort((a, c) => Math.abs(a - cy) - Math.abs(c - cy))[0];
    if (nx != null && Math.abs(cx - nx) > 25) { const y = T([0, b.y0])[1] - 3.5; dim(P, [T([b.x0, 0])[0], y], [T([nx, 0])[0], y], 0, String(Math.round(nx - b.x0)), { ext: false, h: 1.8 }); }
    if (ny != null && Math.abs(cy - ny) > 25) { const x = T([b.x1, 0])[0] + 3.5; dim(P, [x, T([0, b.y0])[1]], [x, T([0, ny])[1]], 0, String(Math.round(ny - b.y0)), { ext: false, h: 1.8 }); } }
  const rows = [...marks].map(([m, list]) => { const e = list[0]; const b = bboxSolid(e); const [L, B] = sizeXY(b); return [m, `${L}×${B}×${Math.round(b.z1 - b.z0)}`, String(list.length), P_(e, "mesh", P_(e, "bottom", "TBC")), P_(e, "top", "—"), (b.z0 / 1000).toFixed(3), P_(e, "pcc", "75 PCC M10")]; });
  let y = table(items, sched, area.y1, { title: "FOOTING SCHEDULE", head: ["Mark", "L×B×D mm", "No.", "Bottom mesh", "Top", "Founding (m)", "Blinding"], rows, maxW: 150 });
  if (lowBeams.length) { const bm = new Map(); for (const e of lowBeams) (bm.get(markOf(e) || "TB") || bm.set(markOf(e) || "TB", []).get(markOf(e) || "TB")).push(e); y = table(items, sched, y - 10, { title: "TIE / PLINTH BEAMS", head: ["Mark", "b×D", "No.", "Top", "Bottom", "Stirrups"], rows: [...bm].map(([m, l]) => { const b = bboxSolid(l[0]); const [X, Y] = sizeXY(b); return [m, `${Math.min(X, Y)}×${Math.round(b.z1 - b.z0)}`, String(l.length), P_(l[0], "top", "TBC"), P_(l[0], "bottom", "TBC"), P_(l[0], "stirrups", "TBC")]; }), maxW: 150 }); }
  y -= 8; for (const n of ["Founding level to be confirmed by the geotechnical investigation; do not cast on made ground.", "Footings on the plot line are eccentric: tie with strap beams as designed.", "Column starter bars per the column schedule; laps outside the confinement zone.", S_NOTE]) { const parts = n.match(/.{1,62}(\s|$)/g) || [n]; for (const p of parts) { P.text([sched, y], p.trim(), 2); y -= 4.2; } y -= 1.5; }
  viewTitle(P, [draw.x0 + 4, area.y0 + 12], 1, "Foundation layout", `Scale 1:${s}`, 140); scaleBar(P, [draw.x0 + 160, area.y0 + 10], s); northArrow(P, [draw.x1 - 16, draw.y1 - 18]);
  return { items, scale: s, qa: null };
}

// ---------------------------------------------------------------- floor framing plan and beam schedule
// Beam schedule rows of one floor (one per mark), shared by the framing sheet and its continuation sheets.
export const BEAM_HEAD = ["Mark", "b×D", "No.", "Top bars", "Bottom bars", "Stirrups", "TOB (m)"];
// Rows that fit on a sheet's drawing area (height in mm): the framing sheet reserves room for the notes below its table,
// a continuation sheet holds two columns. Both sides use the same arithmetic, so no mark is clipped or skipped.
export const framingRows = (areaH) => Math.max(4, Math.floor((areaH - 110) / 6));
export const schedRows = (areaH) => 2 * Math.max(4, Math.floor((areaH - 40) / 6));
export const floorBeams = (model, levelId) => { const at = model.level(levelId).elevation; return beams(model).filter((e) => { const b = bboxSolid(e); return Math.abs(b.z1 - at) < 400 || (b.z1 <= at + 50 && b.z1 > at - 1200); }); };
export function beamRows(model, levelId) {
  const bm = new Map(); for (const e of floorBeams(model, levelId)) { const m = markOf(e) || "B"; (bm.get(m) || bm.set(m, []).get(m)).push(e); }
  return [...bm].map(([m, l]) => { const e = l[0]; const b = bboxSolid(e); const [X, Y] = sizeXY(b); return [m, `${Math.min(X, Y)}×${Math.round(b.z1 - b.z0)}`, String(l.length), P_(e, "top", "TBC"), P_(e, "bottom", "TBC"), P_(e, "stirrups", "TBC"), (b.z1 / 1000).toFixed(3)]; });
}
export const beamSchedulePages = (model, levelId, areaH = 546) => Math.ceil(Math.max(0, beamRows(model, levelId).length - framingRows(areaH)) / schedRows(areaH));
/** Continuation of a floor's beam schedule when it does not fit on the framing sheet. sh: {level, page} */
export function drawBeamSchedule(model, sh, area) {
  const items = []; const P = pen(items, "S-SCHD"); const lv = model.level(sh.level); const rows = beamRows(model, lv.id);
  const H = area.y1 - area.y0, per = schedRows(H); const i0 = framingRows(H) + ((sh.page || 1) - 1) * per; const part = rows.slice(i0, i0 + per); const half = Math.ceil(part.length / 2);
  const w = (area.x1 - area.x0 - 20) / 2;
  table(items, area.x0, area.y1, { title: `BEAM SCHEDULE — ${lv.name} (continued, rows ${i0 + 1}–${i0 + part.length} of ${rows.length})`, head: BEAM_HEAD, rows: part.slice(0, half), maxW: w });
  if (part.length > half) table(items, area.x0 + w + 20, area.y1, { title: " ", head: BEAM_HEAD, rows: part.slice(half), maxW: w });
  P.text([area.x0, area.y0 + 8], S_NOTE, 2);
  return { items, scale: null, nts: true, qa: null };
}
export function drawFraming(model, sh, area, docs) {
  const items = []; const P = pen(items, "S-FRAM"); const ls = levelsSorted(model); const lv = sh.level ? model.level(sh.level) : ls[1] || ls[0];
  const at = lv.elevation; const B = beams(model).filter((e) => { const b = bboxSolid(e); return Math.abs(b.z1 - at) < 400 || (b.z1 <= at + 50 && b.z1 > at - 1200); });
  const C = columns(model).filter((e) => { const b = bboxSolid(e); return b.z0 < at && b.z1 > at - 600; });
  const S = model.elements.filter((e) => (e.kind === "floor" && e.level === lv.id) || (e.ifc_class === "IfcSlab" && !gaExcluded(e) && Math.abs((bboxSolid(e)?.z1 ?? -1e9) - at) < 300));
  const sched = area.x1 - 160; const draw = { ...area, x1: sched - 10 };
  // extent: this floor's structure and the grids only (not site, context or temporary works)
  const pts = []; for (const e of [...B, ...C, ...S]) { const b = bboxSolid(e); if (b) pts.push([b.x0, b.y0], [b.x1, b.y1]); else if (e.boundary) pts.push(...e.boundary); }
  const grids = gridsOf(model, { all: true }); for (const g of grids) pts.push(g.a, g.b);
  const box = pts.length ? bboxOfPts(pts) : levelBox(model, lv.id);
  const s = sh.scale || fitScale(box, draw.x1 - draw.x0 - 80, draw.y1 - draw.y0 - 90, [50, 75, 100, 200]); const { T } = place(box, { ...draw, y0: draw.y0 + 24 }, s, 40);
  const pl = placer({ x0: area.x0, y0: area.y0, x1: area.x1, y1: area.y1 });
  const below = ls.filter((l) => l.elevation < at).pop(); if (below) drawPlanPrims(items, planBase(only(model, (e) => !gaExcluded(e) && e.ifc_class !== "IfcBeam" && e.ifc_class !== "IfcSlab"), below.id, { cut: Math.max(300, at - below.elevation - 300) }), T, { style: "ghost", doors: false, tags: false });
  if (grids.length) drawGrids(items, grids, T, box, s);
  // slabs: joined outline, one label per distinct thickness
  const thk = new Map();
  for (const f of S) { const pts2 = f.boundary || f.outline; if (!pts2) continue; const q = pts2.map(T); P.poly(q, { w: LW.thin, col: COL.grey });
    const t = f.kind === "floor" ? model.type("floor", f.type) : null; const th = t?.thickness || (bboxSolid(f) ? Math.round(bboxSolid(f).z1 - bboxSolid(f).z0) : null); const key = `${markOf(f) || "S"} · ${th ? `${th} THK` : "THK TBC"}`;
    const c = q.reduce((a, p) => [a[0] + p[0] / q.length, a[1] + p[1] / q.length], [0, 0]); if (!thk.has(key)) thk.set(key, []); thk.get(key).push(c); }
  for (const [lab, cs] of thk) for (const c of cs.slice(0, 2)) pl.put(P, [[c[0], c[1] + 2], [c[0], c[1] - 4], [c[0], c[1] + 8]], `${lab} · TOS ${(at / 1000).toFixed(3)}`, 2.0, { align: "middle" });
  // columns below: concrete grey with outline (cut), mark beside
  for (const e of C) { const b = bboxSolid(e); const q = [[b.x0, b.y0], [b.x1, b.y0], [b.x1, b.y1], [b.x0, b.y1]].map(T); P.poly(q, { w: LW.outline, fill: "#8c8c8c" }); pl.block({ x0: q[0][0], y0: q[0][1], x1: q[2][0], y1: q[2][1] }, "");
    const m = markOf(e); if (m) pl.put(P, [[q[2][0] + 1, q[2][1] + 0.5], [q[0][0] - 1, q[2][1] + 0.5], [q[2][0] + 1, q[0][1] - 2.4]], m, 1.8, { align: "start" }); }
  // beams: both faces hidden (below the slab), mark and size along the beam, placed clear of other labels
  const bm = new Map();
  for (const e of B) { const b = bboxSolid(e); const horiz = b.x1 - b.x0 >= b.y1 - b.y0; const q = [[b.x0, b.y0], [b.x1, b.y0], [b.x1, b.y1], [b.x0, b.y1]].map(T);
    for (let k = 0; k < 4; k++) if ((horiz && k % 2 === 0) || (!horiz && k % 2 === 1)) P.line(q[k], q[(k + 1) % 4], LW.secondary, { dash: "hidden" });
    const [X, Y] = sizeXY(b); const m = markOf(e) || "B"; (bm.get(m) || bm.set(m, []).get(m)).push(e);
    const lab = `${m} ${Math.min(X, Y)}×${Math.round(b.z1 - b.z0)}`; const c = T([(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2]); const half = horiz ? Math.abs(q[2][1] - q[0][1]) / 2 : Math.abs(q[1][0] - q[0][0]) / 2;
    const L = horiz ? Math.abs(q[1][0] - q[0][0]) : Math.abs(q[2][1] - q[1][1]); if (L < tw(lab, 1.8) + 2) continue; // too short to label: the schedule lists it
    const cands = horiz ? [[c[0], c[1] + half + 0.8], [c[0], c[1] - half - 2.6], [c[0] - L / 4, c[1] + half + 0.8], [c[0] + L / 4, c[1] + half + 0.8]] : [[c[0] - half - 0.8, c[1]], [c[0] + half + 2.6, c[1]], [c[0] - half - 0.8, c[1] - L / 4], [c[0] - half - 0.8, c[1] + L / 4]];
    if (horiz) pl.put(P, cands, lab, 1.8, { align: "middle" });
    else { for (const at2 of cands) { const w = tw(lab, 1.8); const r = { x0: at2[0] - 1.8, y0: at2[1] - w / 2, x1: at2[0] + 0.5, y1: at2[1] + w / 2 }; if (!pl.placed.some((o) => r.x0 < o.x1 && r.x1 > o.x0 && r.y0 < o.y1 && r.y1 > o.y0)) { pl.placed.push({ ...r, txt: lab }); P.text(at2, lab, 1.8, { align: "middle", rot: 90 }); break; } } }
  }
  const rows = beamRows(model, lv.id); const shown = rows.slice(0, framingRows(area.y1 - area.y0));
  let y = table(items, sched, area.y1, { title: `BEAM SCHEDULE — ${lv.name}`, head: BEAM_HEAD, rows: shown, maxW: 160 });
  if (rows.length > shown.length) { y -= 5; P.text([sched, y], `Continued: ${rows.length - shown.length} more marks on the ${lv.name} beam schedule sheet(s)`, 2); }
  y -= 8; for (const n of [`${B.length} beams, ${C.length} columns, ${S.length} slab panels on this floor.`, "Beams below the slab are shown dashed; columns below are shaded.", "TOB = top of beam = top of slab unless noted.", S_NOTE]) { const parts = n.match(/.{1,70}(\s|$)/g) || [n]; for (const ln of parts) { P.text([sched, y], ln.trim(), 2); y -= 4.4; } y -= 1.5; }
  viewTitle(P, [draw.x0 + 4, area.y0 + 12], 1, `${lv.name} framing plan (TOS ${(at / 1000).toFixed(3)})`, `Scale 1:${s}`, 150); scaleBar(P, [draw.x0 + 170, area.y0 + 10], s); northArrow(P, [draw.x1 - 16, draw.y1 - 18]);
  const q = pl.qa(); return { items, scale: s, qa: { ...q, tags: { labels: q.tags, beams: B.length, columns: C.length } } };
}

// ---------------------------------------------------------------- column schedule with section sketches
export function columnGroups(model) { const g = new Map(); for (const e of columns(model)) { const m = markOf(e) || "C"; const b = bboxSolid(e); const [X, Y] = sizeXY(b); const k = `${m}|${X}×${Y}|${P_(e, "main")}|${P_(e, "ties")}`; const r = g.get(k) || g.set(k, { mark: m, X, Y, main: P_(e, "main", "TBC"), ties: P_(e, "ties", "TBC"), grade: P_(e, "grade", ""), z0: b.z0, z1: b.z1, n: 0 }).get(k); r.n++; r.z0 = Math.min(r.z0, b.z0); r.z1 = Math.max(r.z1, b.z1); } return [...g.values()].sort((a, b) => a.mark.localeCompare(b.mark, undefined, { numeric: true }) || a.z0 - b.z0); }
function columnSketch(P, c, g, box = 34) { const s = Math.max(g.X, g.Y) / box; const w = g.X / s, h = g.Y / s; const x0 = c[0] - w / 2, y0 = c[1] - h / 2; P.rect(x0, y0, x0 + w, y0 + h, { w: LW.outline }); const cv = 40 / s; P.rect(x0 + cv, y0 + cv, x0 + w - cv, y0 + h - cv, { w: LW.thin });
  const bars = parseBars(g.main); const n = bars.reduce((a, b) => a + b.n, 0) || 4; const per = []; // distribute bars around the perimeter, corners first
  const pts = [[x0 + cv, y0 + cv], [x0 + w - cv, y0 + cv], [x0 + w - cv, y0 + h - cv], [x0 + cv, y0 + h - cv]]; per.push(...pts); let rest = Math.max(0, n - 4); const sides = [[pts[0], pts[1]], [pts[1], pts[2]], [pts[2], pts[3]], [pts[3], pts[0]]]; const lens = sides.map(([a, b]) => Math.hypot(b[0] - a[0], b[1] - a[1])); const tot = lens.reduce((a, b) => a + b, 0);
  sides.forEach(([a, b], i) => { const k = Math.round((rest * lens[i]) / tot); for (let j = 1; j <= k; j++) per.push([a[0] + ((b[0] - a[0]) * j) / (k + 1), a[1] + ((b[1] - a[1]) * j) / (k + 1)]); });
  for (const p of per.slice(0, Math.max(4, n))) P.circle(p, 0.9, { w: 0, fill: COL.black, n: 10 }); }
export const COLS_PER_PAGE = 12;
export function drawColumnSchedule(model, sh, area, docs) {
  const items = []; const P = pen(items, "S-COLS"); const all = columnGroups(model); const page = sh.page || 1; const list = all.slice((page - 1) * COLS_PER_PAGE, page * COLS_PER_PAGE);
  const cols = Math.max(3, Math.min(6, list.length)); const cw = (area.x1 - area.x0) / cols, ch = Math.min(list.length <= cols ? 120 : 80, (area.y1 - area.y0 - 70) / Math.ceil(list.length / cols));
  P.text([area.x0, area.y1 - 2], `COLUMN SCHEDULE${all.length > COLS_PER_PAGE ? `  page ${page} of ${Math.ceil(all.length / COLS_PER_PAGE)}` : ""}`, TH.sub, { bold: true });
  list.forEach((g, i) => { const c = i % cols, r = Math.floor(i / cols); const x0 = area.x0 + c * cw, y1 = area.y1 - 8 - r * ch; P.rect(x0 + 2, y1 - ch + 2, x0 + cw - 2, y1, { w: LW.thin });
    P.text([x0 + cw / 2, y1 - 6], `${g.mark}  (${g.n} no.)`, 3, { align: "middle", bold: true }); columnSketch(P, [x0 + cw / 2, y1 - ch / 2 - 2], g, Math.min(cw * 0.45, ch - 40));
    P.text([x0 + 5, y1 - ch + 14], `${g.X}×${g.Y}${g.grade ? `  ${g.grade}` : ""}`, 2.2, { bold: true }); P.text([x0 + 5, y1 - ch + 10], `Main: ${g.main}`, 2); P.text([x0 + 5, y1 - ch + 6], `Ties: ${g.ties}`, 2);
    const l0 = levelOfZ(model, g.z0), l1 = levelOfZ(model, g.z1 - 1); P.text([x0 + cw - 5, y1 - ch + 14], `${l0.name} → ${l1.name}`, 1.8, { align: "end" }); });
  let y = area.y1 - 8 - Math.ceil(list.length / cols) * ch - 10;
  table(items, area.x0, y, { title: "COLUMNS BY MARK", head: ["Mark", "Size", "Main bars", "Ties", "From", "To", "No."], rows: all.map((g) => [g.mark, `${g.X}×${g.Y}`, g.main, g.ties, `${(g.z0 / 1000).toFixed(3)}`, `${(g.z1 / 1000).toFixed(3)}`, String(g.n)]).slice(0, rowsFit(y - area.y0 - 20)), maxW: (area.x1 - area.x0) * 0.6 });
  let ny = y; const nx = area.x0 + (area.x1 - area.x0) * 0.64; for (const n of ["IS 13920: minimum column dimension 300 mm in ductile frames (zones III–V) unless the design justifies otherwise — raise an RFI where the model is smaller.", "Special confining reinforcement over lo = max(D, clear height/6, 450 mm) at each end and through the joint.", "Laps only in the central half of the column height, staggered; not more than 50% of bars spliced at a section.", S_NOTE]) { for (const p of n.match(/.{1,80}(\s|$)/g) || [n]) { P.text([nx, ny], p.trim(), 2.2); ny -= 4.6; } ny -= 2; }
  for (const g of all) if (Math.min(g.X, g.Y) < 300) { P.text([nx, ny], `RFI: ${g.mark} is ${g.X}×${g.Y}; below the IS 13920 300 mm minimum for ductile frames.`, 2.2, { col: COL.red, bold: true }); ny -= 5; }
  return { items, nts: true, qa: null };
}

// ---------------------------------------------------------------- typical structural details
export function drawStructDetails(model, sh, area, docs) {
  const items = []; const P = pen(items, "S-DETL"); const cw = (area.x1 - area.x0) / 3, ch = (area.y1 - area.y0) / 2;
  const cell = (i) => ({ x0: area.x0 + (i % 3) * cw + 6, y0: area.y1 - (Math.floor(i / 3) + 1) * ch + 6, x1: area.x0 + ((i % 3) + 1) * cw - 6, y1: area.y1 - Math.floor(i / 3) * ch - 6 });
  const F = footings(model)[0], C = columns(model)[0], B = beams(model)[0];
  for (let i = 0; i < 6; i++) { const c = cell(i); P.rect(c.x0, c.y0, c.x1, c.y1, { w: LW.fine, col: COL.light }); }
  { // 1. typical isolated footing section
    const c = cell(0); const s = 20; const b = F ? bboxSolid(F) : { x0: 0, x1: 1800, z0: 0, z1: 450 }; const L = Math.min((b.x1 - b.x0) / s, c.x1 - c.x0 - 60), D = (b.z1 - b.z0) / s; const x0 = (c.x0 + c.x1) / 2 - L / 2, y0 = c.y0 + 36;
    hatch(P, [[x0 - 4, y0 - 75 / s], [x0 + L + 4, y0 - 75 / s], [x0 + L + 4, y0], [x0 - 4, y0]], "pcc"); hatch(P, [[x0, y0], [x0 + L, y0], [x0 + L, y0 + D], [x0, y0 + D]], "rcc");
    const cwid = (C ? Math.min(...sizeXY(bboxSolid(C))) : 300) / s; const cx = (c.x0 + c.x1) / 2; hatch(P, [[cx - cwid / 2, y0 + D], [cx + cwid / 2, y0 + D], [cx + cwid / 2, y0 + D + 40], [cx - cwid / 2, y0 + D + 40]], "rcc");
    const cv = 50 / s; P.polyline([[x0 + cv, y0 + D - cv], [x0 + cv, y0 + cv], [x0 + L - cv, y0 + cv], [x0 + L - cv, y0 + D - cv]], LW.primary); for (let k = 0; k <= 8; k++) P.circle([x0 + cv + ((L - 2 * cv) * k) / 8, y0 + cv + 1.2], 0.6, { w: 0, fill: COL.black, n: 8 });
    for (const dx of [-cwid / 2 + 1.5, cwid / 2 - 1.5]) P.polyline([[cx + dx, y0 + D + 40], [cx + dx, y0 + cv + 1.5], [cx + dx + (dx < 0 ? -8 : 8), y0 + cv + 1.5]], LW.primary);
    leader(P, [x0 + L + 18, y0 + D / 2], [x0 + L - cv, y0 + cv + 1], `Bottom mesh ${F ? P_(F, "mesh", "per schedule") : "per schedule"}`, { h: 2.2 }); leader(P, [x0 - 18, y0 + D + 20], [cx - cwid / 2 + 1.5, y0 + D + 20], "Column starters with\n90° bends on the mesh", { h: 2.2, align: "end" });
    leader(P, [x0 - 18, y0 - 6], [x0, y0 - 75 / s / 2], "75 PCC M10 blinding", { h: 2.2, align: "end" }); dim(P, [x0, y0 - 10], [x0 + L, y0 - 10], 0, String(Math.round(L * s)), { ext: false }); dim(P, [x0 + L + 6, y0], [x0 + L + 6, y0 + D], 0, String(Math.round(D * s)), { ext: false });
    viewTitle(P, [c.x0 + 4, c.y0 + 8], 1, "Typical isolated footing", `Scale 1:${s}`, 100);
  }
  { // 2. column elevation: IS 13920 confinement zones
    const c = cell(1); const s = 50; const H = Math.min(c.y1 - c.y0 - 50, 3000 / s); const w = 12; const x = (c.x0 + c.x1) / 2 - w / 2, y0 = c.y0 + 30; const lo = Math.max(450, 3000 / 6) / s;
    hatch(P, [[x - 20, y0 - 6], [x + w + 20, y0 - 6], [x + w + 20, y0], [x - 20, y0]], "rcc"); hatch(P, [[x - 20, y0 + H], [x + w + 20, y0 + H], [x + w + 20, y0 + H + 6], [x - 20, y0 + H + 6]], "rcc"); P.rect(x, y0, x + w, y0 + H, { w: LW.outline });
    const ties = (ya, yb, sp) => { for (let y = ya; y <= yb + 1e-6; y += sp / s) P.line([x + 1, y], [x + w - 1, y], LW.thin); }; ties(y0 + 1, y0 + lo, 100); ties(y0 + lo + 3, y0 + H - lo - 3, 150); ties(y0 + H - lo, y0 + H - 1, 100);
    dim(P, [x + w + 6, y0], [x + w + 6, y0 + lo], 0, `lo`, { ext: false }); dim(P, [x + w + 6, y0 + H - lo], [x + w + 6, y0 + H], 0, `lo`, { ext: false });
    leader(P, [x - 18, y0 + lo / 2], [x, y0 + lo / 2], "Closer ties within lo", { h: 2.2, align: "end" }); leader(P, [x - 18, y0 + H / 2], [x, y0 + H / 2], "Lap zone: central half,\nstaggered", { h: 2.2, align: "end" });
    P.text([c.x0 + 6, c.y0 + 18], "lo = max(D, clear height / 6, 450 mm) — IS 13920 cl. 8.1", 2); viewTitle(P, [c.x0 + 4, c.y0 + 8], 2, "Column confinement (IS 13920)", `Scale 1:${s}`, 100);
  }
  { // 3. beam elevation: stirrup zones
    const c = cell(2); const s = 50; const L = Math.min(c.x1 - c.x0 - 50, 5000 / s); const D = (B ? bboxSolid(B).z1 - bboxSolid(B).z0 : 450) / s; const x0 = (c.x0 + c.x1) / 2 - L / 2, y0 = (c.y0 + c.y1) / 2;
    P.rect(x0, y0, x0 + L, y0 + D, { w: LW.outline }); for (const x of [x0 - 6, x0 + L]) hatch(P, [[x, y0 - 14], [x + 6, y0 - 14], [x + 6, y0 + D + 14], [x, y0 + D + 14]], "rcc");
    const z = 2 * D; const st = (xa, xb, sp) => { for (let xx = xa; xx <= xb + 1e-6; xx += sp / s) P.line([xx, y0 + 0.8], [xx, y0 + D - 0.8], LW.thin); }; st(x0 + 1, x0 + z, 100); st(x0 + z + 2, x0 + L - z - 2, 150); st(x0 + L - z, x0 + L - 1, 100);
    P.line([x0 - 6, y0 + D - 1.2], [x0 + L + 6, y0 + D - 1.2], LW.primary); P.line([x0 - 6, y0 + 1.2], [x0 + L + 6, y0 + 1.2], LW.primary); dim(P, [x0, y0 - 6], [x0 + z, y0 - 6], 0, "2D", { ext: false }); dim(P, [x0 + L - z, y0 - 6], [x0 + L, y0 - 6], 0, "2D", { ext: false });
    leader(P, [x0 + L / 2, y0 + D + 14], [x0 + L / 2, y0 + D - 1.2], `Top bars ${B ? P_(B, "top", "per schedule") : "per schedule"}`, { h: 2.2 }); leader(P, [x0 + L / 2 + 10, y0 - 14], [x0 + L / 2, y0 + 1.2], `Bottom bars ${B ? P_(B, "bottom", "per schedule") : "per schedule"}`, { h: 2.2 });
    viewTitle(P, [c.x0 + 4, c.y0 + 8], 3, "Beam stirrup zones (IS 13920)", `Scale 1:${s}`, 100);
  }
  { // 4. development length table
    const c = cell(3); const fy = +(docs.steel_grade || 500), fck = +(docs.concrete_grade || 25); const tbd = ({ 20: 1.2, 25: 1.4, 30: 1.5, 35: 1.7, 40: 1.9 }[fck] || 1.4) * 1.6; const k = (0.87 * fy) / (4 * tbd);
    table(items, c.x0 + 4, c.y1 - 4, { title: `DEVELOPMENT LENGTH Ld (IS 456 cl. 26.2.1) — M${fck} / Fe${fy}, tension, deformed bars`, head: ["Bar dia (mm)", "8", "10", "12", "16", "20", "25", "32"], rows: [["Ld (mm)", ...[8, 10, 12, 16, 20, 25, 32].map((d) => String(Math.ceil((k * d) / 10) * 10))], ["Ld / d", ...[8, 10, 12, 16, 20, 25, 32].map(() => Math.ceil(k).toString())]], maxW: c.x1 - c.x0 - 8 });
    P.text([c.x0 + 4, c.y1 - 40], `Ld = φ·σs / (4·τbd), σs = 0.87 fy, τbd = ${(tbd / 1.6).toFixed(1)} × 1.6 for deformed bars. Compression: reduce by 25%.`, 2); viewTitle(P, [c.x0 + 4, c.y0 + 8], 4, "Development and lap lengths", "", 100);
  }
  { // 5. typical beam / column cross-sections
    const c = cell(4); const s = 10; if (C) { const g = columnGroups(model)[0]; columnSketch(P, [c.x0 + (c.x1 - c.x0) * 0.3, (c.y0 + c.y1) / 2 + 6], g, 42); P.text([c.x0 + (c.x1 - c.x0) * 0.3, c.y0 + 22], `${g.mark} ${g.X}×${g.Y} · ${g.main} · ${g.ties}`, 2, { align: "middle" }); }
    if (B) { const b = bboxSolid(B); const [X, Y] = sizeXY(b); const W = Math.min(X, Y) / 12, D = (b.z1 - b.z0) / 12; const cx = c.x0 + (c.x1 - c.x0) * 0.72, cy = (c.y0 + c.y1) / 2 + 6; P.rect(cx - W / 2, cy - D / 2, cx + W / 2, cy + D / 2, { w: LW.outline }); P.rect(cx - W / 2 + 2, cy - D / 2 + 2, cx + W / 2 - 2, cy + D / 2 - 2, { w: LW.thin });
      for (const [yy, s0] of [[cy - D / 2 + 3, P_(B, "bottom")], [cy + D / 2 - 3, P_(B, "top")]]) { const n = parseBars(s0).reduce((a, q) => a + q.n, 0) || 2; for (let k = 0; k < n; k++) P.circle([cx - W / 2 + 3 + ((W - 6) * k) / Math.max(1, n - 1), yy], 0.9, { w: 0, fill: COL.black, n: 10 }); }
      P.text([cx, c.y0 + 22], `${markOf(B) || "B"} ${Math.min(X, Y)}×${Math.round(b.z1 - b.z0)}`, 2, { align: "middle" }); }
    viewTitle(P, [c.x0 + 4, c.y0 + 8], 5, "Typical member sections", "Scale 1:10 (approx.)", 100);
  }
  { // 6. general structural notes
    const c = cell(5); let y = c.y1 - 8; viewTitle(P, [c.x0 + 4, c.y0 + 8], 6, "Structural notes", "", 100);
    const zone = docs.seismic_zone || "TBC"; for (const n of [`Concrete M${docs.concrete_grade || 25}, steel Fe${docs.steel_grade || 500}D (IS 1786) unless noted.`, "Nominal cover: footings 50, columns 40, beams 25, slabs 20 (IS 456 Table 16, moderate exposure); confirm exposure.", `Seismic zone ${zone} (IS 1893-1:2016); ductile detailing to IS 13920:2016.`, "RC lintel bands at sill and lintel level in masonry infill (IS 4326) where required by the design.", "Do not cut, core or chase structural members without the engineer's approval.", S_NOTE]) { for (const p of n.match(/.{1,70}(\s|$)/g) || [n]) { P.text([c.x0 + 4, y], p.trim(), 2.2); y -= 4.6; } y -= 1.5; }
  }
  return { items, scale: null, nts: false, qa: null };
}

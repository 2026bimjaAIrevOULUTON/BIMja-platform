// General arrangement floor plans drawn the way a Revit floor plan view prints: a view range (cut plane, view depth)
// so only this storey shows, poché cut elements, three line weights, structural grids with bubbles, tiered dimension
// chains that never overlap, door / window / curtain wall type tags, room tags and a finished floor level spot.
// Every label goes through one collision placer; the sheet's qa lists any overlap or label that found no place.
import { LW, TH, COL, pen, placer, gridBubble, viewTitle, northArrow, scaleBar, tw, fmtLevel, bboxOf, inPoly } from "./kit.js";
import { only, gridsOf, levelsSorted, bboxSolid, fitScale, place, drawPlanPrims } from "./plan.js";
import { planView } from "../views.js";
import { polygonArea } from "../../author/geom.js";

// Not architecture: services, temporary works, survey/geographic references and context massing stay off a GA plan.
const OFF_LAYER = /^(E|P|M|F)-|TEMPWORKS|SITEREF|SITE-REFERENCE|CONTEXT|SURVEY/i;
const OFF_CLASS = /IfcGeographicElement|IfcAnnotation|IfcVirtualElement/;
export const gaExcluded = (e) => OFF_LAYER.test(e.layer || "") || OFF_CLASS.test(e.ifc_class || "") || /\(context massing/i.test(e.name || "") || ["M", "P", "E", "F"].includes(e.discipline) && e.kind === "mass";

const openingKind = (e) => {
  if (e.kind === "door" || e.kind === "window") return e.kind;
  const g = `${e.params?.SourceGroup || ""} ${e.ifc_class || ""} ${e.layer || ""}`;
  return /Door/i.test(g) ? "door" : /Curtain/i.test(g) ? "curtain" : /Window/i.test(g) ? "window" : null;
};
/** Type mark for a tag: explicit type mark, the short code before "|" in the name, or the instance mark. */
export const typeMark = (e, model) => {
  if (e.kind === "door" || e.kind === "window") { const t = model.type?.(e.kind, e.type); return t?.mark || e.mark || ""; }
  const p = e.params || {}; if (p.TypeMark) return String(p.TypeMark);
  const m = String(e.name || "").match(/^\s*([A-Z]{1,3}\d{1,3}[A-Z]?)\s*(\||$)/); return m ? m[1] : e.mark || "";
};

/** View range of a storey (Revit: top, cut plane, bottom, view depth), absolute mm. */
export function viewRange(model, levelId, { cut = 1200, depth = 100 } = {}) {
  const ls = levelsSorted(model); const i = ls.findIndex((l) => l.id === levelId); const L = ls[i];
  return { level: L, cut: L.elevation + cut, bottom: L.elevation - depth, top: ls[i + 1]?.elevation ?? L.elevation + 3500 };
}
/** Elements visible in the view range: authored elements of this level; masses that reach between the bottom and the cut. */
export function inViewRange(model, vr) {
  return (e) => {
    if (gaExcluded(e)) return false;
    if (e.kind !== "mass") return e.level === vr.level.id || e.kind === "floor" && e.level === vr.level.id;
    const b = bboxSolid(e); if (!b) return false;
    // Above the floor and below the cut; the floor hides beams and storeys below it (Revit view depth at the level),
    // but this storey's own slab edges (balconies, landings) are drawn.
    const slabHere = /IfcSlab|IfcStair|IfcRamp/.test(e.ifc_class || "") && Math.abs(b.z1 - vr.level.elevation) < 80;
    return (b.z1 > vr.level.elevation + 5 || slabHere) && b.z1 > vr.bottom + 1 && b.z0 < vr.cut;
  };
}

// ------------------------------------------------------------ dimension chains (tiered; labels staggered, never crossing)
function chain(P, pl, axis, at, vals, labelSide, { tick = 1.1 } = {}) {
  // axis "x": a horizontal chain at paper y = at; "y": a vertical chain at paper x = at. vals are paper coordinates.
  const v = [...vals].sort((a, b) => a - b); if (v.length < 2) return;
  const H = axis === "x" ? (p) => [p, at] : (p) => [at, p];
  P.line(H(v[0] - 1.5), H(v[v.length - 1] + 1.5), LW.thin, { layer: "A-ANNO-DIMS" });
  for (const p of v) { const c = H(p); P.line([c[0] - tick, c[1] - tick], [c[0] + tick, c[1] + tick], LW.primary, { layer: "A-ANNO-DIMS" }); }
  const h = TH.label; let lastEnd = -Infinity, flip = 1;
  for (let i = 0; i + 1 < v.length; i++) {
    const len = v[i + 1] - v[i]; const label = String(Math.round(len * pl.scaleMM)); const w = tw(label, h); const mid = (v[i] + v[i + 1]) / 2;
    let along = mid, off = labelSide * 1.2;
    if (w + 1 > len || mid - w / 2 < lastEnd + 0.8) { // does not fit between ticks or would touch the previous label: lift it to a second row
      off = labelSide * (1.2 + (flip > 0 ? 3.6 : 0)); flip = -flip; if (w + 1 > len && mid - w / 2 < lastEnd + 0.8) along = Math.max(mid, lastEnd + 0.8 + w / 2);
    } else flip = 1;
    lastEnd = Math.max(lastEnd, along + w / 2);
    const at2 = axis === "x" ? [along, at + off + (labelSide < 0 ? -h * 0.95 : 0)] : [at + off + (labelSide < 0 ? -h * 0.95 : h * 0.2), along];
    pl.put(P, [at2], label, h, { align: "middle", ...(axis === "y" ? { rot: 90 } : {}), layer: "A-ANNO-DIMS", rotated: axis === "y" });
  }
}

/** The set's GA scale: the largest standard scale at which every storey's plan (with grids and dimension tiers) fits. */
export function gaScale(model, area) {
  const pts = []; for (const e of model.elements) { if (gaExcluded(e)) continue; const b = e.kind === "mass" ? bboxSolid(e) : null; if (b) pts.push([b.x0, b.y0], [b.x1, b.y1]); else if (e.a) pts.push(e.a, e.b); else if (e.boundary) pts.push(...e.boundary); }
  for (const g of gridsOf(model, { all: true })) pts.push(g.a, g.b);
  const box = pts.length ? bboxOf(pts) : { x0: 0, y0: 0, x1: 1000, y1: 1000 };
  return fitScale(box, area.x1 - area.x0 - 88 - 8 - 48 - 22, area.y1 - area.y0 - 22 - 48 - 22, [50, 75, 100, 200, 500]);
}
/** General arrangement plan of one storey. sh: {level, scale?, cut?, depth?} */
export function drawGAPlan(model, sh, area) {
  const items = []; const P = pen(items, "A-ANNO"); const lv = sh.level || levelsSorted(model)[0].id;
  const vr = viewRange(model, lv, { cut: sh.cut ?? 1200, depth: sh.depth ?? 100 });
  const vis = only(model, inViewRange(model, vr));
  // Floor panels split at the beams read as one floor in plan: draw only the slab's outer edges (Revit joins them).
  const isFloorPanel = (e) => e.kind === "mass" && /IfcSlab/.test(e.ifc_class || "") && e.level === lv && Array.isArray(e.outline) && !/LANDING|STAIR/.test(e.layer || "") && Math.abs((bboxSolid(e)?.z1 ?? 0) - vr.level.elevation) < 80;
  const panels = vis.elements.filter(isFloorPanel);
  const v = planView(only(vis, (e) => !isFloorPanel(e)), lv, { cut: sh.cut ?? 1200, rooms: false, dims: false });
  const grids = gridsOf(model, { all: true });
  // One box for every storey (all architecture plus grids), so all GA plans share a scale and register sheet to sheet.
  const pts = []; for (const e of model.elements) { if (gaExcluded(e)) continue; const b = e.kind === "mass" ? bboxSolid(e) : null; if (b) pts.push([b.x0, b.y0], [b.x1, b.y1]); else if (e.a) pts.push(e.a, e.b); else if (e.boundary) pts.push(...e.boundary); }
  const geo = pts.length ? bboxOf(pts) : { x0: 0, y0: 0, x1: 1000, y1: 1000 }; const box = { ...geo };
  for (const g of grids) for (const p of [g.a, g.b]) { box.x0 = Math.min(box.x0, p[0]); box.y0 = Math.min(box.y0, p[1]); box.x1 = Math.max(box.x1, p[0]); box.y1 = Math.max(box.y1, p[1]); }
  // paper: room for three dimension tiers and bubbles on the bottom and left, bubbles on the top and right
  const M = { l: 48, b: 48, r: 22, t: 22 }, legendW = 88;
  const draw = { x0: area.x0, y0: area.y0 + 22, x1: area.x1 - legendW - 8, y1: area.y1 };
  const s = sh.scale || gaScale(model, area);
  const bw = (box.x1 - box.x0) / s, bh = (box.y1 - box.y0) / s;
  const ox = draw.x0 + M.l + Math.max(0, (draw.x1 - draw.x0 - M.l - M.r - bw) / 2), oy = draw.y0 + M.b + Math.max(0, (draw.y1 - draw.y0 - M.b - M.t - bh) / 2);
  const T = (p) => [ox + (p[0] - box.x0) / s, oy + (p[1] - box.y0) / s];
  const pl = placer({ x0: area.x0, y0: area.y0, x1: area.x1, y1: area.y1 }); pl.scaleMM = s;
  const putOrig = pl.put.bind(pl);
  pl.put = (Pn, cands, s2, h, o = {}) => { if (!o.rotated) return putOrig(Pn, cands, s2, h, o); // rotated labels: test the rotated rectangle
    for (const at of cands) { const w = tw(s2, h); const r = { x0: at[0] - h, y0: at[1] - w / 2, x1: at[0] + h * 0.25, y1: at[1] + w / 2 };
      if (!pl.placed.some((q) => r.x0 < q.x1 + 0.4 && r.x1 > q.x0 - 0.4 && r.y0 < q.y1 + 0.4 && r.y1 > q.y0 - 0.4)) { pl.placed.push({ ...r, txt: s2 }); Pn.text(at, s2, h, { ...o, rotated: undefined }); return at; } }
    pl.missing.push(String(s2)); return null; };

  // poché by class, as a Revit coarse plan: walls dark grey, structural columns solid, other cut masses light
  const byId = new Map(vis.elements.map((e) => [e.id, e])); const colPolys = [];
  for (const q of v.prims.polys) if (q.layer === "cutmass" && q.src) { const e = byId.get(q.src); const c = e?.ifc_class || "";
    if (/IfcColumn/.test(c)) { q.layer = "colcut"; colPolys.push(q); } else if (/IfcWall|IfcCurtainWall|IfcRailing|IfcPlate/.test(c) || /WALL/.test(e?.layer || "")) q.layer = "cut"; }
  v.prims.polys = v.prims.polys.filter((q) => q.layer !== "colcut");
  drawPlanPrims(items, v, T, { style: "arch", tags: false });
  { const Sl = pen(items, "A-FLOR-OTLN"); const polys = panels.map((e) => e.outline); const inside = (p) => polys.some((q) => inPoly(p, q));
    for (const q of polys) for (let i = 0; i < q.length; i++) {
      const a = q[i], c = q[(i + 1) % q.length]; const L = Math.hypot(c[0] - a[0], c[1] - a[1]); if (L < 1) continue; const d = [(c[0] - a[0]) / L, (c[1] - a[1]) / L], n = [-d[1], d[0]];
      const steps = Math.max(2, Math.ceil(L / 100)); let run = null;
      for (let k = 0; k <= steps; k++) { const p = [a[0] + d[0] * (L * k) / steps, a[1] + d[1] * (L * k) / steps];
        const outer = !(inside([p[0] + n[0] * 420, p[1] + n[1] * 420]) && inside([p[0] - n[0] * 420, p[1] - n[1] * 420]));
        if (outer && !run) run = p; if ((!outer || k === steps) && run) { const end = outer ? p : [a[0] + d[0] * (L * (k - 1)) / steps, a[1] + d[1] * (L * (k - 1)) / steps]; if (Math.hypot(end[0] - run[0], end[1] - run[1]) > 50) Sl.line(T(run), T(end), LW.secondary); run = null; } } } }
  const Cp = pen(items, "S-COLS"); for (const q of colPolys) Cp.poly(q.pts.map(T), { w: LW.outline, fill: COL.black });

  // grids: chain line, bubbles at both ends (Revit default), names never cover each other
  const G = pen(items, "S-GRID"); const xs = [], ys = [];
  for (const g of grids) {
    const a = T(g.a), b = T(g.b); const d = [b[0] - a[0], b[1] - a[1]]; const L = Math.hypot(...d) || 1; const u = [d[0] / L, d[1] / L];
    const A = [a[0] - u[0] * 10, a[1] - u[1] * 10], B = [b[0] + u[0] * 10, b[1] + u[1] * 10]; G.line(A, B, LW.thin, { dash: "center" });
    for (const [c, k] of [[A, -1], [B, 1]]) { const cc = [c[0] + u[0] * 4.5 * k, c[1] + u[1] * 4.5 * k]; gridBubble(G, cc, g.name); pl.block({ x0: cc[0] - 4.6, y0: cc[1] - 4.6, x1: cc[0] + 4.6, y1: cc[1] + 4.6 }, g.name); }
    if (Math.abs(u[1]) > 0.99) xs.push(a[0]); else if (Math.abs(u[0]) > 0.99) ys.push(a[1]);
  }
  // dimension tiers below and left of the plan: grid to grid, overall grid, overall building
  const bp = []; for (const q of v.prims.polys) if (q.layer === "cut") bp.push(...q.pts); // wall faces as drawn, not centre lines
  for (const e of vis.elements) { if (e.kind === "wall") continue; else if (e.kind === "floor" && e.boundary) bp.push(...e.boundary); else if (e.kind === "mass" && e.level === lv && /IfcWall|IfcSlab|IfcColumn|IfcCurtainWall/.test(e.ifc_class || "")) { const b = bboxSolid(e); if (b) bp.push([b.x0, b.y0], [b.x1, b.y1]); } }
  const bx = bp.length ? bboxOf(bp) : geo; const pb = { x0: T([bx.x0, 0])[0], y0: T([0, bx.y0])[1], x1: T([bx.x1, 0])[0], y1: T([0, bx.y1])[1] };
  const gridLo = Math.min(oy, ...grids.map((g) => Math.min(T(g.a)[1], T(g.b)[1]))) - 10 - 9.2, gridLeft = Math.min(ox, ...grids.map((g) => Math.min(T(g.a)[0], T(g.b)[0]))) - 10 - 9.2;
  const D = pen(items, "A-ANNO-DIMS");
  const tiers = [gridLo - 6, gridLo - 15, gridLo - 24], tiersL = [gridLeft - 6, gridLeft - 15, gridLeft - 24];
  if (xs.length > 1) { chain(D, pl, "x", tiers[0], xs, -1); chain(D, pl, "x", tiers[1], [Math.min(...xs), Math.max(...xs)], -1); }
  chain(D, pl, "x", tiers[2], [pb.x0, pb.x1], -1);
  if (ys.length > 1) { chain(D, pl, "y", tiersL[0], ys, -1); chain(D, pl, "y", tiersL[1], [Math.min(...ys), Math.max(...ys)], -1); }
  chain(D, pl, "y", tiersL[2], [pb.y0, pb.y1], -1);
  for (const x of [pb.x0, pb.x1]) D.line([x, tiers[2] + 1.5], [x, pb.y0 - 2], LW.fine, { layer: "A-ANNO-DIMS" });
  for (const y of [pb.y0, pb.y1]) D.line([tiersL[2] + 1.5, y], [pb.x0 - 2, y], LW.fine, { layer: "A-ANNO-DIMS" });

  // block the drawn walls so tags sit in clear space next to their element, never on top of walls
  for (const pl0 of v.prims.polys) if (pl0.layer === "cut") { const q = bboxOf(pl0.pts.map(T)); if ((q.x1 - q.x0) * (q.y1 - q.y0) < 40 || Math.min(q.x1 - q.x0, q.y1 - q.y0) < 6) pl.block(q, ""); }

  // door / window / curtain wall tags (type marks), placed next to each opening
  const tagged = { door: 0, window: 0, curtain: 0 };
  const ops = vis.elements.filter((e) => openingKind(e) && (e.kind !== "mass" || (() => { const b = bboxSolid(e); return b && b.z0 <= vr.cut && b.z1 >= vr.level.elevation - 50 && e.level === lv; })()));
  for (const e of ops) {
    const k = openingKind(e); const mk = typeMark(e, model); if (!mk) continue;
    let c, dir;
    if (e.kind === "mass") { const b = bboxSolid(e); c = T([(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2]); dir = b.x1 - b.x0 > b.y1 - b.y0 ? [0, 1] : [1, 0]; }
    else { const w = model.get?.(e.host) || model.elements.find((x) => x.id === e.host); if (!w) continue; const L = Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1]) || 1; const u = [(w.b[0] - w.a[0]) / L, (w.b[1] - w.a[1]) / L];
      const p = [w.a[0] + u[0] * e.offset, w.a[1] + u[1] * e.offset]; c = T(p); dir = [-u[1], u[0]]; } // offset is the opening centre (Model.openingSpan)
    const h = TH.small + 0.2, wbox = tw(mk, h, true) + 3; const offs = [7, -7, 11, -11, 15, -15];
    const cands = offs.map((o) => [c[0] + dir[0] * o, c[1] + dir[1] * o - h * 0.35]);
    const at = pl.put(P, cands, mk, h, { align: "middle", bold: true, layer: "A-ANNO-TAG" });
    if (!at) continue; tagged[k]++;
    const r = { x0: at[0] - wbox / 2, y0: at[1] - 1.4, x1: at[0] + wbox / 2, y1: at[1] + h + 0.4 };
    if (k === "door") P.rect(r.x0, r.y0, r.x1, r.y1, { w: LW.thin, layer: "A-ANNO-TAG" });
    else if (k === "window") { const cx = (r.x0 + r.x1) / 2, cy = (r.y0 + r.y1) / 2, rx = (r.x1 - r.x0) / 2 + 0.8, ry = (r.y1 - r.y0) / 2 + 0.4; P.polyline(Array.from({ length: 25 }, (_, i) => [cx + rx * Math.cos((i / 24) * 2 * Math.PI), cy + ry * Math.sin((i / 24) * 2 * Math.PI)]), LW.thin, { layer: "A-ANNO-TAG" }); }
    else { const cx = (r.x0 + r.x1) / 2, cy = (r.y0 + r.y1) / 2, hw = (r.x1 - r.x0) / 2 + 1.2, hh = (r.y1 - r.y0) / 2; P.polyline([[cx - hw, cy], [cx - hw + 1.6, cy + hh], [cx + hw - 1.6, cy + hh], [cx + hw, cy], [cx + hw - 1.6, cy - hh], [cx - hw + 1.6, cy - hh], [cx - hw, cy]], LW.thin, { layer: "A-ANNO-TAG" }); }
  }
  // rooms: name, number and area at the room's centre
  let roomCount = 0;
  for (const r of model.elements.filter((e) => e.kind === "room" && e.level === lv)) {
    const q = r.boundary; const c0 = r.at || [q.reduce((a, p) => a + p[0], 0) / q.length, q.reduce((a, p) => a + p[1], 0) / q.length]; const c = T(c0); const A = Math.abs(polygonArea(q)) / 1e6;
    if (pl.put(P, [[c[0], c[1] + 1], [c[0], c[1] + 8], [c[0], c[1] - 8]], String(r.name).toUpperCase(), TH.label, { align: "middle", bold: true, layer: "A-ANNO-ROOM" })) { roomCount++; pl.put(P, [[c[0], c[1] - 3.2], [c[0], c[1] + 5], [c[0], c[1] - 12]], `${r.number || ""} ${A.toFixed(1)} m²`.trim(), TH.small, { align: "middle", layer: "A-ANNO-ROOM" }); }
  }
  // finished floor level spot inside the plate (or at its corner)
  const ffl = `FFL ${fmtLevel(vr.level.elevation)}`; const cx = (pb.x0 + pb.x1) / 2, cy = (pb.y0 + pb.y1) / 2;
  const fc = [[cx, cy], [cx, cy + 12], [cx, cy - 12], [pb.x0 + 14, pb.y0 + 8], [pb.x1 - 14, pb.y1 - 8], [pb.x1 + 14, pb.y0 - 6]];
  const fat = pl.put(P, fc, ffl, TH.label, { align: "middle", bold: true, layer: "A-ANNO-LEVL" });
  if (fat) { const t = [fat[0] - tw(ffl, TH.label, true) / 2 - 3.5, fat[1] + 0.8]; P.poly([[t[0], t[1] - 1.6], [t[0] - 1.8, t[1] + 1.4], [t[0] + 1.8, t[1] + 1.4]], { w: LW.thin, fill: COL.black, layer: "A-ANNO-LEVL" }); }

  // legend, view range note, title, scale bar, north point
  const lx = area.x1 - legendW; let y = area.y1 - 8; const Lg = pen(items, "A-ANNO-NOTE");
  Lg.text([lx, y], "LEGEND", TH.sub, { bold: true }); y -= 8;
  Lg.rect(lx, y - 1, lx + 8, y + 3, { w: 0, fill: "#3a3a3a" }); Lg.text([lx + 11, y], "Wall cut by the plan plane", TH.small); y -= 6;
  Lg.rect(lx + 2, y - 1, lx + 6, y + 3, { w: 0, fill: COL.black }); Lg.text([lx + 11, y], "Structural column, cut", TH.small); y -= 6;
  Lg.line([lx, y + 1], [lx + 8, y + 1], LW.secondary); Lg.text([lx + 11, y], "Visible below the cut plane", TH.small); y -= 6;
  Lg.line([lx, y + 1], [lx + 8, y + 1], LW.thin, { dash: "center" }); Lg.text([lx + 11, y], "Structural grid", TH.small); y -= 7;
  for (const [k, lab] of [["door", "Door type tag"], ["window", "Window type tag"], ["curtain", "Curtain wall type tag"]]) { if (!tagged[k]) continue; Lg.text([lx + 4, y], k === "door" ? "D1" : k === "window" ? "W1" : "C1", TH.small, { bold: true, align: "middle" }); Lg.text([lx + 11, y], lab, TH.small); y -= 6; }
  y -= 3; Lg.text([lx, y], "VIEW RANGE", TH.label, { bold: true }); y -= 5.5;
  for (const n of [`Cut plane ${(sh.cut ?? 1200)} above FFL`, "View depth to FFL (floor hides below)", "Lower storeys, piles and footings are", "not shown on this plan.", "", "Dimensions in mm. Levels in m.", "Set out from grid; do not scale."]) { if (n) Lg.text([lx, y], n, TH.small); y -= 4.6; }
  pl.block({ x0: lx - 2, y0: y, x1: area.x1, y1: area.y1 }, "");
  const tb = area.y0 + 8; viewTitle(P, [draw.x0 + 4, tb + 6], 1, `${vr.level.name} general arrangement plan`, `Scale 1:${s}`, 130);
  scaleBar(P, [draw.x0 + 160, tb + 4], s); northArrow(P, [draw.x1 - 12, draw.y1 - 14]);
  const q = pl.qa();
  const viewport = { id: "V1", title: `${vr.level.name} general arrangement plan`, kind: "plan", proj: "plan", plane: vr.cut, depth: { bottom: vr.level.elevation, top: vr.cut }, level: lv, place: { ox, oy, x0: box.x0, y0: box.y0, scale: s }, paperBox: [ox, oy, ox + bw, oy + bh] };
  return { items, scale: s, viewport, qa: { ...q, tags: { ...tagged, rooms: roomCount, grids: grids.length, labels: q.tags } } };
}

// ------------------------------------------------------------ elevations and sections (one view per sheet)
import { elevationView, sectionView } from "../views.js";
const U = { south: (p) => p[0], north: (p) => -p[0], east: (p) => p[1], west: (p) => -p[1] };
/** Level head (Revit style): datum line, target symbol at the end, name over the line and level under it. */
function levelHead(P, pl, at, side, name, mm, ty = null) {
  const [x, y0] = at; const r = 2.2; let y = y0;
  if (ty != null && ty - y0 > 0.5) { // levels too close at this scale: raise the head on an elbow leader (Revit "add elbow")
    P.line([x - side * 6, y0], [x - side * 3, ty], LW.thin, { layer: "A-ANNO-LEVL" }); y = ty; } P.circle([x, y], r, { w: LW.thin, fill: COL.white, layer: "A-ANNO-LEVL" });
  P.poly([[x, y], [x + r, y], ...Array.from({ length: 7 }, (_, i) => [x + r * Math.cos((i / 6) * Math.PI / 2), y + r * Math.sin((i / 6) * Math.PI / 2)])], { w: 0, fill: COL.black, layer: "A-ANNO-LEVL" });
  P.poly([[x, y], [x - r, y], ...Array.from({ length: 7 }, (_, i) => [x - r * Math.cos((i / 6) * Math.PI / 2), y - r * Math.sin((i / 6) * Math.PI / 2)])], { w: 0, fill: COL.black, layer: "A-ANNO-LEVL" });
  const tx = x + side * (r + 1.5), al = side > 0 ? "start" : "end";
  pl.put(P, [[tx, y + 0.9], [tx, y + 3.2]], String(name), TH.small + 0.2, { align: al, bold: true, layer: "A-ANNO-LEVL" });
  pl.put(P, [[tx, y - 3.0], [tx, y - 5.4]], fmtLevel(mm), TH.small + 0.2, { align: al, layer: "A-ANNO-LEVL" });
}
function drawProjected(model, sh, area, view, { dir, title, num = 1 }) {
  const items = []; const P = pen(items, "A-ELEV");
  const prims = view.prims; const lines = prims.lines.filter((l) => !["level", "ground"].includes(l.layer)); const polys = prims.polys;
  const crop = sh.crop_below ?? 0; // below-ground construction is not part of an elevation
  const keep = (pts) => pts.some((p) => p[1] >= crop);
  const pts = []; for (const l of lines) if (keep(l.p)) pts.push(...l.p); for (const q of polys) if (keep(q.pts)) pts.push(...q.pts);
  const ls = levelsSorted(model); for (const l of ls) pts.push([pts.length ? pts[0][0] : 0, l.elevation]);
  const box = pts.length ? bboxOf(pts) : { x0: 0, y0: 0, x1: 1000, y1: 1000 }; box.y0 = Math.max(box.y0, crop);
  const M = { l: 70, r: 70, b: 30, t: 30 };
  const draw = { x0: area.x0, y0: area.y0 + 22, x1: area.x1, y1: area.y1 };
  // the set's GA scale, unless this view would not fit at it
  let s = sh.scale || gaScale(model, area); const fitsAt = (k) => (box.x1 - box.x0) / k <= draw.x1 - draw.x0 - M.l - M.r && (box.y1 - box.y0) / k <= draw.y1 - draw.y0 - M.b - M.t;
  if (!sh.scale) for (const k of [s, 100, 200, 250, 500, 1000, 2000]) if (k >= s && fitsAt(k)) { s = k; break; }
  const bw = (box.x1 - box.x0) / s, bh = (box.y1 - box.y0) / s;
  const ox = draw.x0 + M.l + (draw.x1 - draw.x0 - M.l - M.r - bw) / 2, oy = draw.y0 + M.b + (draw.y1 - draw.y0 - M.b - M.t - bh) / 2;
  const T = (p) => [ox + (p[0] - box.x0) / s, oy + (p[1] - box.y0) / s];
  const pl = placer({ x0: area.x0, y0: area.y0, x1: area.x1, y1: area.y1 }); pl.scaleMM = s;
  const clipV = (a, b) => { // clip a segment to v >= crop
    if (a[1] >= crop && b[1] >= crop) return [a, b]; if (a[1] < crop && b[1] < crop) return null; const t = (crop - a[1]) / (b[1] - a[1]); const c = [a[0] + (b[0] - a[0]) * t, crop]; return a[1] < crop ? [c, b] : [a, c]; };
  for (const q of polys) { if (!keep(q.pts)) continue; const cut = q.layer === "cut" || q.layer === "cutmass"; P.poly(q.pts.map((p) => T([p[0], Math.max(p[1], crop)])), { w: cut ? LW.outline : 0, fill: cut ? "#5a5a5a" : q.fill ? "#e9e9e9" : null, layer: cut ? "A-SECT-PATT" : "A-ELEV-FILL" }); }
  for (const l of lines) { const c = clipV(l.p[0], l.p[1]); if (!c) continue; P.line(T(c[0]), T(c[1]), l.layer === "cutline" ? LW.outline : Math.min(l.w ?? LW.secondary, LW.secondary), { layer: "A-ELEV-OTLN", ...(l.dash ? { dash: "hidden" } : {}) }); }
  // ground line, levels, grids
  const gl = T([box.x0, 0])[1]; P.line([T([box.x0, 0])[0] - 15, gl], [T([box.x1, 0])[0] + 15, gl], LW.cut, { layer: "A-ELEV-GRND" });
  const xL = T([box.x0, 0])[0] - 22, xR = T([box.x1, 0])[0] + 22;
  let lastY = -Infinity; for (const l of ls) { if (l.elevation < crop) continue; const y = T([0, l.elevation])[1]; P.line([xL, y], [xR, y], LW.thin, { dash: "hidden", layer: "A-ANNO-LEVL" }); const ty = Math.max(y, lastY + 10); levelHead(P, pl, [xR + 2.2, y], 1, l.name, l.elevation, ty); levelHead(P, pl, [xL - 2.2, y], -1, l.name, l.elevation, ty); lastY = ty; }
  const u = dir && U[dir]; const yTop = T([0, box.y1])[1] + 8;
  if (u) for (const g of gridsOf(model, { all: true })) {
    const along = dir === "south" || dir === "north" ? Math.abs(g.a[0] - g.b[0]) < 1 : Math.abs(g.a[1] - g.b[1]) < 1; if (!along) continue;
    const x = T([u(g.a), 0])[0]; P.line([x, gl + 2], [x, yTop], LW.thin, { dash: "center", layer: "S-GRID" }); gridBubble(P, [x, yTop + 4.5], g.name); pl.block({ x0: x - 4.6, y0: yTop, x1: x + 4.6, y1: yTop + 9.2 }, g.name);
  }
  // storey height chain on the left
  const D = pen(items, "A-ANNO-DIMS"); const ys = ls.filter((l) => l.elevation >= crop).map((l) => T([0, l.elevation])[1]); const top = T([0, box.y1])[1]; if (top - ys[ys.length - 1] > 2) ys.push(top);
  chain(D, pl, "y", xL - 40, ys, -1);
  const tb = area.y0 + 8; viewTitle(P, [draw.x0 + 4, tb + 6], num, title, `Scale 1:${s}`, 120); scaleBar(P, [draw.x0 + 150, tb + 4], s);
  const q = pl.qa();
  const isSec = view.kind === "section"; const viewport = { id: "V1", title, kind: view.kind, proj: isSec ? (view.axis === "y" ? "west" : "south") : dir, plane: isSec ? view.at : view.plane, level: null, depth: null,
    cut: isSec && Number.isFinite(view.at) ? { axis: view.axis === "y" ? "x" : "y", min: view.at } : null, place: { ox, oy, x0: box.x0, y0: box.y0, scale: s }, paperBox: [ox, oy, ox + bw, oy + bh] };
  return { items, scale: s, viewport, qa: { ...q, tags: { labels: q.tags } } };
}
export function drawGAElevation(model, sh, area) {
  const dir = sh.dir || "south"; const m = only(model, (e) => !gaExcluded(e));
  return drawProjected(model, sh, area, elevationView(m, dir), { dir, title: `${dir[0].toUpperCase()}${dir.slice(1)} elevation`, num: { south: 1, east: 2, north: 3, west: 4 }[dir] });
}
export function drawGASection(model, sh, area) {
  const m = only(model, (e) => !gaExcluded(e)); const axis = sh.axis || "x"; const label = sh.label || (axis === "x" ? "A" : "B");
  return drawProjected(model, sh, area, sectionView(m, { axis, at: sh.at ?? null, label }), { dir: axis === "x" ? "south" : "west", title: `Section ${label}-${label}`, num: axis === "x" ? 1 : 2 });
}

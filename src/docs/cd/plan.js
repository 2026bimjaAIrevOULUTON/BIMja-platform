// Shared plan composition for construction sheets: a level's plan geometry from the model (walls cut with poché,
// openings, slabs), placed on paper at a preferred scale, with the structural grid (bubbles, dimension chains).
// Discipline sheets (RCP, foundation, framing, submission plans) start from this base and add their own layers.
import { planView } from "../views.js";
import { solidOf } from "../../author/solids.js";
import { LW, TH, COL, pen, gridBubble, dim, bboxOf } from "./kit.js";

export const levelsSorted = (model) => [...model.data.levels].sort((a, b) => a.elevation - b.elevation);
export const elementsOnLevel = (model, levelId) => model.elements.filter((e) => e.level === levelId);
/** A view of the model with only some elements (planView and friends read model.elements). */
export const only = (model, pred) => Object.create(model, { elements: { value: model.elements.filter(pred) } });
// Mass solids are built relative to their host level (the 3D builder adds the level elevation). Sheets compare heights
// with absolute level elevations, so bind the model's levels once per run and return absolute z.
let LEVEL_Z = new Map();
export const bindLevels = (model) => { LEVEL_Z = new Map((model?.data?.levels || []).map((l) => [l.id, l.elevation || 0])); return model; };
export const bboxSolid = (e) => { try { const s = solidOf(e); const z = (e.level && LEVEL_Z.get(e.level)) || 0; return { x0: s.xmin, y0: s.ymin, x1: s.xmax, y1: s.ymax, z0: s.zmin + z, z1: s.zmax + z }; } catch { return null; } };
/** Cheap extents for family instances built from boxes (no solid needed); falls back to the solid. */
export const boxOf = (e) => { if (e.shape === "group" && Array.isArray(e.parts) && e.parts.length && e.parts.every((p) => p.shape === "box" && p.min && p.max)) { const b = { x0: Infinity, y0: Infinity, z0: Infinity, x1: -Infinity, y1: -Infinity, z1: -Infinity }; for (const p of e.parts) { b.x0 = Math.min(b.x0, p.min[0], p.max[0]); b.y0 = Math.min(b.y0, p.min[1], p.max[1]); b.z0 = Math.min(b.z0, p.min[2], p.max[2]); b.x1 = Math.max(b.x1, p.min[0], p.max[0]); b.y1 = Math.max(b.y1, p.min[1], p.max[1]); b.z1 = Math.max(b.z1, p.min[2], p.max[2]); } return b; } return bboxSolid(e); };
export const markOf = (e) => e.mark || e.params?.mark || e.params?.Mark || "";
export const levelOfZ = (model, z) => { const ls = levelsSorted(model); let best = ls[0]; for (const l of ls) if (l.elevation <= z + 1) best = l; return best; };

/** Grids for the model (unzoned) as {name, a, b}. */
export function gridsOf(model, { all = false } = {}) {
  // Unzoned grids are the building grid. A model whose only grids are zoned (one building zone) uses those instead.
  const gs = model.data.grids || []; const free = gs.filter((g) => !g.zone); const zones = new Set(gs.filter((g) => g.zone).map((g) => g.zone));
  const pick = free.length ? free : all || zones.size === 1 ? gs : [];
  return pick.map((g) => ({ name: g.name, a: g.start || g.a, b: g.end || g.b }));
}

/** Choose the largest preferred scale at which a model box fits a paper box. */
export function fitScale(box, w, h, prefer = [50, 100, 200, 500, 1000]) {
  for (const s of prefer) if ((box.x1 - box.x0) / s <= w && (box.y1 - box.y0) / s <= h) return s; return prefer[prefer.length - 1];
}

/** Base plan of a level: returns {box (model), prims} from planView, optionally excluding masses or doors. */
export function planBase(model, levelId, { cut = 1200, keepMass = () => false, rooms = false } = {}) {
  const m = only(model, (e) => e.kind !== "mass" || keepMass(e));
  const v = planView(m, levelId, { cut, rooms, dims: false });
  return v;
}

/** Place a model box into a paper box at scale s (centred, with room for grids). Returns transform T and the paper box. */
export function place(box, area, s, pad = 26) {
  const bw = (box.x1 - box.x0) / s, bh = (box.y1 - box.y0) / s;
  const ox = area.x0 + pad + Math.max(0, (area.x1 - area.x0 - 2 * pad - bw) / 2), oy = area.y0 + pad + Math.max(0, (area.y1 - area.y0 - 2 * pad - bh) / 2);
  const T = (p) => [ox + (p[0] - box.x0) / s, oy + (p[1] - box.y0) / s];
  return { T, s, paper: { x0: ox, y0: oy, x1: ox + bw, y1: oy + bh } };
}

/** Draw planView prims on paper. style: "arch" (black poché), "ghost" (grey background for discipline sheets). */
export function drawPlanPrims(items, v, T, { style = "arch", doors = true, tags = true } = {}) {
  const P = pen(items, "A-PLAN"); const ghost = style === "ghost";
  for (const pl of v.prims.polys) {
    if (pl.layer === "cut") { P.poly(pl.pts.map(T), { w: 0, fill: ghost ? "#e3e3e3" : "#3a3a3a", layer: ghost ? "A-WALL-BKGD" : "A-WALL-PATT" }); continue; }
    if (pl.layer === "slab") { P.poly(pl.pts.map(T), { w: LW.fine, layer: "A-FLOR-OTLN", col: ghost ? COL.light : null }); continue; }
    P.poly(pl.pts.map(T), { w: ghost ? LW.fine : pl.w ?? LW.secondary, fill: pl.fill ? (ghost ? "#eeeeee" : "#dddddd") : null, layer: "A-ELEM", col: ghost ? COL.light : pl.col || null });
  }
  for (const ln of v.prims.lines) {
    if (ln.layer === "door" && !doors) continue;
    const w = ln.layer === "cutline" ? (ghost ? LW.thin : LW.outline) : ln.w ?? LW.secondary;
    P.line(T(ln.p[0]), T(ln.p[1]), ghost ? Math.min(w, LW.thin) : w, { layer: ln.layer === "cutline" ? "A-WALL" : ln.layer === "door" ? "A-DOOR" : ln.layer === "window" ? "A-GLAZ" : "A-ELEM", col: ghost ? COL.grey : ln.col || null, ...(ln.dash ? { dash: "hidden" } : {}) });
  }
  if (tags) for (const t of v.prims.texts) if (t.layer === "tag" && t.text) P.text(T(t.at), t.text, Math.max(TH.small, t.h), { align: "middle", layer: "A-ANNO-TAG", col: ghost ? COL.grey : null });
}

/** Grid lines with bubbles both ends and a dimension chain on the bottom and left; returns paper extents used. */
export function drawGrids(items, grids, T, box, s) {
  const P = pen(items, "S-GRID"); const xs = [], ys = [];
  for (const g of grids) {
    const a = T(g.a), b = T(g.b); const d = [b[0] - a[0], b[1] - a[1]]; const L = Math.hypot(...d) || 1; const u = [d[0] / L, d[1] / L];
    const A = [a[0] - u[0] * 8, a[1] - u[1] * 8], B = [b[0] + u[0] * 8, b[1] + u[1] * 8]; P.line(A, B, LW.thin, { dash: "center", col: COL.black });
    gridBubble(P, [A[0] - u[0] * 4.5, A[1] - u[1] * 4.5], g.name); gridBubble(P, [B[0] + u[0] * 4.5, B[1] + u[1] * 4.5], g.name);
    if (Math.abs(u[1]) > 0.99) xs.push({ x: g.a[0], name: g.name }); else if (Math.abs(u[0]) > 0.99) ys.push({ y: g.a[1], name: g.name });
  }
  xs.sort((p, q) => p.x - q.x); ys.sort((p, q) => p.y - q.y);
  // chains sit outside the grid bubbles (bubble centre 12.5 mm beyond the grid end, radius 4.5)
  const ends = grids.flatMap((g) => [T(g.a), T(g.b)]); const yb = Math.min(T([0, box.y0])[1], ...ends.map((p) => p[1])) - 12.5 - 4.5 - 6, xl = Math.min(T([box.x0, 0])[0], ...ends.map((p) => p[0])) - 12.5 - 4.5 - 6;
  for (let i = 0; i + 1 < xs.length; i++) dim(P, [T([xs[i].x, 0])[0], yb], [T([xs[i + 1].x, 0])[0], yb], 0, String(Math.round(xs[i + 1].x - xs[i].x)), { ext: false });
  if (xs.length > 1) dim(P, [T([xs[0].x, 0])[0], yb - 7], [T([xs[xs.length - 1].x, 0])[0], yb - 7], 0, String(Math.round(xs[xs.length - 1].x - xs[0].x)), { ext: false });
  for (let i = 0; i + 1 < ys.length; i++) dim(P, [xl, T([0, ys[i].y])[1]], [xl, T([0, ys[i + 1].y])[1]], 0, String(Math.round(ys[i + 1].y - ys[i].y)), { ext: false });
  if (ys.length > 1) dim(P, [xl - 7, T([0, ys[0].y])[1]], [xl - 7, T([0, ys[ys.length - 1].y])[1]], 0, String(Math.round(ys[ys.length - 1].y - ys[0].y)), { ext: false });
  return { xs, ys };
}

/** Model box of a level: walls, slabs and (optionally) grids. */
export function levelBox(model, levelId, { grids = true, extra = [] } = {}) {
  const pts = [];
  for (const e of model.elements) { if (e.level !== levelId) continue; if (e.kind === "wall") pts.push(e.a, e.b); if (e.boundary) pts.push(...e.boundary); }
  if (grids) for (const g of gridsOf(model)) pts.push(g.a, g.b);
  pts.push(...extra);
  if (!pts.length) for (const e of model.elements) { const b = bboxSolid(e); if (b) pts.push([b.x0, b.y0], [b.x1, b.y1]); }
  return pts.length ? bboxOf(pts) : { x0: 0, y0: 0, x1: 1000, y1: 1000 };
}

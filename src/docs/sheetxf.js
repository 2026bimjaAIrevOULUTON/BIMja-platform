// Sheet-to-model transforms. Every scaled viewport BIMja composes knows exactly how paper maps to the model, so
// it records that mapping: a point on the sheet (paper mm) becomes a point in the model (mm) on the view plane,
// and a model point projects back onto the sheet. This is the anchor that sheet overlay in 3D, issue pins shared
// between sheets and the model, and drawing-against-model checks all build on (the approach iTwin calls a
// sheet-to-spatial transform and Revit exposes through GetModelToProjectionTransforms and
// GetProjectionToSheetTransform).

const DIR = { // u axis (right on paper), v axis (up on paper), view normal (towards the viewer), for each projection
  plan: { U: [1, 0, 0], V: [0, 1, 0], N: [0, 0, 1] },
  south: { U: [1, 0, 0], V: [0, 0, 1], N: [0, -1, 0] }, north: { U: [-1, 0, 0], V: [0, 0, 1], N: [0, 1, 0] },
  east: { U: [0, 1, 0], V: [0, 0, 1], N: [1, 0, 0] }, west: { U: [0, -1, 0], V: [0, 0, 1], N: [-1, 0, 0] },
};
const add = (a, b) => a.map((x, i) => x + b[i]), mul = (a, k) => a.map((x) => x * k), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/**
 * Viewport record for one view placed on a sheet.
 * place: { ox, oy, x0, y0, scale } where paper = [ox + (u - x0) / scale, oy + (v - y0) / scale].
 * plane: the model coordinate along the view normal where the view sits (cut height, section line, facade).
 */
export function viewport({ id, title, kind, proj, plane, depth, cut = null, place, paperBox, level = null }) {
  const d = DIR[proj]; if (!d) return { id, title, kind, anchored: false, reason: `${kind} views are not to a single plane (no transform)` };
  if (!Number.isFinite(plane)) return { id, title, kind, anchored: false, reason: "the view has no cut or projection plane" };
  const { ox, oy, x0, y0, scale } = place; const s = scale;
  // model = origin + U*u + V*v, with the plane offset along the normal axis
  const origin = [0, 0, 0]; const ax = d.N.findIndex((x) => x !== 0); origin[ax] = plane;
  const t = add(origin, add(mul(d.U, x0 - ox * s), mul(d.V, y0 - oy * s)));
  // 4x4 column-major (like three.js Matrix4.elements): paper [px, py, 0, 1] -> model [x, y, z, 1]
  const m = [...mul(d.U, s), 0, ...mul(d.V, s), 0, ...d.N, 0, ...t, 1];
  return { id, title, kind, anchored: true, source: "bimja", projection: proj, scale, level, plane, depth: depth || null, cut: cut || null, paper_box: paperBox.map((v) => Math.round(v * 100) / 100),
    u_axis: d.U, v_axis: d.V, normal: d.N, sheet_to_model: m.map((x) => Math.round(x * 1e6) / 1e6), residual_mm: 0 };
}

/** Paper point (mm) -> model point (mm) on the view plane. */
export function toModel(vp, [px, py]) { const m = vp.sheet_to_model; return [m[0] * px + m[4] * py + m[12], m[1] * px + m[5] * py + m[13], m[2] * px + m[6] * py + m[14]]; }
/** Model point (mm) -> paper point (mm), plus its signed distance from the view plane (towards the viewer is positive). */
export function toPaper(vp, p) {
  const m = vp.sheet_to_model; const t = [m[12], m[13], m[14]]; const s = vp.scale; const d = [p[0] - t[0], p[1] - t[1], p[2] - t[2]];
  return { xy: [dot(d, vp.u_axis) / s, dot(d, vp.v_axis) / s], depth: dot(d, vp.normal) };
}
/** Is a model point inside what this viewport shows (on the paper area and within the view depth)? */
export function shows(vp, p) {
  if (!vp.anchored) return false; const { xy } = toPaper(vp, p); const [x0, y0, x1, y1] = vp.paper_box;
  if (xy[0] < x0 || xy[0] > x1 || xy[1] < y0 || xy[1] > y1) return false;
  if (vp.depth) { const along = dot(p, vp.normal.map(Math.abs)); if (along < vp.depth.bottom - 1 || along > vp.depth.top + 1) return false; }
  // sections remove everything on the viewer's side of the cut: keep p[axis] >= min
  if (vp.cut) { const k = { x: 0, y: 1, z: 2 }[vp.cut.axis]; if (p[k] < vp.cut.min - 1) return false; }
  return true;
}

/** Viewport record from an imported 4x4 sheet-to-model matrix (Revit export, manual alignment). */
export function fromMatrix({ id, title, kind, m, paperBox, plane = null, depth = null, level = null, source }) {
  const invalid = (reason) => ({ id, title, kind, anchored: false, source, reason });
  if (!Array.isArray(m) || m.length !== 16 || !m.every(Number.isFinite) || !Array.isArray(paperBox) || paperBox.length !== 4 || !paperBox.every(Number.isFinite)) return invalid("invalid matrix or paper bounds");
  if (Math.abs(m[3]) > 1e-9 || Math.abs(m[7]) > 1e-9 || Math.abs(m[11]) > 1e-9 || Math.abs(m[15] - 1) > 1e-9) return invalid("the matrix is not affine");
  const U = [m[0], m[1], m[2]], V = [m[4], m[5], m[6]]; const s = Math.hypot(...U);
  if (!(s > 0) || Math.abs(Math.hypot(...V) - s) / s > 1e-3) return { id, title, kind, anchored: false, source, reason: "the matrix is not a uniform-scale projection" };
  const u = U.map((x) => x / s), v = V.map((x) => x / s); let n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  if (Math.abs(dot(u, v)) > 1e-6) return invalid("the projection axes are not orthogonal");
  const mm = [...m]; mm[8] = n[0]; mm[9] = n[1]; mm[10] = n[2];
  const isPlan = Math.abs(n[2]) > 0.999; if (isPlan && plane != null) { mm[14] = plane; mm[2] = 0; mm[6] = 0; } // plans sit at their cut plane
  const proj = isPlan ? "plan" : "custom";
  return { id, title, kind, anchored: true, source, projection: proj, scale: Math.round(s * 1000) / 1000, level, plane: isPlan ? plane : null, depth,
    paper_box: paperBox, u_axis: u, v_axis: v, normal: n, sheet_to_model: mm, residual_mm: null };
}

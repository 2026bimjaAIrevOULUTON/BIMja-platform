// Polyline bulges (DXF group 42, DWG vertex bulge) to tessellated arcs. Kept apart so the DWG reader does not pull the DXF reader into the first load.
/** Polyline vertices with DXF/DWG bulges (tan of a quarter of the included angle, + = anticlockwise) to points,
 * with each arc segment tessellated at about 10 degrees. Straight segments (bulge 0) keep their two vertices. */
export function bulgePts(pts, bulges = [], closed = false) {
  if (!bulges.some((b) => b)) return pts;
  const out = []; const n = pts.length;
  for (let i = 0; i < n; i++) {
    const a = pts[i]; out.push(a); const b = bulges[i] || 0; if (!b || (i === n - 1 && !closed)) continue;
    const c = pts[(i + 1) % n]; const th = 4 * Math.atan(b), dx = c[0] - a[0], dy = c[1] - a[1], L = Math.hypot(dx, dy); if (!(L > 0)) continue;
    const r = L / (2 * Math.sin(Math.abs(th) / 2)), h = (L / 2) / Math.tan(th / 2); // signed distance from chord midpoint to centre
    const cx = (a[0] + c[0]) / 2 - (dy / L) * h, cy = (a[1] + c[1]) / 2 + (dx / L) * h;
    const a0 = Math.atan2(a[1] - cy, a[0] - cx), k = Math.max(2, Math.ceil(Math.abs(th) / 0.17));
    for (let j = 1; j < k; j++) { const t = a0 + (th * j) / k; out.push([cx + r * Math.cos(t), cy + r * Math.sin(t), a[2] + ((c[2] ?? a[2]) - a[2]) * (j / k)]); }
  }
  return out;
}

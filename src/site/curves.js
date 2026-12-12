// Curves in site plans (contours, kerbs, tree lines, pond edges) as point lists: B-splines and ellipses.
const lerp = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

/** B-spline → points. With control points and a full knot vector it is evaluated exactly (de Boor, rational when
 * weights are given); with fit points only, a Catmull-Rom curve passes through them, as CAD draws a fit-point spline. */
export function splinePts({ degree = 3, knots = [], ctrl = [], fit = [], weights = [], closed = false, t0: ts, t1: te }) {
  if (!(ctrl.length > degree && knots.length === ctrl.length + degree + 1) && fit.length > 2 && !closed) { const f = fitSpline(fit, ts, te); if (f) ({ knots, ctrl } = f, weights = [], degree = 3); }
  const p = degree, m = ctrl.length;
  if (m > p && knots.length === m + p + 1) {
    const t0 = knots[p], t1 = knots[m], n = Math.max(16, m * 8), out = [];
    for (let s = 0; s <= n; s++) {
      const t = t0 + ((t1 - t0) * s) / n; let k = p; while (k < m - 1 && t >= knots[k + 1]) k++;
      const d = []; for (let j = 0; j <= p; j++) { const c = ctrl[k - p + j], w = weights[k - p + j] ?? 1; d.push([c[0] * w, c[1] * w, (c[2] || 0) * w, w]); }
      for (let r = 1; r <= p; r++) for (let j = p; j >= r; j--) { const i = k - p + j, den = knots[i + p - r + 1] - knots[i]; d[j] = lerp(d[j - 1], d[j], den ? (t - knots[i]) / den : 0); }
      const q = d[p]; out.push([q[0] / q[3], q[1] / q[3], q[2] / q[3]]);
    }
    return out;
  }
  const P = (fit.length >= 2 ? fit : ctrl).map((q) => [q[0], q[1], q[2] || 0]); if (P.length < 3) return P;
  const at = (i) => (closed ? P[(i + P.length) % P.length] : P[Math.max(0, Math.min(P.length - 1, i))]), out = [];
  const segs = closed ? P.length : P.length - 1;
  for (let i = 0; i < segs; i++) {
    const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    for (let s = 0; s < 8; s++) { const t = s / 8, t2 = t * t, t3 = t2 * t;
      out.push([0, 1, 2].map((k) => 0.5 * (2 * b[k] + (c[k] - a[k]) * t + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t2 + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * t3))); }
  }
  out.push(closed ? P[0] : P.at(-1)); return out;
}

/** Cubic B-spline through fit points, as CAD builds one when a file stores only the fit points: chord-length
 * parameters and the stored end tangents (estimated from the end chords when none are stored). Null when degenerate. */
export function fitSpline(fit, t0, t1) {
  const Q = fit.map((q) => [q[0], q[1], q[2] || 0]), n = Q.length - 1, d = [0];
  for (let k = 1; k <= n; k++) d.push(d[k - 1] + Math.hypot(Q[k][0] - Q[k - 1][0], Q[k][1] - Q[k - 1][1], Q[k][2] - Q[k - 1][2]));
  const L = d[n]; if (!(L > 0)) return null; const u = d.map((x) => x / L);
  const U = [0, 0, 0, 0, ...u.slice(1, n), 1, 1, 1, 1], m = n + 3; // m control points
  // a missing end tangent comes from the parabola through the three end points (Bessel end condition)
  const bessel = (a, b, c, d1, d2) => [0, 1, 2].map((i) => -((2 * d1 + d2) / (d1 * (d1 + d2))) * a[i] + ((d1 + d2) / (d1 * d2)) * b[i] - (d1 / (d2 * (d1 + d2))) * c[i]);
  const unit = (t, est) => { const v = t && Math.hypot(t[0], t[1], t[2] || 0) > 1e-12 ? t : est, l = Math.hypot(v[0], v[1], v[2] || 0) || 1; return [v[0] / l, v[1] / l, (v[2] || 0) / l]; };
  const D0 = unit(t0, n > 1 ? bessel(Q[0], Q[1], Q[2], d[1], d[2] - d[1]) : [Q[1][0] - Q[0][0], Q[1][1] - Q[0][1], Q[1][2] - Q[0][2]]);
  const D1 = unit(t1, n > 1 ? bessel(Q[n], Q[n - 1], Q[n - 2], d[n] - d[n - 1], d[n - 1] - d[n - 2]).map((v) => -v) : [Q[n][0] - Q[n - 1][0], Q[n][1] - Q[n - 1][1], Q[n][2] - Q[n - 1][2]]);
  const P = Array.from({ length: m }, () => [0, 0, 0]); P[0] = Q[0]; P[m - 1] = Q[n];
  P[1] = Q[0].map((v, i) => v + ((u[1] * L) / 3) * D0[i]); P[m - 2] = Q[n].map((v, i) => v - (((1 - u[n - 1]) * L) / 3) * D1[i]);
  const N = n - 1; if (N < 1) return { knots: U, ctrl: P };
  const basis = (i, t) => { // cubic basis N_i,3(t) by Cox-de Boor
    const B = (j, k) => { if (k === 0) return (U[j] <= t && t < U[j + 1]) || (t === 1 && U[j + 1] === 1 && U[j] < 1) ? 1 : 0;
      const a = U[j + k] - U[j], b = U[j + k + 1] - U[j + 1]; return (a ? ((t - U[j]) / a) * B(j, k - 1) : 0) + (b ? ((U[j + k + 1] - t) / b) * B(j + 1, k - 1) : 0); };
    return B(i, 3); };
  // rows k = 1..n-1, unknowns P2..P(m-3); banded, so eliminate without pivoting within the band
  const A = [], R = [];
  for (let k = 1; k <= N; k++) { const row = new Float64Array(N), rhs = Q[k].slice();
    for (let i = 0; i < m; i++) { const b = basis(i, u[k]); if (!b) continue; if (i >= 2 && i <= m - 3) row[i - 2] = b; else for (let c = 0; c < 3; c++) rhs[c] -= b * P[i][c]; }
    A.push(row); R.push(rhs); }
  for (let i = 0; i < N; i++) { const piv = A[i][i]; if (Math.abs(piv) < 1e-14) return null;
    for (let r = i + 1; r < Math.min(N, i + 4); r++) { const f = A[r][i] / piv; if (!f) continue; for (let c = i; c < Math.min(N, i + 4); c++) A[r][c] -= f * A[i][c]; for (let c = 0; c < 3; c++) R[r][c] -= f * R[i][c]; } }
  for (let i = N - 1; i >= 0; i--) { const x = R[i].slice(); for (let c = i + 1; c < Math.min(N, i + 4); c++) for (let k = 0; k < 3; k++) x[k] -= A[i][c] * P[c + 2][k]; P[i + 2] = x.map((v) => v / A[i][i]); }
  return { knots: U, ctrl: P };
}

/** Ellipse or elliptical arc → points. `major` is the major-axis end point relative to the centre; angles in radians. */
export function ellipsePts(c, major, ratio, a0 = 0, a1 = 2 * Math.PI) {
  if (a1 <= a0) a1 += 2 * Math.PI;
  const n = Math.max(8, Math.ceil((a1 - a0) / 0.17)), mn = [-major[1] * ratio, major[0] * ratio];
  return Array.from({ length: n + 1 }, (_, k) => { const a = a0 + ((a1 - a0) * k) / n, cs = Math.cos(a), sn = Math.sin(a);
    return [c[0] + major[0] * cs + mn[0] * sn, c[1] + major[1] * cs + mn[1] * sn, c[2] || 0]; });
}

/** A DXF SPLINE or ELLIPSE (as a polyline) or a block ATTRIB (as text), from its group code pairs. Kept out of the first load. */
export function dxfCurve(type, g, layer) {
  const num = (v) => parseFloat(v), one = (code, d) => { const p = g.find(([c]) => c === code); return p ? num(p[1]) : d; };
  if (type === "ATTRIB") { const t = (g.find(([c]) => c === 1)?.[1] || "").trim(); return { type: "text", layer, pts: t ? [[one(10), one(20), one(30, 0)]] : [], text: t, h: one(40, 0) }; }
  if (type === "ELLIPSE") { const a0 = one(41, 0), a1 = one(42, 2 * Math.PI);
    return { type: "polyline", layer, closed: Math.abs(a1 - a0 - 2 * Math.PI) < 1e-6, pts: ellipsePts([one(10), one(20), one(30, 0)], [one(11), one(21)], one(40, 1), a0, a1) }; }
  const cp = [], fp = [], kn = [], w = []; // 10/20/30 control points, 11/21/31 fit points, 40 knots, 41 weights, 12/13 end tangents
  for (const [c, v] of g) { const x = num(v); if (c === 10) cp.push([x, NaN, 0]); else if (c === 20 && cp.length) cp.at(-1)[1] = x; else if (c === 30 && cp.length) cp.at(-1)[2] = x;
    else if (c === 11) fp.push([x, NaN, 0]); else if (c === 21 && fp.length) fp.at(-1)[1] = x; else if (c === 31 && fp.length) fp.at(-1)[2] = x; else if (c === 40) kn.push(x); else if (c === 41) w.push(x); }
  const t = (code) => { const x = one(code, NaN); return Number.isFinite(x) ? [x, one(code + 10, 0), one(code + 20, 0)] : null; };
  const closed = !!(one(70, 0) & 1);
  return { type: "polyline", layer, closed, pts: splinePts({ degree: one(71, 3), knots: kn, ctrl: cp, fit: fp, weights: w, closed, t0: t(12), t1: t(13) }) };
}

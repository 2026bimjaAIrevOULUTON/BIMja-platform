// Construction documentation drafting kit: the shared vocabulary every construction drawing uses, so sheets of
// different disciplines read as one set. Paper units are millimetres (origin bottom-left, y up).
//
// Line widths: ISO 128-2:2022 series (0.13, 0.18, 0.25, 0.35, 0.5, 0.7, 1, 1.4, 2). Group 0.5 for A0–A1:
//   cut 0.7, outline 0.5, primary 0.35, secondary 0.25, thin 0.18, fine 0.13.
// Lettering: ISO 3098 nominal heights 1.8, 2.5, 3.5, 5, 7, 10 mm; 1.8 is the minimum anywhere on a sheet.
// Material hatching: IS 962:1989 / ISO 128-50 conventions (brick 45°, concrete stipple, RCC stipple + hatch, earth,
// insulation zigzag, timber grain, glass, screed/plaster fine dots, stone cross-hatch, membrane heavy line).
// Symbols: IEC 60617 (electrical), ISO 14617 / ISO 6412 (piping and process), IS 962 (doors, levels, callouts).

export const LW = { cut: 0.7, outline: 0.5, primary: 0.35, secondary: 0.25, thin: 0.18, fine: 0.13, heavy: 1 };
export const ISO_WIDTHS = [0, 0.13, 0.18, 0.25, 0.35, 0.5, 0.7, 1, 1.4, 2];
export const TH = { sheet: 7, title: 5, sub: 3.5, label: 2.5, note: 2.5, small: 1.8 };
export const COL = { black: "#000000", grey: "#8a8a8a", light: "#bdbdbd", poche: "#4d4d4d", fillLight: "#ececec", red: "#c8102e", green: "#1b7f3a", blue: "#1f4e9c", yellow: "#d4a017", cyan: "#0091a8", magenta: "#9c2a8c", white: "#ffffff" };

export const tw = (s, h, bold = false) => String(s).length * h * (bold ? 0.6 : 0.55); // conservative Helvetica advance
export const fmtLevel = (mm) => `${mm >= 0 ? "+" : "−"}${(Math.abs(mm) / 1000).toFixed(3)}`;
export const fmtMM = (mm) => String(Math.round(mm));
export const bboxOf = (pts) => pts.reduce((q, p) => ({ x0: Math.min(q.x0, p[0]), y0: Math.min(q.y0, p[1]), x1: Math.max(q.x1, p[0]), y1: Math.max(q.y1, p[1]) }), { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity });
export const circlePts = (c, r, n = 24) => Array.from({ length: n }, (_, i) => [c[0] + r * Math.cos((2 * Math.PI * i) / n), c[1] + r * Math.sin((2 * Math.PI * i) / n)]);
export const arcPts = (c, r, a0, a1, n = 12) => Array.from({ length: n + 1 }, (_, i) => { const a = a0 + ((a1 - a0) * i) / n; return [c[0] + r * Math.cos(a), c[1] + r * Math.sin(a)]; });
export const clean = (s, n = 120) => String(s ?? "").replace(/[\u0000-\u001f]/g, " ").slice(0, n);

/** A pen bound to an item list and a default layer. */
export function pen(items, layer = "BJ-DRAW") {
  const L = (o) => o.layer || layer;
  const line = (a, b, w = LW.secondary, o = {}) => items.push({ t: "line", p: [a, b], w, layer: L(o), ...(o.col ? { col: o.col } : {}), ...(o.dash ? { dash: o.dash } : {}) });
  const polyline = (pts, w = LW.secondary, o = {}) => { for (let i = 0; i < pts.length - 1; i++) line(pts[i], pts[i + 1], w, o); };
  const poly = (pts, o = {}) => items.push({ t: "poly", pts, w: o.w ?? LW.secondary, fill: o.fill ?? null, layer: L(o), ...(o.col ? { col: o.col } : {}) });
  const rect = (x0, y0, x1, y1, o = {}) => poly([[x0, y0], [x1, y0], [x1, y1], [x0, y1]], o);
  const text = (at, s, h = TH.label, o = {}) => items.push({ t: "text", at, text: clean(s, 200), h: Math.max(TH.small, h), align: o.align || "start", bold: !!o.bold, layer: o.layer || "BJ-TEXT", ...(o.rot ? { rot: o.rot } : {}), ...(o.col ? { col: o.col } : {}) });
  const circle = (c, r, o = {}) => poly(circlePts(c, r, o.n || 24), o);
  const arc = (c, r, a0, a1, w = LW.thin, o = {}) => polyline(arcPts(c, r, a0, a1, o.n || 12), w, o);
  return { items, line, polyline, poly, rect, text, circle, arc };
}

/** Collision-avoiding label placement on paper; qa() lists overlaps and labels that found no place. */
export function placer(bounds) {
  const placed = [], missing = [];
  const rectOf = (at, s, h, align = "start", bold = false) => { const w = tw(s, h, bold); const x0 = align === "middle" ? at[0] - w / 2 : align === "end" ? at[0] - w : at[0]; return { x0, y0: at[1] - h * 0.25, x1: x0 + w, y1: at[1] + h * 0.95 }; };
  const hit = (r, gap = 0.4) => placed.some((q) => r.x0 < q.x1 + gap && r.x1 > q.x0 - gap && r.y0 < q.y1 + gap && r.y1 > q.y0 - gap);
  const inside = (r) => !bounds || (r.x0 >= bounds.x0 && r.x1 <= bounds.x1 && r.y0 >= bounds.y0 && r.y1 <= bounds.y1);
  return {
    placed, missing, rectOf,
    block(r, txt = "") { placed.push({ ...r, txt }); },
    /** Try candidate anchors in order; place the text at the first free one. Returns the anchor or null. */
    put(P, cands, s, h, o = {}) {
      for (const at of cands) { const r = rectOf(at, s, h, o.align, o.bold); if (!hit(r) && inside(r)) { placed.push({ ...r, txt: s }); P.text(at, s, h, o); return at; } }
      missing.push(String(s)); return null;
    },
    qa() { const ov = []; for (let i = 0; i < placed.length; i++) for (let j = i + 1; j < placed.length; j++) { const a = placed[i], b = placed[j]; if (a.txt && b.txt && a.x0 < b.x1 - 0.05 && a.x1 > b.x0 + 0.05 && a.y0 < b.y1 - 0.05 && a.y1 > b.y0 + 0.05) ov.push([a.txt, b.txt]); } return { overlaps: ov, missing: [...missing], small: [], tags: placed.length }; },
  };
}

/** A ruled table. Columns size to content within maxW; long cells are shortened with an ellipsis. Returns the y below it. */
export function table(items, x, y, { title, head, rows, maxW = 0, h = 2.2, rowH = 6, layer = "BJ-TABLE", widths = null, note = null }) {
  const P = pen(items, layer);
  let cw = widths || head.map((hd, i) => Math.min(80, Math.max(12, h * 0.6 * Math.max(String(hd).length, ...rows.map((r) => String(r[i] ?? "").length)) + 4)));
  const tot = cw.reduce((a, b) => a + b, 0); if (maxW && tot > maxW) cw = cw.map((c) => (c * maxW) / tot);
  const fit = (v, w) => { const n = Math.max(2, Math.floor((w - 2.5) / (h * 0.55))); const t = String(v ?? ""); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };
  const W = cw.reduce((a, b) => a + b, 0);
  if (title) { P.text([x, y], title, TH.sub, { bold: true, layer }); y -= 6; }
  const top = y;
  const row = (vals, bold) => { let cx = x; vals.forEach((v, i) => { P.text([cx + 1.2, y - rowH + 1.8], fit(v, cw[i]), h, { bold, layer }); cx += cw[i]; }); y -= rowH; P.line([x, y], [x + W, y], bold ? LW.primary : LW.fine, { layer }); };
  P.line([x, top], [x + W, top], LW.primary, { layer }); row(head, true); rows.forEach((r) => row(r, false));
  let cx = x; for (const c of [0, ...cw]) { cx += c; P.line([cx, top], [cx, y], LW.fine, { layer }); }
  if (note) { y -= 4; P.text([x, y], note, TH.small, { layer }); }
  return y;
}
/** Rows that fit in a height with a titled table. */
export const rowsFit = (height, rowH = 6, chrome = 20) => Math.max(1, Math.floor((height - chrome) / rowH));

/** Grid bubble: a circle with the grid name, ISO 4157 / NCS style. */
export function gridBubble(P, c, label, r = 4.5) { P.circle(c, r, { w: LW.secondary, fill: COL.white }); P.text([c[0], c[1] - 1.3], label, 3.5, { align: "middle", bold: true }); }
/** Level datum: filled half triangle on a reference line, value above (IS 962 / ISO 4067 style). */
export function levelMark(P, at, label, mm, { len = 28, side = 1 } = {}) {
  const [x, y] = at; P.line([x, y], [x + side * len, y], LW.thin); P.poly([[x, y], [x - 2.2, y + 3.2], [x + 2.2, y + 3.2]], { w: LW.thin, fill: null });
  P.poly([[x, y], [x, y + 3.2], [x + 2.2 * side, y + 3.2]], { w: 0, fill: COL.black });
  P.text([x + side * 3.5, y + 1.2], `${fmtLevel(mm)}`, TH.label, { bold: true, align: side > 0 ? "start" : "end" }); if (label) P.text([x + side * 3.5, y + 4.8], label, TH.small, { align: side > 0 ? "start" : "end" });
}
/** Detail / section reference bubble: number over sheet, split by a line (IS 962, US NCS UDS). */
export function refBubble(P, c, num, sheet = "", r = 5.5) { P.circle(c, r, { w: LW.secondary, fill: COL.white }); P.line([c[0] - r, c[1]], [c[0] + r, c[1]], LW.thin); P.text([c[0], c[1] + 1.2], num, 2.5, { align: "middle", bold: true }); P.text([c[0], c[1] - 3.6], sheet || "—", TH.small, { align: "middle" }); }
/** Section mark: chain line with bubbles and view-direction arrows at both ends. */
export function sectionMark(P, a, b, name, sheet = "", look = 1) {
  P.line(a, b, LW.primary, { dash: "center" }); const d = [b[0] - a[0], b[1] - a[1]]; const L = Math.hypot(...d) || 1; const u = [d[0] / L, d[1] / L], n = [-u[1] * look, u[0] * look];
  for (const e of [a, b]) { const c = [e[0] + n[0] * 7, e[1] + n[1] * 7]; P.poly([[e[0] + n[0] * 1.5 - u[0] * 3, e[1] + n[1] * 1.5 - u[1] * 3], [e[0] + n[0] * 1.5 + u[0] * 3, e[1] + n[1] * 1.5 + u[1] * 3], [e[0] + n[0] * 5.5, e[1] + n[1] * 5.5]], { w: 0, fill: COL.black }); refBubble(P, c, name, sheet, 4.5); }
}
/** View title: number in a circle, title underlined, scale below (ISO 128-33 / NCS UDS). */
export function viewTitle(P, at, num, title, scaleText, width = 80) {
  const [x, y] = at; P.circle([x + 4.5, y + 1.5], 4.5, { w: LW.primary }); P.text([x + 4.5, y], String(num), 3.5, { align: "middle", bold: true });
  P.text([x + 12, y + 0.5], String(title).toUpperCase(), TH.sub, { bold: true }); P.line([x + 11, y - 1.8], [x + Math.max(width, 12 + tw(title, TH.sub, true)), y - 1.8], LW.outline); if (scaleText) P.text([x + 12, y - 6], scaleText, TH.label);
}
/** Linear dimension between a and b offset by `off` paper mm (positive to the left of a→b), architectural ticks. */
export function dim(P, a, b, off, label, { h = TH.label, ext = true } = {}) {
  const d = [b[0] - a[0], b[1] - a[1]]; const L = Math.hypot(...d) || 1; const u = [d[0] / L, d[1] / L], n = [-u[1], u[0]];
  const A = [a[0] + n[0] * off, a[1] + n[1] * off], B = [b[0] + n[0] * off, b[1] + n[1] * off];
  if (ext) for (const [p, q] of [[a, A], [b, B]]) P.line([p[0] + n[0] * Math.sign(off) * 1.2, p[1] + n[1] * Math.sign(off) * 1.2], [q[0] + n[0] * Math.sign(off) * 1.5, q[1] + n[1] * Math.sign(off) * 1.5], LW.fine);
  P.line([A[0] - u[0] * 1.5, A[1] - u[1] * 1.5], [B[0] + u[0] * 1.5, B[1] + u[1] * 1.5], LW.thin);
  for (const q of [A, B]) P.line([q[0] - (u[0] + n[0]) * 1.1, q[1] - (u[1] + n[1]) * 1.1], [q[0] + (u[0] + n[0]) * 1.1, q[1] + (u[1] + n[1]) * 1.1], LW.primary);
  let rot = (Math.atan2(u[1], u[0]) * 180) / Math.PI; if (rot > 90.5) rot -= 180; if (rot < -89.5) rot += 180;
  const m = [(A[0] + B[0]) / 2 + n[0] * 1.1, (A[1] + B[1]) / 2 + n[1] * 1.1];
  if (label != null && L > tw(label, h) + 2) P.text(Math.abs(rot) > 45 ? [m[0] - 0.6, m[1]] : m, label, h, { align: "middle", rot: Math.abs(rot) > 0.5 ? rot : 0 });
  else if (label != null) P.text([B[0] + u[0] * 2.5 + n[0] * 1.1, B[1] + u[1] * 2.5 + n[1] * 1.1], label, h, { rot: Math.abs(rot) > 0.5 ? rot : 0 });
}
/** Leader with an arrow at `to` and a note at `from` (ISO 128-2 §9). */
export function leader(P, from, to, note, { h = TH.label, align = null } = {}) {
  P.line(from, to, LW.thin); const d = [to[0] - from[0], to[1] - from[1]]; const L = Math.hypot(...d) || 1; const u = [d[0] / L, d[1] / L], n = [-u[1], u[0]];
  P.poly([to, [to[0] - u[0] * 2.5 + n[0] * 0.7, to[1] - u[1] * 2.5 + n[1] * 0.7], [to[0] - u[0] * 2.5 - n[0] * 0.7, to[1] - u[1] * 2.5 - n[1] * 0.7]], { w: 0, fill: COL.black });
  const left = align ? align === "end" : to[0] > from[0]; const sh = [from[0] + (left ? -6 : 6), from[1]]; P.line(from, sh, LW.thin);
  for (const [i, part] of String(note).split("\n").entries()) P.text([sh[0] + (left ? -1 : 1), sh[1] - 0.8 - i * (h * 1.5)], part, h, { align: left ? "end" : "start" });
}
/** Break line (long, with a zigzag in the middle). */
export function breakLine(P, a, b) { const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; const d = [b[0] - a[0], b[1] - a[1]]; const L = Math.hypot(...d) || 1; const u = [d[0] / L, d[1] / L], n = [-u[1], u[0]];
  P.polyline([a, [m[0] - u[0] * 2, m[1] - u[1] * 2], [m[0] - u[0] + n[0] * 2.5, m[1] - u[1] + n[1] * 2.5], [m[0] + u[0] - n[0] * 2.5, m[1] + u[1] - n[1] * 2.5], [m[0] + u[0] * 2, m[1] + u[1] * 2], b], LW.thin); }
export function northArrow(P, c, size = 1) { P.circle(c, 6 * size, { w: LW.thin }); P.poly([[c[0], c[1] + 8 * size], [c[0] + 3 * size, c[1] - 4 * size], [c[0], c[1] - 1.5 * size]], { w: LW.thin, fill: COL.black }); P.poly([[c[0], c[1] + 8 * size], [c[0] - 3 * size, c[1] - 4 * size], [c[0], c[1] - 1.5 * size]], { w: LW.thin }); P.text([c[0], c[1] + 9.5 * size], "N", 3.5, { align: "middle", bold: true }); }
export function scaleBar(P, at, s) { const step = s <= 20 ? 100 : s <= 50 ? 500 : s <= 100 ? 1000 : s <= 200 ? 2000 : 5000; const seg = step / s; for (let i = 0; i < 4; i++) P.rect(at[0] + i * seg, at[1], at[0] + (i + 1) * seg, at[1] + 2, { w: LW.thin, fill: i % 2 ? null : COL.black });
  for (let i = 0; i <= 4; i++) P.text([at[0] + i * seg, at[1] + 3], `${(i * step) / 1000}`, TH.small, { align: "middle" }); P.text([at[0] + 4 * seg + 3, at[1] + 0.2], `m  (1:${s})`, TH.small); }
/** Revision cloud around a rectangle. */
export function cloud(P, x0, y0, x1, y1, r = 3) { const pts = [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]]; for (let k = 0; k < 4; k++) { const a = pts[k], b = pts[k + 1]; const L = Math.hypot(b[0] - a[0], b[1] - a[1]); const n = Math.max(1, Math.round(L / (2 * r))); const ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
  for (let i = 0; i < n; i++) { const c = [a[0] + ((b[0] - a[0]) * (i + 0.5)) / n, a[1] + ((b[1] - a[1]) * (i + 0.5)) / n]; P.arc(c, L / n / 2, ang + Math.PI, ang + 2 * Math.PI, LW.secondary, { n: 8 }); } } }

// ---------------------------------------------------------------- hatching (IS 962 / ISO 128-50 material conventions)
/** Points where a line through `o` with direction `u` crosses polygon `pts`, as parameters t, sorted. */
function cuts(pts, o, u) { const ts = []; for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; const e = [b[0] - a[0], b[1] - a[1]]; const den = u[0] * e[1] - u[1] * e[0]; if (Math.abs(den) < 1e-12) continue;
  const w = [a[0] - o[0], a[1] - o[1]]; const t = (w[0] * e[1] - w[1] * e[0]) / den, s = (w[0] * u[1] - w[1] * u[0]) / den; if (s >= 0 && s < 1) ts.push(t); } return ts.sort((p, q) => p - q); }
export function hatchLines(P, pts, { angle = 45, spacing = 1.5, w = LW.fine, col = null, dash = null, offset = 0 } = {}) {
  const a = (angle * Math.PI) / 180, u = [Math.cos(a), Math.sin(a)], n = [-u[1], u[0]]; const b = bboxOf(pts); const c = [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2]; const R = Math.hypot(b.x1 - b.x0, b.y1 - b.y0) / 2 + spacing;
  for (let k = -R + (offset % spacing); k <= R; k += spacing) { const o = [c[0] + n[0] * k, c[1] + n[1] * k]; const ts = cuts(pts, o, u); for (let i = 0; i + 1 < ts.length; i += 2) P.line([o[0] + u[0] * ts[i], o[1] + u[1] * ts[i]], [o[0] + u[0] * ts[i + 1], o[1] + u[1] * ts[i + 1]], w, { ...(col ? { col } : {}), ...(dash ? { dash } : {}), layer: "BJ-HATCH" }); }
}
export const inPoly = (p, pts) => { let inside = false; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const a = pts[i], b = pts[j]; if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1] || 1e-12) + a[0]) inside = !inside; } return inside; };
const rnd = (seed) => { let s = seed >>> 0 || 1; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); };
/** Concrete stipple: small triangles and dots, deterministic. */
export function stipple(P, pts, { density = 0.35, seed = 7, triangles = true } = {}) {
  const b = bboxOf(pts); const r = rnd(seed + Math.round(b.x0 * 13 + b.y0 * 7)); const n = Math.min(900, Math.round((b.x1 - b.x0) * (b.y1 - b.y0) * density / 4));
  for (let i = 0; i < n; i++) { const p = [b.x0 + r() * (b.x1 - b.x0), b.y0 + r() * (b.y1 - b.y0)]; if (!inPoly(p, pts)) continue;
    if (triangles && i % 5 === 0) { const s = 0.5 + r() * 0.4, a = r() * Math.PI; P.poly([0, 1, 2].map((k) => [p[0] + s * Math.cos(a + (k * 2 * Math.PI) / 3), p[1] + s * Math.sin(a + (k * 2 * Math.PI) / 3)]), { w: LW.fine, layer: "BJ-HATCH" }); }
    else P.poly([[p[0], p[1]], [p[0] + 0.16, p[1]], [p[0] + 0.16, p[1] + 0.16], [p[0], p[1] + 0.16]], { w: 0, fill: COL.black, layer: "BJ-HATCH" }); }
}
/** Hatch a polygon with a named material; the boundary is drawn too unless outline:false. */
export function hatch(P, pts, mat, { outline = true, w = LW.secondary, scale = 1 } = {}) {
  const m = String(mat || "").toLowerCase(); const sp = (v) => v * Math.max(0.6, Math.min(1.6, scale));
  if (/rcc|reinforced/.test(m)) { stipple(P, pts, { density: 0.3 }); hatchLines(P, pts, { angle: 45, spacing: sp(3) }); }
  else if (/pcc|lean|blinding|concrete|screed bed/.test(m)) stipple(P, pts, { density: 0.35 });
  else if (/brick|masonry|block|aac/.test(m)) hatchLines(P, pts, { angle: 45, spacing: sp(1.2) });
  else if (/stone|granite|marble|kota|tile/.test(m)) { hatchLines(P, pts, { angle: 45, spacing: sp(2.2) }); hatchLines(P, pts, { angle: 135, spacing: sp(2.2) }); }
  else if (/earth|soil|fill|ground/.test(m)) { hatchLines(P, pts, { angle: 60, spacing: sp(2.5), dash: "dashed" }); }
  else if (/insul|xps|eps|wool/.test(m)) { const b = bboxOf(pts); const hor = b.x1 - b.x0 >= b.y1 - b.y0; const t = hor ? b.y1 - b.y0 : b.x1 - b.x0, L = hor ? b.x1 - b.x0 : b.y1 - b.y0; const zz = []; for (let s = 0, k = 0; s <= L + 1e-6; s += t / 2, k++) zz.push(hor ? [b.x0 + s, k % 2 ? b.y1 : b.y0] : [k % 2 ? b.x1 : b.x0, b.y0 + s]); P.polyline(zz, LW.fine, { layer: "BJ-HATCH" }); }
  else if (/timber|wood|ply|board/.test(m)) hatchLines(P, pts, { angle: 0, spacing: sp(0.9) });
  else if (/glass|glaz/.test(m)) hatchLines(P, pts, { angle: 45, spacing: sp(4), w: LW.fine });
  else if (/plaster|render|screed|mortar|putty|grout/.test(m)) stipple(P, pts, { density: 0.9, triangles: false });
  else if (/steel|metal|aluminium|ms /.test(m)) P.poly(pts, { w: 0, fill: COL.poche, layer: "BJ-HATCH" });
  else if (/membrane|waterproof|bitumen|dpc/.test(m)) P.poly(pts, { w: 0, fill: COL.black, layer: "BJ-HATCH" });
  if (outline) P.poly(pts, { w });
}
export const MATERIAL_LEGEND = [["Brickwork / blockwork", "brick"], ["Plain cement concrete (PCC)", "pcc"], ["Reinforced cement concrete (RCC)", "rcc"], ["Stone / tile", "stone"], ["Earth / compacted fill", "earth"], ["Thermal insulation", "insulation"], ["Timber", "timber"], ["Plaster / screed", "plaster"], ["Glass", "glass"], ["Steel", "steel"], ["Waterproofing membrane / DPC", "membrane"]];

// ---------------------------------------------------------------- symbols
/** IEC 60617 / IS 12032 single-line symbols, drawn centred at c with size s (paper mm). Returns the [top, bottom] connection points. */
export function iec(P, kind, c, s = 6, label = "") {
  const [x, y] = c; const top = [x, y + s], bot = [x, y - s];
  switch (kind) {
    case "transformer": P.circle([x, y + s * 0.3], s * 0.5, { w: LW.secondary }); P.circle([x, y - s * 0.3], s * 0.5, { w: LW.secondary }); P.line(top, [x, y + s * 0.8]); P.line(bot, [x, y - s * 0.8]); break;
    case "generator": P.circle([x, y], s * 0.6, { w: LW.secondary }); P.text([x, y - 1.2], "G", 3, { align: "middle", bold: true }); P.line(top, [x, y + s * 0.6]); P.line(bot, [x, y - s * 0.6]); break;
    case "breaker": P.line(top, [x, y + s * 0.4]); P.line([x, y + s * 0.4], [x + s * 0.35, y - s * 0.3]); P.line([x - 1, y + s * 0.4 - 1], [x + 1, y + s * 0.4 + 1]); P.line([x - 1, y + s * 0.4 + 1], [x + 1, y + s * 0.4 - 1]); P.line([x, y - s * 0.4], bot); break;
    case "isolator": P.line(top, [x, y + s * 0.4]); P.line([x, y + s * 0.4], [x + s * 0.35, y - s * 0.3]); P.line([x - 1, y + s * 0.4], [x + 1, y + s * 0.4], LW.primary); P.line([x, y - s * 0.4], bot); break;
    case "fuse": P.line(top, bot); P.rect(x - s * 0.18, y - s * 0.4, x + s * 0.18, y + s * 0.4, { w: LW.secondary }); break;
    case "ups": P.rect(x - s * 0.7, y - s * 0.55, x + s * 0.7, y + s * 0.55, { w: LW.secondary }); P.line([x - s * 0.7, y - s * 0.55], [x + s * 0.7, y + s * 0.55], LW.thin); P.text([x - s * 0.35, y + s * 0.05], "~", 3, { align: "middle" }); P.text([x + s * 0.35, y - s * 0.45], "=", 3, { align: "middle" }); P.line(top, [x, y + s * 0.55]); P.line(bot, [x, y - s * 0.55]); break;
    case "battery": P.line(top, [x, y + 1.2]); P.line([x - s * 0.5, y + 1.2], [x + s * 0.5, y + 1.2], LW.primary); P.line([x - s * 0.25, y - 0.6], [x + s * 0.25, y - 0.6], LW.cut); P.line([x, y - 0.6], bot); break;
    case "meter": P.circle([x, y], s * 0.45, { w: LW.secondary }); P.text([x, y - 1], "kWh", 1.8, { align: "middle" }); P.line(top, [x, y + s * 0.45]); P.line(bot, [x, y - s * 0.45]); break;
    case "board": P.rect(x - s * 0.8, y - s * 0.45, x + s * 0.8, y + s * 0.45, { w: LW.secondary }); P.line(top, [x, y + s * 0.45]); P.line(bot, [x, y - s * 0.45]); break;
    case "earth": P.line(top, [x, y]); for (let i = 0; i < 3; i++) P.line([x - s * (0.5 - i * 0.15), y - i * 1.2], [x + s * (0.5 - i * 0.15), y - i * 1.2], LW.secondary); return [top, [x, y]];
    case "motor": P.circle([x, y], s * 0.55, { w: LW.secondary }); P.text([x, y - 1.2], "M", 3, { align: "middle", bold: true }); P.line(top, [x, y + s * 0.55]); break;
    default: P.rect(x - s * 0.7, y - s * 0.45, x + s * 0.7, y + s * 0.45, { w: LW.secondary }); P.line(top, [x, y + s * 0.45]); P.line(bot, [x, y - s * 0.45]);
  }
  if (label) P.text([x + s + 1.5, y - 0.8], label, TH.label);
  return [top, bot];
}
/** ISO 14617 / ISO 6412 process and piping symbols on a horizontal run through c (flow left to right). */
export function pid(P, kind, c, s = 4) {
  const [x, y] = c;
  switch (kind) {
    case "pump": P.circle([x, y], s, { w: LW.secondary }); P.poly([[x - s * 0.55, y - s * 0.6], [x + s * 0.8, y], [x - s * 0.55, y + s * 0.6]], { w: LW.thin }); break;
    case "valve": P.poly([[x - s * 0.8, y + s * 0.5], [x + s * 0.8, y - s * 0.5], [x + s * 0.8, y + s * 0.5], [x - s * 0.8, y - s * 0.5]], { w: LW.secondary }); break;
    case "check": P.poly([[x - s * 0.8, y + s * 0.5], [x + s * 0.8, y - s * 0.5], [x + s * 0.8, y + s * 0.5], [x - s * 0.8, y - s * 0.5]], { w: LW.secondary }); P.poly([[x - s * 0.8, y + s * 0.5], [x, y], [x - s * 0.8, y - s * 0.5]], { w: 0, fill: COL.black }); break;
    case "strainer": P.poly([[x - s * 0.7, y + s * 0.4], [x + s * 0.7, y + s * 0.4], [x, y - s * 0.7]], { w: LW.secondary }); hatchLines(P, [[x - s * 0.7, y + s * 0.4], [x + s * 0.7, y + s * 0.4], [x, y - s * 0.7]], { angle: 45, spacing: 0.8 }); break;
    case "hx": P.circle([x, y], s, { w: LW.secondary }); P.polyline([[x - s, y - s * 0.3], [x - s * 0.4, y + s * 0.4], [x + s * 0.2, y - s * 0.4], [x + s * 0.8, y + s * 0.3]], LW.thin); break;
    case "tank": P.rect(x - s * 1.2, y - s * 1.4, x + s * 1.2, y + s * 1.4, { w: LW.secondary }); P.arc([x, y + s * 1.4], s * 1.2, 0, Math.PI, LW.secondary); break;
    case "flange": P.line([x - 0.6, y - s * 0.6], [x - 0.6, y + s * 0.6], LW.primary); P.line([x + 0.6, y - s * 0.6], [x + 0.6, y + s * 0.6], LW.primary); break;
    case "reducer": P.poly([[x - s * 0.6, y - s * 0.5], [x + s * 0.6, y - s * 0.25], [x + s * 0.6, y + s * 0.25], [x - s * 0.6, y + s * 0.5]], { w: LW.secondary }); break;
    case "meter": P.circle([x, y], s * 0.7, { w: LW.secondary }); P.text([x, y - 0.9], "FM", 1.8, { align: "middle" }); break;
    case "gauge": P.line([x, y], [x, y + s]); P.circle([x, y + s * 1.6], s * 0.6, { w: LW.thin }); P.text([x, y + s * 1.3], "PI", 1.8, { align: "middle" }); break;
    default: P.rect(x - s, y - s * 0.7, x + s, y + s * 0.7, { w: LW.secondary });
  }
}
/** Weld marks for isometrics: shop weld = filled dot; field weld = dot with flag "FW" (ISO 6412-2). */
export function weld(P, c, field = false, num = null) { P.circle(c, 0.9, { w: 0, fill: COL.black, n: 12 }); if (field) { P.line(c, [c[0], c[1] + 4], LW.thin); P.poly([[c[0], c[1] + 4], [c[0] + 3, c[1] + 3.2], [c[0], c[1] + 2.4]], { w: 0, fill: COL.black }); P.text([c[0] + 3.5, c[1] + 2.4], "FW", TH.small); } if (num != null) P.text([c[0] - 1.4, c[1] - 3.2], num, TH.small, { align: "end" }); }

// ---------------------------------------------------------------- clipping (crop a view to a window)
export function clipSeg(a, b, r) { let t0 = 0, t1 = 1; const dx = b[0] - a[0], dy = b[1] - a[1];
  for (const [p, q] of [[-dx, a[0] - r.x0], [dx, r.x1 - a[0]], [-dy, a[1] - r.y0], [dy, r.y1 - a[1]]]) { if (Math.abs(p) < 1e-12) { if (q < 0) return null; continue; } const t = q / p; if (p < 0) { if (t > t1) return null; if (t > t0) t0 = t; } else { if (t < t0) return null; if (t < t1) t1 = t; } }
  return [[a[0] + dx * t0, a[1] + dy * t0], [a[0] + dx * t1, a[1] + dy * t1]]; }
export function clipPoly(pts, r) { let out = pts;
  for (const [inside, cross] of [[(p) => p[0] >= r.x0, (a, b) => [r.x0, a[1] + ((b[1] - a[1]) * (r.x0 - a[0])) / (b[0] - a[0])]], [(p) => p[0] <= r.x1, (a, b) => [r.x1, a[1] + ((b[1] - a[1]) * (r.x1 - a[0])) / (b[0] - a[0])]], [(p) => p[1] >= r.y0, (a, b) => [a[0] + ((b[0] - a[0]) * (r.y0 - a[1])) / (b[1] - a[1]), r.y0]], [(p) => p[1] <= r.y1, (a, b) => [a[0] + ((b[0] - a[0]) * (r.y1 - a[1])) / (b[1] - a[1]), r.y1]]]) {
    const inp = out; out = []; for (let i = 0; i < inp.length; i++) { const a = inp[i], b = inp[(i + 1) % inp.length]; const ia = inside(a), ib = inside(b); if (ia) out.push(a); if (ia !== ib) out.push(cross(a, b)); } if (!out.length) return []; }
  return out; }
/** Crop view prims ({lines, polys, texts}) to a model-space rectangle. */
export function cropPrims(prims, r) {
  return { lines: prims.lines.map((l) => { const c = clipSeg(l.p[0], l.p[1], r); return c ? { ...l, p: c } : null; }).filter(Boolean),
    polys: prims.polys.map((p) => { const c = clipPoly(p.pts, r); return c.length >= 3 ? { ...p, pts: c } : null; }).filter(Boolean),
    texts: prims.texts.filter((t) => t.at[0] >= r.x0 && t.at[0] <= r.x1 && t.at[1] >= r.y0 && t.at[1] <= r.y1), arcs: [] };
}

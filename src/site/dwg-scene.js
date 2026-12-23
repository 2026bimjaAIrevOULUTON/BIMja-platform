// A linked DWG as it is drawn: every layer with its own lines and colours, blocks opened in place, levels kept, true
// coordinates in the drawing's own units (doubles). Pure functions over the database that src/site/dwg.js reads; the DWG
// itself is never written, and nothing here is a site plan element that could be edited.
import { splinePts, ellipsePts } from "./curves.js";
import { glyph, ADVANCE } from "./stroke-font.js";

const NOTHING = [], WHOLE = [[0, 1]], TAU = 2 * Math.PI, MAX_SEGMENTS = 7e6, KEEP_OFF = 3e5, /* lines kept of one drawing on the layers that are shown; and how many lines on hidden layers a drawing may have for them to be kept too (so that a layer comes on at once). About 100 bytes of memory a line. */ MAX_DEPTH = 24, MAX_MARKS = 4e5;
// ---------- 3 x 4 matrices, row by row ----------
const I = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];
const mul = (a, b) => { const o = new Array(12); for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) o[r * 4 + c] = a[r * 4] * b[c] + a[r * 4 + 1] * b[4 + c] + a[r * 4 + 2] * b[8 + c] + (c === 3 ? a[r * 4 + 3] : 0); return o; };
const at = (m, p) => { const x = p[0], y = p[1], z = p[2] || 0; return [m[0] * x + m[1] * y + m[2] * z + m[3], m[4] * x + m[5] * y + m[6] * z + m[7], m[8] * x + m[9] * y + m[10] * z + m[11]]; };
const move = (p) => [1, 0, 0, p[0], 0, 1, 0, p[1], 0, 0, 1, p[2] || 0];
const turn = (a) => { const c = Math.cos(a), s = Math.sin(a); return [c, -s, 0, 0, s, c, 0, 0, 0, 0, 1, 0]; };
const size = (x, y, z) => [x, 0, 0, 0, 0, y, 0, 0, 0, 0, z, 0];
/** The matrix that undoes `m`, or null when `m` flattens space (a scale of 0). */
function inverse(m) {
  const [a, b, c, , d, e, f, , g, h, i] = m, A = e * i - f * h, B = f * g - d * i, C = d * h - e * g, det = a * A + b * B + c * C; if (!Number.isFinite(det) || Math.abs(det) < 1e-300) return null;
  const r = [A / det, (c * h - b * i) / det, (b * f - c * e) / det, 0, B / det, (a * i - c * g) / det, (c * d - a * f) / det, 0, C / det, (b * g - a * h) / det, (a * e - b * d) / det, 0];
  for (let k = 0; k < 3; k++) r[k * 4 + 3] = -(r[k * 4] * m[3] + r[k * 4 + 1] * m[7] + r[k * 4 + 2] * m[11]); return r;
}
/** Even-odd: is the point inside the closed outline? A hole joined to the outside by a seam (AutoCAD's inverted clip) counts as outside. */
function within(poly, x, y) { let on = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[i], b = poly[j]; if (a[1] > y !== b[1] > y && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) on = !on; } return on; }
/** Is the point on the outline itself? A line drawn along the boundary belongs to what is shown, as it does for a rectangle. */
function onEdge(poly, x, y) { for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[j], ex = poly[i][0] - a[0], ey = poly[i][1] - a[1], L = ex * ex + ey * ey; if (!L) continue; const u = ((x - a[0]) * ex + (y - a[1]) * ey) / L; if (u < 0 || u > 1) continue; const d = (x - a[0]) * ey - (y - a[1]) * ex; if (d * d <= 1e-18 * L * Math.max(1, x * x + y * y)) return true; } return false; }
/** The parts of the line (x0, y0) to (x1, y1) inside the outline, as pairs of 0..1 along it. */
function parts(poly, x0, y0, x1, y1, edges = true) { // `edges`: a line along the outline counts as inside
  const dx = x1 - x0, dy = y1 - y0, ts = [0, 1];
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[j], ex = poly[i][0] - a[0], ey = poly[i][1] - a[1], den = dx * ey - dy * ex; if (!den) continue;
    const t = ((a[0] - x0) * ey - (a[1] - y0) * ex) / den, u = ((a[0] - x0) * dy - (a[1] - y0) * dx) / den; if (t > 0 && t < 1 && u >= 0 && u <= 1) ts.push(t); }
  ts.sort((p, q) => p - q); const out = [];
  for (let k = 1; k < ts.length; k++) { const t0 = ts[k - 1], t1 = ts[k], t = (t0 + t1) / 2; if (t1 - t0 < 1e-12 || !(edges ? within(poly, x0 + dx * t, y0 + dy * t) || onEdge(poly, x0 + dx * t, y0 + dy * t) : within(poly, x0 + dx * t, y0 + dy * t) && !onEdge(poly, x0 + dx * t, y0 + dy * t))) continue; if (out.length && out.at(-1)[1] === t0) out.at(-1)[1] = t1; else out.push([t0, t1]); }
  return out;
}
/** The object coordinate system of an entity (AutoCAD's arbitrary axis rule), or null when it is the world's. */
function ocs(n) {
  if (!n) return null; const l = Math.hypot(n.x, n.y, n.z); if (!(l > 0)) return null; const N = [n.x / l, n.y / l, n.z / l]; if (N[2] > 1 - 1e-12) return null;
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], unit = (v) => { const k = Math.hypot(...v); return v.map((x) => x / k); };
  const X = unit(cross(Math.abs(N[0]) < 1 / 64 && Math.abs(N[1]) < 1 / 64 ? [0, 1, 0] : [0, 0, 1], N)), Y = unit(cross(N, X));
  return [X[0], Y[0], N[0], 0, X[1], Y[1], N[1], 0, X[2], Y[2], N[2], 0];
}

// ---------- colours ----------
/** AutoCAD colour index to 0xrrggbb. 7 is drawn white, as on AutoCAD's dark background. */
export function aci(i) {
  if (i >= 250) return [0x333333, 0x5b5b5b, 0x848484, 0xadadad, 0xd6d6d6, 0xffffff][i - 250] ?? 0xffffff;
  if (i < 10) return [0xffffff, 0xff0000, 0xffff00, 0x00ff00, 0x00ffff, 0x0000ff, 0xff00ff, 0xffffff, 0x808080, 0xc0c0c0][i] ?? 0xffffff;
  const h = (Math.floor(i / 10) - 1) / 4, v = [1, 0.65, 0.5, 0.3, 0.15][Math.floor((i % 10) / 2)], pale = i % 2 ? 0.5 : 0;
  const f = (k) => { const t = (k + h) % 6, c = Math.max(0, Math.min(1, Math.abs(t - 3) - 1)); return Math.round(255 * v * (c + (1 - c) * pale)); };
  return (f(0) << 16) | (f(4) << 8) | f(2);
}

// ---------- text ----------
const codes = (s) => s.replace(/%%[dD]/g, "°").replace(/%%[pP]/g, "±").replace(/%%[cC]/g, "Ø").replace(/%%[uUoOkK]/g, "").replace(/%%%/g, "%").replace(/%%(\d{3})/g, (_, n) => String.fromCharCode(+n)).replace(/\\U\+([0-9A-Fa-f]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
/** MTEXT without its formatting codes, one entry per line. */
export function mtextLines(raw) {
  const keep = []; // escaped \\ \{ \} survive the clean-up
  return codes(String(raw ?? "").replace(/\\([\\{}])/g, (_, c) => `\u0001${keep.push(c) - 1}\u0002`).replace(/\\U\+/g, "\u0003").replace(/\\P|\\N|\\X|\r?\n/g, "\n").replace(/\\~/g, " ")
    .replace(/\\S([^;]*);/g, (_, s) => s.replace(/\^|#/, "/").replace(/ /g, "")).replace(/\\[ACcFfHhpQTW][^;\n]*;/g, "").replace(/\\[LlOoKk]/g, "").replace(/[{}]/g, "").replace(/\^I/g, "  ").replace(/\u0003/g, "\\U+"))
    .replace(/\u0001(\d+)\u0002/g, (_, i) => keep[+i]).split("\n");
}

const xyz = (p) => [+p.x, +p.y, +p.z || 0];
const ok = (p) => Number.isFinite(p[0]) && Number.isFinite(p[1]) && Number.isFinite(p[2]);
/** Straight pieces an arc needs so that no line strays more than `tol` drawing units from it. */
const steps = (r, sweep, tol) => Math.max(2, Math.min(2000, Math.ceil(Math.abs(sweep) / Math.min(0.17, 2 * Math.acos(Math.max(0, 1 - tol / Math.max(r, tol)))))));
function arc(c, r, a0, a1, tol) { const n = steps(r, a1 - a0, tol); return Array.from({ length: n + 1 }, (_, k) => { const a = a0 + ((a1 - a0) * k) / n; return [c[0] + r * Math.cos(a), c[1] + r * Math.sin(a), c[2]]; }); }
/** Vertices with bulges to points (bulge: tangent of a quarter of the arc's angle, positive anticlockwise). */
function bulged(vs, closed, tol) {
  const out = [], n = vs.length;
  for (let i = 0; i < n; i++) { const { p: a, b } = vs[i]; out.push(a); if (!b || (i === n - 1 && !closed)) continue; const c = vs[(i + 1) % n].p, dx = c[0] - a[0], dy = c[1] - a[1], L = Math.hypot(dx, dy); if (!(L > 0)) continue;
    const th = 4 * Math.atan(b), r = L / (2 * Math.sin(Math.abs(th) / 2)), h = L / 2 / Math.tan(th / 2), m = [(a[0] + c[0]) / 2 - (dy / L) * h, (a[1] + c[1]) / 2 + (dx / L) * h, a[2]], a0 = Math.atan2(a[1] - m[1], a[0] - m[0]);
    out.push(...arc(m, r, a0, a0 + th, tol).slice(1, -1)); }
  if (closed && n > 1) out.push(vs[0].p); return out;
}

/**
 * The drawing's model space, ready to draw. `xrefs` maps block names to the path of the DWG they refer to. `unit` is metres
 * per drawing unit, used only to keep curves within 2 mm.
 * `total` is how many model space entities the file holds, so that any the reader skipped are reported too.
 * → { layers: [{ name, color, on, frozen, segs: Float64Array (x y z, x y z per line), cols: Uint32Array }], labels and marks (points and blocks) with their positions, box (all linework), thawed (without frozen layers, as AutoCAD's extents), zmin, segments, entities, nested, not_shown }
 */
export function buildScene(db, { xrefs = {}, unit = 1, total = 0, most = MAX_SEGMENTS, keepOff = most === MAX_SEGMENTS ? KEEP_OFF : most / 3, layers: wanted = null, watch = null } = {}) {
  // `wanted` ({ name: true or false }) is what the link shows, where that differs from the file: lines on layers that are not shown are counted, and kept only in a drawing that has few of them
  const trail = []; // with `watch` ({ longer, hit }): the entities being drawn, outermost first, so that a line that comes out too long can be traced to its entity (scripts/dwg-doctor.mjs)
  const tol = 0.002 / unit, flat = 0.001 / unit, // under a millimetre is no level: a turned block leaves such numbers behind
     blocks = new Map(), byHandle = new Map(); for (const b of db.tables?.BLOCK_RECORD?.entries || []) { const k = b.name.toUpperCase(); if (!(blocks.get(k)?.entities?.length >= (b.entities?.length || 1))) blocks.set(k, b); byHandle.set(b.handle, b); } // a name can be listed twice, once empty
  const layers = new Map(); const layer = (name) => { let l = layers.get(name); if (!l) layers.set(name, (l = { name, color: 0xffffff, on: true, frozen: false, n: 0, s: [], c: [] })); return l; };
  for (const l of db.tables?.LAYER?.entries || []) { const t = layer(l.name); t.color = l.colorIndex > 0 && l.colorIndex < 256 ? aci(l.colorIndex) : l.color ?? 0xffffff; t.frozen = !!l.frozen; t.on = !l.off && !l.frozen; }
  const show = (l) => (l.show ??= wanted && typeof wanted[l.name] === "boolean" ? wanted[l.name] : l.on); let lines = 0, linesOn = 0, hidden = 0, letGo = false;
  const labels = [], marks = [], skip = {}, nested = new Map(), box = [Infinity, Infinity, -Infinity, -Infinity], thawed = [Infinity, Infinity, -Infinity, -Infinity]; let segments = 0, entities = 0, zmin = Infinity, cut = false, ends = 0, high = 0, stride = 1; const zs = []; /* an even sample: every stride-th level, whatever the order of the drawing */ // the levels that were drawn, on linework (the strokes of a text would outnumber everything else)
  const miss = (t) => { skip[t] = (skip[t] || 0) + 1; };
  // Clipped blocks (XCLIP): the boundary hangs on the insert as extension dictionary > ACAD_FILTER > SPATIAL. `clips` holds the boundaries of the inserts being drawn, outermost first.
  const dicts = new Map((db.objects?.DICTIONARY || []).map((d) => [d.handle, d])), filters = new Map((db.objects?.SPATIAL_FILTER || []).map((f) => [f.handle, f])), owned = new Map(), clips = []; let clipped = 0;
  for (const f of filters.values()) { const x = dicts.get(dicts.get(f.ownerHandle)?.ownerHandle); if (x) owned.set(x.ownerHandle, f); } // found from the boundary's side too, for a reader that leaves out the insert's dictionary
  const records = new Map((db.objects?.XRECORD || []).map((x) => [x.handle, x])), holes = new Map(); // filter handle -> the boundary of its inverted clip
  for (const d of dicts.values()) { const x = filters.has(d.ownerHandle) && records.get(d.entries?.ACAD_XREC_ROUNDTRIP), data = x?.data; if (!Array.isArray(data)) continue; const i = data.findIndex((t) => t.code === 102 && t.value === "ACAD_INVERTEDCLIP_ROUNDTRIP"); if (i < 0) continue;
    const pts = []; for (let k = i + 1; k < data.length && data[k].code === 10; k++) pts.push(data[k].value); if (pts.length >= 2 && pts.every((q) => Number.isFinite(+q?.x) && Number.isFinite(+q?.y))) holes.set(d.ownerHandle, pts); }
  const m12 = (v) => (v?.length >= 12 && Array.prototype.every.call(v, Number.isFinite) ? Array.from(v).slice(0, 12) : null);
  /** The clip of an insert: the outline in the boundary's own coordinates and the matrix that takes block coordinates there. null when there is none or it is switched off. */
  function clipOf(e) {
    const f = filters.get(dicts.get(dicts.get(e.ownerDictionaryHardId)?.entries?.ACAD_FILTER)?.entries?.SPATIAL) || owned.get(e.handle); if (!f || f.clipBoundaryVisible === false) return null; // XCLIP OFF keeps the boundary and shows the whole block
    // An inverted clip hides what is inside its boundary. AutoCAD keeps that boundary in a record on the filter (ACAD_XREC_ROUNDTRIP) and writes, as the filter's own outline, a stand-in for older programs:
    // the block's extents of that day with the hole joined by a seam. The record is the truth: what lies beyond those old extents is shown too.
    const hole = holes.get(f.handle), inverted = !!hole;
    let poly = (hole || f.vertices || []).map((v) => [+v.x, +v.y]); if (poly.length === 2) { const [[x0, y0], [x1, y1]] = poly; poly = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]; } // two points are the corners of a rectangle
    const was = f.invertBlockMatrix ? inverse(m12(f.invertBlockMatrix) || []) : I, to = f.matrix ? m12(f.matrix) : I; // the insert as it stood when it was clipped, and from there to the boundary's coordinates
    if (poly.length < 3 || !poly.every((q) => Number.isFinite(q[0]) && Number.isFinite(q[1])) || !was || !to) { miss("clip boundaries that could not be read (those blocks are shown whole)"); return null; }
    if (f.frontClippingPlaneFlag || f.backClippingPlaneFlag) miss("front and back clipping planes of clipped blocks");
    const xs = poly.map((q) => q[0]), ys = poly.map((q) => q[1]); return { poly, inverted, rect: !inverted && f.vertices.length === 2, box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], to: mul(to, was) };
  }
  /** `fn` with the clip of one placed block in force. `M` takes block coordinates to the drawing's. */
  function clipping(k, M, fn) { const back = k && inverse(M); if (k && !back) miss("clip boundaries that could not be read (those blocks are shown whole)"); if (!back) return fn(); clips.push({ poly: k.poly, inverted: k.inverted, rect: k.rect, box: k.box, m: mul(k.to, back) }); clipped++; try { return fn(); } finally { clips.pop(); } }
  const seen = (w) => clips.every((k) => { const q = at(k.m, w); return within(k.poly, q[0], q[1]) !== !!k.inverted; });
  /** The parts of the line a to b that every clip in force lets through, as pairs of 0..1. */
  function shown(a, b) {
    let keep = null; // null: all of it so far
    for (const k of clips) { const m = k.m, [x0, y0, x1, y1] = k.box, px = m[0] * a[0] + m[1] * a[1] + m[2] * a[2] + m[3], py = m[4] * a[0] + m[5] * a[1] + m[6] * a[2] + m[7], qx = m[0] * b[0] + m[1] * b[1] + m[2] * b[2] + m[3], qy = m[4] * b[0] + m[5] * b[1] + m[6] * b[2] + m[7];
      const clear = (px < x0 && qx < x0) || (px > x1 && qx > x1) || (py < y0 && qy < y0) || (py > y1 && qy > y1); // most of a large block lies well outside a small clip
      if (k.inverted) { if (clear) continue; const cut = parts(k.poly, px, py, qx, qy, false), rest = []; let t = 0; for (const [s, e] of cut) { if (s > t) rest.push([t, s]); t = e; } if (t < 1) rest.push([t, 1]); if (!rest.length) return NOTHING; // what is left of the line once the inside is taken out
        if (!keep) keep = rest; else { const next = []; for (const [s, e] of rest) for (const [s0, e0] of keep) { const lo = Math.max(s, s0), hi = Math.min(e, e0); if (hi > lo) next.push([lo, hi]); } if (!next.length) return NOTHING; keep = next; } continue; }
      if (clear) return NOTHING;
      let got;
      if (k.rect) { if (px >= x0 && px <= x1 && qx >= x0 && qx <= x1 && py >= y0 && py <= y1 && qy >= y0 && qy <= y1) continue; // a rectangle: the line is cut where it enters and where it leaves
        let lo = 0, hi = 1; const dx = qx - px, dy = qy - py; for (const [d, n, f] of [[dx, x0 - px, x1 - px], [dy, y0 - py, y1 - py]]) { if (!d) continue; const t0 = n / d, t1 = f / d; lo = Math.max(lo, Math.min(t0, t1)); hi = Math.min(hi, Math.max(t0, t1)); }
        if (!(hi - lo > 1e-12)) return NOTHING; got = [[lo, hi]]; }
      else { got = parts(k.poly, px, py, qx, qy); if (!got.length) return NOTHING; }
      if (!keep) keep = got; else { const next = []; for (const [s, e] of got) for (const [s0, e0] of keep) { const lo = Math.max(s, s0), hi = Math.min(e, e0); if (hi > lo) next.push([lo, hi]); } if (!next.length) return NOTHING; keep = next; } }
    return keep || WHOLE;
  }

  function run(pts, ctx, m) { // a chain of points in the entity's own coordinates
    const l = ctx.l; let a = null;
    for (const q of pts) { const b = at(m, q); if (!ok(b)) { a = null; continue; }
      if (a && clips.length) { const lerp = (t) => (t <= 0 ? a : t >= 1 ? b : [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]); for (const [s, e] of shown(a, b)) put(lerp(s), lerp(e)); }
      else if (a) put(a, b);
      a = b; }
    function put(a, b) {
      if (watch && Math.hypot(b[0] - a[0], b[1] - a[1]) > watch.longer) watch.hit(trail.slice(), a, b);
      { // every line is counted; kept are the lines on shown layers up to the limit, and the lines on hidden layers while the drawing has few of them
        const on = show(l); l.n++; lines++; if (on) linesOn++;
        if (on && linesOn > most) { cut = true; l.cut = true; } // past the limit: counted, so that the drawing can say how large it is. Extents and levels are of the whole file, whatever is kept, so that they do not change with what is shown
        else if (on || !letGo) { l.s.push(a[0], a[1], a[2], b[0], b[1], b[2]); l.c.push(ctx.color); segments++; }
        if (!on && !letGo && ++hidden > keepOff) { letGo = true; for (const y of layers.values()) if (!show(y)) { segments -= y.c.length; y.s = []; y.c = []; } } /* too many to keep for a layer that may never be shown: they are read when it is switched on */
        if (!ctx.text) { ends += 2; for (const p of [a, b]) if (Math.abs(p[2]) >= flat) { if (high++ % stride === 0) { zs.push(p[2]); if (zs.length >= 40000) { for (let i = 0; i < 20000; i++) zs[i] = zs[i * 2]; zs.length = 20000; stride *= 2; } } } } for (const o of l.frozen ? [box] : [box, thawed]) for (const p of [a, b]) { if (p[0] < o[0]) { o[0] = p[0]; if (watch?.edge && o === thawed) watch.edge(0, trail.slice(), p, clips); } if (p[1] < o[1]) { o[1] = p[1]; if (watch?.edge && o === thawed) watch.edge(1, trail.slice(), p, clips); } if (p[0] > o[2]) { o[2] = p[0]; if (watch?.edge && o === thawed) watch.edge(2, trail.slice(), p, clips); } if (p[1] > o[3]) { o[3] = p[1]; if (watch?.edge && o === thawed) watch.edge(3, trail.slice(), p, clips); } } for (const p of [a, b]) if (p[2] && p[2] < zmin) zmin = p[2]; }
    }
  }
  /** Lines of text at `p`: ax 0 left, 0.5 centre, 1 right; ay 0 baseline of the last line, 0.5 middle, 1 top of the first. */
  function write(lines, p, h, rot, ctx, m, { ax = 0, ay = 0, wide = 1, gap = 1.6667, slant = 0 } = {}) {
    if (!(h > 0) || !lines.some((s) => s.trim())) return; ctx = { ...ctx, text: true }; const base = mul(m, mul(move(p), mul(turn(rot), size(h, h, 1)))), tall = 1 + (lines.length - 1) * gap;
    lines.forEach((s, i) => { let x = -ax * Math.max(0, s.length * ADVANCE - (ADVANCE - 4 / 6)) * wide; const y = (lines.length - 1 - i) * gap - ay * tall;
      for (const ch of s) { for (const st of glyph(ch)) run(st.map(([u, v]) => [x + (u + v * slant) * wide, y + v, 0]), ctx, base); x += ADVANCE * wide; } });
    const w = at(m, p); if (ok(w) && seen(w)) labels.push({ text: lines.join(" ").replace(/\s+/g, " ").trim(), layer: ctx.l.name, at: w });
  }
  const wrap = (lines, width, h) => (width > 0 && h > 0 ? lines.flatMap((s) => { const n = Math.max(1, Math.floor(width / (h * ADVANCE) + 0.5)), out = [""]; for (const w of s.split(" ")) { const t = out.at(-1) ? `${out.at(-1)} ${w}` : w; if (t.length > n && out.at(-1)) out.push(w); else out[out.length - 1] = t; } return out; }) : lines);
  function text(t, ctx, m) { // TEXT, ATTRIB
    const o = ocs(t.extrusionDirection), M = o ? mul(m, o) : m, z = +t.elevation || 0, ha = t.halign || 0, va = t.valign || 0, moved = (ha || va) && t.endPoint && ha !== 3 && ha !== 5, s = moved ? t.endPoint : t.startPoint; if (!s) return;
    write([codes(String(t.text ?? ""))], [+s.x, +s.y, z], +t.textHeight, +t.rotation || 0, ctx, M, { ax: moved ? [0, 0.5, 1, 0, 0.5, 0][ha] : 0, ay: moved ? (ha === 4 ? 0.5 : [0, 0, 0.5, 1][va]) : 0, wide: +t.xScale || 1, slant: Math.tan(+t.obliqueAngle || 0) });
  }

  /** The outline of a hatch: its boundary paths in the hatch's own plane. The fill is not drawn. */
  function hatch(e, ctx, m) {
    const P = (q) => [+q.x, +q.y, 0];
    for (const bp of e.boundaryPaths || []) {
      if (bp.vertices) { run(bulged(bp.vertices.map((v) => ({ p: P(v), b: +v.bulge || 0 })), bp.isClosed !== false, tol), ctx, m); continue; }
      for (const g of bp.edges || []) { const way = g.isCCW === false ? -1 : 1; let a0 = +g.startAngle || 0, a1 = +g.endAngle || 0; if (g.type === 2 || g.type === 3) while (a1 <= a0 + 1e-12) a1 += TAU; // a clockwise edge runs through the same angles, mirrored
        if (g.type === 1) run([P(g.start), P(g.end)], ctx, m);
        else if (g.type === 2) { const c = P(g.center), r = +g.radius, n = steps(r, a1 - a0, tol); run(Array.from({ length: n + 1 }, (_, k) => { const a = way * (a0 + ((a1 - a0) * k) / n); return [c[0] + r * Math.cos(a), c[1] + r * Math.sin(a), 0]; }), ctx, m); }
        else if (g.type === 3) { const M = P(g.end), n = Math.ceil(steps(Math.hypot(...M), a1 - a0, tol) / Math.max(8, Math.ceil((a1 - a0) / 0.17))); for (let k = 0; k < n; k++) run(ellipsePts(P(g.center), M, (+g.lengthOfMinorAxis || 1) * way, a0 + ((a1 - a0) * k) / n, a0 + ((a1 - a0) * (k + 1)) / n), ctx, m); }
        else if (g.type === 4) run(splinePts({ degree: +g.degree || 3, knots: g.knots || [], ctrl: (g.controlPoints || []).map(P), fit: (g.fitDatum || []).map(P), weights: (g.controlPoints || []).some((q) => q.weight != null && q.weight !== 1) ? g.controlPoints.map((q) => q.weight ?? 1) : [] }), ctx, m); }
    }
    miss("hatch fills (their outlines are drawn)");
  }
  function insert(b, m, parent, depth, clip = null) {
    if (depth > MAX_DEPTH) return miss("blocks nested too deeply"); const p = b.basePoint ? xyz(b.basePoint) : [0, 0, 0]; const M = p[0] || p[1] || p[2] ? mul(m, move(p.map((v) => -v))) : m;
    clipping(clip, M, () => { for (const e of b.entities || []) draw(e, M, parent, depth + 1); });
  }
  function draw(e, m, parent, depth) { if (!watch) return draw0(e, m, parent, depth); trail.push(e); try { return draw0(e, m, parent, depth); } finally { trail.pop(); } }
  function draw0(e, m, parent, depth) {
    if (e.isVisible === false) return; const t = String(e.type || "").toUpperCase(); let l = layer(e.layer || "0"); if (parent && (l.name === "0" || parent.frozen)) l = parent.l;
    // colour 256 follows the layer, 0 the block it stands in
    const ctx = { l, color: e.color != null ? e.color : e.colorIndex === 0 ? parent?.color ?? 0xffffff : e.colorIndex > 0 && e.colorIndex < 256 ? aci(e.colorIndex) : l.color };
    if (!parent) entities++;
    const own = () => { const o = ocs(e.extrusionDirection); return o ? mul(m, o) : m; };
    switch (t) {
      case "LINE": return run([xyz(e.startPoint), xyz(e.endPoint)], ctx, m);
      case "LWPOLYLINE": { const z = +e.elevation || 0; return run(bulged((e.vertices || []).map((v) => ({ p: [+v.x, +v.y, z], b: +v.bulge || 0 })), !!(e.flag & 1 || e.flag & 512), tol), ctx, own()); }
      case "POLYLINE2D": case "POLYLINE3D": case "POLYLINE": { if (e.flag & 80) return miss("mesh"); const flat = t === "POLYLINE2D", z = flat ? +e.elevation || 0 : 0;
        const vs = (e.vertices || []).filter((v) => !(v.flag & 16) && !(v.flag & 128)).map((v) => { const p = xyz(v.point || v); if (flat && !p[2]) p[2] = z; return { p, b: flat ? +v.bulge || 0 : 0 }; }); return run(bulged(vs, !!(e.flag & 1), tol), ctx, flat ? own() : m); }
      case "CIRCLE": return run(arc(xyz(e.center), +e.radius, 0, TAU, tol), ctx, own());
      case "ARC": { let a0 = +e.startAngle, a1 = +e.endAngle; while (a1 <= a0) a1 += TAU; return run(arc(xyz(e.center), +e.radius, a0, a1, tol), ctx, own()); }
      case "ELLIPSE": { const flip = e.extrusionDirection?.z < 0 ? -1 : 1, a0 = +e.startAngle || 0, full = Math.abs((+e.endAngle || 0) - a0 - TAU) < 1e-6 || (+e.endAngle || 0) === a0, M = xyz(e.majorAxisEndPoint), c = xyz(e.center);
        if (Math.abs(e.extrusionDirection?.z ?? 1) < 0.999) return miss("tilted ellipse"); let a1 = full ? a0 + TAU : +e.endAngle; while (a1 <= a0) a1 += TAU; // short steps, so that a wide ellipse stays within the tolerance too
        const n = Math.ceil(steps(Math.hypot(...M), a1 - a0, tol) / Math.max(8, Math.ceil((a1 - a0) / 0.17))); for (let k = 0; k < n; k++) run(ellipsePts(c, M, (+e.axisRatio || 1) * flip, a0 + ((a1 - a0) * k) / n, a0 + ((a1 - a0) * (k + 1)) / n), ctx, m); return; }
      case "SPLINE": { const src = (e.fitPoints?.length ? e.fitPoints : e.controlPoints) || [], closed = src.length > 2 && Math.hypot(src[0].x - src.at(-1).x, src[0].y - src.at(-1).y) < 1e-9;
        return run(splinePts({ degree: +e.degree || 3, knots: e.knots || [], ctrl: (e.controlPoints || []).map(xyz), fit: (e.fitPoints || []).map(xyz), weights: e.weights?.length ? e.weights : [], closed, t0: e.startTangent && xyz(e.startTangent), t1: e.endTangent && xyz(e.endTangent) }), ctx, m); }
      case "HATCH": case "MPOLYGON": return hatch(e, ctx, own());
      case "POINT": { if (parent && l.name.toUpperCase() === "DEFPOINTS") return; const p = xyz(e.position || e.point), r = 0.15 / unit; if (!parent?.quiet && marks.length < MAX_MARKS) { const w = at(m, p); if (ok(w)) marks.push({ point: true, layer: l.name, at: w, ...(parent ? { in: parent.name } : {}) }); } // the cross is a marker of a fixed size (0.3 m) at the point's place: drawn through the block's own scale, a point in a block stretched 1200 times along one axis became a line of 360 m
        const w = at(m, p); if (!ok(w)) return; run([[w[0] - r, w[1], w[2]], [w[0] + r, w[1], w[2]]], ctx, I); return run([[w[0], w[1] - r, w[2]], [w[0], w[1] + r, w[2]]], ctx, I); }
      case "SOLID": case "TRACE": { const c = [e.corner1, e.corner2, e.corner4 || e.corner3, e.corner3].map((p) => [+p.x, +p.y, +p.z || +e.elevation || 0]); return run([...c, c[0]], ctx, own()); } // corners 3 and 4 are stored crosswise
      case "3DFACE": { const c = [e.corner1, e.corner2, e.corner3, e.corner4 || e.corner3].map(xyz); return run([...c, c[0]], ctx, m); }
      case "LEADER": return run((e.vertices || []).map(xyz), ctx, m);
      case "TEXT": return text(typeof e.text === "object" ? e.text : e, ctx, m);
      case "MTEXT": { const h = +e.textHeight, a = (e.attachmentPoint || 1) - 1, d = e.direction, rot = d && (d.x || d.y) ? Math.atan2(d.y, d.x) : +e.rotation || 0;
        return write(wrap(mtextLines(e.text), +e.rectWidth, h), xyz(e.insertionPoint), h, rot, ctx, m, { ax: (a % 3) / 2, ay: 1 - Math.floor(a / 3) / 2, gap: 1.6667 * (+e.lineSpacing || 1) }); }
      case "MULTILEADER": { for (const s of e.leaderSections || []) for (const k of s.leaderLines || []) run([...k.vertices.map(xyz), ...(s.lastLeaderLinePointSet ? [xyz(s.lastLeaderLinePoint)] : [])], ctx, m);
        if (e.hasMText && e.textAnchor) { const d = e.textDirection, h = +e.textHeight; write(wrap(mtextLines(e.textContent), +e.textWidth, h), xyz(e.textAnchor), h, d ? Math.atan2(d.y, d.x) : 0, ctx, m, { ay: 1, ax: [0, 0, 0.5, 1][e.textAttachmentPoint] || 0 }); }
        if (e.hasBlock) miss("leader block"); return; }
      case "DIMENSION": { const b = blocks.get(String(e.name || "").toUpperCase()); return b?.entities?.length ? insert({ entities: b.entities }, m, { ...ctx, frozen: l.frozen, quiet: true }, depth) : miss("DIMENSION"); }
      case "ACAD_TABLE": { const b = byHandle.get(e.blockRecordHandle); return b?.entities?.length ? insert(b, mul(m, move(xyz(e.startPoint))), { ...ctx, frozen: l.frozen, quiet: true }, depth) : miss("ACAD_TABLE"); }
      case "INSERT": { const name = String(e.name || ""), key = name.toUpperCase(), b = blocks.get(key), p = { ...ctx, frozen: l.frozen, name, quiet: parent?.quiet };
        if (key in xrefs) { nested.set(name, xrefs[key]); if (!b?.entities?.length) return; } if (!b) return miss("INSERT");
        // every placed block can be found, also one that stands inside another block (not the arrowheads of dimensions)
        if (!parent?.quiet && !(key in xrefs) && marks.length < MAX_MARKS) { const w = at(own(), xyz(e.insertionPoint)); if (ok(w) && seen(w)) marks.push({ block: name, layer: l.name, at: w, ...(parent ? { in: parent.name } : {}), ...(e.attribs?.length ? { values: e.attribs.map((a) => codes(String((typeof a.text === "object" ? a.text.text : a.text) ?? "")).trim()).filter(Boolean) } : {}) }); }
        const place = mul(own(), mul(move(xyz(e.insertionPoint)), turn(+e.rotation || 0))), s = size(e.xScale || 1, e.yScale || 1, e.zScale || 1), clip = clipOf(e);
        for (let r = 0; r < Math.max(1, e.rowCount || 1); r++) for (let c = 0; c < Math.max(1, e.columnCount || 1); c++) insert(b, mul(mul(place, move([c * (+e.columnSpacing || 0), r * (+e.rowSpacing || 0), 0])), s), p, depth, clip);
        for (const a of e.attribs || []) { if (a.flags & 1 || a.isVisible === false) continue; const al = layer(a.layer || "0"), tx = typeof a.text === "object" ? a.text : a; text(tx, { l: al.name === "0" || l.frozen ? l : al, color: a.color != null ? a.color : a.colorIndex > 0 && a.colorIndex < 256 ? aci(a.colorIndex) : a.colorIndex === 0 ? ctx.color : (al.name === "0" ? l : al).color }, m); } return; }
      case "ATTDEF": if (parent) return; return miss(t); // the insert carries the value
      case "VIEWPORT": case "ATTRIB": return;
      default: return miss(t || "unknown");
    }
  }
  const ms = [...blocks.values()].find((b) => /^\*model_space$/i.test(b.name)); const all = ms?.entities?.length ? ms.entities : (db.entities || []).filter((e) => !ms || e.ownerBlockRecordSoftId == null || e.ownerBlockRecordSoftId === ms.handle);
  for (const e of all) { try { draw(e, I, null, 0); } catch { miss(`${e.type} that could not be read`); } }
  for (const [k, path] of Object.entries(xrefs)) if (![...nested.keys()].some((n) => n.toUpperCase() === k)) nested.set(blocks.get(k)?.name || k, path);
  if (total > all.length) skip["kinds the reader does not know"] = total - all.length;
  if (cut) skip[`linework beyond ${most / 1e6} million lines`] = 1;
  // how many line ends carry a level, and where most of them are (0 means that no level was drawn)
  zs.sort((x, y) => x - y); const zq = (f) => zs[Math.round((zs.length - 1) * f)], below = (z) => { let a = 0, b = zs.length; while (a < b) { const m = (a + b) >> 1; if (zs[m] < z) a = m + 1; else b = m; } return a; };
  // between: the share of the levels in the middle half of the usual range (next to none when two groups of levels are mixed); p1 and p99 show how far the tails reach
  const lo = zq(0.05), hi = zq(0.95), levels = zs.length ? { share: high / ends, low: lo, mid: zq(0.5), high: hi, min: zs[0], max: zs.at(-1), p1: zq(0.01), p99: zq(0.99), between: (below(hi - (hi - lo) / 4) - below(lo + (hi - lo) / 4)) / zs.length } : null;
  const out = [...layers.values()].filter((l) => l.n).sort((a, b) => a.name.localeCompare(b.name)).map((l) => ({ name: l.name, color: l.color, on: l.on, frozen: l.frozen, lines: l.n, ...(letGo && !show(l) ? { held: false } : {}), ...(l.cut ? { cut: true } : {}), segs: Float64Array.from(l.s), cols: Uint32Array.from(l.c) }));
  return { layers: out, labels, marks, box: box[0] <= box[2] ? box : null, thawed: thawed[0] <= thawed[2] ? thawed : null, zmin: Number.isFinite(zmin) ? zmin : null, levels, segments, lines, lines_on: linesOn, entities, clipped, nested: [...nested].map(([name, path]) => ({ name, path })), not_shown: skip };
}

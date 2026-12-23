// A linked DWG as it is drawn: every layer with its own lines and colours, blocks opened in place, levels kept, true
// coordinates in the drawing's own units (doubles). Pure functions over the database that src/site/dwg.js reads; the DWG
// itself is never written, and nothing here is a site plan element that could be edited.
import { splinePts, ellipsePts } from "./curves.js";
import { glyph, ADVANCE } from "./stroke-font.js";

const TAU = 2 * Math.PI, MAX_SEGMENTS = 7e6, MAX_OFF = 2e6, /* lines drawn of one drawing: on layers that are on, and on layers that are off or frozen. About 100 bytes of memory a line. */ MAX_DEPTH = 24, MAX_MARKS = 4e5;
// ---------- 3 x 4 matrices, row by row ----------
const I = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];
const mul = (a, b) => { const o = new Array(12); for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) o[r * 4 + c] = a[r * 4] * b[c] + a[r * 4 + 1] * b[4 + c] + a[r * 4 + 2] * b[8 + c] + (c === 3 ? a[r * 4 + 3] : 0); return o; };
const at = (m, p) => { const x = p[0], y = p[1], z = p[2] || 0; return [m[0] * x + m[1] * y + m[2] * z + m[3], m[4] * x + m[5] * y + m[6] * z + m[7], m[8] * x + m[9] * y + m[10] * z + m[11]]; };
const move = (p) => [1, 0, 0, p[0], 0, 1, 0, p[1], 0, 0, 1, p[2] || 0];
const turn = (a) => { const c = Math.cos(a), s = Math.sin(a); return [c, -s, 0, 0, s, c, 0, 0, 0, 0, 1, 0]; };
const size = (x, y, z) => [x, 0, 0, 0, 0, y, 0, 0, 0, 0, z, 0];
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
export function buildScene(db, { xrefs = {}, unit = 1, total = 0, most = MAX_SEGMENTS, watch = null } = {}) {
  const mostOff = most === MAX_SEGMENTS ? MAX_OFF : most / 3, trail = []; // with `watch` ({ longer, hit }): the entities being drawn, outermost first, so that a line that comes out too long can be traced to its entity (scripts/dwg-doctor.mjs)
  const tol = 0.002 / unit, flat = 0.001 / unit, // under a millimetre is no level: a turned block leaves such numbers behind
     blocks = new Map(), byHandle = new Map(); for (const b of db.tables?.BLOCK_RECORD?.entries || []) { const k = b.name.toUpperCase(); if (!(blocks.get(k)?.entities?.length >= (b.entities?.length || 1))) blocks.set(k, b); byHandle.set(b.handle, b); } // a name can be listed twice, once empty
  const layers = new Map(); const layer = (name) => { let l = layers.get(name); if (!l) layers.set(name, (l = { name, color: 0xffffff, on: true, frozen: false, s: [], c: [] })); return l; };
  for (const l of db.tables?.LAYER?.entries || []) { const t = layer(l.name); t.color = l.colorIndex > 0 && l.colorIndex < 256 ? aci(l.colorIndex) : l.color ?? 0xffffff; t.frozen = !!l.frozen; t.on = !l.off && !l.frozen; }
  const labels = [], marks = [], skip = {}, nested = new Map(), box = [Infinity, Infinity, -Infinity, -Infinity], thawed = [Infinity, Infinity, -Infinity, -Infinity]; let segments = 0, off = 0, entities = 0, zmin = Infinity, cut = false, cutOff = false, ends = 0, high = 0, stride = 1; const zs = []; /* an even sample: every stride-th level, whatever the order of the drawing */ // the levels that were drawn, on linework (the strokes of a text would outnumber everything else)
  const miss = (t) => { skip[t] = (skip[t] || 0) + 1; };

  function run(pts, ctx, m) { // a chain of points in the entity's own coordinates
    const l = ctx.l; let a = null;
    for (const q of pts) { const b = at(m, q); if (!ok(b)) { a = null; continue; }
      if (a && watch && Math.hypot(b[0] - a[0], b[1] - a[1]) > watch.longer) watch.hit(trail.slice(), a, b);
      if (a) { // the limit is for what is shown: layers that are off or frozen have a limit of their own, so that they cannot crowd out the visible drawing
        if (l.on ? segments - off >= most : off >= mostOff) { if (l.on) cut = true; else { cutOff = true; l.partial = true; } return; } l.s.push(a[0], a[1], a[2], b[0], b[1], b[2]); l.c.push(ctx.color); segments++; if (!l.on) off++; if (!ctx.text) { ends += 2; for (const p of [a, b]) if (Math.abs(p[2]) >= flat) { if (high++ % stride === 0) { zs.push(p[2]); if (zs.length >= 40000) { for (let i = 0; i < 20000; i++) zs[i] = zs[i * 2]; zs.length = 20000; stride *= 2; } } } } for (const o of l.frozen ? [box] : [box, thawed]) for (const p of [a, b]) { if (p[0] < o[0]) o[0] = p[0]; if (p[1] < o[1]) o[1] = p[1]; if (p[0] > o[2]) o[2] = p[0]; if (p[1] > o[3]) o[3] = p[1]; } for (const p of [a, b]) if (p[2] && p[2] < zmin) zmin = p[2]; }
      a = b; }
  }
  /** Lines of text at `p`: ax 0 left, 0.5 centre, 1 right; ay 0 baseline of the last line, 0.5 middle, 1 top of the first. */
  function write(lines, p, h, rot, ctx, m, { ax = 0, ay = 0, wide = 1, gap = 1.6667, slant = 0 } = {}) {
    if (!(h > 0) || !lines.some((s) => s.trim())) return; ctx = { ...ctx, text: true }; const base = mul(m, mul(move(p), mul(turn(rot), size(h, h, 1)))), tall = 1 + (lines.length - 1) * gap;
    lines.forEach((s, i) => { let x = -ax * Math.max(0, s.length * ADVANCE - (ADVANCE - 4 / 6)) * wide; const y = (lines.length - 1 - i) * gap - ay * tall;
      for (const ch of s) { for (const st of glyph(ch)) run(st.map(([u, v]) => [x + (u + v * slant) * wide, y + v, 0]), ctx, base); x += ADVANCE * wide; } });
    const w = at(m, p); if (ok(w)) labels.push({ text: lines.join(" ").replace(/\s+/g, " ").trim(), layer: ctx.l.name, at: w });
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
  function insert(b, m, parent, depth) {
    if (depth > MAX_DEPTH) return miss("blocks nested too deeply"); const p = b.basePoint ? xyz(b.basePoint) : [0, 0, 0]; const M = p[0] || p[1] || p[2] ? mul(m, move(p.map((v) => -v))) : m;
    for (const e of b.entities || []) draw(e, M, parent, depth + 1);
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
        if (!parent?.quiet && !(key in xrefs) && marks.length < MAX_MARKS) { const w = at(own(), xyz(e.insertionPoint)); if (ok(w)) marks.push({ block: name, layer: l.name, at: w, ...(parent ? { in: parent.name } : {}), ...(e.attribs?.length ? { values: e.attribs.map((a) => codes(String((typeof a.text === "object" ? a.text.text : a.text) ?? "")).trim()).filter(Boolean) } : {}) }); }
        const place = mul(own(), mul(move(xyz(e.insertionPoint)), turn(+e.rotation || 0))), s = size(e.xScale || 1, e.yScale || 1, e.zScale || 1);
        for (let r = 0; r < Math.max(1, e.rowCount || 1); r++) for (let c = 0; c < Math.max(1, e.columnCount || 1); c++) insert(b, mul(mul(place, move([c * (+e.columnSpacing || 0), r * (+e.rowSpacing || 0), 0])), s), p, depth);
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
  if (cutOff) skip[`linework on layers that are off or frozen, beyond ${mostOff / 1e6} million lines`] = 1;
  // how many line ends carry a level, and where most of them are (0 means that no level was drawn)
  zs.sort((x, y) => x - y); const zq = (f) => zs[Math.round((zs.length - 1) * f)], below = (z) => { let a = 0, b = zs.length; while (a < b) { const m = (a + b) >> 1; if (zs[m] < z) a = m + 1; else b = m; } return a; };
  // between: the share of the levels in the middle half of the usual range (next to none when two groups of levels are mixed); p1 and p99 show how far the tails reach
  const lo = zq(0.05), hi = zq(0.95), levels = zs.length ? { share: high / ends, low: lo, mid: zq(0.5), high: hi, min: zs[0], max: zs.at(-1), p1: zq(0.01), p99: zq(0.99), between: (below(hi - (hi - lo) / 4) - below(lo + (hi - lo) / 4)) / zs.length } : null;
  const out = [...layers.values()].filter((l) => l.c.length).sort((a, b) => a.name.localeCompare(b.name)).map((l) => ({ name: l.name, color: l.color, on: l.on, frozen: l.frozen, ...(l.partial ? { partial: true } : {}), segs: Float64Array.from(l.s), cols: Uint32Array.from(l.c) }));
  return { layers: out, labels, marks, box: segments ? box : null, thawed: thawed[0] <= thawed[2] ? thawed : null, zmin: Number.isFinite(zmin) ? zmin : null, levels, segments, entities, nested: [...nested].map(([name, path]) => ({ name, path })), not_shown: skip };
}

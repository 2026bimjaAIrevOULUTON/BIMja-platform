// Site plan linework from CAD (DXF text, or DWG read into the same entity list): property boundary, setbacks,
// easements, roads, existing buildings, trees, utilities, corridors and annotation, classified by layer name.
// Survey levels in the same file (spot levels, 3D contours) stay with survey_import; this reads the 2D plan.
// Pure functions, no dependencies: entities in map units (usually metres), output in the same units.

const num = (s) => { const v = parseFloat(String(s).replace(/,/g, "")); return Number.isFinite(v) ? v : NaN; };

/** Layer classes, first match wins. National CAD Standard (C-PROP-BNDY, C-ROAD-…, L-PLNT-…) and common office names. */
export const LAYER_CLASSES = [
  ["boundary", /PROP.?(BNDY|LINE)|BOUNDARY|PLOT.?(LINE|BND)|SITE.?(LINE|BOUND)|LOT.?LINE|PROPERTY/i],
  ["setback", /SETB|SET.?BACK|BLDG.?LINE|BUILD.?LINE/i],
  ["easement", /ESMT|EASE/i],
  ["buildable", /BLDG.?ZONE|BUILDABLE|DEVELOP.?ZONE|ENVELOPE/i],
  ["road_proposed", /(ROAD|PVMT|DRIVE|ACCS).*(PROP|NEW)|(PROP|NEW).*(ROAD|PVMT|DRIVE)/i],
  ["road", /ROAD|PVMT|PAVE|DRIVE|STREET|CURB|KERB/i],
  ["building", /BLDG|BUILDING|STRUC/i],
  ["tree", /PLNT|TREE|VEG|CANOPY/i],
  ["utility_proposed", /(UTIL|WATR|POWR|ELEC|SEWR|STRM|GAS|FIBR).*(PROP|NEW)|^[EP]-UTIL/i],
  ["utility", /UTIL|WATR|POWR|ELEC|SEWR|STRM|GAS|FIBR|OHL|PIPE/i],
  ["corridor", /TRAN|RAIL|CORR|ROW\b/i],
  ["control", /CTRL|CONTROL|SURV.?(PNT|CTRL)|BENCH/i],
  ["topo", /TOPO|CONT|SPOT|LEVEL/i],
  ["annotation", /ANNO|TTLB|TITLE|TEXT|DIMS|NOTE|BORD|NPLT/i],
];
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

export function classOf(layer, custom) {
  if (custom) for (const [cls, re] of Object.entries(custom)) if (new RegExp(re, "i").test(layer)) return cls;
  for (const [cls, re] of LAYER_CLASSES) if (re.test(layer)) return cls;
  return "other";
}

/** DXF (R12 to R2018, ASCII) → neutral entities {type, layer, pts:[[x,y,z]], closed?, text?, h?, r?}. */
export function dxfEntities(text) {
  const L = String(text).split(/\r?\n/); const pairs = []; for (let i = 0; i + 1 < L.length; i += 2) pairs.push([parseInt(L[i].trim(), 10), L[i + 1].replace(/\s+$/, "")]);
  const es = pairs.findIndex(([c, v], i) => c === 2 && v.trim() === "ENTITIES" && pairs[i - 1]?.[1].trim() === "SECTION"); if (es < 0) return { ok: false, error: "no ENTITIES section (is this an ASCII DXF?)" };
  let units = null; { const u = pairs.findIndex(([c, v]) => c === 9 && v.trim() === "$INSUNITS"); if (u >= 0) units = parseInt(pairs[u + 1]?.[1], 10); }
  const raw = []; let cur = null;
  for (let i = es + 1; i < pairs.length; i++) { const [c, v] = pairs[i]; if (c === 0) { if (v.trim() === "ENDSEC") break; cur = { type: v.trim(), g: [] }; raw.push(cur); } else if (cur) cur.g.push([c, v]); }
  const out = []; let poly = null;
  const g1 = (e, code) => { const p = e.g.find(([c]) => c === code); return p ? p[1] : undefined; };
  const n1 = (e, code) => num(g1(e, code) ?? NaN);
  for (const e of raw) {
    const layer = (g1(e, 8) || "0").trim();
    if (e.type === "LINE") out.push({ type: "line", layer, pts: [[n1(e, 10), n1(e, 20), n1(e, 30) || 0], [n1(e, 11), n1(e, 21), n1(e, 31) || 0]] });
    else if (e.type === "LWPOLYLINE") { const z = n1(e, 38) || 0, vs = []; // vertex order: 10, 20, then optional 40/41/42 for that vertex
      for (const [c, v] of e.g) { if (c === 10) vs.push({ p: [num(v), NaN, z], b: 0 }); else if (c === 20 && vs.length) vs.at(-1).p[1] = num(v); else if (c === 42 && vs.length) vs.at(-1).b = num(v); }
      const closed = !!((n1(e, 70) || 0) & 1); out.push({ type: "polyline", layer, closed, pts: bulgePts(vs.map((x) => x.p), vs.map((x) => x.b), closed) }); }
    else if (e.type === "POLYLINE") poly = { type: "polyline", layer, closed: !!((n1(e, 70) || 0) & 1), flags: n1(e, 70) || 0, pts: [], bulges: [] };
    else if (e.type === "VERTEX" && poly) { const p = [n1(e, 10), n1(e, 20), n1(e, 30) || 0]; if (!((n1(e, 70) || 0) & 128)) { poly.pts.push(p); poly.bulges.push(n1(e, 42) || 0); } }
    else if (e.type === "SEQEND" && poly) { if (!(poly.flags & 16) && !(poly.flags & 64)) out.push({ type: "polyline", layer: poly.layer, closed: poly.closed, pts: bulgePts(poly.pts, poly.bulges, poly.closed) }); poly = null; }
    else if (e.type === "CIRCLE") out.push({ type: "circle", layer, pts: [[n1(e, 10), n1(e, 20), n1(e, 30) || 0]], r: n1(e, 40) });
    else if (e.type === "ARC") { const c = [n1(e, 10), n1(e, 20)], r = n1(e, 40); let a0 = n1(e, 50), a1 = n1(e, 51); if (a1 < a0) a1 += 360; const n = Math.max(2, Math.ceil((a1 - a0) / 10));
      out.push({ type: "polyline", layer, closed: false, pts: Array.from({ length: n + 1 }, (_, k) => { const a = ((a0 + ((a1 - a0) * k) / n) * Math.PI) / 180; return [c[0] + r * Math.cos(a), c[1] + r * Math.sin(a), n1(e, 30) || 0]; }) }); }
    else if (e.type === "TEXT" || e.type === "MTEXT") { const t = (g1(e, 1) || "").replace(/\\P/g, " ").replace(/\\[A-Za-z][^;]*;|[{}]/g, "").trim(); if (t) out.push({ type: "text", layer, pts: [[n1(e, 10), n1(e, 20), n1(e, 30) || 0]], text: t, h: n1(e, 40) || 0 }); }
    else if (e.type === "POINT") out.push({ type: "point", layer, pts: [[n1(e, 10), n1(e, 20), n1(e, 30) || 0]] });
    else if (e.type === "INSERT") out.push({ type: "insert", layer, block: (g1(e, 2) || "").trim(), pts: [[n1(e, 10), n1(e, 20), n1(e, 30) || 0]] });
  }
  return { ok: true, entities: out.filter((e) => e.pts.length && e.pts.every((p) => Number.isFinite(p[0]) && Number.isFinite(p[1]))), units };
}

const area = (pts) => { let s = 0; for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; s += a[0] * b[1] - b[0] * a[1]; } return s / 2; };
const length = (pts, closed) => { let s = 0; for (let i = 0; i < pts.length - (closed ? 0 : 1); i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; s += Math.hypot(b[0] - a[0], b[1] - a[1]); } return s; };
const isClosed = (e) => e.closed || (e.pts.length > 3 && Math.hypot(e.pts[0][0] - e.pts.at(-1)[0], e.pts[0][1] - e.pts.at(-1)[1]) < 1e-6);
const ring = (e) => (isClosed(e) && !e.closed ? e.pts.slice(0, -1) : e.pts);

/** Entities → classified site plan. `scale` converts file units to metres (DXF $INSUNITS 6 = metres, 2 = feet, 4 = mm). */
export function sitePlan(entities, { layers = null, scale = 1 } = {}) {
  const feats = []; const byClass = {}; const byLayer = {};
  for (const e of entities) {
    const cls = classOf(e.layer, layers); byLayer[e.layer] = cls;
    if (cls === "topo" || cls === "annotation") { byClass[cls] = (byClass[cls] || 0) + 1; continue; } // levels go to survey_import; title blocks stay out of the model
    const pts = ring(e).map((p) => [p[0] * scale, p[1] * scale]); const f = { cls, layer: e.layer, type: e.type, pts };
    if (e.type === "polyline" || e.type === "line") { f.closed = e.type === "polyline" && isClosed(e) && pts.length > 2; f.length_m = +length(pts, f.closed).toFixed(2); if (f.closed) f.area_m2 = +Math.abs(area(pts)).toFixed(1); }
    if (e.type === "circle") f.r = +(e.r * scale).toFixed(3);
    if (e.type === "text") { f.text = e.text.slice(0, 120); f.h = e.h * scale; }
    if (e.type === "insert") f.block = e.block;
    feats.push(f); byClass[cls] = (byClass[cls] || 0) + 1;
  }
  // the property boundary is the largest closed polygon on a boundary layer
  const cand = feats.filter((f) => f.cls === "boundary" && f.closed).sort((a, b) => b.area_m2 - a.area_m2);
  const boundary = cand[0] || null;
  const labels = feats.filter((f) => f.type === "text");
  // attach the nearest text on the same class to closed and linear features (easement or road names)
  for (const f of feats) if (f.type !== "text" && f.type !== "circle" && f.pts.length > 1) {
    const c = f.pts.reduce((s, p) => [s[0] + p[0] / f.pts.length, s[1] + p[1] / f.pts.length], [0, 0]);
    let best = null, bd = Infinity; for (const t of labels) if (t.cls === f.cls) { const d = Math.hypot(t.pts[0][0] - c[0], t.pts[0][1] - c[1]); if (d < bd) { bd = d; best = t; } }
    if (best && bd < Math.max(60, f.length_m / 2)) f.label = best.text;
  }
  return { boundary: boundary ? { pts: boundary.pts, area_m2: boundary.area_m2, perimeter_m: boundary.length_m, layer: boundary.layer } : null, features: feats, counts: byClass, layers: byLayer };
}

/** DXF $INSUNITS → metres per unit (0 or missing: assume metres). */
export const UNIT_M = { 0: 1, 1: 0.0254, 2: 0.3048, 3: 1609.344, 4: 0.001, 5: 0.01, 6: 1, 7: 1000, 10: 0.9144, 21: 1200 / 3937 };

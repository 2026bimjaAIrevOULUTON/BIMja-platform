// What already stands around a located site, from OpenStreetMap, and how a design fits against it: which mapped
// buildings, roads, railways, power lines and water it covers, and how far the nearest of each is, in plan. Mapped by
// volunteers, usually a few metres out and never complete, so it is a first check and not a survey. Loaded on demand.
import { latLonToLocal } from "./utm.js";

export const KINDS = { building: "Building", road: "Road or path (centre line)", railway: "Railway (centre line)", power: "Power line", water: "Water", aeroway: "Airfield", pipeline: "Pipeline" };
export const existingQuery = ({ lat, lon }, radius_m) => { const at = `(around:${Math.round(radius_m)},${lat},${lon})`;
  return `[out:json][timeout:25];(way["building"]${at};relation["building"]${at};way["highway"]${at};way["railway"]${at};way["power"~"^(line|minor_line|cable)$"]${at};way["natural"="water"]${at};relation["natural"="water"]${at};way["waterway"]${at};way["aeroway"]${at};way["man_made"="pipeline"]${at};);out geom;`; };

const kindOf = (t) => (t.building ? "building" : t.highway ? "road" : t.railway ? "railway" : t.power ? "power" : t.natural === "water" || t.waterway ? "water" : t.aeroway ? "aeroway" : t.man_made === "pipeline" ? "pipeline" : null);
const GONE = /^(abandoned|razed|demolished|proposed|construction|platform|no)$/;

const same = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.01, isRing = (l) => l.length > 3 && same(l[0], l.at(-1));
/** Joins lines that share an end, as the pieces of one outline do: {rings: closed outlines, lines: what does not close}. */
export function join(pieces) {
  const rings = [], lines = [], left = pieces.filter((l) => l.length > 1).map((l) => l.slice());
  while (left.length) { let l = left.pop(); for (let on = true; on && !isRing(l);) { on = false; for (let i = 0; i < left.length; i++) { const m = left[i], end = l.at(-1), add = same(end, m[0]) ? m : same(end, m.at(-1)) ? m.slice().reverse() : null; if (add) { l = l.concat(add.slice(1)); } else if (same(l[0], m.at(-1))) l = m.concat(l.slice(1)); else if (same(l[0], m[0])) l = m.slice().reverse().concat(l.slice(1)); else continue; left.splice(i, 1); on = true; break; } }
    if (isRing(l)) rings.push(l.slice(0, -1)); else lines.push(l); }
  return { rings, lines };
}

/** Overpass JSON -> [{id, kind, what, name, area, rings: [[[x, y]]] in project metres}]. An area may have several outlines and holes (a point inside an odd number of them is in it); a line has one, open. */
export function existingFeatures(json, geo) {
  const out = [], local = (g) => (Array.isArray(g) ? g : []).filter((p) => Number.isFinite(p?.lat) && Number.isFinite(p?.lon)).map((p) => latLonToLocal(geo, p.lat, p.lon));
  const push = (id, tags, outer, inner = []) => {
    const kind = kindOf(tags); if (!kind || GONE.test(tags[{ road: "highway", building: "building", railway: "railway" }[kind]] || "")) return;
    const solid = ["building", "water"].includes(kind) || tags.area === "yes" || /apron|terminal|hangar/.test(tags.aeroway || ""), { rings, lines } = solid ? join(outer) : { rings: [], lines: outer.filter((l) => l.length > 1) };
    const what = String(tags.highway || tags.railway || tags.power || tags.waterway || tags.aeroway || (tags.building && tags.building !== "yes" ? tags.building : "") || "").replace(/_/g, " ");
    const f = { id, kind, what: [what, tags.tunnel && tags.tunnel !== "no" ? "in tunnel" : "", tags.bridge && tags.bridge !== "no" ? "on bridge" : "", tags.voltage ? `${String(tags.voltage).slice(0, 20)} V` : ""].filter(Boolean).join(", ").slice(0, 80), name: String(tags.name || tags.ref || "").slice(0, 80) };
    if (rings.length) out.push({ ...f, area: true, rings: [...rings, ...join(inner).rings] }); for (const l of lines) out.push({ ...f, area: false, rings: [l] });
  };
  for (const e of Array.isArray(json?.elements) ? json.elements : []) { if (!e?.tags) continue; const of = (role) => (e.members || []).filter((m) => m.type === "way" && (m.role || "outer") === role).map((m) => local(m.geometry));
    if (e.type === "way") push(`way/${e.id}`, e.tags, [local(e.geometry)]); else if (e.type === "relation") push(`relation/${e.id}`, e.tags, of("outer"), of("inner")); }
  return out;
}

const box = (pts) => { const b = [Infinity, Infinity, -Infinity, -Infinity]; for (const [x, y] of pts) { if (x < b[0]) b[0] = x; if (y < b[1]) b[1] = y; if (x > b[2]) b[2] = x; if (y > b[3]) b[3] = y; } return b; };
const apart = (a, b) => Math.hypot(Math.max(0, a[0] - b[2], b[0] - a[2]), Math.max(0, a[1] - b[3], b[1] - a[3]));
export const inside = ([x, y], poly) => { let on = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [xi, yi] = poly[i], [xj, yj] = poly[j]; if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) on = !on; } return on; };
const toSeg = (p, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], l = dx * dx + dy * dy, t = l ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l)) : 0, q = [a[0] + t * dx, a[1] + t * dy]; return { d: Math.hypot(p[0] - q[0], p[1] - q[1]), q }; };
const side = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
/** Shortest way between two segments: {d, from, to}. */
export function between(a, b, c, e) {
  const s1 = side(a, b, c), s2 = side(a, b, e), s3 = side(c, e, a), s4 = side(c, e, b);
  if (s1 * s2 < 0 && s3 * s4 < 0) { const t = s3 / (s3 - s4), p = [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]; return { d: 0, from: p, to: p }; }
  let best = null; const take = (d, from, to) => { if (!best || d < best.d) best = { d, from, to }; };
  for (const p of [a, b]) { const r = toSeg(p, c, e); take(r.d, p, r.q); } for (const p of [c, e]) { const r = toSeg(p, a, b); take(r.d, r.q, p); } return best;
}

/** One feature against the design: design is [{tris: [[p, p, p]]}] in plan metres. */
function nearest(f, parts, limit) {
  const fb = f.box, within = (p) => f.rings.reduce((on, r) => on !== inside(p, r), false); let best = { d: limit, from: null, to: null };
  for (const { p, d } of parts.map((p) => ({ p, d: apart(p.box, fb) })).filter((x) => x.d < limit).sort((a, b) => a.d - b.d)) {
    if (d >= best.d) break;
    for (let t = 0; t < p.tris.length; t++) { const T = p.tris[t]; if (apart(p.boxes[t], fb) >= best.d) continue;
      if (f.area && within(T[0])) return { d: 0, from: T[0], to: T[0] }; if (Math.abs(side(T[0], T[1], T[2])) > 1e-9) for (const [p0] of f.rings) if (inside(p0, T)) return { d: 0, from: p0, to: p0 };
      for (const r of f.rings) for (let i = 0, n = r.length; i < n - (f.area ? 0 : 1); i++) { const a = r[i], b = r[(i + 1) % n]; if (apart(p.boxes[t], box([a, b])) >= best.d) continue; for (let k = 0; k < 3; k++) { const way = between(T[k], T[(k + 1) % 3], a, b); if (way.d < best.d) best = way; if (!way.d) return way; } } }
  }
  return best.from ? best : null;
}

/** {crossed: [...], nearest: {kind: ...}, counts}: what the design covers or crosses in plan, and the nearest of each kind it does not. */
export function siteFit(features, design, { within_m = 1000 } = {}) {
  const parts = design.map(({ tris }) => ({ tris, box: box(tris.flat()), boxes: tris.map(box) })).filter((p) => p.tris.length), counts = {}, crossed = [], near = {};
  for (const f of features) { counts[f.kind] = (counts[f.kind] || 0) + 1; const r = nearest({ ...f, box: box(f.rings.flat()) }, parts, Math.min(within_m, near[f.kind]?.d ?? Infinity)); if (!r) continue;
    const row = { id: f.id, kind: f.kind, what: f.what, name: f.name, d: r.d, distance_m: +r.d.toFixed(1), from: r.from.map((v) => +v.toFixed(2)), to: r.to.map((v) => +v.toFixed(2)) };
    if (r.d === 0) crossed.push(row); else near[f.kind] = row; }
  const clean = ({ d, ...row }) => row; return { crossed: crossed.map(clean), nearest: Object.fromEntries(Object.entries(near).map(([k, r]) => [k, clean(r)])), counts };
}

// Reading a linked DWG: the part that takes time, kept free of the app's state so that it also runs in a worker
// (src/site/dwg-worker.js) and a large drawing does not hold up the page.
import { readDWGdb } from "./dwg.js";
import { buildScene } from "./dwg-scene.js";
import { UNIT_M } from "./siteplan.js";

/** Fingerprint of a file's bytes (53 bits), to tell whether it changed. */
export function print(u8) { let a = 0xdeadbeef, b = 0x41c6ce57; for (let i = 0; i < u8.length; i++) { a = Math.imul(a ^ u8[i], 2654435761); b = Math.imul(b ^ u8[i], 1597334677); }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909); b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909); return `${(b >>> 0).toString(16).padStart(8, "0")}${(a >>> 0).toString(16).padStart(8, "0")}`; }

/** Where a drawing is, what Zoom frames (view) and where its linework is dense (core), from a sample of its line ends. Typical positions, not the extents: one stray line at 0,0 must not decide where the drawing belongs. */
export function frameOf(all, b, wanted) { // wanted: what the link shows where that differs from the file
  const shown = all.filter((l) => (typeof wanted?.[l.name] === "boolean" ? wanted[l.name] : l.on) !== false), layers = shown.length ? shown : all, ends = layers.flatMap((l) => { const n = l.segs.length / 6, take = Math.min(n, 200), out = []; // spread by the golden ratio, not at a fixed step: a block repeated on a grid (columns, seats, ceiling tiles) has its lines in a regular order, and a fixed step can land in one row of it every time
    for (let j = 0; j < take; j++) { const i = n <= 200 ? j : Math.floor(((j * 0.6180339887498949) % 1) * n); for (const e of [0, 3]) out.push([l.segs[i * 6 + e], l.segs[i * 6 + e + 1]]); } return out; });
  const row = [0, 1].map((i) => ends.map((p) => p[i]).sort((x, y) => x - y)), q = (i, f, round = Math.floor) => row[i][round((ends.length - 1) * f)] ?? 0;
  const lo = [q(0, 0.05), q(1, 0.05)], hi = [q(0, 0.95, Math.ceil), q(1, 0.95, Math.ceil)], span = [hi[0] - lo[0], hi[1] - lo[1]], middle = [q(0, 0.5), q(1, 0.5)];
  if (!ends.length && b) return { middle: [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2], view: b, core: b }; // nothing is held (a large drawing with every layer hidden): its extents still say where it is
  // What is shown and held, exactly: Zoom never frames more than that. (The drawing's extents `b` are of the whole file, with what is hidden or cut at the limit, and can reach far beyond.)
  const t = [Infinity, Infinity, -Infinity, -Infinity]; for (const l of layers) for (let i = 0, s = l.segs; i < s.length; i += 3) { const x = s[i], y = s[i + 1]; if (x < t[0]) t[0] = x; if (x > t[2]) t[2] = x; if (y < t[1]) t[1] = y; if (y > t[3]) t[3] = y; }
  if (b && ends.length) b = [Math.max(b[0], t[0]), Math.max(b[1], t[1]), Math.min(b[2], t[2]), Math.min(b[3], t[3])];
  if (!b || (!span[0] && !span[1])) return { middle, view: b, core: b }; // nearly everything on one spot: frame all of it
  const core = [q(0, 0.25), q(1, 0.25), q(0, 0.75, Math.ceil), q(1, 0.75, Math.ceil)]; // where half of the linework is: what an automatic view of the site may count
  return { middle, core: core[2] > core[0] || core[3] > core[1] ? core : b, view: [Math.max(b[0], lo[0] - span[0]), Math.max(b[1], lo[1] - span[1]), Math.min(b[2], hi[0] + span[0]), Math.min(b[3], hi[1] + span[1])] };
}

/** Read a DWG (Uint8Array): → { file: what the link's record keeps, scene: its linework (see buildScene) }. Throws with a code when it cannot be read. */
export function parseLink(u8, { scale, layers, keepOff, most } = {}) { // `layers`: what the link shows where that differs from the file, so that a hidden layer that was switched on is read
  const r = readDWGdb(u8); if (!r.ok) throw Object.assign(new Error(r.error), { code: r.code || "bad_arg" });
  const unit = scale ?? UNIT_M[r.units] ?? 1, s = buildScene(r.db, { xrefs: r.xrefs, unit, total: r.total, layers, ...(keepOff != null ? { keepOff } : {}), ...(most != null ? { most } : {}) }), hash = print(u8);
  const f = frameOf(s.layers, s.box, layers), H = r.db.header || {}, lo = H.EXTMIN, hi = H.EXTMAX, saved = lo && hi && [lo.x, lo.y, hi.x, hi.y].every((v) => Number.isFinite(v) && Math.abs(v) < 1e19) && hi.x >= lo.x && hi.y >= lo.y ? [lo.x, lo.y, hi.x, hi.y] : null; // the extents the CAD program wrote when it saved
  return { scene: s, file: { hash, bytes: u8.length, version: r.version, units: r.units, entities: s.entities, segments: s.segments, lines: s.lines, lines_on: s.lines_on, box: s.box, thawed: s.thawed, saved, view: f.view, middle: f.middle, nested: s.nested, not_shown: s.not_shown } };
}

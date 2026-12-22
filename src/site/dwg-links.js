// Linked DWG files: what an external reference is in CAD. The project keeps one record per link (name, version of the
// file it last read, units, placement, layers switched off); the linework is read from the DWG each time and is held in
// memory only, so a saved project carries no copy of it. Nothing here writes a DWG.
// State: bus.extra.dwgLinks = { list: [record] }. Drawn linework: bus.dwgScenes, by the file's fingerprint.
import { readDWGdb } from "./dwg.js";
import { buildScene } from "./dwg-scene.js";
import { UNIT_M } from "./siteplan.js";
import { siteSurfaces } from "./commands.js";
import { mapToLocal } from "../geo/geo.js";

const fail = (m, code = "bad_arg") => { throw Object.assign(new Error(m), { code }); };
const scenes = (bus) => (bus.dwgScenes ||= new Map());
const list = (bus) => bus.extra.dwgLinks?.list || [];
const find = (bus, id) => list(bus).find((l) => l.id === id) || fail(`no linked DWG ${id}`, "no_such_element");
const UNIT_NAME = { 1: "inches", 2: "feet", 4: "millimetres", 5: "centimetres", 6: "metres", 7: "kilometres", 10: "yards", 21: "US survey feet" };
const r3 = (v) => +v.toFixed(3);
/** Fingerprint of a file's bytes (53 bits), to tell whether it changed. */
function print(u8) { let a = 0xdeadbeef, b = 0x41c6ce57; for (let i = 0; i < u8.length; i++) { a = Math.imul(a ^ u8[i], 2654435761); b = Math.imul(b ^ u8[i], 1597334677); }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909); b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909); return `${(b >>> 0).toString(16).padStart(8, "0")}${(a >>> 0).toString(16).padStart(8, "0")}`; }

/** Where a drawing is, what Zoom frames (view) and where its linework is dense (core), from a sample of its line ends. Typical positions, not the extents: one stray line at 0,0 must not decide where the drawing belongs. */
export function frameOf(all, b) {
  const shown = all.filter((l) => l.on !== false), layers = shown.length ? shown : all, ends = layers.flatMap((l) => { const n = l.segs.length / 6, k = Math.max(1, Math.floor(n / 50)), out = []; for (let i = 0; i < n; i += k) for (const e of [0, 3]) out.push([l.segs[i * 6 + e], l.segs[i * 6 + e + 1]]); return out; });
  const row = [0, 1].map((i) => ends.map((p) => p[i]).sort((x, y) => x - y)), q = (i, f, round = Math.floor) => row[i][round((ends.length - 1) * f)] ?? 0;
  const lo = [q(0, 0.05), q(1, 0.05)], hi = [q(0, 0.95, Math.ceil), q(1, 0.95, Math.ceil)], span = [hi[0] - lo[0], hi[1] - lo[1]], middle = [q(0, 0.5), q(1, 0.5)];
  if (!b || (!span[0] && !span[1])) return { middle, view: b, core: b }; // nearly everything on one spot: frame all of it
  const core = [q(0, 0.25), q(1, 0.25), q(0, 0.75, Math.ceil), q(1, 0.75, Math.ceil)]; // where half of the linework is: what an automatic view of the site may count
  return { middle, core: core[2] > core[0] || core[3] > core[1] ? core : b, view: [Math.max(b[0], lo[0] - span[0]), Math.max(b[1], lo[1] - span[1]), Math.min(b[2], hi[0] + span[0]), Math.min(b[3], hi[1] + span[1])] };
}

/** Read a DWG (Uint8Array) for linking: keeps its linework in memory and returns what the record needs. */
export function readLink(bus, u8, { scale } = {}) {
  const r = readDWGdb(u8); if (!r.ok) fail(r.error, r.code || "bad_arg");
  const unit = scale ?? UNIT_M[r.units] ?? 1, s = buildScene(r.db, { xrefs: r.xrefs, unit, total: r.total }), hash = print(u8), keep = scenes(bus); keep.delete(hash); keep.set(hash, s);
  const spare = [...keep.keys()].filter((h) => h !== hash && !list(bus).some((l) => l.file.hash === h)); for (const h of spare.slice(0, -2)) keep.delete(h); // the last two replaced versions stay for undo
  const f = frameOf(s.layers, s.box), H = r.db.header || {}, lo = H.EXTMIN, hi = H.EXTMAX, saved = lo && hi && [lo.x, lo.y, hi.x, hi.y].every((v) => Number.isFinite(v) && Math.abs(v) < 1e19) && hi.x >= lo.x && hi.y >= lo.y ? [lo.x, lo.y, hi.x, hi.y] : null; // the extents the CAD program wrote when it saved
  return { hash, bytes: u8.length, version: r.version, units: r.units, entities: s.entities, segments: s.segments, box: s.box, thawed: s.thawed, saved, view: f.view, middle: f.middle, nested: s.nested, not_shown: s.not_shown };
}
export const sceneOf = (bus, l) => scenes(bus).get(l.file.hash) || null;

/** Drawing coordinates → map (or the drawing's own) metres. */
const toMetres = (l) => { const c = Math.cos((l.rotation * Math.PI) / 180), s = Math.sin((l.rotation * Math.PI) / 180), k = l.scale; return (p) => { const x = p[0] * k, y = p[1] * k; return [x * c - y * s + l.offset[0], x * s + y * c + l.offset[1], (p[2] || 0) * k]; }; };
/**
 * The heights of a linked drawing in the model. The model's zero is the project's level: the floor level of a survey, or the height of its location.
 * flat: everything lies on the ground. drawn: the drawn levels are kept, and `base` (metres) is the drawn level that stands at the model's zero.
 * Unless set on the link: flat when fewer than half of the line ends carry a level (a plan with a few stray heights) or when most levels span more than 300 m, else drawn, with the project's
 * level as base when the drawing's levels are near it, and otherwise its own lowest levels, so that it rests on the ground. Levels far outside the
 * rest (more than 100 m, and ten times the usual range) are strays: they are drawn on the ground.
 */
const SITE_RANGE = 300; // metres between the 5th and 95th percentile of the drawn levels
export function levelsOf(bus, l) {
  const L = sceneOf(bus, l)?.levels, k = l.scale, site = bus.extra.site, v = site?.points?.length ? siteSurfaces(site) : null, h = bus.extra.geo?.anchor?.height;
  const project = v ? site.ffl ?? (Number.isFinite(v.tin.at(0, 0)) ? v.tin.at(0, 0) + 0.45 : (v.tin.box.z0 + v.tin.box.z1) / 2) : h || null, set = l.levels === "flat" || l.levels === "drawn";
  const drawn = L ? { share_with_level: +L.share.toFixed(3), usual_m: [L.low, L.mid, L.high].map((z) => r3(z * k)), lowest_m: r3(L.min * k), highest_m: r3(L.max * k) } : { share_with_level: 0 };
  const wide = L ? (L.high - L.low) * k : 0, mode = set ? l.levels : L && L.share >= 0.5 && wide <= SITE_RANGE ? "drawn" : "flat"; // levels that span more than a site does are not levels: such a plan lies flat unless the person says otherwise
  if (mode === "flat") return { mode, set, why: set ? "set on the link" : !L ? "no levels are drawn" : L.share < 0.5 ? `only ${Math.round(L.share * 100)} % of the line ends carry a level` : `most of its levels span ${Math.round(wide)} m, more than a site does`, drawn };
  const near = project != null && L && Math.abs(L.mid * k - project) <= 100, base = Number.isFinite(l.base) ? l.base : near || !L ? project ?? 0 : L.low * k;
  const spread = L ? Math.max(100, 10 * (L.high - L.low) * k) : Infinity, keep = L ? [L.mid * k - spread, L.mid * k + spread] : [-Infinity, Infinity];
  return { mode, set, base, keep, base_from: Number.isFinite(l.base) ? "set on the link" : near || !L ? (v ? "the project's floor level (survey)" : project != null ? "the height of the project's location" : "zero") : "the drawing's own low levels, so that it rests on the ground", drawn };
}
/** Drawing coordinates → the model's metres, following the georeference as it is now. A level under a millimetre means that no level was drawn: it stays on the ground plane. */
export function placer(bus, l) {
  const M = toMetres(l), geo = bus.extra.geo?.anchor, anchor = Number.isFinite(geo?.easting) ? geo : null, o = bus.extra.site?.origin || [0, 0], lv = levelsOf(bus, l), flat = lv.mode === "flat";
  return (p) => { const q = M(p), z = flat || Math.abs(q[2]) < 0.001 || q[2] < lv.keep[0] || q[2] > lv.keep[1] ? 0 : q[2] - lv.base; if (l.coords !== "map") return [q[0], q[1], z]; if (anchor) { const a = mapToLocal([q[0], q[1], 0], anchor); return [a[0], a[1], z]; } return [q[0] - o[0], q[1] - o[1], z]; };
}

function report(bus, l, full) {
  const s = sceneOf(bus, l), f = l.file, M = toMetres(l), warnings = [], same = (a, c) => a && c && a.every((v, i) => Math.abs(v - c[i]) < 1e-6);
  const span = (b) => (b ? [M([b[0], b[1]]), M([b[2], b[1]]), M([b[2], b[3]]), M([b[0], b[3]])].reduce((o, p) => [Math.min(o[0], r3(p[0])), Math.min(o[1], r3(p[1])), Math.max(o[2], r3(p[0])), Math.max(o[3], r3(p[1]))], [Infinity, Infinity, -Infinity, -Infinity]) : null);
  const b = "thawed" in f ? f.thawed : f.box, part = b && !same(b, f.box);
  if (!l.scale_given && !UNIT_NAME[f.units]) warnings.push("the DWG does not say its units: read as metres (set scale to change it)");
  if (l.coords === "map" && !Number.isFinite(bus.extra.geo?.anchor?.easting)) warnings.push("the drawing has map coordinates but the project is not located yet: set the CRS and location so that it sits on the satellite ground");
  else if (l.coords === "map") { const g = bus.extra.geo.anchor, m = M(f.middle), km = Math.hypot(m[0] - g.easting, m[1] - g.northing) / 1000; if (km > 20) warnings.push(`the drawing lies ${km.toFixed(0)} km from the project's location: check that both use the same coordinate system (${bus.extra.geo.crs || "none set"})`); }
  if (f.nested.length) warnings.push(`${f.nested.length} DWG${f.nested.length > 1 ? "s" : ""} referred to inside this one ${f.nested.length > 1 ? "are" : "is"} not opened: link ${f.nested.map((n) => n.path.split(/[\\/]/).pop() || n.name).join(", ")} separately`);
  if (part) warnings.push("extents_m leaves out the linework on frozen layers, as AutoCAD's extents do; extents_all_m has everything");
  const lv = s ? levelsOf(bus, l) : null, m2 = (z) => z.toFixed(2); if (lv?.mode === "flat" && !lv.set && lv.drawn.share_with_level > 0) warnings.push(`drawn flat on the ground, because ${lv.why}: set levels to drawn to see them (${m2(lv.drawn.lowest_m)} to ${m2(lv.drawn.highest_m)} m)`);
  if (lv?.mode === "drawn" && (lv.drawn.lowest_m < lv.keep[0] || lv.drawn.highest_m > lv.keep[1])) warnings.push(`levels outside ${m2(lv.keep[0])} to ${m2(lv.keep[1])} m are far from the rest (the drawing has ${m2(lv.drawn.lowest_m)} to ${m2(lv.drawn.highest_m)} m): those lines are drawn on the ground`);
  if (lv?.drawn.highest_m - lv?.drawn.lowest_m > 1000) warnings.push(`the drawn levels span ${((lv.drawn.highest_m - lv.drawn.lowest_m) / 1000).toFixed(1)} km (${m2(lv.drawn.lowest_m)} to ${m2(lv.drawn.highest_m)} m): some of them cannot be real levels`);
  const no = Object.entries(f.not_shown).map(([k, n]) => `${k} ${n}`); if (no.length) warnings.push(`not drawn: ${no.join(", ")}`);
  return { id: l.id, name: l.name, ...(l.path ? { path: l.path } : {}), state: !l.loaded ? "unloaded" : s ? "loaded" : "not found", modified: l.modified || null, auto: l.auto, version: f.version, units: UNIT_NAME[f.units] || "not stated", metres_per_unit: l.scale, coords: l.coords, offset: l.offset, rotation: l.rotation, ...(lv ? { levels: { mode: lv.mode, chosen: lv.set ? "set on the link" : "by BIMja", ...(lv.mode === "drawn" ? { base_m: r3(lv.base), base_from: lv.base_from } : { why: lv.why }), ...lv.drawn } } : {}),
    extents_m: span(b), ...(part ? { extents_all_m: span(f.box) } : {}), ...(f.saved ? { saved_extents_m: span(f.saved), saved_extents_note: "as written in the file when it was last saved; AutoCAD works them out again on opening, so these can be out of date" } : {}),
    entities: f.entities, lines: f.segments, nested: f.nested, not_shown: f.not_shown, warnings, ...(full && s ? { layers: s.layers.map((y) => ({ name: y.name, on: l.layers[y.name] ?? y.on, ...(y.frozen ? { frozen: true } : {}), lines: y.cols.length })) } : {}) };
}

function place(a, l) {
  if (a.scale != null) { if (!(+a.scale > 0)) fail("scale: metres per drawing unit, above 0"); l.scale = +a.scale; l.scale_given = true; }
  if (a.coords != null) { if (!["map", "local"].includes(a.coords)) fail("coords: map or local"); l.coords = a.coords; }
  if (a.offset != null) { if (!Array.isArray(a.offset) || a.offset.length < 2 || !a.offset.slice(0, 2).every(Number.isFinite)) fail("offset is [x, y] in metres"); l.offset = a.offset.slice(0, 2); }
  if (a.rotation != null) { if (!Number.isFinite(+a.rotation)) fail("rotation in degrees"); l.rotation = +a.rotation; }
  if (a.path != null) l.path = String(a.path).slice(0, 400);
  if (a.auto != null) l.auto = !!a.auto;
  if (a.levels != null) { if (!["auto", "flat", "drawn"].includes(a.levels)) fail("levels: auto, flat (everything on the ground) or drawn (the levels as drawn)"); if (a.levels === "auto") delete l.levels; else l.levels = a.levels; }
  if (a.base !== undefined) { if (a.base === null || a.base === "auto") delete l.base; else if (Number.isFinite(+a.base)) l.base = +a.base; else fail("base: the drawn level, in metres, that stands at the model's zero (or null to let BIMja choose)"); }
}

export function dwg_link(bus, a) {
  const old = a.id ? find(bus, a.id) : null;
  if (!a.file) { // the log keeps what was read, not the file
    if (a.base64 == null) fail("give the DWG as base64"); const bin = atob(a.base64), u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    a.file = readLink(bus, u8, { scale: a.scale ?? (old?.scale_given ? old.scale : undefined) }); delete a.base64;
  }
  const f = a.file; if (!f.hash) fail("give the DWG as base64");
  if (!f.segments) fail(old?.file.segments ? `${old.name} reads as empty now, so the version already shown stays (is it still being saved?)` : "nothing to show: the model space of this DWG is empty, or the file is damaged");
  const L = (bus.extra.dwgLinks ||= { list: [] }).list, unit = UNIT_M[f.units] ?? 1;
  const l = old || { id: (a.new_id ||= `X${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`), loaded: true, auto: true, layers: {}, offset: [0, 0], rotation: 0, scale: unit, coords: Math.max(Math.abs(f.middle[0]), Math.abs(f.middle[1])) * (a.scale ?? unit) > 20000 ? "map" : "local" };
  l.name = String(a.name || l.name || "drawing.dwg").slice(0, 120); l.modified = a.modified || null; l.file = f; l.loaded = true; if (!l.scale_given) l.scale = unit; place(a, l);
  if (!old) L.push(l);
  const site = (bus.extra.site ||= { origin: null, points: [], sources: [] }); if (l.coords === "map" && !Number.isFinite(bus.extra.geo?.anchor?.easting) && !site.origin) site.origin = f.middle.map((v) => Math.round(v * l.scale)); // as survey_import does: the project gets one origin
  return { reloaded: !!old, ...report(bus, l) };
}
export function dwg_link_set(bus, a) {
  const l = find(bus, a.id); place(a, l); if (a.loaded != null) l.loaded = !!a.loaded;
  if (a.layers != null) { if (typeof a.layers !== "object" || Array.isArray(a.layers)) fail("layers is {name: true or false}"); const s = sceneOf(bus, l); for (const [k, on] of Object.entries(a.layers)) { if (s && !s.layers.some((y) => y.name === k)) fail(`${l.name} has no drawn layer ${k}`, "no_such_element"); l.layers[k] = !!on; } }
  return report(bus, l);
}
export function dwg_unlink(bus, a) { const l = find(bus, a.id); bus.extra.dwgLinks.list = list(bus).filter((x) => x !== l); return { detached: l.name }; }
export function dwg_links(bus, a = {}) {
  const L = a.id ? [find(bus, a.id)] : list(bus), links = L.map((l) => report(bus, l, true)); if (!a.find) return { links };
  const q = String(a.find).toLowerCase(), max = a.limit || 200, hits = []; let total = 0; const has = (...s) => s.some((t) => String(t || "").toLowerCase().includes(q));
  for (const l of L) { const s = l.loaded && sceneOf(bus, l); if (!s) continue; const M = toMetres(l), P = placer(bus, l), add = (what, p) => { if (++total <= max) hits.push({ link: l.name, ...what, drawing: p.map((v) => +v.toFixed(6)), [l.coords === "map" ? "map_m" : "placed_m"]: M(p).map(r3), model_m: P(p).map(r3) }); };
    for (const m of s.marks) if (has(m.block, m.layer, ...(m.values || []))) add({ kind: m.point ? "point" : "block", ...(m.block ? { block: m.block } : {}), ...(m.in ? { inside: m.in } : {}), ...(m.values ? { values: m.values } : {}), layer: m.layer }, m.at);
    for (const t of s.labels) if (has(t.text)) add({ kind: "text", text: t.text, layer: t.layer }, t.at); }
  return { links, found: hits, total, note: "drawing: the coordinate as drawn, in the drawing's own units; map_m or placed_m: after the link's scale, rotation and offset; model_m: in the model. A text's position is where the text is placed, not the point it describes. Blocks and points give the drawn position; inside names the block they stand in." };
}

// Linked DWG files: what an external reference is in CAD. The project keeps one record per link (name, version of the
// file it last read, units, placement, layers switched off); the linework is read from the DWG each time and is held in
// memory only, so a saved project carries no copy of it. Nothing here writes a DWG.
// State: bus.extra.dwgLinks = { list: [record] }. Drawn linework: bus.dwgScenes, by the file's fingerprint.
import { parseLink, frameOf } from "./dwg-read.js";
import { UNIT_M } from "./siteplan.js";
export { frameOf, parseLink };
import { siteSurfaces } from "./commands.js";
import { mapToLocal } from "../geo/geo.js";

const fail = (m, code = "bad_arg") => { throw Object.assign(new Error(m), { code }); };
const scenes = (bus) => (bus.dwgScenes ||= new Map());
const list = (bus) => bus.extra.dwgLinks?.list || [];
/** What a link knows of its drawing. A link that lost this record (a project file edited or cut by hand) reads as a drawing that is not loaded, instead of stopping every other one. */
const NONE = Object.freeze({ hash: "", bytes: 0, segments: 0, entities: 0, units: 0, box: null, thawed: null, view: null, middle: [0, 0], nested: [], not_shown: {} });
export const fileOf = (l) => (l?.file && typeof l.file === "object" ? l.file : NONE);
const base = (n) => String(n.path || "").split(/[\\/]/).pop() || n.name;
const find = (bus, id) => list(bus).find((l) => l.id === id) || fail(`no linked DWG ${id}`, "no_such_element");
const UNIT_NAME = { 1: "inches", 2: "feet", 4: "millimetres", 5: "centimetres", 6: "metres", 7: "kilometres", 10: "yards", 21: "US survey feet" };
const r3 = (v) => +v.toFixed(3);
/** Keep a drawing's linework in memory under its fingerprint. The last two replaced versions stay for undo, unless they are large. */
export function keepScene(bus, hash, scene) { const keep = scenes(bus); keep.delete(hash); keep.set(hash, scene); scene.rev = bus.dwgRev = (bus.dwgRev || 0) + 1; /* each reading has its number, so that the app draws what was read last even when the record did not change */ const spare = [...keep.keys()].filter((h) => h !== hash && !list(bus).some((l) => fileOf(l).hash === h)); for (const [i, h] of spare.entries()) if (i < spare.length - 2 || keep.get(h).segments > 300000) keep.delete(h); } // a large replaced version is let go at once: it would hold hundreds of megabytes
/** Forget the linework of drawings that are unloaded, so that they cost nothing. */
export function dropUnloaded(bus) { const used = new Set(list(bus).filter((l) => l.loaded).map((l) => fileOf(l).hash)); for (const l of list(bus)) if (!l.loaded && !used.has(fileOf(l).hash)) scenes(bus).delete(fileOf(l).hash); }
/** Read a DWG (Uint8Array) for linking: keeps its linework in memory and returns what the record needs. */
export function readLink(bus, u8, opt, id) { let r; try { r = parseLink(u8, { ...opt, ...bus.dwgLimits }); const all = shared(bus, r.file.hash, id, opt?.layers); if (all) r = parseLink(u8, { ...opt, ...bus.dwgLimits, layers: all }); } catch (e) { fail(e.message, e.code); } keepScene(bus, r.file.hash, r.scene); return r.file; }
/**
 * Two links to the same file share its linework, and a large drawing holds only the layers that are shown: so what is read has to serve every link to those bytes.
 * → the layers to read for (shown where any of the links shows them), or null when no other link shares the file or `own` already says the same.
 */
export function shared(bus, hash, id, own) {
  const others = list(bus).filter((l) => l.id !== id && l.loaded && fileOf(l).hash === hash); if (!others.length) return null;
  const mine = own || {}, names = new Set([mine, ...others.map((l) => l.layers || {})].flatMap((o) => Object.keys(o))), all = {};
  for (const k of names) { const v = [mine[k], ...others.map((l) => (l.layers || {})[k])]; if (v.some((x) => x === true)) all[k] = true; else if (v.every((x) => x === false)) all[k] = false; } // hidden only where every link hides it; where one says nothing, the file decides
  const same = (a, b) => Object.keys({ ...a, ...b }).every((k) => a[k] === b[k]); return same(all, Object.fromEntries(Object.entries(mine).filter(([, v]) => typeof v === "boolean"))) ? null : all;
}
export const sceneOf = (bus, l) => scenes(bus).get(fileOf(l).hash) || null;

/** Drawing coordinates → map (or the drawing's own) metres. */
const toMetres = (l) => { const c = Math.cos((l.rotation * Math.PI) / 180), s = Math.sin((l.rotation * Math.PI) / 180), k = l.scale; return (p) => { const x = p[0] * k, y = p[1] * k; return [x * c - y * s + l.offset[0], x * s + y * c + l.offset[1], (p[2] || 0) * k]; }; };
/**
 * The heights of a linked drawing in the model. The model's zero is the project's level: the floor level of a survey, or the height of its location.
 * flat: everything lies on the ground. drawn: the drawn levels are kept, and `base` (metres) is the drawn level that stands at the model's zero.
 * Unless set on the link: flat when fewer than half of the line ends carry a level (a plan with a few stray heights), when most levels span more than 300 m,
 * when any level is more than a kilometre from another, when the tails are scattered, or when two groups of levels are mixed (some near zero, some near a real level); else drawn, with the project's
 * level as base when the drawing's levels are near it, and otherwise its own lowest levels, so that it rests on the ground. Levels far outside the
 * rest (more than 100 m, and ten times the usual range) are strays: they are drawn on the ground.
 */
const SITE_RANGE = 300, FAR = 1000, MIX = 30; // metres: the most between the 5th and 95th percentile of the levels of a site; a span no drawing of a site has; two groups of levels this far apart with nothing between are a mix
export function levelsOf(bus, l) {
  const L = sceneOf(bus, l)?.levels, k = l.scale, site = bus.extra.site, v = site?.points?.length ? siteSurfaces(site) : null, h = bus.extra.geo?.anchor?.height;
  const project = v ? site.ffl ?? (Number.isFinite(v.tin.at(0, 0)) ? v.tin.at(0, 0) + 0.45 : (v.tin.box.z0 + v.tin.box.z1) / 2) : h || null, set = l.levels === "flat" || l.levels === "drawn";
  const drawn = L ? { share_with_level: +L.share.toFixed(3), usual_m: [L.low, L.mid, L.high].map((z) => r3(z * k)), lowest_m: r3(L.min * k), highest_m: r3(L.max * k) } : { share_with_level: 0 };
  const wide = L ? (L.high - L.low) * k : 0, tails = L ? ((L.p99 ?? L.high) - (L.p1 ?? L.low)) * k : 0, m1 = (z) => (z * k).toFixed(1);
  // Auto draws levels only when they can be trusted as levels of one site. Anything else lies flat, and says why; the person can still ask for the drawn levels.
  const why = !L ? "no levels are drawn" : L.share < 0.5 ? `only ${Math.round(L.share * 100)} % of the line ends carry a level`
    : wide > SITE_RANGE ? `most of its levels span ${Math.round(wide)} m, more than a site does`
    : (L.max - L.min) * k > FAR ? `its levels reach from ${m1(L.min)} to ${m1(L.max)} m, which cannot be real levels`
    : tails > MIX && tails > 10 * wide ? `its levels are scattered over ${Math.round(tails)} m around the usual ${m1(L.low)} to ${m1(L.high)} m`
    : wide > MIX && (L.between ?? 1) < 0.05 ? `its levels are a mix of two kinds, some near ${m1(L.low)} m and some near ${m1(L.high)} m` : null;
  const mode = set ? l.levels : why ? "flat" : "drawn";
  if (mode === "flat") return { mode, set, why: set ? "set on the link" : why, drawn };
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
  const s = sceneOf(bus, l), f = fileOf(l), M = toMetres(l), warnings = [], same = (a, c) => a && c && a.every((v, i) => Math.abs(v - c[i]) < 1e-6);
  const span = (b) => (b ? [M([b[0], b[1]]), M([b[2], b[1]]), M([b[2], b[3]]), M([b[0], b[3]])].reduce((o, p) => [Math.min(o[0], r3(p[0])), Math.min(o[1], r3(p[1])), Math.max(o[2], r3(p[0])), Math.max(o[3], r3(p[1]))], [Infinity, Infinity, -Infinity, -Infinity]) : null);
  const b = "thawed" in f ? f.thawed : f.box, part = b && !same(b, f.box);
  if (!l.scale_given && !UNIT_NAME[f.units]) warnings.push("the DWG does not say its units: read as metres (set scale to change it)");
  if (l.coords === "map" && !Number.isFinite(bus.extra.geo?.anchor?.easting)) warnings.push("the drawing has map coordinates but the project is not located yet: set the CRS and location so that it sits on the satellite ground");
  else if (l.coords === "map") { const g = bus.extra.geo.anchor, m = M(f.middle), km = Math.hypot(m[0] - g.easting, m[1] - g.northing) / 1000; if (km > 20) warnings.push(`the drawing lies ${km.toFixed(0)} km from the project's location: check that both use the same coordinate system (${bus.extra.geo.crs || "none set"})`); }
  if (!l.file) warnings.unshift("this link has lost the record of its drawing: press Reload (or Find file…) and choose the DWG again, or send it again with dwg_link and this id");
  // a drawing referred to inside this one that is linked as its own entry and loaded is there to see (Hide is the person's own choice): only the others are named
  const mine = new Set(list(bus).filter((x) => x !== l && x.loaded && sceneOf(bus, x)).map((x) => String(x.name).toLowerCase())), nested = (f.nested || []).map((n) => ({ ...n, linked: mine.has(base(n).toLowerCase()) })), open = nested.filter((n) => !n.linked);
  if (open.length) warnings.push(`${open.length} DWG${open.length > 1 ? "s" : ""} referred to inside this one ${open.length > 1 ? "are" : "is"} not opened: link ${open.map(base).join(", ")} separately`);
  if (part) warnings.push("extents_m leaves out the linework on frozen layers, as AutoCAD's extents do; extents_all_m has everything");
  const lv = s ? levelsOf(bus, l) : null, m2 = (z) => z.toFixed(2); if (lv?.mode === "flat" && !lv.set && lv.drawn.share_with_level > 0) warnings.push(`drawn flat on the ground, because ${lv.why}: set levels to drawn to see them (${m2(lv.drawn.lowest_m)} to ${m2(lv.drawn.highest_m)} m)`);
  if (lv?.mode === "drawn" && (lv.drawn.lowest_m < lv.keep[0] || lv.drawn.highest_m > lv.keep[1])) warnings.push(`levels outside ${m2(lv.keep[0])} to ${m2(lv.keep[1])} m are far from the rest (the drawing has ${m2(lv.drawn.lowest_m)} to ${m2(lv.drawn.highest_m)} m): those lines are drawn on the ground`);
  if (lv?.drawn.highest_m - lv?.drawn.lowest_m > 1000) warnings.push(`the drawn levels span ${((lv.drawn.highest_m - lv.drawn.lowest_m) / 1000).toFixed(1)} km (${m2(lv.drawn.lowest_m)} to ${m2(lv.drawn.highest_m)} m): some of them cannot be real levels`);
  // Cut at the limit? The linework in memory says it for this link: one of the layers it shows is cut. (Links to the same file share the linework, which is read for all of them, so the record of one reading cannot say it for each.) Without linework, the record of the last reading stands.
  const beyond = (o) => Object.keys(o || {}).find((k) => k.startsWith("linework beyond")), noted = beyond(f.not_shown), cutAt = s ? (s.layers.some((y) => y.cut && (l.layers[y.name] ?? y.on)) ? noted || beyond(s.not_shown) || "linework beyond the limit" : undefined) : noted, linesOn = s ? s.layers.reduce((n, y) => n + ((l.layers[y.name] ?? y.on) ? y.lines ?? y.cols.length : 0), 0) : f.lines_on; // of the layers this link shows, whatever was read for another link to the same file
  const no = Object.entries(f.not_shown).filter(([k]) => k !== noted).map(([k, n]) => `${k} ${n}`);
  // a large drawing keeps no lines of its hidden layers: one that is switched on has to be read from the file
  const unread = s ? s.layers.filter((y) => y.held === false && (l.layers[y.name] ?? y.on)).map((y) => y.name) : [];
  const limit = bus.dwgLimits?.most ?? 7e6, over = unread.length > 0 && linesOn > limit, million = (n) => (n >= 1e6 ? `${n / 1e6} million` : n.toLocaleString("en"));
  if (unread.length) warnings.push(`${unread.length === 1 ? `layer ${unread[0]} is` : `${unread.length} layers are`} switched on but not read yet: this drawing is large, so the lines of its hidden layers are read from the file when they are wanted. nothing that is shown changes meanwhile${over ? `. With ${unread.length === 1 ? "it" : "them"} the layers shown hold ${linesOn.toLocaleString("en")} lines, more than the ${million(limit)} BIMja shows of one drawing: the drawing will be cut, and layers shown now can lose lines, so hide what is not needed first` : ""}. Press Reload under More on its row (Find file… where the row offers that instead) and BIMja reads the whole file again, or send the drawing again with dwg_link and this id`);
  if (cutAt) warnings.unshift(`INCOMPLETE: the drawing has more lines than BIMja shows of one drawing (${cutAt.replace("linework beyond ", "")}${linesOn ? `; the layers shown hold ${linesOn.toLocaleString("en")}` : ""}). What comes after them in the file is missing here, so do not check or measure against this drawing as a whole; split it in CAD, or freeze and purge what is not needed, and reload`);
  if (no.length) warnings.push(`not drawn: ${no.join(", ")}`);
  return { id: l.id, name: l.name, ...(l.path ? { path: l.path } : {}), state: !l.loaded ? "unloaded" : s ? "loaded" : "not found", visible: !l.hidden, complete: !cutAt, modified: l.modified || null, auto: l.auto, version: f.version, units: UNIT_NAME[f.units] || "not stated", metres_per_unit: l.scale, coords: l.coords, offset: l.offset, rotation: l.rotation, ...(lv ? { levels: { mode: lv.mode, chosen: lv.set ? "set on the link" : "by BIMja", ...(lv.mode === "drawn" ? { base_m: r3(lv.base), base_from: lv.base_from } : { why: lv.why }), ...lv.drawn } } : {}),
    extents_m: span(b), ...(part ? { extents_all_m: span(f.box) } : {}), ...(f.saved ? { saved_extents_m: span(f.saved), saved_extents_note: "as written in the file when it was last saved; AutoCAD works them out again on opening, so these can be out of date" } : {}),
    entities: f.entities, lines: f.lines ?? f.segments, ...((cutAt || over) && linesOn ? { lines_on_visible_layers: linesOn } : {}), ...(over ? { reading_cuts: true } : {}), nested, not_shown: f.not_shown, warnings, ...(full && s ? { layers: s.layers.map((y) => ({ name: y.name, on: l.layers[y.name] ?? y.on, ...(y.frozen ? { frozen: true } : {}), ...(y.held === false ? { not_read: true } : {}), ...(y.cut ? { cut: true } : {}), lines: y.lines ?? y.cols.length })) } : {}) };
}

function place(a, l) {
  if (a.scale != null) { if (!(+a.scale > 0)) fail("scale: metres per drawing unit, above 0"); l.scale = +a.scale; l.scale_given = true; }
  if (a.coords != null) { if (!["map", "local"].includes(a.coords)) fail("coords: map or local"); l.coords = a.coords; }
  if (a.offset != null) { if (!Array.isArray(a.offset) || a.offset.length < 2 || !a.offset.slice(0, 2).every(Number.isFinite)) fail("offset is [x, y] in metres"); l.offset = a.offset.slice(0, 2); }
  if (a.rotation != null) { if (!Number.isFinite(+a.rotation)) fail("rotation in degrees"); l.rotation = +a.rotation; }
  if (a.path != null) l.path = String(a.path).slice(0, 400);
  if (a.auto != null) l.auto = !!a.auto;
  if (a.visible != null) { if (a.visible) delete l.hidden; else l.hidden = true; }
  if (a.levels != null) { if (!["auto", "flat", "drawn"].includes(a.levels)) fail("levels: auto, flat (everything on the ground) or drawn (the levels as drawn)"); if (a.levels === "auto") delete l.levels; else l.levels = a.levels; }
  if (a.base !== undefined) { if (a.base === null || a.base === "auto") delete l.base; else if (Number.isFinite(+a.base)) l.base = +a.base; else fail("base: the drawn level, in metres, that stands at the model's zero (or null to let BIMja choose)"); }
}

const wantLayers = (a) => { if (a.layers == null) return {}; if (typeof a.layers !== "object" || Array.isArray(a.layers)) fail("layers is {name: true or false}"); return Object.fromEntries(Object.entries(a.layers).map(([k, on]) => [k, !!on])); };
export function dwg_link(bus, a) {
  const old = a.id ? find(bus, a.id) : null;
  if (!a.file) { // the log keeps what was read, not the file
    if (a.base64 == null) fail("give the DWG as base64"); const bin = atob(a.base64), u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    a.file = readLink(bus, u8, { scale: a.scale ?? (old?.scale_given ? old.scale : undefined), layers: { ...old?.layers, ...wantLayers(a) } }, old?.id); delete a.base64;
  }
  const f = a.file; if (!f.hash) fail("give the DWG as base64");
  if (!(f.lines ?? f.segments)) fail(fileOf(old).segments ? `${old.name} reads as empty now, so the version already shown stays (is it still being saved?)` : "nothing to show: the model space of this DWG is empty, or the file is damaged");
  const L = (bus.extra.dwgLinks ||= { list: [] }).list, unit = UNIT_M[f.units] ?? 1;
  const l = old || { id: (a.new_id ||= `X${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`), loaded: true, auto: true, layers: {}, offset: [0, 0], rotation: 0, scale: unit, coords: Math.max(Math.abs(f.middle[0]), Math.abs(f.middle[1])) * (a.scale ?? unit) > 20000 ? "map" : "local" };
  l.name = String(a.name || l.name || "drawing.dwg").slice(0, 120); l.modified = a.modified || null; l.file = f; l.loaded = true; if (!l.scale_given) l.scale = unit; place(a, l); Object.assign(l.layers, wantLayers(a));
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
  const L = a.id ? [find(bus, a.id)] : list(bus), links = L.map((l) => { try { return report(bus, l, true); } catch (e) { return { id: l.id, name: String(l.name ?? "drawing"), state: "not found", visible: !l.hidden, complete: true, modified: null, units: "not stated", entities: 0, lines: 0, nested: [], not_shown: {}, warnings: [`this link is damaged (${e.message}): remove it and add the drawing again`] }; } }); if (!a.find) return { links }; // (one damaged link never empties the list)
  const q = String(a.find).toLowerCase(), max = a.limit || 200, hits = []; let total = 0; const has = (...s) => s.some((t) => String(t || "").toLowerCase().includes(q));
  for (const l of L) { const s = l.loaded && sceneOf(bus, l); if (!s) continue; const M = toMetres(l), P = placer(bus, l), add = (what, p) => { if (++total <= max) hits.push({ link: l.name, ...what, drawing: p.map((v) => +v.toFixed(6)), [l.coords === "map" ? "map_m" : "placed_m"]: M(p).map(r3), model_m: P(p).map(r3) }); };
    for (const m of s.marks) if (has(m.block, m.layer, ...(m.values || []))) add({ kind: m.point ? "point" : "block", ...(m.block ? { block: m.block } : {}), ...(m.in ? { inside: m.in } : {}), ...(m.values ? { values: m.values } : {}), layer: m.layer }, m.at);
    for (const t of s.labels) if (has(t.text)) add({ kind: "text", text: t.text, layer: t.layer }, t.at); }
  return { links, found: hits, total, note: "drawing: the coordinate as drawn, in the drawing's own units; map_m or placed_m: after the link's scale, rotation and offset; model_m: in the model. A text's position is where the text is placed, not the point it describes. Blocks and points give the drawn position; inside names the block they stand in." };
}

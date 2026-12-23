// Site commands on the bus (headless-safe): import survey data, pin the site, grade a building platform, report.
// State: bus.extra.site. Plan units in commands: model millimetres for anything the user draws (pad), survey
// metres for levels (FFL, pad level). The site local frame is the model frame: x, y in metres = model mm / 1000.
import { parseSurvey, thin } from "./survey.js";
import { dxfEntities, sitePlan, UNIT_M } from "./siteplan.js";
import { readDWG, loadDWG } from "./dwg.js";
import { buildTIN, heightGrid, contours, grade, autoInterval, gridTriangles } from "./terrain.js";
import { mapToLocal } from "../geo/geo.js";
import { offsetPolygon, polygonArea } from "../author/geom.js";
import { solidOf } from "../author/solids.js";

const fail = (m, code = "bad_arg") => { throw Object.assign(new Error(m), { code }); };
const b64 = (s) => { const bin = atob(s); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; };

/** Convex hull (monotone chain), CCW. */
function hull(pts) {
  const P = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]); if (P.length < 3) return P;
  const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], up = []; for (const p of P) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
  for (const p of P.slice().reverse()) { while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
  return lo.slice(0, -1).concat(up.slice(0, -1));
}
/** Building footprint (model mm) on the lowest level: walls, floors and ground-touching solids. */
export function footprint(model) {
  const pts = []; const low = [...model.data.levels].sort((a, b) => a.elevation - b.elevation)[0]?.id;
  for (const e of model.elements) {
    if (e.kind === "wall" && e.level === low) pts.push(e.a, e.b);
    else if (e.kind === "floor" && e.level === low) pts.push(...e.boundary);
    else if (e.kind === "mass") { const s = solidOf(e); if (s.zmin <= 1500) for (const v of s.verts) if (v[2] <= s.zmin + 2000) pts.push([v[0], v[1]]); }
  }
  return pts.length >= 3 ? hull(pts) : null;
}

export function siteSurfaces(site) {
  if (!site?.points?.length) return null;
  const key = `${site.points.length}|${site.points[0]}|${site.points[site.points.length - 1]}|${JSON.stringify(site.grading || {})}`;
  if (site.__cache?.key === key) return site.__cache.v;
  const tin = buildTIN(site.points); const grid = heightGrid(tin); const relief = tin.box.z1 - tin.box.z0; const interval = site.interval || autoInterval(relief);
  const v = { tin, grid, interval, existing: contours(grid, interval) };
  if (site.grading) { const g = grade(grid, site.grading); v.proposed = g.grid; v.earthworks = g; v.proposedContours = contours(g.grid, interval); }
  Object.defineProperty(site, "__cache", { value: { key, v }, enumerable: false, configurable: true, writable: true });
  return v;
}

// Linked DWG files (dwg_link and friends) are a lazy chunk, loaded in the background right after start.
let links = null; export const loadLinks = () => import("./dwg-links.js").then((m) => (links = m)); loadLinks().catch(() => {});

export function installSite(bus) {
  for (const n of ["dwg_link", "dwg_link_set", "dwg_unlink", "dwg_links"]) bus.register(n, (a) => (links || fail("linked drawings are loading: run the command again in a moment", "unavailable"))[n](bus, a), { kind: n === "dwg_links" ? "read" : "write" });
  // What a command waits for before it runs (the app and the MCP server await these): the DWG reader, about 10 MB, loads on first use.
  const wait = (bus.prepare ||= {}), reader = () => loadDWG().catch(() => {}); // a reader that cannot load is reported by the command itself
  wait.dwg_link = async (a) => {
    const K = await loadLinks(); if (a?.file || typeof a?.base64 !== "string") return;
    if (!bus.readDWG) return void (await reader()); // no page (the MCP server, tests): the command reads it itself
    // In the app the drawing is read off the page's thread, so that the page keeps answering; the command then gets what was read, as it does for a file the person chose.
    try { const bin = atob(a.base64), u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
      const old = a.id ? (bus.extra.dwgLinks?.list || []).find((l) => l.id === a.id) : null, opt = { scale: a.scale ?? (old?.scale_given ? old.scale : undefined), layers: { ...old?.layers, ...(a.layers && typeof a.layers === "object" ? a.layers : {}) } }, name = String(a.name || old?.name || "drawing.dwg");
      let r = await bus.readDWG(u8, opt, name); const all = K.shared(bus, r.file.hash, old?.id, opt.layers); if (all) r = await bus.readDWG(u8, { ...opt, layers: all }, name); // another link shows the same file with other layers: read for both
      K.keepScene(bus, r.file.hash, r.scene); a.file = r.file; delete a.base64;
    } catch { await reader(); /* the command reads it and says what is wrong */ }
  }; wait.dwg_link_set = wait.dwg_unlink = wait.dwg_links = () => loadLinks(); wait.site_plan_import = (a) => (!a?.plan && String(a?.format).toLowerCase() === "dwg" ? reader() : null);
  const S = () => (bus.extra.site ||= { origin: null, points: [], sources: [] });

  bus.register("survey_import", (a) => {
    const site = S(); let pts = a.points, info = a.info;
    if (!pts) {
      if (a.data == null && a.base64 == null) fail("give data (text) or base64 (binary LAS/PLY) and a format: csv, xyz, dxf, landxml, las, ply");
      const r = parseSurvey(a.format, a.base64 != null ? b64(a.base64) : a.data); if (!r.ok) fail(r.error);
      const anchor = bus.extra.geo?.anchor; const coords = a.coords || (r.points[0] && Math.abs(r.points[0][0]) > 20000 ? "map" : "local");
      let raw = thin(r.points, 20000);
      if (coords === "map" && anchor && Number.isFinite(anchor.easting)) raw = raw.map((p) => { const l = mapToLocal([p[0], p[1], 0], anchor); return [l[0], l[1], p[2]]; });
      else if (coords === "map") { site.origin ||= [Math.round(raw.reduce((s, p) => s + p[0], 0) / raw.length), Math.round(raw.reduce((s, p) => s + p[1], 0) / raw.length)]; raw = raw.map((p) => [p[0] - site.origin[0], p[1] - site.origin[1], p[2]]); }
      pts = raw.map((p) => [+p[0].toFixed(3), +p[1].toFixed(3), +p[2].toFixed(3)]); info = { ...r.info, coords, kept: pts.length };
      a.points = pts; a.info = info; if (site.origin) a.origin = site.origin; delete a.data; delete a.base64; // the log keeps the parsed levels (and origin), not the file
    }
    if (!Array.isArray(pts) || pts.length < 3) fail("need at least 3 points");
    delete site.__cache; // new levels: never read surfaces made from the old ones
    site.points = a.merge ? [...site.points, ...pts] : pts; site.sources = [...(a.merge ? site.sources : []), { name: String(a.name || info?.format || "survey").slice(0, 80), ...info }];
    if (a.origin) site.origin = a.origin;
    const v = siteSurfaces(site); const b = v.tin.box;
    return { points: site.points.length, triangles: v.tin.triangles.length / 3, extent_m: [+(b.x1 - b.x0).toFixed(1), +(b.y1 - b.y0).toFixed(1)], levels_m: [+b.z0.toFixed(3), +b.z1.toFixed(3)], contour_interval_m: v.interval, contours: v.existing.length, source: info };
  });


  // Site plan linework from CAD: boundary, setbacks, easements, roads, buildings, trees, utilities (DXF, or DWG through
  // the separately loaded DWG reader). Keeps the plan in the site state (local metres, true north, like the survey) and
  // returns layered commands that model the context (roads, existing buildings, trees) for a script.
  bus.register("site_plan_import", (a) => {
    const site = S(); let plan = a.plan;
    if (!plan) {
      const fmt = String(a.format || "dxf").toLowerCase(); if (!["dxf", "dwg"].includes(fmt)) fail("format: dxf or dwg");
      if (a.data == null && a.base64 == null) fail(fmt === "dwg" ? "give the DWG as base64" : "give the DXF as data (text) or base64");
      let ents, units;
      if (fmt === "dwg") { if (a.base64 == null) fail("a DWG is binary: pass base64"); const r = readDWG(b64(a.base64)); if (!r.ok) fail(r.error, r.code || "bad_arg"); ents = r.entities; units = r.units; }
      else { const text = a.data != null ? a.data : new TextDecoder().decode(b64(a.base64)); const r = dxfEntities(text); if (!r.ok) fail(r.error, r.code || "bad_arg"); ents = r.entities; units = r.units; }
      const scale = a.scale != null ? +a.scale : UNIT_M[units] ?? 1; if (!(scale > 0)) fail("scale: metres per drawing unit, > 0");
      const p = sitePlan(ents, { layers: a.layers || null, scale });
      if (!p.features.length) fail("no site plan linework found: boundary, roads, buildings, trees… on named layers");
      const anchor = bus.extra.geo?.anchor; const first = p.boundary?.pts[0] || p.features[0].pts[0];
      const coords = a.coords || (Math.abs(first[0]) > 20000 ? "map" : "local");
      let T = (q) => q;
      if (coords === "map" && anchor && Number.isFinite(anchor.easting)) T = (q) => { const l = mapToLocal([q[0], q[1], 0], anchor); return [+l[0].toFixed(3), +l[1].toFixed(3)]; };
      else if (coords === "map") { const all = (p.boundary?.pts || p.features.flatMap((f) => f.pts)); site.origin ||= [Math.round(all.reduce((s, q) => s + q[0], 0) / all.length), Math.round(all.reduce((s, q) => s + q[1], 0) / all.length)]; const o = site.origin; T = (q) => [+(q[0] - o[0]).toFixed(3), +(q[1] - o[1]).toFixed(3)]; }
      const keep = (f) => ({ ...f, pts: f.pts.map(T) });
      plan = { name: String(a.name || `site plan (${fmt})`).slice(0, 80), format: fmt, coords, units_m: scale, boundary: p.boundary ? { ...p.boundary, pts: p.boundary.pts.map(T) } : null,
        features: p.features.filter((f) => f.cls !== "other" || f.type !== "text").map(keep), counts: p.counts, layers: p.layers };
      a.plan = plan; delete a.data; delete a.base64; if (site.origin) a.origin = site.origin; // the log keeps the parsed plan, not the file
    }
    if (a.origin) site.origin ||= a.origin;
    site.plan = plan; site.planRev = (site.planRev || 0) + 1; // the site view redraws on a new revision, even for a same-name re-import
    const v = siteSurfaces(site); const ref = v ? (site.ffl ?? (Number.isFinite(v.tin.at(0, 0)) ? v.tin.at(0, 0) + 0.45 : (v.tin.box.z0 + v.tin.box.z1) / 2)) : null;
    const zAt = (q) => { if (!v) return 0; const z = v.tin.at(q[0], q[1]); return Number.isFinite(z) ? Math.round((z - ref) * 1000) : 0; };
    const mm = (pts) => pts.map((q) => [Math.round(q[0] * 1000), Math.round(q[1] * 1000)]);
    const cen = (pts) => pts.reduce((s, q) => [s[0] + q[0] / pts.length, s[1] + q[1] / pts.length], [0, 0]);
    const L = {}; const add = (layer, title, discipline, cmd) => (L[layer] ||= { layer, title, discipline, commands: [] }).commands.push(cmd);
    let nb = 0, nt = 0;
    for (const f of plan.features) {
      if ((f.cls === "road" || f.cls === "road_proposed") && f.closed) add(f.cls === "road" ? "C-ROAD-EXST" : "C-ROAD", f.cls === "road" ? "Existing roads (site plan)" : "Proposed roads (site plan)", "C",
        { name: "mass", args: { name: f.label ? f.label.slice(0, 60) : f.cls === "road" ? "Existing road" : "Proposed road", outline: mm(f.pts), base: zAt(cen(f.pts)) - 150, height: 150, ifc_class: "IfcSlab", discipline: "C", layer: f.cls === "road" ? "C-ROAD-EXST" : "C-ROAD", material: "Asphalt", color: "#55585c" } });
      else if (f.cls === "building" && f.closed) add("A-BUILDING-EXST", "Existing buildings (site plan, height assumed 6 m)", "A",
        { name: "mass", args: { name: `${f.label ? f.label.slice(0, 50) : `Existing building ${++nb}`} (context massing, approximate)`, outline: mm(f.pts), base: zAt(cen(f.pts)), height: 6000, ifc_class: "IfcBuildingElementProxy", discipline: "A", layer: "A-BUILDING-EXST", color: "#d9d4ca" } });
      else if (f.cls === "tree" && f.type === "circle") { const r = Math.max(1, Math.min(9, f.r)); const c = f.pts[0]; nt++;
        add("L-PLNT-EXST", "Existing trees (site plan, canopy from the drawn radius)", "L", { name: "revolve", args: { name: `Existing tree ${nt}`, center: [Math.round(c[0] * 1000), Math.round(c[1] * 1000)], base: zAt(c),
          profile: [[0, 0], [150, 0], [150, Math.round(r * 600)], [Math.round(r * 1000), Math.round(r * 1100)], [Math.round(r * 700), Math.round(r * 2100)], [0, Math.round(r * 2400)]], segments: 8, ifc_class: "IfcGeographicElement", discipline: "L", layer: "L-PLNT-EXST", material: "Vegetation", color: "#5b7a3a" } }); }
    }
    const b = plan.boundary; const lim = a.max_trees ?? 400; if (L["L-PLNT-EXST"]?.commands.length > lim) { const t = L["L-PLNT-EXST"]; const step = t.commands.length / lim; t.title += `, ${lim} of ${t.commands.length} shown`; t.commands = Array.from({ length: lim }, (_, i) => t.commands[Math.floor(i * step)]); }
    return { name: plan.name, coords: plan.coords, counts: plan.counts, boundary: b ? { area_m2: b.area_m2, area_ha: +(b.area_m2 / 10000).toFixed(2), perimeter_m: b.perimeter_m, vertices: b.pts.length, plot_mm: mm(b.pts) } : null,
      labels: [...new Set(plan.features.filter((f) => f.label).map((f) => `${f.cls}: ${f.label}`))].slice(0, 30), layers: Object.values(L).map((l) => ({ ...l, count: l.commands.length })),
      run: "script each layer's commands to model the context; drawing_setup {plot: boundary.plot_mm} for the authority sheets" };
  });

  bus.register("site_pin", (a) => {
    const lat = +a.lat, lon = +a.lon; if (!(Math.abs(lat) <= 90 && Math.abs(lon) <= 180)) fail("lat/lon in degrees (WGS84), e.g. from a Google Maps pin");
    S().pin = { lat, lon, label: a.label ? String(a.label).slice(0, 80) : undefined };
    const zone = Math.floor((lon + 180) / 6) + 1; return { pin: S().pin, suggested_crs: `EPSG:${lat >= 0 ? 32600 + zone : 32700 + zone}` };
  });

  bus.register("site_grade", (a) => {
    const site = S(); if (!site.points.length) fail("import survey data first (survey_import)");
    const base = siteSurfaces({ ...site, grading: null, __cache: undefined }) || fail("no terrain");
    let pad = a.pad ? a.pad.map((p) => [p[0] / 1000, p[1] / 1000]) : null;
    if (!pad) { const fp = footprint(bus.model); if (!fp) fail("no building footprint yet: draw or load a building, or pass pad:[[x,y],...] in mm");
      let f = fp; if (polygonArea(f) < 0) f = f.slice().reverse(); pad = offsetPolygon(f, a.margin ?? 2000).map((p) => [p[0] / 1000, p[1] / 1000]); }
    const cx = pad.reduce((s, p) => s + p[0], 0) / pad.length, cy = pad.reduce((s, p) => s + p[1], 0) / pad.length;
    let ground = base.tin.at(cx, cy); if (!Number.isFinite(ground)) fail("the building sits outside the surveyed area: move it, or survey more");
    const ffl = a.ffl != null ? +a.ffl : +(ground + (a.plinth ?? 450) / 1000).toFixed(3);
    const cut_slope = +(a.cut_slope ?? 1), fill_slope = +(a.fill_slope ?? 2); if (!(cut_slope > 0 && fill_slope > 0)) fail("batter slopes are H:V and must be > 0");
    site.ffl = ffl; site.grading = { pad: pad.map((p) => [+p[0].toFixed(3), +p[1].toFixed(3)]), pad_z: +(ffl - (a.plinth ?? 450) / 1000).toFixed(3), cut_slope, fill_slope };
    const v = siteSurfaces(site); const g = v.earthworks;
    return { ffl_m: ffl, pad_level_m: site.grading.pad_z, ground_at_building_m: +ground.toFixed(3), cut_m3: +g.cut_m3.toFixed(1), fill_m3: +g.fill_m3.toFixed(1), net_m3: +g.net_m3.toFixed(1), cut_area_m2: +g.cut_area_m2.toFixed(1), fill_area_m2: +g.fill_area_m2.toFixed(1), balance: g.net_m3 > 0 ? "surplus (export)" : "deficit (import)" };
  });

  bus.register("site_report", () => {
    const site = S(); const v = siteSurfaces(site); if (!v) fail("no survey yet");
    const b = v.tin.box; const g = v.earthworks;
    return { origin: site.origin, pin: site.pin || null, sources: site.sources, points: site.points.length, extent_m: [+(b.x1 - b.x0).toFixed(1), +(b.y1 - b.y0).toFixed(1)], levels_m: [+b.z0.toFixed(3), +b.z1.toFixed(3)],
      contour_interval_m: v.interval, ffl_m: site.ffl ?? null, earthworks: g ? { cut_m3: +g.cut_m3.toFixed(1), fill_m3: +g.fill_m3.toFixed(1), net_m3: +g.net_m3.toFixed(1) } : null };
  }, { kind: "read" });

  bus.register("site_clear", () => { bus.extra.site = { origin: null, points: [], sources: [] }; return { cleared: true }; });
  return bus;
}

/** Terrain for IFC/3D: triangles in model metres with z relative to FFL (so the building sits at z = 0). */
export function siteMeshes(site, step = 2) {
  const v = siteSurfaces(site); if (!v) return null; const ffl = site.ffl ?? (v.tin.box.z0 + v.tin.box.z1) / 2;
  const rel = (T) => { const o = T.slice(); for (let i = 2; i < o.length; i += 3) o[i] -= ffl; return o; };
  return { existing: rel(gridTriangles(v.grid, step)), proposed: v.proposed ? rel(gridTriangles(v.proposed, step)) : null, ffl };
}

export function siteForIfc(bus) { const s = bus.extra.site; if (!s?.points?.length) return null; const m = siteMeshes(s, 3); return { ...m, pin: s.pin, ffl: s.ffl ?? m.ffl }; }

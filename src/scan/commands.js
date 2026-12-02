// Scan to BIM commands. Point data stays in memory (bus.scanData: big, not saved with the project); the project keeps
// each scan's metadata, placement and detections in bus.extra.scan, so the work is reviewable and replayable.
// Files reach a command through a staging map (bus.scanStage) filled by the UI, the MCP server (a path on this PC) or
// the Revit bridge (points sampled from a linked RCP/RCS), so the command log never carries megabytes of points.
import { readCloud, readE57, readLAS, readPLY, readText, readPoints, sniff, NATIVE_ELSEWHERE, FORMATS, warmLaz, readLAZSync } from "./readers.js";
import { detect, loaBand } from "./detect.js";
import { imState } from "../im/im.js";

const fail = (m, code = "bad_arg") => { throw Object.assign(new Error(m), { code }); };
const opt = (v, n = 200) => v == null ? undefined : String(v).replace(/[\u0000-\u001f]/g, " ").trim().slice(0, n);

export function scanState(bus) { const s = (bus.extra.scan ||= { seq: 0, clouds: {}, detections: {} }); return s; }
function readSync(name, data, o) {
  const f = (o.format || sniff(name, data)).toLowerCase();
  if (NATIVE_ELSEWHERE[f]) fail(`.${f}: ${NATIVE_ELSEWHERE[f]}`, "unsupported_format");
  switch (f) { case "e57": return readE57(data, o); case "las": return readLAS(data, o); case "laz": return readLAZSync(data, o); case "ply": return readPLY(data, o);
    case "pts": case "ptx": case "xyz": case "txt": case "csv": case "asc": return readText(data, { ...o, format: f }); case "points": return readPoints(data, o.colors);
    default: fail(`unknown point cloud format "${f}": use ${FORMATS.filter((x) => x !== "points").join(", ")}`, "unsupported_format"); }
}

export function installScan(bus) {
  bus.scanData ||= new Map(); bus.scanStage ||= new Map();
  // Headless: file access and the LAZ decoder load asynchronously; runners await bus.scanReady before executing commands.
  if (typeof window === "undefined") { const fsName = "node:fs";
    bus.scanReady = Promise.all([warmLaz().catch(() => { /* reported when a LAZ file is read */ }),
      import(/* @vite-ignore */ fsName).then((fs) => { bus.readFile ||= (p) => new Uint8Array(fs.readFileSync(p)); }).catch(() => {})]).then(() => true); }
  else bus.scanReady = Promise.resolve(true);
  const S = () => scanState(bus);
  const cloudOf = (id) => { const s = S(); const c = s.clouds[id || Object.keys(s.clouds).pop()]; if (!c) fail(id ? `no scan ${id}` : "import a point cloud first (scan_import)", "no_such_element");
    const d = bus.scanData.get(c.id); if (!d) fail(`the points of ${c.id} are not in memory (scans are not saved with the project): import ${c.name} again`, "unavailable"); return { c, d }; };

  bus.register("scan_import", (a) => {
    const s = S(); let bytes = null, name = opt(a.name, 200) || "scan";
    let stagedColors = null;
    if (a.stage != null) { bytes = bus.scanStage.get(String(a.stage)); if (!bytes) fail(`nothing staged as ${a.stage}`, "no_such_element"); if (bytes && !(bytes instanceof Uint8Array) && typeof bytes === "object" && "data" in bytes) { stagedColors = bytes.colors; bytes = bytes.data; } }
    else if (a.path != null) { if (typeof window !== "undefined") fail("path works only in headless mode; in the app open the file instead");
      const p = String(a.path); const ext = p.toLowerCase().split(".").pop(); if (![...FORMATS, ...Object.keys(NATIVE_ELSEWHERE)].includes(ext)) fail(`not a point cloud file: .${ext}`);
      if (!bus.readFile) fail("this runtime cannot read files"); bytes = bus.readFile(p); name = opt(a.name, 200) || p.split(/[\\/]/).pop(); }
    else if (a.data != null) bytes = String(a.data).length > 5e6 ? fail("data over 5 MB: stage the file (UI) or pass path (headless)") : a.format === "points" ? a.data : String(a.data);
    else fail("give stage (UI/bridge), path (headless) or data (small text clouds)");
    const units = a.units || (a.format === "points" || a.stage?.startsWith?.("revit:") ? "mm" : "m"); if (!["m", "mm", "cm", "ft", "in"].includes(units)) fail("units must be m, mm, cm, ft or in");
    const r = readSync(name, bytes, { format: a.format, units, max: Math.min(5e6, Math.max(1e4, Number(a.max_points) || 2e6)), colors: stagedColors || a.colors });
    if (!r.ok) fail(r.error, "unsupported_format");
    // placement: survey coordinates are often kilometres from the project origin
    let shift = [0, 0, 0];
    if (Array.isArray(a.place)) shift = a.place.map((v, i) => { const x = Number(v); if (!Number.isFinite(x)) fail(`place[${i}] must be a number (mm)`); return x; }).concat([0, 0, 0]).slice(0, 3);
    else if ((a.place ?? "auto") === "auto" && (Math.abs(r.bbox.min[0]) > 1e6 || Math.abs(r.bbox.min[1]) > 1e6)) shift = [-r.bbox.min[0], -r.bbox.min[1], 0];
    else if (a.place != null && a.place !== "auto" && a.place !== "as_is") fail('place must be "auto", "as_is" or [dx, dy, dz] in mm');
    const id = `SCAN${++s.seq}`; bus.scanData.set(id, { points: r.points, colors: r.colors, intensity: r.intensity });
    s.clouds[id] = { id, name, format: r.info.format, count: r.count, read: r.read, bbox: r.bbox, origin: r.origin, shift, units, info: r.info, source: a.stage?.startsWith?.("revit:") ? "revit" : a.path ? "file" : "upload" };
    return { id, name, format: r.info.format, points: r.count, read: r.read, bbox_mm: r.bbox, placed_by: shift, colors: !!r.colors, note: r.count < r.read ? `thinned to ${r.count} of ${r.read} points` : undefined };
  });

  // staged bytes are dropped once the import is applied (agents' imports run first as a dry run, then again when applied)
  bus.on?.((ev) => { if (ev.type === "applied" && ev.entry?.name === "scan_import" && ev.entry.args?.stage != null) bus.scanStage.delete(String(ev.entry.args.stage)); });
  bus.register("scan_list", () => ({ scans: Object.values(S().clouds).map((c) => ({ id: c.id, name: c.name, format: c.format, points: c.count, in_memory: bus.scanData.has(c.id), detected: !!S().detections[c.id] })) }), { kind: "read" });

  bus.register("scan_detect", (a) => {
    const { c, d } = cloudOf(a.scan); const o = {}; for (const k of ["voxel", "min_area", "angle_deg", "plane_tol", "min_wall_height", "default_thickness", "min_thickness", "max_thickness", "min_column_height", "min_pipe_length", "max_column", "min_column", "min_level_area"]) if (a[k] != null) { const v = Number(a[k]); if (!Number.isFinite(v) || v <= 0) fail(`${k} must be a positive number`); o[k] = v; }
    if (o.voxel && (o.voxel < 10 || o.voxel > 500)) fail("voxel must be 10-500 mm");
    const r = detect(d.points, o); if (!r.ok) fail(r.error);
    // to model coordinates: + cloud origin + placement shift
    const off = c.origin.map((v, i) => v + c.shift[i]); const T = (p) => p.map((v, i) => Math.round(v + off[i]));
    const els = r.elements.map((e, i) => { const x = { id: `${c.id}-E${i + 1}`, ...e };
      for (const k of ["start", "end", "center"]) if (x[k]) x[k] = x[k].length === 3 ? T(x[k]) : T([...x[k], 0]).slice(0, 2);
      if (x.boundary) x.boundary = x.boundary.map((p) => T([...p, 0]).slice(0, 2)); if (x.box) x.box = [x.box[0] + off[0], x.box[1] + off[1], x.box[2] + off[0], x.box[3] + off[1]].map(Math.round);
      for (const k of ["level_z", "base_z", "z"]) if (x[k] != null) x[k] = Math.round(x[k] + off[2]); x.loa = loaBand(x.rms); return x; });
    const det = { scan: c.id, voxel: r.voxel, thinned: r.thinned, planes: r.planes, levels: r.levels.map((l) => ({ ...l, z: Math.round(l.z + off[2]) })), counts: r.counts, elements: els };
    S().detections[c.id] = det; return { ...det, elements: els.length, sample: els.slice(0, 12) };
  });

  bus.register("scan_detections", (a) => { const s = S(); const id = a.scan || Object.keys(s.detections).pop(); const det = s.detections[id] || fail("run scan_detect first", "no_such_element"); const k = a.kind ? det.elements.filter((e) => e.kind === a.kind) : det.elements; return { ...det, elements: k.slice(0, Math.min(5000, Number(a.limit) || 500)) }; }, { kind: "read" });

  bus.register("scan_to_bim", (a) => {
    const s = S(); const id = a.scan || Object.keys(s.detections).pop(); const det = s.detections[id] || fail("run scan_detect first", "no_such_element"); const cloud = s.clouds[id];
    const kinds = new Set(a.kinds || ["floor", "wall", "column", "pipe"]); for (const k of kinds) if (!["floor", "wall", "column", "pipe", "ceiling"].includes(k)) fail(`kinds: floor, wall, column, pipe, ceiling (not ${k})`);
    const only = a.elements ? new Set(a.elements) : null; const maxRms = a.max_rms != null ? Number(a.max_rms) : Infinity;
    const run = (name, args) => { const h = bus.handlers.get(name); return h.run(args, { name, args }, bus); };
    const m = bus.model; const made = []; const skipped = [];
    // levels: reuse a level within 150 mm, otherwise add one
    const levelFor = (z) => { const L = m.data.levels.find((l) => Math.abs(l.elevation - z) <= (a.level_tolerance ?? 150)); if (L) return L.id;
      if (a.create_levels === false) { const below = [...m.data.levels].sort((x, y) => x.elevation - y.elevation).filter((l) => l.elevation <= z + 150).pop(); return (below || m.data.levels[0]).id; }
      const name = `Scan level ${(z / 1000).toFixed(2)}`; return run("level", { name, elevation: z }).id; };
    const typeFor = (t) => { const name = `Scan wall ${t}`; if (!m.data.types.wall?.[name]) run("type", { kind: "wall", name, thickness: t, material: "As scanned (verify)" }); return name; };
    const prov = (e) => ({ BIMja_Provenance: { Source: `Point cloud ${cloud?.name || id}`, Method: "BIMja scan_detect", Confidence: e.assumed?.length ? "I" : "S", FitRMS_mm: e.rms ?? "", LOA: e.loa || "", Assumed: (e.assumed || []).join("; ") } });
    const im = imState(bus);
    const els = det.elements.filter((e) => kinds.has(e.kind) && (!only || only.has(e.id)) && (e.rms == null || e.rms <= maxRms));
    for (const e of els) {
      try {
        let res;
        if (e.kind === "floor") { const lv = levelFor(e.level_z); const L = m.level(lv); res = run("mass", { outline: e.boundary, base: (e.level_z - L.elevation) - (e.thickness || 200), height: e.thickness || 200, level: lv, ifc_class: "IfcSlab", material: "Concrete (as scanned)", name: `Scan slab ${(L.elevation / 1000).toFixed(2)}` }); }
        else if (e.kind === "ceiling") { const lv = levelFor(e.level_z); const L = m.level(lv); const [x0, y0, x1, y1] = e.box; res = run("mass", { outline: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], base: e.z - L.elevation, height: 20, level: lv, ifc_class: "IfcCovering", name: "Scan ceiling" }); }
        else if (e.kind === "wall") { const lv = levelFor(e.level_z); const L = m.level(lv); res = run("wall", { start: e.start, end: e.end, level: lv, type: typeFor(e.thickness), height: Math.max(300, e.height - (L.elevation - e.base_z)) }); }
        else if (e.kind === "column") { const lv = levelFor(e.level_z); const L = m.level(lv); const base = e.base_z - L.elevation;
          if (e.shape === "round") res = run("revolve", { center: e.center, profile: [[0, 0], [e.diameter / 2, 0], [e.diameter / 2, e.height], [0, e.height]], base, level: lv, ifc_class: "IfcColumn", material: "Concrete (as scanned)", name: `Scan column D${e.diameter}` });
          else { const t = (e.rotation_deg * Math.PI) / 180, c = Math.cos(t), s2 = Math.sin(t); const o = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => [Math.round(e.center[0] + (u * e.width / 2) * c - (v * e.depth / 2) * s2), Math.round(e.center[1] + (u * e.width / 2) * s2 + (v * e.depth / 2) * c)]);
            res = run("mass", { outline: o, base, height: e.height, level: lv, ifc_class: "IfcColumn", material: "Concrete (as scanned)", name: `Scan column ${e.width}x${e.depth}` }); } }
        else if (e.kind === "pipe") { const lv = levelFor(e.level_z); const L = m.level(lv); const r = e.diameter / 2; const prof = Array.from({ length: 12 }, (_, k) => [Math.round(r * Math.cos((k * Math.PI) / 6)), Math.round(r * Math.sin((k * Math.PI) / 6))]);
          res = run("sweep", { profile: prof, path: [e.start, e.end].map((p) => [p[0], p[1], p[2] - L.elevation]), level: lv, ifc_class: "IfcPipeSegment", material: "Pipe (as scanned)", color: "#8fa6b8", name: `Scan pipe D${e.diameter}`, discipline: "M" }); }
        if (res?.id) { made.push({ scan_element: e.id, kind: e.kind, id: res.id }); (im.props[res.id] ||= {}); Object.assign(im.props[res.id], prov(e)); }
      } catch (err) { skipped.push({ scan_element: e.id, kind: e.kind, why: err.message }); if (a.strict) throw err; }
    }
    return { scan: id, made: made.length, elements: made, skipped, note: "Modelled from the point cloud: check thicknesses and anything marked assumed; provenance is on each element (BIMja_Provenance)" };
  });

  bus.register("scan_deviation", (a) => {
    const { c, d } = cloudOf(a.scan); const det = S().detections[c.id] || fail("run scan_detect first", "no_such_element");
    const rows = det.elements.map((e) => ({ id: e.id, kind: e.kind, rms_mm: e.rms, loa: e.loa, points: e.points, assumed: e.assumed }));
    const fits = rows.filter((r) => r.rms_mm != null); const worst = [...fits].sort((x, y) => y.rms_mm - x.rms_mm).slice(0, 10);
    return { scan: c.id, elements: rows.length, median_rms_mm: fits.length ? fits.map((r) => r.rms_mm).sort((x, y) => x - y)[Math.floor(fits.length / 2)] : null, worst, assumed: rows.filter((r) => r.assumed?.length).length, rows: a.all ? rows : undefined, note: "RMS is the fit of each element to its own points; LOA bands follow USIBD (2 x RMS as an indicative 95% range), not a survey certificate" };
  }, { kind: "read" });

  bus.register("revit_pointcloud", (a) => {
    const action = a.action; if (!["link", "sample"].includes(action)) fail("action must be link or sample");
    const st = (bus.extra.revit ||= { seq: 0, outbox: [], ids: {}, mirror: null, catalogue: null, inbox: [] });
    const op = { op: "pointcloud", action };
    if (action === "link") { const p = opt(a.path, 500) || fail("path to the .rcp or .rcs on the Revit PC is required"); if (!/\.(rcp|rcs|pcg)$/i.test(p)) fail("Revit reads .rcp, .rcs and .pcg point clouds"); op.path = p; op.bimja_id = a.bimja_id ? opt(a.bimja_id, 80) : `PC${st.seq + 1}`; }
    else { if (a.target) op.target = opt(a.target, 120); op.max_points = Math.min(2e6, Math.max(1000, Number(a.max_points) || 300000)); op.spacing = Math.max(1, Number(a.spacing) || 20); if (a.box) op.box = a.box; if (a.apply_transform === false) op.apply_transform = false; op.name = opt(a.name, 200) || "Revit point cloud"; }
    const o = { seq: ++st.seq, ...op }; st.outbox.push(o);
    return { queued: 1, seq: [o.seq, o.seq], connected: !!bus.revitLink?.connected, note: action === "sample" ? "the bridge sends the points back; they arrive as a scan_import proposal to apply" : undefined };
  });
  return bus;
}

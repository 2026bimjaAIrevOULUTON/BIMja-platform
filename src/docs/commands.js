// Drawing deliverables on the bus: set-up (standard + ISO 19650 fields), sheets, preview/render, publish
// (status, revision, register, zip of PDF + DXF + XLSX). Headless-safe. State: bus.extra.docs.
import { defaultDocs, composeSheet, sheetNumber, STANDARDS, STATUS, PAPER, zoned } from "./sheets.js";
import { CD_KINDS, CD_KIND_NAMES, constructionSheets, submissionSheets } from "./cd/index.js";
import { checkSheet, checkSet, REFERENCES, UP2026 } from "./cd/standards.js";
import { PACKS, SHEET_KINDS, packSheets, penetrations, spools } from "./services.js";
import { toManifold, needKernel } from "../author/kernel.js";
import { triangulate } from "../author/geom.js";
import { toSVG, toPDF, toDXF } from "./render.js";
import { toModel, toPaper, shows, fromMatrix } from "./sheetxf.js";
import { fitSimilarity, similarityMatrix, sheetSize, scaleFrom, alignByGrids } from "./pdfsheet.js";
import { xlsx, toBase64 } from "../cost/xlsx.js";
import { zip } from "../coord/zip.js";
import { schedule } from "../author/model.js";
import { solidOf } from "../author/solids.js";
import { modelTriangles } from "./mesh.js";

const fail = (m, code = "bad_arg") => { throw Object.assign(new Error(m), { code }); };
const KINDS = [...new Set(["register", "ga", "elec", "mech", "roof", "fire_plan", "block_sld", "hall_section", "site_plan", "site", "site_section", "plan", "elevations", "sections", "isometric", "schedule", "service", "coordinated", "piping_iso", "spool", "bwic", "plant", "containment", "sld", "whitespace", "equipment", "fire", ...CD_KIND_NAMES])];

export function installDocs(bus) {
  const D = () => (bus.extra.docs ||= defaultDocs());
  const withSite = (s) => (s.kind === "site" || s.kind === "site_section" ? Object.defineProperty({ ...s }, "__site", { value: bus.extra.site || {}, enumerable: false }) : s);
  const seqOf = (kind) => D().sheets.filter((s) => s.kind === kind).length + 1;

  bus.register("drawing_setup", (a) => {
    const d = D();
    if (a.standard != null) { if (!STANDARDS[a.standard]) fail(`standard must be one of ${Object.keys(STANDARDS).join(", ")}`); d.standard = a.standard; }
    for (const k of ["project_code", "originator", "volume", "role"]) if (a[k] != null) { const v = String(a[k]).toUpperCase(); if (!/^[A-Z0-9]{1,6}$/.test(v)) fail(`${k} must be 1–6 letters or digits (ISO 19650 field)`); d[k] = v; }
    for (const k of ["project_name", "client", "address", "author", "checker", "approver"]) if (a[k] != null) d[k] = String(a[k]).slice(0, 120);
    if (a.notes != null) { if (typeof a.notes !== "object" || Array.isArray(a.notes)) fail("notes: {GA|E|M|R: [\"note\", ...]}"); d.notes = {};
      for (const [k, v] of Object.entries(a.notes)) { if (!["GA", "E", "M", "R", "F"].includes(k) || !Array.isArray(v)) fail("notes: keys GA, E, M, R or F, each a list of strings"); d.notes[k] = v.slice(0, 12).map((t) => String(t).replace(/[\u0000-\u001f]/g, " ").slice(0, 200)); } }
    if (a.sld != null) { if (typeof a.sld !== "object" || Array.isArray(a.sld)) fail("sld: {title, sources:[...], mv, tx, msb, gen, ups, ob, busway, load, note}"); const o = {};
      for (const k of ["title", "mv", "tx", "msb", "gen", "ups", "ob", "busway", "load", "note"]) if (a.sld[k] != null) o[k] = String(a.sld[k]).replace(/[\u0000-\u001f]/g, " ").slice(0, 120);
      if (a.sld.sources != null) { if (!Array.isArray(a.sld.sources) || !a.sld.sources.length || a.sld.sources.length > 6) fail("sld.sources: 1 to 6 source names"); o.sources = a.sld.sources.map((x) => String(x).slice(0, 4)); } d.sld = o; }
    if (a.paper != null) { if (a.paper && !PAPER[a.paper]) fail(`paper must be one of ${Object.keys(PAPER).join(", ")} (or empty for automatic)`); d.paper = a.paper || null; }
    // ISO 7200 / submission fields
    for (const k of ["owner", "purpose", "datum", "road", "landmarks", "plot_no", "seismic_zone"]) if (a[k] != null) d[k] = String(a[k]).replace(/[\u0000-\u001f]/g, " ").slice(0, 120);
    for (const k of ["concrete_grade", "steel_grade"]) if (a[k] != null) { const v = +a[k]; if (!(v >= 10 && v <= 600)) fail(`${k}: a number like 25 (M25) or 500 (Fe500)`); d[k] = v; }
    if (a.front != null) { if (!["north", "south", "east", "west"].includes(a.front)) fail("front: the street side, north | south | east | west"); d.front = a.front; }
    if (a.ltp != null) { if (typeof a.ltp !== "object") fail("ltp: {name, reg_no, role?} of the Licensed Technical Person"); d.ltp = Object.fromEntries(["name", "reg_no", "role"].filter((k) => a.ltp[k] != null).map((k) => [k, String(a.ltp[k]).slice(0, 80)])); }
    if (a.submission != null) { if (a.submission && a.submission !== "up-2026") fail("submission: up-2026 (UP Model Building Regulations 2026) or empty to switch off"); d.submission = a.submission || null; }
    const mm4 = (o, name) => { if (typeof o !== "object" || Array.isArray(o)) fail(`${name}: {front, rear, side1, side2} in mm`); return Object.fromEntries(["front", "rear", "side1", "side2"].filter((k) => o[k] != null).map((k) => { const v = +o[k]; if (!(v >= 0 && v < 1e5)) fail(`${name}.${k}: mm`); return [k, v]; })); };
    if (a.setbacks != null) d.setbacks = a.setbacks ? mm4(a.setbacks, "setbacks") : null; if (a.setbacks_required != null) d.setbacks_required = a.setbacks_required ? mm4(a.setbacks_required, "setbacks_required") : null;
    if (a.permissible != null) { const o = a.permissible || {}; d.permissible = Object.fromEntries(["far", "coverage", "height"].filter((k) => o[k] != null).map((k) => { const v = +o[k]; if (!(v > 0)) fail(`permissible.${k} must be a positive number (FAR ratio, coverage %, height m)`); return [k, v]; })); }
    if (a.plot != null) { if (a.plot && (!Array.isArray(a.plot) || a.plot.length < 3 || a.plot.some((p) => !Array.isArray(p) || !p.slice(0, 2).every(Number.isFinite)))) fail("plot: three or more [x, y] points in mm (the plot boundary)"); d.plot = a.plot ? a.plot.map((p) => [+p[0], +p[1]]) : null; }
    return { standard: d.standard, label: STANDARDS[d.standard].label, project_code: d.project_code, originator: d.originator };
  });

  bus.register("sheets_auto", (a) => {
    const d = D(); if (!a.keep) d.sheets = [];
    const m = bus.model; const add = (s) => { const id = `D${d.next++}`; d.sheets.push({ id, seq: seqOf(s.kind), ...s }); };
    add({ kind: "register", title: "Drawing register" });
    const st = bus.extra.site; if (st?.points?.length || st?.plan) add({ kind: "site", title: "Site plan and grading" }); if (st?.points?.length) add({ kind: "site_section", title: "Site section S-S" });
    const cuts = m.data.drawing_plans;
    if (cuts?.length) cuts.forEach((c) => add({ kind: "plan", level: m.data.levels[0].id, cut_z: c.cut_z, title: c.title, view_title: c.title }));
    else for (const l of [...m.data.levels].sort((x, y) => x.elevation - y.elevation)) if (m.elements.some((e) => e.level === l.id && e.kind !== "roof")) add({ kind: "plan", level: l.id, title: `${l.name} plan` });
    add({ kind: "elevations", title: "Elevations" }); add({ kind: "sections", title: "Sections A-A and B-B" }); add({ kind: "isometric", title: "Isometric views" });
    if (m.elements.some((e) => ["door", "window", "room", "wall", "mass"].includes(e.kind))) add({ kind: "schedule", title: "Schedules" });
    const pack = a.pack ?? bus.extra.brief?.type; if (pack && PACKS[pack]) for (const x of packSheets(m, PACKS[pack])) add(x);
    return { sheets: d.sheets.length };
  });

  bus.register("drawing_pack", (a) => {
    const d = D(); const pack = a.pack || bus.extra.brief?.type || "building";
    if (pack === "construction" || pack === "submission") { // the full construction documentation set, or the authority submission set
      const want = pack === "construction" ? constructionSheets(bus.model, { maxIsos: a.max_isos ?? 60, maxSpoolPages: a.max_spool_pages ?? 25, areaH: (() => { const std = STANDARDS[d.standard] || STANDARDS["iso19650-uk"]; const H = (PAPER[d.paper || std.paper] || PAPER.A1)[1]; return H - std.margin[1] - std.margin[3] - 24; })() }) : submissionSheets(bus.model);
      if (pack === "submission" && !d.submission) d.submission = "up-2026";
      const kindsIn = new Set(want.map((w) => w.kind)); if (a.replace !== false) d.sheets = d.sheets.filter((x) => !kindsIn.has(x.kind) && !(pack === "construction" && ["service", "coordinated", "piping_iso", "bwic", "equipment"].includes(x.kind)));
      if (pack === "construction" && !d.sheets.some((x) => x.kind === "register")) d.sheets.unshift({ id: `D${d.next++}`, seq: 1, kind: "register", title: "Drawing register" });
      if (pack === "construction") { const extra = packSheets(bus.model, ["service", "coordinated", "bwic", "equipment"].filter((k) => k !== "coordinated" && k !== "bwic" || bus.model.elements.some((e) => e.ifc_class === "IfcPipeSegment" || e.ifc_class === "IfcDuctSegment")), null); if (extra.some((x) => ["bwic", "coordinated"].includes(x.kind))) needKernel(); want.push(...extra); }
      const added = []; for (const s of want) { const id = `D${d.next++}`; d.sheets.push({ id, seq: d.sheets.filter((x) => x.kind === s.kind && (x.role || "") === (s.role || "")).length + 1, ...s }); added.push({ id, kind: s.kind, title: s.title }); }
      return { pack, added, sheets: d.sheets.length, note: pack === "submission" ? `Submission mode on (${UP2026.label}); set ltp, owner, plot, setbacks and permissible values with drawing_setup` : undefined };
    }
    const kinds = PACKS[pack] || (SHEET_KINDS[pack] ? [pack] : fail(`pack must be a project type (${Object.keys(PACKS).join(", ")}) or a building block (${Object.keys(SHEET_KINDS).join(", ")})`));
    if (kinds.some((k) => ["bwic", "coordinated"].includes(k))) needKernel();
    if (a.replace !== false) d.sheets = d.sheets.filter((x) => !packKinds.includes(x.kind));
    const want = packSheets(bus.model, kinds, zoned); const added = [];
    for (const s of want) { const id = `D${d.next++}`; d.sheets.push({ id, seq: d.sheets.filter((x) => x.kind === s.kind).length + 1, ...s }); added.push({ id, kind: s.kind, title: s.title }); }
    const skipped = kinds.filter((k) => !want.some((w) => w.kind === (k === "equipment" ? "equipment" : k)) && k !== "as_built");
    return { pack, added, skipped: skipped.map((k) => `${SHEET_KINDS[k]}: nothing in the model to draw yet`) };
  });
  const packKinds = ["service", "coordinated", "piping_iso", "spool", "bwic", "plant", "containment", "sld", "whitespace", "equipment", "fire"];
  bus.register("bwic", () => { needKernel(); const list = penetrations(bus.model, { toManifold, triangulate }); return { count: list.length, openings: list }; }, { kind: "read" });
  bus.register("spools", (a) => { const max = a.max_mm != null ? +a.max_mm : 6000; if (!(max >= 1000 && max <= 12000)) fail("max_mm between 1000 and 12000 (transport length)"); const S = spools(bus.model, { max_mm: max, system: a.system || null }); return { count: S.length, spools: S.map((x) => ({ id: x.id, line: x.line, size: x.size, cuts: x.cuts, shop_welds: x.shop_welds, field_welds: x.field_welds })) }; }, { kind: "read" });
  bus.register("sheet", (a) => {
    const d = D(); const cur = a.id && d.sheets.find((s) => s.id === a.id);
    if (a.delete) { if (!cur) fail(`no sheet ${a.id}`, "no_such_element"); d.sheets = d.sheets.filter((s) => s !== cur); return { deleted: a.id }; }
    if (a.id && !cur) fail(`no sheet ${a.id}`, "no_such_element");
    const s = cur || { id: `D${d.next++}` };
    if (a.kind != null) { if (!KINDS.includes(a.kind)) fail(`kind must be one of ${KINDS.join(", ")}`); s.kind = a.kind; if ({ ga: 1, elec: 1, mech: 1, roof: 1, fire_plan: 1, block_sld: 1, hall_section: 1, site_plan: 1 }[a.kind]) s.role = { ga: "A", elec: "E", mech: "M", roof: "M", fire_plan: "F", block_sld: "E", hall_section: "A", site_plan: "A" }[a.kind]; }
    if (!s.kind) fail("a new sheet needs a kind");
    if (a.level != null) s.level = bus.model.level(a.level).id;
    if (a.cut_z != null) { s.cut_z = +a.cut_z; if (!Number.isFinite(s.cut_z)) fail("cut_z must be mm"); }
    if (a.scale != null) { s.scale = +a.scale; if (!(s.scale > 0)) fail("scale is the denominator, e.g. 100 for 1:100"); }
    if (a.paper != null) { if (a.paper && !PAPER[a.paper]) fail(`paper must be one of ${Object.keys(PAPER).join(", ")}`); s.paper = a.paper || undefined; }
    if (a.title != null) s.title = String(a.title).slice(0, 120);
    if (a.discipline != null) { if (!/^[MEPF]$/.test(a.discipline)) fail("discipline: M, E, P or F"); s.discipline = s.role = a.discipline; }
    if (a.block != null) { if (!Number.isInteger(a.block) || a.block < 1 || a.block > 50) fail("block: power block number 1–50"); s.block = a.block; }
    if (a.cut != null) { const q = a.cut; if (typeof q !== "object" || !["x", "y"].includes(q.axis) || !Number.isFinite(+q.at)) fail("cut: {axis: x|y, at: mm, look?: 1|-1, depth?: mm, from?: mm, to?: mm, name?: letter}");
      s.cut = { axis: q.axis, at: +q.at, look: q.look === -1 ? -1 : 1, depth: Math.min(20000, Math.max(0, +q.depth || 3000)), ...(Number.isFinite(+q.from) && q.from != null ? { from: +q.from } : {}), ...(Number.isFinite(+q.to) && q.to != null ? { to: +q.to } : {}), name: String(q.name || "A").replace(/[^A-Z0-9]/gi, "").slice(0, 2).toUpperCase() || "A" }; }
    if (a.zone != null) { if (a.zone && !(bus.model.data.zones || []).some((z) => z.code === a.zone)) fail(`no zone ${a.zone}`, "no_such_element"); s.zone = a.zone || undefined; }
    if (CD_KINDS[s.kind] && a.kind != null && !a.discipline) s.role = s.kind === "sld" ? (s.medium && s.medium !== "power" ? (s.medium === "fire" ? "F" : "M") : "E") : CD_KINDS[s.kind].role;
    if (a.room != null) s.room = String(a.room).slice(0, 20); if (a.line != null) s.line = String(a.line).slice(0, 40);
    if (a.medium != null) s.medium = String(a.medium); if (a.system != null) s.system = String(a.system).slice(0, 40); if (a.page != null) s.page = Math.max(1, Math.round(+a.page) || 1);
    if (!s.title && s.kind === "block_sld") { const z = (bus.model.data.zones || []).find((x) => x.code === s.zone); s.title = `${z ? z.name + " " : ""}power block B${s.block || 1} single line diagram`; }
    if (!s.title && s.kind === "hall_section") { const z = (bus.model.data.zones || []).find((x) => x.code === s.zone); const n = s.cut?.name || "A"; s.title = `${z ? z.name + " " : ""}section ${n}-${n}`; }
    if (!s.title && s.kind === "site_plan") s.title = "Site plan";
    if (!s.title && { ga: 1, elec: 1, mech: 1, roof: 1, fire_plan: 1 }[s.kind]) { const z = (bus.model.data.zones || []).find((x) => x.code === s.zone); s.title = `${z ? z.name + " " : ""}${{ ga: "general arrangement plan", elec: "electrical layout", mech: "mechanical layout", roof: "roof plant and piping plan", fire_plan: "fire compartmentation, escape and sprinkler plan" }[s.kind]}`; s.title = s.title[0].toUpperCase() + s.title.slice(1); }
    if (!s.title && CD_KINDS[s.kind]) { const lv = s.level ? bus.model.level(s.level).name + " " : ""; s.title = `${lv}${CD_KINDS[s.kind].title}${s.line ? ` ${s.line}` : ""}${s.page > 1 ? ` (sheet ${s.page})` : ""}`; }
    s.title ||= { site: "Site plan and grading", site_section: "Site section S-S", register: "Drawing register", plan: "Plan", elevations: "Elevations", sections: "Sections", isometric: "Isometric views", schedule: "Schedules", ...SHEET_KINDS }[s.kind];
    if (!cur) { s.seq = seqOf(s.kind); d.sheets.push(s); }
    return { id: s.id, number: sheetNumber(d, bus.model, s) };
  });

  const sheetById = (id) => D().sheets.find((s) => s.id === id) || fail(`no sheet ${id}: run sheets_auto or sheet first`, "no_such_element");
  bus.register("drawing", (a) => {
    const s = sheetById(a.sheet); const comp = composeSheet(bus.model, D(), withSite(s), { date: a.date || "" }); const f = a.format || "svg";
    const base = { sheet: s.id, number: comp.number, scale: comp.scale, nts: !!comp.nts, paper: comp.paper, ...(comp.qa ? { qa: { overlaps: comp.qa.overlaps.length, ...(comp.qa.overlaps.length ? { overlap_pairs: comp.qa.overlaps.slice(0, 5) } : {}), missing: comp.qa.missing, small: comp.qa.small, tags: comp.qa.tags } } : {}) };
    if (f === "svg") return { ...base, svg: toSVG(comp) };
    if (f === "dxf") return { ...base, dxf: toDXF(comp) };
    if (f === "pdf") return { ...base, base64: toBase64(toPDF([comp], { title: s.title })) };
    fail("format must be svg, pdf or dxf");
  }, { kind: "read" });

  bus.register("standards_check", (a) => {
    const d = D(); const list = a.sheet ? [sheetById(a.sheet)] : d.sheets; if (!list.length) fail("no sheets: run sheets_auto or drawing_pack first", "no_such_element");
    const results = list.map((s) => { try { return checkSheet(composeSheet(bus.model, d, withSite(s), { date: a.date || "" }), d, bus.model, s); } catch (err) { return { sheet: s.id, kind: s.kind, errors: [{ check: "render", message: String(err.message || err) }], warnings: [], ok: false }; } });
    const set = a.sheet ? { errors: [], warnings: [] } : checkSet(d, results, bus.model);
    const errors = results.reduce((n, r) => n + r.errors.length, 0) + set.errors.length, warnings = results.reduce((n, r) => n + r.warnings.length, 0) + set.warnings.length;
    return { standard: STANDARDS[d.standard].label, submission: d.submission ? UP2026.label : null, sheets: results.length, errors, warnings, ok: errors === 0, set, results: a.verbose ? results : results.filter((r) => r.errors.length || r.warnings.length), references: a.references ? REFERENCES : undefined };
  }, { kind: "read" });

  // ---------- sheet-to-model anchors (overlay, shared issue pins, drawing checks build on these)
  const compOf = (s) => (s.external ? { number: { container: s.number }, paper: "external", w: s.size_mm?.[0] || null, h: s.size_mm?.[1] || null, scale: null, viewports: s.viewports, items: s.viewports.filter((v) => v.anchored).flatMap((v) => { const [x0, y0, x1, y1] = v.paper_box; return [{ t: "poly", pts: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]] }]; }) } : composeSheet(bus.model, D(), withSite(s), {}));
  const ext = () => (D().external ||= {});
  const anySheet = (id) => D().sheets.find((s) => s.id === id) || ext()[id] || fail(`no sheet ${id}: run sheets_auto, sheet or revit_sheets first`, "no_such_element");
  bus.register("sheet_transform", (a) => {
    const s = anySheet(a.sheet); const c = compOf(s);
    // self-check: send each grid intersection or level line through the transform and back
    const vps = c.viewports.map((vp) => { if (!vp.anchored) return vp; const p0 = toModel(vp, [vp.paper_box[0], vp.paper_box[1]]); const back = toPaper(vp, p0).xy;
      return { ...vp, round_trip_mm: Math.round(Math.hypot(back[0] - vp.paper_box[0], back[1] - vp.paper_box[1]) * 1e6) / 1e6 }; });
    return { sheet: s.id, number: c.number.container, source: s.external ? s.source : "bimja", paper: c.paper, size_mm: [c.w, c.h], scale: c.scale, viewports: vps, anchored: vps.filter((v) => v.anchored).length,
      note: "sheet_to_model is a 4x4 column-major matrix: paper [x, y, 0, 1] in mm to model [x, y, z, 1] in mm" };
  }, { kind: "read" });
  // centre of any authored element: masses from their solid, walls/openings/floors/roofs from their mesh, rooms from
  // their boundary at the plan cut height (1.2 m above the level)
  const centreOf = (e) => {
    const s0 = e.kind === "mass" ? solidOf(e) : null; if (s0) return [(s0.xmin + s0.xmax) / 2, (s0.ymin + s0.ymax) / 2, (s0.zmin + s0.zmax) / 2];
    const t = modelTriangles(bus.model).find((x) => x.id === e.id);
    if (t?.tris?.length) { const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]; for (let i = 0; i < t.tris.length; i += 3) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], t.tris[i + k]); hi[k] = Math.max(hi[k], t.tris[i + k]); } return lo.map((v, k) => (v + hi[k]) / 2); }
    const b = e.boundary || e.points; if (b?.length) { const z = (bus.model.level(e.level)?.elevation || 0) + 1200; return [b.reduce((q, v) => q + v[0], 0) / b.length, b.reduce((q, v) => q + v[1], 0) / b.length, z]; }
    fail(`cannot place ${e.kind} ${e.id} in 3D: pass point [x, y, z] instead`);
  };
  bus.register("sheet_locate", (a) => {
    const p = a.point || (a.element ? centreOf(bus.model.elements.find((x) => x.id === a.element) || fail(`no element ${a.element}`, "no_such_element")) : fail("give point [x, y, z] (mm) or element"));
    if (!Array.isArray(p) || p.length !== 3 || p.some((v) => !Number.isFinite(+v))) fail("point must be [x, y, z] in mm");
    const hits = []; for (const s of [...D().sheets, ...Object.values(ext())]) { let c; try { c = compOf(s); } catch { continue; }
      for (const vp of c.viewports) if (shows(vp, p)) { const { xy, depth } = toPaper(vp, p); hits.push({ sheet: s.id, number: c.number.container, title: s.title, viewport: vp.id, view: vp.title, kind: vp.kind, at_mm: xy.map((v) => Math.round(v * 10) / 10), depth_mm: Math.round(depth) }); } }
    return { point: p.map((v) => Math.round(v)), sheets: hits };
  }, { kind: "read" });
  bus.register("sheet_segments", (a) => {
    // the sheet's linework inside each anchored viewport, lifted into model coordinates (what sheet_overlay draws in 3D)
    const s = anySheet(a.sheet); const c = compOf(s); const out = []; const lim = a.limit ?? 20000;
    const inBox = (q, b) => q[0] >= b[0] - 0.5 && q[0] <= b[2] + 0.5 && q[1] >= b[1] - 0.5 && q[1] <= b[3] + 0.5;
    for (const vp of c.viewports.filter((v) => v.anchored && (!a.viewport || v.id === a.viewport))) { const segs = [];
      for (const it of c.items) { const pairs = it.t === "line" ? [it.p] : it.t === "poly" ? it.pts.map((q, i) => [q, it.pts[(i + 1) % it.pts.length]]) : [];
        for (const [p, q] of pairs) if (inBox(p, vp.paper_box) && inBox(q, vp.paper_box) && segs.length < lim) segs.push([toModel(vp, p).map(Math.round), toModel(vp, q).map(Math.round)]); }
      out.push({ viewport: vp.id, view: vp.title, kind: vp.kind, segments: segs }); }
    return { sheet: s.id, number: c.number.container, viewports: out, count: out.reduce((n, v) => n + v.segments.length, 0) };
  }, { kind: "read" });

  // Revit sheets: the bridge exports each viewport's composed transform; they arrive as a proposal to apply
  bus.register("revit_sheets", (a) => {
    const st = (bus.extra.revit ||= { seq: 0, outbox: [], ids: {}, mirror: null, catalogue: null, inbox: [] });
    const op = { op: "sheets" }; if (a.sheets) { if (!Array.isArray(a.sheets) || !a.sheets.length) fail("sheets must be a list of sheet numbers"); op.sheets = a.sheets.map((x) => String(x).slice(0, 60)); }
    const o = { seq: ++st.seq, ...op }; st.outbox.push(o);
    return { queued: 1, seq: [o.seq, o.seq], connected: !!bus.revitLink?.connected, note: "the BIMja Bridge sends each sheet's viewport transforms back; they arrive as a sheets_import proposal to apply" };
  });
  bus.register("sheets_import", (a) => {
    const list = a.sheets; if (!Array.isArray(list) || !list.length) fail("no sheets in the import");
    const src = a.source || "revit"; const out = [];
    for (const sh of list) { const number = String(sh.number || "").slice(0, 60); if (!number) fail("every sheet needs a number");
      const vps = []; (sh.viewports || []).forEach((v, i) => { const box = v.box_mm || v.paper_box; const regions = v.regions || (v.sheet_to_model ? [{ sheet_to_model: v.sheet_to_model }] : []);
        if (!v.anchored || !regions.length) { vps.push({ id: `V${i + 1}`, title: v.view, kind: v.view_type, anchored: false, source: src, reason: v.reason || "not anchored" }); return; }
        regions.forEach((r, k) => { const m = r.sheet_to_model; if (!Array.isArray(m) || m.length !== 16 || m.some((x) => !Number.isFinite(+x))) fail(`${number}: sheet_to_model must be 16 numbers`);
          vps.push(fromMatrix({ id: regions.length > 1 ? `V${i + 1}.${k + 1}` : `V${i + 1}`, title: v.view, kind: v.view_type, m: m.map(Number), paperBox: box, plane: v.cut_plane_mm ?? null,
            depth: v.cut_plane_mm != null && v.depth_bottom_mm != null ? { bottom: v.depth_bottom_mm, top: v.cut_plane_mm } : null, level: v.level || null, source: src })); }); });
      ext()[number] = { id: number, external: true, source: src, model: a.model || null, number, title: sh.name || number, revision: sh.revision || "", size_mm: sh.size_mm || null, viewports: vps };
      out.push({ sheet: number, viewports: vps.length, anchored: vps.filter((v) => v.anchored).length }); }
    return { imported: out.length, sheets: out, note: "check alignment: run sheet_overlay on one sheet and confirm the grids sit on the model's grids" };
  });

  // drawings from other tools: the page's facts (read from the PDF by the app or an agent), then a picked alignment
  bus.register("sheet_import", (a) => {
    const name = String(a.name || "").slice(0, 200) || fail("give the file name"); const pages = a.pages; if (!Array.isArray(pages) || !pages.length) fail("give pages [{page, size_mm, texts?}] read from the PDF");
    const out = [];
    for (const p of pages) { const sz = p.size_mm; if (!Array.isArray(sz) || sz.length !== 2 || sz.some((v) => !(+v > 20))) fail(`page ${p.page}: size_mm must be [width, height] in mm`);
      const texts = (p.texts || []).slice(0, 4000); const number = String(p.number || a.number || `${name.replace(/\.pdf$/i, "")}${pages.length > 1 ? `-p${p.page}` : ""}`).slice(0, 60);
      ext()[number] = { id: number, external: true, source: "pdf", file: name, page: p.page || 1, number, title: String(p.title || name).slice(0, 200), revision: String(p.revision || ""), size_mm: sz,
        sheet_size: sheetSize(sz), scale: p.scale ?? scaleFrom(texts.map((t) => t.text || t)), texts: texts.slice(0, 400), viewports: [] };
      out.push({ sheet: number, page: p.page || 1, size_mm: sz, sheet_size: sheetSize(sz), scale: ext()[number].scale }); }
    return { file: name, sheets: out, next: "align each page with sheet_align: two or more points picked on the paper and in the model (grid intersections work well)" };
  });
  bus.register("sheet_align", (a) => {
    const s = ext()[a.sheet] || fail(`no imported sheet ${a.sheet}: sheet_import it first`, "no_such_element"); if (s.source === "revit") fail("Revit sheets are aligned by the bridge, not by hand");
    const lvl0 = a.level ? bus.model.data.levels.find((l) => l.id === a.level || l.name === a.level) : null; const z0 = a.z != null ? +a.z : (lvl0 ? lvl0.elevation : 0) + (a.cut ?? 1200);
    if ((a.mode || (a.picks ? "points" : "grids")) === "grids") {
      const grids = (bus.model.data.grids || []).map((g) => ({ name: g.name, start: g.start || g.a, end: g.end || g.b })); if (grids.length < 2) fail("the model has no grids to match: add them with grid, or align with picks", "no_such_element");
      const fit = alignByGrids(s.texts || [], grids, { stated: a.use_stated_scale === false ? null : s.scale });
      const vp = fromMatrix({ id: "V1", title: s.title, kind: "plan", m: similarityMatrix(fit, z0), paperBox: [0, 0, s.size_mm[0], s.size_mm[1]], plane: z0, depth: { bottom: lvl0 ? lvl0.elevation : z0 - (a.cut ?? 1200), top: z0 }, level: lvl0?.id || null, source: "grids" });
      vp.residual_mm = Math.round(fit.rms_mm * 10) / 10; s.viewports = [vp];
      const warn = []; if (fit.matched.x.length + fit.matched.y.length < 3) warn.push("fewer than three grid lines matched: check the overlay"); if (s.scale && !fit.stated_scale_used && Math.abs(fit.s - s.scale) / s.scale > 0.02) warn.push(`fitted 1:${Math.round(fit.s)} differs from the stated 1:${s.scale}`);
      return { sheet: s.id, mode: "grids", scale: Math.round(fit.s * 1000) / 1000, rotation_deg: 0, plane_mm: z0, residual_mm: vp.residual_mm, matched: fit.matched, bubbles: fit.bubbles, rejected_text: fit.rejected, warnings: warn };
    }
    const picks = a.picks; if (!Array.isArray(picks) || picks.length < 2) fail("give at least two picks [{paper: [x, y] mm, model: [x, y] mm}], or mode: grids");
    for (const [i, p] of picks.entries()) if (![p.paper, p.model].every((q) => Array.isArray(q) && q.length >= 2 && q.slice(0, 2).every((v) => Number.isFinite(+v)))) fail(`picks[${i}]: paper and model must be [x, y]`);
    const lvl = a.level ? bus.model.data.levels.find((l) => l.id === a.level || l.name === a.level) || fail(`no level ${a.level}`, "no_such_element") : null;
    const z = a.z != null ? +a.z : (lvl ? lvl.elevation : 0) + (a.cut ?? 1200);
    const fit = fitSimilarity(picks.map((p) => p.paper.map(Number)), picks.map((p) => p.model.map(Number)));
    const scale = Math.round(fit.s * 1000) / 1000; const mirror = false;
    const vp = fromMatrix({ id: "V1", title: s.title, kind: "plan", m: similarityMatrix(fit, z), paperBox: [0, 0, s.size_mm[0], s.size_mm[1]], plane: z, depth: { bottom: lvl ? lvl.elevation : z - (a.cut ?? 1200), top: z }, level: lvl?.id || null, source: picks.length === 2 ? "manual2" : "manual" });
    vp.residual_mm = Math.round(fit.rms_mm * 10) / 10; vp.picks = picks; s.viewports = [vp];
    const warn = []; if (s.scale && Math.abs(scale - s.scale) / s.scale > 0.02) warn.push(`fitted scale 1:${scale} differs from the sheet's stated 1:${s.scale} by more than 2%: check the picks`);
    if (picks.length === 2) warn.push("two points fix the alignment exactly, so the residual cannot show a bad pick: add a third point to check it");
    if (fit.rms_mm > 50) warn.push(`residual ${Math.round(fit.rms_mm)} mm: at least one pick is off`);
    return { sheet: s.id, scale, rotation_deg: Math.round((fit.theta * 180) / Math.PI * 100) / 100, plane_mm: z, residual_mm: vp.residual_mm, residuals_mm: fit.residuals.map((r) => Math.round(r * 10) / 10), warnings: warn, mirrored: mirror };
  });

  bus.register("register", () => ({ standard: D().standard, sheets: D().sheets.map((s) => ({ id: s.id, kind: s.kind, title: s.title, ...sheetNumber(D(), bus.model, s) })), register: D().register }), { kind: "read" });

  bus.register("publish", (a) => {
    const d = D(); if (!d.sheets.length) fail("no sheets: run sheets_auto first");
    const status = a.status || "S2"; if (!STATUS[status]) fail(`status must be one of ${Object.keys(STATUS).join(", ")} (BS EN ISO 19650-2 UK NA)`);
    const date = a.date || "2026-01-01"; if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) fail("date must be YYYY-MM-DD"); a.date = date;
    const pick = a.sheets ? d.sheets.filter((s) => a.sheets.includes(s.id)) : d.sheets; if (!pick.length) fail("none of those sheets exist", "no_such_element");
    const prefix = STATUS[status].rev;
    for (const s of pick) { const n = d.register.filter((r) => r.sheet === s.id && r.rev.startsWith(prefix)).length + 1;
      d.register.push({ sheet: s.id, number: sheetNumber(d, bus.model, s).container, title: s.title, status, rev: `${prefix}${String(n).padStart(2, "0")}`, date, note: String(a.note || STATUS[status].text).slice(0, 80) }); }
    const formats = a.formats || ["pdf", "dxf", "xlsx"];
    const comps = pick.map((s) => ({ s, c: composeSheet(bus.model, d, withSite(s), { date }) })); const files = [];
    const revOf = (s) => [...d.register].reverse().find((r) => r.sheet === s.id).rev;
    if (formats.includes("pdf")) { files.push({ name: `${d.project_code}-${d.originator}-SET_${status}.pdf`, data: toPDF(comps.map((x) => x.c), { title: `${d.project_name || bus.model.data.name} drawing set` }) });
      for (const { s, c } of comps) files.push({ name: `pdf/${c.number.container}_${revOf(s)}_${status}.pdf`, data: toPDF([c], { title: s.title }) }); }
    if (formats.includes("dxf")) for (const { s, c } of comps) if (c.scale || c.nts) files.push({ name: `dxf/${c.number.container}_${revOf(s)}_${status}.dxf`, data: toDXF(c) });
    if (formats.includes("xlsx")) files.push({ name: `${d.project_code}-${d.originator}-ZZ-ZZ-SH-A-0002_${status}.xlsx`, data: workbook(bus.model, d) });
    files.push({ name: "README.txt", data: readme(d, bus.model, status, date) });
    const z = zip(files);
    return { status, date, files: files.map((f) => f.name), register: d.register.slice(-pick.length), filename: `${d.project_code}-${d.originator}_${status}_${date}.zip`, base64: toBase64(z) };
  });
  return bus;
}

function workbook(model, d) {
  const sheets = [{ name: "Register (MIDP)", rows: [["Container name (ISO 19650)", "Sheet", "Title", "Status", "Status meaning", "Revision", "Date", "Note"],
    ...d.register.map((r) => { const s = d.sheets.find((x) => x.id === r.sheet); return [r.number, s ? sheetNumber(d, model, s).shown : "", r.title, r.status, STATUS[r.status]?.text || "", r.rev, r.date, r.note]; })] }];
  for (const k of ["door", "window", "room", "wall", "floor"]) { const rows = schedule(model, k); if (rows.length) sheets.push({ name: `${k[0].toUpperCase()}${k.slice(1)} schedule`, rows: [Object.keys(rows[0]), ...rows.map((r) => Object.values(r))] }); }
  const masses = model.elements.filter((e) => e.kind === "mass");
  if (masses.length) sheets.push({ name: "Element schedule", rows: [["id", "name", "IFC class", "material", "volume m3", "surface m2", "height m"], ...masses.map((e) => { const s = solidOf(e); return [e.id, e.name, e.ifc_class, e.material || "", +(s.volume / 1e9).toFixed(3), +(s.area / 1e6).toFixed(2), +((s.zmax - s.zmin) / 1000).toFixed(3)]; })] });
  return xlsx(sheets);
}
function readme(d, model, status, date) {
  return [`${d.project_name || model.data.name}: drawing issue ${date}, status ${status} (${STATUS[status].text}).`, `Standard: ${STANDARDS[d.standard].label}.`,
    "Files: SET pdf = all sheets; pdf/ = one file per information container; dxf/ = CAD at true scale (1 unit = 1 mm; title block drawn at the plot scale; diagrams not to scale are in paper millimetres); xlsx = register (MIDP) and schedules.",
    "DWG: open a DXF in AutoCAD and use Save As > DWG, or batch-convert with the free ODA File Converter.",
    "Generated by BIMja from the model; drawings and schedules come from the same model, so they agree.", model.data.description ? `Credit: ${model.data.description}` : ""].filter(Boolean).join("\n") + "\n";
}

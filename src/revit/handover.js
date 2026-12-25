// Revit handover: once a person has approved the model, BIMja plans the work to do in Revit (which files, their
// coordinates, levels, grids, elements, views, schedules, sheets, links) and writes it to one handover file. The
// pyRevit extension in revit/pyrevit carries the file out inside Revit and writes a receipt, which comes back here.
// Agents plan; only a person approves the model, and a model changed after its approval is not handed over.
// State: bus.extra.handover = { approval, plan, receipt }.
import { createHash } from "../im/hash.js";
import { DISCIPLINES, disciplineOf } from "../coord/model-clash.js";
import { specSolid } from "../author/solids.js";
import { localToMap } from "../geo/geo.js";
import { mapModel } from "./mapping.js";
import { catalogueOf, viewOp, sheetOp } from "./commands.js";

export const HANDOVER_FORMAT = "bimja-revit-handover", RECEIPT_FORMAT = "bimja-revit-receipt";
const fail = (m, code = "bad_arg") => { throw Object.assign(new Error(m), { code }); };
const txt = (v, name, n = 120) => { const s = String(v ?? "").replace(/[\u0000-\u001f]/g, " ").trim(); if (!s) fail(`${name} is required`); return s.slice(0, n); };
const PAPER = { A0: [1189, 841], A1: [841, 594], A2: [594, 420], A3: [420, 297] };
const SCALES = [20, 50, 100, 200, 250, 500, 1000, 2000, 5000];
const ORDER = "ASMEPFCL";
const GROUPS = [["Walls", ["OST_Walls"]], ["Floors and roofs", ["OST_Floors", "OST_Roofs", "OST_Ceilings"]], ["Doors and windows", ["OST_Doors", "OST_Windows"]], ["Rooms", ["OST_Rooms"]], ["Other elements", null]];
const SCHEDULES = [["OST_Doors", "Door schedule", ["Mark", "Family and Type", "Level", "Width", "Height"], "Mark"], ["OST_Windows", "Window schedule", ["Mark", "Family and Type", "Level", "Width", "Height"], "Mark"],
  ["OST_Rooms", "Room schedule", ["Number", "Name", "Level", "Area"], "Number"]];
/** The task an element belongs to; a shape that is not a native Revit element goes under "Other elements" whatever its category. */
const partOf = (o) => GROUPS.find(([, cats]) => !cats || (cats.includes(o.category) && o.placement !== "direct_shape"))[0];
const CUSTOM = ["views", "schedules", "sheets", "project_info"];

const state = (bus) => (bus.extra.handover ||= { approval: null, plan: null, receipt: null });
/** Everything that decides what Revit gets: the model and where it stands. A change to any of it needs a new approval. */
export function fingerprint(bus) {
  const { levels, grids, elements, types, families, connections, models } = bus.model.data, g = bus.extra.geo;
  return createHash(JSON.stringify([levels, grids, Object.entries(elements).sort((a, b) => (a[0] < b[0] ? -1 : 1)), types, families, connections, models, g?.crs || null, g?.anchor || null]));
}
const fileName = (s) => String(s).replace(/[^\w.-]+/g, "-").replace(/^[-.]+|[-.]+$/g, "").slice(0, 80) || "Model";

function groupsOf(bus, split) {
  const m = bus.model, out = new Map(), hostOf = (e) => (e.host && m.data.elements[e.host]) || e;
  for (const e of m.elements) { // a door or window goes in the file of its wall
    const h = hostOf(e), code = split === "single" ? "ALL" : split === "model" ? e.model || h.model || "OTHER" : disciplineOf(h);
    if (!out.has(code)) out.set(code, []); out.get(code).push(e.id);
  }
  const rank = (c) => (split === "discipline" ? ORDER.indexOf(c) : c === "OTHER" ? 1 : 0);
  return [...out].sort((a, b) => rank(a[0]) - rank(b[0]) || (a[0] < b[0] ? -1 : 1))
    .map(([code, ids]) => ({ code, ids, title: split === "discipline" ? DISCIPLINES[code] : split === "single" ? "Complete model" : m.data.models?.[code]?.title || "Other elements" }));
}

/** Revit operations for one file's elements, and what cannot go across. A placed family also carries its shape, for a Revit file without that family. */
function elementOps(bus, ids) {
  const { ops, skipped } = mapModel(bus, catalogueOf(bus), { ids }), out = [];
  for (const o of ops) {
    if (o.op === "system") { skipped.push({ id: o.bimja_id, why: "a logical system link: connect the equipment in Revit" }); continue; }
    if (o.op !== "upsert" || o.placement === "level" || o.placement === "grid") continue;
    if (o.placement === "point") { const s = specSolid(bus.model.data.elements[o.bimja_id]); out.push({ ...o, mesh: { verts: s.verts, faces: s.faces } }); } else out.push(o);
  }
  return { ops: out, base: ops.filter((o) => o.placement === "level" || o.placement === "grid"), skipped: skipped.filter((s) => !String(s.id).startsWith("family:")) };
}
function extent(ops) {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  const add = (p, z) => { const q = [p[0], p[1], z + (p[2] || 0)]; for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], q[k]); hi[k] = Math.max(hi[k], q[k]); } };
  for (const o of ops) { const z = o.level_elevation || 0; for (const p of [o.start, o.end, ...(o.mesh ? o.mesh.verts : o.boundary || [])]) if (p) add(p, z); if (o.height && o.start) add(o.start, z + o.height); }
  return Number.isFinite(lo[0]) ? { min: lo.map(Math.round), max: hi.map(Math.round) } : null;
}
const scaleFor = (w, h, [pw, ph]) => SCALES.find((s) => w / s <= pw && h / s <= ph) || SCALES.at(-1);

/** Views, schedules and sheets for one file: plans per storey, elevations, sections, schedules, each on a sheet at a scale that fits. */
function drawings(bus, code, ops, set) {
  const box = extent(ops); if (!box) return [];
  const [W, H] = PAPER[set.paper], draw = [W * 0.78 - 30, H - 70], mid = [15 + draw[0] / 2 + 10, H / 2], M = 3000; // the right-hand strip is left for the title block
  const [x0, y0, z0] = box.min, [x1, y1, z1] = box.max, cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, w = x1 - x0 + 2 * M, d = y1 - y0 + 2 * M, h = z1 - z0 + 2 * M;
  const at = (a, b, c) => [Math.round(a), Math.round(b), Math.round(c)];
  const used = new Set(ops.map((o) => o.level)), levels = bus.model.data.levels.filter((l) => used.has(`level:${l.id}`));
  const planScale = set.scale || scaleFor(w, d, draw), upright = set.scale || scaleFor(Math.max(w, d), h, [draw[0], draw[1] / 2 - 15]);
  const crop = { min: at(x0 - M, y0 - M, z0 - M), max: at(x1 + M, y1 + M, z1 + M) }, tpl = (k) => (set.view_templates[k] ? { template: set.view_templates[k] } : {});
  const plans = levels.map((l) => ({ kind: code === "S" ? "structural_plan" : "floor_plan", name: `${l.name} plan`, level: l.id, scale: planScale, box: crop, ...tpl("plan") }));
  const elevations = [["North", [cx, y1 + 2 * M, z0], [0, -1, 0]], ["South", [cx, y0 - 2 * M, z0], [0, 1, 0]], ["East", [x1 + 2 * M, cy, z0], [-1, 0, 0]], ["West", [x0 - 2 * M, cy, z0], [1, 0, 0]]]
    .map(([n, p, dir]) => ({ kind: "elevation", name: `${n} elevation`, at: at(...p), direction: dir, scale: upright, box: crop, ...tpl("elevation") }));
  const sections = [["Section 1", { min: at(x0 - M, cy, z0 - M), max: at(x1 + M, y1 + M, z1 + M) }, [0, 1, 0]], ["Section 2", { min: at(cx, y0 - M, z0 - M), max: at(x1 + M, y1 + M, z1 + M) }, [1, 0, 0]]]
    .map(([name, b, direction]) => ({ kind: "section", name, box: b, direction, scale: upright, ...tpl("section") }));
  const three = { kind: "3d", name: "Model 3D", scale: planScale, ...tpl("3d") };
  const site = code === "C" || code === "L", full = !site && z1 - z0 > 1000;
  const schedules = SCHEDULES.filter(([c]) => ops.some((o) => o.category === c)).map(([category, name, fields, sort]) => ({ kind: "schedule", name, schedule: { category, fields, sort: [sort] } }));
  const out = [{ kind: "views", title: "Views", views: [...plans, ...(full ? [...elevations, ...sections] : []), three] }];
  if (schedules.length) out.push({ kind: "schedules", title: "Schedules", views: schedules });
  if (ops.some((o) => ["OST_Rooms", "OST_Doors", "OST_Windows"].includes(o.category))) out.push({ kind: "annotate", title: "Tag rooms, doors and windows in the plans", plans: plans.map((p) => `view:${p.name}`) });
  if (set.sheets) {
    const no = (series, i) => `${code}-${series}${String(i + 1).padStart(2, "0")}`, tb = set.titleblock ? { titleblock: set.titleblock } : {}, sheets = plans.map((p, i) => ({ number: no(1, i), name: p.name, views: [{ view: `view:${p.name}`, at: mid }], ...tb }));
    const two = [H / 2 + draw[1] / 4, H / 2 - draw[1] / 4], pair = (list, series) => { for (let i = 0; i < list.length; i += 2) sheets.push({ number: no(series, i / 2), name: list.slice(i, i + 2).map((v) => v.name).join(" and "), views: list.slice(i, i + 2).map((v, k) => ({ view: `view:${v.name}`, at: [mid[0], two[k]] })), ...tb }); };
    if (full) { pair(elevations, 2); pair(sections, 3); }
    if (schedules.length) sheets.push({ number: no(6, 0), name: "Schedules", schedules: schedules.map((s, i) => ({ view: `view:${s.name}`, at: [25 + i * draw[0] / schedules.length, H - 30] })), ...tb });
    out.push({ kind: "sheets", title: "Sheets", sheets });
  }
  return out.map((t) => ({ ...t, views: t.views?.map(clean), sheets: t.sheets?.map(clean) }));
}
const clean = (o) => JSON.parse(JSON.stringify(o));

function coordinates(bus, box) {
  const g = bus.extra.geo?.anchor; if (!g) return null;
  const pts = [[0, 0, 0], ...(box ? [box.min, [box.max[0], box.min[1], box.min[2]], box.max] : [[10000, 0, 0], [0, 10000, 0]])];
  const anchor = { ...g, scale: 1 }; // Revit has no scale factor
  return { crs: bus.extra.geo.crs?.code || bus.extra.geo.crs || null, easting: g.easting, northing: g.northing, elevation: g.height || 0, rotation_deg: g.rotation_deg || 0, tolerance_mm: 1,
    ...(g.scale && Math.abs(g.scale - 1) > 1e-9 ? { note: `the map scale factor ${g.scale} is not applied: Revit works at true size` } : {}),
    check: pts.map((p) => ({ model_mm: p, shared_m: localToMap(p.map((v) => v / 1000), anchor).map((v) => +v.toFixed(6)) })) };
}
const countOf = (t) => t.views?.length || t.sheets?.length || (t.params && Object.keys(t.params).length) || t.count || 0;
const planOf = (bus) => state(bus).plan || fail("there is no Revit plan yet: revit_handover_plan");
const taskView = (t) => ({ id: t.id, file: t.file, kind: t.kind, title: t.title, count: countOf(t), ...(t.skip ? { skip: true } : {}) });
/** Checks a task's views and sheets by the same rules as revit_view and revit_sheet, and that every sheet shows views of its own file. */
function checkTask(bus, plan, t) {
  if (t.views) { if (!Array.isArray(t.views) || !t.views.length) fail("views: a list of revit_view arguments"); for (const v of t.views) { const op = viewOp(bus, v); if ((t.kind === "schedules") !== (op.kind === "schedule")) fail("schedules go in a schedules task, other views in a views task"); } }
  if (t.sheets) {
    if (!Array.isArray(t.sheets) || !t.sheets.length) fail("sheets: a list of revit_sheet arguments");
    const known = new Set(plan.tasks.filter((x) => x.file === t.file && x.views && !x.skip).flatMap((x) => x.views.map((v) => v.bimja_id || `view:${v.name}`)));
    for (const s of t.sheets) { const op = sheetOp(s); for (const v of [...op.views, ...op.schedules]) if (!known.has(v.view)) fail(`sheet ${op.number}: ${v.view} is not in the views of ${t.file}`); }
  }
  if (t.kind === "project_info" && (!t.params || typeof t.params !== "object" || Array.isArray(t.params) || !Object.keys(t.params).length || Object.values(t.params).some((v) => v == null || typeof v === "object"))) fail("params: {\"Project Number\": \"...\"}");
}
function checkPlan(bus, plan) {
  for (const f of plan.files) { const seen = {}; for (const t of plan.tasks) if (t.file === f.code && !t.skip) for (const x of [...(t.views || []).map((v) => `view ${v.name}`), ...(t.sheets || []).map((s) => `sheet ${s.number}`)]) { if (seen[x]) fail(`${f.code}: ${x} is planned twice`); seen[x] = 1; } }
  for (const t of plan.tasks) if (!t.skip) checkTask(bus, plan, t);
}
const approved = (bus) => { const a = state(bus).approval; return a ? { ...a, current: a.fingerprint === fingerprint(bus) } : null; };

/** The handover commands, by name. src/revit/commands.js registers them and loads this file after the first load. */
export const HANDOVER = {
  revit_handover_approve(bus, a, cmd) {
    if (String(cmd.actor).startsWith("agent")) fail("only a person approves the model for Revit: press Approve model in the Revit handover panel");
    const s = state(bus); if (a.withdraw) { s.approval = null; return { approved: false }; }
    if (!bus.model.elements.length) fail("the model is empty: there is nothing to hand over");
    s.approval = { by: txt(a.by, "by", 80), at: new Date(bus.now()).toISOString(), ...(a.note ? { note: txt(a.note, "note", 300) } : {}), elements: bus.model.elements.length, fingerprint: fingerprint(bus) };
    return { approved: true, by: s.approval.by, elements: s.approval.elements, next: s.plan ? "revit_handover_file" : "revit_handover_plan" };
  },

  revit_handover_plan(bus, a) {
    const split = a.split || "discipline"; if (!["discipline", "model", "single"].includes(split)) fail("split: discipline, model or single");
    if (split === "model" && !Object.keys(bus.model.data.models || {}).length) fail("this project has no named models; use split: discipline or single");
    const paper = a.paper || "A1"; if (!PAPER[paper]) fail(`paper: ${Object.keys(PAPER).join(", ")}`);
    if (a.scale != null && !(Number.isInteger(+a.scale) && +a.scale >= 1 && +a.scale <= 10000)) fail("scale: a whole number, 100 for 1:100");
    const set = { split, paper, scale: a.scale ? +a.scale : null, titleblock: a.titleblock ? txt(a.titleblock, "titleblock") : null, sheets: a.sheets !== false, links: a.links !== false, view_templates: {} };
    for (const [k, v] of Object.entries(a.view_templates || {})) { if (!["plan", "elevation", "section", "3d"].includes(k)) fail("view_templates: {plan, elevation, section, 3d}"); set.view_templates[k] = txt(v, `view_templates.${k}`); }
    const project = txt(a.project || String(bus.model.data.name || "").replace(/^BIMja project$/, "") || "Project", "project", 40), groups = groupsOf(bus, split); if (!groups.length) fail("the model is empty: there is nothing to plan");
    const files = [], tasks = [], left_out = [], geo = !!bus.extra.geo?.anchor;
    const put = (file, list) => list.forEach((t) => tasks.push({ id: `${file}-${String(tasks.filter((x) => x.file === file).length + 1).padStart(2, "0")}`, file, ...t }));
    const start = (ops) => [...(geo ? [{ kind: "coordinates", title: "Shared coordinates, checked at control points", count: 1 }] : []), ...[["levels", "Levels", "level"], ["grids", "Grids", "grid"]].map(([kind, title, p]) => ({ kind, title, count: ops.filter((o) => o.placement === p).length })).filter((t) => t.count)];
    for (const g of groups) {
      const { ops, base, skipped } = elementOps(bus, g.ids); left_out.push(...skipped.map((s) => ({ file: g.code, ...s })));
      const plain = `${fileName(`${project}-${g.title}`)}.rvt`, filename = files.some((f) => f.filename === plain) ? `${fileName(`${project}-${g.code}`)}.rvt` : plain;
      files.push({ code: g.code, title: g.title, filename, elements: ops.length, fixed_shapes: ops.filter((o) => o.placement === "direct_shape").length });
      const parts = GROUPS.map(([title]) => ({ kind: "elements", title, part: title, count: ops.filter((o) => partOf(o) === title).length })).filter((t) => t.count);
      put(g.code, [...start(base), ...parts, ...drawings(bus, g.code, ops, set)]);
    }
    if (set.links && files.length > 1) {
      const base = elementOps(bus, []).base, code = groups.some((g) => g.code === "LINK") ? "LINK-ALL" : "LINK"; files.push({ code, title: "Coordination", filename: `${fileName(`${project}-Coordination`)}.rvt`, elements: 0, fixed_shapes: 0 });
      put(code, [...start(base), { kind: "links", title: "Link the other files, origin to origin", links: files.slice(0, -1).map((f) => f.code), count: files.length - 1 }, { kind: "views", title: "Views", views: [{ kind: "3d", name: "Coordination 3D" }] }]);
    }
    const plan = { project, settings: set, files, tasks, left_out }; checkPlan(bus, plan);
    const s = state(bus); s.plan = plan; s.receipt = null;
    return { files, tasks: tasks.map(taskView), left_out: left_out.slice(0, 100), left_out_total: left_out.length, warnings: [...(geo ? [] : ["the project is not placed on the map, so the Revit files get no shared coordinates: geolocate or anchor it first"])], next: "review the tasks, change them with revit_handover_task, then a person approves the model and downloads the handover file" };
  },

  revit_handover_task(bus, a) {
    const plan = planOf(bus), action = a.action || "set"; if (!["add", "set", "remove"].includes(action)) fail("action: add, set or remove");
    if (action === "add") {
      const file = plan.files.find((f) => f.code === a.file) || fail(`file must be one of ${plan.files.map((f) => f.code).join(", ")}`); if (!CUSTOM.includes(a.kind)) fail(`kind: ${CUSTOM.join(", ")}`);
      const key = { views: "views", schedules: "views", sheets: "sheets", project_info: "params" }[a.kind], n = Math.max(0, ...plan.tasks.filter((t) => t.file === file.code).map((t) => +t.id.slice(file.code.length + 1))) + 1;
      if (a[key] == null) fail(`${a.kind} needs ${key}`);
      const t = { id: `${file.code}-${String(n).padStart(2, "0")}`, file: file.code, kind: a.kind, title: txt(a.title, "title"), [key]: clean(a[key]) };
      // views and schedules go before the file's first sheets task, so that new sheets and later edits can show them
      const own = plan.tasks.map((x, i) => [x, i]).filter(([x]) => x.file === file.code), sheetsAt = own.find(([x]) => x.kind === "sheets"); plan.tasks.splice(key === "views" && sheetsAt ? sheetsAt[1] : own.at(-1)[1] + 1, 0, t);
      checkPlan(bus, plan); return { task: taskView(t) };
    }
    const i = plan.tasks.findIndex((t) => t.id === a.id), t = plan.tasks[i] || fail(`no task ${a.id}`, "no_such_element");
    if (action === "remove") { if (!CUSTOM.includes(t.kind)) fail(`${t.title} cannot be removed; use skip: true`); plan.tasks.splice(i, 1); checkPlan(bus, plan); return { removed: t.id }; }
    if (a.title != null) t.title = txt(a.title, "title"); if (a.skip != null) t.skip = !!a.skip;
    for (const k of ["views", "sheets", "params"]) if (a[k] != null) { if (!t[k]) fail(`${t.id} (${t.kind}) has no ${k}`); t[k] = clean(a[k]); }
    checkPlan(bus, plan); return { task: taskView(t) };
  },

  revit_handover_file(bus, a) {
    const plan = planOf(bus), ok = approved(bus); if (!ok) fail("a person approves the model before it goes to Revit (Approve model in the Revit handover panel)", "not_approved");
    if (!ok.current) fail(`the model changed after ${ok.by} approved it: check the changes, plan again and approve again`, "not_approved");
    checkPlan(bus, plan); const files = [], groups = new Map(groupsOf(bus, plan.settings.split).map((g) => [g.code, g.ids])), left_out = [];
    for (const f of plan.files) {
      const { ops, base, skipped } = elementOps(bus, groups.get(f.code) || []); left_out.push(...skipped.map((s) => ({ file: f.code, ...s }))); const box = extent(ops);
      const tasks = plan.tasks.filter((t) => t.file === f.code && !t.skip).map((t) => ({ id: t.id, kind: t.kind, title: t.title, ...({
        coordinates: () => ({ coordinates: coordinates(bus, box) }), levels: () => ({ ops: base.filter((o) => o.placement === "level") }), grids: () => ({ ops: base.filter((o) => o.placement === "grid") }),
        elements: () => ({ ops: ops.filter((o) => partOf(o) === t.part) }), views: () => ({ ops: t.views.map((v) => viewOp(bus, v)) }), schedules: () => ({ ops: t.views.map((v) => viewOp(bus, v)) }), sheets: () => ({ ops: t.sheets.map(sheetOp) }),
        annotate: () => ({ plans: t.plans }), links: () => ({ links: t.links }), project_info: () => ({ params: t.params }) })[t.kind]() }));
      files.push({ code: f.code, title: f.title, filename: f.filename, tasks });
    }
    const body = { project: plan.project, units: "mm", paper_mm: PAPER[plan.settings.paper], approved: { by: ok.by, at: ok.at, ...(ok.note ? { note: ok.note } : {}) }, files, left_out };
    const pack = { format: HANDOVER_FORMAT, version: 1, id: createHash(JSON.stringify(body)).slice(0, 16), ...body }, content = JSON.stringify(pack), filename = `${fileName(plan.project)}-revit-handover.json`;
    return { id: pack.id, filename, bytes: content.length, files: files.map((f) => ({ code: f.code, filename: f.filename, tasks: f.tasks.length })), left_out: left_out.length, ...(a.content === false ? {} : { content }) };
  },

  revit_handover_receipt(bus, a) {
    let r = a.receipt; if (typeof r === "string") try { r = JSON.parse(r); } catch { fail("the receipt is not readable JSON"); }
    if (r?.format !== RECEIPT_FORMAT || !Array.isArray(r.files)) fail("this is not a Revit handover receipt"); const s = state(bus), plan = planOf(bus);
    if (r.project !== plan.project) fail(`the receipt is for the project ${String(r.project).slice(0, 60)}, not ${plan.project}`);
    const n = (v) => Math.max(0, Math.round(+v || 0)), t = (v, k = 300) => (v == null ? null : String(v).slice(0, k)), list = (v) => (Array.isArray(v) ? v : []);
    s.receipt = { id: t(r.id, 40), at: t(r.at, 40), revit: t(r.revit, 40), files: list(r.files).slice(0, 60).map((f) => ({ code: t(f.code, 40), filename: t(f.filename, 120), saved: f.saved === true, coordinates: t(f.coordinates, 20), error: t(f.error), check: { expected: n(f.check?.expected), missing: n(f.check?.missing), moved: n(f.check?.moved), not_in_model: n(f.check?.not_in_model) },
      tasks: list(f.tasks).slice(0, 200).map((x) => ({ id: t(x.id, 40), title: t(x.title, 120), made: n(x.made), updated: n(x.updated), unchanged: n(x.unchanged), failed: n(x.failed), problems: list(x.problems).slice(0, 50).map((p) => t(p)) })) })) };
    return summary(s.receipt);
  },

  revit_handover_status(bus) {
    const s = bus.extra.handover || {}, ok = s.approval ? approved(bus) : null;
    return { approval: ok && { by: ok.by, at: ok.at, note: ok.note, current: ok.current }, plan: s.plan ? { project: s.plan.project, settings: s.plan.settings, files: s.plan.files, tasks: s.plan.tasks.map(taskView), left_out: s.plan.left_out.length } : null,
      receipt: s.receipt ? { ...s.receipt, summary: summary(s.receipt) } : null,
      next: !s.plan ? "revit_handover_plan" : !ok ? "a person approves the model" : !ok.current ? "the model changed after its approval: plan and approve again" : !s.receipt ? "download the handover file and run it in Revit with the pyRevit buttons, then load the receipt" : "check the receipt" };
  },
};
function summary(r) {
  const all = r.files.flatMap((f) => f.tasks), sum = (k) => all.reduce((n, t) => n + t[k], 0);
  return { files_saved: r.files.filter((f) => f.saved).length, files: r.files.length, made: sum("made"), updated: sum("updated"), unchanged: sum("unchanged"), failed: sum("failed"), coordinates: Object.fromEntries(r.files.map((f) => [f.code, f.coordinates || "not checked"])) };
}

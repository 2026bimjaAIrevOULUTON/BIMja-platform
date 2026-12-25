// Revit bridge commands. They never touch Revit: an applied command adds operations to the project's Revit outbox
// (bus.extra.revit.outbox). The bridge link (src/revit/link.js) sends applied operations to the BIMja Bridge add-in,
// which rebuilds them with the Revit API, one transaction per operation. Agents' revit_* writes are proposals like any
// other write, so nothing reaches Revit until a person applies it.
import { catalogueFrom, validate, combinations, PLACEMENTS, SCOPES, OPERATIONS } from "./catalogue.js";
import { familyPlan } from "./family.js";
import { mapModel } from "./mapping.js";
import { loadApi, apiLoaded, checkStep, searchApi, apiStats } from "./api.js";

const fail = (m, code = "bad_arg") => { throw Object.assign(new Error(m), { code }); };
const num = (v, name, { min = -1e9, max = 1e9 } = {}) => { const x = Number(v); if (!Number.isFinite(x) || x < min || x > max) fail(`${name} must be a number between ${min} and ${max}`); return x; };
const p2 = (v, name) => { if (!Array.isArray(v) || v.length < 2) fail(`${name} must be [x, y] in mm`); return [num(v[0], `${name}[0]`), num(v[1], `${name}[1]`)]; };
const p3 = (v, name) => { if (!Array.isArray(v) || v.length < 2) fail(`${name} must be [x, y, z?] in mm`); return [num(v[0], `${name}[0]`), num(v[1], `${name}[1]`), num(v[2] ?? 0, `${name}[2]`)]; };
const txt = (v, name, n = 120) => { if (v == null) return undefined; const s = String(v).replace(/[\u0000-\u001f]/g, " ").trim(); if (!s) fail(`${name} cannot be empty`); return s.slice(0, n); };
const ID_RE = /^[\w:.\-$ ]{1,120}$/;
const target = (v, name = "target") => { const s = txt(v, name); if (!ID_RE.test(s)) fail(`${name}: a BIMja id (W12, level:L1, family:Pump) or a Revit UniqueId`); return s; };
const params = (o, name = "params") => { if (o == null) return undefined; if (typeof o !== "object" || Array.isArray(o)) fail(`${name} must be {"Parameter name": value}`); const out = {}; for (const [k, v] of Object.entries(o)) { if (!/^[\w .()/-]{1,60}$/.test(k)) fail(`${name}: parameter name "${k}" is not allowed`); if (v != null && typeof v === "object") fail(`${name}.${k} must be a number, text or true/false`); out[k] = v; } return out; };
const BUILTIN_RE = /^[A-Z][A-Z0-9_]{2,80}$/;

export function revitState(bus) { return (bus.extra.revit ||= { seq: 0, outbox: [], ids: {}, mirror: null, catalogue: null, inbox: [] }); }
export const catalogueOf = (bus) => catalogueFrom(bus.extra.revit?.catalogue || null);
const MAX_OUTBOX = 20000;
function queue(bus, ops) {
  const s = revitState(bus); const out = [];
  for (const op of ops) { const o = { seq: ++s.seq, ...op }; s.outbox.push(o); out.push(o.seq); }
  if (s.outbox.length > MAX_OUTBOX) fail(`the Revit outbox holds more than ${MAX_OUTBOX} operations; connect the bridge so it can drain`, "bad_arg");
  return { queued: out.length, seq: out.length ? [out[0], out[out.length - 1]] : [], connected: !!bus.revitLink?.connected };
}
const needs = (args, placement) => { for (const k of PLACEMENTS[placement].needs) if (args[k] == null) fail(`${placement} needs ${k}`); };
const levelRef = (bus, v) => { if (v == null) return {}; const l = bus.model.level(v); return { level: `level:${l.id}`, level_name: l.name, level_elevation: l.elevation }; };

const VIEW_KINDS = ["floor_plan", "ceiling_plan", "structural_plan", "area_plan", "section", "elevation", "3d", "drafting", "legend", "schedule"];
/** A checked view operation from revit_view arguments. */
export function viewOp(bus, a) {
  const kind = a.kind || fail(`kind: ${VIEW_KINDS.join(", ")}`); if (!VIEW_KINDS.includes(kind)) fail(`kind must be one of ${VIEW_KINDS.join(", ")}`);
  const op = { op: "view", kind, bimja_id: a.bimja_id ? target(a.bimja_id, "bimja_id") : `view:${txt(a.name, "name") || fail("name is required")}`, name: txt(a.name, "name") || fail("name is required") };
  if (["floor_plan", "ceiling_plan", "structural_plan", "area_plan"].includes(kind)) Object.assign(op, levelRef(bus, a.level ?? fail(`${kind} needs level`)));
  if (kind === "section") { if (!a.box?.min || !a.box?.max) fail("section needs box: {min:[x,y,z], max:[x,y,z]} and direction"); op.box = { min: p3(a.box.min, "box.min"), max: p3(a.box.max, "box.max") }; op.direction = p3(a.direction || [0, 1, 0], "direction"); }
  if (kind === "elevation") { op.at = p3(a.at ?? fail("elevation needs at (the marker position)"), "at"); op.direction = p3(a.direction || [0, 1, 0], "direction"); }
  if (kind.endsWith("plan") || kind === "elevation") if (a.box) op.box = { min: p3(a.box.min, "box.min"), max: p3(a.box.max, "box.max") }; // the crop
  if (kind === "3d" && a.box) op.box = { min: p3(a.box.min, "box.min"), max: p3(a.box.max, "box.max") };
  if (kind === "schedule") {
    const s = a.schedule || fail("schedule needs schedule: {category, fields: [...], sort?: [...], filter?}"); const cat = catalogueOf(bus);
    if (!cat.categories[s.category]) fail(`unknown Revit category ${s.category}`, "unknown_category"); if (!Array.isArray(s.fields) || !s.fields.length) fail("schedule.fields: the parameter names to list");
    op.schedule = { category: s.category, fields: s.fields.map((f) => txt(f, "field", 80)), sort: (s.sort || []).map((f) => txt(f, "sort", 80)), ...(s.filter ? { filter: { field: txt(s.filter.field, "filter.field", 80), equals: s.filter.equals } } : {}) };
  }
  if (a.scale != null) op.scale = num(a.scale, "scale", { min: 1, max: 100000 }); if (a.detail_level != null) { if (!["coarse", "medium", "fine"].includes(a.detail_level)) fail("detail_level: coarse, medium or fine"); op.detail_level = a.detail_level; }
  if (a.template != null) op.template = txt(a.template, "template"); if (a.hide_categories != null) op.hide_categories = a.hide_categories.map((c) => txt(c, "hide_categories"));
  if (a.filters != null) op.filters = a.filters.map((f, i) => ({ name: txt(f.name, `filters[${i}].name`), categories: f.categories || [], parameter: txt(f.parameter, `filters[${i}].parameter`, 80), equals: f.equals, ...(f.color ? { color: f.color } : {}), ...(f.hide ? { hide: true } : {}) }));
  return op;
}
/** A checked sheet operation from revit_sheet arguments. */
export function sheetOp(a) {
  const number = txt(a.number, "number", 40) || fail("number is required"); const op = { op: "sheet", bimja_id: `sheet:${number}`, number, name: txt(a.name, "name") || fail("name is required") };
  if (a.titleblock != null) op.titleblock = txt(a.titleblock, "titleblock");
  op.views = (a.views || []).map((v, i) => ({ view: target(v.view, `views[${i}].view`), at: p2(v.at || [420, 297], `views[${i}].at`) }));
  op.schedules = (a.schedules || []).map((v, i) => ({ view: target(v.view, `schedules[${i}].view`), at: p2(v.at || [600, 500], `schedules[${i}].at`) }));
  if (a.revision != null) op.revision = { description: txt(a.revision.description, "revision.description"), date: txt(a.revision.date, "revision.date", 20) };
  if (a.params != null) op.params = params(a.params);
  return op;
}

let handover = null;
export const loadHandover = () => import("./handover.js").then((m) => (handover = m.HANDOVER));
loadHandover().catch(() => {});

export function installRevit(bus) {
  // the 3 MB API catalogue: at once in Node (agents, tests); in the browser a few seconds after the page settles
  const warm = () => loadApi().catch(() => { /* reported by revit_api when used */ });
  if (typeof window === "undefined") warm(); else setTimeout(warm, 6000);
  bus.register("revit_create", (a) => {
    const cat = catalogueOf(bus);
    if (a.from != null) { // an existing BIMja element, mapped the same way revit_sync maps it
      const id = target(a.from, "from"); bus.model.el(id); const { ops, skipped } = mapModel(bus, cat, { ids: [id] });
      if (skipped.length && !ops.some((o) => o.bimja_id === id)) fail(skipped[0].why, "invalid_combination");
      return { ...queue(bus, ops.filter((o) => o.bimja_id === id || o.op === "build_family")), bimja_id: id };
    }
    const category = txt(a.category, "category"); const placement = validate(cat, { category, placement: a.placement, operation: "create" });
    const op = { op: "upsert", category, placement, bimja_id: a.bimja_id ? target(a.bimja_id, "bimja_id") : `rv:${revitState(bus).seq + 1}` };
    if (a.name != null) op.name = txt(a.name, "name"); if (a.type != null) op.type = txt(a.type, "type"); if (a.family != null) op.family = txt(a.family, "family");
    Object.assign(op, levelRef(bus, a.level));
    if (a.host != null) op.host = target(a.host, "host"); if (a.view != null) op.view = target(a.view, "view");
    if (a.at != null) op.at = p3(a.at, "at"); if (a.start != null) op.start = p3(a.start, "start"); if (a.end != null) op.end = p3(a.end, "end");
    if (a.boundary != null) { if (!Array.isArray(a.boundary) || a.boundary.length < 3) fail("boundary needs at least 3 [x, y] points"); op.boundary = a.boundary.map((p, i) => p2(p, `boundary[${i}]`)); }
    if (a.elevation != null) op.elevation = num(a.elevation, "elevation"); if (a.height != null) op.height = num(a.height, "height", { min: 1, max: 1e6 }); if (a.offset != null) op.offset = num(a.offset, "offset");
    if (a.rotation_deg != null) op.rotation_deg = num(a.rotation_deg, "rotation_deg", { min: -360, max: 360 });
    if (a.system_type != null) op.system_type = txt(a.system_type, "system_type"); if (a.size != null) op.size = sizeOf(a.size);
    if (a.mesh != null) { if (!Array.isArray(a.mesh?.verts) || !Array.isArray(a.mesh?.faces)) fail("mesh must be {verts: [[x,y,z]...], faces: [[i,j,k]...]}"); op.mesh = a.mesh; }
    op.params = params(a.params);
    needs(op, placement);
    if (placement === "wall_hosted" && !bus.model.data.elements[op.host] && !revitState(bus).ids[op.host]) fail(`host ${op.host} is neither a BIMja element nor an element already sent to Revit`, "invalid_host");
    return { ...queue(bus, [op]), bimja_id: op.bimja_id, route: PLACEMENTS[placement].route };
  });

  const MODIFY_OPS = ["modify", "delete", "copy", "move", "rotate", "mirror", "array", "join", "cut", "host"];
  bus.register("revit_modify", (a) => {
    const operation = a.operation || "modify"; if (!MODIFY_OPS.includes(operation)) fail(`operation must be one of ${MODIFY_OPS.join(", ")}`);
    const targets = (Array.isArray(a.targets) ? a.targets : [a.target]).filter((x) => x != null).map((x) => target(x));
    if (!targets.length) fail("target (or targets) is required");
    const op = { op: "modify", operation, targets };
    if (a.by != null) op.by = p3(a.by, "by"); if (a.axis_at != null) op.axis_at = p3(a.axis_at, "axis_at"); if (a.angle_deg != null) op.angle_deg = num(a.angle_deg, "angle_deg", { min: -360, max: 360 });
    if (a.plane != null) op.plane = { origin: p3(a.plane.origin, "plane.origin"), normal: p3(a.plane.normal, "plane.normal") };
    if (a.count != null) op.count = num(a.count, "count", { min: 2, max: 200 }); if (a.with != null) op.with = target(a.with, "with");
    if (a.type != null) op.type = txt(a.type, "type"); if (a.level != null) Object.assign(op, levelRef(bus, a.level)); if (a.host != null) op.host = target(a.host, "host");
    if (a.start != null) op.start = p3(a.start, "start"); if (a.end != null) op.end = p3(a.end, "end"); if (a.at != null) op.at = p3(a.at, "at");
    const req = { move: ["by"], copy: ["by"], rotate: ["angle_deg"], mirror: ["plane"], array: ["count", "by"], join: ["with"], cut: ["with"], host: ["host"] }[operation] || [];
    for (const k of req) if (op[k] == null) fail(`${operation} needs ${k}`);
    if (operation === "modify" && !["type", "level", "start", "end", "at"].some((k) => op[k] != null)) fail("modify needs at least one of type, level, start, end, at (use revit_param for parameters)");
    return queue(bus, [op]);
  });

  bus.register("revit_param", (a) => {
    const scope = a.scope || "instance"; if (!SCOPES[scope]) fail(`scope must be one of ${Object.keys(SCOPES).join(", ")}`);
    const name = txt(a.name, "name", 80) || fail("name is required"); const op = { op: "param", scope, name };
    if (scope === "builtin" && !BUILTIN_RE.test(name)) fail("builtin parameters use the BuiltInParameter name, e.g. ALL_MODEL_MARK or WALL_BASE_OFFSET");
    if (scope !== "builtin" && !/^[\w .()/-]{1,80}$/.test(name)) fail(`parameter name "${name}" is not allowed`);
    if (["instance", "type", "builtin"].includes(scope)) { op.targets = (Array.isArray(a.targets) ? a.targets : [a.target]).filter((x) => x != null).map((x) => target(x)); if (!op.targets.length) fail(`${scope} parameters need a target`); }
    if (["shared", "project"].includes(scope)) {
      if (!Array.isArray(a.categories) || !a.categories.length) fail(`${scope} parameters are bound to categories: categories: ["OST_Walls", ...]`);
      const cat = catalogueOf(bus); for (const c of a.categories) if (!cat.categories[c]) fail(`unknown Revit category ${c}`, "unknown_category");
      op.categories = a.categories; op.binding = a.binding === "type" ? "type" : "instance"; op.group = txt(a.group || "Data", "group", 40);
      if (scope === "shared" && a.guid != null) { if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(a.guid)) fail("guid must be a GUID"); op.guid = a.guid; }
    }
    if (["shared", "project", "global"].includes(scope)) { const spec = a.spec || "text"; if (!["text", "length", "number", "integer", "yesno", "area", "volume", "angle", "material", "url"].includes(spec)) fail("spec: text, length, number, integer, yesno, area, volume, angle, material or url"); op.spec = spec; }
    if (a.value !== undefined) { if (a.value != null && typeof a.value === "object") fail("value must be a number, text or true/false"); op.value = a.value; }
    else if (!["shared", "project"].includes(scope)) fail("value is required (read parameters with revit_query)");
    if (a.formula != null) { if (scope !== "global") fail("formulas apply to global parameters here; family formulas go in revit_family_build"); op.formula = txt(a.formula, "formula", 200); }
    return queue(bus, [op]);
  });

  const FAMILY_ACTIONS = ["load", "duplicate_type", "set_type", "place"];
  bus.register("revit_family", (a) => {
    const action = a.action || fail(`action: ${FAMILY_ACTIONS.join(", ")}`); if (!FAMILY_ACTIONS.includes(action)) fail(`action must be one of ${FAMILY_ACTIONS.join(", ")}`);
    const op = { op: "family", action, family: txt(a.family, "family") || fail("family is required") };
    if (action === "load") { const path = txt(a.path, "path", 260) || fail("load needs path: the .rfa file on the Revit PC"); if (!/\.rfa$/i.test(path)) fail("path must end in .rfa"); op.path = path; }
    if (action !== "load") op.type = txt(a.type, "type") || fail(`${action} needs type`);
    if (action === "duplicate_type") op.new_type = txt(a.new_type, "new_type") || fail("duplicate_type needs new_type");
    if (["duplicate_type", "set_type"].includes(action)) op.values = params(a.values, "values") || {};
    if (action === "place") {
      const cat = catalogueOf(bus); const category = a.category || "OST_GenericModel"; op.category = category; op.placement = validate(cat, { category, placement: a.placement || (a.host ? "wall_hosted" : "point") });
      op.bimja_id = a.bimja_id ? target(a.bimja_id, "bimja_id") : `rv:${revitState(bus).seq + 1}`; op.at = p3(a.at ?? fail("place needs at"), "at"); Object.assign(op, levelRef(bus, a.level));
      if (a.host != null) op.host = target(a.host, "host"); if (a.rotation_deg != null) op.rotation_deg = num(a.rotation_deg, "rotation_deg", { min: -360, max: 360 }); op.params = params(a.params);
    }
    return queue(bus, [op]);
  });

  bus.register("revit_view", (a) => { const op = viewOp(bus, a); return { ...queue(bus, [op]), bimja_id: op.bimja_id }; });
  bus.register("revit_sheet", (a) => { const op = sheetOp(a); return { ...queue(bus, [op]), bimja_id: op.bimja_id }; });

  const SYS = { duct: "OST_DuctCurves", pipe: "OST_PipeCurves", cable_tray: "OST_CableTray", conduit: "OST_Conduit" };
  bus.register("revit_system", (a) => {
    const kind = a.kind || fail(`kind: ${Object.keys(SYS).join(", ")}`); if (!SYS[kind]) fail(`kind must be one of ${Object.keys(SYS).join(", ")}`);
    validate(catalogueOf(bus), { category: SYS[kind], placement: "mep_curve" });
    if (!Array.isArray(a.points) || a.points.length < 2) fail("points: at least two [x, y, z] mm along the run");
    const op = { op: "system", kind, category: SYS[kind], bimja_id: a.bimja_id ? target(a.bimja_id, "bimja_id") : `run:${revitState(bus).seq + 1}`, points: a.points.map((p, i) => p3(p, `points[${i}]`)), ...levelRef(bus, a.level ?? fail("level is required")), fittings: a.fittings !== false };
    if (a.type != null) op.type = txt(a.type, "type"); if (a.system_type != null) op.system_type = txt(a.system_type, "system_type"); else if (kind === "duct" || kind === "pipe") fail(`${kind} runs need system_type (e.g. Supply Air, Chilled Water Supply)`);
    if (a.size != null) op.size = sizeOf(a.size); if (a.from != null) op.from = target(a.from, "from"); if (a.to != null) op.to = target(a.to, "to");
    return { ...queue(bus, [op]), bimja_id: op.bimja_id, segments: op.points.length - 1 };
  });

  bus.register("revit_query", (a) => {
    const s = bus.extra.revit, mirror = s?.mirror; const link = bus.revitLink || {};
    if (!mirror) return { live: !!link.connected, elements: [], note: link.connected ? "the bridge has not reported the Revit model yet" : "no Revit model reported yet: connect the BIMja Bridge add-in (revit_bridge shows the status)" };
    let els = mirror.elements || [];
    if (a.category) els = els.filter((e) => e.category === a.category); if (a.bimja_id) els = els.filter((e) => e.bimja_id === a.bimja_id);
    if (a.name) { const q = String(a.name).toLowerCase(); els = els.filter((e) => String(e.name || "").toLowerCase().includes(q)); }
    if (a.level) els = els.filter((e) => e.level === a.level || e.level_name === a.level);
    if (a.param?.name) els = els.filter((e) => e.params && String(e.params[a.param.name]) === String(a.param.equals ?? a.param.value));
    if (a.only_bimja) els = els.filter((e) => e.bimja_id);
    const limit = Math.min(5000, Math.max(1, +a.limit || 200));
    return { live: !!link.connected, document: mirror.document || null, at: mirror.at || null, total: els.length, elements: els.slice(0, limit) };
  }, { kind: "read" });

  bus.register("revit_call", (a) => {
    const cat = catalogueOf(bus); const name = txt(a.name, "name", 60) || fail("name is required");
    const c = cat.calls[name] || fail(`${name} is not in the Revit operation catalogue. Allowed: ${Object.keys(cat.calls).join(", ")}`, "invalid_combination");
    const args = a.args || {}; if (typeof args !== "object" || Array.isArray(args)) fail("args must be an object");
    for (const k of Object.keys(c.args || {})) if (!String(c.args[k]).endsWith("?") && args[k] == null) fail(`${name} needs ${k}`);
    return { ...queue(bus, [{ op: "call", name, args }]), route: c.route };
  });

  bus.register("revit_family_build", (a) => {
    const cat = catalogueOf(bus); const plan = familyPlan(bus.model, { family: txt(a.family, "family") || fail("family is required"), category: a.category, template: a.template, types: a.types, flex: a.flex, type_name: a.type_name, connectors: checkConnectors(a.connectors) }, cat);
    return { ...queue(bus, [{ op: "build_family", bimja_id: `family:${plan.name}`, plan }]), family: plan.name, category: plan.category, template: plan.template, types: plan.types.map((t) => t.name), parameters: plan.parameters.map((p) => `${p.name} (${p.instance ? "instance" : "type"}, ${p.spec})`), report: plan.report };
  });

  bus.register("revit_sync", (a) => {
    if (a.discipline != null && !/^[ASMEPCLF]$/.test(a.discipline)) fail("discipline must be one role code: A, S, M, E, P, C, L or F");
    const ids = a.ids == null ? null : (Array.isArray(a.ids) ? a.ids : fail("ids must be a list of BIMja element ids")).map((x) => target(x, "ids"));
    const { ops, skipped } = mapModel(bus, catalogueOf(bus), { ids, discipline: a.discipline || null });
    const by = ops.reduce((o, x) => { const k = x.op === "upsert" ? x.category : x.op; o[k] = (o[k] || 0) + 1; return o; }, {});
    return { ...queue(bus, ops), operations: by, skipped };
  });

  bus.register("revit_bridge", (a) => {
    const s = bus.extra.revit || {}, link = bus.revitLink || {}, cat = catalogueOf(bus);
    const out = { connected: !!link.connected, revit: link.revit || cat.revit || null, document: link.document || s.mirror?.document || null, outbox: (s.outbox || []).length, sent: link.sentSeq || 0, applied: link.ackedSeq || 0,
      failed: (link.errors || []).slice(-20), linked_elements: Object.keys(s.ids || {}).length, catalogue: { categories: Object.keys(cat.categories).length, calls: Object.keys(cat.calls).length, combinations: combinations(cat), scanned: !!s.catalogue }, changes_from_revit: (s.inbox || []).length, api: apiStats() };
    if (a.results) out.results = (link.results || []).slice(-50);
    if (a.categories) out.categories = Object.fromEntries(Object.entries(cat.categories).map(([k, v]) => [k, { label: v.label, placements: v.placements, loadable: v.loadable }]));
    if (a.combinations) out.combinations = combinations(cat, { list: true, category: typeof a.combinations === "string" ? a.combinations : undefined }).slice(0, 2000);
    if (a.routes) out.routes = { placements: PLACEMENTS, scopes: SCOPES, operations: OPERATIONS, calls: cat.calls };
    if (a.outbox) out.pending = (s.outbox || []).filter((o) => o.seq > (link.ackedSeq || 0)).slice(0, 200).map(({ seq, op, bimja_id, category, name }) => ({ seq, op, bimja_id, category, name }));
    return out;
  }, { kind: "read" });

  // Any Revit API operation that changes the model, as a chain of steps run in one transaction (see src/revit/api.js).
  bus.register("revit_api", (a) => {
    const steps = Array.isArray(a.steps) ? a.steps : a.call || a.new || a.get || a.set ? [a] : fail("steps: a list of {call|get|set|new, on?, args?, value?, as?, tag?}");
    if (!steps.length || steps.length > 200) fail("steps: 1 to 200");
    if (!apiLoaded()) { loadApi().catch(() => {}); fail("the Revit API catalogue is still loading; try again in a moment", "unavailable"); }
    const refs = new Set(a.scope?.stairs ? ["stairs"] : []); const routes = steps.map((st, i) => { const r = checkStep(st, `steps[${i}]`, refs); if (st.as) refs.add(st.as); return r; });
    const clean = steps.map(({ call, get, set, new: nw, on, args, value, as, tag }) => ({ ...(call != null ? { call } : {}), ...(get != null ? { get } : {}), ...(set != null ? { set } : {}), ...(nw != null ? { new: nw } : {}), ...(on != null ? { on } : {}), ...(args ? { args } : {}), ...(value !== undefined ? { value } : {}), ...(as ? { as } : {}), ...(tag ? { tag } : {}) }));
    const tag = clean.map((s) => s.tag).filter(Boolean).pop();
    let scope; if (a.scope != null) { // stairs are built inside a StairsEditScope between two levels; steps see $stairs
      if (!a.scope?.stairs) fail("scope: {stairs: {base: level, top: level}}"); const lv = (v, n) => `level:${bus.model.level(v ?? fail(`scope.stairs.${n} is required`)).id}`;
      scope = { stairs: { base: lv(a.scope.stairs.base, "base"), top: lv(a.scope.stairs.top, "top") } }; }
    const stairsTag = scope && a.tag ? target(a.tag, "tag") : null;
    return { ...queue(bus, [{ op: "api", ...(stairsTag || tag ? { bimja_id: stairsTag || tag } : {}), ...(scope ? { scope } : {}), steps: clean, ...(a.label ? { name: txt(a.label, "label") } : {}) }]), routes };
  });

  bus.register("revit_api_search", (a) => {
    if (!apiLoaded()) { loadApi().catch(() => {}); fail("the Revit API catalogue is still loading; try again in a moment", "unavailable"); }
    const results = searchApi({ query: a.query || "", type: a.type, kind: a.kind, creates: !!a.creates, limit: +a.limit || 50 });
    return { ...apiStats(), count: results.length, results };
  }, { kind: "read" });

  // Changes made by hand in Revit, sent by the bridge. They arrive as a proposal (actor agent:revit) a person applies.
  bus.register("revit_change", (a) => {
    const changes = Array.isArray(a.changes) ? a.changes.slice(0, 500) : fail("changes must be a list"); const s = revitState(bus); const m = bus.model; const applied = [], noted = [];
    for (const [i, c] of changes.entries()) {
      const id = target(c.bimja_id, `changes[${i}].bimja_id`); const e = m.data.elements[id];
      s.inbox.push({ at: txt(typeof c.at === "string" ? c.at : new Date().toISOString(), "at", 40), bimja_id: id, kind: c.kind, unique_id: c.unique_id ? String(c.unique_id).slice(0, 80) : null }); if (s.inbox.length > 500) s.inbox.splice(0, s.inbox.length - 500);
      if (!e) { noted.push({ id, why: "not a BIMja element (levels, views and Revit-only items are noted, not changed)" }); continue; }
      if (c.kind === "deleted") { m.execute({ cmd: "delete", ids: [id] }, { record: false, inScript: true }); applied.push({ id, change: "deleted" }); continue; }
      if (c.kind !== "modified") fail(`changes[${i}].kind must be modified or deleted`);
      if (e.kind === "wall" && c.start && c.end) { e.a = p2(c.start, "start"); e.b = p2(c.end, "end"); applied.push({ id, change: "moved" }); }
      else if (e.kind === "mass" && e.family && c.at_point) { const at = p3(c.at_point, "at_point"); const dx = at[0] - e.at[0], dy = at[1] - e.at[1]; m.execute({ cmd: "move", ids: [id], by: [dx, dy] }, { record: false, inScript: true }); applied.push({ id, change: "moved" }); }
      if (c.name != null && e.kind === "room") { e.name = txt(c.name, "name"); applied.push({ id, change: "renamed" }); }
      if (c.mark != null && "mark" in e) { e.mark = txt(c.mark, "mark", 40); applied.push({ id, change: "mark" }); }
      if (!applied.some((x) => x.id === id)) noted.push({ id, why: "change recorded; this kind of edit is not mapped back yet" });
    }
    return { applied, noted };
  });
  // The handover planner loads after the first paint: it is only needed once a model is approved.
  for (const name of ["approve", "plan", "task", "file", "receipt", "status"].map((n) => `revit_handover_${n}`)) {
    bus.register(name, (a, cmd) => (handover || fail("the Revit handover is still loading; try again in a moment", "unavailable"))[name](bus, a, cmd), { kind: /file|status/.test(name) ? "read" : "write" });
    (bus.prepare ||= {})[name] = loadHandover;
  }
  return bus;
}

function sizeOf(v) {
  if (typeof v !== "object" || v == null) fail("size must be {width, height} or {diameter} in mm");
  if (v.diameter != null) return { diameter: num(v.diameter, "size.diameter", { min: 5, max: 5000 }) };
  return { width: num(v.width, "size.width", { min: 5, max: 10000 }), height: num(v.height, "size.height", { min: 5, max: 10000 }) };
}
function checkConnectors(list) {
  if (list == null) return undefined; if (!Array.isArray(list)) fail("connectors must be a list");
  return list.map((k, i) => { if (!["duct", "pipe", "electrical", "cable_tray", "conduit"].includes(k.domain)) fail(`connectors[${i}].domain: duct, pipe, electrical, cable_tray or conduit`); return { domain: k.domain, at: p3(k.at, `connectors[${i}].at`), dir: p3(k.dir || [0, 0, 1], `connectors[${i}].dir`), size: k.size != null ? sizeOf(k.size) : null, system: k.system ? txt(k.system, "system", 60) : null }; });
}

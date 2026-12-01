// The whole Revit API (2025–2027) as BIMja knows it: every public type, method, constructor, property and enum value
// in Autodesk.Revit.DB* and Autodesk.Revit.Creation, scanned from Revit's reference assemblies (revit/BIMja.ApiScan).
// revit_api validates each step against it (member exists, argument count fits an overload, version, blocklist) before
// queueing; the add-in resolves overloads and argument types for real. Loaded lazily: 3 MB, only when Revit is used.

let API = null, INDEX = null, loading = null;
export function loadApi() { return (loading ||= import("./api-catalogue.js").then((m) => { API = m.default; INDEX = buildIndex(API); return API; })); }
export const apiLoaded = () => !!API;
export function api() { if (!API) throw Object.assign(new Error("the Revit API catalogue is still loading; try again in a moment"), { code: "unavailable" }); return { api: API, index: INDEX }; }

// Same rules as the add-in (revit/BIMja.Bridge/Api.cs): no files, UI, documents, transactions, events or storage.
export const BLOCKED_MEMBERS = new Set(["Close", "Dispose", "Save", "SaveAs", "SaveAsCloud", "SaveToProjectAsImage", "Export", "ExportImage", "Print", "SubmitPrint",
  "OpenDocumentFile", "OpenAndActivateDocument", "OpenBuildingComponentDocument", "PostCommand", "Unload", "UnloadLocally", "Reload", "ReloadFrom", "LoadFrom", "Import", "Link",
  "SynchronizeWithCentral", "ReloadLatest", "RelinquishOwnership", "EditFamily", "LoadFamily", "LoadFamilySymbol", "SetEntity", "DeleteEntity", "Lookup", "EraseSchemaAndAllEntities",
  "RegisterUpdater", "UnregisterUpdater", "AddTrigger", "RemoveAllTriggers", "PurgeReleasedFamilies", "NewFamilyDocument", "NewProjectDocument", "NewProjectTemplateDocument",
  "CopyModel", "SetDefaultTemplate", "WriteJournalComment"]);
export const BLOCKED_TYPES = ["ExtensibleStorage", "Events", "ExternalService", "Macros", "DirectContext3D", "Transaction", "SubTransaction", "TransactionGroup", "UpdaterRegistry",
  "ModelPathUtils", "WorksharingUtils", "BasicFileInfo", "TransmissionData"];
const blockedType = (t) => BLOCKED_TYPES.some((b) => t === b || t.startsWith(`${b}.`) || t.startsWith(`${b}+`));

function buildIndex(a) {
  const byShort = new Map(); // "Railing" → ["Architecture.Railing"]
  for (const k of Object.keys(a.types)) { const s = k.split(".").pop().split("+").pop(); byShort.set(s, [...(byShort.get(s) || []), k]); }
  const elementTypes = new Set(); const isEl = (k, d = 0) => k === "Element" || (d < 30 && a.types[k]?.base && isEl(a.types[k].base, d + 1));
  for (const k of Object.keys(a.types)) if (isEl(k)) elementTypes.add(k);
  let routes = 0; for (const t of Object.values(a.types)) routes += Object.keys(t.members).length;
  return { byShort, elementTypes, routes };
}

const fail = (m, code = "bad_arg") => { throw Object.assign(new Error(m), { code }); };
export function resolveType(name) {
  const { api: a, index } = api();
  if (a.types[name]) return name;
  const hits = index.byShort.get(name) || [];
  if (hits.length === 1) return hits[0];
  if (hits.length > 1) fail(`${name} is ambiguous: ${hits.join(", ")}`);
  fail(`${name} is not a Revit API type (revit_api_search finds names)`, "invalid_combination");
}
/** Members of a type and its bases (DeclaredOnly in the scan), filtered by name. */
function membersOf(type, name) {
  const { api: a } = api(); const out = []; let t = type, d = 0;
  while (t && a.types[t] && d++ < 30) { for (const [sig, m] of Object.entries(a.types[t].members)) if ((m.m || sig.split("(")[0]) === name) out.push({ type: t, sig, ...m }); t = a.types[t].base; }
  return out;
}
const inputs = (m) => (m.p || []).filter(([, ty]) => !ty.endsWith("!out")).length;
const versionsOf = (m) => m.v || api().api.versions;

const ON = { doc: "Document", "doc.Create": "Creation.Document", "doc.FamilyCreate": "Creation.FamilyItemFactory", "doc.FamilyManager": "FamilyManager", "doc.Settings": "Settings", "doc.ProjectInformation": "ProjectInfo", "doc.ActiveView": "View" };
const ARG_KEYS = new Set(["mm", "m", "ft", "deg", "int", "str", "xyz", "vec", "uv", "points", "line", "arc", "circle", "loop", "loops", "plane", "color", "enum", "category", "param", "forge", "id", "ids", "level", "type", "view", "reference", "ref", "new", "list", "call", "get", "on", "args"]);

function checkArg(a, path, refs) {
  if (a == null || typeof a !== "object") { if (typeof a === "string" && a.startsWith("$") && a !== "$doc" && !refs.has(a.slice(1))) fail(`${path}: ${a} names no earlier step (use "as" on that step)`); return; }
  if (Array.isArray(a)) { a.forEach((x, i) => checkArg(x, `${path}[${i}]`, refs)); return; }
  const keys = Object.keys(a); if (!keys.length) fail(`${path}: empty argument`);
  for (const k of keys) if (!ARG_KEYS.has(k)) fail(`${path}: unknown argument form "${k}". Use mm, m, ft, deg, xyz, vec, uv, points, line, arc, circle, loop, loops, plane, color, enum, category, param, forge, id, ids, level, type, view, reference, ref, new, list`);
  if (a.ref != null && !refs.has(a.ref)) fail(`${path}: no earlier step named ${a.ref}`);
  if (a.category != null && !/^OST_\w+$/.test(a.category)) fail(`${path}: category is a BuiltInCategory name like OST_Walls`);
  if (a.param != null && !/^[A-Z][A-Z0-9_]+$/.test(a.param)) fail(`${path}: param is a BuiltInParameter name like WALL_USER_HEIGHT_PARAM`);
  if (a.new != null || a.call != null || a.get != null) checkStep(a, path, refs, true);
  if (a.args) checkArg(a.args, `${path}.args`, refs); if (a.list) checkArg(a.list, `${path}.list`, refs);
}

/** Validate one step; returns a short description of the route it uses. */
export function checkStep(s, path, refs, nested = false) {
  if (!s || typeof s !== "object" || Array.isArray(s)) fail(`${path} must be an object`);
  const args = s.args ?? []; if (!Array.isArray(args)) fail(`${path}.args must be a list`);
  args.forEach((x, i) => checkArg(x, `${path}.args[${i}]`, refs));
  if (s.as != null && !/^[A-Za-z_]\w{0,40}$/.test(s.as)) fail(`${path}.as must be a simple name`);
  if (s.tag != null && !/^[\w:.\-$ #]{1,120}$/.test(s.tag)) fail(`${path}.tag must be a BIMja id`);
  if (s.new != null) {
    const t = resolveType(s.new); if (blockedType(t)) fail(`${t} is not available to BIMja`, "invalid_combination");
    const ctors = Object.entries(api().api.types[t].members).filter(([, m]) => m.k === "ctor");
    if (!ctors.some(([, m]) => inputs(m) === args.length)) fail(`${path}: new ${t} takes ${[...new Set(ctors.map(([, m]) => inputs(m)))].join(" or ") || "no public"} arguments, got ${args.length}`, "invalid_combination");
    return `new ${t}`;
  }
  const verb = s.call != null ? "call" : s.get != null ? "get" : s.set != null ? "set" : fail(`${path} needs call, get, set or new`);
  const name = String(s[verb]);
  if (verb === "set" && !("value" in s)) fail(`${path}: set needs value`);
  if (s.value !== undefined) checkArg(s.value, `${path}.value`, refs);
  let type, member = name, isStatic = false;
  if (s.on == null) {
    const dot = name.lastIndexOf("."); if (dot <= 0) fail(`${path}: static members are Type.Member, e.g. Wall.Create`);
    type = resolveType(name.slice(0, dot)); member = name.slice(dot + 1); isStatic = true;
  } else if (typeof s.on === "string" && ON[s.on]) type = ON[s.on];
  else if (typeof s.on === "string" || (typeof s.on === "object" && !Array.isArray(s.on))) { if (typeof s.on === "object") checkArg(s.on, `${path}.on`, refs); type = null; }
  else fail(`${path}.on must be doc, doc.Create, doc.FamilyCreate, doc.FamilyManager, doc.Settings, doc.ProjectInformation, doc.ActiveView, a BIMja id or {id|ref|type|level|view}`);
  if (BLOCKED_MEMBERS.has(member)) fail(`${member} is not available to BIMja: files, documents and the UI go through revit_call and revit_family`, "invalid_combination");
  if (type && blockedType(type)) fail(`${type} is not available to BIMja`, "invalid_combination");
  const kindOk = (m) => (verb === "call" ? (isStatic ? m.k === "static" : m.k === "method") : m.k === "prop" && !!m.static === isStatic && (verb === "get" ? m.get : m.set));
  let found;
  if (type) found = membersOf(type, member).filter(kindOk);
  else { // an element (or an earlier result): accept a member any Element subclass has; the add-in checks the real class
    const { api: a, index } = api(); found = [];
    for (const t of (s.on?.ref || (typeof s.on === "string" && s.on.startsWith("$")) ? Object.keys(a.types) : index.elementTypes)) for (const [sig, m] of Object.entries(a.types[t].members)) if ((m.m || sig.split("(")[0]) === member && kindOk(m)) found.push({ type: t, sig, ...m });
  }
  if (!found.length) fail(`${path}: ${type || "an element"} has no ${verb === "call" ? (isStatic ? "static method" : "method") : `${verb === "get" ? "readable" : "settable"} ${isStatic ? "static " : ""}property`} ${member}`, "invalid_combination");
  if (verb === "call") {
    const fit = found.filter((m) => inputs(m) === args.length);
    if (!fit.length) fail(`${path}: ${type ? `${type}.` : ""}${member} takes ${[...new Set(found.map(inputs))].sort((x, y) => x - y).join(" or ")} arguments, got ${args.length}. Overloads: ${found.slice(0, 4).map((m) => m.sig).join(" | ")}`, "invalid_combination");
    const vs = [...new Set(fit.flatMap(versionsOf))]; if (vs.length < api().api.versions.length) return `${type ? `${type}.` : ""}${member} (Revit ${vs.join(", ")} only)`;
  }
  void nested; return `${type ? `${type}.` : ""}${member}`;
}

/** Search the catalogue: every term must appear in Type.Member or its signature. */
export function searchApi({ query = "", type, kind, creates = false, limit = 50 } = {}) {
  const { api: a, index } = api(); const terms = String(query).toLowerCase().split(/\s+/).filter(Boolean); const out = [];
  for (const [t, def] of Object.entries(a.types)) {
    if (type && t !== type && !t.endsWith(`.${type}`)) continue; if (blockedType(t)) continue;
    for (const [sig, m] of Object.entries(def.members)) {
      if (kind && m.k !== kind) continue;
      if (creates && !(m.k === "static" || m.k === "method") || creates && !index.elementTypes.has(String(m.r || ""))) continue;
      const hay = `${t}.${sig} ${m.r || ""}`.toLowerCase(); if (!terms.every((x) => hay.includes(x))) continue;
      out.push({ route: `${t}.${sig}`, kind: m.k, returns: m.r, params: (m.p || []).map(([n, ty]) => `${ty} ${n}`), versions: versionsOf(m), blocked: BLOCKED_MEMBERS.has(m.m || sig) || undefined });
      if (out.length >= Math.min(500, limit)) return out;
    }
  }
  return out;
}
export function apiStats() { if (!API) return null; return { versions: API.versions, types: Object.keys(API.types).length, members: INDEX.routes, element_classes: INDEX.elementTypes.size }; }

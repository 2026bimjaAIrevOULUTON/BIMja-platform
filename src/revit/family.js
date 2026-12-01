// revit_family_build: turn a BIMja family definition into a Revit family plan the bridge builds with the Family API.
// Each BIMja geometry part becomes the closest native family form:
//   box, plain extrude          → extrusion (a single box also gets Width/Depth/Height that flex)
//   extrude with taper/shift    → blend (bottom and top profiles)
//   revolve                     → revolution about a vertical axis
//   sweep on a planar path      → sweep
//   opening                     → void extrusion (cuts the solids)
//   twist, lean, csg, 3D paths  → freeform solid (FreeFormElement): looks right, schedules, does not flex
// Units on the wire are millimetres; the bridge converts to Revit's internal feet.
import { specSolid, archOutline } from "../author/solids.js";
import { familyCategoryFor } from "./catalogue.js";

const fail = (m, code = "bad_arg") => { throw Object.assign(new Error(m), { code }); };
const XY = { origin: [0, 0, 0], x: [1, 0, 0], y: [0, 1, 0] }; // horizontal sketch plane
const r3 = (v) => Math.round(v * 1000) / 1000;
const ring = (pts) => pts.map((p) => p.map(r3));

const SPEC = { length: "length", mm: "length", number: "number", integer: "integer", text: "text", string: "text", boolean: "yesno", yesno: "yesno", angle: "angle", area: "area", volume: "volume", material: "material" };
/** BIMja parameters ({Name: value} or {Name: {value, scope, spec}}) → family parameters. */
export function familyParameters(params = {}) {
  const out = [];
  for (const [name, raw] of Object.entries(params)) {
    if (!/^[\w .()/-]{1,60}$/.test(name)) fail(`parameter name "${name}": letters, digits, spaces and . ( ) / - only, up to 60 characters`);
    const v = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : { value: raw };
    const spec = SPEC[v.spec || v.unit || ""] || (typeof v.value === "boolean" ? "yesno" : typeof v.value === "number" ? (/(height|width|depth|length|diameter|radius|thickness|offset|size)/i.test(name) ? "length" : "number") : "text");
    out.push({ name, spec, instance: v.scope === "instance", value: v.value ?? null, ...(v.formula ? { formula: String(v.formula).slice(0, 200) } : {}), group: spec === "length" ? "geometry" : "data" });
  }
  return out;
}

function meshOf(part) {
  const s = specSolid(part); return { verts: s.verts.map((v) => v.map(r3)), faces: s.faces.map((f) => f.slice()) };
}
// the solid the bridge uses if Revit refuses the native form (bad profile, self-intersecting sweep)
const fallback = (part) => { try { return { fallback: meshOf(part) }; } catch { return {}; } };
const isFlatPath = (path) => path.every((p) => Math.abs((p[2] || 0) - (path[0][2] || 0)) < 0.5);

/** One BIMja part (already in family coordinates, origin at 0,0,0) → one or more forms. */
export function formsOf(part, { void: isVoid = false } = {}) {
  const sh = part.shape || "extrude";
  const free = (why) => { try { return [{ kind: "freeform", void: isVoid, why, mesh: meshOf(part) }]; } catch (e) { return [{ kind: "unavailable", why: `${why}; geometry could not be meshed here (${e.message})` }]; } };
  if (part.lean_deg) return free("leaning solids have no native family form");
  switch (sh) {
    case "group": return (part.parts || []).flatMap((p) => formsOf({ ...p, base: (p.base || 0) + (part.base || 0) }, { void: isVoid }));
    case "box": {
      const [x0, y0, z0] = part.min, [x1, y1, z1] = part.max;
      return [{ kind: "extrusion", void: isVoid, plane: XY, profile: ring([[x0, y0], [x1, y0], [x1, y1], [x0, y1]]), start: r3(z0), end: r3(z1), box: true }];
    }
    case "extrude": {
      if (part.twist_deg) return free("twisted extrusions have no native family form");
      const base = part.base || 0, top = base + part.height, prof = ring(part.outline);
      if ((part.top_scale ?? 1) === 1 && !part.top_shift) return [{ kind: "extrusion", void: isVoid, plane: XY, profile: prof, start: r3(base), end: r3(top), box: prof.length === 4 && prof.every((p, i) => { const q = prof[(i + 1) % 4]; return p[0] === q[0] || p[1] === q[1]; }) }];
      const n = prof.length, cx = prof.reduce((s, p) => s + p[0], 0) / n, cy = prof.reduce((s, p) => s + p[1], 0) / n, k = part.top_scale ?? 1, [sx, sy] = part.top_shift || [0, 0];
      return [{ kind: "blend", void: isVoid, ...fallback(part), bottom: prof, top: ring(prof.map(([x, y]) => [cx + (x - cx) * k + sx, cy + (y - cy) * k + sy])), base: r3(base), height: r3(part.height) }];
    }
    case "revolve": {
      const [cx, cy] = part.center || [0, 0];
      return [{ kind: "revolution", void: isVoid, ...fallback(part), axis: { origin: [r3(cx), r3(cy), r3(part.base || 0)], dir: [0, 0, 1] }, profile: ring(part.profile), start_deg: 0, end_deg: 360 }];
    }
    case "sweep": {
      const path = part.path.map((p) => [p[0], p[1], (p[2] || 0) + (part.base || 0)].map(r3));
      if (!(path.length === 2 || isFlatPath(path))) return free("sweep paths that rise and turn have no native family form");
      return [{ kind: "sweep", void: isVoid, ...fallback(part), path, closed: !!part.closed, profile: ring(part.profile) }];
    }
    case "opening": {
      const a = ((part.dir_deg || 0) * Math.PI) / 180, d = [Math.cos(a), Math.sin(a), 0], up = [0, 0, 1], [x, y, z] = part.at, t = part.depth / 2, nrm = [-d[1], d[0]];
      return [{ kind: "extrusion", void: true, plane: { origin: [r3(x - nrm[0] * t), r3(y - nrm[1] * t), r3(z + (part.base || 0))], x: d.map(r3), y: up }, profile: ring(archOutline(part.width, part.height, part.arch || "semi")), start: 0, end: r3(part.depth) }];
    }
    case "csg": return free("boolean results come across as one freeform solid");
    default: fail(`unknown geometry shape ${sh}`);
  }
}

const TEMPLATE_FILE = (t) => `Metric ${t}.rft`;
/** The full family plan. types: {"Type name": {Param: value}}; category overrides the one derived from the IFC class. */
export function familyPlan(model, args, cat) {
  const fam = model.data.families?.[args.family] || fail(`no family ${args.family}. Families: ${Object.keys(model.data.families || {}).join(", ") || "none (define one with family)"}`, "no_such_element");
  const category = args.category || familyCategoryFor(fam.ifc_class, cat);
  const c = cat.categories[category] || fail(`unknown Revit category ${category}`, "unknown_category");
  if (!c.loadable) fail(`${c.label} cannot be a loadable family; use a category with a family template (e.g. OST_GenericModel, OST_MechanicalEquipment)`, "invalid_combination");
  const forms = fam.parts.flatMap((p) => formsOf(p));
  if (forms.some((f) => f.kind === "unavailable")) fail(`some geometry could not be prepared: ${forms.find((f) => f.kind === "unavailable").why}. Load the geometry kernel (run attached in the browser) and try again`, "unavailable");
  const parameters = familyParameters(fam.parameters);
  // a family made of one box flexes: Width (x), Depth (y), Height (z) drive reference planes the box is locked to
  const solids = forms.filter((f) => !f.void);
  let flex = null;
  if (args.flex !== false && solids.length === 1 && solids[0].kind === "extrusion" && solids[0].box && !forms.some((f) => f.void)) {
    const xs = solids[0].profile.map((p) => p[0]), ys = solids[0].profile.map((p) => p[1]);
    flex = { width: r3(Math.max(...xs) - Math.min(...xs)), depth: r3(Math.max(...ys) - Math.min(...ys)), height: r3(solids[0].end - solids[0].start), params: { width: "Width", depth: "Depth", height: "Height" } };
    for (const [k, n] of Object.entries(flex.params)) if (!parameters.some((p) => p.name === n)) parameters.push({ name: n, spec: "length", instance: false, value: flex[k], group: "geometry" });
  }
  // classification travels with the family as text parameters (IFC export and COBie read them)
  const text = (name, value) => value && !parameters.some((p) => p.name === name) && parameters.push({ name, spec: "text", instance: false, value: String(value), group: "ifc" });
  text("IfcExportAs", fam.ifc_class); text("Classification.Uniclass.Code", fam.uniclass?.code); text("Classification.Uniclass.Description", fam.uniclass?.title); text("Description", fam.description);
  for (const [pset, props] of Object.entries(fam.psets || {})) for (const [k, v] of Object.entries(props || {})) if (v != null && typeof v !== "object") text(`${pset}.${k}`.slice(0, 60), v);
  const types = Object.entries(args.types || { [args.type_name || fam.name]: {} }).map(([name, values]) => {
    if (!/^[\w .()x×/-]{1,80}$/.test(name)) fail(`type name "${name}" has characters Revit does not allow`);
    for (const k of Object.keys(values || {})) if (!parameters.some((p) => p.name === k)) fail(`type "${name}" sets ${k}, which is not a parameter of ${fam.name}. Parameters: ${parameters.map((p) => p.name).join(", ")}`);
    return { name, values: values || {} };
  });
  const kinds = forms.reduce((o, f) => ((o[f.kind] = (o[f.kind] || 0) + 1), o), {});
  return {
    name: fam.name, category, template: args.template || TEMPLATE_FILE(c.template), parameters, types, forms, flex,
    material: fam.material || null, connectors: (args.connectors || []).map((k) => ({ domain: k.domain, at: k.at, dir: k.dir || [0, 0, 1], size: k.size ?? null, system: k.system || null })),
    report: { forms: kinds, native: forms.filter((f) => f.kind !== "freeform").length, freeform: kinds.freeform || 0, flexes: !!flex, note: kinds.freeform ? "Freeform parts look right and schedule, but do not flex in Revit." : flex ? "Width, Depth and Height flex the family." : "Native forms; dimensions are fixed to the BIMja geometry." },
  };
}

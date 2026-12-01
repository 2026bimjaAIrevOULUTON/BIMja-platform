// BIMja model → Revit bridge operations. Every element keeps its BIMja id, so the bridge updates the same Revit element
// next time (upsert) instead of creating duplicates. Units: mm. The bridge converts to Revit's internal feet.
import { specSolid } from "../author/solids.js";
import { disciplineOf } from "../coord/model-clash.js";
import { IFC_TO_CATEGORY } from "./catalogue.js";
import { familyPlan } from "./family.js";

const r3 = (v) => Math.round(v * 1000) / 1000;
const pts = (a) => a.map((p) => p.map(r3));

/** Operations that bring the BIMja model (or part of it) into Revit, in dependency order. */
export function mapModel(bus, cat, { ids = null, discipline = null } = {}) {
  const m = bus.model, d = m.data, ops = [], skipped = [], want = ids ? new Set(ids) : null;
  const keep = (e) => (!want || want.has(e.id)) && (!discipline || disciplineOf(e) === discipline);
  const lvl = (id) => { const l = m.level(id); return { level: `level:${l.id}`, level_name: l.name, level_elevation: l.elevation }; };

  // 1. levels and grids (everything else hangs off them)
  for (const l of d.levels) ops.push({ op: "upsert", category: "OST_Levels", placement: "level", bimja_id: `level:${l.id}`, name: l.name, elevation: l.elevation });
  if (!discipline || discipline === "S" || discipline === "A") for (const g of d.grids || []) ops.push({ op: "upsert", category: "OST_Grids", placement: "grid", bimja_id: `grid:${g.zone ? `${g.zone}:` : ""}${g.name}`, name: g.name, start: pts([g.a])[0], end: pts([g.b])[0] });

  // 2. families used by the selection, built once each
  const famsUsed = new Set(m.elements.filter((e) => keep(e) && e.kind === "mass" && e.family).map((e) => e.family));
  for (const name of famsUsed) {
    try { ops.push({ op: "build_family", bimja_id: `family:${name}`, plan: familyPlan(m, { family: name }, cat) }); }
    catch (e) { skipped.push({ id: `family:${name}`, why: e.message }); }
  }

  // 3. elements, hosts before the doors and windows they carry
  const order = { wall: 0, floor: 1, roof: 2, mass: 3, door: 4, window: 4, room: 5 };
  for (const e of m.elements.filter(keep).sort((a, b) => (order[a.kind] ?? 9) - (order[b.kind] ?? 9))) {
    const base = { op: "upsert", bimja_id: e.id, name: e.name || e.id, ...(e.mark ? { mark: e.mark } : {}) };
    try {
      if (e.kind === "wall") { const t = m.type("wall", e.type); ops.push({ ...base, category: "OST_Walls", placement: "system_wall", ...lvl(e.level), start: pts([e.a])[0], end: pts([e.b])[0], height: r3(m.wallHeight(e)), type: e.type, type_def: { thickness: t.thickness, layers: t.layers || [], function: t.isExternal ? "exterior" : "interior", structural: !!t.loadBearing } }); }
      else if (e.kind === "floor") { const t = m.type("floor", e.type); ops.push({ ...base, category: "OST_Floors", placement: "system_floor", ...lvl(e.level), boundary: pts(e.boundary), offset: e.offset || 0, type: e.type, type_def: { thickness: t.thickness, material: t.material } }); }
      else if (e.kind === "roof") { const t = m.type("roof", e.type); ops.push({ ...base, category: "OST_Roofs", placement: "footprint_roof", ...lvl(e.level), boundary: pts(e.boundary), overhang: e.overhang || 0, type: e.type, type_def: { thickness: t.thickness, material: t.material } }); }
      else if (e.kind === "door" || e.kind === "window") {
        const t = m.type(e.kind, e.type), host = m.el(e.host), L = m.wallLength(host), u = Math.min(1, Math.max(0, (e.offset || 0) / L));
        const at = [host.a[0] + (host.b[0] - host.a[0]) * u, host.a[1] + (host.b[1] - host.a[1]) * u];
        ops.push({ ...base, category: e.kind === "door" ? "OST_Doors" : "OST_Windows", placement: "wall_hosted", ...lvl(e.level || host.level), host: host.id, at: pts([at])[0], offset: e.offset || 0, type: e.type, type_def: { width: t.width, height: t.height, ...(t.sill != null ? { sill: t.sill } : {}), ...(t.fireRating ? { fire_rating: t.fireRating } : {}) }, ...(e.sill != null ? { sill: e.sill } : t.sill != null ? { sill: t.sill } : {}) });
      }
      else if (e.kind === "room") ops.push({ ...base, category: "OST_Rooms", placement: "room", ...lvl(e.level), at: pts([e.at || centroid(e.boundary)])[0], number: e.number || null, boundary: pts(e.boundary) });
      else if (e.kind === "mass" && e.family && e.at) ops.push({ ...base, category: familyCategory(e, cat), placement: "point", ...lvl(e.level || d.levels[0].id), family: e.family, type: e.family, at: pts([e.at])[0], rotation_deg: e.rot || 0, ifc_class: e.ifc_class, params: elementParams(e) });
      else if (e.kind === "mass") {
        const s = specSolid(e); const category = IFC_TO_CATEGORY[e.ifc_class] || "OST_GenericModel";
        ops.push({ ...base, category: cat.categories[category]?.direct_shape ? category : "OST_GenericModel", placement: "direct_shape", ...lvl(e.level || d.levels[0].id), ifc_class: e.ifc_class, mesh: { verts: s.verts.map((v) => v.map(r3)), faces: s.faces }, params: elementParams(e) });
      }
      else skipped.push({ id: e.id, why: `${e.kind} has no Revit mapping yet` });
    } catch (err) { skipped.push({ id: e.id, why: err.message }); }
  }

  // 4. system connections become logical system links between the two elements (equipment needs connectors in Revit)
  for (const k of d.connections || []) if (!want || (want.has(k.from) && want.has(k.to))) ops.push({ op: "system", bimja_id: `conn:${k.id}`, kind: "logical", medium: k.medium, from: k.from, to: k.to, ...(k.rating ? { rating: k.rating } : {}), ...(k.label ? { label: k.label } : {}) });

  // 5. BIMja drawing sheets become Revit sheets (numbers and names; views are placed with revit_sheet)
  for (const s of bus.extra.docs?.sheets || []) if (!ids) ops.push({ op: "sheet", bimja_id: `sheet:${s.id}`, number: s.number || s.container || s.id, name: s.title || s.name || s.kind || "Sheet" });
  return { ops, skipped };
}

function centroid(b) { const n = b.length; return [b.reduce((s, p) => s + p[0], 0) / n, b.reduce((s, p) => s + p[1], 0) / n]; }
function familyCategory(e, cat) { const fam = e.family; void fam; const c = IFC_TO_CATEGORY[e.ifc_class] || "OST_GenericModel"; return cat.categories[c]?.loadable ? c : "OST_GenericModel"; }
function elementParams(e) {
  const p = {}; if (e.mark) p.Mark = e.mark; if (e.uniclass?.code) { p["Classification.Uniclass.Code"] = e.uniclass.code; p["Classification.Uniclass.Description"] = e.uniclass.title || ""; }
  if (e.ifc_class) p.IfcExportAs = e.ifc_class; if (e.asset?.tag) p["Asset Tag"] = e.asset.tag; return p;
}

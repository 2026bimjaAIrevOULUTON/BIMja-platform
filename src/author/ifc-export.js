// Authored model -> IFC4 (STEP text). Deterministic: GlobalIds are derived from element ids, no clock in geometry.
// Units: metres, m², m³ (so quantity sets read the same everywhere). Writes walls (+ layer sets, openings, doors,
// windows), slabs (floor/roof), spaces, storeys, types, materials, Pset_*Common and Qto_*BaseQuantities,
// and the georeference (IfcMapConversion + IfcProjectedCRS) when the project has a CRS.
import { dist, norm, sub, polygonArea, polygonPerimeter } from "./geom.js";
import { solidOf, specSolid } from "./solids.js";

const B64 = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz_$";
function hash128(s) { // four FNV-1a variants -> 16 bytes
  const out = []; for (let k = 0; k < 4; k++) { let h = 0x811c9dc5 ^ (k * 0x9e3779b1); for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } h ^= h >>> 13; h = Math.imul(h, 0x5bd1e995) >>> 0; h ^= h >>> 15; out.push(h >>> 0); }
  return out;
}
export function ifcGuid(seed) {
  const w = hash128(seed); let n = 0n; for (const x of w) n = (n << 32n) | BigInt(x);
  let s = ""; for (let i = 0; i < 22; i++) { s = B64[Number(n & 63n)] + s; n >>= 6n; } // 128 bits -> 22 chars (first char uses 2 bits)
  return B64[Number(BigInt(B64.indexOf(s[0])) & 3n)] + s.slice(1);
}
const str = (s) => (s == null ? "$" : `'${String(s).replace(/\\/g, "\\\\").replace(/'/g, "''").replace(/[^\x20-\x7e]/g, (c) => `\\X2\\${c.charCodeAt(0).toString(16).toUpperCase().padStart(4, "0")}\\X0\\`)}'`);
const f = (x) => { const v = Math.round(x * 1e6) / 1e6; return Number.isInteger(v) ? `${v}.` : String(v); };
const fx = (x) => { const v = +(+x).toPrecision(15); return Number.isInteger(v) ? `${v}.` : String(v); }; // full precision for georeferencing

export function exportIFC(model, opts = {}) { return model.indexed(() => writeIFC(model, opts)); }
function writeIFC(model, { projectName, geo, site, neutral = false, buildingName, seed, coordinates = "local" }) {
  const L = []; let n = 0; const add = (s) => { L.push(`#${++n}=${s};`); return `#${n}`; };
  const pid = model.data.name || "BIMja project"; const own = neutral ? "Element" : "BIMja";
  // models of one federation share the site and the levels by name, but every file has its own ids for them; elements keep theirs
  const g = (k) => str(ifcGuid(seed && !/^(el|op)\//.test(k) ? `${pid}/${seed}/${k}` : `${pid}/${k}`));
  const m = (mm) => mm / 1000;
  // context, units
  const origin = add("IFCCARTESIANPOINT((0.,0.,0.))"), zDir = add("IFCDIRECTION((0.,0.,1.))"), xDir = add("IFCDIRECTION((1.,0.,0.))");
  const wcs = add(`IFCAXIS2PLACEMENT3D(${origin},${zDir},${xDir})`);
  const tn = geo?.location ? (() => { const o = ((geo.location.orient_deg || 0) * Math.PI) / 180; return add(`IFCDIRECTION((${f(Math.sin(o))},${f(Math.cos(o))}))`); })() : "$"; // true north in project axes
  const ctx = add(`IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.E-05,${wcs},${tn})`);
  const body = add(`IFCGEOMETRICREPRESENTATIONSUBCONTEXT('Body','Model',*,*,*,*,${ctx},$,.MODEL_VIEW.,$)`);
  const units = add(`IFCUNITASSIGNMENT((${add("IFCSIUNIT(*,.LENGTHUNIT.,$,.METRE.)")},${add("IFCSIUNIT(*,.AREAUNIT.,$,.SQUARE_METRE.)")},${add("IFCSIUNIT(*,.VOLUMEUNIT.,$,.CUBIC_METRE.)")},${add("IFCSIUNIT(*,.PLANEANGLEUNIT.,$,.RADIAN.)")}))`);
  const project = add(`IFCPROJECT(${g("project")},$,${str(projectName || pid)},${str(model.data.description || null)},$,$,$,(${ctx}),${units})`);
  // "utm": the site is placed at its eastings, northings and height, for programs that skip IfcMapConversion (Navisworks); shapes keep small numbers
  const utmPlaced = coordinates === "utm" && !!geo?.crs;
  if (geo?.crs) {
    const utm = /^EPSG:32[67]\d\d$/.test(geo.crs) ? +geo.crs.slice(5) : 0;
    const crs = add(`IFCPROJECTEDCRS(${str(geo.crs)},${str(geo.description || null)},${utm ? "'WGS84'" : "$"},$,${utm ? "'UTM'" : "$"},${utm ? str(`${utm % 100}${utm > 32700 ? "S" : "N"}`) : "$"},$)`);
    const a = utmPlaced ? {} : geo.anchor || {}; const rot = ((a.rotation_deg || 0) * Math.PI) / 180;
    add(`IFCMAPCONVERSION(${ctx},${crs},${fx(a.easting || 0)},${fx(a.northing || 0)},${fx(a.height || 0)},${fx(Math.cos(rot))},${fx(Math.sin(rot))},${fx(a.scale || 1)})`);
  }
  const place = (rel, x = 0, y = 0, z = 0, dir = null) => {
    const p = add(`IFCCARTESIANPOINT((${f(x)},${f(y)},${f(z)}))`);
    const ax = add(`IFCAXIS2PLACEMENT3D(${p},${zDir},${dir ? add(`IFCDIRECTION((${f(dir[0])},${f(dir[1])},0.))`) : xDir})`);
    return add(`IFCLOCALPLACEMENT(${rel || "$"},${ax})`);
  };
  const mapPlace = (a) => { const t = ((a.rotation_deg || 0) * Math.PI) / 180, p = add(`IFCCARTESIANPOINT((${fx(a.easting || 0)},${fx(a.northing || 0)},${fx(a.height || 0)}))`); return add(`IFCLOCALPLACEMENT($,${add(`IFCAXIS2PLACEMENT3D(${p},${zDir},${add(`IFCDIRECTION((${fx(Math.cos(t))},${fx(Math.sin(t))},0.))`)})`)})`); };
  const dms = (deg) => { const sg = deg < 0 ? -1 : 1; let a = Math.abs(deg); const d = Math.floor(a); a = (a - d) * 60; const m = Math.floor(a); a = (a - m) * 60; const sec = Math.floor(a); const mic = Math.round((a - sec) * 1e6); return `(${[d, m, sec, mic].map((x) => sg * x).join(",")})`; };
  const sitePl = utmPlaced ? mapPlace(geo.anchor || {}) : place(null), siteRef = add(`IFCSITE(${g("site")},$,'Site',$,$,${sitePl},$,$,.ELEMENT.,${site?.pin ? dms(site.pin.lat) : "$"},${site?.pin ? dms(site.pin.lon) : "$"},${site?.ffl != null ? f(site.ffl) : "$"},$,$)`);
  const bldPl = place(sitePl), bld = add(`IFCBUILDING(${g("building")},$,${str(buildingName || pid)},$,$,${bldPl},$,$,.ELEMENT.,$,$,$)`);
  add(`IFCRELAGGREGATES(${g("agg-project")},$,$,$,${project},(${siteRef}))`);
  add(`IFCRELAGGREGATES(${g("agg-site")},$,$,$,${siteRef},(${bld}))`);
  const storeys = {}; for (const lv of model.data.levels) {
    const pl = place(bldPl, 0, 0, m(lv.elevation));
    storeys[lv.id] = { ref: add(`IFCBUILDINGSTOREY(${g(`storey/${lv.id}`)},$,${str(lv.name)},$,$,${pl},$,$,.ELEMENT.,${f(m(lv.elevation))})`), pl, contained: [], spaces: [] };
  }
  add(`IFCRELAGGREGATES(${g("agg-building")},$,$,$,${bld},(${Object.values(storeys).map((s) => s.ref).join(",")}))`);

  let lastRep = null; const layerReps = {}; // CAD layers: IfcPresentationLayerAssignment per layer name
  const shape = (items, kind = "SweptSolid") => { lastRep = add(`IFCSHAPEREPRESENTATION(${body},'Body',${str(kind)},(${items.join(",")}))`); return add(`IFCPRODUCTDEFINITIONSHAPE($,$,(${lastRep}))`); };
  const rectSolid = (cx, cy, xd, yd, h, z0 = 0) => {
    const c2 = add(`IFCAXIS2PLACEMENT2D(${add(`IFCCARTESIANPOINT((${f(cx)},${f(cy)}))`)},$)`);
    const prof = add(`IFCRECTANGLEPROFILEDEF(.AREA.,$,${c2},${f(xd)},${f(yd)})`);
    const pos = add(`IFCAXIS2PLACEMENT3D(${add(`IFCCARTESIANPOINT((0.,0.,${f(z0)}))`)},$,$)`);
    return add(`IFCEXTRUDEDAREASOLID(${prof},${pos},${zDir},${f(h)})`);
  };
  const polySolid = (pts, h, z0 = 0, holes = []) => {
    const ps = pts.map((p) => add(`IFCCARTESIANPOINT((${f(m(p[0]))},${f(m(p[1]))}))`));
    const inner = holes.map((q) => { const r = q.map((p) => add(`IFCCARTESIANPOINT((${f(m(p[0]))},${f(m(p[1]))}))`)); return add(`IFCPOLYLINE((${[...r, r[0]].join(",")}))`); });
    const prof = add(`${inner.length ? "IFCARBITRARYPROFILEDEFWITHVOIDS" : "IFCARBITRARYCLOSEDPROFILEDEF"}(.AREA.,$,${add(`IFCPOLYLINE((${[...ps, ps[0]].join(",")}))`)}${inner.length ? `,(${inner.join(",")})` : ""})`);
    const pos = add(`IFCAXIS2PLACEMENT3D(${add(`IFCCARTESIANPOINT((0.,0.,${f(z0)}))`)},$,$)`);
    return add(`IFCEXTRUDEDAREASOLID(${prof},${pos},${zDir},${f(h)})`);
  };
  // materials (shared by name)
  const matRef = {}; const material = (name) => (matRef[name] ||= add(`IFCMATERIAL(${str(name)},$,$)`));
  const assocMat = {}; const associate = (key, matRefId, objs) => { (assocMat[key] ||= { mat: matRefId, objs: [] }).objs.push(...objs); };
  const psets = []; const pset = (owner, name, props) => psets.push({ owner, name, props }); const classRefs = {};
  const qtos = []; const qto = (owner, name, qs) => qtos.push({ owner, name, qs });
  const typeRefs = {}; const typeOf = {}; // kind/name -> ref ; ref -> [objects]
  const typeRef = (kind, name, ifcType, extra = "") => {
    const k = `${kind}/${name}`; if (typeRefs[k]) return typeRefs[k];
    const r = add(`${ifcType}(${g(`type/${k}`)},$,${str(name)},$,$,$,$,$,$${extra})`); typeRefs[k] = r; typeOf[r] = [];
    const t = kind.startsWith("mass/") ? {} : model.type(kind, name);
    if (kind === "wall" && (t.layers?.length || t.material)) { const layers = (t.layers?.length ? t.layers : [{ material: t.material, thickness: t.thickness }]).map((ly) => add(`IFCMATERIALLAYER(${material(ly.material)},${f(m(ly.thickness))},$,${str(ly.material)},$,$,$)`)); associate(`ls/${name}`, add(`IFCMATERIALLAYERSET((${layers.join(",")}),${str(name)},$)`), [r]); }
    else if (t.material) associate(`m/${t.material}`, material(t.material), [r]);
    return r;
  };
  // colour: one surface style per colour, on every solid of the element (Revit, Navisworks and viewers read it from here)
  const styles = {}; const paint = (items, hex, glass) => { if (!hex) return; const k = `${hex}/${!!glass}`; const st = (styles[k] ||= (() => { const c = add(`IFCCOLOURRGB($,${[1, 3, 5].map((i) => f(parseInt(hex.slice(i, i + 2), 16) / 255)).join(",")})`);
    return add(`IFCSURFACESTYLE(${str(hex)},.BOTH.,(${add(`IFCSURFACESTYLERENDERING(${c},${glass ? "0.5" : "0."},$,$,$,$,$,$,.NOTDEFINED.)`)}))`); })()); for (const it of items) add(`IFCSTYLEDITEM(${it},(${st}),$)`); };
  // a solid as IFC reads best: a straight extrusion stays an extrusion (it cuts in plan), a large mesh is a face set, the rest a B-rep
  const plain = (e) => !e.lean_deg && (((e.shape || "extrude") === "extrude" && !e.twist_deg && (e.top_scale ?? 1) === 1 && !(e.top_shift?.[0] || e.top_shift?.[1])) || e.shape === "box");
  const extrusion = (e) => { const o = e.shape === "box" ? { outline: [[e.min[0], e.min[1]], [e.max[0], e.min[1]], [e.max[0], e.max[1]], [e.min[0], e.max[1]]], base: e.min[2], height: e.max[2] - e.min[2] } : e; return polySolid(polygonArea(o.outline) < 0 ? [...o.outline].reverse() : o.outline, m(o.height), m(o.base || 0), o.holes || []); };
  const faceSet = (sol) => add(`IFCTRIANGULATEDFACESET(${add(`IFCCARTESIANPOINTLIST3D((${sol.verts.map((v) => `(${f(m(v[0]))},${f(m(v[1]))},${f(m(v[2]))})`).join(",")}))`)},$,.T.,(${sol.faces.map((fc) => `(${fc.map((i) => i + 1).join(",")})`).join(",")}),$)`);
  const brepOf = (sol) => { const pts = sol.verts.map((v) => add(`IFCCARTESIANPOINT((${f(m(v[0]))},${f(m(v[1]))},${f(m(v[2]))}))`));
    const fcs = sol.faces.map((fc) => add(`IFCFACE((${add(`IFCFACEOUTERBOUND(${add(`IFCPOLYLOOP((${fc.map((i) => pts[i]).join(",")}))`)},.T.)`)}))`)); return add(`IFCFACETEDBREP(${add(`IFCCLOSEDSHELL((${fcs.join(",")}))`)})`); };
  const body3d = (e, sol) => { if (plain(e)) return [[extrusion(e)], "SweptSolid"]; const parts = e.shape === "group" && !e.lean_deg; if (parts && e.parts?.length && e.parts.every(plain)) return [e.parts.map(extrusion), "SweptSolid"];
    if (e.shape === "mesh" && sol.faces.every((x) => x.length === 3)) return [[faceSet(sol)], "Tessellation"]; if (parts) return [e.parts.map((p) => brepOf(specSolid(p))), "Brep"]; return [[brepOf(sol)], "Brep"]; };
  const bool = (b) => `IFCBOOLEAN(${b ? ".T." : ".F."})`;

  for (const w of model.elements.filter((e) => e.kind === "wall")) {
    const t = model.type("wall", w.type), H = model.wallHeight(w), dir = norm(sub(w.b, w.a)), Lw = dist(w.a, w.b);
    const { ea, eb } = model.wallExtents(w); const st = storeys[w.level];
    const pl = place(st.pl, m(w.a[0]), m(w.a[1]), 0, dir);
    const solid = rectSolid(m((Lw + eb - ea) / 2), 0, m(Lw + ea + eb), m(t.thickness), m(H));
    const wall = add(`IFCWALL(${g(`el/${w.id}`)},$,${str(w.name || w.id)},$,$,${pl},${shape([solid])},${str(w.id)},.STANDARD.)`);
    st.contained.push(wall); typeOf[typeRef("wall", w.type, "IFCWALLTYPE", ",.STANDARD.")].push(wall);
    pset(wall, "Pset_WallCommon", [["Reference", `IFCIDENTIFIER(${str(w.type)})`], ["IsExternal", bool(t.isExternal)], ["LoadBearing", bool(t.loadBearing)]]);
    let openArea = 0;
    for (const o of model.hosted(w.id)) {
      const sp = model.openingSpan(o); openArea += (sp.width * sp.height) / 1e6;
      const opl = place(pl, m(sp.from), 0, m(sp.sill));
      const op = add(`IFCOPENINGELEMENT(${g(`op/${o.id}`)},$,${str(`Opening ${o.mark}`)},$,$,${opl},${shape([rectSolid(m(sp.width / 2), 0, m(sp.width), m(t.thickness + 20), m(sp.height))])},$,.OPENING.)`);
      add(`IFCRELVOIDSELEMENT(${g(`void/${o.id}`)},$,$,$,${wall},${op})`);
      const ot = model.type(o.kind, o.type);
      const fpl = place(opl, 0, 0, 0);
      const panel = shape([rectSolid(m(sp.width / 2), 0, m(sp.width), m(o.kind === "door" ? 50 : 30), m(sp.height))]);
      const el = o.kind === "door"
        ? add(`IFCDOOR(${g(`el/${o.id}`)},$,${str(o.name || o.mark)},$,$,${fpl},${panel},${str(o.mark)},${f(m(sp.height))},${f(m(sp.width))},.DOOR.,.${ot.operation || "SINGLE_SWING_LEFT"}.,$)`)
        : add(`IFCWINDOW(${g(`el/${o.id}`)},$,${str(o.name || o.mark)},$,$,${fpl},${panel},${str(o.mark)},${f(m(sp.height))},${f(m(sp.width))},.WINDOW.,.SINGLE_PANEL.,$)`);
      add(`IFCRELFILLSELEMENT(${g(`fill/${o.id}`)},$,$,$,${op},${el})`);
      st.contained.push(el);
      typeOf[o.kind === "door" ? typeRef("door", o.type, "IFCDOORTYPE", `,.DOOR.,.${ot.operation || "SINGLE_SWING_LEFT"}.,.F.,$`) : typeRef("window", o.type, "IFCWINDOWTYPE", ",.WINDOW.,.SINGLE_PANEL.,.F.,$")].push(el);
      if (o.kind === "door") pset(el, "Pset_DoorCommon", [["Reference", `IFCIDENTIFIER(${str(o.type)})`], ...(ot.fireRating ? [["FireRating", `IFCLABEL(${str(ot.fireRating)})`]] : []), ["IsExternal", bool(t.isExternal)]]); // never invent data the model doesn't have
      else pset(el, "Pset_WindowCommon", [["Reference", `IFCIDENTIFIER(${str(o.type)})`], ["IsExternal", bool(t.isExternal)]]);
      qto(el, o.kind === "door" ? "Qto_DoorBaseQuantities" : "Qto_WindowBaseQuantities", [["Width", "LENGTH", m(sp.width)], ["Height", "LENGTH", m(sp.height)], ["Area", "AREA", (sp.width * sp.height) / 1e6]]);
    }
    const Lb = Lw + ea + eb, gross = (Lb * H) / 1e6; // quantities follow the built geometry (after joins)
    qto(wall, "Qto_WallBaseQuantities", [["Length", "LENGTH", m(Lb)], ["Height", "LENGTH", m(H)], ["Width", "LENGTH", m(t.thickness)], ["GrossSideArea", "AREA", gross], ["NetSideArea", "AREA", gross - openArea], ["NetVolume", "VOLUME", (gross - openArea) * m(t.thickness)]]);
  }
  for (const s of model.elements.filter((e) => e.kind === "floor" || e.kind === "roof")) {
    const t = model.type(s.kind, s.type), st = storeys[s.level], A = Math.abs(polygonArea(s.boundary)) / 1e6, P = polygonPerimeter(s.boundary) / 1000;
    const top = s.kind === "floor" ? m(s.offset || 0) : m(t.thickness);
    const b = s.kind === "roof" && s.overhang ? s.boundary : s.boundary; // overhang is shown in 3D; IFC keeps the outline (documented loss)
    const slab = add(`IFCSLAB(${g(`el/${s.id}`)},$,${str(s.name || s.id)},$,$,${place(st.pl)},${shape([polySolid(b, m(t.thickness), top - m(t.thickness))])},${str(s.id)},.${s.kind === "roof" ? "ROOF" : "FLOOR"}.)`);
    st.contained.push(slab); typeOf[typeRef(s.kind, s.type, "IFCSLABTYPE", `,.${s.kind === "roof" ? "ROOF" : "FLOOR"}.`)].push(slab);
    pset(slab, "Pset_SlabCommon", [["Reference", `IFCIDENTIFIER(${str(s.type)})`], ["IsExternal", bool(s.kind === "roof")], ["LoadBearing", bool(true)]]);
    qto(slab, "Qto_SlabBaseQuantities", [["Width", "LENGTH", m(t.thickness)], ["Perimeter", "LENGTH", P], ["NetArea", "AREA", A], ["NetVolume", "VOLUME", A * m(t.thickness)]]);
  }
  for (const e of model.elements.filter((x) => x.kind === "mass")) { // free-form solids -> IfcFacetedBrep
    const st = storeys[e.level]; const sol = solidOf(e);
    const [items, kind] = body3d(e, sol); paint(items, e.color, e.material === "Glass");
    const cls = e.ifc_class || "IfcBuildingElementProxy", door = cls === "IfcDoor"; const wide = Math.max(sol.xmax - sol.xmin, sol.ymax - sol.ymin);
    const el = add(`${cls.toUpperCase()}(${g(`el/${e.id}`)},$,${str(e.name || e.id)},$,${str(e.type_name || null)},${place(st.pl)},${shape(items, kind)},${str(e.mark || e.id)},${door ? `${f(m(sol.zmax - sol.zmin))},${f(m(Math.hypot(sol.xmax - sol.xmin, sol.ymax - sol.ymin) || wide))},.DOOR.,.NOTDEFINED.,$` : "$"})`);
    st.contained.push(el);
    if (e.layer) (layerReps[e.layer] ||= []).push(lastRep);
    if (e.params) pset(el, `${own}_Parameters`, Object.entries(e.params).map(([k, v]) => [k, typeof v === "boolean" ? bool(v) : typeof v === "number" ? `IFCREAL(${f(v)})` : `IFCLABEL(${str(v)})`]));
    if (e.layer || e.discipline || e.system) pset(el, `${own}_Coordination`, [...(e.discipline ? [["Discipline", `IFCLABEL(${str(e.discipline)})`]] : []), ...(e.layer ? [["Layer", `IFCLABEL(${str(e.layer)})`]] : []), ...(e.system ? [["System", `IFCLABEL(${str(e.system)})`]] : [])]);
    if (e.material) associate(`m/${e.material}`, material(e.material), [el]);
    if (e.family) { const fam = model.data.families?.[e.family] || {}; pset(el, `${own}_Family`, [["Family", `IFCLABEL(${str(e.family)})`], ...Object.entries(fam.parameters || {}).map(([k, v]) => [k, typeof v === "number" ? `IFCREAL(${f(v)})` : `IFCLABEL(${str(String(v))})`])]);
      for (const [pn, props] of Object.entries(fam.psets || {})) pset(el, pn, Object.entries(props).map(([k, v]) => [k, typeof v === "boolean" ? bool(v) : typeof v === "number" ? `IFCREAL(${f(v)})` : `IFCLABEL(${str(String(v))})`])); }
    if (e.mark) pset(el, "Pset_BuildingElementProxyCommon", [["Reference", `IFCIDENTIFIER(${str(e.mark)})`]]);
    // a family or a named type gives the solid an IfcTypeObject (COBie Type), e.g. IfcPipeSegmentType "Steel pipe DN200"
    const tn = e.family || e.type_name; if (tn) typeOf[typeRef(`mass/${cls}`, tn, `${cls.toUpperCase()}TYPE`, cls === "IfcFurniture" ? ",.NOTDEFINED.,.NOTDEFINED." : door ? ",.DOOR.,.NOTDEFINED.,.F.,$" : ",.NOTDEFINED.")].push(el);
    if (cls === "IfcWall" && e.params && ("IsExternal" in e.params || "LoadBearing" in e.params)) pset(el, "Pset_WallCommon", [...(tn ? [["Reference", `IFCIDENTIFIER(${str(tn)})`]] : []), ["IsExternal", bool(!!e.params.IsExternal)], ["LoadBearing", bool(!!e.params.LoadBearing)]]);
    if (e.uniclass) (classRefs[e.uniclass.code] ||= { title: e.uniclass.title, objs: [] }).objs.push(el);
    const qn = cls === "IfcBuildingElementProxy" ? "Qto_BuildingElementProxyQuantities" : `Qto_${cls.slice(3)}BaseQuantities`;
    qto(el, qn, [["Height", "LENGTH", m(sol.zmax - sol.zmin)], ["NetSurfaceArea", "AREA", sol.area / 1e6], ["NetVolume", "VOLUME", sol.volume / 1e9]]);
  }
  for (const r of model.elements.filter((e) => e.kind === "room")) {
    const st = storeys[r.level]; const up = model.levelAbove(r.level); const H = up ? up.elevation - model.level(r.level).elevation : 3000;
    const A = Math.abs(polygonArea(r.boundary)) / 1e6, P = polygonPerimeter(r.boundary) / 1000;
    const sp = add(`IFCSPACE(${g(`el/${r.id}`)},$,${str(r.number)},$,$,${place(st.pl)},${shape([polySolid(r.boundary, m(H))])},${str(r.name)},.ELEMENT.,.SPACE.,$)`);
    st.spaces.push(sp);
    qto(sp, "Qto_SpaceBaseQuantities", [["Height", "LENGTH", m(H)], ["NetPerimeter", "LENGTH", P], ["NetFloorArea", "AREA", A], ["GrossFloorArea", "AREA", A], ["NetVolume", "VOLUME", A * m(H)]]);
  }
  if (Object.keys(classRefs).length) { const cls = add(`IFCCLASSIFICATION('NBS','2015',$,'Uniclass 2015',$,'https://uniclass.thenbs.com',$)`);
    for (const [code, r] of Object.entries(classRefs)) { const ref = add(`IFCCLASSIFICATIONREFERENCE(${str(`https://uniclass.thenbs.com/taxon/${code.toLowerCase().replace(/_/g, "-")}`)},${str(code)},${str(r.title)},${cls},$,$)`); add(`IFCRELASSOCIATESCLASSIFICATION(${g(`class/${code}`)},$,$,$,(${r.objs.join(",")}),${ref})`); } }
  for (const [ln, reps] of Object.entries(layerReps).sort()) add(`IFCPRESENTATIONLAYERASSIGNMENT(${str(ln)},$,(${reps.join(",")}),${str(ln)})`);
  // terrain: existing and proposed ground as tessellated surfaces (IFC4 IfcTriangulatedFaceSet), on the site
  const siteEls = [];
  for (const [k, T] of [["existing", site?.existing], ["proposed", site?.proposed]]) {
    if (!T?.length) continue; const idx = new Map(), coords = [], tri = [];
    for (let i = 0; i < T.length; i += 3) { const key = `${T[i].toFixed(3)},${T[i + 1].toFixed(3)},${T[i + 2].toFixed(3)}`; let j = idx.get(key); if (!j) { coords.push(`(${f(T[i])},${f(T[i + 1])},${f(T[i + 2])})`); j = coords.length; idx.set(key, j); } tri.push(j); }
    const faces = []; for (let i = 0; i < tri.length; i += 3) faces.push(`(${tri[i]},${tri[i + 1]},${tri[i + 2]})`);
    const fs = add(`IFCTRIANGULATEDFACESET(${add(`IFCCARTESIANPOINTLIST3D((${coords.join(",")}))`)},$,.F.,(${faces.join(",")}),$)`);
    const el = add(`IFCGEOGRAPHICELEMENT(${g(`terrain/${k}`)},$,${str(k === "existing" ? "Existing ground (survey)" : "Proposed ground (graded)")},$,$,${place(sitePl)},${shape([fs], "Tessellation")},$,.TERRAIN.)`);
    siteEls.push(el);
  }
  if (siteEls.length) add(`IFCRELCONTAINEDINSPATIALSTRUCTURE(${g("contain/site")},$,$,$,(${siteEls.join(",")}),${siteRef})`);
  // grids: lines of one direction are the U axes, all others the V axes; a grid needs both, and one is written per zone
  if (model.elements.some((e) => e.kind === "wall" || /^Ifc(Column|Beam|Wall|CurtainWall)$/.test(e.ifc_class || ""))) for (const zone of new Set((model.data.grids || []).map((x) => x.zone || ""))) {
    const lines = model.data.grids.filter((x) => (x.zone || "") === zone), dir = (x) => norm(sub(x.b, x.a)), d0 = dir(lines[0]);
    const axis = (x) => add(`IFCGRIDAXIS(${str(x.name)},${add(`IFCPOLYLINE((${[x.a, x.b].map((p) => add(`IFCCARTESIANPOINT((${f(m(p[0]))},${f(m(p[1]))}))`)).join(",")}))`)},.T.)`);
    const U = [], V = []; for (const x of lines) { const d = dir(x); (Math.abs(d[0] * d0[1] - d[1] * d0[0]) < 0.02 ? U : V).push(axis(x)); } if (!U.length || !V.length) continue;
    const curves = [...U, ...V].map((r) => L[+r.slice(1) - 1].match(/IFCGRIDAXIS\('(?:[^']|'')*',(#\d+)/)[1]); const foot = add(`IFCSHAPEREPRESENTATION(${add(`IFCGEOMETRICREPRESENTATIONSUBCONTEXT('FootPrint','Model',*,*,*,*,${ctx},$,.PLAN_VIEW.,$)`)},'FootPrint','GeometricCurveSet',(${add(`IFCGEOMETRICCURVESET((${curves.join(",")}))`)}))`);
    const low = Object.values(storeys)[0]; low.contained.push(add(`IFCGRID(${g(`grid/${zone}`)},$,${str(zone ? `Grid ${zone}` : "Grid")},$,$,${place(low.pl)},${add(`IFCPRODUCTDEFINITIONSHAPE($,$,(${foot}))`)},(${U.join(",")}),(${V.join(",")}),$,$)`)); }
  // relationships
  for (const [lid, st] of Object.entries(storeys)) {
    if (st.contained.length) add(`IFCRELCONTAINEDINSPATIALSTRUCTURE(${g(`contain/${lid}`)},$,$,$,(${st.contained.join(",")}),${st.ref})`);
    if (st.spaces.length) add(`IFCRELAGGREGATES(${g(`spaces/${lid}`)},$,$,$,${st.ref},(${st.spaces.join(",")}))`);
  }
  for (const [tref, objs] of Object.entries(typeOf)) if (objs.length) add(`IFCRELDEFINESBYTYPE(${g(`deftype/${tref}`)},$,$,$,(${objs.join(",")}),${tref})`);
  for (const [k, a] of Object.entries(assocMat)) add(`IFCRELASSOCIATESMATERIAL(${g(`mat/${k}`)},$,$,$,(${a.objs.join(",")}),${a.mat})`);
  psets.forEach((p, i) => {
    const props = p.props.map(([name, val]) => add(`IFCPROPERTYSINGLEVALUE(${str(name)},$,${val},$)`));
    const ps = add(`IFCPROPERTYSET(${g(`pset/${i}/${p.owner}`)},$,${str(p.name)},$,(${props.join(",")}))`);
    add(`IFCRELDEFINESBYPROPERTIES(${g(`defpset/${i}/${p.owner}`)},$,$,$,(${p.owner}),${ps})`);
  });
  qtos.forEach((q, i) => {
    const qs = q.qs.map(([name, kind, v]) => add(kind === "LENGTH" ? `IFCQUANTITYLENGTH(${str(name)},$,$,${f(v)},$)` : kind === "AREA" ? `IFCQUANTITYAREA(${str(name)},$,$,${f(v)},$)` : `IFCQUANTITYVOLUME(${str(name)},$,$,${f(v)},$)`));
    const eq = add(`IFCELEMENTQUANTITY(${g(`qto/${i}/${q.owner}`)},$,${str(q.name)},$,$,(${qs.join(",")}))`);
    add(`IFCRELDEFINESBYPROPERTIES(${g(`defqto/${i}/${q.owner}`)},$,$,$,(${q.owner}),${eq})`);
  });
  const header = ["ISO-10303-21;", "HEADER;", "FILE_DESCRIPTION(('ViewDefinition [ReferenceView_V1.2]'),'2;1');",
    `FILE_NAME(${str(`${projectName || pid}.ifc`)},'1970-01-01T00:00:00',(''),(${neutral ? "''" : "'BIMja'"}),${neutral ? "'','',''" : "'BIMja','BIMja 0.4',''"});`, "FILE_SCHEMA(('IFC4'));", "ENDSEC;", "DATA;"];
  return [...header, ...L, "ENDSEC;", "END-ISO-10303-21;", ""].join("\n");
}

/** Documented export losses (the round-trip gate checks everything else). */
export const EXPORT_LOSSES = [
  "Roof overhang is drawn in 3D but the IFC roof slab follows the wall outline.",
  "Wall joins are written as overlapping extrusions at corners (no IfcRelConnectsPathElements yet).",
  "Wall layers are written as a material layer set on the wall type (no per-layer geometry).",
  "Masses and revolved solids that are not straight extrusions are written as faceted B-reps or triangulated face sets, so curved surfaces are faceted.",
];

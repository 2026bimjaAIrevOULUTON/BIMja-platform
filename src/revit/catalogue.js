// Revit capability as combinations: category × placement type × parameter scope × operation.
// The seed below covers the categories BIMja delivers today. When the Revit add-in connects it scans the Revit API by
// reflection (BuiltInCategory, Element.Create methods, NewFamilyInstance overloads) and sends its own catalogue, which is
// merged over this one (catalogueFrom). Every revit_* command validates against the merged catalogue, so an agent gets a
// typed refusal (invalid_combination, invalid_host, unknown_category) before anything is sent to Revit.

/** How an element gets into Revit, with the exact API route the bridge uses. */
export const PLACEMENTS = {
  level: { route: "Level.Create(doc, elevation)", needs: ["elevation"] },
  grid: { route: "Grid.Create(doc, Line)", needs: ["start", "end"] },
  system_wall: { route: "Wall.Create(doc, Curve, wallTypeId, levelId, height, offset, flip, structural)", needs: ["start", "end", "level"] },
  system_floor: { route: "Floor.Create(doc, IList<CurveLoop>, floorTypeId, levelId)", needs: ["boundary", "level"] },
  system_ceiling: { route: "Ceiling.Create(doc, IList<CurveLoop>, ceilingTypeId, levelId)", needs: ["boundary", "level"] },
  footprint_roof: { route: "doc.Create.NewFootPrintRoof(CurveArray, level, roofType, out ModelCurveArray)", needs: ["boundary", "level"] },
  room: { route: "doc.Create.NewRoom(level, UV)", needs: ["at", "level"] },
  space: { route: "doc.Create.NewSpace(level, UV)", needs: ["at", "level"] },
  mep_curve: { route: "Duct.Create / Pipe.Create / CableTray.Create / Conduit.Create(doc, systemTypeId, typeId, levelId, start, end)", needs: ["start", "end", "level"] },
  point: { route: "doc.Create.NewFamilyInstance(XYZ, FamilySymbol, Level, StructuralType.NonStructural)", needs: ["at", "family"] },
  structural_column: { route: "doc.Create.NewFamilyInstance(XYZ, FamilySymbol, Level, StructuralType.Column)", needs: ["at", "family", "level"] },
  line: { route: "doc.Create.NewFamilyInstance(Curve, FamilySymbol, Level, StructuralType.Beam)", needs: ["start", "end", "family", "level"] },
  wall_hosted: { route: "doc.Create.NewFamilyInstance(XYZ, FamilySymbol, hostWall, Level, StructuralType.NonStructural)", needs: ["host", "family"] },
  face_hosted: { route: "doc.Create.NewFamilyInstance(Reference face, XYZ, XYZ refDir, FamilySymbol)", needs: ["host", "at", "family"] },
  direct_shape: { route: "DirectShape.CreateElement(doc, categoryId) + TessellatedShapeBuilder", needs: ["mesh"] },
  view_specific: { route: "doc.Create.NewFamilyInstance(XYZ, FamilySymbol, View)", needs: ["at", "family", "view"] },
  annotation: { route: "IndependentTag.Create(doc, viewId, Reference, addLeader, TagMode, TagOrientation, XYZ)", needs: ["host", "view"] },
};

// key: BuiltInCategory name → label, discipline (ISO 19650 role code), placements allowed, and whether it can be a
// loadable family (so revit_family_build can make one) and a DirectShape.
const C = (label, discipline, placements, o = {}) => ({ label, discipline, placements, loadable: false, direct_shape: true, ...o });
export const CATEGORIES = {
  OST_Levels: C("Levels", "A", ["level"], { direct_shape: false }),
  OST_Grids: C("Grids", "S", ["grid"], { direct_shape: false }),
  OST_Walls: C("Walls", "A", ["system_wall", "direct_shape"]),
  OST_Floors: C("Floors", "A", ["system_floor", "direct_shape"]),
  OST_Ceilings: C("Ceilings", "A", ["system_ceiling", "direct_shape"]),
  OST_Roofs: C("Roofs", "A", ["footprint_roof", "direct_shape"]),
  OST_Rooms: C("Rooms", "A", ["room"], { direct_shape: false }),
  OST_MEPSpaces: C("Spaces", "M", ["space"], { direct_shape: false }),
  OST_Doors: C("Doors", "A", ["wall_hosted"], { loadable: true, template: "Door", direct_shape: false }),
  OST_Windows: C("Windows", "A", ["wall_hosted"], { loadable: true, template: "Window", direct_shape: false }),
  OST_GenericModel: C("Generic Models", "A", ["point", "face_hosted", "wall_hosted", "direct_shape"], { loadable: true, template: "Generic Model" }),
  OST_Furniture: C("Furniture", "A", ["point", "direct_shape"], { loadable: true, template: "Furniture" }),
  OST_Casework: C("Casework", "A", ["point", "wall_hosted", "direct_shape"], { loadable: true, template: "Casework" }),
  OST_SpecialityEquipment: C("Specialty Equipment", "A", ["point", "face_hosted", "direct_shape"], { loadable: true, template: "Specialty Equipment" }),
  OST_Planting: C("Planting", "L", ["point", "direct_shape"], { loadable: true, template: "Planting" }),
  OST_Site: C("Site", "L", ["point", "direct_shape"], { loadable: true, template: "Site" }),
  OST_Parking: C("Parking", "L", ["point", "direct_shape"], { loadable: true, template: "Parking" }),
  OST_Stairs: C("Stairs", "A", ["direct_shape"]),
  OST_StairsRailing: C("Railings", "A", ["direct_shape"]),
  OST_Ramps: C("Ramps", "A", ["direct_shape"]),
  OST_CurtainWallPanels: C("Curtain Panels", "A", ["direct_shape"]),
  OST_Columns: C("Columns", "A", ["point", "direct_shape"], { loadable: true, template: "Column" }),
  OST_StructuralColumns: C("Structural Columns", "S", ["structural_column", "direct_shape"], { loadable: true, template: "Structural Column" }),
  OST_StructuralFraming: C("Structural Framing", "S", ["line", "direct_shape"], { loadable: true, template: "Structural Framing - Beams and Braces" }),
  OST_StructuralFoundation: C("Structural Foundations", "S", ["point", "direct_shape"], { loadable: true, template: "Structural Foundation" }),
  OST_DuctCurves: C("Ducts", "M", ["mep_curve", "direct_shape"]),
  OST_DuctFitting: C("Duct Fittings", "M", ["point"], { loadable: true, template: "Duct Elbow" }),
  OST_DuctAccessory: C("Duct Accessories", "M", ["point", "direct_shape"], { loadable: true, template: "Duct Accessory" }),
  OST_DuctTerminal: C("Air Terminals", "M", ["point", "face_hosted", "direct_shape"], { loadable: true, template: "Air Terminal" }),
  OST_MechanicalEquipment: C("Mechanical Equipment", "M", ["point", "face_hosted", "direct_shape"], { loadable: true, template: "Mechanical Equipment" }),
  OST_PipeCurves: C("Pipes", "P", ["mep_curve", "direct_shape"]),
  OST_PipeFitting: C("Pipe Fittings", "P", ["point"], { loadable: true, template: "Pipe Fitting" }),
  OST_PipeAccessory: C("Pipe Accessories", "P", ["point", "direct_shape"], { loadable: true, template: "Pipe Accessory" }),
  OST_PlumbingFixtures: C("Plumbing Fixtures", "P", ["point", "wall_hosted", "face_hosted", "direct_shape"], { loadable: true, template: "Plumbing Fixture" }),
  OST_Sprinklers: C("Sprinklers", "F", ["point", "face_hosted"], { loadable: true, template: "Sprinkler" }),
  OST_FireAlarmDevices: C("Fire Alarm Devices", "F", ["point", "face_hosted"], { loadable: true, template: "Fire Alarm Device" }),
  OST_CableTray: C("Cable Trays", "E", ["mep_curve", "direct_shape"]),
  OST_Conduit: C("Conduits", "E", ["mep_curve"]),
  OST_ElectricalEquipment: C("Electrical Equipment", "E", ["point", "face_hosted", "direct_shape"], { loadable: true, template: "Electrical Equipment" }),
  OST_ElectricalFixtures: C("Electrical Fixtures", "E", ["point", "face_hosted", "wall_hosted"], { loadable: true, template: "Electrical Fixture" }),
  OST_LightingFixtures: C("Lighting Fixtures", "E", ["point", "face_hosted"], { loadable: true, template: "Lighting Fixture" }),
  OST_DataDevices: C("Data Devices", "E", ["point", "face_hosted", "wall_hosted"], { loadable: true, template: "Data Device" }),
  OST_Topography: C("Topography", "C", ["direct_shape"]),
  OST_Roads: C("Roads", "C", ["direct_shape"]),
  OST_DetailComponents: C("Detail Items", "A", ["view_specific"], { loadable: true, template: "Detail Item", direct_shape: false }),
  OST_GenericAnnotation: C("Generic Annotations", "A", ["view_specific"], { loadable: true, template: "Generic Annotation", direct_shape: false }),
  OST_DoorTags: C("Door Tags", "A", ["annotation"], { direct_shape: false }),
  OST_WindowTags: C("Window Tags", "A", ["annotation"], { direct_shape: false }),
  OST_RoomTags: C("Room Tags", "A", ["annotation"], { direct_shape: false }),
};

/** Parameter scopes and the API that reads or writes each. */
export const SCOPES = {
  instance: { route: "element.LookupParameter(name).Set(value)", on: "element" },
  type: { route: "element.GetTypeId() → ElementType.LookupParameter(name).Set(value)", on: "element" },
  builtin: { route: "element.get_Parameter(BuiltInParameter.X).Set(value)", on: "element" },
  shared: { route: "SharedParameterElement + doc.ParameterBindings.Insert(definition, InstanceBinding|TypeBinding(categories), group)", on: "binding" },
  project: { route: "doc.ParameterBindings.Insert(ExternalDefinition, binding) for project parameters", on: "binding" },
  global: { route: "GlobalParametersManager.FindByName / GlobalParameter.Create(doc, name, specTypeId).SetValue(...)", on: "document" },
};

/** Operations on elements, with the API route. */
export const OPERATIONS = {
  create: { route: "see placement route" },
  modify: { route: "LocationCurve.Curve / LocationPoint.Point / ChangeTypeId / parameters" },
  delete: { route: "doc.Delete(ids)" },
  read: { route: "FilteredElementCollector" },
  copy: { route: "ElementTransformUtils.CopyElements(doc, ids, XYZ)" },
  move: { route: "ElementTransformUtils.MoveElements(doc, ids, XYZ)" },
  rotate: { route: "ElementTransformUtils.RotateElements(doc, ids, axis, angle)" },
  mirror: { route: "ElementTransformUtils.MirrorElements(doc, ids, Plane, mirrorCopies)" },
  array: { route: "LinearArray.Create(doc, view, ids, count, XYZ, ArrayAnchorMember.Second)" },
  join: { route: "JoinGeometryUtils.JoinGeometry(doc, a, b)" },
  cut: { route: "InstanceVoidCutUtils.AddInstanceVoidCut(doc, element, cuttingInstance)" },
  host: { route: "NewFamilyInstance overloads with a host element or face" },
  connect: { route: "Connector.ConnectTo / doc.Create.NewElbowFitting / MechanicalSystem.Create / PipingSystem.Create / ElectricalSystem.Create" },
  tag: { route: "IndependentTag.Create" },
  schedule: { route: "ViewSchedule.CreateSchedule(doc, categoryId) + ScheduleDefinition.AddField" },
  place_on_sheet: { route: "Viewport.Create(doc, sheetId, viewId, XYZ) / ScheduleSheetInstance.Create" },
};

// Which operations make sense for which placement (the rest of the matrix is invalid).
const OPS_BY_PLACEMENT = {
  level: ["create", "modify", "delete", "read"],
  grid: ["create", "modify", "delete", "read", "copy", "move"],
  annotation: ["create", "delete", "read", "move", "tag"],
  view_specific: ["create", "modify", "delete", "read", "copy", "move", "rotate", "mirror", "array"],
  room: ["create", "modify", "delete", "read", "tag", "schedule"],
  space: ["create", "modify", "delete", "read", "tag", "schedule"],
  mep_curve: ["create", "modify", "delete", "read", "copy", "move", "rotate", "mirror", "connect", "tag", "schedule"],
};
const MODEL_OPS = ["create", "modify", "delete", "read", "copy", "move", "rotate", "mirror", "array", "join", "cut", "tag", "schedule"];
const HOSTED_OPS = ["create", "modify", "delete", "read", "copy", "move", "mirror", "host", "tag", "schedule"];
const opsFor = (placement) => OPS_BY_PLACEMENT[placement] || (["wall_hosted", "face_hosted"].includes(placement) ? HOSTED_OPS : MODEL_OPS);
const scopesFor = (cat, placement) => ["level", "grid"].includes(placement) ? ["instance", "type", "builtin"] : ["instance", "type", "builtin", "shared", "project"];

/** Operations a person may run by name through revit_call (a closed list; the add-in adds what its scan finds). */
export const CALLS = {
  regenerate: { route: "doc.Regenerate()", args: {} },
  purge_unused: { route: "doc.GetUnusedElements(new HashSet<ElementId>()) → doc.Delete (Revit 2024+)", args: {} },
  set_phase: { route: "element.get_Parameter(BuiltInParameter.PHASE_CREATED).Set(phaseId)", args: { target: "bimja id", phase: "string" } },
  set_workset: { route: "element.get_Parameter(BuiltInParameter.ELEM_PARTITION_PARAM).Set(worksetId)", args: { target: "bimja id", workset: "string" } },
  create_workset: { route: "Workset.Create(doc, name) (workshared models)", args: { name: "string" } },
  set_project_info: { route: "doc.ProjectInformation.LookupParameter(name).Set(value)", args: { name: "string", value: "string" } },
  set_survey_point: { route: "BasePoint.GetSurveyPoint(doc) + SharedPosition", args: { easting: "m", northing: "m", elevation: "m", angle_deg: "number?" } },
  link_model: { route: "RevitLinkType.Create(doc, ModelPath, RevitLinkOptions) + RevitLinkInstance.Create", args: { path: "string" } },
  load_shared_parameters: { route: "app.SharedParametersFilename + app.OpenSharedParameterFile()", args: { path: "string" } },
  export_ifc: { route: "doc.Export(folder, name, IFCExportOptions)", args: { folder: "string", name: "string" } },
  save: { route: "doc.Save() / doc.SaveAs(path, SaveAsOptions)", args: { path: "string?" } },
};

/** Merge the add-in's scanned catalogue over the seed. Unknown fields are ignored. */
export function catalogueFrom(scanned) {
  const cats = { ...CATEGORIES }; const calls = { ...CALLS };
  if (scanned && typeof scanned === "object") {
    for (const [k, v] of Object.entries(scanned.categories || {})) {
      if (!/^OST_\w{2,80}$/.test(k) || !v || typeof v !== "object") continue;
      const placements = (Array.isArray(v.placements) ? v.placements : []).filter((p) => PLACEMENTS[p]);
      const base = cats[k] || C(String(v.label || k.slice(4)).slice(0, 80), "A", []);
      cats[k] = { ...base, placements: [...new Set([...base.placements, ...placements])], loadable: base.loadable || !!v.loadable, direct_shape: base.direct_shape || !!v.direct_shape, ...(v.template && !base.template ? { template: String(v.template).slice(0, 80) } : {}) };
    }
    for (const [k, v] of Object.entries(scanned.calls || {})) if (/^[a-z][a-z0-9_]{1,40}$/.test(k) && !calls[k]) calls[k] = { route: String(v?.route || "").slice(0, 200), args: v?.args && typeof v.args === "object" ? v.args : {}, scanned: true };
  }
  return { categories: cats, calls, revit: scanned?.revit || null };
}

/** All valid combinations (category × placement × scope × operation), counted or listed. */
export function combinations(cat = catalogueFrom(null), { list = false, category } = {}) {
  const out = []; let n = 0;
  for (const [k, c] of Object.entries(cat.categories)) {
    if (category && k !== category) continue;
    for (const p of c.placements) for (const s of scopesFor(k, p)) for (const o of opsFor(p)) { n++; if (list) out.push({ category: k, placement: p, scope: s, operation: o, route: o === "create" ? PLACEMENTS[p].route : OPERATIONS[o].route }); }
  }
  return list ? out : n;
}

const fail = (m, code = "bad_arg") => { throw Object.assign(new Error(m), { code }); };

/** Check one combination. Returns the placement used (defaulted when there is only one sensible choice). */
export function validate(cat, { category, placement, operation = "create", scope } = {}) {
  const c = cat.categories[category] || fail(`unknown Revit category ${category}. Use a BuiltInCategory name such as OST_Walls, OST_DuctCurves or OST_GenericModel (revit_bridge {categories:true} lists them)`, "unknown_category");
  const p = placement || c.placements[0];
  if (!PLACEMENTS[p]) fail(`unknown placement ${p}. One of: ${Object.keys(PLACEMENTS).join(", ")}`, "invalid_combination");
  if (!c.placements.includes(p)) fail(`${c.label} cannot be placed as ${p}. Allowed: ${c.placements.join(", ")}`, ["wall_hosted", "face_hosted"].includes(p) ? "invalid_host" : "invalid_combination");
  if (!opsFor(p).includes(operation)) fail(`${operation} is not available for ${c.label} (${p})`, "invalid_combination");
  if (scope && !scopesFor(category, p).includes(scope)) fail(`${scope} parameters do not apply to ${c.label} (${p})`, "invalid_combination");
  return p;
}

/** IFC class → Revit category, for families and DirectShapes built from BIMja masses. */
export const IFC_TO_CATEGORY = {
  IfcBuildingElementProxy: "OST_GenericModel", IfcColumn: "OST_Columns", IfcBeam: "OST_StructuralFraming", IfcMember: "OST_StructuralFraming",
  IfcSlab: "OST_Floors", IfcRoof: "OST_Roofs", IfcWall: "OST_Walls", IfcPlate: "OST_GenericModel", IfcFooting: "OST_StructuralFoundation",
  IfcCovering: "OST_Ceilings", IfcRailing: "OST_StairsRailing", IfcStair: "OST_Stairs", IfcRamp: "OST_Ramps", IfcCurtainWall: "OST_CurtainWallPanels",
  IfcGeographicElement: "OST_Planting", IfcFurniture: "OST_Furniture", IfcPipeSegment: "OST_PipeCurves", IfcDuctSegment: "OST_DuctCurves",
  IfcCableCarrierSegment: "OST_CableTray", IfcPump: "OST_MechanicalEquipment", IfcFan: "OST_MechanicalEquipment", IfcChiller: "OST_MechanicalEquipment",
  IfcCoolingTower: "OST_MechanicalEquipment", IfcUnitaryEquipment: "OST_MechanicalEquipment", IfcHeatExchanger: "OST_MechanicalEquipment", IfcTank: "OST_MechanicalEquipment",
  IfcElectricGenerator: "OST_ElectricalEquipment", IfcTransformer: "OST_ElectricalEquipment", IfcElectricDistributionBoard: "OST_ElectricalEquipment",
  IfcElectricFlowStorageDevice: "OST_ElectricalEquipment", IfcSwitchingDevice: "OST_ElectricalEquipment", IfcValve: "OST_PipeAccessory",
};
/** Category a loadable family of this IFC class should use (falls back to Generic Model when the category has no family template). */
export function familyCategoryFor(ifcClass, cat = catalogueFrom(null)) {
  const k = IFC_TO_CATEGORY[ifcClass] || "OST_GenericModel"; return cat.categories[k]?.loadable ? k : "OST_GenericModel";
}

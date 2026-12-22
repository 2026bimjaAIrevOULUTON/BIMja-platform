// The phase layout's model tree: disciplines read from IFC classes, one list of opened and modelled elements, and
// the data of a class (every parameter, how many elements carry it, the values seen).
import assert from "node:assert/strict";
import { disciplineOfClass, projectRows, classData } from "../src/app/layout-ui.js";

assert.equal(disciplineOfClass("IfcWall"), "Architecture"); assert.equal(disciplineOfClass("IfcRailing"), "Architecture", "a railing is not a railway");
assert.equal(disciplineOfClass("IfcBeam"), "Structure"); assert.equal(disciplineOfClass("IfcDuctSegment"), "Mechanical"); assert.equal(disciplineOfClass("IfcPipeSegment"), "Public health");
assert.equal(disciplineOfClass("IfcCableCarrierSegment"), "Electrical"); assert.equal(disciplineOfClass("IfcFireSuppressionTerminal"), "Fire"); assert.equal(disciplineOfClass("IfcFlowTerminal"), "Building services");
assert.equal(disciplineOfClass("IfcGeographicElement"), "Landscape and site"); assert.equal(disciplineOfClass("IfcWall", "S"), "Structure", "an element's own discipline code wins");

const ifc = { index: { elements: new Map([[7, { id: 7, name: "Wall A", ifcClass: "IfcWall", storey: "L1", type: "W200", globalId: "g7", materials: ["Concrete"], psets: { Pset_WallCommon: { IsExternal: true, FireRating: "2h" } }, quantities: { Qto: { Length: 4.123456 } } }],
  [8, { id: 8, name: "Wall B", ifcClass: "IfcWall", storey: "L1", type: "W200", globalId: "g8", materials: [], psets: { Pset_WallCommon: { IsExternal: false } }, quantities: {} }]]) } };
const own = { elements: { S1: { id: "S1", kind: "mass", ifc_class: "IfcStair", name: "Stair", level: "L1", params: { riser: 166.7, going: 270 } }, W1: { id: "W1", kind: "wall", level: "L1", height: 3000 } } };
const rows = projectRows(ifc, own); assert.equal(rows.length, 4); assert.deepEqual(rows.map((r) => r.cls), ["IfcWall", "IfcWall", "IfcStair", "IfcWall"]); assert.equal(rows[3].name, "W1");
const walls = classData(rows.filter((r) => r.ifc)), set = (n) => walls.find((s) => s.set === n).props, prop = (s, n) => set(s).find((p) => p.name === n);
assert.equal(prop("Pset_WallCommon", "IsExternal").filled, 2); assert.equal(prop("Pset_WallCommon", "FireRating").filled, 1); assert.deepEqual(prop("Qto", "Length").values, [4.123]); assert.equal(prop("Identity", "Material").filled, 1, "an empty material is not counted");
const stair = classData(rows.filter((r) => r.cls === "IfcStair")); assert.deepEqual(stair.find((s) => s.set === "Parameters").props.map((p) => p.name), ["riser", "going"]);
// a placed family shows its family's parameters and property sets; a value set on the element itself wins
{ const fam = { elements: { U1: { id: "U1", kind: "mass", ifc_class: "IfcElectricFlowStorageDevice", family: "UPS", params: { Rating_kVA: 600 } }, U2: { id: "U2", kind: "mass", ifc_class: "IfcElectricFlowStorageDevice", family: "UPS" } },
    families: { UPS: { parameters: { Rating_kVA: 500, Model: "X9" }, psets: { Pset_ManufacturerTypeInformation: { Manufacturer: "Acme" } } } } };
  const d = classData(projectRows(null, fam)), get = (s, n) => d.find((x) => x.set === s).props.find((p) => p.name === n);
  assert.deepEqual(get("Parameters", "Rating_kVA").values.sort(), [500, 600]); assert.equal(get("Parameters", "Model").filled, 2); assert.equal(get("Pset_ManufacturerTypeInformation", "Manufacturer").filled, 2); assert.equal(get("Identity", "Type").values[0], "Family: UPS"); }
console.log("ok layout: disciplines from IFC classes, opened and modelled elements in one tree, class data with fill counts");

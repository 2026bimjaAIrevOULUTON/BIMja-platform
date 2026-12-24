// Named models of a federation: each is switched and exported on its own; slabs with openings, closed meshes, colours, grids, FBX.
import assert from "node:assert/strict"; import fs from "node:fs"; import { fileURLToPath } from "node:url";
import { Bus } from "../src/core/bus.js";
import { installCore } from "../src/core/handlers.js";
import { solidOf } from "../src/author/solids.js";
import { createApi, openModel } from "../src/ifc.js";

const bus = installCore(new Bus()); const ex = (name, args) => bus.execute({ name, args, actor: "human", apply: true });
const ok = (r, what) => { assert.ok(r.ok, `${what}: ${JSON.stringify(r.refusals || r.error)}`); return r.data; };
const box = (x, y, w, d) => [[x, y], [x + w, y], [x + w, y + d], [x, y + d]];

assert.equal(ex("mass", { outline: box(0, 0, 100, 100), height: 100, model: "EX-STR" }).ok, false, "a model must exist first");
ok(ex("named_model", { code: "EX-STR", title: "Existing structure", status: "From drawings" }), "structure"); ok(ex("named_model", { code: "EX-ARC", title: "Existing architecture" }), "architecture"); ok(ex("named_model", { code: "PR-NEW", title: "Proposed" }), "empty model");
assert.equal(ex("named_model", { code: "bad code" }).ok, false);

// a slab with two openings: volume is the outline less the openings
const slab = ok(ex("mass", { model: "EX-STR", name: "Slab", outline: box(0, 0, 10000, 8000), holes: [box(1000, 1000, 2000, 1000), box(5000, 4000, 1000, 1000).reverse()], height: 300, base: -300, ifc_class: "IfcSlab", color: "#cfcac0", material: "Concrete" }), "slab");
assert.equal(slab.volume_m3, 23.1); const ss = solidOf(bus.model.data.elements[slab.id]); assert.ok(Math.abs(ss.area / 1e6 - (2 * 77 + 0.3 * (36 + 6 + 4))) < 1e-6, `area ${ss.area / 1e6}`);
assert.equal(ex("mass", { outline: box(0, 0, 1000, 1000), holes: [box(900, 0, 500, 100)], height: 100 }).ok, false, "an opening outside the outline is refused");
const col = ok(ex("mass", { model: "EX-STR", name: "Column A1", outline: box(0, 0, 400, 400), height: 3000, ifc_class: "IfcColumn", type_name: "Column 400 x 400", color: "#b9b4aa", params: { Source: "Drawing 1", Verified: false } }), "column");
const door = ok(ex("mass", { model: "EX-ARC", name: "Door 1", outline: box(2000, 0, 900, 50), height: 2100, ifc_class: "IfcDoor", type_name: "Door leaf 900" }), "door");
// a closed mesh; an open one is refused
const tet = { verts: [[0, 0, 0], [4000, 0, 0], [0, 4000, 0], [0, 0, 3000]], faces: [[0, 2, 1], [0, 1, 3], [1, 2, 3], [2, 0, 3]] };
assert.equal(ok(ex("mesh", { ...tet, name: "Ground", ifc_class: "IfcGeographicElement" }), "mesh").volume_m3, 8);
assert.equal(ex("mesh", { ...tet, faces: tet.faces.slice(0, 3).concat([[0, 1, 2]]) }).ok, false, "open mesh"); assert.equal(ex("mesh", { ...tet, faces: [...tet.faces.slice(0, 3), [2, 0, 9]] }).ok, false, "bad vertex number");
for (const [name, start, end] of [["1", [0, -2000], [0, 9000]], ["2", [8000, -2000], [8000, 9000]], ["A", [-2000, 0], [10000, 0]]]) ok(ex("grid", { name, start, end }), `grid ${name}`);

const fed = ok(ex("federation", { by: "model" }), "federation"); assert.deepEqual(fed.map((x) => [x.model, x.elements]), [["EX-STR", 2], ["EX-ARC", 1], ["PR-NEW", 0], [null, 1]]);

// one IFC per model, read back with web-ifc
const text = ok(ex("export_ifc", { model: "EX-STR", neutral: true }), "ifc"); assert.ok(!/bimja/i.test(text.replace(/FILE_NAME[^\n]*\n|IFCPROJECT\([^\n]*\n/g, "")) && !/'BIMja'|BIMja 0/.test(text), "neutral: no program name");
assert.equal((text.match(/IFCSTYLEDITEM/g) || []).length, 2); assert.ok(/IFCARBITRARYPROFILEDEFWITHVOIDS/.test(text) && /IFCGRID\(/.test(text) && (text.match(/IFCGRIDAXIS\(/g) || []).length === 3 && !/IFCDOOR\(/.test(text) && !/IFCFACETEDBREP/.test(text));
const api = await createApi(fileURLToPath(new URL("../node_modules/web-ifc/", import.meta.url))); const m = openModel(api, new TextEncoder().encode(text)); const els = [...m.index.elements.values()]; assert.deepEqual(els.filter((e) => /Slab|Column/.test(e.ifcClass)).map((e) => e.ifcClass).sort(), ["IfcColumn", "IfcSlab"]);
const arc = ok(ex("export_ifc", { model: "EX-ARC" }), "arc"); assert.ok(/IFCDOOR\([^\n]*,2\.1,0\.901388,\.DOOR\./.test(arc), arc.match(/IFCDOOR\([^\n]*/)?.[0]); assert.ok(/IFCDOORTYPE\(/.test(arc));
const pick = (t, k) => t.match(new RegExp(`${k}\\('([^']+)'`))[1]; assert.notEqual(pick(text, "IFCPROJECT"), pick(arc, "IFCPROJECT"), "files of one federation have their own project id");
const whole = ok(ex("export_ifc", {}), "whole"); assert.equal(pick(whole, "IFCSLAB"), pick(text, "IFCSLAB"), "an element keeps its id in every file"); assert.ok(/BIMja_Parameters/.test(whole) && /IFCTRIANGULATEDFACESET/.test(whole));
assert.equal(ex("export_ifc", { model: "XX" }).ok, false); assert.equal(ex("export_ifc", { model: "EX-ARC", discipline: "A" }).ok, false);

// a door goes with its wall: counted, exported and cut out of it
const wall = ok(ex("wall", { start: [20000, 0], end: [26000, 0], height: 3000 }), "wall"); ok(ex("door", { host: wall.id, at: [23000, 0], width: 900, height: 2100 }), "hosted door"); ok(ex("named_model", { code: "PR-NEW", ids: [wall.id] }), "wall into model");
const pr = ok(ex("export_ifc", { model: "PR-NEW" }), "wall model"); assert.ok(/IFCDOOR\(/.test(pr) && /IFCOPENINGELEMENT\(/.test(pr)); assert.equal(ok(ex("federation", { by: "model" }), "federation").find((x) => x.model === "PR-NEW").elements, 2); ok(ex("delete", { ids: [wall.id] }), "delete wall");
assert.equal(ex("export_ifc", { coordinates: "utm" }).ok, false, "UTM needs a map position"); assert.equal(ex("export_ifc", { coordinates: "wgs" }).ok, false, "unknown coordinates");

// a leaning family or box is written as it leans, not upright
ok(ex("family", { name: "Post", parts: [{ shape: "box", min: [0, 0, 0], max: [1000, 1000, 3000] }] }), "family"); const post = ok(ex("place", { family: "Post", at: [40000, 0], lean_deg: 30, lean_dir_deg: 0 }), "leaning post"), up = ok(ex("place", { family: "Post", at: [50000, 0] }), "upright post"); ok(ex("named_model", { code: "PR-NEW", ids: [post.id] }), "post into model");
const lean = solidOf(bus.model.data.elements[post.id]); assert.ok(lean.xmax - lean.xmin > 2000); const leaning = ok(ex("export_ifc", { model: "PR-NEW" }), "leaning ifc"); assert.ok(/IFCFACETEDBREP\(/.test(leaning) && !/IFCEXTRUDEDAREASOLID\(/.test(leaning), "leaning family"); ok(ex("delete", { ids: [post.id, up.id] }), "delete posts");

// UTM: the site carries eastings, northings and height, and the map conversion is then the identity
ok(ex("geolocate", { lat: 51.5, lon: -0.1, height_m: 12 }), "geolocate"); const an = bus.extra.geo.anchor, loc = ok(ex("export_ifc", { model: "EX-STR" }), "local"), utm = ok(ex("export_ifc", { model: "EX-STR", coordinates: "utm" }), "utm");
assert.ok(loc.includes(`IFCMAPCONVERSION(#6,#14,${an.easting}`) || /IFCMAPCONVERSION\(#\d+,#\d+,\d{5,}/.test(loc)); assert.match(utm, /IFCMAPCONVERSION\(#\d+,#\d+,0\.,0\.,0\.,1\.,0\.,1\.\)/); assert.ok(utm.includes(`IFCCARTESIANPOINT((${an.easting}`.replace(/\.0$/, "")) && !loc.includes(`IFCCARTESIANPOINT((${an.easting}`), "site placed at map coordinates");

// FBX: every record ends where it says, and the tree reads project > model > level > type > element
const u8 = Uint8Array.from(Buffer.from((await ok(ex("export_fbx", { neutral: true }), "fbx")).base64, "base64")), dv = new DataView(u8.buffer), names = [];
assert.equal(new TextDecoder().decode(u8.slice(0, 18)), "Kaydara FBX Binary"); assert.equal(dv.getUint32(23, true), 7400);
const walk = (at, end, depth) => { while (at < end) { const stop = dv.getUint32(at, true); if (!stop) return at + 13; const n = dv.getUint32(at + 4, true), len = dv.getUint32(at + 8, true), nl = u8[at + 12], id = new TextDecoder().decode(u8.slice(at + 13, at + 13 + nl)), p = at + 13 + nl;
  if (id === "Model" && depth === 1) { const l = dv.getUint32(p + 10, true); names.push(new TextDecoder().decode(u8.slice(p + 14, p + 14 + l)).split("\0")[0]); } assert.ok(stop <= end && p + len <= stop, `record ${id}`); if (p + len < stop) assert.equal(walk(p + len, stop, depth + 1), stop, `${id} closes`); void n; at = stop; } return at; };
walk(27, u8.length, 0); for (const n of ["Existing structure", "Existing architecture", "Level 1", "Column 400 x 400", "Column A1", "Ground"]) assert.ok(names.includes(n), `FBX has ${n}: ${names}`);
await assert.rejects(ex("export_fbx", { model: "PR-NEW" }).data, /nothing to export/, "an empty model"); assert.equal(ex("export_fbx", { model: "XX" }).ok, false); if (process.env.FBX_OUT) fs.writeFileSync(process.env.FBX_OUT, u8);

ok(ex("named_model", { code: "EX-ARC", delete: true }), "delete"); assert.equal(bus.model.data.elements[door.id].model, undefined); ok(ex("undo", {}), "undo"); assert.equal(bus.model.data.elements[door.id].model, "EX-ARC"); void col;
// the app wraps export_ifc for an open IFC file: it must hand on which model was asked for
assert.match(fs.readFileSync(new URL("../src/main.js", import.meta.url), "utf8"), /register\("export_ifc", \(a\) => \{[^}]*return exportAuthored\(a\)/);
console.log("named models: ok");

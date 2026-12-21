// Structural and editing commands (column, beam, stair, pitched_roof, copy, rotate), their schedules and IFC classes,
// and presentation scenes (saved with the project, undoable, ordered). Volumes are checked against hand calculations.
import assert from "node:assert/strict";
import { Bus } from "../src/core/bus.js";
import { installCore } from "../src/core/handlers.js";
import { solidOf } from "../src/author/solids.js";
import { exportIFC } from "../src/author/ifc-export.js";
import { SAMPLE_HOUSE, SAMPLE_FRAME } from "../src/app/sample-house.js";

const bus = installCore(new Bus()); const ex = (name, args = {}) => bus.execute({ name, args, actor: "human", apply: true });
const ok = (r, what) => { assert.ok(r.ok, `${what}: ${JSON.stringify(r.refusals || r.error)}`); return r.data; };
const refusal = (r) => { assert.equal(r.ok, false); return r.refusals[0].code; };
const near = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} vs ${b}`);
const el = (id) => bus.model.data.elements[id];

ok(ex("walls", { points: [[0, 0], [10000, 0], [10000, 8000], [0, 8000]], closed: true }), "walls");
// column: to the level above (3 m), marks count up, round columns are 24-gons
const c1 = ok(ex("column", { at: [0, 0], width: 300, depth: 450 }), "column"); near(c1.volume_m3, 0.3 * 0.45 * 3, 1e-3, "column volume"); assert.equal(c1.mark, "C01"); assert.equal(el(c1.id).ifc_class, "IfcColumn"); assert.equal(el(c1.id).discipline, "S");
const c2 = ok(ex("column", { at: [5000, 0], diameter: 400, height: 2500 }), "round column"); assert.equal(c2.mark, "C02"); near(c2.volume_m3, Math.PI * 0.2 * 0.2 * 2.5, 0.01, "round column volume"); near(c2.height_m, 2.5, 1e-6, "height");
assert.equal(refusal(ex("column", { at: [0, 0], width: 10 })), "bad_arg");
// beam: top at the level above, hangs below it
const b1 = ok(ex("beam", { start: [0, 0], end: [10000, 0], width: 230, depth: 450 }), "beam"); near(b1.volume_m3, 0.23 * 0.45 * 10, 1e-3, "beam volume"); const bs = solidOf(el(b1.id)); near(bs.zmax, 3000, 1e-6, "beam top"); near(bs.zmin, 2550, 1e-6, "beam soffit");
assert.equal(refusal(ex("beam", { start: [0, 0], end: [50, 0] })), "bad_arg");
// stair: risers divide the storey height exactly; a 150 mm waist under each step
const s1 = ok(ex("stair", { start: [2000, 2000], dir_deg: 90, width: 1000 }), "stair"); assert.equal(s1.risers, 18); near(s1.riser_mm * s1.risers, 3000, 1, "risers reach the level above"); near(s1.height_m, 3, 1e-6, "stair height");
const ss = solidOf(el(s1.id)); near(ss.ymax - ss.ymin, 18 * 270, 1e-3, "run along +y"); near(ss.xmax - ss.xmin, 1000, 1e-3, "width");
assert.equal(refusal(ex("stair", { start: [0, 0], risers: 1 })), "bad_arg");
// the stair keeps its riser, going and width on the element, so the code check judges it instead of "cannot check"
{ const p = el(s1.id).params; assert.equal(p.riser, s1.riser_mm); assert.equal(p.going, 270); assert.equal(p.width, 1000);
  const cc = ok(ex("code_check"), "code check").results.filter((x) => /STAIR/.test(x.rule) && x.status !== "not_applicable"); assert.ok(cc.length > 0, "the stair is checked"); assert.ok(cc.every((x) => x.status !== "cannot_check"), "stair dimensions are read"); }
// pitched roof: two sloping slabs of the given thickness; volume = 2 x slope length x thickness x ridge length
const g = ok(ex("pitched_roof", { shape: "gable", pitch_deg: 30, overhang: 400, thickness: 150 }), "gable"); near(g.volume_m3, (2 * (4400 / Math.cos(Math.PI / 6)) * 150 * 10800) / 1e9, 0.01, "gable volume");
near(g.rise_m, 4 * Math.tan(Math.PI / 6), 1e-3, "ridge rise"); assert.deepEqual(g.plan_m, [10, 8]); assert.equal(g.gables.length, 2); assert.equal(el(g.id).ifc_class, "IfcRoof"); assert.equal(el(g.gables[0]).ifc_class, "IfcWall");
const gs = solidOf(el(g.id)); near(gs.xmin, -400, 1e-3, "overhang past the gable"); near(gs.ymin, -400, 1e-3, "eave overhang"); // the ridge runs along the long (x) side
const mono = ok(ex("pitched_roof", { shape: "mono", pitch_deg: 10, ridge: "short", gables: false, boundary: [[20000, 0], [26000, 0], [26000, 4000], [20000, 4000]] }), "mono"); near(mono.rise_m, 6 * Math.tan(Math.PI / 18), 1e-3, "mono rise across the long side"); assert.equal(mono.gables.length, 0);
assert.equal(refusal(ex("pitched_roof", { shape: "dome" })), "bad_arg");
// copy: a wall takes its openings; columns get the next marks; count makes a row; to_level moves storeys
ok(ex("door", { wall: "W1", offset: 2000 }), "door");
const cp = ok(ex("copy", { ids: ["W1", c1.id], by: [0, 12000], count: 2 }), "copy"); assert.equal(cp.ids.length, 6, "2 walls, 2 doors, 2 columns");
const walls = cp.ids.filter((id) => el(id).kind === "wall"); assert.deepEqual(el(walls[1]).a, [0, 24000]); assert.equal(bus.model.hosted(walls[0]).length, 1);
const cols = cp.ids.filter((id) => el(id).ifc_class === "IfcColumn").map((id) => el(id).mark); assert.deepEqual(cols, ["C03", "C04"]);
const up = ok(ex("copy", { ids: [c2.id], to_level: "L2" }), "copy to level"); assert.equal(el(up.ids[0]).level, "L2");
assert.equal(refusal(ex("copy", { ids: ["W1"] })), "bad_arg"); assert.equal(refusal(ex("copy", { ids: ["nope"], by: [1000, 0] })), "no_such_element");
// rotate: a wall about a point; a solid about its own middle keeps its volume
ok(ex("rotate", { ids: [walls[1]], angle_deg: 90, center: [0, 24000] }), "rotate wall"); near(el(walls[1]).b[0], 0, 1e-3, "rotated x"); near(el(walls[1]).b[1], 34000, 1e-3, "rotated y");
const v0 = solidOf(el(b1.id)).volume; ok(ex("rotate", { ids: [b1.id], angle_deg: 30 }), "rotate beam"); near(solidOf(el(b1.id)).volume, v0, 1000, "volume kept (mm³)");
assert.equal(refusal(ex("rotate", { ids: ["D1"], angle_deg: 10 })), "no_such_element");
// schedules and IFC
const sc = ok(ex("schedule", { kind: "column" }), "column schedule"); assert.equal(sc.length, 5); assert.equal(sc[0].mark, "C01"); assert.ok(sc[0].volume_m3 > 0);
assert.equal(ok(ex("schedule", { kind: "beam" }), "beam schedule")[0].length_m, 10); assert.equal(ok(ex("schedule", { kind: "stair" }), "stair schedule").length, 1);
const ifc = exportIFC(bus.model, {}); for (const cls of ["IFCCOLUMN", "IFCBEAM", "IFCSTAIR", "IFCROOF"]) assert.ok(ifc.includes(`=${cls}(`) || ifc.includes(`= ${cls}(`), `${cls} in the IFC export`);
// the sample frame builds on the sample house as one undo step
const b2 = installCore(new Bus()); const run2 = (name, args) => b2.execute({ name, args, actor: "human" });
assert.ok(run2("script", { commands: SAMPLE_HOUSE }).ok); const n0 = Object.keys(b2.model.data.elements).length; const fr = run2("script", { commands: SAMPLE_FRAME }); assert.ok(fr.ok, JSON.stringify(fr.refusals));
assert.ok(Object.keys(b2.model.data.elements).length >= n0 + 12); run2("undo", {}); assert.equal(Object.keys(b2.model.data.elements).length, n0);

// ---------- presentation scenes ----------
const cam = (x) => ({ position: [x, 12, 20], target: [5, 1.5, -4], fov: 45 });
assert.equal(refusal(ex("scene", { title: "No view" })), "bad_arg", "headless needs a camera");
const a = ok(ex("scene", { title: "  Arrival  ", note: "From the street", camera: cam(10) }), "scene"); assert.equal(a.id, "SC1"); assert.equal(a.title, "Arrival");
const b = ok(ex("scene", { camera: cam(-10), section: 0.4, xray: true }), "scene 2"); assert.equal(b.title, "Scene 2");
ok(ex("scene", { title: "Roof", camera: cam(0) }), "scene 3");
let list = ok(ex("scenes"), "scenes"); assert.deepEqual(list.map((x) => x.id), ["SC1", "SC2", "SC3"]); assert.equal(list[1].section, 0.4); assert.equal(list[1].xray, true); assert.equal(list[0].thumb, undefined);
ok(ex("scene", { id: "SC2", title: "Plan cut" }), "rename"); ok(ex("scene", { move: "SC3", to: 1 }), "move"); list = ok(ex("scenes"), "scenes");
assert.deepEqual(list.map((x) => x.title), ["Roof", "Arrival", "Plan cut"]); assert.deepEqual(list[2].camera.position, [-10, 12, 20], "an edit keeps the camera");
ok(ex("scene", { id: "SC2", camera: cam(3), thumb: "data:image/jpeg;base64,AAAA" }), "recapture"); assert.equal(ok(ex("scenes", { thumbs: true }), "thumbs")[2].thumb, "data:image/jpeg;base64,AAAA");
assert.equal(refusal(ex("scene", { camera: { position: [0, 0], target: [0, 0, 0] } })), "bad_arg"); assert.equal(refusal(ex("scene", { camera: cam(1), section: 2 })), "bad_arg"); assert.equal(refusal(ex("scene", { delete: "SC9" })), "no_such_element");
ok(ex("scene", { delete: "SC1" }), "delete"); assert.equal(ok(ex("scenes"), "scenes").length, 2); ex("undo"); assert.equal(ok(ex("scenes"), "scenes").length, 3, "undo restores the scene");
// recapturing a scene takes the live section cut and x-ray with the camera; a plain title edit keeps them
{ const keep = bus.present.capture; bus.present.capture = () => ({ camera: cam(7), section: 0.25, xray: true });
  ok(ex("scene", { id: "SC3", title: "Renamed" }), "title edit"); let sc = ok(ex("scenes"), "scenes").find((x) => x.id === "SC3"); assert.equal(sc.section, 1, "a title edit keeps the section"); assert.equal(sc.xray, false);
  ok(ex("scene", { id: "SC3", recapture: true }), "recapture live"); sc = ok(ex("scenes"), "scenes").find((x) => x.id === "SC3"); assert.equal(sc.section, 0.25, "recapture takes the live section"); assert.equal(sc.xray, true, "recapture takes the live x-ray");
  bus.present.capture = keep; }
const saved = bus.saveProject(); assert.equal(saved.extra.present.scenes.length, 3, "scenes are saved with the project");
console.log("ok modelling: column, beam, stair, pitched roof (volumes by hand), copy, rotate, schedules, IFC classes, sample frame; presentation scenes save, order, edit and undo");

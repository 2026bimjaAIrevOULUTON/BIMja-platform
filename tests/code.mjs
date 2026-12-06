// Dubai Building Code 2021 checks: room areas and least dimensions (Table B.3), clear heights (Table B.4),
// corridors (Table B.5), entry/exit and toilet doors (Table B.7), stairs (B.6.4.1), guards (B.4.2.5.2), ramps
// (Table C.13); "cannot check" when data is missing; RFIs raised once per failure; XLSX.
import assert from "node:assert/strict";
import { Bus } from "../src/core/bus.js";
import { installCore } from "../src/core/handlers.js";
import { SAMPLE_HOUSE } from "../src/app/sample-house.js";
import { leastWidth, useOf } from "../src/code/dbc.js";

const run = (b, n, a = {}, actor = "human") => b.execute({ name: n, args: a, actor });
const ok = (r) => { assert.ok(r.ok, JSON.stringify(r.refusals || r).slice(0, 400)); return r.data; };
assert.equal(leastWidth([[0, 0], [4000, 0], [4000, 2500], [0, 2500]]), 2500);
assert.ok(Math.abs(leastWidth([[0, 0], [3000, 3000], [2000, 4000], [-1000, 1000]]) - Math.SQRT2 * 1000) < 1e-6, "rotated rectangle: least width across");
assert.deepEqual(["Master Bedroom", "Maid's room", "Corridor", "Guest WC", "Store"].map(useOf), ["bedroom", "housekeeper", "corridor", "toilet", "storage"]);

// sample house: all pass (entry door 1500 double, rooms large, 2.8 m clear under a 200 mm slab)
const b = installCore(new Bus()); b.execute({ name: "script", args: { commands: SAMPLE_HOUSE }, actor: "human" });
const r0 = ok(run(b, "code_check")); assert.equal(r0.fail, 0); assert.ok(r0.pass >= 9); assert.ok(r0.results.every((x) => x.clause && x.required && x.found));
assert.ok(r0.results.some((x) => x.rule === "DBC-B7-DOOR" && /entry or exit/.test(x.required)), "entry door checked at 915 mm");
assert.ok(!r0.results.some((x) => x.rule === "DBC-B7-DOOR" && x.name.includes("D02")), "internal bedroom doors are outside the extracted Table B.7 values");

// a small bedroom, a narrow corridor and a low storey fail; an unnamed room cannot be checked
const c = installCore(new Bus());
ok(run(c, "walls", { points: [[0, 0], [9000, 0], [9000, 6000], [0, 6000]], closed: true }));
ok(run(c, "wall", { start: [2800, 0], end: [2800, 6000] })); ok(run(c, "wall", { start: [2800, 3600], end: [9000, 3600] })); ok(run(c, "wall", { start: [2800, 4800], end: [9000, 4800] }));
ok(run(c, "room", { name: "Bedroom 2", at: [1500, 3000] }));      // 2.8 m wide: least dimension under 3 m
ok(run(c, "room", { name: "Corridor", at: [6000, 4200] }));       // 1.2 m wide corridor
ok(run(c, "room", { name: "Room A", at: [6000, 1800] }));         // no use in the name
const r1 = ok(run(c, "code_check", { slab_mm: 400 })); const st = (rule, name) => r1.results.find((x) => x.rule === rule && x.name === name)?.status;
assert.equal(st("DBC-B3-LEAST", "Bedroom 2"), "fail"); assert.equal(st("DBC-B5-CORRIDOR", "Corridor"), "fail"); assert.equal(st("DBC-B4-HEIGHT", "Bedroom 2"), "fail", "3.0 m floor-to-floor less a 400 mm slab = 2.6 m < 2.7 m");
assert.equal(st("DBC-B3-AREA", "Room A"), "cannot_check");
assert.equal(ok(run(c, "code_check", { uses: { [r1.results.find((x) => x.name === "Room A").element]: "office" } })).results.find((x) => x.name === "Room A" && x.rule === "DBC-B3-LEAST").status, "pass");
assert.equal(ok(run(c, "code_check", { corridor_width_m: 1.0 })).results.find((x) => x.rule === "DBC-B5-CORRIDOR").status, "pass", "1.0 m within apartments");
// stairs, guards and ramps from family parameters
ok(run(c, "family", { name: "Stair S1", ifc_class: "IfcStair", parameters: { riser: 190, tread: 270, width: 1100 }, parts: [{ shape: "box", min: [0, 0, 0], max: [1100, 3000, 2800] }] }));
ok(run(c, "place", { family: "Stair S1", at: [500, 500, 0] }));
ok(run(c, "family", { name: "Guard G1", ifc_class: "IfcRailing", parameters: { height: 1100 }, parts: [{ shape: "box", min: [0, 0, 0], max: [2000, 50, 1100] }] }));
ok(run(c, "place", { family: "Guard G1", at: [4000, 500, 0] }));
const r2 = ok(run(c, "code_check")); const one = (rule) => r2.results.find((x) => x.rule === rule);
assert.equal(one("DBC-B6-STAIR").status, "fail"); assert.equal(one("DBC-B4-GUARD").status, "fail"); assert.match(one("DBC-B6-STAIR").found, /riser 190/);
// raise RFIs once per failure
const rs = ok(run(c, "code_raise", { by: "BIM coordinator" })); assert.equal(rs.raised, rs.failed); assert.ok(rs.raised >= 3);
const rec = c.extra.field.records[rs.records[0]]; assert.equal(rec.type, "rfi"); assert.match(rec.description, /Dubai Building Code 2021/); assert.equal(rec.raised_by, "BIM coordinator");
assert.equal(ok(run(c, "code_raise", { by: "BIM coordinator" })).raised, 0, "not raised twice");
assert.equal(Buffer.from(ok(run(c, "code_check", { format: "xlsx" })).base64, "base64").subarray(0, 2).toString(), "PK");
assert.equal(run(c, "code_check", { code: "ibc" }).refusals[0].code, "bad_arg");
console.log(`ok code: DBC 2021 sample house ${r0.pass} pass; failures found for a 2.8 m bedroom, 1.2 m corridor, 2.6 m clear height, steep stair and low guard; ${rs.raised} RFIs raised once`);

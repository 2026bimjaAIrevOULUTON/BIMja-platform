// Sheet-to-model anchors: every scaled viewport records an exact transform. Checks that lifted linework lands on
// the model (plan wall faces at the cut height, section lines on the section plane, elevations on the facade),
// round trips, drafted GA plans, sheet_locate for shared issue pins, and that isometrics are left unanchored.
import assert from "node:assert/strict";
import { Bus } from "../src/core/bus.js";
import { installCore } from "../src/core/handlers.js";
import { SAMPLE_HOUSE } from "../src/app/sample-house.js";
import { toModel, toPaper } from "../src/docs/sheetxf.js";

await (await import("../src/author/kernel.js")).loadKernel();
const run = (b, n, a = {}, actor = "human") => b.execute({ name: n, args: a, actor });
const ok = (r) => { assert.ok(r.ok, JSON.stringify(r.refusals || r).slice(0, 400)); return r.data; };
const b = installCore(new Bus()); b.execute({ name: "script", args: { commands: SAMPLE_HOUSE }, actor: "human" });
ok(run(b, "sheets_auto"));
const kinds = Object.fromEntries(b.extra.docs.sheets.map((s) => [s.kind, s.id]));

// plan: the drawn wall faces lifted back into the model sit on the real faces, at the cut height
const plan = ok(run(b, "sheet_transform", { sheet: kinds.plan }));
assert.equal(plan.anchored, 1); const vp = plan.viewports[0]; assert.equal(vp.projection, "plan"); assert.equal(vp.plane, 1200); assert.equal(vp.round_trip_mm, 0);
const pts = ok(run(b, "sheet_segments", { sheet: kinds.plan })).viewports[0].segments.flat();
const has = (x, y) => pts.some((p) => Math.abs(p[0] - x) < 1 && Math.abs(p[1] - y) < 1);
assert.ok(has(-115, -115) && has(115, 115), "outer and inner corners of the 230 mm walls at the origin");
assert.ok(pts.every((p) => p[2] === 1200), "plan linework on the 1200 mm cut plane");
// any point round-trips through the matrix
for (const q of [[12.5, 40], [300, 410.7], [1, 1]]) { const back = toPaper(vp, toModel(vp, q)).xy; assert.ok(Math.hypot(back[0] - q[0], back[1] - q[1]) < 1e-6); }

// sections sit on their cut plane; elevations on the nearest facade
const sec = ok(run(b, "sheet_transform", { sheet: kinds.sections })); assert.deepEqual(sec.viewports.map((v) => v.projection), ["south", "west"]);
const s1 = ok(run(b, "sheet_segments", { sheet: kinds.sections, viewport: "V1" })).viewports[0].segments.flat();
assert.ok(s1.every((p) => p[1] === sec.viewports[0].plane), "section A on its cut line");
assert.ok(Math.min(...s1.map((p) => p[2])) < 0 && Math.max(...s1.map((p) => p[2])) > 3000, "section spans foundations to roof");
const el = ok(run(b, "sheet_transform", { sheet: kinds.elevations })); assert.deepEqual(el.viewports.map((v) => [v.projection, v.plane]), [["south", -115], ["east", 10115], ["north", 8115], ["west", -115]]);
const iso = ok(run(b, "sheet_transform", { sheet: kinds.isometric })); assert.equal(iso.anchored, 0); assert.ok(iso.viewports.every((v) => /not to a single plane/.test(v.reason)));

// a drafted GA plan is anchored too
const ga = ok(run(b, "sheet", { kind: "ga", title: "GA plan" })); const gid = ga.id || ga.sheet?.id || b.extra.docs.sheets.at(-1).id;
const gt = ok(run(b, "sheet_transform", { sheet: gid })); assert.equal(gt.anchored, 1); assert.equal(gt.viewports[0].projection, "plan");
const gp = ok(run(b, "sheet_segments", { sheet: gid })).viewports[0].segments.flat();
assert.ok(gp.some((p) => Math.abs(p[0] + 115) < 1 && Math.abs(p[1] + 115) < 1), "drafted GA wall corner lands on the model");

// sheet_locate: a point inside the house at 1 m is on the plan and the sections whose planes it lies near
const loc = ok(run(b, "sheet_locate", { point: [2000, 2000, 1000] }));
assert.ok(loc.sheets.some((h) => h.sheet === kinds.plan), "plan shows it"); const onPlan = loc.sheets.find((h) => h.sheet === kinds.plan);
assert.deepEqual(toModel(vp, onPlan.at_mm).slice(0, 2).map(Math.round), [2000, 2000], "pin position maps back to the point");
assert.ok(!ok(run(b, "sheet_locate", { point: [2000, 2000, 2000] })).sheets.some((h) => h.sheet === kinds.plan), "above the cut: not on the plan");
assert.equal(run(b, "sheet_locate", { point: [1, 2] }).refusals[0].code, "bad_arg");

// Revit sheets: the bridge's composed transform for a 1:100 plan, cut 1200 mm, placed on a sheet with its model
// origin at paper (400, 300). Sheet to model: model = (paper - 400/300) * 100.
ok(run(b, "revit_sheets", { sheets: ["A-101"] })); assert.deepEqual(b.extra.revit.outbox.at(-1), { seq: b.extra.revit.seq, op: "sheets", sheets: ["A-101"] });
const rev = { number: "A-101", name: "Ground floor plan", revision: "C02", size_mm: [841, 594], viewports: [
  { view: "Level 1", view_type: "FloorPlan", anchored: true, box_mm: [350, 250, 1500, 1200], cut_plane_mm: 1200, depth_bottom_mm: 0, level: "Level 1", regions: [{ sheet_to_model: [100, 0, 0, 0, 0, 100, 0, 0, 0, 0, 100, 0, -40000, -30000, 0, 1] }] },
  { view: "Door schedule", view_type: "Schedule", anchored: false, box_mm: [700, 50, 800, 200], reason: "Schedule views are not anchored to the model" }] };
const pr = run(b, "sheets_import", { source: "revit", model: "House.rvt", sheets: [rev] }, "agent:revit"); assert.ok(pr.ok && pr.proposal, "bridge imports are proposals: " + JSON.stringify(pr.refusals || pr).slice(0, 300));
b.applyProposal(pr.proposal.id ?? pr.proposal);
const rt = ok(run(b, "sheet_transform", { sheet: "A-101" })); assert.equal(rt.source, "revit"); assert.equal(rt.anchored, 1);
assert.deepEqual([rt.viewports[0].projection, rt.viewports[0].scale, rt.viewports[0].plane], ["plan", 100, 1200]);
const rl = ok(run(b, "sheet_locate", { point: [2000, 2000, 1000] })).sheets.find((h) => h.sheet === "A-101"); assert.deepEqual(rl.at_mm, [420, 320], "model (2000, 2000) is at paper (420, 320)");
assert.ok(ok(run(b, "sheet_segments", { sheet: "A-101" })).viewports[0].segments.every((sg) => sg.every((p) => p[2] === 1200)), "frame drawn at the cut plane");
assert.equal(run(b, "sheets_import", { sheets: [{ number: "X", viewports: [{ anchored: true, regions: [{ sheet_to_model: [1, 2] }] }] }] }).refusals[0].code, "bad_arg");
console.log(`ok sheets: plan, sections, elevations and drafted GA anchored exactly (round trip 0 mm), isometrics unanchored, sheet_locate pins map back`);

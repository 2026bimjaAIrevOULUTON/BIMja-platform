// QS: NRM2 bill measured from the model agrees with the 5D estimate; work sections, units and quantities from the
// element data; XLSX; interim valuations by hand (progress, retention, limit, variations from RFIs, overrides,
// previous certificates); refusals; save/load.
import assert from "node:assert/strict";
import { Bus } from "../src/core/bus.js";
import { installCore } from "../src/core/handlers.js";
import { SAMPLE_HOUSE } from "../src/app/sample-house.js";
import { measure } from "../src/qs/boq.js";

const run = (b, n, a = {}, actor = "human") => b.execute({ name: n, args: a, actor });
const ok = (r) => { assert.ok(r.ok, JSON.stringify(r.refusals || r).slice(0, 400)); return r.data; };
const no = (r, code, re) => { assert.ok(!r.ok, "expected a refusal"); if (code) assert.equal(r.refusals[0].code, code, r.refusals[0].message); if (re) assert.match(r.refusals[0].message, re); };
const near = (a, b, tol = 1, m = "") => assert.ok(Math.abs(a - b) <= tol, `${m} ${a} vs ${b}`);

// ---------- measurement rules on single elements
assert.deepEqual(measure({ ifcClass: "IfcWall", materials: ["Plaster", "Brick", "Plaster"], quantities: { Q: { Width: 0.23, NetSideArea: 10, NetVolume: 2.3 } } }).section, 14);
assert.equal(measure({ ifcClass: "IfcWall", materials: ["Concrete C40"], quantities: { Q: { Width: 0.3, NetSideArea: 10, NetVolume: 3 } } }).unit, "m³");
assert.match(measure({ ifcClass: "IfcSlab", materials: ["Concrete"], quantities: { Q: { NetArea: 10, NetVolume: 2 } } }).desc, /150–450 mm/, "200 mm slab banded");
{ const m = measure({ ifcClass: "IfcColumn", materials: ["Steel S355"], quantities: { Q: { NetVolume: 0.1 } } }); assert.deepEqual([m.section, m.unit, +m.qty.toFixed(3)], [15, "t", 0.785]); }
assert.equal(measure({ ifcClass: "IfcPipeSegment", name: "Soil stack", quantities: { Q: { Length: 3 } } }).section, 33);
assert.equal(measure({ ifcClass: "IfcDuctSegment", quantities: { Q: { Length: 3 } } }).section, 38);
assert.equal(measure({ ifcClass: "IfcLightFixture" }).section, 39);

// earthworks and stabilisation; site context is not measured
assert.deepEqual([measure({ ifcClass: "IfcBuildingElementProxy", name: "Lift 1 rock excavation", materials: ["Rock"], quantities: { Q: { NetVolume: 100 } } }).section, measure({ ifcClass: "IfcBuildingElementProxy", name: "Lift 1 rock excavation", quantities: { Q: { NetVolume: 100 } } }).unit], [5, "m³"]);
assert.equal(measure({ ifcClass: "IfcMember", name: "Soil nail, lift 1", quantities: { Q: {} } }).section, 6);
assert.equal(measure({ ifcClass: "IfcCovering", name: "Shotcrete face", materials: ["Shotcrete"], quantities: { Q: { NetVolume: 2 } } }).section, 6);
assert.equal(measure({ ifcClass: "IfcGeographicElement", name: "Hillside (context, approximate)", quantities: { Q: { NetVolume: 9 } } }), null);
// ---------- the sample house
const b = installCore(new Bus()); b.execute({ name: "script", args: { commands: SAMPLE_HOUSE }, actor: "human" });
ok(run(b, "cost", { sample: true }));
const boq = ok(run(b, "boq")); const est = ok(run(b, "estimate"));
near(boq.total, est.total, 1, "BOQ total agrees with the estimate"); assert.deepEqual(boq.unpriced, []); assert.equal(boq.unclassified.length, 0);
assert.deepEqual(boq.bills.map((B) => B.section), [11, 14, 23, 24, 28]);
const item = (sec, re) => boq.bills.find((B) => B.section === sec).items.find((i) => re.test(i.description));
assert.deepEqual([item(11, /Slabs/).qty, item(11, /Slabs/).unit], [24, "m³"]);
assert.deepEqual([item(23, /Windows/).qty, item(23, /Windows/).unit], [5, "nr"]);
assert.equal(item(24, /900 × 2100/).qty, 2); assert.equal(item(28, /Floor/).qty, 80);
assert.ok(boq.notes.some((n) => /work section 28/.test(n)), "plaster note");
assert.equal(Buffer.from(ok(run(b, "boq", { format: "xlsx" })).base64, "base64").subarray(0, 2).toString(), "PK");

// ---------- valuations
ok(run(b, "auto_sequence", { start: "2026-01-05" })); ok(run(b, "budget", { from_estimate: true }));
const A = Object.values(b.extra.time.activities).sort((x, y) => (x.start < y.start ? -1 : 1)); // slab, walls, doors & windows, fit-out, roof
ok(run(b, "progress", { data_date: "2026-01-31", updates: [{ activity: A[0].id, percent: 100, actual_finish: "2026-01-15" }, { activity: A[1].id, percent: 50 }] }));
const iv1 = ok(run(b, "valuation", {}));
const w1 = A[0].budget + 0.5 * A[1].budget; near(iv1.work_done, w1, 1, "IV1 work = slab + half the walls");
near(iv1.retention, 0.05 * iv1.gross, 0.01); near(iv1.amount_due, 0.95 * iv1.gross, 0.01); assert.equal(iv1.previously_certified, 0); assert.equal(iv1.number, 1);
no(run(b, "valuation", { date: "2026-01-20" }), "bad_arg", /after the last one/);
// a variation agreed through an RFI that changed the Scope
ok(run(b, "field_setup", { contract: "nec4" }));
const v = ok(run(b, "field_record", { type: "rfi", title: "Upgrade the entrance door", description: "Fire-rated door set?", assigned_to: "Architect", cost_impact: 25000, by: "Contractor" }));
ok(run(b, "field_transition", { id: v.id, to: "open", by: "Contractor" })); ok(run(b, "field_transition", { id: v.id, to: "answered", response: "Yes, FD30 set", change: true, by: "Architect" }));
ok(run(b, "progress", { data_date: "2026-02-28", updates: [{ activity: A[1].id, percent: 100, actual_finish: "2026-02-10" }, { activity: A[2].id, percent: 100, actual_finish: "2026-02-20" }] }));
const iv2 = ok(run(b, "valuation", { materials_on_site: 10000 }));
const w2 = A[0].budget + A[1].budget + A[2].budget; near(iv2.work_done, w2, 1, "IV2 work");
assert.equal(iv2.variations_total, 25000); near(iv2.gross, w2 + 25000 + 10000, 1);
near(iv2.previously_certified, iv1.amount_due, 0.01); near(iv2.amount_due, 0.95 * iv2.gross - iv1.amount_due, 0.02);
assert.deepEqual(iv2.contract_refs.map((c) => c.clause), ["50", "51"]);
// retention limit: 1% of the contract sum caps it
ok(run(b, "progress", { data_date: "2026-03-31", updates: A.map((a) => ({ activity: a.id, percent: 100, actual_finish: "2026-03-30" })) }));
const iv3 = ok(run(b, "valuation", { retention_limit_percent: 1, materials_on_site: 0 })); near(iv3.retention, 0.01 * boq.total, 0.01, "capped retention");
near(iv3.percent_complete, 1, 0.001); near(iv1.amount_due + iv2.amount_due + iv3.amount_due, iv3.cumulative_net, 0.05, "certificates add up");
// overrides: QS measures 30% of the slab on site regardless of the schedule
const b2 = installCore(new Bus()); b2.execute({ name: "script", args: { commands: SAMPLE_HOUSE }, actor: "human" }); ok(run(b2, "cost", { sample: true }));
const ov = ok(run(b2, "valuation", { date: "2026-01-31", overrides: { "11.A": 30 } })); near(ov.work_done, 0.3 * item(11, /Slabs/).amount, 0.01);
// review fixes: overrides are always percentages; elements missing their measured quantity are reported, not dropped
{ const o1 = ok(run(b2, "valuation", { date: "2026-02-28", overrides: { "11.A": 1 } })); near(o1.work_done, 0.01 * item(11, /Slabs/).amount, 0.01, "1 means 1%");
  no(run(b2, "valuation", { date: "2026-03-31", overrides: { "11.A": 150 } }), "bad_arg", /percentage 0-100/); }
{ const bm = installCore(new Bus()); bm.execute({ name: "script", args: { commands: SAMPLE_HOUSE }, actor: "human" }); ok(run(bm, "cost", { sample: true }));
  const t0 = ok(run(bm, "boq")).total; const m = ok(run(bm, "mass", { outline: [[0, 6000], [5000, 6000], [5000, 6230], [0, 6230]], height: 3000, ifc_class: "IfcWall", material: "Brick", name: "Boundary wall" }));
  const bb = ok(run(bm, "boq")); assert.equal(bb.total, t0, "not silently priced"); assert.equal(bb.unmeasured.length, 1); assert.match(bb.unmeasured[0].needs, /NetSideArea/); assert.ok(bb.notes.some((n) => /lack the quantity/.test(n))); }
// review fix: dates are validated and normalised before a certificate is stored
{ const bd = installCore(new Bus()); bd.execute({ name: "script", args: { commands: SAMPLE_HOUSE }, actor: "human" }); ok(run(bd, "cost", { sample: true }));
  no(run(bd, "valuation", { date: "tomorrow" }), "bad_arg", /YYYY-MM-DD/); assert.equal(ok(run(bd, "valuation", { date: "2026-02-28T15:00:00Z" })).date, "2026-02-28"); ok(run(bd, "valuation", { date: "2026-03-31" })); }
const b3 = installCore(new Bus()); b3.execute({ name: "script", args: { commands: SAMPLE_HOUSE }, actor: "human" });
no(run(b3, "valuation", { date: "2026-01-31" }), "no_such_element", /unpriced/);
// list, XLSX, save/load
const list = ok(run(b, "valuations")); assert.equal(list.valuations.length, 3); near(list.certified_total, iv3.cumulative_net, 0.05);
assert.equal(Buffer.from(ok(run(b, "valuations", { number: 2, format: "xlsx" })).base64, "base64").subarray(0, 2).toString(), "PK");
const saved = ok(run(b, "save")); const b4 = installCore(new Bus()); ok(run(b4, "load_project", { project: saved })); assert.deepEqual(ok(run(b4, "valuations")), list);

console.log(`ok qs: NRM2 bill ${boq.items} items in ${boq.bills.length} work sections = estimate (${boq.total}), IV1 ${iv1.amount_due}, IV2 ${iv2.amount_due} incl. variation, IV3 retention capped, certificates add up`);

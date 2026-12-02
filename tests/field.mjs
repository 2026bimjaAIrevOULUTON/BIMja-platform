// Site workflows: numbering, state machines and the data each step needs, separation of duties, submittal resubmission,
// inspection -> NCR, permits (prerequisites, zone conflicts, window), drafting from a real clash, contract references,
// register KPIs and overdue, the link into delay risk, agent proposals, replay and save/load.
import assert from "node:assert/strict";
import { Bus } from "../src/core/bus.js";
import { installCore } from "../src/core/handlers.js";
import { SAMPLE_HOUSE } from "../src/app/sample-house.js";
import { PERMITS } from "../src/field/field.js";

const run = (b, n, a = {}, actor = "human") => b.execute({ name: n, args: a, actor });
const ok = (r) => { assert.ok(r.ok, JSON.stringify(r.refusals || r).slice(0, 400)); return r.data; };
const no = (r, code, re) => { assert.ok(!r.ok, "expected a refusal"); if (code) assert.equal(r.refusals[0].code, code, r.refusals[0].message); if (re) assert.match(r.refusals[0].message, re); };
const T0 = "2026-03-02T09:00:00.000Z";
await (await import("../src/author/kernel.js")).loadKernel();

const b = installCore(new Bus()); b.execute({ name: "script", args: { commands: SAMPLE_HOUSE }, actor: "human" });
ok(run(b, "im_setup", { project_code: "PRJ", originator: "BJA" }));
const setup = ok(run(b, "field_setup", { contract: "fidic2017" })); assert.equal(setup.numbering, "PRJ-RFI-0001");
const W1 = [...b.cost.elements().values()].find((e) => e.ifcClass === "IfcWall").id;

// ---------- RFI
no(run(b, "field_record", { type: "rfi", title: "x" }), "bad_arg", /title/);
no(run(b, "field_record", { type: "rfi", title: "Wall finish", elements: ["nope"] }), "no_such_element");
const rfi = ok(run(b, "field_record", { type: "rfi", title: "Wall finish at the stair", elements: [W1], by: "Site engineer", at: T0 }));
assert.equal(rfi.id, "PRJ-RFI-0001"); assert.equal(rfi.status, "draft"); assert.equal(rfi.due, "2026-03-09"); assert.deepEqual(rfi.contract_refs.map((c) => c.clause), ["1.9", "3.5"]);
no(run(b, "field_transition", { id: rfi.id, to: "open", by: "Site engineer" }), "bad_arg", /assign/);
ok(run(b, "field_record", { id: rfi.id, assigned_to: "Architect", description: "Confirm the finish on the stair core wall: plaster or fair-faced?", by: "Site engineer" }));
no(run(b, "field_transition", { id: rfi.id, to: "closed", by: "Site engineer" }), "bad_arg", /can go to open, void/);
ok(run(b, "field_transition", { id: rfi.id, to: "open", by: "Site engineer", at: T0 }));
no(run(b, "field_transition", { id: rfi.id, to: "answered", response: "Plaster", by: "Site engineer" }), "forbidden", /someone other/);
const ans = ok(run(b, "field_transition", { id: rfi.id, to: "answered", response: "Fair-faced, see SK-04", change: true, by: "Architect", at: "2026-03-05T10:00:00Z" }));
assert.deepEqual(ans.contract_refs.map((c) => c.clause), ["3.5", "13.3"], "an answer that changes the Scope points to the variation clauses");
ok(run(b, "field_transition", { id: rfi.id, to: "closed", by: "Site engineer", at: "2026-03-06T10:00:00Z" }));
no(run(b, "field_record", { id: rfi.id, title: "Edited after close" }), "bad_arg", /closed/);

// ---------- submittal: C -> resubmit as rev 1 -> B -> close
const sub = ok(run(b, "field_record", { type: "submittal", title: "Window shop drawings", spec_ref: "08 51 13", by: "Contractor", at: T0 }));
ok(run(b, "field_transition", { id: sub.id, to: "submitted", by: "Contractor", at: T0 }));
ok(run(b, "field_transition", { id: sub.id, to: "under_review", by: "Architect", at: T0 }));
no(run(b, "field_transition", { id: sub.id, to: "returned", code: "Z", by: "Architect" }), "bad_arg", /review code/);
ok(run(b, "field_transition", { id: sub.id, to: "returned", code: "C", response: "Sill detail missing", by: "Architect", at: T0 }));
no(run(b, "field_transition", { id: sub.id, to: "closed", by: "Contractor" }), "bad_arg", /A or B/);
const re = ok(run(b, "field_transition", { id: sub.id, to: "submitted", by: "Contractor", at: "2026-03-10T09:00:00Z" })); assert.equal(re.revision, 1); assert.equal(re.due, "2026-03-24");
ok(run(b, "field_transition", { id: sub.id, to: "under_review", by: "Architect", at: T0 }));
ok(run(b, "field_transition", { id: sub.id, to: "returned", code: "B", by: "Architect", at: T0 }));
ok(run(b, "field_transition", { id: sub.id, to: "closed", by: "Contractor", at: "2026-03-12T09:00:00Z" }));

// ---------- inspection fails -> NCR drafted from it -> root cause, action, verified by another person
const ir = ok(run(b, "field_record", { type: "inspection", title: "Blockwork before plaster, level 1", itp_point: "hold", elements: [W1], zone: "L1", by: "Contractor", at: T0 }));
ok(run(b, "field_transition", { id: ir.id, to: "requested", by: "Contractor", at: T0 }));
const insp = ok(run(b, "field_transition", { id: ir.id, to: "inspected", result: "fail", response: "Bed joints over 15 mm on the east wall", by: "Engineer", at: T0 }));
assert.match(insp.next, /field_draft/);
const ncr = ok(run(b, "field_draft", { from: { kind: "inspection", id: ir.id }, by: "Engineer", at: T0 }));
assert.equal(ncr.type, "ncr"); assert.deepEqual(ncr.elements, [W1]); assert.match(ncr.description, /Bed joints over 15 mm/); assert.deepEqual(ncr.contract_refs.map((c) => c.clause), ["7.5", "7.6", "4.9"]);
ok(run(b, "field_transition", { id: ncr.id, to: "open", by: "Engineer", at: T0 }));
no(run(b, "field_transition", { id: ncr.id, to: "action_proposed", by: "Contractor" }), "bad_arg", /root_cause/);
ok(run(b, "field_transition", { id: ncr.id, to: "action_proposed", root_cause: "Mortar batching not controlled", corrective_action: "Rake out and repoint; gauge boxes on site", by: "Contractor", at: T0 }));
no(run(b, "field_transition", { id: ncr.id, to: "verified", by: "Engineer" }), "forbidden");
ok(run(b, "field_transition", { id: ncr.id, to: "verified", by: "QA manager", at: T0 }));

// ---------- permits: prerequisites, conflicting work in one zone, window
const p1 = ok(run(b, "field_record", { type: "permit", permit_type: "confined_space", title: "Entry to the sump", zone: "B1-sump", valid_from: "2026-03-03T07:00:00Z", valid_to: "2026-03-03T17:00:00Z", checklist: Object.fromEntries(PERMITS.confined_space.map((q) => [q, true])), by: "Supervisor", at: T0 }));
ok(run(b, "field_transition", { id: p1.id, to: "requested", by: "Supervisor", at: T0 })); ok(run(b, "field_transition", { id: p1.id, to: "approved", by: "Permit authority", at: T0 }));
const p2 = ok(run(b, "field_record", { type: "permit", permit_type: "hot_work", title: "Weld the sump ladder", zone: "B1-sump", valid_from: "2026-03-03T13:00:00Z", valid_to: "2026-03-03T15:00:00Z", by: "Fabricator", at: T0 }));
ok(run(b, "field_transition", { id: p2.id, to: "requested", by: "Fabricator", at: T0 }));
no(run(b, "field_transition", { id: p2.id, to: "approved", by: "Permit authority" }), "bad_arg", /confirm before approval: Combustibles/);
ok(run(b, "field_record", { id: p2.id, checklist: Object.fromEntries(PERMITS.hot_work.map((q) => [q, true])), by: "Fabricator" }));
no(run(b, "field_transition", { id: p2.id, to: "approved", by: "Permit authority" }), "would_overlap", /hot_work and confined_space must not run together in B1-sump/);
no(run(b, "field_transition", { id: p1.id, to: "approved", by: "x" }), "bad_arg", /can go to active, cancelled/);
no(run(b, "field_transition", { id: p1.id, to: "active", at: "2026-03-04T08:00:00Z" }), "bad_arg", /outside the permit window/);
ok(run(b, "field_transition", { id: p1.id, to: "active", at: "2026-03-03T08:00:00Z" }));
const pc = ok(run(b, "permit_check", { zone: "B1-sump", at: "2026-03-03T10:00:00Z" })); assert.equal(pc.permits.length, 1); assert.equal(pc.conflicts.length, 0);
no(run(b, "field_record", { type: "permit", permit_type: "hot_work", title: "Long permit", zone: "L1", valid_from: "2026-03-01", valid_to: "2026-03-20" }), "bad_arg", /7 days/);

// review fixes: editing an approved permit's safety fields withdraws the approval; expiry is checked to the minute
{ const p3 = ok(run(b, "field_record", { type: "permit", permit_type: "work_at_height", title: "Façade access", zone: "L2-west", valid_from: "2026-03-05T07:00:00Z", valid_to: "2026-03-05T17:00:00Z", checklist: Object.fromEntries(PERMITS.work_at_height.map((q) => [q, true])), by: "Supervisor", at: T0 }));
  ok(run(b, "field_transition", { id: p3.id, to: "requested", by: "Supervisor", at: T0 })); ok(run(b, "field_transition", { id: p3.id, to: "approved", by: "Permit authority", at: T0 }));
  const ed = ok(run(b, "field_record", { id: p3.id, zone: "B1-sump", by: "Supervisor", at: T0 })); assert.equal(ed.status, "requested"); assert.equal(ed.approved_by, null);
  ok(run(b, "field_record", { id: p3.id, title: "Façade access, west", by: "Supervisor", at: T0 })); assert.equal(b.extra.field.records[p3.id].status, "requested", "a title edit is not safety-critical but approval stays withdrawn");
  ok(run(b, "field_transition", { id: p3.id, to: "approved", by: "Permit authority", at: T0 }));
  assert.ok(!ok(run(b, "field_register", { type: "permit", overdue: true, as_of: "2026-03-05T16:00:00Z" })).records.some((r) => r.id === p3.id));
  assert.ok(ok(run(b, "field_register", { type: "permit", overdue: true, as_of: "2026-03-05T18:00:00Z" })).records.some((r) => r.id === p3.id), "17:00 expiry is overdue at 18:00 the same day");
  ok(run(b, "field_transition", { id: p3.id, to: "cancelled", by: "Supervisor", at: T0 })); }
// the NCR drafted from a failed inspection keeps the inspection's activity
ok(run(b, "auto_sequence", { start: "2026-03-02" })); const actX = Object.keys(b.extra.time.activities)[0];
{ const ir2 = ok(run(b, "field_record", { type: "inspection", title: "Slab reinforcement before pour", activity: actX, by: "Contractor", at: T0 }));
  ok(run(b, "field_transition", { id: ir2.id, to: "requested", by: "Contractor", at: T0 })); ok(run(b, "field_transition", { id: ir2.id, to: "inspected", result: "fail", response: "Cover short", by: "Engineer", at: T0 }));
  assert.equal(ok(run(b, "field_draft", { from: { kind: "inspection", id: ir2.id }, by: "Engineer", at: T0 })).activity, actX); }
// ---------- draft an RFI from a real clash
ok(run(b, "mass", { outline: [[1000, -500], [1300, -500], [1300, 500], [1000, 500]], height: 2500, discipline: "S", name: "Column C1" }));
ok(run(b, "mass", { outline: [[0, -100], [3000, -100], [3000, 100], [0, 100]], base: 2000, height: 300, discipline: "M", name: "Duct D1" }));
const cl = ok(run(b, "clash_model", { a: "S", b: "M" })); assert.ok(cl.clashes.length >= 1);
const dr = ok(run(b, "field_draft", { from: { kind: "clash", clash: cl.clashes[0] }, assigned_to: "MEP coordinator", by: "BIM coordinator", at: T0 }));
assert.equal(dr.type, "rfi"); assert.match(dr.title, /Clash: (Column C1|Duct D1) with (Duct D1|Column C1)/); assert.match(dr.description, /overlap about 0\.\d{3} m³/);

// ---------- contract references, both forms
assert.deepEqual(ok(run(b, "contract_refs", { contract: "nec4", event: "rfi_late" })).clauses.map((c) => c.clause), ["13.3", "60.1(6)"]);
assert.deepEqual(ok(run(b, "contract_refs", { contract: "nec4", event: "ncr" })).clauses.map((c) => c.clause), ["43", "44", "45"]);
no(run(b, "contract_refs", { contract: "jct", event: "rfi" }), "bad_arg");

// ---------- register: KPIs, overdue, xlsx
const open2 = ok(run(b, "field_record", { type: "rfi", title: "Door ironmongery schedule", assigned_to: "Architect", description: "Which set for D3?", by: "Site engineer", at: "2026-02-01T09:00:00Z" }));
ok(run(b, "field_transition", { id: open2.id, to: "open", by: "Site engineer", at: "2026-02-01T09:00:00Z" }));
const reg = ok(run(b, "field_register", { as_of: "2026-03-15" }));
assert.equal(reg.kpi.rfi.total, 3); assert.equal(reg.kpi.rfi.open, 2); assert.equal(reg.kpi.rfi.overdue, 1); assert.equal(reg.kpi.rfi.avg_days_to_close, 4);
assert.equal(reg.kpi.submittal.avg_days_to_close, 10); const od = ok(run(b, "field_register", { type: "rfi", overdue: true, as_of: "2026-03-15" })); assert.deepEqual(od.records.map((r) => r.id), [open2.id]);
assert.deepEqual(ok(run(b, "field_register", { type: "permit", overdue: true, as_of: "2026-03-15" })).records.map((r) => r.id), [p1.id, p2.id], "permits past their window and not closed"); assert.equal(od.records[0].days_overdue, 35, "due 8 Feb, as of 15 Mar");
assert.equal(Buffer.from(ok(run(b, "field_register", { format: "xlsx" })).base64, "base64").subarray(0, 2).toString(), "PK");

// ---------- open items feed delay risk for the activity whose elements they touch
const act = Object.values(b.extra.time.activities).find((a) => (a.elements || []).includes(W1)) || Object.values(b.extra.time.activities).find((a) => (a.elements || []).some((e) => b.cost.elements().get(e)?.globalId === b.cost.elements().get(W1)?.globalId));
ok(run(b, "field_record", { id: open2.id, elements: [W1], by: "Site engineer" }));
ok(run(b, "progress", { data_date: "2026-03-15" }));
const risk = ok(run(b, "delay_risk", { iterations: 100 })); const ra = risk.activities.find((x) => x.id === act.id);
assert.ok(ra.reasons.some((x) => x.includes(open2.id) && /overdue/.test(x)), JSON.stringify(ra.reasons));

// ---------- agents draft as proposals; replay and save/load keep records and their dates
const ag = run(b, "field_draft", { from: { kind: "elements", elements: [W1], question: "Confirm the wall build-up." } }, "agent:site-assistant"); assert.ok(ag.ok && ag.proposal);
const n0 = Object.keys(b.extra.field.records).length; b.applyProposal(ag.proposal); assert.equal(Object.keys(b.extra.field.records).length, n0 + 1);
const saved = ok(run(b, "save")); const b2 = installCore(new Bus()); ok(run(b2, "load_project", { project: saved }));
assert.deepEqual(ok(run(b2, "field_register", { as_of: "2026-03-15" })), ok(run(b, "field_register", { as_of: "2026-03-15" })));
const b3 = installCore(new Bus()); for (const e of b.log) b3.execute({ id: e.id + "-r", name: e.name, args: structuredClone(e.args), actor: e.actor, apply: true });
assert.deepEqual(b3.extra.field.records[rfi.id], b.extra.field.records[rfi.id], "replay keeps the stamped dates");

console.log(`ok field: RFI/submittal/IR/NCR/permit workflows with separation of duties, ${reg.records.length} records, clash -> RFI, IR -> NCR, permit conflict refused, FIDIC/NEC refs, overdue -> delay risk, replay identical`);

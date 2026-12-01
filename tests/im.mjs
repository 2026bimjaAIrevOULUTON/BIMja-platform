// ISO 19650 information management: setup, standard and naming (check + fix), requirements, teams, matrix, TIDP/MIDP
// checks, CDE transitions and revisions, LOIN -> IDS (well-formed, XSD element names) and model checks, props,
// security triage, H&S, BEP, shared parameters, audit scoring before/after, baseline, export, agent approval, replay.
import assert from "node:assert/strict";
import { Bus } from "../src/core/bus.js";
import { installCore } from "../src/core/handlers.js";
import { SAMPLE_HOUSE } from "../src/app/sample-house.js";
import { checkName, fixName, nextRevision, defaultStandard } from "../src/im/standard.js";

const mk = () => { const b = installCore(new Bus()); b.execute({ name: "script", args: { commands: SAMPLE_HOUSE }, actor: "human" }); return b; };
const run = (b, n, a = {}, actor = "human") => b.execute({ name: n, args: a, actor });
const ok = (r) => { assert.ok(r.ok, JSON.stringify(r.refusals || r).slice(0, 400)); return r.data; };
const refusal = (r) => r.refusals?.[0]?.code;

// --- pure functions
const std = defaultStandard("PRJ"); std.fields[1].codes = { BJA: "BIMja" };
assert.ok(checkName(std, "PRJ-BJA-ZZ-ZZ-M3-A-0001").ok);
const bad = checkName(std, "PRJ-BJA-ZZ-ZZ-Q9-A-12"); assert.ok(!bad.ok && bad.problems.some((p) => p.field === "form") && bad.problems.some((p) => p.field === "number"));
assert.ok(!checkName(std, "PRJ-BJA-M3-A-0001").ok, "wrong field count");
const fx = fixName(std, "prj_bja_zz_zz_m3_a_1.rvt"); assert.equal(fx.to, "PRJ-BJA-ZZ-ZZ-M3-A-0001"); assert.ok(fx.ok);
const fx2 = fixName(std, "PRJ-BJA-ZZ-ZZ-M33-A-7"); assert.equal(fx2.to.split("-")[4], "M3", "nearest form code"); assert.equal(fx2.to.split("-")[6], "0007");
assert.equal(nextRevision("P01"), "P02"); assert.equal(nextRevision("P01", { minor: true }), "P01.01"); assert.equal(nextRevision("P01.03", { minor: true }), "P01.04");
assert.equal(nextRevision(null, { contractual: true }), "C01"); assert.equal(nextRevision("C01", { contractual: true }), "C02");

// --- setup and requirements
const b = mk();
const st = ok(run(b, "im_setup", { project_code: "PRJ", originator: "BJA", heritage: true, twin: true, milestones: [{ id: "M1", date: "2027-01-31", description: "Stage 2" }, { id: "M2", date: "2027-04-30" }] }));
assert.equal(st.example_name, "PRJ-BJA-ZZ-ZZ-AF-A-0001".replace("AF", Object.keys(std.fields[4].codes)[0]));
assert.ok(st.requirements >= 12, "starter requirements incl. heritage and twin");
const audit0 = ok(run(b, "im_audit")); assert.ok(audit0.findings.some((f) => f.area === "BEP") && audit0.findings.some((f) => f.area === "LOIN"));
assert.equal(refusal(run(b, "im_requirement", { kind: "XIR", text: "x" })), "bad_arg");
const req = ok(run(b, "im_requirement", { kind: "EIR", id: "EIR-DOORS", text: "Door schedule with fire ratings at M2", milestone: "M2" })); assert.equal(req.id, "EIR-DOORS");
ok(run(b, "im_standard", { field: "functional", codes: { BLA: "Block A", BLB: "Block B" } }));
assert.equal(refusal(run(b, "im_standard", { field: "nope" })), "bad_arg");

// --- teams, matrix, TIDP, MIDP
ok(run(b, "im_team", { id: "ARC", name: "Architecture", discipline: "A", lead: true }));
ok(run(b, "im_team", { id: "STR", name: "Structures", discipline: "S" }));
const mx = ok(run(b, "im_matrix")); assert.ok(mx.rows > 0 && mx.matrix.every((r) => r.raci[r.task_team] === "R"));
assert.equal(refusal(run(b, "im_tidp", { rows: [{ task_team: "MEP", name: "PRJ-BJA-ZZ-ZZ-M3-M-0001" }] })), "no_such_element");
ok(run(b, "im_loin", { rows: [{ id: "LOIN-DOOR", object: { ifc_class: "IfcDoor" }, purpose: "Asset register", milestone: "M2", properties: [{ pset: "Pset_DoorCommon", name: "FireRating" }, { pset: "Pset_DoorCommon", name: "Reference" }], classification_required: "Uniclass 2015" }] }));
const td = ok(run(b, "im_tidp", { rows: [
  { task_team: "ARC", name: "PRJ-BJA-ZZ-ZZ-M3-A-0001", title: "Architectural model", milestone: "M1", due: "2027-01-20", loin: "LOIN-DOOR" },
  { task_team: "ARC", name: "PRJ-BJA-ZZ-ZZ-DR-A-0101", title: "Elevations", milestone: "M1", due: "2027-02-10", predecessors: ["PRJ-BJA-ZZ-ZZ-M3-A-0001"] },
  { task_team: "STR", name: "prj-bja-zz-zz-m3-s-1", title: "Structural model", milestone: "M2", due: "2027-04-01" },
] }));
assert.deepEqual(td.names_failing, ["prj-bja-zz-zz-m3-s-1"]);
const midp = ok(run(b, "im_midp")); assert.equal(midp.rows.length, 3); assert.deepEqual(midp.teams.sort(), ["ARC", "STR"]);
assert.ok(midp.issues.some((i) => /after milestone M1/.test(i.issue)), "due after milestone flagged");
assert.ok(midp.issues.some((i) => /does not meet/.test(i.issue)), "bad name flagged");
assert.ok(midp.issues.some((i) => /without a level of information need/.test(i.issue)), "model without LOIN flagged");
const mx2 = ok(run(b, "im_midp", { format: "xlsx" })); assert.ok(Buffer.from(mx2.base64, "base64").subarray(0, 2).toString() === "PK");
const nm = ok(run(b, "im_naming", { fix: true })); const f1 = nm.results.find((r) => !r.ok); assert.equal(f1.suggestion.to, "PRJ-BJA-ZZ-ZZ-M3-S-0001");
ok(run(b, "im_container", { containers: [{ name: "prj-bja-zz-zz-m3-s-1", rename: "PRJ-BJA-ZZ-ZZ-M3-S-0001" }] }));

// --- CDE transitions
const C = "PRJ-BJA-ZZ-ZZ-DR-A-0101";
assert.equal(refusal(run(b, "im_transition", { name: C, to: "published", approved_by: "Client" })), "bad_arg", "wip cannot jump to published");
assert.equal(refusal(run(b, "im_transition", { name: C, to: "shared", status: "A1" })), "bad_arg", "A1 is a published status");
let t = ok(run(b, "im_transition", { name: C, to: "shared", status: "S3", by: "ARC" })); assert.equal(t.containers[0].status, "S3");
assert.equal(refusal(run(b, "im_transition", { name: C, to: "published" })), "bad_arg", "publishing needs acceptance");
t = ok(run(b, "im_transition", { name: C, to: "published", status: "A2", approved_by: "Client rep" })); assert.deepEqual([t.containers[0].state, t.containers[0].revision], ["published", "C01"]);
t = ok(run(b, "im_transition", { name: C, to: "wip" })); assert.equal(t.containers[0].status, "S0");
t = ok(run(b, "im_transition", { name: C, to: "shared", status: "S2" })); t = ok(run(b, "im_transition", { name: C, to: "published", status: "A2", approved_by: "Client rep" })); assert.equal(t.containers[0].revision, "C02");

// --- LOIN check on the sample house, props fix it, IDS export
const chk = ok(run(b, "im_check")); assert.ok(chk.checked > 0 && chk.failed === chk.checked, "doors lack fire rating and classification");
const doors = chk.failures.map((f) => f.element);
ok(run(b, "im_props", { elements: doors, properties: { Pset_DoorCommon: { FireRating: "FD30" }, Classification: { Code: "Pr_30_59_24", System: "Uniclass 2015" } } }));
const chk2 = ok(run(b, "im_check")); assert.equal(chk2.failed, 0, JSON.stringify(chk2.failures[0]));
assert.equal(refusal(run(b, "im_props", { element: "NOPE", properties: { A: { b: 1 } } })), "no_such_element");
const ids = ok(run(b, "im_ids", { date: "2027-01-01" }));
assert.ok(ids.text.startsWith("<?xml") && /<ids:ids [^>]*xmlns:ids="http:\/\/standards.buildingsmart.org\/IDS"/.test(ids.text) && /<ids:specification name="LOIN-DOOR/.test(ids.text) && /IFCDOOR/.test(ids.text) && /<ids:baseName><ids:simpleValue>FireRating/.test(ids.text));
const open = (ids.text.match(/<ids:[a-zA-Z]+[ >]/g) || []).length, close = (ids.text.match(/<\/ids:[a-zA-Z]+>/g) || []).length; assert.equal(open, close, "balanced IDS tags");

// --- security, H&S, risks, BEP, shared parameters
const sec = ok(run(b, "im_security", { answers: { public_function: true, commercial: true } })); assert.equal(sec.level, "ST3");
assert.equal(ok(run(b, "im_security", { answers: { commercial: true } })).level, "ST2");
ok(run(b, "im_hs", { hazard: "Work at height at the roof edge", treatment: "Guard rail" }));
ok(run(b, "im_risk", { text: "No measured survey; geometry approximate", mitigation: "Provenance on every element" }));
const bep = ok(run(b, "im_bep", { stage: "pre" })); for (const h of ["## 1.", "## 5. Information standard", "## 7. Level of information need", "## 9. Security", "## 10. Health"]) assert.ok(bep.text.includes(h), h);
assert.ok(bep.text.includes("PRJ-BJA-ZZ-ZZ-"), "example name in BEP");
const sp = ok(run(b, "im_shared_parameters")); assert.ok(sp.text.startsWith("# This is a Revit shared parameter file.") && /\*PARAM\tGUID\tNAME\tDATATYPE/.test(sp.text) && /\tFireRating\t/.test(sp.text));
const guids = [...sp.text.matchAll(/^PARAM\t([0-9a-f-]{36})\t/gm)].map((m) => m[1]); assert.equal(new Set(guids).size, guids.length, "unique GUIDs"); assert.ok(guids.every((g) => /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(g)));
assert.equal(ok(run(b, "im_shared_parameters")).text, sp.text, "deterministic");

// --- audit improves, baseline, status, export
const audit1 = ok(run(b, "im_audit")); assert.ok(audit1.score > audit0.score, `${audit1.score} > ${audit0.score}`); assert.ok(!audit1.findings.some((f) => f.area === "BEP" || f.area === "security"));
const base = ok(run(b, "im_baseline", { label: "Takeover" })); assert.match(base.hash, /^[0-9a-f]{32}$/);
const sts = ok(run(b, "im_status")); assert.equal(sts.security, "ST2"); assert.equal(sts.tidp, 3); assert.equal(sts.bep, "pre");
const ex = ok(run(b, "im_export")); assert.ok(ex.sheets.includes("MIDP") && ex.sheets.includes("Picklist form") && ex.sheets.includes("Status codes"));

// --- agents propose, people apply; replay rebuilds the same state
const r = run(b, "im_requirement", { kind: "AIR", text: "Plant equipment register" }, "agent:asset_manager");
assert.ok(r.ok && r.proposal, "agent write is a proposal"); assert.ok(!b.extra.im.requirements.some((x) => x.text === "Plant equipment register"));
b.applyProposal(r.proposal.id ?? r.proposal); assert.ok(b.extra.im.requirements.some((x) => x.text === "Plant equipment register"));
// name-based TIDP update keeps the row id, so predecessors still resolve
{ const bt = installCore(new Bus()); ok(run(bt, "im_setup", { project_code: "PRJ", originator: "BJA", milestones: [{ id: "M1", date: "2027-06-30" }] }));
  ok(run(bt, "im_team", { id: "ARC", name: "Architecture", discipline: "A", lead: true })); ok(run(bt, "im_team", { id: "STR", name: "Structures", discipline: "S" }));
  ok(run(bt, "im_tidp", { rows: [{ task_team: "ARC", name: "PRJ-BJA-ZZ-ZZ-M3-A-0001", milestone: "M1" }] }));
  const id0 = bt.extra.im.tidp[0].id;
  ok(run(bt, "im_tidp", { rows: [{ task_team: "STR", name: "PRJ-BJA-ZZ-ZZ-M3-S-0001", milestone: "M1", predecessors: [id0] }] }));
  ok(run(bt, "im_tidp", { rows: [{ task_team: "ARC", name: "PRJ-BJA-ZZ-ZZ-M3-A-0001", milestone: "M1", title: "Updated" }] }));
  assert.equal(bt.extra.im.tidp.length, 2); assert.equal(bt.extra.im.tidp.find((r) => r.title === "Updated").id, id0, "id kept on name update");
  assert.ok(!ok(run(bt, "im_midp")).issues.some((i) => /predecessor/.test(i.issue)), "predecessor still resolves"); }
const saved = ok(run(b, "save")); const b2 = installCore(new Bus()); ok(run(b2, "load_project", { project: saved }));
assert.equal(ok(run(b2, "im_status")).tidp, 3, "state persists with the project");
console.log(`ok im: naming check/fix, ${midp.issues.length} MIDP issues found, CDE C01->C02, IDS ${ids.specifications} spec, audit ${audit0.score}->${audit1.score}`);

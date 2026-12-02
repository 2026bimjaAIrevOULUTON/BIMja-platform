// Project controls: CPM against hand-worked answers (FS/SS/FF/SF, lags, constraints, progress), DCMA 14-point checks,
// EVM and earned schedule by hand, seeded Monte Carlo, commands end to end on the sample house (auto sequence ->
// cost-load from the 5D estimate -> baseline -> progress -> CPM/check/EVM/risk -> HTML/XLSX), the P6 sample, refusals,
// agent proposals and save/load.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Bus } from "../src/core/bus.js";
import { installCore } from "../src/core/handlers.js";
import { SAMPLE_HOUSE } from "../src/app/sample-house.js";
import { cpmPublic, dcma14, evm, delayRisk } from "../src/controls/controls.js";

const run = (b, n, a = {}, actor = "human") => b.execute({ name: n, args: a, actor });
const ok = (r) => { assert.ok(r.ok, JSON.stringify(r.refusals || r).slice(0, 400)); return r.data; };
const refusal = (r) => r.refusals?.[0]?.code;
const D = (n) => new Date(Date.parse("2027-01-01T00:00:00Z") + n * 864e5).toISOString().slice(0, 10);

// ---------- textbook network: A(3) -> B(4), A -> C(2), B,C -> D(3); critical A-B-D = 10 days, C float 2
const net = () => { const s = { activities: {}, links: [], wbs: {} }; const add = (id, st, d, budget) => (s.activities[id] = { id, name: id, start: D(st), finish: D(st + d), budget, elements: [] });
  add("A", 0, 3, 300); add("B", 3, 4, 400); add("C", 3, 2, 200); add("D", 7, 3, 300);
  s.links = [["A", "B"], ["A", "C"], ["B", "D"], ["C", "D"]].map(([f, t], i) => ({ id: `L${i}`, from: f, to: t, type: "FS", lag_hours: 0 })); return s; };
const fl = (c) => Object.fromEntries(c.activities.map((a) => [a.id, a.total_float_days]));
let c = cpmPublic(net());
assert.equal(c.finish, D(10)); assert.deepEqual(c.critical, ["A", "B", "D"]); assert.deepEqual(c.driving_path, ["A", "B", "D"]); assert.deepEqual(fl(c), { A: 0, B: 0, C: 2, D: 0 });
assert.equal(c.activities.find((a) => a.id === "C").free_float_days, 2);
// SS + 1 day lag: C starts day 1, float 4
{ const s = net(); s.links[1] = { id: "L1", from: "A", to: "C", type: "SS", lag_hours: 24 }; const r = cpmPublic(s); assert.equal(r.activities.find((a) => a.id === "C").early_start, D(1)); assert.equal(fl(r).C, 4); }
// FF: D must finish 2 days after C finishes (C finishes day 5 -> D finish >= 7, not binding); make it binding with lag 6 days
{ const s = net(); s.links[3] = { id: "L3", from: "C", to: "D", type: "FF", lag_hours: 6 * 24 }; const r = cpmPublic(s); assert.equal(r.finish, D(11)); assert.deepEqual(r.critical.sort(), ["A", "C", "D"]); }
// SF: D finishes no earlier than C starts + 12 days -> finish day 15
{ const s = net(); s.links[3] = { id: "L3", from: "C", to: "D", type: "SF", lag_hours: 12 * 24 }; assert.equal(cpmPublic(s).finish, D(15)); }
// constraints: SNET pushes, FNLT before the forecast gives negative float
{ const s = net(); s.activities.C.constraint = { type: "SNET", date: D(6) }; const r = cpmPublic(s); assert.equal(r.finish, D(11)); assert.ok(r.critical.includes("C"));
  const s2 = net(); s2.activities.D.constraint = { type: "FNLT", date: D(9) }; const r2 = cpmPublic(s2); assert.equal(fl(r2).D, -1); assert.equal(fl(r2).A, -1); }
// logic loop is refused with the activities named
assert.throws(() => cpmPublic({ ...net(), links: [...net().links, { id: "X", from: "D", to: "A", type: "FS" }] }), /logic loop between activities A, B, C, D/);

// ---------- progress: A done a day late, B 25% at the data date
const prog = () => { const s = net(); Object.assign(s.activities.A, { actual_start: D(0), actual_finish: D(4), percent: 1, actual_cost: 350 }); Object.assign(s.activities.B, { actual_start: D(4), percent: 0.25, actual_cost: 150 }); return s; };
const BL = { activities: Object.fromEntries(Object.values(net().activities).map((a) => [a.id, { start: a.start, finish: a.finish, budget: a.budget }])) };
c = cpmPublic(prog(), { data_date: D(6) });
// B: 3 days remaining from the data date -> day 9; C starts at the data date -> day 8 (float 1); D day 9 -> 12
assert.equal(c.finish, D(12)); assert.deepEqual(fl(c), { A: null, B: 0, C: 1, D: 0 }); assert.deepEqual(c.critical, ["B", "D"]);
// out-of-sequence progress (B started before A finished): progress override, no spurious negative float.
// Day 4: A 50% -> finishes 5.5; B 30% -> 6.8; C after A 5.5-7.5; D after C 7.5-10.5. Critical A-C-D, B float 0.7
{ const s = net(); Object.assign(s.activities.A, { actual_start: D(0), percent: 0.5 }); Object.assign(s.activities.B, { actual_start: D(2), percent: 0.3 });
  const r = cpmPublic(s, { data_date: D(4) }); assert.deepEqual(fl(r), { A: 0, B: 0.7, C: 0, D: 0 }); assert.deepEqual(r.critical, ["A", "C", "D"]); }
// EVM by hand at day 6: PV = A 300 + B 400x(3/4... baseline B day 3-7 => 3/4) 300 + C 200 = 800; EV = 300 + 100 = 400; AC = 500
const e = evm(prog(), { data_date: D(6), baseline: BL });
assert.deepEqual([e.BAC, e.PV, e.EV, e.AC, e.SPI, e.CPI, e.EAC], [1200, 800, 400, 500, 0.5, 0.8, 1500]);
// earned schedule: PV reached 400 at day 3.5 (A done day 3, then B+C earn 200/day) -> SPI(t) 3.5/6
assert.equal(e.earned_schedule.ES_days, 3.5); assert.equal(e.earned_schedule.SPI_t, 0.583);
// review fixes: FNET holds on a started activity; spend on unbudgeted work counts; a frozen zero budget stays zero
{ const s = net(); Object.assign(s.activities.B, { actual_start: D(3), percent: 0.5, constraint: { type: "FNET", date: D(12) } }); assert.equal(cpmPublic(s, { data_date: D(5) }).activities.find((a) => a.id === "B").early_finish, D(12)); }
{ const s = prog(); s.activities.D.budget = 0; s.activities.D.actual_cost = 100; const e2 = evm(s, { data_date: D(6), baseline: BL }); assert.equal(e2.AC, 600, "D's spend counts even with a zero budget");
  const BL0 = structuredClone(BL); BL0.activities.C.budget = 0; const s2 = prog(); s2.activities.C.budget = 500; s2.activities.C.percent = 1; s2.activities.C.actual_finish = D(5); s2.activities.C.actual_start = D(4);
  assert.equal(evm(s2, { data_date: D(6), baseline: BL0 }).BAC, 1000, "BAC from the frozen baseline: C stays 0"); }
{ const s = net(); for (const a of Object.values(s.activities)) a.budget = 0; s.activities.D.budget = 300; s.activities.A.actual_cost = 50; const e3 = evm(s, { data_date: D(2) }); assert.equal(e3.AC, 50); assert.ok(e3.warnings.some((w) => /actual cost but no budget \(A\)/.test(w))); }
// DCMA
const q = dcma14(prog(), { data_date: D(6), baseline: BL }); const chk = (n) => q.checks.find((x) => x.n === n);
assert.equal(chk(12).finish_moved_days, 600); assert.equal(chk(12).pass, true);
assert.equal(chk(13).value, 0.667, "CPLI = (6 - 2) / 6"); assert.equal(chk(14).value, 0.5, "BEI: 1 done of 2 due");
assert.equal(chk(11).count, 2); assert.equal(chk(9).pass, false, "C left with a planned start before the data date");
assert.equal(chk(1).pass, true); assert.equal(chk(4).pass, true);
{ const s = net(); s.links.push({ id: "N", from: "A", to: "D", type: "SS", lag_hours: -24 }); const q2 = dcma14(s); assert.equal(q2.checks[1].pass, false, "lead found"); assert.equal(q2.checks[3].pass, false, "4 of 5 FS < 90%"); }
// risk: seeded and repeatable; the in-progress critical activity ranks first with its reasons
const r1 = delayRisk(prog(), { data_date: D(6), baseline: BL, iterations: 300 }), r2 = delayRisk(prog(), { data_date: D(6), baseline: BL, iterations: 300 });
assert.deepEqual(r1, r2, "seeded"); assert.equal(r1.activities[0].id, "B"); assert.ok(r1.activities[0].reasons.some((x) => /25% done vs 75% planned/.test(x)));
assert.equal(r1.probability_on_time, 0); assert.ok(r1.p50 <= r1.p80 && r1.p80 <= r1.p90);

// ---------- commands end to end on the sample house
const b = installCore(new Bus()); b.execute({ name: "script", args: { commands: SAMPLE_HOUSE }, actor: "human" });
assert.equal(refusal(run(b, "cpm")), "no_such_element");
ok(run(b, "auto_sequence", { start: "2026-01-05" }));
ok(run(b, "cost", { sample: true }));
const bud = ok(run(b, "budget", { from_estimate: true })); assert.ok(bud.budget > 0 && bud.activities_loaded > 0);
const est = ok(run(b, "estimate")); assert.ok(Math.abs(bud.budget - est.total) / est.total < 0.02 || bud.priced_elements_not_scheduled > 0, `budget ${bud.budget} vs estimate ${est.total}`);
const bl = ok(run(b, "schedule_baseline", { name: "BL1" })); assert.equal(bl.active, "BL1");
assert.equal(refusal(run(b, "schedule_baseline", { name: "BL1" })), "bad_arg");
const acts = Object.values(b.extra.time.activities).sort((x, y) => (x.start < y.start ? -1 : 1));
const mid = new Date((Date.parse(acts[0].start) + Date.parse(acts[acts.length - 1].finish)) / 2).toISOString().slice(0, 10);
const done = acts.filter((a) => a.finish.slice(0, 10) < mid);
ok(run(b, "progress", { data_date: mid, updates: [...done.slice(0, -1).map((a) => ({ activity: a.id, percent: 100, actual_finish: a.finish.slice(0, 10), actual_cost: a.budget * 1.1 })), { activity: done[done.length - 1].id, percent: 50, actual_cost: done[done.length - 1].budget * 0.6 }] }));
assert.equal(refusal(run(b, "progress", { updates: [{ activity: acts[0].id, actual_finish: "2099-01-01" }] })), "bad_arg", "actual after the data date");
assert.equal(refusal(run(b, "progress", { updates: [{ activity: "nope", percent: 10 }] })), "no_such_element");
const cp = ok(run(b, "cpm")); assert.equal(cp.data_date, mid); assert.ok(cp.critical.length > 0 && cp.finish >= bl.finish);
const sc = ok(run(b, "schedule_check")); assert.equal(sc.checks.length, 14); assert.ok(sc.assessed >= 12);
const ev = ok(run(b, "evm")); assert.ok(ev.SPI < 1 && ev.CPI < 1, `behind and over: SPI ${ev.SPI} CPI ${ev.CPI}`); assert.equal(ev.baseline, "BL1"); assert.equal(ev.history.length, 1);
const rk = ok(run(b, "delay_risk", { iterations: 200 })); assert.ok(rk.p80 >= cp.finish.slice(0, 10) || rk.slip_days.p80 >= -0.5);
const html = ok(run(b, "controls_report", { format: "html" })).html; assert.ok(/<svg/.test(html) && /DCMA 14-point/.test(html) && /Driving critical path/.test(html) && !/undefined|NaN/.test(html), "dashboard renders cleanly");
const xl = ok(run(b, "controls_report", { format: "xlsx" })); assert.ok(Buffer.from(xl.base64, "base64").subarray(0, 2).toString() === "PK");
// agent progress is a proposal until a person applies it
const ap = run(b, "progress", { updates: [{ activity: acts[acts.length - 1].id, percent: 5 }] }, "agent:planner"); assert.ok(ap.ok && ap.proposal);
assert.ok(!b.extra.time.activities[acts[acts.length - 1].id].percent); b.applyProposal(ap.proposal.id ?? ap.proposal); assert.equal(b.extra.time.activities[acts[acts.length - 1].id].percent, 0.05);
// constraints through the activity command
ok(run(b, "activity", { id: acts[acts.length - 1].id, constraint_type: "FNLT", constraint_date: acts[0].start.slice(0, 10) }));
assert.ok(ok(run(b, "schedule_check")).checks.find((x) => x.n === 7).count > 0, "an impossible finish constraint gives negative float");
// save / load keeps baseline, progress and history
const saved = ok(run(b, "save")); const b2 = installCore(new Bus()); ok(run(b2, "load_project", { project: saved }));
assert.deepEqual(ok(run(b2, "evm")).EV, ok(run(b, "evm")).EV);

// ---------- the P6 sample imports and runs through every check
const p6 = installCore(new Bus()); ok(run(p6, "schedule_import", { xml: readFileSync("public/schedules/sample-house.p6.xml", "utf8") }));
const pc = ok(run(p6, "cpm")); const pq = ok(run(p6, "schedule_check", { data_date: pc.start }));
assert.equal(pc.activities.length, 14); assert.equal(pq.checks.length, 14);

console.log(`ok controls: CPM (FS/SS/FF/SF, lags, constraints, progress) matches hand results, EVM ${e.SPI}/${e.CPI}, ES ${e.earned_schedule.ES_days} d, DCMA 14 (house ${sc.passed}/${sc.assessed}), P80 ${rk.p80}, dashboard + workbook`);

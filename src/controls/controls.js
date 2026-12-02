// Project controls on top of the 4D schedule (bus.extra.time): progress-aware critical path (CPM), the DCMA 14-point
// schedule assessment, earned value with earned schedule, Monte Carlo delay risk and explainable activity risk scores.
// Pure and deterministic (seeded): the same functions drive the app, MCP, the runner and the tests.
//
// Working calendars (calendar.js): each activity works on its own calendar (activity.calendar, else the schedule
// default, else 24/7). Durations, remaining durations and float are working time of the activity's calendar; lags run
// on the predecessor's calendar (the P6 default). Days in results are working days of that calendar (its hours per day).
// A schedule without calendars runs 24/7 exactly as before.
import { toMs, isoDate } from "../time/schedule.js";
import { calendarsOf } from "./calendar.js";

const DAY = 86400000;
const fail = (m, code = "bad_arg") => { throw Object.assign(new Error(m), { code }); };
const d1 = (ms) => Math.round((ms / DAY) * 10) / 10; // ms -> days, 1 decimal
const r2 = (n) => Math.round(n * 100) / 100;
const r3 = (n) => Math.round(n * 1000) / 1000;
const date = (ms) => (Number.isFinite(ms) ? isoDate(ms).slice(0, 10) : null);
export const HARD_CONSTRAINTS = ["MSO", "MFO", "SNLT", "FNLT"];
export const CONSTRAINTS = ["SNET", "FNET", ...HARD_CONSTRAINTS];

/** Percent complete as a fraction 0..1 (P6 imports give fractions; people type 0-100). */
export const frac = (p) => (p == null || p === "" ? 0 : +p > 1 ? Math.min(1, +p / 100) : Math.max(0, +p));
const isDone = (a) => !!a.actual_finish || frac(a.percent) >= 1;
const isStarted = (a) => !!a.actual_start || frac(a.percent) > 0;

/** Duration in ms: planned (finish - start). */

/**
 * Critical path method with progress.
 * - Done activities sit at their actual dates.
 * - Started activities: actual start; remaining duration = planned x (1 - % complete), forecast from the data date.
 * - Not started: no earlier than the data date, their predecessors and any constraint; an activity with no
 *   predecessors starts at its own planned start (an implicit start-no-earlier-than, which the DCMA logic check flags).
 * Links: FS, SS, FF, SF with lag hours. Returns per-activity early/late dates, total and free float, the critical path
 * and the forecast finish. Fails on a logic loop, naming it.
 */
export function cpm(schedule, { data_date = null, extra = {} } = {}) {
  const acts = Object.values(schedule.activities || {}); if (!acts.length) fail("no schedule yet: add activities or schedule_import", "no_such_element");
  const DD = data_date ? toMs(data_date) : NaN; if (data_date && !Number.isFinite(DD)) fail(`bad data_date ${data_date}`);
  const A = new Map(acts.map((a) => [a.id, a]));
  const links = (schedule.links || []).filter((l) => A.has(l.from) && A.has(l.to));
  const preds = new Map(acts.map((a) => [a.id, []])), succs = new Map(acts.map((a) => [a.id, []]));
  for (const l of links) { preds.get(l.to).push(l); succs.get(l.from).push(l); }
  // topological order (Kahn), stable by id
  const indeg = new Map(acts.map((a) => [a.id, preds.get(a.id).length])); const order = [];
  const q = acts.filter((a) => !indeg.get(a.id)).map((a) => a.id).sort();
  while (q.length) { const id = q.shift(); order.push(id); for (const l of succs.get(id)) { indeg.set(l.to, indeg.get(l.to) - 1); if (!indeg.get(l.to)) { q.push(l.to); q.sort(); } } }
  if (order.length < acts.length) { const loop = acts.filter((a) => indeg.get(a.id) > 0).map((a) => a.id); fail(`logic loop between activities ${loop.slice(0, 12).join(", ")}: break a link`); }

  const CAL = calendarsOf(schedule); const calOf = new Map(acts.map((a) => [a.id, CAL.of(a)]));
  // time helpers on calendar k: s(t) snaps to the next working instant, f(t) to the end of the last working period,
  // add(t, w) moves forward w working ms (a finish), sub(t, w) back w working ms (a start), wb(a, b) working ms between
  const s_ = (k, t) => k.startAt(k.cum(t)), f_ = (k, t) => k.finishAt(k.cum(t));
  const add = (k, t, w) => (w ? k.finishAt(k.cum(t) + w) : t), sub = (k, t, w) => (w ? k.startAt(k.cum(t) - w) : t), wb = (k, a, b) => k.cum(b) - k.cum(a);
  const shift = (k, t, L) => (!L ? t : L > 0 ? k.finishAt(k.cum(t) + L) : k.startAt(k.cum(t) + L)); // lag on the predecessor calendar
  const unshift = (k, t, L) => (!L ? t : L > 0 ? k.startAt(k.cum(t) - L) : k.finishAt(k.cum(t) - L));
  const lagOf = (l) => (+l.lag_hours || 0) * 3600000;
  // a finish lower bound at instant t: t itself when it is working time (or a period end), otherwise the next working
  // instant, so a finish is never earlier than the logic or a constraint requires
  const lbF = (k, t) => { const f = f_(k, t); return f >= t ? t : s_(k, t); };
  const R = new Map(); // id -> result
  // the earliest start a predecessor link allows for activity r (already snapped to r's calendar)
  const reqStart = (l, r) => { const p = R.get(l.from), kp = calOf.get(l.from), k = r.k, L = lagOf(l);
    if (l.type === "SS") return s_(k, shift(kp, p.ES, L));
    if (l.type === "FF") return sub(k, f_(k, shift(kp, p.EF, L)), r.dur);
    if (l.type === "SF") return sub(k, f_(k, shift(kp, p.ES, L)), r.dur);
    return s_(k, shift(kp, p.EF, L)); };
  for (const id of order) {
    const a = A.get(id), k = calOf.get(id); const dur = wb(k, toMs(a.start), toMs(a.finish)) + (extra[id] || 0);
    const r = { id, k, dur: Math.max(0, dur), fixedStart: false, fixedFinish: false };
    if (isDone(a) && a.actual_start && a.actual_finish) { r.ES = toMs(a.actual_start); r.EF = toMs(a.actual_finish); r.fixedStart = r.fixedFinish = true; r.dur = Math.max(0, wb(k, r.ES, r.EF)); r.rem = 0; r.state = "done"; }
    else if (isDone(a)) { r.rem = 0; r.ES = toMs(a.actual_start || a.start); r.EF = toMs(a.actual_finish || a.finish); r.fixedStart = r.fixedFinish = true; r.state = "done"; }
    else if (isStarted(a)) { r.ES = toMs(a.actual_start || a.start); r.fixedStart = true; r.state = "in_progress";
      const rem = Math.max(0, wb(k, toMs(a.start), toMs(a.finish))) * (1 - frac(a.percent)) + (extra[id] || 0); /* extra = added remaining time (risk runs, CP test) */
      const from = Number.isFinite(DD) ? s_(k, Math.max(DD, r.ES)) : sub(k, add(k, r.ES, r.dur), rem); r.EF = add(k, from, rem);
      const c = a.constraint, cd = c ? toMs(c.date) : NaN; /* finish constraints still hold once started */
      if (c && Number.isFinite(cd) && ((c.type === "FNET" && r.EF < cd) || c.type === "MFO")) r.EF = cd; r.from = from; r.rem = Math.max(0, wb(k, from, r.EF)); }
    else {
      let es = preds.get(id).length ? -Infinity : s_(k, toMs(a.start)); let minEF = -Infinity;
      for (const l of preds.get(id)) { const t = reqStart(l, r); if (t > es) es = t;
        if (l.type === "FF" || l.type === "SF") { const p = R.get(l.from); const b = lbF(k, shift(calOf.get(l.from), l.type === "FF" ? p.EF : p.ES, lagOf(l))); if (b > minEF) minEF = b; } }
      if (Number.isFinite(DD) && es < DD) es = s_(k, DD);
      const c = a.constraint; const cd = c ? toMs(c.date) : NaN;
      if (c && Number.isFinite(cd)) {
        if (c.type === "SNET" && es < cd) es = s_(k, cd);
        if (c.type === "FNET") { if (add(k, es, r.dur) < cd) es = sub(k, f_(k, cd), r.dur); minEF = Math.max(minEF, lbF(k, cd)); }
        if (c.type === "MSO") es = s_(k, cd);
        if (c.type === "MFO") es = sub(k, f_(k, cd), r.dur);
      }
      r.ES = es; r.EF = Math.max(r.dur ? add(k, es, r.dur) : es, c?.type === "MFO" ? -Infinity : minEF); r.state = "not_started";
    }
    R.set(id, r);
  }
  const PF = Math.max(...[...R.values()].map((r) => r.EF));
  // backward pass
  for (const id of [...order].reverse()) {
    const r = R.get(id); const a = A.get(id), k = r.k; let lf = f_(k, PF);
    for (const l of succs.get(id)) { const s = R.get(l.to), L = lagOf(l);
      // progress override (as P6): a successor that has already started no longer holds back its predecessor through its start
      if (s.fixedStart && (l.type === "FS" || l.type === "SS" || !l.type)) continue;
      const t = l.type === "SS" ? add(k, unshift(k, s.LS, L), r.dur) : l.type === "FF" ? f_(k, unshift(k, s.LF, L)) : l.type === "SF" ? add(k, unshift(k, s.LF, L), r.dur) : f_(k, unshift(k, s.LS, L)); if (t < lf) lf = t; }
    const c = a.constraint; const cd = c ? toMs(c.date) : NaN;
    if (c && Number.isFinite(cd) && r.state !== "done") { if ((c.type === "FNLT" || c.type === "MFO") && cd < lf) lf = f_(k, cd); if (r.state === "not_started" && (c.type === "SNLT" || c.type === "MSO") && add(k, cd, r.dur) < lf) lf = add(k, s_(k, cd), r.dur); }
    r.LF = lf; const rd = r.state === "in_progress" ? r.rem : r.dur; r.LS = rd ? sub(k, lf, rd) : lf;
  }
  // float, in working time of the activity's calendar
  const TOL = 3600000; // 1 hour
  for (const r of R.values()) { const k = r.k;
    r.TF = r.state === "done" ? null : wb(k, r.EF, r.LF);
    if (r.state === "done") { r.FF = null; continue; }
    let ff = succs.get(r.id).length ? Infinity : wb(k, r.EF, PF);
    for (const l of succs.get(r.id)) { const s = R.get(l.to), L = lagOf(l);
      const slack = l.type === "SS" ? wb(k, shift(k, r.ES, L), s.ES) : l.type === "FF" ? wb(k, shift(k, r.EF, L), s.EF) : l.type === "SF" ? wb(k, shift(k, r.ES, L), s.EF) : wb(k, shift(k, r.EF, L), s.ES); if (slack < ff) ff = slack; }
    r.FF = Math.max(0, ff);
  }
  // the driving path: walk back from the activity that finishes last through driving (zero-slack) predecessors
  const path = []; let cur = [...R.values()].filter((r) => r.state !== "done").sort((x, y) => y.EF - x.EF || (x.id < y.id ? -1 : 1))[0]?.id;
  const seen = new Set();
  while (cur && !seen.has(cur)) { seen.add(cur); path.unshift(cur); const r = R.get(cur);
    const drv = preds.get(cur).map((l) => ({ id: l.from, gap: wb(r.k, reqStart(l, r), r.ES), p: R.get(l.from) }))
      .filter((x) => x.p.state !== "done" && Math.abs(x.gap) <= TOL).sort((x, y) => (x.id < y.id ? -1 : 1));
    cur = drv[0]?.id; }
  // critical: zero float, or on the longest (driving) path; with mixed calendars an activity can drive the finish yet
  // show a few hours of float because its successor cannot start outside working time (P6 "longest path")
  const onPath = new Set(path); const critical = order.filter((id) => { const r = R.get(id); return r.TF != null && (r.TF <= TOL || onPath.has(id)); });
  const wd = (k, w) => Math.round((w / k.dayMs) * 10) / 10; // working ms -> working days of that calendar
  const rows = order.map((id) => { const r = R.get(id), a = A.get(id), k = r.k;
    return { id, code: a.code || id, name: a.name || "", state: r.state, percent: r3(frac(a.percent)), early_start: date(r.ES), early_finish: date(k.continuous ? r.EF : r.EF - 1), late_start: date(r.LS), late_finish: date(k.continuous ? r.LF : r.LF - 1),
      duration_days: wd(k, r.dur), remaining_days: r.state === "done" ? 0 : wd(k, r.state === "in_progress" ? r.rem : r.dur), total_float_days: r.TF == null ? null : wd(k, r.TF), free_float_days: r.FF == null ? null : wd(k, r.FF), critical: critical.includes(id), ...(CAL.any ? { calendar: k.id } : {}) }; });
  const P = CAL.project;
  return { data_date: Number.isFinite(DD) ? date(DD) : null, start: date(Math.min(...[...R.values()].map((r) => r.ES))), finish: date(P.continuous ? PF : PF - 1), finish_ms: PF, critical, driving_path: path, activities: rows, _R: R, _preds: preds, _succs: succs, _links: links, _order: order, _cal: CAL,
    basis: CAL.any ? `working calendars (project: ${P.name}, ${P.dayMs / 3600000} h/day); days are working days of each activity's calendar; finish dates are the last working day; lags on the predecessor calendar; progress override for out-of-sequence progress` : "calendar days (24/7, no working calendar set); progress override for out-of-sequence progress" };
}

const strip = (r) => { const { _R, _preds, _succs, _links, _order, finish_ms, ...o } = r; return o; };
export const cpmPublic = (s, o) => strip(cpm(s, o));

/** Baseline value of an activity field, falling back to the current plan when there is no baseline. */
const bOf = (a, base) => base?.activities?.[a.id] || { start: a.start, finish: a.finish, budget: a.budget ?? null };

/**
 * DCMA 14-point assessment. Thresholds are the DCMA defaults; 44 days and the float/duration checks use calendar
 * days here (see basis). Each check returns count, total, percent, threshold, pass and the activity ids involved.
 */
export function dcma14(schedule, { data_date = null, baseline = null, high_days = 44 } = {}) {
  const C = cpm(schedule, { data_date }); const acts = Object.values(schedule.activities); const DD = data_date ? toMs(data_date) : NaN;
  const incomplete = acts.filter((a) => !isDone(a)); const nInc = incomplete.length || 1;
  const startId = [...acts].sort((x, y) => toMs(x.start) - toMs(y.start) || (x.id < y.id ? -1 : 1))[0]?.id;
  const finishId = [...acts].sort((x, y) => toMs(y.finish) - toMs(x.finish) || (x.id < y.id ? -1 : 1))[0]?.id;
  const links = C._links; const nL = links.length || 1;
  const pct = (n, d) => r2((100 * n) / d);
  const out = []; const add = (n, name, ids, total, rule, pass, extra = {}) => out.push({ n, check: name, count: ids.length, total, percent: pct(ids.length, total || 1), threshold: rule, pass, ids: ids.slice(0, 50), ...extra });
  const noLogic = incomplete.filter((a) => (a.id !== startId && !C._preds.get(a.id).length) || (a.id !== finishId && !C._succs.get(a.id).length)).map((a) => a.id);
  add(1, "Logic: incomplete activities missing a predecessor or successor", noLogic, incomplete.length, "≤ 5%", pct(noLogic.length, nInc) <= 5);
  const leads = links.filter((l) => +l.lag_hours < 0).map((l) => l.id);
  add(2, "Leads (negative lags)", leads, links.length, "0", leads.length === 0);
  const lags = links.filter((l) => +l.lag_hours > 0).map((l) => l.id);
  add(3, "Lags (positive lags)", lags, links.length, "≤ 5%", pct(lags.length, nL) <= 5);
  const nonFS = links.filter((l) => (l.type || "FS") !== "FS").map((l) => l.id);
  add(4, "Relationship types: finish-to-start", nonFS, links.length, "FS ≥ 90%", links.length === 0 || pct(links.length - nonFS.length, nL) >= 90, { fs_percent: pct(links.length - nonFS.length, nL) });
  const hard = incomplete.filter((a) => a.constraint && HARD_CONSTRAINTS.includes(a.constraint.type)).map((a) => a.id);
  add(5, "Hard constraints (MSO, MFO, SNLT, FNLT)", hard, incomplete.length, "≤ 5%", pct(hard.length, nInc) <= 5);
  const rows = new Map(C.activities.map((r) => [r.id, r]));
  const hiF = incomplete.filter((a) => rows.get(a.id).total_float_days > high_days).map((a) => a.id);
  add(6, `High float (> ${high_days} days)`, hiF, incomplete.length, "≤ 5%", pct(hiF.length, nInc) <= 5);
  const negF = incomplete.filter((a) => rows.get(a.id).total_float_days < 0).map((a) => a.id);
  add(7, "Negative float", negF, incomplete.length, "0", negF.length === 0);
  const hiD = incomplete.filter((a) => rows.get(a.id).duration_days > high_days).map((a) => a.id);
  add(8, `High duration (> ${high_days} days)`, hiD, incomplete.length, "≤ 5%", pct(hiD.length, nInc) <= 5);
  let invalid = [];
  if (Number.isFinite(DD)) invalid = acts.filter((a) => (a.actual_start && toMs(a.actual_start) > DD) || (a.actual_finish && toMs(a.actual_finish) > DD) || (!isStarted(a) && toMs(a.start) < DD)).map((a) => a.id);
  add(9, "Invalid dates (actuals after the data date, or planned starts left before it)", invalid, acts.length, "0", Number.isFinite(DD) ? invalid.length === 0 : null, Number.isFinite(DD) ? {} : { note: "needs a data date" });
  const noRes = incomplete.filter((a) => !(+a.budget > 0) && !(a.resources && a.resources.length)).map((a) => a.id);
  add(10, "Resources: incomplete activities with no budget or resources", noRes, incomplete.length, "0", noRes.length === 0);
  let missed = [], due = [];
  if (Number.isFinite(DD) && baseline) { due = acts.filter((a) => toMs(bOf(a, baseline).finish) <= DD);
    missed = due.filter((a) => !isDone(a) || (a.actual_finish && toMs(a.actual_finish) > toMs(bOf(a, baseline).finish))).map((a) => a.id); }
  add(11, "Missed tasks (baseline finish passed, not finished on time)", missed, due.length, "≤ 5%", Number.isFinite(DD) && baseline ? pct(missed.length, due.length || 1) <= 5 : null, Number.isFinite(DD) && baseline ? {} : { note: "needs a baseline and a data date" });
  // 12: critical path test: delay one critical, incomplete activity by 600 days; the finish must move by the same
  const probe = C.driving_path.find((id) => rows.get(id).state !== "done");
  let cpt = null; if (probe) { const k = C._R.get(probe).k; const C2 = cpm(schedule, { data_date, extra: { [probe]: 600 * k.dayMs } }); cpt = Math.round(((k.cum(C2.finish_ms) - k.cum(C.finish_ms)) / k.dayMs) * 10) / 10; }
  out.push({ n: 12, check: "Critical path test (600-day delay on a critical activity moves the finish by 600 days)", count: probe ? 1 : 0, total: 1, threshold: "finish moves 600 days", pass: probe ? Math.abs(cpt - 600) < 0.1 : false, probe, finish_moved_days: cpt, ids: probe ? [probe] : [] });
  // 13: CPLI = (critical path length + total float to the baseline finish) / critical path length
  let cpli = null; const bFinish = baseline ? Math.max(...acts.map((a) => toMs(bOf(a, baseline).finish))) : NaN;
  if (Number.isFinite(bFinish)) { const from = Number.isFinite(DD) ? DD : toMs(C.start); const cpl = C.finish_ms - from; cpli = cpl > 0 ? r3((cpl + (bFinish - C.finish_ms)) / cpl) : null; }
  out.push({ n: 13, check: "Critical path length index (CPLI)", value: cpli, threshold: "≥ 0.95", pass: cpli == null ? null : cpli >= 0.95, ids: [], ...(cpli == null ? { note: "needs a baseline" } : {}) });
  // 14: BEI = tasks completed / tasks that should have completed by the data date
  let bei = null; if (Number.isFinite(DD) && baseline) { const done = acts.filter((a) => isDone(a)).length; bei = due.length ? r3(done / due.length) : null; }
  out.push({ n: 14, check: "Baseline execution index (BEI)", value: bei, threshold: "≥ 0.95", pass: bei == null ? null : bei >= 0.95, ids: [], ...(bei == null ? { note: "needs a baseline, a data date and tasks due by it" } : {}) });
  const scored = out.filter((c) => c.pass != null);
  return { data_date: C.data_date, activities: acts.length, incomplete: incomplete.length, links: links.length, passed: scored.filter((c) => c.pass).length, assessed: scored.length, checks: out, basis: `${C.basis}; DCMA thresholds; ${high_days}-day limit in ${C._cal.any ? "working" : "calendar"} days` };
}

/** Planned (baseline) fraction complete of one activity at time t: linear over its baseline dates. */
const ID = { cum: (t) => t };
/** Planned fraction at t, accruing over working time of calendar k (24/7 when none). */
const plannedFrac = (b, t, k = ID) => { const s = k.cum(toMs(b.start)), f = k.cum(toMs(b.finish)), x = k.cum(t); if (!(f > s)) return x >= f ? 1 : 0; return Math.min(1, Math.max(0, (x - s) / (f - s))); };

/**
 * Earned value at the data date. BAC from activity budgets (cost-load with budget); PV from the baseline curve; EV from
 * % complete; AC from actual costs. Adds earned schedule (ES, SPI(t)) and an S-curve (weekly PV plus recorded EV/AC).
 */
export function evm(schedule, { data_date, baseline = null, history = [], by = "wbs" } = {}) {
  const DD = toMs(data_date); if (!Number.isFinite(DD)) fail("evm needs a data_date (YYYY-MM-DD): set one with progress or pass it");
  const CAL = calendarsOf(schedule); const acts = Object.values(schedule.activities); const budgeted = acts.filter((a) => +bOf(a, baseline).budget > 0 || +a.budget > 0);
  if (!budgeted.length) fail("no budgets: cost-load the schedule with budget {from_estimate:true} or budget {activity, amount}", "no_such_element");
  // a frozen baseline budget wins, even when it is zero; without a baseline entry use the current budget
  const BACof = (a) => { const b = baseline?.activities?.[a.id]; return b && b.budget != null ? +b.budget || 0 : +a.budget || 0; };
  let BAC = 0, PV = 0, EV = 0, AC = 0; const groups = {}; const missingAC = [];
  const unbudgetedAC = [];
  for (const a of acts) { const bac = BACof(a); const ac = +a.actual_cost || 0; if (!bac && !ac) continue; const b = bOf(a, baseline);
    if (!bac && ac) unbudgetedAC.push(a.id); // spend on unbudgeted work still counts in AC, CPI and EAC
    const pv = bac * plannedFrac(b, DD, CAL.of(a)), ev = bac * frac(a.percent); if (ev > 0 && a.actual_cost == null) missingAC.push(a.id);
    BAC += bac; PV += pv; EV += ev; AC += ac;
    const g = by === "wbs" ? (schedule.wbs?.[a.wbs]?.name || a.wbs || "(no WBS)") : a.id; const G = (groups[g] ||= { group: g, BAC: 0, PV: 0, EV: 0, AC: 0 }); G.BAC += bac; G.PV += pv; G.EV += ev; G.AC += ac; }
  const ratios = (o) => ({ ...o, BAC: r2(o.BAC), PV: r2(o.PV), EV: r2(o.EV), AC: r2(o.AC), SV: r2(o.EV - o.PV), CV: r2(o.EV - o.AC), SPI: o.PV ? r3(o.EV / o.PV) : null, CPI: o.AC ? r3(o.EV / o.AC) : null });
  // planned value curve over the baseline, weekly
  const bs = Math.min(...budgeted.map((a) => toMs(bOf(a, baseline).start))), bf = Math.max(...budgeted.map((a) => toMs(bOf(a, baseline).finish)));
  const pvAt = (t) => budgeted.reduce((s, a) => s + BACof(a) * plannedFrac(bOf(a, baseline), t, CAL.of(a)), 0);
  const curve = []; for (let t = bs; t < bf + 7 * DAY; t += 7 * DAY) { const tt = Math.min(t, bf); curve.push({ date: date(tt), PV: r2(pvAt(tt)) }); if (tt === bf) break; }
  // earned schedule: the time at which PV equalled today's EV (interpolated on the weekly curve, then refined daily)
  let ESt = bs; if (EV >= BAC - 1e-6) ESt = bf; else { let t = bs; while (t + DAY <= bf && pvAt(t + DAY) <= EV + 1e-9) t += DAY;
    const p0 = pvAt(t), p1 = pvAt(Math.min(bf, t + DAY)); ESt = p1 > p0 ? t + ((EV - p0) / (p1 - p0)) * Math.min(DAY, bf - t) : t; }
  const AT = DD - bs; const ESd = ESt - bs; const spit = AT > 0 ? r3(ESd / AT) : null;
  const CPI = AC ? EV / AC : null; const plannedDur = bf - bs;
  const kpi = ratios({ BAC, PV, EV, AC });
  return {
    data_date: date(DD), currency: schedule.currency || null, ...kpi,
    EAC: CPI ? r2(BAC / CPI) : null, EAC_at_budget_rate: r2(AC + (BAC - EV)), ETC: CPI ? r2(BAC / CPI - AC) : null, VAC: CPI ? r2(BAC - BAC / CPI) : null,
    TCPI: BAC - AC ? r3((BAC - EV) / (BAC - AC)) : null,
    percent_complete: r3(EV / BAC), percent_planned: r3(PV / BAC), percent_spent: r3(AC / BAC),
    earned_schedule: { ES_days: d1(ESd), AT_days: d1(AT), SPI_t: spit, SV_t_days: d1(ESd - AT), forecast_finish: spit ? date(bs + plannedDur / spit) : null, baseline_finish: date(bf) },
    groups: Object.values(groups).map(ratios).sort((x, y) => (x.group < y.group ? -1 : 1)),
    curve, history: history.map((h) => ({ date: h.date, EV: r2(h.EV), AC: r2(h.AC), PV: r2(h.PV) })),
    warnings: [...(baseline ? [] : ["no baseline: PV uses the current plan (set one with schedule_baseline)"]), ...(missingAC.length ? [`${missingAC.length} activities have progress but no actual cost: CPI understates spend`] : []), ...(unbudgetedAC.length ? [`${unbudgetedAC.length} activities have actual cost but no budget (${unbudgetedAC.slice(0, 5).join(", ")}): their spend is in AC`] : [])],
  };
}

/** Seeded PRNG (mulberry32) so risk runs are repeatable. */
export function rng(seed = 1) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const tri = (u, lo, mode, hi) => { const c = (mode - lo) / (hi - lo || 1); return u < c ? lo + Math.sqrt(u * (hi - lo) * (mode - lo)) : hi - Math.sqrt((1 - u) * (hi - lo) * (hi - mode)); };

/**
 * Delay risk.
 * 1) Monte Carlo on remaining durations (triangular: optimistic, most likely, pessimistic as fractions of the plan,
 *    per activity overrides a.risk = {min, max}) -> P50/P80/P90 finish and each activity's criticality index.
 * 2) An explainable score 0-100 per incomplete activity from float, criticality, slip against the baseline, behind-plan
 *    progress, length and missing logic, with the reasons listed. Rules, not a trained model: it says why.
 */
export function delayRisk(schedule, { data_date = null, baseline = null, iterations = 500, seed = 7, min = 0.9, max = 1.3, blockers = {} } = {}) {
  const C = cpm(schedule, { data_date }); const acts = Object.values(schedule.activities); const DD = data_date ? toMs(data_date) : NaN;
  const N = Math.max(50, Math.min(5000, +iterations || 500)); const R = rng(seed);
  const workDur = (a) => { const k = C._R.get(a.id).k; return Math.max(0, k.cum(toMs(a.finish)) - k.cum(toMs(a.start))); };
  const open = acts.filter((a) => !isDone(a)); const finishes = []; const critCount = new Map(open.map((a) => [a.id, 0]));
  for (let i = 0; i < N; i++) {
    const extra = {};
    for (const a of open) { const lo = a.risk?.min ?? min, hi = a.risk?.max ?? max; const f = tri(R(), lo, 1, Math.max(hi, lo + 1e-6)); extra[a.id] = (workDur(a) * (1 - frac(a.percent))) * (f - 1); }
    const S = cpm(schedule, { data_date, extra }); finishes.push(S.finish_ms); for (const id of S.critical) if (critCount.has(id)) critCount.set(id, critCount.get(id) + 1);
  }
  finishes.sort((x, y) => x - y); const PC = C._cal.project; const P = (p) => date(finishes[Math.min(N - 1, Math.floor((p / 100) * N))] - (PC.continuous ? 0 : 1));
  const bFinish = baseline ? Math.max(...acts.map((a) => toMs(bOf(a, baseline).finish))) : NaN;
  const pOnTime = Number.isFinite(bFinish) ? r3(finishes.filter((f) => f <= bFinish + 3600000).length / N) : null;
  const rows = new Map(C.activities.map((r) => [r.id, r]));
  const scores = open.map((a) => {
    const r = rows.get(a.id); const why = []; let s = 0;
    const tf = r.total_float_days; if (tf < 0) { s += 35; why.push(`negative float ${tf} d`); } else if (tf <= 0.05) { s += 25; why.push("on the critical path (zero float)"); } else if (tf <= 5) { s += 15; why.push(`near-critical (${tf} d float)`); } else if (tf <= 15) { s += 5; why.push(`${tf} d float`); }
    const ci = r3(critCount.get(a.id) / N); if (ci >= 0.5) { s += 15; why.push(`critical in ${Math.round(ci * 100)}% of simulations`); } else if (ci >= 0.2) { s += 7; why.push(`critical in ${Math.round(ci * 100)}% of simulations`); }
    if (baseline) { const RR = C._R.get(a.id); const slip = Math.round(((RR.k.cum(RR.EF) - RR.k.cum(toMs(bOf(a, baseline).finish))) / RR.k.dayMs) * 10) / 10; if (slip > 0) { s += Math.min(25, 5 + slip); why.push(`forecast ${slip} d after its baseline finish`); } }
    if (Number.isFinite(DD) && isStarted(a)) { const pf = plannedFrac(bOf(a, baseline), DD, C._R.get(a.id).k); const gap = pf - frac(a.percent); if (gap > 0.1) { s += Math.min(15, Math.round(gap * 30)); why.push(`${Math.round(frac(a.percent) * 100)}% done vs ${Math.round(pf * 100)}% planned`); } }
    if (Number.isFinite(DD) && !isStarted(a) && toMs(bOf(a, baseline).start) < DD) { s += 10; why.push("should have started by the data date"); }
    if (r.duration_days > 44) { s += 5; why.push(`long activity (${r.duration_days} d)`); }
    if (!C._preds.get(a.id).length || !C._succs.get(a.id).length) { s += 5; why.push("open-ended logic"); }
    const bl = blockers[a.id] || []; if (bl.length) { const od = bl.filter((x) => x.overdue); s += Math.min(20, 6 * bl.length + 6 * od.length); why.push(`${bl.length} open site item${bl.length > 1 ? "s" : ""} on its work (${bl.slice(0, 3).map((x) => x.id + (x.overdue ? " overdue" : "")).join(", ")})`); }
    return { id: a.id, code: a.code || a.id, name: a.name || "", score: Math.min(100, Math.round(s)), level: s >= 50 ? "high" : s >= 25 ? "medium" : "low", criticality_index: ci, total_float_days: tf, forecast_finish: r.early_finish, reasons: why };
  }).sort((x, y) => y.score - x.score || (x.id < y.id ? -1 : 1));
  return {
    data_date: C.data_date, deterministic_finish: C.finish, baseline_finish: date(bFinish), iterations: N, seed,
    p50: P(50), p80: P(80), p90: P(90), probability_on_time: pOnTime,
    slip_days: Object.fromEntries([50, 80, 90].map((p) => [`p${p}`, Math.round(((PC.cum(finishes[Math.min(N - 1, Math.floor((p / 100) * N))]) - PC.cum(C.finish_ms)) / PC.dayMs) * 10) / 10])),
    assumptions: `remaining durations triangular (${min}x, 1x, ${max}x of plan) unless an activity sets risk {min, max}; scores are rules-based and list their reasons`,
    activities: scores,
  };
}

// Project controls commands: baseline, progress, cost loading, CPM, DCMA 14-point check, EVM, delay risk, dashboard.
// State: activity progress fields live on the 4D activities (bus.extra.time); baselines, data date and the period
// history live in bus.extra.controls. Both are saved with the project, undoable and replayable.
import { cpmPublic, dcma14, evm, delayRisk, frac, CONSTRAINTS } from "./controls.js";
import { normCalendar, compile, hoursPerDay, PRESETS, uaeMiddayBreak } from "./calendar.js";
import { controlsHtml, controlsSheets } from "./report.js";
import { toMs, isoDate } from "../time/schedule.js";
import { elementCosts } from "../cost/cost.js";
import { xlsx, toBase64 } from "../cost/xlsx.js";

const fail = (m, code = "bad_arg") => { throw Object.assign(new Error(m), { code }); };
const day = (s, what) => { const t = toMs(s); if (!Number.isFinite(t)) fail(`${what}: give a date YYYY-MM-DD (got ${s})`); return isoDate(t).slice(0, 10); };

export function installControls(bus) {
  const T = () => bus.extra.time || fail("no schedule yet: add activities, schedule_import a P6/MS Project file or auto_sequence", "no_such_element");
  const K = () => (bus.extra.controls ||= { data_date: null, baselines: {}, active: null, history: [] });
  const base = () => { const k = K(); return k.active ? k.baselines[k.active] : null; };
  const dd = (a) => (a.data_date ? day(a.data_date, "data_date") : K().data_date);
  const act = (id) => T().activities[id] || Object.values(T().activities).find((x) => x.code === id) || fail(`no activity ${id}`, "no_such_element");

  bus.register("schedule_baseline", (a) => {
    const t = T(); const k = K(); const acts = Object.values(t.activities); if (!acts.length) fail("the schedule has no activities", "no_such_element");
    const name = String(a.name || `BL${Object.keys(k.baselines).length + 1}`).slice(0, 40);
    if (k.baselines[name] && !a.replace) fail(`baseline ${name} exists: pass replace:true or a new name`);
    k.baselines[name] = { name, taken: k.data_date || null, activities: Object.fromEntries(acts.map((x) => [x.id, { start: x.start, finish: x.finish, budget: x.budget ?? null }])) };
    if (a.activate !== false) k.active = name;
    const fin = acts.reduce((m, x) => (toMs(x.finish) > toMs(m) ? x.finish : m), acts[0].finish);
    return { baseline: name, active: k.active, activities: acts.length, finish: String(fin).slice(0, 10), budget: acts.reduce((s, x) => s + (+x.budget || 0), 0) };
  });

  bus.register("progress", (a) => {
    const k = K(); if (a.data_date != null) k.data_date = day(a.data_date, "data_date");
    const ups = a.updates || (a.activity ? [a] : []); if (!ups.length && a.data_date == null) fail("give updates [{activity, percent, actual_start, actual_finish, actual_cost}] or a data_date");
    const done = [];
    for (const [i, u] of ups.entries()) {
      const x = act(u.activity); const w = `updates[${i}] (${x.id})`;
      if (u.percent != null) { const p = +u.percent; if (!(p >= 0 && p <= 100)) fail(`${w}: percent must be 0-100`); x.percent = p / 100; }
      if (u.actual_start != null) x.actual_start = day(u.actual_start, `${w} actual_start`);
      if (u.actual_finish != null) { x.actual_finish = day(u.actual_finish, `${w} actual_finish`); x.percent = 1; if (!x.actual_start) x.actual_start = String(x.start).slice(0, 10); }
      if (u.actual_cost != null) { if (!(+u.actual_cost >= 0)) fail(`${w}: actual_cost must be ≥ 0`); x.actual_cost = +u.actual_cost; }
      if (frac(x.percent) > 0 && !x.actual_start) x.actual_start = k.data_date && toMs(x.start) > toMs(k.data_date) ? k.data_date : String(x.start).slice(0, 10);
      if (x.actual_start && x.actual_finish && toMs(x.actual_finish) < toMs(x.actual_start)) fail(`${w}: actual_finish is before actual_start`);
      if (k.data_date && x.actual_finish && toMs(x.actual_finish) > toMs(k.data_date) + 86399999) fail(`${w}: actual_finish ${x.actual_finish} is after the data date ${k.data_date}`);
      done.push({ activity: x.id, percent: Math.round(frac(x.percent) * 100), actual_start: x.actual_start || null, actual_finish: x.actual_finish || null, actual_cost: x.actual_cost ?? null });
    }
    // period record for the S-curve (only when the schedule is cost-loaded)
    let period = null;
    if (k.data_date) { try { const e = evm(T(), { data_date: k.data_date, baseline: base() }); period = { date: k.data_date, PV: e.PV, EV: e.EV, AC: e.AC };
      k.history = k.history.filter((h) => h.date !== k.data_date); k.history.push(period); k.history.sort((x, y) => (x.date < y.date ? -1 : 1)); } catch { /* not cost-loaded yet */ } }
    return { data_date: k.data_date, updated: done, period };
  });

  bus.register("budget", (a) => {
    const t = T();
    if (a.currency) t.currency = String(a.currency).slice(0, 8);
    if (a.from_estimate) {
      if (!bus.extra.cost?.rates?.length) fail("no rates yet: cost {sample:true} or cost {rates:[…]}", "no_such_element");
      const costs = elementCosts(bus.cost.elements(), bus.extra.cost); t.currency ||= bus.extra.cost.currency || null;
      const used = new Set(); let total = 0; const empty = [];
      for (const x of Object.values(t.activities)) { const els = x.elements || []; if (!els.length) { empty.push(x.id); continue; }
        // an element shared by several activities is split equally between them
        let b = 0; for (const e of els) { const c = costs.get(e); if (c == null) continue; const share = Object.values(t.activities).filter((y) => (y.elements || []).includes(e)).length || 1; b += c / share; used.add(e); }
        x.budget = Math.round(b * 100) / 100; total += x.budget; }
      const priced = new Set([...bus.cost.elements().values()].filter((e) => costs.has(e.id)).map((e) => e.id));
      const unscheduled = [...priced].filter((id) => !used.has(id) && !used.has(bus.cost.elements().get(id)?.globalId));
      return { currency: t.currency, budget: Math.round(total * 100) / 100, activities_loaded: Object.values(t.activities).filter((x) => +x.budget > 0).length, activities_without_elements: empty.length, priced_elements_not_scheduled: unscheduled.length,
        note: unscheduled.length ? "some priced elements are in no activity: link them, or the budget understates the estimate" : "every priced element is in an activity" };
    }
    if (a.activity == null || a.amount == null) fail("give {activity, amount} or {from_estimate:true}");
    if (!(+a.amount >= 0)) fail("amount must be ≥ 0"); const x = act(a.activity); x.budget = +a.amount; return { activity: x.id, budget: x.budget, currency: t.currency || null };
  });

  // open RFIs, NCRs and submittals that touch an activity (directly or through its elements) feed its delay-risk score
  const blockers = () => { const recs = Object.values(bus.extra.field?.records || {}).filter((r) => ["rfi", "ncr", "submittal"].includes(r.type) && !["draft", "closed", "void", "cancelled"].includes(r.status)); if (!recs.length) return {};
    const t = K().data_date ? Date.parse(K().data_date) : Date.now(); const out = {};
    for (const x of Object.values(T().activities)) { const els = new Set(x.elements || []); const hit = recs.filter((r) => r.activity === x.id || r.elements.some((e) => els.has(e)));
      if (hit.length) out[x.id] = hit.map((r) => ({ id: r.id, overdue: ["open", "submitted", "under_review", "action_proposed"].includes(r.status) && Date.parse(r.due) < t })); }
    return out; };
  // ---- working calendars: stored on the schedule (schedule.calendars, schedule.calendar = project default)
  const calInfo = (t, id) => { const c = normCalendar(t.calendars[id], id); const k = compile(c); const n = Object.values(t.activities).filter((x) => (x.calendar || t.calendar) === id).length;
    return { id, name: c.name, continuous: !!c.continuous, work_days: c.continuous ? "all" : c.work_days.map((d) => ["sun", "mon", "tue", "wed", "thu", "fri", "sat"][d]), hours_per_day: hoursPerDay(c), holidays: c.continuous ? 0 : c.holidays.length, exceptions: c.continuous ? 0 : c.exceptions.map((e) => e.name || `${e.from}`), default: t.calendar === id, activities: n, _k: k }; };
  bus.register("calendar", (a) => {
    const t = T(); t.calendars ||= {}; const id = String(a.id || a.name || a.preset || "").trim().slice(0, 40); if (!id) fail("give the calendar an id (e.g. site-6day)");
    if (a.delete) { if (!t.calendars[id]) fail(`no calendar ${id}`, "no_such_element"); if (t.calendar === id) t.calendar = null; for (const x of Object.values(t.activities)) if (x.calendar === id) delete x.calendar; delete t.calendars[id]; return { deleted: id }; }
    const prev = t.calendars[id] || {}; const def = { ...prev, ...Object.fromEntries(["preset", "name", "work_days", "hours", "week", "holidays", "exceptions", "continuous"].filter((k) => a[k] !== undefined).map((k) => [k, a[k]])) };
    if (a.add_holidays) def.holidays = [...(def.holidays || []), ...a.add_holidays];
    if (a.uae_midday_break) { const yrs = [].concat(a.uae_midday_break); const day = a.hours || def.hours || PRESETS[def.preset]?.hours; const lo = Math.min(...(day || [[7, 18]]).map((h) => h[0])), hi = Math.max(...(day || [[7, 18]]).map((h) => h[1]));
      const brk = [...(lo < 12.5 ? [[lo, 12.5]] : []), ...(hi > 15 ? [[15, hi]] : [])];
      def.exceptions = [...(def.exceptions || []).filter((e) => !/^UAE midday break/.test(e.name || "")), ...yrs.map((y) => uaeMiddayBreak(+y, brk))]; }
    const c = normCalendar(def, id); compile(c); // validates
    t.calendars[id] = def; if (a.default) t.calendar = id;
    const { _k, ...info } = calInfo(t, id); return { ...info, note: a.uae_midday_break ? "midday break 12:30-15:00 from 15 June to 15 September applied to outdoor work on this calendar; confirm against the current Ministerial Resolution" : undefined };
  });
  bus.register("calendar_assign", (a) => {
    const t = T(); const id = a.calendar ?? null; if (id && !t.calendars?.[id]) fail(`no calendar ${id}: create it with calendar {id, preset|work_days, hours}`, "no_such_element");
    let list = a.all ? Object.values(t.activities) : [];
    if (a.activities) list = list.concat(a.activities.map(act)); if (a.wbs) list = list.concat(Object.values(t.activities).filter((x) => x.wbs === a.wbs || String(x.wbs || "").startsWith(a.wbs + ".")));
    if (a.match) { const re = new RegExp(String(a.match).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i"); list = list.concat(Object.values(t.activities).filter((x) => re.test(x.name || ""))); }
    if (!list.length && !a.default) fail("say which activities: activities [...], wbs, match (name text), all:true, or default:true for the project calendar");
    const ids = [...new Set(list.map((x) => x.id))]; for (const i of ids) { if (id) t.activities[i].calendar = id; else delete t.activities[i].calendar; }
    if (a.default) t.calendar = id;
    return { calendar: id || "project default", assigned: ids.length, ids: ids.slice(0, 50), default: t.calendar || "24/7" };
  });
  bus.register("calendars", (a) => {
    const t = T(); const cals = Object.keys(t.calendars || {}).map((id) => calInfo(t, id));
    const out = { default: t.calendar || null, calendars: cals.map(({ _k, ...c }) => c), presets: Object.fromEntries(Object.entries(PRESETS).map(([k, v]) => [k, v.name])), without_calendar: t.calendar ? 0 : Object.values(t.activities).filter((x) => !x.calendar).length };
    if (a.id && a.from && a.to) { const c = cals.find((x) => x.id === a.id) || fail(`no calendar ${a.id}`, "no_such_element"); const s = toMs(a.from), e = toMs(a.to); if (!(e > s)) fail("to must be after from");
      out.working = { calendar: a.id, from: day(a.from, "from"), to: day(a.to, "to"), hours: Math.round(((c._k.cum(e) - c._k.cum(s)) / 3600000) * 100) / 100, days: Math.round(((c._k.cum(e) - c._k.cum(s)) / c._k.dayMs) * 100) / 100 }; }
    return out;
  }, { kind: "read" });

  const reads = { kind: "read" };
  bus.register("cpm", (a) => cpmPublic(T(), { data_date: dd(a) }), reads);
  bus.register("schedule_check", (a) => dcma14(T(), { data_date: dd(a), baseline: base(), high_days: a.high_days ?? 44 }), reads);
  bus.register("evm", (a) => { const d = dd(a); if (!d) fail("set a data date first: progress {data_date} or evm {data_date}"); return { ...evm(T(), { data_date: d, baseline: base(), history: K().history, by: a.by || "wbs" }), baseline: K().active }; }, reads);
  bus.register("delay_risk", (a) => delayRisk(T(), { data_date: dd(a), baseline: base(), iterations: a.iterations ?? 500, seed: a.seed ?? 7, min: a.min ?? 0.9, max: a.max ?? 1.3, blockers: blockers() }), reads);

  bus.register("controls_report", (a) => {
    const t = T(); const d = dd(a); const B = base();
    const C = cpmPublic(t, { data_date: d }); const Q = dcma14(t, { data_date: d, baseline: B });
    let E = null; try { if (d) E = evm(t, { data_date: d, baseline: B, history: K().history }); } catch (e) { E = { error: e.message }; }
    const Rk = delayRisk(t, { data_date: d, baseline: B, iterations: a.iterations ?? 300, seed: a.seed ?? 7, blockers: blockers() });
    const data = { project: bus.model?.data?.name || t.name || "Project", schedule: t.name || "", data_date: d, baseline: K().active, cpm: C, dcma: Q, evm: E, risk: Rk, currency: t.currency || null };
    const f = a.format || "json";
    if (f === "json") return data;
    if (f === "html") return { format: "html", file: "project-controls.html", html: controlsHtml(data) };
    if (f === "xlsx") return { format: "xlsx", file: "project-controls.xlsx", base64: toBase64(xlsx(controlsSheets(data))) };
    fail("format must be json, html or xlsx");
  }, reads);
  return bus;
}

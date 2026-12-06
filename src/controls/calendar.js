// Working calendars for the schedule: work days, working hours (with breaks), holidays and dated exceptions (e.g. the
// UAE summer midday break or Ramadan hours). A calendar is compiled into a cumulative working-time function, so the
// CPM runs on the same formulas for any calendar:
//   cum(t)      working ms from an epoch up to instant t (flat over non-working time)
//   finishAt(c) earliest instant whose cum is c  -> a finish lands at the end of the last working period
//   startAt(c)  latest instant whose cum is c    -> a start lands at the beginning of the next working period
// The 24/7 calendar is the identity (cum(t) = t), which keeps schedules without calendars exactly as before.
// Hours are clock hours in the schedule's own time (dates are stored without a zone, read as UTC).
const DAY = 86400000, H = 3600000;
const fail = (m, code = "bad_arg") => { throw Object.assign(new Error(m), { code }); };
const dayOf = (s) => { const t = Date.parse(`${String(s).slice(0, 10)}T00:00:00Z`); if (!Number.isFinite(t)) fail(`bad date ${s}: use YYYY-MM-DD`); return Math.floor(t / DAY); };
const DOW = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 };

/** Ready-made calendars. Holidays are never assumed: add the dates the project observes. */
export const PRESETS = {
  "24x7": { name: "24/7 (continuous)", continuous: true },
  "5x8": { name: "Mon-Fri 08:00-17:00, 1 h lunch", work_days: ["mon", "tue", "wed", "thu", "fri"], hours: [[8, 12], [13, 17]] },
  "6x8": { name: "Mon-Sat 08:00-17:00, 1 h lunch", work_days: ["mon", "tue", "wed", "thu", "fri", "sat"], hours: [[8, 12], [13, 17]] },
  "6x10": { name: "Mon-Sat 07:00-18:00, 1 h lunch", work_days: ["mon", "tue", "wed", "thu", "fri", "sat"], hours: [[7, 12], [13, 18]] },
};

/** UAE midday break for outdoor work (12:30-15:00, 15 June to 15 September), as hours for a 07:00-18:00 day. Check the year's Ministerial Resolution. */
export function uaeMiddayBreak(year, day = [[7, 12.5], [15, 18]]) { return { from: `${year}-06-15`, to: `${year}-09-15`, hours: day, only_working_days: true, name: `UAE midday break ${year} (outdoor work)` }; }

const normHours = (h, w) => {
  if (!Array.isArray(h) || !h.length) fail(`${w}: hours must be a list like [[8,12],[13,17]] (clock hours, decimals allowed)`);
  const out = h.map((p, i) => { const [a, b] = Array.isArray(p) ? p.map(Number) : []; if (!(a >= 0 && b <= 24 && b > a)) fail(`${w}: hours[${i}] must be [from, to] with 0 ≤ from < to ≤ 24`); return [a, b]; }).sort((x, y) => x[0] - y[0]);
  for (let i = 1; i < out.length; i++) if (out[i][0] < out[i - 1][1]) fail(`${w}: working periods overlap`);
  return out;
};

/** Validate and normalise a calendar definition (from a command or a saved project). */
export function normCalendar(c, id = "cal") {
  if (!c || typeof c !== "object") fail(`calendar ${id}: give work_days and hours, or a preset`);
  if (c.preset && !PRESETS[c.preset]) fail(`calendar ${id}: unknown preset ${c.preset} (${Object.keys(PRESETS).join(", ")})`);
  const base = c.preset ? PRESETS[c.preset] : {};
  if (c.continuous ?? base.continuous) return { id, name: c.name || base.name || id, continuous: true, holidays: [], exceptions: [] };
  const names = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
  const dowOf = (d) => { const k = typeof d === "number" ? d : DOW[String(d).slice(0, 3).toLowerCase()]; if (!(k >= 0 && k <= 6)) fail(`calendar ${id}: bad work day ${d}`); return k; };
  // week: per weekday hours (e.g. a Saturday half day): {mon:[[8,12],[13,17]], sat:[[8,13]]}; else work_days + hours
  let week;
  if (c.week) { week = names.map((n, i) => { const h = c.week[n] ?? c.week[i]; return h && h.length ? normHours(h, `calendar ${id} ${n}`) : []; }); }
  else { const wd = (c.work_days || base.work_days || []).map(dowOf); if (!wd.length) fail(`calendar ${id}: no work days`); const hours = normHours(c.hours || base.hours, `calendar ${id}`); week = names.map((n, i) => (wd.includes(i) ? hours : [])); }
  if (!week.some((h) => h.length)) fail(`calendar ${id}: no working time in the week`);
  const holidays = (c.holidays || []).map((h) => { const o = typeof h === "string" ? { date: h } : h; const f = dayOf(o.from || o.date), t = dayOf(o.to || o.date); if (t < f) fail(`calendar ${id}: holiday ${o.name || ""} ends before it starts`); return { from: f, to: t, name: o.name || "" }; });
  const exceptions = (c.exceptions || []).map((e, i) => { const f = dayOf(e.from || e.date), t = dayOf(e.to || e.date); if (t < f) fail(`calendar ${id}: exception ${i} ends before it starts`);
    return { from: f, to: t, name: e.name || "", hours: e.hours === null || (Array.isArray(e.hours) && !e.hours.length) ? [] : normHours(e.hours, `calendar ${id} exception ${i}`), work_days: e.work_days ? e.work_days.map(dowOf) : null, only_working_days: !!e.only_working_days }; });
  const work_days = week.map((h, i) => (h.length ? i : -1)).filter((i) => i >= 0);
  return { id, name: c.name || base.name || id, work_days, week, hours: week.find((h) => h.length), holidays, exceptions };
}

/** Hours worked on a normal working day of this calendar (used to express working time in days). */
export const hoursPerDay = (cal) => { if (!cal || cal.continuous) return 24; const tot = (cal.week || [cal.hours]).map((h) => h.reduce((s, [a, b]) => s + b - a, 0)).filter((x) => x > 0);
  const n = new Map(); for (const t of tot) n.set(t, (n.get(t) || 0) + 1); return [...n.entries()].sort((x, y) => y[1] - x[1] || y[0] - x[0])[0][0]; }; // the most common working day

/** Compile a calendar into cum / finishAt / startAt / dayMs. Lazy prefix sums over days, so lookups stay fast. */
export function compile(cal) {
  if (!cal || cal.continuous) return { id: cal?.id || "24x7", continuous: true, cum: (t) => t, finishAt: (c) => c, startAt: (c) => c, dayMs: DAY, name: cal?.name || "24/7" };
  const periods = (d) => { // working periods of day index d, in ms from the day start
    for (const h of cal.holidays) if (d >= h.from && d <= h.to) return [];
    const dow = (((d + 4) % 7) + 7) % 7; // 1970-01-01 was a Thursday
    // a dated exception replaces the day's hours, also on a normally closed day (weekend overtime); a seasonal one marked
    // only_working_days (e.g. the midday break) changes working days only, and work_days limits it to those weekdays
    for (let i = cal.exceptions.length - 1; i >= 0; i--) { const e = cal.exceptions[i]; if (d >= e.from && d <= e.to) {
      if (e.work_days ? !e.work_days.includes(dow) : e.only_working_days && !cal.week[dow].length) continue; return e.hours; } }
    return cal.week[dow];
  };
  const work = (d) => periods(d).reduce((s, [a, b]) => s + (b - a) * H, 0);
  // P[i] = working ms before day base+i, measured from an anchor day A0 (zero), so cum values never change as the
  // window grows in either direction.
  let base = null, A0 = 0, zero = 0; let P = [];
  const ensure = (d) => {
    if (base === null) { A0 = d; base = d - 400; P = [0]; for (let i = 0; i < 1200; i++) P.push(P[i] + work(base + i)); zero = P[400]; }
    while (d < base + 1) { const add = 1200; const pre = [0]; for (let i = 0; i < add; i++) pre.push(pre[i] + work(base - add + i)); const shift = pre[add]; P = pre.slice(0, add).concat(P.map((x) => x + shift)); zero += shift; base -= add; if (P.length > 400000) fail("date out of range for the calendar"); }
    while (d + 1 >= base + P.length - 1) { const n = P.length - 1; for (let i = 0; i < 1200; i++) P.push(P[n + i] + work(base + n + i)); if (P.length > 400000) fail("date out of range for the calendar"); }
  };
  const cum = (t) => { const d = Math.floor(t / DAY); ensure(d); const into = t - d * DAY; let w = 0; for (const [a, b] of periods(d)) w += Math.max(0, Math.min(into, b * H) - a * H); return P[d - base] - zero + w; };
  const findDay = (c, strict) => { // last day index with P(day) < c (finish) or <= c (start), c measured from the anchor
    if (base === null) ensure(Math.floor(Date.UTC(2026, 0, 1) / DAY));
    let guard = 0;
    while (c + zero <= P[0] && guard++ < 400) ensure(base - 1);
    while (c + zero >= P[P.length - 1] && guard++ < 400) ensure(base + P.length + 1);
    const w = c + zero; let lo = 0, hi = P.length - 2; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (strict ? P[m] < w : P[m] <= w) lo = m; else hi = m - 1; } return base + lo; };
  const at = (d) => P[d - base] - zero;
  const finishAt = (c) => { let d = findDay(c, true); let left = c - at(d);
    for (let g = 0; g < 4000; g++) { for (const [a, b] of periods(d)) { const len = (b - a) * H; if (left <= len) return d * DAY + a * H + left; left -= len; } d++; ensure(d); } fail(`calendar ${cal.id}: no working time found`); };
  const startAt = (c) => { let d = findDay(c, false); let left = c - at(d);
    for (let g = 0; g < 4000; g++) { for (const [a, b] of periods(d)) { const len = (b - a) * H; if (left < len) return d * DAY + a * H + left; left -= len; } d++; ensure(d); left = Math.max(0, left); } fail(`calendar ${cal.id}: no working time found`); };
  return { id: cal.id, name: cal.name, continuous: false, cum, finishAt, startAt, dayMs: hoursPerDay(cal) * H, periods };
}

/** Calendar lookup for a schedule: activity calendar, else the schedule default, else 24/7. Compiled once per call. */
export function calendarsOf(schedule) {
  const defs = schedule.calendars || {}; const cache = new Map();
  const get = (id) => { if (!id) return compile(null); if (!cache.has(id)) { const c = defs[id]; if (!c) fail(`no calendar ${id}`, "no_such_element"); cache.set(id, compile(normCalendar(c, id))); } return cache.get(id); };
  return { of: (a) => get(a?.calendar || schedule.calendar), project: get(schedule.calendar), get, any: !!schedule.calendar || Object.values(schedule.activities || {}).some((a) => a.calendar) };
}

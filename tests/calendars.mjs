// Working calendars: the calendar engine and the CPM on working time, checked against hand-worked answers.
// Week of 2026-01-05 (Mon). 5x8 = Mon-Fri 08-12, 13-17 (8 h/day). Wed 2026-01-07 is a holiday.
import assert from "node:assert/strict";
import { Bus } from "../src/core/bus.js";
import { installCore } from "../src/core/handlers.js";
import { compile, normCalendar } from "../src/controls/calendar.js";
import { cpmPublic, dcma14, delayRisk, evm } from "../src/controls/controls.js";

const T = (s) => Date.parse(s.length === 10 ? `${s}T00:00:00Z` : `${s}Z`), I = (t) => new Date(t).toISOString().slice(0, 16);
// ---------- engine
const k = compile(normCalendar({ preset: "5x8", holidays: ["2026-01-07"] }, "w"));
assert.equal(I(k.startAt(k.cum(T("2026-01-05")))), "2026-01-05T08:00");
assert.equal(I(k.finishAt(k.cum(T("2026-01-05T08:00")) + 3 * k.dayMs)), "2026-01-08T17:00", "3 days over a holiday end Thursday 17:00");
assert.equal(I(k.startAt(k.cum(T("2026-01-09T17:00")))), "2026-01-12T08:00", "a start after Friday 17:00 moves to Monday 08:00");
assert.equal(I(k.startAt(k.cum(T("2026-01-05T12:30")))), "2026-01-05T13:00", "lunch is not working time");
assert.equal((k.cum(T("2026-01-12")) - k.cum(T("2026-01-05"))) / k.dayMs, 4, "Mon-Mon with a holiday = 4 days");
// far in both directions without drift
const s0 = k.cum(T("2026-01-05T08:00")); assert.equal(k.cum(k.finishAt(s0 + 600 * k.dayMs)) - s0, 600 * k.dayMs); assert.equal(s0 - k.cum(k.startAt(s0 - 900 * k.dayMs)), 900 * k.dayMs);
// UAE midday break exception on a 6x10 day (07-12, 13-18 = 10 h; 07-12:30, 15-18 = 8.5 h)
const u = compile(normCalendar({ preset: "6x10", exceptions: [{ from: "2026-06-15", to: "2026-09-15", hours: [[7, 12.5], [15, 18]], only_working_days: true, name: "break" }] }, "u"));
assert.equal((u.cum(T("2026-07-02")) - u.cum(T("2026-07-01"))) / 36e5, 8.5); assert.equal((u.cum(T("2026-05-07")) - u.cum(T("2026-05-06"))) / 36e5, 10);
assert.equal((u.cum(T("2026-07-06")) - u.cum(T("2026-07-05"))) / 36e5, 0, "Sunday off");
assert.throws(() => normCalendar({ work_days: ["mon"], hours: [[8, 13], [12, 17]] }), /overlap/);
// review fix: a dated working exception on a normally closed day counts (Saturday overtime)
{ const o = compile(normCalendar({ preset: "5x8", exceptions: [{ date: "2026-01-10", hours: [[8, 17]] }] }, "o")); assert.equal((o.cum(T("2026-01-11")) - o.cum(T("2026-01-10"))) / 36e5, 9); }
// review fix: FF from a 24/7 predecessor finishing Sunday 17:00 -> a Mon-Fri successor cannot finish before it
{ const s = { calendar: "w", calendars: { w: { preset: "5x8" }, c: { preset: "24x7" } }, wbs: {}, activities: {
    P: { id: "P", name: "P", start: "2026-01-05T08:00", finish: "2026-01-11T17:00", calendar: "c" }, S: { id: "S", name: "S", start: "2026-01-05", finish: "2026-01-06" } },
    links: [{ id: "1", from: "P", to: "S", type: "FF" }] };
  const r = cpmPublic(s); const S_ = r.activities.find((x) => x.id === "S"); assert.ok(S_.early_finish >= "2026-01-11", `successor finishes ${S_.early_finish}, not before Sunday`);
  // FNET on a Sunday: the finish moves to the next working time, not back to Friday
  const s2 = JSON.parse(JSON.stringify(s)); s2.links = []; s2.activities.S.constraint = { type: "FNET", date: "2026-01-11T12:00" }; const f = cpmPublic(s2).activities.find((x) => x.id === "S");
  assert.ok(f.early_finish >= "2026-01-11", `FNET honoured (${f.early_finish})`); }

assert.throws(() => normCalendar({ preset: "7x24" }), /unknown preset/);

// ---------- CPM on working time
// A 5 d (Mon 5 -> Tue 13 = 5,6,8,9,12), B 3 d after A, C curing 7 d on 24/7 after A, D 1 d after C, E 1 d after A with a 16 h lag.
const sched = () => ({ calendar: "w", calendars: { w: { preset: "5x8", holidays: ["2026-01-07"] }, cont: { preset: "24x7" } }, wbs: {},
  activities: { A: { id: "A", name: "A", start: "2026-01-05", finish: "2026-01-13", budget: 500 }, B: { id: "B", name: "B", start: "2026-01-12", finish: "2026-01-15", budget: 300 },
    C: { id: "C", name: "Curing", start: "2026-01-12", finish: "2026-01-19", calendar: "cont", budget: 0 }, D: { id: "D", name: "D", start: "2026-01-20", finish: "2026-01-21", budget: 100 }, E: { id: "E", name: "E", start: "2026-01-12", finish: "2026-01-13", budget: 100 } },
  links: [{ id: "1", from: "A", to: "B", type: "FS" }, { id: "2", from: "A", to: "C", type: "FS" }, { id: "3", from: "C", to: "D", type: "FS" }, { id: "4", from: "A", to: "E", type: "FS", lag_hours: 16 }] });
const c = cpmPublic(sched()); const row = (id) => c.activities.find((a) => a.id === id);
assert.equal(row("A").duration_days, 5); assert.equal(row("A").early_finish, "2026-01-12", "A works 5,6,8,9,12 (holiday on the 7th)");
assert.equal(row("B").early_start, "2026-01-13"); assert.equal(row("B").early_finish, "2026-01-15");
assert.equal(row("C").early_start, "2026-01-12"); assert.equal(row("C").duration_days, 7); assert.equal(row("C").early_finish, "2026-01-19", "curing runs through the weekend");
assert.equal(row("D").early_start, "2026-01-20"); assert.equal(c.finish, "2026-01-20");
assert.equal(row("E").early_start, "2026-01-15", "16 working hours of lag on A's calendar: Tue, Wed -> start Thu");
assert.deepEqual(c.critical, ["A", "C", "D"]); assert.deepEqual(c.driving_path, ["A", "C", "D"]);
assert.equal(row("B").total_float_days, 3, "B float: Fri 16, Mon 19, Tue 20"); assert.equal(row("C").calendar, "cont");
assert.match(c.basis, /working calendars/);
// without calendars the same network is calendar time, as before
{ const s = sched(); delete s.calendar; delete s.calendars; for (const a of Object.values(s.activities)) delete a.calendar; const r = cpmPublic(s); assert.equal(r.activities.find((a) => a.id === "A").early_finish, "2026-01-13"); assert.match(r.basis, /24\/7/); }
// progress: A 40% at data date Wed 7 (holiday) -> remaining 3 d from Thu 8 -> Mon 12 17:00
{ const s = sched(); Object.assign(s.activities.A, { actual_start: "2026-01-05", percent: 0.4 }); const r = cpmPublic(s, { data_date: "2026-01-07" }); const a = r.activities.find((x) => x.id === "A");
  assert.equal(a.remaining_days, 3); assert.equal(a.early_finish, "2026-01-12"); }
// DCMA critical path test counts 600 working days; high duration in working days
{ const q = dcma14(sched()); const t12 = q.checks.find((x) => x.n === 12); assert.equal(t12.finish_moved_days, 600); assert.ok(t12.pass); assert.match(q.basis, /working days/); }
// risk and EVM run on calendars (seeded, repeatable); planned value accrues only in working time
{ const r1 = delayRisk(sched(), { iterations: 60 }), r2 = delayRisk(sched(), { iterations: 60 }); assert.equal(r1.p80, r2.p80); assert.ok(r1.p80 >= c.finish);
  const e = evm(sched(), { data_date: "2026-01-07" }); assert.equal(e.PV, 200 + 0, "A 2 of 5 working days by Wed 7 (holiday) = 200"); }

// ---------- commands
const b = installCore(new Bus()); const run = (n, a = {}) => b.execute({ name: n, args: a, actor: "human" });
const okd = (r) => { assert.ok(r.ok, JSON.stringify(r.refusals || r).slice(0, 300)); return r.data; };
b.extra.time = { activities: sched().activities, links: sched().links, wbs: {} };
delete b.extra.time.activities.C.calendar;
let d = okd(run("calendar", { id: "site", preset: "6x10", holidays: [{ from: "2026-03-20", to: "2026-03-22", name: "Eid al-Fitr (confirm)" }], uae_midday_break: 2026, default: true }));
assert.equal(d.hours_per_day, 10); assert.equal(d.default, true); assert.equal(d.holidays, 1); assert.match(d.note, /Ministerial Resolution/);
d = okd(run("calendars", { id: "site", from: "2026-07-06", to: "2026-07-13" })); assert.equal(d.working.hours, 6 * 8.5, "a summer week: 6 days at 8.5 h");
okd(run("calendar", { id: "continuous", preset: "24x7" }));
d = okd(run("calendar_assign", { calendar: "continuous", match: "curing" })); assert.deepEqual(d.ids, ["C"]);
assert.equal(run("calendar_assign", { calendar: "nope", all: true }).refusals?.[0]?.code, "no_such_element");
assert.equal(run("calendar", { id: "bad", hours: [[18, 8]] , work_days: ["mon"] }).refusals?.[0]?.code, "bad_arg");
const cp = okd(run("cpm")); assert.equal(cp.activities.find((a) => a.id === "C").calendar, "continuous");
// undo restores, save/load keeps calendars
okd(run("calendar", { id: "tmp", preset: "5x8" })); b.undo?.();
const saved = JSON.parse(JSON.stringify(b.extra.time)); assert.ok(saved.calendars.site && saved.activities.C.calendar === "continuous");
d = okd(run("calendar", { id: "continuous", delete: true })); assert.equal(b.extra.time.activities.C.calendar, undefined);
console.log(`ok calendars: engine (holidays, breaks, UAE midday break 8.5 h, ±900 d without drift), CPM on working time with a 24/7 curing activity (finish ${c.finish}, B float 3 d, lag on the predecessor calendar), progress, DCMA 600 working days, risk, EVM, commands`);

// ---------- calendars come in with P6 XML and MS Project XML imports
{
  const p6 = `<?xml version="1.0"?><APIBusinessObjects><Calendar><ObjectId>7</ObjectId><Name>Site 6-day</Name><StandardWorkWeek>
  ${["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"].map((d) => `<StandardWorkHours><DayOfWeek>${d}</DayOfWeek><WorkTime><Start>07:00:00</Start><Finish>12:00:00</Finish></WorkTime><WorkTime><Start>13:00:00</Start><Finish>17:59:00</Finish></WorkTime></StandardWorkHours>`).join("")}
  <StandardWorkHours><DayOfWeek>Saturday</DayOfWeek><WorkTime><Start>07:00:00</Start><Finish>12:00:00</Finish></WorkTime></StandardWorkHours><StandardWorkHours><DayOfWeek>Sunday</DayOfWeek></StandardWorkHours></StandardWorkWeek>
  <HolidayExceptions><HolidayException><Date>2026-12-02T00:00:00</Date></HolidayException></HolidayExceptions></Calendar>
  <Project><Name>P</Name><ActivityDefaultCalendarObjectId>7</ActivityDefaultCalendarObjectId>
  <Activity><ObjectId>1</ObjectId><Id>A100</Id><Name>Blockwork</Name><StartDate>2026-11-30T07:00:00</StartDate><FinishDate>2026-12-05T12:00:00</FinishDate><CalendarObjectId>7</CalendarObjectId></Activity>
  <Activity><ObjectId>2</ObjectId><Id>A110</Id><Name>Plaster</Name><StartDate>2026-12-07T07:00:00</StartDate><FinishDate>2026-12-08T18:00:00</FinishDate></Activity>
  <Relationship><ObjectId>9</ObjectId><PredecessorActivityObjectId>1</PredecessorActivityObjectId><SuccessorActivityObjectId>2</SuccessorActivityObjectId><Type>Finish to Start</Type><Lag>0</Lag></Relationship></Project></APIBusinessObjects>`;
  const b2 = installCore(new Bus()); const r = b2.execute({ name: "schedule_import", args: { xml: p6 }, actor: "human" }); assert.ok(r.ok, JSON.stringify(r.refusals));
  assert.equal(r.data.default_calendar, "p6-7"); assert.equal(r.data.calendars[0].name, "Site 6-day");
  const cal = b2.execute({ name: "calendars", args: { id: "p6-7", from: "2026-11-30", to: "2026-12-07" }, actor: "human" }).data;
  assert.equal(cal.calendars[0].hours_per_day, 10, "17:59 read as 18:00"); assert.equal(cal.working.hours, 10 * 4 + 5, "Mon-Fri less the 2 Dec holiday, plus a Saturday half day");
  const cpmR = b2.execute({ name: "cpm", args: {}, actor: "human" }).data; const A = cpmR.activities.find((x) => x.code === "A100");
  assert.equal(A.duration_days, 4.5, "Mon 07:00 -> Sat 12:00 over the holiday = 45 h = 4.5 days of 10 h"); assert.equal(cpmR.finish, "2026-12-08");
}
{
  const msp = `<?xml version="1.0"?><Project xmlns="http://schemas.microsoft.com/project"><Name>M</Name><CalendarUID>1</CalendarUID><MinutesPerDay>480</MinutesPerDay>
  <Calendars><Calendar><UID>1</UID><Name>Standard</Name><IsBaseCalendar>1</IsBaseCalendar><WeekDays>
  <WeekDay><DayType>1</DayType><DayWorking>0</DayWorking></WeekDay><WeekDay><DayType>7</DayType><DayWorking>0</DayWorking></WeekDay>
  ${[2, 3, 4, 5, 6].map((d) => `<WeekDay><DayType>${d}</DayType><DayWorking>1</DayWorking><WorkingTimes><WorkingTime><FromTime>08:00:00</FromTime><ToTime>12:00:00</ToTime></WorkingTime><WorkingTime><FromTime>13:00:00</FromTime><ToTime>17:00:00</ToTime></WorkingTime></WorkingTimes></WeekDay>`).join("")}
  </WeekDays><Exceptions><Exception><Name>National Day</Name><TimePeriod><FromDate>2026-12-02T00:00:00</FromDate><ToDate>2026-12-03T23:59:00</ToDate></TimePeriod><DayWorking>0</DayWorking></Exception></Exceptions></Calendar>
  <Calendar><UID>2</UID><Name>Night shift</Name><BaseCalendarUID>1</BaseCalendarUID><WeekDays>${[2, 3, 4, 5, 6].map((d) => `<WeekDay><DayType>${d}</DayType><DayWorking>1</DayWorking><WorkingTimes><WorkingTime><FromTime>20:00:00</FromTime><ToTime>00:00:00</ToTime></WorkingTime></WorkingTimes></WeekDay>`).join("")}</WeekDays></Calendar></Calendars>
  <Tasks><Task><UID>1</UID><Name>Pour</Name><OutlineLevel>1</OutlineLevel><Start>2026-11-30T08:00:00</Start><Finish>2026-12-01T17:00:00</Finish></Task>
  <Task><UID>2</UID><Name>Night works</Name><OutlineLevel>1</OutlineLevel><Start>2026-11-30T20:00:00</Start><Finish>2026-12-01T00:00:00</Finish><CalendarUID>2</CalendarUID></Task></Tasks></Project>`;
  const b3 = installCore(new Bus()); const r = b3.execute({ name: "schedule_import", args: { xml: msp }, actor: "human" }); assert.ok(r.ok, JSON.stringify(r.refusals));
  assert.equal(r.data.default_calendar, "msp-1"); assert.deepEqual(r.data.calendars.map((c) => c.id).sort(), ["msp-1", "msp-2"]);
  const w = b3.execute({ name: "calendars", args: { id: "msp-2", from: "2026-11-30", to: "2026-12-07" }, actor: "human" }).data.working;
  assert.equal(w.hours, 3 * 4, "night shift 20:00-24:00 inherits the base holidays (2-3 Dec)");
  const night = b3.execute({ name: "cpm", args: {}, actor: "human" }).data.activities.find((x) => x.name === "Night works"); assert.equal(night.duration_days, 1); assert.equal(night.calendar, "msp-2");
}
console.log("ok calendars: P6 XML (per-day hours, Saturday half day, holiday, default calendar) and MS Project XML (base and derived calendars, exceptions) import");

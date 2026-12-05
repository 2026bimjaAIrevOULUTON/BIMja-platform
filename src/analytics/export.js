// Analytics export for Power BI and other BI tools: a star schema of dimension and fact tables as CSV files in a
// zip, with a README describing every table, key and relationship. Delta exports carry an `op` column (insert,
// update, delete) against the previous export, including tombstones for removed rows, so a warehouse can upsert.
import { estimate } from "../cost/cost.js";
import { createHash } from "../im/hash.js";

const csvCell = (v) => { if (v == null) return ""; const s = typeof v === "object" ? JSON.stringify(v) : String(v); return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
export const toCsv = (cols, rows) => [cols.join(","), ...rows.map((r) => cols.map((c) => csvCell(r[c])).join(","))].join("\r\n") + "\r\n";

/** Build every table from the project state. Each table: { key, cols, rows, describe }. */
export function buildTables(bus) {
  const m = bus.model; const t = bus.extra.time; const f = bus.extra.field; const k = bus.extra.controls; const qs = bus.extra.qs; const project = m.data.name || "Project";
  const T = {};
  const add = (name, key, describe, cols, rows) => { T[name] = { key, describe, cols, rows }; };
  // ---- dimensions
  add("dim_project", ["project_id"], "One row: the project.", ["project_id", "name", "currency", "data_date", "baseline"], [{ project_id: "P1", name: project, currency: t?.currency || bus.extra.cost?.currency || "", data_date: k?.data_date || "", baseline: k?.active || "" }]);
  add("dim_level", ["level_id"], "Building levels (storeys).", ["level_id", "name", "elevation_mm"], m.data.levels.map((l) => ({ level_id: l.id, name: l.name, elevation_mm: l.elevation })));
  add("dim_zone", ["zone_code"], "Zones / volumes (ISO 19650 volume codes).", ["zone_code", "name", "parent"], (m.data.zones || []).map((z) => ({ zone_code: z.code, name: z.name || "", parent: z.parent || "" })));
  const recs = [...bus.cost.elements().values()];
  // authored records carry the storey name, not the level id: take the id from the element, else match the name
  const lvByName = new Map(m.data.levels.map((l) => [l.name, l.id])); const levelOf = (e) => e.level || m.data.elements?.[e.id]?.level || lvByName.get(e.storey) || "";
  add("dim_element", ["element_id"], "Model elements with class, level and discipline.", ["element_id", "global_id", "ifc_class", "name", "type", "level_id", "discipline"],
    recs.filter((e) => !e.isPart).map((e) => ({ element_id: e.id, global_id: e.globalId || "", ifc_class: e.ifcClass, name: e.name || "", type: e.type || "", level_id: levelOf(e), discipline: e.discipline || e.psets?.BIMja?.Discipline || "" })));
  add("dim_wbs", ["wbs_id"], "Work breakdown structure.", ["wbs_id", "name", "parent"], Object.entries(t?.wbs || {}).map(([id, w]) => ({ wbs_id: id, name: w.name || id, parent: w.parent || "" })));
  // ---- schedule and controls
  const base = k?.active ? k.baselines[k.active] : null;
  add("fact_activity", ["activity_id"], "Schedule activities: plan, baseline, progress, budget and actual cost.", ["activity_id", "code", "name", "wbs_id", "start", "finish", "baseline_start", "baseline_finish", "percent_complete", "actual_start", "actual_finish", "budget", "actual_cost", "constraint"],
    Object.values(t?.activities || {}).map((a) => ({ activity_id: a.id, code: a.code || "", name: a.name || "", wbs_id: a.wbs || "", start: String(a.start || "").slice(0, 10), finish: String(a.finish || "").slice(0, 10), baseline_start: String(base?.activities?.[a.id]?.start || "").slice(0, 10), baseline_finish: String(base?.activities?.[a.id]?.finish || "").slice(0, 10),
      percent_complete: a.percent == null ? 0 : +a.percent > 1 ? +a.percent / 100 : +a.percent, actual_start: a.actual_start || "", actual_finish: a.actual_finish || "", budget: a.budget ?? "", actual_cost: a.actual_cost ?? "", constraint: a.constraint ? `${a.constraint.type} ${a.constraint.date}` : "" })));
  add("bridge_activity_element", ["activity_id", "element_id"], "Which elements each activity builds (many to many).", ["activity_id", "element_id"], Object.values(t?.activities || {}).flatMap((a) => (a.elements || []).map((e) => ({ activity_id: a.id, element_id: e }))));
  add("fact_progress_period", ["period_date"], "Period snapshots recorded at each progress update (S-curve): planned value, earned value, actual cost.", ["period_date", "pv", "ev", "ac"], (k?.history || []).map((h) => ({ period_date: h.date, pv: h.PV, ev: h.EV, ac: h.AC })));
  // ---- site records
  const R = Object.values(f?.records || {});
  add("fact_site_record", ["record_id"], "RFIs, submittals, inspections, NCRs and permits: current state.", ["record_id", "type", "title", "status", "priority", "discipline", "raised", "raised_by", "assigned_to", "due", "closed", "zone", "level_id", "activity_id", "revision", "review_code", "result", "severity", "permit_type", "cost_impact", "time_impact_days"],
    R.map((r) => ({ record_id: r.id, type: r.type, title: r.title, status: r.status, priority: r.priority, discipline: r.discipline || "", raised: r.raised, raised_by: r.raised_by, assigned_to: r.assigned_to || "", due: r.due, closed: r.closed || "", zone: r.zone || "", level_id: r.level || "", activity_id: r.activity || "", revision: r.revision ?? 0, review_code: r.review_code || "", result: r.result || "", severity: r.severity || "", permit_type: r.permit_type || "", cost_impact: r.cost_impact ?? "", time_impact_days: r.time_impact_days ?? "" })));
  add("bridge_record_element", ["record_id", "element_id"], "Which elements each site record concerns.", ["record_id", "element_id"], R.flatMap((r) => (r.elements || []).map((e) => ({ record_id: r.id, element_id: e }))));
  add("fact_status_change", ["record_id", "seq"], "Every workflow step of every site record (for ageing and cycle-time trends).", ["record_id", "seq", "at", "by", "action", "note"], R.flatMap((r) => r.history.map((h, i) => ({ record_id: r.id, seq: i + 1, at: h.at, by: h.by, action: h.action, note: h.note || "" }))));
  // ---- cost
  let lines = []; try { if (bus.extra.cost?.rates?.length) lines = estimate(bus.cost.elements(), bus.extra.cost).lines || []; } catch { /* no rates */ }
  add("fact_cost_line", ["code"], "5D estimate lines (rates times model quantities).", ["code", "description", "unit", "quantity", "rate", "amount"], lines.map((l) => ({ code: l.code, description: l.description || "", unit: l.unit || "", quantity: l.quantity ?? l.qty ?? "", rate: l.rate ?? "", amount: l.amount ?? l.total ?? "" })));
  add("fact_valuation", ["valuation_no"], "Interim valuations (payment certificates).", ["valuation_no", "date", "work_done", "variations", "materials_on_site", "gross", "retention", "amount_due"], (qs?.valuations || []).map((v) => ({ valuation_no: v.number, date: v.date, work_done: v.work_done ?? "", variations: v.variations_total ?? "", materials_on_site: v.materials_on_site ?? "", gross: v.gross, retention: v.retention, amount_due: v.due })));
  return T;
}

const keyOf = (t, r) => t.key.map((c) => r[c]).join("|");
const hashRow = (t, r) => createHash(t.cols.map((c) => csvCell(r[c])).join("\u0001"));

/** Full or delta export. prev = { table: { key: hash } } from the last export; returns files and the new state. */
export function exportTables(tables, { mode = "full", prev = null, generated = "" } = {}) {
  const files = []; const state = {}; const counts = {};
  for (const [name, t] of Object.entries(tables)) {
    const now = {}; for (const r of t.rows) now[keyOf(t, r)] = hashRow(t, r); state[name] = now;
    if (mode === "full" || !prev) { files.push({ name: `${name}.csv`, data: toCsv(t.cols, t.rows) }); counts[name] = { rows: t.rows.length }; continue; }
    const before = prev[name] || {}; const out = [];
    for (const r of t.rows) { const k = keyOf(t, r); if (!(k in before)) out.push({ op: "insert", ...r }); else if (before[k] !== now[k]) out.push({ op: "update", ...r }); }
    for (const k of Object.keys(before)) if (!(k in now)) { const tomb = { op: "delete" }; t.key.forEach((c, i) => (tomb[c] = k.split("|")[i])); out.push(tomb); }
    files.push({ name: `${name}.csv`, data: toCsv(["op", ...t.cols], out) }); counts[name] = { insert: out.filter((x) => x.op === "insert").length, update: out.filter((x) => x.op === "update").length, delete: out.filter((x) => x.op === "delete").length };
  }
  files.push({ name: "README.md", data: readme(tables, mode, generated) });
  return { files, state, counts };
}

function readme(tables, mode, generated) {
  const rel = [["fact_activity.wbs_id", "dim_wbs.wbs_id"], ["bridge_activity_element.activity_id", "fact_activity.activity_id"], ["bridge_activity_element.element_id", "dim_element.element_id"], ["dim_element.level_id", "dim_level.level_id"],
    ["fact_site_record.level_id", "dim_level.level_id"], ["fact_site_record.activity_id", "fact_activity.activity_id"], ["bridge_record_element.record_id", "fact_site_record.record_id"], ["bridge_record_element.element_id", "dim_element.element_id"], ["fact_status_change.record_id", "fact_site_record.record_id"]];
  return [`# BIMja analytics export (${mode})`, "", `Generated ${generated}. One CSV per table, UTF-8, comma-separated, first row is the header. Dates are ISO (YYYY-MM-DD); money is in the project currency (dim_project.currency); lengths in mm.`, "",
    mode === "delta" ? "Delta export: the first column `op` is insert, update or delete against the previous export. Delete rows carry only the key columns (tombstones). Apply them in that order with an upsert on the key." : "Full export: every row of every table.", "",
    "## Tables", "", "| Table | Key | Contents |", "|---|---|---|", ...Object.entries(tables).map(([n, t]) => `| ${n} | ${t.key.join(", ")} | ${t.describe} |`), "",
    "## Relationships (many to one)", "", ...rel.map(([a, b]) => `- ${a} → ${b}`), "",
    "## Power BI", "", "Get data → Folder (or Text/CSV) → this folder; set the relationships above in Model view (single direction, many to one). For refresh, export on a schedule to a SharePoint or OneDrive folder and point the Folder connector there.", ""].join("\n");
}

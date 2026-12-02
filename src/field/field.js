// Site workflows: RFIs, submittals, inspection requests, NCRs and permits to work, linked to model elements, the
// schedule and contract clauses. Every record has a state machine; approvals need a different person from the raiser;
// agents draft (their writes are proposals) and people decide. Pure functions over bus.extra.field.
import { toMs } from "../time/schedule.js";

const DAY = 86400000;
const fail = (m, code = "bad_arg") => { throw Object.assign(new Error(m), { code }); };
const today = (now) => new Date(now ?? Date.now()).toISOString().slice(0, 10);
const addDays = (d, n) => new Date(toMs(d) + n * DAY).toISOString().slice(0, 10);

export const TYPES = {
  rfi: { prefix: "RFI", label: "Request for information", due_days: 7, states: ["draft", "open", "answered", "closed", "void"] },
  submittal: { prefix: "SUB", label: "Submittal", due_days: 14, states: ["draft", "submitted", "under_review", "returned", "closed", "void"] },
  inspection: { prefix: "IR", label: "Inspection request", due_days: 2, states: ["draft", "requested", "inspected", "closed", "void"] },
  ncr: { prefix: "NCR", label: "Non-conformance report", due_days: 14, states: ["draft", "open", "action_proposed", "verified", "closed", "void"] },
  permit: { prefix: "PTW", label: "Permit to work", due_days: 1, states: ["draft", "requested", "approved", "active", "suspended", "closed", "cancelled"] },
};
// allowed transitions: from -> [to]
const FLOW = {
  rfi: { draft: ["open", "void"], open: ["answered", "void"], answered: ["closed", "open"] },
  submittal: { draft: ["submitted", "void"], submitted: ["under_review", "void"], under_review: ["returned"], returned: ["closed", "submitted"] },
  inspection: { draft: ["requested", "void"], requested: ["inspected", "void"], inspected: ["closed"] },
  ncr: { draft: ["open", "void"], open: ["action_proposed", "void"], action_proposed: ["verified", "open"], verified: ["closed"] },
  permit: { draft: ["requested", "cancelled"], requested: ["approved", "cancelled"], approved: ["active", "cancelled"], active: ["suspended", "closed"], suspended: ["active", "closed"] },
};
const CLOSED = new Set(["closed", "void", "cancelled"]);
// review codes for submittals (common practice; set your project's own in the BEP)
export const REVIEW_CODES = { A: "Approved", B: "Approved with comments", C: "Revise and resubmit", D: "Rejected" };

// Permits: prerequisites to confirm before approval, and pairs that must not run in the same zone at the same time.
export const PERMITS = {
  hot_work: ["Combustibles cleared or protected within the work area", "Fire extinguisher at the work point", "Fire watch during the work and after it ends", "Gas test where flammable atmosphere is possible"],
  work_at_height: ["Edge protection or fall arrest in place and inspected", "Access equipment inspected and tagged", "Rescue plan in place", "Exclusion zone below"],
  confined_space: ["Atmosphere tested and recorded", "Ventilation in place", "Standby person at the entry", "Rescue plan and equipment at the entry"],
  excavation: ["Underground services located and marked (survey to PAS 128 or local equivalent)", "Shoring, battering or a trench box designed for the depth", "Barriers and safe access", "Spoil kept back from the edge"],
  electrical_isolation: ["Isolation by an authorised person", "Lock-out and tag-out applied", "Proved dead at the point of work", "Isolation recorded"],
  lifting: ["Lift plan approved by the appointed person", "Lifting equipment certified and inspected", "Exclusion zone set", "Ground conditions checked for the crane or hoist"],
};
const CLASH = [["hot_work", "confined_space"], ["hot_work", "electrical_isolation"], ["lifting", "work_at_height"], ["lifting", "excavation"]];

// Contract clauses each event usually engages. Reference only: the particular conditions and amendments govern.
export const CONTRACTS = {
  fidic2017: { name: "FIDIC Red Book 2017 (2nd ed.)", refs: {
    rfi: [["1.9", "Delayed Drawings or Instructions"], ["3.5", "Engineer's Instructions"]],
    rfi_late: [["1.9", "Delayed Drawings or Instructions"], ["8.5", "Extension of Time for Completion"], ["20.2", "Claims for Payment and/or EOT (Notice of Claim within 28 days)"]],
    rfi_change: [["3.5", "Engineer's Instructions"], ["13.3", "Variation Procedure"]],
    submittal: [["4.4", "Contractor's Documents"], ["4.9", "Quality Management and Compliance Verification Systems"]],
    inspection: [["7.3", "Inspection"], ["7.4", "Testing by the Contractor"], ["4.9", "Quality Management and Compliance Verification Systems"]],
    ncr: [["7.5", "Defects and Rejection"], ["7.6", "Remedial Work"], ["4.9", "Quality Management and Compliance Verification Systems"]],
    permit: [["4.8", "Health and Safety Obligations"], ["6.7", "Health and Safety of Personnel"]],
    delay: [["8.4", "Advance Warning"], ["8.5", "Extension of Time for Completion"], ["20.2", "Claims for Payment and/or EOT"]],
  } },
  nec4: { name: "NEC4 Engineering and Construction Contract", refs: {
    rfi: [["13", "Communications"], ["15.1", "Early warning"]],
    rfi_late: [["13.3", "Reply within the period for reply"], ["60.1(6)", "Compensation event: no reply within the period required"]],
    rfi_change: [["14.3", "Project Manager's instruction changing the Scope"], ["60.1(1)", "Compensation event: instruction changing the Scope"], ["61.3", "Contractor notifies a compensation event within eight weeks"]],
    submittal: [["21.2", "Contractor submits design for acceptance"], ["13.4", "Reply to a submission, with reasons if not accepted"]],
    inspection: [["41", "Tests and inspections"], ["40", "Quality management system"]],
    ncr: [["43", "Searching for and notifying Defects"], ["44", "Correcting Defects"], ["45", "Accepting Defects"]],
    permit: [["27.4", "Contractor acts in accordance with the health and safety requirements in the Scope"]],
    delay: [["15.1", "Early warning"], ["61.3", "Notifying compensation events (eight weeks)"], ["62", "Quotations for compensation events"]],
  } },
};
export function contractRefs(form, event) {
  const C = CONTRACTS[form] || fail(`contract form must be ${Object.keys(CONTRACTS).join(" or ")}`);
  const r = C.refs[event] || fail(`event must be one of ${Object.keys(C.refs).join(", ")}`);
  return { form, contract: C.name, event, clauses: r.map(([clause, title]) => ({ clause, title })), note: "Typical references only; check the particular conditions, amendments and contract data of your contract." };
}

export function fieldState(bus) { return (bus.extra.field ||= { records: {}, seq: {}, contract: null, project: null }); }
const nextNo = (s, type, project) => { s.seq[type] = (s.seq[type] || 0) + 1; const p = TYPES[type].prefix; return `${project ? project + "-" : ""}${p}-${String(s.seq[type]).padStart(4, "0")}`; };

/** Create or update a record (draft fields only change while it is not closed). */
export function upsert(s, a, { actor, now, project }) {
  if (a.id) { const r = s.records[a.id] || fail(`no record ${a.id}`, "no_such_element"); if (CLOSED.has(r.status)) fail(`${a.id} is ${r.status}: reopen or raise a new one`);
    const before = JSON.stringify(["zone", "permit_type", "valid_from", "valid_to", "checklist"].map((k) => r[k]));
    for (const k of ["title", "description", "elements", "zone", "level", "discipline", "assigned_to", "due", "priority", "activity", "spec_ref", "drawing_refs", "cost_impact", "time_impact_days", "valid_from", "valid_to", "permit_type", "checklist", "itp_point", "severity", "root_cause", "corrective_action"])
      if (a[k] !== undefined) r[k] = a[k];
    r.history.push({ at: now, by: actor, action: "edited" }); validate(r);
    // a permit whose zone, work type, window or checklist changes after approval goes back for approval (and its conflict check)
    if (r.type === "permit" && ["approved", "active", "suspended"].includes(r.status) && JSON.stringify(["zone", "permit_type", "valid_from", "valid_to", "checklist"].map((k) => r[k])) !== before) {
      r.history.push({ at: now, by: actor, action: `${r.status} -> requested`, note: "safety-critical fields changed: approval withdrawn" }); r.status = "requested"; r.approved_by = null; r.reapproval = true; }
    return r; }
  const type = a.type; if (!TYPES[type]) fail(`type must be ${Object.keys(TYPES).join(", ")}`);
  if (!a.title || String(a.title).trim().length < 4) fail("give a title (what is needed, in a few words)");
  const created = today(now);
  const r = { id: nextNo(s, type, project), type, title: String(a.title).slice(0, 200), description: a.description || "", status: "draft", raised_by: actor, raised: created,
    assigned_to: a.assigned_to || null, due: a.due || addDays(created, TYPES[type].due_days), priority: a.priority || "normal", discipline: a.discipline || null,
    elements: a.elements || [], zone: a.zone || null, level: a.level || null, activity: a.activity || null, spec_ref: a.spec_ref || null, drawing_refs: a.drawing_refs || [],
    cost_impact: a.cost_impact ?? null, time_impact_days: a.time_impact_days ?? null, source: a.source || null, revision: 0, responses: [], history: [{ at: now, by: actor, action: "created" }] };
  if (type === "permit") { r.permit_type = a.permit_type; r.valid_from = a.valid_from; r.valid_to = a.valid_to; r.checklist = a.checklist || {}; }
  if (type === "inspection") { r.itp_point = a.itp_point || "witness"; }
  if (type === "ncr") { r.severity = a.severity || "minor"; r.root_cause = a.root_cause || null; r.corrective_action = a.corrective_action || null; }
  validate(r); s.records[r.id] = r; return r;
}
function validate(r) {
  if (!["low", "normal", "high", "urgent"].includes(r.priority)) fail("priority must be low, normal, high or urgent");
  if (!Number.isFinite(toMs(r.due))) fail(`due must be a date (got ${r.due})`);
  if (r.type === "permit") {
    if (!PERMITS[r.permit_type]) fail(`permit_type must be one of ${Object.keys(PERMITS).join(", ")}`);
    if (!Number.isFinite(toMs(r.valid_from)) || !Number.isFinite(toMs(r.valid_to))) fail("a permit needs valid_from and valid_to (date or date-time)");
    if (toMs(r.valid_to) <= toMs(r.valid_from)) fail("valid_to must be after valid_from");
    if (toMs(r.valid_to) - toMs(r.valid_from) > 7 * DAY) fail("a permit window over 7 days: issue a new permit per shift or day");
    if (!r.zone) fail("a permit needs a zone (where the work happens)");
  }
  if (r.type === "ncr" && !["minor", "major"].includes(r.severity)) fail("severity must be minor or major");
  if (r.type === "inspection" && !["hold", "witness", "review", "surveillance"].includes(r.itp_point)) fail("itp_point must be hold, witness, review or surveillance");
}

/** Permits that would run in the same zone at the same time and must not (see CLASH), plus same-type overlaps. */
export function permitConflicts(s, p) {
  const out = []; const a0 = toMs(p.valid_from), a1 = toMs(p.valid_to);
  for (const q of Object.values(s.records)) {
    if (q.id === p.id || q.type !== "permit" || !["approved", "active", "suspended"].includes(q.status) || q.zone !== p.zone) continue;
    if (!(toMs(q.valid_from) < a1 && a0 < toMs(q.valid_to))) continue;
    const bad = CLASH.some(([x, y]) => (x === p.permit_type && y === q.permit_type) || (y === p.permit_type && x === q.permit_type));
    out.push({ permit: q.id, permit_type: q.permit_type, from: q.valid_from, to: q.valid_to, blocking: bad, reason: bad ? `${p.permit_type} and ${q.permit_type} must not run together in ${p.zone}` : `another ${q.permit_type} permit in ${p.zone} at the same time: coordinate` });
  }
  return out;
}

/** Move a record through its workflow. Checks the transition, the data each step needs and who may do it. */
export function transition(s, a, { actor, now }) {
  const r = s.records[a.id] || fail(`no record ${a.id}`, "no_such_element"); const to = a.to;
  const allowed = FLOW[r.type][r.status] || []; if (!allowed.includes(to)) fail(`${r.id} is ${r.status}: it can go to ${allowed.join(", ") || "nothing (closed)"}, not ${to}`);
  const by = a.by || actor; const notRaiser = (what) => { if (by === r.raised_by) fail(`${what} must be done by someone other than the person who raised ${r.id} (${r.raised_by})`, "forbidden"); };
  const note = a.note || null;
  switch (`${r.type}:${to}`) {
    case "rfi:open": if (!r.assigned_to) fail("assign the RFI (assigned_to) before issuing it"); if (!r.description) fail("describe the question before issuing the RFI"); break;
    case "rfi:answered": if (!a.response) fail("give the response"); notRaiser("Answering"); r.responses.push({ at: now, by, text: a.response, change: !!a.change }); r.answered = today(now); if (a.change) r.change = true; break;
    case "rfi:closed": break;
    case "rfi:open_again": break;
    case "submittal:submitted": if (r.status === "returned") { if (!["C", "D"].includes(r.review_code)) fail("only a C or D return is resubmitted; A and B close"); r.revision += 1; r.review_code = null; r.due = addDays(today(now), TYPES.submittal.due_days); } break;
    case "submittal:under_review": notRaiser("Review"); break;
    case "submittal:returned": if (!REVIEW_CODES[a.code]) fail(`give a review code: ${Object.entries(REVIEW_CODES).map(([k, v]) => `${k} ${v}`).join(", ")}`); notRaiser("Returning a review"); r.review_code = a.code; r.responses.push({ at: now, by, code: a.code, text: a.response || REVIEW_CODES[a.code] }); break;
    case "submittal:closed": if (!["A", "B"].includes(r.review_code)) fail("close a submittal only after an A or B return; C and D are resubmitted"); break;
    case "inspection:inspected": if (!["pass", "fail"].includes(a.result)) fail("give result: pass or fail"); notRaiser("Inspecting"); r.result = a.result; r.responses.push({ at: now, by, result: a.result, text: a.response || "" }); break;
    case "inspection:closed": break;
    case "ncr:action_proposed": { const rc = a.root_cause ?? r.root_cause, ca = a.corrective_action ?? r.corrective_action; if (!rc || !ca) fail("give root_cause and corrective_action"); r.root_cause = rc; r.corrective_action = ca; break; }
    case "ncr:verified": notRaiser("Verifying the corrective action"); r.verified_by = by; break;
    case "ncr:closed": break;
    case "permit:requested": break;
    case "permit:approved": {
      notRaiser("Approving a permit");
      const need = PERMITS[r.permit_type]; const missing = need.filter((q) => r.checklist?.[q] !== true); if (missing.length) fail(`confirm before approval: ${missing.join("; ")}`);
      const c = permitConflicts(s, r).filter((x) => x.blocking); if (c.length) fail(`conflicts: ${c.map((x) => `${x.permit} (${x.reason})`).join("; ")}`, "would_overlap");
      r.approved_by = by; break; }
    case "permit:active": { const t = toMs(a.at || now); if (t < toMs(r.valid_from) || t > toMs(r.valid_to)) fail(`outside the permit window ${r.valid_from} to ${r.valid_to}`); break; }
    case "permit:suspended": if (!note) fail("give the reason for suspending (note)"); break;
    default: break;
  }
  const from = r.status; r.status = to; r.history.push({ at: now, by, action: `${from} -> ${to}`, ...(note ? { note } : {}) });
  if (CLOSED.has(to)) r.closed = today(now);
  return r;
}

/** Register with ageing, overdue flags and simple KPIs (open by type, overdue, average turnaround). */
export function register(s, { type, status, overdue, element, activity, now } = {}) {
  const t = toMs(today(now)); const tNow = now == null ? Date.now() : toMs(String(now).length > 10 ? now : `${now}T23:59:59Z`); let rows = Object.values(s.records);
  if (type) rows = rows.filter((r) => r.type === type); if (status) rows = rows.filter((r) => r.status === status);
  if (element) rows = rows.filter((r) => r.elements.includes(element)); if (activity) rows = rows.filter((r) => r.activity === activity);
  const view = rows.map((r) => { const open = !CLOSED.has(r.status) && r.status !== "draft"; const od = r.type === "permit" ? open && toMs(r.valid_to) < tNow /* window passed but not closed (to the minute) */ : open && !["answered", "returned", "inspected", "verified"].includes(r.status) && toMs(r.due) < t;
    return { id: r.id, type: r.type, title: r.title, status: r.status, priority: r.priority, raised: r.raised, raised_by: r.raised_by, assigned_to: r.assigned_to, due: r.due, overdue: od, days_open: Math.round(((r.closed ? toMs(r.closed) : t) - toMs(r.raised)) / DAY), days_overdue: od ? Math.round((t - toMs(r.due)) / DAY) : 0, elements: r.elements.length, activity: r.activity, zone: r.zone, revision: r.revision, review_code: r.review_code || null, result: r.result || null }; })
    .filter((r) => (overdue ? r.overdue : true)).sort((x, y) => (x.id < y.id ? -1 : 1));
  const kpi = {}; for (const k of Object.keys(TYPES)) { const all = Object.values(s.records).filter((r) => r.type === k); const closed = all.filter((r) => r.closed && !["void", "cancelled"].includes(r.status));
    kpi[k] = { total: all.length, open: all.filter((r) => !CLOSED.has(r.status)).length, overdue: view.filter((r) => r.type === k && r.overdue).length, avg_days_to_close: closed.length ? Math.round((10 * closed.reduce((a, r) => a + (toMs(r.closed) - toMs(r.raised)) / DAY, 0)) / closed.length) / 10 : null }; }
  return { as_of: today(now), count: view.length, kpi, records: view };
}

/**
 * Draft a record from what BIMja already knows: a clash, a scan deviation, a failed inspection, an overdue RFI or a set
 * of elements. The text is composed from model data, so it is specific; a person edits and issues it.
 */
export function compose(from, ctx) {
  const els = (ids) => ids.map((id) => ctx.element(id)).filter(Boolean);
  const label = (e) => `${e.name || e.id} (${e.ifcClass}${e.storey ? `, ${e.storey}` : ""})`;
  switch (from.kind) {
    case "clash": { const c = from.clash || fail("give clash {a, b, volume_m3} from clash_model"); const [A, B] = els([c.a, c.b]); if (!A || !B) fail("clash elements not found", "no_such_element");
      return { type: "rfi", title: `Clash: ${A.name || A.id} with ${B.name || B.id}`.slice(0, 200), elements: [c.a, c.b], level: A.storey || null, priority: c.volume_m3 > 0.05 ? "high" : "normal",
        description: `Coordination found ${label(A)} intersecting ${label(B)}${c.volume_m3 != null ? ` (overlap about ${(+c.volume_m3).toFixed(3)} m³)` : ""}. Please confirm which element moves, or whether an opening or sleeve is intended, and issue revised drawings if the design changes.`, source: { kind: "clash", ...c } }; }
    case "deviation": { const [E] = els([from.element]); if (!E) fail("element not found", "no_such_element");
      return { type: "ncr", title: `As-built deviation: ${E.name || E.id}`.slice(0, 200), elements: [from.element], level: E.storey || null, severity: (from.deviation_mm || 0) > 25 ? "major" : "minor",
        description: `Survey of ${label(E)} differs from the design by about ${from.deviation_mm ?? "?"} mm${from.tolerance_mm ? ` against a ${from.tolerance_mm} mm tolerance` : ""}. Assess structural and fit-out impact; propose acceptance or remedial work.`, source: { kind: "deviation", ...from } }; }
    case "inspection": { const ir = ctx.record(from.id); if (!ir || ir.type !== "inspection") fail("give the id of an inspection request", "no_such_element"); if (ir.result !== "fail") fail(`${ir.id} did not fail`);
      return { type: "ncr", title: `Failed inspection ${ir.id}: ${ir.title}`.slice(0, 200), elements: ir.elements, zone: ir.zone, level: ir.level, activity: ir.activity, severity: "minor",
        description: `Inspection ${ir.id} (${ir.itp_point} point) failed. ${ir.responses.at(-1)?.text || ""}`.trim(), source: { kind: "inspection", id: ir.id } }; }
    case "elements": { const E = els(from.elements || []); if (!E.length) fail("give elements", "no_such_element");
      return { type: from.type || "rfi", title: (from.title || `Query on ${E.length === 1 ? E[0].name || E[0].id : `${E.length} elements`}`).slice(0, 200), elements: from.elements, level: E[0].storey || null,
        description: `${from.question || "Please clarify:"}\nElements: ${E.slice(0, 10).map(label).join("; ")}${E.length > 10 ? `; and ${E.length - 10} more` : ""}.`, source: { kind: "elements" } }; }
    default: fail("from.kind must be clash, deviation, inspection or elements");
  }
}

import { dispatchField } from "../agents/blockers.js";
// Site workflow commands. Each write stamps its time into its own args (`at`) the first time it runs, so the command log
// keeps it and a replay gives the same dates. People are named with `by` (default: the command's actor).
import { fieldState, upsert, transition, register, compose, permitConflicts, contractRefs, TYPES, PERMITS, CONTRACTS, REVIEW_CODES } from "./field.js";
import { xlsx, toBase64 } from "../cost/xlsx.js";

const fail = (m, code = "bad_arg") => { throw Object.assign(new Error(m), { code }); };

export function installField(bus) {
  const S = () => fieldState(bus);
  const project = () => S().project || Object.keys(bus.extra.im?.standard?.fields?.find((f) => f.key === "project")?.codes || {})[0] || null;
  const stamp = (a) => (a.at ||= new Date().toISOString());
  const who = (a, cmd) => String(a.by || cmd.actor || "human").slice(0, 60);
  const els = () => bus.cost.elements();
  const element = (id) => { const m = els(); return m.get(id) || [...m.values()].find((e) => e.globalId === id) || null; };
  const checkEls = (ids = []) => { const bad = ids.filter((id) => !element(id)); if (bad.length) fail(`no element ${bad.slice(0, 5).join(", ")}`, "no_such_element"); };
  const checkAct = (id) => { if (id && !bus.extra.time?.activities?.[id]) fail(`no activity ${id}`, "no_such_element"); };
  const withRefs = (r) => { const form = S().contract; if (!form) return r; const ev = r.type === "rfi" ? (r.change ? "rfi_change" : "rfi") : r.type; return { ...r, contract_refs: contractRefs(form, ev).clauses }; };

  bus.register("field_setup", (a) => {
    const s = S(); if (a.contract != null) { if (a.contract && !CONTRACTS[a.contract]) fail(`contract must be ${Object.keys(CONTRACTS).join(" or ")} (or empty)`); s.contract = a.contract || null; }
    if (a.project != null) s.project = String(a.project).slice(0, 12) || null;
    return { contract: s.contract, contract_name: s.contract ? CONTRACTS[s.contract].name : null, project: project(), numbering: `${project() ? project() + "-" : ""}RFI-0001` };
  });

  bus.register("field_record", (a, cmd) => {
    const now = stamp(a); checkEls(a.elements); checkAct(a.activity);
    const r = upsert(S(), { ...a, }, { actor: who(a, cmd), now, project: project() }); dispatchField(bus,r); return withRefs(r);
  });

  bus.register("field_transition", (a, cmd) => {
    const now = stamp(a); if (!a.id || !a.to) fail("give id and to (the next status)");
    const r = transition(S(), a, { actor: who(a, cmd), now });
    dispatchField(bus,r);
    const out = withRefs(r);
    if (r.type === "rfi" && r.status === "answered" && r.change && S().contract) out.contract_refs = contractRefs(S().contract, "rfi_change").clauses;
    if (r.type === "inspection" && r.result === "fail") out.next = `raise an NCR: field_draft {from:{kind:"inspection", id:"${r.id}"}}`;
    return out;
  });

  bus.register("field_draft", (a, cmd) => {
    const now = stamp(a); const d = compose(a.from || {}, { element, record: (id) => S().records[id] });
    for (const k of ["assigned_to", "activity", "due"]) if (a[k] !== undefined) d[k] = a[k]; // the caller's values win; otherwise keep what the source gave (e.g. the inspection's activity)
    checkAct(d.activity); const r = upsert(S(), d, { actor: who(a, cmd), now, project: project() });
    dispatchField(bus,r);
    return { ...withRefs(r), note: "drafted from model data: review the text, then issue it with field_transition" };
  });

  const reads = { kind: "read" };
  bus.register("field_register", (a) => {
    const reg = register(S(), { type: a.type, status: a.status, overdue: a.overdue, element: a.element, activity: a.activity, now: a.as_of });
    if ((a.format || "json") === "json") return reg;
    if (a.format !== "xlsx") fail("format must be json or xlsx");
    const head = ["ID", "Type", "Title", "Status", "Priority", "Raised", "Raised by", "Assigned to", "Due", "Overdue", "Days open", "Days overdue", "Elements", "Activity", "Zone", "Rev", "Review code", "Result"];
    const rows = reg.records.map((r) => [r.id, TYPES[r.type].label, r.title, r.status, r.priority, r.raised, r.raised_by, r.assigned_to || "", r.due, r.overdue ? "Yes" : "", r.days_open, r.days_overdue || "", r.elements, r.activity || "", r.zone || "", r.revision, r.review_code || "", r.result || ""]);
    const kpi = [["Type", "Total", "Open", "Overdue", "Average days to close"], ...Object.entries(reg.kpi).map(([k, v]) => [TYPES[k].label, v.total, v.open, v.overdue, v.avg_days_to_close ?? ""])];
    return { format: "xlsx", file: "site-register.xlsx", base64: toBase64(xlsx([{ name: "Register", rows: [head, ...rows] }, { name: "KPIs", rows: kpi }])) };
  }, reads);

  bus.register("field_get", (a) => { const r = S().records[a.id] || fail(`no record ${a.id}`, "no_such_element"); const out = withRefs(structuredClone(r));
    if (r.type === "permit") { out.prerequisites = PERMITS[r.permit_type].map((q) => ({ item: q, confirmed: r.checklist?.[q] === true })); out.conflicts = permitConflicts(S(), r); }
    return out; }, reads);

  bus.register("contract_refs", (a) => contractRefs(a.contract || S().contract || fail("give contract: fidic2017 or nec4 (or set it with field_setup)"), a.event || fail(`give event: ${Object.keys(CONTRACTS.fidic2017.refs).join(", ")}`)), reads);

  bus.register("permit_check", (a) => {
    const s = S(); const live = Object.values(s.records).filter((r) => r.type === "permit" && ["approved", "active", "suspended"].includes(r.status) && (!a.zone || r.zone === a.zone));
    const t = a.at ? Date.parse(a.at) : null; const now = t ? live.filter((r) => Date.parse(r.valid_from) <= t && t <= Date.parse(r.valid_to)) : live;
    const conflicts = now.flatMap((r) => permitConflicts(s, r).filter((c) => c.blocking).map((c) => ({ permit: r.id, with: c.permit, reason: c.reason })));
    return { zone: a.zone || "all", at: a.at || null, permits: now.map((r) => ({ id: r.id, permit_type: r.permit_type, zone: r.zone, status: r.status, from: r.valid_from, to: r.valid_to, approved_by: r.approved_by })), conflicts, types: Object.keys(PERMITS), review_codes: REVIEW_CODES };
  }, reads);
  return bus;
}

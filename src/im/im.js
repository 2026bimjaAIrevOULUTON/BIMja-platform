// ISO 19650 information management, in one linked data model kept in bus.extra.im:
//   requirements (OIR, PIR, AIR, EIR items) -> information standard (naming, picklists, codes) -> BEP ->
//   responsibility matrix -> TIDPs -> MIDP -> containers in the CDE (state, status, revision) -> LOIN per element
//   type -> IDS export and checks -> security triage (ISO 19650-5) -> H&S risk register (ISO 19650-6) -> audit.
// Clause references are to BS EN ISO 19650-2:2018 unless stated. Everything here is pure data + functions; the
// command layer (commands.js) validates input and records who did what.
import { defaultStandard, checkName, fixName, nextRevision, STATES } from "./standard.js";

export const CLAUSES = {
  OIR: "ISO 19650-1 5.2 (organizational information requirements)", AIR: "ISO 19650-1 5.4 / 19650-3 5.1 (asset information requirements)",
  PIR: "ISO 19650-1 5.3 / 19650-2 5.1.2 (project information requirements)", EIR: "ISO 19650-2 5.2.1 (exchange information requirements)",
  standard: "ISO 19650-2 5.1.4 (project information standard)", methods: "ISO 19650-2 5.1.5 (production methods and procedures)",
  protocol: "ISO 19650-2 5.1.8 (information protocol)", bep_pre: "ISO 19650-2 5.3.2 (pre-appointment BEP)", capability: "ISO 19650-2 5.3.3 (capability and capacity)",
  mobilisation: "ISO 19650-2 5.3.5 (mobilization plan)", risk: "ISO 19650-2 5.3.6 (information delivery risk register)", bep: "ISO 19650-2 5.4.1 (confirmed BEP)",
  matrix: "ISO 19650-2 5.4.2 (detailed responsibility matrix)", tidp: "ISO 19650-2 5.4.4 (TIDP)", midp: "ISO 19650-2 5.4.5 (MIDP)",
  review: "ISO 19650-2 5.6.4 / 5.7.2 (review and authorization)", accept: "ISO 19650-2 5.7.4 (acceptance)", loin: "ISO 7817-1:2024 (level of information need)",
  security: "ISO 19650-5 (security triage and sensitivity assessment)", hs: "ISO 19650-6:2025 (health and safety information)",
};

export function imState(bus) {
  const s = (bus.extra.im ||= {});
  s.standard ||= defaultStandard(bus.model?.data?.name || "PRJ");
  s.requirements ||= []; s.milestones ||= []; s.teams ||= []; s.matrix ||= []; s.tidp ||= []; s.containers ||= {};
  s.loin ||= []; s.risks ||= []; s.hs ||= []; s.props ||= {}; s.baselines ||= []; s.bep ||= null; s.security ||= null; s.seq ||= 0;
  return s;
}
const nid = (s, p) => `${p}-${String(++s.seq).padStart(4, "0")}`;

// ---------------------------------------------------------------- requirements
export const REQ_KINDS = ["OIR", "PIR", "AIR", "EIR"];
export function addRequirement(s, r) {
  const item = { id: r.id || nid(s, r.kind), kind: r.kind, text: r.text, purpose: r.purpose || "", owner: r.owner || "", parent: r.parent || null,
    milestone: r.milestone || null, loin: r.loin || null, acceptance: r.acceptance || "", format: r.format || "", clause: CLAUSES[r.kind] };
  const i = s.requirements.findIndex((x) => x.id === item.id); if (i >= 0) s.requirements[i] = { ...s.requirements[i], ...item }; else s.requirements.push(item);
  return item;
}
/** A starter set derived from the project brief and type: what owners commonly need (to edit, not to accept blindly). */
export function starterRequirements(type = "building", { heritage = false, twin = false } = {}) {
  const R = [
    ["OIR", "Know the condition, value and risks of the asset to plan maintenance and capital spend", "Asset management planning"],
    ["OIR", "Meet statutory, insurance and health and safety duties for the asset", "Compliance"],
    ["PIR", "Confirm design meets the brief at each stage gate, with quantities for cost checks", "Stage gate decisions"],
    ["PIR", "Coordinated, clash-free design before construction information is issued", "Design coordination"],
    ["AIR", "Register of maintainable assets with location, type, manufacturer, warranty and maintenance needs", "Facilities management (COBie)"],
    ["AIR", "Spaces with names, numbers, areas and use", "Space management"],
    ["EIR", "Federated IFC models per discipline at each milestone, georeferenced, with classification on every element", "Information exchange"],
    ["EIR", "Drawings and schedules generated from the models, named and status-coded to the information standard", "Information exchange"],
    ["EIR", "COBie at handover, checked against the AIR", "Handover"],
  ];
  if (heritage) R.push(["OIR", "Record significance, condition and conservation history of historic fabric", "Conservation management"],
    ["AIR", "Each historic element carries its source, confidence, level of accuracy, significance and condition", "Heritage record"]);
  if (twin) R.push(["OIR", "Live operational data linked to assets with owner, update frequency and provenance", "Digital twin"]);
  if (/infra|road|rail|bridge|utility/i.test(type)) R.push(["AIR", "Linear assets referenced to alignment chainage; utilities carry survey quality level (PAS 128 / ASCE 38)", "Network asset management"]);
  return R.map(([kind, text, purpose]) => ({ kind, text, purpose }));
}

// ---------------------------------------------------------------- milestones, teams, matrix
export function setMilestone(s, m) { const i = s.milestones.findIndex((x) => x.id === m.id); if (i >= 0) s.milestones[i] = { ...s.milestones[i], ...m }; else s.milestones.push(m); s.milestones.sort((a, b) => String(a.date).localeCompare(String(b.date))); return m; }
export function setTeam(s, t) { const i = s.teams.findIndex((x) => x.id === t.id); if (i >= 0) s.teams[i] = { ...s.teams[i], ...t }; else s.teams.push(t); return t; }
/** Detailed responsibility matrix rows: {deliverable, form, discipline, milestone, lead (task team), raci:{team: R|A|C|I}} */
export function buildMatrix(s) {
  const rows = [];
  const teams = s.teams.length ? s.teams : [{ id: "LAP", discipline: "Z", name: "Lead appointed party" }];
  const lead = teams.find((t) => t.lead) || teams[0];
  for (const t of teams) for (const req of s.requirements.filter((r) => r.kind === "EIR" || r.kind === "AIR")) {
    if (t.disciplines && req.disciplines && !req.disciplines.some((d) => t.disciplines.includes(d))) continue;
    rows.push({ deliverable: req.text, requirement: req.id, task_team: t.id, discipline: t.discipline || "Z", milestone: req.milestone, raci: { [t.id]: "R", [lead.id]: t.id === lead.id ? "R" : "A" } });
  }
  s.matrix = rows; return rows;
}

// ---------------------------------------------------------------- TIDP / MIDP
export function addTidpRow(s, row) {
  const std = s.standard; const name = row.name;
  const chk = checkName(std, name);
  const prev = s.tidp.find((x) => (row.id && x.id === row.id) || (!row.id && x.name === name));
  const r = { id: row.id || prev?.id || nid(s, "TIDP"), task_team: row.task_team, name, title: row.title || "", form: chk.fields.form || row.form || "", discipline: chk.fields.discipline || row.discipline || "",
    milestone: row.milestone || null, due: row.due || null, loin: row.loin || null, requirement: row.requirement || null, status_target: row.status_target || "S2", hours: row.hours ?? null,
    predecessors: row.predecessors || [], name_ok: chk.ok };
  const i = s.tidp.findIndex((x) => x.id === r.id); if (i >= 0) s.tidp[i] = { ...s.tidp[i], ...r }; else s.tidp.push(r);
  return r;
}
/** MIDP = the TIDPs combined, checked against milestones and each other. */
export function buildMidp(s) {
  const ms = Object.fromEntries(s.milestones.map((m) => [m.id, m])); const issues = [];
  const rows = [...s.tidp].sort((a, b) => String(a.due || ms[a.milestone]?.date || "").localeCompare(String(b.due || ms[b.milestone]?.date || "")));
  const byName = new Map(); for (const r of rows) { if (byName.has(r.name)) issues.push({ row: r.id, issue: `duplicate container name ${r.name} (also ${byName.get(r.name)})` }); byName.set(r.name, r.id); }
  for (const r of rows) {
    if (!r.name_ok) issues.push({ row: r.id, issue: `name ${r.name} does not meet the information standard` });
    const m = ms[r.milestone]; if (r.milestone && !m) issues.push({ row: r.id, issue: `unknown milestone ${r.milestone}` });
    if (m && r.due && r.due > m.date) issues.push({ row: r.id, issue: `due ${r.due} is after milestone ${m.id} (${m.date})` });
    for (const p of r.predecessors) { const q = s.tidp.find((x) => x.id === p || x.name === p); if (!q) issues.push({ row: r.id, issue: `predecessor ${p} not found` }); else if (q.due && r.due && q.due > r.due) issues.push({ row: r.id, issue: `predecessor ${q.name} is due after it (${q.due} > ${r.due})` }); }
    if (!r.loin && r.form && /^M[23]$|^CM$/i.test(r.form)) issues.push({ row: r.id, issue: "model container without a level of information need" });
  }
  const teams = [...new Set(rows.map((r) => r.task_team))];
  return { rows, teams, by_milestone: s.milestones.map((m) => ({ milestone: m.id, date: m.date, containers: rows.filter((r) => r.milestone === m.id).length })), issues };
}

// ---------------------------------------------------------------- CDE containers: state, status, revision
export function upsertContainer(s, c) {
  const chk = checkName(s.standard, c.name); const prev = s.containers[c.name];
  const box = prev || { name: c.name, state: "wip", status: "S0", revision: "P01", history: [] };
  Object.assign(box, { title: c.title ?? box.title ?? "", form: chk.fields.form, discipline: chk.fields.discipline, name_ok: chk.ok, task_team: c.task_team ?? box.task_team ?? null,
    classification: c.classification ?? box.classification ?? null, elements: c.elements ?? box.elements ?? [] });
  s.containers[c.name] = box; return box;
}
/** Move a container: share (status S1-S7), publish (A/B/CR, contractual revision), archive, or revise back to WIP. */
export function transition(s, name, to, { status, by, approved_by, checks = [] } = {}) {
  const box = s.containers[name]; if (!box) throw Object.assign(new Error(`no container ${name}`), { code: "no_such_element" });
  const std = s.standard; const st = status ? std.status[status] : null;
  if (status && !st) throw Object.assign(new Error(`status ${status} is not in the information standard`), { code: "bad_arg" });
  if (!STATES.includes(to)) throw Object.assign(new Error(`state must be ${STATES.join(", ")}`), { code: "bad_arg" });
  if (status && st.state !== to) throw Object.assign(new Error(`status ${status} belongs to the ${st.state} state, not ${to}`), { code: "bad_arg" });
  const allowed = { wip: ["shared"], shared: ["wip", "published", "shared"], published: ["archived", "wip"], archived: [] };
  if (!allowed[box.state].includes(to)) throw Object.assign(new Error(`${box.state} -> ${to} is not allowed (${box.state} can go to ${allowed[box.state].join(", ") || "nothing"})`), { code: "bad_arg" });
  if (to !== "wip" && to !== "archived" && !box.name_ok) throw Object.assign(new Error(`${name} does not meet the naming standard; fix it before sharing (im_naming)`), { code: "bad_arg" });
  if (to === "published" && !approved_by) throw Object.assign(new Error("publishing needs approved_by: the appointing party's acceptance (ISO 19650-2 5.7.4)"), { code: "bad_arg" });
  const from = { state: box.state, status: box.status, revision: box.revision };
  if (/^P/.test(box.revision)) box.lastP = box.revision.split(".")[0];
  if (to === "wip") { box.revision = box.state === "published" ? nextRevision(box.lastP || "P01") : nextRevision(box.revision, { minor: /^P/.test(box.revision) }); box.status = "S0"; }
  if (to === "shared") box.status = status || "S2";
  if (to === "published") { box.status = status || "A1"; box.revision = nextRevision(box.lastC || null, { contractual: true }); box.lastC = box.revision; }
  box.state = to; box.history.push({ from, to: { state: box.state, status: box.status, revision: box.revision }, by: by || null, approved_by: approved_by || null, checks });
  return box;
}

// ---------------------------------------------------------------- LOIN (ISO 7817-1) and IDS export
// {id, object: {ifc_class?, classification?, name?}, purpose, milestone, actor, geometry:{detail, dimensionality, location, appearance, parametric}, properties:[{pset, name, datatype?, value?}], documentation:[...]}
export function addLoin(s, l) { const item = { ...l, id: l.id || nid(s, "LOIN"), clause: CLAUSES.loin }; const i = s.loin.findIndex((x) => x.id === item.id); if (i >= 0) s.loin[i] = item; else s.loin.push(item); return item; }
const X = (v) => String(v ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
/** buildingSMART IDS 1.0 XML: one specification per LOIN row; alphanumeric facets become property requirements. */
export function idsXml(s, { title, author = "bim@example.com", version = "1.0", date } = {}) {
  const specs = s.loin.map((l) => {
    const app = []; if (l.object?.ifc_class) app.push(`<ids:entity><ids:name><ids:simpleValue>${X(String(l.object.ifc_class).toUpperCase())}</ids:simpleValue></ids:name></ids:entity>`);
    if (l.object?.classification) app.push(`<ids:classification><ids:value><xs:restriction base="xs:string"><xs:pattern value="${X(l.object.classification)}.*"/></xs:restriction></ids:value><ids:system><ids:simpleValue>${X(l.object.system || l.classification_required || "Uniclass 2015")}</ids:simpleValue></ids:system></ids:classification>`);
    const req = (l.properties || []).map((p) => `<ids:property${p.datatype ? ` dataType="${X(String(p.datatype).toUpperCase())}"` : ""} cardinality="required"><ids:propertySet><ids:simpleValue>${X(p.pset)}</ids:simpleValue></ids:propertySet><ids:baseName><ids:simpleValue>${X(p.name)}</ids:simpleValue></ids:baseName>${p.value != null ? `<ids:value><ids:simpleValue>${X(p.value)}</ids:simpleValue></ids:value>` : ""}</ids:property>`);
    if (l.classification_required) req.push(`<ids:classification cardinality="required"><ids:system><ids:simpleValue>${X(l.classification_required)}</ids:simpleValue></ids:system></ids:classification>`);
    if (l.object?.name) app.push(`<ids:attribute><ids:name><ids:simpleValue>Name</ids:simpleValue></ids:name><ids:value><xs:restriction base="xs:string"><xs:pattern value=".*${X(String(l.object.name).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))}.*"/></xs:restriction></ids:value></ids:attribute>`);
    return `<ids:specification name="${X(l.id + (l.purpose ? " - " + l.purpose : ""))}" ifcVersion="IFC4 IFC4X3_ADD2"${l.milestone ? ` identifier="${X(l.milestone)}"` : ""}><ids:applicability minOccurs="0" maxOccurs="unbounded">${app.join("") || "<ids:entity><ids:name><xs:restriction base=\"xs:string\"><xs:pattern value=\"IFC.*\"/></xs:restriction></ids:name></ids:entity>"}</ids:applicability><ids:requirements>${req.join("")}</ids:requirements></ids:specification>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>\n<ids:ids xmlns:ids="http://standards.buildingsmart.org/IDS" xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:schemaLocation="http://standards.buildingsmart.org/IDS http://standards.buildingsmart.org/IDS/1.0/ids.xsd"><ids:info><ids:title>${X(title || "Level of information need")}</ids:title><ids:version>${X(version)}</ids:version><ids:author>${X(author)}</ids:author>${date ? `<ids:date>${X(date)}</ids:date>` : ""}<ids:purpose>Generated by BIMja from the project's level of information need (ISO 7817-1)</ids:purpose></ids:info><ids:specifications>${specs.join("")}</ids:specifications></ids:ids>`;
}
/** Check the model's element records (authored or opened IFC) against the LOIN rows (same logic as the IDS). */
export function checkLoin(s, records, { limit = 200 } = {}) {
  const out = []; let checked = 0, passed = 0;
  for (const l of s.loin) {
    const apply = [...records.values()].filter((e) => !e.isPart && (!l.object?.ifc_class || e.ifcClass.toLowerCase() === String(l.object.ifc_class).toLowerCase())
      && (!l.object?.classification || String(propsOf(s, e).Classification?.Code || "").startsWith(l.object.classification))
      && (!l.object?.name || String(e.name).includes(l.object.name)));
    for (const e of apply) { checked++; const p = propsOf(s, e); const miss = [];
      for (const q of l.properties || []) { const v = p[q.pset]?.[q.name]; if (v == null || v === "") miss.push(`${q.pset}.${q.name}`); else if (q.value != null && String(v) !== String(q.value)) miss.push(`${q.pset}.${q.name} = ${v} (expected ${q.value})`); }
      if (l.classification_required && !p.Classification?.Code) miss.push(`classification (${l.classification_required})`);
      if (miss.length) { if (out.length < limit) out.push({ loin: l.id, element: e.id, name: e.name, ifc_class: e.ifcClass, missing: miss }); } else passed++; }
  }
  return { rules: s.loin.length, checked, passed, failed: checked - passed, failures: out };
}
/** psets from the model plus BIMja information-management properties (classification, provenance, heritage, ISO 19650 metadata). */
export function propsOf(s, e) { const extra = s.props[e.id] || s.props[e.globalId] || {}; const p = { ...(e.psets || {}) }; for (const [k, v] of Object.entries(extra)) p[k] = { ...(p[k] || {}), ...v }; return p; }

// ---------------------------------------------------------------- security (ISO 19650-5) and H&S (ISO 19650-6)
export const TRIAGE_QUESTIONS = [
  ["public_function", "Is the asset (or part of it) critical national infrastructure, a defence, government, emergency-service or navigational function?"],
  ["people_risk", "Could information about it be used to harm people (crowded place, vulnerable users, high-profile occupants)?"],
  ["commercial", "Is any information commercially sensitive or subject to an NDA or third-party rights?"],
  ["security_systems", "Does the information show security systems, controls, access routes, utilities or plant that could be attacked?"],
  ["neighbours", "Would information about this asset expose a sensitive neighbouring asset?"],
];
export function securityTriage(answers = {}) {
  const yes = TRIAGE_QUESTIONS.filter(([k]) => answers[k] === true).map(([k]) => k);
  const level = yes.includes("public_function") || yes.includes("security_systems") ? "ST3" : yes.length ? "ST2" : "ST1";
  const actions = { ST1: ["No security-minded approach needed beyond standard information security; record the triage"],
    ST2: ["Sensitivity assessment; restrict sharing of the sensitive containers; mark them in the CDE", "Do not publish sensitive detail in public models or media"],
    ST3: ["Appoint a security-minded lead; produce a security management plan (BAMS) and security information requirements", "Separate sensitive containers; need-to-know access; review every external publication", "Public twins show simplified geometry without security systems, access routes or plant"] }[level];
  return { level, triggered_by: yes, actions, clause: CLAUSES.security, note: "Triage logic is BIMja's simplified reading of ISO 19650-5; confirm the outcome with the security-minded lead." };
}
export function addHsRisk(s, r) { const item = { id: r.id || nid(s, "HS"), hazard: r.hazard, risk: r.risk || "", treatment: r.treatment || "", residual: r.residual || "", owner: r.owner || "", elements: r.elements || [], stage: r.stage || "", status: r.status || "open", clause: CLAUSES.hs }; const i = s.hs.findIndex((x) => x.id === item.id); if (i >= 0) s.hs[i] = item; else s.hs.push(item); return item; }

// ---------------------------------------------------------------- BEP
export function bepDocument(s, { brief = {}, team = null, project = "Project" } = {}) {
  const std = s.standard; const midp = buildMidp(s); const t = s.teams.length ? s.teams : (team?.members || []).map((m) => ({ id: m.id, name: m.title, discipline: m.discipline || "Z" }));
  const L = [];
  L.push(`# BIM execution plan: ${project}`, "", `Status: ${s.bep?.stage === "post" ? "post-appointment (ISO 19650-2 5.4.1)" : "pre-appointment (ISO 19650-2 5.3.2)"} · generated by BIMja from the project's information model; review before issue.`, "");
  L.push("## 1. Project and information requirements", "", `Project type: ${brief.type || "-"}. ${brief.description || ""}`, "");
  for (const k of ["OIR", "PIR", "AIR", "EIR"]) { const r = s.requirements.filter((x) => x.kind === k); if (r.length) { L.push(`**${k}** (${CLAUSES[k]})`, ""); r.forEach((x) => L.push(`- ${x.id}: ${x.text}${x.purpose ? ` (purpose: ${x.purpose})` : ""}${x.milestone ? `, by ${x.milestone}` : ""}`)); L.push(""); } }
  L.push("## 2. Delivery team", "", "| Task team | Discipline | Lead |", "|---|---|---|", ...t.map((m) => `| ${m.name || m.id} | ${m.discipline || "-"} | ${m.lead ? "yes" : ""} |`), "");
  L.push("## 3. Information delivery strategy", "", "- Federated models per discipline in IFC, exchanged at each milestone through the CDE.", "- Drawings, schedules and registers generated from the models.", "- Level of information need per element type (ISO 7817-1), checked automatically with an IDS file before each exchange.", "");
  L.push("## 4. Milestones", "", ...(s.milestones.length ? ["| Milestone | Date | Description |", "|---|---|---|", ...s.milestones.map((m) => `| ${m.id} | ${m.date || "-"} | ${m.description || ""} |`)] : ["To be agreed."]), "");
  L.push("## 5. Information standard", "", `Container names: ${std.fields.map((f) => f.label).join(std.delimiter)}, e.g. \`${exampleName(std)}\`.`, `Status codes: ${Object.entries(std.status).map(([k, v]) => `${k} ${v.description}`).slice(0, 8).join("; ")}; …`, "Revisions: P01, P02 … while preliminary (P01.01 for minor WIP versions); C01, C02 … once contractual.", `Source: ${std.source}`, "");
  L.push("## 6. Production methods and procedures", "", "- Units mm; project base point and survey point georeferenced (IfcMapConversion).", "- Classification on every element; BIMja ids kept through IFC and Revit exchanges.", "- Model checks before sharing: naming, classification, LOIN/IDS, clashes (pairwise by discipline).", "- CDE workflow: WIP -> shared (S1-S7) -> published (A/B, contractual revision) -> archived; publishing needs the appointing party's acceptance.", "");
  L.push("## 7. Level of information need", "", ...(s.loin.length ? ["| Id | Object | Purpose | Milestone | Properties |", "|---|---|---|---|---|", ...s.loin.map((l) => `| ${l.id} | ${l.object?.ifc_class || l.object?.classification || "-"} | ${l.purpose || ""} | ${l.milestone || ""} | ${(l.properties || []).map((p) => `${p.pset}.${p.name}`).join(", ")} |`)] : ["To be defined (im_loin)."]), "");
  L.push("## 8. Responsibility matrix and MIDP", "", `Responsibility rows: ${s.matrix.length}. TIDP rows: ${s.tidp.length} from ${midp.teams.length} task teams. MIDP issues: ${midp.issues.length}.`, "");
  L.push("## 9. Security (ISO 19650-5)", "", s.security ? `Triage ${s.security.level}: ${s.security.actions.join(" ")}` : "Security triage not done yet (im_security).", "");
  L.push("## 10. Health and safety information (ISO 19650-6)", "", s.hs.length ? `${s.hs.length} risks in the register, ${s.hs.filter((h) => h.status === "open").length} open.` : "H&S risk register empty (im_hs).", "");
  L.push("## 11. Risks to information delivery (ISO 19650-2 5.3.6)", "", ...(s.risks.length ? s.risks.map((r) => `- ${r.id}: ${r.text} (owner ${r.owner || "-"}, mitigation: ${r.mitigation || "-"})`) : ["None recorded."]), "");
  return L.join("\n");
}
export function exampleName(std) { return std.fields.map((f) => f.key === "number" ? "0001" : f.codes ? Object.keys(f.codes)[0] : "XX").join(std.delimiter); }

// ---------------------------------------------------------------- Revit shared parameter file
import { createHash } from "./hash.js";
const uuid5 = (name) => { const h = createHash(`bimja-sp/${name}`); return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-${((parseInt(h[16], 16) & 3) | 8).toString(16)}${h.slice(17, 20)}-${h.slice(20, 32)}`; };
export function sharedParameterFile(s) {
  const groups = new Map(); const add = (g, name, type = "TEXT", desc = "") => { if (!groups.has(g)) groups.set(g, new Map()); groups.get(g).set(name, { type, desc }); };
  for (const n of ["ISO19650_Project", "ISO19650_Originator", "ISO19650_FunctionalBreakdown", "ISO19650_SpatialBreakdown", "ISO19650_Form", "ISO19650_Discipline", "ISO19650_Number", "ISO19650_Status", "ISO19650_Revision"]) add("ISO 19650", n, "TEXT", "Container metadata (information standard)");
  for (const n of ["Classification.Code", "Classification.Title", "Classification.System"]) add("Classification", n.replace(".", "_"));
  for (const n of ["Provenance_Source", "Provenance_Confidence", "Provenance_LOA"]) add("Provenance", n);
  for (const l of s.loin) for (const p of l.properties || []) add(p.pset, p.name, ({ real: "NUMBER", integer: "INTEGER", boolean: "YESNO", length: "LENGTH", area: "AREA", volume: "VOLUME" })[String(p.datatype || "").toLowerCase().replace(/^ifc/, "")] || "TEXT", `LOIN ${l.id}`);
  const lines = ["# This is a Revit shared parameter file.", "# Do not edit manually.", "*META\tVERSION\tMINVERSION", "META\t2\t1", "*GROUP\tID\tNAME"];
  const gids = [...groups.keys()]; gids.forEach((g, i) => lines.push(`GROUP\t${i + 1}\t${g}`));
  lines.push("*PARAM\tGUID\tNAME\tDATATYPE\tDATACATEGORY\tGROUP\tVISIBLE\tDESCRIPTION\tUSERMODIFIABLE\tHIDEWHENNOVALUE");
  gids.forEach((g, i) => { for (const [n, v] of groups.get(g)) lines.push(`PARAM\t${uuid5(g + "/" + n)}\t${n}\t${v.type}\t\t${i + 1}\t1\t${v.desc}\t1\t0`); });
  return lines.join("\r\n") + "\r\n";
}

// ---------------------------------------------------------------- project onboarding audit and baseline
/** Audit an existing (possibly messy) project: deliverable chain, containers, model data, LOIN, security. */
export function audit(s, records, { model, brief } = {}) {
  const F = []; const add = (severity, area, finding, fix, ref) => F.push({ severity, area, finding, fix, ref });
  const has = (k) => s.requirements.some((r) => r.kind === k);
  for (const k of ["OIR", "PIR", "AIR", "EIR"]) if (!has(k)) add(k === "EIR" ? "high" : "medium", "requirements", `no ${k} recorded`, `im_requirement {kind:"${k}"} or im_setup to start from a template`, CLAUSES[k]);
  if (!s.bep) add("high", "BEP", "no BIM execution plan", "im_bep", CLAUSES.bep_pre);
  if (!s.milestones.length) add("high", "milestones", "no information delivery milestones", "im_milestone", CLAUSES.PIR);
  if (!s.teams.length) add("medium", "delivery team", "no task teams defined", "im_team", CLAUSES.capability);
  if (!s.matrix.length) add("medium", "responsibility", "no detailed responsibility matrix", "im_matrix", CLAUSES.matrix);
  if (!s.tidp.length) add("high", "TIDP/MIDP", "no information delivery plan", "im_tidp then im_midp", CLAUSES.midp);
  else for (const i of buildMidp(s).issues) add("medium", "MIDP", i.issue, "correct the TIDP row", CLAUSES.midp);
  if (!s.loin.length) add("high", "LOIN", "no level of information need", "im_loin", CLAUSES.loin);
  if (!s.security) add("medium", "security", "no security triage", "im_security", CLAUSES.security);
  if (!s.hs.length) add("low", "H&S", "health and safety risk register is empty", "im_hs", CLAUSES.hs);
  for (const c of Object.values(s.containers)) { if (!c.name_ok) add("medium", "naming", `container ${c.name} does not meet the naming standard`, "im_naming {fix:true}", CLAUSES.standard); if (c.state !== "wip" && c.status === "S0") add("medium", "CDE", `${c.name} is ${c.state} with status S0`, "set a shared or published status", CLAUSES.review); }
  // model data
  const recs = [...records.values()].filter((e) => !e.isPart);
  const noClass = recs.filter((e) => !propsOf(s, e).Classification?.Code); if (recs.length && noClass.length) add(noClass.length / recs.length > 0.2 ? "high" : "medium", "model", `${noClass.length} of ${recs.length} elements have no classification`, "im_props {classify:true} or assign codes from the project classification", CLAUSES.EIR);
  const proxies = recs.filter((e) => e.ifcClass === "IfcBuildingElementProxy"); if (proxies.length > recs.length * 0.3 && recs.length > 10) add("medium", "model", `${proxies.length} elements are generic proxies (IfcBuildingElementProxy)`, "give elements a specific IFC class", "IFC 4.3 / EIR");
  const names = new Map(); for (const e of recs) names.set(e.name, (names.get(e.name) || 0) + 1);
  const dup = [...names.entries()].filter(([n, c]) => c > 1 && /^[A-Z]{1,3}-?\d+$/.test(n)); if (dup.length) add("low", "model", `${dup.length} duplicate marks (e.g. ${dup[0][0]} x${dup[0][1]})`, "renumber marks", "BEP 6");
  if (model && !model.data.geo && !model.data.site?.geo) add("medium", "georeferencing", "model is not georeferenced", "geolocate {lat, lon}", "IFC IfcMapConversion");
  if (s.loin.length && recs.length) { const c = checkLoin(s, records, { limit: 20 }); if (c.failed) add("high", "LOIN", `${c.failed} of ${c.checked} elements miss required information`, "im_check for the list; fill properties (im_props)", CLAUSES.loin); }
  const order = { high: 0, medium: 1, low: 2 }; F.sort((a, b) => order[a.severity] - order[b.severity]);
  const score = Math.max(0, 100 - F.reduce((t, f) => t + ({ high: 12, medium: 5, low: 1 })[f.severity], 0));
  return { score, findings: F, counts: { high: F.filter((f) => f.severity === "high").length, medium: F.filter((f) => f.severity === "medium").length, low: F.filter((f) => f.severity === "low").length }, elements: recs.length };
}
export function baseline(s, bus, label) {
  const snap = JSON.stringify({ model: bus.model.data, im: { ...s, baselines: undefined } });
  const b = { id: nid(s, "BASE"), label: label || "Baseline", at: new Date().toISOString(), rev: bus.rev ?? null, hash: createHash(snap), elements: Object.keys(bus.model.data.elements).length, requirements: s.requirements.length, containers: Object.keys(s.containers).length };
  s.baselines.push(b); return b;
}
export { checkName, fixName, nextRevision };

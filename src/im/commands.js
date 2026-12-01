// ISO 19650 information management commands (headless-safe). State: bus.extra.im (see im.js).
import { imState, addRequirement, starterRequirements, REQ_KINDS, setMilestone, setTeam, buildMatrix, addTidpRow, buildMidp, upsertContainer, transition,
  addLoin, idsXml, checkLoin, securityTriage, TRIAGE_QUESTIONS, addHsRisk, bepDocument, sharedParameterFile, audit, baseline, checkName, fixName, exampleName, CLAUSES } from "./im.js";
import { defaultStandard } from "./standard.js";
import { xlsx, toBase64 } from "../cost/xlsx.js";

const fail = (m, code = "bad_arg") => { throw Object.assign(new Error(m), { code }); };
const txt = (v, name, n = 400) => { if (v == null || String(v).trim() === "") fail(`${name} is required`); return String(v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, " ").trim().slice(0, n); };
const opt = (v, n = 400) => v == null ? undefined : String(v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, " ").trim().slice(0, n);
const date = (v, name) => { if (v == null) return null; const s = String(v); if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) fail(`${name} must be YYYY-MM-DD`); return s; };
const code = (v, name) => { const s = txt(v, name, 40); if (!/^[\w.\-]+$/.test(s)) fail(`${name}: letters, digits, dot, dash or underscore only`); return s; };
const list = (v, name) => { if (v == null) return []; if (!Array.isArray(v)) fail(`${name} must be a list`); return v; };

export function installIM(bus) {
  const S = () => imState(bus);
  const records = () => bus.cost?.elements ? bus.cost.elements() : new Map();

  bus.register("im_setup", (a) => {
    const s = S(); const brief = bus.extra.brief || {};
    if (a.project_code || a.originator || !bus.extra.im?.standard_set) {
      const std = defaultStandard(a.project_code || bus.model.data.name || "PRJ");
      if (a.originator) std.fields.find((f) => f.key === "originator").codes = { [code(a.originator, "originator").toUpperCase()]: opt(a.originator_name, 80) || "Originator" };
      s.standard = std; s.standard_set = true;
    }
    const added = [];
    if (a.starter !== false) for (const r of starterRequirements(a.type || brief.type || "building", { heritage: !!a.heritage, twin: !!a.twin })) if (!s.requirements.some((x) => x.text === r.text)) added.push(addRequirement(s, r).id);
    if (!s.teams.length && bus.extra.team?.members?.length) for (const m of bus.extra.team.members) setTeam(s, { id: m.id, name: m.title, discipline: m.discipline || "Z", lead: m.id === "architect" || m.id === "coordinator" });
    for (const m of list(a.milestones, "milestones")) setMilestone(s, { id: code(m.id, "milestone id"), date: date(m.date, "milestone date"), description: opt(m.description, 200) || "" });
    return { standard: s.standard.name, example_name: exampleName(s.standard), requirements_added: added.length, requirements: s.requirements.length, teams: s.teams.length, milestones: s.milestones.length,
      next: "im_requirement to edit requirements, im_loin per element type, im_tidp per task team, then im_midp, im_bep and im_audit" };
  });

  bus.register("im_standard", (a) => {
    const s = S(); const std = s.standard;
    if (a.reset) s.standard = defaultStandard(a.project_code || bus.model.data.name);
    if (a.delimiter != null) { const d = String(a.delimiter); if (!/^[-_.]$/.test(d)) fail("delimiter must be -, _ or ."); s.standard.delimiter = d; }
    if (a.field) { const f = s.standard.fields.find((x) => x.key === a.field) || fail(`field must be one of ${s.standard.fields.map((x) => x.key).join(", ")}`);
      if (a.codes) { if (typeof a.codes !== "object" || Array.isArray(a.codes)) fail("codes must be {CODE: description}"); f.codes = a.replace ? {} : { ...(f.codes || {}) }; for (const [k, v] of Object.entries(a.codes)) f.codes[code(k, "code")] = opt(v, 120) || ""; }
      if (a.pattern != null) { try { new RegExp(a.pattern); } catch { fail("pattern is not a valid regular expression"); } f.pattern = String(a.pattern); }
      if (a.min != null) f.min = Number(a.min); if (a.max != null) f.max = Number(a.max); }
    if (a.status) { if (typeof a.status !== "object") fail("status must be {CODE: {state, description}}"); for (const [k, v] of Object.entries(a.status)) { if (!["wip", "shared", "published", "archived"].includes(v?.state)) fail(`status ${k}: state must be wip, shared, published or archived`); s.standard.status[code(k, "status")] = { state: v.state, description: opt(v.description, 120) || "" }; } }
    if (a.name) s.standard.name = opt(a.name, 120);
    s.standard_set = true;
    for (const c of Object.values(s.containers)) c.name_ok = checkName(s.standard, c.name).ok;
    return { standard: s.standard, example_name: exampleName(s.standard) };
  });

  bus.register("im_requirement", (a) => {
    const s = S(); const kind = String(a.kind || "").toUpperCase(); if (!REQ_KINDS.includes(kind)) fail(`kind must be ${REQ_KINDS.join(", ")}`);
    if (a.delete) { const i = s.requirements.findIndex((r) => r.id === a.id); if (i < 0) fail(`no requirement ${a.id}`, "no_such_element"); return { deleted: s.requirements.splice(i, 1)[0].id }; }
    const r = addRequirement(s, { id: a.id ? code(a.id, "id") : undefined, kind, text: txt(a.text, "text", 600), purpose: opt(a.purpose, 200), owner: opt(a.owner, 120), parent: a.parent ? code(a.parent, "parent") : null,
      milestone: a.milestone ? code(a.milestone, "milestone") : null, loin: a.loin ? code(a.loin, "loin") : null, acceptance: opt(a.acceptance, 400), format: opt(a.format, 120) });
    if (a.disciplines) r.disciplines = list(a.disciplines, "disciplines").map((d) => code(d, "discipline"));
    return r;
  });

  bus.register("im_milestone", (a) => setMilestone(S(), { id: code(a.id, "id"), date: date(a.date, "date"), description: opt(a.description, 200) || "", stage: opt(a.stage, 40) }));
  bus.register("im_team", (a) => setTeam(S(), { id: code(a.id, "id"), name: txt(a.name, "name", 120), discipline: a.discipline ? code(a.discipline, "discipline") : "Z", lead: !!a.lead, organisation: opt(a.organisation, 120), capacity: opt(a.capacity, 200), disciplines: a.disciplines ? list(a.disciplines, "disciplines") : undefined }));
  bus.register("im_matrix", () => { const rows = buildMatrix(S()); return { rows: rows.length, matrix: rows, clause: CLAUSES.matrix }; });

  bus.register("im_tidp", (a) => {
    const s = S(); const rows = a.rows ? list(a.rows, "rows") : [a]; if (!rows.length) fail("give rows: [{task_team, name, title, milestone, due}]");
    const out = rows.map((r, i) => { if (!s.teams.some((t) => t.id === r.task_team)) fail(`rows[${i}]: task_team ${r.task_team} is not defined (im_team)`, "no_such_element");
      return addTidpRow(s, { id: r.id, task_team: r.task_team, name: txt(r.name, `rows[${i}].name`, 120), title: opt(r.title, 200), milestone: r.milestone ? code(r.milestone, "milestone") : null, due: date(r.due, "due"), loin: r.loin ? code(r.loin, "loin") : null,
        requirement: r.requirement ? code(r.requirement, "requirement") : null, status_target: r.status_target ? code(r.status_target, "status_target") : "S2", hours: r.hours != null ? Number(r.hours) : null, predecessors: list(r.predecessors, "predecessors") }); });
    for (const r of out) upsertContainer(s, { name: r.name, title: r.title, task_team: r.task_team });
    return { added: out.length, rows: out, names_failing: out.filter((r) => !r.name_ok).map((r) => r.name) };
  });

  bus.register("im_midp", (a) => {
    const m = buildMidp(S()); if (a.format !== "xlsx") return { ...m, clause: CLAUSES.midp };
    const head = ["Id", "Task team", "Container name", "Title", "Form", "Discipline", "Milestone", "Due", "LOIN", "Requirement", "Target status", "Hours", "Predecessors", "Name OK"];
    const rows = [head, ...m.rows.map((r) => [r.id, r.task_team, r.name, r.title, r.form, r.discipline, r.milestone || "", r.due || "", r.loin || "", r.requirement || "", r.status_target, r.hours ?? "", r.predecessors.join(" "), r.name_ok ? "yes" : "no"])];
    return { issues: m.issues.length, filename: "MIDP.xlsx", base64: toBase64(xlsx([{ name: "MIDP", rows }, { name: "Issues", rows: [["Row", "Issue"], ...m.issues.map((i) => [i.row, i.issue])] }])) };
  }, { kind: "read" });

  bus.register("im_naming", (a) => {
    const s = S(); const names = a.names ? list(a.names, "names") : a.name ? [a.name] : Object.keys(s.containers);
    if (!names.length) fail("give name or names, or register containers first (im_container)");
    return { standard: s.standard.name, results: names.slice(0, 2000).map((n) => { const c = checkName(s.standard, n); return a.fix && !c.ok ? { name: n, ok: false, problems: c.problems, suggestion: fixName(s.standard, n, a.hints || {}) } : { name: n, ok: c.ok, problems: c.problems }; }) };
  }, { kind: "read" });

  bus.register("im_container", (a) => {
    const s = S(); const items = a.containers ? list(a.containers, "containers") : [a];
    const out = items.map((c, i) => { const name = txt(c.name, `containers[${i}].name`, 120); if (c.rename) { const to = txt(c.rename, "rename", 120); const box = s.containers[name] || fail(`no container ${name}`, "no_such_element"); delete s.containers[name]; box.history.push({ renamed_from: name }); box.name = to; s.containers[to] = box; box.name_ok = checkName(s.standard, to).ok; return box; }
      return upsertContainer(s, { name, title: opt(c.title, 200), task_team: c.task_team ? code(c.task_team, "task_team") : undefined, classification: opt(c.classification, 60), elements: c.elements ? list(c.elements, "elements") : undefined }); });
    return { containers: out.map((c) => ({ name: c.name, state: c.state, status: c.status, revision: c.revision, name_ok: c.name_ok })) };
  });

  bus.register("im_transition", (a) => {
    const s = S(); const names = a.names ? list(a.names, "names") : [txt(a.name, "name", 120)];
    const out = names.map((n) => { const box = transition(s, n, txt(a.to, "to", 20), { status: a.status ? code(a.status, "status") : undefined, by: opt(a.by, 80), approved_by: opt(a.approved_by, 80), checks: list(a.checks, "checks") }); return { name: box.name, state: box.state, status: box.status, revision: box.revision }; });
    return { moved: out.length, containers: out, clause: CLAUSES.review };
  });

  bus.register("im_loin", (a) => {
    const s = S(); const items = a.rows ? list(a.rows, "rows") : [a];
    const out = items.map((l, i) => { if (!l.object || typeof l.object !== "object") fail(`rows[${i}].object is required: {ifc_class?, classification?, name?}`);
      const props = list(l.properties, "properties").map((p, j) => ({ pset: txt(p.pset, `properties[${j}].pset`, 80), name: txt(p.name, `properties[${j}].name`, 80), datatype: opt(p.datatype, 30), value: p.value }));
      return addLoin(s, { id: l.id ? code(l.id, "id") : undefined, object: { ifc_class: opt(l.object.ifc_class, 60), classification: opt(l.object.classification, 60), name: opt(l.object.name, 80) }, purpose: opt(l.purpose, 200) || "", milestone: l.milestone ? code(l.milestone, "milestone") : null, actor: opt(l.actor, 80),
        geometry: l.geometry || null, properties: props, documentation: list(l.documentation, "documentation").map((d) => String(d).slice(0, 200)), classification_required: opt(l.classification_required, 60) }); });
    return { added: out.length, loin: out };
  });

  bus.register("im_ids", (a) => { const s = S(); if (!s.loin.length) fail("define the level of information need first (im_loin)", "no_loin"); const xml = idsXml(s, { title: opt(a.title, 200) || `${bus.model.data.name || "Project"} - level of information need`, author: opt(a.author, 120), date: date(a.date, "date") }); return { specifications: s.loin.length, filename: "LOIN.ids", text: xml }; }, { kind: "read" });
  bus.register("im_check", (a) => { const s = S(); if (!s.loin.length) fail("define the level of information need first (im_loin)", "no_loin"); return { ...checkLoin(s, records(), { limit: Math.min(2000, Number(a.limit) || 200) }), clause: CLAUSES.loin }; }, { kind: "read" });

  bus.register("im_props", (a) => {
    const s = S(); const ids = a.elements ? list(a.elements, "elements") : a.element ? [a.element] : fail("give element or elements");
    const known = new Set([...records().values()].flatMap((e) => [e.id, e.globalId])); for (const id of ids) if (!known.has(id)) fail(`no element ${id}`, "no_such_element");
    const p = a.properties || fail("properties: {Pset: {Name: value}} (e.g. {Classification: {Code: \"Ss_25_10_30\", System: \"Uniclass 2015\"}, BIMja_Provenance: {Source: \"...\", Confidence: \"V\"}})");
    if (typeof p !== "object") fail("properties must be an object");
    for (const id of ids) { const cur = (s.props[id] ||= {}); for (const [ps, vals] of Object.entries(p)) { if (typeof vals !== "object" || Array.isArray(vals)) fail(`${ps} must be {Name: value}`); cur[ps] = { ...(cur[ps] || {}), ...Object.fromEntries(Object.entries(vals).map(([k, v]) => [String(k).slice(0, 80), v == null ? v : typeof v === "object" ? fail(`${ps}.${k} must be a value`) : v])) }; } }
    return { updated: ids.length };
  });

  bus.register("im_security", (a) => { const s = S(); const answers = a.answers || {}; s.security = { ...securityTriage(answers), answers, by: opt(a.by, 80) || null }; return s.security; });
  bus.register("im_hs", (a) => addHsRisk(S(), { id: a.id ? code(a.id, "id") : undefined, hazard: txt(a.hazard, "hazard", 300), risk: opt(a.risk, 300), treatment: opt(a.treatment, 300), residual: opt(a.residual, 100), owner: opt(a.owner, 80), elements: list(a.elements, "elements"), stage: opt(a.stage, 40), status: a.status === "closed" ? "closed" : "open" }));
  bus.register("im_risk", (a) => { const s = S(); const r = { id: a.id ? code(a.id, "id") : `RISK-${String(s.risks.length + 1).padStart(3, "0")}`, text: txt(a.text, "text", 400), owner: opt(a.owner, 80), likelihood: opt(a.likelihood, 20), impact: opt(a.impact, 20), mitigation: opt(a.mitigation, 300) }; const i = s.risks.findIndex((x) => x.id === r.id); if (i >= 0) s.risks[i] = r; else s.risks.push(r); return { ...r, clause: CLAUSES.risk }; });

  bus.register("im_bep", (a) => { const s = S(); const stage = a.stage === "post" ? "post" : "pre"; s.bep = { stage, at: a.date ? date(a.date, "date") : null };
    const md = bepDocument(s, { brief: bus.extra.brief || {}, team: bus.extra.team, project: bus.model.data.name || "Project" }); s.bep.text = md; return { stage, filename: `BEP-${stage}.md`, text: md, clause: stage === "post" ? CLAUSES.bep : CLAUSES.bep_pre }; });

  bus.register("im_shared_parameters", () => ({ filename: "BIMja-SharedParameters.txt", text: sharedParameterFile(S()), note: "Load in Revit (Manage > Shared Parameters), or send revit_call {name: \"load_shared_parameters\"} through the bridge" }), { kind: "read" });

  bus.register("im_audit", () => ({ ...audit(S(), records(), { model: bus.model, brief: bus.extra.brief }), note: "Onboarding audit of the project's information management and model data; fix the high findings first, then set a baseline (im_baseline)" }), { kind: "read" });
  bus.register("im_baseline", (a) => baseline(S(), bus, opt(a.label, 120)));

  bus.register("im_status", () => { const s = S(); const m = buildMidp(s); return { standard: s.standard.name, requirements: Object.fromEntries(REQ_KINDS.map((k) => [k, s.requirements.filter((r) => r.kind === k).length])), milestones: s.milestones.length, teams: s.teams.length, matrix: s.matrix.length, tidp: s.tidp.length, midp_issues: m.issues.length, containers: Object.keys(s.containers).length, by_state: Object.values(s.containers).reduce((o, c) => (o[c.state] = (o[c.state] || 0) + 1, o), {}), loin: s.loin.length, security: s.security?.level || null, hs_open: s.hs.filter((h) => h.status === "open").length, bep: s.bep?.stage || null, baselines: s.baselines.length }; }, { kind: "read" });

  bus.register("im_export", () => {
    const s = S(); const m = buildMidp(s); const std = s.standard;
    const sheets = [
      { name: "Requirements", rows: [["Id", "Kind", "Requirement", "Purpose", "Owner", "Milestone", "LOIN", "Acceptance", "Clause"], ...s.requirements.map((r) => [r.id, r.kind, r.text, r.purpose, r.owner, r.milestone || "", r.loin || "", r.acceptance, r.clause])] },
      { name: "Milestones", rows: [["Id", "Date", "Description"], ...s.milestones.map((x) => [x.id, x.date || "", x.description])] },
      { name: "Task teams", rows: [["Id", "Name", "Discipline", "Lead", "Organisation"], ...s.teams.map((t) => [t.id, t.name, t.discipline, t.lead ? "yes" : "", t.organisation || ""])] },
      { name: "Responsibility matrix", rows: [["Deliverable", "Requirement", "Task team", "Discipline", "Milestone", "RACI"], ...s.matrix.map((r) => [r.deliverable, r.requirement, r.task_team, r.discipline, r.milestone || "", Object.entries(r.raci).map(([k, v]) => `${k}:${v}`).join(" ")])] },
      { name: "MIDP", rows: [["Id", "Task team", "Container", "Title", "Form", "Discipline", "Milestone", "Due", "LOIN", "Target status"], ...m.rows.map((r) => [r.id, r.task_team, r.name, r.title, r.form, r.discipline, r.milestone || "", r.due || "", r.loin || "", r.status_target])] },
      { name: "Containers", rows: [["Name", "Title", "State", "Status", "Revision", "Name OK"], ...Object.values(s.containers).map((c) => [c.name, c.title || "", c.state, c.status, c.revision, c.name_ok ? "yes" : "no"])] },
      { name: "LOIN", rows: [["Id", "IFC class", "Classification", "Purpose", "Milestone", "Properties", "Documentation"], ...s.loin.map((l) => [l.id, l.object?.ifc_class || "", l.object?.classification || "", l.purpose, l.milestone || "", (l.properties || []).map((p) => `${p.pset}.${p.name}`).join("; "), (l.documentation || []).join("; ")])] },
      { name: "H&S risks", rows: [["Id", "Hazard", "Risk", "Treatment", "Residual", "Owner", "Status"], ...s.hs.map((h) => [h.id, h.hazard, h.risk, h.treatment, h.residual, h.owner, h.status])] },
      { name: "Delivery risks", rows: [["Id", "Risk", "Owner", "Likelihood", "Impact", "Mitigation"], ...s.risks.map((r) => [r.id, r.text, r.owner || "", r.likelihood || "", r.impact || "", r.mitigation || ""])] },
      ...std.fields.filter((f) => f.codes).map((f) => ({ name: `Picklist ${f.key}`, rows: [["Code", "Description"], ...Object.entries(f.codes).map(([k, v]) => [k, v])] })),
      { name: "Status codes", rows: [["Code", "CDE state", "Description"], ...Object.entries(std.status).map(([k, v]) => [k, v.state, v.description])] },
    ];
    return { filename: `${(bus.model.data.name || "Project").replace(/[^\w.-]+/g, "_")}-ISO19650.xlsx`, sheets: sheets.map((x) => x.name), base64: toBase64(xlsx(sheets)) };
  }, { kind: "read" });

  bus.register("im_triage_questions", () => ({ questions: TRIAGE_QUESTIONS.map(([key, q]) => ({ key, question: q })) }), { kind: "read" });
  return bus;
}

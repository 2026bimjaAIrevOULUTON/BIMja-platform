// ISO 19650 information standard: container naming fields, picklists, status (suitability) and revision codes, CDE states.
// The defaults follow common UK National Annex practice (BS EN ISO 19650-2 NA). Every project can override them
// (im_standard): the National Annex itself expects project-specific codes, and real projects extend the lists.
// Codes marked `verify: true` come from common practice, not from the standard text: check them against the
// project's information standard before contractual use.

export const STATUS = {
  // code: [CDE state, description]
  S0: ["wip", "Initial status (work in progress)"],
  S1: ["shared", "Suitable for coordination"],
  S2: ["shared", "Suitable for information"],
  S3: ["shared", "Suitable for review and comment"],
  S4: ["shared", "Suitable for stage approval"],
  S6: ["shared", "Suitable for PIM authorisation"],
  S7: ["shared", "Suitable for AIM authorisation"],
  A1: ["published", "Authorised and accepted (stage 1)"], A2: ["published", "Authorised and accepted (stage 2)"], A3: ["published", "Authorised and accepted (stage 3)"],
  A4: ["published", "Authorised and accepted (stage 4)"], A5: ["published", "Authorised and accepted (stage 5)"], A6: ["published", "Authorised and accepted (stage 6)"], A7: ["published", "Authorised and accepted (stage 7)"],
  B1: ["published", "Partially signed-off, with comments (stage 1)"], B2: ["published", "Partially signed-off, with comments (stage 2)"], B3: ["published", "Partially signed-off, with comments (stage 3)"],
  B4: ["published", "Partially signed-off, with comments (stage 4)"], B5: ["published", "Partially signed-off, with comments (stage 5)"], B6: ["published", "Partially signed-off, with comments (stage 6)"], B7: ["published", "Partially signed-off, with comments (stage 7)"],
  CR: ["published", "As constructed record"],
};
export const STATES = ["wip", "shared", "published", "archived"];

// forms (document "type" field); common UK usage
export const FORMS = {
  AF: "Animation file", BQ: "Bill of quantities", CA: "Calculations", CM: "Combined model", CR: "Clash rendition", DB: "Database",
  DR: "Drawing", FN: "File note", HS: "Health and safety", IE: "Information exchange file", M2: "2D model", M3: "3D model",
  MI: "Minutes / action notes", MR: "Model rendition", MS: "Method statement", PP: "Presentation", PR: "Programme", RD: "Room data sheet",
  RI: "Request for information", RP: "Report", SA: "Schedule of accommodation", SH: "Schedule", SN: "Snagging list", SP: "Specification",
  SU: "Survey", VS: "Visualisation",
};
// disciplines ("role" field); common UK usage
export const DISCIPLINES = {
  A: "Architect", B: "Building surveyor", C: "Civil engineer", D: "Drainage, highways engineer", E: "Electrical engineer", F: "Facilities manager",
  G: "Geographical and land surveyor", H: "Heating and ventilation designer", I: "Interior designer", K: "Client", L: "Landscape architect",
  M: "Mechanical engineer", P: "Public health engineer", Q: "Quantity surveyor", S: "Structural engineer", T: "Town and country planner",
  W: "Contractor", X: "Subcontractor", Y: "Specialist designer", Z: "General (non-disciplinary)",
};

export function defaultStandard(project = "PRJ") {
  const code = String(project).toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6) || "PRJ";
  return {
    name: "ISO 19650-2 UK National Annex (defaults)",
    delimiter: "-",
    fields: [
      { key: "project", label: "Project", min: 2, max: 6, codes: { [code]: "This project" } },
      { key: "originator", label: "Originator", min: 3, max: 6, codes: { BJA: "BIMja" } },
      { key: "functional", label: "Functional breakdown (volume / system)", min: 1, max: 4, codes: { ZZ: "All volumes", XX: "No volume" } },
      { key: "spatial", label: "Spatial breakdown (level / location)", min: 1, max: 4, codes: { ZZ: "Multiple levels", XX: "No level", "00": "Ground", "01": "Level 1", "02": "Level 2", B1: "Basement 1", RF: "Roof" } },
      { key: "form", label: "Form (type)", min: 2, max: 2, codes: { ...FORMS } },
      { key: "discipline", label: "Discipline (role)", min: 1, max: 2, codes: { ...DISCIPLINES } },
      { key: "number", label: "Number", pattern: "^\\d{4,6}$" },
    ],
    status: Object.fromEntries(Object.entries(STATUS).map(([k, [state, d]]) => [k, { state, description: d }])),
    revision: { preliminary: "^P\\d{2}(\\.\\d{2})?$", contractual: "^C\\d{2}$" },
    verify: ["forms", "disciplines"],
    source: "Defaults after BS EN ISO 19650-2 National Annex practice; field names as renamed in the current Annex (functional/spatial breakdown, form, discipline). Codes in forms and disciplines are common practice: confirm them in the project information standard.",
  };
}

const esc = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Check a container name; returns {ok, fields, problems:[{field, value, message}]} */
export function checkName(std, name) {
  const parts = String(name ?? "").trim().split(std.delimiter); const problems = []; const fields = {};
  if (parts.length !== std.fields.length) return { ok: false, fields, problems: [{ field: "*", value: name, message: `expected ${std.fields.length} fields separated by "${std.delimiter}", found ${parts.length}` }] };
  std.fields.forEach((f, i) => { const v = parts[i]; fields[f.key] = v;
    if (f.pattern && !new RegExp(f.pattern).test(v)) problems.push({ field: f.key, value: v, message: `${f.label}: "${v}" does not match ${f.pattern}` });
    if (f.min && v.length < f.min) problems.push({ field: f.key, value: v, message: `${f.label}: "${v}" is shorter than ${f.min}` });
    if (f.max && v.length > f.max) problems.push({ field: f.key, value: v, message: `${f.label}: "${v}" is longer than ${f.max}` });
    if (f.codes && Object.keys(f.codes).length && !(v in f.codes)) problems.push({ field: f.key, value: v, message: `${f.label}: "${v}" is not in the picklist (${Object.keys(f.codes).slice(0, 12).join(", ")}${Object.keys(f.codes).length > 12 ? ", …" : ""})` });
  });
  return { ok: !problems.length, fields, problems };
}

const lev = (a, b) => { const m = Array.from({ length: a.length + 1 }, (_, i) => [i]); for (let j = 1; j <= b.length; j++) m[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) m[i][j] = Math.min(m[i - 1][j] + 1, m[i][j - 1] + 1, m[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); return m[a.length][b.length]; };

/** Suggest a compliant name: normalise case and delimiters, map each field to the nearest picklist code, pad numbers. */
export function fixName(std, name, hints = {}) {
  let raw = String(name ?? "").trim().replace(/\.[A-Za-z0-9]{2,5}$/, "").toUpperCase().replace(/[\s_.]+/g, std.delimiter).replace(new RegExp(`${esc(std.delimiter)}+`, "g"), std.delimiter);
  let parts = raw.split(std.delimiter).filter(Boolean); const out = []; const changes = [];
  std.fields.forEach((f, i) => {
    let v = hints[f.key] != null ? String(hints[f.key]).toUpperCase() : parts[i];
    if (v == null || v === "") { const def = f.codes ? (("ZZ" in f.codes) ? "ZZ" : Object.keys(f.codes)[0]) : f.key === "number" ? "0001" : "XX"; changes.push({ field: f.key, from: null, to: def, why: "missing; filled with a default to confirm" }); v = def; }
    else if (f.key === "number") { const d = v.replace(/\D/g, ""); const nv = (d || "1").padStart(4, "0").slice(-6); if (nv !== v) changes.push({ field: f.key, from: v, to: nv, why: "numbers are 4-6 digits" }); v = nv; }
    else if (f.codes && Object.keys(f.codes).length && !(v in f.codes)) {
      const cands = Object.keys(f.codes).map((c) => [c, lev(c, v)]).sort((a, b) => a[1] - b[1]);
      if (cands[0][1] <= Math.max(1, Math.floor(v.length / 2))) { changes.push({ field: f.key, from: v, to: cands[0][0], why: `nearest picklist code` }); v = cands[0][0]; }
      else changes.push({ field: f.key, from: v, to: v, why: "no close picklist code: add it to the information standard or correct it by hand" });
    }
    out.push(v);
  });
  const fixed = out.join(std.delimiter); return { from: name, to: fixed, ok: checkName(std, fixed).ok, changes };
}

/** Next revision: P01 -> P02; P01.01 -> P01.02 (minor); publish -> C01 / C02 */
export function nextRevision(rev, { contractual = false, minor = false } = {}) {
  if (contractual) { const m = /^C(\d{2})$/.exec(rev || ""); return `C${String(m ? +m[1] + 1 : 1).padStart(2, "0")}`; }
  const m = /^P(\d{2})(?:\.(\d{2}))?$/.exec(rev || "");
  if (!m) return minor ? "P01.01" : "P01";
  if (minor) return `P${m[1]}.${String((+m[2] || 0) + 1).padStart(2, "0")}`;
  return `P${String(+m[1] + 1).padStart(2, "0")}`;
}

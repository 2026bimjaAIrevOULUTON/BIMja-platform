// Code checking commands (Dubai Building Code 2021 to start).
import { checkDbc, RULES, EDITION } from "./dbc.js";
import { xlsx, toBase64 } from "../cost/xlsx.js";

const fail = (m, code = "bad_arg") => { throw Object.assign(new Error(m), { code }); };
const CODES = { "dbc-2021": { name: EDITION, check: checkDbc, rules: RULES } };

export function installCode(bus) {
  const pick = (a) => CODES[a.code || "dbc-2021"] || fail(`code must be one of ${Object.keys(CODES).join(", ")}`);
  const opts = (a) => ({ corridor_width_m: a.corridor_width_m ?? 1.5, slab_mm: a.slab_mm ?? 200, uses: a.uses || {} });
  bus.register("code_check", (a) => {
    const C = pick(a); const r = C.check(bus.model, opts(a));
    if ((a.format || "json") === "json") return { code: a.code || "dbc-2021", ...r };
    if (a.format !== "xlsx") fail("format must be json or xlsx");
    const rows = [["Rule", "Clause", "Check", "Element", "Name", "Status", "Required", "Found", "Note"], ...r.results.map((x) => [x.rule, x.clause, x.title, x.element || "", x.name, x.status, x.required, x.found, x.note])];
    return { format: "xlsx", file: "code-check-dbc-2021.xlsx", base64: toBase64(xlsx([{ name: "Results", rows }, { name: "Rules", rows: [["Rule", "Clause", "Check", "Applies to"], ...C.rules.map((x) => [x.id, x.clause, x.title, x.applies])] }, { name: "Notes", rows: [[r.note], [`Edition: ${r.edition}`]] }])) };
  }, { kind: "read" });
  // failures become draft RFIs to the design team, one per element and rule, linked to the element
  bus.register("code_raise", (a, cmd) => {
    const C = pick(a); const r = C.check(bus.model, opts(a)); const fails = r.results.filter((x) => x.status === "fail"); const made = [];
    const have = new Set(Object.values(bus.extra.field?.records || {}).filter((x) => x.source?.kind === "code_check").map((x) => `${x.source.rule}|${x.source.element}`));
    for (const f of fails) { const key = `${f.rule}|${f.element}`; if (have.has(key)) continue;
      const h = bus.handlers.get("field_record"); const args = { type: "rfi", title: `${f.title}: ${f.name || f.element}`.slice(0, 200), description: `${f.clause} (${r.edition}) requires ${f.required}; the model has ${f.found}.${f.note ? ` ${f.note}.` : ""} Please confirm a design change or the basis for compliance.`, ...(f.element ? { elements: [f.element] } : {}), discipline: "A", priority: "high", by: a.by || "Code check", source: { kind: "code_check", rule: f.rule, element: f.element, clause: f.clause }, at: a.at || (a.at = new Date().toISOString()) };
      made.push(h.run(args, { name: "field_record", args, actor: cmd?.actor || "human" }, bus).id); }
    return { failed: fails.length, raised: made.length, records: made, note: made.length < fails.length ? "failures already raised as RFIs were skipped" : undefined };
  });
  return bus;
}

// QS commands: NRM2 bill of quantities from the model, interim valuations from schedule progress.
import { buildBoq, elementProgress, valuate, NRM2 } from "./boq.js";
import { xlsx, toBase64 } from "../cost/xlsx.js";

const fail = (m, code = "bad_arg") => { throw Object.assign(new Error(m), { code }); };
const PAY_REFS = { fidic2017: [["14.3", "Application for Interim Payment"], ["14.6", "Issue of IPC"], ["14.9", "Release of Retention Money"]], nec4: [["50", "Assessing the amount due"], ["51", "Payment"]] };

export function installQS(bus) {
  const Q = () => (bus.extra.qs ||= { valuations: [] });
  const boq = () => buildBoq(bus.cost.elements(), bus.extra.cost);
  const strip = (b) => ({ ...b, bills: b.bills.map((B) => ({ ...B, items: B.items.map(({ _el, _q, ...i }) => i) })) });
  // agreed variations: answered/closed RFIs flagged as a change to the Scope with a cost impact
  const variations = () => Object.values(bus.extra.field?.records || {}).filter((r) => r.type === "rfi" && r.change && ["answered", "closed"].includes(r.status) && +r.cost_impact).map((r) => ({ ref: r.id, description: r.title, amount: +r.cost_impact }));
  const refs = () => { const f = bus.extra.field?.contract; return f ? PAY_REFS[f].map(([clause, title]) => ({ clause, title })) : []; };

  bus.register("boq", (a) => {
    const b = boq(); if (!b.items) fail("nothing measurable in the model yet", "no_such_element");
    if ((a.format || "json") === "json") return strip(b);
    if (a.format !== "xlsx") fail("format must be json or xlsx");
    const sum = [["Work section", "Title", `Total${b.currency ? ` (${b.currency})` : ""}`], ...b.bills.map((B) => [B.section, B.title, B.total]), ["", "Total carried to the form of tender", b.total]];
    const sheets = [{ name: "Summary", rows: sum }, ...b.bills.map((B) => ({ name: `WS${B.section}`, rows: [[`Work section ${B.section}: ${B.title}`], ["Item", "Description", "Qty", "Unit", "Rate", "Amount"], ...B.items.map((i) => [i.ref, i.description, i.qty, i.unit, i.rate ?? "", i.amount ?? ""]), ["", "Carried to summary", "", "", "", B.total]] })),
      { name: "Notes", rows: b.notes.map((n) => [n]).concat(b.unclassified.map((u) => [`Not classified: ${u.id} ${u.ifc_class} ${u.name}`]), b.unmeasured.map((u) => [`Not measured (needs ${u.needs}): ${u.id} ${u.ifc_class} ${u.name}`])) }];
    return { format: "xlsx", file: "bill-of-quantities-nrm2.xlsx", base64: toBase64(xlsx(sheets)) };
  }, { kind: "read" });

  bus.register("valuation", (a) => {
    const s = Q(); const b = boq(); if (!b.total) fail("the bill is unpriced: set rates with cost {rates|sample} so the valuation has values", "no_such_element");
    const raw = a.date || bus.extra.controls?.data_date || fail("give the valuation date (or set a data date with progress)");
    const t = Date.parse(String(raw).length === 10 ? `${raw}T00:00:00Z` : raw); if (!Number.isFinite(t)) fail(`date must be YYYY-MM-DD (got ${raw})`);
    const date = new Date(t).toISOString().slice(0, 10); // normalised, so certificates order correctly
    if (s.valuations.length && date <= s.valuations.at(-1).date) fail(`valuation date must be after the last one (${s.valuations.at(-1).date})`);
    const v = valuate(b, elementProgress(bus.extra.time, bus.cost.elements()), { number: s.valuations.length + 1, date, retention_percent: a.retention_percent ?? 5, retention_limit_percent: a.retention_limit_percent ?? null,
      materials_on_site: a.materials_on_site || 0, overrides: a.overrides || {}, variations: a.include_variations === false ? [] : variations(), previous: s.valuations });
    s.valuations.push({ number: v.number, date: v.date, gross: v.gross, retention: v.retention, due: v.amount_due, work_done: v.work_done, variations_total: v.variations_total, materials_on_site: v.materials_on_site, lines: v.lines, variations: v.variations, currency: v.currency });
    return { ...v, contract_refs: refs() };
  });

  bus.register("valuations", (a) => {
    const s = Q(); if (a.number == null) return { valuations: s.valuations.map(({ lines, variations, ...v }) => v), certified_total: Math.round(s.valuations.reduce((x, v) => x + v.due, 0) * 100) / 100 };
    const v = s.valuations.find((x) => x.number === +a.number) || fail(`no valuation ${a.number}`, "no_such_element");
    if ((a.format || "json") === "json") return v;
    const prev = s.valuations.filter((x) => x.number < v.number).reduce((t, x) => t + x.due, 0);
    const rows = [["Interim valuation", v.number], ["Date", v.date], ["Currency", v.currency || ""], ["Work done", v.work_done], ["Agreed variations", v.variations_total], ["Materials on site", v.materials_on_site], ["Gross valuation", v.gross], ["Less retention", v.retention], ["Less previously certified", Math.round(prev * 100) / 100], ["Amount due", v.due]];
    const lines = [["Item", "Description", "Unit", "Contract qty", "Qty done", "% done", "Rate", "Value"], ...v.lines.map((l) => [l.ref, l.description, l.unit, l.contract_qty, l.qty_done, l.percent, l.rate ?? "", l.value]), ...v.variations.map((x) => [x.ref, `Variation: ${x.description}`, "item", "", "", "", "", x.amount])];
    return { format: "xlsx", file: `interim-valuation-${v.number}.xlsx`, base64: toBase64(xlsx([{ name: `IV${v.number}`, rows }, { name: "Measured work", rows: lines }])) };
  }, { kind: "read" });
  return { NRM2 };
}

// Bill of quantities in the NRM2 work-section breakdown, measured from the model, priced from the 5D rates, and interim
// valuations measured from schedule progress. Quantities follow the units NRM2 uses for each section (m³ for in-situ
// concrete, m² for masonry and finishes, nr for doors and windows, m for pipes, t for steel); the item descriptions are
// generated from the model and are a measured draft for a quantity surveyor to check, not a final bill.
import { qOf, elementCosts } from "../cost/cost.js";

const fail = (m, code = "bad_arg") => { throw Object.assign(new Error(m), { code }); };
const r2 = (n) => Math.round(n * 100) / 100, r3 = (n) => Math.round(n * 1000) / 1000;

// NRM2 (RICS, 1st ed., effective 1 January 2013) tabulated work sections
export const NRM2 = { 1: "Preliminaries", 2: "Off-site manufactured materials, components and buildings", 3: "Demolitions", 4: "Alterations, repairs and conservation", 5: "Excavating and filling", 6: "Ground remediation and soil stabilisation", 7: "Piling", 8: "Underpinning", 9: "Diaphragm walls and embedded retaining walls", 10: "Crib walls, gabions and reinforced earth", 11: "In-situ concrete works", 12: "Precast/composite concrete", 13: "Precast concrete", 14: "Masonry", 15: "Structural metalwork", 16: "Carpentry", 17: "Sheet roof coverings", 18: "Tile and slate roof and wall coverings", 19: "Waterproofing", 20: "Proprietary linings and partitions", 21: "Cladding and covering", 22: "General joinery", 23: "Windows, screens and lights", 24: "Doors, shutters and hatches", 25: "Stairs, walkways and balustrades", 26: "Metalwork", 27: "Glazing", 28: "Floor, wall, ceiling and roof finishings", 29: "Decoration", 30: "Suspended ceilings", 31: "Insulation, fire stopping and fire protection", 32: "Furniture, fittings and equipment", 33: "Drainage above ground", 34: "Drainage below ground", 35: "Site works", 36: "Fencing", 37: "Soft landscaping", 38: "Mechanical services", 39: "Electrical services", 40: "Transportation", 41: "Builder's work in connection with mechanical, electrical and transportation installations" };

const base = (c) => String(c || "").replace(/StandardCase$|ElementedCase$/, "");
const matText = (e) => `${(e.materials || []).join(" ")} ${e.type || ""} ${e.name || ""}`.toLowerCase();
const isConc = (e) => /concrete|rcc|\bc\d{2}\b|\bm\d{2}\b/.test(matText(e)), isMas = (e) => /brick|block|masonry|stone/.test(matText(e)), isSteel = (e) => /steel/.test(matText(e)), isTimber = (e) => /timber|wood/.test(matText(e));
const q = (e, ...k) => { for (const b of k) { const v = qOf(e, b); if (v != null) return v; } return null; };
const mm = (m) => Math.round(m * 1000);
const band = (t) => (t == null ? "" : t <= 0.15 ? "thickness ≤ 150 mm" : t <= 0.45 ? "thickness 150–450 mm" : "thickness > 450 mm");
const thick = (e) => { const w = q(e, "Width", "Depth", "Thickness"); if (w != null) return w; const v = q(e, "NetVolume"), a = q(e, "NetArea", "NetSideArea"); return v && a ? v / a : null; };
const miss = (section, need) => ({ section, unmeasured: need }); // recognised, but the model lacks the quantity this section is measured in
const disc = (e) => String(e.discipline || e.psets?.BIMja?.Discipline || "").toUpperCase();

/** NRM2 work section, unit, quantity and item description for one element; null when not measured. */
export function measure(e) {
  const c = base(e.ifcClass); const t = thick(e);
  if (/Opening|Annotation|Grid|VirtualElement|Space$/.test(c) && c !== "IfcSpace") return null;
  if (c === "IfcGeographicElement" || /\(context/i.test(e.name || "")) return null; // site context is not measured
  // earthworks and ground stabilisation, recognised by name or material (the model carries them as proxies or members)
  const txt = matText(e);
  if (/excavat|earthwork|\bcut\b|rock removal|bulk dig/.test(txt) && /IfcBuildingElementProxy|IfcGeographicElement/.test(c)) { const v = q(e, "NetVolume"); return v == null ? miss(5, "NetVolume (m³)") : { section: 5, unit: "m³", qty: v, desc: `Excavation; ${/rock/.test(txt) ? "rock" : "material"} to reduced levels; ${e.name || ""}`.replace(/; $/, "") }; }
  if (/soil nail|rock anchor|rock bolt|ground anchor/.test(txt)) { const l = q(e, "Length"); return { section: 6, unit: l != null ? "m" : "nr", qty: l ?? 1, desc: `Ground stabilisation; ${/anchor|bolt/.test(txt) ? "rock anchors" : "soil nails"}` }; }
  if (/shotcrete|sprayed concrete|gunite/.test(txt)) { const a = q(e, "NetArea", "GrossArea", "Area"); const v = q(e, "NetVolume"); if (a == null && v == null) return miss(6, "NetVolume or area");
    return a != null ? { section: 6, unit: "m²", qty: a, desc: "Ground stabilisation; sprayed concrete to faces" } : { section: 6, unit: "m³", qty: v, desc: "Ground stabilisation; sprayed concrete to faces" }; }
  switch (c) {
    case "IfcSlab": case "IfcFooting": case "IfcColumn": case "IfcBeam": case "IfcWall": case "IfcStair": {
      if (c === "IfcWall" && !isConc(e)) {
        if (isMas(e) || !isSteel(e)) { const a = q(e, "NetSideArea", "GrossSideArea"); return a == null ? miss(14, "NetSideArea or GrossSideArea (m²)") : { section: 14, unit: "m²", qty: a, desc: `Walls; ${t ? `${mm(t)} mm thick; ` : ""}${(e.materials || []).filter((m) => !/plaster/i.test(m)).join(", ") || "masonry"}${(e.materials || []).some((m) => /plaster/i.test(m)) ? "; including plaster finish (see notes)" : ""}` }; }
      }
      if ((c === "IfcColumn" || c === "IfcBeam") && isSteel(e)) { const v = q(e, "NetVolume"); return v == null ? miss(15, "NetVolume (for weight)") : { section: 15, unit: "t", qty: v * 7.85, desc: `${c === "IfcColumn" ? "Columns" : "Beams"}; structural steel; weight from model volume at 7.85 t/m³` }; }
      if ((c === "IfcColumn" || c === "IfcBeam") && isTimber(e)) { const l = q(e, "Length", "Height"); return l == null ? miss(16, "Length") : { section: 16, unit: "m", qty: l, desc: `${c === "IfcColumn" ? "Posts" : "Beams"}; timber` }; }
      if (c === "IfcStair") return { section: 25, unit: "nr", qty: 1, desc: `Stairs; ${e.type || e.name || "as drawn"}` };
      const v = q(e, "NetVolume"); if (v == null) return miss(11, "NetVolume (m³)");
      const what = { IfcSlab: "Slabs", IfcFooting: "Foundations", IfcColumn: "Columns", IfcBeam: "Beams", IfcWall: "Walls" }[c];
      return { section: 11, unit: "m³", qty: v, desc: `${what}; ${(e.materials || []).find((m) => /concrete|rcc/i.test(m)) || "concrete"}${c === "IfcSlab" || c === "IfcWall" ? `; ${band(t)}` : ""}` };
    }
    case "IfcWindow": { const w = q(e, "Width"), h = q(e, "Height"); return { section: 23, unit: "nr", qty: 1, desc: `Windows; ${w && h ? `${mm(w)} × ${mm(h)} mm; ` : ""}${(e.materials || []).join(", ") || e.type || ""}`.replace(/; $/, "") }; }
    case "IfcDoor": { const w = q(e, "Width"), h = q(e, "Height"); return { section: 24, unit: "nr", qty: 1, desc: `Doors; ${w && h ? `${mm(w)} × ${mm(h)} mm; ` : ""}${(e.materials || []).join(", ") || e.type || ""}`.replace(/; $/, "") }; }
    case "IfcRailing": { const l = q(e, "Length"); return { section: 25, unit: l != null ? "m" : "nr", qty: l ?? 1, desc: "Balustrades and handrails" }; }
    case "IfcRoof": case "IfcCovering": {
      const a = q(e, "NetArea", "GrossArea", "Area"); if (a == null) return miss(c === "IfcRoof" ? 17 : 28, "NetArea or GrossArea (m²)"); const kind = String(e.psets?.Pset_CoveringCommon?.PredefinedType || e.predefinedType || "").toUpperCase();
      if (c === "IfcRoof" || kind === "ROOFING") return { section: /tile|slate/.test(matText(e)) ? 18 : 17, unit: "m²", qty: a, desc: `Roof coverings; ${(e.materials || []).join(", ") || "as specified"}` };
      if (kind === "CEILING") return { section: 30, unit: "m²", qty: a, desc: "Suspended ceilings" };
      return { section: 28, unit: "m²", qty: a, desc: `Finishings; ${(e.materials || []).join(", ") || kind.toLowerCase() || "as specified"}` };
    }
    case "IfcSpace": { const a = q(e, "NetFloorArea"); return a == null ? miss(28, "NetFloorArea (m²)") : { section: 28, unit: "m²", qty: a, desc: "Floor finishings to rooms (from room areas)" }; }
    case "IfcCurtainWall": case "IfcPlate": { const a = q(e, "NetArea", "GrossArea", "Area"); return a == null ? miss(21, "NetArea or GrossArea (m²)") : { section: c === "IfcPlate" && /glass|glaz/.test(matText(e)) ? 27 : 21, unit: "m²", qty: a, desc: c === "IfcCurtainWall" ? "Curtain walling" : "Cladding panels" }; }
    case "IfcMember": { const l = q(e, "Length"); return l == null ? miss(26, "Length") : { section: isTimber(e) ? 16 : isSteel(e) ? 15 : 26, unit: isSteel(e) ? "t" : "m", qty: isSteel(e) ? (q(e, "NetVolume") || 0) * 7.85 : l, desc: `Members; ${(e.materials || []).join(", ") || "as specified"}` }; }
    case "IfcPile": { return { section: 7, unit: "nr", qty: 1, desc: `Piles; ${e.type || "as designed"}` }; }
    case "IfcFurnishingElement": case "IfcFurniture": return { section: 32, unit: "nr", qty: 1, desc: `Furniture and fittings; ${e.type || e.name || ""}` };
    case "IfcTransportElement": return { section: 40, unit: "nr", qty: 1, desc: `Lifts and conveyors; ${e.type || e.name || ""}` };
    case "IfcPipeSegment": { const l = q(e, "Length"); const d = disc(e); const drain = /drain|soil|waste|sewer|storm/.test(matText(e)) || d === "D";
      return { section: drain ? 33 : 38, unit: l != null ? "m" : "nr", qty: l ?? 1, desc: `Pipework${drain ? " (drainage)" : ""}; ${e.type || e.name || ""}`.replace(/; $/, "") }; }
    case "IfcDuctSegment": { const l = q(e, "Length"); return { section: 38, unit: l != null ? "m" : "nr", qty: l ?? 1, desc: "Ductwork" }; }
    case "IfcCableCarrierSegment": case "IfcCableSegment": { const l = q(e, "Length"); return { section: 39, unit: l != null ? "m" : "nr", qty: l ?? 1, desc: c === "IfcCableSegment" ? "Cables" : "Cable containment" }; }
    default:
      if (/Ifc(Flow|Energy|Unitary|Chiller|Boiler|Pump|Fan|Coil|AirTerminal|Tank|Valve|Sanitary)/.test(c)) return { section: /Sanitary/.test(c) ? 33 : 38, unit: "nr", qty: 1, desc: `Equipment; ${e.type || e.name || c}` };
      if (/Ifc(Light|Electric|Switching|Outlet|Protective|Transformer|Generator)/.test(c)) return { section: 39, unit: "nr", qty: 1, desc: `Electrical equipment; ${e.type || e.name || c}` };
      return { section: null, unit: "nr", qty: 1, desc: `${c.replace(/^Ifc/, "")}; ${e.name || e.id}` };
  }
}

/** Measure the model into NRM2 work-section bills; price items at the blended 5D rate of their elements. */
export function buildBoq(records, cost, { currency = null } = {}) {
  const costs = cost?.rates?.length ? elementCosts(records, cost) : new Map();
  const items = new Map(); const unclassified = []; const unmeasured = [];
  for (const e of records.values()) {
    if (e.isPart) continue; const m = measure(e); if (!m) continue;
    if (m.unmeasured) { unmeasured.push({ id: e.id, ifc_class: e.ifcClass, name: e.name || "", section: m.section, needs: m.unmeasured, priced_in_estimate: costs.get(e.id) ?? null }); continue; }
    if (m.section == null) { unclassified.push({ id: e.id, ifc_class: e.ifcClass, name: e.name || "" }); continue; }
    const key = `${m.section}|${m.desc}|${m.unit}`; const it = items.get(key) || { section: m.section, description: m.desc, unit: m.unit, qty: 0, elements: [], amount: 0, priced: 0 };
    it.qty += m.qty; it.elements.push({ id: e.id, qty: m.qty }); const c = costs.get(e.id); if (c != null) { it.amount += c; it.priced++; } items.set(key, it);
  }
  const bills = {}; let n = 0;
  for (const it of [...items.values()].sort((a, b) => a.section - b.section || (a.description < b.description ? -1 : 1))) {
    const B = (bills[it.section] ||= { section: it.section, title: NRM2[it.section], items: [], total: 0 }); const ref = `${it.section}.${String.fromCharCode(65 + (B.items.length % 26))}${B.items.length >= 26 ? Math.floor(B.items.length / 26) : ""}`;
    const qty = it.unit === "nr" ? Math.round(it.qty) : r2(it.qty); const priced = it.priced === it.elements.length && qty > 0;
    const rate = priced ? r2(it.amount / qty) : null; const amount = priced ? r2(it.amount) : null;
    B.items.push({ ref, description: it.description, unit: it.unit, qty, rate, amount, elements: it.elements.map((x) => x.id), _el: it.elements, _q: it.qty }); if (amount) B.total = r2(B.total + amount); n++;
  }
  const list = Object.values(bills); const total = r2(list.reduce((s, b) => s + b.total, 0));
  const unpriced = list.flatMap((b) => b.items.filter((i) => i.rate == null).map((i) => i.ref));
  return { standard: "RICS NRM2, work-section breakdown", currency: currency || cost?.currency || null, items: n, bills: list, total, unpriced, unclassified, unmeasured,
    notes: ["Measured from the model: descriptions and quantities are a draft for a quantity surveyor to check against NRM2 rules and the drawings.", "Prices are the 5D rates of the elements (blended per item); unpriced items are left blank for tendering.", ...(unclassified.length ? [`${unclassified.length} elements could not be placed in a work section: review them.`] : []),
    ...(unmeasured.length ? [`${unmeasured.length} elements lack the quantity their work section is measured in and are not in the bill${unmeasured.some((u) => u.priced_in_estimate) ? ` (${r2(unmeasured.reduce((t, u) => t + (u.priced_in_estimate || 0), 0))} of the estimate)` : ""}: see unmeasured.`] : []),
    ...([...items.values()].some((i) => /including plaster/.test(i.description)) ? ["Some wall types include plaster in their build-up and rate. NRM2 measures plaster separately in work section 28: split it out when the bill is finalised."] : [])] };
}

/** % complete of each element from the schedule (mean of the activities that contain it). */
export function elementProgress(schedule, records) {
  const out = new Map(); if (!schedule) return out; const gid = new Map([...records.values()].filter((e) => e.globalId).map((e) => [e.globalId, e.id]));
  const acc = new Map();
  for (const a of Object.values(schedule.activities || {})) { const p = a.actual_finish ? 1 : a.percent == null ? 0 : +a.percent > 1 ? +a.percent / 100 : +a.percent;
    for (const x of a.elements || []) { const id = records.has(x) ? x : gid.get(x); if (!id) continue; const v = acc.get(id) || []; v.push(p); acc.set(id, v); } }
  for (const [id, v] of acc) out.set(id, v.reduce((s, x) => s + x, 0) / v.length);
  return out;
}

/**
 * Interim valuation: work done per BOQ item at its rate (element progress from the schedule, or an item override),
 * plus agreed variations and materials on site, less retention (with an optional limit) and previous certificates.
 */
export function valuate(boq, prog, { number, date, retention_percent = 5, retention_limit_percent = null, materials_on_site = 0, overrides = {}, variations = [], previous = [] }) {
  const lines = []; let work = 0;
  for (const B of boq.bills) for (const it of B.items) {
    const ov = overrides[it.ref];
    // fraction of the item done, so a finished item is valued at exactly its bill amount
    if (ov != null && !(+ov >= 0 && +ov <= 100)) throw Object.assign(new Error(`override ${it.ref}: give a percentage 0-100`), { code: "bad_arg" });
    const f = ov != null ? +ov / 100 /* always a percentage 0-100 */ : it._q ? it._el.reduce((s, x) => s + x.qty * (prog.get(x.id) || 0), 0) / it._q : 0;
    const done = it.qty * f; const value = it.amount != null ? r2(it.amount * f) : 0; work += value;
    if (done > 0) lines.push({ ref: it.ref, description: it.description, unit: it.unit, contract_qty: it.qty, qty_done: r3(done), percent: r3(f), rate: it.rate, value });
  }
  const varTotal = r2(variations.reduce((s, v) => s + (+v.amount || 0), 0));
  const gross = r2(work + varTotal + (+materials_on_site || 0));
  let retention = r2((gross * retention_percent) / 100);
  if (retention_limit_percent != null && boq.total) retention = Math.min(retention, r2((boq.total * retention_limit_percent) / 100));
  const prevNet = r2(previous.reduce((s, p) => s + p.due, 0));
  const cumulativeNet = r2(gross - retention); const due = r2(cumulativeNet - prevNet);
  return { number, date, currency: boq.currency, contract_sum: boq.total, work_done: r2(work), variations: variations.map((v) => ({ ref: v.ref, description: v.description, amount: r2(+v.amount) })), variations_total: varTotal,
    materials_on_site: r2(+materials_on_site || 0), gross, retention_percent, retention, cumulative_net: cumulativeNet, previously_certified: prevNet, amount_due: due,
    percent_complete: boq.total ? r3(work / boq.total) : null, lines,
    notes: [due < 0 ? "Negative amount due: the cumulative valuation is below what was previously certified; check progress and overrides." : null, "Valuation measured from model progress: the quantity surveyor checks it on site before certification."].filter(Boolean) };
}

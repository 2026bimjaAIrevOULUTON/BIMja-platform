// General sheets that open every construction set: the cover sheet and the general notes sheet (notes, IS 962
// abbreviations, symbol legend, line types, material hatching, and the standards the set is drawn to).
import { LW, TH, COL, pen, table, levelMark, refBubble, sectionMark, gridBubble, northArrow, breakLine, cloud, hatch, MATERIAL_LEGEND, iec, pid, weld, tw, rowsFit } from "./kit.js";
import { REFERENCES, UP2026 } from "./standards.js";
import { levelsSorted, bboxSolid } from "./plan.js";
import { polygonArea } from "../../author/geom.js";

export const ABBREVIATIONS = [
  ["AFL", "Above finished level"], ["BOQ", "Bill of quantities"], ["BBS", "Bar bending schedule"], ["CL", "Centre line"], ["CLR", "Clear"], ["CO", "Cleaning eye / clean-out"], ["DIA, Ø", "Diameter"], ["DN", "Nominal diameter"], ["DPC", "Damp-proof course"],
  ["EL", "Elevation (level)"], ["EXP JT", "Expansion joint"], ["FFL", "Finished floor level"], ["FGL", "Finished ground level"], ["FW", "Field weld"], ["GL", "Ground level"], ["HT", "Height"], ["ID", "Inside diameter"], ["IL", "Invert level"],
  ["LVL", "Level"], ["MS", "Mild steel"], ["NGL", "Natural ground level"], ["NTS", "Not to scale"], ["OD", "Outside diameter"], ["PCC", "Plain cement concrete"], ["RCC", "Reinforced cement concrete"], ["RL", "Reduced level"],
  ["RWP", "Rainwater pipe"], ["SFL", "Structural floor level"], ["SSL", "Structural slab level"], ["SVP", "Soil and vent pipe"], ["SW", "Shop weld"], ["THK", "Thick"], ["TOB", "Top of beam"], ["TOC", "Top of concrete"], ["TOS", "Top of steel / slab"],
  ["TYP", "Typical"], ["UNO", "Unless noted otherwise"], ["W/", "With"], ["WC", "Water closet"], ["WP", "Waterproofing"],
];

export function standardNotes(docs, model) {
  const lv = levelsSorted(model)[0];
  return [
    "All dimensions are in millimetres and all levels in metres unless noted otherwise. Do not scale from the drawings; written dimensions govern.",
    `Levels refer to the project datum${docs.datum ? ` (${docs.datum})` : ""}; ${lv ? `${lv.name} = ${(lv.elevation / 1000).toFixed(3)}` : "confirm FFL against the surveyed benchmark"} before setting out.`,
    "Read with all architectural, structural and services drawings, schedules and specifications; report discrepancies before work proceeds.",
    "Set out from the structural grid. Grid and datum must be established by survey and tied to the site benchmark.",
    "Structural sizes and reinforcement shown are indicative until designed, checked and signed by the licensed structural engineer.",
    "Services routes are coordinated in the federated model; confirm sizes and inverts from the approved services drawings before fixing.",
    `Drawing status and revision are shown in the title block (ISO 19650 suitability). Only sheets issued with an authorised status (A1–A5) are for construction.`,
  ];
}

/** Cover sheet: project identity, key data, drawing index summary, status. */
export function drawCover(model, sh, area, docs) {
  const items = []; const P = pen(items, "G-ANNO-TEXT"); const W = area.x1 - area.x0, H = area.y1 - area.y0; const x = area.x0 + 10;
  let y = area.y1 - 30;
  P.text([x, y], (docs.project_name || model.data.name || "Project").toUpperCase(), Math.min(14, (W * 0.6) / Math.max(10, (docs.project_name || model.data.name || "").length) * 1.6), { bold: true }); y -= 14;
  if (docs.address) { P.text([x, y], docs.address, TH.title); y -= 9; }
  P.text([x, y], `Client: ${docs.client || "—"}`, TH.sub); y -= 6.5; P.text([x, y], `Project code: ${docs.project_code}  ·  Originator: ${docs.originator}${docs.author ? ` (${docs.author})` : ""}`, TH.sub); y -= 6.5;
  P.text([x, y], `Purpose of issue: ${docs.purpose || "Work in progress"}`, TH.sub, { bold: true }); y -= 6.5;
  P.line([x, y], [area.x1 - 10, y], LW.outline); y -= 14;
  // key data
  const ls = levelsSorted(model); const gfa = model.elements.filter((e) => e.kind === "floor").reduce((s, f) => s + Math.abs(polygonArea(f.boundary)) / 1e6, 0);
  const rows = ls.map((l) => [l.name, (l.elevation / 1000).toFixed(3), model.elements.filter((e) => e.kind === "floor" && e.level === l.id).reduce((s, f) => s + Math.abs(polygonArea(f.boundary)) / 1e6, 0).toFixed(2), String(model.elements.filter((e) => e.kind === "room" && e.level === l.id).length)]);
  rows.push(["Total built-up area", "", gfa.toFixed(2), String(model.elements.filter((e) => e.kind === "room").length)]);
  const y2 = table(items, x, y, { title: "Levels and areas", head: ["Level", "Level (m)", "Built-up area (m²)", "Rooms"], rows: rows.slice(0, rowsFit(H * 0.45)), maxW: W * 0.45 });
  // drawing index summary (first page of the register by discipline)
  const byRole = {}; for (const s of docs.sheets) (byRole[s.role || "A"] ||= []).push(s);
  const DISC = { G: "General", A: "Architecture", S: "Structure", M: "Mechanical", E: "Electrical", P: "Public health / plumbing", F: "Fire", C: "Civil", L: "Landscape" };
  const idx = Object.entries(byRole).map(([r, l]) => [DISC[r] || r, String(l.length), l.slice(0, 3).map((s) => s.title).join("; ") + (l.length > 3 ? "; …" : "")]);
  table(items, x + W * 0.5, y, { title: "Drawing index (summary; see the register for every sheet)", head: ["Discipline", "Sheets", "Includes"], rows: idx, maxW: W * 0.48 });
  // footprint key plan
  const fl = model.elements.filter((e) => e.kind === "floor"); const pts = fl.flatMap((f) => f.boundary); if (pts.length) {
    const b = pts.reduce((q, p) => ({ x0: Math.min(q.x0, p[0]), y0: Math.min(q.y0, p[1]), x1: Math.max(q.x1, p[0]), y1: Math.max(q.y1, p[1]) }), { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity });
    const kw = Math.min(W * 0.35, 160), kh = Math.min(y2 - area.y0 - 40, 110); const s = Math.max((b.x1 - b.x0) / kw, (b.y1 - b.y0) / kh); const ox = x, oy = area.y0 + 28; const T = (p) => [ox + (p[0] - b.x0) / s, oy + (p[1] - b.y0) / s];
    P.text([ox, oy + (b.y1 - b.y0) / s + 6], "KEY PLAN (building footprint)", TH.label, { bold: true });
    for (const f of fl.filter((f) => f.level === levelsSorted(model)[0]?.id || true).slice(0, 40)) P.poly(f.boundary.map(T), { w: LW.thin, fill: "#e6e6e6" });
    northArrow(P, [ox + (b.x1 - b.x0) / s + 14, oy + 12]);
  }
  P.text([x + W * 0.5, area.y0 + 40], "Drawing standards", TH.label, { bold: true });
  P.text([x + W * 0.5, area.y0 + 34], `${docs.standard === "is-nbc" ? "IS 962 · IS 11665 (ISO 7200) · ISO 9431 · ISO 128-2 · ISO 19650-2" : docs.standard === "us-ncs" ? "US National CAD Standard · ISO 19650 process" : "BS EN ISO 19650-2 + UK NA · ISO 7200 · ISO 9431 · ISO 128-2"}`, TH.label);
  if (docs.submission) P.text([x + W * 0.5, area.y0 + 28], `Authority submission: ${UP2026.label}`, TH.label);
  P.text([x + W * 0.5, area.y0 + 20], "This cover lists what the set contains; it is not an authorisation to build. Check each sheet's status.", TH.small);
  return { items, nts: true, qa: null };
}

/** General notes, abbreviations, symbols, line types, material hatching, standards. */
export function drawGeneralNotes(model, sh, area, docs) {
  const items = []; const P = pen(items, "G-ANNO-TEXT"); const W = area.x1 - area.x0; const colW = (W - 30) / 3; const c1 = area.x0, c2 = area.x0 + colW + 15, c3 = area.x0 + 2 * (colW + 15);
  // column 1: general notes then project notes
  let y = area.y1 - 4; P.text([c1, y], "GENERAL NOTES", TH.sub, { bold: true }); y -= 8;
  const notes = [...standardNotes(docs, model), ...Object.values(docs.notes || {}).flat()];
  const wrapN = (s, n) => { const out = []; let cur = ""; for (const w of String(s).split(/\s+/)) { if ((cur + " " + w).trim().length > n && cur) { out.push(cur); cur = w; } else cur = (cur + " " + w).trim(); } if (cur) out.push(cur); return out; };
  const perLine = Math.floor(colW / (TH.label * 0.52)); notes.forEach((n, i) => { const parts = wrapN(n, perLine - 4); parts.forEach((p, k) => { P.text([c1 + (k ? 6 : 0), y], k ? p : `${i + 1}.  ${p}`, TH.label); y -= 4.2; }); y -= 1.5; });
  y -= 6; y = table(items, c1, y, { title: "ABBREVIATIONS (IS 962)", head: ["Abbrev.", "Meaning"], rows: ABBREVIATIONS.slice(0, rowsFit(y - area.y0, 4.6, 14)), widths: [22, colW - 22], h: 2, rowH: 4.6 });
  // column 2: symbols
  y = area.y1 - 4; P.text([c2, y], "SYMBOLS", TH.sub, { bold: true }); y -= 12;
  const sym = (draw, label) => { draw([c2 + 10, y]); P.text([c2 + 26, y - 1], label, TH.label); y -= 13; };
  sym((c) => gridBubble(P, c, "A"), "Structural grid line and reference");
  sym((c) => levelMark(P, [c[0] - 6, c[1] - 2], "", 3000, { len: 12 }), "Level datum (FFL / SSL, metres)");
  sym((c) => sectionMark(P, [c[0] - 8, c[1]], [c[0] + 8, c[1]], "A", "301"), "Section cut: section A on sheet 301");
  sym((c) => refBubble(P, c, "5", "501"), "Detail reference: detail 5 on sheet 501");
  sym((c) => { P.rect(c[0] - 6, c[1] - 2.5, c[0] + 6, c[1] + 3, { w: LW.thin }); P.text([c[0], c[1] - 1.2], "D01", 2.2, { align: "middle" }); }, "Door type mark (see door schedule)");
  sym((c) => { P.poly([[c[0], c[1] + 4], [c[0] + 5.5, c[1] - 3], [c[0] - 5.5, c[1] - 3]], { w: LW.thin }); P.text([c[0], c[1] - 2], "W1", 2, { align: "middle" }); }, "Window type mark (see window schedule)");
  sym((c) => { P.rect(c[0] - 8, c[1] - 3.5, c[0] + 8, c[1] + 4, { w: LW.thin }); P.text([c[0], c[1] + 0.6], "ROOM", 2.2, { align: "middle", bold: true }); P.text([c[0], c[1] - 2.6], "101 · 12.5 m²", 1.8, { align: "middle" }); }, "Room name, number and area (ISO 4157)");
  sym((c) => northArrow(P, c, 0.7), "North point");
  sym((c) => breakLine(P, [c[0] - 10, c[1]], [c[0] + 10, c[1]]), "Break line");
  sym((c) => cloud(P, c[0] - 9, c[1] - 3, c[0] + 9, c[1] + 3, 2), "Revision cloud (with revision triangle)");
  sym((c) => { P.line([c[0] - 9, c[1]], [c[0] + 6, c[1]], LW.primary); P.poly([[c[0] + 6, c[1] + 1.5], [c[0] + 10, c[1]], [c[0] + 6, c[1] - 1.5]], { w: 0, fill: COL.black }); P.text([c[0] - 9, c[1] + 1.5], "1:100", 1.8); }, "Fall / slope direction");
  y -= 2; P.text([c2, y], "ELECTRICAL (IEC 60617 / IS 12032)", TH.label, { bold: true }); y -= 12;
  const row = [["transformer", "Transformer"], ["breaker", "Circuit breaker"], ["isolator", "Isolator"], ["generator", "Generator"], ["ups", "UPS"], ["earth", "Earth"]];
  row.forEach(([k, l], i) => { const cx = c2 + 8 + (i % 3) * (colW / 3), cy = y - Math.floor(i / 3) * 22; iec(P, k, [cx, cy], 4.5); P.text([cx, cy - 8.5], l, TH.small, { align: "middle" }); }); y -= 48;
  P.text([c2, y], "PIPING AND PROCESS (ISO 14617 / ISO 6412)", TH.label, { bold: true }); y -= 9;
  [["pump", "Pump"], ["valve", "Gate / isolating valve"], ["check", "Check valve"], ["strainer", "Strainer"], ["hx", "Heat exchanger"], ["flange", "Flanged joint"]].forEach(([k, l], i) => { const cx = c2 + 8 + (i % 3) * (colW / 3), cy = y - Math.floor(i / 3) * 16; P.line([cx - 8, cy], [cx + 8, cy], LW.primary); pid(P, k, [cx, cy], 3.2); P.text([cx, cy - 7], l, TH.small, { align: "middle" }); }); y -= 34;
  weld(P, [c2 + 8, y]); P.text([c2 + 14, y - 1], "Shop weld", TH.label); weld(P, [c2 + colW / 2, y], true); P.text([c2 + colW / 2 + 14, y - 1], "Field weld", TH.label);
  // column 3: line types, materials, standards
  y = area.y1 - 4; P.text([c3, y], "LINE TYPES (ISO 128-2)", TH.sub, { bold: true }); y -= 8;
  for (const [w, dash, l] of [[LW.cut, null, "Continuous wide 0.7: cut elements"], [LW.outline, null, "Continuous 0.5: outlines, visible edges"], [LW.thin, null, "Continuous narrow 0.18: dimensions, hatching, leaders"], [LW.secondary, "hidden", "Dashed: hidden / overhead (beams over)"], [LW.thin, "center", "Long-dash dot: grids and centre lines"], [LW.thin, "phantom", "Long-dash double-dot: boundaries, alternative positions"], [LW.outline, "dot", "Dotted: submission notation (UP 2026 cl. 2.2.5)"]]) { P.line([c3, y], [c3 + 22, y], w, { dash }); P.text([c3 + 26, y - 1], l, TH.label); y -= 6.5; }
  y -= 4; P.text([c3, y], "MATERIALS (IS 962 hatching)", TH.sub, { bold: true }); y -= 9;
  for (const [l, m] of MATERIAL_LEGEND) { hatch(P, [[c3, y - 2.5], [c3 + 18, y - 2.5], [c3 + 18, y + 3.5], [c3, y + 3.5]], m, { w: LW.thin }); P.text([c3 + 22, y - 0.5], l, TH.label); y -= 9; }
  y -= 4; table(items, c3, y, { title: "STANDARDS THIS SET IS DRAWN TO", head: ["Standard", "Governs"], rows: REFERENCES.map((r) => [r.code, r.governs]).slice(0, rowsFit(y - area.y0, 4.6, 14)), widths: [48, colW - 48], h: 1.8, rowH: 4.6 });
  return { items, nts: true, qa: null };
}

// Drafting standards as data, the ISO 5457 frame, and the conformance check every sheet is held to.
// Editions were checked in December 2026; each reference says what it governs on a BIMja sheet. A drafting
// standard here is a presentation rule, not a design approval: design codes (IS 456, IS 1893, IS 13920, NBC) still
// need a qualified engineer's check, and authority rules need the authority's current notification.
import { PAPER } from "../sheets.js";
import { ISO_WIDTHS, TH, LW, COL, pen } from "./kit.js";

export const REFERENCES = [
  { code: "IS 962:1989 (reaffirmed)", title: "Code of practice for architectural and building drawings", governs: "Sheet sizes and layout, scales, line weights, lettering, abbreviations, graphical symbols, material hatching (India)" },
  { code: "IS 7973:1976", title: "Code of practice for architectural and building working drawings", governs: "Working-drawing content and scales: plans 1:50/1:100, site 1:200/1:500, details 1:20/1:10/1:5" },
  { code: "IS 11665:2009 = ISO 7200:2004", title: "Data fields in title blocks and document headers", governs: "Title block: legal owner, identification number, revision, date of issue, sheet number, title, creator, approver, document type and status" },
  { code: "ISO 9431:1990 (confirmed 2026)", title: "Construction drawings: spaces for drawing and text, and title blocks", governs: "Drawing space, text space and title block placement on construction sheets" },
  { code: "ISO 5457:1999", title: "Sizes and layout of drawing sheets", governs: "A0–A4 trimmed sizes, frame (20 mm binding edge, 10 mm elsewhere), centring marks, grid reference zones" },
  { code: "ISO 128-2:2022 (Annex B)", title: "Basic conventions for lines; lines in construction drawings", governs: "Line types and the 0.13–2 mm width series; cut 0.7, outline 0.5, primary 0.35, secondary 0.25, thin 0.18" },
  { code: "ISO 128-33:2018", title: "Views, sections and cuts in construction drawings", governs: "Section and view designation, cutting-plane marks, view titles" },
  { code: "ISO 3098", title: "Lettering", governs: "Text heights 1.8, 2.5, 3.5, 5, 7 mm; 1.8 mm minimum" },
  { code: "ISO 129-1:2018", title: "Indication of dimensions and tolerances", governs: "Dimension lines, extension lines, terminators (architectural ticks)" },
  { code: "ISO 5455:1979", title: "Scales", governs: "Preferred scales 1:1, 1:2, 1:5, 1:10, 1:20, 1:50, 1:100, 1:200, 1:500, 1:1000…" },
  { code: "ISO 4157-1/-2/-3:1998", title: "Designation systems: buildings, rooms, room identifiers", governs: "Room names and numbers, element designation" },
  { code: "ISO 3766:2003", title: "Simplified representation of concrete reinforcement", governs: "Bar marks, bar notation on structural drawings" },
  { code: "ISO 4066:1994 / IS 2502:1963 / SP 34:1987", title: "Bar scheduling; bending and fixing of bars; detailing handbook", governs: "Bar bending schedules: shape codes, cutting lengths, bend deductions, unit weights" },
  { code: "ISO 6412-1/-2/-3", title: "Simplified representation of pipelines", governs: "Piping isometrics and spools: one line per isometric, north arrow, welds, fittings, dimensions, BOM" },
  { code: "IEC 60617 / IS 12032", title: "Graphical symbols for diagrams", governs: "Single-line diagrams and electrical schematics" },
  { code: "ISO 14617", title: "Graphical symbols for diagrams (process and piping)", governs: "Flow schematics: pumps, valves, heat exchangers, tanks, instruments" },
  { code: "BS EN ISO 19650-2 + UK National Annex", title: "Information management: container naming, status and revision codes", governs: "Container IDs (Project-Originator-Volume-Level-Type-Role-Number), S0–S4 / A1–A5 / B1 / CR, P01… / C01…" },
  { code: "ISO 13567", title: "Organisation and naming of CAD layers", governs: "DXF layer names" },
  { code: "NBC 2016 (Part 3 / Part 4)", title: "National Building Code of India", governs: "Development control and fire items shown on submission drawings" },
  { code: "UP Model Building Regulations 2026", title: "Notification 5322/77-4-26, Lucknow, 12-10-2026 (NOIDA, Greater Noida, YEIDA, GIDA, BIDA, UPSIDA, UPEIDA)", governs: "Submission drawings: minimum scales, colour notation, site and building plan contents, LTP signatures, three copies" },
];

// UP Model Building Regulations 2026, clause 2.2.4 (scales) and 2.2.5 (colour notation); clause 2.3.2 (contents).
export const UP2026 = {
  label: "UP Model Building Regulations 2026 (cl. 2.2.4, 2.2.5, 2.3.2)",
  minScale: { site_small: 200, site_mid: 500, site_large: 1000, key: 1000, building: 200 }, // denominators: not less than 1:N
  colours: {
    plot: { col: COL.green, w: LW.heavy, dash: null, text: "Plot line: thick green" },
    street: { col: COL.green, w: LW.secondary, dash: null, text: "Existing street: green (site plan)" },
    building_line: { col: COL.green, w: LW.outline, dash: "dot", text: "Permissible building line: thick dotted green" },
    existing: { col: COL.green, w: LW.outline, dash: null, text: "Existing work: green outline" },
    demolish: { col: COL.yellow, w: LW.secondary, dash: null, text: "Work to be demolished: yellow hatched" },
    addition: { col: COL.red, w: LW.secondary, dash: null, text: "Proposed additions / alterations: red filled" },
    new_work: { col: COL.black, w: LW.outline, dash: null, text: "Entirely new work: not coloured" },
    drainage: { col: COL.red, w: LW.secondary, dash: "dot", text: "Drainage and sewerage: dotted red" },
    water: { col: COL.green, w: LW.thin, dash: "dot", text: "Water supply: thin dotted green" },
  },
  checklist: [
    ["Site plan: plot boundaries, abutting roads, plot number, existing features", "site"],
    ["Site plan: area statement (plot, use break-up, %), FAR, ground coverage, height", "area"],
    ["Site plan: setbacks, drainage/sewer to discharge point, water supply, rainwater harvesting", "setbacks"],
    ["Site plan: scale and north point; parking and landscape", "north"],
    ["Key plan (≥ 1:1000) with neighbourhood landmarks", "key"],
    ["All floor plans with covered area and use of each part", "plans"],
    ["Terrace plan showing drainage and roof slope", "terrace"],
    ["All street elevations", "elevation"],
    ["Section through the staircase: wall thickness, framing, slab, room and parapet heights", "section"],
    ["Water supply, sewerage and drainage lines", "services"],
    ["Signatures: owner and Licensed Technical Person (LTP), registration number", "ltp"],
    ["Three copies (one cloth-mounted), printed one side; soft copy", "copies"],
  ],
};

export const PREFERRED_SCALES = [1, 2, 5, 10, 20, 25, 50, 100, 200, 500, 1000, 1250, 2000, 2500, 5000, 10000];
const ISO5455 = new Set([1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000]);

/** ISO 5457 frame extras: centring marks and grid reference zones in the margin (letters up the sides, numbers along). */
export function frameMarks(items, W, H, std) {
  const P = pen(items, std.layers.frame); const [ml, mt, mr, mb] = std.margin; const fx0 = ml, fy0 = mb, fx1 = W - mr, fy1 = H - mt;
  for (const [a, b] of [[[W / 2, 0], [W / 2, fy0 + 5]], [[W / 2, H], [W / 2, fy1 - 5]], [[0, H / 2], [fx0 + 5, H / 2]], [[W, H / 2], [fx1 - 5, H / 2]]]) P.line(a, b, LW.cut);
  // grid reference: an even number of fields about 50 mm long on each edge (ISO 5457 §4.5)
  const nx = Math.max(2, 2 * Math.round((fx1 - fx0) / 100)), ny = Math.max(2, 2 * Math.round((fy1 - fy0) / 100));
  const LET = "ABCDEFGHJKLMNPQRSTUVWXYZ"; // I and O omitted
  for (let i = 0; i <= nx; i++) { const x = fx0 + ((fx1 - fx0) * i) / nx; if (i > 0 && i < nx) { P.line([x, fy0], [x, Math.max(2, fy0 - 4)], LW.thin); P.line([x, fy1], [x, Math.min(H - 2, fy1 + 4)], LW.thin); }
    if (i < nx) { const cx = x + (fx1 - fx0) / nx / 2; P.text([cx, Math.max(1, fy0 / 2 - 1.2)], String(i + 1), TH.label, { align: "middle", layer: std.layers.frame }); P.text([cx, fy1 + (H - fy1) / 2 - 1.2], String(i + 1), TH.label, { align: "middle", layer: std.layers.frame }); } }
  for (let j = 0; j <= ny; j++) { const y = fy0 + ((fy1 - fy0) * j) / ny; if (j > 0 && j < ny) { P.line([fx1, y], [Math.min(W - 2, fx1 + 4), y], LW.thin); P.line([fx0, y], [Math.max(2, fx0 - 4), y], LW.thin); }
    if (j < ny) { const cy = y + (fy1 - fy0) / ny / 2; const lab = LET[(ny - 1 - j) % LET.length]; P.text([fx1 + (W - fx1) / 2, cy - 1.2], lab, TH.label, { align: "middle", layer: std.layers.frame }); P.text([fx0 / 2 + 2, cy - 1.2], lab, TH.label, { align: "middle", layer: std.layers.frame }); } }
}

/** Approval / signature box (sign and stamp) at the bottom of the title strip, above the drawing number. */
export function stampBox(items, b, docs, std) {
  const P = pen(items, std.layers.frame); const y1 = b.y0 + 30 + 42, y0 = b.y0 + 32; const x = b.x0 + 3;
  P.rect(b.x0, y0, b.x1, y1, { w: LW.secondary });
  const ltp = docs.ltp || {}; const sub = !!docs.submission;
  P.text([x, y1 - 4], sub ? "Owner and Licensed Technical Person (LTP)" : "Sign and stamp", TH.small, { bold: true, layer: std.layers.frame });
  P.text([x, y1 - 8.5], `${ltp.role || (docs.standard === "is-nbc" ? "Architect (CoA)" : "Approver")}: ${ltp.name || docs.approver || "—"}`, TH.small, { layer: std.layers.frame });
  P.text([x, y1 - 12.5], `Registration no.: ${ltp.reg_no || "—"}`, TH.small, { layer: std.layers.frame });
  if (sub) P.text([x, y1 - 16.5], `Owner: ${docs.owner || docs.client || "—"}`, TH.small, { layer: std.layers.frame });
  const half = (b.x0 + b.x1) / 2; P.line([b.x0, y0 + 12], [b.x1, y0 + 12], LW.fine); P.line([half, y0], [half, y0 + 12], LW.fine);
  P.text([b.x0 + 2, y0 + 9], sub ? "Signature of owner" : "Signature", TH.small, { layer: std.layers.frame }); P.text([half + 2, y0 + 9], sub ? "Signature of LTP" : "Stamp", TH.small, { layer: std.layers.frame });
}

/** The conformance check: one sheet's composed items against the chosen standard. */
export function checkSheet(comp, docs, model, sh) {
  const errors = [], warnings = []; const E = (c, m) => errors.push({ check: c, message: m }), Wn = (c, m) => warnings.push({ check: c, message: m });
  const sizes = Object.entries(PAPER).filter(([, [w, h]]) => (Math.abs(w - comp.w) < 0.5 && Math.abs(h - comp.h) < 0.5) || (Math.abs(h - comp.w) < 0.5 && Math.abs(w - comp.h) < 0.5));
  if (!sizes.length) E("paper", `sheet ${comp.w.toFixed(0)}×${comp.h.toFixed(0)} mm is not a standard trimmed size (ISO 5457 A0–A4, ANSI, ARCH)`);
  if (comp.paper && comp.paper !== "external" && PAPER[comp.paper] && (Math.abs(PAPER[comp.paper][0] - comp.w) > 0.5)) E("paper", `title block says ${comp.paper} but the sheet is ${comp.w.toFixed(0)}×${comp.h.toFixed(0)} mm`);
  const widths = new Set(); let tiny = 0, outside = 0; const minT = [];
  for (const it of comp.items) {
    if (it.t === "line" || (it.t === "poly" && it.w)) widths.add(+(+it.w).toFixed(2));
    if (it.t === "text") { if (it.h < TH.small - 1e-6) { tiny++; if (minT.length < 4) minT.push(`"${String(it.text).slice(0, 24)}" ${it.h} mm`); } if (it.at[0] < -0.5 || it.at[1] < -0.5 || it.at[0] > comp.w + 0.5 || it.at[1] > comp.h + 0.5) outside++; }
    const pts = it.t === "line" ? it.p : it.t === "poly" ? it.pts : []; for (const p of pts) if (p[0] < -0.5 || p[1] < -0.5 || p[0] > comp.w + 0.5 || p[1] > comp.h + 0.5) { outside++; break; }
  }
  const off = [...widths].filter((w) => !ISO_WIDTHS.some((v) => Math.abs(v - w) < 0.011));
  if (off.length) Wn("line_widths", `line widths outside the ISO 128-2 series: ${off.slice(0, 6).join(", ")} mm`);
  if (tiny) E("lettering", `${tiny} text items below the ISO 3098 minimum of 1.8 mm (${minT.join("; ")})`);
  if (outside) E("bounds", `${outside} items fall outside the trimmed sheet`);
  if (comp.scale && !comp.nts && !ISO5455.has(comp.scale)) Wn("scale", `1:${comp.scale} is not an ISO 5455 preferred scale; prefer 1:${[...ISO5455].find((s) => s >= comp.scale) || comp.scale}`);
  const num = comp.number || {}; if (!/^[A-Z0-9]{1,6}(-[A-Z0-9]{1,6}){5}-\d{4}$/.test(num.container || "")) E("numbering", `container name "${num.container}" is not Project-Originator-Volume-Level-Type-Role-Number (ISO 19650-2 NA)`);
  if (/\d{6,}/.test(num.shown || "")) E("numbering", `sheet number "${num.shown}" looks malformed`);
  if (!(docs.project_name || model.data.name)) E("title_block", "project name is empty (ISO 7200: title)");
  if (!docs.client && !docs.owner) Wn("title_block", "no client / legal owner (ISO 7200: legal owner)");
  if (!docs.checker || !docs.approver) Wn("title_block", "checker or approver is blank (ISO 7200: approval person)");
  const last = [...(docs.register || [])].reverse().find((r) => r.sheet === sh.id); if (!last) Wn("issue", "not yet issued: status S0 / P01 shown");
  const isPlan = ["plan", "ga", "elec", "mech", "roof", "fire_plan", "site_plan", "site", "rcp", "foundation", "framing", "sub_site", "sub_plans", "enlarged", "drainage_plan"].includes(sh.kind);
  if (isPlan && !comp.items.some((it) => it.t === "text" && it.text === "N" && it.bold)) E("north", "plan has no north point");
  if (docs.submission) {
    if (isPlan && comp.scale && comp.scale > UP2026.minScale.building && sh.kind !== "sub_site" && sh.kind !== "site_plan" && sh.kind !== "site") E("submission_scale", `building plans must be not less than 1:${UP2026.minScale.building} (UP 2026 cl. 2.2.4); this sheet is 1:${comp.scale}`);
    if (!docs.ltp?.name || !docs.ltp?.reg_no) E("submission_ltp", "LTP name and registration number are required on submission drawings (UP 2026 cl. 2.4.2)");
    if (["sub_site", "site_plan"].includes(sh.kind) && !comp.items.some((it) => (it.col || "").toLowerCase() === COL.green && it.w >= LW.heavy - 0.01)) E("submission_colour", "site plan has no thick green plot line (UP 2026 cl. 2.2.5)");
  }
  if (comp.qa) { if ((comp.qa.overlaps?.length ?? comp.qa.overlaps) > 0) E("labels", `${comp.qa.overlaps.length ?? comp.qa.overlaps} overlapping labels`); if (comp.qa.missing?.length) Wn("labels", `${comp.qa.missing.length} labels found no place: ${comp.qa.missing.slice(0, 4).join(", ")}`); }
  return { sheet: sh.id, number: num.shown, container: num.container, kind: sh.kind, paper: comp.paper, scale: comp.nts ? "NTS" : comp.scale ? `1:${comp.scale}` : "as shown", errors, warnings, ok: !errors.length };
}

/** Set-level checks: completeness for a construction set or a submission, unique numbers. */
export function checkSet(docs, results, model) {
  const errors = [], warnings = []; const kinds = new Set(docs.sheets.map((s) => s.kind));
  const seen = new Map(), shown = new Map(); for (const r of results) { if (seen.has(r.container)) errors.push({ check: "numbering", message: `${r.container} is used by ${seen.get(r.container)} and ${r.sheet}` }); seen.set(r.container, r.sheet);
    if (r.number && shown.has(r.number)) errors.push({ check: "numbering", message: `sheet number ${r.number} is shown on ${shown.get(r.number)} and ${r.sheet}` }); if (r.number) shown.set(r.number, r.sheet); }
  const has = (...k) => k.some((x) => kinds.has(x));
  const want = [["cover", "Cover sheet"], ["register", "Drawing register"], ["general_notes", "General notes, abbreviations and symbols"]];
  if (model.elements.some((e) => e.kind === "wall")) want.push([["plan", "ga"], "Floor plans"], ["elevations", "Elevations"], [["sections", "hall_section", "stair"], "Sections"]);
  if (model.elements.some((e) => e.kind === "door" || e.kind === "window")) want.push(["door_window", "Door and window schedules with type elevations"]);
  if (model.elements.some((e) => e.kind === "room")) want.push(["finishes", "Room finishes schedule"]);
  if (model.elements.some((e) => e.ifc_class === "IfcFooting")) want.push(["foundation", "Foundation plan and footing schedule"]);
  if (model.elements.some((e) => e.ifc_class === "IfcBeam")) want.push(["framing", "Framing plans and beam schedule"]);
  if (model.elements.some((e) => e.ifc_class === "IfcColumn")) want.push(["column_schedule", "Column schedule"]);
  if (model.elements.some((e) => ["IfcColumn", "IfcBeam", "IfcFooting"].includes(e.ifc_class) && e.params)) want.push(["bbs", "Bar bending schedule"]);
  if (model.elements.some((e) => e.ifc_class === "IfcPipeSegment")) want.push(["line_iso", "Per-line piping isometrics"], ["spool", "Spool drawings"], ["riser", "Riser / flow schematics"]);
  if ((model.data.connections || []).some((k) => k.medium === "power")) want.push([["sld", "sld_iec", "block_sld"], "Single-line diagram"]);
  if (model.elements.some((e) => e.kind === "wall")) want.push(["details", "Typical construction details"]);
  for (const [k, label] of want) if (!has(...[].concat(k))) warnings.push({ check: "completeness", message: `no ${label} sheet (${[].concat(k).join(" / ")})` });
  if (docs.submission) for (const k of ["sub_site", "sub_plans", "sub_section"]) if (!kinds.has(k)) errors.push({ check: "submission_set", message: `submission set needs a ${k} sheet (UP 2026 cl. 2.3.2)` });
  return { errors, warnings };
}

// Construction documentation sheet kinds: one registry so numbering, packs, the title block, the conformance check
// and the command layer all agree. series = 4-digit number base (ISO 19650 container number = series + seq);
// role = discipline letter (G general, A, S, M, E, P, F); ncs = US NCS UDS sheet-type digit; type = ISO 19650 UK NA
// type code (DR drawing, SH schedule). paper = default sheet size. pages(model) = how many sheets the kind needs.
import { drawCover, drawGeneralNotes } from "./general.js";
import { drawRCP, drawDoorWindow, drawFinishes, drawEnlarged, drawStair, drawDetails, doorWindowTypes, DW_PER_PAGE, finishRows, stairsOf, FIN_ROWS } from "./arch.js";
import { drawBeamSchedule, beamSchedulePages, drawFoundation, drawFraming, drawColumnSchedule, drawBBS, drawStructDetails, footings, columns, beams, bbsRows, columnGroups, BBS_PER_PAGE, COLS_PER_PAGE } from "./struct.js";
import { drawLineIso, drawSpools, isoLines, spoolList, SPOOLS_PER_PAGE } from "./piping.js";
import { drawSLD, drawRiser } from "./schematic.js";
import { drawGAPlan, drawGAElevation, drawGASection, gaExcluded } from "./ga.js";
import { drawSubSite, drawSubPlans, drawSubSection, subPlanLevels, SUB_PLANS_PER_PAGE } from "./submission.js";
import { spools, pipeLines } from "../services.js";
import { levelsSorted, bboxSolid, bindLevels } from "./plan.js";

export const FIN_PER_PAGE = FIN_ROWS;
const pg = (n, per) => Math.max(1, Math.ceil(n / per));
export const CD_KINDS = {
  cover: { title: "Cover sheet", role: "G", series: 0, ncs: 0, type: "DR", doc: "Drawing", paper: "A1", draw: drawCover },
  general_notes: { title: "General notes, abbreviations, symbols and standards", role: "G", series: 10, ncs: 0, type: "DR", doc: "Drawing", paper: "A1", draw: drawGeneralNotes },
  ga_plan: { title: "General arrangement plan", role: "A", series: 1000, ncs: 1, type: "DR", doc: "Drawing", paper: "A1", draw: drawGAPlan },
  ga_elevation: { title: "Elevation", role: "A", series: 2000, ncs: 2, type: "DR", doc: "Drawing", paper: "A1", draw: drawGAElevation },
  ga_section: { title: "Building section", role: "A", series: 3000, ncs: 3, type: "DR", doc: "Drawing", paper: "A1", draw: drawGASection },
  rcp: { title: "Reflected ceiling plan", role: "A", series: 1200, ncs: 1, type: "DR", doc: "Drawing", paper: "A1", draw: drawRCP },
  enlarged: { title: "Enlarged plan", role: "A", series: 1400, ncs: 4, type: "DR", doc: "Drawing", paper: "A1", draw: drawEnlarged },
  stair: { title: "Stair plans and section", role: "A", series: 3500, ncs: 4, type: "DR", doc: "Drawing", paper: "A1", draw: drawStair, pages: (m) => stairsOf(m).length },
  details: { title: "Typical construction details", role: "A", series: 5000, ncs: 5, type: "DR", doc: "Drawing", paper: "A1", draw: drawDetails },
  door_window: { title: "Door and window schedules and type elevations", role: "A", series: 6500, ncs: 6, type: "SH", doc: "Schedule", paper: "A1", draw: drawDoorWindow, pages: (m) => pg(doorWindowTypes(m).length, DW_PER_PAGE) },
  finishes: { title: "Room finishes schedule", role: "A", series: 6600, ncs: 6, type: "SH", doc: "Schedule", paper: "A1", draw: (m, sh, a, d) => drawFinishes(m, { ...sh, per: FIN_PER_PAGE }, a, d), pages: (m) => pg(finishRows(m).length, FIN_PER_PAGE) },
  foundation: { title: "Foundation layout and footing schedule", role: "S", series: 1000, ncs: 1, type: "DR", doc: "Drawing", paper: "A1", draw: drawFoundation },
  beam_schedule: { title: "Beam schedule (continued)", role: "S", series: 6100, ncs: 6, type: "SH", doc: "Schedule", paper: "A1", draw: drawBeamSchedule },
  framing: { title: "Floor framing plan and beam schedule", role: "S", series: 1100, ncs: 1, type: "DR", doc: "Drawing", paper: "A1", draw: drawFraming },
  column_schedule: { title: "Column schedule", role: "S", series: 6000, ncs: 6, type: "SH", doc: "Schedule", paper: "A1", draw: drawColumnSchedule, pages: (m) => pg(columnGroups(m).length, COLS_PER_PAGE) },
  bbs: { title: "Bar bending schedule", role: "S", series: 6500, ncs: 6, type: "SH", doc: "Schedule", paper: "A1", draw: drawBBS, pages: (m) => pg(bbsRows(m).length, BBS_PER_PAGE) },
  struct_details: { title: "Typical structural details", role: "S", series: 5000, ncs: 5, type: "DR", doc: "Drawing", paper: "A1", draw: drawStructDetails },
  line_iso: { title: "Piping isometric", role: "M", series: 7100, ncs: 9, type: "DR", doc: "Drawing", paper: "A2", draw: drawLineIso, pages: (m) => isoLines(m).length },
  spool: { title: "Spool drawings", role: "M", series: 5700, ncs: 9, type: "DR", doc: "Drawing", paper: "A2", draw: drawSpools, pages: (m) => pg(spoolList(m).length, SPOOLS_PER_PAGE) },
  sld: { title: "Single-line diagram", role: "E", series: 6200, ncs: 6, type: "DR", doc: "Diagram", paper: "A1", draw: drawSLD },
  riser: { title: "Riser diagram", role: "P", series: 6700, ncs: 6, type: "DR", doc: "Diagram", paper: "A1", draw: drawRiser },
  sub_site: { title: "Submission: site plan, area statement and key plan", role: "A", series: 9000, ncs: 0, type: "DR", doc: "Submission drawing", paper: "A1", draw: drawSubSite },
  sub_plans: { title: "Submission: floor and terrace plans", role: "A", series: 9100, ncs: 1, type: "DR", doc: "Submission drawing", paper: "A1", draw: drawSubPlans, pages: (m) => pg(subPlanLevels(m).length, SUB_PLANS_PER_PAGE) },
  sub_section: { title: "Submission: section through staircase and street elevation", role: "A", series: 9200, ncs: 3, type: "DR", doc: "Submission drawing", paper: "A1", draw: drawSubSection },
};
export const CD_KIND_NAMES = Object.keys(CD_KINDS);
export const isPaged = (k) => !!CD_KINDS[k]?.pages;

const has = (m, f) => m.elements.some(f);
const titled = (k, extra = "", page = null, pages = 1) => `${CD_KINDS[k].title}${extra}${pages > 1 ? ` (${page} of ${pages})` : ""}`;
const paged = (m, k, base = {}, cap = 400) => { const n = Math.min(cap, CD_KINDS[k].pages(m)); return Array.from({ length: n }, (_, i) => ({ kind: k, page: i + 1, role: CD_KINDS[k].role, title: titled(k, base.suffix || "", i + 1, n), ...base, suffix: undefined })); };

/** The full construction set the model supports, in register order (general, A, S, MEP), skipping empty blocks. */
export function constructionSheets(model, { maxIsos = 60, maxSpoolPages = 25, areaH = 546 } = {}) {
  bindLevels(model);
  const out = []; const add = (s) => out.push({ role: CD_KINDS[s.kind]?.role, ...s, title: s.title || CD_KINDS[s.kind]?.title });
  const ls = levelsSorted(model);
  add({ kind: "cover" }); add({ kind: "general_notes" });
  // architecture: plans and RCPs per level, elevations, sections, stairs, enlarged zones, schedules, details, 3D
  // one general arrangement plan per storey that has architecture on it (authored walls or architectural masses)
  for (const l of ls) if (has(model, (e) => e.level === l.id && (e.kind === "wall" || e.kind === "mass" && !gaExcluded(e) && (e.discipline === "A" || /IfcWall|IfcSlab|IfcColumn|IfcStair/.test(e.ifc_class || ""))))) add({ kind: "ga_plan", level: l.id, role: "A", title: `${l.name} general arrangement plan` });
  for (const l of ls) if (has(model, (e) => e.level === l.id && e.kind === "room")) add({ kind: "rcp", level: l.id, title: `${l.name} reflected ceiling plan` });
  if (has(model, (e) => e.kind === "wall" || e.kind === "mass")) { for (const d of ["south", "east", "north", "west"]) add({ kind: "ga_elevation", dir: d, role: "A", title: `${d[0].toUpperCase()}${d.slice(1)} elevation` }); add({ kind: "ga_section", axis: "x", label: "A", role: "A", title: "Section A-A" }); add({ kind: "ga_section", axis: "y", label: "B", role: "A", title: "Section B-B" }); }
  for (const p of paged(model, "stair")) add(p);
  for (const z of (model.data.zones || []).filter((z) => z.parent || /^(WC|TOI|KIT|STR|LIFT|ENL)/i.test(z.code))) add({ kind: "enlarged", zone: z.code, title: `${z.name} enlarged plan` });
  if (has(model, (e) => e.kind === "door" || e.kind === "window")) for (const p of paged(model, "door_window")) add(p);
  if (has(model, (e) => e.kind === "room")) for (const p of paged(model, "finishes")) add(p);
  if (has(model, (e) => e.kind === "wall")) add({ kind: "details" });
  add({ kind: "isometric", role: "A", title: "3D views" });
  // structure
  if (footings(model).length) add({ kind: "foundation" });
  for (const l of ls) { const at = l.elevation; if (beams(model).some((e) => { const b = bboxSolid(e); return Math.abs(b.z1 - at) < 400; })) { add({ kind: "framing", level: l.id, title: `${l.name} framing plan and beam schedule` }); for (let p = 1; p <= beamSchedulePages(model, l.id, areaH); p++) add({ kind: "beam_schedule", level: l.id, page: p, title: `${l.name} beam schedule (continued ${p})` }); } }
  if (columns(model).length) for (const p of paged(model, "column_schedule")) add(p);
  if (bbsRows(model).length) for (const p of paged(model, "bbs")) add(p);
  if (footings(model).length || columns(model).length || beams(model).length) add({ kind: "struct_details" });
  // services: diagrams first, then isometrics and spools
  const media = [...new Set((model.data.connections || []).map((k) => k.medium))];
  for (const m of media) add({ kind: "sld", medium: m, role: m === "power" ? "E" : m === "fire" ? "F" : m === "drain" || m === "cw" ? "P" : "M", title: m === "power" ? "Single-line diagram" : { chw: "Chilled water schematic", fire: "Fire protection schematic", cw: "Cold water schematic", drain: "Drainage schematic", hhw: "Heating water schematic", data: "Data network schematic", fuel: "Fuel schematic", air: "Air schematic", process: "Process schematic" }[m] || `${m} schematic` });
  const lines = pipeLines(model); for (const d of ["P", "M", "F"]) if (lines.some((l) => l.discipline === d && l.path.some((p, i) => i && Math.abs(p[2] - l.path[i - 1][2]) > 900))) add({ kind: "riser", discipline: d, role: d, title: `${{ P: "Plumbing and drainage", M: "Mechanical", F: "Fire" }[d]} riser diagram` });
  if (media.includes("power")) add({ kind: "riser", medium: "power", role: "E", title: "Electrical riser diagram" });
  const isos = isoLines(model); isos.slice(0, maxIsos).forEach((g, i) => { const d = g.runs[0].discipline; add({ kind: "line_iso", line: g.line, page: i + 1, role: /^[MPF]$/.test(d) ? d : "M", title: `Piping isometric ${g.line}` }); });
  if (lines.length) for (const p of paged(model, "spool", {}, maxSpoolPages)) add(p);
  return out;
}
/** The authority submission set (UP Model Building Regulations 2026). */
export function submissionSheets(model) { bindLevels(model); return [{ kind: "sub_site", role: "A", title: CD_KINDS.sub_site.title }, ...paged(model, "sub_plans"), { kind: "sub_section", role: "A", title: CD_KINDS.sub_section.title }]; }

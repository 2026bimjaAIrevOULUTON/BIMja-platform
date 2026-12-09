// Piping isometrics and spool drawings (ISO 6412-1/-2/-3 practice): one isometric per line number with plant north,
// dimensioned straights, elevations at every change of level, elbows, flanges and valves, numbered shop and field
// welds, spool breaks, continuation notes, and the line data, BOM and weld list; spool sheets with cut pieces,
// welds, weights and the shop notes a fabricator needs. Not to scale, as isometrics are by convention.
import { LW, TH, COL, pen, table, rowsFit, pid, weld, tw, northArrow, bboxOf } from "./kit.js";
import { pipeLines, spools } from "../services.js";
import { boxOf, markOf } from "./plan.js";

const C30 = Math.cos(Math.PI / 6), S30 = 0.5;
export const isoP = (p) => [(p[0] - p[1]) * C30, (p[0] + p[1]) * S30 + (p[2] || 0)];
const KG_M = { 15: 1.27, 20: 1.69, 25: 2.5, 32: 3.39, 40: 4.05, 50: 5.44, 65: 8.63, 80: 11.29, 100: 16.07, 125: 21.77, 150: 28.26, 200: 42.55, 250: 60.29, 300: 73.88, 350: 81.3, 400: 93.3, 450: 105.2, 500: 117.2, 600: 141.1 }; // steel, ASME B36.10 STD wall (indicative)
const kgm = (dn) => { const k = Object.keys(KG_M).map(Number).sort((a, b) => a - b); const d = k.find((x) => x >= dn) || k[k.length - 1]; return KG_M[d]; };
const fmtEl = (z) => `EL ${z >= 0 ? "+" : "−"}${(Math.abs(z) / 1000).toFixed(3)}`;

/** Spools renumbered per line across all its runs (branches restart at S01 in spools()), with run boundaries. */
export function spoolList(model) {
  const S = spools(model); const count = {}; let run = -1; const out = S.map((s) => { if (/-S01$/.test(s.id)) run++; count[s.line] = (count[s.line] || 0) + 1; return { ...s, id: `${s.line}-S${String(count[s.line]).padStart(2, "0")}`, run }; });
  out.forEach((s, i) => { s.first = i === 0 || out[i - 1].run !== s.run; s.last = i === out.length - 1 || out[i + 1].run !== s.run; }); return out;
}
const segDist = (p, a, b) => { const d = b.map((v, k) => v - a[k]); const L2 = d.reduce((t, v) => t + v * v, 0) || 1; const t = Math.max(0, Math.min(1, p.reduce((u, v, k) => u + (v - a[k]) * d[k], 0) / L2)); return Math.hypot(...p.map((v, k) => v - (a[k] + d[k] * t))); };
/** A run end that lies on another run of the same line is a branch connection (tee), not a flanged end. */
export function isTee(runs, r, p) { return runs.some((q) => q !== r && q.path.some((a, i) => i + 1 < q.path.length && segDist(p, a, q.path[i + 1]) < 150)); }
/** Lines grouped by line number (one isometric each). */
export function isoLines(model) { const g = new Map(); for (const l of pipeLines(model)) (g.get(l.line) || g.set(l.line, []).get(l.line)).push(l); return [...g].map(([line, runs]) => ({ line, runs })).sort((a, b) => a.line.localeCompare(b.line, undefined, { numeric: true })); }

/** Equipment that a line can start or end at, with extents, indexed once per sheet. */
function equipIndex(model) { const out = []; for (const e of model.elements) { if (e.kind !== "mass" || /IfcPipeSegment|IfcDuctSegment|IfcCableCarrierSegment/.test(e.ifc_class)) continue; if (!(e.family || /Pump|Chiller|Valve|Tank|Unitary|HeatExchanger|CoolingTower/.test(e.ifc_class))) continue; const b = boxOf(e); if (b) out.push({ e, b }); } return out; }
function nearEquip(index, p, r = 900) { let best = null; for (const { e, b } of index) { const d = Math.hypot(Math.max(b.x0 - p[0], 0, p[0] - b.x1), Math.max(b.y0 - p[1], 0, p[1] - b.y1), Math.max(b.z0 - p[2], 0, p[2] - b.z1)); if (d < r && (!best || d < best.d)) best = { e, d }; } return best?.e || null; }
function valvesOn(model, path) { const out = []; for (const e of model.elements.filter((x) => x.ifc_class === "IfcValve")) { const b = boxOf(e); if (!b) continue; const c = [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, (b.z0 + b.z1) / 2];
  for (let i = 0; i < path.length - 1; i++) { const a = path[i], q = path[i + 1]; const d = q.map((v, k) => v - a[k]); const L2 = d.reduce((s, v) => s + v * v, 0) || 1; const t = Math.max(0, Math.min(1, c.reduce((s, v, k) => s + (v - a[k]) * d[k], 0) / L2)); const f = a.map((v, k) => v + d[k] * t); if (Math.hypot(...f.map((v, k) => v - c[k])) < 400) { out.push({ e, seg: i, t, at: f }); break; } } } return out; }

/** Fit iso-projected points into a paper box, NTS: returns a mapper. */
function fitIso(points3, box, margin = 18) { const Q = points3.map(isoP); const b = bboxOf(Q); const s = Math.max((b.x1 - b.x0) / Math.max(10, box.x1 - box.x0 - 2 * margin), (b.y1 - b.y0) / Math.max(10, box.y1 - box.y0 - 2 * margin), 1e-6);
  const ox = box.x0 + margin + (box.x1 - box.x0 - 2 * margin - (b.x1 - b.x0) / s) / 2, oy = box.y0 + margin + (box.y1 - box.y0 - 2 * margin - (b.y1 - b.y0) / s) / 2; return (p) => { const q = isoP(p); return [ox + (q[0] - b.x0) / s, oy + (q[1] - b.y0) / s]; }; }
/** Dimension a 3D straight on the isometric: text along the projected run, offset to one side. */
function isoDim(P, A, B, L, placed) { const d = [B[0] - A[0], B[1] - A[1]]; const len = Math.hypot(...d); if (len < 6) return; const u = [d[0] / len, d[1] / len], n = [-u[1], u[0]]; let rot = (Math.atan2(u[1], u[0]) * 180) / Math.PI; if (rot > 90.5) rot -= 180; if (rot < -89.5) rot += 180;
  for (const off of [3.2, -4.6, 6.4, -7.8]) { const m = [(A[0] + B[0]) / 2 + n[0] * off, (A[1] + B[1]) / 2 + n[1] * off]; const w = tw(String(L), 2.2); const r = { x0: m[0] - w / 2 - 0.5, y0: m[1] - 1.5, x1: m[0] + w / 2 + 0.5, y1: m[1] + 2.5 }; if (placed.some((q) => r.x0 < q.x1 && r.x1 > q.x0 && r.y0 < q.y1 && r.y1 > q.y0)) continue; placed.push(r); P.text(m, String(Math.round(L)), 2.2, { align: "middle", rot: Math.abs(rot) > 0.5 ? rot : 0 }); return; } }

export function drawLineIso(model, sh, area, docs) {
  const items = []; const P = pen(items, "P-ISO"); const all = isoLines(model); const grp = sh.line ? all.find((g) => g.line === sh.line) : all[(sh.page || 1) - 1];
  if (!grp) { P.text([area.x0 + 10, area.y1 - 20], "No pipe line to draw (IfcPipeSegment sweeps with a system name).", TH.sub); return { items, nts: true, qa: null }; }
  const tblW = Math.min(170, (area.x1 - area.x0) * 0.42); const draw = { x0: area.x0, y0: area.y0 + 16, x1: area.x1 - tblW - 8, y1: area.y1 };
  const pts = grp.runs.flatMap((r) => r.path); const M = fitIso(pts, draw, 26); const placed = [];
  const eqIdx = equipIndex(model); const sp = spoolList(model).filter((s) => s.line === grp.line); let wn = 0; let tees = 0, flanged = 0; const welds = []; const elevs = new Set();
  for (const r of grp.runs) {
    const Q = r.path.map(M); P.polyline(Q, LW.cut, { layer: "P-PIPE" });
    for (let i = 0; i < r.path.length - 1; i++) isoDim(P, Q[i], Q[i + 1], Math.hypot(...r.path[i + 1].map((v, k) => v - r.path[i][k])), placed);
    for (let i = 1; i < r.path.length - 1; i++) { P.circle(Q[i], 1.1, { w: LW.secondary }); const b = r.bends.find((x) => x.at === i); welds.push({ n: ++wn, at: Q[i], field: false, desc: `Elbow ${b?.deg || 90}° ${r.size}` }); }
    for (const k of [0, r.path.length - 1]) { const q = Q[k]; const nb = Q[k === 0 ? 1 : k - 1]; const d = [q[0] - nb[0], q[1] - nb[1]]; const L = Math.hypot(...d) || 1; const n = [-d[1] / L, d[0] / L];
      if (isTee(grp.runs, r, r.path[k])) { tees++; P.circle(q, 1.6, { w: LW.secondary, fill: COL.white }); welds.push({ n: ++wn, at: q, field: false, desc: `Branch tee ${r.size}` }); P.text([q[0] + 2.5, q[1] - 4.5], "TEE", 1.8, { bold: true }); continue; }
      flanged++; P.line([q[0] + n[0] * 2.4, q[1] + n[1] * 2.4], [q[0] - n[0] * 2.4, q[1] - n[1] * 2.4], LW.primary); P.line([q[0] + n[0] * 2.4 - d[0] / L * 0.9, q[1] + n[1] * 2.4 - d[1] / L * 0.9], [q[0] - n[0] * 2.4 - d[0] / L * 0.9, q[1] - n[1] * 2.4 - d[1] / L * 0.9], LW.primary);
      const eq = nearEquip(eqIdx, r.path[k]); const lab = eq ? `${k ? "TO" : "FROM"} ${markOf(eq) || eq.family || eq.name}` : "CONT. — see connecting line"; placed.push({ x0: q[0] + 3, y0: q[1] - 6, x1: q[0] + 3 + tw(lab, 2.2, true), y1: q[1] - 2 }); P.text([q[0] + 3, q[1] - 5], lab, 2.2, { bold: true }); }
    // elevations: start, end and each change of level
    for (let i = 0; i < r.path.length; i++) { const z = r.path[i][2]; const key = `${Math.round(z)}`; if (i > 0 && i < r.path.length - 1 && Math.abs(r.path[i][2] - r.path[i - 1][2]) < 1 && Math.abs(r.path[i + 1][2] - r.path[i][2]) < 1) continue; if (elevs.has(key + i)) continue; elevs.add(key + i);
      const q = Q[i]; const lab = fmtEl(z); for (const off of [[3, 3], [-3 - tw(lab, 2), 3], [3, -8], [-3 - tw(lab, 2), -8]]) { const r0 = { x0: q[0] + off[0], y0: q[1] + off[1] - 0.6, x1: q[0] + off[0] + tw(lab, 2), y1: q[1] + off[1] + 2.4 }; if (placed.some((p) => r0.x0 < p.x1 && r0.x1 > p.x0 && r0.y0 < p.y1 && r0.y1 > p.y0)) continue; placed.push(r0); P.text([r0.x0, q[1] + off[1]], lab, 2); break; } }
    // flow arrow on the first long straight
    for (let i = 0; i < Q.length - 1; i++) { const d = [Q[i + 1][0] - Q[i][0], Q[i + 1][1] - Q[i][1]]; const L = Math.hypot(...d); if (L < 20) continue; const u = [d[0] / L, d[1] / L], n = [-u[1], u[0]]; const m = [Q[i][0] + u[0] * L * 0.35, Q[i][1] + u[1] * L * 0.35]; P.poly([[m[0] + u[0] * 3, m[1] + u[1] * 3], [m[0] + n[0] * 1.4, m[1] + n[1] * 1.4], [m[0] - n[0] * 1.4, m[1] - n[1] * 1.4]], { w: 0, fill: COL.black }); break; }
    for (const v of valvesOn(model, r.path)) { const a = M(r.path[v.seg]), b = M(r.path[v.seg + 1]); const c = [a[0] + (b[0] - a[0]) * v.t, a[1] + (b[1] - a[1]) * v.t]; pid(P, "valve", c, 2.6); P.text([c[0] + 3, c[1] + 3], markOf(v.e) || "V", 2, { bold: true }); }
  }
  // spool breaks: field welds at each cut, spool labels along the run
  for (const s of sp) { const a = M(s.path[0]); if (!s.first) welds.push({ n: ++wn, at: a, field: true, desc: `Field weld ${s.size}` }); const mid = M(s.path[Math.floor(s.path.length / 2)]); const lab = s.id.replace(`${grp.line}-`, ""); P.text([mid[0] - 2, mid[1] - 6], lab, 1.8, { align: "end" }); }
  for (const w of welds) weld(P, w.at, w.field, `${w.n}`);
  northArrow(P, [draw.x0 + 16, draw.y1 - 18], 0.8); P.text([draw.x0 + 4, draw.y1 - 34], "PLANT NORTH (+Y) on the isometric", 1.8);
  // tables: line data, bill of materials, weld list
  const r0 = grp.runs[0]; const prm = { ...(model.elements.find((e) => e.id === r0.id)?.params || {}) };
  const tx = area.x1 - tblW; let y = area.y1;
  y = table(items, tx, y, { title: `LINE ${grp.line}`, head: ["Item", "Value"], rows: [["Size", r0.size], ["Material", r0.material || prm.material || "Carbon steel (TBC)"], ["Pipe spec / class", prm.spec || "TBC"], ["Insulation", prm.insulation || "TBC"], ["Design / test pressure", `${prm.design_pressure || "TBC"} / ${prm.test_pressure || "TBC"}`], ["Medium", prm.medium || grp.line.split("-")[0]], ["Total length", `${(grp.runs.reduce((a, r) => a + r.length_mm, 0) / 1000).toFixed(2)} m`]], widths: [40, tblW - 40], rowH: 5.2, h: 2 }) - 6;
  const bends = grp.runs.flatMap((r) => r.bends);
  y = table(items, tx, y, { title: "BILL OF MATERIALS", head: ["Pt", "Description", "Size", "Qty"], rows: [["1", "Pipe, plain-end", r0.size, `${(grp.runs.reduce((a, r) => a + r.length_mm, 0) / 1000).toFixed(2)} m`], ["2", "Elbow 90° LR", r0.size, String(bends.filter((b) => b.deg === 90).length)], ["3", "Elbow 45°", r0.size, String(bends.filter((b) => b.deg === 45).length)], ["4", "Tee (equal / reducing per branch)", r0.size, String(tees)], ["5", "Flange, weld neck", r0.size, String(flanged)], ["6", "Gasket", r0.size, String(flanged)], ["7", "Stud bolt set", r0.size, String(flanged)], ["8", "Valve (see valve list)", r0.size, String(grp.runs.reduce((a, r) => a + valvesOn(model, r.path).length, 0))]], widths: [8, tblW - 50, 20, 22], rowH: 5.2, h: 2 }) - 6;
  table(items, tx, y, { title: `WELD LIST (${welds.filter((w) => !w.field).length} shop, ${welds.filter((w) => w.field).length} field)`, head: ["Weld", "Type", "Joint"], rows: welds.slice(0, rowsFit(y - area.y0 - 10, 5.2, 14)).map((w) => [String(w.n), w.field ? "Field (FW)" : "Shop (SW)", w.desc]), widths: [14, 26, tblW - 40], rowH: 5.2, h: 2 });
  P.text([area.x0, area.y0 + 6], "Isometric, not to scale. Dimensions in mm, centre-line to centre-line; elevations to pipe centre line. Fabrication to the pipe specification; welds per the WPS.", 2);
  return { items, nts: true, qa: null };
}

export const SPOOLS_PER_PAGE = 4;
export function drawSpools(model, sh, area, docs) {
  const items = []; const P = pen(items, "P-SPOL"); const all = spoolList(model); const page = sh.page || 1; const list = all.slice((page - 1) * SPOOLS_PER_PAGE, page * SPOOLS_PER_PAGE);
  if (!list.length) { P.text([area.x0 + 10, area.y1 - 20], "No spools: the model has no pipe runs.", TH.sub); return { items, nts: true, qa: null }; }
  const tblH = 60; const cw = (area.x1 - area.x0) / 2, ch = (area.y1 - area.y0 - tblH - 10) / 2;
  const rows = [];
  list.forEach((s, i) => { const c = i % 2, r = Math.floor(i / 2); const cell = { x0: area.x0 + c * cw + 4, y0: area.y1 - (r + 1) * ch + 4, x1: area.x0 + (c + 1) * cw - 4, y1: area.y1 - r * ch - 4 }; P.rect(cell.x0, cell.y0, cell.x1, cell.y1, { w: LW.fine, col: COL.light });
    const M = fitIso(s.path, { ...cell, y0: cell.y0 + 12, y1: cell.y1 - 10 }, 16); const Q = s.path.map(M); P.polyline(Q, LW.cut, { layer: "P-PIPE" }); const placed = [];
    for (let k = 0; k < Q.length - 1; k++) { const L = Math.hypot(...s.path[k + 1].map((v, j) => v - s.path[k][j])); isoDim(P, Q[k], Q[k + 1], L, placed); }
    let w = 0; for (let k = 1; k < Q.length - 1; k++) { P.circle(Q[k], 1, { w: LW.secondary }); weld(P, Q[k], false, `S${++w}`); }
    const runs = isoLines(model).find((g) => g.line === s.line)?.runs || [];
    for (const k of [0, Q.length - 1]) { const field = k === 0 ? !s.first : !s.last; weld(P, Q[k], field); if (!field) { const run = runs.find((r) => r.path.some((p) => Math.hypot(...p.map((v, j) => v - s.path[k][j])) < 1)); P.text([Q[k][0] + 2, Q[k][1] - 5], run && isTee(runs, run, s.path[k]) ? "TEE" : "FLG", 1.8); } }
    const dn = parseInt(String(s.size).replace(/\D/g, "")) || 0; const L = s.cuts.reduce((a, b) => a + b, 0); const kg = (L / 1000) * kgm(dn);
    P.text([cell.x0 + 4, cell.y1 - 6], `SPOOL ${s.id}`, TH.sub, { bold: true }); P.text([cell.x0 + 4, cell.y0 + 5], `Line ${s.line} · ${s.size} · pieces ${s.cuts.join(" + ")} mm · ${kg.toFixed(0)} kg (pipe)`, 2);
    rows.push([s.id, s.line, s.size, s.cuts.join(" + "), String(s.shop_welds), String((s.first ? 0 : 1) + (s.last ? 0 : 1)), (L / 1000).toFixed(2), kg.toFixed(0)]); });
  const total = Math.ceil(all.length / SPOOLS_PER_PAGE);
  table(items, area.x0, area.y0 + tblH, { title: `SPOOL CUT LIST — sheet ${page} of ${total}`, head: ["Spool", "Line", "Size", "Cut pieces (mm)", "Shop welds", "Field welds", "Length (m)", "Weight (kg)"], rows, maxW: (area.x1 - area.x0) * 0.66, rowH: 5.2, h: 2 });
  let ny = area.y0 + tblH - 2; const nx = area.x0 + (area.x1 - area.x0) * 0.69; for (const n of ["Spool lengths ≤ 6 m for transport; cut on straights, not at fittings.", "Shop welds (S1…) per WPS; field welds (FW) at spool ends.", "Weights are bare pipe, STD wall (indicative) for lifting plans.", "Hydrotest and paint per the piping specification (TBC in the model).", "Isometric, not to scale. Dimensions centre line, mm."]) { P.text([nx, ny], n, 2); ny -= 4.6; }
  return { items, nts: true, qa: null };
}

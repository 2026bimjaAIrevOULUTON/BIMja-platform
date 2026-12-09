// Diagrams: single-line diagrams with IEC 60617 / IS 12032 symbols, flow schematics with ISO 14617 symbols, and
// riser diagrams (elevational schematics) that place every system node at its level. Built from the model's
// connections (connect {from, to, medium, rating}) and pipe runs, so the diagram and the model cannot disagree.
import { LW, TH, COL, pen, table, iec, pid, tw, rowsFit } from "./kit.js";
import { pipeLines } from "../services.js";
import { levelsSorted, bboxSolid, markOf, levelOfZ } from "./plan.js";

const NAMES = { power: "Single-line diagram: power distribution", chw: "Schematic: chilled water", fire: "Schematic: fire protection", data: "Schematic: data network", cw: "Schematic: cold water", hhw: "Schematic: heating water", fuel: "Schematic: fuel", air: "Schematic: air", drain: "Schematic: drainage", process: "Schematic: process" };
const labelOf = (e) => markOf(e) || e.id;
function symbolOf(e) { const s = `${e.ifc_class} ${e.family || ""} ${e.name || ""}`;
  if (/IfcTransformer|transformer/i.test(s)) return "transformer"; if (/IfcElectricGenerator|generator|genset|\bDG\b/i.test(s)) return "generator"; if (/\bUPS\b/i.test(s)) return "ups"; if (/IfcElectricFlowStorageDevice|battery/i.test(s)) return "battery";
  if (/meter/i.test(s)) return "meter"; if (/IfcSwitchingDevice|breaker|acb|mccb/i.test(s)) return "breaker"; if (/IfcElectricDistributionBoard|board|panel|msb|pdu|\bdb\b|lt panel|ht panel|switchgear/i.test(s)) return "board"; if (/motor|pump|fan/i.test(s)) return "motor"; return "load"; }
function pidOf(e) { const s = `${e.ifc_class} ${e.family || ""} ${e.name || ""}`; if (/IfcPump|pump/i.test(s)) return "pump"; if (/IfcValve|valve/i.test(s)) return "valve"; if (/IfcHeatExchanger|exchanger|cdu|phe/i.test(s)) return "hx"; if (/IfcTank|tank|vessel/i.test(s)) return "tank"; if (/strainer/i.test(s)) return "strainer"; return "box"; }

/** Layered layout of a connection graph: sources at the top, loads below; returns {nodes:{id:[col,row]}, rows, cols}. */
function layout(ids, K) {
  const inc = Object.fromEntries(ids.map((i) => [i, K.filter((k) => k.to === i).length])); const depth = {}; const q = ids.filter((i) => !inc[i]).sort(); q.forEach((i) => (depth[i] = 0));
  for (let n = 0; n < q.length; n++) for (const k of K.filter((x) => x.from === q[n]).sort((a, b) => (a.to < b.to ? -1 : 1))) if (depth[k.to] == null || depth[k.to] < depth[q[n]] + 1) { if ((depth[k.to] = depth[q[n]] + 1) < 40) q.push(k.to); }
  for (const i of ids) if (depth[i] == null) depth[i] = 0;
  const rows = {}; for (const i of ids) (rows[depth[i]] ||= []).push(i);
  // order each row by the mean position of its parents so feeders do not cross more than needed
  const pos = {}; Object.keys(rows).sort((a, b) => a - b).forEach((r) => { rows[r].sort((a, b) => { const pa = K.filter((k) => k.to === a).map((k) => pos[k.from] ?? 0), pb = K.filter((k) => k.to === b).map((k) => pos[k.from] ?? 0); const ma = pa.length ? pa.reduce((x, y) => x + y, 0) / pa.length : 0, mb = pb.length ? pb.reduce((x, y) => x + y, 0) / pb.length : 0; return ma - mb || (a < b ? -1 : 1); }); rows[r].forEach((i, k) => (pos[i] = k / Math.max(1, rows[r].length - 1))); });
  return { rows, depth };
}

/** Single-line diagram (power) with IEC symbols, or a flow schematic (other media) with ISO 14617 symbols. */
export function drawSLD(model, sh, area, docs) {
  const items = []; const P = pen(items, "E-SLD"); const medium = sh.medium || "power";
  const K = (model.data.connections || []).filter((k) => k.medium === medium && model.data.elements[k.from] && model.data.elements[k.to]);
  const ids = [...new Set(K.flatMap((k) => [k.from, k.to]))]; if (!ids.length) { P.text([area.x0 + 10, area.y1 - 20], `No ${medium} connections in the model (connect {from, to, medium}).`, TH.sub); return { items, nts: true, qa: null }; }
  const { rows } = layout(ids, K); const R = Object.keys(rows).map(Number).sort((a, b) => a - b); const maxN = Math.max(...R.map((r) => rows[r].length));
  const W = area.x1 - area.x0 - 60, H = area.y1 - area.y0 - 50; const dx = Math.min(130, W / Math.max(1, maxN)), dy = Math.min(110, H / Math.max(1, R.length)); const s = Math.max(3.2, Math.min(9, dx / 7, dy / 8));
  const top = area.y1 - 20 - Math.max(0, (H - dy * (R.length - 1)) / 2 - 20);
  const at = {}; for (const r of R) { const list = rows[r]; const x0 = area.x0 + 20 + (W - dx * (list.length - 1)) / 2; list.forEach((id, k) => (at[id] = [x0 + k * dx, top - r * dy])); }
  const power = medium === "power"; const ports = {};
  for (const id of ids) { const e = model.data.elements[id]; const c = at[id]; let top, bot;
    if (power) { const sym = symbolOf(e); if (sym === "load") { P.line([c[0], c[1] + s], [c[0], c[1] - s * 0.4], LW.secondary); P.poly([[c[0] - 1.6, c[1] - s * 0.4], [c[0] + 1.6, c[1] - s * 0.4], [c[0], c[1] - s * 0.4 - 3]], { w: 0, fill: COL.black }); top = [c[0], c[1] + s]; bot = [c[0], c[1] - s]; } else [top, bot] = iec(P, sym, c, s); }
    else { const k = pidOf(e); if (k === "box") P.rect(c[0] - s, c[1] - s * 0.7, c[0] + s, c[1] + s * 0.7, { w: LW.secondary }); else pid(P, k, c, s * 0.8); top = [c[0], c[1] + s]; bot = [c[0], c[1] - s]; }
    ports[id] = { top, bot }; const lab = labelOf(e); P.text([c[0] + s + 1.5, c[1] + 0.6], lab, s > 6 ? 3.5 : 2.5, { bold: true }); const sub = String(e.family || e.name || "").slice(0, 28); if (sub && sub !== lab) P.text([c[0] + s + 1.5, c[1] - 3.5], sub, s > 6 ? 2.5 : 1.8);
    const prm = { ...(model.data.families?.[e.family]?.parameters || {}), ...(e.params || {}) }; const rating = prm.rating || prm.Rating || prm.kVA && `${prm.kVA} kVA` || prm.Nameplate_kW && `${prm.Nameplate_kW} kW` || ""; if (rating) P.text([c[0] + s + 1.5, c[1] - 7], String(rating), 1.8); }
  // feeders: from the parent's outgoing port, through a busbar when a node feeds several, to the child's incoming port
  const out = {}; for (const k of K) (out[k.from] ||= []).push(k);
  for (const [from, list] of Object.entries(out)) { const a = ports[from].bot; const ys = a[1] - Math.min(8, dy * 0.22);
    if (list.length > 1) { const xs = list.map((k) => ports[k.to].top[0]).concat(a[0]); P.line([Math.min(...xs) - 3, ys], [Math.max(...xs) + 3, ys], power ? LW.heavy : LW.outline); P.line(a, [a[0], ys], LW.secondary); }
    for (const k of list) { const b = ports[k.to].top; const yb = list.length > 1 ? ys : (a[1] + b[1]) / 2; if (list.length === 1) { P.line(a, [a[0], yb], LW.secondary); P.line([a[0], yb], [b[0], yb], LW.secondary); }
      const mid = (yb + b[1]) / 2; if (power && symbolOf(model.data.elements[k.to]) !== "breaker" && b[1] < yb - 8) { P.line([b[0], yb], [b[0], mid + 2.2], LW.secondary); iec(P, "breaker", [b[0], mid], 2.2); P.line([b[0], mid - 2.2], b, LW.secondary); } else P.line([b[0], yb], b, LW.secondary);
      if (!power) { const m = [b[0], (yb + b[1]) / 2]; P.poly([[m[0] - 1.1, m[1] + 1], [m[0] + 1.1, m[1] + 1], [m[0], m[1] - 1.4]], { w: 0, fill: COL.black }); }
      if (k.rating || k.label) { const into = K.filter((q) => q.to === k.to); const j = into.indexOf(k); P.text([into.length > 1 ? ports[k.from].bot[0] + 2.5 : b[0] + 2.5, into.length > 1 ? (a[1] + yb) / 2 - j * 0 : mid + (power ? 4 : 1)], k.rating || k.label, s > 6 ? 2.2 : 1.8); } } }
  const title = sh.title || NAMES[medium] || `Schematic: ${medium}`;
  P.text([area.x0, area.y0 + 10], `${title}. Not to scale. ${power ? "Symbols IEC 60617 / IS 12032: protective devices shown on each outgoing feeder; ratings from the model connections." : "Symbols ISO 14617; arrows show flow."}`, 2.2);
  P.text([area.x0, area.y0 + 5], "Equipment ratings and protection settings are as held in the model; confirm against the approved electrical design and the discrimination study.", 1.8);
  return { items, nts: true, qa: null };
}

/** Riser diagram: levels as horizontal datums; pipe risers (vertical runs) and connected nodes placed at their level. */
export function drawRiser(model, sh, area, docs) {
  const items = []; const P = pen(items, "P-RISR"); const medium = sh.medium || null; const disc = sh.discipline || null;
  const ls = levelsSorted(model); const lines = pipeLines(model).filter((l) => (!disc || l.discipline === disc) && (!sh.system || l.line === sh.system));
  const risers = []; for (const l of lines) for (let i = 0; i < l.path.length - 1; i++) { const a = l.path[i], b = l.path[i + 1]; if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 150 && Math.abs(b[2] - a[2]) > 900) risers.push({ line: l.line, size: l.size, x: a[0], y: a[1], z0: Math.min(a[2], b[2]), z1: Math.max(a[2], b[2]), l }); }
  const K = medium ? (model.data.connections || []).filter((k) => k.medium === medium && model.data.elements[k.from] && model.data.elements[k.to]) : [];
  const nodes = [...new Set(K.flatMap((k) => [k.from, k.to]))].map((id) => model.data.elements[id]).filter((e) => bboxSolid(e));
  const zs = [...ls.map((l) => l.elevation), ...risers.flatMap((r) => [r.z0, r.z1])]; const zmin = Math.min(...zs), zmax = Math.max(...zs, zmin + 3000);
  const left = area.x0 + 40, right = area.x1 - 10, bot = area.y0 + 30, top = area.y1 - 16; const Y = (z) => bot + ((z - zmin) / (zmax - zmin || 1)) * (top - bot);
  for (const l of ls) { const y = Y(l.elevation); P.line([left - 4, y], [right, y], LW.thin, { dash: "center", col: COL.grey }); P.text([area.x0, y + 1], l.name, 2.5, { bold: true }); P.text([area.x0, y - 3], `${l.elevation >= 0 ? "+" : "−"}${(Math.abs(l.elevation) / 1000).toFixed(3)}`, 2); }
  // risers: one column per (line, x, y), sorted by line then plan position
  const cols = []; for (const r of risers) { let c = cols.find((q) => q.line === r.line && Math.hypot(q.x - r.x, q.y - r.y) < 300); if (!c) cols.push((c = { line: r.line, size: r.size, x: r.x, y: r.y, segs: [], l: r.l })); c.segs.push(r); }
  cols.sort((a, b) => a.line.localeCompare(b.line) || a.x - b.x || a.y - b.y); const nodeCols = nodes.length ? 1 : 0; const n = cols.length + nodeCols; const step = Math.min(60, (right - left - 20) / Math.max(1, n));
  cols.forEach((c, i) => { const x = left + 20 + i * step; const z0 = Math.min(...c.segs.map((s) => s.z0)), z1 = Math.max(...c.segs.map((s) => s.z1)); P.line([x, Y(z0)], [x, Y(z1)], LW.outline, { layer: "P-PIPE" });
    P.text([x, Y(z1) + 3], c.line, 2.2, { align: "middle", bold: true }); P.text([x, Y(z1) + 7.5], c.size, 1.8, { align: "middle" });
    // branches at each level: horizontal runs of the same line that start or end near the riser
    for (const l of ls) { const z = l.elevation; const br = lines.filter((q) => q.line === c.line || q.l === c.l).flatMap((q) => q.path.filter((p) => Math.abs(p[2] - z) < 1200 && Math.hypot(p[0] - c.x, p[1] - c.y) > 600 && Math.hypot(p[0] - c.x, p[1] - c.y) < 40000)); if (!br.length || z < z0 - 100 || z > z1 + 100) continue;
      const yb = Y(z) + 4; P.line([x, yb], [x + step * 0.55, yb], LW.secondary); P.poly([[x + step * 0.55, yb + 1], [x + step * 0.55 + 2, yb], [x + step * 0.55, yb - 1]], { w: 0, fill: COL.black }); P.text([x + 1.5, yb + 1.5], `to ${l.name}`, 1.8); } });
  // connection nodes (boards, pumps, risers of other media) at their level
  if (nodes.length) { const xN = left + 20 + cols.length * step; const at = {}; const perLevel = {}; for (const e of nodes) { const b = bboxSolid(e); const lv = levelOfZ(model, b.z0); const k = (perLevel[lv.id] ||= []).push(e) - 1; at[e.id] = [xN + k * 34, Y(lv.elevation) + 9]; }
    for (const k of K) { const a = at[k.from], b = at[k.to]; if (!a || !b) continue; P.polyline([[a[0], a[1] - 3], [a[0], (a[1] + b[1]) / 2], [b[0], (a[1] + b[1]) / 2], [b[0], b[1] + 3]], LW.secondary); if (k.rating) P.text([b[0] + 1.5, (a[1] + b[1]) / 2 + 1.5], k.rating, 1.8); }
    for (const e of nodes) { const c = at[e.id]; if (medium === "power") iec(P, symbolOf(e), c, 3); else P.rect(c[0] - 4, c[1] - 3, c[0] + 4, c[1] + 3, { w: LW.secondary }); P.text([c[0] + 5, c[1] - 0.6], labelOf(e), 2, { bold: true }); } }
  if (!cols.length && !nodes.length) P.text([left, (top + bot) / 2], "No vertical pipe runs or connections for this riser in the model.", TH.sub);
  P.text([area.x0, area.y0 + 10], `${sh.title || "Riser diagram"}. Not to scale vertically between levels; levels in metres. Branches show the level served; sizes from the model.`, 2.2);
  return { items, nts: true, qa: null };
}

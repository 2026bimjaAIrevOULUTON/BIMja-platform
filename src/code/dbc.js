// Code checking: Dubai Building Code 2021 rules that can be checked from the model. Every rule carries its clause,
// edition and the value checked; results say pass, fail or "cannot check" (data missing), never silently pass.
// Values are from the Dubai Building Code 2021 English edition (Dubai Municipality). Checks support the design
// team and the authority's own review; they are not an approval.
import { polygonArea } from "../author/geom.js";

const r1 = (n) => Math.round(n * 10) / 10, r2 = (n) => Math.round(n * 100) / 100;
export const EDITION = "Dubai Building Code 2021 (English edition)";

// space use from the room name (or usage), most specific first
const USES = [
  ["studio", /studio/i], ["housekeeper", /maid|housekeeper|helper/i], ["kitchen", /kitchen|pantry/i],
  ["bedroom", /bed ?room|bedroom|master|guest room/i], ["living", /living|lounge|family room|majlis|sitting/i],
  ["corridor", /corridor|passage|hall ?way|lobby corridor/i], ["toilet", /toilet|wc\b|bath|washroom|powder/i],
  ["office", /office|work ?space|meeting/i], ["retail", /retail|shop|store front/i], ["storage", /store|storage/i], ["parking", /parking|garage/i],
];
export const useOf = (name) => (USES.find(([, re]) => re.test(name || "")) || [null])[0];

// Table B.3 minimum areas (m²) and least dimensions (m); Table B.4 clear heights (m); Table B.5 corridor widths (m)
const AREA = { bedroom: [10.5, 3], living: [10.5, 3], studio: [21, 3], housekeeper: [4.5, 2.1], kitchen: [5.4, 1.8], office: [null, 2.4], retail: [null, 2.4] };
const HEIGHT = { bedroom: 2.7, living: 2.7, studio: 2.7, office: 2.5, retail: 2.5, corridor: 2.3, parking: 2.3, storage: 2.3, toilet: 2.3 };

/** Least width of a polygon (minimum over edge directions of the extent across them), in model units. */
export function leastWidth(pts) {
  let best = Infinity;
  for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; const dx = b[0] - a[0], dy = b[1] - a[1]; const L = Math.hypot(dx, dy); if (L < 1e-6) continue;
    const nx = -dy / L, ny = dx / L; let lo = Infinity, hi = -Infinity; for (const p of pts) { const d = p[0] * nx + p[1] * ny; lo = Math.min(lo, d); hi = Math.max(hi, d); } best = Math.min(best, hi - lo); }
  return best;
}

export const RULES = [
  { id: "DBC-B3-AREA", clause: "B.5.2, Table B.3", title: "Minimum room area", applies: "rooms (bedroom, living, studio, housekeeper's room, kitchen)" },
  { id: "DBC-B3-LEAST", clause: "B.5.2, Table B.3", title: "Minimum least dimension of a room", applies: "rooms (also offices and retail)" },
  { id: "DBC-B4-HEIGHT", clause: "B.5.3, Table B.4", title: "Minimum clear height", applies: "rooms" },
  { id: "DBC-B5-CORRIDOR", clause: "B.6.2.1, Table B.5", title: "Minimum corridor clear width", applies: "rooms named as corridors" },
  { id: "DBC-B7-DOOR", clause: "B.6.5.1, Table B.7", title: "Minimum door clear width (915 mm entry and exit, 815 mm toilets)", applies: "doors" },
  { id: "DBC-B6-STAIR", clause: "B.6.4.1.3, B.6.4.1.4", title: "Stair riser 100-180 mm, tread at least 280 mm, clear width at least 1,200 mm", applies: "stair families with riser, tread and width parameters" },
  { id: "DBC-B4-GUARD", clause: "B.4.2.5.2", title: "Guard at least 1,200 mm high where the drop is 760 mm or more", applies: "railing families with a height parameter" },
  { id: "DBC-C13-RAMP", clause: "C.5.9.1.1, Table C.13", title: "Accessible ramp gradient at most 8.33%", applies: "ramp families with rise and length (or slope) parameters" },
];

/**
 * Check the authored model. opts: { corridor_width_m (default 1.5, single-loaded office/residential common),
 * slab_mm (default 200, used for clear height from floor-to-floor), uses: {roomId: use} overrides }.
 */
export function checkDbc(model, { corridor_width_m = 1.5, slab_mm = 200, uses = {} } = {}) {
  const res = []; const push = (rule, el, status, required, found, note = "") => { const R = RULES.find((x) => x.id === rule); res.push({ rule, clause: R.clause, title: R.title, element: el?.id || null, name: el?.name || el?.mark || "", status, required, found, note }); };
  const els = model.elements; const levels = [...model.data.levels].sort((a, b) => a.elevation - b.elevation);
  const rooms = els.filter((e) => e.kind === "room");
  for (const r of rooms) {
    const use = uses[r.id] || r.usage || useOf(r.name); const A = Math.abs(polygonArea(r.boundary)) / 1e6; const lw = leastWidth(r.boundary) / 1000;
    if (!use) { push("DBC-B3-AREA", r, "cannot_check", "a space use", "none", `name "${r.name}" does not say the use: set it with uses {${r.id}: "bedroom"}`); continue; }
    const req = AREA[use];
    if (req?.[0] != null) push("DBC-B3-AREA", r, A + 1e-9 >= req[0] ? "pass" : "fail", `${req[0]} m² (${use})`, `${r2(A)} m²`);
    if (req?.[1] != null) push("DBC-B3-LEAST", r, lw + 1e-9 >= req[1] ? "pass" : "fail", `${req[1]} m (${use})`, `${r2(lw)} m`);
    if (use === "corridor") push("DBC-B5-CORRIDOR", r, lw + 1e-9 >= corridor_width_m ? "pass" : "fail", `${corridor_width_m} m`, `${r2(lw)} m`, "width taken as the room's least dimension; set corridor_width_m for the use (1.8 m double-loaded, 1.0 m within apartments)");
    const hReq = HEIGHT[use]; if (hReq) { const i = levels.findIndex((l) => l.id === r.level); const above = levels[i + 1];
      if (!above) push("DBC-B4-HEIGHT", r, "cannot_check", `${hReq} m`, "no level above", "add the level above (or a ceiling height) to check");
      else { const h = (above.elevation - levels[i].elevation - slab_mm) / 1000; push("DBC-B4-HEIGHT", r, h + 1e-9 >= hReq ? "pass" : "fail", `${hReq} m`, `${r2(h)} m`, `floor-to-floor less a ${slab_mm} mm slab; ceilings and bulkheads not modelled`); } }
  }
  // doors: clear width from the type; toilets need 815 mm, everything else 915 mm
  for (const d of els.filter((e) => e.kind === "door")) {
    let t = null; try { t = model.type("door", d.type); } catch { /* unknown type */ }
    const w = t?.width ?? t?.w ?? null; const wall = model.elements.find((e) => e.id === d.host);
    const sides = wall ? rooms.filter((r) => r.level === d.level && touches(r.boundary, wall)) : []; const toilet = sides.some((r) => useOf(r.name) === "toilet");
    // external (entry or exit) wall: every room touching it lies on the same side of its line
    const sideOf = (r) => { const c = r.boundary.reduce((a, p) => [a[0] + p[0] / r.boundary.length, a[1] + p[1] / r.boundary.length], [0, 0]); return Math.sign((wall.b[0] - wall.a[0]) * (c[1] - wall.a[1]) - (wall.b[1] - wall.a[1]) * (c[0] - wall.a[0])); };
    const entry = !wall || new Set(sides.map(sideOf)).size <= 1;
    if (!toilet && !entry) continue; // internal doors: Table B.7 values extracted cover entry, exit and toilet doors only
    const need = toilet ? 815 : 915;
    if (w == null) push("DBC-B7-DOOR", d, "cannot_check", `${need} mm`, "no width on the type"); else { const clear = (t.clear_width ?? w - 80); push("DBC-B7-DOOR", d, clear >= need ? "pass" : "fail", `${need} mm clear${toilet ? " (toilet)" : " (entry or exit)"}`, `${Math.round(clear)} mm${t.clear_width ? "" : ` (type width ${w} less 80 mm for frame and leaf)`}`); }
  }
  // stairs, guards, ramps from family parameters (families carry their own data)
  const fam = model.data.families || {}; // placed families keep their parameters on the family; instance values override
  const P = (e) => ({ ...(fam[e.family]?.parameters || {}), ...(e.parameters || {}), ...(e.params || {}) });
  for (const e of els) {
    const cls = String(e.ifc_class || e.ifcClass || ""); const p = P(e); const num = (...k) => { for (const x of k) if (Number.isFinite(+p[x])) return +p[x]; return null; };
    if (/IfcStair/.test(cls)) { const ri = num("riser", "riser_mm", "Riser"), tr = num("tread", "going", "tread_mm", "Tread", "Going"), wd = num("width", "clear_width", "Width");
      if (ri == null || tr == null || wd == null) push("DBC-B6-STAIR", e, "cannot_check", "riser, tread, width", "missing parameters", "add riser, tread and width (mm) to the stair family");
      else { const ok = ri >= 100 && ri <= 180 && tr >= 280 && wd >= 1200; push("DBC-B6-STAIR", e, ok ? "pass" : "fail", "riser 100-180, tread ≥ 280, width ≥ 1,200 mm", `riser ${ri}, tread ${tr}, width ${wd} mm`); } }
    if (/IfcRailing/.test(cls)) { const h = num("height", "Height", "guard_height"); const drop = num("drop", "drop_mm");
      if (drop != null && drop < 760) continue;
      if (h == null) push("DBC-B4-GUARD", e, "cannot_check", "1,200 mm", "no height parameter"); else push("DBC-B4-GUARD", e, h >= 1200 ? "pass" : "fail", "1,200 mm", `${h} mm`, drop == null ? "drop not given: assumed 760 mm or more" : ""); }
    if (/IfcRamp/.test(cls)) { const s = num("slope", "slope_percent") ?? (num("rise") != null && num("length") ? (100 * num("rise")) / num("length") : null);
      if (s == null) push("DBC-C13-RAMP", e, "cannot_check", "≤ 8.33%", "no slope (or rise and length)"); else push("DBC-C13-RAMP", e, s <= 8.33 + 1e-9 ? "pass" : "fail", "≤ 8.33%", `${r2(s)}%`); }
  }
  const sum = { pass: 0, fail: 0, cannot_check: 0 }; for (const x of res) sum[x.status]++;
  return { edition: EDITION, checked: res.length, ...sum, results: res, rules: RULES,
    note: "Checks the authored model against Dubai Building Code values that can be measured from it. It supports the design team's own review and is not an approval. UAE Fire and Life Safety Code egress rules are not included until their values come from a licensed copy of the current edition." };
}
function near_unused(boundary, model, d) {
  const w = model.elements.find((e) => e.id === d.host); if (!w) return false; const mid = [(w.a[0] + w.b[0]) / 2, (w.a[1] + w.b[1]) / 2];
  const xs = boundary.map((p) => p[0]), ys = boundary.map((p) => p[1]); const pad = 400;
  return mid[0] >= Math.min(...xs) - pad && mid[0] <= Math.max(...xs) + pad && mid[1] >= Math.min(...ys) - pad && mid[1] <= Math.max(...ys) + pad && touches(boundary, w);
}
function touches(boundary, w) { const seg = (p, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1]; const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1))); return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy); };
  return boundary.some((p) => seg(p, w.a, w.b) < 400); }

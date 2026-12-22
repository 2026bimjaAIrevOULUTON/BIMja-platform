// Two invented buildings made only of commands, for the tests of free-form solids: a leaning round tower (revolved
// shells cut by arches, columns in rings, a family placed on a lean) and a domed pavilion (extrusions, tapers, swept
// and moulded edges, arrays, a dome). Each has the stages that follow modelling: location, cost, programme, drawings.
import { newProject } from "../../src/author/model.js";

const ring = (r, n, phase = 0) => [...Array(n)].map((_, k) => { const a = phase + (2 * Math.PI * k) / n; return [Math.round(r * Math.cos(a)), Math.round(r * Math.sin(a))]; });
const rect = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
const turn = ([x, y], q) => [[x, y], [-y, x], [-x, -y], [y, -x]][q % 4]; // quarter turns
const cyl = (r, h) => [[0, 0], [r, 0], [r, h], [0, h]];
const tube = (ri, ro, h) => [[ri, 0], [ro, 0], [ro, h], [ri, h]];
const cmd = (name, args, as) => (as ? { name, as, args } : { name, args });
const stone = { material: "Stone", color: "#efe9dc" };

export const LEAN = { lean_deg: 4, lean_dir_deg: 270, pivot: [0, 0, 0] };
function tower() {
  const c = []; const rev = (name, ifc_class, profile, base, o = {}, as) => c.push(cmd("revolve", { name, ifc_class, center: [0, 0], profile, base, segments: 48, ...stone, ...LEAN, ...o }, as));
  const arches = (base, r, n, z, width, height, depth) => c.push(cmd("boolean", { base, op: "difference", tools: ring(r, n, Math.PI / n).map((p, k) => ({ shape: "opening", at: [...p, z], dir_deg: (360 * (k + 0.5)) / n + 90, width, height, depth, arch: "semi", ...LEAN })) }));
  rev("Stylobate", "IfcSlab", cyl(8600, 600), -600);
  rev("Base drum", "IfcWall", cyl(7700, 9000), 0, {}, "drum"); arches("$drum", 7700, 12, 400, 2600, 7000, 800);
  for (let s = 1; s <= 3; s++) { const z = 9000 + (s - 1) * 6500;
    rev(`Cornice ${s}`, "IfcSlab", cyl(8100, 450), z);
    rev(`Gallery wall ${s}`, "IfcWall", tube(5200, 6300, 6050), z + 450, {}, `gal${s}`); arches(`$gal${s}`, 5750, 4, z + 450, 1300, 3000, 1600);
    rev(`Arcade ${s}`, "IfcBeam", tube(7150, 7850, 1200), z + 5300, { segments: 60 }, `band${s}`); arches(`$band${s}`, 7500, 20, z + 5000, 1300, 1250, 1400);
    ring(7500, 20).forEach((p, k) => rev(`Column ${s}.${k + 1}`, "IfcColumn", [[0, 0], [260, 0], [230, 5600], [330, 5850], [330, 6050], [0, 6050]], z + 450, { center: p, segments: 10 })); }
  rev("Belfry", "IfcWall", [[4300, 0], [5300, 0], [5300, 5200], [5600, 5200], [5600, 5700], [4300, 5700]], 28950, {}, "belfry"); arches("$belfry", 4800, 6, 29800, 1600, 3200, 1600);
  rev("Belfry floor", "IfcSlab", cyl(4400, 450), 28500);
  c.push(cmd("family", { name: "Bell", ifc_class: "IfcBuildingElementProxy", material: "Bronze", color: "#b08d3c", parameters: { Mouth_mm: 1400 }, psets: { Pset_BIMja_Test: { Note: "Bronze" } },
    parts: [{ shape: "revolve", center: [0, 0], profile: [[0, 0], [700, 0], [480, 700], [260, 1350], [0, 1400]], segments: 24 }, { shape: "box", min: [-500, -120, 1400], max: [500, 120, 1650] }] }));
  ring(2600, 4).forEach((p, k) => c.push(cmd("place", { family: "Bell", at: [...p, 31000], rotation_deg: k * 90, mark: `BELL-${k + 1}`, ...LEAN })));
  return c;
}

function pavilion() {
  const c = []; const mass = (name, ifc_class, outline, base, height, o = {}, as) => c.push(cmd("mass", { name, ifc_class, outline, base, height, ...stone, ...o }, as));
  const P = 20000, S = 11000, ch = 3000; const edge = (z) => rect(-P, -P, P, P).map(([x, y]) => [x, y, z]);
  mass("Plinth", "IfcSlab", rect(-P, -P, P, P), 0, 3000, {}, "plinth");
  c.push(cmd("boolean", { base: "$plinth", op: "difference", tools: [0, 1, 2, 3].flatMap((q) => [-15000, -10000, -5000, 5000, 10000, 15000].map((x) => ({ shape: "opening", at: [...turn([x, -P], q), 500], dir_deg: 90 * q, width: 2200, height: 2000, depth: 900, arch: "mughal" }))) }));
  c.push(cmd("sweep", { name: "Plinth cornice", ifc_class: "IfcMember", profile: [[-200, 0], [350, 0], [350, 180], [-200, 300]], path: edge(2700), closed: true, ...stone }));
  c.push(cmd("moulding", { name: "Plinth foot", profile: "plinth", height: 400, path: edge(0), closed: true, ...stone }));
  mass("Steps", "IfcStair", rect(-3000, -P - 3000, 3000, -P), 0, 3000);
  mass("Hall", "IfcWall", [[-S + ch, -S], [S - ch, -S], [S, -S + ch], [S, S - ch], [S - ch, S], [-S + ch, S], [-S, S - ch], [-S, -S + ch]], 3000, 12000, {}, "hall");
  c.push(cmd("boolean", { base: "$hall", op: "difference", tools: [0, 1, 2, 3].flatMap((q) => [[0, 5000, 9500, 3000], [-6000, 2200, 4200, 1500], [6000, 2200, 4200, 1500]].map(([x, width, height, depth]) => ({ shape: "opening", at: [...turn([x, -S], q), 3000], dir_deg: 90 * q, width, height, depth, arch: "mughal" }))) }));
  c.push(cmd("mass", { name: "Fin", ifc_class: "IfcMember", outline: rect(-S - 400, -7000, -S, -6800), base: 3000, height: 11000, ...stone }, "fin")); c.push(cmd("array", { source: "$fin", count: 8, step: [0, 1900, 0] }));
  mass("Tapered drum", "IfcWall", ring(6500, 24), 15000, 3000, { top_scale: 0.9 });
  const dome = [[0, 0], [5600, 0], ...[...Array(12)].map((_, i) => { const a = ((i + 1) / 13) * (Math.PI / 2); return [Math.round(6000 * Math.cos(a)), Math.round(1200 + 6500 * Math.sin(a))]; }), [0, 7900]];
  c.push(cmd("revolve", { name: "Dome", ifc_class: "IfcRoof", center: [0, 0], profile: dome, base: 18000, segments: 48, ...stone }));
  for (const [k, p] of rect(-18000, -18000, 18000, 18000).entries()) for (const [part, prof, base] of [["shaft", [[0, 0], [1200, 0], [800, 15000], [0, 15000]], 3000], ["cap", [[0, 0], [1100, 0], [900, 1200], [0, 2200]], 18000]])
    c.push(cmd("revolve", { name: `Corner tower ${k + 1} ${part}`, ifc_class: part === "cap" ? "IfcRoof" : "IfcColumn", center: p, profile: prof, base, segments: 24, ...stone }));
  return c;
}

const R = (code, ifc_class, basis, unit, rate) => ({ code, description: `${ifc_class.slice(3)} (test rate)`, match: { ifc_class }, basis, unit, rate });
const rates = (...cs) => cs.map((x, i) => (x === "IfcBuildingElementProxy" ? R(`T-${i}`, x, "count", "no.", 1000) : R(`T-${i}`, x, "NetVolume", "m³", 100 * (i + 1))));
export const STUDIES = [
  { id: "tower", name: "Leaning round tower", credit: "Test study: an invented leaning round tower.", commands: tower(), plans: [{ title: "Ground plan", cut_z: 1200 }, { title: "Gallery plan", cut_z: 12000 }], program: ["2027-01-04", "2028-12-29"],
    site: { lat: 43.7, lon: 10.4, height_m: 3, timezone: 1, orient_deg: 0, label: "Test site" }, currency: "EUR", rates: rates("IfcWall", "IfcColumn", "IfcBeam", "IfcSlab", "IfcBuildingElementProxy") },
  { id: "pavilion", name: "Domed pavilion", credit: "Test study: an invented domed pavilion.", commands: pavilion(), plans: [{ title: "Plinth plan", cut_z: 1500 }, { title: "Hall plan", cut_z: 5000 }], program: ["2027-03-01", "2028-06-30"],
    site: { lat: 27.175, lon: 78.0421, height_m: 170, timezone: 5.5, orient_deg: 0, label: "Test site" }, currency: "INR", rates: rates("IfcWall", "IfcColumn", "IfcSlab", "IfcRoof", "IfcMember", "IfcStair", "IfcCovering") },
];
/** The study with a fresh project named after it, and the commands of its later stages. */
export function study(id) {
  const s = STUDIES.find((x) => x.id === id); const model = newProject(s.name); model.description = s.credit; model.drawing_plans = s.plans;
  return { ...s, project: { format: "bimja-project", version: 1, model, extra: {} }, stages: [{ name: "geolocate", args: { ...s.site } }, { name: "cost", args: { rates: s.rates, currency: s.currency, label: "Test rates" } },
    { name: "auto_sequence", args: { start: s.program[0], finish: s.program[1] } }, { name: "drawing_setup", args: { project_code: "TST", project_name: s.name } }, { name: "sheets_auto", args: {} }] };
}

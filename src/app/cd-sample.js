// A G+2 RC-frame building used to exercise the full construction documentation set: grids, footings, columns and
// beams with reinforcement params, masonry walls, typed doors and windows with LOIN fields, rooms with finishes,
// a dog-leg stair, ceiling fixtures, plumbing and drainage risers, chilled water with valves and pumps, and a power
// distribution with connections. Sample data for demos and tests, not a real project.
const X = [0, 4500, 9000, 13500], Y = [0, 6000, 12000], LV = ["L1", "L2", "L3"], EL = [0, 3000, 6000];
const sq = (cx, cy, w, h) => [[cx - w / 2, cy - h / 2], [cx + w / 2, cy - h / 2], [cx + w / 2, cy + h / 2], [cx - w / 2, cy + h / 2]];
const pipe = (r) => Array.from({ length: 8 }, (_, i) => [r * Math.cos((i * Math.PI) / 4), r * Math.sin((i * Math.PI) / 4)]);
const cmds = [];
const c = (name, args) => cmds.push({ name, args });

// grids
X.forEach((x, i) => c("grid", { name: String(i + 1), start: [x, -2000], end: [x, 14000] }));
Y.forEach((y, i) => c("grid", { name: "ABC"[i], start: [-2000, y], end: [15500, y] }));
// types with LOIN
c("type", { kind: "door", name: "Main entrance 1200x2100", width: 1200, height: 2100, operation: "DOUBLE_DOOR_SINGLE_SWING", material: "Teak flush shutter 40", frame: "Teak 100x63", finish: "PU lacquer", fireRating: "None", ironmongery: "Set A (lever, deadlock, closer)", glazing: "None", threshold: "Granite 20 thk" });
c("type", { kind: "door", name: "Room 900x2100", width: 900, height: 2100, operation: "SINGLE_SWING_LEFT", material: "BWP flush shutter 35", frame: "Sal 75x63", finish: "Laminate both faces", fireRating: "None", ironmongery: "Set B (lever, latch)", threshold: "Marble 15 thk" });
c("type", { kind: "door", name: "Toilet 750x2100", width: 750, height: 2100, operation: "SINGLE_SWING_RIGHT", material: "FRP shutter", frame: "WPC 75x50", finish: "Factory finish", fireRating: "None", ironmongery: "Set C (privacy lock)", threshold: "Granite 15, 12 mm drop" });
c("type", { kind: "door", name: "Stair fire door 1000x2100", width: 1000, height: 2100, operation: "SINGLE_SWING_LEFT", material: "Steel, mineral core", frame: "Pressed steel", finish: "Powder coat", fireRating: "120 min", ironmongery: "Set F (panic bar, closer)", glazing: "Vision panel, fire rated" });
c("type", { kind: "window", name: "W1 1800x1500", width: 1800, height: 1500, sill: 900, operation: "SLIDING", material: "Aluminium 3-track", frame: "Aluminium, powder coat", finish: "Powder coat RAL 7016", glazing: "6 mm clear toughened", ironmongery: "Crescent lock" });
c("type", { kind: "window", name: "V1 600x600", width: 600, height: 600, sill: 1800, operation: "TOP_HUNG", material: "Aluminium", frame: "Aluminium", finish: "Powder coat", glazing: "5 mm frosted" });
c("type", { kind: "wall", name: "Ext brick 230", thickness: 230, isExternal: true, layers: [{ material: "Cement plaster", thickness: 18 }, { material: "Brick", thickness: 200 }, { material: "Gypsum plaster", thickness: 12 }] });
c("type", { kind: "wall", name: "Int brick 115", thickness: 115, isExternal: false, layers: [{ material: "Plaster", thickness: 12 }, { material: "Brick", thickness: 91 }, { material: "Plaster", thickness: 12 }] });
c("type", { kind: "floor", name: "RCC 150 + tile", thickness: 150, finish: "Vitrified tile 600x600", layers: [{ material: "Vitrified tile", thickness: 10 }, { material: "Cement mortar bed", thickness: 40 }, { material: "RCC slab", thickness: 150 }, { material: "Plaster", thickness: 12 }] });
// walls on three floors (ground walls first so later levels get fresh ids)
for (const lv of ["L1", "L2"]) {
  c("walls", { points: [[0, 0], [13500, 0], [13500, 12000], [0, 12000]], closed: true, type: "Ext brick 230", level: lv });
  c("wall", { start: [4500, 0], end: [4500, 12000], type: "Int brick 115", level: lv });
  c("wall", { start: [9000, 0], end: [9000, 12000], type: "Int brick 115", level: lv });
  c("wall", { start: [0, 6000], end: [9000, 6000], type: "Int brick 115", level: lv });
  c("wall", { start: [9000, 9000], end: [13500, 9000], type: "Int brick 115", level: lv });
}
c("level", { name: "Level 3", elevation: 6000 }); c("level", { name: "Terrace", elevation: 9000 });
// levels may get ids that collide with existing ones; refer to them by name from here on
cmds.push({ name: "walls", args: { points: [[0, 0], [13500, 0], [13500, 12000], [0, 12000]], closed: true, type: "Ext brick 230", level: "Level 3" } });
for (const [a, b] of [[[4500, 0], [4500, 12000]], [[9000, 0], [9000, 12000]], [[0, 6000], [9000, 6000]], [[9000, 9000], [13500, 9000]]]) c("wall", { start: a, end: b, type: "Int brick 115", level: "Level 3" });
const LVN = ["Level 1", "Level 2", "Level 3"];
for (const lv of LVN) {
  c("door", { at: [2200, 0], type: lv === "Level 1" ? "Main entrance 1200x2100" : "Room 900x2100", level: lv });
  c("door", { at: [4500, 3000], type: "Room 900x2100", level: lv }); c("door", { at: [4500, 9000], type: "Room 900x2100", level: lv });
  c("door", { at: [7000, 6000], type: "Toilet 750x2100", level: lv }); c("door", { at: [9000, 4000], type: "Stair fire door 1000x2100", level: lv });
  for (const at of [[2200, 12000], [6700, 12000], [11200, 12000], [6700, 0], [0, 3000], [0, 9000], [13500, 10500]]) c("window", { at, type: "W1 1800x1500", level: lv });
  c("window", { at: [13500, 4500], type: "V1 600x600", level: lv });
  c("floor", { from_walls: true, level: lv, type: "RCC 150 + tile" });
}
c("roof", { level: "Terrace" });
const ROOMS = [["Living", [2200, 3000]], ["Bedroom 1", [2200, 9000]], ["Kitchen", [6700, 3000]], ["Bedroom 2", [6700, 9000]], ["Stair", [11200, 4500]], ["Toilet", [11200, 10500]]];
for (const lv of LVN) ROOMS.forEach(([n, at], i) => c("room", { name: n, number: `${LVN.indexOf(lv) + 1}${String(i + 1).padStart(2, "0")}`, at, level: lv }));
// structure: footings, plinth beams, columns per storey, floor beams
X.forEach((x, i) => Y.forEach((y, j) => {
  const edge = i === 0 || i === X.length - 1; const off = i === 0 ? 450 : i === X.length - 1 ? -450 : 0; // plot-line footings are eccentric
  c("mass", { outline: sq(x + off, y, edge ? 1500 : 2100, edge ? 2400 : 2100), height: 450, base: -1950, level: "Level 1", ifc_class: "IfcFooting", material: "RCC M25", name: `Footing ${i + 1}${"ABC"[j]}`, params: { mark: edge ? "F2" : "F1", mesh: edge ? "12 @ 125 B/W" : "12 @ 150 B/W", cover: 50, pcc: "75 PCC M10" } });
  for (let k = 0; k < 3; k++) c("mass", { outline: sq(x, y, 300, 450), height: 3000 + (k === 0 ? 1500 : 0), base: EL[k] - (k === 0 ? 1500 : 0) - 0, level: "Level 1", ifc_class: "IfcColumn", material: "RCC M25", name: `Column ${i + 1}${"ABC"[j]} ${LVN[k]}`, params: { mark: k < 2 ? "C1" : "C2", main: k < 2 ? "8-16" : "6-16", ties: "8 @ 100/150", cover: 40, grade: "M25" } });
}));
const beam = (a, b, top, mark, bars) => { const horiz = a[1] === b[1]; const w = 230; const o = horiz ? [[a[0], a[1] - w / 2], [b[0], b[1] - w / 2], [b[0], b[1] + w / 2], [a[0], a[1] + w / 2]] : [[a[0] - w / 2, a[1]], [a[0] + w / 2, a[1]], [b[0] + w / 2, b[1]], [b[0] - w / 2, b[1]]];
  c("mass", { outline: o, height: 450, base: top - 450, level: "Level 1", ifc_class: "IfcBeam", material: "RCC M25", name: `${mark} ${a.join(",")}`, params: { mark, ...bars, cover: 25 } }); };
for (const [top, mk, bars] of [[0, "PB1", { top: "2-12", bottom: "2-16", stirrups: "8 @ 150" }], [3000, "B1", { top: "2-16 + 1-12", bottom: "3-16", stirrups: "2L-8 @ 100/150" }], [6000, "B1", { top: "2-16 + 1-12", bottom: "3-16", stirrups: "2L-8 @ 100/150" }], [9000, "RB1", { top: "2-12", bottom: "2-16", stirrups: "2L-8 @ 150" }]]) {
  for (const y of Y) for (let i = 0; i + 1 < X.length; i++) beam([X[i] + 150, y], [X[i + 1] - 150, y], top, mk, bars);
  for (const x of X) for (let j = 0; j + 1 < Y.length; j++) beam([x, Y[j] + 225], [x, Y[j + 1] - 225], top, mk === "B1" ? "B2" : mk, bars);
}
// dog-leg stair between grids 3-4 / A-B, two flights per storey
for (let k = 0; k < 2; k++) { const z0 = EL[k]; const n = 9, g = 250, r = 3000 / 18;
  for (let s = 0; s < n; s++) c("mass", { outline: [[9700 + s * g, 600], [9700 + (s + 1) * g, 600], [9700 + (s + 1) * g, 1800], [9700 + s * g, 1800]], height: r * (s + 1), base: z0, level: "Level 1", ifc_class: "IfcStair", name: `Stair 1 flight ${2 * k + 1}`, ...(s === 0 && k === 0 ? { params: { risers: 18, going: 250, width: 1200, handrail: 900 } } : {}) });
  c("mass", { outline: [[9700 + n * g, 600], [13300, 600], [13300, 3200], [9700 + n * g, 3200]], height: 150, base: z0 + 1500 - 150, level: "Level 1", ifc_class: "IfcSlab", name: "Stair 1 landing" });
  for (let s = 0; s < n; s++) c("mass", { outline: [[9700 + (n - s - 1) * g, 2000], [9700 + (n - s) * g, 2000], [9700 + (n - s) * g, 3200], [9700 + (n - s - 1) * g, 3200]], height: 1500 + r * (s + 1), base: z0, level: "Level 1", ifc_class: "IfcStair", name: `Stair 1 flight ${2 * k + 2}` });
}
// ceiling fixtures and room finishes are set after the rooms exist
c("family", { name: "LED downlight 12W", ifc_class: "IfcBuildingElementProxy", parts: [{ shape: "box", min: [-75, -75, 0], max: [75, 75, 80] }] });
c("family", { name: "Supply air diffuser 600", ifc_class: "IfcBuildingElementProxy", parts: [{ shape: "box", min: [-300, -300, 0], max: [300, 300, 60] }] });
c("family", { name: "Smoke detector", ifc_class: "IfcBuildingElementProxy", parts: [{ shape: "box", min: [-50, -50, 0], max: [50, 50, 40] }] });
LVN.forEach((lv, k) => { for (const [x, y] of [[1500, 2000], [3000, 4000], [1500, 8000], [3000, 10000], [5800, 2000], [7600, 4000], [5800, 8000], [7600, 10000]]) c("place", { family: "LED downlight 12W", at: [x, y, EL[k] + 2700], level: "Level 1" });
  c("place", { family: "Supply air diffuser 600", at: [2250, 3000, EL[k] + 2700], level: "Level 1" }); c("place", { family: "Smoke detector", at: [6750, 9000, EL[k] + 2700], level: "Level 1" }); });
// plumbing: cold water riser with branches, soil stack, rainwater pipe
const P = (sys, path, r, disc = "P", cls = "IfcPipeSegment") => c("sweep", { profile: pipe(r), path, level: "Level 1", ifc_class: cls, system: sys, discipline: disc, name: `${sys} ${path.length} pts`, material: disc === "M" ? "Carbon steel ERW" : "CPVC" });
P("CW-01", [[12900, 11400, -600], [12900, 11400, 8400]], 30); for (let k = 0; k < 3; k++) P("CW-01", [[12900, 11400, EL[k] + 600], [10200, 11400, EL[k] + 600], [10200, 10200, EL[k] + 600]], 15);
P("SP-01", [[12600, 11700, -900], [12600, 11700, 9600]], 50); for (let k = 0; k < 3; k++) P("SP-01", [[10400, 10000, EL[k] - 300], [12600, 10000, EL[k] - 300], [12600, 11700, EL[k] - 350]], 50);
P("RWP-01", [[13300, 11800, 9100], [13300, 11800, 0], [13300, 13800, -300]], 50); P("RWP-02", [[200, 11800, 9100], [200, 11800, 0], [200, 13800, -300]], 50);
// chilled water to an AHU on the terrace, with valves and pumps
c("family", { name: "CHW pump 5.5 kW", ifc_class: "IfcPump", parts: [{ shape: "box", min: [-400, -250, 0], max: [400, 250, 600] }] });
c("family", { name: "Gate valve DN80", ifc_class: "IfcValve", parts: [{ shape: "box", min: [-120, -100, -100], max: [120, 100, 100] }] });
c("family", { name: "Air-cooled chiller 105 kW", ifc_class: "IfcChiller", parts: [{ shape: "box", min: [-1500, -1100, 0], max: [1500, 1100, 2200] }] });
c("family", { name: "AHU 4000 cfm", ifc_class: "IfcUnitaryEquipment", parts: [{ shape: "box", min: [-1200, -700, 0], max: [1200, 700, 1600] }] });
cmds.push({ name: "place", as: "ch", args: { family: "Air-cooled chiller 105 kW", at: [3000, 9000, 9300], level: "Level 1", mark: "CH-01" } });
cmds.push({ name: "place", as: "p1", args: { family: "CHW pump 5.5 kW", at: [6000, 9500, 9300], level: "Level 1", mark: "P-01" } });
cmds.push({ name: "place", as: "ahu", args: { family: "AHU 4000 cfm", at: [6800, 3000, 9300], level: "Level 1", mark: "AHU-01" } });
cmds.push({ name: "place", args: { family: "Gate valve DN80", at: [4900, 9500, 9800], level: "Level 1", mark: "V-01" } });
P("CHW-S-01", [[4500, 9500, 9800], [5600, 9500, 9800], [6400, 9500, 9800], [6400, 9500, 10400], [6400, 3800, 10400], [6400, 3800, 9900]], 45, "M"); P("CHW-R-01", [[7300, 3800, 9900], [7300, 3800, 10700], [7300, 10300, 10700], [3500, 10300, 10700], [3500, 10300, 10500]], 45, "M");
cmds.push({ name: "connect", args: { from: "$ch", to: "$p1", medium: "chw", rating: "DN80" } }); cmds.push({ name: "connect", args: { from: "$p1", to: "$ahu", medium: "chw", rating: "DN80, 4.5 l/s" } });
// power distribution
c("family", { name: "Transformer 250 kVA", ifc_class: "IfcTransformer", parts: [{ shape: "box", min: [-900, -700, 0], max: [900, 700, 1800] }] });
c("family", { name: "DG set 125 kVA", ifc_class: "IfcElectricGenerator", parts: [{ shape: "box", min: [-1500, -600, 0], max: [1500, 600, 1700] }] });
c("family", { name: "Main LT panel 400 A", ifc_class: "IfcElectricDistributionBoard", parts: [{ shape: "box", min: [-1000, -300, 0], max: [1000, 300, 2000] }] });
c("family", { name: "Floor DB 63 A TPN", ifc_class: "IfcElectricDistributionBoard", parts: [{ shape: "box", min: [-300, -100, 0], max: [300, 100, 600] }] });
cmds.push({ name: "place", as: "tx", args: { family: "Transformer 250 kVA", at: [-6000, 3000, 0], level: "Level 1", mark: "TX-01" } });
cmds.push({ name: "place", as: "dg", args: { family: "DG set 125 kVA", at: [-6000, 8000, 0], level: "Level 1", mark: "DG-01" } });
cmds.push({ name: "place", as: "mltp", args: { family: "Main LT panel 400 A", at: [11200, 7800, 0], level: "Level 1", mark: "MLTP-01" } });
LVN.forEach((lv, k) => cmds.push({ name: "place", as: `db${k}`, args: { family: "Floor DB 63 A TPN", at: [9300, 8600, EL[k] + 1200], level: "Level 1", mark: `DB-L${k + 1}` } }));
cmds.push({ name: "connect", args: { from: "$tx", to: "$mltp", medium: "power", rating: "3.5C×240 XLPE" } }); cmds.push({ name: "connect", args: { from: "$dg", to: "$mltp", medium: "power", rating: "3.5C×95 XLPE" } });
[0, 1, 2].forEach((k) => cmds.push({ name: "connect", args: { from: "$mltp", to: `$db${k}`, medium: "power", rating: "4C×16 XLPE, 63 A TPN MCB" } }));
export const CD_SAMPLE = cmds;
/** Room finishes and ceiling data, applied after the script (rooms get ids during the run). */
export const CD_FINISHES = { Living: ["Vitrified tile 600x600", "Tile 100", "Acrylic emulsion", "—", "Gypsum board false ceiling", 2700, "600x600"], "Bedroom 1": ["Laminated wood", "Wood 75", "Acrylic emulsion", "—", "POP punning + paint", 2850, null], Kitchen: ["Anti-skid tile", "Tile 100", "Ceramic tile to 600 above counter", "Tile 2100", "Moisture-resistant gypsum", 2700, null], "Bedroom 2": ["Laminated wood", "Wood 75", "Acrylic emulsion", "—", "POP punning + paint", 2850, null], Stair: ["Kota stone 25", "Kota 100", "Texture paint", "—", "Exposed RCC, painted", null, null], Toilet: ["Anti-skid ceramic 300x300", "—", "Ceramic tile full height", "Tile 2100", "Aluminium grid ceiling 600x600", 2400, "600x600"] };
export function applyFinishes(run, model) { for (const r of model.elements.filter((e) => e.kind === "room")) { const f = CD_FINISHES[r.name]; if (!f) continue; run("set", { id: r.id, floor_finish: f[0], skirting: f[1], wall_finish: f[2], dado: f[3], ceiling_finish: f[4], ...(f[5] ? { ceiling_height: f[5] } : {}), ...(f[6] ? { ceiling_grid: f[6] } : {}) }); } }

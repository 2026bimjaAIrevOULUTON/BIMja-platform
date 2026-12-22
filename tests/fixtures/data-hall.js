// A data hall for the tests of drafted sheets, federation and assets: one hall of six rack pods with its electrical
// and mechanical galleries, roof plant and yard, on a small fenced plot. Made up: sizes and makes are test data, not a
// design. Hall frame: u along the hall (site x, numbered grids every 7.3 m), v across it (site y, grids A–G), mm.

const AS_BUILT = "Assumed – not field-verified (LOD 500 field)";
const lod = (o) => ({ LOD: 400, AsBuiltStatus: AS_BUILT, ...o });
const box = (dx, dy, dz, x = 0, y = 0, z = 0) => ({ shape: "box", min: [x - dx / 2, y - dy / 2, z], max: [x + dx / 2, y + dy / 2, z + dz] });
const cyl = (r, h, x = 0, y = 0, z = 0) => ({ shape: "revolve", center: [x, y], profile: [[0, z], [r, z], [r, z + h], [0, z + h]] });
const ring = (r, n = 8) => Array.from({ length: n }, (_, k) => { const a = (k * 2 * Math.PI) / n + Math.PI / n; return [Math.round(r * Math.cos(a)), Math.round(r * Math.sin(a))]; });
const rect = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];

// ---------------------------------------------------------------- families (assumed vendors, see the study)
const FAMILIES = [
  { name: "NVL72 rack", ifc_class: "IfcFurniture", discipline: "E", layer: "E-WHITESPACE", color: "#2b2f36", material: "Steel",
    parameters: lod({ Manufacturer: "Example", Model: "To confirm", GPUs: 72, Nameplate_kW: 136, Liquid_kW: 116, Air_kW: 19.3 }),
    parts: [box(1200, 600, 60, 0, 0, 0), box(60, 60, 2236, -570, -270, 0), box(60, 60, 2236, 570, -270, 0), box(60, 60, 2236, -570, 270, 0), box(60, 60, 2236, 570, 270, 0),
      box(1080, 540, 820, 0, 0, 120), box(1080, 540, 300, 0, 0, 960), box(1080, 540, 820, 0, 0, 1280), box(1080, 540, 120, 0, 0, 2116),
      box(20, 560, 2100, -615, 0, 80), box(70, 70, 2050, 560, -200, 100), box(70, 70, 2050, 560, 200, 100), box(1200, 600, 40, 0, 0, 2236)] },
  { name: "Coolant distribution unit 2300 kW", ifc_class: "IfcHeatExchanger", discipline: "M", layer: "M-CDU", color: "#7fb4d9", material: "Steel",
    parameters: lod({ Manufacturer: "Example", Model: "To confirm", Capacity_kW: 2300, Approach_K: 4, Facility_class: "ASHRAE W45" }),
    parts: [box(1200, 1200, 2400), box(400, 20, 500, 0, -610, 1500), cyl(120, 300, -350, 0, 2400), cyl(120, 300, 350, 0, 2400), cyl(80, 300, -350, 400, 2400), cyl(80, 300, 350, 400, 2400)] },
  { name: "Pre-action valve set DN150", ifc_class: "IfcValve", discipline: "F", layer: "F-SPRINKLER", color: "#c8102e", material: "Ductile iron",
    parameters: lod({ Manufacturer: "Example", Model: "To confirm" }), parts: [box(1600, 1200, 1800)] },
  { name: "Network rack 14 kW", ifc_class: "IfcFurniture", discipline: "E", layer: "E-WHITESPACE", color: "#3b4048", material: "Steel",
    parameters: lod({ Manufacturer: "Example", Model: "To confirm", Nameplate_kW: 14, Feed: "2N from busways A/C or B/D" }), parts: [box(1200, 600, 2286)] },
  { name: "Adiabatic dry cooler 1.4 MW", ifc_class: "IfcCoolingTower", discipline: "M", layer: "M-HEATREJECTION", color: "#9aa7b4", material: "Galvanised steel",
    parameters: lod({ Manufacturer: "Example", Model: "To confirm", Capacity_kW: 1400, Facility_water: "36/46 °C", Note: "Capacity at 42 °C DB / 24 °C WB to be confirmed by the vendor" }),
    parts: [box(2400, 11000, 400), box(300, 10600, 1800, -900, 0, 400), box(300, 10600, 1800, 900, 0, 400), box(2400, 11000, 120, 0, 0, 2200),
      ...[-4100, -1400, 1400, 4100].map((y) => cyl(900, 450, 0, y, 2320))] },
  { name: "Air-cooled free-cooling chiller 1500 kW", ifc_class: "IfcChiller", discipline: "M", layer: "M-PLANT", color: "#8fb8cf", material: "Steel",
    parameters: lod({ Manufacturer: "Example", Model: "To confirm", Cooling_kW: 1500, CHW: "23/33 °C" }),
    parts: [box(2400, 11000, 2500), ...[-4000, -1350, 1350, 4000].map((y) => cyl(900, 250, 0, y, 2500))] },
  { name: "Fan wall 450 kW", ifc_class: "IfcUnitaryEquipment", discipline: "M", layer: "M-AIR", color: "#a8c5da", material: "Steel",
    parameters: lod({ Manufacturer: "Example", Model: "To confirm", Cooling_kW: 450, Supply_air_C: 28 }), parts: [box(5000, 2000, 4000)] },
  { name: "FWS pump 160 L/s", ifc_class: "IfcPump", discipline: "M", layer: "M-PUMP", color: "#5a7fa8", material: "Cast iron",
    parameters: lod({ Manufacturer: "Example", Model: "To confirm", Flow_Ls: 160 }), parts: [box(1100, 2600, 1400)] },
  { name: "CHW pump 82 L/s", ifc_class: "IfcPump", discipline: "M", layer: "M-PUMP", color: "#5a9fb8", material: "Cast iron",
    parameters: lod({ Manufacturer: "Example", Model: "To confirm", Flow_Ls: 82 }), parts: [box(900, 2000, 1200)] },
  { name: "Buffer tank 100 m³", ifc_class: "IfcTank", discipline: "M", layer: "M-PLANT", color: "#9fb4c4", material: "Steel", parameters: lod({ Capacity_m3: 100, Fluid: "Facility water", Purpose: "5 min ride-through" }), parts: [cyl(2700, 4500)] },
  { name: "Buffer tank 25 m³", ifc_class: "IfcTank", discipline: "M", layer: "M-PLANT", color: "#9fb4c4", material: "Steel", parameters: lod({ Capacity_m3: 25, Fluid: "Chilled water" }), parts: [cyl(1600, 3200)] },
  { name: "Transformer 2500 kVA", ifc_class: "IfcTransformer", discipline: "E", layer: "E-POWERBLOCK", color: "#f2c27a", material: "Steel",
    parameters: lod({ Manufacturer: "Example", Model: "To confirm", Rating_kVA: 2500, Impedance_pct: 6 }), parts: [box(2400, 2600, 2400), box(2200, 600, 500, 0, 600, 2400)] },
  { name: "UPS 2000 kVA lithium-ion", ifc_class: "IfcElectricFlowStorageDevice", discipline: "E", layer: "E-POWERBLOCK", color: "#d9a54a", material: "Steel",
    parameters: lod({ Manufacturer: "Example", Model: "To confirm", Rating_kVA: 2000 }), parts: [box(1200, 4800, 2000)] },
  { name: "UPS 1000 kVA lithium-ion", ifc_class: "IfcElectricFlowStorageDevice", discipline: "E", layer: "E-POWERBLOCK", color: "#d9a54a", material: "Steel",
    parameters: lod({ Manufacturer: "Example", Model: "To confirm", Rating_kVA: 1000 }), parts: [box(1200, 3600, 2000)] },
  { name: "Li-ion battery cabinets", ifc_class: "IfcElectricFlowStorageDevice", discipline: "E", layer: "E-POWERBLOCK", color: "#c98f3a", material: "Steel",
    parameters: lod({ Manufacturer: "Example", Model: "To confirm", Runtime_min: 5 }), parts: [box(600, 5400, 2000)] },
  { name: "LV main switchboard 4000 A", ifc_class: "IfcElectricDistributionBoard", discipline: "E", layer: "E-POWERBLOCK", color: "#e8b86a", material: "Steel",
    parameters: lod({ Manufacturer: "Example", Model: "To confirm", Rating_A: 4000, Fault_kA: 65 }), parts: [box(1200, 6400, 2200)] },
  { name: "Output board 3200 A", ifc_class: "IfcElectricDistributionBoard", discipline: "E", layer: "E-POWERBLOCK", color: "#e8b86a", material: "Steel",
    parameters: lod({ Manufacturer: "Example", Model: "To confirm", Rating_A: 3200 }), parts: [box(1200, 3200, 2200)] },
  { name: "33 kV switchboard", ifc_class: "IfcElectricDistributionBoard", discipline: "E", layer: "E-MV", color: "#e0a040", material: "Steel",
    parameters: lod({ Manufacturer: "Example", Model: "To confirm", Panels: 24 }), parts: [box(16000, 1600, 2400)] },
  { name: "Containerised generator 2500 kVA", ifc_class: "IfcElectricGenerator", discipline: "E", layer: "E-GENERATOR", color: "#c4c9cf", material: "Steel",
    parameters: lod({ Manufacturer: "Example", Model: "To confirm", Rating_kVA: 2500, Emissions: "CPCB IV+", Belly_tank_m3: 12 }),
    parts: [box(2900, 12200, 600), box(2900, 12200, 2900, 0, 0, 600), box(2300, 2200, 900, 0, 4800, 3500), cyl(250, 2600, 0, -4500, 3500)] },
  { name: "Grid transformer 63 MVA", ifc_class: "IfcTransformer", discipline: "E", layer: "E-HV", color: "#8d9aa6", material: "Steel",
    parameters: lod({ Manufacturer: "Example", Model: "To confirm", Rating_MVA: 63 }),
    parts: [box(7000, 4000, 4500), box(1200, 4000, 3800, -4400, 0, 300), box(1200, 4000, 3800, 4400, 0, 300), box(5000, 1000, 1000, 0, -1500, 5200),
      ...[-1500, 0, 1500].map((x) => cyl(220, 2600, x, 800, 4500))] },
  { name: "Butterfly valve DN200", ifc_class: "IfcValve", discipline: "M", layer: "M-VALVE", color: "#24486e", material: "Ductile iron",
    parameters: lod({ Manufacturer: "Example", Model: "To confirm", DN: 200, PN: 16 }), parts: [box(300, 300, 300), cyl(60, 250, 0, 0, 300)] },
  { name: "Tree, native", ifc_class: "IfcGeographicElement", discipline: "L", layer: "L-PLANT", color: "#4f7f3a", material: "Vegetation",
    parameters: { Species: "Neem / Pongamia (to confirm)" }, parts: [cyl(180, 2500), { shape: "revolve", center: [0, 0], profile: [[0, 2000], [2600, 3400], [2200, 5200], [0, 6600]] }] },
];

// ---------------------------------------------------------------- helpers that emit commands
function build() {
  const NP = 6, NB = NP / 2, NG = NP + 6, DCG = 4, NFWS = 3, EXITS = [5, 8], FWR = 230, CHR = 140;
  const c = []; const fam = (f) => c.push({ name: "family", args: f });
  // every solid carries a type for COBie and IFC (IfcXType): given, or material and class (e.g. "Concrete wall")
  const typeOf = (ifc_class, material) => `${material} ${ifc_class.replace(/^Ifc/, "").replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase()}`;
  const mass = (name, outline, base, height, ifc_class, discipline, layer, color, extra = {}, owner) => c.push({ name: "mass", owner, args: { name, outline, base, height, ifc_class, discipline, layer, color, material: extra.material || "Concrete", type_name: typeOf(ifc_class, extra.material || "Concrete"), ...extra, ...(ifc_class === "IfcWall" ? { params: { IsExternal: true, LoadBearing: false, ...(extra.params || {}) } } : {}) } });
  const place = (family, x, y, z, mark, owner, rot = 0, extra = {}) => c.push({ name: "place", owner, as: mark.replace(/[^\w]/g, "_"), args: { family, at: [x, y, z], mark, ...(rot ? { rotation_deg: rot } : {}), ...extra } });
  const sweep = (name, system, profile, path, ifc_class, discipline, layer, color, owner, material = "Steel") => { const xs = profile.map((p) => p[0]), ys = profile.map((p) => p[1]);
    const w = Math.max(...xs) - Math.min(...xs), h = Math.max(...ys) - Math.min(...ys);
    const type_name = ifc_class === "IfcPipeSegment" ? `${material} pipe OD ${Math.round(w)} mm` : ifc_class === "IfcCableCarrierSegment" ? `Cable ladder ${Math.round(w)} x ${Math.round(h)}` : `${typeOf(ifc_class, material)} ${Math.round(w)} x ${Math.round(h)}`;
    c.push({ name: "sweep", owner, args: { name, ...(system ? { system } : {}), profile, path, ifc_class, discipline, layer, color, material, type_name } }); };
  const pipe = (name, system, r, path, discipline, layer, color, owner) => sweep(name, system, ring(r), path, "IfcPipeSegment", discipline, layer, color, owner);
  const connect = (from, to, medium, rating, label) => c.push({ name: "connect", args: { from: `$${from.replace(/[^\w]/g, "_")}`, to: `$${to.replace(/[^\w]/g, "_")}`, medium, ...(rating ? { rating } : {}), ...(label ? { label } : {}) } });
  FAMILIES.forEach(fam);

  // ---- civil: plot, roads, kerbs, fence, landscape
  const W = 200000, H = 200000;
  mass("Site hardstanding and fill", rect(0, 0, W, H), -600, 450, "IfcSlab", "C", "C-EARTHWORKS", "#cbbf9f", { material: "Compacted murrum" }, "civil_engineer");
  const road = (name, x0, y0, x1, y1) => { mass(name, rect(x0, y0, x1, y1), -150, 150, "IfcSlab", "C", "C-ROAD", "#55585c", { material: "Asphalt" }, "civil_engineer");
    const kerb = (p) => sweep(`${name} kerb`, "", [[-75, 0], [75, 0], [75, 150], [-75, 150]], p, "IfcBuildingElementProxy", "C", "C-KERB", "#bdbdbd", "civil_engineer", "Concrete");
    if (x1 - x0 > y1 - y0) { kerb([[x0, y0, 0], [x1, y0, 0]]); kerb([[x0, y1, 0], [x1, y1, 0]]); } else { kerb([[x0, y0, 0], [x0, y1, 0]]); kerb([[x1, y0, 0], [x1, y1, 0]]); } };
  road("Access road", 10000, 10000, 190000, 18000);
  const fence = (p) => sweep("Boundary fence 3 m", "", [[-40, 0], [40, 0], [40, 3000], [-40, 3000]], p, "IfcRailing", "C", "C-FENCE", "#6b6b6b", "civil_engineer");
  fence([[0, 0, 0], [W, 0, 0], [W, H, 0], [0, H, 0], [0, 40000, 0]]);
  for (let i = 0; i < 5; i++) place("Tree, native", 30000 + i * 30000, 4000, 0, `TR-0${i + 1}`, "landscape_architect");
  pipe("Storm drain trunk", "SW-01", 450, [[20000, 24000, -1200], [180000, 24000, -1500]], "P", "P-STORM", "#4d7a96", "drainage_engineer");

  // ---- medium voltage supply: the grid transformers and the main switchboard
  for (let i = 0; i < 2; i++) place("Grid transformer 63 MVA", 160000 + i * 16000, 180000, 0, `TX-${i + 1}`, "power_distribution_engineer");
  place("33 kV switchboard", 168000, 168000, 0, "MSB-33", "power_distribution_engineer");
  for (let i = 0; i < 2; i++) connect(`TX-${i + 1}`, "MSB-33", "power", "63 MVA");

  // ---- the hall: two rows per pod around a contained hot aisle; three power blocks of four lines (4 make 3)
  c.push({ name: "type", owner: "architect", args: { kind: "wall", name: "Precast 300", thickness: 300, isExternal: true, loadBearing: false, material: "Insulated precast concrete" } });
  c.push({ name: "type", owner: "fire_engineer", args: { kind: "wall", name: "Fire wall 300 EI120", thickness: 300, isExternal: false, loadBearing: false, fireRating: "EI 120", material: "Precast concrete" } });
  c.push({ name: "type", owner: "fire_engineer", args: { kind: "wall", name: "Blockwork 200 EI120", thickness: 200, isExternal: false, loadBearing: false, fireRating: "EI 120", material: "Concrete blockwork" } });
  c.push({ name: "type", owner: "architect", args: { kind: "door", name: "Double 1800x2400", width: 1800, height: 2400, fireRating: "None", operation: "DOUBLE_DOOR_SINGLE_SWING", material: "Steel" } });
  c.push({ name: "type", owner: "fire_engineer", args: { kind: "door", name: "Fire door double 1800x2400", width: 1800, height: 2400, fireRating: "120 min", operation: "DOUBLE_DOOR_SINGLE_SWING", material: "Steel" } });
  c.push({ name: "type", owner: "fire_engineer", args: { kind: "door", name: "Fire door 1200x2400", width: 1200, height: 2400, fireRating: "120 min", operation: "SINGLE_SWING_LEFT", material: "Steel" } });
  c.push({ name: "type", owner: "architect", args: { kind: "door", name: "Equipment door 2400x3000", width: 2400, height: 3000, fireRating: "120 min", operation: "DOUBLE_DOOR_SINGLE_SWING", material: "Steel" } });
  c.push({ name: "type", owner: "architect", args: { kind: "door", name: "Roller shutter 3000x3600", width: 3000, height: 3600, fireRating: "None", operation: "ROLLINGUP", material: "Steel" } });
  hall({ k: "A", ox: 50000, oy: 80000 });
  function hall({ k, ox, oy }) {
    const X = (u) => ox + u, Y = (v) => oy + v, P2 = (u, v) => [X(u), Y(v)], R = (u0, v0, u1, v1) => rect(X(u0), Y(v0), X(u1), Y(v1));
    const L = (NG - 1) * 7300, D = 55600, MID = L / 2, PIT = 7300, HT = 10500, ROOF = 9000;
    const A = "architect", S = "structural_engineer", EE = "power_distribution_engineer", EL = "electrical_engineer", PC = "process_cooling_engineer", HV = "hvac_consultant", WS = "it_whitespace_designer";
    const gU = (n) => (n - 1) * PIT; const yk = (p) => 14600 + PIT * p; // grid n; pod p (1–NP) hot-aisle centreline, on grid p + 3
    const NE = gU(NP + 4), BH = NE + 4000, LRE = 18250 + PIT * NP, RFW = gU(3 + DCG) + 3650; // north hall end, back-of-house corridor, end of the line rooms, roof riser
    const z2 = (n) => String(n).padStart(2, "0");
    // zones: the hall with its yards, and the two halves its 1:100 plans are split into (matchline in the cold aisle between pods 7 and 8)
    c.push({ name: "zone", owner: "planner", args: { name: `Hall ${k}`, code: `H${k}`, outline: R(-26000, -55000, L + 3300, 72000) } });
    c.push({ name: "zone", owner: "planner", args: { name: `Hall ${k} part 1 (grids 1–${NG / 2})`, code: `H${k}1`, parent: `H${k}`, outline: R(-3000, -3000, MID, 58600) } });
    c.push({ name: "zone", owner: "planner", args: { name: `Hall ${k} part 2 (grids ${NG / 2 + 1}–${NG})`, code: `H${k}2`, parent: `H${k}`, outline: R(MID, -3000, L + 3000, 58600) } });
    c.push({ name: "zone", owner: "planner", args: { name: `Hall ${k} yards`, code: `H${k}Y`, parent: `H${k}`, outline: R(-26000, -55000, L + 3300, 0) } });
    // structure: slab on grade, roof deck at +9.00, columns on the numbered grids at lines A, C, E, F, G
    mass(`Hall ${k} ground slab`, R(-150, -150, L + 150, D + 150), -300, 300, "IfcSlab", "S", "S-SLAB", "#c9c6bf", {}, S);
    mass(`Hall ${k} roof deck`, R(-150, -150, L + 150, D + 150), ROOF, 300, "IfcSlab", "S", "S-SLAB", "#c9c6bf", {}, S);
    for (let n = 1; n <= NG; n++) c.push({ name: "grid", owner: S, args: { name: String(n), zone: `H${k}`, start: P2(gU(n), -3000), end: P2(gU(n), D + 3000) } });
    const LET = [["A", 0], ["B", 10000], ["C", 20000], ["D", 26000], ["E", 29000], ["F", 43600], ["G", D]];
    for (const [n, v] of LET) c.push({ name: "grid", owner: S, args: { name: n, zone: `H${k}`, start: P2(-3000, v), end: P2(L + 3000, v) } });
    for (let n = 1; n <= NG; n++) for (const v of [0, 20000, 29000, 43600, D]) { const u = gU(n); mass(`Hall ${k} column ${n}/${LET.find((q) => q[1] === v)[0]}`, R(u - 250, v - 250, u + 250, v + 250), 0, ROOF, "IfcColumn", "S", "S-COLUMN", "#b7b2a8", { material: "Steel" }, S); }
    // walls (centrelines on the grids); long walls break at the matchline so each sheet part holds whole walls
    let wn = 0; const wall = (name, a, b, type = "Fire wall 300 EI120", as = null) => { const id = as || `W${++wn}`; c.push({ name: "wall", owner: /Fire|Block/.test(type) ? "fire_engineer" : A, as: `${k}_${id}`, args: { name: `Hall ${k} ${name}`, start: P2(...a), end: P2(...b), type, height: HT } }); return id; };
    let dn = 0; const door = (w, offset, type) => c.push({ name: "door", owner: A, args: { wall: `$${k}_${w}`, offset, type, mark: `${k}-D${String(++dn).padStart(3, "0")}` } });
    const room = (name, number, u0, v0, u1, v1) => c.push({ name: "room", owner: A, args: { name, number, boundary: R(u0, v0, u1, v1) } });
    const ext = "Precast 300";
    const WS1 = wall("south facade 1", [0, 0], [MID, 0], ext, "WS1"), WS2 = wall("south facade 2", [MID, 0], [L, 0], ext, "WS2");
    const WN1 = wall("north facade 1", [0, D], [MID, D], ext, "WN1"), WN2 = wall("north facade 2", [MID, D], [L, D], ext, "WN2");
    wall("west facade", [0, 0], [0, D], ext, "WW"); wall("east facade", [L, 0], [L, D], ext, "WE");
    // south service block (grids 1–3): mechanical switchrooms, fire and water, pump room; south corridor
    wall("south corridor", [11600, 0], [11600, D], "Fire wall 300 EI120", "SC");
    for (const v of [14500, 29000, 43600]) wall(`south block divider ${v / 1000}`, [0, v], [11600, v], "Blockwork 200 EI120");
    wall("hall end south, gallery E", [14600, 0], [14600, 29000], "Fire wall 300 EI120", "S1"); wall("hall end south", [14600, 29000], [14600, 43600], "Fire wall 300 EI120", "SH"); wall("hall end south, gallery M", [14600, 43600], [14600, D], "Fire wall 300 EI120", "SM");
    // north back-of-house block (grids 18–20)
    wall("hall end north, gallery E", [NE, 0], [NE, 29000], "Fire wall 300 EI120", "N1"); wall("hall end north", [NE, 29000], [NE, 43600], "Fire wall 300 EI120", "NH"); wall("hall end north, gallery M", [NE, 43600], [NE, D], "Fire wall 300 EI120", "NM");
    wall("back-of-house corridor", [BH, 0], [BH, D], "Blockwork 200 EI120", "BC");
    for (const v of [7300, 14600, 22000, 37000]) wall(`north block divider ${v / 1000}`, [BH, v], [L, v], "Blockwork 200 EI120");
    // electrical gallery: corridor and hall wall, 28 line rooms (3.65 m slots) with their battery rooms
    wall("data hall, gallery side 1", [14600, 29000], [MID, 29000], "Fire wall 300 EI120", "EH1"); wall("data hall, gallery side 2", [MID, 29000], [NE, 29000], "Fire wall 300 EI120", "EH2");
    wall("gallery corridor 1", [14600, 26000], [MID, 26000], "Blockwork 200 EI120", "EC1"); wall("gallery corridor 2", [MID, 26000], [NE, 26000], "Blockwork 200 EI120", "EC2");
    for (let j = 0; j <= 4 * NB; j++) { const u = 18250 + 3650 * j; wall(`line room wall ${j}`, [u, 0], [u, 26000], "Blockwork 200 EI120"); }
    // mechanical gallery wall: 2.3 m panels on the grid lines between the fan walls; exit passages at grids 6, 10, 14
    for (let n = 3; n <= NP + 4; n++) { const u = gU(n); const id = wall(`mechanical gallery panel ${n}`, [Math.max(14600, u - 1150), 43600], [Math.min(NE, u + 1150), 43600], "Fire wall 300 EI120", `MP${n}`);
      if (EXITS.includes(n)) door(id, 1150, "Fire door 1200x2400"); }
    for (const n of EXITS) { const u = gU(n); wall(`exit passage ${n} west`, [u - 1300, 43600], [u - 1300, D], "Blockwork 200 EI120"); wall(`exit passage ${n} east`, [u + 1300, 43600], [u + 1300, D], "Blockwork 200 EI120"); // 2.4 m clear; the pod's TCS headers run overhead
      door(u < MID ? WN1 : WN2, u < MID ? u : u - MID, "Fire door 1200x2400"); }
    // rooms
    room("Mech switchroom MA", `${k}.01`, 150, 150, 11450, 14400); room("Mech switchroom MB", `${k}.02`, 150, 14600, 11450, 28900); room("Fire and water services", `${k}.03`, 150, 29100, 11450, 43500); room("FWS and CHW pumps", `${k}.04`, 150, 43700, 11450, D - 150);
    room("South corridor", `${k}.05`, 11750, 150, 14450, D - 150); room("Data hall", `${k}.10`, 14750, 29150, NE - 150, 43450); room("Gallery corridor", `${k}.13`, 14750, 26100, NE - 150, 28850);
    room("Mechanical gallery", `${k}.20`, 14750, 43750, NE - 150, D - 150);
    room("Back-of-house corridor", `${k}.30`, NE + 150, 150, BH - 100, D - 150); room("MMR A", `${k}.31`, BH + 100, 150, L - 150, 7200); room("MMR B", `${k}.32`, BH + 100, 7400, L - 150, 14500);
    room("NOC and security", `${k}.33`, BH + 100, 14700, L - 150, 21900); room("Receiving and dock", `${k}.34`, BH + 100, 22100, L - 150, 36900); room("Staging and unpack", `${k}.35`, BH + 100, 37100, L - 150, D - 150);
    room("Gallery stair", `${k}.11`, 14750, 150, 18150, 25900); room("Gallery spare", `${k}.12`, LRE + 100, 150, NE - 150, 25900);
    // doors: exits, equipment route, dock
    door(WS1, 13100, "Double 1800x2400"); door(WN1, 13100, "Double 1800x2400"); door(WS2, NE + 2000 - MID, "Double 1800x2400"); door(WN2, NE + 2000 - MID, "Double 1800x2400");
    door("SH", 2000, "Fire door 1200x2400"); door("SH", 12600, "Fire door 1200x2400");            // data hall exits to the south corridor
    door("NH", 2075, "Equipment door 2400x3000"); door("NH", 12525, "Equipment door 2400x3000"); // equipment route from receiving, at both end zones
    door("S1", 27500, "Fire door 1200x2400"); door("N1", 27500, "Fire door 1200x2400"); door("SM", 4500, "Fire door 1200x2400"); door("NM", 4500, "Fire door 1200x2400");
    for (const v of [7250, 21750, 36300, 49600]) door("SC", v, "Double 1800x2400");
    for (const v of [3650, 10950, 18300, 29500, 46300]) door("BC", v, "Double 1800x2400");
    door("WE", 25000, "Roller shutter 3000x3600"); door("WE", 32000, "Roller shutter 3000x3600");

    // ---- electrical: 7 blocks × lines A–D (4N/3). Line room: MSB, UPS, output board along the west wall, battery room at the inboard end
    const SRC = ["A", "B", "C", "D"];
    for (let b = 1; b <= NB; b++) SRC.forEach((s, si) => { const s0 = 18250 + 3650 * (4 * (b - 1) + si), id = `L${b}${s}`, uc = s0 + 1825;
      room("Line room", id, s0 + 100, 100, s0 + 3550, 19900); room("Battery", `${id}.B`, s0 + 100, 20100, s0 + 2150, 25900);
      const bw = wall(`battery room ${id}`, [s0, 20000], [s0 + 2250, 20000], "Blockwork 200 EI120"); const bs = wall(`battery room ${id} side`, [s0 + 2250, 20000], [s0 + 2250, 26000], "Blockwork 200 EI120");
      door(bs, 3000, "Fire door 1200x2400"); door(s0 + 2450 < MID ? WS1 : WS2, s0 + 2450 < MID ? s0 + 2450 : s0 + 2450 - MID, "Double 1800x2400"); door(s0 + 2950 < MID ? "EC1" : "EC2", s0 + 2950 < MID ? s0 + 2950 - 14600 : s0 + 2950 - MID, "Fire door 1200x2400");
      place("LV main switchboard 4000 A", X(s0 + 750), Y(4400), 0, `${k}-MSB-${id}`, EE);
      place("UPS 2000 kVA lithium-ion", X(s0 + 750), Y(11200), 0, `${k}-UPS-${id}`, EL);
      place("Output board 3200 A", X(s0 + 750), Y(16400), 0, `${k}-OB-${id}`, EL);
      place("Li-ion battery cabinets", X(s0 + 450), Y(23000), 0, `${k}-BAT-${id}`, EL);
      // yard: transformer on its bunded plinth between fire walls, generator in the yard columns (A/B west column, C/D east)
      place("Transformer 2500 kVA", X(uc), Y(-5000), 0, `${k}-TX-${id}`, EE);
      const gcol = si === 0 || si === 1 ? -22100 : -40300, gn = 4 + 2 * (b - 1) + (si === 1 || si === 3 ? 1 : 0);
      place("Containerised generator 2500 kVA", X(gU(gn)), Y(gcol), 0, `${k}-GEN-${id}`, "fuel_generator_engineer");
      if (k === "A" && b === 1) { connect(`${k}-TX-${id}`, `${k}-MSB-${id}`, "power", "2.5 MVA"); connect(`${k}-GEN-${id}`, `${k}-MSB-${id}`, "power", "2.5 MVA standby"); connect(`${k}-MSB-${id}`, `${k}-UPS-${id}`, "power", "2000 kVA"); connect(`${k}-UPS-${id}`, `${k}-OB-${id}`, "power", "3200 A"); } });
    for (let j = 0; j <= 4 * NB; j++) mass(`Hall ${k} transformer fire wall ${j}`, R(18250 + 3650 * j - 125, -10000, 18250 + 3650 * j + 125, -500), 0, 4000, "IfcWall", "A", "A-FIREWALL", "#cfcac0", { params: { FireRating: 120 } }, "fire_engineer");
    // mechanical power, 2N (MA / MB): switchboards and UPS in the south block, transformers and generators in the yard
    for (const [i, side] of ["MA", "MB"].entries()) { const v0 = i ? 14500 : 0;
      for (const n of [1, 2]) { place("LV main switchboard 4000 A", X(1050), Y(v0 + (n === 1 ? 4000 : 10600)), 0, `${k}-MSB-${side}${n}`, EE); place("UPS 1000 kVA lithium-ion", X(5000), Y(v0 + (n === 1 ? 3500 : 10100)), 0, `${k}-UPS-${side}${n}`, EL);
        place("Transformer 2500 kVA", X([1825, 5475, 9125, 12775][2 * i + n - 1]), Y(-5000), 0, `${k}-TX-${side}${n}`, EE); }
      for (let n = 1; n <= 3; n++) place("Containerised generator 2500 kVA", X(gU(n)), Y(i ? -40300 : -22100), 0, `${k}-GEN-${side}${n}`, "fuel_generator_engineer"); }
    for (const [v0, v1] of [[-16000, -10000], [-34200, -28200], [-52400, -46400]]) mass(`Hall ${k} yard road ${-v0 / 1000}`, R(0, v0, L, v1), -150, 150, "IfcSlab", "C", "C-ROAD", "#55585c", { material: "Asphalt" }, "civil_engineer");
    mass(`Hall ${k} 33 kV substation`, R(-24000, -52400, -12000, -22400), 0, 6000, "IfcBuildingElementProxy", "A", "A-BUILDING", "#ddd8cf", {}, A);
    place("33 kV switchboard", X(-18000), Y(-37400), 0, `${k}-MV`, EE, 90); connect("MSB-33", `${k}-MV`, "power", "33 kV feeders");

    // ---- data hall: 6 pods × 2 rows × (8 NVL72 + 2 network racks), contained hot aisle, 4 busways per row
    for (let p = 1; p <= NP; p++) { const y = yk(p);
      for (const [ri, side] of [[2 * p - 1, -1], [2 * p, 1]]) { const front = y + side * 2600, rc = y + side * 2000, row = `${k}${z2(ri)}`;
        for (let i = 1; i <= 10; i++) place(i === 1 || i === 10 ? "Network rack 14 kW" : "NVL72 rack", X(rc), Y(33600 + 600 * (i - 1)), 0, `${row}-${z2(i)}`, WS, side < 0 ? 0 : 180);
        for (const [s, off, zb] of [["A", 150, 2900], ["C", 450, 3400], ["B", 750, 2900], ["D", 1050, 3400]]) { const u = front - side * off;
          sweep(`Hall ${k} busway ${row}-${s} 800 A`, `BW-${row}`, [[-100, 0], [100, 0], [100, 160], [-100, 160]], [[X(u), Y(32600), zb], [X(u), Y(39300), zb]], "IfcCableCarrierSegment", "E", "E-BUSWAY", "#e0a428", EL); } }
      mass(`Hall ${k} hot aisle containment P${z2(p)}`, R(y - 1400, 33150, y + 1400, 39450), 2286, 3214, "IfcCovering", "A", "A-CONTAINMENT", "#9fb3c2", { material: "Polycarbonate" }, WS);
      // CDUs 1 + 1 in the mechanical gallery; TCS pod mains in the front aisle, row headers in the hot aisle (DN200, +2.60)
      const sys = `TCS-${k}P${z2(p)}`, T = (pts) => pts.map(([u, v, z]) => [X(u), Y(v), z]);
      for (const [cu, ab] of [[y - 2200, "A"], [y + 2200, "B"]]) { const tg = `${k}-CDU-P${z2(p)}${ab}`; place("Coolant distribution unit 2300 kW", X(cu), Y(47600), 0, tg, PC);
        pipe(`Hall ${k} FWS supply branch ${tg}`, `FWS-S-${k}`, 118, T([[cu - 300, 49800, 4800], [cu - 300, 47900, 4800], [cu - 300, 47900, 2500]]), "M", "M-FW", "#1f5fa8", PC);
        pipe(`Hall ${k} FWS return branch ${tg}`, `FWS-R-${k}`, 118, T([[cu + 300, 47900, 2500], [cu + 300, 47900, 5700], [cu + 300, 50800, 5700], [cu + 300, 50800, 5220]]), "M", "M-FW", "#5f9be0", PC);
        place("Butterfly valve DN200", X(cu - 300), Y(48800), 4650, `${tg}-VS`, PC); place("Butterfly valve DN200", X(cu + 300), Y(49300), 4650, `${tg}-VR`, PC);
      }
      pipe(`Hall ${k} TCS supply main P${z2(p)}`, sys, 118, T([[y - 2200, 47000, 2600], [y - 2200, 46300, 2600], [y + 2200, 46300, 2600], [y + 2200, 47000, 2600]]), "M", "M-TCS", "#2f7fd8", PC);
      pipe(`Hall ${k} TCS return main P${z2(p)}`, sys, 118, T([[y + 2000, 47000, 2700], [y + 2000, 46700, 2700], [y - 2000, 46700, 2700], [y - 2000, 47000, 2700]]), "M", "M-TCS", "#6aa8e8", PC);
      for (const sd of [-1, 1]) { pipe(`Hall ${k} TCS supply header P${z2(p)}${sd < 0 ? "S" : "N"}`, sys, 118, T([[y + sd * 1100, 46300, 2600], [y + sd * 1100, 33300, 2600]]), "M", "M-TCS", "#2f7fd8", PC);
        pipe(`Hall ${k} TCS return header P${z2(p)}${sd < 0 ? "S" : "N"}`, sys, 118, T([[y + sd * 700, 33300, 2700], [y + sd * 700, 46700, 2700]]), "M", "M-TCS", "#6aa8e8", PC); } }
    // busway feeders: one cable ladder per block from the output boards, over the battery rooms, into the hall's west end zone
    for (let b = 1; b <= NB; b++) { const ub = 18250 + 3650 * (4 * (b - 1) + 1) + 2900; /* in line room B's passage, over its battery room */ const lad = (nm, pts) => sweep(`Hall ${k} feeder ladder B${b} ${nm}`, `FDR-${k}${b}`, [[-600, 0], [600, 0], [600, 100], [-600, 100]], pts.map(([u, v]) => [X(u), Y(v), 4700]), "IfcCableCarrierSegment", "E", "E-CONTAINMENT", "#e0a428", EE);
      lad("west", [[ub, 17000], [ub, 30600], [yk(2 * b - 1) - 2600, 30600]]); lad("east", [[ub, 30600], [yk(2 * b) + 2600, 30600]]); }
    // fan walls (15, on the cold aisles) and chilled water from the roof chillers
    for (let m = 0; m <= NP; m++) { const u = 18250 + PIT * m; place("Fan wall 450 kW", X(u), Y(44600), 0, `${k}-FWU-${z2(m + 1)}`, HV);
      pipe(`Hall ${k} CHW branch FWU-${z2(m + 1)}`, `CHW-S-${k}`, 60, [[X(u), Y(51600), 5050], [X(u), Y(51600), 5700], [X(u), Y(45600), 5700], [X(u), Y(45600), 4000]], "M", "M-CHW", "#36a3c9", HV); }
    // facility water (FWS, DN700) mains in the gallery, risers at grid 3 and between grids 14 and 15, roof headers to the dry coolers
    const loopMain = (name, sys, vG, vR, zR, u0, u1, col) => pipe(`Hall ${k} ${name}`, sys, FWR, [[NE, vG, 4800], [u0, vG, 4800], [u0, vG, zR], [u0, vR, zR], [u1, vR, zR], [u1, vG, zR], [u1, vG, 4800]].map(([u, v, z]) => [X(u), Y(v), z]), "M", "M-FW", col, PC);
    loopMain("FWS supply main", `FWS-S-${k}`, 49800, 42000, 9900, 14600, RFW, "#1f5fa8"); loopMain("FWS return main", `FWS-R-${k}`, 50800, 43200, 10900, 15400, RFW + 800, "#5f9be0");
    pipe(`Hall ${k} CHW supply main`, `CHW-S-${k}`, CHR, [[14600, 51600, 4800], [LRE, 51600, 4800], [LRE, 51600, 9900], [LRE, 42200, 9900], [RFW + 1250, 42200, 9900]].map(([u, v, z]) => [X(u), Y(v), z]), "M", "M-CHW", "#36a3c9", HV);
    pipe(`Hall ${k} CHW return main`, `CHW-R-${k}`, CHR, [[RFW + 1250, 43000, 10900], [LRE + 750, 43000, 10900], [LRE + 750, 52300, 10900], [LRE + 750, 52300, 4800], [14600, 52300, 4800]].map(([u, v, z]) => [X(u), Y(v), z]), "M", "M-CHW", "#7cc4dc", HV);
    // pre-action sprinklers: valve set in the fire and water services room, DN150 main along the hall, DN50 branches on the cold aisles
    place("Pre-action valve set DN150", X(5800), Y(36300), 0, `${k}-PAV-01`, "fire_engineer");
    pipe(`Hall ${k} sprinkler main`, `SPR-${k}`, 85, [[X(5800), Y(36300), 1500], [X(5800), Y(36300), 6200], [X(NE), Y(36300), 6200]], "F", "F-SPRINKLER", "#c8102e", "fire_engineer");
    for (let m = 0; m <= NP; m++) { const u = 18250 + PIT * m; pipe(`Hall ${k} sprinkler branch ${z2(m + 1)}`, `SPR-${k}`, 30, [[X(u), Y(29500), 6000], [X(u), Y(43100), 6000]], "F", "F-SPRINKLER", "#c8102e", "fire_engineer"); }
    // pumps (south block): FWS 4 + 1, CHW 2 + 1; buffer tanks in the north yard
    for (let i = 0; i < NFWS; i++) place("FWS pump 160 L/s", X(1500 + 2100 * i), Y(46200), 0, `${k}-P-FWS-${z2(i + 1)}`, PC);
    for (let i = 0; i < 3; i++) place("CHW pump 82 L/s", X(1500 + 2100 * i), Y(52200), 0, `${k}-P-CHW-${z2(i + 1)}`, HV);
    for (const [i, u] of [20000, 30000].entries()) place("Buffer tank 100 m³", X(u), Y(64000), 0, `${k}-BT-FWS-${i + 1}`, PC);
    for (const [i, u] of [40000, 46000].entries()) place("Buffer tank 25 m³", X(u), Y(64000), 0, `${k}-BT-CHW-${i + 1}`, HV);
    // roof: adiabatic dry coolers in pairs on grids 4–14, chillers on grids 15–17, each pair branched off the headers
    let dc = 0, ch = 0;
    for (let n = 4; n <= NP + 3; n++) { const u = gU(n), isCh = n >= 4 + DCG;
      for (const [vc, vConn] of [[35700, 41000], [49500, 44200]]) { const tg = isCh ? `${k}-CH-${z2(++ch)}` : `${k}-DC-${z2(++dc)}`;
        place(isCh ? "Air-cooled free-cooling chiller 1500 kW" : "Adiabatic dry cooler 1.4 MW", X(u), Y(vc), ROOF + 1000, tg, isCh ? HV : PC);
        const [sS, sR, zS, zR, sysS, sysR] = isCh ? [42200, 43000, 9900, 10900, `CHW-S-${k}`, `CHW-R-${k}`] : [42000, 43200, 9900, 10900, `FWS-S-${k}`, `FWS-R-${k}`];
        pipe(`Hall ${k} ${tg} supply`, sysS, 85, [[X(u - 600), Y(sS), zS], [X(u - 600), Y(vConn), zS]], "M", isCh ? "M-CHW" : "M-FW", "#1f5fa8", PC);
        pipe(`Hall ${k} ${tg} return`, sysR, 85, [[X(u + 600), Y(vConn), zR], [X(u + 600), Y(sR), zR]], "M", isCh ? "M-CHW" : "M-FW", "#5f9be0", PC); } }
    if (k === "A") for (const ab of ["A", "B"]) connect(`${k}-CDU-P01${ab}`, `${k}-DC-${ab === "A" ? "01" : "02"}`, "chw", null, "FWS 36/46 °C");
  }
  return c;
}

export const HALL = { commands: build(), plans: [{ title: "Ground floor plan", cut_z: 1500 }, { title: "Roof plant plan", cut_z: 12500 }] };

/** Location, cost, programme and drawings for the hall (the stages after modelling). */
const R = (code, description, ifc_class, basis, unit, rate) => ({ code, description, match: { ifc_class }, basis, unit, rate });
export const HALL_STAGES = {
  site: { lat: 17.1, lon: 78.2, height_m: 640, timezone: 5.5, orient_deg: 0, label: "Test plot" },
  program: ["2027-01-04", "2028-12-29"], code: "TDH", currency: "INR",
  rates: [R("D-01", "NVL72 rack position fit-out (excl. IT)", "IfcFurniture", "count", "no.", 1800000), R("D-02", "CDU 2300 kW supplied and installed", "IfcHeatExchanger", "count", "no.", 32000000),
    R("D-03", "Adiabatic dry cooler 1.4 MW", "IfcCoolingTower", "count", "no.", 23000000), R("D-04", "Containerised generator 2500 kVA", "IfcElectricGenerator", "count", "no.", 30000000),
    R("D-05", "Transformers (block and grid)", "IfcTransformer", "count", "no.", 9000000), R("D-06", "UPS and Li-ion batteries (per unit)", "IfcElectricFlowStorageDevice", "count", "no.", 40000000),
    R("D-07", "Switchboards LV and MV", "IfcElectricDistributionBoard", "count", "no.", 14000000), R("D-08", "Precast walls and fire walls", "IfcWall", "NetVolume", "m³", 18000),
    R("D-09", "Slabs and hardstanding", "IfcSlab", "NetVolume", "m³", 9500), R("D-10", "Structural steel", "IfcBeam", "NetVolume", "m³", 820000), R("D-11", "Pipework", "IfcPipeSegment", "count", "no.", 2600000),
    R("D-12", "Chillers 1.5 MW", "IfcChiller", "count", "no.", 28000000)],
  assets: [{ rule: { ifc_class: "IfcHeatExchanger" }, tag_prefix: "CDU-", manufacturer: "Example", model_number: "EX-1", warranty_years: 2, maintenance_days: 90 },
    { rule: { ifc_class: "IfcCoolingTower" }, tag_prefix: "DC-", manufacturer: "Example", model_number: "EX-1", warranty_years: 2, maintenance_days: 90 },
    { rule: { ifc_class: "IfcElectricGenerator" }, tag_prefix: "GEN-", manufacturer: "Example", model_number: "EX-1", warranty_years: 2, maintenance_days: 30 },
    { rule: { ifc_class: "IfcElectricFlowStorageDevice" }, tag_prefix: "UPS-", manufacturer: "Example", model_number: "EX-1", warranty_years: 3, maintenance_days: 180 },
    { rule: { ifc_class: "IfcTransformer" }, tag_prefix: "TX-", manufacturer: "Example", model_number: "EX-1", warranty_years: 5, maintenance_days: 365 },
    { rule: { ifc_class: "IfcChiller" }, tag_prefix: "CH-", manufacturer: "Example", model_number: "EX-1", warranty_years: 2, maintenance_days: 90 }],
};

/** Project notes per discipline and the typical power block, as drawn on the drafted plans. */
const NOTES = {
  GA: ["Data hall: 6 pods of 2 rows × (8 GPU racks + 2 network racks), pods at 7.3 m, hot aisle contained and ducted to the plenum (+5.50).", "Exit distances and fire ratings are assumed and must be checked by the fire engineer."],
  E: ["Power is 4N/3 distributed redundant: 3 blocks × 4 lines (A–D).", "Each row: 4 × 800 A busways (A/B at +2.90, C/D at +3.40 BOB)."],
  M: ["Technology cooling (TCS) 40 / 50 °C: pod mains and row headers DN200 at +2.60 / +2.70 CL, ring per pod.", "Facility water (FWS) 36 / 46 °C mains at +4.80 in the gallery, risers to the roof dry coolers."],
  F: ["Compartments (assumed): data hall, each line room, each battery room; 2 h walls, 2 h doors (FD120).", "Data hall: pre-action double-interlock sprinklers, DN150 main at +6.20 CL."],
  R: ["Adiabatic dry coolers and chillers on dunnage at +10.00 over the roof deck (+9.30)."],
};
const SLD = { title: "Typical power block B1 — 4N/3, lines A–D", sources: ["A", "B", "C", "D"], mv: "33 kV from MV-A", tx: "TX-L1{s} 2.5 MVA Dyn11", msb: "MSB-L1{s} 4000 A", gen: "GEN-L1{s} 2.5 MVA",
  ups: "UPS-L1{s} 2000 kVA Li-ion", ob: "OB-L1{s} 3200 A", busway: "4 × 800 A busways to rows 1–4", load: "Every GPU rack: 8 × 63 A tap-offs, 2 from each source", note: "Line load 1,116 kW normal; 1,488 kW with one line out (4 make 3)." };
export function hallStages() {
  const s = HALL_STAGES;
  return [{ name: "geolocate", args: { ...s.site } }, { name: "cost", args: { rates: s.rates, currency: s.currency, label: "Test rates" } }, { name: "auto_sequence", args: { start: s.program[0], finish: s.program[1] } },
    { name: "drawing_setup", args: { project_code: s.code, project_name: "Test data hall", client: "Test client", author: "Test", checker: "—", approver: "—", notes: NOTES, sld: SLD } },
    { name: "sheet", args: { kind: "register" } }, { name: "sheet", args: { kind: "site_plan" } },
    // the hall's 1:100 plans on A0, split at the matchline between the pods
    ...["HA1", "HA2"].flatMap((zone) => ["ga", "elec", "mech", "roof", "fire_plan"].map((kind) => ({ name: "sheet", args: { kind, zone } }))),
    { name: "sheet", args: { kind: "elec", zone: "HAY" } },
    { name: "sheet", args: { kind: "hall_section", zone: "HA", cut: { axis: "x", at: 87100, look: -1, depth: 3000, from: 68000, to: 140000, name: "A" } } },
    { name: "sheet", args: { kind: "hall_section", zone: "HA", cut: { axis: "y", at: 116300, look: 1, depth: 3000, from: 47000, to: 133300, name: "B" } } },
    ...[1, 2, 3].map((block) => ({ name: "sheet", args: { kind: "block_sld", zone: "HA", block } }))];
}

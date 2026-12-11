// BIMja pilot, US variant: a 24 MW (IT) AI data centre for a hypothetical client X on a greenfield parcel near Abilene,
// Texas (ERCOT, 60 Hz, 480 V). It is the Shadnagar hall design (drafted and QA-gated) at the agreed size: two halls of
// six pods, three power blocks each, plant and mains sized to that load, and space on the parcel for two more halls.
// The utility voltages, codes and the major plant change to US equipment, with the published dimensions of the units
// we could source and "to confirm" wherever a vendor has not published them.
//
// Site: the campus' south-west corner (local origin) sits at UTM 14N 441578 E, 3587905 N, inside the buildable area of
// the parcel's existing site plan (the DXF/DWG prepared from USGS 3DEP LiDAR for the pilot, not a field survey).

import { DATACENTRE, buildDatacentre } from "./datacentre.js";
import { newProject } from "../author/model.js";

const AS_BUILT = "Assumed – not field-verified (LOD 500 field)";
const lod = (o) => ({ LOD: 400, AsBuiltStatus: AS_BUILT, ...o });
const box = (dx, dy, dz, x = 0, y = 0, z = 0) => ({ shape: "box", min: [x - dx / 2, y - dy / 2, z], max: [x + dx / 2, y + dy / 2, z + dz] });
const cyl = (r, h, x = 0, y = 0, z = 0) => ({ shape: "revolve", center: [x, y], profile: [[0, z], [r, z], [r, z + h], [0, z + h]] });

const CARRIER = "https://www.carrier.com/us/en/commercial/chillers/30xv/technical-specifications/";

/** Shadnagar family → US family. `parts` only where the US unit's size differs and is published. */
export const US_FAMILIES = {
  "Air-cooled free-cooling chiller 1500 kW": { name: "Carrier AquaForce 30XV300 chiller",
    parameters: lod({ Manufacturer: "Carrier", Model: "AquaForce 30XV300 M, MCHX coils, 2-pass evaporator", Nominal_tons: 300, Nominal_kW: 1055, CHW: "23/33 °C",
      Length_mm: 10002, Width_mm: 2236, Height_mm: 2513, Shipping_weight_kg: 7965, Source: CARRIER,
      Note: "Capacity at 23/33 °C and Abilene design ambient to be confirmed by Carrier; fan positions indicative" }),
    parts: [box(2236, 10002, 2513), ...[-3750, -1250, 1250, 3750].map((y) => cyl(850, 200, 0, y, 2513))] },
  "UPS 2000 kVA lithium-ion": { name: "Schneider Galaxy VX 1500 kW UPS",
    parameters: lod({ Manufacturer: "Schneider Electric", Model: "Galaxy VX 1500 kW, 480 V (UL)", Rating_kW: 1500, Width_mm: 5600, Depth_mm: 900, Height_mm: 1970, Weight_kg: 4116,
      Note: "Line load 1,488 kW with one line out is 99 % of the rating: see RFI E-01" }),
    parts: [box(900, 5600, 1970)] }, // 5.6 m wide line-up set along the line room
  "Cummins 2500 kVA containerised generator": { name: "Cat C175-16 3000 ekW standby generator",
    parameters: lod({ Manufacturer: "Caterpillar", Model: "C175-16, 60 Hz, 480 V standby", Rating_ekW: 3000, Emissions: "EPA Tier 2 (emergency standby)",
      Note: "Enclosure and belly tank sizes assumed (12.2 × 2.9 m); confirm with the Cat dealer" }) },
  "Voltamp 2500 kVA ONAN transformer": { name: "3000 kVA pad-mount transformer 34.5 kV/480Y",
    parameters: lod({ Manufacturer: "to confirm", Model: "Liquid-filled pad-mount, 34.5 kV delta / 480Y/277 V, FR3 fluid", Rating_kVA: 3000, Impedance_pct: 5.75 }) },
  "CG Power 63 MVA 220/33 kV transformer": { name: "Grid transformer 80 MVA 138/34.5 kV",
    parameters: lod({ Manufacturer: "to confirm", Model: "ONAN/ONAF 138/34.5 kV", Rating_MVA: 80 }) },
  "Hyosung 220 kV GIS bay": { name: "138 kV GIS bay", parameters: lod({ Manufacturer: "to confirm", Model: "138 kV gas-insulated switchgear bay" }) },
  "33 kV switchboard": { name: "34.5 kV switchgear", parameters: lod({ Manufacturer: "Schneider Electric (to confirm)", Model: "34.5 kV metal-clad switchgear", Panels: 24 }) },
  "Thermax adiabatic dry cooler 1.4 MW": { name: "Adiabatic dry cooler 1.6 MW",
    parameters: lod({ Manufacturer: "to confirm", Model: "Adiabatic dry cooler", Capacity_kW: 1600, Facility_water: "36/46 °C", Note: "Capacity at the Abilene ASHRAE 0.4 % design dry bulb to be confirmed by the vendor" }) },
  "FWS pump 160 L/s": { name: "FWS pump 160 L/s", parameters: lod({ Manufacturer: "to confirm", Model: "End-suction, VFD, 480 V", Flow_Ls: 160 }) },
  "CHW pump 82 L/s": { name: "CHW pump 82 L/s", parameters: lod({ Manufacturer: "to confirm", Model: "End-suction, VFD, 480 V", Flow_Ls: 82 }) },
  "Kirloskar fire pump set": { name: "Fire pump set (NFPA 20)", parameters: lod({ Manufacturer: "to confirm (UL listed, FM approved)", Model: "Horizontal split-case fire pump, NFPA 20", Flow_gpm: 1800 }) },
  "Fuel tank 300 kL": { name: "Fuel tank 300 kL", parameters: lod({ Capacity_kL: 300, Fluid: "Ultra-low sulfur diesel (ULSD)" }) },
  "Tree, native": { name: "Tree, Texas native", parameters: { Species: "Live oak / cedar elm (to confirm with the landscape architect)" } },
};

const RENAME = { ...Object.fromEntries(Object.entries(US_FAMILIES).map(([k, v]) => [k, v.name])), "33 kV feeders": "34.5 kV feeders", "2.5 MVA": "3 MVA", "2.5 MVA standby": "3000 ekW standby", "2000 kVA": "1500 kW" };
const TEXT = [[/220\/33 kV/g, "138/34.5 kV"], [/220 kV/g, "138 kV"], [/33 kV/g, "34.5 kV"], [/Shadnagar/g, "Abilene"]];
const swap = (v) => (typeof v === "string" ? (RENAME[v] ?? TEXT.reduce((s, [re, to]) => s.replace(re, to), v)) : Array.isArray(v) ? v.map(swap) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, swap(x)])) : v);

/** The agreed size: 2 halls × 6 pods (192 GB300 NVL72 racks). 24 MW critical IT at a 125 kW design rack load; the
 * 136 kW nameplate (26.1 MW) is what the power blocks carry. Plant per hall: 3 power blocks (12 lines, 4N/3), 8 dry
 * coolers 1.6 MW (7 + 1 against the 11.1 MW liquid load at nameplate), 4 chillers (3 + 1, air load 1.85 MW),
 * 7 fan walls, FWS 3 pumps (2 + 1, 278 L/s) on DN450 mains, CHW on DN250 mains; site: 1 + 1 grid transformers. */
export const US_SIZE = { halls: 2, pods: 6, grid_tx: 2, gis_bays: 4, gantries: 2, fuel_tanks: 2, dc_grids: 4, fws_pumps: 3, exits: [5, 8], fws_r: 230, chw_r: 140 };

function build() {
  return buildDatacentre(US_SIZE).map((c) => {
    if (c.name === "family" && US_FAMILIES[c.args.name]) { const u = US_FAMILIES[c.args.name]; return { ...c, args: { ...c.args, name: u.name, parameters: u.parameters, ...(u.parts ? { parts: u.parts } : {}) } }; }
    return { ...c, args: swap(c.args) };
  });
}

export const DATACENTRE_US = {
  id: "dc_abilene", name: "Client X AI data centre, Abilene TX, 24 MW",
  credit: "Hypothetical 24 MW (IT) AI data centre for client X near Abilene, Texas: 2 single-bank halls (space reserved on the parcel for two more), each 96 NVIDIA GB300 NVL72 racks in 6 pods; 24 MW critical IT at a 125 kW design rack load (26.1 MW at the 136 kW nameplate, which the power blocks carry); 4N/3 distributed redundant power (12 lines per hall of 3 MVA 34.5 kV/480 V transformers, Schneider Galaxy VX 1500 kW UPS and Cat C175-16 3000 ekW generators), liquid cooling through Vertiv CoolChip CDUs to adiabatic dry coolers, Carrier AquaForce 30XV chillers for the air load, and a 138 kV GIS substation. Concept design for a marketing pilot: vendor data from published product pages where cited, everything else to confirm.",
  plans: DATACENTRE.plans,
  commands: build(),
};

const R = (code, description, ifc_class, basis, unit, rate) => ({ code, description, match: { ifc_class }, basis, unit, rate });
export const DC_US_STAGES = {
  site: { lat: 32.426712, lon: -99.621404, height_m: 559.3, timezone: -6, orient_deg: 0, label: "Hypothetical greenfield parcel near Abilene, Taylor County, Texas: campus SW corner at UTM 14N 441578 E 3587905 N (not a surveyed parcel)" },
  utm: { epsg: 32614, easting: 441578, northing: 3587905 },
  program: ["2027-02-01", "2028-12-15"], code: "XAB", currency: "USD",
  rates: [R("D-01", "GB300 NVL72 rack position fit-out (excl. IT)", "IfcFurniture", "count", "no.", 22000), R("D-02", "CDU 2300 kW supplied and installed", "IfcHeatExchanger", "count", "no.", 420000),
    R("D-03", "Adiabatic dry cooler 1.6 MW", "IfcCoolingTower", "count", "no.", 310000), R("D-04", "Generator 3000 ekW, enclosed", "IfcElectricGenerator", "count", "no.", 1450000),
    R("D-05", "Transformers (pad-mount and grid)", "IfcTransformer", "count", "no.", 160000), R("D-06", "UPS and Li-ion batteries (per unit)", "IfcElectricFlowStorageDevice", "count", "no.", 520000),
    R("D-07", "Switchboards LV and MV", "IfcElectricDistributionBoard", "count", "no.", 210000), R("D-08", "Precast walls and fire walls", "IfcWall", "NetVolume", "m³", 780),
    R("D-09", "Slabs and hardstanding", "IfcSlab", "NetVolume", "m³", 420), R("D-10", "Steel column, 9 m, supplied and erected (modelled as solid boxes, so priced per column)", "IfcColumn", "count", "no.", 9000), R("D-11", "Pipework", "IfcPipeSegment", "count", "no.", 34000),
    R("D-12", "Chillers 300 ton", "IfcChiller", "count", "no.", 380000)],
  assets: [{ rule: { ifc_class: "IfcHeatExchanger" }, tag_prefix: "CDU-", manufacturer: "Vertiv", model_number: "CoolChip CDU 2300kW", warranty_years: 2, maintenance_days: 90 },
    { rule: { ifc_class: "IfcCoolingTower" }, tag_prefix: "DC-", manufacturer: "to confirm", model_number: "Adiabatic dry cooler 1.6 MW", warranty_years: 2, maintenance_days: 90 },
    { rule: { ifc_class: "IfcElectricGenerator" }, tag_prefix: "GEN-", manufacturer: "Caterpillar", model_number: "C175-16 3000 ekW", warranty_years: 2, maintenance_days: 30 },
    { rule: { ifc_class: "IfcElectricFlowStorageDevice" }, tag_prefix: "UPS-", manufacturer: "Schneider Electric", model_number: "Galaxy VX 1500 kW", warranty_years: 3, maintenance_days: 180 },
    { rule: { ifc_class: "IfcTransformer" }, tag_prefix: "TX-", manufacturer: "to confirm", model_number: "see family", warranty_years: 5, maintenance_days: 365 },
    { rule: { ifc_class: "IfcChiller" }, tag_prefix: "CH-", manufacturer: "Carrier", model_number: "AquaForce 30XV300", warranty_years: 2, maintenance_days: 90 }],
};

/** Notes per discipline for the drafted plans (US codes and voltages). */
export const DC_US_NOTES = {
  GA: ["Data hall: 6 pods of 2 rows × (8 NVIDIA GB300 NVL72 + 2 network racks), pods at 7.3 m on grids 4–9, hot aisle contained and ducted to the plenum (+5.50).",
    "Aisles: cold 2.1 m, hot 2.8 m; rack fronts 2.6 m off the pod grid line; 4.15 m end zones (transport aisle west).",
    "Electrical gallery: 12 line rooms (3 blocks × sources A–D) with 2 h walls and enclosed Li-ion battery rooms; mechanical gallery: 12 CDUs and 7 fan walls; exit passages at grids 5 and 8.",
    "Slab on grade, no raised floor; 25 kN/m² with a 3.6 t rack point load; clear height to structure 8.0 m. FFL +559.30 (NAVD 88), pad +559.00; cut and fill balance on site within about 1,000 m³ (civil engineer, from the 3DEP-derived survey).",
    "Egress, fire separation and ratings are assumed and must be checked against IBC 2021 as adopted by the City of Abilene, NFPA 101 and NFPA 75/76 by the fire engineer.",
    "LOD 400 geometry; as-built (LOD 500) fields assumed, not field-verified."],
  E: ["Power is 4N/3 distributed redundant: 3 blocks × 4 lines (A–D) per hall, carrying the 26.1 MW nameplate of both halls. Each line: 3000 kVA 34.5 kV/480Y/277 V pad-mount transformer, 4000 A MSB, Schneider Galaxy VX 1500 kW UPS with Li-ion (≥ 5 min), 3200 A output board, Cat C175-16 3000 ekW generator.",
    "Each row: 4 × 800 A busways (A, C over the front half; B, D over the rear; A/B at +2.90, C/D at +3.40 BOB). Each GPU rack: 8 tap-offs, 2 per source; network racks 2N.",
    "Line load 1,116 kW normal and 1,488 kW with one line out: 99 % of the 1,500 kW UPS. Rack peaks above nameplate exceed it (RFI E-01).",
    "Utility: ERCOT, 138 kV GIS and 1 + 1 grid transformers 80 MVA 138/34.5 kV; interconnection by the transmission utility to confirm. NEC (NFPA 70) 2023."],
  M: ["Technology cooling (TCS) 40 / 50 °C, PG25, 1.5 L/min per kW: 2.89 L/s per rack, 46.3 L/s per pod. Pod mains and row headers DN200 at +2.60 / +2.70 CL, ring per pod.",
    "Facility water (FWS) 36 / 46 °C, 278 L/s per hall (3 pumps, 2 + 1): DN450 mains at +4.80 in the gallery, risers at grid 3 and grid 7–8 to the roof dry coolers.",
    "Chilled water 23 / 33 °C, DN250 mains to 7 fan walls (6 duty + 1) and 4 Carrier AquaForce 30XV300 chillers (3 + 1) on the roof; supply air 28 °C.",
    "CDUs 2300 kW at 4 K approach, 1 duty + 1 standby per pod, isolating valves on every branch. No automatic air vents above IT.",
    "Pipe sizes from flow at ≤ 2.1 m/s (ASHRAE TC 9.6). Abilene design conditions from ASHRAE Handbook – Fundamentals, to be confirmed."],
  F: ["Compartments (assumed): data hall, each line room, each Li-ion battery room, mechanical gallery, pump room, MMRs; 2 h walls, 2 h doors.",
    "Data hall: pre-action double-interlock sprinklers (NFPA 13), DN150 main at +6.20 CL, DN50 branches on the cold aisles at +6.00; heads below the plenum and inside each contained hot aisle.",
    "Very early smoke detection (aspirating, NFPA 72) in the hall and galleries; leak detection under every TCS header and CDU; Li-ion rooms per NFPA 855 and the UL 9540A test report.",
    "Travel distances, exit widths and ratings are assumptions to be checked against IBC 2021, NFPA 101 and NFPA 75/76 by the fire engineer."],
  R: ["8 adiabatic dry coolers 1.6 MW (7 duty + 1, against 11.1 MW of liquid load at rack nameplate) on grids 4–7; duty at the Abilene 0.4 % design dry bulb to be confirmed by the vendor.",
    "4 Carrier AquaForce 30XV300 chillers (3 + 1, 10.0 × 2.24 m, 7,965 kg each) on grids 8–9 serve the 23 / 33 °C loop for the fan walls and the electrical gallery.",
    "Plant on dunnage at +10.00 over the roof deck (+9.30); headers in the 2.8 m zone between the unit rows; FWS supply +9.90, return +10.90 CL."],
};
export const DC_US_SLD = { title: "Typical power block B1 — 4N/3, lines A–D", sources: ["A", "B", "C", "D"], mv: "34.5 kV from MV-A", tx: "TX-L1{s} 3000 kVA 480Y/277 V", msb: "MSB-L1{s} 4000 A", gen: "GEN-L1{s} 3000 ekW",
  ups: "UPS-L1{s} Galaxy VX 1500 kW", ob: "OB-L1{s} 3200 A", busway: "4 × 800 A busways to rows 1–4", load: "Every GPU rack: 8 tap-offs, 2 from each source",
  note: "Line load 1,116 kW normal; 1,488 kW with one line out (4 make 3)." };

export function dcUsStages() {
  const s = DC_US_STAGES;
  return [{ name: "geolocate", args: { ...s.site } },
    { name: "cost", args: { rates: s.rates, currency: s.currency, label: "Illustrative US rates for a pilot estimate, excluding IT hardware; not a cost plan" } },
    { name: "auto_sequence", args: { start: s.program[0], finish: s.program[1] } },
    { name: "drawing_setup", args: { project_code: s.code, standard: "us-ncs", project_name: "Client X AI data centre, Abilene TX, 24 MW (pilot)", client: "Client X (hypothetical)", author: "BIMja Draftsman (agent)", checker: "—", approver: "—", notes: DC_US_NOTES, sld: DC_US_SLD } },
    { name: "sheet", args: { kind: "register" } },
    { name: "sheet", args: { kind: "site_plan" } },
    ...["HA1", "HA2"].flatMap((zone) => ["ga", "elec", "mech", "roof", "fire_plan"].map((kind) => ({ name: "sheet", args: { kind, zone } }))),
    { name: "sheet", args: { kind: "elec", zone: "HAY" } },
    { name: "sheet", args: { kind: "hall_section", zone: "HA", cut: { axis: "x", at: 87100, look: -1, depth: 3000, from: 68000, to: 140000, name: "A" } } },
    { name: "sheet", args: { kind: "hall_section", zone: "HA", cut: { axis: "y", at: 116300, look: 1, depth: 3000, from: 47000, to: 133300, name: "B" } } },
    ...[1, 2, 3].map((block) => ({ name: "sheet", args: { kind: "block_sld", zone: "HA", block } })),
    ...["HB"].flatMap((h) => [`${h}1`, `${h}2`].flatMap((zone) => ["ga", "elec", "mech", "roof"].map((kind) => ({ name: "sheet", args: { kind, zone } }))))];
}

export function dcUsProject() {
  const model = newProject("Client X AI data centre, Abilene TX (BIMja pilot)"); model.description = DATACENTRE_US.credit; model.drawing_plans = DATACENTRE_US.plans;
  return { landmark: DATACENTRE_US, project: { format: "bimja-project", version: 1, model, extra: {} } };
}

// Ornament modelling: every library profile sweeps to a valid solid; loft, eave + brackets, jali and inlay build,
// survive an array/transform and export to IFC with real geometry.
import assert from "node:assert/strict";
import { Bus } from "../src/core/bus.js";
import { installCore } from "../src/core/handlers.js";
import { solidOf, transformSpec, specSolid } from "../src/author/solids.js";
import { PROFILE_NAMES, mouldingProfile, patternSegments } from "../src/author/ornament.js";

const bus = installCore(new Bus()); const ex = (name, args) => bus.execute({ name, args, actor: "human", apply: true });
const ok = (r, what) => { assert.ok(r.ok, `${what}: ${JSON.stringify(r.refusals || r.error)}`); return r.data; };
const sq = [[0, 0, 4000], [12000, 0, 4000], [12000, 8000, 4000], [0, 8000, 4000]]; // counter-clockwise: profiles project outward
const lib = ok(bus.execute({ name: "profiles", args: { height: 300 }, actor: "agent:test" }), "profiles"); assert.equal(lib.profiles.length, PROFILE_NAMES.length);
for (const n of PROFILE_NAMES) { const d = ok(ex("moulding", { profile: n, path: sq, closed: true, height: 300 }), n); assert.ok(d.volume_m3 > 0, `${n} has volume`);
  const e = bus.model.data.elements[d.id]; const s = solidOf(e); assert.ok(s.xmin < -10 || n === "coping", `${n} projects outward of the wall face (xmin ${s.xmin})`); }
const lo = ok(ex("loft", { name: "Baluster", sections: [{ z: 0, radius: 120 }, { z: 150, radius: 90 }, { z: 450, radius: 140 }, { z: 700, radius: 70 }, { z: 800, radius: 110 }] }), "loft");
assert.ok(lo.volume_m3 > 0.01 && Math.abs(lo.height_m - 0.8) < 1e-6);
assert.equal(ex("loft", { sections: [{ z: 0, radius: 100 }, { z: 0, radius: 50 }] }).ok, false, "z must increase");
const ev = ok(ex("eave", { path: sq, closed: true, depth: 900, brackets: { spacing: 1500 } }), "eave"); assert.ok(ev.eave && ev.brackets && ev.bracket_count >= 24, `brackets ${ev.bracket_count}`);
const es = solidOf(bus.model.data.elements[ev.eave]); assert.ok(es.xmin < -850 && es.zmin < 4000 - 200, "chhajja slopes down and out");
const bs = solidOf(bus.model.data.elements[ev.brackets]); assert.ok(bs.zmax <= 4000 + 1 && bs.zmin < 4000 - 600, "brackets sit under the eave");
for (const p of ["lattice", "grid", "star8", "hex", "rosette", "vine", "border", "script"]) { const j = ok(ex("jali", { at: [2000, 0, 500], dir_deg: 0, width: 1200, height: 1800, pattern: p, cell: 300 }), `jali ${p}`); assert.ok(j.bars > 3 && j.volume_m3 > 0, p);
  const s = solidOf(bus.model.data.elements[j.id]); assert.ok(s.xmin >= 2000 - 1 && s.xmax <= 3200 + 1 && s.zmin >= 500 - 1 && s.zmax <= 2300 + 1, `${p} stays in its panel`); }
const inl = ok(ex("inlay", { at: [6000, 0, 1000], dir_deg: 0, width: 2400, height: 600, pattern: "vine", cell: 400, color: "#2f4a3a" }), "inlay");
const is = solidOf(bus.model.data.elements[inl.id]); assert.ok(is.ymin < -1 && is.ymax <= 0.01, "inlay stands proud of the south face, outward"); assert.equal(bus.model.data.elements[inl.id].color, "#2f4a3a");
assert.equal(ex("jali", { at: [0, 0, 0], width: 1000, height: 1000, pattern: "paisley" }).ok, false, "unknown pattern refused");
// arrays and transforms keep ornament intact
const arr = ok(ex("array", { source: ev.brackets, polar: { center: [6000, 4000], count: 4 } }), "array brackets"); const a1 = solidOf(bus.model.data.elements[arr.ids[0]]);
assert.ok(Math.abs(a1.volume - bs.volume) / bs.volume < 1e-6, "rotated brackets keep their volume");
const jl = bus.model.data.elements[Object.keys(bus.model.data.elements).find((k) => bus.model.data.elements[k].name === "Jali (star8)")];
const mv = specSolid(transformSpec(jl, { dx: 1000, dz: 500, rot_deg: 90, cx: 0, cy: 0 })); assert.ok(Math.abs(mv.volume - solidOf(jl).volume) / solidOf(jl).volume < 1e-6, `jali transforms rigidly ${mv.volume} ${solidOf(jl).volume}`);
const lf = bus.model.data.elements[lo.id]; assert.ok(Math.abs(specSolid(transformSpec(lf, { dz: 300 })).zmin - 300) < 1e-6, "loft lifts with dz");
assert.ok(patternSegments("star8", 600, 600, 300).length > 10 && mouldingProfile("cornice", 600).length > 10);
const ifc = ok(bus.execute({ name: "export_ifc", args: {}, actor: "human" }), "ifc"); for (const k of ["IFCCOVERING(", "IFCPLATE(", "IFCMEMBER("]) assert.ok(ifc.includes(k), k);
console.log(`ornament OK: ${PROFILE_NAMES.length} profiles, loft, eave + ${ev.bracket_count} brackets, 8 jali patterns, inlay, IFC ${Math.round(ifc.length / 1024)} kB`);

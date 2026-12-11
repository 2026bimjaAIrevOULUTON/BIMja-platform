// The US pilot (client X, Abilene TX, 24 MW): the Shadnagar hall design at two halls of six pods, with US plant, codes and voltages. The script builds, US
// families replace the Indian ones (published dimensions where cited), drafted sheets on the US standard stay QA-clean,
// and the model georeferences to the Abilene parcel.
import assert from "node:assert/strict";
import { Bus } from "../src/core/bus.js";
import { installCore } from "../src/core/handlers.js";
import { DATACENTRE_US, DC_US_STAGES, dcUsStages, US_FAMILIES } from "../src/app/datacentre-us.js";

await (await import("../src/author/kernel.js")).loadKernel();
const L = installCore(new Bus());
const ex = (name, args) => L.execute({ name, args, actor: "human", apply: true });
const rd = (name, args = {}) => L.execute({ name, args, actor: "human" });

const r = ex("script", { commands: DATACENTRE_US.commands.map(({ owner, ...c }) => c) }); assert.ok(r.ok, JSON.stringify(r.refusals));
const els = L.model.elements; const fam = (f) => els.filter((e) => e.family === f).length;
assert.equal(fam("NVIDIA GB300 NVL72 rack"), 192); // 24 MW: 2 halls × 6 pods
assert.equal(fam("Carrier AquaForce 30XV300 chiller"), 8); assert.equal(fam("Schneider Galaxy VX 1500 kW UPS"), 24); assert.equal(fam("Adiabatic dry cooler 1.6 MW"), 16);
assert.equal(fam("Cat C175-16 3000 ekW standby generator"), 36); assert.equal(fam("3000 kVA pad-mount transformer 34.5 kV/480Y"), 32);
for (const [old, f] of Object.entries(US_FAMILIES)) if (f.name !== old) assert.equal(fam(old), 0, `${old} replaced`);
const ch = L.model.data.families["Carrier AquaForce 30XV300 chiller"].parameters; assert.equal(ch.Length_mm, 10002); assert.match(ch.Source, /carrier\.com/);
assert.ok(!JSON.stringify(DATACENTRE_US.commands).match(/Shadnagar|220 kV|Kirloskar|Cummins|Voltamp|Thermax|CG Power|Hyosung/), "no Indian plant or voltages left");
// the US roof chiller sits inside the roof slot the layout leaves (11 m)
assert.equal(rd("clash_model", { a: ["M"], b: ["M"], min_volume_m3: 0.001 }).data.clashes?.filter?.((c) => /30XV/.test(c.a_name + c.b_name)).length ?? 0, 0, "chillers clear of roof plant");

for (const s of dcUsStages()) { const q = ex(s.name, s.args); assert.ok(q.ok, `${s.name}: ${JSON.stringify(q.refusals)}`); }
for (const a of DC_US_STAGES.assets) assert.ok(ex("asset", { ...a, installed: "2028-12-15" }).ok);
const ifc = rd("export_ifc").data; assert.match(ifc, /IFCMAPCONVERSION/); assert.match(ifc, /Carrier/);
const sheets = L.extra.docs.sheets.filter((s) => ["ga", "elec", "mech", "roof", "fire_plan"].includes(s.kind) && /^H[AB][12]$/.test(s.zone));
assert.equal(sheets.length, 18);
for (const s of sheets) { const d = rd("drawing", { sheet: s.id, format: "svg" }); assert.ok(d.ok, JSON.stringify(d.refusals));
  assert.equal(d.data.qa.overlaps, 0, `${s.title}: ${JSON.stringify(d.data.qa.overlap_pairs)}`); assert.deepEqual(d.data.qa.missing, [], `${s.title}: unplaced labels`);
  assert.match(d.data.number.container, new RegExp(`^XAB-BJA-${s.zone}-`)); }
const e = L.extra.docs.sheets.find((s) => s.kind === "elec" && s.zone === "HA1"); const svg = rd("drawing", { sheet: e.id, format: "svg" }).data.svg;
assert.match(svg, /Galaxy VX|480/); assert.doesNotMatch(svg, /NBC 2016|33\/0\.433/);
console.log(`datacentre-us ok: ${els.length} elements, ${sheets.length} drafted sheets QA-clean`);

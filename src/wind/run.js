// Runs a wind tunnel job: in a worker in the browser (the page stays usable and sees the air move), inline in Node.
import { setupTunnel, runTunnel, windLoads, envelope, QUALITY, compass, facesOf } from "./study.js";
import { northOf } from "../geo/north.js";
import { cityNear, wallCp, designWind } from "./is875.js";
import { modelTriangles } from "../docs/mesh.js";

/** job: { target, around, options }. hooks: { onGrid, onFrame, signal }. Resolves with the sim, or null when stopped. */
export function runJob(job, { onGrid, onFrame, signal } = {}) {
  if (typeof document === "undefined" || typeof Worker === "undefined") { const g = setupTunnel(job, job.options); onGrid?.(g); return Promise.resolve(runTunnel(g, { onFrame })); }
  return new Promise((resolve, reject) => {
    const w = new Worker(new URL("./worker.js", import.meta.url), { type: "module" }); const end = (fn, v) => { w.terminate(); fn(v); };
    w.onmessage = ({ data: m }) => { if (m.grid) onGrid?.(m.grid); else if (m.frame) onFrame?.(m.frame); else if (m.sim) end(resolve, m.sim); else end(reject, Object.assign(new Error(m.error), { code: m.code || "bad_arg" })); };
    w.onerror = (e) => end(reject, new Error(e.message || "the wind tunnel could not start in this browser")); signal?.addEventListener("abort", () => end(resolve, null)); if (signal?.aborted) return end(resolve, null);
    w.postMessage(job);
  });
}

// ---------- what goes into the tunnel ----------
const CONTEXT = /^(A-BUILDING|A-INFILL)/, IGNORE = /^(C|L|P|E|M)-/; // layers of the modelled city around a project (src/geo/osm-city.js)
/** Splits elements [{ id, cls, layer, tris (m) }] into the building under test and what stands around it. */
export function splitScene(els, ids = null) {
  const pick = ids?.length ? new Set(ids) : null, target = [], around = [], names = [];
  for (const e of els) { if (!e.tris.length || /IfcSpace|IfcSite|IfcGeographicElement/.test(e.cls || "")) continue; if (pick ? pick.has(e.id) : !CONTEXT.test(e.layer || "") && !IGNORE.test(e.layer || "")) { target.push(e); names.push(e.id); } else if (pick ? !IGNORE.test(e.layer || "") : CONTEXT.test(e.layer || "")) around.push(e); }
  // a plate lying on the ground (site, paving, kerb) is not part of the building
  let z0 = Infinity; const top = new Map(); for (const e of target) { let hi = -Infinity; for (let i = 2; i < e.tris.length; i += 3) { if (e.tris[i] < z0) z0 = e.tris[i]; if (e.tris[i] > hi) hi = e.tris[i]; } top.set(e, hi); }
  const base = pick ? z0 : Math.max(z0, Math.min(0, z0 + 3)); const up = target.filter((e) => top.get(e) - base > 0.6);
  return { target: join(up.length ? up : target), around: around.length ? join(around) : null, elements: names.length };
}
const join = (els) => { const out = new Float32Array(els.reduce((n, e) => n + e.tris.length, 0)); let o = 0; for (const e of els) { out.set(e.tris, o); o += e.tris.length; } return out; };
export const modelScene = (bus) => modelTriangles(bus.model).map((e) => ({ id: e.id, cls: bus.model.data.elements[e.id]?.ifc_class || e.cls, layer: bus.model.data.elements[e.id]?.layer, tris: Float32Array.from(e.tris, (v) => v / 1000) }));
export const levelsOf = (bus, ground) => bus.model.data.levels.map((l) => l.elevation / 1000 - ground);

/** Site defaults: what the project already knows. */
export function siteWind(bus) { const L = bus.extra.geo?.location; const city = L ? cityNear(L) : null; return { orient_deg: northOf(bus.extra.geo).deg, city, vb: city?.vb ?? null }; }

/** The wind_study command. */
export async function windStudy(bus, a = {}) {
  const bad = (m) => { throw Object.assign(new Error(m), { code: "bad_arg" }); }; const site = siteWind(bus); const quality = a.quality || "quick", terrain = +(a.terrain ?? 2);
  if (quality !== "code" && !QUALITY[quality]) bad("quality: code (no air simulation), quick, standard or fine"); const n = a.directions == null ? 1 : +a.directions; if (![1, 4, 8].includes(n)) bad("directions: 1, 4 or 8"); if (a.from_deg != null && !(a.from_deg >= 0 && a.from_deg <= 360)) bad("from_deg: compass bearing the wind comes from, 0 to 360"); if (a.ids != null && !Array.isArray(a.ids)) bad("ids: a list of element ids");
  const input = { vb: a.vb ?? site.vb ?? 47, terrain, life: a.life ?? 50, k3: a.k3 ?? 1, k4: a.k4 ?? 1, cyclonic: !!a.cyclonic, cpi: a.cpi ?? 0.2 }; designWind(input); // refuses wrong factors before a long run
  const assumed = [...(a.vb == null ? [site.city ? `Basic wind speed ${site.vb} m/s is that of ${site.city.name}, ${site.city.km} km away (IS 875 Part 3, Annex A).` : "Basic wind speed 47 m/s is assumed: give vb for the site, from the map in IS 875 Part 3."] : []), ...(a.from_deg == null && n === 1 ? ["Wind from the west is assumed: give from_deg, or directions: 8."] : []), ...(a.terrain == null ? ["Terrain category 2 (open land) is assumed."] : [])];
  const els = await (bus.windScene ? bus.windScene() : modelScene(bus)); if (a.ids) for (const id of a.ids) if (!els.some((e) => e.id === id)) bad(`no element ${id} in the model`); const scene = splitScene(els, a.ids);
  const first = +(a.from_deg ?? 270), froms = Array.from({ length: n }, (_, i) => (first + (i * 360) / n) % 360); const list = [];
  for (const from_deg of froms) { const options = { from_deg, orient_deg: site.orient_deg, terrain, quality: quality === "code" ? "quick" : quality, level0: bus.windLevel0?.() ?? 0, ground: a.ground_m };
    const sim = quality === "code" ? still(setupTunnel(scene, options)) : await runJob({ ...scene, options }); const loads = windLoads(sim, input, { levels: levelsOf(bus, sim.ground) }); if (quality === "code") { loads.people = loads.roof = null; for (const x of loads.walls) x.cp_mean = x.cp_low = x.cp_high = null; loads.method = "IS 875 (Part 3): 2015 wall coefficients (Table 5) on the box the building fits in. No air simulation was run."; loads.warnings = loads.warnings.filter((w) => !/cells|tunnel/i.test(w)); loads.quality = { grade: "code only", notes: [] }; } list.push(loads); }
  const worst = n > 1 ? list.reduce((x, y) => (y.base.shear_kn > x.base.shear_kn ? y : x)) : list[0]; return { ...worst, ...(n > 1 ? { envelope: envelope(list) } : {}), assumed };
}
const still = (g) => { const cp = new Float32Array(g.cells); return { ...g, vel: new Float32Array(3 * g.cells), cp, faces: facesOf(g, cp), settled: 1 }; }; // no air: only the code's own values come out
export { compass };

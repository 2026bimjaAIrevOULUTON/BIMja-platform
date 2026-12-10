// Path-traced render jobs: everything an offline renderer (Blender Cycles, via tools/render/cycles_render.py) needs
// to render the model as it is, packaged as one JSON document.
//   scene   the model's solids (the same solids as the viewer, IFC export and quantities), metres, z up,
//           one part per solid with its render material
//   config  cameras, looks (sun from the project location and time, sky), image size and samples, and
//           presentation dressing (ground, trees, facade and interior lights) generated around the model
// Dressing is presentation only and never enters the model, IFC or quantities. Assets (skies, trees) are CC0
// downloads named here and fetched by the worker, so the job itself is small and reproducible.
import { specSolid } from "../author/solids.js";

// Not rendered: services, temporary works, survey references (as on GA drawings).
const OFF = /^(E|P|M|F)-|TEMPWORKS|SITEREF|SITE-REFERENCE|SURVEY/i;
export const renderExcluded = (e) => OFF.test(e.layer || "") || /IfcVirtualElement|IfcAnnotation/.test(e.ifc_class || "");

// Looks: an HDRI sky (Poly Haven, CC0) turned so its sun sits at the project sun, plus a sun lamp for crisp
// shadows. sun_u is where the sky image's sun is (0..1 across the image), measured once per sky.
export const LOOKS = {
  daylight: { time: "10:30", sky: { id: "kloofendal_48d_partly_cloudy_puresky", res: "4k", sun_u: 0.595, strength: 0.42 }, sun_strength: 1.8, sun_color: "#fff2e0", exposure: -0.2, agx_look: "AgX - Medium High Contrast", interior_lights: 0, facade_lights: 0 },
  golden: { time: "16:45", sky: { id: "evening_road_01_puresky", res: "4k", sun_u: 0.5959, strength: 0.6, tint: "#ffd9b8" }, sun_strength: 3.2, sun_color: "#ff9f5a", exposure: 0.45, agx_look: "AgX - Punchy", interior_lights: 1, facade_lights: 1 },
  overcast: { time: "12:00", sky: { id: "kloofendal_48d_partly_cloudy_puresky", res: "4k", sun_u: 0.595, strength: 0.7 }, sun_strength: 0, exposure: 0, agx_look: "AgX - Base Contrast", interior_lights: 0, facade_lights: 0 },
};
export const TREE_ASSETS = ["island_tree_01", "island_tree_02", "tree_small_02"];

const rng = (seed) => { let s = seed >>> 0 || 1; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); };
const r4 = (n) => Math.round(n * 10000) / 10000;

/** The model's solids for rendering: [{id, name, layer, ifc_class, render_material, parts:[{material, verts, faces}]}], metres. */
export function renderScene(model, renderState, { hide = [] } = {}) {
  const lev = new Map(model.data.levels.map((l) => [l.id, l.elevation || 0])); const hidden = new Set(hide);
  const assign = new Map(); for (const a of renderState.assignments || []) if (!a.face || a.face === "all") assign.set(a.elementId, a.material);
  const elements = []; let skipped = 0;
  for (const e of model.elements) {
    if (e.kind !== "mass" || renderExcluded(e) || hidden.has(e.layer)) continue;
    const z = lev.get(e.level) || 0; const specs = e.shape === "group" ? e.parts.map((p) => ({ ...p, material: p.material || e.material })) : [e]; const parts = [];
    for (const sp of specs) { let s; try { s = specSolid(sp); } catch { skipped++; continue; }
      parts.push({ material: sp.material || e.material || null, verts: s.verts.map((v) => [r4(v[0] / 1000), r4(v[1] / 1000), r4((v[2] + z) / 1000)]), faces: s.faces }); }
    if (parts.length) elements.push({ id: e.id, name: e.name, layer: e.layer || null, ifc_class: e.ifc_class || null, color: e.color || null, render_material: assign.get(e.id) || null, parts });
  }
  return { format: "bimja-render-scene", version: 1, project: model.data.name || null, units: "m", up: "z", levels: model.data.levels, materials: renderState.materials || {}, elements, skipped };
}

const bboxOf = (els, pred = () => true) => { const b = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  for (const e of els) if (pred(e)) for (const p of e.parts) for (const v of p.verts) for (let i = 0; i < 3; i++) { b[i] = Math.min(b[i], v[i]); b[i + 3] = Math.max(b[i + 3], v[i]); } return b; };

/** Default cameras: four corners at eye-ish height and a front elevation, framed on the building. */
export function autoViews(box) {
  const [x0, y0, z0, x1, y1, z1] = box; const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, H = z1 - Math.max(z0, 0), D = Math.max(x1 - x0, y1 - y0, H);
  const t = [cx, cy, Math.max(0, z0) + H * 0.45]; const d = D * 1.5 + 8; const ez = Math.min(1.7 + H * 0.25, 12);
  const at = (ax, ay) => [r4(cx + ax * d), r4(cy + ay * d), r4(ez)];
  return [
    { name: "01_front", pos: [r4(cx), r4(y0 - d * 1.05), r4(ez)], target: t, fov_v_deg: 40 },
    { name: "02_front_left", pos: at(-0.72, -0.72), target: t, fov_v_deg: 40 },
    { name: "03_front_right", pos: at(0.72, -0.72), target: t, fov_v_deg: 40 },
    { name: "04_rear_left", pos: at(-0.72, 0.72), target: t, fov_v_deg: 40 },
    { name: "05_rear_right", pos: at(0.72, 0.72), target: t, fov_v_deg: 40 },
  ];
}

/** Trees, facade grazers and interior lights generated around the model; nothing blocks a camera's view of it. */
export function autoDressing(scene, views, { trees = 40, seed = 7, facade_lights = true, interior_lights = true, ground_z = null } = {}) {
  const R = rng(seed); const bld = bboxOf(scene.elements, (e) => !/^C-|^L-/.test(e.layer || "")); const [x0, y0, , x1, y1] = bld;
  const W = x1 - x0, Dp = y1 - y0, span = Math.max(W, Dp);
  const blocked = (x, y, r) => views.some((v) => { const c = v.pos, t = v.target; const dx = t[0] - c[0], dy = t[1] - c[1]; const L = Math.hypot(dx, dy) || 1; const ux = dx / L, uy = dy / L;
    if (Math.hypot(x - c[0], y - c[1]) < 14) return true; const px = x - c[0], py = y - c[1]; const along = px * ux + py * uy; if (along <= 0 || along > L - 4) return false;
    const half = Math.tan(((v.fov_v_deg || 40) * 16 / 9 / 2) * Math.PI / 180 * 0.62) * along; return Math.abs(-px * uy + py * ux) < half + r; });
  const out = []; let tries = 0;
  while (out.length < trees && tries++ < trees * 40) {
    const a = R() * Math.PI * 2, rr = span * (0.75 + R() * 1.6) + 6; const x = (x0 + x1) / 2 + Math.cos(a) * rr * (W / span * 0.5 + 0.5), y = (y0 + y1) / 2 + Math.sin(a) * rr * (Dp / span * 0.5 + 0.5);
    if (x > x0 - 3 && x < x1 + 3 && y > y0 - 3 && y < y1 + 3) continue; if (blocked(x, y, 3.5)) continue;
    out.push({ asset: TREE_ASSETS[Math.floor(R() * TREE_ASSETS.length)], at: [r4(x), r4(y), 0], h: Math.round((6.5 + R() * 5) * 10) / 10 });
  }
  const lights = [], rooms = [];
  const levels = [...scene.levels].sort((a, b) => a.elevation - b.elevation).map((l) => l.elevation / 1000).filter((z) => z >= -0.1);
  if (facade_lights) { // up/down grazers on exterior columns, on the faces that look out of the building
    const cols = scene.elements.filter((e) => /IfcColumn/.test(e.ifc_class || "")); const seen = new Set();
    for (const c of cols) { const b = bboxOf([c]); const cx = (b[0] + b[3]) / 2, cy = (b[1] + b[4]) / 2;
      const faces = [[b[1] - y0 < 0.6, [cx, b[1] - 0.05], [0, 0.05]], [y1 - b[4] < 0.6, [cx, b[4] + 0.05], [0, -0.05]], [b[0] - x0 < 0.6, [b[0] - 0.05, cy], [0.05, 0]], [x1 - b[3] < 0.6, [b[3] + 0.05, cy], [-0.05, 0]]];
      for (const [outer, p, n] of faces) { if (!outer) continue;
        for (let i = 0; i + 1 < levels.length; i++) { const zA = levels[i], zB = levels[i + 1]; if (zA < b[2] - 0.1 || zB > b[5] + 0.1) continue; const k = `${p[0].toFixed(1)},${p[1].toFixed(1)},${zA}`; if (seen.has(k)) continue; seen.add(k);
          lights.push({ type: "SPOT", at: [r4(p[0]), r4(p[1]), r4(zA + 0.3)], dir: [n[0], n[1], 1], power: 220, angle: 18 }, { type: "SPOT", at: [r4(p[0]), r4(p[1]), r4(zB - 0.55)], dir: [n[0], n[1], -1], power: 140, angle: 22 }); } } }
  }
  if (interior_lights) for (let i = 0; i + 1 < levels.length; i++) // warm ceiling lights in about seven rooms of ten
    for (let x = x0 + 1.8; x < x1 - 1; x += 3.7) for (let y = y0 + 1.5; y < y1 - 1; y += 4) if (R() < 0.72) rooms.push({ at: [r4(x), r4(y), r4(levels[i + 1] - 0.45)], power: Math.round(80 + R() * 90), size: 1.4 });
  return { ground_z: ground_z ?? -0.01, trees: out, lights, rooms, surfaces: [], context: [], cypress: [] };
}

/** A complete render job. args: {views?, looks?, width?, height?, samples?, hide?, dressing?: false|{auto options, plus surfaces/context/trees/lights}} */
export function renderJob(model, renderState, sunAt, args = {}) {
  const scene = renderScene(model, renderState, { hide: args.hide || [] });
  if (!scene.elements.length) throw Object.assign(new Error("nothing to render: the model has no mass solids outside services and temporary works"), { code: "bad_arg" });
  const views = args.views?.length ? args.views : autoViews(bboxOf(scene.elements, (e) => !/^C-|^L-/.test(e.layer || "")));
  const date = args.date || "2026-12-21"; const looks = {};
  for (const name of args.looks || ["golden", "daylight"]) {
    const base = LOOKS[name]; if (!base) throw Object.assign(new Error(`look must be one of ${Object.keys(LOOKS).join(", ")}`), { code: "bad_arg" });
    const time = args.times?.[name] || base.time; const sun = sunAt(date, time);
    looks[name] = { ...base, date, time, sun: sun?.direction || [-0.55, -0.45, 0.7], sun_source: sun ? "project location and time" : "default (no geolocation)", ...(args.look_overrides?.[name] || {}) };
  }
  const d = args.dressing === false ? { ground_z: -0.01, trees: [], lights: [], rooms: [], surfaces: [], context: [], cypress: [] } : autoDressing(scene, views, args.dressing || {});
  if (args.dressing && typeof args.dressing === "object") for (const k of ["surfaces", "context", "trees", "lights", "rooms", "cypress"]) if (Array.isArray(args.dressing[k])) d[k] = args.dressing.replace_auto ? args.dressing[k] : [...d[k], ...args.dressing[k]];
  const gr = args.dressing?.ground_rect; // an opening in the ground for rivers or lakes below ground level
  if (gr != null) { if (!Array.isArray(gr) || gr.length !== 4 || gr.some((v) => !Number.isFinite(v)) || gr[2] <= gr[0] || gr[3] <= gr[1]) throw Object.assign(new Error("dressing.ground_rect must be [x0, y0, x1, y1] in metres with x1 > x0 and y1 > y0"), { code: "bad_arg" }); d.ground_rect = gr; }
  const assets = [...new Set([...Object.values(looks).map((l) => `hdri:${l.sky.id}:${l.sky.res}`), ...d.trees.map((t) => `model:${t.asset}:1k`), ...(d.surfaces.some((s) => s.mat === "asphalt") ? ["texture:asphalt_02:1k"] : [])])];
  const config = { views, width: args.width || 1600, height: args.height || 900, samples: args.samples || 48, looks, dressing: d, assets, seed: args.seed || 7,
    material_overrides: args.materials || {}, note: "Presentation render: dressing, lighting and unassigned finishes are illustrative and never enter the model, IFC or quantities." };
  return { format: "bimja-render-job", version: 1, scene, config, summary: { elements: scene.elements.length, parts: scene.elements.reduce((n, e) => n + e.parts.length, 0), views: views.map((v) => v.name), looks: Object.keys(looks), trees: d.trees.length, lights: d.lights.length, rooms: d.rooms.length, assets } };
}

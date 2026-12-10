#!/usr/bin/env node
// Export a BIMja project as a render scene for an offline path tracer (scripts/cycles_render.py, Blender Cycles).
// Geometry comes from the same solids the viewer, IFC export and quantities use, so the render shows the model.
// Usage: node render_scene.mjs project.bimja.json out.json [--plan appearance_plan.json] [--hide LAYER,LAYER]
// Output (metres, z up): {elements:[{id,name,layer,ifc_class,material,render_material,color,parts:[{material,verts,faces}]}], materials:{...}}
import fs from "node:fs"; import path from "node:path"; import { fileURLToPath } from "node:url";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const { specSolid } = await import(path.join(root, "src/author/solids.js"));
await (await import(path.join(root, "src/author/kernel.js"))).loadKernel();
const [inp, out, ...rest] = process.argv.slice(2);
const opt = (k) => { const i = rest.indexOf(k); return i >= 0 ? rest[i + 1] : null; };
const doc = JSON.parse(fs.readFileSync(inp, "utf8")); const model = doc.model || doc;
const hide = new Set((opt("--hide") || "").split(",").filter(Boolean));
const plan = opt("--plan") ? JSON.parse(fs.readFileSync(opt("--plan"), "utf8")) : null;
const mats = {}, assign = {};
// Render materials: from an appearance plan (material_library/material_assign steps) or from saved render state.
const steps = plan?.materials || [];
const rs = doc.extra?.render;
if (rs) { Object.assign(mats, rs.materials || {}); for (const a of rs.assignments || []) for (const id of a.ids || []) assign[id] = a.material; }
for (const s of steps) { if (s.name === "material_library" && s.args.material) mats[s.args.material.id] = s.args.material; if (s.name === "material_assign") for (const id of s.args.ids) assign[id] = s.args.material; }
const lev = new Map(model.levels.map((l) => [l.id, l.elevation || 0]));
const elements = []; let skipped = 0;
const ELS = Array.isArray(model.elements) ? model.elements : Object.values(model.elements);
for (const e of ELS) {
  if (e.kind !== "mass" || hide.has(e.layer)) continue;
  const z = lev.get(e.level) || 0; const parts = [];
  const specs = e.shape === "group" ? e.parts.map((p) => ({ ...p, material: p.material || e.material })) : [e];
  for (const sp of specs) {
    let s; try { s = specSolid(sp); } catch (err) { skipped++; continue; }
    parts.push({ material: sp.material || e.material, verts: s.verts.map((v) => [v[0] / 1000, v[1] / 1000, (v[2] + z) / 1000].map((n) => Math.round(n * 10000) / 10000)), faces: s.faces });
  }
  if (parts.length) elements.push({ id: e.id, name: e.name, layer: e.layer, ifc_class: e.ifc_class, discipline: e.discipline, material: e.material, render_material: assign[e.id] || null, color: e.color || null, parts });
}
fs.writeFileSync(out, JSON.stringify({ format: "bimja-render-scene", version: 1, project: model.name, units: "m", up: "z", levels: model.levels, materials: mats, elements }));
console.log(`render scene: ${elements.length} elements, ${elements.reduce((n, e) => n + e.parts.length, 0)} parts, ${skipped} skipped -> ${out}`);

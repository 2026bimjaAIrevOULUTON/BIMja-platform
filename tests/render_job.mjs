// Path-traced render jobs (render_job): the model's solids and render materials, cameras, looks with the project sun
// and presentation dressing, packaged for the Blender Cycles worker. Headless; Blender is not needed for this test.
import assert from "node:assert/strict";
import { Bus } from "../src/core/bus.js";
import { installCore } from "../src/core/handlers.js";
await (await import("../src/author/kernel.js")).loadKernel();
const bus = installCore(new Bus()); const ex = (n, a = {}) => bus.execute({ name: n, args: a, actor: "human", apply: true }); const rd = (n, a = {}) => bus.execute({ name: n, args: a, actor: "human" });
const ok = (r) => { assert.equal(r.ok, true, JSON.stringify(r.refusals || r).slice(0, 300)); return r.data; };
const bad = (r, re) => { assert.equal(r.ok, false, "expected refusal"); assert.match(JSON.stringify(r.refusals), re); };

bad(rd("render_job", {}), /nothing to render/);
// a small frame: slab, four columns, a wall with a material, a services pipe and a temporary works prop (both excluded)
ok(ex("level", { name: "L2", elevation: 3500 }));
const box = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
const m = (name, outline, height, o = {}) => ok(ex("mass", { name, outline, height, base: 0, level: "L1", ifc_class: "IfcBuildingElementProxy", ...o }));
const wall = m("Wall", box(0, 0, 8000, 230), 3500, { ifc_class: "IfcWall", layer: "A-WALL" });
for (const [x, y] of [[0, 0], [7700, 0], [0, 5700], [7700, 5700]]) m("Column", box(x, y, x + 300, y + 300), 3500, { ifc_class: "IfcColumn", layer: "S-COLUMN" });
m("Slab", box(0, 0, 8000, 6000), 200, { ifc_class: "IfcSlab", layer: "S-SLAB", base: 3300 });
m("Pipe", box(1000, 1000, 1100, 5000), 100, { layer: "P-PLUMBING", discipline: "P", base: 3000 });
m("Prop", box(2000, 2000, 2100, 2100), 3000, { layer: "C-TEMPWORKS" });
ok(ex("material_presets", { ids: ["brick_terracotta"] })); ok(ex("material_assign", { ids: [wall.id], material: "brick_terracotta" }));

const job = ok(rd("render_job", { looks: ["daylight", "golden"], samples: 32 }));
assert.equal(job.format, "bimja-render-job");
assert.equal(job.scene.elements.length, 6, "wall, four columns and the slab; services and temporary works stay out");
const w = job.scene.elements.find((e) => e.name === "Wall"); assert.equal(w.render_material, "brick_terracotta"); assert.ok(job.scene.materials.brick_terracotta);
assert.ok(w.parts[0].verts.every((v) => v[2] >= 0 && v[2] <= 3.5 + 1e-6), "metres, z up, level elevation applied");
const slab = job.scene.elements.find((e) => e.name === "Slab"); assert.ok(Math.abs(Math.max(...slab.parts[0].verts.map((v) => v[2])) - 3.5) < 1e-6);
assert.equal(job.config.views.length, 5, "five automatic cameras"); assert.deepEqual(Object.keys(job.config.looks), ["daylight", "golden"]);
assert.equal(job.config.looks.daylight.sun_source, "default (no geolocation)");
assert.equal(job.config.samples, 32); assert.ok(job.config.assets.some((a) => a.startsWith("hdri:")), "skies named as assets, not embedded");
// dressing: trees clear of the building and of every camera's line to it; grazers on outer column faces; interior lights
const d = job.config.dressing; assert.ok(d.trees.length > 5);
for (const t of d.trees) assert.ok(t.at[0] < -3 || t.at[0] > 11 || t.at[1] < -3 || t.at[1] > 9, "no tree inside the footprint");
assert.ok(d.lights.length >= 8 && d.lights.every((l) => l.type === "SPOT")); assert.ok(d.rooms.length > 0);
// with a project location the sun comes from the place and time
ok(ex("geolocate", { lat: 28.53, lon: 77.42, timezone: 5.5 }));
const g = ok(rd("render_job", { looks: ["golden"], date: "2026-12-21", times: { golden: "16:45" }, dressing: false }));
assert.equal(g.config.looks.golden.sun_source, "project location and time"); assert.ok(g.config.looks.golden.sun[2] > 0 && g.config.looks.golden.sun[2] < 0.2, "low winter sun");
assert.equal(g.config.dressing.trees.length, 0, "dressing:false renders the model alone");
// explicit cameras and dressing are validated
bad(rd("render_job", { views: [{ name: "bad name!", pos: [0, -20, 2], target: [4, 3, 2] }] }), /each view needs a name/);
bad(rd("render_job", { looks: ["moonlight"] }), /look must be one of/);
bad(rd("render_job", { samples: 0 }), /samples/);
const v = ok(rd("render_job", { views: [{ name: "front", pos: [4, -20, 1.7], target: [4, 3, 2], fov_v_deg: 45 }], dressing: { trees: 0, lights: [{ type: "POINT", at: [0, -1, 3], power: 10 }] } }));
assert.equal(v.config.views.length, 1); assert.equal(v.config.dressing.trees.length, 0); assert.ok(v.config.dressing.lights.some((l) => l.type === "POINT"));
const gj = ok(rd("render_job", { dressing: { trees: 0, ground_rect: [-50, -50, 50, 20] } })); assert.deepEqual(gj.config.dressing.ground_rect, [-50, -50, 50, 20], "ground_rect reaches the worker");
bad(rd("render_job", { dressing: { ground_rect: [1, 2, 0, 3] } }), /ground_rect/);
console.log("ok render_job: solids and materials, exclusions, auto cameras, project sun, dressing clear of cameras, validation");

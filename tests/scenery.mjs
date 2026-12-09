// Presentation scenery: seeded placement, keep-out zones, preset and material validation (headless).
import assert from "node:assert/strict";
import { Bus } from "../src/core/bus.js";
import { installCore } from "../src/core/handlers.js";
import { rng, scatter } from "../src/render/scenery.js";
import { material } from "../src/render/state.js";
const bus = installCore(new Bus()), run = (name, args = {}) => bus.execute({ name, args, actor: "human" });
const ok = (r) => { assert.equal(r.ok, true, JSON.stringify(r)); return r.data; };
const bad = (r, re) => { assert.equal(r.ok, false, "expected refusal"); assert.match(JSON.stringify(r.refusals), re); };

// placement is deterministic for a seed and respects the footprint and keep-out rectangles
const a = scatter({ count: 40, seed: 9, inner: [0, 0, 10, 20], outer: 40, avoid: [[-30, -30, -5, 50]], minGap: 3 });
const b = scatter({ count: 40, seed: 9, inner: [0, 0, 10, 20], outer: 40, avoid: [[-30, -30, -5, 50]], minGap: 3 });
assert.deepEqual(a, b, "same seed, same placement");
assert.equal(a.length, 40);
for (const [x, z] of a) {
  assert.ok(!(x > -1.5 && x < 11.5 && z > -1.5 && z < 21.5), "nothing on the building footprint");
  assert.ok(!(x > -31 && x < -4 && z > -31 && z < 51), "nothing in the keep-out zone");
}
for (let i = 0; i < a.length; i++) for (let j = i + 1; j < a.length; j++) assert.ok(Math.hypot(a[i][0] - a[j][0], a[i][1] - a[j][1]) >= 3, "minimum gap kept");
assert.notDeepEqual(scatter({ count: 5, seed: 1, inner: [0, 0, 1, 1], outer: 20 }), scatter({ count: 5, seed: 2, inner: [0, 0, 1, 1], outer: 20 }));
const r = rng(4); const xs = Array.from({ length: 1000 }, r); assert.ok(xs.every((x) => x >= 0 && x < 1));

// procedural material fields
assert.equal(material({ id: "b", color: "#aa5533", pattern: "brick", pattern_scale: [0.9, 0.3] }).pattern, "brick");
assert.throws(() => material({ id: "b", pattern: "marble" }), /unknown pattern/);
assert.throws(() => material({ id: "b", pattern: "brick", pattern_scale: [0, 1] }), /pattern_scale/);

// presets: one call sets profile, sky, sun, ground and entourage; coordination switches it all off
ok(run("wall", { start: [0, 0], end: [6000, 0] }));
bad(run("render_preset", { preset: "sunset" }), /geolocate/);
assert.equal(bus.extra.render?.profile?.mode ?? "coordination", "coordination", "refused preset changes nothing");
ok(run("geolocate", { lat: 28.53, lon: 77.42 }));
const s = ok(run("render_preset", { preset: "sunset", date: "2026-12-21", time: "17:00", context: true }));
assert.equal(s.profile.mode, "realtime"); assert.equal(s.profile.shadows, true);
assert.equal(s.environment.sky, "physical"); assert.ok(s.environment.sun.direction.length === 3);
assert.deepEqual(s.environment.context, { buildings: 10 }); assert.equal(s.environment.entourage.trees, 24);
const d = ok(run("render_preset", { preset: "daylight", entourage: { trees: 5, people: 2, keep_clear: [[0, 0, 5, 5]] } }));
assert.deepEqual(d.environment.entourage.keep_clear, [[0, 0, 5, 5]]);
// Switching an option off on a later preset call must clear it, not keep the earlier value.
const off = ok(run("render_preset", { preset: "daylight", ground: false, entourage: false }));
assert.equal(off.environment.ground, null); assert.equal(off.environment.entourage, null); assert.equal(off.environment.context, null);
const c = ok(run("render_preset", { preset: "coordination" }));
assert.equal(c.profile.mode, "coordination"); assert.equal(c.environment.sky, "none"); assert.equal(c.environment.entourage, null);
bad(run("render_preset", { preset: "moonlight" }), /preset must be/);
bad(run("environment", { entourage: { trees: 5000 } }), /entourage.trees/);
bad(run("environment", { context: { towers: 3 } }), /unknown context field/);
bad(run("environment", { entourage: { keep_clear: [[5, 5, 1, 1]] } }), /keep_clear/);
bad(run("environment", { sky: "cloudy" }), /sky must be/);

// starter materials and the pattern-aware default UV scale
const added = ok(run("material_presets", {})).added; assert.ok(added.includes("brick_terracotta") && added.includes("glass_clear"));
const wall = bus.model.elements.find((e) => e.kind === "wall").id;
ok(run("material_assign", { ids: [wall], material: "brick_terracotta" }));
const as = bus.extra.render.assignments.find((x) => x.elementId === wall);
assert.equal(as.uv.projection, "box"); assert.deepEqual(as.uv.scale, [0.9, 0.3]);
// presentation never touches engineering data
assert.equal(bus.model.elements.length, 1);
console.log("ok scenery: seeded placement, keep-out, presets, procedural materials, pattern UV scale");

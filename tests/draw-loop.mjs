// The 3D view draws when something changed and not otherwise (src/draw-loop.js).
import assert from "node:assert/strict";
import * as THREE from "three";
import { drawLoop, sceneState } from "../src/draw-loop.js";

function rig({ frameMs = 16, cpuMs = 1, ...over } = {}) {
  let now = 0, id = 0; const jobs = new Map(); const s = { drawn: 0, frames: 0, x: 0, state: 1, busy: false, locked: false, hidden: false, sharp: [], looks: 0 };
  const add = (fn, at) => { jobs.set(++id, { fn, at }); return id; };
  const loop = drawLoop({ step: () => s.busy, draw: () => { s.drawn++; now += cpuMs; }, state: () => { s.looks++; return s.state; }, pose: () => [s.x], locked: () => s.locked, hidden: () => s.hidden, resize: (k) => s.sharp.push(k),
    clock: () => now, frame: (fn) => { s.frames++; add(fn, now + frameMs); }, later: (fn, ms) => add(fn, now + ms), cancel: (i) => jobs.delete(i), ...over });
  const run = (ms, each) => { const end = now + ms; for (;;) { const next = [...jobs].sort((a, b) => a[1].at - b[1].at)[0]; if (!next || next[1].at > end) break; jobs.delete(next[0]); now = Math.max(now, next[1].at); each?.(); next[1].fn(); } now = Math.max(now, end); };
  return { s, loop, run };
}
{ const { s, run } = rig(); run(1000); const d = s.drawn, f = s.frames; assert.ok(d >= 1 && d <= 2, `first draw, ${d}`); run(60000); assert.equal(s.drawn, d, "a view left alone is not drawn again"); assert.equal(s.frames, f, "and asks for no frames"); }
{ const { s, loop, run } = rig(); run(2000); let d = s.drawn; loop.touch(); run(20); assert.equal(s.drawn, d + 1, "told: drawn on the next frame"); run(2000); assert.equal(s.drawn, d + 1);
  d = s.drawn; s.state = 2; run(900); assert.equal(s.drawn, d + 1, "a change nobody told about is found within a second"); run(5000); assert.equal(s.drawn, d + 1);
  d = s.drawn; s.x = 1; run(300); assert.equal(s.drawn, d + 1, "a camera moved by code is seen");
  d = s.drawn; s.x += 1e-7; run(5000); assert.equal(s.drawn, d, "less than a pixel is not drawn"); }
{ const { s, run } = rig(); run(2000); let d = s.drawn; s.busy = true; run(1000); assert.ok(s.drawn - d > 40, "walking draws every frame"); s.busy = false; run(1000); d = s.drawn; run(5000); assert.equal(s.drawn, d); }
{ const { s, run } = rig(); s.locked = true; run(3000); assert.equal(s.drawn, 0, "locked: a render owns the view"); s.locked = false; run(600); assert.ok(s.drawn > 0, "and it is drawn afterwards"); }
{ const { s, loop, run } = rig(); run(2000); s.hidden = true; const d = s.drawn; loop.touch(); run(5000); assert.equal(s.drawn, d, "a hidden tab draws nothing"); s.hidden = false; run(1100); assert.ok(s.drawn > d); }
{ const { s, run } = rig({ frameMs: 60 }); run(1000); run(1500, () => { s.x += 0.1; }); assert.ok(s.sharp[0] < 1 && Math.min(...s.sharp) >= 0.5, "a slow graphics chip gets a coarser picture while moving"); run(1500); assert.equal(s.sharp.at(-1), 1, "and the full one at rest"); }
{ const { s, run } = rig({ frameMs: 16 }); run(3000, () => { s.x += 0.1; }); assert.deepEqual(s.sharp, [], "a fast one stays sharp"); }
{ const { s, run } = rig(); run(2000); for (let k = 0; k < 4; k++) { run(220, () => { s.x += 0.1; }); run(2000); } assert.deepEqual(s.sharp, [], "the wait before a movement is not a slow frame"); }
{ const { s, run } = rig({ frameMs: 5, cpuMs: 60 }); run(3000, () => { s.x += 0.1; }); assert.deepEqual(s.sharp, [], "fewer pixels would not help a busy processor"); }
{ // every kind of change that shows
  const scene = new THREE.Scene(), g = new THREE.Group(), m = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial()), sun = new THREE.DirectionalLight(), plane = new THREE.Plane(new THREE.Vector3(0, -1, 0), 5); g.add(m); scene.add(g, sun);
  const look = () => sceneState(scene, null, plane); let was = look(); assert.equal(look(), was, "same scene, same number");
  const changes = { moved: () => { m.position.x = 2; }, turned: () => { m.rotation.y = 1; }, hidden: () => { m.visible = false; }, shown: () => { m.visible = true; }, colour: () => { m.material.color.set("red"); }, opacity: () => { m.material.opacity = 0.5; }, material: () => { m.material = new THREE.MeshBasicMaterial(); }, picture: () => { m.material.map = new THREE.Texture(); }, "picture arrived": () => { m.material.map.needsUpdate = true; },
    points: () => { m.geometry.attributes.position.needsUpdate = true; }, geometry: () => { m.geometry = new THREE.SphereGeometry(); }, sun: () => { sun.intensity = 3; }, section: () => { plane.constant = 1; }, background: () => { scene.background = new THREE.Color("blue"); }, added: () => { g.add(new THREE.Mesh(m.geometry, m.material)); }, removed: () => { scene.remove(g); } };
  for (const [name, fn] of Object.entries(changes)) { fn(); const now = look(); assert.notEqual(now, was, `${name} is seen`); was = now; } }
console.log("draw-loop: ok");
